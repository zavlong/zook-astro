/**
 * Zook Astro — Pure Worker-Safe Voxel Mesh Buffer Builder
 *
 * Builds flat typed arrays (zero Three.js or DOM dependencies) for 3D Surface Nets
 * and blocky cube-face chunks so meshing runs cleanly inside Web Workers with
 * zero-copy `Transferable` ArrayBuffers.
 */

import type { RawVoxelMeshBuffers, VoxelChunkData } from '../data/voxelData';
import { computeIndexedVertexNormals } from './voxelSurfaceGen';
import { BLOCK_META_BY_ID, VOXEL_BLOCK } from '../voxelBlockTypes';
import { buildSurfaceNetsGeometryData } from './voxelSurfaceNets';

export type { RawVoxelMeshBuffers };

const FACE_DEFS: Array<{
  dir: [number, number, number];
  corners: Array<[number, number, number]>;
  uvAxis: 'xy' | 'xz' | 'yz';
}> = [
  { dir: [1, 0, 0], corners: [[1, 0, 0], [1, 1, 0], [1, 1, 1], [1, 0, 1]], uvAxis: 'yz' },
  { dir: [-1, 0, 0], corners: [[0, 0, 1], [0, 1, 1], [0, 1, 0], [0, 0, 0]], uvAxis: 'yz' },
  { dir: [0, 1, 0], corners: [[0, 1, 1], [1, 1, 1], [1, 1, 0], [0, 1, 0]], uvAxis: 'xz' },
  { dir: [0, -1, 0], corners: [[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1]], uvAxis: 'xz' },
  { dir: [0, 0, 1], corners: [[1, 0, 1], [1, 1, 1], [0, 1, 1], [0, 0, 1]], uvAxis: 'xy' },
  { dir: [0, 0, -1], corners: [[0, 0, 0], [0, 1, 0], [1, 1, 0], [1, 0, 0]], uvAxis: 'xy' },
];

/**
 * Emits a clean horizontal water sheet at exact `seaLevelWorldY` with an optional
 * 1-cell shoreline tuck-in under smoothed Surface Nets terrain slopes so curved
 * coastlines clip smoothly via the depth buffer without gaps or square steps.
 */
function buildFlatLiquidSurfaceBuffers(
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

      // Two triangles with upward +Y normal: (x0,z1), (x1,z1), (x1,z0) and (x0,z1), (x1,z0), (x0,z0)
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

/**
 * Builds shared-vertex, Taubin-smoothed (Surface Nets) or blocky cube-face raw typed arrays
 * with 4x4 block-atlas UVs and smooth vertex normals.
 */
export function buildSmoothedChunkMeshBuffers(
  chunk: VoxelChunkData,
  targetGroup: 'solid' | 'liquid' | 'emissive' | 'clouds' | 'algal',
  options: { smoothPasses?: number; uvScale?: number } = {}
): RawVoxelMeshBuffers | null {
  const { dimX, dimY, dimZ, halfX, halfZ, worldBaseY, occ, solidHeights, colRgb } = chunk;
  const smoothPasses = options.smoothPasses ?? 3;

  if (targetGroup === 'liquid') {
    return buildFlatLiquidSurfaceBuffers(chunk, smoothPasses > 0);
  }

  const matchesTarget = (t: number): boolean => {
    if (t === VOXEL_BLOCK.AIR) return false;
    if (targetGroup === 'emissive') return t === VOXEL_BLOCK.LAVA;
    if (targetGroup === 'clouds') return t === VOXEL_BLOCK.CLOUDS;
    if (targetGroup === 'algal') return t === VOXEL_BLOCK.ALGAL_MAT;
    return (
      t !== VOXEL_BLOCK.WATER &&
      t !== VOXEL_BLOCK.LAVA &&
      t !== VOXEL_BLOCK.CLOUDS &&
      t !== VOXEL_BLOCK.ALGAL_MAT
    );
  };

  const isOpaqueNeighbor = (t: number): boolean => {
    if (targetGroup === 'clouds') return t === VOXEL_BLOCK.CLOUDS;
    if (targetGroup === 'algal') return t === VOXEL_BLOCK.ALGAL_MAT;
    return (
      t !== VOXEL_BLOCK.AIR &&
      t !== VOXEL_BLOCK.CLOUDS &&
      t !== VOXEL_BLOCK.WATER &&
      t !== VOXEL_BLOCK.ALGAL_MAT
    );
  };

  const getVoxelRgb = (x: number, y: number, z: number, t: number): [number, number, number] => {
    if (t === VOXEL_BLOCK.WATER) return chunk.seaRgb;
    if (t === VOXEL_BLOCK.LAVA) return [1.0, 0.48, 0.08];
    if (t === VOXEL_BLOCK.WOOD) return chunk.trunkRgb;
    if (t === VOXEL_BLOCK.CLOUDS) return chunk.cloudRgb;
    const cIdx = z * dimX + x;
    if (t === VOXEL_BLOCK.ALGAL_MAT) {
      const hY = solidHeights[cIdx];
      const wy = y + worldBaseY;
      // Floating marine algal rafts take vibrant algalRgb; shoreline/terrestrial mats blend softly with terrain
      if (wy > hY) return chunk.algalRgb;
      return [
        chunk.algalRgb[0] * 0.65 + colRgb[cIdx * 3] * 0.35,
        chunk.algalRgb[1] * 0.65 + colRgb[cIdx * 3 + 1] * 0.35,
        chunk.algalRgb[2] * 0.65 + colRgb[cIdx * 3 + 2] * 0.35,
      ];
    }
    if (t === VOXEL_BLOCK.FOLIAGE) {
      return [
        Math.min(1, colRgb[cIdx * 3] * 1.03),
        Math.min(1, colRgb[cIdx * 3 + 1] * 1.03),
        Math.min(1, colRgb[cIdx * 3 + 2] * 1.03),
      ];
    }
    const hY = solidHeights[cIdx];
    const wy = y + worldBaseY;
    if (wy === hY) {
      if (chunk.hasLiquid && chunk.seaLevelY > hY) return chunk.sedimentRgb;
      return [colRgb[cIdx * 3], colRgb[cIdx * 3 + 1], colRgb[cIdx * 3 + 2]];
    }
    if (t === VOXEL_BLOCK.BASALT || wy <= -18) return chunk.basaltRgb;
    return chunk.crustRgb;
  };

  let positions: Float32Array;
  let pinnedArr: Uint8Array | number[];
  let adjList: Int32Array;
  let adjCount: Uint8Array;
  let colorSumArr: Float32Array | number[];
  let colorCountArr: Uint16Array | number[];
  let indices: number[];
  let faceBlockIds: number[];
  let vCount: number;

  if (smoothPasses > 0) {
    // Interpolate vertices at edge crossings between voxel corners (3D Surface Nets)
    const sn = buildSurfaceNetsGeometryData(chunk, targetGroup, matchesTarget, getVoxelRgb);
    if (!sn) return null;
    positions = sn.positions;
    pinnedArr = sn.pinnedList;
    adjList = sn.adjList;
    adjCount = sn.adjCount;
    colorSumArr = sn.colorSumList;
    colorCountArr = sn.colorCountList;
    indices = sn.indices;
    faceBlockIds = sn.faceBlockIds;
    vCount = sn.vCount;
  } else {
    const vxStride = dimX + 1;
    const vyStride = dimY + 1;
    const cornerToVert = new Int32Array(vxStride * vyStride * (dimZ + 1));
    cornerToVert.fill(-1);

    const posList: number[] = [];
    const colorSumList: number[] = [];
    const colorCountList: number[] = [];
    const pinnedList: number[] = [];
    indices = [];
    faceBlockIds = [];

    let adjCap = 65536;
    adjList = new Int32Array(adjCap * 6);
    adjCount = new Uint8Array(adjCap);

    const ensureAdjCap = (count: number) => {
      if (count <= adjCap) return;
      const nextCap = adjCap * 2;
      const nextList = new Int32Array(nextCap * 6);
      nextList.set(adjList);
      const nextCount = new Uint8Array(nextCap);
      nextCount.set(adjCount);
      adjList = nextList;
      adjCount = nextCount;
      adjCap = nextCap;
    };

    const addAdjEdge = (a: number, b: number) => {
      const cnt = adjCount[a];
      if (cnt >= 6) return;
      const base = a * 6;
      for (let k = 0; k < cnt; k++) {
        if (adjList[base + k] === b) return;
      }
      adjList[base + cnt] = b;
      adjCount[a] = cnt + 1;
    };

    const getOrCreateVert = (
      cx: number,
      cy: number,
      cz: number,
      r: number,
      g: number,
      b: number
    ): number => {
      const key = (cz * vyStride + cy) * vxStride + cx;
      let vIdx = cornerToVert[key];
      if (vIdx === -1) {
        vIdx = posList.length / 3;
        cornerToVert[key] = vIdx;
        ensureAdjCap(vIdx + 1);
        posList.push(cx - halfX - 0.5, cy + worldBaseY - 0.5, cz - halfZ - 0.5);

        colorSumList.push(r, g, b);
        colorCountList.push(1);
        pinnedList.push(
          cx === 0 || cx === dimX || cz === 0 || cz === dimZ || (cy === 0 && chunk.verticalBoxIdx <= 0)
            ? 1
            : 0
        );
      } else {
        colorSumList[vIdx * 3] += r;
        colorSumList[vIdx * 3 + 1] += g;
        colorSumList[vIdx * 3 + 2] += b;
        colorCountList[vIdx] += 1;
      }
      return vIdx;
    };

    for (let z = 0; z < dimZ; z++) {
      for (let x = 0; x < dimX; x++) {
        const cIdx = z * dimX + x;
        const hY = solidHeights[cIdx];
        const isBorderCol = x === 0 || x === dimX - 1 || z === 0 || z === dimZ - 1;

        let yStart = 0;
        let yEnd = dimY - 1;
        if (targetGroup === 'clouds') {
          if (chunk.isNoSurface) {
            yStart = Math.max(0, (hY - worldBaseY) + 1);
            yEnd = dimY - 1;
          } else {
            yStart = 0;
            yEnd = dimY - 1;
          }
        } else if (!isBorderCol) {
          const hL = solidHeights[z * dimX + (x - 1)];
          const hR = solidHeights[z * dimX + (x + 1)];
          const hU = solidHeights[(z - 1) * dimX + x];
          const hD = solidHeights[(z + 1) * dimX + x];
          const minN = Math.min(hL, hR, hU, hD);
          yStart = Math.max(0, minN - worldBaseY - 1);
          yEnd = Math.min(dimY - 1, Math.max(hY, chunk.hasLiquid ? chunk.seaLevelY : hY) - worldBaseY + 9); // includes trees & liquid surface above hY
        }

        const emitY = (y: number) => {
          const idx = (z * dimY + y) * dimX + x;
          const t = occ[idx];
          if (!matchesTarget(t)) return;
          const [r, g, b] = getVoxelRgb(x, y, z, t);

          for (let f = 0; f < 6; f++) {
            const face = FACE_DEFS[f];
            const nx = x + face.dir[0];
            const ny = y + face.dir[1];
            const nz = z + face.dir[2];

            let neighborOcc = 0;
            if (nx >= 0 && nx < dimX && ny >= 0 && ny < dimY && nz >= 0 && nz < dimZ) {
              neighborOcc = occ[(nz * dimY + ny) * dimX + nx];
            }
            if (isOpaqueNeighbor(neighborOcc)) continue;

            const v0 = getOrCreateVert(x + face.corners[0][0], y + face.corners[0][1], z + face.corners[0][2], r, g, b);
            const v1 = getOrCreateVert(x + face.corners[1][0], y + face.corners[1][1], z + face.corners[1][2], r, g, b);
            const v2 = getOrCreateVert(x + face.corners[2][0], y + face.corners[2][1], z + face.corners[2][2], r, g, b);
            const v3 = getOrCreateVert(x + face.corners[3][0], y + face.corners[3][1], z + face.corners[3][2], r, g, b);

            indices.push(v0, v1, v2, v0, v2, v3);
            faceBlockIds.push(t);
            addAdjEdge(v0, v1); addAdjEdge(v0, v3);
            addAdjEdge(v1, v0); addAdjEdge(v1, v2);
            addAdjEdge(v2, v1); addAdjEdge(v2, v3);
            addAdjEdge(v3, v2); addAdjEdge(v3, v0);
          }
        };

        if (!isBorderCol && targetGroup !== 'clouds' && yStart > 0) {
          emitY(0);
        }
        for (let y = yStart; y <= yEnd; y++) {
          emitY(y);
        }
      }
    }

    vCount = posList.length / 3;
    if (vCount === 0 || indices.length === 0) return null;
    positions = new Float32Array(posList);
    pinnedArr = pinnedList;
    colorSumArr = colorSumList;
    colorCountArr = colorCountList;
  }

  const scratch = new Float32Array(positions.length);

  const runSmoothPass = (factor: number) => {
    scratch.set(positions);
    for (let i = 0; i < vCount; i++) {
      if (pinnedArr[i]) continue;
      const cnt = adjCount[i];
      if (cnt === 0) continue;
      let sx = 0;
      let sy = 0;
      let sz = 0;
      const base = i * 6;
      for (let k = 0; k < cnt; k++) {
        const nIdx = adjList[base + k];
        sx += positions[nIdx * 3];
        sy += positions[nIdx * 3 + 1];
        sz += positions[nIdx * 3 + 2];
      }
      const inv = 1 / cnt;
      const px = positions[i * 3];
      const py = positions[i * 3 + 1];
      const pz = positions[i * 3 + 2];
      scratch[i * 3] = px + factor * (sx * inv - px);
      scratch[i * 3 + 1] = py + factor * (sy * inv - py);
      scratch[i * 3 + 2] = pz + factor * (sz * inv - pz);
    }
    positions.set(scratch);
  };

  // Gentle Taubin pass on Surface Nets keeps slopes organic without shrinking peaks
  const effectivePasses = smoothPasses > 0 ? Math.min(2, smoothPasses) : 0;
  for (let p = 0; p < effectivePasses; p++) {
    runSmoothPass(0.38);
    runSmoothPass(-0.33);
  }

  const colors = new Float32Array(vCount * 3);
  for (let i = 0; i < vCount; i++) {
    const inv = 1 / Math.max(1, colorCountArr[i]);
    colors[i * 3] = colorSumArr[i * 3] * inv;
    colors[i * 3 + 1] = colorSumArr[i * 3 + 1] * inv;
    colors[i * 3 + 2] = colorSumArr[i * 3 + 2] * inv;
  }

  // Pure typed-array smooth normals on the shared-vertex topology before expanding per-face atlas UVs
  const sharedNormals = computeIndexedVertexNormals(positions, indices);

  const faceCount = faceBlockIds.length;
  const outPositions = new Float32Array(faceCount * 6 * 3);
  const outNormals = new Float32Array(faceCount * 6 * 3);
  const outColors = new Float32Array(faceCount * 6 * 3);
  const outUvs = new Float32Array(faceCount * 6 * 2);

  // 4x4 atlas grid (flipped V for Three.js CanvasTexture)
  const tileSize = 0.25;
  const pad = 0.008;

  for (let f = 0; f < faceCount; f++) {
    const blockId = faceBlockIds[f];
    const slot = BLOCK_META_BY_ID[blockId]?.atlasSlot ?? 1;
    const col = slot % 4;
    const row = Math.floor(slot / 4);
    const u0 = col * tileSize + pad;
    const u1 = (col + 1) * tileSize - pad;
    const vTop = 1 - row * tileSize - pad;
    const vBot = 1 - (row + 1) * tileSize + pad;

    const quadUvs: [number, number][] = [
      [u0, vBot],
      [u0, vTop],
      [u1, vTop],
      [u1, vBot],
    ];
    // Triangle 1: (0, 1, 2), Triangle 2: (0, 2, 3)
    const triCornerOrder = [0, 1, 2, 0, 2, 3];
    const idxBase = f * 6;
    for (let k = 0; k < 6; k++) {
      const vIdx = indices[idxBase + k];
      const dst3 = (idxBase + k) * 3;
      const dst2 = (idxBase + k) * 2;
      const src3 = vIdx * 3;

      outPositions[dst3] = positions[src3];
      outPositions[dst3 + 1] = positions[src3 + 1];
      outPositions[dst3 + 2] = positions[src3 + 2];

      outNormals[dst3] = sharedNormals[src3];
      outNormals[dst3 + 1] = sharedNormals[src3 + 1];
      outNormals[dst3 + 2] = sharedNormals[src3 + 2];

      outColors[dst3] = colors[src3];
      outColors[dst3 + 1] = colors[src3 + 1];
      outColors[dst3 + 2] = colors[src3 + 2];

      const uvPair = quadUvs[triCornerOrder[k]];
      outUvs[dst2] = uvPair[0];
      outUvs[dst2 + 1] = uvPair[1];
    }
  }

  return {
    positions: outPositions,
    normals: outNormals,
    colors: outColors,
    uvs: outUvs,
    triangleCount: faceCount * 2,
    vertexCount: faceCount * 6,
  };
}
