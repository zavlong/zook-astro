import { describe, expect, it } from 'vitest';
import {
  CLIMATE_ATMO_STEPS,
  CLIMATE_CACHE_SLOTS,
  CLIMATE_GRID_ALLOC,
  CLIMATE_OCEAN_STEPS,
  CLIMATE_SIM_WGSL,
  computeClausiusClapeyronFactorCpu,
  evalPlanetaryWindCellCpu,
  evalRadiativeTempCpu,
  simulateOneDimOrographicParcelCpu,
  simulateWindMoistureFetchCpu,
} from './planetClimateSim';
import {
  computeHorizontalTempDamping,
  computeLightGasFraction,
  computeOpticalDepthIR,
  evalLocalSurfaceTempK,
  evalZeroMeanTempPerturbation,
} from './planetTemperatureModel';
import { buildPlanetParamsForBody } from './planetParamsBuilder';
import { TILE_GEN_COMPUTE_WGSL } from './planetTileAtlas';

describe('planetClimateSim shader contracts', () => {
  it('defines all 5 climate compute entry points and binds climateCacheTex in tile gen', () => {
    expect(CLIMATE_SIM_WGSL).toContain('fn cs_bake_topo');
    expect(CLIMATE_SIM_WGSL).toContain('fn cs_init_flow');
    expect(CLIMATE_SIM_WGSL).toContain('fn cs_step_ocean');
    expect(CLIMATE_SIM_WGSL).toContain('fn cs_step_atmosphere');
    expect(CLIMATE_SIM_WGSL).toContain('fn cs_pack_cache');
    expect(CLIMATE_SIM_WGSL).toContain('hadleyLatOff');
    expect(CLIMATE_SIM_WGSL).toContain('petDry');
    expect(CLIMATE_SIM_WGSL).toContain('coldCoastSuppress');
    expect(CLIMATE_SIM_WGSL).toContain('isOffshore');
    expect(CLIMATE_SIM_WGSL).toContain('atmoWindGate');
    expect(CLIMATE_SIM_WGSL).toContain('windSpeedNorm');
    expect(CLIMATE_SIM_WGSL).toContain('windEvapFac');
    expect(CLIMATE_SIM_WGSL).toContain('windDryLand');
    expect(CLIMATE_SIM_WGSL).toContain('windChillK');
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

  it('keeps area-weighted spherical mean of horizontal perturbation at zero', () => {
    const N = 360;
    let sumRot = 0;
    let sumInv = 0;
    let sumLock = 0;
    let wSum = 0;
    for (let i = 0; i < N; i++) {
      const u = (i + 0.5) / N;
      const sinLat = -1 + 2 * u;
      const latRad = Math.asin(sinLat);
      sumRot += evalZeroMeanTempPerturbation({ latRad, isTidallyLocked: false, invBlend: 0 });
      sumInv += evalZeroMeanTempPerturbation({ latRad, isTidallyLocked: false, invBlend: 1 });
      sumLock += evalZeroMeanTempPerturbation({ latRad: 0, isTidallyLocked: true, cosPsi: sinLat });
      wSum += 1;
    }
    expect(Math.abs(sumRot / wSum)).toBeLessThan(1e-3);
    expect(Math.abs(sumInv / wSum)).toBeLessThan(1e-3);
    expect(Math.abs(sumLock / wSum)).toBeLessThan(1e-3);
  });

  it('decouples T_eq from deltaT_GH and damps horizontal gradients across all 4 benchmark worlds', () => {
    // 1. Earth (1 bar, T_eq=255, T_surf=288, 71% ocean): ~45-55 K sea-level swing, +10 km mountain cools strongly
    const earthTau = computeOpticalDepthIR(255, 288);
    const earthDamp = computeHorizontalTempDamping({
      pressureBar: 1.0,
      tauIR: earthTau,
      lightGasFrac: 0,
      oceanCoverageFrac: 0.71,
    });
    const earthEq = evalLocalSurfaceTempK({ tEqK: 255, tSurfK: 288, damping: earthDamp, latRad: 0 });
    const earthPole = evalLocalSurfaceTempK({ tEqK: 255, tSurfK: 288, damping: earthDamp, latRad: Math.PI / 2 });
    const earthPeak = evalLocalSurfaceTempK({
      tEqK: 255, tSurfK: 288, damping: earthDamp, latRad: 0, altKm: 10, lapseRate: 52, gravityG: 1.0,
    });
    expect(earthEq - earthPole).toBeGreaterThanOrEqual(45);
    expect(earthEq - earthPole).toBeLessThanOrEqual(56);
    expect(earthEq - earthPeak).toBeGreaterThan(35);

    // 2. High-GH temperate (3.58 bar, T_eq=222.9, T_surf=299.4, 65% ocean): equator << 376 K
    const highGhTau = computeOpticalDepthIR(222.9, 299.4);
    const highGhDamp = computeHorizontalTempDamping({
      pressureBar: 3.58,
      tauIR: highGhTau,
      lightGasFrac: 0,
      oceanCoverageFrac: 0.65,
    });
    const highGhEq = evalLocalSurfaceTempK({ tEqK: 222.9, tSurfK: 299.4, damping: highGhDamp, latRad: 0 });
    const highGhPole = evalLocalSurfaceTempK({ tEqK: 222.9, tSurfK: 299.4, damping: highGhDamp, latRad: Math.PI / 2 });
    expect(highGhEq).toBeLessThan(312);
    expect(highGhEq - highGhPole).toBeLessThan(30);

    // 3. Thick tidally locked Venusian CO2 (53.9 bar, T_eq=384.8, T_surf=766.5): day-night swing < 10 K
    const venusTau = computeOpticalDepthIR(384.8, 766.5);
    expect(venusTau).toBeCloseTo(19.66, 0);
    const venusDamp = computeHorizontalTempDamping({
      pressureBar: 53.9,
      tauIR: venusTau,
      lightGasFrac: 0,
      oceanCoverageFrac: 0,
    });
    const venusDay = evalLocalSurfaceTempK({
      tEqK: 384.8, tSurfK: 766.5, damping: venusDamp, latRad: 0, isTidallyLocked: true, cosPsi: 1,
    });
    const venusNight = evalLocalSurfaceTempK({
      tEqK: 384.8, tSurfK: 766.5, damping: venusDamp, latRad: 0, isTidallyLocked: true, cosPsi: -1,
    });
    expect(venusDay - venusNight).toBeLessThan(10);

    // 4. Massive H2-rich Hycean ocean (9.4 bar, 67% H2, T_eq=57, T_surf=222, 100% ocean): swing < 3 K
    const h2Frac = computeLightGasFraction({ H2: 0.67, He: 0.18, N2: 0.15 });
    const hyceanTau = computeOpticalDepthIR(57, 222);
    expect(hyceanTau).toBeGreaterThan(290);
    const hyceanDamp = computeHorizontalTempDamping({
      pressureBar: 9.4,
      tauIR: hyceanTau,
      lightGasFrac: h2Frac,
      oceanCoverageFrac: 1.0,
    });
    const hyceanEq = evalLocalSurfaceTempK({ tEqK: 57, tSurfK: 222, damping: hyceanDamp, latRad: 0 });
    const hyceanPole = evalLocalSurfaceTempK({ tEqK: 57, tSurfK: 222, damping: hyceanDamp, latRad: Math.PI / 2 });
    expect(hyceanEq - hyceanPole).toBeLessThan(3);

    // Verify buildPlanetParamsForBody populates T_eq, deltaT_GH, tauIR, and damping consistently
    const built = buildPlanetParamsForBody({
      kind: 'planet',
      a: 0.72, a_birth: 0.72, e: 0, incDeg: 0, omegaNodeDeg: 0, argPeriDeg: 0,
      migrationHistory: '', massEarth: 0.9, massJup: 0.0028, radiusEarth: 0.95,
      densityGcm3: 5.2, gravityG: 0.9, rockFrac: 0.9, iceFrac: 0.0, gasFrac: 0.0,
      T_eq: 384.8, T_atm: 384.8, surfaceTempK: 766.5, greenhouseK: 381.7,
      muMin: 44, albedo: 0.65, pressureBar: 53.9, sudarskyClass: null,
      planetClass: 'Venusian World', atmosphereType: 'CO2', gases: { CO2: 0.96, N2: 0.04 },
      hydrosphere: null, rings: null, ringSystem: null, rocheLimitRp: 2.4, moons: [],
      orbitalPeriodDays: 225, rotationHours: 5832, spinState: '1:1 Tidally Locked',
      axialTiltDeg: 3,
      magneticField: {
        dynamoStatus: 'None', hasActiveDynamo: false, coreState: 'Solid',
        surfaceFieldGauss: 0, surfaceFieldMicroTesla: 0, magneticMomentEarth: 0,
        magnetopauseRadiusRp: 1, bowShockRadiusRp: 1.2, shieldingEfficiencyPct: 0,
        radiationLevel: 'Extreme', auroraDescription: '', biosphereImplication: '',
      },
    });
    expect(built.radiativeEqTempK).toBeCloseTo(384.8, 1);
    expect(built.greenhouseDeltaK).toBeCloseTo(381.7, 1);
    expect(built.tauIR).toBeCloseTo(venusTau, 1);
    expect(built.horizTempDamping).toBeCloseTo(venusDamp, 3);
  });

  it('keeps planetary radiative temperature spreads realistic on rotating and tidally locked worlds', () => {
    const eq = evalRadiativeTempCpu(0, 288);
    const pole = evalRadiativeTempCpu(90, 288);
    expect(eq).toBeGreaterThan(292);
    expect(eq).toBeLessThan(306);
    expect(pole).toBeGreaterThan(240);
    expect(pole).toBeLessThan(260);
    expect(eq - pole).toBeGreaterThanOrEqual(45);
    expect(eq - pole).toBeLessThanOrEqual(56);

    const sub = evalRadiativeTempCpu(0, 288, true, 0.0);
    const anti = evalRadiativeTempCpu(0, 288, true, 1.0);
    expect(sub).toBeGreaterThan(anti);
    expect(sub - anti).toBeLessThan(160);
  });

  it('narrows planetary temperature spread monotonically for thicker atmospheres', () => {
    const spread = (pBar: number) =>
      evalRadiativeTempCpu(0, 288, false, 0.5, pBar, 255) -
      evalRadiativeTempCpu(90, 288, false, 0.5, pBar, 255);

    expect(spread(0.0)).toBeGreaterThan(spread(1.0));
    expect(spread(1.0)).toBeGreaterThan(spread(5.0));
    expect(spread(5.0)).toBeGreaterThan(spread(92.0));
    expect(spread(92.0)).toBeLessThan(5);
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
