/**
 * Zook Astro — Procedural Orbital Globe Gaussian Splat Web Worker
 *
 * Off-thread generator for `gaussian-splat-lite`'s `ProceduralSplats` worker protocol:
 *  - `'surface'`: Fibonacci unit-sphere 2DGS surfels (`opacity = 1.0`).
 *  - `'clouds'`: Silky 5-deck Fibonacci altitude shells (`1.009..1.032 Rp`, up to `450k`).
 *  - `'gas-giant'`: 5-deck concentric turbulent cloud shells (`0.988..1.024 Rp`, up to `450k`)
 *    with independent per-shell Fibonacci sampling + organic jitter (zero equatorial banding).
 *  - `'aurora'`: Vertically stretched field-line curtain splats (`12k..80k`) along BOTH
 *    North & South magnetic auroral ovals (`+/-64..76 deg` geomagnetic lat, `11 deg` tilted
 *    dipole axis, 3 concentric nested curtain arcs per pole, `1.016..1.095 Rp`).
 */

import type { ProceduralSplatData } from 'gaussian-splat-lite';

export type GslGlobeWorkerKind = 'surface' | 'clouds' | 'gas-giant' | 'aurora';

export interface GslGlobeWorkerParams {
  kind: GslGlobeWorkerKind;
  count: number;
  seed: number;
  radius?: number;
}

export const GSL_CLOUD_SHELL_RADII = [1.009, 1.014, 1.019, 1.025, 1.032] as const;
export const GSL_GAS_GIANT_SHELL_RADII = [0.988, 0.996, 1.004, 1.013, 1.024] as const;
export const GSL_AURORA_ALT_RANGE = [1.016, 1.095] as const;
export const GSL_AURORA_DIPOLE_TILT_RAD = (11 * Math.PI) / 180;

const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));
const DEG_TO_RAD = Math.PI / 180;

const SHELL_PROFILES = [
  { baseScale: 0.0082, stretchBase: 1.12, stretchLat: 0.14, merid: 0.96, thick: 0.26, yawSpread: 1.75, curlBias: 0.16, altJitter: 0.0014, baseOpacity: 0.17 },
  { baseScale: 0.0094, stretchBase: 1.20, stretchLat: 0.16, merid: 0.92, thick: 0.22, yawSpread: 1.50, curlBias: 0.26, altJitter: 0.0016, baseOpacity: 0.148 },
  { baseScale: 0.0106, stretchBase: 1.32, stretchLat: 0.18, merid: 0.86, thick: 0.19, yawSpread: 1.25, curlBias: 0.38, altJitter: 0.0018, baseOpacity: 0.125 },
  { baseScale: 0.0120, stretchBase: 1.52, stretchLat: 0.22, merid: 0.78, thick: 0.15, yawSpread: 0.85, curlBias: 0.32, altJitter: 0.0020, baseOpacity: 0.102 },
  { baseScale: 0.0136, stretchBase: 1.78, stretchLat: 0.26, merid: 0.68, thick: 0.11, yawSpread: 0.65, curlBias: 0.24, altJitter: 0.0022, baseOpacity: 0.08 },
] as const;

/** Per-deck turbulent Jovian/Neptunian cloud shelf profiles (`0.988..1.024 Rp`). */
const GAS_SHELL_PROFILES = [
  { baseScale: 0.0155, stretchBase: 1.48, stretchLat: 0.34, merid: 0.98, thick: 0.24, yawSpread: 0.42, khBias: 0.10, altJitter: 0.0012, baseOpacity: 0.74 },
  { baseScale: 0.0142, stretchBase: 1.66, stretchLat: 0.38, merid: 0.86, thick: 0.20, yawSpread: 0.36, khBias: 0.18, altJitter: 0.0014, baseOpacity: 0.44 },
  { baseScale: 0.0134, stretchBase: 1.88, stretchLat: 0.44, merid: 0.76, thick: 0.17, yawSpread: 0.30, khBias: 0.28, altJitter: 0.0016, baseOpacity: 0.30 },
  { baseScale: 0.0128, stretchBase: 2.12, stretchLat: 0.50, merid: 0.64, thick: 0.14, yawSpread: 0.24, khBias: 0.34, altJitter: 0.0018, baseOpacity: 0.20 },
  { baseScale: 0.0124, stretchBase: 2.42, stretchLat: 0.56, merid: 0.52, thick: 0.10, yawSpread: 0.18, khBias: 0.22, altJitter: 0.0020, baseOpacity: 0.12 },
] as const;

/** 3 concentric nested auroral curtain arcs per pole within `64..76 deg` geomagnetic latitude. */
const AURORA_ARC_PROFILES = [
  { latDeg: 74.2, latWidth: 1.4, weight: 0.74, scaleMul: 0.92 },
  { latDeg: 69.8, latWidth: 2.1, weight: 1.00, scaleMul: 1.08 },
  { latDeg: 65.4, latWidth: 1.6, weight: 0.68, scaleMul: 0.96 },
] as const;

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Converts right-handed orthonormal basis `[X=T, Y=B, Z=N]` (columns) into XYZW quaternion. */
function basisToQuatXYZW(
  tx: number, ty: number, tz: number,
  bx: number, by: number, bz: number,
  nx: number, ny: number, nz: number,
  out: Float32Array, offset: number
): void {
  const trace = tx + by + nz;
  let qx: number, qy: number, qz: number, qw: number;
  if (trace > 0) {
    const s = 0.5 / Math.sqrt(trace + 1.0);
    qw = 0.25 / s; qx = (bz - ny) * s; qy = (nx - tz) * s; qz = (ty - bx) * s;
  } else if (tx > by && tx > nz) {
    const s = 2.0 * Math.sqrt(Math.max(1e-12, 1.0 + tx - by - nz));
    qw = (bz - ny) / s; qx = 0.25 * s; qy = (bx + ty) / s; qz = (nx + tz) / s;
  } else if (by > nz) {
    const s = 2.0 * Math.sqrt(Math.max(1e-12, 1.0 + by - tx - nz));
    qw = (nx - tz) / s; qx = (bx + ty) / s; qy = 0.25 * s; qz = (ny + bz) / s;
  } else {
    const s = 2.0 * Math.sqrt(Math.max(1e-12, 1.0 + nz - tx - by));
    qw = (ty - bx) / s; qx = (nx + tz) / s; qy = (ny + bz) / s; qz = 0.25 * s;
  }
  const invLen = 1.0 / (Math.hypot(qx, qy, qz, qw) || 1.0);
  out[offset] = qx * invLen;
  out[offset + 1] = qy * invLen;
  out[offset + 2] = qz * invLen;
  out[offset + 3] = qw * invLen;
}

function allocSplatBuffers(n: number): Required<ProceduralSplatData> {
  return {
    centers: new Float32Array(n * 3),
    scales: new Float32Array(n * 3),
    colors: new Float32Array(n * 3),
    quaternions: new Float32Array(n * 4),
    opacities: new Float32Array(n),
  };
}

/** Generates deterministic Fibonacci unit-sphere 2DGS planet surface surfels (`opacity = 1.0`). */
export function buildGlobeSurfaceProceduralSplats(
  count: number, seed: number = 1337, radius: number = 1.0
): Required<ProceduralSplatData> {
  const n = Math.max(0, Math.floor(count));
  const r = Number.isFinite(radius) && radius > 0 ? radius : 1.0;
  const data = allocSplatBuffers(n);
  const { centers, scales, colors, quaternions, opacities } = data;
  const rng = mulberry32((seed ^ 0x517cc1b7) >>> 0);
  const cellRadius = Math.sqrt((4 * Math.PI) / Math.max(1000, n));
  const baseTangentScale = 0.84 * cellRadius * r;
  const jitterAmp = cellRadius * 0.22;

  for (let i = 0; i < n; i++) {
    const t = (i + 0.5) / Math.max(1, n);
    const y = 1 - 2 * t;
    const radXZ = Math.sqrt(Math.max(0, 1 - y * y));
    const theta = GOLDEN_ANGLE * i;

    let nx = Math.cos(theta) * radXZ + (rng() - 0.5) * jitterAmp;
    let ny = y + (rng() - 0.5) * jitterAmp;
    let nz = Math.sin(theta) * radXZ + (rng() - 0.5) * jitterAmp;
    const invN = 1.0 / (Math.hypot(nx, ny, nz) || 1.0);
    nx *= invN; ny *= invN; nz *= invN;

    const i3 = i * 3;
    centers[i3] = nx * r; centers[i3 + 1] = ny * r; centers[i3 + 2] = nz * r;

    let ux = 0, uy = 1, uz = 0;
    if (Math.abs(ny) > 0.86) { ux = 1; uy = 0; uz = 0; }
    let t0x = uy * nz - uz * ny, t0y = uz * nx - ux * nz, t0z = ux * ny - uy * nx;
    const invT = 1.0 / (Math.hypot(t0x, t0y, t0z) || 1.0);
    t0x *= invT; t0y *= invT; t0z *= invT;
    const b0x = ny * t0z - nz * t0y, b0y = nz * t0x - nx * t0z, b0z = nx * t0y - ny * t0x;

    const ang = rng() * Math.PI * 2;
    const ca = Math.cos(ang), sa = Math.sin(ang);
    basisToQuatXYZW(
      t0x * ca + b0x * sa, t0y * ca + b0y * sa, t0z * ca + b0z * sa,
      b0x * ca - t0x * sa, b0y * ca - t0y * sa, b0z * ca - t0z * sa,
      nx, ny, nz, quaternions, i * 4
    );

    const radVar = baseTangentScale * (0.94 + rng() * 0.16);
    const aspect = 0.90 + rng() * 0.22;
    scales[i3] = radVar * aspect;
    scales[i3 + 1] = radVar / Math.sqrt(aspect);
    scales[i3 + 2] = radVar * 0.14;

    const micro = 0.97 + rng() * 0.06;
    colors[i3] = micro; colors[i3 + 1] = micro; colors[i3 + 2] = micro;
    opacities[i] = 1.0;
  }
  return data;
}

/** Generates deterministic 5-deck silky Fibonacci spherical cloud shells (`1.009..1.032 Rp`). */
export function buildGlobeCloudProceduralSplats(
  count: number, seed: number = 42, radius: number = 1.0
): Required<ProceduralSplatData> {
  const n = Math.max(0, Math.floor(count));
  const r = Number.isFinite(radius) && radius > 0 ? radius : 1.0;
  const data = allocSplatBuffers(n);
  const { centers, scales, colors, quaternions, opacities } = data;
  const rng = mulberry32((seed ^ 0x9e3779b9) >>> 0);
  const shellCount = GSL_CLOUD_SHELL_RADII.length;
  const densityScale = Math.sqrt(90_000 / Math.max(4_000, n));
  const seedPhase = (seed & 0xfff) * 0.0041;
  const perShellN = Math.max(1, Math.ceil(n / shellCount));

  for (let i = 0; i < n; i++) {
    const shellIdx = i % shellCount;
    const shellBase = GSL_CLOUD_SHELL_RADII[shellIdx];
    const prof = SHELL_PROFILES[shellIdx];
    const k = Math.floor(i / shellCount);
    const t = (k + 0.15 + rng() * 0.70) / perShellN;
    const y = 1 - 2 * t;
    const radXZ = Math.sqrt(Math.max(0, 1 - y * y));
    const theta = GOLDEN_ANGLE * k + shellIdx * 1.91371 + (rng() - 0.5) * 0.045 * densityScale;

    let nx = Math.cos(theta) * radXZ + (rng() - 0.5) * 0.036 * densityScale;
    let ny = y + (rng() - 0.5) * 0.028 * densityScale;
    let nz = Math.sin(theta) * radXZ + (rng() - 0.5) * 0.036 * densityScale;
    const invN = 1.0 / (Math.hypot(nx, ny, nz) || 1.0);
    nx *= invN; ny *= invN; nz *= invN;

    const alt = (shellBase + (rng() - 0.5) * prof.altJitter) * r;
    const i3 = i * 3;
    centers[i3] = nx * alt; centers[i3 + 1] = ny * alt; centers[i3 + 2] = nz * alt;

    let ux = 0, uy = 1, uz = 0;
    if (Math.abs(ny) > 0.92) { ux = 1; uy = 0; uz = 0; }
    let e0x = uy * nz - uz * ny, e0y = uz * nx - ux * nz, e0z = ux * ny - uy * nx;
    const invE = 1.0 / (Math.hypot(e0x, e0y, e0z) || 1.0);
    e0x *= invE; e0y *= invE; e0z *= invE;
    const m0x = ny * e0z - nz * e0y, m0y = nz * e0x - nx * e0z, m0z = nx * e0y - ny * e0x;

    const lon = Math.atan2(nz, nx);
    const hemi = ny >= 0 ? 1 : -1;
    const curlWave =
      (Math.sin(lon * 3.0 + ny * 5.6 + seedPhase + shellIdx * 0.65) * 0.68 +
       Math.sin(lon * 6.0 - ny * 8.4 + seedPhase * 1.7) * 0.32) * hemi;
    const shearYaw = curlWave * prof.curlBias * (0.45 + Math.abs(ny) * 0.95) + (rng() - 0.5) * prof.yawSpread;
    const ca = Math.cos(shearYaw), sa = Math.sin(shearYaw);
    basisToQuatXYZW(
      e0x * ca + m0x * sa, e0y * ca + m0y * sa, e0z * ca + m0z * sa,
      m0x * ca - e0x * sa, m0y * ca - e0y * sa, m0z * ca - e0z * sa,
      nx, ny, nz, quaternions, i * 4
    );

    const microVar = 0.72 + rng() * 0.54;
    const baseR = Math.min(0.020 * r, Math.max(0.0018 * r, prof.baseScale * densityScale * microVar * r));
    const latBand = Math.abs(ny);
    const zonalStretch = (prof.stretchBase + (1.0 - latBand) * prof.stretchLat) * (0.86 + rng() * 0.28);
    const meridScale = prof.merid * (0.80 + rng() * 0.34);

    scales[i3] = Math.min(0.068 * r, Math.max(0.0024 * r, baseR * zonalStretch));
    scales[i3 + 1] = Math.min(0.026 * r, Math.max(0.0014 * r, baseR * meridScale));
    scales[i3 + 2] = Math.max(0.0005 * r, baseR * prof.thick);

    colors[i3] = 1.0; colors[i3 + 1] = 1.0; colors[i3 + 2] = 1.0;
    opacities[i] = prof.baseOpacity;
  }
  return data;
}

/**
 * Generates 5 concentric turbulent gas-giant cloud decks (`0.988..1.024 Rp`, up to `450k`
 * soft zonal-aligned gas splats) with independent per-shell Fibonacci sampling + organic
 * jitter (zero equatorial banding). Shell altitude encodes deck depth `0..1` cleanly via radius.
 */
export function buildGlobeGasGiantProceduralSplats(
  count: number, seed: number = 777, radius: number = 1.0
): Required<ProceduralSplatData> {
  const n = Math.max(0, Math.floor(count));
  const r = Number.isFinite(radius) && radius > 0 ? radius : 1.0;
  const data = allocSplatBuffers(n);
  const { centers, scales, colors, quaternions, opacities } = data;
  const shellCount = GSL_GAS_GIANT_SHELL_RADII.length;
  const perShellN = Math.max(1, Math.ceil(n / shellCount));
  const densityScale = Math.sqrt(110_000 / Math.max(6_000, n));
  const seedPhase = (seed & 0xfff) * 0.0053;
  const shellRngs = GSL_GAS_GIANT_SHELL_RADII.map((_, s) =>
    mulberry32((seed ^ Math.imul(s + 1, 0x85ebca6b) ^ 0x27d4eb2d) >>> 0)
  );
  const shellOffsets = [0.0, 1.3719, 2.8491, 4.1937, 5.4213];

  for (let i = 0; i < n; i++) {
    const shellIdx = i % shellCount;
    const prof = GAS_SHELL_PROFILES[shellIdx];
    const rng = shellRngs[shellIdx];
    const k = Math.floor(i / shellCount);

    const t = Math.min(0.999999, Math.max(0.000001, (k + 0.08 + rng() * 0.84) / perShellN));
    const y = 1 - 2 * t;
    const radXZ = Math.sqrt(Math.max(0, 1 - y * y));
    const theta = GOLDEN_ANGLE * k + shellOffsets[shellIdx] + (rng() - 0.5) * 0.095 * densityScale;

    let nx = Math.cos(theta) * radXZ + (rng() - 0.5) * 0.044 * densityScale;
    let ny = y + (rng() - 0.5) * 0.032 * densityScale;
    let nz = Math.sin(theta) * radXZ + (rng() - 0.5) * 0.044 * densityScale;
    const invN = 1.0 / (Math.hypot(nx, ny, nz) || 1.0);
    nx *= invN; ny *= invN; nz *= invN;

    const alt = (GSL_GAS_GIANT_SHELL_RADII[shellIdx] + (rng() - 0.5) * prof.altJitter) * r;
    const i3 = i * 3;
    centers[i3] = nx * alt; centers[i3 + 1] = ny * alt; centers[i3 + 2] = nz * alt;

    let ux = 0, uy = 1, uz = 0;
    if (Math.abs(ny) > 0.94) { ux = 1; uy = 0; uz = 0; }
    let e0x = uy * nz - uz * ny, e0y = uz * nx - ux * nz, e0z = ux * ny - uy * nx;
    const invE = 1.0 / (Math.hypot(e0x, e0y, e0z) || 1.0);
    e0x *= invE; e0y *= invE; e0z *= invE;
    const m0x = ny * e0z - nz * e0y, m0y = nz * e0x - nx * e0z, m0z = nx * e0y - ny * e0x;

    const lon = Math.atan2(nz, nx);
    const khYaw = Math.sin(lon * 9.0 + ny * 11.0 + seedPhase + shellIdx * 0.9) * Math.sin(ny * 19.0) * prof.khBias
      + (rng() - 0.5) * prof.yawSpread;
    const ca = Math.cos(khYaw), sa = Math.sin(khYaw);
    basisToQuatXYZW(
      e0x * ca + m0x * sa, e0y * ca + m0y * sa, e0z * ca + m0z * sa,
      m0x * ca - e0x * sa, m0y * ca - e0y * sa, m0z * ca - e0z * sa,
      nx, ny, nz, quaternions, i * 4
    );

    const baseR = Math.min(0.032 * r, Math.max(0.0024 * r, prof.baseScale * densityScale * (0.78 + rng() * 0.44) * r));
    const eqFocus = 1.0 - Math.abs(ny) * 0.75;
    const zonalStretch = (prof.stretchBase + eqFocus * prof.stretchLat) * (0.85 + rng() * 0.30);
    scales[i3] = Math.min(0.095 * r, Math.max(0.0034 * r, baseR * zonalStretch));
    scales[i3 + 1] = Math.min(0.036 * r, Math.max(0.0020 * r, baseR * prof.merid * (0.82 + rng() * 0.32)));
    scales[i3 + 2] = Math.max(0.0007 * r, baseR * prof.thick);

    colors[i3] = 1.0; colors[i3 + 1] = 1.0; colors[i3 + 2] = 1.0;
    opacities[i] = prof.baseOpacity;
  }
  return data;
}

/**
 * Generates vertically stretched dipole field-line auroral curtain splats (`12k..80k`)
 * along BOTH North & South magnetic ovals (`+/-64..76 deg` geomagnetic lat, `11 deg` tilted
 * dipole axis, 3 nested curtain arcs per pole, `1.016..1.095 Rp`).
 */
export function buildGlobeAuroraProceduralSplats(
  count: number, seed: number = 901, radius: number = 1.0
): Required<ProceduralSplatData> {
  const n = Math.max(0, Math.floor(count));
  const r = Number.isFinite(radius) && radius > 0 ? radius : 1.0;
  const data = allocSplatBuffers(n);
  const { centers, scales, colors, quaternions, opacities } = data;
  const rng = mulberry32((seed ^ 0xa5a51357) >>> 0);
  const ct = Math.cos(GSL_AURORA_DIPOLE_TILT_RAD);
  const st = Math.sin(GSL_AURORA_DIPOLE_TILT_RAD);
  const altMin = GSL_AURORA_ALT_RANGE[0];
  const altSpan = GSL_AURORA_ALT_RANGE[1] - altMin;
  const densityScale = Math.sqrt(48_000 / Math.max(4_000, n));
  const perArcN = Math.max(1, Math.ceil(n / 6));
  const seedPhase = (seed & 0xfff) * 0.0067;

  for (let i = 0; i < n; i++) {
    const hemi = (i & 1) === 0 ? 1 : -1;
    const arcIdx = Math.floor(i / 2) % 3;
    const slot = Math.floor(i / 6);
    const arc = AURORA_ARC_PROFILES[arcIdx];

    const magLon = ((slot + rng() * 0.92) / perArcN) * Math.PI * 2 + arcIdx * 1.18 + (hemi < 0 ? 0.52 : 0.0);
    const ovalWave = Math.sin(magLon * 2.0 + seedPhase + arcIdx * 1.4) * 0.95
      + Math.cos(magLon * 5.0 - seedPhase * 1.3 + hemi) * 0.55;
    const latDeg = Math.min(76.0, Math.max(64.0, arc.latDeg + ovalWave + (rng() - 0.5) * arc.latWidth));
    const latRad = latDeg * DEG_TO_RAD * hemi;

    const hFrac = Math.pow(rng(), 1.12);
    const alt = (altMin + hFrac * altSpan) * r;
    const cLat = Math.cos(latRad), sLat = Math.sin(latRad);
    const cLon = Math.cos(magLon), sLon = Math.sin(magLon);

    // Dipole radial, poleward meridional, azimuthal oval tangent, and outward dipole field line
    const rx = cLat * cLon, ry = sLat, rz = cLat * sLon;
    const lx = -sLat * cLon, ly = cLat, lz = -sLat * sLon;
    const radW = 2.0 * Math.abs(sLat), merW = -cLat * hemi;
    let uxM = rx * radW + lx * merW, uyM = ry * radW + ly * merW, uzM = rz * radW + lz * merW;
    const invU = 1.0 / (Math.hypot(uxM, uyM, uzM) || 1.0);
    uxM *= invU; uyM *= invU; uzM *= invU;

    // Rotate from 11-deg tilted dipole frame into planet-local coordinates
    const nx = rx * ct + ry * st, ny = -rx * st + ry * ct, nz = rz;
    const tx = -sLon * ct, ty = sLon * st, tz = cLon;
    const ux = uxM * ct + uyM * st, uy = -uxM * st + uyM * ct, uz = uzM;

    let wx = ty * uz - tz * uy, wy = tz * ux - tx * uz, wz = tx * uy - ty * ux;
    const invW = 1.0 / (Math.hypot(wx, wy, wz) || 1.0);
    wx *= invW; wy *= invW; wz *= invW;

    const i3 = i * 3;
    centers[i3] = nx * alt; centers[i3 + 1] = ny * alt; centers[i3 + 2] = nz * alt;
    basisToQuatXYZW(tx, ty, tz, ux, uy, uz, wx, wy, wz, quaternions, i * 4);

    const azimScale = Math.min(0.024 * r, Math.max(0.0038 * r, 0.0078 * densityScale * arc.scaleMul * (0.78 + rng() * 0.48) * r));
    scales[i3] = azimScale;
    scales[i3 + 1] = Math.min(0.044 * r, Math.max(0.011 * r, azimScale * (2.6 + hFrac * 1.45) * (0.85 + rng() * 0.35)));
    scales[i3 + 2] = Math.max(0.0014 * r, azimScale * (0.28 + rng() * 0.16));

    // Pass `(arcNorm, hFrac, rayPhase)` cleanly to `createGslGlobeAuroraModifier`
    colors[i3] = arcIdx * 0.5; colors[i3 + 1] = hFrac; colors[i3 + 2] = rng();
    const vEnv = Math.min(1.0, hFrac / 0.12) * Math.max(0.18, 1.0 - Math.pow(hFrac, 1.55) * 0.78);
    opacities[i] = Math.min(0.46, Math.max(0.08, 0.34 * arc.weight * vEnv));
  }
  return data;
}

export function generateGslGlobeWorkerData(params: GslGlobeWorkerParams): Required<ProceduralSplatData> {
  const count = Math.max(0, Math.floor(params.count ?? 0));
  const radius = params.radius ?? 1.0;
  switch (params.kind) {
    case 'surface': return buildGlobeSurfaceProceduralSplats(count, params.seed ?? 1337, radius);
    case 'gas-giant': return buildGlobeGasGiantProceduralSplats(count, params.seed ?? 777, radius);
    case 'aurora': return buildGlobeAuroraProceduralSplats(count, params.seed ?? 901, radius);
    default: return buildGlobeCloudProceduralSplats(count, params.seed ?? 42, radius);
  }
}

const isDedicatedWorker =
  typeof self !== 'undefined' &&
  typeof (self as unknown as { document?: unknown }).document === 'undefined' &&
  typeof (self as unknown as { postMessage?: unknown }).postMessage === 'function';

if (isDedicatedWorker) {
  const workerScope = self as unknown as {
    postMessage: (msg: unknown, transfer?: Transferable[]) => void;
    onmessage: ((ev: MessageEvent<GslGlobeWorkerParams>) => void) | null;
  };
  workerScope.onmessage = (ev: MessageEvent<GslGlobeWorkerParams>) => {
    try {
      const data = generateGslGlobeWorkerData(ev.data);
      workerScope.postMessage(data, [
        data.centers.buffer, data.scales.buffer, data.colors.buffer,
        data.quaternions.buffer, data.opacities.buffer,
      ]);
    } catch (err) {
      workerScope.postMessage(err instanceof Error ? err : new Error(String(err)));
    }
  };
}
