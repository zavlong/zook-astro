import type { VoxelChunkData } from '../data/voxelData';

export interface SurfaceNetsBuildResult {
  positions: Float32Array;
  pinnedList: Uint8Array;
  adjList: Int32Array;
  adjCount: Uint8Array;
  colorSumList: Float32Array;
  colorCountList: Uint16Array;
  indices: number[];
  faceBlockIds: number[];
  vCount: number;
}

const CUBE_EDGES: readonly [number, number][] = [
  [0, 1], [2, 3], [4, 5], [6, 7], // X edges
  [0, 2], [1, 3], [4, 6], [5, 7], // Y edges
  [0, 4], [1, 5], [2, 6], [3, 7], // Z edges
];

const CORNER_OFFSETS: readonly [number, number, number][] = [
  [0, 0, 0], [1, 0, 0], [0, 1, 0], [1, 1, 0],
  [0, 0, 1], [1, 0, 1], [0, 1, 1], [1, 1, 1],
];

/**
 * Builds a smooth 3D Surface Nets mesh by placing one dual vertex per sign-changing
 * 2x2x2 voxel cell (interpolated at edge crossings between cube corners) and
 * connecting adjacent cell vertices across every sign-changing grid edge.
 */
export function buildSurfaceNetsGeometryData(
  chunk: VoxelChunkData,
  targetGroup: 'solid' | 'liquid' | 'emissive' | 'clouds' | 'algal',
  matchesTarget: (t: number) => boolean,
  getVoxelRgb: (x: number, y: number, z: number, t: number) => [number, number, number]
): SurfaceNetsBuildResult | null {
  const { dimX, dimY, dimZ, halfX, halfZ, worldBaseY, occ, solidHeights } = chunk;
  const cxMax = dimX - 1;
  const cyMax = dimY - 1;
  const czMax = dimZ - 1;

  const cellToVert = new Int32Array(cxMax * cyMax * czMax);
  cellToVert.fill(-1);

  const posList: number[] = [];
  const colorSum: number[] = [];
  const colorCount: number[] = [];
  const pinned: number[] = [];
  const indices: number[] = [];
  const faceBlockIds: number[] = [];

  let adjCap = 65536;
  let adjList = new Int32Array(adjCap * 6);
  let adjCount = new Uint8Array(adjCap);

  const ensureAdjCap = (vCount: number) => {
    if (vCount <= adjCap) return;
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

  const getOrCreateCellVert = (cx: number, cy: number, cz: number): number => {
    const cellIdx = (cz * cyMax + cy) * cxMax + cx;
    let vIdx = cellToVert[cellIdx];
    if (vIdx !== -1) return vIdx;

    // Evaluate the 8 voxel corners of this dual cell
    let mask = 0;
    for (let c = 0; c < 8; c++) {
      const [dx, dy, dz] = CORNER_OFFSETS[c];
      const t = occ[((cz + dz) * dimY + (cy + dy)) * dimX + (cx + dx)];
      if (matchesTarget(t)) mask |= 1 << c;
    }

    let sx = 0;
    let sy = 0;
    let sz = 0;
    let edgeHits = 0;
    for (let e = 0; e < 12; e++) {
      const [a, b] = CUBE_EDGES[e];
      if (((mask >> a) & 1) !== ((mask >> b) & 1)) {
        const ca = CORNER_OFFSETS[a];
        const cb = CORNER_OFFSETS[b];
        sx += 0.5 * (ca[0] + cb[0]);
        sy += 0.5 * (ca[1] + cb[1]);
        sz += 0.5 * (ca[2] + cb[2]);
        edgeHits++;
      }
    }

    const inv = edgeHits > 0 ? 1 / edgeHits : 0;
    const vx = edgeHits > 0 ? cx + sx * inv : cx + 0.5;
    const vy = edgeHits > 0 ? cy + sy * inv : cy + 0.5;
    const vz = edgeHits > 0 ? cz + sz * inv : cz + 0.5;

    vIdx = posList.length / 3;
    cellToVert[cellIdx] = vIdx;
    ensureAdjCap(vIdx + 1);
    posList.push(vx - halfX, vy + worldBaseY, vz - halfZ);
    colorSum.push(0, 0, 0);
    colorCount.push(0);
    pinned.push(
      cx === 0 || cx === cxMax - 1 || cz === 0 || cz === czMax - 1 || (cy === 0 && chunk.verticalBoxIdx <= 0)
        ? 1
        : 0
    );
    return vIdx;
  };

  const emitQuad = (
    c0: number,
    c1: number,
    c2: number,
    c3: number,
    flipWinding: boolean,
    r: number,
    g: number,
    b: number,
    blockId: number
  ) => {
    if (flipWinding) {
      indices.push(c0, c3, c2, c0, c2, c1);
      addAdjEdge(c0, c3); addAdjEdge(c0, c1);
      addAdjEdge(c3, c2); addAdjEdge(c3, c0);
      addAdjEdge(c2, c1); addAdjEdge(c2, c3);
      addAdjEdge(c1, c0); addAdjEdge(c1, c2);
    } else {
      indices.push(c0, c1, c2, c0, c2, c3);
      addAdjEdge(c0, c1); addAdjEdge(c0, c3);
      addAdjEdge(c1, c2); addAdjEdge(c1, c0);
      addAdjEdge(c2, c3); addAdjEdge(c2, c1);
      addAdjEdge(c3, c0); addAdjEdge(c3, c2);
    }
    faceBlockIds.push(blockId);

    const verts = [c0, c1, c2, c3];
    for (let i = 0; i < 4; i++) {
      const vi = verts[i];
      colorSum[vi * 3] += r;
      colorSum[vi * 3 + 1] += g;
      colorSum[vi * 3 + 2] += b;
      colorCount[vi] += 1;
    }
  };

  for (let z = 0; z < dimZ; z++) {
    for (let x = 0; x < dimX; x++) {
      const cIdx = z * dimX + x;
      const hY = solidHeights[cIdx];
      const isBorderCol = x <= 1 || x >= dimX - 2 || z <= 1 || z >= dimZ - 2;

      let yStart = 0;
      let yEnd = dimY - 1;
      if (targetGroup === 'clouds') {
        yStart = chunk.isNoSurface ? Math.max(0, hY - worldBaseY + 1) : 0;
        yEnd = dimY - 1;
      } else if (!isBorderCol) {
        const hL = solidHeights[z * dimX + (x - 1)];
        const hR = solidHeights[z * dimX + (x + 1)];
        const hU = solidHeights[(z - 1) * dimX + x];
        const hD = solidHeights[(z + 1) * dimX + x];
        const minN = Math.min(hL, hR, hU, hD);
        yStart = Math.max(0, minN - worldBaseY - 2);
        yEnd = Math.min(dimY - 1, Math.max(hY, chunk.hasLiquid ? chunk.seaLevelY : hY) - worldBaseY + 10);
      }

      for (let y = yStart; y <= yEnd; y++) {
        const t0 = occ[(z * dimY + y) * dimX + x];
        const in0 = matchesTarget(t0);

        // X-edge: (x, y, z) -> (x + 1, y, z)
        if (x < dimX - 1 && y >= 1 && y <= dimY - 2 && z >= 1 && z <= dimZ - 2) {
          const tx = occ[(z * dimY + y) * dimX + (x + 1)];
          const inX = matchesTarget(tx);
          if (in0 !== inX) {
            const [r, g, b] = in0 ? getVoxelRgb(x, y, z, t0) : getVoxelRgb(x + 1, y, z, tx);
            const blockId = in0 ? t0 : tx;
            const c0 = getOrCreateCellVert(x, y - 1, z - 1);
            const c1 = getOrCreateCellVert(x, y, z - 1);
            const c2 = getOrCreateCellVert(x, y, z);
            const c3 = getOrCreateCellVert(x, y - 1, z);
            emitQuad(c0, c1, c2, c3, !in0, r, g, b, blockId);
          }
        }

        // Y-edge: (x, y, z) -> (x, y + 1, z)
        if (y < dimY - 1 && x >= 1 && x <= dimX - 2 && z >= 1 && z <= dimZ - 2) {
          const ty = occ[(z * dimY + (y + 1)) * dimX + x];
          const inY = matchesTarget(ty);
          if (in0 !== inY) {
            const [r, g, b] = in0 ? getVoxelRgb(x, y, z, t0) : getVoxelRgb(x, y + 1, z, ty);
            const blockId = in0 ? t0 : ty;
            const c0 = getOrCreateCellVert(x - 1, y, z - 1);
            const c1 = getOrCreateCellVert(x - 1, y, z);
            const c2 = getOrCreateCellVert(x, y, z);
            const c3 = getOrCreateCellVert(x, y, z - 1);
            emitQuad(c0, c1, c2, c3, !in0, r, g, b, blockId);
          }
        }

        // Z-edge: (x, y, z) -> (x, y, z + 1)
        if (z < dimZ - 1 && x >= 1 && x <= dimX - 2 && y >= 1 && y <= dimY - 2) {
          const tz = occ[((z + 1) * dimY + y) * dimX + x];
          const inZ = matchesTarget(tz);
          if (in0 !== inZ) {
            const [r, g, b] = in0 ? getVoxelRgb(x, y, z, t0) : getVoxelRgb(x, y, z + 1, tz);
            const blockId = in0 ? t0 : tz;
            const c0 = getOrCreateCellVert(x - 1, y - 1, z);
            const c1 = getOrCreateCellVert(x, y - 1, z);
            const c2 = getOrCreateCellVert(x, y, z);
            const c3 = getOrCreateCellVert(x - 1, y, z);
            emitQuad(c0, c1, c2, c3, !in0, r, g, b, blockId);
          }
        }
      }
    }
  }

  const vCount = posList.length / 3;
  if (vCount === 0 || indices.length === 0) return null;

  return {
    positions: new Float32Array(posList),
    pinnedList: new Uint8Array(pinned),
    adjList,
    adjCount,
    colorSumList: new Float32Array(colorSum),
    colorCountList: new Uint16Array(colorCount),
    indices,
    faceBlockIds,
    vCount,
  };
}
