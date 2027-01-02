/**
 * Zook Astro: Early Space Age — Tile Population, GDP & Scaled Monthly Economy Overview
 *
 * Pure headless helper (zero React, zero DOM, zero Three.js).
 * Computes realistic Year-2000 Earth populations (plus off-world colony estimates)
 * and exact district monthly input/output/research flows matching `economyTick.ts`.
 */

import { DISTRICTS } from './catalog';
import {
  computeColonyPopUpkeep,
  computeOffworldInvestmentBonus,
  computeOffworldResearchBonus,
  computeOffworldSpaceportExportDividend,
  previewTilePopDelta,
} from './colonyDemographics';
import {
  computeTileStaffingAndMigration,
  computeUninhabitableDomePopCap,
  isTileCappedAtInitialOutpost,
} from './colonyProgression';
import {
  computeDomeMetrics,
  computeEffectiveTileHabitability,
  isTileUninhabitableForOpenAir,
} from './domeMechanics';
import type { TileDomain, TilePotentials } from './planetFieldSampler';
import {
  computePinEconomicImpact,
  computeTileAreaDistrictRollup,
  POWER_PLANT_BUILDING_SPECS,
} from './simCityEngine';
import { buildPregeneratedCityPins } from './surfacePins';
import {
  computeTileHabitability,
  getTileResourceDistribution,
  type TileResourceEntry,
} from './tileTerrainData';
import type {
  DistrictType,
  FactionState,
  GameResourceKey,
  GameState,
  ResearchMap,
  ResourceMap,
  VoronoiCell,
  TilePopDeltaBreakdown,
  WorldBody,
} from './types';

const SUBSCRIPT_DIGITS: Record<string, string> = {
  '0': '₀',
  '1': '₁',
  '2': '₂',
  '3': '₃',
  '4': '₄',
  '5': '₅',
  '6': '₆',
  '7': '₇',
  '8': '₈',
  '9': '₉',
};

const GAS_FORMULA_MAP: Record<string, string> = {
  nitrogen: 'N₂',
  n2: 'N₂',
  oxygen: 'O₂',
  o2: 'O₂',
  'carbon dioxide': 'CO₂',
  co2: 'CO₂',
  hydrogen: 'H₂',
  h2: 'H₂',
  helium: 'He',
  he: 'He',
  methane: 'CH₄',
  ch4: 'CH₄',
  ammonia: 'NH₃',
  nh3: 'NH₃',
  argon: 'Ar',
  ar: 'Ar',
  'sulfur dioxide': 'SO₂',
  so2: 'SO₂',
  water: 'H₂O',
  'water vapor': 'H₂O',
  h2o: 'H₂O',
  'carbon monoxide': 'CO',
  co: 'CO',
  neon: 'Ne',
  ne: 'Ne',
};

export function formatGasFormula(gasKey: string): string {
  const trimmed = gasKey.trim();
  const mapped = GAS_FORMULA_MAP[trimmed.toLowerCase()];
  if (mapped) return mapped;
  return trimmed.replace(/([A-Za-z])(\d+)/g, (_, ch: string, digits: string) =>
    ch + digits.split('').map((d) => SUBSCRIPT_DIGITS[d] ?? d).join('')
  );
}

export function formatPopulation(pop: number): string {
  if (pop <= 0) return 'Uninhabited';
  if (pop >= 1_000_000) return `${(pop / 1_000_000).toFixed(pop >= 10_000_000 ? 1 : 2)}M`;
  if (pop >= 1_000) return `${Math.round(pop / 1_000)}K`;
  return `${Math.round(pop)}`;
}

export function formatGdpBillions(billions: number): string {
  if (billions <= 0) return '$0';
  if (billions >= 1_000) return `$${(billions / 1_000).toFixed(2)}T`;
  if (billions >= 10) return `$${billions.toFixed(1)}B`;
  if (billions >= 1) return `$${billions.toFixed(2)}B`;
  return `$${Math.max(1, Math.round(billions * 1000))}M`;
}

/** Metro/regional Year-2000 anchor populations (in millions) for Earth tiles. */
const EARTH_CITY_POP_M: Record<string, number> = {
  tokyo: 34.5,
  osaka: 18.6,
  seoul: 21.1,
  beijing: 12.6,
  shanghai: 14.2,
  chongqing: 11.4,
  'guangzhou/shenzhen': 14.8,
  guangzhou: 14.8,
  harbin: 6.4,
  "xi'an": 7.1,
  manila: 13.4,
  jakarta: 15.2,
  bangkok: 9.8,
  mumbai: 16.4,
  delhi: 15.7,
  kolkata: 13.1,
  dhaka: 10.3,
  bengaluru: 6.2,
  hyderabad: 5.9,
  patna: 4.5,
  karachi: 10.1,
  lahore: 6.3,
  kabul: 2.8,
  tehran: 10.4,
  baghdad: 5.6,
  riyadh: 4.1,
  jeddah: 2.9,
  dubai: 1.6,
  'tel aviv': 2.8,
  istanbul: 10.2,
  ankara: 3.7,
  cairo: 13.6,
  lagos: 9.5,
  kinshasa: 6.8,
  johannesburg: 6.1,
  khartoum: 4.0,
  luanda: 3.6,
  tunis: 2.4,
  nairobi: 2.9,
  casablanca: 3.5,
  'addis ababa': 2.9,
  dakar: 2.3,
  'dar es salaam': 2.6,
  'new york': 17.8,
  'los angeles': 11.8,
  chicago: 8.3,
  toronto: 4.8,
  'mexico city': 18.5,
  'santo domingo': 2.9,
  vancouver: 2.2,
  houston: 4.5,
  atlanta: 4.2,
  denver: 2.4,
  'san francisco': 4.1,
  minneapolis: 3.0,
  miami: 5.0,
  'são paulo': 17.1,
  'buenos aires': 12.6,
  manaus: 1.8,
  lima: 7.4,
  bogotá: 6.8,
  santiago: 5.5,
  belém: 1.9,
  caracas: 3.2,
  'porto alegre': 3.7,
  salvador: 3.1,
  london: 8.3,
  paris: 9.7,
  madrid: 5.2,
  berlin: 4.3,
  athens: 3.5,
  rome: 3.7,
  warsaw: 2.7,
  'frankfurt/ruhr': 5.8,
  stockholm: 1.8,
  vienna: 2.2,
  moscow: 12.2,
  'saint petersburg': 4.9,
  kyiv: 3.1,
  tashkent: 2.8,
  almaty: 1.5,
  baku: 2.1,
  minsk: 1.8,
  novosibirsk: 1.6,
  yekaterinburg: 1.5,
  sydney: 4.1,
  melbourne: 3.4,
  perth: 1.5,
};

/** Single source of truth for Year-2000 Earth anchor metro population (millions). */
export function getEarthCityAnchorPopM(name: string): number | null {
  return EARTH_CITY_POP_M[name.toLowerCase()] ?? null;
}

const OFFWORLD_DISTRICT_POP: Record<DistrictType, number> = {
  urban_research: 240_000,
  trade_exchange: 135_000,
  seaport: 125_000,
  planetary_capital: 350_000,
  agriculture: 95_000,
  landing_pad: 25_000,
  spaceport: 120_000,
  space_elevator: 150_000,
  alloys: 110_000,
  electronics: 130_000,
  data_center: 55_000,
  polymers: 85_000,
  energy: 45_000,
  extraction: 70_000,
  deep_mining: 60_000,
  electrolysis_refinery: 38_000,
  organics_cracker: 42_000,
  particle_accelerator: 65_000,
};

const DISTRICT_GDP_B: Record<DistrictType, number> = {
  urban_research: 145,
  trade_exchange: 135,
  seaport: 125,
  planetary_capital: 210,
  data_center: 120,
  electronics: 110,
  landing_pad: 1.8,
  spaceport: 95,
  space_elevator: 180,
  alloys: 82,
  polymers: 64,
  energy: 58,
  extraction: 52,
  deep_mining: 74,
  agriculture: 38,
  electrolysis_refinery: 48,
  organics_cracker: 54,
  particle_accelerator: 130,
};

export interface TileUpkeep {
  power: number;
  credits: number;
  lifeSupport: number;
}

export interface TileOverview {
  domain: TileDomain;
  isIce: boolean;
  isWater: boolean;
  pressureAtm: number;
  population: number;
  populationLabel: string;
  popCap: number;
  popCapLabel: string;
  popGrowthRatePct: number;
  urbanPct: number;
  urbanLabel: string;
  gdpBillions: number;
  gdpLabel: string;
  habitabilityPct: number;
  habitabilityLabel: string;
  /** Capacity modifier: flat buildable land fraction [0..100]. */
  buildableLandPct: number;
  /** Capacity modifier: district slots unlocked by `buildableLand`. */
  maxDistricts: number;
  /** Efficiency modifier: resource/worker output multiplier from habitability. */
  outputMultiplier: number;
  /** Auto-rendered settlement style from habitability / domain. */
  settlementStyle: 'open_air' | 'domed' | 'floating';
  upkeep: TileUpkeep;
  potentials: TilePotentials;
  exploited: TilePotentials;
  resourceDistribution: TileResourceEntry[];
  effectiveInputs: Partial<ResourceMap>;
  effectiveOutputs: Partial<ResourceMap>;
  effectiveResearch: Partial<ResearchMap>;
  hasEconomy: boolean;
  jobsFilled?: number;
  jobsRequired?: number;
  openJobs?: number;
  migrationPull?: number;
  isOutpostCapped?: boolean;
  isDomePopCapped?: boolean;
  popDelta?: TilePopDeltaBreakdown;
  colonyUpkeepPerMo?: Partial<ResourceMap>;
  offworldRoiSummary?: string;
}

export interface PlanetMacroRollup {
  totalPopulation: number;
  totalPopulationLabel: string;
  totalPopCap: number;
  totalPopCapLabel: string;
  weightedHabitabilityPct: number;
  avgBuildableLandPct: number;
  domainFractions: { land: number; ice: number; water: number };
  totalUpkeep: TileUpkeep;
  tileCount: number;
}

/**
 * Estimates Year-2000 regional urbanization fraction and regional per-capita GDP ($K)
 * for a Voronoi tile so Pop & GDP reflect the **entire tile province**, not just its anchor city.
 */
function getEarthTileRegionProfile(cell: VoronoiCell): {
  urbanBase: number;
  catchmentMult: number;
  perCapitaK: number;
} {
  const lat = cell.lat;
  const lon = cell.lon;
  if (Math.abs(lat) > 66) {
    return { urbanBase: 0.35, catchmentMult: 1.0, perCapitaK: 16 };
  }
  // North America (US & Canada)
  if (lon < -52 && lat >= 24) {
    return { urbanBase: 0.79, catchmentMult: 2.3, perCapitaK: 36 };
  }
  // Mexico & Caribbean
  if (lon < -58 && lat >= 10 && lat < 24) {
    return { urbanBase: 0.68, catchmentMult: 2.1, perCapitaK: 8.5 };
  }
  // South America
  if (lon < -30 && lat < 12) {
    return { urbanBase: 0.74, catchmentMult: 2.2, perCapitaK: 5.5 };
  }
  // Western & Northern Europe
  if (lon >= -12 && lon < 20 && lat >= 36) {
    return { urbanBase: 0.77, catchmentMult: 2.1, perCapitaK: 28 };
  }
  // Eastern Europe & Former USSR
  if (lon >= 20 && lon < 85 && lat >= 40) {
    return { urbanBase: 0.67, catchmentMult: 2.2, perCapitaK: 4.8 };
  }
  // Japan & South Korea
  if (lon >= 125 && lat >= 30 && lat <= 46) {
    return { urbanBase: 0.79, catchmentMult: 1.9, perCapitaK: 31 };
  }
  // Australia / Oceania
  if (lon >= 110 && lat < -10) {
    return { urbanBase: 0.85, catchmentMult: 1.5, perCapitaK: 24 };
  }
  // Gulf & Middle East
  if (lon >= 28 && lon < 60 && lat >= 12 && lat < 40) {
    return { urbanBase: 0.68, catchmentMult: 2.0, perCapitaK: 9.5 };
  }
  // North Africa
  if (lon >= -18 && lon < 36 && lat >= 15 && lat < 37) {
    return { urbanBase: 0.52, catchmentMult: 2.2, perCapitaK: 2.8 };
  }
  // Sub-Saharan Africa
  if (lon >= -20 && lon < 52 && lat < 15) {
    return { urbanBase: 0.31, catchmentMult: 2.6, perCapitaK: 1.2 };
  }
  // South Asia (India, Pakistan, Bangladesh)
  if (lon >= 62 && lon < 95 && lat >= 6 && lat < 36) {
    return { urbanBase: 0.28, catchmentMult: 3.1, perCapitaK: 1.4 };
  }
  // China & East/SE Asia
  if (lon >= 95 && lat >= -12 && lat < 50) {
    return { urbanBase: 0.39, catchmentMult: 2.8, perCapitaK: 2.2 };
  }
  return { urbanBase: 0.5, catchmentMult: 2.1, perCapitaK: 6.5 };
}

function computeExploitedPotentials(
  district: DistrictType | null,
  potentials: TilePotentials
): TilePotentials {
  if (!district) return { ore: 0, ice: 0, solar: 0, arable: 0, gas: 0, rare: 0 };
  const round2 = (n: number) => Math.round(n * 100) / 100;
  return {
    ore: district === 'extraction' || district === 'deep_mining' || district === 'alloys' ? round2(potentials.ore * 0.85) : 0,
    ice: district === 'extraction' || district === 'deep_mining' ? round2(potentials.ice * 0.7) : 0,
    solar: district === 'energy' ? round2(potentials.solar * 0.9) : 0,
    arable: district === 'agriculture' ? round2(potentials.arable * 0.9) : 0,
    gas: district === 'polymers' || district === 'spaceport' || district === 'seaport' ? round2(potentials.gas * 0.75) : 0,
    rare: district === 'electronics' || district === 'deep_mining' ? round2(potentials.rare * 0.8) : 0,
  };
}

export function computeTileOverview(
  cell: VoronoiCell,
  body: WorldBody,
  owner: FactionState | null,
  state: GameState
): TileOverview {
  const isWater = cell.isWater ?? cell.isOcean;
  const isIce = Boolean(cell.isIce ?? (!isWater && cell.biome.toLowerCase().includes('ice sheet')));
  const domain: TileDomain = cell.domain ?? (isIce ? 'ice' : isWater ? 'water' : 'land');
  const pressureAtm = cell.pressureAtm ?? Math.round(Math.max(0, body.pressureBar / 1.01325) * 1000) / 1000;
  const isFloatingOcean = isWater && Boolean(owner || cell.district || cell.construction || (cell.surfacePins?.length ?? 0) > 0);
  const rawHabitability01 = isWater ? (isFloatingOcean ? 0.72 : 0) : (cell.habitability ?? computeTileHabitability(cell, body));
  const habitability01 = isWater ? rawHabitability01 : computeEffectiveTileHabitability(cell, body);
  const habitabilityPct = Math.round(habitability01 * 100);
  const habitabilityLabel = isWater ? (isFloatingOcean ? `${habitabilityPct}%` : 'Ocean') : `${habitabilityPct}%`;
  const buildableLand01 = isWater ? (isFloatingOcean ? 0.75 : 0) : (cell.buildableLand ?? (isIce ? 0.45 : 0.62));
  const buildableLandPct = Math.round(buildableLand01 * 100);
  const maxDistricts = isWater ? (isFloatingOcean ? 3 : 0) : (cell.maxDistricts ?? Math.max(1, Math.min(4, Math.round(1 + buildableLand01 * 3))));
  const outputMultiplier = isWater ? (isFloatingOcean ? 0.95 : 0) : Math.round((0.55 + 0.65 * habitability01) * 100) / 100;
  const settlementStyle: 'open_air' | 'domed' | 'floating' = isWater
    ? 'floating'
    : !isIce && habitability01 >= 0.55 && pressureAtm >= 0.35
      ? 'open_air'
      : 'domed';
  const potentials: TilePotentials = cell.potentials ?? {
    ore: 0.45,
    ice: isIce ? 0.78 : isWater ? 0.3 : 0.12,
    solar: 0.45,
    arable: isWater || isIce ? 0 : Math.round(habitability01 * 0.8 * 100) / 100,
    gas: isWater ? 0.42 : 0.18,
    rare: 0.28,
  };
  const activeDistrict = cell.district ?? cell.construction?.item ?? null;
  const exploited = computeExploitedPotentials(cell.district, potentials);
  const resourceDistribution = getTileResourceDistribution(cell, body);

  if (isWater && !isFloatingOcean) {
    return {
      domain: 'water',
      isIce: false,
      isWater: true,
      pressureAtm,
      population: 0,
      populationLabel: 'Ocean',
      popCap: 0,
      popCapLabel: '—',
      popGrowthRatePct: 0,
      urbanPct: 0,
      urbanLabel: '—',
      gdpBillions: 0,
      gdpLabel: '$0',
      habitabilityPct: 0,
      habitabilityLabel: 'Ocean',
      buildableLandPct: 0,
      maxDistricts: 0,
      outputMultiplier: 0,
      settlementStyle: 'domed',
      upkeep: { power: 0, credits: 0, lifeSupport: 0 },
      potentials,
      exploited,
      resourceDistribution,
      effectiveInputs: {},
      effectiveOutputs: {},
      effectiveResearch: {},
      hasEconomy: false,
    };
  }

  const yearsElapsed = state.month / 12;
  let population = 0;
  let urbanPct = 0;
  let perCapitaK = 10;

  if (isFloatingOcean) {
    if (cell.district) {
      population = OFFWORLD_DISTRICT_POP[cell.district] * Math.pow(1.015, yearsElapsed);
      urbanPct = 82;
    } else if (cell.construction) {
      population = 18_000;
      urbanPct = 65;
    } else {
      population = 12_000;
      urbanPct = 55;
    }
    perCapitaK = 22;
  } else if (body.isHomeworld) {
    const cityKey = (cell.baseName ?? cell.name).toLowerCase();
    const region = getEarthTileRegionProfile(cell);
    perCapitaK = region.perCapitaK;
    const baseM = EARTH_CITY_POP_M[cityKey];
    const cityCorePop =
      baseM !== undefined
        ? baseM * 1_000_000
        : Math.abs(cell.lat) > 66
          ? 12_000
          : 2_400_000;

    // Whole-tile regional population scales from anchor metro + surrounding rural/secondary towns
    const regionalScale = Math.abs(cell.lat) > 66 ? 1.0 : Math.max(1.35, (1 / Math.max(0.24, region.urbanBase)) * 0.85 + region.catchmentMult * 0.55);
    population = cityCorePop * regionalScale * Math.pow(1.0085, yearsElapsed);
    if (cell.district) population *= 1.08;

    let uPct = region.urbanBase * 100;
    if (activeDistrict === 'planetary_capital') uPct += 8;
    else if (activeDistrict === 'urban_research' || activeDistrict === 'data_center' || activeDistrict === 'trade_exchange' || activeDistrict === 'seaport') uPct += 5;
    else if (activeDistrict === 'electronics' || activeDistrict === 'alloys' || activeDistrict === 'spaceport') uPct += 4;
    else if (activeDistrict === 'agriculture' || activeDistrict === 'extraction' || activeDistrict === 'deep_mining') uPct -= 4;
    urbanPct = Math.round(Math.max(5, Math.min(98, uPct)));
  } else if (cell.population !== undefined && cell.population > 0) {
    population = cell.population;
    urbanPct = cell.district ? 78 : 65;
  } else if (cell.district) {
    population = OFFWORLD_DISTRICT_POP[cell.district] * Math.pow(1.018, yearsElapsed);
    urbanPct =
      cell.district === 'planetary_capital'
        ? 95
        : cell.district === 'urban_research' ||
            cell.district === 'data_center' ||
            cell.district === 'trade_exchange' ||
            cell.district === 'seaport' ||
            cell.district === 'spaceport' ||
            cell.district === 'electronics'
          ? 91
          : cell.district === 'alloys' || cell.district === 'polymers'
            ? 84
            : 68;
  } else if (cell.construction) {
    population = 15_000;
    urbanPct = 70;
  } else {
    population = 0;
    urbanPct = 0;
  }

  const effectiveInputs: Partial<ResourceMap> = {};
  const effectiveOutputs: Partial<ResourceMap> = {};
  const effectiveResearch: Partial<ResearchMap> = {};

  if (activeDistrict) {
    const def = DISTRICTS[activeDistrict];
    const traits = owner?.traits ?? [];
    const unlocked = owner?.unlockedTechs ?? [];

    const alloyMult = unlocked.includes('advanced_alloys') ? 1.2 : 1.0;
    const nobleMult =
      (unlocked.includes('heavy_noble_distillation') ? 1.35 : 1.0) *
      (traits.includes('cryo_engineering') ? 1.15 : 1.0);
    const elecTraitMult = traits.includes('semiconductor_cluster') ? 1.12 : 1.0;
    const extractTraitMult = traits.includes('deep_crust_refining') ? 1.12 : 1.0;
    const agroTraitMult = traits.includes('closed_loop_agronomy') ? 1.15 : 1.0;
    const hydroYieldMult =
      (unlocked.includes('hydroponic_cultivars') ? 1.2 : 1.0) *
      (unlocked.includes('rad_hardened_biospheres') ? 1.15 : 1.0);
    const extremophileMult = unlocked.includes('extremophile_bioreactors') ? 1.2 : 1.0;
    const waterTraitMult = traits.includes('cryo_engineering') ? 1.15 : 1.0;

    for (const [kRaw, v] of Object.entries(def.inputs)) {
      const k = kRaw as GameResourceKey;
      if (typeof v === 'number' && v > 0) effectiveInputs[k] = Math.round(v * 100) / 100;
    }

    for (const [kRaw, v] of Object.entries(def.outputs)) {
      const k = kRaw as GameResourceKey;
      if (typeof v !== 'number' || v <= 0) continue;
      let m = 1.0;
      if (cell.bonusResource === k) m *= cell.bonusMultiplier;
      if (k in body.depositRichness) {
        m *= 0.65 + (body.depositRichness[k as keyof typeof body.depositRichness] ?? 1.0) * 0.55;
      }
      if (k === 'alloys') m *= alloyMult;
      if (k === 'nobleGases') m *= nobleMult;
      if (k === 'electronics') m *= elecTraitMult;
      if (k === 'metals' || k === 'silicates') m *= extractTraitMult;
      if (k === 'food' || k === 'organics') m *= agroTraitMult;
      if (k === 'food' || k === 'oxygen') m *= hydroYieldMult;
      if (k === 'ammonia' || k === 'organics') m *= extremophileMult;
      if (k === 'water') m *= waterTraitMult;
      m *= computeOffworldInvestmentBonus(body, k);
      if (body.isHomeworld) {
        if (k === 'lanthanides') m *= state.homeworldDepletion.lanthanideReserveFrac;
        if (k === 'actinides') m *= state.homeworldDepletion.actinideReserveFrac;
        if (k === 'nobleGases') m *= state.homeworldDepletion.nobleGasReserveFrac;
      }
      effectiveOutputs[k] = Math.round(v * m * 10) / 10;
    }

    const homeResearchMult = body.isHomeworld
      ? (unlocked.includes('closed_loop_arcology') ? 1.25 : 1.0) *
        (unlocked.includes('machine_intelligence') ? 1.2 : 1.0) *
        (traits.includes('orbital_finance') ? 1.12 : 1.0)
      : 1.0;
    const physicsTechMult = unlocked.includes('orbital_optics') ? 1.15 : 1.0;
    const engineeringTechMult = unlocked.includes('zero_g_drydocks') ? 1.15 : 1.0;
    const mathTechMult = unlocked.includes('autonomous_logistics') ? 1.15 : 1.0;
    const biologyTechMult =
      (unlocked.includes('space_medicine') ? 1.15 : 1.0) *
      (unlocked.includes('rad_hardened_biospheres') ? 1.15 : 1.0);

    const offResMult = computeOffworldResearchBonus(body);
    if (def.research.physics) effectiveResearch.physics = Math.round(def.research.physics * homeResearchMult * offResMult * physicsTechMult * 10) / 10;
    if (def.research.materials) effectiveResearch.materials = Math.round(def.research.materials * homeResearchMult * offResMult * 10) / 10;
    if (def.research.engineering) effectiveResearch.engineering = Math.round(def.research.engineering * homeResearchMult * offResMult * engineeringTechMult * 10) / 10;
    if (def.research.mathematics) effectiveResearch.mathematics = Math.round(def.research.mathematics * homeResearchMult * offResMult * mathTechMult * 10) / 10;
    if (def.research.biology) effectiveResearch.biology = Math.round(def.research.biology * homeResearchMult * offResMult * biologyTechMult * 10) / 10;
  }

  // Add completed SimCity area-measured zones & discrete buildings (1:1 economy, GDP & residential pop sync)
  let simCityExtraPop = 0;
  let simCityExtraPopCap = 0;
  let simCityExtraGdpB = 0;
  let simCityHasActive = false;
  if (cell.surfacePins && cell.surfacePins.length > 0) {
    for (const pin of cell.surfacePins) {
      const imp = computePinEconomicImpact(pin, cell, body);
      if (!imp.isOperational) continue;
      simCityExtraGdpB += imp.activeGdpBillions;
      if (imp.tracksPopulation) {
        simCityExtraPop += imp.population;
        simCityExtraPopCap += imp.popCap;
      }
    }
    const rollup = computeTileAreaDistrictRollup(cell, body, buildPregeneratedCityPins(body, cell, state.seed));
    if (rollup.residentialAreaKm2 > 0) {
      simCityHasActive = true;
      const resScale = rollup.residentialAreaKm2 / 4.0;
      effectiveOutputs.population = Math.round(((effectiveOutputs.population ?? 0) + 0.35 * resScale) * 10) / 10;
      effectiveOutputs.money = Math.round(((effectiveOutputs.money ?? 0) + 1.4 * resScale) * 10) / 10;
    }
    if (rollup.industrialAreaKm2 > 0 || rollup.industrialUpkeepAreaKm2 > 0) {
      simCityHasActive = true;
      const indOutScale = rollup.industrialAreaKm2 / 4.0;
      const indInScale = Math.max(rollup.industrialUpkeepAreaKm2, rollup.industrialAreaKm2) / 4.0;
      effectiveInputs.metals = Math.round(((effectiveInputs.metals ?? 0) + 2.0 * indInScale) * 100) / 100;
      effectiveInputs.organics = Math.round(((effectiveInputs.organics ?? 0) + 1.0 * indInScale) * 100) / 100;
      effectiveInputs.energy = Math.round(((effectiveInputs.energy ?? 0) + 1.5 * indInScale) * 100) / 100;
      if (indOutScale > 0) {
        effectiveOutputs.alloys = Math.round(((effectiveOutputs.alloys ?? 0) + 2.2 * indOutScale) * 10) / 10;
        effectiveOutputs.polymers = Math.round(((effectiveOutputs.polymers ?? 0) + 1.8 * indOutScale) * 10) / 10;
        effectiveOutputs.money = Math.round(((effectiveOutputs.money ?? 0) + 3.0 * indOutScale) * 10) / 10;
        effectiveResearch.materials = Math.round(((effectiveResearch.materials ?? 0) + 0.8 * indOutScale) * 10) / 10;
        effectiveResearch.engineering = Math.round(((effectiveResearch.engineering ?? 0) + 0.8 * indOutScale) * 10) / 10;
      }
    }
    const addScaledDistrict = (dKey: DistrictType, outMult: number, inMult: number) => {
      if (outMult <= 0 && inMult <= 0) return;
      simCityHasActive = true;
      const dDef = DISTRICTS[dKey];
      for (const [kRaw, v] of Object.entries(dDef.inputs)) {
        const k = kRaw as GameResourceKey;
        if (typeof v === 'number' && v > 0 && inMult > 0) {
          effectiveInputs[k] = Math.round(((effectiveInputs[k] ?? 0) + v * inMult) * 100) / 100;
        }
      }
      if (outMult > 0) {
        for (const [kRaw, v] of Object.entries(dDef.outputs)) {
          const k = kRaw as GameResourceKey;
          if (typeof v === 'number' && v > 0) {
            effectiveOutputs[k] = Math.round(((effectiveOutputs[k] ?? 0) + v * outMult) * 10) / 10;
          }
        }
        for (const [rKey, rVal] of Object.entries(dDef.research)) {
          const rk = rKey as keyof ResearchMap;
          if (typeof rVal === 'number' && rVal > 0) {
            effectiveResearch[rk] = Math.round(((effectiveResearch[rk] ?? 0) + rVal * outMult) * 10) / 10;
          }
        }
      }
    };
    for (const entry of Object.values(rollup.byDistrict)) {
      if (entry && (entry.areaFactor > 0 || entry.upkeepFactor > 0)) {
        addScaledDistrict(entry.district, entry.areaFactor, Math.max(entry.upkeepFactor, entry.areaFactor));
      }
    }
    const hubKeys = new Set([
      ...Object.keys(rollup.completedHubsByDistrict),
      ...Object.keys(rollup.upkeepHubsByDistrict),
    ]);
    for (const dKey of hubKeys) {
      const outCnt = rollup.completedHubsByDistrict[dKey as DistrictType] ?? 0;
      const inCnt = Math.max(rollup.upkeepHubsByDistrict[dKey as DistrictType] ?? 0, outCnt);
      if (outCnt > 0 || inCnt > 0) addScaledDistrict(dKey as DistrictType, outCnt, inCnt);
    }
    const saKeys = new Set([
      ...Object.keys(rollup.completedStandaloneByKind),
      ...Object.keys(rollup.upkeepStandaloneByKind),
    ]);
    for (const kRaw of saKeys) {
      const outCnt = rollup.completedStandaloneByKind[kRaw as keyof typeof POWER_PLANT_BUILDING_SPECS] ?? 0;
      const inCnt = Math.max(rollup.upkeepStandaloneByKind[kRaw as keyof typeof POWER_PLANT_BUILDING_SPECS] ?? 0, outCnt);
      if (outCnt <= 0 && inCnt <= 0) continue;
      const spec = POWER_PLANT_BUILDING_SPECS[kRaw as keyof typeof POWER_PLANT_BUILDING_SPECS];
      if (!spec) continue;
      simCityHasActive = true;
      for (const [ik, v] of Object.entries(spec.inputs)) {
        const k = ik as GameResourceKey;
        if (typeof v === 'number' && v > 0 && inCnt > 0) {
          effectiveInputs[k] = Math.round(((effectiveInputs[k] ?? 0) + v * inCnt) * 100) / 100;
        }
      }
      if (outCnt > 0) {
        for (const [ok, v] of Object.entries(spec.outputs)) {
          const k = ok as GameResourceKey;
          if (typeof v === 'number' && v > 0) {
            effectiveOutputs[k] = Math.round(((effectiveOutputs[k] ?? 0) + v * outCnt) * 10) / 10;
          }
        }
        for (const [rKey, rVal] of Object.entries(spec.research)) {
          const rk = rKey as keyof ResearchMap;
          if (typeof rVal === 'number' && rVal > 0) {
            effectiveResearch[rk] = Math.round(((effectiveResearch[rk] ?? 0) + rVal * outCnt) * 10) / 10;
          }
        }
      }
    }
  }

  // Keep Colony Ship passengerCapacity exact on seeded off-world tiles (no synthetic downtown inflation!)
  if (body.isHomeworld || cell.population === undefined) {
    population += simCityExtraPop;
  }

  let gdpBillions = 0;
  if (body.isHomeworld) {
    // Whole Voronoi tile GDP derived from regional tile population & Year-2000 regional GDP/capita
    gdpBillions = (population * perCapitaK * 1000) / 1e9;
    if (cell.district) gdpBillions += DISTRICT_GDP_B[cell.district] * 0.45;
  } else if (cell.district) {
    gdpBillions = DISTRICT_GDP_B[cell.district] * (0.85 + cell.bonusMultiplier * 0.25);
  } else if (cell.population !== undefined && cell.population > 0) {
    gdpBillions = Math.max(0.5, (cell.population * 18_000) / 1e9);
  } else if (cell.construction) {
    gdpBillions = 4.2;
  }
  gdpBillions += simCityExtraGdpB;

  const estRDome = Math.max(120_000, (body.radiusEarth || 1) * 637_100);
  const isUninhabitable = !body.isHomeworld && isTileUninhabitableForOpenAir(cell, body);
  const isDomePopCapped = isUninhabitable && (cell.surfacePins?.length ?? 0) > 0;
  const isOutpostCapped = isTileCappedAtInitialOutpost(cell, body);

  // Capacity-driven popCap: on uninhabitable worlds with surface pins, hard ceiling is dome volume (+ outpost bunker)!
  const areaScale = Math.max(0.002, cell.areaFrac ?? (body.isHomeworld ? 0.003 : 0.02));
  const baseCap = body.isHomeworld
    ? Math.max(population * 1.35, 180_000_000 * buildableLand01 * (areaScale / 0.003))
    : Math.max(population * 1.8, 3_500_000 * buildableLand01 * (areaScale / 0.02));
  const popCap = isDomePopCapped
    ? computeUninhabitableDomePopCap(cell, body, state, estRDome)
    : Math.round(baseCap + simCityExtraPopCap);
  const popDelta = previewTilePopDelta(cell, body, state, {
    population,
    popCap,
    gdpBillions,
    owner,
  });
  const colonyUpkeepPerMo =
    !body.isHomeworld && population > 0
      ? computeColonyPopUpkeep(cell, body, population)
      : {};
  for (const [kRaw, v] of Object.entries(colonyUpkeepPerMo)) {
    const k = kRaw as GameResourceKey;
    if (typeof v === 'number' && v > 0) {
      effectiveInputs[k] = Math.round(((effectiveInputs[k] ?? 0) + v) * 100) / 100;
    }
  }
  const spaceportDividend =
    !body.isHomeworld && (cell.district === 'spaceport' || (cell.surfacePins ?? []).some((p) => p.kind === 'spaceport' && !p.isDraft && (p.constructionDaysRemaining ?? 0) <= 0))
      ? computeOffworldSpaceportExportDividend(body, 1)
      : 0;
  if (spaceportDividend > 0) {
    effectiveOutputs.money = Math.round(((effectiveOutputs.money ?? 0) + spaceportDividend) * 100) / 100;
  }
  const offworldRoiSummary = !body.isHomeworld
    ? `Frontier +65% extract · +35% mfg · +40% sci${spaceportDividend > 0 ? ` · +${spaceportDividend.toFixed(1)} CR export` : ''}`
    : undefined;

  const popGrowthRatePct = isOutpostCapped
    ? 0
    : population > 0
      ? Math.round(((popDelta.netMonthly * 12) / population) * 10000) / 100
      : 0;
  const staffing = computeTileStaffingAndMigration(
    cell,
    body,
    population,
    popCap,
    buildPregeneratedCityPins(body, cell, state.seed)
  );

  // Upkeep scales with structure presence & 1 - habitability (life support)
  let domeEnergyUpkeep = 0;
  let domeOxygenUpkeep = 0;
  for (const dp of cell.surfacePins ?? []) {
    if (dp.kind !== 'dome_core' || dp.isDraft) continue;
    const dm = computeDomeMetrics(dp, cell, body, state, estRDome);
    domeEnergyUpkeep += dm.energyUpkeepPerMo;
    domeOxygenUpkeep += dm.oxygenUpkeepPerMo;
  }
  if (domeEnergyUpkeep > 0) {
    effectiveInputs.energy = Math.round(((effectiveInputs.energy ?? 0) + domeEnergyUpkeep) * 100) / 100;
  }
  if (domeOxygenUpkeep > 0) {
    effectiveInputs.oxygen = Math.round(((effectiveInputs.oxygen ?? 0) + domeOxygenUpkeep) * 100) / 100;
  }
  const lifeSupportFactor = Math.max(0, 1 - habitability01);
  const basePower = cell.district ? (DISTRICTS[cell.district].inputs.energy ?? 0) : 0;
  const upkeep: TileUpkeep = {
    power: Math.round((basePower + domeEnergyUpkeep + (cell.ownerFactionId ? 0.4 + lifeSupportFactor * 0.9 : 0)) * 10) / 10,
    credits: Math.round(((cell.district ? 1.2 : cell.ownerFactionId ? 0.35 : 0) + lifeSupportFactor * (cell.ownerFactionId ? 1.1 : 0.4)) * 10) / 10,
    lifeSupport: Math.round((domeOxygenUpkeep + lifeSupportFactor * (cell.district ? 3.2 : 1.4)) * 10) / 10,
  };

  return {
    domain,
    isIce,
    isWater,
    pressureAtm,
    population: Math.round(population),
    populationLabel: formatPopulation(population),
    popCap,
    popCapLabel: formatPopulation(popCap),
    popGrowthRatePct,
    urbanPct,
    urbanLabel: population > 0 ? `${urbanPct}%` : '—',
    gdpBillions: Math.round(gdpBillions * 100) / 100,
    gdpLabel: formatGdpBillions(gdpBillions),
    habitabilityPct,
    habitabilityLabel,
    buildableLandPct,
    maxDistricts,
    outputMultiplier,
    settlementStyle,
    upkeep,
    potentials,
    exploited,
    resourceDistribution,
    effectiveInputs,
    effectiveOutputs,
    effectiveResearch,
    hasEconomy: Boolean(activeDistrict) || simCityHasActive,
    jobsFilled: staffing.totalJobsFilled,
    jobsRequired: staffing.totalJobsRequired,
    openJobs: staffing.openJobs,
    migrationPull: staffing.migrationPull,
    isOutpostCapped,
    isDomePopCapped,
    popDelta,
    colonyUpkeepPerMo,
    offworldRoiSummary,
  };
}

/**
 * Area-weighted empire/planet macro roll-up strictly aggregating all surface tiles.
 */
export function computePlanetMacroRollup(body: WorldBody, state: GameState): PlanetMacroRollup {
  const factionById = Object.fromEntries(state.factions.map((f) => [f.id, f]));
  let totalPopulation = 0;
  let totalPopCap = 0;
  let landArea = 0;
  let iceArea = 0;
  let waterArea = 0;
  let habWeightedSum = 0;
  let habWeight = 0;
  let flatWeightedSum = 0;
  let flatWeight = 0;
  let upPower = 0;
  let upCredits = 0;
  let upLS = 0;

  for (const cell of body.voronoiCells) {
    const owner = cell.ownerFactionId ? factionById[cell.ownerFactionId] ?? null : null;
    const ov = computeTileOverview(cell, body, owner, state);
    const w = Math.max(0.0005, cell.areaFrac ?? 1 / Math.max(1, body.voronoiCells.length));
    if (ov.isWater) {
      waterArea += w;
    } else if (ov.isIce) {
      iceArea += w;
      habWeightedSum += ov.habitabilityPct * w;
      habWeight += w;
      flatWeightedSum += ov.buildableLandPct * w;
      flatWeight += w;
    } else {
      landArea += w;
      habWeightedSum += ov.habitabilityPct * w;
      habWeight += w;
      flatWeightedSum += ov.buildableLandPct * w;
      flatWeight += w;
    }
    totalPopulation += ov.population;
    totalPopCap += ov.popCap;
    if (cell.ownerFactionId) {
      upPower += ov.upkeep.power;
      upCredits += ov.upkeep.credits;
      upLS += ov.upkeep.lifeSupport;
    }
  }

  const totalArea = Math.max(1e-6, landArea + iceArea + waterArea);
  return {
    totalPopulation: Math.round(totalPopulation),
    totalPopulationLabel: formatPopulation(totalPopulation),
    totalPopCap: Math.round(totalPopCap),
    totalPopCapLabel: formatPopulation(totalPopCap),
    weightedHabitabilityPct: habWeight > 0 ? Math.round(habWeightedSum / habWeight) : 0,
    avgBuildableLandPct: flatWeight > 0 ? Math.round(flatWeightedSum / flatWeight) : 0,
    domainFractions: {
      land: Math.round((landArea / totalArea) * 100),
      ice: Math.round((iceArea / totalArea) * 100),
      water: Math.round((waterArea / totalArea) * 100),
    },
    totalUpkeep: {
      power: Math.round(upPower * 10) / 10,
      credits: Math.round(upCredits * 10) / 10,
      lifeSupport: Math.round(upLS * 10) / 10,
    },
    tileCount: body.voronoiCells.length,
  };
}
