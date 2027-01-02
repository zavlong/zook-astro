/**
 * Zook Astro — Procedural 6-Variant Understory Shrub, Bush & Fern Atlas
 *
 * Pure CPU geometry builder emitting 6 unit-height (`y ∈ [0, 1]`) botanical
 * understory archetypes reusing `TREE_VERTEX_STRIDE = 40` bytes and the
 * `1024×1024` procedural leaf-cluster atlas:
 *   0: Tropical Fern Rosette (atlas Q2: 0,1)
 *   1: Broadleaf Forest Bush (atlas Q1: 1,0)
 *   2: Flowering / Berry Shrub (atlas Q3: 1,1 — blossom mask `.b > 0.75`)
 *   3: Subarctic Dwarf Pine / Juniper (atlas Q0: 0,0)
 *   4: Savanna Scrub / Tall Grass Clump (atlas Q3: 1,1)
 *   5: Arid Chaparral Sagebrush (atlas Q3: 1,1)
 *
 * 2-Tier LODs:
 *   - LOD0 (0–75 m): Curved woody stems + layered 8-vertex leaf cards.
 *   - LOD1 (75–280 m): Compact crossed 4-vertex alpha-masked leaf cards.
 */

import type { PropVariantRange } from './terrainRockIceMesh';

export const SHRUB_VARIANT_COUNT = 6;
export const SHRUB_MAX_PER_VARIANT = 4096;
export const SHRUB_INSTANCE_STRIDE = 32; // 2 × vec4<f32>
export const SHRUB_VERTEX_STRIDE = 40; // pos(3) + nrm(3) + partId/ao(2) + uv(2)

export interface ShrubAtlasMeshData {
  vertices: Float32Array;
  indices: Uint32Array;
  vertexCount: number;
  indexCount: number;
  variantRanges: ReadonlyArray<PropVariantRange>;
}

type V3 = readonly [number, number, number];
type V2 = readonly [number, number];
const FLOATS_PER_VERT = 10;

function sub3(a: V3, b: V3): V3 {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}
function cross3(a: V3, b: V3): V3 {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}
function norm3(v: V3): V3 {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
}
function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function pushVert(verts: number[], p: V3, n: V3, partId: number, ao: number, uv: V2): number {
  const idx = verts.length / FLOATS_PER_VERT;
  verts.push(p[0], p[1], p[2], n[0], n[1], n[2], partId, ao, clamp01(uv[0]), clamp01(uv[1]));
  return idx;
}

function pushSmoothStem(
  verts: number[],
  inds: number[],
  p0: V3,
  p1: V3,
  r0: number,
  r1: number,
  _sides: number,
  ao0: number,
  ao1: number
): void {
  const segs = 3;
  const sides = 8;
  // Gentle natural outward bow along a quadratic Bezier control point
  const dx = p1[0] - p0[0];
  const dz = p1[2] - p0[2];
  const ctrl: V3 = [
    (p0[0] + p1[0]) * 0.5 + dx * 0.22,
    (p0[1] + p1[1]) * 0.5 + Math.hypot(dx, dz) * 0.14,
    (p0[2] + p1[2]) * 0.5 + dz * 0.22,
  ];
  const pts: V3[] = [];
  const rads: number[] = [];
  for (let k = 0; k <= segs; k++) {
    const t = k / segs;
    const u = 1 - t;
    pts.push([
      u * u * p0[0] + 2 * u * t * ctrl[0] + t * t * p1[0],
      u * u * p0[1] + 2 * u * t * ctrl[1] + t * t * p1[1],
      u * u * p0[2] + 2 * u * t * ctrl[2] + t * t * p1[2],
    ]);
    rads.push(r0 + (r1 - r0) * Math.pow(t, 0.85));
  }
  const ringStarts: number[] = [];
  for (let k = 0; k <= segs; k++) {
    const axis = norm3(sub3(pts[Math.min(segs, k + 1)], pts[Math.max(0, k - 1)]));
    const ref: V3 = Math.abs(axis[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0];
    const u = norm3(cross3(ref, axis));
    const v = norm3(cross3(axis, u));
    const t = k / segs;
    const ao = ao0 + (ao1 - ao0) * t;
    const p = pts[k];
    const rad = rads[k];
    ringStarts.push(verts.length / FLOATS_PER_VERT);
    for (let i = 0; i <= sides; i++) {
      const uf = i / sides;
      const a = uf * Math.PI * 2;
      const ca = Math.cos(a), sa = Math.sin(a);
      const d: V3 = [u[0] * ca + v[0] * sa, u[1] * ca + v[1] * sa, u[2] * ca + v[2] * sa];
      pushVert(
        verts,
        [p[0] + d[0] * rad, p[1] + d[1] * rad, p[2] + d[2] * rad],
        d,
        0.0,
        ao,
        [uf, clamp01(p[1])]
      );
    }
  }
  for (let k = 0; k < segs; k++) {
    const rs0 = ringStarts[k], rs1 = ringStarts[k + 1];
    for (let i = 0; i < sides; i++) {
      inds.push(rs0 + i, rs1 + i + 1, rs1 + i, rs0 + i, rs0 + i + 1, rs1 + i + 1);
    }
  }
}

function pushOctCard(
  verts: number[],
  inds: number[],
  center: V3,
  right: V3,
  up: V3,
  halfW: number,
  halfH: number,
  aoBase: number,
  qx: number,
  qy: number
): void {
  const oct: ReadonlyArray<readonly [number, number]> = [
    [0.0, -1.0], [0.72, -0.68], [1.0, 0.0], [0.72, 0.68],
    [0.0, 1.0], [-0.72, 0.68], [-1.0, 0.0], [-0.72, -0.68],
  ];
  const uvMinX = qx * 0.5 + 0.015;
  const uvMinY = qy * 0.5 + 0.015;
  const uvSpan = 0.47;
  const rN = norm3(right);
  const uN = norm3(up);
  const cardN = norm3(cross3(rN, uN));
  const ring: number[] = [];
  for (let i = 0; i < oct.length; i++) {
    const [ox, oy] = oct[i];
    // Soft organic 3D cupping/arching so close-up fronds curve smoothly instead of flat cards
    const r2 = ox * ox + oy * oy;
    const cup = -r2 * 0.22 * Math.min(halfW, halfH);
    const px = center[0] + rN[0] * ox * halfW + uN[0] * oy * halfH + cardN[0] * cup;
    const py = clamp01(center[1] + rN[1] * ox * halfW + uN[1] * oy * halfH + cardN[1] * cup);
    const pz = center[2] + rN[2] * ox * halfW + uN[2] * oy * halfH + cardN[2] * cup;
    const bentCardN = norm3([
      cardN[0] + rN[0] * ox * 0.36 + uN[0] * oy * 0.36,
      cardN[1] + rN[1] * ox * 0.36 + uN[1] * oy * 0.36,
      cardN[2] + rN[2] * ox * 0.36 + uN[2] * oy * 0.36,
    ]);
    const outV = norm3([px, py + 0.25, pz]);
    const n = norm3([outV[0] * 0.62 + bentCardN[0] * 0.38, outV[1] * 0.62 + bentCardN[1] * 0.38, outV[2] * 0.62 + bentCardN[2] * 0.38]);
    ring.push(pushVert(verts, [px, py, pz], n, 1.0, clamp01(aoBase + oy * 0.1 + 0.05), [
      uvMinX + (ox * 0.46 + 0.5) * uvSpan,
      uvMinY + (oy * 0.46 + 0.5) * uvSpan,
    ]));
  }
  const cLift = 0.08 * Math.min(halfW, halfH);
  const cN = norm3([center[0] + cardN[0] * 0.25, center[1] + 0.32 + cardN[1] * 0.25, center[2] + cardN[2] * 0.25]);
  const cIdx = pushVert(
    verts,
    [center[0] + cardN[0] * cLift, clamp01(center[1] + cardN[1] * cLift), center[2] + cardN[2] * cLift],
    cN,
    1.0,
    clamp01(aoBase - 0.06),
    [uvMinX + 0.5 * uvSpan, uvMinY + 0.5 * uvSpan]
  );
  for (let i = 0; i < 8; i++) {
    inds.push(cIdx, ring[i], ring[(i + 1) % 8]);
  }
}

function pushQuadCard(
  verts: number[],
  inds: number[],
  center: V3,
  right: V3,
  up: V3,
  halfW: number,
  halfH: number,
  aoBase: number,
  qx: number,
  qy: number
): void {
  const quad: ReadonlyArray<readonly [number, number]> = [
    [-1, -1], [1, -1], [1, 1], [-1, 1],
  ];
  const uvMinX = qx * 0.5 + 0.015;
  const uvMinY = qy * 0.5 + 0.015;
  const uvSpan = 0.47;
  const rN = norm3(right);
  const uN = norm3(up);
  const cardN = norm3(cross3(rN, uN));
  const idx: number[] = [];
  for (let i = 0; i < 4; i++) {
    const [ox, oy] = quad[i];
    const px = center[0] + rN[0] * ox * halfW + uN[0] * oy * halfH;
    const py = clamp01(center[1] + rN[1] * ox * halfW + uN[1] * oy * halfH);
    const pz = center[2] + rN[2] * ox * halfW + uN[2] * oy * halfH;
    const outV = norm3([px, py + 0.25, pz]);
    const n = norm3([outV[0] * 0.72 + cardN[0] * 0.28, outV[1] * 0.72 + cardN[1] * 0.28, outV[2] * 0.72 + cardN[2] * 0.28]);
    idx.push(pushVert(verts, [px, py, pz], n, 1.0, clamp01(aoBase + oy * 0.08 + 0.04), [
      uvMinX + (ox * 0.46 + 0.5) * uvSpan,
      uvMinY + (oy * 0.46 + 0.5) * uvSpan,
    ]));
  }
  inds.push(idx[0], idx[1], idx[2], idx[0], idx[2], idx[3]);
}

function pushRosette(
  verts: number[],
  inds: number[],
  y: number,
  radius: number,
  w: number,
  h: number,
  count: number,
  pitch: number,
  rot: number,
  ao: number,
  qx: number,
  qy: number,
  simple: boolean
): void {
  const cp = Math.cos(pitch), sp = Math.sin(pitch);
  for (let i = 0; i < count; i++) {
    const a = rot + (i / count) * Math.PI * 2;
    const ca = Math.cos(a), sa = Math.sin(a);
    const c: V3 = [ca * radius, y, sa * radius];
    const r: V3 = [-sa, 0, ca];
    const u: V3 = [ca * sp, cp, sa * sp];
    if (simple) pushQuadCard(verts, inds, c, r, u, w, h, ao, qx, qy);
    else pushOctCard(verts, inds, c, r, u, w, h, ao, qx, qy);
  }
}

function buildShrubLod0(verts: number[], inds: number[], variant: number): void {
  if (variant === 0) {
    // Tropical Fern Rosette (Q2): 9 arched outward fronds + inner whorl
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * Math.PI * 2;
      const ca = Math.cos(a), sa = Math.sin(a);
      const r: V3 = [-sa, 0, ca];
      const u: V3 = [ca * 0.72, 0.69, sa * 0.72];
      pushOctCard(verts, inds, [ca * 0.34, 0.24, sa * 0.34], r, u, 0.22, 0.30, 0.76, 0, 1);
    }
    pushRosette(verts, inds, 0.42, 0.16, 0.17, 0.24, 5, 0.42, 0.35, 0.90, 0, 1, false);
  } else if (variant === 1) {
    // Broadleaf Forest Bush (Q1): 5 curved woody stems + dense dome of broadleaf sprigs
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2;
      pushSmoothStem(verts, inds, [0, 0, 0], [Math.cos(a) * 0.24, 0.34, Math.sin(a) * 0.24], 0.036, 0.015, 5, 0.38, 0.72);
    }
    pushRosette(verts, inds, 0.30, 0.28, 0.28, 0.24, 6, 0.32, 0.0, 0.68, 1, 0, false);
    pushRosette(verts, inds, 0.56, 0.16, 0.27, 0.24, 5, 0.55, 0.52, 0.86, 1, 0, false);
    pushOctCard(verts, inds, [0, 0.74, 0], [1, 0, 0], [0, 0.4, 0.92], 0.26, 0.22, 0.96, 1, 0);
  } else if (variant === 2) {
    // Flowering / Berry Shrub (Q3): branching twig bush with blossom mask in `.b > 0.75`
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + 0.2;
      pushSmoothStem(verts, inds, [0, 0, 0], [Math.cos(a) * 0.28, 0.38, Math.sin(a) * 0.28], 0.030, 0.012, 5, 0.40, 0.76);
    }
    pushRosette(verts, inds, 0.34, 0.26, 0.26, 0.25, 6, 0.36, 0.15, 0.72, 1, 1, false);
    pushRosette(verts, inds, 0.60, 0.15, 0.25, 0.23, 5, 0.62, 0.65, 0.90, 1, 1, false);
  } else if (variant === 3) {
    // Subarctic Dwarf Pine / Juniper (Q0): sprawling evergreen cushion with `+U` aligned radially outward
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2;
      pushSmoothStem(verts, inds, [0, 0, 0], [Math.cos(a) * 0.30, 0.18, Math.sin(a) * 0.30], 0.034, 0.014, 5, 0.38, 0.70);
    }
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * Math.PI * 2;
      const ca = Math.cos(a), sa = Math.sin(a);
      pushOctCard(verts, inds, [ca * 0.26, 0.22, sa * 0.26], [ca * 0.94, -0.34, sa * 0.94], [-sa * 0.88, 0.48, ca * 0.88], 0.24, 0.19, 0.66, 0, 0);
    }
    for (let i = 0; i < 5; i++) {
      const a = 0.45 + (i / 5) * Math.PI * 2;
      const ca = Math.cos(a), sa = Math.sin(a);
      pushOctCard(verts, inds, [ca * 0.14, 0.42, sa * 0.14], [ca * 0.92, -0.38, sa * 0.92], [-sa * 0.82, 0.57, ca * 0.82], 0.21, 0.17, 0.86, 0, 0);
    }
  } else if (variant === 4) {
    // Savanna Scrub / Tall Grass Clump (Q3): upward splayed tufts
    pushRosette(verts, inds, 0.44, 0.16, 0.26, 0.42, 6, 0.18, 0.1, 0.78, 1, 1, false);
    pushRosette(verts, inds, 0.56, 0.08, 0.22, 0.38, 4, 0.12, 0.55, 0.92, 1, 1, false);
  } else {
    // Arid Chaparral Sagebrush (Q3): gnarled dry woody base + airy grey-green crowns
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2;
      const tip: V3 = [Math.cos(a) * 0.30, 0.36 + (i % 2) * 0.08, Math.sin(a) * 0.30];
      pushSmoothStem(verts, inds, [0, 0, 0], tip, 0.036, 0.014, 5, 0.42, 0.74);
      pushOctCard(verts, inds, [tip[0], tip[1] + 0.12, tip[2]], [-Math.sin(a), 0, Math.cos(a)], [Math.cos(a) * 0.4, 0.92, Math.sin(a) * 0.4], 0.22, 0.20, 0.82, 1, 1);
    }
    pushRosette(verts, inds, 0.52, 0.14, 0.24, 0.22, 4, 0.42, 0.35, 0.90, 1, 1, false);
  }
}

function buildShrubLod1(verts: number[], inds: number[], variant: number): void {
  const qx = variant === 1 ? 1 : variant === 0 || variant === 3 ? 0 : 1;
  const qy = variant === 0 ? 1 : variant === 1 || variant === 3 ? 0 : 1;
  const baseY = variant === 4 ? 0.46 : variant === 3 ? 0.28 : 0.36;
  if (variant === 3) {
    // Outward-aligned Q0 dwarf pine cushion at LOD1
    for (let i = 0; i < 3; i++) {
      const a = variant * 0.4 + (i / 3) * Math.PI * 2;
      const ca = Math.cos(a), sa = Math.sin(a);
      pushQuadCard(verts, inds, [ca * 0.18, baseY, sa * 0.18], [ca * 0.94, -0.34, sa * 0.94], [-sa * 0.86, 0.51, ca * 0.86], 0.30, 0.24, 0.76, 0, 0);
    }
    pushQuadCard(verts, inds, [0, baseY + 0.14, 0], [1, 0, 0], [0, 0.55, 0.84], 0.28, 0.22, 0.90, 0, 0);
    pushQuadCard(verts, inds, [0, baseY + 0.14, 0], [0, 0, 1], [0.84, 0.55, 0], 0.28, 0.22, 0.90, 0, 0);
    return;
  }
  pushRosette(verts, inds, baseY, 0.14, 0.34, variant === 4 ? 0.44 : 0.32, 3, 0.30, variant * 0.4, 0.76, qx, qy, true);
  pushQuadCard(verts, inds, [0, baseY + 0.16, 0], [1, 0, 0], [0, 0.55, 0.84], 0.30, 0.26, 0.90, qx, qy);
  pushQuadCard(verts, inds, [0, baseY + 0.16, 0], [0, 0, 1], [0.84, 0.55, 0], 0.30, 0.26, 0.90, qx, qy);
}

function buildAtlas(builder: (v: number[], i: number[], variant: number) => void): ShrubAtlasMeshData {
  const verts: number[] = [];
  const inds: number[] = [];
  const variantRanges: PropVariantRange[] = [];
  for (let v = 0; v < SHRUB_VARIANT_COUNT; v++) {
    const firstIndex = inds.length;
    builder(verts, inds, v);
    variantRanges.push({ variantId: v, firstIndex, indexCount: inds.length - firstIndex });
  }
  return {
    vertices: new Float32Array(verts),
    indices: new Uint32Array(inds),
    vertexCount: verts.length / FLOATS_PER_VERT,
    indexCount: inds.length,
    variantRanges,
  };
}

export function createProceduralShrubAtlasMeshes(): {
  lod0: ShrubAtlasMeshData;
  lod1: ShrubAtlasMeshData;
} {
  return {
    lod0: buildAtlas(buildShrubLod0),
    lod1: buildAtlas(buildShrubLod1),
  };
}
