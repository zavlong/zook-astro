/**
 * Zook Astro — Pure Multi-Worker Voxel Generation Pool & Priority Scheduler
 *
 * Zero React, zero Three.js dependencies. Returns pure `GeneratedVoxelSectorRaw`
 * typed-array buffers transferred zero-copy from `voxelChunkWorker`.
 */

import { PlanetarySurfaceModel } from '../data/surfaceModelData';
import { PixelBiomePlanetContext } from '../pixelBiomeBackup';
import { RealisticPlanetBody } from '../../../../core/generation/realisticStarGen';
import { RealisticMoon } from '../../../../types/astrophysics';
import type { GeneratedVoxelSectorRaw, VoxelChunkSummary } from '../data/voxelData';
import {
  generateOuterLowResTerrainBuffers,
  generateVoxelTerrainChunkGrid,
} from './voxelSurfaceGen';
import { buildSmoothedChunkMeshBuffers } from './voxelMeshBuffers';
import type { VoxelWorkerInMessage, VoxelWorkerOutMessage } from './voxelChunkWorker';

export interface SectorBuildParams {
  cacheKey: string;
  centerLat: number;
  centerLon: number;
  lodLevel: number;
  verticalBoxIdx: number;
  includeClouds: boolean;
  smoothPasses: number;
}

interface QueuedJob {
  reqId: number;
  params: SectorBuildParams;
  planetVersion: number;
  priority: 'high' | 'low';
  resolve: (raw: GeneratedVoxelSectorRaw | null) => void;
}

interface WorkerSlot {
  worker: Worker;
  busy: boolean;
  activeJob: QueuedJob | null;
}

interface PlanetContextPayload {
  surfaceModel: PlanetarySurfaceModel;
  pixelBuffer: { width: number; height: number; pixels: Uint8ClampedArray };
  planetCtx: PixelBiomePlanetContext;
  planet: RealisticPlanetBody;
  moon: RealisticMoon | null | undefined;
}

export class VoxelSectorWorkerPool {
  private slots: WorkerSlot[] = [];
  private highQueue: QueuedJob[] = [];
  private lowQueue: QueuedJob[] = [];
  private inFlightByKey = new Map<string, Promise<GeneratedVoxelSectorRaw | null>>();
  private nextReqId = 1;
  private planetVersion = 0;
  private currentPlanet: PlanetContextPayload | null = null;
  private disposed = false;
  public readonly isSupported: boolean;

  constructor() {
    this.isSupported = typeof Worker !== 'undefined';
    if (!this.isSupported) return;

    const hw = typeof navigator !== 'undefined' && navigator.hardwareConcurrency ? navigator.hardwareConcurrency : 4;
    const workerCount = Math.min(4, Math.max(2, hw - 1));

    for (let i = 0; i < workerCount; i++) {
      try {
        const worker = new Worker(new URL('./voxelChunkWorker.ts', import.meta.url), {
          type: 'module',
        });
        const slot: WorkerSlot = { worker, busy: false, activeJob: null };
        worker.onmessage = (ev: MessageEvent<VoxelWorkerOutMessage>) => {
          this.handleWorkerMessage(slot, ev.data);
        };
        worker.onerror = () => {
          if (slot.activeJob) {
            const job = slot.activeJob;
            slot.activeJob = null;
            slot.busy = false;
            this.inFlightByKey.delete(job.params.cacheKey);
            job.resolve(null);
            this.drainQueues();
          }
        };
        this.slots.push(slot);
      } catch {
        // Fallback path handles work synchronously if workers cannot spawn
      }
    }
  }

  public getWorkerCount(): number {
    return this.slots.length;
  }

  public setPlanetContext(
    surfaceModel: PlanetarySurfaceModel,
    pixelBuffer: { width: number; height: number; pixels: Uint8ClampedArray },
    planetCtx: PixelBiomePlanetContext,
    planet: RealisticPlanetBody,
    moon: RealisticMoon | null | undefined
  ): void {
    if (this.disposed) return;
    this.planetVersion += 1;
    this.currentPlanet = { surfaceModel, pixelBuffer, planetCtx, planet, moon };

    for (const job of this.highQueue) {
      this.inFlightByKey.delete(job.params.cacheKey);
      job.resolve(null);
    }
    for (const job of this.lowQueue) {
      this.inFlightByKey.delete(job.params.cacheKey);
      job.resolve(null);
    }
    this.highQueue = [];
    this.lowQueue = [];

    const msg: VoxelWorkerInMessage = {
      type: 'initPlanet',
      planetVersion: this.planetVersion,
      surfaceModel,
      pixelBuffer,
      planetCtx,
      planet,
      moon,
    };
    for (const slot of this.slots) {
      slot.worker.postMessage(msg);
    }
  }

  public requestSector(
    params: SectorBuildParams,
    priority: 'high' | 'low' = 'high'
  ): Promise<GeneratedVoxelSectorRaw | null> {
    if (this.disposed || !this.currentPlanet) {
      return Promise.resolve(null);
    }

    const existing = this.inFlightByKey.get(params.cacheKey);
    if (existing) {
      if (priority === 'high') {
        const idx = this.lowQueue.findIndex((j) => j.params.cacheKey === params.cacheKey);
        if (idx !== -1) {
          const [job] = this.lowQueue.splice(idx, 1);
          job.priority = 'high';
          this.highQueue.unshift(job);
          this.drainQueues();
        }
      }
      return existing;
    }

    if (this.slots.length === 0) {
      return Promise.resolve(this.buildSynchronously(params));
    }

    if (priority === 'high' && this.highQueue.length > 0) {
      const dropped = this.highQueue;
      this.highQueue = [];
      for (const oldJob of dropped) {
        this.inFlightByKey.delete(oldJob.params.cacheKey);
        oldJob.resolve(null);
      }
    }

    let resolveFn!: (raw: GeneratedVoxelSectorRaw | null) => void;
    const promise = new Promise<GeneratedVoxelSectorRaw | null>((resolve) => {
      resolveFn = resolve;
    });

    const job: QueuedJob = {
      reqId: this.nextReqId++,
      params,
      planetVersion: this.planetVersion,
      priority,
      resolve: resolveFn,
    };

    this.inFlightByKey.set(params.cacheKey, promise);
    if (priority === 'high') {
      this.highQueue.push(job);
    } else {
      this.lowQueue.push(job);
    }
    this.drainQueues();
    return promise;
  }

  private drainQueues(): void {
    if (this.disposed) return;
    for (const slot of this.slots) {
      if (slot.busy) continue;
      const next = this.highQueue.shift() ?? this.lowQueue.shift();
      if (!next) break;
      slot.busy = true;
      slot.activeJob = next;
      const msg: VoxelWorkerInMessage = {
        type: 'buildSector',
        reqId: next.reqId,
        cacheKey: next.params.cacheKey,
        planetVersion: next.planetVersion,
        centerLat: next.params.centerLat,
        centerLon: next.params.centerLon,
        lodLevel: next.params.lodLevel,
        verticalBoxIdx: next.params.verticalBoxIdx,
        includeClouds: next.params.includeClouds,
        smoothPasses: next.params.smoothPasses,
      };
      slot.worker.postMessage(msg);
    }
  }

  private handleWorkerMessage(slot: WorkerSlot, msg: VoxelWorkerOutMessage): void {
    const job = slot.activeJob;
    slot.activeJob = null;
    slot.busy = false;

    if (job && job.reqId === msg.reqId) {
      this.inFlightByKey.delete(job.params.cacheKey);

      if (msg.type === 'sectorBuilt' && !this.disposed && msg.planetVersion === this.planetVersion) {
        job.resolve({
          chunkMeta: msg.chunkMeta,
          solid: msg.solid,
          liquid: msg.liquid,
          algal: msg.algal ?? null,
          emissive: msg.emissive,
          clouds: msg.clouds,
          outerSkirt: msg.outerSkirt,
          forest: msg.forest,
        });
      } else {
        job.resolve(null);
      }
    }

    this.drainQueues();
  }

  private buildSynchronously(params: SectorBuildParams): GeneratedVoxelSectorRaw | null {
    if (!this.currentPlanet) return null;
    const { surfaceModel, pixelBuffer, planetCtx, planet, moon } = this.currentPlanet;
    const chunk = generateVoxelTerrainChunkGrid(
      surfaceModel,
      pixelBuffer,
      planetCtx,
      planet,
      moon,
      params.centerLat,
      params.centerLon,
      {
        lodLevel: params.lodLevel,
        verticalBoxIdx: params.verticalBoxIdx,
        includeClouds: params.includeClouds,
      }
    );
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
    return {
      chunkMeta,
      solid: buildSmoothedChunkMeshBuffers(chunk, 'solid', { smoothPasses: params.smoothPasses, uvScale: 0.055 }),
      liquid: buildSmoothedChunkMeshBuffers(chunk, 'liquid', { smoothPasses: params.smoothPasses, uvScale: 0.06 }),
      algal: buildSmoothedChunkMeshBuffers(chunk, 'algal', { smoothPasses: Math.min(2, params.smoothPasses), uvScale: 0.06 }),
      emissive: buildSmoothedChunkMeshBuffers(chunk, 'emissive', { smoothPasses: Math.min(2, params.smoothPasses), uvScale: 0.08 }),
      clouds: buildSmoothedChunkMeshBuffers(chunk, 'clouds', { smoothPasses: Math.min(2, params.smoothPasses), uvScale: 0.05 }),
      outerSkirt: generateOuterLowResTerrainBuffers(chunk, surfaceModel, pixelBuffer, planetCtx, planet, moon),
      forest: chunk.forest ?? null,
    };
  }

  public dispose(): void {
    this.disposed = true;
    for (const job of this.highQueue) job.resolve(null);
    for (const job of this.lowQueue) job.resolve(null);
    this.highQueue = [];
    this.lowQueue = [];
    this.inFlightByKey.clear();
    for (const slot of this.slots) {
      if (slot.activeJob) slot.activeJob.resolve(null);
      slot.worker.terminate();
    }
    this.slots = [];
  }
}
