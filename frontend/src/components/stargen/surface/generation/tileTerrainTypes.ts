/**
 * Types & cache for 3D Local Goldberg Tile Terrain rendering.
 */

import type { LocalTri, LocalVertex } from '../tileTerrainRasterizer';
import type { ProceduralTree } from '../proceduralTrees';
import type { GoldbergPlanetaryTile } from '../goldbergTileGrid';

export interface CloudPuff3D {
  x: number;
  y: number;
  z: number;
  rx: number;
  ry: number;
  density: number;
  isStormAnvil: boolean;
  hasLightning?: boolean;
  r?: number;
  g?: number;
  b?: number;
  baseR?: number;
  baseG?: number;
  baseB?: number;
}

export interface TileNeighborEntry {
  tile: GoldbergPlanetaryTile;
  azimuthDeg: number;
  compass: string;
}

export interface TileMeshData {
  sides: number;
  corners: [number, number][];
  vertices: LocalVertex[];
  triangles: LocalTri[];
  perimeterIndices: { vIdx: number; wedgeIdx: number }[];
  cloudPuffs: CloudPuff3D[];
  effCloudCover: number;
  TEX_RES: number;
  texR: Uint8Array;
  texG: Uint8Array;
  texB: Uint8Array;
  texBumpX: Int8Array;
  texBumpZ: Int8Array;
  texFlags: Uint8Array;
  texCloudShadow: Uint8Array;
  MIP_RES: number;
  mipR: Uint8Array;
  mipG: Uint8Array;
  mipB: Uint8Array;
  mipBumpX: Int8Array;
  mipBumpZ: Int8Array;
  tileSeed: number;
  trees: ProceduralTree[];
}

export function compassLabelFromAzimuth(azDeg: number): string {
  const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  const idx = Math.round((((azDeg % 360) + 360) % 360) / 45) % 8;
  return dirs[idx];
}

export const tileMeshCache = new Map<string, TileMeshData>();
