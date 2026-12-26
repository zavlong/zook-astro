import { describe, expect, it } from 'vitest';
import {
  MAX_COLONY_CITIES,
  applyCityBiomeToTelemetry,
  colonyDesignationToTypeIndex,
  computeColonyPressurizedMode,
  computeTargetCityCount,
  evalSingleCitySiteCpu,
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
});
