/**
 * Zook Astro — Pure 2.5D/3D Sector Point-Cloud, Hyperlane & Nebula Generator
 *
 * Pure generation layer: ZERO Three.js, ZERO React, ZERO DOM dependencies.
 * Transforms renderer-agnostic `SectorHexGridData` into deterministic
 * Float32Array / Int32Array buffers ready for any 3D backend.
 */

import type { SectorHexGridData, SectorHexSystem } from '../../../core/data/sectorData';
import { hexToRgb } from '../../../core/math/colorUtils';

export const SECTOR_3D_WORLD_RADIUS = 110;

function hexToRgb01(hex: string): [number, number, number] {
  const [r, g, b] = hexToRgb(hex || '#ffffff');
  return [r / 255, g / 255, b / 255];
}

function hashString(str: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function gaussian(rand: () => number): number {
  const u1 = Math.max(1e-6, rand());
  const u2 = rand();
  return Math.sqrt(-2 * Math.log(u1)) * Math.cos(u2 * Math.PI * 2);
}

export interface Sector3DSystemNode {
  system: SectorHexSystem;
  x: number;
  y: number;
  z: number;
  pickRadius: number;
  isSMBH: boolean;
  isBH: boolean;
}

export interface Sector3DSceneData {
  scale: number;
  worldRadius: number;
  systems3D: Sector3DSystemNode[];
  starPositions: Float32Array;
  starColors: Float32Array;
  starSizes: Float32Array;
  starSystemIndices: Int32Array;
  giantPositions: Float32Array;
  giantColors: Float32Array;
  giantSizes: Float32Array;
  giantSystemIndices: Int32Array;
  hyperlanePositions: Float32Array;
  hyperlaneColors: Float32Array;
  hyperlaneCount: number;
  dropStemPositions: Float32Array;
  hexBorderPositions: Float32Array;
  gasPositions: Float32Array;
  gasColors: Float32Array;
  gasSizes: Float32Array;
  gasSeeds: Float32Array;
  gasCount: number;
  dustPositions: Float32Array;
  dustColors: Float32Array;
  dustSizes: Float32Array;
  dustSeeds: Float32Array;
  dustCount: number;
}

/**
 * Builds a closed circle outline on the XZ plane at `cy` as line segments.
 */
export function buildCircleRingPositions(
  cx: number,
  cy: number,
  cz: number,
  radius: number,
  segments = 32
): Float32Array {
  const out = new Float32Array(segments * 2 * 3);
  let ptr = 0;
  for (let i = 0; i < segments; i++) {
    const a0 = (i / segments) * Math.PI * 2;
    const a1 = ((i + 1) / segments) * Math.PI * 2;
    out[ptr++] = cx + Math.cos(a0) * radius;
    out[ptr++] = cy;
    out[ptr++] = cz + Math.sin(a0) * radius;
    out[ptr++] = cx + Math.cos(a1) * radius;
    out[ptr++] = cy;
    out[ptr++] = cz + Math.sin(a1) * radius;
  }
  return out;
}

function isBlackHoleNode(system: SectorHexSystem): { isSMBH: boolean; isBH: boolean } {
  const isSMBH = system.mass > 999999;
  if (isSMBH) return { isSMBH: true, isBH: false };
  const cls = system.primaryClass || '';
  const hasBHStar =
    system.remnantType === 'BH' ||
    cls.includes('BH') ||
    cls.toLowerCase().includes('black hole') ||
    Boolean(
      system.sysResult?.hierarchy?.stars?.some(
        (s) =>
          (s.category || '').toLowerCase().includes('black hole') ||
          (s.spectralType || '').toLowerCase().includes('black hole') ||
          (s.spectralType || '').includes('BH')
      )
    );
  return { isSMBH: false, isBH: hasBHStar };
}

/**
 * Generates deterministic 2.5D/3D GPU-ready buffers from `SectorHexGridData`.
 */
export function generateSector3DSceneData(gridData: SectorHexGridData): Sector3DSceneData {
  const { systems, hyperlanes, hexCenterX, hexCenterY, hexRadius, hexVertices } = gridData;
  const baseRadius = Math.max(120, hexRadius || 320);
  let maxDist = baseRadius;
  for (let i = 0; i < systems.length; i++) {
    const dx = systems[i].x - hexCenterX;
    const dy = systems[i].y - hexCenterY;
    const d = Math.hypot(dx, dy);
    if (d > maxDist) maxDist = d;
  }
  const scale = SECTOR_3D_WORLD_RADIUS / maxDist;

  // Map systems into centered 2.5D XZ plane with subtle deterministic Y spread
  const systems3D: Sector3DSystemNode[] = new Array(systems.length);
  const byId = new Map<string, Sector3DSystemNode>();
  let totalStars = 0;
  let totalGiants = 0;

  for (let i = 0; i < systems.length; i++) {
    const sys = systems[i];
    const rand = mulberry32(hashString(`${gridData.config.seed}:${sys.id}:${sys.coord}`));
    const { isSMBH, isBH } = isBlackHoleNode(sys);
    const x = (sys.x - hexCenterX) * scale;
    const z = (sys.y - hexCenterY) * scale;
    const y = isSMBH ? 0 : Math.max(-10, Math.min(10, gaussian(rand) * 4.2));
    const lumFactor = Math.log10(Math.max(0.01, sys.lumLsun || 1) + 1);
    const pickRadius = Math.max(
      1.9,
      Math.min(6.2, (sys.influenceRadius || 12) * scale * 0.72 + (isSMBH ? 2.4 : 0) + lumFactor * 0.22)
    );

    const node: Sector3DSystemNode = { system: sys, x, y, z, pickRadius, isSMBH, isBH };
    systems3D[i] = node;
    byId.set(sys.id, node);

    const compCount = sys.companionStars ? sys.companionStars.length : 0;
    totalStars += 1 + compCount;

    const isGiantLike =
      isSMBH ||
      Boolean(sys.isGiantSystem) ||
      sys.spectralCat === 'ob' ||
      sys.spectralCat === 'af' ||
      sys.lumLsun > 12;
    if (isGiantLike) totalGiants += 1;
  }

  // Subtle ambient background dust stars inside the sector volume
  const dustStarCount = gridData.hasNebula ? 220 : 120;
  totalStars += dustStarCount;

  const starPositions = new Float32Array(totalStars * 3);
  const starColors = new Float32Array(totalStars * 3);
  const starSizes = new Float32Array(totalStars);
  const starSystemIndices = new Int32Array(totalStars);

  const giantPositions = new Float32Array(totalGiants * 3);
  const giantColors = new Float32Array(totalGiants * 3);
  const giantSizes = new Float32Array(totalGiants);
  const giantSystemIndices = new Int32Array(totalGiants);

  const dropStemPositions = new Float32Array(systems3D.length * 2 * 3);

  let sPtr = 0;
  let gPtr = 0;
  let stemPtr = 0;

  for (let i = 0; i < systems3D.length; i++) {
    const node = systems3D[i];
    const sys = node.system;
    const [cr, cg, cb] = hexToRgb01(sys.colorHex);
    const lumLog = Math.log10(Math.max(0.01, sys.lumLsun || 1) + 1);
    const massBoost = Math.min(2.6, Math.pow(Math.max(0.08, sys.primaryMass || 1), 0.25));

    // Primary star point
    starPositions[sPtr * 3] = node.x;
    starPositions[sPtr * 3 + 1] = node.y;
    starPositions[sPtr * 3 + 2] = node.z;
    if (node.isSMBH) {
      starColors[sPtr * 3] = 0.88;
      starColors[sPtr * 3 + 1] = 0.56;
      starColors[sPtr * 3 + 2] = 1.0;
      starSizes[sPtr] = 12.0;
    } else if (node.isBH) {
      starColors[sPtr * 3] = 0.72;
      starColors[sPtr * 3 + 1] = 0.42;
      starColors[sPtr * 3 + 2] = 1.0;
      starSizes[sPtr] = 7.4;
    } else {
      starColors[sPtr * 3] = Math.min(1, cr * 1.12);
      starColors[sPtr * 3 + 1] = Math.min(1, cg * 1.12);
      starColors[sPtr * 3 + 2] = Math.min(1, cb * 1.12);
      starSizes[sPtr] = Math.max(3.6, Math.min(10.5, 3.8 + lumLog * 1.9 + massBoost * 0.9));
    }
    starSystemIndices[sPtr] = i;
    sPtr++;

    // Companion stars offset gently in 3D around the primary
    const companions = sys.companionStars || [];
    for (let c = 0; c < companions.length; c++) {
      const comp = companions[c];
      const ang = (c / Math.max(1, companions.length)) * Math.PI * 2 + (i * 0.73);
      const offR = 1.05 + c * 0.45;
      const offY = ((c % 2 === 0 ? 1 : -1) * 0.45) + Math.sin(i + c) * 0.25;
      const [ccr, ccg, ccb] = hexToRgb01(comp.colorHex || sys.colorHex);
      starPositions[sPtr * 3] = node.x + Math.cos(ang) * offR;
      starPositions[sPtr * 3 + 1] = node.y + offY;
      starPositions[sPtr * 3 + 2] = node.z + Math.sin(ang) * offR;
      starColors[sPtr * 3] = Math.min(1, ccr * 1.08);
      starColors[sPtr * 3 + 1] = Math.min(1, ccg * 1.08);
      starColors[sPtr * 3 + 2] = Math.min(1, ccb * 1.08);
      starSizes[sPtr] = Math.max(2.6, Math.min(6.4, 2.8 + Math.pow(Math.max(0.08, comp.mass || 0.5), 0.25)));
      starSystemIndices[sPtr] = i;
      sPtr++;
    }

    // Hero diffraction-spike sprite for bright/giant/SMBH systems
    const isGiantLike =
      node.isSMBH ||
      Boolean(sys.isGiantSystem) ||
      sys.spectralCat === 'ob' ||
      sys.spectralCat === 'af' ||
      sys.lumLsun > 12;
    if (isGiantLike) {
      giantPositions[gPtr * 3] = node.x;
      giantPositions[gPtr * 3 + 1] = node.y;
      giantPositions[gPtr * 3 + 2] = node.z;
      if (node.isSMBH) {
        giantColors[gPtr * 3] = 0.82;
        giantColors[gPtr * 3 + 1] = 0.48;
        giantColors[gPtr * 3 + 2] = 1.0;
        giantSizes[gPtr] = 18.0;
      } else {
        giantColors[gPtr * 3] = Math.min(1, cr * 1.15);
        giantColors[gPtr * 3 + 1] = Math.min(1, cg * 1.15);
        giantColors[gPtr * 3 + 2] = Math.min(1, cb * 1.15);
        giantSizes[gPtr] = Math.max(7.2, Math.min(15.0, 6.8 + lumLog * 2.1));
      }
      giantSystemIndices[gPtr] = i;
      gPtr++;
    }

    // Vertical drop-stem to y = 0 midplane for crisp 2.5D depth reading
    dropStemPositions[stemPtr++] = node.x;
    dropStemPositions[stemPtr++] = node.y;
    dropStemPositions[stemPtr++] = node.z;
    dropStemPositions[stemPtr++] = node.x;
    dropStemPositions[stemPtr++] = 0;
    dropStemPositions[stemPtr++] = node.z;
  }

  // Faint background dust stars distributed throughout the sector hex disk
  const dustStarRand = mulberry32(gridData.config.seed ^ 0x2c1b3c6d);
  for (let k = 0; k < dustStarCount; k++) {
    const ang = dustStarRand() * Math.PI * 2;
    const rad = Math.sqrt(dustStarRand()) * SECTOR_3D_WORLD_RADIUS * 1.18;
    const y = gaussian(dustStarRand) * 14.0;
    starPositions[sPtr * 3] = Math.cos(ang) * rad;
    starPositions[sPtr * 3 + 1] = y;
    starPositions[sPtr * 3 + 2] = Math.sin(ang) * rad;
    const b = 0.25 + dustStarRand() * 0.4;
    const warm = dustStarRand();
    starColors[sPtr * 3] = b * (warm > 0.6 ? 1.05 : 0.85);
    starColors[sPtr * 3 + 1] = b * 0.92;
    starColors[sPtr * 3 + 2] = b * (warm < 0.35 ? 1.1 : 0.88);
    starSizes[sPtr] = 1.2 + dustStarRand() * 1.3;
    starSystemIndices[sPtr] = -1;
    sPtr++;
  }

  // 3D Hyperlanes connecting exact (x, y, z) system coordinates
  const validLanes = hyperlanes.filter((l) => byId.has(l.sourceId) && byId.has(l.targetId));
  const hyperlanePositions = new Float32Array(validLanes.length * 2 * 3);
  const hyperlaneColors = new Float32Array(validLanes.length * 2 * 3);
  let lPtr = 0;
  for (let i = 0; i < validLanes.length; i++) {
    const lane = validLanes[i];
    const src = byId.get(lane.sourceId)!;
    const tgt = byId.get(lane.targetId)!;
    hyperlanePositions[lPtr * 3] = src.x;
    hyperlanePositions[lPtr * 3 + 1] = src.y;
    hyperlanePositions[lPtr * 3 + 2] = src.z;
    hyperlanePositions[(lPtr + 1) * 3] = tgt.x;
    hyperlanePositions[(lPtr + 1) * 3 + 1] = tgt.y;
    hyperlanePositions[(lPtr + 1) * 3 + 2] = tgt.z;

    if (lane.isEdgeLane) {
      hyperlaneColors[lPtr * 3] = 0.36;
      hyperlaneColors[lPtr * 3 + 1] = 0.46;
      hyperlaneColors[lPtr * 3 + 2] = 0.72;
      hyperlaneColors[(lPtr + 1) * 3] = 0.36;
      hyperlaneColors[(lPtr + 1) * 3 + 1] = 0.46;
      hyperlaneColors[(lPtr + 1) * 3 + 2] = 0.72;
    } else {
      hyperlaneColors[lPtr * 3] = 0.22;
      hyperlaneColors[lPtr * 3 + 1] = 0.68;
      hyperlaneColors[lPtr * 3 + 2] = 0.92;
      hyperlaneColors[(lPtr + 1) * 3] = 0.22;
      hyperlaneColors[(lPtr + 1) * 3 + 1] = 0.68;
      hyperlaneColors[(lPtr + 1) * 3 + 2] = 0.92;
    }
    lPtr += 2;
  }

  // Outer 3D hexagon boundary ring at y = 0
  const verts = hexVertices && hexVertices.length >= 6 ? hexVertices : [];
  const hexBorderPositions = new Float32Array(
    (verts.length > 0 ? verts.length : 6) * 2 * 3
  );
  let hbPtr = 0;
  if (verts.length > 0) {
    for (let i = 0; i < verts.length; i++) {
      const v0 = verts[i];
      const v1 = verts[(i + 1) % verts.length];
      hexBorderPositions[hbPtr++] = (v0.x - hexCenterX) * scale;
      hexBorderPositions[hbPtr++] = 0;
      hexBorderPositions[hbPtr++] = (v0.y - hexCenterY) * scale;
      hexBorderPositions[hbPtr++] = (v1.x - hexCenterX) * scale;
      hexBorderPositions[hbPtr++] = 0;
      hexBorderPositions[hbPtr++] = (v1.y - hexCenterY) * scale;
    }
  } else {
    for (let i = 0; i < 6; i++) {
      const a0 = (i / 6) * Math.PI * 2;
      const a1 = ((i + 1) / 6) * Math.PI * 2;
      hexBorderPositions[hbPtr++] = Math.cos(a0) * SECTOR_3D_WORLD_RADIUS;
      hexBorderPositions[hbPtr++] = 0;
      hexBorderPositions[hbPtr++] = Math.sin(a0) * SECTOR_3D_WORLD_RADIUS;
      hexBorderPositions[hbPtr++] = Math.cos(a1) * SECTOR_3D_WORLD_RADIUS;
      hexBorderPositions[hbPtr++] = 0;
      hexBorderPositions[hbPtr++] = Math.sin(a1) * SECTOR_3D_WORLD_RADIUS;
    }
  }

  // Volumetric 3D nebula gas clouds & dark dust lanes (from gridData.nebula)
  const blobs = gridData.hasNebula && gridData.nebula ? gridData.nebula.blobs : [];
  const dustLanes = gridData.hasNebula && gridData.nebula ? gridData.nebula.dustLanes : [];

  const puffsPerBlob = 18;
  const puffsPerDustLane = 18;
  const gasCount = blobs.length * puffsPerBlob;
  const dustCount = dustLanes.length * puffsPerDustLane;

  const gasPositions = new Float32Array(gasCount * 3);
  const gasColors = new Float32Array(gasCount * 3);
  const gasSizes = new Float32Array(gasCount);
  const gasSeeds = new Float32Array(gasCount);

  const dustPositions = new Float32Array(dustCount * 3);
  const dustColors = new Float32Array(dustCount * 3);
  const dustSizes = new Float32Array(dustCount);
  const dustSeeds = new Float32Array(dustCount);

  const nebRand = mulberry32(gridData.config.seed ^ 0x85ebca6b);
  let gasPtr = 0;
  for (let b = 0; b < blobs.length; b++) {
    const blob = blobs[b];
    const [cr1, cg1, cb1] = hexToRgb01(blob.coreColor || '#e879f9');
    const [cr2, cg2, cb2] = hexToRgb01(blob.midColor || '#9333ea');
    const rotRad = ((blob.rotation || 0) * Math.PI) / 180;
    const cosR = Math.cos(rotRad);
    const sinR = Math.sin(rotRad);
    const cx = (blob.cx - hexCenterX) * scale;
    const cz = (blob.cy - hexCenterY) * scale;
    const rx = Math.max(8, blob.rx * scale);
    const ry = Math.max(8, blob.ry * scale);
    const baseSize = Math.max(18, Math.min(54, (rx + ry) * 0.56));
    const bright = Math.max(0.35, Math.min(1.0, (blob.opacity || 0.45) * 1.45));

    for (let p = 0; p < puffsPerBlob; p++) {
      const ang = nebRand() * Math.PI * 2;
      const rad = Math.sqrt(nebRand()) * 0.92;
      const lx = Math.cos(ang) * rad * rx;
      const lz = Math.sin(ang) * rad * ry;
      const wx = cx + lx * cosR - lz * sinR;
      const wz = cz + lx * sinR + lz * cosR;
      const wy = Math.max(-13, Math.min(13, gaussian(nebRand) * 5.2));
      const t = Math.min(1, rad);
      gasPositions[gasPtr * 3] = wx;
      gasPositions[gasPtr * 3 + 1] = wy;
      gasPositions[gasPtr * 3 + 2] = wz;
      gasColors[gasPtr * 3] = (cr1 * (1 - t) + cr2 * t) * bright;
      gasColors[gasPtr * 3 + 1] = (cg1 * (1 - t) + cg2 * t) * bright;
      gasColors[gasPtr * 3 + 2] = (cb1 * (1 - t) + cb2 * t) * bright;
      gasSizes[gasPtr] = baseSize * (0.62 + nebRand() * 0.65);
      gasSeeds[gasPtr] = nebRand() * 100.0;
      gasPtr++;
    }
  }

  let dustPtr = 0;
  for (let d = 0; d < dustLanes.length; d++) {
    const lane = dustLanes[d];
    const x1 = (lane.x1 - hexCenterX) * scale;
    const z1 = (lane.y1 - hexCenterY) * scale;
    const cx = (lane.cx - hexCenterX) * scale;
    const cz = (lane.cy - hexCenterY) * scale;
    const x2 = (lane.x2 - hexCenterX) * scale;
    const z2 = (lane.y2 - hexCenterY) * scale;
    const baseSize = Math.max(14, Math.min(38, (lane.strokeWidth || 24) * scale * 0.85));

    for (let p = 0; p < puffsPerDustLane; p++) {
      const t = (p + nebRand() * 0.6) / puffsPerDustLane;
      const inv = 1 - t;
      const wx = inv * inv * x1 + 2 * inv * t * cx + t * t * x2 + (nebRand() - 0.5) * 4.5;
      const wz = inv * inv * z1 + 2 * inv * t * cz + t * t * z2 + (nebRand() - 0.5) * 4.5;
      const wy = Math.max(-3.8, Math.min(3.8, gaussian(nebRand) * 1.6));
      dustPositions[dustPtr * 3] = wx;
      dustPositions[dustPtr * 3 + 1] = wy;
      dustPositions[dustPtr * 3 + 2] = wz;
      dustColors[dustPtr * 3] = 0.03 + nebRand() * 0.035;
      dustColors[dustPtr * 3 + 1] = 0.016 + nebRand() * 0.022;
      dustColors[dustPtr * 3 + 2] = 0.022 + nebRand() * 0.028;
      dustSizes[dustPtr] = baseSize * (0.72 + nebRand() * 0.55);
      dustSeeds[dustPtr] = nebRand() * 100.0;
      dustPtr++;
    }
  }

  return {
    scale,
    worldRadius: SECTOR_3D_WORLD_RADIUS,
    systems3D,
    starPositions,
    starColors,
    starSizes,
    starSystemIndices,
    giantPositions,
    giantColors,
    giantSizes,
    giantSystemIndices,
    hyperlanePositions,
    hyperlaneColors,
    hyperlaneCount: validLanes.length,
    dropStemPositions,
    hexBorderPositions,
    gasPositions,
    gasColors,
    gasSizes,
    gasSeeds,
    gasCount: gasPtr,
    dustPositions,
    dustColors,
    dustSizes,
    dustSeeds,
    dustCount: dustPtr,
  };
}
