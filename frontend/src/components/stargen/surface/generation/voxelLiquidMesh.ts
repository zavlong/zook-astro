/**
 * Zook Astro — Pure Worker-Safe Voxel Liquid Surface Buffer Builder
 */

import type { RawVoxelMeshBuffers, VoxelChunkData } from '../data/voxelData';
import { BLOCK_META_BY_ID, VOXEL_BLOCK } from '../voxelBlockTypes';

/**
 * Emits a clean horizontal water sheet at exact `seaLevelWorldY` with an optional
 * 1-cell shoreline tuck-in under smoothed Surface Nets terrain slopes so curved
 * coastlines clip smoothly via the depth buffer without gaps or square steps.
 */
export function buildFlatLiquidSurfaceBuffers(
  chunk: VoxelChunkData,
  isSmoothedTerrain: boolean
): RawVoxelMeshBuffers | null {
  const { dimX, dimY, dimZ, halfX, halfZ, worldBaseY, occ, solidHeights } = chunk;
  const localSeaY = chunk.seaLevelY - worldBaseY;
  if (!chunk.hasLiquid || localSeaY < 0 || localSeaY >= dimY) return null;

  const hasWaterCol = new Uint8Array(dimX * dimZ);
  let hasAnyWater = false;
  for (let z = 0; z < dimZ; z++) {
    for (let x = 0; x < dimX; x++) {
      const cIdx = z * dimX + x;
      const t = occ[(z * dimY + localSeaY) * dimX + x];
      if (
        t === VOXEL_BLOCK.WATER ||
        (t === VOXEL_BLOCK.ALGAL_MAT && solidHeights[cIdx] < chunk.seaLevelY)
      ) {
        hasWaterCol[cIdx] = 1;
        hasAnyWater = true;
      }
    }
  }
  if (!hasAnyWater) return null;

  const emitCol = new Uint8Array(hasWaterCol);
  if (isSmoothedTerrain) {
    for (let z = 0; z < dimZ; z++) {
      for (let x = 0; x < dimX; x++) {
        const cIdx = z * dimX + x;
        if (hasWaterCol[cIdx] || solidHeights[cIdx] < chunk.seaLevelY) continue;
        let touchesWater = false;
        for (let dz = -1; dz <= 1 && !touchesWater; dz++) {
          const nz = z + dz;
          if (nz < 0 || nz >= dimZ) continue;
          for (let dx = -1; dx <= 1; dx++) {
            const nx = x + dx;
            if (nx < 0 || nx >= dimX) continue;
            if (hasWaterCol[nz * dimX + nx]) {
              touchesWater = true;
              break;
            }
          }
        }
        if (touchesWater) emitCol[cIdx] = 1;
      }
    }
  }

  let quadCount = 0;
  const minX = -halfX + 0.5;
  const maxX = halfX - 1.5;
  const minZ = -halfZ + 0.5;
  const maxZ = halfZ - 1.5;

  for (let z = 0; z < dimZ; z++) {
    for (let x = 0; x < dimX; x++) {
      if (!emitCol[z * dimX + x]) continue;
      if (isSmoothedTerrain) {
        const x0 = Math.max(minX, x - halfX - 0.5);
        const x1 = Math.min(maxX, x - halfX + 0.5);
        const z0 = Math.max(minZ, z - halfZ - 0.5);
        const z1 = Math.min(maxZ, z - halfZ + 0.5);
        if (x1 <= x0 || z1 <= z0) continue;
      }
      quadCount++;
    }
  }
  if (quadCount === 0) return null;

  const outPositions = new Float32Array(quadCount * 6 * 3);
  const outNormals = new Float32Array(quadCount * 6 * 3);
  const outColors = new Float32Array(quadCount * 6 * 3);
  const outUvs = new Float32Array(quadCount * 6 * 2);

  const slot = BLOCK_META_BY_ID[VOXEL_BLOCK.WATER]?.atlasSlot ?? 12;
  const tileSize = 0.25;
  const pad = 0.008;
  const col = slot % 4;
  const row = Math.floor(slot / 4);
  const u0 = col * tileSize + pad;
  const u1 = (col + 1) * tileSize - pad;
  const vTop = 1 - row * tileSize - pad;
  const vBot = 1 - (row + 1) * tileSize + pad;

  const y = chunk.seaLevelWorldY;
  const [sr, sg, sb] = chunk.seaRgb;
  let vCursor = 0;

  for (let z = 0; z < dimZ; z++) {
    for (let x = 0; x < dimX; x++) {
      if (!emitCol[z * dimX + x]) continue;
      const rawX0 = x - halfX - 0.5;
      const rawX1 = rawX0 + 1;
      const rawZ0 = z - halfZ - 0.5;
      const rawZ1 = rawZ0 + 1;
      const x0 = isSmoothedTerrain ? Math.max(minX, rawX0) : rawX0;
      const x1 = isSmoothedTerrain ? Math.min(maxX, rawX1) : rawX1;
      const z0 = isSmoothedTerrain ? Math.max(minZ, rawZ0) : rawZ0;
      const z1 = isSmoothedTerrain ? Math.min(maxZ, rawZ1) : rawZ1;
      if (isSmoothedTerrain && (x1 <= x0 || z1 <= z0)) continue;

      const xs = [x0, x1, x1, x0, x1, x0];
      const zs = [z1, z1, z0, z1, z0, z0];
      const us = [u0, u1, u1, u0, u1, u0];
      const vs = [vBot, vBot, vTop, vBot, vTop, vTop];
      for (let k = 0; k < 6; k++) {
        const p3 = (vCursor + k) * 3;
        const p2 = (vCursor + k) * 2;
        outPositions[p3] = xs[k];
        outPositions[p3 + 1] = y;
        outPositions[p3 + 2] = zs[k];
        outNormals[p3] = 0;
        outNormals[p3 + 1] = 1;
        outNormals[p3 + 2] = 0;
        outColors[p3] = sr;
        outColors[p3 + 1] = sg;
        outColors[p3 + 2] = sb;
        outUvs[p2] = us[k];
        outUvs[p2 + 1] = vs[k];
      }
      vCursor += 6;
    }
  }

  return {
    positions: outPositions,
    normals: outNormals,
    colors: outColors,
    uvs: outUvs,
    triangleCount: quadCount * 2,
    vertexCount: quadCount * 6,
  };
}
