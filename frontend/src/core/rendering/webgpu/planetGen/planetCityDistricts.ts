/**
 * Zook Astro — Step 3 Discrete District Sampler (Spaceports & Ocean Ports)
 *
 * Extracted from `planetCityResolver.ts` to keep all city modules focused and under 500 lines.
 * Packs all Spaceport suburban 5-tap flat checks (top K largest cities) AND Ocean Port coastal
 * ring probes (all cities on liquid worlds) into ONE single GPU `batchQueryFn` call.
 */

import type { ColonyDesignation } from '../../../data/empireData';
import type { PlanetParams } from './planetParams';
import type { GpuPlanetPointSample, PlanetVisualPalette } from './planetParamsBuilder';
import { elevationToSignedMeters } from './terrainFloatingOrigin';
import { cityHash01, resolveColonyEconomyProfile, type CityPoint } from './planetCityField';
import type { BatchQueryPointsFn } from './planetCityResolver';

export function normalize3(x: number, y: number, z: number): [number, number, number] {
  const l = Math.hypot(x, y, z) || 1;
  return [x / l, y / l, z / l];
}

export function buildTangentBasis(dir: readonly [number, number, number]): {
  east: [number, number, number];
  north: [number, number, number];
} {
  const upRef: [number, number, number] = Math.abs(dir[1]) > 0.92 ? [1, 0, 0] : [0, 1, 0];
  let ex = upRef[1] * dir[2] - upRef[2] * dir[1];
  let ey = upRef[2] * dir[0] - upRef[0] * dir[2];
  let ez = upRef[0] * dir[1] - upRef[1] * dir[0];
  const el = Math.hypot(ex, ey, ez) || 1;
  ex /= el;
  ey /= el;
  ez /= el;
  const nx = dir[1] * ez - dir[2] * ey;
  const ny = dir[2] * ex - dir[0] * ez;
  const nz = dir[0] * ey - dir[1] * ex;
  const nl = Math.hypot(nx, ny, nz) || 1;
  return { east: [ex, ey, ez], north: [nx / nl, ny / nl, nz / nl] };
}

function offsetDir(
  dir: readonly [number, number, number],
  east: readonly [number, number, number],
  north: readonly [number, number, number],
  angle: number,
  rad: number
): [number, number, number] {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  return normalize3(
    dir[0] + (east[0] * c + north[0] * s) * rad,
    dir[1] + (east[1] * c + north[1] * s) * rad,
    dir[2] + (east[2] * c + north[2] * s) * rad
  );
}

function clampSpRadius(resolvedRadiusM: number): number {
  const R = Math.max(100_000, resolvedRadiusM);
  return Math.max(0.00012, Math.min(0.0018, 145 / R));
}

function clampOpRadius(coreRadius: number, resolvedRadiusM: number): number {
  const R = Math.max(100_000, resolvedRadiusM);
  return Math.max(420 / R, Math.min(780 / R, coreRadius * 0.85));
}

/**
 * Selects K = 1..3 top largest cities to host discrete suburban Spaceports.
 */
export function computeSpaceportCount(
  cityCount: number,
  populationTotal?: number,
  designation?: ColonyDesignation
): number {
  if (cityCount <= 0) return 0;
  const bonus = resolveColonyEconomyProfile(designation).spaceportBonus;
  if (typeof populationTotal === 'number' && Number.isFinite(populationTotal) && populationTotal > 0) {
    const k = populationTotal >= 8e9 ? 3 : populationTotal >= 2e9 ? 2 : 1;
    return Math.min(cityCount, k + bonus);
  }
  if (designation === 'Capital' || cityCount >= 8) return Math.min(cityCount, 3 + bonus);
  if (cityCount >= 3) return Math.min(cityCount, 2 + bonus);
  return Math.min(cityCount, 1 + bonus);
}

const SP_ANGLES = 12;
const OP_ANGLES = 12;
const OP_RADII_STEPS = 2;
const SP_TAP_EPS_RAD = 0.0012;

interface DistrictProbeDescriptor {
  spSlots: Array<{ cityIdx: number; dir: [number, number, number]; start: number; count: 1 | 5 }>;
  opSlots: Array<{ cityIdx: number; dir: [number, number, number]; start: number; isFloat: boolean }>;
  allDirs: [number, number, number][];
}

function buildDistrictProbePlan(
  sites: readonly CityPoint[],
  params: PlanetParams,
  palette: Pick<PlanetVisualPalette, 'isNoSurface' | 'isMolten' | 'hasLiquid'>,
  resolvedRadiusM: number,
  populationTotal?: number,
  designation?: ColonyDesignation
): { plan: DistrictProbeDescriptor; topSet: Set<number> } {
  const k = computeSpaceportCount(sites.length, populationTotal, designation);
  const ranked = sites
    .map((s, idx) => ({ idx, suburbR: s.suburbRadius, coreR: s.coreRadius }))
    .sort((a, b) => b.suburbR - a.suburbR || b.coreR - a.coreR || a.idx - b.idx);
  const topSet = new Set(ranked.slice(0, k).map((r) => r.idx));

  const spSlots: DistrictProbeDescriptor['spSlots'] = [];
  const opSlots: DistrictProbeDescriptor['opSlots'] = [];
  const allDirs: [number, number, number][] = [];
  const hasLiquidWorld =
    palette.hasLiquid && !palette.isNoSurface && !palette.isMolten && params.seaLevel > 0.001;
  const safeR = Math.max(100_000, resolvedRadiusM);

  for (let ci = 0; ci < sites.length; ci++) {
    const city = sites[ci];
    const { east, north } = buildTangentBasis(city.dir);
    const angleBase = cityHash01(((params.planetSeed >>> 0) ^ Math.imul(ci + 31, 0x9e3779b1)) >>> 0) * Math.PI * 2;

    if (topSet.has(ci) && !palette.isNoSurface) {
      let lo = city.coreRadius * 1.1;
      let hi = Math.max(lo, city.suburbRadius * 0.85);
      if (city.isDomed) {
        const mainDomeRM = Math.max(220, Math.min(580, city.coreRadius * safeR * 1.1));
        lo = Math.max(city.coreRadius * 1.45, (mainDomeRM + 175) / safeR);
        hi = Math.max(lo + 140 / safeR, city.suburbRadius * 1.05);
      }
      const rSp = city.isFloating
        ? Math.max(lo, Math.min(hi, city.suburbRadius * 0.65))
        : Math.max(lo, Math.min(hi, lo + (hi - lo) * 0.42));
      for (let a = 0; a < SP_ANGLES; a++) {
        const ang = angleBase + (a / SP_ANGLES) * Math.PI * 2;
        const d = offsetDir(city.dir, east, north, ang, rSp);
        const start = allDirs.length;
        if (city.isFloating) {
          allDirs.push(d);
          spSlots.push({ cityIdx: ci, dir: d, start, count: 1 });
        } else {
          const tb = buildTangentBasis(d);
          allDirs.push(
            d,
            normalize3(d[0] + tb.east[0] * SP_TAP_EPS_RAD, d[1] + tb.east[1] * SP_TAP_EPS_RAD, d[2] + tb.east[2] * SP_TAP_EPS_RAD),
            normalize3(d[0] - tb.east[0] * SP_TAP_EPS_RAD, d[1] - tb.east[1] * SP_TAP_EPS_RAD, d[2] - tb.east[2] * SP_TAP_EPS_RAD),
            normalize3(d[0] + tb.north[0] * SP_TAP_EPS_RAD, d[1] + tb.north[1] * SP_TAP_EPS_RAD, d[2] + tb.north[2] * SP_TAP_EPS_RAD),
            normalize3(d[0] - tb.north[0] * SP_TAP_EPS_RAD, d[1] - tb.north[1] * SP_TAP_EPS_RAD, d[2] - tb.north[2] * SP_TAP_EPS_RAD)
          );
          spSlots.push({ cityIdx: ci, dir: d, start, count: 5 });
        }
      }
    }

    if (hasLiquidWorld) {
      if (city.isFloating) {
        const rOp = Math.max(city.coreRadius * 1.15, city.suburbRadius * 0.82);
        for (let a = 0; a < OP_ANGLES; a++) {
          const ang = angleBase + (a / OP_ANGLES) * Math.PI * 2 + Math.PI * 0.85;
          const d = offsetDir(city.dir, east, north, ang, rOp);
          opSlots.push({ cityIdx: ci, dir: d, start: allDirs.length, isFloat: true });
          allDirs.push(d);
        }
      } else {
        const rInner = city.coreRadius + (city.suburbRadius - city.coreRadius) * 0.32;
        const rOuter = city.coreRadius + (city.suburbRadius - city.coreRadius) * 0.82;
        const radii = [rInner, rOuter];
        for (let ri = 0; ri < OP_RADII_STEPS; ri++) {
          for (let a = 0; a < OP_ANGLES; a++) {
            const ang = angleBase + (a / OP_ANGLES) * Math.PI * 2;
            const d = offsetDir(city.dir, east, north, ang, radii[ri]);
            opSlots.push({ cityIdx: ci, dir: d, start: allDirs.length, isFloat: false });
            allDirs.push(d);
          }
        }
      }
    }
  }

  return { plan: { spSlots, opSlots, allDirs }, topSet };
}

function dot3(a: readonly [number, number, number], b: readonly [number, number, number]): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

/**
 * Pure assignment function usable in unit tests without WebGPU.
 */
export function assignCityDistrictsFromSamples(
  sites: readonly CityPoint[],
  plan: DistrictProbeDescriptor,
  topSet: Set<number>,
  samples: readonly GpuPlanetPointSample[] | null,
  params: PlanetParams,
  palette: Pick<PlanetVisualPalette, 'isNoSurface' | 'isMolten' | 'hasLiquid' | 'freezingPointK'>,
  resolvedRadiusM: number
): CityPoint[] {
  const out: CityPoint[] = sites.map((s) => ({
    ...s,
    hasSpaceport: false,
    spaceportPos: undefined,
    spaceportRadius: 0,
    hasOceanPort: false,
    oceanPortPos: undefined,
    oceanPortRadius: 0,
  }));

  const hasOcean = palette.hasLiquid && !palette.isNoSurface && params.seaLevel > 0.001;
  const hasFreeze = palette.freezingPointK > 1 && !palette.isMolten;
  const denom = Math.max(1e-3, 2 * SP_TAP_EPS_RAD * Math.max(1000, resolvedRadiusM));

  // Direct outer-deck placement for cloud cities on gas/ice giants
  if (palette.isNoSurface) {
    for (const ci of topSet) {
      const city = out[ci];
      const { east, north } = buildTangentBasis(city.dir);
      const ang = cityHash01(((params.planetSeed >>> 0) ^ Math.imul(ci + 31, 0x9e3779b1)) >>> 0) * Math.PI * 2;
      const rSp = Math.max(city.coreRadius * 1.1, Math.min(city.suburbRadius * 0.85, city.suburbRadius * 0.65));
      city.hasSpaceport = true;
      city.spaceportPos = offsetDir(city.dir, east, north, ang, rSp);
      city.spaceportRadius = clampSpRadius(resolvedRadiusM);
    }
    return out;
  }

  // Spaceport selection for top-K cities
  if (samples) {
    const spBest = new Map<number, { dir: [number, number, number]; slope: number; isIce: boolean }>();
    for (const slot of plan.spSlots) {
      const city = out[slot.cityIdx];
      if (slot.count === 1) {
        const s = samples[slot.start];
        if (!s) continue;
        if (hasFreeze && s.temperatureK <= palette.freezingPointK + 8.0) continue;
        if (!spBest.has(slot.cityIdx)) {
          spBest.set(slot.cityIdx, { dir: slot.dir, slope: 0, isIce: false });
        }
        continue;
      }

      let ok = true;
      let anyIce = false;
      const heights: number[] = [];
      for (let t = 0; t < 5; t++) {
        const s = samples[slot.start + t];
        if (!s) { ok = false; break; }
        if (hasOcean && s.elevation <= params.seaLevel + 0.01) { ok = false; break; }
        const altNorm =
          params.seaLevel > 0.001
            ? Math.max(0, Math.min(1, (s.elevation - params.seaLevel) / Math.max(0.01, 1 - params.seaLevel)))
            : s.elevation;
        if (altNorm > 0.46) { ok = false; break; }
        const tapIce = hasFreeze && s.temperatureK <= palette.freezingPointK + 8.0;
        if (tapIce) {
          if (!city.isDomed) { ok = false; break; }
          anyIce = true;
        }
        heights.push(
          elevationToSignedMeters(
            s.elevation,
            params.seaLevel,
            palette.hasLiquid,
            palette.isNoSurface,
            params.maxElevationMeters
          )
        );
      }
      if (!ok || heights.length < 5) continue;
      const macroSlope = Math.hypot(Math.abs(heights[1] - heights[2]), Math.abs(heights[3] - heights[4])) / denom;
      if (macroSlope > 0.085) continue;

      const prev = spBest.get(slot.cityIdx);
      const better = !prev || (prev.isIce && !anyIce) || (prev.isIce === anyIce && macroSlope < prev.slope);
      if (better) spBest.set(slot.cityIdx, { dir: slot.dir, slope: macroSlope, isIce: anyIce });
    }

    for (const [ci, best] of spBest) {
      out[ci].hasSpaceport = true;
      out[ci].spaceportPos = best.dir;
      out[ci].spaceportRadius = clampSpRadius(resolvedRadiusM);
    }

    // Ocean Port selection across floating outer perimeters & true coastal shorelines
    if (hasOcean) {
      const opBest = new Map<number, { dir: [number, number, number]; score: number }>();
      for (const slot of plan.opSlots) {
        const s = samples[slot.start];
        if (!s) continue;
        const city = out[slot.cityIdx];
        if (hasFreeze && s.temperatureK <= palette.freezingPointK + 8.0) continue;

        let score: number;
        if (slot.isFloat) {
          // Prefer opposite side of buoyant megaplatform from spaceport
          const dotSp = city.hasSpaceport && city.spaceportPos ? dot3(slot.dir, city.spaceportPos) : -1;
          score = dotSp; // lower is farther from spaceport
        } else {
          // Strictly require true seashore proximity (never far inland or deep abyssal ocean)
          const distFromSea = Math.abs(s.elevation - params.seaLevel);
          if (distFromSea > 0.018) continue;
          const overlapPen =
            city.hasSpaceport && city.spaceportPos && dot3(slot.dir, city.spaceportPos) > Math.cos(city.coreRadius * 1.4)
              ? 1.0
              : 0.0;
          score = distFromSea + overlapPen;
        }
        const prev = opBest.get(slot.cityIdx);
        if (!prev || score < prev.score) {
          opBest.set(slot.cityIdx, { dir: slot.dir, score });
        }
      }

      for (const [ci, best] of opBest) {
        out[ci].hasOceanPort = true;
        out[ci].oceanPortPos = best.dir;
        out[ci].oceanPortRadius = clampOpRadius(out[ci].coreRadius, resolvedRadiusM);
      }

      // Always guarantee an Ocean Port on floating ocean cities (outer perimeter opposite Spaceport)
      for (let ci = 0; ci < out.length; ci++) {
        const city = out[ci];
        if (!city.isFloating || city.hasOceanPort) continue;
        const { east, north } = buildTangentBasis(city.dir);
        const rOp = Math.max(city.coreRadius * 1.15, city.suburbRadius * 0.82);
        const baseAng =
          cityHash01(((params.planetSeed >>> 0) ^ Math.imul(ci + 31, 0x9e3779b1)) >>> 0) * Math.PI * 2 + Math.PI;
        city.hasOceanPort = true;
        city.oceanPortPos = offsetDir(city.dir, east, north, baseAng, rOp);
        city.oceanPortRadius = clampOpRadius(city.coreRadius, resolvedRadiusM);
      }
    }
  }

  return out;
}

/**
 * Single batched GPU query assigning suburban Spaceports (top K cities) and coastal/perimeter
 * Ocean Ports to all resolved `CityPoint` records.
 */
export async function assignCityDistrictsGpu(
  sites: readonly CityPoint[],
  params: PlanetParams,
  palette: Pick<PlanetVisualPalette, 'isNoSurface' | 'isMolten' | 'hasLiquid' | 'freezingPointK'>,
  resolvedRadiusM: number,
  populationTotal: number | undefined,
  designation: ColonyDesignation | undefined,
  batchQueryFn: BatchQueryPointsFn
): Promise<CityPoint[]> {
  if (sites.length === 0) return [];
  const { plan, topSet } = buildDistrictProbePlan(sites, params, palette, resolvedRadiusM, populationTotal, designation);
  if (plan.allDirs.length === 0) {
    return assignCityDistrictsFromSamples(sites, plan, topSet, null, params, palette, resolvedRadiusM);
  }
  const samples = await batchQueryFn(plan.allDirs, params);
  return assignCityDistrictsFromSamples(sites, plan, topSet, samples, params, palette, resolvedRadiusM);
}
