/**
 * Zook Astro — Voxel Planetary Surface Generator
 *
 * Generates surface-culled 3D voxel representations of planets in two modes:
 *  1. Global Voxel Planet (3D integer-lattice sphere modulated by hypsometry, sea level & pixel biomes)
 *  2. Local Voxel Terrain Chunk (44x44 column strata with bedrock, regolith, flora, ocean & clouds)
 *
 * Uses 6-neighbor face culling so only exposed surface voxels are emitted for single-draw-call
 * Three.js InstancedMesh rendering at 60 FPS.
 */

import { PlanetarySurfaceModel, sampleSurfacePoint } from './surfaceGenMath';
import {
  PixelBiomePlanetContext,
  samplePixelBiomeAtLatLon,
} from './pixelBiomeBackup';
import { RealisticPlanetBody } from '../../../core/generation/realisticStarGen';
import { RealisticMoon } from '../../../types/astrophysics';

export interface VoxelInstance {
  x: number;
  y: number;
  z: number;
  r: number; // 0..1
  g: number; // 0..1
  b: number; // 0..1
  lat: number;
  lon: number;
  biomeName: string;
  stratum: string;
}

export interface VoxelSurfaceResult {
  solidVoxels: VoxelInstance[];
  liquidVoxels: VoxelInstance[];
  cloudVoxels: VoxelInstance[];
  totalSampledColumns: number;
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

function valueNoise2D(x: number, y: number, seed: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const a = hash3i(ix, iy, 0, seed);
  const b = hash3i(ix + 1, iy, 0, seed);
  const c = hash3i(ix, iy + 1, 0, seed);
  const d = hash3i(ix + 1, iy + 1, 0, seed);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}

function fbm2(x: number, y: number, seed: number, octaves = 3): number {
  let val = 0;
  let amp = 0.5;
  let freq = 1;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    val += valueNoise2D(x * freq, y * freq, seed + i * 97) * amp;
    norm += amp;
    amp *= 0.5;
    freq *= 2.05;
  }
  return val / norm;
}

function sampleHypsometryBilinear(
  hypsometry: Float32Array,
  latDeg: number,
  lonDeg: number
): number {
  const normLon = ((((lonDeg + 180) % 360) + 360) % 360);
  const normLat = Math.max(0, Math.min(179.99, 90 - latDeg));
  const x0 = Math.floor(normLon) % 360;
  const x1 = (x0 + 1) % 360;
  const y0 = Math.floor(normLat);
  const y1 = Math.min(179, y0 + 1);
  const fx = normLon - Math.floor(normLon);
  const fy = normLat - y0;

  const h00 = hypsometry[y0 * 360 + x0];
  const h10 = hypsometry[y0 * 360 + x1];
  const h01 = hypsometry[y1 * 360 + x0];
  const h11 = hypsometry[y1 * 360 + x1];

  const h0 = h00 + (h10 - h00) * fx;
  const h1 = h01 + (h11 - h01) * fx;
  return h0 + (h1 - h0) * fy;
}

function sampleCloudBilinear(
  cloudGrid: Float32Array,
  latDeg: number,
  lonDeg: number
): number {
  const normLon = ((((lonDeg + 180) % 360) + 360) % 360);
  const normLat = Math.max(0, Math.min(179.99, 90 - latDeg));
  const x0 = Math.floor(normLon) % 360;
  const y0 = Math.floor(normLat);
  return cloudGrid[y0 * 360 + x0] ?? 0;
}

/**
 * Generates a 3D integer-lattice voxel planet sphere with 6-neighbor surface culling.
 */
export function generateVoxelPlanet(
  surfaceModel: PlanetarySurfaceModel,
  pixelBuffer: { width: number; height: number; pixels: Uint8ClampedArray },
  planetCtx: PixelBiomePlanetContext,
  options: { radius?: number; includeClouds?: boolean } = {}
): VoxelSurfaceResult {
  const R = Math.max(12, Math.min(34, options.radius ?? 22));
  const includeClouds = options.includeClouds ?? true;
  const pad = 4;
  const dim = (R + pad) * 2 + 1;
  const half = R + pad;

  // Occupancy grid: 0 = empty, 1 = solid, 2 = liquid, 3 = cloud
  const grid = new Uint8Array(dim * dim * dim);
  const cellData = new Map<
    number,
    { r: number; g: number; b: number; lat: number; lon: number; biomeName: string; stratum: string }
  >();

  const reliefAmp = surfaceModel.isNoSurface ? 0.6 : Math.max(2.5, R * 0.19);
  const baseRadius = R - reliefAmp * 0.45;
  const seaRadius = baseRadius + surfaceModel.seaLevelNormalized * reliefAmp;
  const cloudShellRadius = R + 2.1;

  for (let vz = -half; vz <= half; vz++) {
    for (let vy = -half; vy <= half; vy++) {
      for (let vx = -half; vx <= half; vx++) {
        const dist = Math.hypot(vx, vy, vz);
        if (dist > R + pad - 0.3 || dist < baseRadius - 2.0) continue;

        const lat = (Math.asin(Math.max(-1, Math.min(1, vy / (dist || 1)))) * 180) / Math.PI;
        const lon = (Math.atan2(vx, vz) * 180) / Math.PI;

        const hNorm = sampleHypsometryBilinear(surfaceModel.hypsometry, lat, lon);
        const solidRadius = surfaceModel.isNoSurface
          ? R - 0.5 + (hNorm - 0.5) * 0.8
          : baseRadius + hNorm * reliefAmp;

        const gx = vx + half;
        const gy = vy + half;
        const gz = vz + half;
        const idx = (gz * dim + gy) * dim + gx;

        if (dist <= solidRadius) {
          grid[idx] = 1;
          // Only compute biome/color for voxels near the outer shell
          if (dist >= solidRadius - 1.8) {
            const decoded = samplePixelBiomeAtLatLon(lat, lon, pixelBuffer, planetCtx, true);
            const jitter = (hash3i(vx, vy, vz, surfaceModel.seed) - 0.5) * 0.06;
            const [pr, pg, pb] = decoded.pixelRgb;
            cellData.set(idx, {
              r: Math.max(0, Math.min(1, pr / 255 + jitter)),
              g: Math.max(0, Math.min(1, pg / 255 + jitter)),
              b: Math.max(0, Math.min(1, pb / 255 + jitter)),
              lat: +lat.toFixed(1),
              lon: +lon.toFixed(1),
              biomeName: decoded.biomeName,
              stratum: decoded.isLava ? 'Magma Crust' : decoded.isIce ? 'Glacial Shell' : 'Planetary Crust',
            });
          }
        } else if (surfaceModel.hasLiquid && !surfaceModel.isNoSurface && dist <= seaRadius) {
          grid[idx] = 2;
          if (dist >= seaRadius - 1.5) {
            const decoded = samplePixelBiomeAtLatLon(lat, lon, pixelBuffer, planetCtx, true);
            const [sr, sg, sb] = surfaceModel.seaPalette.shallowRgb;
            cellData.set(idx, {
              r: sr / 255,
              g: sg / 255,
              b: sb / 255,
              lat: +lat.toFixed(1),
              lon: +lon.toFixed(1),
              biomeName: decoded.biomeName,
              stratum: `${surfaceModel.seaPalette.displayName} Ocean`,
            });
          }
        } else if (
          includeClouds &&
          !surfaceModel.isNoSurface &&
          surfaceModel.cloudOpacity > 0.04 &&
          Math.abs(dist - cloudShellRadius) <= 0.55
        ) {
          const cVal = sampleCloudBilinear(surfaceModel.cloudGrid, lat, lon);
          if (cVal * surfaceModel.cloudOpacity > 0.28) {
            grid[idx] = 3;
            const [cr, cg, cb] = surfaceModel.atmospherePalette.cloudRgb;
            cellData.set(idx, {
              r: cr / 255,
              g: cg / 255,
              b: cb / 255,
              lat: +lat.toFixed(1),
              lon: +lon.toFixed(1),
              biomeName: 'Atmospheric Cloud Layer',
              stratum: 'Tropospheric Cloud',
            });
          }
        }
      }
    }
  }

  // 6-neighbor surface culling
  const solidVoxels: VoxelInstance[] = [];
  const liquidVoxels: VoxelInstance[] = [];
  const cloudVoxels: VoxelInstance[] = [];
  const dirs = [
    [1, 0, 0],
    [-1, 0, 0],
    [0, 1, 0],
    [0, -1, 0],
    [0, 0, 1],
    [0, 0, -1],
  ];

  for (const [idx, info] of cellData.entries()) {
    const type = grid[idx];
    const gx = idx % dim;
    const gy = Math.floor(idx / dim) % dim;
    const gz = Math.floor(idx / (dim * dim));

    let exposed = false;
    for (let d = 0; d < 6; d++) {
      const nx = gx + dirs[d][0];
      const ny = gy + dirs[d][1];
      const nz = gz + dirs[d][2];
      if (nx < 0 || nx >= dim || ny < 0 || ny >= dim || nz < 0 || nz >= dim) {
        exposed = true;
        break;
      }
      const nType = grid[(nz * dim + ny) * dim + nx];
      if (type === 1 && (nType === 0 || nType === 2 || nType === 3)) {
        exposed = true;
        break;
      }
      if (type === 2 && (nType === 0 || nType === 3)) {
        exposed = true;
        break;
      }
      if (type === 3 && nType === 0) {
        exposed = true;
        break;
      }
    }

    if (!exposed) continue;
    const voxel: VoxelInstance = {
      x: gx - half,
      y: gy - half,
      z: gz - half,
      r: info.r,
      g: info.g,
      b: info.b,
      lat: info.lat,
      lon: info.lon,
      biomeName: info.biomeName,
      stratum: info.stratum,
    };

    if (type === 1) solidVoxels.push(voxel);
    else if (type === 2) liquidVoxels.push(voxel);
    else if (type === 3) cloudVoxels.push(voxel);
  }

  return {
    solidVoxels,
    liquidVoxels,
    cloudVoxels,
    totalSampledColumns: solidVoxels.length + liquidVoxels.length,
  };
}

/**
 * Generates a 44x44 local 3D voxel terrain chunk centered at `(centerLat, centerLon)`,
 * complete with bedrock strata, topsoil/regolith, pixel-decoded biome surface, ocean columns,
 * and procedural voxel flora on biosphere worlds.
 */
export function generateVoxelTerrainChunk(
  surfaceModel: PlanetarySurfaceModel,
  pixelBuffer: { width: number; height: number; pixels: Uint8ClampedArray },
  planetCtx: PixelBiomePlanetContext,
  planet: RealisticPlanetBody,
  moon: RealisticMoon | null | undefined,
  centerLat: number,
  centerLon: number,
  options: { chunkSize?: number; includeClouds?: boolean } = {}
): VoxelSurfaceResult {
  const N = Math.max(24, Math.min(56, options.chunkSize ?? 42));
  const includeClouds = options.includeClouds ?? true;
  const half = Math.floor(N / 2);
  const maxHeight = 24;
  const spanDeg = 14; // 14x14 deg regional slice

  // Precompute column heights & biomes
  const solidHeights = new Int32Array(N * N);
  const seaLevelY = surfaceModel.hasLiquid && !surfaceModel.isNoSurface
    ? Math.max(2, Math.round(3 + surfaceModel.seaLevelNormalized * 14))
    : 0;

  const colBiomes: Array<{
    lat: number;
    lon: number;
    biomeName: string;
    r: number;
    g: number;
    b: number;
    isIce: boolean;
    isLava: boolean;
    isOcean: boolean;
  }> = new Array(N * N);

  const solidVoxels: VoxelInstance[] = [];
  const liquidVoxels: VoxelInstance[] = [];
  const cloudVoxels: VoxelInstance[] = [];

  // 3D occupancy for culling
  const H = maxHeight + 6;
  const grid = new Uint8Array(N * H * N);
  const setOcc = (ix: number, iy: number, iz: number, val: number) => {
    if (ix < 0 || ix >= N || iy < 0 || iy >= H || iz < 0 || iz >= N) return;
    grid[(iz * H + iy) * N + ix] = val;
  };
  const getOcc = (ix: number, iy: number, iz: number): number => {
    if (ix < 0 || ix >= N || iy < 0 || iy >= H || iz < 0 || iz >= N) return 0;
    return grid[(iz * H + iy) * N + ix];
  };

  for (let iz = 0; iz < N; iz++) {
    const lat = Math.max(-89.9, Math.min(89.9, centerLat + ((half - iz) / N) * spanDeg));
    for (let ix = 0; ix < N; ix++) {
      const lon = centerLon + ((ix - half) / N) * spanDeg;
      const cIdx = iz * N + ix;

      const macroH = sampleHypsometryBilinear(surfaceModel.hypsometry, lat, lon);
      const microNoise = fbm2(ix * 0.14 + centerLon * 2, iz * 0.14 + centerLat * 2, surfaceModel.seed + 313, 3);
      const combinedH = Math.max(0.02, Math.min(1, macroH * 0.78 + microNoise * 0.22));
      const hY = Math.max(1, Math.min(maxHeight - 2, Math.round(2 + combinedH * 15)));
      solidHeights[cIdx] = hY;

      const decoded = samplePixelBiomeAtLatLon(lat, lon, pixelBuffer, planetCtx, true);
      const [pr, pg, pb] = decoded.pixelRgb;
      colBiomes[cIdx] = {
        lat: +lat.toFixed(2),
        lon: +lon.toFixed(2),
        biomeName: decoded.biomeName,
        r: pr / 255,
        g: pg / 255,
        b: pb / 255,
        isIce: decoded.isIce,
        isLava: decoded.isLava,
        isOcean: decoded.isOcean,
      };

      for (let iy = 0; iy <= hY; iy++) {
        setOcc(ix, iy, iz, 1);
      }
      if (surfaceModel.hasLiquid && !surfaceModel.isNoSurface && seaLevelY > hY) {
        for (let iy = hY + 1; iy <= seaLevelY; iy++) {
          setOcc(ix, iy, iz, 2);
        }
      }
    }
  }

  // Emit exposed solid & liquid voxels with strata coloring
  const [basaltR, basaltG, basaltB] = [0.22, 0.23, 0.27];
  const [lowR, lowG, lowB] = surfaceModel.compositionPalette.lowlandRgb.map((v) => v / 255);
  const [seaR, seaG, seaB] = surfaceModel.seaPalette.deepRgb.map((v) => v / 255);
  const [shalR, shalG, shalB] = surfaceModel.seaPalette.shallowRgb.map((v) => v / 255);

  const dirs = [
    [1, 0, 0],
    [-1, 0, 0],
    [0, 1, 0],
    [0, -1, 0],
    [0, 0, 1],
    [0, 0, -1],
  ];

  for (let iz = 0; iz < N; iz++) {
    for (let ix = 0; ix < N; ix++) {
      const cIdx = iz * N + ix;
      const hY = solidHeights[cIdx];
      const info = colBiomes[cIdx];
      const topY = Math.max(hY, seaLevelY);

      for (let iy = 0; iy <= topY; iy++) {
        const occ = getOcc(ix, iy, iz);
        if (occ === 0) continue;

        let exposed = iy === topY || ix === 0 || ix === N - 1 || iz === 0 || iz === N - 1;
        if (!exposed) {
          for (let d = 0; d < 6; d++) {
            const nOcc = getOcc(ix + dirs[d][0], iy + dirs[d][1], iz + dirs[d][2]);
            if (occ === 1 && nOcc !== 1) {
              exposed = true;
              break;
            }
            if (occ === 2 && nOcc === 0) {
              exposed = true;
              break;
            }
          }
        }
        if (!exposed) continue;

        if (occ === 1) {
          let r = info.r;
          let g = info.g;
          let b = info.b;
          let stratum = 'Surface Biome';

          if (iy <= 1) {
            r = basaltR;
            g = basaltG;
            b = basaltB;
            stratum = 'Deep Bedrock';
          } else if (iy < hY - 1) {
            r = lowR * 0.72 + basaltR * 0.28;
            g = lowG * 0.72 + basaltG * 0.28;
            b = lowB * 0.72 + basaltB * 0.28;
            stratum = 'Crustal Regolith';
          } else if (iy === hY && seaLevelY > hY) {
            r = lowR * 0.8;
            g = lowG * 0.8;
            b = lowB * 0.8;
            stratum = 'Seafloor Sediment';
          } else {
            const shade = (hash3i(ix, iy, iz, surfaceModel.seed) - 0.5) * 0.05;
            r = Math.max(0, Math.min(1, r + shade));
            g = Math.max(0, Math.min(1, g + shade));
            b = Math.max(0, Math.min(1, b + shade));
          }

          solidVoxels.push({
            x: ix - half,
            y: iy - 4,
            z: iz - half,
            r,
            g,
            b,
            lat: info.lat,
            lon: info.lon,
            biomeName: info.biomeName,
            stratum,
          });
        } else if (occ === 2) {
          const depthRatio = Math.min(1, (seaLevelY - hY) / 7);
          liquidVoxels.push({
            x: ix - half,
            y: iy - 4,
            z: iz - half,
            r: shalR + (seaR - shalR) * depthRatio,
            g: shalG + (seaG - shalG) * depthRatio,
            b: shalB + (seaB - shalB) * depthRatio,
            lat: info.lat,
            lon: info.lon,
            biomeName: info.biomeName,
            stratum: `${surfaceModel.seaPalette.displayName} Column`,
          });
        }
      }

      // Procedural voxel flora / trees on land when biosphere is active
      if (
        surfaceModel.hasBiosphere &&
        surfaceModel.isMulticellularLife &&
        !surfaceModel.isNoSurface &&
        hY >= seaLevelY &&
        !info.isIce &&
        !info.isLava &&
        !info.isOcean &&
        ix > 1 &&
        ix < N - 2 &&
        iz > 1 &&
        iz < N - 2
      ) {
        const treeRoll = hash3i(ix, 99, iz, surfaceModel.seed + 777);
        if (treeRoll > 0.945) {
          const [fr, fg, fb] = surfaceModel.floraPalette.highRgb.map((v) => v / 255);
          const trunkColor = [0.32, 0.24, 0.18];
          solidVoxels.push({
            x: ix - half,
            y: hY + 1 - 4,
            z: iz - half,
            r: trunkColor[0],
            g: trunkColor[1],
            b: trunkColor[2],
            lat: info.lat,
            lon: info.lon,
            biomeName: info.biomeName,
            stratum: 'Xenoflora Trunk',
          });
          // Canopy cross
          const canopyOffsets = [
            [0, 2, 0],
            [1, 2, 0],
            [-1, 2, 0],
            [0, 2, 1],
            [0, 2, -1],
            [0, 3, 0],
          ];
          for (const [dx, dy, dz] of canopyOffsets) {
            solidVoxels.push({
              x: ix - half + dx,
              y: hY + dy - 4,
              z: iz - half + dz,
              r: fr,
              g: fg,
              b: fb,
              lat: info.lat,
              lon: info.lon,
              biomeName: info.biomeName,
              stratum: `${surfaceModel.floraPalette.pigmentName} Canopy`,
            });
          }
        }
      }

      // Optional cloud voxels floating above the chunk
      if (includeClouds && surfaceModel.cloudOpacity > 0.08 && ix % 2 === 0 && iz % 2 === 0) {
        const cVal = fbm2(ix * 0.09 + 11, iz * 0.09 + 23, surfaceModel.seed + 901, 2);
        if (cVal * surfaceModel.cloudOpacity > 0.34) {
          const [cr, cg, cb] = surfaceModel.atmospherePalette.cloudRgb.map((v) => v / 255);
          cloudVoxels.push({
            x: ix - half,
            y: maxHeight - 2,
            z: iz - half,
            r: cr,
            g: cg,
            b: cb,
            lat: info.lat,
            lon: info.lon,
            biomeName: 'Tropospheric Cloud Deck',
            stratum: 'Cloud Voxel',
          });
        }
      }
    }
  }

  // Keep reference to sampleSurfacePoint for parity
  void sampleSurfacePoint(surfaceModel, planet, moon, centerLat, centerLon);

  return {
    solidVoxels,
    liquidVoxels,
    cloudVoxels,
    totalSampledColumns: N * N,
  };
}
