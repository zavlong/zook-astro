/**
 * Zook Astro — Pure CPU Mirror of `terrainCityField.wgsl` (`CityPoint` + 3D FBM Tendrils)
 *
 * Step 1: Discrete point-based cities with tiny Downtown cores and wide sprawling Suburbs.
 *   - Count = `min(64, max(1, Math.floor(population / 5e8)))`
 *   - 32-byte `CityPoint` GPU storage layout (`2 × vec4<f32>` per city, 2048 B total)
 *   - Distinct biome IDs: `0 = None`, `1 = Downtown`, `2 = Suburbs`
 *   - Zero React/DOM dependencies; bit-exact parity with WGSL `evalCityPoint()`.
 */

import type { AlienPhenotypeId, ColonyDesignation } from '../../../data/empireData';
import { PRNG, seedFromId } from '../../../generation/prng';
import { PLANET_TECTONIC_MODE, type PlanetParams } from './planetParams';
import type { PlanetVisualPalette } from './planetParamsBuilder';

export const MAX_COLONY_CITIES = 64;
export const CITY_POINT_FLOATS = 8; // 32 bytes = 2 × vec4<f32>
export const CITY_POINTS_BYTE_LENGTH = MAX_COLONY_CITIES * CITY_POINT_FLOATS * 4; // 2048 bytes

export const CITY_BIOME_NONE = 0 as const;
export const CITY_BIOME_DOWNTOWN = 1 as const;
export const CITY_BIOME_SUBURBS = 2 as const;
export const CITY_BIOME_AGRICULTURE = 3 as const;
export type CityBiomeId =
  | typeof CITY_BIOME_NONE
  | typeof CITY_BIOME_DOWNTOWN
  | typeof CITY_BIOME_SUBURBS
  | typeof CITY_BIOME_AGRICULTURE;

export const DOWNTOWN_BIOME_COLOR = '#e09f3e';
export const SUBURBS_BIOME_COLOR = '#7d8ca3';
export const AGRICULTURE_BIOME_COLOR = '#b8a84a';
export const CITY_BIOME_COLOR = DOWNTOWN_BIOME_COLOR;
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

export interface CityPoint {
  dir: [number, number, number];
  lat: number;
  lon: number;
  coreRadius: number;
  suburbRadius: number;
  /** Convenience alias matching `suburbRadius` for UI/bounding callers. */
  radiusRad: number;
  seed: number;
}

export type ColonyCitySite = CityPoint;

export interface ColonyCitySample {
  biomeId: CityBiomeId;
  coreMask: number;
  suburbMask: number;
  cityDensity: number;
  cellSeed: number;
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

export function cityHashU32(x: number): number {
  let h = x >>> 0;
  h = (h ^ (h >>> 16)) >>> 0;
  h = Math.imul(h, 0x85ebca6b) >>> 0;
  h = (h ^ (h >>> 13)) >>> 0;
  h = Math.imul(h, 0xc2b2ae35) >>> 0;
  h = (h ^ (h >>> 16)) >>> 0;
  return h >>> 0;
}

export function cityHash01(x: number): number {
  return (cityHashU32(x) & 0xffffff) / 16777216;
}

function cityHash3f(ix: number, iy: number, iz: number, seed: number): number {
  const ux = Math.imul(ix | 0, 0x27d4eb2d) >>> 0;
  const uy = Math.imul(iy | 0, 0x165667b1) >>> 0;
  const uz = Math.imul(iz | 0, 0xd3a2646c) >>> 0;
  const s = Math.imul(seed >>> 0, 0x9e3779b9) >>> 0;
  return cityHash01((ux ^ uy ^ uz ^ s) >>> 0);
}

function citySmooth01(lo: number, hi: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - lo) / Math.max(1e-5, hi - lo)));
  return t * t * (3 - 2 * t);
}

export function cityNoise3DCpu(px: number, py: number, pz: number, seed: number): number {
  const ix = Math.floor(px);
  const iy = Math.floor(py);
  const iz = Math.floor(pz);
  const fx = px - ix;
  const fy = py - iy;
  const fz = pz - iz;
  const ux = fx * fx * fx * (fx * (fx * 6 - 15) + 10);
  const uy = fy * fy * fy * (fy * (fy * 6 - 15) + 10);
  const uz = fz * fz * fz * (fz * (fz * 6 - 15) + 10);

  const n000 = cityHash3f(ix, iy, iz, seed);
  const n100 = cityHash3f(ix + 1, iy, iz, seed);
  const n010 = cityHash3f(ix, iy + 1, iz, seed);
  const n110 = cityHash3f(ix + 1, iy + 1, iz, seed);
  const n001 = cityHash3f(ix, iy, iz + 1, seed);
  const n101 = cityHash3f(ix + 1, iy, iz + 1, seed);
  const n011 = cityHash3f(ix, iy + 1, iz + 1, seed);
  const n111 = cityHash3f(ix + 1, iy + 1, iz + 1, seed);

  const nx00 = n000 + (n100 - n000) * ux;
  const nx10 = n010 + (n110 - n010) * ux;
  const nx01 = n001 + (n101 - n001) * ux;
  const nx11 = n011 + (n111 - n011) * ux;
  const nxy0 = nx00 + (nx10 - nx00) * uy;
  const nxy1 = nx01 + (nx11 - nx01) * uy;
  return nxy0 + (nxy1 - nxy0) * uz;
}

export function cityFbm3DCpu(
  px: number,
  py: number,
  pz: number,
  seed: number,
  octaves = 3
): number {
  let value = 0;
  let amp = 0.5;
  let freq = 1.0;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    const octSeed = (seed + Math.imul(i, 7919)) >>> 0;
    value += amp * cityNoise3DCpu(px * freq, py * freq, pz * freq, octSeed);
    norm += amp;
    freq *= 2.03;
    amp *= 0.5;
  }
  return value / Math.max(norm, 1e-5);
}

/**
 * Population-driven rural agriculture intensity curve in `[0, 1]`.
 * Zero for uncolonized worlds and `synthetic` (Synthetic / Cybernetic) colonies;
 * boosted on Agri-Worlds; capped on outposts.
 */
export function computeAgriPopFactor(
  populationTotal?: number,
  designation?: ColonyDesignation,
  phenotypeId?: AlienPhenotypeId
): number {
  if (!designation || phenotypeId === 'synthetic') return 0;
  if (
    typeof populationTotal === 'number' &&
    Number.isFinite(populationTotal) &&
    populationTotal > 0
  ) {
    const popB = populationTotal / 1e9;
    let pf = Math.min(1.0, Math.pow(popB / (popB + 0.55), 0.70));
    if (designation === 'Agri-World') {
      pf = Math.min(1.0, Math.max(0.82, pf * 1.35));
    } else if (designation === 'Mining Outpost' || designation === 'Research Station') {
      pf = Math.min(pf, 0.28);
    }
    return pf;
  }
  switch (designation) {
    case 'Agri-World':
      return 0.96;
    case 'Capital':
      return 0.88;
    case 'Colony':
      return 0.72;
    case 'Industrial Hub':
      return 0.64;
    case 'Mining Outpost':
    case 'Research Station':
      return 0.20;
    default:
      return 0;
  }
}

/**
 * Bit-exact CPU mirror of WGSL `evalAgriSuitability(dNorm, tempK, freezingK, moist, popFactor, seed)`.
 */
export function evalAgriSuitabilityCpu(
  dir3D: readonly [number, number, number],
  tempK: number,
  freezingK: number,
  moist: number,
  popFactor: number,
  seed: number
): number {
  if (popFactor <= 0.001) return 0;
  const len = Math.hypot(dir3D[0], dir3D[1], dir3D[2]) || 1;
  const ndx = dir3D[0] / len;
  const ndy = dir3D[1] / len;
  const ndz = dir3D[2] / len;
  const dT = freezingK > 1 ? tempK - freezingK : tempK - 273.15;
  const tempBand = citySmooth01(3.0, 13.0, dT) * (1.0 - citySmooth01(36.0, 54.0, dT));
  const moistBand = citySmooth01(0.15, 0.30, moist) * (1.0 - citySmooth01(0.76, 0.94, moist));
  const fbmPatch = cityFbm3DCpu(
    ndx * 7.5 + 3.7,
    ndy * 7.5 + 1.9,
    ndz * 7.5 + 5.3,
    ((seed >>> 0) ^ 0x3c6ef372) >>> 0,
    3
  );
  const patchMask = citySmooth01(0.30, 0.66, fbmPatch);
  return Math.max(0, Math.min(1, tempBand * moistBand * (0.28 + 0.72 * patchMask) * popFactor));
}

/**
 * Target discrete city count: `min(64, max(1, Math.floor(population / 5e8)))`.
 * When population has not loaded yet, falls back to a deterministic count per designation.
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
    return Math.min(MAX_COLONY_CITIES, Math.max(1, Math.floor(populationTotal / 5e8)));
  }
  const r = cityHash01((seed ^ 0x51f15e3d) >>> 0);
  switch (designation) {
    case 'Capital':
      return 8 + Math.floor(r * 9); // 8..16
    case 'Industrial Hub':
      return 3 + Math.floor(r * 4); // 3..6
    case 'Agri-World':
      return 2 + Math.floor(r * 3); // 2..4
    case 'Colony':
      return 1 + Math.floor(r * 3); // 1..3
    case 'Mining Outpost':
    case 'Research Station':
      return 1;
    default:
      return 0;
  }
}

/**
 * Bit-exact CPU mirror of WGSL `evalCityPoint(dNorm, cp, siteIndex, seed)`.
 */
export function evalSingleCitySiteCpu(
  dir3D: readonly [number, number, number],
  site: Pick<CityPoint, 'dir' | 'coreRadius' | 'suburbRadius' | 'seed'>,
  siteIndex: number,
  seed: number
): ColonyCitySample {
  const coreR = site.coreRadius;
  const suburbR = site.suburbRadius;
  if (suburbR <= 0.0001) {
    return { biomeId: CITY_BIOME_NONE, coreMask: 0, suburbMask: 0, cityDensity: 0, cellSeed: 0 };
  }
  const len = Math.hypot(dir3D[0], dir3D[1], dir3D[2]) || 1;
  const ndx = dir3D[0] / len;
  const ndy = dir3D[1] / len;
  const ndz = dir3D[2] / len;
  const dist = Math.hypot(ndx - site.dir[0], ndy - site.dir[1], ndz - site.dir[2]);
  if (dist >= suburbR * 1.90) {
    return { biomeId: CITY_BIOME_NONE, coreMask: 0, suburbMask: 0, cityDensity: 0, cellSeed: 0 };
  }

  const sU = ((seed >>> 0) ^ Math.imul((siteIndex + 1) >>> 0, 0x9e3779b1)) >>> 0;
  const h1 = cityHash01((sU ^ 0x165667b1) >>> 0);
  const h2 = cityHash01((sU ^ 0x94d049bb) >>> 0);
  const h3 = cityHash01((sU ^ 0x27d4eb2f) >>> 0);
  const ox = h1 * 17.3;
  const oy = h2 * 19.7;
  const oz = h3 * 23.1;

  const f1 = cityFbm3DCpu(ndx * 28.0 + ox, ndy * 28.0 + oy, ndz * 28.0 + oz, sU, 3);
  const f2 = cityFbm3DCpu(
    ndx * 72.0 - ox * 1.7,
    ndy * 72.0 - oy * 1.7,
    ndz * 72.0 - oz * 1.7,
    (sU ^ 0x517cc1b7) >>> 0,
    3
  );
  const t1 = Math.max(0, Math.min(1, (f1 - 0.5) * 3.0 + 0.5));
  const t2 = Math.max(0, Math.min(1, (f2 - 0.5) * 3.4 + 0.5));

  const effCoreR = Math.max(0.0005, coreR * (0.72 + 0.56 * t1));
  const effSuburbR = Math.max(effCoreR * 1.25, suburbR * (0.42 + 0.68 * t1 + 0.72 * t2));

  const coreMask = Math.max(0, Math.min(1, 1.0 - citySmooth01(effCoreR * 0.55, effCoreR * 1.05, dist)));
  const suburbMask = Math.max(0, Math.min(1, 1.0 - citySmooth01(effCoreR * 0.85, effSuburbR, dist)));

  let biomeId: CityBiomeId = CITY_BIOME_NONE;
  if (coreMask > 0.35) {
    biomeId = CITY_BIOME_DOWNTOWN;
  } else if (suburbMask > 0.14) {
    biomeId = CITY_BIOME_SUBURBS;
  }
  return {
    biomeId,
    coreMask,
    suburbMask,
    cityDensity: Math.max(coreMask, suburbMask * 0.65),
    cellSeed: site.seed,
  };
}

export function sampleColonyCitySitesCpu(
  dir3D: readonly [number, number, number],
  sites: readonly CityPoint[],
  seed: number
): ColonyCitySample {
  let bestCore = 0;
  let bestSuburb = 0;
  let bestSeed = 0;
  const count = Math.min(sites.length, MAX_COLONY_CITIES);
  for (let i = 0; i < count; i++) {
    const smp = evalSingleCitySiteCpu(dir3D, sites[i], i, seed);
    if (smp.coreMask > bestCore) {
      bestCore = smp.coreMask;
      bestSeed = smp.cellSeed;
    }
    if (smp.suburbMask > bestSuburb) {
      bestSuburb = smp.suburbMask;
      if (bestCore <= 0.01) bestSeed = smp.cellSeed;
    }
  }
  const biomeId: CityBiomeId =
    bestCore > 0.35
      ? CITY_BIOME_DOWNTOWN
      : bestSuburb > 0.14
        ? CITY_BIOME_SUBURBS
        : CITY_BIOME_NONE;
  return {
    biomeId,
    coreMask: bestCore,
    suburbMask: bestSuburb,
    cityDensity: Math.max(bestCore, bestSuburb * 0.65),
    cellSeed: bestSeed,
  };
}

/**
 * Packs up to `MAX_COLONY_CITIES` `CityPoint` entries into a 2048-byte storage buffer
 * (`2 × vec4<f32>` = 8 floats per city):
 *   - `dirAndCore`   = `(dir.x, dir.y, dir.z, coreRadius)`
 *   - `radiiAndMeta` = `(suburbRadius, seed, 0, 0)`
 */
export function packCityPointsStorage(
  sites: readonly CityPoint[] | undefined,
  target: Float32Array,
  floatOffset = 0
): number {
  const count = sites ? Math.min(sites.length, MAX_COLONY_CITIES) : 0;
  for (let i = 0; i < MAX_COLONY_CITIES; i++) {
    const base = floatOffset + i * CITY_POINT_FLOATS;
    if (i < count && sites) {
      const s = sites[i];
      target[base + 0] = s.dir[0];
      target[base + 1] = s.dir[1];
      target[base + 2] = s.dir[2];
      target[base + 3] = s.coreRadius;
      target[base + 4] = s.suburbRadius;
      target[base + 5] = s.seed;
      target[base + 6] = 0;
      target[base + 7] = 0;
    } else {
      target[base + 0] = 0;
      target[base + 1] = 0;
      target[base + 2] = 0;
      target[base + 3] = 0;
      target[base + 4] = 0;
      target[base + 5] = 0;
      target[base + 6] = 0;
      target[base + 7] = 0;
    }
  }
  return count;
}

/**
 * Deterministic uniform spherical sampling driven by the existing `PRNG` (`planetSeed`).
 */
export function generateRandomCityCandidateDirs(
  seed: number,
  candidateCount = 240,
  batchIndex = 0
): [number, number, number][] {
  const batchSeed = seedFromId(((seed >>> 0) ^ Math.imul(batchIndex + 1, 0x9e3779b1)) >>> 0);
  const rng = new PRNG(batchSeed);
  const dirs: [number, number, number][] = [];
  for (let i = 0; i < candidateCount; i++) {
    const y = rng.next() * 2 - 1;
    const rad = Math.sqrt(Math.max(0, 1 - y * y));
    const phi = rng.next() * Math.PI * 2;
    dirs.push([Math.cos(phi) * rad, y, Math.sin(phi) * rad]);
  }
  return dirs;
}

export function cityRadiiForSite(
  designation: ColonyDesignation | undefined,
  siteIndex: number,
  seed: number
): { coreRadius: number; suburbRadius: number } {
  const h = cityHash01(((seed >>> 0) ^ Math.imul(siteIndex + 11, 0xc2b2ae35)) >>> 0);
  let coreRadius: number;
  let suburbRadius: number;
  switch (designation) {
    case 'Capital':
      coreRadius = 0.0050 + h * 0.0028;
      suburbRadius = 0.040 + h * 0.022;
      break;
    case 'Industrial Hub':
    case 'Colony':
    case 'Agri-World':
      coreRadius = 0.0038 + h * 0.0022;
      suburbRadius = 0.030 + h * 0.018;
      break;
    default:
      coreRadius = 0.0030 + h * 0.0016;
      suburbRadius = 0.020 + h * 0.012;
      break;
  }
  if (siteIndex === 0) {
    coreRadius *= 1.25;
    suburbRadius *= 1.22;
  }
  return { coreRadius, suburbRadius };
}

export {
  selectFlatNonIceCitySites,
  resolveColonyCitySitesGpu,
  applyCityBiomeToTelemetry,
  type CityCandidateTaps,
  type BatchQueryPointsFn,
} from './planetCityResolver';
