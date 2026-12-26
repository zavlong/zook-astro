/**
 * Zook Astro — Shared Procedural Geometry Primitives for Colony Buildings & Rural Props
 *
 * Outward-CCW vertex emitters using `PROP_VERTEX_STRIDE = 32` bytes (`pos(3) + nrm(3) + uv(2)`).
 * `uv.x` encodes material tag; `uv.y` encodes normalized height `[0, 1]`.
 */

export type V3 = readonly [number, number, number];
export const CITY_FLOATS_PER_VERT = 8;
export const PLINTH_Y = -0.32;

export const MAT_CONCRETE = 0.0;
export const MAT_ORGANIC = 0.12;
export const MAT_FACADE = 0.25;
export const MAT_CROP_WOOD = 0.37;
export const MAT_DOME = 0.50;
export const MAT_ORE_SOIL = 0.62;
export const MAT_METAL = 0.75;
export const MAT_WATER_HULL = 0.84;
export const MAT_SOLAR_PANEL = 0.90;
export const MAT_BEACON = 1.00;

export function sub3(a: V3, b: V3): V3 {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}
export function cross3(a: V3, b: V3): V3 {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}
export function norm3(v: V3): V3 {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
}
export function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

export function pushVert(verts: number[], p: V3, n: V3, matTag: number, vCoord: number): number {
  const idx = verts.length / CITY_FLOATS_PER_VERT;
  verts.push(p[0], p[1], p[2], n[0], n[1], n[2], matTag, clamp01(vCoord));
  return idx;
}

export function pushQuad(
  verts: number[],
  inds: number[],
  a: V3,
  b: V3,
  c: V3,
  d: V3,
  matTag: number
): void {
  const n = norm3(cross3(sub3(b, a), sub3(c, a)));
  const ia = pushVert(verts, a, n, matTag, a[1]);
  const ib = pushVert(verts, b, n, matTag, b[1]);
  const ic = pushVert(verts, c, n, matTag, c[1]);
  const id = pushVert(verts, d, n, matTag, d[1]);
  inds.push(ia, ib, ic, ia, ic, id);
}

export function pushTri(
  verts: number[],
  inds: number[],
  a: V3,
  b: V3,
  c: V3,
  matTag: number
): void {
  const n = norm3(cross3(sub3(b, a), sub3(c, a)));
  const ia = pushVert(verts, a, n, matTag, a[1]);
  const ib = pushVert(verts, b, n, matTag, b[1]);
  const ic = pushVert(verts, c, n, matTag, c[1]);
  inds.push(ia, ib, ic);
}

export function pushBox(
  verts: number[],
  inds: number[],
  cx: number,
  cz: number,
  y0: number,
  y1: number,
  hx: number,
  hz: number,
  sideMat: number,
  topMat: number = MAT_METAL,
  withTop = true
): void {
  const x0 = cx - hx, x1 = cx + hx;
  const z0 = cz - hz, z1 = cz + hz;
  pushQuad(verts, inds, [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], sideMat);
  pushQuad(verts, inds, [x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], sideMat);
  pushQuad(verts, inds, [x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], sideMat);
  pushQuad(verts, inds, [x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], sideMat);
  if (withTop) {
    pushQuad(verts, inds, [x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], topMat);
  }
}

export function pushGableBox(
  verts: number[],
  inds: number[],
  cx: number,
  cz: number,
  y0: number,
  yEave: number,
  yRidge: number,
  hx: number,
  hz: number,
  wallMat: number,
  roofMat: number
): void {
  pushBox(verts, inds, cx, cz, y0, yEave, hx, hz, wallMat, roofMat, false);
  const x0 = cx - hx, x1 = cx + hx;
  const z0 = cz - hz, z1 = cz + hz;
  // Gable end triangles (+Z, -Z)
  pushTri(verts, inds, [x0, yEave, z1], [x1, yEave, z1], [cx, yRidge, z1], wallMat);
  pushTri(verts, inds, [x1, yEave, z0], [x0, yEave, z0], [cx, yRidge, z0], wallMat);
  // Sloped roof planes
  pushQuad(verts, inds, [x1, yEave, z1], [x1, yEave, z0], [cx, yRidge, z0], [cx, yRidge, z1], roofMat);
  pushQuad(verts, inds, [x0, yEave, z0], [x0, yEave, z1], [cx, yRidge, z1], [cx, yRidge, z0], roofMat);
}

export function pushPrism(
  verts: number[],
  inds: number[],
  cx: number,
  cz: number,
  y0: number,
  y1: number,
  r0: number,
  r1: number,
  sides: number,
  rotRad: number,
  sideMat: number,
  topMat: number = MAT_METAL,
  smooth = false
): void {
  for (let i = 0; i < sides; i++) {
    const a0 = rotRad + (i / sides) * Math.PI * 2;
    const a1 = rotRad + ((i + 1) / sides) * Math.PI * 2;
    const c0 = Math.cos(a0), s0 = Math.sin(a0);
    const c1 = Math.cos(a1), s1 = Math.sin(a1);
    const p00: V3 = [cx + c0 * r0, y0, cz - s0 * r0];
    const p10: V3 = [cx + c1 * r0, y0, cz - s1 * r0];
    const p11: V3 = [cx + c1 * r1, y1, cz - s1 * r1];
    const p01: V3 = [cx + c0 * r1, y1, cz - s0 * r1];
    if (smooth) {
      const n0 = norm3([c0, 0, -s0]);
      const n1 = norm3([c1, 0, -s1]);
      const i00 = pushVert(verts, p00, n0, sideMat, y0);
      const i10 = pushVert(verts, p10, n1, sideMat, y0);
      const i11 = pushVert(verts, p11, n1, sideMat, y1);
      const i01 = pushVert(verts, p01, n0, sideMat, y1);
      inds.push(i00, i10, i11, i00, i11, i01);
    } else {
      pushQuad(verts, inds, p00, p10, p11, p01, sideMat);
    }
    if (r1 > 0.002) {
      const topC = pushVert(verts, [cx, y1, cz], [0, 1, 0], topMat, y1);
      const ta = pushVert(verts, p01, [0, 1, 0], topMat, y1);
      const tb = pushVert(verts, p11, [0, 1, 0], topMat, y1);
      inds.push(topC, ta, tb);
    }
  }
}

export function pushDome(
  verts: number[],
  inds: number[],
  cx: number,
  cz: number,
  yBase: number,
  radius: number,
  height: number,
  slices: number,
  rings: number,
  matTag: number,
  capBottom = false
): void {
  for (let r = 0; r < rings; r++) {
    const phi0 = (r / rings) * (Math.PI * 0.5);
    const phi1 = ((r + 1) / rings) * (Math.PI * 0.5);
    const y0 = yBase + Math.sin(phi0) * height;
    const y1 = yBase + Math.sin(phi1) * height;
    const rr0 = Math.cos(phi0) * radius;
    const rr1 = Math.cos(phi1) * radius;
    for (let s = 0; s < slices; s++) {
      const t0 = (s / slices) * Math.PI * 2;
      const t1 = ((s + 1) / slices) * Math.PI * 2;
      const p00: V3 = [cx + Math.cos(t0) * rr0, y0, cz - Math.sin(t0) * rr0];
      const p10: V3 = [cx + Math.cos(t1) * rr0, y0, cz - Math.sin(t1) * rr0];
      const p11: V3 = [cx + Math.cos(t1) * rr1, y1, cz - Math.sin(t1) * rr1];
      const p01: V3 = [cx + Math.cos(t0) * rr1, y1, cz - Math.sin(t0) * rr1];
      const n00 = norm3([Math.cos(t0) * Math.cos(phi0), Math.sin(phi0), -Math.sin(t0) * Math.cos(phi0)]);
      const n10 = norm3([Math.cos(t1) * Math.cos(phi0), Math.sin(phi0), -Math.sin(t1) * Math.cos(phi0)]);
      const n11 = norm3([Math.cos(t1) * Math.cos(phi1), Math.sin(phi1), -Math.sin(t1) * Math.cos(phi1)]);
      const n01 = norm3([Math.cos(t0) * Math.cos(phi1), Math.sin(phi1), -Math.sin(t0) * Math.cos(phi1)]);
      const i00 = pushVert(verts, p00, n00, matTag, y0);
      const i10 = pushVert(verts, p10, n10, matTag, y0);
      const i11 = pushVert(verts, p11, n11, matTag, y1);
      const i01 = pushVert(verts, p01, n01, matTag, y1);
      inds.push(i00, i10, i11, i00, i11, i01);
    }
  }
  if (capBottom) {
    const botC = pushVert(verts, [cx, yBase, cz], [0, -1, 0], matTag, 0);
    for (let s = 0; s < slices; s++) {
      const t0 = (s / slices) * Math.PI * 2;
      const t1 = ((s + 1) / slices) * Math.PI * 2;
      const a = pushVert(verts, [cx + Math.cos(t1) * radius, yBase, cz - Math.sin(t1) * radius], [0, -1, 0], matTag, 0);
      const b = pushVert(verts, [cx + Math.cos(t0) * radius, yBase, cz - Math.sin(t0) * radius], [0, -1, 0], matTag, 0);
      inds.push(botC, a, b);
    }
  }
}

export function pushConeHeap(
  verts: number[],
  inds: number[],
  cx: number,
  cz: number,
  y0: number,
  y1: number,
  rx: number,
  rz: number,
  sides: number,
  matTag: number
): void {
  const apex: V3 = [cx, y1, cz];
  for (let i = 0; i < sides; i++) {
    const a0 = (i / sides) * Math.PI * 2;
    const a1 = ((i + 1) / sides) * Math.PI * 2;
    const p0: V3 = [cx + Math.cos(a0) * rx, y0, cz - Math.sin(a0) * rz];
    const p1: V3 = [cx + Math.cos(a1) * rx, y0, cz - Math.sin(a1) * rz];
    pushTri(verts, inds, p0, p1, apex, matTag);
  }
}

/**
 * Emits a thin tilted photovoltaic panel or heliostat mirror slab rotated around local X
 * (plus optional yaw around Y) with outward-CCW normals.
 */
export function pushTiltedPanel(
  verts: number[],
  inds: number[],
  cx: number,
  cz: number,
  yCenter: number,
  hx: number,
  hz: number,
  thickness: number,
  tiltRad: number,
  topMat: number = MAT_SOLAR_PANEL,
  backMat: number = MAT_METAL,
  yawRad = 0
): void {
  const ct = Math.cos(tiltRad);
  const st = Math.sin(tiltRad);
  const cy = Math.cos(yawRad);
  const sy = Math.sin(yawRad);
  const hy = thickness * 0.5;
  const xform = (lx: number, ly: number, lz: number): V3 => {
    const ty = ly * ct - lz * st;
    const tz = ly * st + lz * ct;
    return [cx + lx * cy - tz * sy, yCenter + ty, cz + lx * sy + tz * cy];
  };
  const t0 = xform(-hx, hy, hz);
  const t1 = xform(hx, hy, hz);
  const t2 = xform(hx, hy, -hz);
  const t3 = xform(-hx, hy, -hz);
  const b0 = xform(-hx, -hy, hz);
  const b1 = xform(hx, -hy, hz);
  const b2 = xform(hx, -hy, -hz);
  const b3 = xform(-hx, -hy, -hz);
  // Active top photovoltaic/mirror face (+Y rotated)
  pushQuad(verts, inds, t0, t1, t2, t3, topMat);
  // Underside & perimeter rim
  pushQuad(verts, inds, b3, b2, b1, b0, backMat);
  pushQuad(verts, inds, b0, b1, t1, t0, backMat);
  pushQuad(verts, inds, b1, b2, t2, t1, backMat);
  pushQuad(verts, inds, b2, b3, t3, t2, backMat);
  pushQuad(verts, inds, b3, b0, t0, t3, backMat);
}
