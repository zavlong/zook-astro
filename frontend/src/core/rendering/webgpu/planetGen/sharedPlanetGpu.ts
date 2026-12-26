/**
 * Zook Astro — Stage 3 Shared GPU Atlas Bridge & 1-Thread Async Point Sampler
 *
 * Provides:
 * 1. `getOrCreateRendererPlanetAtlas(renderer)`: binds a single `PlanetTileAtlas`
 *    (`rgba16float`, `130×130×192`, `8` mips) directly into a Three.js `WebGPURenderer`
 *    via `THREE.DataArrayTexture` so Orrery & SurfaceGlobe3D sample it natively with
 *    zero CPU readback or duplicate VRAM.
 * 2. `getSharedPlanetGpu()`: singleton raw `GPUDevice` + `PlanetTileAtlas` +
 *    1-thread `samplePlanet()` point-readback pipeline shared by Modal `Surface Live`
 *    and Surface Explorer `Map` view.
 * 3. `queryPlanetPointGpu(...)`: 1-thread (16-byte) async GPU compute readback for
 *    landing-site telemetry with zero duplicate TypeScript noise.
 */

import * as THREE from 'three';
import type {
  RealisticPlanetBody,
  RealisticPlanetaryZone,
} from '../../../../core/data/starSystemData';
import type { RealisticMoon, RealisticStarNode } from '../../../../types/astrophysics';
import type { SurfacePointTelemetry } from '../../../../components/stargen/surface/data/surfaceModelData';
import samplePlanetWgsl from './samplePlanet.wgsl?raw';
import {
  PLANET_PARAMS_BYTE_LENGTH,
  createPlanetParamsBuffer,
  packPlanetParams,
  type PlanetParams,
} from './planetParams';
import {
  DEFAULT_ATLAS_CAPACITY,
  DEFAULT_MAX_BATCH_SIZE,
  TILE_ALLOC_SIZE,
  TILE_MIP_LEVEL_COUNT,
} from './tileAtlasAllocator';
import { PlanetTileAtlas } from './planetTileAtlas';
import {
  buildPlanetParamsForBody,
  classifyBiomeFromGpuSample,
  derivePlanetVisualPalette,
  type GpuPlanetPointSample,
  type PlanetVisualPalette,
} from './planetParamsBuilder';
import { computeLocalPressureBar, elevationToSignedMeters } from './terrainFloatingOrigin';

const POINT_QUERY_WGSL = `${samplePlanetWgsl}

struct PointQueryParams {
  planet: PlanetParams,
  dir: vec4<f32>,
};

@group(0) @binding(0) var<uniform> q: PointQueryParams;
@group(0) @binding(1) var<storage, read_write> outSample: array<vec4<f32>, 1>;

@compute @workgroup_size(1)
fn main() {
  outSample[0] = samplePlanet(q.dir.xyz, q.planet);
}
`;

const BATCH_POINT_QUERY_WGSL = `${samplePlanetWgsl}

struct BatchQueryParams {
  planet: PlanetParams,
  count: u32,
  _pad0: u32,
  _pad1: u32,
  _pad2: u32,
};

@group(0) @binding(0) var<uniform> bq: BatchQueryParams;
@group(0) @binding(1) var<storage, read> inDirs: array<vec4<f32>>;
@group(0) @binding(2) var<storage, read_write> outSamples: array<vec4<f32>>;

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
  if (gid.x >= bq.count) {
    return;
  }
  outSamples[gid.x] = samplePlanet(inDirs[gid.x].xyz, bq.planet);
}
`;

const MAX_BATCH_POINT_COUNT = 4096;

export interface EnsuredBodyAtlasResult {
  layers: [number, number, number, number, number, number];
  params: PlanetParams;
  palette: PlanetVisualPalette;
  submittedJobs: number;
  cacheHits: number;
}

export interface RendererPlanetAtlas {
  device: GPUDevice;
  atlas: PlanetTileAtlas;
  threeTexture: THREE.DataArrayTexture;
  ensureBodyRootTiles: (
    planet: RealisticPlanetBody,
    moon?: RealisticMoon | null,
    zone?: RealisticPlanetaryZone | null,
    stars?: RealisticStarNode[] | null,
    options?: { pin?: boolean; force?: boolean }
  ) => EnsuredBodyAtlasResult;
}

const rendererAtlasMap = new WeakMap<object, Promise<RendererPlanetAtlas | null>>();

function registerExternalGpuTextureInThree(
  renderer: unknown,
  threeTexture: THREE.DataArrayTexture,
  gpuTexture: GPUTexture,
  gpuSampler: GPUSampler,
  capacity: number
): void {
  const r = renderer as {
    backend?: {
      get: (obj: object) => Record<string, unknown>;
      device?: GPUDevice;
    };
    _textures?: {
      get: (obj: object) => Record<string, unknown>;
    };
  };
  if (!r.backend) return;

  const textureDescriptorGPU: GPUTextureDescriptor = {
    label: 'planetTileAtlasRGBA16F',
    size: {
      width: TILE_ALLOC_SIZE,
      height: TILE_ALLOC_SIZE,
      depthOrArrayLayers: capacity,
    },
    mipLevelCount: TILE_MIP_LEVEL_COUNT,
    sampleCount: 1,
    dimension: '2d',
    format: 'rgba16float',
    usage:
      GPUTextureUsage.TEXTURE_BINDING |
      GPUTextureUsage.STORAGE_BINDING |
      GPUTextureUsage.COPY_SRC,
  };

  const backendData = r.backend.get(threeTexture);
  backendData.initialized = true;
  backendData.texture = gpuTexture;
  backendData.sampler = gpuSampler;
  backendData.format = 'rgba16float';
  backendData.version = threeTexture.version;
  backendData.textureDescriptorGPU = textureDescriptorGPU;
  backendData.isDefaultTexture = false;

  if (r._textures) {
    const texState = r._textures.get(threeTexture);
    texState.initialized = true;
    texState.version = threeTexture.version;
    texState.generation = threeTexture.version;
    texState.isDefaultTexture = false;
  }
}

/**
 * Attaches a single shared `PlanetTileAtlas` (`RGBA16F`, `130×130×192`, `8` mips)
 * to a Three.js `WebGPURenderer` and exposes it as a native `THREE.DataArrayTexture`.
 */
export function getOrCreateRendererPlanetAtlas(
  renderer: unknown
): Promise<RendererPlanetAtlas | null> {
  if (!renderer || typeof renderer !== 'object') {
    return Promise.resolve(null);
  }
  const existing = rendererAtlasMap.get(renderer);
  if (existing) return existing;

  const promise = (async (): Promise<RendererPlanetAtlas | null> => {
    const r = renderer as {
      backend?: { isWebGPUBackend?: boolean; device?: GPUDevice };
    };
    const backend = r.backend;
    if (!backend?.isWebGPUBackend || !backend.device) {
      return null;
    }

    const device = backend.device;
    const capacity = DEFAULT_ATLAS_CAPACITY;
    const atlas = await PlanetTileAtlas.create(device, {
      capacity,
      maxBatchSize: DEFAULT_MAX_BATCH_SIZE,
    });

    const threeTexture = new THREE.DataArrayTexture(
      null,
      TILE_ALLOC_SIZE,
      TILE_ALLOC_SIZE,
      capacity
    );
    threeTexture.name = 'planetTileAtlasRGBA16F';
    threeTexture.format = THREE.RGBAFormat;
    threeTexture.type = THREE.HalfFloatType;
    threeTexture.colorSpace = THREE.NoColorSpace;
    threeTexture.wrapS = THREE.ClampToEdgeWrapping;
    threeTexture.wrapT = THREE.ClampToEdgeWrapping;
    threeTexture.minFilter = THREE.LinearMipmapLinearFilter;
    threeTexture.magFilter = THREE.LinearFilter;
    threeTexture.generateMipmaps = true;
    // Leave version at 0 so Textures.updateTexture() treats our externally bound GPUTexture as current.
    threeTexture.version = 0;

    registerExternalGpuTextureInThree(
      renderer,
      threeTexture,
      atlas.texture,
      atlas.linearSampler,
      capacity
    );

    const ensureBodyRootTiles: RendererPlanetAtlas['ensureBodyRootTiles'] = (
      planet,
      moon,
      zone,
      stars,
      options
    ) => {
      const params = buildPlanetParamsForBody(planet, moon, zone, stars);
      const palette = derivePlanetVisualPalette(planet, moon, zone, stars);
      const res = atlas.ensurePlanetRootTiles(params, {
        pin: options?.pin ?? false,
        force: options?.force ?? false,
      });
      const layers: [number, number, number, number, number, number] = [
        res.layers[0] ?? 0,
        res.layers[1] ?? 0,
        res.layers[2] ?? 0,
        res.layers[3] ?? 0,
        res.layers[4] ?? 0,
        res.layers[5] ?? 0,
      ];
      return {
        layers,
        params,
        palette,
        submittedJobs: res.submittedJobs,
        cacheHits: res.cacheHits,
      };
    };

    return { device, atlas, threeTexture, ensureBodyRootTiles };
  })().catch((err) => {
    console.error('[Stage 3] Failed to initialize renderer PlanetTileAtlas:', err);
    rendererAtlasMap.delete(renderer);
    return null;
  });

  rendererAtlasMap.set(renderer, promise);
  return promise;
}

export interface SharedPlanetGpuContext {
  device: GPUDevice;
  format: GPUTextureFormat;
  atlas: PlanetTileAtlas;
  pointPipeline: GPUComputePipeline;
  pointBindGroup: GPUBindGroup;
  pointUniformBuf: GPUBuffer;
  pointOutBuf: GPUBuffer;
  pointReadBuf: GPUBuffer;
  batchPipeline: GPUComputePipeline;
  batchBindGroup: GPUBindGroup;
  batchUniformBuf: GPUBuffer;
  batchDirsBuf: GPUBuffer;
  batchOutBuf: GPUBuffer;
  batchReadBuf: GPUBuffer;
  stagingQueryBuf: ArrayBuffer;
  stagingQueryF32: Float32Array;
  stagingQueryU32: Uint32Array;
  batchHeaderBuf: ArrayBuffer;
  batchHeaderU32: Uint32Array;
  batchDirsStaging: Float32Array;
  paramsStaging: ReturnType<typeof createPlanetParamsBuffer>;
}

let sharedGpuPromise: Promise<SharedPlanetGpuContext | null> | null = null;
let pointQueryChain: Promise<unknown> = Promise.resolve();
const latestCoalesceToken = new Map<string, number>();

/**
 * Returns the singleton shared WebGPU context (single `GPUDevice`, single `PlanetTileAtlas`,
 * single 1-thread point-query compute pipeline) used by Modal `Surface Live` & Surface 2D `Map`.
 */
export function getSharedPlanetGpu(): Promise<SharedPlanetGpuContext | null> {
  if (sharedGpuPromise) return sharedGpuPromise;
  sharedGpuPromise = (async (): Promise<SharedPlanetGpuContext | null> => {
    if (typeof navigator === 'undefined' || !navigator.gpu) return null;
    const adapter = await navigator.gpu.requestAdapter();
    if (!adapter) return null;
    const device = await adapter.requestDevice();
    const format = navigator.gpu.getPreferredCanvasFormat();
    const atlas = await PlanetTileAtlas.create(device, {
      capacity: DEFAULT_ATLAS_CAPACITY,
      maxBatchSize: DEFAULT_MAX_BATCH_SIZE,
    });

    const pointModule = device.createShaderModule({
      label: 'planetPointQueryModule',
      code: POINT_QUERY_WGSL,
    });
    const info = await pointModule.getCompilationInfo();
    const errors = info.messages.filter((m) => m.type === 'error');
    if (errors.length > 0) {
      throw new Error(
        `planetPointQuery WGSL failed:\n${errors.map((m) => `L${m.lineNum}:${m.linePos} ${m.message}`).join('\n')}`
      );
    }
    const pointPipeline = await device.createComputePipelineAsync({
      label: 'planetPointQueryPipeline',
      layout: 'auto',
      compute: { module: pointModule, entryPoint: 'main' },
    });

    const pointUniformBuf = device.createBuffer({
      size: PLANET_PARAMS_BYTE_LENGTH + 16, // 80 bytes
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });
    const pointOutBuf = device.createBuffer({
      size: 16,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC,
    });
    const pointReadBuf = device.createBuffer({
      size: 16,
      usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST,
    });

    const pointBindGroup = device.createBindGroup({
      layout: pointPipeline.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: pointUniformBuf } },
        { binding: 1, resource: { buffer: pointOutBuf } },
      ],
    });

    const batchModule = device.createShaderModule({
      label: 'planetBatchPointQueryModule',
      code: BATCH_POINT_QUERY_WGSL,
    });
    const batchInfo = await batchModule.getCompilationInfo();
    const batchErrors = batchInfo.messages.filter((m) => m.type === 'error');
    if (batchErrors.length > 0) {
      throw new Error(
        `planetBatchPointQuery WGSL failed:\n${batchErrors.map((m) => `L${m.lineNum}:${m.linePos} ${m.message}`).join('\n')}`
      );
    }
    const batchPipeline = await device.createComputePipelineAsync({
      label: 'planetBatchPointQueryPipeline',
      layout: 'auto',
      compute: { module: batchModule, entryPoint: 'main' },
    });

    const batchBytes = MAX_BATCH_POINT_COUNT * 16;
    const batchUniformBuf = device.createBuffer({
      size: PLANET_PARAMS_BYTE_LENGTH + 16, // 80 bytes
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });
    const batchDirsBuf = device.createBuffer({
      size: batchBytes,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    });
    const batchOutBuf = device.createBuffer({
      size: batchBytes,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC,
    });
    const batchReadBuf = device.createBuffer({
      size: batchBytes,
      usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST,
    });
    const batchBindGroup = device.createBindGroup({
      layout: batchPipeline.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: batchUniformBuf } },
        { binding: 1, resource: { buffer: batchDirsBuf } },
        { binding: 2, resource: { buffer: batchOutBuf } },
      ],
    });

    const stagingQueryBuf = new ArrayBuffer(PLANET_PARAMS_BYTE_LENGTH + 16);
    const batchHeaderBuf = new ArrayBuffer(PLANET_PARAMS_BYTE_LENGTH + 16);
    return {
      device,
      format,
      atlas,
      pointPipeline,
      pointBindGroup,
      pointUniformBuf,
      pointOutBuf,
      pointReadBuf,
      batchPipeline,
      batchBindGroup,
      batchUniformBuf,
      batchDirsBuf,
      batchOutBuf,
      batchReadBuf,
      stagingQueryBuf,
      stagingQueryF32: new Float32Array(stagingQueryBuf),
      stagingQueryU32: new Uint32Array(stagingQueryBuf),
      batchHeaderBuf,
      batchHeaderU32: new Uint32Array(batchHeaderBuf),
      batchDirsStaging: new Float32Array(MAX_BATCH_POINT_COUNT * 4),
      paramsStaging: createPlanetParamsBuffer(),
    };
  })().catch((err) => {
    console.error('[Stage 3] Failed to initialize shared planet WebGPU context:', err);
    sharedGpuPromise = null;
    return null;
  });

  return sharedGpuPromise;
}

export function latLonDegToDir3D(latDeg: number, lonDeg: number): [number, number, number] {
  const latRad = (latDeg * Math.PI) / 180;
  const lonRad = (lonDeg * Math.PI) / 180;
  const cosLat = Math.cos(latRad);
  return [cosLat * Math.sin(lonRad), Math.sin(latRad), cosLat * Math.cos(lonRad)];
}

/**
 * 1-thread async GPU compute readback (16 bytes) evaluating `samplePlanet(dir3D, params)`
 * directly on the GPU. Serialized so rapid hovers never double-map the staging buffer.
 */
export function queryPlanetPointGpu(
  latDeg: number,
  lonDeg: number,
  params: PlanetParams,
  palette: PlanetVisualPalette,
  planet: RealisticPlanetBody,
  moon?: RealisticMoon | null,
  coalesceKey?: string
): Promise<{ raw: GpuPlanetPointSample; telemetry: SurfacePointTelemetry } | null> {
  const myToken = coalesceKey ? (latestCoalesceToken.get(coalesceKey) ?? 0) + 1 : 0;
  if (coalesceKey) {
    latestCoalesceToken.set(coalesceKey, myToken);
  }
  const job = pointQueryChain.then(async () => {
    if (coalesceKey && latestCoalesceToken.get(coalesceKey) !== myToken) {
      return null;
    }
    const ctx = await getSharedPlanetGpu();
    if (!ctx) return null;
    if (coalesceKey && latestCoalesceToken.get(coalesceKey) !== myToken) {
      return null;
    }

    const [dx, dy, dz] = latLonDegToDir3D(latDeg, lonDeg);
    packPlanetParams(params, ctx.paramsStaging);
    ctx.stagingQueryU32.set(ctx.paramsStaging.u32, 0);
    ctx.stagingQueryF32[16] = dx;
    ctx.stagingQueryF32[17] = dy;
    ctx.stagingQueryF32[18] = dz;
    ctx.stagingQueryF32[19] = 0;

    ctx.device.queue.writeBuffer(ctx.pointUniformBuf, 0, ctx.stagingQueryBuf);
    const enc = ctx.device.createCommandEncoder();
    const pass = enc.beginComputePass();
    pass.setPipeline(ctx.pointPipeline);
    pass.setBindGroup(0, ctx.pointBindGroup);
    pass.dispatchWorkgroups(1);
    pass.end();
    enc.copyBufferToBuffer(ctx.pointOutBuf, 0, ctx.pointReadBuf, 0, 16);
    ctx.device.queue.submit([enc.finish()]);

    await ctx.pointReadBuf.mapAsync(GPUMapMode.READ);
    const out = new Float32Array(ctx.pointReadBuf.getMappedRange().slice(0));
    ctx.pointReadBuf.unmap();

    const raw: GpuPlanetPointSample = {
      elevation: out[0],
      temperatureK: out[1],
      moisture: out[2],
      cloudDensity: out[3],
    };

    const cls = classifyBiomeFromGpuSample(raw, params, palette);
    const activeBody = moon || planet;
    const elevationMeters = Math.round(
      elevationToSignedMeters(
        raw.elevation,
        params.seaLevel,
        palette.hasLiquid,
        palette.isNoSurface,
        params.maxElevationMeters
      )
    );
    const elevationKm = +(elevationMeters / 1000).toFixed(2);
    const basePressure = activeBody.pressureBar ?? 0;
    const localPressure = Number(
      computeLocalPressureBar(
        basePressure,
        elevationMeters,
        activeBody.gravityG || 1,
        palette.hasLiquid
      ).toFixed(3)
    );

    const telemetry: SurfacePointTelemetry = {
      lat: latDeg,
      lon: lonDeg,
      elevationKm,
      elevationMeters,
      temperatureK: Math.round(raw.temperatureK),
      temperatureC: Math.round(raw.temperatureK - 273.15),
      pressureBar: localPressure,
      biome: cls.biome,
      biomeColor: cls.biomeColor,
      isOcean: cls.isOcean,
      featureName: cls.featureName,
      cloudDensity: raw.cloudDensity,
    };

    return { raw, telemetry };
  });

  pointQueryChain = job.catch(() => null);
  return job;
}

/**
 * Batch async GPU compute readback evaluating `samplePlanet(dir3D, params)` across
 * an arbitrary list of unit direction vectors (chunked to 256 vectors per dispatch).
 */
export function queryPlanetPointsBatchGpu(
  dirs: ReadonlyArray<readonly [number, number, number]>,
  params: PlanetParams
): Promise<GpuPlanetPointSample[] | null> {
  if (dirs.length === 0) return Promise.resolve([]);
  const job = pointQueryChain.then(async () => {
    const ctx = await getSharedPlanetGpu();
    if (!ctx) return null;

    packPlanetParams(params, ctx.paramsStaging);
    ctx.batchHeaderU32.set(ctx.paramsStaging.u32, 0);
    ctx.batchHeaderU32[17] = 0;
    ctx.batchHeaderU32[18] = 0;
    ctx.batchHeaderU32[19] = 0;

    const results: GpuPlanetPointSample[] = new Array(dirs.length);
    for (let offset = 0; offset < dirs.length; offset += MAX_BATCH_POINT_COUNT) {
      const count = Math.min(MAX_BATCH_POINT_COUNT, dirs.length - offset);
      ctx.batchHeaderU32[16] = count >>> 0;
      for (let i = 0; i < count; i++) {
        const d = dirs[offset + i];
        ctx.batchDirsStaging[i * 4 + 0] = d[0];
        ctx.batchDirsStaging[i * 4 + 1] = d[1];
        ctx.batchDirsStaging[i * 4 + 2] = d[2];
        ctx.batchDirsStaging[i * 4 + 3] = 0;
      }

      ctx.device.queue.writeBuffer(ctx.batchUniformBuf, 0, ctx.batchHeaderBuf);
      ctx.device.queue.writeBuffer(
        ctx.batchDirsBuf,
        0,
        ctx.batchDirsStaging.buffer,
        0,
        count * 16
      );

      const byteLen = count * 16;
      const enc = ctx.device.createCommandEncoder();
      const pass = enc.beginComputePass();
      pass.setPipeline(ctx.batchPipeline);
      pass.setBindGroup(0, ctx.batchBindGroup);
      pass.dispatchWorkgroups(Math.ceil(count / 64));
      pass.end();
      enc.copyBufferToBuffer(ctx.batchOutBuf, 0, ctx.batchReadBuf, 0, byteLen);
      ctx.device.queue.submit([enc.finish()]);

      await ctx.batchReadBuf.mapAsync(GPUMapMode.READ, 0, byteLen);
      const out = new Float32Array(ctx.batchReadBuf.getMappedRange(0, byteLen).slice(0));
      ctx.batchReadBuf.unmap();

      for (let i = 0; i < count; i++) {
        results[offset + i] = {
          elevation: out[i * 4 + 0],
          temperatureK: out[i * 4 + 1],
          moisture: out[i * 4 + 2],
          cloudDensity: out[i * 4 + 3],
        };
      }
    }
    return results;
  });

  pointQueryChain = job.catch(() => null);
  return job;
}
