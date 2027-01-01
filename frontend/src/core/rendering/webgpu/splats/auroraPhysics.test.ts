import { describe, expect, it } from 'vitest';
import {
  buildPresetMagneticField,
  computeAuroralOvalLatDeg,
  computeGroundAuroraLight,
  deriveAuroraSpectrumFromGases,
  deriveMagnetosphericAurora,
} from './auroraPhysics';
import type { PlanetParams } from '../planetGen/planetParams';
import type { PlanetVisualPalette } from '../planetGen/planetParamsBuilder';
import type { RealisticPlanetBody } from '../../../data/starSystemData';

const baseParams: PlanetParams = {
  planetSeed: 42,
  seaLevel: 0.5,
  ridgeStrength: 1,
  craterDensity: 0.1,
  tectonicMode: 0,
  eqTemp: 288,
  gravity: 1,
  rotationBands: 4,
  cloudCoverage: 0.4,
  surfacePressureBar: 1.0,
} as unknown as PlanetParams;

const terrPalette: PlanetVisualPalette = {
  atmosphereOpacity: 0.6,
  isNoSurface: false,
  isMolten: false,
} as unknown as PlanetVisualPalette;

const gasPalette: PlanetVisualPalette = {
  atmosphereOpacity: 1.0,
  isNoSurface: true,
  isMolten: false,
} as unknown as PlanetVisualPalette;

describe('auroraPhysics', () => {
  it('computes open-closed dipole L-shell auroral oval latitude from magnetopause radius', () => {
    expect(computeAuroralOvalLatDeg(9.8)).toBeCloseTo(71.4, 0);
    expect(computeAuroralOvalLatDeg(3.8)).toBeCloseTo(59.1, 0);
    expect(computeAuroralOvalLatDeg(46.0)).toBeCloseTo(81.5, 0);
    expect(computeAuroralOvalLatDeg(1.15)).toBeGreaterThanOrEqual(35.0);
    expect(computeAuroralOvalLatDeg(500)).toBeLessThanOrEqual(84.5);
  });

  it('zeroes aurora intensity on dead/extinct dynamos without override', () => {
    const deadPlanet = {
      pressureBar: 1.0,
      gases: { N2: 0.78, O2: 0.21 },
      magneticField: {
        surfaceFieldGauss: 0.0005,
        surfaceFieldMicroTesla: 0.05,
        magneticMomentEarth: 0,
        dynamoStatus: 'Extinct (Frozen Solid Core)',
        hasActiveDynamo: false,
        coreState: 'Solid',
        magnetopauseRadiusRp: 1.0,
        bowShockRadiusRp: 1.3,
        shieldingEfficiencyPct: 2,
        radiationLevel: 'Extreme',
        auroraDescription: 'None',
        auroraPowerIndex: 0,
        biosphereImplication: '',
      },
    } as unknown as RealisticPlanetBody;

    const out = deriveMagnetosphericAurora(deadPlanet, null, baseParams, terrPalette);
    expect(out.intensity).toBe(0);

    // Explicit override (e.g. Splatbox VIVID) still overrides when provided.
    const vivid = deriveMagnetosphericAurora(deadPlanet, null, baseParams, terrPalette, 1.65);
    expect(vivid.intensity).toBeCloseTo(1.65, 3);
  });

  it('blends distinct spectroscopic emission colors per atmospheric gas mix', () => {
    const earth = deriveAuroraSpectrumFromGases({ N2: 0.78, O2: 0.21 }, false);
    const jovian = deriveAuroraSpectrumFromGases({ H2: 0.89, He: 0.1 }, true);
    const ammonia = deriveAuroraSpectrumFromGases({ N2: 0.65, CH4: 0.15, NH3: 0.2 }, false);
    const co2 = deriveAuroraSpectrumFromGases({ CO2: 0.95, N2: 0.05 }, false);
    const so2 = deriveAuroraSpectrumFromGases({ SO2: 0.9, CO2: 0.1 }, false);

    // Earth core is emerald-dominant (G > R, G > B)
    expect(earth.coreRgb[1]).toBeGreaterThan(earth.coreRgb[0]);
    expect(earth.coreRgb[1]).toBeGreaterThan(earth.coreRgb[2]);
    // Jovian core is violet-blue (B > G)
    expect(jovian.coreRgb[2]).toBeGreaterThan(jovian.coreRgb[1]);
    // Ammonia/methane shifts toward teal-cyan (G & B high)
    expect(ammonia.coreRgb[2]).toBeGreaterThan(0.75);
    // CO2 shifts upper emission warmer than Earth's crimson
    expect(co2.upperRgb[1]).toBeGreaterThan(earth.upperRgb[1]);
    // SO2 core is sodium-gold (R & G strong, B low)
    expect(so2.coreRgb[0]).toBeGreaterThan(so2.coreRgb[2]);
  });

  it('derives preset magnetosphere fields matching physical oval geometry', () => {
    const jov = buildPresetMagneticField('jovian', true);
    const aur = buildPresetMagneticField('aurora', false);
    const amm = buildPresetMagneticField('ammonia', false);

    expect(jov.auroralOvalLatDeg).toBeCloseTo(81.5, 0);
    expect(aur.auroralOvalLatDeg).toBeCloseTo(59.1, 0);
    expect(amm.dipoleTiltDeg).toBeCloseTo(22.0, 1);

    const out = deriveMagnetosphericAurora(
      { pressureBar: 10, gases: { H2: 0.89, He: 0.1 }, magneticField: jov } as unknown as RealisticPlanetBody,
      null,
      baseParams,
      gasPalette
    );
    expect(out.intensity).toBeGreaterThan(0.8);
    expect(out.isGasWorld).toBe(true);
    expect((out.ovalLatRad * 180) / Math.PI).toBeCloseTo(81.5, 0);
  });

  it('computes ground aurora irradiance gated by dynamo, air, sun, hemisphere, and clouds', () => {
    const aurField = buildPresetMagneticField('aurora', false);
    const aur = deriveMagnetosphericAurora(
      { pressureBar: 1.0, gases: { N2: 0.78, O2: 0.21 }, magneticField: aurField } as unknown as RealisticPlanetBody,
      null, baseParams, terrPalette
    );
    const lat52 = (52 * Math.PI) / 180;
    const northAnchor: [number, number, number] = [0, Math.sin(lat52), -Math.cos(lat52)];
    const southAnchor: [number, number, number] = [0, -Math.sin(lat52), -Math.cos(lat52)];

    expect(computeGroundAuroraLight({ ...aur, intensity: 0 }, northAnchor, -0.22, 0.8, 1.0, 0.2, 5, 77).strength).toBe(0);
    expect(computeGroundAuroraLight(aur, northAnchor, -0.22, 0.0, 0.0, 0.2, 5, 77).strength).toBe(0);
    expect(computeGroundAuroraLight(aur, northAnchor, 0.7, 0.8, 1.0, 0.2, 5, 77).strength).toBe(0);

    const nClear = computeGroundAuroraLight(aur, northAnchor, -0.22, 0.8, 1.0, 0.1, 5, 77);
    const nCloudy = computeGroundAuroraLight(aur, northAnchor, -0.22, 0.8, 1.0, 0.9, 5, 77);
    const sClear = computeGroundAuroraLight(aur, southAnchor, -0.22, 0.8, 1.0, 0.1, 5, 77);
    expect(nClear.strength).toBeGreaterThan(0.3);
    expect(nClear.lightRgb[1]).toBeGreaterThan(nClear.lightRgb[0]);
    expect(nClear.dirLocal[1]).toBeGreaterThan(0.4);
    expect(nClear.dirLocal[2]).toBeLessThan(0);
    expect(sClear.dirLocal[2]).toBeGreaterThan(0);
    expect(nCloudy.strength).toBeLessThan(nClear.strength);
  });
});
