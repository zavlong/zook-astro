/**
 * Zook Astro — High-Resolution Deterministic World-Space Voxel Terrain Generator (360x360x60)
 *
 * Uses strictly `surfaceModel.seed` and global `(lon, lat)` coordinates (zero chunk-local seeds)
 * on a fixed 0.05-deg global lattice so every coordinate on a planet always generates the exact
 * same craters, volcanoes, ridges, fissures, strata, and flora.
 */

import { PlanetarySurfaceModel, sampleSurfacePoint } from './surfaceGenMath';
import {
  PixelBiomePlanetContext,
  samplePixelBiomeAtLatLon,
} from './pixelBiomeBackup';
import { RealisticPlanetBody } from '../../../core/generation/realisticStarGen';
import { RealisticMoon } from '../../../types/astrophysics';
import { fbm2D, ridgedFbm2D, hash2 } from './terrainNoise';

export interface VoxelChunkData {
  dimX: number;
  dimY: number;
  dimZ: number;
  halfX: number;
  halfY: number;
  halfZ: number;
  /** Occupancy: 0 = empty, 1 = solid, 2 = liquid, 3 = cloud, 4 = emissive (lava) */
  occ: Uint8Array;
  /** Top solid height per (x, z) column */
  solidHeights: Int32Array;
  /** Surface biome RGB (0..1) per (x, z) column: length = dimX * dimZ * 3 */
  colRgb: Float32Array;
  /** Strata palette colors */
  basaltRgb: [number, number, number];
  crustRgb: [number, number, number];
  sedimentRgb: [number, number, number];
  floraRgb: [number, number, number];
  trunkRgb: [number, number, number];
  cloudRgb: [number, number, number];
  centerLat: number;
  centerLon: number;
  stepDeg: number;
  isNoSurface: boolean;
  hasLiquid: boolean;
  seaLevelY: number;
  seaLevelWorldY: number;
  seaColorHex: string;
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

/**
 * World-space deterministic spatial cell lookup for craters, volcanoes, and fissures.
 */
function gatherWorldSpaceLandforms(
  surfaceModel: PlanetarySurfaceModel,
  minLat: number,
  maxLat: number,
  minLon: number,
  maxLon: number,
  effCraterIntensity: number,
  hasVolcanoes: boolean,
  hasFissures: boolean
) {
  const seed = surfaceModel.seed;
  const craters: Array<{ lon: number; lat: number; radDeg: number; depth: number; hasCentralPeak: boolean }> = [];
  const volcanoes: Array<{ lon: number; lat: number; radDeg: number; height: number }> = [];
  const fissures: Array<{ lon: number; lat: number; cosA: number; sinA: number; halfLenDeg: number }> = [];

  if (effCraterIntensity > 0.04) {
    const heroCell = 8;
    const lat0 = Math.floor((minLat - 6) / heroCell);
    const lat1 = Math.ceil((maxLat + 6) / heroCell);
    const lon0 = Math.floor((minLon - 6) / heroCell);
    const lon1 = Math.ceil((maxLon + 6) / heroCell);

    for (let cy = lat0; cy <= lat1; cy++) {
      for (let cx = lon0; cx <= lon1; cx++) {
        const wLon = cx * heroCell + hash2(cx, cy, seed + 11) * heroCell;
        const wLat = cy * heroCell + hash2(cx, cy, seed + 23) * heroCell;
        if (wLat < -86 || wLat > 86) continue;
        if (hash2(cx, cy, seed + 37) < effCraterIntensity * 0.85) {
          const radDeg = 1.6 + hash2(cx, cy, seed + 41) * 2.4;
          craters.push({
            lon: wLon,
            lat: wLat,
            radDeg,
            depth: 0.14 + hash2(cx, cy, seed + 53) * 0.12,
            hasCentralPeak: radDeg > 2.6,
          });
        }
      }
    }

    const secCell = 3.5;
    const sLat0 = Math.floor((minLat - 3) / secCell);
    const sLat1 = Math.ceil((maxLat + 3) / secCell);
    const sLon0 = Math.floor((minLon - 3) / secCell);
    const sLon1 = Math.ceil((maxLon + 3) / secCell);
    for (let cy = sLat0; cy <= sLat1; cy++) {
      for (let cx = sLon0; cx <= sLon1; cx++) {
        if (hash2(cx, cy, seed + 101) < effCraterIntensity * 0.55) {
          const wLon = cx * secCell + hash2(cx, cy, seed + 107) * secCell;
          const wLat = cy * secCell + hash2(cx, cy, seed + 113) * secCell;
          if (wLat < -88 || wLat > 88) continue;
          craters.push({
            lon: wLon,
            lat: wLat,
            radDeg: 0.55 + hash2(cx, cy, seed + 127) * 0.95,
            depth: 0.07 + hash2(cx, cy, seed + 131) * 0.07,
            hasCentralPeak: false,
          });
        }
      }
    }
  }

  if (hasVolcanoes) {
    const vCell = 10;
    const lat0 = Math.floor((minLat - 6) / vCell);
    const lat1 = Math.ceil((maxLat + 6) / vCell);
    const lon0 = Math.floor((minLon - 6) / vCell);
    const lon1 = Math.ceil((maxLon + 6) / vCell);
    for (let cy = lat0; cy <= lat1; cy++) {
      for (let cx = lon0; cx <= lon1; cx++) {
        if (hash2(cx, cy, seed + 211) < 0.72) {
          volcanoes.push({
            lon: cx * vCell + hash2(cx, cy, seed + 223) * vCell,
            lat: cy * vCell + hash2(cx, cy, seed + 227) * vCell,
            radDeg: 2.0 + hash2(cx, cy, seed + 233) * 2.2,
            height: 0.28 + hash2(cx, cy, seed + 241) * 0.18,
          });
        }
      }
    }
  }

  if (hasFissures) {
    const fCell = 12;
    const lat0 = Math.floor((minLat - 8) / fCell);
    const lat1 = Math.ceil((maxLat + 8) / fCell);
    const lon0 = Math.floor((minLon - 8) / fCell);
    const lon1 = Math.ceil((maxLon + 8) / fCell);
    for (let cy = lat0; cy <= lat1; cy++) {
      for (let cx = lon0; cx <= lon1; cx++) {
        if (hash2(cx, cy, seed + 307) < 0.65) {
          const ang = hash2(cx, cy, seed + 317) * Math.PI;
          fissures.push({
            lon: cx * fCell + hash2(cx, cy, seed + 311) * fCell,
            lat: cy * fCell + hash2(cx, cy, seed + 313) * fCell,
            cosA: Math.cos(ang),
            sinA: Math.sin(ang),
            halfLenDeg: 5.5 + hash2(cx, cy, seed + 331) * 4.5,
          });
        }
      }
    }
  }

  return { craters, volcanoes, fissures };
}

/**
 * Generates a high-resolution 360x360x60 (or 180x180x60) local 3D voxel terrain chunk
 * quantized to the planet's global 0.05-deg `(lon, lat)` lattice.
 */
export function generateVoxelTerrainChunkGrid(
  surfaceModel: PlanetarySurfaceModel,
  pixelBuffer: { width: number; height: number; pixels: Uint8ClampedArray },
  planetCtx: PixelBiomePlanetContext,
  planet: RealisticPlanetBody,
  moon: RealisticMoon | null | undefined,
  centerLat: number,
  centerLon: number,
  options: { chunkSize?: number; includeClouds?: boolean } = {}
): VoxelChunkData {
  const N = Math.max(96, Math.min(360, options.chunkSize ?? 360));
  const includeClouds = options.includeClouds ?? true;
  const half = Math.floor(N / 2);
  const H = 60;
  const halfY = 16;
  const stepDeg = 18 / N; // 0.05 deg per voxel at 360x360
  const seed = surfaceModel.seed;

  const snappedLat = Math.round(centerLat / stepDeg) * stepDeg;
  const snappedLon = Math.round(centerLon / stepDeg) * stepDeg;
  const minLat = snappedLat - half * stepDeg;
  const maxLat = snappedLat + half * stepDeg;
  const minLon = snappedLon - half * stepDeg;
  const maxLon = snappedLon + half * stepDeg;

  const pBarAtmo = (moon ? moon.pressureBar : planet.pressureBar) ?? 0;
  const atmoCraterFloor =
    pBarAtmo < 0.02 ? 0.72 : pBarAtmo < 0.25 ? 0.48 : pBarAtmo < 0.85 ? 0.26 : 0;

  const centerCrater = sampleGridBilinear(surfaceModel.craterGrid, snappedLat, snappedLon);
  const centerVolc = sampleGridBilinear(surfaceModel.volcanoGrid, snappedLat, snappedLon);
  const centerFrac = sampleGridBilinear(surfaceModel.fractureGrid, snappedLat, snappedLon);

  const effCraterIntensity =
    !surfaceModel.isNoSurface && !surfaceModel.isMoltenWorld
      ? Math.max(centerCrater, atmoCraterFloor)
      : 0;
  const hasVolcanoes =
    !surfaceModel.isNoSurface &&
    (centerVolc > 0.18 || surfaceModel.isMoltenWorld || (surfaceModel.hasActiveGeology && centerVolc > 0.08));
  const hasFissures =
    !surfaceModel.isNoSurface && (centerFrac > 0.12 || surfaceModel.isIcyWorld || surfaceModel.isMoltenWorld);

  const { craters, volcanoes, fissures } = gatherWorldSpaceLandforms(
    surfaceModel,
    minLat,
    maxLat,
    minLon,
    maxLon,
    effCraterIntensity,
    hasVolcanoes,
    hasFissures
  );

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
  const trunkRgb: [number, number, number] = [0.34, 0.25, 0.18];
  const cloudRgb = surfaceModel.atmospherePalette.cloudRgb.map((v) => v / 255) as [number, number, number];

  // Gas Giant / Ice Giant / Supercritical Envelope: Volumetric Zonal Cloud Deck & Storm Billows (no solid rock!)
  if (surfaceModel.isNoSurface) {
    const bandLight = surfaceModel.atmospherePalette.bandLightRgb.map((v) => v / 255) as [number, number, number];
    const bandDark = surfaceModel.atmospherePalette.bandDarkRgb.map((v) => v / 255) as [number, number, number];

    for (let iz = 0; iz < N; iz++) {
      const lat = Math.max(-89.9, Math.min(89.9, snappedLat + (half - iz) * stepDeg));
      for (let ix = 0; ix < N; ix++) {
        const lon = snappedLon + (ix - half) * stepDeg;
        const cIdx = iz * N + ix;

        // Zonal jet-stream bands + turbulent eddies
        const eddy = fbm2D(lon * 0.28, lat * 0.55, seed + 401, 4) - 0.5;
        const stormSwirl = ridgedFbm2D(lon * 0.35 + eddy * 1.4, lat * 0.35, seed + 509, 3);
        const jetWave = Math.sin(lat * 0.42 + eddy * 3.8) * 0.5 + 0.5;

        const baseDeckY = Math.max(8, Math.min(28, Math.round(14 + jetWave * 8 + stormSwirl * 6)));
        solidHeights[cIdx] = baseDeckY;

        const decoded = samplePixelBiomeAtLatLon(lat, lon, pixelBuffer, planetCtx, true);
        const pixCol: [number, number, number] = [
          decoded.pixelRgb[0] / 255,
          decoded.pixelRgb[1] / 255,
          decoded.pixelRgb[2] / 255,
        ];
        const bandCol = mixRgb(bandDark, bandLight, jetWave);
        const finalDeckCol = mixRgb(bandCol, pixCol, 0.55);

        colRgb[cIdx * 3] = finalDeckCol[0];
        colRgb[cIdx * 3 + 1] = finalDeckCol[1];
        colRgb[cIdx * 3 + 2] = finalDeckCol[2];

        const colBase = iz * H * N + ix;
        // Fill lower tropospheric cloud deck (type 1 so it forms a continuous lower cloud floor)
        for (let iy = Math.max(4, baseDeckY - 4); iy <= baseDeckY; iy++) {
          occ[colBase + iy * N] = 1;
        }

        // Volumetric upper storm anvil & cumulus billows (type 3 translucent cloud voxels)
        if (includeClouds) {
          const upperAnvil = fbm2D(lon * 0.45 + 19, lat * 0.45 + 31, seed + 809, 3);
          if (upperAnvil + stormSwirl * 0.35 > 0.68) {
            const billowTop = Math.min(H - 4, baseDeckY + 3 + Math.round((upperAnvil - 0.5) * 14));
            for (let iy = baseDeckY + 2; iy <= billowTop; iy++) {
              occ[colBase + iy * N] = 3;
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
      trunkRgb,
      cloudRgb,
      centerLat: snappedLat,
      centerLon: snappedLon,
      stepDeg,
      isNoSurface: true,
      hasLiquid: false,
      seaLevelY: 0,
      seaLevelWorldY: 0,
      seaColorHex: '#38bdf8',
    };
  }

  const seaLevelY =
    surfaceModel.hasLiquid && !surfaceModel.isNoSurface
      ? Math.max(6, Math.round(7 + surfaceModel.seaLevelNormalized * 28))
      : 0;

  const colFlags = new Uint8Array(N * N); // bit0=isIce, bit1=isLava, bit2=isOcean
  const craterRimArr = new Float32Array(N * N);
  const craterBowlArr = new Float32Array(N * N);
  const fissureArr = new Float32Array(N * N);

  for (let iz = 0; iz < N; iz++) {
    const lat = Math.max(-89.9, Math.min(89.9, snappedLat + (half - iz) * stepDeg));
    const latGridIdx = Math.round(lat / stepDeg);
    for (let ix = 0; ix < N; ix++) {
      const lon = snappedLon + (ix - half) * stepDeg;
      const lonGridIdx = Math.round(lon / stepDeg);
      const cIdx = iz * N + ix;

      const macroH = sampleGridBilinear(surfaceModel.hypsometry, lat, lon);
      const decoded = samplePixelBiomeAtLatLon(lat, lon, pixelBuffer, planetCtx, true);
      const bId = decoded.biomeId;

      const baseFbm = fbm2D(lon * 0.34, lat * 0.34, seed, 5);
      const ridge = ridgedFbm2D(lon * 0.42, lat * 0.42, seed + 79, 4);
      const fine = fbm2D(lon * 1.65, lat * 1.65, seed + 151, 3) - 0.5;

      let hNorm = macroH * 0.62 + baseFbm * 0.24 + fine * 0.08;
      if (bId === 12 || bId === 13) {
        hNorm += ridge * 0.34 + 0.12;
      } else if (bId === 11) {
        const stepped = Math.round((baseFbm * 0.7 + macroH * 0.3) * 5) / 5;
        hNorm = hNorm * 0.4 + stepped * 0.6 + 0.08;
      } else if (bId === 10) {
        hNorm += Math.sin(lon * 2.6 + baseFbm * 5.0) * 0.045;
      } else if (decoded.isOcean) {
        hNorm = Math.min(hNorm, surfaceModel.seaLevelNormalized - 0.04 - (1 - macroH) * 0.12);
      }

      let craterRimTint = 0;
      let craterBowlTint = 0;
      if (!decoded.isOcean) {
        for (let c = 0; c < craters.length; c++) {
          const cr = craters[c];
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
      for (let v = 0; v < volcanoes.length; v++) {
        const vc = volcanoes[v];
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
      for (let f = 0; f < fissures.length; f++) {
        const fs = fissures[f];
        const dx = lon - fs.lon;
        const dz = lat - fs.lat;
        const along = Math.abs(dx * fs.sinA - dz * fs.cosA);
        if (along > fs.halfLenDeg) continue;
        const perp = Math.abs(dx * fs.cosA + dz * fs.sinA + (fbm2D(lon * 0.55, lat * 0.55, seed + 211, 3) - 0.5) * 2.2);
        if (perp < 0.85) {
          const endTaper = 1 - along / fs.halfLenDeg;
          const cleft = (1.0 - perp / 0.85) * endTaper;
          hNorm -= cleft * 0.22;
          if (perp < 0.42) {
            fissureWeight = Math.max(fissureWeight, Math.min(1, (0.42 - perp) / 0.18) * endTaper);
          }
        }
      }

      const hClamped = Math.max(0.02, Math.min(1.0, hNorm));
      const hY = Math.max(3, Math.min(H - 10, Math.round(4 + hClamped * 38)));
      solidHeights[cIdx] = hY;

      const [pr, pg, pb] = decoded.pixelRgb;
      colRgb[cIdx * 3] = pr / 255;
      colRgb[cIdx * 3 + 1] = pg / 255;
      colRgb[cIdx * 3 + 2] = pb / 255;

      const isLava = decoded.isLava || lavaWeight > 0.45 || (surfaceModel.isMoltenWorld && fissureWeight > 0.4);
      colFlags[cIdx] =
        (decoded.isIce ? 1 : 0) | (isLava ? 2 : 0) | (decoded.isOcean ? 4 : 0);
      craterRimArr[cIdx] = craterRimTint;
      craterBowlArr[cIdx] = craterBowlTint;
      fissureArr[cIdx] = fissureWeight;

      const colBase = (iz * H) * N + ix;
      for (let iy = 0; iy <= hY; iy++) {
        occ[colBase + iy * N] = iy === hY && isLava && hY >= seaLevelY ? 4 : 1;
      }

      // Deterministic world-space xenoflora trees (multi-voxel trunks + canopies)
      if (
        surfaceModel.hasBiosphere &&
        surfaceModel.isMulticellularLife &&
        !surfaceModel.isNoSurface &&
        hY > seaLevelY + 2 &&
        !decoded.isIce &&
        !isLava &&
        !decoded.isOcean &&
        ix > 4 &&
        ix < N - 5 &&
        iz > 4 &&
        iz < N - 5
      ) {
        const treeRoll = hash3i(lonGridIdx, 99, latGridIdx, seed + 777);
        if (treeRoll > 0.986) {
          const trunkH = treeRoll > 0.994 ? 5 : 3;
          for (let ty = 1; ty <= trunkH; ty++) {
            const yT = hY + ty;
            if (yT < H - 4) occ[(iz * H + yT) * N + ix] = 5; // trunk
          }
          const topCrown = hY + trunkH + 1;
          for (let dy = 0; dy <= 2; dy++) {
            const rad = dy === 2 ? 1 : 2;
            for (let dz = -rad; dz <= rad; dz++) {
              for (let dx = -rad; dx <= rad; dx++) {
                if (Math.abs(dx) + Math.abs(dz) > rad + 1) continue;
                const yy = topCrown + dy;
                if (yy < H - 3) occ[((iz + dz) * H + yy) * N + (ix + dx)] = 6; // canopy
              }
            }
          }
        }
      }

      // Cloud voxels
      if (
        includeClouds &&
        surfaceModel.cloudOpacity > 0.08 &&
        Math.abs(lonGridIdx) % 4 === 0 &&
        Math.abs(latGridIdx) % 4 === 0
      ) {
        const cVal = fbm2D(lon * 0.25 + 11, lat * 0.25 + 23, seed + 901, 3);
        if (cVal * surfaceModel.cloudOpacity > 0.35) {
          occ[(iz * H + (H - 3)) * N + ix] = 3;
        }
      }
    }
  }

  // Slope-based cliff strata, shorelines, snowcaps, crater rims & fissures on surface RGB
  for (let iz = 0; iz < N; iz++) {
    for (let ix = 0; ix < N; ix++) {
      const cIdx = iz * N + ix;
      const hY = solidHeights[cIdx];
      const flags = colFlags[cIdx];
      const isIce = (flags & 1) !== 0;
      const isLava = (flags & 2) !== 0;
      if (isLava) continue;

      const hL = ix > 0 ? solidHeights[iz * N + (ix - 1)] : hY;
      const hR = ix < N - 1 ? solidHeights[iz * N + (ix + 1)] : hY;
      const hU = iz > 0 ? solidHeights[(iz - 1) * N + ix] : hY;
      const hD = iz < N - 1 ? solidHeights[(iz + 1) * N + ix] : hY;
      const maxSlope = Math.max(Math.abs(hY - hL), Math.abs(hY - hR), Math.abs(hY - hU), Math.abs(hY - hD));

      let col: [number, number, number] = [
        colRgb[cIdx * 3],
        colRgb[cIdx * 3 + 1],
        colRgb[cIdx * 3 + 2],
      ];

      if (surfaceModel.hasLiquid && Math.abs(hY - seaLevelY) <= 1 && !isIce) {
        col = mixRgb(col, alluvialRgb, 0.55);
      } else if (hY >= 34) {
        col = mixRgb(col, peakRgb, 0.65);
      } else if (maxSlope >= 2) {
        col = mixRgb(col, mountainRgb, 0.55);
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

  void sampleSurfacePoint(surfaceModel, planet, moon, snappedLat, snappedLon);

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
    trunkRgb,
    cloudRgb,
    centerLat: snappedLat,
    centerLon: snappedLon,
    stepDeg,
    isNoSurface: false,
    hasLiquid: surfaceModel.hasLiquid && !surfaceModel.isNoSurface,
    seaLevelY,
    seaLevelWorldY: seaLevelY - halfY + 0.35,
    seaColorHex,
  };
}
