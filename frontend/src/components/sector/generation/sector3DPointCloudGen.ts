/**
 * Zook Astro — Pure 2.5D/3D Sector Point-Cloud, Hyperlane & Nebula Generator
 *
 * Pure generation layer: ZERO Three.js, ZERO React, ZERO DOM dependencies.
 * Transforms renderer-agnostic `SectorHexGridData` into deterministic
 * Float32Array / Int32Array buffers ready for WebGPU instanced rendering.
 */

import type { SectorHexGridData, SectorHexSystem } from '../../../core/data/sectorData';
import {
  classifyStarVisual,
  gaussian,
  hashString,
  isBlackHoleNode,
  mulberry32,
  type StarVisualClassification,
} from './sector3DStarClassifier';
import {
  SECTOR_3D_WORLD_RADIUS,
  WORMHOLE_ARCH_SEGMENTS,
  buildCircleRingPositions,
  buildSector3DNebulaBuffers,
  getWormholeArchSign,
  sampleWormholeArchSegments,
} from './sector3DGeometryHelpers';

export {
  SECTOR_3D_WORLD_RADIUS,
  WORMHOLE_ARCH_SEGMENTS,
  classifyStarVisual,
  buildCircleRingPositions,
  getWormholeArchSign,
  sampleWormholeArchSegments,
  type StarVisualClassification,
};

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
  starKinds: Float32Array;
  starSystemIndices: Int32Array;
  bhPositions: Float32Array;
  bhColors: Float32Array;
  bhSizes: Float32Array;
  bhTilts: Float32Array;
  bhSystemIndices: Int32Array;
  bhCount: number;
  giantPositions: Float32Array;
  giantColors: Float32Array;
  giantSizes: Float32Array;
  giantSystemIndices: Int32Array;
  hyperlanePositions: Float32Array;
  hyperlaneColors: Float32Array;
  hyperlaneCount: number;
  wormholePositions?: Float32Array;
  wormholeColors?: Float32Array;
  wormholeCount?: number;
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
 * Generates deterministic 2.5D/3D GPU-ready buffers from `SectorHexGridData`.
 */
export function generateSector3DSceneData(gridData: SectorHexGridData): Sector3DSceneData {
  const { systems, hyperlanes, hexCenterX, hexCenterY, hexRadius, hexVertices } = gridData;
  const baseRadius = Math.max(120, hexRadius || 320);
  let maxDist = baseRadius;
  for (let i = 0; i < systems.length; i++) {
    const d = Math.hypot(systems[i].x - hexCenterX, systems[i].y - hexCenterY);
    if (d > maxDist) maxDist = d;
  }
  const scale = SECTOR_3D_WORLD_RADIUS / maxDist;

  const systems3D: Sector3DSystemNode[] = new Array(systems.length);
  const byId = new Map<string, Sector3DSystemNode>();
  const primaryClassifications: StarVisualClassification[] = new Array(systems.length);
  let totalStars = 0;
  let totalBH = 0;
  let totalGiants = 0;

  for (let i = 0; i < systems.length; i++) {
    const sys = systems[i];
    const rand = mulberry32(hashString(`${gridData.config.seed}:${sys.id}:${sys.coord}`));
    const { isSMBH, isBH } = isBlackHoleNode(sys);
    const x = (sys.x - hexCenterX) * scale;
    const z = (sys.y - hexCenterY) * scale;
    const y =
      typeof sys.z === 'number'
        ? isSMBH
          ? 0
          : sys.z * scale
        : isSMBH
          ? 0
          : Math.max(-10, Math.min(10, gaussian(rand) * 4.2));
    const lumFactor = Math.log10(Math.max(0.01, sys.lumLsun || 1) + 1);
    const pickRadius = Math.max(
      1.9,
      Math.min(6.2, (sys.influenceRadius || 12) * scale * 0.72 + (isSMBH ? 2.4 : 0) + lumFactor * 0.22)
    );

    const node: Sector3DSystemNode = { system: sys, x, y, z, pickRadius, isSMBH, isBH };
    systems3D[i] = node;
    byId.set(sys.id, node);

    const hStars = sys.sysResult?.hierarchy?.stars || [];
    const pStar = hStars[0] || sys.primaryStar;
    const pCls = classifyStarVisual(
      pStar?.spectralType || sys.primaryClass,
      pStar?.category || '',
      pStar?.colorHex || sys.colorHex,
      pStar?.Teff || sys.teff,
      pStar?.radius || 0,
      pStar?.mass || sys.primaryMass || sys.mass,
      Boolean(sys.isGiantSystem),
      isSMBH
    );
    primaryClassifications[i] = pCls;
    if (pCls.isBH || pCls.isSMBH) totalBH += 1;
    else totalStars += 1;

    const compCount = sys.companionStars ? sys.companionStars.length : 0;
    for (let c = 0; c < compCount; c++) {
      const comp = hStars[c + 1] || sys.companionStars[c];
      const cCls = classifyStarVisual(
        comp?.spectralType || '',
        comp?.category || '',
        comp?.colorHex || sys.colorHex,
        comp?.Teff || 4500,
        comp?.radius || 0,
        comp?.mass || 0.5,
        false,
        false
      );
      if (cCls.isBH || cCls.isSMBH) totalBH += 1;
      else totalStars += 1;
    }

    if (pCls.kind === 5 || (pCls.kind === 6 && sys.lumLsun > 40)) totalGiants += 1;
  }

  const dustStarCount = gridData.hasNebula ? 220 : 120;
  totalStars += dustStarCount;

  const starPositions = new Float32Array(totalStars * 3);
  const starColors = new Float32Array(totalStars * 3);
  const starSizes = new Float32Array(totalStars);
  const starKinds = new Float32Array(totalStars);
  const starSystemIndices = new Int32Array(totalStars);

  const bhPositions = new Float32Array(totalBH * 3);
  const bhColors = new Float32Array(totalBH * 3);
  const bhSizes = new Float32Array(totalBH);
  const bhTilts = new Float32Array(totalBH);
  const bhSystemIndices = new Int32Array(totalBH);

  const giantPositions = new Float32Array(totalGiants * 3);
  const giantColors = new Float32Array(totalGiants * 3);
  const giantSizes = new Float32Array(totalGiants);
  const giantSystemIndices = new Int32Array(totalGiants);

  const dropStemPositions = new Float32Array(systems3D.length * 2 * 3);

  let sPtr = 0;
  let bhPtr = 0;
  let gPtr = 0;
  let stemPtr = 0;

  for (let i = 0; i < systems3D.length; i++) {
    const node = systems3D[i];
    const sys = node.system;
    const hStars = sys.sysResult?.hierarchy?.stars || [];
    const pCls = primaryClassifications[i];
    const lumLog = Math.log10(Math.max(0.01, sys.lumLsun || 1) + 1);

    if (pCls.isBH || pCls.isSMBH) {
      bhPositions[bhPtr * 3] = node.x;
      bhPositions[bhPtr * 3 + 1] = node.y;
      bhPositions[bhPtr * 3 + 2] = node.z;
      bhColors[bhPtr * 3] = pCls.color[0];
      bhColors[bhPtr * 3 + 1] = pCls.color[1];
      bhColors[bhPtr * 3 + 2] = pCls.color[2];
      bhSizes[bhPtr] = pCls.size;
      bhTilts[bhPtr] = pCls.isSMBH ? 0.35 : ((i * 1.37) % Math.PI);
      bhSystemIndices[bhPtr] = i;
      bhPtr++;
    } else {
      starPositions[sPtr * 3] = node.x;
      starPositions[sPtr * 3 + 1] = node.y;
      starPositions[sPtr * 3 + 2] = node.z;
      starColors[sPtr * 3] = pCls.color[0];
      starColors[sPtr * 3 + 1] = pCls.color[1];
      starColors[sPtr * 3 + 2] = pCls.color[2];
      starSizes[sPtr] = pCls.size;
      starKinds[sPtr] = pCls.kind;
      starSystemIndices[sPtr] = i;
      sPtr++;
    }

    const companions = sys.companionStars || [];
    for (let c = 0; c < companions.length; c++) {
      const comp = hStars[c + 1] || companions[c];
      const ang = (c / Math.max(1, companions.length)) * Math.PI * 2 + i * 0.73;
      const offR = 1.2 + c * 0.55;
      const offY = (c % 2 === 0 ? 1 : -1) * 0.45 + Math.sin(i + c) * 0.25;
      const cCls = classifyStarVisual(
        comp?.spectralType || '',
        comp?.category || '',
        comp?.colorHex || sys.colorHex,
        comp?.Teff || 4500,
        comp?.radius || 0,
        comp?.mass || 0.5,
        false,
        false
      );
      if (cCls.isBH || cCls.isSMBH) {
        bhPositions[bhPtr * 3] = node.x + Math.cos(ang) * offR;
        bhPositions[bhPtr * 3 + 1] = node.y + offY;
        bhPositions[bhPtr * 3 + 2] = node.z + Math.sin(ang) * offR;
        bhColors[bhPtr * 3] = cCls.color[0];
        bhColors[bhPtr * 3 + 1] = cCls.color[1];
        bhColors[bhPtr * 3 + 2] = cCls.color[2];
        bhSizes[bhPtr] = cCls.size * 0.85;
        bhTilts[bhPtr] = ((i + c) * 1.13) % Math.PI;
        bhSystemIndices[bhPtr] = i;
        bhPtr++;
      } else {
        starPositions[sPtr * 3] = node.x + Math.cos(ang) * offR;
        starPositions[sPtr * 3 + 1] = node.y + offY;
        starPositions[sPtr * 3 + 2] = node.z + Math.sin(ang) * offR;
        starColors[sPtr * 3] = cCls.color[0];
        starColors[sPtr * 3 + 1] = cCls.color[1];
        starColors[sPtr * 3 + 2] = cCls.color[2];
        starSizes[sPtr] = cCls.size * 0.85;
        starKinds[sPtr] = cCls.kind;
        starSystemIndices[sPtr] = i;
        sPtr++;
      }
    }

    if (pCls.kind === 5 || (pCls.kind === 6 && sys.lumLsun > 40)) {
      giantPositions[gPtr * 3] = node.x;
      giantPositions[gPtr * 3 + 1] = node.y;
      giantPositions[gPtr * 3 + 2] = node.z;
      giantColors[gPtr * 3] = pCls.color[0];
      giantColors[gPtr * 3 + 1] = pCls.color[1];
      giantColors[gPtr * 3 + 2] = pCls.color[2];
      giantSizes[gPtr] = Math.max(12.0, Math.min(26.0, 10.5 + lumLog * 2.8));
      giantSystemIndices[gPtr] = i;
      gPtr++;
    }

    dropStemPositions[stemPtr++] = node.x;
    dropStemPositions[stemPtr++] = node.y;
    dropStemPositions[stemPtr++] = node.z;
    dropStemPositions[stemPtr++] = node.x;
    dropStemPositions[stemPtr++] = 0;
    dropStemPositions[stemPtr++] = node.z;
  }

  const dustStarRand = mulberry32(gridData.config.seed ^ 0x2c1b3c6d);
  for (let k = 0; k < dustStarCount; k++) {
    const ang = dustStarRand() * Math.PI * 2;
    const rad = Math.sqrt(dustStarRand()) * SECTOR_3D_WORLD_RADIUS * 1.18;
    starPositions[sPtr * 3] = Math.cos(ang) * rad;
    starPositions[sPtr * 3 + 1] = gaussian(dustStarRand) * 14.0;
    starPositions[sPtr * 3 + 2] = Math.sin(ang) * rad;
    const b = 0.25 + dustStarRand() * 0.4;
    const warm = dustStarRand();
    starColors[sPtr * 3] = b * (warm > 0.6 ? 1.05 : 0.85);
    starColors[sPtr * 3 + 1] = b * 0.92;
    starColors[sPtr * 3 + 2] = b * (warm < 0.35 ? 1.1 : 0.88);
    starSizes[sPtr] = 1.4 + dustStarRand() * 1.4;
    starKinds[sPtr] = 0;
    starSystemIndices[sPtr] = -1;
    sPtr++;
  }

  const validLanes = hyperlanes.filter((l) => !l.isWormhole && byId.has(l.sourceId) && byId.has(l.targetId));
  const validWormholes = hyperlanes.filter((l) => l.isWormhole && byId.has(l.sourceId) && byId.has(l.targetId));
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
    const c = lane.isEdgeLane ? [0.36, 0.46, 0.72] : [0.22, 0.68, 0.92];
    hyperlaneColors[lPtr * 3] = c[0];
    hyperlaneColors[lPtr * 3 + 1] = c[1];
    hyperlaneColors[lPtr * 3 + 2] = c[2];
    hyperlaneColors[(lPtr + 1) * 3] = c[0];
    hyperlaneColors[(lPtr + 1) * 3 + 1] = c[1];
    hyperlaneColors[(lPtr + 1) * 3 + 2] = c[2];
    lPtr += 2;
  }

  const wormholePositions = new Float32Array(validWormholes.length * WORMHOLE_ARCH_SEGMENTS * 2 * 3);
  const wormholeColors = new Float32Array(validWormholes.length * WORMHOLE_ARCH_SEGMENTS * 2 * 3);
  let whPtr = 0;
  for (let i = 0; i < validWormholes.length; i++) {
    const lane = validWormholes[i];
    whPtr = sampleWormholeArchSegments(
      byId.get(lane.sourceId)!,
      byId.get(lane.targetId)!,
      lane.id,
      wormholePositions,
      wormholeColors,
      whPtr,
      WORMHOLE_ARCH_SEGMENTS
    );
  }

  const verts = hexVertices && hexVertices.length >= 6 ? hexVertices : [];
  const hexBorderPositions = new Float32Array((verts.length > 0 ? verts.length : 6) * 2 * 3);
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

  const nebula = buildSector3DNebulaBuffers(gridData, baseRadius, scale);

  return {
    scale,
    worldRadius: SECTOR_3D_WORLD_RADIUS,
    systems3D,
    starPositions,
    starColors,
    starSizes,
    starKinds,
    starSystemIndices,
    bhPositions,
    bhColors,
    bhSizes,
    bhTilts,
    bhSystemIndices,
    bhCount: bhPtr,
    giantPositions,
    giantColors,
    giantSizes,
    giantSystemIndices,
    hyperlanePositions,
    hyperlaneColors,
    hyperlaneCount: validLanes.length,
    wormholePositions,
    wormholeColors,
    wormholeCount: validWormholes.length,
    dropStemPositions,
    hexBorderPositions,
    ...nebula,
  };
}
