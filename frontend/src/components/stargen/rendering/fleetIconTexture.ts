/**
 * Zook Astro — Cached High-DPI 2D GPU Billboard Textures for Fleet Icons
 *
 * Renders crisp `128×128` Canvas2D circular tactical medallions (faction ring,
 * obsidian disc, hull-class vector glyph, selection halo, status dot) into
 * cached `THREE.Texture` instances consumed directly by WebGPU `THREE.Mesh`
 * billboards inside `SystemShips3D.tsx`.
 *
 * Zero React, zero DOM dependency at import time — safely falls back to a 1×1
 * `DataTexture` under headless Node/Vitest environments.
 */

import * as THREE from 'three';

export type FleetIconStatus = 'idle' | 'transit' | 'queued';

const ICON_SIZE = 128;
const CENTER = ICON_SIZE / 2;
const DISC_RADIUS = 44;
const GLYPH_SCALE = 3.2;

const textureCache = new Map<string, THREE.Texture>();

function gx(x: number): number {
  return CENTER + (x - 9) * GLYPH_SCALE;
}

function gy(y: number): number {
  return CENTER + (y - 9) * GLYPH_SCALE;
}

function hexToRgba(hex: string, alpha: number): string {
  const c = new THREE.Color(hex);
  const r = Math.round(c.r * 255);
  const g = Math.round(c.g * 255);
  const b = Math.round(c.b * 255);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function drawPolygon(
  ctx: CanvasRenderingContext2D,
  pts: ReadonlyArray<readonly [number, number]>
): void {
  ctx.beginPath();
  ctx.moveTo(gx(pts[0][0]), gy(pts[0][1]));
  for (let i = 1; i < pts.length; i++) {
    ctx.lineTo(gx(pts[i][0]), gy(pts[i][1]));
  }
  ctx.closePath();
}

function drawShipGlyph(
  ctx: CanvasRenderingContext2D,
  shipClassId: string,
  colorHex: string
): void {
  ctx.save();
  ctx.strokeStyle = colorHex;
  ctx.fillStyle = colorHex;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  switch (shipClassId) {
    case 'probe':
      ctx.beginPath();
      ctx.arc(CENTER, CENTER, 3 * GLYPH_SCALE, 0, Math.PI * 2);
      ctx.fillStyle = hexToRgba(colorHex, 0.35);
      ctx.fill();
      ctx.lineWidth = 4.6;
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(gx(9), gy(2));
      ctx.lineTo(gx(9), gy(5));
      ctx.moveTo(gx(9), gy(13));
      ctx.lineTo(gx(9), gy(16));
      ctx.moveTo(gx(2), gy(9));
      ctx.lineTo(gx(5), gy(9));
      ctx.moveTo(gx(13), gy(9));
      ctx.lineTo(gx(16), gy(9));
      ctx.stroke();
      break;

    case 'lander':
      drawPolygon(ctx, [
        [9, 3],
        [14, 11],
        [4, 11],
      ]);
      ctx.fillStyle = hexToRgba(colorHex, 0.35);
      ctx.fill();
      ctx.lineWidth = 4.6;
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(gx(6), gy(11));
      ctx.lineTo(gx(4), gy(15));
      ctx.moveTo(gx(12), gy(11));
      ctx.lineTo(gx(14), gy(15));
      ctx.stroke();
      break;

    case 'freighter':
      drawPolygon(ctx, [
        [9, 2.5],
        [15, 9],
        [9, 15.5],
        [3, 9],
      ]);
      ctx.fillStyle = hexToRgba(colorHex, 0.32);
      ctx.fill();
      ctx.lineWidth = 4.4;
      ctx.stroke();
      ctx.fillStyle = colorHex;
      ctx.fillRect(gx(7), gy(7), 4 * GLYPH_SCALE, 4 * GLYPH_SCALE);
      break;

    case 'colony_ark':
      ctx.beginPath();
      ctx.arc(CENTER, CENTER, 5.5 * GLYPH_SCALE, 0, Math.PI * 2);
      ctx.lineWidth = 4.4;
      ctx.setLineDash([10, 5]);
      ctx.stroke();
      ctx.setLineDash([]);
      drawPolygon(ctx, [
        [9, 2],
        [11.2, 9],
        [9, 16],
        [6.8, 9],
      ]);
      ctx.fillStyle = hexToRgba(colorHex, 0.58);
      ctx.fill();
      ctx.lineWidth = 3.2;
      ctx.stroke();
      break;

    case 'corvette':
      drawPolygon(ctx, [
        [16, 9],
        [5, 3.5],
        [7.5, 9],
        [5, 14.5],
      ]);
      ctx.fillStyle = hexToRgba(colorHex, 0.42);
      ctx.fill();
      ctx.lineWidth = 3.6;
      ctx.stroke();
      drawPolygon(ctx, [
        [11, 9],
        [4, 6.5],
        [5.2, 9],
        [4, 11.5],
      ]);
      ctx.fillStyle = colorHex;
      ctx.fill();
      break;

    case 'frigate':
      drawPolygon(ctx, [
        [16.5, 9],
        [6, 2.5],
        [7.8, 6.5],
        [2, 9],
        [7.8, 11.5],
        [6, 15.5],
      ]);
      ctx.fillStyle = hexToRgba(colorHex, 0.45);
      ctx.fill();
      ctx.lineWidth = 3.8;
      ctx.stroke();
      break;

    case 'ftl_vessel':
      drawPolygon(ctx, [
        [16.5, 9],
        [9, 4],
        [2, 9],
        [9, 14],
      ]);
      ctx.fillStyle = hexToRgba(colorHex, 0.58);
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 3.0;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(CENTER, CENTER, 2.2 * GLYPH_SCALE, 0, Math.PI * 2);
      ctx.fillStyle = '#ffffff';
      ctx.fill();
      break;

    default:
      // Shuttle / default arrow glyph
      drawPolygon(ctx, [
        [15.5, 9],
        [4.5, 4],
        [6.7, 9],
        [4.5, 14],
      ]);
      ctx.fillStyle = hexToRgba(colorHex, 0.48);
      ctx.fill();
      ctx.lineWidth = 4.0;
      ctx.stroke();
      break;
  }

  ctx.restore();
}

export function buildFleetIconCacheKey(
  shipClassId: string,
  colorHex: string,
  isSelected: boolean,
  status: FleetIconStatus
): string {
  return `${shipClassId}|${colorHex.toLowerCase()}|${isSelected ? 1 : 0}|${status}`;
}

/**
 * Returns a cached `THREE.Texture` containing the 2D GPU tactical medallion for
 * the given ship class, faction color, selection state, and order status.
 * Do NOT dispose returned textures in individual ship unmount cleanups.
 */
export function getFleetIconTexture(
  shipClassId: string,
  colorHex: string,
  isSelected: boolean,
  status: FleetIconStatus
): THREE.Texture {
  const key = buildFleetIconCacheKey(shipClassId, colorHex, isSelected, status);
  const cached = textureCache.get(key);
  if (cached) return cached;

  if (typeof document === 'undefined') {
    const fallback = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
    fallback.colorSpace = THREE.SRGBColorSpace;
    fallback.needsUpdate = true;
    textureCache.set(key, fallback);
    return fallback;
  }

  const canvas = document.createElement('canvas');
  canvas.width = ICON_SIZE;
  canvas.height = ICON_SIZE;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    ctx.clearRect(0, 0, ICON_SIZE, ICON_SIZE);

    // Outer soft radial glow
    const glowColor = isSelected ? '#f5b84c' : colorHex;
    const grad = ctx.createRadialGradient(CENTER, CENTER, DISC_RADIUS - 4, CENTER, CENTER, 62);
    grad.addColorStop(0, hexToRgba(glowColor, isSelected ? 0.58 : 0.28));
    grad.addColorStop(1, hexToRgba(glowColor, 0));
    ctx.beginPath();
    ctx.arc(CENTER, CENTER, 62, 0, Math.PI * 2);
    ctx.fillStyle = grad;
    ctx.fill();

    // Dark obsidian filled disc
    ctx.beginPath();
    ctx.arc(CENTER, CENTER, DISC_RADIUS, 0, Math.PI * 2);
    ctx.fillStyle = isSelected ? 'rgba(20, 26, 40, 0.96)' : 'rgba(7, 13, 26, 0.92)';
    ctx.fill();

    // Bold crisp border ring
    ctx.lineWidth = isSelected ? 7 : 6;
    ctx.strokeStyle = isSelected ? '#f5b84c' : colorHex;
    ctx.stroke();

    // Centered large hull-class glyph
    drawShipGlyph(ctx, shipClassId, colorHex);

    // Corner status indicator dot
    if (status !== 'idle') {
      const dotX = 96;
      const dotY = 32;
      const dotR = 11;
      ctx.beginPath();
      ctx.arc(dotX, dotY, dotR + 4, 0, Math.PI * 2);
      ctx.fillStyle = '#070d1a';
      ctx.fill();
      ctx.beginPath();
      ctx.arc(dotX, dotY, dotR, 0, Math.PI * 2);
      ctx.fillStyle = status === 'transit' ? '#58c4ff' : '#f5b84c';
      ctx.fill();
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;

  textureCache.set(key, tex);
  return tex;
}
