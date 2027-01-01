/**
 * Zook Astro: Early Space Age — Continuous Spatial Simulation Loop & Turn Runner
 *
 * - Planets & moons evaluate from immutable epoch angles (`epochTheta0 + omega * simTimeMonths`).
 * - Transiting ships follow an exact C1 cubic Hermite `InterceptTrajectory` shared 1:1 with
 *   the renderer (`SystemShips3D.tsx` & `SystemOrderPreview3D.tsx`), eliminating pure-pursuit
 *   oscillation around fast inner planets like Mercury.
 * - `applyRtwpMoveOrders` & `clearFleetRouteOnRunner` update the runner synchronously so orders
 *   are never lost across RTwP ticks or WEGO sweeps.
 * - `previewPendingMovesForSweep` strips applied `move_fleet` orders from `pendingOrders` so
 *   `stepTurn` never double-applies moves or wipes chained waypoints.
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
  sampleInterceptTrajectory,
  solveFixedPointTransfer,
  solveInterceptTrajectory,
  type InterceptTrajectory,
} from '../../sim/interceptTrajectory';
import { sampleKeplerOrbit3DAU } from '../../sim/keplerOrbit';
import {
  advanceBlendedOrbitalCoord,
  computeBlendedOrbitalVelocityMs,
  computePlanetSoiRadiusAU,
  DAYS_PER_MONTH,
  estimatePlanetMassEarth,
  sampleTransitMotion,
  type PlanetGravityBody,
} from '../../sim/propulsion';
import {
  computeDynamicShipSpeed,
  computeFleetTransitProfile,
  getFleetPositionAU,
  getPrimaryStarMassSolar,
  isFleetInTransit,
  type FleetTransitProfileData,
} from './fleetTransit';
import { canFleetMoveToBody } from './habitabilityRules';
import { advanceDailyColonization, dispatchColonizeTile, isColonyShip } from './colonization';
import { advanceDailySimCityConstruction } from './simCityEngine';
import { advanceDailyShipLaunches, advanceMonth, applyMoveFleetOrder, formatSimDateWithDay } from './tickEngine';
import { advanceTradeRoutesTick } from './tradeRoutes';
import type { FleetUnit, FleetWaypoint, GameOrder, GameState, SpaceCoord, WorldBody } from './types';

const DEFAULT_SHIP_RADIUS_AU = 0.008;
const DEFAULT_PLANET_RADIUS_AU = 0.018;
const DEFAULT_MOON_RADIUS_AU = 0.009;
const DEFAULT_DUMMY_RADIUS_AU = 0.012;
const TRAIL_MIN_STEP_AU = 0.015;
const MAX_TRAIL_POINTS = 120;

export interface BakedBodyTrack {
  id: string;
  kind: 'planet' | 'moon';
  parentId: string | null;
  orbitAU: number;
  ecc: number;
  incDeg: number;
  omegaNodeDeg: number;
  argPeriDeg: number;
  moonOffsetAU: number;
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
  xAU: number;
  yAU: number;
  zAU: number;
  originBodyId: string | null;
  targetBodyId: string | null;
  targetSpacePos: SpaceCoord | null;
  waypoints: FleetWaypoint[];
  effectiveSpeedAU: number;
  transitStartMonth: number;
  estTotalMonths: number;
  interceptArc: InterceptTrajectory | null;
  transitProfile: FleetTransitProfileData | null;
  radiusAU: number;
}

export interface GameSimRunner {
  state: GameState;
  turnIndex: number;
  lastProcessedDayIndex: number;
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
  shipsLaunchedCount: number;
  colonizationEventsCount: number;
  pairsChecked: number;
  pairsPruned: number;
}

function getBodyRadiusAU(body: WorldBody): number {
  const base = body.kind === 'moon' ? DEFAULT_MOON_RADIUS_AU : DEFAULT_PLANET_RADIUS_AU;
  const scaled = body.radiusEarth ? Math.max(0.004, Math.min(0.045, body.radiusEarth * 0.008)) : base;
  return Math.max(base * 0.5, scaled);
}

export function evalBodyPosAtTime(
  bodyTrackMap: Map<string, BakedBodyTrack>,
  bodyId: string,
  tMonths: number
): SpaceCoord {
  const bt = bodyTrackMap.get(bodyId);
  if (!bt) return { xAU: 0, yAU: 0, zAU: 0 };
  const theta = bt.epochTheta0 + bt.omega * tMonths;
  if (bt.parentId) {
    const p = evalBodyPosAtTime(bodyTrackMap, bt.parentId, tMonths);
    return {
      xAU: p.xAU + Math.cos(theta) * bt.moonOffsetAU,
      yAU: p.yAU ?? 0,
      zAU: p.zAU + Math.sin(theta) * bt.moonOffsetAU,
    };
  }
  return sampleKeplerOrbit3DAU(
    bt.orbitAU,
    bt.ecc,
    bt.incDeg,
    bt.omegaNodeDeg,
    bt.argPeriDeg,
    theta
  );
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
    const ecc = b.parentId ? 0 : Math.max(0, Math.min(0.65, b.orbitEcc ?? 0));
    const incDeg = b.parentId ? 0 : Math.max(-25, Math.min(25, b.orbitIncDeg ?? 0));
    const omegaNodeDeg = b.parentId ? 0 : b.orbitOmegaNodeDeg ?? 0;
    const argPeriDeg = b.parentId ? 0 : b.orbitArgPeriDeg ?? 0;
    const initPos = b.parentId
      ? { xAU: Math.cos(b.orbitAngleRad) * b.orbitAU, yAU: 0, zAU: Math.sin(b.orbitAngleRad) * b.orbitAU }
      : sampleKeplerOrbit3DAU(b.orbitAU, ecc, incDeg, omegaNodeDeg, argPeriDeg, b.orbitAngleRad);
    const soiRadiusAU = b.parentId
      ? 0
      : computePlanetSoiRadiusAU(
          {
            posAU: initPos,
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
      ecc,
      incDeg,
      omegaNodeDeg,
      argPeriDeg,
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

function solveArcForLeg(
  bodyTrackMap: Map<string, BakedBodyTrack>,
  originAU: SpaceCoord,
  startTimeMonths: number,
  speedAUPerMonth: number,
  targetBodyId: string | null,
  targetSpacePos: SpaceCoord | null,
  starMassSolar: number,
  v0AU?: SpaceCoord
): InterceptTrajectory | null {
  if (targetBodyId) {
    return solveInterceptTrajectory(
      originAU,
      startTimeMonths,
      speedAUPerMonth,
      (t) => evalBodyPosAtTime(bodyTrackMap, targetBodyId, t),
      { starMassSolar, v0AU }
    );
  }
  if (targetSpacePos) {
    return solveFixedPointTransfer(originAU, targetSpacePos, startTimeMonths, speedAUPerMonth, {
      starMassSolar,
      v0AU,
    });
  }
  return null;
}

function sameSpaceCoord(a: SpaceCoord | null, b: SpaceCoord | null): boolean {
  if (!a && !b) return true;
  if (!a || !b) return false;
  return Math.hypot(a.xAU - b.xAU, a.zAU - b.zAU) < 0.01;
}

function buildShipTrack(
  fl: FleetUnit,
  state: GameState,
  bodyTrackMap: Map<string, BakedBodyTrack>,
  starMassSolar: number,
  simTimeMonths: number,
  existing?: BakedShipTrack,
  preserveContinuous = false
): BakedShipTrack {
  const faction = state.factions.find((f) => f.id === fl.factionId);
  const design = fl.designId ? state.shipDesigns.find((d) => d.id === fl.designId) : undefined;
  const bodyMap = new Map(state.bodies.map((b) => [b.id, b]));
  const stateInTransit = isFleetInTransit(fl);
  const flTargetBodyId = fl.targetBodyId ?? null;
  const flTargetSpace = fl.targetSpacePos ? { xAU: fl.targetSpacePos.xAU, zAU: fl.targetSpacePos.zAU } : null;

  // Always honor explicit destination/waypoint changes from `fl` so redirects,
  // route clears, and Shift+Right-click waypoints are NEVER overwritten!
  const sameDestination = Boolean(
    preserveContinuous &&
      existing &&
      existing.inTransit === stateInTransit &&
      existing.targetBodyId === flTargetBodyId &&
      sameSpaceCoord(existing.targetSpacePos, flTargetSpace)
  );

  const inTransit = stateInTransit;
  const originBodyId = inTransit ? null : fl.bodyId;
  const targetBodyId = inTransit ? flTargetBodyId : null;
  const targetSpacePos = inTransit ? flTargetSpace : null;
  const waypoints = (fl.waypoints ?? []).map((w) => ({ ...w }));

  const basePos = getFleetPositionAU(fl, state.bodies);
  // Preserve exact continuous 3D coordinate when `preserveContinuous` is active (zero teleport).
  const xAU = preserveContinuous && existing ? existing.xAU : basePos.xAU;
  const yAU = preserveContinuous && existing ? existing.yAU : (basePos.yAU ?? 0);
  const zAU = preserveContinuous && existing ? existing.zAU : basePos.zAU;

  const targetBody = targetBodyId ? bodyMap.get(targetBodyId) ?? null : null;
  const effectiveSpeedAU = computeDynamicShipSpeed(fl, faction, state.bodies, { targetBody }).effectiveSpeedAU;

  let interceptArc: InterceptTrajectory | null = null;
  let transitProfile: FleetTransitProfileData | null = null;
  let transitStartMonth = fl.transitStartMonth ?? simTimeMonths;
  let estTotalMonths = 1;

  if (inTransit) {
    const speedDrift =
      existing && existing.effectiveSpeedAU > 0
        ? Math.abs(effectiveSpeedAU - existing.effectiveSpeedAU) / existing.effectiveSpeedAU
        : 1;
    if (sameDestination && existing?.interceptArc && speedDrift <= 0.02) {
      interceptArc = existing.interceptArc;
      transitProfile = existing.transitProfile;
      transitStartMonth = interceptArc.startTimeMonths;
      estTotalMonths = interceptArc.durationMonths;
    } else {
      let initVel: SpaceCoord | undefined;
      if (existing?.interceptArc) {
        const prevU = clamp(
          (simTimeMonths - existing.interceptArc.startTimeMonths) /
            Math.max(1e-4, existing.interceptArc.durationMonths),
          0,
          1
        );
        const pt = sampleInterceptTrajectory(existing.interceptArc, prevU);
        initVel = { xAU: pt.vxAU, yAU: pt.vyAU, zAU: pt.vzAU };
      }
      interceptArc = solveArcForLeg(
        bodyTrackMap,
        { xAU, yAU, zAU },
        simTimeMonths,
        effectiveSpeedAU,
        targetBodyId,
        targetSpacePos,
        starMassSolar,
        initVel
      );
      if (interceptArc) {
        transitStartMonth = interceptArc.startTimeMonths;
        estTotalMonths = interceptArc.durationMonths;
        transitProfile = computeFleetTransitProfile(
          fl,
          Math.max(0.001, interceptArc.arcLengthAU),
          faction,
          state.bodies,
          { design, originAU: interceptArc.p0, targetAU: interceptArc.p1, starMassSolar }
        );
      }
    }
  }

  return {
    id: fl.id,
    factionId: fl.factionId,
    shipClass: fl.shipClass,
    inTransit,
    xAU,
    yAU,
    zAU,
    originBodyId,
    targetBodyId,
    targetSpacePos,
    waypoints,
    effectiveSpeedAU,
    transitStartMonth,
    estTotalMonths,
    interceptArc,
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
    let yAU: number;
    let zAU: number;
    if (t.parentId) {
      const parent = bodiesMap.get(t.parentId);
      xAU = (parent ? parent.xAU : 0) + Math.cos(theta) * t.moonOffsetAU;
      yAU = parent ? parent.yAU : 0;
      zAU = (parent ? parent.zAU : 0) + Math.sin(theta) * t.moonOffsetAU;
    } else {
      const pos3 = sampleKeplerOrbit3DAU(
        t.orbitAU,
        t.ecc,
        t.incDeg,
        t.omegaNodeDeg,
        t.argPeriDeg,
        theta
      );
      xAU = pos3.xAU;
      yAU = pos3.yAU;
      zAU = pos3.zAU;
    }

    let entry = bodiesMap.get(t.id);
    if (!entry) {
      entry = { id: t.id, xAU, yAU, zAU, prevXAU: xAU, prevYAU: yAU, prevZAU: zAU, radiusAU: t.radiusAU };
      bodiesMap.set(t.id, entry);
    } else {
      entry.prevXAU = resetPrev ? xAU : entry.xAU;
      entry.prevYAU = resetPrev ? yAU : entry.yAU;
      entry.prevZAU = resetPrev ? zAU : entry.zAU;
      entry.xAU = xAU;
      entry.yAU = yAU;
      entry.zAU = zAU;
      entry.radiusAU = t.radiusAU;
    }
  }
}

function updatePlanetGravityList(runner: GameSimRunner, usePrev: boolean): PlanetGravityBody[] {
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
  yAU: number,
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
    trail.push({ xAU, yAU, zAU });
    return trail;
  }
  const last = trail[trail.length - 1];
  if (Math.hypot(xAU - last.xAU, yAU - (last.yAU ?? 0), zAU - last.zAU) >= TRAIL_MIN_STEP_AU) {
    trail.push({ xAU, yAU, zAU });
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
): {
  prevNow: Map<string, { prevX: number; prevY: number; prevZ: number; nowX: number; nowY: number; nowZ: number }>;
  arrivalsCount: number;
} {
  const bodiesMap = runner.frame.bodies;
  const shipsMap = runner.frame.ships;
  const bodyById = new Map(runner.state.bodies.map((b) => [b.id, b]));
  const prevPlanets = updatePlanetGravityList(runner, dtMonths > 0);
  const prevNow = new Map<string, { prevX: number; prevY: number; prevZ: number; nowX: number; nowY: number; nowZ: number }>();
  let arrivalsCount = 0;

  for (let i = 0; i < runner.shipTracks.length; i++) {
    const tr = runner.shipTracks[i];
    const oldX = tr.xAU;
    const oldY = tr.yAU;
    const oldZ = tr.zAU;
    let vxAU = 0;
    let vyAU = 0;
    let vzAU = 0;
    let phase: ContinuousShipPhase = 'orbit';
    let plumeOn = false;
    let flipped = false;
    let interceptU: number | undefined;

    if (tr.inTransit) {
      if (!tr.interceptArc) {
        tr.interceptArc = solveArcForLeg(
          runner.bodyTrackMap,
          { xAU: tr.xAU, yAU: tr.yAU, zAU: tr.zAU },
          simTimeMonths,
          tr.effectiveSpeedAU,
          tr.targetBodyId,
          tr.targetSpacePos,
          runner.starMassSolar
        );
        if (tr.interceptArc) {
          tr.transitStartMonth = tr.interceptArc.startTimeMonths;
          tr.estTotalMonths = tr.interceptArc.durationMonths;
        }
      }

      const arc = tr.interceptArc;
      if (arc) {
        const rawU = (simTimeMonths - arc.startTimeMonths) / Math.max(1e-4, arc.durationMonths);
        if (rawU >= 1.0) {
          tr.xAU = arc.p1.xAU;
          tr.yAU = arc.p1.yAU ?? 0;
          tr.zAU = arc.p1.zAU;
          arrivalsCount++;
          if (tr.targetBodyId) {
            tr.originBodyId = tr.targetBodyId;
            tr.targetBodyId = null;
          } else {
            tr.originBodyId = null;
            tr.targetSpacePos = null;
          }
          tr.inTransit = false;
          tr.interceptArc = null;
          tr.transitProfile = null;

          // Immediately chain to the next queued waypoint on the exact arrival day.
          while (tr.waypoints.length > 0) {
            const nextWp = tr.waypoints.shift()!;
            if (nextWp.kind === 'body') {
              if (nextWp.bodyId === tr.originBodyId) continue;
              const nextBody = bodyById.get(nextWp.bodyId);
              if (!nextBody || !canFleetMoveToBody(tr.shipClass, nextBody, 'orbit').allowed) continue;
              tr.originBodyId = null;
              tr.targetBodyId = nextWp.bodyId;
              tr.targetSpacePos = null;
              tr.inTransit = true;
            } else {
              if (Math.hypot(nextWp.xAU - tr.xAU, nextWp.zAU - tr.zAU) < 0.03) continue;
              tr.originBodyId = null;
              tr.targetBodyId = null;
              tr.targetSpacePos = { xAU: nextWp.xAU, yAU: 0, zAU: nextWp.zAU };
              tr.inTransit = true;
            }
            tr.interceptArc = solveArcForLeg(
              runner.bodyTrackMap,
              { xAU: tr.xAU, yAU: tr.yAU, zAU: tr.zAU },
              simTimeMonths,
              tr.effectiveSpeedAU,
              tr.targetBodyId,
              tr.targetSpacePos,
              runner.starMassSolar
            );
            if (tr.interceptArc) {
              tr.transitStartMonth = tr.interceptArc.startTimeMonths;
              tr.estTotalMonths = tr.interceptArc.durationMonths;
              interceptU = 0;
            }
            break;
          }
        } else {
          const uClamped = clamp(rawU, 0, 1);
          const pt = sampleInterceptTrajectory(arc, uClamped);
          tr.xAU = pt.xAU;
          tr.yAU = pt.yAU;
          tr.zAU = pt.zAU;
          vxAU = pt.vxAU;
          vyAU = pt.vyAU;
          vzAU = pt.vzAU;
          interceptU = uClamped;

          const tp = tr.transitProfile;
          const motion = tp
            ? sampleTransitMotion(tp.profile, uClamped, tp.distanceM, tp.accelMs2, tp.brakeAccelMs2)
            : null;
          phase = motion ? motion.phase : 'burn';
          plumeOn = motion ? motion.plumeOn : true;
          flipped = motion ? motion.flipped : false;
        }
      }
    } else if (!tr.originBodyId) {
      if (dtMonths > 0) {
        const adv = advanceBlendedOrbitalCoord(
          { xAU: tr.xAU, yAU: tr.yAU, zAU: tr.zAU },
          dtMonths,
          prevPlanets,
          runner.starMassSolar
        );
        tr.xAU = adv.xAU;
        tr.zAU = adv.zAU;
      }
    } else {
      const host = bodiesMap.get(tr.originBodyId);
      if (host) {
        tr.xAU = host.xAU;
        tr.yAU = host.yAU;
        tr.zAU = host.zAU;
      }
    }

    let entry = shipsMap.get(tr.id);
    if (!entry) {
      entry = {
        id: tr.id,
        inTransit: tr.inTransit,
        xAU: tr.xAU,
        yAU: tr.yAU,
        zAU: tr.zAU,
        vxAU,
        vyAU,
        vzAU,
        phase,
        plumeOn,
        flipped,
      };
      shipsMap.set(tr.id, entry);
    } else {
      entry.inTransit = tr.inTransit;
      entry.xAU = tr.xAU;
      entry.yAU = tr.yAU;
      entry.zAU = tr.zAU;
      entry.vxAU = vxAU;
      entry.vyAU = vyAU;
      entry.vzAU = vzAU;
      entry.phase = phase;
      entry.plumeOn = plumeOn;
      entry.flipped = flipped;
    }
    entry.originBodyId = tr.originBodyId;
    entry.interceptArc = tr.inTransit ? tr.interceptArc : null;
    entry.interceptU = tr.inTransit ? interceptU : undefined;
    if (tr.inTransit && tr.interceptArc) {
      const uVal = interceptU ?? 0;
      entry.remainingDays = Math.max(
        1,
        Math.ceil(Math.max(0, tr.interceptArc.arrivalTimeMonths - simTimeMonths) * DAYS_PER_MONTH)
      );
      entry.remainingDistanceAU = Math.max(0.01, tr.interceptArc.arcLengthAU * Math.max(0, 1 - uVal));
    } else {
      entry.remainingDays = undefined;
      entry.remainingDistanceAU = undefined;
    }
    entry.targetSpaceXAU = tr.inTransit && tr.interceptArc ? tr.interceptArc.p1.xAU : tr.targetSpacePos?.xAU;
    entry.targetSpaceZAU = tr.inTransit && tr.interceptArc ? tr.interceptArc.p1.zAU : tr.targetSpacePos?.zAU;

    const appendTrail = (dtMonths > 0 || resetPrev) && (tr.inTransit || !tr.originBodyId);
    entry.trailAU = recordTrailPoint(runner.shipTrails, tr.id, tr.xAU, tr.yAU, tr.zAU, appendTrail);

    prevNow.set(tr.id, {
      prevX: resetPrev ? tr.xAU : oldX,
      prevY: resetPrev ? tr.yAU : oldY,
      prevZ: resetPrev ? tr.zAU : oldZ,
      nowX: tr.xAU,
      nowY: tr.yAU,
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
    buildShipTrack(fl, initialState, bodyTrackMap, starMassSolar, initialState.month)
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
    lastProcessedDayIndex: Math.floor(initialState.month * DAYS_PER_MONTH),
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
    buildShipTrack(fl, nextState, bodyTrackMap, runner.starMassSolar, simTimeMonths, prevTracks.get(fl.id), preserve)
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
  runner.lastProcessedDayIndex = Math.floor(simTimeMonths * DAYS_PER_MONTH);
  runner.frame.eventsThisFrame = [];
  stampFrameClock(runner.frame, nextState.startYear, simTimeMonths);
  evaluateBodyTracks(runner, simTimeMonths, true);
  integrateShips(runner, simTimeMonths, 0, true);
}

export function flushContinuousSpatialToState(runner: GameSimRunner): GameState {
  const simT = runner.frame.simTimeMonths;
  const twoPi = Math.PI * 2;
  const trackById = new Map(runner.shipTracks.map((t) => [t.id, t]));
  return {
    ...runner.state,
    bodies: runner.state.bodies.map((b) => {
      const bt = runner.bodyTrackMap.get(b.id);
      if (!bt) return b;
      const angle = (((bt.epochTheta0 + bt.omega * simT) % twoPi) + twoPi) % twoPi;
      return { ...b, orbitAngleRad: angle };
    }),
    fleets: runner.state.fleets.map((fl) => {
      const tr = trackById.get(fl.id);
      if (!tr) return fl;
      return {
        ...fl,
        bodyId: tr.originBodyId,
        spacePos: tr.originBodyId ? null : { xAU: tr.xAU, yAU: tr.yAU, zAU: tr.zAU },
        targetBodyId: tr.targetBodyId,
        targetSpacePos: tr.targetSpacePos ? { ...tr.targetSpacePos } : null,
        waypoints: tr.waypoints.map((w) => ({ ...w })),
        departTickFrac: undefined,
        transitStartMonth: tr.inTransit ? tr.transitStartMonth : undefined,
        transitTotalMonths: tr.inTransit ? Math.max(0.05, tr.estTotalMonths) : undefined,
      };
    }),
  };
}

/**
 * Synchronously applies RTwP `move_fleet` orders directly onto `runner` (zero async race with `stepTurn`).
 */
export function applyRtwpMoveOrders(
  runner: GameSimRunner,
  orders: Array<Extract<GameOrder, { kind: 'move_fleet' }>>
): GameState {
  const flushed = flushContinuousSpatialToState(runner);
  const fleetIds = new Set(orders.map((o) => o.fleetId));
  const draft: GameState = {
    ...flushed,
    fleets: flushed.fleets.map((f) => ({
      ...f,
      spacePos: f.spacePos ? { ...f.spacePos } : null,
      targetSpacePos: f.targetSpacePos ? { ...f.targetSpacePos } : null,
      waypoints: (f.waypoints ?? []).map((w) => ({ ...w })),
    })),
    pendingOrders: flushed.pendingOrders.filter(
      (o) => !(o.kind === 'move_fleet' && fleetIds.has(o.fleetId))
    ),
  };
  for (const order of orders) {
    applyMoveFleetOrder(draft, order, 0);
  }
  syncRunnerState(runner, draft, { simTimeMonths: runner.frame.simTimeMonths, preserveContinuous: true });
  return draft;
}

/**
 * Synchronously clears queued moves and waypoints for a fleet directly on `runner`.
 */
export function clearFleetRouteOnRunner(runner: GameSimRunner, fleetId: string): GameState {
  const flushed = flushContinuousSpatialToState(runner);
  const next: GameState = {
    ...flushed,
    pendingOrders: flushed.pendingOrders.filter(
      (o) => !(o.kind === 'move_fleet' && o.fleetId === fleetId)
    ),
    fleets: flushed.fleets.map((f) => (f.id === fleetId ? { ...f, waypoints: [] } : f)),
  };
  syncRunnerState(runner, next, { simTimeMonths: runner.frame.simTimeMonths, preserveContinuous: true });
  return next;
}

/**
 * Applies queued WEGO `move_fleet` orders right before the 480ms sweep and strips them
 * from `runner.state.pendingOrders` so `stepTurn` never double-applies them or wipes waypoints.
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
    pendingOrders: flushed.pendingOrders.filter((o) => o.kind !== 'move_fleet'),
  };
  for (const order of moveOrders) {
    applyMoveFleetOrder(draft, order, 0);
  }
  syncRunnerState(runner, draft, { simTimeMonths: runner.frame.simTimeMonths, preserveContinuous: true });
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
    return {
      simTimeMonths,
      events: [],
      arrivalsCount: 0,
      shipsLaunchedCount: 0,
      colonizationEventsCount: 0,
      pairsChecked: 0,
      pairsPruned: 0,
    };
  }

  let shipsLaunchedCount = 0;
  let colonizationEventsCount = 0;
  const newDayIndex = Math.floor(simTimeMonths * DAYS_PER_MONTH + 1e-6);
  if (newDayIndex > runner.lastProcessedDayIndex) {
    const elapsedDays = newDayIndex - runner.lastProcessedDayIndex;
    runner.lastProcessedDayIndex = newDayIndex;
    if (runner.state.shipQueue.length > 0) {
      const pendingTargets = runner.state.shipQueue
        .filter((sq) => Boolean(sq.autoColonizeTarget))
        .map((sq) => ({ id: sq.id, factionId: sq.factionId, target: sq.autoColonizeTarget! }));
      const launchRes = advanceDailyShipLaunches(runner.state, elapsedDays);
      runner.state = launchRes.state;
      if (launchRes.launchedCount > 0) {
        shipsLaunchedCount = launchRes.launchedCount;
        for (const pt of pendingTargets) {
          const stillQueued = runner.state.shipQueue.some((q) => q.id === pt.id);
          if (!stillQueued) {
            const targetBody = runner.state.bodies.find((b) => b.id === pt.target.bodyId);
            const targetCell = targetBody?.voronoiCells.find((c) => c.id === pt.target.cellId);
            if (targetCell?.pendingClaim?.buildingShipQueueId === pt.id) {
              const cleared: GameState = {
                ...runner.state,
                bodies: runner.state.bodies.map((b) =>
                  b.id !== pt.target.bodyId
                    ? b
                    : {
                        ...b,
                        voronoiCells: b.voronoiCells.map((c) =>
                          c.id !== pt.target.cellId ? c : { ...c, pendingClaim: null }
                        ),
                      }
                ),
              };
              const idleCol = cleared.fleets.find(
                (f) => f.factionId === pt.factionId && isColonyShip(f.shipClass) && !f.colonizeMission
              );
              if (idleCol) {
                runner.state = dispatchColonizeTile(
                  cleared,
                  pt.factionId,
                  pt.target.bodyId,
                  pt.target.cellId,
                  { preferredFleetId: idleCol.id, simTimeMonths }
                ).state;
              }
            }
          }
        }
        const existingIds = new Set(runner.shipTracks.map((t) => t.id));
        for (const fl of runner.state.fleets) {
          if (!existingIds.has(fl.id)) {
            const newTrack = buildShipTrack(
              fl,
              runner.state,
              runner.bodyTrackMap,
              runner.starMassSolar,
              simTimeMonths
            );
            runner.shipTracks.push(newTrack);
          }
        }
      }
    }

    const colRes = advanceDailyColonization(runner.state, simTimeMonths, elapsedDays);
    if (colRes.changedCount > 0) {
      colonizationEventsCount = colRes.changedCount;
      runner.state = colRes.state;
      const aliveIds = new Set(runner.state.fleets.map((f) => f.id));
      runner.shipTracks = runner.shipTracks.filter((tr) => aliveIds.has(tr.id));
      for (const id of runner.frame.ships.keys()) {
        if (!aliveIds.has(id)) runner.frame.ships.delete(id);
      }
    }

    const simCityRes = advanceDailySimCityConstruction(runner.state, elapsedDays);
    if (simCityRes.state !== runner.state) {
      runner.state = simCityRes.state;
      if (simCityRes.completedCount > 0) {
        colonizationEventsCount += simCityRes.completedCount;
      }
    } else {
      runner.state = colRes.state;
    }

    if ((runner.state.tradeRoutes?.length ?? 0) > 0) {
      const tradeRes = advanceTradeRoutesTick(runner.state, elapsedDays);
      runner.state = tradeRes.state;
      if (tradeRes.deliveredCount > 0) colonizationEventsCount += tradeRes.deliveredCount;
      const trById = new Map(runner.shipTracks.map((t) => [t.id, t]));
      for (const fl of runner.state.fleets) {
        if (!fl.tradeAssignment) continue;
        const ex = trById.get(fl.id);
        if (ex && fl.targetBodyId !== ex.targetBodyId) {
          const rebuilt = buildShipTrack(
            fl,
            runner.state,
            runner.bodyTrackMap,
            runner.starMassSolar,
            simTimeMonths,
            ex,
            false
          );
          const idx = runner.shipTracks.findIndex((t) => t.id === fl.id);
          if (idx >= 0) runner.shipTracks[idx] = rebuilt;
        }
      }
    }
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
    const pn = prevNow.get(tr.id);
    if (!pn) continue;
    let targetId: string | null = tr.targetBodyId;
    if (tr.inTransit && !tr.targetBodyId && tr.interceptArc) {
      const dummyId = `dummy:${tr.id}`;
      const p1 = tr.interceptArc.p1;
      const prevDummy = runner.dummyPrevMap.get(tr.id) ?? p1;
      colliders.push({
        id: dummyId,
        kind: 'dummy',
        posPrev: { x: prevDummy.xAU, y: prevDummy.yAU ?? 0, z: prevDummy.zAU },
        posNow: { x: p1.xAU, y: p1.yAU ?? 0, z: p1.zAU },
        radius: DEFAULT_DUMMY_RADIUS_AU,
      });
      runner.dummyPrevMap.set(tr.id, { xAU: p1.xAU, yAU: p1.yAU ?? 0, zAU: p1.zAU });
      targetId = dummyId;
    }
    colliders.push({
      id: tr.id,
      kind: 'ship',
      factionId: tr.factionId,
      targetId,
      posPrev: { x: pn.prevX, y: pn.prevY, z: pn.prevZ },
      posNow: { x: pn.nowX, y: pn.nowY, z: pn.nowZ },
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
    shipsLaunchedCount,
    colonizationEventsCount,
    pairsChecked: detection.pairsChecked,
    pairsPruned: detection.pairsPruned,
  };
}

export function stepDayOnRunner(runner: GameSimRunner): {
  state: GameState;
  crossedMonth: boolean;
  shipsLaunchedCount: number;
} {
  previewPendingMovesForSweep(runner);
  const startT = runner.frame.simTimeMonths;
  const dtDays = 1 / DAYS_PER_MONTH;
  const nextT = startT + dtDays;
  const res = updateContinuous(runner, nextT, dtDays);
  if (nextT >= runner.turnIndex + 1 - 1e-6) {
    const nextState = stepTurn(runner, Math.floor(nextT + 1e-6));
    return { state: nextState, crossedMonth: true, shipsLaunchedCount: res.shipsLaunchedCount };
  }
  const flushed = flushContinuousSpatialToState(runner);
  syncRunnerState(runner, flushed, { simTimeMonths: nextT, preserveContinuous: true });
  return { state: flushed, crossedMonth: false, shipsLaunchedCount: res.shipsLaunchedCount };
}

export function stepTurn(runner: GameSimRunner, turnIndex?: number): GameState {
  const synced = flushContinuousSpatialToState(runner);
  const nextState = advanceMonth(synced, {
    skipSpatialStep: true,
    skipDailyShipStep: true,
  });
  const keepTime =
    turnIndex !== undefined ? Math.max(runner.frame.simTimeMonths, turnIndex) : runner.frame.simTimeMonths;
  syncRunnerState(runner, nextState, { simTimeMonths: keepTime, preserveContinuous: true });
  return nextState;
}
