import { describe, expect, it } from 'vitest';
import {
  computeClimateWindFeedbackCpu,
  formatLocalWindCompact,
  resolveLocalWindFromClimate,
} from './planetWindPhysics';

describe('planetWindPhysics', () => {
  it('returns zero wind and Vacuum label on airless worlds', () => {
    const res = resolveLocalWindFromClimate({
      windE: 0.9,
      windN: 0.4,
      pressureBar: 0,
      tempK: 180,
      rotationBands: 3,
      planetSeed: 42,
    });
    expect(res.windSpeedMs).toBe(0);
    expect(res.windSpeedKmh).toBe(0);
    expect(res.windCompass).toBe('—');
    expect(res.windBeaufort).toBe('Vacuum');
    expect(res.visualWindStrength).toBe(0);
    expect(Math.hypot(res.windDirE, res.windDirN)).toBeCloseTo(1, 5);
    expect(formatLocalWindCompact(res)).toBe('0 km/h · Vacuum');
  });

  it('scales visual torque strongly down on Mars-like thin atmospheres', () => {
    const mars = resolveLocalWindFromClimate({
      windE: 0.85,
      windN: 0.1,
      pressureBar: 0.006,
      tempK: 220,
      rotationBands: 3,
      elevationMeters: 500,
    });
    const earth = resolveLocalWindFromClimate({
      windE: 0.85,
      windN: 0.1,
      pressureBar: 1.0,
      tempK: 288,
      rotationBands: 3,
      elevationMeters: 500,
    });
    expect(mars.windSpeedMs).toBeGreaterThan(0);
    expect(mars.visualWindStrength).toBeLessThan(0.25);
    expect(earth.visualWindStrength).toBeGreaterThan(mars.visualWindStrength * 4);
  });

  it('orders doldrums < Earth mid-lat < super-Earth/ocean exposure and Jovian jets', () => {
    const doldrums = resolveLocalWindFromClimate({
      windE: 0.08,
      windN: 0.04,
      pressureBar: 1.0,
      tempK: 300,
      rotationBands: 3,
    });
    const earthMid = resolveLocalWindFromClimate({
      windE: 0.72,
      windN: 0.25,
      pressureBar: 1.0,
      tempK: 288,
      rotationBands: 3,
    });
    const superEarth = resolveLocalWindFromClimate({
      windE: 0.72,
      windN: 0.25,
      pressureBar: 2.5,
      tempK: 295,
      rotationBands: 3,
      isOcean: true,
    });
    const jovian = resolveLocalWindFromClimate({
      windE: 0.9,
      windN: 0.1,
      pressureBar: 3.0,
      tempK: 165,
      rotationBands: 5,
      isNoSurface: true,
    });
    expect(doldrums.windSpeedMs).toBeLessThan(earthMid.windSpeedMs);
    expect(superEarth.windSpeedMs).toBeGreaterThan(earthMid.windSpeedMs);
    expect(superEarth.visualWindStrength).toBeGreaterThan(earthMid.visualWindStrength);
    expect(jovian.windSpeedMs).toBeGreaterThan(superEarth.windSpeedMs);
    expect(jovian.visualWindStrength).toBe(1.8);
  });

  it('maps flow vectors to meteorological FROM compass directions', () => {
    const base = { pressureBar: 1.0, tempK: 288, rotationBands: 3 };
    // Blowing eastward (+E) comes FROM the West
    expect(resolveLocalWindFromClimate({ ...base, windE: 1, windN: 0 }).windCompass).toBe('W');
    // Blowing westward (-E) comes FROM the East
    expect(resolveLocalWindFromClimate({ ...base, windE: -1, windN: 0 }).windCompass).toBe('E');
    // Blowing northward (+N) comes FROM the South
    expect(resolveLocalWindFromClimate({ ...base, windE: 0, windN: 1 }).windCompass).toBe('S');
    // Blowing southward (-N) comes FROM the North
    expect(resolveLocalWindFromClimate({ ...base, windE: 0, windN: -1 }).windCompass).toBe('N');
  });

  it('increases ocean evap, dry-land desiccation, and alpine wind-chill monotonically with wind', () => {
    const calm = computeClimateWindFeedbackCpu(0.2, 0.25, 1.0, 2.5, 1.0, 1.0);
    const breezy = computeClimateWindFeedbackCpu(0.8, 0.25, 1.0, 2.5, 1.0, 1.0);
    const gale = computeClimateWindFeedbackCpu(1.4, 0.25, 1.0, 2.5, 1.0, 1.0);

    expect(calm.windEvapFac).toBeLessThan(breezy.windEvapFac);
    expect(breezy.windEvapFac).toBeLessThan(gale.windEvapFac);
    expect(calm.windEvapTargetFac).toBeLessThan(gale.windEvapTargetFac);

    expect(calm.windDryLand).toBeLessThan(breezy.windDryLand);
    expect(breezy.windDryLand).toBeLessThan(gale.windDryLand);

    expect(calm.windChillK).toBeLessThan(breezy.windChillK);
    expect(breezy.windChillK).toBeLessThan(gale.windChillK);

    expect(calm.windCloudBoost).toBeLessThan(breezy.windCloudBoost);
    expect(breezy.windCloudBoost).toBeLessThan(gale.windCloudBoost);
  });

  it('calibrates visualWindStrength gently for Fresh Breeze (~31 km/h) and strongly for Gale/Storm (~65-85 km/h)', () => {
    const freshBreeze = resolveLocalWindFromClimate({
      windE: 0.69,
      windN: 0.0,
      pressureBar: 1.0,
      tempK: 288,
      rotationBands: 3,
    });
    const storm = resolveLocalWindFromClimate({
      windE: 1.0,
      windN: 0.0,
      pressureBar: 1.0,
      tempK: 288,
      rotationBands: 5,
    });
    expect(freshBreeze.windSpeedKmh).toBeGreaterThan(29);
    expect(freshBreeze.windSpeedKmh).toBeLessThan(35);
    expect(freshBreeze.visualWindStrength).toBeGreaterThan(0.15);
    expect(freshBreeze.visualWindStrength).toBeLessThan(0.38);
    expect(storm.visualWindStrength).toBeGreaterThan(0.65);
  });
});
