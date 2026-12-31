/**
 * Zook Astro: Early Space Age — Deterministic 2D Voronoi Colony Generator
 *
 * Pure CPU module (zero DOM, zero React, zero Three.js).
 * Generates organic irregular Voronoi cells anchored to seeded city sites
 * (never square or hex grids) via Sutherland-Hodgman half-plane clipping
 * with 2 iterations of Lloyd relaxation.
 */

import { PRNG, seedFromId } from '../../core/generation/prng';
import { clamp } from '../../core/math/mathUtils';
import type { DepositResourceKey, GameResourceKey, VoronoiCell } from './types';

const SITE_ONSETS = [
  'Al', 'Ar', 'Av', 'Bel', 'Cal', 'Cor', 'Cy', 'Del', 'Dor', 'El',
  'Fal', 'Gal', 'Hel', 'Ka', 'Kel', 'Kor', 'Ly', 'Mar', 'Mer', 'Mir',
  'Na', 'Ner', 'Nov', 'Or', 'Pal', 'Per', 'Rav', 'Sel', 'Ser', 'Sol',
  'Tal', 'Tar', 'Thal', 'Tor', 'Val', 'Ver', 'Ves', 'Vor', 'Zen', 'Zeph',
];
const SITE_CORES = [
  'a', 'an', 'ar', 'e', 'el', 'en', 'er', 'i', 'il', 'in', 'o', 'on', 'or', 'ul', 'ra', 're', 'la', 'na', 'sa', 'ta',
];
const SITE_ENDS = ['a', 'an', 'ar', 'ea', 'el', 'en', 'er', 'ia', 'is', 'on', 'or', 'os', 'ra', 'um', 'us', 'th', 'va'];
const OPEN_SUFFIXES = ['', '', ' Prime', ' Landing', ' Haven', ' Reach', ' Hold', ' Crossing', ' Spire', ' Bay', ' Gate'];
const DOMED_SUFFIXES = [' Dome', ' Citadel', ' Arcology', ' Enclave', ' Outpost', ' Landing', ' Haven', ' Vault'];

function generateSiteName(rng: PRNG, isDomed: boolean, usedNames: Set<string>): string {
  const suffixes = isDomed ? DOMED_SUFFIXES : OPEN_SUFFIXES;
  for (let attempt = 0; attempt < 24; attempt++) {
    const onset = SITE_ONSETS[Math.floor(rng.next() * SITE_ONSETS.length)];
    const mid = rng.next() < 0.72 ? SITE_CORES[Math.floor(rng.next() * SITE_CORES.length)] : '';
    const end = SITE_ENDS[Math.floor(rng.next() * SITE_ENDS.length)];
    const suffix = suffixes[Math.floor(rng.next() * suffixes.length)];
    const stem = `${onset}${mid}${end}`.replace(/([aeiou])\1/gi, '$1');
    const candidate = `${stem}${suffix}`.trim();
    if (!usedNames.has(candidate)) {
      usedNames.add(candidate);
      return candidate;
    }
  }
  const fallback = `Site ${usedNames.size + 1}`;
  usedNames.add(fallback);
  return fallback;
}

interface Vec2 {
  x: number;
  y: number;
}

export interface VoronoiBodyInput {
  id: string;
  name: string;
  kind: 'planet' | 'moon' | 'belt_dwarf';
  surfaceTempK: number;
  pressureBar: number;
  rockFrac: number;
  iceFrac: number;
  gasFrac: number;
  densityGcm3: number;
  isHomeworld: boolean;
  isMolten: boolean;
  isGasOrIceGiant: boolean;
  depositRichness: Record<DepositResourceKey, number>;
}

const EPS = 1e-6;

/**
 * Matches SurfaceGlobe3D's exact unit-sphere coordinate frame:
 *   x = cos(lat) * sin(lon), y = sin(lat), z = cos(lat) * cos(lon)
 */
export function latLonToUnitDir(latDeg: number, lonDeg: number): [number, number, number] {
  const latRad = (latDeg * Math.PI) / 180;
  const lonRad = (lonDeg * Math.PI) / 180;
  const cosLat = Math.cos(latRad);
  return [
    cosLat * Math.sin(lonRad),
    Math.sin(latRad),
    cosLat * Math.cos(lonRad),
  ];
}

/**
 * Exact spherical Voronoi lookup: returns the cell whose anchor direction maximizes dot(p, dir).
 */
export function findVoronoiCellAtLatLon(
  cells: readonly VoronoiCell[],
  latDeg: number,
  lonDeg: number
): VoronoiCell | null {
  if (cells.length === 0) return null;
  const [px, py, pz] = latLonToUnitDir(latDeg, lonDeg);
  let best = cells[0];
  let bestDot = -Infinity;
  for (let i = 0; i < cells.length; i++) {
    const c = cells[i];
    const dot = px * c.dir[0] + py * c.dir[1] + pz * c.dir[2];
    if (dot > bestDot) {
      bestDot = dot;
      best = c;
    }
  }
  return best;
}

function computeSphericalNeighbors(dirs: readonly [number, number, number][]): number[][] {
  const count = dirs.length;
  const adjSets: Set<number>[] = Array.from({ length: count }, () => new Set<number>());
  const W = 180;
  const H = 90;
  const grid = new Int16Array(W * H);

  for (let row = 0; row < H; row++) {
    const latDeg = 90 - ((row + 0.5) / H) * 180;
    for (let col = 0; col < W; col++) {
      const lonDeg = ((col + 0.5) / W) * 360 - 180;
      const [px, py, pz] = latLonToUnitDir(latDeg, lonDeg);
      let bestIdx = 0;
      let bestDot = -Infinity;
      for (let i = 0; i < count; i++) {
        const d = dirs[i];
        const dot = px * d[0] + py * d[1] + pz * d[2];
        if (dot > bestDot) {
          bestDot = dot;
          bestIdx = i;
        }
      }
      grid[row * W + col] = bestIdx;
    }
  }

  for (let row = 0; row < H; row++) {
    for (let col = 0; col < W; col++) {
      const a = grid[row * W + col];
      const right = grid[row * W + ((col + 1) % W)];
      if (a !== right) {
        adjSets[a].add(right);
        adjSets[right].add(a);
      }
      if (row + 1 < H) {
        const down = grid[(row + 1) * W + col];
        if (a !== down) {
          adjSets[a].add(down);
          adjSets[down].add(a);
        }
      }
    }
  }

  return adjSets.map((s) => Array.from(s).sort((a, b) => a - b));
}

/** Clip a convex polygon against the half-plane (p - mid) · normal <= 0. */
function clipPolygonHalfPlane(
  poly: Vec2[],
  mid: Vec2,
  nx: number,
  ny: number
): Vec2[] {
  if (poly.length === 0) return [];
  const out: Vec2[] = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    const da = (a.x - mid.x) * nx + (a.y - mid.y) * ny;
    const db = (b.x - mid.x) * nx + (b.y - mid.y) * ny;
    const aIn = da <= EPS;
    const bIn = db <= EPS;

    if (aIn && bIn) {
      out.push(b);
    } else if (aIn && !bIn) {
      const denom = da - db;
      if (Math.abs(denom) > EPS) {
        const t = da / denom;
        out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
      }
    } else if (!aIn && bIn) {
      const denom = da - db;
      if (Math.abs(denom) > EPS) {
        const t = da / denom;
        out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
      }
      out.push(b);
    }
  }
  return out;
}

function polygonCentroid(poly: Vec2[]): Vec2 {
  if (poly.length < 3) return { x: 0.5, y: 0.5 };
  let area2 = 0;
  let cx = 0;
  let cy = 0;
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i];
    const q = poly[(i + 1) % poly.length];
    const cross = p.x * q.y - q.x * p.y;
    area2 += cross;
    cx += (p.x + q.x) * cross;
    cy += (p.y + q.y) * cross;
  }
  if (Math.abs(area2) < EPS) {
    const sx = poly.reduce((acc, p) => acc + p.x, 0) / poly.length;
    const sy = poly.reduce((acc, p) => acc + p.y, 0) / poly.length;
    return { x: clamp(sx, 0.06, 0.94), y: clamp(sy, 0.06, 0.94) };
  }
  return {
    x: clamp(cx / (3 * area2), 0.06, 0.94),
    y: clamp(cy / (3 * area2), 0.06, 0.94),
  };
}

function computeVoronoiPolygons(sites: Vec2[]): Vec2[][] {
  const unitSquare: Vec2[] = [
    { x: 0, y: 0 },
    { x: 1, y: 0 },
    { x: 1, y: 1 },
    { x: 0, y: 1 },
  ];

  return sites.map((si, i) => {
    let poly = unitSquare;
    for (let j = 0; j < sites.length; j++) {
      if (i === j) continue;
      const sj = sites[j];
      const mid = { x: (si.x + sj.x) * 0.5, y: (si.y + sj.y) * 0.5 };
      const nx = sj.x - si.x;
      const ny = sj.y - si.y;
      poly = clipPolygonHalfPlane(poly, mid, nx, ny);
      if (poly.length < 3) break;
    }
    return poly;
  });
}

function shareEdge(a: Vec2[], b: Vec2[]): boolean {
  let sharedVerts = 0;
  for (let i = 0; i < a.length; i++) {
    for (let j = 0; j < b.length; j++) {
      const dx = a[i].x - b[j].x;
      const dy = a[i].y - b[j].y;
      if (dx * dx + dy * dy < 1e-4) {
        sharedVerts++;
        if (sharedVerts >= 2) return true;
        break;
      }
    }
  }
  return false;
}

function pickBiome(body: VoronoiBodyInput, climateTempK: number, roll: number): string {
  if (body.isHomeworld) {
    if (climateTempK < 256) return 'Boreal Tundra';
    if (climateTempK < 276) return 'Temperate Highlands';
    if (climateTempK < 296) return roll < 0.45 ? 'Fertile Basin' : 'Coastal Plain';
    return roll < 0.5 ? 'Arid Plateau' : 'Equatorial Belt';
  }
  if (body.isMolten) return 'Volcanic Basalt';
  if (body.iceFrac >= 0.45 || climateTempK < 130) return 'Cryo-Glacial Shelf';
  if (body.pressureBar < 0.02) {
    return roll < 0.35 ? 'Polar Crater Rim' : 'Regolith Mare';
  }
  if (body.pressureBar < 0.2) {
    return roll < 0.4 ? 'Rust Canyon' : 'Dusty Plains';
  }
  return roll < 0.5 ? 'Cryo-Hydrocarbon Dune' : 'Highland Ridge';
}

function pickBonusResource(
  body: VoronoiBodyInput,
  biome: string,
  roll: number
): { bonusResource: GameResourceKey | null; bonusMultiplier: number } {
  if (roll < 0.32) return { bonusResource: null, bonusMultiplier: 1.0 };

  if (body.isHomeworld) {
    const pool: GameResourceKey[] = ['lanthanides', 'metals', 'organics', 'silicates', 'actinides', 'energy'];
    const res = pool[Math.floor(((roll - 0.32) / 0.68) * pool.length) % pool.length];
    return { bonusResource: res, bonusMultiplier: res === 'lanthanides' || res === 'actinides' ? 1.5 : 1.3 };
  }

  if (biome.includes('Polar') || biome.includes('Cryo-Glacial')) {
    return { bonusResource: roll > 0.72 ? 'ice' : 'nobleGases', bonusMultiplier: 1.5 };
  }

  const candidates: DepositResourceKey[] = [
    'ice',
    'metals',
    'silicates',
    'gas',
    'organics',
    'actinides',
    'lanthanides',
    'nobleGases',
  ];
  let best: DepositResourceKey = 'metals';
  let bestWeight = -1;
  for (const key of candidates) {
    const score = (body.depositRichness[key] ?? 0) * (0.6 + ((roll * 13.37 + key.length * 0.17) % 1) * 0.8);
    if (score > bestWeight) {
      bestWeight = score;
      best = key;
    }
  }
  return { bonusResource: best, bonusMultiplier: 1.4 };
}

export function generateVoronoiCellsForBody(
  body: VoronoiBodyInput,
  worldSeed: number,
  cellCount?: number
): VoronoiCell[] {
  const count = cellCount ?? (body.isHomeworld ? 16 : body.kind === 'belt_dwarf' ? 10 : 12);
  const seed = seedFromId(`${worldSeed}:${body.id}:voronoi`);
  const rng = new PRNG(seed);

  let sites: Vec2[] = [];
  for (let i = 0; i < count; i++) {
    // Rejection-sampled minimum spacing keeps organic clusters without degenerate slivers.
    let x = 0.08 + rng.next() * 0.84;
    let y = 0.08 + rng.next() * 0.84;
    for (let attempt = 0; attempt < 24; attempt++) {
      const cx = 0.08 + rng.next() * 0.84;
      const cy = 0.08 + rng.next() * 0.84;
      const tooClose = sites.some((s) => (s.x - cx) ** 2 + (s.y - cy) ** 2 < 0.024);
      x = cx;
      y = cy;
      if (!tooClose) break;
    }
    sites.push({ x, y });
  }

  // 2 iterations of Lloyd relaxation for readable, still-irregular Voronoi cells.
  let polygons = computeVoronoiPolygons(sites);
  for (let iter = 0; iter < 2; iter++) {
    sites = polygons.map(polygonCentroid);
    polygons = computeVoronoiPolygons(sites);
  }

  const neighborsByIndex: number[][] = Array.from({ length: count }, () => []);
  for (let i = 0; i < count; i++) {
    for (let j = i + 1; j < count; j++) {
      if (shareEdge(polygons[i], polygons[j])) {
        neighborsByIndex[i].push(j);
        neighborsByIndex[j].push(i);
      }
    }
  }

  const usedNames = new Set<string>();
  const goldenAngle = Math.PI * (3 - Math.sqrt(5));
  const latLonList: Array<{ lat: number; lon: number; dir: [number, number, number] }> = sites.map(
    (_site, idx) => {
      // Fibonacci-jittered spherical anchors for even globe coverage without polar pinching.
      const baseY = 1 - ((idx + 0.5) / count) * 2; // +1..-1
      const sinLat = clamp(baseY * 0.88 + (rng.next() - 0.5) * 0.14, -0.92, 0.92);
      const lat = Math.round(((Math.asin(sinLat) * 180) / Math.PI) * 100) / 100;
      const baseLonRad = idx * goldenAngle + (rng.next() - 0.5) * 0.42;
      const wrappedLonDeg = ((((baseLonRad * 180) / Math.PI) + 180) % 360 + 360) % 360 - 180;
      const lon = Math.round(wrappedLonDeg * 100) / 100;
      return { lat, lon, dir: latLonToUnitDir(lat, lon) };
    }
  );
  const sphericalNeighbors = computeSphericalNeighbors(latLonList.map((p) => p.dir));

  return sites.map((site, idx) => {
    const spherePos = latLonList[idx];
    // Latitude climate variation around mean surface temperature.
    const latOffset = Math.abs(spherePos.lat) / 90; // 0 equator .. 1 poles
    const climateSwing = body.isHomeworld ? 52 : body.pressureBar > 0.5 ? 36 : 70;
    const climateTempK = Math.round(body.surfaceTempK + (0.45 - latOffset) * climateSwing);
    const biomeRoll = rng.next();
    const bonusRoll = rng.next();
    const biome = pickBiome(body, climateTempK, biomeRoll);
    const { bonusResource, bonusMultiplier } = pickBonusResource(body, biome, bonusRoll);

    const name = generateSiteName(rng, !body.isHomeworld || body.pressureBar < 0.25, usedNames);

    const poly: [number, number][] = polygons[idx].map((p) => [
      Math.round(p.x * 10000) / 10000,
      Math.round(p.y * 10000) / 10000,
    ]);

    return {
      id: `${body.id}-cell-${idx}`,
      siteIndex: idx,
      name,
      x: Math.round(site.x * 10000) / 10000,
      y: Math.round(site.y * 10000) / 10000,
      lat: spherePos.lat,
      lon: spherePos.lon,
      dir: spherePos.dir,
      polygon: poly,
      neighbors: sphericalNeighbors[idx] ?? neighborsByIndex[idx],
      climateTempK,
      biome,
      bonusResource,
      bonusMultiplier,
      ownerFactionId: null,
      district: null,
      construction: null,
    };
  });
}

/**
 * Finds the nearest unoccupied Voronoi tile with no active construction.
 * Used for WEGO Voronoi Tile Overflow: runner-up orders slide smoothly instead of failing.
 * Uses BFS over shared-edge neighbors with Euclidean centroid distance tie-break.
 */
export function findNearestValidEmptyCell(
  cells: VoronoiCell[],
  startCellId: string
): VoronoiCell | null {
  const start = cells.find((c) => c.id === startCellId);
  if (!start) return null;

  const isEmpty = (c: VoronoiCell) => c.ownerFactionId === null && c.district === null && c.construction === null;
  if (isEmpty(start)) return start;

  const visited = new Set<number>([start.siteIndex]);
  const queue: number[] = [start.siteIndex];

  while (queue.length > 0) {
    const levelSize = queue.length;
    const candidates: VoronoiCell[] = [];
    for (let i = 0; i < levelSize; i++) {
      const idx = queue.shift()!;
      const node = cells[idx];
      if (!node) continue;
      for (const nIdx of node.neighbors) {
        if (visited.has(nIdx)) continue;
        visited.add(nIdx);
        const neighbor = cells[nIdx];
        if (!neighbor) continue;
        if (isEmpty(neighbor)) {
          candidates.push(neighbor);
        } else {
          queue.push(nIdx);
        }
      }
    }
    if (candidates.length > 0) {
      candidates.sort((a, b) => {
        const da = (a.x - start.x) ** 2 + (a.y - start.y) ** 2;
        const db = (b.x - start.x) ** 2 + (b.y - start.y) ** 2;
        return da !== db ? da - db : a.siteIndex - b.siteIndex;
      });
      return candidates[0];
    }
  }

  // Fallback for disconnected graphs: closest empty cell by Euclidean distance.
  const remaining = cells.filter(isEmpty);
  if (remaining.length === 0) return null;
  remaining.sort((a, b) => {
    const da = (a.x - start.x) ** 2 + (a.y - start.y) ** 2;
    const db = (b.x - start.x) ** 2 + (b.y - start.y) ** 2;
    return da !== db ? da - db : a.siteIndex - b.siteIndex;
  });
  return remaining[0];
}
