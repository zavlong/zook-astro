/**
 * Zook Astro — Smoothed Voxel Mesher & Biome Texture Builder
 *
 * Converts a 3D `VoxelGridData` occupancy grid into a shared-vertex, Taubin-smoothed
 * `THREE.BufferGeometry` with smooth vertex normals, baked vertex colors, and triplanar UVs,
 * paired with Three.js DataTextures derived from `biomeTextureAtlas`.
 */

import * as THREE from 'three';
import { VoxelGridData } from './voxelSurfaceGen';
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
  {
    // +X
    dir: [1, 0, 0],
    corners: [
      [1, 0, 0],
      [1, 1, 0],
      [1, 1, 1],
      [1, 0, 1],
    ],
    uvAxis: 'yz',
  },
  {
    // -X
    dir: [-1, 0, 0],
    corners: [
      [0, 0, 1],
      [0, 1, 1],
      [0, 1, 0],
      [0, 0, 0],
    ],
    uvAxis: 'yz',
  },
  {
    // +Y (Top)
    dir: [0, 1, 0],
    corners: [
      [0, 1, 1],
      [1, 1, 1],
      [1, 1, 0],
      [0, 1, 0],
    ],
    uvAxis: 'xz',
  },
  {
    // -Y (Bottom)
    dir: [0, -1, 0],
    corners: [
      [0, 0, 0],
      [1, 0, 0],
      [1, 0, 1],
      [0, 0, 1],
    ],
    uvAxis: 'xz',
  },
  {
    // +Z
    dir: [0, 0, 1],
    corners: [
      [1, 0, 1],
      [1, 1, 1],
      [0, 1, 1],
      [0, 0, 1],
    ],
    uvAxis: 'xy',
  },
  {
    // -Z
    dir: [0, 0, -1],
    corners: [
      [0, 0, 0],
      [0, 1, 0],
      [1, 1, 0],
      [1, 0, 0],
    ],
    uvAxis: 'xy',
  },
];

/**
 * Builds a shared-vertex, Taubin-smoothed `THREE.BufferGeometry` for all exposed faces
 * of voxels matching `targetType`.
 */
export function buildSmoothedVoxelMesh(
  grid: VoxelGridData,
  targetType: number,
  options: { smoothPasses?: number; uvScale?: number } = {}
): BuiltVoxelGeometry | null {
  const { dimX, dimY, dimZ, halfX, halfY, halfZ, occ, rgb, mode } = grid;
  const smoothPasses = options.smoothPasses ?? 3;
  const uvScale = options.uvScale ?? 0.14;

  const isOpaqueToTarget = (nType: number): boolean => {
    if (nType === targetType) return true;
    if (targetType === 1 && nType === 4) return true;
    if (targetType === 4 && nType === 1) return true;
    return false;
  };

  // Map corner grid key -> shared vertex index
  const vxStride = dimX + 1;
  const vyStride = dimY + 1;
  const cornerToVert = new Map<number, number>();
  const posList: number[] = [];
  const uvList: number[] = [];
  const colorSumList: number[] = [];
  const colorCountList: number[] = [];
  const pinnedList: boolean[] = [];
  const indices: number[] = [];
  const adjSets: Set<number>[] = [];

  const getOrCreateVert = (
    cx: number,
    cy: number,
    cz: number,
    r: number,
    g: number,
    b: number,
    uvAxis: 'xy' | 'xz' | 'yz'
  ): number => {
    const key = (cz * vyStride + cy) * vxStride + cx;
    let vIdx = cornerToVert.get(key);
    if (vIdx === undefined) {
      vIdx = posList.length / 3;
      cornerToVert.set(key, vIdx);
      posList.push(cx - halfX - 0.5, cy - halfY - 0.5, cz - halfZ - 0.5);

      const wx = cx - halfX;
      const wy = cy - halfY;
      const wz = cz - halfZ;
      if (uvAxis === 'xz') {
        uvList.push(wx * uvScale, wz * uvScale);
      } else if (uvAxis === 'xy') {
        uvList.push(wx * uvScale, wy * uvScale);
      } else {
        uvList.push(wz * uvScale, wy * uvScale);
      }

      colorSumList.push(r, g, b);
      colorCountList.push(1);
      adjSets.push(new Set<number>());

      const isChunkBorder =
        mode === 'chunk' &&
        (cx === 0 || cx === dimX || cz === 0 || cz === dimZ || cy === 0);
      pinnedList.push(isChunkBorder);
    } else {
      colorSumList[vIdx * 3] += r;
      colorSumList[vIdx * 3 + 1] += g;
      colorSumList[vIdx * 3 + 2] += b;
      colorCountList[vIdx] += 1;
    }
    return vIdx;
  };

  for (let z = 0; z < dimZ; z++) {
    for (let y = 0; y < dimY; y++) {
      for (let x = 0; x < dimX; x++) {
        const idx = (z * dimY + y) * dimX + x;
        if (occ[idx] !== targetType) continue;

        const r = rgb[idx * 3];
        const g = rgb[idx * 3 + 1];
        const b = rgb[idx * 3 + 2];

        for (let f = 0; f < 6; f++) {
          const face = FACE_DEFS[f];
          const nx = x + face.dir[0];
          const ny = y + face.dir[1];
          const nz = z + face.dir[2];

          let neighborOcc = 0;
          if (nx >= 0 && nx < dimX && ny >= 0 && ny < dimY && nz >= 0 && nz < dimZ) {
            neighborOcc = occ[(nz * dimY + ny) * dimX + nx];
          }
          if (isOpaqueToTarget(neighborOcc)) continue;

          const v0 = getOrCreateVert(
            x + face.corners[0][0],
            y + face.corners[0][1],
            z + face.corners[0][2],
            r,
            g,
            b,
            face.uvAxis
          );
          const v1 = getOrCreateVert(
            x + face.corners[1][0],
            y + face.corners[1][1],
            z + face.corners[1][2],
            r,
            g,
            b,
            face.uvAxis
          );
          const v2 = getOrCreateVert(
            x + face.corners[2][0],
            y + face.corners[2][1],
            z + face.corners[2][2],
            r,
            g,
            b,
            face.uvAxis
          );
          const v3 = getOrCreateVert(
            x + face.corners[3][0],
            y + face.corners[3][1],
            z + face.corners[3][2],
            r,
            g,
            b,
            face.uvAxis
          );

          indices.push(v0, v1, v2, v0, v2, v3);
          adjSets[v0].add(v1).add(v3);
          adjSets[v1].add(v0).add(v2);
          adjSets[v2].add(v1).add(v3);
          adjSets[v3].add(v2).add(v0);
        }
      }
    }
  }

  const vCount = posList.length / 3;
  if (vCount === 0 || indices.length === 0) return null;

  // Taubin surface smoothing (alternating positive lambda and negative mu passes to prevent shrinkage)
  const positions = new Float32Array(posList);
  const scratch = new Float32Array(posList.length);

  const runSmoothPass = (factor: number) => {
    scratch.set(positions);
    for (let i = 0; i < vCount; i++) {
      if (pinnedList[i]) continue;
      const neighbors = adjSets[i];
      if (neighbors.size === 0) continue;
      let sx = 0;
      let sy = 0;
      let sz = 0;
      for (const nIdx of neighbors) {
        sx += positions[nIdx * 3];
        sy += positions[nIdx * 3 + 1];
        sz += positions[nIdx * 3 + 2];
      }
      const inv = 1 / neighbors.size;
      const px = positions[i * 3];
      const py = positions[i * 3 + 1];
      const pz = positions[i * 3 + 2];
      scratch[i * 3] = px + factor * (sx * inv - px);
      scratch[i * 3 + 1] = py + factor * (sy * inv - py);
      scratch[i * 3 + 2] = pz + factor * (sz * inv - pz);
    }
    positions.set(scratch);
  };

  for (let p = 0; p < smoothPasses; p++) {
    runSmoothPass(0.48);
    runSmoothPass(-0.45);
  }

  const colors = new Float32Array(vCount * 3);
  for (let i = 0; i < vCount; i++) {
    const inv = 1 / Math.max(1, colorCountList[i]);
    colors[i * 3] = colorSumList[i * 3] * inv;
    colors[i * 3 + 1] = colorSumList[i * 3 + 1] * inv;
    colors[i * 3 + 2] = colorSumList[i * 3 + 2] * inv;
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geometry.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(uvList), 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();

  return {
    geometry,
    triangleCount: indices.length / 3,
    vertexCount: vCount,
  };
}

/**
 * Generates tiled Three.js `detailMap` and `bumpMap` DataTextures from `biomeTextureAtlas`
 * so smoothed voxel surfaces have real rock, dune, ice, basalt, or foliage surface texture.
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

      // Center detail brightness around ~225..255 so multiplying with vertexColors adds crisp grain without darkening
      const lumNorm = (sample.lum - 128) * 0.35 + (sample.ao - 200) * 0.18;
      const detailByte = Math.max(150, Math.min(255, Math.round(230 + lumNorm)));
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
