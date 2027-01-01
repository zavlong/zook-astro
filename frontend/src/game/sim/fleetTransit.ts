/**
 * Zook Astro: Early Space Age — Per-Turn Ship Speed & Dynamic Live ETA Engine
 *
 * Pure headless math module (zero DOM, zero React, zero Three.js).
 * Computes real ecliptic AU transfer distances, dynamic per-turn ship speeds
 * (hull damage, fuel/supply, propulsion tech/traits, active gravity wells),
 * vector-step advancement, and live remaining ETAs with zero static baked countdowns.
 */

import { clamp } from '../../core/math/mathUtils';
import { sampleKeplerOrbit3DAU } from '../../sim/keplerOrbit';
import {
  AU_METERS,
  advanceBlendedOrbitalCoord,
  advanceDummyPlanetCoord,
  computeBlendedOrbitalVelocityMs,
  computeOrbitalTransitProfile,
  computePlanetSoiRadiusAU,
  computeTransitProfile,
  DAYS_PER_MONTH,
  SECONDS_PER_MONTH,
  deriveShipKinematics,
  type PlanetGravityBody,
  type ShipPropulsionSpec,
  type TransitProfile,
} from '../../sim/propulsion';
import { SHIP_CLASSES } from './catalog';
import { HULL_PROPULSION_DEFAULTS } from './designerCatalog';
import { evaluateFleetRefuelStatus, isShipHullCrewed } from './propulsionFuel';
import type {
  FactionState,
  FleetUnit,
  FleetWaypoint,
  GameState,
  ShipClassId,
  ShipDesign,
  SpaceCoord,
  WorldBody,
} from './types';

export interface DynamicSpeedBreakdown {
  baseSpeedAU: number;
  hullDamageFactor: number;
  supplyFactor: number;
  techTraitFactor: number;
  gravityWellFactor: number;
  effectiveSpeedAU: number;
}

export interface FleetGroupSpeedResult {
  slowestFleetId: string | null;
  slowestSpeedAU: number;
  breakdown: DynamicSpeedBreakdown;
}

export interface LiveRemainingEta {
  remainingDistanceAU: number;
  currentSpeedAU: number;
  etaDays: number;
  etaMonths: number;
  breakdown: DynamicSpeedBreakdown;
  transitProfile?: TransitProfile;
  predictedArrivalAU?: SpaceCoord;
  arrivalOrbitalSpeedKms?: number;
}

export interface PreviewEtaResult {
  distanceAU: number;
  currentSpeedAU: number;
  etaDays: number;
  etaMonths: number;
  slowestFleetId: string | null;
  breakdown: DynamicSpeedBreakdown;
  transitProfile?: TransitProfile;
  predictedArrivalAU?: SpaceCoord;
  arrivalOrbitalSpeedKms?: number;
}

export function buildPlanetGravityBodies(
  bodies: readonly WorldBody[],
  monthsAhead = 0
): PlanetGravityBody[] {
  const result: PlanetGravityBody[] = [];
  for (let i = 0; i < bodies.length; i++) {
    const b = bodies[i];
    if (b.parentId) continue;
    const posAU =
      monthsAhead === 0 ? getBodyCoordsAU(b, bodies) : predictBodyCoordsAU(b, bodies, monthsAhead);
    result.push({
      id: b.id,
      posAU,
      gravityG: b.gravityG,
      radiusEarth: b.radiusEarth,
      orbitAU: b.orbitAU,
    });
  }
  return result;
}

export function getPrimaryStarMassSolar(
  state?: Partial<Pick<GameState, 'starSystem'>> | null
): number {
  return state?.starSystem?.hierarchy?.stars?.[0]?.mass || 1.0;
}

export function predictBodyCoordsAU(
  body: WorldBody,
  bodies: readonly WorldBody[],
  monthsAhead: number
): SpaceCoord {
  if (body.parentId) {
    const parent = bodies.find((b) => b.id === body.parentId);
    if (parent) {
      const pCoord = sampleKeplerOrbit3DAU(
        parent.orbitAU,
        parent.orbitEcc ?? 0,
        parent.orbitIncDeg ?? 0,
        parent.orbitOmegaNodeDeg ?? 0,
        parent.orbitArgPeriDeg ?? 0,
        parent.orbitAngleRad + parent.orbitSpeedRadPerMonth * monthsAhead
      );
      const moonR = Math.max(0.012, Math.min(0.06, body.orbitAU > 0 ? body.orbitAU : 0.025));
      const mAngle = body.orbitAngleRad + body.orbitSpeedRadPerMonth * monthsAhead;
      return {
        xAU: pCoord.xAU + Math.cos(mAngle) * moonR,
        yAU: pCoord.yAU,
        zAU: pCoord.zAU + Math.sin(mAngle) * moonR,
      };
    }
  }
  return sampleKeplerOrbit3DAU(
    body.orbitAU,
    body.orbitEcc ?? 0,
    body.orbitIncDeg ?? 0,
    body.orbitOmegaNodeDeg ?? 0,
    body.orbitArgPeriDeg ?? 0,
    body.orbitAngleRad + body.orbitSpeedRadPerMonth * monthsAhead
  );
}

export interface FleetTransitProfileData {
  profile: TransitProfile;
  distanceM: number;
  accelMs2: number;
  brakeAccelMs2: number;
}

export function getFleetPropulsionSpec(
  fleet: Pick<FleetUnit, 'shipClass' | 'isFtl' | 'crewHomeworldGravitiesG'>,
  design?: Pick<ShipDesign, 'propulsion' | 'isCrewed' | 'modules' | 'crewHomeworldGravitiesG'>,
  faction?: Pick<FactionState, 'homeworldGravityG'> | null
): ShipPropulsionSpec {
  // Always use sublight thruster spec for in-system point-to-point transit!
  // FTL drives are decoupled and NEVER boost in-system thrust or speed.
  if (design?.propulsion) {
    return {
      ...design.propulsion,
      isCrewed: design.propulsion.isCrewed ?? design.isCrewed ?? isShipHullCrewed(fleet.shipClass, design.modules),
      crewHomeworldGravityG: design.propulsion.crewHomeworldGravityG ?? faction?.homeworldGravityG,
      crewHomeworldGravitiesG:
        fleet.crewHomeworldGravitiesG ??
        design.crewHomeworldGravitiesG ??
        design.propulsion.crewHomeworldGravitiesG,
    };
  }
  const h = HULL_PROPULSION_DEFAULTS[fleet.shipClass];
  const useNtr = fleet.shipClass === 'frigate' || fleet.shipClass === 'colony_ark';
  return {
    dryMassT: h.baseDryMassT,
    fuelMassT: h.defaultFuelMassT,
    thrustN: (useNtr ? 3_400_000 : 6_500_000) * h.thrustScale,
    exhaustVelocityMs: useNtr ? 15_000 : 4_500,
    isCrewed: isShipHullCrewed(fleet.shipClass),
    crewHomeworldGravityG: faction?.homeworldGravityG,
    crewHomeworldGravitiesG: fleet.crewHomeworldGravitiesG,
  };
}

export function computeFleetTransitProfile(
  fleet: Pick<FleetUnit, 'shipClass' | 'isFtl' | 'bodyId' | 'spacePos' | 'speedAUPerMonth' | 'hull' | 'maxHull' | 'crewHomeworldGravitiesG'>,
  distanceAU: number,
  faction: Pick<FactionState, 'resources' | 'unlockedTechs' | 'traits' | 'homeworldGravityG'> | null | undefined,
  bodies: readonly WorldBody[],
  opts?: {
    design?: Pick<ShipDesign, 'propulsion' | 'isCrewed' | 'modules' | 'crewHomeworldGravitiesG'>;
    oneWayNoBrake?: boolean;
    asymmetricMass?: boolean;
    originAU?: SpaceCoord;
    targetAU?: SpaceCoord;
    starMassSolar?: number;
  }
): FleetTransitProfileData {
  const spec = getFleetPropulsionSpec(fleet, opts?.design, faction);
  const kin = deriveShipKinematics(spec);
  const dyn = computeDynamicShipSpeed(fleet, faction, bodies);
  const mod = dyn.hullDamageFactor * dyn.supplyFactor * dyn.techTraitFactor * dyn.gravityWellFactor;
  const accelMs2 = Math.max(1e-5, kin.initialAccelMs2 * mod);
  const brakeAccelMs2 = opts?.asymmetricMass ? Math.max(accelMs2, kin.finalAccelMs2 * mod) : accelMs2;
  const deltaVMs = Math.max(100, kin.deltaVMs * Math.sqrt(Math.max(0.25, dyn.techTraitFactor)));

  if (opts?.originAU && opts?.targetAU) {
    const res = computeOrbitalTransitProfile(opts.originAU, opts.targetAU, accelMs2, deltaVMs, {
      starMassSolar: opts.starMassSolar ?? 1.0,
      shipMassT: kin.wetMassT,
      oneWayNoBrake: Boolean(opts.oneWayNoBrake),
      brakeAccel: opts.asymmetricMass ? brakeAccelMs2 : undefined,
      planets: buildPlanetGravityBodies(bodies),
    });
    return { profile: res.profile, distanceM: res.distanceM, accelMs2, brakeAccelMs2 };
  }

  const distanceM = Math.max(1, distanceAU) * AU_METERS;
  const profile = computeTransitProfile(distanceM, accelMs2, deltaVMs, Boolean(opts?.oneWayNoBrake), {
    brakeAccel: opts?.asymmetricMass ? brakeAccelMs2 : undefined,
  });
  return { profile, distanceM, accelMs2, brakeAccelMs2 };
}

export interface NextTurnStepResult {
  originAU: SpaceCoord;
  targetAU: SpaceCoord;
  nextPosAU: SpaceCoord;
  nextPosCoOrbitedAU: SpaceCoord;
  monthFrac: number;
  stepAU: number;
  remainingDistanceAU: number;
  willArrive: boolean;
  breakdown: DynamicSpeedBreakdown;
}

/**
 * Interpolates a ship's continuous curved Keplerian orbital spiral between `originAU`
 * and its pre-rotation propulsive step endpoint `nextPropAU` over `monthFrac` months.
 * Guarantees `u = 0` -> `originAU` and `u = 1` -> `nextPosCoOrbitedAU`.
 */
export function sampleOrbitalSpiralStepAU(
  originAU: SpaceCoord,
  nextPropAU: SpaceCoord,
  u: number,
  monthFrac: number,
  starMassSolar = 1,
  planets?: readonly PlanetGravityBody[]
): SpaceCoord {
  const t = clamp(u, 0, 1);
  const q: SpaceCoord = {
    xAU: originAU.xAU + (nextPropAU.xAU - originAU.xAU) * t,
    zAU: originAU.zAU + (nextPropAU.zAU - originAU.zAU) * t,
  };
  if (planets && planets.length > 0) {
    return advanceBlendedOrbitalCoord(q, t * monthFrac, planets, starMassSolar);
  }
  return advanceDummyPlanetCoord(q, t * monthFrac, starMassSolar);
}

const GRAVITY_WELL_RADIUS_AU = 0.18;
const ARRIVAL_EPS_AU = 0.005;

export function roundAU(v: number): number {
  return Math.round(v * 1000) / 1000;
}

function round3(v: number): number {
  return Math.round(v * 1000) / 1000;
}

/**
 * True when the ship currently has an active transit destination (body or open space).
 */
export function isFleetInTransit(
  fleet: Pick<FleetUnit, 'targetBodyId' | 'targetSpacePos'>
): boolean {
  return Boolean(fleet.targetBodyId || fleet.targetSpacePos);
}

/**
 * Computes the base transit speed in AU/month stored directly on a ship (`speedAUPerMonth`).
 */
export function getBaseShipSpeedAU(
  shipClass: ShipClassId,
  design?: Pick<ShipDesign, 'speed' | 'isFtl'>
): number {
  const raw = design?.speed ?? SHIP_CLASSES[shipClass]?.transitSpeedTiersPerMonth ?? 1.0;
  const scale = design?.isFtl || SHIP_CLASSES[shipClass]?.isFtl ? 1.4 : 0.55;
  return Math.max(0.18, Math.round(raw * scale * 100) / 100);
}

/**
 * Returns a body's ecliptic (xAU, zAU) coordinate.
 * Moons orbit cleanly near their parent planet (tiny visual/AU offset).
 */
export function getBodyCoordsAU(body: WorldBody, bodies: readonly WorldBody[]): SpaceCoord {
  return predictBodyCoordsAU(body, bodies, 0);
}

/**
 * Returns a fleet's live 3D AU position (live `spacePos` when en route or staged
 * in open space, otherwise its host body's current 3D Keplerian position).
 */
export function getFleetPositionAU(
  fleet: Pick<FleetUnit, 'bodyId' | 'spacePos'>,
  bodies: readonly WorldBody[]
): SpaceCoord {
  if (fleet.spacePos) {
    return {
      xAU: fleet.spacePos.xAU,
      yAU: fleet.spacePos.yAU ?? 0,
      zAU: fleet.spacePos.zAU,
    };
  }
  if (fleet.bodyId) {
    const b = bodies.find((x) => x.id === fleet.bodyId);
    if (b) return getBodyCoordsAU(b, bodies);
  }
  return { xAU: 0, yAU: 0, zAU: 0 };
}

function getNearbyGravityWellPenalty(
  posAU: SpaceCoord,
  fleetBodyId: string | null,
  bodies: readonly WorldBody[],
  targetBody: WorldBody | null | undefined,
  arrivalMode?: 'orbit' | 'atmosphere'
): number {
  let maxPenalty = 0;

  const evalBody = (body: WorldBody, applyAtmo: boolean, weight = 1) => {
    const p = clamp(body.gravityG * 0.28 + (body.isGasOrIceGiant ? 0.35 : 0), 0.04, 0.75);
    const total = (p + (applyAtmo ? body.gravityG * 0.25 : 0)) * weight;
    if (total > maxPenalty) maxPenalty = total;
  };

  if (fleetBodyId) {
    const origin = bodies.find((b) => b.id === fleetBodyId);
    if (origin) evalBody(origin, false, 1);
  }

  for (const b of bodies) {
    const bc = getBodyCoordsAU(b, bodies);
    const d = Math.hypot(bc.xAU - posAU.xAU, (bc.yAU ?? 0) - (posAU.yAU ?? 0), bc.zAU - posAU.zAU);
    const soiRadius = !b.parentId
      ? computePlanetSoiRadiusAU({
          posAU: bc,
          gravityG: b.gravityG,
          radiusEarth: b.radiusEarth,
          orbitAU: b.orbitAU,
        })
      : 0;
    const effRadius = Math.max(soiRadius, GRAVITY_WELL_RADIUS_AU);
    if (d < effRadius) {
      const weight = 1 - d / effRadius;
      const isAtmoTarget = Boolean(targetBody && targetBody.id === b.id && arrivalMode === 'atmosphere');
      evalBody(b, isAtmoTarget, isAtmoTarget ? 1 : weight);
    }
  }

  if (targetBody && arrivalMode === 'atmosphere') {
    evalBody(targetBody, true, 1);
  }

  return maxPenalty;
}

/**
 * Computes a single ship's effective speed (AU/month) dynamically for the current turn,
 * factoring in base `speedAUPerMonth`, hull damage, faction fuel/supply (`ice`/`energy`),
 * propulsion tech & empire traits, and active gravity-well proximity.
 */
export function computeDynamicShipSpeed(
  fleet: Pick<FleetUnit, 'shipClass' | 'isFtl' | 'bodyId' | 'spacePos' | 'speedAUPerMonth' | 'hull' | 'maxHull'>,
  faction: Pick<FactionState, 'resources' | 'unlockedTechs' | 'traits'> | null | undefined,
  bodies: readonly WorldBody[],
  opts?: { targetBody?: WorldBody | null; arrivalMode?: 'orbit' | 'atmosphere'; design?: ShipDesign }
): DynamicSpeedBreakdown {
  const baseSpeedAU =
    fleet.speedAUPerMonth > 0 ? fleet.speedAUPerMonth : getBaseShipSpeedAU(fleet.shipClass);

  const hullRatio = clamp(fleet.hull / Math.max(1, fleet.maxHull), 0, 1);
  const hullDamageFactor = round3(0.45 + 0.55 * hullRatio);

  // Manifest-scoped refuel check: inspect ONLY the fuel resources in this ship's manifest
  const refuel = evaluateFleetRefuelStatus(fleet, opts?.design, faction);
  const supplyFactor = refuel.supplyFactor;

  let techTraitFactor = 1.0;
  if (faction) {
    const unlocked = faction.unlockedTechs ?? [];
    if (unlocked.includes('fusion_torch_drives')) {
      techTraitFactor += 0.6;
    } else if (unlocked.includes('nuclear_thermal_propulsion')) {
      techTraitFactor += 0.25;
    }
    if ((faction.traits ?? []).includes('launch_heritage')) {
      techTraitFactor += 0.1;
    }
    if (unlocked.includes('orbital_astrodynamics')) {
      techTraitFactor += 0.1;
    }
  }
  techTraitFactor = round3(techTraitFactor);

  const posAU = getFleetPositionAU(fleet, bodies);
  const wellPenalty = getNearbyGravityWellPenalty(
    posAU,
    fleet.bodyId,
    bodies,
    opts?.targetBody,
    opts?.arrivalMode
  );
  const gravityWellFactor = round3(1 / (1 + wellPenalty));

  const effectiveSpeedAU = Math.max(
    0.08,
    round3(baseSpeedAU * hullDamageFactor * supplyFactor * techTraitFactor * gravityWellFactor)
  );

  return {
    baseSpeedAU,
    hullDamageFactor,
    supplyFactor,
    techTraitFactor,
    gravityWellFactor,
    effectiveSpeedAU,
  };
}

/**
 * Evaluates dynamic speed per ship and returns the slowest hull's speed breakdown
 * (a task force always moves at its slowest ship's speed).
 */
export function computeFleetGroupSpeed(
  fleets: readonly FleetUnit[],
  faction: Pick<FactionState, 'resources' | 'unlockedTechs' | 'traits'> | null | undefined,
  bodies: readonly WorldBody[],
  opts?: { targetBody?: WorldBody | null; arrivalMode?: 'orbit' | 'atmosphere' }
): FleetGroupSpeedResult {
  if (fleets.length === 0) {
    const fallback: DynamicSpeedBreakdown = {
      baseSpeedAU: 0.55,
      hullDamageFactor: 1,
      supplyFactor: 1,
      techTraitFactor: 1,
      gravityWellFactor: 1,
      effectiveSpeedAU: 0.55,
    };
    return { slowestFleetId: null, slowestSpeedAU: 0.55, breakdown: fallback };
  }

  let slowestFleet = fleets[0];
  let slowestBreakdown = computeDynamicShipSpeed(fleets[0], faction, bodies, opts);

  for (let i = 1; i < fleets.length; i++) {
    const b = computeDynamicShipSpeed(fleets[i], faction, bodies, opts);
    if (b.effectiveSpeedAU < slowestBreakdown.effectiveSpeedAU) {
      slowestFleet = fleets[i];
      slowestBreakdown = b;
    }
  }

  return {
    slowestFleetId: slowestFleet.id,
    slowestSpeedAU: slowestBreakdown.effectiveSpeedAU,
    breakdown: slowestBreakdown,
  };
}

/**
 * Computes a transiting ship's live remaining distance, dynamic speed, and ETA (months)
 * directly from current positions and turn modifiers — zero stored countdown.
 */
export function computeLiveRemainingEta(
  fleet: FleetUnit,
  state: Pick<GameState, 'bodies' | 'factions'> & Partial<Pick<GameState, 'starSystem'>>
): LiveRemainingEta | null {
  if (!isFleetInTransit(fleet)) return null;
  const targetBody = fleet.targetBodyId
    ? state.bodies.find((b) => b.id === fleet.targetBodyId) ?? null
    : null;
  const targetAU: SpaceCoord | null = targetBody
    ? getBodyCoordsAU(targetBody, state.bodies)
    : fleet.targetSpacePos;
  if (!targetAU) return null;

  const posAU = getFleetPositionAU(fleet, state.bodies);
  const rawDist = Math.hypot(
    targetAU.xAU - posAU.xAU,
    (targetAU.yAU ?? 0) - (posAU.yAU ?? 0),
    targetAU.zAU - posAU.zAU
  );
  const remainingDistanceAU = roundAU(Math.max(0.01, rawDist));

  const faction = state.factions.find((f) => f.id === fleet.factionId) ?? null;
  const breakdown = computeDynamicShipSpeed(fleet, faction, state.bodies, { targetBody });
  const rawDays = (remainingDistanceAU / breakdown.effectiveSpeedAU) * DAYS_PER_MONTH;
  const etaDays = Math.max(1, Math.ceil(rawDays));
  const etaMonths = etaDays / DAYS_PER_MONTH;
  const starMassSolar = getPrimaryStarMassSolar(state);
  const predictedArrivalAU = targetBody
    ? predictBodyCoordsAU(targetBody, state.bodies, etaMonths)
    : advanceDummyPlanetCoord(targetAU, etaMonths, starMassSolar);
  const planetsAtArrival = buildPlanetGravityBodies(state.bodies, etaMonths);
  const arrivalOrbitalSpeedKms =
    computeBlendedOrbitalVelocityMs(predictedArrivalAU, planetsAtArrival, starMassSolar).speedMs / 1000;

  return {
    remainingDistanceAU,
    currentSpeedAU: breakdown.effectiveSpeedAU,
    etaDays,
    etaMonths,
    breakdown,
    predictedArrivalAU,
    arrivalOrbitalSpeedKms,
  };
}

/**
 * Computes a live preview ETA for one or more selected ships aiming at an arbitrary
 * target AU coordinate or body, governed by the slowest hull's dynamic speed.
 */
export function computePreviewEta(
  fleets: readonly FleetUnit[],
  targetAU: SpaceCoord,
  targetBody: WorldBody | null,
  state: Pick<GameState, 'bodies' | 'factions'> & Partial<Pick<GameState, 'starSystem'>>,
  arrivalMode?: 'orbit' | 'atmosphere'
): PreviewEtaResult {
  const lead = fleets[0];
  const originAU = lead ? getFleetPositionAU(lead, state.bodies) : { xAU: 0, yAU: 0, zAU: 0 };
  const rawDist = Math.hypot(
    targetAU.xAU - originAU.xAU,
    (targetAU.yAU ?? 0) - (originAU.yAU ?? 0),
    targetAU.zAU - originAU.zAU
  );
  const distanceAU = roundAU(Math.max(0.01, rawDist));

  const faction = lead ? state.factions.find((f) => f.id === lead.factionId) ?? null : null;
  const group = computeFleetGroupSpeed(fleets, faction, state.bodies, { targetBody, arrivalMode });
  const rawDays = (distanceAU / group.slowestSpeedAU) * DAYS_PER_MONTH;
  const etaDays = Math.max(1, Math.ceil(rawDays));
  const etaMonths = etaDays / DAYS_PER_MONTH;
  const starMassSolar = getPrimaryStarMassSolar(state);
  const predictedArrivalAU = targetBody
    ? predictBodyCoordsAU(targetBody, state.bodies, etaMonths)
    : advanceDummyPlanetCoord(targetAU, etaMonths, starMassSolar);
  const planetsAtArrival = buildPlanetGravityBodies(state.bodies, etaMonths);
  const arrivalOrbitalSpeedKms =
    computeBlendedOrbitalVelocityMs(predictedArrivalAU, planetsAtArrival, starMassSolar).speedMs / 1000;

  return {
    distanceAU,
    currentSpeedAU: group.slowestSpeedAU,
    etaDays,
    etaMonths,
    slowestFleetId: group.slowestFleetId,
    breakdown: group.breakdown,
    predictedArrivalAU,
    arrivalOrbitalSpeedKms,
  };
}

/**
 * Advances a transiting ship along its unit vector toward its live target by one turn's
 * effective speed (`AU/month`). Shared identically by `tickEngine.ts` (authoritative step)
 * and `GameSystemOrrery3D.tsx` (smooth visual interpolation).
 */
export function computeNextTurnStepAU(
  fleet: FleetUnit,
  state: Pick<GameState, 'bodies' | 'factions'> & Partial<Pick<GameState, 'starSystem'>>
): NextTurnStepResult | null {
  if (!isFleetInTransit(fleet)) return null;
  const targetBody = fleet.targetBodyId
    ? state.bodies.find((b) => b.id === fleet.targetBodyId) ?? null
    : null;
  const targetAU: SpaceCoord | null = targetBody
    ? getBodyCoordsAU(targetBody, state.bodies)
    : fleet.targetSpacePos;
  if (!targetAU) return null;

  const originAU = getFleetPositionAU(fleet, state.bodies);
  const dx = targetAU.xAU - originAU.xAU;
  const dz = targetAU.zAU - originAU.zAU;
  const rawDist = Math.hypot(dx, dz);
  const remainingDistanceAU = roundAU(rawDist);

  const faction = state.factions.find((f) => f.id === fleet.factionId) ?? null;
  const breakdown = computeDynamicShipSpeed(fleet, faction, state.bodies, { targetBody });
  const monthFrac = Math.max(0.05, 1 - (fleet.departTickFrac ?? 0));
  const stepAU = breakdown.effectiveSpeedAU * monthFrac;
  const starMassSolar = getPrimaryStarMassSolar(state);

  const prePlanets = buildPlanetGravityBodies(state.bodies, 0);

  if (rawDist <= stepAU + ARRIVAL_EPS_AU) {
    const endPos = { xAU: targetAU.xAU, zAU: targetAU.zAU };
    const coOrbited = advanceBlendedOrbitalCoord(endPos, monthFrac, prePlanets, starMassSolar);
    return {
      originAU,
      targetAU: endPos,
      nextPosAU: endPos,
      nextPosCoOrbitedAU: { xAU: coOrbited.xAU, zAU: coOrbited.zAU },
      monthFrac,
      stepAU,
      remainingDistanceAU,
      willArrive: true,
      breakdown,
    };
  }

  const ratio = stepAU / rawDist;
  const nextPosAU = {
    xAU: originAU.xAU + dx * ratio,
    zAU: originAU.zAU + dz * ratio,
  };
  const coOrbited = advanceBlendedOrbitalCoord(nextPosAU, monthFrac, prePlanets, starMassSolar);
  return {
    originAU,
    targetAU: { xAU: targetAU.xAU, zAU: targetAU.zAU },
    nextPosAU,
    nextPosCoOrbitedAU: { xAU: coOrbited.xAU, zAU: coOrbited.zAU },
    monthFrac,
    stepAU,
    remainingDistanceAU,
    willArrive: false,
    breakdown,
  };
}

export function formatDistanceAU(distanceAU: number): string {
  const d = Math.max(0, distanceAU);
  return d < 0.2 ? `${d.toFixed(2)} AU` : `${d.toFixed(1)} AU`;
}

export function formatEtaBadge(days: number, distanceAU: number): string {
  const d = Math.max(1, Math.round(days));
  return `${d} d · ${formatDistanceAU(distanceAU)}`;
}

export const SPEED_OF_LIGHT_KMS = 299_792.458;

export function auPerMonthToKms(speedAUPerMonth: number): number {
  return (Math.max(0, speedAUPerMonth) * AU_METERS) / (SECONDS_PER_MONTH * 1000);
}

export function formatSpeedKms(speedKms: number): string {
  const v = Math.max(0, speedKms);
  const cFrac = v / SPEED_OF_LIGHT_KMS;
  if (cFrac >= 0.01) {
    return `${cFrac.toFixed(3)} c`;
  }
  if (v > 0 && v < 1) {
    return `${v.toFixed(1)} km/s`;
  }
  return `${Math.round(v)} km/s`;
}

export function formatSpeedAU(speedAU: number): string {
  return formatSpeedKms(auPerMonthToKms(speedAU));
}

export function formatSpaceCoordLabel(pos: SpaceCoord): string {
  const fmt = (n: number) => (Math.abs(n) < 0.05 ? '0.0' : n.toFixed(1));
  return `Deep Space (${fmt(pos.xAU)}, ${fmt(pos.zAU)} AU)`;
}

export function waypointsMatch(a: FleetWaypoint, b: FleetWaypoint): boolean {
  if (a.kind !== b.kind) return false;
  if (a.kind === 'body' && b.kind === 'body') return a.bodyId === b.bodyId;
  if (a.kind === 'space' && b.kind === 'space') {
    return Math.hypot(a.xAU - b.xAU, a.zAU - b.zAU) < 0.03;
  }
  return false;
}
