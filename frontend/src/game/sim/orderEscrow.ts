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
import { canAfford, spendResources } from './economyTick';
import {
  findAvailableDomeForAutoQueue,
  isDistrictNonIndustrial,
  isTileUninhabitableForOpenAir,
} from './domeMechanics';
import { canBuildShipAtBody } from './habitabilityRules';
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
    case 'build_aerostat':
      return copyCost(AEROSTAT_MODULES[order.module]?.cost) ?? null;
    case 'build_orbital':
      return copyCost(ORBITAL_MODULES[order.module]?.cost) ?? null;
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
    if (!body || !cell || !evaluateTileClaimReachability(body, cell, factionId, unlocked).allowed) {
      return state;
    }
  }

  if (order.kind === 'build_district') {
    const body = state.bodies.find((b) => b.id === order.bodyId);
    const cell = body?.voronoiCells.find((c) => c.id === order.cellId);
    const def = DISTRICTS[order.district];
    const unlocked = state.factions[factionIdx].unlockedTechs;
    if (!body || !cell || !def) return state;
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

  const upfrontCost = computeOrderUpfrontCost(state, factionId, order);
  if (upfrontCost && !canAfford(nextResources, upfrontCost)) {
    return state;
  }
  if (upfrontCost) {
    spendResources(nextResources, upfrontCost);
  }

  const nextFactions = state.factions.map((f, i) =>
    i === factionIdx ? { ...f, resources: nextResources } : f
  );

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
    if (body && techOk && canBuildShipAtBody(hullId, body, factionId).allowed) {
      const totalDays = Math.max(1, Math.round(def.buildMonths * DAYS_PER_MONTH));
      const nextSeq = state.nextEntitySeq + 1;
      return {
        ...state,
        factions: nextFactions,
        nextEntitySeq: nextSeq,
        pendingOrders: keptOrders,
        shipQueue: [
          ...state.shipQueue,
          {
            id: `sq-${state.nextEntitySeq}`,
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
    ...state,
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

  const nextFactions = state.factions.map((f) => {
    if (f.id !== target.factionId) return f;
    const res: ResourceMap = { ...f.resources };
    refundResources(res, paidCost);
    return { ...f, resources: res };
  });

  return { ...state, factions: nextFactions, pendingOrders: nextPending };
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

  const nextResources: ResourceMap = { ...state.factions[factionIdx].resources };
  if (item) {
    refundResources(nextResources, DISTRICTS[item].cost);
  }
  for (const qb of queuedBuilds) {
    if (qb.kind === 'build_district' && qb.paidCost) {
      refundResources(nextResources, qb.paidCost);
    }
  }

  const nextCells = body.voronoiCells.map((c, i) =>
    i === cellIdx ? { ...c, district: null, construction: null } : c
  );
  const nextBodies = state.bodies.map((b, i) =>
    i === bodyIdx ? { ...b, voronoiCells: nextCells } : b
  );
  const nextFactions = state.factions.map((f, i) =>
    i === factionIdx ? { ...f, resources: nextResources } : f
  );
  const nextPending = state.pendingOrders.filter(
    (o) =>
      !(
        o.kind === 'build_district' &&
        o.factionId === factionId &&
        o.bodyId === bodyId &&
        o.cellId === cellId
      )
  );

  return {
    ...state,
    bodies: nextBodies,
    factions: nextFactions,
    pendingOrders: nextPending,
  };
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
  const afterFaction = afterDestroy.factions.find((f) => f.id === factionId);
  if (!afterFaction || !canAfford(afterFaction.resources, nextDef.cost)) {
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
