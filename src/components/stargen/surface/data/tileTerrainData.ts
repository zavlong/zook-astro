/**
 * Zook Astro — Pure GPU-Ready 3D Tile Terrain Data Structures
 *
 * Pure data module (zero React, zero Three.js, zero DOM dependencies).
 */

import type { GoldbergPlanetaryTile } from '../goldbergTileGrid';

export interface TileNeighborInfo {
  tile: GoldbergPlanetaryTile;
  azimuthDeg: number;
  compass: string;
}

export interface TileCloudPuff {
  x: number;
  y: number;
  z: number;
  rx: number;
  ry: number;
  density: number; // [0..1]
  isStormAnvil: boolean;
  hasLightning?: boolean;
  r: number;
  g: number;
  b: number;
  baseR: number;
  baseG: number;
  baseB: number;
}

export interface TileTreeInstance {
  x: number;
  y: number; // Ground elevation (unscaled local height)
  z: number;
  height: number;
  radius: number;
  style: 0 | 1 | 2; // 0 = broadleaf, 1 = conifer, 2 = umbrella / mangrove
  yaw: number;
  barkRgb: [number, number, number]; // [0..1]
  foliageRgb: [number, number, number]; // [0..1]
}

export interface TileTerrainMeshData {
  sides: number;
  corners: [number, number][];
  tileSeed: number;
  effCloudCover: number;
  /** Interleaved XYZ positions for hex/pentagon terrain mesh (unscaled local Y). */
  positions: Float32Array;
  /** Smoothed XYZ normals for hex/pentagon terrain mesh. */
  normals: Float32Array;
  /** UVs in [0,1] mapped directly from local (px, pz) in [-1, 1]. */
  uvs: Float32Array;
  /** Triangle indices for terrain mesh. */
  indices: Uint32Array;
  /** XYZ positions for the perimeter hex/pentagon line loop (unscaled local Y). */
  perimeterPositions: Float32Array;
  /** Resolution of GPU DataTextures (square). */
  texRes: number;
  /** RGBA8 texture: RGB = albedo, A = cloud shadow mask [0..255]. */
  albedoRgba: Uint8Array;
  /** RGBA8 texture: R = bumpX*64+128, G = bumpZ*64+128, B = specular mask, A = lava emissive mask. */
  materialRgba: Uint8Array;
  /** Lightweight instanced tree descriptors (rendered on GPU via InstancedMesh). */
  trees: TileTreeInstance[];
  /** Volumetric cloud puffs (rendered on GPU via InstancedMesh billboards). */
  cloudPuffs: TileCloudPuff[];
}
