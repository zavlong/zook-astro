/**
 * Zook Astro — Star System Generated Data Contracts (Pure Types Only)
 *
 * Pure data layer: zero DOM, zero Canvas, zero Three.js, zero React, zero generation logic.
 */

import type {
  RealisticBinarySplit,
  RealisticHydrosphere,
  RealisticMagneticField,
  RealisticMoon,
  RealisticStarNode,
} from '../../types/astrophysics';

export interface CustomStarInput {
  label?: string;
  mass: number;
  overrideMode?: 'auto' | 'custom';
  category?: string;
  spectralType?: string;
  lumNum?: number;
  radius?: number;
  Teff?: number;
  colorHex?: string;
}

export interface CustomBinarySplitInput {
  a_AU: number;
  e: number;
}

export interface CustomStellarConfig {
  enabled: boolean;
  nStars: 1 | 2 | 3 | 4;
  trinaryTopology?: 'AB_C' | 'A_BC';
  stars: CustomStarInput[];
  splits: CustomBinarySplitInput[];
}

export interface StarGenParams {
  sysMass: number;
  age: number;
  feh: number;
  forcedMult: 'auto' | '1' | '2' | '3' | '4';
  seed?: number;
  id?: string;
  name?: string;
  sectorSeed?: number;
  sectorColumns?: number;
  sectorRows?: number;
  empireId?: string;
  customStellarConfig?: CustomStellarConfig;
}

export interface RealisticZoneInput {
  title: string;
  mass: number;
  lum: number;
  age: number;
  feh: number;
  a_in: number;
  a_out: number;
  starTeff?: number;
  starCategory?: string;
  starSpectralType?: string;
  starLabel?: string;
  starColorHex?: string;
  remnantType?: 'Neutron Star' | 'Black Hole' | 'White Dwarf' | null;
  systemHasNeutronStar?: boolean;
  systemHasWhiteDwarf?: boolean;
}

export interface RealisticBeltBody {
  kind: 'belt';
  role: string;
  a: number;
  a_birth: number;
  beltWidth: number;
  rawSlotMassEarth: number;
  massEarth: number;
  incDeg: number;
  omegaNodeDeg: number;
}

export interface RealisticRingSystem {
  ringClass: string;
  innerRadiusRp: number;
  outerRadiusRp: number;
  innerRadiusKm: number;
  outerRadiusKm: number;
  massLunar: number;
  massTt: number;
  rockFrac: number;
  iceFrac: number;
  metalFrac: number;
  compositionLabel: string;
  opticalDepth: number;
}

export interface PlanetCustomPalette {
  landLowHex?: string;
  landHighHex?: string;
  oceanDeepHex?: string;
  oceanShallowHex?: string;
  floraHex?: string;
  iceHex?: string;
  cloudHex?: string;
  atmoHex?: string;
}

export interface PlanetCustomSurfaceMaps {
  /** URL to an equirectangular grayscale heightmap [0..1] replacing procedural elevation. */
  heightmapUrl?: string;
  /** Normalized sea level [0..1] inside the heightmap (e.g. 0.556 for Earth bathymetry+topo). */
  seaLevel?: number;
  /** Optional URL to an equirectangular color/albedo texture replacing satellite surface albedo. */
  albedoUrl?: string;
  /** Optional URL to an equirectangular cloud density texture. */
  cloudsUrl?: string;
  /** Optional longitude phase shift in degrees (default 0). */
  lonOffsetDeg?: number;
}

export interface RealisticPlanetBody {
  kind: 'planet';
  role?: string;
  a: number;
  a_birth: number;
  e: number;
  incDeg: number;
  omegaNodeDeg: number;
  argPeriDeg: number;
  migrationHistory: string;
  massEarth: number;
  massJup: number;
  radiusEarth: number;
  densityGcm3: number;
  gravityG: number;
  rockFrac: number;
  iceFrac: number;
  gasFrac: number;
  T_eq: number;
  T_atm: number;
  surfaceTempK: number;
  greenhouseK: number;
  muMin: number;
  albedo: number;
  pressureBar: number | null;
  sudarskyClass: string | null;
  planetClass: string;
  atmosphereType: string;
  gases: Record<string, number>;
  hydrosphere: RealisticHydrosphere | null;
  rings: string | null;
  ringSystem: RealisticRingSystem | null;
  rocheLimitRp: number;
  moons: RealisticMoon[];
  orbitalPeriodDays: number;
  rotationHours: number;
  spinState: string;
  axialTiltDeg: number;
  magneticField: RealisticMagneticField;
  customPalette?: PlanetCustomPalette | null;
  customSurfaceMaps?: PlanetCustomSurfaceMaps | null;
  iceCapSize?: number | null;
  hostStarTeff?: number;
  hostStarCategory?: string;
  hostStarSpectralType?: string;
  hostStarLabel?: string;
  hostStarColorHex?: string;
  zoneIdx?: number;
}

export type RealisticPlanetOrBelt = RealisticBeltBody | RealisticPlanetBody;

export interface RealisticPlanetaryZone {
  title: string;
  mass: number;
  lum: number;
  a_in: number;
  a_out: number;
  a_snow: number;
  archetype: 'A' | 'B' | 'C' | 'D';
  probs: { A: number; B: number; C: number; D: number };
  diskMassEarth: number;
  bodies: RealisticPlanetOrBelt[];
  starTeff?: number;
  starCategory?: string;
  starSpectralType?: string;
  starLabel?: string;
  starColorHex?: string;
  remnantType?: 'Neutron Star' | 'Black Hole' | 'White Dwarf' | null;
}

export interface RealisticHierarchyResult {
  archName: string;
  stars: RealisticStarNode[];
  splits: RealisticBinarySplit[];
  zones: RealisticZoneInput[];
}

export type PlanetaryNebulaMorphology = 'ring' | 'bipolar' | 'cats-eye' | 'crab-snr';

export interface PlanetaryNebulaData {
  name: string;
  kind: 'planetary-nebula' | 'supernova-remnant';
  morphology: PlanetaryNebulaMorphology;
  hostStarLabel: string;
  hostRemnantClass: 'WD' | 'NS' | 'BH';
  innerColorHex: string;
  outerColorHex: string;
  accentColorHex: string;
  radiusLy: number;
  expansionKmS: number;
  ageKyr: number;
  tiltX: number;
  tiltZ: number;
  seed: number;
}

export interface RealisticStarSystemResult {
  roll: number;
  step1: StarGenParams;
  hierarchy: RealisticHierarchyResult;
  zones: RealisticPlanetaryZone[];
  seedUsed?: number;
  planetaryNebula?: PlanetaryNebulaData | null;
}
