/**
 * Zook Astro — Pure Adjacent Galaxy Sectors Generator
 *
 * Pure generation layer: ZERO Three.js, ZERO React, ZERO DOM dependencies.
 * Resolves the 6 odd-r pointy-topped neighbors around the active sector and
 * emits faded hex borders, stars (real cached systems when available, else
 * deterministic previews), and color/opacity-matched gas cloud puffs so
 * neighboring galaxy regions fade seamlessly across sector borders.
 */

import type { GalaxyGridData } from '../../../core/data/galaxyData';
import type { SectorHexGridData, SectorHexSystem } from '../../../core/data/sectorData';
import { hexToRgb } from '../../../core/math/colorUtils';

const SQRT3 = Math.sqrt(3);

export interface AdjacentSectorDescriptor {
  dirIndex: number;
  col: number;
  row: number;
  coord: string;
  name: string;
  seed: number;
  density: number;
  meanAge: number;
  ageRange: number;
  ageDistribution: 'normal' | 'uniform';
  metallicityMean: number;
  colorHex: string;
  opacity: number;
  hasNebula: boolean;
  region: string;
  offsetFactorX: number;
  offsetFactorZ: number;
  cachedSystems?: SectorHexSystem[] | null;
}

export interface AdjacentNeighbor3D {
  descriptor: AdjacentSectorDescriptor;
  worldX: number;
  worldZ: number;
  hexR: number;
}

export interface AdjacentSectors3DBuffers {
  hexLinePositions: Float32Array;
  starPositions: Float32Array;
  starColors: Float32Array;
  starSizes: Float32Array;
  starAlphas: Float32Array;
  starCount: number;
  gasPositions: Float32Array;
  gasColors: Float32Array;
  gasSizes: Float32Array;
  gasSeeds: Float32Array;
  gasCount: number;
  neighbors3D: AdjacentNeighbor3D[];
}

export interface Adjacent2DPreviewStar {
  x: number;
  y: number;
  r: number;
  color: string;
  opacity: number;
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

function hexToRgb01(hex: string): [number, number, number] {
  const [r, g, b] = hexToRgb(hex || '#38bdf8');
  return [r / 255, g / 255, b / 255];
}

function gaussian(rand: () => number): number {
  const u1 = Math.max(1e-6, rand());
  const u2 = rand();
  return Math.sqrt(-2 * Math.log(u1)) * Math.cos(u2 * Math.PI * 2);
}

function isInsidePointyHex(dx: number, dz: number, maxHexR: number): boolean {
  const wR = maxHexR * (SQRT3 * 0.5);
  const ax = Math.abs(dx);
  const az = Math.abs(dz);
  return ax <= wR && az <= maxHexR && ax / SQRT3 + az <= maxHexR;
}

/**
 * Exact odd-r pointy-topped 6-neighbor offsets matching `GalaxyGenApp` & `galaxy3DPointCloudGen`.
 */
export function getAdjacentHexCoords(
  col: number,
  row: number,
  maxCols: number,
  maxRows: number
): { dirIndex: number; col: number; row: number; offsetFactorX: number; offsetFactorZ: number }[] {
  const isOdd = row % 2 === 1;
  const defs = [
    { dirIndex: 0, dc: 1, dr: 0, ox: SQRT3, oz: 0 }, // E
    { dirIndex: 1, dc: isOdd ? 1 : 0, dr: 1, ox: SQRT3 * 0.5, oz: 1.5 }, // SE
    { dirIndex: 2, dc: isOdd ? 0 : -1, dr: 1, ox: -SQRT3 * 0.5, oz: 1.5 }, // SW
    { dirIndex: 3, dc: -1, dr: 0, ox: -SQRT3, oz: 0 }, // W
    { dirIndex: 4, dc: isOdd ? 0 : -1, dr: -1, ox: -SQRT3 * 0.5, oz: -1.5 }, // NW
    { dirIndex: 5, dc: isOdd ? 1 : 0, dr: -1, ox: SQRT3 * 0.5, oz: -1.5 }, // NE
  ];

  const out: { dirIndex: number; col: number; row: number; offsetFactorX: number; offsetFactorZ: number }[] = [];
  for (const d of defs) {
    const nc = col + d.dc;
    const nr = row + d.dr;
    if (nc >= 1 && nc <= maxCols && nr >= 1 && nr <= maxRows) {
      out.push({ dirIndex: d.dirIndex, col: nc, row: nr, offsetFactorX: d.ox, offsetFactorZ: d.oz });
    }
  }
  return out;
}

export function resolveAdjacentSectors(
  coord: string | undefined,
  galaxyData: GalaxyGridData,
  getCachedByCoord: (coord: string, seed: number) => SectorHexGridData | null
): AdjacentSectorDescriptor[] {
  const { columns, rows } = galaxyData.config;
  let col = 25;
  let row = 25;
  if (coord && /^\d{4}$/.test(coord.trim())) {
    const parsedCol = parseInt(coord.slice(0, 2), 10);
    const parsedRow = parseInt(coord.slice(2, 4), 10);
    if (parsedCol >= 1 && parsedCol <= columns && parsedRow >= 1 && parsedRow <= rows) {
      col = parsedCol;
      row = parsedRow;
    }
  }

  const byCoord = new Map(galaxyData.sectors.map((s) => [s.coord, s]));
  const adjCoords = getAdjacentHexCoords(col, row, columns, rows);
  const results: AdjacentSectorDescriptor[] = [];

  for (const a of adjCoords) {
    const key = `${String(a.col).padStart(2, '0')}${String(a.row).padStart(2, '0')}`;
    const sec = byCoord.get(key);
    if (!sec) continue;
    const cached = getCachedByCoord(sec.coord, sec.seed);
    results.push({
      dirIndex: a.dirIndex,
      col: sec.col,
      row: sec.row,
      coord: sec.coord,
      name: sec.name,
      seed: sec.seed,
      density: sec.density,
      meanAge: sec.meanAge,
      ageRange: sec.ageRange,
      ageDistribution: sec.ageDistribution,
      metallicityMean: sec.metallicityMean,
      colorHex: sec.colorHex,
      opacity: sec.opacity,
      hasNebula: sec.hasNebula,
      region: sec.region,
      offsetFactorX: a.offsetFactorX,
      offsetFactorZ: a.offsetFactorZ,
      cachedSystems: cached?.systems ?? null,
    });
  }

  return results;
}

/**
 * Generates deterministic faded 3D hex borders, stars, and gas clouds for the 6 neighbors.
 */
export function generateAdjacentSectors3D(
  neighbors: AdjacentSectorDescriptor[],
  centerHexRadius3D: number,
  sectorScale: number,
  sectorHexCenterX: number,
  sectorHexCenterY: number
): AdjacentSectors3DBuffers {
  const hexLinePositions = new Float32Array(neighbors.length * 12 * 3);
  const neighbors3D: AdjacentNeighbor3D[] = [];

  const starPosArr: number[] = [];
  const starColArr: number[] = [];
  const starSizeArr: number[] = [];
  const starAlphaArr: number[] = [];

  const gasPosArr: number[] = [];
  const gasColArr: number[] = [];
  const gasSizeArr: number[] = [];
  const gasSeedArr: number[] = [];

  let hPtr = 0;

  for (let n = 0; n < neighbors.length; n++) {
    const nb = neighbors[n];
    const worldX = nb.offsetFactorX * centerHexRadius3D;
    const worldZ = nb.offsetFactorZ * centerHexRadius3D;
    neighbors3D.push({ descriptor: nb, worldX, worldZ, hexR: centerHexRadius3D });

    // Emit pointy-topped hex border at y = 0
    for (let e = 0; e < 6; e++) {
      const a0 = ((60 * e - 30) * Math.PI) / 180;
      const a1 = ((60 * (e + 1) - 30) * Math.PI) / 180;
      hexLinePositions[hPtr++] = worldX + centerHexRadius3D * Math.cos(a0);
      hexLinePositions[hPtr++] = 0;
      hexLinePositions[hPtr++] = worldZ + centerHexRadius3D * Math.sin(a0);
      hexLinePositions[hPtr++] = worldX + centerHexRadius3D * Math.cos(a1);
      hexLinePositions[hPtr++] = 0;
      hexLinePositions[hPtr++] = worldZ + centerHexRadius3D * Math.sin(a1);
    }

    const rand = mulberry32((nb.seed ^ 0x7f4a7c15) >>> 0);
    const [cr, cg, cb] = hexToRgb01(nb.colorHex);
    const maxDistFromOrigin = Math.max(1, centerHexRadius3D * 2.6);

    // Real cached systems when available, otherwise deterministic preview stars
    if (nb.cachedSystems && nb.cachedSystems.length > 0) {
      const maxSys = Math.min(nb.cachedSystems.length, 220);
      const stride = nb.cachedSystems.length / maxSys;
      for (let k = 0; k < maxSys; k++) {
        const sys = nb.cachedSystems[Math.floor(k * stride)];
        const lx = (sys.x - sectorHexCenterX) * sectorScale;
        const lz = (sys.y - sectorHexCenterY) * sectorScale;
        const ly = typeof sys.z === 'number' ? sys.z * sectorScale : Math.max(-9, Math.min(9, gaussian(rand) * 3.8));
        const wx = worldX + lx;
        const wz = worldZ + lz;
        const distNorm = Math.min(1, Math.hypot(wx, wz) / maxDistFromOrigin);
        const alpha = Math.max(0.14, 0.34 * (1 - distNorm * 0.55));
        const [sr, sg, sb] = hexToRgb01(sys.colorHex || nb.colorHex);
        starPosArr.push(wx, ly, wz);
        starColArr.push(sr, sg, sb);
        starSizeArr.push(Math.max(2.6, Math.min(7.5, 3.0 + Math.log10(Math.max(0.1, sys.lumLsun || 1) + 1) * 1.4)));
        starAlphaArr.push(alpha);
      }
    } else if (nb.density > 0.01) {
      const previewCount = Math.min(120, Math.max(6, Math.round(nb.density * 85)));
      const innerR = centerHexRadius3D * 0.90;
      for (let k = 0; k < previewCount; k++) {
        let lx = 0;
        let lz = 0;
        for (let attempt = 0; attempt < 6; attempt++) {
          const cx = (rand() * 2 - 1) * innerR * (SQRT3 * 0.5);
          const cz = (rand() * 2 - 1) * innerR;
          if (isInsidePointyHex(cx, cz, innerR)) {
            lx = cx;
            lz = cz;
            break;
          }
        }
        const ly = Math.max(-9, Math.min(9, gaussian(rand) * 3.8));
        const wx = worldX + lx;
        const wz = worldZ + lz;
        const distNorm = Math.min(1, Math.hypot(wx, wz) / maxDistFromOrigin);
        const alpha = Math.max(0.14, 0.32 * (1 - distNorm * 0.58));
        const jitter = (rand() - 0.5) * 0.24;
        const lum = 0.72 + rand() * 0.28;
        starPosArr.push(wx, ly, wz);
        starColArr.push(
          Math.max(0.12, Math.min(1, (cr + jitter) * lum)),
          Math.max(0.12, Math.min(1, (cg + jitter * 0.35) * lum)),
          Math.max(0.12, Math.min(1, (cb - jitter) * lum))
        );
        starSizeArr.push(rand() > 0.9 ? 5.2 + rand() * 2.2 : 2.6 + rand() * 2.0);
        starAlphaArr.push(alpha);
      }
    }

    // Soft faded gas clouds tinted by neighbor's galaxy color & opacity
    // All non-empty neighbors get subtle ambient ISM clouds; nebula sectors are much denser.
    if (nb.density > 0.005) {
      const puffCount = nb.hasNebula ? 18 : 6;
      const cloudR = centerHexRadius3D * 0.58;
      const bright = nb.hasNebula
        ? Math.max(0.42, Math.min(0.95, nb.opacity * 1.05))
        : Math.max(0.10, Math.min(0.30, nb.opacity * 0.34));
      for (let p = 0; p < puffCount; p++) {
        const ang = rand() * Math.PI * 2;
        const rad = Math.sqrt(rand()) * cloudR;
        const gx = worldX + Math.cos(ang) * rad;
        const gz = worldZ + Math.sin(ang) * rad;
        const gy = Math.max(-10, Math.min(10, gaussian(rand) * 4.2));
        gasPosArr.push(gx, gy, gz);
        gasColArr.push(cr * bright, cg * bright, cb * bright);
        gasSizeArr.push(centerHexRadius3D * (0.34 + rand() * 0.26));
        gasSeedArr.push(rand() * 100.0);
      }
    }
  }

  return {
    hexLinePositions,
    starPositions: new Float32Array(starPosArr),
    starColors: new Float32Array(starColArr),
    starSizes: new Float32Array(starSizeArr),
    starAlphas: new Float32Array(starAlphaArr),
    starCount: starAlphaArr.length,
    gasPositions: new Float32Array(gasPosArr),
    gasColors: new Float32Array(gasColArr),
    gasSizes: new Float32Array(gasSizeArr),
    gasSeeds: new Float32Array(gasSeedArr),
    gasCount: gasSeedArr.length,
    neighbors3D,
  };
}

/**
 * Generates lightweight faded 2D preview stars for an adjacent hex in SVG mode.
 */
export function generateAdjacent2DPreviewStars(
  neighbor: AdjacentSectorDescriptor,
  cx: number,
  cy: number,
  hexR: number,
  sectorHexCenterX: number,
  sectorHexCenterY: number
): Adjacent2DPreviewStar[] {
  const out: Adjacent2DPreviewStar[] = [];
  if (neighbor.cachedSystems && neighbor.cachedSystems.length > 0) {
    const maxN = Math.min(70, neighbor.cachedSystems.length);
    const stride = neighbor.cachedSystems.length / maxN;
    for (let i = 0; i < maxN; i++) {
      const sys = neighbor.cachedSystems[Math.floor(i * stride)];
      out.push({
        x: cx + (sys.x - sectorHexCenterX),
        y: cy + (sys.y - sectorHexCenterY),
        r: Math.max(2.0, Math.min(5.2, 2.2 + Math.log10(Math.max(0.1, sys.lumLsun || 1) + 1) * 1.1)),
        color: sys.colorHex || neighbor.colorHex,
        opacity: 0.72,
      });
    }
    return out;
  }

  if (neighbor.density <= 0.01) return out;
  const rand = mulberry32((neighbor.seed ^ 0x517cc1b7) >>> 0);
  const count = Math.min(70, Math.max(4, Math.round(neighbor.density * 52)));
  const innerR = hexR * 0.88;
  for (let i = 0; i < count; i++) {
    let lx = 0;
    let ly = 0;
    for (let attempt = 0; attempt < 6; attempt++) {
      const px = (rand() * 2 - 1) * innerR * (SQRT3 * 0.5);
      const py = (rand() * 2 - 1) * innerR;
      if (isInsidePointyHex(px, py, innerR)) {
        lx = px;
        ly = py;
        break;
      }
    }
    out.push({
      x: cx + lx,
      y: cy + ly,
      r: rand() > 0.88 ? 4.2 : 2.2 + rand() * 1.6,
      color: neighbor.colorHex,
      opacity: 0.55 + rand() * 0.35,
    });
  }
  return out;
}
