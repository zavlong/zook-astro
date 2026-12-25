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
  evaluateSurfaceMapTexel,
  generatePlanetarySurfaceModel,
} from '../surface/surfaceGenMath';
import { sampleCityLightValue } from './cityLightsTextureGen';
import {
  buildPlanetNormalMapTexture,
  DUMMY_NORMAL_TEXTURE,
} from '../../../core/rendering/planetNormalMapGen';

export { DUMMY_NORMAL_TEXTURE };

export interface OrreryBodyTexturePack {
  albedoMap: THREE.DataTexture;
  dataMap: THREE.DataTexture; // R = bump height, G = ocean specular mask, B = lava/volcano emissive, A = city lights mask
  normalMap: THREE.DataTexture; // OpenGL tangent-space normal map (+X East, +Y North, +Z Out)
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

/** Shared 1×1 neutral albedo texture bound before staggered texture baking completes. */
export const DUMMY_ALBEDO_TEXTURE = (() => {
  const data = new Uint8Array([128, 128, 128, 255]);
  const tex = new THREE.DataTexture(data, 1, 1, THREE.RGBAFormat);
  tex.colorSpace = THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
})();

/** Shared 1×1 neutral linear data texture (zero spec, zero lava emissive, zero city lights). */
export const DUMMY_DATA_TEXTURE = (() => {
  const data = new Uint8Array([128, 0, 0, 0]);
  const tex = new THREE.DataTexture(data, 1, 1, THREE.RGBAFormat);
  tex.colorSpace = THREE.NoColorSpace;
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
      evicted.normalMap.dispose();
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

  if (highRes) {
    // Precompute the 360x180 source RGB once (~64.8k calls) and bilinearly upsample
    // directly into albedoBuf instead of calling evaluateSurfaceMapBilinear per hi-res pixel.
    const srcRgb = new Uint8Array(SRC_WIDTH * SRC_HEIGHT * 3);
    for (let sy = 0; sy < SRC_HEIGHT; sy++) {
      const sRow = sy * SRC_WIDTH;
      for (let sx = 0; sx < SRC_WIDTH; sx++) {
        const texel = evaluateSurfaceMapTexel(model, sx, sy, 'satellite', true, true);
        const o = (sRow + sx) * 3;
        srcRgb[o] = clampByte(texel.r);
        srcRgb[o + 1] = clampByte(texel.g);
        srcRgb[o + 2] = clampByte(texel.b);
      }
    }

    for (let y = 0; y < height; y++) {
      const mapY = (y / height) * SRC_HEIGHT;
      const y0 = Math.max(0, Math.min(SRC_HEIGHT - 1, Math.floor(mapY)));
      const y1 = Math.min(SRC_HEIGHT - 1, y0 + 1);
      const fy = Math.max(0, Math.min(1, mapY - y0));
      const invFy = 1 - fy;
      const r0Off = y0 * SRC_WIDTH;
      const r1Off = y1 * SRC_WIDTH;
      const latRad = ((0.5 - y / height) * Math.PI);
      const rowOff = y * width;
      for (let x = 0; x < width; x++) {
        const mapX = (x / width) * SRC_WIDTH;
        const xFloor = Math.floor(mapX);
        const x0 = ((xFloor % SRC_WIDTH) + SRC_WIDTH) % SRC_WIDTH;
        const x1 = (x0 + 1) % SRC_WIDTH;
        const fx = mapX - xFloor;
        const invFx = 1 - fx;
        const w00 = invFx * invFy;
        const w10 = fx * invFy;
        const w01 = invFx * fy;
        const w11 = fx * fy;
        const i00 = (r0Off + x0) * 3;
        const i10 = (r0Off + x1) * 3;
        const i01 = (r1Off + x0) * 3;
        const i11 = (r1Off + x1) * 3;
        const lonRad = ((x / width) * Math.PI * 2 - Math.PI);
        const pIdx = (rowOff + x) * 4;

        albedoBuf[pIdx] = clampByte(srcRgb[i00] * w00 + srcRgb[i10] * w10 + srcRgb[i01] * w01 + srcRgb[i11] * w11);
        albedoBuf[pIdx + 1] = clampByte(srcRgb[i00 + 1] * w00 + srcRgb[i10 + 1] * w10 + srcRgb[i01 + 1] * w01 + srcRgb[i11 + 1] * w11);
        albedoBuf[pIdx + 2] = clampByte(srcRgb[i00 + 2] * w00 + srcRgb[i10 + 2] * w10 + srcRgb[i01 + 2] * w01 + srcRgb[i11 + 2] * w11);
        albedoBuf[pIdx + 3] = 255;

        if (!hasBump) {
          dataBuf[pIdx] = 128;
          dataBuf[pIdx + 1] = 0;
          dataBuf[pIdx + 2] = 0;
          dataBuf[pIdx + 3] = 0;
        } else {
          const h = sampleGridBilinear(model.hypsometry, mapX, mapY);
          const cr = sampleGridBilinear(model.craterGrid, mapX, mapY);
          const fr = sampleGridBilinear(model.fractureGrid, mapX, mapY);
          const cl = sampleGridBilinear(model.cloudGrid, mapX, mapY);
          const vc = sampleGridBilinear(model.volcanoGrid, mapX, mapY);

          const bump = h + cr * 0.28 - fr * 0.38;
          const spec =
            !isMolten && hasLiquid && h < seaLvl ? clampByte((1 - cl * cloudOp) * 255) : 0;
          const emis = (isMolten && h <= seaLvl + 0.025) || vc > 1.0 ? 255 : 0;
          const bId =
            model.biomeGrid[(Math.min(SRC_HEIGHT - 1, Math.floor(mapY)) * SRC_WIDTH) + (Math.floor(mapX) % SRC_WIDTH)];
          const isGlacialIce = bId === 8 || bId === 13;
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
            isGlacialIce
          );

          dataBuf[pIdx] = clampByte(bump * 255);
          dataBuf[pIdx + 1] = spec;
          dataBuf[pIdx + 2] = emis;
          dataBuf[pIdx + 3] = clampByte(city * 255);
        }
      }
    }
  } else {
    for (let y = 0; y < LO_HEIGHT; y++) {
      const latRad = ((0.5 - y / LO_HEIGHT) * Math.PI);
      const rowOff = y * LO_WIDTH;
      for (let x = 0; x < LO_WIDTH; x++) {
        const lonRad = ((x / LO_WIDTH) * Math.PI * 2 - Math.PI);
        const idx = rowOff + x;
        const pIdx = idx * 4;

        const texel = evaluateSurfaceMapTexel(model, x, y, 'satellite', true, true);
        albedoBuf[pIdx] = clampByte(texel.r);
        albedoBuf[pIdx + 1] = clampByte(texel.g);
        albedoBuf[pIdx + 2] = clampByte(texel.b);
        albedoBuf[pIdx + 3] = 255;

        if (!hasBump) {
          dataBuf[pIdx] = 128;
          dataBuf[pIdx + 1] = 0;
          dataBuf[pIdx + 2] = 0;
          dataBuf[pIdx + 3] = 0;
        } else {
          const h = model.hypsometry[idx];
          const cr = model.craterGrid[idx];
          const fr = model.fractureGrid[idx];
          const cl = model.cloudGrid[idx];
          const bump = h + cr * 0.28 - fr * 0.38;
          const spec =
            !isMolten && hasLiquid && h < seaLvl
              ? clampByte((1 - cl * cloudOp) * 255)
              : 0;
          const emis =
            (isMolten && h <= seaLvl + 0.025) || model.volcanoGrid[idx] > 1.0 ? 255 : 0;
          const bId = model.biomeGrid[idx];
          const isGlacialIce = bId === 8 || bId === 13;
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
            isGlacialIce
          );

          dataBuf[pIdx] = clampByte(bump * 255);
          dataBuf[pIdx + 1] = spec;
          dataBuf[pIdx + 2] = emis;
          dataBuf[pIdx + 3] = clampByte(city * 255);
        }
      }
    }
  }

  // Keep albedoMap in NoColorSpace so WebGL2 ShaderMaterial reads sRGB bytes directly without double-darkening.
  const albedoMap = new THREE.DataTexture(albedoBuf, width, height, THREE.RGBAFormat);
  albedoMap.colorSpace = THREE.NoColorSpace;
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

  const normalMap = buildPlanetNormalMapTexture(
    model,
    SRC_WIDTH,
    SRC_HEIGHT,
    highRes ? 3.4 : 2.6
  );

  const pack: OrreryBodyTexturePack = {
    albedoMap,
    dataMap,
    normalMap,
    hasBump,
    width,
    height,
    isHighRes: highRes,
  };
  textureCache.set(key, pack);
  return pack;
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

const bakeQueue: OrreryTextureJob[] = [];
let bakeTimer: ReturnType<typeof setTimeout> | null = null;

function drainBakeQueue(): void {
  bakeTimer = null;
  for (let i = bakeQueue.length - 1; i >= 0; i--) {
    if (bakeQueue[i].callbacks.size === 0) {
      bakeQueue.splice(i, 1);
    }
  }
  if (bakeQueue.length === 0) return;

  let bestIdx = 0;
  for (let i = 1; i < bakeQueue.length; i++) {
    if (bakeQueue[i].priorityScore > bakeQueue[bestIdx].priorityScore) {
      bestIdx = i;
    }
  }

  const [job] = bakeQueue.splice(bestIdx, 1);
  const pack = getOrCreateOrreryBodyTexturePack(
    job.planet,
    job.moon,
    job.zone,
    job.stars,
    job.highRes
  );
  const cbs = Array.from(job.callbacks);
  job.callbacks.clear();
  for (const cb of cbs) {
    cb(pack);
  }

  if (bakeQueue.length > 0) {
    bakeTimer = setTimeout(drainBakeQueue, 20);
  }
}

/**
 * Schedules a lazy sequential texture bake for a planet or moon (`360×180` preview or
 * `720×360` / `512×256` high-res). Duplicate requests share a single job and raise its
 * `priorityScore` so zoomed/tracked bodies always bake first.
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

  if (bakeTimer === null) {
    bakeTimer = setTimeout(drainBakeQueue, 16);
  }

  const activeJob = job;
  return () => {
    activeJob.callbacks.delete(onReady);
    if (activeJob.callbacks.size === 0) {
      const idx = bakeQueue.indexOf(activeJob);
      if (idx >= 0) bakeQueue.splice(idx, 1);
    }
  };
}
