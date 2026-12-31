/**
 * Zook Astro — Pre-Programmed Custom Heightmap & Albedo Texture Cache
 *
 * Allows real-world or hand-authored planets (e.g. Earth) to feed an equirectangular
 * grayscale heightmap into `PlanetTileAtlas` + `PlanetClimateSim` and an optional
 * equirectangular color/albedo texture into `tslAtlasPlanetMaterial` / fallback materials.
 *
 * All browser APIs (`fetch`, `createImageBitmap`, `document`) are guarded so
 * headless Node / Vitest tests remain completely safe.
 */

import { useEffect, useState } from 'react';
import * as THREE from 'three';
import type { PlanetCustomSurfaceMaps } from '../../../data/starSystemData';

export interface LoadedHeightmapAsset {
  url: string;
  bitmap: ImageBitmap;
  width: number;
  height: number;
}

const heightmapAssets = new Map<string, LoadedHeightmapAsset>();
const heightmapInflight = new Map<string, Promise<LoadedHeightmapAsset | null>>();
const albedoTextures = new Map<string, THREE.Texture>();
const albedoInflight = new Map<string, Promise<THREE.Texture | null>>();
const gpuHeightmapCache = new WeakMap<GPUDevice, Map<string, GPUTexture>>();

const listeners = new Set<() => void>();
let globalVersion = 0;

function notifyReady(): void {
  globalVersion += 1;
  for (const cb of listeners) {
    try {
      cb();
    } catch {
      // Ignore listener errors
    }
  }
}

export function subscribeCustomSurfaceMaps(cb: () => void): () => void {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}

function canUseBrowserLoaders(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof fetch === 'function' &&
    typeof createImageBitmap === 'function'
  );
}

async function fetchHeightmap(url: string): Promise<LoadedHeightmapAsset | null> {
  if (!canUseBrowserLoaders()) return null;
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    const blob = await res.blob();
    const bitmap = await createImageBitmap(blob, {
      colorSpaceConversion: 'none',
      premultiplyAlpha: 'none',
    });
    const asset: LoadedHeightmapAsset = {
      url,
      bitmap,
      width: bitmap.width,
      height: bitmap.height,
    };
    heightmapAssets.set(url, asset);
    notifyReady();
    return asset;
  } catch {
    return null;
  } finally {
    heightmapInflight.delete(url);
  }
}

async function fetchAlbedo(url: string): Promise<THREE.Texture | null> {
  if (!canUseBrowserLoaders()) return null;
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    const blob = await res.blob();
    const bitmap = await createImageBitmap(blob);
    const tex = new THREE.Texture(bitmap);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.flipY = true;
    tex.generateMipmaps = true;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.needsUpdate = true;
    albedoTextures.set(url, tex);
    notifyReady();
    return tex;
  } catch {
    return null;
  } finally {
    albedoInflight.delete(url);
  }
}

export function getLoadedCustomHeightmap(url?: string | null): LoadedHeightmapAsset | null {
  if (!url) return null;
  const cached = heightmapAssets.get(url);
  if (cached) return cached;
  if (canUseBrowserLoaders() && !heightmapInflight.has(url)) {
    heightmapInflight.set(url, fetchHeightmap(url));
  }
  return null;
}

export function getLoadedCustomAlbedoTexture(url?: string | null): THREE.Texture | null {
  if (!url) return null;
  const cached = albedoTextures.get(url);
  if (cached) return cached;
  if (canUseBrowserLoaders() && !albedoInflight.has(url)) {
    albedoInflight.set(url, fetchAlbedo(url));
  }
  return null;
}

export async function preloadCustomSurfaceMaps(
  maps?: PlanetCustomSurfaceMaps | null
): Promise<void> {
  if (!maps || !canUseBrowserLoaders()) return;
  const tasks: Promise<unknown>[] = [];
  if (maps.heightmapUrl && !heightmapAssets.has(maps.heightmapUrl)) {
    let p = heightmapInflight.get(maps.heightmapUrl);
    if (!p) {
      p = fetchHeightmap(maps.heightmapUrl);
      heightmapInflight.set(maps.heightmapUrl, p);
    }
    tasks.push(p);
  }
  if (maps.albedoUrl && !albedoTextures.has(maps.albedoUrl)) {
    let p = albedoInflight.get(maps.albedoUrl);
    if (!p) {
      p = fetchAlbedo(maps.albedoUrl);
      albedoInflight.set(maps.albedoUrl, p);
    }
    tasks.push(p);
  }
  if (tasks.length > 0) {
    await Promise.all(tasks);
  }
}

/**
 * Returns a cached `rgba8unorm` `GPUTexture` uploaded to `device` for `url`,
 * or `null` if the heightmap has not finished downloading/decoding yet.
 */
export function getOrCreateGpuHeightmapTexture(
  device: GPUDevice,
  url?: string | null
): GPUTexture | null {
  if (!url) return null;
  let perDevice = gpuHeightmapCache.get(device);
  if (perDevice) {
    const existing = perDevice.get(url);
    if (existing) return existing;
  }

  const asset = getLoadedCustomHeightmap(url);
  if (!asset) return null;

  const gpuTex = device.createTexture({
    label: `customHeightmap_${url}`,
    size: [asset.width, asset.height, 1],
    format: 'rgba8unorm',
    usage:
      GPUTextureUsage.TEXTURE_BINDING |
      GPUTextureUsage.COPY_DST |
      GPUTextureUsage.RENDER_ATTACHMENT,
  });

  device.queue.copyExternalImageToTexture(
    { source: asset.bitmap, flipY: false },
    { texture: gpuTex },
    [asset.width, asset.height]
  );

  if (!perDevice) {
    perDevice = new Map<string, GPUTexture>();
    gpuHeightmapCache.set(device, perDevice);
  }
  perDevice.set(url, gpuTex);
  return gpuTex;
}

/**
 * React hook that triggers eager loading of `maps` and returns a monotonic
 * version number bumping once any asset finishes decoding.
 */
export function useCustomSurfaceMapsVersion(
  maps?: PlanetCustomSurfaceMaps | null
): number {
  const [version, setVersion] = useState(globalVersion);
  const hUrl = maps?.heightmapUrl ?? '';
  const aUrl = maps?.albedoUrl ?? '';

  useEffect(() => {
    if (!hUrl && !aUrl) return;
    const unsub = subscribeCustomSurfaceMaps(() => {
      setVersion(globalVersion);
    });
    if (hUrl) getLoadedCustomHeightmap(hUrl);
    if (aUrl) getLoadedCustomAlbedoTexture(aUrl);
    setVersion(globalVersion);
    return unsub;
  }, [hUrl, aUrl]);

  return version;
}
