/**
 * Zook Astro — Procedural Low-Poly 3D Tree / Xenoflora Mesh Generator
 *
 * Pure CPU geometry builder emitting one unit-height (`y ∈ [0, 1]`) stylized
 * faceted tree asset shared by GPU-instanced rendering in `terrainTrees.wgsl`.
 *
 * Vertex layout (stride = 32 bytes / 8 floats):
 *   pos.xyz (12 B) | normal.xyz (12 B) | partId (4 B: 0=trunk, 1=canopy) | crownAO (4 B)
 */

export const TREE_GRID_SIDE = 128;
export const TREE_MAX_INSTANCES = TREE_GRID_SIDE * TREE_GRID_SIDE; // 16,384 (4,096 m x 4,096 m uniform forest)
export const TREE_VERTEX_STRIDE = 32; // 8 floats

export interface ProceduralTreeMeshData {
  vertices: Float32Array;
  indices: Uint32Array;
  vertexCount: number;
  indexCount: number;
}

function pushFaceTri(
  verts: number[],
  inds: number[],
  a: readonly [number, number, number],
  b: readonly [number, number, number],
  c: readonly [number, number, number],
  partId: number,
  aoA: number,
  aoB: number,
  aoC: number
): void {
  const abx = b[0] - a[0];
  const aby = b[1] - a[1];
  const abz = b[2] - a[2];
  const acx = c[0] - a[0];
  const acy = c[1] - a[1];
  const acz = c[2] - a[2];
  let nx = aby * acz - abz * acy;
  let ny = abz * acx - abx * acz;
  let nz = abx * acy - aby * acx;
  const nLen = Math.hypot(nx, ny, nz) || 1;
  nx /= nLen;
  ny /= nLen;
  nz /= nLen;

  const base = verts.length / 8;
  verts.push(
    a[0], a[1], a[2], nx, ny, nz, partId, aoA,
    b[0], b[1], b[2], nx, ny, nz, partId, aoB,
    c[0], c[1], c[2], nx, ny, nz, partId, aoC
  );
  inds.push(base, base + 1, base + 2);
}

/**
 * LOD0 — High-detail close-up faceted tree (`y = 0..1`, `camDist < 435 m`).
 * 8-sided tapered trunk + 4 rotated stacked canopy tiers with underside caps.
 */
export function createProceduralTreeMesh(): ProceduralTreeMeshData {
  const verts: number[] = [];
  const inds: number[] = [];
  const sides = 8;

  // 1. 8-sided tapered trunk (grand towering proportions)
  const rBot = 0.055;
  const rTop = 0.022;
  const yBot = 0.0;
  const yTop = 0.50;
  for (let i = 0; i < sides; i++) {
    const a0 = (i / sides) * Math.PI * 2;
    const a1 = ((i + 1) / sides) * Math.PI * 2;
    const b0: [number, number, number] = [Math.cos(a0) * rBot, yBot, Math.sin(a0) * rBot];
    const b1: [number, number, number] = [Math.cos(a1) * rBot, yBot, Math.sin(a1) * rBot];
    const t0: [number, number, number] = [Math.cos(a0) * rTop, yTop, Math.sin(a0) * rTop];
    const t1: [number, number, number] = [Math.cos(a1) * rTop, yTop, Math.sin(a1) * rTop];
    pushFaceTri(verts, inds, b0, t0, t1, 0.0, 0.65, 0.85, 0.85);
    pushFaceTri(verts, inds, b0, t1, b1, 0.0, 0.65, 0.85, 0.65);
  }

  // 2. Four stacked slightly-rotated fuller faceted canopy cones
  const tiers = [
    { y0: 0.34, y1: 0.64, r: 0.39, rot: 0.0, ao0: 0.56, ao1: 0.78 },
    { y0: 0.48, y1: 0.78, r: 0.32, rot: Math.PI / 8, ao0: 0.68, ao1: 0.88 },
    { y0: 0.62, y1: 0.90, r: 0.24, rot: Math.PI / 4, ao0: 0.78, ao1: 0.95 },
    { y0: 0.76, y1: 1.00, r: 0.15, rot: Math.PI / 16, ao0: 0.88, ao1: 1.00 },
  ];

  for (const tier of tiers) {
    const apex: [number, number, number] = [0, tier.y1, 0];
    const centerBot: [number, number, number] = [0, tier.y0, 0];
    for (let i = 0; i < sides; i++) {
      const a0 = tier.rot + (i / sides) * Math.PI * 2;
      const a1 = tier.rot + ((i + 1) / sides) * Math.PI * 2;
      const p0: [number, number, number] = [Math.cos(a0) * tier.r, tier.y0, Math.sin(a0) * tier.r];
      const p1: [number, number, number] = [Math.cos(a1) * tier.r, tier.y0, Math.sin(a1) * tier.r];
      // Outer cone slope (outward CCW)
      pushFaceTri(verts, inds, p0, apex, p1, 1.0, tier.ao0, tier.ao1, tier.ao0);
      // Underside cap (downward CCW so canopies look solid from below in 1.7 m First-Person)
      pushFaceTri(verts, inds, p0, p1, centerBot, 1.0, tier.ao0 * 0.82, tier.ao0 * 0.82, tier.ao0 * 0.68);
    }
  }

  return {
    vertices: new Float32Array(verts),
    indices: new Uint32Array(inds),
    vertexCount: verts.length / 8,
    indexCount: inds.length,
  };
}

/**
 * LOD1 — Ultra-light distant faceted tree (`y = 0..1`, `camDist >= 435 m`).
 * 3-sided trunk + single 4-sided canopy pyramid (10 triangles total, matching
 * LOD0 height/width so uniform density extends seamlessly across 4 km x 4 km).
 */
export function createProceduralTreeLod1Mesh(): ProceduralTreeMeshData {
  const verts: number[] = [];
  const inds: number[] = [];

  // 1. 3-sided tapered trunk (6 triangles)
  const trunkSides = 3;
  const rBot = 0.055;
  const rTop = 0.024;
  for (let i = 0; i < trunkSides; i++) {
    const a0 = (i / trunkSides) * Math.PI * 2;
    const a1 = ((i + 1) / trunkSides) * Math.PI * 2;
    const b0: [number, number, number] = [Math.cos(a0) * rBot, 0.0, Math.sin(a0) * rBot];
    const b1: [number, number, number] = [Math.cos(a1) * rBot, 0.0, Math.sin(a1) * rBot];
    const t0: [number, number, number] = [Math.cos(a0) * rTop, 0.46, Math.sin(a0) * rTop];
    const t1: [number, number, number] = [Math.cos(a1) * rTop, 0.46, Math.sin(a1) * rTop];
    pushFaceTri(verts, inds, b0, t0, t1, 0.0, 0.65, 0.85, 0.85);
    pushFaceTri(verts, inds, b0, t1, b1, 0.0, 0.65, 0.85, 0.65);
  }

  // 2. Single 4-sided canopy pyramid (4 triangles — no underside cap needed at >= 435 m)
  const canopySides = 4;
  const apex: [number, number, number] = [0, 1.0, 0];
  const r = 0.38;
  for (let i = 0; i < canopySides; i++) {
    const a0 = (i / canopySides) * Math.PI * 2;
    const a1 = ((i + 1) / canopySides) * Math.PI * 2;
    const p0: [number, number, number] = [Math.cos(a0) * r, 0.34, Math.sin(a0) * r];
    const p1: [number, number, number] = [Math.cos(a1) * r, 0.34, Math.sin(a1) * r];
    pushFaceTri(verts, inds, p0, apex, p1, 1.0, 0.64, 0.96, 0.64);
  }

  return {
    vertices: new Float32Array(verts),
    indices: new Uint32Array(inds),
    vertexCount: verts.length / 8,
    indexCount: inds.length,
  };
}
