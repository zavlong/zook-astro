/**
 * Zook Astro: Early Space Age — Procedural PBR Aerospace Texture Suite
 *
 * Generates & caches tileable 256×256 HTML5 Canvas PBR maps (`map`, `bumpMap`,
 * `roughnessMap`) for 5 selectable spacecraft/station material finishes and 6
 * specialized module surfaces (solar cells, cryo tank ribs, louvered radiators,
 * geodesic biodome glass, terraced habitat greenery, structural trusses).
 *
 * Zero external image assets, zero WebGL-only shaders (100% WebGPU/WGSL safe).
 * Safely returns `null` when `document` is unavailable (headless Vitest).
 */

import * as THREE from 'three';
import type { CraftMaterialFinish } from '../../sim/types';

export interface PbrTextureSet {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
}

export interface SharedSurfaceTextures {
  solar: PbrTextureSet;
  cryo: PbrTextureSet;
  radiator: PbrTextureSet;
  biodome: PbrTextureSet;
  greenery: PbrTextureSet;
  truss: PbrTextureSet;
}

function hash2(x: number, y: number, seed = 13): number {
  const n = Math.sin(x * 127.1 + y * 311.7 + seed * 74.7) * 43758.5453;
  return n - Math.floor(n);
}

function makeCanvas(size = 256): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  return [c, ctx];
}

function finalizeTex(canvas: HTMLCanvasElement, isColor: boolean, rx = 1, ry = 1): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(canvas);
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(rx, ry);
  t.anisotropy = 4;
  if (isColor) {
    t.colorSpace = THREE.SRGBColorSpace;
  }
  t.needsUpdate = true;
  return t;
}

function fillBase(ctx: CanvasRenderingContext2D, size: number, style: string) {
  ctx.fillStyle = style;
  ctx.fillRect(0, 0, size, size);
}

function buildBrushedTitanium(): PbrTextureSet {
  const S = 256;
  const [ac, ax] = makeCanvas(S);
  const [bc, bx] = makeCanvas(S);
  const [rc, rx] = makeCanvas(S);

  // Sleek satin aerospace alloy base
  fillBase(ax, S, '#d7dee6');
  fillBase(bx, S, '#8c8c8c');
  fillBase(rx, S, '#6e6e6e');

  // Subtle longitudinal brushed satin grain
  for (let y = 0; y < S; y += 1) {
    const v = 216 + Math.round((hash2(y, 1, 7) - 0.5) * 18);
    ax.fillStyle = `rgba(${v},${v + 2},${v + 4},0.14)`;
    ax.fillRect(0, y, S, 1);
    const rv = 94 + Math.round((hash2(y, 2, 11) - 0.5) * 26);
    rx.fillStyle = `rgba(${rv},${rv},${rv},0.18)`;
    rx.fillRect(0, y, S, 1);
  }

  // Clean non-staggered 2×2 asymmetric aerospace hull plates (no brick wall!)
  const xs = [0, 148, S];
  const ys = [0, 118, S];
  for (let r = 0; r < 2; r++) {
    for (let c = 0; c < 2; c++) {
      const px = xs[c];
      const py = ys[r];
      const pw = xs[c + 1] - px;
      const ph = ys[r + 1] - py;

      const shade = 214 + Math.round((hash2(c, r, 3) - 0.5) * 16);
      ax.fillStyle = `rgba(${shade},${shade + 3},${shade + 7},0.55)`;
      ax.fillRect(px + 1, py + 1, pw - 2, ph - 2);

      const rough = 82 + Math.round(hash2(c, r, 9) * 32);
      rx.fillStyle = `rgba(${rough},${rough},${rough},0.5)`;
      rx.fillRect(px + 2, py + 2, pw - 4, ph - 4);

      // Soft low-contrast precision hairline seams
      ax.strokeStyle = 'rgba(42,54,70,0.22)';
      ax.lineWidth = 1.1;
      ax.strokeRect(px + 0.5, py + 0.5, pw - 1, ph - 1);

      bx.strokeStyle = '#5c5c5c';
      bx.lineWidth = 1.2;
      bx.strokeRect(px + 0.5, py + 0.5, pw - 1, ph - 1);

      // Delicate micro-fasteners in corners
      const inset = 9;
      for (const [ox, oy] of [
        [inset, inset],
        [pw - inset, inset],
        [inset, ph - inset],
        [pw - inset, ph - inset],
      ]) {
        ax.fillStyle = 'rgba(72,88,108,0.26)';
        ax.beginPath();
        ax.arc(px + ox, py + oy, 1.0, 0, Math.PI * 2);
        ax.fill();
        bx.fillStyle = '#b8b8b8';
        bx.beginPath();
        bx.arc(px + ox, py + oy, 1.0, 0, Math.PI * 2);
        bx.fill();
      }
    }
  }

  // Delicate recessed inspection hatch + longitudinal trim stripe
  ax.strokeStyle = 'rgba(42,54,70,0.20)';
  ax.lineWidth = 1;
  ax.strokeRect(34, 34, 54, 38);
  bx.strokeStyle = '#686868';
  bx.lineWidth = 1;
  bx.strokeRect(34, 34, 54, 38);

  ax.fillStyle = 'rgba(56,70,88,0.09)';
  ax.fillRect(0, 114, S, 3);
  ax.fillRect(145, 0, 2, S);

  return {
    map: finalizeTex(ac, true, 1, 1),
    bumpMap: finalizeTex(bc, false, 1, 1),
    roughnessMap: finalizeTex(rc, false, 1, 1),
  };
}

function buildThermalCeramic(): PbrTextureSet {
  const S = 256;
  const [ac, ax] = makeCanvas(S);
  const [bc, bx] = makeCanvas(S);
  const [rc, rx] = makeCanvas(S);

  fillBase(ax, S, '#565c64');
  fillBase(bx, S, '#1c1c1c');
  fillBase(rx, S, '#d8d8d8');

  const rows = 8;
  const cols = 6;
  const rh = S / rows;
  const cw = S / cols;
  for (let r = 0; r < rows; r++) {
    const xShift = (r % 2) * (cw * 0.5);
    for (let c = -1; c <= cols; c++) {
      const px = c * cw + xShift;
      const py = r * rh;
      const v = 138 + Math.round((hash2(c, r, 17) - 0.5) * 44);
      ax.fillStyle = `rgb(${v},${v - 2},${v - 5})`;
      ax.fillRect(px + 2, py + 2, cw - 4, rh - 4);
      // Slight thermal scorch edge
      ax.strokeStyle = 'rgba(22,24,28,0.88)';
      ax.lineWidth = 2.6;
      ax.strokeRect(px + 1, py + 1, cw - 2, rh - 2);

      const bv = 165 + Math.round((hash2(c, r, 21) - 0.5) * 35);
      bx.fillStyle = `rgb(${bv},${bv},${bv})`;
      bx.fillRect(px + 2, py + 2, cw - 4, rh - 4);

      const rv = 195 + Math.round(hash2(c, r, 23) * 48);
      rx.fillStyle = `rgb(${rv},${rv},${rv})`;
      rx.fillRect(px + 2, py + 2, cw - 4, rh - 4);
    }
  }

  return {
    map: finalizeTex(ac, true, 1.5, 1.5),
    bumpMap: finalizeTex(bc, false, 1.5, 1.5),
    roughnessMap: finalizeTex(rc, false, 1.5, 1.5),
  };
}

function buildCarbonStealth(): PbrTextureSet {
  const S = 256;
  const [ac, ax] = makeCanvas(S);
  const [bc, bx] = makeCanvas(S);
  const [rc, rx] = makeCanvas(S);

  fillBase(ax, S, '#8d96a3');
  fillBase(bx, S, '#808080');
  fillBase(rx, S, '#9a9a9a');

  // Diagonal 2×2 carbon twill weave
  const step = 8;
  for (let y = 0; y < S; y += step) {
    for (let x = 0; x < S; x += step) {
      const diag = ((x / step) + (y / step)) % 2 === 0;
      ax.fillStyle = diag ? '#7b8492' : '#aeb6c2';
      ax.fillRect(x, y, step, step);
      bx.fillStyle = diag ? '#5a5a5a' : '#c0c0c0';
      bx.fillRect(x, y, step, step);
      rx.fillStyle = diag ? '#787878' : '#b8b8b8';
      rx.fillRect(x, y, step, step);
    }
  }

  // Faceted stealth chevron seams
  ax.strokeStyle = 'rgba(20,26,34,0.65)';
  ax.lineWidth = 2.4;
  bx.strokeStyle = '#141414';
  bx.lineWidth = 2.8;
  for (let i = 0; i < 4; i++) {
    const pos = i * 64;
    ax.beginPath();
    ax.moveTo(pos, 0);
    ax.lineTo(pos + 64, 128);
    ax.lineTo(pos, 256);
    ax.stroke();
    bx.beginPath();
    bx.moveTo(pos, 0);
    bx.lineTo(pos + 64, 128);
    bx.lineTo(pos, 256);
    bx.stroke();
  }

  return {
    map: finalizeTex(ac, true, 1.5, 1.5),
    bumpMap: finalizeTex(bc, false, 1.5, 1.5),
    roughnessMap: finalizeTex(rc, false, 1.5, 1.5),
  };
}

function buildGoldMli(): PbrTextureSet {
  const S = 256;
  const [ac, ax] = makeCanvas(S);
  const [bc, bx] = makeCanvas(S);
  const [rc, rx] = makeCanvas(S);

  fillBase(ax, S, '#d7a132');
  fillBase(bx, S, '#7f7f7f');
  fillBase(rx, S, '#6e6e6e');

  // Crinkled Kapton MLI foil facets
  const cells = 12;
  const sz = S / cells;
  for (let y = 0; y < cells; y++) {
    for (let x = 0; x < cells; x++) {
      const px = x * sz;
      const py = y * sz;
      const h1 = hash2(x, y, 31);
      const h2 = hash2(x + 3, y + 7, 43);
      const lum = 185 + Math.round((h1 - 0.5) * 65);
      ax.fillStyle = `rgb(${Math.min(255, lum + 35)},${Math.round(lum * 0.78)},${Math.round(lum * 0.22)})`;
      ax.beginPath();
      ax.moveTo(px, py);
      ax.lineTo(px + sz, py);
      ax.lineTo(px + sz * (0.3 + 0.4 * h2), py + sz * 0.55);
      ax.closePath();
      ax.fill();

      const lum2 = 165 + Math.round((h2 - 0.5) * 70);
      ax.fillStyle = `rgb(${Math.min(255, lum2 + 30)},${Math.round(lum2 * 0.74)},${Math.round(lum2 * 0.18)})`;
      ax.beginPath();
      ax.moveTo(px + sz, py);
      ax.lineTo(px + sz, py + sz);
      ax.lineTo(px, py + sz);
      ax.lineTo(px + sz * (0.3 + 0.4 * h2), py + sz * 0.55);
      ax.closePath();
      ax.fill();

      const bVal = 50 + Math.round(h1 * 185);
      bx.fillStyle = `rgb(${bVal},${bVal},${bVal})`;
      bx.beginPath();
      bx.moveTo(px, py);
      bx.lineTo(px + sz, py);
      bx.lineTo(px + sz * 0.5, py + sz * 0.55);
      bx.closePath();
      bx.fill();
      bx.fillStyle = `rgb(${255 - bVal},${255 - bVal},${255 - bVal})`;
      bx.fillRect(px, py + sz * 0.55, sz, sz * 0.45);

      const rVal = 48 + Math.round(h2 * 70);
      rx.fillStyle = `rgb(${rVal},${rVal},${rVal})`;
      rx.fillRect(px, py, sz, sz);
    }
  }

  return {
    map: finalizeTex(ac, true, 1.5, 1.5),
    bumpMap: finalizeTex(bc, false, 1.5, 1.5),
    roughnessMap: finalizeTex(rc, false, 1.5, 1.5),
  };
}

function buildOrbitalWhite(): PbrTextureSet {
  const S = 256;
  const [ac, ax] = makeCanvas(S);
  const [bc, bx] = makeCanvas(S);
  const [rc, rx] = makeCanvas(S);

  fillBase(ax, S, '#eef2f7');
  fillBase(bx, S, '#a8a8a8');
  fillBase(rx, S, '#9a9a9a');

  const xs = [0, 136, S];
  const ys = [0, 124, S];
  for (let r = 0; r < 2; r++) {
    for (let c = 0; c < 2; c++) {
      const px = xs[c];
      const py = ys[r];
      const pw = xs[c + 1] - px;
      const ph = ys[r + 1] - py;
      const shade = 236 + Math.round((hash2(c, r, 55) - 0.5) * 10);
      ax.fillStyle = `rgb(${shade},${shade + 2},${shade + 4})`;
      ax.fillRect(px + 1, py + 1, pw - 2, ph - 2);
      ax.strokeStyle = 'rgba(45,60,80,0.24)';
      ax.lineWidth = 1.1;
      ax.strokeRect(px + 0.5, py + 0.5, pw - 1, ph - 1);

      bx.strokeStyle = '#6c6c6c';
      bx.lineWidth = 1.2;
      bx.strokeRect(px + 0.5, py + 0.5, pw - 1, ph - 1);

      const rv = 122 + Math.round(hash2(c, r, 61) * 28);
      rx.fillStyle = `rgb(${rv},${rv},${rv})`;
      rx.fillRect(px + 2, py + 2, pw - 4, ph - 4);
    }
  }

  ax.strokeStyle = 'rgba(45,60,80,0.16)';
  ax.lineWidth = 1;
  ax.strokeRect(28, 28, 48, 32);

  return {
    map: finalizeTex(ac, true, 1, 1),
    bumpMap: finalizeTex(bc, false, 1, 1),
    roughnessMap: finalizeTex(rc, false, 1, 1),
  };
}

function buildSolarTex(): PbrTextureSet {
  const S = 256;
  const [ac, ax] = makeCanvas(S);
  const [bc, bx] = makeCanvas(S);
  const [rc, rx] = makeCanvas(S);

  fillBase(ax, S, '#102f7a');
  fillBase(bx, S, '#a0a0a0');
  fillBase(rx, S, '#303030');

  const rows = 8;
  const cols = 4;
  const rh = S / rows;
  const cw = S / cols;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const px = c * cw;
      const py = r * rh;
      const b = 128 + Math.round((hash2(c, r, 5) - 0.5) * 32);
      ax.fillStyle = `rgb(20,56,${b})`;
      ax.fillRect(px + 2, py + 2, cw - 4, rh - 4);
      // Silver busbar lines
      ax.fillStyle = 'rgba(203,213,225,0.42)';
      ax.fillRect(px + 2, py + rh * 0.5 - 0.5, cw - 4, 1);
      ax.strokeStyle = '#cbd5e1';
      ax.lineWidth = 1.6;
      ax.strokeRect(px + 1, py + 1, cw - 2, rh - 2);
      bx.strokeStyle = '#333333';
      bx.lineWidth = 2;
      bx.strokeRect(px + 1, py + 1, cw - 2, rh - 2);
      rx.fillStyle = '#242424';
      rx.fillRect(px + 2, py + 2, cw - 4, rh - 4);
    }
  }

  return {
    map: finalizeTex(ac, true, 1, 1),
    bumpMap: finalizeTex(bc, false, 1, 1),
    roughnessMap: finalizeTex(rc, false, 1, 1),
  };
}

function buildCryoTex(): PbrTextureSet {
  const S = 256;
  const [ac, ax] = makeCanvas(S);
  const [bc, bx] = makeCanvas(S);
  const [rc, rx] = makeCanvas(S);
  fillBase(ax, S, '#e4f2fc');
  fillBase(bx, S, '#909090');
  fillBase(rx, S, '#727272');

  for (let y = 0; y < S; y += 32) {
    ax.fillStyle = 'rgba(100,130,160,0.45)';
    ax.fillRect(0, y, S, 3);
    bx.fillStyle = '#2a2a2a';
    bx.fillRect(0, y, S, 4);
    bx.fillStyle = '#e0e0e0';
    bx.fillRect(0, y + 4, S, 2);
  }
  for (let y = 0; y < S; y += 8) {
    ax.fillStyle = 'rgba(255,255,255,0.18)';
    ax.fillRect(0, y, S, 2);
  }
  return {
    map: finalizeTex(ac, true, 1, 1),
    bumpMap: finalizeTex(bc, false, 1, 1),
    roughnessMap: finalizeTex(rc, false, 1, 1),
  };
}

function buildRadiatorTex(): PbrTextureSet {
  const S = 256;
  const [ac, ax] = makeCanvas(S);
  const [bc, bx] = makeCanvas(S);
  const [rc, rx] = makeCanvas(S);
  fillBase(ax, S, '#e66318');
  fillBase(bx, S, '#666666');
  fillBase(rx, S, '#888888');

  for (let x = 0; x < S; x += 12) {
    ax.fillStyle = '#9a3412';
    ax.fillRect(x, 0, 3, S);
    ax.fillStyle = '#fdba74';
    ax.fillRect(x + 3, 0, 2, S);
    bx.fillStyle = '#202020';
    bx.fillRect(x, 0, 3, S);
    bx.fillStyle = '#e0e0e0';
    bx.fillRect(x + 4, 0, 5, S);
  }
  for (let y = 0; y < S; y += 64) {
    ax.fillStyle = '#334155';
    ax.fillRect(0, y, S, 6);
  }
  return {
    map: finalizeTex(ac, true, 1, 1),
    bumpMap: finalizeTex(bc, false, 1, 1),
    roughnessMap: finalizeTex(rc, false, 1, 1),
  };
}

function buildBiodomeTex(): PbrTextureSet {
  const S = 256;
  const [ac, ax] = makeCanvas(S);
  const [bc, bx] = makeCanvas(S);
  const [rc, rx] = makeCanvas(S);
  fillBase(ax, S, '#56c4f8');
  fillBase(bx, S, '#606060');
  fillBase(rx, S, '#303030');

  ax.strokeStyle = 'rgba(226,242,254,0.8)';
  ax.lineWidth = 2;
  bx.strokeStyle = '#f0f0f0';
  bx.lineWidth = 3;
  rx.strokeStyle = '#a0a0a0';
  rx.lineWidth = 3;

  const step = 32;
  for (let y = 0; y <= S; y += step) {
    for (let x = 0; x <= S; x += step) {
      const cx = x + ((y / step) % 2) * (step / 2);
      ax.beginPath();
      ax.moveTo(cx, y - step * 0.5);
      ax.lineTo(cx + step * 0.5, y);
      ax.lineTo(cx, y + step * 0.5);
      ax.lineTo(cx - step * 0.5, y);
      ax.closePath();
      ax.stroke();
      bx.beginPath();
      bx.moveTo(cx, y - step * 0.5);
      bx.lineTo(cx + step * 0.5, y);
      bx.lineTo(cx, y + step * 0.5);
      bx.lineTo(cx - step * 0.5, y);
      bx.closePath();
      bx.stroke();
      rx.beginPath();
      rx.moveTo(cx, y - step * 0.5);
      rx.lineTo(cx + step * 0.5, y);
      rx.lineTo(cx, y + step * 0.5);
      rx.lineTo(cx - step * 0.5, y);
      rx.closePath();
      rx.stroke();
    }
  }
  return {
    map: finalizeTex(ac, true, 1.5, 1.5),
    bumpMap: finalizeTex(bc, false, 1.5, 1.5),
    roughnessMap: finalizeTex(rc, false, 1.5, 1.5),
  };
}

function buildGreeneryTex(): PbrTextureSet {
  const S = 256;
  const [ac, ax] = makeCanvas(S);
  const [bc, bx] = makeCanvas(S);
  const [rc, rx] = makeCanvas(S);
  fillBase(ax, S, '#22c55e');
  fillBase(bx, S, '#888888');
  fillBase(rx, S, '#b4b4b4');

  for (let y = 0; y < S; y += 16) {
    const shade = 140 + Math.round(hash2(y, 1, 77) * 55);
    ax.fillStyle = `rgb(24,${shade},86)`;
    ax.fillRect(0, y, S, 13);
    ax.fillStyle = 'rgba(203,213,225,0.45)';
    ax.fillRect(0, y + 13, S, 3);
    bx.fillStyle = '#cfcfcf';
    bx.fillRect(0, y, S, 12);
    bx.fillStyle = '#404040';
    bx.fillRect(0, y + 12, S, 4);
  }
  return {
    map: finalizeTex(ac, true, 1, 1),
    bumpMap: finalizeTex(bc, false, 1, 1),
    roughnessMap: finalizeTex(rc, false, 1, 1),
  };
}

function buildTrussTex(): PbrTextureSet {
  const S = 256;
  const [ac, ax] = makeCanvas(S);
  const [bc, bx] = makeCanvas(S);
  const [rc, rx] = makeCanvas(S);
  fillBase(ax, S, '#7c8ba1');
  fillBase(bx, S, '#909090');
  fillBase(rx, S, '#a2a2a2');

  ax.strokeStyle = 'rgba(30,41,59,0.75)';
  ax.lineWidth = 4;
  bx.strokeStyle = '#1f1f1f';
  bx.lineWidth = 5;
  for (let i = 0; i < S; i += 32) {
    ax.beginPath();
    ax.moveTo(i, 0);
    ax.lineTo(i + 32, 32);
    ax.stroke();
    ax.strokeRect(i + 2, 2, 28, S - 4);
    bx.strokeRect(i + 2, 2, 28, S - 4);
  }
  return {
    map: finalizeTex(ac, true, 1, 1),
    bumpMap: finalizeTex(bc, false, 1, 1),
    roughnessMap: finalizeTex(rc, false, 1, 1),
  };
}

const hullCache = new Map<CraftMaterialFinish, PbrTextureSet>();
let sharedSurfacesCache: SharedSurfaceTextures | null = null;

export function getHullPbrTextures(
  finish: CraftMaterialFinish = 'brushed_titanium'
): PbrTextureSet | null {
  if (typeof document === 'undefined') return null;
  const existing = hullCache.get(finish);
  if (existing) return existing;
  let created: PbrTextureSet;
  switch (finish) {
    case 'thermal_ceramic':
      created = buildThermalCeramic();
      break;
    case 'carbon_stealth':
      created = buildCarbonStealth();
      break;
    case 'gold_mli':
      created = buildGoldMli();
      break;
    case 'orbital_white':
      created = buildOrbitalWhite();
      break;
    case 'brushed_titanium':
    default:
      created = buildBrushedTitanium();
      break;
  }
  hullCache.set(finish, created);
  return created;
}

export function getSharedSurfaceTextures(): SharedSurfaceTextures | null {
  if (typeof document === 'undefined') return null;
  if (sharedSurfacesCache) return sharedSurfacesCache;
  sharedSurfacesCache = {
    solar: buildSolarTex(),
    cryo: buildCryoTex(),
    radiator: buildRadiatorTex(),
    biodome: buildBiodomeTex(),
    greenery: buildGreeneryTex(),
    truss: buildTrussTex(),
  };
  return sharedSurfacesCache;
}
