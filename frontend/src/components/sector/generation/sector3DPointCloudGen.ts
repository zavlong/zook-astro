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
 * Boosts RGB color saturation around luminance so spectral classes stay distinct.
 */
function saturateRgb(
  r: number,
  g: number,
  b: number,
  factor: number
): [number, number, number] {
  const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return [
    Math.max(0.02, Math.min(1.0, lum + (r - lum) * factor)),
    Math.max(0.02, Math.min(1.0, lum + (g - lum) * factor)),
    Math.max(0.02, Math.min(1.0, lum + (b - lum) * factor)),
  ];
}

export type StarVisualClassification = {
  kind: number;
  color: [number, number, number];
  size: number;
  isBH: boolean;
  isSMBH: boolean;
};

export function classifyStarVisual(
  spectralType: string,
  category: string,
  colorHex: string,
  teff: number,
  radiusSolar: number,
  massSolar: number,
  isGiantFlag: boolean,
  isSMBHFlag: boolean
): StarVisualClassification {
  const sp = (spectralType || '').trim();
  const spLow = sp.toLowerCase();
  const catLow = (category || '').toLowerCase();
  const isSMBH = isSMBHFlag || massSolar > 999999 || spLow.includes('smbh');
  const isBH =
    !isSMBH &&
    (catLow.includes('black hole') ||
      spLow.includes('black hole') ||
      spLow === 'bh' ||
      spLow.startsWith('bh ') ||
      spLow.startsWith('bh(') ||
      spLow.includes('/ bh') ||
      sp.includes('BH'));

  if (isSMBH) {
    return { kind: -1, color: [1.0, 0.62, 0.28], size: 28.0, isBH: false, isSMBH: true };
  }
  if (isBH) {
    return { kind: -1, color: [0.95, 0.52, 0.24], size: 16.0, isBH: true, isSMBH: false };
  }

  const [rawR, rawG, rawB] = hexToRgb01(colorHex || '#fff4ea');
  const rRad = Math.max(0.08, radiusSolar || Math.pow(Math.max(0.08, massSolar || 1), 0.78));
  const sqrtR = Math.sqrt(rRad);

  // Neutron star / pulsar
  if (
    catLow.includes('neutron') ||
    spLow.includes('neutron') ||
    spLow.includes('pulsar') ||
    /\b(ns|psr)\b/.test(spLow)
  ) {
    return {
      kind: 8,
      color: [0.56, 0.86, 1.0],
      size: 11.5 + (massSolar > 1.7 ? 2.2 : 1.0),
      isBH: false,
      isSMBH: false,
    };
  }

  // White dwarf
  if (
    catLow.includes('white dwarf') ||
    spLow.includes('white dwarf') ||
    /\bwd\b/.test(spLow) ||
    /^d[abcoqz]/i.test(sp)
  ) {
    return {
      kind: 7,
      color: [0.68, 0.92, 1.0],
      size: 7.5 + (teff > 14000 ? 1.4 : 0.4),
      isBH: false,
      isSMBH: false,
    };
  }

  // Brown dwarf (L/T/Y)
  if (
    catLow.includes('brown dwarf') ||
    spLow.includes('brown dwarf') ||
    /^[lty]\d?/i.test(sp)
  ) {
    const bdR = 0.66;
    const bdG = 0.11;
    const bdB = 0.27;
    return {
      kind: 1,
      color: [bdR, bdG, bdB],
      size: 3.0 + Math.min(1.2, Math.max(0, (teff - 400) / 1800) * 1.2),
      isBH: false,
      isSMBH: false,
    };
  }

  const hasGiantClass =
    isGiantFlag ||
    catLow.includes('giant') ||
    catLow.includes('supergiant') ||
    spLow.includes('giant') ||
    /\b(ia0?|ib|ii|iii)\b/i.test(sp);

  // Hot O / B stars & hot giants/supergiants
  const firstChar = sp.charAt(0).toUpperCase();
  if (firstChar === 'O' || firstChar === 'B' || (hasGiantClass && teff >= 9500)) {
    const sat = saturateRgb(
      Math.min(1, rawR * 0.62 + 0.18),
      Math.min(1, rawG * 0.85 + 0.14),
      Math.min(1, rawB * 0.6 + 0.4),
      1.45
    );
    const sz = Math.max(13.0, Math.min(22.0, 12.6 + sqrtR * 1.7 + (firstChar === 'O' ? 2.4 : 0)));
    return { kind: 5, color: sat, size: sz, isBH: false, isSMBH: false };
  }

  // Red / Orange / Yellow Giants & Supergiants
  if (hasGiantClass || (rRad >= 4.5 && teff < 9500)) {
    const isVeryCool = teff < 4200 || firstChar === 'M';
    const isOrange = !isVeryCool && (teff < 5200 || firstChar === 'K');
    const sat = isVeryCool
      ? saturateRgb(1.0, 0.30, 0.12, 1.35)
      : isOrange
      ? saturateRgb(1.0, 0.56, 0.16, 1.35)
      : saturateRgb(1.0, 0.82, 0.32, 1.35);
    const sz = Math.max(14.0, Math.min(25.0, 12.5 + Math.min(12.5, sqrtR * 1.85)));
    return { kind: 6, color: sat, size: sz, isBH: false, isSMBH: false };
  }

  // A / F Luminous White & Blue-White Main Sequence
  if (firstChar === 'A' || firstChar === 'F' || teff >= 6000) {
    const isA = firstChar === 'A' || teff >= 7400;
    const sat = isA
      ? saturateRgb(0.74, 0.88, 1.0, 1.38)
      : saturateRgb(1.0, 0.94, 0.78, 1.32);
    const sz = isA
      ? Math.max(9.6, Math.min(12.0, 9.4 + sqrtR * 1.1))
      : Math.max(8.2, Math.min(10.2, 8.0 + sqrtR * 1.0));
    return { kind: 4, color: sat, size: sz, isBH: false, isSMBH: false };
  }

  // G / K Main Sequence
  if (firstChar === 'G' || firstChar === 'K' || teff >= 3700) {
    const isG = firstChar === 'G' || teff >= 5200;
    const sat = isG
      ? saturateRgb(1.0, 0.84, 0.28, 1.38)
      : saturateRgb(1.0, 0.56, 0.16, 1.42);
    const sz = isG
      ? Math.max(6.6, Math.min(8.4, 6.2 + sqrtR * 1.4))
      : Math.max(5.2, Math.min(6.8, 4.8 + sqrtR * 1.4));
    return { kind: 3, color: sat, size: sz, isBH: false, isSMBH: false };
  }

  // M Red Dwarf
  const mSat = saturateRgb(1.0, 0.26, 0.16, 1.42);
  const mSz = Math.max(3.6, Math.min(5.2, 3.3 + sqrtR * 1.8));
  return { kind: 2, color: mSat, size: mSz, isBH: false, isSMBH: false };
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
    const pStar = hStars[0];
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
    if (pCls.isBH || pCls.isSMBH) {
      totalBH += 1;
    } else {
      totalStars += 1;
    }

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

    const isBrightGiantOverlay = pCls.kind === 5 || (pCls.kind === 6 && sys.lumLsun > 40);
    if (isBrightGiantOverlay) totalGiants += 1;
  }

  // Subtle ambient background dust stars inside the sector volume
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

    // Primary star OR dedicated black hole event horizon sprite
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

    // Companion stars offset gently in 3D around the primary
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

    // Hero diffraction-spike overlay only for true bright O/B & luminous giants/supergiants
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
    starSizes[sPtr] = 1.4 + dustStarRand() * 1.4;
    starKinds[sPtr] = 0;
    starSystemIndices[sPtr] = -1;
    sPtr++;
  }

  // 3D Hyperlanes & Wormholes connecting exact (x, y, z) system coordinates
  const validLanes = hyperlanes.filter(
    (l) => !l.isWormhole && byId.has(l.sourceId) && byId.has(l.targetId)
  );
  const validWormholes = hyperlanes.filter(
    (l) => l.isWormhole && byId.has(l.sourceId) && byId.has(l.targetId)
  );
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

  const wormholePositions = new Float32Array(
    validWormholes.length * WORMHOLE_ARCH_SEGMENTS * 2 * 3
  );
  const wormholeColors = new Float32Array(
    validWormholes.length * WORMHOLE_ARCH_SEGMENTS * 2 * 3
  );
  let whPtr = 0;
  for (let i = 0; i < validWormholes.length; i++) {
    const lane = validWormholes[i];
    const src = byId.get(lane.sourceId)!;
    const tgt = byId.get(lane.targetId)!;
    whPtr = sampleWormholeArchSegments(
      src,
      tgt,
      lane.id,
      wormholePositions,
      wormholeColors,
      whPtr,
      WORMHOLE_ARCH_SEGMENTS
    );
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

  // Volumetric 3D background clouds: ALL sectors receive subtle ambient ISM clouds;
  // nebula sectors receive much denser, brighter, multi-layered emission clouds & dust lanes.
  const nebRand = mulberry32(gridData.config.seed ^ 0x85ebca6b);
  const isDenseNebula = Boolean(gridData.hasNebula);
  let blobs = isDenseNebula && gridData.nebula?.blobs ? gridData.nebula.blobs : [];
  let dustLanes = isDenseNebula && gridData.nebula?.dustLanes ? gridData.nebula.dustLanes : [];

  if (blobs.length === 0 || dustLanes.length === 0) {
    const baseHex = gridData.config.galaxyColorHex || gridData.integratedColorHex || '#38bdf8';
    const [br, bg, bb] = hexToRgb(baseHex);
    const toHex = (r: number, g: number, b: number) =>
      `#${[r, g, b]
        .map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0'))
        .join('')}`;
    const fallbackCore = [
      toHex((br + 24) * 1.06, (bg + 24) * 1.06, (bb + 24) * 1.06),
      toHex(br + 22, bg + 6, bb - 14),
      toHex(br - 14, bg + 8, bb + 24),
      baseHex,
    ];
    const fallbackMid = [
      toHex(br * 0.56, bg * 0.56, bb * 0.56),
      toHex((br + 12) * 0.52, (bg - 6) * 0.52, (bb - 8) * 0.52),
      toHex((br - 8) * 0.58, (bg + 4) * 0.58, (bb + 14) * 0.58),
      toHex(br * 0.44, bg * 0.44, bb * 0.44),
    ];
    const spanR = baseRadius * (isDenseNebula ? 0.65 : 0.72);
    if (blobs.length === 0) {
      const blobCount = isDenseNebula ? 12 : 5;
      blobs = Array.from({ length: blobCount }, (_, idx) => {
        const ang = nebRand() * Math.PI * 2;
        const rad = Math.sqrt(nebRand()) * spanR;
        return {
          cx: hexCenterX + Math.cos(ang) * rad,
          cy: hexCenterY + Math.sin(ang) * rad,
          rx: baseRadius * (isDenseNebula ? 0.28 + nebRand() * 0.34 : 0.32 + nebRand() * 0.36),
          ry: baseRadius * (isDenseNebula ? 0.20 + nebRand() * 0.28 : 0.24 + nebRand() * 0.30),
          rotation: nebRand() * 360,
          coreColor: fallbackCore[idx % fallbackCore.length],
          midColor: fallbackMid[idx % fallbackMid.length],
          opacity: isDenseNebula ? 0.48 + nebRand() * 0.26 : 0.16 + nebRand() * 0.12,
        };
      });
    }
    if (dustLanes.length === 0) {
      const laneCount = isDenseNebula ? 6 : 2;
      dustLanes = Array.from({ length: laneCount }, () => {
        const a = nebRand() * Math.PI * 2;
        const r1 = (0.15 + nebRand() * 0.55) * spanR;
        const x1 = hexCenterX + Math.cos(a) * r1;
        const y1 = hexCenterY + Math.sin(a) * r1;
        const len = baseRadius * (0.55 + nebRand() * 0.5);
        const dir = a + Math.PI * (0.65 + nebRand() * 0.7);
        const x2 = x1 + Math.cos(dir) * len;
        const y2 = y1 + Math.sin(dir) * len;
        return {
          x1,
          y1,
          x2,
          y2,
          cx: (x1 + x2) * 0.5 + (nebRand() - 0.5) * baseRadius * 0.3,
          cy: (y1 + y2) * 0.5 + (nebRand() - 0.5) * baseRadius * 0.3,
          strokeWidth: baseRadius * (isDenseNebula ? 0.08 + nebRand() * 0.08 : 0.06 + nebRand() * 0.05),
          opacity: isDenseNebula ? 0.65 : 0.28,
        };
      });
    }
  }

  const puffsPerBlob = isDenseNebula ? 26 : 9;
  const puffsPerDustLane = isDenseNebula ? 16 : 7;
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
    const rx = Math.max(12, blob.rx * scale);
    const ry = Math.max(12, blob.ry * scale);
    const baseSize = isDenseNebula
      ? Math.max(24, Math.min(52, (rx + ry) * 0.6))
      : Math.max(28, Math.min(54, (rx + ry) * 0.66));
    const bright = isDenseNebula
      ? Math.max(0.68, Math.min(1.12, (blob.opacity || 0.55) * 1.65))
      : Math.max(0.24, Math.min(0.38, (blob.opacity || 0.22) * 1.35));

    for (let p = 0; p < puffsPerBlob; p++) {
      const ang = nebRand() * Math.PI * 2;
      const rad = Math.sqrt(nebRand()) * 0.92;
      const lx = Math.cos(ang) * rad * rx;
      const lz = Math.sin(ang) * rad * ry;
      const wx = cx + lx * cosR - lz * sinR;
      const wz = cz + lx * sinR + lz * cosR;
      const wy = Math.max(-13, Math.min(13, gaussian(nebRand) * (isDenseNebula ? 5.2 : 6.0)));
      const t = Math.min(1, rad);
      gasPositions[gasPtr * 3] = wx;
      gasPositions[gasPtr * 3 + 1] = wy;
      gasPositions[gasPtr * 3 + 2] = wz;
      gasColors[gasPtr * 3] = (cr1 * (1 - t) + cr2 * t) * bright;
      gasColors[gasPtr * 3 + 1] = (cg1 * (1 - t) + cg2 * t) * bright;
      gasColors[gasPtr * 3 + 2] = (cb1 * (1 - t) + cb2 * t) * bright;
      gasSizes[gasPtr] = isDenseNebula
        ? Math.max(24, Math.min(52, baseSize * (0.62 + nebRand() * 0.55)))
        : Math.max(28, Math.min(54, baseSize * (0.72 + nebRand() * 0.45)));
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
    const baseSize = Math.max(14, Math.min(28, (lane.strokeWidth || 24) * scale * 0.72));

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

  // Re-center both gas & dust clouds on (0, 0) and clamp inside the pointy-topped hexagon footprint
  const SQRT3 = Math.sqrt(3);
  const clampInsideSectorHex = (x: number, z: number, maxHexR: number): [number, number] => {
    const wR = maxHexR * (SQRT3 * 0.5);
    const ax = Math.abs(x);
    const az = Math.abs(z);
    if (ax <= wR && az <= maxHexR && ax / SQRT3 + az <= maxHexR) {
      return [x, z];
    }
    const sW = ax > 1e-6 ? wR / ax : Infinity;
    const sZ = az > 1e-6 ? maxHexR / az : Infinity;
    const sD = ax / SQRT3 + az > 1e-6 ? maxHexR / (ax / SQRT3 + az) : Infinity;
    const k = Math.min(1, sW, sZ, sD);
    return [x * k, z * k];
  };

  if (gasPtr > 0) {
    let sumX = 0;
    let sumZ = 0;
    for (let i = 0; i < gasPtr; i++) {
      sumX += gasPositions[i * 3];
      sumZ += gasPositions[i * 3 + 2];
    }
    const meanX = sumX / gasPtr;
    const meanZ = sumZ / gasPtr;
    const maxGasR = SECTOR_3D_WORLD_RADIUS * 0.72;
    const maxDustR = SECTOR_3D_WORLD_RADIUS * 0.76;

    for (let i = 0; i < gasPtr; i++) {
      const [cx, cz] = clampInsideSectorHex(
        gasPositions[i * 3] - meanX,
        gasPositions[i * 3 + 2] - meanZ,
        maxGasR
      );
      gasPositions[i * 3] = cx;
      gasPositions[i * 3 + 2] = cz;
    }
    for (let i = 0; i < dustPtr; i++) {
      const [cx, cz] = clampInsideSectorHex(
        dustPositions[i * 3] - meanX,
        dustPositions[i * 3 + 2] - meanZ,
        maxDustR
      );
      dustPositions[i * 3] = cx;
      dustPositions[i * 3 + 2] = cz;
    }
  }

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

export const WORMHOLE_ARCH_SEGMENTS = 28;

/**
 * Deterministic arch orientation (+1 above plane, -1 below plane) keyed by lane ID
 * so base and highlighted wormhole arches always align identically.
 */
export function getWormholeArchSign(laneId: string): number {
  return (hashString(laneId) & 1) === 0 ? 1 : -1;
}

/**
 * Samples a curved 3D quadratic Bezier arch between two nodes into line-segment
 * vertex buffers (`segments * 2 * 3` floats written starting at `posOffset`).
 */
export function sampleWormholeArchSegments(
  src: { x: number; y: number; z: number },
  tgt: { x: number; y: number; z: number },
  laneId: string,
  positions: Float32Array | number[],
  colors: Float32Array | number[],
  posOffset: number,
  segments: number = WORMHOLE_ARCH_SEGMENTS,
  highlightColor?: [number, number, number]
): number {
  const dist3D = Math.hypot(tgt.x - src.x, tgt.y - src.y, tgt.z - src.z);
  const archY = getWormholeArchSign(laneId) * Math.min(44, Math.max(12, dist3D * 0.24));
  const ctrlX = (src.x + tgt.x) * 0.5;
  const ctrlY = (src.y + tgt.y) * 0.5 + archY;
  const ctrlZ = (src.z + tgt.z) * 0.5;

  const evalPos = (t: number): [number, number, number] => {
    const u = 1 - t;
    return [
      u * u * src.x + 2 * u * t * ctrlX + t * t * tgt.x,
      u * u * src.y + 2 * u * t * ctrlY + t * t * tgt.y,
      u * u * src.z + 2 * u * t * ctrlZ + t * t * tgt.z,
    ];
  };

  const evalCol = (t: number): [number, number, number] => {
    if (highlightColor) return highlightColor;
    // Electric violet endpoints -> magenta -> cyan-violet shimmer at the apex
    const crown = Math.sin(Math.PI * t);
    const mid = Math.sin(Math.PI * t) ** 2;
    const r = 0.66 + 0.25 * crown - 0.36 * mid;
    const g = 0.24 + 0.28 * crown + 0.42 * mid;
    const b = 0.98;
    return [r, g, b];
  };

  let ptr = posOffset;
  let prevP = evalPos(0);
  let prevC = evalCol(0);
  for (let s = 1; s <= segments; s++) {
    const t = s / segments;
    const curP = evalPos(t);
    const curC = evalCol(t);

    positions[ptr] = prevP[0];
    positions[ptr + 1] = prevP[1];
    positions[ptr + 2] = prevP[2];
    colors[ptr] = prevC[0];
    colors[ptr + 1] = prevC[1];
    colors[ptr + 2] = prevC[2];
    ptr += 3;

    positions[ptr] = curP[0];
    positions[ptr + 1] = curP[1];
    positions[ptr + 2] = curP[2];
    colors[ptr] = curC[0];
    colors[ptr + 1] = curC[1];
    colors[ptr + 2] = curC[2];
    ptr += 3;

    prevP = curP;
    prevC = curC;
  }
  return ptr;
}
