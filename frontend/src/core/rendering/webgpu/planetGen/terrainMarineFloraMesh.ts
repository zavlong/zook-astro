/**
 * Zook Astro — Procedural Underwater Seaweed & Coral Mesh Atlases
 *
 * Pure CPU geometry builder (zero external assets) emitting 6 distinct marine flora
 * archetypes for GPU-instanced `drawIndexedIndirect` rendering beneath liquid oceans
 * on worlds with active biospheres:
 *   - Variant 0: Giant Swaying Kelp Cluster (6 twisted stalks + alternating fronds; uv.x = 0)
 *   - Variant 1: Seagrass / Bushy Ribbon Seaweed Clump (10 arching blades; uv.x = 0)
 *   - Variant 2: Branching Staghorn Coral (multi-forked antler crown; uv.x = 1)
 *   - Variant 3: Brain / Boulder Mound Coral (ridged fluted dome; uv.x = 1)
 *   - Variant 4: Tiered Table / Plate Coral (3 staggered ruffled plates on stalk; uv.x = 1)
 *   - Variant 5: Tube Sponge / Sea-Fan Coral Cluster (clustered flared tubes; uv.x = 1)
 *
 * Shared vertex layout (`PROP_VERTEX_STRIDE = 32` bytes / 8 floats):
 *   pos.xyz (12 B) | normal.xyz (12 B) | uv.xy (8 B: kind [0=seaweed, 1=coral], height/tipFrac [0..1])
 */

import type { PropAtlasMeshData, PropVariantRange } from './terrainRockIceMesh';

export const MARINE_VARIANT_COUNT = 6;
export const MARINE_MAX_PER_VARIANT = 3072;
export const MARINE_INSTANCE_STRIDE = 32; // 2 × vec4<f32>

type Vec3 = [number, number, number];

class MeshBuilder {
  verts: number[] = [];
  idxs: number[] = [];

  pushVert(pos: Vec3, norm: Vec3, kind: number, frac: number): number {
    const l = Math.hypot(norm[0], norm[1], norm[2]);
    const nx = l > 1e-6 ? norm[0] / l : 0;
    const ny = l > 1e-6 ? norm[1] / l : 1;
    const nz = l > 1e-6 ? norm[2] / l : 0;
    const idx = this.verts.length / 8;
    this.verts.push(pos[0], pos[1], pos[2], nx, ny, nz, kind, Math.max(0, Math.min(1, frac)));
    return idx;
  }

  tri(a: number, b: number, c: number): void {
    this.idxs.push(a, b, c);
  }

  quad(a: number, b: number, c: number, d: number): void {
    this.idxs.push(a, b, c, a, c, d);
  }

  /** Appends a tapered tube along a polyline `pts` with radii `rads`. */
  addTube(pts: Vec3[], rads: number[], sides: number, kind: number, fracs: number[], capTop = true): void {
    const rings: number[][] = [];
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      const prev = pts[Math.max(0, i - 1)];
      const next = pts[Math.min(pts.length - 1, i + 1)];
      let tx = next[0] - prev[0];
      let ty = next[1] - prev[1];
      let tz = next[2] - prev[2];
      const tl = Math.hypot(tx, ty, tz) || 1;
      tx /= tl; ty /= tl; tz /= tl;

      // Stable orthonormal basis around tangent
      const refX = Math.abs(ty) > 0.9 ? 1 : 0;
      const refY = Math.abs(ty) > 0.9 ? 0 : 1;
      let bx = ty * 0 - tz * refY;
      let by = tz * refX - tx * 0;
      let bz = tx * refY - ty * refX;
      const bl = Math.hypot(bx, by, bz) || 1;
      bx /= bl; by /= bl; bz /= bl;
      const cx = ty * bz - tz * by;
      const cy = tz * bx - tx * bz;
      const cz = tx * by - ty * bx;

      const r = rads[i];
      const ring: number[] = [];
      for (let s = 0; s < sides; s++) {
        const ang = (s / sides) * Math.PI * 2;
        const ca = Math.cos(ang);
        const sa = Math.sin(ang);
        const nx = bx * ca + cx * sa;
        const ny = by * ca + cy * sa;
        const nz = bz * ca + cz * sa;
        ring.push(this.pushVert([p[0] + nx * r, p[1] + ny * r, p[2] + nz * r], [nx, ny, nz], kind, fracs[i]));
      }
      rings.push(ring);
    }

    for (let i = 0; i < rings.length - 1; i++) {
      const r0 = rings[i];
      const r1 = rings[i + 1];
      for (let s = 0; s < sides; s++) {
        const sn = (s + 1) % sides;
        this.quad(r0[s], r0[sn], r1[sn], r1[s]);
      }
    }
    if (capTop && rings.length > 0) {
      const lastP = pts[pts.length - 1];
      const prevP = pts[Math.max(0, pts.length - 2)];
      const tipN: Vec3 = [lastP[0] - prevP[0], lastP[1] - prevP[1], lastP[2] - prevP[2]];
      const topIdx = this.pushVert(
        [lastP[0], lastP[1] + rads[rads.length - 1] * 0.25, lastP[2]],
        tipN,
        kind,
        fracs[fracs.length - 1]
      );
      const lastR = rings[rings.length - 1];
      for (let s = 0; s < sides; s++) {
        this.tri(lastR[s], lastR[(s + 1) % sides], topIdx);
      }
    }
  }

  /** Appends an undulating flat ribbon blade (for kelp fronds and seagrass). */
  addBlade(
    base: Vec3,
    yaw: number,
    height: number,
    lean: number,
    widthBase: number,
    widthMid: number,
    segs: number,
    twist: number,
    kind: number,
    baseFrac: number,
    tipFrac: number
  ): void {
    const dx = Math.cos(yaw);
    const dz = Math.sin(yaw);
    const leftPairs: Array<[number, number]> = [];
    for (let i = 0; i <= segs; i++) {
      const t = i / segs;
      const arch = lean * t * t;
      const wave = Math.sin(t * Math.PI * 2.2) * widthMid * 0.28 * t;
      const cx = base[0] + dx * arch;
      const cy = base[1] + height * t - lean * 0.22 * t * t * t;
      const cz = base[2] + dz * arch;
      const w =
        t < 0.35
          ? widthBase + (widthMid - widthBase) * (t / 0.35)
          : widthMid * Math.max(0.06, 1 - (t - 0.35) / 0.65);
      const tw = yaw + Math.PI * 0.5 + twist * t;
      const sx = Math.cos(tw);
      const sz = Math.sin(tw);
      const nx = -dx * 0.35 + sx * 0.15;
      const ny = 0.85;
      const nz = -dz * 0.35 + sz * 0.15;
      const f = baseFrac + (tipFrac - baseFrac) * t;
      const l = this.pushVert([cx - sx * w + dx * wave, cy, cz - sz * w + dz * wave], [nx, ny, nz], kind, f);
      const r = this.pushVert([cx + sx * w - dx * wave, cy, cz + sz * w - dz * wave], [nx, ny, nz], kind, f);
      leftPairs.push([l, r]);
    }
    for (let i = 0; i < segs; i++) {
      this.quad(leftPairs[i][0], leftPairs[i][1], leftPairs[i + 1][1], leftPairs[i + 1][0]);
    }
  }
}

function detRand(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** Variant 0: Giant Swaying Kelp Cluster (uv.x = 0) */
function buildGiantKelp(b: MeshBuilder, hi: boolean): void {
  const rng = detRand(1013);
  const stalks = hi ? 6 : 4;
  const segs = hi ? 9 : 5;
  const sides = hi ? 5 : 4;
  for (let s = 0; s < stalks; s++) {
    const ang = (s / stalks) * Math.PI * 2 + rng() * 0.45;
    const dist = 0.04 + rng() * 0.13;
    const ox = Math.cos(ang) * dist;
    const oz = Math.sin(ang) * dist;
    const h = 0.68 + rng() * 0.32;
    const pts: Vec3[] = [];
    const rads: number[] = [];
    const fracs: number[] = [];
    for (let i = 0; i <= segs; i++) {
      const t = i / segs;
      const sw = Math.sin(t * 4.5 + s * 1.7) * 0.045 * t;
      const cw = Math.cos(t * 3.8 + s * 2.1) * 0.035 * t;
      pts.push([ox + sw, t * h, oz + cw]);
      rads.push(0.018 * (1 - t * 0.55));
      fracs.push(t);
    }
    b.addTube(pts, rads, sides, 0, fracs, false);

    // Alternating lateral kelp fronds
    const fronds = hi ? 5 : 3;
    for (let f = 0; f < fronds; f++) {
      const fi = Math.max(1, Math.min(segs, Math.floor(((f + 0.8) / (fronds + 0.6)) * segs)));
      const anchor = pts[fi];
      const fYaw = ang + (f % 2 === 0 ? 1.1 : -1.1) + (rng() - 0.5) * 0.7;
      b.addBlade(anchor, fYaw, 0.16 + rng() * 0.08, 0.15 + rng() * 0.08, 0.024, 0.058, hi ? 4 : 2, 0.9, 0, fracs[fi], Math.min(1, fracs[fi] + 0.18));
    }
  }
}

/** Variant 1: Seagrass / Bushy Ribbon Seaweed Clump (uv.x = 0) */
function buildSeagrassClump(b: MeshBuilder, hi: boolean): void {
  const rng = detRand(2027);
  const blades = hi ? 12 : 7;
  const segs = hi ? 5 : 3;
  for (let i = 0; i < blades; i++) {
    const ang = (i / blades) * Math.PI * 2 + (rng() - 0.5) * 0.4;
    const dist = rng() * 0.18;
    const h = 0.52 + rng() * 0.48;
    const lean = 0.18 + rng() * 0.24;
    b.addBlade(
      [Math.cos(ang) * dist, 0, Math.sin(ang) * dist],
      ang,
      h,
      lean,
      0.042,
      0.055 + rng() * 0.025,
      segs,
      (rng() - 0.5) * 1.4,
      0,
      0,
      1
    );
  }
}

/** Variant 2: Branching Staghorn Coral (uv.x = 1) */
function buildStaghornCoral(b: MeshBuilder, hi: boolean): void {
  const rng = detRand(3037);
  const sides = hi ? 6 : 4;
  const maxDepth = hi ? 2 : 1;

  const branch = (p0: Vec3, dir: Vec3, len: number, r0: number, f0: number, depth: number): void => {
    const p1: Vec3 = [p0[0] + dir[0] * len * 0.5, p0[1] + dir[1] * len * 0.5, p0[2] + dir[2] * len * 0.5];
    const p2: Vec3 = [p0[0] + dir[0] * len, p0[1] + dir[1] * len, p0[2] + dir[2] * len];
    const r1 = r0 * 0.72;
    const f1 = Math.min(1, f0 + 0.34);
    b.addTube([p0, p1, p2], [r0, (r0 + r1) * 0.55, r1], sides, 1, [f0, (f0 + f1) * 0.5, f1], depth === maxDepth);
    if (depth >= maxDepth) return;
    const forks = depth === 0 ? (hi ? 4 : 3) : 2;
    for (let i = 0; i < forks; i++) {
      const az = (i / forks) * Math.PI * 2 + rng() * 0.75 + depth * 0.9;
      const spread = 0.42 + rng() * 0.34;
      const ndx = dir[0] * 0.55 + Math.cos(az) * spread;
      const ndy = Math.max(0.32, dir[1] * 0.78 + 0.25);
      const ndz = dir[2] * 0.55 + Math.sin(az) * spread;
      const dl = Math.hypot(ndx, ndy, ndz) || 1;
      branch(p2, [ndx / dl, ndy / dl, ndz / dl], len * (0.66 + rng() * 0.16), r1, f1, depth + 1);
    }
  };
  branch([0, 0, 0], [0, 1, 0], 0.34, 0.085, 0.0, 0);
}

/** Variant 3: Brain / Boulder Mound Coral (uv.x = 1) */
function buildBrainCoral(b: MeshBuilder, hi: boolean): void {
  const latSteps = hi ? 8 : 5;
  const lonSteps = hi ? 16 : 10;
  const rings: number[][] = [];
  for (let iy = 0; iy <= latSteps; iy++) {
    const v = iy / latSteps;
    const phi = v * Math.PI * 0.58; // slightly wider-than-tall mound
    const ring: number[] = [];
    for (let ix = 0; ix < lonSteps; ix++) {
      const theta = (ix / lonSteps) * Math.PI * 2;
      const sx = Math.sin(phi) * Math.cos(theta);
      const sy = Math.cos(phi);
      const sz = Math.sin(phi) * Math.sin(theta);
      const furrow = 1.0 + Math.sin(sx * 11.5 + sz * 7.2) * Math.cos(sz * 10.5 - sy * 6.0) * 0.09;
      const lump = 1.0 + Math.sin(theta * 3.0 + v * 2.5) * 0.06;
      const rad = 0.52 * furrow * lump;
      ring.push(
        b.pushVert(
          [sx * rad, Math.max(0, sy * 0.44 * furrow + 0.08), sz * rad],
          [sx, sy * 1.15, sz],
          1,
          Math.max(0, Math.min(1, sy))
        )
      );
    }
    rings.push(ring);
  }
  for (let iy = 0; iy < latSteps; iy++) {
    for (let ix = 0; ix < lonSteps; ix++) {
      const ixn = (ix + 1) % lonSteps;
      b.quad(rings[iy][ix], rings[iy + 1][ix], rings[iy + 1][ixn], rings[iy][ixn]);
    }
  }
}

/** Variant 4: Tiered Table / Plate Coral (uv.x = 1) */
function buildTableCoral(b: MeshBuilder, hi: boolean): void {
  const segs = hi ? 18 : 10;
  const tiers: Array<[number, number, number, number]> = hi
    ? [
        [0, 0.28, 0, 0.42],
        [0.14, 0.50, -0.09, 0.56],
        [-0.10, 0.72, 0.08, 0.36],
      ]
    : [
        [0, 0.34, 0, 0.46],
        [0.12, 0.62, -0.06, 0.52],
      ];

  b.addTube([[0, 0, 0], [0, 0.45, 0], [0.02, 0.72, 0.01]], [0.11, 0.075, 0.055], hi ? 6 : 4, 1, [0, 0.45, 0.7], false);

  for (let ti = 0; ti < tiers.length; ti++) {
    const [ox, oy, oz, rad] = tiers[ti];
    const centerTop = b.pushVert([ox, oy + 0.03, oz], [0, 1, 0], 1, 0.35 + ti * 0.12);
    const centerBot = b.pushVert([ox, oy - 0.035, oz], [0, -1, 0], 1, 0.2 + ti * 0.1);
    const rimTop: number[] = [];
    const rimBot: number[] = [];
    for (let i = 0; i < segs; i++) {
      const a = (i / segs) * Math.PI * 2;
      const ruffle = 1.0 + Math.sin(a * 7.0 + ti * 2.1) * 0.11 + Math.cos(a * 11.0) * 0.04;
      const r = rad * ruffle;
      const lift = Math.sin(a * 5.0 + ti) * 0.028 + 0.04;
      const x = ox + Math.cos(a) * r;
      const z = oz + Math.sin(a) * r;
      rimTop.push(b.pushVert([x, oy + lift, z], [Math.cos(a) * 0.25, 0.96, Math.sin(a) * 0.25], 1, 1.0));
      rimBot.push(b.pushVert([x, oy + lift - 0.045, z], [Math.cos(a) * 0.35, -0.92, Math.sin(a) * 0.35], 1, 0.55));
    }
    for (let i = 0; i < segs; i++) {
      const n = (i + 1) % segs;
      b.tri(centerTop, rimTop[n], rimTop[i]);
      b.tri(centerBot, rimBot[i], rimBot[n]);
      b.quad(rimTop[i], rimTop[n], rimBot[n], rimBot[i]);
    }
  }
}

/** Variant 5: Tube Sponge / Sea-Fan Coral Cluster (uv.x = 1) */
function buildTubeCoralCluster(b: MeshBuilder, hi: boolean): void {
  const rng = detRand(5059);
  const tubes = hi ? 6 : 4;
  const sides = hi ? 8 : 5;
  for (let i = 0; i < tubes; i++) {
    const a = (i / tubes) * Math.PI * 2 + rng() * 0.5;
    const d = 0.06 + rng() * 0.13;
    const ox = Math.cos(a) * d;
    const oz = Math.sin(a) * d;
    const h = 0.48 + rng() * 0.52;
    const lean = 0.14 + rng() * 0.12;
    const dx = Math.cos(a) * lean;
    const dz = Math.sin(a) * lean;
    const pts: Vec3[] = [
      [ox, 0, oz],
      [ox + dx * 0.4, h * 0.45, oz + dz * 0.4],
      [ox + dx * 0.85, h * 0.82, oz + dz * 0.85],
      [ox + dx, h, oz + dz],
    ];
    const r = 0.065 + rng() * 0.025;
    b.addTube(pts, [r * 0.72, r * 0.92, r * 1.12, r * 1.28], sides, 1, [0.0, 0.4, 0.82, 1.0], false);
    // Flared hollow rim lip closing slightly inward for realistic sponge pore silhouette
    const last = pts[pts.length - 1];
    const poreCenter = b.pushVert([last[0], last[1] - 0.06, last[2]], [0, 1, 0], 1, 0.3);
    const ringIdxStart = b.verts.length / 8 - sides;
    for (let s = 0; s < sides; s++) {
      b.tri(ringIdxStart + s, ringIdxStart + ((s + 1) % sides), poreCenter);
    }
  }
}

function buildLod(hi: boolean): PropAtlasMeshData {
  const b = new MeshBuilder();
  const builders = [
    buildGiantKelp,
    buildSeagrassClump,
    buildStaghornCoral,
    buildBrainCoral,
    buildTableCoral,
    buildTubeCoralCluster,
  ];
  const variantRanges: PropVariantRange[] = [];
  for (let v = 0; v < MARINE_VARIANT_COUNT; v++) {
    const firstIndex = b.idxs.length;
    builders[v](b, hi);
    variantRanges.push({ variantId: v, firstIndex, indexCount: b.idxs.length - firstIndex });
  }
  return {
    vertices: new Float32Array(b.verts),
    indices: new Uint32Array(b.idxs),
    vertexCount: b.verts.length / 8,
    indexCount: b.idxs.length,
    variantRanges,
  };
}

export function createProceduralMarineFloraAtlasMeshes(): {
  lod0: PropAtlasMeshData;
  lod1: PropAtlasMeshData;
} {
  return { lod0: buildLod(true), lod1: buildLod(false) };
}
