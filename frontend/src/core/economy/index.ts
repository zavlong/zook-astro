/**
 * Zook Astro — Core Colony Habitability, Population & System Economy Barrel
 */

export {
  computeHabitability,
  extractPlanetEnvFromBody,
  resolveSpeciesHomeworldFromPhenotypeId,
  resolveSpeciesHomeworldProfile,
} from './habitability';

export {
  RESOURCE_CREDIT_VALUES,
  clearSpawnedColonyCache,
  computeColonyEconomy,
  computeColonyEfficiency,
  computeColonyPopulation,
  computeColonyResourceFactor,
  computeProductivityMultiplier,
  computeSystemEconomyTotal,
  formatEconomyPopulation,
  getOrSpawnColony,
  isLowPopStationRole,
  mapDesignationToColonyRole,
  spawnColony,
  type ComputeColonyEconomyParams,
  type SpawnColonyParams,
} from './colonyEconomy';

export type {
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
  SpeciesSolvent,
  SystemBalanceLabel,
  SystemEconomyTotal,
} from './colonyEconomyTypes';
