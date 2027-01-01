import { describe, expect, it } from 'vitest';
import { createInitialGameState } from './initialState';
import {
  createFieldContext,
  ICE_FREEZE_MARGIN_K,
  integrateTileSurfaceStats,
  resolveSolventFreezingK,
  sampleContinuousPlanetField,
  samplePointHabitability,
  type ContinuousFieldSample,
} from './planetFieldSampler';
import { computePlanetMacroRollup, computeTileOverview } from './tileOverview';

describe('planetFieldSampler (region-first domains, integrated averages & capacity/efficiency split)', () => {
  it('classifies polar caps and high-altitude alpine plateaus strictly as icecap (isIce)', () => {
    const state = createInitialGameState({ seed: 2000, tickMode: 'wego' });
    const earth = state.bodies.find((b) => b.name === 'Earth')!;
    const mars = state.bodies.find((b) => b.name === 'Mars')!;

    expect(resolveSolventFreezingK(earth)).toBeCloseTo(273.15, 2);
    expect(resolveSolventFreezingK(mars)).toBeCloseTo(216.0, 2);

    const ctx = createFieldContext(earth, 2000);
    // South pole is frozen icecap
    const southPole = sampleContinuousPlanetField([0, -1, 0], ctx);
    expect(southPole.isIce).toBe(true);
    expect(southPole.isWater).toBe(false);
    expect(southPole.domain).toBe('ice');
    expect(southPole.tempK).toBeLessThan(ctx.freezingK - ICE_FREEZE_MARGIN_K);

    // Every single tile across Earth and Mars carries normalized 3D localDir & mutually exclusive domain
    for (const body of [earth, mars]) {
      for (const cell of body.voronoiCells) {
        const d = cell.localDir ?? cell.dir;
        const len = Math.hypot(d[0], d[1], d[2]);
        expect(len).toBeCloseTo(1.0, 4);
        expect(!(cell.isIce && cell.isOcean)).toBe(true);
        if (cell.domain === 'ice') {
          expect(cell.isIce).toBe(true);
          expect(cell.isOcean).toBe(false);
        } else if (cell.domain === 'water') {
          expect(cell.isOcean).toBe(true);
          expect(cell.isIce).toBe(false);
        } else {
          expect(cell.isOcean).toBe(false);
          expect(cell.isIce).toBe(false);
        }
      }
    }
  });

  it('computes habitability as avg(habitability(sample)), strictly distinct from habitability(avg(env))', () => {
    const state = createInitialGameState({ seed: 2000, tickMode: 'wego' });
    const earth = state.bodies.find((b) => b.name === 'Earth')!;

    // Half warm temperate lowland (288 K), half freezing alpine peak (230 K)
    // avg(env) = 259 K (looks moderately okay!), while avg(hab(sample)) reflects severe alpine penalty
    const warm: ContinuousFieldSample = {
      dir: [0, 0, 1],
      latDeg: 10,
      lonDeg: 0,
      elevation: 0.6,
      slope: 0.04,
      flatness: 0.9,
      tempK: 288,
      pressureAtm: 1.0,
      moisture: 0.7,
      solarFlux: 0.9,
      isIce: false,
      isWater: false,
      domain: 'land',
    };
    const alpine: ContinuousFieldSample = {
      ...warm,
      elevation: 0.95,
      slope: 0.4,
      flatness: 0.15,
      tempK: 230,
      pressureAtm: 0.45,
      moisture: 0.3,
      isIce: true,
      domain: 'ice',
    };

    const integrated = integrateTileSurfaceStats([warm, alpine], earth, 'land');
    const habOfAvg = samplePointHabitability(
      {
        tempK: (warm.tempK + alpine.tempK) / 2,
        pressureAtm: (warm.pressureAtm + alpine.pressureAtm) / 2,
        moisture: (warm.moisture + alpine.moisture) / 2,
        isIce: false,
        isWater: false,
      },
      earth
    );

    expect(Math.abs(integrated.habitability - habOfAvg)).toBeGreaterThan(0.05);
    expect(integrated.habitability).toBeLessThan(habOfAvg);
  });

  it('splits buildableLand (capacity) from habitability (efficiency) and computes macro roll-up', () => {
    const state = createInitialGameState({ seed: 2000, tickMode: 'wego' });
    const earth = state.bodies.find((b) => b.name === 'Earth')!;
    const baseCell = earth.voronoiCells.find((c) => c.name === 'New York')!;

    // Capacity check: changing buildableLand alters maxDistricts & popCap without changing lifeSupport
    const flatTile = { ...baseCell, buildableLand: 0.92, maxDistricts: 4, habitability: 0.8 };
    const ruggedTile = { ...baseCell, buildableLand: 0.18, maxDistricts: 2, habitability: 0.8 };
    const ovFlat = computeTileOverview(flatTile, earth, null, state);
    const ovRugged = computeTileOverview(ruggedTile, earth, null, state);
    expect(ovFlat.maxDistricts).toBeGreaterThan(ovRugged.maxDistricts);
    expect(ovFlat.popCap).toBeGreaterThan(ovRugged.popCap);
    expect(ovFlat.upkeep.lifeSupport).toBeCloseTo(ovRugged.upkeep.lifeSupport, 2);
    expect(ovFlat.outputMultiplier).toBeCloseTo(ovRugged.outputMultiplier, 2);

    // Efficiency check: higher habitability raises outputMultiplier & growth and lowers lifeSupport
    const lushTile = { ...baseCell, buildableLand: 0.6, maxDistricts: 3, habitability: 0.9 };
    const harshTile = { ...baseCell, buildableLand: 0.6, maxDistricts: 3, habitability: 0.25, pressureAtm: 0.15 };
    const ovLush = computeTileOverview(lushTile, earth, null, state);
    const ovHarsh = computeTileOverview(harshTile, earth, null, state);
    expect(ovLush.outputMultiplier).toBeGreaterThan(ovHarsh.outputMultiplier);
    expect(ovLush.popGrowthRatePct).toBeGreaterThan(ovHarsh.popGrowthRatePct);
    expect(ovLush.upkeep.lifeSupport).toBeLessThan(ovHarsh.upkeep.lifeSupport);
    expect(ovLush.settlementStyle).toBe('open_air');
    expect(ovHarsh.settlementStyle).toBe('domed');

    // Macro roll-up sums domains to 100% (±rounding)
    const rollup = computePlanetMacroRollup(earth, state);
    expect(rollup.tileCount).toBe(earth.voronoiCells.length);
    const domSum = rollup.domainFractions.land + rollup.domainFractions.ice + rollup.domainFractions.water;
    expect(domSum).toBeGreaterThanOrEqual(99);
    expect(domSum).toBeLessThanOrEqual(101);
    expect(rollup.weightedHabitabilityPct).toBeGreaterThan(0);
  });

  it('keeps Earth islands highly habitable (Open-Air) and Earth coastal/lowland pressure near 1 atm', () => {
    const state = createInitialGameState({ seed: 2000, tickMode: 'wego' });
    const earth = state.bodies.find((b) => b.name === 'Earth')!;

    for (const islandName of ['Tokyo', 'London', 'Manila', 'Jakarta']) {
      const cell = earth.voronoiCells.find((c) => c.name === islandName)!;
      expect(cell, islandName).toBeDefined();
      expect(cell.habitability ?? 0, `${islandName} habitability`).toBeGreaterThanOrEqual(0.70);
      const ov = computeTileOverview(cell, earth, null, state);
      expect(ov.settlementStyle, `${islandName} settlementStyle`).toBe('open_air');
    }

    for (const lowlandName of ['Shanghai', 'New York', 'Tokyo']) {
      const cell = earth.voronoiCells.find((c) => c.name === lowlandName)!;
      expect(cell, lowlandName).toBeDefined();
      expect(cell.pressureAtm ?? 0, `${lowlandName} pressureAtm`).toBeGreaterThanOrEqual(0.85);
      expect(cell.pressureAtm ?? 0, `${lowlandName} pressureAtm`).toBeLessThanOrEqual(1.02);
    }
  });
});
