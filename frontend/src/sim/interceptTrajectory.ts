/**
 * Zook Astro — Exact Intercept Cubic Hermite Trajectory Solver
 *
 * Pure TypeScript domain module (zero React, zero DOM, zero Three.js).
 * Replaces naive pure-pursuit with a single deterministic intercept curve shared
 * identically by `simLoop.ts` (motion, velocity, arrival), `SystemShips3D.tsx`
 * (dashed predicted arc & wake), and `SystemOrderPreview3D.tsx` (hover preview).
 */

import { clamp } from '../core/math/mathUtils';
import {
  AU_METERS,
  DAYS_PER_MONTH,
  keplerCircularVelocityMs,
  SECONDS_PER_MONTH,
  type PlanarCoordAU,
} from './propulsion';

export interface InterceptTrajectory {
  startTimeMonths: number;
  durationMonths: number;
  durationDays: number;
  arrivalTimeMonths: number;
  p0: PlanarCoordAU;
  p1: PlanarCoordAU;
  m0: PlanarCoordAU;
  m1: PlanarCoordAU;
  arcLengthAU: number;
}

export interface SampledInterceptPoint {
  xAU: number;
  zAU: number;
  vxAU: number;
  vzAU: number;
}

export interface HermiteArcOptions {
  starMassSolar?: number;
  v0AU?: PlanarCoordAU;
  v1AU?: PlanarCoordAU;
}

export interface InterceptSolveOptions {
  starMassSolar?: number;
  v0AU?: PlanarCoordAU;
  maxMonths?: number;
  maxDays?: number;
  scanStepMonths?: number;
  scanStepDays?: number;
}

const MS_TO_AU_PER_MONTH = SECONDS_PER_MONTH / AU_METERS;
const ARC_SAMPLES = 16;
const SOLAR_GUARD_MIN_ENDPOINT_R = 0.18;
const SOLAR_GUARD_CLEARANCE_R = 0.14;

/**
 * Evaluates a cubic Hermite transfer arc at normalized progress `u ∈ [0, 1]`,
 * returning position `(xAU, zAU)` and exact analytic velocity `(vxAU, vzAU)` in AU/month.
 */
export function sampleInterceptTrajectory(
  traj: InterceptTrajectory,
  u: number
): SampledInterceptPoint {
  const t = clamp(u, 0, 1);
  const t2 = t * t;
  const t3 = t2 * t;

  const h00 = 2 * t3 - 3 * t2 + 1;
  const h10 = t3 - 2 * t2 + t;
  const h01 = -2 * t3 + 3 * t2;
  const h11 = t3 - t2;

  const xAU = h00 * traj.p0.xAU + h10 * traj.m0.xAU + h01 * traj.p1.xAU + h11 * traj.m1.xAU;
  const zAU = h00 * traj.p0.zAU + h10 * traj.m0.zAU + h01 * traj.p1.zAU + h11 * traj.m1.zAU;

  const dh00 = 6 * t2 - 6 * t;
  const dh10 = 3 * t2 - 4 * t + 1;
  const dh01 = -6 * t2 + 6 * t;
  const dh11 = 3 * t2 - 2 * t;
  const invDur = 1 / Math.max(1e-4, traj.durationMonths);

  const vxAU = (dh00 * traj.p0.xAU + dh10 * traj.m0.xAU + dh01 * traj.p1.xAU + dh11 * traj.m1.xAU) * invDur;
  const vzAU = (dh00 * traj.p0.zAU + dh10 * traj.m0.zAU + dh01 * traj.p1.zAU + dh11 * traj.m1.zAU) * invDur;

  return { xAU, zAU, vxAU, vzAU };
}

function clampTangent(
  vx: number,
  vz: number,
  durationMonths: number,
  maxLen: number
): PlanarCoordAU {
  const rawX = vx * durationMonths;
  const rawZ = vz * durationMonths;
  const mag = Math.hypot(rawX, rawZ);
  if (mag <= 1e-9 || maxLen <= 1e-9) return { xAU: 0, zAU: 0 };
  if (mag <= maxLen) return { xAU: rawX, zAU: rawZ };
  const s = maxLen / mag;
  return { xAU: rawX * s, zAU: rawZ * s };
}

function computeArcLengthAU(
  p0: PlanarCoordAU,
  p1: PlanarCoordAU,
  m0: PlanarCoordAU,
  m1: PlanarCoordAU
): number {
  const temp: InterceptTrajectory = {
    startTimeMonths: 0,
    durationMonths: 1,
    durationDays: DAYS_PER_MONTH,
    arrivalTimeMonths: 1,
    p0,
    p1,
    m0,
    m1,
    arcLengthAU: 0,
  };
  let len = 0;
  let prev = p0;
  for (let i = 1; i <= ARC_SAMPLES; i++) {
    const pt = sampleInterceptTrajectory(temp, i / ARC_SAMPLES);
    len += Math.hypot(pt.xAU - prev.xAU, pt.zAU - prev.zAU);
    prev = pt;
  }
  return len;
}

function minInteriorRadiusAU(
  p0: PlanarCoordAU,
  p1: PlanarCoordAU,
  m0: PlanarCoordAU,
  m1: PlanarCoordAU
): number {
  const temp: InterceptTrajectory = {
    startTimeMonths: 0,
    durationMonths: 1,
    durationDays: DAYS_PER_MONTH,
    arrivalTimeMonths: 1,
    p0,
    p1,
    m0,
    m1,
    arcLengthAU: 0,
  };
  let minR = Infinity;
  const probes = [0.2, 0.35, 0.5, 0.65, 0.8];
  for (let i = 0; i < probes.length; i++) {
    const pt = sampleInterceptTrajectory(temp, probes[i]);
    const r = Math.hypot(pt.xAU, pt.zAU);
    if (r < minR) minR = r;
  }
  return minR;
}

/**
 * Constructs a C1-smooth cubic Hermite transfer arc between `p0` and `p1`,
 * matching departure/arrival Keplerian orbital tangents and guarding against
 * passing through the host star.
 */
export function buildHermiteTransferArc(
  p0: PlanarCoordAU,
  p1: PlanarCoordAU,
  startTimeMonths: number,
  durationMonths: number,
  opts?: HermiteArcOptions
): InterceptTrajectory {
  const dur = Math.max(0.01, durationMonths);
  const starMassSolar = opts?.starMassSolar ?? 1.0;
  const chord = Math.hypot(p1.xAU - p0.xAU, p1.zAU - p0.zAU);
  const maxTangent = Math.max(0.001, 0.72 * chord);

  const v0 = opts?.v0AU
    ? { vx: opts.v0AU.xAU, vz: opts.v0AU.zAU }
    : (() => {
        const k = keplerCircularVelocityMs(p0, starMassSolar);
        return { vx: k.vx * MS_TO_AU_PER_MONTH, vz: k.vz * MS_TO_AU_PER_MONTH };
      })();
  const v1 = opts?.v1AU
    ? { vx: opts.v1AU.xAU, vz: opts.v1AU.zAU }
    : (() => {
        const k = keplerCircularVelocityMs(p1, starMassSolar);
        return { vx: k.vx * MS_TO_AU_PER_MONTH, vz: k.vz * MS_TO_AU_PER_MONTH };
      })();

  let m0 = clampTangent(v0.vx, v0.vz, dur, maxTangent);
  let m1 = clampTangent(v1.vx, v1.vz, dur, maxTangent);

  // Solar clearance guard: bow tangents outward around the Sun in the prograde direction.
  const r0 = Math.hypot(p0.xAU, p0.zAU);
  const r1 = Math.hypot(p1.xAU, p1.zAU);
  if (r0 > SOLAR_GUARD_MIN_ENDPOINT_R && r1 > SOLAR_GUARD_MIN_ENDPOINT_R) {
    let minR = minInteriorRadiusAU(p0, p1, m0, m1);
    if (minR < SOLAR_GUARD_CLEARANCE_R) {
      const k0 = keplerCircularVelocityMs(p0, starMassSolar);
      const k1 = keplerCircularVelocityMs(p1, starMassSolar);
      const p0Len = Math.hypot(k0.vx, k0.vz) || 1;
      const p1Len = Math.hypot(k1.vx, k1.vz) || 1;
      const d0x = k0.vx / p0Len;
      const d0z = k0.vz / p0Len;
      const d1x = k1.vx / p1Len;
      const d1z = k1.vz / p1Len;
      // Blend toward outward prograde curvature until clear of the Sun (max 5 passes).
      for (let attempt = 1; attempt <= 5 && minR < SOLAR_GUARD_CLEARANCE_R; attempt++) {
        const push = (0.35 + attempt * 0.25) * Math.max(chord, 0.35);
        const rad0x = p0.xAU / r0;
        const rad0z = p0.zAU / r0;
        const rad1x = p1.xAU / r1;
        const rad1z = p1.zAU / r1;
        m0 = { xAU: (d0x * 0.8 + rad0x * 0.6) * push, zAU: (d0z * 0.8 + rad0z * 0.6) * push };
        m1 = { xAU: (-d1x * 0.8 - rad1x * 0.6) * push, zAU: (-d1z * 0.8 - rad1z * 0.6) * push };
        minR = minInteriorRadiusAU(p0, p1, m0, m1);
      }
    }
  }

  const arcLengthAU = computeArcLengthAU(p0, p1, m0, m1);
  return {
    startTimeMonths,
    durationMonths: dur,
    durationDays: dur * DAYS_PER_MONTH,
    arrivalTimeMonths: startTimeMonths + dur,
    p0: { xAU: p0.xAU, zAU: p0.zAU },
    p1: { xAU: p1.xAU, zAU: p1.zAU },
    m0,
    m1,
    arcLengthAU,
  };
}

/**
 * Solves the earliest exact moving-target intercept Hermite trajectory such that
 * `arcLength(tau*) === speedAUPerMonth * tau*` and `P(1) === evalTargetAtTime(start + tau*)`.
 */
export function solveInterceptTrajectory(
  originAU: PlanarCoordAU,
  startTimeMonths: number,
  speedAUPerMonth: number,
  evalTargetAtTime: (tMonths: number) => PlanarCoordAU,
  opts?: InterceptSolveOptions
): InterceptTrajectory {
  const speed = Math.max(0.05, speedAUPerMonth);
  const starMassSolar = opts?.starMassSolar ?? 1.0;
  const maxMonths = opts?.maxDays
    ? Math.max(1 / DAYS_PER_MONTH, opts.maxDays / DAYS_PER_MONTH)
    : Math.max(1, opts?.maxMonths ?? 48);
  // Check planet-orbit intercept ticks at 1-day resolution by default.
  const scanStep = opts?.scanStepDays !== undefined
    ? Math.max(0.25, opts.scanStepDays) / DAYS_PER_MONTH
    : opts?.scanStepMonths !== undefined
      ? Math.max(0.25 / DAYS_PER_MONTH, opts.scanStepMonths)
      : 1 / DAYS_PER_MONTH;

  const p0 = { xAU: originAU.xAU, zAU: originAU.zAU };
  const pNow = evalTargetAtTime(startTimeMonths);
  if (Math.hypot(pNow.xAU - p0.xAU, pNow.zAU - p0.zAU) <= 0.005) {
    return buildHermiteTransferArc(p0, pNow, startTimeMonths, 1 / DAYS_PER_MONTH, {
      starMassSolar,
      v0AU: opts?.v0AU,
    });
  }

  const evalResidual = (tau: number): { arc: InterceptTrajectory; residual: number } => {
    const p1 = evalTargetAtTime(startTimeMonths + tau);
    const arc = buildHermiteTransferArc(p0, p1, startTimeMonths, tau, {
      starMassSolar,
      v0AU: opts?.v0AU,
    });
    return { arc, residual: arc.arcLengthAU - speed * tau };
  };

  let tauLo = 1 / DAYS_PER_MONTH;
  let prev = evalResidual(tauLo);
  if (prev.residual <= 0) {
    return prev.arc;
  }

  let tauHi = tauLo;
  let found = false;
  let lastEval = prev;
  for (let tau = tauLo + scanStep; tau <= maxMonths; tau += scanStep) {
    const curr = evalResidual(tau);
    lastEval = curr;
    if (curr.residual <= 0) {
      tauHi = tau;
      found = true;
      break;
    }
    tauLo = tau;
    prev = curr;
  }

  if (!found) {
    return lastEval.arc;
  }

  // 12 bisection iterations pinpoint tau* to < ~1e-4 months.
  let lo = tauLo;
  let hi = tauHi;
  let bestArc = lastEval.arc;
  for (let i = 0; i < 12; i++) {
    const mid = 0.5 * (lo + hi);
    const res = evalResidual(mid);
    bestArc = res.arc;
    if (res.residual > 0) {
      lo = mid;
    } else {
      hi = mid;
    }
  }
  return bestArc;
}

/**
 * Solves a smooth Hermite transfer arriving at an exact fixed open-space coordinate `targetAU`
 * (keeping the cursor reticle sitting directly over the intercept point).
 */
export function solveFixedPointTransfer(
  originAU: PlanarCoordAU,
  targetAU: PlanarCoordAU,
  startTimeMonths: number,
  speedAUPerMonth: number,
  opts?: HermiteArcOptions
): InterceptTrajectory {
  const speed = Math.max(0.05, speedAUPerMonth);
  const p0 = { xAU: originAU.xAU, zAU: originAU.zAU };
  const p1 = { xAU: targetAU.xAU, zAU: targetAU.zAU };
  const chord = Math.hypot(p1.xAU - p0.xAU, p1.zAU - p0.zAU);
  if (chord <= 0.005) {
    return buildHermiteTransferArc(p0, p1, startTimeMonths, 0.01, opts);
  }

  let tau = Math.max(0.02, chord / speed);
  let arc = buildHermiteTransferArc(p0, p1, startTimeMonths, tau, opts);
  for (let i = 0; i < 3; i++) {
    tau = Math.max(0.02, arc.arcLengthAU / speed);
    arc = buildHermiteTransferArc(p0, p1, startTimeMonths, tau, opts);
  }
  return arc;
}
