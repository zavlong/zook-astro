/**
 * Sudarsky / Ice Giant / Supercritical Water / Rocky Atmosphere cloud & sky color palettes.
 */

import type { AtmosphereCloudPalette } from '../data/surfaceModelData';
import { derivePhysicalAtmosphereColors } from '../../../../core/rendering/webgpu/planetGen/planetAtmosphereColor';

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
  Tbase: number,
  starTeff = 5778,
  gravityG = 1.0,
  hasLiquid = false
): { palette: AtmosphereCloudPalette; opacity: number } {
  const phys = derivePhysicalAtmosphereColors({
    pressureBar,
    gases,
    starTeff,
    gravityG,
    surfaceTempK: Tbase,
    hasLiquid,
    isGasGiant,
    isIceGiant,
    isSupercritical,
    isMoltenWorld,
    sudarskyClass,
  });
  if (isSupercritical) {
    return {
      opacity: 1.0,
      palette: {
        classLabel: 'Supercritical Water Envelope (Class II Water Clouds)',
        atmoRgb: phys.atmoRgb,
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
          atmoRgb: phys.atmoRgb,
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
          atmoRgb: phys.atmoRgb,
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
          atmoRgb: phys.atmoRgb,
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
          atmoRgb: phys.atmoRgb,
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
          atmoRgb: phys.atmoRgb,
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
        atmoRgb: phys.atmoRgb,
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
        atmoRgb: phys.atmoRgb,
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
        atmoRgb: phys.atmoRgb,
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
        atmoRgb: phys.atmoRgb,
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
      atmoRgb: phys.atmoRgb,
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
  starTeff: number,
  gravityG = 1.0,
  surfaceTempK = 288,
  hasLiquid = false,
  isIceGiant = false,
  sudarskyClass?: string | null
): { zenith: string; horizon: string; hazeFactor: number } {
  const phys = derivePhysicalAtmosphereColors({
    pressureBar,
    gases,
    starTeff,
    gravityG,
    surfaceTempK,
    hasLiquid,
    isGasGiant,
    isIceGiant,
    isSupercritical,
    isMoltenWorld,
    sudarskyClass,
  });
  return { zenith: phys.skyZenithHex, horizon: phys.skyHorizonHex, hazeFactor: phys.hazeFactor };
}
