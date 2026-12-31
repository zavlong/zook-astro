import { describe, expect, it } from 'vitest';
import {
  CLIMATE_ATMO_STEPS,
  CLIMATE_CACHE_SLOTS,
  CLIMATE_GRID_ALLOC,
  CLIMATE_OCEAN_STEPS,
  CLIMATE_SIM_WGSL,
  computeClausiusClapeyronFactorCpu,
  evalPlanetaryWindCellCpu,
  simulateOneDimOrographicParcelCpu,
} from './planetClimateSim';
import { TILE_GEN_COMPUTE_WGSL } from './planetTileAtlas';

describe('planetClimateSim shader contracts', () => {
  it('defines all 5 climate compute entry points and binds climateCacheTex in tile gen', () => {
    expect(CLIMATE_SIM_WGSL).toContain('fn cs_bake_topo');
    expect(CLIMATE_SIM_WGSL).toContain('fn cs_init_flow');
    expect(CLIMATE_SIM_WGSL).toContain('fn cs_step_ocean');
    expect(CLIMATE_SIM_WGSL).toContain('fn cs_step_atmosphere');
    expect(CLIMATE_SIM_WGSL).toContain('fn cs_pack_cache');
    expect(TILE_GEN_COMPUTE_WGSL).toContain('climateCacheTex');
    expect(CLIMATE_OCEAN_STEPS % 2).toBe(0);
    expect(CLIMATE_ATMO_STEPS % 2).toBe(0);
    expect(CLIMATE_GRID_ALLOC).toBe(66);
    expect(CLIMATE_CACHE_SLOTS).toBe(8);
  });
});

describe('planetary circulation physics mirrors', () => {
  it('produces Hadley trades, Ferrel westerlies, and polar easterlies', () => {
    const trades = evalPlanetaryWindCellCpu(15, 3);
    const westerlies = evalPlanetaryWindCellCpu(45, 3);
    const polar = evalPlanetaryWindCellCpu(75, 3);

    expect(trades.windE).toBeLessThan(0);
    expect(westerlies.windE).toBeGreaterThan(0);
    expect(polar.windE).toBeLessThan(0);
  });

  it('converges inward on tidally locked substellar worlds', () => {
    const nearSub = evalPlanetaryWindCellCpu(0, 1, true, 0.1);
    const terminator = evalPlanetaryWindCellCpu(0, 1, true, 0.5);
    const night = evalPlanetaryWindCellCpu(0, 1, true, 0.9);

    expect(nearSub.windE).toBeLessThan(0);
    expect(terminator.windE).toBeLessThan(0);
    expect(nearSub.conv).toBeGreaterThan(night.conv);
  });

  it('scales Clausius-Clapeyron moisture capacity monotonically with temperature', () => {
    const cold = computeClausiusClapeyronFactorCpu(245, 288);
    const temperate = computeClausiusClapeyronFactorCpu(288, 288);
    const warm = computeClausiusClapeyronFactorCpu(315, 288);

    expect(cold).toBeLessThan(temperate);
    expect(temperate).toBeLessThan(warm);
  });

  it('produces windward rainfall, leeward rain shadow, and Foehn warming across a mountain ridge', () => {
    const profile = [0, 0.4, 1.4, 2.8, 3.8, 2.2, 0.8, 0.0, 0.0];
    const samples = simulateOneDimOrographicParcelCpu(profile, 290);
    const windward = samples[3];
    const leeward = samples[7];

    expect(leeward.moisture).toBeLessThan(windward.moisture * 0.55);
    expect(leeward.tempK).toBeGreaterThan(samples[0].tempK);
  });
});
