/**
 * Zook Astro — 4-Scale Volumetric JWST / Hubble 3DGS Nebula Web Worker
 *
 * Dedicated module Web Worker for `gaussian-splat-lite` `ProceduralSplats` (Apache-2.0 patterns).
 * High-FPS 4-Scale Volumetric Stack across all 5 morphologies (`ring`, `bipolar`, `cats-eye`, `crab-snr`, `sector`):
 *  1.2% broad atmospheric body (`0.036–0.076 R`) | 35.8% billowing mid cloud banks (`0.008–0.0195 R`)
 *  52.0% crisp JWST S-II/O-III shock filaments, rims & knots (`0.0028–0.0084 R`) | 9.5% wispy ragged dust (`#1a0d12` + `#070407`) | 1.5% pinpoint OB stars.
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
const OIII: Rgb = [0.08, 0.86, 0.96], HALPHA: Rgb = [0.95, 0.16, 0.46], SII: Rgb = [0.99, 0.72, 0.16];
const VIOLET: Rgb = [0.46, 0.18, 0.78], INDIGO: Rgb = [0.20, 0.18, 0.62], TEAL_DEEP: Rgb = [0.08, 0.54, 0.68];
const RIM_CYAN: Rgb = [0.18, 0.92, 1.0], RIM_GOLD: Rgb = [1.0, 0.76, 0.18];
const SMOKY: Rgb = [0.102, 0.051, 0.071], BOK: Rgb = [0.027, 0.016, 0.027];
const STAR_WHITE: Rgb = [0.94, 0.98, 1.0], STAR_CYAN: Rgb = [0.72, 0.96, 1.0], STAR_GOLD: Rgb = [1.0, 0.89, 0.56];
const fOut = new Float64Array(5), pOut = new Float64Array(3), rgbOut = new Float64Array(3), hexOut = new Float64Array(2), dFac = new Float64Array(4);

const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);
const gauss = (rng: () => number) => ((rng() + rng() + rng()) / 3 - 0.5) * 3.4641;
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
function hexToRgb01(hex: string, fb: Rgb): [number, number, number] {
  const clean = typeof hex === 'string' ? hex.trim().replace(/^#/, '') : '', num = clean.length === 6 ? parseInt(clean, 16) : NaN;
  return Number.isFinite(num) ? [((num >> 16) & 255) / 255, ((num >> 8) & 255) / 255, (num & 255) / 255] : [fb[0], fb[1], fb[2]];
}
function liftEmission(c: Rgb, boost = 1.0): [number, number, number] {
  let r = clamp(c[0] * boost, 0, 1), g = clamp(c[1] * boost, 0, 1), b = clamp(c[2] * boost, 0, 1);
  const luma = r * 0.299 + g * 0.587 + b * 0.114;
  if (luma < 0.18) { const k = (0.18 - luma) / Math.max(0.08, luma + 0.18); r = clamp(r + 0.15 * k, 0, 1); g = clamp(g + 0.16 * k, 0, 1); b = clamp(b + 0.22 * k, 0, 1); }
  return [r, g, b];
}
const blendBand = (a: Rgb, b: Rgb, w: number): [number, number, number] => [clamp(a[0] * (1 - w) + b[0] * w, 0, 1), clamp(a[1] * (1 - w) + b[1] * w, 0, 1), clamp(a[2] * (1 - w) + b[2] * w, 0, 1)];
const setRgb = (r: number, g: number, b: number) => { rgbOut[0] = r; rgbOut[1] = g; rgbOut[2] = b; };
const setMix = (a: Rgb, b: Rgb, t: number) => { const k = clamp(t, 0, 1); rgbOut[0] = a[0] + (b[0] - a[0]) * k; rgbOut[1] = a[1] + (b[1] - a[1]) * k; rgbOut[2] = a[2] + (b[2] - a[2]) * k; };
const setMix3 = (a: Rgb, b: Rgb, c: Rgb, t1: number, t2: number) => {
  const k1 = clamp(t1, 0, 1), k2 = clamp(t2, 0, 1), m0 = a[0] + (b[0] - a[0]) * k1, m1 = a[1] + (b[1] - a[1]) * k1, m2 = a[2] + (b[2] - a[2]) * k1;
  rgbOut[0] = m0 + (c[0] - m0) * k2; rgbOut[1] = m1 + (c[1] - m1) * k2; rgbOut[2] = m2 + (c[2] - m2) * k2;
};
function hash3(ix: number, iy: number, iz: number): number {
  let h = (Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(iz, 2147483647)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
function noise3(x: number, y: number, z: number): number {
  const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z), fx = x - ix, fy = y - iy, fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy), uz = fz * fz * (3 - 2 * fz);
  const x00 = hash3(ix, iy, iz) + (hash3(ix + 1, iy, iz) - hash3(ix, iy, iz)) * ux, x10 = hash3(ix, iy + 1, iz) + (hash3(ix + 1, iy + 1, iz) - hash3(ix, iy + 1, iz)) * ux;
  const x01 = hash3(ix, iy, iz + 1) + (hash3(ix + 1, iy, iz + 1) - hash3(ix, iy, iz + 1)) * ux, x11 = hash3(ix, iy + 1, iz + 1) + (hash3(ix + 1, iy + 1, iz + 1) - hash3(ix, iy + 1, iz + 1)) * ux;
  const y0 = x00 + (x10 - x00) * uy; return y0 + (x01 + (x11 - x01) * uy - y0) * uz;
}
/** 3-octave divergence-free curl (`fOut[0..2]`), domain-warped 3D FBM (`fOut[3]`), ridged shock (`fOut[4]`). */
function sampleCloudField3(x: number, y: number, z: number, seedOff: number): void {
  const s1 = seedOff, s2 = seedOff * 1.73 + 2.1, s3 = seedOff * 2.41 - 1.3;
  const cx1 = Math.sin(y * 1.32 + s1) - Math.cos(z * 1.18 - s2), cy1 = Math.sin(z * 1.24 + s2) - Math.cos(x * 1.28 + s3), cz1 = Math.sin(x * 1.16 - s3) - Math.cos(y * 1.26 + s1);
  const x2 = x * 2.12 + cy1 * 0.42, y2 = y * 2.12 + cz1 * 0.42, z2 = z * 2.12 + cx1 * 0.42;
  const cx2 = Math.sin(y2 * 1.38 - s2) - Math.cos(z2 * 1.22 + s3), cy2 = Math.sin(z2 * 1.30 - s3) - Math.cos(x2 * 1.34 + s1), cz2 = Math.sin(x2 * 1.26 + s1) - Math.cos(y2 * 1.36 - s2);
  const x3 = x * 4.25 + 1.7, y3 = y * 4.25 - 2.3, z3 = z * 4.25 + 0.9;
  fOut[0] = cx1 * 0.54 + cx2 * 0.31 + (Math.sin(y3 + s3) - Math.cos(z3 - s1)) * 0.15;
  fOut[1] = cy1 * 0.54 + cy2 * 0.31 + (Math.sin(z3 + s1) - Math.cos(x3 + s2)) * 0.15;
  fOut[2] = cz1 * 0.54 + cz2 * 0.31 + (Math.sin(x3 - s2) - Math.cos(y3 + s3)) * 0.15;
  const wx = x * 0.92 + fOut[0] * 0.44, wy = y * 0.92 + fOut[1] * 0.44, wz = z * 0.92 + fOut[2] * 0.44;
  const n1 = noise3(wx + s1, wy - s2, wz + s3), n2 = noise3(wx * 2.08 + s1 + 3.7, wy * 2.08 - s2 - 2.1, wz * 2.08 + s3 + 1.9), n3 = noise3(wx * 4.35 - s2 + 1.3, wy * 4.35 + s3 - 4.2, wz * 4.35 - s1 + 2.7);
  fOut[3] = n1 * 0.52 + n2 * 0.32 + n3 * 0.16;
  const r2 = 1.0 - Math.abs(n2 * 2.0 - 1.0), r3 = 1.0 - Math.abs(n3 * 2.0 - 1.0);
  fOut[4] = r2 * r2 * 0.62 + r3 * r3 * 0.38;
}
function curlWarp(x: number, y: number, z: number, invR: number, freq: number, wXZ: number, wY: number, seedOff: number): void {
  sampleCloudField3(x * invR * freq, y * invR * freq, z * invR * freq, seedOff);
  pOut[0] = x + fOut[0] * wXZ; pOut[1] = y + fOut[1] * wY; pOut[2] = z + fOut[2] * wXZ;
}
function alignAxisQuat(dx: number, dy: number, dz: number, roll: number, out: Float32Array<ArrayBuffer>, offset: number): void {
  const len = Math.hypot(dx, dy, dz), tx = len > 1e-6 ? dx / len : 1, ty = len > 1e-6 ? dy / len : 0, tz = len > 1e-6 ? dz / len : 0;
  const ux = Math.abs(ty) > 0.88 ? 1 : 0, uy = Math.abs(ty) > 0.88 ? 0 : 1;
  let b0x = uy * tz, b0y = -ux * tz, b0z = ux * ty - uy * tx;
  const invB = 1.0 / (Math.hypot(b0x, b0y, b0z) || 1.0); b0x *= invB; b0y *= invB; b0z *= invB;
  const n0x = ty * b0z - tz * b0y, n0y = tz * b0x - tx * b0z, n0z = tx * b0y - ty * b0x, c = Math.cos(roll), s = Math.sin(roll);
  const bx = b0x * c + n0x * s, by = b0y * c + n0y * s, bz = b0z * c + n0z * s, nx = n0x * c - b0x * s, ny = n0y * c - b0y * s, nz = n0z * c - b0z * s, trace = tx + by + nz;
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
  colors: new Float32Array(new ArrayBuffer(n * 12)), quaternions: new Float32Array(new ArrayBuffer(n * 16)), opacities: new Float32Array(new ArrayBuffer(n * 4)),
});
function computeDensityFactors(n: number): void {
  const r = 800_000 / Math.max(40_000, n);
  dFac[0] = clamp(Math.pow(r, 0.10), 0.92, 1.15); dFac[1] = clamp(Math.pow(r, 0.15), 0.92, 1.24);
  dFac[2] = clamp(Math.pow(r, 0.20), 0.90, 1.35); dFac[3] = clamp(Math.pow(r, 0.12), 0.94, 1.20);
}
function writeSplat(d: Required<ProceduralSplatData>, idx: number, px: number, py: number, pz: number, sx: number, sy: number, sz: number, ax: number, ay: number, az: number, roll: number, opacity: number): void {
  const i3 = idx * 3;
  d.centers[i3] = px; d.centers[i3 + 1] = py; d.centers[i3 + 2] = pz;
  d.scales[i3] = Math.max(0.008, sx); d.scales[i3 + 1] = Math.max(0.008, sy); d.scales[i3 + 2] = Math.max(0.008, sz);
  d.colors[i3] = clamp(rgbOut[0], 0, 1); d.colors[i3 + 1] = clamp(rgbOut[1], 0, 1); d.colors[i3 + 2] = clamp(rgbOut[2], 0, 1);
  alignAxisQuat(ax, ay, az, roll, d.quaternions, idx * 4);
  d.opacities[idx] = clamp(opacity, 0.01, 0.95);
}
function writeEmissionTier(d: Required<ProceduralSplatData>, idx: number, tier: number, px: number, py: number, pz: number, ax: number, ay: number, az: number, R: number, opMod: number, rng: () => number): void {
  let sx: number, sy: number, sz: number, op: number;
  if (tier === 0) { sx = R * (0.036 + rng() * 0.040) * dFac[0]; sy = sx / (1.05 + rng() * 0.65); sz = sy * (0.72 + rng() * 0.24); op = clamp(0.012 + (fOut[3] * 0.012 + rng() * 0.004) * opMod, 0.012, 0.028); }
  else if (tier === 1) { sx = R * (0.0080 + rng() * 0.0115) * dFac[1]; sy = sx / (1.30 + rng() * 1.05); sz = sy * (0.62 + rng() * 0.26); op = clamp(0.028 + (fOut[3] * 0.030 + fOut[4] * 0.028) * opMod, 0.028, 0.088); }
  else { sx = R * (0.0028 + rng() * 0.0056) * dFac[2]; sy = sx / (1.85 + rng() * 1.65); sz = sy * (0.58 + rng() * 0.26); op = clamp(0.065 + (fOut[4] * 0.075 + rng() * 0.025) * opMod, 0.065, 0.165); }
  writeSplat(d, idx, px, py, pz, sx, sy, sz, ax, ay, az, rng() * TAU, op);
}
function writeDustTier(d: Required<ProceduralSplatData>, idx: number, isSmoky: boolean, px: number, py: number, pz: number, ax: number, ay: number, az: number, R: number, opMod: number, rng: () => number): void {
  const sx = R * (isSmoky ? (0.010 + rng() * 0.009) * dFac[1] : (0.0055 + rng() * 0.0055) * dFac[2]);
  const sy = sx / (isSmoky ? 1.55 + rng() * 1.10 : 1.75 + rng() * 1.35), sz = sy * (0.58 + rng() * 0.26);
  let op: number;
  if (isSmoky) { const sh = 0.88 + rng() * 0.24; setRgb(SMOKY[0] * sh, SMOKY[1] * sh, SMOKY[2] * sh); op = clamp(0.08 + rng() * 0.09 * opMod, 0.08, 0.17); }
  else { const sh = 0.78 + rng() * 0.42; setRgb(BOK[0] * sh, BOK[1] * sh, BOK[2] * sh); op = clamp(0.18 + (0.06 + rng() * 0.12) * opMod, 0.18, 0.36); }
  writeSplat(d, idx, px, py, pz, sx, sy, sz, ax, ay, az, rng() * TAU, op);
}
function writeStarSplat(d: Required<ProceduralSplatData>, idx: number, sx0: number, sy0: number, sz0: number, tint: number, R: number, isCore: boolean, rng: () => number): void {
  const jit = R * (isCore ? 0.0003 : 0.0014), rad = R * (isCore ? 0.0008 + rng() * 0.0008 : 0.0016 + rng() * 0.0018) * dFac[3];
  if (isCore) setMix(STAR_WHITE, tint < 0.55 ? STAR_CYAN : STAR_GOLD, rng() * 0.35);
  else setMix(tint < 0.55 ? STAR_CYAN : STAR_GOLD, STAR_WHITE, 0.28);
  writeSplat(d, idx, sx0 + gauss(rng) * jit, sy0 + gauss(rng) * jit, sz0 + gauss(rng) * jit, rad, rad, rad, 1, 0, 0, rng() * TAU, isCore ? 0.54 + rng() * 0.34 : 0.11 + rng() * 0.13);
}

function buildPlanetaryNebula(p: GslPlanetaryNebulaParams): Required<ProceduralSplatData> {
  const n = Math.max(0, Math.floor(p.count)), d = allocBuffers(n);
  if (n === 0) return d;
  const R = Number.isFinite(p.radius) && p.radius > 1 ? p.radius : 620, invR = 1.0 / R;
  const rng = mulberry32((p.seed ^ 0x6c8e9cf5) >>> 0), seedOff = (p.seed & 1023) * 0.073;
  computeDensityFactors(n);
  const oiii = blendBand(liftEmission(hexToRgb01(p.innerColorHex, OIII), 1.06), OIII, 0.42);
  const halpha = blendBand(liftEmission(hexToRgb01(p.outerColorHex, HALPHA), 1.06), HALPHA, 0.40);
  const sii = blendBand(liftEmission(hexToRgb01(p.accentColorHex, SII), 1.08), SII, 0.46), fineGold = blendBand(sii, RIM_GOLD, 0.65);
  const haloViolet = blendBand(halpha, VIOLET, 0.56), haloIndigo = blendBand(oiii, INDIGO, 0.64), cavTeal = blendBand(oiii, TEAL_DEEP, 0.34);
  const bankN = 32, banks = new Float32Array(bankN * 4), pillarN = 16, pil = new Float32Array(pillarN * 4);
  for (let k = 0; k < bankN; k++) { banks[k * 4] = (k / bankN) * TAU + (rng() - 0.5) * 0.24; banks[k * 4 + 1] = (k & 1) === 0 ? 1 : -1; banks[k * 4 + 2] = 0.16 + ((k * 0.31 + rng() * 0.14) % 0.82); banks[k * 4 + 3] = 0.72 + rng() * 0.52; }
  for (let k = 0; k < pillarN; k++) { pil[k * 4] = (k / pillarN) * TAU + (rng() - 0.5) * 0.26; pil[k * 4 + 1] = gauss(rng) * 0.28; pil[k * 4 + 2] = 0.18 + rng() * 0.24; pil[k * 4 + 3] = rng() * TAU; }
  const knotN = 96, knotPhi = new Float32Array(knotN), knotLat = new Float32Array(knotN);
  for (let k = 0; k < knotN; k++) { knotPhi[k] = (k / knotN) * TAU + (rng() - 0.5) * 0.06; knotLat[k] = gauss(rng) * 0.28; }
  const starN = clamp(Math.round(Math.sqrt(n) * 0.55), 36, 480), stars = new Float32Array(starN * 4);
  for (let s = 0; s < starN; s++) {
    const th = rng() * TAU, cz = rng() * 2 - 1, sxy = Math.sqrt(Math.max(0, 1 - cz * cz));
    let sr = R * (0.14 + Math.pow(rng(), 0.72) * 0.86), sy = cz * sr;
    if (p.morphology === 'bipolar') { const sign = (s & 1) === 0 ? 1 : -1, inCav = s % 3 === 0; sr = R * (inCav ? 0.08 + rng() * 0.28 : 0.16 + rng() * 0.56); sy = sign * R * (inCav ? 0.05 + rng() * 0.34 : 0.24 + rng() * 0.94); }
    else if (p.morphology === 'ring') { sr = R * (s % 3 === 0 ? 0.12 + rng() * 0.42 : 0.54 + rng() * 0.44); sy = gauss(rng) * R * 0.28; }
    const pr = p.morphology === 'ring' || p.morphology === 'bipolar' ? sr : sxy * sr;
    stars[s * 4] = Math.cos(th) * pr; stars[s * 4 + 1] = sy; stars[s * 4 + 2] = Math.sin(th) * pr; stars[s * 4 + 3] = rng();
  }

  for (let i = 0; i < n; i++) {
    const u = i / n;
    if (u >= 0.985) { const s = i % starN; writeStarSplat(d, i, stars[s * 4], stars[s * 4 + 1], stars[s * 4 + 2], stars[s * 4 + 3], R, rng() < 0.36, rng); continue; }
    const tier = u < 0.012 ? 0 : u < 0.370 ? 1 : u < 0.890 ? 2 : 3;
    const tu = tier === 0 ? u / 0.012 : tier === 1 ? (u - 0.012) / 0.358 : tier === 2 ? (u - 0.370) / 0.520 : (u - 0.890) / 0.095;
    const isSmoky = tier === 3 && rng() < 0.60;
    let ax = 1, ay = 0, az = 0, opMod = 1.0;

    if (p.morphology === 'bipolar') {
      // Butterfly / Carina-style billowing twin hourglass gas clouds (zero corkscrew helices).
      if (tier < 3) {
        const isCav = (tier === 0 && tu < 0.26) || (tier === 1 && tu < 0.18), isWaistRim = tier === 2 && tu < 0.22;
        const isBow = !isCav && !isWaistRim && ((tier === 0 && tu > 0.78) || (tier === 1 && tu > 0.72) || (tier === 2 && tu > 0.74));
        const sign = (i & 1) === 0 ? 1 : -1;
        if (isCav) {
          const th = rng() * TAU, cz = rng() * 2 - 1, sxy = Math.sqrt(Math.max(0, 1 - cz * cz)), rad = R * (0.08 + Math.pow(rng(), 0.75) * 0.34);
          curlWarp(sxy * Math.cos(th) * rad, cz * rad * 1.18, sxy * Math.sin(th) * rad, invR, 2.1, R * 0.065, R * 0.065, seedOff);
          ax = -Math.sin(th) + fOut[0] * 0.6; ay = 0.35 + fOut[1] * 0.6; az = Math.cos(th) + fOut[2] * 0.6;
          setMix3(cavTeal, oiii, haloIndigo, fOut[3], rng() * 0.38);
        } else if (isWaistRim) {
          const phi = rng() * TAU, rad = R * (0.24 + rng() * 0.22) + Math.sin(phi * 4.0 + seedOff) * R * 0.04;
          curlWarp(Math.cos(phi) * rad, sign * R * (0.09 + rng() * 0.16) + Math.sin(phi * 3.0 + seedOff) * R * 0.03, Math.sin(phi) * rad, invR, 2.8, R * 0.032, R * 0.026, seedOff);
          ax = -Math.sin(phi) + fOut[0] * 0.55; ay = sign * 0.35 + fOut[1] * 0.45; az = Math.cos(phi) + fOut[2] * 0.55;
          setMix(RIM_GOLD, RIM_CYAN, rng() < 0.35 ? 0.85 : 0.15);
        } else if (isBow) {
          const phi = rng() * TAU, s = Math.pow(rng(), 0.74), rad = R * (0.14 + s * 0.66) * (1.0 + 0.22 * Math.sin(phi * 3.0 + sign * 1.4 + seedOff) + 0.12 * Math.cos(phi * 5.0 - seedOff)) + gauss(rng) * R * 0.06;
          curlWarp(Math.cos(phi) * rad, sign * R * (1.28 - s * s * 0.36 + gauss(rng) * 0.075), Math.sin(phi) * rad, invR, 1.85, R * 0.11, R * 0.085, seedOff);
          ax = Math.cos(phi) * 0.7 + fOut[0] * 0.8; ay = -sign * s * 0.6 + fOut[1] * 0.6; az = Math.sin(phi) * 0.7 + fOut[2] * 0.8;
          if (tier === 2) setMix(fineGold, RIM_CYAN, fOut[4] > 0.55 ? 0.16 : 0.80); else setMix3(halpha, haloViolet, sii, s * 0.85, fOut[4] * 0.52);
        } else {
          const b = i % bankN, bSign = banks[b * 4 + 1], t = clamp(banks[b * 4 + 2] + gauss(rng) * (tier === 0 ? 0.20 : 0.14), 0.04, 1.02);
          const phi = banks[b * 4] + gauss(rng) * (tier === 0 ? 0.42 : 0.30);
          const wingEnv = 0.20 + 0.68 * Math.pow(Math.sin(t * Math.PI * 0.84), 0.60) * (1.0 + 0.22 * Math.cos(phi * 2.0 + seedOff) + 0.14 * Math.sin(phi * 3.0 - bSign * t * 2.1));
          const fill = tier === 0 ? 0.38 + Math.pow(rng(), 0.58) * 0.66 : tier === 1 ? 0.58 + Math.pow(rng(), 0.68) * 0.46 : 0.72 + rng() * 0.30;
          const rWing = R * wingEnv * fill * (0.86 + banks[b * 4 + 3] * 0.16), w = R * (tier === 0 ? 0.115 : tier === 1 ? 0.085 : 0.055);
          curlWarp(Math.cos(phi) * rWing, bSign * R * (0.14 + t * 1.04) + gauss(rng) * R * (tier === 0 ? 0.075 : 0.045), Math.sin(phi) * rWing, invR, 2.0, w, w * 0.85, seedOff);
          ax = Math.cos(phi) * 0.38 - Math.sin(phi) * 0.42 + fOut[0] * 0.85; ay = bSign * 0.68 + fOut[1] * 0.65; az = Math.sin(phi) * 0.38 + Math.cos(phi) * 0.42 + fOut[2] * 0.85;
          if (tier === 0) setMix3(cavTeal, halpha, t > 0.52 ? haloViolet : haloIndigo, clamp(t * 1.1, 0, 1), clamp(0.32 + (1 - fOut[3]) * 0.55, 0, 0.88));
          else if (tier === 1) setMix3(oiii, halpha, sii, clamp(t * 1.12, 0, 1), clamp(fOut[4] * 0.78, 0, 0.85));
          else setMix(fineGold, RIM_CYAN, rng() < 0.36 || t < 0.34 ? 0.82 : 0.12);
        }
      } else {
        let rx: number, ry: number, rz: number, phi: number;
        if (tu > 0.62) {
          const k = i % pillarN, h = Math.pow(rng(), 0.85), sign = (k & 1) === 0 ? 1 : -1;
          phi = pil[k * 4];
          if (Math.sin(phi * 5.0 + seedOff) < -0.12) phi += 0.628;
          const rf = R * (0.040 + 0.028 * (1 - h)) * (isSmoky ? 1.45 : 0.90) * Math.pow(rng(), 0.5), a = rng() * TAU, baseR = R * (0.44 - h * 0.20);
          rx = Math.cos(phi) * baseR + Math.cos(a) * rf; ry = sign * R * (0.04 + h * 0.24) + gauss(rng) * R * 0.022; rz = Math.sin(phi) * baseR + Math.sin(a) * rf;
          ax = -Math.cos(phi) * 0.72; ay = sign * 0.58; az = -Math.sin(phi) * 0.72;
        } else {
          phi = rng() * TAU;
          if (Math.sin(phi * 5.0 + seedOff) < -0.12 && rng() < 0.86) phi += (rng() < 0.5 ? 1 : -1) * (0.54 + rng() * 0.20);
          const spokeMod = clamp(0.5 + 0.5 * Math.sin(phi * 5.0 + seedOff), 0.15, 1.0), radT = Math.pow(rng(), 0.72);
          const maj = R * (0.18 + radT * (isSmoky ? 0.38 : 0.30) * (0.65 + 0.50 * spokeMod) + Math.sin(phi * 9.0 + seedOff) * 0.03);
          rx = Math.cos(phi) * maj; ry = gauss(rng) * R * (isSmoky ? 0.095 : 0.058) * (0.55 + 0.60 * (1 - radT * 0.45)) + Math.sin(phi * 3.0 + seedOff) * R * 0.03; rz = Math.sin(phi) * maj;
          ax = Math.cos(phi) * 0.78 - Math.sin(phi) * 0.30; ay = gauss(rng) * 0.26; az = Math.sin(phi) * 0.78 + Math.cos(phi) * 0.30;
          opMod = 0.55 + 0.65 * spokeMod;
        }
        curlWarp(rx, ry, rz, invR, 2.8, R * 0.065, R * 0.065, seedOff);
        ax += fOut[0] * 0.65; ay += fOut[1] * 0.55; az += fOut[2] * 0.65;
      }
    } else if (p.morphology === 'ring') {
      // Lush JWST Ring / Helix Nebula: open translucent cavity + scalloped billowing torus + cometary knots.
      if (tier < 3) {
        if ((tier === 0 && tu < 0.14) || (tier === 1 && tu < 0.08)) {
          const th = rng() * TAU, cz = rng() * 2 - 1, sxy = Math.sqrt(Math.max(0, 1 - cz * cz)), rad = R * (0.12 + Math.pow(rng(), 0.78) * 0.34);
          curlWarp(sxy * Math.cos(th) * rad, cz * rad * 0.62, sxy * Math.sin(th) * rad, invR, 2.0, R * 0.045, R * 0.038, seedOff);
          ax = -Math.sin(th) + fOut[0] * 0.65; ay = fOut[1] * 0.55; az = Math.cos(th) + fOut[2] * 0.65;
          setMix3(cavTeal, oiii, haloIndigo, fOut[3], 0.26 + (1 - fOut[3]) * 0.38);
          opMod = 0.45;
        } else if (tier === 0 && tu > 0.78) {
          const th = rng() * TAU, cz = rng() * 2 - 1, sxy = Math.sqrt(Math.max(0, 1 - cz * cz)), rad = R * (0.94 + rng() * 0.36) * (1.0 + 0.14 * Math.sin(th * 6.0 + seedOff) + 0.09 * Math.cos(th * 11.0 - seedOff));
          curlWarp(sxy * Math.cos(th) * rad, cz * rad * 0.72, sxy * Math.sin(th) * rad, invR, 1.7, R * 0.09, R * 0.07, seedOff);
          ax = -Math.sin(th) + fOut[0] * 0.6; ay = 0.2 + fOut[1] * 0.5; az = Math.cos(th) + fOut[2] * 0.6;
          setMix(haloViolet, haloIndigo, 0.35 + fOut[3] * 0.45);
        } else if (tier === 2 && tu < 0.58) {
          const k = i % knotN, tail = Math.pow(rng(), 1.5), rad = R * (0.48 + tail * 0.46), phi = knotPhi[k] + (rng() - 0.5) * (0.012 + tail * 0.03), lat = knotLat[k] + (rng() - 0.5) * (0.016 + tail * 0.045), cl = Math.cos(lat);
          ax = Math.cos(phi) * cl; ay = Math.sin(lat); az = Math.sin(phi) * cl;
          curlWarp(ax * rad, ay * rad * 0.78, az * rad, invR, 2.5, R * 0.025, R * 0.022, seedOff);
          setMix(fineGold, tail < 0.14 ? STAR_GOLD : halpha, tail < 0.14 ? 0.55 : tail);
        } else {
          const phi = rng() * TAU, tubeAng = rng() * TAU, scallop = 1.0 + 0.09 * Math.sin(phi * 7.0 + seedOff) + 0.06 * Math.cos(phi * 13.0 - seedOff);
          const tubeR = R * (tier === 0 ? 0.14 + Math.pow(rng(), 0.65) * 0.24 : 0.07 + Math.pow(rng(), 0.72) * 0.22), ringR = R * 0.74 * scallop + Math.cos(tubeAng) * tubeR;
          const w = R * (tier === 0 ? 0.095 : tier === 1 ? 0.065 : 0.042);
          curlWarp(Math.cos(phi) * ringR, Math.sin(tubeAng) * tubeR * 0.78, Math.sin(phi) * ringR, invR, 2.1, w, w * 0.85, seedOff);
          ax = -Math.sin(phi) + fOut[0] * 0.75; ay = Math.cos(tubeAng) * 0.35 + fOut[1] * 0.6; az = Math.cos(phi) + fOut[2] * 0.75;
          const rt = clamp((Math.hypot(pOut[0], pOut[2]) - R * 0.48) / (R * 0.52), 0, 1);
          if (tier === 2) setMix(RIM_CYAN, fineGold, rt > 0.38 ? 0.78 : 0.18);
          else if (rt < 0.35) setMix(oiii, halpha, rt / 0.35);
          else setMix3(halpha, sii, haloViolet, (rt - 0.35) / 0.65, tier === 0 ? 0.42 : 0.16);
        }
      } else {
        const k = i % (pillarN * 2), phi = (k / (pillarN * 2)) * TAU + gauss(rng) * (isSmoky ? 0.11 : 0.07), rad = R * ((k & 1) === 0 ? 0.86 + rng() * 0.20 : 0.55 + rng() * 0.18);
        curlWarp(Math.cos(phi) * rad, gauss(rng) * R * (isSmoky ? 0.20 : 0.14), Math.sin(phi) * rad, invR, 2.5, R * 0.04, R * 0.032, seedOff);
        ax = -Math.sin(phi) + fOut[0] * 0.4; ay = 0.18 + fOut[1] * 0.3; az = Math.cos(phi) + fOut[2] * 0.4;
      }
    } else if (p.morphology === 'cats-eye') {
      // Lush Cat's Eye Nebula: crossed volumetric ellipsoid lobes + billowing outer shells + crisp cusp arcs.
      if (tier < 3) {
        if ((tier === 0 && tu > 0.66) || (tier === 1 && tu > 0.70)) {
          const sh = i % 5, th = rng() * TAU, cz = rng() * 2 - 1, sxy = Math.sqrt(Math.max(0, 1 - cz * cz)), rad = R * (0.82 + sh * 0.09 + gauss(rng) * 0.045);
          curlWarp(sxy * Math.cos(th) * rad, cz * rad * 0.92, sxy * Math.sin(th) * rad, invR, 1.9, R * 0.085, R * 0.085, seedOff);
          ax = -Math.sin(th) + fOut[0] * 0.65; ay = 0.22 + fOut[1] * 0.55; az = Math.cos(th) + fOut[2] * 0.65;
          setMix3(haloIndigo, haloViolet, halpha, sh / 4, fOut[3] * 0.55);
        } else if (tier === 2 && tu > 0.55) {
          const loop = i % 12, t = rng() * TAU, r = R * (0.50 + (loop / 12) * 0.42) + Math.sin(t * (2 + (loop % 3)) + loop) * R * 0.11;
          const lat = Math.cos(t * 2 + loop * 0.7) * 0.74 + gauss(rng) * 0.03, cl = Math.cos(lat);
          curlWarp(Math.cos(t) * cl * r, Math.sin(lat) * r, Math.sin(t) * cl * r, invR, 2.6, R * 0.032, R * 0.032, seedOff);
          ax = -Math.sin(t) * cl + fOut[0] * 0.55; ay = -Math.sin(t * 2 + loop * 0.7) * 0.55 + fOut[1] * 0.5; az = Math.cos(t) * cl + fOut[2] * 0.55;
          setMix(fineGold, RIM_CYAN, (loop % 3) === 0 ? 0.80 : 0.18);
        } else {
          const sh = i % 3, tilt = sh === 0 ? 0.64 : sh === 1 ? -0.66 : 0.16, yaw = sh * 1.047 + seedOff * 0.22;
          const th = rng() * TAU, cz = rng() * 2 - 1, sxy = Math.sqrt(Math.max(0, 1 - cz * cz));
          const fill = tier === 0 ? 0.34 + Math.pow(rng(), 0.55) * 0.72 : tier === 1 ? 0.62 + Math.pow(rng(), 0.65) * 0.42 : 0.84 + rng() * 0.20;
          const lx = sxy * Math.cos(th) * R * (0.48 + sh * 0.14) * fill, ly = cz * R * (0.76 + sh * 0.15) * fill, lz = sxy * Math.sin(th) * R * (0.44 + sh * 0.13) * fill;
          const ct = Math.cos(tilt), st = Math.sin(tilt), cy = Math.cos(yaw), syaw = Math.sin(yaw), rx1 = lx * ct - ly * st, w = R * (tier === 0 ? 0.095 : tier === 1 ? 0.068 : 0.038);
          curlWarp(rx1 * cy - lz * syaw, lx * st + ly * ct, rx1 * syaw + lz * cy, invR, 2.15, w, w, seedOff);
          ax = -Math.sin(th) * cy + fOut[0] * 0.72; ay = st + fOut[1] * 0.62; az = Math.cos(th) * cy + fOut[2] * 0.72;
          if (tier === 2) setMix(sh === 0 ? RIM_CYAN : fineGold, halpha, sh === 1 ? 0.40 : 0.14);
          else if (sh === 0) setMix(cavTeal, oiii, 0.35 + fOut[3] * 0.55);
          else if (sh === 1) setMix(halpha, haloViolet, tier === 0 ? 0.42 : 0.22);
          else setMix(sii, halpha, 0.30 + (1 - fOut[4]) * 0.45);
        }
      } else {
        const k = i % pillarN, th = pil[k * 4] + gauss(rng) * (isSmoky ? 0.22 : 0.14), lat = pil[k * 4 + 1] * 1.9 + gauss(rng) * 0.18, cl = Math.cos(lat), rad = R * (0.64 + (k % 3) * 0.14 + rng() * 0.12);
        curlWarp(Math.cos(th) * cl * rad, Math.sin(lat) * rad, Math.sin(th) * cl * rad, invR, 2.5, R * 0.04, R * 0.04, seedOff);
        ax = -Math.sin(th) + fOut[0] * 0.4; ay = fOut[1] * 0.4; az = Math.cos(th) + fOut[2] * 0.4;
      }
    } else {
      // 'crab-snr': Lush pulsar-wind synchrotron cloud volume + billowing Rayleigh-Taylor ejecta cage.
      if (tier < 3) {
        if ((tier === 0 && tu < 0.56) || (tier === 1 && tu < 0.30)) {
          const th = rng() * TAU, cz = rng() * 2 - 1, sxy = Math.sqrt(Math.max(0, 1 - cz * cz)), rad = R * (0.10 + Math.pow(rng(), 0.70) * 0.72);
          curlWarp(sxy * Math.cos(th) * rad * 1.18, cz * rad * 0.84, sxy * Math.sin(th) * rad, invR, 2.0, R * 0.085, R * 0.070, seedOff);
          ax = -Math.sin(th) + fOut[0] * 0.72; ay = 0.2 + fOut[1] * 0.6; az = Math.cos(th) + fOut[2] * 0.72;
          setMix3(oiii, haloIndigo, haloViolet, 0.28 + (rad * invR) * 0.52, (1 - fOut[3]) * 0.46);
        } else {
          const b = i % bankN, t = rng(), ang = banks[b * 4] + (t - 0.5) * 2.0 + Math.sin(t * 4.8 + b * 0.9) * 0.42;
          const lat = clamp((banks[b * 4 + 2] - 0.5) * 2.2 + Math.cos(t * 4.1 + b * 1.3) * 0.55 + gauss(rng) * (tier === 0 ? 0.24 : 0.14), -1.42, 1.42), cl = Math.cos(lat);
          const rad = R * (tier === 0 ? 0.62 + rng() * 0.54 : 0.54 + 0.52 * Math.pow(Math.sin(t * Math.PI), 0.45) + gauss(rng) * 0.06), w = R * (tier === 0 ? 0.10 : tier === 1 ? 0.072 : 0.046);
          curlWarp(Math.cos(ang) * cl * rad * 1.18, Math.sin(lat) * rad * 0.88, Math.sin(ang) * cl * rad, invR, 2.2, w, w * 0.9, seedOff);
          ax = -Math.sin(ang) * cl + fOut[0] * 0.75; ay = -Math.sin(t * 4.1 + b) * 0.55 + fOut[1] * 0.65; az = Math.cos(ang) * cl + fOut[2] * 0.75;
          const m = b % 3;
          if (tier === 2) setMix(m === 0 ? fineGold : m === 1 ? RIM_CYAN : halpha, m === 2 ? fineGold : halpha, t * 0.65);
          else if (m === 0) setMix3(halpha, sii, haloViolet, t, tier === 0 ? 0.48 : 0.16);
          else if (m === 1) setMix(sii, oiii, t * 0.75);
          else setMix(oiii, haloViolet, 0.28 + t * 0.52);
        }
      } else {
        const k = i % pillarN, th = pil[k * 4] + gauss(rng) * (isSmoky ? 0.24 : 0.15), lat = pil[k * 4 + 1] * 2.1 + gauss(rng) * 0.18, cl = Math.cos(lat), rad = R * (0.52 + rng() * 0.42);
        curlWarp(Math.cos(th) * cl * rad * 1.16, Math.sin(lat) * rad * 0.86, Math.sin(th) * cl * rad, invR, 2.4, R * 0.04, R * 0.035, seedOff);
        ax = -Math.sin(th) + fOut[0] * 0.4; ay = fOut[1] * 0.4; az = Math.cos(th) + fOut[2] * 0.4;
      }
    }

    if (tier < 3) writeEmissionTier(d, i, tier, pOut[0], pOut[1], pOut[2], ax, ay, az, R, opMod, rng);
    else writeDustTier(d, i, isSmoky, pOut[0], pOut[1], pOut[2], ax, ay, az, R, (0.82 + fOut[3] * 0.35) * opMod, rng);
  }
  return d;
}

function clampInsideHex(x: number, z: number, maxR: number): void {
  const wR = maxR * (SQRT3 * 0.5), ax = Math.abs(x), az = Math.abs(z);
  if (ax <= wR && az <= maxR && ax / SQRT3 + az <= maxR) { hexOut[0] = x; hexOut[1] = z; return; }
  const k = Math.min(1, ax > 1e-6 ? wR / ax : Infinity, az > 1e-6 ? maxR / az : Infinity, ax / SQRT3 + az > 1e-6 ? maxR / (ax / SQRT3 + az) : Infinity);
  hexOut[0] = x * k; hexOut[1] = z * k;
}

interface SectorPillar { bx: number; bz: number; baseY: number; height: number; baseR: number; leanX: number; leanZ: number; opacity: number; }
function pillarCorePos(pil: SectorPillar, h: number, pilIdx: number, worldR: number): number {
  pOut[0] = pil.bx + pil.leanX * h + Math.sin(h * 6.5 + pilIdx * 1.37) * worldR * 0.020;
  pOut[1] = pil.baseY + h * pil.height;
  pOut[2] = pil.bz + pil.leanZ * h + Math.cos(h * 5.8 + pilIdx * 1.13) * worldR * 0.020;
  return pil.baseR * Math.max(0.18, 1.18 - 0.82 * Math.pow(h, 0.85) + Math.sin(h * 11.0 + pilIdx * 2.1) * 0.14);
}

function buildSectorNebula(p: GslSectorNebulaParams): Required<ProceduralSplatData> {
  const n = Math.max(0, Math.floor(p.count)), d = allocBuffers(n);
  if (n === 0) return d;
  const worldR = Number.isFinite(p.worldRadius) && p.worldRadius > 1 ? p.worldRadius : 110, invW = 1.0 / worldR;
  const rng = mulberry32((p.seed ^ 0x85ebca6b) >>> 0), isDense = Boolean(p.hasDenseNebula);
  const scale = Number.isFinite(p.scale) && (p.scale ?? 0) > 0 ? (p.scale as number) : 1, hcx = p.hexCenterX ?? 0, hcy = p.hexCenterY ?? 0;
  computeDensityFactors(n);
  const baseRgb = liftEmission(hexToRgb01(p.baseColorHex ?? '#38bdf8', [0.22, 0.74, 0.97]), 1.0);
  const toHex = (c: Rgb) => `#${c.map((v) => Math.round(clamp(v, 0, 1) * 255).toString(16).padStart(2, '0')).join('')}`;
  const rawBlobs = p.blobs && p.blobs.length > 0 ? p.blobs : Array.from({ length: isDense ? 10 : 6 }, (_, idx) => {
    const ang = rng() * TAU, rad = Math.sqrt(rng()) * worldR * 0.50, hs = (idx % 3) - 1;
    const c1: Rgb = [clamp(baseRgb[0] + 0.16 + hs * 0.12, 0.18, 1), clamp(baseRgb[1] + 0.08 - hs * 0.06, 0.16, 1), clamp(baseRgb[2] + 0.14 - hs * 0.10, 0.22, 1)];
    return { cx: hcx + (Math.cos(ang) * rad) / scale, cy: hcy + (Math.sin(ang) * rad) / scale, rx: (worldR * (0.22 + rng() * 0.24)) / scale, ry: (worldR * (0.16 + rng() * 0.20)) / scale, rotation: rng() * 360, coreColor: toHex(c1), midColor: toHex([c1[0] * 0.68, c1[1] * 0.65, c1[2] * 0.80]), opacity: isDense ? 0.64 : 0.34 };
  });
  const blobs = rawBlobs.map((b) => ({
    cx: (b.cx - hcx) * scale, cz: (b.cy - hcy) * scale, rx: clamp(Math.max(14, b.rx * scale), 14, worldR * 0.54), rz: clamp(Math.max(14, b.ry * scale), 14, worldR * 0.54),
    cosR: Math.cos(((b.rotation || 0) * Math.PI) / 180), sinR: Math.sin(((b.rotation || 0) * Math.PI) / 180),
    core: liftEmission(hexToRgb01(b.coreColor, [0.92, 0.44, 0.88]), 1.10), mid: liftEmission(hexToRgb01(b.midColor, [0.32, 0.24, 0.84]), 1.05),
    halo: blendBand(liftEmission(hexToRgb01(b.midColor, VIOLET), 1.02), INDIGO, 0.48), opacity: clamp(b.opacity || (isDense ? 0.60 : 0.30), 0.20, 1.0),
  }));
  const rawLanes = p.dustLanes && p.dustLanes.length > 0 ? p.dustLanes : Array.from({ length: isDense ? 6 : 3 }, () => {
    const a = rng() * TAU, r1 = (0.12 + rng() * 0.44) * worldR, len = worldR * (0.46 + rng() * 0.40), x1 = Math.cos(a) * r1, z1 = Math.sin(a) * r1, dir = a + Math.PI * (0.65 + rng() * 0.7), x2 = x1 + Math.cos(dir) * len, z2 = z1 + Math.sin(dir) * len;
    return { x1: hcx + x1 / scale, y1: hcy + z1 / scale, x2: hcx + x2 / scale, y2: hcy + z2 / scale, cx: hcx + ((x1 + x2) * 0.5 + (rng() - 0.5) * worldR * 0.26) / scale, cy: hcy + ((z1 + z2) * 0.5 + (rng() - 0.5) * worldR * 0.26) / scale, strokeWidth: (worldR * (isDense ? 0.08 + rng() * 0.06 : 0.06 + rng() * 0.04)) / scale, opacity: isDense ? 0.72 : 0.48 };
  });
  const lanes = rawLanes.map((l) => ({
    x1: (l.x1 - hcx) * scale, z1: (l.y1 - hcy) * scale, cx: (l.cx - hcx) * scale, cz: (l.cy - hcy) * scale, x2: (l.x2 - hcx) * scale, z2: (l.y2 - hcy) * scale,
    width: clamp(Math.max(4.5, (l.strokeWidth || 22) * scale * 0.56), 4.5, worldR * 0.16), opacity: clamp(l.opacity || 0.68, 0.30, 1.0),
  }));
  let meanX = 0, meanZ = 0;
  for (let b = 0; b < blobs.length; b++) { meanX += blobs[b].cx; meanZ += blobs[b].cz; }
  meanX /= Math.max(1, blobs.length); meanZ /= Math.max(1, blobs.length);
  const maxR = worldR * 0.80, broadMaxR = maxR * 0.88, seedShift = (p.seed & 4095) * 0.037, vertSpan = worldR * (isDense ? 0.18 : 0.12);
  const pillars: SectorPillar[] = Array.from({ length: Math.max(5, Math.min(12, lanes.length * 2)) }, (_, idx) => {
    const lane = lanes[idx % lanes.length], t = 0.18 + ((idx * 0.37 + 0.14) % 0.66), inv = 1 - t, leanAng = rng() * TAU;
    clampInsideHex(inv * inv * lane.x1 + 2 * inv * t * lane.cx + t * t * lane.x2 - meanX, inv * inv * lane.z1 + 2 * inv * t * lane.cz + t * t * lane.z2 - meanZ, maxR * 0.74);
    return {
      bx: hexOut[0], bz: hexOut[1],
      baseY: (isDense ? -0.11 - rng() * 0.035 : -0.07 - rng() * 0.025) * worldR, height: (isDense ? 0.21 + rng() * 0.12 : 0.13 + rng() * 0.08) * worldR,
      baseR: clamp(lane.width * (0.50 + rng() * 0.36), worldR * 0.032, worldR * 0.105),
      leanX: Math.cos(leanAng) * (0.035 + rng() * 0.045) * worldR, leanZ: Math.sin(leanAng) * (0.035 + rng() * 0.045) * worldR, opacity: lane.opacity,
    };
  });
  const lightAz = (p.seed & 255) * (TAU / 256), lxRaw = Math.cos(lightAz) * 0.62, lyRaw = 0.72, lzRaw = Math.sin(lightAz) * 0.62;
  const invL = 1.0 / Math.hypot(lxRaw, lyRaw, lzRaw), lightX = lxRaw * invL, lightY = lyRaw * invL, lightZ = lzRaw * invL;
  const starN = clamp(Math.round(Math.sqrt(n) * 0.55), 36, 480), stars = new Float32Array(starN * 4);
  for (let s = 0; s < starN; s++) {
    let sx0: number, sy0: number, sz0: number;
    if (s % 2 === 0) { const pil = pillars[s % pillars.length], h = 0.78 + rng() * 0.26, phi = lightAz + gauss(rng) * 0.7, rr = pil.baseR * (0.45 + rng() * 0.55); sx0 = pil.bx + pil.leanX * h + Math.cos(phi) * rr; sy0 = pil.baseY + h * pil.height + rng() * worldR * 0.02; sz0 = pil.bz + pil.leanZ * h + Math.sin(phi) * rr; }
    else { const blob = blobs[s % blobs.length], ang = rng() * TAU, rad = Math.sqrt(rng()) * 0.78, lx = Math.cos(ang) * rad * blob.rx, lz = Math.sin(ang) * rad * blob.rz; sx0 = blob.cx + lx * blob.cosR - lz * blob.sinR - meanX; sy0 = gauss(rng) * worldR * (isDense ? 0.11 : 0.07); sz0 = blob.cz + lx * blob.sinR + lz * blob.cosR - meanZ; }
    clampInsideHex(sx0, sz0, broadMaxR); stars[s * 4] = hexOut[0]; stars[s * 4 + 1] = sy0; stars[s * 4 + 2] = hexOut[1]; stars[s * 4 + 3] = rng();
  }

  // High-FPS 4-Scale Stack: 1.2% broad | 35.8% mid | 52.0% fine rims & ridges | 9.5% wispy ragged dust | 1.5% pinpoint OB stars.
  const broadEnd = Math.floor(n * 0.012), midEnd = Math.floor(n * 0.370), fineEnd = Math.floor(n * 0.890), dustEnd = Math.floor(n * 0.985);
  for (let i = 0; i < n; i++) {
    if (i >= dustEnd) { const s = i % starN; writeStarSplat(d, i, stars[s * 4], stars[s * 4 + 1], stars[s * 4 + 2], stars[s * 4 + 3], worldR, rng() < 0.36, rng); continue; }
    if (i < broadEnd) {
      const blob = blobs[i % blobs.length], ang = rng() * TAU, rad = Math.pow(rng(), 0.62) * 1.05, lx = Math.cos(ang) * rad * blob.rx, lz = Math.sin(ang) * rad * blob.rz;
      const rx = blob.cx + lx * blob.cosR - lz * blob.sinR - meanX, rz = blob.cz + lx * blob.sinR + lz * blob.cosR - meanZ, ry = clamp(gauss(rng) * vertSpan * 0.68, -vertSpan * 1.35, vertSpan * 1.35);
      sampleCloudField3(rx * invW * 3.4, ry * invW * 4.4, rz * invW * 3.4, seedShift);
      clampInsideHex(rx + fOut[0] * worldR * 0.065, rz + fOut[2] * worldR * 0.065, broadMaxR);
      setMix3(blob.core, blob.mid, blob.halo, clamp(rad * 0.85, 0, 1), clamp(0.18 + (1 - fOut[3]) * 0.56, 0, 0.78));
      writeEmissionTier(d, i, 0, hexOut[0], ry + fOut[1] * worldR * 0.050, hexOut[1], -Math.sin(ang) + fOut[0] * 0.8, fOut[1] * 0.65, Math.cos(ang) + fOut[2] * 0.8, worldR, 0.65 + 0.35 * blob.opacity, rng);
    } else if (i < midEnd) {
      const blob = blobs[i % blobs.length], idx = i - broadEnd, strand = (Math.floor(idx / blobs.length) % 6) / 6, t = rng();
      const swirl = strand * TAU + seedShift * 0.3 + t * 2.1 + Math.sin(t * 4.8 + strand * 5.0) * 0.55, rad = (0.14 + t * 0.86) * (0.74 + 0.32 * Math.sin(t * Math.PI));
      const lx = Math.cos(swirl) * rad * blob.rx + gauss(rng) * blob.rx * 0.14, lz = Math.sin(swirl) * rad * blob.rz + gauss(rng) * blob.rz * 0.14;
      const rx = blob.cx + lx * blob.cosR - lz * blob.sinR - meanX, rz = blob.cz + lx * blob.sinR + lz * blob.cosR - meanZ;
      const ry = clamp((t - 0.5) * vertSpan * 1.45 + Math.sin(swirl * 2.0) * worldR * 0.045 + gauss(rng) * worldR * 0.035, -vertSpan * 1.35, vertSpan * 1.35);
      sampleCloudField3(rx * invW * 4.2, ry * invW * 5.2, rz * invW * 4.2, seedShift);
      clampInsideHex(rx + fOut[0] * worldR * 0.050, rz + fOut[2] * worldR * 0.050, maxR);
      setMix3(blob.core, blob.mid, rng() < 0.33 ? TEAL_DEEP : VIOLET, clamp(rad * 0.88, 0, 1), clamp((1 - fOut[3]) * 0.38, 0, 0.45));
      writeEmissionTier(d, i, 1, hexOut[0], ry + fOut[1] * worldR * 0.038, hexOut[1], -Math.sin(swirl) + fOut[0] * 0.8, 0.42 + fOut[1] * 0.65, Math.cos(swirl) + fOut[2] * 0.8, worldR, 0.65 + 0.35 * blob.opacity, rng);
    } else if (i < fineEnd) {
      const idx = i - midEnd, isPillarRim = rng() < 0.60;
      let rx: number, ry: number, rz: number, ax: number, ay: number, az: number;
      if (isPillarRim) {
        const pilIdx = idx % pillars.length, pil = pillars[pilIdx], h = Math.pow(rng(), 0.72), rEnv = pillarCorePos(pil, h, pilIdx, worldR);
        const phi = lightAz + gauss(rng) * (h > 0.75 ? 1.15 : 0.78);
        const crag = 0.62 + 0.38 * Math.sin(phi * 3.0 + h * 5.0 + pilIdx * 1.7) + 0.24 * Math.cos(phi * 5.0 - h * 7.5 + seedShift);
        const rimR = rEnv * Math.max(0.26, crag) * (0.88 + rng() * 0.28);
        rx = pOut[0] + Math.cos(phi) * rimR + (h > 0.72 ? lightX * rng() * worldR * 0.020 : 0);
        ry = pOut[1] + (h > 0.72 ? (rng() - 0.25) * worldR * 0.024 + lightY * rng() * worldR * 0.018 : gauss(rng) * worldR * 0.010);
        rz = pOut[2] + Math.sin(phi) * rimR + (h > 0.72 ? lightZ * rng() * worldR * 0.020 : 0);
        ax = -Math.sin(phi) * 0.60 + lightX * 0.45; ay = 0.65 + lightY * 0.35; az = Math.cos(phi) * 0.60 + lightZ * 0.45;
        setMix(RIM_CYAN, RIM_GOLD, clamp(1.06 - h * 1.18 + (1.0 - Math.max(0, Math.cos(phi - lightAz))) * 0.35 + (rng() - 0.5) * 0.22, 0, 1));
      } else {
        const blob = blobs[idx % blobs.length], ang = rng() * TAU, rad = 0.22 + rng() * 0.76, lx = Math.cos(ang) * rad * blob.rx, lz = Math.sin(ang) * rad * blob.rz;
        rx = blob.cx + lx * blob.cosR - lz * blob.sinR - meanX; rz = blob.cz + lx * blob.sinR + lz * blob.cosR - meanZ;
        ry = clamp(gauss(rng) * vertSpan * 0.65, -vertSpan * 1.2, vertSpan * 1.2);
        ax = -Math.sin(ang); ay = (rng() - 0.5) * 0.5; az = Math.cos(ang);
        setMix(RIM_GOLD, RIM_CYAN, rng() < 0.35 ? 0.85 : 0.18);
      }
      sampleCloudField3(rx * invW * 4.8, ry * invW * 5.6, rz * invW * 4.8, seedShift);
      const wRim = worldR * (isPillarRim ? 0.026 : 0.020);
      clampInsideHex(rx + fOut[0] * wRim, rz + fOut[2] * wRim, maxR);
      writeEmissionTier(d, i, 2, hexOut[0], ry + fOut[1] * wRim * 0.80, hexOut[1], ax + fOut[0] * 0.65, ay + fOut[1] * 0.50, az + fOut[2] * 0.65, worldR, 1.0, rng);
    } else {
      const idx = i - fineEnd, isSmoky = rng() < 0.60, isPillarDust = rng() < 0.66;
      let rx: number, ry: number, rz: number, ax: number, ay: number, az: number, opBase: number;
      if (isPillarDust) {
        const pilIdx = idx % pillars.length, pil = pillars[pilIdx], h = Math.pow(rng(), 0.86), phi = rng() * TAU, rEnv = pillarCorePos(pil, h, pilIdx, worldR);
        const crag = 0.62 + 0.38 * Math.sin(phi * 3.0 + h * 5.0 + pilIdx * 1.7) + 0.24 * Math.cos(phi * 5.0 - h * 7.5 + seedShift);
        const rf = rEnv * Math.max(0.24, crag) * (isSmoky ? 0.64 + rng() * 0.64 : Math.pow(rng(), 0.62) * 0.88);
        rx = pOut[0] + Math.cos(phi) * rf; ry = pOut[1] + gauss(rng) * worldR * (isSmoky ? 0.024 : 0.015); rz = pOut[2] + Math.sin(phi) * rf;
        ax = pil.leanX * invW * 3.0 + Math.cos(phi) * 0.35; ay = 0.92; az = pil.leanZ * invW * 3.0 + Math.sin(phi) * 0.35; opBase = pil.opacity;
      } else {
        const lane = lanes[idx % lanes.length], t = rng(), inv = 1 - t;
        const bx = inv * inv * lane.x1 + 2 * inv * t * lane.cx + t * t * lane.x2, bz = inv * inv * lane.z1 + 2 * inv * t * lane.cz + t * t * lane.z2;
        const tx = 2 * inv * (lane.cx - lane.x1) + 2 * t * (lane.x2 - lane.cx), tz = 2 * inv * (lane.cz - lane.z1) + 2 * t * (lane.z2 - lane.cz);
        const tLen = Math.hypot(tx, tz) || 1, lat = gauss(rng) * lane.width * (isSmoky ? 0.96 : 0.58) + Math.sin(t * 9.0 + seedShift) * lane.width * 0.24;
        rx = bx + (-tz / tLen) * lat - meanX; rz = bz + (tx / tLen) * lat - meanZ;
        ry = clamp(gauss(rng) * worldR * (isSmoky ? 0.055 : 0.036) + Math.sin(t * 5.5) * worldR * 0.022, -vertSpan, vertSpan);
        ax = tx / tLen; ay = (rng() - 0.5) * 0.35; az = tz / tLen; opBase = lane.opacity;
      }
      sampleCloudField3(rx * invW * 4.8, ry * invW * 5.6, rz * invW * 4.8, seedShift);
      const wDust = worldR * (isPillarDust ? 0.032 : 0.024);
      clampInsideHex(rx + fOut[0] * wDust, rz + fOut[2] * wDust, maxR);
      writeDustTier(d, i, isSmoky, hexOut[0], ry + fOut[1] * wDust * 0.80, hexOut[1], ax + fOut[0] * 0.70, ay + fOut[1] * 0.55, az + fOut[2] * 0.70, worldR, 0.75 + 0.45 * opBase, rng);
    }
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
