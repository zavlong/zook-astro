/**
 * Zook Astro — Colony Population, Environmental Productivity, Semi-Log Economy
 *              & System Economy Rollup
 *
 * Habitability is evaluated strictly ONCE inside `spawnColony()` and cached on
 * the returned `SpawnedColony` object. All downstream calculations (population,
 * productivity, upkeep penalties, resource flows, and system rollups) consume
 * only the cached `habitability` value.
 */

import type { ColonyDesignation, SectorEmpire } from '../data/empireData';
import { parsePlanetKey } from '../data/empireSession';
import { PRNG, seedFromId } from '../generation/prng';
import { clamp } from '../math/mathUtils';
import { computeHabitability } from './habitability';
import type {
  ColonyEconomyBreakdown,
  ColonyEfficiencyFactors,
  ColonyEfficiencyRating,
  ColonyRole,
  HabitabilityOptions,
  HabitabilityPlanetEnv,
  NonAqueousLiquid,
  ResourceBundle,
  ResourceKey,
  SpawnedColony,
  SpeciesBiology,
  SpeciesHomeworldProfile,
  SystemBalanceLabel,
  SystemEconomyTotal,
} from './colonyEconomyTypes';

const RESOURCE_KEYS: readonly ResourceKey[] = [
  'energy',
  'minerals',
  'food',
  'alloys',
  'consumerGoods',
  'research',
];

const LOW_POP_STATIONS: ReadonlySet<ColonyRole> = new Set<ColonyRole>([
  'mining_station',
  'research_station',
  'energy_station',
  'tourism_station',
  'trade_station',
]);

/** Role labor shares driving semi-logarithmic production before tech/env multipliers. */
const ROLE_LABOR_SHARES: Record<ColonyRole, ResourceBundle> = {
  large_colony: { energy: 1.0, minerals: 0.65, food: 0.85, alloys: 0.55, consumerGoods: 0.85, research: 0.65 },
  small_colony: { energy: 0.85, minerals: 0.60, food: 0.80, alloys: 0.35, consumerGoods: 0.55, research: 0.35 },
  agri_world: { energy: 0.55, minerals: 0.25, food: 2.30, alloys: 0.15, consumerGoods: 0.35, research: 0.20 },
  industrial_hub: { energy: 0.65, minerals: 0.45, food: 0.30, alloys: 1.95, consumerGoods: 1.35, research: 0.45 },
  mining_station: { energy: 0.35, minerals: 2.40, food: 0.0, alloys: 0.65, consumerGoods: 0.0, research: 0.15 },
  research_station: { energy: 0.30, minerals: 0.10, food: 0.0, alloys: 0.10, consumerGoods: 0.0, research: 2.60 },
  energy_station: { energy: 2.85, minerals: 0.15, food: 0.0, alloys: 0.20, consumerGoods: 0.0, research: 0.20 },
  tourism_station: { energy: 0.75, minerals: 0.10, food: 0.20, alloys: 0.10, consumerGoods: 2.35, research: 0.75 },
  trade_station: { energy: 1.45, minerals: 0.55, food: 0.0, alloys: 0.85, consumerGoods: 1.95, research: 0.35 },
};

/** Unit credit weights used to compute `grossValue`, `upkeepValue`, and `netValue`. */
export const RESOURCE_CREDIT_VALUES: Readonly<ResourceBundle> = {
  energy: 1.0,
  minerals: 1.2,
  food: 0.9,
  alloys: 2.8,
  consumerGoods: 1.6,
  research: 3.2,
};

function zeroBundle(): ResourceBundle {
  return { energy: 0, minerals: 0, food: 0, alloys: 0, consumerGoods: 0, research: 0 };
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function bundleValue(b: ResourceBundle): number {
  let sum = 0;
  for (const k of RESOURCE_KEYS) {
    sum += b[k] * RESOURCE_CREDIT_VALUES[k];
  }
  return round2(sum);
}

export function formatEconomyPopulation(popCount: number): string {
  if (popCount >= 1e9) return `${(popCount / 1e9).toFixed(2)}B`;
  if (popCount >= 1e6) return `${(popCount / 1e6).toFixed(1)}M`;
  if (popCount >= 1e3) return `${(popCount / 1e3).toFixed(1)}K`;
  return `${Math.round(popCount)}`;
}

export function isLowPopStationRole(role: ColonyRole): boolean {
  return LOW_POP_STATIONS.has(role);
}

/** Flat mining station productivity bonus from harvesting a planetary ring system. */
export const RING_MINING_BONUS = 3.5;

/** Productivity bonus per other orbital station in the same star system for Trade Stations. */
export const TRADE_STATION_PER_OTHER_STATION_BONUS = 1.8;

/** Maximum number of other stations in the system contributing to a Trade Station's synergy bonus. */
export const TRADE_STATION_MAX_SYNERGY_STATIONS = 5;

/** Colony designations treated as orbital stations for Trade Station system synergy. */
export const STATION_DESIGNATIONS: ReadonlySet<ColonyDesignation> = new Set<ColonyDesignation>([
  'Mining Outpost',
  'Research Station',
  'Tourism Station',
  'Trade Station',
]);

/**
 * Counts how many *other* orbital stations belong to the same star system as `selfKey`.
 */
export function countOtherStationsInSystem(
  empire: Pick<SectorEmpire, 'claimedPlanetKeys' | 'planetDesignations'> | null | undefined,
  selfKey: string
): number {
  const selfSystemId = parsePlanetKey(selfKey).systemId;
  if (!empire || !selfSystemId) return 0;

  const keys = new Set<string>(empire.claimedPlanetKeys ?? []);
  if (empire.planetDesignations) {
    for (const k of Object.keys(empire.planetDesignations)) {
      keys.add(k);
    }
  }

  let count = 0;
  for (const key of keys) {
    if (key === selfKey) continue;
    if (parsePlanetKey(key).systemId !== selfSystemId) continue;
    const desig = empire.planetDesignations?.[key] || 'Colony';
    if (STATION_DESIGNATIONS.has(desig)) {
      count += 1;
    }
  }
  return count;
}

/**
 * Maps an empire `ColonyDesignation` string onto the authoritative economy `ColonyRole`.
 */
export function mapDesignationToColonyRole(
  designation: ColonyDesignation,
  env?: HabitabilityPlanetEnv
): ColonyRole {
  switch (designation) {
    case 'Capital':
      return 'large_colony';
    case 'Agri-World':
      return 'agri_world';
    case 'Industrial Hub':
      return 'industrial_hub';
    case 'Research Station':
      return 'research_station';
    case 'Mining Outpost':
      if (env && !env.hasRings && (env.isGasGiant || env.isMolten)) {
        return 'energy_station';
      }
      return 'mining_station';
    case 'Tourism Station':
      return 'tourism_station';
    case 'Trade Station':
      return 'trade_station';
    case 'Colony':
    default:
      return 'small_colony';
  }
}

/**
 * Computes colony population in **billions** from cached habitability and role floor.
 */
export function computeColonyPopulation(
  role: ColonyRole,
  cachedHabitability: number,
  rng01: number
): number {
  const h = clamp(cachedHabitability, 0, 1);
  const r = clamp(rng01, 0, 1);
  switch (role) {
    case 'large_colony':
      return 2.0 + 4.0 * h + 2.0 * r;
    case 'agri_world':
      return 1.0 + 1.5 * h + 0.5 * r;
    case 'industrial_hub':
      return 0.5 + 1.0 * h + 0.5 * r;
    case 'small_colony':
      return 0.1 + 0.3 * h + 0.1 * r;
    case 'mining_station':
    case 'research_station':
    case 'energy_station':
      return 0.006 + 0.008 * r + 0.004 * h;
    case 'tourism_station':
      return 0.008 + 0.012 * r + 0.010 * h;
    case 'trade_station':
      return 0.010 + 0.015 * r + 0.005 * h;
  }
}

/**
 * Computes environmental productivity multiplier for each colony role.
 * Low-pop stations scale strongly with planet traits and stay largely decoupled from `h`.
 */
export function computeProductivityMultiplier(
  role: ColonyRole,
  planet: HabitabilityPlanetEnv,
  species: SpeciesHomeworldProfile,
  cachedHabitability: number
): number {
  const h = clamp(cachedHabitability, 0, 1);
  const stationHabFactor = 0.90 + 0.10 * h;

  switch (role) {
    case 'mining_station': {
      const iron = clamp(planet.ironContent, 0, 1);
      const ringBonus = planet.hasRings ? RING_MINING_BONUS : 0.0;
      return (3.5 + 8.5 * iron + ringBonus) * stationHabFactor;
    }
    case 'energy_station': {
      const base =
        4.0 + (planet.isGasGiant ? 5.0 : 0.0) + (planet.isMolten ? 4.5 : 0.0);
      return base * stationHabFactor;
    }
    case 'research_station': {
      const qualifying: NonAqueousLiquid[] =
        species.solvent === 'ammonia' ? ['CH4', 'SO2', 'H2O'] : ['CH4', 'SO2', 'NH3'];
      const present = new Set(planet.nonAqueousLiquids);
      let count = 0;
      for (const liq of qualifying) {
        if (present.has(liq)) count += 1;
      }
      return (4.0 + 3.5 * count) * stationHabFactor;
    }
    case 'agri_world':
      return 0.4 + 1.2 * h + (planet.isOceanWorld ? 0.5 : 0.0);
    case 'industrial_hub':
      return 0.45 + 1.1 * h + (planet.isGasGiant || planet.nearGasGiant ? 0.45 : 0.0);
    case 'tourism_station': {
      const scenic =
        3.5 +
        (planet.hasRings ? 3.0 : 0.0) +
        (planet.isOceanWorld ? 2.5 : 0.0) +
        (planet.hasBiosphere ? 2.5 : 0.0) +
        (planet.isGasGiant || planet.nearGasGiant ? 2.0 : 0.0);
      return scenic * (0.70 + 0.30 * h);
    }
    case 'trade_station': {
      const otherStations = Math.max(0, Math.floor(planet.systemOtherStations ?? 0));
      const cappedStations = Math.min(TRADE_STATION_MAX_SYNERGY_STATIONS, otherStations);
      const stationSynergy = cappedStations * TRADE_STATION_PER_OTHER_STATION_BONUS;
      const hub =
        3.5 +
        stationSynergy +
        (planet.isGasGiant || planet.nearGasGiant ? 2.0 : 0.0) +
        (planet.hasRings ? 1.5 : 0.0) +
        (h >= 0.45 || planet.isOceanWorld ? 1.5 : 0.0) +
        (clamp(planet.ironContent, 0, 1) >= 0.6 ? 1.0 : 0.0);
      return hub * stationHabFactor;
    }
    case 'large_colony':
    case 'small_colony':
      return 0.35 + 1.15 * h;
  }
}

const ENV_PROD_BOUNDS: Record<ColonyRole, readonly [number, number]> = {
  large_colony: [0.35, 1.50],
  small_colony: [0.35, 1.50],
  agri_world: [0.40, 2.10],
  industrial_hub: [0.45, 2.00],
  mining_station: [3.15, 15.5],
  energy_station: [3.60, 13.5],
  research_station: [3.60, 14.5],
  tourism_station: [2.45, 13.5],
  trade_station: [3.15, 16.0],
};

const ROLE_PEAK_EFFECTIVE_POP: Record<ColonyRole, number> = {
  large_colony: 19.0,
  agri_world: 14.9,
  industrial_hub: 13.2,
  small_colony: 7.8,
  mining_station: 0.72,
  research_station: 0.72,
  energy_station: 0.72,
  tourism_station: 1.15,
  trade_station: 1.15,
};

/**
 * Normalizes semi-logarithmic `effectivePop` relative to a colony role's expected peak scale.
 */
export function computePopulationScalePct(role: ColonyRole, effectivePop: number): number {
  const peak = ROLE_PEAK_EFFECTIVE_POP[role] || 10.0;
  return Math.round(clamp(effectivePop / peak, 0, 1) * 100);
}

/**
 * Computes the causal planetary resource / site richness factor driving colony productivity.
 */
export function computeColonyResourceFactor(
  role: ColonyRole,
  planet: HabitabilityPlanetEnv,
  species: SpeciesHomeworldProfile,
  cachedHabitability: number
): { resourcesPct: number; resourceLabel: string } {
  const h = clamp(cachedHabitability, 0, 1);
  const iron = clamp(planet.ironContent, 0, 1);
  const ironPct = Math.round(iron * 100);

  switch (role) {
    case 'mining_station':
      if (planet.hasRings) {
        return {
          resourcesPct: Math.min(100, ironPct + 30),
          resourceLabel: `Iron ${ironPct}% + Rings`,
        };
      }
      return {
        resourcesPct: ironPct,
        resourceLabel: `Iron ${ironPct}%`,
      };
    case 'energy_station': {
      const score = ((planet.isGasGiant ? 5.0 : 0.0) + (planet.isMolten ? 4.5 : 0.0) + 2.0) / 10.0;
      const label =
        planet.isGasGiant && planet.isMolten
          ? 'Gas + Molten'
          : planet.isGasGiant
            ? 'Gas Giant'
            : planet.isMolten
              ? 'Molten'
              : 'Standard';
      return {
        resourcesPct: Math.round(clamp(score, 0, 1) * 100),
        resourceLabel: label,
      };
    }
    case 'research_station': {
      const qualifying: NonAqueousLiquid[] =
        species.solvent === 'ammonia' ? ['CH4', 'SO2', 'H2O'] : ['CH4', 'SO2', 'NH3'];
      const present = new Set(planet.nonAqueousLiquids);
      let count = 0;
      for (const liq of qualifying) {
        if (present.has(liq)) count += 1;
      }
      return {
        resourcesPct: Math.round(clamp(0.25 + 0.25 * count, 0, 1) * 100),
        resourceLabel: count > 0 ? `${count} exotic${count === 1 ? '' : 's'}` : 'Standard',
      };
    }
    case 'agri_world': {
      const hostile = planet.isBarren || planet.isMolten || planet.isFrozen || planet.isGasGiant;
      const score = h * 0.65 + (planet.isOceanWorld ? 0.35 : hostile ? 0.0 : 0.20);
      return {
        resourcesPct: Math.round(clamp(score, 0, 1) * 100),
        resourceLabel: planet.isOceanWorld ? 'Ocean +0.5×' : h >= 0.5 ? 'Fertile' : 'Harsh',
      };
    }
    case 'industrial_hub': {
      const hasGas = Boolean(planet.isGasGiant || planet.nearGasGiant);
      const score = iron * 0.65 + (hasGas ? 0.35 : 0.12);
      return {
        resourcesPct: Math.round(clamp(score, 0, 1) * 100),
        resourceLabel: hasGas ? 'Gas Feed' : `Iron ${ironPct}%`,
      };
    }
    case 'tourism_station': {
      const tags: string[] = [];
      let score = 0.20;
      if (planet.hasRings) { tags.push('Rings'); score += 0.25; }
      if (planet.hasBiosphere) { tags.push('Biosphere'); score += 0.23; }
      if (planet.isOceanWorld) { tags.push('Ocean'); score += 0.22; }
      if (planet.isGasGiant || planet.nearGasGiant) { tags.push('Vista'); score += 0.18; }
      return {
        resourcesPct: Math.round(clamp(score, 0, 1) * 100),
        resourceLabel: tags.length > 0 ? tags.slice(0, 2).join(' + ') : 'Frontier',
      };
    }
    case 'trade_station': {
      const otherStations = Math.max(0, Math.floor(planet.systemOtherStations ?? 0));
      const cappedStations = Math.min(TRADE_STATION_MAX_SYNERGY_STATIONS, otherStations);
      const tags: string[] = [];
      let score = 0.15 + cappedStations * 0.14;
      if (otherStations > 0) {
        tags.push(`${otherStations} Station${otherStations === 1 ? '' : 's'}`);
      }
      if (planet.isGasGiant || planet.nearGasGiant) { tags.push('Gas Depot'); score += 0.14; }
      if (planet.hasRings) { tags.push('Ring Port'); score += 0.10; }
      if (h >= 0.45 || planet.isOceanWorld) { tags.push('Hab Hub'); score += 0.10; }
      if (iron >= 0.6) { tags.push('Ore Route'); score += 0.08; }
      return {
        resourcesPct: Math.round(clamp(score, 0, 1) * 100),
        resourceLabel: tags.length > 0 ? tags.slice(0, 2).join(' + ') : 'Standard Route',
      };
    }
    case 'large_colony':
    case 'small_colony': {
      const benign = !planet.isBarren && !planet.isMolten && !planet.isFrozen && !planet.isGasGiant;
      const score = iron * 0.45 + (planet.isOceanWorld ? 0.25 : 0.15) + (benign ? 0.30 : 0.0);
      const label = planet.isOceanWorld
        ? 'Oceanic'
        : planet.isBarren
          ? 'Barren'
          : `Iron ${ironPct}%`;
      return {
        resourcesPct: Math.round(clamp(score, 0, 1) * 100),
        resourceLabel: label,
      };
    }
  }
}

/**
 * Computes a composite `[0..100]` colony efficiency score from:
 *   - 50% role-normalized environmental productivity suitability (`prodMult`)
 *   - 25% upkeep-overhead efficiency (`1 / habPenalty`)
 *   - 25% net credit return margin (`(gross - upkeep) / gross`)
 */
export function computeColonyEfficiency(
  role: ColonyRole,
  prodMult: number,
  habPenalty: number,
  grossValue: number,
  upkeepValue: number
): {
  efficiencyPct: number;
  efficiencyRating: ColonyEfficiencyRating;
} {
  const [lo, hi] = ENV_PROD_BOUNDS[role];
  const envScore = clamp((prodMult - lo) / Math.max(0.01, hi - lo), 0, 1);
  const upkeepScore = clamp(1.0 / Math.max(1.0, habPenalty), 0, 1);
  const netRatio = grossValue > 0 ? clamp((grossValue - upkeepValue) / grossValue, -0.5, 1.0) : -0.5;
  const marginScore = clamp((netRatio + 0.5) / 1.5, 0, 1);
  const efficiencyPct = Math.round(
    clamp((envScore * 0.50 + upkeepScore * 0.25 + marginScore * 0.25) * 100, 0, 100)
  );
  let efficiencyRating: ColonyEfficiencyRating = 'Critical';
  if (efficiencyPct >= 80) efficiencyRating = 'Optimal';
  else if (efficiencyPct >= 60) efficiencyRating = 'High';
  else if (efficiencyPct >= 40) efficiencyRating = 'Moderate';
  else if (efficiencyPct >= 25) efficiencyRating = 'Low';
  return {
    efficiencyPct,
    efficiencyRating,
  };
}

export interface ComputeColonyEconomyParams {
  role: ColonyRole;
  /** Population in billions (0.01 = 10M, 0.1 = 100M, 1.0 = 1B, 10.0 = 10B). */
  populationBillions: number;
  cachedHabitability: number;
  /** Normalized tech level `[0.0 .. 1.0]`. */
  techLevel: number;
  prodMult: number;
  biology: SpeciesBiology;
  /** Optional causal planetary resource richness factor (derived at spawn). */
  resourceFactor?: { resourcesPct: number; resourceLabel: string };
}

/**
 * Computes per-colony production, linear-pop upkeep with habitability penalty,
 * net resource flows, and credit totals using semi-logarithmic population scaling.
 */
export function computeColonyEconomy(
  params: ComputeColonyEconomyParams
): ColonyEconomyBreakdown {
  const pop = Math.max(0, params.populationBillions);
  const h = clamp(params.cachedHabitability, 0, 1);
  const techLevel = clamp(params.techLevel, 0, 1);
  const isStation = isLowPopStationRole(params.role);
  const isNonBioFood = params.biology === 'synthetic' || params.biology === 'cybernetic';

  // Semi-logarithmic population scaling (diminishing returns across 10M -> 10B).
  const effectivePop = Math.log10(1.0 + pop * 10.0) * 10.0;
  const techMult = 1.0 + 1.5 * techLevel;
  const prodScale = effectivePop * techMult * params.prodMult;

  const baseShares = ROLE_LABOR_SHARES[params.role];
  const energyShare = baseShares.energy + (isNonBioFood ? baseShares.food : 0);
  const foodShare = isNonBioFood ? 0 : baseShares.food;

  const production: ResourceBundle = {
    energy: round2(energyShare * prodScale),
    minerals: round2(baseShares.minerals * prodScale),
    food: round2(foodShare * prodScale),
    alloys: round2(baseShares.alloys * prodScale),
    consumerGoods: round2(baseShares.consumerGoods * prodScale),
    research: round2(baseShares.research * prodScale),
  };

  // Steeper habitability upkeep penalty for low-pop specialized stations.
  const habPenalty = isStation
    ? 1.0 + (1.0 - h) * 1.6
    : 1.0 + (1.0 - h) * 0.6;

  // Upkeep scales with real linear population (+ small fixed facility load on stations
  // so harsh shielding/life-support overhead registers visibly at ~10M population).
  const stationBase = isStation ? 0.45 : 0.0;
  const popLinear = pop * 10.0;
  const upkeep: ResourceBundle = {
    energy: round2((popLinear * 0.36 + stationBase * 2.4) * habPenalty),
    minerals: round2(
      params.role === 'industrial_hub'
        ? popLinear * 0.85
        : params.role === 'large_colony'
          ? popLinear * 0.25
          : popLinear * 0.12 + stationBase * 0.2
    ),
    food: isNonBioFood ? 0 : round2(popLinear * 0.55),
    alloys: round2((popLinear * 0.14 + stationBase * 1.1) * habPenalty),
    consumerGoods: round2((popLinear * 0.32 + stationBase * 0.9) * habPenalty),
    research: 0,
  };

  const net: ResourceBundle = {
    energy: round2(production.energy - upkeep.energy),
    minerals: round2(production.minerals - upkeep.minerals),
    food: round2(production.food - upkeep.food),
    alloys: round2(production.alloys - upkeep.alloys),
    consumerGoods: round2(production.consumerGoods - upkeep.consumerGoods),
    research: round2(production.research - upkeep.research),
  };

  const grossValue = bundleValue(production);
  const upkeepValue = bundleValue(upkeep);
  const netValue = round2(grossValue - upkeepValue);
  const { efficiencyPct, efficiencyRating } = computeColonyEfficiency(
    params.role,
    params.prodMult,
    habPenalty,
    grossValue,
    upkeepValue
  );
  const [loProd, hiProd] = ENV_PROD_BOUNDS[params.role];
  const fallbackResPct = Math.round(clamp((params.prodMult - loProd) / Math.max(0.01, hiProd - loProd), 0, 1) * 100);
  const resFactor = params.resourceFactor ?? {
    resourcesPct: fallbackResPct,
    resourceLabel: `${params.prodMult.toFixed(1)}×`,
  };
  const efficiencyFactors: ColonyEfficiencyFactors = {
    habitabilityPct: Math.round(h * 100),
    resourcesPct: resFactor.resourcesPct,
    resourceLabel: resFactor.resourceLabel,
    populationPct: computePopulationScalePct(params.role, effectivePop),
    technologyPct: Math.round(techLevel * 100),
  };

  return {
    effectivePop,
    techMult,
    prodMult: params.prodMult,
    habPenalty,
    efficiencyPct,
    efficiencyRating,
    efficiencyFactors,
    production,
    upkeep,
    net,
    grossValue,
    upkeepValue,
    netValue,
  };
}

export interface SpawnColonyParams {
  id: string;
  role: ColonyRole;
  planet: HabitabilityPlanetEnv;
  speciesHomeworld: SpeciesHomeworldProfile;
  techLevel?: number;
  /** Optional explicit RNG draw in `[0, 1]`; defaults to deterministic PRNG seeded from `id`. */
  rngValue?: number;
  habitabilityOptions?: HabitabilityOptions;
}

/**
 * Single authoritative colony spawn site: evaluates `computeHabitability()` ONCE,
 * caches the score on the colony object, and derives population, productivity,
 * and economy solely from the cached value.
 */
export function spawnColony(params: SpawnColonyParams): SpawnedColony {
  const habitability = computeHabitability(
    params.planet,
    params.speciesHomeworld,
    params.habitabilityOptions
  );
  const rng01 =
    typeof params.rngValue === 'number'
      ? clamp(params.rngValue, 0, 1)
      : new PRNG(seedFromId(params.id)).next();

  const populationBillions = computeColonyPopulation(params.role, habitability, rng01);
  const population = Math.round(populationBillions * 1e9);
  const techLevel = clamp(params.techLevel ?? 0.35, 0, 1);
  const prodMult = computeProductivityMultiplier(
    params.role,
    params.planet,
    params.speciesHomeworld,
    habitability
  );
  const resourceFactor = computeColonyResourceFactor(
    params.role,
    params.planet,
    params.speciesHomeworld,
    habitability
  );
  const economy = computeColonyEconomy({
    role: params.role,
    populationBillions,
    cachedHabitability: habitability,
    techLevel,
    prodMult,
    biology: params.speciesHomeworld.biology,
    resourceFactor,
  });

  return {
    id: params.id,
    role: params.role,
    habitability,
    populationBillions,
    population,
    populationFormatted: formatEconomyPopulation(population),
    techLevel,
    biology: params.speciesHomeworld.biology,
    economy,
  };
}

const MAX_SPAWNED_CACHE = 512;
const spawnedColonyCache = new Map<string, SpawnedColony>();

/**
 * Returns a cached `SpawnedColony` so UI panels never re-invoke `computeHabitability()`.
 */
export function getOrSpawnColony(
  cacheKey: string,
  params: SpawnColonyParams
): SpawnedColony {
  const existing = spawnedColonyCache.get(cacheKey);
  if (existing) {
    return existing;
  }
  const spawned = spawnColony(params);
  if (spawnedColonyCache.size >= MAX_SPAWNED_CACHE) {
    const oldestKey = spawnedColonyCache.keys().next().value;
    if (oldestKey !== undefined) {
      spawnedColonyCache.delete(oldestKey);
    }
  }
  spawnedColonyCache.set(cacheKey, spawned);
  return spawned;
}

export function clearSpawnedColonyCache(): void {
  spawnedColonyCache.clear();
}

/**
 * Rolls up all spawned colonies in a star system into a `SystemEconomyTotal`.
 */
export function computeSystemEconomyTotal(
  colonies: ReadonlyArray<SpawnedColony>
): SystemEconomyTotal {
  const production = zeroBundle();
  const upkeep = zeroBundle();
  const net = zeroBundle();
  let totalPopulationBillions = 0;
  let totalGrossValue = 0;
  let totalUpkeepValue = 0;
  let totalNetValue = 0;

  for (const col of colonies) {
    totalPopulationBillions += col.populationBillions;
    totalGrossValue += col.economy.grossValue;
    totalUpkeepValue += col.economy.upkeepValue;
    totalNetValue += col.economy.netValue;
    for (const k of RESOURCE_KEYS) {
      production[k] += col.economy.production[k];
      upkeep[k] += col.economy.upkeep[k];
      net[k] += col.economy.net[k];
    }
  }

  for (const k of RESOURCE_KEYS) {
    production[k] = round2(production[k]);
    upkeep[k] = round2(upkeep[k]);
    net[k] = round2(net[k]);
  }
  totalGrossValue = round2(totalGrossValue);
  totalUpkeepValue = round2(totalUpkeepValue);
  totalNetValue = round2(totalNetValue);

  const threshold = totalGrossValue * 0.05;
  let balanceLabel: SystemBalanceLabel = 'Balanced';
  if (totalNetValue > threshold) {
    balanceLabel = 'Surplus';
  } else if (totalNetValue < -threshold) {
    balanceLabel = 'Deficit';
  }

  const totalPopulation = Math.round(totalPopulationBillions * 1e9);

  return {
    colonyCount: colonies.length,
    totalPopulationBillions,
    totalPopulation,
    totalPopulationFormatted: formatEconomyPopulation(totalPopulation),
    production,
    upkeep,
    net,
    totalGrossValue,
    totalUpkeepValue,
    totalNetValue,
    balanceLabel,
    colonies,
  };
}
