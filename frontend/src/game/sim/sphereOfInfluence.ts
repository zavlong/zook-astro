/**
 * Zook Astro: Early Space Age — Victoria 2–Style Spheres of Influence & Annexation (Phase 2)
 *
 * Pure headless TypeScript (zero React, zero DOM, zero Three.js).
 * - Unaligned sovereign Earth tiles track per-faction diplomatic influence (`0..100`).
 * - Sphere Leader (>= 20 influence) captures up to 50% of the tile's positive outputs & research.
 * - Runner-Up (>= 20 influence) captures a half-benefit secondary share (strictly <= 25% and <= leader/2).
 * - Powers invest Money to build influence, undermine rivals, or annex with stationed orbital military.
 */

import { clamp } from '../../core/math/mathUtils';
import { isFleetInTransit } from './fleetTransit';
import {
  invalidatePlanetLogisticsCache,
  recomputeEmpireResourcesFromLocalStockpiles,
  syncExternalFactionResourceDeltaToHomeworld,
} from './localLogistics';
import type { GameState, ResourceMap, VoronoiCell, WorldBody } from './types';

export const SPHERE_MIN_THRESHOLD = 20;
export const SPHERE_LEADER_CAP = 0.50;
export const SPHERE_SECONDARY_CAP = 0.25;
export const SPHERE_INVEST_GAIN = 25;
export const SPHERE_INVEST_RIVAL_EROSION = 6;
export const SPHERE_INVEST_COST: Partial<ResourceMap> = { money: 25 };
export const SPHERE_UNDERMINE_LOSS = 25;
export const SPHERE_UNDERMINE_COST: Partial<ResourceMap> = { money: 18 };
export const ANNEX_MIN_MILITARY_ATTACK = 10;
export const ANNEX_COST: Partial<ResourceMap> = { money: 90, population: 12 };
export const ANNEX_TRUST_PENALTY = 18;

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function round3(n: number): number {
  return Math.round(n * 1000) / 1000;
}

export interface SphereEntry {
  factionId: string;
  influence: number;
  benefitFrac: number;
  role: 'leader' | 'runner_up' | 'contender';
}

export interface TileSphereSummary {
  leaderId: string | null;
  leaderInfluence: number;
  leaderBenefitFrac: number;
  runnerUpId: string | null;
  runnerUpInfluence: number;
  runnerUpBenefitFrac: number;
  entries: SphereEntry[];
}

export function evaluateTileSphere(cell: Pick<VoronoiCell, 'isUnalignedSovereign' | 'ownerFactionId' | 'influenceByFaction'>): TileSphereSummary {
  if (!cell.isUnalignedSovereign || cell.ownerFactionId || !cell.influenceByFaction) {
    return {
      leaderId: null,
      leaderInfluence: 0,
      leaderBenefitFrac: 0,
      runnerUpId: null,
      runnerUpInfluence: 0,
      runnerUpBenefitFrac: 0,
      entries: [],
    };
  }

  const sorted = Object.entries(cell.influenceByFaction)
    .filter(([, inf]) => typeof inf === 'number' && inf > 0)
    .sort((a, b) => (b[1] !== a[1] ? b[1] - a[1] : a[0].localeCompare(b[0])));

  if (sorted.length === 0) {
    return {
      leaderId: null,
      leaderInfluence: 0,
      leaderBenefitFrac: 0,
      runnerUpId: null,
      runnerUpInfluence: 0,
      runnerUpBenefitFrac: 0,
      entries: [],
    };
  }

  const [topId, topRaw] = sorted[0];
  const topInf = clamp(round2(topRaw), 0, 100);
  const hasLeader = topInf >= SPHERE_MIN_THRESHOLD;
  const leaderBenefitFrac = hasLeader ? round3((topInf / 100) * SPHERE_LEADER_CAP) : 0;

  let runnerUpId: string | null = null;
  let runnerUpInfluence = 0;
  let runnerUpBenefitFrac = 0;

  if (sorted.length >= 2) {
    const [secId, secRaw] = sorted[1];
    const secInf = clamp(round2(secRaw), 0, 100);
    if (hasLeader && secInf >= SPHERE_MIN_THRESHOLD) {
      runnerUpId = secId;
      runnerUpInfluence = secInf;
      runnerUpBenefitFrac = round3(Math.min(leaderBenefitFrac * 0.5, (secInf / 100) * SPHERE_SECONDARY_CAP));
    }
  }

  const entries: SphereEntry[] = sorted.map(([fId, raw]) => {
    const influence = clamp(round2(raw), 0, 100);
    if (hasLeader && fId === topId) {
      return { factionId: fId, influence, benefitFrac: leaderBenefitFrac, role: 'leader' };
    }
    if (runnerUpId && fId === runnerUpId) {
      return { factionId: fId, influence, benefitFrac: runnerUpBenefitFrac, role: 'runner_up' };
    }
    return { factionId: fId, influence, benefitFrac: 0, role: 'contender' };
  });

  return {
    leaderId: hasLeader ? topId : null,
    leaderInfluence: hasLeader ? topInf : 0,
    leaderBenefitFrac,
    runnerUpId,
    runnerUpInfluence,
    runnerUpBenefitFrac,
    entries,
  };
}

export function getTileSphereLeader(cell: Pick<VoronoiCell, 'isUnalignedSovereign' | 'ownerFactionId' | 'influenceByFaction'>): string | null {
  return evaluateTileSphere(cell).leaderId;
}

export function getFactionSphereBenefitFrac(
  cell: Pick<VoronoiCell, 'isUnalignedSovereign' | 'ownerFactionId' | 'influenceByFaction'>,
  factionId: string
): number {
  const s = evaluateTileSphere(cell);
  if (s.leaderId === factionId) return s.leaderBenefitFrac;
  if (s.runnerUpId === factionId) return s.runnerUpBenefitFrac;
  return 0;
}

/**
 * Seeds subtle Year-2000 diplomatic footholds on Earth.
 * USA starts strictly below `SPHERE_MIN_THRESHOLD` (20) on Turn 0 so USA's
 * calibrated starting Earth local economy stays exact.
 */
export function seedInitialEarthSpheres(homeBody: WorldBody): void {
  if (!homeBody.isHomeworld) return;
  const presets: Record<string, Record<string, number>> = {
    casablanca: { eu: 25 },
    kyiv: { rus: 30 },
    jakarta: { chn: 25, jpn: 15 },
    toronto: { usa: 15 },
    'mexico city': { usa: 15 },
    'bogotá': { usa: 10 },
  };
  for (const cell of homeBody.voronoiCells) {
    if (!cell.isUnalignedSovereign || cell.ownerFactionId) continue;
    const key = cell.name.toLowerCase();
    const map = presets[key];
    if (map) {
      cell.influenceByFaction = { ...map };
    }
  }
}

function spendCivicFromEmpire(state: GameState, factionId: string, cost: Partial<ResourceMap>): boolean {
  const faction = state.factions.find((f) => f.id === factionId);
  if (!faction) return false;
  for (const [kRaw, req] of Object.entries(cost)) {
    const k = kRaw as keyof ResourceMap;
    if (typeof req === 'number' && req > 0 && (faction.resources[k] ?? 0) + 1e-6 < req) {
      return false;
    }
  }
  syncExternalFactionResourceDeltaToHomeworld(state, factionId);
  for (const [kRaw, req] of Object.entries(cost)) {
    const k = kRaw as keyof ResourceMap;
    let rem = typeof req === 'number' ? req : 0;
    if (rem <= 0) continue;
    for (const b of state.bodies) {
      for (const c of b.voronoiCells) {
        if (rem <= 1e-6) break;
        if (c.ownerFactionId !== factionId || !c.localStockpile) continue;
        const take = Math.min(c.localStockpile[k] ?? 0, rem);
        if (take > 0) {
          c.localStockpile[k] = round2(Math.max(0, c.localStockpile[k] - take));
          rem -= take;
        }
      }
    }
  }
  recomputeEmpireResourcesFromLocalStockpiles(state);
  return true;
}

function cloneWorkingStateForCell(state: GameState, bodyId: string): GameState {
  return {
    ...state,
    factions: state.factions.map((f) => ({
      ...f,
      resources: { ...f.resources },
      diplomacy: Object.fromEntries(
        Object.entries(f.diplomacy).map(([k, v]) => [k, { ...v }])
      ),
    })),
    bodies: state.bodies.map((b) =>
      b.id !== bodyId
        ? {
            ...b,
            voronoiCells: b.voronoiCells.map((c) =>
              c.localStockpile ? { ...c, localStockpile: { ...c.localStockpile } } : c
            ),
          }
        : {
            ...b,
            voronoiCells: b.voronoiCells.map((c) => ({
              ...c,
              influenceByFaction: c.influenceByFaction ? { ...c.influenceByFaction } : undefined,
              localStockpile: c.localStockpile ? { ...c.localStockpile } : undefined,
            })),
          }
    ),
    eventLog: [...state.eventLog],
  };
}

export function investInEarthSphere(
  state: GameState,
  factionId: string,
  bodyId: string,
  cellId: string
): { state: GameState; ok: boolean; reason?: string } {
  const bIdx = state.bodies.findIndex((b) => b.id === bodyId);
  const faction = state.factions.find((f) => f.id === factionId);
  if (bIdx < 0 || !faction) return { state, ok: false, reason: 'Invalid target' };
  const body = state.bodies[bIdx];
  if (!body.isHomeworld) return { state, ok: false, reason: 'Spheres apply to Earth only' };
  const cIdx = body.voronoiCells.findIndex((c) => c.id === cellId);
  if (cIdx < 0) return { state, ok: false, reason: 'Invalid tile' };
  const cell = body.voronoiCells[cIdx];
  if (!cell.isUnalignedSovereign || cell.ownerFactionId) {
    return { state, ok: false, reason: 'Only unaligned sovereign Earth tiles accept influence' };
  }

  const working = cloneWorkingStateForCell(state, bodyId);
  if (!spendCivicFromEmpire(working, factionId, SPHERE_INVEST_COST)) {
    return { state, ok: false, reason: `Requires $${SPHERE_INVEST_COST.money}` };
  }

  const wCell = working.bodies[bIdx].voronoiCells[cIdx];
  const map: Record<string, number> = { ...(wCell.influenceByFaction ?? {}) };
  const prevLeader = getTileSphereLeader(wCell);
  if (prevLeader && prevLeader !== factionId) {
    map[prevLeader] = Math.max(0, round2((map[prevLeader] ?? 0) - SPHERE_INVEST_RIVAL_EROSION));
  }
  map[factionId] = clamp(round2((map[factionId] ?? 0) + SPHERE_INVEST_GAIN), 0, 100);
  wCell.influenceByFaction = map;

  return { state: working, ok: true };
}

export function undermineEarthSphereRival(
  state: GameState,
  factionId: string,
  bodyId: string,
  cellId: string,
  targetFactionId?: string
): { state: GameState; ok: boolean; reason?: string } {
  const bIdx = state.bodies.findIndex((b) => b.id === bodyId);
  const faction = state.factions.find((f) => f.id === factionId);
  if (bIdx < 0 || !faction) return { state, ok: false, reason: 'Invalid target' };
  const body = state.bodies[bIdx];
  if (!body.isHomeworld) return { state, ok: false, reason: 'Spheres apply to Earth only' };
  const cIdx = body.voronoiCells.findIndex((c) => c.id === cellId);
  if (cIdx < 0) return { state, ok: false, reason: 'Invalid tile' };
  const cell = body.voronoiCells[cIdx];
  if (!cell.isUnalignedSovereign || cell.ownerFactionId) {
    return { state, ok: false, reason: 'Tile is not unaligned sovereign' };
  }

  const rivals = Object.entries(cell.influenceByFaction ?? {})
    .filter(([id, val]) => id !== factionId && val > 0)
    .sort((a, b) => b[1] - a[1]);
  const victimId = targetFactionId && targetFactionId !== factionId
    ? targetFactionId
    : rivals[0]?.[0];
  if (!victimId || (cell.influenceByFaction?.[victimId] ?? 0) <= 0) {
    return { state, ok: false, reason: 'No rival influence to undermine' };
  }

  const working = cloneWorkingStateForCell(state, bodyId);
  if (!spendCivicFromEmpire(working, factionId, SPHERE_UNDERMINE_COST)) {
    return { state, ok: false, reason: `Requires $${SPHERE_UNDERMINE_COST.money}` };
  }

  const wCell = working.bodies[bIdx].voronoiCells[cIdx];
  const map: Record<string, number> = { ...(wCell.influenceByFaction ?? {}) };
  map[victimId] = Math.max(0, round2((map[victimId] ?? 0) - SPHERE_UNDERMINE_LOSS));
  if (map[victimId] <= 0) delete map[victimId];
  wCell.influenceByFaction = map;

  return { state: working, ok: true };
}

export interface EarthAnnexationEval {
  allowed: boolean;
  stationedAttack: number;
  requiredAttack: number;
  hasMilitaryPresence: boolean;
  canAfford: boolean;
  cost: Partial<ResourceMap>;
  trustPenalty: number;
  reason: string | null;
}

export function evaluateEarthAnnexation(
  state: GameState,
  factionId: string,
  bodyId: string,
  cellId: string
): EarthAnnexationEval {
  const body = state.bodies.find((b) => b.id === bodyId);
  const cell = body?.voronoiCells.find((c) => c.id === cellId);
  const faction = state.factions.find((f) => f.id === factionId);

  const stationedAttack = state.fleets
    .filter((f) => f.factionId === factionId && f.bodyId === bodyId && !isFleetInTransit(f) && f.hull > 0)
    .reduce((sum, f) => sum + (f.attack ?? 0), 0);
  const hasMilitaryPresence = stationedAttack >= ANNEX_MIN_MILITARY_ATTACK;
  const canAfford = Boolean(
    faction &&
      (faction.resources.money ?? 0) + 1e-6 >= (ANNEX_COST.money ?? 0) &&
      (faction.resources.population ?? 0) + 1e-6 >= (ANNEX_COST.population ?? 0)
  );

  let reason: string | null = null;
  if (!body?.isHomeworld || !cell || !cell.isUnalignedSovereign || cell.ownerFactionId) {
    reason = 'Not an unaligned sovereign Earth nation';
  } else if (!hasMilitaryPresence) {
    reason = `Requires orbital military presence (ATK ${stationedAttack}/${ANNEX_MIN_MILITARY_ATTACK})`;
  } else if (!canAfford) {
    reason = `Requires $${ANNEX_COST.money} & ${ANNEX_COST.population} Pop`;
  }

  return {
    allowed: reason === null,
    stationedAttack,
    requiredAttack: ANNEX_MIN_MILITARY_ATTACK,
    hasMilitaryPresence,
    canAfford,
    cost: ANNEX_COST,
    trustPenalty: ANNEX_TRUST_PENALTY,
    reason,
  };
}

export function annexEarthSovereignTile(
  state: GameState,
  factionId: string,
  bodyId: string,
  cellId: string
): { state: GameState; ok: boolean; reason?: string } {
  const ev = evaluateEarthAnnexation(state, factionId, bodyId, cellId);
  if (!ev.allowed) return { state, ok: false, reason: ev.reason ?? 'Cannot annex' };

  const bIdx = state.bodies.findIndex((b) => b.id === bodyId);
  const cIdx = state.bodies[bIdx].voronoiCells.findIndex((c) => c.id === cellId);
  const working = cloneWorkingStateForCell(state, bodyId);
  if (!spendCivicFromEmpire(working, factionId, ANNEX_COST)) {
    return { state, ok: false, reason: `Requires $${ANNEX_COST.money} & ${ANNEX_COST.population} Pop` };
  }

  const wBody = working.bodies[bIdx];
  const wCell = wBody.voronoiCells[cIdx];
  const actor = working.factions.find((f) => f.id === factionId)!;
  wCell.ownerFactionId = factionId;
  wCell.isUnalignedSovereign = false;
  wCell.influenceByFaction = undefined;
  wBody.logisticsGraphVersion = (wBody.logisticsGraphVersion ?? 0) + 1;

  for (const rival of working.factions) {
    if (rival.id === factionId) continue;
    if (actor.diplomacy[rival.id]) {
      actor.diplomacy[rival.id].trust = Math.max(0, actor.diplomacy[rival.id].trust - ANNEX_TRUST_PENALTY);
    }
    if (rival.diplomacy[factionId]) {
      rival.diplomacy[factionId].trust = Math.max(0, rival.diplomacy[factionId].trust - ANNEX_TRUST_PENALTY);
    }
  }

  working.eventLog.push({
    id: `ev-annex-${working.month}-${working.nextEntitySeq}`,
    kind: 'diplomacy',
    month: working.month,
    title: `Military Annexation: ${wCell.name}`,
    detail: `${actor.shortName} annexed ${wCell.name} under orbital deterrence (-${ANNEX_TRUST_PENALTY} rival trust).`,
    bodyId,
  });
  working.nextEntitySeq += 1;
  invalidatePlanetLogisticsCache(bodyId);
  return { state: working, ok: true };
}
