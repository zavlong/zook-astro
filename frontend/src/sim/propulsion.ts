/**
 * Zook Astro — Hard-Sci-Fi Ship Propulsion, Tsiolkovsky Mass-Fraction &
 * Minimum-Time Transit (ETA) Solver
 *
 * Pure TypeScript domain module (zero React, zero DOM, zero Three.js).
 */

export const AU_METERS = 149_597_870_700;
export const STANDARD_GRAVITY = 9.80665;
export const SECONDS_PER_DAY = 86_400;
export const SECONDS_PER_MONTH = 30.4375 * SECONDS_PER_DAY;
export const BENCHMARK_DISTANCES_AU = [0.1, 1.0, 10.0] as const;

export interface ShipPropulsionSpec {
  /** Base hull + fitted component dry mass in metric tonnes. */
  dryMassT: number;
  /** Propellant tank mass in metric tonnes (adds to wet mass). */
  fuelMassT: number;
  /** Total engine thrust in Newtons. */
  thrustN: number;
  /** Effective exhaust velocity v_e in m/s (tech tier). */
  exhaustVelocityMs: number;
  /** Optional propulsion electrical power draw in kW. */
  powerDrawKw?: number;
}

export interface DerivedKinematics {
  dryMassT: number;
  fuelMassT: number;
  wetMassT: number;
  massRatio: number;
  initialAccelMs2: number;
  initialAccelG: number;
  finalAccelMs2: number;
  finalAccelG: number;
  deltaVMs: number;
  deltaVKms: number;
  maxCruiseSpeedMs: number;
  maxCruiseSpeedKms: number;
  /** Short-hop agility / evasion proxy [0..100] derived from initial acceleration (g). */
  evasionScore: number;
}

export type TransitRegime = 'brachistochrone' | 'burn_coast_brake';
export type TransitPhase = 'burn' | 'coast' | 'brake';

export interface TransitProfile {
  regime: TransitRegime;
  etaSeconds: number;
  peakVelocity: number;
  burnTime: number;
  coastTime: number;
  brakeTime: number;
  burnFrac: number;
  coastFrac: number;
  brakeFrac: number;
  deltaVUsed: number;
  remainingDeltaV: number;
  oneWayNoBrake: boolean;
  asymmetricMass: boolean;
}

export interface SampledTransitMotion {
  /** Distance traveled normalized [0..1]. */
  progressFrac: number;
  phase: TransitPhase;
  velocityMs: number;
  plumeOn: boolean;
  flipped: boolean;
}

export interface BenchmarkEtaEntry {
  distanceAU: number;
  distanceM: number;
  profile: TransitProfile;
  etaLabel: string;
}

/**
 * Derives fundamental rocket kinematics from dry mass, fuel mass, thrust, and v_e.
 */
export function deriveShipKinematics(spec: ShipPropulsionSpec): DerivedKinematics {
  const dryMassT = Math.max(0.1, spec.dryMassT);
  const fuelMassT = Math.max(0, spec.fuelMassT);
  const wetMassT = dryMassT + fuelMassT;
  const massRatio = wetMassT / dryMassT;
  const thrustN = Math.max(1, spec.thrustN);
  const exhaustVelocityMs = Math.max(100, spec.exhaustVelocityMs);

  const initialAccelMs2 = thrustN / (wetMassT * 1000);
  const finalAccelMs2 = thrustN / (dryMassT * 1000);
  const initialAccelG = initialAccelMs2 / STANDARD_GRAVITY;
  const finalAccelG = finalAccelMs2 / STANDARD_GRAVITY;

  const deltaVMs = exhaustVelocityMs * Math.log(massRatio);
  const maxCruiseSpeedMs = 0.5 * deltaVMs;

  // Smooth diminishing-returns evasion/agility score from initial acceleration in g
  const evasionScore = Math.max(
    1,
    Math.min(100, Math.round(100 * (1 - Math.exp(-initialAccelG * 4.5))))
  );

  return {
    dryMassT: Math.round(dryMassT * 10) / 10,
    fuelMassT: Math.round(fuelMassT * 10) / 10,
    wetMassT: Math.round(wetMassT * 10) / 10,
    massRatio: Math.round(massRatio * 1000) / 1000,
    initialAccelMs2,
    initialAccelG,
    finalAccelMs2,
    finalAccelG,
    deltaVMs,
    deltaVKms: deltaVMs / 1000,
    maxCruiseSpeedMs,
    maxCruiseSpeedKms: maxCruiseSpeedMs / 1000,
    evasionScore,
  };
}

/**
 * Minimum-time legal trajectory solver between two orbital nodes separated by `distance` (meters).
 *
 * - Symmetric mode (`brakeAccel` omitted): exact brachistochrone ↔ burn–coast–brake crossover
 *   at `deltaV === 2 * sqrt(accel * distance)` (or `sqrt(2 * accel * distance)` if `oneWayNoBrake`).
 * - Optional asymmetric mass mode (`brakeAccel > 0` when `!oneWayNoBrake`): departure accelerates
 *   at `accel = F / m_wet` and arrival decelerates at `brakeAccel = F / m_dry`.
 */
export function computeTransitProfile(
  distance: number,
  accel: number,
  deltaV: number,
  oneWayNoBrake = false,
  opts?: { brakeAccel?: number }
): TransitProfile {
  const d = Math.max(0, distance);
  const a1 = Math.max(1e-6, accel);
  const dv = Math.max(0, deltaV);

  if (d <= 0) {
    return {
      regime: 'brachistochrone',
      etaSeconds: 0,
      peakVelocity: 0,
      burnTime: 0,
      coastTime: 0,
      brakeTime: 0,
      burnFrac: 0,
      coastFrac: 0,
      brakeFrac: 0,
      deltaVUsed: 0,
      remainingDeltaV: dv,
      oneWayNoBrake,
      asymmetricMass: false,
    };
  }

  const useAsym =
    !oneWayNoBrake &&
    opts?.brakeAccel !== undefined &&
    Number.isFinite(opts.brakeAccel) &&
    opts.brakeAccel > 0 &&
    Math.abs(opts.brakeAccel - a1) > 1e-9;

  const a2 = useAsym ? opts!.brakeAccel! : a1;
  const vCap = oneWayNoBrake ? dv : 0.5 * dv;

  // Crossover velocity where burn (+ brake) distance exactly equals `distance`
  const vBrach = oneWayNoBrake
    ? Math.sqrt(2 * a1 * d)
    : useAsym
      ? Math.sqrt((2 * d * a1 * a2) / (a1 + a2))
      : Math.sqrt(a1 * d);
  const maxBrachDV = oneWayNoBrake ? vBrach : 2 * vBrach;

  // Case A: Thrust-limited continuous brachistochrone
  if (dv >= maxBrachDV) {
    const burnTime = vBrach / a1;
    const brakeTime = oneWayNoBrake ? 0 : vBrach / a2;
    const etaSeconds = burnTime + brakeTime;
    const safeEta = Math.max(1e-9, etaSeconds);
    return {
      regime: 'brachistochrone',
      etaSeconds,
      peakVelocity: vBrach,
      burnTime,
      coastTime: 0,
      brakeTime,
      burnFrac: burnTime / safeEta,
      coastFrac: 0,
      brakeFrac: brakeTime / safeEta,
      deltaVUsed: maxBrachDV,
      remainingDeltaV: Math.max(0, dv - maxBrachDV),
      oneWayNoBrake,
      asymmetricMass: useAsym,
    };
  }

  // Case B: Δv-limited burn–coast–brake
  if (vCap <= 1e-9) {
    return {
      regime: 'burn_coast_brake',
      etaSeconds: Infinity,
      peakVelocity: 0,
      burnTime: 0,
      coastTime: Infinity,
      brakeTime: 0,
      burnFrac: 0,
      coastFrac: 1,
      brakeFrac: 0,
      deltaVUsed: 0,
      remainingDeltaV: 0,
      oneWayNoBrake,
      asymmetricMass: useAsym,
    };
  }

  const burnTime = vCap / a1;
  const brakeTime = oneWayNoBrake ? 0 : vCap / a2;
  const burnDist = 0.5 * a1 * burnTime * burnTime;
  const brakeDist = oneWayNoBrake ? 0 : 0.5 * a2 * brakeTime * brakeTime;
  const coastDist = Math.max(0, d - burnDist - brakeDist);
  const coastTime = coastDist / vCap;
  const etaSeconds = burnTime + coastTime + brakeTime;
  const safeEta = Math.max(1e-9, etaSeconds);

  return {
    regime: 'burn_coast_brake',
    etaSeconds,
    peakVelocity: vCap,
    burnTime,
    coastTime,
    brakeTime,
    burnFrac: burnTime / safeEta,
    coastFrac: coastTime / safeEta,
    brakeFrac: brakeTime / safeEta,
    deltaVUsed: dv,
    remainingDeltaV: 0,
    oneWayNoBrake,
    asymmetricMass: useAsym,
  };
}

/**
 * Samples a ship's kinematic position, velocity, phase, engine plume state, and 180° flip
 * orientation at normalized elapsed time `elapsedFrac ∈ [0, 1]`.
 */
export function sampleTransitMotion(
  profile: TransitProfile,
  elapsedFrac: number,
  distance: number,
  accel: number,
  brakeAccel?: number
): SampledTransitMotion {
  const f = Math.max(0, Math.min(1, elapsedFrac));
  if (!Number.isFinite(profile.etaSeconds) || profile.etaSeconds <= 0 || distance <= 0) {
    return { progressFrac: f, phase: 'coast', velocityMs: 0, plumeOn: false, flipped: false };
  }

  const t = f * profile.etaSeconds;
  const a1 = Math.max(1e-6, accel);
  const a2 = brakeAccel && brakeAccel > 0 && !profile.oneWayNoBrake ? brakeAccel : a1;
  const dBurn = 0.5 * a1 * profile.burnTime * profile.burnTime;
  const dCoast = profile.peakVelocity * profile.coastTime;

  if (t <= profile.burnTime || profile.burnTime >= profile.etaSeconds) {
    const s = 0.5 * a1 * t * t;
    return {
      progressFrac: Math.max(0, Math.min(1, s / distance)),
      phase: 'burn',
      velocityMs: a1 * t,
      plumeOn: true,
      flipped: false,
    };
  }

  if (t <= profile.burnTime + profile.coastTime) {
    const tc = t - profile.burnTime;
    const s = dBurn + profile.peakVelocity * tc;
    return {
      progressFrac: Math.max(0, Math.min(1, s / distance)),
      phase: 'coast',
      velocityMs: profile.peakVelocity,
      plumeOn: false,
      flipped: false,
    };
  }

  const tb = t - profile.burnTime - profile.coastTime;
  const s = dBurn + dCoast + profile.peakVelocity * tb - 0.5 * a2 * tb * tb;
  return {
    progressFrac: Math.max(0, Math.min(1, s / distance)),
    phase: 'brake',
    velocityMs: Math.max(0, profile.peakVelocity - a2 * tb),
    plumeOn: true,
    flipped: true,
  };
}

export function formatEtaDuration(etaSeconds: number): string {
  if (!Number.isFinite(etaSeconds)) return '∞';
  if (etaSeconds < 3600) return `${Math.max(1, Math.round(etaSeconds / 60))}m`;
  const hours = etaSeconds / 3600;
  if (hours < 48) return `${hours.toFixed(hours < 10 ? 1 : 0)}h`;
  const days = hours / 24;
  if (days < 90) return `${days.toFixed(days < 10 ? 1 : 0)}d`;
  const months = etaSeconds / SECONDS_PER_MONTH;
  if (months < 36) return `${months.toFixed(months < 10 ? 1 : 0)} mo`;
  return `${(months / 12).toFixed(1)} yr`;
}

export function computeBenchmarkEtas(
  kin: DerivedKinematics,
  opts?: { oneWayNoBrake?: boolean; asymmetricMass?: boolean }
): BenchmarkEtaEntry[] {
  const oneWay = Boolean(opts?.oneWayNoBrake);
  const brakeAccel = opts?.asymmetricMass && !oneWay ? kin.finalAccelMs2 : undefined;
  return BENCHMARK_DISTANCES_AU.map((distanceAU) => {
    const distanceM = distanceAU * AU_METERS;
    const profile = computeTransitProfile(distanceM, kin.initialAccelMs2, kin.deltaVMs, oneWay, {
      brakeAccel,
    });
    return {
      distanceAU,
      distanceM,
      profile,
      etaLabel: formatEtaDuration(profile.etaSeconds),
    };
  });
}
