/**
 * Zook Astro — Pure 2.5D/3D Galaxy Point-Cloud & Hex-Plane Generator
 *
 * Pure generation layer: ZERO Three.js, ZERO React, ZERO DOM dependencies.
 * Transforms renderer-agnostic `GalaxyGridData` into deterministic Float32Array
 * star, glow/nebula, luminous 3D gas cloud, dark dust lane, giant-star, and
 * hex-boundary buffers ready for WebGPU instanced rendering.
 */

import type { GalaxyGridData } from '../../../core/data/galaxyData';
import {
  GALAXY_3D_HEX_RADIUS,
  COL_SPACING,
  ROW_SPACING,
  hexToRgb01,
  mixSectorWithMagenta,
  mulberry32,
  gaussianPair,
  sectorToWorldXZ,
  worldXZToSectorCoord,
  buildHexRingPositions,
  verticalScaleHeight,
} from './galaxy3DMath';

export {
  GALAXY_3D_HEX_RADIUS,
  sectorToWorldXZ,
  worldXZToSectorCoord,
  buildHexRingPositions,
  verticalScaleHeight,
};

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

/**
 * Generates deterministic 2.5D/3D point-cloud and hex-grid line buffers from `GalaxyGridData`.
 */
export function generateGalaxy3DPointCloud(galaxyData: GalaxyGridData): Galaxy3DPointCloudData {
  const { config, sectors } = galaxyData;
  const { columns, rows, morphology, coreRadiusFraction } = config;
  const worldRadius = Math.max(columns * COL_SPACING, rows * ROW_SPACING) * 0.52;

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

    glowPositions[gPtr * 3] = center.x + (rand() - 0.5) * 1.6;
    glowPositions[gPtr * 3 + 1] = gaussianPair(rand)[0] * sigY * 0.45;
    glowPositions[gPtr * 3 + 2] = center.z + (rand() - 0.5) * 1.6;
    const glowBright = Math.min(1.0, 0.24 + s.opacity * 0.68);
    glowColors[gPtr * 3] = cr * glowBright;
    glowColors[gPtr * 3 + 1] = cg * glowBright;
    glowColors[gPtr * 3 + 2] = cb * glowBright;
    glowSizes[gPtr] = 10.5 + Math.min(16, s.density * 6.5);
    gPtr++;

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

      const [k0r, k0g, k0b] = mixSectorWithMagenta(cr, cg, cb, 0.58);
      nebulaPositions[nPtr * 3] = center.x + (rand() - 0.5) * 1.4;
      nebulaPositions[nPtr * 3 + 1] = gaussianPair(rand)[0] * sigY * 0.28;
      nebulaPositions[nPtr * 3 + 2] = center.z + (rand() - 0.5) * 1.4;
      nebulaColors[nPtr * 3] = Math.min(1.0, k0r * 1.12);
      nebulaColors[nPtr * 3 + 1] = Math.min(1.0, k0g * 1.12);
      nebulaColors[nPtr * 3 + 2] = Math.min(1.0, k0b * 1.12);
      nebulaSizes[nPtr] = 12.5 + rand() * 5.0;
      nPtr++;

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

    for (let k = 0; k < starN; k++) {
      const ang = rand() * Math.PI * 2;
      const rad = Math.sqrt(rand()) * GALAXY_3D_HEX_RADIUS * 1.08;
      const [gy] = gaussianPair(rand);
      starPositions[sPtr * 3] = center.x + Math.cos(ang) * rad;
      starPositions[sPtr * 3 + 1] = gy * sigY;
      starPositions[sPtr * 3 + 2] = center.z + Math.sin(ang) * rad;

      const tempJitter = (rand() - 0.5) * 0.22;
      const lum = 0.58 + rand() * 0.42;
      starColors[sPtr * 3] = Math.max(0.1, Math.min(1.0, (cr + tempJitter) * lum));
      starColors[sPtr * 3 + 1] = Math.max(0.1, Math.min(1.0, (cg + tempJitter * 0.35) * lum));
      starColors[sPtr * 3 + 2] = Math.max(0.1, Math.min(1.0, (cb - tempJitter) * lum));

      const sizeRoll = rand();
      starSizes[sPtr] = sizeRoll > 0.94 ? 3.2 + rand() * 1.8 : 1.3 + rand() * 1.4;
      sPtr++;
    }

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
