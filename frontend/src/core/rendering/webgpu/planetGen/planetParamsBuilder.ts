/**
 * Zook Astro — Stage 3 Deterministic Body → `PlanetParams` & Visual Palette
 *
 * Single pure algebraic contract shared across ALL three planet views:
 *   1. Orrery 3D (`PlanetNode3D` / `MoonNode3D`)
 *   2. Telemetry Modal `Surface Live` globe (`ProceduralPlanetPortrait`)
 *   3. `Surface & Topography` (`Map` / `Globe` views)
 *
 * Runs in <0.05 ms with ZERO grid allocation and ZERO TypeScript noise baking.
 */

import type {
  RealisticPlanetBody,
  RealisticPlanetaryZone,
} from '../../../../core/data/starSystemData';
import { resolveHostStarForBody } from '../../../../core/data/starSystemHelpers';
import type {
  RealisticHydrosphere,
  RealisticMoon,
  RealisticStarNode,
} from '../../../../types/astrophysics';
import { computeSurfaceModelCacheKey } from '../../../../components/stargen/surface/data/surfaceModelData';
import { foldEffectiveObliquityDeg } from '../../../../components/stargen/surface/generation/obliquityClimate';
import {
  PLANET_TECTONIC_MODE,
  type PlanetParams,
  type PlanetTectonicMode,
} from './planetParams';
import {
  computeHorizontalTempDamping,
  computeLightGasFraction,
  computeOpticalDepthIR,
  evalZeroMeanTempPerturbation,
} from './planetTemperatureModel';
import { derivePhysicalAtmosphereColors } from './planetAtmosphereColor';
import {
  classifyPlanetBiosphere,
  type BiosphereFloraTier,
} from './planetBiosphereClass';

export interface PlanetVisualPalette {
  oceanDeepHex: string;
  oceanShallowHex: string;
  landLowHex: string;
  landHighHex: string;
  floraHex: string;
  iceHex: string;
  cloudHex: string;
  atmoHex: string;
  skyZenithHex?: string;
  skyHorizonHex?: string;
  starColorHex: string;
  defaultCloudCoverage: number;
  atmosphereOpacity: number;
  freezingPointK: number;
  iceCapFrac?: number | null;
  hasBiosphere: boolean;
  biosphereTier: BiosphereFloraTier;
  hasTerrestrialFlora: boolean;
  hasMarineFlora: boolean;
  hasLiquid: boolean;
  isMolten: boolean;
  isNoSurface: boolean;
  isIcy: boolean;
  solventKey: string;
}

const VALID_HEX6_RE = /^#[0-9a-fA-F]{6}$/;

function pickHex(override: string | undefined, fallback: string): string {
  return override && VALID_HEX6_RE.test(override) ? override : fallback;
}

/**
 * Maps a normalized polar ice cap coverage override [0..1] to an effective
 * `freezingPointK` compatible with `samplePlanet.wgsl`'s latitude temperature curve.
 *   - 0.0 => 0 (disables `hasFreeze` in all WGSL shaders)
 *   - 1.0 => guaranteed full snowball world
 */
export function computeFreezingPointForIceCapSize(
  eqTemp: number,
  iceCapSize: number,
  isTidallyLocked: boolean,
  effObliqDeg: number,
  radiativeEqTempK?: number,
  horizTempDamping?: number
): number {
  const c = clamp(iceCapSize, 0, 1);
  const tSurf = clamp(eqTemp, 20, 4200);
  if (c <= 0.001) return 0;
  if (c >= 0.999) return Math.max(tSurf * 1.45 + 48, 350);

  const tEq = clamp(radiativeEqTempK ?? tSurf, 15, 4200);
  const deltaTGH = tSurf - tEq;
  const damping = clamp(horizTempDamping ?? 0.46, 0.0, 1.0);

  if (isTidallyLocked) {
    const cosPsi = -1 + 2 * c;
    const g = evalZeroMeanTempPerturbation({ latRad: 0, isTidallyLocked: true, cosPsi });
    const tAtEdge = tEq * (1 + damping * g) + deltaTGH;
    return clamp(tAtEdge + 8 + (c - 0.5) * 16, 15, 4500);
  }
  const invBlend = effObliqDeg >= 54 ? 1 : 0;
  const latRad = invBlend >= 0.5 ? c * Math.PI * 0.5 : (1 - c) * Math.PI * 0.5;
  const g = evalZeroMeanTempPerturbation({ latRad, isTidallyLocked: false, invBlend });
  const tAtEdge = tEq * (1 + damping * g) + deltaTGH;
  return clamp(tAtEdge + 8 + (c * 20 - 10), 15, 4500);
}

export interface GpuPlanetPointSample {
  elevation: number;
  temperatureK: number;
  moisture: number;
  cloudDensity: number;
  windE?: number;
  windN?: number;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function hashStringU32(input: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}

function hashUnit(seed: number, salt: number): number {
  let h = (seed >>> 0) ^ Math.imul(salt + 1, 0x9e3779b1);
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  return (h >>> 0) / 0xffffffff;
}

function classifyBody(
  planet: RealisticPlanetBody,
  moon?: RealisticMoon | null
) {
  const isMoon = Boolean(moon);
  const activeBody = moon || planet;
  const bodyClass = isMoon ? moon?.moonClass || '' : planet.planetClass || '';
  const lower = bodyClass.toLowerCase();

  const isClassGiant =
    lower.includes('gas giant') ||
    lower.includes('ice giant') ||
    lower.includes('neptune') ||
    lower.includes('jupiter') ||
    lower.includes('gas dwarf') ||
    lower.includes('sub-neptune');

  const isGasGiant = !isMoon && (isClassGiant || planet.gasFrac >= 0.015 || planet.massEarth >= 15);
  const isIceGiant =
    isGasGiant &&
    (lower.includes('ice giant') ||
      lower.includes('neptune') ||
      lower.includes('gas dwarf') ||
      lower.includes('sub-neptune') ||
      ((planet.iceFrac ?? 0) > (planet.gasFrac ?? 0) && planet.massEarth < 65));

  const hydro = activeBody.hydrosphere as RealisticHydrosphere | null | undefined;
  const solventRaw = hydro?.solvent || 'None';
  const solventLower = solventRaw.toLowerCase();

  const isSupercritical =
    !isGasGiant &&
    (solventLower.includes('supercritical') ||
      lower.includes('supercritical') ||
      lower.includes('steam world') ||
      lower.includes('water giant') ||
      (activeBody.pressureBar === null && !isMoon));

  const isNoSurface = isGasGiant || isSupercritical;
  const tempK = activeBody.surfaceTempK || activeBody.T_eq || 288;
  const isMolten =
    !isNoSurface &&
    (tempK >= 800 ||
      lower.includes('molten') ||
      lower.includes('lava') ||
      solventLower.includes('magma') ||
      solventLower.includes('lava') ||
      solventLower.includes('silicate'));

  const rawCov = hydro?.coveragePct ?? 0;
  const stateLower = hydro?.state?.toLowerCase() ?? '';
  let coverageFrac = isNoSurface
    ? 0
    : isMolten && (rawCov <= 0 || solventLower.includes('magma'))
      ? clamp((1 + ((tempK - 800) / 700) * 99) / 100, 0.01, 1.0)
      : clamp(rawCov / 100, 0, 1);

  let hasLiquid = !isNoSurface && coverageFrac > 0.005;
  const isOceanClass =
    !isNoSurface &&
    !isMolten &&
    (lower.includes('ocean world') ||
      lower.includes('ocean super-earth') ||
      lower.includes('ocean moon') ||
      lower.includes('pelagic') ||
      lower.includes('water world') ||
      lower.includes('hycean'));
  const isGlobalOcean =
    !isNoSurface &&
    !isMolten &&
    (isOceanClass ||
      (hasLiquid &&
        (coverageFrac >= 0.995 ||
          stateLower.includes('100%') ||
          stateLower.includes('global surface liquid'))));
  if (isGlobalOcean) {
    hasLiquid = true;
    coverageFrac = 1.0;
  }

  const isIcy =
    !isNoSurface &&
    (lower.includes('ice') ||
      lower.includes('frozen') ||
      lower.includes('cryo') ||
      (tempK < 250 && (activeBody.iceFrac ?? 0) >= 0.25) ||
      (tempK < 220 && hasLiquid));

  const pressureBar = activeBody.pressureBar ?? (isNoSurface ? 10 : 0);
  const gravityG = Math.max(0.05, activeBody.gravityG || 1.0);
  const isTidallyLocked = ((isMoon ? '' : planet.spinState) || '').includes('1:1');
  const rotHours = Math.abs(activeBody.rotationHours || 24);
  const hasBiosphere = Boolean(hydro?.biosphere && !isNoSurface);

  const isVolcanicActive =
    !isNoSurface &&
    (isMolten ||
      lower.includes('venusian') ||
      lower.includes('sulfuric') ||
      lower.includes('sulfurous') ||
      lower.includes('sulfur') ||
      lower.includes('so2') ||
      lower.includes('h2so4') ||
      lower.includes('volcanic') ||
      solventLower.includes('sulfuric') ||
      solventLower.includes('h2so4') ||
      solventLower.includes('so2') ||
      solventLower.includes('sulfur dioxide') ||
      solventLower.includes('sulfurous') ||
      (!hasLiquid && pressureBar >= 5.0 && (activeBody.gases?.CO2 ?? 0) >= 0.45 && tempK >= 500));

  const isTitanHaze =
    !isNoSurface &&
    !isMolten &&
    pressureBar >= 1.2 &&
    tempK <= 165 &&
    ((activeBody.gases?.CH4 ?? 0) >= 0.008 || (activeBody.gases?.N2 ?? 0) >= 0.45);
  const isExplicitVenusian =
    lower.includes('venusian') ||
    lower.includes('sulfuric') ||
    lower.includes('sulfurous') ||
    solventLower.includes('sulfuric') ||
    solventLower.includes('h2so4');
  const isVenusianShroud =
    !isNoSurface &&
    !isMolten &&
    pressureBar >= 0.5 &&
    (isExplicitVenusian ||
      (!hasLiquid &&
        pressureBar >= 5.0 &&
        ((activeBody.gases?.CO2 ?? 0) >= 0.35 ||
          (activeBody.gases?.SO2 ?? 0) >= 0.005 ||
          tempK >= 420)) ||
      (pressureBar >= 10.0 && tempK >= 440));
  const isCloudShrouded = isVenusianShroud || isTitanHaze;

  const rawTeq =
    activeBody.T_eq && activeBody.T_eq > 0
      ? activeBody.T_eq
      : activeBody.greenhouseK
        ? Math.max(15, tempK - activeBody.greenhouseK)
        : tempK;
  const radiativeEqTempK = tempK >= rawTeq ? clamp(rawTeq, 15, tempK) : clamp(rawTeq, 15, 4200);
  const greenhouseDeltaK = tempK - radiativeEqTempK;
  const tauIR = computeOpticalDepthIR(radiativeEqTempK, tempK);
  const lightGasFrac = computeLightGasFraction(activeBody.gases);
  const oceanCoverageFrac = hasLiquid ? coverageFrac : 0;
  const horizTempDamping = computeHorizontalTempDamping({
    pressureBar,
    tauIR,
    lightGasFrac,
    oceanCoverageFrac,
  });

  return {
    isMoon,
    activeBody,
    bodyClass,
    lower,
    hydro,
    solventRaw,
    solventLower,
    isGasGiant,
    isIceGiant,
    isSupercritical,
    isNoSurface,
    tempK,
    radiativeEqTempK,
    greenhouseDeltaK,
    tauIR,
    horizTempDamping,
    isMolten,
    isVolcanicActive,
    isTitanHaze,
    isVenusianShroud,
    isCloudShrouded,
    isOceanClass,
    isGlobalOcean,
    coverageFrac,
    hasLiquid,
    isIcy,
    pressureBar,
    gravityG,
    isTidallyLocked,
    rotHours,
    hasBiosphere,
  };
}

function resolveSolventKey(solventLower: string, isMolten: boolean, hasLiquid: boolean): string {
  if (isMolten && hasLiquid) return 'Silicate Magma';
  if (solventLower.includes('sulfuric') || solventLower.includes('h2so4')) return 'H2SO4';
  if (solventLower.includes('sulfur dioxide') || solventLower.includes('so2')) return 'SO2';
  if (solventLower.includes('methane') || solventLower.includes('ethane') || solventLower.includes('ch4')) {
    return 'CH4-C2H6';
  }
  if (solventLower.includes('ammonia') || solventLower.includes('nh3')) {
    return 'NH3-H2O';
  }
  if (solventLower.includes('h2o') && solventLower.includes('co2')) return 'H2O + CO2';
  if (solventLower.includes('co2')) return 'CO2';
  if (solventLower.includes('perchlorate')) return 'Perchlorate';
  if (solventLower.includes('brine') || solventLower.includes('nacl') || solventLower.includes('mgso4')) {
    return 'Brine';
  }
  if (solventLower.includes('n2') || solventLower.includes('nitrogen')) return 'N2';
  if (hasLiquid) return 'H2O';
  return 'None';
}

/**
 * Deterministically derives the exact 64-byte `PlanetParams` struct for any
 * planet or moon across Orrery, Telemetry Modal, and Surface Explorer.
 */
export function buildPlanetParamsForBody(
  planet: RealisticPlanetBody,
  moon?: RealisticMoon | null,
  zone?: RealisticPlanetaryZone | null,
  stars?: RealisticStarNode[] | null
): PlanetParams {
  const info = classifyBody(planet, moon);
  const customMaps = (moon ? moon.customSurfaceMaps : planet.customSurfaceMaps) ?? null;
  const cacheKey = computeSurfaceModelCacheKey(planet, moon, zone, stars);
  const baseSeed = hashStringU32(cacheKey);
  const planetSeed = customMaps?.heightmapUrl
    ? (baseSeed ^ hashStringU32(customMaps.heightmapUrl)) >>> 0
    : baseSeed;

  const isAmmoniaSolvent = info.solventLower.includes('ammonia') || info.solventLower.includes('nh3');
  let tectonicMode: PlanetTectonicMode = PLANET_TECTONIC_MODE.TERRESTRIAL_PLATES;
  if (info.isNoSurface) {
    tectonicMode = PLANET_TECTONIC_MODE.GAS_ENVELOPE;
  } else if (info.isVolcanicActive) {
    tectonicMode = PLANET_TECTONIC_MODE.TIDAL_VOLCANIC;
  } else if (info.isIcy && !info.isGlobalOcean && !isAmmoniaSolvent) {
    tectonicMode = PLANET_TECTONIC_MODE.OCEAN_ICE_SHELL;
  } else if (info.pressureBar < 0.005 || info.gravityG < 0.28) {
    tectonicMode = PLANET_TECTONIC_MODE.STAGNANT_LID;
  }

  const seaLevel =
    info.isNoSurface || !info.hasLiquid
      ? 0.0
      : customMaps?.seaLevel !== undefined
        ? clamp(customMaps.seaLevel, 0.001, 0.99)
        : info.isGlobalOcean
          ? 1.25
          : clamp(0.24 + info.coverageFrac * 0.52, 0.24, 0.76);

  const effObliqDeg = foldEffectiveObliquityDeg(info.activeBody.axialTiltDeg);
  const obliquity = (effObliqDeg * Math.PI) / 180;

  let rotationBands = 3.0;
  if (info.isCloudShrouded) rotationBands = info.isTidallyLocked ? -1.0 : 8.0;
  else if (info.isTidallyLocked) rotationBands = 0.0;
  else if (info.rotHours > 96) rotationBands = 1.0;
  else if (info.rotHours < 16) rotationBands = 5.5;

  const continentScale = 1.35 + hashUnit(planetSeed, 11) * 0.8;
  const ridgeStrength = info.isNoSurface
    ? 0.2
    : info.isVolcanicActive
      ? 0.58 + hashUnit(planetSeed, 23) * 0.16
      : clamp(0.32 + (1.2 / Math.max(0.45, info.gravityG)) * 0.14, 0.25, 0.72);

  const moistureBias = info.isNoSurface
    ? 0.12
    : info.hasLiquid
      ? clamp((info.coverageFrac - 0.5) * 0.55 + Math.min(0.14, info.pressureBar * 0.04), -0.35, 0.28)
      : -0.45;

  const atmoLapseFactor = Math.min(1.0, Math.pow(Math.max(0, info.pressureBar) / 0.15, 0.45));
  const lapseRate =
    info.isNoSurface || info.pressureBar < 0.002
      ? 0.0
      : clamp(42.0 * atmoLapseFactor * (0.65 + 0.35 * Math.min(2.2, info.gravityG)), 8.0, 88.0);

  // Physically-grounded impact crater density [0..1] scaled by atmosphere, age/gravity & volcanic resurfacing
  let craterDensity = 0.0;
  if (info.isNoSurface) {
    craterDensity = 0.0;
  } else if (info.isMolten) {
    craterDensity = 0.08;
  } else if (info.pressureBar < 0.005) {
    craterDensity = 0.95;
  } else if (info.pressureBar < 0.05) {
    const t = (info.pressureBar - 0.005) / 0.045;
    craterDensity = 0.85 + t * (0.55 - 0.85);
  } else if (info.pressureBar < 0.35) {
    const t = (info.pressureBar - 0.05) / 0.3;
    craterDensity = 0.55 + t * (0.22 - 0.55);
  } else {
    craterDensity = clamp(0.18 - info.pressureBar * 0.03, 0.06, 0.18);
  }
  if (!info.isNoSurface && !info.isMolten && (info.isMoon || info.gravityG < 0.35)) {
    craterDensity = clamp(craterDensity + 0.08, 0.0, 1.0);
  }
  if (!info.isNoSurface && !info.isMolten && info.isVolcanicActive) {
    craterDensity = Math.min(craterDensity, 0.14);
  }

  // Relief scale / max macro elevation in meters (~10.5 km average Earth, up to 27–42 km low-g/Mars-like)
  const reliefJitter = 0.94 + hashUnit(planetSeed, 37) * 0.16;
  const volcanicBoost =
    info.isVolcanicActive || tectonicMode === PLANET_TECTONIC_MODE.STAGNANT_LID ? 1.22 : 1.0;
  let maxElevationMeters = 0;
  if (info.isNoSurface) {
    maxElevationMeters = 0;
  } else if (tectonicMode === PLANET_TECTONIC_MODE.OCEAN_ICE_SHELL) {
    maxElevationMeters = clamp((4000 / Math.pow(info.gravityG, 0.55)) * reliefJitter, 2000, 11000);
  } else if (info.isIcy) {
    maxElevationMeters = clamp((6800 / Math.pow(info.gravityG, 0.65)) * reliefJitter, 3200, 18000);
  } else {
    maxElevationMeters = clamp(
      (10500 / Math.pow(info.gravityG, 0.85)) * volcanicBoost * reliefJitter,
      4200,
      42000
    );
  }
  maxElevationMeters = Math.round(maxElevationMeters);

  return {
    spinAxis: [0, 1, 0],
    gravity: info.gravityG,
    seaLevel,
    obliquity,
    rotationBands,
    eqTemp: clamp(info.tempK, 20, 4200),
    planetSeed,
    tectonicMode,
    continentScale,
    ridgeStrength,
    moistureBias,
    lapseRate,
    craterDensity,
    maxElevationMeters,
    surfacePressureBar: Math.max(0, info.pressureBar),
    radiativeEqTempK: info.radiativeEqTempK,
    greenhouseDeltaK: info.greenhouseDeltaK,
    tauIR: info.tauIR,
    horizTempDamping: info.horizTempDamping,
    customHeightmapUrl: customMaps?.heightmapUrl,
    customAlbedoUrl: customMaps?.albedoUrl,
    customLonOffsetDeg: customMaps?.lonOffsetDeg ?? 0,
  };
}

/**
 * Pure algebraic visual palette for fragment-shader biome/cloud/atmosphere coloring.
 */
export function derivePlanetVisualPalette(
  planet: RealisticPlanetBody,
  moon?: RealisticMoon | null,
  zone?: RealisticPlanetaryZone | null,
  stars?: RealisticStarNode[] | null
): PlanetVisualPalette {
  const info = classifyBody(planet, moon);
  const resolved = resolveHostStarForBody(planet, zone, stars);
  const starTeff = resolved.star?.Teff ?? resolved.starTeff;
  const starColorHex = resolved.star?.colorHex || resolved.starColorHex || '#fff4e6';
  const solventKey = resolveSolventKey(info.solventLower, info.isMolten, info.hasLiquid);
  const cacheKey = computeSurfaceModelCacheKey(planet, moon, zone, stars);
  const seed = hashStringU32(cacheKey);

  // Flora pigment tint aligned with surfaceBioSolventPalette.ts
  const isWaterSolvent =
    solventKey === 'H2O' ||
    solventKey === 'H2O + CO2' ||
    solventKey === 'Brine' ||
    solventKey === 'Perchlorate';
  let floraHex =
    solventKey === 'NH3-H2O'
      ? '#1c1b1d' // Dark obsidian-charcoal ammonia-solvent vegetation
      : !isWaterSolvent
        ? '#6d328f' // Other exotic solvents (polyphenols)
        : starTeff < 3900
          ? '#5a2666' // M-dwarf IR-absorbing purple
          : starTeff < 5100
            ? '#b87b28' // K-dwarf amber-gold
            : starTeff <= 6800
              ? '#3d7a42' // F/G-star chlorophyll green
              : '#2a8c91'; // A-star cyan-teal

  let oceanDeepHex = '#072452';
  let oceanShallowHex = '#1d7db8';
  let freezingPointK = info.hasLiquid || info.pressureBar >= 0.01 || info.isIcy ? 273.15 : 0;
  if (solventKey === 'Silicate Magma') {
    oceanDeepHex = '#8c1a04';
    oceanShallowHex = '#ff8a1e';
    freezingPointK = 760;
  } else if (solventKey === 'H2SO4') {
    oceanDeepHex = '#706212';
    oceanShallowHex = '#c6b224';
    freezingPointK = 263;
  } else if (solventKey === 'SO2') {
    oceanDeepHex = '#946608';
    oceanShallowHex = '#eec21c';
    freezingPointK = 197.7;
  } else if (solventKey === 'CH4-C2H6') {
    oceanDeepHex = '#381e0a';
    oceanShallowHex = '#8c531e';
    freezingPointK = 90.7;
  } else if (solventKey === 'NH3-H2O') {
    oceanDeepHex = '#2c150e';
    oceanShallowHex = '#6d3a24';
    freezingPointK = 195;
  } else if (solventKey === 'H2O + CO2') {
    oceanDeepHex = '#0c415f';
    oceanShallowHex = '#188eac';
    freezingPointK = 270;
  } else if (solventKey === 'CO2') {
    oceanDeepHex = '#2a3845';
    oceanShallowHex = '#5d7c8c';
    freezingPointK = 216;
  } else if (solventKey === 'Perchlorate') {
    oceanDeepHex = '#0a3872';
    oceanShallowHex = '#1c8ac6';
    freezingPointK = 222;
  } else if (solventKey === 'Brine') {
    oceanDeepHex = '#0a3470';
    oceanShallowHex = '#1a86c6';
    freezingPointK = 250;
  } else if (solventKey === 'N2') {
    oceanDeepHex = '#283655';
    oceanShallowHex = '#6c8ab5';
    freezingPointK = 63;
  }

  let landLowHex = '#8a7154';
  let landHighHex = '#5a504d';
  let iceHex = '#dce9f7';
  let cloudHex = '#f1f5f9';
  let atmoHex = '#60a5fa';

  if (info.isGasGiant && !info.isIceGiant) {
    const huePick = hashUnit(seed, 31);
    if (huePick < 0.33) {
      landLowHex = '#b9895a';
      landHighHex = '#7c4d2d';
      oceanDeepHex = '#d8b98c';
      oceanShallowHex = '#a67449';
      cloudHex = '#f2dec0';
      atmoHex = '#e6c08a';
    } else if (huePick < 0.66) {
      landLowHex = '#9ea8b8';
      landHighHex = '#586274';
      oceanDeepHex = '#d0d7e2';
      oceanShallowHex = '#7d889c';
      cloudHex = '#e8edf5';
      atmoHex = '#b6c7e2';
    } else {
      landLowHex = '#c99363';
      landHighHex = '#8f5236';
      oceanDeepHex = '#e7caa4';
      oceanShallowHex = '#b8764a';
      cloudHex = '#f6e4ca';
      atmoHex = '#efb980';
    }
  } else if (info.isIceGiant) {
    landLowHex = '#2e6da4';
    landHighHex = '#193f6e';
    oceanDeepHex = '#5ca9e6';
    oceanShallowHex = '#2972b3';
    cloudHex = '#d2eaff';
    atmoHex = '#68bdf7';
  } else if (info.isSupercritical) {
    landLowHex = '#93c5fd';
    landHighHex = '#3b82f6';
    oceanDeepHex = '#dbeafe';
    oceanShallowHex = '#60a5fa';
    cloudHex = '#e0f2fe';
    atmoHex = '#60a5fa';
  } else if (info.isMolten) {
    landLowHex = '#2a1d19';
    landHighHex = '#4b3124';
    cloudHex = '#fb923c';
    atmoHex = '#f97316';
  } else if (solventKey === 'NH3-H2O') {
    // Distinct warm brownish/basalt-umber ammonia world (not overridden by isIcy blue tint)
    landLowHex = '#4b3a30';
    landHighHex = '#806756';
    iceHex = '#e4e7ec';
    cloudHex = '#dcd6cf';
    atmoHex = '#b67352';
  } else if (info.isIcy) {
    landLowHex = '#8fa9c2';
    landHighHex = '#b8d1e6';
    iceHex = '#eef5ff';
    atmoHex = '#93c5fd';
  } else if (info.pressureBar < 0.01) {
    // Airless regolith / silicate body
    landLowHex = '#646b75';
    landHighHex = '#434850';
    atmoHex = '#64748b';
  } else if ((info.activeBody.gases?.CO2 || 0) > 0.5 && !info.hasLiquid) {
    landLowHex = '#b37444';
    landHighHex = '#6e4226';
    cloudHex = '#f0d9b5';
    atmoHex = '#e5a36a';
  }

  if (info.isVenusianShroud) {
    cloudHex = '#efe2b8';
    atmoHex = '#e6c078';
  } else if (info.isTitanHaze) {
    cloudHex = '#dfb164';
    atmoHex = '#d89b44';
  }

  const physAtmo = derivePhysicalAtmosphereColors({
    pressureBar: info.pressureBar,
    gases: info.activeBody.gases,
    starTeff,
    gravityG: info.gravityG,
    surfaceTempK: info.tempK,
    hasLiquid: info.hasLiquid,
    isGasGiant: info.isGasGiant,
    isIceGiant: info.isIceGiant,
    isSupercritical: info.isSupercritical,
    isMoltenWorld: info.isMolten,
    sudarskyClass: !info.isMoon ? planet.sudarskyClass : null,
    solventKey,
  });
  atmoHex = physAtmo.atmoHex;
  const skyZenithHex = physAtmo.skyZenithHex;
  const skyHorizonHex = physAtmo.skyHorizonHex;

  // User custom main palette overrides (never alters planetSeed / continents)
  const cp = moon ? moon.customPalette : planet.customPalette;
  if (cp) {
    landLowHex = pickHex(cp.landLowHex, landLowHex);
    landHighHex = pickHex(cp.landHighHex, landHighHex);
    oceanDeepHex = pickHex(cp.oceanDeepHex, oceanDeepHex);
    oceanShallowHex = pickHex(cp.oceanShallowHex, oceanShallowHex);
    floraHex = pickHex(cp.floraHex, floraHex);
    iceHex = pickHex(cp.iceHex, iceHex);
    cloudHex = pickHex(cp.cloudHex, cloudHex);
    atmoHex = pickHex(cp.atmoHex, atmoHex);
  }

  let iceCapFrac: number | null = null;
  if (!moon && !info.isNoSurface && typeof planet.iceCapSize === 'number' && Number.isFinite(planet.iceCapSize)) {
    iceCapFrac = clamp(planet.iceCapSize, 0, 1);
    freezingPointK = computeFreezingPointForIceCapSize(
      info.tempK,
      iceCapFrac,
      info.isTidallyLocked,
      foldEffectiveObliquityDeg(info.activeBody.axialTiltDeg),
      info.radiativeEqTempK,
      info.horizTempDamping
    );
  }

  const defaultCloudCoverage = info.isNoSurface
    ? 0.0
    : info.pressureBar < 0.005
      ? 0.0
      : info.isCloudShrouded
        ? clamp(0.95 + Math.min(0.05, Math.log10(1 + info.pressureBar) * 0.03), 0.95, 1.0)
        : !info.hasLiquid && info.pressureBar < 0.15
          ? clamp(0.08 + info.pressureBar * 0.9, 0.08, 0.24)
          : clamp(
              (info.hasLiquid ? 0.44 : 0.16) + Math.min(0.40, info.pressureBar * 0.15),
              0.12,
              0.86
            );

  const atmosphereOpacity = physAtmo.atmosphereOpacity;
  const bioClass = classifyPlanetBiosphere({
    biosphereRaw: info.hydro?.biosphere,
    isNoSurface: info.isNoSurface,
    isMolten: info.isMolten,
    isIcy: info.isIcy,
    isVenusianShroud: info.isVenusianShroud,
    hasLiquid: info.hasLiquid,
    pressureBar: info.pressureBar,
    tempK: info.tempK,
    freezingPointK,
    solventKey,
  });

  return {
    oceanDeepHex,
    oceanShallowHex,
    landLowHex,
    landHighHex,
    floraHex,
    iceHex,
    cloudHex,
    atmoHex,
    skyZenithHex,
    skyHorizonHex,
    starColorHex,
    defaultCloudCoverage,
    atmosphereOpacity,
    freezingPointK,
    iceCapFrac,
    hasBiosphere: bioClass.hasBiosphere,
    biosphereTier: bioClass.tier,
    hasTerrestrialFlora: bioClass.hasTerrestrialFlora,
    hasMarineFlora: bioClass.hasMarineFlora,
    hasLiquid: info.hasLiquid,
    isMolten: info.isMolten,
    isNoSurface: info.isNoSurface,
    isIcy: info.isIcy,
    solventKey,
  };
}

/**
 * Classifies a 16-byte GPU `samplePlanet()` readback into site telemetry matching
 * the fragment shader biome thresholds.
 */
export function classifyBiomeFromGpuSample(
  sample: GpuPlanetPointSample,
  params: PlanetParams,
  palette: PlanetVisualPalette
): { biome: string; biomeColor: string; isOcean: boolean; featureName: string } {
  if (palette.isNoSurface) {
    return {
      biome:
        params.tectonicMode === PLANET_TECTONIC_MODE.GAS_ENVELOPE
          ? 'Atmospheric Cloud Deck'
          : 'Supercritical Fluid Envelope',
      biomeColor: palette.cloudHex,
      isOcean: false,
      featureName: 'Upper Troposphere',
    };
  }

  const isOcean = palette.hasLiquid && params.seaLevel > 0.001 && sample.elevation <= params.seaLevel;
  if (isOcean) {
    if (palette.isMolten) {
      return {
        biome: sample.elevation < params.seaLevel * 0.55 ? 'Abyssal Magma Trench' : 'Shallow Magma Sea',
        biomeColor: sample.elevation < params.seaLevel * 0.55 ? palette.oceanDeepHex : palette.oceanShallowHex,
        isOcean: true,
        featureName: 'Molten Basin',
      };
    }
    if (palette.freezingPointK > 1 && sample.temperatureK <= palette.freezingPointK - 1.2) {
      return {
        biome: sample.temperatureK <= palette.freezingPointK - 14 ? 'Polar Pack Ice' : 'Marginal Sea Ice',
        biomeColor: palette.iceHex,
        isOcean: false,
        featureName: 'Frozen Shelf',
      };
    }
    const depth = (params.seaLevel - sample.elevation) / Math.max(0.01, params.seaLevel);
    return {
      biome: depth > 0.55 ? 'Abyssal Ocean Trench' : depth > 0.18 ? 'Deep Ocean' : 'Shallow Coastal Shelf',
      biomeColor: depth > 0.18 ? palette.oceanDeepHex : palette.oceanShallowHex,
      isOcean: true,
      featureName: depth > 0.18 ? 'Oceanic Basin' : 'Coastal Shallows',
    };
  }

  const alt =
    params.seaLevel > 0.001
      ? clamp((sample.elevation - params.seaLevel) / Math.max(0.01, 1 - params.seaLevel), 0, 1)
      : sample.elevation;

  if (palette.isMolten) {
    return {
      biome: alt > 0.65 ? 'Active Volcanic Shield' : 'Basalt Volcanic Crust',
      biomeColor: alt > 0.65 ? palette.oceanShallowHex : palette.landLowHex,
      isOcean: false,
      featureName: alt > 0.65 ? 'Caldera Ridge' : 'Basalt Plain',
    };
  }

  if (
    palette.freezingPointK > 1 &&
    (sample.temperatureK <= palette.freezingPointK - 12 ||
      (sample.temperatureK <= palette.freezingPointK - 4 && sample.moisture > 0.25))
  ) {
    return {
      biome: alt > 0.58 ? 'Alpine Glacial Peaks' : 'Glacial Ice Sheet',
      biomeColor: palette.iceHex,
      isOcean: false,
      featureName: alt > 0.58 ? 'Ice Peak' : 'Polar Cap',
    };
  }

  const dT = palette.freezingPointK > 1 ? sample.temperatureK - palette.freezingPointK : sample.temperatureK - 273.15;

  if (palette.freezingPointK > 1 && dT <= 2) {
    return {
      biome: alt > 0.55 ? 'Alpine Tundra' : 'Permafrost Tundra',
      biomeColor: palette.landHighHex,
      isOcean: false,
      featureName: 'Frozen Steppe',
    };
  }

  if (palette.hasLiquid && params.seaLevel > 0.001 && alt < 0.045) {
    return {
      biome: 'Coastal Littoral Shore',
      biomeColor: palette.landLowHex,
      isOcean: false,
      featureName: 'Shoreline Beach',
    };
  }

  if (alt > 0.72) {
    return {
      biome: 'Mountain Cordillera',
      biomeColor: palette.landHighHex,
      isOcean: false,
      featureName: 'Highland Range',
    };
  }

  if (dT >= 115) {
    return {
      biome: sample.moisture < 0.28 ? 'Scorched Dunes / Desert' : 'Scorched Barren Badlands',
      biomeColor: alt > 0.45 ? palette.landHighHex : palette.landLowHex,
      isOcean: false,
      featureName: 'Hyper-Thermal Crust',
    };
  }

  if (dT >= 74) {
    return {
      biome: sample.moisture < 0.35 ? 'Parched Thermal Desert' : 'Scorched Barren Plains',
      biomeColor: alt > 0.45 ? palette.landHighHex : palette.landLowHex,
      isOcean: false,
      featureName: 'Thermal Badlands',
    };
  }

  if (palette.hasTerrestrialFlora && alt < 0.72) {
    if (dT >= 58) {
      if (sample.moisture >= 0.15 && alt < 0.62) {
        return {
          biome: 'Heat-Stressed Scrub',
          biomeColor: palette.landLowHex,
          isOcean: false,
          featureName: 'Arid Scrub Basin',
        };
      }
      return {
        biome: sample.moisture < 0.26 ? 'Arid Dunes / Desert' : 'Silicate Regolith Plains',
        biomeColor: palette.landLowHex,
        isOcean: false,
        featureName: 'Thermal Basin',
      };
    }
    if (dT >= 26 && sample.moisture >= 0.52) {
      return {
        biome: 'Tropical Rainforest',
        biomeColor: palette.floraHex,
        isOcean: false,
        featureName: 'Emergent Canopy',
      };
    }
    if (dT >= 2 && dT < 14 && sample.moisture >= 0.38) {
      return {
        biome: 'Subarctic Boreal Forest',
        biomeColor: palette.floraHex,
        isOcean: false,
        featureName: 'Conifer Taiga',
      };
    }
    if (dT >= 14 && sample.moisture >= 0.48) {
      return {
        biome: 'Temperate Broadleaf Forest',
        biomeColor: palette.floraHex,
        isOcean: false,
        featureName: 'Broadleaf Canopy',
      };
    }
    if (dT >= 10 && sample.moisture >= 0.30 && alt < 0.64) {
      return {
        biome: 'Grassland / Savanna',
        biomeColor: palette.floraHex,
        isOcean: false,
        featureName: 'Savanna Plains',
      };
    }
    if (dT > 2 && sample.moisture >= 0.15 && alt < 0.62) {
      return {
        biome: dT < 10 ? 'Subarctic Shrubland' : 'Chaparral Shrubland',
        biomeColor: palette.landLowHex,
        isOcean: false,
        featureName: 'Scrub Basin',
      };
    }
  } else if (palette.biosphereTier === 'microbial' && dT > 2 && dT < 74 && sample.moisture >= 0.22 && alt < 0.55) {
    return {
      biome: 'Microbial Crust / Algal Mat',
      biomeColor: palette.landLowHex,
      isOcean: false,
      featureName: 'Biofilm Basin',
    };
  }

  if (sample.moisture < 0.26) {
    return {
      biome: 'Arid Dunes / Desert',
      biomeColor: palette.landLowHex,
      isOcean: false,
      featureName: 'Arid Basin',
    };
  }

  return {
    biome: alt > 0.45 ? 'High Plateau / Badlands' : 'Silicate Regolith Plains',
    biomeColor: alt > 0.45 ? palette.landHighHex : palette.landLowHex,
    isOcean: false,
    featureName: alt > 0.45 ? 'Plateau' : 'Continental Plain',
  };
}
