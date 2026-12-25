/**
 * Zook Astro — Fixed-Point Arcsecond World-Space Voxel & Outer-LOD Terrain Generator
 */

import { PlanetarySurfaceModel, isLavaOceanBiomeId } from '../data/surfaceModelData';
import { PixelBiomePlanetContext, samplePixelBiomeAtLatLon } from '../pixelBiomeBackup';
import { RealisticPlanetBody } from '../../../../core/data/starSystemData';
import { RealisticMoon } from '../../../../types/astrophysics';
import { fbm2D, ridgedFbm2D } from '../terrainNoise';
import { VOXEL_BLOCK } from '../voxelBlockTypes';
import type { RawOuterSkirtBuffers, VoxelChunkData, VoxelChunkSummary } from '../data/voxelData';
import {
  evaluateWorldColumn,
  gatherWorldSpaceLandforms,
  hexToRgb01,
  mixRgb,
  sampleGridBilinear,
} from './voxelColumnEvaluator';
import { applyVoxelFloodAndStrataPass, generateVoxelForestPass } from './voxelFeaturePass';
import { computeIndexedVertexNormals, generateOuterLowResTerrainBuffers } from './voxelOuterSkirtGen';

export type { RawOuterSkirtBuffers, VoxelChunkData, VoxelChunkSummary };
export { computeIndexedVertexNormals, generateOuterLowResTerrainBuffers };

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
  const N = 100;
  const lodLevel = Math.max(0, Math.min(2, options.lodLevel ?? 0));
  const verticalBoxIdx = Math.max(-1, Math.min(5, options.verticalBoxIdx ?? 0));
  const includeClouds = options.includeClouds ?? true;
  const half = 50;
  const H = 64;
  const halfY = 24;
  const worldBaseY = verticalBoxIdx * 48 - halfY;
  const stepDeg = lodLevel === 2 ? 0.002 : lodLevel === 1 ? 0.005 : 0.01;
  const stepCentideg = stepDeg * CENTIDEG_PER_DEG;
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
        const finalDeckCol = mixRgb(mixRgb(bandDark, bandLight, jetWave), [
          decoded.pixelRgb[0] / 255,
          decoded.pixelRgb[1] / 255,
          decoded.pixelRgb[2] / 255,
        ], 0.55);

        colRgb[cIdx * 3] = finalDeckCol[0];
        colRgb[cIdx * 3 + 1] = finalDeckCol[1];
        colRgb[cIdx * 3 + 2] = finalDeckCol[2];

        const colBase = iz * H * N + ix;
        const deckStart = Math.max(0, localDeckTop - 5);
        for (let iy = deckStart; iy <= localDeckTop; iy++) occ[colBase + iy * N] = VOXEL_BLOCK.CLOUDS;

        if (includeClouds) {
          const upperAnvil = fbm2D(lon * 0.45 + 19 + verticalBoxIdx * 13, lat * 0.45 + 31, seed + 809 + verticalBoxIdx * 97, 3);
          if (upperAnvil + stormSwirl * 0.35 > 0.64) {
            const billowTop = Math.min(H - 3, localDeckTop + 3 + Math.round((upperAnvil - 0.5) * 14));
            for (let iy = localDeckTop + 2; iy <= billowTop; iy++) occ[colBase + iy * N] = VOXEL_BLOCK.CLOUDS;
          }
        }
      }
    }

    return {
      dimX: N, dimY: H, dimZ: N, halfX: half, halfY, halfZ: half, occ, solidHeights, colRgb,
      basaltRgb: bandDark, crustRgb: bandDark, sedimentRgb: bandLight,
      floraRgb, algalRgb, seaRgb, trunkRgb, cloudRgb,
      centerLatCentideg: snappedLatCentideg, centerLonCentideg: snappedLonCentideg,
      stepCentideg, stepDeg, lodLevel, verticalBoxIdx, worldBaseY,
      isNoSurface: true, hasLiquid: false, seaLevelY: 0, seaLevelWorldY: 0, seaColorHex: '#38bdf8', forest: null,
    };
  }

  const pBarAtmo = (moon ? moon.pressureBar : planet.pressureBar) ?? 0;
  const atmoCraterFloor = pBarAtmo < 0.02 ? 0.72 : pBarAtmo < 0.25 ? 0.48 : pBarAtmo < 0.85 ? 0.26 : 0;

  const snappedLatDeg = snappedLatCentideg / CENTIDEG_PER_DEG;
  const snappedLonDeg = snappedLonCentideg / CENTIDEG_PER_DEG;
  const centerCrater = sampleGridBilinear(surfaceModel.craterGrid, snappedLatDeg, snappedLonDeg);
  const centerVolc = sampleGridBilinear(surfaceModel.volcanoGrid, snappedLatDeg, snappedLonDeg);
  const centerFrac = sampleGridBilinear(surfaceModel.fractureGrid, snappedLatDeg, snappedLonDeg);

  const landforms = gatherWorldSpaceLandforms(
    surfaceModel,
    minLat,
    maxLat,
    minLon,
    maxLon,
    !surfaceModel.isMoltenWorld ? Math.max(centerCrater, atmoCraterFloor) : 0,
    centerVolc > 0.18 || surfaceModel.isMoltenWorld || (surfaceModel.hasActiveGeology && centerVolc > 0.08),
    centerFrac > 0.12 || surfaceModel.isIcyWorld || surfaceModel.isMoltenWorld
  );

  const body = moon || planet;
  const isGlobalOceanWorld =
    surfaceModel.hasLiquid &&
    (planetCtx.planetClass.toLowerCase().includes('ocean') ||
      (body.hydrosphere?.coveragePct ?? 0) >= 85 ||
      (body.hydrosphere?.liqKm ?? 0) >= 12);
  const oceanDepthScale = isGlobalOceanWorld ? 1.45 : 1.0;

  const globalSeaVoxY = Math.round(-20 + surfaceModel.seaLevelNormalized * 64);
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
      const worldTopY = Math.max(-20, Math.min(180, Math.round(-20 + ev.hClamped * 64)));
      solidHeights[cIdx] = worldTopY;

      colRgb[cIdx * 3] = ev.decoded.pixelRgb[0] / 255;
      colRgb[cIdx * 3 + 1] = ev.decoded.pixelRgb[1] / 255;
      colRgb[cIdx * 3 + 2] = ev.decoded.pixelRgb[2] / 255;

      const bId = ev.decoded.biomeId;
      const isLavaOcean = isLavaOceanBiomeId(bId);
      const isAquatic = ev.decoded.isOcean && !isLavaOcean;
      const isLava = isLavaOcean || ev.decoded.isLava || ev.lavaWeight > 0.45 || (surfaceModel.isMoltenWorld && ev.fissureWeight > 0.4);
      colFlags[cIdx] = (ev.decoded.isIce ? 1 : 0) | (isLava ? 2 : 0) | (isAquatic ? 4 : 0);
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

      if (isLavaOcean && localSeaY >= localTop) {
        const lavaStart = Math.max(0, localTop);
        const lavaEnd = Math.min(H - 1, localSeaY);
        for (let iy = lavaStart; iy <= lavaEnd; iy++) occ[colBase + iy * N] = VOXEL_BLOCK.LAVA;
      }

      if (includeClouds && surfaceModel.cloudOpacity > 0.08 && verticalBoxIdx >= 0) {
        const localCloudY = 34 + verticalBoxIdx * 48 - worldBaseY;
        if (localCloudY >= 4 && localCloudY < H - 4) {
          const cVal = fbm2D(lon * (0.25 + verticalBoxIdx * 0.12) + 11, lat * (0.25 + verticalBoxIdx * 0.12) + 23, seed + 901 + verticalBoxIdx * 53, 3);
          if (cVal * surfaceModel.cloudOpacity > (verticalBoxIdx >= 2 ? 0.42 : 0.34)) {
            const thick = verticalBoxIdx >= 2 ? 1 : 2;
            for (let cy = 0; cy < thick; cy++) {
              if (localCloudY + cy < H - 1) occ[(iz * H + localCloudY + cy) * N + ix] = VOXEL_BLOCK.CLOUDS;
            }
          }
        }
      }
    }
  }

  applyVoxelFloodAndStrataPass({
    N, H, half, worldBaseY, globalSeaVoxY, centerLatDeg, centerLonDeg, stepDeg,
    surfaceModel, occ, solidHeights, colRgb, colFlags, colBiomeIds,
    craterRimArr, craterBowlArr, fissureArr,
    basaltRgb, mountainRgb, peakRgb, alluvialRgb, algalRgb,
  });

  const forest = generateVoxelForestPass({
    N, H, half, worldBaseY, globalSeaVoxY, centerLatDeg, centerLonDeg, stepDeg,
    gravityG: body.gravityG || 1.0,
    surfaceModel, solidHeights, colFlags, colBiomeIds, colRgb, floraRgb, trunkRgb,
  });

  const [sr, sg, sb] = surfaceModel.seaPalette.shallowRgb;
  const seaColorHex = `#${sr.toString(16).padStart(2, '0')}${sg.toString(16).padStart(2, '0')}${sb.toString(16).padStart(2, '0')}`;

  return {
    dimX: N, dimY: H, dimZ: N, halfX: half, halfY, halfZ: half, occ, solidHeights, colRgb,
    basaltRgb, crustRgb, sedimentRgb, floraRgb, algalRgb, seaRgb, trunkRgb, cloudRgb,
    centerLatCentideg: snappedLatCentideg, centerLonCentideg: snappedLonCentideg,
    stepCentideg, stepDeg, lodLevel, verticalBoxIdx, worldBaseY,
    isNoSurface: false, hasLiquid: surfaceModel.hasLiquid,
    seaLevelY: globalSeaVoxY, seaLevelWorldY: globalSeaVoxY + 0.15, seaColorHex, forest,
  };
}
