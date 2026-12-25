import type { SectorHexGridData } from '../../../core/data/sectorData';
import { hexToRgb } from '../../../core/math/colorUtils';
import { gaussian, hashString, hexToRgb01, mulberry32 } from './sector3DStarClassifier';

export const SECTOR_3D_WORLD_RADIUS = 110;
export const WORMHOLE_ARCH_SEGMENTS = 28;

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

export function getWormholeArchSign(laneId: string): number {
  return (hashString(laneId) & 1) === 0 ? 1 : -1;
}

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
    const crown = Math.sin(Math.PI * t);
    const mid = Math.sin(Math.PI * t) ** 2;
    return [0.66 + 0.25 * crown - 0.36 * mid, 0.24 + 0.28 * crown + 0.42 * mid, 0.98];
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

export function buildSector3DNebulaBuffers(
  gridData: SectorHexGridData,
  baseRadius: number,
  scale: number
) {
  const { hexCenterX, hexCenterY } = gridData;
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
          ry: baseRadius * (isDenseNebula ? 0.2 + nebRand() * 0.28 : 0.24 + nebRand() * 0.3),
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
      const t = Math.min(1, rad);
      gasPositions[gasPtr * 3] = cx + lx * cosR - lz * sinR;
      gasPositions[gasPtr * 3 + 1] = Math.max(-13, Math.min(13, gaussian(nebRand) * (isDenseNebula ? 5.2 : 6.0)));
      gasPositions[gasPtr * 3 + 2] = cz + lx * sinR + lz * cosR;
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
      dustPositions[dustPtr * 3] = inv * inv * x1 + 2 * inv * t * cx + t * t * x2 + (nebRand() - 0.5) * 4.5;
      dustPositions[dustPtr * 3 + 1] = Math.max(-3.8, Math.min(3.8, gaussian(nebRand) * 1.6));
      dustPositions[dustPtr * 3 + 2] = inv * inv * z1 + 2 * inv * t * cz + t * t * z2 + (nebRand() - 0.5) * 4.5;
      dustColors[dustPtr * 3] = 0.03 + nebRand() * 0.035;
      dustColors[dustPtr * 3 + 1] = 0.016 + nebRand() * 0.022;
      dustColors[dustPtr * 3 + 2] = 0.022 + nebRand() * 0.028;
      dustSizes[dustPtr] = baseSize * (0.72 + nebRand() * 0.55);
      dustSeeds[dustPtr] = nebRand() * 100.0;
      dustPtr++;
    }
  }

  const SQRT3 = Math.sqrt(3);
  const clampInsideSectorHex = (x: number, z: number, maxHexR: number): [number, number] => {
    const wR = maxHexR * (SQRT3 * 0.5);
    const ax = Math.abs(x);
    const az = Math.abs(z);
    if (ax <= wR && az <= maxHexR && ax / SQRT3 + az <= maxHexR) return [x, z];
    const k = Math.min(
      1,
      ax > 1e-6 ? wR / ax : Infinity,
      az > 1e-6 ? maxHexR / az : Infinity,
      ax / SQRT3 + az > 1e-6 ? maxHexR / (ax / SQRT3 + az) : Infinity
    );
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
      const [cx, cz] = clampInsideSectorHex(gasPositions[i * 3] - meanX, gasPositions[i * 3 + 2] - meanZ, maxGasR);
      gasPositions[i * 3] = cx;
      gasPositions[i * 3 + 2] = cz;
    }
    for (let i = 0; i < dustPtr; i++) {
      const [cx, cz] = clampInsideSectorHex(dustPositions[i * 3] - meanX, dustPositions[i * 3 + 2] - meanZ, maxDustR);
      dustPositions[i * 3] = cx;
      dustPositions[i * 3 + 2] = cz;
    }
  }

  return { gasPositions, gasColors, gasSizes, gasSeeds, gasCount: gasPtr, dustPositions, dustColors, dustSizes, dustSeeds, dustCount: dustPtr };
}
