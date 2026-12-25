/**
 * Zook Astro — Pure Geography-Aware Night-Side City Lights Generator
 *
 * Pure generation module: ZERO React, ZERO Three.js, ZERO DOM dependencies.
 * Synthesizes 3D spherical urban density fields (zero ±180° seam, zero polar pinching)
 * attracted to coastlines on liquid worlds and flat basins on dry/airless worlds,
 * with continental corridors, metropolitan cores, scattered towns, and cloud dimming.
 */

import type { ColonyDesignation } from '../../../core/generation/empireGen';

export interface ColonyCityLightConfig {
  intensity: number;
  colorHex: string;
  rgb: [number, number, number];
}

function hexToRgb01(hex: string | undefined): [number, number, number] {
  if (!hex) return [1, 0.85, 0.49];
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return [1, 0.85, 0.49];
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  if (!Number.isFinite(r) || !Number.isFinite(g) || !Number.isFinite(b)) {
    return [1, 0.85, 0.49];
  }
  return [r / 255, g / 255, b / 255];
}

function rgb01ToHex(r: number, g: number, b: number): string {
  const byte = (v: number) => Math.max(0, Math.min(255, Math.round(v * 255)));
  return `#${byte(r).toString(16).padStart(2, '0')}${byte(g).toString(16).padStart(2, '0')}${byte(b).toString(16).padStart(2, '0')}`;
}

export function getColonyCityLightConfig(
  designation: ColonyDesignation,
  empireColorHex?: string
): ColonyCityLightConfig {
  switch (designation) {
    case 'Capital': {
      const base: [number, number, number] = [1.0, 0.851, 0.49]; // #ffd97d
      const emp = hexToRgb01(empireColorHex);
      const r = base[0] * 0.82 + emp[0] * 0.18;
      const g = base[1] * 0.82 + emp[1] * 0.18;
      const b = base[2] * 0.82 + emp[2] * 0.18;
      return { intensity: 1.0, colorHex: rgb01ToHex(r, g, b), rgb: [r, g, b] };
    }
    case 'Industrial Hub':
      return { intensity: 0.78, colorHex: '#ff8232', rgb: [1.0, 0.51, 0.196] };
    case 'Colony':
      return { intensity: 0.62, colorHex: '#ffbe5c', rgb: [1.0, 0.745, 0.361] };
    case 'Agri-World':
      return { intensity: 0.44, colorHex: '#d8f5a2', rgb: [0.847, 0.961, 0.635] };
    case 'Mining Outpost':
      return { intensity: 0.3, colorHex: '#f59e0b', rgb: [0.961, 0.62, 0.043] };
    case 'Military Station':
      return { intensity: 0.42, colorHex: '#fb7185', rgb: [0.984, 0.443, 0.522] };
    case 'Research Station':
      return { intensity: 0.24, colorHex: '#7dd3fc', rgb: [0.49, 0.827, 0.988] };
    default:
      return { intensity: 0.62, colorHex: '#ffbe5c', rgb: [1.0, 0.745, 0.361] };
  }
}

function hash3(ix: number, iy: number, iz: number, seed: number): number {
  let n =
    Math.imul(ix, 374761393) +
    Math.imul(iy, 668265263) +
    Math.imul(iz, 2147483647) +
    Math.imul(seed, 1274126177);
  n = (n ^ (n >>> 13)) >>> 0;
  n = Math.imul(n, 1274126177) >>> 0;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

function vnoise3(x: number, y: number, z: number, seed: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fy = y - iy;
  const fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const uz = fz * fz * (3 - 2 * fz);

  const n000 = hash3(ix, iy, iz, seed);
  const n100 = hash3(ix + 1, iy, iz, seed);
  const n010 = hash3(ix, iy + 1, iz, seed);
  const n110 = hash3(ix + 1, iy + 1, iz, seed);
  const n001 = hash3(ix, iy, iz + 1, seed);
  const n101 = hash3(ix + 1, iy, iz + 1, seed);
  const n011 = hash3(ix, iy + 1, iz + 1, seed);
  const n111 = hash3(ix + 1, iy + 1, iz + 1, seed);

  const x00 = n000 + (n100 - n000) * ux;
  const x10 = n010 + (n110 - n010) * ux;
  const x01 = n001 + (n101 - n001) * ux;
  const x11 = n011 + (n111 - n011) * ux;
  const y0 = x00 + (x10 - x00) * uy;
  const y1 = x01 + (x11 - x01) * uy;
  return y0 + (y1 - y0) * uz;
}

function fbm3(x: number, y: number, z: number, seed: number, octaves = 3): number {
  let sum = 0;
  let amp = 0.5;
  let freq = 1;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += amp * vnoise3(x * freq, y * freq, z * freq, seed + i * 101);
    norm += amp;
    amp *= 0.5;
    freq *= 2.08;
  }
  return sum / norm;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / Math.max(1e-6, edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/**
 * Samples normalized night-side city light intensity [0..1] for a given spherical coordinate.
 */
export function sampleCityLightValue(
  lonRad: number,
  latRad: number,
  h: number,
  seaLvl: number,
  hasLiquid: boolean,
  isMolten: boolean,
  cloudCover: number,
  seed: number,
  isInvertedInsolation = false,
  isGlacialIce = false
): number {
  if (isMolten) return 0;
  if (hasLiquid && h < seaLvl) return 0;

  const sinLat = Math.sin(latRad);
  const absSinLat = Math.abs(sinLat);
  if (!isInvertedInsolation && absSinLat > 0.89) return 0;

  const polarFade = isInvertedInsolation ? 1 : 1 - smoothstep(0.68, 0.88, absSinLat);
  const altAboveSea = Math.max(0, h - seaLvl);
  const alpineFade = 1 - smoothstep(0.24, 0.42, altAboveSea);
  if (polarFade <= 0.001 || alpineFade <= 0.001) return 0;

  const cosLat = Math.cos(latRad);
  const sx = cosLat * Math.cos(lonRad);
  const sy = sinLat;
  const sz = cosLat * Math.sin(lonRad);

  const s = (Math.floor(seed * 9973) | 0) + 4127;

  // Geography suitability: strong coastal attraction on ocean worlds, flat-basin bias on dry worlds
  const suitability = hasLiquid
    ? 0.28 + 0.72 * Math.exp(-altAboveSea * 18.0)
    : 0.42 + 0.58 * (1 - smoothstep(0.32, 0.78, h));

  // Scale 1: continental settlement regions
  const region = smoothstep(0.38, 0.72, fbm3(sx * 3.2 + 3.1, sy * 3.2 - 1.7, sz * 3.2 + 5.4, s, 3));

  // Scale 2: bright metropolitan hubs
  const hubNoise = fbm3(sx * 11.5 - 2.4, sy * 11.5 + 4.2, sz * 11.5 - 6.1, s + 313, 3);
  const metro = Math.pow(smoothstep(0.56, 0.82, hubNoise), 1.4);

  // Scale 3: delicate transit/highway corridors radiating across settled regions
  const corrRaw = vnoise3(sx * 16.0 + 7.2, sy * 16.0 - 3.8, sz * 16.0 + 1.9, s + 617);
  const corridor = Math.pow(1 - Math.min(1, Math.abs(corrRaw - 0.5) * 9.5), 2.2) * region * 0.58;

  // Scale 4: scattered suburban & town pinpoints
  const townRaw = vnoise3(sx * 38.0 - 4.9, sy * 38.0 + 2.3, sz * 38.0 - 8.7, s + 971);
  const towns = Math.pow(smoothstep(0.68, 0.90, townRaw), 1.3) * (0.28 + 0.72 * region) * 0.65;

  const urban = Math.max(metro * 1.15, corridor * 0.9) * (0.35 + 0.65 * region) + towns;
  const cloudDim = 1 - Math.max(0, Math.min(1, cloudCover)) * 0.62;
  const iceFade = isGlacialIce && hasLiquid ? 0.08 : 1.0;

  return Math.max(0, Math.min(1, urban * suitability * polarFade * alpineFade * cloudDim * iceFade));
}
