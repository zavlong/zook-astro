import { describe, expect, it } from 'vitest';
import {
  sampleInterceptTrajectory,
  solveFixedPointTransfer,
  solveInterceptTrajectory,
} from './interceptTrajectory';
import { sampleKeplerOrbit3DAU } from './keplerOrbit';
import {
  AU_METERS,
  DAYS_PER_MONTH,
  keplerAngularSpeedRadPerMonth,
  keplerCircularVelocityMs,
  SECONDS_PER_MONTH,
} from './propulsion';

describe('interceptTrajectory (exact cubic Hermite intercept solver)', () => {
  it('intercepts fast-orbiting Mercury from Venus with a slower 0.70 AU/mo shuttle without crossing the Sun', () => {
    const venusR = 0.72;
    const mercuryR = 0.39;
    const venusOmega = keplerAngularSpeedRadPerMonth(venusR, 1.0);
    const mercuryOmega = keplerAngularSpeedRadPerMonth(mercuryR, 1.0);
    const venusTheta0 = 0.0;
    const mercuryTheta0 = 2.4; // across the Sun from Venus

    const venus0 = { xAU: Math.cos(venusTheta0) * venusR, zAU: Math.sin(venusTheta0) * venusR };
    const evalMercury = (t: number) => ({
      xAU: Math.cos(mercuryTheta0 + mercuryOmega * t) * mercuryR,
      zAU: Math.sin(mercuryTheta0 + mercuryOmega * t) * mercuryR,
    });

    expect(mercuryOmega * mercuryR).toBeGreaterThan(0.7); // Mercury outruns the shuttle!

    const traj = solveInterceptTrajectory(venus0, 0, 0.7, evalMercury, {
      starMassSolar: 1.0,
      maxMonths: 12,
    });

    expect(traj.durationMonths).toBeGreaterThan(0.2);
    expect(traj.durationMonths).toBeLessThan(2.5);
    expect(traj.durationDays).toBeCloseTo(traj.durationMonths * DAYS_PER_MONTH, 6);

    const start = sampleInterceptTrajectory(traj, 0);
    const end = sampleInterceptTrajectory(traj, 1);
    const mercAtEnd = evalMercury(traj.arrivalTimeMonths);

    expect(Math.hypot(start.xAU - venus0.xAU, start.zAU - venus0.zAU)).toBeLessThan(1e-6);
    expect(Math.hypot(end.xAU - mercAtEnd.xAU, end.zAU - mercAtEnd.zAU)).toBeLessThan(1e-6);
    expect(Math.abs(traj.arcLengthAU - 0.7 * traj.durationMonths)).toBeLessThan(0.02);

    // Every interior sample stays safely outside the Sun
    for (let i = 1; i < 20; i++) {
      const pt = sampleInterceptTrajectory(traj, i / 20);
      expect(Math.hypot(pt.xAU, pt.zAU)).toBeGreaterThanOrEqual(0.12);
    }

    // Departure tangent aligns positively with Venus's prograde velocity
    const kV = keplerCircularVelocityMs(venus0, 1.0);
    const scale = SECONDS_PER_MONTH / AU_METERS;
    const dot = start.vxAU * (kV.vx * scale) + start.vzAU * (kV.vz * scale);
    expect(dot).toBeGreaterThan(0);
    expect(venusOmega).toBeGreaterThan(0);
  });

  it('solves fixed-point open-space transfers arriving exactly at the clicked coordinate', () => {
    const origin = { xAU: 1.0, zAU: 0.0 };
    const target = { xAU: 2.4, zAU: 1.1 };
    const speed = 0.65;

    const traj = solveFixedPointTransfer(origin, target, 3.0, speed, { starMassSolar: 1.0 });
    const start = sampleInterceptTrajectory(traj, 0);
    const end = sampleInterceptTrajectory(traj, 1);

    expect(Math.hypot(start.xAU - origin.xAU, start.zAU - origin.zAU)).toBeLessThan(1e-6);
    expect(Math.hypot(end.xAU - target.xAU, end.zAU - target.zAU)).toBeLessThan(1e-6);
    expect(traj.arcLengthAU / speed).toBeCloseTo(traj.durationMonths, 2);

    // Arc progresses monotonically away from origin
    let prevDist = 0;
    for (let i = 1; i <= 10; i++) {
      const pt = sampleInterceptTrajectory(traj, i / 10);
      const d = Math.hypot(pt.xAU - origin.xAU, pt.zAU - origin.zAU);
      expect(d).toBeGreaterThan(prevDist);
      prevDist = d;
    }
  });

  it('intercepts eccentric, inclined Ceres in full 3D coordinates', () => {
    const earth = { xAU: 1.0, yAU: 0, zAU: 0 };
    const omegaCeres = keplerAngularSpeedRadPerMonth(2.77, 1.0);
    const evalCeres = (t: number) =>
      sampleKeplerOrbit3DAU(2.77, 0.076, 10.6, 80.3, 73.6, 0.8 + omegaCeres * t);

    const traj = solveInterceptTrajectory(earth, 0, 0.65, evalCeres, { starMassSolar: 1.0 });
    const end = sampleInterceptTrajectory(traj, 1);
    const ceresAtEnd = evalCeres(traj.arrivalTimeMonths);

    expect(Math.abs(ceresAtEnd.yAU)).toBeGreaterThan(0.1);
    expect(Math.hypot(end.xAU - ceresAtEnd.xAU, end.yAU - ceresAtEnd.yAU, end.zAU - ceresAtEnd.zAU)).toBeLessThan(1e-5);
    expect(Math.abs(traj.arcLengthAU - 0.65 * traj.durationMonths)).toBeLessThan(0.05);
  });

  it('intercepts eccentric, inclined Pluto beyond 48 months using adaptive outer-system horizon', () => {
    const earth = { xAU: 1.0, yAU: 0, zAU: 0 };
    const omegaPluto = keplerAngularSpeedRadPerMonth(39.5, 1.0);
    const evalPluto = (t: number) =>
      sampleKeplerOrbit3DAU(39.5, 0.249, 17.16, 110.3, 113.8, 1.1 + omegaPluto * t);

    const speed = 0.6;
    const traj = solveInterceptTrajectory(earth, 0, speed, evalPluto, { starMassSolar: 1.0 });
    const end = sampleInterceptTrajectory(traj, 1);
    const plutoAtEnd = evalPluto(traj.arrivalTimeMonths);

    expect(traj.durationMonths).toBeGreaterThan(48);
    expect(Math.abs(plutoAtEnd.yAU)).toBeGreaterThan(1.0);
    expect(Math.hypot(end.xAU - plutoAtEnd.xAU, end.yAU - plutoAtEnd.yAU, end.zAU - plutoAtEnd.zAU)).toBeLessThan(1e-4);
    expect(Math.abs(traj.arcLengthAU - speed * traj.durationMonths)).toBeLessThan(0.15);
  });
});
