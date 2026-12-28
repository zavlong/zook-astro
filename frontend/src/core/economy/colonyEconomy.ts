/**
 * Zook Astro — Colony Population, Environmental Productivity, Semi-Log Economy
 *              & System Economy Rollup
 *
 * Habitability is evaluated strictly ONCE inside `spawnColony()` and cached on
 * the returned `SpawnedColony` object. All downstream calculations (population,
 * productivity, upkeep penalties, resource flows, and system rollups) consume
 * only the cached `habitability` value.
 */

import type { ColonyDesignation } from '../data/empireData';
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
  SystemResourceDeficitItem,
  SystemResourceDeficitSummary,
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

/** Max system-wide colony efficiency penalty per upkeep resource at 100% shortfall. */
export const RESOURCE_DEFICIT_MAX_PENALTY: Readonly<Record<ResourceKey, number>> = {
  energy: 0.22,
  food: 0.20,
  alloys: 0.16,
  minerals: 0.14,
  consumerGoods: 0.14,
  research: 0.0,
};

export const MAX_SYSTEM_DEFICIT_PENALTY = 0.60;

const RESOURCE_SHORT_LABELS: Readonly<Record<ResourceKey, string>> = {
  energy: 'Energy',
  minerals: 'Minerals',
  food: 'Food',
  alloys: 'Alloys',
  consumerGoods: 'Goods',
  research: 'Research',
};

export function formatResourceDeficitNames(resources: readonly ResourceKey[]): string {
  return resources.map((r) => RESOURCE_SHORT_LABELS[r] ?? r).join(', ');
}

function ratingFromEfficiencyPct(efficiencyPct: number): ColonyEfficiencyRating {
  if (efficiencyPct >= 80) return 'Optimal';
  if (efficiencyPct >= 60) return 'High';
  if (efficiencyPct >= 40) return 'Moderate';
  if (efficiencyPct >= 25) return 'Low';
  return 'Critical';
}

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
  if (!Number.isFinite(popCount) || popCount <= 0) return '0';
  if (popCount >= 1e9) {
    if (popCount >= 1e10) return `${(popCount / 1e9).toFixed(1)}B`;
    return `${(popCount / 1e9).toFixed(2)}B`;
  }
  if (popCount >= 1e6) return `${(popCount / 1e6).toFixed(popCount >= 1e8 ? 0 : 1)}M`;
  if (popCount >= 1e3) return `${(popCount / 1e3).toFixed(popCount >= 1e5 ? 0 : 1)}K`;
  return `${Math.round(popCount)}`;
}

export function isLowPopStationRole(role: ColonyRole): boolean {
  return LOW_POP_STATIONS.has(role);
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
      if (env && (env.isGasGiant || env.isMolten)) {
        return 'energy_station';
      }
      return 'mining_station';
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
      return (3.5 + 8.5 * iron) * stationHabFactor;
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
  mining_station: [3.15, 12.0],
  energy_station: [3.60, 13.5],
  research_station: [3.60, 14.5],
};

const ROLE_PEAK_EFFECTIVE_POP: Record<ColonyRole, number> = {
  large_colony: 19.0,
  agri_world: 14.9,
  industrial_hub: 13.2,
  small_colony: 7.8,
  mining_station: 0.72,
  research_station: 0.72,
  energy_station: 0.72,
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
  return {
    efficiencyPct,
    efficiencyRating: ratingFromEfficiencyPct(efficiencyPct),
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
  /** Optional explicit habitability upkeep penalty override (e.g. `1.0` for Prison focus). */
  habPenaltyOverride?: number;
  /** Optional causal planetary resource richness factor (derived at spawn). */
  resourceFactor?: { resourcesPct: number; resourceLabel: string };
}

/**
 * Computes habitability upkeep penalty multiplier scaled by colony size.
 * Larger populations pay a strictly higher penalty on harsh worlds (`h < 1.0`),
 * while `h = 1.0` stays `1.00×` regardless of colony size.
 */
export function computeHabitabilityPenalty(
  populationBillions: number,
  cachedHabitability: number
): number {
  const pop = Math.max(0, populationBillions);
  const h = clamp(cachedHabitability, 0, 1);
  const popSizeFactor = Math.log10(1.0 + pop * 100.0);
  const penaltySlope = 0.45 + 0.70 * popSizeFactor;
  return 1.0 + (1.0 - h) * penaltySlope;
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

  // Size-scaled habitability upkeep penalty: larger colonies pay strictly higher penalties when h < 1.0.
  const defaultHabPenalty = computeHabitabilityPenalty(pop, h);
  const habPenalty =
    typeof params.habPenaltyOverride === 'number' && Number.isFinite(params.habPenaltyOverride)
      ? Math.max(1.0, params.habPenaltyOverride)
      : defaultHabPenalty;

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
  /** Optional pre-computed habitability `[0.0 .. 1.0]` to skip re-running `computeHabitability()`. */
  habitabilityOverride?: number;
  /** Optional authoritative colony headcount override (e.g. from `ColonyStatusReport.population.total`). */
  populationOverride?: number;
  /** Optional explicit RNG draw in `[0, 1]`; defaults to deterministic PRNG seeded from `id`. */
  rngValue?: number;
  habitabilityOptions?: HabitabilityOptions;
}

function resolvePopulationOverride(populationOverride?: number): number | undefined {
  if (
    typeof populationOverride === 'number' &&
    Number.isFinite(populationOverride) &&
    populationOverride > 0
  ) {
    return Math.round(populationOverride);
  }
  return undefined;
}

function buildSpawnedColonyFromHabitability(
  params: SpawnColonyParams,
  habitability: number,
  fallbackPopulationBillions?: number
): SpawnedColony {
  const overridePop = resolvePopulationOverride(params.populationOverride);
  let populationBillions: number;
  let population: number;
  if (overridePop !== undefined) {
    population = overridePop;
    populationBillions = population / 1e9;
  } else if (fallbackPopulationBillions !== undefined) {
    populationBillions = fallbackPopulationBillions;
    population = Math.round(populationBillions * 1e9);
  } else {
    const rng01 =
      typeof params.rngValue === 'number'
        ? clamp(params.rngValue, 0, 1)
        : new PRNG(seedFromId(params.id)).next();
    populationBillions = computeColonyPopulation(params.role, habitability, rng01);
    population = Math.round(populationBillions * 1e9);
  }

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

/**
 * Single authoritative colony spawn site: evaluates `computeHabitability()` ONCE,
 * caches the score on the colony object, and derives population, productivity,
 * and economy solely from the cached value.
 */
export function spawnColony(params: SpawnColonyParams): SpawnedColony {
  const habitability =
    typeof params.habitabilityOverride === 'number' && Number.isFinite(params.habitabilityOverride)
      ? clamp(params.habitabilityOverride, 0, 1)
      : computeHabitability(
          params.planet,
          params.speciesHomeworld,
          params.habitabilityOptions
        );
  return buildSpawnedColonyFromHabitability(params, habitability);
}

const MAX_SPAWNED_CACHE = 512;
const spawnedColonyCache = new Map<string, SpawnedColony>();

/**
 * Returns a cached `SpawnedColony` so UI panels never re-invoke `computeHabitability()`.
 * If an authoritative `populationOverride` or updated `techLevel` arrives later for the
 * same `cacheKey`, rebuilds the economy from the cached `habitability` score.
 */
export function getOrSpawnColony(
  cacheKey: string,
  params: SpawnColonyParams
): SpawnedColony {
  const existing = spawnedColonyCache.get(cacheKey);
  if (existing) {
    const nextTechLevel = clamp(params.techLevel ?? 0.35, 0, 1);
    const overridePop = resolvePopulationOverride(params.populationOverride);
    if (
      (overridePop === undefined || existing.population === overridePop) &&
      Math.abs(existing.techLevel - nextTechLevel) < 1e-6
    ) {
      return existing;
    }
    const updated = buildSpawnedColonyFromHabitability(
      params,
      existing.habitability,
      existing.populationBillions
    );
    spawnedColonyCache.set(cacheKey, updated);
    return updated;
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
 * Computes the system-wide colony efficiency penalty induced by net shortfalls
 * across upkeep resources (`energy`, `food`, `alloys`, `minerals`, `consumerGoods`).
 */
export function computeSystemResourceDeficit(
  upkeep: ResourceBundle,
  net: ResourceBundle
): SystemResourceDeficitSummary {
  const items: SystemResourceDeficitItem[] = [];
  const deficitResources: ResourceKey[] = [];
  let totalPenalty = 0;

  for (const k of RESOURCE_KEYS) {
    const maxPen = RESOURCE_DEFICIT_MAX_PENALTY[k];
    if (maxPen <= 0) continue;
    if (net[k] < -1e-6 && upkeep[k] > 1e-6) {
      const deficitAmt = round2(-net[k]);
      const shortfallRatio = clamp(-net[k] / upkeep[k], 0, 1);
      const rawPen = shortfallRatio * maxPen;
      totalPenalty += rawPen;
      deficitResources.push(k);
      items.push({
        resource: k,
        deficit: deficitAmt,
        upkeep: round2(upkeep[k]),
        shortfallPct: Math.round(shortfallRatio * 100),
        penaltyPct: Math.round(rawPen * 100),
      });
    }
  }

  if (deficitResources.length === 0) {
    return {
      hasDeficit: false,
      deficitResources: [],
      items: [],
      penaltyPct: 0,
      efficiencyMultiplier: 1.0,
    };
  }

  const cappedPenalty = clamp(totalPenalty, 0, MAX_SYSTEM_DEFICIT_PENALTY);
  return {
    hasDeficit: true,
    deficitResources,
    items,
    penaltyPct: Math.round(cappedPenalty * 100),
    efficiencyMultiplier: Math.max(1.0 - MAX_SYSTEM_DEFICIT_PENALTY, 1.0 - cappedPenalty),
  };
}

/**
 * Applies a system-wide resource deficit penalty (single-pass, non-recursive)
 * to a colony's production, net balance, efficiency score, and rating.
 */
export function applySystemDeficitToColony(
  colony: SpawnedColony,
  deficit: SystemResourceDeficitSummary
): SpawnedColony {
  if (!deficit.hasDeficit || deficit.penaltyPct <= 0) {
    return colony;
  }
  const mult = clamp(deficit.efficiencyMultiplier, 1.0 - MAX_SYSTEM_DEFICIT_PENALTY, 1.0);
  const baseEco = colony.economy;
  const production: ResourceBundle = {
    energy: round2(baseEco.production.energy * mult),
    minerals: round2(baseEco.production.minerals * mult),
    food: round2(baseEco.production.food * mult),
    alloys: round2(baseEco.production.alloys * mult),
    consumerGoods: round2(baseEco.production.consumerGoods * mult),
    research: round2(baseEco.production.research * mult),
  };
  const net: ResourceBundle = {
    energy: round2(production.energy - baseEco.upkeep.energy),
    minerals: round2(production.minerals - baseEco.upkeep.minerals),
    food: round2(production.food - baseEco.upkeep.food),
    alloys: round2(production.alloys - baseEco.upkeep.alloys),
    consumerGoods: round2(production.consumerGoods - baseEco.upkeep.consumerGoods),
    research: round2(production.research - baseEco.upkeep.research),
  };
  const grossValue = bundleValue(production);
  const netValue = round2(grossValue - baseEco.upkeepValue);
  const baseEfficiencyPct = baseEco.baseEfficiencyPct ?? baseEco.efficiencyPct;
  const adjustedEffPct = Math.round(clamp(baseEfficiencyPct * mult, 0, 100));

  return {
    ...colony,
    economy: {
      ...baseEco,
      efficiencyPct: adjustedEffPct,
      baseEfficiencyPct,
      systemDeficitPenaltyPct: deficit.penaltyPct,
      systemDeficitResources: deficit.deficitResources,
      efficiencyRating: ratingFromEfficiencyPct(adjustedEffPct),
      production,
      net,
      grossValue,
      netValue,
    },
  };
}

/**
 * Rolls up all spawned colonies in a star system into a `SystemEconomyTotal`.
 * If the system runs a net deficit in any upkeep resource, applies the resulting
 * system-wide efficiency penalty across EVERY colony in the system (single-pass).
 */
export function computeSystemEconomyTotal(
  colonies: ReadonlyArray<SpawnedColony>
): SystemEconomyTotal {
  const rawProduction = zeroBundle();
  const rawUpkeep = zeroBundle();
  const rawNet = zeroBundle();
  for (const col of colonies) {
    for (const k of RESOURCE_KEYS) {
      rawProduction[k] += col.economy.production[k];
      rawUpkeep[k] += col.economy.upkeep[k];
      rawNet[k] += col.economy.net[k];
    }
  }
  for (const k of RESOURCE_KEYS) {
    rawProduction[k] = round2(rawProduction[k]);
    rawUpkeep[k] = round2(rawUpkeep[k]);
    rawNet[k] = round2(rawNet[k]);
  }

  const deficit = computeSystemResourceDeficit(rawUpkeep, rawNet);
  const adjustedColonies = deficit.hasDeficit
    ? colonies.map((col) => applySystemDeficitToColony(col, deficit))
    : colonies;

  const production = zeroBundle();
  const upkeep = zeroBundle();
  const net = zeroBundle();
  let totalPopulationBillions = 0;
  let totalGrossValue = 0;
  let totalUpkeepValue = 0;
  let totalNetValue = 0;

  for (const col of adjustedColonies) {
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
    colonyCount: adjustedColonies.length,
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
    deficit,
    colonies: adjustedColonies,
  };
}
