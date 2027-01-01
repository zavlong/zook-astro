/**
 * Zook Astro — JWST / Hubble Micro-Splat 3DGS Nebula Web Worker
 *
 * Dedicated module Web Worker for `gaussian-splat-lite` `ProceduralSplats`
 * (worker & Shepperd quaternion patterns adapted from Gaussian-Splat-Lite, Apache-2.0).
 * Generates `500k–1.2M` razor-fine anisotropic micro-splats (`0.16×–0.28×` legacy blob
 * radii) along 3D curl-noise shock ribbons, wispy sheets, radial cometary micro-knots,
 * swirling helical magnetic bipolar jets, and Pillars-of-Creation dark Bok globule dust
 * trunks (`#070407`) rim-lit with luminous cyan/gold ionization edges.
 */

import type { ProceduralSplatData } from 'gaussian-splat-lite';
import type { SectorNebulaBlob, SectorNebulaDustLane } from '../../../../core/data/sectorData';

export type GslNebulaMode = 'planetary' | 'sector';
export type GslPlanetaryMorphology = 'ring' | 'bipolar' | 'cats-eye' | 'crab-snr';

export interface GslPlanetaryNebulaParams {
  mode: 'planetary'; morphology: GslPlanetaryMorphology; count: number; seed: number; radius: number;
  innerColorHex: string; outerColorHex: string; accentColorHex: string;
}

export interface GslSectorNebulaParams {
  mode: 'sector'; count: number; seed: number; worldRadius: number; hasDenseNebula: boolean;
  baseColorHex?: string; hexCenterX?: number; hexCenterY?: number; scale?: number;
  blobs?: readonly SectorNebulaBlob[]; dustLanes?: readonly SectorNebulaDustLane[];
}

export type GslNebulaWorkerParams = GslPlanetaryNebulaParams | GslSectorNebulaParams;

type Rgb = readonly [number, number, number];
const TAU = Math.PI * 2, SQRT3 = Math.sqrt(3);
const OIII: Rgb = [0.10, 0.88, 0.96], HALPHA: Rgb = [0.95, 0.16, 0.44], SII: Rgb = [0.98, 0.72, 0.18];
const RIM_CYAN: Rgb = [0.20, 0.92, 1.0], RIM_GOLD: Rgb = [1.0, 0.75, 0.18], BOK: Rgb = [0.027, 0.016, 0.027];
const CYAN_HOT: Rgb = [0.78, 0.97, 1.0], WHITE_HOT: Rgb = [0.88, 0.97, 1.0], GOLD_HOT: Rgb = [1.0, 0.88, 0.56];
const cOut = new Float64Array(4), rgbOut = new Float64Array(3), hexOut = new Float64Array(2);

const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);
const gauss = (rng: () => number) => ((rng() + rng() + rng()) / 3 - 0.5) * 3.4641;
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function hexToRgb01(hex: string, fb: Rgb): [number, number, number] {
  const clean = typeof hex === 'string' ? hex.trim().replace(/^#/, '') : '';
  const num = clean.length === 6 ? parseInt(clean, 16) : NaN;
  return Number.isFinite(num) ? [((num >> 16) & 255) / 255, ((num >> 8) & 255) / 255, (num & 255) / 255] : [fb[0], fb[1], fb[2]];
}
function liftEmission(c: Rgb, boost = 1.0): [number, number, number] {
  let r = clamp(c[0] * boost, 0, 1), g = clamp(c[1] * boost, 0, 1), b = clamp(c[2] * boost, 0, 1);
  const luma = r * 0.299 + g * 0.587 + b * 0.114;
  if (luma < 0.16) { const k = (0.16 - luma) / Math.max(0.08, luma + 0.16); r = clamp(r + 0.14 * k, 0, 1); g = clamp(g + 0.16 * k, 0, 1); b = clamp(b + 0.20 * k, 0, 1); }
  return [r, g, b];
}
const blendBand = (a: Rgb, b: Rgb, w: number): [number, number, number] => [clamp(a[0] * (1 - w) + b[0] * w, 0, 1), clamp(a[1] * (1 - w) + b[1] * w, 0, 1), clamp(a[2] * (1 - w) + b[2] * w, 0, 1)];
const setRgb = (r: number, g: number, b: number) => { rgbOut[0] = r; rgbOut[1] = g; rgbOut[2] = b; };
const setMix = (a: Rgb, b: Rgb, t: number) => { const k = clamp(t, 0, 1); rgbOut[0] = a[0] + (b[0] - a[0]) * k; rgbOut[1] = a[1] + (b[1] - a[1]) * k; rgbOut[2] = a[2] + (b[2] - a[2]) * k; };
function hash3(ix: number, iy: number, iz: number): number {
  let h = (Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(iz, 2147483647)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
function noise3(x: number, y: number, z: number): number {
  const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z), fx = x - ix, fy = y - iy, fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy), uz = fz * fz * (3 - 2 * fz);
  const x00 = hash3(ix, iy, iz) + (hash3(ix + 1, iy, iz) - hash3(ix, iy, iz)) * ux;
  const x10 = hash3(ix, iy + 1, iz) + (hash3(ix + 1, iy + 1, iz) - hash3(ix, iy + 1, iz)) * ux;
  const x01 = hash3(ix, iy, iz + 1) + (hash3(ix + 1, iy, iz + 1) - hash3(ix, iy, iz + 1)) * ux;
  const x11 = hash3(ix, iy + 1, iz + 1) + (hash3(ix + 1, iy + 1, iz + 1) - hash3(ix, iy + 1, iz + 1)) * ux;
  const y0 = x00 + (x10 - x00) * uy;
  return y0 + (x01 + (x11 - x01) * uy - y0) * uz;
}
/** 3-octave divergence-free analytic curl field + ridged shock-sheet mask into `cOut[0..3]`. */
function sampleCurl3(x: number, y: number, z: number, seedOff: number): void {
  const s1 = seedOff, s2 = seedOff * 1.73 + 2.1, s3 = seedOff * 2.41 - 1.3;
  const cx1 = Math.sin(y * 1.35 + s1) - Math.cos(z * 1.18 - s2);
  const cy1 = Math.sin(z * 1.27 + s2) - Math.cos(x * 1.31 + s3);
  const cz1 = Math.sin(x * 1.19 - s3) - Math.cos(y * 1.29 + s1);
  const x2 = x * 2.18 + cy1 * 0.35, y2 = y * 2.18 + cz1 * 0.35, z2 = z * 2.18 + cx1 * 0.35;
  const cx2 = Math.sin(y2 * 1.41 - s2) - Math.cos(z2 * 1.23 + s3);
  const cy2 = Math.sin(z2 * 1.33 - s3) - Math.cos(x2 * 1.37 + s1);
  const cz2 = Math.sin(x2 * 1.29 + s1) - Math.cos(y2 * 1.39 - s2);
  const x3 = x * 4.45 + 1.7, y3 = y * 4.45 - 2.3, z3 = z * 4.45 + 0.9;
  cOut[0] = cx1 * 0.56 + cx2 * 0.30 + (Math.sin(y3 + s3) - Math.cos(z3 - s1)) * 0.14;
  cOut[1] = cy1 * 0.56 + cy2 * 0.30 + (Math.sin(z3 + s1) - Math.cos(x3 + s2)) * 0.14;
  cOut[2] = cz1 * 0.56 + cz2 * 0.30 + (Math.sin(x3 - s2) - Math.cos(y3 + s3)) * 0.14;
  const f = noise3(x * 0.95 + s1, y * 0.95 - s2, z * 0.95 + s3) * 0.65
    + noise3(x * 2.02 + s1 + 3.7, y * 2.02 - s2 - 2.1, z * 2.02 + s3 + 1.9) * 0.35;
  const ridge = 1.0 - Math.abs(f * 2.0 - 1.0);
  cOut[3] = ridge * ridge;
}
/** Aligns splat local X along `(dx, dy, dz)` with roll around X via Shepperd's method. */
function alignAxisQuat(dx: number, dy: number, dz: number, roll: number, out: Float32Array<ArrayBuffer>, offset: number): void {
  const len = Math.hypot(dx, dy, dz), tx = len > 1e-6 ? dx / len : 1, ty = len > 1e-6 ? dy / len : 0, tz = len > 1e-6 ? dz / len : 0;
  const ux = Math.abs(ty) > 0.88 ? 1 : 0, uy = Math.abs(ty) > 0.88 ? 0 : 1;
  let b0x = uy * tz, b0y = -ux * tz, b0z = ux * ty - uy * tx;
  const invB = 1.0 / (Math.hypot(b0x, b0y, b0z) || 1.0);
  b0x *= invB; b0y *= invB; b0z *= invB;
  const n0x = ty * b0z - tz * b0y, n0y = tz * b0x - tx * b0z, n0z = tx * b0y - ty * b0x;
  const c = Math.cos(roll), s = Math.sin(roll);
  const bx = b0x * c + n0x * s, by = b0y * c + n0y * s, bz = b0z * c + n0z * s;
  const nx = n0x * c - b0x * s, ny = n0y * c - b0y * s, nz = n0z * c - b0z * s, trace = tx + by + nz;
  let qx: number, qy: number, qz: number, qw: number;
  if (trace > 0) { const k = 0.5 / Math.sqrt(trace + 1.0); qw = 0.25 / k; qx = (bz - ny) * k; qy = (nx - tz) * k; qz = (ty - bx) * k; }
  else if (tx > by && tx > nz) { const k = 2.0 * Math.sqrt(Math.max(1e-12, 1.0 + tx - by - nz)); qw = (bz - ny) / k; qx = 0.25 * k; qy = (bx + ty) / k; qz = (nx + tz) / k; }
  else if (by > nz) { const k = 2.0 * Math.sqrt(Math.max(1e-12, 1.0 + by - tx - nz)); qw = (nx - tz) / k; qx = (bx + ty) / k; qy = 0.25 * k; qz = (ny + bz) / k; }
  else { const k = 2.0 * Math.sqrt(Math.max(1e-12, 1.0 + nz - tx - by)); qw = (ty - bx) / k; qx = (nx + tz) / k; qy = (ny + bz) / k; qz = 0.25 * k; }
  const invLen = 1.0 / (Math.hypot(qx, qy, qz, qw) || 1.0);
  out[offset] = qx * invLen; out[offset + 1] = qy * invLen; out[offset + 2] = qz * invLen; out[offset + 3] = qw * invLen;
}
const allocBuffers = (n: number): Required<ProceduralSplatData> => ({
  centers: new Float32Array(new ArrayBuffer(n * 12)), scales: new Float32Array(new ArrayBuffer(n * 12)),
  colors: new Float32Array(new ArrayBuffer(n * 12)), quaternions: new Float32Array(new ArrayBuffer(n * 16)),
  opacities: new Float32Array(new ArrayBuffer(n * 4)),
});
function writeSplat(
  d: Required<ProceduralSplatData>, idx: number, px: number, py: number, pz: number,
  sx: number, sy: number, sz: number, ax: number, ay: number, az: number, roll: number, opacity: number
): void {
  const i3 = idx * 3;
  d.centers[i3] = px; d.centers[i3 + 1] = py; d.centers[i3 + 2] = pz;
  d.scales[i3] = Math.max(0.008, sx); d.scales[i3 + 1] = Math.max(0.008, sy); d.scales[i3 + 2] = Math.max(0.008, sz);
  d.colors[i3] = clamp(rgbOut[0], 0, 1); d.colors[i3 + 1] = clamp(rgbOut[1], 0, 1); d.colors[i3 + 2] = clamp(rgbOut[2], 0, 1);
  alignAxisQuat(ax, ay, az, roll, d.quaternions, idx * 4);
  d.opacities[idx] = clamp(opacity, 0.01, 0.95);
}

function buildPlanetaryNebula(p: GslPlanetaryNebulaParams): Required<ProceduralSplatData> {
  const n = Math.max(0, Math.floor(p.count)), d = allocBuffers(n);
  if (n === 0) return d;

  const R = Number.isFinite(p.radius) && p.radius > 1 ? p.radius : 620;
  const rng = mulberry32((p.seed ^ 0x6c8e9cf5) >>> 0);
  // Calibrated at 800k WebGPU -> 0.16x..0.28x legacy puffy blob radii.
  const dScale = Math.pow(800_000 / Math.max(40_000, n), 0.33) * (R / 620), invR = 1.0 / R;
  const seedOff = (p.seed & 1023) * 0.073;

  // Multi-band narrowband ionization strata: O-III teal/cyan, H-alpha crimson/magenta, S-II warm gold.
  const oiii = blendBand(liftEmission(hexToRgb01(p.innerColorHex, OIII), 1.05), OIII, 0.42);
  const halpha = blendBand(liftEmission(hexToRgb01(p.outerColorHex, HALPHA), 1.05), HALPHA, 0.38);
  const sii = blendBand(liftEmission(hexToRgb01(p.accentColorHex, SII), 1.06), SII, 0.44);

  const knotCount = 128, knotPhi = new Float32Array(knotCount), knotLat = new Float32Array(knotCount);
  for (let k = 0; k < knotCount; k++) { knotPhi[k] = (k / knotCount) * TAU + (rng() - 0.5) * 0.045; knotLat[k] = gauss(rng) * 0.26; }
  const strandCount = 68, strandA = new Float32Array(strandCount * 4);
  for (let s = 0; s < strandCount; s++) {
    strandA[s * 4] = rng() * TAU; strandA[s * 4 + 1] = (rng() - 0.5) * Math.PI * 0.88;
    strandA[s * 4 + 2] = 0.7 + rng() * 1.8; strandA[s * 4 + 3] = rng() * TAU;
  }

  for (let i = 0; i < n; i++) {
    const u = i / n;
    let px = 0, py = 0, pz = 0, ax = 1, ay = 0, az = 0, sx = 3.2 * dScale, sy = 0.9 * dScale, sz = 0.7 * dScale, op = 0.14;

    if (p.morphology === 'ring') {
      if (u < 0.20) {
        const th = rng() * TAU, cz = rng() * 2 - 1, sxy = Math.sqrt(Math.max(0, 1 - cz * cz)), rad = R * (0.36 + rng() * 0.28);
        px = sxy * Math.cos(th) * rad; py = cz * rad * 0.68; pz = sxy * Math.sin(th) * rad;
        sampleCurl3(px * invR * 2.4, py * invR * 2.4, pz * invR * 2.4, seedOff);
        px += cOut[0] * R * 0.042; py += cOut[1] * R * 0.036; pz += cOut[2] * R * 0.042;
        ax = -Math.sin(th) + cOut[0] * 0.65; ay = cOut[1] * 0.55; az = Math.cos(th) + cOut[2] * 0.65;
        sx = (2.8 + rng() * 2.2) * dScale; sy = (1.1 + rng() * 0.9) * dScale; sz = (0.75 + rng() * 0.65) * dScale;
        setMix(oiii, CYAN_HOT, rng() * 0.35); op = 0.06 + cOut[3] * 0.10;
      } else if (u < 0.64) {
        const phi = rng() * TAU, tubeAng = rng() * TAU, tubeR = R * (0.045 + Math.pow(rng(), 0.72) * 0.22);
        const ringR = R * (0.74 + ((i % 3) - 1) * 0.055) + Math.cos(tubeAng) * tubeR;
        px = Math.cos(phi) * ringR; py = Math.sin(tubeAng) * tubeR * 0.72; pz = Math.sin(phi) * ringR;
        sampleCurl3(px * invR * 2.8, py * invR * 2.8, pz * invR * 2.8, seedOff);
        px += cOut[0] * R * 0.048; py += cOut[1] * R * 0.044; pz += cOut[2] * R * 0.048;
        ax = -Math.sin(phi) + cOut[0] * 0.75; ay = Math.cos(tubeAng) * 0.28 + cOut[1] * 0.65; az = Math.cos(phi) + cOut[2] * 0.75;
        sx = (2.4 + rng() * 2.8) * dScale; sy = (0.68 + rng() * 0.82) * dScale; sz = (0.50 + rng() * 0.62) * dScale;
        const rt = clamp((Math.hypot(px, pz) - R * 0.52) / (R * 0.48), 0, 1);
        if (rt < 0.36) setMix(oiii, halpha, rt / 0.36); else setMix(halpha, sii, (rt - 0.36) / 0.64);
        op = 0.09 + cOut[3] * 0.19;
      } else if (u < 0.88) {
        // Crisp radial cometary micro-knots: bright S-II head, dark shadow core, razor H-alpha tail.
        const k = i % knotCount, tail = Math.pow(rng(), 1.65), rad = R * (0.48 + tail * 0.48);
        const phi = knotPhi[k] + (rng() - 0.5) * (0.006 + tail * 0.024), lat = knotLat[k] + (rng() - 0.5) * (0.012 + tail * 0.042), cl = Math.cos(lat);
        ax = Math.cos(phi) * cl; ay = Math.sin(lat); az = Math.sin(phi) * cl; px = ax * rad; py = ay * rad; pz = az * rad;
        const isDarkCore = tail > 0.06 && tail < 0.16 && (i % 5) === 0, isHead = tail < 0.08;
        sx = (isHead ? 1.1 + rng() * 0.7 : 2.0 + tail * 2.6) * dScale; sy = (isHead ? 0.58 + rng() * 0.35 : 0.34 + tail * 0.44) * dScale; sz = sy;
        if (isDarkCore) { setRgb(BOK[0], BOK[1], BOK[2]); op = 0.44 + rng() * 0.20; }
        else if (isHead) { setMix(sii, GOLD_HOT, 0.45); op = 0.22 + rng() * 0.10; }
        else { setMix(sii, halpha, tail * 1.15); op = 0.12 + (1 - tail) * 0.15; }
      } else {
        const th = rng() * TAU, cz = rng() * 2 - 1, sxy = Math.sqrt(Math.max(0, 1 - cz * cz)), isDust = u > 0.95;
        const rad = R * (isDust ? 0.90 + rng() * 0.16 : 0.96 + (i % 3) * 0.15 + gauss(rng) * 0.03);
        px = sxy * Math.cos(th) * rad; py = cz * rad * (isDust ? 0.34 : 0.76); pz = sxy * Math.sin(th) * rad;
        ax = -Math.sin(th); ay = 0.12; az = Math.cos(th);
        sx = (2.8 + rng() * 2.6) * dScale; sy = (1.1 + rng() * 1.1) * dScale; sz = (0.85 + rng() * 0.8) * dScale;
        if (isDust) { setRgb(BOK[0], BOK[1], BOK[2]); op = 0.36 + rng() * 0.24; }
        else { setMix(halpha, oiii, 0.42); op = 0.045 + rng() * 0.055; }
      }
    } else if (p.morphology === 'bipolar') {
      if (u < 0.42) {
        // Sculpted curled butterfly lobes (folded shock sheets, zero straight geometric cones).
        const sign = (i & 1) === 0 ? 1 : -1, t = Math.pow(rng(), 0.82), phi = rng() * TAU;
        const rBase = R * (0.12 + 0.58 * Math.pow(Math.sin(t * Math.PI * 0.88), 0.68) * (1.0 + 0.14 * Math.sin(phi * 3 + sign * t * 3.2 + seedOff)) + ((i % 3) - 1) * 0.045);
        px = Math.cos(phi) * rBase; py = sign * R * (0.12 + t * 1.12); pz = Math.sin(phi) * rBase;
        sampleCurl3(px * invR * 2.5, py * invR * 2.5, pz * invR * 2.5, seedOff);
        px += cOut[0] * R * (0.045 + 0.05 * t); py += cOut[1] * R * 0.05; pz += cOut[2] * R * (0.045 + 0.05 * t);
        const dr = 0.44 * Math.cos(t * Math.PI * 0.88);
        ax = Math.cos(phi) * dr - Math.sin(phi) * 0.42 + cOut[0] * 0.7; ay = sign * 0.85 + cOut[1] * 0.6; az = Math.sin(phi) * dr + Math.cos(phi) * 0.42 + cOut[2] * 0.7;
        sx = (2.4 + rng() * 2.6) * dScale; sy = (0.72 + rng() * 0.84) * dScale; sz = (0.54 + rng() * 0.62) * dScale;
        const k1 = clamp(t * 1.15, 0, 1), k2 = clamp(cOut[3] * 0.9, 0, 1);
        setRgb(oiii[0] * (1 - k1) + (halpha[0] * (1 - k2) + sii[0] * k2) * k1, oiii[1] * (1 - k1) + (halpha[1] * (1 - k2) + sii[1] * k2) * k1, oiii[2] * (1 - k1) + (halpha[2] * (1 - k2) + sii[2] * k2) * k1);
        op = 0.08 + cOut[3] * 0.17;
      } else if (u < 0.68) {
        // Intricately layered dusty equatorial waist torus: dark Bok core + S-II/H-alpha rim skirts.
        const layer = i % 10, isDark = layer < 5, isInnerRim = layer >= 5 && layer < 8, phi = rng() * TAU, tube = rng() * TAU;
        const minorR = R * (isDark ? 0.11 : isInnerRim ? 0.14 : 0.24) * Math.sqrt(rng());
        const r = R * (isDark ? 0.30 : isInnerRim ? 0.39 : 0.50) + Math.sin(phi * 5 + tube * 2 + seedOff) * R * 0.04 + Math.cos(tube) * minorR;
        px = Math.cos(phi) * r; py = Math.sin(tube) * minorR * (isDark ? 0.48 : 0.62) + Math.sin(phi * 4 + seedOff) * R * 0.024; pz = Math.sin(phi) * r;
        sampleCurl3(px * invR * 3.2, py * invR * 3.2, pz * invR * 3.2, seedOff);
        px += cOut[0] * R * 0.022; py += cOut[1] * R * 0.018; pz += cOut[2] * R * 0.022;
        ax = -Math.sin(phi) + cOut[0] * 0.35; ay = Math.cos(tube) * 0.16 + cOut[1] * 0.25; az = Math.cos(phi) + cOut[2] * 0.35;
        sx = (isDark ? 1.9 + rng() * 1.9 : 2.2 + rng() * 2.2) * dScale; sy = (isDark ? 0.85 + rng() * 0.90 : 0.68 + rng() * 0.76) * dScale; sz = (isDark ? 0.70 + rng() * 0.72 : 0.52 + rng() * 0.60) * dScale;
        if (isDark) { const sh = 0.78 + rng() * 0.44; setRgb(BOK[0] * sh, BOK[1] * sh, BOK[2] * sh); op = 0.42 + rng() * 0.28; }
        else if (isInnerRim) { setMix(sii, halpha, rng() * 0.7); op = 0.14 + cOut[3] * 0.14; }
        else { setMix(halpha, oiii, 0.3); op = 0.07 + cOut[3] * 0.11; }
      } else if (u < 0.88) {
        // Turbulent swirling helical magnetic jets wrapping tightly around polar Y-axis.
        const sign = (i & 1) === 0 ? 1 : -1, strand = (i >> 1) & 3, t = Math.pow(rng(), 0.90), turns = 11.5;
        const twist = strand * (TAU * 0.25) + sign * (t * turns + Math.sin(t * 6.5 + seedOff) * 0.75) + seedOff;
        const rHelix = R * (0.048 + 0.165 * Math.pow(t, 1.12) * (0.76 + 0.24 * Math.sin(t * 8.5 + strand * 1.4)));
        const r = Math.max(R * 0.025, rHelix + gauss(rng) * R * (0.014 + 0.032 * t));
        px = Math.cos(twist) * r; py = sign * R * (0.14 + t * 1.12); pz = Math.sin(twist) * r;
        sampleCurl3(px * invR * 3.1, py * invR * 3.1, pz * invR * 3.1, seedOff);
        px += cOut[0] * R * (0.018 + 0.045 * t); py += cOut[1] * R * 0.024; pz += cOut[2] * R * (0.018 + 0.045 * t);
        const omegaR = sign * turns * rHelix * invR;
        ax = -Math.sin(twist) * omegaR + Math.cos(twist) * 0.18 + cOut[0] * 0.45; ay = sign * 1.12 + cOut[1] * 0.35; az = Math.cos(twist) * omegaR + Math.sin(twist) * 0.18 + cOut[2] * 0.45;
        sx = (2.4 + rng() * 2.8) * dScale; sy = (0.42 + rng() * 0.52) * dScale; sz = sy;
        if (t < 0.35) setMix(WHITE_HOT, oiii, t / 0.35); else setMix(oiii, (strand & 1) === 0 ? sii : halpha, (t - 0.35) / 0.65);
        op = 0.13 + (1 - t * 0.45) * 0.16;
      } else {
        // Soft wispy bow-shock dispersal plumes curling back from polar tips.
        const sign = (i & 1) === 0 ? 1 : -1, phi = rng() * TAU, s = Math.pow(rng(), 0.72), plumeR = R * (0.10 + s * 0.58) + gauss(rng) * R * 0.04;
        px = Math.cos(phi) * plumeR; py = sign * R * (1.36 - s * s * 0.42 + gauss(rng) * 0.055); pz = Math.sin(phi) * plumeR;
        sampleCurl3(px * invR * 2.2, py * invR * 2.2, pz * invR * 2.2, seedOff);
        px += cOut[0] * R * 0.065; py += cOut[1] * R * 0.055; pz += cOut[2] * R * 0.065;
        ax = Math.cos(phi) * 0.72 - Math.sin(phi) * 0.55 + cOut[0] * 0.8; ay = -sign * s * 0.75 + cOut[1] * 0.6; az = Math.sin(phi) * 0.72 + Math.cos(phi) * 0.55 + cOut[2] * 0.8;
        sx = (3.0 + rng() * 2.8) * dScale; sy = (0.95 + rng() * 0.95) * dScale; sz = (0.70 + rng() * 0.70) * dScale;
        setMix(sii, oiii, s * 0.95); op = 0.05 + (1 - s * 0.65) * (0.07 + cOut[3] * 0.06);
      }
    } else if (p.morphology === 'cats-eye') {
      if (u < 0.40) {
        const sh = i % 3, tilt = sh === 0 ? 0.64 : sh === 1 ? -0.66 : 0.14, yaw = sh * 1.047 + seedOff * 0.2;
        const th = rng() * TAU, cz = rng() * 2 - 1, sxy = Math.sqrt(Math.max(0, 1 - cz * cz));
        const lx = sxy * Math.cos(th) * R * (0.46 + sh * 0.14), ly = cz * R * (0.76 + sh * 0.16), lz = sxy * Math.sin(th) * R * (0.42 + sh * 0.13);
        const ct = Math.cos(tilt), st = Math.sin(tilt), cy = Math.cos(yaw), syaw = Math.sin(yaw), rx1 = lx * ct - ly * st;
        px = rx1 * cy - lz * syaw; py = lx * st + ly * ct; pz = rx1 * syaw + lz * cy;
        sampleCurl3(px * invR * 2.7, py * invR * 2.7, pz * invR * 2.7, seedOff);
        px += cOut[0] * R * 0.036; py += cOut[1] * R * 0.036; pz += cOut[2] * R * 0.036;
        ax = -Math.sin(th) * cy + cOut[0] * 0.65; ay = st + cOut[1] * 0.55; az = Math.cos(th) * cy + cOut[2] * 0.65;
        sx = (2.3 + rng() * 2.3) * dScale; sy = (0.80 + rng() * 0.85) * dScale; sz = (0.50 + rng() * 0.55) * dScale;
        const band = sh === 0 ? oiii : sh === 1 ? halpha : sii;
        setRgb(band[0], band[1], band[2]); op = 0.08 + cOut[3] * 0.16;
      } else if (u < 0.72) {
        const loop = i % 16, t = rng() * TAU, r = R * (0.50 + (loop / 16) * 0.48) + Math.sin(t * (2 + (loop % 3)) + loop * 1.1) * R * 0.13 + gauss(rng) * R * 0.016;
        const lat = Math.cos(t * 2 + loop * 0.7) * 0.76 + gauss(rng) * 0.03, cl = Math.cos(lat);
        px = Math.cos(t) * cl * r; py = Math.sin(lat) * r; pz = Math.sin(t) * cl * r;
        sampleCurl3(px * invR * 3.0, py * invR * 3.0, pz * invR * 3.0, seedOff);
        px += cOut[0] * R * 0.024; py += cOut[1] * R * 0.024; pz += cOut[2] * R * 0.024;
        ax = -Math.sin(t) * cl + cOut[0] * 0.5; ay = -Math.sin(t * 2 + loop * 0.7) * 0.6 + cOut[1] * 0.5; az = Math.cos(t) * cl + cOut[2] * 0.5;
        sx = (2.2 + rng() * 2.4) * dScale; sy = (0.45 + rng() * 0.50) * dScale; sz = sy;
        setMix(sii, halpha, (loop % 4) / 3); op = 0.12 + cOut[3] * 0.16;
      } else if (u < 0.86) {
        const k = i % 64, tail = Math.pow(rng(), 1.55), rad = R * (0.58 + tail * 0.44);
        const phi = knotPhi[k * 2] + (rng() - 0.5) * (0.008 + tail * 0.026), lat = knotLat[k * 2] * 1.6 + (rng() - 0.5) * (0.015 + tail * 0.045), cl = Math.cos(lat);
        ax = Math.cos(phi) * cl; ay = Math.sin(lat); az = Math.sin(phi) * cl; px = ax * rad; py = ay * rad; pz = az * rad;
        sx = (1.8 + tail * 2.2) * dScale; sy = (0.36 + tail * 0.40) * dScale; sz = sy;
        setMix(sii, halpha, tail); op = 0.14 + (1 - tail) * 0.14;
      } else {
        const isDust = u > 0.97, ringIdx = i % 8, th = rng() * TAU, cz = rng() * 2 - 1, sxy = Math.sqrt(Math.max(0, 1 - cz * cz));
        const rad = R * (isDust ? 0.86 + rng() * 0.18 : 0.90 + ringIdx * 0.068 + gauss(rng) * 0.008);
        px = sxy * Math.cos(th) * rad; py = cz * rad; pz = sxy * Math.sin(th) * rad;
        ax = -Math.sin(th); ay = 0.18; az = Math.cos(th);
        sx = (2.6 + rng() * 2.6) * dScale; sy = (0.95 + rng() * 0.95) * dScale; sz = (0.70 + rng() * 0.70) * dScale;
        if (isDust) { setRgb(BOK[0], BOK[1], BOK[2]); op = 0.36 + rng() * 0.22; }
        else { setMix(oiii, halpha, 0.35); op = 0.05 + (1 - ringIdx / 9) * 0.06; }
      }
    } else {
      // 'crab-snr': Pulsar-wind synchrotron core + razor-fine lacy 3D Rayleigh-Taylor filament cage.
      if (u < 0.28) {
        const th = rng() * TAU, cz = gauss(rng) * 0.44, sxy = Math.sqrt(Math.max(0.05, 1 - clamp(cz * cz, 0, 0.95))), rad = R * (0.20 + Math.pow(rng(), 0.78) * 0.42);
        px = sxy * Math.cos(th) * rad * 1.12; py = cz * rad * 0.72; pz = sxy * Math.sin(th) * rad;
        sampleCurl3(px * invR * 2.6, py * invR * 2.6, pz * invR * 2.6, seedOff);
        px += cOut[0] * R * 0.035; py += cOut[1] * R * 0.028; pz += cOut[2] * R * 0.035;
        ax = -Math.sin(th) + cOut[0] * 0.65; ay = 0.16 + cOut[1] * 0.5; az = Math.cos(th) + cOut[2] * 0.65;
        sx = (3.0 + rng() * 2.6) * dScale; sy = (1.15 + rng() * 1.10) * dScale; sz = (0.85 + rng() * 0.85) * dScale;
        setMix(oiii, CYAN_HOT, 0.35 + rng() * 0.35); op = 0.06 + cOut[3] * 0.11;
      } else if (u < 0.84) {
        const s = i % strandCount, a0 = strandA[s * 4], lat0 = strandA[s * 4 + 1], freq = strandA[s * 4 + 2], ph = strandA[s * 4 + 3], t = rng();
        const ang = a0 + (t - 0.5) * 2.6 + Math.sin(t * 5.4 * freq + ph) * 0.44, lat = clamp(lat0 + Math.cos(t * 4.5 * freq + ph) * 0.58, -1.45, 1.45), cl = Math.cos(lat);
        const rad = R * (0.50 + 0.58 * Math.pow(Math.sin(t * Math.PI), 0.42));
        px = Math.cos(ang) * cl * rad * 1.18 + gauss(rng) * R * 0.014; py = Math.sin(lat) * rad * 0.88 + gauss(rng) * R * 0.014; pz = Math.sin(ang) * cl * rad + gauss(rng) * R * 0.014;
        sampleCurl3(px * invR * 3.0, py * invR * 3.0, pz * invR * 3.0, seedOff);
        px += cOut[0] * R * 0.045; py += cOut[1] * R * 0.042; pz += cOut[2] * R * 0.045;
        ax = -Math.sin(ang) * cl + cOut[0] * 0.72; ay = -Math.sin(t * 4.5 * freq + ph) * 0.55 + cOut[1] * 0.65; az = Math.cos(ang) * cl + cOut[2] * 0.72;
        sx = (2.2 + rng() * 2.6) * dScale; sy = (0.42 + rng() * 0.50) * dScale; sz = sy;
        const m = s % 3;
        if (m === 0) setMix(halpha, sii, t); else if (m === 1) setMix(sii, oiii, t); else setMix(oiii, halpha, t * 0.7);
        op = 0.11 + cOut[3] * 0.19;
      } else {
        const isDark = u > 0.95, isKnot = u < 0.91, th = rng() * TAU, cz = rng() * 2 - 1, sxy = Math.sqrt(Math.max(0, 1 - cz * cz));
        const rad = R * (isDark ? 0.64 + rng() * 0.34 : isKnot ? 0.58 + rng() * 0.42 : 1.04 + rng() * 0.34);
        px = sxy * Math.cos(th) * rad * 1.16; py = cz * rad * 0.86; pz = sxy * Math.sin(th) * rad;
        ax = isKnot ? sxy * Math.cos(th) : -Math.sin(th); ay = cz; az = isKnot ? sxy * Math.sin(th) : Math.cos(th);
        sx = (isDark ? 2.0 + rng() * 1.8 : isKnot ? 1.8 + rng() * 1.6 : 3.0 + rng() * 2.4) * dScale;
        sy = (isDark ? 0.95 + rng() * 0.85 : isKnot ? 0.42 + rng() * 0.38 : 1.1 + rng() * 1.0) * dScale; sz = sy * 0.82;
        if (isDark) { setRgb(BOK[0], BOK[1], BOK[2]); op = 0.38 + rng() * 0.24; }
        else if (isKnot) { setRgb(sii[0], sii[1], sii[2]); op = 0.16 + rng() * 0.14; }
        else { setMix(halpha, oiii, 0.5); op = 0.04 + rng() * 0.05; }
      }
    }
    writeSplat(d, i, px, py, pz, sx, sy, sz, ax, ay, az, rng() * TAU, op);
  }
  return d;
}

function clampInsideHex(x: number, z: number, maxR: number): void {
  const wR = maxR * (SQRT3 * 0.5), ax = Math.abs(x), az = Math.abs(z);
  if (ax <= wR && az <= maxR && ax / SQRT3 + az <= maxR) { hexOut[0] = x; hexOut[1] = z; return; }
  const k = Math.min(1, ax > 1e-6 ? wR / ax : Infinity, az > 1e-6 ? maxR / az : Infinity, ax / SQRT3 + az > 1e-6 ? maxR / (ax / SQRT3 + az) : Infinity);
  hexOut[0] = x * k; hexOut[1] = z * k;
}

function buildSectorNebula(p: GslSectorNebulaParams): Required<ProceduralSplatData> {
  const n = Math.max(0, Math.floor(p.count)), d = allocBuffers(n);
  if (n === 0) return d;

  const worldR = Number.isFinite(p.worldRadius) && p.worldRadius > 1 ? p.worldRadius : 110;
  const rng = mulberry32((p.seed ^ 0x85ebca6b) >>> 0);
  const dScale = Math.pow(800_000 / Math.max(40_000, n), 0.33) * (worldR / 110);
  const scale = Number.isFinite(p.scale) && (p.scale ?? 0) > 0 ? (p.scale as number) : 1;
  const hcx = p.hexCenterX ?? 0, hcy = p.hexCenterY ?? 0, isDense = Boolean(p.hasDenseNebula);
  const baseRgb = liftEmission(hexToRgb01(p.baseColorHex ?? '#38bdf8', [0.22, 0.74, 0.97]), 1.0);
  const toHex = (c: Rgb) => `#${c.map((v) => Math.round(clamp(v, 0, 1) * 255).toString(16).padStart(2, '0')).join('')}`;

  const rawBlobs = p.blobs && p.blobs.length > 0 ? p.blobs : Array.from({ length: isDense ? 10 : 6 }, (_, idx) => {
    const ang = rng() * TAU, rad = Math.sqrt(rng()) * worldR * 0.52, hs = (idx % 3) - 1;
    const c1: Rgb = [clamp(baseRgb[0] + 0.16 + hs * 0.12, 0.15, 1), clamp(baseRgb[1] + 0.08 - hs * 0.06, 0.15, 1), clamp(baseRgb[2] + 0.14 - hs * 0.10, 0.18, 1)];
    return { cx: hcx + (Math.cos(ang) * rad) / scale, cy: hcy + (Math.sin(ang) * rad) / scale, rx: (worldR * (0.20 + rng() * 0.24)) / scale, ry: (worldR * (0.15 + rng() * 0.20)) / scale, rotation: rng() * 360, coreColor: toHex(c1), midColor: toHex([c1[0] * 0.68, c1[1] * 0.65, c1[2] * 0.78]), opacity: isDense ? 0.58 : 0.26 };
  });
  const blobs = rawBlobs.map((b) => ({
    cx: (b.cx - hcx) * scale, cz: (b.cy - hcy) * scale, rx: clamp(Math.max(12, b.rx * scale), 12, worldR * 0.55), rz: clamp(Math.max(12, b.ry * scale), 12, worldR * 0.55),
    cosR: Math.cos(((b.rotation || 0) * Math.PI) / 180), sinR: Math.sin(((b.rotation || 0) * Math.PI) / 180),
    core: liftEmission(hexToRgb01(b.coreColor, [0.92, 0.44, 0.88]), 1.12), mid: liftEmission(hexToRgb01(b.midColor, [0.32, 0.24, 0.84]), 1.04),
    opacity: clamp(b.opacity || (isDense ? 0.55 : 0.24), 0.16, 1.0),
  }));

  const rawLanes = p.dustLanes && p.dustLanes.length > 0 ? p.dustLanes : Array.from({ length: isDense ? 6 : 3 }, () => {
    const a = rng() * TAU, r1 = (0.12 + rng() * 0.46) * worldR, len = worldR * (0.48 + rng() * 0.42);
    const x1 = Math.cos(a) * r1, z1 = Math.sin(a) * r1, dir = a + Math.PI * (0.65 + rng() * 0.7);
    const x2 = x1 + Math.cos(dir) * len, z2 = z1 + Math.sin(dir) * len;
    return { x1: hcx + x1 / scale, y1: hcy + z1 / scale, x2: hcx + x2 / scale, y2: hcy + z2 / scale, cx: hcx + ((x1 + x2) * 0.5 + (rng() - 0.5) * worldR * 0.28) / scale, cy: hcy + ((z1 + z2) * 0.5 + (rng() - 0.5) * worldR * 0.28) / scale, strokeWidth: (worldR * (isDense ? 0.08 + rng() * 0.06 : 0.06 + rng() * 0.04)) / scale, opacity: isDense ? 0.68 : 0.44 };
  });
  const lanes = rawLanes.map((l) => ({
    x1: (l.x1 - hcx) * scale, z1: (l.y1 - hcy) * scale, cx: (l.cx - hcx) * scale, cz: (l.cy - hcy) * scale, x2: (l.x2 - hcx) * scale, z2: (l.y2 - hcy) * scale,
    width: clamp(Math.max(4.0, (l.strokeWidth || 22) * scale * 0.54), 4.0, worldR * 0.16), opacity: clamp(l.opacity || 0.65, 0.28, 1.0),
  }));

  let meanX = 0, meanZ = 0;
  for (let b = 0; b < blobs.length; b++) { meanX += blobs[b].cx; meanZ += blobs[b].cz; }
  meanX /= Math.max(1, blobs.length); meanZ /= Math.max(1, blobs.length);

  // Towering Pillars-of-Creation 3D dark Bok globule elephant trunks anchored along dust lanes.
  const pillars = Array.from({ length: Math.max(4, Math.min(12, lanes.length * 2)) }, (_, idx) => {
    const lane = lanes[idx % lanes.length], t = 0.20 + ((idx * 0.37 + 0.14) % 0.64), inv = 1 - t, leanAng = rng() * TAU;
    return {
      bx: inv * inv * lane.x1 + 2 * inv * t * lane.cx + t * t * lane.x2 - meanX,
      bz: inv * inv * lane.z1 + 2 * inv * t * lane.cz + t * t * lane.z2 - meanZ,
      baseY: isDense ? -10.5 - rng() * 3.5 : -6.5 - rng() * 2.5, height: isDense ? 19.0 + rng() * 11.5 : 12.0 + rng() * 7.0,
      baseR: clamp(lane.width * (0.48 + rng() * 0.34), 2.8, worldR * 0.10),
      leanX: Math.cos(leanAng) * (3.2 + rng() * 4.5), leanZ: Math.sin(leanAng) * (3.2 + rng() * 4.5), opacity: lane.opacity,
    };
  });

  const lightAz = (p.seed & 255) * (TAU / 256), lxRaw = Math.cos(lightAz) * 0.62, lyRaw = 0.72, lzRaw = Math.sin(lightAz) * 0.62;
  const invL = 1.0 / Math.hypot(lxRaw, lyRaw, lzRaw), lightX = lxRaw * invL, lightY = lyRaw * invL, lightZ = lzRaw * invL;
  const gasEnd = Math.floor(n * (isDense ? 0.56 : 0.64)), dustEnd = Math.floor(n * (isDense ? 0.82 : 0.86));
  const maxR = worldR * 0.80, seedShift = (p.seed & 4095) * 0.037;

  // 1) Deep translucent swirling 3D curl-noise H-II emission curtains & shock ribbons (opacity 0.08–0.30).
  for (let i = 0; i < gasEnd; i++) {
    const blob = blobs[i % blobs.length], isRibbon = (i % 5) < 3;
    let lx: number, ly: number, lz: number, ax: number, ay: number, az: number, sx: number, sy: number, sz: number, rt: number;
    if (isRibbon) {
      const strand = (Math.floor(i / blobs.length) % 8) / 8, t = rng();
      const swirl = strand * TAU + seedShift * 0.3 + t * 2.4 + Math.sin(t * 5.8 + strand * 7.0) * 0.48;
      const rad = (0.12 + t * 0.82) * (0.76 + 0.32 * Math.sin(t * Math.PI));
      lx = Math.cos(swirl) * rad * blob.rx + gauss(rng) * blob.rx * 0.06; lz = Math.sin(swirl) * rad * blob.rz + gauss(rng) * blob.rz * 0.06;
      ly = (t - 0.5) * (isDense ? 28 : 19) + Math.sin(swirl * 2.0) * 4.2 + gauss(rng) * 1.8;
      ax = -Math.sin(swirl); ay = 0.48; az = Math.cos(swirl);
      sx = (0.32 + rng() * 0.38) * dScale; sy = (0.10 + rng() * 0.12) * dScale; sz = (0.08 + rng() * 0.10) * dScale; rt = clamp(rad * 0.92, 0, 1);
    } else {
      const ang = rng() * TAU, rad = Math.sqrt(rng()) * 0.98;
      lx = Math.cos(ang) * rad * blob.rx; lz = Math.sin(ang) * rad * blob.rz; ly = clamp(gauss(rng) * (isDense ? 8.2 : 6.2), -19, 19);
      ax = -Math.sin(ang); ay = (rng() - 0.5) * 0.4; az = Math.cos(ang);
      sx = (0.42 + rng() * 0.42) * dScale; sy = (0.18 + rng() * 0.16) * dScale; sz = (0.13 + rng() * 0.13) * dScale; rt = clamp(rad, 0, 1);
    }
    const rawX = blob.cx + lx * blob.cosR - lz * blob.sinR - meanX, rawZ = blob.cz + lx * blob.sinR + lz * blob.cosR - meanZ;
    sampleCurl3(rawX * 0.045, ly * 0.065, rawZ * 0.045, seedShift);
    clampInsideHex(rawX + cOut[0] * 4.8, rawZ + cOut[2] * 4.8, maxR);
    setMix(blob.core, blob.mid, rt * 0.82 + (1 - cOut[3]) * 0.25);
    const op = clamp((isRibbon ? 0.11 : 0.08) + cOut[3] * (isRibbon ? 0.19 : 0.13) * blob.opacity, 0.08, 0.30);
    writeSplat(d, i, hexOut[0], ly + cOut[1] * 3.4, hexOut[1], sx, sy, sz, ax + cOut[0] * 0.8, ay + cOut[1] * 0.65, az + cOut[2] * 0.8, rng() * TAU, op);
  }

  // 2) Pillars-of-Creation dark Bok globule absorption dust trunks + lanes (#070407, 0.35–0.72).
  for (let i = gasEnd; i < dustEnd; i++) {
    const idx = i - gasEnd, isTrunk = (idx % 10) < 6;
    let px: number, py: number, pz: number, ax: number, ay: number, az: number, sx: number, sy: number, sz: number, op: number;
    if (isTrunk) {
      const pil = pillars[idx % pillars.length], h = Math.pow(rng(), 0.88), phi = rng() * TAU;
      const rEnv = pil.baseR * Math.max(0.24, 1.12 - 0.68 * h + Math.exp(-Math.pow((h - 0.88) / 0.13, 2)) * 0.28), rFill = rEnv * Math.pow(rng(), 0.45);
      px = pil.bx + pil.leanX * h + Math.sin(h * 5.2 + idx * 0.01) * 1.4 + Math.cos(phi) * rFill;
      py = pil.baseY + h * pil.height;
      pz = pil.bz + pil.leanZ * h + Math.cos(h * 4.7) * 1.4 + Math.sin(phi) * rFill;
      sampleCurl3(px * 0.06, py * 0.07, pz * 0.06, seedShift);
      clampInsideHex(px + cOut[0] * 1.45, pz + cOut[2] * 1.45, maxR);
      px = hexOut[0]; pz = hexOut[1]; py += cOut[1] * 1.15;
      ax = pil.leanX * 0.08 + cOut[0] * 0.55; ay = 1.0 + cOut[1] * 0.4; az = pil.leanZ * 0.08 + cOut[2] * 0.55;
      sx = (0.24 + rng() * 0.28) * dScale; sy = (0.15 + rng() * 0.15) * dScale; sz = (0.13 + rng() * 0.14) * dScale;
      op = clamp(0.48 + (0.18 * (1 - rFill / Math.max(0.5, rEnv)) + rng() * 0.14) * pil.opacity, 0.38, 0.72);
    } else {
      const lane = lanes[idx % lanes.length], t = rng(), inv = 1 - t;
      const bx = inv * inv * lane.x1 + 2 * inv * t * lane.cx + t * t * lane.x2, bz = inv * inv * lane.z1 + 2 * inv * t * lane.cz + t * t * lane.z2;
      const tx = 2 * inv * (lane.cx - lane.x1) + 2 * t * (lane.x2 - lane.cx), tz = 2 * inv * (lane.cz - lane.z1) + 2 * t * (lane.z2 - lane.cz);
      const tLen = Math.hypot(tx, tz) || 1, lat = gauss(rng) * lane.width * 0.65 + Math.sin(t * 9.5 + seedShift) * lane.width * 0.22;
      clampInsideHex(bx + (-tz / tLen) * lat - meanX, bz + (tx / tLen) * lat - meanZ, maxR);
      px = hexOut[0]; pz = hexOut[1]; py = clamp(gauss(rng) * 3.8 + Math.sin(t * 6.0) * 2.2, -10, 10);
      ax = tx / tLen; ay = (rng() - 0.5) * 0.35; az = tz / tLen;
      sx = (0.30 + rng() * 0.34) * dScale; sy = (0.11 + rng() * 0.12) * dScale; sz = (0.10 + rng() * 0.10) * dScale;
      op = clamp(0.38 + rng() * 0.24 * lane.opacity, 0.35, 0.72);
    }
    const sh = 0.78 + rng() * 0.44;
    setRgb(BOK[0] * sh, BOK[1] * sh, BOK[2] * sh);
    writeSplat(d, i, px, py, pz, sx, sy, sz, ax, ay, az, rng() * TAU, op);
  }

  // 3) Luminous star-facing cyan (crown) & gold (flank) photo-evaporation ionization rims.
  for (let i = dustEnd; i < n; i++) {
    const idx = i - dustEnd, pil = pillars[idx % pillars.length], h = Math.pow(rng(), 0.78), isCrown = h > 0.82;
    const rEnv = pil.baseR * Math.max(0.24, 1.12 - 0.68 * h + Math.exp(-Math.pow((h - 0.88) / 0.13, 2)) * 0.28);
    const phi = lightAz + gauss(rng) * 0.78, rimRad = rEnv * (1.02 + rng() * 0.16);
    const rawX = pil.bx + pil.leanX * h + Math.sin(h * 5.2 + idx * 0.01) * 1.4 + Math.cos(phi) * rimRad + (isCrown ? lightX * rng() * 1.2 : 0);
    const rawZ = pil.bz + pil.leanZ * h + Math.cos(h * 4.7) * 1.4 + Math.sin(phi) * rimRad + (isCrown ? lightZ * rng() * 1.2 : 0);
    const rawY = pil.baseY + h * pil.height + (isCrown ? lightY * rng() * 1.4 : 0);
    sampleCurl3(rawX * 0.06, rawY * 0.07, rawZ * 0.06, seedShift);
    clampInsideHex(rawX + cOut[0] * 1.35, rawZ + cOut[2] * 1.35, maxR);
    const ax = -Math.sin(phi) * 0.65 + lightX * 0.45 + cOut[0] * 0.5, ay = 0.62 + lightY * 0.35 + cOut[1] * 0.4, az = Math.cos(phi) * 0.65 + lightZ * 0.45 + cOut[2] * 0.5;
    const sx = (0.26 + rng() * 0.32) * dScale, sy = (0.07 + rng() * 0.09) * dScale, sz = (0.06 + rng() * 0.08) * dScale;
    const goldMix = clamp(1.12 - h * 1.28 + (1.0 - Math.max(0, Math.cos(phi - lightAz))) * 0.35 + (rng() - 0.5) * 0.28, 0, 1);
    setMix(RIM_CYAN, RIM_GOLD, goldMix);
    const op = clamp(0.16 + (isCrown ? 0.10 : 0.05) + cOut[3] * 0.08, 0.14, 0.32);
    writeSplat(d, i, hexOut[0], rawY + cOut[1] * 1.0, hexOut[1], sx, sy, sz, ax, ay, az, rng() * TAU, op);
  }
  return d;
}

/** Pure entry point for generating volumetric 3DGS nebula splat buffers. */
export function buildNebulaSplatData(params: GslNebulaWorkerParams): Required<ProceduralSplatData> {
  return params.mode === 'planetary' ? buildPlanetaryNebula(params) : buildSectorNebula(params);
}

const isDedicatedWorker = typeof self !== 'undefined' && typeof (self as unknown as { document?: unknown }).document === 'undefined' && typeof (self as unknown as { postMessage?: unknown }).postMessage === 'function';
if (isDedicatedWorker) {
  const scope = self as unknown as { postMessage: (msg: unknown, transfer?: Transferable[]) => void; onmessage: ((ev: MessageEvent<GslNebulaWorkerParams>) => void) | null };
  scope.onmessage = (ev: MessageEvent<GslNebulaWorkerParams>) => {
    try {
      const data = buildNebulaSplatData(ev.data);
      scope.postMessage(data, [data.centers.buffer, data.scales.buffer, data.colors.buffer, data.quaternions.buffer, data.opacities.buffer]);
    } catch (err) { scope.postMessage(err instanceof Error ? err : new Error(String(err))); }
  };
}
