import { describe, expect, it } from 'vitest';
import {
  CITY_BIOME_DOWNTOWN,
  CITY_BIOME_NONE,
  CITY_BIOME_SUBURBS,
  CITY_POINT_FLOATS,
  MAX_COLONY_CITIES,
  applyCityBiomeToTelemetry,
  cityRadiiForSite,
  colonyDesignationToTypeIndex,
  computeAgriPopFactor,
  computeColonyPressurizedMode,
  computeTargetCityCount,
  evalAgriSuitabilityCpu,
  evalSingleCitySiteCpu,
  generateRandomCityCandidateDirs,
  packCityPointsStorage,
  resolveColonyCityPlacementMode,
  sampleColonyCitySitesCpu,
  selectFlatNonIceCitySites,
  type CityCandidateTaps,
  type CityPoint,
} from './planetCityField';
import { PLANET_TECTONIC_MODE, type PlanetParams } from './planetParams';

const BASE_PARAMS: PlanetParams = {
  spinAxis: [0, 1, 0],
  gravity: 1.0,
  seaLevel: 0.45,
  obliquity: 0.4,
  rotationBands: 3,
  eqTemp: 290,
  planetSeed: 424242,
  tectonicMode: PLANET_TECTONIC_MODE.TERRESTRIAL_PLATES,
  continentScale: 1.5,
  ridgeStrength: 0.4,
  moistureBias: 0,
  lapseRate: 40,
  craterDensity: 0.1,
  maxElevationMeters: 10000,
};

const BASE_PALETTE = {
  isNoSurface: false,
  isMolten: false,
  hasLiquid: true,
  hasBiosphere: true,
  freezingPointK: 273.15,
};

function makeTap(elev: number, tempK: number) {
  return { elevation: elev, temperatureK: tempK, moisture: 0.5, cloudDensity: 0.2 };
}

function makeFlatCand(dir: [number, number, number], elev = 0.52, tempK = 296): CityCandidateTaps {
  const t = makeTap(elev, tempK);
  return { dir, samples: [t, t, t, t, t] };
}

describe('planetCityField (Step 1: CityPoint seeds, Downtown & Suburbs)', () => {
  it('computes floor(population / 5e8) clamped to [1, 64]', () => {
    expect(computeTargetCityCount(12_000, 'Research Station', 1)).toBe(1);
    expect(computeTargetCityCount(450_000_000, 'Colony', 1)).toBe(1);
    expect(computeTargetCityCount(1_400_000_000, 'Colony', 1)).toBe(2);
    expect(computeTargetCityCount(5_600_000_000, 'Capital', 1)).toBe(11);
    expect(computeTargetCityCount(90_000_000_000, 'Capital', 1)).toBe(MAX_COLONY_CITIES);
    expect(computeTargetCityCount(undefined, 'Capital', 7)).toBeGreaterThanOrEqual(8);
    expect(computeTargetCityCount(undefined, 'Mining Outpost', 7)).toBe(1);
    expect(computeTargetCityCount(undefined, undefined, 7)).toBe(0);
  });

  it('uses deterministic PRNG uniform sphere sampling and tiny coreRadius vs wider suburbRadius', () => {
    const a = generateRandomCityCandidateDirs(12345, 24, 0);
    const b = generateRandomCityCandidateDirs(12345, 24, 0);
    const c = generateRandomCityCandidateDirs(12345, 24, 1);
    expect(a).toEqual(b);
    expect(a).not.toEqual(c);
    for (const d of a) {
      expect(Math.hypot(d[0], d[1], d[2])).toBeCloseTo(1.0, 6);
    }

    const radii = cityRadiiForSite('Capital', 0, 424242);
    expect(radii.suburbRadius).toBeGreaterThan(radii.coreRadius * 4);
  });

  it('rejects ice, ocean, steep slopes, and ocean-ice worlds during city selection', () => {
    const candidates: CityCandidateTaps[] = [
      makeFlatCand([1, 0, 0], 0.35, 296), // Ocean
      makeFlatCand([0, 1, 0], 0.52, 275), // Ice
      {
        dir: [0, 0, 1], // Steep cliff
        samples: [
          makeTap(0.55, 298),
          makeTap(0.68, 298),
          makeTap(0.47, 298),
          makeTap(0.55, 298),
          makeTap(0.55, 298),
        ],
      },
      makeFlatCand([-1, 0, 0], 0.53, 299), // Valid flat non-ice land
    ];

    const sites = selectFlatNonIceCitySites(candidates, BASE_PARAMS, BASE_PALETTE, 637_100, 4, 'Capital');
    expect(sites).toHaveLength(1);
    expect(sites[0].dir[0]).toBe(-1);

    const iceWorldSites = selectFlatNonIceCitySites(
      candidates,
      { ...BASE_PARAMS, tectonicMode: PLANET_TECTONIC_MODE.OCEAN_ICE_SHELL },
      BASE_PALETTE,
      637_100,
      4,
      'Capital'
    );
    expect(iceWorldSites).toHaveLength(0);
  });

  it('classifies Downtown at center, Suburbs in mid-ring, None far away, and packs 32-byte layout', () => {
    const site: CityPoint = {
      dir: [1, 0, 0],
      lat: 0,
      lon: 90,
      coreRadius: 0.008,
      suburbRadius: 0.045,
      radiusRad: 0.045,
      seed: 0.5,
    };

    const center = evalSingleCitySiteCpu([1, 0, 0], site, 0, 424242);
    expect(center.biomeId).toBe(CITY_BIOME_DOWNTOWN);
    expect(center.coreMask).toBeCloseTo(1.0, 5);

    // Mid-ring point ~0.022 rad away should land cleanly in Suburbs
    const ang = 0.022;
    const mid = evalSingleCitySiteCpu([Math.cos(ang), Math.sin(ang), 0], site, 0, 424242);
    expect(mid.biomeId).toBe(CITY_BIOME_SUBURBS);
    expect(mid.suburbMask).toBeGreaterThan(0.14);

    const far = evalSingleCitySiteCpu([-1, 0, 0], site, 0, 424242);
    expect(far.biomeId).toBe(CITY_BIOME_NONE);
    expect(sampleColonyCitySitesCpu([1, 0, 0], [site], 424242).biomeId).toBe(CITY_BIOME_DOWNTOWN);

    const buf = new Float32Array(MAX_COLONY_CITIES * CITY_POINT_FLOATS);
    expect(packCityPointsStorage([site], buf)).toBe(1);
    expect(buf[0]).toBe(1);
    expect(buf[3]).toBeCloseTo(0.008, 6);
    expect(buf[4]).toBeCloseTo(0.045, 6);
    expect(buf[5]).toBeCloseTo(0.5, 6);
    expect(buf[8]).toBe(0);

    const baseTel = {
      lat: 0,
      lon: 90,
      elevationKm: 0.5,
      elevationMeters: 500,
      temperatureK: 295,
      temperatureC: 22,
      pressureBar: 1.0,
      biome: 'Grassland / Savanna',
      biomeColor: '#22aa44',
      isOcean: false,
      featureName: 'Savanna Plains',
    };

    const dtTel = applyCityBiomeToTelemetry(
      baseTel,
      [1, 0, 0],
      makeTap(0.52, 295),
      BASE_PARAMS,
      BASE_PALETTE,
      [site],
      'Capital',
      0.02
    );
    expect(dtTel.biome).toBe('Downtown');

    const subTel = applyCityBiomeToTelemetry(
      baseTel,
      [Math.cos(ang), Math.sin(ang), 0],
      makeTap(0.52, 295),
      BASE_PARAMS,
      BASE_PALETTE,
      [site],
      'Capital',
      0.02
    );
    expect(subTel.biome).toBe('Suburbs');

    const frozenTel = applyCityBiomeToTelemetry(
      baseTel,
      [1, 0, 0],
      makeTap(0.52, 270),
      BASE_PARAMS,
      BASE_PALETTE,
      [site],
      'Capital',
      0.02
    );
    expect(frozenTel.biome).toBe('Grassland / Savanna');

    const steepTel = applyCityBiomeToTelemetry(
      baseTel,
      [1, 0, 0],
      makeTap(0.52, 295),
      BASE_PARAMS,
      BASE_PALETTE,
      [site],
      'Capital',
      0.28
    );
    expect(steepTel.biome).toBe('Grassland / Savanna');
  });

  it('maps designations and computes pressurized dome mode cleanly', () => {
    expect(colonyDesignationToTypeIndex('Capital')).toBe(0);
    expect(colonyDesignationToTypeIndex('Research Station')).toBe(5);
    expect(colonyDesignationToTypeIndex(undefined)).toBe(-1);
    expect(computeColonyPressurizedMode(BASE_PALETTE, 1.0, 292)).toBe(false);
    expect(computeColonyPressurizedMode(BASE_PALETTE, 0.05, 292)).toBe(true);
    expect(computeColonyPressurizedMode({ ...BASE_PALETTE, hasBiosphere: false }, 1.0, 292)).toBe(true);
  });

  it('preserves floating pelagic and aerostat cloud cities using CityPoint seeds', () => {
    const oceanParams = { ...BASE_PARAMS, seaLevel: 1.25 };
    expect(resolveColonyCityPlacementMode(oceanParams, BASE_PALETTE)).toBe('floating-ocean');
    expect(resolveColonyCityPlacementMode(BASE_PARAMS, { ...BASE_PALETTE, isNoSurface: true })).toBe(
      'floating-cloud'
    );

    const oceanCands: CityCandidateTaps[] = [
      makeFlatCand([0, 1, 0], 0.5, 270), // Frozen sea ice -> rejected
      makeFlatCand([1, 0, 0], 0.5, 298), // Warm ocean -> allowed
    ];
    const oceanSites = selectFlatNonIceCitySites(oceanCands, oceanParams, BASE_PALETTE, 637_100, 2, 'Capital');
    expect(oceanSites).toHaveLength(1);
    const overOcean = applyCityBiomeToTelemetry(
      {
        lat: 0, lon: 90, elevationKm: -1.2, elevationMeters: -1200, temperatureK: 298, temperatureC: 25,
        pressureBar: 1.2, biome: 'Deep Ocean', biomeColor: '#004488', isOcean: true, featureName: 'Oceanic Basin',
      },
      [1, 0, 0],
      makeTap(0.5, 298),
      oceanParams,
      BASE_PALETTE,
      oceanSites,
      'Capital'
    );
    expect(overOcean.biome).toBe('Floating Downtown');

    const gasPal = { ...BASE_PALETTE, isNoSurface: true, hasLiquid: false };
    const cloudSites = selectFlatNonIceCitySites(
      [makeFlatCand([0, 0.92, 0.39], 0.5, 160), makeFlatCand([0, 0.2, Math.sqrt(0.96)], 0.5, 160)],
      BASE_PARAMS,
      gasPal,
      700_000,
      2,
      'Capital'
    );
    expect(cloudSites).toHaveLength(1);
    const overCloud = applyCityBiomeToTelemetry(
      {
        lat: 11.5, lon: 0, elevationKm: 0, elevationMeters: 0, temperatureK: 160, temperatureC: -113,
        pressureBar: 1.5, biome: 'Atmospheric Cloud Deck', biomeColor: '#ddddff', isOcean: false, featureName: 'Upper Troposphere',
      },
      cloudSites[0].dir,
      makeTap(0.5, 160),
      BASE_PARAMS,
      gasPal,
      cloudSites,
      'Capital'
    );
    expect(overCloud.biome).toBe('Cloud Downtown');
  });

  it('computes popFactor curve, agri suitability, and enforces Downtown > Suburbs > Rural Agriculture > Natural', () => {
    expect(computeAgriPopFactor(1e9, undefined)).toBe(0);
    expect(computeAgriPopFactor(100_000_000, 'Colony')).toBeGreaterThan(0);
    expect(computeAgriPopFactor(8_000_000_000, 'Capital')).toBeGreaterThan(
      computeAgriPopFactor(200_000_000, 'Colony')
    );
    expect(computeAgriPopFactor(100_000_000, 'Agri-World')).toBeGreaterThanOrEqual(0.82);
    expect(computeAgriPopFactor(20_000_000_000, 'Mining Outpost')).toBeLessThanOrEqual(0.28);

    // Search a fertile point where patch mask is strong
    const fertileScore = evalAgriSuitabilityCpu([0.6, 0.2, 0.77], 294, 273.15, 0.52, 0.96, 424242);
    expect(fertileScore).toBeGreaterThan(0.20);
    expect(evalAgriSuitabilityCpu([0.6, 0.2, 0.77], 265, 273.15, 0.52, 0.96, 424242)).toBe(0); // freezing
    expect(evalAgriSuitabilityCpu([0.6, 0.2, 0.77], 360, 273.15, 0.52, 0.96, 424242)).toBe(0); // scorching
    expect(evalAgriSuitabilityCpu([0.6, 0.2, 0.77], 294, 273.15, 0.05, 0.96, 424242)).toBe(0); // hyper-arid

    // Pick a unit direction with high suitability (> 0.36) for telemetry precedence checks
    let bestDir: [number, number, number] = [1, 0, 0];
    let bestScore = -1;
    for (let i = 0; i < 64; i++) {
      const a = i * 0.25;
      const d: [number, number, number] = [Math.cos(a), 0.15 * Math.sin(a * 1.7), Math.sin(a)];
      const len = Math.hypot(d[0], d[1], d[2]);
      const nd: [number, number, number] = [d[0] / len, d[1] / len, d[2] / len];
      const sc = evalAgriSuitabilityCpu(nd, 294, 273.15, 0.50, 0.96, 424242);
      if (sc > bestScore) { bestScore = sc; bestDir = nd; }
    }
    expect(bestScore).toBeGreaterThan(0.36);

    const baseTel = {
      lat: 5, lon: 10, elevationKm: 0.4, elevationMeters: 400, temperatureK: 294, temperatureC: 21,
      pressureBar: 1.0, biome: 'Temperate Broadleaf Forest', biomeColor: '#2f6e3c', isOcean: false, featureName: 'Lowland',
    };
    const agriTel = applyCityBiomeToTelemetry(
      baseTel, bestDir, { elevation: 0.51, temperatureK: 294, moisture: 0.50, cloudDensity: 0.2 },
      BASE_PARAMS, BASE_PALETTE, [], 'Agri-World', 0.02, 5_000_000_000
    );
    expect(agriTel.biome).toBe('Rural Agriculture');

    // Downtown/Suburbs strictly beat Rural Agriculture at the same fertile point
    const site: CityPoint = {
      dir: bestDir, lat: 5, lon: 10, coreRadius: 0.008, suburbRadius: 0.045, radiusRad: 0.045, seed: 0.5,
    };
    const dtOverAgri = applyCityBiomeToTelemetry(
      baseTel, bestDir, { elevation: 0.51, temperatureK: 294, moisture: 0.50, cloudDensity: 0.2 },
      BASE_PARAMS, BASE_PALETTE, [site], 'Agri-World', 0.02, 5_000_000_000
    );
    expect(dtOverAgri.biome).toBe('Downtown');

    // Ice, ocean, and steep slopes block Rural Agriculture
    expect(
      applyCityBiomeToTelemetry(
        baseTel, bestDir, { elevation: 0.51, temperatureK: 270, moisture: 0.50, cloudDensity: 0.2 },
        BASE_PARAMS, BASE_PALETTE, [], 'Agri-World', 0.02, 5_000_000_000
      ).biome
    ).toBe('Temperate Broadleaf Forest');
    expect(
      applyCityBiomeToTelemetry(
        baseTel, bestDir, { elevation: 0.51, temperatureK: 294, moisture: 0.50, cloudDensity: 0.2 },
        BASE_PARAMS, BASE_PALETTE, [], 'Agri-World', 0.25, 5_000_000_000
      ).biome
    ).toBe('Temperate Broadleaf Forest');
    expect(
      applyCityBiomeToTelemetry(
        { ...baseTel, isOcean: true }, bestDir, { elevation: 0.30, temperatureK: 294, moisture: 0.50, cloudDensity: 0.2 },
        BASE_PARAMS, BASE_PALETTE, [], 'Agri-World', 0.01, 5_000_000_000
      ).biome
    ).toBe('Temperate Broadleaf Forest');

    // Synthetic / Cybernetic colonies have ZERO agriculture (even on Agri-Worlds), while keeping Downtown/Suburbs
    expect(computeAgriPopFactor(5_000_000_000, 'Agri-World', 'synthetic')).toBe(0);
    expect(computeAgriPopFactor(20_000_000_000, 'Capital', 'synthetic')).toBe(0);
    expect(computeAgriPopFactor(5_000_000_000, 'Agri-World', 'humanoid')).toBeGreaterThanOrEqual(0.82);
    expect(
      applyCityBiomeToTelemetry(
        baseTel, bestDir, { elevation: 0.51, temperatureK: 294, moisture: 0.50, cloudDensity: 0.2 },
        BASE_PARAMS, BASE_PALETTE, [], 'Agri-World', 0.02, 5_000_000_000, 'synthetic'
      ).biome
    ).toBe('Temperate Broadleaf Forest');
    expect(
      applyCityBiomeToTelemetry(
        baseTel, bestDir, { elevation: 0.51, temperatureK: 294, moisture: 0.50, cloudDensity: 0.2 },
        BASE_PARAMS, BASE_PALETTE, [site], 'Agri-World', 0.02, 5_000_000_000, 'synthetic'
      ).biome
    ).toBe('Downtown');
  });
});
