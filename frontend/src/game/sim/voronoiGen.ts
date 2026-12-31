/**
 * Zook Astro: Early Space Age — Deterministic Spherical Voronoi Colony Generator
 *
 * Pure CPU module (zero DOM, zero React, zero Three.js).
 * Generates organic, high-density, coastline-separated spherical Voronoi cells
 * anchored to seeded city and oceanic basin sites (never square or hex grids).
 */

import { PRNG, seedFromId } from '../../core/generation/prng';
import { clamp } from '../../core/math/mathUtils';
import { isEarthLandAtLatLon } from './earthLandMask';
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
const OCEAN_SUFFIXES = [' Basin', ' Trench', ' Shelf', ' Deep', ' Current', ' Reach'];

function generateSiteName(
  rng: PRNG,
  mode: 'open' | 'domed' | 'ocean',
  usedNames: Set<string>
): string {
  const suffixes = mode === 'ocean' ? OCEAN_SUFFIXES : mode === 'domed' ? DOMED_SUFFIXES : OPEN_SUFFIXES;
  for (let attempt = 0; attempt < 32; attempt++) {
    const onset = SITE_ONSETS[Math.floor(rng.next() * SITE_ONSETS.length)];
    const mid = rng.next() < 0.74 ? SITE_CORES[Math.floor(rng.next() * SITE_CORES.length)] : '';
    const end = SITE_ENDS[Math.floor(rng.next() * SITE_ENDS.length)];
    const suffix = suffixes[Math.floor(rng.next() * suffixes.length)];
    const stem = `${onset}${mid}${end}`.replace(/([aeiou])\1/gi, '$1');
    const candidate = `${stem}${suffix}`.trim();
    if (!usedNames.has(candidate)) {
      usedNames.add(candidate);
      return candidate;
    }
  }
  const fallback = mode === 'ocean' ? `Sector Deep ${usedNames.size + 1}` : `Site ${usedNames.size + 1}`;
  usedNames.add(fallback);
  return fallback;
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

function dot3(a: readonly [number, number, number], b: readonly [number, number, number]): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

/**
 * Exact spherical Voronoi lookup: returns the cell whose anchor direction maximizes dot(p, dir).
 * Optionally restricts matching to `'land'` or `'ocean'` cells for strict coastline separation.
 */
export function findVoronoiCellAtLatLon(
  cells: readonly VoronoiCell[],
  latDeg: number,
  lonDeg: number,
  domain: 'land' | 'ocean' | 'any' = 'any'
): VoronoiCell | null {
  if (cells.length === 0) return null;
  const [px, py, pz] = latLonToUnitDir(latDeg, lonDeg);

  let best: VoronoiCell | null = null;
  let bestDot = -Infinity;
  for (let i = 0; i < cells.length; i++) {
    const c = cells[i];
    if (domain === 'land' && c.isOcean) continue;
    if (domain === 'ocean' && !c.isOcean) continue;
    const dot = px * c.dir[0] + py * c.dir[1] + pz * c.dir[2];
    if (dot > bestDot) {
      bestDot = dot;
      best = c;
    }
  }

  if (best) return best;
  // Fallback to unrestricted search if the requested domain has no cells on this body.
  return domain === 'any' ? null : findVoronoiCellAtLatLon(cells, latDeg, lonDeg, 'any');
}

function computeSphericalNeighbors(
  dirs: readonly [number, number, number][],
  isOceans: readonly boolean[],
  hasOcean: boolean
): number[][] {
  const count = dirs.length;
  const adjSets: Set<number>[] = Array.from({ length: count }, () => new Set<number>());
  const W = 180;
  const H = 90;
  const grid = new Int16Array(W * H);

  for (let row = 0; row < H; row++) {
    const latDeg = 90 - ((row + 0.5) / H) * 180;
    for (let col = 0; col < W; col++) {
      const lonDeg = ((col + 0.5) / W) * 360 - 180;
      const sampleIsOcean = hasOcean ? !isEarthLandAtLatLon(latDeg, lonDeg) : false;
      const [px, py, pz] = latLonToUnitDir(latDeg, lonDeg);
      let bestIdx = 0;
      let bestDot = -Infinity;
      for (let i = 0; i < count; i++) {
        if (hasOcean && isOceans[i] !== sampleIsOcean) continue;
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
      if (a !== right && (!hasOcean || isOceans[a] === isOceans[right])) {
        adjSets[a].add(right);
        adjSets[right].add(a);
      }
      if (row + 1 < H) {
        const down = grid[(row + 1) * W + col];
        if (a !== down && (!hasOcean || isOceans[a] === isOceans[down])) {
          adjSets[a].add(down);
          adjSets[down].add(a);
        }
      }
    }
  }

  return adjSets.map((s) => Array.from(s).sort((a, b) => a - b));
}

function isInteriorMaskPoint(latDeg: number, lonDeg: number, wantLand: boolean): boolean {
  const step = 1.5;
  return (
    isEarthLandAtLatLon(latDeg + step, lonDeg) === wantLand &&
    isEarthLandAtLatLon(latDeg - step, lonDeg) === wantLand &&
    isEarthLandAtLatLon(latDeg, lonDeg + step) === wantLand &&
    isEarthLandAtLatLon(latDeg, lonDeg - step) === wantLand
  );
}

interface SphereAnchor {
  lat: number;
  lon: number;
  dir: [number, number, number];
  isOcean: boolean;
}

function sampleEarthDomainAnchors(
  rng: PRNG,
  count: number,
  wantOcean: boolean,
  initialMinAngleDeg: number
): SphereAnchor[] {
  const out: SphereAnchor[] = [];
  const maxSinLat = wantOcean ? Math.sin((80 * Math.PI) / 180) : Math.sin((76 * Math.PI) / 180);
  const wantLand = !wantOcean;

  const targetPool = new Array<SphereAnchor>(0);
  let minAngleDeg = initialMinAngleDeg;

  while (out.length < count && minAngleDeg >= 4) {
    const cosMin = Math.cos((minAngleDeg * Math.PI) / 180);
    const maxAttempts = 500;
    let addedInPass = 0;

    for (let attempt = 0; attempt < maxAttempts && out.length < count; attempt++) {
      const sinLat = (rng.next() * 2 - 1) * maxSinLat;
      const lat = Math.round(((Math.asin(clamp(sinLat, -0.99, 0.99)) * 180) / Math.PI) * 100) / 100;
      const lon = Math.round((rng.next() * 360 - 180) * 100) / 100;

      if (isEarthLandAtLatLon(lat, lon) !== wantLand) continue;

      // Prefer points away from immediate shoreline pixels during early attempts.
      const requireInterior = attempt < maxAttempts * 0.6;
      if (requireInterior && !isInteriorMaskPoint(lat, lon, wantLand)) continue;

      const dir = latLonToUnitDir(lat, lon);
      let tooClose = false;
      for (let i = 0; i < out.length; i++) {
        if (dot3(dir, out[i].dir) > cosMin) {
          tooClose = true;
          break;
        }
      }
      if (tooClose) continue;

      out.push({ lat, lon, dir, isOcean: wantOcean });
      addedInPass++;
    }

    if (out.length < count && addedInPass === 0) {
      minAngleDeg -= 2.2;
    } else if (out.length < count) {
      minAngleDeg -= 1.2;
    }
  }

  // Final safety fill without angular threshold if mask region is tight.
  let safety = 0;
  while (out.length < count && safety < 2000) {
    safety++;
    const sinLat = (rng.next() * 2 - 1) * maxSinLat;
    const lat = Math.round(((Math.asin(clamp(sinLat, -0.99, 0.99)) * 180) / Math.PI) * 100) / 100;
    const lon = Math.round((rng.next() * 360 - 180) * 100) / 100;
    if (isEarthLandAtLatLon(lat, lon) !== wantLand) continue;
    targetPool.push({ lat, lon, dir: latLonToUnitDir(lat, lon), isOcean: wantOcean });
    if (targetPool.length > 0) out.push(targetPool.pop()!);
  }

  return out;
}

function pickBiome(
  body: VoronoiBodyInput,
  climateTempK: number,
  latDeg: number,
  isOcean: boolean,
  roll: number
): string {
  if (isOcean) {
    return Math.abs(latDeg) > 62 ? 'Polar Sea' : 'Oceanic Basin';
  }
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
  isOcean: boolean,
  roll: number
): { bonusResource: GameResourceKey | null; bonusMultiplier: number } {
  if (isOcean) {
    if (roll < 0.45) return { bonusResource: null, bonusMultiplier: 1.0 };
    return roll < 0.78
      ? { bonusResource: 'ice', bonusMultiplier: 1.3 }
      : { bonusResource: 'gas', bonusMultiplier: 1.35 };
  }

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
  const defaultCount = body.isHomeworld
    ? 80
    : body.name === 'Mars'
      ? 44
      : body.kind === 'belt_dwarf'
        ? 24
        : 32;
  const count = cellCount ?? defaultCount;
  const seed = seedFromId(`${worldSeed}:${body.id}:voronoi`);
  const rng = new PRNG(seed);

  const hasOcean = body.isHomeworld;
  let anchors: SphereAnchor[];

  if (hasOcean) {
    const landCount = Math.round(count * 0.7); // 56 of 80
    const oceanCount = Math.max(0, count - landCount); // 24 of 80
    const landAnchors = sampleEarthDomainAnchors(rng, landCount, false, 16.5);
    const oceanAnchors = sampleEarthDomainAnchors(rng, oceanCount, true, 30.0);
    anchors = [...landAnchors, ...oceanAnchors];
  } else {
    const goldenAngle = Math.PI * (3 - Math.sqrt(5));
    anchors = Array.from({ length: count }, (_, idx) => {
      const baseY = 1 - ((idx + 0.5) / count) * 2;
      const sinLat = clamp(baseY * 0.9 + (rng.next() - 0.5) * 0.12, -0.94, 0.94);
      const lat = Math.round(((Math.asin(sinLat) * 180) / Math.PI) * 100) / 100;
      const baseLonRad = idx * goldenAngle + (rng.next() - 0.5) * 0.32;
      const wrappedLonDeg = ((((baseLonRad * 180) / Math.PI) + 180) % 360 + 360) % 360 - 180;
      const lon = Math.round(wrappedLonDeg * 100) / 100;
      return { lat, lon, dir: latLonToUnitDir(lat, lon), isOcean: false };
    });
  }

  const sphericalNeighbors = computeSphericalNeighbors(
    anchors.map((a) => a.dir),
    anchors.map((a) => a.isOcean),
    hasOcean
  );

  const usedNames = new Set<string>();
  return anchors.map((anchor, idx) => {
    const latOffset = Math.abs(anchor.lat) / 90;
    const climateSwing = body.isHomeworld ? 52 : body.pressureBar > 0.5 ? 36 : 70;
    const climateTempK = Math.round(body.surfaceTempK + (0.45 - latOffset) * climateSwing);
    const biomeRoll = rng.next();
    const bonusRoll = rng.next();
    const biome = pickBiome(body, climateTempK, anchor.lat, anchor.isOcean, biomeRoll);
    const { bonusResource, bonusMultiplier } = pickBonusResource(body, biome, anchor.isOcean, bonusRoll);
    const nameMode = anchor.isOcean
      ? 'ocean'
      : !body.isHomeworld || body.pressureBar < 0.25
        ? 'domed'
        : 'open';
    const name = generateSiteName(rng, nameMode, usedNames);

    const x = Math.round(((anchor.lon + 180) / 360) * 10000) / 10000;
    const y = Math.round(((90 - anchor.lat) / 180) * 10000) / 10000;

    return {
      id: `${body.id}-cell-${idx}`,
      siteIndex: idx,
      name,
      x,
      y,
      lat: anchor.lat,
      lon: anchor.lon,
      dir: anchor.dir,
      isOcean: anchor.isOcean,
      polygon: [],
      neighbors: sphericalNeighbors[idx] ?? [],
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
 * Finds the nearest unoccupied LAND Voronoi tile with no active construction.
 * Used for WEGO Voronoi Tile Overflow: runner-up orders slide smoothly onto valid land.
 */
export function findNearestValidEmptyCell(
  cells: VoronoiCell[],
  startCellId: string
): VoronoiCell | null {
  const start = cells.find((c) => c.id === startCellId);
  if (!start) return null;

  const isEmptyLand = (c: VoronoiCell) =>
    !c.isOcean && c.ownerFactionId === null && c.district === null && c.construction === null;
  if (isEmptyLand(start)) return start;

  const distSq = (a: VoronoiCell, b: VoronoiCell) => {
    const dot = clamp(dot3(a.dir, b.dir), -1, 1);
    return 1 - dot;
  };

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
        if (isEmptyLand(neighbor)) {
          candidates.push(neighbor);
        } else if (!neighbor.isOcean) {
          queue.push(nIdx);
        }
      }
    }
    if (candidates.length > 0) {
      candidates.sort((a, b) => {
        const da = distSq(a, start);
        const db = distSq(b, start);
        return da !== db ? da - db : a.siteIndex - b.siteIndex;
      });
      return candidates[0];
    }
  }

  // Fallback for disconnected land continents: closest empty land cell by spherical distance.
  const remaining = cells.filter(isEmptyLand);
  if (remaining.length === 0) return null;
  remaining.sort((a, b) => {
    const da = distSq(a, start);
    const db = distSq(b, start);
    return da !== db ? da - db : a.siteIndex - b.siteIndex;
  });
  return remaining[0];
}
