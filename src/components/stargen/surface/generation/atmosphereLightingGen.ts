/**
 * Zook Astro — Atmospheric Scattering & Lighting Physics Generator
 *
 * Pure generation module (zero React, zero Three.js dependencies).
 */

import { PlanetarySurfaceModel } from '../data/surfaceModelData';
import { AtmoSkyAndLighting } from '../data/voxelData';
import { RealisticPlanetBody } from '../../../../core/generation/realisticStarGen';
import { RealisticMoon } from '../../../../types/astrophysics';
import { ensureNormalizedGasRecord } from '../../../../core/generation/systemEditorPhysics';

type Rgb01 = [number, number, number];

function hexToRgb01(hex: string): Rgb01 {
  const clean = hex.replace('#', '');
  const full =
    clean.length === 3
      ? `${clean[0]}${clean[0]}${clean[1]}${clean[1]}${clean[2]}${clean[2]}`
      : clean;
  const num = parseInt(full, 16);
  if (Number.isNaN(num)) return [1, 1, 1];
  return [((num >> 16) & 255) / 255, ((num >> 8) & 255) / 255, (num & 255) / 255];
}

function rgb01ToHex(rgb: Rgb01): string {
  const toByte = (v: number) => Math.max(0, Math.min(255, Math.round(v * 255)));
  return `#${toByte(rgb[0]).toString(16).padStart(2, '0')}${toByte(rgb[1]).toString(16).padStart(2, '0')}${toByte(rgb[2]).toString(16).padStart(2, '0')}`;
}

function lerpRgb01(a: Rgb01, b: Rgb01, t: number): Rgb01 {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

function mulRgb01(a: Rgb01, b: Rgb01): Rgb01 {
  return [a[0] * b[0], a[1] * b[1], a[2] * b[2]];
}

function scaleRgb01(a: Rgb01, s: number): Rgb01 {
  return [a[0] * s, a[1] * s, a[2] * s];
}

/**
 * Computes physically-grounded sky scattering colors and general lighting colors
 * from the body's actual atmospheric gas composition (`gases`), `pressureBar`, and host star color.
 */
export function computeAtmoSkyAndLighting(
  planet: RealisticPlanetBody,
  moon: RealisticMoon | null | undefined,
  surfaceModel: PlanetarySurfaceModel
): AtmoSkyAndLighting {
  const body = moon || planet;
  const pBar = surfaceModel.isNoSurface ? 10 : body.pressureBar ?? 0;
  const gases = ensureNormalizedGasRecord(body.gases);
  const starCol = hexToRgb01(surfaceModel.starColorHex || '#fff4e6');

  // Airless / Vacuum
  if (pBar < 0.005 && !surfaceModel.isNoSurface) {
    return {
      zenithHex: '#02040a',
      horizonHex: '#070b14',
      sunLightHex: rgb01ToHex(starCol),
      hemiSkyHex: '#334155',
      hemiGroundHex: '#0f172a',
      fogHex: '#050811',
      atmoDensity: 0,
    };
  }

  // Gas mixture weights from actual atmospheric composition
  const fN2 = gases.N2 ?? 0;
  const fO2 = gases.O2 ?? 0;
  const fAr = gases.Ar ?? 0;
  const fCO2 = gases.CO2 ?? 0;
  const fCH4 = gases.CH4 ?? 0;
  const fH2 = gases.H2 ?? 0;
  const fHe = gases.He ?? 0;
  const fNH3 = gases.NH3 ?? 0;
  const fSO2 = (gases.SO2 ?? 0) + (gases.H2S ?? 0) + (gases.H2SO4 ?? 0);
  const fH2O = gases.H2O ?? 0;
  const fRock = (gases.SiO ?? 0) + (gases.Na_K ?? 0) + (gases.Fe_Mg ?? 0);

  const wRayleigh = Math.max(0.01, fN2 + fO2 + fAr);
  const wCO2 = fCO2;
  const wCH4 = fCH4;
  const wH2He = fH2 + fHe + fNH3;
  const wSulfur = fSO2;
  const wSteam = fH2O;
  const wRock = fRock;
  const totalW = Math.max(0.01, wRayleigh + wCO2 + wCH4 + wH2He + wSulfur + wSteam + wRock);

  // Pure gas scattering chromaticities (under neutral white illumination)
  const zenith: Rgb01 = [0, 0, 0];
  const horizon: Rgb01 = [0, 0, 0];
  const addScatter = (w: number, zHex: string, hHex: string) => {
    if (w <= 0) return;
    const f = w / totalW;
    const zc = hexToRgb01(zHex);
    const hc = hexToRgb01(hHex);
    zenith[0] += zc[0] * f;
    zenith[1] += zc[1] * f;
    zenith[2] += zc[2] * f;
    horizon[0] += hc[0] * f;
    horizon[1] += hc[1] * f;
    horizon[2] += hc[2] * f;
  };

  addScatter(wRayleigh, '#2468d8', '#98c8ff'); // N2/O2 Rayleigh blue
  addScatter(wCO2, pBar > 5 ? '#c88c3a' : '#8e4d30', pBar > 5 ? '#ebc078' : '#c97e58'); // CO2 Venusian/Martian
  addScatter(wCH4, fN2 > 0.4 ? '#b86c28' : '#187c96', fN2 > 0.4 ? '#e09850' : '#6cc8dc'); // Titan tholin vs pure CH4 cyan
  addScatter(wH2He, '#224ea8', '#7cb8eb'); // H2/He Jovian
  addScatter(wSulfur, '#a28c24', '#d8c254'); // SO2 volcanic sulfur
  addScatter(wSteam, '#5888a8', '#bfd6e6'); // H2O steam
  addScatter(wRock, '#32141a', '#8c3b20'); // Silicate/alkali vapor

  // Modulate scattered sky by actual host star spectrum
  const starTint = lerpRgb01([1, 1, 1], starCol, 0.72);
  const tintedZenith = mulRgb01(zenith, starTint);
  const tintedHorizon = mulRgb01(horizon, starTint);

  // Scale atmospheric brightness by surface pressure
  const atmoDensity = surfaceModel.isNoSurface
    ? 1.0
    : Math.max(0.08, Math.min(1.0, Math.pow(pBar / 0.85, 0.45)));
  const darkSpace = hexToRgb01('#040710');
  const finalZenith = lerpRgb01(darkSpace, tintedZenith, atmoDensity);
  const finalHorizon = lerpRgb01(darkSpace, tintedHorizon, Math.min(1, atmoDensity * 1.15));

  // Transmitted direct sunlight: star color filtered through atmospheric absorption/haze
  const aerosolRatio = Math.min(
    1,
    (wCO2 * 0.65 + wSulfur * 0.9 + wRock * 0.9 + (wCH4 > 0.02 && fN2 > 0.5 ? 0.7 : 0)) / totalW
  );
  const filteredSun = lerpRgb01(starCol, finalHorizon, aerosolRatio * 0.48);

  // General hemisphere fill: sky scattering zenith above + horizon/ground bounce below
  const hemiSky = lerpRgb01(finalZenith, finalHorizon, 0.45);
  const hemiGround = scaleRgb01(finalHorizon, 0.55);

  return {
    zenithHex: rgb01ToHex(finalZenith),
    horizonHex: rgb01ToHex(finalHorizon),
    sunLightHex: rgb01ToHex(filteredSun),
    hemiSkyHex: rgb01ToHex(hemiSky),
    hemiGroundHex: rgb01ToHex(hemiGround),
    fogHex: rgb01ToHex(finalHorizon),
    atmoDensity,
  };
}
