/**
 * Zook Astro — Deterministic Tileable 64³ 3D Noise Texture for Volumetric Nebulae
 *
 * Channels (RGBA unsigned byte, repeat-wrapped seamlessly across all 3 axes):
 *   - R: 3-octave periodic value FBM (organic volumetric cloud grain)
 *   - G: 3-octave periodic ridged FBM (filament webs & shock striations)
 *   - B: High-frequency billowy/cratered turbulence (porous dust pits & nodules)
 *   - A: Low-frequency macro domain warp (curl/stream advection field)
 */

import * as THREE from 'three';

function hash3Periodic(ix: number, iy: number, iz: number, period: number, seed: number): number {
  const x = ((ix % period) + period) % period;
  const y = ((iy % period) + period) % period;
  const z = ((iz % period) + period) % period;
  let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(z, 2147483647) + Math.imul(seed, 1274126177)) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
  h = (h ^ (h >>> 16)) >>> 0;
  return h / 4294967296;
}

function quintic(t: number): number {
  return t * t * t * (t * (t * 6 - 15) + 10);
}

function periodicValueNoise(fx: number, fy: number, fz: number, period: number, seed: number): number {
  const x0 = Math.floor(fx);
  const y0 = Math.floor(fy);
  const z0 = Math.floor(fz);
  const u = quintic(fx - x0);
  const v = quintic(fy - y0);
  const w = quintic(fz - z0);

  const n000 = hash3Periodic(x0, y0, z0, period, seed);
  const n100 = hash3Periodic(x0 + 1, y0, z0, period, seed);
  const n010 = hash3Periodic(x0, y0 + 1, z0, period, seed);
  const n110 = hash3Periodic(x0 + 1, y0 + 1, z0, period, seed);
  const n001 = hash3Periodic(x0, y0, z0 + 1, period, seed);
  const n101 = hash3Periodic(x0 + 1, y0, z0 + 1, period, seed);
  const n011 = hash3Periodic(x0, y0 + 1, z0 + 1, period, seed);
  const n111 = hash3Periodic(x0 + 1, y0 + 1, z0 + 1, period, seed);

  const nx00 = n000 + (n100 - n000) * u;
  const nx10 = n010 + (n110 - n010) * u;
  const nx01 = n001 + (n101 - n001) * u;
  const nx11 = n011 + (n111 - n011) * u;

  const nxy0 = nx00 + (nx10 - nx00) * v;
  const nxy1 = nx01 + (nx11 - nx01) * v;

  return nxy0 + (nxy1 - nxy0) * w;
}

function periodicFbm(u: number, v: number, w: number, basePeriod: number, seed: number): number {
  const p0 = basePeriod;
  const p1 = basePeriod * 2;
  const p2 = basePeriod * 4;
  const o0 = periodicValueNoise(u * p0, v * p0, w * p0, p0, seed);
  const o1 = periodicValueNoise(u * p1, v * p1, w * p1, p1, seed + 17);
  const o2 = periodicValueNoise(u * p2, v * p2, w * p2, p2, seed + 31);
  return o0 * 0.56 + o1 * 0.29 + o2 * 0.15;
}

function periodicRidged(u: number, v: number, w: number, basePeriod: number, seed: number): number {
  const p0 = basePeriod;
  const p1 = basePeriod * 2;
  const p2 = basePeriod * 4;
  const r0 = 1 - Math.abs(periodicValueNoise(u * p0, v * p0, w * p0, p0, seed) * 2 - 1);
  const r1 = 1 - Math.abs(periodicValueNoise(u * p1, v * p1, w * p1, p1, seed + 53) * 2 - 1);
  const r2 = 1 - Math.abs(periodicValueNoise(u * p2, v * p2, w * p2, p2, seed + 97) * 2 - 1);
  return r0 * r0 * 0.54 + r1 * r1 * 0.31 + r2 * r2 * 0.15;
}

function toByte(v: number): number {
  if (v <= 0) return 0;
  if (v >= 1) return 255;
  return Math.round(v * 255);
}

/** Builds a tileable `size³` RGBA byte buffer for both GPU upload and unit tests. */
export function buildTileableNebulaNoiseData(size = 64, seed = 1337): Uint8Array {
  const data = new Uint8Array(size * size * size * 4);
  const inv = 1 / size;
  let ptr = 0;

  for (let z = 0; z < size; z++) {
    const w = z * inv;
    for (let y = 0; y < size; y++) {
      const v = y * inv;
      for (let x = 0; x < size; x++) {
        const u = x * inv;

        const fbm = periodicFbm(u, v, w, 4, seed);
        const ridged = periodicRidged(u, v, w, 4, seed + 193);
        const billow = periodicFbm(u, v, w, 8, seed + 409);
        const pits = Math.max(0, Math.min(1, 1 - Math.abs(billow * 2 - 1) * 1.15));
        const warp = periodicFbm(u, v, w, 2, seed + 701);

        data[ptr++] = toByte(fbm);
        data[ptr++] = toByte(ridged);
        data[ptr++] = toByte(pits);
        data[ptr++] = toByte(warp);
      }
    }
  }

  return data;
}

let sharedNoiseTex: THREE.Data3DTexture | null = null;

/** Returns the cached `64³` tileable RGBA `Data3DTexture` (~1 MiB VRAM). */
export function getSharedNebulaNoiseTexture(): THREE.Data3DTexture {
  if (sharedNoiseTex) return sharedNoiseTex;
  const size = 64;
  const data = buildTileableNebulaNoiseData(size, 1337);
  const tex = new THREE.Data3DTexture(data, size, size, size);
  tex.format = THREE.RGBAFormat;
  tex.type = THREE.UnsignedByteType;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.wrapR = THREE.RepeatWrapping;
  tex.generateMipmaps = false;
  tex.unpackAlignment = 1;
  tex.needsUpdate = true;
  sharedNoiseTex = tex;
  return tex;
}
