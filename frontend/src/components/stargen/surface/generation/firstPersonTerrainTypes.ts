/**
 * Types & mirror-folding coordinate helpers for First-Person Surface Explorer.
 */

import type { GoldbergPlanetaryTile } from '../goldbergTileGrid';

export type CameraHeightMode = 'walk' | 'skim' | 'flight';

export interface FirstPersonCameraState {
  x: number;
  z: number;
  y: number;
  yaw: number;
  pitch: number;
  velForward: number;
  velStrafe: number;
}

export interface FirstPersonNeighborEntry {
  tile: GoldbergPlanetaryTile;
  azimuthDeg: number;
  compass: string;
}

export interface FirstPersonTerrainData {
  TEX_RES: number;
  heightMap: Float32Array;
  texR: Uint8Array;
  texG: Uint8Array;
  texB: Uint8Array;
  normXMap: Int8Array;
  normZMap: Int8Array;
  flagsMap: Uint8Array;
  cloudMap: Uint8Array;
  MIP1_RES: number;
  mip1R: Uint8Array;
  mip1G: Uint8Array;
  mip1B: Uint8Array;
  mip1NX: Int8Array;
  mip1NZ: Int8Array;
  MIP2_RES: number;
  mip2R: Uint8Array;
  mip2G: Uint8Array;
  mip2B: Uint8Array;
  mip2NX: Int8Array;
  mip2NZ: Int8Array;
  effCloudCover: number;
}

export function compassLabelFromAzimuth(azDeg: number): string {
  const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  const idx = Math.round((((azDeg % 360) + 360) % 360) / 45) % 8;
  return dirs[idx];
}

export function foldMirror(v: number): number {
  const period = 4.0;
  const m = ((v + 1.0) % period + period) % period;
  return m <= 2.0 ? m - 1.0 : 3.0 - m;
}

export function foldMirrorWithSign(v: number): { val: number; sign: number } {
  const period = 4.0;
  const m = ((v + 1.0) % period + period) % period;
  return m <= 2.0 ? { val: m - 1.0, sign: 1.0 } : { val: 3.0 - m, sign: -1.0 };
}
