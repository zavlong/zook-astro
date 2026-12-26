/**
 * Zook Astro — Pure CPU Mirror of `terrainCityField.wgsl` & Landing-Site Finder
 *
 * Zero DOM, zero React, zero GPU dependencies (except optional `queryPointFn` callback).
 * Guarantees bit-for-bit conceptual parity with `sampleColonyCityDensity()` on GPU.
 */

import type { ColonyDesignation } from '../../../data/empireData';
import type { RealisticPlanetBody } from '../../../data/starSystemData';
import type { RealisticMoon } from '../../../../types/astrophysics';
import type { SurfacePointTelemetry } from '../../../../components/stargen/surface/data/surfaceModelData';
import type { PlanetParams } from './planetParams';
import type { PlanetVisualPalette } from './planetParamsBuilder';

export interface ColonyCitySample {
  cityDensity: number;
  cellSeed: number;
}

export interface ColonyCityLandingResult {
  lat: number;
  lon: number;
  cityDensity: number;
}

export function colonyDesignationToTypeIndex(designation?: ColonyDesignation): number {
  switch (designation) {
    case 'Capital':
      return 0;
    case 'Colony':
      return 1;
    case 'Industrial Hub':
      return 2;
    case 'Agri-World':
      return 3;
    case 'Mining Outpost':
      return 4;
    case 'Research Station':
      return 5;
    default:
      return -1;
  }
}

export function computeColonyPressurizedMode(
  palette: Pick<PlanetVisualPalette, 'hasBiosphere' | 'freezingPointK'>,
  pressureBar: number,
  tempK: number
): boolean {
  if (!palette.hasBiosphere) return true;
  if (pressureBar < 0.25 || pressureBar > 8.0) return true;
  if (palette.freezingPointK > 1) {
    if (tempK < palette.freezingPointK - 10 || tempK > palette.freezingPointK + 55) {
      return true;
    }
  }
  return false;
}

function citySmooth01(lo: number, hi: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - lo) / Math.max(1e-5, hi - lo)));
  return t * t * (3 - 2 * t);
}

function cityHashU32(x: number): number {
  let h = x >>> 0;
  h = (h ^ (h >>> 16)) >>> 0;
  h = Math.imul(h, 0x85ebca6b) >>> 0;
  h = (h ^ (h >>> 13)) >>> 0;
  h = Math.imul(h, 0xc2b2ae35) >>> 0;
  h = (h ^ (h >>> 16)) >>> 0;
  return h >>> 0;
}

function cityHash3(
  px: number,
  py: number,
  pz: number,
  seed: number
): [number, number, number] {
  const ix = Math.floor(px) >>> 0;
  const iy = Math.floor(py) >>> 0;
  const iz = Math.floor(pz) >>> 0;
  const base = cityHashU32(
    (Math.imul(ix, 0x9e3779b1) ^
      Math.imul(iy, 0x85ebca77) ^
      Math.imul(iz, 0xc2b2ae3d) ^
      (seed >>> 0)) >>>
      0
  );
  const h0 = cityHashU32((base ^ 0x27d4eb2f) >>> 0);
  const h1 = cityHashU32((base ^ 0x165667b1) >>> 0);
  const h2 = cityHashU32((base ^ 0x94d049bb) >>> 0);
  return [
    (h0 & 0xffffff) / 16777216,
    (h1 & 0xffffff) / 16777216,
    (h2 & 0xffffff) / 16777216,
  ];
}

export function sampleColonyCityDensityCpu(
  dir3D: readonly [number, number, number],
  seed: number,
  colonyIntensity: number,
  colonyType: number
): ColonyCitySample {
  if (colonyIntensity <= 0.01) {
    return { cityDensity: 0, cellSeed: 0 };
  }

  const len = Math.hypot(dir3D[0], dir3D[1], dir3D[2]) || 1;
  const px = (dir3D[0] / len) * 7.5;
  const py = (dir3D[1] / len) * 7.5;
  const pz = (dir3D[2] / len) * 7.5;
  const cx = Math.floor(px);
  const cy = Math.floor(py);
  const cz = Math.floor(pz);
  const fx = px - cx;
  const fy = py - cy;
  const fz = pz - cz;

  const typeU = (Math.floor(Math.max(0, colonyType) + 1) >>> 0);
  const cSeed = ((seed >>> 0) ^ Math.imul(typeU, 0x9e3779b1)) >>> 0;
  const clampedInt = Math.max(0, Math.min(1, colonyIntensity));
  const spawnProb = 0.24 + (0.88 - 0.24) * clampedInt;
  const baseRadius = 0.11 + (0.24 - 0.11) * clampedInt;

  let bestDensity = 0;
  let bestSeed = 0;

  for (let dz = -1; dz <= 1; dz++) {
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const h = cityHash3(cx + dx, cy + dy, cz + dz, cSeed);
        if (h[0] > spawnProb) continue;

        const sx = dx + 0.18 + h[0] * 0.64;
        const sy = dy + 0.18 + h[1] * 0.64;
        const sz = dz + 0.18 + h[2] * 0.64;
        const dfx = fx - sx;
        const dfy = fy - sy;
        const dfz = fz - sz;
        const dist = Math.hypot(dfx, dfy, dfz);
        const metroScale = 0.68 + (1.24 - 0.68) * h[1];
        const metroRad = baseRadius * metroScale;
        if (dist >= metroRad * 1.35) continue;

        const invD = 1 / Math.max(dist, 1e-4);
        const ndx = dfx * invD;
        const ndy = dfy * invD;
        const ndz = dfz * invD;
        const lobe =
          0.84 +
          0.16 * Math.sin(ndx * 7 + ndz * 5 + h[2] * 6.2831853) +
          0.12 * Math.cos(ndy * 6 - ndx * 4 + h[1] * 6.2831853);
        const effDist = dist / Math.max(0.05, metroRad * lobe);
        const density = 1 - citySmooth01(0.08, 1.05, effDist);
        const coreLift = density * (0.76 + 0.24 * h[2]);
        if (coreLift > bestDensity) {
          bestDensity = coreLift;
          bestSeed = h[2];
        }
      }
    }
  }

  return {
    cityDensity: Math.max(0, Math.min(1, bestDensity)),
    cellSeed: bestSeed,
  };
}

export function generateFibonacciCityCandidates(
  seed: number,
  colonyIntensity: number,
  colonyType: number,
  sampleCount = 640,
  minDensity = 0.65,
  limit = 28
): ColonyCityLandingResult[] {
  if (colonyIntensity <= 0.01) return [];
  const goldenAngle = Math.PI * (3 - Math.sqrt(5));
  const candidates: ColonyCityLandingResult[] = [];

  for (let i = 0; i < sampleCount; i++) {
    const y = 1 - (i / Math.max(1, sampleCount - 1)) * 2;
    const rad = Math.sqrt(Math.max(0, 1 - y * y));
    const theta = goldenAngle * i;
    const x = Math.cos(theta) * rad;
    const z = Math.sin(theta) * rad;
    const smp = sampleColonyCityDensityCpu([x, y, z], seed, colonyIntensity, colonyType);
    if (smp.cityDensity >= minDensity) {
      const lat = +(Math.asin(Math.max(-1, Math.min(1, y))) * (180 / Math.PI)).toFixed(2);
      const lon = +(Math.atan2(x, z) * (180 / Math.PI)).toFixed(2);
      candidates.push({ lat, lon, cityDensity: smp.cityDensity });
    }
  }

  candidates.sort((a, b) => b.cityDensity - a.cityDensity);
  return candidates.slice(0, limit);
}

export type CityQueryPointFn = (
  lat: number,
  lon: number,
  params: PlanetParams,
  palette: PlanetVisualPalette,
  planet: RealisticPlanetBody,
  moon?: RealisticMoon | null
) => Promise<{ telemetry?: SurfacePointTelemetry | null } | null>;

/**
 * Finds the best dry-land colony city core on the planet using Fibonacci sphere
 * sampling + GPU point readback (falls back cleanly to `{ lat: 0, lon: 0 }` on
 * ocean/gas worlds or when no candidate passes).
 */
export async function findColonyCityLandingCoords(
  params: PlanetParams,
  palette: PlanetVisualPalette,
  planet: RealisticPlanetBody,
  moon: RealisticMoon | null | undefined,
  colonyIntensity: number,
  colonyType: number,
  queryPointFn: CityQueryPointFn
): Promise<ColonyCityLandingResult> {
  if (colonyIntensity <= 0.01 || palette.isNoSurface || palette.isMolten) {
    return { lat: 0, lon: 0, cityDensity: 0 };
  }
  const candidates = generateFibonacciCityCandidates(
    params.planetSeed,
    colonyIntensity,
    colonyType,
    900,
    0.66,
    24
  );
  if (candidates.length === 0) {
    return { lat: 0, lon: 0, cityDensity: 0 };
  }

  for (const c of candidates) {
    try {
      const res = await queryPointFn(c.lat, c.lon, params, palette, planet, moon);
      const t = res?.telemetry;
      if (t && !t.isOcean && (!palette.hasLiquid || t.elevationMeters >= 1.5)) {
        return c;
      }
    } catch {
      // Try next candidate
    }
  }

  return { lat: candidates[0].lat, lon: candidates[0].lon, cityDensity: candidates[0].cityDensity };
}
