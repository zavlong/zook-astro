/**
 * Zook Astro: Early Space Age — Pixel-Exact Spherical Voronoi Globe Overlay Texture
 *
 * Samples the exact same `THREE.SphereGeometry` UV parameterization as
 * `planetClimateFlowTexture.ts` and `SurfaceGlobe3D.tsx`:
 *   x = -cos(phi) * sin(theta), y = cos(theta), z = sin(phi) * sin(theta)
 *   where phi = u * 2*PI and theta = (py / H) * PI.
 *
 * Draws translucent faction territory tints and crisp Voronoi borders so Zook Astro's
 * real 3D continents, oceans, clouds, and city lights shine straight through!
 */

import * as THREE from 'three';
import type { FactionState, GameOrder, WorldBody } from '../sim/types';

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return [148, 197, 255];
  const n = parseInt(clean, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function buildVoronoiSphereTexture(
  body: WorldBody,
  factions: readonly FactionState[],
  selectedCellId: string | null,
  pendingOrders: readonly GameOrder[]
): THREE.CanvasTexture | null {
  const cells = body.voronoiCells;
  if (!cells || cells.length === 0 || body.isGasOrIceGiant) return null;

  const W = 768;
  const H = 384;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const factionColorRgb = new Map<string, [number, number, number]>();
  for (const f of factions) {
    factionColorRgb.set(f.id, hexToRgb(f.colorHex));
  }

  const pendingCellIds = new Set<string>();
  for (const o of pendingOrders) {
    if (o.kind === 'build_district' && o.bodyId === body.id) {
      pendingCellIds.add(o.cellId);
    }
  }

  const count = cells.length;
  const dx = new Float32Array(count);
  const dy = new Float32Array(count);
  const dz = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    dx[i] = cells[i].dir[0];
    dy[i] = cells[i].dir[1];
    dz[i] = cells[i].dir[2];
  }

  // First pass: nearest cell index for every equirectangular texel
  const idxGrid = new Int16Array(W * H);
  for (let py = 0; py < H; py++) {
    const theta = ((py + 0.5) / H) * Math.PI;
    const sinT = Math.sin(theta);
    const uy = Math.cos(theta);
    const rowOff = py * W;
    for (let px = 0; px < W; px++) {
      const phi = ((px + 0.5) / W) * Math.PI * 2;
      const ux = -Math.cos(phi) * sinT;
      const uz = Math.sin(phi) * sinT;
      let bestIdx = 0;
      let bestDot = -Infinity;
      for (let i = 0; i < count; i++) {
        const dot = ux * dx[i] + uy * dy[i] + uz * dz[i];
        if (dot > bestDot) {
          bestDot = dot;
          bestIdx = i;
        }
      }
      idxGrid[rowOff + px] = bestIdx;
    }
  }

  // Second pass: paint translucent territory fill + sharp crisp Voronoi edges
  const img = ctx.createImageData(W, H);
  const out = img.data;
  const solarRgb: [number, number, number] = [245, 184, 76];
  const iceRgb: [number, number, number] = [88, 196, 255];

  for (let py = 0; py < H; py++) {
    const rowOff = py * W;
    for (let px = 0; px < W; px++) {
      const k = rowOff + px;
      const ci = idxGrid[k];
      const cell = cells[ci];

      const isBorder =
        ci !== idxGrid[rowOff + ((px + 1) % W)] ||
        ci !== idxGrid[rowOff + ((px - 1 + W) % W)] ||
        (py > 0 && ci !== idxGrid[k - W]) ||
        (py + 1 < H && ci !== idxGrid[k + W]);

      const isSelected = cell.id === selectedCellId;
      const isPending = pendingCellIds.has(cell.id);
      const isBuilding = Boolean(cell.construction);
      const ownerRgb = cell.ownerFactionId ? factionColorRgb.get(cell.ownerFactionId) : undefined;

      const p4 = k * 4;
      if (isBorder) {
        if (isSelected) {
          out[p4] = solarRgb[0];
          out[p4 + 1] = solarRgb[1];
          out[p4 + 2] = solarRgb[2];
          out[p4 + 3] = 245;
        } else if (isPending || isBuilding) {
          out[p4] = iceRgb[0];
          out[p4 + 1] = iceRgb[1];
          out[p4 + 2] = iceRgb[2];
          out[p4 + 3] = 220;
        } else if (ownerRgb) {
          out[p4] = ownerRgb[0];
          out[p4 + 1] = ownerRgb[1];
          out[p4 + 2] = ownerRgb[2];
          out[p4 + 3] = 210;
        } else {
          out[p4] = 160;
          out[p4 + 1] = 205;
          out[p4 + 2] = 255;
          out[p4 + 3] = 115;
        }
      } else if (isSelected) {
        out[p4] = solarRgb[0];
        out[p4 + 1] = solarRgb[1];
        out[p4 + 2] = solarRgb[2];
        out[p4 + 3] = 52;
      } else if (isPending) {
        out[p4] = iceRgb[0];
        out[p4 + 1] = iceRgb[1];
        out[p4 + 2] = iceRgb[2];
        out[p4 + 3] = 44;
      } else if (isBuilding) {
        out[p4] = solarRgb[0];
        out[p4 + 1] = solarRgb[1];
        out[p4 + 2] = solarRgb[2];
        out[p4 + 3] = 36;
      } else if (ownerRgb) {
        out[p4] = ownerRgb[0];
        out[p4 + 1] = ownerRgb[1];
        out[p4 + 2] = ownerRgb[2];
        out[p4 + 3] = 38;
      } else {
        out[p4 + 3] = 0;
      }
    }
  }

  ctx.putImageData(img, 0, 0);

  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

/**
 * Draws a crisp equirectangular Voronoi colony overlay aligned pixel-exact to
 * `AtlasPlanetCanvas mode="map"` (`lon = (u - 0.5)*2π`, `lat = (0.5 - v)*π`).
 */
export function drawVoronoiEquirectCanvas(
  canvas: HTMLCanvasElement,
  body: WorldBody,
  factions: readonly FactionState[],
  selectedCellId: string | null,
  pendingOrders: readonly GameOrder[],
  districtShortLabel?: (district: string) => string
): void {
  const cells = body.voronoiCells;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const W = canvas.width;
  const H = canvas.height;
  ctx.clearRect(0, 0, W, H);
  if (!cells || cells.length === 0 || body.isGasOrIceGiant || W < 4 || H < 4) return;

  const factionColorRgb = new Map<string, [number, number, number]>();
  const factionHex = new Map<string, string>();
  for (const f of factions) {
    factionColorRgb.set(f.id, hexToRgb(f.colorHex));
    factionHex.set(f.id, f.colorHex);
  }

  const pendingCellIds = new Set<string>();
  for (const o of pendingOrders) {
    if (o.kind === 'build_district' && o.bodyId === body.id) {
      pendingCellIds.add(o.cellId);
    }
  }

  const count = cells.length;
  const dx = new Float32Array(count);
  const dy = new Float32Array(count);
  const dz = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    dx[i] = cells[i].dir[0];
    dy[i] = cells[i].dir[1];
    dz[i] = cells[i].dir[2];
  }

  const idxGrid = new Int16Array(W * H);
  for (let py = 0; py < H; py++) {
    const lat = (0.5 - (py + 0.5) / H) * Math.PI;
    const cosLat = Math.cos(lat);
    const uy = Math.sin(lat);
    const rowOff = py * W;
    for (let px = 0; px < W; px++) {
      const lon = ((px + 0.5) / W - 0.5) * Math.PI * 2;
      const ux = cosLat * Math.sin(lon);
      const uz = cosLat * Math.cos(lon);
      let bestIdx = 0;
      let bestDot = -Infinity;
      for (let i = 0; i < count; i++) {
        const dot = ux * dx[i] + uy * dy[i] + uz * dz[i];
        if (dot > bestDot) {
          bestDot = dot;
          bestIdx = i;
        }
      }
      idxGrid[rowOff + px] = bestIdx;
    }
  }

  const img = ctx.createImageData(W, H);
  const out = img.data;
  for (let py = 0; py < H; py++) {
    const rowOff = py * W;
    for (let px = 0; px < W; px++) {
      const k = rowOff + px;
      const ci = idxGrid[k];
      const cell = cells[ci];
      const isBorder =
        ci !== idxGrid[rowOff + ((px + 1) % W)] ||
        ci !== idxGrid[rowOff + ((px - 1 + W) % W)] ||
        (py > 0 && ci !== idxGrid[k - W]) ||
        (py + 1 < H && ci !== idxGrid[k + W]);

      const isSelected = cell.id === selectedCellId;
      const isPending = pendingCellIds.has(cell.id);
      const isBuilding = Boolean(cell.construction);
      const ownerRgb = cell.ownerFactionId ? factionColorRgb.get(cell.ownerFactionId) : undefined;
      const p4 = k * 4;

      if (isBorder) {
        if (isSelected) {
          out[p4] = 245; out[p4 + 1] = 184; out[p4 + 2] = 76; out[p4 + 3] = 250;
        } else if (isPending || isBuilding) {
          out[p4] = 88; out[p4 + 1] = 196; out[p4 + 2] = 255; out[p4 + 3] = 225;
        } else if (ownerRgb) {
          out[p4] = ownerRgb[0]; out[p4 + 1] = ownerRgb[1]; out[p4 + 2] = ownerRgb[2]; out[p4 + 3] = 215;
        } else {
          out[p4] = 160; out[p4 + 1] = 205; out[p4 + 2] = 255; out[p4 + 3] = 120;
        }
      } else if (isSelected) {
        out[p4] = 245; out[p4 + 1] = 184; out[p4 + 2] = 76; out[p4 + 3] = 56;
      } else if (isPending || isBuilding) {
        out[p4] = 88; out[p4 + 1] = 196; out[p4 + 2] = 255; out[p4 + 3] = 44;
      } else if (ownerRgb) {
        out[p4] = ownerRgb[0]; out[p4 + 1] = ownerRgb[1]; out[p4 + 2] = ownerRgb[2]; out[p4 + 3] = 40;
      }
    }
  }
  ctx.putImageData(img, 0, 0);

  // Paint crisp city/district markers at each Voronoi anchor
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (const cell of cells) {
    const cx = ((cell.lon + 180) / 360) * W;
    const cy = ((90 - cell.lat) / 180) * H;
    const isSelected = cell.id === selectedCellId;
    const col = isSelected
      ? '#f5b84c'
      : (cell.ownerFactionId && factionHex.get(cell.ownerFactionId)) || '#eaf1fb';

    ctx.beginPath();
    ctx.arc(cx, cy, isSelected ? 5 : 3.5, 0, Math.PI * 2);
    ctx.fillStyle = col;
    ctx.fill();
    ctx.lineWidth = 1.2;
    ctx.strokeStyle = 'rgba(3,6,13,0.9)';
    ctx.stroke();

    const tag = cell.district && districtShortLabel ? ` [${districtShortLabel(cell.district)}]` : '';
    const label = `${cell.name}${tag}`;
    ctx.font = `${isSelected ? '600' : '500'} ${Math.max(10, Math.round(H * 0.029))}px "Space Grotesk", sans-serif`;
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(3,6,13,0.86)';
    ctx.strokeText(label, cx, cy - 11);
    ctx.fillStyle = col;
    ctx.fillText(label, cx, cy - 11);
  }
}
