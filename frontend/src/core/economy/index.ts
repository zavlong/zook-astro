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
  MAX_SYSTEM_DEFICIT_PENALTY,
  RESOURCE_CREDIT_VALUES,
  RESOURCE_DEFICIT_MAX_PENALTY,
  applySystemDeficitToColony,
  clearSpawnedColonyCache,
  computeColonyEconomy,
  computeColonyEfficiency,
  computeColonyPopulation,
  computeColonyResourceFactor,
  computeHabitabilityPenalty,
  computeProductivityMultiplier,
  computeSystemEconomyTotal,
  computeSystemResourceDeficit,
  formatEconomyPopulation,
  formatResourceDeficitNames,
  getOrSpawnColony,
  isLowPopStationRole,
  mapDesignationToColonyRole,
  spawnColony,
  type ComputeColonyEconomyParams,
  type SpawnColonyParams,
} from './colonyEconomy';

export {
  ECONOMY_FOCUS_OPTIONS,
  SETTLEMENT_TIER_OPTIONS,
  SUITABILITY_BAND_COLORS,
  classifySuitabilityBand,
  computeProjectedTierPopulationBillions,
  createColonizationSuitabilityCache,
  describeHabitabilityNote,
  evaluateBestFitSuitability,
  evaluatePlanetSuitability,
  hasBiologicalAgriLiquid,
  isNonBioSpecies,
  mapFocusTierToColonyRole,
  mapFocusTierToDesignation,
  type ColonizationSuitabilityCache,
  type EconomyFocus,
  type EconomyFocusMeta,
  type PlanetSuitabilityResult,
  type SettlementTier,
  type SettlementTierMeta,
  type SuitabilityBand,
  type SuitabilityEvalInput,
} from './colonizationOverlay';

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
  SystemResourceDeficitItem,
  SystemResourceDeficitSummary,
} from './colonyEconomyTypes';
