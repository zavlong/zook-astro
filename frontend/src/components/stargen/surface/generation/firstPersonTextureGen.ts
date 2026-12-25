/**
 * 1024x1024 High-Resolution First-Person Terrain Texture, Normal Map & Mipmap Pyramid Generator.
 */

import {
  PlanetarySurfaceModel,
  resolveGasGiantStormColors,
  resolveSolidBiomeColorHex,
} from '../surfaceGenMath';
import type { GoldbergPlanetaryTile } from '../goldbergTileGrid';
import { FLAG_WATER, FLAG_LAVA, FLAG_ICE_SPEC, hexToRgb, isotropicNoise2D } from '../terrainNoise';
import { evaluateDetailedBiomeTexel } from '../detailedBiomeTextures';
import { buildFirstPersonMacroGrid } from './firstPersonMacroGen';
import type { FirstPersonNeighborEntry, FirstPersonTerrainData } from './firstPersonTerrainTypes';

export function buildFirstPersonTerrainData(params: {
  surfaceModel: PlanetarySurfaceModel;
  activeTile: GoldbergPlanetaryTile;
  neighborTiles: FirstPersonNeighborEntry[];
  pBarAtmo: number;
  hasAtmosphere: boolean;
}): FirstPersonTerrainData {
  const { surfaceModel, activeTile, neighborTiles, pBarAtmo, hasAtmosphere } = params;
  const macro = buildFirstPersonMacroGrid({ surfaceModel, activeTile, neighborTiles, pBarAtmo, hasAtmosphere });
  const {
    MACRO_N, tileSeed, bId1, bId2, hasSecondaryBiome, hasAlgalSeaBiome, effCloudCover,
    macroHGrid, macroFbmGrid, macroRidgeGrid, macroRimGrid, macroBowlGrid, macroShadowGrid,
    macroMixGrid, macroOceanGrid, macroLavaGrid, macroFissureGrid, macroDhxGrid, macroDhzGrid,
  } = macro;

  const TEX_RES = 1024;
  const heightMap = new Float32Array(TEX_RES * TEX_RES);
  const texR = new Uint8Array(TEX_RES * TEX_RES);
  const texG = new Uint8Array(TEX_RES * TEX_RES);
  const texB = new Uint8Array(TEX_RES * TEX_RES);
  const normXMap = new Int8Array(TEX_RES * TEX_RES);
  const normZMap = new Int8Array(TEX_RES * TEX_RES);
  const flagsMap = new Uint8Array(TEX_RES * TEX_RES);
  const cloudMap = new Uint8Array(TEX_RES * TEX_RES);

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
  const marshRgb = hexToRgb(surfaceModel.floraPalette.marshHex);
  const plainsRgb = hexToRgb(surfaceModel.floraPalette.plainsHex);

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

      let hLocal = macroHGrid[i00] * w00 + macroHGrid[i10] * w10 + macroHGrid[i01] * w01 + macroHGrid[i11] * w11;
      const baseFbm = macroFbmGrid[i00] * w00 + macroFbmGrid[i10] * w10 + macroFbmGrid[i01] * w01 + macroFbmGrid[i11] * w11;
      const ridge = macroRidgeGrid[i00] * w00 + macroRidgeGrid[i10] * w10 + macroRidgeGrid[i01] * w01 + macroRidgeGrid[i11] * w11;
      const craterRimTint = macroRimGrid[i00] * w00 + macroRimGrid[i10] * w10 + macroRimGrid[i01] * w01 + macroRimGrid[i11] * w11;
      const craterBowlTint = macroBowlGrid[i00] * w00 + macroBowlGrid[i10] * w10 + macroBowlGrid[i01] * w01 + macroBowlGrid[i11] * w11;
      const cShadow = macroShadowGrid[i00] * w00 + macroShadowGrid[i10] * w10 + macroShadowGrid[i01] * w01 + macroShadowGrid[i11] * w11;
      const biomeMix = macroMixGrid[i00] * w00 + macroMixGrid[i10] * w10 + macroMixGrid[i01] * w01 + macroMixGrid[i11] * w11;
      const dhx = macroDhxGrid[i00] * w00 + macroDhxGrid[i10] * w10 + macroDhxGrid[i01] * w01 + macroDhxGrid[i11] * w11;
      const dhz = macroDhzGrid[i00] * w00 + macroDhzGrid[i10] * w10 + macroDhzGrid[i01] * w01 + macroDhzGrid[i11] * w11;
      const slope = Math.hypot(dhx, dhz);
      const oceanW = macroOceanGrid[i00] * w00 + macroOceanGrid[i10] * w10 + macroOceanGrid[i01] * w01 + macroOceanGrid[i11] * w11;
      const lavaW = macroLavaGrid[i00] * w00 + macroLavaGrid[i10] * w10 + macroLavaGrid[i01] * w01 + macroLavaGrid[i11] * w11;
      const fissureW = macroFissureGrid[i00] * w00 + macroFissureGrid[i10] * w10 + macroFissureGrid[i01] * w01 + macroFissureGrid[i11] * w11;
      const isLavaSpecial = lavaW > 0.35, isFissureFloor = fissureW > 0.35, isOceanPoint = oceanW >= 0.45;

      const fine1 = isotropicNoise2D(px * 24.0, pz * 24.0, tileSeed + 313);
      const fine2 = isotropicNoise2D(px * 56.0, pz * 56.0, tileSeed + 419);
      const fine3 = isotropicNoise2D(px * 112.0, pz * 112.0, tileSeed + 521);
      const grain = (fine3 - 0.5) * 0.34 + (fine2 - 0.5) * 0.24;

      const fineRight = isotropicNoise2D((px + 0.005) * 24.0, pz * 24.0, tileSeed + 313);
      const fineLeft = isotropicNoise2D((px - 0.005) * 24.0, pz * 24.0, tileSeed + 313);
      const fineDown = isotropicNoise2D(px * 24.0, (pz + 0.005) * 24.0, tileSeed + 313);
      const fineUp = isotropicNoise2D(px * 24.0, (pz - 0.005) * 24.0, tileSeed + 313);
      let nx = -dhx * 0.6 + (fineLeft - fineRight) * 1.05;
      let nz = -dhz * 0.6 + (fineUp - fineDown) * 1.05;

      let r = baseRgb1[0], g = baseRgb1[1], b = baseRgb1[2], flags = 0;

      if (surfaceModel.isNoSurface) {
        const pal = surfaceModel.atmospherePalette;
        const sc = resolveGasGiantStormColors(pal, surfaceModel.isSupercritical, surfaceModel.isIceGiant);
        const stormInt = activeTile.fractureIntensity || 0;
        const dxV = px * 0.85, dzV = pz * 1.15, rV = Math.hypot(dxV, dzV);
        const thetaV = Math.atan2(dzV, dxV);
        const spinDir = activeTile.centerLat >= 0 ? -1 : 1;
        const vortexWeight = stormInt > 0.14 && rV < 0.85 ? Math.pow(1.0 - rV / 0.85, 1.25) * Math.min(1.0, 0.45 + stormInt * 0.75) : 0;
        const spiralWave = Math.sin(thetaV * 2.0 + spinDir * rV * 11.0 + fine1 * 3.8) * 0.5 + 0.5;
        const swirl = Math.sin(pz * 18 + fine1 * 3.5 + fine2 * 1.2) * 0.5 + 0.5;

        r = Math.round(pal.bandDarkRgb[0] + (pal.bandLightRgb[0] - pal.bandDarkRgb[0]) * swirl);
        g = Math.round(pal.bandDarkRgb[1] + (pal.bandLightRgb[1] - pal.bandDarkRgb[1]) * swirl);
        b = Math.round(pal.bandDarkRgb[2] + (pal.bandLightRgb[2] - pal.bandDarkRgb[2]) * swirl);

        if (vortexWeight > 0.03) {
          const stR = sc.coreRgb[0] * (1 - spiralWave * 0.45) + sc.collarRgb[0] * (spiralWave * 0.45);
          const stG = sc.coreRgb[1] * (1 - spiralWave * 0.45) + sc.collarRgb[1] * (spiralWave * 0.45);
          const stB = sc.coreRgb[2] * (1 - spiralWave * 0.45) + sc.collarRgb[2] * (spiralWave * 0.45);
          r = Math.round(r * (1 - vortexWeight) + stR * vortexWeight);
          g = Math.round(g * (1 - vortexWeight) + stG * vortexWeight);
          b = Math.round(b * (1 - vortexWeight) + stB * vortexWeight);
        }
      } else {
        const hasSeaHere = isOceanPoint && hLocal < 0;
        const waterDepth = hasSeaHere ? Math.max(0, -hLocal) : 0;

        if (isLavaSpecial || (isFissureFloor && isVolcanicAny)) {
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
          hLocal = 0;
          const pal = surfaceModel.seaPalette;
          const depthT = Math.min(1, waterDepth / 0.25);
          if (surfaceModel.isMoltenWorld || pal.solventKey === 'Silicate Magma') {
            const lavaWave = Math.sin(px * 52 + pz * 38 + fine1 * 5) * 0.5 + 0.5;
            r = Math.round(255 - depthT * 40); g = Math.round(145 + lavaWave * 55 - depthT * 70); b = Math.round(18 + lavaWave * 28);
            flags |= FLAG_LAVA;
          } else {
            const wPhase1 = px * 66.0 + pz * 38.0 + fine1 * 4.0;
            const wPhase2 = px * 42.0 - pz * 70.0 + fine2 * 3.4;
            nx = Math.cos(wPhase1) * 0.42 + Math.cos(wPhase2) * 0.28;
            nz = Math.sin(wPhase1) * 0.42 - Math.sin(wPhase2) * 0.28;
            const sh = pal.shallowRgb, dp = pal.deepRgb, tr = pal.trenchRgb;
            if (depthT < 0.45) {
              const u = depthT / 0.45;
              r = Math.round(sh[0] + (dp[0] - sh[0]) * u); g = Math.round(sh[1] + (dp[1] - sh[1]) * u); b = Math.round(sh[2] + (dp[2] - sh[2]) * u);
            } else {
              const u = (depthT - 0.45) / 0.55;
              r = Math.round(dp[0] + (tr[0] - dp[0]) * u); g = Math.round(dp[1] + (tr[1] - dp[1]) * u); b = Math.round(dp[2] + (tr[2] - dp[2]) * u);
            }
            if (surfaceModel.floraPalette.hasAnyLife && (hasAlgalSeaBiome || waterDepth < 0.14)) {
              const swirlWave = Math.sin(px * 26.0 + pz * 19.0 + baseFbm * 6.5 + fine1 * 3.2) * 0.5 + 0.5;
              const filament = Math.pow(swirlWave, 1.5) * (0.4 + 0.6 * fine2);
              const bloomStrength = (hasAlgalSeaBiome ? 0.68 : 0.36) * Math.max(0.15, 1.0 - depthT * 0.72) * (0.35 + 0.65 * filament);
              r = Math.round(r * (1 - bloomStrength) + (marshRgb[0] * 0.55 + plainsRgb[0] * 0.45) * bloomStrength);
              g = Math.round(g * (1 - bloomStrength) + Math.min(255, Math.round(marshRgb[1] * 0.55 + plainsRgb[1] * 0.45 + 18)) * bloomStrength);
              b = Math.round(b * (1 - bloomStrength) + (marshRgb[2] * 0.55 + sh[2] * 0.45) * bloomStrength);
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
          const common = {
            px, pz, hLocal, slope, dhx, dhz, baseFbm, ridge, fine1, fine2, fine3: grain, grain,
            baseBumpX: nx, baseBumpZ: nz, fissureWeight: isFissureFloor ? 0.85 : 0,
            tileSeed, surfaceModel, craterIntensity: activeTile.craterIntensity, isFirstPerson: true,
          };
          const s1 = evaluateDetailedBiomeTexel({ ...common, biomeId: bId1, baseRgb: baseRgb1 });
          if (hasSecondaryBiome && bId2 !== null && biomeMix > 0.03) {
            const s2 = evaluateDetailedBiomeTexel({ ...common, biomeId: bId2, baseRgb: baseRgb2 });
            const microMix = Math.max(0, Math.min(1, biomeMix + (fine1 - 0.5) * 0.28));
            r = Math.round(s1.r * (1 - microMix) + s2.r * microMix);
            g = Math.round(s1.g * (1 - microMix) + s2.g * microMix);
            b = Math.round(s1.b * (1 - microMix) + s2.b * microMix);
            nx = s1.bumpX * (1 - microMix) + s2.bumpX * microMix;
            nz = s1.bumpZ * (1 - microMix) + s2.bumpZ * microMix;
            hLocal += s1.hDelta * (1 - microMix) + s2.hDelta * microMix;
            flags = microMix > 0.5 ? s2.flags : s1.flags;
          } else {
            r = s1.r; g = s1.g; b = s1.b; nx = s1.bumpX; nz = s1.bumpZ; hLocal += s1.hDelta; flags = s1.flags;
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

      const edgeFadeX = Math.abs(px) > 0.88 ? Math.max(0, (1.0 - Math.abs(px)) / 0.12) : 1.0;
      const edgeFadeZ = Math.abs(pz) > 0.88 ? Math.max(0, (1.0 - Math.abs(pz)) / 0.12) : 1.0;
      nx *= edgeFadeX * edgeFadeX * (3 - 2 * edgeFadeX);
      nz *= edgeFadeZ * edgeFadeZ * (3 - 2 * edgeFadeZ);

      const tIdx = tz * TEX_RES + tx;
      heightMap[tIdx] = hLocal;
      texR[tIdx] = Math.max(0, Math.min(255, r));
      texG[tIdx] = Math.max(0, Math.min(255, g));
      texB[tIdx] = Math.max(0, Math.min(255, b));
      normXMap[tIdx] = Math.max(-127, Math.min(127, Math.round(nx * 42)));
      normZMap[tIdx] = Math.max(-127, Math.min(127, Math.round(nz * 42)));
      flagsMap[tIdx] = flags;
      cloudMap[tIdx] = Math.max(0, Math.min(255, Math.round(cShadow * 255)));
    }
  }

  const smoothH = new Float32Array(TEX_RES * TEX_RES);
  const smoothR = new Uint8Array(TEX_RES * TEX_RES);
  const smoothG = new Uint8Array(TEX_RES * TEX_RES);
  const smoothB = new Uint8Array(TEX_RES * TEX_RES);
  const smoothNX = new Int8Array(TEX_RES * TEX_RES);
  const smoothNZ = new Int8Array(TEX_RES * TEX_RES);
  for (let tz = 0; tz < TEX_RES; tz++) {
    const z0 = Math.max(0, tz - 1) * TEX_RES, z1 = tz * TEX_RES, z2 = Math.min(TEX_RES - 1, tz + 1) * TEX_RES;
    for (let tx = 0; tx < TEX_RES; tx++) {
      const x0 = Math.max(0, tx - 1), x1 = tx, x2 = Math.min(TEX_RES - 1, tx + 1);
      const i00 = z0 + x0, i10 = z0 + x1, i20 = z0 + x2, i01 = z1 + x0, i11 = z1 + x1, i21 = z1 + x2, i02 = z2 + x0, i12 = z2 + x1, i22 = z2 + x2;
      smoothH[i11] = (heightMap[i00] + heightMap[i20] + heightMap[i02] + heightMap[i22] + (heightMap[i10] + heightMap[i01] + heightMap[i21] + heightMap[i12]) * 2 + heightMap[i11] * 4) * (1 / 16);
      smoothR[i11] = (texR[i00] + texR[i20] + texR[i02] + texR[i22] + (texR[i10] + texR[i01] + texR[i21] + texR[i12]) * 2 + texR[i11] * 8 + 10) / 20;
      smoothG[i11] = (texG[i00] + texG[i20] + texG[i02] + texG[i22] + (texG[i10] + texG[i01] + texG[i21] + texG[i12]) * 2 + texG[i11] * 8 + 10) / 20;
      smoothB[i11] = (texB[i00] + texB[i20] + texB[i02] + texB[i22] + (texB[i10] + texB[i01] + texB[i21] + texB[i12]) * 2 + texB[i11] * 8 + 10) / 20;
      smoothNX[i11] = Math.round((normXMap[i00] + normXMap[i20] + normXMap[i02] + normXMap[i22] + (normXMap[i10] + normXMap[i01] + normXMap[i21] + normXMap[i12]) * 2 + normXMap[i11] * 4) / 16);
      smoothNZ[i11] = Math.round((normZMap[i00] + normZMap[i20] + normZMap[i02] + normZMap[i22] + (normZMap[i10] + normZMap[i01] + normZMap[i21] + normZMap[i12]) * 2 + normZMap[i11] * 4) / 16);
    }
  }
  heightMap.set(smoothH); texR.set(smoothR); texG.set(smoothG); texB.set(smoothB); normXMap.set(smoothNX); normZMap.set(smoothNZ);

  const MIP1_RES = TEX_RES >> 1;
  const mip1R = new Uint8Array(MIP1_RES * MIP1_RES), mip1G = new Uint8Array(MIP1_RES * MIP1_RES), mip1B = new Uint8Array(MIP1_RES * MIP1_RES);
  const mip1NX = new Int8Array(MIP1_RES * MIP1_RES), mip1NZ = new Int8Array(MIP1_RES * MIP1_RES);
  for (let mz = 0; mz < MIP1_RES; mz++) {
    const r0 = mz * 2 * TEX_RES, r1 = (mz * 2 + 1) * TEX_RES, mRow = mz * MIP1_RES;
    for (let mx = 0; mx < MIP1_RES; mx++) {
      const c0 = mx * 2, c1 = c0 + 1, mIdx = mRow + mx;
      mip1R[mIdx] = (texR[r0 + c0] + texR[r0 + c1] + texR[r1 + c0] + texR[r1 + c1] + 2) >> 2;
      mip1G[mIdx] = (texG[r0 + c0] + texG[r0 + c1] + texG[r1 + c0] + texG[r1 + c1] + 2) >> 2;
      mip1B[mIdx] = (texB[r0 + c0] + texB[r0 + c1] + texB[r1 + c0] + texB[r1 + c1] + 2) >> 2;
      mip1NX[mIdx] = (normXMap[r0 + c0] + normXMap[r0 + c1] + normXMap[r1 + c0] + normXMap[r1 + c1]) >> 2;
      mip1NZ[mIdx] = (normZMap[r0 + c0] + normZMap[r0 + c1] + normZMap[r1 + c0] + normZMap[r1 + c1]) >> 2;
    }
  }

  const MIP2_RES = MIP1_RES >> 1;
  const mip2R = new Uint8Array(MIP2_RES * MIP2_RES), mip2G = new Uint8Array(MIP2_RES * MIP2_RES), mip2B = new Uint8Array(MIP2_RES * MIP2_RES);
  const mip2NX = new Int8Array(MIP2_RES * MIP2_RES), mip2NZ = new Int8Array(MIP2_RES * MIP2_RES);
  for (let mz = 0; mz < MIP2_RES; mz++) {
    const r0 = mz * 2 * MIP1_RES, r1 = (mz * 2 + 1) * MIP1_RES, mRow = mz * MIP2_RES;
    for (let mx = 0; mx < MIP2_RES; mx++) {
      const c0 = mx * 2, c1 = c0 + 1, mIdx = mRow + mx;
      mip2R[mIdx] = (mip1R[r0 + c0] + mip1R[r0 + c1] + mip1R[r1 + c0] + mip1R[r1 + c1] + 2) >> 2;
      mip2G[mIdx] = (mip1G[r0 + c0] + mip1G[r0 + c1] + mip1G[r1 + c0] + mip1G[r1 + c1] + 2) >> 2;
      mip2B[mIdx] = (mip1B[r0 + c0] + mip1B[r0 + c1] + mip1B[r1 + c0] + mip1B[r1 + c1] + 2) >> 2;
      mip2NX[mIdx] = (mip1NX[r0 + c0] + mip1NX[r0 + c1] + mip1NX[r1 + c0] + mip1NX[r1 + c1]) >> 2;
      mip2NZ[mIdx] = (mip1NZ[r0 + c0] + mip1NZ[r0 + c1] + mip1NZ[r1 + c0] + mip1NZ[r1 + c1]) >> 2;
    }
  }

  return {
    TEX_RES, heightMap, texR, texG, texB, normXMap, normZMap, flagsMap, cloudMap,
    MIP1_RES, mip1R, mip1G, mip1B, mip1NX, mip1NZ,
    MIP2_RES, mip2R, mip2G, mip2B, mip2NX, mip2NZ,
    effCloudCover,
  };
}
