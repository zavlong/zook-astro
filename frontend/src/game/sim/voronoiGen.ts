/**
 * Zook Astro: Early Space Age — Deterministic Spherical Voronoi Colony Generator
 *
 * Pure CPU module (zero DOM, zero React, zero Three.js).
 * - On Earth: exact 82 regional city anchors + 2 polar frontiers + 24 named ocean basins,
 *   island-locked for Tokyo/Osaka (Japan), Jakarta (Indonesia), and Santo Domingo (Caribbean).
 *   Zero syllable-soup naming!
 * - On procedural worlds: habitability-weighted importance sampling (dense smaller cells in
 *   temperate basins/coasts, 1–2 large frontier cells in ice sheets & extreme deserts),
 *   strict climate-derived biome labels, and coastal suffixes ONLY on coastal cells.
 */

import { PRNG, seedFromId } from '../../core/generation/prng';
import { clamp } from '../../core/math/mathUtils';
import {
  EARTH_ANCHOR_CITIES,
  EARTH_OCEAN_BASINS,
  EARTH_POLAR_FRONTIERS,
} from './earthAnchorCities';
import { getEarthLandmassIdAtLatLon, type EarthLandmassId } from './earthLandMask';
import {
  createFieldContext,
  dirToLatLonDeg,
  generateFibonacciCapDirs,
  generateFibonacciSphereDirs,
  integrateTileSurfaceStats,
  normalizeDir3,
  sampleContinuousPlanetField,
  type ContinuousFieldSample,
  type TileDomain,
} from './planetFieldSampler';
import { computeTileResourceDeposits } from './tileTerrainData';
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
const INLAND_SUFFIXES = ['', '', ' Prime', ' Reach', ' Hold', ' Crossing', ' Spire', ' Gate', ' Ridge', ' Basin'];
const COASTAL_SUFFIXES = [' Bay', ' Port', ' Harbor', ' Landing', ' Haven', ' Reach'];
const DOMED_SUFFIXES = [' Dome', ' Citadel', ' Arcology', ' Enclave', ' Outpost', ' Landing', ' Haven', ' Vault'];
const OCEAN_SUFFIXES = [' Basin', ' Trench', ' Shelf', ' Deep', ' Current', ' Reach'];

function generateSiteName(
  rng: PRNG,
  mode: 'open' | 'coastal' | 'domed' | 'ocean',
  usedNames: Set<string>
): string {
  const suffixes =
    mode === 'ocean'
      ? OCEAN_SUFFIXES
      : mode === 'domed'
        ? DOMED_SUFFIXES
        : mode === 'coastal'
          ? COASTAL_SUFFIXES
          : INLAND_SUFFIXES;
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
  gravityG?: number;
  baseHabitability?: number;
  orbitAU?: number;
  gases?: Record<string, number>;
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
 * When given a numeric `landmassId`, strictly restricts matching to that landmass/island so
 * Voronoi cells NEVER cross major straits, seas, or continental lines (e.g., Red Sea).
 */
export function findVoronoiCellAtLatLon(
  cells: readonly VoronoiCell[],
  latDeg: number,
  lonDeg: number,
  domainOrLandmass: 'land' | 'ocean' | 'any' | number = 'any'
): VoronoiCell | null {
  if (cells.length === 0) return null;
  const [px, py, pz] = latLonToUnitDir(latDeg, lonDeg);

  let best: VoronoiCell | null = null;
  let bestDot = -Infinity;

  const isNumericLandmass = typeof domainOrLandmass === 'number';
  for (let i = 0; i < cells.length; i++) {
    const c = cells[i];
    if (isNumericLandmass) {
      if (c.landmassId !== domainOrLandmass) continue;
    } else if (domainOrLandmass === 'land' && c.isOcean) {
      continue;
    } else if (domainOrLandmass === 'ocean' && !c.isOcean) {
      continue;
    }
    const dot = px * c.dir[0] + py * c.dir[1] + pz * c.dir[2];
    if (dot > bestDot) {
      bestDot = dot;
      best = c;
    }
  }

  if (best) return best;
  if (isNumericLandmass && domainOrLandmass >= 2) {
    return findVoronoiCellAtLatLon(cells, latDeg, lonDeg, 'land');
  }
  return domainOrLandmass === 'any' ? null : findVoronoiCellAtLatLon(cells, latDeg, lonDeg, 'any');
}

function computeSphericalNeighbors(
  dirs: readonly [number, number, number][],
  landmassIds: readonly number[],
  enforceLandmassBarrier: boolean,
  sampleLandmassAt?: (latDeg: number, lonDeg: number) => number
): { neighbors: number[][]; touchesOcean: boolean[] } {
  const count = dirs.length;
  const adjSets: Set<number>[] = Array.from({ length: count }, () => new Set<number>());
  const touchesOcean = new Array<boolean>(count).fill(false);
  const W = 180;
  const H = 90;
  const grid = new Int16Array(W * H);

  for (let row = 0; row < H; row++) {
    const latDeg = 90 - ((row + 0.5) / H) * 180;
    for (let col = 0; col < W; col++) {
      const lonDeg = ((col + 0.5) / W) * 360 - 180;
      const sampleLm = enforceLandmassBarrier
        ? (sampleLandmassAt ? sampleLandmassAt(latDeg, lonDeg) : getEarthLandmassIdAtLatLon(latDeg, lonDeg))
        : 0;
      const [px, py, pz] = latLonToUnitDir(latDeg, lonDeg);
      let bestIdx = 0;
      let bestDot = -Infinity;
      for (let i = 0; i < count; i++) {
        if (enforceLandmassBarrier && landmassIds[i] !== sampleLm) continue;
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
        if (enforceLandmassBarrier && (landmassIds[a] === 1 || landmassIds[right] === 1)) {
          if (landmassIds[a] !== 1) touchesOcean[a] = true;
          if (landmassIds[right] !== 1) touchesOcean[right] = true;
        } else if (!enforceLandmassBarrier || landmassIds[a] === landmassIds[right]) {
          adjSets[a].add(right);
          adjSets[right].add(a);
        }
      }
      if (row + 1 < H) {
        const down = grid[(row + 1) * W + col];
        if (a !== down) {
          if (enforceLandmassBarrier && (landmassIds[a] === 1 || landmassIds[down] === 1)) {
            if (landmassIds[a] !== 1) touchesOcean[a] = true;
            if (landmassIds[down] !== 1) touchesOcean[down] = true;
          } else if (!enforceLandmassBarrier || landmassIds[a] === landmassIds[down]) {
            adjSets[a].add(down);
            adjSets[down].add(a);
          }
        }
      }
    }
  }

  return {
    neighbors: adjSets.map((s) => Array.from(s).sort((a, b) => a - b)),
    touchesOcean,
  };
}

/**
 * Generates deterministic contiguous landmass component IDs (1=ocean, 2..N=contiguous land)
 * on a lightweight 72×36 equirectangular sphere for wet procedural worlds.
 */
function buildProceduralLandmassField(seed: number, hasOcean: boolean) {
  const W = 72;
  const H = 36;
  const labels = new Int16Array(W * H);
  if (!hasOcean) {
    return {
      sample: (_lat: number, _lon: number) => 0,
      hasOcean: false,
    };
  }
  const p0 = (seed & 0xff) * 0.041;
  const p1 = ((seed >> 8) & 0xff) * 0.037;
  const isLandGrid = new Uint8Array(W * H);
  for (let r = 0; r < H; r++) {
    const lat = 90 - ((r + 0.5) / H) * 180;
    const radLat = (lat * Math.PI) / 180;
    for (let c = 0; c < W; c++) {
      const lon = ((c + 0.5) / W) * 360 - 180;
      const radLon = (lon * Math.PI) / 180;
      const x = Math.cos(radLat) * Math.sin(radLon);
      const y = Math.sin(radLat);
      const z = Math.cos(radLat) * Math.cos(radLon);
      const h =
        Math.sin(x * 2.7 + y * 1.9 + p0) * 0.45 +
        Math.cos(z * 2.4 - x * 1.8 + p1) * 0.35 +
        Math.sin((y + z) * 4.2 + p0 * 1.7) * 0.2;
      isLandGrid[r * W + c] = h > 0.16 ? 1 : 0;
    }
  }
  // 4-connected BFS flood fill to isolate contiguous landmasses
  let nextId = 2;
  const queue: number[] = [];
  for (let i = 0; i < W * H; i++) {
    if (!isLandGrid[i]) {
      labels[i] = 1;
      continue;
    }
    if (labels[i] !== 0) continue;
    const lmId = nextId++;
    labels[i] = lmId;
    queue.push(i);
    while (queue.length > 0) {
      const cur = queue.pop()!;
      const r = Math.floor(cur / W);
      const c = cur % W;
      const nbrs = [
        r * W + ((c + 1) % W),
        r * W + ((c - 1 + W) % W),
      ];
      if (r > 0) nbrs.push((r - 1) * W + c);
      if (r + 1 < H) nbrs.push((r + 1) * W + c);
      for (const ni of nbrs) {
        if (isLandGrid[ni] && labels[ni] === 0) {
          labels[ni] = lmId;
          queue.push(ni);
        }
      }
    }
  }
  return {
    hasOcean: true,
    sample: (latDeg: number, lonDeg: number) => {
      const uRaw = lonDeg / 360 + 0.5;
      const u = uRaw - Math.floor(uRaw);
      const v = clamp(0.5 - latDeg / 180, 0, 0.9999);
      const c = Math.min(W - 1, Math.floor(u * W));
      const r = Math.min(H - 1, Math.floor(v * H));
      return labels[r * W + c];
    },
  };
}

/**
 * Evaluates procedural habitability weight in [0.1, 1.0] for importance-sampled Voronoi seeding.
 * Temperate bands get dense smaller cells; polar caps (|lat| > 66°) & harsh extremes collapse
 * into 1–2 large frontier cells.
 */
function evalProceduralHabitabilityWeight(
  body: VoronoiBodyInput,
  latDeg: number,
  lonDeg: number,
  rngSalt: number
): number {
  const absLat = Math.abs(latDeg);
  if (absLat > 68) return 0.14;
  // Subtropical dry belt penalty for habitable/thin-atmo terrestrial worlds
  const isSubtropDesert =
    body.pressureBar > 0.2 &&
    !body.isMolten &&
    body.surfaceTempK > 240 &&
    absLat >= 18 &&
    absLat <= 32;
  const latFactor = body.surfaceTempK < 170
    ? clamp(1.0 - absLat / 78, 0.22, 1.0) // icy moons prefer warmer equatorial ridges/polar ice caps
    : Math.exp(-Math.pow((absLat - 34) / 28, 2));
  const noiseWave = 0.72 + 0.28 * Math.sin((lonDeg * 0.052 + rngSalt) * 2.1 + latDeg * 0.07);
  const desertFactor = isSubtropDesert ? 0.42 : 1.0;
  return clamp(latFactor * noiseWave * desertFactor, 0.12, 1.0);
}

function pickProceduralBiome(
  body: VoronoiBodyInput,
  climateTempK: number,
  latDeg: number,
  habWeight: number
): string {
  const absLat = Math.abs(latDeg);
  if (body.isMolten) return absLat > 60 ? 'Cooled Basalt Shelf' : 'Volcanic Basalt';
  if (body.iceFrac >= 0.45 || climateTempK < 125) {
    return absLat > 62 ? 'Polar Glacial Sheet' : 'Cryo-Glacial Shelf';
  }
  if (body.pressureBar < 0.02) {
    return absLat > 62 ? 'Polar Crater Rim' : 'Regolith Mare';
  }
  if (body.pressureBar < 0.2) {
    return absLat > 62 ? 'Polar CO2 Cap' : absLat > 35 ? 'Highland Ridge' : 'Rust Canyon';
  }
  if (absLat > 64 || climateTempK < 252) return 'Subpolar Tundra';
  if (absLat >= 18 && absLat <= 32 && habWeight < 0.55) return 'Subtropical Desert';
  if (absLat < 15 && climateTempK > 292) return 'Equatorial Basin';
  if (habWeight >= 0.65) return 'Temperate Plain';
  return 'Arid Steppe';
}

function pickBonusResource(
  body: VoronoiBodyInput,
  biome: string,
  roll: number
): { bonusResource: GameResourceKey | null; bonusMultiplier: number } {
  if (roll < 0.34) return { bonusResource: null, bonusMultiplier: 1.0 };

  if (biome.includes('Polar') || biome.includes('Glacial')) {
    return {
      bonusResource: roll > 0.72 ? 'water' : roll > 0.52 ? 'ammonia' : 'nobleGases',
      bonusMultiplier: 1.5,
    };
  }

  const candidates: DepositResourceKey[] = [
    'water',
    'ammonia',
    'oxygen',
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

function buildEarthVoronoiCells(body: VoronoiBodyInput): VoronoiCell[] {
  const combined = [...EARTH_ANCHOR_CITIES, ...EARTH_POLAR_FRONTIERS, ...EARTH_OCEAN_BASINS];
  const dirs = combined.map((a) => latLonToUnitDir(a.lat, a.lon));
  const landmassIds: EarthLandmassId[] = combined.map((a) => a.landmassId);
  const { neighbors, touchesOcean } = computeSphericalNeighbors(dirs, landmassIds, true);

  // Add real-world continental isthmus land-bridge edges symmetrically so land
  // reachability reflects true geography (Americas via Panama, Afro-Eurasia via Suez).
  const addBridge = (nameA: string, nameB: string) => {
    const idxA = combined.findIndex((a) => a.name === nameA);
    const idxB = combined.findIndex((a) => a.name === nameB);
    if (idxA < 0 || idxB < 0) return;
    if (!neighbors[idxA].includes(idxB)) {
      neighbors[idxA].push(idxB);
      neighbors[idxA].sort((x, y) => x - y);
    }
    if (!neighbors[idxB].includes(idxA)) {
      neighbors[idxB].push(idxA);
      neighbors[idxB].sort((x, y) => x - y);
    }
  };
  addBridge('Mexico City', 'Bogotá');
  addBridge('Tel Aviv', 'Cairo');

  const fieldCtx = createFieldContext(body, 2000);
  const totalArea = combined.length;
  const landCount = combined.filter((a) => a.landmassId !== 1 && !a.biome.toLowerCase().includes('ice sheet')).length;
  const oceanCount = combined.filter((a) => a.landmassId === 1).length;

  return combined.map((anchor, idx) => {
    const x = Math.round(((anchor.lon + 180) / 360) * 10000) / 10000;
    const y = Math.round(((90 - anchor.lat) / 180) * 10000) / 10000;
    const isOcean = anchor.landmassId === 1;
    const isIce = !isOcean && anchor.biome.toLowerCase().includes('ice sheet');
    const domain: TileDomain = isIce ? 'ice' : isOcean ? 'water' : 'land';
    const localDir = normalizeDir3(dirs[idx]);

    // Integrate N=20 Fibonacci-cap samples inside each Earth region (tighter cap for island archipelagos)
    const isIslandMass =
      anchor.landmassId === 4 ||
      anchor.landmassId === 7 ||
      anchor.landmassId === 9 ||
      anchor.landmassId === 10 ||
      anchor.landmassId === 11;
    const capRad = isOcean ? 0.28 : isIce ? 0.22 : isIslandMass ? 0.07 : 0.14;
    const capSamples = generateFibonacciCapDirs(localDir, capRad, 20).map((d) =>
      sampleContinuousPlanetField(d, fieldCtx)
    );
    // Keep Earth regional domain coherent with anchor classification (never dilute islands with ocean 0s)
    const domainSamples = capSamples.filter((s) => s.domain === domain);
    const chosenSamples =
      domainSamples.length >= 1
        ? domainSamples
        : domain === 'land'
          ? capSamples.slice(0, 5).map((s) => ({
              ...s,
              isWater: false,
              isIce: false,
              domain: 'land' as const,
            }))
          : capSamples;
    const stats = integrateTileSurfaceStats(chosenSamples, body, domain);
    const areaFrac = isOcean
      ? 0.71 / Math.max(1, oceanCount)
      : isIce
        ? 0.03 / Math.max(1, totalArea - landCount - oceanCount)
        : 0.26 / Math.max(1, landCount);

    const cell: VoronoiCell = {
      id: `${body.id}-cell-${idx}`,
      siteIndex: idx,
      name: anchor.name,
      baseName: anchor.name,
      x,
      y,
      lat: anchor.lat,
      lon: anchor.lon,
      dir: localDir,
      localDir,
      domain,
      isOcean,
      isWater: isOcean,
      isIce,
      areaFrac: Math.round(areaFrac * 10000) / 10000,
      landmassId: anchor.landmassId,
      isCoastal: !isOcean && (anchor.isCoastal || Boolean(touchesOcean[idx])),
      polygon: [],
      neighbors: neighbors[idx] ?? [],
      climateTempK: anchor.climateTempK,
      pressureAtm: stats.pressureAtm,
      biome: anchor.biome,
      habitability: stats.habitability,
      buildableLand: stats.buildableLand,
      maxDistricts: stats.maxDistricts,
      potentials: stats.potentials,
      bonusResource: anchor.bonusResource,
      bonusMultiplier: anchor.bonusMultiplier,
      ownerFactionId: null,
      district: null,
      construction: null,
    };
    cell.resourceDeposits = computeTileResourceDeposits(cell, body);
    return cell;
  });
}

export function generateVoronoiCellsForBody(
  body: VoronoiBodyInput,
  worldSeed: number,
  cellCount?: number
): VoronoiCell[] {
  // Real Earth uses exact 84 regional anchors + 2 polar caps + 24 ocean basins.
  if (body.isHomeworld && body.name === 'Earth') {
    return buildEarthVoronoiCells(body);
  }

  const defaultCount = body.name === 'Mars' ? 44 : body.kind === 'belt_dwarf' ? 24 : 32;
  const count = Math.max(4, cellCount ?? defaultCount);
  const seed = seedFromId(`${worldSeed}:${body.id}:voronoi`);
  const rng = new PRNG(seed);
  const rngSalt = rng.next() * 10;

  // Step 1: Classify a pole-free Fibonacci sphere cloud into 3 mutually exclusive domains
  //   Icecap (`tempK < T_freeze - margin`), Ocean (`!isIce && elev < seaLevel`), Land.
  const fieldCtx = createFieldContext(body, seed);
  const lmField = buildProceduralLandmassField(seed, fieldCtx.hasOcean);
  const sphereDirs = generateFibonacciSphereDirs(1600);
  const allSamples: ContinuousFieldSample[] = sphereDirs.map((d) =>
    sampleContinuousPlanetField(d, fieldCtx)
  );

  const byDomain: Record<TileDomain, ContinuousFieldSample[]> = {
    land: [],
    water: [],
    ice: [],
  };
  for (const s of allSamples) {
    byDomain[s.domain].push(s);
  }

  // Step 2: Allocate seed budgets strictly per non-empty domain
  const activeDomains = (['land', 'ice', 'water'] as TileDomain[]).filter(
    (d) => byDomain[d].length > 0
  );
  const domainBudgets: Record<TileDomain, number> = { land: 0, ice: 0, water: 0 };
  if (activeDomains.length === 1) {
    domainBudgets[activeDomains[0]] = count;
  } else {
    let remaining = count;
    for (const d of activeDomains) {
      const share = byDomain[d].length / allSamples.length;
      const cap = d === 'ice' ? Math.max(1, Math.min(6, Math.round(count * share * 0.9))) : Math.max(1, Math.round(count * share));
      domainBudgets[d] = cap;
      remaining -= cap;
    }
    // Give any leftover budget to land first (playable surface), else largest domain
    const primary = byDomain.land.length > 0 ? 'land' : activeDomains[0];
    domainBudgets[primary] = Math.max(1, domainBudgets[primary] + remaining);
    // Trim if overshot while keeping >= 1 per active domain
    let totalBudget = domainBudgets.land + domainBudgets.ice + domainBudgets.water;
    while (totalBudget > count) {
      const biggest = activeDomains.reduce((best, d) =>
        domainBudgets[d] > domainBudgets[best] ? d : best
      );
      if (domainBudgets[biggest] <= 1) break;
      domainBudgets[biggest]--;
      totalBudget--;
    }
  }

  interface RegionSeed {
    domain: TileDomain;
    localDir: [number, number, number];
    samples: ContinuousFieldSample[];
  }

  // Step 3: Habitability-weighted farthest-point seeding strictly inside each domain
  const seeds: RegionSeed[] = [];
  for (const d of activeDomains) {
    const pool = byDomain[d];
    const target = domainBudgets[d];
    if (pool.length === 0 || target <= 0) continue;

    const chosen: [number, number, number][] = [];
    // First seed: deterministic weighted pick inside domain
    const startIdx = Math.floor(rng.next() * pool.length);
    chosen.push(pool[startIdx].dir);

    while (chosen.length < target && chosen.length < pool.length) {
      let bestScore = -1;
      let bestDir = pool[0].dir;
      const stride = Math.max(1, Math.floor(pool.length / 260));
      for (let i = 0; i < pool.length; i += stride) {
        const s = pool[i];
        let maxDot = -1;
        for (let j = 0; j < chosen.length; j++) {
          const dt = dot3(s.dir, chosen[j]);
          if (dt > maxDot) maxDot = dt;
        }
        const angDist = Math.max(0, 1 - maxDot);
        const w = d === 'land' ? 0.45 + 0.55 * evalProceduralHabitabilityWeight(body, s.latDeg, s.lonDeg, rngSalt) : 1.0;
        const score = angDist * w * (0.9 + rng.next() * 0.2);
        if (score > bestScore) {
          bestScore = score;
          bestDir = s.dir;
        }
      }
      chosen.push(bestDir);
    }

    for (const dir of chosen) {
      seeds.push({ domain: d, localDir: normalizeDir3(dir), samples: [] });
    }
  }

  // Step 4: Partition samples strictly within their own domain via dot(dir, localDir)
  const assignSamples = (regionSeeds: RegionSeed[]) => {
    for (const rs of regionSeeds) rs.samples = [];
    const byDomIdx: Record<TileDomain, number[]> = { land: [], ice: [], water: [] };
    regionSeeds.forEach((rs, idx) => byDomIdx[rs.domain].push(idx));

    for (const s of allSamples) {
      const candidates = byDomIdx[s.domain];
      if (candidates.length === 0) continue;
      let bestIdx = candidates[0];
      let bestDot = -2;
      for (let k = 0; k < candidates.length; k++) {
        const idx = candidates[k];
        const dt = dot3(s.dir, regionSeeds[idx].localDir);
        if (dt > bestDot) {
          bestDot = dt;
          bestIdx = idx;
        }
      }
      regionSeeds[bestIdx].samples.push(s);
    }
  };
  assignSamples(seeds);

  // Step 5: Minimum-area merge pass — absorb tiny sliver pockets into nearest same-domain neighbor
  const MIN_SAMPLES = Math.max(4, Math.floor(allSamples.length / (count * 5)));
  const surviving: RegionSeed[] = [];
  for (const d of activeDomains) {
    const domSeeds = seeds.filter((rs) => rs.domain === d);
    const keep: RegionSeed[] = [];
    const small: RegionSeed[] = [];
    for (const rs of domSeeds) {
      if (rs.samples.length >= MIN_SAMPLES) keep.push(rs);
      else small.push(rs);
    }
    if (keep.length === 0 && small.length > 0) {
      small.sort((a, b) => b.samples.length - a.samples.length);
      keep.push(small.shift()!);
    }
    for (const tiny of small) {
      if (tiny.samples.length === 0) continue;
      let bestTarget = keep[0];
      let bestDot = -2;
      for (const cand of keep) {
        const dt = dot3(tiny.localDir, cand.localDir);
        if (dt > bestDot) {
          bestDot = dt;
          bestTarget = cand;
        }
      }
      bestTarget.samples.push(...tiny.samples);
    }
    // Recenter each surviving region centroid onto normalized mean snapped to nearest in-domain sample
    for (const rs of keep) {
      let sx = 0;
      let sy = 0;
      let sz = 0;
      for (const s of rs.samples) {
        sx += s.dir[0];
        sy += s.dir[1];
        sz += s.dir[2];
      }
      const meanDir = normalizeDir3([sx, sy, sz]);
      let snapped = rs.localDir;
      let bestDot = -2;
      for (const s of rs.samples) {
        const dt = dot3(s.dir, meanDir);
        if (dt > bestDot) {
          bestDot = dt;
          snapped = s.dir;
        }
      }
      rs.localDir = normalizeDir3(snapped);
      surviving.push(rs);
    }
  }

  // Ensure index 0 is a playable land tile whenever land exists
  const firstLandIdx = surviving.findIndex((rs) => rs.domain === 'land');
  if (firstLandIdx > 0) {
    const tmp = surviving[0];
    surviving[0] = surviving[firstLandIdx];
    surviving[firstLandIdx] = tmp;
  }

  const dirs = surviving.map((rs) => rs.localDir);
  const landmassIds = surviving.map((rs) => {
    if (rs.domain === 'water') return 1;
    if (rs.domain === 'ice') return 13;
    const { latDeg, lonDeg } = dirToLatLonDeg(rs.localDir);
    return fieldCtx.hasOcean ? lmField.sample(latDeg, lonDeg) : 0;
  });

  // Compute adjacency graph & coastal detection across the partitioned sphere
  const { neighbors, touchesOcean } = computeSphericalNeighbors(
    dirs,
    landmassIds,
    false
  );

  // Ensure touchesOcean accurately flags land/ice regions adjacent to any water region
  for (let i = 0; i < surviving.length; i++) {
    if (surviving[i].domain === 'water') continue;
    if (neighbors[i].some((ni) => surviving[ni]?.domain === 'water')) {
      touchesOcean[i] = true;
    }
  }

  const usedNames = new Set<string>();
  return surviving.map((rs, idx) => {
    const stats = integrateTileSurfaceStats(rs.samples, body, rs.domain);
    const { latDeg, lonDeg } = dirToLatLonDeg(rs.localDir);
    const lat = Math.round(latDeg * 100) / 100;
    const lon = Math.round(lonDeg * 100) / 100;
    const isOcean = rs.domain === 'water';
    const isIce = rs.domain === 'ice';
    const bonusRoll = rng.next();
    const habWeight = evalProceduralHabitabilityWeight(body, lat, lon, rngSalt);
    const biome = isOcean
      ? (Math.abs(lat) > 62 ? 'Polar Sea' : 'Oceanic Basin')
      : isIce
        ? (Math.abs(lat) > 62 ? 'Polar Icecap' : 'Alpine Glacier')
        : pickProceduralBiome(body, stats.tempK, lat, habWeight);
    const { bonusResource, bonusMultiplier } = pickBonusResource(body, biome, bonusRoll);
    const isCoastal = !isOcean && (touchesOcean[idx] ?? false);
    const nameMode = isOcean ? 'ocean' : body.pressureBar < 0.25 ? 'domed' : isCoastal ? 'coastal' : 'open';
    const name = generateSiteName(rng, nameMode, usedNames);

    const x = Math.round(((lon + 180) / 360) * 10000) / 10000;
    const y = Math.round(((90 - lat) / 180) * 10000) / 10000;
    const areaFrac = Math.round((rs.samples.length / Math.max(1, allSamples.length)) * 10000) / 10000;

    const cell: VoronoiCell = {
      id: `${body.id}-cell-${idx}`,
      siteIndex: idx,
      name,
      baseName: name,
      x,
      y,
      lat,
      lon,
      dir: rs.localDir,
      localDir: rs.localDir,
      domain: rs.domain,
      isOcean,
      isWater: isOcean,
      isIce,
      areaFrac,
      landmassId: landmassIds[idx],
      isCoastal,
      polygon: [],
      neighbors: neighbors[idx] ?? [],
      climateTempK: stats.tempK,
      pressureAtm: stats.pressureAtm,
      biome,
      habitability: stats.habitability,
      buildableLand: stats.buildableLand,
      maxDistricts: stats.maxDistricts,
      potentials: stats.potentials,
      bonusResource,
      bonusMultiplier,
      ownerFactionId: null,
      district: null,
      construction: null,
    };
    cell.resourceDeposits = computeTileResourceDeposits(cell, body);
    return cell;
  });
}

/**
 * Finds the nearest unoccupied LAND Voronoi tile with no active construction.
 * Used for WEGO Voronoi Tile Overflow: runner-up orders slide smoothly onto valid land.
 */
export function findNearestValidEmptyCell(
  cells: VoronoiCell[],
  startCellId: string,
  predicate?: (cell: VoronoiCell) => boolean
): VoronoiCell | null {
  const start = cells.find((c) => c.id === startCellId);
  if (!start) return null;

  const isEmptyLand = (c: VoronoiCell) =>
    !c.isOcean &&
    c.ownerFactionId === null &&
    c.district === null &&
    c.construction === null &&
    (!predicate || predicate(c));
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

  // Fallback for disconnected islands/continents: closest empty land cell by spherical distance.
  const remaining = cells.filter(isEmptyLand);
  if (remaining.length === 0) return null;
  remaining.sort((a, b) => {
    const da = distSq(a, start);
    const db = distSq(b, start);
    return da !== db ? da - db : a.siteIndex - b.siteIndex;
  });
  return remaining[0];
}
