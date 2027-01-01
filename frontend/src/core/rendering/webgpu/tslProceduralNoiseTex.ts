/**
 * Zook Astro — Shared Tileable Procedural Noise Texture & Spherical TSL Sampler
 *
 * Precomputes a single deterministic 128×128 RGBA tileable procedural noise
 * `DataTexture` once at module load (zero DOM dependency, Node/jsdom safe) so
 * WebGPU/WGSL shaders replace expensive runtime 3D fBm hash loops with fast
 * triplanar-blended texture lookups, slashing first-frame DXC/FXC compile stalls.
 *
 * Channel layout (all values normalized in [0, 1]):
 *  - R: smooth macro fBm (baseFreq = 4, seed = 17)
 *  - G: domain-warped fBm (baseFreq = 6, seed = 53)
 *  - B: medium detail fBm (baseFreq = 8, seed = 97)
 *  - A: high-frequency ridged/cellular speckles (baseFreq = 12, seed = 149)
 */

import * as THREE from 'three';
import {
  abs,
  float,
  mix,
  smoothstep,
  texture,
  vec2,
} from 'three/tsl';
import type Node from 'three/src/nodes/core/Node.js';

const NOISE_SIZE = 128;

function periodicHash2D(ix: number, iy: number, period: number, seed: number): number {
  const x = ((ix % period) + period) % period;
  const y = ((iy % period) + period) % period;
  let h = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1442695041);
  h = (h ^ (h >>> 13)) >>> 0;
  h = Math.imul(h, 1274126177) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function periodicValueNoise(u: number, v: number, freq: number, seed: number): number {
  const x = u * freq;
  const y = v * freq;
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);
  const a = periodicHash2D(ix, iy, freq, seed);
  const b = periodicHash2D(ix + 1, iy, freq, seed);
  const c = periodicHash2D(ix, iy + 1, freq, seed);
  const d = periodicHash2D(ix + 1, iy + 1, freq, seed);
  return (a * (1 - sx) + b * sx) * (1 - sy) + (c * (1 - sx) + d * sx) * sy;
}

function periodicFbm(u: number, v: number, baseFreq: number, seed: number): number {
  let sum = 0;
  let amp = 0.5;
  let freq = baseFreq;
  for (let o = 0; o < 4; o++) {
    sum += periodicValueNoise(u, v, freq, seed + o * 17) * amp;
    freq *= 2;
    amp *= 0.5;
  }
  return Math.min(1, Math.max(0, sum));
}

function periodicRidgedFbm(u: number, v: number, baseFreq: number, seed: number): number {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let freq = baseFreq;
  for (let o = 0; o < 3; o++) {
    const n = periodicValueNoise(u, v, freq, seed + o * 29);
    const r = 1 - Math.abs(n * 2 - 1);
    sum += r * r * amp;
    norm += amp;
    freq *= 2;
    amp *= 0.5;
  }
  return Math.min(1, Math.max(0, norm > 0 ? sum / norm : 0));
}

/**
 * Shared 128×128 tileable RGBA noise texture kept distinct from planet albedo/data maps.
 */
export const PROCEDURAL_NOISE_TEXTURE = (() => {
  const data = new Uint8Array(NOISE_SIZE * NOISE_SIZE * 4);
  for (let y = 0; y < NOISE_SIZE; y++) {
    const v = y / NOISE_SIZE;
    for (let x = 0; x < NOISE_SIZE; x++) {
      const u = x / NOISE_SIZE;
      const macro = periodicFbm(u, v, 4, 17);
      const warped = periodicFbm(u + macro * 0.24, v - macro * 0.19, 6, 53);
      const detail = periodicFbm(u + 0.37, v + 0.19, 8, 97);
      const ridge = periodicRidgedFbm(u + 0.13, v + 0.41, 12, 149);
      const idx = (y * NOISE_SIZE + x) * 4;
      data[idx] = Math.round(macro * 255);
      data[idx + 1] = Math.round(warped * 255);
      data[idx + 2] = Math.round(detail * 255);
      data[idx + 3] = Math.round(ridge * 255);
    }
  }
  const tex = new THREE.DataTexture(data, NOISE_SIZE, NOISE_SIZE, THREE.RGBAFormat);
  tex.colorSpace = THREE.NoColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
})();

/**
 * Samples `PROCEDURAL_NOISE_TEXTURE` seamlessly across a unit sphere by blending
 * equatorial and polar projections. Must be called in uniform top-level control
 * flow for strict WGSL Tint compliance.
 */
export function sampleSphereNoise(
  p: Node<'vec3'>,
  scale: Node<'float'> | number,
  offset: Node<'float'> | number
): Node<'vec4'> {
  const s = typeof scale === 'number' ? float(scale) : scale;
  const off = typeof offset === 'number' ? float(offset) : offset;
  const eqUv = vec2(p.x.mul(0.5).add(p.z.mul(0.5)), p.y)
    .mul(s)
    .add(vec2(off, off.mul(0.37)));
  const polUv = vec2(p.x, p.z)
    .mul(s)
    .add(vec2(off.mul(0.73), off.mul(0.51)));
  const polarW = smoothstep(0.45, 0.85, abs(p.y));
  return mix(
    texture(PROCEDURAL_NOISE_TEXTURE, eqUv),
    texture(PROCEDURAL_NOISE_TEXTURE, polUv),
    polarW
  );
}
