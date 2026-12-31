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
  STATION_DESIGNATIONS,
  TRADE_STATION_MAX_SYNERGY_STATIONS,
  TRADE_STATION_PER_OTHER_STATION_BONUS,
  clearSpawnedColonyCache,
  computeColonyEconomy,
  computeColonyEfficiency,
  computeColonyPopulation,
  computeColonyResourceFactor,
  computeProductivityMultiplier,
  computeSystemEconomyTotal,
  countOtherStationsInSystem,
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
