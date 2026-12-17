/**
 * Zook Astro — Deterministic World-Space Voxel Planetary Surface Generator
 *
 * Uses strictly `surfaceModel.seed` and global `(lon, lat)` coordinates (zero chunk-local seeds)
 * so every coordinate on a planet always generates the exact same craters, volcanoes, ridges,
 * fissures, and flora.
 */

import { PlanetarySurfaceModel, sampleSurfacePoint } from './surfaceGenMath';
import {
  PixelBiomePlanetContext,
  samplePixelBiomeAtLatLon,
} from './pixelBiomeBackup';
import { RealisticPlanetBody } from '../../../core/generation/realisticStarGen';
import { RealisticMoon } from '../../../types/astrophysics';
import { fbm2D, ridgedFbm2D, hash2 } from './terrainNoise';

export interface VoxelGridData {
  mode: 'planet' | 'chunk';
  dimX: number;
  dimY: number;
  dimZ: number;
  halfX: number;
  halfY: number;
  halfZ: number;
  /** Occupancy: 0 = empty, 1 = solid, 2 = liquid, 3 = cloud, 4 = emissive (lava) */
  occ: Uint8Array;
  /** Float32 RGB (0..1) per voxel cell: length = dimX * dimY * dimZ * 3 */
  rgb: Float32Array;
  /** Metadata per surface column or planet shell */
  centerLat: number;
  centerLon: number;
  stepDeg: number;
  planetRadius: number;
  hasLiquid: boolean;
  seaLevelWorldY: number;
  seaSphereRadius: number;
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
 * Generates a deterministic 3D voxel planet grid using strictly `surfaceModel.seed`.
 */
export function generateVoxelPlanetGrid(
  surfaceModel: PlanetarySurfaceModel,
  pixelBuffer: { width: number; height: number; pixels: Uint8ClampedArray },
  planetCtx: PixelBiomePlanetContext,
  options: { radius?: number; includeClouds?: boolean } = {}
): VoxelGridData {
  const R = Math.max(16, Math.min(42, options.radius ?? 32));
  const includeClouds = options.includeClouds ?? true;
  const pad = 4;
  const dim = (R + pad) * 2 + 1;
  const half = R + pad;

  const occ = new Uint8Array(dim * dim * dim);
  const rgb = new Float32Array(dim * dim * dim * 3);

  const reliefAmp = surfaceModel.isNoSurface ? 0.6 : Math.max(3.4, R * 0.22);
  const baseRadius = R - reliefAmp * 0.45;
  const seaRadius = baseRadius + surfaceModel.seaLevelNormalized * reliefAmp;
  const cloudShellRadius = R + 2.2;

  for (let vz = -half; vz <= half; vz++) {
    for (let vy = -half; vy <= half; vy++) {
      for (let vx = -half; vx <= half; vx++) {
        const dist = Math.hypot(vx, vy, vz);
        if (dist > R + pad - 0.3 || dist < baseRadius - 2.5) continue;

        const lat = (Math.asin(Math.max(-1, Math.min(1, vy / (dist || 1)))) * 180) / Math.PI;
        const lon = (Math.atan2(vx, vz) * 180) / Math.PI;

        const hNorm = sampleGridBilinear(surfaceModel.hypsometry, lat, lon);
        const craterVal = surfaceModel.isNoSurface ? 0 : sampleGridBilinear(surfaceModel.craterGrid, lat, lon);
        const volcVal = surfaceModel.isNoSurface ? 0 : sampleGridBilinear(surfaceModel.volcanoGrid, lat, lon);
        const fracVal = surfaceModel.isNoSurface ? 0 : sampleGridBilinear(surfaceModel.fractureGrid, lat, lon);

        const landformMod =
          (volcVal > 0.25 ? volcVal * 0.14 : 0) -
          (craterVal > 0.2 ? craterVal * 0.08 : 0) -
          (fracVal > 0.25 ? fracVal * 0.09 : 0);

        const solidRadius = surfaceModel.isNoSurface
          ? R - 0.5 + (hNorm - 0.5) * 0.8
          : baseRadius + Math.max(0.02, Math.min(1.15, hNorm + landformMod)) * reliefAmp;

        const gx = vx + half;
        const gy = vy + half;
        const gz = vz + half;
        const idx = (gz * dim + gy) * dim + gx;

        if (dist <= solidRadius) {
          const isActiveLava = volcVal > 0.95 || (surfaceModel.isMoltenWorld && fracVal > 0.65);
          occ[idx] = isActiveLava ? 4 : 1;
          if (dist >= solidRadius - 2.0) {
            const decoded = samplePixelBiomeAtLatLon(lat, lon, pixelBuffer, planetCtx, true);
            const [pr, pg, pb] = decoded.pixelRgb;
            rgb[idx * 3] = isActiveLava ? 1.0 : pr / 255;
            rgb[idx * 3 + 1] = isActiveLava ? 0.42 : pg / 255;
            rgb[idx * 3 + 2] = isActiveLava ? 0.06 : pb / 255;
          }
        } else if (surfaceModel.hasLiquid && !surfaceModel.isNoSurface && dist <= seaRadius) {
          occ[idx] = 2;
          const [sr, sg, sb] = surfaceModel.seaPalette.shallowRgb;
          rgb[idx * 3] = sr / 255;
          rgb[idx * 3 + 1] = sg / 255;
          rgb[idx * 3 + 2] = sb / 255;
        } else if (
          includeClouds &&
          !surfaceModel.isNoSurface &&
          surfaceModel.cloudOpacity > 0.04 &&
          Math.abs(dist - cloudShellRadius) <= 0.55
        ) {
          const cVal = sampleGridBilinear(surfaceModel.cloudGrid, lat, lon);
          if (cVal * surfaceModel.cloudOpacity > 0.28) {
            occ[idx] = 3;
            const [cr, cg, cb] = surfaceModel.atmospherePalette.cloudRgb;
            rgb[idx * 3] = cr / 255;
            rgb[idx * 3 + 1] = cg / 255;
            rgb[idx * 3 + 2] = cb / 255;
          }
        }
      }
    }
  }

  const [sr, sg, sb] = surfaceModel.seaPalette.shallowRgb;
  const seaColorHex = `#${sr.toString(16).padStart(2, '0')}${sg.toString(16).padStart(2, '0')}${sb
    .toString(16)
    .padStart(2, '0')}`;

  return {
    mode: 'planet',
    dimX: dim,
    dimY: dim,
    dimZ: dim,
    halfX: half,
    halfY: half,
    halfZ: half,
    occ,
    rgb,
    centerLat: 0,
    centerLon: 0,
    stepDeg: 1,
    planetRadius: R,
    hasLiquid: surfaceModel.hasLiquid && !surfaceModel.isNoSurface,
    seaLevelWorldY: 0,
    seaSphereRadius: seaRadius,
    seaColorHex,
  };
}

/**
 * World-space deterministic spatial cell lookup for craters, volcanoes, and fissures.
 * Guarantees that any `(lon, lat)` coordinate on the planet ALWAYS has the exact same landforms.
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

  // 1. Hero & Secondary Craters in 8-deg and 4-deg world-space grid cells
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
        const spawnRoll = hash2(cx, cy, seed + 37);
        if (spawnRoll < effCraterIntensity * 0.85) {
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
      for (let cx = lon0 === sLon0 ? sLon0 : sLon0; cx <= sLon1; cx++) {
        const spawnRoll = hash2(cx, cy, seed + 101);
        if (spawnRoll < effCraterIntensity * 0.55) {
          const wLon = cx * secCell + hash2(cx, cy, seed + 107) * secCell;
          const wLat = cy * secCell + hash2(cx, cy, seed + 113) * secCell;
          if (wLat < -88 || wLat > 88) continue;
          const radDeg = 0.55 + hash2(cx, cy, seed + 127) * 0.95;
          craters.push({
            lon: wLon,
            lat: wLat,
            radDeg,
            depth: 0.07 + hash2(cx, cy, seed + 131) * 0.07,
            hasCentralPeak: false,
          });
        }
      }
    }
  }

  // 2. Volcanic Cones in 10-deg world-space cells
  if (hasVolcanoes) {
    const vCell = 10;
    const lat0 = Math.floor((minLat - 6) / vCell);
    const lat1 = Math.ceil((maxLat + 6) / vCell);
    const lon0 = Math.floor((minLon - 6) / vCell);
    const lon1 = Math.ceil((maxLon + 6) / vCell);
    for (let cy = lat0; cy <= lat1; cy++) {
      for (let cx = lon0; cx <= lon1; cx++) {
        if (hash2(cx, cy, seed + 211) < 0.72) {
          const wLon = cx * vCell + hash2(cx, cy, seed + 223) * vCell;
          const wLat = cy * vCell + hash2(cx, cy, seed + 227) * vCell;
          volcanoes.push({
            lon: wLon,
            lat: wLat,
            radDeg: 2.0 + hash2(cx, cy, seed + 233) * 2.2,
            height: 0.28 + hash2(cx, cy, seed + 241) * 0.18,
          });
        }
      }
    }
  }

  // 3. Tectonic / Cryotectonic Fissures in 12-deg world-space cells
  if (hasFissures) {
    const fCell = 12;
    const lat0 = Math.floor((minLat - 8) / fCell);
    const lat1 = Math.ceil((maxLat + 8) / fCell);
    const lon0 = Math.floor((minLon - 8) / fCell);
    const lon1 = Math.ceil((maxLon + 8) / fCell);
    for (let cy = lat0; cy <= lat1; cy++) {
      for (let cx = lon0; cx <= lon1; cx++) {
        if (hash2(cx, cy, seed + 307) < 0.65) {
          const wLon = cx * fCell + hash2(cx, cy, seed + 311) * fCell;
          const wLat = cy * fCell + hash2(cx, cy, seed + 313) * fCell;
          const ang = hash2(cx, cy, seed + 317) * Math.PI;
          fissures.push({
            lon: wLon,
            lat: wLat,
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
 * Generates a deterministic 68x68 local 3D voxel terrain chunk quantized to the planet's
 * global `(lon, lat)` grid so every voxel position is 100% consistent across selections.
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
): VoxelGridData {
  const N = Math.max(48, Math.min(128, options.chunkSize ?? 104));
  const includeClouds = options.includeClouds ?? true;
  const half = Math.floor(N / 2);
  const H = 48;
  const halfY = 14;
  const stepDeg = 0.16; // High-res global 0.16-deg voxel lattice
  const seed = surfaceModel.seed;

  // Snap center to global 0.25-deg lattice so voxel columns never jitter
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
  const rgb = new Float32Array(N * H * N * 3);
  const setVoxel = (ix: number, iy: number, iz: number, type: number, col: [number, number, number]) => {
    if (ix < 0 || ix >= N || iy < 0 || iy >= H || iz < 0 || iz >= N) return;
    const idx = (iz * H + iy) * N + ix;
    occ[idx] = type;
    rgb[idx * 3] = col[0];
    rgb[idx * 3 + 1] = col[1];
    rgb[idx * 3 + 2] = col[2];
  };

  const solidHeights = new Int32Array(N * N);
  const seaLevelY =
    surfaceModel.hasLiquid && !surfaceModel.isNoSurface
      ? Math.max(5, Math.round(6 + surfaceModel.seaLevelNormalized * 22))
      : 0;

  const basaltRgb = hexToRgb01(surfaceModel.compositionPalette.basaltHex);
  const mountainRgb = hexToRgb01(surfaceModel.compositionPalette.mountainHex);
  const peakRgb = hexToRgb01(surfaceModel.compositionPalette.peakHex);
  const alluvialRgb = hexToRgb01(surfaceModel.compositionPalette.alluvialHex);
  const lowRgb = surfaceModel.compositionPalette.lowlandRgb.map((v) => v / 255) as [number, number, number];
  const seaRgb = surfaceModel.seaPalette.deepRgb.map((v) => v / 255) as [number, number, number];
  const shalRgb = surfaceModel.seaPalette.shallowRgb.map((v) => v / 255) as [number, number, number];

  const colMeta: Array<{
    lat: number;
    lon: number;
    hY: number;
    isIce: boolean;
    isLava: boolean;
    isOcean: boolean;
    col: [number, number, number];
    fissureWeight: number;
    craterRimTint: number;
    craterBowlTint: number;
    lavaWeight: number;
  }> = new Array(N * N);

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

      // Global world-space noise coordinates
      const baseFbm = fbm2D(lon * 0.34, lat * 0.34, seed, 5);
      const ridge = ridgedFbm2D(lon * 0.42, lat * 0.42, seed + 79, 4);
      const fine = fbm2D(lon * 1.35, lat * 1.35, seed + 151, 3) - 0.5;

      let hNorm = macroH * 0.62 + baseFbm * 0.24 + fine * 0.08;
      if (bId === 12 || bId === 13) {
        hNorm += ridge * 0.34 + 0.12;
      } else if (bId === 11) {
        const stepped = Math.round((baseFbm * 0.7 + macroH * 0.3) * 5) / 5;
        hNorm = hNorm * 0.4 + stepped * 0.6 + 0.08;
      } else if (bId === 10) {
        hNorm += Math.sin(lon * 2.2 + baseFbm * 5.0) * 0.045;
      } else if (decoded.isOcean) {
        hNorm = Math.min(hNorm, surfaceModel.seaLevelNormalized - 0.04 - (1 - macroH) * 0.12);
      }

      // World-space craters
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

      // World-space volcanoes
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

      // World-space tectonic / cryotectonic fissures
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
      const hY = Math.max(3, Math.min(H - 8, Math.round(4 + hClamped * 30)));
      solidHeights[cIdx] = hY;

      const [pr, pg, pb] = decoded.pixelRgb;
      const isLava = decoded.isLava || lavaWeight > 0.45 || (surfaceModel.isMoltenWorld && fissureWeight > 0.4);
      colMeta[cIdx] = {
        lat,
        lon,
        hY,
        isIce: decoded.isIce,
        isLava,
        isOcean: decoded.isOcean,
        col: [pr / 255, pg / 255, pb / 255],
        fissureWeight,
        craterRimTint,
        craterBowlTint,
        lavaWeight,
      };

      // Populate strata + surface + water
      for (let iy = 0; iy <= hY; iy++) {
        if (iy === hY && isLava && hY >= seaLevelY) {
          setVoxel(ix, iy, iz, 4, [1.0, 0.44 + lavaWeight * 0.25, 0.08]);
        } else if (iy <= 2) {
          setVoxel(ix, iy, iz, 1, basaltRgb);
        } else if (iy < hY - 1) {
          setVoxel(ix, iy, iz, 1, mixRgb(basaltRgb, lowRgb, iy % 3 === 0 ? 0.72 : 0.88));
        } else if (iy === hY && seaLevelY > hY) {
          setVoxel(ix, iy, iz, 1, mixRgb(alluvialRgb, lowRgb, 0.5));
        } else {
          setVoxel(ix, iy, iz, 1, colMeta[cIdx].col);
        }
      }

      if (surfaceModel.hasLiquid && !surfaceModel.isNoSurface && seaLevelY > hY) {
        const depthRatio = Math.min(1, (seaLevelY - hY) / 8);
        const wCol = mixRgb(shalRgb, seaRgb, depthRatio);
        for (let iy = hY + 1; iy <= seaLevelY; iy++) {
          setVoxel(ix, iy, iz, 2, wCol);
        }
      }

      // Deterministic world-space xenoflora trees
      if (
        surfaceModel.hasBiosphere &&
        surfaceModel.isMulticellularLife &&
        !surfaceModel.isNoSurface &&
        hY > seaLevelY + 1 &&
        !decoded.isIce &&
        !isLava &&
        !decoded.isOcean &&
        ix > 2 &&
        ix < N - 3 &&
        iz > 2 &&
        iz < N - 3
      ) {
        const treeRoll = hash3i(lonGridIdx, 99, latGridIdx, seed + 777);
        if (treeRoll > 0.964) {
          const [fr, fg, fb] = surfaceModel.floraPalette.highRgb.map((v) => v / 255);
          const trunkH = treeRoll > 0.985 ? 3 : 2;
          for (let ty = 1; ty <= trunkH; ty++) {
            setVoxel(ix, hY + ty, iz, 1, [0.34, 0.25, 0.18]);
          }
          const topCrown = hY + trunkH + 1;
          const canopyOffsets = [
            [0, 0, 0],
            [1, 0, 0],
            [-1, 0, 0],
            [0, 0, 1],
            [0, 0, -1],
            [1, 0, 1],
            [-1, 0, -1],
            [0, 1, 0],
          ];
          for (const [dx, dy, dz] of canopyOffsets) {
            setVoxel(ix + dx, topCrown + dy, iz + dz, 1, [fr, fg, fb]);
          }
        }
      }

      // Deterministic world-space cloud voxels
      if (includeClouds && surfaceModel.cloudOpacity > 0.08 && Math.abs(lonGridIdx) % 2 === 0 && Math.abs(latGridIdx) % 2 === 0) {
        const cVal = fbm2D(lon * 0.25 + 11, lat * 0.25 + 23, seed + 901, 3);
        if (cVal * surfaceModel.cloudOpacity > 0.35) {
          const [cr, cg, cb] = surfaceModel.atmospherePalette.cloudRgb;
          setVoxel(ix, H - 3, iz, 3, [cr / 255, cg / 255, cb / 255]);
        }
      }
    }
  }

  // Slope-based cliff strata, shorelines, snowcaps, crater rims & fissures on top voxels
  for (let iz = 0; iz < N; iz++) {
    for (let ix = 0; ix < N; ix++) {
      const cIdx = iz * N + ix;
      const m = colMeta[cIdx];
      const hY = m.hY;
      const hL = ix > 0 ? solidHeights[iz * N + (ix - 1)] : hY;
      const hR = ix < N - 1 ? solidHeights[iz * N + (ix + 1)] : hY;
      const hU = iz > 0 ? solidHeights[(iz - 1) * N + ix] : hY;
      const hD = iz < N - 1 ? solidHeights[(iz + 1) * N + ix] : hY;
      const maxSlope = Math.max(Math.abs(hY - hL), Math.abs(hY - hR), Math.abs(hY - hU), Math.abs(hY - hD));

      let col = m.col;
      if (surfaceModel.hasLiquid && Math.abs(hY - seaLevelY) <= 1 && !m.isIce) {
        col = mixRgb(col, alluvialRgb, 0.55);
      } else if (hY >= 20 && !m.isLava) {
        col = mixRgb(col, peakRgb, 0.65);
      } else if (maxSlope >= 2) {
        col = mixRgb(col, mountainRgb, 0.55);
      }
      if (m.craterRimTint > 0.15) col = mixRgb(col, peakRgb, m.craterRimTint * 0.42);
      else if (m.craterBowlTint > 0.25) col = mixRgb(col, basaltRgb, m.craterBowlTint * 0.32);
      if (m.fissureWeight > 0.25 && surfaceModel.isIcyWorld) {
        col = mixRgb(col, [0.23, 0.52, 0.68], m.fissureWeight * 0.75);
      }

      if (!m.isLava && hY >= seaLevelY) {
        const idx = (iz * H + hY) * N + ix;
        rgb[idx * 3] = col[0];
        rgb[idx * 3 + 1] = col[1];
        rgb[idx * 3 + 2] = col[2];
      }
    }
  }

  void sampleSurfacePoint(surfaceModel, planet, moon, snappedLat, snappedLon);

  const [sr, sg, sb] = surfaceModel.seaPalette.shallowRgb;
  const seaColorHex = `#${sr.toString(16).padStart(2, '0')}${sg.toString(16).padStart(2, '0')}${sb
    .toString(16)
    .padStart(2, '0')}`;

  return {
    mode: 'chunk',
    dimX: N,
    dimY: H,
    dimZ: N,
    halfX: half,
    halfY,
    halfZ: half,
    occ,
    rgb,
    centerLat: snappedLat,
    centerLon: snappedLon,
    stepDeg,
    planetRadius: 0,
    hasLiquid: surfaceModel.hasLiquid && !surfaceModel.isNoSurface,
    seaLevelWorldY: seaLevelY - halfY + 0.35,
    seaSphereRadius: 0,
    seaColorHex,
  };
}
