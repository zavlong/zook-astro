/**
 * Zook Astro: Early Space Age — Decoupled Continuous Simulation Loop & Turn Runner
 *
 * Strictly separates:
 * - `updateContinuous(runner, simTimeMonths, dtMonths)`: per-frame real-time
 *   closed-form analytic orbits, pre-baked `computeTransitProfile` motion, and
 *   radial broadphase + swept CPA continuous collision detection. Zero React
 *   state updates, zero pathfinding, zero economy/AI work.
 * - `stepTurn(runner, turnIndex)`: fixed-cadence strategic turn advancement
 *   (economy, depletion, population/money growth, construction, diplomacy, and
 *   staggered AI orders), re-baking spatial tracks once per turn.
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
  computeFleetTransitProfile,
  computeNextTurnStepAU,
  getBodyCoordsAU,
  getFleetPositionAU,
  getPrimaryStarMassSolar,
  isFleetInTransit,
  sampleOrbitalSpiralStepAU,
  type FleetTransitProfileData,
} from './fleetTransit';
import { advanceMonth } from './tickEngine';
import type { GameState, SpaceCoord, WorldBody } from './types';

const DEFAULT_SHIP_RADIUS_AU = 0.008;
const DEFAULT_PLANET_RADIUS_AU = 0.018;
const DEFAULT_MOON_RADIUS_AU = 0.009;
const DEFAULT_DUMMY_RADIUS_AU = 0.012;

export interface BakedBodyTrack {
  id: string;
  kind: 'planet' | 'moon';
  parentId: string | null;
  orbitAU: number;
  moonOffsetAU: number;
  theta0: number;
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
  inTransit: boolean;
  originBodyId: string | null;
  targetBodyId: string | null;
  targetSpacePos: SpaceCoord | null;
  originAU: SpaceCoord;
  nextPropSpaceAU: SpaceCoord | null;
  nextStepCoOrbitedAU: SpaceCoord | null;
  stepMonthFrac: number;
  departTickFrac: number;
  transitStartMonth: number;
  estTotalMonths: number;
  multiMonthTransit: boolean;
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
  /** Reusable live planet gravity array (zero per-frame allocations). */
  planetGravityScratch: PlanetGravityBody[];
}

export interface ContinuousUpdateResult {
  simTimeMonths: number;
  events: CollisionEvent[];
  pairsChecked: number;
  pairsPruned: number;
}

function getBodyRadiusAU(body: WorldBody): number {
  const base = body.kind === 'moon' ? DEFAULT_MOON_RADIUS_AU : DEFAULT_PLANET_RADIUS_AU;
  const scaled = body.radiusEarth ? Math.max(0.004, Math.min(0.045, body.radiusEarth * 0.008)) : base;
  return Math.max(base * 0.5, scaled);
}

function bakeBodyTracks(state: GameState, starMassSolar: number): {
  bodyTracks: BakedBodyTrack[];
  bodyTrackMap: Map<string, BakedBodyTrack>;
} {
  // Parents must evaluate before moons in closed-form analytic updates.
  const ordered = [
    ...state.bodies.filter((b) => !b.parentId),
    ...state.bodies.filter((b) => Boolean(b.parentId)),
  ];
  const bodyTracks: BakedBodyTrack[] = [];
  const bodyTrackMap = new Map<string, BakedBodyTrack>();

  for (const b of ordered) {
    const moonOffsetAU = b.parentId
      ? Math.max(0.012, Math.min(0.06, b.orbitAU > 0 ? b.orbitAU : 0.025))
      : 0;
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
      theta0: b.orbitAngleRad,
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

function bakeShipTracks(state: GameState, starMassSolar: number): BakedShipTrack[] {
  const factionMap = new Map(state.factions.map((f) => [f.id, f]));
  const bodyMap = new Map(state.bodies.map((b) => [b.id, b]));
  const designMap = new Map(state.shipDesigns.map((d) => [d.id, d]));

  return state.fleets.map((fl) => {
    const inTransit = isFleetInTransit(fl);
    const faction = factionMap.get(fl.factionId);
    const originAU = getFleetPositionAU(fl, state.bodies);
    const targetBody = fl.targetBodyId ? bodyMap.get(fl.targetBodyId) ?? null : null;
    const design = fl.designId ? designMap.get(fl.designId) : undefined;
    const nextStep = inTransit ? computeNextTurnStepAU(fl, state) : null;

    let transitProfile: FleetTransitProfileData | null = null;
    let estTotalMonths = 1;
    if (inTransit) {
      const targetAU = targetBody
        ? getBodyCoordsAU(targetBody, state.bodies)
        : fl.targetSpacePos ?? originAU;
      const dx = targetAU.xAU - originAU.xAU;
      const dz = targetAU.zAU - originAU.zAU;
      const remDistAU = Math.max(0.001, Math.hypot(dx, dz));
      transitProfile = computeFleetTransitProfile(fl, remDistAU, faction, state.bodies, {
        design,
        originAU,
        targetAU,
        starMassSolar,
      });
      estTotalMonths = Math.max(
        1,
        fl.transitTotalMonths ??
          Math.ceil(transitProfile.profile.etaSeconds / (30.4375 * 86400))
      );
    }

    return {
      id: fl.id,
      factionId: fl.factionId,
      inTransit,
      originBodyId: inTransit ? null : fl.bodyId,
      targetBodyId: fl.targetBodyId ?? null,
      targetSpacePos: fl.targetSpacePos ? { ...fl.targetSpacePos } : null,
      originAU: { ...originAU },
      nextPropSpaceAU: nextStep ? { ...nextStep.nextPosAU } : null,
      nextStepCoOrbitedAU: nextStep
        ? { ...(nextStep.nextPosCoOrbitedAU ?? nextStep.nextPosAU) }
        : null,
      stepMonthFrac: nextStep?.monthFrac ?? 1,
      departTickFrac: fl.departTickFrac ?? 0,
      transitStartMonth: fl.transitStartMonth ?? state.month,
      estTotalMonths,
      multiMonthTransit: Boolean(inTransit && estTotalMonths > 1),
      transitProfile,
      radiusAU: DEFAULT_SHIP_RADIUS_AU,
    };
  });
}

function evaluateBodyTracks(
  runner: GameSimRunner,
  localMonths: number,
  resetPrev: boolean
): void {
  const bodiesMap = runner.frame.bodies;
  for (let i = 0; i < runner.bodyTracks.length; i++) {
    const t = runner.bodyTracks[i];
    const theta = t.theta0 + t.omega * localMonths;
    let xAU: number;
    let zAU: number;
    if (t.parentId) {
      const parent = bodiesMap.get(t.parentId);
      const px = parent ? parent.xAU : 0;
      const pz = parent ? parent.zAU : 0;
      xAU = px + Math.cos(theta) * t.moonOffsetAU;
      zAU = pz + Math.sin(theta) * t.moonOffsetAU;
    } else {
      xAU = Math.cos(theta) * t.orbitAU;
      zAU = Math.sin(theta) * t.orbitAU;
    }

    let entry = bodiesMap.get(t.id);
    if (!entry) {
      entry = {
        id: t.id,
        xAU,
        yAU: 0,
        zAU,
        prevXAU: xAU,
        prevYAU: 0,
        prevZAU: zAU,
        radiusAU: t.radiusAU,
      };
      bodiesMap.set(t.id, entry);
    } else {
      if (resetPrev) {
        entry.prevXAU = xAU;
        entry.prevYAU = 0;
        entry.prevZAU = zAU;
      } else {
        entry.prevXAU = entry.xAU;
        entry.prevYAU = entry.yAU;
        entry.prevZAU = entry.zAU;
      }
      entry.xAU = xAU;
      entry.yAU = 0;
      entry.zAU = zAU;
      entry.radiusAU = t.radiusAU;
    }
  }
}

function buildInitialPlanetGravityList(runner: GameSimRunner): PlanetGravityBody[] {
  const list = runner.planetGravityScratch;
  list.length = 0;
  for (let i = 0; i < runner.bodyTracks.length; i++) {
    const bt = runner.bodyTracks[i];
    if (bt.parentId) continue;
    list.push({
      id: bt.id,
      posAU: {
        xAU: Math.cos(bt.theta0) * bt.orbitAU,
        zAU: Math.sin(bt.theta0) * bt.orbitAU,
      },
      massEarth: bt.massEarth,
      gravityG: bt.gravityG,
      radiusEarth: bt.radiusEarth,
      orbitAU: bt.orbitAU,
      soiRadiusAU: bt.soiRadiusAU,
    });
  }
  return list;
}

function updateLivePlanetGravityList(runner: GameSimRunner): PlanetGravityBody[] {
  const list = runner.planetGravityScratch;
  const bodiesMap = runner.frame.bodies;
  let idx = 0;
  for (let i = 0; i < runner.bodyTracks.length; i++) {
    const bt = runner.bodyTracks[i];
    if (bt.parentId) continue;
    const bState = bodiesMap.get(bt.id);
    if (!bState) continue;
    if (idx < list.length) {
      const slot = list[idx];
      slot.id = bt.id;
      slot.posAU.xAU = bState.xAU;
      slot.posAU.zAU = bState.zAU;
      slot.massEarth = bt.massEarth;
      slot.gravityG = bt.gravityG;
      slot.radiusEarth = bt.radiusEarth;
      slot.orbitAU = bt.orbitAU;
      slot.soiRadiusAU = bt.soiRadiusAU;
    } else {
      list.push({
        id: bt.id,
        posAU: { xAU: bState.xAU, zAU: bState.zAU },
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

function evaluateShipTracks(
  runner: GameSimRunner,
  simTimeMonths: number,
  localMonths: number,
  monthProgress: number,
  resetPrev: boolean
): Map<string, { prevX: number; prevZ: number; nowX: number; nowZ: number }> {
  const bodiesMap = runner.frame.bodies;
  const shipsMap = runner.frame.ships;
  const prevNow = new Map<string, { prevX: number; prevZ: number; nowX: number; nowZ: number }>();
  // Use month-start planet coordinates for blended propagation over `localMonths`.
  const planetsAtTurnStart = buildInitialPlanetGravityList(runner);

  for (let i = 0; i < runner.shipTracks.length; i++) {
    const tr = runner.shipTracks[i];
    const existing = shipsMap.get(tr.id);
    const oldX = existing ? existing.xAU : tr.originAU.xAU;
    const oldZ = existing ? existing.zAU : tr.originAU.zAU;

    let xAU = tr.originAU.xAU;
    let zAU = tr.originAU.zAU;
    let vxAU = 0;
    let vzAU = 0;
    let phase: ContinuousShipPhase = 'orbit';
    let plumeOn = false;
    let flipped = false;
    let targetSpaceXAU: number | undefined;
    let targetSpaceZAU: number | undefined;

    if (tr.inTransit) {
      const localU =
        tr.departTickFrac > 0.001
          ? clamp((monthProgress - tr.departTickFrac) / Math.max(0.05, 1 - tr.departTickFrac), 0, 1)
          : monthProgress;
      const sampleU = tr.multiMonthTransit
        ? clamp((simTimeMonths - tr.transitStartMonth) / tr.estTotalMonths, 0, 1)
        : localU;
      const tp = tr.transitProfile;
      const motion = tp
        ? sampleTransitMotion(tp.profile, sampleU, tp.distanceM, tp.accelMs2, tp.brakeAccelMs2)
        : null;

      phase = motion ? motion.phase : 'burn';
      plumeOn = motion ? motion.plumeOn : true;
      flipped = motion ? motion.flipped : false;

      const uStep = tr.multiMonthTransit ? localU : motion ? motion.progressFrac : localU;

      if (tr.nextPropSpaceAU) {
        const liveAU = sampleOrbitalSpiralStepAU(
          tr.originAU,
          tr.nextPropSpaceAU,
          uStep,
          tr.stepMonthFrac,
          runner.starMassSolar
        );
        xAU = liveAU.xAU;
        zAU = liveAU.zAU;

        const uA = uStep <= 0.97 ? uStep : Math.max(0, uStep - 0.015);
        const uB = uStep <= 0.97 ? Math.min(1, uStep + 0.015) : uStep;
        const pA = sampleOrbitalSpiralStepAU(
          tr.originAU,
          tr.nextPropSpaceAU,
          uA,
          tr.stepMonthFrac,
          runner.starMassSolar
        );
        const pB = sampleOrbitalSpiralStepAU(
          tr.originAU,
          tr.nextPropSpaceAU,
          uB,
          tr.stepMonthFrac,
          runner.starMassSolar
        );
        vxAU = pB.xAU - pA.xAU;
        vzAU = pB.zAU - pA.zAU;
      } else if (tr.nextStepCoOrbitedAU) {
        xAU = tr.originAU.xAU + (tr.nextStepCoOrbitedAU.xAU - tr.originAU.xAU) * uStep;
        zAU = tr.originAU.zAU + (tr.nextStepCoOrbitedAU.zAU - tr.originAU.zAU) * uStep;
        vxAU = tr.nextStepCoOrbitedAU.xAU - tr.originAU.xAU;
        vzAU = tr.nextStepCoOrbitedAU.zAU - tr.originAU.zAU;
      }

      if (tr.targetSpacePos) {
        const advTarget = advanceBlendedOrbitalCoord(
          tr.targetSpacePos,
          localMonths,
          planetsAtTurnStart,
          runner.starMassSolar
        );
        targetSpaceXAU = advTarget.xAU;
        targetSpaceZAU = advTarget.zAU;
      }
    } else if (!tr.originBodyId) {
      // Staged in open space: blend solar + nearest-planet SOI gravity
      const adv = advanceBlendedOrbitalCoord(
        tr.originAU,
        localMonths,
        planetsAtTurnStart,
        runner.starMassSolar
      );
      xAU = adv.xAU;
      zAU = adv.zAU;
      phase = 'orbit';
      plumeOn = false;
      flipped = false;
      // Tangent orientation computed from live planet positions below
      vxAU = 0;
      vzAU = 0;
    } else {
      // Orbiting a host planet/moon.
      const host = bodiesMap.get(tr.originBodyId);
      if (host) {
        xAU = host.xAU;
        zAU = host.zAU;
      }
      phase = 'orbit';
      plumeOn = false;
      flipped = false;
    }

    const entry: ContinuousShipState = existing ?? {
      id: tr.id,
      inTransit: tr.inTransit,
      xAU,
      yAU: 0,
      zAU,
      vxAU,
      vzAU,
      phase,
      plumeOn,
      flipped,
    };
    entry.inTransit = tr.inTransit;
    entry.xAU = xAU;
    entry.yAU = 0;
    entry.zAU = zAU;
    entry.vxAU = vxAU;
    entry.vzAU = vzAU;
    entry.phase = phase;
    entry.plumeOn = plumeOn;
    entry.flipped = flipped;
    entry.targetSpaceXAU = targetSpaceXAU;
    entry.targetSpaceZAU = targetSpaceZAU;
    shipsMap.set(tr.id, entry);

    prevNow.set(tr.id, {
      prevX: resetPrev ? xAU : oldX,
      prevZ: resetPrev ? zAU : oldZ,
      nowX: xAU,
      nowZ: zAU,
    });
  }

  // Orient open-space staged ships along their exact live blended velocity vector:
  // vTotal = vSolarOrbit + vPlanetOrbit(nearestPlanet, dist) * weight
  const livePlanets = updateLivePlanetGravityList(runner);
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

  return prevNow;
}

export function createGameSimRunner(initialState: GameState): GameSimRunner {
  const starMassSolar = getPrimaryStarMassSolar(initialState);
  const { bodyTracks, bodyTrackMap } = bakeBodyTracks(initialState, starMassSolar);
  const shipTracks = bakeShipTracks(initialState, starMassSolar);

  const frame: ContinuousSimFrame = {
    simTimeMonths: initialState.month,
    simTimeYears: initialState.month / 12,
    monthProgress: 0,
    turnIndex: initialState.month,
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
  };

  evaluateBodyTracks(runner, 0, true);
  evaluateShipTracks(runner, initialState.month, 0, 0, true);
  for (const tr of shipTracks) {
    if (tr.inTransit && tr.targetSpacePos) {
      runner.dummyPrevMap.set(tr.id, { ...tr.targetSpacePos });
    }
  }
  return runner;
}

/**
 * Re-bakes analytic body & ship spatial tracks ONCE when GameState changes
 * (turn commit, new campaign, or new discrete player order). Initializes
 * previous coords to current coords so no false CCD sweeps fire across resets.
 */
export function syncRunnerState(
  runner: GameSimRunner,
  nextState: GameState,
  opts?: { simTimeMonths?: number }
): void {
  runner.state = nextState;
  runner.turnIndex = nextState.month;
  runner.starMassSolar = getPrimaryStarMassSolar(nextState);

  const { bodyTracks, bodyTrackMap } = bakeBodyTracks(nextState, runner.starMassSolar);
  runner.bodyTracks = bodyTracks;
  runner.bodyTrackMap = bodyTrackMap;
  runner.shipTracks = bakeShipTracks(nextState, runner.starMassSolar);

  const simTimeMonths = opts?.simTimeMonths ?? nextState.month;
  const localMonths = simTimeMonths - runner.turnIndex;
  const monthProgress = clamp(localMonths, 0, 1);

  const activeBodyIds = new Set(bodyTracks.map((b) => b.id));
  for (const id of runner.frame.bodies.keys()) {
    if (!activeBodyIds.has(id)) runner.frame.bodies.delete(id);
  }
  const activeShipIds = new Set(runner.shipTracks.map((s) => s.id));
  for (const id of runner.frame.ships.keys()) {
    if (!activeShipIds.has(id)) runner.frame.ships.delete(id);
  }
  runner.dummyPrevMap.clear();

  runner.frame.simTimeMonths = simTimeMonths;
  runner.frame.simTimeYears = simTimeMonths / 12;
  runner.frame.monthProgress = monthProgress;
  runner.frame.turnIndex = runner.turnIndex;
  runner.frame.eventsThisFrame = [];

  evaluateBodyTracks(runner, localMonths, true);
  evaluateShipTracks(runner, simTimeMonths, localMonths, monthProgress, true);

  for (const tr of runner.shipTracks) {
    if (tr.inTransit && tr.targetSpacePos) {
      const s = runner.frame.ships.get(tr.id);
      if (s && s.targetSpaceXAU !== undefined && s.targetSpaceZAU !== undefined) {
        runner.dummyPrevMap.set(tr.id, { xAU: s.targetSpaceXAU, zAU: s.targetSpaceZAU });
      }
    }
  }
}

/**
 * Per-frame continuous update: evaluates closed-form analytic orbits,
 * pre-baked ship trajectories, and radial broadphase + swept CPA CCD.
 * Performs ZERO React updates, ZERO pathfinding, and ZERO economy/AI logic.
 */
export function updateContinuous(
  runner: GameSimRunner,
  simTimeMonths: number,
  dtMonths: number
): ContinuousUpdateResult {
  const localMonths = simTimeMonths - runner.turnIndex;
  const monthProgress = clamp(localMonths, 0, 1);
  const resetPrev = dtMonths <= 0;

  evaluateBodyTracks(runner, localMonths, resetPrev);
  const shipPrevNow = evaluateShipTracks(
    runner,
    simTimeMonths,
    localMonths,
    monthProgress,
    resetPrev
  );

  runner.frame.simTimeMonths = simTimeMonths;
  runner.frame.simTimeYears = simTimeMonths / 12;
  runner.frame.monthProgress = monthProgress;
  runner.frame.turnIndex = runner.turnIndex;

  if (dtMonths <= 0) {
    runner.frame.eventsThisFrame = [];
    return { simTimeMonths, events: [], pairsChecked: 0, pairsPruned: 0 };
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
      posPrev: { x: bState.prevXAU, y: bState.prevYAU, z: bState.prevZAU },
      posNow: { x: bState.xAU, y: bState.yAU, z: bState.zAU },
      radius: bState.radiusAU,
    });
  }

  for (let i = 0; i < runner.shipTracks.length; i++) {
    const tr = runner.shipTracks[i];
    const pn = shipPrevNow.get(tr.id);
    const sState = runner.frame.ships.get(tr.id);
    if (!pn || !sState) continue;

    let targetId: string | null = tr.targetBodyId;
    if (
      tr.inTransit &&
      !tr.targetBodyId &&
      tr.targetSpacePos &&
      sState.targetSpaceXAU !== undefined &&
      sState.targetSpaceZAU !== undefined
    ) {
      const dummyId = `dummy:${tr.id}`;
      const prevDummy = runner.dummyPrevMap.get(tr.id) ?? {
        xAU: sState.targetSpaceXAU,
        zAU: sState.targetSpaceZAU,
      };
      colliders.push({
        id: dummyId,
        kind: 'dummy',
        posPrev: { x: prevDummy.xAU, y: 0, z: prevDummy.zAU },
        posNow: { x: sState.targetSpaceXAU, y: 0, z: sState.targetSpaceZAU },
        radius: DEFAULT_DUMMY_RADIUS_AU,
      });
      runner.dummyPrevMap.set(tr.id, {
        xAU: sState.targetSpaceXAU,
        zAU: sState.targetSpaceZAU,
      });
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

  const tPrev = simTimeMonths - dtMonths;
  const detection = detectSweptCollisions(colliders, tPrev, simTimeMonths);
  runner.frame.eventsThisFrame = detection.events;
  if (detection.events.length > 0) {
    runner.frame.totalEvents += detection.events.length;
    runner.frame.lastEvent = detection.events[detection.events.length - 1];
  }

  return {
    simTimeMonths,
    events: detection.events,
    pairsChecked: detection.pairsChecked,
    pairsPruned: detection.pairsPruned,
  };
}

/**
 * Fixed-cadence strategic turn runner: advances economy, colonies,
 * construction queues, diplomacy, and staggered AI orders, then re-bakes
 * spatial tracks once for the new month.
 */
export function stepTurn(runner: GameSimRunner, turnIndex?: number): GameState {
  const nextState = advanceMonth(runner.state);
  const targetSimTime = turnIndex !== undefined ? turnIndex : nextState.month;
  syncRunnerState(runner, nextState, { simTimeMonths: targetSimTime });
  return nextState;
}
