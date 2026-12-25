/**
 * 512x512 Procedural Biome Texture, Bump Normal Map & Mipmap Generator for Local Tile Terrain.
 */

import { PlanetarySurfaceModel, resolveSolidBiomeColorHex } from '../surfaceGenMath';
import type { GoldbergPlanetaryTile } from '../goldbergTileGrid';
import { FLAG_WATER, FLAG_LAVA, FLAG_ICE_SPEC, hexToRgb, isotropicNoise2D } from '../terrainNoise';
import { evaluateDetailedBiomeTexel } from '../detailedBiomeTextures';
import type { TileGeometryContext } from './tileTerrainHeightGen';

export interface TileTextureGenResult {
  TEX_RES: number;
  texR: Uint8Array;
  texG: Uint8Array;
  texB: Uint8Array;
  texBumpX: Int8Array;
  texBumpZ: Int8Array;
  texFlags: Uint8Array;
  texCloudShadow: Uint8Array;
  MIP_RES: number;
  mipR: Uint8Array;
  mipG: Uint8Array;
  mipB: Uint8Array;
  mipBumpX: Int8Array;
  mipBumpZ: Int8Array;
}

export function buildTileTerrainTextures(params: {
  surfaceModel: PlanetarySurfaceModel;
  activeTile: GoldbergPlanetaryTile;
  pBarAtmo: number;
  geom: TileGeometryContext;
}): TileTextureGenResult {
  const { surfaceModel, activeTile, pBarAtmo, geom } = params;
  const {
    tileSeed, bId1, bId2, hasSecondaryBiome, hasAlgalSeaBiome, effCraterIntensity,
    sampleHeightOnly, sampleCloudDensityAt,
  } = geom;

  const baseHex1 = activeTile.biomeColor || resolveSolidBiomeColorHex(bId1, surfaceModel.floraPalette, surfaceModel.compositionPalette);
  const baseRgb1 = hexToRgb(baseHex1);
  const baseHex2 =
    bId2 !== null
      ? activeTile.secondaryBiomeColor || resolveSolidBiomeColorHex(bId2, surfaceModel.floraPalette, surfaceModel.compositionPalette)
      : baseHex1;
  const baseRgb2 = hexToRgb(baseHex2);

  const highRgb = hexToRgb(surfaceModel.compositionPalette.mountainHex);
  const peakRgb = hexToRgb(surfaceModel.compositionPalette.peakHex);
  const basaltRgb = hexToRgb(surfaceModel.compositionPalette.basaltHex);
  const alluvialRgb = hexToRgb(surfaceModel.compositionPalette.alluvialHex);
  const iceRgb = hexToRgb(surfaceModel.compositionPalette.iceHex);
  const plainsRgb = hexToRgb(surfaceModel.floraPalette.plainsHex);
  const forestRgb = hexToRgb(surfaceModel.floraPalette.woodlandHex);

  const TEX_RES = 512;
  const texR = new Uint8Array(TEX_RES * TEX_RES);
  const texG = new Uint8Array(TEX_RES * TEX_RES);
  const texB = new Uint8Array(TEX_RES * TEX_RES);
  const texBumpX = new Int8Array(TEX_RES * TEX_RES);
  const texBumpZ = new Int8Array(TEX_RES * TEX_RES);
  const texFlags = new Uint8Array(TEX_RES * TEX_RES);
  const texCloudShadow = new Uint8Array(TEX_RES * TEX_RES);

  const MACRO_N = 129;
  const macroHGrid = new Float32Array(MACRO_N * MACRO_N);
  const macroFbmGrid = new Float32Array(MACRO_N * MACRO_N);
  const macroRidgeGrid = new Float32Array(MACRO_N * MACRO_N);
  const macroRimGrid = new Float32Array(MACRO_N * MACRO_N);
  const macroBowlGrid = new Float32Array(MACRO_N * MACRO_N);
  const macroShadowGrid = new Float32Array(MACRO_N * MACRO_N);
  const macroMixGrid = new Float32Array(MACRO_N * MACRO_N);
  const macroOceanGrid = new Float32Array(MACRO_N * MACRO_N);
  const macroLavaGrid = new Float32Array(MACRO_N * MACRO_N);
  const macroFissureGrid = new Float32Array(MACRO_N * MACRO_N);

  for (let mz = 0; mz < MACRO_N; mz++) {
    const pz = (mz / (MACRO_N - 1)) * 2.0 - 1.0;
    for (let mx = 0; mx < MACRO_N; mx++) {
      const px = (mx / (MACRO_N - 1)) * 2.0 - 1.0;
      const mIdx = mz * MACRO_N + mx;
      const sh = sampleHeightOnly(px, pz);
      macroHGrid[mIdx] = sh.hLocal;
      macroFbmGrid[mIdx] = sh.baseFbm;
      macroRidgeGrid[mIdx] = sh.ridge;
      macroRimGrid[mIdx] = sh.craterRimTint;
      macroBowlGrid[mIdx] = sh.craterBowlTint;
      macroShadowGrid[mIdx] = sampleCloudDensityAt(px + 0.08, pz - 0.06);
      macroMixGrid[mIdx] = sh.biomeMix;
      macroOceanGrid[mIdx] = sh.oceanWeight;
      macroLavaGrid[mIdx] = sh.lavaWeight;
      macroFissureGrid[mIdx] = sh.fissureWeight;
    }
  }

  const macroDhxGrid = new Float32Array(MACRO_N * MACRO_N);
  const macroDhzGrid = new Float32Array(MACRO_N * MACRO_N);
  const stepInv = (MACRO_N - 1) * 0.25;
  for (let mz = 0; mz < MACRO_N; mz++) {
    const mzPrev = Math.max(0, mz - 1);
    const mzNext = Math.min(MACRO_N - 1, mz + 1);
    for (let mx = 0; mx < MACRO_N; mx++) {
      const mxPrev = Math.max(0, mx - 1);
      const mxNext = Math.min(MACRO_N - 1, mx + 1);
      const mIdx = mz * MACRO_N + mx;
      macroDhxGrid[mIdx] = (macroHGrid[mz * MACRO_N + mxNext] - macroHGrid[mz * MACRO_N + mxPrev]) * stepInv;
      macroDhzGrid[mIdx] = (macroHGrid[mzNext * MACRO_N + mx] - macroHGrid[mzPrev * MACRO_N + mx]) * stepInv;
    }
  }

  const isVolcanicAny =
    bId1 === 15 || bId2 === 15 || bId1 === 24 || bId1 === 25 || bId1 === 26 ||
    bId2 === 24 || bId2 === 25 || bId2 === 26 || surfaceModel.isMoltenWorld;

  for (let tz = 0; tz < TEX_RES; tz++) {
    const vNorm = tz / (TEX_RES - 1);
    const pz = vNorm * 2.0 - 1.0;
    const mfz = vNorm * (MACRO_N - 1);
    const miz = Math.min(MACRO_N - 2, Math.floor(mfz));
    const fz = mfz - miz;
    const sfz = fz * fz * fz * (fz * (fz * 6 - 15) + 10);

    for (let tx = 0; tx < TEX_RES; tx++) {
      const uNorm = tx / (TEX_RES - 1);
      const px = uNorm * 2.0 - 1.0;
      const mfx = uNorm * (MACRO_N - 1);
      const mix = Math.min(MACRO_N - 2, Math.floor(mfx));
      const fx = mfx - mix;
      const sfx = fx * fx * fx * (fx * (fx * 6 - 15) + 10);

      const i00 = miz * MACRO_N + mix, i10 = i00 + 1, i01 = i00 + MACRO_N, i11 = i01 + 1;
      const w00 = (1 - sfx) * (1 - sfz), w10 = sfx * (1 - sfz), w01 = (1 - sfx) * sfz, w11 = sfx * sfz;

      const hLocal = macroHGrid[i00] * w00 + macroHGrid[i10] * w10 + macroHGrid[i01] * w01 + macroHGrid[i11] * w11;
      const baseFbm = macroFbmGrid[i00] * w00 + macroFbmGrid[i10] * w10 + macroFbmGrid[i01] * w01 + macroFbmGrid[i11] * w11;
      const ridge = macroRidgeGrid[i00] * w00 + macroRidgeGrid[i10] * w10 + macroRidgeGrid[i01] * w01 + macroRidgeGrid[i11] * w11;
      const craterRimTint = macroRimGrid[i00] * w00 + macroRimGrid[i10] * w10 + macroRimGrid[i01] * w01 + macroRimGrid[i11] * w11;
      const craterBowlTint = macroBowlGrid[i00] * w00 + macroBowlGrid[i10] * w10 + macroBowlGrid[i01] * w01 + macroBowlGrid[i11] * w11;
      const cShadow = macroShadowGrid[i00] * w00 + macroShadowGrid[i10] * w10 + macroShadowGrid[i01] * w01 + macroShadowGrid[i11] * w11;
      const biomeMix = macroMixGrid[i00] * w00 + macroMixGrid[i10] * w10 + macroMixGrid[i01] * w01 + macroMixGrid[i11] * w11;
      const dhx = macroDhxGrid[i00] * w00 + macroDhxGrid[i10] * w10 + macroDhxGrid[i01] * w01 + macroDhxGrid[i11] * w11;
      const dhz = macroDhzGrid[i00] * w00 + macroDhzGrid[i10] * w10 + macroDhzGrid[i01] * w01 + macroDhzGrid[i11] * w11;
      const slope = Math.hypot(dhx, dhz);
      const oceanWeight = macroOceanGrid[i00] * w00 + macroOceanGrid[i10] * w10 + macroOceanGrid[i01] * w01 + macroOceanGrid[i11] * w11;
      const lavaWeight = macroLavaGrid[i00] * w00 + macroLavaGrid[i10] * w10 + macroLavaGrid[i01] * w01 + macroLavaGrid[i11] * w11;
      const fissureWeight = macroFissureGrid[i00] * w00 + macroFissureGrid[i10] * w10 + macroFissureGrid[i01] * w01 + macroFissureGrid[i11] * w11;
      const isOceanPoint = oceanWeight >= 0.48;

      const fine1 = isotropicNoise2D(px * 24.0, pz * 24.0, tileSeed + 313);
      const fine2 = isotropicNoise2D(px * 52.0, pz * 52.0, tileSeed + 419);
      const fine3 = isotropicNoise2D(px * 96.0, pz * 96.0, tileSeed + 521);
      const grain = (fine3 - 0.5) * 0.34 + (fine2 - 0.5) * 0.24;

      const fineStepX = isotropicNoise2D((px + 0.008) * 24.0, pz * 24.0, tileSeed + 313);
      const fineStepZ = isotropicNoise2D(px * 24.0, (pz + 0.008) * 24.0, tileSeed + 313);
      let bumpX = -dhx * 1.32 + (fine1 - fineStepX) * 1.85;
      let bumpZ = -dhz * 1.32 + (fine1 - fineStepZ) * 1.85;

      let r = baseRgb1[0], g = baseRgb1[1], b = baseRgb1[2], flags = 0;

      if (surfaceModel.isNoSurface) {
        const pal = surfaceModel.atmospherePalette;
        const swirl = Math.sin(pz * 18 + fine1 * 3.5 + fine2 * 1.2) * 0.5 + 0.5;
        r = Math.round(pal.bandDarkRgb[0] + (pal.bandLightRgb[0] - pal.bandDarkRgb[0]) * swirl);
        g = Math.round(pal.bandDarkRgb[1] + (pal.bandLightRgb[1] - pal.bandDarkRgb[1]) * swirl);
        b = Math.round(pal.bandDarkRgb[2] + (pal.bandLightRgb[2] - pal.bandDarkRgb[2]) * swirl);
      } else {
        const hasSeaHere = isOceanPoint && hLocal < 0;
        const waterDepth = hasSeaHere ? Math.max(0, -hLocal) : 0;

        if (lavaWeight > 0.35 || (fissureWeight > 0.45 && isVolcanicAny)) {
          const crustCrack = isotropicNoise2D(px * 45, pz * 45, tileSeed + 601);
          if (crustCrack > 0.32) {
            const hot = Math.min(1, (crustCrack - 0.32) / 0.55);
            r = 255; g = Math.round(115 + 125 * hot); b = Math.round(15 + 95 * hot * hot);
            flags |= FLAG_LAVA;
          } else {
            r = Math.round(basaltRgb[0] * 0.55 + 45);
            g = Math.round(basaltRgb[1] * 0.45 + 15);
            b = Math.round(basaltRgb[2] * 0.45 + 10);
          }
        } else if (hasSeaHere) {
          flags |= FLAG_WATER;
          const pal = surfaceModel.seaPalette;
          const depthT = Math.min(1, waterDepth / 0.25);
          if (surfaceModel.isMoltenWorld || pal.solventKey === 'Silicate Magma') {
            const lavaWave = Math.sin(px * 52 + pz * 38 + fine1 * 5) * 0.5 + 0.5;
            r = Math.round(255 - depthT * 40); g = Math.round(145 + lavaWave * 55 - depthT * 70); b = Math.round(18 + lavaWave * 28);
            flags |= FLAG_LAVA;
          } else {
            const wPhase1 = px * 68.0 + pz * 38.0 + fine1 * 4.0;
            const wPhase2 = px * 42.0 - pz * 72.0 + fine2 * 3.4;
            bumpX = Math.cos(wPhase1) * 0.48 + Math.cos(wPhase2) * 0.32;
            bumpZ = Math.sin(wPhase1) * 0.48 - Math.sin(wPhase2) * 0.32;
            const sh = pal.shallowRgb, dp = pal.deepRgb, tr = pal.trenchRgb;
            if (depthT < 0.45) {
              const u = depthT / 0.45;
              r = Math.round(sh[0] + (dp[0] - sh[0]) * u); g = Math.round(sh[1] + (dp[1] - sh[1]) * u); b = Math.round(sh[2] + (dp[2] - sh[2]) * u);
            } else {
              const u = (depthT - 0.45) / 0.55;
              r = Math.round(dp[0] + (tr[0] - dp[0]) * u); g = Math.round(dp[1] + (tr[1] - dp[1]) * u); b = Math.round(dp[2] + (tr[2] - dp[2]) * u);
            }
            if (hasAlgalSeaBiome || (surfaceModel.floraPalette.hasAnyLife && depthT < 0.52)) {
              const bloomSwirl = Math.sin(px * 24.0 + pz * 19.0 + baseFbm * 7.5 + fine1 * 3.2) * 0.5 + 0.5;
              const kelpFronds = Math.max(0, fine2 * 0.7 + bloomSwirl * 0.5 - 0.36);
              const algalStrength = (hasAlgalSeaBiome ? 0.68 : 0.32) * Math.max(0.15, 1.0 - depthT * 0.85) * Math.min(1.0, kelpFronds * 1.55);
              r = Math.round(r * (1 - algalStrength) + (plainsRgb[0] * 0.65 + forestRgb[0] * 0.35) * algalStrength);
              g = Math.round(g * (1 - algalStrength) + (plainsRgb[1] * 0.68 + forestRgb[1] * 0.32) * algalStrength);
              b = Math.round(b * (1 - algalStrength) + (plainsRgb[2] * 0.55 + sh[2] * 0.45) * algalStrength);
            }
            if (waterDepth < 0.045) {
              const shoalT = (1.0 - waterDepth / 0.045) * 0.48;
              const caustic = Math.pow(Math.sin(wPhase1 * 0.8 + wPhase2 * 0.8) * 0.5 + 0.5, 2);
              r = Math.round(r * (1 - shoalT) + (alluvialRgb[0] + caustic * 38) * shoalT);
              g = Math.round(g * (1 - shoalT) + (alluvialRgb[1] + caustic * 42) * shoalT);
              b = Math.round(b * (1 - shoalT) + (alluvialRgb[2] + caustic * 35) * shoalT);
            }
            if (waterDepth < 0.018) {
              const surfLine = Math.sin(waterDepth * 650 + fine1 * 5.0) * 0.5 + 0.5;
              const isExoticSolvent = pal.solventKey === 'NH3-H2O' || pal.solventKey === 'CH4-C2H6';
              const foam = (1.0 - waterDepth / 0.018) * (0.35 + 0.55 * surfLine) * (isExoticSolvent ? 0.55 : 1.0);
              const foamR = isExoticSolvent ? Math.round(sh[0] * 0.55 + alluvialRgb[0] * 0.45 + 32) : 242;
              const foamG = isExoticSolvent ? Math.round(sh[1] * 0.55 + alluvialRgb[1] * 0.45 + 24) : 248;
              const foamB = isExoticSolvent ? Math.round(sh[2] * 0.55 + alluvialRgb[2] * 0.45 + 18) : 255;
              r = Math.min(255, Math.round(r + (foamR - r) * foam));
              g = Math.min(255, Math.round(g + (foamG - g) * foam));
              b = Math.min(255, Math.round(b + (foamB - b) * foam));
            }
          }
        } else {
          const commonParams = { px, pz, hLocal, slope, dhx, dhz, baseFbm, ridge, fine1, fine2, fine3: grain, grain, baseBumpX: bumpX, baseBumpZ: bumpZ, fissureWeight, tileSeed, surfaceModel, craterIntensity: effCraterIntensity, isFirstPerson: false };
          const s1 = evaluateDetailedBiomeTexel({ ...commonParams, biomeId: bId1, baseRgb: baseRgb1 });
          if (hasSecondaryBiome && bId2 !== null && biomeMix > 0.03) {
            const s2 = evaluateDetailedBiomeTexel({ ...commonParams, biomeId: bId2, baseRgb: baseRgb2 });
            const microMix = Math.max(0, Math.min(1, biomeMix + (fine1 - 0.5) * 0.28));
            r = Math.round(s1.r * (1 - microMix) + s2.r * microMix);
            g = Math.round(s1.g * (1 - microMix) + s2.g * microMix);
            b = Math.round(s1.b * (1 - microMix) + s2.b * microMix);
            bumpX = s1.bumpX * (1 - microMix) + s2.bumpX * microMix;
            bumpZ = s1.bumpZ * (1 - microMix) + s2.bumpZ * microMix;
            flags = microMix > 0.5 ? s2.flags : s1.flags;
          } else {
            r = s1.r; g = s1.g; b = s1.b; bumpX = s1.bumpX; bumpZ = s1.bumpZ; flags = s1.flags;
          }

          const snowThreshold = 0.26 + (fine1 - 0.5) * 0.06 + slope * 0.04;
          if (hLocal > snowThreshold) {
            const pkT = Math.min(1, (hLocal - snowThreshold) / 0.14);
            const targetPeak = activeTile.temperatureK < 308 && pBarAtmo >= 0.008 ? iceRgb : peakRgb;
            const snowGrain = grain * 14;
            r = Math.round(r * (1 - pkT) + (targetPeak[0] + snowGrain) * pkT);
            g = Math.round(g * (1 - pkT) + (targetPeak[1] + snowGrain) * pkT);
            b = Math.round(b * (1 - pkT) + (targetPeak[2] + snowGrain) * pkT);
            if (activeTile.temperatureK < 308) flags |= FLAG_ICE_SPEC;
          } else if (hLocal < 0.034 && isOceanPoint && surfaceModel.hasLiquid && !activeTile.isIce) {
            const cT = Math.max(0, Math.min(1, (0.034 - hLocal) / 0.034)) * 0.72;
            const sandGrain = grain * 18 + (fine2 - 0.5) * 14;
            r = Math.round(r * (1 - cT) + (alluvialRgb[0] + sandGrain) * cT);
            g = Math.round(g * (1 - cT) + (alluvialRgb[1] + sandGrain * 0.95) * cT);
            b = Math.round(b * (1 - cT) + (alluvialRgb[2] + sandGrain * 0.85) * cT);
          }

          if (craterBowlTint > 0.03) {
            const bowlShade = Math.min(0.68, craterBowlTint * (0.48 + (1 - fine1) * 0.22));
            r = Math.round(r * (1 - bowlShade) + (basaltRgb[0] * 0.62 + r * 0.2) * bowlShade);
            g = Math.round(g * (1 - bowlShade) + (basaltRgb[1] * 0.62 + g * 0.2) * bowlShade);
            b = Math.round(b * (1 - bowlShade) + (basaltRgb[2] * 0.62 + b * 0.2) * bowlShade);
          }

          if (craterRimTint > 0.03) {
            const iceBoost = surfaceModel.compositionPalette.iceEjectaBoost;
            const rayPattern = 0.55 + 0.45 * Math.sin(px * 34.0 + pz * 34.0 + fine1 * 5.2);
            if (iceBoost > 0) {
              const ej = Math.min(0.85, craterRimTint * (0.38 + iceBoost * 0.45) * rayPattern);
              r = Math.min(255, Math.round(r + (238 - r) * ej));
              g = Math.min(255, Math.round(g + (246 - g) * ej));
              b = Math.min(255, Math.round(b + (255 - b) * ej));
            } else {
              const ej = Math.min(0.75, craterRimTint * 0.58 * rayPattern);
              r = Math.min(255, Math.round(r + (Math.min(255, Math.round(peakRgb[0] * 0.65 + highRgb[0] * 0.35 + 34)) - r) * ej));
              g = Math.min(255, Math.round(g + (Math.min(255, Math.round(peakRgb[1] * 0.65 + highRgb[1] * 0.35 + 32)) - g) * ej));
              b = Math.min(255, Math.round(b + (Math.min(255, Math.round(peakRgb[2] * 0.65 + highRgb[2] * 0.35 + 28)) - b) * ej));
            }
          }
        }
      }

      const edgeX = Math.abs(px) > 0.88 ? Math.max(0, 1.0 - (Math.abs(px) - 0.88) / 0.12) : 1.0;
      const edgeZ = Math.abs(pz) > 0.88 ? Math.max(0, 1.0 - (Math.abs(pz) - 0.88) / 0.12) : 1.0;
      bumpX *= edgeX * edgeX * (3 - 2 * edgeX);
      bumpZ *= edgeZ * edgeZ * (3 - 2 * edgeZ);

      const tIdx = tz * TEX_RES + tx;
      texR[tIdx] = Math.max(0, Math.min(255, r));
      texG[tIdx] = Math.max(0, Math.min(255, g));
      texB[tIdx] = Math.max(0, Math.min(255, b));
      texBumpX[tIdx] = Math.max(-127, Math.min(127, Math.round(bumpX * 64)));
      texBumpZ[tIdx] = Math.max(-127, Math.min(127, Math.round(bumpZ * 64)));
      texFlags[tIdx] = flags;
      texCloudShadow[tIdx] = Math.max(0, Math.min(255, Math.round(cShadow * 255)));
    }
  }

  const smoothR = new Uint8Array(TEX_RES * TEX_RES);
  const smoothG = new Uint8Array(TEX_RES * TEX_RES);
  const smoothB = new Uint8Array(TEX_RES * TEX_RES);
  const smoothBX = new Int8Array(TEX_RES * TEX_RES);
  const smoothBZ = new Int8Array(TEX_RES * TEX_RES);
  for (let tz = 0; tz < TEX_RES; tz++) {
    const z0 = Math.max(0, tz - 1) * TEX_RES, z1 = tz * TEX_RES, z2 = Math.min(TEX_RES - 1, tz + 1) * TEX_RES;
    for (let tx = 0; tx < TEX_RES; tx++) {
      const x0 = Math.max(0, tx - 1), x1 = tx, x2 = Math.min(TEX_RES - 1, tx + 1);
      const i00 = z0 + x0, i10 = z0 + x1, i20 = z0 + x2, i01 = z1 + x0, i11 = z1 + x1, i21 = z1 + x2, i02 = z2 + x0, i12 = z2 + x1, i22 = z2 + x2;
      smoothR[i11] = (texR[i00] + texR[i20] + texR[i02] + texR[i22] + (texR[i10] + texR[i01] + texR[i21] + texR[i12]) * 2 + texR[i11] * 8 + 10) / 20;
      smoothG[i11] = (texG[i00] + texG[i20] + texG[i02] + texG[i22] + (texG[i10] + texG[i01] + texG[i21] + texG[i12]) * 2 + texG[i11] * 8 + 10) / 20;
      smoothB[i11] = (texB[i00] + texB[i20] + texB[i02] + texB[i22] + (texB[i10] + texB[i01] + texB[i21] + texB[i12]) * 2 + texB[i11] * 8 + 10) / 20;
      smoothBX[i11] = Math.round((texBumpX[i00] + texBumpX[i20] + texBumpX[i02] + texBumpX[i22] + (texBumpX[i10] + texBumpX[i01] + texBumpX[i21] + texBumpX[i12]) * 2 + texBumpX[i11] * 4) / 16);
      smoothBZ[i11] = Math.round((texBumpZ[i00] + texBumpZ[i20] + texBumpZ[i02] + texBumpZ[i22] + (texBumpZ[i10] + texBumpZ[i01] + texBumpZ[i21] + texBumpZ[i12]) * 2 + texBumpZ[i11] * 4) / 16);
    }
  }
  texR.set(smoothR); texG.set(smoothG); texB.set(smoothB); texBumpX.set(smoothBX); texBumpZ.set(smoothBZ);

  const MIP_RES = TEX_RES >> 1;
  const mipR = new Uint8Array(MIP_RES * MIP_RES);
  const mipG = new Uint8Array(MIP_RES * MIP_RES);
  const mipB = new Uint8Array(MIP_RES * MIP_RES);
  const mipBumpX = new Int8Array(MIP_RES * MIP_RES);
  const mipBumpZ = new Int8Array(MIP_RES * MIP_RES);
  for (let mz = 0; mz < MIP_RES; mz++) {
    const r0 = mz * 2 * TEX_RES, r1 = (mz * 2 + 1) * TEX_RES, mRow = mz * MIP_RES;
    for (let mx = 0; mx < MIP_RES; mx++) {
      const c0 = mx * 2, c1 = c0 + 1, mIdx = mRow + mx;
      mipR[mIdx] = (texR[r0 + c0] + texR[r0 + c1] + texR[r1 + c0] + texR[r1 + c1] + 2) >> 2;
      mipG[mIdx] = (texG[r0 + c0] + texG[r0 + c1] + texG[r1 + c0] + texG[r1 + c1] + 2) >> 2;
      mipB[mIdx] = (texB[r0 + c0] + texB[r0 + c1] + texB[r1 + c0] + texB[r1 + c1] + 2) >> 2;
      mipBumpX[mIdx] = (texBumpX[r0 + c0] + texBumpX[r0 + c1] + texBumpX[r1 + c0] + texBumpX[r1 + c1]) >> 2;
      mipBumpZ[mIdx] = (texBumpZ[r0 + c0] + texBumpZ[r0 + c1] + texBumpZ[r1 + c0] + texBumpZ[r1 + c1]) >> 2;
    }
  }

  return {
    TEX_RES, texR, texG, texB, texBumpX, texBumpZ, texFlags, texCloudShadow,
    MIP_RES, mipR, mipG, mipB, mipBumpX, mipBumpZ,
  };
}
