/**
 * Zook Astro: Early Space Age — Immediate Order Escrow, Refund & Destroy/Replace Module
 *
 * Pure headless TypeScript (zero React, zero DOM, zero Three.js).
 * - Deducts claim, district, station, ship, upgrade, and FTL costs **immediately**
 *   when queued and attaches `paidCost` so `tickEngine.ts` never double-charges.
 * - Refunds `paidCost` cleanly when orders are cancelled, replaced, or rejected.
 * - Supports destroying or replacing owned surface districts with immediate full
 *   initial build-cost refund.
 * - In RTwP mode, starts `build_ship` orders directly on `state.shipQueue` using
 *   daily-tick precision so ships commission and launch on exact calendar days.
 */

import { DAYS_PER_MONTH } from '../../sim/propulsion';
import {
  AEROSTAT_MODULES,
  computeTileClaimCost,
  DISTRICTS,
  ORBITAL_MODULES,
  SHIP_CLASSES,
} from './catalog';
import { computeStationDesignStats, STATION_BAY_BY_ID } from './designerCatalog';
import { computeStationExpansionDelta } from './stationHabitat';
import { canAfford, spendResources } from './economyTick';
import {
  canAffordAtTile,
  createZeroStockpile,
  getAvailableResourcesForBodyOrbital,
  invalidatePlanetLogisticsCache,
  recomputeEmpireResourcesFromLocalStockpiles,
  refundResourcesToTile,
  spendResourcesAtBodyOrbital,
  spendResourcesAtTile,
  syncExternalFactionResourceDeltaToHomeworld,
} from './localLogistics';
import {
  findAvailableDomeForAutoQueue,
  isDistrictNonIndustrial,
  isTileUninhabitableForOpenAir,
} from './domeMechanics';
import { canBuildShipAtBody } from './habitabilityRules';
import { isEarthSpaceInfraDistrict } from './homeworldRules';
import { evaluateFleetUpgrade, getShipUpgradeOption } from './shipRefit';
import { evaluateTileClaimReachability } from './tileReachability';
import type {
  DistrictType,
  GameOrder,
  GameOrderDraft,
  GameResourceKey,
  GameState,
  ResourceMap,
} from './types';

function copyCost(cost?: Partial<ResourceMap> | null): Partial<ResourceMap> | undefined {
  if (!cost) return undefined;
  const out: Partial<ResourceMap> = {};
  for (const [k, v] of Object.entries(cost)) {
    if (typeof v === 'number' && v > 0) {
      out[k as GameResourceKey] = v;
    }
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

export function refundResources(
  resources: ResourceMap,
  cost?: Partial<ResourceMap> | null
): void {
  if (!cost) return;
  for (const [k, v] of Object.entries(cost)) {
    if (typeof v === 'number' && v > 0) {
      const key = k as GameResourceKey;
      resources[key] = Math.round((resources[key] + v) * 100) / 100;
    }
  }
}

export function computeOrderUpfrontCost(
  state: GameState,
  factionId: string,
  order: GameOrderDraft
): Partial<ResourceMap> | null {
  const faction = state.factions.find((f) => f.id === factionId);
  if (!faction) return null;

  switch (order.kind) {
    case 'claim_tile': {
      const body = state.bodies.find((b) => b.id === order.bodyId);
      const cell = body?.voronoiCells.find((c) => c.id === order.cellId);
      if (!body || !cell || (cell.isOcean && !faction.unlockedTechs.includes('extreme_habitats'))) return null;
      return copyCost(computeTileClaimCost(body, cell, faction)) ?? null;
    }
    case 'build_district':
      return copyCost(DISTRICTS[order.district]?.cost) ?? null;
    case 'build_aerostat': {
      if (order.bays && order.bays.length > 0) {
        const body = state.bodies.find((b) => b.id === order.bodyId);
        const design = computeStationDesignStats(
          order.chassis ?? 'aerostat',
          order.bays,
          order.designName ?? 'Aerostat',
          order.designId ?? 'stn-aero',
          { hostBodyGravityG: body?.gravityG, homeworldGravityG: faction.homeworldGravityG ?? 1.0 }
        );
        return copyCost(design.cost) ?? null;
      }
      return copyCost(AEROSTAT_MODULES[order.module]?.cost) ?? null;
    }
    case 'build_orbital': {
      if (order.bays && order.bays.length > 0) {
        const design = computeStationDesignStats(
          order.chassis ?? 'orbital',
          order.bays,
          order.designName ?? 'Orbital Station',
          order.designId ?? 'stn-orb',
          {
            spinRadiusM: order.spinRadiusM,
            spinRpm: order.spinRpm,
            homeworldGravityG: faction.homeworldGravityG ?? 1.0,
          }
        );
        return copyCost(design.cost) ?? null;
      }
      return copyCost(ORBITAL_MODULES[order.module]?.cost) ?? null;
    }
    case 'expand_station': {
      const body = state.bodies.find((b) => b.id === order.bodyId);
      const slot =
        order.slotKind === 'orbital'
          ? body?.orbitalZone.slots[order.slotIndex]
          : body?.aerostatSlots[order.slotIndex];
      if (!slot) return null;
      const delta = computeStationExpansionDelta(
        slot,
        {
          chassis: order.targetChassis,
          bays: order.targetBays,
          spinRadiusM: order.targetSpinRadiusM,
          spinRpm: order.targetSpinRpm,
        },
        (id) => STATION_BAY_BY_ID[id]?.cost
      );
      return delta.hasChanges ? copyCost(delta.deltaCost) ?? null : null;
    }
    case 'build_ship': {
      const design = order.designId
        ? state.shipDesigns.find((d) => d.id === order.designId)
        : undefined;
      const hullId = design?.hullId ?? order.shipClass;
      return copyCost(design?.cost ?? SHIP_CLASSES[hullId]?.cost) ?? null;
    }
    case 'upgrade_ship': {
      const fleet = state.fleets.find((f) => f.id === order.fleetId && f.factionId === factionId);
      if (!fleet) return null;
      if (order.targetDesignId) {
        const design = state.shipDesigns.find(
          (d) =>
            d.id === order.targetDesignId &&
            d.hullId === fleet.shipClass &&
            d.id !== fleet.designId
        );
        if (design) {
          return {
            alloys: Math.max(4, Math.round((design.cost.alloys ?? 10) * 0.35)),
            electronics: Math.max(2, Math.round((design.cost.electronics ?? 4) * 0.35)),
            money: 15,
          };
        }
      }
      const evalRes = evaluateFleetUpgrade(fleet, state);
      const opt = evalRes?.option ?? getShipUpgradeOption(fleet, state);
      return copyCost(opt?.cost) ?? null;
    }
    case 'start_ftl_vessel':
      return copyCost(SHIP_CLASSES.ftl_vessel.cost) ?? null;
    case 'move_fleet':
    case 'research_tech':
    case 'diplomacy_action':
    case 'sphere_invest':
      return null;
  }
}

function isReplacedOrder(existing: GameOrder, next: GameOrderDraft, factionId: string): boolean {
  if (existing.factionId !== factionId) return false;
  if (next.kind === 'move_fleet' && !next.appendWaypoint) {
    return existing.kind === 'move_fleet' && existing.fleetId === next.fleetId;
  }
  if (next.kind === 'upgrade_ship') {
    return existing.kind === 'upgrade_ship' && existing.fleetId === next.fleetId;
  }
  if (next.kind === 'claim_tile' || next.kind === 'build_district') {
    return (
      existing.kind === next.kind &&
      existing.bodyId === next.bodyId &&
      existing.cellId === next.cellId
    );
  }
  if (next.kind === 'build_aerostat' || next.kind === 'build_orbital') {
    return (
      existing.kind === next.kind &&
      existing.bodyId === next.bodyId &&
      existing.slotIndex === next.slotIndex
    );
  }
  return false;
}

export function queueOrderWithUpfrontCost(
  state: GameState,
  factionId: string,
  order: GameOrderDraft,
  orderId?: string
): GameState {
  const factionIdx = state.factions.findIndex((f) => f.id === factionId);
  if (factionIdx < 0) return state;

  if (order.kind === 'claim_tile') {
    const body = state.bodies.find((b) => b.id === order.bodyId);
    const cell = body?.voronoiCells.find((c) => c.id === order.cellId);
    const unlocked = state.factions[factionIdx].unlockedTechs;
    if (!body || !cell || !evaluateTileClaimReachability(body, cell, factionId, unlocked, state.homeworldTempK).allowed) {
      return state;
    }
  }

  if (order.kind === 'build_district') {
    const body = state.bodies.find((b) => b.id === order.bodyId);
    const cell = body?.voronoiCells.find((c) => c.id === order.cellId);
    const def = DISTRICTS[order.district];
    const unlocked = state.factions[factionIdx].unlockedTechs;
    if (!body || !cell || !def) return state;
    if (body.isHomeworld && !isEarthSpaceInfraDistrict(order.district)) return state;
    if (order.district === 'space_elevator' && (cell.isOcean || Math.abs(cell.lat) > 12)) return state;
    if (def.requiresTech && !unlocked.includes(def.requiresTech)) return state;
    if ((cell.isOcean || cell.isIce) && !unlocked.includes('extreme_habitats')) return state;
    if (def.requiresCoastalOrOcean && !cell.isCoastal && !cell.isOcean) return state;
    if (isTileUninhabitableForOpenAir(cell, body) && isDistrictNonIndustrial(order.district)) {
      const estR = Math.max(120_000, (body.radiusEarth || 1) * 637_100);
      if (!findAvailableDomeForAutoQueue(cell, estR)) return state;
    }
    if (def.maxPerBody) {
      const existingCount = body.voronoiCells.filter(
        (c) =>
          c.id !== cell.id &&
          c.ownerFactionId === factionId &&
          (c.district === order.district ||
            c.construction?.item === order.district ||
            c.surfacePins?.some((p) => p.districtType === order.district && !p.isDraft))
      ).length;
      const queuedCount = state.pendingOrders.filter(
        (o) =>
          o.kind === 'build_district' &&
          o.factionId === factionId &&
          o.bodyId === body.id &&
          o.cellId !== cell.id &&
          o.district === order.district
      ).length;
      if (existingCount + queuedCount >= def.maxPerBody) return state;
    }
  }

  const replaced: GameOrder[] = [];
  const keptOrders: GameOrder[] = [];
  for (const existing of state.pendingOrders) {
    if (isReplacedOrder(existing, order, factionId)) {
      replaced.push(existing);
    } else {
      keptOrders.push(existing);
    }
  }

  const nextResources: ResourceMap = { ...state.factions[factionIdx].resources };
  for (const old of replaced) {
    if ('paidCost' in old && old.paidCost) {
      refundResources(nextResources, old.paidCost);
    }
  }

  // Clone state lightly so local stockpile escrow never mutates caller state
  const working: GameState = {
    ...state,
    bodies: state.bodies.map((b) => ({
      ...b,
      orbitalStockpiles: b.orbitalStockpiles
        ? Object.fromEntries(Object.entries(b.orbitalStockpiles).map(([k, v]) => [k, { ...v }]))
        : undefined,
      voronoiCells: b.voronoiCells.map((c) =>
        c.localStockpile ? { ...c, localStockpile: { ...c.localStockpile } } : c
      ),
    })),
    factions: state.factions.map((f, i) =>
      i === factionIdx ? { ...f, resources: nextResources } : { ...f, resources: { ...f.resources } }
    ),
  };
  syncExternalFactionResourceDeltaToHomeworld(working, factionId);
  for (const old of replaced) {
    if ('paidCost' in old && old.paidCost) {
      if ((old.kind === 'build_district' || old.kind === 'claim_tile') && old.bodyId) {
        const rb = working.bodies.find((b) => b.id === old.bodyId);
        const rc = rb?.voronoiCells.find((c) => c.id === old.cellId);
        if (rb && rc) refundResourcesToTile(working, rb, rc, old.paidCost);
      }
    }
  }

  const upfrontCost = computeOrderUpfrontCost(working, factionId, order);
  if (upfrontCost) {
    if (order.kind === 'build_district') {
      const tb = working.bodies.find((b) => b.id === order.bodyId);
      const tc = tb?.voronoiCells.find((c) => c.id === order.cellId);
      if (tb && tc) {
        if (!canAffordAtTile(working, tb, tc, factionId, upfrontCost)) return state;
        spendResourcesAtTile(working, tb, tc, factionId, upfrontCost);
      } else {
        if (!canAfford(working.factions[factionIdx].resources, upfrontCost)) return state;
        spendResources(working.factions[factionIdx].resources, upfrontCost);
      }
    } else if (
      order.kind === 'build_aerostat' ||
      order.kind === 'build_orbital' ||
      order.kind === 'build_ship' ||
      order.kind === 'start_ftl_vessel'
    ) {
      const tb = working.bodies.find((b) => b.id === order.bodyId);
      if (tb) {
        const orbAvail = getAvailableResourcesForBodyOrbital(working, tb, factionId);
        if (!canAfford(orbAvail, upfrontCost)) return state;
        spendResourcesAtBodyOrbital(working, tb, factionId, upfrontCost);
      } else {
        if (!canAfford(working.factions[factionIdx].resources, upfrontCost)) return state;
        spendResources(working.factions[factionIdx].resources, upfrontCost);
      }
    } else {
      if (!canAfford(working.factions[factionIdx].resources, upfrontCost)) return state;
      spendResources(working.factions[factionIdx].resources, upfrontCost);
      syncExternalFactionResourceDeltaToHomeworld(working, factionId);
      recomputeEmpireResourcesFromLocalStockpiles(working);
    }
  }

  const nextFactions = working.factions;

  // Daily-tick fast-track (BOTH WEGO and RTwP): start ship construction immediately
  // on shipQueue so ships commission and launch on exact calendar days instead of
  // waiting until month-end.
  if (order.kind === 'build_ship') {
    const body = state.bodies.find((b) => b.id === order.bodyId);
    const faction = nextFactions[factionIdx];
    const design = order.designId
      ? state.shipDesigns.find((d) => d.id === order.designId)
      : undefined;
    const hullId = design?.hullId ?? order.shipClass;
    const def = SHIP_CLASSES[hullId];
    const techOk = !def.requiresTech || faction.unlockedTechs.includes(def.requiresTech);
    if (body && techOk && canBuildShipAtBody(hullId, body, factionId, design).allowed) {
      const totalDays = Math.max(1, Math.round(def.buildMonths * DAYS_PER_MONTH));
      const nextSeq = state.nextEntitySeq + 1;
      return {
        ...working,
        factions: nextFactions,
        nextEntitySeq: nextSeq,
        pendingOrders: keptOrders,
        shipQueue: [
          ...working.shipQueue,
          {
            id: `sq-${working.nextEntitySeq}`,
            factionId,
            bodyId: body.id,
            shipClass: hullId,
            designId: design?.id,
            monthsRemaining: def.buildMonths,
            totalMonths: def.buildMonths,
            daysRemaining: totalDays,
            totalDays,
          },
        ],
      };
    }
  }

  const id =
    orderId ?? `ord-${Date.now()}-${keptOrders.length}-${Math.floor(Math.random() * 1000)}`;
  const newOrder = (
    upfrontCost
      ? { ...order, id, factionId, paidCost: upfrontCost }
      : { ...order, id, factionId }
  ) as GameOrder;

  return {
    ...working,
    factions: nextFactions,
    pendingOrders: [...keptOrders, newOrder],
  };
}

export function cancelOrderWithRefund(state: GameState, orderId: string): GameState {
  const target = state.pendingOrders.find((o) => o.id === orderId);
  if (!target) return state;

  const paidCost = 'paidCost' in target ? target.paidCost : undefined;
  const nextPending = state.pendingOrders.filter((o) => o.id !== orderId);
  if (!paidCost) {
    return { ...state, pendingOrders: nextPending };
  }

  const out: GameState = {
    ...state,
    pendingOrders: nextPending,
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
  if ((target.kind === 'build_district' || target.kind === 'claim_tile') && target.bodyId) {
    const rb = out.bodies.find((b) => b.id === target.bodyId);
    const rc = rb?.voronoiCells.find((c) => c.id === target.cellId);
    if (rb && rc && rc.ownerFactionId === target.factionId) {
      refundResourcesToTile(out, rb, rc, paidCost);
      return out;
    }
  }
  if (
    target.kind === 'build_aerostat' ||
    target.kind === 'build_orbital' ||
    target.kind === 'build_ship' ||
    target.kind === 'start_ftl_vessel'
  ) {
    const rb = out.bodies.find((b) => b.id === target.bodyId);
    if (rb) {
      rb.orbitalStockpiles = rb.orbitalStockpiles ?? {};
      const orb = rb.orbitalStockpiles[target.factionId] ?? createZeroStockpile();
      refundResources(orb, paidCost);
      rb.orbitalStockpiles[target.factionId] = orb;
      recomputeEmpireResourcesFromLocalStockpiles(out);
      return out;
    }
  }
  const f = out.factions.find((fc) => fc.id === target.factionId);
  if (f) {
    refundResources(f.resources, paidCost);
    syncExternalFactionResourceDeltaToHomeworld(out, target.factionId);
    recomputeEmpireResourcesFromLocalStockpiles(out);
  }
  return out;
}

export function destroyDistrictWithRefund(
  state: GameState,
  factionId: string,
  bodyId: string,
  cellId: string
): GameState {
  const bodyIdx = state.bodies.findIndex((b) => b.id === bodyId);
  const factionIdx = state.factions.findIndex((f) => f.id === factionId);
  if (bodyIdx < 0 || factionIdx < 0) return state;

  const body = state.bodies[bodyIdx];
  const cellIdx = body.voronoiCells.findIndex((c) => c.id === cellId);
  if (cellIdx < 0) return state;
  const cell = body.voronoiCells[cellIdx];
  if (cell.ownerFactionId !== factionId) return state;

  const item = cell.district ?? cell.construction?.item ?? null;
  const queuedBuilds = state.pendingOrders.filter(
    (o) =>
      o.kind === 'build_district' &&
      o.factionId === factionId &&
      o.bodyId === bodyId &&
      o.cellId === cellId
  );
  if (!item && queuedBuilds.length === 0) return state;

  const outState: GameState = {
    ...state,
    bodies: state.bodies.map((b, i) =>
      i !== bodyIdx
        ? {
            ...b,
            voronoiCells: b.voronoiCells.map((c) =>
              c.localStockpile ? { ...c, localStockpile: { ...c.localStockpile } } : c
            ),
          }
        : {
            ...b,
            logisticsGraphVersion: (b.logisticsGraphVersion ?? 0) + 1,
            voronoiCells: b.voronoiCells.map((c, ci) =>
              ci !== cellIdx
                ? c.localStockpile
                  ? { ...c, localStockpile: { ...c.localStockpile } }
                  : c
                : {
                    ...c,
                    district: null,
                    construction: null,
                    localStockpile: c.localStockpile ? { ...c.localStockpile } : createZeroStockpile(),
                  }
            ),
          }
    ),
    factions: state.factions.map((f) => ({ ...f, resources: { ...f.resources } })),
    pendingOrders: state.pendingOrders.filter(
      (o) =>
        !(
          o.kind === 'build_district' &&
          o.factionId === factionId &&
          o.bodyId === bodyId &&
          o.cellId === cellId
        )
    ),
  };
  syncExternalFactionResourceDeltaToHomeworld(outState, factionId);
  const rc = outState.bodies[bodyIdx].voronoiCells[cellIdx];
  if (!rc.localStockpile) rc.localStockpile = createZeroStockpile();
  if (item) refundResources(rc.localStockpile, DISTRICTS[item].cost);
  for (const qb of queuedBuilds) {
    if (qb.kind === 'build_district' && qb.paidCost) refundResources(rc.localStockpile, qb.paidCost);
  }
  invalidatePlanetLogisticsCache(bodyId);
  recomputeEmpireResourcesFromLocalStockpiles(outState);
  return outState;
}

export function replaceDistrictWithRefund(
  state: GameState,
  factionId: string,
  bodyId: string,
  cellId: string,
  nextDistrict: DistrictType,
  orderId?: string
): GameState {
  const body = state.bodies.find((b) => b.id === bodyId);
  const faction = state.factions.find((f) => f.id === factionId);
  const cell = body?.voronoiCells.find((c) => c.id === cellId);
  if (!body || !faction || !cell || cell.ownerFactionId !== factionId) return state;

  const oldItem = cell.district ?? cell.construction?.item ?? null;
  if (!oldItem || oldItem === nextDistrict) return state;

  const nextDef = DISTRICTS[nextDistrict];
  if (!nextDef) return state;
  if (nextDef.requiresTech && !faction.unlockedTechs.includes(nextDef.requiresTech)) {
    return state;
  }

  const afterDestroy = destroyDistrictWithRefund(state, factionId, bodyId, cellId);
  const afterBody = afterDestroy.bodies.find((b) => b.id === bodyId);
  const afterCell = afterBody?.voronoiCells.find((c) => c.id === cellId);
  if (!afterBody || !afterCell || !canAffordAtTile(afterDestroy, afterBody, afterCell, factionId, nextDef.cost)) {
    return state;
  }

  return queueOrderWithUpfrontCost(
    afterDestroy,
    factionId,
    {
      kind: 'build_district',
      bodyId,
      cellId,
      district: nextDistrict,
    },
    orderId
  );
}

/**
 * Renames a surface Voronoi tile cleanly while preserving `baseName` so
 * authentic Earth regional population & GDP lookups stay accurate.
 */
export function renameTile(
  state: GameState,
  bodyId: string,
  cellId: string,
  newName: string
): GameState {
  const trimmed = newName.trim().slice(0, 32);
  if (!trimmed) return state;

  const bodyIdx = state.bodies.findIndex((b) => b.id === bodyId);
  if (bodyIdx < 0) return state;
  const body = state.bodies[bodyIdx];
  const cellIdx = body.voronoiCells.findIndex((c) => c.id === cellId);
  if (cellIdx < 0) return state;
  const cell = body.voronoiCells[cellIdx];
  if (cell.name === trimmed) return state;

  const nextCells = body.voronoiCells.map((c, i) =>
    i === cellIdx ? { ...c, name: trimmed, baseName: c.baseName ?? c.name } : c
  );
  const nextBodies = state.bodies.map((b, i) =>
    i === bodyIdx ? { ...b, voronoiCells: nextCells } : b
  );
  return {
    ...state,
    bodies: nextBodies,
  };
}
