/**
 * Zook Astro — Pure Worker-Safe Voxel Aquatic Flood-Fill, Surface Strata & Forest Scatter Pass
 */

import { PlanetarySurfaceModel, isLavaOceanBiomeId } from '../data/surfaceModelData';
import type { RawForestInstanceBuffers } from '../data/voxelData';
import { fbm2D } from '../terrainNoise';
import { VOXEL_BLOCK, classifySurfaceBlockType } from '../voxelBlockTypes';
import { hash3i, mixRgb } from './voxelColumnEvaluator';

export function applyVoxelFloodAndStrataPass(params: {
  N: number;
  H: number;
  half: number;
  worldBaseY: number;
  globalSeaVoxY: number;
  centerLatDeg: number;
  centerLonDeg: number;
  stepDeg: number;
  surfaceModel: PlanetarySurfaceModel;
  occ: Uint8Array;
  solidHeights: Int32Array;
  colRgb: Float32Array;
  colFlags: Uint8Array;
  colBiomeIds: Uint8Array;
  craterRimArr: Float32Array;
  craterBowlArr: Float32Array;
  fissureArr: Float32Array;
  basaltRgb: [number, number, number];
  mountainRgb: [number, number, number];
  peakRgb: [number, number, number];
  alluvialRgb: [number, number, number];
  algalRgb: [number, number, number];
}): void {
  const {
    N,
    H,
    half,
    worldBaseY,
    globalSeaVoxY,
    centerLatDeg,
    centerLonDeg,
    stepDeg,
    surfaceModel,
    occ,
    solidHeights,
    colRgb,
    colFlags,
    colBiomeIds,
    craterRimArr,
    craterBowlArr,
    fissureArr,
    basaltRgb,
    mountainRgb,
    peakRgb,
    alluvialRgb,
    algalRgb,
  } = params;
  const seed = surfaceModel.seed;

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
        isAlgalSurface,
        hasBiosphere: surfaceModel.hasBiosphere,
        hasLiquid: surfaceModel.hasLiquid,
        hY: worldTopY,
        seaLevelY: globalSeaVoxY,
        maxSlope,
      });

      if (isLava) continue;

      let col: [number, number, number] = [colRgb[cIdx * 3], colRgb[cIdx * 3 + 1], colRgb[cIdx * 3 + 2]];

      if (isAlgalSurface) {
        const latCol = Math.max(-89.9, Math.min(89.9, centerLatDeg + (half - iz) * stepDeg));
        const lonCol = centerLonDeg + (ix - half) * stepDeg;
        const swirl = fbm2D(lonCol * 22, latCol * 22, seed + 1951, 3);
        col = mixRgb(col, algalRgb, 0.48 + swirl * 0.34);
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
}

export function generateVoxelForestPass(params: {
  N: number;
  H: number;
  half: number;
  worldBaseY: number;
  globalSeaVoxY: number;
  centerLatDeg: number;
  centerLonDeg: number;
  stepDeg: number;
  gravityG: number;
  surfaceModel: PlanetarySurfaceModel;
  solidHeights: Int32Array;
  colFlags: Uint8Array;
  colBiomeIds: Uint8Array;
  colRgb: Float32Array;
  floraRgb: [number, number, number];
  trunkRgb: [number, number, number];
}): RawForestInstanceBuffers | null {
  const {
    N, H, half, worldBaseY, globalSeaVoxY, centerLatDeg, centerLonDeg, stepDeg, gravityG,
    surfaceModel, solidHeights, colFlags, colBiomeIds, colRgb, floraRgb, trunkRgb,
  } = params;

  if (!surfaceModel.hasBiosphere || !surfaceModel.isMulticellularLife) return null;

  const seed = surfaceModel.seed;
  const MAX_TREES_PER_CHUNK = 2400;
  const gravG = Math.max(0.25, gravityG || 1.0);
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
      if ((colFlags[cIdx] & 7) !== 0) continue;

      const worldTopY = solidHeights[cIdx];
      if (surfaceModel.hasLiquid && worldTopY <= globalSeaVoxY + 1) continue;
      if (worldTopY < worldBaseY - 2 || worldTopY > worldBaseY + H - 2) continue;

      const maxDiff = Math.max(
        Math.abs(worldTopY - solidHeights[cIdx - 1]),
        Math.abs(worldTopY - solidHeights[cIdx + 1]),
        Math.abs(worldTopY - solidHeights[cIdx - N]),
        Math.abs(worldTopY - solidHeights[cIdx + N])
      );
      if (maxDiff > 4) continue;

      const bId = colBiomeIds[cIdx];
      let baseDensity = 0, primaryKind = 0, secondaryKind = 1, secondaryProb = 0.25, heightBias = 1.0;

      if (bId === 4) { baseDensity = 0.52; primaryKind = 2; secondaryKind = 0; secondaryProb = 0.38; heightBias = 1.15; }
      else if (bId === 5) { baseDensity = 0.46; primaryKind = 0; secondaryKind = 1; secondaryProb = 0.32; heightBias = 1.05; }
      else if (bId === 3) { baseDensity = 0.36; primaryKind = 0; secondaryKind = 2; secondaryProb = 0.35; heightBias = 0.96; }
      else if (bId === 6) { baseDensity = 0.44; primaryKind = 1; secondaryKind = 1; secondaryProb = 0; heightBias = 1.05; }
      else if (bId === 7) { baseDensity = 0.14; primaryKind = 1; secondaryKind = 1; secondaryProb = 0; heightBias = 0.68; }
      else if (bId === 9) { baseDensity = 0.13; primaryKind = 2; secondaryKind = 2; secondaryProb = 0; heightBias = 0.92; }
      else if ((bId === 11 || bId === 12) && worldTopY < 26) { baseDensity = 0.10; primaryKind = 1; secondaryKind = 1; secondaryProb = 0; heightBias = 0.85; }
      else continue;

      const grove = fbm2D(lon * 1.45 + 17.3, lat * 1.45 + 29.1, seed + 1301, 3);
      const clearing = fbm2D(lon * 3.1 + 5.7, lat * 3.1 - 11.4, seed + 1709, 2);
      const density = baseDensity * Math.max(0, Math.min(1.35, (grove - 0.24) * 2.1)) * (clearing < 0.30 ? 0.12 : 1.0);

      if (density > 0.45) {
        const shade = Math.max(0.76, 1.0 - (density - 0.45) * 0.28);
        colRgb[cIdx * 3] *= shade;
        colRgb[cIdx * 3 + 1] *= shade;
        colRgb[cIdx * 3 + 2] *= shade;
      }

      if (fPos.length / 3 >= MAX_TREES_PER_CHUNK) continue;
      if (hash3i(lonGridIdx, 73, latGridIdx, seed + 777) >= density) continue;

      const r2 = hash3i(lonGridIdx, 19, latGridIdx, seed + 881);
      const r3 = hash3i(lonGridIdx, 41, latGridIdx, seed + 991);
      const r4 = hash3i(lonGridIdx, 61, latGridIdx, seed + 1117);

      const speciesKind = r4 < secondaryProb ? secondaryKind : primaryKind;
      fPos.push(ix - half + (r2 - 0.5) * 0.72, worldTopY - 0.35, iz - half + (r3 - 0.5) * 0.72);
      fTrans.push(0.72 + r2 * 0.73, (0.80 + r3 * 0.90) * gravHeightMult * heightBias, r4 * Math.PI * 2, speciesKind);

      const varMult = 0.91 + r4 * 0.18;
      fCanopy.push(
        Math.min(1, (colRgb[cIdx * 3] * 0.72 + floraRgb[0] * 0.28) * varMult),
        Math.min(1, (colRgb[cIdx * 3 + 1] * 0.72 + floraRgb[1] * 0.28) * varMult),
        Math.min(1, (colRgb[cIdx * 3 + 2] * 0.72 + floraRgb[2] * 0.28) * varMult)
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
  if (count === 0) return null;
  return {
    count,
    positions: new Float32Array(fPos),
    transforms: new Float32Array(fTrans),
    canopyColors: new Float32Array(fCanopy),
    trunkColors: new Float32Array(fTrunk),
  };
}
