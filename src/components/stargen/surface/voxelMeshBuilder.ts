/**
 * Zook Astro — High-Speed Smoothed Voxel Mesher & 2D Globe Texture Builder
 *
 * Uses flat typed arrays (zero per-vertex Set/Map GC allocations) so 360x360x60 chunks
 * build and Taubin-smooth in tens of milliseconds.
 */

import * as THREE from 'three';
import { VoxelChunkData } from './voxelSurfaceGen';
import { BLOCK_META_BY_ID, VOXEL_BLOCK } from './voxelBlockTypes';
import { buildSurfaceNetsGeometryData } from './voxelSurfaceNets';
import { PlanetarySurfaceModel } from './surfaceGenMath';
import { getBiomeTextureArchetype } from './detailedBiomeTextures';
import {
  BiomeTextureArchetype,
  loadStaticBiomeTextures,
  sampleTiledBiomeTexel,
} from '../../../core/textures/biomeTextureAtlas';

export interface BuiltVoxelGeometry {
  geometry: THREE.BufferGeometry;
  triangleCount: number;
  vertexCount: number;
}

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
 * Builds a shared-vertex, Taubin-smoothed `THREE.BufferGeometry` for `360x360x60` chunks.
 * `targetGroup`: 'solid' (occ 1, 5, 6), 'emissive' (occ 4), or 'clouds' (occ 3).
 */
export function buildSmoothedChunkMesh(
  chunk: VoxelChunkData,
  targetGroup: 'solid' | 'emissive' | 'clouds',
  options: { smoothPasses?: number; uvScale?: number } = {}
): BuiltVoxelGeometry | null {
  const { dimX, dimY, dimZ, halfX, halfZ, worldBaseY, occ, solidHeights, colRgb } = chunk;
  const smoothPasses = options.smoothPasses ?? 3;

  const matchesTarget = (t: number): boolean => {
    if (t === VOXEL_BLOCK.AIR) return false;
    if (targetGroup === 'emissive') return t === VOXEL_BLOCK.LAVA;
    if (targetGroup === 'clouds') return t === VOXEL_BLOCK.CLOUDS;
    return t !== VOXEL_BLOCK.LAVA && t !== VOXEL_BLOCK.CLOUDS;
  };

  const isOpaqueNeighbor = (t: number): boolean => {
    if (targetGroup === 'clouds') return t === VOXEL_BLOCK.CLOUDS;
    return t !== VOXEL_BLOCK.AIR && t !== VOXEL_BLOCK.CLOUDS;
  };

  const getVoxelRgb = (x: number, y: number, z: number, t: number): [number, number, number] => {
    if (t === VOXEL_BLOCK.LAVA) return [1.0, 0.48, 0.08];
    if (t === VOXEL_BLOCK.WOOD) return chunk.trunkRgb;
    if (t === VOXEL_BLOCK.CLOUDS) return chunk.cloudRgb;
    const cIdx = z * dimX + x;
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

    // Flat adjacency list (up to 6 neighbors per vertex)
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
        pinnedList.push(cx === 0 || cx === dimX || cz === 0 || cz === dimZ || (cy === 0 && chunk.verticalBoxIdx <= 0) ? 1 : 0);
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
          yEnd = Math.min(dimY - 1, (hY - worldBaseY) + 9); // includes trees above hY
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
          emitY(0); // bottom cap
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

  // Compute smooth normals on the shared-vertex topology before expanding per-face atlas UVs
  const sharedGeo = new THREE.BufferGeometry();
  sharedGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  sharedGeo.setIndex(indices);
  sharedGeo.computeVertexNormals();
  const sharedNormals = sharedGeo.getAttribute('normal').array as Float32Array;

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
  sharedGeo.dispose();

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(outPositions, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(outNormals, 3));
  geometry.setAttribute('color', new THREE.BufferAttribute(outColors, 3));
  geometry.setAttribute('uv', new THREE.BufferAttribute(outUvs, 2));
  geometry.computeBoundingSphere();

  return {
    geometry,
    triangleCount: faceCount * 2,
    vertexCount: faceCount * 6,
  };
}

/**
 * Generates tiled Three.js `detailMap`, `bumpMap`, and `waterBumpMap` DataTextures.
 */
export function buildBiomeThreeTextures(
  surfaceModel: PlanetarySurfaceModel,
  dominantBiomeId: number
): {
  detailMap: THREE.DataTexture;
  bumpMap: THREE.DataTexture;
  waterBumpMap: THREE.DataTexture;
  archetype: BiomeTextureArchetype;
} {
  loadStaticBiomeTextures();
  const archetype = getBiomeTextureArchetype(dominantBiomeId, surfaceModel);
  const size = 256;
  const detailData = new Uint8Array(size * size * 4);
  const bumpData = new Uint8Array(size * size * 4);
  const waterData = new Uint8Array(size * size * 4);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const sample = sampleTiledBiomeTexel(archetype, u, v);
      const idx = (y * size + x) * 4;

      const lumNorm = (sample.lum - 128) * 0.4 + (sample.ao - 200) * 0.2;
      const detailByte = Math.max(145, Math.min(255, Math.round(228 + lumNorm)));
      detailData[idx] = detailByte;
      detailData[idx + 1] = detailByte;
      detailData[idx + 2] = detailByte;
      detailData[idx + 3] = 255;

      const hByte = Math.max(0, Math.min(255, Math.round(sample.height)));
      bumpData[idx] = hByte;
      bumpData[idx + 1] = hByte;
      bumpData[idx + 2] = hByte;
      bumpData[idx + 3] = 255;

      const wave =
        Math.sin(u * Math.PI * 10 + Math.cos(v * Math.PI * 6) * 1.4) * 0.5 +
        Math.cos(v * Math.PI * 12 - u * Math.PI * 4) * 0.5;
      const wByte = Math.max(0, Math.min(255, Math.round(128 + wave * 60)));
      waterData[idx] = wByte;
      waterData[idx + 1] = wByte;
      waterData[idx + 2] = wByte;
      waterData[idx + 3] = 255;
    }
  }

  const configureTex = (tex: THREE.DataTexture) => {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.magFilter = THREE.LinearFilter;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.generateMipmaps = true;
    tex.needsUpdate = true;
    return tex;
  };

  return {
    detailMap: configureTex(new THREE.DataTexture(detailData, size, size, THREE.RGBAFormat)),
    bumpMap: configureTex(new THREE.DataTexture(bumpData, size, size, THREE.RGBAFormat)),
    waterBumpMap: configureTex(new THREE.DataTexture(waterData, size, size, THREE.RGBAFormat)),
    archetype,
  };
}

/**
 * Builds a 2D equirectangular Three.js `surfaceMap`, `bumpMap`, and `cloudMap` for the 3D Globe
 * directly from `pixelBuffer` and `PlanetarySurfaceModel`.
 */
export function build2DGlobeTextures(
  surfaceModel: PlanetarySurfaceModel,
  pixelBuffer: { width: number; height: number; pixels: Uint8ClampedArray }
): {
  surfaceMap: THREE.DataTexture;
  bumpMap: THREE.DataTexture;
  cloudMap: THREE.DataTexture;
} {
  const w = pixelBuffer.width;
  const h = pixelBuffer.height;
  const flippedSurface = new Uint8Array(w * h * 4);
  const bumpData = new Uint8Array(360 * 180 * 4);
  const cloudData = new Uint8Array(360 * 180 * 4);

  // Flip Y for Three.js SphereGeometry UV orientation
  for (let y = 0; y < h; y++) {
    const srcY = h - 1 - y;
    for (let x = 0; x < w; x++) {
      const srcIdx = (srcY * w + x) * 4;
      const dstIdx = (y * w + x) * 4;
      flippedSurface[dstIdx] = pixelBuffer.pixels[srcIdx];
      flippedSurface[dstIdx + 1] = pixelBuffer.pixels[srcIdx + 1];
      flippedSurface[dstIdx + 2] = pixelBuffer.pixels[srcIdx + 2];
      flippedSurface[dstIdx + 3] = 255;
    }
  }

  const [cr, cg, cb] = surfaceModel.atmospherePalette.cloudRgb;
  for (let y = 0; y < 180; y++) {
    const srcY = 179 - y;
    for (let x = 0; x < 360; x++) {
      const sIdx = srcY * 360 + x;
      const dIdx = (y * 360 + x) * 4;
      const hByte = Math.max(0, Math.min(255, Math.round(surfaceModel.hypsometry[sIdx] * 255)));
      bumpData[dIdx] = hByte;
      bumpData[dIdx + 1] = hByte;
      bumpData[dIdx + 2] = hByte;
      bumpData[dIdx + 3] = 255;

      const cAlpha = Math.max(
        0,
        Math.min(255, Math.round(surfaceModel.cloudGrid[sIdx] * surfaceModel.cloudOpacity * 255))
      );
      cloudData[dIdx] = cr;
      cloudData[dIdx + 1] = cg;
      cloudData[dIdx + 2] = cb;
      cloudData[dIdx + 3] = cAlpha;
    }
  }

  const makeTex = (data: Uint8Array, tw: number, th: number, srgb = false) => {
    const tex = new THREE.DataTexture(data, tw, th, THREE.RGBAFormat);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.magFilter = THREE.LinearFilter;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.generateMipmaps = true;
    if (srgb) tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    return tex;
  };

  return {
    surfaceMap: makeTex(flippedSurface, w, h, true),
    bumpMap: makeTex(bumpData, 360, 180),
    cloudMap: makeTex(cloudData, 360, 180, true),
  };
}
