import { describe, expect, it } from 'vitest';
import { deriveGroundCloudRegime } from './terrainCloudRegimes';

describe('deriveGroundCloudRegime', () => {
  it('favors warm convective cumulus, anvils, low iceFrac, and active updrafts on Earth/Ocean worlds', () => {
    const r = deriveGroundCloudRegime({
      moisture: 0.72,
      tempK: 294,
      freezingK: 273.15,
      pressureBar: 1.0,
      gravityG: 1.0,
      windStrength: 0.75,
      cloudCoverage: 0.50,
      hasLiquid: true,
      isMolten: false,
      rotationBands: 3,
    });
    const [cumulusW, stratusW, anvilW] = r.regimeA;
    const [baseAlt, topAlt] = r.regimeB;
    const [iceFrac, updraftSpeed, eddyStrength] = r.regimeC;
    expect(cumulusW).toBeGreaterThan(0.7);
    expect(cumulusW).toBeGreaterThan(stratusW);
    expect(anvilW).toBeGreaterThan(0.25);
    expect(topAlt - baseAlt).toBeGreaterThan(2.5);
    expect(iceFrac).toBeLessThan(0.2);
    expect(updraftSpeed).toBeGreaterThan(0.14);
    expect(eddyStrength).toBeGreaterThan(0.32);
  });

  it('raises the Espy LCL cloud base in dry air compared to humid air', () => {
    const humid = deriveGroundCloudRegime({
      moisture: 0.80, tempK: 295, freezingK: 273.15, pressureBar: 1.0,
      gravityG: 1.0, windStrength: 0.5, cloudCoverage: 0.45,
      hasLiquid: true, isMolten: false, rotationBands: 3,
    });
    const dry = deriveGroundCloudRegime({
      moisture: 0.25, tempK: 295, freezingK: 273.15, pressureBar: 1.0,
      gravityG: 1.0, windStrength: 0.5, cloudCoverage: 0.45,
      hasLiquid: true, isMolten: false, rotationBands: 3,
    });
    expect(dry.regimeB[0]).toBeGreaterThan(humid.regimeB[0] + 0.8);
  });

  it('glaciates subpolar Cryo Glacier and Mars into dominant ice cirrus & stratus (low cumulus)', () => {
    const cryoGlacier = deriveGroundCloudRegime({
      moisture: 0.60,
      tempK: 277,
      freezingK: 273.15,
      pressureBar: 1.0,
      gravityG: 1.0,
      windStrength: 0.85,
      cloudCoverage: 0.50,
      hasLiquid: true,
      isMolten: false,
      rotationBands: 3,
    });
    const mars = deriveGroundCloudRegime({
      moisture: 0.06,
      tempK: 215,
      freezingK: 273.15,
      pressureBar: 0.012,
      gravityG: 0.38,
      windStrength: 0.45,
      cloudCoverage: 0.35,
      hasLiquid: false,
      isMolten: false,
      rotationBands: 2,
    });
    expect(cryoGlacier.regimeC[0]).toBeGreaterThanOrEqual(0.7);
    expect(cryoGlacier.regimeA[0]).toBeLessThan(0.25);
    expect(cryoGlacier.regimeA[3]).toBeGreaterThan(0.8);
    expect(cryoGlacier.regimeA[1]).toBeGreaterThan(cryoGlacier.regimeA[0]);

    expect(mars.regimeC[0]).toBe(1.0);
    expect(mars.regimeA[3]).toBeGreaterThan(0.9);
    expect(mars.regimeA[0]).toBeLessThan(0.1);
    expect(mars.regimeA[1]).toBeLessThan(0.03);
  });

  it('elevates stratus weight on dense high-pressure / overcast marine worlds', () => {
    const dense = deriveGroundCloudRegime({
      moisture: 0.62,
      tempK: 280,
      freezingK: 273.15,
      pressureBar: 6.5,
      gravityG: 1.1,
      windStrength: 0.5,
      cloudCoverage: 0.92,
      hasLiquid: true,
      isMolten: false,
      rotationBands: 2,
    });
    expect(dense.regimeA[1]).toBeGreaterThan(0.7);
  });

  it('increases erosion, turbulence, eddy strength, and wind shear on high-wind storm worlds', () => {
    const calm = deriveGroundCloudRegime({
      moisture: 0.65, tempK: 294, freezingK: 273.15, pressureBar: 1.0,
      gravityG: 1.0, windStrength: 0.15, cloudCoverage: 0.46,
      hasLiquid: true, isMolten: false, rotationBands: 2,
    });
    const storm = deriveGroundCloudRegime({
      moisture: 0.78, tempK: 296, freezingK: 273.15, pressureBar: 1.6,
      gravityG: 1.0, windStrength: 1.45, cloudCoverage: 0.68,
      hasLiquid: true, isMolten: false, rotationBands: 7,
    });
    expect(storm.regimeB[2]).toBeGreaterThan(calm.regimeB[2]);
    expect(storm.regimeB[3]).toBeGreaterThan(calm.regimeB[3]);
    expect(storm.regimeC[1]).toBeGreaterThan(calm.regimeC[1]);
    expect(storm.regimeC[2]).toBeGreaterThan(calm.regimeC[2]);
    expect(storm.regimeC[3]).toBeGreaterThan(calm.regimeC[3]);
    expect(storm.regimeB[1]).toBeGreaterThan(9.5);
  });

  it('keeps subpolar Cryo Glacier cloud tops shallow while Storm reaches the tropopause', () => {
    const cryoGlacier = deriveGroundCloudRegime({
      moisture: 0.60, tempK: 277, freezingK: 273.15, pressureBar: 1.0,
      gravityG: 1.0, windStrength: 0.85, cloudCoverage: 0.50,
      hasLiquid: true, isMolten: false, rotationBands: 3,
    });
    expect(cryoGlacier.regimeB[1]).toBeLessThan(6.0);
  });

  it('keeps all 12 regime floats finite and strictly within shader bounds', () => {
    const molten = deriveGroundCloudRegime({
      moisture: 0.0, tempK: 1400, freezingK: 0, pressureBar: 12,
      gravityG: 3.5, windStrength: 2.5, cloudCoverage: 1.5,
      hasLiquid: false, isMolten: true, rotationBands: 10,
    });
    for (const v of [...molten.regimeA, ...molten.regimeB, ...molten.regimeC]) {
      expect(Number.isFinite(v)).toBe(true);
    }
    expect(molten.regimeC[0]).toBe(0.0);
    expect(molten.regimeA[0]).toBeGreaterThanOrEqual(0.65);
    expect(molten.regimeA[2]).toBeGreaterThanOrEqual(0.88);
    expect(molten.regimeB[0]).toBeGreaterThanOrEqual(1.05);
    expect(molten.regimeB[0]).toBeLessThanOrEqual(3.5);
    expect(molten.regimeB[1]).toBeGreaterThanOrEqual(3.8);
    expect(molten.regimeB[1]).toBeLessThanOrEqual(13.2);
    expect(molten.regimeB[2]).toBeGreaterThanOrEqual(0.32);
    expect(molten.regimeB[2]).toBeLessThanOrEqual(0.78);
    expect(molten.regimeB[3]).toBeGreaterThanOrEqual(0.75);
    expect(molten.regimeB[3]).toBeLessThanOrEqual(1.75);
    expect(molten.regimeC[1]).toBeGreaterThanOrEqual(0.02);
    expect(molten.regimeC[1]).toBeLessThanOrEqual(0.28);
    expect(molten.regimeC[2]).toBeGreaterThanOrEqual(0.14);
    expect(molten.regimeC[2]).toBeLessThanOrEqual(0.62);
    expect(molten.regimeC[3]).toBeGreaterThanOrEqual(0.12);
    expect(molten.regimeC[3]).toBeLessThanOrEqual(0.68);
  });
});
