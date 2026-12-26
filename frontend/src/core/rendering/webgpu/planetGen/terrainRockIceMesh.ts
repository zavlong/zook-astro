/**
 * Zook Astro — Procedural Rock & Fractured Iceberg Mesh Atlases
 *
 * Pure CPU geometry builder (zero external assets) emitting closed outward-CCW
 * meshes for GPU-instanced `drawIndexedIndirect` rendering:
 *   - Rocks: 4 subdivided icosphere variants (LOD0 subdiv 2, LOD1 subdiv 1)
 *     deformed with deterministic 3D Voronoi (F2 - F1 fracture ridges) + fBm noise
 *     and slightly flattened bottoms so they sit naturally sunk 15–25% into ground.
 *   - Icebergs: 2 wide fractured prism/disc variants with horizontal Voronoi/ridged
 *     notches AND a deep tapered underwater keel extending down to `y ≈ -1.55`.
 *
 * Shared vertex layout (`PROP_VERTEX_STRIDE = 32` bytes / 8 floats):
 *   pos.xyz (12 B) | normal.xyz (12 B) | aux.xy (8 B: height01/snowMask, crevice/facetAO)
 */

export const PROP_VERTEX_STRIDE = 32; // 8 floats

export const ROCK_GRID_SIDE = 160;
export const ROCK_VARIANT_COUNT = 4;
export const ROCK_MAX_PER_VARIANT = 4096;
export const ROCK_INSTANCE_STRIDE = 48; // 3 × vec4<f32>

export const ICEBERG_GRID_SIDE = 128;
export const ICEBERG_VARIANT_COUNT = 2;
export const ICEBERG_MAX_PER_VARIANT = 2048;
export const ICEBERG_INSTANCE_STRIDE = 32; // 2 × vec4<f32>

export interface PropVariantRange {
  variantId: number;
  firstIndex: number;
  indexCount: number;
}

export interface PropAtlasMeshData {
  vertices: Float32Array;
  indices: Uint32Array;
  vertexCount: number;
  indexCount: number;
  variantRanges: ReadonlyArray<PropVariantRange>;
}

type V3 = readonly [number, number, number];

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

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function hash3(ix: number, iy: number, iz: number, seed: number): number {
  let h = (Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(iz, 2147483647) + Math.imul(seed, 1274126177)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function valueNoise3(x: number, y: number, z: number, seed: number): number {
  const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z);
  const fx = x - ix, fy = y - iy, fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const uz = fz * fz * (3 - 2 * fz);
  const c000 = hash3(ix, iy, iz, seed);
  const c100 = hash3(ix + 1, iy, iz, seed);
  const c010 = hash3(ix, iy + 1, iz, seed);
  const c110 = hash3(ix + 1, iy + 1, iz, seed);
  const c001 = hash3(ix, iy, iz + 1, seed);
  const c101 = hash3(ix + 1, iy, iz + 1, seed);
  const c011 = hash3(ix, iy + 1, iz + 1, seed);
  const c111 = hash3(ix + 1, iy + 1, iz + 1, seed);
  const x00 = c000 + (c100 - c000) * ux;
  const x10 = c010 + (c110 - c010) * ux;
  const x01 = c001 + (c101 - c001) * ux;
  const x11 = c011 + (c111 - c011) * ux;
  const y0 = x00 + (x10 - x00) * uy;
  const y1 = x01 + (x11 - x01) * uy;
  return y0 + (y1 - y0) * uz;
}

function fbm3(x: number, y: number, z: number, seed: number, octaves = 3): number {
  let sum = 0, amp = 0.5, freq = 1, norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += valueNoise3(x * freq, y * freq, z * freq, seed + i * 97) * amp;
    norm += amp;
    freq *= 2.03;
    amp *= 0.5;
  }
  return sum / norm;
}

/** Deterministic 3D Voronoi returning `(F1, F2 - F1)` for fractured rock & ice facets. */
function voronoi3(x: number, y: number, z: number, seed: number): [number, number] {
  const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z);
  let f1 = 1e9, f2 = 1e9;
  for (let dz = -1; dz <= 1; dz++) {
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const cx = ix + dx, cy = iy + dy, cz = iz + dz;
        const px = cx + hash3(cx, cy, cz, seed);
        const py = cy + hash3(cx, cy, cz, seed + 31);
        const pz = cz + hash3(cx, cy, cz, seed + 73);
        const d = Math.hypot(px - x, py - y, pz - z);
        if (d < f1) {
          f2 = f1;
          f1 = d;
        } else if (d < f2) {
          f2 = d;
        }
      }
    }
  }
  return [f1, f2 - f1];
}

function pushFaceTri(
  verts: number[],
  inds: number[],
  a: V3,
  b: V3,
  c: V3,
  auxA: readonly [number, number],
  auxB: readonly [number, number],
  auxC: readonly [number, number]
): void {
  const n = norm3(cross3(sub3(b, a), sub3(c, a)));
  const base = verts.length / 8;
  verts.push(
    a[0], a[1], a[2], n[0], n[1], n[2], auxA[0], auxA[1],
    b[0], b[1], b[2], n[0], n[1], n[2], auxB[0], auxB[1],
    c[0], c[1], c[2], n[0], n[1], n[2], auxC[0], auxC[1]
  );
  inds.push(base, base + 1, base + 2);
}

/** Generates a unit icosphere with outward CCW triangle winding. */
function buildIcosphere(subdiv: number): { positions: V3[]; triangles: Array<[number, number, number]> } {
  const t = (1 + Math.sqrt(5)) / 2;
  const raw: V3[] = [
    [-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0],
    [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t],
    [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1],
  ];
  const positions: V3[] = raw.map(norm3);
  let triangles: Array<[number, number, number]> = [
    [0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11],
    [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8],
    [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9],
    [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1],
  ];

  // Ensure outward CCW orientation right from base icosahedron
  triangles = triangles.map(([a, b, c]) => {
    const n = cross3(sub3(positions[b], positions[a]), sub3(positions[c], positions[a]));
    const center = [
      positions[a][0] + positions[b][0] + positions[c][0],
      positions[a][1] + positions[b][1] + positions[c][1],
      positions[a][2] + positions[b][2] + positions[c][2],
    ];
    const dot = n[0] * center[0] + n[1] * center[1] + n[2] * center[2];
    return dot < 0 ? [a, c, b] : [a, b, c];
  });

  for (let s = 0; s < subdiv; s++) {
    const midCache = new Map<string, number>();
    const midpoint = (i0: number, i1: number): number => {
      const key = i0 < i1 ? `${i0}_${i1}` : `${i1}_${i0}`;
      const hit = midCache.get(key);
      if (hit !== undefined) return hit;
      const p0 = positions[i0], p1 = positions[i1];
      const idx = positions.length;
      positions.push(norm3([p0[0] + p1[0], p0[1] + p1[1], p0[2] + p1[2]]));
      midCache.set(key, idx);
      return idx;
    };
    const next: Array<[number, number, number]> = [];
    for (const [a, b, c] of triangles) {
      const ab = midpoint(a, b);
      const bc = midpoint(b, c);
      const ca = midpoint(c, a);
      next.push([a, ab, ca], [b, bc, ab], [c, ca, bc], [ab, bc, ca]);
    }
    triangles = next;
  }

  return { positions, triangles };
}

interface RockSpec {
  seed: number;
  scale: V3;
  vorFreq: number;
  fbmFreq: number;
  ridgeAmp: number;
  fbmAmp: number;
}

const ROCK_SPECS: ReadonlyArray<RockSpec> = [
  { seed: 1013, scale: [1.05, 0.82, 0.96], vorFreq: 1.55, fbmFreq: 2.1, ridgeAmp: 0.24, fbmAmp: 0.16 }, // Angular boulder
  { seed: 2089, scale: [1.32, 0.62, 1.08], vorFreq: 1.35, fbmFreq: 2.4, ridgeAmp: 0.20, fbmAmp: 0.18 }, // Stratified slab
  { seed: 3187, scale: [0.88, 1.15, 0.84], vorFreq: 1.75, fbmFreq: 1.9, ridgeAmp: 0.28, fbmAmp: 0.15 }, // Craggy ridge outcrop
  { seed: 4271, scale: [1.14, 0.72, 0.92], vorFreq: 1.90, fbmFreq: 2.8, ridgeAmp: 0.18, fbmAmp: 0.17 }, // Weathered scree cobble
];

function buildRockVariant(verts: number[], inds: number[], spec: RockSpec, subdiv: number): void {
  const { positions, triangles } = buildIcosphere(subdiv);
  const deformed: V3[] = new Array(positions.length);
  const creviceAOs: number[] = new Array(positions.length);
  let minY = Infinity, maxY = -Infinity;

  for (let i = 0; i < positions.length; i++) {
    const p = positions[i];
    const [f1, edge] = voronoi3(p[0] * spec.vorFreq, p[1] * spec.vorFreq, p[2] * spec.vorFreq, spec.seed);
    const nFbm = fbm3(p[0] * spec.fbmFreq, p[1] * spec.fbmFreq, p[2] * spec.fbmFreq, spec.seed + 503, 3);
    // Angular fracture planes with subtle flat facets
    const ridge = clamp(1.0 - edge * 1.45, 0.0, 1.0);
    const r = 0.88 - ridge * spec.ridgeAmp + (nFbm - 0.5) * 2.0 * spec.fbmAmp - f1 * 0.08;
    let x = p[0] * r * spec.scale[0];
    let y = p[1] * r * spec.scale[1];
    let z = p[2] * r * spec.scale[2];
    // Slightly flatten bottom so rocks sit firmly anchored when sunk 15–25%
    if (y < -0.15) {
      y = -0.15 + (y + 0.15) * 0.48;
    }
    if (y < -0.56) {
      y = -0.56 + (y + 0.56) * 0.22;
    }
    deformed[i] = [x, y, z];
    creviceAOs[i] = clamp(1.0 - ridge * 0.48, 0.42, 1.0);
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }

  // Shift so every rock's flattened base sits at y = -0.26 for natural grounding when sunk 15–25%
  const spanY = Math.max(0.25, maxY - minY);
  const shiftY = -0.26 - minY;
  for (const [a, b, c] of triangles) {
    const va: V3 = [deformed[a][0], deformed[a][1] + shiftY, deformed[a][2]];
    const vb: V3 = [deformed[b][0], deformed[b][1] + shiftY, deformed[b][2]];
    const vc: V3 = [deformed[c][0], deformed[c][1] + shiftY, deformed[c][2]];
    const ha = clamp((deformed[a][1] - minY) / spanY, 0.0, 1.0);
    const hb = clamp((deformed[b][1] - minY) / spanY, 0.0, 1.0);
    const hc = clamp((deformed[c][1] - minY) / spanY, 0.0, 1.0);
    pushFaceTri(verts, inds, va, vb, vc, [ha, creviceAOs[a]], [hb, creviceAOs[b]], [hc, creviceAOs[c]]);
  }
}

function buildIcebergKeelPrism(
  verts: number[],
  inds: number[],
  sides: number,
  rx: number,
  rz: number,
  topY: number,
  peakBoost: number,
  seed: number
): void {
  // Multi-ring vertical profile from deep tapered keel (-1.55) up to fractured top plateau
  const ringYs = [-1.55, -0.96, -0.36, 0.0, 0.36, topY];
  const ringRadScale = [0.24, 0.64, 0.90, 1.02, 0.96, 0.88];
  const rings: V3[][] = [];

  for (let r = 0; r < ringYs.length; r++) {
    const yBase = ringYs[r];
    const rS = ringRadScale[r];
    const ring: V3[] = [];
    for (let i = 0; i < sides; i++) {
      const a = (i / sides) * Math.PI * 2 + (r === 0 ? 0.15 : 0.0);
      const ca = Math.cos(a), sa = Math.sin(a);
      // Horizontal Voronoi/ridged perimeter fracture notches
      const [, vEdge] = voronoi3(ca * 2.1, yBase * 1.4, sa * 2.1, seed);
      const nFrac = fbm3(ca * 2.8, yBase * 2.2, sa * 2.8, seed + 211, 2);
      const notch = 0.78 + clamp(vEdge * 1.2, 0.0, 0.36) + (nFrac - 0.5) * 0.22;
      let y = yBase;
      if (r === ringYs.length - 1) {
        // Slight ridged top undulation / asymmetric crest for Variant 1
        y += (nFrac - 0.45) * 0.18 + Math.max(0, ca * 0.6 + sa * 0.4) * peakBoost;
      } else if (r === 4) {
        y += (nFrac - 0.5) * 0.12;
      }
      ring.push([ca * rx * rS * notch, y, sa * rz * rS * notch]);
    }
    rings.push(ring);
  }

  // Side walls across all vertical tiers (outward CCW)
  for (let r = 0; r < rings.length - 1; r++) {
    const lo = rings[r];
    const hi = rings[r + 1];
    const snowLo = r >= 4 ? 0.35 : 0.0;
    const snowHi = r >= 4 ? 0.90 : 0.0;
    const aoLo = r < 2 ? 0.46 : r === 2 ? 0.58 : 0.72;
    const aoHi = r < 1 ? 0.56 : r < 3 ? 0.74 : 0.94;
    for (let i = 0; i < sides; i++) {
      const j = (i + 1) % sides;
      // Right-handed +Y up outward CCW: lo[i] -> hi[i] -> hi[j], lo[i] -> hi[j] -> lo[j]
      pushFaceTri(verts, inds, lo[i], hi[i], hi[j], [snowLo, aoLo], [snowHi, aoHi], [snowHi, aoHi]);
      pushFaceTri(verts, inds, lo[i], hi[j], lo[j], [snowLo, aoLo], [snowHi, aoHi], [snowLo, aoLo]);
    }
  }

  // Top plateau cap (outward +Y CCW: top[i] -> topC -> top[j])
  const topRing = rings[rings.length - 1];
  const topC: V3 = [
    peakBoost > 0.1 ? 0.14 * rx : 0.0,
    topY + (peakBoost > 0.1 ? peakBoost * 1.12 : 0.06),
    peakBoost > 0.1 ? 0.08 * rz : 0.0,
  ];
  for (let i = 0; i < sides; i++) {
    const j = (i + 1) % sides;
    pushFaceTri(verts, inds, topRing[i], topC, topRing[j], [0.95, 0.94], [1.0, 1.0], [0.95, 0.94]);
  }

  // Submerged tapered keel bottom cap (outward -Y CCW: bot[i] -> bot[j] -> botC)
  const botRing = rings[0];
  const botC: V3 = [0, -1.62, 0];
  for (let i = 0; i < sides; i++) {
    const j = (i + 1) % sides;
    pushFaceTri(verts, inds, botRing[i], botRing[j], botC, [0.0, 0.42], [0.0, 0.42], [0.0, 0.36]);
  }
}

export function createProceduralRockAtlasMeshes(): {
  lod0: PropAtlasMeshData;
  lod1: PropAtlasMeshData;
} {
  const build = (subdiv: number): PropAtlasMeshData => {
    const verts: number[] = [];
    const inds: number[] = [];
    const variantRanges: PropVariantRange[] = [];
    for (let v = 0; v < ROCK_SPECS.length; v++) {
      const firstIndex = inds.length;
      buildRockVariant(verts, inds, ROCK_SPECS[v], subdiv);
      variantRanges.push({ variantId: v, firstIndex, indexCount: inds.length - firstIndex });
    }
    return {
      vertices: new Float32Array(verts),
      indices: new Uint32Array(inds),
      vertexCount: verts.length / 8,
      indexCount: inds.length,
      variantRanges,
    };
  };
  return { lod0: build(2), lod1: build(1) };
}

export function createProceduralIcebergAtlasMeshes(): {
  lod0: PropAtlasMeshData;
  lod1: PropAtlasMeshData;
} {
  const build = (isLod0: boolean): PropAtlasMeshData => {
    const verts: number[] = [];
    const inds: number[] = [];
    const variantRanges: PropVariantRange[] = [];

    // Variant 0: Wide flat-topped tabular prism/disc + deep tapered keel
    const f0 = inds.length;
    buildIcebergKeelPrism(verts, inds, isLod0 ? 14 : 8, 0.84, 0.68, 0.72, 0.04, 7013);
    variantRanges.push({ variantId: 0, firstIndex: f0, indexCount: inds.length - f0 });

    // Variant 1: Fractured ridged disc / asymmetric glacial crest + deep tapered keel
    const f1 = inds.length;
    buildIcebergKeelPrism(verts, inds, isLod0 ? 14 : 8, 0.74, 0.62, 0.44, 0.50, 9127);
    variantRanges.push({ variantId: 1, firstIndex: f1, indexCount: inds.length - f1 });

    return {
      vertices: new Float32Array(verts),
      indices: new Uint32Array(inds),
      vertexCount: verts.length / 8,
      indexCount: inds.length,
      variantRanges,
    };
  };
  return { lod0: build(true), lod1: build(false) };
}
