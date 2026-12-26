import { describe, expect, it } from 'vitest';
import {
  CITY_BIOME_DOWNTOWN,
  CITY_BIOME_NONE,
  CITY_BIOME_OCEANPORT,
  CITY_BIOME_SOLAR_ARRAY,
  CITY_BIOME_SPACEPORT,
  CITY_BIOME_SUBURBS,
  CITY_FLAG_DOMED,
  CITY_FLAG_FLOATING,
  CITY_FLAG_OCEANPORT,
  CITY_FLAG_SPACEPORT,
  CITY_POINT_FLOATS,
  CITY_POINTS_BYTE_LENGTH,
  MAX_COLONY_CITIES,
  applyCityBiomeToTelemetry,
  assignCityDistrictsGpu,
  cityRadiiForSite,
  colonyDesignationToTypeIndex,
  computeAgriPopFactor,
  computeColonyPressurizedMode,
  computeEffectiveAgriIntensity,
  computeEffectiveSolarIntensity,
  computeSpaceportCount,
  computeTargetCityCount,
  distributeCityPopulations,
  encodeRuralIntensity,
  evalAgriSuitabilityCpu,
  evalMineSuitabilityCpu,
  evalSolarSuitabilityCpu,
  evalSingleCitySiteCpu,
  formatCityPopulation,
  generateCityName,
  generateRandomCityCandidateDirs,
  generateSpaceportName,
  isSyntheticOrCybernetic,
  normalizeColonyTechLevel,
  packCityPointsStorage,
  resolveArchStyleId,
  resolveColonyCityPlacementMode,
  resolveColonyEconomyProfile,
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

    const radii = cityRadiiForSite('Capital', 0, 424242, 637_100, false);
    expect(radii.suburbRadius).toBeGreaterThan(radii.coreRadius * 4);
    expect(radii.coreRadius * 637_100 * 2).toBeLessThanOrEqual(4800);

    // Domed downtowns are compact pressurized hubs ~1 km across (0.76–1.15 km diameter)
    const domedRadii = cityRadiiForSite('Capital', 0, 424242, 637_100, true);
    const domedDiamM = domedRadii.coreRadius * 637_100 * 2;
    expect(domedDiamM).toBeGreaterThanOrEqual(760);
    expect(domedDiamM).toBeLessThanOrEqual(1150);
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

  it('classifies Downtown at center, Suburbs in mid-ring, None far away, and packs 64-byte layout', () => {
    const site: CityPoint = {
      dir: [1, 0, 0],
      lat: 0,
      lon: 90,
      coreRadius: 0.008,
      suburbRadius: 0.045,
      radiusRad: 0.045,
      seed: 0.5,
      isFloating: true,
      isDomed: true,
      hasSpaceport: true,
      spaceportPos: [Math.cos(0.024), Math.sin(0.024), 0],
      spaceportRadius: 0.005,
      hasOceanPort: true,
      oceanPortPos: [Math.cos(0.036), -Math.sin(0.036), 0],
      oceanPortRadius: 0.0048,
    };

    const center = evalSingleCitySiteCpu([1, 0, 0], site, 0, 424242);
    expect(center.biomeId).toBe(CITY_BIOME_DOWNTOWN);
    expect(center.coreMask).toBeCloseTo(1.0, 5);
    expect(center.isFloating).toBe(true);
    expect(center.isDomed).toBe(true);

    // Mid-ring point ~0.022 rad away (opposite side of spaceport) should land cleanly in Suburbs
    const ang = 0.022;
    const mid = evalSingleCitySiteCpu([Math.cos(ang), 0, Math.sin(ang)], site, 0, 424242);
    expect(mid.biomeId).toBe(CITY_BIOME_SUBURBS);
    expect(mid.suburbMask).toBeGreaterThan(0.14);

    // Spaceport & OceanPort are buildings/harbors, NOT painted biomes: preserve urban/natural biomeId while exposing masks.
    const spEval = evalSingleCitySiteCpu(site.spaceportPos!, site, 0, 424242);
    expect(spEval.spaceportMask).toBeGreaterThan(0.35);
    expect(spEval.biomeId).not.toBe(CITY_BIOME_SPACEPORT);
    const opEval = evalSingleCitySiteCpu(site.oceanPortPos!, site, 0, 424242);
    expect(opEval.oceanPortMask).toBeGreaterThan(0.35);
    expect(opEval.biomeId).not.toBe(CITY_BIOME_OCEANPORT);

    const far = evalSingleCitySiteCpu([-1, 0, 0], site, 0, 424242);
    expect(far.biomeId).toBe(CITY_BIOME_NONE);
    expect(sampleColonyCitySitesCpu([1, 0, 0], [site], 424242).biomeId).toBe(CITY_BIOME_DOWNTOWN);

    const buf = new Float32Array(MAX_COLONY_CITIES * CITY_POINT_FLOATS);
    expect(CITY_POINT_FLOATS).toBe(16);
    expect(CITY_POINTS_BYTE_LENGTH).toBe(4096);
    expect(packCityPointsStorage([site], buf)).toBe(1);
    expect(buf[0]).toBe(1);
    expect(buf[3]).toBeCloseTo(0.008, 6);
    expect(buf[4]).toBeCloseTo(0.045, 6);
    expect(buf[5]).toBeCloseTo(0.5, 6);
    expect(buf[6]).toBe(
      CITY_FLAG_FLOATING | CITY_FLAG_DOMED | CITY_FLAG_SPACEPORT | CITY_FLAG_OCEANPORT
    );
    expect(buf[8]).toBeCloseTo(site.spaceportPos![0], 6);
    expect(buf[11]).toBeCloseTo(0.005, 6);
    expect(buf[12]).toBeCloseTo(site.oceanPortPos![0], 6);
    expect(buf[15]).toBeCloseTo(0.0048, 6);
    expect(buf[16]).toBe(0);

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
    const landSite: CityPoint = { ...site, isFloating: false, isDomed: false };

    const dtTel = applyCityBiomeToTelemetry(
      baseTel, [1, 0, 0], makeTap(0.52, 295), BASE_PARAMS, BASE_PALETTE, [landSite], 'Capital', 0.02
    );
    expect(dtTel.biome).toBe('Downtown');

    const subTel = applyCityBiomeToTelemetry(
      baseTel, [Math.cos(ang), 0, Math.sin(ang)], makeTap(0.52, 295), BASE_PARAMS, BASE_PALETTE, [landSite], 'Capital', 0.02
    );
    expect(subTel.biome).toBe('Suburbs');

    const spTel = applyCityBiomeToTelemetry(
      baseTel, site.spaceportPos!, makeTap(0.52, 295), BASE_PARAMS, BASE_PALETTE, [landSite], 'Capital', 0.02
    );
    expect(spTel.biome).not.toBe('Spaceport');
    expect(spTel.featureName).toBe('Orbital Spaceport Complex');

    const opTel = applyCityBiomeToTelemetry(
      { ...baseTel, isOcean: true, elevationMeters: -120, elevationKm: -0.12 },
      site.oceanPortPos!, makeTap(0.42, 295), BASE_PARAMS, BASE_PALETTE, [landSite], 'Capital', 0.02
    );
    expect(opTel.biome).not.toBe('Ocean Port');
    expect(opTel.featureName).toBe('Maritime Harbor Quay');

    const frozenTel = applyCityBiomeToTelemetry(
      baseTel, [1, 0, 0], makeTap(0.52, 270), BASE_PARAMS, BASE_PALETTE, [landSite], 'Capital', 0.02
    );
    expect(frozenTel.biome).toBe('Grassland / Savanna');

    const steepTel = applyCityBiomeToTelemetry(
      baseTel, [1, 0, 0], makeTap(0.52, 295), BASE_PARAMS, BASE_PALETTE, [landSite], 'Capital', 0.28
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

    // Synthetic / Cybernetic colonies disable Rural Agriculture and replace it with Solar Arrays
    expect(computeAgriPopFactor(5_000_000_000, 'Agri-World', 'synthetic')).toBe(0);
    expect(computeAgriPopFactor(20_000_000_000, 'Capital', 'synthetic')).toBe(0);
    expect(computeAgriPopFactor(5_000_000_000, 'Agri-World', 'humanoid')).toBeGreaterThanOrEqual(0.82);
    expect(
      applyCityBiomeToTelemetry(
        baseTel, bestDir, { elevation: 0.51, temperatureK: 294, moisture: 0.50, cloudDensity: 0.2 },
        BASE_PARAMS, BASE_PALETTE, [], 'Agri-World', 0.02, 5_000_000_000, 'synthetic'
      ).biome
    ).toBe('Solar Array');
    expect(
      applyCityBiomeToTelemetry(
        baseTel, bestDir, { elevation: 0.51, temperatureK: 294, moisture: 0.50, cloudDensity: 0.2 },
        BASE_PARAMS, BASE_PALETTE, [site], 'Agri-World', 0.02, 5_000_000_000, 'synthetic'
      ).biome
    ).toBe('Downtown');
  });

  it('Step 3: supports floating cities on high-ocean worlds, domed ice outposts, top-K spaceports, and ocean ports', async () => {
    // High-ocean world (`seaLevel >= 0.62`): mixes flat land & open unfrozen ocean floating cities, rejects sea ice
    const highOceanParams = { ...BASE_PARAMS, seaLevel: 0.72 };
    const mixCands: CityCandidateTaps[] = [
      makeFlatCand([1, 0, 0], 0.50, 296), // Open unfrozen ocean -> floating
      makeFlatCand([0, 1, 0], 0.50, 268), // Sea ice -> rejected
      makeFlatCand([-1, 0, 0], 0.78, 296), // Flat warm land -> land
    ];
    const mixSites = selectFlatNonIceCitySites(mixCands, highOceanParams, BASE_PALETTE, 637_100, 4, 'Capital');
    expect(mixSites).toHaveLength(2);
    expect(mixSites[0].isFloating).toBe(true);
    expect(mixSites[1].isFloating).toBe(false);

    // Domed cities: non-breathable atmosphere flags isDomed=true and relaxes isIce strictly for domed land outposts
    const thinPal = { ...BASE_PALETTE, hasBiosphere: false };
    expect(computeColonyPressurizedMode(BASE_PALETTE, 0.05, 295)).toBe(true);
    expect(computeColonyPressurizedMode(BASE_PALETTE, 1.0, 340)).toBe(true); // substellar heat
    expect(computeColonyPressurizedMode(BASE_PALETTE, 1.0, 260)).toBe(true); // polar/nightside freeze
    const domedIceSites = selectFlatNonIceCitySites(
      [makeFlatCand([0, 0, 1], 0.55, 250)],
      BASE_PARAMS,
      thinPal,
      637_100,
      2,
      'Research Station',
      0.0075,
      [],
      0.05
    );
    expect(domedIceSites).toHaveLength(1);
    expect(domedIceSites[0].isDomed).toBe(true);
    const domedTel = applyCityBiomeToTelemetry(
      {
        lat: 0, lon: 0, elevationKm: 0.5, elevationMeters: 500, temperatureK: 250, temperatureC: -23,
        pressureBar: 0.05, biome: 'Ice Sheet', biomeColor: '#dce9f7', isOcean: false, featureName: 'Glacier',
      },
      domedIceSites[0].dir,
      makeTap(0.55, 250),
      BASE_PARAMS,
      thinPal,
      domedIceSites,
      'Research Station',
      0.01
    );
    expect(domedTel.biome).toBe('Domed Downtown');

    // Top-K Spaceport count scaling by population (Homeworld/Capital adds +1 spaceport bonus)
    expect(computeSpaceportCount(5, 800_000_000, 'Colony')).toBe(1);
    expect(computeSpaceportCount(5, 4_000_000_000, 'Colony')).toBe(2);
    expect(computeSpaceportCount(5, 12_000_000_000, 'Colony')).toBe(3);
    expect(computeSpaceportCount(5, 12_000_000_000, 'Capital')).toBe(4);

    // District assignment: floating gets Spaceport + OceanPort; coastal land gets Spaceport + OceanPort; inland gets NO OceanPort
    const floatingCity: CityPoint = {
      dir: [1, 0, 0], lat: 0, lon: 90, coreRadius: 0.006, suburbRadius: 0.05, radiusRad: 0.05, seed: 0.1, isFloating: true, isDomed: false,
    };
    const coastalCity: CityPoint = {
      dir: [0, 0, 1], lat: 0, lon: 0, coreRadius: 0.006, suburbRadius: 0.048, radiusRad: 0.048, seed: 0.2, isFloating: false, isDomed: false,
    };
    const inlandCity: CityPoint = {
      dir: [-1, 0, 0], lat: 0, lon: -90, coreRadius: 0.005, suburbRadius: 0.040, radiusRad: 0.040, seed: 0.3, isFloating: false, isDomed: false,
    };
    const withDistricts = await assignCityDistrictsGpu(
      [floatingCity, coastalCity, inlandCity],
      BASE_PARAMS,
      BASE_PALETTE,
      637_100,
      4_000_000_000, // K = 2 largest cities (floating + coastal) on Generic Colony
      'Colony',
      async (dirs) =>
        dirs.map((d) => {
          // Coastal city crosses shoreline (elev 0.445 near seaLevel 0.45) on +X side; inland city is always high dry land
          if (d[2] > 0.8 && d[0] > 0.01) return makeTap(0.445, 296);
          if (d[0] > 0.8) return makeTap(0.35, 296);
          return makeTap(0.55, 296);
        })
    );
    expect(withDistricts[0].hasSpaceport).toBe(true);
    expect(withDistricts[0].hasOceanPort).toBe(true);
    expect(withDistricts[1].hasSpaceport).toBe(true);
    expect(withDistricts[1].hasOceanPort).toBe(true);
    expect(withDistricts[2].hasSpaceport).toBe(false);
    expect(withDistricts[2].hasOceanPort).toBe(false);

    // Spaceport placement must strictly stay within [coreRadius * 1.1, suburbRadius * 0.85]
    for (const c of withDistricts) {
      if (c.hasSpaceport && c.spaceportPos) {
        const dist = Math.hypot(
          c.spaceportPos[0] - c.dir[0],
          c.spaceportPos[1] - c.dir[1],
          c.spaceportPos[2] - c.dir[2]
        );
        expect(dist).toBeGreaterThanOrEqual(c.coreRadius * 1.09);
        expect(dist).toBeLessThanOrEqual(c.suburbRadius * 0.86);
      }
    }
  });

  it('Step 4 & Step 5: colony economy profiles, species architecture, tech level, and mining sites', () => {
    const agri = resolveColonyEconomyProfile('Agri-World', 'humanoid');
    const mine = resolveColonyEconomyProfile('Mining Outpost', 'humanoid');
    const ind = resolveColonyEconomyProfile('Industrial Hub', 'humanoid');
    const res = resolveColonyEconomyProfile('Research Station', 'humanoid');
    const home = resolveColonyEconomyProfile('Capital', 'humanoid');
    const synthAgri = resolveColonyEconomyProfile('Agri-World', 'synthetic');

    expect(agri.agriMultiplier).toBeCloseTo(2.4, 2);
    expect(agri.cityRadiusScale).toBeLessThan(1.0);
    expect(synthAgri.agriMultiplier).toBe(0);
    expect(mine.mineDensity).toBeCloseTo(1.0, 2);
    expect(mine.industrialCityBias).toBeGreaterThan(0.75);
    expect(ind.cityRadiusScale).toBeCloseTo(1.4, 2);
    expect(ind.spaceportBonus).toBe(2);
    expect(home.spaceportBonus).toBe(1);
    expect(res.cityRadiusScale).toBeCloseTo(0.6, 2);
    expect(res.domedSpawnBias).toBeGreaterThan(0.9);

    // Radii scale visibly by colony type on the exact same planet seed
    expect(cityRadiiForSite('Industrial Hub', 0, 123).suburbRadius).toBeGreaterThan(
      cityRadiiForSite('Research Station', 0, 123).suburbRadius * 1.8
    );

    // Spaceport bonus applies to Industrial Hub (+2) & Homeworld (+1)
    expect(computeSpaceportCount(6, 1_000_000_000, 'Industrial Hub')).toBe(3);
    expect(computeSpaceportCount(6, 1_000_000_000, 'Capital')).toBe(2);
    expect(computeSpaceportCount(6, 1_000_000_000, 'Colony')).toBe(1);

    // Species architecture deterministic resolution
    expect(resolveArchStyleId('humanoid', true, 42)).toBe(0);
    expect(resolveArchStyleId('synthetic', false, 42)).toBe(1);
    expect(resolveArchStyleId('plantoid', false, 42)).toBe(2);
    expect(resolveArchStyleId('fungoid', false, 42)).toBe(3);
    expect(resolveArchStyleId('aquatic', false, 42)).toBe(4);
    const g1 = resolveArchStyleId('humanoid', false, 12345);
    expect(g1).toBeGreaterThanOrEqual(5);
    expect(g1).toBeLessThanOrEqual(9);
    expect(resolveArchStyleId('humanoid', false, 12345)).toBe(g1);

    // Tech level normalization (0..1 and 1..10 scales)
    expect(normalizeColonyTechLevel(0.0)).toBe(0);
    expect(normalizeColonyTechLevel(1.0)).toBe(1);
    expect(normalizeColonyTechLevel(5.5)).toBeCloseTo(0.5, 2);
    expect(normalizeColonyTechLevel(10)).toBe(1);
    expect(normalizeColonyTechLevel(undefined, 'Research Station')).toBeGreaterThan(
      normalizeColonyTechLevel(undefined, 'Mining Outpost')
    );

    // Effective agri intensity reflects AgriWorld 2.4× boost and synthetic 0
    expect(computeEffectiveAgriIntensity(3e9, 'Agri-World', 'humanoid')).toBeGreaterThan(
      computeEffectiveAgriIntensity(3e9, 'Colony', 'humanoid') * 1.8
    );
    expect(computeEffectiveAgriIntensity(3e9, 'Agri-World', 'synthetic')).toBe(0);

    // Mine suitability ignores temp & moisture and triggers Rural Extraction / Mine on cold rocky ground
    let bestMineDir: [number, number, number] = [1, 0, 0];
    let bestMineSc = -1;
    for (let i = 0; i < 64; i++) {
      const a = i * 0.27;
      const len = Math.hypot(Math.cos(a), 0.25 * Math.sin(a), Math.sin(a));
      const d: [number, number, number] = [Math.cos(a) / len, (0.25 * Math.sin(a)) / len, Math.sin(a) / len];
      const sc = evalMineSuitabilityCpu(d, 0.35, 0.08, 1.0, 424242);
      if (sc > bestMineSc) { bestMineSc = sc; bestMineDir = d; }
    }
    expect(bestMineSc).toBeGreaterThan(0.36);

    const mineTel = applyCityBiomeToTelemetry(
      {
        lat: 0, lon: 0, elevationKm: 1.2, elevationMeters: 1200, temperatureK: 220, temperatureC: -53,
        pressureBar: 0.4, biome: 'Frozen Rock', biomeColor: '#8899aa', isOcean: false, featureName: 'Highlands',
      },
      bestMineDir,
      { elevation: 0.65, temperatureK: 220, moisture: 0.02, cloudDensity: 0.0 },
      BASE_PARAMS,
      BASE_PALETTE,
      [],
      'Mining Outpost',
      0.08,
      2_000_000_000
    );
    expect(mineTel.biome).toBe('Rural Extraction / Mine');
  });

  it('replaces Rural Agriculture with Solar Arrays (biomeId=7) for synthetic and cybernetic colonies', () => {
    expect(CITY_BIOME_SOLAR_ARRAY).toBe(7);
    expect(isSyntheticOrCybernetic('synthetic')).toBe(true);
    expect(isSyntheticOrCybernetic('humanoid', { isCybernetic: true })).toBe(true);
    expect(isSyntheticOrCybernetic('humanoid', { isSynthetic: true })).toBe(true);
    expect(isSyntheticOrCybernetic('humanoid')).toBe(false);

    const synthAgri = resolveColonyEconomyProfile('Agri-World', 'synthetic');
    const cyberCol = resolveColonyEconomyProfile('Colony', 'humanoid', { isCybernetic: true });
    expect(synthAgri.agriMultiplier).toBe(0);
    expect(synthAgri.solarMultiplier).toBeCloseTo(2.4, 2);
    expect(cyberCol.agriMultiplier).toBe(0);
    expect(cyberCol.solarMultiplier).toBeGreaterThan(1.0);

    // Signed rural intensity encoding: positive = agri, negative = solar
    expect(encodeRuralIntensity(3e9, 'Agri-World', 'humanoid')).toBeGreaterThan(0);
    expect(encodeRuralIntensity(3e9, 'Agri-World', 'synthetic')).toBeLessThan(0);
    expect(encodeRuralIntensity(3e9, 'Agri-World', 'humanoid', { isCybernetic: true })).toBeLessThan(0);
    expect(computeEffectiveSolarIntensity(3e9, 'Agri-World', 'humanoid')).toBe(0);
    expect(computeEffectiveSolarIntensity(3e9, 'Agri-World', 'synthetic')).toBeGreaterThan(1.8);

    // Solar suitability favors hot, dry, non-ice land and rejects freezing terrain
    const hotDry = evalSolarSuitabilityCpu([0.6, 0.1, 0.79], 335, 273.15, 0.08, 2.2, 424242);
    const coolWet = evalSolarSuitabilityCpu([0.6, 0.1, 0.79], 282, 273.15, 0.85, 2.2, 424242);
    const frozen = evalSolarSuitabilityCpu([0.6, 0.1, 0.79], 260, 273.15, 0.08, 2.2, 424242);
    expect(hotDry).toBeGreaterThan(coolWet * 2.0);
    expect(frozen).toBe(0);

    const desertTel = applyCityBiomeToTelemetry(
      {
        lat: 5, lon: 10, elevationKm: 0.4, elevationMeters: 400, temperatureK: 335, temperatureC: 62,
        pressureBar: 1.0, biome: 'Arid Desert', biomeColor: '#c2a266', isOcean: false, featureName: 'Substellar Basin',
      },
      [0.6, 0.1, 0.79],
      { elevation: 0.51, temperatureK: 335, moisture: 0.08, cloudDensity: 0.05 },
      BASE_PARAMS,
      BASE_PALETTE,
      [],
      'Agri-World',
      0.02,
      5_000_000_000,
      'synthetic'
    );
    expect(desertTel.biome).toBe('Solar Array');
  });

  it('generates deterministic unique city & spaceport names and bounded Zipf populations', () => {
    const usedA = new Set<string>();
    const namesA = Array.from({ length: 12 }, (_, i) =>
      generateCityName(424242, i, { isFloating: i % 3 === 0, isDomed: i % 4 === 1, usedNames: usedA })
    );
    const usedB = new Set<string>();
    const namesB = Array.from({ length: 12 }, (_, i) =>
      generateCityName(424242, i, { isFloating: i % 3 === 0, isDomed: i % 4 === 1, usedNames: usedB })
    );
    expect(namesA).toEqual(namesB);
    expect(new Set(namesA).size).toBe(12);
    expect(generateSpaceportName(namesA[0], 424242, 0)).toBe(generateSpaceportName(namesA[0], 424242, 0));
    expect(generateSpaceportName(namesA[0], 424242, 0).length).toBeGreaterThan(5);

    const mockSites: CityPoint[] = namesA.map((name, i) => ({
      dir: [1, 0, 0],
      lat: i,
      lon: i * 5,
      coreRadius: 0.004,
      suburbRadius: 0.015 - i * 0.0005,
      radiusRad: 0.015 - i * 0.0005,
      seed: i / 12,
      name,
    }));
    const pops = distributeCityPopulations(mockSites, 6_000_000_000, 'Capital', 424242);
    expect(pops).toHaveLength(12);
    expect(pops[0]).toBeGreaterThan(pops[5]);
    const total = pops.reduce((a, b) => a + b, 0);
    expect(total).toBeGreaterThan(0);
    expect(total).toBeLessThanOrEqual(6_000_000_000);

    expect(formatCityPopulation(2_410_000_000)).toBe('2.41B');
    expect(formatCityPopulation(482_000_000)).toBe('482M');
    expect(formatCityPopulation(12_600_000)).toBe('12.6M');
    expect(formatCityPopulation(840_000)).toBe('840K');
    expect(formatCityPopulation(42_500)).toBe('42.5K');
  });
});
