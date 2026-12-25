/**
 * Zook Astro — Voxel Terrain & Surface Nets Web Worker
 *
 * Caches the active planet context in worker scope so each `buildSector` request
 * only sends tiny coordinate/LOD parameters, and returns all generated meshes via
 * zero-copy `Transferable` ArrayBuffers (dropping unused `occ` and `colRgb` grids).
 */

import { PlanetarySurfaceModel } from '../data/surfaceModelData';
import { PixelBiomePlanetContext } from '../pixelBiomeBackup';
import { RealisticPlanetBody } from '../../../../core/generation/realisticStarGen';
import { RealisticMoon } from '../../../../types/astrophysics';
import type {
  RawForestInstanceBuffers,
  RawOuterSkirtBuffers,
  RawVoxelMeshBuffers,
  VoxelChunkSummary,
} from '../data/voxelData';
import {
  generateOuterLowResTerrainBuffers,
  generateVoxelTerrainChunkGrid,
} from './voxelSurfaceGen';
import { buildSmoothedChunkMeshBuffers } from './voxelMeshBuffers';

export type VoxelWorkerInMessage =
  | {
      type: 'initPlanet';
      planetVersion: number;
      surfaceModel: PlanetarySurfaceModel;
      pixelBuffer: { width: number; height: number; pixels: Uint8ClampedArray };
      planetCtx: PixelBiomePlanetContext;
      planet: RealisticPlanetBody;
      moon: RealisticMoon | null | undefined;
    }
  | {
      type: 'buildSector';
      reqId: number;
      cacheKey: string;
      planetVersion: number;
      centerLat: number;
      centerLon: number;
      lodLevel: number;
      verticalBoxIdx: number;
      includeClouds: boolean;
      smoothPasses: number;
    };

export type VoxelWorkerOutMessage =
  | {
      type: 'sectorBuilt';
      reqId: number;
      cacheKey: string;
      planetVersion: number;
      chunkMeta: VoxelChunkSummary;
      solid: RawVoxelMeshBuffers | null;
      liquid: RawVoxelMeshBuffers | null;
      algal?: RawVoxelMeshBuffers | null;
      emissive: RawVoxelMeshBuffers | null;
      clouds: RawVoxelMeshBuffers | null;
      outerSkirt: RawOuterSkirtBuffers;
      forest: RawForestInstanceBuffers | null;
    }
  | {
      type: 'sectorStale';
      reqId: number;
      cacheKey: string;
      planetVersion: number;
    }
  | {
      type: 'sectorError';
      reqId: number;
      cacheKey: string;
      error: string;
    };

interface WorkerPlanetState {
  planetVersion: number;
  surfaceModel: PlanetarySurfaceModel;
  pixelBuffer: { width: number; height: number; pixels: Uint8ClampedArray };
  planetCtx: PixelBiomePlanetContext;
  planet: RealisticPlanetBody;
  moon: RealisticMoon | null | undefined;
}

const workerScope = self as unknown as {
  onmessage: ((ev: MessageEvent<VoxelWorkerInMessage>) => void) | null;
  postMessage: (message: VoxelWorkerOutMessage, transfer?: Transferable[]) => void;
};

let storedPlanet: WorkerPlanetState | null = null;

function pushMeshBuffers(buf: RawVoxelMeshBuffers | null, out: Transferable[]) {
  if (!buf) return;
  out.push(buf.positions.buffer, buf.normals.buffer, buf.colors.buffer, buf.uvs.buffer);
}

workerScope.onmessage = (ev: MessageEvent<VoxelWorkerInMessage>) => {
  const msg = ev.data;
  if (msg.type === 'initPlanet') {
    storedPlanet = {
      planetVersion: msg.planetVersion,
      surfaceModel: msg.surfaceModel,
      pixelBuffer: msg.pixelBuffer,
      planetCtx: msg.planetCtx,
      planet: msg.planet,
      moon: msg.moon,
    };
    return;
  }

  if (msg.type === 'buildSector') {
    if (!storedPlanet || storedPlanet.planetVersion !== msg.planetVersion) {
      workerScope.postMessage({
        type: 'sectorStale',
        reqId: msg.reqId,
        cacheKey: msg.cacheKey,
        planetVersion: msg.planetVersion,
      });
      return;
    }

    try {
      const { surfaceModel, pixelBuffer, planetCtx, planet, moon } = storedPlanet;
      const chunk = generateVoxelTerrainChunkGrid(
        surfaceModel,
        pixelBuffer,
        planetCtx,
        planet,
        moon,
        msg.centerLat,
        msg.centerLon,
        {
          lodLevel: msg.lodLevel,
          verticalBoxIdx: msg.verticalBoxIdx,
          includeClouds: msg.includeClouds,
        }
      );

      const solid = buildSmoothedChunkMeshBuffers(chunk, 'solid', {
        smoothPasses: msg.smoothPasses,
        uvScale: 0.055,
      });
      const liquid = buildSmoothedChunkMeshBuffers(chunk, 'liquid', {
        smoothPasses: msg.smoothPasses,
        uvScale: 0.06,
      });
      const algal = buildSmoothedChunkMeshBuffers(chunk, 'algal', {
        smoothPasses: Math.min(2, msg.smoothPasses),
        uvScale: 0.06,
      });
      const emissive = buildSmoothedChunkMeshBuffers(chunk, 'emissive', {
        smoothPasses: Math.min(2, msg.smoothPasses),
        uvScale: 0.08,
      });
      const clouds = buildSmoothedChunkMeshBuffers(chunk, 'clouds', {
        smoothPasses: Math.min(2, msg.smoothPasses),
        uvScale: 0.05,
      });
      const outerSkirt = generateOuterLowResTerrainBuffers(
        chunk,
        surfaceModel,
        pixelBuffer,
        planetCtx,
        planet,
        moon
      );

      // Extract lightweight summary (drops unused `occ` and `colRgb` grids)
      const chunkMeta: VoxelChunkSummary = {
        dimX: chunk.dimX,
        dimY: chunk.dimY,
        dimZ: chunk.dimZ,
        halfX: chunk.halfX,
        halfY: chunk.halfY,
        halfZ: chunk.halfZ,
        solidHeights: chunk.solidHeights,
        centerLatCentideg: chunk.centerLatCentideg,
        centerLonCentideg: chunk.centerLonCentideg,
        stepCentideg: chunk.stepCentideg,
        stepDeg: chunk.stepDeg,
        lodLevel: chunk.lodLevel,
        verticalBoxIdx: chunk.verticalBoxIdx,
        worldBaseY: chunk.worldBaseY,
        isNoSurface: chunk.isNoSurface,
        hasLiquid: chunk.hasLiquid,
        seaLevelY: chunk.seaLevelY,
        seaLevelWorldY: chunk.seaLevelWorldY,
        seaColorHex: chunk.seaColorHex,
      };

      const transferables: Transferable[] = [
        chunkMeta.solidHeights.buffer,
        outerSkirt.positions.buffer,
        outerSkirt.normals.buffer,
        outerSkirt.colors.buffer,
        outerSkirt.uvs.buffer,
        outerSkirt.indices.buffer,
      ];
      pushMeshBuffers(solid, transferables);
      pushMeshBuffers(liquid, transferables);
      pushMeshBuffers(algal, transferables);
      pushMeshBuffers(emissive, transferables);
      pushMeshBuffers(clouds, transferables);
      const forest = chunk.forest ?? null;
      if (forest) {
        transferables.push(
          forest.positions.buffer,
          forest.transforms.buffer,
          forest.canopyColors.buffer,
          forest.trunkColors.buffer
        );
      }

      workerScope.postMessage(
        {
          type: 'sectorBuilt',
          reqId: msg.reqId,
          cacheKey: msg.cacheKey,
          planetVersion: msg.planetVersion,
          chunkMeta,
          solid,
          liquid,
          algal,
          emissive,
          clouds,
          outerSkirt,
          forest,
        },
        transferables
      );
    } catch (err) {
      workerScope.postMessage({
        type: 'sectorError',
        reqId: msg.reqId,
        cacheKey: msg.cacheKey,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }
};
