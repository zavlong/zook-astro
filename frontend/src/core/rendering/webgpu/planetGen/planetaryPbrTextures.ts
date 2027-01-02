/**
 * Zook Astro — Shared WebGPU Planetary PBR `texture_2d_array` Resource
 *
 * Streams 17 seamless 512×512 RGBA PBR material pairs from `/textures/pbr/`:
 *   - `albedoTex` (`rgba8unorm`, 10 mip levels): `.rgb` albedo, `.a` cavity AO
 *   - `normalTex` (`rgba8unorm`, 10 mip levels): `.rgb` tangent normal, `.a` roughness
 *
 * Neutral fallback texels populate every layer synchronously so frame 1 renders
 * cleanly with zero stall; `version` increments as real `.webp` layers arrive so
 * compute emitters automatically re-bake.
 */

export const PBR_TEX_SIZE = 512;
export const PBR_MIP_COUNT = 10; // log2(512) + 1

export const PBR_LAYER = {
  BARK_CONIFER: 0,
  BARK_BROADLEAF: 1,
  SOIL_HUMUS: 2,
  SOIL_LITTER: 3,
  ROCK_GRANITE: 4,
  ROCK_BASALT: 5,
  SAND_REGOLITH: 6,
  SNOW_CRUST: 7,
  ROCK_MARTIAN: 8,
  ROCK_SULFUR_VOLC: 9,
  ICE_GLACIAL: 10,
  ASPHALT_ROAD: 11,
  ARCH_CONCRETE: 12,
  ARCH_CURTAINWALL: 13,
  ARCH_ALLOY_METAL: 14,
  DOME_GEODESIC_GLASS: 15,
  ARCH_BIO_CHITIN: 16,
  COUNT: 17,
} as const;

export const PBR_MATERIAL_NAMES: ReadonlyArray<string> = [
  'bark_conifer',
  'bark_broadleaf',
  'soil_humus',
  'soil_litter',
  'rock_granite',
  'rock_basalt',
  'sand_regolith',
  'snow_crust',
  'rock_martian',
  'rock_sulfur_volc',
  'ice_glacial',
  'asphalt_road',
  'arch_concrete',
  'arch_curtainwall',
  'arch_alloy_metal',
  'dome_geodesic_glass',
  'arch_bio_chitin',
];

export interface PbrFallbackSpec {
  albedo: readonly [number, number, number, number];
  normal: readonly [number, number, number, number];
}

export const PBR_FALLBACK_SPECS: ReadonlyArray<PbrFallbackSpec> = [
  { albedo: [110, 96, 84, 255], normal: [128, 128, 255, 226] }, // 0 bark_conifer
  { albedo: [120, 112, 102, 255], normal: [128, 128, 255, 222] }, // 1 bark_broadleaf
  { albedo: [108, 96, 80, 255], normal: [128, 128, 255, 234] }, // 2 soil_humus
  { albedo: [112, 102, 82, 255], normal: [128, 128, 255, 232] }, // 3 soil_litter
  { albedo: [132, 132, 134, 255], normal: [128, 128, 255, 198] }, // 4 rock_granite
  { albedo: [92, 92, 96, 255], normal: [128, 128, 255, 210] }, // 5 rock_basalt
  { albedo: [148, 136, 118, 255], normal: [128, 128, 255, 222] }, // 6 sand_regolith
  { albedo: [212, 218, 224, 255], normal: [128, 128, 255, 144] }, // 7 snow_crust
  { albedo: [148, 88, 66, 255], normal: [128, 128, 255, 216] }, // 8 rock_martian
  { albedo: [146, 124, 78, 255], normal: [128, 128, 255, 218] }, // 9 rock_sulfur_volc
  { albedo: [176, 206, 228, 255], normal: [128, 128, 255, 78] }, // 10 ice_glacial
  { albedo: [64, 66, 70, 255], normal: [128, 128, 255, 214] }, // 11 asphalt_road
  { albedo: [144, 146, 148, 255], normal: [128, 128, 255, 210] }, // 12 arch_concrete
  { albedo: [104, 118, 128, 255], normal: [128, 128, 255, 68] }, // 13 arch_curtainwall
  { albedo: [142, 148, 154, 255], normal: [128, 128, 255, 92] }, // 14 arch_alloy_metal
  { albedo: [142, 178, 196, 255], normal: [128, 128, 255, 48] }, // 15 dome_geodesic_glass
  { albedo: [128, 116, 102, 255], normal: [128, 128, 255, 132] }, // 16 arch_bio_chitin
];

export interface PlanetaryPbrResources {
  bgl: GPUBindGroupLayout;
  bindGroup: GPUBindGroup;
  albedoTex: GPUTexture;
  normalTex: GPUTexture;
  sampler: GPUSampler;
  /** Increments as each async WebP layer uploads to the GPU. */
  version: number;
  readyPromise: Promise<void>;
}

/**
 * Generates a full box-filtered RGBA8 mip pyramid from `size×size` down to `1×1`.
 * When `isNormalMap` is true, RGB tangent-space vectors are re-normalized at every mip
 * level so filtered normals remain unit length.
 */
export function generateRgbaMipChain(
  baseRgba: Uint8Array,
  size: number,
  isNormalMap = false
): Uint8Array[] {
  const mips: Uint8Array[] = [baseRgba];
  let cur = baseRgba;
  let w = size;
  while (w > 1) {
    const nw = Math.max(1, w >> 1);
    const next = new Uint8Array(nw * nw * 4);
    for (let y = 0; y < nw; y++) {
      const sy = y << 1;
      for (let x = 0; x < nw; x++) {
        const sx = x << 1;
        const i00 = (sy * w + sx) * 4;
        const i10 = (sy * w + sx + 1) * 4;
        const i01 = ((sy + 1) * w + sx) * 4;
        const i11 = ((sy + 1) * w + sx + 1) * 4;
        const di = (y * nw + x) * 4;
        const a = (cur[i00 + 3] + cur[i10 + 3] + cur[i01 + 3] + cur[i11 + 3] + 2) >> 2;
        if (isNormalMap) {
          let nx = (cur[i00] + cur[i10] + cur[i01] + cur[i11]) * 0.25 / 127.5 - 1;
          let ny = (cur[i00 + 1] + cur[i10 + 1] + cur[i01 + 1] + cur[i11 + 1]) * 0.25 / 127.5 - 1;
          let nz = (cur[i00 + 2] + cur[i10 + 2] + cur[i01 + 2] + cur[i11 + 2]) * 0.25 / 127.5 - 1;
          const len = Math.hypot(nx, ny, nz);
          if (len > 1e-5) {
            nx /= len;
            ny /= len;
            nz /= len;
          } else {
            nx = 0;
            ny = 0;
            nz = 1;
          }
          next[di] = Math.max(0, Math.min(255, Math.round((nx * 0.5 + 0.5) * 255)));
          next[di + 1] = Math.max(0, Math.min(255, Math.round((ny * 0.5 + 0.5) * 255)));
          next[di + 2] = Math.max(0, Math.min(255, Math.round((nz * 0.5 + 0.5) * 255)));
        } else {
          next[di] = (cur[i00] + cur[i10] + cur[i01] + cur[i11] + 2) >> 2;
          next[di + 1] = (cur[i00 + 1] + cur[i10 + 1] + cur[i01 + 1] + cur[i11 + 1] + 2) >> 2;
          next[di + 2] = (cur[i00 + 2] + cur[i10 + 2] + cur[i01 + 2] + cur[i11 + 2] + 2) >> 2;
        }
        next[di + 3] = a;
      }
    }
    mips.push(next);
    cur = next;
    w = nw;
  }
  return mips;
}

function makeSolidLayer(rgba: readonly [number, number, number, number]): Uint8Array {
  const buf = new Uint8Array(PBR_TEX_SIZE * PBR_TEX_SIZE * 4);
  for (let i = 0; i < buf.length; i += 4) {
    buf[i] = rgba[0];
    buf[i + 1] = rgba[1];
    buf[i + 2] = rgba[2];
    buf[i + 3] = rgba[3];
  }
  return buf;
}

function uploadMipChainToLayer(
  device: GPUDevice,
  tex: GPUTexture,
  layerIdx: number,
  mips: Uint8Array[]
): void {
  let w = PBR_TEX_SIZE;
  for (let level = 0; level < mips.length && level < PBR_MIP_COUNT; level++) {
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

async function decodeWebpToRgba512(url: string): Promise<Uint8Array | null> {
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
        ? new OffscreenCanvas(PBR_TEX_SIZE, PBR_TEX_SIZE)
        : Object.assign(document.createElement('canvas'), {
            width: PBR_TEX_SIZE,
            height: PBR_TEX_SIZE,
          });
    const ctx = canvas.getContext('2d', { willReadFrequently: true }) as
      | OffscreenCanvasRenderingContext2D
      | CanvasRenderingContext2D
      | null;
    if (!ctx) {
      bitmap.close();
      return null;
    }
    ctx.drawImage(bitmap, 0, 0, PBR_TEX_SIZE, PBR_TEX_SIZE);
    bitmap.close();
    const imgData = ctx.getImageData(0, 0, PBR_TEX_SIZE, PBR_TEX_SIZE);
    return new Uint8Array(imgData.data.buffer, imgData.data.byteOffset, imgData.data.byteLength);
  } catch {
    return null;
  }
}

const pbrCache = new WeakMap<GPUDevice, PlanetaryPbrResources>();

export function getOrCreatePlanetaryPbr(device: GPUDevice): PlanetaryPbrResources {
  const existing = pbrCache.get(device);
  if (existing) return existing;

  const albedoTex = device.createTexture({
    label: 'planetaryPbrAlbedoArray512',
    size: [PBR_TEX_SIZE, PBR_TEX_SIZE, PBR_LAYER.COUNT],
    mipLevelCount: PBR_MIP_COUNT,
    format: 'rgba8unorm',
    usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
  });

  const normalTex = device.createTexture({
    label: 'planetaryPbrNormalArray512',
    size: [PBR_TEX_SIZE, PBR_TEX_SIZE, PBR_LAYER.COUNT],
    mipLevelCount: PBR_MIP_COUNT,
    format: 'rgba8unorm',
    usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
  });

  for (let i = 0; i < PBR_LAYER.COUNT; i++) {
    const spec = PBR_FALLBACK_SPECS[i];
    const fallbackAlbedo = generateRgbaMipChain(makeSolidLayer(spec.albedo), PBR_TEX_SIZE, false);
    const fallbackNormal = generateRgbaMipChain(makeSolidLayer(spec.normal), PBR_TEX_SIZE, true);
    uploadMipChainToLayer(device, albedoTex, i, fallbackAlbedo);
    uploadMipChainToLayer(device, normalTex, i, fallbackNormal);
  }

  const sampler = device.createSampler({
    label: 'planetaryPbrTrilinearSampler',
    addressModeU: 'repeat',
    addressModeV: 'repeat',
    magFilter: 'linear',
    minFilter: 'linear',
    mipmapFilter: 'linear',
    maxAnisotropy: 8,
  });

  const vis = GPUShaderStage.FRAGMENT | GPUShaderStage.COMPUTE;
  const bgl = device.createBindGroupLayout({
    label: 'planetaryPbrBGL',
    entries: [
      { binding: 0, visibility: vis, texture: { sampleType: 'float', viewDimension: '2d-array' } },
      { binding: 1, visibility: vis, texture: { sampleType: 'float', viewDimension: '2d-array' } },
      { binding: 2, visibility: vis, sampler: { type: 'filtering' } },
    ],
  });

  const bindGroup = device.createBindGroup({
    label: 'planetaryPbrBG',
    layout: bgl,
    entries: [
      { binding: 0, resource: albedoTex.createView({ dimension: '2d-array' }) },
      { binding: 1, resource: normalTex.createView({ dimension: '2d-array' }) },
      { binding: 2, resource: sampler },
    ],
  });

  const res: PlanetaryPbrResources = {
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
      PBR_MATERIAL_NAMES.map(async (name, layerIdx) => {
        const [aBytes, nBytes] = await Promise.all([
          decodeWebpToRgba512(`/textures/pbr/${name}_albedo.webp`),
          decodeWebpToRgba512(`/textures/pbr/${name}_nrm.webp`),
        ]);
        if (aBytes) {
          uploadMipChainToLayer(device, albedoTex, layerIdx, generateRgbaMipChain(aBytes, PBR_TEX_SIZE, false));
          res.version += 1;
        }
        if (nBytes) {
          uploadMipChainToLayer(device, normalTex, layerIdx, generateRgbaMipChain(nBytes, PBR_TEX_SIZE, true));
          res.version += 1;
        }
      })
    ).then(() => {
      res.version += 1;
    });
  }

  pbrCache.set(device, res);
  return res;
}
