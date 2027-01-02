/**
 * Zook Astro — Pre-Baked `#wind-maple` 15-Archetype Full-3DGS Tree Wood & Root Templates
 *
 * Direct port of `WilliamLiu-1997/Gaussian-Splat-Lite` (`wind-maple/wood.js` & `branches.js`, Apache-2.0):
 *   - 5 biomes × 3 variants = 15 unit-height (`y ∈ [0, 1]`) curved trunks, flared buttress roots,
 *     and smooth primary/secondary branch collars (`8,192` splats/arch = `122,880` total, ~3.9 MB).
 *   - Continuous parallel-transported spline frames, buttress fluting, twisting bark fissures/plates,
 *     root-collar moss & lichen tags (`posMeta.w > 0`), bark shade (`posMeta.w < 0`), and `orient(lx,ly,lz)`
 *     encoding the fissured bark surface normal into unit-quaternion local `+Z`.
 */

import { clamp, lerp } from '../../../math/mathUtils';

export const TREE_WOOD_SPLATS_PER_ARCH = 8_192;
export const TREE_WOOD_TOTAL_SPLATS = 15 * TREE_WOOD_SPLATS_PER_ARCH;

export interface TreeWoodTemplateData {
  posMeta: Float32Array;
  attrs: Uint32Array;
  splatsPerArch: number;
  totalSplats: number;
}

const ARCH_COUNT = 15;
const TAU = Math.PI * 2;
const GRAIN = 1.45;
const STRATA_AZ = 8;
const STRATA_Y = 4;
const STRATA_COUNT = STRATA_AZ * STRATA_Y;
const LOD_WAVES = 64;

type V3 = [number, number, number];
interface Stem {
  pts: V3[];
  r0: number;
  r1: number;
  id: number;
  total: number;
  cumLen: number[];
  isRoot: boolean;
  junction?: { radius: number; length: number; fine: boolean };
}

const f16F32 = new Float32Array(1);
const f16U32 = new Uint32Array(f16F32.buffer);

function f32ToF16(val: number): number {
  f16F32[0] = val;
  const x = f16U32[0];
  const sign = (x >>> 16) & 0x8000;
  const exp = ((x >>> 23) & 0xff) - 112;
  let mant = x & 0x007fffff;
  if (exp <= 0) {
    if (exp < -10) return sign;
    return sign | ((((mant | 0x00800000) >>> (1 - exp)) + 0x00001000) >>> 13);
  }
  if (exp === 143) return sign | 0x7c00 | (mant ? 1 : 0);
  mant += 0x00001000;
  if (mant & 0x00800000) return sign | (exp + 1 >= 31 ? 0x7c00 : (exp + 1) << 10);
  return sign | (exp >= 31 ? 0x7c00 : (exp << 10) | (mant >>> 13));
}

function pack2x16Float(x: number, y: number): number {
  return (f32ToF16(x) | (f32ToF16(y) << 16)) >>> 0;
}

class FastRng {
  private s: number;
  constructor(seed: number) {
    let x = (seed | 0) ^ 0x9e3779b9;
    x = Math.imul(x ^ (x >>> 16), 0x85ebca6b);
    x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35);
    this.s = ((x ^ (x >>> 16)) >>> 0) || 0x6d2b79f5;
  }
  next(): number {
    let x = this.s;
    x ^= x << 13; x ^= x >>> 17; x ^= x << 5;
    this.s = x >>> 0;
    return this.s * 2.3283064365386963e-10;
  }
  rnd(): number { return this.next() * 2 - 1; }
  range(lo: number, hi: number): number { return lo + (hi - lo) * this.next(); }
}

function hash2(i: number, j: number): number {
  let h = Math.imul(i, 1597334677) ^ Math.imul(j, 3812015801);
  h = Math.imul(h ^ (h >>> 16), 2246822519);
  return ((h ^ (h >>> 13)) & 65535) / 32767.5 - 1;
}

function noise2(x: number, y: number): number {
  const i = Math.floor(x), j = Math.floor(y);
  const fx = x - i, fy = y - j;
  const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
  const a = hash2(i, j), b = hash2(i + 1, j), c = hash2(i, j + 1), d = hash2(i + 1, j + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

const sat = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (v: V3): V3 => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
const bez3 = (p0: V3, p1: V3, p2: V3, t: number): V3 => {
  const u = 1 - t;
  return [
    u * u * p0[0] + 2 * u * t * p1[0] + t * t * p2[0],
    u * u * p0[1] + 2 * u * t * p1[1] + t * t * p2[1],
    u * u * p0[2] + 2 * u * t * p1[2] + t * t * p2[2],
  ];
};

function sideAxis(d: V3): V3 {
  const ref: V3 = Math.abs(d[1]) < 0.85 ? [0, 1, 0] : [1, 0, 0];
  return norm(cross(d, ref));
}

function makeStem(pts: V3[], r0: number, r1: number, id: number, isRoot = false, fine = false): Stem {
  const cumLen = [0];
  let total = 0;
  for (let i = 1; i < pts.length; i++) {
    total += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1], pts[i][2] - pts[i - 1][2]);
    cumLen.push(total);
  }
  return {
    pts, r0, r1, id, total: Math.max(total, 1e-4), cumLen, isRoot,
    junction: id > 0 ? { radius: r0 * (isRoot ? 1.05 : 1.18), length: 0.22, fine } : undefined,
  };
}

function sampleCurve(p0: V3, p1: V3, p2: V3, segs: number): V3[] {
  const pts: V3[] = [];
  for (let i = 0; i <= segs; i++) pts.push(bez3(p0, p1, p2, i / segs));
  return pts;
}

/** Exact `wind-maple/wood.js` radius flare & collar easing in unit-tree coordinates. */
function radiusAt(st: Stem, t: number): number {
  let base = lerp(st.r1, st.r0, Math.pow(1 - t, 1.25));
  if (st.id === 0) {
    base *= 1 + 1.05 * Math.exp(-t * 13) + 0.14 * Math.exp(-((t - 0.25) ** 2) * 380);
  } else if (!st.isRoot) {
    base *= 1 + 0.24 * Math.exp(-t * 18);
  }
  if (st.junction?.fine) {
    return lerp(st.r1 * 0.94, st.junction.radius, Math.pow(1 - t, 1.15)) * (1 + 0.025 * Math.sin(t * 17) * Math.sin(t * Math.PI));
  }
  if (st.junction && t < st.junction.length) {
    const u = t / st.junction.length;
    base = lerp(st.junction.radius, base, u * (2 - u));
  }
  return Math.max(0.0025, base);
}

/** Exact `wind-maple/wood.js` `put` + `orient(lx, ly, lz)` packing bark normal into local `+Z`. */
function packWoodSplat(
  posOut: Float32Array, attrOut: Uint32Array, idx: number,
  px: number, py: number, pz: number, metaVal: number,
  dir: V3, nrm: V3, sx: number, sy: number, sz: number, hash01: number
): void {
  const vx = dir[0], vy = dir[1], vz = dir[2];
  let qy = 0, qz = 0, qw = 1;
  if (vx < -0.999999) {
    qz = 1;
  } else {
    const f = 1 / Math.sqrt(Math.max(1e-6, 2 + 2 * vx));
    qy = -vz * f; qz = vy * f; qw = (1 + vx) * f;
  }
  const dy = -2 * qz * qw * nrm[0] + (1 - 2 * qz * qz) * nrm[1] + 2 * qy * qz * nrm[2];
  const dz = 2 * qy * qw * nrm[0] + 2 * qy * qz * nrm[1] + (1 - 2 * qy * qy) * nrm[2];
  const half = Math.atan2(-dy, dz) * 0.5;
  const c = Math.cos(half), s = Math.sin(half);
  const ox = qw * s, oy = qy * c + qz * s, oz = qz * c - qy * s, ow = qw * c;
  const inv = 1 / (Math.hypot(ox, oy, oz, ow) || 1);

  const o = idx * 4;
  posOut[o] = clamp(px, -0.98, 0.98);
  posOut[o + 1] = clamp(py, 0.0, 1.0);
  posOut[o + 2] = clamp(pz, -0.98, 0.98);
  posOut[o + 3] = metaVal;
  attrOut[o] = pack2x16Float(ox * inv, oy * inv);
  attrOut[o + 1] = pack2x16Float(oz * inv, ow * inv);
  attrOut[o + 2] = pack2x16Float(clamp(sx, 0.004, 0.055), clamp(sy, 0.0025, 0.042));
  attrOut[o + 3] = pack2x16Float(clamp(sz, 0.0025, 0.042), clamp(hash01, 0, 1));
}

/** Build 15 biome-aligned curved trunk + root + limb skeletons matching `gslTreeArchetypeBake.ts`. */
function buildWoodSkeleton(rng: FastRng, biome: number, v: number): { stems: Stem[]; cx: number; cz: number; barkBaseR: number } {
  const stems: Stem[] = [];
  const rot = (biome * 1.37 + v * 2.1) % TAU;
  const push = (pts: V3[], r0: number, r1: number, isRoot = false, fine = false) => {
    stems.push(makeStem(pts, r0, r1, stems.length, isRoot, fine));
  };

  if (biome === 0) {
    // Subarctic Conifer: curved spire trunk + flared basal roots + whorl boughs
    const lean = v === 0 ? 0.020 : v === 1 ? -0.025 : 0.015;
    const t1x = v === 1 ? 0.015 : -0.010;
    const trunkPts = sampleCurve([0, 0.0, 0], [t1x, 0.48, -0.010], [lean, 0.94, 0], 10);
    push(trunkPts, 0.036, 0.005);
    for (let i = 0; i < 6; i++) {
      const a = rot + (i / 6) * TAU + rng.rnd() * 0.16;
      const r = rng.range(0.08, 0.14);
      push(sampleCurve([0, 0.085, 0], [Math.cos(a) * r * 0.55, 0.040, Math.sin(a) * r * 0.55], [Math.cos(a) * r, 0.005, Math.sin(a) * r], 4), 0.020, 0.006, true);
    }
    const wMul = v === 1 ? 1.18 : v === 2 ? 0.90 : 1.0;
    for (let tier = 0; tier < 5; tier++) {
      const bt = clamp((0.22 + tier * 0.13) / 0.94, 0, 1);
      const tcx = bez3([0, 0, 0], [t1x, 0.48, -0.010], [lean, 0.94, 0], bt);
      const tr = (0.16 - tier * 0.024) * wMul;
      const bN = tier >= 4 ? 3 : 4;
      for (let b = 0; b < bN; b++) {
        const ba = rot + tier * 0.62 + (b / bN) * TAU;
        push(sampleCurve(tcx, [tcx[0] + Math.cos(ba) * tr * 0.55, tcx[1] - 0.045, tcx[2] + Math.sin(ba) * tr * 0.55],
          [tcx[0] + Math.cos(ba) * tr, clamp(tcx[1] - 0.018, 0.08, 0.92), tcx[2] + Math.sin(ba) * tr], 4), 0.012 - tier * 0.0014, 0.004, false, true);
      }
    }
    return { stems, cx: lean * 0.5, cz: 0, barkBaseR: 0.036 };
  }

  if (biome === 1) {
    // Temperate Broadleaf (Oak / Maple / Twin-Fork Birch) — sinuous bole + spreading roots + arching limbs
    const forkH = v === 2 ? 0.34 : v === 1 ? 0.46 : 0.42;
    const swayX = v === 1 ? 0.045 : v === 2 ? -0.050 : 0.025;
    const limbN = v === 2 ? 4 : 5;
    const spread = v === 0 ? 0.31 : v === 1 ? 0.26 : 0.25;
    const crownY = v === 1 ? 0.72 : v === 2 ? 0.70 : 0.68;
    const rBase = v === 0 ? 0.048 : v === 2 ? 0.034 : 0.044;
    const trunkPts = sampleCurve([-0.02, 0.0, 0.0], [swayX * 0.35, forkH * 0.55, 0.018], [swayX, forkH, 0.0], 10);
    push(trunkPts, rBase, rBase * 0.48);
    // 10 spreading `wind-maple` buttress roots anchoring cleanly into ground
    for (let i = 0; i < 10; i++) {
      const a = rot + (i / 10) * TAU + rng.rnd() * 0.18;
      const r = rng.range(0.11, 0.21);
      push(sampleCurve([-0.015, 0.105, 0], [Math.cos(a) * r * 0.52, 0.045, Math.sin(a) * r * 0.52], [Math.cos(a) * r, 0.004, Math.sin(a) * r], 5), rBase * 0.46, 0.007, true);
    }
    // Primary + secondary arching limbs matching `gslTreeArchetypeBake.ts`
    for (let i = 0; i < limbN; i++) {
      const a = rot + (i / limbN) * TAU, ca = Math.cos(a), sa = Math.sin(a);
      const pm: V3 = [swayX + ca * spread * 0.52, forkH + (crownY - forkH) * 0.58, sa * spread * 0.52];
      const pe: V3 = [swayX + ca * spread, crownY - 0.03 + (i % 2) * 0.06, sa * spread];
      push(sampleCurve([swayX, forkH * 0.92, 0], pm, pe, 7), rBase * 0.44, 0.008);
      for (let si = 0; si < 2; si++) {
        const a2 = a + (si === 0 ? 0.56 : -0.56), c2 = Math.cos(a2), s2 = Math.sin(a2);
        const s0: V3 = [lerp(pm[0], pe[0], 0.28), lerp(pm[1], pe[1], 0.28), lerp(pm[2], pe[2], 0.28)];
        const se: V3 = [s0[0] + c2 * 0.145, s0[1] + 0.145 + si * 0.035, s0[2] + s2 * 0.145];
        push(sampleCurve(s0, [s0[0] + c2 * 0.075, s0[1] + 0.095, s0[2] + s2 * 0.075], se, 5), 0.014, 0.005, false, true);
      }
    }
    push(sampleCurve([swayX, forkH, 0], [swayX * 1.08, crownY + 0.04, 0.014], [swayX * 0.92, crownY + 0.19, -0.010], 7), rBase * 0.34, 0.006);
    return { stems, cx: swayX, cz: 0, barkBaseR: rBase };
  }

  if (biome === 2) {
    if (v === 1) {
      // Curved ringed palm trunk ending precisely at (0.138, 0.80, -0.028)
      push(sampleCurve([0, 0.0, 0], [0.055, 0.42, -0.012], [0.138, 0.80, -0.028], 12), 0.042, 0.022);
      for (let i = 0; i < 6; i++) {
        const a = rot + (i / 6) * TAU;
        push(sampleCurve([0, 0.06, 0], [Math.cos(a) * 0.07, 0.03, Math.sin(a) * 0.07], [Math.cos(a) * 0.12, 0.004, Math.sin(a) * 0.12], 4), 0.018, 0.006, true);
      }
      return { stems, cx: 0.07, cz: -0.014, barkBaseR: 0.042 };
    }
    // Buttressed Kapok / Stilt-rooted Mangrove
    const leanX = v === 2 ? -0.04 : 0.03, topY = v === 2 ? 0.74 : 0.70;
    const rBase = v === 0 ? 0.056 : 0.042;
    push(sampleCurve([0, 0, 0], [leanX * 0.5, topY * 0.55, 0.01], [leanX, topY, 0], 10), rBase, 0.018);
    const rootN = v === 2 ? 8 : 7;
    const rootH = v === 2 ? 0.24 : 0.16;
    for (let i = 0; i < rootN; i++) {
      const a = rot + (i / rootN) * TAU, r = rng.range(0.14, 0.24);
      push(sampleCurve([leanX * 0.15, rootH, 0], [Math.cos(a) * r * 0.58, rootH * 0.48, Math.sin(a) * r * 0.58], [Math.cos(a) * r, 0.004, Math.sin(a) * r], 5), rBase * 0.40, 0.008, true);
    }
    for (let i = 0; i < 5; i++) {
      const a = rot + (i / 5) * TAU, sp = v === 2 ? 0.28 : 0.34;
      push(sampleCurve([leanX * 0.85, topY * 0.82, 0], [leanX + Math.cos(a) * sp * 0.55, topY + 0.02, Math.sin(a) * sp * 0.55], [leanX + Math.cos(a) * sp, topY + 0.06, Math.sin(a) * sp], 6), 0.018, 0.006);
    }
    return { stems, cx: leanX, cz: 0, barkBaseR: rBase };
  }

  if (biome === 3) {
    // Savanna Umbrella Acacia / Wide Baobab / Dual-Parasol Thorn
    const forkH = v === 1 ? 0.56 : 0.44, topY = v === 1 ? 0.78 : 0.72;
    const rBase = v === 1 ? 0.088 : 0.036;
    push(sampleCurve([0, 0, 0], [0.02, forkH * 0.52, -0.01], [0.0, forkH, 0.0], 10), rBase, rBase * 0.54);
    for (let i = 0; i < 7; i++) {
      const a = rot + (i / 7) * TAU, r = rng.range(0.11, 0.18);
      push(sampleCurve([0, 0.09, 0], [Math.cos(a) * r * 0.55, 0.035, Math.sin(a) * r * 0.55], [Math.cos(a) * r, 0.004, Math.sin(a) * r], 4), rBase * 0.36, 0.007, true);
    }
    for (let i = 0; i < 5; i++) {
      const a = rot + (i / 5) * TAU, sp = v === 1 ? 0.22 : 0.36;
      push(sampleCurve([0, forkH * 0.94, 0], [Math.cos(a) * sp * 0.55, lerp(forkH, topY, 0.65), Math.sin(a) * sp * 0.55], [Math.cos(a) * sp, topY, Math.sin(a) * sp], 6), rBase * 0.34, 0.006);
    }
    return { stems, cx: 0, cz: 0, barkBaseR: rBase };
  }

  // Biome 4: Multi-stemmed gnarled chaparral / juniper / flowering heath shrub wood
  for (let i = 0; i < 5; i++) {
    const a = rot + (i / 5) * TAU + rng.rnd() * 0.22, sp = rng.range(0.14, 0.24), topY = rng.range(0.32, 0.46);
    push(sampleCurve([0, 0.0, 0], [Math.cos(a) * sp * 0.45, topY * 0.56, Math.sin(a) * sp * 0.45], [Math.cos(a) * sp, topY, Math.sin(a) * sp], 6), 0.018, 0.005);
  }
  return { stems, cx: 0, cz: 0, barkBaseR: 0.020 };
}

function skinSkeleton(
  rng: FastRng, stems: Stem[], seed: number, outPos: Float32Array, outAttr: Uint32Array, cx: number, cz: number
): void {
  // Compute surface-area weights so all `TREE_WOOD_SPLATS_PER_ARCH` splats distribute evenly.
  const weights = stems.map((st) => {
    let area = 0;
    for (let i = 0; i < 8; i++) area += radiusAt(st, (i + 0.5) / 8) * (st.total / 8);
    return Math.max(area, 1e-4);
  });
  const totalW = weights.reduce((a, b) => a + b, 0);

  let written = 0;
  let accW = 0;
  for (let si = 0; si < stems.length && written < TREE_WOOD_SPLATS_PER_ARCH; si++) {
    const st = stems[si];
    accW += weights[si];
    const targetEnd = si === stems.length - 1
      ? TREE_WOOD_SPLATS_PER_ARCH
      : Math.min(TREE_WOOD_SPLATS_PER_ARCH, Math.round((accW / totalW) * TREE_WOOD_SPLATS_PER_ARCH));
    const count = targetEnd - written;
    if (count <= 0) continue;

    // Determine ring count vs circumferential density matching `GRAIN = 1.45`.
    const avgR = (st.r0 + st.r1) * 0.5;
    const rings = clamp(Math.round(Math.sqrt((count * st.total) / Math.max(0.01, TAU * avgR * GRAIN))), 3, count);
    let U = sideAxis(norm(sub(st.pts[1], st.pts[0])));
    let ringStart = 0;

    for (let ri = 0; ri < rings && written < targetEnd; ri++) {
      const t = (ri + 0.5) / rings;
      const dArc = t * st.total;
      let seg = 1;
      while (seg < st.cumLen.length - 1 && st.cumLen[seg] < dArc) seg++;
      const segLen = Math.max(1e-5, st.cumLen[seg] - st.cumLen[seg - 1]);
      const localU = clamp((dArc - st.cumLen[seg - 1]) / segLen, 0, 1);
      const a = st.pts[seg - 1], b = st.pts[seg];
      const midX = lerp(a[0], b[0], localU), midY = lerp(a[1], b[1], localU), midZ = lerp(a[2], b[2], localU);
      const dir = norm(sub(b, a));
      const V = norm(cross(dir, U));
      U = norm(cross(V, dir));
      const r = radiusAt(st, t);

      const ringEnd = ri === rings - 1 ? count : Math.min(count, Math.round(((ri + 1) / rings) * count));
      const nAround = Math.max(1, ringEnd - ringStart);
      ringStart = ringEnd;
      const shift = rng.next();
      const segStep = st.total / rings;
      const circStep = (TAU * r) / Math.max(1, nAround);

      for (let m = 0; m < nAround && written < targetEnd; m++) {
        const f = (m + shift + rng.rnd() * 0.14) / nAround;
        const theta = TAU * f;
        const ct = Math.cos(theta), sn = Math.sin(theta);
        const nx = U[0] * ct + V[0] * sn, ny = U[1] * ct + V[1] * sn, nz = U[2] * ct + V[2] * sn;
        const jitter = rng.rnd() * segStep * 0.30;
        const d = dArc + jitter;

        // Exact `wind-maple/wood.js` twisting flutes, buttress ridges, bark plates & fissures
        const twist = theta + 1.15 * d + 0.08 * Math.sin(theta * 3 - d * 9 + seed);
        const warp = noise2(11 * ct + d * 4, 11 * sn + d * 12);
        const flute = Math.sin(twist * 6 + seed) + 0.49 * Math.sin(twist * 11 + d * 4) + 0.39 * Math.sin(theta * 3 - d * 10);
        const bole = st.id === 0;
        const amp = bole ? 0.048 + 0.145 * Math.exp(-t * 10) : 0.045;
        const rib = Math.sin(theta * 5 + 0.48 * Math.sin(3 * theta + 6 * d) + d * 3.1 + seed);
        const ridge = Math.pow(sat(0.56 + 0.48 * rib), 3);
        const buttress = bole ? (ridge - 0.28) * (0.36 * Math.exp(-t * 8) + 0.10) : 0.029 * ridge;
        const plate = noise2(32 * f + seed, 18 * d + 0.22 * warp);
        const channel = noise2(24 * f + plate * 0.34, 9 * d) + warp * 0.07;
        const fissure = sat(1 - Math.abs(channel) * 5.6) * (0.67 + 0.33 * plate);
        const crack = sat(0.85 * fissure);

        const rad = r * (1 + amp * flute + 0.04 * warp + buttress) - r * 0.08 * crack;
        const px = midX + dir[0] * jitter + nx * rad;
        const py = midY + dir[1] * jitter + ny * rad;
        const pz = midZ + dir[2] * jitter + nz * rad;

        const grad = 0.24 * Math.cos(twist * 6 + seed) + 0.17 * Math.cos(twist * 11 + d * 4) + 0.25 * plate;
        const tx = dir[1] * nz - dir[2] * ny, ty = dir[2] * nx - dir[0] * nz, tz = dir[0] * ny - dir[1] * nx;
        const nrm = norm([nx - grad * tx, ny - grad * ty, nz - grad * tz]);

        const patch = noise2(px * 22 + pz * 11, py * 18) + 0.45 * noise2(pz * 50 - px * 35, py * 44);
        const moss = sat((0.145 - py + patch * 0.07 + ny * 0.06 + 0.04 * ridge) * 9.5);
        const ao = (1 - 0.52 * crack) * (0.58 + 0.42 * sat(py * 6));
        const barkShade = clamp((0.36 + 0.38 * (0.5 + 0.5 * plate) + 0.16 * ridge + 0.10 * rng.next()) * ao, 0.08, 1.0);
        // Negative = fissured bark shade; positive = mossy root-collar / lichen fleck.
        const metaVal = moss > 0.48 ? clamp(0.18 + moss * 0.82, 0.1, 1.0) : -barkShade;

        const sx = clamp(segStep * 0.86 * GRAIN, 0.006, 0.048);
        const sy = clamp(circStep * 0.78, 0.004, 0.036);
        packWoodSplat(outPos, outAttr, written++, px, py, pz, metaVal, dir, nrm, sx, sy, sy * 0.78, rng.next());
      }
    }
  }
  while (written < TREE_WOOD_SPLATS_PER_ARCH) {
    const src = (written % Math.max(1, written)) * 4;
    const dst = written++ * 4;
    for (let c = 0; c < 4; c++) { outPos[dst + c] = outPos[src + c]; outAttr[dst + c] = outAttr[src + c]; }
  }
  void cx; void cz;
}

function stratifyWood(
  rng: FastRng, posBuf: Float32Array, attrBuf: Uint32Array, dstPos: Float32Array, dstAttr: Uint32Array,
  dstBase: number, cx: number, cz: number
): void {
  const n = TREE_WOOD_SPLATS_PER_ARCH;
  const sCnt = new Int32Array(STRATA_COUNT), sOff = new Int32Array(STRATA_COUNT), sCur = new Int32Array(STRATA_COUNT);
  const sIds = new Uint8Array(n), buckets = new Int32Array(n);
  for (let i = 0; i < n; i++) {
    const o = i * 4;
    const az = Math.min(STRATA_AZ - 1, Math.floor(((Math.atan2(posBuf[o + 2] - cz, posBuf[o] - cx) + Math.PI) / TAU) * STRATA_AZ));
    const sy = Math.min(STRATA_Y - 1, Math.floor(posBuf[o + 1] * STRATA_Y));
    const s = sy * STRATA_AZ + az;
    sIds[i] = s; sCnt[s]++;
  }
  for (let s = 0, off = 0; s < STRATA_COUNT; s++) { sOff[s] = off; sCur[s] = off; off += sCnt[s]; }
  for (let i = 0; i < n; i++) buckets[sCur[sIds[i]]++] = i;
  const wCnt = new Int32Array(LOD_WAVES), wOff = new Int32Array(LOD_WAVES), wCur = new Int32Array(LOD_WAVES);
  const waves = new Uint8Array(n), order = new Int32Array(n);
  for (let s = 0; s < STRATA_COUNT; s++) {
    const start = sOff[s], len = sCnt[s], ph = rng.next();
    for (let i = len - 1; i > 0; i--) {
      const j = Math.floor(rng.next() * (i + 1)), tmp = buckets[start + i];
      buckets[start + i] = buckets[start + j]; buckets[start + j] = tmp;
    }
    for (let k = 0; k < len; k++) { const w = Math.min(LOD_WAVES - 1, Math.floor(((k + ph) / len) * LOD_WAVES)); waves[start + k] = w; wCnt[w]++; }
  }
  for (let w = 0, off = 0; w < LOD_WAVES; w++) { wOff[w] = off; wCur[w] = off; off += wCnt[w]; }
  for (let i = 0; i < n; i++) order[wCur[waves[i]]++] = buckets[i];
  for (let w = 0; w < LOD_WAVES; w++) {
    const start = wOff[w], len = wCnt[w];
    for (let i = len - 1; i > 0; i--) {
      const j = Math.floor(rng.next() * (i + 1)), tmp = order[start + i];
      order[start + i] = order[start + j]; order[start + j] = tmp;
    }
  }
  for (let i = 0; i < n; i++) {
    const sOff4 = order[i] * 4, dOff4 = (dstBase + i) * 4;
    for (let c = 0; c < 4; c++) { dstPos[dOff4 + c] = posBuf[sOff4 + c]; dstAttr[dOff4 + c] = attrBuf[sOff4 + c]; }
  }
}

export function bakeTreeWoodTemplates(): TreeWoodTemplateData {
  const posMeta = new Float32Array(TREE_WOOD_TOTAL_SPLATS * 4);
  const attrs = new Uint32Array(TREE_WOOD_TOTAL_SPLATS * 4);
  const tmpPos = new Float32Array(TREE_WOOD_SPLATS_PER_ARCH * 4);
  const tmpAttr = new Uint32Array(TREE_WOOD_SPLATS_PER_ARCH * 4);

  for (let arch = 0; arch < ARCH_COUNT; arch++) {
    const rng = new FastRng((arch + 1) * 0x27d4eb2d + 0x51a7beef);
    const biome = Math.floor(arch / 3), v = arch % 3;
    const sk = buildWoodSkeleton(rng, biome, v);
    skinSkeleton(rng, sk.stems, rng.next() * TAU, tmpPos, tmpAttr, sk.cx, sk.cz);
    stratifyWood(rng, tmpPos, tmpAttr, posMeta, attrs, arch * TREE_WOOD_SPLATS_PER_ARCH, sk.cx, sk.cz);
  }
  return { posMeta, attrs, splatsPerArch: TREE_WOOD_SPLATS_PER_ARCH, totalSplats: TREE_WOOD_TOTAL_SPLATS };
}
