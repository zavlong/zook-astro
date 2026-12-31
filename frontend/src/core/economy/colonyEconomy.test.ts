import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { RealisticPlanetBody } from '../data/starSystemData';
import type { RealisticMoon } from '../../types/astrophysics';
import {
  TRADE_STATION_MAX_SYNERGY_STATIONS,
  clearSpawnedColonyCache,
  computeColonyEconomy,
  computeColonyPopulation,
  computeColonyResourceFactor,
  computeHabitability,
  computeProductivityMultiplier,
  computeSystemEconomyTotal,
  countOtherStationsInSystem,
  extractPlanetEnvFromBody,
  getOrSpawnColony,
  mapDesignationToColonyRole,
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

    // Steeper habitability upkeep penalty on low-pop stations vs standard colonies (1.6 vs 0.6).
    const harshColony = computeColonyEconomy({
      role: 'small_colony',
      populationBillions: 0.2,
      cachedHabitability: 0.0,
      techLevel: 0.4,
      prodMult: 1.0,
      biology: 'standard',
    });
    const harshStation = computeColonyEconomy({
      role: 'mining_station',
      populationBillions: 0.01,
      cachedHabitability: 0.0,
      techLevel: 0.4,
      prodMult: 10.8,
      biology: 'standard',
    });
    expect(harshColony.habPenalty).toBeCloseTo(1.6, 5);
    expect(harshStation.habPenalty).toBeCloseTo(2.6, 5);

    const benignStation = computeColonyEconomy({
      role: 'mining_station',
      populationBillions: 0.01,
      cachedHabitability: 1.0,
      techLevel: 0.4,
      prodMult: 12.0,
      biology: 'standard',
    });
    // Harsh mining station retains >= 88% of benign production while paying ~2.6x life-support upkeep.
    expect(harshStation.production.minerals / benignStation.production.minerals).toBeGreaterThanOrEqual(0.88);
    expect(harshStation.upkeep.energy / benignStation.upkeep.energy).toBeCloseTo(2.6, 1);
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
    expect(poorFrozenMine.economy.efficiencyPct).toBeLessThanOrEqual(35);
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

  it('gives planetary rings a productivity, resource factor & efficiency bonus to mining stations', () => {
    const richUnringed: HabitabilityPlanetEnv = { ...EARTH_ENV, ironContent: 1.0, hasRings: false };
    const richRinged: HabitabilityPlanetEnv = { ...EARTH_ENV, ironContent: 1.0, hasRings: true };
    const poorUnringed: HabitabilityPlanetEnv = { ...EARTH_ENV, ironContent: 0.0, hasRings: false };
    const poorRinged: HabitabilityPlanetEnv = { ...EARTH_ENV, ironContent: 0.0, hasRings: true };

    expect(computeProductivityMultiplier('mining_station', richRinged, EARTH_HOMEWORLD, 1.0)).toBeCloseTo(15.5, 4);
    expect(computeProductivityMultiplier('mining_station', richUnringed, EARTH_HOMEWORLD, 1.0)).toBeCloseTo(12.0, 4);
    expect(computeProductivityMultiplier('mining_station', poorRinged, EARTH_HOMEWORLD, 1.0)).toBeCloseTo(7.0, 4);
    expect(computeProductivityMultiplier('mining_station', poorUnringed, EARTH_HOMEWORLD, 1.0)).toBeCloseTo(3.5, 4);

    expect(computeColonyResourceFactor('mining_station', { ...EARTH_ENV, ironContent: 0.5, hasRings: true }, EARTH_HOMEWORLD, 1.0)).toEqual({
      resourcesPct: 80,
      resourceLabel: 'Iron 50% + Rings',
    });
    expect(computeColonyResourceFactor('mining_station', { ...EARTH_ENV, ironContent: 0.85, hasRings: true }, EARTH_HOMEWORLD, 1.0)).toEqual({
      resourcesPct: 100,
      resourceLabel: 'Iron 85% + Rings',
    });

    const unringedColony = spawnColony({
      id: 'mine-no-rings',
      role: 'mining_station',
      planet: { ...EARTH_ENV, ironContent: 0.5, hasRings: false },
      speciesHomeworld: EARTH_HOMEWORLD,
      techLevel: 0.5,
      rngValue: 0.5,
    });
    const ringedColony = spawnColony({
      id: 'mine-rings',
      role: 'mining_station',
      planet: { ...EARTH_ENV, ironContent: 0.5, hasRings: true },
      speciesHomeworld: EARTH_HOMEWORLD,
      techLevel: 0.5,
      rngValue: 0.5,
    });
    expect(ringedColony.economy.production.minerals).toBeGreaterThan(unringedColony.economy.production.minerals);
    expect(ringedColony.economy.efficiencyPct).toBeGreaterThan(unringedColony.economy.efficiencyPct);
    expect(ringedColony.economy.efficiencyFactors.resourceLabel).toBe('Iron 50% + Rings');

    // Ringed gas giants harvest rings as mining_station; un-ringed gas giants stay energy_station.
    expect(mapDesignationToColonyRole('Mining Outpost', { ...EARTH_ENV, isGasGiant: true, hasRings: true })).toBe('mining_station');
    expect(mapDesignationToColonyRole('Mining Outpost', { ...EARTH_ENV, isGasGiant: true, hasRings: false })).toBe('energy_station');

    // extractPlanetEnvFromBody exposes hasRings for ringed planets only (never moons).
    const ringedBody = {
      planetClass: 'Gas Giant',
      massEarth: 95,
      gasFrac: 0.8,
      rockFrac: 0.1,
      densityGcm3: 1.3,
      surfaceTempK: 134,
      pressureBar: 10,
      rings: 'Major Icy Rings (Saturn-Class)',
      ringSystem: { ringClass: 'Major Icy Rings (Saturn-Class)' },
    } as unknown as RealisticPlanetBody;
    const moonBody = {
      moonClass: 'Icy Moon',
      densityGcm3: 1.9,
      rockFrac: 0.4,
      surfaceTempK: 110,
      pressureBar: 0,
    } as unknown as RealisticMoon;

    expect(extractPlanetEnvFromBody(ringedBody).hasRings).toBe(true);
    expect(extractPlanetEnvFromBody(ringedBody, moonBody).hasRings).toBe(false);
    expect(extractPlanetEnvFromBody({ ...ringedBody, rings: null, ringSystem: null } as unknown as RealisticPlanetBody).hasRings).toBe(false);
  });

  it('supports Tourism Station and Trade Station roles, population floors, scenic/hub multipliers & resource factors', () => {
    expect(mapDesignationToColonyRole('Tourism Station')).toBe('tourism_station');
    expect(mapDesignationToColonyRole('Trade Station')).toBe('trade_station');

    expect(computeColonyPopulation('tourism_station', 0, 0)).toBeCloseTo(0.008, 5);
    expect(computeColonyPopulation('tourism_station', 1, 1)).toBeCloseTo(0.030, 5);
    expect(computeColonyPopulation('trade_station', 0, 0)).toBeCloseTo(0.010, 5);
    expect(computeColonyPopulation('trade_station', 1, 1)).toBeCloseTo(0.030, 5);

    const drabBarren: HabitabilityPlanetEnv = {
      ...EARTH_ENV,
      isBarren: true,
      totalPressureAtm: 0,
      hasRings: false,
      hasBiosphere: false,
      isOceanWorld: false,
      isGasGiant: false,
      ironContent: 0.2,
    };
    const scenicParadise: HabitabilityPlanetEnv = {
      ...EARTH_ENV,
      hasRings: true,
      hasBiosphere: true,
      isOceanWorld: true,
      nearGasGiant: true,
    };
    const barrenTour = spawnColony({
      id: 'tour-barren',
      role: 'tourism_station',
      planet: drabBarren,
      speciesHomeworld: EARTH_HOMEWORLD,
      techLevel: 0.5,
      rngValue: 0.5,
    });
    const paradiseTour = spawnColony({
      id: 'tour-paradise',
      role: 'tourism_station',
      planet: scenicParadise,
      speciesHomeworld: EARTH_HOMEWORLD,
      techLevel: 0.5,
      rngValue: 0.5,
    });
    expect(paradiseTour.economy.prodMult).toBeGreaterThan(barrenTour.economy.prodMult * 3);
    expect(paradiseTour.economy.efficiencyFactors.resourceLabel).toBe('Rings + Biosphere');
    expect(barrenTour.economy.efficiencyFactors.resourceLabel).toBe('Frontier');

    const tradeHubEnv: HabitabilityPlanetEnv = {
      ...EARTH_ENV,
      isGasGiant: true,
      hasRings: true,
      ironContent: 0.8,
    };
    const tradeStandard = spawnColony({
      id: 'trade-std',
      role: 'trade_station',
      planet: drabBarren,
      speciesHomeworld: EARTH_HOMEWORLD,
      techLevel: 0.5,
      rngValue: 0.5,
    });
    const tradeHub = spawnColony({
      id: 'trade-hub',
      role: 'trade_station',
      planet: tradeHubEnv,
      speciesHomeworld: EARTH_HOMEWORLD,
      techLevel: 0.5,
      rngValue: 0.5,
    });
    expect(tradeHub.economy.prodMult).toBeGreaterThan(tradeStandard.economy.prodMult * 1.8);
    expect(tradeHub.economy.efficiencyFactors.resourceLabel).toBe('Gas Depot + Ring Port');
    expect(tradeStandard.economy.efficiencyFactors.resourceLabel).toBe('Standard Route');
  });

  it('counts other orbital stations in the same system and boosts trade station efficiency up to the cap', () => {
    const empire = {
      claimedPlanetKeys: [
        'sysA_z0_p1',
        'sysA_z0_p2',
        'sysA_z0_p3',
        'sysA_z0_p4',
        'sysB_z0_p1',
      ],
      planetDesignations: {
        sysA_z0_p1: 'Trade Station' as const,
        sysA_z0_p2: 'Mining Outpost' as const,
        sysA_z0_p3: 'Research Station' as const,
        sysA_z0_p4: 'Capital' as const,
        sysB_z0_p1: 'Tourism Station' as const,
      },
    };
    // Counts Mining + Research in sysA, ignores self (Trade), Capital, and sysB station.
    expect(countOtherStationsInSystem(empire, 'sysA_z0_p1')).toBe(2);
    expect(countOtherStationsInSystem(empire, 'sysA_z0_p2')).toBe(2);
    expect(countOtherStationsInSystem(empire, 'sysB_z0_p1')).toBe(0);
    expect(countOtherStationsInSystem(null, 'sysA_z0_p1')).toBe(0);

    const makeTrade = (otherStations: number) =>
      spawnColony({
        id: `trade-syn-${otherStations}`,
        role: 'trade_station',
        planet: {
          ...EARTH_ENV,
          isBarren: true,
          totalPressureAtm: 0,
          hasRings: false,
          isOceanWorld: false,
          isGasGiant: false,
          ironContent: 0.2,
          systemOtherStations: otherStations,
        },
        speciesHomeworld: EARTH_HOMEWORLD,
        techLevel: 0.5,
        rngValue: 0.5,
      });

    const t0 = makeTrade(0);
    const t2 = makeTrade(2);
    const t5 = makeTrade(TRADE_STATION_MAX_SYNERGY_STATIONS);
    const t8 = makeTrade(TRADE_STATION_MAX_SYNERGY_STATIONS + 3);

    expect(t2.economy.prodMult).toBeGreaterThan(t0.economy.prodMult);
    expect(t5.economy.prodMult).toBeGreaterThan(t2.economy.prodMult);
    expect(t8.economy.prodMult).toBeCloseTo(t5.economy.prodMult, 5);

    expect(t2.economy.efficiencyPct).toBeGreaterThan(t0.economy.efficiencyPct);
    expect(t5.economy.efficiencyPct).toBeGreaterThan(t2.economy.efficiencyPct);
    expect(t8.economy.efficiencyPct).toBe(t5.economy.efficiencyPct);

    expect(t2.economy.efficiencyFactors.resourcesPct).toBeGreaterThan(
      t0.economy.efficiencyFactors.resourcesPct
    );
    expect(t2.economy.efficiencyFactors.resourceLabel).toBe('2 Stations');
    expect(t5.economy.efficiencyFactors.resourceLabel).toBe('5 Stations');
    expect(t2.economy.production.energy).toBeGreaterThan(t0.economy.production.energy);
    expect(t5.economy.production.consumerGoods).toBeGreaterThan(t2.economy.production.consumerGoods);
  });
});
