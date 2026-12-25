/**
 * Zook Astro — GPU Texture Baker for 3D Star System Orrery Planets & Moons
 *
 * Rendering layer: bakes equirectangular Surface View textures (`albedoMap` +
 * packed `dataMap`: R = bump height, G = ocean specular mask, B = lava/volcano
 * emissive) directly from `generatePlanetarySurfaceModel` with two tiers:
 *  - Fast preview (`360×180`, `iconFastMode = true`) baked lazily when zooming near a body
 *  - High-resolution (`720×360` planets, `512×256` moons, full model) baked lazily when
 *    zoomed in closely or tracking a body via a unified prioritized sequential queue.
 */

import * as THREE from 'three';
import type {
  RealisticPlanetBody,
  RealisticPlanetaryZone,
} from '../../../core/data/starSystemData';
import type { RealisticMoon, RealisticStarNode } from '../../../types/astrophysics';
import {
  computeSurfaceModelCacheKey,
  evaluateSurfaceMapBilinear,
  evaluateSurfaceMapTexel,
  generatePlanetarySurfaceModel,
} from '../surface/surfaceGenMath';
import { sampleCityLightValue } from './cityLightsTextureGen';
import type {
  OrreryTextureWorkerInMessage,
  OrreryTextureWorkerOutMessage,
} from './orreryPlanetTextureWorker';

export interface OrreryBodyTexturePack {
  albedoMap: THREE.DataTexture;
  dataMap: THREE.DataTexture; // R = bump height, G = ocean specular mask, B = lava/volcano emissive, A = city lights mask
  hasBump: boolean;
  width: number;
  height: number;
  isHighRes: boolean;
}

const SRC_WIDTH = 360;
const SRC_HEIGHT = 180;
const LO_WIDTH = 360;
const LO_HEIGHT = 180;
const HI_PLANET_WIDTH = 720;
const HI_PLANET_HEIGHT = 360;
const HI_MOON_WIDTH = 512;
const HI_MOON_HEIGHT = 256;
const MAX_CACHE_ENTRIES = 160;

const textureCache = new Map<string, OrreryBodyTexturePack>();

/** Shared 1×1 neutral sRGB albedo texture bound before staggered texture baking completes. */
export const DUMMY_ALBEDO_TEXTURE = (() => {
  const data = new Uint8Array([128, 128, 128, 255]);
  const tex = new THREE.DataTexture(data, 1, 1, THREE.RGBAFormat);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
})();

/** Shared 1×1 neutral data texture (bump=0.5, spec=0, lava=0, city=0) kept distinct from DUMMY_ALBEDO_TEXTURE to prevent Three.js uniform UUID aliasing. */
export const DUMMY_DATA_TEXTURE = (() => {
  const data = new Uint8Array([128, 0, 0, 0]);
  const tex = new THREE.DataTexture(data, 1, 1, THREE.RGBAFormat);
  tex.colorSpace = THREE.NoColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
})();

function clampByte(v: number): number {
  return Math.max(0, Math.min(255, Math.round(v)));
}

function sampleGridBilinear(grid: Float32Array, gx: number, gy: number): number {
  const xFloor = Math.floor(gx);
  let x0 = xFloor % SRC_WIDTH;
  if (x0 < 0) x0 += SRC_WIDTH;
  const x1 = (x0 + 1) % SRC_WIDTH;
  const y0 = Math.max(0, Math.min(SRC_HEIGHT - 1, Math.floor(gy)));
  const y1 = Math.max(0, Math.min(SRC_HEIGHT - 1, y0 + 1));
  const fx = gx - xFloor;
  const fy = Math.max(0, Math.min(1, gy - y0));

  const r0 = y0 * SRC_WIDTH;
  const r1 = y1 * SRC_WIDTH;
  const v00 = grid[r0 + x0];
  const v10 = grid[r0 + x1];
  const v01 = grid[r1 + x0];
  const v11 = grid[r1 + x1];
  return (v00 * (1 - fx) + v10 * fx) * (1 - fy) + (v01 * (1 - fx) + v11 * fx) * fy;
}

function makeTierKey(baseKey: string, highRes: boolean): string {
  return `${baseKey}|${highRes ? 'hi' : 'lo'}`;
}

function evictOldestIfNeeded(): void {
  while (textureCache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = textureCache.keys().next().value;
    if (oldestKey === undefined) break;
    const evicted = textureCache.get(oldestKey);
    if (evicted) {
      evicted.albedoMap.dispose();
      evicted.dataMap.dispose();
    }
    textureCache.delete(oldestKey);
  }
}

export function getCachedOrreryBodyTexturePack(
  planet: RealisticPlanetBody,
  moon?: RealisticMoon | null,
  zone?: RealisticPlanetaryZone | null,
  stars?: RealisticStarNode[] | null,
  highRes = false
): OrreryBodyTexturePack | null {
  const key = makeTierKey(computeSurfaceModelCacheKey(planet, moon, zone, stars), highRes);
  const hit = textureCache.get(key);
  if (!hit) return null;
  textureCache.delete(key);
  textureCache.set(key, hit);
  return hit;
}

function bakeBodyBuffers(
  planet: RealisticPlanetBody,
  moon: RealisticMoon | null | undefined,
  zone: RealisticPlanetaryZone | null | undefined,
  stars: RealisticStarNode[] | null | undefined,
  highRes: boolean
): {
  albedoBuf: Uint8Array;
  dataBuf: Uint8Array;
  hasBump: boolean;
  width: number;
  height: number;
} {
  const isMoon = Boolean(moon);
  const width = highRes ? (isMoon ? HI_MOON_WIDTH : HI_PLANET_WIDTH) : LO_WIDTH;
  const height = highRes ? (isMoon ? HI_MOON_HEIGHT : HI_PLANET_HEIGHT) : LO_HEIGHT;
  const model = generatePlanetarySurfaceModel(planet, moon, zone, stars, !highRes);

  const pixelCount = width * height;
  const albedoBuf = new Uint8Array(pixelCount * 4);
  const dataBuf = new Uint8Array(pixelCount * 4);

  const hasBump = !model.isNoSurface;
  const isMolten = model.isMoltenWorld;
  const hasLiquid = model.hasLiquid;
  const seaLvl = model.seaLevelNormalized;
  const cloudOp = model.cloudOpacity;

  for (let y = 0; y < height; y++) {
    const mapY = highRes ? (y / height) * SRC_HEIGHT : y;
    const latRad = (0.5 - y / height) * Math.PI;
    const rowOff = y * width;
    for (let x = 0; x < width; x++) {
      const mapX = highRes ? (x / width) * SRC_WIDTH : x;
      const lonRad = (x / width) * Math.PI * 2 - Math.PI;
      const idx = rowOff + x;
      const pIdx = idx * 4;

      const texel = highRes
        ? evaluateSurfaceMapBilinear(model, mapX, mapY, 'satellite', true, true)
        : evaluateSurfaceMapTexel(model, x, y, 'satellite', true, true);
      albedoBuf[pIdx] = clampByte(texel.r);
      albedoBuf[pIdx + 1] = clampByte(texel.g);
      albedoBuf[pIdx + 2] = clampByte(texel.b);
      albedoBuf[pIdx + 3] = 255;

      if (!hasBump) {
        dataBuf[pIdx] = 128;
        dataBuf[pIdx + 1] = 0;
        dataBuf[pIdx + 2] = 0;
        dataBuf[pIdx + 3] = 0;
        continue;
      }

      const h = highRes ? sampleGridBilinear(model.hypsometry, mapX, mapY) : model.hypsometry[idx];
      const cr = highRes ? sampleGridBilinear(model.craterGrid, mapX, mapY) : model.craterGrid[idx];
      const fr = highRes ? sampleGridBilinear(model.fractureGrid, mapX, mapY) : model.fractureGrid[idx];
      const cl = highRes ? sampleGridBilinear(model.cloudGrid, mapX, mapY) : model.cloudGrid[idx];
      const vc = highRes ? sampleGridBilinear(model.volcanoGrid, mapX, mapY) : model.volcanoGrid[idx];
      const bId = highRes
        ? model.biomeGrid[
            Math.min(SRC_HEIGHT - 1, Math.floor(mapY)) * SRC_WIDTH + (Math.floor(mapX) % SRC_WIDTH)
          ]
        : model.biomeGrid[idx];

      const bump = h + cr * 0.28 - fr * 0.38;
      const spec = !isMolten && hasLiquid && h < seaLvl ? clampByte((1 - cl * cloudOp) * 255) : 0;
      const emis = (isMolten && h <= seaLvl + 0.025) || vc > 1.0 ? 255 : 0;
      const city = sampleCityLightValue(
        lonRad,
        latRad,
        h,
        seaLvl,
        hasLiquid,
        isMolten,
        cl * cloudOp,
        model.seed,
        model.isInvertedInsolation,
        bId === 8 || bId === 13
      );

      dataBuf[pIdx] = clampByte(bump * 255);
      dataBuf[pIdx + 1] = spec;
      dataBuf[pIdx + 2] = emis;
      dataBuf[pIdx + 3] = clampByte(city * 255);
    }
  }

  return { albedoBuf, dataBuf, hasBump, width, height };
}

export function getOrCreateOrreryBodyTexturePack(
  planet: RealisticPlanetBody,
  moon?: RealisticMoon | null,
  zone?: RealisticPlanetaryZone | null,
  stars?: RealisticStarNode[] | null,
  highRes = false
): OrreryBodyTexturePack {
  const key = makeTierKey(computeSurfaceModelCacheKey(planet, moon, zone, stars), highRes);
  const existing = textureCache.get(key);
  if (existing) {
    textureCache.delete(key);
    textureCache.set(key, existing);
    return existing;
  }

  evictOldestIfNeeded();
  const baked = bakeBodyBuffers(planet, moon, zone, stars, highRes);
  const pack = wrapBakedBuffers(
    baked.albedoBuf,
    baked.dataBuf,
    baked.width,
    baked.height,
    baked.hasBump,
    highRes
  );
  textureCache.set(key, pack);
  return pack;
}

function wrapBakedBuffers(
  albedoBuf: Uint8Array,
  dataBuf: Uint8Array,
  width: number,
  height: number,
  hasBump: boolean,
  highRes: boolean
): OrreryBodyTexturePack {
  // Mark baked albedo bytes as SRGBColorSpace so MeshBasicNodeMaterial + WebGPURenderer
  // sample in linear working space before ACES Filmic tone mapping and sRGB output encoding.
  const albedoMap = new THREE.DataTexture(albedoBuf, width, height, THREE.RGBAFormat);
  albedoMap.colorSpace = THREE.SRGBColorSpace;
  albedoMap.flipY = true;
  albedoMap.wrapS = THREE.RepeatWrapping;
  albedoMap.wrapT = THREE.ClampToEdgeWrapping;
  albedoMap.magFilter = THREE.LinearFilter;
  albedoMap.minFilter = THREE.LinearMipmapLinearFilter;
  albedoMap.generateMipmaps = true;
  albedoMap.anisotropy = 4;
  albedoMap.needsUpdate = true;

  const dataMap = new THREE.DataTexture(dataBuf, width, height, THREE.RGBAFormat);
  dataMap.colorSpace = THREE.NoColorSpace;
  dataMap.flipY = true;
  dataMap.wrapS = THREE.RepeatWrapping;
  dataMap.wrapT = THREE.ClampToEdgeWrapping;
  dataMap.magFilter = THREE.LinearFilter;
  dataMap.minFilter = THREE.LinearFilter;
  dataMap.needsUpdate = true;

  return { albedoMap, dataMap, hasBump, width, height, isHighRes: highRes };
}

interface OrreryTextureJob {
  key: string;
  planet: RealisticPlanetBody;
  moon?: RealisticMoon | null;
  zone?: RealisticPlanetaryZone | null;
  stars?: RealisticStarNode[] | null;
  highRes: boolean;
  priorityScore: number;
  callbacks: Set<(pack: OrreryBodyTexturePack) => void>;
}

interface WorkerSlot {
  worker: Worker;
  activeJob: { requestId: number; job: OrreryTextureJob } | null;
}

interface PendingUpload {
  job: OrreryTextureJob;
  albedoBuf: Uint8Array;
  dataBuf: Uint8Array;
  width: number;
  height: number;
  hasBump: boolean;
  highRes: boolean;
}

const bakeQueue: OrreryTextureJob[] = [];
const workerPool: WorkerSlot[] = [];
const pendingUploads: PendingUpload[] = [];
let bakeTimer: ReturnType<typeof setTimeout> | null = null;
let uploadRafId: number | null = null;
let nextTexReqId = 1;

function getMaxWorkers(): number {
  if (typeof navigator === 'undefined') return 1;
  return Math.min(2, Math.max(1, (navigator.hardwareConcurrency || 2) - 1));
}

function hasActiveJobs(): boolean {
  return workerPool.some((s) => s.activeJob !== null);
}

function scheduleNextDrain(delayMs = 16): void {
  if (bakeQueue.length === 0 || bakeTimer !== null) return;
  if (typeof Worker !== 'undefined' && workerPool.length >= getMaxWorkers() && !workerPool.some((s) => s.activeJob === null)) {
    return;
  }
  bakeTimer = setTimeout(drainBakeQueue, delayMs);
}

function finalizeJob(job: OrreryTextureJob, pack: OrreryBodyTexturePack): void {
  evictOldestIfNeeded();
  textureCache.set(job.key, pack);
  const cbs = Array.from(job.callbacks);
  job.callbacks.clear();
  for (const cb of cbs) cb(pack);
}

function flushOneUpload(): void {
  uploadRafId = null;
  while (pendingUploads.length > 0) {
    const item = pendingUploads.shift()!;
    if (item.job.callbacks.size === 0) continue;
    const pack = wrapBakedBuffers(
      item.albedoBuf,
      item.dataBuf,
      item.width,
      item.height,
      item.hasBump,
      item.highRes
    );
    finalizeJob(item.job, pack);
    break;
  }
  if (pendingUploads.length > 0) {
    uploadRafId = requestAnimationFrame(flushOneUpload);
  }
}

function enqueueUpload(item: PendingUpload): void {
  if (typeof requestAnimationFrame === 'undefined') {
    if (item.job.callbacks.size === 0) return;
    const pack = wrapBakedBuffers(
      item.albedoBuf,
      item.dataBuf,
      item.width,
      item.height,
      item.hasBump,
      item.highRes
    );
    finalizeJob(item.job, pack);
    return;
  }
  pendingUploads.push(item);
  if (uploadRafId === null) {
    uploadRafId = requestAnimationFrame(flushOneUpload);
  }
}

function createWorkerSlot(): WorkerSlot {
  const worker = new Worker(new URL('./orreryPlanetTextureWorker.ts', import.meta.url), {
    type: 'module',
  });
  const slot: WorkerSlot = { worker, activeJob: null };

  worker.onmessage = (ev: MessageEvent<OrreryTextureWorkerOutMessage>) => {
    const msg = ev.data;
    const inflight = slot.activeJob;
    if (!inflight || inflight.requestId !== msg.requestId) return;
    slot.activeJob = null;
    if (msg.type === 'ok') {
      enqueueUpload({
        job: inflight.job,
        albedoBuf: msg.albedoBuf,
        dataBuf: msg.dataBuf,
        width: msg.width,
        height: msg.height,
        hasBump: msg.hasBump,
        highRes: msg.highRes,
      });
    } else {
      console.warn('[orreryPlanetTextures] worker bake failed; keeping procedural shader:', msg.message);
      inflight.job.callbacks.clear();
    }
    scheduleNextDrain(8);
  };

  worker.onerror = (err) => {
    const inflight = slot.activeJob;
    slot.activeJob = null;
    const idx = workerPool.indexOf(slot);
    if (idx >= 0) workerPool.splice(idx, 1);
    worker.terminate();
    if (inflight) {
      console.warn('[orreryPlanetTextures] worker crashed; keeping procedural shader:', err.message);
      inflight.job.callbacks.clear();
    }
    scheduleNextDrain(50);
  };

  workerPool.push(slot);
  return slot;
}

function acquireIdleWorkerSlot(): WorkerSlot | null {
  if (typeof Worker === 'undefined') return null;
  const idle = workerPool.find((s) => s.activeJob === null);
  if (idle) return idle;
  if (workerPool.length < getMaxWorkers()) {
    return createWorkerSlot();
  }
  return null;
}

function pickHighestPriorityJob(): OrreryTextureJob | null {
  for (let i = bakeQueue.length - 1; i >= 0; i--) {
    if (bakeQueue[i].callbacks.size === 0) {
      bakeQueue.splice(i, 1);
    }
  }
  if (bakeQueue.length === 0) return null;

  let bestIdx = 0;
  for (let i = 1; i < bakeQueue.length; i++) {
    if (bakeQueue[i].priorityScore > bakeQueue[bestIdx].priorityScore) {
      bestIdx = i;
    }
  }
  const [job] = bakeQueue.splice(bestIdx, 1);
  return job;
}

function drainBakeQueue(): void {
  bakeTimer = null;

  if (typeof Worker !== 'undefined') {
    while (bakeQueue.length > 0) {
      const slot = acquireIdleWorkerSlot();
      if (!slot) break;
      const job = pickHighestPriorityJob();
      if (!job) break;
      const requestId = nextTexReqId++;
      slot.activeJob = { requestId, job };
      const msg: OrreryTextureWorkerInMessage = {
        requestId,
        planet: job.planet,
        moon: job.moon,
        zone: job.zone,
        stars: job.stars,
        highRes: job.highRes,
      };
      slot.worker.postMessage(msg);
    }
    return;
  }

  const job = pickHighestPriorityJob();
  if (!job) return;
  const pack = getOrCreateOrreryBodyTexturePack(
    job.planet,
    job.moon,
    job.zone,
    job.stars,
    job.highRes
  );
  finalizeJob(job, pack);
  scheduleNextDrain(80);
}

/**
 * Schedules a lazy prioritized texture bake for a planet or moon (`360×180` preview or
 * `720×360` / `512×256` high-res) across a small Web Worker pool. Duplicate requests
 * share a single job and raise its `priorityScore` so zoomed/tracked bodies always bake first.
 */
export function scheduleOrreryTexture(
  planet: RealisticPlanetBody,
  moon: RealisticMoon | null | undefined,
  zone: RealisticPlanetaryZone | null | undefined,
  stars: RealisticStarNode[] | null | undefined,
  options: { highRes: boolean; priorityScore: number },
  onReady: (pack: OrreryBodyTexturePack) => void
): () => void {
  const cached = getCachedOrreryBodyTexturePack(planet, moon, zone, stars, options.highRes);
  if (cached) {
    onReady(cached);
    return () => {};
  }

  const key = makeTierKey(computeSurfaceModelCacheKey(planet, moon, zone, stars), options.highRes);
  let job = bakeQueue.find((j) => j.key === key);
  if (job) {
    job.callbacks.add(onReady);
    job.priorityScore = Math.max(job.priorityScore, options.priorityScore);
  } else {
    job = {
      key,
      planet,
      moon,
      zone,
      stars,
      highRes: options.highRes,
      priorityScore: options.priorityScore,
      callbacks: new Set([onReady]),
    };
    bakeQueue.push(job);
  }

  scheduleNextDrain(hasActiveJobs() ? 16 : 120);

  const activeJob = job;
  return () => {
    activeJob.callbacks.delete(onReady);
    if (activeJob.callbacks.size === 0) {
      const idx = bakeQueue.indexOf(activeJob);
      if (idx >= 0) bakeQueue.splice(idx, 1);
    }
  };
}
