import { describe, expect, it } from 'vitest';
import {
  CLIMATE_ATMO_STEPS,
  CLIMATE_CACHE_SLOTS,
  CLIMATE_GRID_ALLOC,
  CLIMATE_OCEAN_STEPS,
  CLIMATE_SIM_WGSL,
  computeAtmoTempRangeScale,
  computeClausiusClapeyronFactorCpu,
  evalPlanetaryWindCellCpu,
  evalRadiativeTempCpu,
  simulateOneDimOrographicParcelCpu,
  simulateWindMoistureFetchCpu,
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

  it('keeps planetary radiative temperature spreads realistic on rotating and tidally locked worlds', () => {
    const eq = evalRadiativeTempCpu(0, 288);
    const pole = evalRadiativeTempCpu(90, 288);
    expect(eq).toBeGreaterThan(302);
    expect(eq).toBeLessThan(310);
    expect(pole).toBeGreaterThan(245);
    expect(pole).toBeLessThan(255);
    expect(eq - pole).toBeLessThan(65);

    const sub = evalRadiativeTempCpu(0, 288, true, 0.0);
    const anti = evalRadiativeTempCpu(0, 288, true, 1.0);
    expect(sub).toBeGreaterThan(anti);
    expect(sub - anti).toBeLessThan(160);
  });

  it('narrows planetary temperature spread monotonically for thicker atmospheres', () => {
    expect(computeAtmoTempRangeScale(1.0)).toBeCloseTo(1.0, 5);
    const spread = (pBar: number) =>
      evalRadiativeTempCpu(0, 288, false, 0.5, pBar) -
      evalRadiativeTempCpu(90, 288, false, 0.5, pBar);

    expect(spread(0.0)).toBeGreaterThan(spread(1.0));
    expect(spread(1.0)).toBeGreaterThan(spread(5.0));
    expect(spread(5.0)).toBeGreaterThan(spread(92.0));
    expect(spread(92.0)).toBeLessThan(20);
  });

  it('drives coastal moisture, rain shadows, and warm vs cold current contrast via wind fetch', () => {
    const profile = [
      { isLand: false, elevKm: 0 },
      { isLand: false, elevKm: 0 },
      { isLand: true, elevKm: 0.2 },
      { isLand: true, elevKm: 2.2 },
      { isLand: true, elevKm: 0.3 },
      { isLand: true, elevKm: 0.2 },
      { isLand: false, elevKm: 0 },
      { isLand: false, elevKm: 0 },
    ];
    const eastWind = simulateWindMoistureFetchCpu(profile, 1, 288);
    const westWind = simulateWindMoistureFetchCpu(profile, -1, 288);

    // Reversing wind direction flips which coast is wet windward vs dry leeward
    expect(eastWind[2].moisture).toBeGreaterThan(eastWind[5].moisture);
    expect(westWind[5].moisture).toBeGreaterThan(westWind[2].moisture);

    // Warm upstream ocean current charges onshore winds more than cold upwelling current
    const warmCurrent = simulateWindMoistureFetchCpu(
      [
        { isLand: false, elevKm: 0, sstAnomK: 6 },
        { isLand: false, elevKm: 0, sstAnomK: 6 },
        { isLand: true, elevKm: 0.2 },
        { isLand: true, elevKm: 0.2 },
      ],
      1,
      288
    );
    const coldCurrent = simulateWindMoistureFetchCpu(
      [
        { isLand: false, elevKm: 0, sstAnomK: -6 },
        { isLand: false, elevKm: 0, sstAnomK: -6 },
        { isLand: true, elevKm: 0.2 },
        { isLand: true, elevKm: 0.2 },
      ],
      1,
      288
    );
    expect(warmCurrent[2].moisture).toBeGreaterThan(coldCurrent[2].moisture);
  });

  it('produces windward rainfall, leeward rain shadow, and bounded Foehn warming across a mountain ridge', () => {
    const profile = [0, 0.4, 1.4, 2.8, 3.8, 2.2, 0.8, 0.0, 0.0];
    const samples = simulateOneDimOrographicParcelCpu(profile, 290);
    const windward = samples[3];
    const leeward = samples[7];

    expect(leeward.moisture).toBeLessThan(windward.moisture * 0.55);
    expect(leeward.tempK).toBeGreaterThan(samples[0].tempK);
    expect(leeward.tempK - samples[0].tempK).toBeLessThan(15);
  });
});
