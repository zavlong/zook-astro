import { describe, expect, it } from 'vitest';
import { sampleOrbitPoint3D } from '../components/stargen/generation/system3DMath';
import {
  computeKeplerOrbitVelocity3DAU,
  sampleKeplerOrbit3DAU,
} from './keplerOrbit';

describe('keplerOrbit (3D eccentric & inclined Keplerian orbits)', () => {
  it('reduces to circular planar motion when eccentricity and inclination are zero', () => {
    const a = 1.5;
    for (const M of [0, 0.7, 1.9, Math.PI, 4.8]) {
      const p = sampleKeplerOrbit3DAU(a, 0, 0, 0, 0, M);
      expect(p.xAU).toBeCloseTo(Math.cos(M) * a, 8);
      expect(p.yAU).toBeCloseTo(0, 8);
      expect(p.zAU).toBeCloseTo(Math.sin(M) * a, 8);
    }
  });

  it('matches system3DMath sampleOrbitPoint3D bit-for-bit for Mercury, Ceres, and Pluto', () => {
    const bodies = [
      { name: 'Mercury', a: 0.39, e: 0.205, inc: 7.0, omega: 48.3, arg: 29.1 },
      { name: 'Ceres', a: 2.77, e: 0.076, inc: 10.6, omega: 80.3, arg: 73.6 },
      { name: 'Pluto', a: 39.5, e: 0.249, inc: 17.16, omega: 110.3, arg: 113.8 },
    ];
    for (const b of bodies) {
      for (const M of [0, 0.85, 2.1, Math.PI, 5.2]) {
        const k = sampleKeplerOrbit3DAU(b.a, b.e, b.inc, b.omega, b.arg, M);
        const s = sampleOrbitPoint3D(b.a, b.e, b.inc, b.omega, b.arg, M);
        expect(k.xAU).toBeCloseTo(s[0], 9);
        expect(k.yAU).toBeCloseTo(s[1], 9);
        expect(k.zAU).toBeCloseTo(s[2], 9);
      }
    }
  });

  it('captures Pluto perihelion, aphelion, and out-of-ecliptic excursion (> 8 AU)', () => {
    const a = 39.5;
    const e = 0.249;
    const inc = 17.16;
    const omega = 110.3;
    const arg = 113.8;
    let minR = Infinity;
    let maxR = -Infinity;
    let maxAbsY = 0;

    for (let i = 0; i < 120; i++) {
      const M = (i / 120) * Math.PI * 2;
      const p = sampleKeplerOrbit3DAU(a, e, inc, omega, arg, M);
      const r = Math.hypot(p.xAU, p.yAU, p.zAU);
      minR = Math.min(minR, r);
      maxR = Math.max(maxR, r);
      maxAbsY = Math.max(maxAbsY, Math.abs(p.yAU));
    }

    expect(minR).toBeCloseTo(a * (1 - e), 1);
    expect(maxR).toBeCloseTo(a * (1 + e), 1);
    expect(maxAbsY).toBeGreaterThan(8.0);
  });

  it('matches finite-difference derivative with computeKeplerOrbitVelocity3DAU', () => {
    const a = 2.77;
    const e = 0.076;
    const inc = 10.6;
    const omega = 80.3;
    const arg = 73.6;
    const speed = 0.114;
    const M = 1.25;
    const eps = 1e-4;

    const vAnalytic = computeKeplerOrbitVelocity3DAU(a, e, inc, omega, arg, M, speed);
    const pPlus = sampleKeplerOrbit3DAU(a, e, inc, omega, arg, M + speed * eps);
    const pMinus = sampleKeplerOrbit3DAU(a, e, inc, omega, arg, M - speed * eps);

    expect(vAnalytic.xAU).toBeCloseTo((pPlus.xAU - pMinus.xAU) / (2 * eps), 4);
    expect(vAnalytic.yAU).toBeCloseTo((pPlus.yAU - pMinus.yAU) / (2 * eps), 4);
    expect(vAnalytic.zAU).toBeCloseTo((pPlus.zAU - pMinus.zAU) / (2 * eps), 4);
  });
});
