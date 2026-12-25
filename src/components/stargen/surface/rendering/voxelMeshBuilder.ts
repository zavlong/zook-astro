/**
 * Zook Astro — Three.js Voxel Geometry & Texture Builders
 *
 * Rendering layer: wraps pure `GeneratedVoxelSectorRaw` typed-array buffers from
 * `generation/` into `THREE.BufferGeometry`, and builds tiled biome & 2D globe textures.
 */

import * as THREE from 'three';
import type {
  GeneratedVoxelSectorRaw,
  RawForestInstanceBuffers,
  RawOuterSkirtBuffers,
  RawVoxelMeshBuffers,
  VoxelChunkData,
  VoxelChunkSummary,
} from '../data/voxelData';
import { generateOuterLowResTerrainBuffers } from '../generation/voxelSurfaceGen';
import { buildSmoothedChunkMeshBuffers } from '../generation/voxelMeshBuffers';
import { PlanetarySurfaceModel } from '../data/surfaceModelData';
import { PixelBiomePlanetContext } from '../pixelBiomeBackup';
import { RealisticPlanetBody } from '../../../../core/generation/realisticStarGen';
import { RealisticMoon } from '../../../../types/astrophysics';
import { getBiomeTextureArchetype } from '../detailedBiomeTextures';
import {
  BiomeTextureArchetype,
  loadStaticBiomeTextures,
  sampleTiledBiomeTexel,
} from '../../../../core/textures/biomeTextureAtlas';
import { sampleCityLightValue } from '../../rendering/cityLightsTextureGen';
import { buildPlanetNormalMapTexture } from '../../../../core/rendering/planetNormalMapGen';

export interface BuiltVoxelGeometry {
  geometry: THREE.BufferGeometry;
  triangleCount: number;
  vertexCount: number;
}

export interface RenderedVoxelSector {
  chunk: VoxelChunkSummary;
  solid: BuiltVoxelGeometry | null;
  liquid: BuiltVoxelGeometry | null;
  algal: BuiltVoxelGeometry | null;
  emissive: BuiltVoxelGeometry | null;
  clouds: BuiltVoxelGeometry | null;
  outerSkirt: THREE.BufferGeometry;
  forest: RawForestInstanceBuffers | null;
}

export function disposeRenderedVoxelSector(entry: RenderedVoxelSector): void {
  entry.solid?.geometry.dispose();
  entry.liquid?.geometry.dispose();
  entry.algal?.geometry.dispose();
  entry.emissive?.geometry.dispose();
  entry.clouds?.geometry.dispose();
  entry.outerSkirt.dispose();
}

export function rawMeshBuffersToGeometry(buf: RawVoxelMeshBuffers | null): BuiltVoxelGeometry | null {
  if (!buf) return null;
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(buf.positions, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(buf.normals, 3));
  geometry.setAttribute('color', new THREE.BufferAttribute(buf.colors, 3));
  geometry.setAttribute('uv', new THREE.BufferAttribute(buf.uvs, 2));
  geometry.computeBoundingSphere();
  return {
    geometry,
    triangleCount: buf.triangleCount,
    vertexCount: buf.vertexCount,
  };
}

export function rawOuterSkirtToGeometry(buf: RawOuterSkirtBuffers): THREE.BufferGeometry {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(buf.positions, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(buf.normals, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(buf.colors, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(buf.uvs, 2));
  geo.setIndex(new THREE.BufferAttribute(buf.indices, 1));
  geo.computeBoundingSphere();
  return geo;
}

export function buildRenderedVoxelSector(raw: GeneratedVoxelSectorRaw): RenderedVoxelSector {
  return {
    chunk: raw.chunkMeta,
    solid: rawMeshBuffersToGeometry(raw.solid),
    liquid: rawMeshBuffersToGeometry(raw.liquid),
    algal: rawMeshBuffersToGeometry(raw.algal ?? null),
    emissive: rawMeshBuffersToGeometry(raw.emissive),
    clouds: rawMeshBuffersToGeometry(raw.clouds),
    outerSkirt: rawOuterSkirtToGeometry(raw.outerSkirt),
    forest: raw.forest ?? null,
  };
}

export function buildSmoothedChunkMesh(
  chunk: VoxelChunkData,
  targetGroup: 'solid' | 'liquid' | 'emissive' | 'clouds' | 'algal',
  options: { smoothPasses?: number; uvScale?: number } = {}
): BuiltVoxelGeometry | null {
  return rawMeshBuffersToGeometry(buildSmoothedChunkMeshBuffers(chunk, targetGroup, options));
}

export function generateOuterLowResTerrainGeometry(
  chunk: VoxelChunkSummary,
  surfaceModel: PlanetarySurfaceModel,
  pixelBuffer: { width: number; height: number; pixels: Uint8ClampedArray },
  planetCtx: PixelBiomePlanetContext,
  planet: RealisticPlanetBody,
  moon: RealisticMoon | null | undefined
): THREE.BufferGeometry {
  return rawOuterSkirtToGeometry(
    generateOuterLowResTerrainBuffers(chunk, surfaceModel, pixelBuffer, planetCtx, planet, moon)
  );
}

/**
 * Generates tiled Three.js `detailMap`, `bumpMap`, and `waterBumpMap` DataTextures.
 */
export function buildBiomeThreeTextures(
  surfaceModel: PlanetarySurfaceModel,
  dominantBiomeId: number
): {
  detailMap: THREE.DataTexture;
  bumpMap: THREE.DataTexture;
  waterBumpMap: THREE.DataTexture;
  archetype: BiomeTextureArchetype;
} {
  loadStaticBiomeTextures();
  const archetype = getBiomeTextureArchetype(dominantBiomeId, surfaceModel);
  const size = 256;
  const detailData = new Uint8Array(size * size * 4);
  const bumpData = new Uint8Array(size * size * 4);
  const waterData = new Uint8Array(size * size * 4);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const sample = sampleTiledBiomeTexel(archetype, u, v);
      const idx = (y * size + x) * 4;

      const lumNorm = (sample.lum - 128) * 0.4 + (sample.ao - 200) * 0.2;
      const detailByte = Math.max(145, Math.min(255, Math.round(228 + lumNorm)));
      detailData[idx] = detailByte;
      detailData[idx + 1] = detailByte;
      detailData[idx + 2] = detailByte;
      detailData[idx + 3] = 255;

      const hByte = Math.max(0, Math.min(255, Math.round(sample.height)));
      bumpData[idx] = hByte;
      bumpData[idx + 1] = hByte;
      bumpData[idx + 2] = hByte;
      bumpData[idx + 3] = 255;

      const wave =
        Math.sin(u * Math.PI * 10 + Math.cos(v * Math.PI * 6) * 1.4) * 0.5 +
        Math.cos(v * Math.PI * 12 - u * Math.PI * 4) * 0.5;
      const wByte = Math.max(0, Math.min(255, Math.round(128 + wave * 60)));
      waterData[idx] = wByte;
      waterData[idx + 1] = wByte;
      waterData[idx + 2] = wByte;
      waterData[idx + 3] = 255;
    }
  }

  const configureTex = (tex: THREE.DataTexture) => {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.magFilter = THREE.LinearFilter;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.generateMipmaps = true;
    tex.needsUpdate = true;
    return tex;
  };

  return {
    detailMap: configureTex(new THREE.DataTexture(detailData, size, size, THREE.RGBAFormat)),
    bumpMap: configureTex(new THREE.DataTexture(bumpData, size, size, THREE.RGBAFormat)),
    waterBumpMap: configureTex(new THREE.DataTexture(waterData, size, size, THREE.RGBAFormat)),
    archetype,
  };
}

/**
 * Builds a 2D equirectangular Three.js `surfaceMap`, `bumpMap`, and `cloudMap` for the 3D Globe
 * directly from `pixelBuffer` and `PlanetarySurfaceModel`.
 */
export function build2DGlobeTextures(
  surfaceModel: PlanetarySurfaceModel,
  pixelBuffer: { width: number; height: number; pixels: Uint8ClampedArray },
  includeCityLights = false
): {
  surfaceMap: THREE.DataTexture;
  bumpMap: THREE.DataTexture;
  normalMap: THREE.DataTexture;
  cloudMap: THREE.DataTexture;
  cityLightsMap: THREE.DataTexture | null;
} {
  const w = pixelBuffer.width;
  const h = pixelBuffer.height;
  const flippedSurface = new Uint8Array(w * h * 4);
  const bumpData = new Uint8Array(360 * 180 * 4);
  const cloudData = new Uint8Array(360 * 180 * 4);
  const cityData = includeCityLights && !surfaceModel.isNoSurface
    ? new Uint8Array(360 * 180 * 4)
    : null;

  for (let y = 0; y < h; y++) {
    const srcY = h - 1 - y;
    for (let x = 0; x < w; x++) {
      const srcIdx = (srcY * w + x) * 4;
      const dstIdx = (y * w + x) * 4;
      flippedSurface[dstIdx] = pixelBuffer.pixels[srcIdx];
      flippedSurface[dstIdx + 1] = pixelBuffer.pixels[srcIdx + 1];
      flippedSurface[dstIdx + 2] = pixelBuffer.pixels[srcIdx + 2];
      flippedSurface[dstIdx + 3] = 255;
    }
  }

  const [cr, cg, cb] = surfaceModel.atmospherePalette.cloudRgb;
  for (let y = 0; y < 180; y++) {
    const srcY = 179 - y;
    const latRad = (0.5 - srcY / 180) * Math.PI;
    for (let x = 0; x < 360; x++) {
      const sIdx = srcY * 360 + x;
      const dIdx = (y * 360 + x) * 4;
      const hy = surfaceModel.hypsometry[sIdx];
      const hByte = Math.max(0, Math.min(255, Math.round(hy * 255)));
      bumpData[dIdx] = hByte;
      bumpData[dIdx + 1] = hByte;
      bumpData[dIdx + 2] = hByte;
      bumpData[dIdx + 3] = 255;

      const clVal = surfaceModel.cloudGrid[sIdx] * surfaceModel.cloudOpacity;
      const cAlpha = Math.max(0, Math.min(255, Math.round(clVal * 255)));
      cloudData[dIdx] = cr;
      cloudData[dIdx + 1] = cg;
      cloudData[dIdx + 2] = cb;
      cloudData[dIdx + 3] = cAlpha;

      if (cityData) {
        const lonRad = (x / 360) * Math.PI * 2 - Math.PI;
        const bId = surfaceModel.biomeGrid[sIdx];
        const isGlacialIce = bId === 8 || bId === 13;
        const city = sampleCityLightValue(
          lonRad,
          latRad,
          hy,
          surfaceModel.seaLevelNormalized,
          surfaceModel.hasLiquid,
          surfaceModel.isMoltenWorld,
          clVal,
          surfaceModel.seed,
          surfaceModel.isInvertedInsolation,
          isGlacialIce
        );
        const cityByte = Math.max(0, Math.min(255, Math.round(city * 255)));
        cityData[dIdx] = cityByte;
        cityData[dIdx + 1] = cityByte;
        cityData[dIdx + 2] = cityByte;
        cityData[dIdx + 3] = 255;
      }
    }
  }

  const makeTex = (data: Uint8Array, tw: number, th: number, srgb = false) => {
    const tex = new THREE.DataTexture(data, tw, th, THREE.RGBAFormat);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.magFilter = THREE.LinearFilter;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.generateMipmaps = true;
    if (srgb) tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    return tex;
  };

  return {
    surfaceMap: makeTex(flippedSurface, w, h, true),
    bumpMap: makeTex(bumpData, 360, 180),
    normalMap: buildPlanetNormalMapTexture(surfaceModel, 720, 360, 3.2),
    cloudMap: makeTex(cloudData, 360, 180, true),
    cityLightsMap: cityData ? makeTex(cityData, 360, 180, false) : null,
  };
}
