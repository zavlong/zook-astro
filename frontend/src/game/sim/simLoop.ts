/**
 * Zook Astro: Early Space Age — Continuous Spatial Simulation Loop & Turn Runner
 *
 * Strictly separates:
 * - `updateContinuous(runner, simTimeMonths, dtMonths)`: authoritative continuous
 *   spatial clock for EVERYTHING — epoch-anchored analytic planet/moon orbits,
 *   continuous ship motion under blended solar + planetary SOI gravity, instant
 *   mid-month arrivals & waypoint chaining, persistent past trails, day clock,
 *   and radial broadphase + swept CPA CCD. Zero React re-renders, zero economy/AI.
 * - `stepTurn(runner, turnIndex)`: fixed-cadence strategic monthly tick (economy,
 *   depletion, population/money growth, construction, skirmishes, diplomacy, AI)
 *   with `skipSpatialStep: true` so monthly ticks NEVER reset or jump positions.
 */

import { clamp } from '../../core/math/mathUtils';
import {
  detectSweptCollisions,
  type CollisionEvent,
  type SweptBodyInput,
} from '../../sim/collision';
import type {
  ContinuousBodyState,
  ContinuousShipPhase,
  ContinuousShipState,
  ContinuousSimFrame,
} from '../../sim/continuousFrame';
import {
  advanceBlendedOrbitalCoord,
  computeBlendedOrbitalVelocityMs,
  computePlanetSoiRadiusAU,
  estimatePlanetMassEarth,
  sampleTransitMotion,
  type PlanetGravityBody,
} from '../../sim/propulsion';
import {
  computeDynamicShipSpeed,
  computeFleetTransitProfile,
  getBodyCoordsAU,
  getFleetPositionAU,
  getPrimaryStarMassSolar,
  isFleetInTransit,
  type FleetTransitProfileData,
} from './fleetTransit';
import { canFleetMoveToBody } from './habitabilityRules';
import { advanceMonth, applyMoveFleetOrder, formatSimDateWithDay } from './tickEngine';
import type { FleetUnit, FleetWaypoint, GameOrder, GameState, SpaceCoord, WorldBody } from './types';

const DEFAULT_SHIP_RADIUS_AU = 0.008;
const DEFAULT_PLANET_RADIUS_AU = 0.018;
const DEFAULT_MOON_RADIUS_AU = 0.009;
const DEFAULT_DUMMY_RADIUS_AU = 0.012;
const ARRIVAL_EPS_AU = 0.005;
const TRAIL_MIN_STEP_AU = 0.015;
const MAX_TRAIL_POINTS = 120;

export interface BakedBodyTrack {
  id: string;
  kind: 'planet' | 'moon';
  parentId: string | null;
  orbitAU: number;
  moonOffsetAU: number;
  /** Immutable epoch angle at month 0 so `theta = epochTheta0 + omega * simTimeMonths` never drifts. */
  epochTheta0: number;
  omega: number;
  radiusAU: number;
  gravityG: number;
  radiusEarth: number;
  massEarth: number;
  soiRadiusAU: number;
}

export interface BakedShipTrack {
  id: string;
  factionId: string;
  shipClass: FleetUnit['shipClass'];
  inTransit: boolean;
  /** Live continuous ecliptic coordinate (authoritative across turns). */
  xAU: number;
  zAU: number;
  originBodyId: string | null;
  targetBodyId: string | null;
  targetSpacePos: SpaceCoord | null;
  waypoints: FleetWaypoint[];
  effectiveSpeedAU: number;
  transitStartMonth: number;
  estTotalMonths: number;
  transitProfile: FleetTransitProfileData | null;
  radiusAU: number;
}

export interface GameSimRunner {
  state: GameState;
  turnIndex: number;
  starMassSolar: number;
  bodyTracks: BakedBodyTrack[];
  bodyTrackMap: Map<string, BakedBodyTrack>;
  shipTracks: BakedShipTrack[];
  frame: ContinuousSimFrame;
  colliderScratch: SweptBodyInput[];
  dummyPrevMap: Map<string, SpaceCoord>;
  planetGravityScratch: PlanetGravityBody[];
  shipTrails: Map<string, SpaceCoord[]>;
}

export interface ContinuousUpdateResult {
  simTimeMonths: number;
  events: CollisionEvent[];
  arrivalsCount: number;
  pairsChecked: number;
  pairsPruned: number;
}

function getBodyRadiusAU(body: WorldBody): number {
  const base = body.kind === 'moon' ? DEFAULT_MOON_RADIUS_AU : DEFAULT_PLANET_RADIUS_AU;
  const scaled = body.radiusEarth ? Math.max(0.004, Math.min(0.045, body.radiusEarth * 0.008)) : base;
  return Math.max(base * 0.5, scaled);
}

function bakeBodyTracks(
  state: GameState,
  starMassSolar: number,
  prevMap?: Map<string, BakedBodyTrack>
): { bodyTracks: BakedBodyTrack[]; bodyTrackMap: Map<string, BakedBodyTrack> } {
  const ordered = [
    ...state.bodies.filter((b) => !b.parentId),
    ...state.bodies.filter((b) => Boolean(b.parentId)),
  ];
  const bodyTracks: BakedBodyTrack[] = [];
  const bodyTrackMap = new Map<string, BakedBodyTrack>();

  for (const b of ordered) {
    const prev = prevMap?.get(b.id);
    const moonOffsetAU = b.parentId
      ? Math.max(0.012, Math.min(0.06, b.orbitAU > 0 ? b.orbitAU : 0.025))
      : 0;
    const epochTheta0 = prev
      ? prev.epochTheta0
      : b.orbitAngleRad - state.month * b.orbitSpeedRadPerMonth;
    const gravityG = b.gravityG ?? 1;
    const radiusEarth = b.radiusEarth ?? 1;
    const massEarth = estimatePlanetMassEarth({ gravityG, radiusEarth });
    const soiRadiusAU = b.parentId
      ? 0
      : computePlanetSoiRadiusAU(
          {
            posAU: { xAU: Math.cos(b.orbitAngleRad) * b.orbitAU, zAU: Math.sin(b.orbitAngleRad) * b.orbitAU },
            orbitAU: b.orbitAU,
            massEarth,
            gravityG,
            radiusEarth,
          },
          starMassSolar
        );
    const track: BakedBodyTrack = {
      id: b.id,
      kind: b.parentId ? 'moon' : 'planet',
      parentId: b.parentId ?? null,
      orbitAU: b.orbitAU,
      moonOffsetAU,
      epochTheta0,
      omega: b.orbitSpeedRadPerMonth,
      radiusAU: getBodyRadiusAU(b),
      gravityG,
      radiusEarth,
      massEarth,
      soiRadiusAU,
    };
    bodyTracks.push(track);
    bodyTrackMap.set(track.id, track);
  }

  return { bodyTracks, bodyTrackMap };
}

function buildShipTrack(
  fl: FleetUnit,
  state: GameState,
  starMassSolar: number,
  simTimeMonths: number,
  existing?: BakedShipTrack,
  preserveContinuous = false
): BakedShipTrack {
  const faction = state.factions.find((f) => f.id === fl.factionId);
  const design = fl.designId ? state.shipDesigns.find((d) => d.id === fl.designId) : undefined;
  const bodyMap = new Map(state.bodies.map((b) => [b.id, b]));
  const stateInTransit = isFleetInTransit(fl);
  const keepExisting = Boolean(
    preserveContinuous &&
      existing &&
      (existing.inTransit === stateInTransit || (!stateInTransit && existing.inTransit))
  );

  // If a previously idle ship received a new WEGO order during advanceMonth, pick up the order.
  const gotNewOrder = Boolean(preserveContinuous && existing && !existing.inTransit && stateInTransit);

  const inTransit = gotNewOrder ? stateInTransit : keepExisting ? existing!.inTransit : stateInTransit;
  const originBodyId = gotNewOrder
    ? null
    : keepExisting
      ? existing!.originBodyId
      : inTransit
        ? null
        : fl.bodyId;
  const targetBodyId = gotNewOrder
    ? fl.targetBodyId ?? null
    : keepExisting
      ? existing!.targetBodyId
      : fl.targetBodyId ?? null;
  const targetSpacePos = gotNewOrder
    ? fl.targetSpacePos
      ? { ...fl.targetSpacePos }
      : null
    : keepExisting
      ? existing!.targetSpacePos
        ? { ...existing!.targetSpacePos }
        : null
      : fl.targetSpacePos
        ? { ...fl.targetSpacePos }
        : null;
  const waypoints = gotNewOrder
    ? (fl.waypoints ?? []).map((w) => ({ ...w }))
    : keepExisting
      ? existing!.waypoints.map((w) => ({ ...w }))
      : (fl.waypoints ?? []).map((w) => ({ ...w }));

  const basePos = getFleetPositionAU(fl, state.bodies);
  const xAU = keepExisting ? existing!.xAU : gotNewOrder && existing ? existing.xAU : basePos.xAU;
  const zAU = keepExisting ? existing!.zAU : gotNewOrder && existing ? existing.zAU : basePos.zAU;

  const targetBody = targetBodyId ? bodyMap.get(targetBodyId) ?? null : null;
  const speedInfo = computeDynamicShipSpeed(fl, faction, state.bodies, { targetBody });
  const effectiveSpeedAU = speedInfo.effectiveSpeedAU;

  let transitProfile: FleetTransitProfileData | null = null;
  let estTotalMonths = 1;
  let transitStartMonth = fl.transitStartMonth ?? simTimeMonths;
  if (inTransit) {
    if (keepExisting && existing!.transitProfile && !gotNewOrder) {
      transitProfile = existing!.transitProfile;
      estTotalMonths = existing!.estTotalMonths;
      transitStartMonth = existing!.transitStartMonth;
    } else {
      const targetAU = targetBody
        ? getBodyCoordsAU(targetBody, state.bodies)
        : targetSpacePos ?? { xAU, zAU };
      const remDistAU = Math.max(0.001, Math.hypot(targetAU.xAU - xAU, targetAU.zAU - zAU));
      transitProfile = computeFleetTransitProfile(fl, remDistAU, faction, state.bodies, {
        design,
        originAU: { xAU, zAU },
        targetAU,
        starMassSolar,
      });
      estTotalMonths = Math.max(1, remDistAU / Math.max(0.08, effectiveSpeedAU));
      transitStartMonth = gotNewOrder ? simTimeMonths : (fl.transitStartMonth ?? simTimeMonths);
    }
  }

  return {
    id: fl.id,
    factionId: fl.factionId,
    shipClass: fl.shipClass,
    inTransit,
    xAU,
    zAU,
    originBodyId,
    targetBodyId,
    targetSpacePos,
    waypoints,
    effectiveSpeedAU,
    transitStartMonth,
    estTotalMonths,
    transitProfile,
    radiusAU: DEFAULT_SHIP_RADIUS_AU,
  };
}

function evaluateBodyTracks(
  runner: GameSimRunner,
  simTimeMonths: number,
  resetPrev: boolean
): void {
  const bodiesMap = runner.frame.bodies;
  for (let i = 0; i < runner.bodyTracks.length; i++) {
    const t = runner.bodyTracks[i];
    const theta = t.epochTheta0 + t.omega * simTimeMonths;
    let xAU: number;
    let zAU: number;
    if (t.parentId) {
      const parent = bodiesMap.get(t.parentId);
      xAU = (parent ? parent.xAU : 0) + Math.cos(theta) * t.moonOffsetAU;
      zAU = (parent ? parent.zAU : 0) + Math.sin(theta) * t.moonOffsetAU;
    } else {
      xAU = Math.cos(theta) * t.orbitAU;
      zAU = Math.sin(theta) * t.orbitAU;
    }

    let entry = bodiesMap.get(t.id);
    if (!entry) {
      entry = { id: t.id, xAU, yAU: 0, zAU, prevXAU: xAU, prevYAU: 0, prevZAU: zAU, radiusAU: t.radiusAU };
      bodiesMap.set(t.id, entry);
    } else {
      entry.prevXAU = resetPrev ? xAU : entry.xAU;
      entry.prevYAU = 0;
      entry.prevZAU = resetPrev ? zAU : entry.zAU;
      entry.xAU = xAU;
      entry.yAU = 0;
      entry.zAU = zAU;
      entry.radiusAU = t.radiusAU;
    }
  }
}

function updatePlanetGravityList(
  runner: GameSimRunner,
  usePrev: boolean
): PlanetGravityBody[] {
  const list = runner.planetGravityScratch;
  const bodiesMap = runner.frame.bodies;
  let idx = 0;
  for (let i = 0; i < runner.bodyTracks.length; i++) {
    const bt = runner.bodyTracks[i];
    if (bt.parentId) continue;
    const bState = bodiesMap.get(bt.id);
    if (!bState) continue;
    const px = usePrev ? bState.prevXAU : bState.xAU;
    const pz = usePrev ? bState.prevZAU : bState.zAU;
    if (idx < list.length) {
      const slot = list[idx];
      slot.id = bt.id;
      slot.posAU.xAU = px;
      slot.posAU.zAU = pz;
      slot.massEarth = bt.massEarth;
      slot.gravityG = bt.gravityG;
      slot.radiusEarth = bt.radiusEarth;
      slot.orbitAU = bt.orbitAU;
      slot.soiRadiusAU = bt.soiRadiusAU;
    } else {
      list.push({
        id: bt.id,
        posAU: { xAU: px, zAU: pz },
        massEarth: bt.massEarth,
        gravityG: bt.gravityG,
        radiusEarth: bt.radiusEarth,
        orbitAU: bt.orbitAU,
        soiRadiusAU: bt.soiRadiusAU,
      });
    }
    idx++;
  }
  list.length = idx;
  return list;
}

function recordTrailPoint(
  shipTrails: Map<string, SpaceCoord[]>,
  shipId: string,
  xAU: number,
  zAU: number,
  allowAppend: boolean
): SpaceCoord[] {
  let trail = shipTrails.get(shipId);
  if (!trail) {
    trail = [];
    shipTrails.set(shipId, trail);
  }
  if (!allowAppend) return trail;
  if (trail.length === 0) {
    trail.push({ xAU, zAU });
    return trail;
  }
  const last = trail[trail.length - 1];
  if (Math.hypot(xAU - last.xAU, zAU - last.zAU) >= TRAIL_MIN_STEP_AU) {
    trail.push({ xAU, zAU });
    if (trail.length > MAX_TRAIL_POINTS) {
      trail.splice(0, trail.length - MAX_TRAIL_POINTS);
    }
  }
  return trail;
}

function stampFrameClock(frame: ContinuousSimFrame, startYear: number, simTimeMonths: number): void {
  const safeT = Math.max(0, simTimeMonths);
  const dateInfo = formatSimDateWithDay(startYear, safeT);
  frame.simTimeMonths = safeT;
  frame.simTimeYears = safeT / 12;
  frame.monthProgress = clamp(safeT - Math.floor(safeT), 0, 1);
  frame.dayOfMonth = dateInfo.dayOfMonth;
  frame.dateLabel = dateInfo.label;
}

function integrateShips(
  runner: GameSimRunner,
  simTimeMonths: number,
  dtMonths: number,
  resetPrev: boolean
): { prevNow: Map<string, { prevX: number; prevZ: number; nowX: number; nowZ: number }>; arrivalsCount: number } {
  const bodiesMap = runner.frame.bodies;
  const shipsMap = runner.frame.ships;
  const bodyById = new Map(runner.state.bodies.map((b) => [b.id, b]));
  // Use prev-frame planet coords when advancing by `dtMonths` so planets are not double-rotated.
  const prevPlanets = updatePlanetGravityList(runner, dtMonths > 0);
  const prevNow = new Map<string, { prevX: number; prevZ: number; nowX: number; nowZ: number }>();
  let arrivalsCount = 0;

  for (let i = 0; i < runner.shipTracks.length; i++) {
    const tr = runner.shipTracks[i];
    const oldX = tr.xAU;
    const oldZ = tr.zAU;
    let vxAU = 0;
    let vzAU = 0;
    let phase: ContinuousShipPhase = 'orbit';
    let plumeOn = false;
    let flipped = false;

    if (tr.inTransit) {
      if (dtMonths > 0 && tr.targetSpacePos) {
        const advT = advanceBlendedOrbitalCoord(
          tr.targetSpacePos,
          dtMonths,
          prevPlanets,
          runner.starMassSolar
        );
        tr.targetSpacePos.xAU = advT.xAU;
        tr.targetSpacePos.zAU = advT.zAU;
      }

      const targetBodyState = tr.targetBodyId ? bodiesMap.get(tr.targetBodyId) : undefined;
      const tx = targetBodyState ? targetBodyState.xAU : tr.targetSpacePos?.xAU ?? tr.xAU;
      const tz = targetBodyState ? targetBodyState.zAU : tr.targetSpacePos?.zAU ?? tr.zAU;

      if (dtMonths > 0) {
        const drifted = advanceBlendedOrbitalCoord(
          { xAU: tr.xAU, zAU: tr.zAU },
          dtMonths,
          prevPlanets,
          runner.starMassSolar
        );
        const dx = tx - drifted.xAU;
        const dz = tz - drifted.zAU;
        const dist = Math.hypot(dx, dz);
        const stepAU = tr.effectiveSpeedAU * dtMonths;

        if (dist <= stepAU + ARRIVAL_EPS_AU) {
          tr.xAU = tx;
          tr.zAU = tz;
          arrivalsCount++;
          if (tr.targetBodyId) {
            tr.originBodyId = tr.targetBodyId;
            tr.targetBodyId = null;
          } else {
            tr.originBodyId = null;
            tr.targetSpacePos = null;
          }
          tr.inTransit = false;
          tr.transitProfile = null;

          // Instant continuous waypoint chaining on the exact arrival day
          while (tr.waypoints.length > 0) {
            const nextWp = tr.waypoints.shift()!;
            if (nextWp.kind === 'body') {
              if (nextWp.bodyId === tr.originBodyId) continue;
              const nextBody = bodyById.get(nextWp.bodyId);
              if (!nextBody || !canFleetMoveToBody(tr.shipClass, nextBody, 'orbit').allowed) continue;
              const nextBS = bodiesMap.get(nextWp.bodyId);
              tr.originBodyId = null;
              tr.targetBodyId = nextWp.bodyId;
              tr.targetSpacePos = null;
              tr.inTransit = true;
              tr.transitStartMonth = simTimeMonths;
              const remD = nextBS ? Math.hypot(nextBS.xAU - tr.xAU, nextBS.zAU - tr.zAU) : 1;
              tr.estTotalMonths = Math.max(0.1, remD / Math.max(0.08, tr.effectiveSpeedAU));
              break;
            } else {
              if (Math.hypot(nextWp.xAU - tr.xAU, nextWp.zAU - tr.zAU) < 0.03) continue;
              tr.originBodyId = null;
              tr.targetBodyId = null;
              tr.targetSpacePos = { xAU: nextWp.xAU, zAU: nextWp.zAU };
              tr.inTransit = true;
              tr.transitStartMonth = simTimeMonths;
              const remD = Math.hypot(nextWp.xAU - tr.xAU, nextWp.zAU - tr.zAU);
              tr.estTotalMonths = Math.max(0.1, remD / Math.max(0.08, tr.effectiveSpeedAU));
              break;
            }
          }
        } else {
          const ratio = stepAU / dist;
          tr.xAU = drifted.xAU + dx * ratio;
          tr.zAU = drifted.zAU + dz * ratio;
        }
        vxAU = (tr.xAU - oldX) / Math.max(1e-6, dtMonths);
        vzAU = (tr.zAU - oldZ) / Math.max(1e-6, dtMonths);
      } else {
        const dx = tx - tr.xAU;
        const dz = tz - tr.zAU;
        const d = Math.hypot(dx, dz);
        if (d > 1e-6) {
          vxAU = dx / d;
          vzAU = dz / d;
        }
      }

      if (tr.inTransit) {
        const sampleU = clamp((simTimeMonths - tr.transitStartMonth) / Math.max(0.05, tr.estTotalMonths), 0, 1);
        const tp = tr.transitProfile;
        const motion = tp
          ? sampleTransitMotion(tp.profile, sampleU, tp.distanceM, tp.accelMs2, tp.brakeAccelMs2)
          : null;
        phase = motion ? motion.phase : 'burn';
        plumeOn = motion ? motion.plumeOn : true;
        flipped = motion ? motion.flipped : false;
      }
    } else if (!tr.originBodyId) {
      if (dtMonths > 0) {
        const adv = advanceBlendedOrbitalCoord(
          { xAU: tr.xAU, zAU: tr.zAU },
          dtMonths,
          prevPlanets,
          runner.starMassSolar
        );
        tr.xAU = adv.xAU;
        tr.zAU = adv.zAU;
      }
      // Orientation computed cleanly in the live-planet pass below so `prevPlanets` is never clobbered.
      vxAU = 0;
      vzAU = 0;
    } else {
      const host = bodiesMap.get(tr.originBodyId);
      if (host) {
        tr.xAU = host.xAU;
        tr.zAU = host.zAU;
      }
    }

    let entry = shipsMap.get(tr.id);
    if (!entry) {
      entry = {
        id: tr.id,
        inTransit: tr.inTransit,
        xAU: tr.xAU,
        yAU: 0,
        zAU: tr.zAU,
        vxAU,
        vzAU,
        phase,
        plumeOn,
        flipped,
      };
      shipsMap.set(tr.id, entry);
    } else {
      entry.inTransit = tr.inTransit;
      entry.xAU = tr.xAU;
      entry.yAU = 0;
      entry.zAU = tr.zAU;
      entry.vxAU = vxAU;
      entry.vzAU = vzAU;
      entry.phase = phase;
      entry.plumeOn = plumeOn;
      entry.flipped = flipped;
    }
    entry.targetSpaceXAU = tr.targetSpacePos?.xAU;
    entry.targetSpaceZAU = tr.targetSpacePos?.zAU;

    const appendTrail = (dtMonths > 0 || resetPrev) && (tr.inTransit || !tr.originBodyId);
    entry.trailAU = recordTrailPoint(runner.shipTrails, tr.id, tr.xAU, tr.zAU, appendTrail);

    prevNow.set(tr.id, {
      prevX: resetPrev ? tr.xAU : oldX,
      prevZ: resetPrev ? tr.zAU : oldZ,
      nowX: tr.xAU,
      nowZ: tr.zAU,
    });
  }

  // Second pass: orient open-space staged ships along live blended SOI velocity vector.
  const livePlanets = updatePlanetGravityList(runner, false);
  for (let i = 0; i < runner.shipTracks.length; i++) {
    const tr = runner.shipTracks[i];
    if (tr.inTransit || tr.originBodyId) continue;
    const entry = shipsMap.get(tr.id);
    if (!entry) continue;
    const vBlended = computeBlendedOrbitalVelocityMs(
      { xAU: entry.xAU, zAU: entry.zAU },
      livePlanets,
      runner.starMassSolar
    );
    if (vBlended.speedMs > 1e-6) {
      entry.vxAU = vBlended.vx / vBlended.speedMs;
      entry.vzAU = vBlended.vz / vBlended.speedMs;
    } else {
      entry.vxAU = 0;
      entry.vzAU = 1;
    }
  }

  return { prevNow, arrivalsCount };
}

export function createGameSimRunner(initialState: GameState): GameSimRunner {
  const starMassSolar = getPrimaryStarMassSolar(initialState);
  const { bodyTracks, bodyTrackMap } = bakeBodyTracks(initialState, starMassSolar);
  const shipTracks = initialState.fleets.map((fl) =>
    buildShipTrack(fl, initialState, starMassSolar, initialState.month)
  );
  const frame: ContinuousSimFrame = {
    simTimeMonths: initialState.month,
    simTimeYears: initialState.month / 12,
    monthProgress: 0,
    turnIndex: initialState.month,
    dayOfMonth: 1,
    dateLabel: formatSimDateWithDay(initialState.startYear, initialState.month).label,
    bodies: new Map<string, ContinuousBodyState>(),
    ships: new Map<string, ContinuousShipState>(),
    eventsThisFrame: [],
    totalEvents: 0,
    lastEvent: null,
  };
  const runner: GameSimRunner = {
    state: initialState,
    turnIndex: initialState.month,
    starMassSolar,
    bodyTracks,
    bodyTrackMap,
    shipTracks,
    frame,
    colliderScratch: [],
    dummyPrevMap: new Map(),
    planetGravityScratch: [],
    shipTrails: new Map(),
  };
  evaluateBodyTracks(runner, initialState.month, true);
  integrateShips(runner, initialState.month, 0, true);
  return runner;
}

export function syncRunnerState(
  runner: GameSimRunner,
  nextState: GameState,
  opts?: { simTimeMonths?: number; preserveContinuous?: boolean; clearTrails?: boolean }
): void {
  const preserve = Boolean(opts?.preserveContinuous);
  const simTimeMonths = opts?.simTimeMonths ?? (preserve ? runner.frame.simTimeMonths : nextState.month);
  runner.state = nextState;
  runner.turnIndex = nextState.month;
  runner.starMassSolar = getPrimaryStarMassSolar(nextState);

  const prevTracks = new Map(runner.shipTracks.map((t) => [t.id, t]));
  const { bodyTracks, bodyTrackMap } = bakeBodyTracks(
    nextState,
    runner.starMassSolar,
    preserve ? runner.bodyTrackMap : undefined
  );
  runner.bodyTracks = bodyTracks;
  runner.bodyTrackMap = bodyTrackMap;
  runner.shipTracks = nextState.fleets.map((fl) =>
    buildShipTrack(fl, nextState, runner.starMassSolar, simTimeMonths, prevTracks.get(fl.id), preserve)
  );

  const activeBodyIds = new Set(bodyTracks.map((b) => b.id));
  for (const id of runner.frame.bodies.keys()) {
    if (!activeBodyIds.has(id)) runner.frame.bodies.delete(id);
  }
  const activeShipIds = new Set(runner.shipTracks.map((s) => s.id));
  for (const id of runner.frame.ships.keys()) {
    if (!activeShipIds.has(id)) runner.frame.ships.delete(id);
  }
  if (opts?.clearTrails) {
    runner.shipTrails.clear();
  } else {
    for (const id of runner.shipTrails.keys()) {
      if (!activeShipIds.has(id)) runner.shipTrails.delete(id);
    }
  }
  runner.dummyPrevMap.clear();

  runner.frame.turnIndex = runner.turnIndex;
  runner.frame.eventsThisFrame = [];
  stampFrameClock(runner.frame, nextState.startYear, simTimeMonths);
  evaluateBodyTracks(runner, simTimeMonths, true);
  integrateShips(runner, simTimeMonths, 0, true);
  for (const tr of runner.shipTracks) {
    if (tr.inTransit && tr.targetSpacePos) {
      runner.dummyPrevMap.set(tr.id, { xAU: tr.targetSpacePos.xAU, zAU: tr.targetSpacePos.zAU });
    }
  }
}

/**
 * Snapshots exact live continuous planet angles & ship coordinates back into a GameState clone.
 */
export function flushContinuousSpatialToState(runner: GameSimRunner): GameState {
  const simT = runner.frame.simTimeMonths;
  const twoPi = Math.PI * 2;
  const trackById = new Map(runner.shipTracks.map((t) => [t.id, t]));
  return {
    ...runner.state,
    bodies: runner.state.bodies.map((b) => {
      const bt = runner.bodyTrackMap.get(b.id);
      if (!bt) return b;
      const angle = ((bt.epochTheta0 + bt.omega * simT) % twoPi + twoPi) % twoPi;
      return { ...b, orbitAngleRad: angle };
    }),
    fleets: runner.state.fleets.map((fl) => {
      const tr = trackById.get(fl.id);
      if (!tr) return fl;
      return {
        ...fl,
        bodyId: tr.originBodyId,
        spacePos: tr.originBodyId ? null : { xAU: tr.xAU, zAU: tr.zAU },
        targetBodyId: tr.targetBodyId,
        targetSpacePos: tr.targetSpacePos ? { ...tr.targetSpacePos } : null,
        waypoints: tr.waypoints.map((w) => ({ ...w })),
        departTickFrac: undefined,
        transitStartMonth: tr.inTransit ? tr.transitStartMonth : undefined,
        transitTotalMonths: tr.inTransit ? Math.max(0.1, tr.estTotalMonths) : undefined,
      };
    }),
  };
}

/**
 * Previews queued WEGO `move_fleet` orders on a shallow draft before the 480ms sweep
 * so newly ordered ships glide continuously across the sweep with zero teleport.
 */
export function previewPendingMovesForSweep(runner: GameSimRunner): void {
  const moveOrders = runner.state.pendingOrders.filter(
    (o): o is Extract<GameOrder, { kind: 'move_fleet' }> => o.kind === 'move_fleet'
  );
  if (moveOrders.length === 0) return;

  const flushed = flushContinuousSpatialToState(runner);
  const draft: GameState = {
    ...flushed,
    fleets: flushed.fleets.map((f) => ({
      ...f,
      spacePos: f.spacePos ? { ...f.spacePos } : null,
      targetSpacePos: f.targetSpacePos ? { ...f.targetSpacePos } : null,
      waypoints: (f.waypoints ?? []).map((w) => ({ ...w })),
    })),
  };
  for (const order of moveOrders) {
    applyMoveFleetOrder(draft, order, 0);
  }
  const prevTracks = new Map(runner.shipTracks.map((t) => [t.id, t]));
  runner.shipTracks = draft.fleets.map((fl) =>
    buildShipTrack(fl, draft, runner.starMassSolar, runner.frame.simTimeMonths, prevTracks.get(fl.id), true)
  );
  integrateShips(runner, runner.frame.simTimeMonths, 0, true);
  runner.dummyPrevMap.clear();
  for (const tr of runner.shipTracks) {
    if (tr.inTransit && tr.targetSpacePos) {
      runner.dummyPrevMap.set(tr.id, { xAU: tr.targetSpacePos.xAU, zAU: tr.targetSpacePos.zAU });
    }
  }
}

export function updateContinuous(
  runner: GameSimRunner,
  simTimeMonths: number,
  dtMonths: number
): ContinuousUpdateResult {
  const resetPrev = dtMonths <= 0;
  evaluateBodyTracks(runner, simTimeMonths, resetPrev);
  const { prevNow, arrivalsCount } = integrateShips(runner, simTimeMonths, Math.max(0, dtMonths), resetPrev);
  stampFrameClock(runner.frame, runner.state.startYear, simTimeMonths);
  runner.frame.turnIndex = runner.turnIndex;

  if (dtMonths <= 0) {
    runner.frame.eventsThisFrame = [];
    return { simTimeMonths, events: [], arrivalsCount: 0, pairsChecked: 0, pairsPruned: 0 };
  }

  const colliders = runner.colliderScratch;
  colliders.length = 0;
  for (let i = 0; i < runner.bodyTracks.length; i++) {
    const bt = runner.bodyTracks[i];
    const bState = runner.frame.bodies.get(bt.id);
    if (!bState) continue;
    colliders.push({
      id: bt.id,
      kind: bt.kind,
      posPrev: { x: bState.prevXAU, y: 0, z: bState.prevZAU },
      posNow: { x: bState.xAU, y: 0, z: bState.zAU },
      radius: bState.radiusAU,
    });
  }
  for (let i = 0; i < runner.shipTracks.length; i++) {
    const tr = runner.shipTracks[i];
    const pn = prevNow.get(tr.id);
    if (!pn) continue;
    let targetId: string | null = tr.targetBodyId;
    if (tr.inTransit && !tr.targetBodyId && tr.targetSpacePos) {
      const dummyId = `dummy:${tr.id}`;
      const prevDummy = runner.dummyPrevMap.get(tr.id) ?? tr.targetSpacePos;
      colliders.push({
        id: dummyId,
        kind: 'dummy',
        posPrev: { x: prevDummy.xAU, y: 0, z: prevDummy.zAU },
        posNow: { x: tr.targetSpacePos.xAU, y: 0, z: tr.targetSpacePos.zAU },
        radius: DEFAULT_DUMMY_RADIUS_AU,
      });
      runner.dummyPrevMap.set(tr.id, { xAU: tr.targetSpacePos.xAU, zAU: tr.targetSpacePos.zAU });
      targetId = dummyId;
    }
    colliders.push({
      id: tr.id,
      kind: 'ship',
      factionId: tr.factionId,
      targetId,
      posPrev: { x: pn.prevX, y: 0, z: pn.prevZ },
      posNow: { x: pn.nowX, y: 0, z: pn.nowZ },
      radius: tr.radiusAU,
    });
  }

  const detection = detectSweptCollisions(colliders, simTimeMonths - dtMonths, simTimeMonths);
  runner.frame.eventsThisFrame = detection.events;
  if (detection.events.length > 0) {
    runner.frame.totalEvents += detection.events.length;
    runner.frame.lastEvent = detection.events[detection.events.length - 1];
  }
  return {
    simTimeMonths,
    events: detection.events,
    arrivalsCount,
    pairsChecked: detection.pairsChecked,
    pairsPruned: detection.pairsPruned,
  };
}

/**
 * Strategic monthly tick: flushes exact continuous coordinates into GameState,
 * advances economy/colonies/construction/AI/diplomacy/skirmishes with `skipSpatialStep: true`,
 * and re-syncs tracks while preserving EVERY ship's live `(xAU, zAU)` (zero jump).
 */
export function stepTurn(runner: GameSimRunner, turnIndex?: number): GameState {
  const synced = flushContinuousSpatialToState(runner);
  const nextState = advanceMonth(synced, { skipSpatialStep: true });
  const keepTime = turnIndex !== undefined ? Math.max(runner.frame.simTimeMonths, turnIndex) : runner.frame.simTimeMonths;
  syncRunnerState(runner, nextState, { simTimeMonths: keepTime, preserveContinuous: true });
  return nextState;
}
