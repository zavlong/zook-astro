/**
 * Zook Astro — Procedural Low-Poly 3D Tree / Xenoflora Mesh Generator
 *
 * Pure CPU geometry builder emitting one unit-height (`y ∈ [0, 1]`) stylized
 * faceted tree asset shared by GPU-instanced rendering in `terrainTrees.wgsl`.
 *
 * Vertex layout (stride = 32 bytes / 8 floats):
 *   pos.xyz (12 B) | normal.xyz (12 B) | partId (4 B: 0=trunk, 1=canopy) | crownAO (4 B)
 */

export const TREE_GRID_SIDE = 64;
export const TREE_MAX_INSTANCES = TREE_GRID_SIDE * TREE_GRID_SIDE; // 4096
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
 * Builds one faceted tapered trunk (`y = 0..0.46`) topped with 3 slightly
 * rotated stacked canopy cones (`y = 0.30..1.00`), CCW outward winding.
 */
export function createProceduralTreeMesh(): ProceduralTreeMeshData {
  const verts: number[] = [];
  const inds: number[] = [];
  const sides = 6;

  // 1. 6-sided tapered trunk
  const rBot = 0.065;
  const rTop = 0.028;
  const yBot = 0.0;
  const yTop = 0.46;
  for (let i = 0; i < sides; i++) {
    const a0 = (i / sides) * Math.PI * 2;
    const a1 = ((i + 1) / sides) * Math.PI * 2;
    const b0: [number, number, number] = [Math.cos(a0) * rBot, yBot, Math.sin(a0) * rBot];
    const b1: [number, number, number] = [Math.cos(a1) * rBot, yBot, Math.sin(a1) * rBot];
    const t0: [number, number, number] = [Math.cos(a0) * rTop, yTop, Math.sin(a0) * rTop];
    const t1: [number, number, number] = [Math.cos(a1) * rTop, yTop, Math.sin(a1) * rTop];
    // Outward CCW winding when viewed from outside (+X, +Y, +Z right-handed)
    pushFaceTri(verts, inds, b0, t0, t1, 0.0, 0.65, 0.85, 0.85);
    pushFaceTri(verts, inds, b0, t1, b1, 0.0, 0.65, 0.85, 0.65);
  }

  // 2. Three stacked slightly-rotated faceted canopy cones
  const tiers = [
    { y0: 0.30, y1: 0.68, r: 0.34, rot: 0.0, ao0: 0.58, ao1: 0.80 },
    { y0: 0.50, y1: 0.86, r: 0.26, rot: Math.PI / 6, ao0: 0.72, ao1: 0.92 },
    { y0: 0.68, y1: 1.00, r: 0.17, rot: Math.PI / 12, ao0: 0.84, ao1: 1.00 },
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
