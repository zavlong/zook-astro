/**
 * Zook Astro — Hard-Sci-Fi Ship Propulsion, Tsiolkovsky Mass-Fraction &
 * Minimum-Time Transit (ETA) Solver
 *
 * Pure TypeScript domain module (zero React, zero DOM, zero Three.js).
 */

export const AU_METERS = 149_597_870_700;
export const STANDARD_GRAVITY = 9.80665;
export const SECONDS_PER_DAY = 86_400;
export const DAYS_PER_MONTH = 30.4375;
export const SECONDS_PER_MONTH = DAYS_PER_MONTH * SECONDS_PER_DAY;
export const BENCHMARK_DISTANCES_AU = [0.1, 1.0, 10.0, 40.0] as const;

export const SOLAR_MU_M3_S2 = 1.3271244e20;
export const SOLAR_MASS_TONNES = 1.98847e27;
export const EARTH_MASS_KG = 5.9722e24;
export const EARTH_RADIUS_M = 6_371_000;
export const EARTH_MU_M3_S2 = 3.986004418e14;
export const SOLAR_MASS_EARTHS = 332_946.0487;
export const EARTH_ORBITAL_VELOCITY_MS = Math.sqrt(SOLAR_MU_M3_S2 / AU_METERS);

export interface PlanarCoordAU {
  xAU: number;
  yAU?: number;
  zAU: number;
}

export interface OrbitalVelocitySample {
  vx: number;
  vz: number;
  speedMs: number;
  radiusAU: number;
}

export interface PlanetGravityBody {
  id: string;
  posAU: PlanarCoordAU;
  massEarth?: number;
  gravityG?: number;
  radiusEarth?: number;
  orbitAU?: number;
  soiRadiusAU?: number;
}

export interface PlanetaryOrbitalVelocitySample {
  vx: number;
  vz: number;
  speedMs: number;
  solarVelocity: OrbitalVelocitySample;
  planetVelocity: OrbitalVelocitySample;
  nearestPlanetId: string | null;
  distAU: number;
  soiRadiusAU: number;
  weight: number;
}

export interface DummyPlanetArrivalPrediction {
  predictedTargetAU: PlanarCoordAU;
  orbitalVelocityMs: number;
  deltaAngleRad: number;
  radiusAU: number;
}

export interface OrbitalTransitProfileResult {
  profile: TransitProfile;
  targetOrbitalVelocity: OrbitalVelocitySample;
  arrivalVelocityProjectedMs: number;
  effectiveArrivalVelocityMs: number;
  distanceM: number;
  planetGravityWeight?: number;
  nearestPlanetId?: string | null;
}

/**
 * Estimates a planet's mass in Earth masses from explicit `massEarth` or
 * exact surface-gravity scaling `g/g_earth = (M/M_earth) / (R/R_earth)^2`.
 */
export function estimatePlanetMassEarth(
  body: Pick<PlanetGravityBody, 'massEarth' | 'gravityG' | 'radiusEarth'>
): number {
  if (body.massEarth !== undefined && Number.isFinite(body.massEarth) && body.massEarth > 0) {
    return body.massEarth;
  }
  const g = Math.max(1e-4, body.gravityG ?? 1);
  const r = Math.max(0.05, body.radiusEarth ?? 1);
  return Math.max(1e-6, g * r * r);
}

/**
 * Returns a planet's Sphere of Influence radius in AU using explicit override
 * or the Laplace SOI formula: `a * (m_p / M_star)^(2/5)`.
 */
export function computePlanetSoiRadiusAU(
  body: Pick<PlanetGravityBody, 'soiRadiusAU' | 'orbitAU' | 'posAU' | 'massEarth' | 'gravityG' | 'radiusEarth'>,
  starMassSolar = 1
): number {
  if (body.soiRadiusAU !== undefined && Number.isFinite(body.soiRadiusAU) && body.soiRadiusAU > 0) {
    return body.soiRadiusAU;
  }
  const a =
    body.orbitAU !== undefined && body.orbitAU > 0
      ? body.orbitAU
      : Math.max(0.02, Math.hypot(body.posAU.xAU, body.posAU.zAU));
  const massEarth = estimatePlanetMassEarth(body);
  const starEarths = Math.max(0.01, starMassSolar) * SOLAR_MASS_EARTHS;
  return a * Math.pow(massEarth / starEarths, 0.4);
}

/**
 * Computes the circular prograde orbital velocity vector (m/s) around a planet
 * at `shipPosAU`, with safe planetary surface floor preventing div-by-zero / NaN.
 */
export function computePlanetCircularVelocityMs(
  shipPosAU: PlanarCoordAU,
  planet: PlanetGravityBody,
  distAU?: number
): OrbitalVelocitySample {
  const rx = shipPosAU.xAU - planet.posAU.xAU;
  const rz = shipPosAU.zAU - planet.posAU.zAU;
  const dist = distAU !== undefined ? distAU : Math.hypot(rx, rz);
  const minOrbitM = Math.max(1.15 * Math.max(0.05, planet.radiusEarth ?? 1) * EARTH_RADIUS_M, 1_000_000);
  const rMeters = Math.max(minOrbitM, dist * AU_METERS);
  const muPlanet = estimatePlanetMassEarth(planet) * EARTH_MU_M3_S2;
  const speedMs = Math.sqrt(muPlanet / rMeters);

  let tx: number;
  let tz: number;
  if (dist > 1e-9) {
    tx = -rz / dist;
    tz = rx / dist;
  } else {
    const pr = Math.hypot(planet.posAU.xAU, planet.posAU.zAU);
    if (pr > 1e-6) {
      tx = -planet.posAU.zAU / pr;
      tz = planet.posAU.xAU / pr;
    } else {
      tx = 0;
      tz = 1;
    }
  }

  return {
    vx: tx * speedMs,
    vz: tz * speedMs,
    speedMs,
    radiusAU: dist,
  };
}

/**
 * Computes smooth planetary SOI gravity-blended orbital velocity:
 *   const dist = distance(ship, nearestPlanet);
 *   const weight = dist < soiRadius ? 1 - dist / soiRadius : 0;
 *   const vTotal = vSolarOrbit + vPlanetOrbit(nearestPlanet, dist) * weight;
 */
export function computeBlendedOrbitalVelocityMs(
  shipPosAU: PlanarCoordAU,
  planets: readonly PlanetGravityBody[],
  starMassSolar = 1,
  shipMassT = 0
): PlanetaryOrbitalVelocitySample {
  const vSolarOrbit = keplerCircularVelocityMs(shipPosAU, starMassSolar, shipMassT);
  if (planets.length === 0) {
    return {
      vx: vSolarOrbit.vx,
      vz: vSolarOrbit.vz,
      speedMs: vSolarOrbit.speedMs,
      solarVelocity: vSolarOrbit,
      planetVelocity: { vx: 0, vz: 0, speedMs: 0, radiusAU: Infinity },
      nearestPlanetId: null,
      distAU: Infinity,
      soiRadiusAU: 0,
      weight: 0,
    };
  }

  let nearestPlanet = planets[0];
  let dist = Math.hypot(
    shipPosAU.xAU - nearestPlanet.posAU.xAU,
    shipPosAU.zAU - nearestPlanet.posAU.zAU
  );
  for (let i = 1; i < planets.length; i++) {
    const p = planets[i];
    const d = Math.hypot(shipPosAU.xAU - p.posAU.xAU, shipPosAU.zAU - p.posAU.zAU);
    if (d < dist) {
      dist = d;
      nearestPlanet = p;
    }
  }

  const soiRadius = computePlanetSoiRadiusAU(nearestPlanet, starMassSolar);
  const weight = dist < soiRadius ? 1 - dist / soiRadius : 0;
  const vPlanetOrbit =
    weight > 0
      ? computePlanetCircularVelocityMs(shipPosAU, nearestPlanet, dist)
      : { vx: 0, vz: 0, speedMs: 0, radiusAU: dist };

  const vx = vSolarOrbit.vx + vPlanetOrbit.vx * weight;
  const vz = vSolarOrbit.vz + vPlanetOrbit.vz * weight;
  const speedMs = Math.hypot(vx, vz);

  return {
    vx,
    vz,
    speedMs,
    solarVelocity: vSolarOrbit,
    planetVelocity: vPlanetOrbit,
    nearestPlanetId: nearestPlanet.id,
    distAU: dist,
    soiRadiusAU: soiRadius,
    weight,
  };
}

/**
 * Advances an ecliptic AU coordinate under blended solar + nearest-planet SOI gravity.
 * Outside all planet SOIs (`weight === 0`), reduces identically to `advanceDummyPlanetCoord`
 * with zero drift. Inside a planet's SOI, preserves planet-relative radius while adding
 * weighted prograde orbital angular motion around the planet as it orbits the star.
 */
export function advanceBlendedOrbitalCoord(
  posAU: PlanarCoordAU,
  months: number,
  planets: readonly PlanetGravityBody[],
  starMassSolar = 1,
  shipMassT = 0
): PlanarCoordAU {
  if (months === 0 || planets.length === 0) {
    return advanceDummyPlanetCoord(posAU, months, starMassSolar, shipMassT);
  }

  const blended = computeBlendedOrbitalVelocityMs(posAU, planets, starMassSolar, shipMassT);
  if (blended.weight <= 0 || !blended.nearestPlanetId) {
    return advanceDummyPlanetCoord(posAU, months, starMassSolar, shipMassT);
  }

  const nearestPlanet = planets.find((p) => p.id === blended.nearestPlanetId);
  if (!nearestPlanet) {
    return advanceDummyPlanetCoord(posAU, months, starMassSolar, shipMassT);
  }

  const pNext = advanceDummyPlanetCoord(nearestPlanet.posAU, months, starMassSolar, shipMassT);
  const pR = Math.hypot(nearestPlanet.posAU.xAU, nearestPlanet.posAU.zAU);
  const dThetaSolar =
    pR < 1e-6 ? 0 : keplerAngularSpeedRadPerMonth(pR, starMassSolar, shipMassT) * months;

  const rx = posAU.xAU - nearestPlanet.posAU.xAU;
  const rz = posAU.zAU - nearestPlanet.posAU.zAU;
  const minOrbitM = Math.max(
    1.15 * Math.max(0.05, nearestPlanet.radiusEarth ?? 1) * EARTH_RADIUS_M,
    1_000_000
  );
  const rMeters = Math.max(minOrbitM, blended.distAU * AU_METERS);
  const rawOmegaPlanet = (blended.planetVelocity.speedMs / rMeters) * SECONDS_PER_MONTH;
  // Cap angular velocity for ultra-close sub-grid offsets to avoid wild spinning in large steps
  const omegaPlanet = Math.min(rawOmegaPlanet, Math.PI * 2);
  const totalAngle = dThetaSolar + omegaPlanet * blended.weight * months;
  const c = Math.cos(totalAngle);
  const s = Math.sin(totalAngle);

  return {
    xAU: pNext.xAU + (rx * c - rz * s),
    zAU: pNext.zAU + (rx * s + rz * c),
  };
}

/**
 * Exact Keplerian circular orbital angular velocity (rad/month) matching +theta CCW
 * rotation in ecliptic (xAU, zAU) coordinates where x = r cos θ, z = r sin θ.
 */
export function keplerAngularSpeedRadPerMonth(
  radiusAU: number,
  starMassSolar = 1,
  shipMassT = 0
): number {
  const r = Math.max(0.02, radiusAU);
  const mTot = Math.max(0.01, starMassSolar) + Math.max(0, shipMassT) / SOLAR_MASS_TONNES;
  return ((Math.PI * 2) / 12) * Math.sqrt(mTot / (r * r * r));
}

/**
 * Rotates an open-space heliocentric coordinate as a co-orbiting "dummy planet"
 * advancing at its local Keplerian circular orbital angular speed.
 */
export function advanceDummyPlanetCoord(
  posAU: PlanarCoordAU,
  months: number,
  starMassSolar = 1,
  shipMassT = 0
): PlanarCoordAU {
  const r = Math.hypot(posAU.xAU, posAU.zAU);
  if (r < 1e-6 || months === 0) {
    return { xAU: posAU.xAU, zAU: posAU.zAU };
  }
  const dTheta = keplerAngularSpeedRadPerMonth(r, starMassSolar, shipMassT) * months;
  const c = Math.cos(dTheta);
  const s = Math.sin(dTheta);
  return {
    xAU: posAU.xAU * c - posAU.zAU * s,
    zAU: posAU.xAU * s + posAU.zAU * c,
  };
}

/**
 * Computes the circular Keplerian orbital velocity vector (m/s) along the prograde
 * tangent (-z/r, +x/r) for a body or dummy planet at `posAU`.
 */
export function keplerCircularVelocityMs(
  posAU: PlanarCoordAU,
  starMassSolar = 1,
  shipMassT = 0
): OrbitalVelocitySample {
  const rawR = Math.hypot(posAU.xAU, posAU.zAU);
  const r = Math.max(0.02, rawR);
  const mTotSolar = Math.max(0.01, starMassSolar) + Math.max(0, shipMassT) / SOLAR_MASS_TONNES;
  const speedMs = Math.sqrt((SOLAR_MU_M3_S2 * mTotSolar) / (r * AU_METERS));
  if (rawR < 1e-6) {
    return { vx: 0, vz: speedMs, speedMs, radiusAU: r };
  }
  return {
    vx: (-posAU.zAU / rawR) * speedMs,
    vz: (posAU.xAU / rawR) * speedMs,
    speedMs,
    radiusAU: rawR,
  };
}

/**
 * Predicts where a co-orbiting dummy planet will be after `etaMonths`.
 */
export function predictDummyPlanetArrival(
  initialTargetAU: PlanarCoordAU,
  etaMonths: number,
  starMassSolar = 1,
  shipMassT = 0
): DummyPlanetArrivalPrediction {
  const radiusAU = Math.hypot(initialTargetAU.xAU, initialTargetAU.zAU);
  const deltaAngleRad =
    radiusAU < 1e-6
      ? 0
      : keplerAngularSpeedRadPerMonth(radiusAU, starMassSolar, shipMassT) * etaMonths;
  const predictedTargetAU = advanceDummyPlanetCoord(
    initialTargetAU,
    etaMonths,
    starMassSolar,
    shipMassT
  );
  const orbitalVelocityMs = keplerCircularVelocityMs(
    initialTargetAU,
    starMassSolar,
    shipMassT
  ).speedMs;
  return {
    predictedTargetAU,
    orbitalVelocityMs,
    deltaAngleRad,
    radiusAU,
  };
}

export const CREW_HOMEWORLD_GRAVITY_CAP_MULT = 2.0;
export const CREW_MAX_SUSTAINED_ACCEL_G = 2.0;
export const CREW_MAX_SUSTAINED_ACCEL_MS2 = CREW_MAX_SUSTAINED_ACCEL_G * STANDARD_GRAVITY;
export const SPEED_OF_LIGHT_MS = 299_792_458;
export const LIGHT_YEAR_METERS = 9.4607304725808e15;

export interface ThrusterModeSpec {
  id: string;
  label?: string;
  count: number;
  thrustN: number;
  exhaustVelocityMs: number;
  orbitalOnly?: boolean;
}

export interface DerivedModeKinematics {
  id: string;
  label: string;
  count: number;
  thrustN: number;
  exhaustVelocityMs: number;
  orbitalOnly: boolean;
  initialAccelMs2: number;
  initialAccelG: number;
  finalAccelMs2: number;
  finalAccelG: number;
  rawInitialAccelMs2: number;
  rawInitialAccelG: number;
  rawFinalAccelMs2: number;
  rawFinalAccelG: number;
  burnCapped: boolean;
  throttle: number;
  deltaVMs: number;
  deltaVKms: number;
  maxCruiseSpeedMs: number;
  maxCruiseSpeedKms: number;
  evasionScore: number;
}

export interface ShipPropulsionSpec {
  /** Base hull + fitted component dry mass in metric tonnes. */
  dryMassT: number;
  /** Propellant tank mass in metric tonnes (adds to wet mass). */
  fuelMassT: number;
  /** Total engine thrust in Newtons (or highest single-mode thrust for mixed loadouts). */
  thrustN: number;
  /** Effective exhaust velocity v_e in m/s (tech tier). */
  exhaustVelocityMs: number;
  /** Optional propulsion electrical power draw in kW. */
  powerDrawKw?: number;
  /** Optional distinct thruster modes (identical thrusters grouped; only one mode fires at once). */
  modes?: readonly ThrusterModeSpec[];
  /** True for crewed hulls subject to biological sustained burn limits (`2.0 × g_homeworld`). */
  isCrewed?: boolean;
  /** Optional custom sustained acceleration limit in g (overrides species-relative formula). */
  maxSustainedAccelG?: number;
  /** Crew species' homeworld surface gravity in Earth g (defaults to 1.0 g = 9.80665 m/s²). */
  crewHomeworldGravityG?: number;
  /** Multi-species crew homeworld gravities in Earth g; lowest value aboard sets the safety cap. */
  crewHomeworldGravitiesG?: readonly number[];
}

export function resolveCrewAccelCapG(
  spec: Pick<
    ShipPropulsionSpec,
    'isCrewed' | 'maxSustainedAccelG' | 'crewHomeworldGravityG' | 'crewHomeworldGravitiesG'
  >
): { accelCapG: number | null; crewMinHomeworldGravityG: number | null } {
  if (!spec.isCrewed) {
    return { accelCapG: null, crewMinHomeworldGravityG: null };
  }
  if (spec.maxSustainedAccelG !== undefined && Number.isFinite(spec.maxSustainedAccelG)) {
    return {
      accelCapG: Math.round(Math.max(0.05, spec.maxSustainedAccelG) * 100) / 100,
      crewMinHomeworldGravityG:
        spec.crewHomeworldGravityG && spec.crewHomeworldGravityG > 0
          ? Math.round(spec.crewHomeworldGravityG * 100) / 100
          : 1.0,
    };
  }
  const validList = (spec.crewHomeworldGravitiesG ?? []).filter(
    (g) => typeof g === 'number' && Number.isFinite(g) && g > 0
  );
  const minG =
    validList.length > 0
      ? Math.min(...validList)
      : spec.crewHomeworldGravityG && Number.isFinite(spec.crewHomeworldGravityG) && spec.crewHomeworldGravityG > 0
        ? spec.crewHomeworldGravityG
        : 1.0;
  return {
    accelCapG: Math.round(CREW_HOMEWORLD_GRAVITY_CAP_MULT * minG * 100) / 100,
    crewMinHomeworldGravityG: Math.round(minG * 100) / 100,
  };
}

export interface DerivedKinematics {
  dryMassT: number;
  fuelMassT: number;
  wetMassT: number;
  massRatio: number;
  /** Effective sustained initial acceleration (clamped at 2.0 G for crewed hulls). */
  initialAccelMs2: number;
  initialAccelG: number;
  /** Effective sustained final acceleration (clamped at 2.0 G for crewed hulls). */
  finalAccelMs2: number;
  finalAccelG: number;
  /** Uncapped theoretical thrust-to-mass acceleration (useful for cargo mass & UI tooltip). */
  rawInitialAccelMs2: number;
  rawInitialAccelG: number;
  rawFinalAccelMs2: number;
  rawFinalAccelG: number;
  isCrewed: boolean;
  burnCapped: boolean;
  accelCapG: number | null;
  crewMinHomeworldGravityG: number | null;
  /** Proportional throttle factor `a_eff / a_raw` (`0 < throttle <= 1`; always `1.0` for unmanned hulls). */
  throttle: number;
  deltaVMs: number;
  deltaVKms: number;
  maxCruiseSpeedMs: number;
  maxCruiseSpeedKms: number;
  /** Short-hop agility / evasion proxy [0..100] derived from initial acceleration (g). */
  evasionScore: number;
  /** Per-mode kinematics when distinct thruster types are mounted (one fires at a time). */
  modes?: readonly DerivedModeKinematics[];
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
  departureVelocityMs?: number;
  arrivalVelocityMs?: number;
  arrivalOrbitalSpeedMs?: number;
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
  activeModeId?: string;
  activeModeLabel?: string;
}

function deriveSingleModeKinematics(
  wetMassT: number,
  dryMassT: number,
  massRatio: number,
  thrustN: number,
  exhaustVelocityMs: number,
  isCrewed: boolean,
  accelCapG: number | null,
  meta: { id: string; label: string; count: number; orbitalOnly: boolean }
): DerivedModeKinematics {
  const safeThrust = Math.max(1, thrustN);
  const safeVe = Math.max(100, exhaustVelocityMs);
  const rawInitialAccelMs2 = safeThrust / (wetMassT * 1000);
  const rawFinalAccelMs2 = safeThrust / (dryMassT * 1000);
  const rawInitialAccelG = rawInitialAccelMs2 / STANDARD_GRAVITY;
  const rawFinalAccelG = rawFinalAccelMs2 / STANDARD_GRAVITY;
  const capMs2 = accelCapG !== null ? accelCapG * STANDARD_GRAVITY : Infinity;
  const initialAccelMs2 = Math.min(rawInitialAccelMs2, capMs2);
  const finalAccelMs2 = Math.min(rawFinalAccelMs2, capMs2);
  const initialAccelG = initialAccelMs2 / STANDARD_GRAVITY;
  const finalAccelG = finalAccelMs2 / STANDARD_GRAVITY;
  const burnCapped = isCrewed && accelCapG !== null && rawInitialAccelG > accelCapG + 1e-4;
  const throttle =
    isCrewed && rawInitialAccelMs2 > 1e-9
      ? Math.min(1.0, initialAccelMs2 / rawInitialAccelMs2)
      : 1.0;
  const deltaVMs = safeVe * Math.log(massRatio);
  const maxCruiseSpeedMs = 0.5 * deltaVMs;
  const evasionScore = Math.max(
    1,
    Math.min(100, Math.round(100 * (1 - Math.exp(-initialAccelG * 4.5))))
  );
  return {
    id: meta.id,
    label: meta.label,
    count: meta.count,
    thrustN: safeThrust,
    exhaustVelocityMs: safeVe,
    orbitalOnly: meta.orbitalOnly,
    initialAccelMs2,
    initialAccelG,
    finalAccelMs2,
    finalAccelG,
    rawInitialAccelMs2,
    rawInitialAccelG,
    rawFinalAccelMs2,
    rawFinalAccelG,
    burnCapped,
    throttle,
    deltaVMs,
    deltaVKms: deltaVMs / 1000,
    maxCruiseSpeedMs,
    maxCruiseSpeedKms: maxCruiseSpeedMs / 1000,
    evasionScore,
  };
}

/**
 * Derives fundamental rocket kinematics from dry mass, fuel mass, thrust, and v_e.
 * When distinct thruster `modes` are present, only one mode fires at once:
 * acceleration/thrust summary comes from the highest-thrust mode and Δv/cruise
 * summary comes from the highest-exhaust-velocity mode (never blending incompatible v_e).
 */
export function deriveShipKinematics(spec: ShipPropulsionSpec): DerivedKinematics {
  const dryMassT = Math.max(0.1, spec.dryMassT);
  const fuelMassT = Math.max(0, spec.fuelMassT);
  const wetMassT = dryMassT + fuelMassT;
  const massRatio = wetMassT / dryMassT;

  const isCrewed = Boolean(spec.isCrewed);
  const { accelCapG, crewMinHomeworldGravityG } = resolveCrewAccelCapG(spec);

  const modes: DerivedModeKinematics[] | undefined =
    spec.modes && spec.modes.length > 0
      ? spec.modes.map((m) =>
          deriveSingleModeKinematics(
            wetMassT,
            dryMassT,
            massRatio,
            m.thrustN,
            m.exhaustVelocityMs,
            isCrewed,
            accelCapG,
            {
              id: m.id,
              label: m.label ?? m.id,
              count: Math.max(1, m.count),
              orbitalOnly: Boolean(m.orbitalOnly),
            }
          )
        )
      : undefined;

  let peakThrustMode: DerivedModeKinematics;
  let bestDvMode: DerivedModeKinematics;

  if (modes && modes.length > 0) {
    peakThrustMode = modes.reduce((best, cur) => (cur.thrustN > best.thrustN ? cur : best), modes[0]);
    bestDvMode = modes.reduce((best, cur) => (cur.deltaVMs > best.deltaVMs ? cur : best), modes[0]);
  } else {
    const single = deriveSingleModeKinematics(
      wetMassT,
      dryMassT,
      massRatio,
      spec.thrustN,
      spec.exhaustVelocityMs,
      isCrewed,
      accelCapG,
      { id: 'primary', label: 'Primary', count: 1, orbitalOnly: false }
    );
    peakThrustMode = single;
    bestDvMode = single;
  }

  return {
    dryMassT: Math.round(dryMassT * 10) / 10,
    fuelMassT: Math.round(fuelMassT * 10) / 10,
    wetMassT: Math.round(wetMassT * 10) / 10,
    massRatio: Math.round(massRatio * 1000) / 1000,
    initialAccelMs2: peakThrustMode.initialAccelMs2,
    initialAccelG: peakThrustMode.initialAccelG,
    finalAccelMs2: peakThrustMode.finalAccelMs2,
    finalAccelG: peakThrustMode.finalAccelG,
    rawInitialAccelMs2: peakThrustMode.rawInitialAccelMs2,
    rawInitialAccelG: peakThrustMode.rawInitialAccelG,
    rawFinalAccelMs2: peakThrustMode.rawFinalAccelMs2,
    rawFinalAccelG: peakThrustMode.rawFinalAccelG,
    isCrewed,
    burnCapped: peakThrustMode.burnCapped,
    accelCapG,
    crewMinHomeworldGravityG,
    throttle: peakThrustMode.throttle,
    deltaVMs: bestDvMode.deltaVMs,
    deltaVKms: bestDvMode.deltaVKms,
    maxCruiseSpeedMs: bestDvMode.maxCruiseSpeedMs,
    maxCruiseSpeedKms: bestDvMode.maxCruiseSpeedKms,
    evasionScore: peakThrustMode.evasionScore,
    modes,
  };
}

/**
 * Relativistic flip-and-burn brachistochrone profile over interstellar light-year distances.
 * Even at the crewed 2.0 G artificial-gravity cap, sustained burns reach relativistic fractions of c.
 */
export function computeInterstellarBrachistochrone(
  distanceLy: number,
  accelEffMs2: number
): {
  distanceLy: number;
  peakVelocityFracC: number;
  coordinateYears: number;
  properYears: number;
} {
  const dHalf = Math.max(0, distanceLy) * 0.5 * LIGHT_YEAR_METERS;
  const a = Math.max(1e-6, accelEffMs2);
  const c = SPEED_OF_LIGHT_MS;
  const c2 = c * c;
  if (dHalf <= 0) {
    return { distanceLy: 0, peakVelocityFracC: 0, coordinateYears: 0, properYears: 0 };
  }
  const alpha = 1 + (a * dHalf) / c2;
  const tHalfCoordSec = (c / a) * Math.sqrt(Math.max(0, alpha * alpha - 1));
  const peakVelocityFracC = Math.sqrt(Math.max(0, 1 - 1 / (alpha * alpha)));
  const tHalfProperSec = (c / a) * Math.acosh(Math.max(1, alpha));
  const secPerYear = 365.25 * 86_400;
  return {
    distanceLy,
    peakVelocityFracC,
    coordinateYears: (2 * tHalfCoordSec) / secPerYear,
    properYears: (2 * tHalfProperSec) / secPerYear,
  };
}

/**
 * Minimum-time legal trajectory solver between two orbital nodes separated by `distance` (meters).
 *
 * - Symmetric mode (`brakeAccel` omitted, zero velocities): exact brachistochrone ↔
 *   burn–coast–brake crossover at `deltaV === 2 * sqrt(accel * distance)` (or `sqrt(2 * accel * distance)`
 *   if `oneWayNoBrake`).
 * - Optional asymmetric mass mode (`brakeAccel > 0` when `!oneWayNoBrake`): departure accelerates
 *   at `accel = F / m_wet` and arrival decelerates at `brakeAccel = F / m_dry`.
 * - Optional boundary velocities (`departureVelocityMs`, `arrivalVelocityMs`): deceleration only
 *   needs to brake down to `arrivalVelocityMs` instead of inertial zero.
 */
export function computeTransitProfile(
  distance: number,
  accel: number,
  deltaV: number,
  oneWayNoBrake = false,
  opts?: { brakeAccel?: number; departureVelocityMs?: number; arrivalVelocityMs?: number }
): TransitProfile {
  const d = Math.max(0, distance);
  const a1 = Math.max(1e-6, accel);
  const dv = Math.max(0, deltaV);
  const vDep = opts?.departureVelocityMs ?? 0;
  const vArr = oneWayNoBrake ? 0 : (opts?.arrivalVelocityMs ?? 0);

  if (d <= 0) {
    return {
      regime: 'brachistochrone',
      etaSeconds: 0,
      peakVelocity: Math.max(0, vDep, vArr),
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
      departureVelocityMs: vDep,
      arrivalVelocityMs: vArr,
    };
  }

  const useAsym =
    !oneWayNoBrake &&
    opts?.brakeAccel !== undefined &&
    Number.isFinite(opts.brakeAccel) &&
    opts.brakeAccel > 0 &&
    Math.abs(opts.brakeAccel - a1) > 1e-9;

  const a2 = useAsym ? opts!.brakeAccel! : a1;

  // Crossover peak velocity where burn (+ brake) distance exactly equals `distance`
  const rawVBrach = oneWayNoBrake
    ? Math.sqrt(Math.max(0, 2 * a1 * d + vDep * vDep))
    : Math.sqrt(Math.max(0, (2 * d * a1 * a2 + a2 * vDep * vDep + a1 * vArr * vArr) / (a1 + a2)));
  const vBrach = oneWayNoBrake ? rawVBrach : Math.max(rawVBrach, Math.max(vDep, vArr));
  const maxBrachDV = oneWayNoBrake
    ? Math.max(0, vBrach - vDep)
    : Math.max(0, vBrach - vDep) + Math.max(0, vBrach - vArr);

  // Case A: Thrust-limited continuous brachistochrone
  if (dv >= maxBrachDV) {
    const burnTime = Math.max(0, vBrach - vDep) / a1;
    const brakeTime = oneWayNoBrake ? 0 : Math.max(0, vBrach - vArr) / a2;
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
      departureVelocityMs: vDep,
      arrivalVelocityMs: vArr,
    };
  }

  // Case B: Δv-limited burn–coast–brake
  let vCap: number;
  let burnTime: number;
  let brakeTime: number;

  if (oneWayNoBrake) {
    vCap = vDep + dv;
    burnTime = dv / a1;
    brakeTime = 0;
  } else if (dv <= vArr - vDep) {
    // Ship cannot even accelerate up to vArr; spend entire Δv accelerating, zero braking
    vCap = vDep + dv;
    burnTime = dv / a1;
    brakeTime = 0;
  } else if (vDep > vArr && dv <= vDep - vArr) {
    // Ship starts faster than vArr; spend entire Δv braking, zero acceleration burn
    vCap = vDep;
    burnTime = 0;
    brakeTime = dv / a2;
  } else {
    vCap = (dv + vDep + vArr) / 2;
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
        departureVelocityMs: vDep,
        arrivalVelocityMs: vArr,
      };
    }
    burnTime = Math.max(0, vCap - vDep) / a1;
    brakeTime = Math.max(0, vCap - vArr) / a2;
  }

  const burnDist = vDep * burnTime + 0.5 * a1 * burnTime * burnTime;
  const brakeDist = oneWayNoBrake ? 0 : vCap * brakeTime - 0.5 * a2 * brakeTime * brakeTime;
  const coastDist = Math.max(0, d - burnDist - brakeDist);
  const coastTime = vCap > 1e-9 ? coastDist / vCap : Infinity;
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
    departureVelocityMs: vDep,
    arrivalVelocityMs: vArr,
  };
}

/**
 * Computes an orbital-velocity-matched transit profile between two ecliptic AU coordinates.
 * Deceleration only needs to match the arrival (dummy or real) planet's circular orbital
 * velocity projected along the approach axis.
 */
export function computeOrbitalTransitProfile(
  originAU: PlanarCoordAU,
  targetAU: PlanarCoordAU,
  accel: number,
  deltaV: number,
  opts?: {
    starMassSolar?: number;
    shipMassT?: number;
    oneWayNoBrake?: boolean;
    brakeAccel?: number;
    planets?: readonly PlanetGravityBody[];
  }
): OrbitalTransitProfileResult {
  const starMassSolar = opts?.starMassSolar ?? 1;
  const shipMassT = opts?.shipMassT ?? 0;
  const oneWayNoBrake = Boolean(opts?.oneWayNoBrake);

  const dx = targetAU.xAU - originAU.xAU;
  const dz = targetAU.zAU - originAU.zAU;
  const distanceAU = Math.hypot(dx, dz);
  const distanceM = distanceAU * AU_METERS;
  const ux = distanceAU > 1e-9 ? dx / distanceAU : 0;
  const uz = distanceAU > 1e-9 ? dz / distanceAU : 1;

  let targetOrbitalVelocity: OrbitalVelocitySample;
  let planetGravityWeight = 0;
  let nearestPlanetId: string | null = null;

  if (opts?.planets && opts.planets.length > 0) {
    const blended = computeBlendedOrbitalVelocityMs(
      targetAU,
      opts.planets,
      starMassSolar,
      shipMassT
    );
    targetOrbitalVelocity = {
      vx: blended.vx,
      vz: blended.vz,
      speedMs: blended.speedMs,
      radiusAU: Math.hypot(targetAU.xAU, targetAU.zAU),
    };
    planetGravityWeight = blended.weight;
    nearestPlanetId = blended.nearestPlanetId;
  } else {
    targetOrbitalVelocity = keplerCircularVelocityMs(targetAU, starMassSolar, shipMassT);
  }

  const arrivalVelocityProjectedMs =
    targetOrbitalVelocity.vx * ux + targetOrbitalVelocity.vz * uz;

  const effectiveArrivalVelocityMs = oneWayNoBrake
    ? 0
    : arrivalVelocityProjectedMs >= 0
      ? arrivalVelocityProjectedMs
      : Math.max(-0.4 * Math.max(0, deltaV), arrivalVelocityProjectedMs);

  const profile = computeTransitProfile(distanceM, accel, deltaV, oneWayNoBrake, {
    brakeAccel: opts?.brakeAccel,
    arrivalVelocityMs: effectiveArrivalVelocityMs,
  });
  profile.arrivalOrbitalSpeedMs = targetOrbitalVelocity.speedMs;

  return {
    profile,
    targetOrbitalVelocity,
    arrivalVelocityProjectedMs,
    effectiveArrivalVelocityMs,
    distanceM,
    planetGravityWeight,
    nearestPlanetId,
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
  const vDep = profile.departureVelocityMs ?? 0;
  const vArr = profile.arrivalVelocityMs ?? 0;
  const dBurn = vDep * profile.burnTime + 0.5 * a1 * profile.burnTime * profile.burnTime;
  const dCoast = profile.peakVelocity * profile.coastTime;

  if (t <= profile.burnTime || profile.burnTime >= profile.etaSeconds) {
    const s = vDep * t + 0.5 * a1 * t * t;
    return {
      progressFrac: Math.max(0, Math.min(1, s / distance)),
      phase: 'burn',
      velocityMs: vDep + a1 * t,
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
    velocityMs: Math.max(vArr, profile.peakVelocity - a2 * tb),
    plumeOn: true,
    flipped: true,
  };
}

export function formatEtaDuration(etaSeconds: number): string {
  if (!Number.isFinite(etaSeconds)) return '∞';
  if (etaSeconds < 3600) return `${Math.max(1, Math.round(etaSeconds / 60))}m`;
  const hours = etaSeconds / 3600;
  if (hours < 72) return `${hours.toFixed(hours < 10 ? 1 : 0)}h`;
  const days = hours / 24;
  if (days < 90) return `${days.toFixed(days < 10 ? 1 : 0)}d`;
  const months = etaSeconds / SECONDS_PER_MONTH;
  if (months < 36) return `${months.toFixed(months < 10 ? 1 : 0)} mo`;
  return `${(months / 12).toFixed(1)} yr`;
}

export interface BestModeTransitResult {
  profile: TransitProfile;
  modeId?: string;
  modeLabel?: string;
  accelMs2: number;
  brakeAccelMs2: number;
}

/**
 * Evaluates each mounted thruster mode independently (never mixing one mode's
 * thrust with another mode's exhaust velocity) and returns the shortest ETA.
 */
export function computeBestModeTransitProfile(
  kin: DerivedKinematics,
  distanceM: number,
  oneWayNoBrake = false,
  opts?: { asymmetricMass?: boolean; accelMod?: number; deltaVMod?: number }
): BestModeTransitResult {
  const aMod = opts?.accelMod ?? 1;
  const dvMod = opts?.deltaVMod ?? 1;
  const asym = Boolean(opts?.asymmetricMass) && !oneWayNoBrake;

  if (!kin.modes || kin.modes.length === 0) {
    const accelMs2 = Math.max(1e-5, kin.initialAccelMs2 * aMod);
    const brakeAccelMs2 = asym ? Math.max(accelMs2, kin.finalAccelMs2 * aMod) : accelMs2;
    const dv = Math.max(0, kin.deltaVMs * dvMod);
    return {
      profile: computeTransitProfile(distanceM, accelMs2, dv, oneWayNoBrake, {
        brakeAccel: asym ? brakeAccelMs2 : undefined,
      }),
      accelMs2,
      brakeAccelMs2,
    };
  }

  let best: BestModeTransitResult | null = null;
  for (const m of kin.modes) {
    const accelMs2 = Math.max(1e-5, m.initialAccelMs2 * aMod);
    const brakeAccelMs2 = asym ? Math.max(accelMs2, m.finalAccelMs2 * aMod) : accelMs2;
    const dv = Math.max(0, m.deltaVMs * dvMod);
    const profile = computeTransitProfile(distanceM, accelMs2, dv, oneWayNoBrake, {
      brakeAccel: asym ? brakeAccelMs2 : undefined,
    });
    if (!best || profile.etaSeconds < best.profile.etaSeconds) {
      best = { profile, modeId: m.id, modeLabel: m.label, accelMs2, brakeAccelMs2 };
    }
  }
  return best!;
}

/**
 * Orbital-velocity-matched equivalent of `computeBestModeTransitProfile`: picks the
 * single thruster mode yielding the shortest orbital intercept ETA.
 */
export function computeBestModeOrbitalTransitProfile(
  kin: DerivedKinematics,
  originAU: PlanarCoordAU,
  targetAU: PlanarCoordAU,
  opts?: {
    starMassSolar?: number;
    shipMassT?: number;
    oneWayNoBrake?: boolean;
    asymmetricMass?: boolean;
    accelMod?: number;
    deltaVMod?: number;
    planets?: readonly PlanetGravityBody[];
  }
): BestModeTransitResult & { distanceM: number } {
  const aMod = opts?.accelMod ?? 1;
  const dvMod = opts?.deltaVMod ?? 1;
  const oneWay = Boolean(opts?.oneWayNoBrake);
  const asym = Boolean(opts?.asymmetricMass) && !oneWay;

  if (!kin.modes || kin.modes.length === 0) {
    const accelMs2 = Math.max(1e-5, kin.initialAccelMs2 * aMod);
    const brakeAccelMs2 = asym ? Math.max(accelMs2, kin.finalAccelMs2 * aMod) : accelMs2;
    const dv = Math.max(100, kin.deltaVMs * dvMod);
    const res = computeOrbitalTransitProfile(originAU, targetAU, accelMs2, dv, {
      starMassSolar: opts?.starMassSolar ?? 1.0,
      shipMassT: opts?.shipMassT ?? kin.wetMassT,
      oneWayNoBrake: oneWay,
      brakeAccel: asym ? brakeAccelMs2 : undefined,
      planets: opts?.planets,
    });
    return { profile: res.profile, distanceM: res.distanceM, accelMs2, brakeAccelMs2 };
  }

  let best: (BestModeTransitResult & { distanceM: number }) | null = null;
  for (const m of kin.modes) {
    const accelMs2 = Math.max(1e-5, m.initialAccelMs2 * aMod);
    const brakeAccelMs2 = asym ? Math.max(accelMs2, m.finalAccelMs2 * aMod) : accelMs2;
    const dv = Math.max(100, m.deltaVMs * dvMod);
    const res = computeOrbitalTransitProfile(originAU, targetAU, accelMs2, dv, {
      starMassSolar: opts?.starMassSolar ?? 1.0,
      shipMassT: opts?.shipMassT ?? kin.wetMassT,
      oneWayNoBrake: oneWay,
      brakeAccel: asym ? brakeAccelMs2 : undefined,
      planets: opts?.planets,
    });
    if (!best || res.profile.etaSeconds < best.profile.etaSeconds) {
      best = {
        profile: res.profile,
        distanceM: res.distanceM,
        modeId: m.id,
        modeLabel: m.label,
        accelMs2,
        brakeAccelMs2,
      };
    }
  }
  return best!;
}

export function computeBenchmarkEtas(
  kin: DerivedKinematics,
  opts?: { oneWayNoBrake?: boolean; asymmetricMass?: boolean }
): BenchmarkEtaEntry[] {
  const oneWay = Boolean(opts?.oneWayNoBrake);
  const asym = Boolean(opts?.asymmetricMass) && !oneWay;
  return BENCHMARK_DISTANCES_AU.map((distanceAU) => {
    const distanceM = distanceAU * AU_METERS;
    const best = computeBestModeTransitProfile(kin, distanceM, oneWay, { asymmetricMass: asym });
    return {
      distanceAU,
      distanceM,
      profile: best.profile,
      etaLabel: formatEtaDuration(best.profile.etaSeconds),
      activeModeId: best.modeId,
      activeModeLabel: best.modeLabel,
    };
  });
}
