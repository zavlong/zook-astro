/**
 * Zook Astro — Procedural 3D Gaussian-Splat Nebula Web Worker
 *
 * Dedicated module Web Worker for `gaussian-splat-lite` `ProceduralSplats`
 * (worker & Shepperd quaternion patterns adapted from Gaussian-Splat-Lite, Apache-2.0).
 * Generates zero-copy transferable `Float32Array` buffers for `'planetary'`
 * (`ring`, `bipolar`, `cats-eye`, `crab-snr`, `60k–180k`) and `'sector'`
 * (`80k–220k`, `SectorNebula` emission pillars `0.08–0.32` + dark Bok globule
 * absorption dust lanes `0.35–0.72`, `#090608`).
 */

import type { ProceduralSplatData } from 'gaussian-splat-lite';
import type { SectorNebulaBlob, SectorNebulaDustLane } from '../../../../core/data/sectorData';

export type GslNebulaMode = 'planetary' | 'sector';
export type GslPlanetaryMorphology = 'ring' | 'bipolar' | 'cats-eye' | 'crab-snr';

export interface GslPlanetaryNebulaParams {
  mode: 'planetary';
  morphology: GslPlanetaryMorphology;
  count: number;
  seed: number;
  radius: number;
  innerColorHex: string;
  outerColorHex: string;
  accentColorHex: string;
}

export interface GslSectorNebulaParams {
  mode: 'sector';
  count: number;
  seed: number;
  worldRadius: number;
  hasDenseNebula: boolean;
  baseColorHex?: string;
  hexCenterX?: number;
  hexCenterY?: number;
  scale?: number;
  blobs?: readonly SectorNebulaBlob[];
  dustLanes?: readonly SectorNebulaDustLane[];
}

export type GslNebulaWorkerParams = GslPlanetaryNebulaParams | GslSectorNebulaParams;

type Rgb = [number, number, number];
const TAU = Math.PI * 2;
const SQRT3 = Math.sqrt(3);

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const gauss = (rng: () => number) => ((rng() + rng() + rng()) / 3 - 0.5) * 3.4641;
const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);
const mixRgb = (a: Rgb, b: Rgb, t: number): Rgb => {
  const k = clamp(t, 0, 1);
  return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
};
function hexToRgb01(hex: string, fallback: Rgb): Rgb {
  if (!hex || typeof hex !== 'string') return fallback;
  const clean = hex.trim().replace(/^#/, '');
  const num = clean.length === 6 ? parseInt(clean, 16) : NaN;
  return Number.isFinite(num) ? [((num >> 16) & 255) / 255, ((num >> 8) & 255) / 255, (num & 255) / 255] : fallback;
}
function liftEmission(c: Rgb, boost = 1.0): Rgb {
  let r = clamp(c[0] * boost, 0, 1), g = clamp(c[1] * boost, 0, 1), b = clamp(c[2] * boost, 0, 1);
  const luma = r * 0.299 + g * 0.587 + b * 0.114;
  if (luma < 0.15) {
    const k = (0.15 - luma) / Math.max(0.08, luma + 0.15);
    r = clamp(r + 0.14 * k, 0, 1); g = clamp(g + 0.16 * k, 0, 1); b = clamp(b + 0.20 * k, 0, 1);
  }
  return [r, g, b];
}

function hash3(ix: number, iy: number, iz: number): number {
  let h = (Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(iz, 2147483647)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function noise3(x: number, y: number, z: number): number {
  const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z);
  const fx = x - ix, fy = y - iy, fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy), uz = fz * fz * (3 - 2 * fz);
  const x00 = hash3(ix, iy, iz) + (hash3(ix + 1, iy, iz) - hash3(ix, iy, iz)) * ux;
  const x10 = hash3(ix, iy + 1, iz) + (hash3(ix + 1, iy + 1, iz) - hash3(ix, iy + 1, iz)) * ux;
  const x01 = hash3(ix, iy, iz + 1) + (hash3(ix + 1, iy, iz + 1) - hash3(ix, iy, iz + 1)) * ux;
  const x11 = hash3(ix, iy + 1, iz + 1) + (hash3(ix + 1, iy + 1, iz + 1) - hash3(ix, iy + 1, iz + 1)) * ux;
  const y0 = x00 + (x10 - x00) * uy, y1 = x01 + (x11 - x01) * uy;
  return y0 + (y1 - y0) * uz;
}

function fbm3(x: number, y: number, z: number): number {
  return noise3(x, y, z) * 0.56
    + noise3(x * 2.07 + 4.1, y * 2.07 - 2.3, z * 2.07 + 1.7) * 0.29
    + noise3(x * 4.21 - 3.2, y * 4.21 + 5.1, z * 4.21 - 1.4) * 0.15;
}

/** Aligns splat local X along `(dx, dy, dz)` with roll around X via Shepperd's method. */
function alignAxisQuat(
  dx: number, dy: number, dz: number, roll: number,
  out: Float32Array<ArrayBuffer>, offset: number
): void {
  const len = Math.hypot(dx, dy, dz);
  const tx = len > 1e-6 ? dx / len : 1, ty = len > 1e-6 ? dy / len : 0, tz = len > 1e-6 ? dz / len : 0;
  const ux = Math.abs(ty) > 0.88 ? 1 : 0, uy = Math.abs(ty) > 0.88 ? 0 : 1;
  let b0x = uy * tz, b0y = -ux * tz, b0z = ux * ty - uy * tx;
  const invB = 1.0 / (Math.hypot(b0x, b0y, b0z) || 1.0);
  b0x *= invB; b0y *= invB; b0z *= invB;
  const n0x = ty * b0z - tz * b0y, n0y = tz * b0x - tx * b0z, n0z = tx * b0y - ty * b0x;
  const c = Math.cos(roll), s = Math.sin(roll);
  const bx = b0x * c + n0x * s, by = b0y * c + n0y * s, bz = b0z * c + n0z * s;
  const nx = n0x * c - b0x * s, ny = n0y * c - b0y * s, nz = n0z * c - b0z * s;

  const trace = tx + by + nz;
  let qx: number, qy: number, qz: number, qw: number;
  if (trace > 0) {
    const k = 0.5 / Math.sqrt(trace + 1.0);
    qw = 0.25 / k; qx = (bz - ny) * k; qy = (nx - tz) * k; qz = (ty - bx) * k;
  } else if (tx > by && tx > nz) {
    const k = 2.0 * Math.sqrt(Math.max(1e-12, 1.0 + tx - by - nz));
    qw = (bz - ny) / k; qx = 0.25 * k; qy = (bx + ty) / k; qz = (nx + tz) / k;
  } else if (by > nz) {
    const k = 2.0 * Math.sqrt(Math.max(1e-12, 1.0 + by - tx - nz));
    qw = (nx - tz) / k; qx = (bx + ty) / k; qy = 0.25 * k; qz = (ny + bz) / k;
  } else {
    const k = 2.0 * Math.sqrt(Math.max(1e-12, 1.0 + nz - tx - by));
    qw = (ty - bx) / k; qx = (nx + tz) / k; qy = (ny + bz) / k; qz = 0.25 * k;
  }
  const invLen = 1.0 / (Math.hypot(qx, qy, qz, qw) || 1.0);
  out[offset] = qx * invLen; out[offset + 1] = qy * invLen;
  out[offset + 2] = qz * invLen; out[offset + 3] = qw * invLen;
}

function allocBuffers(n: number): Required<ProceduralSplatData> {
  return {
    centers: new Float32Array(new ArrayBuffer(n * 3 * 4)),
    scales: new Float32Array(new ArrayBuffer(n * 3 * 4)),
    colors: new Float32Array(new ArrayBuffer(n * 3 * 4)),
    quaternions: new Float32Array(new ArrayBuffer(n * 4 * 4)),
    opacities: new Float32Array(new ArrayBuffer(n * 4)),
  };
}

function writeSplat(
  d: Required<ProceduralSplatData>, idx: number,
  px: number, py: number, pz: number,
  sx: number, sy: number, sz: number,
  ax: number, ay: number, az: number, roll: number,
  col: Rgb, opacity: number
): void {
  const i3 = idx * 3;
  d.centers[i3] = px; d.centers[i3 + 1] = py; d.centers[i3 + 2] = pz;
  d.scales[i3] = Math.max(0.05, sx); d.scales[i3 + 1] = Math.max(0.05, sy); d.scales[i3 + 2] = Math.max(0.05, sz);
  d.colors[i3] = clamp(col[0], 0, 1); d.colors[i3 + 1] = clamp(col[1], 0, 1); d.colors[i3 + 2] = clamp(col[2], 0, 1);
  alignAxisQuat(ax, ay, az, roll, d.quaternions, idx * 4);
  d.opacities[idx] = clamp(opacity, 0.01, 0.95);
}

function buildPlanetaryNebula(p: GslPlanetaryNebulaParams): Required<ProceduralSplatData> {
  const n = Math.max(0, Math.floor(p.count));
  const d = allocBuffers(n);
  if (n === 0) return d;

  const R = Number.isFinite(p.radius) && p.radius > 1 ? p.radius : 620;
  const rng = mulberry32((p.seed ^ 0x6c8e9cf5) >>> 0);
  const dScale = Math.pow(100_000 / Math.max(2000, n), 0.33) * (R / 620) * 0.42;
  const innerC = liftEmission(hexToRgb01(p.innerColorHex, [0.22, 0.82, 0.96]), 1.02);
  const outerC = liftEmission(hexToRgb01(p.outerColorHex, [0.95, 0.24, 0.56]), 1.02);
  const accentC = liftEmission(hexToRgb01(p.accentColorHex, [0.98, 0.68, 0.24]), 1.05);
  const seedOff = (p.seed & 1023) * 0.073;

  const knotCount = 72;
  const knotPhi = new Float32Array(knotCount), knotLat = new Float32Array(knotCount);
  for (let k = 0; k < knotCount; k++) {
    knotPhi[k] = (k / knotCount) * TAU + (rng() - 0.5) * 0.08;
    knotLat[k] = gauss(rng) * 0.28;
  }
  const strandCount = 34;
  const strandA = new Float32Array(strandCount * 4);
  for (let s = 0; s < strandCount; s++) {
    strandA[s * 4] = rng() * TAU; strandA[s * 4 + 1] = (rng() - 0.5) * Math.PI * 0.88;
    strandA[s * 4 + 2] = 0.65 + rng() * 1.65; strandA[s * 4 + 3] = rng() * TAU;
  }

  for (let i = 0; i < n; i++) {
    const u = i / n;
    let px = 0, py = 0, pz = 0, ax = 1, ay = 0, az = 0, sx = 24, sy = 14, sz = 10, op = 0.14;
    let col: Rgb = innerC;

    if (p.morphology === 'ring') {
      if (u < 0.26) {
        // Inner glowing O-III cyan-blue cavity shell.
        const th = rng() * TAU, cz = rng() * 2 - 1, sxy = Math.sqrt(Math.max(0, 1 - cz * cz));
        const rad = R * (0.42 + rng() * 0.25);
        px = sxy * Math.cos(th) * rad; py = cz * rad * 0.72; pz = sxy * Math.sin(th) * rad;
        ax = -Math.sin(th); ay = (rng() - 0.5) * 0.4; az = Math.cos(th);
        sx = (34 + rng() * 24) * dScale; sy = sx * 0.74; sz = sx * 0.45;
        col = mixRgb(innerC, [0.78, 0.96, 1.0], rng() * 0.35); op = 0.07 + rng() * 0.09;
      } else if (u < 0.68) {
        // Thick ionized 3D toroidal H-alpha/N-II filamentous ring.
        const phi = rng() * TAU, tubeAng = rng() * TAU;
        const f = fbm3(Math.cos(phi) * 2.4 + seedOff, Math.sin(tubeAng) * 2.0, Math.sin(phi) * 2.4);
        const majorR = R * (0.76 + (f - 0.5) * 0.16);
        const tubeR = R * (0.06 + Math.sqrt(rng()) * 0.21) * (0.82 + f * 0.48);
        const ringR = majorR + Math.cos(tubeAng) * tubeR;
        px = Math.cos(phi) * ringR; py = Math.sin(tubeAng) * tubeR * 0.76 + (f - 0.5) * R * 0.10; pz = Math.sin(phi) * ringR;
        ax = -Math.sin(phi); ay = Math.cos(tubeAng) * 0.24; az = Math.cos(phi);
        sx = (24 + rng() * 28) * dScale; sy = (9 + rng() * 11) * dScale; sz = (7 + rng() * 9) * dScale;
        const rt = clamp((ringR - R * 0.56) / (R * 0.42), 0, 1);
        col = rt < 0.45 ? mixRgb(innerC, outerC, rt / 0.45) : mixRgb(outerC, accentC, (rt - 0.45) / 0.55);
        op = 0.10 + f * 0.17;
      } else if (u < 0.84) {
        // Stretched radial cometary knots (Helix tadpole spokes).
        const k = i % knotCount, tail = Math.pow(rng(), 1.45);
        const phi = knotPhi[k] + (rng() - 0.5) * (0.015 + tail * 0.045);
        const lat = knotLat[k] + (rng() - 0.5) * (0.03 + tail * 0.08);
        const rad = R * (0.52 + tail * 0.44), cl = Math.cos(lat);
        ax = Math.cos(phi) * cl; ay = Math.sin(lat); az = Math.sin(phi) * cl;
        px = ax * rad; py = ay * rad; pz = az * rad;
        sx = (18 + tail * 26) * dScale; sy = (3.8 + tail * 5.2) * dScale; sz = sy;
        col = mixRgb(accentC, outerC, tail * 0.78); op = 0.16 + (1 - tail) * 0.18;
      } else {
        // Wispy outer halo + subtle dark outer dust rim (~4%).
        const th = rng() * TAU, cz = rng() * 2 - 1, sxy = Math.sqrt(Math.max(0, 1 - cz * cz));
        const isDust = u > 0.96, rad = R * (isDust ? 0.92 + rng() * 0.16 : 0.96 + rng() * 0.48);
        px = sxy * Math.cos(th) * rad; py = cz * rad * (isDust ? 0.34 : 0.82); pz = sxy * Math.sin(th) * rad;
        ax = -Math.sin(th); ay = 0.1; az = Math.cos(th);
        sx = (34 + rng() * 34) * dScale; sy = (18 + rng() * 20) * dScale; sz = (12 + rng() * 14) * dScale;
        col = isDust ? [0.035, 0.024, 0.032] : mixRgb(outerC, innerC, rng() * 0.4);
        op = isDust ? 0.24 + rng() * 0.18 : 0.04 + rng() * 0.06;
      }
    } else if (p.morphology === 'bipolar') {
      if (u < 0.52) {
        // Twin hourglass shock-cones expanding along polar Y-axis.
        const sign = (i & 1) === 0 ? 1 : -1, t = Math.pow(rng(), 0.78), phi = rng() * TAU;
        const rib = 0.5 + 0.5 * Math.sin(phi * 7 + t * 4.5 + seedOff);
        const f = fbm3(Math.cos(phi) * 2.2 + seedOff, t * 3.0 * sign, Math.sin(phi) * 2.2);
        const r = R * (0.14 + 0.60 * Math.pow(Math.sin(t * Math.PI * 0.86), 0.72)) + gauss(rng) * R * (0.04 + 0.09 * f);
        px = Math.cos(phi) * r; py = sign * R * (0.15 + t * 1.18); pz = Math.sin(phi) * r;
        const dr = 0.45 * Math.cos(t * Math.PI * 0.86);
        ax = Math.cos(phi) * dr; ay = sign; az = Math.sin(phi) * dr;
        sx = (24 + rng() * 26) * dScale; sy = (9 + rng() * 12) * dScale; sz = (7 + rng() * 9) * dScale;
        col = mixRgb(innerC, mixRgb(outerC, accentC, rib * 0.65), clamp(t * 0.85 + rib * 0.25, 0, 1));
        op = 0.08 + rib * 0.14 + f * 0.06;
      } else if (u < 0.80) {
        // Dense pinched equatorial dark-dust + emission waist torus.
        const isDark = u < 0.64, phi = rng() * TAU, tube = rng() * TAU;
        const minorR = R * (isDark ? 0.10 : 0.16) * Math.sqrt(rng());
        const r = R * (isDark ? 0.34 : 0.44) + Math.cos(tube) * minorR;
        px = Math.cos(phi) * r; py = Math.sin(tube) * minorR * 0.65; pz = Math.sin(phi) * r;
        ax = -Math.sin(phi); ay = 0.05; az = Math.cos(phi);
        sx = (18 + rng() * 20) * dScale; sy = (10 + rng() * 11) * dScale; sz = (8 + rng() * 9) * dScale;
        col = isDark
          ? [0.032 + rng() * 0.016, 0.022 + rng() * 0.012, 0.028 + rng() * 0.014]
          : mixRgb(outerC, accentC, rng() * 0.7);
        op = isDark ? 0.40 + rng() * 0.28 : 0.14 + rng() * 0.16;
      } else {
        // Luminous collimated polar jet streaks & bow shocks.
        const sign = (i & 1) === 0 ? 1 : -1, t = rng(), phi = rng() * TAU, isBow = t > 0.84;
        const jetR = isBow ? R * (0.08 + (t - 0.84) * 1.45) : R * (0.025 + t * 0.085) * Math.sqrt(rng());
        px = Math.cos(phi) * jetR; py = sign * R * (0.20 + t * 1.28); pz = Math.sin(phi) * jetR;
        ax = isBow ? -Math.sin(phi) : Math.cos(phi) * 0.08;
        ay = isBow ? 0.15 * sign : sign;
        az = isBow ? Math.cos(phi) : Math.sin(phi) * 0.08;
        sx = (24 + rng() * 30) * dScale; sy = (4.5 + rng() * 6.5) * dScale; sz = sy;
        col = mixRgb(accentC, [0.92, 0.98, 1.0], isBow ? 0.25 : 0.45 * (1 - t));
        op = 0.14 + (1 - t * 0.5) * 0.18;
      }
    } else if (p.morphology === 'cats-eye') {
      if (u < 0.46) {
        // 3 nested intersecting tilted elliptical gas shells.
        const sh = i % 3, tilt = sh === 0 ? 0.62 : sh === 1 ? -0.64 : 0.12, yaw = sh * 1.047 + seedOff * 0.2;
        const th = rng() * TAU, cz = rng() * 2 - 1, sxy = Math.sqrt(Math.max(0, 1 - cz * cz));
        const lx = sxy * Math.cos(th) * R * (0.48 + sh * 0.14), ly = cz * R * (0.76 + sh * 0.16), lz = sxy * Math.sin(th) * R * (0.44 + sh * 0.13);
        const ct = Math.cos(tilt), st = Math.sin(tilt), cy = Math.cos(yaw), syaw = Math.sin(yaw);
        const rx1 = lx * ct - ly * st;
        px = rx1 * cy - lz * syaw; py = lx * st + ly * ct; pz = rx1 * syaw + lz * cy;
        ax = -Math.sin(th) * cy; ay = st; az = Math.cos(th) * cy;
        sx = (24 + rng() * 22) * dScale; sy = (11 + rng() * 12) * dScale; sz = (6 + rng() * 7) * dScale;
        col = sh === 0 ? innerC : sh === 1 ? outerC : mixRgb(accentC, innerC, 0.45); op = 0.08 + rng() * 0.14;
      } else if (u < 0.80) {
        // Braided 3D helical filament loops + concentric mass-loss rings.
        const loop = i % 8, t = rng() * TAU, freq = 2 + (loop % 3);
        const r = R * (0.54 + (loop / 8) * 0.46) + Math.sin(t * freq + loop * 1.1) * R * 0.14 + gauss(rng) * R * 0.025;
        const lat = Math.cos(t * 2 + loop * 0.7) * 0.75 + gauss(rng) * 0.05, cl = Math.cos(lat);
        px = Math.cos(t) * cl * r; py = Math.sin(lat) * r; pz = Math.sin(t) * cl * r;
        ax = -Math.sin(t) * cl; ay = -Math.sin(t * 2 + loop * 0.7) * 0.6; az = Math.cos(t) * cl;
        sx = (22 + rng() * 24) * dScale; sy = (5.5 + rng() * 6.5) * dScale; sz = sy;
        col = mixRgb(accentC, outerC, (loop % 4) / 3); op = 0.12 + rng() * 0.18;
      } else {
        // Bright central ionizing core & gossamer outer rings.
        const isCore = u < 0.90, th = rng() * TAU, cz = rng() * 2 - 1, sxy = Math.sqrt(Math.max(0, 1 - cz * cz));
        const rad = R * (isCore ? 0.24 + rng() * 0.18 : 1.02 + rng() * 0.44);
        px = sxy * Math.cos(th) * rad; py = cz * rad; pz = sxy * Math.sin(th) * rad;
        ax = -Math.sin(th); ay = 0.2; az = Math.cos(th);
        sx = (isCore ? 26 + rng() * 20 : 36 + rng() * 30) * dScale; sy = sx * 0.72; sz = sx * 0.48;
        col = isCore ? mixRgb(innerC, [0.92, 0.98, 1.0], 0.55) : mixRgb(innerC, outerC, 0.5);
        op = isCore ? 0.12 + rng() * 0.14 : 0.04 + rng() * 0.05;
      }
    } else {
      // 'crab-snr': Pulsar-wind synchrotron core + chaotic 3D ejecta tendrils.
      if (u < 0.30) {
        const th = rng() * TAU, cz = gauss(rng) * 0.55;
        const sxy = Math.sqrt(Math.max(0.05, 1 - clamp(cz * cz, 0, 0.95)));
        const rad = R * (0.24 + Math.pow(rng(), 0.75) * 0.40);
        px = sxy * Math.cos(th) * rad * 1.12; py = cz * rad * 0.78; pz = sxy * Math.sin(th) * rad;
        ax = -Math.sin(th); ay = 0.18; az = Math.cos(th);
        sx = (34 + rng() * 30) * dScale; sy = sx * 0.76; sz = sx * 0.62;
        col = mixRgb(innerC, [0.74, 0.90, 1.0], 0.52 + rng() * 0.3); op = 0.07 + rng() * 0.11;
      } else if (u < 0.88) {
        const s = i % strandCount, a0 = strandA[s * 4], lat0 = strandA[s * 4 + 1];
        const freq = strandA[s * 4 + 2], ph = strandA[s * 4 + 3], t = rng();
        const ang = a0 + (t - 0.5) * 2.5 + Math.sin(t * 5.0 * freq + ph) * 0.42;
        const lat = clamp(lat0 + Math.cos(t * 4.2 * freq + ph) * 0.55, -1.45, 1.45), cl = Math.cos(lat);
        const rad = R * (0.54 + 0.56 * Math.pow(Math.sin(t * Math.PI), 0.45) + (fbm3(ang, lat, ph) - 0.5) * 0.22);
        px = Math.cos(ang) * cl * rad * 1.18 + gauss(rng) * R * 0.022;
        py = Math.sin(lat) * rad * 0.88 + gauss(rng) * R * 0.022;
        pz = Math.sin(ang) * cl * rad + gauss(rng) * R * 0.022;
        ax = -Math.sin(ang) * cl + Math.cos(t * 5.0 * freq + ph) * 0.4;
        ay = -Math.sin(t * 4.2 * freq + ph) * 0.6; az = Math.cos(ang) * cl;
        sx = (20 + rng() * 28) * dScale; sy = (4.6 + rng() * 6.4) * dScale; sz = sy;
        col = (s % 3) < 2 ? mixRgb(outerC, accentC, t) : mixRgb(accentC, innerC, t * 0.75);
        op = 0.14 + rng() * 0.20;
      } else {
        const isDark = u > 0.96, th = rng() * TAU, cz = rng() * 2 - 1, sxy = Math.sqrt(Math.max(0, 1 - cz * cz));
        const rad = R * (isDark ? 0.68 + rng() * 0.34 : 1.08 + rng() * 0.36);
        px = sxy * Math.cos(th) * rad * 1.16; py = cz * rad * 0.86; pz = sxy * Math.sin(th) * rad;
        ax = -Math.sin(th); ay = cz; az = Math.cos(th);
        sx = (isDark ? 16 + rng() * 14 : 36 + rng() * 34) * dScale; sy = sx * 0.65; sz = sx * 0.52;
        col = isDark ? [0.036, 0.024, 0.030] : mixRgb(outerC, innerC, 0.45);
        op = isDark ? 0.36 + rng() * 0.20 : 0.04 + rng() * 0.05;
      }
    }

    writeSplat(d, i, px, py, pz, sx, sy, sz, ax, ay, az, rng() * TAU, col, op);
  }
  return d;
}

function clampInsideHex(x: number, z: number, maxR: number): [number, number] {
  const wR = maxR * (SQRT3 * 0.5), ax = Math.abs(x), az = Math.abs(z);
  if (ax <= wR && az <= maxR && ax / SQRT3 + az <= maxR) return [x, z];
  const k = Math.min(
    1, ax > 1e-6 ? wR / ax : Infinity, az > 1e-6 ? maxR / az : Infinity,
    ax / SQRT3 + az > 1e-6 ? maxR / (ax / SQRT3 + az) : Infinity
  );
  return [x * k, z * k];
}

function buildSectorNebula(p: GslSectorNebulaParams): Required<ProceduralSplatData> {
  const n = Math.max(0, Math.floor(p.count));
  const d = allocBuffers(n);
  if (n === 0) return d;

  const worldR = Number.isFinite(p.worldRadius) && p.worldRadius > 1 ? p.worldRadius : 110;
  const rng = mulberry32((p.seed ^ 0x85ebca6b) >>> 0);
  const dScale = Math.pow(120_000 / Math.max(2000, n), 0.33) * (worldR / 110) * 0.38;
  const scale = Number.isFinite(p.scale) && (p.scale ?? 0) > 0 ? (p.scale as number) : 1;
  const hcx = p.hexCenterX ?? 0, hcy = p.hexCenterY ?? 0, isDense = Boolean(p.hasDenseNebula);
  const baseRgb = liftEmission(hexToRgb01(p.baseColorHex ?? '#38bdf8', [0.22, 0.74, 0.97]), 1.0);
  const toHex = (c: Rgb) => `#${c.map((v) => Math.round(clamp(v, 0, 1) * 255).toString(16).padStart(2, '0')).join('')}`;

  const rawBlobs = p.blobs && p.blobs.length > 0 ? p.blobs : Array.from({ length: isDense ? 10 : 6 }, (_, idx) => {
    const ang = rng() * TAU, rad = Math.sqrt(rng()) * worldR * 0.52, hs = (idx % 3) - 1;
    const c1: Rgb = [clamp(baseRgb[0] + 0.16 + hs * 0.12, 0.15, 1), clamp(baseRgb[1] + 0.08 - hs * 0.06, 0.15, 1), clamp(baseRgb[2] + 0.14 - hs * 0.10, 0.18, 1)];
    return {
      cx: hcx + (Math.cos(ang) * rad) / scale, cy: hcy + (Math.sin(ang) * rad) / scale,
      rx: (worldR * (0.20 + rng() * 0.24)) / scale, ry: (worldR * (0.15 + rng() * 0.20)) / scale,
      rotation: rng() * 360, coreColor: toHex(c1), midColor: toHex([c1[0] * 0.68, c1[1] * 0.65, c1[2] * 0.78]),
      opacity: isDense ? 0.56 : 0.24,
    };
  });
  const blobs = rawBlobs.map((b) => ({
    cx: (b.cx - hcx) * scale, cz: (b.cy - hcy) * scale,
    rx: clamp(Math.max(12, b.rx * scale), 12, worldR * 0.55), rz: clamp(Math.max(12, b.ry * scale), 12, worldR * 0.55),
    cosR: Math.cos(((b.rotation || 0) * Math.PI) / 180), sinR: Math.sin(((b.rotation || 0) * Math.PI) / 180),
    core: liftEmission(hexToRgb01(b.coreColor, [0.92, 0.48, 0.96]), 1.15),
    mid: liftEmission(hexToRgb01(b.midColor, [0.46, 0.26, 0.88]), 1.05),
    opacity: clamp(b.opacity || (isDense ? 0.55 : 0.22), 0.14, 1.0),
  }));

  const rawLanes = p.dustLanes && p.dustLanes.length > 0 ? p.dustLanes : Array.from({ length: isDense ? 6 : 3 }, () => {
    const a = rng() * TAU, r1 = (0.12 + rng() * 0.48) * worldR, len = worldR * (0.48 + rng() * 0.44);
    const x1 = Math.cos(a) * r1, z1 = Math.sin(a) * r1, dir = a + Math.PI * (0.65 + rng() * 0.7);
    const x2 = x1 + Math.cos(dir) * len, z2 = z1 + Math.sin(dir) * len;
    return {
      x1: hcx + x1 / scale, y1: hcy + z1 / scale, x2: hcx + x2 / scale, y2: hcy + z2 / scale,
      cx: hcx + ((x1 + x2) * 0.5 + (rng() - 0.5) * worldR * 0.28) / scale,
      cy: hcy + ((z1 + z2) * 0.5 + (rng() - 0.5) * worldR * 0.28) / scale,
      strokeWidth: (worldR * (isDense ? 0.08 + rng() * 0.06 : 0.06 + rng() * 0.04)) / scale,
      opacity: isDense ? 0.65 : 0.42,
    };
  });
  const lanes = rawLanes.map((l) => ({
    x1: (l.x1 - hcx) * scale, z1: (l.y1 - hcy) * scale, cx: (l.cx - hcx) * scale, cz: (l.cy - hcy) * scale,
    x2: (l.x2 - hcx) * scale, z2: (l.y2 - hcy) * scale,
    width: clamp(Math.max(4.5, (l.strokeWidth || 22) * scale * 0.58), 4.5, worldR * 0.18),
    opacity: clamp(l.opacity || 0.62, 0.25, 1.0),
  }));

  let meanX = 0, meanZ = 0;
  for (let b = 0; b < blobs.length; b++) { meanX += blobs[b].cx; meanZ += blobs[b].cz; }
  meanX /= Math.max(1, blobs.length); meanZ /= Math.max(1, blobs.length);

  const gasCount = Math.floor(n * (isDense ? 0.72 : 0.80));
  const maxGasR = worldR * 0.78, maxDustR = worldR * 0.80, seedShift = (p.seed & 4095) * 0.037;

  // 1) Twisted 3D anisotropic H-II pillars, shock fronts & emission wisps (opacity 0.08–0.32).
  for (let i = 0; i < gasCount; i++) {
    const blob = blobs[i % blobs.length], isPillar = (i % 10) < 5;
    let lx: number, ly: number, lz: number, ax: number, ay: number, az: number, sx: number, sy: number, sz: number, rt: number;
    if (isPillar) {
      const strand = (Math.floor(i / blobs.length) % 6) / 6, t = rng();
      const swirl = strand * TAU + seedShift * 0.3 + t * 2.1 + Math.sin(t * 5.2 + strand * 7.0) * 0.45;
      const rad = (0.14 + t * 0.76) * (0.78 + 0.32 * Math.sin(t * Math.PI));
      lx = Math.cos(swirl) * rad * blob.rx + gauss(rng) * blob.rx * 0.08;
      lz = Math.sin(swirl) * rad * blob.rz + gauss(rng) * blob.rz * 0.08;
      ly = (t - 0.5) * (isDense ? 28 : 20) + Math.sin(swirl * 2.0) * 4.5 + gauss(rng) * 2.2;
      ax = -Math.sin(swirl); ay = 0.55; az = Math.cos(swirl);
      sx = (2.8 + rng() * 4.2) * dScale; sy = (1.0 + rng() * 1.6) * dScale; sz = (0.9 + rng() * 1.5) * dScale;
      rt = clamp(rad * 0.9, 0, 1);
    } else {
      const ang = rng() * TAU, rad = Math.sqrt(rng()) * 0.96;
      lx = Math.cos(ang) * rad * blob.rx; lz = Math.sin(ang) * rad * blob.rz;
      ly = clamp(gauss(rng) * (isDense ? 7.8 : 6.4), -19, 19);
      ax = Math.cos(ang + 1.2); ay = (rng() - 0.5) * 0.5; az = Math.sin(ang + 1.2);
      sx = (4.2 + rng() * 5.6) * dScale; sy = (2.6 + rng() * 3.4) * dScale; sz = (2.0 + rng() * 2.8) * dScale;
      rt = clamp(rad, 0, 1);
    }
    const rawX = blob.cx + lx * blob.cosR - lz * blob.sinR - meanX;
    const rawZ = blob.cz + lx * blob.sinR + lz * blob.cosR - meanZ;
    const f = fbm3(rawX * 0.045 + seedShift, ly * 0.07, rawZ * 0.045 - seedShift);
    const [px, pz] = clampInsideHex(rawX + (f - 0.5) * 7.5, rawZ + (f - 0.5) * 7.5, maxGasR);
    const col = mixRgb(blob.core, blob.mid, clamp(rt * 0.85 + (1 - f) * 0.25, 0, 1));
    const op = clamp((isPillar ? 0.14 : 0.09) + f * (isPillar ? 0.17 : 0.13) * blob.opacity, 0.08, 0.32);
    writeSplat(d, i, px, ly + (f - 0.5) * 4.2, pz, sx, sy, sz, ax, ay, az, rng() * TAU, col, op);
  }

  // 2) True depth-sorted dark Bok globule absorption dust lanes (charcoal/sepia #090608, 0.35–0.72).
  for (let i = gasCount; i < n; i++) {
    const lane = lanes[(i - gasCount) % lanes.length], t = rng(), inv = 1 - t;
    const bx = inv * inv * lane.x1 + 2 * inv * t * lane.cx + t * t * lane.x2;
    const bz = inv * inv * lane.z1 + 2 * inv * t * lane.cz + t * t * lane.z2;
    const tx = 2 * inv * (lane.cx - lane.x1) + 2 * t * (lane.x2 - lane.cx);
    const tz = 2 * inv * (lane.cz - lane.z1) + 2 * t * (lane.z2 - lane.cz);
    const tLen = Math.hypot(tx, tz) || 1, nx = -tz / tLen, nz = tx / tLen;
    const isBok = ((i - gasCount) % 10) < 3;
    const lat = gauss(rng) * lane.width * (isBok ? 0.42 : 0.88) + Math.sin(t * 9.5 + seedShift) * lane.width * 0.25;
    const [px, pz] = clampInsideHex(bx + nx * lat - meanX, bz + nz * lat - meanZ, maxDustR);
    const py = clamp(gauss(rng) * (isBok ? 3.2 : 4.8) + Math.sin(t * 6.0) * 2.4, -10, 10);
    const sx = (isBok ? 2.2 + rng() * 2.8 : 3.2 + rng() * 4.4) * dScale;
    const sy = (isBok ? 1.8 + rng() * 2.2 : 1.2 + rng() * 1.9) * dScale;
    const sz = (isBok ? 1.7 + rng() * 2.1 : 1.1 + rng() * 1.7) * dScale;
    const shade = 0.72 + rng() * 0.56;
    const col: Rgb = [0.035 * shade, 0.024 * shade, 0.031 * shade];
    const op = clamp((isBok ? 0.50 : 0.36) + rng() * (isBok ? 0.22 : 0.24) * lane.opacity, 0.35, 0.72);
    writeSplat(d, i, px, py, pz, sx, sy, sz, tx, (rng() - 0.5) * 0.35 * tLen, tz, rng() * TAU, col, op);
  }
  return d;
}

/** Pure entry point for generating volumetric 3DGS nebula splat buffers. */
export function buildNebulaSplatData(params: GslNebulaWorkerParams): Required<ProceduralSplatData> {
  return params.mode === 'planetary' ? buildPlanetaryNebula(params) : buildSectorNebula(params);
}

const isDedicatedWorker =
  typeof self !== 'undefined' &&
  typeof (self as unknown as { document?: unknown }).document === 'undefined' &&
  typeof (self as unknown as { postMessage?: unknown }).postMessage === 'function';

if (isDedicatedWorker) {
  const scope = self as unknown as {
    postMessage: (msg: unknown, transfer?: Transferable[]) => void;
    onmessage: ((ev: MessageEvent<GslNebulaWorkerParams>) => void) | null;
  };
  scope.onmessage = (ev: MessageEvent<GslNebulaWorkerParams>) => {
    try {
      const data = buildNebulaSplatData(ev.data);
      scope.postMessage(data, [data.centers.buffer, data.scales.buffer, data.colors.buffer, data.quaternions.buffer, data.opacities.buffer]);
    } catch (err) {
      scope.postMessage(err instanceof Error ? err : new Error(String(err)));
    }
  };
}
