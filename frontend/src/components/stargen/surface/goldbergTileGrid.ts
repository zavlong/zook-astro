/**
 * Zook Astro — Stage 4 GPU-Backed Goldberg Planetary Tile Grid
 *
 * Lazily builds the Goldberg tile topology for `Horizon` (`FirstPersonSurfaceView`)
 * using ONE batched GPU compute readback (`queryPlanetPointsBatchGpu`) instead of
 * the deleted 360×180 CPU pixel-grid arrays.
 */

import type { RealisticPlanetBody } from '../../../core/data/starSystemData';
import type { RealisticMoon } from '../../../types/astrophysics';
import {
  classifyBiomeFromGpuSample,
  queryPlanetPointsBatchGpu,
  type GpuPlanetPointSample,
  type PlanetParams,
  type PlanetVisualPalette,
} from '../../../core/rendering/webgpu/planetGen';
import type { PlanetarySurfaceModel } from './surfaceGenMath';
import {
  DEFAULT_GOLDBERG_FREQ,
  getCanonicalGoldbergTopology,
  latLonToUnitVec,
  queryGoldbergTileAtUnitVec,
  type GoldbergTopology,
  type GoldbergTopologyCell,
} from './goldbergTopology';
import {
  biomeSimilarityScore,
  createNeighborAwareTileEvaluator,
  formatCombinedTileBiomeName,
  type NeighborTileDirectionEntry,
  type TileBorderTerrainContext,
} from './goldbergNeighborEvaluator';

export type {
  GoldbergTopologyCell,
  GoldbergTopology,
  NeighborTileDirectionEntry,
  TileBorderTerrainContext,
};
export {
  getCanonicalGoldbergTopology,
  queryGoldbergTileAtUnitVec,
  biomeSimilarityScore,
  createNeighborAwareTileEvaluator,
};

export interface GoldbergPlanetaryTile {
  tileId: number;
  isPentagon: boolean;
  centerLat: number;
  centerLon: number;
  unitVec: [number, number, number];
  biomeId: number;
  biomeName: string;
  primaryBiomeName: string;
  biomeColor: string;
  secondaryBiomeId: number | null;
  secondaryBiomeName: string | null;
  secondaryBiomeColor: string | null;
  secondaryBiomeWeight: number;
  transitionAngleRad: number;
  isOcean: boolean;
  isIce: boolean;
  isLava: boolean;
  meanHNorm: number;
  elevationKm: number;
  elevationMeters: number;
  reliefSpanKm: number;
  temperatureK: number;
  temperatureC: number;
  pressureBar: number;
  moisture: number;
  cloudCover: number;
  craterIntensity: number;
  fractureIntensity: number;
  volcanoIntensity: number;
  featureName: string;
  neighbors: number[];
  neighborAzimuthDeg: number[];
  polygon3D: [number, number, number][];
}

export interface PlanetaryGoldbergGrid {
  frequency: number;
  tileCount: number;
  tiles: GoldbergPlanetaryTile[];
  topology: GoldbergTopology;
}

const gpuGridCache = new Map<number, PlanetaryGoldbergGrid>();

function biomeNameToId(biomeName: string, isNoSurface: boolean): number {
  if (isNoSurface) return 0;
  const lower = biomeName.toLowerCase();
  if (lower.includes('abyssal magma')) return 24;
  if (lower.includes('magma sea')) return 26;
  if (lower.includes('volcanic shield')) return 22;
  if (lower.includes('basalt')) return 14;
  if (lower.includes('alpine glacial') || lower.includes('ice peak')) return 13;
  if (lower.includes('sea ice') || lower.includes('glacial ice')) return 8;
  if (lower.includes('abyssal ocean')) return 0;
  if (lower.includes('deep ocean')) return 1;
  if (lower.includes('continental shelf')) return 2;
  if (lower.includes('mountain')) return 12;
  if (lower.includes('forest')) return 5;
  if (lower.includes('flora plains')) return 4;
  if (lower.includes('desert') || lower.includes('dune')) return 10;
  if (lower.includes('plateau') || lower.includes('badlands')) return 11;
  return 16;
}

function makeFallbackSample(params: PlanetParams): GpuPlanetPointSample {
  return {
    elevation: params.seaLevel > 0.001 ? Math.min(0.85, params.seaLevel + 0.08) : 0.48,
    temperatureK: params.eqTemp,
    moisture: 0.45,
    cloudDensity: 0.25,
  };
}

/**
 * Builds the Goldberg tile grid lazily for `Horizon` via a single batched GPU compute
 * readback evaluating `samplePlanet(dir3D, params)` across every tile center.
 */
export async function buildPlanetaryGoldbergGridFromGpu(
  surfaceModel: PlanetarySurfaceModel,
  planetParams: PlanetParams,
  visualPalette: PlanetVisualPalette,
  planet: RealisticPlanetBody,
  moon: RealisticMoon | null | undefined
): Promise<PlanetaryGoldbergGrid> {
  const cached = gpuGridCache.get(planetParams.planetSeed >>> 0);
  if (cached) return cached;

  const topology = getCanonicalGoldbergTopology(DEFAULT_GOLDBERG_FREQ);
  const { tileCount, cells } = topology;
  const dirs: Array<readonly [number, number, number]> = cells.map((c) => c.unitVec);

  let samples: GpuPlanetPointSample[] | null = null;
  try {
    samples = await queryPlanetPointsBatchGpu(dirs, planetParams);
  } catch {
    samples = null;
  }

  const activeBody = moon || planet;
  const basePressure = activeBody.pressureBar ?? 0;
  const scaleHeightKm = 8.4 / Math.max(0.2, activeBody.gravityG || 1);
  const elevSpanKm = visualPalette.isNoSurface
    ? 0
    : Math.max(1, surfaceModel.maxElevationKm - surfaceModel.minElevationKm);
  const fallback = makeFallbackSample(planetParams);

  const tiles: GoldbergPlanetaryTile[] = cells.map((cell, tId) => {
    const sample = samples?.[tId] ?? fallback;
    const cls = classifyBiomeFromGpuSample(sample, planetParams, visualPalette);
    const biomeId = biomeNameToId(cls.biome, visualPalette.isNoSurface);
    const elevScaleKm = visualPalette.isNoSurface ? 0 : 12.0;
    const elevationKm = visualPalette.isNoSurface
      ? 0
      : +(
          ((sample.elevation - planetParams.seaLevel) / Math.max(0.01, 1 - planetParams.seaLevel)) *
          elevScaleKm
        ).toFixed(2);
    const localPressure =
      elevationKm > 0 && basePressure > 0
        ? Math.max(0, Number((basePressure * Math.exp(-elevationKm / scaleHeightKm)).toFixed(3)))
        : basePressure;
    const isIce = biomeId === 8 || biomeId === 13 || biomeId === 18 || biomeId === 21;
    const isLava =
      biomeId === 15 ||
      biomeId === 22 ||
      biomeId === 24 ||
      biomeId === 25 ||
      biomeId === 26 ||
      (cls.isOcean && visualPalette.isMolten);
    const tempK = Math.round(sample.temperatureK);

    return {
      tileId: tId,
      isPentagon: cell.isPentagon,
      centerLat: cell.centerLat,
      centerLon: cell.centerLon,
      unitVec: cell.unitVec,
      biomeId,
      biomeName: cls.biome,
      primaryBiomeName: cls.biome,
      biomeColor: cls.biomeColor,
      secondaryBiomeId: null,
      secondaryBiomeName: null,
      secondaryBiomeColor: null,
      secondaryBiomeWeight: 0,
      transitionAngleRad: ((tId * 137.5) % 360) * (Math.PI / 180),
      isOcean: cls.isOcean,
      isIce,
      isLava,
      meanHNorm: sample.elevation,
      elevationKm,
      elevationMeters: Math.round(elevationKm * 1000),
      reliefSpanKm: visualPalette.isNoSurface ? 0 : +(elevSpanKm * 0.08).toFixed(2),
      temperatureK: tempK,
      temperatureC: Math.round(tempK - 273.15),
      pressureBar: localPressure,
      moisture: +sample.moisture.toFixed(2),
      cloudCover: +sample.cloudDensity.toFixed(2),
      craterIntensity: !visualPalette.isNoSurface && basePressure < 0.05 ? 0.45 : 0.0,
      fractureIntensity: visualPalette.isIcy || visualPalette.isMolten ? 0.25 : 0.0,
      volcanoIntensity: visualPalette.isMolten ? 0.65 : 0.0,
      featureName: cls.featureName,
      neighbors: cell.neighbors,
      neighborAzimuthDeg: cell.neighborAzimuthDeg,
      polygon3D: cell.polygon3D,
    };
  });

  // Infer subtle ecotone / border transitions directly from neighboring Goldberg tiles
  if (!visualPalette.isNoSurface) {
    for (let tId = 0; tId < tileCount; tId++) {
      const tile = tiles[tId];
      const cell = cells[tId];
      let bestNeighbor: GoldbergPlanetaryTile | null = null;
      let bestAz = tile.transitionAngleRad;

      for (let k = 0; k < cell.neighbors.length; k++) {
        const nb = tiles[cell.neighbors[k]];
        if (!nb || nb.biomeId === tile.biomeId || nb.primaryBiomeName === tile.primaryBiomeName) continue;
        if (!bestNeighbor || biomeSimilarityScore(nb.biomeId, tile.biomeId) < biomeSimilarityScore(bestNeighbor.biomeId, tile.biomeId)) {
          bestNeighbor = nb;
          bestAz = ((cell.neighborAzimuthDeg[k] ?? k * 60) * Math.PI) / 180;
        }
      }

      if (bestNeighbor) {
        tile.secondaryBiomeId = bestNeighbor.biomeId;
        tile.secondaryBiomeName = bestNeighbor.primaryBiomeName;
        tile.secondaryBiomeColor = bestNeighbor.biomeColor;
        tile.secondaryBiomeWeight = 0.28;
        tile.transitionAngleRad = bestAz;
        tile.biomeName = formatCombinedTileBiomeName(
          tile.biomeId,
          tile.primaryBiomeName,
          bestNeighbor.biomeId,
          bestNeighbor.primaryBiomeName
        );
      }
    }
  }

  const grid: PlanetaryGoldbergGrid = {
    frequency: topology.frequency,
    tileCount,
    tiles,
    topology,
  };
  if (gpuGridCache.size > 24) {
    const oldest = gpuGridCache.keys().next().value;
    if (oldest !== undefined) gpuGridCache.delete(oldest);
  }
  gpuGridCache.set(planetParams.planetSeed >>> 0, grid);
  return grid;
}

/**
 * Finds the GoldbergPlanetaryTile containing the given (lat, lon) coordinates.
 */
export function getGoldbergTileAtLatLon(
  grid: PlanetaryGoldbergGrid,
  lat: number,
  lon: number
): GoldbergPlanetaryTile {
  const [sx, sy, sz] = latLonToUnitVec(lat, lon);
  const { tileId } = queryGoldbergTileAtUnitVec(grid.topology, sx, sy, sz);
  return grid.tiles[tileId] || grid.tiles[0];
}
