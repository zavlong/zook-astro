/**
 * Zook Astro — Projected 3D Globe Inverse Projection & Marker Helpers
 */

import type { SurfaceMapLayerType } from '../data/surfaceModelData';

export function hash2DGlobe(x: number, y: number, seed: number): number {
  let h = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1274126177);
  h = (h ^ (h >>> 13)) * 1274126177;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

export interface RenderProjectedGlobeOptions {
  activeLayer?: SurfaceMapLayerType;
  cloudCoverage?: number;
  showCloudsOverlay?: boolean;
  showGrid?: boolean;
  rotYaw?: number;
  rotPitch?: number;
  transparentBg?: boolean;
  includeRings?: boolean;
  selectedCoords?: { lat: number; lon: number } | null;
  goldbergOverlay?: {
    texelTileId: Uint16Array;
    cells: ReadonlyArray<{
      unitVec: [number, number, number];
      neighbors: number[];
      isPentagon: boolean;
    }>;
    selectedTileId?: number | null;
    hoveredTileId?: number | null;
  } | null;
}

/**
 * Inverse-projects a 2D pixel click/hover (px, py) on the 3D Globe canvas into planetary (lat, lon) degrees.
 */
export function pickLatLonFromProjectedGlobe(
  px: number,
  py: number,
  cx: number,
  cy: number,
  R: number,
  rotYaw: number,
  rotPitch: number,
  axialTiltDeg = 0
): { lat: number; lon: number } | null {
  const dx = px - cx;
  const dy = py - cy;
  const distSq = dx * dx + dy * dy;
  if (distSq > R * R) return null;

  const nx = dx / R;
  const ny = -dy / R;
  const nz = Math.sqrt(Math.max(0, 1 - nx * nx - ny * ny));

  const cosYaw = Math.cos(rotYaw);
  const sinYaw = Math.sin(rotYaw);
  const cosPitch = Math.cos(rotPitch);
  const sinPitch = Math.sin(rotPitch);

  const y1 = ny * cosPitch - nz * sinPitch;
  const z1 = ny * sinPitch + nz * cosPitch;
  const wx = nx * cosYaw + z1 * sinYaw;
  const wy = y1;
  const wz = -nx * sinYaw + z1 * cosYaw;

  const tiltRad = (Math.max(0, Math.min(90, axialTiltDeg)) * Math.PI) / 180;
  const cTilt = Math.cos(tiltRad * 0.38);
  const sTilt = Math.sin(tiltRad * 0.38);

  const sx = wx * cTilt - wy * sTilt;
  const sy = Math.max(-1, Math.min(1, wx * sTilt + wy * cTilt));
  const sz = wz;

  const lat = Math.round((Math.asin(sy) * 180) / Math.PI);
  const lon = Math.round((Math.atan2(sx, sz) * 180) / Math.PI);
  return { lat: Math.max(-90, Math.min(90, lat)), lon: Math.max(-180, Math.min(180, lon)) };
}
