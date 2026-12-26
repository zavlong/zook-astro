/**
 * Zook Astro — Pure CPU Mirror of `terrainCityField.wgsl` & Discrete Flat Non-Ice City Placement
 *
 * Replaces the continuous Voronoi density field with discrete random colony city sites:
 *   - Count = `max(1, min(32, round(population / 1e9)))` (1 per billion people, minimum 1)
 *   - Strictly dry land (`elevation > seaLevel + 0.015` across 5-tap footprint)
 *   - Strictly never on ice (`temperatureK > freezingPointK + 8.0` and non-alpine across 5 taps)
 *   - Strictly flat land (`macroSlope <= 0.055`, fallback pass `<= 0.10`, `altNorm <= 0.46`)
 *   - Zero React/DOM dependencies; bit-exact parity with WGSL `evalSingleCitySite()`.
 */

import type { ColonyDesignation } from '../../../data/empireData';
import type { RealisticPlanetBody } from '../../../data/starSystemData';
import type { RealisticMoon } from '../../../../types/astrophysics';
import type { SurfacePointTelemetry } from '../../../../components/stargen/surface/data/surfaceModelData';
import { PLANET_TECTONIC_MODE, type PlanetParams } from './planetParams';
import type { GpuPlanetPointSample, PlanetVisualPalette } from './planetParamsBuilder';
import { compressSurfaceRadiusM, elevationToSignedMeters } from './terrainFloatingOrigin';

export const MAX_COLONY_CITIES = 32;
export const CITY_BIOME_COLOR = '#8d99ae';
export const FLOATING_OCEAN_CITY_BIOME_COLOR = '#7cc6e8';
export const FLOATING_CLOUD_CITY_BIOME_COLOR = '#d8b468';
export const FLOATING_OCEAN_DECK_ALT_M = 3.0;
export const FLOATING_CLOUD_DECK_ALT_M = 240.0;

export type ColonyCityPlacementMode = 'none' | 'land' | 'floating-ocean' | 'floating-cloud';

export function resolveColonyCityPlacementMode(
  params: Pick<PlanetParams, 'seaLevel' | 'tectonicMode'>,
  palette: Pick<PlanetVisualPalette, 'isNoSurface' | 'isMolten' | 'hasLiquid'>
): ColonyCityPlacementMode {
  if (palette.isNoSurface) return 'floating-cloud';
  if (palette.isMolten || params.tectonicMode === PLANET_TECTONIC_MODE.OCEAN_ICE_SHELL) {
    return 'none';
  }
  if (palette.hasLiquid && params.seaLevel >= 0.98) {
    return 'floating-ocean';
  }
  return 'land';
}

export function cityPlacementModeToFloat(mode: ColonyCityPlacementMode): number {
  if (mode === 'floating-ocean') return 1.0;
  if (mode === 'floating-cloud') return 2.0;
  return 0.0;
}

export interface ColonyCitySite {
  dir: [number, number, number];
  lat: number;
  lon: number;
  radiusRad: number;
  seed: number;
}

export interface ColonyCitySample {
  cityDensity: number;
  cellSeed: number;
}

export interface CityCandidateTaps {
  dir: [number, number, number];
  samples: readonly [
    GpuPlanetPointSample, // center
    GpuPlanetPointSample, // +east
    GpuPlanetPointSample, // -east
    GpuPlanetPointSample, // +north
    GpuPlanetPointSample, // -north
  ];
}

export function colonyDesignationToTypeIndex(designation?: ColonyDesignation): number {
  switch (designation) {
    case 'Capital':
      return 0;
    case 'Colony':
      return 1;
    case 'Industrial Hub':
      return 2;
    case 'Agri-World':
      return 3;
    case 'Mining Outpost':
      return 4;
    case 'Research Station':
      return 5;
    default:
      return -1;
  }
}

export function computeColonyPressurizedMode(
  palette: Pick<PlanetVisualPalette, 'hasBiosphere' | 'freezingPointK'>,
  pressureBar: number,
  tempK: number
): boolean {
  if (!palette.hasBiosphere) return true;
  if (pressureBar < 0.25 || pressureBar > 8.0) return true;
  if (palette.freezingPointK > 1) {
    if (tempK < palette.freezingPointK - 10 || tempK > palette.freezingPointK + 55) {
      return true;
    }
  }
  return false;
}

function cityHashU32(x: number): number {
  let h = x >>> 0;
  h = (h ^ (h >>> 16)) >>> 0;
  h = Math.imul(h, 0x85ebca6b) >>> 0;
  h = (h ^ (h >>> 13)) >>> 0;
  h = Math.imul(h, 0xc2b2ae35) >>> 0;
  h = (h ^ (h >>> 16)) >>> 0;
  return h >>> 0;
}

function cityHash01(x: number): number {
  return (cityHashU32(x) & 0xffffff) / 16777216;
}

function citySmooth01(lo: number, hi: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - lo) / Math.max(1e-5, hi - lo)));
  return t * t * (3 - 2 * t);
}

/**
 * Target discrete city count: 1 per billion people (rounded, clamped to `[1, 32]`).
 * When population has not loaded yet, falls back to a deterministic count matching
 * `backend-go/internal/engines/sector/colony_stats.go`.
 */
export function computeTargetCityCount(
  populationTotal?: number,
  designation?: ColonyDesignation,
  seed = 0
): number {
  if (
    typeof populationTotal === 'number' &&
    Number.isFinite(populationTotal) &&
    populationTotal > 0
  ) {
    return Math.max(1, Math.min(MAX_COLONY_CITIES, Math.round(populationTotal / 1_000_000_000)));
  }
  const r = cityHash01((seed ^ 0x51f15e3d) >>> 0);
  switch (designation) {
    case 'Capital':
      return 6 + Math.floor(r * 9); // 6..14
    case 'Industrial Hub':
      return 2 + Math.floor(r * 4); // 2..5
    case 'Agri-World':
      return 1 + Math.floor(r * 3); // 1..3
    case 'Colony':
      return 1 + Math.floor(r * 2); // 1..2
    case 'Mining Outpost':
    case 'Research Station':
      return 1;
    default:
      return 0;
  }
}

/**
 * Bit-exact CPU mirror of WGSL `evalSingleCitySite(dNorm, site, siteIndex, seed)`.
 */
export function evalSingleCitySiteCpu(
  dir3D: readonly [number, number, number],
  site: Pick<ColonyCitySite, 'dir' | 'radiusRad'>,
  siteIndex: number,
  seed: number
): ColonyCitySample {
  const rad = site.radiusRad;
  if (rad <= 0.0001) {
    return { cityDensity: 0, cellSeed: 0 };
  }
  const len = Math.hypot(dir3D[0], dir3D[1], dir3D[2]) || 1;
  const dx = dir3D[0] / len - site.dir[0];
  const dy = dir3D[1] / len - site.dir[1];
  const dz = dir3D[2] / len - site.dir[2];
  const dist = Math.hypot(dx, dy, dz);
  if (dist >= rad * 1.32) {
    return { cityDensity: 0, cellSeed: 0 };
  }

  const sU = ((seed >>> 0) ^ Math.imul((siteIndex + 1) >>> 0, 0x9e3779b1)) >>> 0;
  const h1 = cityHash01((sU ^ 0x165667b1) >>> 0);
  const h2 = cityHash01((sU ^ 0x94d049bb) >>> 0);
  const invD = 1 / Math.max(dist, 1e-4);
  const ndx = dx * invD;
  const ndy = dy * invD;
  const ndz = dz * invD;
  const lobe =
    0.85 +
    0.14 * Math.sin(ndx * 7.0 + ndz * 5.0 + h2 * 6.2831853) +
    0.10 * Math.cos(ndy * 6.0 - ndx * 4.0 + h1 * 6.2831853);
  const effDist = dist / Math.max(0.001, rad * lobe);
  const density = 1.0 - citySmooth01(0.08, 1.02, effDist);
  return {
    cityDensity: Math.max(0, Math.min(1, density)),
    cellSeed: h2,
  };
}

export function sampleColonyCitySitesCpu(
  dir3D: readonly [number, number, number],
  sites: readonly ColonyCitySite[],
  seed: number
): ColonyCitySample {
  let bestDensity = 0;
  let bestSeed = 0;
  const count = Math.min(sites.length, MAX_COLONY_CITIES);
  for (let i = 0; i < count; i++) {
    const smp = evalSingleCitySiteCpu(dir3D, sites[i], i, seed);
    if (smp.cityDensity > bestDensity) {
      bestDensity = smp.cityDensity;
      bestSeed = smp.cellSeed;
    }
  }
  return { cityDensity: bestDensity, cellSeed: bestSeed };
}

/**
 * Packs up to `MAX_COLONY_CITIES` sites as `vec4(dir.x, dir.y, dir.z, radiusRad)`
 * into `target` starting at `floatOffset`. Zero-pads unused slots. Returns count.
 */
export function packCitySitesFloat32(
  sites: readonly ColonyCitySite[] | undefined,
  target: Float32Array,
  floatOffset: number
): number {
  const count = sites ? Math.min(sites.length, MAX_COLONY_CITIES) : 0;
  for (let i = 0; i < MAX_COLONY_CITIES; i++) {
    const base = floatOffset + i * 4;
    if (i < count && sites) {
      const s = sites[i];
      target[base + 0] = s.dir[0];
      target[base + 1] = s.dir[1];
      target[base + 2] = s.dir[2];
      target[base + 3] = s.radiusRad;
    } else {
      target[base + 0] = 0;
      target[base + 1] = 0;
      target[base + 2] = 0;
      target[base + 3] = 0;
    }
  }
  return count;
}

function buildTangentBasis(dir: readonly [number, number, number]): {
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

function normalize3(x: number, y: number, z: number): [number, number, number] {
  const l = Math.hypot(x, y, z) || 1;
  return [x / l, y / l, z / l];
}

export function generateRandomCityCandidateDirs(
  seed: number,
  candidateCount = 180
): [number, number, number][] {
  const dirs: [number, number, number][] = [];
  for (let i = 0; i < candidateCount; i++) {
    const h0 = cityHash01(((seed >>> 0) ^ Math.imul(i + 1, 0x9e3779b1) ^ 0x27d4eb2f) >>> 0);
    const h1 = cityHash01(((seed >>> 0) ^ Math.imul(i + 1, 0x85ebca77) ^ 0x165667b1) >>> 0);
    // Uniform area distribution on unit sphere, slightly trimmed away from extreme poles
    const y = (h0 * 2 - 1) * 0.92;
    const rad = Math.sqrt(Math.max(0, 1 - y * y));
    const phi = h1 * Math.PI * 2;
    dirs.push([Math.cos(phi) * rad, y, Math.sin(phi) * rad]);
  }
  return dirs;
}

function cityRadiusForSite(
  designation: ColonyDesignation | undefined,
  siteIndex: number,
  seed: number
): number {
  const h = cityHash01(((seed >>> 0) ^ Math.imul(siteIndex + 11, 0xc2b2ae35)) >>> 0);
  let r: number;
  switch (designation) {
    case 'Capital':
      r = 0.024 + h * 0.010;
      break;
    case 'Industrial Hub':
    case 'Colony':
    case 'Agri-World':
      r = 0.018 + h * 0.008;
      break;
    default:
      r = 0.014 + h * 0.005;
      break;
  }
  return siteIndex === 0 ? r * 1.18 : r;
}

/**
 * Pure selector enforcing:
 *   - No gas giants, molten worlds, or global ocean-ice shells
 *   - Dry land across all 5 taps (`elevation > seaLevel + 0.015`)
 *   - Never on ice across all 5 taps (`temperatureK > freezingPointK + 8.0` and non-alpine)
 *   - Flat land (`altNorm <= 0.46`, `macroSlope <= 0.055` primary, `<= 0.10` fallback)
 *   - Non-overlapping spacing (`dot(a, b) <= cos(rA + rB + 0.045)`)
 */
export function selectFlatNonIceCitySites(
  candidates: readonly CityCandidateTaps[],
  params: PlanetParams,
  palette: Pick<
    PlanetVisualPalette,
    'isNoSurface' | 'isMolten' | 'hasLiquid' | 'freezingPointK'
  >,
  resolvedRadiusM: number,
  targetCount: number,
  designation?: ColonyDesignation,
  epsRad = 0.0075
): ColonyCitySite[] {
  const mode = resolveColonyCityPlacementMode(params, palette);
  if (targetCount <= 0 || mode === 'none') {
    return [];
  }

  if (mode === 'floating-cloud') {
    const picked: ColonyCitySite[] = [];
    for (const cand of candidates) {
      if (picked.length >= targetCount) break;
      // Keep cloud cities within equatorial / mid-latitude bands away from polar vortices
      if (Math.abs(cand.dir[1]) > 0.76) continue;
      const rad = cityRadiusForSite(designation, picked.length, params.planetSeed);
      let tooClose = false;
      for (const existing of picked) {
        const dot =
          cand.dir[0] * existing.dir[0] +
          cand.dir[1] * existing.dir[1] +
          cand.dir[2] * existing.dir[2];
        const minCos = Math.cos(Math.min(Math.PI, rad + existing.radiusRad + 0.06));
        if (dot > minCos) {
          tooClose = true;
          break;
        }
      }
      if (tooClose) continue;
      const lat = +(Math.asin(Math.max(-1, Math.min(1, cand.dir[1]))) * (180 / Math.PI)).toFixed(2);
      const lon = +(Math.atan2(cand.dir[0], cand.dir[2]) * (180 / Math.PI)).toFixed(2);
      const siteSeed = cityHash01(
        ((params.planetSeed >>> 0) ^ Math.imul(picked.length + 1, 0x9e3779b1)) >>> 0
      );
      picked.push({
        dir: [cand.dir[0], cand.dir[1], cand.dir[2]],
        lat,
        lon,
        radiusRad: rad,
        seed: siteSeed,
      });
    }
    return picked;
  }

  const hasOcean = palette.hasLiquid && params.seaLevel > 0.001;
  const hasFreeze = palette.freezingPointK > 1;
  const denom = Math.max(1e-3, 2 * epsRad * Math.max(1000, resolvedRadiusM));

  const valid: Array<{ dir: [number, number, number]; slope: number }> = [];

  for (const cand of candidates) {
    let ok = true;
    const heightsM: number[] = [];
    for (let t = 0; t < 5; t++) {
      const s = cand.samples[t];
      if (!s) {
        ok = false;
        break;
      }
      if (hasFreeze && s.temperatureK <= palette.freezingPointK + 8.0) {
        ok = false;
        break;
      }
      if (mode === 'floating-ocean') {
        heightsM.push(FLOATING_OCEAN_DECK_ALT_M);
        continue;
      }
      if (hasOcean && s.elevation <= params.seaLevel + 0.015) {
        ok = false;
        break;
      }
      const altNorm =
        params.seaLevel > 0.001
          ? Math.max(0, Math.min(1, (s.elevation - params.seaLevel) / Math.max(0.01, 1 - params.seaLevel)))
          : s.elevation;
      if (altNorm > 0.46) {
        ok = false;
        break;
      }
      if (hasFreeze && altNorm > 0.45 && s.temperatureK < palette.freezingPointK + 18.0) {
        ok = false;
        break;
      }
      heightsM.push(
        elevationToSignedMeters(
          s.elevation,
          params.seaLevel,
          palette.hasLiquid,
          palette.isNoSurface,
          params.maxElevationMeters
        )
      );
    }
    if (!ok || heightsM.length < 5) continue;

    if (mode === 'floating-ocean') {
      valid.push({ dir: cand.dir, slope: 0 });
      continue;
    }

    const dE = Math.abs(heightsM[1] - heightsM[2]);
    const dN = Math.abs(heightsM[3] - heightsM[4]);
    const macroSlope = Math.hypot(dE, dN) / denom;
    if (macroSlope <= 0.10) {
      valid.push({ dir: cand.dir, slope: macroSlope });
    }
  }

  const picked: ColonyCitySite[] = [];
  const tryPick = (maxSlope: number) => {
    for (const v of valid) {
      if (picked.length >= targetCount) break;
      if (v.slope > maxSlope) continue;
      const rad = cityRadiusForSite(designation, picked.length, params.planetSeed);
      let tooClose = false;
      for (const existing of picked) {
        const dot =
          v.dir[0] * existing.dir[0] +
          v.dir[1] * existing.dir[1] +
          v.dir[2] * existing.dir[2];
        const minCos = Math.cos(Math.min(Math.PI, rad + existing.radiusRad + 0.045));
        if (dot > minCos) {
          tooClose = true;
          break;
        }
      }
      if (tooClose) continue;
      const lat = +(Math.asin(Math.max(-1, Math.min(1, v.dir[1]))) * (180 / Math.PI)).toFixed(2);
      const lon = +(Math.atan2(v.dir[0], v.dir[2]) * (180 / Math.PI)).toFixed(2);
      const siteSeed = cityHash01(
        ((params.planetSeed >>> 0) ^ Math.imul(picked.length + 1, 0x9e3779b1)) >>> 0
      );
      picked.push({
        dir: [v.dir[0], v.dir[1], v.dir[2]],
        lat,
        lon,
        radiusRad: rad,
        seed: siteSeed,
      });
    }
  };

  // Pass 1: strictly flat plains; Pass 2: gently rolling fallback if fewer than targetCount found
  tryPick(0.055);
  if (picked.length < targetCount) {
    tryPick(0.10);
  }
  return picked;
}

export type BatchQueryPointsFn = (
  dirs: ReadonlyArray<readonly [number, number, number]>,
  params: PlanetParams
) => Promise<GpuPlanetPointSample[] | null>;

const resolvedCityCache = new Map<string, ColonyCitySite[]>();
const MAX_CITY_CACHE_ENTRIES = 64;

/**
 * Resolves and caches discrete random flat non-ice city sites using a single batched GPU
 * 5-tap elevation/temperature query (180 candidates × 5 taps = 900 samples).
 */
export async function resolveColonyCitySitesGpu(
  params: PlanetParams,
  palette: PlanetVisualPalette,
  planet: RealisticPlanetBody,
  moon: RealisticMoon | null | undefined,
  colonyDesignation: ColonyDesignation | undefined,
  colonyPopulation: number | undefined,
  batchQueryFn: BatchQueryPointsFn
): Promise<ColonyCitySite[]> {
  const mode = resolveColonyCityPlacementMode(params, palette);
  if (!colonyDesignation || mode === 'none') {
    return [];
  }

  const targetCount = computeTargetCityCount(colonyPopulation, colonyDesignation, params.planetSeed);
  if (targetCount <= 0) return [];

  const rawRadiusM = moon
    ? Math.max(150_000, (moon.radiusKm || 1737) * 1000)
    : Math.max(1_000_000, (planet.radiusEarth || 1.0) * 6_371_000);
  const resolvedRadiusM = compressSurfaceRadiusM(rawRadiusM);
  const key = `${params.planetSeed}|${mode}|${colonyDesignation}|${targetCount}|${Math.round(resolvedRadiusM)}`;
  const cached = resolvedCityCache.get(key);
  if (cached) return cached;

  const epsRad = 0.0075;
  const candidateDirs = generateRandomCityCandidateDirs(params.planetSeed, 180);

  let sites: ColonyCitySite[];
  if (mode === 'floating-cloud') {
    const dummyTap: GpuPlanetPointSample = {
      elevation: 0.5,
      temperatureK: params.eqTemp,
      moisture: 0,
      cloudDensity: 0.5,
    };
    const packed: CityCandidateTaps[] = candidateDirs.map((dir) => ({
      dir,
      samples: [dummyTap, dummyTap, dummyTap, dummyTap, dummyTap],
    }));
    sites = selectFlatNonIceCitySites(
      packed,
      params,
      palette,
      resolvedRadiusM,
      targetCount,
      colonyDesignation,
      epsRad
    );
  } else {
    const allDirs: [number, number, number][] = [];
    for (const d of candidateDirs) {
      const { east, north } = buildTangentBasis(d);
      allDirs.push(
        d,
        normalize3(d[0] + east[0] * epsRad, d[1] + east[1] * epsRad, d[2] + east[2] * epsRad),
        normalize3(d[0] - east[0] * epsRad, d[1] - east[1] * epsRad, d[2] - east[2] * epsRad),
        normalize3(d[0] + north[0] * epsRad, d[1] + north[1] * epsRad, d[2] + north[2] * epsRad),
        normalize3(d[0] - north[0] * epsRad, d[1] - north[1] * epsRad, d[2] - north[2] * epsRad)
      );
    }

    const samples = await batchQueryFn(allDirs, params);
    if (!samples || samples.length < allDirs.length) return [];

    const packed: CityCandidateTaps[] = candidateDirs.map((dir, i) => {
      const b = i * 5;
      return {
        dir,
        samples: [samples[b], samples[b + 1], samples[b + 2], samples[b + 3], samples[b + 4]],
      };
    });

    sites = selectFlatNonIceCitySites(
      packed,
      params,
      palette,
      resolvedRadiusM,
      targetCount,
      colonyDesignation,
      epsRad
    );
  }

  if (resolvedCityCache.size >= MAX_CITY_CACHE_ENTRIES) {
    const firstKey = resolvedCityCache.keys().next().value;
    if (firstKey !== undefined) resolvedCityCache.delete(firstKey);
  }
  resolvedCityCache.set(key, sites);
  return sites;
}

/**
 * Overrides telemetry biome to `Colony Metropolis` / `Colony City` when hovering or
 * standing inside a discrete flat non-ice city site.
 */
export function applyCityBiomeToTelemetry(
  telemetry: SurfacePointTelemetry,
  dir3D: readonly [number, number, number],
  raw: GpuPlanetPointSample | null | undefined,
  params: PlanetParams,
  palette: Pick<PlanetVisualPalette, 'isNoSurface' | 'isMolten' | 'hasLiquid' | 'freezingPointK'>,
  sites: readonly ColonyCitySite[] | undefined,
  colonyDesignation?: ColonyDesignation,
  slope?: number
): SurfacePointTelemetry {
  if (!sites || sites.length === 0) {
    return telemetry;
  }
  const mode = resolveColonyCityPlacementMode(params, palette);
  if (mode === 'none') {
    return telemetry;
  }
  if (mode !== 'floating-cloud' && !raw) {
    return telemetry;
  }
  if (mode === 'land') {
    if (telemetry.isOcean) return telemetry;
    if (palette.hasLiquid && params.seaLevel > 0.001 && raw!.elevation <= params.seaLevel + 0.004) {
      return telemetry;
    }
    if (slope !== undefined && slope >= 0.14) return telemetry;
  }
  if (
    mode !== 'floating-cloud' &&
    palette.freezingPointK > 1 &&
    raw!.temperatureK <= palette.freezingPointK + 8.0
  ) {
    return telemetry;
  }

  const smp = sampleColonyCitySitesCpu(dir3D, sites, params.planetSeed);
  if (smp.cityDensity < 0.16) {
    return telemetry;
  }

  if (mode === 'floating-ocean') {
    const deckElevM = Math.max(telemetry.elevationMeters, Math.round(FLOATING_OCEAN_DECK_ALT_M));
    return {
      ...telemetry,
      isOcean: false,
      elevationMeters: deckElevM,
      elevationKm: +(deckElevM / 1000).toFixed(2),
      biome:
        colonyDesignation === 'Capital' && smp.cityDensity >= 0.52
          ? 'Floating Metropolis'
          : 'Floating City',
      biomeColor: FLOATING_OCEAN_CITY_BIOME_COLOR,
      featureName: smp.cityDensity >= 0.58 ? 'Pelagic Arcology Deck' : 'Buoyant Habitat Platform',
    };
  }

  if (mode === 'floating-cloud') {
    return {
      ...telemetry,
      isOcean: false,
      biome:
        colonyDesignation === 'Capital' && smp.cityDensity >= 0.52
          ? 'Cloud Metropolis'
          : 'Floating Cloud City',
      biomeColor: FLOATING_CLOUD_CITY_BIOME_COLOR,
      featureName:
        smp.cityDensity >= 0.58 ? 'Aerostat Spire Deck' : 'Stratospheric Float Platform',
    };
  }

  return {
    ...telemetry,
    biome:
      colonyDesignation === 'Capital' && smp.cityDensity >= 0.52
        ? 'Colony Metropolis'
        : 'Colony City',
    biomeColor: CITY_BIOME_COLOR,
    featureName: smp.cityDensity >= 0.58 ? 'Metropolitan Core' : 'Urban District',
  };
}
