/**
 * Zook Astro: Early Space Age — Unified WEGO / RTwP Deterministic Monthly Tick Engine
 *
 * Pure immutable state transition (`advanceMonth(state)`):
 * 1. Merge player queued orders + deterministic rival AI orders
 * 2. Contested Voronoi Tile Overflow (winner-take-all exact tile; runner-up slides to nearest valid empty cell)
 * 3. Aerostat & Orbital station orders + Orbital Infrastructure Split shares
 * 4. Gravity-well validated Ship & FTL Drydock construction orders
 * 5. Advance construction timers
 * 6. Fleet transit & immediate statistical orbital skirmishes (no tactical micro)
 * 7. Homeworld Depletion Curve, 3-Tier Economy, Static Shipping Tax, Research & Act progression
 * 8. Diplomacy & Victory checks (Unification: Ally / Buy / Conquer, or First FTL Vessel)
 */

import { PRNG, seedFromId } from '../../core/generation/prng';
import { clamp } from '../../core/math/mathUtils';
import { advanceBlendedOrbitalCoord, DAYS_PER_MONTH } from '../../sim/propulsion';
import { generateAiOrders } from './aiPlanner';
import { advanceMonthlyDemographics } from './colonyDemographics';
import { canBuildDeadStarHarvester } from './propulsionFuel';
import { investInEarthSphere } from './sphereOfInfluence';
import {
  canAffordAtTile,
  createZeroStockpile,
  getAvailableResourcesForBodyOrbital,
  invalidatePlanetLogisticsCache,
  recomputeEmpireResourcesFromLocalStockpiles,
  spendResourcesAtBodyOrbital,
  spendResourcesAtTile,
  syncExternalFactionResourceDeltaToHomeworld,
} from './localLogistics';
import { advanceDailySimCityConstruction } from './simCityEngine';
import { advanceTradeRoutesTick } from './tradeRoutes';
import { computeShipPassengerCapacity } from './designerCatalog';
import { autoPlaceSurfacePin, districtToSurfacePinKind } from './surfacePins';
import { computeStationDesignStats, STATION_BAY_BY_ID } from './designerCatalog';
import {
  computeStationExpansionDelta,
  computeStationSeedPopulation,
  evaluateStationHabitat,
} from './stationHabitat';
import {
  AEROSTAT_MODULES,
  computeTileClaimCost,
  DISTRICTS,
  ORBITAL_MODULES,
  RESEARCH_FIELDS,
  SHIP_CLASSES,
  TECH_BY_ID,
} from './catalog';
import {
  buildPlanetGravityBodies,
  computeLiveRemainingEta,
  computeNextTurnStepAU,
  formatSpaceCoordLabel,
  getBaseShipSpeedAU,
  getFleetPositionAU,
  getFleetPropulsionSpec,
  getPrimaryStarMassSolar,
  isFleetInTransit,
  predictBodyCoordsAU,
  roundAU,
  waypointsMatch,
} from './fleetTransit';
import {
  canAfford,
  getFactionById,
  recalculateOrbitalControlShares,
  runMonthlyEconomy,
  spendResources,
  updateHomeworldDepletion,
} from './economyTick';
import {
  canBuildShipAtBody,
  canFleetMoveToBody,
  evaluateBodyAccess,
} from './habitabilityRules';
import { applyShipUpgradeToFleet } from './shipRefit';
import { refundResources } from './orderEscrow';
import type {
  FleetWaypoint,
  GameAct,
  GameOrder,
  GameState,
  SpaceCoord,
  TickEvent,
  VictoryPath,
  VictoryProgress,
  WorldBody,
} from './types';
import { findNearestValidEmptyCell } from './voronoiGen';
import { evaluateTileClaimReachability } from './tileReachability';

function cloneState(state: GameState): GameState {
  return {
    ...state,
    homeworldDepletion: {
      ...state.homeworldDepletion,
      milestonesTriggered: [...state.homeworldDepletion.milestonesTriggered],
    },
    bodies: state.bodies.map((b) => ({
      ...b,
      orbitalStockpiles: b.orbitalStockpiles
        ? Object.fromEntries(Object.entries(b.orbitalStockpiles).map(([k, v]) => [k, { ...v }]))
        : undefined,
      voronoiCells: b.voronoiCells.map((c) => ({
        ...c,
        localDir: c.localDir ? [...c.localDir] : undefined,
        localStockpile: c.localStockpile ? { ...c.localStockpile } : undefined,
        roadLinkedNeighborIds: c.roadLinkedNeighborIds ? [...c.roadLinkedNeighborIds] : undefined,
        potentials: c.potentials ? { ...c.potentials } : undefined,
        resourceDeposits: c.resourceDeposits ? { ...c.resourceDeposits } : undefined,
        pendingClaim: c.pendingClaim ? { ...c.pendingClaim } : null,
        popDeltaLastMonth: c.popDeltaLastMonth ? { ...c.popDeltaLastMonth } : undefined,
        surfacePins: c.surfacePins
          ? c.surfacePins.map((p) => ({
              ...p,
              localDir: [...p.localDir],
              paidCost: p.paidCost ? { ...p.paidCost } : undefined,
            }))
          : undefined,
        surfaceRoads: c.surfaceRoads
          ? c.surfaceRoads.map((r) => ({
              ...r,
              points: r.points.map((pt) => [...pt] as [number, number, number]),
              paidCost: r.paidCost ? { ...r.paidCost } : undefined,
            }))
          : undefined,
        construction: c.construction ? { ...c.construction } : null,
      })),
      aerostatSlots: b.aerostatSlots.map((s) => ({
        ...s,
        bays: s.bays ? [...s.bays] : undefined,
        expansion: s.expansion ? { ...s.expansion, targetBays: [...s.expansion.targetBays] } : null,
        construction: s.construction ? { ...s.construction } : null,
      })),
      orbitalZone: {
        ...b.orbitalZone,
        slots: b.orbitalZone.slots.map((s) => ({
          ...s,
          bays: s.bays ? [...s.bays] : undefined,
          expansion: s.expansion ? { ...s.expansion, targetBays: [...s.expansion.targetBays] } : null,
          construction: s.construction ? { ...s.construction } : null,
        })),
        controlShares: { ...b.orbitalZone.controlShares },
      },
    })),
    factions: state.factions.map((f) => ({
      ...f,
      resources: { ...f.resources },
      netFlow: { ...f.netFlow },
      shippingTaxLastMonth: { ...f.shippingTaxLastMonth },
      unlockedTechs: [...f.unlockedTechs],
      activeTechs: {
        physics: f.activeTechs.physics ? { ...f.activeTechs.physics } : null,
        materials: f.activeTechs.materials ? { ...f.activeTechs.materials } : null,
        engineering: f.activeTechs.engineering ? { ...f.activeTechs.engineering } : null,
        mathematics: f.activeTechs.mathematics ? { ...f.activeTechs.mathematics } : null,
        biology: f.activeTechs.biology ? { ...f.activeTechs.biology } : null,
      },
      researchPerMonth: { ...f.researchPerMonth },
      diplomacy: Object.fromEntries(
        Object.entries(f.diplomacy).map(([k, v]) => [k, { ...v }])
      ),
      buyoutPressure: { ...f.buyoutPressure },
      ftlProject: f.ftlProject ? { ...f.ftlProject } : null,
    })),
    fleets: state.fleets.map((fl) => ({
      ...fl,
      spacePos: fl.spacePos ? { ...fl.spacePos } : null,
      targetSpacePos: fl.targetSpacePos ? { ...fl.targetSpacePos } : null,
      waypoints: (fl.waypoints ?? []).map((w) => ({ ...w })),
      colonizeMission: fl.colonizeMission
        ? { ...fl.colonizeMission, targetLocalDir: [...fl.colonizeMission.targetLocalDir] }
        : null,
      tradeAssignment: fl.tradeAssignment
        ? { ...fl.tradeAssignment, cargo: { ...fl.tradeAssignment.cargo } }
        : null,
    })),
    shipQueue: state.shipQueue.map((sq) => ({
      ...sq,
      autoColonizeTarget: sq.autoColonizeTarget ? { ...sq.autoColonizeTarget } : null,
      autoTradeRouteId: sq.autoTradeRouteId ?? null,
    })),
    tradeRoutes: state.tradeRoutes
      ? state.tradeRoutes.map((tr) => ({
          ...tr,
          origin: { ...tr.origin },
          destination: { ...tr.destination },
          resources: [...tr.resources],
          assignedFleetIds: [...tr.assignedFleetIds],
          evaluation: tr.evaluation
            ? { ...tr.evaluation, roundTripFuelManifest: { ...tr.evaluation.roundTripFuelManifest } }
            : undefined,
        }))
      : [],
    shipDesigns: (state.shipDesigns ?? []).map((d) => ({
      ...d,
      modules: { ...d.modules },
      thrusters: d.thrusters ? [...d.thrusters] : undefined,
      totalFuelConsumption: d.totalFuelConsumption ? { ...d.totalFuelConsumption } : undefined,
      effectiveFuelBurn: d.effectiveFuelBurn ? { ...d.effectiveFuelBurn } : undefined,
      fuelManifest: d.fuelManifest ? [...d.fuelManifest] : undefined,
      cost: { ...d.cost },
      upkeep: { ...d.upkeep },
    })),
    stationDesigns: (state.stationDesigns ?? []).map((d) => ({ ...d, bays: [...d.bays], cost: { ...d.cost }, upkeep: { ...d.upkeep }, outputs: { ...d.outputs } })),
    pendingOrders: [],
    eventLog: [...state.eventLog],
    lastTickEvents: [],
    victory: {
      ...state.victory,
      unificationProgress: { ...state.victory.unificationProgress },
    },
  };
}

function getBody(state: GameState, bodyId: string): WorldBody | undefined {
  return state.bodies.find((b) => b.id === bodyId);
}

function pushEvent(
  state: GameState,
  events: TickEvent[],
  kind: TickEvent['kind'],
  title: string,
  detail: string,
  bodyId?: string
): void {
  const ev: TickEvent = {
    id: `ev-${state.month}-${state.nextEntitySeq++}`,
    kind,
    month: state.month,
    title,
    detail,
    bodyId,
  };
  events.push(ev);
}

/**
 * Resolves all `claim_tile` orders simultaneously (costs Population + Money):
 * - Already-owned tiles (claimed before this turn) strictly reject rival/duplicate claims.
 * - Simultaneous same-turn claims on an unclaimed tile award the exact cell to the highest-priority
 *   claimant and slide the runner-up into the nearest valid unclaimed cell via WEGO Voronoi Overflow.
 */
function resolveTileClaimOrders(
  state: GameState,
  orders: GameOrder[],
  events: TickEvent[]
): void {
  const claimOrders = orders.filter(
    (o): o is Extract<GameOrder, { kind: 'claim_tile' }> => o.kind === 'claim_tile'
  );
  if (claimOrders.length === 0) return;

  const grouped = new Map<string, Extract<GameOrder, { kind: 'claim_tile' }>[]>();
  for (const order of claimOrders) {
    const key = `${order.bodyId}::${order.cellId}`;
    const bucket = grouped.get(key) ?? [];
    bucket.push(order);
    grouped.set(key, bucket);
  }

  const claimedThisTick = new Set<string>();

  for (const [, bucket] of grouped.entries()) {
    const body = getBody(state, bucket[0].bodyId);
    if (!body) {
      for (const order of bucket) {
        const f = getFactionById(state, order.factionId);
        if (f && order.paidCost) refundResources(f.resources, order.paidCost);
      }
      continue;
    }

    const scored = bucket.map((order) => {
      const presence = body.voronoiCells.filter((c) => c.ownerFactionId === order.factionId).length;
      const share = body.orbitalZone.controlShares[order.factionId] ?? 0;
      const hash = seedFromId(`${state.seed}:${state.month}:claim:${order.factionId}:${order.cellId}`) % 1000;
      return {
        order,
        priority: presence * 10 + share * 50 + hash * 0.001,
      };
    });
    scored.sort((a, b) => b.priority - a.priority);

    for (const { order } of scored) {
      const faction = getFactionById(state, order.factionId);
      if (!faction) continue;

      const access = evaluateBodyAccess(
        body,
        state.homeworldTempK,
        state.homeworldPressureBar,
        faction.unlockedTechs
      );
      if (!access.canGround) {
        if (order.paidCost) refundResources(faction.resources, order.paidCost);
        continue;
      }

      let targetCell = body.voronoiCells.find((c) => c.id === order.cellId);
      const canExtreme = faction.unlockedTechs.includes('extreme_habitats');
      if (!targetCell || (targetCell.isOcean && !canExtreme)) {
        if (order.paidCost) refundResources(faction.resources, order.paidCost);
        continue;
      }

      let cellKey = `${body.id}::${targetCell.id}`;
      let overflowedFromName: string | null = null;
      if (targetCell.ownerFactionId !== null) {
        if (!claimedThisTick.has(cellKey)) {
          // Tile was already claimed before this tick — strictly block claiming/stealing.
          if (order.paidCost) refundResources(faction.resources, order.paidCost);
          continue;
        }
        overflowedFromName = targetCell.name;
        targetCell =
          findNearestValidEmptyCell(
            body.voronoiCells,
            order.cellId,
            (c) => evaluateTileClaimReachability(body, c, faction.id, faction.unlockedTechs).allowed
          ) ?? undefined;
        if (!targetCell) {
          if (order.paidCost) refundResources(faction.resources, order.paidCost);
          pushEvent(
            state,
            events,
            'voronoi_overflow',
            `No Unclaimed Tile on ${body.name}`,
            `${faction.shortName} could not claim a tile — all reachable Voronoi cells are claimed.`,
            body.id
          );
          continue;
        }
        cellKey = `${body.id}::${targetCell.id}`;
      } else if (!evaluateTileClaimReachability(body, targetCell, faction.id, faction.unlockedTechs).allowed) {
        // Disallow jumping across land or inland on disconnected landmasses.
        if (order.paidCost) refundResources(faction.resources, order.paidCost);
        continue;
      }

      if (!order.paidCost) {
        const claimCost = computeTileClaimCost(body, targetCell, faction);
        if (!canAfford(faction.resources, claimCost)) continue;
        spendResources(faction.resources, claimCost);
      }
      targetCell.ownerFactionId = faction.id;
      if (!targetCell.localStockpile) targetCell.localStockpile = createZeroStockpile();
      body.logisticsGraphVersion = (body.logisticsGraphVersion ?? 0) + 1;
      invalidatePlanetLogisticsCache(body.id);
      claimedThisTick.add(`${body.id}::${targetCell.id}`);

      if (overflowedFromName) {
        pushEvent(
          state,
          events,
          'voronoi_overflow',
          `Contested Claim Overflow on ${body.name}`,
          `${faction.shortName}'s claim on ${overflowedFromName} slid into adjacent cell ${targetCell.name}.`,
          body.id
        );
      } else if (faction.isPlayer) {
        pushEvent(
          state,
          events,
          'tile_claim',
          `Territory Claimed: ${targetCell.name}`,
          `${faction.shortName} claimed ${targetCell.name} on ${body.name}.`,
          body.id
        );
      }
    }
  }
}

/**
 * Resolves all `build_district` orders strictly requiring prior ownership (claim-before-build).
 * Unclaimed or rival-owned tiles are rejected without spending resources.
 */
function resolveGroundDistrictOrders(
  state: GameState,
  orders: GameOrder[],
  _events: TickEvent[]
): void {
  const groundOrders = orders.filter(
    (o): o is Extract<GameOrder, { kind: 'build_district' }> => o.kind === 'build_district'
  );
  if (groundOrders.length === 0) return;

  for (const order of groundOrders) {
    const body = getBody(state, order.bodyId);
    const faction = getFactionById(state, order.factionId);
    if (!body || !faction) {
      if (faction && order.paidCost) refundResources(faction.resources, order.paidCost);
      continue;
    }

    const access = evaluateBodyAccess(
      body,
      state.homeworldTempK,
      state.homeworldPressureBar,
      faction.unlockedTechs
    );
    if (!access.canGround) {
      if (order.paidCost) refundResources(faction.resources, order.paidCost);
      continue;
    }

    const def = DISTRICTS[order.district];
    if (def.requiresTech && !faction.unlockedTechs.includes(def.requiresTech)) {
      if (order.paidCost) refundResources(faction.resources, order.paidCost);
      continue;
    }

    const targetCell = body.voronoiCells.find((c) => c.id === order.cellId);
    const canExtreme = faction.unlockedTechs.includes('extreme_habitats');
    const exceedsBodyCap = Boolean(
      def.maxPerBody &&
        body.voronoiCells.filter(
          (c) =>
            c.ownerFactionId === order.factionId &&
            (c.district === order.district || c.construction?.item === order.district)
        ).length >= def.maxPerBody
    );
    // Strict claim-before-build: must be owned, empty, respect Marine & Polar Habitats, coastal/ocean & per-body cap.
    if (
      !targetCell ||
      ((targetCell.isOcean || targetCell.isIce) && !canExtreme) ||
      (def.requiresCoastalOrOcean && !targetCell.isCoastal && !targetCell.isOcean) ||
      exceedsBodyCap ||
      targetCell.ownerFactionId !== order.factionId ||
      targetCell.district !== null ||
      targetCell.construction !== null
    ) {
      if (order.paidCost) refundResources(faction.resources, order.paidCost);
      continue;
    }

    if (!order.paidCost) {
      syncExternalFactionResourceDeltaToHomeworld(state, faction.id);
      if (!canAffordAtTile(state, body, targetCell, faction.id, def.cost)) continue;
      spendResourcesAtTile(state, body, targetCell, faction.id, def.cost);
    }
    targetCell.construction = {
      item: order.district,
      factionId: faction.id,
      monthsRemaining: def.buildMonths,
      totalMonths: def.buildMonths,
    };
  }
}

function resolveAerostatAndOrbitalOrders(
  state: GameState,
  orders: GameOrder[],
  events: TickEvent[]
): void {
  // Aerostats
  for (const order of orders) {
    if (order.kind !== 'build_aerostat') continue;
    const body = getBody(state, order.bodyId);
    const faction = getFactionById(state, order.factionId);
    if (!body || !faction) {
      if (faction && order.paidCost) refundResources(faction.resources, order.paidCost);
      continue;
    }
    const access = evaluateBodyAccess(
      body,
      state.homeworldTempK,
      state.homeworldPressureBar,
      faction.unlockedTechs
    );
    if (!access.canAerostat) {
      if (order.paidCost) refundResources(faction.resources, order.paidCost);
      continue;
    }
    const slot = body.aerostatSlots[order.slotIndex];
    if (!slot || slot.ownerFactionId || slot.construction) {
      if (order.paidCost) refundResources(faction.resources, order.paidCost);
      continue;
    }
    const def = AEROSTAT_MODULES[order.module];
    const customDesign =
      order.bays && order.bays.length > 0
        ? computeStationDesignStats(
            order.chassis ?? 'aerostat',
            order.bays,
            order.designName ?? def.label,
            order.designId ?? `stn-aero-${order.slotIndex}`,
            {
              spinRadiusM: order.spinRadiusM,
              spinRpm: order.spinRpm,
              homeworldGravityG: faction.homeworldGravityG ?? 1.0,
              hostBodyGravityG: body.gravityG,
            }
          )
        : null;
    const buildCost = customDesign ? customDesign.cost : def.cost;
    const buildMonths = customDesign?.buildMonths ?? def.buildMonths;
    if (!order.paidCost) {
      syncExternalFactionResourceDeltaToHomeworld(state, faction.id);
      const orbAvail = getAvailableResourcesForBodyOrbital(state, body, faction.id);
      if (!canAfford(orbAvail, buildCost)) continue;
      spendResourcesAtBodyOrbital(state, body, faction.id, buildCost);
    }
    slot.ownerFactionId = faction.id;
    slot.roleIcon = order.roleIcon;
    slot.designName = order.designName;
    slot.designId = order.designId;
    slot.chassis = customDesign ? customDesign.chassis : 'aerostat';
    slot.bays = customDesign ? [...customDesign.bays] : undefined;
    slot.spinRadiusM = customDesign?.spinRadiusM;
    slot.spinRpm = customDesign?.spinRpm;
    slot.popCap = customDesign?.habitat?.popCap;
    slot.habitability = customDesign?.habitat?.habitability;
    slot.construction = {
      item: order.module,
      factionId: faction.id,
      monthsRemaining: buildMonths,
      totalMonths: buildMonths,
    };
  }

  // Orbitals (check for multi-faction orbital partition events)
  for (const order of orders) {
    if (order.kind !== 'build_orbital') continue;
    const body = getBody(state, order.bodyId);
    const faction = getFactionById(state, order.factionId);
    if (!body || !faction) {
      if (faction && order.paidCost) refundResources(faction.resources, order.paidCost);
      continue;
    }
    const def = ORBITAL_MODULES[order.module];
    const customDesign =
      order.bays && order.bays.length > 0
        ? computeStationDesignStats(
            order.chassis ?? 'orbital',
            order.bays,
            order.designName ?? def.label,
            order.designId ?? `stn-orb-${order.slotIndex}`,
            {
              spinRadiusM: order.spinRadiusM,
              spinRpm: order.spinRpm,
              homeworldGravityG: faction.homeworldGravityG ?? 1.0,
              hostBodyGravityG: body.gravityG,
            }
          )
        : null;
    const buildCost = customDesign ? customDesign.cost : def.cost;
    const buildMonths = customDesign?.buildMonths ?? def.buildMonths;
    if (def.requiresTech && !faction.unlockedTechs.includes(def.requiresTech)) {
      if (order.paidCost) refundResources(faction.resources, order.paidCost);
      continue;
    }
    if (def.requiresDeadStar && !canBuildDeadStarHarvester(state, body).allowed) {
      if (order.paidCost) refundResources(faction.resources, order.paidCost);
      continue;
    }
    if (!order.paidCost) {
      syncExternalFactionResourceDeltaToHomeworld(state, faction.id);
      const orbAvail = getAvailableResourcesForBodyOrbital(state, body, faction.id);
      if (!canAfford(orbAvail, buildCost)) continue;
    }

    let slot = body.orbitalZone.slots[order.slotIndex];
    if (!slot || slot.ownerFactionId || slot.construction) {
      slot = body.orbitalZone.slots.find((s) => !s.ownerFactionId && !s.construction)!;
    }
    if (!slot) {
      if (order.paidCost) refundResources(faction.resources, order.paidCost);
      continue;
    }

    const existingOwners = new Set(
      body.orbitalZone.slots.map((s) => s.ownerFactionId).filter(Boolean)
    );
    if (!order.paidCost) {
      spendResourcesAtBodyOrbital(state, body, faction.id, buildCost);
    }
    slot.ownerFactionId = faction.id;
    slot.roleIcon = order.roleIcon;
    slot.designName = order.designName;
    slot.designId = order.designId;
    slot.chassis = customDesign ? customDesign.chassis : 'orbital';
    slot.bays = customDesign ? [...customDesign.bays] : undefined;
    slot.spinRadiusM = customDesign?.spinRadiusM;
    slot.spinRpm = customDesign?.spinRpm;
    slot.popCap = customDesign?.habitat?.popCap;
    slot.habitability = customDesign?.habitat?.habitability;
    slot.construction = {
      item: order.module,
      factionId: faction.id,
      monthsRemaining: buildMonths,
      totalMonths: buildMonths,
    };

    if (existingOwners.size > 0 && !existingOwners.has(faction.id)) {
      pushEvent(
        state,
        events,
        'orbital_split',
        `Shared Orbit Partitioned: ${body.name}`,
        `${faction.shortName} deployed ${def.label}, partitioning ${body.name}'s orbital output by control share.`,
        body.id
      );
    }
  }

  // Live Modular Station Expansions (incremental delta cost & timer)
  for (const order of orders) {
    if (order.kind !== 'expand_station') continue;
    const body = getBody(state, order.bodyId);
    const faction = getFactionById(state, order.factionId);
    if (!body || !faction) {
      if (faction && order.paidCost) refundResources(faction.resources, order.paidCost);
      continue;
    }
    const slot =
      order.slotKind === 'orbital'
        ? body.orbitalZone.slots[order.slotIndex]
        : body.aerostatSlots[order.slotIndex];
    if (!slot || slot.ownerFactionId !== faction.id || slot.construction || slot.expansion) {
      if (order.paidCost) refundResources(faction.resources, order.paidCost);
      continue;
    }
    const delta = computeStationExpansionDelta(
      slot,
      {
        chassis: order.targetChassis,
        bays: order.targetBays,
        spinRadiusM: order.targetSpinRadiusM,
        spinRpm: order.targetSpinRpm,
      },
      (bayId) => STATION_BAY_BY_ID[bayId]?.cost
    );
    if (!delta.hasChanges) {
      if (order.paidCost) refundResources(faction.resources, order.paidCost);
      continue;
    }
    if (!order.paidCost) {
      syncExternalFactionResourceDeltaToHomeworld(state, faction.id);
      const orbAvail = getAvailableResourcesForBodyOrbital(state, body, faction.id);
      if (!canAfford(orbAvail, delta.deltaCost)) continue;
      spendResourcesAtBodyOrbital(state, body, faction.id, delta.deltaCost);
    }
    slot.expansion = {
      targetDesignId: order.targetDesignId,
      targetDesignName: order.targetDesignName,
      targetChassis: order.targetChassis,
      targetBays: [...order.targetBays],
      targetSpinRadiusM: order.targetSpinRadiusM,
      targetSpinRpm: order.targetSpinRpm,
      monthsRemaining: delta.deltaMonths,
      totalMonths: delta.deltaMonths,
      paidCost: order.paidCost ?? delta.deltaCost,
    };
  }
}

/**
 * Applies a `move_fleet` order immediately onto `state` (used at WEGO tick resolution with
 * `departTickFrac = 0` and immediately on right-click in RTwP mode with the live month fraction).
 */
export function applyMoveFleetOrder(
  state: GameState,
  order: Extract<GameOrder, { kind: 'move_fleet' }>,
  departTickFrac = 0
): boolean {
  const fleet = state.fleets.find((f) => f.id === order.fleetId && f.factionId === order.factionId);
  if (!fleet) return false;

  const targetBody = order.targetBodyId ? getBody(state, order.targetBodyId) ?? null : null;
  const targetSpacePos: SpaceCoord | null = targetBody
    ? null
    : order.targetSpacePos
      ? { xAU: order.targetSpacePos.xAU, zAU: order.targetSpacePos.zAU }
      : null;
  if (!targetBody && !targetSpacePos) return false;

  if (targetBody) {
    const moveGate = canFleetMoveToBody(fleet.shipClass, targetBody, order.arrivalMode ?? 'orbit');
    if (!moveGate.allowed) return false;
  }

  const nextWp: FleetWaypoint = targetBody
    ? { kind: 'body', bodyId: targetBody.id }
    : {
        kind: 'space',
        xAU: targetSpacePos!.xAU,
        zAU: targetSpacePos!.zAU,
        label: formatSpaceCoordLabel(targetSpacePos!),
      };

  const starMassSolar = getPrimaryStarMassSolar(state);
  const startLeg = () => {
    const rawBody = !isFleetInTransit(fleet) && fleet.bodyId ? getBody(state, fleet.bodyId) ?? null : null;
    let originAU: SpaceCoord;
    if (departTickFrac > 0.001) {
      if (rawBody) {
        originAU = predictBodyCoordsAU(rawBody, state.bodies, departTickFrac);
      } else if (fleet.spacePos) {
        originAU = advanceBlendedOrbitalCoord(
          fleet.spacePos,
          departTickFrac,
          buildPlanetGravityBodies(state.bodies, 0),
          starMassSolar
        );
      } else {
        originAU = getFleetPositionAU(fleet, state.bodies);
      }
    } else {
      originAU = getFleetPositionAU(fleet, state.bodies);
    }
    fleet.bodyId = null;
    fleet.spacePos = { xAU: originAU.xAU, zAU: originAU.zAU };
    fleet.targetBodyId = targetBody?.id ?? null;
    fleet.targetSpacePos = targetSpacePos;
    fleet.departTickFrac = departTickFrac > 0.001 ? departTickFrac : undefined;
    fleet.transitStartMonth = state.month + departTickFrac;
    fleet.transitTotalMonths = Math.max(0.05, computeLiveRemainingEta(fleet, state)?.etaMonths ?? 0.05);
  };

  const isInTransit = isFleetInTransit(fleet);
  if (order.appendWaypoint) {
    const lastWp: FleetWaypoint | null =
      fleet.waypoints.length > 0
        ? fleet.waypoints[fleet.waypoints.length - 1]
        : fleet.targetBodyId
          ? { kind: 'body', bodyId: fleet.targetBodyId }
          : fleet.targetSpacePos
            ? { kind: 'space', xAU: fleet.targetSpacePos.xAU, zAU: fleet.targetSpacePos.zAU }
            : fleet.bodyId
              ? { kind: 'body', bodyId: fleet.bodyId }
              : fleet.spacePos
                ? { kind: 'space', xAU: fleet.spacePos.xAU, zAU: fleet.spacePos.zAU }
                : null;
    if (lastWp && waypointsMatch(lastWp, nextWp)) return false;
    if (!isInTransit) {
      startLeg();
    } else {
      fleet.waypoints.push(nextWp);
    }
    return true;
  }

  fleet.waypoints = [];
  const alreadyAtBody = !isInTransit && targetBody && fleet.bodyId === targetBody.id;
  const alreadyAtSpace =
    !isInTransit &&
    targetSpacePos &&
    fleet.bodyId === null &&
    fleet.spacePos !== null &&
    Math.hypot(fleet.spacePos.xAU - targetSpacePos.xAU, fleet.spacePos.zAU - targetSpacePos.zAU) < 0.03;
  if (alreadyAtBody || alreadyAtSpace) return false;
  startLeg();
  return true;
}

function resolveShipAndFtlOrders(
  state: GameState,
  orders: GameOrder[],
  events: TickEvent[]
): void {
  for (const order of orders) {
    if (order.kind === 'build_ship') {
      const body = getBody(state, order.bodyId);
      const faction = getFactionById(state, order.factionId);
      if (!body || !faction) {
        if (faction && order.paidCost) refundResources(faction.resources, order.paidCost);
        continue;
      }
      const customDesign = order.designId
        ? state.shipDesigns.find((d) => d.id === order.designId)
        : undefined;
      const hullId = customDesign?.hullId ?? order.shipClass;
      const def = SHIP_CLASSES[hullId];
      const cost = customDesign?.cost ?? def.cost;
      if (def.requiresTech && !faction.unlockedTechs.includes(def.requiresTech)) {
        if (order.paidCost) refundResources(faction.resources, order.paidCost);
        continue;
      }
      const gate = canBuildShipAtBody(hullId, body, faction.id);
      if (!gate.allowed) {
        if (order.paidCost) refundResources(faction.resources, order.paidCost);
        continue;
      }
      if (!order.paidCost) {
        syncExternalFactionResourceDeltaToHomeworld(state, faction.id);
        const orbAvail = getAvailableResourcesForBodyOrbital(state, body, faction.id);
        if (!canAfford(orbAvail, cost)) continue;
        spendResourcesAtBodyOrbital(state, body, faction.id, cost);
      }
      const totalDays = Math.max(1, Math.round(def.buildMonths * DAYS_PER_MONTH));
      state.shipQueue.push({
        id: `sq-${state.nextEntitySeq++}`,
        factionId: faction.id,
        bodyId: body.id,
        shipClass: hullId,
        designId: customDesign?.id,
        monthsRemaining: def.buildMonths,
        totalMonths: def.buildMonths,
        daysRemaining: totalDays,
        totalDays,
      });
    } else if (order.kind === 'upgrade_ship') {
      const faction = getFactionById(state, order.factionId);
      const fleet = state.fleets.find(
        (f) => f.id === order.fleetId && f.factionId === order.factionId
      );
      if (!fleet) {
        if (faction && order.paidCost) refundResources(faction.resources, order.paidCost);
        continue;
      }
      const res = applyShipUpgradeToFleet(fleet, state, order.targetDesignId, {
        skipCost: Boolean(order.paidCost),
      });
      if (res.upgraded) {
        const hostName = fleet.bodyId ? getBody(state, fleet.bodyId)?.name ?? 'orbit' : 'orbit';
        pushEvent(
          state,
          events,
          'construction',
          `Ship Upgraded: ${fleet.name}`,
          `Refitted to ${res.label} at ${hostName}.`,
          fleet.bodyId ?? undefined
        );
      } else if (faction && order.paidCost) {
        refundResources(faction.resources, order.paidCost);
      }
    } else if (order.kind === 'start_ftl_vessel') {
      const body = getBody(state, order.bodyId);
      const faction = getFactionById(state, order.factionId);
      if (!body || !faction || faction.ftlProject) {
        if (faction && order.paidCost) refundResources(faction.resources, order.paidCost);
        continue;
      }
      const def = SHIP_CLASSES.ftl_vessel;
      if (def.requiresTech && !faction.unlockedTechs.includes(def.requiresTech)) {
        if (order.paidCost) refundResources(faction.resources, order.paidCost);
        continue;
      }
      const gate = canBuildShipAtBody('ftl_vessel', body, faction.id);
      if (!gate.allowed) {
        if (order.paidCost) refundResources(faction.resources, order.paidCost);
        continue;
      }
      if (!order.paidCost) {
        syncExternalFactionResourceDeltaToHomeworld(state, faction.id);
        const orbAvail = getAvailableResourcesForBodyOrbital(state, body, faction.id);
        if (!canAfford(orbAvail, def.cost)) continue;
        spendResourcesAtBodyOrbital(state, body, faction.id, def.cost);
      }
      faction.ftlProject = {
        bodyId: body.id,
        monthsRemaining: def.buildMonths,
        totalMonths: def.buildMonths,
        completed: false,
      };
      pushEvent(
        state,
        events,
        'construction',
        `FTL Vessel Keel Laid at ${body.name}`,
        `${faction.name} began assembling the system's first deep-space-only FTL vessel.`,
        body.id
      );
    } else if (order.kind === 'move_fleet') {
      applyMoveFleetOrder(state, order, 0);
    } else if (order.kind === 'research_tech') {
      const faction = getFactionById(state, order.factionId);
      if (!faction) continue;
      const tech = TECH_BY_ID[order.techId];
      if (!tech || faction.unlockedTechs.includes(tech.id)) continue;
      if (!tech.prerequisites.every((p) => faction.unlockedTechs.includes(p))) continue;
      faction.activeTechs[tech.field] = { techId: tech.id, progress: 0, cost: tech.cost };
    } else if (order.kind === 'sphere_invest') {
      const res = investInEarthSphere(state, order.factionId, order.bodyId, order.cellId);
      if (res.ok) {
        Object.assign(state, res.state);
      }
    }
  }
}

function stepShipQueueByDays(
  state: GameState,
  elapsedDays: number,
  events: TickEvent[]
): number {
  let launchedCount = 0;
  const remainingQueue = [];
  for (const sq of state.shipQueue) {
    const prevDays =
      sq.daysRemaining ?? Math.max(1, Math.round(sq.monthsRemaining * DAYS_PER_MONTH));
    const nextDays = prevDays - elapsedDays;
    sq.daysRemaining = Math.max(0, nextDays);
    sq.monthsRemaining = Math.max(0, sq.daysRemaining / DAYS_PER_MONTH);
    if (nextDays <= 0.01) {
      const def = SHIP_CLASSES[sq.shipClass];
      const design = sq.designId ? state.shipDesigns.find((d) => d.id === sq.designId) : undefined;
      const faction = getFactionById(state, sq.factionId);
      const stockPax = computeShipPassengerCapacity(sq.shipClass, design?.modules);
      const newFleetId = `fl-${state.nextEntitySeq++}`;
      state.fleets.push({
        id: newFleetId,
        name: `${faction?.shortName ?? 'UNS'} ${design?.name ?? def.label} ${state.nextEntitySeq}`,
        factionId: sq.factionId,
        shipClass: sq.shipClass,
        designId: design?.id,
        bodyId: sq.bodyId,
        spacePos: null,
        targetBodyId: null,
        targetSpacePos: null,
        waypoints: [],
        speedAUPerMonth: getBaseShipSpeedAU(sq.shipClass, design),
        hull: design?.maxHull ?? def.maxHull,
        maxHull: design?.maxHull ?? def.maxHull,
        attack: design?.attack ?? def.attack,
        defense: design?.defense ?? def.defense,
        canEnterAtmosphere: design?.canEnterAtmosphere ?? def.canEnterAtmosphere,
        isFtl: design?.isFtl ?? def.isFtl,
        passengerCapacity: design?.passengerCapacity ?? stockPax.passengerCapacity,
        prefabModules: design?.prefabModules ?? stockPax.prefabModules,
      });
      if (sq.autoTradeRouteId && state.tradeRoutes) {
        const route = state.tradeRoutes.find((r) => r.id === sq.autoTradeRouteId);
        if (route && !route.assignedFleetIds.includes(newFleetId)) {
          route.assignedFleetIds.push(newFleetId);
          const nf = state.fleets[state.fleets.length - 1];
          nf.tradeAssignment = {
            routeId: route.id,
            phase: sq.bodyId === route.origin.bodyId ? 'loading' : 'to_origin',
            cargo: {},
            cargoUnits: 0,
          };
        }
      }
      launchedCount++;
      if (faction?.isPlayer) {
        const bName = getBody(state, sq.bodyId)?.name ?? sq.bodyId;
        pushEvent(
          state,
          events,
          'construction',
          `${def.label} Commissioned`,
          `Launched into ${bName} orbit.`,
          sq.bodyId
        );
      }
    } else {
      remainingQueue.push(sq);
    }
  }
  state.shipQueue = remainingQueue;
  return launchedCount;
}

/**
 * Advances active ship construction queues by exact daily ticks and launches any
 * completed ships immediately into orbit (used by `simLoop.ts` in RTwP mode).
 */
export function advanceDailyShipLaunches(
  prev: GameState,
  elapsedDays: number
): { state: GameState; launchedCount: number } {
  if (elapsedDays <= 0 || prev.shipQueue.length === 0) {
    return { state: prev, launchedCount: 0 };
  }
  const state = cloneState(prev);
  const events: TickEvent[] = [];
  const launchedCount = stepShipQueueByDays(state, elapsedDays, events);
  if (events.length > 0) {
    state.lastTickEvents = [...events, ...state.lastTickEvents].slice(0, 20);
    state.eventLog = [...events, ...state.eventLog].slice(0, 60);
  }
  return { state, launchedCount };
}

function advanceConstructions(
  state: GameState,
  events: TickEvent[],
  skipDailyShipStep = false
): void {
  for (const body of state.bodies) {
    for (const cell of body.voronoiCells) {
      if (cell.bootstrapMonthsRemaining && cell.bootstrapMonthsRemaining > 0) {
        cell.bootstrapMonthsRemaining = Math.max(0, cell.bootstrapMonthsRemaining - 1);
      }
      if (cell.spaceElevatorConstruction) {
        cell.spaceElevatorConstruction.monthsRemaining -= 1;
        if (cell.spaceElevatorConstruction.monthsRemaining <= 0) {
          const eFac = getFactionById(state, cell.spaceElevatorConstruction.factionId);
          cell.spaceElevatorFactionId = cell.spaceElevatorConstruction.factionId;
          cell.spaceElevatorConstruction = null;
          body.logisticsGraphVersion = (body.logisticsGraphVersion ?? 0) + 1;
          invalidatePlanetLogisticsCache(body.id);
          if (eFac?.isPlayer) {
            pushEvent(
              state,
              events,
              'construction',
              'Equatorial Space Elevator Online',
              `${cell.name} (${body.name}) tether anchored — launch costs slashed ~80% & throughput boosted to 800/mo.`,
              body.id
            );
          }
        }
      }
      if (!cell.construction) continue;
      cell.construction.monthsRemaining -= 1;
      if (cell.construction.monthsRemaining <= 0) {
        const done = cell.construction.item;
        const faction = getFactionById(state, cell.construction.factionId);
        cell.district = done;
        cell.construction = null;
        cell.surfaceGraphVersion = (cell.surfaceGraphVersion ?? 0) + 1;
        if (faction) {
          const pinKind = districtToSurfacePinKind(done);
          const alreadyHasPin = Boolean(
            cell.surfacePins?.some((p) => p.districtType === done || p.kind === pinKind)
          );
          if (!alreadyHasPin) {
            const placed = autoPlaceSurfacePin(state, faction.id, body.id, cell.id, pinKind);
            const pCell = placed.bodies
              .find((b) => b.id === body.id)
              ?.voronoiCells.find((c) => c.id === cell.id);
            if (pCell?.surfacePins) {
              cell.surfacePins = pCell.surfacePins;
              cell.surfaceRoads = pCell.surfaceRoads;
              cell.surfaceUtilities = pCell.surfaceUtilities;
              state.nextEntitySeq = placed.nextEntitySeq;
            }
          }
        }
        if (faction?.isPlayer) {
          pushEvent(
            state,
            events,
            'construction',
            `${DISTRICTS[done].label} Online`,
            `${cell.name} (${body.name}) completed construction.`,
            body.id
          );
        }
      }
    }

    for (const slot of body.aerostatSlots) {
      if (slot.construction) {
        slot.construction.monthsRemaining -= 1;
        if (slot.construction.monthsRemaining <= 0) {
          const done = slot.construction.item;
          const faction = getFactionById(state, slot.construction.factionId);
          slot.module = done;
          slot.construction = null;
          if ((slot.popCap ?? 0) >= 5_000 && !slot.population) {
            slot.population = computeStationSeedPopulation(slot.chassis ?? 'aerostat', slot.popCap!);
          }
          if (faction?.isPlayer) {
            pushEvent(
              state,
              events,
              'construction',
              `Aerostat ${slot.designName || AEROSTAT_MODULES[done].shortLabel} Online`,
              `Cloud-deck habitat #${slot.slotIndex + 1} deployed in ${body.name}'s ~1-bar layer.`,
              body.id
            );
          }
        }
      } else if (slot.expansion) {
        slot.expansion.monthsRemaining -= 1;
        if (slot.expansion.monthsRemaining <= 0) {
          const exp = slot.expansion;
          const faction = slot.ownerFactionId ? getFactionById(state, slot.ownerFactionId) : undefined;
          slot.chassis = exp.targetChassis;
          slot.bays = [...exp.targetBays];
          slot.designName = exp.targetDesignName;
          slot.designId = exp.targetDesignId;
          const hab = evaluateStationHabitat({
            chassis: exp.targetChassis,
            bays: exp.targetBays,
            spinRadiusM: exp.targetSpinRadiusM,
            spinRpm: exp.targetSpinRpm,
            homeworldGravityG: faction?.homeworldGravityG ?? 1.0,
            hostBodyGravityG: body.gravityG,
          });
          slot.popCap = hab.popCap;
          slot.habitability = hab.habitability;
          if (hab.isHabitatColony && !slot.population) {
            slot.population = computeStationSeedPopulation(exp.targetChassis, hab.popCap);
          }
          slot.expansion = null;
          if (faction?.isPlayer) {
            pushEvent(state, events, 'construction', `Aerostat Expanded: ${slot.designName}`, `Modular expansion complete at ${body.name}.`, body.id);
          }
        }
      } else if ((slot.popCap ?? 0) >= 5_000 && slot.population && slot.population < slot.popCap!) {
        const hab = slot.habitability ?? 0.6;
        const growth = Math.round(slot.population * 0.012 * hab * (1 - slot.population / slot.popCap!));
        slot.population = Math.min(slot.popCap!, slot.population + Math.max(25, growth));
      }
    }

    for (const slot of body.orbitalZone.slots) {
      if (slot.construction) {
        slot.construction.monthsRemaining -= 1;
        if (slot.construction.monthsRemaining <= 0) {
          const done = slot.construction.item;
          const faction = getFactionById(state, slot.construction.factionId);
          slot.module = done;
          slot.construction = null;
          if ((slot.popCap ?? 0) >= 5_000 && !slot.population) {
            slot.population = computeStationSeedPopulation(slot.chassis ?? 'orbital', slot.popCap!);
          }
          if (faction?.isPlayer) {
            pushEvent(
              state,
              events,
              'construction',
              `Orbital ${slot.designName || ORBITAL_MODULES[done].label} Online`,
              `Zero-g station slot #${slot.slotIndex + 1} operational around ${body.name}.`,
              body.id
            );
          }
        }
      } else if (slot.expansion) {
        slot.expansion.monthsRemaining -= 1;
        if (slot.expansion.monthsRemaining <= 0) {
          const exp = slot.expansion;
          const faction = slot.ownerFactionId ? getFactionById(state, slot.ownerFactionId) : undefined;
          slot.chassis = exp.targetChassis;
          slot.bays = [...exp.targetBays];
          slot.designName = exp.targetDesignName;
          slot.designId = exp.targetDesignId;
          slot.spinRadiusM = exp.targetSpinRadiusM;
          slot.spinRpm = exp.targetSpinRpm;
          if (exp.targetBays.includes('orbital_shipyard')) {
            slot.module = 'orbital_shipyard';
          }
          const hab = evaluateStationHabitat({
            chassis: exp.targetChassis,
            bays: exp.targetBays,
            spinRadiusM: exp.targetSpinRadiusM,
            spinRpm: exp.targetSpinRpm,
            homeworldGravityG: faction?.homeworldGravityG ?? 1.0,
          });
          slot.popCap = hab.popCap;
          slot.habitability = hab.habitability;
          if (hab.isHabitatColony && !slot.population) {
            slot.population = computeStationSeedPopulation(exp.targetChassis, hab.popCap);
          }
          slot.expansion = null;
          if (faction?.isPlayer) {
            pushEvent(state, events, 'construction', `Station Expanded: ${slot.designName}`, `Modular expansion complete in ${body.name} orbit.`, body.id);
          }
        }
      } else if ((slot.popCap ?? 0) >= 5_000 && slot.population && slot.population < slot.popCap!) {
        const hab = slot.habitability ?? 0.6;
        const growth = Math.round(slot.population * 0.012 * hab * (1 - slot.population / slot.popCap!));
        slot.population = Math.min(slot.popCap!, slot.population + Math.max(25, growth));
      }
    }
  }

  // Ship Queue (skipped on RTwP month boundaries when daily ticks already stepped it)
  if (!skipDailyShipStep) {
    stepShipQueueByDays(state, DAYS_PER_MONTH, events);
  }

  // FTL Projects
  for (const faction of state.factions) {
    if (!faction.ftlProject || faction.ftlProject.completed) continue;
    faction.ftlProject.monthsRemaining -= 1;
    if (faction.ftlProject.monthsRemaining <= 0) {
      faction.ftlProject.completed = true;
      const def = SHIP_CLASSES.ftl_vessel;
      state.fleets.push({
        id: `fl-ftl-${state.nextEntitySeq++}`,
        name: `${faction.shortName} Pioneer I (FTL)`,
        factionId: faction.id,
        shipClass: 'ftl_vessel',
        bodyId: faction.ftlProject.bodyId,
        spacePos: null,
        targetBodyId: null,
        targetSpacePos: null,
        waypoints: [],
        speedAUPerMonth: getBaseShipSpeedAU('ftl_vessel'),
        hull: def.maxHull,
        maxHull: def.maxHull,
        attack: def.attack,
        defense: def.defense,
        canEnterAtmosphere: false,
        isFtl: true,
      });
      pushEvent(
        state,
        events,
        'victory',
        'First FTL Vessel Launched!',
        `${faction.name} completed humanity's first deep-space-only FTL starship.`,
        faction.ftlProject.bodyId
      );
    }
  }
}

function advanceFleetsAndSkirmishes(state: GameState, events: TickEvent[]): void {
  // Advance transit along live per-turn speed vector (body targets & arbitrary open-space coords)
  for (const fleet of state.fleets) {
    if (!isFleetInTransit(fleet)) continue;
    const step = computeNextTurnStepAU(fleet, state);
    fleet.departTickFrac = undefined;
    if (!step) {
      fleet.targetBodyId = null;
      fleet.targetSpacePos = null;
      fleet.transitStartMonth = undefined;
      fleet.transitTotalMonths = undefined;
      continue;
    }

    if (step.willArrive) {
      if (fleet.targetBodyId) {
        fleet.bodyId = fleet.targetBodyId;
        fleet.spacePos = null;
      } else if (fleet.targetSpacePos) {
        fleet.bodyId = null;
        fleet.spacePos = { ...step.targetAU };
      }
      fleet.targetBodyId = null;
      fleet.targetSpacePos = null;
      fleet.transitStartMonth = undefined;
      fleet.transitTotalMonths = undefined;

      // Auto-advance chained Shift+Right-click waypoints (mixed bodies + open space)
      while (fleet.waypoints.length > 0) {
        const nextWp = fleet.waypoints.shift()!;
        const originAU = getFleetPositionAU(fleet, state.bodies);

        if (nextWp.kind === 'body') {
          if (nextWp.bodyId === fleet.bodyId) continue;
          const nextTarget = getBody(state, nextWp.bodyId);
          if (!nextTarget) continue;
          if (!canFleetMoveToBody(fleet.shipClass, nextTarget, 'orbit').allowed) continue;
          fleet.spacePos = originAU;
          fleet.targetBodyId = nextTarget.id;
          fleet.targetSpacePos = null;
          fleet.transitStartMonth = state.month + 1;
          fleet.transitTotalMonths = Math.max(0.05, computeLiveRemainingEta(fleet, state)?.etaMonths ?? 0.05);
          break;
        } else {
          const destAU: SpaceCoord = { xAU: roundAU(nextWp.xAU), zAU: roundAU(nextWp.zAU) };
          if (Math.hypot(destAU.xAU - originAU.xAU, destAU.zAU - originAU.zAU) < 0.03) continue;
          fleet.spacePos = originAU;
          fleet.targetBodyId = null;
          fleet.targetSpacePos = destAU;
          fleet.transitStartMonth = state.month + 1;
          fleet.transitTotalMonths = Math.max(0.05, computeLiveRemainingEta(fleet, state)?.etaMonths ?? 0.05);
          break;
        }
      }
    } else {
      // Mid-transit: update live open-space vector position without baking any ETA countdown
      fleet.bodyId = null;
      fleet.spacePos = { ...step.nextPosAU };
    }
  }

  // Immediate statistical orbital skirmish when hostile warships share an orbital slot
  resolveOrbitalSkirmishes(state, events);
}

function resolveOrbitalSkirmishes(state: GameState, events: TickEvent[]): void {
  const rng = new PRNG(seedFromId(`${state.seed}:skirmish:${state.month}`));
  for (const body of state.bodies) {
    const stationed = state.fleets.filter(
      (f) => f.bodyId !== null && f.bodyId === body.id && !isFleetInTransit(f) && f.hull > 0
    );
    const factionIds = Array.from(new Set(stationed.map((f) => f.factionId)));
    if (factionIds.length < 2) continue;

    for (let i = 0; i < factionIds.length; i++) {
      for (let j = i + 1; j < factionIds.length; j++) {
        const fA = getFactionById(state, factionIds[i]);
        const fB = getFactionById(state, factionIds[j]);
        if (!fA || !fB) continue;

        const relAB = fA.diplomacy[fB.id];
        const relBA = fB.diplomacy[fA.id];
        const allied = Boolean(relAB?.treatyActive || relBA?.treatyActive);
        const hostile = Boolean(relAB?.blockaded || relBA?.blockaded || (relAB?.trust ?? 50) < 35);
        if (allied || !hostile) continue;

        const shipsA = stationed.filter((s) => s.factionId === fA.id && s.hull > 0);
        const shipsB = stationed.filter((s) => s.factionId === fB.id && s.hull > 0);
        if (shipsA.length === 0 || shipsB.length === 0) continue;

        const atkA = shipsA.reduce((acc, s) => acc + s.attack, 0) * (0.85 + rng.next() * 0.3);
        const atkB = shipsB.reduce((acc, s) => acc + s.attack, 0) * (0.85 + rng.next() * 0.3);
        const defA = Math.max(8, shipsA.reduce((acc, s) => acc + s.defense, 0));
        const defB = Math.max(8, shipsB.reduce((acc, s) => acc + s.defense, 0));

        const dmgToB = Math.max(8, Math.round((atkA * 22) / defB));
        const dmgToA = Math.max(8, Math.round((atkB * 22) / defA));

        let sunkA = 0;
        let sunkB = 0;
        for (const s of shipsB) {
          s.hull = Math.max(0, s.hull - Math.ceil(dmgToB / shipsB.length));
          if (s.hull <= 0) sunkB++;
        }
        for (const s of shipsA) {
          s.hull = Math.max(0, s.hull - Math.ceil(dmgToA / shipsA.length));
          if (s.hull <= 0) sunkA++;
        }

        pushEvent(
          state,
          events,
          'skirmish',
          `Orbital Skirmish at ${body.name}`,
          `${fA.shortName} vs ${fB.shortName}: ${fA.shortName} lost ${sunkA} ship(s) (${dmgToA} dmg), ${fB.shortName} lost ${sunkB} ship(s) (${dmgToB} dmg).`,
          body.id
        );
      }
    }
  }

  state.fleets = state.fleets.filter((f) => f.hull > 0);
}

function resolveDiplomacyOrders(
  state: GameState,
  orders: GameOrder[],
  events: TickEvent[]
): void {
  for (const order of orders) {
    if (order.kind !== 'diplomacy_action') continue;
    const actor = getFactionById(state, order.factionId);
    const target = getFactionById(state, order.targetFactionId);
    if (!actor || !target) continue;

    const rel = actor.diplomacy[target.id] ?? { trust: 40, treatyActive: false, blockaded: false };
    actor.diplomacy[target.id] = rel;
    const mirror = target.diplomacy[actor.id] ?? { trust: 40, treatyActive: false, blockaded: false };
    target.diplomacy[actor.id] = mirror;

    if (order.action === 'propose_treaty') {
      const cost = { energy: 15, electronics: 10 };
      if (!canAfford(actor.resources, cost)) continue;
      spendResources(actor.resources, cost);
      rel.trust = clamp(rel.trust + 22, 0, 100);
      mirror.trust = rel.trust;
      if (rel.trust >= 70 && !rel.blockaded) {
        rel.treatyActive = true;
        mirror.treatyActive = true;
        pushEvent(
          state,
          events,
          'diplomacy',
          `Unification Treaty Signed`,
          `${actor.name} and ${target.name} ratified a shared-orbit treaty.`
        );
      } else {
        pushEvent(
          state,
          events,
          'diplomacy',
          `Diplomatic Summit Held`,
          `Trust with ${target.shortName} rose to ${rel.trust}/100 (70 required for treaty).`
        );
      }
    } else if (order.action === 'commercial_buyout') {
      const cost = { lanthanides: 16, nobleGases: 10, energy: 14 };
      if (!canAfford(actor.resources, cost)) continue;
      spendResources(actor.resources, cost);
      actor.buyoutPressure[target.id] = clamp((actor.buyoutPressure[target.id] ?? 0) + 28, 0, 100);
      pushEvent(
        state,
        events,
        'diplomacy',
        `Strategic Buyout Leverage`,
        `Off-world monopoly pressure on ${target.shortName} rose to ${Math.round(actor.buyoutPressure[target.id])}%.`
      );
    } else if (order.action === 'orbital_blockade') {
      rel.blockaded = true;
      mirror.blockaded = true;
      rel.treatyActive = false;
      mirror.treatyActive = false;
      rel.trust = clamp(rel.trust - 30, 0, 100);
      mirror.trust = rel.trust;
      pushEvent(
        state,
        events,
        'diplomacy',
        `Orbital Blockade Declared`,
        `${actor.shortName} declared orbital denial against ${target.shortName}. Hostile fleets will skirmish on sight.`
      );
    } else if (order.action === 'lift_blockade') {
      rel.blockaded = false;
      mirror.blockaded = false;
      pushEvent(
        state,
        events,
        'diplomacy',
        `Blockade Lifted`,
        `${actor.shortName} reopened orbital lanes with ${target.shortName}.`
      );
    }
  }
}

function advanceResearchAndAct(state: GameState, events: TickEvent[]): void {
  for (const faction of state.factions) {
    for (const field of RESEARCH_FIELDS) {
      const slot = faction.activeTechs[field];
      if (!slot) continue;
      const rate = faction.researchPerMonth[field] ?? 0;
      slot.progress = Math.round((slot.progress + rate) * 100) / 100;
      if (slot.progress >= slot.cost) {
        const techId = slot.techId;
        faction.unlockedTechs.push(techId);
        faction.activeTechs[field] = null;
        if (faction.isPlayer) {
          const tech = TECH_BY_ID[techId];
          pushEvent(
            state,
            events,
            'tech',
            `Breakthrough: ${tech.label}`,
            tech.summary
          );
        }
      }
    }
  }

  const year = state.startYear + state.month / 12;
  const player = state.factions.find((f) => f.isPlayer);
  const hasAct2Tech = Boolean(player?.unlockedTechs.includes('cryo_seals_radiators'));
  const hasAct3Tech = Boolean(
    player?.unlockedTechs.includes('fusion_torch_drives') ||
      player?.unlockedTechs.includes('closed_loop_arcology') ||
      player?.unlockedTechs.includes('ftl_field_theory')
  );

  let nextAct: GameAct = 1;
  if (year >= 2075 || hasAct3Tech) nextAct = 3;
  else if (year >= 2035 || hasAct2Tech) nextAct = 2;
  state.act = nextAct;
}

function evaluateVictory(state: GameState, events: TickEvent[]): void {
  const player = state.factions.find((f) => f.isPlayer);
  if (!player) return;
  const rivals = state.factions.filter((f) => !f.isPlayer);
  const denom = Math.max(1, rivals.length);

  // Ally progress: average trust / treaty completion
  const allyPct = Math.round(
    (rivals.reduce((acc, r) => {
      const rel = player.diplomacy[r.id];
      return acc + (rel?.treatyActive ? 100 : clamp(((rel?.trust ?? 0) / 70) * 85, 0, 85));
    }, 0) /
      denom)
  );

  // Buy progress: average buyout pressure
  const buyPct = Math.round(
    rivals.reduce((acc, r) => acc + clamp(player.buyoutPressure[r.id] ?? 0, 0, 100), 0) / denom
  );

  // Conquer progress: blockade + player orbital control share on homeworld
  const home = getBody(state, state.homeworldId);
  const playerHomeShare = home?.orbitalZone.controlShares[player.id] ?? 0;
  const blockadedCount = rivals.filter((r) => player.diplomacy[r.id]?.blockaded).length;
  const conquerPct = Math.round(clamp(playerHomeShare * 65 + (blockadedCount / denom) * 35, 0, 100));

  // FTL progress
  let ftlPct = 0;
  if (player.ftlProject?.completed) {
    ftlPct = 100;
  } else if (player.ftlProject) {
    ftlPct = Math.round(
      ((player.ftlProject.totalMonths - player.ftlProject.monthsRemaining) /
        player.ftlProject.totalMonths) *
        100
    );
  } else {
    const def = SHIP_CLASSES.ftl_vessel.cost;
    const keys = Object.keys(def) as (keyof typeof def)[];
    const ratio =
      keys.reduce((acc, k) => acc + clamp((player.resources[k] ?? 0) / (def[k] ?? 1), 0, 1), 0) /
      keys.length;
    ftlPct = Math.round(ratio * 85);
  }

  const progress: VictoryProgress = { allyPct, buyPct, conquerPct, ftlPct };
  state.victory.unificationProgress = progress;

  if (state.victory.achieved) return;

  let winnerId: string | null = null;
  let path: VictoryPath | null = null;

  const ftlWinner = state.factions.find((f) => f.ftlProject?.completed);
  if (ftlWinner) {
    winnerId = ftlWinner.id;
    path = 'ftl_vessel';
  } else if (rivals.length > 0 && rivals.every((r) => player.diplomacy[r.id]?.treatyActive)) {
    winnerId = player.id;
    path = 'unification_ally';
  } else if (rivals.length > 0 && rivals.every((r) => (player.buyoutPressure[r.id] ?? 0) >= 100)) {
    winnerId = player.id;
    path = 'unification_buy';
  } else if (rivals.length > 0 && blockadedCount === rivals.length && playerHomeShare >= 0.75) {
    winnerId = player.id;
    path = 'unification_conquer';
  }

  if (winnerId && path) {
    state.victory = {
      achieved: true,
      winnerFactionId: winnerId,
      path,
      month: state.month,
      unificationProgress: progress,
    };
    const winner = getFactionById(state, winnerId);
    const label =
      path === 'ftl_vessel'
        ? 'First FTL Vessel Completed'
        : path === 'unification_ally'
          ? 'Planetary Unification (Ally)'
          : path === 'unification_buy'
            ? 'Planetary Unification (Buy)'
            : 'Planetary Unification (Conquer)';
    pushEvent(
      state,
      events,
      'victory',
      `VICTORY: ${label}`,
      `${winner?.name ?? winnerId} achieved strategic victory in ${Math.floor(state.startYear + state.month / 12)}.`
    );
  }
}

/**
 * Pure deterministic single-month simulation step (shared by RTwP auto-clock & WEGO turns).
 * When `opts.skipSpatialStep` is true, economy/construction/AI/diplomacy/research advance
 * without stepping ships or rotating planets (used when `simLoop.ts` owns continuous coordinates).
 */
export function advanceMonth(
  prev: GameState,
  opts?: { skipSpatialStep?: boolean; skipDailyShipStep?: boolean }
): GameState {
  const state = cloneState(prev);
  const events: TickEvent[] = [];
  const skipSpatial = Boolean(opts?.skipSpatialStep);

  const mergedOrders: GameOrder[] = [...prev.pendingOrders, ...generateAiOrders(state)];

  resolveTileClaimOrders(state, mergedOrders, events);
  resolveGroundDistrictOrders(state, mergedOrders, events);
  resolveAerostatAndOrbitalOrders(state, mergedOrders, events);
  recalculateOrbitalControlShares(state);
  resolveShipAndFtlOrders(state, mergedOrders, events);
  advanceConstructions(state, events, Boolean(opts?.skipDailyShipStep));

  if (skipSpatial) {
    resolveOrbitalSkirmishes(state, events);
  } else {
    // Capture remaining orbital month fraction before advanceFleetsAndSkirmishes clears departTickFrac
    const orbitFracByFleet = new Map<string, number>();
    for (const fleet of state.fleets) {
      if (fleet.departTickFrac !== undefined && fleet.departTickFrac > 0.001) {
        orbitFracByFleet.set(fleet.id, Math.max(0.05, 1 - fleet.departTickFrac));
      }
    }
    advanceFleetsAndSkirmishes(state, events);

    // Capture pre-advance planet coordinates for blended solar + SOI gravity co-orbiting
    const prePlanets = buildPlanetGravityBodies(state.bodies, 0);

    // Smooth orbital progression for planets AND co-orbiting open-space dummy planets
    for (const body of state.bodies) {
      body.orbitAngleRad = (body.orbitAngleRad + body.orbitSpeedRadPerMonth) % (Math.PI * 2);
    }
    const starMassSolar = getPrimaryStarMassSolar(state);
    for (const fleet of state.fleets) {
      const design = fleet.designId
        ? state.shipDesigns.find((d) => d.id === fleet.designId)
        : undefined;
      const spec = getFleetPropulsionSpec(fleet, design);
      const shipMassT = spec.dryMassT + spec.fuelMassT;
      const fleetOrbitFrac = orbitFracByFleet.get(fleet.id) ?? 1;
      if (fleet.spacePos) {
        const adv = advanceBlendedOrbitalCoord(
          fleet.spacePos,
          fleetOrbitFrac,
          prePlanets,
          starMassSolar,
          shipMassT
        );
        fleet.spacePos = { xAU: adv.xAU, zAU: adv.zAU };
      }
      if (fleet.targetSpacePos) {
        const advT = advanceBlendedOrbitalCoord(
          fleet.targetSpacePos,
          fleetOrbitFrac,
          prePlanets,
          starMassSolar,
          shipMassT
        );
        fleet.targetSpacePos = { xAU: advT.xAU, zAU: advT.zAU };
      }
      for (let i = 0; i < fleet.waypoints.length; i++) {
        const wp = fleet.waypoints[i];
        if (wp.kind === 'space') {
          const advW = advanceBlendedOrbitalCoord(
            { xAU: wp.xAU, zAU: wp.zAU },
            fleetOrbitFrac,
            prePlanets,
            starMassSolar,
            shipMassT
          );
          const nextCoord = { xAU: advW.xAU, zAU: advW.zAU };
          fleet.waypoints[i] = {
            kind: 'space',
            xAU: nextCoord.xAU,
            zAU: nextCoord.zAU,
            label: formatSpaceCoordLabel(nextCoord),
          };
        }
      }
    }
  }

  recalculateOrbitalControlShares(state);

  updateHomeworldDepletion(state, events);
  advanceMonthlyColonyPopAndMigration(state);
  runMonthlyEconomy(state);
  recomputeEmpireResourcesFromLocalStockpiles(state);
  resolveDiplomacyOrders(state, mergedOrders, events);
  advanceResearchAndAct(state, events);
  evaluateVictory(state, events);

  state.month += 1;
  const simCityRes = advanceDailySimCityConstruction(state, 30);
  const tradeRes = advanceTradeRoutesTick(simCityRes.state, DAYS_PER_MONTH);
  const finalState = tradeRes.state;
  recomputeEmpireResourcesFromLocalStockpiles(finalState);
  finalState.lastTickEvents = events;
  finalState.eventLog = [...events, ...finalState.eventLog].slice(0, 60);

  return finalState;
}

const SIM_MONTH_NAMES = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'] as const;
const SIM_MONTH_DAYS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31] as const;

export function advanceMonthlyColonyPopAndMigration(state: GameState): void {
  advanceMonthlyDemographics(state);
}

export function getDaysInSimMonth(year: number, monthIdx0: number): number {
  const m = ((monthIdx0 % 12) + 12) % 12;
  if (m === 1) {
    const isLeap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
    return isLeap ? 29 : 28;
  }
  return SIM_MONTH_DAYS[m];
}

export function formatSimDateWithDay(startYear: number, simTimeMonths: number): {
  year: number;
  monthIdx: number;
  dayOfMonth: number;
  label: string;
} {
  const safeT = Math.max(0, simTimeMonths);
  const monthFloor = Math.floor(safeT);
  const frac = safeT - monthFloor;
  const year = startYear + Math.floor(monthFloor / 12);
  const monthIdx = monthFloor % 12;
  const daysInMonth = getDaysInSimMonth(year, monthIdx);
  const dayOfMonth = Math.min(daysInMonth, Math.floor(frac * daysInMonth) + 1);
  return {
    year,
    monthIdx,
    dayOfMonth,
    label: `${year} ${SIM_MONTH_NAMES[monthIdx]} ${String(dayOfMonth).padStart(2, '0')}`,
  };
}

export function formatSimDate(startYear: number, month: number): string {
  const year = startYear + Math.floor(month / 12);
  const m = SIM_MONTH_NAMES[month % 12];
  return `${year} ${m}`;
}
