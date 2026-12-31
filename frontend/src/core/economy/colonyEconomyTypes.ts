/**
 * Zook Astro — Colony Habitability, Population & System Economy Types
 *
 * Pure data contracts for species-relative habitability (computed strictly once
 * on colony spawn and cached), role-floored populations, semi-logarithmic colony
 * economies, and star-system rollups.
 */

export type SpeciesBiology =
  | 'standard'
  | 'plantoid'
  | 'fungoid'
  | 'synthetic'
  | 'cybernetic';

export type SpeciesSolvent = 'water' | 'ammonia';

export type NonAqueousLiquid = 'CH4' | 'SO2' | 'NH3' | 'H2O';

export type ColonyRole =
  | 'large_colony'
  | 'small_colony'
  | 'agri_world'
  | 'industrial_hub'
  | 'mining_station'
  | 'research_station'
  | 'energy_station'
  | 'tourism_station'
  | 'trade_station';

export type ResourceKey =
  | 'energy'
  | 'minerals'
  | 'food'
  | 'alloys'
  | 'consumerGoods'
  | 'research';

export interface ResourceBundle {
  energy: number;
  minerals: number;
  food: number;
  alloys: number;
  consumerGoods: number;
  research: number;
}

export interface HabitabilityPlanetEnv {
  tempK: number;
  totalPressureAtm: number;
  o2: number;
  co2: number;
  so2: number;
  nh3: number;
  h2o: number;
  isGasGiant: boolean;
  isBarren: boolean;
  isMolten: boolean;
  isFrozen: boolean;
  /** Normalized planetary iron / heavy-metal fraction [0.0 .. 1.0]. */
  ironContent: number;
  isOceanWorld: boolean;
  /** True when the colony orbits near or around a gas giant (moons / orbital hubs). */
  nearGasGiant?: boolean;
  /** True when the planet has a planetary ring system (boosts mining stations). */
  hasRings?: boolean;
  /** True when the planet hosts an active biosphere (boosts tourism stations). */
  hasBiosphere?: boolean;
  /** Number of other orbital stations in the same star system (boosts trade stations). */
  systemOtherStations?: number;
  nonAqueousLiquids: NonAqueousLiquid[];
}

export interface SpeciesHomeworldProfile {
  tempK: number;
  totalPressureAtm: number;
  o2: number;
  co2: number;
  so2: number;
  nh3: number;
  h2o: number;
  biology: SpeciesBiology;
  solvent: SpeciesSolvent;
}

export interface HabitabilityOptions {
  /** Optional counter hook used strictly in unit tests to verify spawn-only invocation. */
  onEvaluated?: () => void;
}

export type ColonyEfficiencyRating =
  | 'Optimal'
  | 'High'
  | 'Moderate'
  | 'Low'
  | 'Critical';

export interface ColonyEfficiencyFactors {
  /** Species-relative habitability `[0 .. 100]` (drives productivity & upkeep penalty). */
  habitabilityPct: number;
  /** Planetary resource / site richness score for the colony's role `[0 .. 100]`. */
  resourcesPct: number;
  /** Short human-readable label for the planetary resource driver (e.g. "Iron 88%", "Ocean +0.5×", "2 exotics"). */
  resourceLabel: string;
  /** Workforce scale score from semi-log `effectivePop` relative to role capacity `[0 .. 100]`. */
  populationPct: number;
  /** Technology advancement score `[0 .. 100]` (drives `techMult` 1.0×..2.5×). */
  technologyPct: number;
}

export interface ColonyEconomyBreakdown {
  effectivePop: number;
  techMult: number;
  prodMult: number;
  habPenalty: number;
  /** Composite colony efficiency score `[0 .. 100]` derived from env, upkeep, and net margin. */
  efficiencyPct: number;
  efficiencyRating: ColonyEfficiencyRating;
  efficiencyFactors: ColonyEfficiencyFactors;
  production: ResourceBundle;
  upkeep: ResourceBundle;
  net: ResourceBundle;
  grossValue: number;
  upkeepValue: number;
  netValue: number;
}

export interface SpawnedColony {
  readonly id: string;
  readonly role: ColonyRole;
  /** Cached species-relative habitability [0.0 .. 1.0], computed ONCE at spawn. */
  readonly habitability: number;
  /** Population in billions (e.g. 0.01 = 10M, 0.1 = 100M, 1.0 = 1B). */
  readonly populationBillions: number;
  readonly population: number;
  readonly populationFormatted: string;
  readonly techLevel: number;
  readonly biology: SpeciesBiology;
  readonly economy: ColonyEconomyBreakdown;
}

export type SystemBalanceLabel = 'Surplus' | 'Balanced' | 'Deficit';

export interface SystemEconomyTotal {
  colonyCount: number;
  totalPopulationBillions: number;
  totalPopulation: number;
  totalPopulationFormatted: string;
  production: ResourceBundle;
  upkeep: ResourceBundle;
  net: ResourceBundle;
  totalGrossValue: number;
  totalUpkeepValue: number;
  totalNetValue: number;
  balanceLabel: SystemBalanceLabel;
  colonies: readonly SpawnedColony[];
}
