import { describe, expect, it } from 'vitest';
import {
  colonyDesignationToTypeIndex,
  computeColonyPressurizedMode,
  generateFibonacciCityCandidates,
  sampleColonyCityDensityCpu,
} from './planetCityField';

describe('planetCityField', () => {
  it('returns zero density everywhere when colonyIntensity is 0', () => {
    expect(sampleColonyCityDensityCpu([1, 0, 0], 12345, 0, 0).cityDensity).toBe(0);
    expect(sampleColonyCityDensityCpu([0, 1, 0], 98765, 0.005, 1).cityDensity).toBe(0);
    expect(generateFibonacciCityCandidates(12345, 0, 0)).toEqual([]);
  });

  it('deterministically finds dense urban cores (> 0.72) on Capital worlds', () => {
    const c1 = generateFibonacciCityCandidates(0xdeadbeef, 1.0, colonyDesignationToTypeIndex('Capital'), 1200, 0.72, 16);
    const c2 = generateFibonacciCityCandidates(0xdeadbeef, 1.0, colonyDesignationToTypeIndex('Capital'), 1200, 0.72, 16);
    expect(c1.length).toBeGreaterThan(0);
    expect(c1).toEqual(c2);
    expect(c1[0].cityDensity).toBeGreaterThan(0.72);
    expect(c1[0].cityDensity).toBeLessThanOrEqual(1.0);
  });

  it('distinguishes pressurized colony worlds from breathable terrestrial worlds', () => {
    const earthPal = { hasBiosphere: true, freezingPointK: 273.15 };
    const sterilePal = { hasBiosphere: false, freezingPointK: 273.15 };
    expect(computeColonyPressurizedMode(earthPal, 1.0, 288)).toBe(false);
    expect(computeColonyPressurizedMode(sterilePal, 1.0, 288)).toBe(true);
    expect(computeColonyPressurizedMode(earthPal, 0.05, 288)).toBe(true);
    expect(computeColonyPressurizedMode(earthPal, 12.0, 288)).toBe(true);
    expect(computeColonyPressurizedMode(earthPal, 1.0, 240)).toBe(true);
    expect(computeColonyPressurizedMode(earthPal, 1.0, 355)).toBe(true);
  });
});
