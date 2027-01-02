/**
 * Zook Astro — Shared Magnetospheric Aurora Physics
 *
 * Single source of truth for both the Orbital 3D Globe (`gslGlobeGasAuroraModifiers.ts`)
 * and the Ground Volumetric Sky (`terrainSkyAurora.wgsl`). Derives auroral oval latitude
 * from the dipole L-shell magnetopause standoff radius (`cos(lat) = sqrt(1 / R_mp)`),
 * intensity from `magneticField` dynamo + stellar wind flux, and emission spectra from
 * the body's atmospheric gas composition (`H2/He`, `O2/N2`, `CO2`, `CH4/NH3`, `SO2/H2SO4`).
 */

import type { RealisticMagneticField, RealisticMoon } from '../../../../types/astrophysics';
import type { RealisticPlanetBody } from '../../../data/starSystemData';
import type { PlanetParams } from '../planetGen/planetParams';
import type { PlanetVisualPalette } from '../planetGen/planetParamsBuilder';

const DEG_TO_RAD = Math.PI / 180;

export type RgbTriplet = readonly [number, number, number];

export interface AuroraSpectrum {
  lowerRgb: RgbTriplet;
  coreRgb: RgbTriplet;
  upperRgb: RgbTriplet;
}

export interface MagnetosphericAuroraParams {
  intensity: number;
  ovalLatRad: number;
  dipoleTiltRad: number;
  magnetopauseRp: number;
  lowerRgb: RgbTriplet;
  coreRgb: RgbTriplet;
  upperRgb: RgbTriplet;
  isGasWorld: boolean;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

/** Open–closed dipole L-shell auroral oval latitude (degrees) from magnetopause radius in Rp. */
export function computeAuroralOvalLatDeg(magnetopauseRp: number): number {
  const rMp = Math.max(1.15, Number.isFinite(magnetopauseRp) ? magnetopauseRp : 10);
  const sinTheta = Math.sqrt(1 / rMp);
  return clamp((Math.acos(sinTheta) * 180) / Math.PI, 35.0, 84.5);
}

const SPEC_H2_HE: AuroraSpectrum = {
  lowerRgb: [0.18, 0.96, 1.38],
  coreRgb: [0.48, 0.26, 1.40],
  upperRgb: [1.26, 0.20, 1.08],
};
const SPEC_O2_N2: AuroraSpectrum = {
  lowerRgb: [0.78, 0.18, 1.24],
  coreRgb: [0.14, 1.18, 0.46],
  upperRgb: [1.12, 0.16, 0.32],
};
const SPEC_CO2: AuroraSpectrum = {
  lowerRgb: [0.38, 0.56, 1.32],
  coreRgb: [0.24, 0.92, 0.88],
  upperRgb: [1.08, 0.38, 0.22],
};
const SPEC_CH4_NH3: AuroraSpectrum = {
  lowerRgb: [0.66, 0.20, 1.28],
  coreRgb: [0.16, 1.04, 1.12],
  upperRgb: [1.18, 0.42, 0.72],
};
const SPEC_SO2: AuroraSpectrum = {
  lowerRgb: [0.92, 0.24, 1.18],
  coreRgb: [1.16, 0.88, 0.18],
  upperRgb: [1.24, 0.26, 0.18],
};

function addWeighted(acc: [number, number, number], src: RgbTriplet, w: number): void {
  acc[0] += src[0] * w;
  acc[1] += src[1] * w;
  acc[2] += src[2] * w;
}

/** Blends spectroscopic aurora emission colors from atmospheric gas composition fractions. */
export function deriveAuroraSpectrumFromGases(
  gases: Record<string, number> | undefined,
  isGasWorld: boolean
): AuroraSpectrum {
  if (!gases) return isGasWorld ? SPEC_H2_HE : SPEC_O2_N2;

  let wH2 = Math.max(0, (gases.H2 ?? 0) + (gases.He ?? 0));
  const wO2N2 = Math.max(0, (gases.N2 ?? 0) * 0.65 + (gases.O2 ?? 0) * 1.45);
  const wCO2 = Math.max(0, gases.CO2 ?? 0);
  const wCH4NH3 = Math.max(0, (gases.CH4 ?? 0) + (gases.NH3 ?? 0) * 1.6 + (gases.CH4_NH3_H2O ?? 0) * 0.6);
  const wSO2 = Math.max(0, (gases.SO2 ?? 0) + (gases.H2SO4 ?? 0) * 1.5 + (gases.SO ?? 0));
  if (isGasWorld) wH2 = Math.max(wH2, 0.75);

  const wSum = wH2 + wO2N2 + wCO2 + wCH4NH3 + wSO2;
  if (wSum <= 0.01) return isGasWorld ? SPEC_H2_HE : SPEC_O2_N2;

  const lower: [number, number, number] = [0, 0, 0];
  const core: [number, number, number] = [0, 0, 0];
  const upper: [number, number, number] = [0, 0, 0];
  const parts: Array<[number, AuroraSpectrum]> = [
    [wH2, SPEC_H2_HE],
    [wO2N2, SPEC_O2_N2],
    [wCO2, SPEC_CO2],
    [wCH4NH3, SPEC_CH4_NH3],
    [wSO2, SPEC_SO2],
  ];
  for (const [w, spec] of parts) {
    if (w <= 0) continue;
    addWeighted(lower, spec.lowerRgb, w);
    addWeighted(core, spec.coreRgb, w);
    addWeighted(upper, spec.upperRgb, w);
  }
  const inv = 1 / wSum;
  return {
    lowerRgb: [lower[0] * inv, lower[1] * inv, lower[2] * inv],
    coreRgb: [core[0] * inv, core[1] * inv, core[2] * inv],
    upperRgb: [upper[0] * inv, upper[1] * inv, upper[2] * inv],
  };
}

/** Fallback spin/atmosphere aurora intensity when no `magneticField` object exists. */
function fallbackSpinAuroraIntensity(params: PlanetParams, palette: PlanetVisualPalette): number {
  const pBar = params.surfacePressureBar ?? (palette.isNoSurface ? 10 : palette.atmosphereOpacity);
  if (palette.atmosphereOpacity < 0.08 && pBar < 0.01) return 0.0;
  if (palette.isNoSurface) {
    return params.eqTemp >= 900 ? 0.58 : params.rotationBands >= 1.0 ? 0.92 : 0.65;
  }
  if (palette.isMolten || params.rotationBands <= 0.25) return 0.0;
  const spinFactor = clamp(params.rotationBands / 3.0, 0.2, 1.0);
  const gravFactor = clamp(params.gravity / 0.85, 0.25, 1.0);
  return clamp(0.78 * spinFactor * gravFactor * Math.min(1.0, palette.atmosphereOpacity * 2.2), 0.0, 1.0);
}

/** Derives complete magnetospheric aurora geometry, intensity, and emission spectrum. */
export function deriveMagnetosphericAurora(
  planet: RealisticPlanetBody | null | undefined,
  moon: RealisticMoon | null | undefined,
  params: PlanetParams,
  palette: PlanetVisualPalette,
  overrideIntensity?: number
): MagnetosphericAuroraParams {
  const activeBody = moon ?? planet;
  const mag = activeBody?.magneticField;
  const isGasWorld = palette.isNoSurface;

  const magnetopauseRp = mag?.magnetopauseRadiusRp && mag.magnetopauseRadiusRp > 0
    ? mag.magnetopauseRadiusRp
    : isGasWorld ? 40 : 10;
  const ovalLatDeg = mag?.auroralOvalLatDeg && mag.auroralOvalLatDeg > 0
    ? mag.auroralOvalLatDeg
    : computeAuroralOvalLatDeg(magnetopauseRp);
  const dipoleTiltDeg = mag?.dipoleTiltDeg && mag.dipoleTiltDeg > 0
    ? mag.dipoleTiltDeg
    : mag?.dynamoStatus?.includes('Ionic') ? 42 : 11;

  const spectrum = deriveAuroraSpectrumFromGases(activeBody?.gases, isGasWorld);

  let intensity = 0;
  if (overrideIntensity !== undefined && Number.isFinite(overrideIntensity)) {
    intensity = clamp(overrideIntensity, 0, 2);
  } else {
    const pBar = activeBody?.pressureBar ?? params.surfacePressureBar ?? (isGasWorld ? 10 : palette.atmosphereOpacity);
    if (!isGasWorld && palette.atmosphereOpacity < 0.06 && pBar < 0.005) {
      intensity = 0;
    } else if (mag) {
      if (!mag.hasActiveDynamo && mag.surfaceFieldGauss <= 0.02 && (mag.auroraPowerIndex ?? 0) <= 0.01) {
        intensity = 0;
      } else {
        const atmoFactor = isGasWorld
          ? 1.0
          : clamp(0.28 + Math.min(0.72, pBar * 1.4 + palette.atmosphereOpacity * 0.9), 0.25, 1.0);
        if (mag.auroraPowerIndex !== undefined && Number.isFinite(mag.auroraPowerIndex)) {
          intensity = clamp(mag.auroraPowerIndex * atmoFactor, 0, 1.45);
        } else {
          const aRaw = (planet as { a?: number; semiMajorAxisAU?: number } | null | undefined);
          const aAU = Math.max(0.05, aRaw?.a ?? aRaw?.semiMajorAxisAU ?? 1.0);
          const windScale = clamp(Math.pow(1.0 / (aAU * aAU), 0.16), 0.65, 1.45);
          intensity = clamp((0.32 + Math.log10(1 + Math.max(0, mag.surfaceFieldGauss) * 3.0) * 0.72) * windScale * atmoFactor, 0, 1.35);
        }
      }
    } else {
      intensity = fallbackSpinAuroraIntensity(params, palette);
    }
  }

  return {
    intensity,
    ovalLatRad: clamp(ovalLatDeg, 35.0, 84.5) * DEG_TO_RAD,
    dipoleTiltRad: clamp(dipoleTiltDeg, 0.0, 60.0) * DEG_TO_RAD,
    magnetopauseRp,
    lowerRgb: spectrum.lowerRgb,
    coreRgb: spectrum.coreRgb,
    upperRgb: spectrum.upperRgb,
    isGasWorld,
  };
}

/** Realistic magnetosphere metadata for `SplatDebugView` preset worlds. */
export function buildPresetMagneticField(id: string, gasGiant: boolean): RealisticMagneticField {
  const mk = (
    g: number, rMp: number, tilt: number, power: number, shield: number,
    dynamo: string, core: string, desc: string, imp: string
  ): RealisticMagneticField => ({
    surfaceFieldGauss: g,
    surfaceFieldMicroTesla: Math.round(g * 1000) / 10,
    magneticMomentEarth: Math.round((g / 0.5) * (gasGiant ? 1400 : 1) * 100) / 100,
    dynamoStatus: dynamo,
    hasActiveDynamo: true,
    coreState: core,
    magnetopauseRadiusRp: rMp,
    bowShockRadiusRp: Math.round(rMp * 13.2) / 10,
    shieldingEfficiencyPct: shield,
    radiationLevel: shield >= 85 ? 'Minimal' : shield >= 50 ? 'Moderate' : 'High',
    auroraDescription: desc,
    auroralOvalLatDeg: Math.round(computeAuroralOvalLatDeg(rMp) * 10) / 10,
    dipoleTiltDeg: tilt,
    auroraPowerIndex: power,
    biosphereImplication: imp,
  });

  if (gasGiant || id === 'jovian') {
    return mk(4.3, 46.0, 9.6, 1.05, 99, 'Active (Metallic Hydrogen Dynamo)', 'Convective Metallic Hydrogen', 'Relativistic Polar Ovals', 'Traps intense radiation belts; upper envelope protected from solar wind.');
  }
  switch (id) {
    case 'ocean':
      return mk(0.46, 9.4, 11.4, 0.56, 90, 'Active (Molten Fe-Ni Core)', 'Convective Molten Fe-Ni', 'Dynamic Polar Curtains', 'Shields atmosphere from stellar wind and enables surface land life.');
    case 'aurora':
      return mk(0.68, 3.8, 14.0, 1.25, 74, 'Active (Storm-Compressed Dynamo)', 'Convective Molten Fe-Ni', 'Intense Substorm Ovals', 'Compressed magnetopause drives vivid mid-latitude geomagnetic storms.');
    case 'ammonia':
      return mk(0.28, 6.2, 22.0, 0.72, 82, 'Active (Hybrid Ionic-Core Dynamo)', 'Pressurized NH3-H2O Mantle', 'Tilted Cryo-Auroral Arcs', 'Tilted dipole shields the nitrogen-ammonia atmosphere.');
    case 'storm':
      return mk(0.84, 11.8, 8.5, 0.64, 96, 'Active (Molten Fe-Ni Core)', 'Convective Molten Fe-Ni', 'High-Latitude Polar Curtains', 'Strong shielding preserves dense tropical super-Earth atmosphere.');
    case 'savanna':
      return mk(0.39, 8.4, 13.2, 0.48, 87, 'Active (Molten Fe-Ni Core)', 'Convective Molten Fe-Ni', 'Dynamic Polar Curtains', 'Shields atmosphere from stellar wind and enables surface land life.');
    default:
      return mk(0.50, 9.8, 11.0, 0.58, 92, 'Active (Molten Fe-Ni Core)', 'Convective Molten Fe-Ni', 'Dynamic Polar Curtains', 'Shields atmosphere from stellar wind and enables surface land life.');
  }
}

export interface GroundAuroraLight {
  lightRgb: [number, number, number];
  strength: number;
  dirLocal: [number, number, number];
  rimTintWeight: number;
}

function smoothstep01(e0: number, e1: number, x: number): number {
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
}

/** Computes downward aurora irradiance, shimmer, and local poleward arc direction for terrain lighting. */
export function computeGroundAuroraLight(
  aur: MagnetosphericAuroraParams,
  anchorDir: readonly [number, number, number],
  sunElev: number,
  atmo: number,
  pressureBar: number,
  cloudCoverage: number,
  timeSec: number,
  planetSeed: number
): GroundAuroraLight {
  if (aur.intensity <= 0.01 || (pressureBar < 0.008 && atmo < 0.06)) {
    return { lightRgb: [0, 0, 0], strength: 0, dirLocal: [0, 1, 0], rimTintWeight: 0 };
  }
  const nightVis = 1 - smoothstep01(-0.14, 0.16, sunElev);
  const vividBoost = smoothstep01(1.35, 1.65, aur.intensity);
  const dayFloor = vividBoost * 0.12 * (1 - smoothstep01(0.25, 0.65, sunElev));
  const ovalLatRad = clamp(aur.ovalLatRad, 0.58, 1.48);
  const dipoleTiltRad = aur.dipoleTiltRad;
  const magY = anchorDir[0] * Math.sin(dipoleTiltRad) + anchorDir[1] * Math.cos(dipoleTiltRad);
  const magLatRad = Math.asin(clamp(Math.abs(magY), 0, 1));
  const hemiSign = magY >= 0 ? 1 : -1;
  const deltaLat = magLatRad - ovalLatRad;
  const ovalEnv = Math.exp(-Math.pow(Math.max(0, Math.abs(deltaLat) - 0.14) / 0.44, 2));
  const latGain = Math.max(ovalEnv, vividBoost * 0.92);
  const cloudAtten = 1 - clamp(cloudCoverage, 0, 1) * 0.45;
  const seedPh = ((planetSeed & 0xffff) * 0.0173) % 6.2831853;
  const shimmer = 0.86 + 0.14 * (0.62 * Math.sin(timeSec * 0.47 + seedPh) + 0.38 * Math.cos(timeSec * 1.13 + seedPh * 1.7));
  const strength = clamp(Math.max(nightVis, dayFloor) * clamp(aur.intensity, 0, 1.75) * latGain * cloudAtten * shimmer, 0, 1.65);
  if (strength <= 1e-4) {
    return { lightRgb: [0, 0, 0], strength: 0, dirLocal: [0, 1, 0], rimTintWeight: 0 };
  }

  const hueWave = 0.5 + 0.5 * Math.sin(timeSec * 0.29 + seedPh * 0.8);
  const accentMix = 0.18 + 0.16 * hueWave;
  const scale = strength * 0.24;
  const luR = aur.lowerRgb[0] + (aur.upperRgb[0] - aur.lowerRgb[0]) * 0.35;
  const luG = aur.lowerRgb[1] + (aur.upperRgb[1] - aur.lowerRgb[1]) * 0.35;
  const luB = aur.lowerRgb[2] + (aur.upperRgb[2] - aur.lowerRgb[2]) * 0.35;
  const lightRgb: [number, number, number] = [
    (aur.coreRgb[0] + (luR - aur.coreRgb[0]) * accentMix) * scale,
    (aur.coreRgb[1] + (luG - aur.coreRgb[1]) * accentMix) * scale,
    (aur.coreRgb[2] + (luB - aur.coreRgb[2]) * accentMix) * scale,
  ];

  const poleShift = clamp(-deltaLat * hemiSign * 2.2, -1.25, 1.25) * (1 - vividBoost * 0.75);
  const horz = clamp(poleShift * 0.85 + (Math.abs(poleShift) < 0.35 ? hemiSign * 0.24 : 0), -0.82, 0.82);
  const ovalYaw = (((Math.imul(planetSeed | 0, 2654435761) >>> 0) / 4294967296) - 0.5) * 0.5;
  const dirX = -Math.sin(ovalYaw) * horz;
  const dirZ = -Math.cos(ovalYaw) * horz;
  const dirY = Math.sqrt(Math.max(0.20, 1 - horz * horz));
  const invLen = 1 / Math.hypot(dirX, dirY, dirZ);
  return {
    lightRgb,
    strength,
    dirLocal: [dirX * invLen, dirY * invLen, dirZ * invLen],
    rimTintWeight: 0.25 + 0.35 * hueWave,
  };
}
