import { RealisticPlanetBody } from '../../../core/data/starSystemData';
import { RealisticMoon } from '../../../types/astrophysics';
import {
  PlanetarySurfaceModel,
  sampleSurfacePoint,
} from './surfaceGenMath';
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

const planetaryGridCache = new WeakMap<PlanetarySurfaceModel, PlanetaryGoldbergGrid>();

export function getPlanetaryGoldbergGrid(
  surfaceModel: PlanetarySurfaceModel,
  planet: RealisticPlanetBody,
  moon: RealisticMoon | null | undefined
): PlanetaryGoldbergGrid {
  const cached = planetaryGridCache.get(surfaceModel);
  if (cached) return cached;

  const topology = getCanonicalGoldbergTopology(DEFAULT_GOLDBERG_FREQ);
  const { tileCount, cells, texelTileId } = topology;

  // Accumulators per tile over the 360x180 spherical grid (weighted by cos(lat) solid angle)
  const biomeWeights = Array.from({ length: tileCount }, () => new Float32Array(27));
  const biomeRepLat = Array.from({ length: tileCount }, () => new Float32Array(27));
  const biomeRepLon = Array.from({ length: tileCount }, () => new Float32Array(27));
  const biomeHasRep = Array.from({ length: tileCount }, () => new Uint8Array(27));
  const sumWeight = new Float32Array(tileCount);
  const sumHNorm = new Float32Array(tileCount);
  const minHNorm = new Float32Array(tileCount).fill(1.0);
  const maxHNorm = new Float32Array(tileCount).fill(0.0);
  const sumTemp = new Float32Array(tileCount);
  const sumMoist = new Float32Array(tileCount);
  const sumCloud = new Float32Array(tileCount);
  const sumCrater = new Float32Array(tileCount);
  const maxCrater = new Float32Array(tileCount);
  const sumFracture = new Float32Array(tileCount);
  const maxFracture = new Float32Array(tileCount);
  const maxFractureLat = new Float32Array(tileCount);
  const maxFractureLon = new Float32Array(tileCount);
  const maxVolcano = new Float32Array(tileCount);

  for (let y = 0; y < 180; y++) {
    const lat = 89.5 - y;
    const cosLat = Math.max(0.05, Math.cos((lat * Math.PI) / 180));
    for (let x = 0; x < 360; x++) {
      const idx = y * 360 + x;
      const tId = texelTileId[idx];
      const bId = surfaceModel.biomeGrid[idx];
      const h = surfaceModel.hypsometry[idx];

      biomeWeights[tId][bId] += cosLat;
      if (!biomeHasRep[tId][bId]) {
        biomeRepLat[tId][bId] = 90 - y;
        biomeRepLon[tId][bId] = x - 180;
        biomeHasRep[tId][bId] = 1;
      }
      sumWeight[tId] += cosLat;
      sumHNorm[tId] += h * cosLat;
      if (h < minHNorm[tId]) minHNorm[tId] = h;
      if (h > maxHNorm[tId]) maxHNorm[tId] = h;
      sumTemp[tId] += surfaceModel.temperatureGrid[idx] * cosLat;
      sumMoist[tId] += surfaceModel.moistureGrid[idx] * cosLat;
      sumCloud[tId] += surfaceModel.cloudGrid[idx] * cosLat;
      const crVal = surfaceModel.craterGrid[idx];
      sumCrater[tId] += crVal * cosLat;
      if (crVal > maxCrater[tId]) maxCrater[tId] = crVal;
      const frVal = surfaceModel.fractureGrid[idx];
      sumFracture[tId] += frVal * cosLat;
      if (frVal > maxFracture[tId]) {
        maxFracture[tId] = frVal;
        maxFractureLat[tId] = 90 - y;
        maxFractureLon[tId] = x - 180;
      }
      if (surfaceModel.volcanoGrid[idx] > maxVolcano[tId]) {
        maxVolcano[tId] = surfaceModel.volcanoGrid[idx];
      }
    }
  }

  const tiles: GoldbergPlanetaryTile[] = [];

  for (let tId = 0; tId < tileCount; tId++) {
    const cell = cells[tId];
    const w = sumWeight[tId] || 1;
    const weights = biomeWeights[tId];

    // Pick primary dominant biome for this tile
    let bestBiome = 4;
    let bestW = -1;
    for (let b = 0; b < 27; b++) {
      if (weights[b] > bestW) {
        bestW = weights[b];
        bestBiome = b;
      }
    }
    // If the tile contains an active volcanic cone/caldera hotspot, preserve that geological feature
    if (maxVolcano[tId] > 1.1) {
      bestBiome = 15;
    } else if (maxVolcano[tId] > 0.45 && bestBiome > 2 && bestBiome !== 23) {
      bestBiome = 22;
    }

    const meanH = sumHNorm[tId] / w;
    // Sample canonical telemetry at the tile center, then override with unified tile averages
    const centerSample = sampleSurfacePoint(surfaceModel, planet, moon, cell.centerLat, cell.centerLon);

    // Find a representative texel inside this tile that has `bestBiome` so the biome name & color match the primary biome
    let repLat = cell.centerLat;
    let repLon = cell.centerLon;
    const cy = Math.max(0, Math.min(179, Math.floor(90 - cell.centerLat)));
    const cx = Math.max(0, Math.min(359, Math.floor(cell.centerLon + 180)));
    if (surfaceModel.isNoSurface && maxFracture[tId] > 0.24) {
      repLat = maxFractureLat[tId];
      repLon = maxFractureLon[tId];
    } else if (surfaceModel.biomeGrid[cy * 360 + cx] !== bestBiome) {
      if (biomeHasRep[tId][bestBiome]) {
        repLat = biomeRepLat[tId][bestBiome];
        repLon = biomeRepLon[tId][bestBiome];
      } else {
        let found = false;
        for (let dy = -6; dy <= 6 && !found; dy++) {
          const ny = Math.max(0, Math.min(179, cy + dy));
          for (let dx = -8; dx <= 8; dx++) {
            const nx = (cx + dx + 360) % 360;
            const nIdx = ny * 360 + nx;
            if (texelTileId[nIdx] === tId && surfaceModel.biomeGrid[nIdx] === bestBiome) {
              repLat = 90 - ny;
              repLon = nx - 180;
              found = true;
              break;
            }
          }
        }
      }
    }
    const snappedSample = sampleSurfacePoint(surfaceModel, planet, moon, repLat, repLon);
    const primaryBiomeName = snappedSample.biome;

    // Detect if this tile crosses a biome boundary (ecotone / coastal / alpine transition tile)
    let secondaryBiomeId: number | null = null;
    let secondaryBiomeName: string | null = null;
    let secondaryBiomeColor: string | null = null;
    let secondaryBiomeWeight = 0;
    let transitionAngleRad = ((tId * 137.5) % 360) * (Math.PI / 180);

    if (!surfaceModel.isNoSurface) {
      // Find the strongest second biome inside the tile that has at least 8% area weight
      // and resolves to a distinct biome name from primaryBiomeName
      let candBiome = -1;
      let candW = 0;
      let candSample: ReturnType<typeof sampleSurfacePoint> | null = null;

      for (let b = 0; b < 27; b++) {
        if (b === bestBiome) continue;
        const bw = weights[b];
        if (bw / w >= 0.08 && bw > candW && biomeHasRep[tId][b]) {
          const sLat = biomeRepLat[tId][b];
          const sLon = biomeRepLon[tId][b];
          const sSample = sampleSurfacePoint(surfaceModel, planet, moon, sLat, sLon);
          if (sSample.biome !== primaryBiomeName) {
            candW = bw;
            candBiome = b;
            candSample = sSample;
          }
        }
      }

      if (candBiome >= 0 && candSample) {
        secondaryBiomeId = candBiome;
        secondaryBiomeName = candSample.biome;
        secondaryBiomeColor = candSample.biomeColor;
        const rawShare = candW / Math.max(0.001, bestW + candW);
        secondaryBiomeWeight = +Math.max(0.22, Math.min(0.5, rawShare)).toFixed(2);

        // Compute geographic direction from primary biome representative point toward secondary biome point
        const dLat = biomeRepLat[tId][candBiome] - repLat;
        let dLon = ((biomeRepLon[tId][candBiome] - repLon + 540) % 360) - 180;
        dLon *= Math.max(0.2, Math.cos((cell.centerLat * Math.PI) / 180));
        if (Math.hypot(dLon, dLat) > 0.1) {
          transitionAngleRad = Math.atan2(-dLat, dLon);
        }
      }
    }

    const combinedBiomeName = formatCombinedTileBiomeName(
      bestBiome,
      primaryBiomeName,
      secondaryBiomeId,
      secondaryBiomeName
    );

    const isOcean = !surfaceModel.isNoSurface && (bestBiome <= 2 || bestBiome === 17 || bestBiome === 23);
    const isIce = bestBiome === 8 || bestBiome === 13 || bestBiome === 18 || bestBiome === 21;
    const isLava =
      bestBiome === 15 ||
      bestBiome === 24 ||
      bestBiome === 25 ||
      bestBiome === 26 ||
      (isOcean && (surfaceModel.isMoltenWorld || surfaceModel.seaPalette.solventKey === 'Silicate Magma'));

    const spanNorm = Math.max(0.02, maxHNorm[tId] - minHNorm[tId]);
    const totalElevRangeKm = Math.max(1, surfaceModel.maxElevationKm - surfaceModel.minElevationKm);
    const reliefSpanKm = +(spanNorm * totalElevRangeKm).toFixed(2);

    const meanTempK = Math.round(sumTemp[tId] / w);
    const meanTempC = Math.round(meanTempK - 273.15);

    tiles.push({
      tileId: tId,
      isPentagon: cell.isPentagon,
      centerLat: cell.centerLat,
      centerLon: cell.centerLon,
      unitVec: cell.unitVec,
      biomeId: bestBiome,
      biomeName: combinedBiomeName,
      primaryBiomeName,
      biomeColor: snappedSample.biomeColor,
      secondaryBiomeId,
      secondaryBiomeName,
      secondaryBiomeColor,
      secondaryBiomeWeight,
      transitionAngleRad,
      isOcean,
      isIce,
      isLava,
      meanHNorm: meanH,
      elevationKm: snappedSample.elevationKm,
      elevationMeters: snappedSample.elevationMeters,
      reliefSpanKm,
      temperatureK: meanTempK,
      temperatureC: meanTempC,
      pressureBar: centerSample.pressureBar,
      moisture: +(sumMoist[tId] / w).toFixed(2),
      cloudCover: +(sumCloud[tId] / w).toFixed(2),
      craterIntensity: +Math.max(sumCrater[tId] / w, maxCrater[tId] * 0.72).toFixed(2),
      fractureIntensity: +Math.max(sumFracture[tId] / w, maxFracture[tId] * 0.65).toFixed(2),
      volcanoIntensity: +maxVolcano[tId].toFixed(2),
      featureName: snappedSample.featureName,
      neighbors: cell.neighbors,
      neighborAzimuthDeg: cell.neighborAzimuthDeg,
      polygon3D: cell.polygon3D,
    });
  }

  // Second pass: refine mixed tiles using bordering neighbor tiles so secondary biome choice & transition orientation
  // align with the surrounding tiles on the planetary grid
  if (!surfaceModel.isNoSurface) {
    const primaryIds = tiles.map((t) => t.biomeId);
    for (let tId = 0; tId < tileCount; tId++) {
      const tile = tiles[tId];
      const cell = cells[tId];
      const w = sumWeight[tId] || 1;
      const weights = biomeWeights[tId];
      const bestBiome = tile.biomeId;
      const bestW = weights[bestBiome] || 0;

      // Re-score candidate secondary biomes with a bonus when a candidate biome matches one or more bordering tiles
      let candBiome = tile.secondaryBiomeId ?? -1;
      let bestScore = -1;
      let candW = candBiome >= 0 ? weights[candBiome] : 0;
      let candSample: ReturnType<typeof sampleSurfacePoint> | null = null;

      for (let b = 0; b < 27; b++) {
        if (b === bestBiome) continue;
        const bw = weights[b];
        if (bw / w >= 0.075 && biomeHasRep[tId][b]) {
          const sLat = biomeRepLat[tId][b];
          const sLon = biomeRepLon[tId][b];
          const sSample = sampleSurfacePoint(surfaceModel, planet, moon, sLat, sLon);
          if (sSample.biome !== tile.primaryBiomeName) {
            let nbMatchCount = 0;
            for (let k = 0; k < cell.neighbors.length; k++) {
              const nbId = cell.neighbors[k];
              if (primaryIds[nbId] === b || biomeSimilarityScore(primaryIds[nbId], b) >= 0.8) {
                nbMatchCount++;
              }
            }
            const score = bw * (1.0 + Math.min(0.45, nbMatchCount * 0.18));
            if (score > bestScore) {
              bestScore = score;
              candW = bw;
              candBiome = b;
              candSample = sSample;
            }
          }
        }
      }

      if (candBiome >= 0) {
        if (candSample) {
          tile.secondaryBiomeId = candBiome;
          tile.secondaryBiomeName = candSample.biome;
          tile.secondaryBiomeColor = candSample.biomeColor;
          const rawShare = candW / Math.max(0.001, bestW + candW);
          tile.secondaryBiomeWeight = +Math.max(0.22, Math.min(0.5, rawShare)).toFixed(2);
          tile.biomeName = formatCombinedTileBiomeName(
            bestBiome,
            tile.primaryBiomeName,
            tile.secondaryBiomeId,
            tile.secondaryBiomeName
          );
        }

        // Orient transitionAngleRad toward the bordering tiles that have higher affinity for secondaryBiomeId
        let vecX = 0;
        let vecZ = 0;
        for (let k = 0; k < cell.neighbors.length; k++) {
          const nbTile = tiles[cell.neighbors[k]];
          const azRad = ((cell.neighborAzimuthDeg[k] ?? k * 60) * Math.PI) / 180;
          const sim1 = biomeSimilarityScore(nbTile.biomeId, bestBiome);
          const sim2 = biomeSimilarityScore(nbTile.biomeId, candBiome);
          const diff = sim2 - sim1;
          vecX += Math.sin(azRad) * diff;
          vecZ += Math.cos(azRad) * diff;
        }
        if (Math.hypot(vecX, vecZ) > 0.08) {
          tile.transitionAngleRad = Math.atan2(vecZ, vecX);
        }
      }
    }
  }

  const grid: PlanetaryGoldbergGrid = {
    frequency: topology.frequency,
    tileCount,
    tiles,
    topology,
  };
  planetaryGridCache.set(surfaceModel, grid);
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

