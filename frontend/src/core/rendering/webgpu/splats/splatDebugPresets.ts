/**
 * Zook Astro — Presets & Sampling Grid for `?splatDebug=1` Sandbox
 *
 * Extracted from `SplatDebugView.tsx` to keep both modules compact and clean.
 * Includes the 4 core benchmarks plus 3 Wave 14 showcase worlds:
 *   - `ocean`  — Sunlit coastal ocean (swells, caustics, coastal `#wind-maple`)
 *   - `jovian` — 5-deck Gas Giant (zonal jets, Great Red Spot, polar H2 aurorae)
 *   - `aurora` — Subarctic twilight woods (3DGS Northern Lights + polar ovals)
 */

import type { GraphicsPresetId } from '../../graphicsSettings';
import {
  latLonDegToDir3D,
  queryPlanetPointsBatchGpu,
  type PlanetParams,
  type PlanetVisualPalette,
} from '../planetGen';
import type { SurfaceGlobeLightingPreset } from '../../../../components/stargen/surface/rendering/SurfaceGlobe3D';
import type { RealisticPlanetBody } from '../../../data/starSystemData';
import { buildPresetMagneticField } from './auroraPhysics';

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
  } = opts;

  const customPalette = opts.customPalette ?? (
    id === 'ammonia'
      ? { floraHex: '#22a896', landLowHex: '#594238', landHighHex: '#7d6352', cloudHex: '#e6d7c3' }
      : id === 'savanna' ? { floraHex: '#7c8f32', landLowHex: '#9c7e4c' } : undefined
  );

  const hydrosphere = gasGiant
    ? { solvent: 'None', coveragePct: 0, state: 'None' }
    : {
        solvent,
        coveragePct: oceanPct,
        state: 'Liquid',
        biosphere: { complexity: 'Complex', productivity: 0.85, dominantPigment: floraHex },
      };

  const body = {
    kind: 'planet',
    id: `splat-debug-${id}`,
    name: label,
    planetClass,
    massEarth,
    radiusEarth,
    gravityG,
    semiMajorAxisAU: gasGiant ? 5.2 : 1.0,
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
    moons: [],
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

const FOREST_SAMPLE_LATS = [-44, -32, -20, -8, 8, 20, 32, 44] as const;
const FOREST_SAMPLE_LON_STEPS = 24;

export const FOREST_SAMPLE_POINTS: ReadonlyArray<{
  lat: number;
  lon: number;
  dir: readonly [number, number, number];
}> = (() => {
  const pts: Array<{ lat: number; lon: number; dir: readonly [number, number, number] }> = [];
  for (const lat of FOREST_SAMPLE_LATS) {
    for (let i = 0; i < FOREST_SAMPLE_LON_STEPS; i++) {
      const lon = -180 + i * (360 / FOREST_SAMPLE_LON_STEPS);
      pts.push({ lat, lon, dir: latLonDegToDir3D(lat, lon) });
    }
  }
  return pts;
})();

export interface SpawnCoords {
  lat: number;
  lon: number;
}

/**
 * Resolves high-precision spawn coordinates for `SplatDebugView` presets using batched GPU queries:
 *  - `wantCoast && hasSea`: 9-round binary-search shoreline solver on adjacent South→North
 *    (warm dry land → ocean) grid pairs plus an open-ocean-North verification batch.
 *  - `isAurora`: 12-candidate high-latitude northern valley flatness probe so overhead 3DGS
 *    aurora curtains blaze unobstructed above a forested spruce valley.
 */
export async function resolvePresetSpawnCoords(
  world: Pick<SplatPresetWorld, 'id' | 'spawnHint'>,
  params: PlanetParams,
  palette: Pick<PlanetVisualPalette, 'hasLiquid' | 'isNoSurface' | 'freezingPointK'>,
  isCancelled: () => boolean
): Promise<SpawnCoords | null> {
  const samples = await queryPlanetPointsBatchGpu(
    FOREST_SAMPLE_POINTS.map((p) => p.dir),
    params
  );
  if (isCancelled() || !samples || samples.length === 0) return null;

  const seaLevel = params.seaLevel;
  const hasSea = palette.hasLiquid && seaLevel > 0.001;
  const freezingK = palette.freezingPointK > 1 ? palette.freezingPointK : 273.15;
  const isAurora = world.id === 'aurora';
  const minTemp = freezingK + (isAurora ? 4 : 12);
  const wantCoast = world.spawnHint === 'coast';

  let bestScore = -Infinity;
  let fallbackScore = -Infinity;
  let bestCoords: SpawnCoords | null = null;
  let fallbackCoords: SpawnCoords | null = null;
  const auroraCands: Array<{ lat: number; lon: number; score: number }> = [];

  for (let i = 0; i < samples.length; i++) {
    const s = samples[i];
    const pt = FOREST_SAMPLE_POINTS[i];
    if (hasSea && s.elevation <= seaLevel) continue;
    const altNorm = hasSea
      ? (s.elevation - seaLevel) / Math.max(0.01, 1 - seaLevel)
      : s.elevation;
    const hiLatBias = isAurora && Math.abs(pt.lat) >= 32 ? 1.5 : 0.0;
    const dryLowScore = wantCoast
      ? -Math.abs(s.elevation - (seaLevel + 0.015)) + s.moisture * 0.02
      : s.moisture - Math.abs(altNorm - 0.16) + hiLatBias;
    if (dryLowScore > fallbackScore) {
      fallbackScore = dryLowScore;
      fallbackCoords = { lat: pt.lat, lon: pt.lon };
    }

    if (
      (isAurora &&
        Math.abs(pt.lat) >= 32 &&
        altNorm >= 0.02 &&
        altNorm <= 0.16 &&
        s.temperatureK > freezingK + 2) ||
      (world.id === 'earth' &&
        Math.abs(pt.lat) <= 44 &&
        altNorm >= 0.06 &&
        altNorm <= 0.24 &&
        s.temperatureK > minTemp)
    ) {
      auroraCands.push({
        lat: pt.lat,
        lon: pt.lon,
        score: s.moisture * 2.0 - altNorm * 3.0,
      });
    }

    if (wantCoast) {
      if (
        hasSea &&
        s.elevation > seaLevel + 0.002 &&
        s.elevation < seaLevel + 0.028 &&
        s.temperatureK > minTemp &&
        s.moisture > bestScore
      ) {
        bestScore = s.moisture;
        bestCoords = { lat: pt.lat, lon: pt.lon };
      }
    } else if (
      s.elevation > seaLevel + 0.03 &&
      altNorm >= (isAurora ? 0.04 : 0.08) &&
      altNorm <= 0.28 &&
      s.temperatureK > minTemp
    ) {
      const score = s.moisture + hiLatBias;
      if (score > bestScore) {
        bestScore = score;
        bestCoords = { lat: pt.lat, lon: pt.lon };
      }
    }
  }

  let chosen = bestCoords ?? fallbackCoords;

  // 1) Ocean-facing coastal shoreline solver (9-round GPU binary search)
  if (wantCoast && hasSea) {
    const pairs: Array<{ latLo: number; latHi: number; lon: number; score: number }> = [];
    const numRows = FOREST_SAMPLE_LATS.length;
    const numCols = FOREST_SAMPLE_LON_STEPS;
    for (let row = 0; row < numRows - 1; row++) {
      for (let col = 0; col < numCols; col++) {
        const sIdx = row * numCols + col;
        const nIdx = (row + 1) * numCols + col;
        if (nIdx >= samples.length) continue;
        const south = samples[sIdx];
        const north = samples[nIdx];
        if (
          south.elevation > seaLevel + 0.004 &&
          south.temperatureK > minTemp &&
          north.elevation < seaLevel - 0.004
        ) {
          const southPt = FOREST_SAMPLE_POINTS[sIdx];
          const northPt = FOREST_SAMPLE_POINTS[nIdx];
          const score = (Math.abs(southPt.lat) <= 40 ? 1 : 0) + south.moisture;
          pairs.push({ latLo: southPt.lat, latHi: northPt.lat, lon: southPt.lon, score });
        }
      }
    }

    if (pairs.length > 0) {
      pairs.sort((a, b) => b.score - a.score);
      const active = pairs.slice(0, 12);
      let bisectOk = true;
      for (let round = 0; round < 9; round++) {
        const midDirs = active.map((p) => latLonDegToDir3D(0.5 * (p.latLo + p.latHi), p.lon));
        const midSamples = await queryPlanetPointsBatchGpu(midDirs, params);
        if (isCancelled()) return null;
        if (!midSamples || midSamples.length !== active.length) {
          bisectOk = false;
          break;
        }
        for (let j = 0; j < active.length; j++) {
          const mid = 0.5 * (active[j].latLo + active[j].latHi);
          if (midSamples[j].elevation > seaLevel + 0.0020) {
            active[j].latLo = mid;
          } else {
            active[j].latHi = mid;
          }
        }
      }

      if (bisectOk) {
        // Advance `latLo` right to the crashing shoreline edge (northernmost dry bluff with ocean 44 m north).
        const edgeOffsets = [0, 0.002, 0.005, 0.007, 0.009, 0.011, 0.014, 0.017, 0.020, 0.024, 0.028] as const;
        const verifyDirs: Array<readonly [number, number, number]> = [];
        for (const p of active) {
          for (const off of edgeOffsets) {
            const lat = Math.min(85, p.latLo + off);
            verifyDirs.push(
              latLonDegToDir3D(lat, p.lon),
              latLonDegToDir3D(Math.min(85, lat + 0.004), p.lon),
              latLonDegToDir3D(Math.min(85, lat + 0.025), p.lon),
              latLonDegToDir3D(Math.min(85, lat + 0.072), p.lon)
            );
          }
        }
        const verifySamples = await queryPlanetPointsBatchGpu(verifyDirs, params);
        if (isCancelled()) return null;
        const stride = edgeOffsets.length * 4;
        if (verifySamples && verifySamples.length === active.length * stride) {
          let strictBest: { coord: SpawnCoords; score: number } | null = null;
          let midBest: { coord: SpawnCoords; score: number } | null = null;
          let looseBest: { coord: SpawnCoords; score: number } | null = null;
          for (let j = 0; j < active.length; j++) {
            let candStrict: { lat: number; score: number } | null = null;
            let candMid: { lat: number; score: number } | null = null;
            let candLoose: { lat: number; score: number } | null = null;
            for (let o = 0; o < edgeOffsets.length; o++) {
              const bi = j * stride + o * 4;
              const cur = verifySamples[bi], n44 = verifySamples[bi + 1];
              const n280 = verifySamples[bi + 2], n800 = verifySamples[bi + 3];
              if (cur.elevation <= seaLevel) break;
              const lat = Math.min(85, active[j].latLo + edgeOffsets[o]);
              const bluffScore = (cur.elevation - n280.elevation) * 200 + cur.moisture * 0.5;
              const isCloseShore =
                cur.elevation > seaLevel + 0.0010 && cur.elevation < seaLevel + 0.0050 &&
                n44.elevation < seaLevel - 0.0012 && n280.elevation < seaLevel - 0.0055;
              if (isCloseShore && n800.elevation < seaLevel - 0.0070) {
                candStrict = { lat, score: bluffScore };
              } else if (isCloseShore) {
                candMid = { lat, score: bluffScore };
              } else if (cur.elevation > seaLevel + 0.0002 && (n280.elevation < seaLevel || n800.elevation < seaLevel)) {
                const fb =
                  (cur.elevation - Math.min(n280.elevation, n800.elevation)) * 200 +
                  cur.moisture * 0.5 + (n44.elevation < seaLevel ? 1.0 : 0) + (n800.elevation < seaLevel ? 0.5 : 0);
                candLoose = { lat, score: fb };
              }
            }
            const lon = active[j].lon;
            if (candStrict && (!strictBest || candStrict.score > strictBest.score)) strictBest = { coord: { lat: candStrict.lat, lon }, score: candStrict.score };
            if (candMid && (!midBest || candMid.score > midBest.score)) midBest = { coord: { lat: candMid.lat, lon }, score: candMid.score };
            if (candLoose && (!looseBest || candLoose.score > looseBest.score)) looseBest = { coord: { lat: candLoose.lat, lon }, score: candLoose.score };
          }
          chosen = strictBest?.coord ?? midBest?.coord ?? looseBest?.coord ?? chosen;
        }
      }
    }
  }

  // 2) Flat unobstructed northern valley solver for Aurora and Temperate Earth presets
  if ((isAurora || world.id === 'earth') && auroraCands.length > 0) {
    auroraCands.sort((a, b) => b.score - a.score);
    const topCands = auroraCands.slice(0, 12);
    const probeDirs: Array<readonly [number, number, number]> = [];
    for (const c of topCands) {
      probeDirs.push(
        latLonDegToDir3D(c.lat, c.lon),
        latLonDegToDir3D(c.lat + 0.012, c.lon),
        latLonDegToDir3D(c.lat + 0.045, c.lon),
        latLonDegToDir3D(c.lat + 0.12, c.lon)
      );
    }
    const probeSamples = await queryPlanetPointsBatchGpu(probeDirs, params);
    if (isCancelled()) return null;
    if (probeSamples && probeSamples.length === topCands.length * 4) {
      let strictBest = -Infinity;
      let strictValley: SpawnCoords | null = null;
      let looseBest = -Infinity;
      let looseValley: SpawnCoords | null = null;
      for (let j = 0; j < topCands.length; j++) {
        const cur = probeSamples[j * 4];
        const n135 = probeSamples[j * 4 + 1];
        const n500 = probeSamples[j * 4 + 2];
        const n1300 = probeSamples[j * 4 + 3];
        const curAltNorm = hasSea
          ? (cur.elevation - seaLevel) / Math.max(0.01, 1 - seaLevel)
          : cur.elevation;
        const baseScore = cur.moisture * 2.0 - curAltNorm * 3.0;
        if (
          n135.elevation <= cur.elevation + 0.0006 &&
          n500.elevation <= cur.elevation + 0.0018 &&
          n1300.elevation <= cur.elevation + 0.0045
        ) {
          if (baseScore > strictBest) {
            strictBest = baseScore;
            strictValley = { lat: topCands[j].lat, lon: topCands[j].lon };
          }
        }
        const rise135 = Math.max(0, n135.elevation - cur.elevation);
        const rise500 = Math.max(0, n500.elevation - cur.elevation);
        const rise1300 = Math.max(0, n1300.elevation - cur.elevation);
        const looseScore = baseScore - (rise135 * 1200 + rise500 * 400 + rise1300 * 160);
        if (looseScore > looseBest) {
          looseBest = looseScore;
          looseValley = { lat: topCands[j].lat, lon: topCands[j].lon };
        }
      }
      chosen = strictValley ?? looseValley ?? chosen;
    }
  }
  if (chosen) {
    if (isAurora) chosen = { lat: chosen.lat, lon: chosen.lon + 0.004 };
    else if (world.id === 'earth') chosen = { lat: chosen.lat, lon: chosen.lon + 0.008 };
  }

  return chosen;
}
