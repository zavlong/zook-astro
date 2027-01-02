/**
 * Zook Astro — Procedural 15-Archetype, 3-Tier Foliage LOD Tree Atlas
 *
 * Pure CPU geometry builder emitting 5 biomes × 3 archetypes = 15 unit-height
 * (`y ∈ [0, 1]`) botanical archetypes for GPU-instanced `drawIndexedIndirect`:
 *   Biome 0 Subarctic (0..2, atlas Q0): Tall Spire Spruce, Broad Alpine Pine, Taiga Fir
 *   Biome 1 Temperate (3..5, atlas Q1): Spreading Oak, Tall Oval Maple, Twin-Fork Birch
 *   Biome 2 Tropical  (6..8, atlas Q2): Buttressed Kapok, Fan-Crown Palm, Multi-Tier Giant
 *   Biome 3 Grassland (9..11, atlas Q3): Umbrella Acacia, Baobab Savanna, Dual-Parasol Thorn
 *   Biome 4 Shrubland (12..14, atlas Q3): Chaparral Bush, Juniper Scrub, Flowering Heath
 *
 * 3-Tier LODs:
 *   - LOD0 (0–110 m): Smooth-normal curved trunks, flared root collars, arched tropical
 *     buttress roots, multi-tier branching (`partId=0`) + tightly trimmed 8-vertex
 *     octagonal polygonal leaf-cluster cards (`partId=1`) mapped into the `1024×1024`
 *     procedural leaf atlas. Alpha-masked (`discard`), never alpha-blended.
 *   - LOD1 (110–360 m): Simplified trunks/stems + larger 4-vertex simplified leaf-cluster
 *     cards (`partId=1`) mapped into the same leaf atlas (intermediate leafy stage!).
 *   - LOD2 (360 m+): Ultra-light opaque grounded biome impostors (NO `discard`, Early-Z intact).
 *
 * Vertex layout (`TREE_VERTEX_STRIDE = 40` bytes / 10 floats):
 *   pos.xyz (12 B) | normal.xyz (12 B) | partId (4 B) | crownAO (4 B) | uv.xy (8 B)
 */

export const TREE_GRID_SIDE = 192;
export const TREE_BIOME_COUNT = 5;
export const TREE_ARCHETYPES_PER_BIOME = 3;
export const TREE_ARCHETYPE_COUNT = TREE_BIOME_COUNT * TREE_ARCHETYPES_PER_BIOME; // 15
export const TREE_MAX_PER_ARCHETYPE = 8192;
export const TREE_MAX_INSTANCES = TREE_GRID_SIDE * TREE_GRID_SIDE; // 36,864 (legacy alias)
export const TREE_VERTEX_STRIDE = 40; // 10 floats

export const TREE_SPECIES_SUBARCTIC = 0;
export const TREE_SPECIES_TEMPERATE = 1;
export const TREE_SPECIES_TROPICAL = 2;
export const TREE_SPECIES_GRASSLAND = 3;
export const TREE_SPECIES_SHRUBLAND = 4;
export const TREE_SPECIES_COUNT = TREE_ARCHETYPE_COUNT; // 15

export interface ProceduralTreeMeshData {
  vertices: Float32Array;
  indices: Uint32Array;
  vertexCount: number;
  indexCount: number;
}

export interface BiomeTreeSpeciesRange {
  speciesId: number;
  firstIndex: number;
  indexCount: number;
}

export interface BiomeTreeAtlasMeshData extends ProceduralTreeMeshData {
  speciesRanges: ReadonlyArray<BiomeTreeSpeciesRange>;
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

function pushVert(
  verts: number[],
  p: V3,
  n: V3,
  partId: number,
  ao: number,
  uv: V2
): number {
  const idx = verts.length / FLOATS_PER_VERT;
  verts.push(p[0], p[1], p[2], n[0], n[1], n[2], partId, ao, clamp01(uv[0]), clamp01(uv[1]));
  return idx;
}

function pushSmoothIndexedShell(
  verts: number[],
  inds: number[],
  rings: ReadonlyArray<ReadonlyArray<V3>>,
  ringAos: ReadonlyArray<number>,
  botCenter: V3,
  botAo: number,
  topCenter: V3,
  topAo: number,
  withBotCap = true
): void {
  const numRings = rings.length;
  const sides = rings[0].length;
  const localPos: V3[] = [];
  const localAo: number[] = [];
  const localUv: V2[] = [];
  const ringIds: number[][] = [];
  const localTris: Array<[number, number, number]> = [];

  for (let r = 0; r < numRings; r++) {
    const vFrac = 0.22 + (r / Math.max(1, numRings - 1)) * 0.66;
    const ids: number[] = [];
    for (let i = 0; i < sides; i++) {
      ids.push(localPos.length);
      localPos.push(rings[r][i]);
      localAo.push(ringAos[r]);
      localUv.push([i / sides, vFrac]);
    }
    ringIds.push(ids);
  }

  const botId = withBotCap ? localPos.length : -1;
  if (withBotCap) {
    localPos.push(botCenter);
    localAo.push(botAo);
    localUv.push([0.5, 0.12]);
  }

  const topId = localPos.length;
  localPos.push(topCenter);
  localAo.push(topAo);
  localUv.push([0.5, 0.96]);

  for (let r = 0; r < numRings - 1; r++) {
    const lo = ringIds[r], hi = ringIds[r + 1];
    for (let i = 0; i < sides; i++) {
      const j = (i + 1) % sides;
      localTris.push([lo[i], hi[i], hi[j]]);
      localTris.push([lo[i], hi[j], lo[j]]);
    }
  }
  const topRing = ringIds[numRings - 1];
  for (let i = 0; i < sides; i++) {
    const j = (i + 1) % sides;
    localTris.push([topRing[i], topId, topRing[j]]);
  }
  if (withBotCap) {
    const botRing = ringIds[0];
    for (let i = 0; i < sides; i++) {
      const j = (i + 1) % sides;
      localTris.push([botRing[i], botRing[j], botId]);
    }
  }

  const nAccum = new Float32Array(localPos.length * 3);
  for (const [a, b, c] of localTris) {
    const fn = cross3(sub3(localPos[b], localPos[a]), sub3(localPos[c], localPos[a]));
    nAccum[a * 3] += fn[0]; nAccum[a * 3 + 1] += fn[1]; nAccum[a * 3 + 2] += fn[2];
    nAccum[b * 3] += fn[0]; nAccum[b * 3 + 1] += fn[1]; nAccum[b * 3 + 2] += fn[2];
    nAccum[c * 3] += fn[0]; nAccum[c * 3 + 1] += fn[1]; nAccum[c * 3 + 2] += fn[2];
  }

  const baseIdx = verts.length / FLOATS_PER_VERT;
  for (let i = 0; i < localPos.length; i++) {
    const n = norm3([nAccum[i * 3], nAccum[i * 3 + 1], nAccum[i * 3 + 2]]);
    pushVert(verts, localPos[i], n, 1.0, localAo[i], localUv[i]);
  }
  for (const [a, b, c] of localTris) {
    inds.push(baseIdx + a, baseIdx + b, baseIdx + c);
  }
}

/** Builds a tapered limb/trunk with smooth radial cylindrical normals and UVs. */
function pushTaperedLimb(
  verts: number[],
  inds: number[],
  p0: V3,
  p1: V3,
  r0: number,
  r1: number,
  sides: number,
  ao0: number,
  ao1: number,
  flareBase = 1.0
): void {
  const axis = norm3(sub3(p1, p0));
  const ref: V3 = Math.abs(axis[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0];
  const u = norm3(cross3(ref, axis));
  const v = norm3(cross3(axis, u));
  const v0 = clamp01(p0[1]);
  const v1 = clamp01(p1[1]);
  const slopeBias = (r0 * flareBase - r1) / Math.max(0.05, Math.hypot(p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]));

  for (let i = 0; i < sides; i++) {
    const u0 = i / sides;
    const u1 = (i + 1) / sides;
    const a0 = u0 * Math.PI * 2;
    const a1 = u1 * Math.PI * 2;
    const c0 = Math.cos(a0), s0 = Math.sin(a0);
    const c1 = Math.cos(a1), s1 = Math.sin(a1);
    const dir0: V3 = [u[0] * c0 + v[0] * s0, u[1] * c0 + v[1] * s0, u[2] * c0 + v[2] * s0];
    const dir1: V3 = [u[0] * c1 + v[0] * s1, u[1] * c1 + v[1] * s1, u[2] * c1 + v[2] * s1];
    // Smooth radial normal blended slightly upward along taper for rounded bark shading
    const n0 = norm3([dir0[0] + axis[0] * slopeBias * 0.45, dir0[1] + axis[1] * slopeBias * 0.45, dir0[2] + axis[2] * slopeBias * 0.45]);
    const n1 = norm3([dir1[0] + axis[0] * slopeBias * 0.45, dir1[1] + axis[1] * slopeBias * 0.45, dir1[2] + axis[2] * slopeBias * 0.45]);
    const rb0 = r0 * flareBase;

    const b0: V3 = [p0[0] + dir0[0] * rb0, clamp01(p0[1] + dir0[1] * rb0), p0[2] + dir0[2] * rb0];
    const b1: V3 = [p0[0] + dir1[0] * rb0, clamp01(p0[1] + dir1[1] * rb0), p0[2] + dir1[2] * rb0];
    const t0: V3 = [p1[0] + dir0[0] * r1, clamp01(p1[1] + dir0[1] * r1), p1[2] + dir0[2] * r1];
    const t1: V3 = [p1[0] + dir1[0] * r1, clamp01(p1[1] + dir1[1] * r1), p1[2] + dir1[2] * r1];

    const ib0 = pushVert(verts, b0, n0, 0.0, ao0, [u0, v0]);
    const ib1 = pushVert(verts, b1, n1, 0.0, ao0, [u1, v0]);
    const it0 = pushVert(verts, t0, n0, 0.0, ao1, [u0, v1]);
    const it1 = pushVert(verts, t1, n1, 0.0, ao1, [u1, v1]);
    inds.push(ib0, it1, it0, ib0, ib1, it1);
  }
}

/** Builds a smooth multi-segment curving trunk with organic lean and flared root collar. */
function pushCurvedTrunk(
  verts: number[],
  inds: number[],
  points: ReadonlyArray<V3>,
  radii: ReadonlyArray<number>,
  sides: number,
  ao0: number,
  ao1: number
): void {
  const segs = points.length - 1;
  for (let s = 0; s < segs; s++) {
    const t0 = s / segs;
    const t1 = (s + 1) / segs;
    const a0 = ao0 + (ao1 - ao0) * t0;
    const a1 = ao0 + (ao1 - ao0) * t1;
    pushTaperedLimb(verts, inds, points[s], points[s + 1], radii[s], radii[s + 1], sides, a0, a1);
  }
}

/** Builds an arched organic flaring buttress root sweeping smoothly into the ground. */
function pushArchedButtress(
  verts: number[],
  inds: number[],
  angle: number,
  topY: number,
  reach: number,
  rTop: number,
  rBase: number
): void {
  const ca = Math.cos(angle), sa = Math.sin(angle);
  const p0: V3 = [ca * reach, 0.0, sa * reach];
  const p1: V3 = [ca * reach * 0.62, topY * 0.34, sa * reach * 0.62];
  const p2: V3 = [ca * reach * 0.30, topY * 0.72, sa * reach * 0.30];
  const p3: V3 = [ca * 0.025, topY, sa * 0.025];
  pushCurvedTrunk(verts, inds, [p0, p1, p2, p3], [rBase, rBase * 0.80, rTop * 1.15, rTop], 6, 0.36, 0.72);
}

/**
 * Emits a tightly trimmed 8-vertex octagonal polygonal leaf-cluster card hugging
 * its atlas quadrant (`qx, qy ∈ {0, 1}`) with outward-biased volumetric normals.
 */
function pushLeafCard(
  verts: number[],
  inds: number[],
  center: V3,
  right: V3,
  up: V3,
  halfW: number,
  halfH: number,
  crownCenter: V3,
  aoBase: number,
  qx: number,
  qy: number
): void {
  const octPts: ReadonlyArray<readonly [number, number]> = [
    [0.0, -1.0],
    [0.72, -0.68],
    [1.0, 0.0],
    [0.72, 0.68],
    [0.0, 1.0],
    [-0.72, 0.68],
    [-1.0, 0.0],
    [-0.72, -0.68],
  ];
  const uvMinX = qx * 0.5 + 0.015;
  const uvMinY = qy * 0.5 + 0.015;
  const uvSpan = 0.47;

  const rN = norm3(right);
  const uN = norm3(up);
  const cardNormal = norm3(cross3(rN, uN));

  const ringIdx: number[] = [];
  for (let i = 0; i < octPts.length; i++) {
    const [ox, oy] = octPts[i];
    const px = center[0] + rN[0] * ox * halfW + uN[0] * oy * halfH;
    const py = clamp01(center[1] + rN[1] * ox * halfW + uN[1] * oy * halfH);
    const pz = center[2] + rN[2] * ox * halfW + uN[2] * oy * halfH;
    const outVec = norm3([px - crownCenter[0], py - crownCenter[1] + 0.14, pz - crownCenter[2]]);
    const n = norm3([
      outVec[0] * 0.78 + cardNormal[0] * 0.22,
      outVec[1] * 0.78 + cardNormal[1] * 0.22,
      outVec[2] * 0.78 + cardNormal[2] * 0.22,
    ]);
    const ao = clamp01(aoBase + (oy * 0.08 + 0.04));
    const u = uvMinX + (ox * 0.46 + 0.5) * uvSpan;
    const v = uvMinY + (oy * 0.46 + 0.5) * uvSpan;
    ringIdx.push(pushVert(verts, [px, py, pz], n, 1.0, ao, [u, v]));
  }
  const cOut = norm3([center[0] - crownCenter[0], center[1] - crownCenter[1] + 0.16, center[2] - crownCenter[2]]);
  const cIdx = pushVert(
    verts,
    [center[0], clamp01(center[1]), center[2]],
    cOut,
    1.0,
    clamp01(aoBase - 0.06),
    [uvMinX + 0.5 * uvSpan, uvMinY + 0.5 * uvSpan]
  );
  for (let i = 0; i < 8; i++) {
    inds.push(cIdx, ringIdx[i], ringIdx[(i + 1) % 8]);
  }
}

/** Builds a vertical ring of angled octagonal leaf cards around `center`. */
function pushLeafRosette(
  verts: number[],
  inds: number[],
  center: V3,
  radius: number,
  cardW: number,
  cardH: number,
  count: number,
  pitchRad: number,
  rotOffset: number,
  crownCenter: V3,
  ao: number,
  qx: number,
  qy: number
): void {
  const cp = Math.cos(pitchRad), sp = Math.sin(pitchRad);
  for (let i = 0; i < count; i++) {
    const a = rotOffset + (i / count) * Math.PI * 2;
    const ca = Math.cos(a), sa = Math.sin(a);
    const pos: V3 = [center[0] + ca * radius, center[1], center[2] + sa * radius];
    const right: V3 = [-sa, 0, ca];
    const up: V3 = [ca * sp, cp, sa * sp];
    pushLeafCard(verts, inds, pos, right, up, cardW, cardH, crownCenter, ao, qx, qy);
  }
}

/**
 * Emits a compact 4-vertex (2 triangles = 6 indices) simplified leaf-cluster card
 * mapped into its atlas quadrant (`qx, qy ∈ {0, 1}`) with volumetric crown normals.
 */
function pushSimpleLeafCard(
  verts: number[],
  inds: number[],
  center: V3,
  right: V3,
  up: V3,
  halfW: number,
  halfH: number,
  crownCenter: V3,
  aoBase: number,
  qx: number,
  qy: number
): void {
  const quadPts: ReadonlyArray<readonly [number, number]> = [
    [-1.0, -1.0],
    [1.0, -1.0],
    [1.0, 1.0],
    [-1.0, 1.0],
  ];
  const uvMinX = qx * 0.5 + 0.015;
  const uvMinY = qy * 0.5 + 0.015;
  const uvSpan = 0.47;

  const rN = norm3(right);
  const uN = norm3(up);
  const cardNormal = norm3(cross3(rN, uN));

  const qIdx: number[] = [];
  for (let i = 0; i < 4; i++) {
    const [ox, oy] = quadPts[i];
    const px = center[0] + rN[0] * ox * halfW + uN[0] * oy * halfH;
    const py = clamp01(center[1] + rN[1] * ox * halfW + uN[1] * oy * halfH);
    const pz = center[2] + rN[2] * ox * halfW + uN[2] * oy * halfH;
    const outVec = norm3([px - crownCenter[0], py - crownCenter[1] + 0.14, pz - crownCenter[2]]);
    const n = norm3([
      outVec[0] * 0.78 + cardNormal[0] * 0.22,
      outVec[1] * 0.78 + cardNormal[1] * 0.22,
      outVec[2] * 0.78 + cardNormal[2] * 0.22,
    ]);
    const ao = clamp01(aoBase + (oy * 0.08 + 0.04));
    const u = uvMinX + (ox * 0.46 + 0.5) * uvSpan;
    const v = uvMinY + (oy * 0.46 + 0.5) * uvSpan;
    qIdx.push(pushVert(verts, [px, py, pz], n, 1.0, ao, [u, v]));
  }
  inds.push(qIdx[0], qIdx[1], qIdx[2], qIdx[0], qIdx[2], qIdx[3]);
}

/** Builds a simplified ring of angled 4-vertex leaf cards around `center` for LOD1. */
function pushSimpleLeafRosette(
  verts: number[],
  inds: number[],
  center: V3,
  radius: number,
  cardW: number,
  cardH: number,
  count: number,
  pitchRad: number,
  rotOffset: number,
  crownCenter: V3,
  ao: number,
  qx: number,
  qy: number
): void {
  const cp = Math.cos(pitchRad), sp = Math.sin(pitchRad);
  for (let i = 0; i < count; i++) {
    const a = rotOffset + (i / count) * Math.PI * 2;
    const ca = Math.cos(a), sa = Math.sin(a);
    const pos: V3 = [center[0] + ca * radius, center[1], center[2] + sa * radius];
    const right: V3 = [-sa, 0, ca];
    const up: V3 = [ca * sp, cp, sa * sp];
    pushSimpleLeafCard(verts, inds, pos, right, up, cardW, cardH, crownCenter, ao, qx, qy);
  }
}

/** Solid smooth outward-CCW cone tier for opaque LOD1/LOD2 canopies (zero `discard`). */
function pushConeTier(
  verts: number[],
  inds: number[],
  y0: number,
  y1: number,
  r: number,
  sides: number,
  rot: number,
  ao0: number,
  ao1: number,
  withCap: boolean
): void {
  const segs = Math.max(sides, 10);
  const fracs = [0.0, 0.30, 0.62, 0.86];
  const rScales = [1.0, 0.72, 0.42, 0.16];
  const rings: V3[][] = [];
  const ringAos: number[] = [];
  for (let k = 0; k < fracs.length; k++) {
    const t = fracs[k];
    const y = y0 + (y1 - y0) * t;
    const rad = r * rScales[k];
    const ring: V3[] = [];
    for (let i = 0; i < segs; i++) {
      const a = rot + (i / segs) * Math.PI * 2;
      const boughWave = 1.0 + Math.sin(a * 5.0 + t * 2.1) * 0.06 * (1.0 - t * 0.5);
      ring.push([Math.cos(a) * rad * boughWave, y, Math.sin(a) * rad * boughWave]);
    }
    rings.push(ring);
    ringAos.push(ao0 + (ao1 - ao0) * t);
  }
  pushSmoothIndexedShell(verts, inds, rings, ringAos, [0, y0, 0], ao0 * 0.68, [0, y1, 0], ao1, withCap);
}

/** Solid smooth outward-CCW dome for opaque LOD1/LOD2 canopies. */
function pushFacetedDome(
  verts: number[],
  inds: number[],
  center: V3,
  rx: number,
  ry: number,
  sides: number,
  rot: number,
  aoBot: number,
  aoMid: number,
  aoTop: number
): void {
  const segs = Math.max(sides, 12);
  const latFracs = [-0.62, -0.22, 0.22, 0.60, 0.88];
  const rings: V3[][] = [];
  const ringAos: number[] = [];
  for (let k = 0; k < latFracs.length; k++) {
    const s = latFracs[k];
    const lat = s * Math.PI * 0.5;
    const ringR = Math.max(0.18, Math.cos(lat));
    const y = Math.max(0.02, clamp01(center[1] + Math.sin(lat) * ry));
    const ring: V3[] = [];
    for (let i = 0; i < segs; i++) {
      const a = rot + (i / segs) * Math.PI * 2;
      const lobe = 1.0 + Math.sin(a * 3.0 + k * 0.9) * 0.05 + Math.cos(a * 5.0 - k * 0.7) * 0.03;
      ring.push([center[0] + Math.cos(a) * rx * ringR * lobe, y, center[2] + Math.sin(a) * rx * ringR * lobe]);
    }
    rings.push(ring);
    const t = k / (latFracs.length - 1);
    ringAos.push(t < 0.5 ? aoBot + (aoMid - aoBot) * (t * 2) : aoMid + (aoTop - aoMid) * ((t - 0.5) * 2));
  }
  const botY = Math.max(0.02, center[1] - ry * 0.88);
  const topY = clamp01(center[1] + ry);
  pushSmoothIndexedShell(verts, inds, rings, ringAos, [center[0], botY, center[2]], aoBot * 0.68, [center[0], topY, center[2]], aoTop, true);
}

/** Solid smooth outward-CCW wide parasol crown for Tropical/Grassland LOD1/LOD2. */
function pushFlatCrown(
  verts: number[],
  inds: number[],
  ox: number,
  oz: number,
  y0: number,
  y1: number,
  rBot: number,
  rTop: number,
  sides: number,
  rot: number,
  aoBot: number,
  aoTop: number
): void {
  const segs = Math.max(sides, 12);
  const h = y1 - y0;
  const ringDefs: Array<[number, number, number]> = [
    [y0 + h * 0.16, rBot * 0.76, aoBot * 0.88],
    [y0 + h * 0.50, rBot * 1.02, aoBot * 1.02],
    [y0 + h * 0.78, (rBot + rTop) * 0.51, (aoBot + aoTop) * 0.52],
    [y1 - h * 0.08, rTop * 0.86, aoTop * 0.96],
  ];
  const rings: V3[][] = [];
  const ringAos: number[] = [];
  for (let k = 0; k < ringDefs.length; k++) {
    const [ry, rad, rAo] = ringDefs[k];
    const ring: V3[] = [];
    for (let i = 0; i < segs; i++) {
      const a = rot + (i / segs) * Math.PI * 2;
      const lobe = 1.0 + Math.sin(a * 4.0 + k * 0.6) * 0.045;
      ring.push([ox + Math.cos(a) * rad * lobe, ry, oz + Math.sin(a) * rad * lobe]);
    }
    rings.push(ring);
    ringAos.push(rAo);
  }
  pushSmoothIndexedShell(verts, inds, rings, ringAos, [ox, y0, oz], aoBot * 0.66, [ox, y1, oz], aoTop, true);
}

function buildArchetypeLod0(verts: number[], inds: number[], archId: number): void {
  const biome = Math.floor(archId / 3);
  const v = archId % 3;
  const rot = v * 0.72;

  if (biome === 0) {
    // Subarctic conifers (atlas Q0: 0, 0) — curved smooth trunk + 6 lush drooping needle whorls
    const lean = v === 2 ? 0.08 : v === 1 ? -0.04 : 0.02;
    const widthMul = v === 1 ? 1.24 : v === 2 ? 0.90 : 1.02;
    pushCurvedTrunk(
      verts,
      inds,
      [
        [0, 0, 0],
        [lean * 0.16, 0.18, lean * 0.06],
        [lean * 0.52, 0.48, -lean * 0.04],
        [lean * 0.84, 0.74, lean * 0.03],
        [lean, 0.94, 0],
      ],
      [0.056, 0.041, 0.030, 0.020, 0.009],
      8,
      0.38,
      0.86
    );
    const tiers = [
      { y: 0.22, r: 0.18 * widthMul, w: 0.16 * widthMul, h: 0.12, n: 7, ao: 0.52, p: -0.48 },
      { y: 0.36, r: 0.16 * widthMul, w: 0.15 * widthMul, h: 0.12, n: 7, ao: 0.60, p: -0.44 },
      { y: 0.50, r: 0.13 * widthMul, w: 0.14 * widthMul, h: 0.11, n: 6, ao: 0.69, p: -0.42 },
      { y: 0.63, r: 0.10 * widthMul, w: 0.12 * widthMul, h: 0.11, n: 5, ao: 0.78, p: -0.38 },
      { y: 0.75, r: 0.07 * widthMul, w: 0.10 * widthMul, h: 0.10, n: 4, ao: 0.86, p: -0.30 },
      { y: 0.87, r: 0.035 * widthMul, w: 0.085 * widthMul, h: 0.095, n: 3, ao: 0.94, p: -0.18 },
    ];
    for (let t = 0; t < tiers.length; t++) {
      const tr = tiers[t];
      const cx = lean * tr.y;
      if (t <= 2) {
        // Short radiating pine boughs beneath lower whorls
        for (let b = 0; b < 3; b++) {
          const ba = rot + t * 0.55 + (b / 3) * Math.PI * 2;
          pushTaperedLimb(verts, inds, [cx, tr.y + 0.03, 0], [cx + Math.cos(ba) * tr.r * 0.88, tr.y - 0.01, Math.sin(ba) * tr.r * 0.88], 0.016, 0.006, 5, 0.54, 0.74);
        }
      }
      pushLeafRosette(verts, inds, [cx, tr.y, 0], tr.r, tr.w, tr.h, tr.n, tr.p, rot + t * 0.48, [lean * 0.5, 0.52, 0], tr.ao, 0, 0);
    }
  } else if (biome === 1) {
    // Temperate broadleaf (atlas Q1: 1, 0) — flared curved trunk, primary + secondary boughs, layered sprigs
    const forkH = v === 2 ? 0.34 : 0.44;
    const r0 = v === 0 ? 0.076 : v === 1 ? 0.064 : 0.056;
    const swayX = v === 1 ? 0.04 : v === 2 ? -0.05 : 0.02;
    pushCurvedTrunk(
      verts,
      inds,
      [
        [0, 0, 0],
        [swayX * 0.3, forkH * 0.24, 0.01],
        [swayX * 0.8, forkH * 0.62, -0.015],
        [swayX, forkH, 0.0],
      ],
      [r0 * 1.28, r0 * 0.82, r0 * 0.66, r0 * 0.50],
      8,
      0.38,
      0.82
    );
    // Short flared root buttresses at trunk collar
    for (let i = 0; i < 4; i++) {
      const a = rot + (i / 4) * Math.PI * 2 + 0.3;
      pushArchedButtress(verts, inds, a, 0.14, r0 * 1.9, r0 * 0.24, r0 * 0.36);
    }
    const limbCount = v === 0 ? 5 : 4;
    const spread = v === 0 ? 0.28 : v === 1 ? 0.21 : 0.24;
    const crownY = v === 1 ? 0.72 : 0.68;
    for (let i = 0; i < limbCount; i++) {
      const a = rot + (i / limbCount) * Math.PI * 2;
      const ca = Math.cos(a), sa = Math.sin(a);
      const mid: V3 = [swayX + ca * spread * 0.54, forkH + (crownY - forkH) * 0.48, sa * spread * 0.54];
      const tip: V3 = [swayX + ca * spread, crownY - 0.08 + (i % 2) * 0.06, sa * spread];
      pushCurvedTrunk(verts, inds, [[swayX, forkH * 0.88, 0], mid, tip], [r0 * 0.40, r0 * 0.27, r0 * 0.16], 6, 0.64, 0.84);
      // Secondary fork twig off each primary bough
      const a2 = a + (i % 2 === 0 ? 0.58 : -0.58);
      const subTip: V3 = [mid[0] + Math.cos(a2) * 0.13, mid[1] + 0.14, mid[2] + Math.sin(a2) * 0.13];
      pushTaperedLimb(verts, inds, mid, subTip, r0 * 0.19, r0 * 0.09, 5, 0.74, 0.88);

      pushLeafRosette(verts, inds, tip, 0.09, 0.155, 0.145, 5, 0.28, a, [swayX, crownY, 0], 0.72, 1, 0);
      pushLeafRosette(verts, inds, subTip, 0.065, 0.14, 0.13, 3, 0.55, a2, [swayX, crownY, 0], 0.84, 1, 0);
    }
    pushLeafRosette(verts, inds, [swayX, crownY + 0.08, 0], 0.14, 0.17, 0.15, 6, 0.42, rot + 0.35, [swayX, crownY, 0], 0.86, 1, 0);
    pushLeafRosette(verts, inds, [swayX, crownY + 0.19, 0], 0.075, 0.16, 0.14, 4, 0.72, rot + 0.7, [swayX, crownY, 0], 0.94, 1, 0);
  } else if (biome === 2) {
    // Tropical rainforest (atlas Q2: 0, 1)
    if (v === 1) {
      // Curved Fan-Crown Palm: 8-segment leaning ringed trunk + 10 arched 2-segment drooping fronds
      const pts: V3[] = [];
      const rads: number[] = [];
      for (let s = 0; s <= 8; s++) {
        const t = s / 8;
        pts.push([Math.sin(t * 1.45) * 0.13, t * 0.80, Math.cos(t * 2.2) * 0.025 - 0.025]);
        rads.push(0.056 * (1.0 - t * 0.52) + (s === 0 ? 0.018 : 0));
      }
      pushCurvedTrunk(verts, inds, pts, rads, 8, 0.40, 0.88);
      const top = pts[8];
      for (let f = 0; f < 10; f++) {
        const a = rot + (f / 10) * Math.PI * 2;
        const ca = Math.cos(a), sa = Math.sin(a);
        const rise = f % 2 === 0 ? 0.09 : 0.04;
        const right: V3 = [-sa, 0, ca];
        const seg1C: V3 = [top[0] + ca * 0.14, top[1] + rise, top[2] + sa * 0.14];
        const seg1Up: V3 = [ca * 0.88, 0.46, sa * 0.88];
        const seg2C: V3 = [top[0] + ca * 0.30, top[1] + rise - 0.08, top[2] + sa * 0.30];
        const seg2Up: V3 = [ca * 0.78, -0.62, sa * 0.78];
        pushLeafCard(verts, inds, seg1C, right, seg1Up, 0.13, 0.17, top, 0.82, 0, 1);
        pushLeafCard(verts, inds, seg2C, right, seg2Up, 0.11, 0.16, top, 0.92, 0, 1);
      }
      pushLeafRosette(verts, inds, [top[0], top[1] + 0.09, top[2]], 0.08, 0.14, 0.13, 4, 0.55, rot + 0.3, top, 0.96, 0, 1);
    } else {
      // Buttressed Kapok / Multi-Tier Giant: smooth curved trunk + 5–6 arched flaring buttresses + multi-tier boughs
      const leanX = v === 2 ? -0.04 : 0.03;
      const topY = v === 2 ? 0.74 : 0.70;
      const r0 = v === 2 ? 0.068 : 0.062;
      pushCurvedTrunk(
        verts,
        inds,
        [
          [0, 0, 0],
          [leanX * 0.25, topY * 0.22, 0.015],
          [leanX * 0.65, topY * 0.52, -0.012],
          [leanX, topY * 0.84, 0.008],
          [leanX, topY, 0.0],
        ],
        [r0 * 1.32, r0 * 0.84, r0 * 0.64, r0 * 0.50, r0 * 0.36],
        9,
        0.36,
        0.86
      );
      const buttCount = v === 2 ? 6 : 5;
      for (let i = 0; i < buttCount; i++) {
        const a = (i / buttCount) * Math.PI * 2 + rot;
        const reach = 0.15 + (i % 2) * 0.035;
        const bTop = 0.24 + (i % 2) * 0.05;
        pushArchedButtress(verts, inds, a, bTop, reach, r0 * 0.34, r0 * 0.54);
      }
      // Mid-story understory boughs on Multi-Tier Giant
      if (v === 2) {
        for (let i = 0; i < 4; i++) {
          const a = rot + 0.4 + (i / 4) * Math.PI * 2;
          const ca = Math.cos(a), sa = Math.sin(a);
          const uTip: V3 = [leanX * 0.7 + ca * 0.22, 0.52 + (i % 2) * 0.04, sa * 0.22];
          pushTaperedLimb(verts, inds, [leanX * 0.65, 0.44, 0], uTip, r0 * 0.28, r0 * 0.11, 5, 0.58, 0.78);
          pushLeafRosette(verts, inds, uTip, 0.08, 0.15, 0.125, 4, -0.25, a, [leanX, 0.62, 0], 0.66, 0, 1);
        }
      }
      // 5 wide spreading primary crown boughs + smaller multi-angle spray cards
      const boughN = 5;
      for (let i = 0; i < boughN; i++) {
        const a = rot + (i / boughN) * Math.PI * 2;
        const ca = Math.cos(a), sa = Math.sin(a);
        const reach = 0.27 + (i % 2) * 0.04;
        const mid: V3 = [leanX + ca * reach * 0.52, topY - 0.04, sa * reach * 0.52];
        const tip: V3 = [leanX + ca * reach, topY + 0.04 + (i % 2) * 0.04, sa * reach];
        pushCurvedTrunk(verts, inds, [[leanX, topY - 0.12, 0], mid, tip], [r0 * 0.34, r0 * 0.22, r0 * 0.12], 6, 0.68, 0.86);
        pushLeafRosette(verts, inds, tip, 0.095, 0.165, 0.135, 5, -0.18, a, [leanX, topY + 0.02, 0], 0.80, 0, 1);
        pushLeafRosette(verts, inds, [mid[0], mid[1] + 0.09, mid[2]], 0.065, 0.14, 0.12, 3, 0.35, a + 0.5, [leanX, topY + 0.02, 0], 0.74, 0, 1);
      }
      pushLeafRosette(verts, inds, [leanX, topY + 0.13, 0], 0.14, 0.18, 0.14, 6, 0.48, rot + 0.25, [leanX, topY + 0.02, 0], 0.90, 0, 1);
      pushLeafRosette(verts, inds, [leanX, topY + 0.21, 0], 0.075, 0.16, 0.13, 4, 0.78, rot + 0.65, [leanX, topY + 0.02, 0], 0.96, 0, 1);
    }
  } else if (biome === 3) {
    // Grassland / Savanna Acacia & Baobab (atlas Q3: 1, 1) — curved flared trunk + 5 wide crooked limbs
    const r0 = v === 1 ? 0.112 : 0.050;
    const forkH = v === 1 ? 0.54 : 0.44;
    const leanX = v === 2 ? 0.06 : -0.03;
    pushCurvedTrunk(
      verts,
      inds,
      [
        [0, 0, 0],
        [leanX * 0.4, forkH * 0.35, 0.015],
        [leanX, forkH, 0.0],
      ],
      [r0 * 1.24, r0 * 0.82, r0 * 0.56],
      8,
      0.42,
      0.82
    );
    const limbN = 5;
    for (let i = 0; i < limbN; i++) {
      const a = rot + (i / limbN) * Math.PI * 2;
      const ca = Math.cos(a), sa = Math.sin(a);
      const rOut = v === 0 ? 0.30 : 0.25;
      const hOut = v === 2 && i === 0 ? 0.82 : 0.68 + (i % 2) * 0.05;
      const mid: V3 = [leanX + ca * rOut * 0.55, forkH + (hOut - forkH) * 0.58, sa * rOut * 0.55];
      const tip: V3 = [leanX + ca * rOut, hOut, sa * rOut];
      pushCurvedTrunk(verts, inds, [[leanX, forkH * 0.90, 0], mid, tip], [r0 * 0.32, r0 * 0.20, 0.012], 5, 0.68, 0.86);
      pushLeafRosette(verts, inds, [tip[0], tip[1] + 0.035, tip[2]], 0.11, 0.175, 0.12, 5, 0.82, a, [leanX, 0.72, 0], 0.86, 1, 1);
    }
    pushLeafRosette(verts, inds, [leanX, 0.79, 0], 0.15, 0.19, 0.125, 6, 1.05, rot + 0.35, [leanX, 0.74, 0], 0.94, 1, 1);
  } else {
    // Shrubland / Chaparral & Tundra Scrub (atlas Q3: 1, 1) — 5 gnarled curved stems + low dense sprays
    const stemN = v === 1 ? 6 : 5;
    for (let i = 0; i < stemN; i++) {
      const a = rot + (i / stemN) * Math.PI * 2;
      const ca = Math.cos(a), sa = Math.sin(a);
      const mid: V3 = [ca * 0.10, 0.13 + (i % 2) * 0.03, sa * 0.10];
      const tip: V3 = [ca * 0.20, 0.27 + v * 0.035 + (i % 2) * 0.04, sa * 0.20];
      pushCurvedTrunk(verts, inds, [[0, 0, 0], mid, tip], [0.030, 0.020, 0.011], 5, 0.40, 0.76);
      pushLeafRosette(verts, inds, [tip[0], tip[1] + 0.09, tip[2]], 0.075, 0.16, 0.145, 4, 0.34, a, [0, 0.36, 0], 0.74, 1, 1);
    }
    pushLeafRosette(verts, inds, [0, 0.42, 0], 0.10, 0.18, 0.16, 5, 0.52, rot + 0.4, [0, 0.38, 0], 0.90, 1, 1);
    pushLeafRosette(verts, inds, [0, 0.54, 0], 0.045, 0.15, 0.14, 3, 0.85, rot + 0.8, [0, 0.38, 0], 0.96, 1, 1);
  }
}

function buildArchetypeLod1(verts: number[], inds: number[], archId: number): void {
  const biome = Math.floor(archId / 3);
  const v = archId % 3;
  const rot = v * 0.65;
  if (biome === 0) {
    // Subarctic conifer: smooth 8-sided trunk + 6 angled needle cards + 2 crown cross cards
    const lean = v === 2 ? 0.06 : 0.0;
    const wMul = v === 1 ? 1.2 : 1.0;
    pushTaperedLimb(verts, inds, [0, 0, 0], [lean, 0.88, 0], 0.044, 0.016, 8, 0.42, 0.80);
    pushSimpleLeafRosette(verts, inds, [lean * 0.34, 0.34, 0], 0.16 * wMul, 0.25 * wMul, 0.22, 3, -0.45, rot, [lean * 0.5, 0.52, 0], 0.60, 0, 0);
    pushSimpleLeafRosette(verts, inds, [lean * 0.60, 0.60, 0], 0.10 * wMul, 0.21 * wMul, 0.20, 3, -0.42, rot + 0.52, [lean * 0.5, 0.56, 0], 0.78, 0, 0);
    pushSimpleLeafCard(verts, inds, [lean * 0.82, 0.82, 0], [1, 0, 0], [0, 1, 0], 0.16 * wMul, 0.18, [lean * 0.5, 0.62, 0], 0.92, 0, 0);
    pushSimpleLeafCard(verts, inds, [lean * 0.82, 0.82, 0], [0, 0, 1], [0, 1, 0], 0.16 * wMul, 0.18, [lean * 0.5, 0.62, 0], 0.92, 0, 0);
  } else if (biome === 1) {
    // Temperate broadleaf: smooth 8-sided trunk + 7 larger rounded broadleaf cluster cards (Q1)
    const crownY = v === 1 ? 0.72 : 0.68;
    pushTaperedLimb(verts, inds, [0, 0, 0], [0, 0.52, 0], v === 0 ? 0.064 : 0.052, 0.026, 8, 0.44, 0.82);
    pushSimpleLeafRosette(verts, inds, [0, crownY - 0.06, 0], 0.22, 0.30, 0.26, 4, 0.30, rot, [0, crownY, 0], 0.72, 1, 0);
    pushSimpleLeafRosette(verts, inds, [0, crownY + 0.12, 0], 0.10, 0.28, 0.24, 3, 0.62, rot + 0.55, [0, crownY, 0], 0.88, 1, 0);
  } else if (biome === 2) {
    // Tropical rainforest: smooth 8-sided tall trunk + 6 spreading frond cards + 2 crown cards (Q2)
    const leanX = v === 1 ? 0.10 : 0.0;
    const topY = v === 1 ? 0.78 : 0.72;
    pushTaperedLimb(verts, inds, [0, 0, 0], [leanX, topY, 0], 0.054, 0.024, 8, 0.40, 0.82);
    pushSimpleLeafRosette(verts, inds, [leanX, topY + 0.02, 0], 0.24, 0.36, 0.26, 6, -0.32, rot, [leanX, topY, 0], 0.80, 0, 1);
    pushSimpleLeafCard(verts, inds, [leanX, topY + 0.16, 0], [1, 0, 0], [0, 0.45, 0.9], 0.28, 0.22, [leanX, topY, 0], 0.94, 0, 1);
    pushSimpleLeafCard(verts, inds, [leanX, topY + 0.16, 0], [0, 0, 1], [0.9, 0.45, 0], 0.28, 0.22, [leanX, topY, 0], 0.94, 0, 1);
  } else if (biome === 3) {
    // Grassland / Savanna: smooth 8-sided trunk + 3 short forks + 6 flat-angled acacia leaflet cards (Q3)
    const r0 = v === 1 ? 0.095 : 0.044;
    pushTaperedLimb(verts, inds, [0, 0, 0], [0, 0.52, 0], r0, r0 * 0.54, 8, 0.46, 0.82);
    for (let i = 0; i < 3; i++) {
      const a = rot + (i / 3) * Math.PI * 2;
      pushTaperedLimb(verts, inds, [0, 0.44, 0], [Math.cos(a) * 0.24, 0.68, Math.sin(a) * 0.24], r0 * 0.35, 0.015, 6, 0.68, 0.84);
    }
    pushSimpleLeafRosette(verts, inds, [0, 0.72, 0], 0.24, 0.32, 0.20, 4, 0.88, rot, [0, 0.70, 0], 0.84, 1, 1);
    pushSimpleLeafCard(verts, inds, [0, 0.82, 0], [1, 0, 0], [0, 0.22, 1], 0.34, 0.22, [0, 0.72, 0], 0.94, 1, 1);
    pushSimpleLeafCard(verts, inds, [0, 0.82, 0], [0, 0, 1], [1, 0.22, 0], 0.34, 0.22, [0, 0.72, 0], 0.94, 1, 1);
  } else {
    // Shrubland: 3 short grounded stems + 6 low bushy leaf cards hugging y = 0.05..0.64 (zero floating UFOs!)
    for (let i = 0; i < 3; i++) {
      const a = rot + (i / 3) * Math.PI * 2;
      pushTaperedLimb(verts, inds, [0, 0, 0], [Math.cos(a) * 0.14, 0.24, Math.sin(a) * 0.14], 0.032, 0.016, 6, 0.40, 0.74);
    }
    pushSimpleLeafRosette(verts, inds, [0, 0.28, 0], 0.18, 0.28, 0.24, 4, 0.28, rot, [0, 0.30, 0], 0.72, 1, 1);
    pushSimpleLeafCard(verts, inds, [0, 0.42, 0], [1, 0, 0], [0, 0.55, 0.84], 0.28, 0.22, [0, 0.32, 0], 0.90, 1, 1);
    pushSimpleLeafCard(verts, inds, [0, 0.42, 0], [0, 0, 1], [0.84, 0.55, 0], 0.28, 0.22, [0, 0.32, 0], 0.90, 1, 1);
  }
}

function buildArchetypeLod2(verts: number[], inds: number[], archId: number): void {
  const biome = Math.floor(archId / 3);
  const v = archId % 3;
  const rot = v * 0.5;
  if (biome === 0) {
    pushTaperedLimb(verts, inds, [0, 0, 0], [0, 0.24, 0], 0.044, 0.028, 8, 0.44, 0.72);
    pushConeTier(verts, inds, 0.12, 1.00, v === 1 ? 0.34 : 0.29, 10, rot, 0.60, 0.96, true);
  } else if (biome === 1) {
    pushTaperedLimb(verts, inds, [0, 0, 0], [0, 0.48, 0], 0.056, 0.030, 8, 0.46, 0.80);
    pushFacetedDome(verts, inds, [0, 0.69, 0], v === 0 ? 0.44 : 0.40, 0.30, 12, rot, 0.62, 0.86, 0.96);
  } else if (biome === 2) {
    pushTaperedLimb(verts, inds, [0, 0, 0], [0, 0.68, 0], 0.052, 0.028, 8, 0.44, 0.78);
    pushFlatCrown(verts, inds, 0, 0, 0.62, 0.98, 0.54, 0.40, 12, rot, 0.64, 0.96);
  } else if (biome === 3) {
    pushTaperedLimb(verts, inds, [0, 0, 0], [0, 0.64, 0], 0.050, 0.028, 8, 0.46, 0.80);
    pushFlatCrown(verts, inds, 0, 0, 0.62, 0.86, 0.56, 0.46, 12, rot, 0.66, 0.96);
  } else {
    // Two overlapping smooth shrub domes anchored solidly down to y = 0.0 (never floating)
    pushFacetedDome(verts, inds, [0.10, 0.22, 0.04], 0.34, 0.28, 12, rot, 0.58, 0.84, 0.96);
    pushFacetedDome(verts, inds, [-0.10, 0.20, -0.06], 0.30, 0.26, 12, rot + 0.6, 0.56, 0.82, 0.94);
  }
}

function buildAtlas(builder: (v: number[], i: number[], archId: number) => void): BiomeTreeAtlasMeshData {
  const verts: number[] = [];
  const inds: number[] = [];
  const speciesRanges: BiomeTreeSpeciesRange[] = [];
  for (let archId = 0; archId < TREE_ARCHETYPE_COUNT; archId++) {
    const firstIndex = inds.length;
    builder(verts, inds, archId);
    speciesRanges.push({ speciesId: archId, firstIndex, indexCount: inds.length - firstIndex });
  }
  return {
    vertices: new Float32Array(verts),
    indices: new Uint32Array(inds),
    vertexCount: verts.length / FLOATS_PER_VERT,
    indexCount: inds.length,
    speciesRanges,
  };
}

export function createBiomeTreeAtlasMeshes(): {
  lod0: BiomeTreeAtlasMeshData;
  lod1: BiomeTreeAtlasMeshData;
  lod2: BiomeTreeAtlasMeshData;
} {
  return {
    lod0: buildAtlas(buildArchetypeLod0),
    lod1: buildAtlas(buildArchetypeLod1),
    lod2: buildAtlas(buildArchetypeLod2),
  };
}

/** Compatibility wrapper returning Subarctic archetype 0 LOD0 mesh. */
export function createProceduralTreeMesh(): ProceduralTreeMeshData {
  const verts: number[] = [];
  const inds: number[] = [];
  buildArchetypeLod0(verts, inds, 0);
  return {
    vertices: new Float32Array(verts),
    indices: new Uint32Array(inds),
    vertexCount: verts.length / FLOATS_PER_VERT,
    indexCount: inds.length,
  };
}

/** Compatibility wrapper returning Subarctic archetype 0 LOD1 mesh. */
export function createProceduralTreeLod1Mesh(): ProceduralTreeMeshData {
  const verts: number[] = [];
  const inds: number[] = [];
  buildArchetypeLod1(verts, inds, 0);
  return {
    vertices: new Float32Array(verts),
    indices: new Uint32Array(inds),
    vertexCount: verts.length / FLOATS_PER_VERT,
    indexCount: inds.length,
  };
}
