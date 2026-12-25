/**
 * Sudarsky / Ice Giant / Supercritical Water / Rocky Atmosphere cloud & sky color palettes.
 */

import type { AtmosphereCloudPalette } from '../data/surfaceModelData';

/**
 * Computes Sudarsky Gas Giant class / Ice Giant / Supercritical Water World / Rocky Atmosphere
 * cloud & atmosphere colors and opacity proportional to atmospheric density.
 */
export function deriveAtmosphereAndCloudPalette(
  pressureBar: number | null | undefined,
  gases: Record<string, number>,
  isGasGiant: boolean,
  isIceGiant: boolean,
  isSupercritical: boolean,
  isMoltenWorld: boolean,
  sudarskyClass: string | null | undefined,
  Tbase: number
): { palette: AtmosphereCloudPalette; opacity: number } {
  if (isSupercritical) {
    return {
      opacity: 1.0,
      palette: {
        classLabel: 'Supercritical Water Envelope (Class II Water Clouds)',
        atmoRgb: [28, 96, 184],
        bandLightRgb: [242, 246, 252],
        bandDarkRgb: [168, 182, 200],
        cloudRgb: [238, 244, 250],
      },
    };
  }

  if (isGasGiant) {
    let sClass = sudarskyClass;
    if (!sClass) {
      if (Tbase >= 1400) sClass = 'V';
      else if (Tbase >= 900) sClass = 'IV';
      else if (Tbase >= 350) sClass = 'III';
      else if (Tbase >= 150) sClass = 'II';
      else sClass = 'I';
    }

    if (isIceGiant && sClass !== 'III' && sClass !== 'IV' && sClass !== 'V' && Tbase < 220) {
      return {
        opacity: 1.0,
        palette: {
          classLabel: `Ice Giant Methane Envelope (Sudarsky Class ${sClass})`,
          atmoRgb: [32, 138, 192],
          bandLightRgb: [145, 232, 252],
          bandDarkRgb: [28, 118, 168],
          cloudRgb: [195, 244, 255],
        },
      };
    }

    if (sClass === 'V') {
      return {
        opacity: 1.0,
        palette: {
          classLabel: 'Sudarsky Class V (Silicate & Iron Clouds)',
          atmoRgb: [96, 26, 18],
          bandLightRgb: [245, 108, 36],
          bandDarkRgb: [98, 28, 20],
          cloudRgb: [255, 148, 52],
        },
      };
    }
    if (sClass === 'IV') {
      return {
        opacity: 1.0,
        palette: {
          classLabel: 'Sudarsky Class IV (Alkali Metal Vapor)',
          atmoRgb: [42, 36, 88],
          bandLightRgb: [122, 76, 152],
          bandDarkRgb: [38, 32, 82],
          cloudRgb: [148, 98, 178],
        },
      };
    }
    if (sClass === 'III') {
      return {
        opacity: 1.0,
        palette: {
          classLabel: 'Sudarsky Class III (Cloudless Azure)',
          atmoRgb: [22, 68, 168],
          bandLightRgb: [64, 128, 232],
          bandDarkRgb: [18, 56, 148],
          cloudRgb: [92, 156, 245],
        },
      };
    }
    if (sClass === 'II') {
      return {
        opacity: 1.0,
        palette: {
          classLabel: 'Sudarsky Class II (Water Cloud Decks)',
          atmoRgb: [34, 98, 182],
          bandLightRgb: [242, 246, 252],
          bandDarkRgb: [176, 190, 208],
          cloudRgb: [240, 245, 252],
        },
      };
    }
    return {
      opacity: 1.0,
      palette: {
        classLabel: 'Sudarsky Class I (Ammonia Cloud Decks)',
        atmoRgb: [176, 118, 62],
        bandLightRgb: [244, 220, 182],
        bandDarkRgb: [186, 122, 58],
        cloudRgb: [248, 228, 196],
      },
    };
  }

  const pBar = pressureBar ?? 0;
  if (pBar <= 0.001) {
    return {
      opacity: 0.0,
      palette: {
        classLabel: 'Vacuum (No Atmosphere)',
        atmoRgb: [0, 0, 0],
        bandLightRgb: [255, 255, 255],
        bandDarkRgb: [180, 180, 180],
        cloudRgb: [255, 255, 255],
      },
    };
  }

  const opacity = Math.min(0.96, Math.max(0.04, 1.0 - Math.exp(-0.55 * Math.pow(pBar, 0.58))));

  const hasSO2 = (gases.SO2 || 0) > 0.03;
  const hasCO2 = (gases.CO2 || 0) > 0.45;
  const hasH2O = (gases.H2O || 0) > 0.002;
  const hasN2O2 = (gases.N2 || 0) + (gases.O2 || 0) > 0.35;

  if (isMoltenWorld) {
    return {
      opacity: Math.min(0.68, opacity),
      palette: {
        classLabel: 'Volcanic Silicate & Ash Haze (Grey)',
        atmoRgb: [122, 130, 142],
        bandLightRgb: [198, 204, 214],
        bandDarkRgb: [96, 104, 116],
        cloudRgb: [182, 188, 198],
      },
    };
  }
  if ((hasCO2 && pBar >= 2.5) || hasSO2) {
    return {
      opacity: Math.max(0.78, opacity),
      palette: {
        classLabel: hasSO2
          ? 'Dense Sulfurous Aerosol Overcast (Grey)'
          : 'Dense CO2 & Aerosol Overcast (Grey)',
        atmoRgb: [154, 164, 178],
        bandLightRgb: [228, 234, 242],
        bandDarkRgb: [136, 146, 160],
        cloudRgb: [222, 228, 236],
      },
    };
  }
  if (pBar < 0.15 || (hasCO2 && !hasH2O && !hasN2O2)) {
    return {
      opacity,
      palette: {
        classLabel:
          pBar < 0.15 ? 'Thin Blue-Grey Rayleigh & Ice Wisps' : 'Cool Grey-Blue CO2 Rayleigh Atmosphere',
        atmoRgb: [126, 148, 178],
        bandLightRgb: [232, 238, 246],
        bandDarkRgb: [154, 168, 186],
        cloudRgb: [224, 232, 242],
      },
    };
  }

  return {
    opacity,
    palette: {
      classLabel: 'Rayleigh Blue Atmosphere & Water/Ice Clouds',
      atmoRgb: [52, 132, 226],
      bandLightRgb: [246, 250, 255],
      bandDarkRgb: [176, 190, 208],
      cloudRgb: [240, 245, 252],
    },
  };
}

/**
 * Derives realistic sky color and horizon scattering based on atmospheric pressure,
 * dominant gases, and star spectral type.
 */
export function deriveAtmosphericSkyColors(
  pressureBar: number | null,
  gases: Record<string, number>,
  isGasGiant: boolean,
  isSupercritical: boolean,
  isMoltenWorld: boolean,
  starTeff: number
): { zenith: string; horizon: string; hazeFactor: number } {
  if (isSupercritical) {
    return { zenith: '#1d4ed8', horizon: '#cbd5e1', hazeFactor: 0.95 };
  }
  if (isGasGiant) {
    return { zenith: '#2a4463', horizon: '#94aec8', hazeFactor: 0.9 };
  }
  if (pressureBar === null || pressureBar <= 0.001) {
    return { zenith: '#020308', horizon: '#080d1a', hazeFactor: 0.02 };
  }
  if (isMoltenWorld) {
    return { zenith: '#262c36', horizon: '#788496', hazeFactor: 0.72 };
  }

  const p = Math.min(20, pressureBar);
  const hasCO2 = (gases.CO2 || 0) > 0.45;
  const hasSO2 = (gases.SO2 || 0) > 0.03;

  if (hasSO2 || (hasCO2 && p >= 2.5)) {
    return { zenith: '#4b5868', horizon: '#b8c4d4', hazeFactor: 0.92 };
  }
  if (p < 0.15 || (hasCO2 && (gases.N2 || 0) + (gases.O2 || 0) < 0.25)) {
    return { zenith: '#2d425e', horizon: '#9cb0c9', hazeFactor: 0.45 };
  }

  const coolBlueShift = starTeff > 7000 ? 14 : starTeff < 3900 ? -10 : 0;
  const density = Math.min(1.0, p / 1.2);
  const r = Math.max(12, Math.round(22 + 32 * density - coolBlueShift * 0.5));
  const g = Math.max(38, Math.round(58 + 82 * density));
  const b = Math.min(255, Math.round(135 + 110 * density + coolBlueShift));
  const hr = Math.round(138 + 68 * density);
  const hg = Math.round(176 + 52 * density);
  const hb = Math.round(216 + 34 * density);

  return {
    zenith: `rgb(${r}, ${g}, ${b})`,
    horizon: `rgb(${hr}, ${hg}, ${hb})`,
    hazeFactor: Math.min(1.0, 0.22 + p * 0.35),
  };
}
