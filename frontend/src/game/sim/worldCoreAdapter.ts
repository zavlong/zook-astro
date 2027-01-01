/**
 * Zook Astro: Early Space Age — Headless World Core Adapter
 *
 * Adapts Zook Astro's `RealisticStarSystemResult` data contracts directly into
 * game-ready `WorldBody` records without duplicating planetary physics schemas.
 * Uses pure World Core helpers (`computeHabitability`, `extractPlanetEnvFromBody`,
 * `deriveAtmosphereClassification`, `PRNG`).
 */

import { deriveAtmosphereClassification } from '../../core/astrophysics/atmosphereClassification';
import type {
  RealisticPlanetBody,
  RealisticStarSystemResult,
} from '../../core/data/starSystemData';
import {
  computeHabitability,
  extractPlanetEnvFromBody,
  resolveSpeciesHomeworldFromPhenotypeId,
} from '../../core/economy/habitability';
import { PRNG, seedFromId } from '../../core/generation/prng';
import { clamp } from '../../core/math/mathUtils';
import { keplerAngularSpeedRadPerMonth } from '../../sim/propulsion';
import type { RealisticMoon } from '../../types/astrophysics';
import type {
  AerostatSlot,
  DepositResourceKey,
  OrbitalSlot,
  OrbitalTier,
  WorldBody,
} from './types';
import { generateVoronoiCellsForBody } from './voronoiGen';

function makeEmptyMagneticField() {
  return {
    surfaceFieldGauss: 0.35,
    surfaceFieldMicroTesla: 35,
    magneticMomentEarth: 1,
    dynamoStatus: 'Active',
    hasActiveDynamo: true,
    coreState: 'Convective',
    magnetopauseRadiusRp: 10,
    bowShockRadiusRp: 14,
    shieldingEfficiencyPct: 92,
    radiationLevel: 'Minimal' as const,
    auroraDescription: 'Polar ovals',
    biosphereImplication: 'Shielded',
  };
}

/**
 * Deterministic Sol system encoded in Zook Astro's canonical `RealisticStarSystemResult`
 * schema. Temperatures/pressures anchor Act I (2000), Act II, and Pre-FTL lock thresholds.
 */
export function buildSolSystemModel(): RealisticStarSystemResult {
  const planets: RealisticPlanetBody[] = [
    {
      kind: 'planet',
      role: 'Mercury',
      a: 0.39,
      a_birth: 0.39,
      e: 0.205,
      incDeg: 7.0,
      omegaNodeDeg: 48.3,
      argPeriDeg: 29.1,
      migrationHistory: 'In-situ',
      massEarth: 0.055,
      massJup: 0.00017,
      radiusEarth: 0.383,
      densityGcm3: 5.43,
      gravityG: 0.38,
      rockFrac: 1.0,
      iceFrac: 0.0,
      gasFrac: 0.0,
      T_eq: 440,
      T_atm: 440,
      surfaceTempK: 465, // Polar zones sit inside Act II (<= 576 K)
      greenhouseK: 0,
      muMin: 40,
      albedo: 0.09,
      pressureBar: 0.0,
      sudarskyClass: null,
      planetClass: 'Barren Metal-Rich World',
      atmosphereType: 'Vacuum',
      gases: {},
      hydrosphere: null,
      rings: null,
      ringSystem: null,
      rocheLimitRp: 2.4,
      moons: [],
      orbitalPeriodDays: 88,
      rotationHours: 1407.6,
      spinState: '3:2 Resonance',
      axialTiltDeg: 0.03,
      magneticField: { ...makeEmptyMagneticField(), surfaceFieldGauss: 0.003, magnetopauseRadiusRp: 1.4, radiationLevel: 'Extreme', shieldingEfficiencyPct: 18 },
    },
    {
      kind: 'planet',
      role: 'Venus',
      a: 0.72,
      a_birth: 0.72,
      e: 0.007,
      incDeg: 3.39,
      omegaNodeDeg: 76.7,
      argPeriDeg: 54.9,
      migrationHistory: 'In-situ',
      massEarth: 0.815,
      massJup: 0.00256,
      radiusEarth: 0.949,
      densityGcm3: 5.24,
      gravityG: 0.9,
      rockFrac: 1.0,
      iceFrac: 0.0,
      gasFrac: 0.0,
      T_eq: 260,
      T_atm: 300,
      surfaceTempK: 737, // Surface permanently locked pre-FTL; ~1-bar cloud deck aerostat open in Act II
      greenhouseK: 477,
      muMin: 16,
      albedo: 0.75,
      pressureBar: 92.0,
      sudarskyClass: null,
      planetClass: 'Venusian Greenhouse World',
      atmosphereType: deriveAtmosphereClassification(92.0, { CO2: 0.965, N2: 0.035 }),
      gases: { CO2: 0.965, N2: 0.035 },
      hydrosphere: null,
      rings: null,
      ringSystem: null,
      rocheLimitRp: 2.4,
      moons: [],
      orbitalPeriodDays: 224.7,
      rotationHours: -5832,
      spinState: 'Retrograde',
      axialTiltDeg: 177.4,
      magneticField: { ...makeEmptyMagneticField(), hasActiveDynamo: false, surfaceFieldGauss: 0.0001, shieldingEfficiencyPct: 12, radiationLevel: 'Moderate' },
    },
    {
      kind: 'planet',
      role: 'Earth',
      a: 1.0,
      a_birth: 1.0,
      e: 0.017,
      incDeg: 0.0,
      omegaNodeDeg: 0,
      argPeriDeg: 102.9,
      migrationHistory: 'In-situ',
      massEarth: 1.0,
      massJup: 0.00315,
      radiusEarth: 1.0,
      densityGcm3: 5.51,
      gravityG: 1.0,
      rockFrac: 0.999,
      iceFrac: 0.001,
      gasFrac: 0.0,
      T_eq: 255,
      T_atm: 288,
      surfaceTempK: 288, // T_home
      greenhouseK: 33,
      muMin: 14,
      albedo: 0.3,
      pressureBar: 1.013, // P_home
      sudarskyClass: null,
      planetClass: 'Habitable Temperate World',
      atmosphereType: deriveAtmosphereClassification(1.013, { N2: 0.78, O2: 0.21, Ar: 0.01 }),
      gases: { N2: 0.78, O2: 0.21, Ar: 0.009, CO2: 0.0004, H2O: 0.01 },
      hydrosphere: { state: 'Liquid Ocean', solvent: 'H2O', coveragePct: 71, biosphere: 'Complex Biosphere', liqKm: 4, scKm: 0, iceKm: 0, siKm: 0 },
      rings: null,
      ringSystem: null,
      rocheLimitRp: 2.4,
      moons: [
        {
          id: 'sol-moon',
          name: 'Moon',
          moonClass: 'Barren Rocky Moon',
          origin: 'Giant Impact',
          a_Rp: 60.3,
          a_km: 384400,
          e: 0.055,
          incDeg: 5.14,
          periodDays: 27.3,
          massEarth: 0.0123,
          massLunar: 1.0,
          radiusEarth: 0.273,
          radiusKm: 1737,
          densityGcm3: 3.34,
          gravityG: 0.165,
          rockFrac: 0.98,
          iceFrac: 0.02,
          gasFrac: 0.0,
          albedo: 0.12,
          T_eq: 250,
          T_atm: 250,
          surfaceTempK: 250, // Inside Act I (192..432 K)
          greenhouseK: 0,
          tidalW: 0,
          tidalFluxWm2: 0,
          muMin: 60,
          pressureBar: 0.0,
          atmosphereType: 'Vacuum',
          gases: {},
          hydrosphere: null,
          retrograde: false,
          rotationHours: 655.7,
          spinState: 'Tidally Locked',
          axialTiltDeg: 1.54,
          customSurfaceMaps: {
            heightmapUrl: '/assets/planets/moon_heightmap.jpg',
            seaLevel: 0,
          },
          customPalette: {
            landLowHex: '#52555c',
            landHighHex: '#c4c7ce',
            iceHex: '#dbe4f0',
            atmoHex: '#8fa3bf',
          },
        },
      ],
      orbitalPeriodDays: 365.25,
      rotationHours: 23.93,
      spinState: 'Prograde',
      axialTiltDeg: 23.44,
      magneticField: makeEmptyMagneticField(),
      customSurfaceMaps: {
        heightmapUrl: '/assets/planets/earth_heightmap.jpg',
        seaLevel: 0.556,
      },
      customPalette: {
        oceanDeepHex: '#0a2b5c',
        oceanShallowHex: '#1b78a8',
        landLowHex: '#a38f68',
        landHighHex: '#6c635c',
        floraHex: '#2c6b38',
        iceHex: '#eef4fa',
        cloudHex: '#f5f8fc',
        atmoHex: '#5aaeff',
      },
    },
    {
      kind: 'planet',
      role: 'Mars',
      a: 1.52,
      a_birth: 1.52,
      e: 0.093,
      incDeg: 1.85,
      omegaNodeDeg: 49.6,
      argPeriDeg: 286.5,
      migrationHistory: 'In-situ',
      massEarth: 0.107,
      massJup: 0.00034,
      radiusEarth: 0.532,
      densityGcm3: 3.93,
      gravityG: 0.38,
      rockFrac: 0.95,
      iceFrac: 0.05,
      gasFrac: 0.0,
      T_eq: 210,
      T_atm: 215,
      surfaceTempK: 215, // Inside Act I (192..432 K)
      greenhouseK: 5,
      muMin: 28,
      albedo: 0.25,
      pressureBar: 0.006,
      sudarskyClass: null,
      planetClass: 'Cold Desert World',
      atmosphereType: deriveAtmosphereClassification(0.006, { CO2: 0.95, N2: 0.03, Ar: 0.02 }),
      gases: { CO2: 0.95, N2: 0.03, Ar: 0.02 },
      hydrosphere: null,
      rings: null,
      ringSystem: null,
      rocheLimitRp: 2.4,
      moons: [],
      orbitalPeriodDays: 687,
      rotationHours: 24.62,
      spinState: 'Prograde',
      axialTiltDeg: 25.19,
      magneticField: { ...makeEmptyMagneticField(), hasActiveDynamo: false, surfaceFieldGauss: 0.001, shieldingEfficiencyPct: 10, radiationLevel: 'High' },
      customSurfaceMaps: {
        heightmapUrl: '/assets/planets/mars_heightmap.jpg',
        seaLevel: 0,
      },
      customPalette: {
        landLowHex: '#8b4328',
        landHighHex: '#d57e4d',
        iceHex: '#f0f3f7',
        cloudHex: '#f2d9c2',
        atmoHex: '#e28d5b',
      },
    },
    {
      kind: 'planet',
      role: 'Ceres',
      a: 2.77,
      a_birth: 2.77,
      e: 0.076,
      incDeg: 10.6,
      omegaNodeDeg: 80.3,
      argPeriDeg: 73.6,
      migrationHistory: 'Main Belt Dwarf',
      massEarth: 0.00016,
      massJup: 0.0000005,
      radiusEarth: 0.074,
      densityGcm3: 2.16,
      gravityG: 0.029,
      rockFrac: 0.72,
      iceFrac: 0.28,
      gasFrac: 0.0,
      T_eq: 167,
      T_atm: 167,
      surfaceTempK: 167, // Opens in Act II (96..576 K)
      greenhouseK: 0,
      muMin: 80,
      albedo: 0.09,
      pressureBar: 0.0,
      sudarskyClass: null,
      planetClass: 'Belt Dwarf Planet',
      atmosphereType: 'Vacuum',
      gases: {},
      hydrosphere: null,
      rings: null,
      ringSystem: null,
      rocheLimitRp: 2.4,
      moons: [],
      orbitalPeriodDays: 1681,
      rotationHours: 9.07,
      spinState: 'Prograde',
      axialTiltDeg: 4.0,
      magneticField: { ...makeEmptyMagneticField(), hasActiveDynamo: false, surfaceFieldGauss: 0, shieldingEfficiencyPct: 0, radiationLevel: 'High' },
    },
    {
      kind: 'planet',
      role: 'Jupiter',
      a: 5.2,
      a_birth: 5.2,
      e: 0.049,
      incDeg: 1.3,
      omegaNodeDeg: 100.5,
      argPeriDeg: 273.9,
      migrationHistory: 'Grand Tack',
      massEarth: 317.8,
      massJup: 1.0,
      radiusEarth: 11.2,
      densityGcm3: 1.33,
      gravityG: 2.53,
      rockFrac: 0.04,
      iceFrac: 0.06,
      gasFrac: 0.9,
      T_eq: 110,
      T_atm: 165,
      surfaceTempK: 165,
      greenhouseK: 0,
      muMin: 1,
      albedo: 0.5,
      pressureBar: 1000,
      sudarskyClass: 'I',
      planetClass: 'Gas Giant',
      atmosphereType: deriveAtmosphereClassification(1000, { H2: 0.89, He: 0.1 }, true),
      gases: { H2: 0.89, He: 0.1, CH4: 0.003, NH3: 0.002 },
      hydrosphere: null,
      rings: 'Faint Dust Ring',
      ringSystem: null,
      rocheLimitRp: 2.4,
      moons: [
        {
          id: 'sol-io',
          name: 'Io',
          moonClass: 'Volcanic Io-Type Moon',
          origin: 'Regular',
          a_Rp: 5.9,
          a_km: 421700,
          e: 0.004,
          incDeg: 0.05,
          periodDays: 1.77,
          massEarth: 0.015,
          massLunar: 1.21,
          radiusEarth: 0.286,
          radiusKm: 1821,
          densityGcm3: 3.53,
          gravityG: 0.183,
          rockFrac: 1.0,
          iceFrac: 0.0,
          gasFrac: 0.0,
          albedo: 0.63,
          T_eq: 110,
          T_atm: 130,
          surfaceTempK: 680, // Molten pre-FTL lock
          greenhouseK: 0,
          tidalW: 1e14,
          tidalFluxWm2: 2.5,
          muMin: 36,
          pressureBar: 0.0,
          atmosphereType: 'Sulfur Trace',
          gases: { SO2: 0.99 },
          hydrosphere: { state: 'Silicate Magma Crust', solvent: 'Magma', coveragePct: 35, liqKm: 1, scKm: 0, iceKm: 0, siKm: 0 },
          retrograde: false,
          rotationHours: 42.5,
          spinState: 'Tidally Locked',
          axialTiltDeg: 0.05,
        },
        {
          id: 'sol-europa',
          name: 'Europa',
          moonClass: 'Europa Icy Ocean Moon',
          origin: 'Regular',
          a_Rp: 9.4,
          a_km: 671100,
          e: 0.009,
          incDeg: 0.47,
          periodDays: 3.55,
          massEarth: 0.008,
          massLunar: 0.65,
          radiusEarth: 0.245,
          radiusKm: 1561,
          densityGcm3: 3.01,
          gravityG: 0.134,
          rockFrac: 0.65,
          iceFrac: 0.35,
          gasFrac: 0.0,
          albedo: 0.67,
          T_eq: 102,
          T_atm: 102,
          surfaceTempK: 102, // Act II open (96..576 K)
          greenhouseK: 0,
          tidalW: 1e12,
          tidalFluxWm2: 0.05,
          muMin: 32,
          pressureBar: 0.0,
          atmosphereType: 'Vacuum',
          gases: {},
          hydrosphere: { state: 'Subsurface Brine Ocean', solvent: 'H2O', coveragePct: 100, liqKm: 100, scKm: 0, iceKm: 20, siKm: 0 },
          retrograde: false,
          rotationHours: 85.2,
          spinState: 'Tidally Locked',
          axialTiltDeg: 0.1,
        },
        {
          id: 'sol-ganymede',
          name: 'Ganymede',
          moonClass: 'Icy Giant Moon',
          origin: 'Regular',
          a_Rp: 15.0,
          a_km: 1070400,
          e: 0.001,
          incDeg: 0.2,
          periodDays: 7.15,
          massEarth: 0.025,
          massLunar: 2.02,
          radiusEarth: 0.413,
          radiusKm: 2634,
          densityGcm3: 1.94,
          gravityG: 0.146,
          rockFrac: 0.5,
          iceFrac: 0.5,
          gasFrac: 0.0,
          albedo: 0.43,
          T_eq: 110,
          T_atm: 110,
          surfaceTempK: 110, // Act II open
          greenhouseK: 0,
          tidalW: 5e11,
          tidalFluxWm2: 0.01,
          muMin: 28,
          pressureBar: 0.0,
          atmosphereType: 'Vacuum',
          gases: {},
          hydrosphere: null,
          retrograde: false,
          rotationHours: 171.7,
          spinState: 'Tidally Locked',
          axialTiltDeg: 0.2,
        },
      ],
      orbitalPeriodDays: 4332,
      rotationHours: 9.93,
      spinState: 'Prograde',
      axialTiltDeg: 3.13,
      magneticField: { ...makeEmptyMagneticField(), surfaceFieldGauss: 4.2, radiationLevel: 'Extreme' },
    },
    {
      kind: 'planet',
      role: 'Saturn',
      a: 9.54,
      a_birth: 9.54,
      e: 0.057,
      incDeg: 2.49,
      omegaNodeDeg: 113.7,
      argPeriDeg: 339.4,
      migrationHistory: 'Outward',
      massEarth: 95.16,
      massJup: 0.299,
      radiusEarth: 9.45,
      densityGcm3: 0.69,
      gravityG: 1.07,
      rockFrac: 0.08,
      iceFrac: 0.12,
      gasFrac: 0.8,
      T_eq: 81,
      T_atm: 134,
      surfaceTempK: 134,
      greenhouseK: 0,
      muMin: 2,
      albedo: 0.49,
      pressureBar: 1000,
      sudarskyClass: 'I',
      planetClass: 'Ringed Gas Giant',
      atmosphereType: deriveAtmosphereClassification(1000, { H2: 0.96, He: 0.03 }, true),
      gases: { H2: 0.96, He: 0.03, CH4: 0.004 },
      hydrosphere: null,
      rings: 'Main Water-Ice Rings',
      ringSystem: {
        ringClass: 'Icy Giant Ring',
        innerRadiusRp: 1.24,
        outerRadiusRp: 2.3,
        innerRadiusKm: 74500,
        outerRadiusKm: 138000,
        massLunar: 0.0002,
        massTt: 15,
        rockFrac: 0.05,
        iceFrac: 0.93,
        metalFrac: 0.02,
        compositionLabel: '93% Water Ice',
        opticalDepth: 0.8,
      },
      rocheLimitRp: 2.4,
      moons: [
        {
          id: 'sol-titan',
          name: 'Titan',
          moonClass: 'Titan Hydrocarbon Moon',
          origin: 'Regular',
          a_Rp: 20.3,
          a_km: 1221870,
          e: 0.029,
          incDeg: 0.35,
          periodDays: 15.95,
          massEarth: 0.0225,
          massLunar: 1.83,
          radiusEarth: 0.404,
          radiusKm: 2575,
          densityGcm3: 1.88,
          gravityG: 0.138,
          rockFrac: 0.55,
          iceFrac: 0.45,
          gasFrac: 0.0,
          albedo: 0.22,
          T_eq: 82,
          T_atm: 94,
          surfaceTempK: 98, // Act II open (96..576 K)
          greenhouseK: 16,
          tidalW: 1e11,
          tidalFluxWm2: 0.002,
          muMin: 18,
          pressureBar: 1.45,
          atmosphereType: deriveAtmosphereClassification(1.45, { N2: 0.95, CH4: 0.05 }),
          gases: { N2: 0.95, CH4: 0.05 },
          hydrosphere: { state: 'Methane Seas', solvent: 'CH4-C2H6', coveragePct: 18, liqKm: 0.2, scKm: 0, iceKm: 80, siKm: 0 },
          retrograde: false,
          rotationHours: 382.7,
          spinState: 'Tidally Locked',
          axialTiltDeg: 0.3,
        },
        {
          id: 'sol-enceladus',
          name: 'Enceladus',
          moonClass: 'Europa Icy Plume Moon',
          origin: 'Regular',
          a_Rp: 3.95,
          a_km: 238000,
          e: 0.005,
          incDeg: 0.02,
          periodDays: 1.37,
          massEarth: 0.000018,
          massLunar: 0.0015,
          radiusEarth: 0.04,
          radiusKm: 252,
          densityGcm3: 1.61,
          gravityG: 0.011,
          rockFrac: 0.58,
          iceFrac: 0.42,
          gasFrac: 0.0,
          albedo: 0.81,
          T_eq: 75,
          T_atm: 75,
          surfaceTempK: 97, // Act II open near cryo-vent zones
          greenhouseK: 0,
          tidalW: 5e10,
          tidalFluxWm2: 0.04,
          muMin: 40,
          pressureBar: 0.0,
          atmosphereType: 'Cryo-Plumes',
          gases: { H2O: 0.9 },
          hydrosphere: { state: 'Subsurface Ocean', solvent: 'H2O', coveragePct: 100, liqKm: 30, scKm: 0, iceKm: 20, siKm: 0 },
          retrograde: false,
          rotationHours: 32.9,
          spinState: 'Tidally Locked',
          axialTiltDeg: 0,
        },
      ],
      orbitalPeriodDays: 10759,
      rotationHours: 10.7,
      spinState: 'Prograde',
      axialTiltDeg: 26.73,
      magneticField: { ...makeEmptyMagneticField(), surfaceFieldGauss: 0.21, radiationLevel: 'Moderate' },
    },
    {
      kind: 'planet',
      role: 'Uranus',
      a: 19.2,
      a_birth: 19.2,
      e: 0.047,
      incDeg: 0.77,
      omegaNodeDeg: 74.0,
      argPeriDeg: 97.0,
      migrationHistory: 'Outward',
      massEarth: 14.54,
      massJup: 0.046,
      radiusEarth: 4.01,
      densityGcm3: 1.27,
      gravityG: 0.89,
      rockFrac: 0.2,
      iceFrac: 0.62,
      gasFrac: 0.18,
      T_eq: 58,
      T_atm: 76,
      surfaceTempK: 76,
      greenhouseK: 0,
      muMin: 2,
      albedo: 0.48,
      pressureBar: 1000,
      sudarskyClass: 'I',
      planetClass: 'Ice Giant',
      atmosphereType: deriveAtmosphereClassification(1000, { H2: 0.83, He: 0.15, CH4: 0.02 }, true),
      gases: { H2: 0.83, He: 0.15, CH4: 0.02, CH4_NH3_H2O: 0.02 },
      hydrosphere: null,
      rings: 'Narrow Dark Rings',
      ringSystem: null,
      rocheLimitRp: 2.4,
      moons: [],
      orbitalPeriodDays: 30688,
      rotationHours: -17.24,
      spinState: 'Retrograde',
      axialTiltDeg: 97.77,
      magneticField: { ...makeEmptyMagneticField(), surfaceFieldGauss: 0.23, radiationLevel: 'Moderate' },
    },
    {
      kind: 'planet',
      role: 'Neptune',
      a: 30.1,
      a_birth: 30.1,
      e: 0.009,
      incDeg: 1.77,
      omegaNodeDeg: 131.8,
      argPeriDeg: 273.2,
      migrationHistory: 'Outward',
      massEarth: 17.15,
      massJup: 0.054,
      radiusEarth: 3.88,
      densityGcm3: 1.64,
      gravityG: 1.14,
      rockFrac: 0.22,
      iceFrac: 0.6,
      gasFrac: 0.18,
      T_eq: 46,
      T_atm: 72,
      surfaceTempK: 72,
      greenhouseK: 0,
      muMin: 2,
      albedo: 0.41,
      pressureBar: 1000,
      sudarskyClass: 'I',
      planetClass: 'Ice Giant',
      atmosphereType: deriveAtmosphereClassification(1000, { H2: 0.8, He: 0.19, CH4: 0.015 }, true),
      gases: { H2: 0.8, He: 0.19, CH4: 0.015, CH4_NH3_H2O: 0.015 },
      hydrosphere: null,
      rings: null,
      ringSystem: null,
      rocheLimitRp: 2.4,
      moons: [],
      orbitalPeriodDays: 60182,
      rotationHours: 16.11,
      spinState: 'Prograde',
      axialTiltDeg: 28.32,
      magneticField: { ...makeEmptyMagneticField(), surfaceFieldGauss: 0.14, radiationLevel: 'Moderate' },
    },
    {
      kind: 'planet',
      role: 'Pluto',
      a: 39.5,
      a_birth: 39.5,
      e: 0.249,
      incDeg: 17.16,
      omegaNodeDeg: 110.3,
      argPeriDeg: 113.8,
      migrationHistory: 'Kuiper Resonant',
      massEarth: 0.0022,
      massJup: 0.000007,
      radiusEarth: 0.186,
      densityGcm3: 1.85,
      gravityG: 0.063,
      rockFrac: 0.68,
      iceFrac: 0.32,
      gasFrac: 0.0,
      T_eq: 44,
      T_atm: 44,
      surfaceTempK: 44, // Below 1/3 T_home (96 K) -> Orbital Frontier outpost pre-FTL
      greenhouseK: 0,
      muMin: 28,
      albedo: 0.52,
      pressureBar: 0.00001,
      sudarskyClass: null,
      planetClass: 'Kuiper Frozen Dwarf',
      atmosphereType: 'Thin N2-CH4 Exosphere',
      gases: { N2: 0.99, CH4: 0.01 },
      hydrosphere: null,
      rings: null,
      ringSystem: null,
      rocheLimitRp: 2.4,
      moons: [],
      orbitalPeriodDays: 90560,
      rotationHours: -153.3,
      spinState: 'Retrograde',
      axialTiltDeg: 122.5,
      magneticField: { ...makeEmptyMagneticField(), hasActiveDynamo: false, surfaceFieldGauss: 0, shieldingEfficiencyPct: 0, radiationLevel: 'Minimal' },
    },
  ];

  return {
    roll: 1,
    step1: {
      sysMass: 1.0,
      age: 4.6,
      feh: 0.0,
      forcedMult: '1',
      name: 'Sol',
      seed: 2000,
    },
    hierarchy: {
      archName: 'Single Star',
      stars: [
        {
          label: 'A',
          category: 'Main Sequence',
          mass: 1.0,
          lum: 1.0,
          lumNum: 1.0,
          radius: 1.0,
          Teff: 5778,
          logg: 4.44,
          tau: 10.0,
          spectralType: 'G2V',
          colorHex: '#fff2cc',
        },
      ],
      splits: [],
      zones: [],
    },
    zones: [
      {
        title: 'Star A Planetary System',
        mass: 1.0,
        lum: 1.0,
        a_in: 0.25,
        a_out: 45,
        a_snow: 2.7,
        archetype: 'A',
        probs: { A: 1, B: 0, C: 0, D: 0 },
        diskMassEarth: 450,
        bodies: planets,
        starTeff: 5778,
        starSpectralType: 'G2V',
        starLabel: 'A',
        starColorHex: '#fff2cc',
      },
    ],
    seedUsed: 2000,
  };
}

function classifyOrbitalTier(orbitAU: number, homeAU: number): OrbitalTier {
  const rel = orbitAU / Math.max(0.05, homeAU);
  if (rel < 0.85) return 'inner';
  if (rel <= 1.85) return 'home';
  if (rel <= 3.6) return 'belt';
  if (rel <= 33) return 'gas_giants';
  return 'kuiper';
}

function pickBodyColor(name: string, p: RealisticPlanetBody, moon?: RealisticMoon): string {
  const key = (moon?.name ?? name).toLowerCase();
  if (key === 'earth') return '#3b82f6';
  if (key === 'moon') return '#cbd5e1';
  if (key === 'mars') return '#d97742';
  if (key === 'venus') return '#e5c158';
  if (key === 'mercury') return '#9ca3af';
  if (key === 'ceres') return '#a8a29e';
  if (key === 'jupiter') return '#d8a46c';
  if (key === 'io') return '#facc15';
  if (key === 'europa') return '#bae6fd';
  if (key === 'ganymede') return '#a3a3a3';
  if (key === 'saturn') return '#e6cc8c';
  if (key === 'titan') return '#f59e0b';
  if (key === 'enceladus') return '#e0f2fe';
  if (key === 'uranus') return '#67e8f9';
  if (key === 'neptune') return '#60a5fa';
  if (key === 'pluto') return '#c4b5fd';
  if (moon) return moon.iceFrac > 0.3 ? '#93c5fd' : '#cbd5e1';
  if (p.gasFrac >= 0.15) return '#d8b468';
  if (p.iceFrac >= 0.3) return '#67e8f9';
  return '#d97706';
}

function makeDepositRichness(
  name: string,
  tier: OrbitalTier,
  rockFrac: number,
  iceFrac: number,
  gasFrac: number,
  densityGcm3: number,
  isHomeworld: boolean
): Record<DepositResourceKey, number> {
  if (isHomeworld) {
    return {
      water: 1.0,
      ammonia: 1.0,
      oxygen: 1.2,
      gas: 0.12, // Earth holds virtually zero primordial H2/He
      organics: 1.0,
      silicates: 1.2,
      metals: 1.1,
      actinides: 1.0,
      lanthanides: 1.0,
      nobleGases: 0.9,
    };
  }
  const key = name.toLowerCase();
  if (key === 'mercury') {
    return {
      water: 0.12,
      ammonia: 0.04,
      oxygen: 0.12,
      gas: 0.02,
      organics: 0.04,
      silicates: 1.4,
      metals: 2.2,
      actinides: 0.45,
      lanthanides: 1.5,
      nobleGases: 0.08,
    };
  }
  const base: Record<DepositResourceKey, number> = {
    water: clamp(
      key === 'moon'
        ? 0.45
        : iceFrac * 2.4 + (tier === 'kuiper' ? 1.0 : tier === 'belt' ? 0.5 : 0.15),
      0.1,
      2.5
    ),
    ammonia: clamp(
      key === 'titan'
        ? 1.6
        : gasFrac >= 0.15
          ? 1.4
          : tier === 'kuiper'
            ? 1.6
            : key === 'moon'
              ? 0.15
              : key === 'mars'
                ? 0.3
                : iceFrac * 1.4 + 0.25,
      0.1,
      2.2
    ),
    oxygen: clamp(
      key === 'venus'
        ? 1.1
        : key === 'moon'
          ? 0.2
          : key === 'mars'
            ? 0.55
            : iceFrac >= 0.25
              ? 1.0
              : rockFrac * 0.65,
      0.1,
      2.0
    ),
    // Strictly Hydrogen & Helium (high only on gas/ice giants!)
    gas: clamp(gasFrac * 2.4, 0.04, 2.5),
    // Hydrocarbons (methane/ethane on Titan, organics on outer worlds)
    organics: clamp(key === 'titan' ? 2.0 : key === 'mars' ? 0.45 : iceFrac * 0.55, 0.05, 2.2),
    silicates: clamp(rockFrac * 1.4, 0.05, 2.2),
    metals: clamp((densityGcm3 / 4.2) * rockFrac * 1.5, 0.05, 2.4),
    actinides: clamp(tier === 'belt' ? 1.6 : tier === 'kuiper' ? 1.9 : key === 'moon' || key === 'mars' ? 0.75 : key === 'io' ? 1.7 : 0.35, 0.1, 2.4),
    lanthanides: clamp(tier === 'belt' ? 1.9 : tier === 'inner' ? 1.5 : key === 'mars' ? 1.15 : key === 'moon' ? 0.85 : 0.4, 0.1, 2.4),
    nobleGases: clamp(gasFrac > 0.1 ? 2.1 : key === 'venus' ? 1.4 : key === 'moon' ? 0.95 : tier === 'kuiper' ? 2.2 : 0.3, 0.1, 2.5),
  };
  return Object.fromEntries(
    Object.entries(base).map(([k, v]) => [k, Math.round(v * 100) / 100])
  ) as Record<DepositResourceKey, number>;
}

function createOrbitalSlots(cap: number): OrbitalSlot[] {
  return Array.from({ length: cap }, (_, slotIndex) => ({
    slotIndex,
    ownerFactionId: null,
    module: null,
    construction: null,
  }));
}

function createAerostatSlots(cap: number): AerostatSlot[] {
  return Array.from({ length: cap }, (_, slotIndex) => ({
    slotIndex,
    ownerFactionId: null,
    module: null,
    construction: null,
  }));
}

export function adaptStarSystemToGameWorld(
  sys: RealisticStarSystemResult,
  seed: number
): {
  systemName: string;
  homeworldId: string;
  homeworldTempK: number;
  homeworldPressureBar: number;
  bodies: WorldBody[];
} {
  const rng = new PRNG(seedFromId(`${seed}:orbits`));
  const indexedPlanets: Array<{ planet: RealisticPlanetBody; zoneIdx: number; bodyIdx: number }> = [];
  for (let zi = 0; zi < sys.zones.length; zi++) {
    const z = sys.zones[zi];
    for (let bi = 0; bi < z.bodies.length; bi++) {
      const b = z.bodies[bi];
      if (b.kind === 'planet') {
        indexedPlanets.push({ planet: b, zoneIdx: zi, bodyIdx: bi });
      }
    }
  }

  // Pick Earth or the most habitable rocky world as the homeworld.
  const homePlanet =
    indexedPlanets.find((x) => (x.planet.role || '').toLowerCase() === 'earth')?.planet ??
    indexedPlanets.find(
      (x) => x.planet.planetClass.toLowerCase().includes('habitable') && x.planet.gasFrac < 0.05
    )?.planet ??
    indexedPlanets[0].planet;

  const homeEnv = extractPlanetEnvFromBody(homePlanet);
  const speciesProfile = resolveSpeciesHomeworldFromPhenotypeId('humanoid', homeEnv);
  const homeTempK = Math.round(homePlanet.surfaceTempK || 288);
  const homePressureBar = homePlanet.pressureBar ?? 1.013;
  const homeAU = homePlanet.a || 1.0;
  const starMassSolar = sys.hierarchy?.stars?.[0]?.mass || 1.0;

  const bodies: WorldBody[] = [];

  for (let i = 0; i < indexedPlanets.length; i++) {
    const { planet: p, zoneIdx, bodyIdx } = indexedPlanets[i];
    const pName = p.role || `Planet ${i + 1}`;
    const pId = `body-${pName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
    const isHomeworld = p === homePlanet;
    const isGasOrIceGiant =
      p.gasFrac >= 0.15 ||
      p.planetClass.toLowerCase().includes('gas giant') ||
      p.planetClass.toLowerCase().includes('ice giant');
    const pressureBar = isGasOrIceGiant ? 1000 : p.pressureBar ?? 0;
    const surfaceTempK = Math.round(p.surfaceTempK || p.T_eq || 200);
    const isMolten =
      !isGasOrIceGiant &&
      (surfaceTempK >= 650 && pressureBar < 20 || p.planetClass.toLowerCase().includes('molten') || p.planetClass.toLowerCase().includes('lava'));
    const hasAerostatSweetSpot = isGasOrIceGiant || (!isMolten && pressureBar >= 20);
    const aerostatSlotCap = hasAerostatSweetSpot
      ? pName.toLowerCase() === 'venus' || pName.toLowerCase() === 'jupiter' || pName.toLowerCase() === 'saturn'
        ? 3
        : 2
      : 0;
    const orbitalTier = classifyOrbitalTier(p.a, homeAU);
    const orbitalSlotCap = isHomeworld ? 4 : isGasOrIceGiant ? 3 : orbitalTier === 'kuiper' ? 3 : 2;
    const kind: WorldBody['kind'] = p.planetClass.toLowerCase().includes('belt dwarf')
      ? 'belt_dwarf'
      : 'planet';
    const depositRichness = makeDepositRichness(
      pName,
      orbitalTier,
      p.rockFrac ?? 0.7,
      p.iceFrac ?? 0.1,
      p.gasFrac ?? 0,
      p.densityGcm3 ?? 4.0,
      isHomeworld
    );
    const env = extractPlanetEnvFromBody(p);
    const baseHabitability = Math.round(computeHabitability(env, speciesProfile) * 100) / 100;
    const orbitSpeedRadPerMonth = keplerAngularSpeedRadPerMonth(p.a, starMassSolar);
    const orbitAngleRad = isHomeworld ? 0.65 : rng.next() * Math.PI * 2;
    const orbitEcc = Math.max(0, Math.min(0.65, p.e || 0));
    const orbitIncDeg = Math.max(-25, Math.min(25, p.incDeg || 0));
    const orbitOmegaNodeDeg = p.omegaNodeDeg ?? rng.next() * 360;
    const orbitArgPeriDeg = p.argPeriDeg ?? rng.next() * 360;

    const body: WorldBody = {
      id: pId,
      name: pName,
      kind,
      orbitalTier,
      sourceZoneIdx: zoneIdx,
      sourceBodyIdx: bodyIdx,
      orbitAU: p.a,
      orbitAngleRad,
      orbitSpeedRadPerMonth,
      orbitEcc,
      orbitIncDeg,
      orbitOmegaNodeDeg,
      orbitArgPeriDeg,
      surfaceTempK,
      pressureBar,
      gravityG: p.gravityG ?? 1.0,
      radiusEarth: p.radiusEarth ?? 1.0,
      densityGcm3: p.densityGcm3 ?? 4.0,
      rockFrac: p.rockFrac ?? 0.7,
      iceFrac: p.iceFrac ?? 0.1,
      gasFrac: p.gasFrac ?? 0.0,
      gases: p.gases ?? {},
      atmosphereType: p.atmosphereType || 'Vacuum',
      planetClass: p.planetClass || 'Terrestrial',
      colorHex: pickBodyColor(pName, p),
      hasRings: Boolean(p.ringSystem || p.rings),
      isHomeworld,
      isMolten,
      isGasOrIceGiant,
      hasAerostatSweetSpot,
      aerostatSlotCap,
      orbitalSlotCap,
      depositRichness,
      baseHabitability,
      voronoiCells: [],
      aerostatSlots: createAerostatSlots(aerostatSlotCap),
      orbitalZone: {
        bodyId: pId,
        slots: createOrbitalSlots(orbitalSlotCap),
        controlShares: {},
      },
    };

    if (!isGasOrIceGiant) {
      body.voronoiCells = generateVoronoiCellsForBody(body, seed);
    }

    bodies.push(body);

    // Adapt notable moons.
    for (let mIdx = 0; mIdx < p.moons.length; mIdx++) {
      const m = p.moons[mIdx];
      const mId = `body-${m.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
      const mTempK = Math.round(m.surfaceTempK || m.T_eq || 150);
      const mPress = m.pressureBar ?? 0;
      const mIsMolten =
        m.moonClass.toLowerCase().includes('volcanic') ||
        m.hydrosphere?.solvent?.toLowerCase() === 'magma' ||
        mTempK >= 650;
      const mDeposits = makeDepositRichness(
        m.name,
        orbitalTier,
        m.rockFrac ?? 0.7,
        m.iceFrac ?? 0.3,
        0,
        m.densityGcm3 ?? 2.5,
        false
      );
      const mEnv = extractPlanetEnvFromBody(p, m);
      const mHab = Math.round(computeHabitability(mEnv, speciesProfile) * 100) / 100;
      const moonBody: WorldBody = {
        id: mId,
        name: m.name,
        parentId: pId,
        kind: 'moon',
        orbitalTier,
        sourceZoneIdx: zoneIdx,
        sourceBodyIdx: bodyIdx,
        sourceMoonIdx: mIdx,
        orbitAU: p.a,
        orbitAngleRad: (mIdx / Math.max(1, p.moons.length)) * Math.PI * 2 + 0.5,
        orbitSpeedRadPerMonth: 0.28 + mIdx * 0.08,
        surfaceTempK: mTempK,
        pressureBar: mPress,
        gravityG: m.gravityG ?? 0.14,
        radiusEarth: m.radiusEarth ?? 0.25,
        densityGcm3: m.densityGcm3 ?? 2.5,
        rockFrac: m.rockFrac ?? 0.65,
        iceFrac: m.iceFrac ?? 0.35,
        gasFrac: 0,
        gases: m.gases ?? {},
        atmosphereType: m.atmosphereType || 'Vacuum',
        planetClass: m.moonClass || 'Moon',
        colorHex: pickBodyColor(m.name, p, m),
        hasRings: false,
        isHomeworld: false,
        isMolten: mIsMolten,
        isGasOrIceGiant: false,
        hasAerostatSweetSpot: false,
        aerostatSlotCap: 0,
        orbitalSlotCap: 2,
        depositRichness: mDeposits,
        baseHabitability: mHab,
        voronoiCells: [],
        aerostatSlots: [],
        orbitalZone: {
          bodyId: mId,
          slots: createOrbitalSlots(2),
          controlShares: {},
        },
      };
      moonBody.voronoiCells = generateVoronoiCellsForBody(moonBody, seed, 10);
      bodies.push(moonBody);
    }
  }

  return {
    systemName: sys.step1.name || 'Sol',
    homeworldId: `body-${(homePlanet.role || 'earth').toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
    homeworldTempK: homeTempK,
    homeworldPressureBar: homePressureBar,
    bodies,
  };
}
