/**
 * Zook Astro — Pure Stellar Photosphere & Plasma Patch Generator
 *
 * Pure generation module (zero React, zero Three.js dependencies).
 */

import { RealisticStarNode } from '../../../../types/astrophysics';
import { getStarSpectralPalette } from '../../../../core/data/starPaletteData';
import { fbm2D, ridgedFbm2D } from '../terrainNoise';
import {
  GeneratedStarPatchData,
  GeneratedStarPhotosphereData,
  StellarSurfaceRegime,
} from '../data/starSurfaceData';

function computeIndexedVertexNormals(
  positions: Float32Array,
  indices: ArrayLike<number>
): Float32Array {
  const normals = new Float32Array(positions.length);
  const idxLen = indices.length;

  for (let i = 0; i < idxLen; i += 3) {
    const a = indices[i] * 3;
    const b = indices[i + 1] * 3;
    const c = indices[i + 2] * 3;

    const abx = positions[b] - positions[a];
    const aby = positions[b + 1] - positions[a + 1];
    const abz = positions[b + 2] - positions[a + 2];

    const acx = positions[c] - positions[a];
    const acy = positions[c + 1] - positions[a + 1];
    const acz = positions[c + 2] - positions[a + 2];

    const nx = aby * acz - abz * acy;
    const ny = abz * acx - abx * acz;
    const nz = abx * acy - aby * acx;

    normals[a] += nx; normals[a + 1] += ny; normals[a + 2] += nz;
    normals[b] += nx; normals[b + 1] += ny; normals[b + 2] += nz;
    normals[c] += nx; normals[c + 1] += ny; normals[c + 2] += nz;
  }

  for (let i = 0; i < normals.length; i += 3) {
    const nx = normals[i], ny = normals[i + 1], nz = normals[i + 2];
    const len = Math.sqrt(nx * nx + ny * ny + nz * nz);
    if (len > 1e-8) {
      const inv = 1 / len;
      normals[i] = nx * inv; normals[i + 1] = ny * inv; normals[i + 2] = nz * inv;
    } else {
      normals[i] = 0; normals[i + 1] = 1; normals[i + 2] = 0;
    }
  }

  return normals;
}

type Rgb01 = [number, number, number];

function hexToRgb01(hex: string): Rgb01 {
  const clean = hex.replace('#', '');
  const full =
    clean.length === 3
      ? `${clean[0]}${clean[0]}${clean[1]}${clean[1]}${clean[2]}${clean[2]}`
      : clean;
  const num = parseInt(full, 16);
  if (Number.isNaN(num)) return [1, 1, 1];
  return [((num >> 16) & 255) / 255, ((num >> 8) & 255) / 255, (num & 255) / 255];
}

function lerpRgb01(a: Rgb01, b: Rgb01, t: number): Rgb01 {
  const k = Math.max(0, Math.min(1, t));
  return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
}

export function classifyStellarRegime(
  star: RealisticStarNode,
  isBlackHole: boolean
): StellarSurfaceRegime {
  if (isBlackHole) return 'black_hole';
  const cat = (star.category || '').toLowerCase();
  const sp = (star.spectralType || '').toLowerCase();
  if (
    cat.includes('neutron') ||
    cat.includes('pulsar') ||
    cat.includes('magnetar') ||
    sp.includes('psr') ||
    sp === 'ns'
  ) {
    return 'neutron_star';
  }
  if (
    cat.includes('white dwarf') ||
    sp.startsWith('da') ||
    sp.startsWith('db') ||
    sp.startsWith('dc') ||
    sp.startsWith('dq') ||
    sp.startsWith('dz') ||
    sp.includes('wd')
  ) {
    return 'white_dwarf';
  }
  if (cat.includes('brown dwarf') || /^[lty]\d/i.test(sp)) {
    return 'brown_dwarf';
  }
  if ((star.Teff || 5778) > 7400) {
    return 'radiative_star';
  }
  return 'convective_star';
}

export function computeStarSurfaceSeed(star: RealisticStarNode): number {
  let h = Math.round((star.Teff || 5778) * 13 + (star.mass || 1) * 997);
  const lbl = star.label || 'A';
  for (let i = 0; i < lbl.length; i++) {
    h = (h * 31 + lbl.charCodeAt(i)) >>> 0;
  }
  return h >>> 0;
}

export function generateStarPhotosphereData(
  star: RealisticStarNode,
  seed: number,
  regime: StellarSurfaceRegime
): GeneratedStarPhotosphereData {
  const palette = getStarSpectralPalette(star);
  const baseCol = hexToRgb01(palette.baseHex || star.colorHex || '#fff2a1');
  const limbCol = hexToRgb01(palette.limbHex || '#ff9933');
  const spotCol = hexToRgb01(palette.umbraHex || '#4a1808');
  const white: Rgb01 = [1, 1, 1];
  const slate: Rgb01 = hexToRgb01('#1e293b');
  const pulsarIce: Rgb01 = hexToRgb01('#e0f2fe');
  const hotCol = lerpRgb01(baseCol, white, 0.45);

  const w = 360;
  const h = 180;
  const colorRgba = new Uint8Array(w * h * 4);
  const bumpRgba = new Uint8Array(w * h * 4);

  for (let y = 0; y < h; y++) {
    const lat = 90 - y;
    const absLat = Math.abs(lat);
    for (let x = 0; x < w; x++) {
      const lon = x - 180;
      const idx = (y * w + x) * 4;

      let c: Rgb01;
      let elev = 0.5;

      if (regime === 'white_dwarf') {
        const ripple = fbm2D(lon * 0.14, lat * 0.14, seed + 17, 3);
        const polarGlow = Math.pow(absLat / 90, 3.0) * 0.35;
        c = lerpRgb01(lerpRgb01(limbCol, baseCol, 0.72 + ripple * 0.25), hotCol, polarGlow);
        elev = 0.48 + ripple * 0.06;
      } else if (regime === 'neutron_star') {
        const crack = ridgedFbm2D(lon * 0.16, lat * 0.16, seed + 41, 3);
        const polarCap = absLat > 72 ? (absLat - 72) / 18 : 0;
        const fissure = crack > 0.74 ? (crack - 0.74) / 0.26 : 0;
        c = lerpRgb01(lerpRgb01(slate, baseCol, 0.35 + fissure * 0.65), pulsarIce, polarCap * 0.85);
        elev = 0.5 - fissure * 0.35;
      } else if (regime === 'brown_dwarf') {
        const eddy = fbm2D(lon * 0.12, lat * 0.28, seed + 33, 4) - 0.5;
        const band = Math.sin(lat * 0.25 + eddy * 3.5) * 0.5 + 0.5;
        c = lerpRgb01(lerpRgb01(spotCol, limbCol, band * 0.85), baseCol, Math.max(0, band - 0.6) * 1.2);
        elev = 0.4 + band * 0.2;
      } else {
        const granScale = regime === 'radiative_star' ? 0.12 : 0.22;
        const gran = fbm2D(lon * granScale, lat * granScale, seed + 17, 4);
        const superGran = fbm2D(lon * 0.06, lat * 0.06, seed + 73, 3);
        const beltMask = regime === 'radiative_star' ? 0 : Math.exp(-Math.pow((absLat - 20) / 11, 2));
        const spotNoise = ridgedFbm2D(lon * 0.09, lat * 0.11, seed + 193, 3);
        const isSunspot = beltMask * spotNoise > 0.62;

        elev = regime === 'radiative_star' ? 0.45 + gran * 0.15 : gran * 0.6 + superGran * 0.4;
        if (isSunspot) {
          const umbra = Math.min(1, (beltMask * spotNoise - 0.62) / 0.18);
          c = lerpRgb01(limbCol, spotCol, umbra);
          elev = Math.max(0.05, 0.35 - umbra * 0.3);
        } else {
          c = lerpRgb01(lerpRgb01(limbCol, baseCol, Math.min(1, gran * 1.1)), hotCol, Math.max(0, gran - 0.62) * 1.4);
        }
      }

      colorRgba[idx] = Math.round(c[0] * 255);
      colorRgba[idx + 1] = Math.round(c[1] * 255);
      colorRgba[idx + 2] = Math.round(c[2] * 255);
      colorRgba[idx + 3] = 255;

      const bVal = Math.round(Math.max(0, Math.min(1, elev)) * 255);
      bumpRgba[idx] = bVal;
      bumpRgba[idx + 1] = bVal;
      bumpRgba[idx + 2] = bVal;
      bumpRgba[idx + 3] = 255;
    }
  }

  return {
    width: w,
    height: h,
    colorRgba,
    bumpRgba,
    coronaHex: palette.limbHex || star.colorHex || '#ff9933',
  };
}

export function generateStarPlasmaPatchData(
  star: RealisticStarNode,
  seed: number,
  regime: StellarSurfaceRegime
): GeneratedStarPatchData {
  const palette = getStarSpectralPalette(star);
  const baseCol = hexToRgb01(palette.baseHex || star.colorHex || '#fff2a1');
  const limbCol = hexToRgb01(palette.limbHex || '#ff8822');
  const spotCol = hexToRgb01(palette.umbraHex || '#3a1004');
  const slate: Rgb01 = hexToRgb01('#1e293b');
  const hotCol = lerpRgb01(baseCol, [1, 1, 1], 0.55);

  const N = 100;
  const half = 50;
  const positions = new Float32Array(N * N * 3);
  const colors = new Float32Array(N * N * 3);
  const indices = new Uint32Array((N - 1) * (N - 1) * 6);

  for (let iz = 0; iz < N; iz++) {
    for (let ix = 0; ix < N; ix++) {
      const wx = ix - half;
      const wz = iz - half;
      const vIdx = iz * N + ix;

      let wy = 0;
      let c: Rgb01;

      if (regime === 'white_dwarf') {
        const ripple = fbm2D(wx * 0.14, wz * 0.14, seed + 17, 3);
        const crystal =
          (star.Teff || 12000) < 6000 ? ridgedFbm2D(wx * 0.25, wz * 0.25, seed + 91, 2) * 0.6 : 0;
        wy = ripple * 0.45 + crystal;
        c = lerpRgb01(limbCol, baseCol, 0.75 + ripple * 0.25);
      } else if (regime === 'neutron_star') {
        const plate = fbm2D(wx * 0.12, wz * 0.12, seed + 17, 3);
        const crack = ridgedFbm2D(wx * 0.18, wz * 0.18, seed + 41, 3);
        const fissure = crack > 0.72 ? (crack - 0.72) / 0.28 : 0;
        wy = plate * 1.4 - fissure * 3.8;
        c = lerpRgb01(lerpRgb01(slate, baseCol, 0.35 + fissure * 0.65), hotCol, fissure * 0.7);
      } else if (regime === 'brown_dwarf') {
        const eddy = fbm2D(wx * 0.1, wz * 0.1, seed + 33, 3) - 0.5;
        const band = Math.sin(wz * 0.18 + eddy * 3.5) * 0.5 + 0.5;
        wy = band * 3.2 + eddy * 2.0;
        c = lerpRgb01(lerpRgb01(spotCol, limbCol, band * 0.85), baseCol, Math.max(0, band - 0.6) * 1.2);
      } else {
        const gran = fbm2D(wx * 0.18, wz * 0.18, seed + 17, 4);
        const flareRidge = ridgedFbm2D(wx * 0.08, wz * 0.08, seed + 109, 3);
        const sunspotMask =
          regime === 'radiative_star' ? 1.0 : fbm2D(wx * 0.055 + 11, wz * 0.055 + 23, seed + 223, 3);
        const amp = regime === 'radiative_star' ? 0.25 : 1.0;

        wy = (gran * 8.5 + flareRidge * 6.0) * amp;
        if (sunspotMask < 0.34) {
          const u = Math.min(1, (0.34 - sunspotMask) / 0.14);
          wy -= u * 6.5;
          c = lerpRgb01(limbCol, spotCol, u);
        } else {
          c = lerpRgb01(
            lerpRgb01(limbCol, baseCol, Math.min(1, gran * 1.15)),
            hotCol,
            Math.max(0, flareRidge - 0.55) * 1.6
          );
        }
      }

      positions[vIdx * 3] = wx;
      positions[vIdx * 3 + 1] = wy - 4;
      positions[vIdx * 3 + 2] = wz;
      colors[vIdx * 3] = c[0];
      colors[vIdx * 3 + 1] = c[1];
      colors[vIdx * 3 + 2] = c[2];
    }
  }

  let ptr = 0;
  for (let iz = 0; iz < N - 1; iz++) {
    for (let ix = 0; ix < N - 1; ix++) {
      const a = iz * N + ix;
      const b = a + 1;
      const c = (iz + 1) * N + ix;
      const d = c + 1;
      indices[ptr++] = a;
      indices[ptr++] = c;
      indices[ptr++] = b;
      indices[ptr++] = b;
      indices[ptr++] = c;
      indices[ptr++] = d;
    }
  }

  const normals = computeIndexedVertexNormals(positions, indices);
  return { positions, normals, colors, indices };
}
