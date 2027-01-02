/**
 * Zook Astro: Early Space Age — Automated Trade Routes & Freighter Assignment Engine
 *
 * Pure headless TypeScript (zero React, zero DOM, zero Three.js).
 * - Players define simple Trade Routes (Origin -> Destination -> Resources -> Reserve/Target).
 * - Idle freighters/shuttles/landers are auto-assigned (zero micromanagement).
 * - Optional `autoBuildTradeFreighters` toggle queues new hulls at the nearest valid yard/pad.
 * - Ships physically withdraw cargo and refuel from their own Ship Designer Fuel Manifest
 *   on departure, carry cargo across 3D Keplerian / thrust-derived transits, and deposit
 *   only when landing at the destination.
 * - Flags routes whose round-trip fuel burn exceeds cargo capacity with:
 *     `Net Negative Route (fuel > cargo)`
 */

import { AU_METERS, computeBestModeTransitProfile, DAYS_PER_MONTH, deriveShipKinematics } from '../../sim/propulsion';
import { getResourceCargoMassT, RESOURCE_KEYS, SHIP_CLASSES } from './catalog';
import { hasActiveSpaceElevator } from './spaceElevator';
import {
  getBodyCoordsAU,
  getFleetPropulsionSpec,
  isFleetInTransit,
} from './fleetTransit';
import { canBuildShipAtBody, canFleetMoveToBody } from './habitabilityRules';
import {
  depositResourcesToDepot,
  getDepotStockpileMap,
  getOrBuildPlanetLogisticsNetwork,
  hasOrbitalStation,
  recomputeEmpireResourcesFromLocalStockpiles,
  SPACEPORT_TIER_SPECS,
  syncVirtualOrbitalShuttleTransfers,
  withdrawResourcesFromDepot,
} from './localLogistics';
import { queueOrderWithUpfrontCost } from './orderEscrow';
import {
  evaluateFleetRefuelStatus,
  evaluateSurfaceTwrCapability,
  getDesignSurfaceSafeAccelG,
} from './propulsionFuel';
import type {
  FleetUnit,
  GameResourceKey,
  GameState,
  ResourceMap,
  ShipClassId,
  ShipDesign,
  TradeDepotRef,
  TradeRoute,
  TradeRouteEvaluation,
} from './types';

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

const HULL_BASE_CARGO_UNITS: Record<ShipClassId, number> = {
  probe: 0,
  lander: 20,
  shuttle: 35,
  freighter: 140,
  colony_ark: 110,
  corvette: 8,
  frigate: 15,
  ftl_vessel: 45,
};

const CARGO_MODULE_BONUS_UNITS: Record<string, number> = {
  payload_pod: 15,
  cargo_bay: 65,
  colonist_berths: 10,
  crew_hab: 12,
  arcology_cryopod: 20,
};

const HAULER_PRIORITY: Record<ShipClassId, number> = {
  freighter: 4,
  shuttle: 3,
  lander: 2,
  colony_ark: 1,
  probe: 0,
  corvette: 0,
  frigate: 0,
  ftl_vessel: 0,
};

export function computeShipCargoCapacityUnits(
  fleetOrClass: Pick<FleetUnit, 'shipClass'> | ShipClassId,
  design?: Pick<ShipDesign, 'modules' | 'hullId'> | null
): number {
  const hullId = typeof fleetOrClass === 'string' ? fleetOrClass : fleetOrClass.shipClass;
  const base = HULL_BASE_CARGO_UNITS[hullId] ?? 0;
  if (base <= 0) return 0;
  const cargoMod = design?.modules?.cargo;
  const bonus = cargoMod ? (CARGO_MODULE_BONUS_UNITS[cargoMod] ?? 15) : 0;
  return base + bonus;
}

function resolveDepotInfo(
  state: GameState,
  factionId: string,
  ref: TradeDepotRef
): {
  valid: boolean;
  spaceportTier: 0 | 1 | 2 | 3 | 4;
  cargoThroughputPerMo: number;
  launchOverheadMult: number;
  gravityG: number;
  isOrbital: boolean;
  bodyName: string;
  blockedReason?: string;
} {
  const body = state.bodies.find((b) => b.id === ref.bodyId);
  if (!body) {
    return {
      valid: false,
      spaceportTier: 0,
      cargoThroughputPerMo: 0,
      launchOverheadMult: Infinity,
      gravityG: 1,
      isOrbital: ref.kind === 'orbital',
      bodyName: ref.bodyId,
      blockedReason: 'Target body not found',
    };
  }
  if (ref.kind === 'orbital' || !ref.cellId) {
    return {
      valid: true,
      spaceportTier: 2,
      cargoThroughputPerMo: SPACEPORT_TIER_SPECS[2].cargoThroughputPerMo,
      launchOverheadMult: 0.25, // Minimal gravity-well escape from orbit
      gravityG: 0,
      isOrbital: true,
      bodyName: body.name,
    };
  }
  const net = getOrBuildPlanetLogisticsNetwork(body, factionId, state);
  const comp = net.cellToComp.get(ref.cellId);
  const bodyElev = hasActiveSpaceElevator(body, factionId);
  if ((!comp || comp.spaceportTier <= 0) && !bodyElev) {
    return {
      valid: false,
      spaceportTier: 0,
      cargoThroughputPerMo: 0,
      launchOverheadMult: Infinity,
      gravityG: body.gravityG ?? 1,
      isOrbital: false,
      bodyName: body.name,
      blockedReason: 'Requires Landing Pad or Spaceport',
    };
  }
  const tier = bodyElev ? 4 : comp!.spaceportTier;
  const spec = SPACEPORT_TIER_SPECS[tier];
  return {
    valid: true,
    spaceportTier: tier,
    cargoThroughputPerMo: Math.max(comp?.cargoThroughputPerMo ?? 0, spec.cargoThroughputPerMo),
    launchOverheadMult: bodyElev ? spec.launchOverheadMult : comp!.launchOverheadMult,
    gravityG: body.gravityG ?? 1,
    isOrbital: false,
    bodyName: body.name,
  };
}

function defaultFuelBurnForHull(hullId: ShipClassId): Partial<ResourceMap> {
  if (hullId === 'freighter' || hullId === 'colony_ark') {
    return { gas: 1.0, actinides: 0.3, energy: 0.9 };
  }
  // Early chemical Hydrox shuttle / lander baseline
  return { gas: 2.0, oxygen: 2.0, energy: 0.6 };
}

function computeLegFuelCost(
  baseBurnPerMo: Partial<ResourceMap>,
  transitDays: number,
  launchGravityG: number,
  launchOverheadMult: number,
  isChemical: boolean,
  isIntraplanetary: boolean
): Partial<ResourceMap> {
  const months = Math.max(0.15, transitDays / DAYS_PER_MONTH);
  // Steep gravity-well ascent burn when lifting bulk cargo off terrestrial planets
  // (Tsiolkovsky chemical penalty: lifting Ice out of 1.0g Earth costs more propellant than payload!)
  const overhead = Number.isFinite(launchOverheadMult) ? launchOverheadMult : 1.0;
  const hasElevator = overhead <= 0.25 && launchGravityG > 0.01;
  const wellMult =
    launchGravityG <= 0.01
      ? 0.25
      : (1 + Math.pow(launchGravityG, 1.45) * (isChemical ? 7.5 : 1.6)) *
        (hasElevator ? overhead : Math.max(0.5, overhead));
  const hopScale = isIntraplanetary ? 0.55 : 1.0;
  const out: Partial<ResourceMap> = {};
  for (const [kRaw, v] of Object.entries(baseBurnPerMo)) {
    const k = kRaw as GameResourceKey;
    if (typeof v === 'number' && v > 0) {
      let amt = v * months * wellMult * hopScale;
      if (isChemical && k !== 'energy' && launchGravityG >= 0.4 && !isIntraplanetary) {
        // Explicit ascent propellant floor reflecting high chemical mass ratio (~10:1) to escape a terrestrial gravity well
        amt += 22.0 * Math.pow(launchGravityG, 1.4) * (hasElevator ? overhead : Math.max(0.75, overhead));
      }
      out[k] = round2(amt);
    }
  }
  return out;
}

function sumFuelMassUnits(manifest: Partial<ResourceMap>): number {
  let total = 0;
  for (const [k, v] of Object.entries(manifest)) {
    if (typeof v !== 'number' || v <= 0) continue;
    // Energy is electrical draw; physical propellant/consumables count toward mass-ratio warning
    if (k === 'energy') continue;
    total += v;
  }
  return round2(total);
}

/**
 * Evaluates a trade route's spaceport eligibility, real 3D AU transit time,
 * cargo capacity, manifest fuel burn, and `Net Negative Route (fuel > cargo)` warning.
 */
export function evaluateTradeRoute(
  route: Pick<
    TradeRoute,
    'factionId' | 'origin' | 'destination' | 'preferredDesignId' | 'assignedFleetIds'
  > & { resources?: readonly GameResourceKey[] },
  state: GameState
): TradeRouteEvaluation {
  const oInfo = resolveDepotInfo(state, route.factionId, route.origin);
  const dInfo = resolveDepotInfo(state, route.factionId, route.destination);
  const isIntraplanetary = route.origin.bodyId === route.destination.bodyId;

  let blockedReason: string | undefined;
  if (!oInfo.valid) blockedReason = `Origin ${oInfo.blockedReason ?? 'requires Landing Pad or Spaceport'}`;
  else if (!dInfo.valid) blockedReason = `Destination ${dInfo.blockedReason ?? 'requires Landing Pad or Spaceport'}`;

  const assignedFleet = route.assignedFleetIds
    .map((id) => state.fleets.find((f) => f.id === id))
    .find((f): f is FleetUnit => Boolean(f));
  const preferredDesign = route.preferredDesignId
    ? state.shipDesigns.find((d) => d.id === route.preferredDesignId)
    : undefined;
  const activeDesign = assignedFleet?.designId
    ? state.shipDesigns.find((d) => d.id === assignedFleet.designId)
    : preferredDesign;
  const hullId: ShipClassId =
    assignedFleet?.shipClass ??
    activeDesign?.hullId ??
    (!oInfo.isOrbital || !dInfo.isOrbital ? 'shuttle' : 'freighter');

  const spec = getFleetPropulsionSpec({ shipClass: hullId, isFtl: false }, activeDesign);
  const cargoCapacityUnits = computeShipCargoCapacityUnits(hullId, activeDesign);

  const oBody = state.bodies.find((b) => b.id === route.origin.bodyId);
  const dBody = state.bodies.find((b) => b.id === route.destination.bodyId);
  const originHasOrbitalStation = Boolean(oBody && hasOrbitalStation(oBody, route.factionId));
  const destinationHasOrbitalStation = Boolean(dBody && hasOrbitalStation(dBody, route.factionId));
  const originOrbitalOk = oInfo.isOrbital || (oInfo.valid && originHasOrbitalStation);
  const destOrbitalOk = dInfo.isOrbital || (dInfo.valid && destinationHasOrbitalStation);
  // Large zero-g freighters can service a surface route ONLY when an Orbital Station acts as shuttle hub!
  const heavyFreighterEligible = !isIntraplanetary && originOrbitalOk && destOrbitalOk;
  let usesOrbitalShuttleHub =
    (!oInfo.isOrbital && originHasOrbitalStation) || (!dInfo.isOrbital && destinationHasOrbitalStation);

  const kin = deriveShipKinematics(spec);
  const rawAccelG = activeDesign?.kinematics?.rawInitialAccelG ?? kin.rawInitialAccelG;
  const surfaceSafeAccelG = getDesignSurfaceSafeAccelG(activeDesign, rawAccelG);
  const canEnterAtmo = activeDesign?.canEnterAtmosphere ?? SHIP_CLASSES[hullId].canEnterAtmosphere;
  const hasOrbitalOnlyThruster = Boolean(activeDesign?.hasOrbitalOnlyThruster);

  let landingWarning: string | undefined;
  if (!oInfo.isOrbital) {
    const oTwr = evaluateSurfaceTwrCapability(rawAccelG, canEnterAtmo, oInfo.gravityG, {
      hasOrbitalStation: originHasOrbitalStation,
      surfaceSafeAccelG,
      hasOrbitalOnlyThruster,
    });
    if (!oTwr.canOperateOnSurface) {
      landingWarning = oTwr.landingWarning ?? undefined;
      if (originHasOrbitalStation) usesOrbitalShuttleHub = true;
    }
  }
  if (!dInfo.isOrbital) {
    const dTwr = evaluateSurfaceTwrCapability(rawAccelG, canEnterAtmo, dInfo.gravityG, {
      hasOrbitalStation: destinationHasOrbitalStation,
      surfaceSafeAccelG,
      hasOrbitalOnlyThruster,
    });
    if (!dTwr.canOperateOnSurface) {
      if (!landingWarning || !destinationHasOrbitalStation) {
        landingWarning = dTwr.landingWarning ?? landingWarning;
      }
      if (destinationHasOrbitalStation) usesOrbitalShuttleHub = true;
    }
  }

  let distanceAU = 0;
  let oneWayDays = 2;

  if (!isIntraplanetary && oBody && dBody) {
    const oPos = getBodyCoordsAU(oBody, state.bodies);
    const dPos = getBodyCoordsAU(dBody, state.bodies);
    distanceAU = round2(Math.hypot(dPos.xAU - oPos.xAU, (dPos.yAU ?? 0) - (oPos.yAU ?? 0), dPos.zAU - oPos.zAU));
    const prof = computeBestModeTransitProfile(kin, Math.max(0.002, distanceAU) * AU_METERS, false).profile;
    oneWayDays = Math.max(2, Math.round(prof.etaSeconds / 86_400));
  } else if (isIntraplanetary) {
    distanceAU = 0;
    oneWayDays = 2;
  }
  const roundTripDays = oneWayDays * 2;

  const baseBurn =
    activeDesign?.effectiveFuelBurn && Object.keys(activeDesign.effectiveFuelBurn).length > 0
      ? activeDesign.effectiveFuelBurn
      : activeDesign?.totalFuelConsumption && Object.keys(activeDesign.totalFuelConsumption).length > 0
        ? activeDesign.totalFuelConsumption
        : defaultFuelBurnForHull(hullId);
  const isChemical =
    !activeDesign?.thrusters ||
    activeDesign.thrusters.length === 0
      ? hullId === 'lander' || hullId === 'shuttle'
      : activeDesign.thrusters.some((id) => id === 'hydrox_bell' || id === 'chem_bell');

  const outFuel = computeLegFuelCost(
    baseBurn,
    oneWayDays,
    oInfo.gravityG,
    oInfo.launchOverheadMult,
    isChemical,
    isIntraplanetary
  );
  const retFuel = computeLegFuelCost(
    baseBurn,
    oneWayDays,
    dInfo.gravityG,
    dInfo.launchOverheadMult,
    isChemical,
    isIntraplanetary
  );
  const roundTripFuelManifest: Partial<ResourceMap> = {};
  for (const k of RESOURCE_KEYS) {
    const sum = round2((outFuel[k] ?? 0) + (retFuel[k] ?? 0));
    if (sum > 0) roundTripFuelManifest[k] = sum;
  }
  const roundTripFuelBurnUnits = sumFuelMassUnits(roundTripFuelManifest);
  const cargoResList = route.resources ?? [];
  const avgCargoMassT =
    cargoResList.length > 0
      ? cargoResList.reduce((s, rk) => s + getResourceCargoMassT(rk), 0) / cargoResList.length
      : 1.0;
  // Compact manufactured goods (e.g. Electronics 0.15 t/u) pack far more units per tonne of Δv capacity
  const effectiveCargoUnits =
    avgCargoMassT > 0 ? round2(cargoCapacityUnits / avgCargoMassT) : cargoCapacityUnits;
  const netNegativeFuelWarning = roundTripFuelBurnUnits >= effectiveCargoUnits && effectiveCargoUnits > 0;

  return {
    distanceAU,
    oneWayDays,
    roundTripDays,
    cargoCapacityUnits: effectiveCargoUnits,
    roundTripFuelBurnUnits,
    roundTripFuelManifest,
    originLaunchGravityG: oInfo.gravityG,
    originSpaceportTier: oInfo.spaceportTier,
    destinationSpaceportTier: dInfo.spaceportTier,
    isIntraplanetary,
    originHasOrbitalStation,
    destinationHasOrbitalStation,
    usesOrbitalShuttleHub,
    heavyFreighterEligible,
    netNegativeFuelWarning,
    warningReason: netNegativeFuelWarning
      ? 'Net Negative Route (fuel > cargo)'
      : undefined,
    landingWarning,
    blockedReason,
  };
}

export interface CreateTradeRouteDraft {
  name?: string;
  origin: TradeDepotRef;
  destination: TradeDepotRef;
  resources: GameResourceKey[];
  originReserve?: number;
  destinationTarget?: number;
  preferredDesignId?: string;
}

export function createTradeRoute(
  state: GameState,
  factionId: string,
  draft: CreateTradeRouteDraft
): GameState {
  if (draft.resources.length === 0) return state;
  if (
    draft.origin.bodyId === draft.destination.bodyId &&
    draft.origin.kind === draft.destination.kind &&
    draft.origin.cellId === draft.destination.cellId
  ) {
    return state;
  }

  const oBody = state.bodies.find((b) => b.id === draft.origin.bodyId);
  const dBody = state.bodies.find((b) => b.id === draft.destination.bodyId);
  const route: TradeRoute = {
    id: `tr-${state.nextEntitySeq}`,
    factionId,
    name: draft.name?.trim() || `${oBody?.name ?? 'Origin'} → ${dBody?.name ?? 'Dest'}`,
    origin: { ...draft.origin },
    destination: { ...draft.destination },
    resources: [...draft.resources],
    originReserve: Math.max(0, draft.originReserve ?? 10),
    destinationTarget: Math.max(10, draft.destinationTarget ?? 120),
    enabled: true,
    preferredDesignId: draft.preferredDesignId,
    assignedFleetIds: [],
    totalDelivered: 0,
  };
  route.evaluation = evaluateTradeRoute(route, state);

  const next: GameState = {
    ...state,
    nextEntitySeq: state.nextEntitySeq + 1,
    tradeRoutes: [...(state.tradeRoutes ?? []), route],
  };
  return advanceTradeRoutesTick(next, 0).state;
}

export function toggleTradeRoute(state: GameState, routeId: string): GameState {
  return {
    ...state,
    tradeRoutes: (state.tradeRoutes ?? []).map((r) =>
      r.id === routeId ? { ...r, enabled: !r.enabled } : r
    ),
  };
}

export function deleteTradeRoute(state: GameState, routeId: string): GameState {
  return {
    ...state,
    tradeRoutes: (state.tradeRoutes ?? []).filter((r) => r.id !== routeId),
    fleets: state.fleets.map((f) =>
      f.tradeAssignment?.routeId === routeId ? { ...f, tradeAssignment: null } : f
    ),
    shipQueue: state.shipQueue.map((sq) =>
      sq.autoTradeRouteId === routeId ? { ...sq, autoTradeRouteId: null } : sq
    ),
  };
}

export function setAutoBuildTradeFreighters(state: GameState, enabled: boolean): GameState {
  return { ...state, autoBuildTradeFreighters: enabled };
}

function findIdleCargoHull(state: GameState, route: TradeRoute): FleetUnit | null {
  const oBody = state.bodies.find((b) => b.id === route.origin.bodyId);
  const dBody = state.bodies.find((b) => b.id === route.destination.bodyId);
  const originNeedsAtmo =
    route.origin.kind === 'tile' && !(oBody && hasOrbitalStation(oBody, route.factionId));
  const destNeedsAtmo =
    route.destination.kind === 'tile' && !(dBody && hasOrbitalStation(dBody, route.factionId));
  const requiresAtmo = originNeedsAtmo || destNeedsAtmo;

  const candidates = state.fleets.filter((fl) => {
    if (fl.factionId !== route.factionId || fl.hull <= 0) return false;
    if (fl.colonizeMission || fl.tradeAssignment || isFleetInTransit(fl)) return false;
    if (HAULER_PRIORITY[fl.shipClass] <= 0) return false;
    if (requiresAtmo && !fl.canEnterAtmosphere) return false;
    const design = fl.designId ? state.shipDesigns.find((d) => d.id === fl.designId) : undefined;
    const spec = getFleetPropulsionSpec(fl, design);
    const rawAccelG = design?.kinematics?.rawInitialAccelG ?? deriveShipKinematics(spec).rawInitialAccelG;
    const surfaceSafeAccelG = getDesignSurfaceSafeAccelG(design, rawAccelG);
    const hasOrbitalOnlyThruster = Boolean(design?.hasOrbitalOnlyThruster);
    if (
      oBody &&
      originNeedsAtmo &&
      !canFleetMoveToBody(fl.shipClass, oBody, 'atmosphere', {
        rawAccelG,
        surfaceSafeAccelG,
        hasOrbitalOnlyThruster,
        hasOrbitalStation: false,
      }).allowed
    ) {
      return false;
    }
    if (
      dBody &&
      destNeedsAtmo &&
      !canFleetMoveToBody(fl.shipClass, dBody, 'atmosphere', {
        rawAccelG,
        surfaceSafeAccelG,
        hasOrbitalOnlyThruster,
        hasOrbitalStation: false,
      }).allowed
    ) {
      return false;
    }
    return true;
  });
  if (candidates.length === 0) return null;

  candidates.sort((a, b) => {
    const aHere = a.bodyId === route.origin.bodyId ? 1 : 0;
    const bHere = b.bodyId === route.origin.bodyId ? 1 : 0;
    if (aHere !== bHere) return bHere - aHere;
    return HAULER_PRIORITY[b.shipClass] - HAULER_PRIORITY[a.shipClass];
  });
  return candidates[0];
}

function tryAutoBuildRouteFreighter(state: GameState, route: TradeRoute): GameState {
  if (!state.autoBuildTradeFreighters) return state;
  const alreadyQueued = state.shipQueue.some((sq) => sq.autoTradeRouteId === route.id);
  if (alreadyQueued) return state;

  const ev = route.evaluation ?? evaluateTradeRoute(route, state);
  const buildOrderClasses: ShipClassId[] = ev.heavyFreighterEligible
    ? ['freighter', 'shuttle', 'lander']
    : ['shuttle', 'lander'];

  for (const sc of buildOrderClasses) {
    const yard = state.bodies.find((b) => canBuildShipAtBody(sc, b, route.factionId).allowed);
    if (!yard) continue;
    const def = SHIP_CLASSES[sc];
    const next = queueOrderWithUpfrontCost(state, route.factionId, {
      kind: 'build_ship',
      bodyId: yard.id,
      shipClass: sc,
    });
    if (next !== state && next.shipQueue.length > state.shipQueue.length) {
      const sqIdx = next.shipQueue.length - 1;
      return {
        ...next,
        shipQueue: next.shipQueue.map((sq, i) =>
          i === sqIdx ? { ...sq, autoTradeRouteId: route.id } : sq
        ),
      };
    }
    void def;
  }
  return state;
}

/**
 * Advances automated trade route evaluation, idle-freighter auto-assignment,
 * optional auto-build queuing, and physical cargo/fuel transfers on sim ticks.
 */
export function advanceTradeRoutesTick(
  state: GameState,
  elapsedDays: number
): { state: GameState; deliveredCount: number } {
  const routes = state.tradeRoutes ?? [];
  if (routes.length === 0) return { state, deliveredCount: 0 };

  let next: GameState = {
    ...state,
    tradeRoutes: routes.map((r) => ({ ...r, assignedFleetIds: [...r.assignedFleetIds] })),
    fleets: state.fleets.map((f) =>
      f.tradeAssignment
        ? { ...f, tradeAssignment: { ...f.tradeAssignment, cargo: { ...f.tradeAssignment.cargo } } }
        : { ...f }
    ),
    bodies: state.bodies.map((b) => ({
      ...b,
      orbitalStockpiles: b.orbitalStockpiles
        ? Object.fromEntries(Object.entries(b.orbitalStockpiles).map(([k, v]) => [k, { ...v }]))
        : undefined,
      voronoiCells: b.voronoiCells.map((c) =>
        c.localStockpile ? { ...c, localStockpile: { ...c.localStockpile } } : c
      ),
    })),
    factions: state.factions.map((f) => ({ ...f, resources: { ...f.resources } })),
  };

  let deliveredCount = 0;
  // Stage 1: Automatic virtual surface-to-orbit shuttle sync before freighter loading/unloading
  if (elapsedDays > 0) {
    syncVirtualOrbitalShuttleTransfers(next, elapsedDays);
  }

  for (const route of next.tradeRoutes!) {
    // Prune dead/unassigned fleet IDs
    route.assignedFleetIds = route.assignedFleetIds.filter((id) =>
      next.fleets.some((f) => f.id === id && f.hull > 0)
    );
    const ev = evaluateTradeRoute(route, next);
    route.evaluation = ev;

    if (!route.enabled || ev.blockedReason) continue;

    // 1. Auto-assign idle cargo hull (or auto-build if toggle enabled)
    if (route.assignedFleetIds.length === 0) {
      const idle = findIdleCargoHull(next, route);
      if (idle) {
        route.assignedFleetIds.push(idle.id);
        idle.tradeAssignment = {
          routeId: route.id,
          phase: idle.bodyId === route.origin.bodyId ? 'loading' : 'to_origin',
          cargo: {},
          cargoUnits: 0,
        };
        route.evaluation = evaluateTradeRoute(route, next);
      } else {
        next = tryAutoBuildRouteFreighter(next, route);
      }
    }

    // 2. Step each assigned freighter through the physical cargo & fuel state machine
    for (const fid of route.assignedFleetIds) {
      const fl = next.fleets.find((f) => f.id === fid);
      if (!fl || !fl.tradeAssignment) continue;
      const ta = fl.tradeAssignment;
      const design = fl.designId ? next.shipDesigns.find((d) => d.id === fl.designId) : undefined;
      const cap = computeShipCargoCapacityUnits(fl, design);
      const isIntra = route.origin.bodyId === route.destination.bodyId;
      const spec = getFleetPropulsionSpec(fl, design);
      const rawAccelG = design?.kinematics?.rawInitialAccelG ?? deriveShipKinematics(spec).rawInitialAccelG;
      const surfaceSafeAccelG = getDesignSurfaceSafeAccelG(design, rawAccelG);
      const oBodyRef = next.bodies.find((b) => b.id === route.origin.bodyId);
      const dBodyRef = next.bodies.find((b) => b.id === route.destination.bodyId);
      const mustDockOriginOrbit =
        !fl.canEnterAtmosphere ||
        (route.origin.kind === 'tile' &&
          Boolean(oBodyRef && surfaceSafeAccelG <= (oBodyRef.gravityG ?? 1.0) + 1e-4));
      const mustDockDestOrbit =
        !fl.canEnterAtmosphere ||
        (route.destination.kind === 'tile' &&
          Boolean(dBodyRef && surfaceSafeAccelG <= (dBodyRef.gravityG ?? 1.0) + 1e-4));
      // Large zero-g freighters and orbital-only-drive/low-TWR ships dock at the Orbital Station stockpile!
      const shipOriginRef: TradeDepotRef =
        mustDockOriginOrbit && route.origin.kind === 'tile'
          ? { bodyId: route.origin.bodyId, cellId: null, kind: 'orbital' }
          : route.origin;
      const shipDestRef: TradeDepotRef =
        mustDockDestOrbit && route.destination.kind === 'tile'
          ? { bodyId: route.destination.bodyId, cellId: null, kind: 'orbital' }
          : route.destination;

      if (ta.phase === 'to_origin') {
        if (isIntra) {
          ta.suborbitalDaysRemaining = Math.max(0, (ta.suborbitalDaysRemaining ?? 0) - elapsedDays);
          if (ta.suborbitalDaysRemaining <= 0) {
            ta.phase = 'loading';
            ta.waitingReason = undefined;
          }
        } else if (!isFleetInTransit(fl)) {
          if (fl.bodyId === route.origin.bodyId) {
            ta.phase = 'loading';
            ta.waitingReason = undefined;
          } else {
            fl.targetBodyId = route.origin.bodyId;
            fl.targetSpacePos = null;
            fl.transitStartMonth = next.month;
          }
        }
      }

      if (ta.phase === 'loading') {
        const originStock = getDepotStockpileMap(next, route.factionId, shipOriginRef);
        const destStock = getDepotStockpileMap(next, route.factionId, shipDestRef);
        if (!originStock || !destStock) continue;

        const refuelCheck = evaluateFleetRefuelStatus(fl, design, { resources: originStock });
        if (refuelCheck.missing.length > 0) {
          ta.waitingReason = `Awaiting fuel (${refuelCheck.missing.join(', ')})`;
          continue;
        }

        // Compute loadable surplus above `originReserve` up to `destinationTarget`, capacity (in tonnes!) & throughput
        const legBudgetTonnes = Math.min(
          cap,
          Math.max(10, Math.min(ev.originSpaceportTier, ev.destinationSpaceportTier) * 30)
        );
        let loadedTonnes = 0;
        let loadedTotal = 0;
        const loadReq: Partial<ResourceMap> = {};
        for (const rk of route.resources) {
          const massPerU = getResourceCargoMassT(rk);
          const remTonnes = legBudgetTonnes - loadedTonnes;
          if (remTonnes <= 0.1) break;
          const maxUnitsByMass = massPerU > 0 ? remTonnes / massPerU : remTonnes;
          const surplus = Math.max(0, (originStock[rk] ?? 0) - route.originReserve);
          const deficit = Math.max(0, route.destinationTarget - (destStock[rk] ?? 0));
          const take = round2(Math.min(maxUnitsByMass, surplus, deficit));
          if (take > 0.1) {
            loadReq[rk] = take;
            loadedTonnes += take * massPerU;
            loadedTotal += take;
          }
        }

        if (loadedTotal <= 0.1) {
          ta.waitingReason = !fl.canEnterAtmosphere && route.origin.kind === 'tile'
            ? 'Waiting for shuttle lift to orbit'
            : 'Waiting for surplus / demand';
          continue;
        }

        // Physically withdraw cargo + departure leg fuel from origin docking depot
        const legFuel: Partial<ResourceMap> = {};
        for (const [k, v] of Object.entries(ev.roundTripFuelManifest)) {
          if (typeof v === 'number' && v > 0) legFuel[k as GameResourceKey] = round2(v * 0.5);
        }
        withdrawResourcesFromDepot(next, route.factionId, shipOriginRef, legFuel);
        const takenCargo = withdrawResourcesFromDepot(next, route.factionId, shipOriginRef, loadReq);
        ta.cargo = takenCargo;
        ta.cargoUnits = round2(
          Object.values(takenCargo).reduce((s, v) => s + (typeof v === 'number' ? v : 0), 0)
        );
        ta.waitingReason = undefined;
        ta.phase = 'to_destination';

        if (isIntra) {
          ta.suborbitalDaysRemaining = Math.max(1, ev.oneWayDays);
        } else {
          fl.targetBodyId = route.destination.bodyId;
          fl.targetSpacePos = null;
          fl.transitStartMonth = next.month;
        }
        recomputeEmpireResourcesFromLocalStockpiles(next);
      }

      if (ta.phase === 'to_destination') {
        let arrived = false;
        if (isIntra) {
          ta.suborbitalDaysRemaining = Math.max(0, (ta.suborbitalDaysRemaining ?? 0) - elapsedDays);
          arrived = ta.suborbitalDaysRemaining <= 0;
        } else {
          arrived = !isFleetInTransit(fl) && fl.bodyId === route.destination.bodyId;
        }
        if (arrived) {
          depositResourcesToDepot(next, route.factionId, shipDestRef, ta.cargo);
          route.totalDelivered = round2((route.totalDelivered ?? 0) + ta.cargoUnits);
          route.lastDeliveryMonth = next.month;
          deliveredCount++;

          // Refuel return leg from destination docking depot if available
          const retFuel: Partial<ResourceMap> = {};
          for (const [k, v] of Object.entries(ev.roundTripFuelManifest)) {
            if (typeof v === 'number' && v > 0) retFuel[k as GameResourceKey] = round2(v * 0.5);
          }
          withdrawResourcesFromDepot(next, route.factionId, shipDestRef, retFuel);

          // Stage 2: Virtual shuttle drop from Orbital Station down to surface pad immediately on arrival
          if (shipDestRef.kind === 'orbital' && route.destination.kind === 'tile' && elapsedDays > 0) {
            syncVirtualOrbitalShuttleTransfers(next, elapsedDays);
          }

          ta.cargo = {};
          ta.cargoUnits = 0;
          ta.phase = 'to_origin';
          if (isIntra) {
            ta.suborbitalDaysRemaining = Math.max(1, ev.oneWayDays);
          } else {
            fl.targetBodyId = route.origin.bodyId;
            fl.targetSpacePos = null;
            fl.transitStartMonth = next.month;
          }
          recomputeEmpireResourcesFromLocalStockpiles(next);
        }
      }
    }
  }

  return { state: next, deliveredCount };
}
