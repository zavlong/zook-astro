/**
 * Zook Astro — Floating-Point Sobel Tangent-Space Planet Normal Map Generator
 *
 * Computes crisp OpenGL tangent-space normal maps (+X East, +Y North, +Z Out)
 * directly from unquantized Float32Array planetary relief grids (`hypsometry`,
 * `craterGrid`, `fractureGrid`, `volcanoGrid`, or soft cloud bands for giants)
 * with latitude polar-stretch compensation and seamless longitudinal wrap.
 */

import * as THREE from 'three';
import type { PlanetarySurfaceModel } from '../../components/stargen/surface/data/surfaceModelData';

const SRC_W = 360;
const SRC_H = 180;

/** Shared 1×1 neutral flat normal texture (RGB = [128, 128, 255]). */
export const DUMMY_NORMAL_TEXTURE = (() => {
  const data = new Uint8Array([128, 128, 255, 255]);
  const tex = new THREE.DataTexture(data, 1, 1, THREE.RGBAFormat);
  tex.colorSpace = THREE.NoColorSpace;
  tex.flipY = true;
  tex.needsUpdate = true;
  return tex;
})();

function clampByte(v: number): number {
  return Math.max(0, Math.min(255, Math.round(v)));
}

function sampleBilinear(grid: Float32Array, gx: number, gy: number): number {
  const xFloor = Math.floor(gx);
  let x0 = xFloor % SRC_W;
  if (x0 < 0) x0 += SRC_W;
  const x1 = (x0 + 1) % SRC_W;
  const y0 = Math.max(0, Math.min(SRC_H - 1, Math.floor(gy)));
  const y1 = Math.max(0, Math.min(SRC_H - 1, y0 + 1));
  const fx = gx - xFloor;
  const fy = Math.max(0, Math.min(1, gy - y0));

  const r0 = y0 * SRC_W;
  const r1 = y1 * SRC_W;
  const v00 = grid[r0 + x0];
  const v10 = grid[r0 + x1];
  const v01 = grid[r1 + x0];
  const v11 = grid[r1 + x1];
  return (v00 * (1 - fx) + v10 * fx) * (1 - fy) + (v01 * (1 - fx) + v11 * fx) * fy;
}

/**
 * Generates an OpenGL tangent-space RGBA8 normal map `THREE.DataTexture`
 * (`flipY = true` matches Three.js SphereGeometry and PlaneGeometry UVs).
 */
export function buildPlanetNormalMapTexture(
  model: PlanetarySurfaceModel,
  width: number,
  height: number,
  strength = 3.2
): THREE.DataTexture {
  const isNoSurface = model.isNoSurface;
  const isMolten = model.isMoltenWorld;
  const hasLiquid = model.hasLiquid;
  const seaLvl = model.seaLevelNormalized;

  const hBuf = new Float32Array(width * height);
  if (width === SRC_W && height === SRC_H) {
    // Fast native-resolution direct indexing path (avoids bilinear interpolation overhead)
    const count = SRC_W * SRC_H;
    for (let i = 0; i < count; i++) {
      if (isNoSurface) {
        hBuf[i] = model.cloudGrid[i] * 0.65 + model.hypsometry[i] * 0.35;
      } else {
        const h = model.hypsometry[i];
        if (!isMolten && hasLiquid && h < seaLvl) {
          hBuf[i] = seaLvl;
        } else {
          hBuf[i] =
            h +
            model.craterGrid[i] * 0.34 -
            model.fractureGrid[i] * 0.44 +
            Math.max(0, model.volcanoGrid[i] - 0.1) * 0.32;
        }
      }
    }
  } else {
    for (let y = 0; y < height; y++) {
      const mapY = (y / height) * SRC_H;
      const rowOff = y * width;
      for (let x = 0; x < width; x++) {
        const mapX = (x / width) * SRC_W;
        if (isNoSurface) {
          const cl = sampleBilinear(model.cloudGrid, mapX, mapY);
          const h = sampleBilinear(model.hypsometry, mapX, mapY);
          hBuf[rowOff + x] = cl * 0.65 + h * 0.35;
        } else {
          const h = sampleBilinear(model.hypsometry, mapX, mapY);
          if (!isMolten && hasLiquid && h < seaLvl) {
            hBuf[rowOff + x] = seaLvl;
          } else {
            const cr = sampleBilinear(model.craterGrid, mapX, mapY);
            const fr = sampleBilinear(model.fractureGrid, mapX, mapY);
            const vc = sampleBilinear(model.volcanoGrid, mapX, mapY);
            hBuf[rowOff + x] = h + cr * 0.34 - fr * 0.44 + Math.max(0, vc - 0.1) * 0.32;
          }
        }
      }
    }
  }

  const effStrength = isNoSurface ? strength * 0.22 : strength;
  const rgba = new Uint8Array(width * height * 4);

  for (let y = 0; y < height; y++) {
    const ym = Math.max(0, y - 1);
    const yp = Math.min(height - 1, y + 1);
    const latRad = (0.5 - y / height) * Math.PI;
    const cosLat = Math.max(0.24, Math.cos(latRad));
    const scaleX = effStrength / cosLat;
    const scaleY = effStrength;
    const rowOff = y * width;

    for (let x = 0; x < width; x++) {
      const xm = (x - 1 + width) % width;
      const xp = (x + 1) % width;

      const tl = hBuf[ym * width + xm];
      const tc = hBuf[ym * width + x];
      const tr = hBuf[ym * width + xp];
      const ml = hBuf[rowOff + xm];
      const mr = hBuf[rowOff + xp];
      const bl = hBuf[yp * width + xm];
      const bc = hBuf[yp * width + x];
      const br = hBuf[yp * width + xp];

      // 3×3 Sobel gradients (row 0 = North/+Y, so dH/dNorth = top - bottom)
      const gx = (tr + 2 * mr + br - (tl + 2 * ml + bl)) * 0.25;
      const gy = (tl + 2 * tc + tr - (bl + 2 * bc + br)) * 0.25;

      const nx = -gx * scaleX;
      const ny = -gy * scaleY;
      const nz = 1.0;
      const invLen = 1.0 / (Math.hypot(nx, ny, nz) || 1);

      const o = (rowOff + x) * 4;
      rgba[o] = clampByte((nx * invLen * 0.5 + 0.5) * 255);
      rgba[o + 1] = clampByte((ny * invLen * 0.5 + 0.5) * 255);
      rgba[o + 2] = clampByte((nz * invLen * 0.5 + 0.5) * 255);
      rgba[o + 3] = 255;
    }
  }

  const tex = new THREE.DataTexture(rgba, width, height, THREE.RGBAFormat);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.colorSpace = THREE.NoColorSpace;
  tex.flipY = true;
  tex.needsUpdate = true;
  return tex;
}
