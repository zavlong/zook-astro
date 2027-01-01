/**
 * Zook Astro: Early Space Age — Tile Claim Reachability Rules
 *
 * A faction may claim an unclaimed land tile on a body if and only if:
 *   1. Foothold: the faction owns NO land tiles on that body yet (initial space landing).
 *   2. Adjacent: the tile shares a border (or continental isthmus bridge) with an owned tile.
 *   3. Sea-only: the tile is NOT reachable from any owned tile via land borders,
 *      the body has ocean, the faction owns at least one coastal tile, and the
 *      target tile is coastal (or sits on a tiny landmass with zero coastal tiles).
 */

import { evaluateAirlessTileThermal, isAirlessBody } from './habitabilityRules';
import type { TechId, VoronoiCell, WorldBody } from './types';

export const EXTREME_HABITATS_TECH: TechId = 'extreme_habitats';

export function hasExtremeHabitats(unlockedTechs?: readonly TechId[]): boolean {
  return Boolean(unlockedTechs?.includes(EXTREME_HABITATS_TECH));
}

export interface TileClaimReachability {
  allowed: boolean;
  mode: 'foothold' | 'adjacent' | 'sea_only' | 'blocked';
  reason?: string;
}

function getLandComponent(
  cells: readonly VoronoiCell[],
  startIndex: number
): Set<number> {
  const visited = new Set<number>([startIndex]);
  const queue: number[] = [startIndex];
  while (queue.length > 0) {
    const idx = queue.shift()!;
    const node = cells[idx];
    if (!node) continue;
    for (const nIdx of node.neighbors) {
      if (visited.has(nIdx)) continue;
      const n = cells[nIdx];
      if (!n || n.isOcean) continue;
      visited.add(nIdx);
      queue.push(nIdx);
    }
  }
  return visited;
}

export function evaluateTileClaimReachability(
  body: WorldBody,
  cell: VoronoiCell,
  factionId: string,
  unlockedTechs: readonly TechId[] = [],
  homeTempK = 288
): TileClaimReachability {
  const canExtreme = hasExtremeHabitats(unlockedTechs);
  if (cell.isOcean && !canExtreme) {
    return { allowed: false, mode: 'blocked', reason: 'Requires Marine & Polar Habitats tech' };
  }
  if (cell.ownerFactionId !== null) {
    return { allowed: false, mode: 'blocked', reason: 'Tile is already claimed' };
  }
  if (body.isHomeworld && cell.isUnalignedSovereign) {
    return {
      allowed: false,
      mode: 'blocked',
      reason: 'Sovereign Earth nation — build Sphere of Influence to access or annex',
    };
  }
  if (!cell.isOcean && isAirlessBody(body)) {
    const thermal = evaluateAirlessTileThermal(cell, body, homeTempK, unlockedTechs);
    if (!thermal.unlocked) {
      return {
        allowed: false,
        mode: 'blocked',
        reason: thermal.lockReason ?? 'Requires thermal shielding tech',
      };
    }
  }

  const cells = body.voronoiCells;
  const ownedTiles = cells.filter((c) => c.ownerFactionId === factionId && (canExtreme || !c.isOcean));
  if (ownedTiles.length === 0) {
    return { allowed: true, mode: 'foothold' };
  }

  // 1. Direct border adjacency (including ocean/coastal borders once Marine & Polar Habitats is unlocked)
  const isAdjacent = ownedTiles.some(
    (o) => o.neighbors.includes(cell.siteIndex) || cell.neighbors.includes(o.siteIndex)
  );
  if (isAdjacent) {
    return { allowed: true, mode: 'adjacent' };
  }

  // If targeting an ocean tile with extreme habitats, allow claiming from any coastal or ocean holding
  if (cell.isOcean && canExtreme) {
    const hasMarineAccess = ownedTiles.some((c) => c.isCoastal || c.isOcean);
    return hasMarineAccess
      ? { allowed: true, mode: 'sea_only' }
      : { allowed: false, mode: 'blocked', reason: 'Requires a coastal or ocean tile first' };
  }

  // 2. Check if target is reachable from any owned tile purely over land
  const landReachable = new Set<number>();
  const queue: number[] = [];
  for (const o of ownedTiles) {
    if (!o.isOcean && !landReachable.has(o.siteIndex)) {
      landReachable.add(o.siteIndex);
      queue.push(o.siteIndex);
    }
  }
  while (queue.length > 0) {
    const idx = queue.shift()!;
    const node = cells[idx];
    if (!node) continue;
    for (const nIdx of node.neighbors) {
      if (landReachable.has(nIdx)) continue;
      const n = cells[nIdx];
      if (!n || n.isOcean) continue;
      landReachable.add(nIdx);
      queue.push(nIdx);
    }
  }

  if (landReachable.has(cell.siteIndex)) {
    return {
      allowed: false,
      mode: 'blocked',
      reason: 'Must claim an adjacent land tile first',
    };
  }

  // 3. Not reachable by land -> check sea-only reachability
  const bodyHasOcean = cells.some((c) => c.isOcean);
  if (!bodyHasOcean) {
    return {
      allowed: false,
      mode: 'blocked',
      reason: 'Must be adjacent to your territory',
    };
  }

  const factionHasCoast = ownedTiles.some((c) => c.isCoastal || c.isOcean);
  if (!factionHasCoast) {
    return {
      allowed: false,
      mode: 'blocked',
      reason: 'Requires a coastal tile to reach by sea',
    };
  }

  if (!cell.isCoastal) {
    // Safety fallback for tiny disconnected procedural landmasses with zero coastal flags
    const targetComp = getLandComponent(cells, cell.siteIndex);
    let compHasCoast = false;
    for (const idx of targetComp) {
      if (cells[idx]?.isCoastal) {
        compHasCoast = true;
        break;
      }
    }
    if (compHasCoast) {
      return {
        allowed: false,
        mode: 'blocked',
        reason: 'Must claim a coastal tile on this landmass first',
      };
    }
  }

  return { allowed: true, mode: 'sea_only' };
}

export function getClaimableCellsForFaction(
  body: WorldBody,
  factionId: string,
  unlockedTechs: readonly TechId[] = [],
  homeTempK = 288
): VoronoiCell[] {
  const canExtreme = hasExtremeHabitats(unlockedTechs);
  return body.voronoiCells.filter(
    (c) =>
      (canExtreme || !c.isOcean) &&
      !c.ownerFactionId &&
      !c.construction &&
      evaluateTileClaimReachability(body, c, factionId, unlockedTechs, homeTempK).allowed
  );
}
