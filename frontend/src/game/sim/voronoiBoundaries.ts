/**
 * Zook Astro: Early Space Age — Spherical Voronoi Tile Boundaries for 3D Surface View
 *
 * Pure headless TypeScript (zero React, zero DOM, zero Three.js).
 * Computes exact spherical Voronoi cell polygons via Sutherland-Hodgman half-space
 * clipping (`dot(p, normalize(c.dir - other.dir)) >= 0`) around the active tile's
 * 1-ring and 2-ring neighbors, subdivides edges along great-circle arcs, and emits
 * deduplicated `RoadSegment[]` markers rendered as surveyor boundaries on terrain & water.
 */

import { clamp } from '../../core/math/mathUtils';
import {
  ROAD_TYPE_TILE_BORDER,
  ROAD_TYPE_TILE_BORDER_ACTIVE,
  type RoadSegment,
} from '../../core/rendering/webgpu/planetGen/planetCityField';
import { compressSurfaceRadiusM } from '../../core/rendering/webgpu/planetGen/terrainFloatingOrigin';
import type { VoronoiCell, WorldBody } from './types';

type V3 = [number, number, number];

function dot3(a: readonly number[], b: readonly number[]): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

function cross3(a: readonly number[], b: readonly number[]): V3 {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}

function norm3(a: readonly number[]): V3 {
  const len = Math.hypot(a[0], a[1], a[2]);
  if (len < 1e-12) return [0, 1, 0];
  return [a[0] / len, a[1] / len, a[2] / len];
}

function cellDir(cell: Pick<VoronoiCell, 'dir' | 'localDir'>): V3 {
  const d = cell.localDir ?? cell.dir;
  return norm3(d);
}

/** Builds a tangent-plane square cap on the unit sphere around `center` for clipping. */
function buildInitialCapPolygon(center: V3, halfSpanRad = 1.05): V3[] {
  const ref: V3 = Math.abs(center[1]) > 0.85 ? [1, 0, 0] : [0, 1, 0];
  const east = norm3(cross3(ref, center));
  const north = norm3(cross3(center, east));
  const s = Math.tan(Math.min(1.15, halfSpanRad));
  return [
    norm3([center[0] - east[0] * s - north[0] * s, center[1] - east[1] * s - north[1] * s, center[2] - east[2] * s - north[2] * s]),
    norm3([center[0] + east[0] * s - north[0] * s, center[1] + east[1] * s - north[1] * s, center[2] + east[2] * s - north[2] * s]),
    norm3([center[0] + east[0] * s + north[0] * s, center[1] + east[1] * s + north[1] * s, center[2] + east[2] * s + north[2] * s]),
    norm3([center[0] - east[0] * s + north[0] * s, center[1] - east[1] * s + north[1] * s, center[2] - east[2] * s + north[2] * s]),
  ];
}

/** Sutherland-Hodgman clip of a spherical polygon against half-space `dot(p, normal) >= 0`. */
function clipPolygonHalfSpace(poly: V3[], normal: V3): V3[] {
  const n = poly.length;
  if (n === 0) return [];
  const out: V3[] = [];
  for (let i = 0; i < n; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % n];
    const da = dot3(a, normal);
    const db = dot3(b, normal);
    const aIn = da >= -1e-9;
    const bIn = db >= -1e-9;
    if (aIn && bIn) {
      out.push(b);
    } else if (aIn && !bIn) {
      const t = da / Math.max(1e-12, da - db);
      out.push(norm3([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]));
    } else if (!aIn && bIn) {
      const t = da / Math.max(1e-12, da - db);
      out.push(norm3([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]));
      out.push(b);
    }
  }
  return out;
}

/** Quantized undirected edge key for deduplicating shared Voronoi cell edges. */
function makeEdgeKey(a: V3, b: V3): string {
  const q = (v: V3) => `${Math.round(v[0] * 1e4)},${Math.round(v[1] * 1e4)},${Math.round(v[2] * 1e4)}`;
  const ka = q(a);
  const kb = q(b);
  return ka < kb ? `${ka}|${kb}` : `${kb}|${ka}`;
}

export function buildVoronoiTileBorderSegments(
  body: Pick<WorldBody, 'voronoiCells' | 'radiusEarth'>,
  activeCell: VoronoiCell,
  opts?: {
    resolvedRadiusM?: number;
    subdivisions?: number;
    maxCells?: number;
  }
): RoadSegment[] {
  const cells = body.voronoiCells;
  if (cells.length < 2) return [];

  const R =
    opts?.resolvedRadiusM ??
    compressSurfaceRadiusM(Math.max(0.2, body.radiusEarth || 1.0) * 6_371_000);
  const subdivisions = Math.max(1, opts?.subdivisions ?? 8);
  const maxCells = Math.max(6, opts?.maxCells ?? 28);

  // Gather activeCell + 1-ring + 2-ring neighbors (capped at maxCells)
  const localIndices: number[] = [];
  const seenIdx = new Set<number>();
  const enqueue = (idx: number) => {
    if (seenIdx.has(idx) || idx < 0 || idx >= cells.length) return;
    seenIdx.add(idx);
    localIndices.push(idx);
  };
  enqueue(activeCell.siteIndex);
  const activeNode = cells[activeCell.siteIndex];
  const ring1 = activeNode?.neighbors ?? activeCell.neighbors ?? [];
  for (const n1 of ring1) enqueue(n1);
  for (const n1 of ring1) {
    if (localIndices.length >= maxCells) break;
    const nCell = cells[n1];
    if (!nCell) continue;
    for (const n2 of nCell.neighbors ?? []) {
      if (localIndices.length >= maxCells) break;
      enqueue(n2);
    }
  }
  // Fallback: if graph neighbor metadata is sparse, add nearest cells by dot product
  if (localIndices.length < Math.min(cells.length, 10)) {
    const aDir = cellDir(activeCell);
    const ranked = cells
      .map((c, idx) => ({ idx, dot: dot3(aDir, cellDir(c)) }))
      .sort((x, y) => y.dot - x.dot);
    for (const entry of ranked) {
      if (localIndices.length >= maxCells) break;
      enqueue(entry.idx);
    }
  }

  const dirs = cells.map((c) => cellDir(c));
  const activeHalfW = Math.max(0.00018, Math.min(0.0012, 16 / Math.max(1000, R)));
  const neighborHalfW = Math.max(0.00012, Math.min(0.0008, 10 / Math.max(1000, R)));

  const edgeMap = new Map<string, { a: V3; b: V3; isActive: boolean }>();

  for (const cIdx of localIndices) {
    const c = cells[cIdx];
    if (!c) continue;
    const cD = dirs[cIdx];

    // Clip against nearest candidate cells on the unit sphere (same-body Voronoi partition)
    const candidates: Array<{ idx: number; dot: number }> = [];
    for (let j = 0; j < cells.length; j++) {
      if (j === cIdx) continue;
      candidates.push({ idx: j, dot: dot3(cD, dirs[j]) });
    }
    candidates.sort((x, y) => y.dot - x.dot);
    const clipCount = Math.min(candidates.length, 24);

    let poly = buildInitialCapPolygon(cD, 1.05);
    for (let k = 0; k < clipCount; k++) {
      const oD = dirs[candidates[k].idx];
      const diff: V3 = [cD[0] - oD[0], cD[1] - oD[1], cD[2] - oD[2]];
      const dLen = Math.hypot(diff[0], diff[1], diff[2]);
      if (dLen < 1e-7) continue;
      poly = clipPolygonHalfSpace(poly, [diff[0] / dLen, diff[1] / dLen, diff[2] / dLen]);
      if (poly.length < 3) break;
    }
    if (poly.length < 3) continue;

    const isActiveCell = c.id === activeCell.id;
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i];
      const b = poly[(i + 1) % poly.length];
      if (Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) < 1e-5) continue;
      const key = makeEdgeKey(a, b);
      const prev = edgeMap.get(key);
      if (prev) {
        if (isActiveCell) prev.isActive = true;
      } else {
        edgeMap.set(key, { a, b, isActive: isActiveCell });
      }
    }
  }

  // Emit active borders last so active priority wins if packed near cap
  const orderedEdges = Array.from(edgeMap.values()).sort(
    (x, y) => Number(x.isActive) - Number(y.isActive)
  );
  const out: RoadSegment[] = [];
  for (const edge of orderedEdges) {
    const hw = edge.isActive ? activeHalfW : neighborHalfW;
    const rt = edge.isActive ? ROAD_TYPE_TILE_BORDER_ACTIVE : ROAD_TYPE_TILE_BORDER;
    let prev = edge.a;
    for (let s = 1; s <= subdivisions; s++) {
      const t = s / subdivisions;
      const cur: V3 = norm3([
        edge.a[0] + (edge.b[0] - edge.a[0]) * t,
        edge.a[1] + (edge.b[1] - edge.a[1]) * t,
        edge.a[2] + (edge.b[2] - edge.a[2]) * t,
      ]);
      out.push({
        a: prev,
        b: cur,
        widthRad: hw,
        roadType: rt,
      });
      prev = cur;
    }
  }

  return out;
}

/**
 * Finds the Voronoi tile containing `dir` using exact unit-sphere dot product with
 * gentle hysteresis so panning along a shared border never flickers between tiles.
 */
export function findVoronoiCellAtUnitDir(
  cells: readonly VoronoiCell[],
  dir: readonly [number, number, number],
  currentCell?: VoronoiCell | null,
  hysteresisDot = 0.0008
): VoronoiCell | null {
  if (cells.length === 0) return null;
  const p = norm3(dir);

  let best: VoronoiCell | null = null;
  let bestDot = -Infinity;
  let currentDot = -Infinity;

  for (let i = 0; i < cells.length; i++) {
    const c = cells[i];
    const d = cellDir(c);
    const val = clamp(dot3(p, d), -1, 1);
    if (currentCell && c.id === currentCell.id) {
      currentDot = val;
    }
    if (val > bestDot) {
      bestDot = val;
      best = c;
    }
  }

  if (currentCell && best && best.id !== currentCell.id && currentDot > -Infinity) {
    if (bestDot - currentDot <= hysteresisDot) {
      return currentCell;
    }
  }
  return best;
}
