import { describe, expect, it } from 'vitest';
import type { RealisticPlanetBody } from '../../../data/starSystemData';
import type { PlanetVisualPalette } from './planetParamsBuilder';
import type { RealisticStarNode } from '../../../../types/astrophysics';
import {
  computePhysicalExposure,
  evalEclipseDimFactor,
  evalPlanetaryRingShadowTransmittance,
  resolveCelestialLighting,
  resolveOrbitalSecondaryStar,
} from './planetCelestialLighting';

const BASE_PALETTE = {
  atmoHex: '#6aa4f8',
  cloudHex: '#eef2f7',
  landLowHex: '#5a7048',
  landHighHex: '#6c645a',
  oceanDeepHex: '#0a2244',
  oceanShallowHex: '#1d7db8',
  floraHex: '#3f7c3b',
  iceHex: '#eef5fc',
  starColorHex: '#fff4e6',
  freezingPointK: 273.15,
  hasBiosphere: true,
  hasLiquid: true,
  isMolten: false,
  isNoSurface: false,
  defaultCloudCoverage: 0.42,
} as PlanetVisualPalette;

const BASE_PLANET = {
  kind: 'planet',
  planetClass: 'Earth-like Terrestrial',
  axialTiltDeg: 22,
  gasFrac: 0,
  ringSystem: null,
  moons: [{ id: 'm1', name: 'Selene', radiusKm: 1737, a_Rp: 32 }],
} as unknown as RealisticPlanetBody;

describe('planetCelestialLighting', () => {
  it('casts banded ring shadows when sun rays pierce the ring plane and returns 1.0 outside', () => {
    const up: [number, number, number] = [0, 1, 0];
    const axis: [number, number, number] = [0, 1, 0];
    // Nearly grazing ray hits ring at r = sqrt(1 + (dx/dy)^2) ≈ 1.8 within [1.3, 2.5]
    const blocked = evalPlanetaryRingShadowTransmittance(up, [0.85, -0.52, 0], axis, 1.3, 2.5, 0.9);
    const clear = evalPlanetaryRingShadowTransmittance(up, [0.2, 0.98, 0], axis, 1.3, 2.5, 0.9);
    expect(blocked).toBeLessThan(0.95);
    expect(blocked).toBeGreaterThanOrEqual(0.14);
    expect(clear).toBe(1.0);
  });

  it('dims sunlight smoothly during eclipses and leaves non-overlapping angles unattenuated', () => {
    const total = evalEclipseDimFactor([0, 1, 0], [0, 1, 0], 0.02, 0.025, true);
    const clear = evalEclipseDimFactor([0, 1, 0], [0, -1, 0], 0.02, 0.025, true);
    expect(total.dimFactor).toBeLessThan(0.2);
    expect(clear.dimFactor).toBe(1.0);
  });

  it('populates binary companion star and ringed-moon scenarios cleanly', () => {
    const binary = resolveCelestialLighting({
      planet: BASE_PLANET,
      palette: BASE_PALETTE,
      sunDirLocal: [0.4, 0.6, 0.68],
      anchorDir: [0, 1, 0],
      timeSec: 0,
      scenario: 'binary',
    });
    expect(binary.star2.intensity).toBeGreaterThan(0.5);
    expect(binary.star2.colorRgb[2]).toBeGreaterThan(binary.star2.colorRgb[0]);

    const ringed = resolveCelestialLighting({
      planet: BASE_PLANET,
      palette: BASE_PALETTE,
      sunDirLocal: [0.4, 0.35, -0.84],
      anchorDir: [0, 1, 0],
      timeSec: 0,
      scenario: 'ringed-moon',
    });
    expect(ringed.celestial.isHostPlanet).toBe(true);
    expect(ringed.celestial.angularRadiusRad).toBeGreaterThan(0.15);
    expect(ringed.ring.opticalDepth).toBeGreaterThan(0.4);
  });

  it('lifts exposure gently at night and keeps daylight exposure balanced', () => {
    const noon = computePhysicalExposure(0.8, 0.85, 0, 0);
    const dusk = computePhysicalExposure(-0.02, 0.85, 0.4, 0.15);
    const night = computePhysicalExposure(-0.5, 0.85, 0.8, 0.25);
    expect(noon).toBeLessThan(dusk);
    expect(dusk).toBeLessThan(night);
    expect(night).toBeLessThanOrEqual(1.28);
  });

  it('resolves orbital secondary star for binary scenario, multi-star list, and single star', () => {
    const none = resolveOrbitalSecondaryStar([], [1, 0, 0], 'auto');
    expect(none.active).toBe(false);
    expect(none.colorRgb).toEqual([0, 0, 0]);

    const bin = resolveOrbitalSecondaryStar(null, [1, 0.2, 0], 'binary');
    expect(bin.active).toBe(true);
    expect(bin.colorRgb[2]).toBeGreaterThan(bin.colorRgb[0]);

    const stars = [
      { lumNum: 1.0, colorHex: '#fff4e6' },
      { lumNum: 0.6, colorHex: '#88bbff' },
    ] as unknown as RealisticStarNode[];
    const multi = resolveOrbitalSecondaryStar(stars, [0.8, 0.2, 0.5], 'auto');
    expect(multi.active).toBe(true);
    expect(multi.colorRgb[2]).toBeGreaterThan(0.2);
  });
});
