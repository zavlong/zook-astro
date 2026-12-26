/**
 * Zook Astro — Discrete City Rejection-Sampling Resolver & Biome Telemetry Override
 *
 * Extracted from `planetCityField.ts` so both modules stay crisp and under 500 lines.
 */

import type { AlienPhenotypeId, ColonyDesignation } from '../../../data/empireData';
import type { RealisticPlanetBody } from '../../../data/starSystemData';
import type { RealisticMoon } from '../../../../types/astrophysics';
import type { SurfacePointTelemetry } from '../../../../components/stargen/surface/data/surfaceModelData';
import type { PlanetParams } from './planetParams';
import type { GpuPlanetPointSample, PlanetVisualPalette } from './planetParamsBuilder';
import { compressSurfaceRadiusM, elevationToSignedMeters } from './terrainFloatingOrigin';
import {
  AGRICULTURE_BIOME_COLOR,
  CITY_BIOME_DOWNTOWN,
  CITY_BIOME_NONE,
  DOWNTOWN_BIOME_COLOR,
  FLOATING_CLOUD_CITY_BIOME_COLOR,
  FLOATING_OCEAN_CITY_BIOME_COLOR,
  FLOATING_OCEAN_DECK_ALT_M,
  SUBURBS_BIOME_COLOR,
  cityHash01,
  cityRadiiForSite,
  computeAgriPopFactor,
  computeTargetCityCount,
  evalAgriSuitabilityCpu,
  generateRandomCityCandidateDirs,
  resolveColonyCityPlacementMode,
  sampleColonyCitySitesCpu,
  type CityPoint,
} from './planetCityField';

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

export type BatchQueryPointsFn = (
  dirs: ReadonlyArray<readonly [number, number, number]>,
  params: PlanetParams
) => Promise<GpuPlanetPointSample[] | null>;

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

function buildCityPoint(
  dir: readonly [number, number, number],
  siteIndex: number,
  seed: number,
  designation?: ColonyDesignation
): CityPoint {
  const { coreRadius, suburbRadius } = cityRadiiForSite(designation, siteIndex, seed);
  const lat = +(Math.asin(Math.max(-1, Math.min(1, dir[1]))) * (180 / Math.PI)).toFixed(2);
  const lon = +(Math.atan2(dir[0], dir[2]) * (180 / Math.PI)).toFixed(2);
  const siteSeed = cityHash01(((seed >>> 0) ^ Math.imul(siteIndex + 1, 0x9e3779b1)) >>> 0);
  return {
    dir: [dir[0], dir[1], dir[2]],
    lat,
    lon,
    coreRadius,
    suburbRadius,
    radiusRad: suburbRadius,
    seed: siteSeed,
  };
}

function isNonOverlapping(
  dir: readonly [number, number, number],
  coreRadius: number,
  existing: readonly CityPoint[],
  padRad = 0.055
): boolean {
  for (const e of existing) {
    const dot = dir[0] * e.dir[0] + dir[1] * e.dir[1] + dir[2] * e.dir[2];
    const minCos = Math.cos(Math.min(Math.PI, coreRadius + e.coreRadius + padRad));
    if (dot > minCos) return false;
  }
  return true;
}

/**
 * Pure selector enforcing:
 *   - No gas giants (except floating-cloud), molten worlds, or global ocean-ice shells
 *   - Dry land across all 5 finite-difference taps (`elevation > seaLevel + 0.015`)
 *   - Never on ice across all 5 taps (`temperatureK > freezingPointK + 8.0` and non-alpine)
 *   - Flat land (`altNorm <= 0.46`, `macroSlope <= 0.055` primary, `<= 0.095` fallback)
 *   - Non-overlapping spacing (`dot(a, b) <= cos(coreA + coreB + 0.055)`)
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
  epsRad = 0.0075,
  existingSites: readonly CityPoint[] = []
): CityPoint[] {
  const mode = resolveColonyCityPlacementMode(params, palette);
  if (targetCount <= 0 || mode === 'none') {
    return [...existingSites];
  }

  const picked: CityPoint[] = [...existingSites];
  if (picked.length >= targetCount) return picked.slice(0, targetCount);

  if (mode === 'floating-cloud') {
    for (const cand of candidates) {
      if (picked.length >= targetCount) break;
      if (Math.abs(cand.dir[1]) > 0.76) continue;
      const { coreRadius } = cityRadiiForSite(designation, picked.length, params.planetSeed);
      if (!isNonOverlapping(cand.dir, coreRadius, picked, 0.06)) continue;
      picked.push(buildCityPoint(cand.dir, picked.length, params.planetSeed, designation));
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
    if (macroSlope <= 0.095) {
      valid.push({ dir: cand.dir, slope: macroSlope });
    }
  }

  const tryPick = (maxSlope: number) => {
    for (const v of valid) {
      if (picked.length >= targetCount) break;
      if (v.slope > maxSlope) continue;
      const { coreRadius } = cityRadiiForSite(designation, picked.length, params.planetSeed);
      if (!isNonOverlapping(v.dir, coreRadius, picked, 0.055)) continue;
      picked.push(buildCityPoint(v.dir, picked.length, params.planetSeed, designation));
    }
  };

  tryPick(0.055);
  if (picked.length < targetCount) {
    tryPick(0.095);
  }
  return picked;
}

const resolvedCityCache = new Map<string, CityPoint[]>();
const MAX_CITY_CACHE_ENTRIES = 64;
const BATCH_SIZE = 240;
const MAX_REJECTION_BATCHES = 3; // 720 candidate safety cap

/**
 * Resolves and caches discrete random flat non-ice `CityPoint` seeds using batched GPU
 * 5-tap elevation/temperature rejection sampling (up to 720 attempts cap).
 */
export async function resolveColonyCitySitesGpu(
  params: PlanetParams,
  palette: PlanetVisualPalette,
  planet: RealisticPlanetBody,
  moon: RealisticMoon | null | undefined,
  colonyDesignation: ColonyDesignation | undefined,
  colonyPopulation: number | undefined,
  batchQueryFn: BatchQueryPointsFn
): Promise<CityPoint[]> {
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
  let sites: CityPoint[] = [];

  if (mode === 'floating-cloud') {
    const dummyTap: GpuPlanetPointSample = {
      elevation: 0.5,
      temperatureK: params.eqTemp,
      moisture: 0,
      cloudDensity: 0.5,
    };
    const dirs = generateRandomCityCandidateDirs(params.planetSeed, BATCH_SIZE, 0);
    const packed: CityCandidateTaps[] = dirs.map((dir) => ({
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
    for (let batch = 0; batch < MAX_REJECTION_BATCHES && sites.length < targetCount; batch++) {
      const candidateDirs = generateRandomCityCandidateDirs(params.planetSeed, BATCH_SIZE, batch);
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
      if (!samples || samples.length < allDirs.length) break;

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
        epsRad,
        sites
      );
    }
  }

  if (resolvedCityCache.size >= MAX_CITY_CACHE_ENTRIES) {
    const firstKey = resolvedCityCache.keys().next().value;
    if (firstKey !== undefined) resolvedCityCache.delete(firstKey);
  }
  resolvedCityCache.set(key, sites);
  return sites;
}

/**
 * Overrides telemetry biome adhering strictly to:
 * `Downtown > Suburbs > Rural Agriculture > Natural`.
 */
export function applyCityBiomeToTelemetry(
  telemetry: SurfacePointTelemetry,
  dir3D: readonly [number, number, number],
  raw: GpuPlanetPointSample | null | undefined,
  params: PlanetParams,
  palette: Pick<PlanetVisualPalette, 'isNoSurface' | 'isMolten' | 'hasLiquid' | 'freezingPointK'>,
  sites: readonly CityPoint[] | undefined,
  colonyDesignation?: ColonyDesignation,
  slope?: number,
  colonyPopulation?: number,
  colonyPhenotypeId?: AlienPhenotypeId
): SurfacePointTelemetry {
  if (!colonyDesignation) {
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

  const smp = sites && sites.length > 0
    ? sampleColonyCitySitesCpu(dir3D, sites, params.planetSeed)
    : { biomeId: CITY_BIOME_NONE, coreMask: 0, suburbMask: 0, cityDensity: 0, cellSeed: 0 };

  if (smp.biomeId === CITY_BIOME_NONE) {
    if (mode === 'land' && raw) {
      const altNorm =
        params.seaLevel > 0.001
          ? Math.max(0, Math.min(1, (raw.elevation - params.seaLevel) / Math.max(0.01, 1 - params.seaLevel)))
          : raw.elevation;
      if (altNorm <= 0.48) {
        const popFactor = computeAgriPopFactor(
          colonyPopulation,
          colonyDesignation,
          colonyPhenotypeId
        );
        const agriScore = evalAgriSuitabilityCpu(
          dir3D,
          raw.temperatureK,
          palette.freezingPointK,
          raw.moisture,
          popFactor,
          params.planetSeed
        );
        if (agriScore > 0.36) {
          return {
            ...telemetry,
            biome: 'Rural Agriculture',
            biomeColor: AGRICULTURE_BIOME_COLOR,
            featureName: 'Cultivated Farmland',
          };
        }
      }
    }
    return telemetry;
  }
  const isDowntown = smp.biomeId === CITY_BIOME_DOWNTOWN;

  if (mode === 'floating-ocean') {
    const deckElevM = Math.max(telemetry.elevationMeters, Math.round(FLOATING_OCEAN_DECK_ALT_M));
    return {
      ...telemetry,
      isOcean: false,
      elevationMeters: deckElevM,
      elevationKm: +(deckElevM / 1000).toFixed(2),
      biome: isDowntown ? 'Floating Downtown' : 'Floating Suburbs',
      biomeColor: isDowntown ? FLOATING_OCEAN_CITY_BIOME_COLOR : SUBURBS_BIOME_COLOR,
      featureName: isDowntown ? 'Pelagic Core Hub' : 'Outer Buoyant Ring',
    };
  }

  if (mode === 'floating-cloud') {
    return {
      ...telemetry,
      isOcean: false,
      biome: isDowntown ? 'Cloud Downtown' : 'Cloud Suburbs',
      biomeColor: isDowntown ? FLOATING_CLOUD_CITY_BIOME_COLOR : SUBURBS_BIOME_COLOR,
      featureName: isDowntown ? 'Aerostat Core Hub' : 'Outer Float Ring',
    };
  }

  return {
    ...telemetry,
    biome: isDowntown ? 'Downtown' : 'Suburbs',
    biomeColor: isDowntown ? DOWNTOWN_BIOME_COLOR : SUBURBS_BIOME_COLOR,
    featureName: isDowntown ? 'Dense Urban Core' : 'Suburban Sprawl',
  };
}
