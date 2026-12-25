/**
 * Zook Astro — Voxel Surface Data Contracts (Pure Types Only)
 *
 * Zero React, zero Three.js, zero generation logic.
 */

export interface VoxelChunkSummary {
  dimX: number;
  dimY: number;
  dimZ: number;
  halfX: number;
  halfY: number;
  halfZ: number;
  solidHeights: Int32Array;
  centerLatCentideg: number;
  centerLonCentideg: number;
  stepCentideg: number;
  stepDeg: number;
  lodLevel: number;
  verticalBoxIdx: number;
  worldBaseY: number;
  isNoSurface: boolean;
  hasLiquid: boolean;
  seaLevelY: number;
  seaLevelWorldY: number;
  seaColorHex: string;
}

export interface RawForestInstanceBuffers {
  count: number;
  positions: Float32Array;
  transforms: Float32Array;
  canopyColors: Float32Array;
  trunkColors: Float32Array;
}

export interface VoxelChunkData extends VoxelChunkSummary {
  occ: Uint8Array;
  colRgb: Float32Array;
  basaltRgb: [number, number, number];
  crustRgb: [number, number, number];
  sedimentRgb: [number, number, number];
  floraRgb: [number, number, number];
  algalRgb: [number, number, number];
  seaRgb: [number, number, number];
  trunkRgb: [number, number, number];
  cloudRgb: [number, number, number];
  forest?: RawForestInstanceBuffers | null;
}

export interface RawVoxelMeshBuffers {
  positions: Float32Array;
  normals: Float32Array;
  colors: Float32Array;
  uvs: Float32Array;
  triangleCount: number;
  vertexCount: number;
}

export interface RawOuterSkirtBuffers {
  positions: Float32Array;
  normals: Float32Array;
  colors: Float32Array;
  uvs: Float32Array;
  indices: Uint32Array;
}

export interface GeneratedVoxelSectorRaw {
  chunkMeta: VoxelChunkSummary;
  solid: RawVoxelMeshBuffers | null;
  liquid: RawVoxelMeshBuffers | null;
  algal?: RawVoxelMeshBuffers | null;
  emissive: RawVoxelMeshBuffers | null;
  clouds: RawVoxelMeshBuffers | null;
  outerSkirt: RawOuterSkirtBuffers;
  forest?: RawForestInstanceBuffers | null;
}

export type VoxelSubMode = 'planet' | 'chunk';

export interface VoxelHoverInfo {
  latLabel: string;
  lonLabel: string;
  biomeName: string;
  hex: string;
}

export interface AtmoSkyAndLighting {
  zenithHex: string;
  horizonHex: string;
  sunLightHex: string;
  hemiSkyHex: string;
  hemiGroundHex: string;
  fogHex: string;
  atmoDensity: number;
}
