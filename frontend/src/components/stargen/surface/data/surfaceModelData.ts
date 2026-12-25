/**
 * Zook Astro — Planetary Surface Model Data Contracts, Biome Definitions & Caches
 *
 * Pure data layer: zero React, zero Three.js, zero procedural generation algorithms.
 */

import type {
  RealisticPlanetBody,
  RealisticPlanetaryZone,
} from '../../../../core/data/starSystemData';
import { resolveHostStarForBody } from '../../../../core/data/starSystemHelpers';
import { RealisticMoon, RealisticStarNode } from '../../../../types/astrophysics';

export interface SurfacePointTelemetry {
  lat: number;
  lon: number;
  elevationMeters: number;
  elevationKm: number;
  isOcean: boolean;
  temperatureK: number;
  temperatureC: number;
  pressureBar: number;
  biome: string;
  biomeColor: string;
  featureName: string;
}

export interface SolventSeaPalette {
  solventKey: string;
  displayName: string;
  freezingPointK: number;
  iceBiomeName: string;
  trenchRgb: [number, number, number];
  deepRgb: [number, number, number];
  shallowRgb: [number, number, number];
  horizonTopHex: string;
  horizonBotHex: string;
}

export interface FloraPigmentPalette {
  hasWaterLife: boolean;
  hasAnyLife: boolean;
  pigmentName: string;
  plainsHex: string;
  woodlandHex: string;
  taigaHex: string;
  marshHex: string;
  lowRgb: [number, number, number];
  highRgb: [number, number, number];
}

export interface AtmosphereCloudPalette {
  classLabel: string;
  atmoRgb: [number, number, number];
  bandLightRgb: [number, number, number];
  bandDarkRgb: [number, number, number];
  cloudRgb: [number, number, number];
}

export interface CrustCompositionPalette {
  compositionLabel: string;
  craterlandHex: string;
  alluvialHex: string;
  lowlandHex: string;
  basinHex: string;
  steppeHex: string;
  aridHex: string;
  duneHex: string;
  plateauHex: string;
  mountainHex: string;
  peakHex: string;
  tundraHex: string;
  iceHex: string;
  cryoPlainsHex: string;
  basaltHex: string;
  lowlandRgb: [number, number, number];
  plateauRgb: [number, number, number];
  mountainRgb: [number, number, number];
  peakRgb: [number, number, number];
  iceEjectaBoost: number; // Bright icy crater ejecta on ice-silicate worlds
}

export interface PlanetarySurfaceModel {
  seed: number;
  isGasGiant: boolean;
  isIceGiant: boolean;
  isSupercritical: boolean;
  isNoSurface: boolean;
  isIcyWorld: boolean;
  isMoltenWorld: boolean;
  hasActiveGeology: boolean;
  hasBiosphere: boolean;
  isMulticellularLife: boolean;
  isUnicellularOnly: boolean;
  hasWaterLife: boolean;
  floraPalette: FloraPigmentPalette;
  compositionPalette: CrustCompositionPalette;
  hasLiquid: boolean;
  seaLevelNormalized: number;
  minElevationKm: number;
  maxElevationKm: number;
  hypsometry: Float32Array; // Normalized [0, 1] elevation grid: 360 x 180 (1 deg resolution)
  temperatureGrid: Float32Array; // Surface temperature in Kelvin
  moistureGrid: Float32Array; // Continuous [0, 1] surface moisture/precipitation index
  biomeGrid: Uint8Array; // Contiguous biome index grid
  blendedLandRgb: Uint8Array; // Smoothly blended RGB (360 * 180 * 3) across biome transitions
  craterGrid: Float32Array; // Impact crater rim/bowl intensity
  craterProminence: number; // Inverse size/gravity scaling factor for crater visibility (higher on smaller airless worlds)
  fractureGrid: Float32Array; // Cryotectonic ice crack or tectonic lava fissure intensity
  volcanoGrid: Float32Array; // Discrete volcanic cone slope (0..1) and active lava caldera (>1.0)
  volcanoCount: number;
  cloudGrid: Float32Array; // Cloud & atmospheric swirl density [0, 1]
  cloudOpacity: number; // Overall cloud/atmosphere layer opacity [0, 1] proportional to atmospheric density
  weatherRegime: string; // Physical atmospheric circulation & storm regime summary
  axialTiltDeg: number; // Raw axial tilt (obliquity) in degrees [0..180]
  effectiveObliquityDeg: number; // Retrograde-folded climatic obliquity [0..90]
  climateRegime: string; // Obliquity-driven climate regime label
  isInvertedInsolation: boolean; // True when annual-mean insolation peaks at the poles (>= ~54°)
  atmospherePalette: AtmosphereCloudPalette;
  tectonicPlateGrid: Uint8Array; // Plate IDs
  platesCount: number;
  solvent: string;
  solventColorHex: string;
  seaPalette: SolventSeaPalette;
  skyColorHex: string;
  skyHorizonHex: string;
  starAngularDiameterDeg: number;
  starColorHex: string;
  starTeff: number;
  ambientIllumination: number; // 0 to 1
  hasRings: boolean;
  ringInnerRp: number;
  ringOuterRp: number;
  ringColorHex: string;
  ringTau: number;
  moonsInSky: Array<{
    name: string;
    angularDiameterDeg: number;
    visualColor: string;
    altitudeDeg: number;
    azimuthDeg: number;
    phase: number; // 0 (new) to 1 (full)
    isParentPlanet?: boolean;
    hasRings?: boolean;
    ringColorHex?: string;
  }>;
}

export interface GasGiantStormPalette {
  greatOvalName: string;
  coreRgb: [number, number, number];
  collarRgb: [number, number, number];
  supercellRgb: [number, number, number];
  polarRgb: [number, number, number];
}

export {
  SURFACE_DISPLAY_LAYER,
  SURFACE_DISPLAY_LAYERS,
  SURFACE_OVERLAY_FLAGS,
  clampCloudCoverage,
  defaultCloudCoverageForModel,
  displayLayerToMapLayer,
  hasOverlayFlag,
  isBlankNoSurfaceLayer,
  mapLayerToDisplayLayer,
  setOverlayFlag,
  toggleOverlayFlag,
} from './surfaceDisplayState';
export type { SurfaceDisplayLayer, SurfaceMapLayerType } from './surfaceDisplayState';

// Note: Biomes 3, 4, 5, 6 dynamically adapt their color & name via floraPalette in sampleSurfacePoint and map rendering!
export const BIOMES = [
  { id: 0, name: 'Abyssal Trench', color: '#041230', isWater: true },
  { id: 1, name: 'Deep Ocean', color: '#0a306c', isWater: true },
  { id: 2, name: 'Continental Shelf / Shallows', color: '#1880c6', isWater: true },
  { id: 3, name: 'Coastal Alluvial Basin', color: '#6b5b47', isWater: false },
  { id: 4, name: 'Lowland Silicate Plains', color: '#8c7355', isWater: false },
  { id: 5, name: 'Temperate Continental Basin', color: '#786248', isWater: false },
  { id: 6, name: 'High-Latitude Rocky Steppe', color: '#6c5a49', isWater: false },
  { id: 7, name: 'Tundra / Permafrost', color: '#706b63', isWater: false },
  { id: 8, name: 'Polar Glacial Ice', color: '#dce8f5', isWater: false },
  { id: 9, name: 'Arid Steppe / Scrub', color: '#9d7c44', isWater: false },
  { id: 10, name: 'Hyper-Arid Dunes / Desert', color: '#c49a4f', isWater: false },
  { id: 11, name: 'High Plateau / Badlands', color: '#885834', isWater: false },
  { id: 12, name: 'Mountain Cordillera', color: '#605553', isWater: false },
  { id: 13, name: 'Alpine Glacial Peaks', color: '#edf2f7', isWater: false },
  { id: 14, name: 'Basalt Volcanic Crust', color: '#261914', isWater: false },
  { id: 15, name: 'Active Lava Caldera & Fissure', color: '#ffa21a', isWater: false },
  { id: 16, name: 'Regolith Impact Craterlands', color: '#5b6472', isWater: false },
  { id: 17, name: 'Hydrocarbon Methane Sea', color: '#4a260b', isWater: true },
  { id: 18, name: 'Cryovolcanic Nitrogen Plains', color: '#c8d3e0', isWater: false },
  { id: 19, name: 'Supercritical Water Cloud Deck (Class II)', color: '#dbeafe', isWater: false },
  { id: 20, name: 'Gas Giant Cloud Deck (Continuous Envelope)', color: '#b88656', isWater: false },
  { id: 21, name: 'Cryotectonic Ice Fissure (Linea)', color: '#3b7ea1', isWater: false },
  { id: 22, name: 'Active Volcanic Shield & Lava Caldera', color: '#f97316', isWater: false },
  { id: 23, name: 'Algal Sea', color: '#1b7a5e', isWater: true },
  { id: 24, name: 'Abyssal Magma Trench', color: '#7a1204', isWater: false },
  { id: 25, name: 'Deep Magma Ocean', color: '#c82d08', isWater: false },
  { id: 26, name: 'Shallow Magma Sea', color: '#f56a12', isWater: false },
];

export function isLavaOceanBiomeId(id: number): boolean {
  return id === 24 || id === 25 || id === 26;
}

export function isWaterOceanBiomeId(id: number): boolean {
  return id === 0 || id === 1 || id === 2 || id === 17 || id === 23;
}

export const surfaceModelCache = new Map<string, PlanetarySurfaceModel>();
export const iconSurfaceModelCache = new Map<string, PlanetarySurfaceModel>();

export function computeSurfaceModelCacheKey(
  planet: RealisticPlanetBody,
  moon?: RealisticMoon | null,
  zone?: RealisticPlanetaryZone | null,
  stars?: RealisticStarNode[] | null
): string {
  const isMoon = Boolean(moon);
  const resolved = resolveHostStarForBody(planet, zone, stars);
  const starTeff = resolved.star?.Teff ?? resolved.starTeff;
  const tiltKey = Math.round(((isMoon ? moon?.axialTiltDeg : planet.axialTiltDeg) ?? 0) * 10);
  return isMoon
    ? `moon_${moon?.id || moon?.name}_${moon?.moonClass}_${moon?.radiusKm}_${moon?.gravityG}_${moon?.rockFrac}_${moon?.iceFrac}_${moon?.densityGcm3}_${moon?.surfaceTempK}_${moon?.pressureBar}_${moon?.hydrosphere?.coveragePct}_${starTeff}_tilt${tiltKey}`
    : `planet_${planet.a}_${planet.massEarth}_${planet.radiusEarth}_${planet.gravityG}_${planet.planetClass}_${planet.rockFrac}_${planet.iceFrac}_${planet.densityGcm3}_${planet.surfaceTempK}_${planet.pressureBar}_${planet.hydrosphere?.coveragePct}_${starTeff}_tilt${tiltKey}`;
}

export function getCachedPlanetarySurfaceModel(
  planet: RealisticPlanetBody,
  moon?: RealisticMoon | null,
  zone?: RealisticPlanetaryZone | null,
  stars?: RealisticStarNode[] | null
): PlanetarySurfaceModel | null {
  const key = computeSurfaceModelCacheKey(planet, moon, zone, stars);
  return surfaceModelCache.get(key) || null;
}
