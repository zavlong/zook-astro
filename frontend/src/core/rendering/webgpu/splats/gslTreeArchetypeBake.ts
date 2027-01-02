/**
 * Zook Astro — Pre-Baked `#wind-maple` 15-Archetype Botanical Tree Splat Templates
 *
 * Pure CPU baker emitting 5 biomes × 3 variants = 15 unit-height (`y ∈ [0, 1]`) botanical
 * templates (`20,480` splats/arch = `307,200` total) aligned 1:1 with `terrainTreeMesh.ts`:
 * ~16% (`3,276`/arch) curved Level-2/3/4 woody twigs (`posMeta.w < 0`) + ~84% (`17,204`/arch)
 * crisp opposite-paired 5-lobe folded leaf fans / segmented palm pinnae (`posMeta.w >= 0`,
 * accent/blossom/frost tips `> 1.5`), ordered via proportional 256-wave spatial stratification.
 * Portions adapted from Gaussian-Splat-Lite (`wind-maple/model.js`, `crown.js`, Apache-2.0).
 */

import { clamp, lerp } from '../../../math/mathUtils';

export const TREE_TEMPLATE_SPLATS_PER_ARCH = 20_480;
export const TREE_TEMPLATE_TOTAL_SPLATS = 15 * TREE_TEMPLATE_SPLATS_PER_ARCH;

export interface TreeArchetypeTemplateData {
  posMeta: Float32Array;
  attrs: Uint32Array;
  splatsPerArch: number;
  totalSplats: number;
}

const ARCH_COUNT = 15, WOOD_PER_ARCH = 3_276; // 16.00%
const LEAF_PER_ARCH = TREE_TEMPLATE_SPLATS_PER_ARCH - WOOD_PER_ARCH; // 17,204 (84.00%)
const TAU = Math.PI * 2, TWIG_STRIDE = 14, MAX_TWIGS = 1024;
const STRATA_AZ = 8, STRATA_Y = 4, STRATA_COUNT = STRATA_AZ * STRATA_Y, LOD_WAVES = 256;
const LOBE_LEN_MUL: readonly number[] = [0.526, 0.81, 1.0, 0.81, 0.526];

const f16F32 = new Float32Array(1);
const f16U32 = new Uint32Array(f16F32.buffer);

function f32ToF16(val: number): number {
  f16F32[0] = val;
  const x = f16U32[0], sign = (x >>> 16) & 0x8000, exp = ((x >>> 23) & 0xff) - 112;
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

function pack2x16Float(x: number, y: number): number { return (f32ToF16(x) | (f32ToF16(y) << 16)) >>> 0; }

class FastRng {
  private s: number;
  constructor(seed: number) {
    let x = (seed | 0) ^ 0x9e3779b9;
    x = Math.imul(x ^ (x >>> 16), 0x85ebca6b); x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35);
    this.s = ((x ^ (x >>> 16)) >>> 0) || 0x6d2b79f5;
  }
  next(): number { let x = this.s; x ^= x << 13; x ^= x >>> 17; x ^= x << 5; this.s = x >>> 0; return this.s * 2.3283064365386963e-10; }
  range(lo: number, hi: number): number { return lo + (hi - lo) * this.next(); }
}

function mkStyle(
  biome: number, variant: number, cx: number, cy: number, cz: number, cr: number,
  lMin: number, lMax: number, wMin: number, wMax: number, tMin: number, tMax: number,
  spread: number, dihedral: number, accP: number, accD: number, flatY: number, pairOff: number, lean = 0, wMul = 1
) {
  return { biome, variant, cx, cy, cz, cr, lMin, lMax, wMin, wMax, tMin, tMax, spread, dihedral, accP, accD, flatY, pairOff, lean, wMul };
}
type ArchStyle = ReturnType<typeof mkStyle>;

function createWorkspace() {
  return {
    twigs: new Float32Array(MAX_TWIGS * TWIG_STRIDE), twigCount: 0, pt: new Float32Array(6),
    wPos: new Float32Array(WOOD_PER_ARCH * 4), wAttr: new Uint32Array(WOOD_PER_ARCH * 4),
    lPos: new Float32Array(LEAF_PER_ARCH * 4), lAttr: new Uint32Array(LEAF_PER_ARCH * 4),
    orderW: new Int32Array(WOOD_PER_ARCH), orderL: new Int32Array(LEAF_PER_ARCH),
    sCnt: new Int32Array(STRATA_COUNT), sOff: new Int32Array(STRATA_COUNT), sCur: new Int32Array(STRATA_COUNT),
    buckets: new Int32Array(LEAF_PER_ARCH), uOrder: new Int32Array(LEAF_PER_ARCH), sIds: new Uint8Array(LEAF_PER_ARCH),
    wCnt: new Int32Array(LOD_WAVES), wOff: new Int32Array(LOD_WAVES), wCur: new Int32Array(LOD_WAVES),
    waves: new Uint8Array(LEAF_PER_ARCH),
  };
}
type BakeWorkspace = ReturnType<typeof createWorkspace>;

/** Writes one splat with orthonormal tree-local basis (`+X = axis`, `+Z = face normal`) & roll. */
function writeSplat(
  posBuf: Float32Array, attrBuf: Uint32Array, idx: number,
  px: number, py: number, pz: number, metaW: number,
  axX: number, axY: number, axZ: number, rollRad: number,
  scX: number, scY: number, scZ: number, hash01: number
): void {
  const axLen = Math.hypot(axX, axY, axZ);
  const c0x = axLen > 1e-6 ? axX / axLen : 1, c0y = axLen > 1e-6 ? axY / axLen : 0, c0z = axLen > 1e-6 ? axZ / axLen : 0;
  const hiY = Math.abs(c0y) > 0.9, rx = hiY ? 1 : 0, ry = hiY ? 0 : 1;
  let sx = ry * c0z, sy = -rx * c0z, sz = rx * c0y - ry * c0x;
  const sInv = 1 / (Math.hypot(sx, sy, sz) || 1); sx *= sInv; sy *= sInv; sz *= sInv;
  const ux = c0y * sz - c0z * sy, uy = c0z * sx - c0x * sz, uz = c0x * sy - c0y * sx;
  const cr = Math.cos(rollRad), sr = Math.sin(rollRad);
  const c1x = sx * cr + ux * sr, c1y = sy * cr + uy * sr, c1z = sz * cr + uz * sr;
  const c2x = ux * cr - sx * sr, c2y = uy * cr - sy * sr, c2z = uz * cr - sz * sr;
  const tr = c0x + c1y + c2z;
  let qx: number, qy: number, qz: number, qw: number, s: number;
  if (tr > 0) { s = Math.sqrt(Math.max(1e-8, tr + 1)) * 2; qx = (c1z - c2y) / s; qy = (c2x - c0z) / s; qz = (c0y - c1x) / s; qw = 0.25 * s; }
  else if (c0x > c1y && c0x > c2z) { s = Math.sqrt(Math.max(1e-8, 1 + c0x - c1y - c2z)) * 2; qx = 0.25 * s; qy = (c1x + c0y) / s; qz = (c2x + c0z) / s; qw = (c1z - c2y) / s; }
  else if (c1y > c2z) { s = Math.sqrt(Math.max(1e-8, 1 + c1y - c0x - c2z)) * 2; qx = (c1x + c0y) / s; qy = 0.25 * s; qz = (c2y + c1z) / s; qw = (c2x - c0z) / s; }
  else { s = Math.sqrt(Math.max(1e-8, 1 + c2z - c0x - c1y)) * 2; qx = (c2x + c0z) / s; qy = (c2y + c1z) / s; qz = 0.25 * s; qw = (c0y - c1x) / s; }
  const qInv = 1 / (Math.hypot(qx, qy, qz, qw) || 1), off = idx * 4;
  posBuf[off] = px; posBuf[off + 1] = clamp(py, 0.03, 0.995); posBuf[off + 2] = pz; posBuf[off + 3] = metaW;
  attrBuf[off] = pack2x16Float(qx * qInv, qy * qInv); attrBuf[off + 1] = pack2x16Float(qz * qInv, qw * qInv);
  attrBuf[off + 2] = pack2x16Float(scX, scY); attrBuf[off + 3] = pack2x16Float(scZ, clamp(hash01, 0, 1));
}

function bez(p0: number, p1: number, p2: number, t: number): number { const u = 1 - t; return u * u * p0 + 2 * u * t * p1 + t * t * p2; }

/** Evaluates quadratic Bezier position (`pt[0..2]`) and unit tangent (`pt[3..5]`) of twig `o`. */
function sampleTwig(twigs: Float32Array, o: number, t: number, pt: Float32Array): void {
  const u = 1 - t, uu = u * u, ut2 = 2 * u * t, tt = t * t;
  const p0x = twigs[o], p0y = twigs[o + 1], p0z = twigs[o + 2];
  const p1x = twigs[o + 3], p1y = twigs[o + 4], p1z = twigs[o + 5];
  const p2x = twigs[o + 6], p2y = twigs[o + 7], p2z = twigs[o + 8];
  pt[0] = uu * p0x + ut2 * p1x + tt * p2x; pt[1] = uu * p0y + ut2 * p1y + tt * p2y; pt[2] = uu * p0z + ut2 * p1z + tt * p2z;
  const tx = 2 * u * (p1x - p0x) + 2 * t * (p2x - p1x), ty = 2 * u * (p1y - p0y) + 2 * t * (p2y - p1y), tz = 2 * u * (p1z - p0z) + 2 * t * (p2z - p1z);
  const inv = 1 / (Math.hypot(tx, ty, tz) || 1);
  pt[3] = tx * inv; pt[4] = ty * inv; pt[5] = tz * inv;
}

function sumTwigCol(twigs: Float32Array, count: number, col: number): number {
  let sum = 0; for (let i = 0; i < count; i++) sum += twigs[i * TWIG_STRIDE + col]; return sum;
}

function pushTwig(
  ws: BakeWorkspace, p0x: number, p0y: number, p0z: number, p1x: number, p1y: number, p1z: number,
  p2x: number, p2y: number, p2z: number, r0: number, r1: number, depth: number, leafW: number
): void {
  if (ws.twigCount >= MAX_TWIGS) return;
  const len = Math.hypot(p1x - p0x, p1y - p0y, p1z - p0z) + Math.hypot(p2x - p1x, p2y - p1y, p2z - p1z);
  const o = ws.twigCount * TWIG_STRIDE, t = ws.twigs;
  t[o] = p0x; t[o + 1] = p0y; t[o + 2] = p0z; t[o + 3] = p1x; t[o + 4] = p1y; t[o + 5] = p1z;
  t[o + 6] = p2x; t[o + 7] = p2y; t[o + 8] = p2z; t[o + 9] = r0; t[o + 10] = r1; t[o + 11] = depth;
  t[o + 12] = Math.max(0.015, len); t[o + 13] = Math.max(0, leafW) * Math.max(0.02, len);
  ws.twigCount++;
}

/** Spawns a recursive Level-2 -> Level-3 -> Level-4 curved Bezier twig cluster. */
function growTwigFork(
  ws: BakeWorkspace, rng: FastRng, ox: number, oy: number, oz: number,
  ang: number, len2: number, lift2: number, droop4: number, rBase: number, subN: number, leafW: number
): void {
  const ca = Math.cos(ang), sa = Math.sin(ang);
  const mx = ox + ca * len2 * 0.54 + rng.range(-0.012, 0.012), my = oy + lift2 * 0.62 + rng.range(-0.008, 0.012);
  const mz = oz + sa * len2 * 0.54 + rng.range(-0.012, 0.012), ex = ox + ca * len2 + rng.range(-0.014, 0.014);
  const ey = clamp(oy + lift2 + rng.range(-0.010, 0.012), 0.08, 0.96), ez = oz + sa * len2 + rng.range(-0.014, 0.014);
  pushTwig(ws, ox, oy, oz, mx, my, mz, ex, ey, ez, rBase, rBase * 0.68, 2, leafW * 0.55);
  for (let k = 0; k < subN; k++) {
    const tp = subN === 1 ? 0.92 : lerp(0.42, 0.98, k / (subN - 1)), sgn = k % 2 === 0 ? 1 : -1;
    const sx = bez(ox, mx, ex, tp), sy = bez(oy, my, ey, tp), sz = bez(oz, mz, ez, tp);
    const a3 = ang + sgn * rng.range(0.38, 0.72) + (k === subN - 1 ? rng.range(-0.22, 0.22) : 0);
    const l3 = len2 * rng.range(0.56, 0.80), dy3 = lift2 * rng.range(0.30, 0.68) + droop4 * 0.35;
    const c3 = Math.cos(a3), s3 = Math.sin(a3);
    const m3x = sx + c3 * l3 * 0.52, m3y = sy + dy3 * 0.65 + 0.008, m3z = sz + s3 * l3 * 0.52;
    const e3x = sx + c3 * l3, e3y = clamp(sy + dy3, 0.07, 0.975), e3z = sz + s3 * l3;
    pushTwig(ws, sx, sy, sz, m3x, m3y, m3z, e3x, e3y, e3z, rBase * 0.70, rBase * 0.48, 3, leafW);
    for (let f = 0; f < 2; f++) {
      const ft = f === 0 ? 0.58 : 0.96, a4 = a3 + (f === 0 ? -sgn : sgn) * rng.range(0.32, 0.62);
      const fx = bez(sx, m3x, e3x, ft), fy = bez(sy, m3y, e3y, ft), fz = bez(sz, m3z, e3z, ft);
      const l4 = l3 * rng.range(0.54, 0.78), dy4 = lift2 * 0.26 + droop4 + rng.range(-0.012, 0.014);
      const c4 = Math.cos(a4), s4 = Math.sin(a4);
      pushTwig(ws, fx, fy, fz, fx + c4 * l4 * 0.5, fy + dy4 * 0.5 + 0.005, fz + s4 * l4 * 0.5,
        fx + c4 * l4, clamp(fy + dy4, 0.06, 0.985), fz + s4 * l4, rBase * 0.52, 0.0022, 4, leafW * 1.15);
    }
  }
}

/** Places recursive Level-2/3/4 twigs directly onto `terrainTreeMesh.ts` Bezier limbs for all 15 archetypes. */
function buildArchetypeTwigs(ws: BakeWorkspace, rng: FastRng, biome: number, v: number): ArchStyle {
  ws.twigCount = 0;
  const rot = v * 0.72, cos = Math.cos, sin = Math.sin;

  if (biome === 0) {
    const lean = v === 2 ? 0.075 : v === 1 ? -0.04 : 0.02, wMul = v === 1 ? 1.24 : v === 2 ? 0.90 : 1.02, t1x = lean * 0.52 + 0.014;
    for (let tier = 0; tier < 9; tier++) {
      const ty = 0.14 + tier * 0.092, tr = (0.22 - tier * 0.021) * wMul, bt = clamp((ty + 0.01) / 0.97, 0, 1);
      const tcx = bez(0, t1x, lean, bt), tcy = bez(-0.01, 0.48, 0.96, bt), tcz = bez(0, -0.010, 0, bt), bN = tier < 6 ? 5 : 4;
      for (let b = 0; b < bN; b++) {
        const ba = rot + tier * 0.62 + (b / bN) * TAU, ca = cos(ba), sa = sin(ba), ext = Math.max(0.014, (0.048 - tier * 0.0036) * wMul);
        const mx = tcx + ca * tr * 0.54, my = tcy - 0.042, mz = tcz + sa * tr * 0.54;
        const ex = tcx + ca * tr, ey = tcy - 0.052, ez = tcz + sa * tr;
        pushTwig(ws, mx, my, mz, ex, ey - 0.006, ez, ex + ca * ext, clamp(ey - 0.004, 0.07, 0.97), ez + sa * ext, 0.0034, 0.0018, 2, 1.15);
        const latP = tier <= 5 ? 3 : 2;
        for (let p = 0; p < latP; p++) {
          const st = lerp(0.24, 0.90, p / Math.max(1, latP - 1)), span = Math.max(0.016, (0.072 - tier * 0.0052 - st * 0.014) * wMul);
          const bx = bez(tcx, mx, ex, st), by = bez(tcy, my, ey, st), bz = bez(tcz, mz, ez, st);
          for (const sgn of [-1, 1]) {
            const la = ba + sgn * rng.range(0.62, 0.98), e2x = bx + cos(la) * span, e2z = bz + sin(la) * span;
            pushTwig(ws, bx, by, bz, (bx + e2x) * 0.5, by - 0.014, (bz + e2z) * 0.5, e2x, clamp(by - 0.022 + st * 0.008, 0.06, 0.96), e2z, 0.0028, 0.0018, 3, 1.25);
          }
        }
      }
      if (tier < 8) {
        const it = clamp((ty + 0.046) / 0.97, 0, 1), itr = Math.max(0.032, (0.20 - tier * 0.020) * wMul);
        const icx = bez(0, t1x, lean, it), icy = bez(-0.01, 0.48, 0.96, it), icz = bez(0, -0.010, 0, it);
        for (let b = 0; b < 4; b++) {
          const ba = rot + tier * 0.62 + ((b + 0.5) / 4) * TAU, ca = cos(ba), sa = sin(ba);
          pushTwig(ws, icx, icy, icz, icx + ca * itr * 0.54, icy - 0.030, icz + sa * itr * 0.54, icx + ca * itr, clamp(icy - 0.036, 0.07, 0.96), icz + sa * itr, 0.0030, 0.0018, 3, 1.1);
        }
      }
    }
    for (let s = 0; s < 10; s++) {
      const f = s / 9, sy = lerp(0.84, 0.975, f), st = clamp((sy + 0.01) / 0.97, 0, 1);
      const cx = bez(0, t1x, lean, st), cz = bez(0, -0.010, 0, st), sa = rot + s * 2.39996, sr = 0.062 * (1 - f * 0.72) * wMul;
      pushTwig(ws, cx, sy, cz, cx + cos(sa) * sr * 0.5, sy + 0.008, cz + sin(sa) * sr * 0.5, cx + cos(sa) * sr, clamp(sy + 0.016, 0.1, 0.992), cz + sin(sa) * sr, 0.0026, 0.0018, 4, 0.95);
    }
    return mkStyle(biome, v, lean * 0.5, 0.54, 0, 0.28 * wMul, 0.0108, 0.0156, 0.0044, 0.0064, 0.0010, 0.0017, 0.62, 0.22, 0.22, 0.70, 0.55, 0.014, lean, wMul);
  }

  if (biome === 1) {
    const forkH = v === 2 ? 0.34 : v === 1 ? 0.46 : 0.42, swayX = v === 1 ? 0.045 : v === 2 ? -0.050 : 0.025;
    const limbN = v === 2 ? 4 : 5, spread = v === 0 ? 0.31 : v === 1 ? 0.26 : 0.25, crownY = v === 1 ? 0.72 : v === 2 ? 0.70 : 0.68;
    const droop = v === 2 ? -0.036 : v === 0 ? 0.004 : 0.018, reachM = v === 0 ? 1.12 : v === 1 ? 1.0 : 0.94;
    for (let i = 0; i < limbN; i++) {
      const a = rot + (i / limbN) * TAU, ca = cos(a), sa = sin(a);
      const pmx = swayX + ca * spread * 0.52, pmy = forkH + (crownY - forkH) * 0.58, pmz = sa * spread * 0.52;
      const pex = swayX + ca * spread, pey = crownY - 0.03 + (i % 2) * 0.06, pez = sa * spread;
      growTwigFork(ws, rng, bez(swayX, pmx, pex, 0.54), bez(forkH * 0.92, pmy, pey, 0.54), bez(0, pmz, pez, 0.54), a + 0.52, 0.095 * reachM, 0.052, droop, 0.0046, 2, 0.9);
      growTwigFork(ws, rng, bez(swayX, pmx, pex, 0.76), bez(forkH * 0.92, pmy, pey, 0.76), bez(0, pmz, pez, 0.76), a - 0.48, 0.098 * reachM, 0.048, droop, 0.0044, 2, 1.0);
      growTwigFork(ws, rng, pex, pey, pez, a + rng.range(-0.22, 0.22), 0.108 * reachM, 0.042, droop, 0.0045, 3, 1.15);
      const s0x = lerp(pmx, pex, 0.28), s0y = lerp(pmy, pey, 0.28), s0z = lerp(pmz, pez, 0.28);
      for (let si = 0; si < 2; si++) {
        const a2 = a + (si === 0 ? 0.56 : -0.56), c2 = cos(a2), s2 = sin(a2);
        const sex = s0x + c2 * 0.145, sey = s0y + 0.145 + si * 0.035, sez = s0z + s2 * 0.145;
        growTwigFork(ws, rng, bez(s0x, s0x + c2 * 0.075, sex, 0.58), bez(s0y, s0y + 0.095, sey, 0.58), bez(s0z, s0z + s2 * 0.075, sez, 0.58), a2 + (si === 0 ? 0.45 : -0.45), 0.088 * reachM, 0.046, droop, 0.0040, 2, 1.0);
        growTwigFork(ws, rng, sex, sey, sez, a2 + rng.range(-0.25, 0.25), 0.092 * reachM, 0.040, droop, 0.0038, 3, 1.2);
      }
    }
    for (let c = 0; c < 6; c++) {
      const ct = lerp(0.38, 0.98, c / 5);
      growTwigFork(ws, rng, bez(swayX, swayX * 1.08, swayX * 0.92, ct), bez(forkH, crownY + 0.04, crownY + 0.19, ct), bez(0, 0.014, -0.010, ct), rot + c * 1.08 + 0.3, lerp(0.115, 0.078, ct) * reachM, lerp(0.056, 0.032, ct), droop * 0.6, 0.0042, 2, 1.15);
    }
    return mkStyle(biome, v, swayX, crownY + 0.04, 0, 0.37 * reachM, 0.0114, 0.0148, v === 2 ? 0.0032 : 0.0038, v === 2 ? 0.0048 : 0.0058, 0.0011, 0.0019, 0.56, 0.20, 0.24, 0.76, 0.85, 0.011);
  }

  if (biome === 2) {
    if (v === 1) {
      const tx = 0.138, ty = 0.80, tz = -0.028;
      for (let f = 0; f < 10; f++) {
        const a = rot + (f / 10) * TAU, ca = cos(a), sa = sin(a), rise = f % 2 === 0 ? 0.11 : 0.05;
        pushTwig(ws, tx, ty, tz, tx + ca * 0.20, ty + rise + 0.03, tz + sa * 0.20, tx + ca * 0.42, clamp(ty + rise * 0.38 - 0.17, 0.22, 0.96), tz + sa * 0.42, 0.0054, 0.0022, 2, 1.15);
        const a2 = a + Math.PI / 10, c2 = cos(a2), s2 = sin(a2), r2 = f % 2 === 0 ? 0.145 : 0.085;
        pushTwig(ws, tx, ty + 0.016, tz, tx + c2 * 0.17, ty + r2 + 0.04, tz + s2 * 0.17, tx + c2 * 0.34, clamp(ty + r2 * 0.44 - 0.10, 0.28, 0.97), tz + s2 * 0.34, 0.0046, 0.0022, 3, 1.0);
      }
      for (let f = 0; f < 4; f++) {
        const a = rot + 0.3 + (f / 4) * TAU, ca = cos(a), sa = sin(a);
        pushTwig(ws, tx, ty + 0.02, tz, tx + ca * 0.08, ty + 0.14, tz + sa * 0.08, tx + ca * 0.18, clamp(ty + 0.16, 0.3, 0.985), tz + sa * 0.18, 0.0040, 0.0022, 4, 0.72);
      }
      return mkStyle(biome, v, tx, ty + 0.02, tz, 0.42, 0.0105, 0.0148, 0.0030, 0.0044, 0.0010, 0.0018, 0.42, 0.24, 0.16, 0.78, 0.70, 0.008);
    }
    const leanX = v === 2 ? -0.04 : 0.03, topY = v === 2 ? 0.74 : 0.70;
    if (v === 2) {
      for (let i = 0; i < 4; i++) {
        const a = rot + 0.4 + (i / 4) * TAU, ca = cos(a), sa = sin(a), u0x = leanX * 0.62, u0z = 0.01;
        const utx = u0x + ca * 0.24, uty = 0.53 + (i % 2) * 0.04, utz = u0z + sa * 0.24;
        growTwigFork(ws, rng, lerp(u0x + ca * 0.13, utx, 0.4), lerp(0.52, uty, 0.4), lerp(u0z + sa * 0.13, utz, 0.4), a + 0.46, 0.092, 0.032, 0, 0.0042, 2, 0.95);
        growTwigFork(ws, rng, utx, uty, utz, a - 0.15, 0.098, 0.028, 0, 0.0040, 2, 1.05);
      }
    }
    for (let i = 0; i < 5; i++) {
      const a = rot + (i / 5) * TAU, ca = cos(a), sa = sin(a), reach = 0.28 + (i % 2) * 0.045;
      const bmx = leanX + ca * reach * 0.54, bmy = topY + 0.055, bmz = sa * reach * 0.54;
      const bex = leanX + ca * reach, bey = topY + 0.05 + (i % 2) * 0.045, bezZ = sa * reach;
      growTwigFork(ws, rng, lerp(bmx, bex, 0.42), lerp(bmy, bey, 0.42), lerp(bmz, bezZ, 0.42), a + 0.48, 0.105, 0.044, 0, 0.0046, 2, 1.0);
      growTwigFork(ws, rng, bex, bey, bezZ, a, 0.112, 0.036, -0.008, 0.0044, 3, 1.15);
      const s0x = lerp(bmx, bex, 0.35), s0y = lerp(bmy, bey, 0.35), s0z = lerp(bmz, bezZ, 0.35);
      for (let si = 0; si < 2; si++) {
        const a2 = a + (si === 0 ? 0.52 : -0.52);
        growTwigFork(ws, rng, s0x + cos(a2) * 0.13, s0y + 0.085, s0z + sin(a2) * 0.13, a2, 0.095, 0.040, 0, 0.0038, 2, 1.1);
      }
    }
    for (let c = 0; c < 5; c++) growTwigFork(ws, rng, leanX, topY + 0.08, 0, rot + 0.25 + (c / 5) * TAU, 0.135, 0.085, 0, 0.0042, 2, 1.1);
    return mkStyle(biome, v, leanX, topY + 0.06, 0, 0.40, 0.0118, 0.0150, 0.0044, 0.0068, 0.0012, 0.0020, 0.58, 0.18, 0.14, 0.80, 0.72, 0.012);
  }

  if (biome === 3) {
    const isB = v === 1, leanX = v === 2 ? 0.05 : isB ? 0.03 : -0.03, forkY = isB ? 0.60 : 0.45;
    const rOut = isB ? 0.24 : v === 0 ? 0.32 : 0.27, liftT = isB ? 0.058 : 0.018, rT = isB ? 0.0052 : 0.0040;
    for (let i = 0; i < 5; i++) {
      const a = rot + (i / 5) * TAU, ca = cos(a), sa = sin(a);
      const hOut = isB ? 0.80 + (i % 2) * 0.04 : (v === 2 && i % 2 === 0) ? 0.81 : 0.69 + (i % 2) * 0.045;
      const bmx = leanX + ca * rOut * 0.54, bmy = forkY + (hOut - forkY) * (isB ? 0.55 : 0.72), bmz = sa * rOut * 0.54;
      growTwigFork(ws, rng, leanX + ca * rOut, hOut, sa * rOut, a, isB ? 0.088 : 0.118, liftT, isB ? 0.01 : -0.004, rT, 3, 1.15);
      for (let si = 0; si < 2; si++) {
        const a2 = a + (si === 0 ? 0.52 : -0.52), fR = isB ? 0.11 : 0.155;
        growTwigFork(ws, rng, bmx + cos(a2) * fR, bmy + (isB ? 0.12 : 0.08), bmz + sin(a2) * fR, a2, isB ? 0.082 : 0.105, liftT * 0.85, 0, rT * 0.9, 2, 1.05);
      }
    }
    for (let c = 0; c < 5; c++) growTwigFork(ws, rng, leanX, isB ? 0.78 : v === 2 ? 0.80 : 0.74, 0, rot + 0.35 + (c / 5) * TAU, isB ? 0.10 : 0.145, isB ? 0.068 : 0.022, 0, rT * 0.92, 2, 1.1);
    return mkStyle(biome, v, leanX, isB ? 0.82 : 0.74, 0, isB ? 0.34 : 0.44, isB ? 0.0108 : 0.0098, isB ? 0.0138 : 0.0124, isB ? 0.0034 : 0.0030, isB ? 0.0056 : 0.0046, 0.0010, 0.0018, 0.52, 0.16, 0.16, 0.78, isB ? 0.75 : 0.28, 0.009);
  }

  const stemN = v === 1 ? 6 : 5;
  for (let i = 0; i < stemN; i++) {
    const a = rot + (i / stemN) * TAU, ca = cos(a), sa = sin(a), sH = 0.32 + v * 0.035 + (i % 2) * 0.045;
    const sex = ca * 0.22, sey = sH, sez = sa * 0.22;
    growTwigFork(ws, rng, cos(a + 0.22) * 0.11, sH * 0.56, sin(a + 0.22) * 0.11, a + 0.48, 0.088, 0.068, 0, 0.0042, 2, 0.85);
    growTwigFork(ws, rng, sex, sey, sez, a, 0.092, 0.056, -0.006, 0.0038, 2, 1.05);
    for (let ti = 0; ti < 2; ti++) {
      const ta = a + (ti === 0 ? 0.55 : -0.55);
      growTwigFork(ws, rng, sex + cos(ta) * 0.10, sey + 0.105, sez + sin(ta) * 0.10, ta, 0.075, 0.048, -0.006, 0.0034, 2, 1.15);
    }
  }
  for (let c = 0; c < 5; c++) growTwigFork(ws, rng, 0, 0.32, 0, rot + 0.4 + (c / 5) * TAU, 0.095, 0.095, 0, 0.0038, 2, 1.1);
  return mkStyle(biome, v, 0, 0.38, 0, 0.35, 0.0102, 0.0132, 0.0032, 0.0054, 0.0010, 0.0018, 0.54, 0.20, v === 2 ? 0.34 : 0.20, 0.62, 0.78, 0.009);
}

/** Emits exactly `WOOD_PER_ARCH` tapered overlapping twig splats (`posMeta.w < 0`). */
function emitTwigWood(ws: BakeWorkspace, rng: FastRng): void {
  const nT = ws.twigCount, twigs = ws.twigs, pt = ws.pt, totalL = sumTwigCol(twigs, nT, 12);
  let written = 0, acc = 0;
  for (let ti = 0; ti < nT && written < WOOD_PER_ARCH; ti++) {
    const o = ti * TWIG_STRIDE, len = twigs[o + 12]; acc += len;
    const end = ti === nT - 1 ? WOOD_PER_ARCH : Math.min(WOOD_PER_ARCH, Math.round((acc / totalL) * WOOD_PER_ARCH));
    const count = Math.max(0, end - written);
    if (count === 0) continue;
    const r0 = twigs[o + 9], r1 = twigs[o + 10], depth = twigs[o + 11], stepLen = len / count;
    for (let k = 0; k < count; k++) {
      const t = (k + 0.5) / count;
      sampleTwig(twigs, o, t, pt);
      const rad = clamp(lerp(r0, r1, t) * rng.range(0.92, 1.08), 0.0022, 0.0055);
      const segScX = clamp(Math.max(stepLen * 0.68, rad * 3.1) * rng.range(0.92, 1.08), 0.010, 0.024);
      const shade = clamp(0.28 + t * 0.44 + (depth - 2) * 0.10 + rng.range(-0.08, 0.08), 0.18, 1.0);
      writeSplat(ws.wPos, ws.wAttr, written++, pt[0], pt[1], pt[2], -shade, pt[3], pt[4], pt[5], rng.range(-0.4, 0.4), segScX, rad, rad, rng.next());
    }
  }
}

function evalRadialDepth(st: ArchStyle, px: number, py: number, pz: number): number {
  if (st.biome === 0) {
    const bt = clamp((py + 0.01) / 0.97, 0, 1);
    const trunkX = bez(0, st.lean * 0.52 + 0.014, st.lean, bt), trunkZ = bez(0, -0.010, 0, bt);
    const envR = Math.max(0.055, (0.245 - (py - 0.18) * 0.22) * st.wMul);
    return clamp((Math.hypot(px - trunkX, pz - trunkZ) / envR) * 0.82 + clamp((py - 0.22) * 0.24, 0, 0.22), 0.12, 1.0);
  }
  const dy = (py - st.cy) * (st.biome === 3 && st.variant !== 1 ? 2.1 : 1.05);
  return clamp(Math.hypot(px - st.cx, dy, pz - st.cz) / st.cr, 0.12, 1.0);
}

/** Emits exactly `LEAF_PER_ARCH` segmented arching palm pinnae leaflets (`biome 2, variant 1`). */
function emitPalmPinnae(ws: BakeWorkspace, rng: FastRng, st: ArchStyle): void {
  const nF = ws.twigCount, twigs = ws.twigs, pt = ws.pt, totalW = sumTwigCol(twigs, nF, 13);
  let written = 0, acc = 0;
  for (let fi = 0; fi < nF && written < LEAF_PER_ARCH; fi++) {
    const o = fi * TWIG_STRIDE; acc += twigs[o + 13];
    const end = fi === nF - 1 ? LEAF_PER_ARCH : Math.min(LEAF_PER_ARCH, Math.round((acc / totalW) * LEAF_PER_ARCH));
    const count = Math.max(0, end - written);
    if (count === 0) continue;
    const segs = 4, pCount = Math.max(2, Math.floor(count / segs));
    for (let p = 0; p < pCount && written < end; p++) {
      const side = (p & 1) === 0 ? 1 : -1;
      const s = clamp(lerp(0.08, 0.985, ((p >> 1) + 0.5) / Math.max(1, pCount * 0.5)) + rng.range(-0.008, 0.008), 0.06, 0.99);
      sampleTwig(twigs, o, s, pt);
      const hLen = Math.hypot(pt[3], pt[5]) || 1, env = Math.sin(clamp(s, 0.06, 0.97) * Math.PI);
      const pLen = (0.042 + 0.056 * env) * rng.range(0.88, 1.12), pHash = rng.next();
      const bDx = (-pt[5] / hLen) * side * 0.84 + pt[3] * 0.42, bDy = 0.14 - s * 0.34 + rng.range(-0.08, 0.08);
      const bDz = (pt[3] / hLen) * side * 0.84 + pt[5] * 0.42;
      const segN = p === pCount - 1 ? end - written : Math.min(segs, end - written);
      for (let g = 0; g < segN; g++) {
        const gt = (g + 0.5) / segs, dist = gt * pLen, dy = bDy - gt * (0.48 + s * 0.35), dInv = 1 / (Math.hypot(bDx, dy, bDz) || 1);
        const scX = clamp(lerp(st.lMax, st.lMin, gt * 0.65) * (0.84 + 0.24 * env), 0.007, 0.015);
        const scY = clamp(lerp(st.wMax, st.wMin, gt * 0.72), 0.0030, 0.0046), depth = clamp(0.18 + s * 0.58 + gt * 0.24, 0.15, 1.0);
        const accFlag = depth > st.accD && rng.next() < st.accP;
        writeSplat(ws.lPos, ws.lAttr, written++, pt[0] + bDx * dist * 0.82, pt[1] + (bDy * gt - 0.36 * gt * gt) * pLen, pt[2] + bDz * dist * 0.82,
          accFlag ? 2 + depth : depth, bDx * dInv, dy * dInv, bDz * dInv, side * (0.28 + gt * 0.18),
          scX, scY, rng.range(st.tMin, st.tMax), clamp(pHash + rng.range(-0.06, 0.06), 0, 1));
      }
    }
  }
}

/** Emits exactly `LEAF_PER_ARCH` `#wind-maple` opposite-paired 5-lobe folded leaf fans along twigs. */
function emitPairedLeafFans(ws: BakeWorkspace, rng: FastRng, st: ArchStyle): void {
  if (st.biome === 2 && st.variant === 1) { emitPalmPinnae(ws, rng, st); return; }
  const nT = ws.twigCount, twigs = ws.twigs, pt = ws.pt, totalW = sumTwigCol(twigs, nT, 13);
  let written = 0, acc = 0;
  for (let ti = 0; ti < nT && written < LEAF_PER_ARCH; ti++) {
    const o = ti * TWIG_STRIDE; acc += twigs[o + 13];
    const end = ti === nT - 1 ? LEAF_PER_ARCH : Math.min(LEAF_PER_ARCH, Math.round((acc / totalW) * LEAF_PER_ARCH));
    const count = Math.max(0, end - written);
    if (count === 0) continue;
    const fans = Math.max(1, Math.ceil(count / 5)), pairTot = Math.max(1, (fans + 1) >> 1);
    for (let f = 0; f < fans && written < end; f++) {
      const pSide = (f & 1) === 0 ? 1 : -1;
      sampleTwig(twigs, o, clamp(lerp(0.14, 1.0, ((f >> 1) + 0.5) / pairTot) + rng.range(-0.04, 0.04), 0.08, 1.0), pt);
      const hLen = Math.hypot(pt[3], pt[5]), hsx = hLen > 1e-4 ? -pt[5] / hLen : 1, hsz = hLen > 1e-4 ? pt[3] / hLen : 0;
      const splay = pSide * rng.range(0.54, 0.88), jitR = rng.range(0.004, 0.024), jitA = rng.next() * TAU;
      const bx = pt[0] + hsx * (pSide * st.pairOff) + Math.cos(jitA) * jitR, by = pt[1] + rng.range(-0.016, 0.018) * st.flatY;
      const bz = pt[2] + hsz * (pSide * st.pairOff) + Math.sin(jitA) * jitR;
      let sx = pt[3] + hsx * splay + rng.range(-0.24, 0.24), sy = (pt[4] + rng.range(-0.22, 0.34)) * st.flatY, sz = pt[5] + hsz * splay + rng.range(-0.24, 0.24);
      const sInv = 1 / (Math.hypot(sx, sy, sz) || 1); sx *= sInv; sy *= sInv; sz *= sInv;
      const hiY = Math.abs(sy) > 0.88, rx = hiY ? 1 : 0, ry = hiY ? 0 : 1;
      let fsx = ry * sz, fsy = -rx * sz, fsz = rx * sy - ry * sx;
      const fsInv = 1 / (Math.hypot(fsx, fsy, fsz) || 1); fsx *= fsInv; fsy *= fsInv; fsz *= fsInv;
      const fux = sy * fsz - sz * fsy, fuy = sz * fsx - sx * fsz, fuz = sx * fsy - sy * fsx;
      const baseLen = rng.range(st.lMin, st.lMax), baseWid = rng.range(st.wMin, st.wMax);
      const fanPitch = rng.range(-0.14, 0.24) * st.flatY, fanTwist = rng.range(-0.20, 0.20), fanHash = rng.next();
      const lobes = Math.min(5, end - written);
      for (let li = 0; li < lobes; li++) {
        const lOff = li - 2, lm = LOBE_LEN_MUL[li], ang = lOff * 0.574 + rng.range(-0.06, 0.06), ca = Math.cos(ang), sa = Math.sin(ang);
        const fold = 0.16 + 0.28 * fanHash;
        const pitch = fanPitch + fold * Math.abs(sa) + rng.range(-0.06, 0.06);
        let dx = sx * ca + fsx * sa + fux * pitch, dy = sy * ca + fsy * sa + fuy * pitch, dz = sz * ca + fsz * sa + fuz * pitch;
        const dInv = 1 / (Math.hypot(dx, dy, dz) || 1); dx *= dInv; dy *= dInv; dz *= dInv;
        const reach = baseLen * lm * 0.51, px = bx + dx * reach, py = by + dy * reach, pz = bz + dz * reach;
        const depth = evalRadialDepth(st, px, py, pz), accFlag = depth > st.accD && rng.next() < st.accP;
        const scX = clamp(baseLen * lm, 0.007, 0.015);
        const scY = clamp(baseWid * (0.76 + 0.24 * lm) * (accFlag && st.biome === 4 ? 1.14 : 1.0), 0.0030, 0.0052);
        writeSplat(ws.lPos, ws.lAttr, written++, px, py, pz, accFlag ? 2 + depth : depth, dx, dy, dz,
          -fold * sa + fanTwist, scX, scY, rng.range(st.tMin, st.tMax), clamp(fanHash + rng.range(-0.07, 0.07), 0, 1));
      }
    }
  }
}

function shuffleRange(arr: Int32Array, start: number, len: number, rng: FastRng): void {
  for (let i = len - 1; i > 0; i--) {
    const j = Math.floor(rng.next() * (i + 1)), tmp = arr[start + i];
    arr[start + i] = arr[start + j]; arr[start + j] = tmp;
  }
}

/** Proportional 256-wave spatial stratified permutation keeping multi-lobe leaf fans indivisible. */
function buildStratifiedOrder(
  ws: BakeWorkspace, rng: FastRng, posBuf: Float32Array, count: number, outOrder: Int32Array, cx: number, cz: number, groupSize = 1
): void {
  let yMin = 1, yMax = 0;
  for (let i = 0; i < count; i++) { const y = posBuf[i * 4 + 1]; if (y < yMin) yMin = y; if (y > yMax) yMax = y; }
  const invY = 1 / Math.max(0.02, yMax - yMin);
  const unitCount = Math.floor(count / groupSize), tailStart = unitCount * groupSize;
  ws.sCnt.fill(0);
  for (let u = 0; u < unitCount; u++) {
    const o = u * groupSize * 4, az = Math.min(STRATA_AZ - 1, Math.floor(((Math.atan2(posBuf[o + 2] - cz, posBuf[o] - cx) + Math.PI) / TAU) * STRATA_AZ));
    const s = Math.min(STRATA_Y - 1, Math.floor((posBuf[o + 1] - yMin) * invY * STRATA_Y)) * STRATA_AZ + az;
    ws.sIds[u] = s; ws.sCnt[s]++;
  }
  for (let s = 0, off = 0; s < STRATA_COUNT; s++) { ws.sOff[s] = off; ws.sCur[s] = off; off += ws.sCnt[s]; }
  for (let u = 0; u < unitCount; u++) ws.buckets[ws.sCur[ws.sIds[u]]++] = u;
  const waves = groupSize > 1 ? Math.max(1, Math.round(unitCount / 220)) : LOD_WAVES;
  ws.wCnt.fill(0);
  for (let s = 0; s < STRATA_COUNT; s++) {
    const start = ws.sOff[s], len = ws.sCnt[s], ph = rng.next();
    shuffleRange(ws.buckets, start, len, rng);
    for (let k = 0; k < len; k++) { const w = Math.min(waves - 1, Math.floor(((k + ph) / len) * waves)); ws.waves[start + k] = w; ws.wCnt[w]++; }
  }
  for (let w = 0, wOff = 0; w < waves; w++) { ws.wOff[w] = wOff; ws.wCur[w] = wOff; wOff += ws.wCnt[w]; }
  for (let u = 0; u < unitCount; u++) ws.uOrder[ws.wCur[ws.waves[u]]++] = ws.buckets[u];
  for (let w = 0; w < waves; w++) shuffleRange(ws.uOrder, ws.wOff[w], ws.wCnt[w], rng);
  let out = 0;
  if (groupSize > 1) {
    const w0Len = ws.wCnt[0], midLobe = Math.floor(groupSize / 2);
    for (let u = 0; u < w0Len; u++) outOrder[out++] = ws.uOrder[u] * groupSize + midLobe;
    for (let u = 0; u < w0Len; u++) { const b = ws.uOrder[u] * groupSize; for (let g = 0; g < groupSize; g++) if (g !== midLobe) outOrder[out++] = b + g; }
    for (let u = w0Len; u < unitCount; u++) { const b = ws.uOrder[u] * groupSize; for (let g = 0; g < groupSize; g++) outOrder[out++] = b + g; }
  } else {
    for (let u = 0; u < unitCount; u++) outOrder[out++] = ws.uOrder[u];
  }
  for (let i = tailStart; i < count; i++) outOrder[out++] = i;
}

export function bakeTreeArchetypeTemplates(): TreeArchetypeTemplateData {
  const posMeta = new Float32Array(TREE_TEMPLATE_TOTAL_SPLATS * 4), attrs = new Uint32Array(TREE_TEMPLATE_TOTAL_SPLATS * 4);
  const ws = createWorkspace();
  for (let arch = 0; arch < ARCH_COUNT; arch++) {
    const rng = new FastRng((arch + 1) * 0x45d9f3b + 0x1337beef);
    const style = buildArchetypeTwigs(ws, rng, Math.floor(arch / 3), arch % 3);
    const leafGrp = style.biome === 2 && style.variant === 1 ? 4 : 5;
    emitTwigWood(ws, rng);
    emitPairedLeafFans(ws, rng, style);
    buildStratifiedOrder(ws, rng, ws.wPos, WOOD_PER_ARCH, ws.orderW, style.cx, style.cz, 1);
    buildStratifiedOrder(ws, rng, ws.lPos, LEAF_PER_ARCH, ws.orderL, style.cx, style.cz, leafGrp);
    const baseSlot = arch * TREE_TEMPLATE_SPLATS_PER_ARCH;
    for (let i = 0, wi = 0, li = 0; i < TREE_TEMPLATE_SPLATS_PER_ARCH; ) {
      const pickW = wi < WOOD_PER_ARCH && (li >= LEAF_PER_ARCH || wi * TREE_TEMPLATE_SPLATS_PER_ARCH <= i * WOOD_PER_ARCH);
      if (pickW) {
        const sOff = ws.orderW[wi++] * 4, dOff = (baseSlot + i++) * 4;
        for (let c = 0; c < 4; c++) { posMeta[dOff + c] = ws.wPos[sOff + c]; attrs[dOff + c] = ws.wAttr[sOff + c]; }
      } else {
        const burst = Math.min(i < 256 ? 1 : leafGrp, LEAF_PER_ARCH - li, TREE_TEMPLATE_SPLATS_PER_ARCH - i);
        for (let b = 0; b < burst; b++) {
          const sOff = ws.orderL[li++] * 4, dOff = (baseSlot + i++) * 4;
          for (let c = 0; c < 4; c++) { posMeta[dOff + c] = ws.lPos[sOff + c]; attrs[dOff + c] = ws.lAttr[sOff + c]; }
        }
      }
    }
  }
  return { posMeta, attrs, splatsPerArch: TREE_TEMPLATE_SPLATS_PER_ARCH, totalSplats: TREE_TEMPLATE_TOTAL_SPLATS };
}
