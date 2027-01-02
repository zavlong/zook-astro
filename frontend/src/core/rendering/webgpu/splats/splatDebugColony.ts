/**
 * Zook Astro — Deterministic Colony Overlay Generator for Splatbox (`?splatDebug=1`)
 *
 * Spawns a crisp local colony (buildings, curtain-wall skyscrapers, concrete plazas,
 * spaceport gantries, asphalt boulevards, optional pressurized geodesic domes, or
 * organic bio-chitin alien architecture) right ahead of the camera spawn so all
 * Nano Banana architectural PBR materials can be inspected live in Ground Terrain.
 */

import type { AlienPhenotypeId, ColonyDesignation } from '../../../data/empireData';
import {
  ROAD_TYPE_ARTERIAL,
  ROAD_TYPE_DOMED_CORRIDOR,
  ROAD_TYPE_HIGHWAY,
  ROAD_TYPE_STREET,
  generateLocalCityRoads,
  latLonDegToDir3D,
  type CityPoint,
  type RoadSegment,
} from '../planetGen';

export type SplatColonyMode = 'off' | 'city' | 'domed' | 'bio';

export const SPLAT_COLONY_MODES: ReadonlyArray<{ id: SplatColonyMode; label: string }> = [
  { id: 'off', label: 'Off' },
  { id: 'city', label: 'City' },
  { id: 'domed', label: 'Domed' },
  { id: 'bio', label: 'Bio' },
];

export interface SplatColonyOverlay {
  colonyDesignation: ColonyDesignation | undefined;
  colonyPopulation: number;
  colonyTechLevel: number;
  colonyPhenotypeId: AlienPhenotypeId;
  colonyIsHivemind: boolean;
  empireColor: string;
  citySites: CityPoint[] | undefined;
  roadSegments: RoadSegment[] | undefined;
  interCityRoadCount: number;
}

function norm3(v: readonly [number, number, number]): [number, number, number] {
  const len = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / len, v[1] / len, v[2] / len];
}

function tangentBasis(dir: readonly [number, number, number]): {
  east: [number, number, number];
  north: [number, number, number];
} {
  const up: [number, number, number] = Math.abs(dir[1]) > 0.92 ? [0, 0, 1] : [0, 1, 0];
  const east = norm3([
    up[1] * dir[2] - up[2] * dir[1],
    up[2] * dir[0] - up[0] * dir[2],
    up[0] * dir[1] - up[1] * dir[0],
  ]);
  const north = norm3([
    dir[1] * east[2] - dir[2] * east[1],
    dir[2] * east[0] - dir[0] * east[2],
    dir[0] * east[1] - dir[1] * east[0],
  ]);
  return { east, north };
}

function stepDir(
  dir: readonly [number, number, number],
  east: readonly [number, number, number],
  north: readonly [number, number, number],
  eastM: number,
  northM: number,
  radiusM: number
): [number, number, number] {
  const r = Math.max(radiusM, 1000);
  return norm3([
    dir[0] + (east[0] * eastM + north[0] * northM) / r,
    dir[1] + (east[1] * eastM + north[1] * northM) / r,
    dir[2] + (east[2] * eastM + north[2] * northM) / r,
  ]);
}

function dirToLatLonDeg(dir: readonly [number, number, number]): { lat: number; lon: number } {
  const lat = Math.asin(Math.max(-1, Math.min(1, dir[1]))) * (180 / Math.PI);
  const lon = Math.atan2(dir[2], dir[0]) * (180 / Math.PI);
  return { lat, lon };
}

export function buildSplatboxColonyOverlay(
  coords: { lat: number; lon: number },
  mode: SplatColonyMode,
  resolvedRadiusM: number,
  planetSeed: number
): SplatColonyOverlay {
  if (mode === 'off') {
    return {
      colonyDesignation: undefined,
      colonyPopulation: 0,
      colonyTechLevel: 0.5,
      colonyPhenotypeId: 'humanoid',
      colonyIsHivemind: false,
      empireColor: '#58c4ff',
      citySites: undefined,
      roadSegments: undefined,
      interCityRoadCount: 0,
    };
  }

  const r = Math.max(resolvedRadiusM, 50000);
  const spawnDir = latLonDegToDir3D(coords.lat, coords.lon);
  const { east, north } = tangentBasis(spawnDir);

  const isDomed = mode === 'domed';
  const isBio = mode === 'bio';
  const coreRadius = 240 / r;
  const suburbRadius = 520 / r;

  // Main city positioned ~155 m north-northeast so First-Person & Overview immediately frame it.
  // Keep Spaceport & satellite city strictly clear of mainCity's geodesic dome (264 m radius).
  const mainDir = stepDir(spawnDir, east, north, 38, 168, r);
  const mainLL = dirToLatLonDeg(mainDir);
  const spDir = stepDir(spawnDir, east, north, 470, 310, r);
  const mainCity: CityPoint = {
    dir: mainDir,
    lat: mainLL.lat,
    lon: mainLL.lon,
    coreRadius,
    suburbRadius,
    radiusRad: suburbRadius,
    seed: (((planetSeed >>> 0) ^ 0x51a7c010) >>> 0) / 4294967296,
    isDomed,
    hasSpaceport: true,
    spaceportPos: spDir,
    spaceportRadius: 110 / r,
    roadOffset: 0,
    roadCount: 0,
  };

  // Secondary satellite cluster strictly outside mainCity's dome (~560 m away > 264 + 220 + 60 m).
  const satDir = stepDir(spawnDir, east, north, -440, 460, r);
  const satLL = dirToLatLonDeg(satDir);
  const satCity: CityPoint = {
    dir: satDir,
    lat: satLL.lat,
    lon: satLL.lon,
    coreRadius: 165 / r,
    suburbRadius: 340 / r,
    radiusRad: 340 / r,
    seed: (((planetSeed >>> 0) ^ 0x2c83b149) >>> 0) / 4294967296,
    isDomed,
    hasSpaceport: false,
    roadOffset: 0,
    roadCount: 0,
  };

  // Showcase boulevard roads running right beside/ahead of camera spawn -> main city & spaceport.
  const mainRoadType = isDomed ? ROAD_TYPE_DOMED_CORRIDOR : ROAD_TYPE_ARTERIAL;
  const interRoads: RoadSegment[] = [
    {
      a: stepDir(spawnDir, east, north, -12, -18, r),
      b: mainDir,
      widthRad: 7.5 / r,
      roadType: mainRoadType,
    },
    {
      a: stepDir(spawnDir, east, north, -160, 26, r),
      b: stepDir(spawnDir, east, north, 240, 26, r),
      widthRad: 8.6 / r,
      roadType: ROAD_TYPE_HIGHWAY,
    },
    {
      a: mainDir,
      b: spDir,
      widthRad: 6.4 / r,
      roadType: mainRoadType,
    },
    {
      a: mainDir,
      b: satDir,
      widthRad: 6.0 / r,
      roadType: isDomed ? ROAD_TYPE_DOMED_CORRIDOR : ROAD_TYPE_STREET,
    },
  ];

  const archStyleId = isBio ? 0 : 7;
  const mainLocal = generateLocalCityRoads(mainCity, 0, planetSeed, archStyleId, r, 72);
  mainCity.roadOffset = 1 + interRoads.length;
  mainCity.roadCount = mainLocal.length;

  const satLocal = generateLocalCityRoads(satCity, 1, planetSeed, archStyleId, r, 48);
  satCity.roadOffset = 1 + interRoads.length + mainLocal.length;
  satCity.roadCount = satLocal.length;

  return {
    colonyDesignation: isDomed ? 'Research Station' : isBio ? 'Agri-World' : 'Capital',
    colonyPopulation: isDomed ? 4_500_000 : isBio ? 6_200_000 : 12_500_000,
    colonyTechLevel: isDomed ? 0.58 : 0.72,
    colonyPhenotypeId: isBio ? 'fungoid' : 'humanoid',
    colonyIsHivemind: isBio,
    empireColor: isBio ? '#c88c46' : isDomed ? '#58c4ff' : '#f5b84c',
    citySites: [mainCity, satCity],
    roadSegments: [...interRoads, ...mainLocal, ...satLocal],
    interCityRoadCount: interRoads.length,
  };
}
