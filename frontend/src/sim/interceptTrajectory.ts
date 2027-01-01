/**
 * Zook Astro — Exact 3D Intercept Cubic Hermite Trajectory Solver
 *
 * Pure TypeScript domain module (zero React, zero DOM, zero Three.js).
 * Replaces naive pure-pursuit with a single deterministic 3D intercept curve shared
 * identically by `simLoop.ts` (motion, velocity, arrival), `SystemShips3D.tsx`
 * (dashed predicted arc, queued WEGO arc & wake), and `SystemOrderPreview3D.tsx`
 * (hover preview). Handles eccentric & inclined orbits (Ceres, Pluto, Mercury, etc.)
 * with an adaptive outer-system search horizon.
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
  yAU: number;
  zAU: number;
  vxAU: number;
  vyAU: number;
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
 * Evaluates a 3D cubic Hermite transfer arc at normalized progress `u ∈ [0, 1]`,
 * returning position `(xAU, yAU, zAU)` and exact analytic velocity `(vxAU, vyAU, vzAU)` in AU/month.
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

  const p0y = traj.p0.yAU ?? 0;
  const p1y = traj.p1.yAU ?? 0;
  const m0y = traj.m0.yAU ?? 0;
  const m1y = traj.m1.yAU ?? 0;

  const xAU = h00 * traj.p0.xAU + h10 * traj.m0.xAU + h01 * traj.p1.xAU + h11 * traj.m1.xAU;
  const yAU = h00 * p0y + h10 * m0y + h01 * p1y + h11 * m1y;
  const zAU = h00 * traj.p0.zAU + h10 * traj.m0.zAU + h01 * traj.p1.zAU + h11 * traj.m1.zAU;

  const dh00 = 6 * t2 - 6 * t;
  const dh10 = 3 * t2 - 4 * t + 1;
  const dh01 = -6 * t2 + 6 * t;
  const dh11 = 3 * t2 - 2 * t;
  const invDur = 1 / Math.max(1e-4, traj.durationMonths);

  const vxAU = (dh00 * traj.p0.xAU + dh10 * traj.m0.xAU + dh01 * traj.p1.xAU + dh11 * traj.m1.xAU) * invDur;
  const vyAU = (dh00 * p0y + dh10 * m0y + dh01 * p1y + dh11 * m1y) * invDur;
  const vzAU = (dh00 * traj.p0.zAU + dh10 * traj.m0.zAU + dh01 * traj.p1.zAU + dh11 * traj.m1.zAU) * invDur;

  return { xAU, yAU, zAU, vxAU, vyAU, vzAU };
}

function clampTangent(
  vx: number,
  vy: number,
  vz: number,
  durationMonths: number,
  maxLen: number
): PlanarCoordAU {
  const rawX = vx * durationMonths;
  const rawY = vy * durationMonths;
  const rawZ = vz * durationMonths;
  const mag = Math.hypot(rawX, rawY, rawZ);
  if (mag <= 1e-9 || maxLen <= 1e-9) return { xAU: 0, yAU: 0, zAU: 0 };
  if (mag <= maxLen) return { xAU: rawX, yAU: rawY, zAU: rawZ };
  const s = maxLen / mag;
  return { xAU: rawX * s, yAU: rawY * s, zAU: rawZ * s };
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
  let prevX = p0.xAU;
  let prevY = p0.yAU ?? 0;
  let prevZ = p0.zAU;
  for (let i = 1; i <= ARC_SAMPLES; i++) {
    const pt = sampleInterceptTrajectory(temp, i / ARC_SAMPLES);
    len += Math.hypot(pt.xAU - prevX, pt.yAU - prevY, pt.zAU - prevZ);
    prevX = pt.xAU;
    prevY = pt.yAU;
    prevZ = pt.zAU;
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
    const r = Math.hypot(pt.xAU, pt.yAU, pt.zAU);
    if (r < minR) minR = r;
  }
  return minR;
}

/**
 * Constructs a C1-smooth 3D cubic Hermite transfer arc between `p0` and `p1`,
 * matching departure/arrival 3D orbital tangents and guarding against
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
  const p0y = p0.yAU ?? 0;
  const p1y = p1.yAU ?? 0;
  const normP0: PlanarCoordAU = { xAU: p0.xAU, yAU: p0y, zAU: p0.zAU };
  const normP1: PlanarCoordAU = { xAU: p1.xAU, yAU: p1y, zAU: p1.zAU };

  const chord = Math.hypot(normP1.xAU - normP0.xAU, p1y - p0y, normP1.zAU - normP0.zAU);
  const maxTangent = Math.max(0.001, 0.72 * chord);

  const v0 = opts?.v0AU
    ? { vx: opts.v0AU.xAU, vy: opts.v0AU.yAU ?? 0, vz: opts.v0AU.zAU }
    : (() => {
        const k = keplerCircularVelocityMs(normP0, starMassSolar);
        return { vx: k.vx * MS_TO_AU_PER_MONTH, vy: 0, vz: k.vz * MS_TO_AU_PER_MONTH };
      })();
  const v1 = opts?.v1AU
    ? { vx: opts.v1AU.xAU, vy: opts.v1AU.yAU ?? 0, vz: opts.v1AU.zAU }
    : (() => {
        const k = keplerCircularVelocityMs(normP1, starMassSolar);
        return { vx: k.vx * MS_TO_AU_PER_MONTH, vy: 0, vz: k.vz * MS_TO_AU_PER_MONTH };
      })();

  let m0 = clampTangent(v0.vx, v0.vy, v0.vz, dur, maxTangent);
  let m1 = clampTangent(v1.vx, v1.vy, v1.vz, dur, maxTangent);

  // Solar clearance guard: bow tangents outward around the Sun in the prograde direction.
  const r0 = Math.hypot(normP0.xAU, p0y, normP0.zAU);
  const r1 = Math.hypot(normP1.xAU, p1y, normP1.zAU);
  if (r0 > SOLAR_GUARD_MIN_ENDPOINT_R && r1 > SOLAR_GUARD_MIN_ENDPOINT_R) {
    let minR = minInteriorRadiusAU(normP0, normP1, m0, m1);
    if (minR < SOLAR_GUARD_CLEARANCE_R) {
      const k0 = keplerCircularVelocityMs(normP0, starMassSolar);
      const k1 = keplerCircularVelocityMs(normP1, starMassSolar);
      const p0Len = Math.hypot(k0.vx, k0.vz) || 1;
      const p1Len = Math.hypot(k1.vx, k1.vz) || 1;
      const d0x = k0.vx / p0Len;
      const d0z = k0.vz / p0Len;
      const d1x = k1.vx / p1Len;
      const d1z = k1.vz / p1Len;
      // Blend toward outward prograde curvature until clear of the Sun (max 5 passes).
      for (let attempt = 1; attempt <= 5 && minR < SOLAR_GUARD_CLEARANCE_R; attempt++) {
        const push = (0.35 + attempt * 0.25) * Math.max(chord, 0.35);
        const rad0x = normP0.xAU / r0;
        const rad0y = p0y / r0;
        const rad0z = normP0.zAU / r0;
        const rad1x = normP1.xAU / r1;
        const rad1y = p1y / r1;
        const rad1z = normP1.zAU / r1;
        m0 = {
          xAU: (d0x * 0.8 + rad0x * 0.6) * push,
          yAU: rad0y * 0.6 * push,
          zAU: (d0z * 0.8 + rad0z * 0.6) * push,
        };
        m1 = {
          xAU: (-d1x * 0.8 - rad1x * 0.6) * push,
          yAU: -rad1y * 0.6 * push,
          zAU: (-d1z * 0.8 - rad1z * 0.6) * push,
        };
        minR = minInteriorRadiusAU(normP0, normP1, m0, m1);
      }
    }
  }

  const arcLengthAU = computeArcLengthAU(normP0, normP1, m0, m1);
  return {
    startTimeMonths,
    durationMonths: dur,
    durationDays: dur * DAYS_PER_MONTH,
    arrivalTimeMonths: startTimeMonths + dur,
    p0: normP0,
    p1: normP1,
    m0,
    m1,
    arcLengthAU,
  };
}

/**
 * Solves the earliest exact moving-target 3D intercept Hermite trajectory such that
 * `arcLength(tau*) === speedAUPerMonth * tau*` and `P(1) === evalTargetAtTime(start + tau*)`.
 *
 * Uses symmetric central-difference 3D target velocity so arrival tangents accurately
 * match eccentric & inclined orbits (Ceres, Pluto, Mercury, etc.), and scales the
 * default search horizon adaptively for outer-system targets beyond 48 months.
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
  const p0: PlanarCoordAU = { xAU: originAU.xAU, yAU: originAU.yAU ?? 0, zAU: originAU.zAU };
  const pNow = evalTargetAtTime(startTimeMonths);
  const pNowY = pNow.yAU ?? 0;

  if (Math.hypot(pNow.xAU - p0.xAU, pNowY - (p0.yAU ?? 0), pNow.zAU - p0.zAU) <= 0.005) {
    return buildHermiteTransferArc(p0, pNow, startTimeMonths, 1 / DAYS_PER_MONTH, {
      starMassSolar,
      v0AU: opts?.v0AU,
    });
  }

  const r0 = Math.hypot(p0.xAU, p0.yAU ?? 0, p0.zAU);
  const rTarget = Math.hypot(pNow.xAU, pNowY, pNow.zAU);
  const maxMonths = opts?.maxDays
    ? Math.max(1 / DAYS_PER_MONTH, opts.maxDays / DAYS_PER_MONTH)
    : opts?.maxMonths !== undefined
      ? Math.max(1, opts.maxMonths)
      : Math.max(60, Math.min(600, Math.ceil(((r0 + rTarget * 1.45 + 4) / speed) * 2.2)));

  // Check planet-orbit intercept ticks at 1-day resolution up to 48 months, then adaptively 5 days.
  const hasExplicitStep = opts?.scanStepDays !== undefined || opts?.scanStepMonths !== undefined;
  const baseScanStep = opts?.scanStepDays !== undefined
    ? Math.max(0.25, opts.scanStepDays) / DAYS_PER_MONTH
    : opts?.scanStepMonths !== undefined
      ? Math.max(0.25 / DAYS_PER_MONTH, opts.scanStepMonths)
      : 1 / DAYS_PER_MONTH;
  const velEps = 0.01;

  const evalResidual = (tau: number): { arc: InterceptTrajectory; residual: number } => {
    const tArr = startTimeMonths + tau;
    const p1 = evalTargetAtTime(tArr);
    const pPrev = evalTargetAtTime(tArr - velEps);
    const pNext = evalTargetAtTime(tArr + velEps);
    const v1AU: PlanarCoordAU = {
      xAU: (pNext.xAU - pPrev.xAU) / (2 * velEps),
      yAU: ((pNext.yAU ?? 0) - (pPrev.yAU ?? 0)) / (2 * velEps),
      zAU: (pNext.zAU - pPrev.zAU) / (2 * velEps),
    };
    const arc = buildHermiteTransferArc(p0, p1, startTimeMonths, tau, {
      starMassSolar,
      v0AU: opts?.v0AU,
      v1AU,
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
  for (let tau = tauLo + baseScanStep; tau <= maxMonths; ) {
    const curr = evalResidual(tau);
    lastEval = curr;
    if (curr.residual <= 0) {
      tauHi = tau;
      found = true;
      break;
    }
    tauLo = tau;
    prev = curr;
    const step = hasExplicitStep || tau < 48 ? baseScanStep : Math.max(baseScanStep, 5 / DAYS_PER_MONTH);
    tau += step;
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
 * Solves a smooth 3D Hermite transfer arriving at an exact fixed open-space coordinate `targetAU`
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
  const p0: PlanarCoordAU = { xAU: originAU.xAU, yAU: originAU.yAU ?? 0, zAU: originAU.zAU };
  const p1: PlanarCoordAU = { xAU: targetAU.xAU, yAU: targetAU.yAU ?? 0, zAU: targetAU.zAU };
  const chord = Math.hypot(p1.xAU - p0.xAU, (p1.yAU ?? 0) - (p0.yAU ?? 0), p1.zAU - p0.zAU);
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
