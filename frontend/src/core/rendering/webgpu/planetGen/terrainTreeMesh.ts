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
 *   - LOD0 (0–110 m): Parallel-transported 8–10-sided smooth curved trunks, fluted root
 *     collars, arched buttress roots, multi-segment arching primary + secondary boughs
 *     tapering to slender closed tips (`rTip ~ 0.008–0.014`, `partId=0`) + trimmed 8-vertex
 *     octagonal leaf-cluster cards (`partId=1`, alpha-masked fallback when splats are off).
 *   - LOD1 (110–360 m): Simplified trunks/stems + 4-vertex simplified leaf-cluster cards.
 *   - LOD2 (360 m+): Ultra-light opaque grounded biome impostors (zero `discard`, Early-Z).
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
const TAU = Math.PI * 2;

const sub3 = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot3 = (a: V3, b: V3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const mix3 = (a: V3, b: V3, t: number): V3 => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];
const cross3 = (a: V3, b: V3): V3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const norm3 = (v: V3): V3 => {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
};
const quadBez3 = (p0: V3, p1: V3, p2: V3, t: number): V3 => {
  const u = 1 - t;
  const a = u * u, b = 2 * u * t, c = t * t;
  return [p0[0] * a + p1[0] * b + p2[0] * c, p0[1] * a + p1[1] * b + p2[1] * c, p0[2] * a + p1[2] * b + p2[2] * c];
};
const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);
const clamp01 = (v: number): number => clamp(v, 0, 1);

function pushVert(verts: number[], p: V3, n: V3, partId: number, ao: number, uv: V2): number {
  const idx = verts.length / FLOATS_PER_VERT;
  verts.push(p[0], clamp(p[1], -0.025, 1.03), p[2], n[0], n[1], n[2], partId, clamp01(ao), clamp01(uv[0]), clamp01(uv[1]));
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
  topAo: number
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

  const botId = localPos.length;
  localPos.push(botCenter);
  localAo.push(botAo);
  localUv.push([0.5, 0.12]);

  const topId = localPos.length;
  localPos.push(topCenter);
  localAo.push(topAo);
  localUv.push([0.5, 0.96]);

  // Verified outward CCW winding around +Y axis where ring angle increases via (cos(a), y, sin(a))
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
  const botRing = ringIds[0];
  for (let i = 0; i < sides; i++) {
    const j = (i + 1) % sides;
    localTris.push([botRing[i], botRing[j], botId]);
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
    pushVert(verts, localPos[i], n, 1, localAo[i], localUv[i]);
  }
  for (const [a, b, c] of localTris) {
    inds.push(baseIdx + a, baseIdx + b, baseIdx + c);
  }
}

interface OrganicTubeOpts {
  sides: number;
  ao0: number;
  ao1: number;
  fluteAmp?: number;
  fluteN?: number;
  flutePhase?: number;
  capTip?: boolean;
}

/**
 * Parallel-transported continuous organic tube with seamless ring stitching,
 * optional root-collar fluting, and slender tapered apex cap (never a blunt cylinder!).
 */
function pushOrganicTube(
  verts: number[], inds: number[], pts: ReadonlyArray<V3>, rads: ReadonlyArray<number>, opts: OrganicTubeOpts
): void {
  const nRings = pts.length;
  if (nRings < 2) return;
  const { sides, ao0, ao1, fluteAmp = 0, fluteN = 5, flutePhase = 0, capTip = false } = opts;

  const tangents: V3[] = [];
  for (let k = 0; k < nRings; k++) {
    const a = pts[Math.max(0, k - 1)];
    const b = pts[Math.min(nRings - 1, k + 1)];
    tangents.push(norm3(sub3(b, a)));
  }

  let uAxis: V3 = norm3(cross3(Math.abs(tangents[0][1]) > 0.9 ? [1, 0, 0] : [0, 1, 0], tangents[0]));
  let vAxis: V3 = norm3(cross3(tangents[0], uAxis));
  const ringStarts: number[] = [];

  for (let k = 0; k < nRings; k++) {
    const T = tangents[k];
    if (k > 0) {
      const d = dot3(uAxis, T);
      const uRaw: V3 = [uAxis[0] - T[0] * d, uAxis[1] - T[1] * d, uAxis[2] - T[2] * d];
      const uLen = Math.hypot(uRaw[0], uRaw[1], uRaw[2]);
      uAxis = uLen > 1e-4 ? [uRaw[0] / uLen, uRaw[1] / uLen, uRaw[2] / uLen] : norm3(cross3(Math.abs(T[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0], T));
      vAxis = norm3(cross3(T, uAxis));
    }

    const t = k / (nRings - 1);
    const p = pts[k];
    const rBase = rads[k];
    const prevP = pts[Math.max(0, k - 1)];
    const nextP = pts[Math.min(nRings - 1, k + 1)];
    const segSpan = Math.max(0.03, Math.hypot(nextP[0] - prevP[0], nextP[1] - prevP[1], nextP[2] - prevP[2]));
    const slopeBias = clamp((rads[Math.max(0, k - 1)] - rads[Math.min(nRings - 1, k + 1)]) / segSpan, -0.45, 0.85) * 0.52;
    const ao = ao0 + (ao1 - ao0) * t;
    const vUv = clamp01(p[1]);
    const fluteFade = fluteAmp > 0 ? fluteAmp * Math.pow(1 - t, 2.4) : 0;

    ringStarts.push(verts.length / FLOATS_PER_VERT);
    for (let i = 0; i <= sides; i++) {
      const uFrac = i / sides;
      const a = uFrac * TAU;
      const ca = Math.cos(a), sa = Math.sin(a);
      const dir: V3 = [uAxis[0] * ca + vAxis[0] * sa, uAxis[1] * ca + vAxis[1] * sa, uAxis[2] * ca + vAxis[2] * sa];
      const r = rBase * (1 + fluteFade * Math.cos(fluteN * a + flutePhase));
      const n = norm3([dir[0] + T[0] * slopeBias, dir[1] + T[1] * slopeBias, dir[2] + T[2] * slopeBias]);
      pushVert(verts, [p[0] + dir[0] * r, p[1] + dir[1] * r, p[2] + dir[2] * r], n, 0, ao, [uFrac, vUv]);
    }
  }

  for (let k = 0; k < nRings - 1; k++) {
    const r0 = ringStarts[k], r1 = ringStarts[k + 1];
    for (let i = 0; i < sides; i++) {
      inds.push(r0 + i, r1 + i + 1, r1 + i, r0 + i, r0 + i + 1, r1 + i + 1);
    }
  }

  if (capTip) {
    const lastP = pts[nRings - 1];
    const lastT = tangents[nRings - 1];
    const tipExt = Math.max(rads[nRings - 1] * 1.85, 0.009);
    const apex: V3 = [lastP[0] + lastT[0] * tipExt, lastP[1] + lastT[1] * tipExt, lastP[2] + lastT[2] * tipExt];
    const apexIdx = pushVert(verts, apex, lastT, 0, ao1, [0.5, clamp01(apex[1])]);
    const topR = ringStarts[nRings - 1];
    for (let i = 0; i < sides; i++) {
      inds.push(topR + i, topR + i + 1, apexIdx);
    }
  }
}

/** Samples a smooth quadratic Bezier limb/trunk into `segs` continuous tubular segments. */
function pushBezLimb(
  verts: number[], inds: number[], p0: V3, p1: V3, p2: V3, r0: number, r1: number, segs: number,
  opts: OrganicTubeOpts & { flareBase?: number; bulge?: number; ringAmp?: number }
): void {
  const { flareBase = 0, bulge = 0, ringAmp = 0 } = opts;
  const pts: V3[] = [];
  const rads: number[] = [];
  for (let s = 0; s <= segs; s++) {
    const t = s / segs;
    pts.push(quadBez3(p0, p1, p2, t));
    const flare = flareBase > 0 ? flareBase * Math.pow(1 - t, 3.0) : 0;
    const swell = bulge > 0 ? bulge * Math.sin(t * Math.PI) : 0;
    const ring = ringAmp > 0 ? ringAmp * Math.sin(t * TAU * 4.5) : 0;
    rads.push(Math.max(0.006, (r0 + (r1 - r0) * Math.pow(t, 0.85)) * (1 + flare + swell + ring)));
  }
  pushOrganicTube(verts, inds, pts, rads, opts);
}

/** Builds a simplified tapered straight limb for LOD1/LOD2. */
function pushTaperedLimb(
  verts: number[], inds: number[], p0: V3, p1: V3, r0: number, r1: number, sides: number, ao0: number, ao1: number
): void {
  pushOrganicTube(verts, inds, [p0, p1], [r0, r1], { sides, ao0, ao1, capTip: false });
}

/** Builds a sweeping soil-gripping flared root buttress. */
function pushArchedButtress(
  verts: number[], inds: number[], angle: number, topY: number, reach: number, rTop: number, rBase: number, sides = 6
): void {
  const ca = Math.cos(angle), sa = Math.sin(angle);
  const p0: V3 = [ca * reach, -0.014, sa * reach];
  const p1: V3 = [ca * reach * 0.54, topY * 0.28, sa * reach * 0.54];
  const p2: V3 = [ca * 0.022, topY, sa * 0.022];
  pushBezLimb(verts, inds, p0, p1, p2, rBase, rTop, 4, { sides, ao0: 0.34, ao1: 0.72, capTip: false });
}

/** Trimmed 8-vertex octagonal polygonal leaf-cluster card (`partId=1`) for non-splat LOD0. */
function pushLeafCard(
  verts: number[], inds: number[], center: V3, right: V3, up: V3,
  halfW: number, halfH: number, crownCenter: V3, aoBase: number, qx: number, qy: number
): void {
  const oct: ReadonlyArray<V2> = [
    [0, -1], [0.72, -0.68], [1, 0], [0.72, 0.68], [0, 1], [-0.72, 0.68], [-1, 0], [-0.72, -0.68],
  ];
  const uvMinX = qx * 0.5 + 0.015, uvMinY = qy * 0.5 + 0.015, uvSpan = 0.47;
  const rN = norm3(right), uN = norm3(up), cardN = norm3(cross3(rN, uN));
  const ringIdx: number[] = [];
  for (let i = 0; i < oct.length; i++) {
    const [ox, oy] = oct[i];
    const px = center[0] + rN[0] * ox * halfW + uN[0] * oy * halfH;
    const py = clamp01(center[1] + rN[1] * ox * halfW + uN[1] * oy * halfH);
    const pz = center[2] + rN[2] * ox * halfW + uN[2] * oy * halfH;
    const outV = norm3([px - crownCenter[0], py - crownCenter[1] + 0.14, pz - crownCenter[2]]);
    const n = norm3([outV[0] * 0.78 + cardN[0] * 0.22, outV[1] * 0.78 + cardN[1] * 0.22, outV[2] * 0.78 + cardN[2] * 0.22]);
    ringIdx.push(pushVert(verts, [px, py, pz], n, 1, aoBase + oy * 0.08 + 0.04, [uvMinX + (ox * 0.46 + 0.5) * uvSpan, uvMinY + (oy * 0.46 + 0.5) * uvSpan]));
  }
  const cOut = norm3([center[0] - crownCenter[0], center[1] - crownCenter[1] + 0.16, center[2] - crownCenter[2]]);
  const cIdx = pushVert(verts, [center[0], clamp01(center[1]), center[2]], cOut, 1, aoBase - 0.06, [uvMinX + 0.5 * uvSpan, uvMinY + 0.5 * uvSpan]);
  for (let i = 0; i < 8; i++) inds.push(cIdx, ringIdx[i], ringIdx[(i + 1) % 8]);
}

function pushLeafRosette(
  verts: number[], inds: number[], center: V3, radius: number, cardW: number, cardH: number,
  count: number, pitchRad: number, rotOffset: number, crownCenter: V3, ao: number, qx: number, qy: number
): void {
  const cp = Math.cos(pitchRad), sp = Math.sin(pitchRad);
  for (let i = 0; i < count; i++) {
    const a = rotOffset + (i / count) * TAU;
    const ca = Math.cos(a), sa = Math.sin(a);
    pushLeafCard(verts, inds, [center[0] + ca * radius, center[1], center[2] + sa * radius], [-sa, 0, ca], [ca * sp, cp, sa * sp], cardW, cardH, crownCenter, ao, qx, qy);
  }
}

/** Compact 4-vertex (6-index) leaf-cluster card for LOD1. */
function pushSimpleLeafCard(
  verts: number[], inds: number[], center: V3, right: V3, up: V3,
  halfW: number, halfH: number, crownCenter: V3, aoBase: number, qx: number, qy: number
): void {
  const quad: ReadonlyArray<V2> = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
  const uvMinX = qx * 0.5 + 0.015, uvMinY = qy * 0.5 + 0.015, uvSpan = 0.47;
  const rN = norm3(right), uN = norm3(up), cardN = norm3(cross3(rN, uN));
  const qIdx: number[] = [];
  for (let i = 0; i < 4; i++) {
    const [ox, oy] = quad[i];
    const px = center[0] + rN[0] * ox * halfW + uN[0] * oy * halfH;
    const py = clamp01(center[1] + rN[1] * ox * halfW + uN[1] * oy * halfH);
    const pz = center[2] + rN[2] * ox * halfW + uN[2] * oy * halfH;
    const outV = norm3([px - crownCenter[0], py - crownCenter[1] + 0.14, pz - crownCenter[2]]);
    const n = norm3([outV[0] * 0.78 + cardN[0] * 0.22, outV[1] * 0.78 + cardN[1] * 0.22, outV[2] * 0.78 + cardN[2] * 0.22]);
    qIdx.push(pushVert(verts, [px, py, pz], n, 1, aoBase + oy * 0.08 + 0.04, [uvMinX + (ox * 0.46 + 0.5) * uvSpan, uvMinY + (oy * 0.46 + 0.5) * uvSpan]));
  }
  inds.push(qIdx[0], qIdx[1], qIdx[2], qIdx[0], qIdx[2], qIdx[3]);
}

function pushSimpleLeafRosette(
  verts: number[], inds: number[], center: V3, radius: number, cardW: number, cardH: number,
  count: number, pitchRad: number, rotOffset: number, crownCenter: V3, ao: number, qx: number, qy: number
): void {
  const cp = Math.cos(pitchRad), sp = Math.sin(pitchRad);
  for (let i = 0; i < count; i++) {
    const a = rotOffset + (i / count) * TAU;
    const ca = Math.cos(a), sa = Math.sin(a);
    pushSimpleLeafCard(verts, inds, [center[0] + ca * radius, center[1], center[2] + sa * radius], [-sa, 0, ca], [ca * sp, cp, sa * sp], cardW, cardH, crownCenter, ao, qx, qy);
  }
}

/**
 * Attaches a 2-card crossed/cupped Q0 conifer foliage spray directly along a wooden bough
 * so the horizontal `+U` pine-shoot stem aligns with `tip - root` and clothes the branch in 3D.
 */
function pushConiferBoughCards(
  verts: number[], inds: number[], root: V3, tip: V3, halfWidth: number, crownCenter: V3, ao: number
): void {
  const delta = sub3(tip, root);
  const len = Math.hypot(delta[0], delta[1], delta[2]);
  if (len < 1e-4) return;
  const dir: V3 = [delta[0] / len, delta[1] / len, delta[2] / len];
  const ref: V3 = Math.abs(dir[1]) > 0.92 ? [1, 0, 0] : [0, 1, 0];
  const lat = norm3(cross3(ref, dir));
  const upOrtho = norm3(cross3(dir, lat));
  const center = mix3(root, tip, 0.56);
  const halfLen = Math.max(len * 0.64, halfWidth * 0.85);
  // Card 1: broad gently cupped bough canopy fan
  const up1 = norm3([lat[0] * 0.92 + upOrtho[0] * 0.39, lat[1] * 0.92 + upOrtho[1] * 0.39, lat[2] * 0.92 + upOrtho[2] * 0.39]);
  // Card 2: rolled cross-plane for 3D silhouette fullness from every camera angle
  const up2 = norm3([-lat[0] * 0.45 + upOrtho[0] * 0.89, -lat[1] * 0.45 + upOrtho[1] * 0.89, -lat[2] * 0.45 + upOrtho[2] * 0.89]);
  pushLeafCard(verts, inds, center, dir, up1, halfLen, halfWidth, crownCenter, ao, 0, 0);
  pushLeafCard(verts, inds, center, dir, up2, halfLen * 0.94, halfWidth * 0.88, crownCenter, Math.min(1, ao + 0.05), 0, 0);
}

/** Simplified single Q0 conifer bough quad card aligned along `tip - root` for LOD1. */
function pushSimpleConiferBoughCard(
  verts: number[], inds: number[], root: V3, tip: V3, halfWidth: number, crownCenter: V3, ao: number
): void {
  const delta = sub3(tip, root);
  const len = Math.hypot(delta[0], delta[1], delta[2]);
  if (len < 1e-4) return;
  const dir: V3 = [delta[0] / len, delta[1] / len, delta[2] / len];
  const ref: V3 = Math.abs(dir[1]) > 0.92 ? [1, 0, 0] : [0, 1, 0];
  const lat = norm3(cross3(ref, dir));
  const upOrtho = norm3(cross3(dir, lat));
  const center = mix3(root, tip, 0.56);
  const halfLen = Math.max(len * 0.64, halfWidth * 0.85);
  const up = norm3([lat[0] * 0.84 + upOrtho[0] * 0.54, lat[1] * 0.84 + upOrtho[1] * 0.54, lat[2] * 0.84 + upOrtho[2] * 0.54]);
  pushSimpleLeafCard(verts, inds, center, dir, up, halfLen, halfWidth, crownCenter, ao, 0, 0);
}

function pushConeTier(
  verts: number[], inds: number[], y0: number, y1: number, r: number, sides: number, rot: number, ao0: number, ao1: number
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
      const a = rot + (i / segs) * TAU;
      const boughWave = 1.0 + Math.sin(a * 5.0 + t * 2.1) * 0.06 * (1.0 - t * 0.5);
      ring.push([Math.cos(a) * rad * boughWave, y, Math.sin(a) * rad * boughWave]);
    }
    rings.push(ring);
    ringAos.push(ao0 + (ao1 - ao0) * t);
  }
  pushSmoothIndexedShell(verts, inds, rings, ringAos, [0, y0, 0], ao0 * 0.68, [0, y1, 0], ao1);
}

function pushFacetedDome(
  verts: number[], inds: number[], center: V3, rx: number, ry: number, sides: number, rot: number, aoBot: number, aoMid: number, aoTop: number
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
      const a = rot + (i / segs) * TAU;
      const lobe = 1.0 + Math.sin(a * 3.0 + k * 0.9) * 0.05 + Math.cos(a * 5.0 - k * 0.7) * 0.03;
      ring.push([center[0] + Math.cos(a) * rx * ringR * lobe, y, center[2] + Math.sin(a) * rx * ringR * lobe]);
    }
    rings.push(ring);
    const t = k / (latFracs.length - 1);
    ringAos.push(t < 0.5 ? aoBot + (aoMid - aoBot) * (t * 2) : aoMid + (aoTop - aoMid) * ((t - 0.5) * 2));
  }
  const botY = Math.max(0.02, center[1] - ry * 0.88);
  const topY = clamp01(center[1] + ry);
  pushSmoothIndexedShell(verts, inds, rings, ringAos, [center[0], botY, center[2]], aoBot * 0.68, [center[0], topY, center[2]], aoTop);
}

function pushFlatCrown(
  verts: number[], inds: number[], ox: number, oz: number, y0: number, y1: number, rBot: number, rTop: number,
  sides: number, rot: number, aoBot: number, aoTop: number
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
      const a = rot + (i / segs) * TAU;
      const lobe = 1.0 + Math.sin(a * 4.0 + k * 0.6) * 0.045;
      ring.push([ox + Math.cos(a) * rad * lobe, ry, oz + Math.sin(a) * rad * lobe]);
    }
    rings.push(ring);
    ringAos.push(rAo);
  }
  pushSmoothIndexedShell(verts, inds, rings, ringAos, [ox, y0, oz], aoBot * 0.66, [ox, y1, oz], aoTop);
}

function buildArchetypeLod0(verts: number[], inds: number[], archId: number): void {
  const biome = Math.floor(archId / 3);
  const v = archId % 3;
  const rot = v * 0.72;

  if (biome === 0) {
    // Subarctic conifers (Q0): slender spire trunk, tight root buttresses, 7 delicate drooping bough whorls
    const lean = v === 2 ? 0.075 : v === 1 ? -0.04 : 0.02;
    const wMul = v === 1 ? 1.24 : v === 2 ? 0.90 : 1.02;
    const r0 = v === 1 ? 0.028 : 0.023;
    const tP0: V3 = [0, -0.01, 0], tP1: V3 = [lean * 0.52 + 0.014, 0.48, -0.010], tP2: V3 = [lean, 0.96, 0];
    pushBezLimb(verts, inds, tP0, tP1, tP2, r0, 0.0025, 8, { sides: 12, ao0: 0.44, ao1: 0.88, flareBase: 0.24, fluteAmp: 0.12, fluteN: 4, flutePhase: rot, capTip: true });
    for (let ri = 0; ri < 4; ri++) pushArchedButtress(verts, inds, rot + ri * (TAU / 4) + 0.25, 0.08, 0.095, r0 * 0.22, r0 * 0.36, 6);

    for (let tier = 0; tier < 7; tier++) {
      const ty = 0.16 + tier * 0.110;
      const tr = (0.21 - tier * 0.025) * wMul;
      const tC = quadBez3(tP0, tP1, tP2, clamp01((ty + 0.01) / 0.97));
      const bN = tier >= 5 ? 4 : 5;
      const crownCenter: V3 = [lean * 0.5, 0.52, 0];
      const tierAo = 0.52 + tier * 0.07;
      for (let b = 0; b < bN; b++) {
        const ba = rot + tier * 0.62 + (b / bN) * TAU;
        const ca = Math.cos(ba), sa = Math.sin(ba);
        const droop = tier >= 6 ? -0.012 : -0.056 + tier * 0.006;
        const bMid: V3 = [tC[0] + ca * tr * 0.54, tC[1] + droop * 0.78, tC[2] + sa * tr * 0.54];
        const bEnd: V3 = [tC[0] + ca * tr, tC[1] + droop, tC[2] + sa * tr];
        if (tier <= 5) {
          pushBezLimb(verts, inds, tC, bMid, bEnd, Math.max(0.0038, 0.0085 - tier * 0.0009), 0.0018, 3, { sides: 5, ao0: 0.56, ao1: 0.84, capTip: true });
        }
        // Align Q0 foliage sprays directly along every wooden bough (+U outward from trunk)
        const boughW = Math.max(0.058, (0.118 - tier * 0.009) * wMul);
        pushConiferBoughCards(verts, inds, tC, bEnd, boughW, crownCenter, tierAo);
        if (tier <= 2) {
          for (const sgn of [-1, 1]) {
            const lx = -sa * sgn * 0.056 * wMul, lz = ca * sgn * 0.056 * wMul;
            const sEnd: V3 = [bMid[0] + lx + ca * 0.032, bMid[1] - 0.012, bMid[2] + lz + sa * 0.032];
            pushBezLimb(verts, inds, bMid, mix3(bMid, sEnd, 0.5), sEnd, 0.0042, 0.0018, 2, { sides: 4, ao0: 0.66, ao1: 0.86, capTip: true });
            pushConiferBoughCards(verts, inds, bMid, sEnd, boughW * 0.62, crownCenter, Math.min(1, tierAo + 0.04));
          }
        }
      }
    }
    // Tight apical needle tuft clothing the upper trunk (y = 0.84..1.00) so there is no bare tip
    const apexBase = quadBez3(tP0, tP1, tP2, 0.91);
    const apexCenter: V3 = [lean * 0.85, 0.88, 0];
    for (let i = 0; i < 4; i++) {
      const a = rot + 0.38 + (i / 4) * TAU;
      const tip: V3 = [apexBase[0] + Math.cos(a) * 0.072 * wMul, Math.min(0.99, apexBase[1] + 0.050), apexBase[2] + Math.sin(a) * 0.072 * wMul];
      pushConiferBoughCards(verts, inds, apexBase, tip, 0.048 * wMul, apexCenter, 0.90);
    }
    const tipBase = quadBez3(tP0, tP1, tP2, 0.97);
    for (let i = 0; i < 3; i++) {
      const a = rot + 1.05 + (i / 3) * TAU;
      const tip: V3 = [tipBase[0] + Math.cos(a) * 0.038 * wMul, Math.min(0.995, tipBase[1] + 0.066), tipBase[2] + Math.sin(a) * 0.038 * wMul];
      pushConiferBoughCards(verts, inds, tipBase, tip, 0.036 * wMul, apexCenter, 0.94);
    }
    // Crossed vertical leader cards (+U pointing straight UP along the apical spire)
    pushLeafCard(verts, inds, [lean, 0.955, 0], [0, 1, 0], [1, 0, 0], 0.052, 0.038 * wMul, apexCenter, 0.96, 0, 0);
    pushLeafCard(verts, inds, [lean, 0.955, 0], [0, 1, 0], [0, 0, 1], 0.052, 0.038 * wMul, apexCenter, 0.96, 0, 0);
  } else if (biome === 1) {
    // Temperate broadleaf (Q1): slender sinuous trunk, tight fluted buttresses, graceful arching primary + secondary limbs
    const forkH = v === 2 ? 0.34 : v === 1 ? 0.46 : 0.42;
    const r0 = v === 0 ? 0.038 : v === 1 ? 0.033 : 0.029;
    const swayX = v === 1 ? 0.045 : v === 2 ? -0.050 : 0.025;
    const limbN = v === 2 ? 4 : 5;
    const spread = v === 0 ? 0.31 : v === 1 ? 0.26 : 0.25;
    const crownY = v === 1 ? 0.72 : v === 2 ? 0.70 : 0.68;
    const forkPt: V3 = [swayX, forkH, 0];

    pushBezLimb(verts, inds, [0, -0.01, 0], [swayX * 0.45 + 0.020, forkH * 0.52, -0.016], forkPt, r0, r0 * 0.48, 8, { sides: 12, ao0: 0.52, ao1: 0.84, flareBase: 0.32, fluteAmp: 0.14, fluteN: 5, flutePhase: rot + 0.35, capTip: true });
    for (let i = 0; i < 5; i++) pushArchedButtress(verts, inds, rot + (i / 5) * TAU + 0.35, 0.14, r0 * 2.2, r0 * 0.26, r0 * 0.46, 8);
    // Graceful curving central leader
    pushBezLimb(verts, inds, forkPt, [swayX * 1.08, crownY + 0.04, 0.014], [swayX * 0.92, crownY + 0.19, -0.010], r0 * 0.32, 0.0035, 5, { sides: 8, ao0: 0.78, ao1: 0.92, capTip: true });

    for (let i = 0; i < limbN; i++) {
      const a = rot + (i / limbN) * TAU, ca = Math.cos(a), sa = Math.sin(a);
      const pMid: V3 = [swayX + ca * spread * 0.52, forkH + (crownY - forkH) * 0.58, sa * spread * 0.52];
      const pEnd: V3 = [swayX + ca * spread, crownY - 0.03 + (i % 2) * 0.06, sa * spread];
      pushBezLimb(verts, inds, [swayX, forkH * 0.92, 0], pMid, pEnd, r0 * 0.34, 0.0045, 6, { sides: 8, ao0: 0.78, ao1: 0.88, capTip: true });
      const s0 = mix3(pMid, pEnd, 0.28);
      for (let si = 0; si < 2; si++) {
        const a2 = a + (si === 0 ? 0.56 : -0.56);
        const sMid: V3 = [s0[0] + Math.cos(a2) * 0.075, s0[1] + 0.095, s0[2] + Math.sin(a2) * 0.075];
        const sEnd: V3 = [s0[0] + Math.cos(a2) * 0.145, s0[1] + 0.145 + si * 0.035, s0[2] + Math.sin(a2) * 0.145];
        pushBezLimb(verts, inds, s0, sMid, sEnd, r0 * 0.17, 0.0028, 3, { sides: 6, ao0: 0.80, ao1: 0.92, capTip: true });
        pushLeafRosette(verts, inds, sEnd, 0.065, 0.14, 0.13, 3, 0.52, a2, [swayX, crownY, 0], 0.84, 1, 0);
      }
      pushLeafRosette(verts, inds, pEnd, 0.09, 0.155, 0.145, 5, 0.28, a, [swayX, crownY, 0], 0.72, 1, 0);
    }
    pushLeafRosette(verts, inds, [swayX, crownY + 0.09, 0], 0.14, 0.17, 0.15, 6, 0.42, rot + 0.35, [swayX, crownY, 0], 0.86, 1, 0);
    pushLeafRosette(verts, inds, [swayX, crownY + 0.19, 0], 0.075, 0.16, 0.14, 4, 0.72, rot + 0.7, [swayX, crownY, 0], 0.94, 1, 0);
  } else if (biome === 2) {
    // Tropical rainforest (Q2)
    if (v === 1) {
      // Fan-Crown Palm: 10-sided ringed curved trunk + 10 weeping arched wooden frond rachis stems
      const top: V3 = [0.138, 0.80, -0.028];
      pushBezLimb(verts, inds, [0, -0.01, 0], [0.11, 0.42, -0.008], top, 0.038, 0.016, 10, { sides: 12, ao0: 0.38, ao1: 0.88, flareBase: 0.26, ringAmp: 0.065, capTip: true });
      for (let f = 0; f < 10; f++) {
        const a = rot + (f / 10) * TAU, ca = Math.cos(a), sa = Math.sin(a);
        const rise = f % 2 === 0 ? 0.11 : 0.05;
        const rMid: V3 = [top[0] + ca * 0.20, top[1] + rise + 0.03, top[2] + sa * 0.20];
        const rEnd: V3 = [top[0] + ca * 0.39, top[1] + rise * 0.42 - 0.15, top[2] + sa * 0.39];
        pushBezLimb(verts, inds, top, rMid, rEnd, 0.007, 0.003, 4, { sides: 6, ao0: 0.74, ao1: 0.94, capTip: true });
        const right: V3 = [-sa, 0, ca];
        pushLeafCard(verts, inds, [top[0] + ca * 0.14, top[1] + rise, top[2] + sa * 0.14], right, [ca * 0.88, 0.46, sa * 0.88], 0.13, 0.17, top, 0.82, 0, 1);
        pushLeafCard(verts, inds, [top[0] + ca * 0.30, top[1] + rise - 0.08, top[2] + sa * 0.30], right, [ca * 0.78, -0.62, sa * 0.78], 0.11, 0.16, top, 0.92, 0, 1);
      }
      pushLeafRosette(verts, inds, [top[0], top[1] + 0.09, top[2]], 0.08, 0.14, 0.13, 4, 0.55, rot + 0.3, top, 0.96, 0, 1);
    } else {
      // Buttressed Kapok / Multi-Tier Giant: 10-sided smooth tall trunk + 5–6 soaring buttresses + arching tiered boughs
      const leanX = v === 2 ? -0.04 : 0.03, topY = v === 2 ? 0.74 : 0.70, r0 = v === 2 ? 0.044 : 0.040;
      const crownPt: V3 = [leanX, topY, 0];
      pushBezLimb(verts, inds, [0, -0.01, 0], [leanX * 0.55, topY * 0.50, 0.015], crownPt, r0, r0 * 0.46, 8, { sides: 12, ao0: 0.34, ao1: 0.86, flareBase: 0.34, fluteAmp: 0.24, fluteN: v === 2 ? 6 : 5, flutePhase: rot, capTip: false });
      const buttN = v === 2 ? 6 : 5;
      for (let i = 0; i < buttN; i++) pushArchedButtress(verts, inds, (i / buttN) * TAU + rot, 0.24 + (i % 2) * 0.05, 0.18 + (i % 2) * 0.04, r0 * 0.34, r0 * 0.54, 8);
      if (v === 2) {
        for (let i = 0; i < 4; i++) {
          const a = rot + 0.4 + (i / 4) * TAU, ca = Math.cos(a), sa = Math.sin(a);
          const u0: V3 = [leanX * 0.62, 0.45, 0.01], uMid: V3 = [u0[0] + ca * 0.13, 0.52, u0[2] + sa * 0.13], uTip: V3 = [u0[0] + ca * 0.24, 0.53 + (i % 2) * 0.04, u0[2] + sa * 0.24];
          pushBezLimb(verts, inds, u0, uMid, uTip, r0 * 0.28, 0.004, 4, { sides: 6, ao0: 0.58, ao1: 0.80, capTip: true });
          pushLeafRosette(verts, inds, uTip, 0.08, 0.15, 0.125, 4, 0.92, a, [leanX, 0.62, 0], 0.66, 0, 1);
        }
      }
      for (let i = 0; i < 5; i++) {
        const a = rot + (i / 5) * TAU, ca = Math.cos(a), sa = Math.sin(a), reach = 0.28 + (i % 2) * 0.045;
        const bMid: V3 = [leanX + ca * reach * 0.54, topY + 0.055, sa * reach * 0.54];
        const bEnd: V3 = [leanX + ca * reach, topY + 0.05 + (i % 2) * 0.045, sa * reach];
        pushBezLimb(verts, inds, [leanX, topY - 0.06, 0], bMid, bEnd, r0 * 0.38, 0.0045, 5, { sides: 8, ao0: 0.66, ao1: 0.88, capTip: true });
        const s0 = mix3(bMid, bEnd, 0.35);
        for (let si = 0; si < 2; si++) {
          const a2 = a + (si === 0 ? 0.52 : -0.52);
          const sEnd: V3 = [s0[0] + Math.cos(a2) * 0.13, s0[1] + 0.085, s0[2] + Math.sin(a2) * 0.13];
          pushBezLimb(verts, inds, s0, mix3(s0, sEnd, 0.5), sEnd, r0 * 0.18, 0.0030, 3, { sides: 6, ao0: 0.74, ao1: 0.90, capTip: true });
        }
        pushLeafRosette(verts, inds, bEnd, 0.095, 0.165, 0.135, 5, 0.85, a, [leanX, topY + 0.02, 0], 0.80, 0, 1);
      }
      pushLeafRosette(verts, inds, [leanX, topY + 0.13, 0], 0.14, 0.18, 0.14, 6, 0.48, rot + 0.25, [leanX, topY + 0.02, 0], 0.90, 0, 1);
      pushLeafRosette(verts, inds, [leanX, topY + 0.21, 0], 0.075, 0.16, 0.13, 4, 0.78, rot + 0.65, [leanX, topY + 0.02, 0], 0.96, 0, 1);
    }
  } else if (biome === 3) {
    // Grassland / Savanna (Q3): v=0 Umbrella Acacia, v=1 Bottle-Trunk Baobab, v=2 Dual-Parasol Thorn
    const isBaobab = v === 1;
    const leanX = v === 2 ? 0.05 : isBaobab ? 0.03 : -0.03;
    const forkY = isBaobab ? 0.60 : 0.45;
    const r0 = isBaobab ? 0.082 : v === 2 ? 0.034 : 0.038;
    const forkPt: V3 = [leanX, forkY, 0];
    const midPt: V3 = isBaobab ? [leanX * 0.5, forkY * 0.5, 0.012] : [leanX * 0.6 - 0.022, forkY * 0.52, 0.020];

    pushBezLimb(verts, inds, [0, -0.01, 0], midPt, forkPt, r0, r0 * (isBaobab ? 0.68 : 0.58), 8, { sides: 12, ao0: 0.40, ao1: 0.82, flareBase: 0.28, bulge: isBaobab ? 0.34 : 0, fluteAmp: isBaobab ? 0.18 : 0.14, fluteN: 5, flutePhase: rot, capTip: false });
    for (let ri = 0; ri < 4; ri++) pushArchedButtress(verts, inds, rot + (ri / 4) * TAU + 0.4, 0.12, r0 * 2.1, r0 * 0.26, r0 * 0.42, 8);

    const rOut = isBaobab ? 0.24 : v === 0 ? 0.32 : 0.27;
    for (let i = 0; i < 5; i++) {
      const a = rot + (i / 5) * TAU, ca = Math.cos(a), sa = Math.sin(a);
      const hOut = isBaobab ? 0.80 + (i % 2) * 0.04 : (v === 2 && i % 2 === 0) ? 0.81 : 0.69 + (i % 2) * 0.045;
      const bMid: V3 = [leanX + ca * rOut * 0.54, forkY + (hOut - forkY) * (isBaobab ? 0.55 : 0.72), sa * rOut * 0.54];
      const bEnd: V3 = [leanX + ca * rOut, hOut, sa * rOut];
      pushBezLimb(verts, inds, [leanX, forkY * 0.92, 0], bMid, bEnd, r0 * (isBaobab ? 0.38 : 0.40), 0.0045, 5, { sides: 8, ao0: 0.66, ao1: 0.88, capTip: true });
      for (let si = 0; si < 2; si++) {
        const a2 = a + (si === 0 ? 0.52 : -0.52);
        const fEnd: V3 = [bMid[0] + Math.cos(a2) * (isBaobab ? 0.11 : 0.155), bMid[1] + (isBaobab ? 0.12 : 0.08), bMid[2] + Math.sin(a2) * (isBaobab ? 0.11 : 0.155)];
        const fMid: V3 = [(bMid[0] + fEnd[0]) * 0.5, (bMid[1] + fEnd[1]) * 0.5 + 0.03, (bMid[2] + fEnd[2]) * 0.5];
        pushBezLimb(verts, inds, bMid, fMid, fEnd, r0 * 0.18, 0.0030, 3, { sides: 6, ao0: 0.74, ao1: 0.92, capTip: true });
      }
      pushLeafRosette(verts, inds, [bEnd[0], bEnd[1] + 0.03, bEnd[2]], 0.11, 0.175, 0.12, 5, 0.82, a, [leanX, 0.74, 0], 0.86, 1, 1);
    }
    pushLeafRosette(verts, inds, [leanX, isBaobab ? 0.84 : 0.79, 0], 0.15, 0.19, 0.125, 6, 1.05, rot + 0.35, [leanX, 0.76, 0], 0.94, 1, 1);
  } else {
    // Shrubland / Chaparral & Tundra Scrub (Q3): 5–6 gnarled curved multi-stems + secondary twigs
    const stemN = v === 1 ? 6 : 5;
    for (let i = 0; i < stemN; i++) {
      const a = rot + (i / stemN) * TAU, ca = Math.cos(a), sa = Math.sin(a);
      const sH = 0.32 + v * 0.035 + (i % 2) * 0.045;
      const sMid: V3 = [Math.cos(a + 0.22) * 0.11, sH * 0.56, Math.sin(a + 0.22) * 0.11];
      const sEnd: V3 = [ca * 0.22, sH, sa * 0.22];
      pushBezLimb(verts, inds, [0, -0.01, 0], sMid, sEnd, 0.030, 0.010, 4, { sides: 8, ao0: 0.38, ao1: 0.80, flareBase: 0.22, capTip: true });
      for (let ti = 0; ti < 2; ti++) {
        const ta = a + (ti === 0 ? 0.55 : -0.55);
        const tEnd: V3 = [sEnd[0] + Math.cos(ta) * 0.10, sEnd[1] + 0.105, sEnd[2] + Math.sin(ta) * 0.10];
        pushBezLimb(verts, inds, sEnd, [(sEnd[0] + tEnd[0]) * 0.5, (sEnd[1] + tEnd[1]) * 0.5 + 0.025, (sEnd[2] + tEnd[2]) * 0.5], tEnd, 0.012, 0.008, 3, { sides: 6, ao0: 0.72, ao1: 0.90, capTip: true });
      }
      pushLeafRosette(verts, inds, [sEnd[0], sEnd[1] + 0.08, sEnd[2]], 0.075, 0.16, 0.145, 4, 0.34, a, [0, 0.36, 0], 0.74, 1, 1);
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
    const lean = v === 2 ? 0.06 : 0;
    const wMul = v === 1 ? 1.2 : 1;
    const crownCenter: V3 = [lean * 0.5, 0.56, 0];
    pushTaperedLimb(verts, inds, [0, 0, 0], [lean, 0.88, 0], 0.044, 0.016, 8, 0.42, 0.80);
    const whorls: ReadonlyArray<readonly [number, number, number, number, number]> = [
      [0.28, 0.24 * wMul, -0.05, 4, 0.60],
      [0.52, 0.19 * wMul, -0.04, 4, 0.74],
      [0.74, 0.13 * wMul, -0.02, 3, 0.86],
    ];
    for (let wi = 0; wi < whorls.length; wi++) {
      const [wy, wr, wDroop, wCount, wAo] = whorls[wi];
      const root: V3 = [lean * (wy / 0.88), wy, 0];
      for (let i = 0; i < wCount; i++) {
        const a = rot + wi * 0.52 + (i / wCount) * TAU;
        const tip: V3 = [root[0] + Math.cos(a) * wr, wy + wDroop, root[2] + Math.sin(a) * wr];
        pushSimpleConiferBoughCard(verts, inds, root, tip, Math.max(0.08, 0.14 - wi * 0.022) * wMul, crownCenter, wAo);
      }
    }
    pushSimpleLeafCard(verts, inds, [lean * 0.94, 0.88, 0], [0, 1, 0], [1, 0, 0], 0.11, 0.085 * wMul, [lean * 0.5, 0.68, 0], 0.94, 0, 0);
    pushSimpleLeafCard(verts, inds, [lean * 0.94, 0.88, 0], [0, 1, 0], [0, 0, 1], 0.11, 0.085 * wMul, [lean * 0.5, 0.68, 0], 0.94, 0, 0);
  } else if (biome === 1) {
    const crownY = v === 1 ? 0.72 : 0.68;
    pushTaperedLimb(verts, inds, [0, 0, 0], [0, 0.52, 0], v === 0 ? 0.064 : 0.052, 0.026, 8, 0.44, 0.82);
    pushSimpleLeafRosette(verts, inds, [0, crownY - 0.06, 0], 0.22, 0.30, 0.26, 4, 0.30, rot, [0, crownY, 0], 0.72, 1, 0);
    pushSimpleLeafRosette(verts, inds, [0, crownY + 0.12, 0], 0.10, 0.28, 0.24, 3, 0.62, rot + 0.55, [0, crownY, 0], 0.88, 1, 0);
  } else if (biome === 2) {
    const leanX = v === 1 ? 0.10 : 0, topY = v === 1 ? 0.78 : 0.72;
    pushTaperedLimb(verts, inds, [0, 0, 0], [leanX, topY, 0], 0.054, 0.024, 8, 0.40, 0.82);
    pushSimpleLeafRosette(verts, inds, [leanX, topY + 0.02, 0], 0.24, 0.36, 0.26, 6, 1.02, rot, [leanX, topY, 0], 0.80, 0, 1);
    pushSimpleLeafCard(verts, inds, [leanX, topY + 0.16, 0], [1, 0, 0], [0, 0.45, 0.9], 0.28, 0.22, [leanX, topY, 0], 0.94, 0, 1);
    pushSimpleLeafCard(verts, inds, [leanX, topY + 0.16, 0], [0, 0, 1], [0.9, 0.45, 0], 0.28, 0.22, [leanX, topY, 0], 0.94, 0, 1);
  } else if (biome === 3) {
    const r0 = v === 1 ? 0.095 : 0.044;
    pushTaperedLimb(verts, inds, [0, 0, 0], [0, 0.52, 0], r0, r0 * 0.54, 8, 0.46, 0.82);
    for (let i = 0; i < 3; i++) {
      const a = rot + (i / 3) * TAU;
      pushTaperedLimb(verts, inds, [0, 0.44, 0], [Math.cos(a) * 0.24, 0.68, Math.sin(a) * 0.24], r0 * 0.35, 0.015, 6, 0.68, 0.84);
    }
    pushSimpleLeafRosette(verts, inds, [0, 0.72, 0], 0.24, 0.32, 0.20, 4, 0.88, rot, [0, 0.70, 0], 0.84, 1, 1);
    pushSimpleLeafCard(verts, inds, [0, 0.82, 0], [1, 0, 0], [0, 0.22, 1], 0.34, 0.22, [0, 0.72, 0], 0.94, 1, 1);
    pushSimpleLeafCard(verts, inds, [0, 0.82, 0], [0, 0, 1], [1, 0.22, 0], 0.34, 0.22, [0, 0.72, 0], 0.94, 1, 1);
  } else {
    for (let i = 0; i < 3; i++) {
      const a = rot + (i / 3) * TAU;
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
    pushConeTier(verts, inds, 0.12, 1.00, v === 1 ? 0.34 : 0.29, 10, rot, 0.60, 0.96);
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
  return { vertices: new Float32Array(verts), indices: new Uint32Array(inds), vertexCount: verts.length / FLOATS_PER_VERT, indexCount: inds.length, speciesRanges };
}

export function createBiomeTreeAtlasMeshes(): {
  lod0: BiomeTreeAtlasMeshData;
  lod1: BiomeTreeAtlasMeshData;
  lod2: BiomeTreeAtlasMeshData;
} {
  return { lod0: buildAtlas(buildArchetypeLod0), lod1: buildAtlas(buildArchetypeLod1), lod2: buildAtlas(buildArchetypeLod2) };
}

/** Compatibility wrapper returning Subarctic archetype 0 LOD0 mesh. */
export function createProceduralTreeMesh(): ProceduralTreeMeshData {
  const verts: number[] = [], inds: number[] = [];
  buildArchetypeLod0(verts, inds, 0);
  return { vertices: new Float32Array(verts), indices: new Uint32Array(inds), vertexCount: verts.length / FLOATS_PER_VERT, indexCount: inds.length };
}

/** Compatibility wrapper returning Subarctic archetype 0 LOD1 mesh. */
export function createProceduralTreeLod1Mesh(): ProceduralTreeMeshData {
  const verts: number[] = [], inds: number[] = [];
  buildArchetypeLod1(verts, inds, 0);
  return { vertices: new Float32Array(verts), indices: new Uint32Array(inds), vertexCount: verts.length / FLOATS_PER_VERT, indexCount: inds.length };
}
