/**
 * Zook Astro — Pure CPU Mirror of `terrainCityField.wgsl` (`CityPoint` + Districts)
 *
 * Step 3: Discrete point-based cities with Downtown cores, Suburbs, Rural Agriculture,
 * Floating Cities (`isFloating`), Domed Cities (`isDomed`), Spaceports, and Ocean Ports.
 *   - Count = `min(64, max(1, Math.floor(population / 5e8)))`
 *   - 64-byte `CityPoint` GPU storage layout (`4 × vec4<f32>` per city, 4096 B total)
 *   - Strict precedence: `Spaceport (4) & OceanPort (5) > Downtown (1) > Suburbs (2) > Agri (3) > Natural (0)`
 */

import type { AlienPhenotypeId, ColonyDesignation } from '../../../data/empireData';
import { PRNG, seedFromId } from '../../../generation/prng';
import { PLANET_TECTONIC_MODE, type PlanetParams } from './planetParams';
import type { PlanetVisualPalette } from './planetParamsBuilder';
import {
  CITY_BIOME_SOLAR_ARRAY,
  isSyntheticOrCybernetic,
  resolveColonyEconomyProfile,
  type SyntheticCheckOpts,
} from './planetColonyProfiles';

export const MAX_COLONY_CITIES = 64;
export const CITY_POINT_FLOATS = 16; // 64 bytes = 4 × vec4<f32>
export const CITY_POINTS_BYTE_LENGTH = MAX_COLONY_CITIES * CITY_POINT_FLOATS * 4; // 4096 bytes

export const CITY_BIOME_NONE = 0 as const;
export const CITY_BIOME_DOWNTOWN = 1 as const;
export const CITY_BIOME_SUBURBS = 2 as const;
export const CITY_BIOME_AGRICULTURE = 3 as const;
export const CITY_BIOME_SPACEPORT = 4 as const;
export const CITY_BIOME_OCEANPORT = 5 as const;
export const CITY_BIOME_MINE = 6 as const;
export type CityBiomeId =
  | typeof CITY_BIOME_NONE
  | typeof CITY_BIOME_DOWNTOWN
  | typeof CITY_BIOME_SUBURBS
  | typeof CITY_BIOME_AGRICULTURE
  | typeof CITY_BIOME_SPACEPORT
  | typeof CITY_BIOME_OCEANPORT
  | typeof CITY_BIOME_MINE
  | typeof CITY_BIOME_SOLAR_ARRAY;

export const CITY_FLAG_FLOATING = 1; // 1 << 0
export const CITY_FLAG_DOMED = 2; // 1 << 1
export const CITY_FLAG_SPACEPORT = 4; // 1 << 2
export const CITY_FLAG_OCEANPORT = 8; // 1 << 3
export const CITY_FLAG_PAINT_AGRI = 16; // 1 << 4
export const CITY_FLAG_PAINT_SOLAR = 32; // 1 << 5
export const CITY_FLAG_PAINT_MINE = 64; // 1 << 6
export const CITY_FLAG_PAINT_SUBURB = 128; // 1 << 7
export const CITY_FLAG_PAINT_RESIDENTIAL = CITY_FLAG_PAINT_SUBURB;
export const CITY_FLAG_UNDER_CONSTRUCTION = 256; // 1 << 8
export const CITY_FLAG_BLUEPRINT = 512; // 1 << 9
export const CITY_FLAG_PAINT_INDUSTRIAL = 1024; // 1 << 10
export const CITY_LANDMARK_SHIFT = 11;
export const CITY_LANDMARK_MASK = 31 << CITY_LANDMARK_SHIFT; // 5 bits (0..31)
export const CITY_FLAG_DOME_SHELL = 65536; // 1 << 16 (standalone empty pressurized dome enclosure)
export const CITY_FLAG_DOME_CLIPPED = 131072; // 1 << 17 (clips city/zone buildings & ground strictly inside covering dome shell(s))
export const CITY_FLAG_HOLOGRAM_OK = 262144; // 1 << 18 (live green valid placement hologram)
export const CITY_FLAG_HOLOGRAM_BAD = 524288; // 1 << 19 (live red blocked placement hologram)

export type CityLandmarkType =
  | 0
  | 1
  | 2
  | 3
  | 4
  | 5
  | 6
  | 7
  | 8
  | 9
  | 10
  | 11
  | 12
  | 13
  | 14
  | 15
  | 16
  | 17
  | 18;

export const DOWNTOWN_BIOME_COLOR = '#e09f3e';
export const SUBURBS_BIOME_COLOR = '#7d8ca3';
export const AGRICULTURE_BIOME_COLOR = '#b8a84a';
export const MINE_BIOME_COLOR = '#9c6644';
export const SPACEPORT_BIOME_COLOR = '#38bdf8';
export const OCEANPORT_BIOME_COLOR = '#14b8a6';
export const CITY_BIOME_COLOR = DOWNTOWN_BIOME_COLOR;
export const FLOATING_OCEAN_CITY_BIOME_COLOR = '#7cc6e8';
export const FLOATING_CLOUD_CITY_BIOME_COLOR = '#d8b468';
export const FLOATING_OCEAN_DECK_ALT_M = 3.0;
export const FLOATING_CLOUD_DECK_ALT_M = 240.0;
export const FLOATING_OCEAN_COVERAGE_THRESHOLD = 0.62;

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
  isFloating?: boolean;
  isDomed?: boolean;
  hasSpaceport?: boolean;
  spaceportPos?: [number, number, number];
  spaceportRadius?: number;
  hasOceanPort?: boolean;
  oceanPortPos?: [number, number, number];
  oceanPortRadius?: number;
  /** 1-based offset into `SettlementBuffer.roads` (element 0 is metadata header). */
  roadOffset?: number;
  /** Number of local intra-urban road segments (`40..120`). */
  roadCount?: number;
  /** Deterministic city display name (CPU metadata only — never changes 64 B GPU layout). */
  name?: string;
  /** Deterministic spaceport name when `hasSpaceport` is true. */
  spaceportName?: string;
  /** Estimated urban headcount assigned via Zipf distribution. */
  population?: number;
  /** Optional direct-edit biome paint zone (`agri` | `solar` | `mine` | `suburb` | `industrial`). */
  paintZone?: 'agri' | 'solar' | 'mine' | 'suburb' | 'industrial';
  /** True when this discrete city hub represents an industrial factory complex. */
  isIndustrialComplex?: boolean;
  /** Unique 3D hero landmark archetype (1=Uni, 2=Data, 3=Trade, 4=Alloys, 5=Elec, 6=Polymers, 7=DeepMine). */
  landmarkType?: CityLandmarkType;
  /** True when this entry is a standalone pressurized dome shell (encloses buildings without spawning a city). */
  isDomeShell?: boolean;
  /** True when this city/zone sits inside a dome shell and must clip buildings/ground strictly at the dome rim. */
  isDomeClipped?: boolean;
  /** Optional SimCity build state (`complete` | `constructing` | `blueprint` | `hologram_ok` | `hologram_bad`). */
  buildState?: 'complete' | 'constructing' | 'blueprint' | 'hologram_ok' | 'hologram_bad';
  /** Custom dome glass/strut tint hex for pressurized dome shells. */
  domeColorHex?: string;
  /** Dome roof height / clearance `h` in meters. */
  domeHeightM?: number;
  /** Continuous dome structural tier `[0..1]` controlling strut thickness, glass & foundation collar. */
  domeTier01?: number;
  /** True for flat-topped crater domes. */
  isFlatTopDome?: boolean;
}

export type ColonyCitySite = CityPoint;

export interface ColonyCitySample {
  biomeId: CityBiomeId;
  coreMask: number;
  suburbMask: number;
  spaceportMask: number;
  oceanPortMask: number;
  cityDensity: number;
  cellSeed: number;
  isFloating: boolean;
  isDomed: boolean;
}

export function colonyDesignationToTypeIndex(designation?: ColonyDesignation): number {
  switch (designation) {
    case 'Capital':
      return 0;
    case 'Colony':
    case 'Tourism Station':
      return 1;
    case 'Industrial Hub':
    case 'Trade Station':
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
  palette: Pick<PlanetVisualPalette, 'hasBiosphere' | 'freezingPointK'> & { isNoSurface?: boolean },
  pressureBar: number,
  tempK: number
): boolean {
  if (!palette.hasBiosphere || palette.isNoSurface) return true;
  if (pressureBar < 0.25 || pressureBar > 8.0) return true;
  if (palette.freezingPointK > 1) {
    if (tempK <= palette.freezingPointK + 8.0 || tempK >= palette.freezingPointK + 52.0) {
      return true;
    }
  } else if (tempK < 250 || tempK > 330) {
    return true;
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
 * Zero for uncolonized worlds and `synthetic` (Synthetic / Cybernetic) colonies.
 */
export function computeAgriPopFactor(
  populationTotal?: number,
  designation?: ColonyDesignation,
  phenotypeId?: AlienPhenotypeId,
  opts?: SyntheticCheckOpts
): number {
  if (!designation || isSyntheticOrCybernetic(phenotypeId, opts)) return 0;
  if (typeof populationTotal === 'number' && Number.isFinite(populationTotal) && populationTotal > 0) {
    const popB = populationTotal / 1e9;
    let pf = Math.min(1.0, Math.pow(popB / (popB + 0.55), 0.70));
    if (designation === 'Agri-World') pf = Math.min(1.0, Math.max(0.82, pf * 1.35));
    else if (designation === 'Mining Outpost' || designation === 'Research Station') pf = Math.min(pf, 0.28);
    return pf;
  }
  switch (designation) {
    case 'Agri-World': return 0.96;
    case 'Capital': return 0.88;
    case 'Colony': return 0.72;
    case 'Industrial Hub': return 0.64;
    case 'Mining Outpost':
    case 'Research Station': return 0.20;
    default: return 0;
  }
}

export function computeEffectiveAgriIntensity(
  populationTotal?: number,
  designation?: ColonyDesignation,
  phenotypeId?: AlienPhenotypeId,
  opts?: SyntheticCheckOpts
): number {
  const popF = computeAgriPopFactor(populationTotal, designation, phenotypeId, opts);
  if (popF <= 0) return 0;
  const prof = resolveColonyEconomyProfile(designation, phenotypeId, opts);
  return Math.max(0, Math.min(3.0, popF * prof.agriMultiplier));
}

export function computeEffectiveSolarIntensity(
  populationTotal?: number,
  designation?: ColonyDesignation,
  phenotypeId?: AlienPhenotypeId,
  opts?: SyntheticCheckOpts
): number {
  if (!designation || !isSyntheticOrCybernetic(phenotypeId, opts)) return 0;
  let popF = 0.72;
  if (typeof populationTotal === 'number' && Number.isFinite(populationTotal) && populationTotal > 0) {
    const popB = populationTotal / 1e9;
    popF = Math.min(1.0, Math.pow(popB / (popB + 0.55), 0.70));
    if (designation === 'Agri-World') popF = Math.min(1.0, Math.max(0.82, popF * 1.35));
  } else if (designation === 'Agri-World') {
    popF = 0.96;
  } else if (designation === 'Capital') {
    popF = 0.88;
  } else if (designation === 'Industrial Hub') {
    popF = 0.82;
  } else if (designation === 'Mining Outpost' || designation === 'Research Station') {
    popF = 0.56;
  }
  const prof = resolveColonyEconomyProfile(designation, phenotypeId, opts);
  return Math.max(0, Math.min(3.0, popF * prof.solarMultiplier));
}

/**
 * Signed rural intensity encoding (zero uniform struct growth):
 *   - `> 0`: Organic Rural Agriculture intensity
 *   - `< 0`: Synthetic / Cybernetic Solar Array intensity
 */
export function encodeRuralIntensity(
  populationTotal?: number,
  designation?: ColonyDesignation,
  phenotypeId?: AlienPhenotypeId,
  opts?: SyntheticCheckOpts
): number {
  if (isSyntheticOrCybernetic(phenotypeId, opts)) {
    return -computeEffectiveSolarIntensity(populationTotal, designation, phenotypeId, opts);
  }
  return computeEffectiveAgriIntensity(populationTotal, designation, phenotypeId, opts);
}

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

export function computeTargetCityCount(
  populationTotal?: number,
  designation?: ColonyDesignation,
  seed = 0
): number {
  if (typeof populationTotal === 'number' && Number.isFinite(populationTotal) && populationTotal > 0) {
    return Math.min(MAX_COLONY_CITIES, Math.max(1, Math.floor(populationTotal / 5e8)));
  }
  const r = cityHash01((seed ^ 0x51f15e3d) >>> 0);
  switch (designation) {
    case 'Capital': return 8 + Math.floor(r * 9);
    case 'Industrial Hub': return 3 + Math.floor(r * 4);
    case 'Agri-World': return 2 + Math.floor(r * 3);
    case 'Colony': return 1 + Math.floor(r * 3);
    case 'Mining Outpost':
    case 'Research Station': return 1;
    default: return 0;
  }
}

const EMPTY_SAMPLE: ColonyCitySample = {
  biomeId: CITY_BIOME_NONE,
  coreMask: 0,
  suburbMask: 0,
  spaceportMask: 0,
  oceanPortMask: 0,
  cityDensity: 0,
  cellSeed: 0,
  isFloating: false,
  isDomed: false,
};

/**
 * Bit-exact CPU mirror of WGSL `evalCityPoint()` + `evalCityDistricts()`.
 */
export function evalSingleCitySiteCpu(
  dir3D: readonly [number, number, number],
  site: CityPoint,
  siteIndex: number,
  seed: number
): ColonyCitySample {
  const coreR = site.coreRadius;
  const suburbR = site.suburbRadius;
  if (suburbR <= 0.0001) return EMPTY_SAMPLE;
  const len = Math.hypot(dir3D[0], dir3D[1], dir3D[2]) || 1;
  const ndx = dir3D[0] / len;
  const ndy = dir3D[1] / len;
  const ndz = dir3D[2] / len;

  let spaceportMask = 0;
  let spaceportClear = 0;
  if (site.hasSpaceport && site.spaceportPos && (site.spaceportRadius ?? 0) > 0.00005) {
    const spR = site.spaceportRadius!;
    const spDist = Math.hypot(ndx - site.spaceportPos[0], ndy - site.spaceportPos[1], ndz - site.spaceportPos[2]);
    if (spDist < spR * 1.6) {
      spaceportMask = Math.max(0, Math.min(1, 1.0 - citySmooth01(spR * 0.72, spR * 1.04, spDist)));
      spaceportClear = Math.max(0, Math.min(1, 1.0 - citySmooth01(spR * 1.05, spR * 1.55, spDist)));
    }
  }

  let oceanPortMask = 0;
  if (site.hasOceanPort && site.oceanPortPos && (site.oceanPortRadius ?? 0) > 0.00005) {
    const opR = site.oceanPortRadius!;
    const opDist = Math.hypot(ndx - site.oceanPortPos[0], ndy - site.oceanPortPos[1], ndz - site.oceanPortPos[2]);
    if (opDist < opR * 1.2) {
      oceanPortMask = Math.max(0, Math.min(1, 1.0 - citySmooth01(opR * 0.72, opR * 1.04, opDist)));
    }
  }

  const dist = Math.hypot(ndx - site.dir[0], ndy - site.dir[1], ndz - site.dir[2]);
  let coreMask = 0;
  let suburbMask = 0;
  if (dist < suburbR * 1.90) {
    const sU = ((seed >>> 0) ^ Math.imul((siteIndex + 1) >>> 0, 0x9e3779b1)) >>> 0;
    const ox = cityHash01((sU ^ 0x165667b1) >>> 0) * 17.3;
    const oy = cityHash01((sU ^ 0x94d049bb) >>> 0) * 19.7;
    const oz = cityHash01((sU ^ 0x27d4eb2f) >>> 0) * 23.1;
    const f1 = cityFbm3DCpu(ndx * 95.0 + ox, ndy * 95.0 + oy, ndz * 95.0 + oz, sU, 3);
    const f2 = cityFbm3DCpu(
      ndx * 240.0 - ox * 1.7,
      ndy * 240.0 - oy * 1.7,
      ndz * 240.0 - oz * 1.7,
      (sU ^ 0x517cc1b7) >>> 0,
      3
    );
    const t1 = Math.max(0, Math.min(1, (f1 - 0.5) * 3.0 + 0.5));
    const t2 = Math.max(0, Math.min(1, (f2 - 0.5) * 3.4 + 0.5));
    const effCoreR = Math.max(0.00022, coreR * (0.72 + 0.56 * t1));
    const effSuburbR = Math.max(effCoreR * 1.25, suburbR * (0.42 + 0.68 * t1 + 0.72 * t2));
    coreMask = Math.max(0, Math.min(1, 1.0 - citySmooth01(effCoreR * 0.55, effCoreR * 1.05, dist)));
    suburbMask = Math.max(0, Math.min(1, 1.0 - citySmooth01(effCoreR * 0.85, effSuburbR, dist)));
    suburbMask *= 1.0 - spaceportClear * 0.92;
  }

  // Spaceport & OceanPort are structures/harbors, NOT painted biomes: Downtown > Suburbs > None.
  let biomeId: CityBiomeId = CITY_BIOME_NONE;
  if (coreMask > 0.35) biomeId = CITY_BIOME_DOWNTOWN;
  else if (suburbMask > 0.14) biomeId = CITY_BIOME_SUBURBS;

  return {
    biomeId,
    coreMask,
    suburbMask,
    spaceportMask,
    oceanPortMask,
    cityDensity: Math.max(coreMask, suburbMask * 0.65),
    cellSeed: site.seed,
    isFloating: Boolean(site.isFloating),
    isDomed: Boolean(site.isDomed),
  };
}

export function sampleColonyCitySitesCpu(
  dir3D: readonly [number, number, number],
  sites: readonly CityPoint[],
  seed: number
): ColonyCitySample {
  let bestCore = 0;
  let bestSuburb = 0;
  let bestSpaceport = 0;
  let bestOceanPort = 0;
  let bestSeed = 0;
  let bestFloating = false;
  let bestDomed = false;
  let strongestStrength = 0;
  const count = Math.min(sites.length, MAX_COLONY_CITIES);
  for (let i = 0; i < count; i++) {
    const smp = evalSingleCitySiteCpu(dir3D, sites[i], i, seed);
    if (smp.spaceportMask > bestSpaceport) bestSpaceport = smp.spaceportMask;
    if (smp.oceanPortMask > bestOceanPort) bestOceanPort = smp.oceanPortMask;
    if (smp.coreMask > bestCore) bestCore = smp.coreMask;
    if (smp.suburbMask > bestSuburb) bestSuburb = smp.suburbMask;
    const strength = Math.max(
      smp.coreMask > 0.35 ? 2 + smp.coreMask : 0,
      smp.suburbMask > 0.14 ? smp.suburbMask : 0,
      smp.spaceportMask > 0.35 ? 0.5 + smp.spaceportMask * 0.25 : 0,
      smp.oceanPortMask > 0.35 ? 0.4 + smp.oceanPortMask * 0.25 : 0
    );
    if (strength > strongestStrength) {
      strongestStrength = strength;
      bestSeed = smp.cellSeed;
      bestFloating = smp.isFloating;
      bestDomed = smp.isDomed;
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
    spaceportMask: bestSpaceport,
    oceanPortMask: bestOceanPort,
    cityDensity: Math.max(bestCore, bestSuburb * 0.65),
    cellSeed: bestSeed,
    isFloating: bestFloating,
    isDomed: bestDomed,
  };
}

/**
 * Packs up to `MAX_COLONY_CITIES` `CityPoint` entries into a 4096-byte storage buffer
 * (`4 × vec4<f32>` = 16 floats per city).
 */
function parseHexRgb01(hex?: string): [number, number, number] {
  if (!hex) return [0, 0, 0];
  const clean = hex.trim().replace(/^#/, '');
  if (clean.length !== 6) return [0, 0, 0];
  const n = Number.parseInt(clean, 16);
  if (!Number.isFinite(n)) return [0, 0, 0];
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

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
      const hasSp = Boolean(s.hasSpaceport && s.spaceportPos && (s.spaceportRadius ?? 0) > 0);
      const hasOp = Boolean(s.hasOceanPort && s.oceanPortPos && (s.oceanPortRadius ?? 0) > 0);
      const flags =
        (s.isFloating ? CITY_FLAG_FLOATING : 0) |
        (s.isDomed ? CITY_FLAG_DOMED : 0) |
        (hasSp ? CITY_FLAG_SPACEPORT : 0) |
        (hasOp ? CITY_FLAG_OCEANPORT : 0) |
        (s.paintZone === 'agri' ? CITY_FLAG_PAINT_AGRI : 0) |
        (s.paintZone === 'solar' ? CITY_FLAG_PAINT_SOLAR : 0) |
        (s.paintZone === 'mine' ? CITY_FLAG_PAINT_MINE : 0) |
        (s.paintZone === 'suburb' ? CITY_FLAG_PAINT_SUBURB : 0) |
        (s.paintZone === 'industrial' || s.isIndustrialComplex ? CITY_FLAG_PAINT_INDUSTRIAL : 0) |
        (((s.landmarkType ?? 0) & 31) << CITY_LANDMARK_SHIFT) |
        (s.isDomeShell ? CITY_FLAG_DOME_SHELL : 0) |
        (s.isDomeClipped ? CITY_FLAG_DOME_CLIPPED : 0) |
        (s.buildState === 'constructing' ? CITY_FLAG_UNDER_CONSTRUCTION : 0) |
        (s.buildState === 'blueprint' ? CITY_FLAG_BLUEPRINT : 0) |
        (s.buildState === 'hologram_ok' ? CITY_FLAG_HOLOGRAM_OK : 0) |
        (s.buildState === 'hologram_bad' ? CITY_FLAG_HOLOGRAM_BAD : 0);
      target[base + 0] = s.dir[0];
      target[base + 1] = s.dir[1];
      target[base + 2] = s.dir[2];
      target[base + 3] = s.coreRadius;
      target[base + 4] = s.suburbRadius;
      target[base + 5] = s.seed;
      target[base + 6] = flags;
      const roadOff = Math.max(0, Math.min(8191, (s.roadOffset ?? 0) | 0));
      const roadCnt = Math.max(0, Math.min(255, (s.roadCount ?? 0) | 0));
      target[base + 7] = (roadOff << 8) | roadCnt;
      if (s.isDomeShell && !hasSp && !hasOp) {
        const [cr, cg, cb] = parseHexRgb01(s.domeColorHex);
        target[base + 8] = cr;
        target[base + 9] = cg;
        target[base + 10] = cb;
        target[base + 11] = s.domeHeightM ?? 0;
        target[base + 12] = s.domeTier01 ?? 0;
        target[base + 13] = s.isFlatTopDome ? 1 : 0;
        target[base + 14] = 0;
        target[base + 15] = 0;
      } else {
        target[base + 8] = hasSp ? s.spaceportPos![0] : 0;
        target[base + 9] = hasSp ? s.spaceportPos![1] : 0;
        target[base + 10] = hasSp ? s.spaceportPos![2] : 0;
        target[base + 11] = hasSp ? s.spaceportRadius! : 0;
        target[base + 12] = hasOp ? s.oceanPortPos![0] : 0;
        target[base + 13] = hasOp ? s.oceanPortPos![1] : 0;
        target[base + 14] = hasOp ? s.oceanPortPos![2] : 0;
        target[base + 15] = hasOp ? s.oceanPortRadius! : 0;
      }
    } else {
      target.fill(0, base, base + CITY_POINT_FLOATS);
    }
  }
  return count;
}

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
  seed: number,
  resolvedRadiusM = 637_100,
  isDomed = false
): { coreRadius: number; suburbRadius: number } {
  const R = Math.max(100_000, resolvedRadiusM);
  const h = cityHash01(((seed >>> 0) ^ Math.imul(siteIndex + 11, 0xc2b2ae35)) >>> 0);
  const radScale = resolveColonyEconomyProfile(designation).cityRadiusScale || 1.0;

  if (isDomed) {
    // Domed downtowns are compact pressurized hubs ~1 km across (0.84–1.12 km diameter).
    const coreRadiusM = Math.max(380, Math.min(560, (420 + h * 130) * Math.sqrt(radScale)));
    const suburbRadiusM = coreRadiusM * (2.2 + h * 0.65);
    return { coreRadius: coreRadiusM / R, suburbRadius: suburbRadiusM / R };
  }

  let coreRadiusM: number;
  let suburbRadiusM: number;
  switch (designation) {
    case 'Capital':
      coreRadiusM = 1100 + h * 500;
      suburbRadiusM = 5200 + h * 2800;
      break;
    case 'Industrial Hub':
    case 'Colony':
    case 'Agri-World':
      coreRadiusM = 800 + h * 400;
      suburbRadiusM = 3800 + h * 2200;
      break;
    default:
      coreRadiusM = 520 + h * 280;
      suburbRadiusM = 2400 + h * 1400;
      break;
  }
  if (siteIndex === 0) {
    coreRadiusM *= 1.18;
    suburbRadiusM *= 1.15;
  }
  return {
    coreRadius: (coreRadiusM * radScale) / R,
    suburbRadius: (suburbRadiusM * radScale) / R,
  };
}

export {
  selectFlatNonIceCitySites,
  resolveColonyCitySitesGpu,
  resolveColonySettlementGpu,
  applyCityBiomeToTelemetry,
  type CityCandidateTaps,
  type BatchQueryPointsFn,
} from './planetCityResolver';
export {
  MAX_ROAD_SEGMENTS,
  MAX_INTER_CITY_ROADS,
  ROAD_SEGMENT_FLOATS,
  ROAD_SEGMENTS_BYTE_LENGTH,
  SETTLEMENT_BUFFER_FLOATS,
  SETTLEMENT_BUFFER_BYTE_LENGTH,
  ROAD_TYPE_HIGHWAY,
  ROAD_TYPE_ARTERIAL,
  ROAD_TYPE_STREET,
  ROAD_TYPE_CAUSEWAY,
  ROAD_TYPE_DOMED_CORRIDOR,
  ROAD_TYPE_UNDERWATER_TUBE,
  ROAD_TYPE_CANAL,
  ROAD_TYPE_TUNNEL,
  ROAD_TYPE_POWER_LINE,
  ROAD_TYPE_OXYGEN_PIPE,
  ROAD_TYPE_POWER_UNDERGROUND,
  ROAD_TYPE_OXYGEN_UNDERGROUND,
  ROAD_TYPE_BRIDGE_ARCH,
  ROAD_TYPE_BRIDGE_VIADUCT,
  ROAD_TYPE_BRIDGE_TRUSS,
  ROAD_TYPE_DIRT,
  ROAD_TYPE_TILE_BORDER,
  ROAD_TYPE_TILE_BORDER_ACTIVE,
  packRoadSegmentsStorage,
  buildInterCityCandidatePlan,
  selectInterCityEdgesFromSamples,
  generateLocalCityRoads,
  buildPlanetRoadNetworkGpu,
  type RoadTypeId,
  type RoadSegment,
  type ColonyRoadNetwork,
  type InterCityCandidateEdge,
} from './planetCityRoads';
export {
  computeSpaceportCount,
  assignCityDistrictsGpu,
  assignCityDistrictsFromSamples,
} from './planetCityDistricts';
export {
  generateCityName,
  generateSpaceportName,
  distributeCityPopulations,
  formatCityPopulation,
  type CityNameOptions,
} from './planetCityNames';
export {
  ARCH_STYLE_NAMES,
  CITY_BIOME_SOLAR_ARRAY,
  SOLAR_ARRAY_BIOME_COLOR,
  isSyntheticOrCybernetic,
  resolveColonyEconomyProfile,
  resolveArchStyleId,
  normalizeColonyTechLevel,
  evalMineSuitabilityCpu,
  evalSolarSuitabilityCpu,
  type ColonyType,
  type ColonyEconomyProfile,
  type ArchStyleId,
  type SyntheticCheckOpts,
} from './planetColonyProfiles';
