/**
 * Zook Astro — Procedural Low-Poly 5-Species Biome Flora Mesh Atlas
 *
 * Pure CPU geometry builder emitting 5 distinct unit-height (`y ∈ [0, 1]`)
 * stylized faceted flora assets for GPU-instanced `drawIndexedIndirect` rendering:
 *   0 = Subarctic / Boreal Conifer (narrow 4-tier spruce)
 *   1 = Temperate Broadleaf (sturdy oak/maple with boughs & multi-lobe crown)
 *   2 = Tropical Rainforest Emergent (buttressed tall trunk + wide umbrella crown)
 *   3 = Grassland / Savanna Acacia (Y-branching slender trunk + flat parasol)
 *   4 = Shrubland / Chaparral & Tundra Scrub (low multi-stem bush mounds)
 *
 * Vertex layout (stride = 32 bytes / 8 floats):
 *   pos.xyz (12 B) | normal.xyz (12 B) | partId (4 B: 0=bark, 1=foliage) | crownAO (4 B)
 */

export const TREE_GRID_SIDE = 128;
export const TREE_MAX_INSTANCES = TREE_GRID_SIDE * TREE_GRID_SIDE; // 16,384
export const TREE_VERTEX_STRIDE = 32; // 8 floats

export const TREE_SPECIES_SUBARCTIC = 0;
export const TREE_SPECIES_TEMPERATE = 1;
export const TREE_SPECIES_TROPICAL = 2;
export const TREE_SPECIES_GRASSLAND = 3;
export const TREE_SPECIES_SHRUBLAND = 4;
export const TREE_SPECIES_ICEBERG_TABULAR = 5;
export const TREE_SPECIES_ICEBERG_SPIRE = 6;
export const TREE_SPECIES_COUNT = 7;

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

function add3(a: V3, b: V3): V3 {
  return [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
}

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

function pushFaceTri(
  verts: number[],
  inds: number[],
  a: V3,
  b: V3,
  c: V3,
  partId: number,
  aoA: number,
  aoB: number,
  aoC: number
): void {
  const n = norm3(cross3(sub3(b, a), sub3(c, a)));
  const base = verts.length / 8;
  verts.push(
    a[0], a[1], a[2], n[0], n[1], n[2], partId, aoA,
    b[0], b[1], b[2], n[0], n[1], n[2], partId, aoB,
    c[0], c[1], c[2], n[0], n[1], n[2], partId, aoC
  );
  inds.push(base, base + 1, base + 2);
}

/** Builds a tapered faceted limb/trunk between arbitrary 3D endpoints `p0 -> p1`. */
function pushTaperedLimb(
  verts: number[],
  inds: number[],
  p0: V3,
  p1: V3,
  r0: number,
  r1: number,
  sides: number,
  partId: number,
  ao0: number,
  ao1: number
): void {
  const axis = norm3(sub3(p1, p0));
  const ref: V3 = Math.abs(axis[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0];
  const u = norm3(cross3(ref, axis));
  const v = norm3(cross3(axis, u));

  for (let i = 0; i < sides; i++) {
    const a0 = (i / sides) * Math.PI * 2;
    const a1 = ((i + 1) / sides) * Math.PI * 2;
    const c0 = Math.cos(a0), s0 = Math.sin(a0);
    const c1 = Math.cos(a1), s1 = Math.sin(a1);
    const dir0: V3 = [u[0] * c0 + v[0] * s0, u[1] * c0 + v[1] * s0, u[2] * c0 + v[2] * s0];
    const dir1: V3 = [u[0] * c1 + v[0] * s1, u[1] * c1 + v[1] * s1, u[2] * c1 + v[2] * s1];

    const b0: V3 = [p0[0] + dir0[0] * r0, p0[1] + dir0[1] * r0, p0[2] + dir0[2] * r0];
    const b1: V3 = [p0[0] + dir1[0] * r0, p0[1] + dir1[1] * r0, p0[2] + dir1[2] * r0];
    const t0: V3 = [p1[0] + dir0[0] * r1, p1[1] + dir0[1] * r1, p1[2] + dir0[2] * r1];
    const t1: V3 = [p1[0] + dir1[0] * r1, p1[1] + dir1[1] * r1, p1[2] + dir1[2] * r1];
    pushFaceTri(verts, inds, b0, t1, t0, partId, ao0, ao1, ao1);
    pushFaceTri(verts, inds, b0, b1, t1, partId, ao0, ao0, ao1);
  }
}

/** Builds a vertical faceted cone tier with optional underside cap (outward CCW). */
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
  const apex: V3 = [0, y1, 0];
  const centerBot: V3 = [0, y0, 0];
  for (let i = 0; i < sides; i++) {
    const a0 = rot + (i / sides) * Math.PI * 2;
    const a1 = rot + ((i + 1) / sides) * Math.PI * 2;
    const p0: V3 = [Math.cos(a0) * r, y0, Math.sin(a0) * r];
    const p1: V3 = [Math.cos(a1) * r, y0, Math.sin(a1) * r];
    pushFaceTri(verts, inds, p0, apex, p1, 1.0, ao0, ao1, ao0);
    if (withCap) {
      pushFaceTri(verts, inds, p0, p1, centerBot, 1.0, ao0 * 0.82, ao0 * 0.82, ao0 * 0.68);
    }
  }
}

/** Builds a stylized faceted dome (bipyramid-equator) centered at `center` with `(rx, ry)`. */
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
  const top: V3 = [center[0], center[1] + ry, center[2]];
  const bot: V3 = [center[0], center[1] - ry * 0.72, center[2]];
  const ringTop: V3[] = [];
  const ringBot: V3[] = [];
  for (let i = 0; i < sides; i++) {
    const a = rot + (i / sides) * Math.PI * 2;
    const ca = Math.cos(a), sa = Math.sin(a);
    ringTop.push([center[0] + ca * rx * 0.78, center[1] + ry * 0.36, center[2] + sa * rx * 0.78]);
    ringBot.push([center[0] + ca * rx, center[1] - ry * 0.16, center[2] + sa * rx]);
  }
  for (let i = 0; i < sides; i++) {
    const j = (i + 1) % sides;
    pushFaceTri(verts, inds, ringTop[i], top, ringTop[j], 1.0, aoMid, aoTop, aoMid);
    pushFaceTri(verts, inds, ringBot[i], ringTop[i], ringTop[j], 1.0, aoBot, aoMid, aoMid);
    pushFaceTri(verts, inds, ringBot[i], ringTop[j], ringBot[j], 1.0, aoBot, aoMid, aoBot);
    pushFaceTri(verts, inds, ringBot[i], ringBot[j], bot, 1.0, aoBot * 0.85, aoBot * 0.85, aoBot * 0.65);
  }
}

/** Builds a wide flat-topped parasol/umbrella crown between `y0..y1` centered at `(ox, 0, oz)`. */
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
  const yMid = y0 + (y1 - y0) * 0.62;
  const topC: V3 = [ox, y1, oz];
  const botC: V3 = [ox, y0, oz];
  const rMid: V3[] = [];
  const rUp: V3[] = [];
  for (let i = 0; i < sides; i++) {
    const a = rot + (i / sides) * Math.PI * 2;
    const ca = Math.cos(a), sa = Math.sin(a);
    rMid.push([ox + ca * rBot, yMid, oz + sa * rBot]);
    rUp.push([ox + ca * rTop, y1 - (y1 - y0) * 0.14, oz + sa * rTop]);
  }
  for (let i = 0; i < sides; i++) {
    const j = (i + 1) % sides;
    pushFaceTri(verts, inds, rUp[i], topC, rUp[j], 1.0, aoTop * 0.94, aoTop, aoTop * 0.94);
    pushFaceTri(verts, inds, rMid[i], rUp[i], rUp[j], 1.0, aoBot * 1.08, aoTop * 0.94, aoTop * 0.94);
    pushFaceTri(verts, inds, rMid[i], rUp[j], rMid[j], 1.0, aoBot * 1.08, aoTop * 0.94, aoBot * 1.08);
    pushFaceTri(verts, inds, rMid[i], rMid[j], botC, 1.0, aoBot * 0.84, aoBot * 0.84, aoBot * 0.66);
  }
}

// ── Species 0: Subarctic / Boreal Conifer (Spruce) ────────────────────────────
function buildSubarcticLod0(verts: number[], inds: number[]): void {
  pushTaperedLimb(verts, inds, [0, 0, 0], [0, 0.46, 0], 0.044, 0.016, 6, 0.0, 0.62, 0.84);
  pushConeTier(verts, inds, 0.20, 0.52, 0.31, 7, 0.0, 0.54, 0.78, true);
  pushConeTier(verts, inds, 0.38, 0.68, 0.25, 7, 0.35, 0.66, 0.86, true);
  pushConeTier(verts, inds, 0.55, 0.84, 0.19, 7, 0.7, 0.76, 0.94, true);
  pushConeTier(verts, inds, 0.72, 1.00, 0.12, 6, 0.25, 0.86, 1.00, true);
}

function buildSubarcticLod1(verts: number[], inds: number[]): void {
  pushTaperedLimb(verts, inds, [0, 0, 0], [0, 0.38, 0], 0.044, 0.020, 3, 0.0, 0.64, 0.84);
  pushConeTier(verts, inds, 0.20, 1.00, 0.30, 4, 0.0, 0.60, 0.96, true);
}

// ── Species 1: Temperate Broadleaf (Oak / Maple) ─────────────────────────────
function buildTemperateLod0(verts: number[], inds: number[]): void {
  pushTaperedLimb(verts, inds, [0, 0, 0], [0, 0.48, 0], 0.062, 0.030, 6, 0.0, 0.64, 0.86);
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + 0.35;
    const tip: V3 = [Math.cos(a) * 0.21, 0.58, Math.sin(a) * 0.21];
    pushTaperedLimb(verts, inds, [0, 0.36, 0], tip, 0.028, 0.014, 4, 0.0, 0.72, 0.86);
    pushFacetedDome(verts, inds, [Math.cos(a) * 0.22, 0.64, Math.sin(a) * 0.22], 0.28, 0.21, 6, a, 0.62, 0.84, 0.96);
  }
  pushFacetedDome(verts, inds, [0, 0.74, 0], 0.36, 0.26, 7, 0.2, 0.66, 0.88, 1.00);
}

function buildTemperateLod1(verts: number[], inds: number[]): void {
  pushTaperedLimb(verts, inds, [0, 0, 0], [0, 0.48, 0], 0.060, 0.030, 3, 0.0, 0.64, 0.86);
  pushFacetedDome(verts, inds, [0, 0.70, 0], 0.44, 0.30, 6, 0.0, 0.64, 0.88, 0.98);
}

// ── Species 2: Tropical Rainforest Emergent (Buttressed Umbrella) ────────────
function buildTropicalLod0(verts: number[], inds: number[]): void {
  pushTaperedLimb(verts, inds, [0, 0, 0], [0, 0.74, 0], 0.052, 0.024, 6, 0.0, 0.58, 0.84);
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2;
    const pFoot: V3 = [Math.cos(a) * 0.14, 0.0, Math.sin(a) * 0.14];
    const pJoin: V3 = [Math.cos(a) * 0.03, 0.24, Math.sin(a) * 0.03];
    const pIn: V3 = [0, 0.0, 0];
    pushFaceTri(verts, inds, pIn, pFoot, pJoin, 0.0, 0.52, 0.60, 0.78);
    pushFaceTri(verts, inds, pIn, pJoin, pFoot, 0.0, 0.52, 0.78, 0.60);
  }
  // Mid-story spreading frond whorl
  pushFlatCrown(verts, inds, 0, 0, 0.54, 0.65, 0.36, 0.24, 6, 0.5, 0.56, 0.80);
  // Wide layered umbrella canopy + emergent dome
  pushFlatCrown(verts, inds, 0, 0, 0.68, 0.88, 0.56, 0.44, 7, 0.1, 0.64, 0.92);
  pushFacetedDome(verts, inds, [0, 0.88, 0], 0.40, 0.12, 6, 0.4, 0.80, 0.94, 1.00);
}

function buildTropicalLod1(verts: number[], inds: number[]): void {
  pushTaperedLimb(verts, inds, [0, 0, 0], [0, 0.72, 0], 0.054, 0.026, 3, 0.0, 0.60, 0.82);
  pushFlatCrown(verts, inds, 0, 0, 0.66, 1.00, 0.55, 0.42, 6, 0.0, 0.62, 0.98);
}

// ── Species 3: Grassland / Savanna Acacia (Flat-Topped Parasol) ──────────────
function buildGrasslandLod0(verts: number[], inds: number[]): void {
  pushTaperedLimb(verts, inds, [0, 0, 0], [0, 0.44, 0], 0.044, 0.024, 5, 0.0, 0.66, 0.84);
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + 0.15;
    pushTaperedLimb(
      verts,
      inds,
      [0, 0.40, 0],
      [Math.cos(a) * 0.26, 0.68, Math.sin(a) * 0.26],
      0.022,
      0.012,
      4,
      0.0,
      0.74,
      0.86
    );
  }
  pushFlatCrown(verts, inds, 0, 0, 0.66, 0.84, 0.62, 0.52, 7, 0.0, 0.68, 0.96);
  pushFlatCrown(verts, inds, 0.14, -0.09, 0.76, 0.92, 0.36, 0.28, 6, 0.3, 0.78, 1.00);
}

function buildGrasslandLod1(verts: number[], inds: number[]): void {
  pushTaperedLimb(verts, inds, [0, 0, 0], [0, 0.66, 0], 0.044, 0.024, 3, 0.0, 0.66, 0.86);
  pushFlatCrown(verts, inds, 0, 0, 0.64, 0.88, 0.60, 0.50, 6, 0.0, 0.66, 0.96);
}

// ── Species 4: Shrubland / Chaparral & Tundra Scrub (Multi-Stem Bush) ────────
function buildShrublandLod0(verts: number[], inds: number[]): void {
  const stems: Array<[V3, V3, number, number]> = [
    [[0.00, 0.00, 0.00], [0.16, 0.24, 0.08], 0.28, 0.20],
    [[0.00, 0.00, 0.00], [-0.17, 0.22, 0.11], 0.26, 0.18],
    [[0.00, 0.00, 0.00], [-0.02, 0.26, -0.18], 0.27, 0.21],
  ];
  for (let i = 0; i < stems.length; i++) {
    const [p0, p1, rx, ry] = stems[i];
    pushTaperedLimb(verts, inds, p0, p1, 0.032, 0.015, 4, 0.0, 0.60, 0.76);
    pushFacetedDome(verts, inds, add3(p1, [0, ry * 0.52, 0]), rx, ry, 5, i * 0.7, 0.60, 0.82, 0.94);
  }
  pushFacetedDome(verts, inds, [0, 0.44, 0], 0.34, 0.30, 6, 0.3, 0.64, 0.88, 1.00);
}

function buildShrublandLod1(verts: number[], inds: number[]): void {
  pushFacetedDome(verts, inds, [0.12, 0.34, 0.04], 0.40, 0.28, 5, 0.0, 0.62, 0.84, 0.96);
  pushFacetedDome(verts, inds, [-0.12, 0.38, -0.06], 0.36, 0.30, 5, 0.6, 0.64, 0.86, 0.98);
}

// ── Species 5: Tabular Calved Iceberg (Sheared Cliff Walls + Snow Plateau) ───
function buildIcebergSlab(
  verts: number[],
  inds: number[],
  ox: number,
  oz: number,
  yBot: number,
  yTop: number,
  rx: number,
  rz: number,
  sides: number,
  rot: number,
  tiltX: number,
  tiltZ: number
): void {
  const botRing: V3[] = [];
  const topRing: V3[] = [];
  for (let i = 0; i < sides; i++) {
    const a = rot + (i / sides) * Math.PI * 2;
    const jit = 0.84 + 0.18 * Math.sin(a * 2.0 + rot * 1.7);
    const x = ox + Math.cos(a) * rx * jit;
    const z = oz + Math.sin(a) * rz * jit;
    const yT = yTop + Math.cos(a) * tiltX + Math.sin(a) * tiltZ;
    botRing.push([x * 0.96, yBot, z * 0.96]);
    topRing.push([x, yT, z]);
  }
  const topC: V3 = [ox, yTop + 0.03, oz];
  const botC: V3 = [ox, yBot, oz];
  for (let i = 0; i < sides; i++) {
    const j = (i + 1) % sides;
    // Vertical sheared glacial blue cliff wall (outward CCW, partId = 0)
    pushFaceTri(verts, inds, botRing[i], topRing[i], topRing[j], 0.0, 0.62, 0.94, 0.94);
    pushFaceTri(verts, inds, botRing[i], topRing[j], botRing[j], 0.0, 0.62, 0.94, 0.62);
    // Flat snow plateau cap (outward +Y CCW, partId = 1)
    pushFaceTri(verts, inds, topRing[i], topC, topRing[j], 1.0, 0.94, 1.00, 0.94);
    // Submerged keel bottom cap (outward -Y CCW, partId = 0)
    pushFaceTri(verts, inds, botRing[i], botRing[j], botC, 0.0, 0.45, 0.45, 0.40);
  }
}

function buildIcebergTabularLod0(verts: number[], inds: number[]): void {
  buildIcebergSlab(verts, inds, 0, 0, -0.26, 0.78, 0.62, 0.52, 7, 0.25, 0.04, -0.02);
  // Asymmetric stepped ice terrace shelf on one side
  buildIcebergSlab(verts, inds, 0.36, 0.14, -0.22, 0.44, 0.34, 0.28, 5, 0.9, -0.02, 0.03);
}

function buildIcebergTabularLod1(verts: number[], inds: number[]): void {
  buildIcebergSlab(verts, inds, 0, 0, -0.22, 0.80, 0.60, 0.50, 6, 0.25, 0.03, -0.02);
}

// ── Species 6: Pinnacle / Spire Iceberg (Jagged Glacial Twin Peaks) ──────────
function buildGlacialSpire(
  verts: number[],
  inds: number[],
  ox: number,
  oz: number,
  yBot: number,
  yMid: number,
  yTop: number,
  rBase: number,
  sides: number,
  rot: number,
  leanX: number,
  leanZ: number
): void {
  const botRing: V3[] = [];
  const midRing: V3[] = [];
  for (let i = 0; i < sides; i++) {
    const a = rot + (i / sides) * Math.PI * 2;
    const jit = 0.78 + 0.28 * Math.cos(a * 2.0 + rot);
    botRing.push([ox + Math.cos(a) * rBase * jit, yBot, oz + Math.sin(a) * rBase * jit]);
    midRing.push([ox + Math.cos(a) * rBase * 0.82 * jit, yMid, oz + Math.sin(a) * rBase * 0.82 * jit]);
  }
  const apex: V3 = [ox + leanX, yTop, oz + leanZ];
  const botC: V3 = [ox, yBot, oz];
  for (let i = 0; i < sides; i++) {
    const j = (i + 1) % sides;
    // Lower cyan-blue ice wall (outward CCW, partId = 0)
    pushFaceTri(verts, inds, botRing[i], midRing[i], midRing[j], 0.0, 0.58, 0.90, 0.90);
    pushFaceTri(verts, inds, botRing[i], midRing[j], botRing[j], 0.0, 0.58, 0.90, 0.58);
    // Upper faceted glacial spire (snow-dusted upper ridge partId = 1 on sunny facets)
    pushFaceTri(verts, inds, midRing[i], apex, midRing[j], i % 2 === 0 ? 1.0 : 0.0, 0.80, 1.00, 0.80);
    // Closed submerged keel bottom cap (outward -Y CCW, partId = 0)
    pushFaceTri(verts, inds, botRing[i], botRing[j], botC, 0.0, 0.45, 0.45, 0.40);
  }
}

function buildIcebergSpireLod0(verts: number[], inds: number[]): void {
  buildGlacialSpire(verts, inds, -0.06, 0.02, -0.26, 0.36, 1.00, 0.52, 6, 0.1, 0.10, -0.06);
  buildGlacialSpire(verts, inds, 0.26, -0.10, -0.22, 0.24, 0.68, 0.30, 5, 0.8, 0.05, 0.04);
}

function buildIcebergSpireLod1(verts: number[], inds: number[]): void {
  buildGlacialSpire(verts, inds, -0.04, 0.0, -0.22, 0.34, 1.00, 0.50, 5, 0.1, 0.08, -0.05);
  buildGlacialSpire(verts, inds, 0.22, -0.08, -0.20, 0.22, 0.66, 0.26, 4, 0.7, 0.04, 0.03);
}

function buildAtlas(builders: ReadonlyArray<(v: number[], i: number[]) => void>): BiomeTreeAtlasMeshData {
  const verts: number[] = [];
  const inds: number[] = [];
  const speciesRanges: BiomeTreeSpeciesRange[] = [];
  for (let sp = 0; sp < builders.length; sp++) {
    const firstIndex = inds.length;
    builders[sp](verts, inds);
    speciesRanges.push({
      speciesId: sp,
      firstIndex,
      indexCount: inds.length - firstIndex,
    });
  }
  return {
    vertices: new Float32Array(verts),
    indices: new Uint32Array(inds),
    vertexCount: verts.length / 8,
    indexCount: inds.length,
    speciesRanges,
  };
}

export function createBiomeTreeAtlasMeshes(): {
  lod0: BiomeTreeAtlasMeshData;
  lod1: BiomeTreeAtlasMeshData;
} {
  return {
    lod0: buildAtlas([
      buildSubarcticLod0,
      buildTemperateLod0,
      buildTropicalLod0,
      buildGrasslandLod0,
      buildShrublandLod0,
      buildIcebergTabularLod0,
      buildIcebergSpireLod0,
    ]),
    lod1: buildAtlas([
      buildSubarcticLod1,
      buildTemperateLod1,
      buildTropicalLod1,
      buildGrasslandLod1,
      buildShrublandLod1,
      buildIcebergTabularLod1,
      buildIcebergSpireLod1,
    ]),
  };
}

/** Compatibility wrapper returning the Subarctic Conifer LOD0 mesh. */
export function createProceduralTreeMesh(): ProceduralTreeMeshData {
  const verts: number[] = [];
  const inds: number[] = [];
  buildSubarcticLod0(verts, inds);
  return {
    vertices: new Float32Array(verts),
    indices: new Uint32Array(inds),
    vertexCount: verts.length / 8,
    indexCount: inds.length,
  };
}

/** Compatibility wrapper returning the Subarctic Conifer LOD1 mesh. */
export function createProceduralTreeLod1Mesh(): ProceduralTreeMeshData {
  const verts: number[] = [];
  const inds: number[] = [];
  buildSubarcticLod1(verts, inds);
  return {
    vertices: new Float32Array(verts),
    indices: new Uint32Array(inds),
    vertexCount: verts.length / 8,
    indexCount: inds.length,
  };
}
