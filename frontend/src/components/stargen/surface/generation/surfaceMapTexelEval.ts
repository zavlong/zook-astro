/**
 * Equirectangular texel and bilinear interpolation evaluators shared by
 * the 2D Cartographic Map and the 3D Projected Globe.
 */

import {
  isLavaOceanBiomeId,
  isWaterOceanBiomeId,
  type PlanetarySurfaceModel,
  type SurfaceMapLayerType,
} from '../data/surfaceModelData';
import {
  evaluateCloudOrNoSurfaceTexel,
  resolveSolidBiomeColorHex,
  type SurfaceTexelSample,
} from './surfaceMapLayerColors';
import {
  evaluateMoistureColor,
  evaluateTectonicPlatesColor,
  evaluateTemperatureColor,
  evaluateTopographyColor,
} from './surfaceMapDiagnosticLayers';
import { sphericalFbm } from './surfaceMathUtils';

/**
 * Computes the RGB color and physical properties of a single (x, y) texel in the 360x180
 * surface map for any requested layer.
 */
export function evaluateSurfaceMapTexel(
  surfaceModel: PlanetarySurfaceModel,
  x: number,
  y: number,
  activeLayer: SurfaceMapLayerType,
  showCloudsOverlay: boolean,
  applyReliefInSatellite = true
): SurfaceTexelSample {
  const width = 360;
  const height = 180;
  const gx = ((x % width) + width) % width;
  const gy = Math.max(0, Math.min(height - 1, y));
  const idx = gy * width + gx;
  const yUp = Math.max(0, gy - 1);
  const yDown = Math.min(height - 1, gy + 1);
  const xLeft = (gx + width - 1) % width;
  const xRight = (gx + 1) % width;

  const {
    hypsometry,
    temperatureGrid,
    biomeGrid,
    craterGrid,
    fractureGrid,
    volcanoGrid,
    cloudGrid,
    cloudOpacity,
    atmospherePalette,
    floraPalette,
    compositionPalette,
    seaLevelNormalized,
    isNoSurface,
    isIcyWorld,
    isMoltenWorld,
    hasLiquid,
    seaPalette,
  } = surfaceModel;

  const isBlankSurfaceLayer =
    isNoSurface &&
    (activeLayer === 'biomes' ||
      activeLayer === 'topography' ||
      activeLayer === 'moisture' ||
      activeLayer === 'plates');

  if (isBlankSurfaceLayer) {
    return { r: 10, g: 15, b: 26, isWater: false, isSelfLuminous: false, dhdx: 0, dhdy: 0 };
  }

  if (activeLayer === 'clouds' || (isNoSurface && activeLayer === 'satellite')) {
    return evaluateCloudOrNoSurfaceTexel(
      surfaceModel,
      gx,
      gy,
      idx,
      xLeft,
      xRight,
      yUp,
      yDown,
      applyReliefInSatellite
    );
  }

  const Lx = -0.62;
  const Ly = -0.48;
  const Lz = 0.62;
  const h = hypsometry[idx];
  const volcVal = volcanoGrid[idx];
  const biomeId = biomeGrid[idx];
  const isWater = !isNoSurface && isWaterOceanBiomeId(biomeId);
  const isLavaOcean = !isNoSurface && isLavaOceanBiomeId(biomeId);
  const isLiquidSurface = isWater || isLavaOcean;
  const isMoltenLiquid =
    isLavaOcean || (isWater && (isMoltenWorld || seaPalette.solventKey === 'Silicate Magma'));
  const isIceCell = biomeId === 8 || biomeId === 13 || biomeId === 18 || biomeId === 21;
  const isFrozenSeaIce =
    !isNoSurface &&
    !isIcyWorld &&
    hasLiquid &&
    !isLiquidSurface &&
    isIceCell &&
    h <= seaLevelNormalized &&
    volcVal < 0.35;

  const clampSea = (val: number) =>
    hasLiquid && activeLayer === 'satellite' ? Math.max(seaLevelNormalized, val) : val;
  const rawDhdx =
    (clampSea(hypsometry[gy * width + xRight]) - clampSea(hypsometry[gy * width + xLeft])) * 0.5;
  const rawDhdy =
    (clampSea(hypsometry[yDown * width + gx]) - clampSea(hypsometry[yUp * width + gx])) * 0.5;

  const dhdx =
    isLiquidSurface && activeLayer === 'satellite'
      ? 0
      : isFrozenSeaIce
      ? rawDhdx * 0.18
      : isIceCell && isIcyWorld
      ? rawDhdx * 0.58
      : rawDhdx;
  const dhdy =
    isLiquidSurface && activeLayer === 'satellite'
      ? 0
      : isFrozenSeaIce
      ? rawDhdy * 0.18
      : isIceCell && isIcyWorld
      ? rawDhdy * 0.58
      : rawDhdy;

  const Tlocal = temperatureGrid[idx];
  let r = 0;
  let g = 0;
  let b = 0;
  let isSelfLuminous = volcVal > 1.1 || biomeId === 15 || isLavaOcean;

  if (activeLayer === 'satellite' || activeLayer === 'biomes') {
    if (isLavaOcean) {
      isSelfLuminous = true;
      const magmaTrench =
        seaPalette.solventKey === 'Silicate Magma' ? seaPalette.trenchRgb : [122, 18, 4];
      const magmaDeep =
        seaPalette.solventKey === 'Silicate Magma' ? seaPalette.deepRgb : [200, 45, 8];
      const magmaShallow =
        seaPalette.solventKey === 'Silicate Magma' ? seaPalette.shallowRgb : [245, 106, 18];
      const rgb = biomeId === 24 ? magmaTrench : biomeId === 25 ? magmaDeep : magmaShallow;
      r = rgb[0];
      g = rgb[1];
      b = rgb[2];
    } else if (isWater) {
      if (isMoltenLiquid) isSelfLuminous = true;
      const depthRatio =
        h < seaLevelNormalized
          ? Math.max(0, Math.min(1, (seaLevelNormalized - h) / Math.max(0.001, seaLevelNormalized)))
          : biomeId === 0
          ? 0.78
          : biomeId === 1
          ? 0.42
          : 0.14;
      if (activeLayer === 'biomes') {
        if (biomeId === 23) {
          r = Math.round(seaPalette.shallowRgb[0] * 0.42 + floraPalette.lowRgb[0] * 0.58);
          g = Math.round(seaPalette.shallowRgb[1] * 0.42 + floraPalette.lowRgb[1] * 0.58);
          b = Math.round(seaPalette.shallowRgb[2] * 0.42 + floraPalette.lowRgb[2] * 0.58);
        } else {
          const rgb =
            biomeId === 0
              ? seaPalette.trenchRgb
              : biomeId === 1
              ? seaPalette.deepRgb
              : seaPalette.shallowRgb;
          r = rgb[0];
          g = rgb[1];
          b = rgb[2];
        }
      } else {
        if (depthRatio < 0.35) {
          const t = depthRatio / 0.35;
          r = seaPalette.shallowRgb[0] + (seaPalette.deepRgb[0] - seaPalette.shallowRgb[0]) * t;
          g = seaPalette.shallowRgb[1] + (seaPalette.deepRgb[1] - seaPalette.shallowRgb[1]) * t;
          b = seaPalette.shallowRgb[2] + (seaPalette.deepRgb[2] - seaPalette.shallowRgb[2]) * t;
        } else {
          const t = (depthRatio - 0.35) / 0.65;
          r = seaPalette.deepRgb[0] + (seaPalette.trenchRgb[0] - seaPalette.deepRgb[0]) * t;
          g = seaPalette.deepRgb[1] + (seaPalette.trenchRgb[1] - seaPalette.deepRgb[1]) * t;
          b = seaPalette.deepRgb[2] + (seaPalette.trenchRgb[2] - seaPalette.deepRgb[2]) * t;
        }
        if (biomeId === 23 && floraPalette.hasAnyLife) {
          const lat = 90 - gy;
          const lon = gx - 180;
          const bloomSwirl = sphericalFbm(lat * 4.2, lon * 4.2, surfaceModel.seed + 1907, 3);
          const algalMix = Math.max(
            0.24,
            Math.min(0.66, (1 - depthRatio * 1.15) * (0.38 + 0.46 * bloomSwirl))
          );
          const algR = floraPalette.lowRgb[0] * 0.72 + seaPalette.shallowRgb[0] * 0.28;
          const algG = floraPalette.lowRgb[1] * 0.78 + seaPalette.shallowRgb[1] * 0.22;
          const algB = floraPalette.lowRgb[2] * 0.68 + seaPalette.shallowRgb[2] * 0.32;
          r = r * (1 - algalMix) + algR * algalMix;
          g = g * (1 - algalMix) + algG * algalMix;
          b = b * (1 - algalMix) + algB * algalMix;
        }
      }
    } else {
      const bR = surfaceModel.blendedLandRgb[idx * 3];
      const bG = surfaceModel.blendedLandRgb[idx * 3 + 1];
      const bB = surfaceModel.blendedLandRgb[idx * 3 + 2];

      if (activeLayer === 'satellite') {
        r = bR;
        g = bG;
        b = bB;
      } else {
        const hex = resolveSolidBiomeColorHex(biomeId, floraPalette, compositionPalette);
        const exR = parseInt(hex.slice(1, 3), 16);
        const exG = parseInt(hex.slice(3, 5), 16);
        const exB = parseInt(hex.slice(5, 7), 16);
        r = exR * 0.55 + bR * 0.45;
        g = exG * 0.55 + bG * 0.45;
        b = exB * 0.55 + bB * 0.45;
      }

      if (volcVal > 0.15) {
        if (volcVal > 1.1) {
          const calderaT = Math.min(1.0, (volcVal - 1.1) / 0.8);
          r = Math.round(238 + 17 * calderaT);
          g = Math.round(108 + 116 * calderaT);
          b = Math.round(14 + 34 * calderaT);
        } else {
          const coneT = Math.min(1.0, volcVal / 0.95);
          const basaltR = coneT > 0.78 ? 148 : 46;
          const basaltG = coneT > 0.78 ? 58 : 34;
          const basaltB = coneT > 0.78 ? 22 : 30;
          const blend = Math.min(0.88, coneT * 0.9);
          r = r * (1 - blend) + basaltR * blend;
          g = g * (1 - blend) + basaltG * blend;
          b = b * (1 - blend) + basaltB * blend;
        }
      }

      const isTholinIce =
        seaPalette.solventKey === 'NH3-H2O' ||
        seaPalette.solventKey === 'CH4-C2H6' ||
        compositionPalette.compositionLabel.includes('Tholin');
      const crackVal = fractureGrid[idx];
      if ((isMoltenWorld || seaPalette.solventKey === 'Silicate Magma' || Tlocal >= 800) && crackVal > 0.08) {
        const t = Math.min(1.0, crackVal / 0.85) * 0.44;
        r = r * (1 - t) + 22 * t;
        g = g * (1 - t) + 16 * t;
        b = b * (1 - t) + 14 * t;
      } else if ((isIcyWorld || isFrozenSeaIce || isTholinIce) && isIceCell && crackVal > 0.08) {
        const t = Math.min(1.0, crackVal / 0.85);
        if (isTholinIce) {
          const c = Math.min(0.75, t * 0.68);
          r = r * (1 - c) + 92 * c;
          g = g * (1 - c) + 38 * c;
          b = b * (1 - c) + 18 * c;
        } else if (t < 0.4) {
          const m = t / 0.4;
          r = r * (1 - m * 0.35) + 155 * (m * 0.35);
          g = g * (1 - m * 0.35) + 125 * (m * 0.35);
          b = b * (1 - m * 0.35) + 115 * (m * 0.35);
        } else {
          const c = (t - 0.4) / 0.6;
          r = r * (1 - c * 0.72) + 38 * (c * 0.72);
          g = g * (1 - c * 0.65) + 108 * (c * 0.65);
          b = b * (1 - c * 0.55) + 158 * (c * 0.55);
        }
      } else if (isIcyWorld && !isIceCell && crackVal > 0.08) {
        const t = Math.min(1.0, crackVal / 0.85) * 0.38;
        r = r * (1 - t) + 42 * t;
        g = g * (1 - t) + 36 * t;
        b = b * (1 - t) + 32 * t;
      }

      if (activeLayer === 'satellite' && !isNoSurface && volcVal <= 1.1 && biomeId !== 15) {
        const altRatio = isFrozenSeaIce
          ? 0.15
          : Math.max(0, (h - seaLevelNormalized) / Math.max(0.001, 1 - seaLevelNormalized));
        const promScale = 0.75 + 0.32 * (surfaceModel.craterProminence || 1.0);
        const ejectaMult = isIcyWorld && !isIceCell ? 0.35 : compositionPalette.iceEjectaBoost;
        const craterBoost = isFrozenSeaIce ? 0 : craterGrid[idx] * (13 + ejectaMult * 25) * promScale;
        r = Math.min(255, r * (0.92 + altRatio * 0.22) + craterBoost * (isTholinIce ? 1.06 : 0.94));
        g = Math.min(255, g * (0.92 + altRatio * 0.22) + craterBoost * (isTholinIce ? 0.78 : 0.98));
        b = Math.min(255, b * (0.92 + altRatio * 0.22) + craterBoost * (isTholinIce ? 0.52 : 1.08));
      }
    }

    if (activeLayer === 'satellite') {
      if (applyReliefInSatellite) {
        const craterProm = surfaceModel.craterProminence || 1.0;
        const craterReliefMult = craterGrid[idx] > 0.04 ? 0.85 + 0.35 * craterProm : 1.0;
        const bumpScale = (isLiquidSurface ? 0 : biomeId === 15 ? 24 : 46) * craterReliefMult;
        const nx = -dhdx * bumpScale;
        const ny = -dhdy * bumpScale;
        const invLen = 1.0 / Math.sqrt(nx * nx + ny * ny + 1.0);
        const NdotL = (nx * Lx + ny * Ly + Lz) * invLen;
        const reliefShade =
          volcVal > 1.1 || isLavaOcean
            ? 1.0
            : biomeId === 15
            ? 0.95 + (NdotL - Lz) * 0.55
            : isWater
            ? 1.0
            : 0.94 + (NdotL - Lz) * (1.32 + Math.min(0.45, Math.max(0, craterProm - 0.8) * 0.3));

        r = Math.max(0, Math.min(255, Math.round(r * reliefShade)));
        g = Math.max(0, Math.min(255, Math.round(g * reliefShade)));
        b = Math.max(0, Math.min(255, Math.round(b * reliefShade)));
      }

      if (showCloudsOverlay && cloudOpacity > 0.001) {
        const cVal = cloudGrid[idx];
        const atmoTintWeight = cloudOpacity * 0.24;
        r = r * (1 - atmoTintWeight) + atmospherePalette.atmoRgb[0] * atmoTintWeight;
        g = g * (1 - atmoTintWeight) + atmospherePalette.atmoRgb[1] * atmoTintWeight;
        b = b * (1 - atmoTintWeight) + atmospherePalette.atmoRgb[2] * atmoTintWeight;

        const cloudAlpha = Math.min(0.95, cloudOpacity * Math.pow(cVal, 0.85) * 0.92);
        r = Math.round(r * (1 - cloudAlpha) + atmospherePalette.cloudRgb[0] * cloudAlpha);
        g = Math.round(g * (1 - cloudAlpha) + atmospherePalette.cloudRgb[1] * cloudAlpha);
        b = Math.round(b * (1 - cloudAlpha) + atmospherePalette.cloudRgb[2] * cloudAlpha);
      }
    } else {
      r = Math.max(0, Math.min(255, Math.round(r)));
      g = Math.max(0, Math.min(255, Math.round(g)));
      b = Math.max(0, Math.min(255, Math.round(b)));
    }
  } else if (activeLayer === 'topography') {
    [r, g, b] = evaluateTopographyColor(
      surfaceModel,
      idx,
      h,
      biomeId,
      volcVal,
      isLiquidSurface,
      isIceCell,
      isFrozenSeaIce,
      dhdx,
      dhdy
    );
  } else if (activeLayer === 'temperature') {
    [r, g, b] = evaluateTemperatureColor(temperatureGrid[idx]);
  } else if (activeLayer === 'moisture') {
    [r, g, b] = evaluateMoistureColor(surfaceModel, idx, isWater);
  } else if (activeLayer === 'plates') {
    [r, g, b] = evaluateTectonicPlatesColor(
      surfaceModel,
      width,
      gx,
      gy,
      idx,
      xLeft,
      xRight,
      yUp,
      yDown
    );
  }

  return { r, g, b, isWater, isSelfLuminous, dhdx, dhdy };
}

/**
 * Evaluates fractional (xFloat, yFloat) coordinates in [0..360) x [0..179] using bilinear interpolation.
 */
export function evaluateSurfaceMapBilinear(
  surfaceModel: PlanetarySurfaceModel,
  xFloat: number,
  yFloat: number,
  activeLayer: SurfaceMapLayerType,
  showCloudsOverlay: boolean,
  applyReliefInSatellite = true
): SurfaceTexelSample {
  const width = 360;
  const height = 180;
  const wx = ((xFloat % width) + width) % width;
  const wy = Math.max(0, Math.min(height - 1.0001, yFloat));

  const x0 = Math.floor(wx);
  const y0 = Math.floor(wy);
  const x1 = (x0 + 1) % width;
  const y1 = Math.min(height - 1, y0 + 1);
  const fx = wx - x0;
  const fy = wy - y0;

  if (fx < 0.001 && fy < 0.001) {
    return evaluateSurfaceMapTexel(
      surfaceModel,
      x0,
      y0,
      activeLayer,
      showCloudsOverlay,
      applyReliefInSatellite
    );
  }

  const t00 = evaluateSurfaceMapTexel(surfaceModel, x0, y0, activeLayer, showCloudsOverlay, applyReliefInSatellite);
  const t10 = evaluateSurfaceMapTexel(surfaceModel, x1, y0, activeLayer, showCloudsOverlay, applyReliefInSatellite);
  const t01 = evaluateSurfaceMapTexel(surfaceModel, x0, y1, activeLayer, showCloudsOverlay, applyReliefInSatellite);
  const t11 = evaluateSurfaceMapTexel(surfaceModel, x1, y1, activeLayer, showCloudsOverlay, applyReliefInSatellite);

  const w00 = (1 - fx) * (1 - fy);
  const w10 = fx * (1 - fy);
  const w01 = (1 - fx) * fy;
  const w11 = fx * fy;

  const waterScore =
    (t00.isWater ? w00 : 0) + (t10.isWater ? w10 : 0) + (t01.isWater ? w01 : 0) + (t11.isWater ? w11 : 0);
  const lumScore =
    (t00.isSelfLuminous ? w00 : 0) +
    (t10.isSelfLuminous ? w10 : 0) +
    (t01.isSelfLuminous ? w01 : 0) +
    (t11.isSelfLuminous ? w11 : 0);

  return {
    r: Math.round(t00.r * w00 + t10.r * w10 + t01.r * w01 + t11.r * w11),
    g: Math.round(t00.g * w00 + t10.g * w10 + t01.g * w01 + t11.g * w11),
    b: Math.round(t00.b * w00 + t10.b * w10 + t01.b * w01 + t11.b * w11),
    isWater: waterScore >= 0.5,
    isSelfLuminous: lumScore >= 0.35,
    dhdx: t00.dhdx * w00 + t10.dhdx * w10 + t01.dhdx * w01 + t11.dhdx * w11,
    dhdy: t00.dhdy * w00 + t10.dhdy * w10 + t01.dhdy * w01 + t11.dhdy * w11,
  };
}
