/**
 * Zook Astro — Pure 2.5D/3D Galaxy Point-Cloud & Hex-Plane Generator
 *
 * Pure generation layer: ZERO Three.js, ZERO React, ZERO DOM dependencies.
 * Transforms renderer-agnostic `GalaxyGridData` into deterministic Float32Array
 * star, glow/nebula, luminous 3D gas cloud, dark dust lane, giant-star, and
 * hex-boundary buffers ready for any 3D backend.
 */

import type { GalaxyGridData, GalaxyMorphology } from '../../../core/data/galaxyData';
import { hexToRgb } from '../../../core/math/colorUtils';

function hexToRgb01(hex: string): [number, number, number] {
  const [r, g, b] = hexToRgb(hex);
  return [r / 255, g / 255, b / 255];
}

/**
 * Blends a sector's normal background RGB [0..1] with vivid electric magenta
 * and applies a contrast/vibrance curve so H-II nebulae pop crisply in 3D.
 */
function mixSectorWithMagenta(
  r: number,
  g: number,
  b: number,
  magentaWeight = 0.62
): [number, number, number] {
  const w = Math.max(0, Math.min(1, magentaWeight));
  const inv = 1 - w;
  const mr = r * inv + 1.0 * w;
  const mg = g * inv + 0.08 * w;
  const mb = b * inv + 0.8 * w;

  // Boost contrast & vibrance: deepen green relative to R/B and lift peak channels
  const peak = Math.max(mr, mg, mb, 1e-4);
  const lift = peak < 0.78 ? 0.88 / peak : 1.0;
  const cr = Math.min(1.0, Math.pow(Math.min(1.0, mr * lift), 0.92));
  const cg = Math.max(0.04, Math.min(0.88, Math.pow(Math.max(0.0, mg * lift), 1.38) * 0.78));
  const cb = Math.min(1.0, Math.pow(Math.min(1.0, mb * lift), 0.92));
  return [cr, cg, cb];
}

export const GALAXY_3D_HEX_RADIUS = 2.6;
const SQRT3 = Math.sqrt(3);
const HEX_WIDTH = SQRT3 * GALAXY_3D_HEX_RADIUS;
const COL_SPACING = HEX_WIDTH;
const ROW_SPACING = 1.5 * GALAXY_3D_HEX_RADIUS;

export interface Galaxy3DPointCloudData {
  starPositions: Float32Array;
  starColors: Float32Array;
  starSizes: Float32Array;
  glowPositions: Float32Array;
  glowColors: Float32Array;
  glowSizes: Float32Array;
  nebulaPositions: Float32Array;
  nebulaColors: Float32Array;
  nebulaSizes: Float32Array;
  gasPositions: Float32Array;
  gasColors: Float32Array;
  gasSizes: Float32Array;
  gasSeeds: Float32Array;
  dustPositions: Float32Array;
  dustColors: Float32Array;
  dustSizes: Float32Array;
  dustSeeds: Float32Array;
  giantPositions: Float32Array;
  giantColors: Float32Array;
  giantSizes: Float32Array;
  hexLinePositions: Float32Array;
  starCount: number;
  glowCount: number;
  nebulaCount: number;
  gasCount: number;
  dustCount: number;
  giantCount: number;
  worldRadius: number;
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

function gaussianPair(rand: () => number): [number, number] {
  const u1 = Math.max(1e-6, rand());
  const u2 = rand();
  const mag = Math.sqrt(-2 * Math.log(u1));
  return [mag * Math.cos(u2 * Math.PI * 2), mag * Math.sin(u2 * Math.PI * 2)];
}

/**
 * Exact 1:1 mapping from 1-indexed odd-r hex `(col, row)` onto centered XZ world plane.
 */
export function sectorToWorldXZ(
  col: number,
  row: number,
  columns: number,
  rows: number
): { x: number; z: number } {
  const totalW = (columns - 1) * COL_SPACING + HEX_WIDTH * 1.5;
  const totalH = (rows - 1) * ROW_SPACING + 2 * GALAXY_3D_HEX_RADIUS;
  const xOffset = row % 2 === 1 ? HEX_WIDTH * 0.5 : 0;
  const x = (col - 1) * COL_SPACING + GALAXY_3D_HEX_RADIUS + xOffset - totalW * 0.5;
  const z = (row - 1) * ROW_SPACING + GALAXY_3D_HEX_RADIUS - totalH * 0.5;
  return { x, z };
}

/**
 * Inverse O(1) lookup from XZ plane intersection point to sector coord string (e.g. "2525").
 */
export function worldXZToSectorCoord(
  x: number,
  z: number,
  columns: number,
  rows: number
): string | null {
  const totalW = (columns - 1) * COL_SPACING + HEX_WIDTH * 1.5;
  const totalH = (rows - 1) * ROW_SPACING + 2 * GALAXY_3D_HEX_RADIUS;
  const lz = z + totalH * 0.5 - GALAXY_3D_HEX_RADIUS;
  const rowApprox = Math.round(lz / ROW_SPACING) + 1;

  let bestCoord: string | null = null;
  let bestDistSq = GALAXY_3D_HEX_RADIUS * GALAXY_3D_HEX_RADIUS * 1.15;

  for (let dr = -1; dr <= 1; dr++) {
    const r = rowApprox + dr;
    if (r < 1 || r > rows) continue;
    const xOffset = r % 2 === 1 ? HEX_WIDTH * 0.5 : 0;
    const lx = x + totalW * 0.5 - GALAXY_3D_HEX_RADIUS - xOffset;
    const colApprox = Math.round(lx / COL_SPACING) + 1;
    for (let dc = -1; dc <= 1; dc++) {
      const c = colApprox + dc;
      if (c < 1 || c > columns) continue;
      const center = sectorToWorldXZ(c, r, columns, rows);
      const dx = x - center.x;
      const dz = z - center.z;
      const dSq = dx * dx + dz * dz;
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        bestCoord = `${String(c).padStart(2, '0')}${String(r).padStart(2, '0')}`;
      }
    }
  }
  return bestCoord;
}

/**
 * Builds a closed pointy-topped hexagon outline (12 vertices = 6 line segments) at `y`.
 */
export function buildHexRingPositions(
  cx: number,
  cz: number,
  radius: number,
  y: number
): Float32Array {
  const out = new Float32Array(12 * 3);
  let ptr = 0;
  for (let i = 0; i < 6; i++) {
    const a0 = ((60 * i - 30) * Math.PI) / 180;
    const a1 = ((60 * (i + 1) - 30) * Math.PI) / 180;
    out[ptr++] = cx + radius * Math.cos(a0);
    out[ptr++] = y;
    out[ptr++] = cz + radius * Math.sin(a0);
    out[ptr++] = cx + radius * Math.cos(a1);
    out[ptr++] = y;
    out[ptr++] = cz + radius * Math.sin(a1);
  }
  return out;
}

export function verticalScaleHeight(
  rNorm: number,
  morphology: GalaxyMorphology,
  coreRadiusFraction: number
): number {
  if (morphology === 'empty') return 0;
  const r = Math.max(0, Math.min(1.4, rNorm));
  const coreFrac = Math.max(0.08, coreRadiusFraction || 0.16);

  if (morphology === 'elliptical') {
    return 24.0 * Math.sqrt(Math.max(0.06, 1 - Math.min(0.94, r * r)));
  }
  if (morphology === 'irregular') {
    return 7.5 * (0.45 + 0.55 * Math.exp(-r * r * 1.4));
  }
  if (morphology === 'lenticular') {
    return 2.4 + 12.5 * Math.exp(-Math.pow(r / (coreFrac * 1.25), 2));
  }
  if (morphology === 'ring') {
    return 1.8 + 11.0 * Math.exp(-Math.pow(r / (coreFrac * 1.15), 2));
  }
  // Spiral & barred-spiral: razor-thin 2.5D disk with luminous central bulge
  const hDisk = 2.0;
  const hBulge = 13.5 * Math.exp(-Math.pow(r / (coreFrac * 1.2), 2));
  return hDisk + hBulge;
}

/**
 * Generates deterministic 2.5D/3D point-cloud and hex-grid line buffers from `GalaxyGridData`.
 */
export function generateGalaxy3DPointCloud(galaxyData: GalaxyGridData): Galaxy3DPointCloudData {
  const { config, sectors } = galaxyData;
  const { columns, rows, morphology, coreRadiusFraction } = config;
  const worldRadius = Math.max(columns * COL_SPACING, rows * ROW_SPACING) * 0.52;

  // Estimate buffers in two passes for tight TypedArray sizing
  const starCounts = new Int32Array(sectors.length);
  const gasCounts = new Int32Array(sectors.length);
  const dustCounts = new Int32Array(sectors.length);
  let totalStars = 0;
  let totalGlows = 0;
  let totalNebula = 0;
  let totalGas = 0;
  let totalDust = 0;
  let totalGiants = 0;

  const isDiskGalaxy =
    morphology === 'spiral' ||
    morphology === 'barred-spiral' ||
    morphology === 'lenticular' ||
    morphology === 'ring';

  for (let i = 0; i < sectors.length; i++) {
    const s = sectors[i];
    if (s.density < 0.025) continue;
    const count = Math.min(36, Math.max(4, Math.round(s.density * 14)));
    starCounts[i] = count;
    totalStars += count;
    totalGlows += s.hasNebula ? 2 : 1;
    if (s.hasNebula) {
      totalNebula += 2;
    }
    totalGiants += s.giantStars.length;

    if (morphology !== 'empty' && s.density >= 0.04) {
      const gN = (s.density >= 0.35 ? 3 : 2) + (s.hasNebula ? 2 : 0);
      gasCounts[i] = gN;
      totalGas += gN;
    }

    if (isDiskGalaxy && s.density >= 0.24 && s.rNorm >= coreRadiusFraction * 0.92) {
      const dN = s.density >= 0.58 ? 2 : 1;
      dustCounts[i] = dN;
      totalDust += dN;
    } else if (morphology === 'irregular' && s.density >= 0.24) {
      dustCounts[i] = 1;
      totalDust += 1;
    } else if (morphology === 'elliptical' && s.rNorm < 0.24 && s.density >= 0.35) {
      dustCounts[i] = 1;
      totalDust += 1;
    }
  }

  // Add subtle core glow & gas wisps for non-empty galaxies, plus slim midplane dust tendrils for disk galaxies
  const extraCoreGlows = morphology === 'empty' ? 0 : 12;
  const extraCoreGas = morphology === 'empty' ? 0 : 18;
  const extraMidplaneDust = isDiskGalaxy ? 75 : 0;
  totalGlows += extraCoreGlows;
  totalGas += extraCoreGas;
  totalDust += extraMidplaneDust;

  const starPositions = new Float32Array(totalStars * 3);
  const starColors = new Float32Array(totalStars * 3);
  const starSizes = new Float32Array(totalStars);

  const glowPositions = new Float32Array(totalGlows * 3);
  const glowColors = new Float32Array(totalGlows * 3);
  const glowSizes = new Float32Array(totalGlows);

  const nebulaPositions = new Float32Array(totalNebula * 3);
  const nebulaColors = new Float32Array(totalNebula * 3);
  const nebulaSizes = new Float32Array(totalNebula);

  const gasPositions = new Float32Array(totalGas * 3);
  const gasColors = new Float32Array(totalGas * 3);
  const gasSizes = new Float32Array(totalGas);
  const gasSeeds = new Float32Array(totalGas);

  const dustPositions = new Float32Array(totalDust * 3);
  const dustColors = new Float32Array(totalDust * 3);
  const dustSizes = new Float32Array(totalDust);
  const dustSeeds = new Float32Array(totalDust);

  const giantPositions = new Float32Array(totalGiants * 3);
  const giantColors = new Float32Array(totalGiants * 3);
  const giantSizes = new Float32Array(totalGiants);

  // Deduplicated-free crisp hex plane segments (2,500 * 6 segments * 2 verts = 30k verts; ultra fast on GPU)
  const hexLinePositions = new Float32Array(sectors.length * 12 * 3);

  let sPtr = 0;
  let gPtr = 0;
  let nPtr = 0;
  let gasPtr = 0;
  let dustPtr = 0;
  let giPtr = 0;
  let hPtr = 0;

  const coreRand = mulberry32(config.seed ^ 0x9e3779b9);
  for (let k = 0; k < extraCoreGlows; k++) {
    const [gx, gz] = gaussianPair(coreRand);
    const [gy] = gaussianPair(coreRand);
    const spread = coreRadiusFraction * worldRadius * 0.28;
    glowPositions[gPtr * 3] = gx * spread;
    glowPositions[gPtr * 3 + 1] = gy * (morphology === 'elliptical' ? 8.5 : 4.2);
    glowPositions[gPtr * 3 + 2] = gz * spread;
    glowColors[gPtr * 3] = 1.0;
    glowColors[gPtr * 3 + 1] = morphology === 'elliptical' ? 0.72 : 0.78;
    glowColors[gPtr * 3 + 2] = morphology === 'elliptical' ? 0.42 : 0.48;
    glowSizes[gPtr] = 24 + coreRand() * 22;
    gPtr++;
  }

  // Warm golden/amber volumetric core-bulge gas wisps
  for (let k = 0; k < extraCoreGas; k++) {
    const [gx, gz] = gaussianPair(coreRand);
    const [gy] = gaussianPair(coreRand);
    const spread = coreRadiusFraction * worldRadius * 0.34;
    gasPositions[gasPtr * 3] = gx * spread;
    gasPositions[gasPtr * 3 + 1] = gy * (morphology === 'elliptical' ? 9.5 : 3.6);
    gasPositions[gasPtr * 3 + 2] = gz * spread;
    gasColors[gasPtr * 3] = 0.96 + coreRand() * 0.04;
    gasColors[gasPtr * 3 + 1] = 0.68 + coreRand() * 0.16;
    gasColors[gasPtr * 3 + 2] = 0.36 + coreRand() * 0.2;
    gasSizes[gasPtr] = 30 + coreRand() * 22;
    gasSeeds[gasPtr] = coreRand() * 100.0;
    gasPtr++;
  }

  // Slim equatorial midplane dark dust tendrils so edge-on views stay crisp without muddying top-down
  const dustBandRand = mulberry32(config.seed ^ 0x517cc1b7);
  for (let k = 0; k < extraMidplaneDust; k++) {
    const rNorm = 0.14 + Math.pow(dustBandRand(), 0.9) * 0.68;
    const theta = dustBandRand() * Math.PI * 2;
    const rWorld = rNorm * worldRadius * 0.96;
    const yClamped = Math.max(-0.85, Math.min(0.85, gaussianPair(dustBandRand)[0] * 0.38));
    dustPositions[dustPtr * 3] = Math.cos(theta) * rWorld;
    dustPositions[dustPtr * 3 + 1] = yClamped;
    dustPositions[dustPtr * 3 + 2] = Math.sin(theta) * rWorld;
    dustColors[dustPtr * 3] = 0.025 + dustBandRand() * 0.032;
    dustColors[dustPtr * 3 + 1] = 0.014 + dustBandRand() * 0.022;
    dustColors[dustPtr * 3 + 2] = 0.018 + dustBandRand() * 0.026;
    dustSizes[dustPtr] = 8 + dustBandRand() * 6;
    dustSeeds[dustPtr] = dustBandRand() * 100.0;
    dustPtr++;
  }

  for (let i = 0; i < sectors.length; i++) {
    const s = sectors[i];
    const center = sectorToWorldXZ(s.col, s.row, columns, rows);

    // Emit hex outline on y = 0.05
    for (let e = 0; e < 6; e++) {
      const a0 = ((60 * e - 30) * Math.PI) / 180;
      const a1 = ((60 * (e + 1) - 30) * Math.PI) / 180;
      hexLinePositions[hPtr++] = center.x + GALAXY_3D_HEX_RADIUS * Math.cos(a0);
      hexLinePositions[hPtr++] = 0.05;
      hexLinePositions[hPtr++] = center.z + GALAXY_3D_HEX_RADIUS * Math.sin(a0);
      hexLinePositions[hPtr++] = center.x + GALAXY_3D_HEX_RADIUS * Math.cos(a1);
      hexLinePositions[hPtr++] = 0.05;
      hexLinePositions[hPtr++] = center.z + GALAXY_3D_HEX_RADIUS * Math.sin(a1);
    }

    const starN = starCounts[i];
    if (starN <= 0) continue;

    const rand = mulberry32(s.seed ^ (i * 2654435761));
    const [cr, cg, cb] = hexToRgb01(s.colorHex);
    const sigY = verticalScaleHeight(s.rNorm, morphology, coreRadiusFraction);

    // Volumetric sector glow cloud
    glowPositions[gPtr * 3] = center.x + (rand() - 0.5) * 1.6;
    glowPositions[gPtr * 3 + 1] = gaussianPair(rand)[0] * sigY * 0.45;
    glowPositions[gPtr * 3 + 2] = center.z + (rand() - 0.5) * 1.6;
    const glowBright = Math.min(1.0, 0.24 + s.opacity * 0.68);
    glowColors[gPtr * 3] = cr * glowBright;
    glowColors[gPtr * 3 + 1] = cg * glowBright;
    glowColors[gPtr * 3 + 2] = cb * glowBright;
    glowSizes[gPtr] = 10.5 + Math.min(16, s.density * 6.5);
    gPtr++;

    // Extra magenta-blended H II emission nebula sprite + dedicated high-contrast knots
    if (s.hasNebula) {
      const [nr, ng, nb] = mixSectorWithMagenta(cr, cg, cb, 0.62);
      glowPositions[gPtr * 3] = center.x + (rand() - 0.5) * 2.2;
      glowPositions[gPtr * 3 + 1] = gaussianPair(rand)[0] * sigY * 0.35;
      glowPositions[gPtr * 3 + 2] = center.z + (rand() - 0.5) * 2.2;
      glowColors[gPtr * 3] = nr;
      glowColors[gPtr * 3 + 1] = ng;
      glowColors[gPtr * 3 + 2] = nb;
      glowSizes[gPtr] = 16 + rand() * 8;
      gPtr++;

      // Knot 0: tight bright luminous core mixing sector color + magenta
      const [k0r, k0g, k0b] = mixSectorWithMagenta(cr, cg, cb, 0.58);
      nebulaPositions[nPtr * 3] = center.x + (rand() - 0.5) * 1.4;
      nebulaPositions[nPtr * 3 + 1] = gaussianPair(rand)[0] * sigY * 0.28;
      nebulaPositions[nPtr * 3 + 2] = center.z + (rand() - 0.5) * 1.4;
      nebulaColors[nPtr * 3] = Math.min(1.0, k0r * 1.12);
      nebulaColors[nPtr * 3 + 1] = Math.min(1.0, k0g * 1.12);
      nebulaColors[nPtr * 3 + 2] = Math.min(1.0, k0b * 1.12);
      nebulaSizes[nPtr] = 12.5 + rand() * 5.0;
      nPtr++;

      // Knot 1: broader high-contrast H-II halo with stronger magenta mix
      const [k1r, k1g, k1b] = mixSectorWithMagenta(cr, cg, cb, 0.72);
      nebulaPositions[nPtr * 3] = center.x + (rand() - 0.5) * 2.8;
      nebulaPositions[nPtr * 3 + 1] = gaussianPair(rand)[0] * sigY * 0.38;
      nebulaPositions[nPtr * 3 + 2] = center.z + (rand() - 0.5) * 2.8;
      nebulaColors[nPtr * 3] = k1r;
      nebulaColors[nPtr * 3 + 1] = k1g;
      nebulaColors[nPtr * 3 + 2] = k1b;
      nebulaSizes[nPtr] = 20.5 + rand() * 8.5;
      nPtr++;
    }

    // Layered 3D luminous gas clouds with arm-appropriate tinting
    const gasN = gasCounts[i];
    if (gasN > 0) {
      const baseGasCount = gasN - (s.hasNebula ? 2 : 0);
      const isOuterYoung = s.rNorm > 0.45 && s.meanAge < 6.0;
      const isInnerCore = s.rNorm < 0.25;
      const tintR = isOuterYoung ? 0.38 : isInnerCore ? 1.0 : cr;
      const tintG = isOuterYoung ? 0.78 : isInnerCore ? 0.74 : cg;
      const tintB = isOuterYoung ? 1.0 : isInnerCore ? 0.36 : cb;
      const mixAmt = isOuterYoung ? 0.48 : isInnerCore ? 0.42 : 0.0;
      const baseR = cr * (1 - mixAmt) + tintR * mixAmt;
      const baseG = cg * (1 - mixAmt) + tintG * mixAmt;
      const baseB = cb * (1 - mixAmt) + tintB * mixAmt;
      const gasBoost = Math.min(1.0, 0.38 + s.density * 0.62);

      for (let g = 0; g < baseGasCount; g++) {
        gasPositions[gasPtr * 3] = center.x + (rand() - 0.5) * GALAXY_3D_HEX_RADIUS * 1.9;
        gasPositions[gasPtr * 3 + 1] = gaussianPair(rand)[0] * sigY * 0.42;
        gasPositions[gasPtr * 3 + 2] = center.z + (rand() - 0.5) * GALAXY_3D_HEX_RADIUS * 1.9;
        const j = (rand() - 0.5) * 0.14;
        gasColors[gasPtr * 3] = Math.max(0.05, Math.min(1.0, (baseR + j) * gasBoost));
        gasColors[gasPtr * 3 + 1] = Math.max(0.05, Math.min(1.0, (baseG + j * 0.5) * gasBoost));
        gasColors[gasPtr * 3 + 2] = Math.max(0.05, Math.min(1.0, (baseB - j * 0.5) * gasBoost));
        gasSizes[gasPtr] = 14 + rand() * 11 + Math.min(5, s.density * 5);
        gasSeeds[gasPtr] = rand() * 100.0;
        gasPtr++;
      }

      // High-contrast sector-color + magenta ionized H-II filaments for nebula sectors
      if (s.hasNebula) {
        for (let g = 0; g < 2; g++) {
          gasPositions[gasPtr * 3] = center.x + (rand() - 0.5) * GALAXY_3D_HEX_RADIUS * 2.2;
          gasPositions[gasPtr * 3 + 1] = gaussianPair(rand)[0] * sigY * 0.42;
          gasPositions[gasPtr * 3 + 2] = center.z + (rand() - 0.5) * GALAXY_3D_HEX_RADIUS * 2.2;
          const [pr, pg, pb] = mixSectorWithMagenta(baseR, baseG, baseB, g === 0 ? 0.56 : 0.72);
          gasColors[gasPtr * 3] = pr;
          gasColors[gasPtr * 3 + 1] = pg;
          gasColors[gasPtr * 3 + 2] = pb;
          gasSizes[gasPtr] = 20 + rand() * 14;
          gasSeeds[gasPtr] = rand() * 100.0;
          gasPtr++;
        }
      }
    }

    // Dark interstellar dust lanes hugging inner/trailing spiral arm edges & equatorial plane
    const dustN = dustCounts[i];
    if (dustN > 0) {
      const sigYDust =
        morphology === 'irregular'
          ? 2.6
          : morphology === 'elliptical'
          ? 1.6
          : 0.75 + 0.55 * Math.exp(-s.rNorm * 2.2);
      const baseX = center.x;
      const baseZ = center.z;
      const cosOff = isDiskGalaxy ? Math.cos(-0.07) : 1;
      const sinOff = isDiskGalaxy ? Math.sin(-0.07) : 0;
      const dustCx = baseX * cosOff - baseZ * sinOff;
      const dustCz = baseX * sinOff + baseZ * cosOff;

      for (let d = 0; d < dustN; d++) {
        dustPositions[dustPtr * 3] = dustCx + (rand() - 0.5) * GALAXY_3D_HEX_RADIUS * 1.8;
        dustPositions[dustPtr * 3 + 1] = gaussianPair(rand)[0] * sigYDust;
        dustPositions[dustPtr * 3 + 2] = dustCz + (rand() - 0.5) * GALAXY_3D_HEX_RADIUS * 1.8;
        dustColors[dustPtr * 3] = 0.025 + rand() * 0.035;
        dustColors[dustPtr * 3 + 1] = 0.014 + rand() * 0.02;
        dustColors[dustPtr * 3 + 2] = 0.018 + rand() * 0.024;
        dustSizes[dustPtr] = 8 + rand() * 7;
        dustSeeds[dustPtr] = rand() * 100.0;
        dustPtr++;
      }
    }

    // Scatter deterministic stars inside the hex footprint and 2.5D vertical scale height
    for (let k = 0; k < starN; k++) {
      const ang = rand() * Math.PI * 2;
      const rad = Math.sqrt(rand()) * GALAXY_3D_HEX_RADIUS * 1.08;
      const [gy] = gaussianPair(rand);
      starPositions[sPtr * 3] = center.x + Math.cos(ang) * rad;
      starPositions[sPtr * 3 + 1] = gy * sigY;
      starPositions[sPtr * 3 + 2] = center.z + Math.sin(ang) * rad;

      // Subtle per-star spectral variation around the sector's integrated color
      const tempJitter = (rand() - 0.5) * 0.22;
      const lum = 0.58 + rand() * 0.42;
      starColors[sPtr * 3] = Math.max(0.1, Math.min(1.0, (cr + tempJitter) * lum));
      starColors[sPtr * 3 + 1] = Math.max(0.1, Math.min(1.0, (cg + tempJitter * 0.35) * lum));
      starColors[sPtr * 3 + 2] = Math.max(0.1, Math.min(1.0, (cb - tempJitter) * lum));

      const sizeRoll = rand();
      starSizes[sPtr] = sizeRoll > 0.94 ? 3.2 + rand() * 1.8 : 1.3 + rand() * 1.4;
      sPtr++;
    }

    // Hero giant stars (O/B/supergiants)
    for (let g = 0; g < s.giantStars.length; g++) {
      const gs = s.giantStars[g];
      const [gr, gg, gb] = hexToRgb01(gs.colorHex);
      const scaleOff = GALAXY_3D_HEX_RADIUS / 28;
      giantPositions[giPtr * 3] = center.x + gs.relX * scaleOff;
      giantPositions[giPtr * 3 + 1] = gaussianPair(rand)[0] * sigY * 0.3;
      giantPositions[giPtr * 3 + 2] = center.z + gs.relY * scaleOff;
      giantColors[giPtr * 3] = Math.min(1, gr * 1.15);
      giantColors[giPtr * 3 + 1] = Math.min(1, gg * 1.15);
      giantColors[giPtr * 3 + 2] = Math.min(1, gb * 1.15);
      giantSizes[giPtr] = 5.5 + Math.min(5.0, gs.size * 1.1);
      giPtr++;
    }
  }

  return {
    starPositions,
    starColors,
    starSizes,
    glowPositions,
    glowColors,
    glowSizes,
    nebulaPositions,
    nebulaColors,
    nebulaSizes,
    gasPositions,
    gasColors,
    gasSizes,
    gasSeeds,
    dustPositions,
    dustColors,
    dustSizes,
    dustSeeds,
    giantPositions,
    giantColors,
    giantSizes,
    hexLinePositions,
    starCount: totalStars,
    glowCount: totalGlows,
    nebulaCount: nPtr,
    gasCount: gasPtr,
    dustCount: dustPtr,
    giantCount: totalGiants,
    worldRadius,
  };
}
