/**
 * Biome/storm color resolution and specialized layer texel evaluators
 * (cloud decks, gas giant storm vortices, topography) for 2D & 3D surface maps.
 */

import {
  BIOMES,
  type AtmosphereCloudPalette,
  type CrustCompositionPalette,
  type FloraPigmentPalette,
  type GasGiantStormPalette,
  type PlanetarySurfaceModel,
} from '../data/surfaceModelData';

export interface SurfaceTexelSample {
  r: number;
  g: number;
  b: number;
  isWater: boolean;
  isSelfLuminous: boolean;
  dhdx: number;
  dhdy: number;
}

/**
 * Resolves the hex color of a solid-surface biome using both the biosphere flora pigment palette
 * and the planetary crust composition palette.
 */
export function resolveSolidBiomeColorHex(
  biomeId: number,
  floraPalette: FloraPigmentPalette,
  comp: CrustCompositionPalette
): string {
  if (biomeId === 3) return floraPalette.hasAnyLife ? floraPalette.marshHex : comp.alluvialHex;
  if (biomeId === 4) return floraPalette.hasAnyLife ? floraPalette.plainsHex : comp.lowlandHex;
  if (biomeId === 5) return floraPalette.hasAnyLife ? floraPalette.woodlandHex : comp.basinHex;
  if (biomeId === 6) return floraPalette.hasAnyLife ? floraPalette.taigaHex : comp.steppeHex;
  if (biomeId === 7) return comp.tundraHex;
  if (biomeId === 8) return comp.iceHex;
  if (biomeId === 9) return comp.aridHex;
  if (biomeId === 10) return comp.duneHex;
  if (biomeId === 11) return comp.plateauHex;
  if (biomeId === 12) return comp.mountainHex;
  if (biomeId === 13) return comp.peakHex;
  if (biomeId === 14) return comp.basaltHex;
  if (biomeId === 16) return comp.craterlandHex;
  if (biomeId === 18) return comp.cryoPlainsHex;
  if (biomeId === 21) return comp.compositionLabel.includes('Tholin') ? '#6e3219' : '#3b7ea1';
  return (BIOMES.find((bm) => bm.id === biomeId) || BIOMES[4]).color;
}

export function resolveGasGiantStormColors(
  atmospherePalette: AtmosphereCloudPalette,
  isSupercritical: boolean,
  isIceGiant: boolean
): GasGiantStormPalette {
  const label = atmospherePalette.classLabel;

  if (isSupercritical || label.includes('Class II')) {
    return {
      greatOvalName: isSupercritical
        ? 'Supercritical Anticyclonic Megastorm'
        : 'Great Anticyclonic Water-Cloud Vortex',
      coreRgb: [42, 86, 158],
      collarRgb: [248, 252, 255],
      supercellRgb: [255, 255, 255],
      polarRgb: [28, 62, 124],
    };
  }
  if (isIceGiant && label.includes('Ice Giant')) {
    return {
      greatOvalName: 'Great Dark Methane Anticyclone',
      coreRgb: [12, 48, 118],
      collarRgb: [232, 252, 255],
      supercellRgb: [244, 254, 255],
      polarRgb: [18, 82, 138],
    };
  }
  if (label.includes('Class V')) {
    return {
      greatOvalName: 'Incandescent Silicate-Iron Super-Vortex',
      coreRgb: [255, 206, 64],
      collarRgb: [188, 48, 22],
      supercellRgb: [255, 232, 128],
      polarRgb: [64, 14, 12],
    };
  }
  if (label.includes('Class IV')) {
    return {
      greatOvalName: 'Alkali-Vapor Crimson Megavortex',
      coreRgb: [204, 52, 108],
      collarRgb: [238, 152, 206],
      supercellRgb: [248, 188, 228],
      polarRgb: [28, 18, 62],
    };
  }
  if (label.includes('Class III')) {
    return {
      greatOvalName: 'Abyssal Indigo Anticyclonic Vortex',
      coreRgb: [10, 28, 96],
      collarRgb: [148, 202, 255],
      supercellRgb: [196, 228, 255],
      polarRgb: [14, 38, 112],
    };
  }
  return {
    greatOvalName: 'Great Anticyclonic Chromophore Oval',
    coreRgb: [214, 74, 38],
    collarRgb: [250, 212, 168],
    supercellRgb: [255, 248, 234],
    polarRgb: [124, 68, 36],
  };
}

export function evaluateCloudOrNoSurfaceTexel(
  surfaceModel: PlanetarySurfaceModel,
  gx: number,
  gy: number,
  idx: number,
  xLeft: number,
  xRight: number,
  yUp: number,
  yDown: number,
  applyReliefInSatellite: boolean
): SurfaceTexelSample {
  const width = 360;
  const height = 180;
  const Lx = -0.62;
  const Ly = -0.48;
  const Lz = 0.62;

  const {
    craterGrid,
    fractureGrid,
    cloudGrid,
    cloudOpacity,
    atmospherePalette,
    isNoSurface,
  } = surfaceModel;

  if (cloudOpacity <= 0.001 && !isNoSurface) {
    return { r: 8, g: 12, b: 22, isWater: false, isSelfLuminous: false, dhdx: 0, dhdy: 0 };
  }

  const cVal = cloudGrid[idx];
  const dcdx = (cloudGrid[gy * width + xRight] - cloudGrid[gy * width + xLeft]) * 0.5;
  const dcdy = (cloudGrid[yDown * width + gx] - cloudGrid[yUp * width + gx]) * 0.5;

  let r = 0;
  let g = 0;
  let b = 0;

  if (isNoSurface) {
    const bandHarmonic = Math.sin(
      (gy / height) * Math.PI * 9.5 + (surfaceModel.seed % 23) * 0.35 + cVal * 2.1
    );
    const bandScale = 1.0 + bandHarmonic * 0.045;
    const bandWarmth = Math.cos((gy / height) * Math.PI * 6.5 + (surfaceModel.seed % 17) * 0.5) * 4.5;
    if (surfaceModel.isSupercritical) {
      const cloudCover = Math.max(0, Math.min(1, (cVal - 0.18) / 0.78));
      const greyShade = 0.76 + 0.24 * Math.sin(cVal * Math.PI);
      const cr = atmospherePalette.bandLightRgb[0] * greyShade;
      const cg = atmospherePalette.bandLightRgb[1] * greyShade;
      const cb = atmospherePalette.bandLightRgb[2] * greyShade;
      r = (atmospherePalette.atmoRgb[0] * (1 - cloudCover * 0.88) + cr * (cloudCover * 0.88)) * bandScale;
      g = (atmospherePalette.atmoRgb[1] * (1 - cloudCover * 0.88) + cg * (cloudCover * 0.88)) * bandScale;
      b = (atmospherePalette.atmoRgb[2] * (1 - cloudCover * 0.88) + cb * (cloudCover * 0.88)) * bandScale;
    } else {
      r =
        (atmospherePalette.bandDarkRgb[0] +
          (atmospherePalette.bandLightRgb[0] - atmospherePalette.bandDarkRgb[0]) * cVal) *
          bandScale +
        bandWarmth;
      g =
        (atmospherePalette.bandDarkRgb[1] +
          (atmospherePalette.bandLightRgb[1] - atmospherePalette.bandDarkRgb[1]) * cVal) *
          bandScale +
        bandWarmth * 0.2;
      b =
        (atmospherePalette.bandDarkRgb[2] +
          (atmospherePalette.bandLightRgb[2] - atmospherePalette.bandDarkRgb[2]) * cVal) *
          bandScale -
        bandWarmth * 0.75;
    }

    const stormInt = fractureGrid[idx];
    const stormCode = craterGrid[idx];
    if (stormInt > 0.04) {
      const sc = resolveGasGiantStormColors(
        atmospherePalette,
        surfaceModel.isSupercritical,
        surfaceModel.isIceGiant
      );
      const spiralFilaments = 0.55 + 0.45 * Math.sin(cVal * Math.PI * 3.2);
      let stR = sc.coreRgb[0];
      let stG = sc.coreRgb[1];
      let stB = sc.coreRgb[2];

      if (stormCode >= 0.7) {
        const collarMix =
          Math.max(0, Math.min(1, (1.0 - stormInt) * 1.45)) * 0.55 + (1 - spiralFilaments) * 0.25;
        stR = sc.coreRgb[0] * (1 - collarMix) + sc.collarRgb[0] * collarMix;
        stG = sc.coreRgb[1] * (1 - collarMix) + sc.collarRgb[1] * collarMix;
        stB = sc.coreRgb[2] * (1 - collarMix) + sc.collarRgb[2] * collarMix;
      } else if (stormCode >= 0.5) {
        const wakeMix = 0.35 + 0.65 * spiralFilaments;
        stR = sc.coreRgb[0] * (1 - wakeMix) + sc.collarRgb[0] * wakeMix;
        stG = sc.coreRgb[1] * (1 - wakeMix) + sc.collarRgb[1] * wakeMix;
        stB = sc.coreRgb[2] * (1 - wakeMix) + sc.collarRgb[2] * wakeMix;
      } else if (stormCode >= 0.3) {
        stR = sc.supercellRgb[0] * (0.82 + 0.18 * spiralFilaments);
        stG = sc.supercellRgb[1] * (0.82 + 0.18 * spiralFilaments);
        stB = sc.supercellRgb[2] * (0.82 + 0.18 * spiralFilaments);
      } else {
        stR = sc.polarRgb[0] * (0.75 + 0.25 * spiralFilaments);
        stG = sc.polarRgb[1] * (0.75 + 0.25 * spiralFilaments);
        stB = sc.polarRgb[2] * (0.75 + 0.25 * spiralFilaments);
      }

      const blendW = Math.min(0.92, Math.pow(stormInt, 0.82) * 0.94);
      r = r * (1 - blendW) + stR * blendW;
      g = g * (1 - blendW) + stG * blendW;
      b = b * (1 - blendW) + stB * blendW;
    }

    r = Math.max(0, Math.min(255, r));
    g = Math.max(0, Math.min(255, g));
    b = Math.max(0, Math.min(255, b));

    if (applyReliefInSatellite) {
      const reliefBoost = 14 + stormInt * 12;
      const cnx = -dcdx * reliefBoost;
      const cny = -dcdy * reliefBoost;
      const invLen = 1.0 / Math.sqrt(cnx * cnx + cny * cny + 1.0);
      const NdotL = (cnx * Lx + cny * Ly + Lz) * invLen;
      const cloudRelief = 0.95 + (NdotL - Lz) * (0.65 + stormInt * 0.25);
      r = Math.max(0, Math.min(255, Math.round(r * cloudRelief)));
      g = Math.max(0, Math.min(255, Math.round(g * cloudRelief)));
      b = Math.max(0, Math.min(255, Math.round(b * cloudRelief)));
    }
  } else {
    const bgR = 10;
    const bgG = 15;
    const bgB = 26;
    const localAlpha = Math.min(1.0, cloudOpacity * (0.35 + 0.65 * cVal));
    const cr = atmospherePalette.atmoRgb[0] * (1 - cVal) + atmospherePalette.cloudRgb[0] * cVal;
    const cg = atmospherePalette.atmoRgb[1] * (1 - cVal) + atmospherePalette.cloudRgb[1] * cVal;
    const cb = atmospherePalette.atmoRgb[2] * (1 - cVal) + atmospherePalette.cloudRgb[2] * cVal;

    r = Math.round(bgR * (1 - localAlpha) + cr * localAlpha);
    g = Math.round(bgG * (1 - localAlpha) + cg * localAlpha);
    b = Math.round(bgB * (1 - localAlpha) + cb * localAlpha);
  }

  return { r, g, b, isWater: false, isSelfLuminous: false, dhdx: dcdx, dhdy: dcdy };
}
