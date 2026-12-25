/**
 * Biome and gas-giant storm palette resolution helpers (zero CPU grid sampling).
 */

import {
  BIOMES,
  type AtmosphereCloudPalette,
  type CrustCompositionPalette,
  type FloraPigmentPalette,
  type GasGiantStormPalette,
} from '../data/surfaceModelData';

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
