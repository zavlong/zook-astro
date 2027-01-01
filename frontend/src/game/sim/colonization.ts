/**
 * Zook Astro: Early Space Age — Physical Colonization Dispatch & Daily Resolution
 *
 * Replaces instant remote "Claim tile" clicks with real Colony Ship missions:
 *   1. If an idle Colony Ship orbits the target body -> immediate 2-day de-orbit.
 *   2. If an idle Colony Ship orbits another body -> 3D Keplerian intercept dispatch.
 *   3. If no idle Colony Ship exists -> queues one at nearest capable body with `autoColonizeTarget`.
 *   4. First ship to arrive claims the tile & drops a `dome_core` Outpost `SurfacePin`.
 *      Any second/rival ship arriving at an already-claimed tile enters **Holding Orbit**.
 */

import { DAYS_PER_MONTH } from '../../sim/propulsion';
import { solveInterceptTrajectory } from '../../sim/interceptTrajectory';
import { computeTileClaimCost, SHIP_CLASSES } from './catalog';
import { computeCivicCoreVisualProfile } from './colonyProgression';
import { computeShipPassengerCapacity } from './designerCatalog';
import { canAfford, spendResources } from './economyTick';
import {
  createZeroStockpile,
  invalidatePlanetLogisticsCache,
  recomputeEmpireResourcesFromLocalStockpiles,
  STARTER_OUTPOST_LOCAL_STOCKPILE,
} from './localLogistics';
import {
  computeDynamicShipSpeed,
  getBodyCoordsAU,
  getFleetPositionAU,
  isFleetInTransit,
} from './fleetTransit';
import { canBuildShipAtBody, evaluateAirlessTileThermal, isAirlessBody } from './habitabilityRules';
import { queueOrderWithUpfrontCost } from './orderEscrow';
import { dirToLatLonDeg, normalizeDir3 } from './planetFieldSampler';
import { doesTileRequireOxygenGrid } from './simCitySpatial';
import { autoPlaceSurfacePin } from './surfacePins';
import { evaluateTileClaimReachability, hasExtremeHabitats } from './tileReachability';
import { compressSurfaceRadiusM } from '../../core/rendering/webgpu/planetGen/terrainFloatingOrigin';
import type {
  FleetUnit,
  GameState,
  ShipClassId,
  SurfacePin,
  TickEvent,
  VoronoiCell,
  WorldBody,
} from './types';

export const DEORBIT_DAYS = 2;

export function isColonyShip(shipClass: ShipClassId): boolean {
  return shipClass === 'lander' || shipClass === 'colony_ark';
}

export function findBestIdleColonyShip(
  state: GameState,
  factionId: string,
  targetBodyId: string,
  preferredFleetId?: string
): FleetUnit | null {
  const candidates = state.fleets.filter(
    (f) =>
      f.factionId === factionId &&
      isColonyShip(f.shipClass) &&
      f.hull > 0 &&
      !isFleetInTransit(f) &&
      !f.colonizeMission
  );
  if (candidates.length === 0) return null;

  if (preferredFleetId) {
    const exact = candidates.find((f) => f.id === preferredFleetId);
    if (exact) return exact;
  }

  const orbitingHere = candidates.find((f) => f.bodyId === targetBodyId);
  if (orbitingHere) return orbitingHere;

  const targetBody = state.bodies.find((b) => b.id === targetBodyId);
  if (!targetBody) return candidates[0];
  const tPos = getBodyCoordsAU(targetBody, state.bodies);

  let best = candidates[0];
  let bestDist = Infinity;
  for (const fl of candidates) {
    const pos = getFleetPositionAU(fl, state.bodies);
    const d = Math.hypot(pos.xAU - tPos.xAU, (pos.yAU ?? 0) - (tPos.yAU ?? 0), pos.zAU - tPos.zAU);
    if (d < bestDist) {
      bestDist = d;
      best = fl;
    }
  }
  return best;
}

export function hasLocalColonyOnBody(body: WorldBody, factionId: string): boolean {
  return body.voronoiCells.some((c) => c.ownerFactionId === factionId);
}

export type ColonizeDispatchMode = 'local_expand' | 'deorbit' | 'dispatch' | 'build_ship' | 'blocked';

export interface ColonizeDispatchInfo {
  mode: ColonizeDispatchMode;
  label: string;
  fleetName?: string;
  etaDays?: number;
  reason?: string;
}

export function isOffWorldNonAdjacentColonizable(
  body: WorldBody,
  cell: VoronoiCell,
  unlockedTechs?: readonly import('./types').TechId[],
  homeTempK = 288
): boolean {
  const isHomeworld = Boolean(body.isHomeworld || body.id === 'earth');
  if (isHomeworld) return false;
  if (cell.ownerFactionId !== null) return false;
  if (cell.isOcean && !hasExtremeHabitats(unlockedTechs)) return false;
  if (!cell.isOcean && isAirlessBody(body)) {
    const thermal = evaluateAirlessTileThermal(cell, body, homeTempK, unlockedTechs ?? []);
    if (!thermal.unlocked) return false;
  }
  return true;
}

export function previewColonizeDispatch(
  state: GameState,
  factionId: string,
  body: WorldBody,
  cell: VoronoiCell
): ColonizeDispatchInfo {
  const faction = state.factions.find((f) => f.id === factionId);
  const reach = evaluateTileClaimReachability(
    body,
    cell,
    factionId,
    faction?.unlockedTechs,
    state.homeworldTempK
  );
  const airlessLocked =
    !cell.isOcean &&
    isAirlessBody(body) &&
    !evaluateAirlessTileThermal(cell, body, state.homeworldTempK, faction?.unlockedTechs ?? []).unlocked;
  const isHardBlocked =
    cell.ownerFactionId !== null ||
    (cell.isOcean && !hasExtremeHabitats(faction?.unlockedTechs)) ||
    airlessLocked;
  const canUseOffWorldShip =
    !reach.allowed &&
    !isHardBlocked &&
    isOffWorldNonAdjacentColonizable(body, cell, faction?.unlockedTechs, state.homeworldTempK);
  if (!reach.allowed && !canUseOffWorldShip) {
    return { mode: 'blocked', label: 'Unreachable', reason: reach.reason };
  }
  if (reach.allowed && hasLocalColonyOnBody(body, factionId)) {
    return { mode: 'local_expand', label: 'Claim Tile' };
  }
  const idle = findBestIdleColonyShip(state, factionId, body.id);
  if (idle && idle.bodyId === body.id) {
    return { mode: 'deorbit', label: `Deploy (${DEORBIT_DAYS}d)`, fleetName: idle.name, etaDays: DEORBIT_DAYS };
  }
  if (idle) {
    return {
      mode: 'dispatch',
      label: canUseOffWorldShip ? 'Colonize (Ship)' : 'Colonize',
      fleetName: idle.name,
    };
  }
  return {
    mode: 'build_ship',
    label: canUseOffWorldShip ? 'Colonize (Build Ship)' : 'Colonize (Build)',
  };
}

function estimateTransitDays(
  state: GameState,
  fleet: FleetUnit,
  targetBody: WorldBody,
  simTimeMonths: number
): number {
  const faction = state.factions.find((f) => f.id === fleet.factionId);
  const speedAU = computeDynamicShipSpeed(fleet, faction, state.bodies, { targetBody }).effectiveSpeedAU;
  const origin = getFleetPositionAU(fleet, state.bodies);
  const arc = solveInterceptTrajectory(
    origin,
    simTimeMonths,
    speedAU,
    (t) => {
      const dt = t - simTimeMonths;
      const angle = targetBody.orbitAngleRad + targetBody.orbitSpeedRadPerMonth * dt;
      return {
        xAU: Math.cos(angle) * targetBody.orbitAU,
        yAU: 0,
        zAU: Math.sin(angle) * targetBody.orbitAU,
      };
    },
    { starMassSolar: 1 }
  );
  if (!arc) return 30;
  return Math.max(DEORBIT_DAYS, Math.ceil(arc.durationMonths * DAYS_PER_MONTH));
}

export function dispatchColonizeTile(
  state: GameState,
  factionId: string,
  bodyId: string,
  cellId: string,
  opts?: { preferredFleetId?: string; simTimeMonths?: number }
): { state: GameState; mode: ColonizeDispatchMode; etaDays?: number } {
  const simT = opts?.simTimeMonths ?? state.month;
  const simDay = Math.floor(simT * DAYS_PER_MONTH);
  const body = state.bodies.find((b) => b.id === bodyId);
  const cell = body?.voronoiCells.find((c) => c.id === cellId);
  const faction = state.factions.find((f) => f.id === factionId);
  if (!body || !cell || !faction) return { state, mode: 'blocked' };

  const isFriendlyMigration = cell.ownerFactionId === factionId;
  const reach = evaluateTileClaimReachability(
    body,
    cell,
    factionId,
    faction.unlockedTechs,
    state.homeworldTempK
  );
  const airlessLocked =
    !cell.isOcean &&
    !isFriendlyMigration &&
    isAirlessBody(body) &&
    !evaluateAirlessTileThermal(cell, body, state.homeworldTempK, faction.unlockedTechs).unlocked;
  const isHardBlocked =
    (cell.ownerFactionId !== null && !isFriendlyMigration) ||
    (cell.isOcean && !hasExtremeHabitats(faction.unlockedTechs)) ||
    airlessLocked;
  const canUseOffWorldShip =
    !reach.allowed &&
    !isHardBlocked &&
    !isFriendlyMigration &&
    isOffWorldNonAdjacentColonizable(body, cell, faction.unlockedTechs, state.homeworldTempK);
  if ((!isFriendlyMigration && !reach.allowed && !canUseOffWorldShip) || (!isFriendlyMigration && cell.pendingClaim)) {
    return { state, mode: 'blocked' };
  }

  const claimCost = isFriendlyMigration ? {} : computeTileClaimCost(body, cell, faction);
  if (!isFriendlyMigration && !canAfford(faction.resources, claimCost)) {
    return { state, mode: 'blocked' };
  }

  // Same-planet local expansion: no Colony Ship required or built for adjacent/sea-reachable
  // tiles unless player explicitly targeted a specific Colony Ship (e.g. Landing Zone popup / reroute).
  if (!isFriendlyMigration && reach.allowed && hasLocalColonyOnBody(body, factionId) && !opts?.preferredFleetId) {
    const queued = queueOrderWithUpfrontCost(state, factionId, {
      kind: 'claim_tile',
      bodyId,
      cellId,
    });
    if (queued === state) return { state, mode: 'blocked' };
    return { state: queued, mode: 'local_expand' };
  }

  const idleShip = findBestIdleColonyShip(state, factionId, bodyId, opts?.preferredFleetId);
  if (isFriendlyMigration && !idleShip) {
    return { state, mode: 'blocked' };
  }
  const targetDir = (cell.localDir ?? cell.dir).slice(0, 3) as [number, number, number];

  // Case A/B: Idle Colony Ship available -> de-orbit immediately OR dispatch on 3D Keplerian transit
  if (idleShip) {
    const isHere = idleShip.bodyId === bodyId;
    const etaDays = isHere ? DEORBIT_DAYS : estimateTransitDays(state, idleShip, body, simT);
    const arrivalDay = simDay + etaDays;

    const nextFactions = isFriendlyMigration
      ? state.factions
      : state.factions.map((f) => {
          if (f.id !== factionId) return f;
          const res = { ...f.resources };
          spendResources(res, claimCost);
          return { ...f, resources: res };
        });

    const nextFleets = state.fleets.map((fl) =>
      fl.id !== idleShip.id
        ? fl
        : {
            ...fl,
            targetBodyId: isHere ? null : bodyId,
            targetSpacePos: null,
            waypoints: [],
            transitStartMonth: isHere ? undefined : simT,
            colonizeMission: {
              targetBodyId: bodyId,
              targetCellId: cellId,
              targetLocalDir: targetDir,
              arrivalDay,
              deorbitDaysRemaining: isHere ? DEORBIT_DAYS : undefined,
              holdingOrbit: false,
              missionKind: isFriendlyMigration ? 'forced_migration' as const : 'found_colony' as const,
            },
          }
    );

    const nextBodies = isFriendlyMigration
      ? state.bodies
      : state.bodies.map((b) =>
          b.id !== bodyId
            ? b
            : {
                ...b,
                voronoiCells: b.voronoiCells.map((c) =>
                  c.id !== cellId
                    ? c
                    : {
                        ...c,
                        pendingClaim: {
                          factionId,
                          fleetId: idleShip.id,
                          arrivalDay,
                          etaDays,
                          isDeorbiting: isHere,
                        },
                      }
                ),
              }
        );

    return {
      state: { ...state, factions: nextFactions, fleets: nextFleets, bodies: nextBodies },
      mode: isHere ? 'deorbit' : 'dispatch',
      etaDays,
    };
  }

  // Case C: No idle Colony Ship -> queue one at nearest capable body with autoColonizeTarget
  const buildClass: ShipClassId =
    (body.orbitalTier === 'gas_giants' || body.orbitalTier === 'kuiper') &&
    state.bodies.some((b) => canBuildShipAtBody('colony_ark', b, factionId).allowed)
      ? 'colony_ark'
      : 'lander';
  const builderBody = state.bodies.find((b) => canBuildShipAtBody(buildClass, b, factionId).allowed);
  if (!builderBody) return { state, mode: 'blocked' };

  const queuedState = queueOrderWithUpfrontCost(state, factionId, {
    kind: 'build_ship',
    bodyId: builderBody.id,
    shipClass: buildClass,
  });
  if (queuedState === state || queuedState.shipQueue.length === state.shipQueue.length) {
    return { state, mode: 'blocked' };
  }

  const newSq = queuedState.shipQueue[queuedState.shipQueue.length - 1];
  const buildDays = newSq.daysRemaining ?? Math.round(SHIP_CLASSES[buildClass].buildMonths * DAYS_PER_MONTH);
  const totalEtaDays = buildDays + 30;
  const arrivalDay = simDay + totalEtaDays;

  const nextQueue = queuedState.shipQueue.map((sq) =>
    sq.id === newSq.id ? { ...sq, autoColonizeTarget: { bodyId, cellId } } : sq
  );
  const nextBodies = queuedState.bodies.map((b) =>
    b.id !== bodyId
      ? b
      : {
          ...b,
          voronoiCells: b.voronoiCells.map((c) =>
            c.id !== cellId
              ? c
              : {
                  ...c,
                  pendingClaim: {
                    factionId,
                    fleetId: '',
                    arrivalDay,
                    etaDays: totalEtaDays,
                    buildingShipQueueId: newSq.id,
                  },
                }
          ),
        }
  );

  return {
    state: { ...queuedState, shipQueue: nextQueue, bodies: nextBodies },
    mode: 'build_ship',
    etaDays: totalEtaDays,
  };
}

export function advanceDailyColonization(
  state: GameState,
  simTimeMonths: number,
  elapsedDays: number
): { state: GameState; changedCount: number } {
  if (elapsedDays <= 0) return { state, changedCount: 0 };
  const simDay = Math.floor(simTimeMonths * DAYS_PER_MONTH + 1e-6);
  let next = state;
  let changedCount = 0;

  // 1. Update live ETAs & check pendingClaims tied to building ships
  const updatedBodies = next.bodies.map((b) => ({
    ...b,
    voronoiCells: b.voronoiCells.map((c) => {
      if (!c.pendingClaim) return c;
      const pc = c.pendingClaim;
      if (pc.buildingShipQueueId) {
        const sq = next.shipQueue.find((q) => q.id === pc.buildingShipQueueId);
        if (!sq) {
          // Ship commissioned — find newly spawned idle Colony Ship or clear orphan
          return c;
        }
        return {
          ...c,
          pendingClaim: {
            ...pc,
            etaDays: Math.max(1, (sq.daysRemaining ?? 1) + 25),
          },
        };
      }
      return {
        ...c,
        pendingClaim: {
          ...pc,
          etaDays: Math.max(0, pc.arrivalDay - simDay),
        },
      };
    }),
  }));
  next = { ...next, bodies: updatedBodies };

  // 2. Process active Colony Ship arrivals, de-orbit timers, and race conditions
  const deployedFleetIds = new Set<string>();
  const newEvents: TickEvent[] = [];
  const fleetUpdates = new Map<string, FleetUnit>();

  for (const fl of next.fleets) {
    const m = fl.colonizeMission;
    if (!m || m.holdingOrbit) continue;

    const arrivedAtBody = !isFleetInTransit(fl) && fl.bodyId === m.targetBodyId;
    if (!arrivedAtBody) continue;

    if (m.deorbitDaysRemaining !== undefined && m.deorbitDaysRemaining > 0) {
      const rem = Math.max(0, m.deorbitDaysRemaining - elapsedDays);
      if (rem > 0) {
        fleetUpdates.set(fl.id, {
          ...fl,
          colonizeMission: { ...m, deorbitDaysRemaining: rem },
        });
        continue;
      }
    } else if (simDay < m.arrivalDay) {
      continue;
    }

    const body = next.bodies.find((b) => b.id === m.targetBodyId);
    const cell = body?.voronoiCells.find((c) => c.id === m.targetCellId);
    if (!body || !cell) {
      fleetUpdates.set(fl.id, { ...fl, colonizeMission: null });
      continue;
    }

    const design = fl.designId ? next.shipDesigns.find((d) => d.id === fl.designId) : undefined;
    const stockCap = computeShipPassengerCapacity(fl.shipClass, design?.modules);
    const paxCap = Math.max(1_000, fl.passengerCapacity ?? design?.passengerCapacity ?? stockCap.passengerCapacity);

    // Case 1: Friendly already-colonized tile -> Forced Migration (ship SURVIVES for reuse!)
    if (cell.ownerFactionId === fl.factionId) {
      const prevPop = Math.max(0, cell.population ?? 0);
      const isOutpostOnly = (cell.surfacePins ?? []).length > 0 && !(cell.surfacePins ?? []).some((p) => p.kind === 'dome_core' && !p.isDraft && (p.constructionDaysRemaining ?? 0) <= 0);
      let nextPop = prevPop + paxCap;
      if (!isOutpostOnly && !body.isHomeworld) {
        const cap = Math.round(Math.max(prevPop, 3_500_000 * (cell.buildableLand ?? 0.5)));
        nextPop = Math.min(cap, nextPop);
      }
      const added = Math.max(0, nextPop - prevPop);
      next = {
        ...next,
        bodies: next.bodies.map((b) =>
          b.id !== body.id
            ? b
            : {
                ...b,
                voronoiCells: b.voronoiCells.map((c) =>
                  c.id !== cell.id
                    ? c
                    : {
                        ...c,
                        population: nextPop,
                        pendingClaim: null,
                        surfacePins: c.surfacePins?.map((p) =>
                          isOutpostOnly && p.kind === 'downtown_seed' && !p.isDraft
                            ? { ...p, deltaPopCap: Math.max(p.deltaPopCap ?? 0, nextPop) }
                            : p
                        ),
                        surfaceGraphVersion: (c.surfaceGraphVersion ?? 0) + 1,
                      }
                ),
              }
        ),
      };
      fleetUpdates.set(fl.id, { ...fl, colonizeMission: null });
      changedCount++;
      newEvents.push({
        id: `ev-mig-${simDay}-${fl.id}`,
        kind: 'tile_claim',
        month: next.month,
        title: `Migration Complete: ${cell.name}`,
        detail: `${fl.name} transferred +${added.toLocaleString()} colonists to ${cell.name} on ${body.name} and returned to orbit.`,
        bodyId: body.id,
      });
      continue;
    }

    // Case 2: Unclaimed tile -> Found Colony with minimal starter kit (no bloat!):
    //   1. Initial Outpost (T1 downtown_seed, scaled to arriving passengerCapacity)
    //   2. Small Power Plant (solar_brush inner system, fission_plant outer system)
    //   3. Oxygen Generator (oxygen_plant) ONLY if the local atmosphere is unbreathable
    if (cell.ownerFactionId === null) {
      const needsO2 = doesTileRequireOxygenGrid(cell, body);
      const R = compressSurfaceRadiusM(Math.max(0.2, body.radiusEarth || 1.0) * 6_371_000);
      const anchorDir = normalizeDir3(m.targetLocalDir);
      const { latDeg, lonDeg } = dirToLatLonDeg(anchorDir);
      const outpostProfile = computeCivicCoreVisualProfile(
        { id: 'init', kind: 'downtown_seed', civicTier: 1 },
        cell,
        body,
        paxCap
      );
      const outpostPin: SurfacePin = {
        id: `pin-${next.nextEntitySeq}`,
        cellId: cell.id,
        factionId: fl.factionId,
        kind: 'downtown_seed',
        civicTier: 1,
        label: 'Initial Outpost',
        localDir: anchorDir,
        lat: Math.round(latDeg * 100) / 100,
        lon: Math.round(lonDeg * 100) / 100,
        radiusRad: outpostProfile.visualRadiusM / R,
        isManual: false,
        locked: false,
        deltaMW: -4,
        deltaPopCap: paxCap,
        deltaUpkeep: 1.2,
        densityCap: 'low',
      };
      next = {
        ...next,
        nextEntitySeq: next.nextEntitySeq + 1,
        bodies: next.bodies.map((b) =>
          b.id !== body.id
            ? b
            : {
                ...b,
                voronoiCells: b.voronoiCells.map((c) =>
                  c.id !== cell.id
                    ? c
                    : {
                        ...c,
                        ownerFactionId: fl.factionId,
                        pendingClaim: null,
                        population: paxCap,
                        bootstrapMonthsRemaining: 6,
                        localStockpile: {
                          ...createZeroStockpile(),
                          ...STARTER_OUTPOST_LOCAL_STOCKPILE,
                        },
                        surfacePins: [...(c.surfacePins ?? []), outpostPin],
                        surfaceGraphVersion: (c.surfaceGraphVersion ?? 0) + 1,
                      }
                ),
                logisticsGraphVersion: (b.logisticsGraphVersion ?? 0) + 1,
              }
        ),
      };
      invalidatePlanetLogisticsCache(body.id);
      recomputeEmpireResourcesFromLocalStockpiles(next);

      const powerKind = body.orbitAU > 3.5 ? 'fission_plant' : 'solar_brush';
      next = autoPlaceSurfacePin(next, fl.factionId, body.id, cell.id, powerKind);
      if (needsO2) {
        next = autoPlaceSurfacePin(next, fl.factionId, body.id, cell.id, 'oxygen_plant');
      }

      deployedFleetIds.add(fl.id);
      changedCount++;
      newEvents.push({
        id: `ev-col-${simDay}-${fl.id}`,
        kind: 'tile_claim',
        month: next.month,
        title: `Outpost Deployed: ${cell.name}`,
        detail: `${fl.name} landed ${paxCap.toLocaleString()} colonists on ${body.name} with Initial Outpost, ${powerKind === 'fission_plant' ? 'Fission Plant' : 'Solar Array'}${needsO2 ? ', and O₂ Generator' : ''}.`,
        bodyId: body.id,
      });
    } else {
      // Race condition: tile already claimed -> enter Holding Orbit!
      fleetUpdates.set(fl.id, {
        ...fl,
        colonizeMission: {
          ...m,
          deorbitDaysRemaining: undefined,
          holdingOrbit: true,
          blockedCellName: cell.name,
        },
      });
      next = {
        ...next,
        bodies: next.bodies.map((b) =>
          b.id !== body.id
            ? b
            : {
                ...b,
                voronoiCells: b.voronoiCells.map((c) =>
                  c.id !== cell.id || c.pendingClaim?.fleetId !== fl.id
                    ? c
                    : { ...c, pendingClaim: null }
                ),
              }
        ),
      };
      changedCount++;
      newEvents.push({
        id: `ev-hold-${simDay}-${fl.id}`,
        kind: 'tile_claim',
        month: next.month,
        title: `Holding Orbit: ${fl.name}`,
        detail: `${cell.name} on ${body.name} was claimed first. Reroute to an adjacent tile.`,
        bodyId: body.id,
      });
    }
  }

  if (deployedFleetIds.size > 0 || fleetUpdates.size > 0) {
    next = {
      ...next,
      fleets: next.fleets
        .filter((f) => !deployedFleetIds.has(f.id))
        .map((f) => fleetUpdates.get(f.id) ?? f),
      eventLog: [...newEvents, ...next.eventLog].slice(0, 60),
    };
  }

  return { state: next, changedCount };
}

export function rerouteHoldingColonyShip(
  state: GameState,
  fleetId: string,
  nextCellId: string,
  simTimeMonths?: number
): GameState {
  const fl = state.fleets.find((f) => f.id === fleetId);
  if (!fl || !fl.bodyId || !fl.colonizeMission?.holdingOrbit) return state;
  const body = state.bodies.find((b) => b.id === fl.bodyId);
  const cell = body?.voronoiCells.find((c) => c.id === nextCellId);
  const faction = state.factions.find((f) => f.id === fl.factionId);
  const canOcean = Boolean(faction?.unlockedTechs.includes('extreme_habitats'));
  if (!body || !cell || cell.ownerFactionId !== null || (cell.isOcean && !canOcean)) return state;

  const cleared: GameState = {
    ...state,
    fleets: state.fleets.map((f) =>
      f.id === fleetId ? { ...f, colonizeMission: null } : f
    ),
  };
  return dispatchColonizeTile(cleared, fl.factionId, body.id, cell.id, {
    preferredFleetId: fleetId,
    simTimeMonths,
  }).state;
}

export function cancelPendingColonization(
  state: GameState,
  bodyId: string,
  cellId: string
): GameState {
  const body = state.bodies.find((b) => b.id === bodyId);
  const cell = body?.voronoiCells.find((c) => c.id === cellId);
  if (!body || !cell?.pendingClaim) return state;
  const fleetId = cell.pendingClaim.fleetId;
  return {
    ...state,
    bodies: state.bodies.map((b) =>
      b.id !== bodyId
        ? b
        : {
            ...b,
            voronoiCells: b.voronoiCells.map((c) =>
              c.id !== cellId ? c : { ...c, pendingClaim: null }
            ),
          }
    ),
    fleets: fleetId
      ? state.fleets.map((f) =>
          f.id === fleetId ? { ...f, colonizeMission: null } : f
        )
      : state.fleets,
  };
}
