/**
 * Zook Astro — Procedural Orbital Globe Gaussian Splat Web Worker
 *
 * Off-thread generator for `gaussian-splat-lite`'s `ProceduralSplats` worker
 * protocol (`new ProceduralSplats(() => new Worker(new URL('./gslGlobeWorker.ts',
 * import.meta.url), { type: 'module' }), params)`).
 *
 * Generates zero-copy transferable `Float32Array` buffers for:
 *  - `'surface'`: Fibonacci unit-sphere super-Gaussian 2DGS surfels oriented
 *    tangent to the outward radial normal (local X/Y in tangent plane, local Z
 *    = outward normal), thin pancake scales, `opacity = 1.0`.
 *  - `'clouds'`: 3 stratified Fibonacci shells (`1.010, 1.017, 1.026` Rp) of
 *    anisotropic zonally-stretched volumetric cloud ellipsoids.
 */

import type { ProceduralSplatData } from 'gaussian-splat-lite';

export type GslGlobeWorkerKind = 'surface' | 'clouds';

export interface GslGlobeWorkerParams {
  kind: GslGlobeWorkerKind;
  count: number;
  seed: number;
  radius?: number;
}

export const GSL_CLOUD_SHELL_RADII = [1.010, 1.017, 1.026] as const;

const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));

/** Deterministic Mulberry32 PRNG for reproducible Fibonacci distributions. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Converts a right-handed orthonormal basis `[X=T, Y=B, Z=N]` (columns) into a
 * normalized XYZW quaternion using Shepperd's numerically stable method.
 */
function basisToQuatXYZW(
  tx: number, ty: number, tz: number,
  bx: number, by: number, bz: number,
  nx: number, ny: number, nz: number,
  out: Float32Array,
  offset: number
): void {
  const m00 = tx, m01 = bx, m02 = nx;
  const m10 = ty, m11 = by, m12 = ny;
  const m20 = tz, m21 = bz, m22 = nz;
  const trace = m00 + m11 + m22;

  let qx: number;
  let qy: number;
  let qz: number;
  let qw: number;

  if (trace > 0) {
    const s = 0.5 / Math.sqrt(trace + 1.0);
    qw = 0.25 / s;
    qx = (m21 - m12) * s;
    qy = (m02 - m20) * s;
    qz = (m10 - m01) * s;
  } else if (m00 > m11 && m00 > m22) {
    const s = 2.0 * Math.sqrt(Math.max(1e-12, 1.0 + m00 - m11 - m22));
    qw = (m21 - m12) / s;
    qx = 0.25 * s;
    qy = (m01 + m10) / s;
    qz = (m02 + m20) / s;
  } else if (m11 > m22) {
    const s = 2.0 * Math.sqrt(Math.max(1e-12, 1.0 + m11 - m00 - m22));
    qw = (m02 - m20) / s;
    qx = (m01 + m10) / s;
    qy = 0.25 * s;
    qz = (m12 + m21) / s;
  } else {
    const s = 2.0 * Math.sqrt(Math.max(1e-12, 1.0 + m22 - m00 - m11));
    qw = (m10 - m01) / s;
    qx = (m02 + m20) / s;
    qy = (m12 + m21) / s;
    qz = 0.25 * s;
  }

  const invLen = 1.0 / (Math.hypot(qx, qy, qz, qw) || 1.0);
  out[offset] = qx * invLen;
  out[offset + 1] = qy * invLen;
  out[offset + 2] = qz * invLen;
  out[offset + 3] = qw * invLen;
}

/**
 * Generates deterministic Fibonacci unit-sphere 2DGS planet surface surfels:
 * - Local X/Y lie strictly in the sphere tangent plane (randomized roll).
 * - Local Z equals the outward radial normal.
 * - Flat thin pancake scales sized to tile seamlessly with `shapeAmount = 0.85`.
 * - `opacities` initialized to `1.0` for solid super-Gaussian coverage.
 */
export function buildGlobeSurfaceProceduralSplats(
  count: number,
  seed: number = 1337,
  radius: number = 1.0
): Required<ProceduralSplatData> {
  const n = Math.max(0, Math.floor(count));
  const r = Number.isFinite(radius) && radius > 0 ? radius : 1.0;

  const centers = new Float32Array(n * 3);
  const scales = new Float32Array(n * 3);
  const colors = new Float32Array(n * 3);
  const quaternions = new Float32Array(n * 4);
  const opacities = new Float32Array(n);

  const rng = mulberry32((seed ^ 0x517cc1b7) >>> 0);
  const cellRadius = Math.sqrt((4 * Math.PI) / Math.max(1000, n));
  // Sized for 1-sigma 3DGS with super-Gaussian shapeAmount=0.85 -> solid overlap, zero holes.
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
    nx *= invN;
    ny *= invN;
    nz *= invN;

    const i3 = i * 3;
    centers[i3] = nx * r;
    centers[i3 + 1] = ny * r;
    centers[i3 + 2] = nz * r;

    // Build orthonormal tangent basis (T0, B0) around outward normal N.
    let ux = 0, uy = 1, uz = 0;
    if (Math.abs(ny) > 0.86) {
      ux = 1; uy = 0; uz = 0;
    }
    // T0 = normalize(U x N)
    let t0x = uy * nz - uz * ny;
    let t0y = uz * nx - ux * nz;
    let t0z = ux * ny - uy * nx;
    const invT = 1.0 / (Math.hypot(t0x, t0y, t0z) || 1.0);
    t0x *= invT;
    t0y *= invT;
    t0z *= invT;

    // B0 = N x T0
    const b0x = ny * t0z - nz * t0y;
    const b0y = nz * t0x - nx * t0z;
    const b0z = nx * t0y - ny * t0x;

    // Randomize tangent roll to prevent visible Fibonacci spiral artifacts.
    const ang = rng() * Math.PI * 2;
    const ca = Math.cos(ang);
    const sa = Math.sin(ang);
    const tx = t0x * ca + b0x * sa;
    const ty = t0y * ca + b0y * sa;
    const tz = t0z * ca + b0z * sa;
    const bx = b0x * ca - t0x * sa;
    const by = b0y * ca - t0y * sa;
    const bz = b0z * ca - t0z * sa;

    basisToQuatXYZW(tx, ty, tz, bx, by, bz, nx, ny, nz, quaternions, i * 4);

    const radVar = baseTangentScale * (0.94 + rng() * 0.16);
    const aspect = 0.90 + rng() * 0.22;
    scales[i3] = radVar * aspect;
    scales[i3 + 1] = radVar / Math.sqrt(aspect);
    scales[i3 + 2] = radVar * 0.14; // Thin flat pancake normal thickness

    const micro = 0.97 + rng() * 0.06;
    colors[i3] = micro;
    colors[i3 + 1] = micro;
    colors[i3 + 2] = micro;

    opacities[i] = 1.0;
  }

  return { centers, scales, colors, quaternions, opacities };
}

/**
 * Generates deterministic 3-deck Fibonacci spherical cloud shells
 * (`1.010, 1.017, 1.026` Rp) with anisotropic zonally-stretched ellipsoids
 * for trade-wind, cyclone, and high-cirrus planetary band realism.
 */
export function buildGlobeCloudProceduralSplats(
  count: number,
  seed: number = 42,
  radius: number = 1.0
): Required<ProceduralSplatData> {
  const n = Math.max(0, Math.floor(count));
  const r = Number.isFinite(radius) && radius > 0 ? radius : 1.0;

  const centers = new Float32Array(n * 3);
  const scales = new Float32Array(n * 3);
  const colors = new Float32Array(n * 3);
  const quaternions = new Float32Array(n * 4);
  const opacities = new Float32Array(n);

  const rng = mulberry32((seed ^ 0x9e3779b9) >>> 0);
  const densityScale = Math.sqrt(28_000 / Math.max(2000, n));

  for (let i = 0; i < n; i++) {
    const shellIdx = i % 3;
    const shellBase = GSL_CLOUD_SHELL_RADII[shellIdx];
    const t = (i + 0.5) / Math.max(1, n);
    const y = 1 - 2 * t;
    const radXZ = Math.sqrt(Math.max(0, 1 - y * y));
    const theta = GOLDEN_ANGLE * i + shellIdx * 2.0943951;

    const jx = (rng() - 0.5) * 0.038 * densityScale;
    const jy = (rng() - 0.5) * 0.026 * densityScale;
    const jz = (rng() - 0.5) * 0.038 * densityScale;
    let nx = Math.cos(theta) * radXZ + jx;
    let ny = y + jy;
    let nz = Math.sin(theta) * radXZ + jz;
    const invN = 1.0 / (Math.hypot(nx, ny, nz) || 1.0);
    nx *= invN;
    ny *= invN;
    nz *= invN;

    const alt = (shellBase + (rng() - 0.5) * 0.0028) * r;
    const i3 = i * 3;
    centers[i3] = nx * alt;
    centers[i3 + 1] = ny * alt;
    centers[i3 + 2] = nz * alt;

    // Local X = zonal East-West trade-wind tangent, Local Y = meridional, Local Z = outward normal.
    let ux = 0, uy = 1, uz = 0;
    if (Math.abs(ny) > 0.92) {
      ux = 1; uy = 0; uz = 0;
    }
    let e0x = uy * nz - uz * ny;
    let e0y = uz * nx - ux * nz;
    let e0z = ux * ny - uy * nx;
    const invE = 1.0 / (Math.hypot(e0x, e0y, e0z) || 1.0);
    e0x *= invE;
    e0y *= invE;
    e0z *= invE;

    const m0x = ny * e0z - nz * e0y;
    const m0y = nz * e0x - nx * e0z;
    const m0z = nx * e0y - ny * e0x;

    // Subtle wind-shear yaw so zonal bands break organically into swirls.
    const shearYaw = (rng() - 0.5) * 0.52;
    const ca = Math.cos(shearYaw);
    const sa = Math.sin(shearYaw);
    const tx = e0x * ca + m0x * sa;
    const ty = e0y * ca + m0y * sa;
    const tz = e0z * ca + m0z * sa;
    const bx = m0x * ca - e0x * sa;
    const by = m0y * ca - e0y * sa;
    const bz = m0z * ca - e0z * sa;

    basisToQuatXYZW(tx, ty, tz, bx, by, bz, nx, ny, nz, quaternions, i * 4);

    const isCirrus = shellIdx === 2;
    const baseR = (isCirrus ? 0.019 : shellIdx === 1 ? 0.014 : 0.011) * densityScale * r;
    const latBand = Math.abs(ny);
    const zonalStretch = (isCirrus ? 2.05 : 1.38 + (1.0 - latBand) * 0.36) * (0.86 + rng() * 0.30);
    const meridScale = (isCirrus ? 0.68 : 0.88) * (0.84 + rng() * 0.32);
    const thickRatio = isCirrus ? 0.14 : shellIdx === 1 ? 0.22 : 0.28;

    scales[i3] = Math.min(0.056 * r, Math.max(0.004 * r, baseR * zonalStretch));
    scales[i3 + 1] = Math.min(0.036 * r, Math.max(0.003 * r, baseR * meridScale));
    scales[i3 + 2] = Math.max(0.0012 * r, baseR * thickRatio);

    colors[i3] = 1.0;
    colors[i3 + 1] = 1.0;
    colors[i3 + 2] = 1.0;

    opacities[i] = 0.85;
  }

  return { centers, scales, colors, quaternions, opacities };
}

export function generateGslGlobeWorkerData(
  params: GslGlobeWorkerParams
): Required<ProceduralSplatData> {
  const count = Math.max(0, Math.floor(params.count ?? 0));
  const seed = params.seed ?? (params.kind === 'surface' ? 1337 : 42);
  const radius = params.radius ?? 1.0;
  return params.kind === 'surface'
    ? buildGlobeSurfaceProceduralSplats(count, seed, radius)
    : buildGlobeCloudProceduralSplats(count, seed, radius);
}

// Attach DedicatedWorker message handler strictly in Web Worker environments.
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
      const transfer: Transferable[] = [
        data.centers.buffer,
        data.scales.buffer,
        data.colors.buffer,
        data.quaternions.buffer,
        data.opacities.buffer,
      ];
      workerScope.postMessage(data, transfer);
    } catch (err) {
      workerScope.postMessage(
        err instanceof Error ? err : new Error(String(err))
      );
    }
  };
}
