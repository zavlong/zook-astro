/**
 * Pure unit tests for Comoving Sun–Planet Synodic Reference Frame math.
 */

import { describe, expect, it } from 'vitest';
import type { Vec3F64 } from './orreryFloatingOrigin';
import {
  applySynodicCameraStep,
  computeSynodicDeltaAngle,
  resolveProximitySynodicAnchor,
  resolveTrackedSynodicAnchor,
} from './synodicFrame';

/** Projects world vector `v` into the camera-attached basis built from (cam->planet, Sun->planet, +Y). */
function projectIntoSynodicBasis(
  point: Readonly<Vec3F64>,
  origin: Readonly<Vec3F64>,
  radialAngle: number
): Vec3F64 {
  const c = Math.cos(-radialAngle);
  const s = Math.sin(-radialAngle);
  const ox = point.x - origin.x;
  const oz = point.z - origin.z;
  return {
    x: ox * c - oz * s,
    y: point.y - origin.y,
    z: ox * s + oz * c,
  };
}

describe('synodicFrame comoving Sun–Planet math', () => {
  it('computes branch-cut-free delta angles in float64', () => {
    expect(computeSynodicDeltaAngle(1, 0, 1, 0)).toBeCloseTo(0, 12);
    expect(computeSynodicDeltaAngle(1, 0, 0, 1)).toBeCloseTo(Math.PI / 2, 12);
    expect(computeSynodicDeltaAngle(1, 0, 0, -1)).toBeCloseTo(-Math.PI / 2, 12);
    // Crossing the ±π branch cut from +170° to -170° is +20°, not -340°
    const a1 = (170 * Math.PI) / 180;
    const a2 = (-170 * Math.PI) / 180;
    expect(
      computeSynodicDeltaAngle(Math.cos(a1), Math.sin(a1), Math.cos(a2), Math.sin(a2))
    ).toBeCloseTo((20 * Math.PI) / 180, 12);
    // Degenerate zero vectors return 0 safely
    expect(computeSynodicDeltaAngle(0, 0, 1, 0)).toBe(0);
    expect(computeSynodicDeltaAngle(1, 0, 0, 0)).toBe(0);
  });

  it('keeps Planet, Sun, and co-orbiting dummy planet strictly stationary across 90° and 180° orbits', () => {
    const r = 20;
    const star: Vec3F64 = { x: 0, y: 0, z: 0 };
    const theta0 = 0.4;
    const planet0: Vec3F64 = { x: Math.cos(theta0) * r, y: 0, z: Math.sin(theta0) * r };
    const dummyOffsetAngle = 0.15;
    const dummy0: Vec3F64 = {
      x: Math.cos(theta0 + dummyOffsetAngle) * r,
      y: 0,
      z: Math.sin(theta0 + dummyOffsetAngle) * r,
    };

    // Intentionally pan `tgtW` off-center from the planet
    const camW: Vec3F64 = { x: planet0.x + 3.2, y: 6.5, z: planet0.z - 4.7 };
    const tgtW: Vec3F64 = { x: planet0.x - 1.1, y: 0.4, z: planet0.z + 0.8 };

    const initCamInBasis = projectIntoSynodicBasis(camW, planet0, theta0);
    const initTgtInBasis = projectIntoSynodicBasis(tgtW, planet0, theta0);
    const initSunInCamBasis = projectIntoSynodicBasis(star, camW, theta0);
    const initPlanetInCamBasis = projectIntoSynodicBasis(planet0, camW, theta0);
    const initDummyInCamBasis = projectIntoSynodicBasis(dummy0, camW, theta0);

    let prevPlanet = planet0;
    for (const deltaDeg of [90, 180]) {
      const theta = theta0 + (deltaDeg * Math.PI) / 180;
      const currPlanet: Vec3F64 = { x: Math.cos(theta) * r, y: 0, z: Math.sin(theta) * r };
      const currDummy: Vec3F64 = {
        x: Math.cos(theta + dummyOffsetAngle) * r,
        y: 0,
        z: Math.sin(theta + dummyOffsetAngle) * r,
      };
      applySynodicCameraStep(camW, tgtW, prevPlanet, currPlanet, prevPlanet, currPlanet, star, star);

      const camB = projectIntoSynodicBasis(camW, currPlanet, theta);
      const tgtB = projectIntoSynodicBasis(tgtW, currPlanet, theta);
      const sunCamB = projectIntoSynodicBasis(star, camW, theta);
      const planetCamB = projectIntoSynodicBasis(currPlanet, camW, theta);
      const dummyCamB = projectIntoSynodicBasis(currDummy, camW, theta);

      for (const axis of ['x', 'y', 'z'] as const) {
        expect(Math.abs(camB[axis] - initCamInBasis[axis])).toBeLessThan(1e-10);
        expect(Math.abs(tgtB[axis] - initTgtInBasis[axis])).toBeLessThan(1e-10);
        expect(Math.abs(sunCamB[axis] - initSunInCamBasis[axis])).toBeLessThan(1e-10);
        expect(Math.abs(planetCamB[axis] - initPlanetInCamBasis[axis])).toBeLessThan(1e-10);
        expect(Math.abs(dummyCamB[axis] - initDummyInCamBasis[axis])).toBeLessThan(1e-10);
      }

      prevPlanet = currPlanet;
    }
  });

  it('rotates moon locks by the Moon–Host Planet axis instead of Moon–Sun', () => {
    const blueprint = {
      zones: [
        {
          zoneIdx: 0,
          planets: [
            {
              bodyIdx: 2,
              label: 'Earth',
              orbitRadiusScene: 20,
              visualRadius: 0.4,
              moons: [{ moonIdx: 0, moon: { name: 'Moon' } }],
            },
          ],
        },
      ],
    } as unknown as Parameters<typeof resolveTrackedSynodicAnchor>[1];

    const moonAnchor = resolveTrackedSynodicAnchor(
      { kind: 'moon', zoneIdx: 0, bodyIdx: 2, moonIdx: 0 },
      blueprint
    );
    expect(moonAnchor).toEqual({
      bodyKey: 'm:0:2:0',
      axisPlanetKey: 'm:0:2:0',
      starKey: 'p:0:2',
      planetLabel: 'Moon',
      primaryLabel: 'Earth',
      mode: 'locked',
    });

    const moonStationAnchor = resolveTrackedSynodicAnchor(
      { kind: 'station', zoneIdx: 0, bodyIdx: 2, moonIdx: 0 },
      blueprint
    );
    expect(moonStationAnchor).toEqual({
      bodyKey: 'stm:0:2:0',
      axisPlanetKey: 'm:0:2:0',
      starKey: 'p:0:2',
      planetLabel: 'Moon',
      primaryLabel: 'Earth',
      mode: 'locked',
    });

    const planetAnchor = resolveTrackedSynodicAnchor(
      { kind: 'planet', zoneIdx: 0, bodyIdx: 2 },
      blueprint
    );
    expect(planetAnchor).toEqual({
      bodyKey: 'p:0:2',
      axisPlanetKey: 'p:0:2',
      starKey: 'z:0',
      planetLabel: 'Earth',
      primaryLabel: 'Sun',
      mode: 'locked',
    });

    const starAnchor = resolveTrackedSynodicAnchor({ kind: 'star', starIdx: 0 }, blueprint);
    expect(starAnchor).toBeNull();
  });

  it('keeps both Moon and Host Planet strictly stationary in camera space across 90° and 180° lunar orbits while the planet orbits the Sun', () => {
    const rPlanet = 20;
    const rMoon = 2.5;
    const thetaP0 = 0.3;
    const thetaM0 = 0.8;

    const planet0: Vec3F64 = { x: Math.cos(thetaP0) * rPlanet, y: 0, z: Math.sin(thetaP0) * rPlanet };
    const moon0: Vec3F64 = {
      x: planet0.x + Math.cos(thetaM0) * rMoon,
      y: 0,
      z: planet0.z + Math.sin(thetaM0) * rMoon,
    };

    const camW: Vec3F64 = { x: moon0.x + 1.1, y: 1.8, z: moon0.z - 2.3 };
    const tgtW: Vec3F64 = { x: moon0.x - 0.2, y: 0.1, z: moon0.z + 0.3 };

    const initCamInBasis = projectIntoSynodicBasis(camW, moon0, thetaM0);
    const initTgtInBasis = projectIntoSynodicBasis(tgtW, moon0, thetaM0);
    const initMoonInCamBasis = projectIntoSynodicBasis(moon0, camW, thetaM0);
    const initPlanetInCamBasis = projectIntoSynodicBasis(planet0, camW, thetaM0);

    let prevPlanet = planet0;
    let prevMoon = moon0;
    for (const [pDeltaDeg, mDeltaDeg] of [
      [15, 90],
      [42, 180],
    ] as const) {
      const tp = thetaP0 + (pDeltaDeg * Math.PI) / 180;
      const tm = thetaM0 + (mDeltaDeg * Math.PI) / 180;
      const currPlanet: Vec3F64 = { x: Math.cos(tp) * rPlanet, y: 0, z: Math.sin(tp) * rPlanet };
      const currMoon: Vec3F64 = {
        x: currPlanet.x + Math.cos(tm) * rMoon,
        y: 0,
        z: currPlanet.z + Math.sin(tm) * rMoon,
      };

      applySynodicCameraStep(
        camW,
        tgtW,
        prevMoon,
        currMoon,
        prevMoon,
        currMoon,
        prevPlanet,
        currPlanet
      );

      const camB = projectIntoSynodicBasis(camW, currMoon, tm);
      const tgtB = projectIntoSynodicBasis(tgtW, currMoon, tm);
      const moonCamB = projectIntoSynodicBasis(currMoon, camW, tm);
      const planetCamB = projectIntoSynodicBasis(currPlanet, camW, tm);

      for (const axis of ['x', 'y', 'z'] as const) {
        expect(Math.abs(camB[axis] - initCamInBasis[axis])).toBeLessThan(1e-10);
        expect(Math.abs(tgtB[axis] - initTgtInBasis[axis])).toBeLessThan(1e-10);
        expect(Math.abs(moonCamB[axis] - initMoonInCamBasis[axis])).toBeLessThan(1e-10);
        expect(Math.abs(planetCamB[axis] - initPlanetInCamBasis[axis])).toBeLessThan(1e-10);
      }

      prevPlanet = currPlanet;
      prevMoon = currMoon;
    }
  });

  it('engages proximity synodic frame near a planet, applies hysteresis, and ignores the Sun', () => {
    const blueprint = {
      zones: [
        {
          zoneIdx: 0,
          planets: [
            { bodyIdx: 0, label: 'Venus', orbitRadiusScene: 14, visualRadius: 0.35 },
            { bodyIdx: 1, label: 'Earth', orbitRadiusScene: 20, visualRadius: 0.4 },
          ],
        },
      ],
    } as unknown as Parameters<typeof resolveProximitySynodicAnchor>[2];

    const positions = new Map<string, Vec3F64>([
      ['z:0', { x: 0, y: 0, z: 0 }],
      ['s:0', { x: 0, y: 0, z: 0 }],
      ['p:0:0', { x: -14, y: 0, z: 0 }],
      ['p:0:1', { x: 20, y: 0, z: 0 }],
    ]);
    const store = { getBodyWorldPos: (k: string) => positions.get(k) };

    // Close to Earth -> engages Earth
    const nearEarth = resolveProximitySynodicAnchor(
      { x: 20, y: 2.0, z: 3.0 },
      { x: 20, y: 0, z: 0 },
      blueprint,
      store,
      null
    );
    expect(nearEarth?.planetLabel).toBe('Earth');
    expect(nearEarth?.mode).toBe('proximity');

    // Inside hysteresis band (outside 1.0x engageRadius = 4.0, inside 1.28x = 5.12)
    const outsideFresh = resolveProximitySynodicAnchor(
      { x: 24.4, y: 1.0, z: 0 },
      { x: 24.4, y: 0, z: 0 },
      blueprint,
      store,
      null
    );
    const insideHyst = resolveProximitySynodicAnchor(
      { x: 24.4, y: 1.0, z: 0 },
      { x: 24.4, y: 0, z: 0 },
      blueprint,
      store,
      'p:0:1'
    );
    expect(outsideFresh).toBeNull();
    expect(insideHyst?.planetLabel).toBe('Earth');

    // Zoomed far out -> released
    expect(
      resolveProximitySynodicAnchor({ x: 0, y: 40, z: 60 }, { x: 0, y: 0, z: 0 }, blueprint, store, 'p:0:1')
    ).toBeNull();

    // Zoomed near the Sun -> never falsely captures Earth or Venus
    expect(
      resolveProximitySynodicAnchor({ x: 2, y: 1, z: 2 }, { x: 0, y: 0, z: 0 }, blueprint, store, null)
    ).toBeNull();
  });
});
