/**
 * Zook Astro — Voxel Planetary Surface Generator
 *
 * Generates surface-culled 3D voxel representations of planets with full geological landform
 * parity with the main planetary surface generator:
 *  - Ridged mountain cordilleras, terraced mesas/plateaus, wind-carved dune fields
 *  - Multi-scale impact craters (concave bowls, raised ejecta rims, central peaks)
 *  - Volcanic shield cones, summit calderas & braided emissive lava channels
 *  - Tectonic magma rift canyons & cryotectonic ice fissures (linea)
 *  - Coastal shorelines, geological cliff strata, snowcaps, translucent oceans & voxel flora
 */

import { PlanetarySurfaceModel, sampleSurfacePoint } from './surfaceGenMath';
import {
  PixelBiomePlanetContext,
  samplePixelBiomeAtLatLon,
} from './pixelBiomeBackup';
import { RealisticPlanetBody } from '../../../core/generation/realisticStarGen';
import { RealisticMoon } from '../../../types/astrophysics';
import { fbm2D, ridgedFbm2D, hash2 } from './terrainNoise';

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
  emissiveVoxels: VoxelInstance[];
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

function sampleGridBilinear(
  grid: Float32Array,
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

  const h00 = grid[y0 * 360 + x0] ?? 0;
  const h10 = grid[y0 * 360 + x1] ?? 0;
  const h01 = grid[y1 * 360 + x0] ?? 0;
  const h11 = grid[y1 * 360 + x1] ?? 0;

  const h0 = h00 + (h10 - h00) * fx;
  const h1 = h01 + (h11 - h01) * fx;
  return h0 + (h1 - h0) * fy;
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
 * Generates a 3D integer-lattice voxel planet sphere with 6-neighbor surface culling,
 * incorporating craters, volcanic peaks, and tectonic fractures from `PlanetarySurfaceModel`.
 */
export function generateVoxelPlanet(
  surfaceModel: PlanetarySurfaceModel,
  pixelBuffer: { width: number; height: number; pixels: Uint8ClampedArray },
  planetCtx: PixelBiomePlanetContext,
  options: { radius?: number; includeClouds?: boolean } = {}
): VoxelSurfaceResult {
  const R = Math.max(14, Math.min(34, options.radius ?? 26));
  const includeClouds = options.includeClouds ?? true;
  const pad = 4;
  const dim = (R + pad) * 2 + 1;
  const half = R + pad;

  // Occupancy: 0 = empty, 1 = solid, 2 = liquid, 3 = cloud, 4 = emissive (lava/caldera)
  const grid = new Uint8Array(dim * dim * dim);
  const cellData = new Map<
    number,
    { r: number; g: number; b: number; lat: number; lon: number; biomeName: string; stratum: string }
  >();

  const reliefAmp = surfaceModel.isNoSurface ? 0.6 : Math.max(3.2, R * 0.22);
  const baseRadius = R - reliefAmp * 0.45;
  const seaRadius = baseRadius + surfaceModel.seaLevelNormalized * reliefAmp;
  const cloudShellRadius = R + 2.2;

  for (let vz = -half; vz <= half; vz++) {
    for (let vy = -half; vy <= half; vy++) {
      for (let vx = -half; vx <= half; vx++) {
        const dist = Math.hypot(vx, vy, vz);
        if (dist > R + pad - 0.3 || dist < baseRadius - 2.2) continue;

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
          grid[idx] = isActiveLava ? 4 : 1;
          if (dist >= solidRadius - 1.8) {
            const decoded = samplePixelBiomeAtLatLon(lat, lon, pixelBuffer, planetCtx, true);
            const jitter = (hash3i(vx, vy, vz, surfaceModel.seed) - 0.5) * 0.05;
            const [pr, pg, pb] = decoded.pixelRgb;
            cellData.set(idx, {
              r: isActiveLava ? 1.0 : Math.max(0, Math.min(1, pr / 255 + jitter)),
              g: isActiveLava ? 0.42 : Math.max(0, Math.min(1, pg / 255 + jitter)),
              b: isActiveLava ? 0.06 : Math.max(0, Math.min(1, pb / 255 + jitter)),
              lat: +lat.toFixed(1),
              lon: +lon.toFixed(1),
              biomeName: decoded.biomeName,
              stratum: isActiveLava
                ? 'Active Magma Caldera'
                : decoded.isIce
                ? 'Glacial Shell'
                : 'Planetary Crust',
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
          const cVal = sampleGridBilinear(surfaceModel.cloudGrid, lat, lon);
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

  const solidVoxels: VoxelInstance[] = [];
  const liquidVoxels: VoxelInstance[] = [];
  const emissiveVoxels: VoxelInstance[] = [];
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
      if ((type === 1 || type === 4) && (nType === 0 || nType === 2 || nType === 3)) {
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
    else if (type === 4) emissiveVoxels.push(voxel);
  }

  return {
    solidVoxels,
    liquidVoxels,
    emissiveVoxels,
    cloudVoxels,
    totalSampledColumns: solidVoxels.length + liquidVoxels.length + emissiveVoxels.length,
  };
}

/**
 * Generates a high-detail 72x72 local 3D voxel terrain chunk centered at `(centerLat, centerLon)`,
 * reproducing the full geological landform pipeline from `LocalTileTerrainView` & `surfaceGenMath`:
 * impact craters with central peaks, volcanic cones & braided lava flows, ridged mountains,
 * terraced badlands, dunes, tectonic/cryotectonic fissures, cliff strata, beaches, and voxel flora.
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
  const N = Math.max(48, Math.min(84, options.chunkSize ?? 72));
  const includeClouds = options.includeClouds ?? true;
  const half = Math.floor(N / 2);
  const maxHeight = 32;
  const spanDeg = 14;
  const localSeed = (surfaceModel.seed + Math.round(centerLat * 131 + centerLon * 977)) >>> 0;

  const pBarAtmo = (moon ? moon.pressureBar : planet.pressureBar) ?? 0;
  const atmoCraterFloor =
    pBarAtmo < 0.02 ? 0.72 : pBarAtmo < 0.25 ? 0.48 : pBarAtmo < 0.85 ? 0.26 : 0;

  const centerCrater = sampleGridBilinear(surfaceModel.craterGrid, centerLat, centerLon);
  const centerVolc = sampleGridBilinear(surfaceModel.volcanoGrid, centerLat, centerLon);
  const centerFrac = sampleGridBilinear(surfaceModel.fractureGrid, centerLat, centerLon);
  const effCraterIntensity =
    !surfaceModel.isNoSurface && !surfaceModel.isMoltenWorld
      ? Math.max(centerCrater, atmoCraterFloor)
      : 0;

  // Build local multi-scale impact craters (hero basins + secondary craters)
  const craters: Array<{ cx: number; cz: number; rad: number; depth: number; hasCentralPeak: boolean }> = [];
  if (effCraterIntensity > 0.05) {
    const heroCount = effCraterIntensity > 0.55 ? 3 : effCraterIntensity > 0.22 ? 2 : 1;
    for (let h = 0; h < heroCount; h++) {
      const ang = hash2(h, 11, localSeed) * Math.PI * 2;
      const dist = (0.14 + hash2(h, 12, localSeed) * 0.46) * (h === 0 ? 0.7 : 1.0);
      const rad = (h === 0 ? 0.21 : 0.14) + hash2(h, 13, localSeed) * 0.08;
      craters.push({
        cx: Math.cos(ang) * dist,
        cz: Math.sin(ang) * dist,
        rad,
        depth: rad * (0.55 + hash2(h, 14, localSeed) * 0.22),
        hasCentralPeak: rad > 0.16,
      });
    }
    const secCount = Math.min(18, Math.max(4, Math.round(effCraterIntensity * 18)));
    for (let c = 0; c < secCount; c++) {
      const ang = hash2(c, 1, localSeed) * Math.PI * 2;
      const dist = Math.sqrt(hash2(c, 2, localSeed)) * 0.88;
      const rad = 0.045 + Math.pow(hash2(c, 3, localSeed), 1.35) * 0.11;
      craters.push({
        cx: Math.cos(ang) * dist,
        cz: Math.sin(ang) * dist,
        rad,
        depth: rad * 0.46,
        hasCentralPeak: rad > 0.12,
      });
    }
  }

  // Build local volcanic cones when active geology / molten world
  const volcanoes: Array<{ vx: number; vz: number; rad: number; height: number }> = [];
  const hasVolcanoes =
    !surfaceModel.isNoSurface &&
    (centerVolc > 0.18 || surfaceModel.isMoltenWorld || surfaceModel.hasActiveGeology && centerVolc > 0.08);
  if (hasVolcanoes) {
    const vCount = surfaceModel.isMoltenWorld ? 3 : 2;
    for (let v = 0; v < vCount; v++) {
      const vDist = v === 0 ? 0.15 : 0.36 + hash2(v, 19, localSeed) * 0.42;
      const vAng = hash2(v, 23, localSeed) * Math.PI * 2;
      volcanoes.push({
        vx: Math.cos(vAng) * vDist,
        vz: Math.sin(vAng) * vDist,
        rad: v === 0 ? 0.32 : 0.19 + hash2(v, 29, localSeed) * 0.11,
        height: v === 0 ? 0.42 : 0.26 + hash2(v, 31, localSeed) * 0.12,
      });
    }
  }

  // Fissure / canyon strike direction
  const hasFissure = !surfaceModel.isNoSurface && (centerFrac > 0.12 || surfaceModel.isIcyWorld || surfaceModel.isMoltenWorld);
  const strikeAng = hash2(7, 41, localSeed) * Math.PI;
  const cosStrike = Math.cos(strikeAng);
  const sinStrike = Math.sin(strikeAng);

  const solidHeights = new Int32Array(N * N);
  const seaLevelY =
    surfaceModel.hasLiquid && !surfaceModel.isNoSurface
      ? Math.max(3, Math.round(4 + surfaceModel.seaLevelNormalized * 16))
      : 0;

  const colInfo: Array<{
    lat: number;
    lon: number;
    biomeName: string;
    biomeId: number;
    r: number;
    g: number;
    b: number;
    isIce: boolean;
    isLava: boolean;
    isOcean: boolean;
    craterRimTint: number;
    craterBowlTint: number;
    lavaWeight: number;
    fissureWeight: number;
  }> = new Array(N * N);

  const H = maxHeight + 8;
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
    const pz = (iz - half) / half; // -1..1
    const lat = Math.max(-89.9, Math.min(89.9, centerLat + ((half - iz) / N) * spanDeg));
    for (let ix = 0; ix < N; ix++) {
      const px = (ix - half) / half; // -1..1
      const lon = centerLon + ((ix - half) / N) * spanDeg;
      const cIdx = iz * N + ix;

      const macroH = sampleGridBilinear(surfaceModel.hypsometry, lat, lon);
      const decoded = samplePixelBiomeAtLatLon(lat, lon, pixelBuffer, planetCtx, true);
      const bId = decoded.biomeId;

      const baseFbm = fbm2D(px * 2.4 + centerLon * 0.1, pz * 2.4 + centerLat * 0.1, localSeed, 5);
      const ridge = ridgedFbm2D(px * 2.8 + centerLon * 0.1, pz * 2.8 + centerLat * 0.1, localSeed + 79, 4);
      const fine = fbm2D(px * 9.0, pz * 9.0, localSeed + 151, 3) - 0.5;

      // Biome-specific landform elevation shaping
      let hNorm = macroH * 0.62 + baseFbm * 0.24 + fine * 0.08;
      if (bId === 12 || bId === 13) {
        // Mountain cordilleras & alpine peaks
        hNorm += ridge * 0.36 + 0.12;
      } else if (bId === 11) {
        // Stepped plateau / badlands
        const stepped = Math.round((baseFbm * 0.7 + macroH * 0.3) * 5) / 5;
        hNorm = hNorm * 0.4 + stepped * 0.6 + 0.08;
      } else if (bId === 10) {
        // Wind-rippled dunes
        const duneWave = Math.sin(px * 14 + baseFbm * 5.0) * 0.045;
        hNorm += duneWave;
      } else if (decoded.isOcean) {
        hNorm = Math.min(hNorm, surfaceModel.seaLevelNormalized - 0.04 - (1 - macroH) * 0.12);
      }

      // Apply multi-scale impact craters
      let craterRimTint = 0;
      let craterBowlTint = 0;
      if (!decoded.isOcean) {
        for (let c = 0; c < craters.length; c++) {
          const cr = craters[c];
          const d = Math.hypot(px - cr.cx, pz - cr.cz);
          if (d < cr.rad * 1.5) {
            const u = d / cr.rad;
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

      // Apply volcanic cones & braided lava channels
      let lavaWeight = 0;
      if (hasVolcanoes) {
        for (let v = 0; v < volcanoes.length; v++) {
          const vc = volcanoes[v];
          const dv = Math.hypot(px - vc.vx, pz - vc.vz);
          if (dv < vc.rad * 1.55) {
            const uv = dv / vc.rad;
            if (uv < 0.2) {
              const pit = 1.0 - (uv / 0.2) * (uv / 0.2);
              hNorm += vc.height * 0.72 - pit * (vc.height * 0.36);
              if (uv < 0.16) lavaWeight = Math.max(lavaWeight, Math.min(1, (0.16 - uv) / 0.04));
            } else {
              const cone = Math.pow(Math.max(0, 1.0 - (uv - 0.2) / 1.35), 1.65);
              hNorm += vc.height * cone;
              const ang = Math.atan2(pz - vc.vz, px - vc.vx);
              const ch = Math.sin(ang * 4 + dv * 14 + baseFbm * 5);
              if (ch > 0.74 && uv < 1.15) {
                lavaWeight = Math.max(lavaWeight, (ch - 0.74) / 0.26);
              }
            }
          }
        }
      }

      // Apply tectonic / cryotectonic fissure canyons
      let fissureWeight = 0;
      if (hasFissure) {
        const fissureCurve = Math.abs(
          px * cosStrike + pz * sinStrike + (fbm2D(px * 3.6, pz * 3.6, localSeed + 211, 3) - 0.5) * 0.34
        );
        if (fissureCurve < 0.075) {
          const cleft = 1.0 - fissureCurve / 0.075;
          hNorm -= cleft * 0.19;
          if (fissureCurve < 0.035) {
            fissureWeight = Math.min(1, (0.035 - fissureCurve) / 0.015);
          }
        }
      }

      const hClamped = Math.max(0.02, Math.min(1.0, hNorm));
      const hY = Math.max(2, Math.min(maxHeight - 2, Math.round(3 + hClamped * 22)));
      solidHeights[cIdx] = hY;

      const [pr, pg, pb] = decoded.pixelRgb;
      colInfo[cIdx] = {
        lat: +lat.toFixed(2),
        lon: +lon.toFixed(2),
        biomeName: decoded.biomeName,
        biomeId: bId,
        r: pr / 255,
        g: pg / 255,
        b: pb / 255,
        isIce: decoded.isIce,
        isLava: decoded.isLava || lavaWeight > 0.45 || (surfaceModel.isMoltenWorld && fissureWeight > 0.4),
        isOcean: decoded.isOcean,
        craterRimTint,
        craterBowlTint,
        lavaWeight,
        fissureWeight,
      };

      const isActiveLavaTop = colInfo[cIdx].isLava && hY >= seaLevelY;
      for (let iy = 0; iy <= hY; iy++) {
        setOcc(ix, iy, iz, iy === hY && isActiveLavaTop ? 4 : 1);
      }
      if (surfaceModel.hasLiquid && !surfaceModel.isNoSurface && seaLevelY > hY) {
        for (let iy = hY + 1; iy <= seaLevelY; iy++) {
          setOcc(ix, iy, iz, 2);
        }
      }
    }
  }

  // Palette colors for geological strata & landforms
  const basaltRgb = hexToRgb01(surfaceModel.compositionPalette.basaltHex);
  const mountainRgb = hexToRgb01(surfaceModel.compositionPalette.mountainHex);
  const peakRgb = hexToRgb01(surfaceModel.compositionPalette.peakHex);
  const alluvialRgb = hexToRgb01(surfaceModel.compositionPalette.alluvialHex);
  const lowRgb = surfaceModel.compositionPalette.lowlandRgb.map((v) => v / 255) as [number, number, number];
  const seaRgb = surfaceModel.seaPalette.deepRgb.map((v) => v / 255) as [number, number, number];
  const shalRgb = surfaceModel.seaPalette.shallowRgb.map((v) => v / 255) as [number, number, number];

  const solidVoxels: VoxelInstance[] = [];
  const liquidVoxels: VoxelInstance[] = [];
  const emissiveVoxels: VoxelInstance[] = [];
  const cloudVoxels: VoxelInstance[] = [];

  const dirs = [
    [1, 0, 0],
    [-1, 0, 0],
    [0, 1, 0],
    [0, -1, 0],
    [0, 0, 1],
    [0, 0, -1],
  ];

  const yOffset = 10;

  for (let iz = 0; iz < N; iz++) {
    for (let ix = 0; ix < N; ix++) {
      const cIdx = iz * N + ix;
      const hY = solidHeights[cIdx];
      const info = colInfo[cIdx];
      const topY = Math.max(hY, seaLevelY);

      // Compute local slope from cardinal neighbors for cliff strata
      const hL = ix > 0 ? solidHeights[iz * N + (ix - 1)] : hY;
      const hR = ix < N - 1 ? solidHeights[iz * N + (ix + 1)] : hY;
      const hU = iz > 0 ? solidHeights[(iz - 1) * N + ix] : hY;
      const hD = iz < N - 1 ? solidHeights[(iz + 1) * N + ix] : hY;
      const maxSlope = Math.max(Math.abs(hY - hL), Math.abs(hY - hR), Math.abs(hY - hU), Math.abs(hY - hD));

      for (let iy = 0; iy <= topY; iy++) {
        const occ = getOcc(ix, iy, iz);
        if (occ === 0) continue;

        let exposed = iy === topY || ix === 0 || ix === N - 1 || iz === 0 || iz === N - 1;
        if (!exposed) {
          for (let d = 0; d < 6; d++) {
            const nOcc = getOcc(ix + dirs[d][0], iy + dirs[d][1], iz + dirs[d][2]);
            if ((occ === 1 || occ === 4) && nOcc !== 1 && nOcc !== 4) {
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

        if (occ === 4) {
          emissiveVoxels.push({
            x: ix - half,
            y: iy - yOffset,
            z: iz - half,
            r: 1.0,
            g: 0.44 + info.lavaWeight * 0.25,
            b: 0.08,
            lat: info.lat,
            lon: info.lon,
            biomeName: info.biomeName,
            stratum: 'Active Magma / Lava Flow',
          });
        } else if (occ === 1) {
          let col: [number, number, number] = [info.r, info.g, info.b];
          let stratum = 'Surface Biome';

          if (iy <= 2) {
            col = basaltRgb;
            stratum = 'Deep Mantle Bedrock';
          } else if (iy < hY - 1) {
            const band = iy % 3 === 0 ? 0.72 : 0.88;
            col = mixRgb(basaltRgb, lowRgb, band);
            stratum = 'Crustal Strata';
          } else if (iy === hY && seaLevelY > hY) {
            col = mixRgb(alluvialRgb, lowRgb, 0.5);
            stratum = 'Seafloor Sediment';
          } else {
            // Surface top voxel landform tinting
            if (surfaceModel.hasLiquid && Math.abs(hY - seaLevelY) <= 1 && !info.isIce) {
              col = mixRgb(col, alluvialRgb, 0.55);
              stratum = 'Coastal Shoreline';
            } else if (hY >= 20 && !info.isLava) {
              col = mixRgb(col, peakRgb, 0.65);
              stratum = 'Highland / Alpine Peak';
            } else if (maxSlope >= 2) {
              col = mixRgb(col, mountainRgb, 0.55);
              stratum = 'Exposed Cliff Escarpment';
            }
            if (info.craterRimTint > 0.15) {
              col = mixRgb(col, peakRgb, info.craterRimTint * 0.42);
              stratum = 'Crater Ejecta Rim';
            } else if (info.craterBowlTint > 0.25) {
              col = mixRgb(col, basaltRgb, info.craterBowlTint * 0.32);
              stratum = 'Impact Crater Bowl';
            }
            if (info.fissureWeight > 0.25 && surfaceModel.isIcyWorld) {
              col = mixRgb(col, [0.23, 0.52, 0.68], info.fissureWeight * 0.75);
              stratum = 'Cryotectonic Ice Fissure';
            }
            const microShade = (hash3i(ix, iy, iz, localSeed) - 0.5) * 0.04;
            col = [
              Math.max(0, Math.min(1, col[0] + microShade)),
              Math.max(0, Math.min(1, col[1] + microShade)),
              Math.max(0, Math.min(1, col[2] + microShade)),
            ];
          }

          solidVoxels.push({
            x: ix - half,
            y: iy - yOffset,
            z: iz - half,
            r: col[0],
            g: col[1],
            b: col[2],
            lat: info.lat,
            lon: info.lon,
            biomeName: info.biomeName,
            stratum,
          });
        } else if (occ === 2) {
          const depthRatio = Math.min(1, (seaLevelY - hY) / 8);
          const wCol = mixRgb(shalRgb, seaRgb, depthRatio);
          liquidVoxels.push({
            x: ix - half,
            y: iy - yOffset,
            z: iz - half,
            r: wCol[0],
            g: wCol[1],
            b: wCol[2],
            lat: info.lat,
            lon: info.lon,
            biomeName: info.biomeName,
            stratum: `${surfaceModel.seaPalette.displayName} Column`,
          });
        }
      }

      // Procedural multi-voxel flora / trees on habitable land
      if (
        surfaceModel.hasBiosphere &&
        surfaceModel.isMulticellularLife &&
        !surfaceModel.isNoSurface &&
        hY > seaLevelY + 1 &&
        !info.isIce &&
        !info.isLava &&
        !info.isOcean &&
        maxSlope <= 2 &&
        ix > 2 &&
        ix < N - 3 &&
        iz > 2 &&
        iz < N - 3
      ) {
        const treeRoll = hash3i(ix, 99, iz, localSeed + 777);
        if (treeRoll > 0.962) {
          const [fr, fg, fb] = surfaceModel.floraPalette.highRgb.map((v) => v / 255);
          const trunkH = treeRoll > 0.985 ? 3 : 2;
          for (let ty = 1; ty <= trunkH; ty++) {
            solidVoxels.push({
              x: ix - half,
              y: hY + ty - yOffset,
              z: iz - half,
              r: 0.34,
              g: 0.25,
              b: 0.18,
              lat: info.lat,
              lon: info.lon,
              biomeName: info.biomeName,
              stratum: 'Xenoflora Trunk',
            });
          }
          const topCrown = hY + trunkH + 1 - yOffset;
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
            solidVoxels.push({
              x: ix - half + dx,
              y: topCrown + dy,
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
        const pxC = (ix - half) / half;
        const pzC = (iz - half) / half;
        const cVal = fbm2D(pxC * 2.1 + 11, pzC * 2.1 + 23, localSeed + 901, 3);
        if (cVal * surfaceModel.cloudOpacity > 0.34) {
          const [cr, cg, cb] = surfaceModel.atmospherePalette.cloudRgb.map((v) => v / 255);
          cloudVoxels.push({
            x: ix - half,
            y: maxHeight - 4 - yOffset,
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

  void sampleSurfacePoint(surfaceModel, planet, moon, centerLat, centerLon);

  return {
    solidVoxels,
    liquidVoxels,
    emissiveVoxels,
    cloudVoxels,
    totalSampledColumns: N * N,
  };
}
