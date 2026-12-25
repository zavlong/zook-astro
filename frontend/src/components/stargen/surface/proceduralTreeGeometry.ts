/**
 * proceduralTreeGeometry.ts
 * 3D low-poly geometric facet constructors for procedural trees.
 */

import { hash2 } from './terrainNoise';

export type TreeStyle = 'broadleaf' | 'conifer' | 'mangrove';

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface TreeFacet3D {
  v0: Vec3;
  v1: Vec3;
  v2: Vec3;
  nx: number;
  ny: number;
  nz: number;
  type: 'trunk' | 'foliage' | 'foliage_top' | 'underside' | 'root';
  tintOffset: number;
}

export interface ProceduralTree {
  x: number;
  z: number;
  y: number;
  height: number;
  radius: number;
  style: TreeStyle;
  foliageRgb: [number, number, number];
  foliageHighlightRgb: [number, number, number];
  foliageShadowRgb: [number, number, number];
  barkRgb: [number, number, number];
  seed: number;
  facets: TreeFacet3D[];
  shadowPoly: Vec3[];
}

export interface ProjectedPoint {
  sx: number;
  sy: number;
  persp: number;
  depth: number;
}

export interface TreeLightingParams {
  lx: number;
  ly: number;
  lz: number;
  isNight: boolean;
  isSunset: boolean;
  verticalExag: number;
}

function computeNormal(v0: Vec3, v1: Vec3, v2: Vec3): Vec3 {
  const ax = v1.x - v0.x;
  const ay = v1.y - v0.y;
  const az = v1.z - v0.z;
  const bx = v2.x - v0.x;
  const by = v2.y - v0.y;
  const bz = v2.z - v0.z;
  const nx = ay * bz - az * by;
  const ny = az * bx - ax * bz;
  const nz = ax * by - ay * bx;
  const len = Math.hypot(nx, ny, nz) || 1;
  return { x: nx / len, y: ny / len, z: nz / len };
}

export function build3DTrunkFacets(
  cx: number,
  baseY: number,
  cz: number,
  trunkH: number,
  trunkR: number,
  seed: number
): TreeFacet3D[] {
  const facets: TreeFacet3D[] = [];
  const S = 5;
  const rBase = trunkR;
  const rTop = trunkR * 0.62;
  const topY = baseY + trunkH;

  const baseVerts: Vec3[] = [];
  const topVerts: Vec3[] = [];

  for (let i = 0; i < S; i++) {
    const ang = (i / S) * Math.PI * 2;
    const jAng = (hash2(i, 7, seed) - 0.5) * 0.15;
    const a = ang + jAng;
    baseVerts.push({
      x: cx + Math.cos(a) * rBase,
      y: baseY,
      z: cz + Math.sin(a) * rBase,
    });
    topVerts.push({
      x: cx + Math.cos(a) * rTop,
      y: topY,
      z: cz + Math.sin(a) * rTop,
    });
  }

  for (let i = 0; i < S; i++) {
    const next = (i + 1) % S;
    const b0 = baseVerts[i];
    const b1 = baseVerts[next];
    const t0 = topVerts[i];
    const t1 = topVerts[next];

    const n1 = computeNormal(b0, b1, t0);
    const n2 = computeNormal(b1, t1, t0);
    const tint = (hash2(i, 23, seed) - 0.5) * 0.12;

    facets.push({ v0: b0, v1: b1, v2: t0, nx: n1.x, ny: n1.y, nz: n1.z, type: 'trunk', tintOffset: tint });
    facets.push({ v0: b1, v1: t1, v2: t0, nx: n2.x, ny: n2.y, nz: n2.z, type: 'trunk', tintOffset: tint });
  }

  for (let r = 0; r < 3; r++) {
    const rootAng = (r / 3) * Math.PI * 2 + hash2(r, 9, seed) * 0.4;
    const rootOut = rBase * 1.75;
    const rTip: Vec3 = { x: cx + Math.cos(rootAng) * rootOut, y: baseY - 0.001, z: cz + Math.sin(rootAng) * rootOut };
    const rSide1: Vec3 = { x: cx + Math.cos(rootAng + 0.4) * rBase, y: baseY + trunkH * 0.25, z: cz + Math.sin(rootAng + 0.4) * rBase };
    const rSide2: Vec3 = { x: cx + Math.cos(rootAng - 0.4) * rBase, y: baseY + trunkH * 0.25, z: cz + Math.sin(rootAng - 0.4) * rBase };
    const rn = computeNormal(rTip, rSide1, rSide2);
    facets.push({ v0: rTip, v1: rSide1, v2: rSide2, nx: rn.x, ny: rn.y, nz: rn.z, type: 'root', tintOffset: -0.05 });
  }

  return facets;
}

export function build3DFoliageLobe(
  cx: number,
  cy: number,
  cz: number,
  rx: number,
  ry: number,
  rz: number,
  seed: number
): TreeFacet3D[] {
  const facets: TreeFacet3D[] = [];
  const S = 6;
  const topPole: Vec3 = { x: cx, y: cy + ry, z: cz };
  const btmPole: Vec3 = { x: cx, y: cy - ry * 0.85, z: cz };

  const ringTop: Vec3[] = [];
  const ringBtm: Vec3[] = [];

  for (let i = 0; i < S; i++) {
    const a = (i / S) * Math.PI * 2 + (hash2(i, 11, seed) - 0.5) * 0.25;
    const jR1 = 0.88 + hash2(i, 13, seed) * 0.24;
    const jR2 = 0.84 + hash2(i, 17, seed) * 0.24;

    ringTop.push({ x: cx + Math.cos(a) * rx * jR1, y: cy + ry * 0.38, z: cz + Math.sin(a) * rz * jR1 });
    ringBtm.push({ x: cx + Math.cos(a + 0.25) * rx * jR2, y: cy - ry * 0.38, z: cz + Math.sin(a + 0.25) * rz * jR2 });
  }

  for (let i = 0; i < S; i++) {
    const next = (i + 1) % S;
    const v0 = topPole;
    const v1 = ringTop[i];
    const v2 = ringTop[next];
    const norm = computeNormal(v0, v1, v2);
    const tint = (hash2(i, 31, seed) - 0.5) * 0.16;
    facets.push({ v0, v1, v2, nx: norm.x, ny: norm.y, nz: norm.z, type: 'foliage_top', tintOffset: tint });
  }

  for (let i = 0; i < S; i++) {
    const next = (i + 1) % S;
    const t0 = ringTop[i];
    const t1 = ringTop[next];
    const b0 = ringBtm[i];
    const b1 = ringBtm[next];
    const n1 = computeNormal(t0, b0, t1);
    const n2 = computeNormal(t1, b0, b1);
    const tint = (hash2(i, 43, seed) - 0.5) * 0.14;
    facets.push({ v0: t0, v1: b0, v2: t1, nx: n1.x, ny: n1.y, nz: n1.z, type: 'foliage', tintOffset: tint });
    facets.push({ v0: t1, v1: b0, v2: b1, nx: n2.x, ny: n2.y, nz: n2.z, type: 'foliage', tintOffset: tint });
  }

  for (let i = 0; i < S; i++) {
    const next = (i + 1) % S;
    const v0 = ringBtm[i];
    const v1 = btmPole;
    const v2 = ringBtm[next];
    const norm = computeNormal(v0, v1, v2);
    const tint = (hash2(i, 57, seed) - 0.5) * 0.12;
    facets.push({ v0, v1, v2, nx: norm.x, ny: norm.y, nz: norm.z, type: 'underside', tintOffset: tint });
  }

  return facets;
}

export function build3DConiferFacets(
  cx: number,
  baseY: number,
  cz: number,
  height: number,
  radius: number,
  seed: number
): TreeFacet3D[] {
  const facets: TreeFacet3D[] = [];
  const tiers = 3;
  const S = 5;

  for (let t = 0; t < tiers; t++) {
    const frac = t / tiers;
    const tierR = radius * (1.15 - frac * 0.35);
    const tierBaseY = baseY + height * (0.24 + frac * 0.28);
    const tierApexY = tierBaseY + height * 0.44;
    const apex: Vec3 = { x: cx, y: tierApexY, z: cz };

    const baseVerts: Vec3[] = [];
    for (let i = 0; i < S; i++) {
      const a = (i / S) * Math.PI * 2 + (hash2(i, t + 7, seed) - 0.5) * 0.18;
      baseVerts.push({ x: cx + Math.cos(a) * tierR, y: tierBaseY, z: cz + Math.sin(a) * tierR });
    }

    for (let i = 0; i < S; i++) {
      const next = (i + 1) % S;
      const v0 = apex;
      const v1 = baseVerts[i];
      const v2 = baseVerts[next];
      const norm = computeNormal(v0, v1, v2);
      const tint = (hash2(i, t * 13 + 19, seed) - 0.5) * 0.15;
      facets.push({
        v0,
        v1,
        v2,
        nx: norm.x,
        ny: norm.y,
        nz: norm.z,
        type: t === tiers - 1 ? 'foliage_top' : 'foliage',
        tintOffset: tint,
      });
    }

    const underCenter: Vec3 = { x: cx, y: tierBaseY - 0.003, z: cz };
    for (let i = 0; i < S; i++) {
      const next = (i + 1) % S;
      const v0 = baseVerts[i];
      const v1 = underCenter;
      const v2 = baseVerts[next];
      const norm = computeNormal(v0, v1, v2);
      facets.push({ v0, v1, v2, nx: norm.x, ny: norm.y, nz: norm.z, type: 'underside', tintOffset: -0.1 });
    }
  }

  return facets;
}

export function build3DMangroveRootFacets(
  cx: number,
  baseY: number,
  cz: number,
  trunkH: number,
  trunkR: number,
  seed: number
): TreeFacet3D[] {
  const facets: TreeFacet3D[] = [];
  const numStruts = 6;
  const rootRadius = trunkR * 3.2;

  for (let s = 0; s < numStruts; s++) {
    const a = (s / numStruts) * Math.PI * 2 + (hash2(s, 71, seed) - 0.5) * 0.3;
    const topJoint: Vec3 = { x: cx + Math.cos(a) * trunkR * 0.8, y: baseY + trunkH * 0.55, z: cz + Math.sin(a) * trunkR * 0.8 };
    const groundFoot: Vec3 = { x: cx + Math.cos(a) * rootRadius, y: baseY - 0.002, z: cz + Math.sin(a) * rootRadius };
    const midKnee: Vec3 = { x: cx + Math.cos(a) * (rootRadius * 0.75), y: baseY + trunkH * 0.28, z: cz + Math.sin(a) * (rootRadius * 0.75) };

    const n = computeNormal(topJoint, midKnee, groundFoot);
    facets.push({ v0: topJoint, v1: midKnee, v2: groundFoot, nx: n.x, ny: n.y, nz: n.z, type: 'root', tintOffset: -0.06 });
  }

  return facets;
}
