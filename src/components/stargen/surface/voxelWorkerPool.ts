/**
 * Zook Astro — Multi-Worker Voxel Sector Pool & Priority Scheduler
 *
 * Manages a pool of `voxelChunkWorker` instances with:
 * - Cached planet state broadcast (`initPlanet`) using monotonic `planetVersion`
 * - In-flight deduplication by `cacheKey`
 * - Dual-tier priority queues (`high` for active camera sector, `low` for neighbor prefetch)
 * - Automatic main-thread fallback when Web Workers are unavailable
 */

import * as THREE from 'three';
import { PlanetarySurfaceModel } from './surfaceGenMath';
import { PixelBiomePlanetContext } from './pixelBiomeBackup';
import { RealisticPlanetBody } from '../../../core/generation/realisticStarGen';
import { RealisticMoon } from '../../../types/astrophysics';
import {
  VoxelChunkSummary,
  generateVoxelTerrainChunkGrid,
} from './voxelSurfaceGen';
import {
  BuiltVoxelGeometry,
  buildSmoothedChunkMesh,
  generateOuterLowResTerrainGeometry,
  rawMeshBuffersToGeometry,
  rawOuterSkirtToGeometry,
} from './voxelMeshBuilder';
import type { VoxelWorkerInMessage, VoxelWorkerOutMessage } from './voxelChunkWorker';

export interface CachedSectorEntry {
  chunk: VoxelChunkSummary;
  solid: BuiltVoxelGeometry | null;
  emissive: BuiltVoxelGeometry | null;
  clouds: BuiltVoxelGeometry | null;
  outerSkirt: THREE.BufferGeometry;
}

export function disposeCachedSector(entry: CachedSectorEntry): void {
  entry.solid?.geometry.dispose();
  entry.emissive?.geometry.dispose();
  entry.clouds?.geometry.dispose();
  entry.outerSkirt.dispose();
}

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
  resolve: (entry: CachedSectorEntry | null) => void;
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
  private inFlightByKey = new Map<string, Promise<CachedSectorEntry | null>>();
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
        // Ignore worker instantiation failures; fallback handles remaining work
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

    // Cancel queued jobs from prior planet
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
  ): Promise<CachedSectorEntry | null> {
    if (this.disposed || !this.currentPlanet) {
      return Promise.resolve(null);
    }

    const existing = this.inFlightByKey.get(params.cacheKey);
    if (existing) {
      // Promote queued low-priority prefetch if user now actively requests it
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

    // Fallback path if no workers could be created
    if (this.slots.length === 0) {
      return Promise.resolve(this.buildSynchronously(params));
    }

    // Supersede stale queued high-priority requests that haven't started yet
    if (priority === 'high' && this.highQueue.length > 0) {
      const dropped = this.highQueue;
      this.highQueue = [];
      for (const oldJob of dropped) {
        this.inFlightByKey.delete(oldJob.params.cacheKey);
        oldJob.resolve(null);
      }
    }

    let resolveFn!: (entry: CachedSectorEntry | null) => void;
    const promise = new Promise<CachedSectorEntry | null>((resolve) => {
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

      if (msg.type === 'sectorBuilt') {
        if (this.disposed || msg.planetVersion !== this.planetVersion) {
          job.resolve(null);
        } else {
          const entry: CachedSectorEntry = {
            chunk: msg.chunkMeta,
            solid: rawMeshBuffersToGeometry(msg.solid),
            emissive: rawMeshBuffersToGeometry(msg.emissive),
            clouds: rawMeshBuffersToGeometry(msg.clouds),
            outerSkirt: rawOuterSkirtToGeometry(msg.outerSkirt),
          };
          job.resolve(entry);
        }
      } else {
        job.resolve(null);
      }
    }

    this.drainQueues();
  }

  private buildSynchronously(params: SectorBuildParams): CachedSectorEntry | null {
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
    return {
      chunk,
      solid: buildSmoothedChunkMesh(chunk, 'solid', { smoothPasses: params.smoothPasses, uvScale: 0.055 }),
      emissive: buildSmoothedChunkMesh(chunk, 'emissive', { smoothPasses: Math.min(2, params.smoothPasses), uvScale: 0.08 }),
      clouds: buildSmoothedChunkMesh(chunk, 'clouds', { smoothPasses: Math.min(2, params.smoothPasses), uvScale: 0.05 }),
      outerSkirt: generateOuterLowResTerrainGeometry(chunk, surfaceModel, pixelBuffer, planetCtx, planet, moon),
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
