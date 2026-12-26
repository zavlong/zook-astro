import { describe, expect, it } from 'vitest';
import {
  MAX_COLONY_CITIES,
  applyCityBiomeToTelemetry,
  colonyDesignationToTypeIndex,
  computeColonyPressurizedMode,
  computeTargetCityCount,
  evalSingleCitySiteCpu,
  resolveColonyCityPlacementMode,
  sampleColonyCitySitesCpu,
  selectFlatNonIceCitySites,
  type CityCandidateTaps,
  type ColonyCitySite,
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

describe('planetCityField (discrete flat non-ice city sites)', () => {
  it('computes 1 city per billion people with minimum 1 and cap 32', () => {
    expect(computeTargetCityCount(12_000, 'Research Station', 1)).toBe(1);
    expect(computeTargetCityCount(450_000_000, 'Colony', 1)).toBe(1);
    expect(computeTargetCityCount(1_400_000_000, 'Colony', 1)).toBe(1);
    expect(computeTargetCityCount(5_600_000_000, 'Capital', 1)).toBe(6);
    expect(computeTargetCityCount(90_000_000_000, 'Capital', 1)).toBe(MAX_COLONY_CITIES);
    expect(computeTargetCityCount(undefined, 'Capital', 7)).toBeGreaterThanOrEqual(6);
    expect(computeTargetCityCount(undefined, 'Mining Outpost', 7)).toBe(1);
    expect(computeTargetCityCount(undefined, undefined, 7)).toBe(0);
  });

  it('rejects ice, ocean, steep slopes, and ocean-ice worlds during city selection', () => {
    const candidates: CityCandidateTaps[] = [
      // Ocean
      makeFlatCand([1, 0, 0], 0.35, 296),
      // Ice (below freezing + 8 K)
      makeFlatCand([0, 1, 0], 0.52, 275),
      // Steep cliff
      {
        dir: [0, 0, 1],
        samples: [
          makeTap(0.55, 298),
          makeTap(0.68, 298),
          makeTap(0.47, 298),
          makeTap(0.55, 298),
          makeTap(0.55, 298),
        ],
      },
      // Valid flat non-ice land
      makeFlatCand([-1, 0, 0], 0.53, 299),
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

  it('evaluates deterministic density centered on discrete city site and overrides biome telemetry', () => {
    const site: ColonyCitySite = {
      dir: [1, 0, 0],
      lat: 0,
      lon: 90,
      radiusRad: 0.03,
      seed: 0.5,
    };
    const core = evalSingleCitySiteCpu([1, 0, 0], site, 0, 424242);
    const far = evalSingleCitySiteCpu([-1, 0, 0], site, 0, 424242);
    expect(core.cityDensity).toBeCloseTo(1.0, 5);
    expect(far.cityDensity).toBe(0);
    expect(sampleColonyCitySitesCpu([1, 0, 0], [site], 424242).cityDensity).toBeCloseTo(1.0, 5);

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

    const cityTel = applyCityBiomeToTelemetry(
      baseTel,
      [1, 0, 0],
      makeTap(0.52, 295),
      BASE_PARAMS,
      BASE_PALETTE,
      [site],
      'Capital',
      0.02
    );
    expect(cityTel.biome).toBe('Colony Metropolis');
    expect(cityTel.featureName).toBe('Metropolitan Core');

    // Ice guard prevents city biome override even at site center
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

    // Slope guard prevents city biome override on cliffs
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

  it('supports floating pelagic cities on global ocean worlds and rejects frozen sea ice', () => {
    const oceanParams = { ...BASE_PARAMS, seaLevel: 1.25 };
    expect(resolveColonyCityPlacementMode(oceanParams, BASE_PALETTE)).toBe('floating-ocean');
    expect(
      resolveColonyCityPlacementMode(BASE_PARAMS, { ...BASE_PALETTE, isNoSurface: true })
    ).toBe('floating-cloud');
    expect(
      resolveColonyCityPlacementMode(
        { ...BASE_PARAMS, tectonicMode: PLANET_TECTONIC_MODE.OCEAN_ICE_SHELL },
        BASE_PALETTE
      )
    ).toBe('none');
    expect(resolveColonyCityPlacementMode(BASE_PARAMS, { ...BASE_PALETTE, isMolten: true })).toBe(
      'none'
    );
    expect(resolveColonyCityPlacementMode(BASE_PARAMS, BASE_PALETTE)).toBe('land');

    const oceanCands: CityCandidateTaps[] = [
      // Frozen sea ice -> rejected
      makeFlatCand([0, 1, 0], 0.5, 270),
      // Warm unfrozen ocean -> allowed
      makeFlatCand([1, 0, 0], 0.5, 298),
    ];
    const oceanSites = selectFlatNonIceCitySites(
      oceanCands,
      oceanParams,
      BASE_PALETTE,
      637_100,
      2,
      'Capital'
    );
    expect(oceanSites).toHaveLength(1);
    expect(oceanSites[0].dir[0]).toBe(1);

    const oceanTel = {
      lat: 0,
      lon: 90,
      elevationKm: -1.2,
      elevationMeters: -1200,
      temperatureK: 298,
      temperatureC: 25,
      pressureBar: 1.2,
      biome: 'Deep Ocean',
      biomeColor: '#004488',
      isOcean: true,
      featureName: 'Oceanic Basin',
    };
    const overOceanCity = applyCityBiomeToTelemetry(
      oceanTel,
      [1, 0, 0],
      makeTap(0.5, 298),
      oceanParams,
      BASE_PALETTE,
      oceanSites,
      'Capital'
    );
    expect(overOceanCity.biome).toBe('Floating Metropolis');
    expect(overOceanCity.isOcean).toBe(false);
    expect(overOceanCity.elevationMeters).toBe(3);

    const overFrozenOcean = applyCityBiomeToTelemetry(
      oceanTel,
      [1, 0, 0],
      makeTap(0.5, 270),
      oceanParams,
      BASE_PALETTE,
      oceanSites,
      'Capital'
    );
    expect(overFrozenOcean.biome).toBe('Deep Ocean');
  });

  it('supports floating aerostat cloud cities on gas/ice giants within mid-latitudes', () => {
    const gasPal = { ...BASE_PALETTE, isNoSurface: true, hasLiquid: false };
    const cloudCands: CityCandidateTaps[] = [
      // Polar vortex -> skipped
      makeFlatCand([0, 0.92, 0.39], 0.5, 160),
      // Equatorial cloud deck -> allowed
      makeFlatCand([0, 0.2, Math.sqrt(0.96)], 0.5, 160),
    ];
    const cloudSites = selectFlatNonIceCitySites(
      cloudCands,
      BASE_PARAMS,
      gasPal,
      700_000,
      2,
      'Capital'
    );
    expect(cloudSites).toHaveLength(1);
    expect(Math.abs(cloudSites[0].dir[1])).toBeLessThanOrEqual(0.76);

    const gasTel = {
      lat: 11.5,
      lon: 0,
      elevationKm: 0,
      elevationMeters: 0,
      temperatureK: 160,
      temperatureC: -113,
      pressureBar: 1.5,
      biome: 'Atmospheric Cloud Deck',
      biomeColor: '#ddddff',
      isOcean: false,
      featureName: 'Upper Troposphere',
    };
    const overCloudCity = applyCityBiomeToTelemetry(
      gasTel,
      cloudSites[0].dir,
      makeTap(0.5, 160),
      BASE_PARAMS,
      gasPal,
      cloudSites,
      'Capital'
    );
    expect(overCloudCity.biome).toBe('Cloud Metropolis');
    expect(overCloudCity.featureName).toBe('Aerostat Spire Deck');
  });
});
