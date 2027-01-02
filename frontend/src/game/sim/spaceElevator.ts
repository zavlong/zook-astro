/**
 * Zook Astro: Early Space Age — Equatorial Space Elevator & Earth Resource Starvation Loop (Phase 3)
 *
 * Pure headless TypeScript (zero React, zero DOM, zero Three.js).
 * - Equatorial-only megastructure (`|lat| <= 12°`), buildable on owned OR Earth Sphere-led tiles.
 * - Slashes launch overhead by ~80% (`0.20×`) and boosts cargo (`800/mo`) & passenger (`150,000/mo`) throughput.
 * - Tracks Earth strategic resource starvation (`lanthanides`, `actinides`, `nobleGases`) so off-world
 *   imports cleanly rescue Earth's advanced manufacturing loop.
 */

import { DISTRICTS, RESOURCE_META, TECH_BY_ID } from './catalog';
import {
  canAffordAtTile,
  computeBodyLocalStockpile,
  getHomeworldPrimaryDepotCell,
  invalidatePlanetLogisticsCache,
  spendResourcesAtTile,
  syncExternalFactionResourceDeltaToHomeworld,
} from './localLogistics';
import { getTileSphereLeader } from './sphereOfInfluence';
import type { GameResourceKey, GameState, ResourceMap, TechId, VoronoiCell, WorldBody } from './types';

export const SPACE_ELEVATOR_MAX_ABS_LAT_DEG = 12;
export const SPACE_ELEVATOR_LAUNCH_OVERHEAD_MULT = 0.20;
export const SPACE_ELEVATOR_CARGO_THROUGHPUT_PER_MO = 800;
export const SPACE_ELEVATOR_PASSENGER_THROUGHPUT_PER_MO = 150_000;
export const SPACE_ELEVATOR_REQUIRED_TECH: TechId = 'zero_g_drydocks';

export function isEquatorialElevatorTile(cell: Pick<VoronoiCell, 'isOcean' | 'lat'>): boolean {
  return !cell.isOcean && Math.abs(cell.lat) <= SPACE_ELEVATOR_MAX_ABS_LAT_DEG;
}

export function isTileElevatorActiveForFaction(
  cell: Pick<
    VoronoiCell,
    'ownerFactionId' | 'isUnalignedSovereign' | 'influenceByFaction' | 'district' | 'spaceElevatorFactionId' | 'surfacePins'
  >,
  factionId: string
): boolean {
  if (cell.ownerFactionId === factionId) {
    if (cell.district === 'space_elevator') return true;
    if (cell.spaceElevatorFactionId === factionId) return true;
    if (
      cell.surfacePins?.some(
        (p) => p.kind === 'space_elevator' && !p.isDraft && (p.constructionDaysRemaining ?? 0) <= 0
      )
    ) {
      return true;
    }
  }
  if (
    cell.isUnalignedSovereign &&
    cell.spaceElevatorFactionId === factionId &&
    getTileSphereLeader(cell) === factionId
  ) {
    return true;
  }
  return false;
}

export function hasActiveSpaceElevator(body: WorldBody, factionId: string): boolean {
  return body.voronoiCells.some((c) => isTileElevatorActiveForFaction(c, factionId));
}

export function getBodySpaceElevatorCount(body: WorldBody, factionId: string): number {
  return body.voronoiCells.filter((c) => isTileElevatorActiveForFaction(c, factionId)).length;
}

export interface SpaceElevatorBuildEval {
  allowed: boolean;
  isEquatorial: boolean;
  hasControl: boolean;
  techUnlocked: boolean;
  canAfford: boolean;
  alreadyExists: boolean;
  isConstructing: boolean;
  cost: Partial<ResourceMap>;
  requiredTech: TechId;
  requiredTechLabel: string;
  reason: string | null;
}

export function evaluateSpaceElevatorBuild(
  state: GameState,
  factionId: string,
  body: WorldBody,
  cell: VoronoiCell
): SpaceElevatorBuildEval {
  const faction = state.factions.find((f) => f.id === factionId);
  const cost = DISTRICTS.space_elevator.cost;
  const requiredTech = SPACE_ELEVATOR_REQUIRED_TECH;
  const requiredTechLabel = TECH_BY_ID[requiredTech]?.label ?? requiredTech;
  const isEquatorial = isEquatorialElevatorTile(cell);
  const isSphereLeader = Boolean(
    body.isHomeworld && cell.isUnalignedSovereign && getTileSphereLeader(cell) === factionId
  );
  const hasControl = cell.ownerFactionId === factionId || isSphereLeader;
  const techUnlocked = Boolean(faction?.unlockedTechs.includes(requiredTech));
  const alreadyExists =
    cell.district === 'space_elevator' || Boolean(cell.spaceElevatorFactionId);
  const isConstructing = Boolean(cell.spaceElevatorConstruction);

  const payTarget =
    cell.ownerFactionId === factionId
      ? { body, cell }
      : isSphereLeader
        ? getHomeworldPrimaryDepotCell(state, factionId)
        : null;
  const canAfford = Boolean(
    payTarget && canAffordAtTile(state, payTarget.body, payTarget.cell, factionId, cost)
  );

  let reason: string | null = null;
  if (cell.isOcean) reason = 'Must be built on land';
  else if (!isEquatorial) reason = `Equatorial only (|lat| ≤ ${SPACE_ELEVATOR_MAX_ABS_LAT_DEG}°, tile is ${Math.abs(cell.lat).toFixed(1)}°)`;
  else if (alreadyExists) reason = 'Space Elevator already operational here';
  else if (isConstructing) reason = `Under construction (${cell.spaceElevatorConstruction!.monthsRemaining}m remaining)`;
  else if (!hasControl) reason = body.isHomeworld ? 'Requires tile ownership or Sphere Leader status' : 'Requires tile ownership';
  else if (!techUnlocked) reason = `Requires ${requiredTechLabel}`;
  else if (!canAfford) reason = 'Insufficient local depot resources';

  return {
    allowed: reason === null,
    isEquatorial,
    hasControl,
    techUnlocked,
    canAfford,
    alreadyExists,
    isConstructing,
    cost,
    requiredTech,
    requiredTechLabel,
    reason,
  };
}

export function buildSpaceElevatorOnTile(
  state: GameState,
  factionId: string,
  bodyId: string,
  cellId: string
): { state: GameState; ok: boolean; reason?: string } {
  const bIdx = state.bodies.findIndex((b) => b.id === bodyId);
  if (bIdx < 0) return { state, ok: false, reason: 'Invalid body' };
  const body = state.bodies[bIdx];
  const cIdx = body.voronoiCells.findIndex((c) => c.id === cellId);
  if (cIdx < 0) return { state, ok: false, reason: 'Invalid tile' };

  const ev = evaluateSpaceElevatorBuild(state, factionId, body, body.voronoiCells[cIdx]);
  if (!ev.allowed) return { state, ok: false, reason: ev.reason ?? 'Cannot build Space Elevator' };

  const working: GameState = {
    ...state,
    factions: state.factions.map((f) => ({ ...f, resources: { ...f.resources } })),
    bodies: state.bodies.map((b, i) => ({
      ...b,
      voronoiCells: b.voronoiCells.map((c, j) =>
        i === bIdx && j === cIdx
          ? {
              ...c,
              localStockpile: c.localStockpile ? { ...c.localStockpile } : undefined,
              spaceElevatorConstruction: {
                item: 'space_elevator',
                factionId,
                monthsRemaining: DISTRICTS.space_elevator.buildMonths,
                totalMonths: DISTRICTS.space_elevator.buildMonths,
              },
            }
          : c.localStockpile
            ? { ...c, localStockpile: { ...c.localStockpile } }
            : c
      ),
    })),
  };

  syncExternalFactionResourceDeltaToHomeworld(working, factionId);
  const wBody = working.bodies[bIdx];
  const wCell = wBody.voronoiCells[cIdx];
  const payTarget =
    wCell.ownerFactionId === factionId
      ? { body: wBody, cell: wCell }
      : getHomeworldPrimaryDepotCell(working, factionId);
  if (!payTarget || !canAffordAtTile(working, payTarget.body, payTarget.cell, factionId, ev.cost)) {
    return { state, ok: false, reason: 'Insufficient local depot resources' };
  }
  spendResourcesAtTile(working, payTarget.body, payTarget.cell, factionId, ev.cost);
  invalidatePlanetLogisticsCache(bodyId);
  return { state: working, ok: true };
}

export interface EarthStarvationItem {
  resource: GameResourceKey;
  label: string;
  stock: number;
  netMonthly: number;
  monthsRemaining: number | null;
  level: 'low' | 'starving';
}

export interface EarthStarvationStatus {
  warningLevel: 'ok' | 'low' | 'starving';
  starvingResources: EarthStarvationItem[];
  summary: string | null;
}

const STARVATION_WATCH_KEYS: readonly GameResourceKey[] = [
  'lanthanides',
  'actinides',
  'nobleGases',
];

export function evaluateEarthStarvationStatus(
  state: GameState,
  factionId: string
): EarthStarvationStatus {
  const faction = state.factions.find((f) => f.id === factionId);
  const home = state.bodies.find((b) => b.id === state.homeworldId);
  if (!faction || !home) {
    return { warningLevel: 'ok', starvingResources: [], summary: null };
  }

  const localStock = computeBodyLocalStockpile(state, factionId, home.id);
  const items: EarthStarvationItem[] = [];
  for (const key of STARVATION_WATCH_KEYS) {
    const stock = localStock[key] ?? 0;
    const net = faction.netFlow[key] ?? 0;
    if (net >= -0.05) continue;
    const monthsRemaining = Math.max(0, Math.round((stock / Math.abs(net)) * 10) / 10);
    if (monthsRemaining <= 2 || stock < 2) {
      items.push({
        resource: key,
        label: RESOURCE_META[key].shortLabel,
        stock,
        netMonthly: net,
        monthsRemaining,
        level: 'starving',
      });
    } else if (monthsRemaining < 8) {
      items.push({
        resource: key,
        label: RESOURCE_META[key].shortLabel,
        stock,
        netMonthly: net,
        monthsRemaining,
        level: 'low',
      });
    }
  }

  if (items.length === 0) {
    return { warningLevel: 'ok', starvingResources: [], summary: null };
  }
  const hasStarving = items.some((i) => i.level === 'starving');
  const worst = items.sort((a, b) => (a.monthsRemaining ?? 99) - (b.monthsRemaining ?? 99))[0];
  return {
    warningLevel: hasStarving ? 'starving' : 'low',
    starvingResources: items,
    summary: hasStarving
      ? `Starving: ${worst.label}`
      : `Low ${worst.label} (${Math.ceil(worst.monthsRemaining ?? 0)}m)`,
  };
}
