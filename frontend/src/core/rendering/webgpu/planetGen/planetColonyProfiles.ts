/**
 * Zook Astro — Step 4 & Step 5 Pure Colony Economy Profiles, Species Architecture & Tech Level
 *
 * Zero DOM/React/WebGPU dependencies. Bit-exact CPU mirror of WGSL `evalMineSuitability()`.
 */

import type { AlienPhenotypeId, ColonyDesignation } from '../../../data/empireData';
import { cityFbm3DCpu, cityHashU32 } from './planetCityField';

export type ColonyType =
  | 'Generic'
  | 'Homeworld'
  | 'AgriWorld'
  | 'MiningWorld'
  | 'IndustrialHub'
  | 'ResearchColony';

export interface ColonyEconomyProfile {
  colonyType: ColonyType;
  agriMultiplier: number;
  solarMultiplier: number;
  mineDensity: number;
  industrialCityBias: number;
  domedSpawnBias: number;
  cityRadiusScale: number;
  spaceportBonus: number;
}

export const CITY_BIOME_MINE = 6 as const;
export const MINE_BIOME_COLOR = '#9c6644';
export const CITY_BIOME_SOLAR_ARRAY = 7 as const;
export const SOLAR_ARRAY_BIOME_COLOR = '#1e3a5f';

export interface SyntheticCheckOpts {
  isSynthetic?: boolean;
  isCybernetic?: boolean;
}

export function isSyntheticOrCybernetic(
  phenotypeId?: AlienPhenotypeId,
  opts?: SyntheticCheckOpts
): boolean {
  return phenotypeId === 'synthetic' || Boolean(opts?.isSynthetic) || Boolean(opts?.isCybernetic);
}

export type ArchStyleId = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9;

export const ARCH_STYLE_NAMES: Record<ArchStyleId, string> = {
  0: 'Hivemind',
  1: 'Synthetic',
  2: 'Plantoid',
  3: 'Fungoid',
  4: 'Aquatic',
  5: 'BrutalistBlock',
  6: 'TerracedStepped',
  7: 'GlassSpire',
  8: 'ModularHex',
  9: 'NeoclassicalColonnade',
};

const EMPTY_PROFILE: ColonyEconomyProfile = {
  colonyType: 'Generic',
  agriMultiplier: 0,
  solarMultiplier: 0,
  mineDensity: 0,
  industrialCityBias: 0,
  domedSpawnBias: 0,
  cityRadiusScale: 1.0,
  spaceportBonus: 0,
};

const SOLAR_MULTIPLIER_BY_DESIGNATION: Record<ColonyDesignation, number> = {
  'Agri-World': 2.40,
  Capital: 1.45,
  'Industrial Hub': 1.35,
  Colony: 1.15,
  'Mining Outpost': 0.75,
  'Research Station': 0.65,
  'Tourism Station': 0.90,
  'Trade Station': 1.25,
};

const PROFILES_BY_DESIGNATION: Record<ColonyDesignation, ColonyEconomyProfile> = {
  Colony: {
    colonyType: 'Generic',
    agriMultiplier: 1.0,
    solarMultiplier: 0,
    mineDensity: 0.25,
    industrialCityBias: 0.25,
    domedSpawnBias: 0.14,
    cityRadiusScale: 1.0,
    spaceportBonus: 0,
  },
  Capital: {
    colonyType: 'Homeworld',
    agriMultiplier: 1.35,
    solarMultiplier: 0,
    mineDensity: 0.30,
    industrialCityBias: 0.32,
    domedSpawnBias: 0.16,
    cityRadiusScale: 1.20,
    spaceportBonus: 1,
  },
  'Agri-World': {
    colonyType: 'AgriWorld',
    agriMultiplier: 2.40,
    solarMultiplier: 0,
    mineDensity: 0.12,
    industrialCityBias: 0.10,
    domedSpawnBias: 0.10,
    cityRadiusScale: 0.78,
    spaceportBonus: 0,
  },
  'Mining Outpost': {
    colonyType: 'MiningWorld',
    agriMultiplier: 0.35,
    solarMultiplier: 0,
    mineDensity: 1.00,
    industrialCityBias: 0.85,
    domedSpawnBias: 0.55,
    cityRadiusScale: 0.82,
    spaceportBonus: 0,
  },
  'Industrial Hub': {
    colonyType: 'IndustrialHub',
    agriMultiplier: 0.25,
    solarMultiplier: 0,
    mineDensity: 0.65,
    industrialCityBias: 0.90,
    domedSpawnBias: 0.30,
    cityRadiusScale: 1.40,
    spaceportBonus: 2,
  },
  'Research Station': {
    colonyType: 'ResearchColony',
    agriMultiplier: 0.20,
    solarMultiplier: 0,
    mineDensity: 0.18,
    industrialCityBias: 0.15,
    domedSpawnBias: 0.95,
    cityRadiusScale: 0.60,
    spaceportBonus: 0,
  },
  'Tourism Station': {
    colonyType: 'Generic',
    agriMultiplier: 0.55,
    solarMultiplier: 0,
    mineDensity: 0.05,
    industrialCityBias: 0.10,
    domedSpawnBias: 0.65,
    cityRadiusScale: 0.72,
    spaceportBonus: 1,
  },
  'Trade Station': {
    colonyType: 'IndustrialHub',
    agriMultiplier: 0.35,
    solarMultiplier: 0,
    mineDensity: 0.15,
    industrialCityBias: 0.55,
    domedSpawnBias: 0.45,
    cityRadiusScale: 0.85,
    spaceportBonus: 2,
  },
};

export function resolveColonyEconomyProfile(
  designation?: ColonyDesignation,
  phenotypeId?: AlienPhenotypeId,
  opts?: SyntheticCheckOpts
): ColonyEconomyProfile {
  if (!designation) return EMPTY_PROFILE;
  const base = PROFILES_BY_DESIGNATION[designation] ?? PROFILES_BY_DESIGNATION.Colony;
  if (isSyntheticOrCybernetic(phenotypeId, opts)) {
    return {
      ...base,
      agriMultiplier: 0,
      solarMultiplier: SOLAR_MULTIPLIER_BY_DESIGNATION[designation] ?? 1.15,
    };
  }
  return base;
}

/**
 * Deterministic species/general architecture selector:
 *   0 = Hivemind, 1 = Synthetic, 2 = Plantoid, 3 = Fungoid, 4 = Aquatic,
 *   5..9 = general interchangeable pool (BrutalistBlock, TerracedStepped, GlassSpire,
 *          ModularHex, NeoclassicalColonnade).
 */
export function resolveArchStyleId(
  phenotypeId?: AlienPhenotypeId,
  isHivemind = false,
  seed = 0
): ArchStyleId {
  if (isHivemind) return 0;
  if (phenotypeId === 'synthetic') return 1;
  if (phenotypeId === 'plantoid') return 2;
  if (phenotypeId === 'fungoid') return 3;
  if (phenotypeId === 'aquatic') return 4;
  return (5 + (cityHashU32(seed >>> 0) % 5)) as ArchStyleId;
}

/**
 * Normalizes tech level to `[0.0, 1.0]` anchored at `0.0 = 2050s`.
 * Accepts either normalized `[0..1]` values or `ColonyTechStats.techLevel` `[1..10]`.
 */
export function normalizeColonyTechLevel(
  rawTechLevel?: number,
  designation?: ColonyDesignation
): number {
  if (typeof rawTechLevel === 'number' && Number.isFinite(rawTechLevel)) {
    if (rawTechLevel <= 1.0) return Math.max(0, Math.min(1, rawTechLevel));
    return Math.max(0, Math.min(1, (rawTechLevel - 1.0) / 9.0));
  }
  switch (designation) {
    case 'Research Station':
      return 0.68;
    case 'Capital':
      return 0.58;
    case 'Industrial Hub':
      return 0.48;
    case 'Colony':
      return 0.35;
    case 'Agri-World':
      return 0.30;
    case 'Mining Outpost':
      return 0.28;
    case 'Tourism Station':
      return 0.50;
    case 'Trade Station':
      return 0.52;
    default:
      return 0.35;
  }
}

function smooth01(lo: number, hi: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - lo) / Math.max(1e-5, hi - lo)));
  return t * t * (3 - 2 * t);
}

/**
 * Bit-exact CPU mirror of WGSL `evalMineSuitability(dNorm, altNorm, slope, mineDensity, seed)`.
 * Intentionally ignores temperature & moisture so mines spawn in rocky, arid, and cold pockets.
 */
export function evalMineSuitabilityCpu(
  dir3D: readonly [number, number, number],
  altNorm: number,
  slope: number,
  mineDensity: number,
  seed: number
): number {
  if (mineDensity <= 0.001) return 0;
  const len = Math.hypot(dir3D[0], dir3D[1], dir3D[2]) || 1;
  const ndx = dir3D[0] / len;
  const ndy = dir3D[1] / len;
  const ndz = dir3D[2] / len;
  const altBand = smooth01(0.02, 0.14, altNorm) * (1.0 - smooth01(0.76, 0.94, altNorm));
  const slopeBand = 1.0 - smooth01(0.24, 0.42, slope);
  const veinFbm = cityFbm3DCpu(
    ndx * 9.5 + 6.1,
    ndy * 9.5 + 2.3,
    ndz * 9.5 + 4.7,
    ((seed >>> 0) ^ 0x7a1c9b3d) >>> 0,
    3
  );
  const veinMask = smooth01(0.36, 0.68, veinFbm);
  return Math.max(0, Math.min(1, altBand * slopeBand * veinMask * mineDensity));
}

/**
 * Bit-exact CPU mirror of WGSL `evalSolarSuitability(dNorm, tempK, freezingK, moist, solarIntensity, seed)`.
 * Favors hot, dry, flat, non-ice land (deserts and substellar regions of tidally locked worlds).
 */
export function evalSolarSuitabilityCpu(
  dir3D: readonly [number, number, number],
  tempK: number,
  freezingK: number,
  moist: number,
  solarIntensity: number,
  seed: number
): number {
  if (solarIntensity <= 0.001) return 0;
  const len = Math.hypot(dir3D[0], dir3D[1], dir3D[2]) || 1;
  const ndx = dir3D[0] / len;
  const ndy = dir3D[1] / len;
  const ndz = dir3D[2] / len;
  const dT = freezingK > 1 ? tempK - freezingK : tempK - 273.15;
  const heatW = smooth01(2.0, 26.0, dT) * (0.65 + 0.35 * smooth01(24.0, 62.0, dT));
  const dryW = 1.0 - 0.72 * smooth01(0.18, 0.72, moist);
  const fbmPatch = cityFbm3DCpu(
    ndx * 8.2 + 2.9,
    ndy * 8.2 + 5.1,
    ndz * 8.2 + 1.7,
    ((seed >>> 0) ^ 0x5b8f2d41) >>> 0,
    3
  );
  const patchMask = smooth01(0.28, 0.64, fbmPatch);
  return Math.max(0, Math.min(1, heatW * dryW * (0.30 + 0.70 * patchMask) * solarIntensity));
}
