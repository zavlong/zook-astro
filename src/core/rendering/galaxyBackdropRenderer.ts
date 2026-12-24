/**
 * Zook Astro — Blurred Galactic Disk Backdrop Renderer
 *
 * Rendering layer: offscreen Canvas 2D renderer turning galaxy sector hexes into
 * a continuous blurred WebP backdrop. Zero generation algorithms.
 */

import type { GalaxySectorHex } from '../data/galaxyData';

/**
 * Generates an in-memory blurred background image from the galaxy's sector hexes.
 */
export function generateBlurredGalaxyBackground(
  sectors: GalaxySectorHex[],
  columns: number,
  rows: number,
  colSpacing: number,
  rowSpacing: number,
  hexRadius: number,
  hexWidth: number,
  blurPx: number = 30
): string {
  if (typeof document === 'undefined') return '';

  const totalW = Math.round(columns * colSpacing + hexWidth);
  const totalH = Math.round(rows * rowSpacing + 2 * hexRadius);
  if (totalW <= 0 || totalH <= 0) return '';

  const scale = 0.25;
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(10, Math.round(totalW * scale));
  canvas.height = Math.max(10, Math.round(totalH * scale));
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  ctx.save();
  ctx.scale(scale, scale);

  for (const sector of sectors) {
    if (sector.density < 0.03) continue;
    const xOffset = sector.row % 2 === 1 ? hexWidth * 0.5 : 0;
    const cx = (sector.col - 1) * colSpacing + hexRadius + xOffset;
    const cy = (sector.row - 1) * rowSpacing + hexRadius;

    ctx.beginPath();
    ctx.arc(cx, cy, hexRadius * 1.35, 0, Math.PI * 2);
    ctx.fillStyle = sector.colorHex;
    ctx.globalAlpha = Math.min(1.0, sector.opacity * 1.4);
    ctx.fill();
  }
  ctx.restore();

  const blurCanvas = document.createElement('canvas');
  blurCanvas.width = canvas.width;
  blurCanvas.height = canvas.height;
  const blurCtx = blurCanvas.getContext('2d');
  if (!blurCtx) return canvas.toDataURL('image/webp', 0.85);

  blurCtx.filter = `blur(${Math.max(2, Math.round(blurPx * scale))}px)`;
  blurCtx.drawImage(canvas, 0, 0);

  blurCtx.filter = `blur(${Math.max(1, Math.round(blurPx * 0.5 * scale))}px)`;
  blurCtx.globalAlpha = 0.85;
  blurCtx.drawImage(canvas, 0, 0);

  return blurCanvas.toDataURL('image/webp', 0.85);
}
