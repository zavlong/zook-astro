/**
 * Zook Astro — Procedural Rock & Fractured Iceberg Mesh Atlases
 *
 * Pure CPU geometry builder (zero external assets) emitting closed outward-CCW
 * meshes for GPU-instanced `drawIndexedIndirect` rendering:
 *   - Rocks: 4 subdivided icosphere variants (LOD0 subdiv 4, LOD1 subdiv 2)
 *     deformed with smooth oblique cleave planes + 3D Voronoi/fBm noise, shared
 *     indexed smooth vertex normals, and flattened bottoms anchored 15–25% into ground.
 *   - Icebergs: 4 sculpted subdivided icosphere variants (LOD0 subdiv 4, LOD1 subdiv 2)
 *     with smooth-min beveled glacial cleave planes, waterline erosion notches,
 *     deep tapered keels (`y ≈ -1.55`), and shared indexed smooth vertex normals.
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
export const ICEBERG_VARIANT_COUNT = 4;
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

function smoothMin(a: number, b: number, k: number): number {
  const h = Math.max(k - Math.abs(a - b), 0.0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / (edge1 - edge0), 0.0, 1.0);
  return t * t * (3.0 - 2.0 * t);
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

function smin(a: number, b: number, k: number): number {
  const h = clamp(0.5 + (0.5 * (b - a)) / k, 0.0, 1.0);
  return b * (1.0 - h) + a * h - k * h * (1.0 - h);
}

function buildRockVariant(verts: number[], inds: number[], spec: RockSpec, subdiv: number): void {
  const { positions, triangles } = buildIcosphere(subdiv);
  const vCount = positions.length;
  const deformed: V3[] = new Array(vCount);
  const creaseAOs: number[] = new Array(vCount);
  let minY = Infinity, maxY = -Infinity;

  // Intersect oblique geological fracture planes with smooth polynomial bevels (zero sharp dark facets)
  const cuts: Array<[number, number, number, number]> = [];
  for (let c = 0; c < 7; c++) {
    const a = c * 2.39996 + spec.seed * 0.137;
    const hHash = hash3(c, spec.seed, 17, 503);
    const tilt = 0.10 + hHash * 0.72;
    const side = Math.sqrt(1 - tilt * tilt);
    const dist = 0.67 + hash3(c, spec.seed, 31, 911) * 0.26;
    cuts.push([side * Math.cos(a), tilt, side * Math.sin(a), dist]);
  }
  cuts.push([0.14, 0.94, -0.15, 0.76 + hash3(7, spec.seed, 13, 733) * 0.14]);

  for (let i = 0; i < vCount; i++) {
    const p = positions[i];
    let s = 1.0;
    let planeEdge = 0.0;
    for (let c = 0; c < cuts.length; c++) {
      const cut = cuts[c];
      const d = p[0] * cut[0] + p[1] * cut[1] + p[2] * cut[2];
      if (d > 1e-4) {
        const hit = cut[3] / d;
        const prox = clamp(1.0 - Math.abs(s - hit) * 6.5, 0.0, 1.0);
        planeEdge = Math.max(planeEdge, prox);
        s = smin(s, hit, 0.095);
      }
    }
    const [f1, edge] = voronoi3(p[0] * spec.vorFreq, p[1] * spec.vorFreq, p[2] * spec.vorFreq, spec.seed);
    const nFbm = fbm3(p[0] * spec.fbmFreq, p[1] * spec.fbmFreq, p[2] * spec.fbmFreq, spec.seed + 503, 3);
    const nFine = fbm3(p[0] * 7.2, p[1] * 6.4, p[2] * 7.2, spec.seed + 1301, 2) - 0.5;
    const ridge = clamp(1.0 - edge * 1.45, 0.0, 1.0);
    const strata = Math.sin(p[1] * 12.0 + nFbm * 3.8) * 0.022;
    const r = s * (0.94 + (nFbm - 0.5) * spec.fbmAmp * 1.35 + strata + nFine * 0.036) - ridge * spec.ridgeAmp * 0.42 - f1 * 0.04;
    const x = p[0] * r * spec.scale[0];
    let y = p[1] * r * spec.scale[1];
    const z = p[2] * r * spec.scale[2];
    if (y < -0.16) y = -0.16 + (y + 0.16) * 0.44;
    if (y < -0.50) y = -0.50 + (y + 0.50) * 0.22;
    deformed[i] = [x, y, z];
    creaseAOs[i] = clamp(1.0 - ridge * 0.42 - (1.0 - planeEdge) * 0.10, 0.44, 1.0);
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }

  // Smooth area-weighted vertex normals across shared indexed vertices (zero flat polygon facets!)
  const nAccum = new Float32Array(vCount * 3);
  for (const [a, b, c] of triangles) {
    const fn = cross3(sub3(deformed[b], deformed[a]), sub3(deformed[c], deformed[a]));
    nAccum[a * 3] += fn[0]; nAccum[a * 3 + 1] += fn[1]; nAccum[a * 3 + 2] += fn[2];
    nAccum[b * 3] += fn[0]; nAccum[b * 3 + 1] += fn[1]; nAccum[b * 3 + 2] += fn[2];
    nAccum[c * 3] += fn[0]; nAccum[c * 3 + 1] += fn[1]; nAccum[c * 3 + 2] += fn[2];
  }

  const baseVert = verts.length / 8;
  const spanY = Math.max(0.25, maxY - minY);
  const shiftY = -0.28 - minY;
  for (let i = 0; i < vCount; i++) {
    const d = deformed[i];
    const n = norm3([nAccum[i * 3], nAccum[i * 3 + 1], nAccum[i * 3 + 2]]);
    const h01 = clamp((d[1] - minY) / spanY, 0.0, 1.0);
    verts.push(d[0], d[1] + shiftY, d[2], n[0], n[1], n[2], h01, creaseAOs[i]);
  }
  for (const [a, b, c] of triangles) {
    inds.push(baseVert + a, baseVert + b, baseVert + c);
  }
}

interface IcebergSpec {
  seed: number;
  rx: number;
  rz: number;
  topY: number;
  keelY: number;
  cleaveCount: number;
  notchAmp: number;
  mode: 'tabular' | 'crest' | 'terraced' | 'twin';
}

const ICEBERG_SPECS: ReadonlyArray<IcebergSpec> = [
  // 0: Wide tabular glacial plateau with wind-carved snow top & beveled shoulders
  { seed: 7013, rx: 0.94, rz: 0.78, topY: 0.78, keelY: -1.52, cleaveCount: 7, notchAmp: 0.11, mode: 'tabular' },
  // 1: Asymmetric glacial crest / sweeping ridge spire
  { seed: 9127, rx: 0.80, rz: 0.66, topY: 0.98, keelY: -1.56, cleaveCount: 6, notchAmp: 0.14, mode: 'crest' },
  // 2: Terraced weathered dome / sculpted saddle shelf
  { seed: 11251, rx: 0.86, rz: 0.74, topY: 0.88, keelY: -1.50, cleaveCount: 7, notchAmp: 0.13, mode: 'terraced' },
  // 3: Twin-peak fjord berg with smooth snow saddle between crests
  { seed: 13417, rx: 0.92, rz: 0.72, topY: 0.94, keelY: -1.58, cleaveCount: 8, notchAmp: 0.12, mode: 'twin' },
];

function buildIcebergVariant(verts: number[], inds: number[], spec: IcebergSpec, subdiv: number): void {
  const { positions, triangles } = buildIcosphere(subdiv);
  const vCount = positions.length;
  const deformed: V3[] = new Array(vCount);
  const creaseAOs: number[] = new Array(vCount);

  // Build beveled oblique glacial cleave planes blended with smoothMin so shoulders stay soft
  const cuts: Array<[number, number, number, number]> = [];
  for (let c = 0; c < spec.cleaveCount; c++) {
    const a = c * 2.39996 + spec.seed * 0.113;
    const tilt = (hash3(c, spec.seed, 19, 607) - 0.18) * 0.56;
    const side = Math.sqrt(Math.max(0.05, 1.0 - tilt * tilt));
    const dist = 0.72 + hash3(c, spec.seed, 37, 859) * 0.20;
    cuts.push([side * Math.cos(a), tilt * 0.65, side * Math.sin(a), dist]);
  }

  for (let i = 0; i < vCount; i++) {
    const p = positions[i];
    // Horizontal radial profile shaped by smooth-min cleave planes + Voronoi/fBm erosion
    let s = 1.08;
    let planeProximity = 0.0;
    for (let c = 0; c < cuts.length; c++) {
      const cut = cuts[c];
      const d = p[0] * cut[0] + p[1] * cut[1] + p[2] * cut[2];
      if (d > 1e-4) {
        const hit = cut[3] / d;
        const diff = Math.abs(s - hit);
        if (diff < 0.22) {
          planeProximity = Math.max(planeProximity, 1.0 - diff / 0.22);
        }
        s = smoothMin(s, hit, 0.20);
      }
    }
    s = clamp(s, 0.58, 1.06);

    const [f1, edge] = voronoi3(p[0] * 1.9, p[1] * 1.5, p[2] * 1.9, spec.seed);
    const nBroad = fbm3(p[0] * 1.85, p[1] * 1.6, p[2] * 1.85, spec.seed + 211, 3);
    const nFine = fbm3(p[0] * 4.4, p[1] * 3.8, p[2] * 4.4, spec.seed + 577, 2) - 0.5;
    const glacialShelf = Math.sin(p[1] * 9.5 + nBroad * 3.2) * 0.025;
    const ridgeCrease = clamp(1.0 - edge * 1.5, 0.0, 1.0);

    // Map sphere latitude smoothly to underwater keel (-1.55) .. above-water sculpt (+topY)
    let x = p[0];
    let z = p[2];
    let y: number;
    let radScale: number;

    if (p[1] >= 0.0) {
      const hFrac = p[1]; // 0 at waterline .. 1 at top pole
      // Full shoulders near waterline, gently tapering at top edge
      if (spec.mode === 'tabular') {
        const shoulder = Math.pow(hFrac, 0.56);
        const undul = (nBroad - 0.5) * 0.14 + nFine * 0.04;
        y = spec.topY * (shoulder * 0.86 + hFrac * 0.14) + undul * smoothstep(0.15, 0.75, hFrac);
        radScale = 1.0 - 0.14 * smoothstep(0.55, 1.0, hFrac);
      } else if (spec.mode === 'crest') {
        const ridgeDir = clamp(p[0] * 0.65 + p[2] * 0.45 + 0.35, 0.0, 1.2);
        const peakShape = Math.pow(hFrac, 0.72) * (0.62 + ridgeDir * 0.46);
        y = spec.topY * peakShape + (nBroad - 0.48) * 0.15 + nFine * 0.04;
        radScale = 1.0 - 0.28 * smoothstep(0.38, 1.0, hFrac);
      } else if (spec.mode === 'terraced') {
        const stepBias = Math.sin(hFrac * Math.PI * 2.0) * 0.055;
        y = spec.topY * (Math.pow(hFrac, 0.62) + stepBias) + (nBroad - 0.5) * 0.13 + nFine * 0.035;
        radScale = 1.0 - 0.22 * smoothstep(0.45, 1.0, hFrac);
      } else {
        // Twin-peak fjord berg with smooth central snow saddle
        const lobeA = Math.exp(-Math.pow((p[0] + 0.44) * 2.1, 2) - Math.pow((p[2] - 0.12) * 2.1, 2));
        const lobeB = Math.exp(-Math.pow((p[0] - 0.46) * 2.0, 2) - Math.pow((p[2] + 0.18) * 2.0, 2));
        const saddleBoost = 0.58 + (lobeA * 0.46 + lobeB * 0.38);
        y = spec.topY * Math.pow(hFrac, 0.66) * saddleBoost + (nBroad - 0.5) * 0.12 + nFine * 0.04;
        radScale = 1.0 - 0.20 * smoothstep(0.42, 1.0, hFrac);
      }
      // Subtle waterline wave-erosion undercut just above y=0
      const waveNotch = Math.exp(-Math.pow((y - 0.04) / 0.12, 2)) * 0.085;
      radScale *= 1.0 - waveNotch;
    } else {
      const kFrac = -p[1]; // 0 at waterline .. 1 at keel tip
      y = spec.keelY * Math.pow(kFrac, 0.88) + (nBroad - 0.5) * 0.10 * (1.0 - kFrac * 0.5);
      // Taper gracefully below water to a deep submerged keel
      const keelTaper = 1.0 - 0.72 * Math.pow(kFrac, 1.25);
      const subNotch = Math.exp(-Math.pow((y + 0.05) / 0.16, 2)) * 0.07;
      radScale = keelTaper * (1.0 - subNotch);
    }

    const erosion = (nBroad - 0.5) * spec.notchAmp * 1.45 - ridgeCrease * spec.notchAmp * 0.45 + glacialShelf + nFine * 0.04 - f1 * 0.025;
    const totalR = s * radScale * (0.94 + erosion);
    // Keep horizontal footprint natural while preserving full radius at equator
    x = x * spec.rx * totalR / Math.max(0.42, Math.hypot(p[0], p[2]) * 0.42 + 0.58);
    z = z * spec.rz * totalR / Math.max(0.42, Math.hypot(p[0], p[2]) * 0.42 + 0.58);

    deformed[i] = [x, y, z];
    const waterAO = 1.0 - Math.exp(-Math.pow(y / 0.22, 2)) * 0.18;
    const keelAO = y < 0 ? 0.52 + 0.48 * clamp(1.0 + y / Math.abs(spec.keelY), 0.0, 1.0) : 1.0;
    creaseAOs[i] = clamp(waterAO * keelAO * (1.0 - ridgeCrease * 0.24 - planeProximity * 0.08), 0.38, 1.0);
  }

  // Shared indexed smooth area-weighted vertex normals (zero hard flat facets)
  const nAccum = new Float32Array(vCount * 3);
  for (const [a, b, c] of triangles) {
    const fn = cross3(sub3(deformed[b], deformed[a]), sub3(deformed[c], deformed[a]));
    nAccum[a * 3] += fn[0]; nAccum[a * 3 + 1] += fn[1]; nAccum[a * 3 + 2] += fn[2];
    nAccum[b * 3] += fn[0]; nAccum[b * 3 + 1] += fn[1]; nAccum[b * 3 + 2] += fn[2];
    nAccum[c * 3] += fn[0]; nAccum[c * 3 + 1] += fn[1]; nAccum[c * 3 + 2] += fn[2];
  }

  const baseVert = verts.length / 8;
  for (let i = 0; i < vCount; i++) {
    const d = deformed[i];
    const n = norm3([nAccum[i * 3], nAccum[i * 3 + 1], nAccum[i * 3 + 2]]);
    // Smooth snow-cap mask on upper facing surfaces well above waterline
    const snowMask = clamp(smoothstep(0.42, 0.80, n[1]) * smoothstep(0.08, 0.36, d[1]), 0.0, 1.0);
    verts.push(d[0], d[1], d[2], n[0], n[1], n[2], snowMask, creaseAOs[i]);
  }
  for (const [a, b, c] of triangles) {
    inds.push(baseVert + a, baseVert + b, baseVert + c);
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
  return { lod0: build(4), lod1: build(3) };
}

export function createProceduralIcebergAtlasMeshes(): {
  lod0: PropAtlasMeshData;
  lod1: PropAtlasMeshData;
} {
  const build = (subdiv: number): PropAtlasMeshData => {
    const verts: number[] = [];
    const inds: number[] = [];
    const variantRanges: PropVariantRange[] = [];
    for (let v = 0; v < ICEBERG_SPECS.length; v++) {
      const firstIndex = inds.length;
      buildIcebergVariant(verts, inds, ICEBERG_SPECS[v], subdiv);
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
  return { lod0: build(4), lod1: build(3) };
}
