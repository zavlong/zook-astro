import { describe, expect, it } from 'vitest';
import { deriveGroundCloudRegime } from './terrainCloudRegimes';

describe('deriveGroundCloudRegime', () => {
  it('favors towering billowing cumulus & anvils on warm humid Earth/Ocean worlds', () => {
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
    expect(cumulusW).toBeGreaterThan(0.65);
    expect(cumulusW).toBeGreaterThan(stratusW);
    expect(anvilW).toBeGreaterThan(0.25);
    expect(topAlt - baseAlt).toBeGreaterThan(2.5);
  });

  it('shifts dry, cold, and thin-atmosphere worlds (Mars/Cryo/arid) to dominant cirrus', () => {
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
    const cryo = deriveGroundCloudRegime({
      moisture: 0.20,
      tempK: 150,
      freezingK: 273.15,
      pressureBar: 0.8,
      gravityG: 0.9,
      windStrength: 0.6,
      cloudCoverage: 0.45,
      hasLiquid: false,
      isMolten: false,
      rotationBands: 3,
    });
    expect(mars.regimeA[3]).toBeGreaterThan(0.9);
    expect(mars.regimeA[0]).toBeLessThan(0.3);
    expect(cryo.regimeA[3]).toBeGreaterThan(0.75);
    expect(cryo.regimeA[3]).toBeGreaterThan(cryo.regimeA[0]);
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

  it('increases cellular erosion and turbulence scale on high-wind storm worlds', () => {
    const calm = deriveGroundCloudRegime({
      moisture: 0.65, tempK: 290, freezingK: 273.15, pressureBar: 1.0,
      gravityG: 1.0, windStrength: 0.15, cloudCoverage: 0.46,
      hasLiquid: true, isMolten: false, rotationBands: 2,
    });
    const storm = deriveGroundCloudRegime({
      moisture: 0.78, tempK: 292, freezingK: 273.15, pressureBar: 1.6,
      gravityG: 1.0, windStrength: 1.45, cloudCoverage: 0.68,
      hasLiquid: true, isMolten: false, rotationBands: 7,
    });
    expect(storm.regimeB[2]).toBeGreaterThan(calm.regimeB[2]);
    expect(storm.regimeB[3]).toBeGreaterThan(calm.regimeB[3]);
  });

  it('keeps all outputs finite and strictly within shader bounds', () => {
    const molten = deriveGroundCloudRegime({
      moisture: 0.0, tempK: 1400, freezingK: 0, pressureBar: 12,
      gravityG: 3.5, windStrength: 2.5, cloudCoverage: 1.5,
      hasLiquid: false, isMolten: true, rotationBands: 10,
    });
    for (const v of [...molten.regimeA, ...molten.regimeB]) {
      expect(Number.isFinite(v)).toBe(true);
    }
    expect(molten.regimeB[0]).toBeGreaterThanOrEqual(1.4);
    expect(molten.regimeB[0]).toBeLessThanOrEqual(3.2);
    expect(molten.regimeB[1]).toBeGreaterThanOrEqual(3.8);
    expect(molten.regimeB[1]).toBeLessThanOrEqual(6.8);
    expect(molten.regimeB[2]).toBeGreaterThanOrEqual(0.32);
    expect(molten.regimeB[2]).toBeLessThanOrEqual(0.78);
    expect(molten.regimeB[3]).toBeGreaterThanOrEqual(0.75);
    expect(molten.regimeB[3]).toBeLessThanOrEqual(1.75);
  });
});
