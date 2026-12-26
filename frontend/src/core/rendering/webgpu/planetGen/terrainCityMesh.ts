/**
 * Zook Astro — Procedural 8-Archetype Colony Building Atlas
 *
 * Pure CPU geometry builder emitting 8 unit-height (`y ∈ [-0.32, 1.0]`) architectural
 * archetypes reusing `PROP_VERTEX_STRIDE = 32` bytes (`pos(3) + nrm(3) + uv(2)`):
 *   0: Arcology Spire / Megatower        (podium + 3 setbacks + spire + beacon)
 *   1: Glass-and-Steel Skyscraper        (plinth + chamfered shaft + crown + beacon)
 *   2: Mid-Rise Residential Hab-Block    (stepped terraced courtyard block)
 *   3: Low-Rise Civic / Plaza Module     (wide podium + cantilevered upper floor)
 *   4: Pressurized Geodesic Bio-Dome     (collar + geodesic hemisphere + airlock)
 *   5: Industrial Refinery & Silos       (pad + twin silos + flare tower + beacon)
 *   6: Research Observatory / Array      (octagonal lab + tower + angled dish + beacon)
 *   7: Spaceport Landing Pad & ATC Tower (wide pad + side control tower + 4 beacons)
 *
 * `uv.x` encodes material tag:
 *   0.00 = concrete plinth / foundation
 *   0.25 = building facade + procedural floor/window grid
 *   0.50 = pressurized geodesic glass dome
 *   0.75 = brushed metallic trim / silos / roof
 *   1.00 = emissive aviation / empire-color beacon
 * `uv.y` encodes normalized height `[0, 1]`.
 */

import type { PropVariantRange } from './terrainRockIceMesh';

export const CITY_VARIANT_COUNT = 8;
export const CITY_MAX_PER_VARIANT = 2048;
export const CITY_INSTANCE_STRIDE = 32; // 2 × vec4<f32>
export const CITY_VERTEX_STRIDE = 32;   // pos(3) + nrm(3) + uv(2)

export interface CityAtlasMeshData {
  vertices: Float32Array;
  indices: Uint32Array;
  vertexCount: number;
  indexCount: number;
  variantRanges: ReadonlyArray<PropVariantRange>;
}

type V3 = readonly [number, number, number];
const FLOATS_PER_VERT = 8;
const PLINTH_Y = -0.32;

const MAT_CONCRETE = 0.0;
const MAT_FACADE = 0.25;
const MAT_DOME = 0.5;
const MAT_METAL = 0.75;
const MAT_BEACON = 1.0;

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

function pushVert(verts: number[], p: V3, n: V3, matTag: number, vCoord: number): number {
  const idx = verts.length / FLOATS_PER_VERT;
  verts.push(p[0], p[1], p[2], n[0], n[1], n[2], matTag, clamp01(vCoord));
  return idx;
}

function pushQuad(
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

/** Outward-CCW axis-aligned box with optional roof/side material override. */
function pushBox(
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
  // +Z (South), +X (East), -Z (North), -X (West)
  pushQuad(verts, inds, [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], sideMat);
  pushQuad(verts, inds, [x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], sideMat);
  pushQuad(verts, inds, [x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], sideMat);
  pushQuad(verts, inds, [x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], sideMat);
  if (withTop) {
    pushQuad(verts, inds, [x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], topMat);
  }
}

/** Outward-CCW tapered regular prism / cylinder with optional top cap. */
function pushPrism(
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

/** Outward-CCW hemisphere geodesic dome. */
function pushDome(
  verts: number[],
  inds: number[],
  cx: number,
  cz: number,
  yBase: number,
  radius: number,
  height: number,
  slices: number,
  rings: number,
  matTag: number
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
}

function buildCityVariant(verts: number[], inds: number[], v: number, simple: boolean): void {
  if (v === 0) {
    // Arcology Spire / Megatower
    pushBox(verts, inds, 0, 0, PLINTH_Y, 0.08, 0.36, 0.36, MAT_CONCRETE, MAT_CONCRETE);
    pushBox(verts, inds, 0, 0, 0.08, 0.34, 0.28, 0.28, MAT_FACADE, MAT_METAL);
    pushBox(verts, inds, 0, 0, 0.34, 0.62, 0.20, 0.20, MAT_FACADE, MAT_METAL);
    pushBox(verts, inds, 0, 0, 0.62, 0.80, 0.12, 0.12, MAT_FACADE, MAT_METAL);
    if (!simple) {
      pushPrism(verts, inds, 0, 0, 0.08, 0.30, 0.32, 0.16, 4, Math.PI * 0.25, MAT_METAL, MAT_METAL);
      pushPrism(verts, inds, 0, 0, 0.80, 0.96, 0.036, 0.010, 6, 0, MAT_METAL, MAT_METAL, true);
      pushBox(verts, inds, 0, 0, 0.96, 1.00, 0.025, 0.025, MAT_BEACON, MAT_BEACON);
    } else {
      pushPrism(verts, inds, 0, 0, 0.80, 1.00, 0.032, 0.012, 4, 0, MAT_BEACON, MAT_BEACON);
    }
  } else if (v === 1) {
    // Glass-and-Steel Skyscraper
    pushBox(verts, inds, 0, 0, PLINTH_Y, 0.07, 0.32, 0.28, MAT_CONCRETE, MAT_CONCRETE);
    pushPrism(verts, inds, 0, 0, 0.07, 0.86, 0.30, 0.26, simple ? 4 : 8, Math.PI * 0.125, MAT_FACADE, MAT_METAL);
    pushBox(verts, inds, 0, 0, 0.86, 0.95, 0.16, 0.14, MAT_METAL, MAT_METAL);
    if (!simple) {
      pushBox(verts, inds, 0.08, 0.0, 0.95, 1.00, 0.022, 0.022, MAT_BEACON, MAT_BEACON);
      pushBox(verts, inds, -0.08, 0.0, 0.95, 1.00, 0.022, 0.022, MAT_BEACON, MAT_BEACON);
    }
  } else if (v === 2) {
    // Mid-Rise Residential Hab-Block (stepped terraced courtyard)
    pushBox(verts, inds, 0, 0, PLINTH_Y, 0.08, 0.44, 0.38, MAT_CONCRETE, MAT_CONCRETE);
    pushBox(verts, inds, 0, 0.12, 0.08, 0.56, 0.38, 0.18, MAT_FACADE, MAT_METAL);
    pushBox(verts, inds, -0.18, -0.14, 0.08, 0.72, 0.18, 0.18, MAT_FACADE, MAT_METAL);
    if (!simple) {
      pushBox(verts, inds, 0.18, -0.14, 0.08, 0.42, 0.18, 0.18, MAT_FACADE, MAT_METAL);
      pushBox(verts, inds, -0.18, -0.14, 0.72, 0.80, 0.08, 0.08, MAT_METAL, MAT_METAL);
    }
  } else if (v === 3) {
    // Low-Rise Civic / Plaza Module
    pushBox(verts, inds, 0, 0, PLINTH_Y, 0.10, 0.46, 0.40, MAT_CONCRETE, MAT_CONCRETE);
    pushBox(verts, inds, 0, 0, 0.10, 0.42, 0.34, 0.28, MAT_FACADE, MAT_METAL);
    pushBox(verts, inds, 0, 0, 0.42, 0.64, 0.42, 0.34, MAT_FACADE, MAT_METAL);
    if (!simple) {
      pushBox(verts, inds, 0, 0, 0.64, 0.70, 0.24, 0.20, MAT_METAL, MAT_METAL);
      pushBox(verts, inds, 0.20, 0.16, 0.70, 0.75, 0.024, 0.024, MAT_BEACON, MAT_BEACON);
    }
  } else if (v === 4) {
    // Pressurized Geodesic Bio-Dome
    pushPrism(verts, inds, 0, 0, PLINTH_Y, 0.14, 0.44, 0.42, simple ? 8 : 12, 0, MAT_CONCRETE, MAT_CONCRETE, true);
    pushDome(verts, inds, 0, 0, 0.14, 0.40, 0.56, simple ? 8 : 14, simple ? 3 : 6, MAT_DOME);
    if (!simple) {
      // Airlock tunnel wings
      pushBox(verts, inds, 0.44, 0, -0.04, 0.20, 0.10, 0.09, MAT_METAL, MAT_METAL);
      pushBox(verts, inds, -0.44, 0, -0.04, 0.20, 0.10, 0.09, MAT_METAL, MAT_METAL);
      pushBox(verts, inds, 0, 0, 0.70, 0.76, 0.032, 0.032, MAT_BEACON, MAT_BEACON);
    }
  } else if (v === 5) {
    // Industrial Refinery & Twin Silos
    pushBox(verts, inds, 0, 0, PLINTH_Y, 0.08, 0.46, 0.42, MAT_CONCRETE, MAT_CONCRETE);
    pushPrism(verts, inds, -0.20, 0.12, 0.08, 0.62, 0.16, 0.16, simple ? 6 : 10, 0, MAT_METAL, MAT_METAL, true);
    pushPrism(verts, inds, 0.16, 0.12, 0.08, 0.54, 0.14, 0.14, simple ? 6 : 10, 0, MAT_METAL, MAT_METAL, true);
    pushBox(verts, inds, -0.04, -0.18, 0.08, 0.36, 0.28, 0.14, MAT_FACADE, MAT_METAL);
    pushPrism(verts, inds, 0.28, -0.20, 0.08, 0.94, 0.055, 0.035, 6, 0, MAT_METAL, MAT_METAL, true);
    if (!simple) {
      pushBox(verts, inds, 0.28, -0.20, 0.94, 1.00, 0.040, 0.040, MAT_BEACON, MAT_BEACON);
    }
  } else if (v === 6) {
    // Research Observatory / Sensor Array
    pushPrism(verts, inds, 0, 0, PLINTH_Y, 0.22, 0.38, 0.34, 8, Math.PI * 0.125, MAT_CONCRETE, MAT_METAL);
    pushPrism(verts, inds, 0, 0, 0.22, 0.68, 0.16, 0.12, 8, 0, MAT_FACADE, MAT_METAL);
    if (!simple) {
      pushDome(verts, inds, 0, 0, 0.68, 0.18, 0.20, 10, 4, MAT_METAL);
      pushPrism(verts, inds, 0.24, -0.18, 0.22, 0.88, 0.025, 0.012, 6, 0, MAT_METAL, MAT_METAL, true);
      pushBox(verts, inds, 0.24, -0.18, 0.88, 0.94, 0.028, 0.028, MAT_BEACON, MAT_BEACON);
    } else {
      pushDome(verts, inds, 0, 0, 0.68, 0.17, 0.18, 6, 2, MAT_METAL);
    }
  } else {
    // Spaceport Landing Pad & ATC Control Tower
    pushPrism(verts, inds, -0.04, 0, PLINTH_Y, 0.10, 0.56, 0.54, 8, Math.PI * 0.125, MAT_CONCRETE, MAT_CONCRETE);
    pushBox(verts, inds, 0.34, -0.24, 0.10, 0.72, 0.10, 0.10, MAT_FACADE, MAT_METAL);
    pushPrism(verts, inds, 0.34, -0.24, 0.72, 0.84, 0.16, 0.14, 6, 0, MAT_DOME, MAT_METAL);
    if (!simple) {
      pushBox(verts, inds, 0.34, -0.24, 0.84, 0.96, 0.018, 0.018, MAT_METAL, MAT_METAL);
      pushBox(verts, inds, 0.34, -0.24, 0.96, 1.00, 0.026, 0.026, MAT_BEACON, MAT_BEACON);
      const padPts: ReadonlyArray<readonly [number, number]> = [
        [-0.36, 0.32], [0.22, 0.32], [-0.36, -0.32], [0.10, -0.32],
      ];
      for (const [bx, bz] of padPts) {
        pushBox(verts, inds, bx, bz, 0.10, 0.15, 0.028, 0.028, MAT_BEACON, MAT_BEACON);
      }
    }
  }
}

function buildAtlas(simple: boolean): CityAtlasMeshData {
  const verts: number[] = [];
  const inds: number[] = [];
  const variantRanges: PropVariantRange[] = [];
  for (let v = 0; v < CITY_VARIANT_COUNT; v++) {
    const firstIndex = inds.length;
    buildCityVariant(verts, inds, v, simple);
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

export function createProceduralCityAtlasMeshes(): {
  lod0: CityAtlasMeshData;
  lod1: CityAtlasMeshData;
} {
  return {
    lod0: buildAtlas(false),
    lod1: buildAtlas(true),
  };
}
