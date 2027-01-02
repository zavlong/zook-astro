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
  smooth = false,
  capTop = true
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
    if (capTop && r1 > 0.002) {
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

/**
 * Emits a rectangular box connecting any two 3D points `p0 -> p1` with half-width `r`
 * (used for truss braces, pipelines, skybridges, and crane jibs).
 */
export function pushStrut(
  verts: number[],
  inds: number[],
  p0: V3,
  p1: V3,
  r: number,
  matTag: number
): void {
  const dx = p1[0] - p0[0], dy = p1[1] - p0[1], dz = p1[2] - p0[2];
  const len = Math.hypot(dx, dy, dz);
  if (len < 1e-4) return;
  const fwd: V3 = [dx / len, dy / len, dz / len];
  const upRef: V3 = Math.abs(fwd[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0];
  const right = norm3(cross3(fwd, upRef));
  const up = norm3(cross3(right, fwd));
  const mk = (base: V3, sx: number, sy: number): V3 => [
    base[0] + right[0] * sx + up[0] * sy,
    base[1] + right[1] * sx + up[1] * sy,
    base[2] + right[2] * sx + up[2] * sy,
  ];
  const a0 = mk(p0, -r, -r), a1 = mk(p0, r, -r), a2 = mk(p0, r, r), a3 = mk(p0, -r, r);
  const b0 = mk(p1, -r, -r), b1 = mk(p1, r, -r), b2 = mk(p1, r, r), b3 = mk(p1, -r, r);
  pushQuad(verts, inds, a0, b0, b1, a1, matTag);
  pushQuad(verts, inds, a1, b1, b2, a2, matTag);
  pushQuad(verts, inds, a2, b2, b3, a3, matTag);
  pushQuad(verts, inds, a3, b3, b0, a0, matTag);
}

/**
 * Recessed parapet roof rim + deck + small rooftop mechanical unit so Overview angles look grounded.
 */
export function pushSteppedRoofCap(
  verts: number[],
  inds: number[],
  cx: number,
  cz: number,
  yTop: number,
  hx: number,
  hz: number,
  hParapet: number,
  wallMat: number,
  roofMat: number = MAT_CONCRETE,
  addMech = true
): void {
  const t = Math.min(hx, hz) * 0.14;
  const y1 = yTop + hParapet;
  // Recessed roof slab
  pushQuad(verts, inds, [cx - hx + t, yTop + 0.002, cz + hz - t], [cx + hx - t, yTop + 0.002, cz + hz - t], [cx + hx - t, yTop + 0.002, cz - hz + t], [cx - hx + t, yTop + 0.002, cz - hz + t], roofMat);
  // 4 thin perimeter parapet walls
  pushBox(verts, inds, cx, cz + hz - t * 0.5, yTop, y1, hx, t * 0.5, wallMat, wallMat);
  pushBox(verts, inds, cx, cz - hz + t * 0.5, yTop, y1, hx, t * 0.5, wallMat, wallMat);
  pushBox(verts, inds, cx - hx + t * 0.5, cz, yTop, y1, t * 0.5, Math.max(0.01, hz - t), wallMat, wallMat);
  pushBox(verts, inds, cx + hx - t * 0.5, cz, yTop, y1, t * 0.5, Math.max(0.01, hz - t), wallMat, wallMat);
  if (addMech && hx > 0.12 && hz > 0.12) {
    pushBox(verts, inds, cx - hx * 0.22, cz - hz * 0.16, yTop, yTop + hParapet * 1.9, hx * 0.28, hz * 0.26, MAT_METAL, MAT_METAL);
  }
}

/**
 * Articulated 4-legged lattice-truss tower (corner columns, horizontal decks & diagonal X-braces).
 */
export function pushLatticeTower(
  verts: number[],
  inds: number[],
  cx: number,
  cz: number,
  y0: number,
  y1: number,
  r0: number,
  r1: number,
  tiers: number,
  matTag: number = MAT_METAL,
  legRadius?: number
): void {
  const legR = legRadius ?? Math.max(0.008, r0 * 0.14);
  const braceR = legR * 0.55;
  const cornerAt = (t: number, i: number): V3 => {
    const y = y0 + (y1 - y0) * t;
    const r = r0 + (r1 - r0) * t;
    const sx = i === 0 || i === 3 ? -r : r;
    const sz = i === 0 || i === 1 ? r : -r;
    return [cx + sx, y, cz + sz];
  };
  for (let c = 0; c < 4; c++) {
    pushStrut(verts, inds, cornerAt(0, c), cornerAt(1, c), legR, matTag);
  }
  for (let k = 0; k < tiers; k++) {
    const t0 = k / tiers;
    const t1 = (k + 1) / tiers;
    for (let f = 0; f < 4; f++) {
      const fN = (f + 1) & 3;
      const a0 = cornerAt(t0, f);
      const a1 = cornerAt(t0, fN);
      const b0 = cornerAt(t1, f);
      const b1 = cornerAt(t1, fN);
      pushStrut(verts, inds, b0, b1, braceR * 1.1, matTag);
      pushStrut(verts, inds, a0, b1, braceR, matTag);
      if (tiers <= 4) pushStrut(verts, inds, a1, b0, braceR, matTag);
    }
  }
}

/**
 * Slender tapered comms/lightning mast capped with a realistic pinpoint strobe light.
 */
export function pushSpireMast(
  verts: number[],
  inds: number[],
  cx: number,
  cz: number,
  y0: number,
  y1: number,
  baseR: number,
  matMetal: number = MAT_METAL,
  matBeacon: number = MAT_BEACON
): void {
  const tipH = Math.min(0.022, Math.max(0.010, (y1 - y0) * 0.14));
  const yShaft = Math.max(y0 + 0.01, y1 - tipH);
  pushPrism(verts, inds, cx, cz, y0, yShaft, baseR, baseR * 0.35, 6, 0, matMetal, matMetal, true);
  const br = Math.max(0.008, Math.min(0.016, baseR * 0.72));
  pushBox(verts, inds, cx, cz, yShaft, y1, br, br, matBeacon, matBeacon);
}

/**
 * Smooth vertical industrial tank with base skirt, equatorial weld rings & domed cap.
 */
export function pushRibbedTank(
  verts: number[],
  inds: number[],
  cx: number,
  cz: number,
  y0: number,
  y1: number,
  r: number,
  sides: number,
  matWall: number = MAT_METAL,
  matTrim: number = MAT_CONCRETE,
  simple = false
): void {
  const domeH = Math.min(r * 0.85, (y1 - y0) * 0.28);
  const yCylTop = y1 - domeH;
  if (!simple) {
    pushPrism(verts, inds, cx, cz, y0, y0 + 0.025, r * 1.07, r * 1.03, sides, 0, matTrim, matTrim, true);
  }
  pushPrism(verts, inds, cx, cz, y0, yCylTop, r, r, sides, 0, matWall, matWall, true);
  pushDome(verts, inds, cx, cz, yCylTop, r, domeH, sides, simple ? 2 : 3, matWall);
  if (!simple) {
    const midY = (y0 + yCylTop) * 0.5;
    pushPrism(verts, inds, cx, cz, midY - 0.008, midY + 0.008, r * 1.045, r * 1.045, sides, 0, matTrim, matTrim, true);
    pushPrism(verts, inds, cx, cz, yCylTop - 0.012, yCylTop + 0.004, r * 1.045, r * 1.045, sides, 0, matTrim, matTrim, true);
  }
}

/**
 * Curtain-wall box framed by projecting corner/bay pilasters and cornice ledges
 * so skyscrapers catch raking sunlight cleanly instead of reading as flat cubes.
 */
export function pushPilasterBox(
  verts: number[],
  inds: number[],
  cx: number,
  cz: number,
  y0: number,
  y1: number,
  hx: number,
  hz: number,
  baysX: number,
  baysZ: number,
  wallMat: number,
  trimMat: number,
  roofMat: number = MAT_CONCRETE
): void {
  pushBox(verts, inds, cx, cz, y0, y1, hx, hz, wallMat, roofMat);
  const pOut = Math.min(hx, hz) * 0.09 + 0.006;
  const pThick = Math.min(hx, hz) * 0.11 + 0.006;
  // Horizontal cornice band at top & base collar
  const cH = Math.min(0.022, (y1 - y0) * 0.09);
  pushBox(verts, inds, cx, cz, y1 - cH, y1, hx + pOut * 0.65, hz + pOut * 0.65, trimMat, roofMat);
  // Vertical pilasters along ±Z faces
  for (let i = 0; i <= baysX; i++) {
    const px = cx - hx + (i / Math.max(1, baysX)) * hx * 2;
    pushBox(verts, inds, px, cz + hz, y0, y1, pThick * 0.5, pOut, trimMat, trimMat);
    pushBox(verts, inds, px, cz - hz, y0, y1, pThick * 0.5, pOut, trimMat, trimMat);
  }
  // Vertical pilasters along ±X faces (skip corners already placed)
  for (let j = 1; j < baysZ; j++) {
    const pz = cz - hz + (j / Math.max(1, baysZ)) * hz * 2;
    pushBox(verts, inds, cx + hx, pz, y0, y1, pOut, pThick * 0.5, trimMat, trimMat);
    pushBox(verts, inds, cx - hx, pz, y0, y1, pOut, pThick * 0.5, trimMat, trimMat);
  }
}
