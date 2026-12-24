/**
 * Zook Astro — GPU Texture Baker for 3D Star System Orrery Planets & Moons
 *
 * Rendering layer: bakes equirectangular Surface View textures (`albedoMap` +
 * packed `dataMap`: R = bump height, G = ocean specular mask, B = lava/volcano
 * emissive) directly from `generatePlanetarySurfaceModel` (iconFastMode) with
 * an LRU GPU texture cache so planets and moons in the 3D orrery show rich,
 * exact Surface View landforms, craters, oceans, clouds, storms, and lava.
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

export interface OrreryBodyTexturePack {
  albedoMap: THREE.DataTexture;
  dataMap: THREE.DataTexture; // R = bump height, G = ocean specular mask, B = lava/volcano emissive
  hasBump: boolean;
}

const TEX_WIDTH = 360;
const TEX_HEIGHT = 180;
const MAX_CACHE_ENTRIES = 160;

const textureCache = new Map<string, OrreryBodyTexturePack>();

/** Shared 1×1 neutral texture bound before staggered texture baking completes. */
export const DUMMY_DATA_TEXTURE = (() => {
  const data = new Uint8Array([128, 128, 128, 255]);
  const tex = new THREE.DataTexture(data, 1, 1, THREE.RGBAFormat);
  tex.colorSpace = THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
})();

function clampByte(v: number): number {
  return Math.max(0, Math.min(255, Math.round(v)));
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
  stars?: RealisticStarNode[] | null
): OrreryBodyTexturePack | null {
  const key = computeSurfaceModelCacheKey(planet, moon, zone, stars);
  const hit = textureCache.get(key);
  if (!hit) return null;
  // Refresh LRU recency
  textureCache.delete(key);
  textureCache.set(key, hit);
  return hit;
}

export function getOrCreateOrreryBodyTexturePack(
  planet: RealisticPlanetBody,
  moon?: RealisticMoon | null,
  zone?: RealisticPlanetaryZone | null,
  stars?: RealisticStarNode[] | null
): OrreryBodyTexturePack {
  const key = computeSurfaceModelCacheKey(planet, moon, zone, stars);
  const existing = textureCache.get(key);
  if (existing) {
    textureCache.delete(key);
    textureCache.set(key, existing);
    return existing;
  }

  evictOldestIfNeeded();

  const model = generatePlanetarySurfaceModel(planet, moon, zone, stars, true);
  const pixelCount = TEX_WIDTH * TEX_HEIGHT;
  const albedoBuf = new Uint8Array(pixelCount * 4);
  const dataBuf = new Uint8Array(pixelCount * 4);

  const hasBump = !model.isNoSurface;
  const isMolten = model.isMoltenWorld;
  const hasLiquid = model.hasLiquid;
  const seaLvl = model.seaLevelNormalized;
  const cloudOp = model.cloudOpacity;

  for (let y = 0; y < TEX_HEIGHT; y++) {
    // flipY = true expects row 0 = bottom (south) or flipY = false?
    // evaluateSurfaceMapTexel uses y=0 as North Pole; with flipY=true WebGL flips row 0 to v=1 (North Pole).
    const rowOff = y * TEX_WIDTH;
    for (let x = 0; x < TEX_WIDTH; x++) {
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
      } else {
        const h = model.hypsometry[idx];
        const cr = model.craterGrid[idx];
        const fr = model.fractureGrid[idx];
        const bump = h + cr * 0.28 - fr * 0.38;
        const spec =
          !isMolten && hasLiquid && h < seaLvl
            ? clampByte((1 - model.cloudGrid[idx] * cloudOp) * 255)
            : 0;
        const emis =
          (isMolten && h <= seaLvl + 0.025) || model.volcanoGrid[idx] > 1.0 ? 255 : 0;

        dataBuf[pIdx] = clampByte(bump * 255);
        dataBuf[pIdx + 1] = spec;
        dataBuf[pIdx + 2] = emis;
      }
      dataBuf[pIdx + 3] = 255;
    }
  }

  // Keep NoColorSpace on raw sRGB bytes so ShaderMaterial outputs directly without double-darkening.
  const albedoMap = new THREE.DataTexture(albedoBuf, TEX_WIDTH, TEX_HEIGHT, THREE.RGBAFormat);
  albedoMap.colorSpace = THREE.NoColorSpace;
  albedoMap.flipY = true;
  albedoMap.wrapS = THREE.RepeatWrapping;
  albedoMap.wrapT = THREE.ClampToEdgeWrapping;
  albedoMap.magFilter = THREE.LinearFilter;
  albedoMap.minFilter = THREE.LinearFilter;
  albedoMap.needsUpdate = true;

  const dataMap = new THREE.DataTexture(dataBuf, TEX_WIDTH, TEX_HEIGHT, THREE.RGBAFormat);
  dataMap.colorSpace = THREE.NoColorSpace;
  dataMap.flipY = true;
  dataMap.wrapS = THREE.RepeatWrapping;
  dataMap.wrapT = THREE.ClampToEdgeWrapping;
  dataMap.magFilter = THREE.LinearFilter;
  dataMap.minFilter = THREE.LinearFilter;
  dataMap.needsUpdate = true;

  const pack: OrreryBodyTexturePack = { albedoMap, dataMap, hasBump };
  textureCache.set(key, pack);
  return pack;
}
