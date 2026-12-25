import type { GalaxyMorphology } from '../../../core/data/galaxyData';
import { hexToRgb } from '../../../core/math/colorUtils';

export const GALAXY_3D_HEX_RADIUS = 2.6;
export const SQRT3 = Math.sqrt(3);
export const HEX_WIDTH = SQRT3 * GALAXY_3D_HEX_RADIUS;
export const COL_SPACING = HEX_WIDTH;
export const ROW_SPACING = 1.5 * GALAXY_3D_HEX_RADIUS;

export function hexToRgb01(hex: string): [number, number, number] {
  const [r, g, b] = hexToRgb(hex);
  return [r / 255, g / 255, b / 255];
}

/**
 * Blends a sector's normal background RGB [0..1] with vivid electric magenta
 * and applies a contrast/vibrance curve so H-II nebulae pop crisply in 3D.
 */
export function mixSectorWithMagenta(
  r: number,
  g: number,
  b: number,
  magentaWeight = 0.62
): [number, number, number] {
  const w = Math.max(0, Math.min(1, magentaWeight));
  const inv = 1 - w;
  const mr = r * inv + 1.0 * w;
  const mg = g * inv + 0.08 * w;
  const mb = b * inv + 0.8 * w;

  const peak = Math.max(mr, mg, mb, 1e-4);
  const lift = peak < 0.78 ? 0.88 / peak : 1.0;
  const cr = Math.min(1.0, Math.pow(Math.min(1.0, mr * lift), 0.92));
  const cg = Math.max(0.04, Math.min(0.88, Math.pow(Math.max(0.0, mg * lift), 1.38) * 0.78));
  const cb = Math.min(1.0, Math.pow(Math.min(1.0, mb * lift), 0.92));
  return [cr, cg, cb];
}

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function gaussianPair(rand: () => number): [number, number] {
  const u1 = Math.max(1e-6, rand());
  const u2 = rand();
  const mag = Math.sqrt(-2 * Math.log(u1));
  return [mag * Math.cos(u2 * Math.PI * 2), mag * Math.sin(u2 * Math.PI * 2)];
}

/**
 * Exact 1:1 mapping from 1-indexed odd-r hex `(col, row)` onto centered XZ world plane.
 */
export function sectorToWorldXZ(
  col: number,
  row: number,
  columns: number,
  rows: number
): { x: number; z: number } {
  const totalW = (columns - 1) * COL_SPACING + HEX_WIDTH * 1.5;
  const totalH = (rows - 1) * ROW_SPACING + 2 * GALAXY_3D_HEX_RADIUS;
  const xOffset = row % 2 === 1 ? HEX_WIDTH * 0.5 : 0;
  const x = (col - 1) * COL_SPACING + GALAXY_3D_HEX_RADIUS + xOffset - totalW * 0.5;
  const z = (row - 1) * ROW_SPACING + GALAXY_3D_HEX_RADIUS - totalH * 0.5;
  return { x, z };
}

/**
 * Inverse O(1) lookup from XZ plane intersection point to sector coord string (e.g. "2525").
 */
export function worldXZToSectorCoord(
  x: number,
  z: number,
  columns: number,
  rows: number
): string | null {
  const totalW = (columns - 1) * COL_SPACING + HEX_WIDTH * 1.5;
  const totalH = (rows - 1) * ROW_SPACING + 2 * GALAXY_3D_HEX_RADIUS;
  const lz = z + totalH * 0.5 - GALAXY_3D_HEX_RADIUS;
  const rowApprox = Math.round(lz / ROW_SPACING) + 1;

  let bestCoord: string | null = null;
  let bestDistSq = GALAXY_3D_HEX_RADIUS * GALAXY_3D_HEX_RADIUS * 1.15;

  for (let dr = -1; dr <= 1; dr++) {
    const r = rowApprox + dr;
    if (r < 1 || r > rows) continue;
    const xOffset = r % 2 === 1 ? HEX_WIDTH * 0.5 : 0;
    const lx = x + totalW * 0.5 - GALAXY_3D_HEX_RADIUS - xOffset;
    const colApprox = Math.round(lx / COL_SPACING) + 1;
    for (let dc = -1; dc <= 1; dc++) {
      const c = colApprox + dc;
      if (c < 1 || c > columns) continue;
      const center = sectorToWorldXZ(c, r, columns, rows);
      const dx = x - center.x;
      const dz = z - center.z;
      const dSq = dx * dx + dz * dz;
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        bestCoord = `${String(c).padStart(2, '0')}${String(r).padStart(2, '0')}`;
      }
    }
  }
  return bestCoord;
}

/**
 * Builds a closed pointy-topped hexagon outline (12 vertices = 6 line segments) at `y`.
 */
export function buildHexRingPositions(
  cx: number,
  cz: number,
  radius: number,
  y: number
): Float32Array {
  const out = new Float32Array(12 * 3);
  let ptr = 0;
  for (let i = 0; i < 6; i++) {
    const a0 = ((60 * i - 30) * Math.PI) / 180;
    const a1 = ((60 * (i + 1) - 30) * Math.PI) / 180;
    out[ptr++] = cx + radius * Math.cos(a0);
    out[ptr++] = y;
    out[ptr++] = cz + radius * Math.sin(a0);
    out[ptr++] = cx + radius * Math.cos(a1);
    out[ptr++] = y;
    out[ptr++] = cz + radius * Math.sin(a1);
  }
  return out;
}

export function verticalScaleHeight(
  rNorm: number,
  morphology: GalaxyMorphology,
  coreRadiusFraction: number
): number {
  if (morphology === 'empty') return 0;
  const r = Math.max(0, Math.min(1.4, rNorm));
  const coreFrac = Math.max(0.08, coreRadiusFraction || 0.16);

  if (morphology === 'elliptical') {
    return 24.0 * Math.sqrt(Math.max(0.06, 1 - Math.min(0.94, r * r)));
  }
  if (morphology === 'irregular') {
    return 7.5 * (0.45 + 0.55 * Math.exp(-r * r * 1.4));
  }
  if (morphology === 'lenticular') {
    return 2.4 + 12.5 * Math.exp(-Math.pow(r / (coreFrac * 1.25), 2));
  }
  if (morphology === 'ring') {
    return 1.8 + 11.0 * Math.exp(-Math.pow(r / (coreFrac * 1.15), 2));
  }
  const hDisk = 2.0;
  const hBulge = 13.5 * Math.exp(-Math.pow(r / (coreFrac * 1.2), 2));
  return hDisk + hBulge;
}
