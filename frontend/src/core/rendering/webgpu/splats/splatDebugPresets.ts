/**
 * Zook Astro — Presets for `?splatDebug=1` Sandbox
 *
 * Includes Temperate, Ocean, Jovian, Aurora, Alien Ammonia, Storm, Golden Savanna,
 * plus Mars (`rock_martian` red iron-oxide sandstone) & Cryo (`ice_glacial` cryo-ice).
 * Spawn coordinate solver lives in `splatDebugSpawn.ts` to keep every file `<= 500` lines.
 */

import type { GraphicsPresetId } from '../../graphicsSettings';
import type { SurfaceGlobeLightingPreset } from '../../../../components/stargen/surface/rendering/SurfaceGlobe3D';
import type { RealisticPlanetBody } from '../../../data/starSystemData';
import { buildPresetMagneticField } from './auroraPhysics';

export {
  FOREST_SAMPLE_POINTS,
  resolvePresetSpawnCoords,
  type SpawnCoords,
} from './splatDebugSpawn';

export type SplatSpawnHint = 'forest' | 'coast' | 'equator';
export type AuroraToggleMode = 'off' | 'auto' | 'vivid';

export interface SplatPresetWorld {
  id: string;
  label: string;
  description: string;
  seed: number;
  cloudCoverage: number;
  timeOfDayDeg: number;
  coords: { lat: number; lon: number };
  spawnHint?: SplatSpawnHint;
  gasGiant?: boolean;
  gasGiantStyle?: number;
  auroraIntensity?: number;
  body: RealisticPlanetBody;
}

interface MakeWorldOptions {
  id: string;
  label: string;
  description: string;
  seed: number;
  cloudCoverage: number;
  eqTempK: number;
  pressureBar: number;
  atmoHex: string;
  floraHex: string;
  gravityG: number;
  oceanPct: number;
  coords: { lat: number; lon: number };
  timeOfDayDeg?: number;
  spawnHint?: SplatSpawnHint;
  planetClass?: string;
  solvent?: string;
  massEarth?: number;
  radiusEarth?: number;
  iceFrac?: number;
  gasFrac?: number;
  rockFrac?: number;
  axialTiltDeg?: number;
  rotationHours?: number;
  gases?: Record<string, number>;
  customPalette?: Record<string, string>;
  gasGiant?: boolean;
  gasGiantStyle?: number;
  auroraIntensity?: number;
  hasBiosphere?: boolean;
}

export function makeWorld(opts: MakeWorldOptions): SplatPresetWorld {
  const {
    id, label, description, seed, cloudCoverage, eqTempK, pressureBar, atmoHex, floraHex,
    gravityG, oceanPct, coords, timeOfDayDeg = 34, spawnHint = 'forest',
    planetClass = id === 'storm' ? 'Temperate Super-Earth' : 'Earth-like Terrestrial',
    solvent = id === 'ammonia' ? 'Ammonia' : 'Water',
    massEarth = gravityG, radiusEarth = 1.0,
    iceFrac = id === 'ammonia' ? 0.35 : 0.05, gasFrac = 0.0, rockFrac = 0.65,
    axialTiltDeg = 18, rotationHours = 24,
    gases = id === 'ammonia' ? { N2: 0.72, CH4: 0.16, NH3: 0.12 } : { N2: 0.78, O2: 0.21, CO2: 0.0004 },
    gasGiant = false, gasGiantStyle, auroraIntensity,
    hasBiosphere = !gasGiant && oceanPct > 0 && id !== 'cryo',
  } = opts;

  const customPalette = opts.customPalette ?? (
    id === 'ammonia'
      ? { floraHex: '#22a896', landLowHex: '#594238', landHighHex: '#7d6352', cloudHex: '#e6d7c3' }
      : id === 'savanna' ? { floraHex: '#7c8f32', landLowHex: '#9c7e4c' } : undefined
  );

  const hydrosphere = gasGiant || oceanPct <= 0
    ? { solvent: 'None', coveragePct: 0, state: 'None' }
    : {
        solvent,
        coveragePct: oceanPct,
        state: 'Liquid',
        ...(hasBiosphere
          ? { biosphere: { complexity: 'Complex', productivity: 0.85, dominantPigment: floraHex } }
          : { biosphere: null }),
      };

  const body = {
    kind: 'planet',
    id: `splat-debug-${id}`,
    name: label,
    planetClass,
    massEarth,
    radiusEarth,
    gravityG,
    semiMajorAxisAU: gasGiant ? 5.2 : id === 'martian' ? 1.52 : id === 'cryo' ? 2.4 : 1.0,
    eccentricity: 0.01,
    orbitalPeriodDays: gasGiant ? 4332 : 365,
    T_eq: eqTempK - 22,
    surfaceTempK: eqTempK,
    pressureBar,
    gases,
    atmosphereColor: atmoHex,
    hydrosphere,
    cloudCoverage,
    floraColorHex: floraHex,
    customPalette,
    iceFrac,
    gasFrac,
    rockFrac,
    moons:
      id === 'earth' || id === 'ocean' || id === 'storm' || id === 'aurora'
        ? [{ id: 'luna', name: 'Luna', radiusKm: 1737, a_Rp: 52, massEarth: 0.0123 }]
        : [],
    rings: false,
    axialTiltDeg,
    rotationHours,
    magneticField: buildPresetMagneticField(id, gasGiant),
  } as unknown as RealisticPlanetBody;

  return { id, label, description, seed, cloudCoverage, timeOfDayDeg, coords, spawnHint, gasGiant, gasGiantStyle, auroraIntensity, body };
}

export const PRESET_WORLDS: readonly SplatPresetWorld[] = [
  makeWorld({
    id: 'earth', label: 'Temperate Earth-like',
    description: 'Cumulus decks, temperate oak groves, crisp oceans',
    seed: 42891, cloudCoverage: 0.46, eqTempK: 288, pressureBar: 1.0,
    atmoHex: '#60a5fa', floraHex: '#2f6e3c', gravityG: 1.0, oceanPct: 58,
    coords: { lat: 26.2, lon: 18.42 },
  }),
  makeWorld({
    id: 'ocean', label: 'Ocean',
    description: 'Storm-lit coastal bluff, dramatic swells, surf spray, and coastal maple trees',
    seed: 55312, cloudCoverage: 0.54, eqTempK: 289, pressureBar: 1.0,
    atmoHex: '#5ca9f5', floraHex: '#2e7d47', gravityG: 1.0, oceanPct: 68,
    timeOfDayDeg: 18, spawnHint: 'coast', coords: { lat: 22.0, lon: -18.0 },
  }),
  makeWorld({
    id: 'martian', label: 'Mars Canyon',
    description: 'Arid CO₂ world with stratified red iron-oxide sandstone rocks & dusty cliffs',
    seed: 31807, cloudCoverage: 0.08, eqTempK: 215, pressureBar: 0.012,
    atmoHex: '#d98a5b', floraHex: '#8d3f26', gravityG: 0.38,
    massEarth: 0.107, radiusEarth: 0.53, oceanPct: 0, iceFrac: 0.0, rockFrac: 1.0,
    timeOfDayDeg: 28, planetClass: 'Arid Desert Terrestrial',
    gases: { CO2: 0.95, N2: 0.03, Ar: 0.02 },
    customPalette: {
      landLowHex: '#8d3f26', landHighHex: '#b85a38', floraHex: '#8d3f26',
      cloudHex: '#e2b89b', atmoHex: '#d98a5b',
    },
    coords: { lat: 14.0, lon: 22.0 },
  }),
  makeWorld({
    id: 'cryo', label: 'Cryo Glacier',
    description: 'Glacial ocean world with fractured blue cryo-ice rocks & floating icebergs',
    seed: 78421, cloudCoverage: 0.34, eqTempK: 277, pressureBar: 0.85,
    atmoHex: '#7cc4ff', floraHex: '#52809b', gravityG: 0.9, oceanPct: 60, iceFrac: 0.45, rockFrac: 0.55,
    timeOfDayDeg: 22, spawnHint: 'coast', planetClass: 'Subpolar Glacial Terrestrial',
    hasBiosphere: false,
    customPalette: {
      landLowHex: '#6c8aa6', landHighHex: '#b8d7f0', iceHex: '#d8eeff',
      cloudHex: '#e6f2ff', atmoHex: '#7cc4ff',
    },
    coords: { lat: 46.0, lon: -12.0 },
  }),
  makeWorld({
    id: 'jovian', label: 'Jovian',
    description: '5-deck zonal jets, Great Red Spot, polar H₂ aurorae & cloud canyons',
    seed: 71904, cloudCoverage: 0.95, eqTempK: 138, pressureBar: 10,
    atmoHex: '#efb980', floraHex: '#c99363', gravityG: 2.53,
    massEarth: 317.8, radiusEarth: 11.2, oceanPct: 0,
    iceFrac: 0.0, gasFrac: 0.92, rockFrac: 0.08, axialTiltDeg: 3.1, rotationHours: 9.9,
    timeOfDayDeg: 26, spawnHint: 'equator', planetClass: 'Gas Giant',
    gases: { H2: 0.89, He: 0.1, CH4: 0.003 },
    customPalette: {
      landLowHex: '#c99363', landHighHex: '#8f5236', oceanDeepHex: '#e7caa4',
      oceanShallowHex: '#b8764a', cloudHex: '#f6e4ca', atmoHex: '#efb980',
    },
    gasGiant: true, gasGiantStyle: 0, auroraIntensity: 1.05,
    coords: { lat: -14.0, lon: 32.0 },
  }),
  makeWorld({
    id: 'aurora', label: 'Aurora',
    description: 'Subarctic twilight woods under polychromatic volumetric aurorae & 3DGS polar ovals',
    seed: 84217, cloudCoverage: 0.24, eqTempK: 278, pressureBar: 0.52,
    atmoHex: '#5ca8ff', floraHex: '#255a3b', gravityG: 1.0, oceanPct: 48, iceFrac: 0.18,
    timeOfDayDeg: -8, planetClass: 'Subarctic Boreal World',
    customPalette: {
      floraHex: '#255a3b', landLowHex: '#3f5246', landHighHex: '#6c7c85',
      cloudHex: '#d8e6f8',
    },
    auroraIntensity: 1.25, coords: { lat: 52.0, lon: 18.0 },
  }),
  makeWorld({
    id: 'ammonia', label: 'Alien Ammonia Forest',
    description: 'Dense amber haze, teal cryo-canopies, twilight clouds',
    seed: 91733, cloudCoverage: 0.62, eqTempK: 224, pressureBar: 1.8,
    atmoHex: '#58c4ff', floraHex: '#1e8a7a', gravityG: 0.85, oceanPct: 42,
    coords: { lat: 18.0, lon: -42.5 },
  }),
  makeWorld({
    id: 'storm', label: 'Storm Super-Earth',
    description: 'Heavy multi-shell cloud bands & tropical rainforest',
    seed: 66104, cloudCoverage: 0.78, eqTempK: 302, pressureBar: 2.6,
    atmoHex: '#8ab4f8', floraHex: '#22703a', gravityG: 1.35, oceanPct: 76,
    gases: { N2: 0.68, O2: 0.22, H2O: 0.06, CO2: 0.04 },
    coords: { lat: 8.2, lon: 88.0 },
  }),
  makeWorld({
    id: 'savanna', label: 'Golden Savanna',
    description: 'Scattered fair-weather puffs & umbrella acacia canopies',
    seed: 11209, cloudCoverage: 0.28, eqTempK: 297, pressureBar: 0.9,
    atmoHex: '#fbbf24', floraHex: '#868b33', gravityG: 0.92, oceanPct: 28,
    gases: { N2: 0.56, O2: 0.14, CO2: 0.30 },
    coords: { lat: -12.0, lon: 25.0 },
  }),
];

export const QUALITY_TIERS: readonly { id: GraphicsPresetId; label: string }[] = [
  { id: 'low', label: 'Low' },
  { id: 'medium', label: 'Med' },
  { id: 'high', label: 'High' },
  { id: 'ultra', label: 'Ultra' },
];

export const LIGHTING_PRESETS: readonly { id: SurfaceGlobeLightingPreset; label: string }[] = [
  { id: 'dayside', label: 'Day' },
  { id: 'term', label: 'Terminator' },
  { id: 'night', label: 'Night' },
];

export const AURORA_MODES: readonly { id: AuroraToggleMode; label: string }[] = [
  { id: 'off', label: 'Off' },
  { id: 'auto', label: 'Auto' },
  { id: 'vivid', label: 'Vivid' },
];

export interface StarSpectralPreset {
  id: 'A' | 'F' | 'G' | 'K' | 'M';
  spectralType: string;
  Teff: number;
  colorHex: string;
}

export const STAR_SPECTRAL_PRESETS: readonly StarSpectralPreset[] = [
  { id: 'A', spectralType: 'A2V', Teff: 8800, colorHex: '#cad8ff' },
  { id: 'F', spectralType: 'F2V', Teff: 6900, colorHex: '#f2f6ff' },
  { id: 'G', spectralType: 'G2V', Teff: 5778, colorHex: '#fff4e6' },
  { id: 'K', spectralType: 'K2V', Teff: 4600, colorHex: '#ffd2a1' },
  { id: 'M', spectralType: 'M4V', Teff: 3100, colorHex: '#ff8a5b' },
];
