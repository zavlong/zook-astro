/**
 * Zook Astro — Fixed-Point Arcsecond World-Space Voxel & Outer-LOD Terrain Generator
 *
 * Uses integer arcseconds (1 deg = 3600 arcsec) for all coordinates to eliminate floating-point
 * rounding artifacts, and strictly `surfaceModel.seed` for 100% deterministic world-space terrain.
 */

import { PlanetarySurfaceModel } from '../data/surfaceModelData';
import {
  PixelBiomePlanetContext,
  samplePixelBiomeAtLatLon,
} from '../pixelBiomeBackup';
import { RealisticPlanetBody } from '../../../../core/generation/realisticStarGen';
import { RealisticMoon } from '../../../../types/astrophysics';
import { fbm2D, ridgedFbm2D, hash2 } from '../terrainNoise';
import { VOXEL_BLOCK, classifySurfaceBlockType } from '../voxelBlockTypes';
import { isLavaOceanBiomeId } from '../data/surfaceModelData';
import type {
  RawForestInstanceBuffers,
  RawOuterSkirtBuffers,
  VoxelChunkData,
  VoxelChunkSummary,
} from '../data/voxelData';

export type { RawOuterSkirtBuffers, VoxelChunkData, VoxelChunkSummary };

export const CENTIDEG_PER_DEG = 100;

export function degToCentideg(deg: number): number {
  return Math.round(deg * CENTIDEG_PER_DEG);
}

export function centidegToDeg(cd: number): number {
  return Math.round(cd) / CENTIDEG_PER_DEG;
}

export function formatCentideg(cd: number): string {
  const rounded = Math.round(cd);
  const sign = rounded < 0 ? '-' : '';
  const abs = Math.abs(rounded);
  const whole = Math.floor(abs / 100);
  const frac = abs % 100;
  return `${sign}${whole}.${String(frac).padStart(2, '0')}°`;
}

/**
 * Pure typed-array smooth vertex normal calculation for indexed triangle meshes
 * (zero Three.js dependency so it runs cleanly inside Web Workers).
 */
export function computeIndexedVertexNormals(
  positions: Float32Array,
  indices: ArrayLike<number>
): Float32Array {
  const normals = new Float32Array(positions.length);
  const idxLen = indices.length;

  for (let i = 0; i < idxLen; i += 3) {
    const a = indices[i] * 3;
    const b = indices[i + 1] * 3;
    const c = indices[i + 2] * 3;

    const abx = positions[b] - positions[a];
    const aby = positions[b + 1] - positions[a + 1];
    const abz = positions[b + 2] - positions[a + 2];

    const acx = positions[c] - positions[a];
    const acy = positions[c + 1] - positions[a + 1];
    const acz = positions[c + 2] - positions[a + 2];

    // Face normal (unnormalized so larger triangles weight proportionally, matching Three.js)
    const nx = aby * acz - abz * acy;
    const ny = abz * acx - abx * acz;
    const nz = abx * acy - aby * acx;

    normals[a] += nx;
    normals[a + 1] += ny;
    normals[a + 2] += nz;
    normals[b] += nx;
    normals[b + 1] += ny;
    normals[b + 2] += nz;
    normals[c] += nx;
    normals[c + 1] += ny;
    normals[c + 2] += nz;
  }

  for (let i = 0; i < normals.length; i += 3) {
    const nx = normals[i];
    const ny = normals[i + 1];
    const nz = normals[i + 2];
    const len = Math.sqrt(nx * nx + ny * ny + nz * nz);
    if (len > 1e-8) {
      const inv = 1 / len;
      normals[i] = nx * inv;
      normals[i + 1] = ny * inv;
      normals[i + 2] = nz * inv;
    } else {
      normals[i] = 0;
      normals[i + 1] = 1;
      normals[i + 2] = 0;
    }
  }

  return normals;
}

function hash3i(x: number, y: number, z: number, seed: number): number {
  let h =
    Math.imul(x, 374761393) +
    Math.imul(y, 668265263) +
    Math.imul(z, 2147483647) +
    Math.imul(seed, 1274126177);
  h = (h ^ (h >>> 13)) * 1274126177;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

function sampleGridBilinear(grid: Float32Array, latDeg: number, lonDeg: number): number {
  const normLon = ((((lonDeg + 180) % 360) + 360) % 360);
  const normLat = Math.max(0, Math.min(179.99, 90 - latDeg));
  const x0 = Math.floor(normLon) % 360;
  const x1 = (x0 + 1) % 360;
  const y0 = Math.floor(normLat);
  const y1 = Math.min(179, y0 + 1);
  const fx = normLon - Math.floor(normLon);
  const fy = normLat - y0;

  const h00 = grid[y0 * 360 + x0] ?? 0;
  const h10 = grid[y0 * 360 + x1] ?? 0;
  const h01 = grid[y1 * 360 + x0] ?? 0;
  const h11 = grid[y1 * 360 + x1] ?? 0;

  return h00 + (h10 - h00) * fx + (h01 - h00 + (h11 - h10 - h01 + h00) * fx) * fy;
}

function hexToRgb01(hex: string): [number, number, number] {
  const clean = (hex || '#808080').replace('#', '');
  const n = parseInt(clean, 16) || 0;
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

function mixRgb(
  a: [number, number, number],
  b: [number, number, number],
  t: number
): [number, number, number] {
  const u = Math.max(0, Math.min(1, t));
  return [
    a[0] + (b[0] - a[0]) * u,
    a[1] + (b[1] - a[1]) * u,
    a[2] + (b[2] - a[2]) * u,
  ];
}

interface WorldLandforms {
  craters: Array<{ lon: number; lat: number; radDeg: number; depth: number; hasCentralPeak: boolean }>;
  volcanoes: Array<{ lon: number; lat: number; radDeg: number; height: number }>;
  fissures: Array<{ lon: number; lat: number; cosA: number; sinA: number; halfLenDeg: number }>;
}

function gatherWorldSpaceLandforms(
  surfaceModel: PlanetarySurfaceModel,
  minLat: number,
  maxLat: number,
  minLon: number,
  maxLon: number,
  effCraterIntensity: number,
  hasVolcanoes: boolean,
  hasFissures: boolean
): WorldLandforms {
  const seed = surfaceModel.seed;
  const craters: WorldLandforms['craters'] = [];
  const volcanoes: WorldLandforms['volcanoes'] = [];
  const fissures: WorldLandforms['fissures'] = [];

  if (effCraterIntensity > 0.04) {
    const heroCell = 0.9;
    const lat0 = Math.floor((minLat - 0.6) / heroCell);
    const lat1 = Math.ceil((maxLat + 0.6) / heroCell);
    const lon0 = Math.floor((minLon - 0.6) / heroCell);
    const lon1 = Math.ceil((maxLon + 0.6) / heroCell);

    for (let cy = lat0; cy <= lat1; cy++) {
      for (let cx = lon0; cx <= lon1; cx++) {
        const wLon = cx * heroCell + hash2(cx, cy, seed + 11) * heroCell;
        const wLat = cy * heroCell + hash2(cx, cy, seed + 23) * heroCell;
        if (wLat < -86 || wLat > 86) continue;
        if (hash2(cx, cy, seed + 37) < effCraterIntensity * 0.85) {
          const radDeg = 0.14 + hash2(cx, cy, seed + 41) * 0.22;
          craters.push({
            lon: wLon,
            lat: wLat,
            radDeg,
            depth: 0.16 + hash2(cx, cy, seed + 53) * 0.14,
            hasCentralPeak: radDeg > 0.24,
          });
        }
      }
    }

    const secCell = 0.35;
    const sLat0 = Math.floor((minLat - 0.3) / secCell);
    const sLat1 = Math.ceil((maxLat + 0.3) / secCell);
    const sLon0 = Math.floor((minLon - 0.3) / secCell);
    const sLon1 = Math.ceil((maxLon + 0.3) / secCell);
    for (let cy = sLat0; cy <= sLat1; cy++) {
      for (let cx = sLon0; cx <= sLon1; cx++) {
        if (hash2(cx, cy, seed + 101) < effCraterIntensity * 0.55) {
          const wLon = cx * secCell + hash2(cx, cy, seed + 107) * secCell;
          const wLat = cy * secCell + hash2(cx, cy, seed + 113) * secCell;
          if (wLat < -88 || wLat > 88) continue;
          craters.push({
            lon: wLon,
            lat: wLat,
            radDeg: 0.045 + hash2(cx, cy, seed + 127) * 0.075,
            depth: 0.08 + hash2(cx, cy, seed + 131) * 0.08,
            hasCentralPeak: false,
          });
        }
      }
    }
  }

  if (hasVolcanoes) {
    const vCell = 1.1;
    const lat0 = Math.floor((minLat - 0.6) / vCell);
    const lat1 = Math.ceil((maxLat + 0.6) / vCell);
    const lon0 = Math.floor((minLon - 0.6) / vCell);
    const lon1 = Math.ceil((maxLon + 0.6) / vCell);
    for (let cy = lat0; cy <= lat1; cy++) {
      for (let cx = lon0; cx <= lon1; cx++) {
        if (hash2(cx, cy, seed + 211) < 0.72) {
          volcanoes.push({
            lon: cx * vCell + hash2(cx, cy, seed + 223) * vCell,
            lat: cy * vCell + hash2(cx, cy, seed + 227) * vCell,
            radDeg: 0.18 + hash2(cx, cy, seed + 233) * 0.2,
            height: 0.28 + hash2(cx, cy, seed + 241) * 0.18,
          });
        }
      }
    }
  }

  if (hasFissures) {
    const fCell = 1.2;
    const lat0 = Math.floor((minLat - 0.8) / fCell);
    const lat1 = Math.ceil((maxLat + 0.8) / fCell);
    const lon0 = Math.floor((minLon - 0.8) / fCell);
    const lon1 = Math.ceil((maxLon + 0.8) / fCell);
    for (let cy = lat0; cy <= lat1; cy++) {
      for (let cx = lon0; cx <= lon1; cx++) {
        if (hash2(cx, cy, seed + 307) < 0.65) {
          const ang = hash2(cx, cy, seed + 317) * Math.PI;
          fissures.push({
            lon: cx * fCell + hash2(cx, cy, seed + 311) * fCell,
            lat: cy * fCell + hash2(cx, cy, seed + 313) * fCell,
            cosA: Math.cos(ang),
            sinA: Math.sin(ang),
            halfLenDeg: 0.45 + hash2(cx, cy, seed + 331) * 0.45,
          });
        }
      }
    }
  }

  return { craters, volcanoes, fissures };
}

/**
 * Computes the continuous landform height contribution for a single biome ID.
 */
function evalBiomeHeightContribution(
  bId: number,
  isOcean: boolean,
  macroH: number,
  baseFbm: number,
  ridge: number,
  fine: number,
  lon: number,
  seaLevelNormalized: number,
  oceanDepthScale = 1.0
): number {
  let h = macroH * 0.62 + baseFbm * 0.24 + fine * 0.08;
  if (bId === 12 || bId === 13) {
    h += ridge * 0.34 + 0.12;
  } else if (bId === 11) {
    const stepped = Math.round((baseFbm * 0.7 + macroH * 0.3) * 5) / 5;
    h = h * 0.45 + stepped * 0.55 + 0.07;
  } else if (bId === 10) {
    h += Math.sin(lon * 2.6 + baseFbm * 5.0) * 0.045;
  } else if (isOcean || isLavaOceanBiomeId(bId)) {
    // Differentiate Abyssal Trench (0/24), Deep Ocean (1/25), Algal Sea (23), and Shallow Shelf (2/26)
    const trenchDepth =
      bId === 0 || bId === 24
        ? 0.52
        : bId === 1 || bId === 25
        ? 0.34
        : bId === 23
        ? 0.14
        : 0.12;
    const abyssalFloor = seaLevelNormalized - (trenchDepth * oceanDepthScale + (1 - macroH) * 0.18 * oceanDepthScale);
    h = Math.min(h, Math.max(0.02, abyssalFloor));
  }
  return h;
}

/**
 * Shared world-space elevation & surface RGB evaluator with domain-warped smoothstep
 * bilinear biome blending (eliminates 1-deg square "chunk error" cliffs).
 */
function evaluateWorldColumn(
  lat: number,
  lon: number,
  surfaceModel: PlanetarySurfaceModel,
  pixelBuffer: { width: number; height: number; pixels: Uint8ClampedArray },
  planetCtx: PixelBiomePlanetContext,
  landforms: WorldLandforms,
  lodLevel = 0,
  oceanDepthScale = 1.0
) {
  const seed = surfaceModel.seed;
  const macroH = sampleGridBilinear(surfaceModel.hypsometry, lat, lon);

  // Domain-warp the biome lookup coordinates so 1-deg pixel grid lines never appear straight
  const warpLon = (fbm2D(lon * 2.2 + 17, lat * 2.2 + 31, seed + 601, 3) - 0.5) * 0.45;
  const warpLat = (fbm2D(lon * 2.2 + 53, lat * 2.2 + 71, seed + 619, 3) - 0.5) * 0.45;
  const wLon = lon + warpLon;
  const wLat = Math.max(-89.9, Math.min(89.9, lat + warpLat));

  // Sample the center biome for classification metadata
  const decoded = samplePixelBiomeAtLatLon(wLat, wLon, pixelBuffer, planetCtx, true);

  const baseFbm = fbm2D(lon * 3.8, lat * 3.8, seed, 5);
  const ridge = ridgedFbm2D(lon * 4.5, lat * 4.5, seed + 79, 4);
  const fine = fbm2D(lon * 16.0, lat * 16.0, seed + 151, 3) - 0.5;
  const lodMicro =
    lodLevel >= 1
      ? (fbm2D(lon * 44.0, lat * 44.0, seed + 353, 3) - 0.5) * (lodLevel === 2 ? 0.09 : 0.05) +
        (lodLevel === 2 ? (ridgedFbm2D(lon * 62.0, lat * 62.0, seed + 419, 2) - 0.5) * 0.06 : 0)
      : 0;

  // Smoothstep bilinearly interpolate height & RGB across the 4 surrounding 1-deg biome texels
  const normLon = ((((wLon + 180) % 360) + 360) % 360);
  const normLat = Math.max(0, Math.min(179.99, 90 - wLat));
  const ix0 = Math.floor(normLon) % 360;
  const iy0 = Math.floor(normLat);
  const fxRaw = normLon - Math.floor(normLon);
  const fyRaw = normLat - iy0;
  const fx = fxRaw * fxRaw * (3 - 2 * fxRaw);
  const fy = fyRaw * fyRaw * (3 - 2 * fyRaw);

  const lon0 = ix0 - 180 + 0.5;
  const lon1 = ((ix0 + 1) % 360) - 180 + 0.5;
  const lat0 = 90 - (iy0 + 0.5);
  const lat1 = 90 - (Math.min(179, iy0 + 1) + 0.5);

  const s00 = samplePixelBiomeAtLatLon(lat0, lon0, pixelBuffer, planetCtx, true);
  const s10 = samplePixelBiomeAtLatLon(lat0, lon1, pixelBuffer, planetCtx, true);
  const s01 = samplePixelBiomeAtLatLon(lat1, lon0, pixelBuffer, planetCtx, true);
  const s11 = samplePixelBiomeAtLatLon(lat1, lon1, pixelBuffer, planetCtx, true);

  const h00 = evalBiomeHeightContribution(s00.biomeId, s00.isOcean, macroH, baseFbm, ridge, fine, lon, surfaceModel.seaLevelNormalized, oceanDepthScale);
  const h10 = evalBiomeHeightContribution(s10.biomeId, s10.isOcean, macroH, baseFbm, ridge, fine, lon, surfaceModel.seaLevelNormalized, oceanDepthScale);
  const h01 = evalBiomeHeightContribution(s01.biomeId, s01.isOcean, macroH, baseFbm, ridge, fine, lon, surfaceModel.seaLevelNormalized, oceanDepthScale);
  const h11 = evalBiomeHeightContribution(s11.biomeId, s11.isOcean, macroH, baseFbm, ridge, fine, lon, surfaceModel.seaLevelNormalized, oceanDepthScale);

  const hTop = h00 + (h10 - h00) * fx;
  const hBot = h01 + (h11 - h01) * fx;
  let hNorm = hTop + (hBot - hTop) * fy + lodMicro;

  const w00 = (1 - fx) * (1 - fy);
  const w10 = fx * (1 - fy);
  const w01 = (1 - fx) * fy;
  const w11 = fx * fy;
  const blendedRgb: [number, number, number] = [
    Math.round(s00.pixelRgb[0] * w00 + s10.pixelRgb[0] * w10 + s01.pixelRgb[0] * w01 + s11.pixelRgb[0] * w11),
    Math.round(s00.pixelRgb[1] * w00 + s10.pixelRgb[1] * w10 + s01.pixelRgb[1] * w01 + s11.pixelRgb[1] * w11),
    Math.round(s00.pixelRgb[2] * w00 + s10.pixelRgb[2] * w10 + s01.pixelRgb[2] * w01 + s11.pixelRgb[2] * w11),
  ];

  let craterRimTint = 0;
  let craterBowlTint = 0;
  if (!decoded.isOcean) {
    for (let c = 0; c < landforms.craters.length; c++) {
      const cr = landforms.craters[c];
      const d = Math.hypot(lon - cr.lon, lat - cr.lat);
      if (d < cr.radDeg * 1.5) {
        const u = d / cr.radDeg;
        if (u < 0.82) {
          const bowl = 1.0 - (u / 0.82) * (u / 0.82);
          hNorm -= cr.depth * 1.15 * bowl;
          craterBowlTint = Math.max(craterBowlTint, bowl);
          if (cr.hasCentralPeak && u < 0.28) {
            const pk = 1.0 - (u / 0.28) * (u / 0.28);
            hNorm += cr.depth * 0.62 * pk;
            craterRimTint = Math.max(craterRimTint, pk * 0.65);
          }
        } else if (u < 1.48) {
          const rim = Math.sin(((u - 0.82) / 0.66) * Math.PI);
          hNorm += cr.depth * 0.44 * rim;
          craterRimTint = Math.max(craterRimTint, rim);
        }
      }
    }
  }

  let lavaWeight = 0;
  for (let v = 0; v < landforms.volcanoes.length; v++) {
    const vc = landforms.volcanoes[v];
    const dv = Math.hypot(lon - vc.lon, lat - vc.lat);
    if (dv < vc.radDeg * 1.55) {
      const uv = dv / vc.radDeg;
      if (uv < 0.2) {
        const pit = 1.0 - (uv / 0.2) * (uv / 0.2);
        hNorm += vc.height * 0.72 - pit * (vc.height * 0.36);
        if (uv < 0.16) lavaWeight = Math.max(lavaWeight, Math.min(1, (0.16 - uv) / 0.04));
      } else {
        const cone = Math.pow(Math.max(0, 1.0 - (uv - 0.2) / 1.35), 1.65);
        hNorm += vc.height * cone;
        const ang = Math.atan2(lat - vc.lat, lon - vc.lon);
        const ch = Math.sin(ang * 4 + dv * 2.2 + baseFbm * 5);
        if (ch > 0.74 && uv < 1.15) {
          lavaWeight = Math.max(lavaWeight, (ch - 0.74) / 0.26);
        }
      }
    }
  }

  let fissureWeight = 0;
  for (let f = 0; f < landforms.fissures.length; f++) {
    const fs = landforms.fissures[f];
    const dx = lon - fs.lon;
    const dz = lat - fs.lat;
    const along = Math.abs(dx * fs.sinA - dz * fs.cosA);
    if (along > fs.halfLenDeg) continue;
    const perp = Math.abs(dx * fs.cosA + dz * fs.sinA + (fbm2D(lon * 5.5, lat * 5.5, seed + 211, 3) - 0.5) * 0.22);
    if (perp < 0.085) {
      const endTaper = 1 - along / fs.halfLenDeg;
      const cleft = (1.0 - perp / 0.085) * endTaper;
      hNorm -= cleft * 0.22;
      if (perp < 0.042) {
        fissureWeight = Math.max(fissureWeight, Math.min(1, (0.042 - perp) / 0.018) * endTaper);
      }
    }
  }

  // Soft-compress only extreme peaks > 1.25 instead of hard-clamping at 1.0 (prevents flat-topped mountain plateaus)
  const hUnclipped = hNorm > 1.25 ? 1.25 + (hNorm - 1.25) * 0.45 : hNorm;
  return {
    hClamped: Math.max(0.02, Math.min(1.65, hUnclipped)),
    decoded: {
      ...decoded,
      pixelRgb: blendedRgb,
    },
    craterRimTint,
    craterBowlTint,
    lavaWeight,
    fissureWeight,
  };
}

/**
 * Generates a high-resolution 360x360x60 (or 180x180x60) local 3D voxel terrain chunk
 * quantized to exact integer arcseconds (`1 deg = 3600 arcsec`).
 */
export function generateVoxelTerrainChunkGrid(
  surfaceModel: PlanetarySurfaceModel,
  pixelBuffer: { width: number; height: number; pixels: Uint8ClampedArray },
  planetCtx: PixelBiomePlanetContext,
  planet: RealisticPlanetBody,
  moon: RealisticMoon | null | undefined,
  centerLat: number,
  centerLon: number,
  options: { lodLevel?: number; verticalBoxIdx?: number; includeClouds?: boolean } = {}
): VoxelChunkData {
  const N = 100; // Always keep a 100x100 horizontal grid
  const lodLevel = Math.max(0, Math.min(2, options.lodLevel ?? 0));
  const verticalBoxIdx = Math.max(-1, Math.min(5, options.verticalBoxIdx ?? 0));
  const includeClouds = options.includeClouds ?? true;
  const half = 50;
  const H = 64; // 100 x 64 x 100 3D vertical box slice
  const halfY = 24;
  const worldBaseY = verticalBoxIdx * 48 - halfY;
  // LOD 0: 0.01°/voxel (1.00° span) | LOD 1: 0.005°/voxel (0.50° span) | LOD 2: 0.002°/voxel (0.20° span)
  const stepDeg = lodLevel === 2 ? 0.002 : lodLevel === 1 ? 0.005 : 0.01;
  const stepCentideg = stepDeg * CENTIDEG_PER_DEG; // 1.0, 0.5, or 0.2
  const seed = surfaceModel.seed;

  const snappedLatCentideg = degToCentideg(centerLat);
  const snappedLonCentideg = degToCentideg(centerLon);
  const centerLatDeg = snappedLatCentideg / CENTIDEG_PER_DEG;
  const centerLonDeg = snappedLonCentideg / CENTIDEG_PER_DEG;
  const minLat = centerLatDeg - half * stepDeg;
  const maxLat = centerLatDeg + half * stepDeg;
  const minLon = centerLonDeg - half * stepDeg;
  const maxLon = centerLonDeg + half * stepDeg;

  const occ = new Uint8Array(N * H * N);
  const solidHeights = new Int32Array(N * N);
  const colRgb = new Float32Array(N * N * 3);

  const basaltRgb = hexToRgb01(surfaceModel.compositionPalette.basaltHex);
  const mountainRgb = hexToRgb01(surfaceModel.compositionPalette.mountainHex);
  const peakRgb = hexToRgb01(surfaceModel.compositionPalette.peakHex);
  const alluvialRgb = hexToRgb01(surfaceModel.compositionPalette.alluvialHex);
  const lowRgb = surfaceModel.compositionPalette.lowlandRgb.map((v) => v / 255) as [number, number, number];
  const crustRgb = mixRgb(basaltRgb, lowRgb, 0.8);
  const sedimentRgb = mixRgb(alluvialRgb, lowRgb, 0.5);
  const floraRgb = surfaceModel.floraPalette.highRgb.map((v) => v / 255) as [number, number, number];
  const floraLowRgb = surfaceModel.floraPalette.lowRgb.map((v) => v / 255) as [number, number, number];
  const algalRgb = mixRgb(floraLowRgb, floraRgb, 0.45);
  const seaRgb = surfaceModel.seaPalette.shallowRgb.map((v) => v / 255) as [number, number, number];
  const trunkRgb: [number, number, number] = [0.34, 0.25, 0.18];
  const cloudRgb = surfaceModel.atmospherePalette.cloudRgb.map((v) => v / 255) as [number, number, number];

  if (surfaceModel.isNoSurface) {
    const bandLight = surfaceModel.atmospherePalette.bandLightRgb.map((v) => v / 255) as [number, number, number];
    const bandDark = surfaceModel.atmospherePalette.bandDarkRgb.map((v) => v / 255) as [number, number, number];

    for (let iz = 0; iz < N; iz++) {
      const latCd = Math.max(-89 * CENTIDEG_PER_DEG, Math.min(89 * CENTIDEG_PER_DEG, snappedLatCentideg + (half - iz) * stepCentideg));
      const lat = latCd / CENTIDEG_PER_DEG;
      for (let ix = 0; ix < N; ix++) {
        const lon = (snappedLonCentideg + (ix - half) * stepCentideg) / CENTIDEG_PER_DEG;
        const cIdx = iz * N + ix;

        const eddy = fbm2D(lon * 0.28, lat * 0.55, seed + 401, 4) - 0.5;
        const stormSwirl = ridgedFbm2D(lon * 0.35 + eddy * 1.4, lat * 0.35, seed + 509, 3);
        const jetWave = Math.sin(lat * 0.42 + eddy * 3.8) * 0.5 + 0.5;

        const baseDeckY = Math.max(8, Math.min(28, Math.round(14 + jetWave * 8 + stormSwirl * 6))) + verticalBoxIdx * 24;
        const localDeckTop = Math.max(0, Math.min(H - 1, baseDeckY - worldBaseY));
        solidHeights[cIdx] = baseDeckY;

        const decoded = samplePixelBiomeAtLatLon(lat, lon, pixelBuffer, planetCtx, true);
        const pixCol: [number, number, number] = [
          decoded.pixelRgb[0] / 255,
          decoded.pixelRgb[1] / 255,
          decoded.pixelRgb[2] / 255,
        ];
        const finalDeckCol = mixRgb(mixRgb(bandDark, bandLight, jetWave), pixCol, 0.55);

        colRgb[cIdx * 3] = finalDeckCol[0];
        colRgb[cIdx * 3 + 1] = finalDeckCol[1];
        colRgb[cIdx * 3 + 2] = finalDeckCol[2];

        const colBase = iz * H * N + ix;
        const deckStart = Math.max(0, localDeckTop - 5);
        for (let iy = deckStart; iy <= localDeckTop; iy++) {
          occ[colBase + iy * N] = VOXEL_BLOCK.CLOUDS;
        }

        if (includeClouds) {
          const upperAnvil = fbm2D(lon * 0.45 + 19 + verticalBoxIdx * 13, lat * 0.45 + 31, seed + 809 + verticalBoxIdx * 97, 3);
          if (upperAnvil + stormSwirl * 0.35 > 0.64) {
            const billowTop = Math.min(H - 3, localDeckTop + 3 + Math.round((upperAnvil - 0.5) * 14));
            for (let iy = localDeckTop + 2; iy <= billowTop; iy++) {
              occ[colBase + iy * N] = VOXEL_BLOCK.CLOUDS;
            }
          }
        }
      }
    }

    return {
      dimX: N,
      dimY: H,
      dimZ: N,
      halfX: half,
      halfY,
      halfZ: half,
      occ,
      solidHeights,
      colRgb,
      basaltRgb: bandDark,
      crustRgb: bandDark,
      sedimentRgb: bandLight,
      floraRgb,
      algalRgb,
      seaRgb,
      trunkRgb,
      cloudRgb,
      centerLatCentideg: snappedLatCentideg,
      centerLonCentideg: snappedLonCentideg,
      stepCentideg,
      stepDeg,
      lodLevel,
      verticalBoxIdx,
      worldBaseY,
      isNoSurface: true,
      hasLiquid: false,
      seaLevelY: 0,
      seaLevelWorldY: 0,
      seaColorHex: '#38bdf8',
      forest: null,
    };
  }

  const pBarAtmo = (moon ? moon.pressureBar : planet.pressureBar) ?? 0;
  const atmoCraterFloor =
    pBarAtmo < 0.02 ? 0.72 : pBarAtmo < 0.25 ? 0.48 : pBarAtmo < 0.85 ? 0.26 : 0;

  const snappedLatDeg = snappedLatCentideg / CENTIDEG_PER_DEG;
  const snappedLonDeg = snappedLonCentideg / CENTIDEG_PER_DEG;
  const centerCrater = sampleGridBilinear(surfaceModel.craterGrid, snappedLatDeg, snappedLonDeg);
  const centerVolc = sampleGridBilinear(surfaceModel.volcanoGrid, snappedLatDeg, snappedLonDeg);
  const centerFrac = sampleGridBilinear(surfaceModel.fractureGrid, snappedLatDeg, snappedLonDeg);

  const effCraterIntensity = !surfaceModel.isMoltenWorld ? Math.max(centerCrater, atmoCraterFloor) : 0;
  const hasVolcanoes =
    centerVolc > 0.18 || surfaceModel.isMoltenWorld || (surfaceModel.hasActiveGeology && centerVolc > 0.08);
  const hasFissures = centerFrac > 0.12 || surfaceModel.isIcyWorld || surfaceModel.isMoltenWorld;

  const landforms = gatherWorldSpaceLandforms(
    surfaceModel,
    minLat,
    maxLat,
    minLon,
    maxLon,
    effCraterIntensity,
    hasVolcanoes,
    hasFissures
  );

  const body = moon || planet;
  const isGlobalOceanWorld =
    surfaceModel.hasLiquid &&
    (planetCtx.planetClass.toLowerCase().includes('ocean') ||
      (body.hydrosphere?.coveragePct ?? 0) >= 85 ||
      (body.hydrosphere?.liqKm ?? 0) >= 12);
  const oceanDepthScale = isGlobalOceanWorld ? 1.45 : 1.0;

  // Global sea-level voxel Y on the exact same world-space scale (-20 + h * 64) as worldTopY
  const globalSeaVoxY = Math.round(-20 + surfaceModel.seaLevelNormalized * 64);
  const seaLevelY = surfaceModel.hasLiquid ? globalSeaVoxY : globalSeaVoxY;

  const colFlags = new Uint8Array(N * N);
  const colBiomeIds = new Uint8Array(N * N);
  const craterRimArr = new Float32Array(N * N);
  const craterBowlArr = new Float32Array(N * N);
  const fissureArr = new Float32Array(N * N);

  for (let iz = 0; iz < N; iz++) {
    const lat = Math.max(-89.9, Math.min(89.9, centerLatDeg + (half - iz) * stepDeg));
    for (let ix = 0; ix < N; ix++) {
      const lon = centerLonDeg + (ix - half) * stepDeg;
      const cIdx = iz * N + ix;

      const ev = evaluateWorldColumn(lat, lon, surfaceModel, pixelBuffer, planetCtx, landforms, lodLevel, oceanDepthScale);
      // World-space voxel elevation (relative to global y = 0 at worldBaseY = -24 for box 0)
      const worldTopY = Math.max(-20, Math.min(180, Math.round(-20 + ev.hClamped * 64)));
      solidHeights[cIdx] = worldTopY;

      const [pr, pg, pb] = ev.decoded.pixelRgb;
      colRgb[cIdx * 3] = pr / 255;
      colRgb[cIdx * 3 + 1] = pg / 255;
      colRgb[cIdx * 3 + 2] = pb / 255;

      const bId = ev.decoded.biomeId;
      const isLavaOcean = isLavaOceanBiomeId(bId);
      const isAquatic = ev.decoded.isOcean && !isLavaOcean;
      const isLava =
        isLavaOcean ||
        ev.decoded.isLava ||
        ev.lavaWeight > 0.45 ||
        (surfaceModel.isMoltenWorld && ev.fissureWeight > 0.4);
      colFlags[cIdx] =
        (ev.decoded.isIce ? 1 : 0) | (isLava ? 2 : 0) | (isAquatic ? 4 : 0);
      colBiomeIds[cIdx] = bId;
      craterRimArr[cIdx] = ev.craterRimTint;
      craterBowlArr[cIdx] = ev.craterBowlTint;
      fissureArr[cIdx] = ev.fissureWeight;

      const localTop = worldTopY - worldBaseY;
      const localMaxFill = Math.min(H - 1, localTop);
      const localSeaY = globalSeaVoxY - worldBaseY;
      const colBase = iz * H * N + ix;
      for (let iy = 0; iy <= localMaxFill; iy++) {
        const wy = worldBaseY + iy;
        if (wy === worldTopY && isLava && (!surfaceModel.hasLiquid || worldTopY >= globalSeaVoxY || isLavaOcean)) {
          occ[colBase + iy * N] = VOXEL_BLOCK.LAVA;
        } else if (wy <= -18) {
          occ[colBase + iy * N] = VOXEL_BLOCK.BASALT;
        } else {
          occ[colBase + iy * N] = VOXEL_BLOCK.STONE;
        }
      }

      // Dedicated emissive lava ocean fill (separate from water oceans)
      if (isLavaOcean && localSeaY >= localTop) {
        const lavaStart = Math.max(0, localTop);
        const lavaEnd = Math.min(H - 1, localSeaY);
        for (let iy = lavaStart; iy <= lavaEnd; iy++) {
          occ[colBase + iy * N] = VOXEL_BLOCK.LAVA;
        }
      }

      // Altitude-stratified 3D clouds: continuous puffy cumulus in box 0/1, thin cirrus in box 2+
      if (
        includeClouds &&
        surfaceModel.cloudOpacity > 0.08 &&
        verticalBoxIdx >= 0
      ) {
        const cloudLayerWorldY = 34 + verticalBoxIdx * 48;
        const localCloudY = cloudLayerWorldY - worldBaseY;
        if (localCloudY >= 4 && localCloudY < H - 4) {
          const cVal = fbm2D(lon * (0.25 + verticalBoxIdx * 0.12) + 11, lat * (0.25 + verticalBoxIdx * 0.12) + 23, seed + 901 + verticalBoxIdx * 53, 3);
          if (cVal * surfaceModel.cloudOpacity > (verticalBoxIdx >= 2 ? 0.42 : 0.34)) {
            const thick = verticalBoxIdx >= 2 ? 1 : 2;
            for (let cy = 0; cy < thick; cy++) {
              if (localCloudY + cy < H - 1) {
                occ[(iz * H + localCloudY + cy) * N + ix] = VOXEL_BLOCK.CLOUDS;
              }
            }
          }
        }
      }
    }
  }

  // Connected 2D BFS aquatic flood-fill so sub-sea-level shoreline slopes connect seamlessly without dry-cut shelves
  if (surfaceModel.hasLiquid) {
    const waterMask = new Uint8Array(N * N);
    const queue = new Int32Array(N * N);
    let qHead = 0;
    let qTail = 0;

    for (let cIdx = 0; cIdx < N * N; cIdx++) {
      if ((colFlags[cIdx] & 4) !== 0 && solidHeights[cIdx] < globalSeaVoxY) {
        waterMask[cIdx] = 1;
        queue[qTail++] = cIdx;
      }
    }

    while (qHead < qTail) {
      const curr = queue[qHead++];
      const cx = curr % N;
      const cz = (curr - cx) / N;
      if (cx > 0) {
        const nIdx = curr - 1;
        if (!waterMask[nIdx] && !isLavaOceanBiomeId(colBiomeIds[nIdx]) && solidHeights[nIdx] < globalSeaVoxY) {
          waterMask[nIdx] = 1;
          queue[qTail++] = nIdx;
        }
      }
      if (cx < N - 1) {
        const nIdx = curr + 1;
        if (!waterMask[nIdx] && !isLavaOceanBiomeId(colBiomeIds[nIdx]) && solidHeights[nIdx] < globalSeaVoxY) {
          waterMask[nIdx] = 1;
          queue[qTail++] = nIdx;
        }
      }
      if (cz > 0) {
        const nIdx = curr - N;
        if (!waterMask[nIdx] && !isLavaOceanBiomeId(colBiomeIds[nIdx]) && solidHeights[nIdx] < globalSeaVoxY) {
          waterMask[nIdx] = 1;
          queue[qTail++] = nIdx;
        }
      }
      if (cz < N - 1) {
        const nIdx = curr + N;
        if (!waterMask[nIdx] && !isLavaOceanBiomeId(colBiomeIds[nIdx]) && solidHeights[nIdx] < globalSeaVoxY) {
          waterMask[nIdx] = 1;
          queue[qTail++] = nIdx;
        }
      }
    }

    const localSeaY = globalSeaVoxY - worldBaseY;
    for (let iz = 0; iz < N; iz++) {
      const lat = Math.max(-89.9, Math.min(89.9, centerLatDeg + (half - iz) * stepDeg));
      for (let ix = 0; ix < N; ix++) {
        const cIdx = iz * N + ix;
        if (!waterMask[cIdx]) continue;
        colFlags[cIdx] |= 4;
        const worldTopY = solidHeights[cIdx];
        const localTop = worldTopY - worldBaseY;
        const waterStart = Math.max(0, localTop + 1);
        const waterEnd = Math.min(H - 1, localSeaY);
        const colBase = iz * H * N + ix;
        for (let iy = waterStart; iy <= waterEnd; iy++) {
          occ[colBase + iy * N] = VOXEL_BLOCK.WATER;
        }
        const bId = colBiomeIds[cIdx];
        if (
          surfaceModel.hasBiosphere &&
          localSeaY >= 0 &&
          localSeaY < H &&
          (bId === 23 || (bId === 2 && globalSeaVoxY - worldTopY <= 4))
        ) {
          const lon = centerLonDeg + (ix - half) * stepDeg;
          const matNoise =
            fbm2D(lon * 18, lat * 18, seed + 1907, 3) * 0.72 +
            fbm2D(lon * 48, lat * 48, seed + 1933, 2) * 0.28;
          const threshold = bId === 23 ? 0.43 : 0.62;
          if (matNoise > threshold) {
            occ[colBase + localSeaY * N] = VOXEL_BLOCK.ALGAL_MAT;
          }
        }
      }
    }
  }

  for (let iz = 0; iz < N; iz++) {
    for (let ix = 0; ix < N; ix++) {
      const cIdx = iz * N + ix;
      const worldTopY = solidHeights[cIdx];
      const localTop = worldTopY - worldBaseY;
      if (localTop < 0 || localTop >= H) continue;

      const flags = colFlags[cIdx];
      const isIce = (flags & 1) !== 0;
      const isLava = (flags & 2) !== 0;
      const isOcean = (flags & 4) !== 0;
      const bId = colBiomeIds[cIdx];
      const hL = ix > 0 ? solidHeights[iz * N + (ix - 1)] : worldTopY;
      const hR = ix < N - 1 ? solidHeights[iz * N + (ix + 1)] : worldTopY;
      const hU = iz > 0 ? solidHeights[(iz - 1) * N + ix] : worldTopY;
      const hD = iz < N - 1 ? solidHeights[(iz + 1) * N + ix] : worldTopY;
      const maxSlope = Math.max(Math.abs(worldTopY - hL), Math.abs(worldTopY - hR), Math.abs(worldTopY - hU), Math.abs(worldTopY - hD));

      const isAlgalSurface =
        surfaceModel.hasBiosphere &&
        !isIce &&
        !isLava &&
        !isOcean &&
        ((surfaceModel.isUnicellularOnly && bId >= 3 && bId <= 6) ||
          (bId === 3 && Math.abs(worldTopY - globalSeaVoxY) <= 3));

      occ[(iz * H + localTop) * N + ix] = classifySurfaceBlockType({
        biomeId: bId,
        isIce,
        isLava,
        isOcean,
        // Keep ground solid underneath so translucent algal mats never punch holes in land
        isAlgalSurface: false,
        hasBiosphere: surfaceModel.hasBiosphere,
        hasLiquid: surfaceModel.hasLiquid,
        hY: worldTopY,
        seaLevelY: globalSeaVoxY,
        maxSlope,
      });

      if (isLava) continue;

      let col: [number, number, number] = [
        colRgb[cIdx * 3],
        colRgb[cIdx * 3 + 1],
        colRgb[cIdx * 3 + 2],
      ];

      if (isAlgalSurface) {
        const latCol = Math.max(-89.9, Math.min(89.9, centerLatDeg + (half - iz) * stepDeg));
        const lonCol = centerLonDeg + (ix - half) * stepDeg;
        const swirl = fbm2D(lonCol * 22, latCol * 22, seed + 1951, 3);
        col = mixRgb(col, algalRgb, 0.48 + swirl * 0.34);
        // Occasional 1-voxel microbial stromatolite / coastal algal cushion on wet shorelines
        if (bId === 3 && worldTopY <= globalSeaVoxY + 1 && localTop + 1 < H - 2) {
          const matRoll = hash3i(Math.round(lonCol / stepDeg), 42, Math.round(latCol / stepDeg), seed + 1999);
          if (matRoll > 0.92) {
            occ[(iz * H + localTop + 1) * N + ix] = VOXEL_BLOCK.ALGAL_MAT;
          }
        }
      } else if (surfaceModel.hasLiquid && Math.abs(worldTopY - globalSeaVoxY) <= 1 && !isIce) {
        col = mixRgb(col, alluvialRgb, 0.55);
      } else {
        if (worldTopY > 24) {
          const snowMix = Math.min(0.82, ((worldTopY - 24) / 22) * 0.82);
          col = mixRgb(col, peakRgb, snowMix);
        }
        if (maxSlope >= 2) {
          const slopeMix = Math.min(0.65, (maxSlope - 1) * 0.25);
          col = mixRgb(col, mountainRgb, slopeMix);
        }
      }
      if (craterRimArr[cIdx] > 0.15) col = mixRgb(col, peakRgb, craterRimArr[cIdx] * 0.42);
      else if (craterBowlArr[cIdx] > 0.25) col = mixRgb(col, basaltRgb, craterBowlArr[cIdx] * 0.32);
      if (fissureArr[cIdx] > 0.25 && surfaceModel.isIcyWorld) {
        col = mixRgb(col, [0.23, 0.52, 0.68], fissureArr[cIdx] * 0.75);
      }

      colRgb[cIdx * 3] = col[0];
      colRgb[cIdx * 3 + 1] = col[1];
      colRgb[cIdx * 3 + 2] = col[2];
    }
  }

  // Biome-clustered, slope-filtered, gravity-scaled 3D instanced forest scatter pass
  let forest: RawForestInstanceBuffers | null = null;
  if (surfaceModel.hasBiosphere && surfaceModel.isMulticellularLife) {
    const MAX_TREES_PER_CHUNK = 2400;
    const gravG = Math.max(0.25, body.gravityG || 1.0);
    const gravHeightMult = Math.max(0.65, Math.min(1.55, Math.pow(1.0 / gravG, 0.35)));
    const fPos: number[] = [];
    const fTrans: number[] = [];
    const fCanopy: number[] = [];
    const fTrunk: number[] = [];

    for (let iz = 2; iz < N - 2; iz++) {
      const lat = Math.max(-89.9, Math.min(89.9, centerLatDeg + (half - iz) * stepDeg));
      const latGridIdx = Math.round(lat / stepDeg);
      for (let ix = 2; ix < N - 2; ix++) {
        const lon = centerLonDeg + (ix - half) * stepDeg;
        const lonGridIdx = Math.round(lon / stepDeg);
        const cIdx = iz * N + ix;
        const flags = colFlags[cIdx];
        // Skip ice (1), lava (2), aquatic (4)
        if ((flags & 7) !== 0) continue;

        const worldTopY = solidHeights[cIdx];
        if (surfaceModel.hasLiquid && worldTopY <= globalSeaVoxY + 1) continue;
        if (worldTopY < worldBaseY - 2 || worldTopY > worldBaseY + H - 2) continue;

        // Skip steep cliffs
        const maxDiff = Math.max(
          Math.abs(worldTopY - solidHeights[cIdx - 1]),
          Math.abs(worldTopY - solidHeights[cIdx + 1]),
          Math.abs(worldTopY - solidHeights[cIdx - N]),
          Math.abs(worldTopY - solidHeights[cIdx + N])
        );
        if (maxDiff > 4) continue;

        const bId = colBiomeIds[cIdx];
        let baseDensity = 0;
        let primaryKind = 0;
        let secondaryKind = 1;
        let secondaryProb = 0.25;
        let heightBias = 1.0;

        if (bId === 4) {
          // Lowland Plains / Rainforest
          baseDensity = 0.52;
          primaryKind = 2;
          secondaryKind = 0;
          secondaryProb = 0.38;
          heightBias = 1.15;
        } else if (bId === 5) {
          // Temperate Continental Basin
          baseDensity = 0.46;
          primaryKind = 0;
          secondaryKind = 1;
          secondaryProb = 0.32;
          heightBias = 1.05;
        } else if (bId === 3) {
          // Coastal Alluvial Basin
          baseDensity = 0.36;
          primaryKind = 0;
          secondaryKind = 2;
          secondaryProb = 0.35;
          heightBias = 0.96;
        } else if (bId === 6) {
          // High-Latitude Steppe / Boreal Taiga
          baseDensity = 0.44;
          primaryKind = 1;
          secondaryKind = 1;
          secondaryProb = 0;
          heightBias = 1.05;
        } else if (bId === 7) {
          // Tundra (stunted conifers)
          baseDensity = 0.14;
          primaryKind = 1;
          secondaryKind = 1;
          secondaryProb = 0;
          heightBias = 0.68;
        } else if (bId === 9) {
          // Arid Steppe / Savannah
          baseDensity = 0.13;
          primaryKind = 2;
          secondaryKind = 2;
          secondaryProb = 0;
          heightBias = 0.92;
        } else if ((bId === 11 || bId === 12) && worldTopY < 26) {
          // Mountain foothills below alpine snowline
          baseDensity = 0.10;
          primaryKind = 1;
          secondaryKind = 1;
          secondaryProb = 0;
          heightBias = 0.85;
        } else {
          continue;
        }

        // World-space woodland clustering & organic clearings/glades
        const grove = fbm2D(lon * 1.45 + 17.3, lat * 1.45 + 29.1, seed + 1301, 3);
        const clearing = fbm2D(lon * 3.1 + 5.7, lat * 3.1 - 11.4, seed + 1709, 2);
        const groveFactor = Math.max(0, Math.min(1.35, (grove - 0.24) * 2.1));
        const clearingFactor = clearing < 0.30 ? 0.12 : 1.0;
        const density = baseDensity * groveFactor * clearingFactor;

        // Subtle forest-floor darkening beneath dense groves to anchor stands
        if (density > 0.45) {
          const shade = Math.max(0.76, 1.0 - (density - 0.45) * 0.28);
          colRgb[cIdx * 3] *= shade;
          colRgb[cIdx * 3 + 1] *= shade;
          colRgb[cIdx * 3 + 2] *= shade;
        }

        if (fPos.length / 3 >= MAX_TREES_PER_CHUNK) continue;
        const roll = hash3i(lonGridIdx, 73, latGridIdx, seed + 777);
        if (roll >= density) continue;

        const r2 = hash3i(lonGridIdx, 19, latGridIdx, seed + 881);
        const r3 = hash3i(lonGridIdx, 41, latGridIdx, seed + 991);
        const r4 = hash3i(lonGridIdx, 61, latGridIdx, seed + 1117);

        const jitterX = (r2 - 0.5) * 0.72;
        const jitterZ = (r3 - 0.5) * 0.72;
        const speciesKind = r4 < secondaryProb ? secondaryKind : primaryKind;

        const scaleXZ = 0.72 + r2 * 0.73;
        const scaleY = (0.80 + r3 * 0.90) * gravHeightMult * heightBias;
        const yaw = r4 * Math.PI * 2;

        // Sink base slightly into slope so trunks never float on hillsides
        fPos.push(ix - half + jitterX, worldTopY - 0.35, iz - half + jitterZ);
        fTrans.push(scaleXZ, scaleY, yaw, speciesKind);

        // Canopy tint matched to cell's grass/flora pigment with sunlit/shaded per-tree variance
        const varMult = 0.91 + r4 * 0.18;
        const baseR = colRgb[cIdx * 3] * 0.72 + floraRgb[0] * 0.28;
        const baseG = colRgb[cIdx * 3 + 1] * 0.72 + floraRgb[1] * 0.28;
        const baseB = colRgb[cIdx * 3 + 2] * 0.72 + floraRgb[2] * 0.28;
        fCanopy.push(
          Math.min(1, baseR * varMult),
          Math.min(1, baseG * varMult),
          Math.min(1, baseB * varMult)
        );

        const barkVar = 0.85 + r2 * 0.30;
        fTrunk.push(
          Math.min(1, trunkRgb[0] * barkVar),
          Math.min(1, trunkRgb[1] * barkVar),
          Math.min(1, trunkRgb[2] * barkVar)
        );
      }
    }

    const count = fPos.length / 3;
    if (count > 0) {
      forest = {
        count,
        positions: new Float32Array(fPos),
        transforms: new Float32Array(fTrans),
        canopyColors: new Float32Array(fCanopy),
        trunkColors: new Float32Array(fTrunk),
      };
    }
  }

  const [sr, sg, sb] = surfaceModel.seaPalette.shallowRgb;
  const seaColorHex = `#${sr.toString(16).padStart(2, '0')}${sg.toString(16).padStart(2, '0')}${sb
    .toString(16)
    .padStart(2, '0')}`;

  return {
    dimX: N,
    dimY: H,
    dimZ: N,
    halfX: half,
    halfY,
    halfZ: half,
    occ,
    solidHeights,
    colRgb,
    basaltRgb,
    crustRgb,
    sedimentRgb,
    floraRgb,
    algalRgb,
    seaRgb,
    trunkRgb,
    cloudRgb,
    centerLatCentideg: snappedLatCentideg,
    centerLonCentideg: snappedLonCentideg,
    stepCentideg,
    stepDeg,
    lodLevel,
    verticalBoxIdx,
    worldBaseY,
    isNoSurface: false,
    hasLiquid: surfaceModel.hasLiquid,
    seaLevelY,
    seaLevelWorldY: globalSeaVoxY + 0.15,
    seaColorHex,
    forest,
  };
}

/**
 * Generates a surrounding low-res LOD terrain skirt (3.2x wider than the main chunk)
 * so the horizon is filled with continuous planetary terrain instead of a black void.
 */
export function generateOuterLowResTerrainBuffers(
  chunk: VoxelChunkSummary,
  surfaceModel: PlanetarySurfaceModel,
  pixelBuffer: { width: number; height: number; pixels: Uint8ClampedArray },
  planetCtx: PixelBiomePlanetContext,
  planet: RealisticPlanetBody,
  moon: RealisticMoon | null | undefined
): RawOuterSkirtBuffers {
  const gridN = 101;
  const outerHalf = 150;
  const cellWorld = (outerHalf * 2) / (gridN - 1);
  const innerHalf = chunk.halfX - 2; // 2-unit overlap collar tucked cleanly under chunk border

  const centerLatDeg = chunk.centerLatCentideg / CENTIDEG_PER_DEG;
  const centerLonDeg = chunk.centerLonCentideg / CENTIDEG_PER_DEG;
  const minLat = centerLatDeg - outerHalf * chunk.stepDeg;
  const maxLat = centerLatDeg + outerHalf * chunk.stepDeg;
  const minLon = centerLonDeg - outerHalf * chunk.stepDeg;
  const maxLon = centerLonDeg + outerHalf * chunk.stepDeg;

  const pBarAtmo = (moon ? moon.pressureBar : planet.pressureBar) ?? 0;
  const atmoCraterFloor = pBarAtmo < 0.02 ? 0.72 : pBarAtmo < 0.25 ? 0.48 : pBarAtmo < 0.85 ? 0.26 : 0;
  const landforms = surfaceModel.isNoSurface
    ? { craters: [], volcanoes: [], fissures: [] }
    : gatherWorldSpaceLandforms(
        surfaceModel,
        minLat,
        maxLat,
        minLon,
        maxLon,
        !surfaceModel.isMoltenWorld ? Math.max(0.2, atmoCraterFloor) : 0,
        surfaceModel.hasActiveGeology || surfaceModel.isMoltenWorld,
        surfaceModel.isIcyWorld || surfaceModel.isMoltenWorld
      );

  const body = moon || planet;
  const isGlobalOceanWorld =
    surfaceModel.hasLiquid &&
    (planetCtx.planetClass.toLowerCase().includes('ocean') ||
      (body.hydrosphere?.coveragePct ?? 0) >= 85 ||
      (body.hydrosphere?.liqKm ?? 0) >= 12);
  const oceanDepthScale = isGlobalOceanWorld ? 1.45 : 1.0;

  const bandLight = surfaceModel.atmospherePalette.bandLightRgb.map((v) => v / 255) as [number, number, number];
  const bandDark = surfaceModel.atmospherePalette.bandDarkRgb.map((v) => v / 255) as [number, number, number];
  const seed = surfaceModel.seed;

  const positions = new Float32Array(gridN * gridN * 3);
  const colors = new Float32Array(gridN * gridN * 3);
  const uvs = new Float32Array(gridN * gridN * 2);
  const indices: number[] = [];

  for (let iz = 0; iz < gridN; iz++) {
    const wz = -outerHalf + iz * cellWorld;
    const lat = Math.max(-89.9, Math.min(89.9, centerLatDeg - wz * chunk.stepDeg));
    for (let ix = 0; ix < gridN; ix++) {
      const wx = -outerHalf + ix * cellWorld;
      const lon = centerLonDeg + wx * chunk.stepDeg;
      const vIdx = iz * gridN + ix;

      let wy = 0;
      let col: [number, number, number] = [0.5, 0.5, 0.5];

      if (surfaceModel.isNoSurface) {
        const eddy = fbm2D(lon * 0.28, lat * 0.55, seed + 401, 4) - 0.5;
        const stormSwirl = ridgedFbm2D(lon * 0.35 + eddy * 1.4, lat * 0.35, seed + 509, 3);
        const jetWave = Math.sin(lat * 0.42 + eddy * 3.8) * 0.5 + 0.5;
        const baseDeckY = 14 + jetWave * 8 + stormSwirl * 6;
        wy = baseDeckY - chunk.halfY - 0.08;
        const decoded = samplePixelBiomeAtLatLon(lat, lon, pixelBuffer, planetCtx, true);
        col = mixRgb(mixRgb(bandDark, bandLight, jetWave), [
          decoded.pixelRgb[0] / 255,
          decoded.pixelRgb[1] / 255,
          decoded.pixelRgb[2] / 255,
        ], 0.55);
      } else {
        const ev = evaluateWorldColumn(lat, lon, surfaceModel, pixelBuffer, planetCtx, landforms, 0, oceanDepthScale);
        const isSkirtLiquid =
          (ev.decoded.isOcean && surfaceModel.hasLiquid) ||
          isLavaOceanBiomeId(ev.decoded.biomeId);
        const floatY = isSkirtLiquid
          ? Math.max(chunk.seaLevelWorldY, 4 + ev.hClamped * 64 - chunk.halfY)
          : 4 + ev.hClamped * 64 - chunk.halfY;

        // Stitch inner boundary smoothly to chunk surface/sea level (eliminates seabed-to-ocean horizon wall)
        const distFromEdge = Math.max(Math.abs(wx) - chunk.halfX, Math.abs(wz) - chunk.halfZ);
        if (distFromEdge < 8) {
          const cx = Math.max(0, Math.min(chunk.dimX - 1, Math.round(wx + chunk.halfX)));
          const cz = Math.max(0, Math.min(chunk.dimZ - 1, Math.round(wz + chunk.halfZ)));
          const rawBorderSolidY = (chunk.solidHeights[cz * chunk.dimX + cx] ?? 4) + 0.25;
          const borderSurfaceY = isSkirtLiquid
            ? Math.max(chunk.seaLevelWorldY, rawBorderSolidY)
            : rawBorderSolidY;
          const borderY = borderSurfaceY - 0.12;
          const blendT = Math.max(0, Math.min(1, distFromEdge / 8));
          const smoothT = blendT * blendT * (3 - 2 * blendT);
          wy = borderY + (floatY - borderY) * smoothT;
        } else {
          wy = floatY;
        }
        col = [ev.decoded.pixelRgb[0] / 255, ev.decoded.pixelRgb[1] / 255, ev.decoded.pixelRgb[2] / 255];
      }

      positions[vIdx * 3] = wx - 0.5;
      positions[vIdx * 3 + 1] = wy;
      positions[vIdx * 3 + 2] = wz - 0.5;
      colors[vIdx * 3] = col[0];
      colors[vIdx * 3 + 1] = col[1];
      colors[vIdx * 3 + 2] = col[2];
      uvs[vIdx * 2] = wx * 0.055;
      uvs[vIdx * 2 + 1] = wz * 0.055;
    }
  }

  for (let iz = 0; iz < gridN - 1; iz++) {
    for (let ix = 0; ix < gridN - 1; ix++) {
      const cx = -outerHalf + (ix + 0.5) * cellWorld;
      const cz = -outerHalf + (iz + 0.5) * cellWorld;
      if (Math.abs(cx) < innerHalf && Math.abs(cz) < innerHalf) {
        const gx = Math.max(0, Math.min(chunk.dimX - 1, Math.round(cx + chunk.halfX)));
        const gz = Math.max(0, Math.min(chunk.dimZ - 1, Math.round(cz + chunk.halfZ)));
        const groundWorldY = chunk.solidHeights[gz * chunk.dimX + gx] ?? 0;
        // Only cut out the inner square when the active vertical box actually contains that ground surface
        if (groundWorldY >= chunk.worldBaseY && groundWorldY < chunk.worldBaseY + chunk.dimY) {
          continue;
        }
      }
      const a = iz * gridN + ix;
      const b = a + 1;
      const c = (iz + 1) * gridN + ix;
      const d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }

  const idxArr = new Uint32Array(indices);
  const normals = computeIndexedVertexNormals(positions, idxArr);
  return {
    positions,
    normals,
    colors,
    uvs,
    indices: idxArr,
  };
}
