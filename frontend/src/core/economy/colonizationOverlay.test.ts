import { describe, expect, it, vi } from 'vitest';
import {
  clearSpawnedColonyCache,
  computeProjectedTierPopulationBillions,
  createColonizationSuitabilityCache,
  evaluateBestFitSuitability,
  evaluatePlanetSuitability,
  getOrSpawnColony,
  type HabitabilityPlanetEnv,
  type SpeciesHomeworldProfile,
} from './index';

const EARTH_SPECIES: SpeciesHomeworldProfile = {
  tempK: 288,
  totalPressureAtm: 1.0,
  o2: 0.21,
  co2: 0.0004,
  so2: 0,
  nh3: 0,
  h2o: 0.015,
  biology: 'standard',
  solvent: 'water',
};

const NH3_SPECIES: SpeciesHomeworldProfile = {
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

const SYNTH_SPECIES: SpeciesHomeworldProfile = {
  ...EARTH_SPECIES,
  biology: 'synthetic',
};

const BASE_WORLD: HabitabilityPlanetEnv = {
  tempK: 288,
  totalPressureAtm: 1.0,
  o2: 0.21,
  co2: 0.0004,
  so2: 0,
  nh3: 0,
  h2o: 0.015,
  isGasGiant: false,
  isBarren: false,
  isMolten: false,
  isFrozen: false,
  ironContent: 0.45,
  isOceanWorld: false,
  nonAqueousLiquids: ['H2O'],
};

describe('Colonization Suitability & Efficiency Overlay Engine', () => {
  it('evaluates computeHabitability strictly ONCE per (planetId, speciesId) across all 27 focus×tier combos and Best Fit', () => {
    const cache = createColonizationSuitabilityCache();
    const onEvaluated = vi.fn();

    const first = evaluatePlanetSuitability(
      {
        planetId: 'sys-1_z0_p1',
        planet: BASE_WORLD,
        speciesId: 'humanoid',
        speciesHomeworld: EARTH_SPECIES,
        focus: 'mining',
        tier: 'station',
        habitabilityOptions: { onEvaluated },
      },
      cache
    );
    const second = evaluatePlanetSuitability(
      {
        planetId: 'sys-1_z0_p1',
        planet: BASE_WORLD,
        speciesId: 'humanoid',
        speciesHomeworld: EARTH_SPECIES,
        focus: 'mining',
        tier: 'station',
        habitabilityOptions: { onEvaluated },
      },
      cache
    );
    const best = evaluateBestFitSuitability(
      {
        planetId: 'sys-1_z0_p1',
        planet: BASE_WORLD,
        speciesId: 'humanoid',
        speciesHomeworld: EARTH_SPECIES,
        habitabilityOptions: { onEvaluated },
      },
      cache
    );

    expect(second).toBe(first);
    expect(onEvaluated).toHaveBeenCalledTimes(1);
    expect(best.disqualified).toBe(false);
    expect(best.score).toBeGreaterThanOrEqual(first.score);
  });

  it('lights up Mining for high-iron worlds and Energy for gas giants & molten worlds', () => {
    const highIron: HabitabilityPlanetEnv = { ...BASE_WORLD, ironContent: 0.95 };
    const lowIron: HabitabilityPlanetEnv = { ...BASE_WORLD, ironContent: 0.08 };

    const mineRich = evaluatePlanetSuitability({
      planetId: 'iron-rich', planet: highIron, speciesId: 'h', speciesHomeworld: EARTH_SPECIES, focus: 'mining', tier: 'station',
    });
    const minePoor = evaluatePlanetSuitability({
      planetId: 'iron-poor', planet: lowIron, speciesId: 'h', speciesHomeworld: EARTH_SPECIES, focus: 'mining', tier: 'station',
    });
    expect(mineRich.prodMult).toBeGreaterThan(minePoor.prodMult * 2);
    expect(mineRich.score).toBeGreaterThan(minePoor.score + 35);
    expect(mineRich.drivers.some((d) => d.includes('Iron'))).toBe(true);

    const gasGiant: HabitabilityPlanetEnv = { ...BASE_WORLD, isGasGiant: true, totalPressureAtm: 120, nonAqueousLiquids: [] };
    const molten: HabitabilityPlanetEnv = { ...BASE_WORLD, isMolten: true, tempK: 1100, nonAqueousLiquids: [] };
    const engGas = evaluatePlanetSuitability({
      planetId: 'gas', planet: gasGiant, speciesId: 'h', speciesHomeworld: EARTH_SPECIES, focus: 'energy', tier: 'station',
    });
    const engMolten = evaluatePlanetSuitability({
      planetId: 'molten', planet: molten, speciesId: 'h', speciesHomeworld: EARTH_SPECIES, focus: 'energy', tier: 'station',
    });
    const engPlain = evaluatePlanetSuitability({
      planetId: 'plain', planet: BASE_WORLD, speciesId: 'h', speciesHomeworld: EARTH_SPECIES, focus: 'energy', tier: 'station',
    });
    expect(engGas.prodMult).toBeGreaterThan(engPlain.prodMult * 1.8);
    expect(engGas.score).toBeGreaterThan(engPlain.score + 15);
    expect(engMolten.score).toBeGreaterThan(engPlain.score + 10);
    expect(engMolten.drivers).toContain('+Molten');
    expect(engGas.drivers).toContain('+Gas Giant');
  });

  it('lights up Research on non-aqueous liquids and flips NH3 <-> H2O for ammonia-native species', () => {
    const h2oOnly: HabitabilityPlanetEnv = { ...BASE_WORLD, tempK: 215, nonAqueousLiquids: ['H2O'] };
    const nh3World: HabitabilityPlanetEnv = { ...BASE_WORLD, tempK: 215, o2: 0, nh3: 0.08, h2o: 0, nonAqueousLiquids: ['NH3'] };

    const waterSciOnH2O = evaluatePlanetSuitability({
      planetId: 'h2o', planet: h2oOnly, speciesId: 'w', speciesHomeworld: EARTH_SPECIES, focus: 'research', tier: 'station',
    });
    const waterSciOnNH3 = evaluatePlanetSuitability({
      planetId: 'nh3', planet: nh3World, speciesId: 'w', speciesHomeworld: EARTH_SPECIES, focus: 'research', tier: 'station',
    });
    expect(waterSciOnNH3.prodMult).toBeGreaterThan(waterSciOnH2O.prodMult);

    const nh3SciOnH2O = evaluatePlanetSuitability({
      planetId: 'h2o', planet: h2oOnly, speciesId: 'a', speciesHomeworld: NH3_SPECIES, focus: 'research', tier: 'station',
    });
    const nh3SciOnNH3 = evaluatePlanetSuitability({
      planetId: 'nh3', planet: nh3World, speciesId: 'a', speciesHomeworld: NH3_SPECIES, focus: 'research', tier: 'station',
    });
    expect(nh3SciOnH2O.prodMult).toBeGreaterThan(nh3SciOnNH3.prodMult);
    expect(nh3SciOnH2O.drivers.some((d) => d.includes('H₂O'))).toBe(true);
  });

  it('enforces Prison habPenalty = 1.0 exemption ("No hab malus") even on extreme worlds', () => {
    const hellscape: HabitabilityPlanetEnv = {
      ...BASE_WORLD,
      isFrozen: true,
      tempK: 95,
      totalPressureAtm: 0.0,
      isBarren: true,
      nonAqueousLiquids: [],
    };
    const prison = evaluatePlanetSuitability({
      planetId: 'penal-1',
      planet: hellscape,
      speciesId: 'h',
      speciesHomeworld: EARTH_SPECIES,
      focus: 'prison',
      tier: 'colony',
    });
    expect(prison.disqualified).toBe(false);
    expect(prison.habitability).toBe(0);
    expect(prison.habPenalty).toBe(1.0);
    expect(prison.isNoHabMalus).toBe(true);
    expect(prison.drivers).toContain('No hab malus');
    expect(prison.score).toBeGreaterThan(40);
  });

  it('enforces Agri liquid H2O/NH3 prerequisite for biological species and swaps to Solar Array for synthetics', () => {
    const dryBarren: HabitabilityPlanetEnv = {
      ...BASE_WORLD,
      tempK: 365,
      totalPressureAtm: 0.05,
      isBarren: true,
      nonAqueousLiquids: [],
    };
    const bioAgri = evaluatePlanetSuitability({
      planetId: 'dry-1',
      planet: dryBarren,
      speciesId: 'h',
      speciesHomeworld: EARTH_SPECIES,
      focus: 'agri',
      tier: 'colony',
    });
    expect(bioAgri.disqualified).toBe(true);
    expect(bioAgri.score).toBe(0);
    expect(bioAgri.band).toBe('disqualified');
    expect(bioAgri.disqualifyReason).toBe('Requires liquid H₂O or NH₃');
    expect(bioAgri.canSpawn).toBe(false);

    // Methane-only world also fails biological Agri prerequisite.
    const methaneWorld: HabitabilityPlanetEnv = { ...BASE_WORLD, nonAqueousLiquids: ['CH4'] };
    const bioMethane = evaluatePlanetSuitability({
      planetId: 'ch4-1', planet: methaneWorld, speciesId: 'h', speciesHomeworld: EARTH_SPECIES, focus: 'agri', tier: 'colony',
    });
    expect(bioMethane.disqualified).toBe(true);
    expect(bioMethane.disqualifyReason).toBe('Requires liquid H₂O or NH₃');

    // Synthetic species bypasses Agri and evaluates Solar Array suitability instead.
    const synthSolar = evaluatePlanetSuitability({
      planetId: 'dry-1',
      planet: dryBarren,
      speciesId: 'synth',
      speciesHomeworld: SYNTH_SPECIES,
      focus: 'agri',
      tier: 'colony',
    });
    expect(synthSolar.disqualified).toBe(false);
    expect(synthSolar.isSolarArraySwap).toBe(true);
    expect(synthSolar.drivers).toContain('Solar Array');
    expect(synthSolar.habitabilityNote).toBe('Synthetic pressure-only');
    expect(synthSolar.canSpawn).toBe(true);
  });

  it('scales Trade with other system colonies and hands off cached habitability without recomputing on spawn', () => {
    const cache = createColonizationSuitabilityCache();
    const trade0 = evaluatePlanetSuitability(
      { planetId: 'trd', planet: BASE_WORLD, speciesId: 'h', speciesHomeworld: EARTH_SPECIES, focus: 'trade', tier: 'hub', otherColonyCount: 0 },
      cache
    );
    const trade4 = evaluatePlanetSuitability(
      { planetId: 'trd', planet: BASE_WORLD, speciesId: 'h', speciesHomeworld: EARTH_SPECIES, focus: 'trade', tier: 'hub', otherColonyCount: 4 },
      cache
    );
    expect(trade4.prodMult).toBeGreaterThan(trade0.prodMult);
    expect(trade4.drivers).toContain('+4 System Colonies');

    clearSpawnedColonyCache();
    const onEvaluated = vi.fn();
    const spawned = getOrSpawnColony('overlay-spawn:p1', {
      id: 'overlay-spawn:p1',
      role: trade4.mappedRole,
      planet: BASE_WORLD,
      speciesHomeworld: EARTH_SPECIES,
      habitabilityOverride: trade4.habitability,
      habitabilityOptions: { onEvaluated },
    });
    expect(onEvaluated).toHaveBeenCalledTimes(0);
    expect(spawned.habitability).toBe(trade4.habitability);
  });

  it('scales projected population with habitability and imposes strictly higher habPenalty on larger tiers', () => {
    for (const tier of ['station', 'colony', 'hub'] as const) {
      const p0 = computeProjectedTierPopulationBillions(tier, 0.0);
      const p5 = computeProjectedTierPopulationBillions(tier, 0.5);
      const p1 = computeProjectedTierPopulationBillions(tier, 1.0);
      expect(p0).toBeLessThan(p5);
      expect(p5).toBeLessThan(p1);
    }

    const harshWorld: HabitabilityPlanetEnv = {
      ...BASE_WORLD,
      isBarren: true,
      totalPressureAtm: 0.0,
      nonAqueousLiquids: [],
    };
    const stInd = evaluatePlanetSuitability({
      planetId: 'sz-1', planet: harshWorld, speciesId: 'h', speciesHomeworld: EARTH_SPECIES, focus: 'industrial', tier: 'station',
    });
    const colInd = evaluatePlanetSuitability({
      planetId: 'sz-1', planet: harshWorld, speciesId: 'h', speciesHomeworld: EARTH_SPECIES, focus: 'industrial', tier: 'colony',
    });
    const hubInd = evaluatePlanetSuitability({
      planetId: 'sz-1', planet: harshWorld, speciesId: 'h', speciesHomeworld: EARTH_SPECIES, focus: 'industrial', tier: 'hub',
    });
    expect(stInd.habPenalty).toBeLessThan(colInd.habPenalty);
    expect(colInd.habPenalty).toBeLessThan(hubInd.habPenalty);

    const stMil = evaluatePlanetSuitability({
      planetId: 'sz-1', planet: harshWorld, speciesId: 'h', speciesHomeworld: EARTH_SPECIES, focus: 'military', tier: 'station',
    });
    const hubMil = evaluatePlanetSuitability({
      planetId: 'sz-1', planet: harshWorld, speciesId: 'h', speciesHomeworld: EARTH_SPECIES, focus: 'military', tier: 'hub',
    });
    expect(stMil.habPenalty).toBeLessThan(hubMil.habPenalty);

    // Prison stays strictly exempt across every settlement tier.
    for (const tier of ['station', 'colony', 'hub'] as const) {
      const pen = evaluatePlanetSuitability({
        planetId: 'sz-1', planet: harshWorld, speciesId: 'h', speciesHomeworld: EARTH_SPECIES, focus: 'prison', tier,
      });
      expect(pen.habPenalty).toBe(1.0);
    }
  });
});
