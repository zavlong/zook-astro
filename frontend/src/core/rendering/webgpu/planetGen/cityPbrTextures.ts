/**
 * Zook Astro — High-Resolution 1024×1024 Architectural PBR `texture_2d_array` Resource
 *
 * Streams 10 seamless 1024×1024 RGBA architectural material pairs from `/textures/city/`:
 *   - `albedoTex` (`rgba8unorm`, 11 mip levels): `.rgb` albedo, `.a` cavity AO
 *   - `normalTex` (`rgba8unorm`, 11 mip levels): `.rgb` tangent normal, `.a` roughness
 *
 * Synchronous neutral fallbacks populate every layer before async WebP streaming completes,
 * and `sampler` uses `maxAnisotropy: 16` for crisp glazing and mullion detail at grazing angles.
 * Reuses `generateRgbaMipChain` from `planetaryPbrTextures.ts`.
 */

import { generateRgbaMipChain, type PbrFallbackSpec } from './planetaryPbrTextures';

export const CITY_PBR_TEX_SIZE = 1024;
export const CITY_PBR_MIP_COUNT = 11; // log2(1024) + 1

export const CITY_PBR_LAYER = {
  GLASS_CURTAINWALL: 0,
  ARTDECO_STONE: 1,
  BRUTALIST_CONCRETE: 2,
  RESIDENTIAL_MODERN: 3,
  SCIFI_TITANIUM: 4,
  INDUSTRIAL_STEEL: 5,
  BIO_ORGANIC: 6,
  ROOFTOP_HVAC: 7,
  GEODESIC_DOME: 8,
  PLAZA_PAVERS: 9,
  COUNT: 10,
} as const;

export const CITY_PBR_MATERIAL_NAMES: ReadonlyArray<string> = [
  'city_glass_curtainwall',
  'city_artdeco_stone',
  'city_brutalist_concrete',
  'city_residential_modern',
  'city_scifi_titanium',
  'city_industrial_steel',
  'city_bio_organic',
  'city_rooftop_hvac',
  'city_geodesic_dome',
  'city_plaza_pavers',
];

export const CITY_PBR_FALLBACK_SPECS: ReadonlyArray<PbrFallbackSpec> = [
  { albedo: [72, 92, 108, 255], normal: [128, 128, 255, 36] },    // 0 city_glass_curtainwall
  { albedo: [164, 152, 134, 255], normal: [128, 128, 255, 204] }, // 1 city_artdeco_stone
  { albedo: [124, 124, 120, 255], normal: [128, 128, 255, 218] }, // 2 city_brutalist_concrete
  { albedo: [168, 162, 152, 255], normal: [128, 128, 255, 194] }, // 3 city_residential_modern
  { albedo: [134, 140, 146, 255], normal: [128, 128, 255, 98] },  // 4 city_scifi_titanium
  { albedo: [96, 98, 102, 255], normal: [128, 128, 255, 168] },   // 5 city_industrial_steel
  { albedo: [158, 154, 142, 255], normal: [128, 128, 255, 148] }, // 6 city_bio_organic
  { albedo: [98, 100, 104, 255], normal: [128, 128, 255, 196] },  // 7 city_rooftop_hvac
  { albedo: [82, 90, 96, 255], normal: [128, 128, 255, 42] },     // 8 city_geodesic_dome
  { albedo: [118, 120, 122, 255], normal: [128, 128, 255, 184] }, // 9 city_plaza_pavers
];

export interface CityPbrResources {
  bgl: GPUBindGroupLayout;
  bindGroup: GPUBindGroup;
  albedoTex: GPUTexture;
  normalTex: GPUTexture;
  sampler: GPUSampler;
  version: number;
  readyPromise: Promise<void>;
}

function makeSolidCityLayer(rgba: readonly [number, number, number, number]): Uint8Array {
  const buf = new Uint8Array(CITY_PBR_TEX_SIZE * CITY_PBR_TEX_SIZE * 4);
  for (let i = 0; i < buf.length; i += 4) {
    buf[i] = rgba[0];
    buf[i + 1] = rgba[1];
    buf[i + 2] = rgba[2];
    buf[i + 3] = rgba[3];
  }
  return buf;
}

function uploadCityMipChain(
  device: GPUDevice,
  tex: GPUTexture,
  layerIdx: number,
  mips: Uint8Array[]
): void {
  let w = CITY_PBR_TEX_SIZE;
  for (let level = 0; level < mips.length && level < CITY_PBR_MIP_COUNT; level++) {
    const data = mips[level];
    device.queue.writeTexture(
      { texture: tex, mipLevel: level, origin: { x: 0, y: 0, z: layerIdx } },
      data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength),
      { bytesPerRow: w * 4, rowsPerImage: w },
      { width: w, height: w, depthOrArrayLayers: 1 }
    );
    w = Math.max(1, w >> 1);
  }
}

async function decodeWebpToRgba1024(url: string): Promise<Uint8Array | null> {
  try {
    const resp = await fetch(url);
    if (!resp.ok) return null;
    const blob = await resp.blob();
    const bitmap = await createImageBitmap(blob, {
      colorSpaceConversion: 'none',
      premultiplyAlpha: 'none',
    });
    const canvas =
      typeof OffscreenCanvas !== 'undefined'
        ? new OffscreenCanvas(CITY_PBR_TEX_SIZE, CITY_PBR_TEX_SIZE)
        : Object.assign(document.createElement('canvas'), {
            width: CITY_PBR_TEX_SIZE,
            height: CITY_PBR_TEX_SIZE,
          });
    const ctx = canvas.getContext('2d', { willReadFrequently: true }) as
      | OffscreenCanvasRenderingContext2D
      | CanvasRenderingContext2D
      | null;
    if (!ctx) {
      bitmap.close();
      return null;
    }
    ctx.drawImage(bitmap, 0, 0, CITY_PBR_TEX_SIZE, CITY_PBR_TEX_SIZE);
    bitmap.close();
    const imgData = ctx.getImageData(0, 0, CITY_PBR_TEX_SIZE, CITY_PBR_TEX_SIZE);
    return new Uint8Array(imgData.data.buffer, imgData.data.byteOffset, imgData.data.byteLength);
  } catch {
    return null;
  }
}

const cityPbrCache = new WeakMap<GPUDevice, CityPbrResources>();

export function getOrCreateCityPbr(device: GPUDevice): CityPbrResources {
  const existing = cityPbrCache.get(device);
  if (existing) return existing;

  const albedoTex = device.createTexture({
    label: 'cityPbrAlbedoArray1024',
    size: [CITY_PBR_TEX_SIZE, CITY_PBR_TEX_SIZE, CITY_PBR_LAYER.COUNT],
    mipLevelCount: CITY_PBR_MIP_COUNT,
    format: 'rgba8unorm',
    usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
  });

  const normalTex = device.createTexture({
    label: 'cityPbrNormalArray1024',
    size: [CITY_PBR_TEX_SIZE, CITY_PBR_TEX_SIZE, CITY_PBR_LAYER.COUNT],
    mipLevelCount: CITY_PBR_MIP_COUNT,
    format: 'rgba8unorm',
    usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
  });

  for (let i = 0; i < CITY_PBR_LAYER.COUNT; i++) {
    const spec = CITY_PBR_FALLBACK_SPECS[i];
    uploadCityMipChain(device, albedoTex, i, generateRgbaMipChain(makeSolidCityLayer(spec.albedo), CITY_PBR_TEX_SIZE, false));
    uploadCityMipChain(device, normalTex, i, generateRgbaMipChain(makeSolidCityLayer(spec.normal), CITY_PBR_TEX_SIZE, true));
  }

  const sampler = device.createSampler({
    label: 'cityPbrAniso16Sampler',
    addressModeU: 'repeat',
    addressModeV: 'repeat',
    magFilter: 'linear',
    minFilter: 'linear',
    mipmapFilter: 'linear',
    maxAnisotropy: 16,
  });

  const vis = GPUShaderStage.FRAGMENT | GPUShaderStage.COMPUTE;
  const bgl = device.createBindGroupLayout({
    label: 'cityPbrBGL',
    entries: [
      { binding: 0, visibility: vis, texture: { sampleType: 'float', viewDimension: '2d-array' } },
      { binding: 1, visibility: vis, texture: { sampleType: 'float', viewDimension: '2d-array' } },
      { binding: 2, visibility: vis, sampler: { type: 'filtering' } },
    ],
  });

  const bindGroup = device.createBindGroup({
    label: 'cityPbrBG',
    layout: bgl,
    entries: [
      { binding: 0, resource: albedoTex.createView({ dimension: '2d-array' }) },
      { binding: 1, resource: normalTex.createView({ dimension: '2d-array' }) },
      { binding: 2, resource: sampler },
    ],
  });

  const res: CityPbrResources = {
    bgl,
    bindGroup,
    albedoTex,
    normalTex,
    sampler,
    version: 0,
    readyPromise: Promise.resolve(),
  };

  if (typeof fetch !== 'undefined' && typeof createImageBitmap !== 'undefined') {
    res.readyPromise = Promise.all(
      CITY_PBR_MATERIAL_NAMES.map(async (name, layerIdx) => {
        const [aBytes, nBytes] = await Promise.all([
          decodeWebpToRgba1024(`/textures/city/${name}_albedo.webp`),
          decodeWebpToRgba1024(`/textures/city/${name}_nrm.webp`),
        ]);
        if (aBytes) {
          uploadCityMipChain(device, albedoTex, layerIdx, generateRgbaMipChain(aBytes, CITY_PBR_TEX_SIZE, false));
          res.version += 1;
        }
        if (nBytes) {
          uploadCityMipChain(device, normalTex, layerIdx, generateRgbaMipChain(nBytes, CITY_PBR_TEX_SIZE, true));
          res.version += 1;
        }
      })
    ).then(() => {
      res.version += 1;
    });
  }

  cityPbrCache.set(device, res);
  return res;
}
