import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  clearSpawnedColonyCache,
  computeColonyEconomy,
  computeColonyPopulation,
  computeHabitability,
  computeProductivityMultiplier,
  computeSystemEconomyTotal,
  computeSystemResourceDeficit,
  formatEconomyPopulation,
  formatResourceDeficitNames,
  getOrSpawnColony,
  spawnColony,
  type HabitabilityPlanetEnv,
  type SpeciesHomeworldProfile,
} from './index';

const EARTH_HOMEWORLD: SpeciesHomeworldProfile = {
  tempK: 288,
  totalPressureAtm: 1.0,
  o2: 0.21,
  co2: 0.0004,
  so2: 0.0,
  nh3: 0.0,
  h2o: 0.015,
  biology: 'standard',
  solvent: 'water',
};

const EARTH_ENV: HabitabilityPlanetEnv = {
  tempK: 288,
  totalPressureAtm: 1.0,
  o2: 0.21,
  co2: 0.0004,
  so2: 0.0,
  nh3: 0.0,
  h2o: 0.015,
  isGasGiant: false,
  isBarren: false,
  isMolten: false,
  isFrozen: false,
  ironContent: 0.5,
  isOceanWorld: false,
  nonAqueousLiquids: ['H2O'],
};

describe('Species-relative habitability (spawn-time only)', () => {
  beforeEach(() => {
    clearSpawnedColonyCache();
  });

  it('matches all required anchor cases (100% / ~50% / 30% / 0%)', () => {
    // 1. Exact homeworld = 1.00
    expect(computeHabitability(EARTH_ENV, EARTH_HOMEWORLD)).toBeCloseTo(1.0, 5);

    // 2. Temperate hypoxic N2/CO2 world (~50% anchor)
    const hypoxicWorld: HabitabilityPlanetEnv = {
      ...EARTH_ENV,
      o2: 0.10,
      co2: 0.0004,
    };
    const hypScore = computeHabitability(hypoxicWorld, EARTH_HOMEWORLD);
    expect(hypScore).toBeGreaterThan(0.45);
    expect(hypScore).toBeLessThan(0.55);

    // Pure anoxic N2/CO2 world stays above dome floor (0.30) and well below 1.0
    const anoxicWorld: HabitabilityPlanetEnv = {
      ...EARTH_ENV,
      o2: 0.0,
      co2: 0.05,
    };
    expect(computeHabitability(anoxicWorld, EARTH_HOMEWORLD)).toBeGreaterThanOrEqual(0.30);
    expect(computeHabitability(anoxicWorld, EARTH_HOMEWORLD)).toBeLessThan(0.45);

    // 3. Temperate thick SO2, thick NH3, gas giant, and barren = 0.30 floor
    const thickSO2: HabitabilityPlanetEnv = { ...EARTH_ENV, so2: 0.5 };
    const thickNH3: HabitabilityPlanetEnv = { ...EARTH_ENV, nh3: 0.8 };
    const gasGiant: HabitabilityPlanetEnv = { ...EARTH_ENV, isGasGiant: true, totalPressureAtm: 100 };
    const barren: HabitabilityPlanetEnv = { ...EARTH_ENV, isBarren: true, totalPressureAtm: 0 };
    expect(computeHabitability(thickSO2, EARTH_HOMEWORLD)).toBeCloseTo(0.30, 3);
    expect(computeHabitability(thickNH3, EARTH_HOMEWORLD)).toBeCloseTo(0.30, 3);
    expect(computeHabitability(gasGiant, EARTH_HOMEWORLD)).toBeCloseTo(0.30, 5);
    expect(computeHabitability(barren, EARTH_HOMEWORLD)).toBeCloseTo(0.30, 5);

    // 4. Molten and frozen extremes = 0.00
    expect(computeHabitability({ ...EARTH_ENV, isMolten: true, tempK: 1100 }, EARTH_HOMEWORLD)).toBe(0);
    expect(computeHabitability({ ...EARTH_ENV, isFrozen: true, tempK: 90 }, EARTH_HOMEWORLD)).toBe(0);
    expect(computeHabitability({ ...EARTH_ENV, tempK: 288 + 120 }, EARTH_HOMEWORLD)).toBe(0);
  });

  it('applies asymmetric reactive gas penalties, solvent swap, synthetic override, and vacuum==2x pressure penalty', () => {
    const plantoid: SpeciesHomeworldProfile = { ...EARTH_HOMEWORLD, biology: 'plantoid' };
    const fungoid: SpeciesHomeworldProfile = { ...EARTH_HOMEWORLD, biology: 'fungoid' };
    const highCO2: HabitabilityPlanetEnv = { ...EARTH_ENV, co2: 0.12 };
    // Plantoids tolerate elevated CO2 much better than standard heterotrophs; fungoids are in between.
    expect(computeHabitability(highCO2, plantoid)).toBeGreaterThan(
      computeHabitability(highCO2, fungoid)
    );
    expect(computeHabitability(highCO2, fungoid)).toBeGreaterThan(
      computeHabitability(highCO2, EARTH_HOMEWORLD)
    );

    // Ammonia-native solvent swap: NH3 is benign, H2O is toxic.
    const nh3Species: SpeciesHomeworldProfile = {
      tempK: 215,
      totalPressureAtm: 1.0,
      o2: 0,
      co2: 0.002,
      so2: 0,
      nh3: 0.08,
      h2o: 0,
      biology: 'standard',
      solvent: 'ammonia',
    };
    const nh3World: HabitabilityPlanetEnv = {
      ...EARTH_ENV,
      tempK: 215,
      o2: 0,
      co2: 0.002,
      nh3: 0.08,
      h2o: 0,
    };
    const wetWorldForNH3: HabitabilityPlanetEnv = { ...nh3World, h2o: 0.5 };
    expect(computeHabitability(nh3World, nh3Species)).toBeCloseTo(1.0, 5);
    expect(computeHabitability(wetWorldForNH3, nh3Species)).toBeCloseTo(0.30, 3);

    // Synthetic override ignores toxic gases and keeps atmoScore >= 0.75
    const synthSpecies: SpeciesHomeworldProfile = { ...EARTH_HOMEWORLD, biology: 'synthetic' };
    const hellscape: HabitabilityPlanetEnv = {
      ...EARTH_ENV,
      totalPressureAtm: 20,
      so2: 10,
      nh3: 5,
      o2: 0,
    };
    expect(computeHabitability(hellscape, synthSpecies)).toBeCloseTo(0.75, 5);

    // Vacuum penalty (pRatio -> 0) equals raw pressure penalty of pRatio = 2.0
    const nearVac: HabitabilityPlanetEnv = { ...EARTH_ENV, totalPressureAtm: 0.002 };
    const doubleP: HabitabilityPlanetEnv = { ...EARTH_ENV, totalPressureAtm: 2.0 };
    expect(computeHabitability(nearVac, EARTH_HOMEWORLD)).toBeCloseTo(
      computeHabitability(doubleP, EARTH_HOMEWORLD),
      3
    );
  });

  it('evaluates habitability strictly ONCE on colony spawn and reads from cache thereafter', () => {
    const onEvaluated = vi.fn();
    const first = getOrSpawnColony('sys-1:p1', {
      id: 'sys-1:p1',
      role: 'large_colony',
      planet: EARTH_ENV,
      speciesHomeworld: EARTH_HOMEWORLD,
      habitabilityOptions: { onEvaluated },
    });
    const second = getOrSpawnColony('sys-1:p1', {
      id: 'sys-1:p1',
      role: 'large_colony',
      planet: EARTH_ENV,
      speciesHomeworld: EARTH_HOMEWORLD,
      habitabilityOptions: { onEvaluated },
    });
    expect(onEvaluated).toHaveBeenCalledTimes(1);
    expect(second).toBe(first);
    expect(first.habitability).toBeCloseTo(1.0, 5);

    const total = computeSystemEconomyTotal([first]);
    expect(total.colonyCount).toBe(1);
    expect(onEvaluated).toHaveBeenCalledTimes(1);
  });
});

describe('Colony population, productivity, semi-log economy & system rollup', () => {
  it('enforces population role floors across all 7 roles', () => {
    expect(computeColonyPopulation('large_colony', 0, 0)).toBeCloseTo(2.0, 5);
    expect(computeColonyPopulation('agri_world', 0, 0)).toBeCloseTo(1.0, 5);
    expect(computeColonyPopulation('industrial_hub', 0, 0)).toBeCloseTo(0.5, 5);
    expect(computeColonyPopulation('small_colony', 0, 0)).toBeCloseTo(0.1, 5);
    expect(computeColonyPopulation('mining_station', 0.5, 0.5)).toBeCloseTo(0.012, 5);
    expect(computeColonyPopulation('research_station', 0, 0)).toBeCloseTo(0.006, 5);
    expect(computeColonyPopulation('energy_station', 1, 1)).toBeCloseTo(0.018, 5);
  });

  it('scales environmental productivity multipliers strongly for stations while decoupling from habitability', () => {
    const richIron: HabitabilityPlanetEnv = { ...EARTH_ENV, ironContent: 1.0 };
    const poorIron: HabitabilityPlanetEnv = { ...EARTH_ENV, ironContent: 0.0 };
    expect(computeProductivityMultiplier('mining_station', richIron, EARTH_HOMEWORLD, 1.0)).toBeCloseTo(12.0, 4);
    expect(computeProductivityMultiplier('mining_station', richIron, EARTH_HOMEWORLD, 0.0)).toBeCloseTo(10.8, 4);
    expect(computeProductivityMultiplier('mining_station', poorIron, EARTH_HOMEWORLD, 1.0)).toBeCloseTo(3.5, 4);

    const gasMolten: HabitabilityPlanetEnv = { ...EARTH_ENV, isGasGiant: true, isMolten: true };
    expect(computeProductivityMultiplier('energy_station', gasMolten, EARTH_HOMEWORLD, 1.0)).toBeCloseTo(13.5, 4);

    const exoticWorld: HabitabilityPlanetEnv = {
      ...EARTH_ENV,
      nonAqueousLiquids: ['CH4', 'SO2', 'NH3', 'H2O'],
    };
    // Water-native counts CH4, SO2, NH3 (3 liquids -> 4.0 + 10.5 = 14.5x)
    expect(computeProductivityMultiplier('research_station', exoticWorld, EARTH_HOMEWORLD, 1.0)).toBeCloseTo(14.5, 4);
    // Ammonia-native counts CH4, SO2, H2O (3 liquids -> 14.5x)
    const nh3Species: SpeciesHomeworldProfile = { ...EARTH_HOMEWORLD, solvent: 'ammonia' };
    const onlyH2O: HabitabilityPlanetEnv = { ...EARTH_ENV, nonAqueousLiquids: ['H2O'] };
    expect(computeProductivityMultiplier('research_station', onlyH2O, EARTH_HOMEWORLD, 1.0)).toBeCloseTo(4.0, 4);
    expect(computeProductivityMultiplier('research_station', onlyH2O, nh3Species, 1.0)).toBeCloseTo(7.5, 4);

    const oceanWorld: HabitabilityPlanetEnv = { ...EARTH_ENV, isOceanWorld: true };
    expect(computeProductivityMultiplier('agri_world', oceanWorld, EARTH_HOMEWORLD, 1.0)).toBeCloseTo(2.1, 4);
    const gasMoon: HabitabilityPlanetEnv = { ...EARTH_ENV, nearGasGiant: true };
    expect(computeProductivityMultiplier('industrial_hub', gasMoon, EARTH_HOMEWORLD, 1.0)).toBeCloseTo(2.0, 4);
    expect(computeProductivityMultiplier('large_colony', EARTH_ENV, EARTH_HOMEWORLD, 1.0)).toBeCloseTo(1.5, 4);
  });

  it('uses semi-log population scaling, synthetic food diversion, and steeper upkeep penalty on harsh stations', () => {
    const lowPop = computeColonyEconomy({
      role: 'large_colony',
      populationBillions: 0.1,
      cachedHabitability: 1.0,
      techLevel: 0.5,
      prodMult: 1.0,
      biology: 'standard',
    });
    const highPop = computeColonyEconomy({
      role: 'large_colony',
      populationBillions: 10.0,
      cachedHabitability: 1.0,
      techLevel: 0.5,
      prodMult: 1.0,
      biology: 'standard',
    });
    // 100x more real population produces much less than 100x more output (semi-log curve).
    expect(highPop.effectivePop / lowPop.effectivePop).toBeGreaterThan(5);
    expect(highPop.effectivePop / lowPop.effectivePop).toBeLessThan(10);

    // Synthetic/cybernetic diverts food share to energy and zeroes food prod/upkeep.
    const synthEco = computeColonyEconomy({
      role: 'agri_world',
      populationBillions: 1.5,
      cachedHabitability: 1.0,
      techLevel: 0.5,
      prodMult: 1.0,
      biology: 'synthetic',
    });
    const bioEco = computeColonyEconomy({
      role: 'agri_world',
      populationBillions: 1.5,
      cachedHabitability: 1.0,
      techLevel: 0.5,
      prodMult: 1.0,
      biology: 'standard',
    });
    expect(synthEco.production.food).toBe(0);
    expect(synthEco.upkeep.food).toBe(0);
    expect(synthEco.production.energy).toBeGreaterThan(bioEco.production.energy);

    // Larger colonies incur strictly higher habitability upkeep penalties when h < 1.0;
    // at h = 1.0, every colony size stays at 1.00x.
    const harshStation = computeColonyEconomy({
      role: 'mining_station',
      populationBillions: 0.01,
      cachedHabitability: 0.0,
      techLevel: 0.4,
      prodMult: 10.8,
      biology: 'standard',
    });
    const harshColony = computeColonyEconomy({
      role: 'small_colony',
      populationBillions: 0.2,
      cachedHabitability: 0.0,
      techLevel: 0.4,
      prodMult: 1.0,
      biology: 'standard',
    });
    const harshLarge = computeColonyEconomy({
      role: 'large_colony',
      populationBillions: 4.5,
      cachedHabitability: 0.0,
      techLevel: 0.4,
      prodMult: 1.0,
      biology: 'standard',
    });
    expect(harshStation.habPenalty).toBeLessThan(harshColony.habPenalty);
    expect(harshColony.habPenalty).toBeLessThan(harshLarge.habPenalty);

    const benignStation = computeColonyEconomy({
      role: 'mining_station',
      populationBillions: 0.01,
      cachedHabitability: 1.0,
      techLevel: 0.4,
      prodMult: 12.0,
      biology: 'standard',
    });
    const benignLarge = computeColonyEconomy({
      role: 'large_colony',
      populationBillions: 4.5,
      cachedHabitability: 1.0,
      techLevel: 0.4,
      prodMult: 1.0,
      biology: 'standard',
    });
    expect(benignStation.habPenalty).toBeCloseTo(1.0, 5);
    expect(benignLarge.habPenalty).toBeCloseTo(1.0, 5);
    // Harsh mining station retains >= 88% of benign production while paying elevated life-support upkeep.
    expect(harshStation.production.minerals / benignStation.production.minerals).toBeGreaterThanOrEqual(0.88);
    expect(harshStation.upkeep.energy / benignStation.upkeep.energy).toBeCloseTo(harshStation.habPenalty, 1);
  });

  it('rolls up SystemEconomyTotal accurately with Surplus / Balanced / Deficit labels', () => {
    const cap = spawnColony({
      id: 'c1',
      role: 'large_colony',
      planet: EARTH_ENV,
      speciesHomeworld: EARTH_HOMEWORLD,
      techLevel: 0.6,
      rngValue: 0.5,
    });
    const mine = spawnColony({
      id: 'c2',
      role: 'mining_station',
      planet: { ...EARTH_ENV, isBarren: true, totalPressureAtm: 0, ironContent: 0.9 },
      speciesHomeworld: EARTH_HOMEWORLD,
      techLevel: 0.6,
      rngValue: 0.5,
    });
    const total = computeSystemEconomyTotal([cap, mine]);
    expect(total.colonyCount).toBe(2);
    expect(total.totalPopulationBillions).toBeCloseTo(
      cap.populationBillions + mine.populationBillions,
      6
    );
    expect(total.production.minerals).toBeCloseTo(
      cap.economy.production.minerals + mine.economy.production.minerals,
      1
    );
    expect(total.totalGrossValue).toBeCloseTo(
      cap.economy.grossValue + mine.economy.grossValue,
      1
    );
    expect(total.totalNetValue).toBeCloseTo(
      total.totalGrossValue - total.totalUpkeepValue,
      1
    );
    expect(['Surplus', 'Balanced', 'Deficit']).toContain(total.balanceLabel);
  });

  it('computes colony efficiency ratings reflecting env suitability, upkeep, and tech level', () => {
    const homeworldCap = spawnColony({
      id: 'eff-home',
      role: 'large_colony',
      planet: EARTH_ENV,
      speciesHomeworld: EARTH_HOMEWORLD,
      techLevel: 0.6,
      rngValue: 0.5,
    });
    expect(homeworldCap.economy.efficiencyPct).toBeGreaterThanOrEqual(85);
    expect(homeworldCap.economy.efficiencyRating).toBe('Optimal');
    expect(homeworldCap.economy.efficiencyFactors.habitabilityPct).toBe(100);
    expect(homeworldCap.economy.efficiencyFactors.resourcesPct).toBeGreaterThanOrEqual(60);
    expect(homeworldCap.economy.efficiencyFactors.populationPct).toBeGreaterThanOrEqual(80);
    expect(homeworldCap.economy.efficiencyFactors.technologyPct).toBe(60);

    const harshLarge = spawnColony({
      id: 'eff-harsh-large',
      role: 'large_colony',
      planet: { ...EARTH_ENV, isBarren: true, totalPressureAtm: 0, tempK: 140, isFrozen: true },
      speciesHomeworld: EARTH_HOMEWORLD,
      techLevel: 0.35,
      rngValue: 0.5,
    });
    expect(harshLarge.economy.efficiencyPct).toBeLessThanOrEqual(30);
    expect(['Low', 'Critical']).toContain(harshLarge.economy.efficiencyRating);
    expect(harshLarge.economy.efficiencyFactors.habitabilityPct).toBe(0);
    expect(harshLarge.economy.efficiencyFactors.resourceLabel).toBe('Barren');

    const richMine = spawnColony({
      id: 'eff-rich-mine',
      role: 'mining_station',
      planet: { ...EARTH_ENV, ironContent: 0.95 },
      speciesHomeworld: EARTH_HOMEWORLD,
      techLevel: 0.5,
      rngValue: 0.5,
    });
    const harshRichMine = spawnColony({
      id: 'eff-harsh-rich-mine',
      role: 'mining_station',
      planet: { ...EARTH_ENV, ironContent: 0.95, isBarren: true, totalPressureAtm: 0, tempK: 120, isFrozen: true },
      speciesHomeworld: EARTH_HOMEWORLD,
      techLevel: 0.5,
      rngValue: 0.5,
    });
    const poorFrozenMine = spawnColony({
      id: 'eff-poor-mine',
      role: 'mining_station',
      planet: { ...EARTH_ENV, ironContent: 0.05, isFrozen: true, tempK: 100 },
      speciesHomeworld: EARTH_HOMEWORLD,
      techLevel: 0.5,
      rngValue: 0.5,
    });
    expect(richMine.economy.efficiencyPct).toBeGreaterThanOrEqual(65);
    expect(poorFrozenMine.economy.efficiencyPct).toBeLessThanOrEqual(40);
    expect(richMine.economy.efficiencyPct).toBeGreaterThan(poorFrozenMine.economy.efficiencyPct + 35);
    expect(harshRichMine.economy.efficiencyFactors.habitabilityPct).toBe(0);
    expect(harshRichMine.economy.efficiencyFactors.resourcesPct).toBe(95);
    expect(harshRichMine.economy.efficiencyFactors.resourceLabel).toBe('Iron 95%');
    expect(poorFrozenMine.economy.efficiencyFactors.resourcesPct).toBe(5);

    const lowTech = spawnColony({
      id: 'eff-low-tech',
      role: 'industrial_hub',
      planet: EARTH_ENV,
      speciesHomeworld: EARTH_HOMEWORLD,
      techLevel: 0.0,
      rngValue: 0.5,
    });
    const highTech = spawnColony({
      id: 'eff-high-tech',
      role: 'industrial_hub',
      planet: EARTH_ENV,
      speciesHomeworld: EARTH_HOMEWORLD,
      techLevel: 1.0,
      rngValue: 0.5,
    });
    expect(highTech.economy.efficiencyPct).toBeGreaterThanOrEqual(lowTech.economy.efficiencyPct);
    expect(lowTech.economy.efficiencyFactors.technologyPct).toBe(0);
    expect(highTech.economy.efficiencyFactors.technologyPct).toBe(100);
  });

  it('honors populationOverride in spawnColony and rolls up identically in computeSystemEconomyTotal', () => {
    const colA = spawnColony({
      id: 'ovr-a',
      role: 'large_colony',
      planet: EARTH_ENV,
      speciesHomeworld: EARTH_HOMEWORLD,
      techLevel: 0.5,
      populationOverride: 12_345_678_901,
    });
    const colB = spawnColony({
      id: 'ovr-b',
      role: 'mining_station',
      planet: { ...EARTH_ENV, isBarren: true, totalPressureAtm: 0, ironContent: 0.8 },
      speciesHomeworld: EARTH_HOMEWORLD,
      techLevel: 0.5,
      populationOverride: 450_000_000,
    });

    expect(colA.population).toBe(12_345_678_901);
    expect(colA.populationBillions).toBeCloseTo(12.345678901, 9);
    expect(colA.populationFormatted).toBe('12.3B');
    expect(colB.population).toBe(450_000_000);
    expect(colB.populationFormatted).toBe('450M');

    const total = computeSystemEconomyTotal([colA, colB]);
    expect(total.totalPopulation).toBe(12_345_678_901 + 450_000_000);
    expect(total.totalPopulationFormatted).toBe('12.8B');
  });

  it('updates cached colony when populationOverride or techLevel arrives without re-evaluating habitability', () => {
    clearSpawnedColonyCache();
    const onEvaluated = vi.fn();

    const initial = getOrSpawnColony('cache-sync:p1', {
      id: 'cache-sync:p1',
      role: 'large_colony',
      planet: EARTH_ENV,
      speciesHomeworld: EARTH_HOMEWORLD,
      techLevel: 0.35,
      habitabilityOptions: { onEvaluated },
    });
    expect(onEvaluated).toHaveBeenCalledTimes(1);

    // Unchanged call returns the exact same reference.
    const sameRef = getOrSpawnColony('cache-sync:p1', {
      id: 'cache-sync:p1',
      role: 'large_colony',
      planet: EARTH_ENV,
      speciesHomeworld: EARTH_HOMEWORLD,
      techLevel: 0.35,
      habitabilityOptions: { onEvaluated },
    });
    expect(sameRef).toBe(initial);
    expect(onEvaluated).toHaveBeenCalledTimes(1);

    // Report arrives later with authoritative population and tech level.
    const updated = getOrSpawnColony('cache-sync:p1', {
      id: 'cache-sync:p1',
      role: 'large_colony',
      planet: EARTH_ENV,
      speciesHomeworld: EARTH_HOMEWORLD,
      techLevel: 0.72,
      populationOverride: 9_850_000_000,
      habitabilityOptions: { onEvaluated },
    });
    expect(onEvaluated).toHaveBeenCalledTimes(1);
    expect(updated).not.toBe(initial);
    expect(updated.habitability).toBe(initial.habitability);
    expect(updated.population).toBe(9_850_000_000);
    expect(updated.populationFormatted).toBe('9.85B');
    expect(updated.techLevel).toBeCloseTo(0.72, 6);

    // Repeat call with same authoritative override returns the updated reference.
    const updatedSameRef = getOrSpawnColony('cache-sync:p1', {
      id: 'cache-sync:p1',
      role: 'large_colony',
      planet: EARTH_ENV,
      speciesHomeworld: EARTH_HOMEWORLD,
      techLevel: 0.72,
      populationOverride: 9_850_000_000,
      habitabilityOptions: { onEvaluated },
    });
    expect(updatedSameRef).toBe(updated);
    expect(onEvaluated).toHaveBeenCalledTimes(1);
  });

  it('formats populations matching Go FormatColonyPop rules across all magnitudes', () => {
    expect(formatEconomyPopulation(0)).toBe('0');
    expect(formatEconomyPopulation(-50)).toBe('0');
    expect(formatEconomyPopulation(842.4)).toBe('842');
    expect(formatEconomyPopulation(12_450)).toBe('12.4K');
    expect(formatEconomyPopulation(100_000)).toBe('100K');
    expect(formatEconomyPopulation(999_400)).toBe('999K');
    expect(formatEconomyPopulation(12_600_000)).toBe('12.6M');
    expect(formatEconomyPopulation(482_000_000)).toBe('482M');
    expect(formatEconomyPopulation(2_410_000_000)).toBe('2.41B');
    expect(formatEconomyPopulation(9_990_000_000)).toBe('9.99B');
    expect(formatEconomyPopulation(10_000_000_000)).toBe('10.0B');
    expect(formatEconomyPopulation(18_460_000_000)).toBe('18.5B');
  });

  it('applies zero system deficit penalty when system net resources are all non-negative', () => {
    const cap = spawnColony({
      id: 'def-ok-cap',
      role: 'large_colony',
      planet: EARTH_ENV,
      speciesHomeworld: EARTH_HOMEWORLD,
      techLevel: 0.7,
      rngValue: 0.3,
    });
    const mine = spawnColony({
      id: 'def-ok-mine',
      role: 'mining_station',
      planet: { ...EARTH_ENV, isBarren: true, totalPressureAtm: 0, ironContent: 0.95 },
      speciesHomeworld: EARTH_HOMEWORLD,
      techLevel: 0.7,
      rngValue: 0.3,
    });
    const agri = spawnColony({
      id: 'def-ok-agri',
      role: 'agri_world',
      planet: { ...EARTH_ENV, isOceanWorld: true },
      speciesHomeworld: EARTH_HOMEWORLD,
      techLevel: 0.7,
      rngValue: 0.3,
    });

    const total = computeSystemEconomyTotal([cap, mine, agri]);
    expect(total.deficit.hasDeficit).toBe(false);
    expect(total.deficit.penaltyPct).toBe(0);
    expect(total.deficit.efficiencyMultiplier).toBe(1.0);
    expect(total.colonies[0]).toBe(cap);
    expect(total.colonies[1]).toBe(mine);
    expect(total.colonies[2]).toBe(agri);
  });

  it('decreases efficiency and production across EVERY colony when the system has resource deficits and caps penalty at 60%', () => {
    const indHub = spawnColony({
      id: 'def-ind',
      role: 'industrial_hub',
      planet: { ...EARTH_ENV, isBarren: true, totalPressureAtm: 0, tempK: 165 },
      speciesHomeworld: EARTH_HOMEWORLD,
      techLevel: 0.1,
      populationOverride: 3_000_000_000,
    });
    const healthyMine = spawnColony({
      id: 'def-mine',
      role: 'mining_station',
      planet: { ...EARTH_ENV, ironContent: 0.9 },
      speciesHomeworld: EARTH_HOMEWORLD,
      techLevel: 0.6,
      populationOverride: 10_000_000,
    });

    const total = computeSystemEconomyTotal([indHub, healthyMine]);
    expect(total.deficit.hasDeficit).toBe(true);
    expect(total.deficit.penaltyPct).toBeGreaterThan(0);
    expect(total.deficit.deficitResources.length).toBeGreaterThan(0);
    expect(formatResourceDeficitNames(total.deficit.deficitResources).length).toBeGreaterThan(0);

    // Both the deficit-causing hub AND the healthy mining station suffer the system-wide efficiency drop.
    const adjHub = total.colonies[0];
    const adjMine = total.colonies[1];
    expect(adjHub.economy.efficiencyPct).toBeLessThan(indHub.economy.efficiencyPct);
    expect(adjMine.economy.efficiencyPct).toBeLessThan(healthyMine.economy.efficiencyPct);
    expect(adjMine.economy.baseEfficiencyPct).toBe(healthyMine.economy.efficiencyPct);
    expect(adjMine.economy.systemDeficitPenaltyPct).toBe(total.deficit.penaltyPct);
    expect(adjMine.economy.production.minerals).toBeLessThan(healthyMine.economy.production.minerals);

    // Extreme multi-resource shortfall is cleanly capped at 60% penalty (0.40x multiplier).
    const extreme = computeSystemResourceDeficit(
      { energy: 100, minerals: 100, food: 100, alloys: 100, consumerGoods: 100, research: 0 },
      { energy: -100, minerals: -100, food: -100, alloys: -100, consumerGoods: -100, research: 0 }
    );
    expect(extreme.penaltyPct).toBe(60);
    expect(extreme.efficiencyMultiplier).toBeCloseTo(0.40, 5);
  });

  it('restores efficiency across all colonies when adding a surplus-producing colony resolves the deficit', () => {
    const indHub = spawnColony({
      id: 'res-ind',
      role: 'industrial_hub',
      planet: { ...EARTH_ENV, isBarren: true, totalPressureAtm: 0, tempK: 170 },
      speciesHomeworld: EARTH_HOMEWORLD,
      techLevel: 0.15,
      populationOverride: 2_500_000_000,
    });
    const mine = spawnColony({
      id: 'res-mine',
      role: 'mining_station',
      planet: { ...EARTH_ENV, ironContent: 0.85 },
      speciesHomeworld: EARTH_HOMEWORLD,
      techLevel: 0.5,
      populationOverride: 10_000_000,
    });
    const before = computeSystemEconomyTotal([indHub, mine]);
    expect(before.deficit.hasDeficit).toBe(true);

    const agriSupport = spawnColony({
      id: 'res-agri',
      role: 'agri_world',
      planet: { ...EARTH_ENV, isOceanWorld: true },
      speciesHomeworld: EARTH_HOMEWORLD,
      techLevel: 0.9,
      populationOverride: 1_500_000_000,
    });
    const energySupport = spawnColony({
      id: 'res-eng',
      role: 'energy_station',
      planet: { ...EARTH_ENV, isGasGiant: true, isMolten: true },
      speciesHomeworld: EARTH_HOMEWORLD,
      techLevel: 0.9,
      populationOverride: 10_000_000,
    });
    const after = computeSystemEconomyTotal([indHub, mine, agriSupport, energySupport]);
    expect(after.deficit.penaltyPct).toBeLessThan(before.deficit.penaltyPct);
    expect(after.colonies[1].economy.efficiencyPct).toBeGreaterThan(
      before.colonies[1].economy.efficiencyPct
    );
  });
});
