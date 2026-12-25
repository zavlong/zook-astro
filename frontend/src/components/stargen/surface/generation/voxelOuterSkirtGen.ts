/**
 * Zook Astro — Pure Worker-Safe Outer Low-Res Horizon Terrain Skirt & Vertex Normal Helpers
 */

import { PlanetarySurfaceModel, isLavaOceanBiomeId } from '../data/surfaceModelData';
import type { RawOuterSkirtBuffers, VoxelChunkSummary } from '../data/voxelData';
import { PixelBiomePlanetContext, samplePixelBiomeAtLatLon } from '../pixelBiomeBackup';
import { RealisticPlanetBody } from '../../../../core/data/starSystemData';
import { RealisticMoon } from '../../../../types/astrophysics';
import { fbm2D, ridgedFbm2D } from '../terrainNoise';
import { evaluateWorldColumn, gatherWorldSpaceLandforms, mixRgb } from './voxelColumnEvaluator';

const CENTIDEG_PER_DEG = 100;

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

    const nx = aby * acz - abz * acy;
    const ny = abz * acx - abx * acz;
    const nz = abx * acy - aby * acx;

    normals[a] += nx; normals[a + 1] += ny; normals[a + 2] += nz;
    normals[b] += nx; normals[b + 1] += ny; normals[b + 2] += nz;
    normals[c] += nx; normals[c + 1] += ny; normals[c + 2] += nz;
  }

  for (let i = 0; i < normals.length; i += 3) {
    const nx = normals[i], ny = normals[i + 1], nz = normals[i + 2];
    const len = Math.sqrt(nx * nx + ny * ny + nz * nz);
    if (len > 1e-8) {
      const inv = 1 / len;
      normals[i] = nx * inv; normals[i + 1] = ny * inv; normals[i + 2] = nz * inv;
    } else {
      normals[i] = 0; normals[i + 1] = 1; normals[i + 2] = 0;
    }
  }

  return normals;
}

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
  const innerHalf = chunk.halfX - 2;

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
        wy = 14 + jetWave * 8 + stormSwirl * 6 - chunk.halfY - 0.08;
        const decoded = samplePixelBiomeAtLatLon(lat, lon, pixelBuffer, planetCtx, true);
        col = mixRgb(mixRgb(bandDark, bandLight, jetWave), [
          decoded.pixelRgb[0] / 255,
          decoded.pixelRgb[1] / 255,
          decoded.pixelRgb[2] / 255,
        ], 0.55);
      } else {
        const ev = evaluateWorldColumn(lat, lon, surfaceModel, pixelBuffer, planetCtx, landforms, 0, oceanDepthScale);
        const isSkirtLiquid = (ev.decoded.isOcean && surfaceModel.hasLiquid) || isLavaOceanBiomeId(ev.decoded.biomeId);
        const floatY = isSkirtLiquid
          ? Math.max(chunk.seaLevelWorldY, 4 + ev.hClamped * 64 - chunk.halfY)
          : 4 + ev.hClamped * 64 - chunk.halfY;

        const distFromEdge = Math.max(Math.abs(wx) - chunk.halfX, Math.abs(wz) - chunk.halfZ);
        if (distFromEdge < 8) {
          const cx = Math.max(0, Math.min(chunk.dimX - 1, Math.round(wx + chunk.halfX)));
          const cz = Math.max(0, Math.min(chunk.dimZ - 1, Math.round(wz + chunk.halfZ)));
          const rawBorderSolidY = (chunk.solidHeights[cz * chunk.dimX + cx] ?? 4) + 0.25;
          const borderY = (isSkirtLiquid ? Math.max(chunk.seaLevelWorldY, rawBorderSolidY) : rawBorderSolidY) - 0.12;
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
        if (groundWorldY >= chunk.worldBaseY && groundWorldY < chunk.worldBaseY + chunk.dimY) continue;
      }
      const a = iz * gridN + ix;
      const b = a + 1;
      const c = (iz + 1) * gridN + ix;
      const d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }

  const idxArr = new Uint32Array(indices);
  return { positions, normals: computeIndexedVertexNormals(positions, idxArr), colors, uvs, indices: idxArr };
}
