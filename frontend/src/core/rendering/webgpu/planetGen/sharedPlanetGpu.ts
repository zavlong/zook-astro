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
import { evalPlanetaryWindCellCpu } from './planetClimateSim';
import { resolveLocalWindFromClimate } from './planetWindPhysics';
import {
  buildPlanetParamsForBody,
  classifyBiomeFromGpuSample,
  derivePlanetVisualPalette,
  type GpuPlanetPointSample,
  type PlanetVisualPalette,
} from './planetParamsBuilder';
import { acquireSharedWebGPUDevice } from '../createWebGPURenderer';
import { computeLocalPressureBar, elevationToSignedMeters } from './terrainFloatingOrigin';

const BATCH_POINT_QUERY_WGSL = `${samplePlanetWgsl}

struct BatchQueryParams {
  planet: PlanetParams,
  count: u32,
  climateBaseLayer: u32,
  hasClimate: u32,
  _pad2: u32,
};

@group(0) @binding(0) var<uniform> bq: BatchQueryParams;
@group(0) @binding(1) var<storage, read> inDirs: array<vec4<f32>>;
@group(0) @binding(2) var<storage, read_write> outSamples: array<vec4<f32>>;
@group(0) @binding(3) var climateCacheTex: texture_2d_array<f32>;
@group(0) @binding(4) var climateSampler: sampler;
@group(0) @binding(5) var windCacheTex: texture_2d_array<f32>;
@group(0) @binding(6) var<storage, read_write> outWinds: array<vec4<f32>>;

fn sampleCube66Bq(tex: texture_2d_array<f32>, samp: sampler, d_in: vec3<f32>, baseLayer: u32) -> vec4<f32> {
  let d = normalize(d_in);
  let ad = abs(d);
  var face: f32 = 4.0;
  var sc: f32 = 0.0;
  var tc: f32 = 0.0;
  var ma: f32 = 1.0;
  if (ad.x >= ad.y && ad.x >= ad.z) {
    ma = ad.x;
    if (d.x > 0.0) { face = 0.0; sc = -d.z; tc = d.y; }
    else { face = 1.0; sc = d.z; tc = d.y; }
  } else if (ad.y >= ad.x && ad.y >= ad.z) {
    ma = ad.y;
    if (d.y > 0.0) { face = 2.0; sc = d.x; tc = -d.z; }
    else { face = 3.0; sc = d.x; tc = d.z; }
  } else {
    ma = ad.z;
    if (d.z > 0.0) { face = 4.0; sc = d.x; tc = d.y; }
    else { face = 5.0; sc = -d.x; tc = d.y; }
  }
  let fuv = vec2<f32>((sc / ma) * 0.5 + 0.5, (tc / ma) * 0.5 + 0.5);
  let uv = (fuv * 64.0 + vec2<f32>(1.0)) / 66.0;
  return textureSampleLevel(tex, samp, uv, i32(baseLayer + u32(face)), 0.0);
}

fn sampleClimateCacheBq(d_in: vec3<f32>, baseLayer: u32) -> vec4<f32> {
  return sampleCube66Bq(climateCacheTex, climateSampler, d_in, baseLayer);
}

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
  if (gid.x >= bq.count) {
    return;
  }
  let dir3D = normalize(inDirs[gid.x].xyz);
  let det = samplePlanetDetailed(dir3D, bq.planet);
  var outSample = det.sample;
  if (bq.hasClimate == 1u && bq.planet.tectonicMode != 4u) {
    let simC = sampleClimateCacheBq(dir3D, bq.climateBaseLayer);
    let elev = clamp(outSample.x, 0.0, 1.0);
    let hasSea = bq.planet.seaLevel > 0.001;
    let landMask = select(1.0, smoothstep(bq.planet.seaLevel - 0.04, bq.planet.seaLevel + 0.04, elev), hasSea);
    let altNorm = select(
      elev,
      max(0.0, (elev - bq.planet.seaLevel) / max(0.01, 1.0 - bq.planet.seaLevel)) * landMask,
      hasSea
    );
    let maxElevM = select(10500.0, bq.planet.maxElevationMeters, bq.planet.maxElevationMeters > 0.0);
    let altKm = evalMacroElevationMeters(altNorm, maxElevM, hasSea) * 0.001;
    let simTempK = applyClampedLapseRate(simC.x, altKm, bq.planet);
    let localM = (fbm3D(dir3D * 9.5, bq.planet.planetSeed + 547u, 2) - 0.5) * 0.08;
    let valleyBoost = det.midRelief.z * 0.06 - det.midRelief.y * 0.03;
    let landMoist = clamp(simC.y + localM + valleyBoost, 0.02, 0.98);
    let simMoist = mix(1.0, landMoist, landMask);
    let simCloud = clamp(outSample.w * mix(0.62, 1.38, simC.w), 0.0, 1.0);
    outSample = vec4<f32>(elev, simTempK, simMoist, simCloud);
  }
  outSamples[gid.x] = outSample;
  outWinds[gid.x] = select(
    vec4<f32>(0.0, 0.0, 0.0, 1.0),
    sampleCube66Bq(windCacheTex, climateSampler, dir3D, bq.climateBaseLayer),
    bq.hasClimate == 1u && bq.planet.tectonicMode != 4u
  );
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
  areBodyRootTilesResident: (planetSeed: number, expectedLayers: readonly number[]) => boolean;
  hasBodyRootTilesCached: (planetSeed: number) => boolean;
  pinBodyRootTiles: (planetSeed: number) => boolean;
  unpinBodyRootTiles: (planetSeed: number) => void;
  tryConsumeTileBudget: (priority?: boolean) => boolean;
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
    texState.bindGroups = new Set();
  }
}

/**
 * Attaches a single shared `PlanetTileAtlas` (`RGBA16F`, `386×386`, `9` mips)
 * to a Three.js `WebGPURenderer` and exposes it as a native `THREE.DataArrayTexture`.
 */
export function getOrCreateRendererPlanetAtlas(
  renderer: unknown,
  options?: { capacity?: number }
): Promise<RendererPlanetAtlas | null> {
  if (!renderer || typeof renderer !== 'object') {
    return Promise.resolve(null);
  }
  const r = renderer as {
    backend?: { isWebGPUBackend?: boolean; device?: GPUDevice };
    dispose?: () => void;
    __zookAtlasCleanupPatched?: boolean;
  };
  const backend = r.backend;
  if (!backend?.isWebGPUBackend || !backend.device) {
    return Promise.resolve(null);
  }
  const existing = rendererAtlasMap.get(renderer);
  if (existing) return existing;

  const device = backend.device;
  const requestedCapacity = options?.capacity ?? DEFAULT_ATLAS_CAPACITY;

  const promise = (async (): Promise<RendererPlanetAtlas | null> => {
    const sharedDev = await getSharedPlanetGpuDevice();
    const usesSharedDevice = Boolean(sharedDev && sharedDev.device === device);
    const sharedAtlas = usesSharedDevice ? await getSharedPlanetAtlas() : null;
    const atlasOwnedByRenderer = !sharedAtlas;
    const atlas =
      sharedAtlas ??
      (await PlanetTileAtlas.create(device, {
        capacity: requestedCapacity,
        maxBatchSize: DEFAULT_MAX_BATCH_SIZE,
      }));
    const actualCapacity = atlas.capacity;

    const threeTexture = new THREE.DataArrayTexture(
      null,
      TILE_ALLOC_SIZE,
      TILE_ALLOC_SIZE,
      actualCapacity
    );
    threeTexture.name = 'planetTileAtlasRGBA16F';
    threeTexture.format = THREE.RGBAFormat;
    threeTexture.type = THREE.HalfFloatType;
    threeTexture.colorSpace = THREE.NoColorSpace;
    threeTexture.wrapS = THREE.ClampToEdgeWrapping;
    threeTexture.wrapT = THREE.ClampToEdgeWrapping;
    threeTexture.minFilter = THREE.LinearMipmapLinearFilter;
    threeTexture.magFilter = THREE.LinearFilter;
    threeTexture.anisotropy = 8;
    threeTexture.generateMipmaps = true;
    // Fresh DataArrayTexture starts with version === 0 so Textures.updateTexture()
    // treats our externally bound GPUTexture as current without triggering a CPU upload.

    registerExternalGpuTextureInThree(
      renderer,
      threeTexture,
      atlas.texture,
      atlas.linearSampler,
      actualCapacity
    );

    let cleanedUp = false;
    const cleanup = () => {
      if (cleanedUp) return;
      cleanedUp = true;
      rendererAtlasMap.delete(renderer);
      try {
        threeTexture.dispose();
      } catch {
        // Ignore teardown errors
      }
      if (atlasOwnedByRenderer) {
        try {
          atlas.destroy();
        } catch {
          // Ignore teardown errors
        }
      }
    };

    device.lost?.then(cleanup).catch(() => {});

    if (typeof r.dispose === 'function' && !r.__zookAtlasCleanupPatched) {
      const origDispose = r.dispose.bind(r);
      r.dispose = () => {
        cleanup();
        origDispose();
      };
      r.__zookAtlasCleanupPatched = true;
    }

    const ensureBodyRootTiles: RendererPlanetAtlas['ensureBodyRootTiles'] = (
      planet,
      moon,
      zone,
      stars,
      ensureOpts
    ) => {
      const params = buildPlanetParamsForBody(planet, moon, zone, stars);
      const palette = derivePlanetVisualPalette(planet, moon, zone, stars);
      const res = atlas.ensurePlanetRootTiles(params, {
        pin: ensureOpts?.pin ?? false,
        force: ensureOpts?.force ?? false,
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

    let lastBudgetTs = -Infinity;
    const tryConsumeTileBudget = (priority = false): boolean => {
      if (priority) return true;
      const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
      if (now - lastBudgetTs >= 12) {
        lastBudgetTs = now;
        return true;
      }
      return false;
    };

    return {
      device,
      atlas,
      threeTexture,
      ensureBodyRootTiles,
      areBodyRootTilesResident: (planetSeed, expectedLayers) =>
        atlas.arePlanetRootTilesResident(planetSeed, expectedLayers),
      hasBodyRootTilesCached: (planetSeed) => atlas.hasPlanetRootTilesCached(planetSeed),
      pinBodyRootTiles: (planetSeed) => atlas.pinPlanetRootTiles(planetSeed),
      unpinBodyRootTiles: (planetSeed) => atlas.unpinPlanetRootTiles(planetSeed),
      tryConsumeTileBudget,
    };
  })().catch((err) => {
    console.error('[Stage 3] Failed to initialize renderer PlanetTileAtlas:', err);
    rendererAtlasMap.delete(renderer);
    return null;
  });

  rendererAtlasMap.set(renderer, promise);
  return promise;
}

export interface SharedPlanetGpuDevice {
  device: GPUDevice;
  format: GPUTextureFormat;
}

export interface SharedBatchQueryContext {
  device: GPUDevice;
  format: GPUTextureFormat;
  batchPipeline: GPUComputePipeline;
  batchBindGroup: GPUBindGroup;
  batchUniformBuf: GPUBuffer;
  batchDirsBuf: GPUBuffer;
  batchOutBuf: GPUBuffer;
  batchReadBuf: GPUBuffer;
  batchWindOutBuf: GPUBuffer;
  batchWindReadBuf: GPUBuffer;
  batchHeaderBuf: ArrayBuffer;
  batchHeaderU32: Uint32Array;
  batchDirsStaging: Float32Array;
  paramsStaging: ReturnType<typeof createPlanetParamsBuffer>;
}

export interface SharedPlanetGpuContext extends SharedBatchQueryContext {
  atlas: PlanetTileAtlas;
}

let sharedDevicePromise: Promise<SharedPlanetGpuDevice | null> | null = null;
let sharedBatchQueryPromise: Promise<SharedBatchQueryContext | null> | null = null;
let sharedAtlasPromise: Promise<PlanetTileAtlas | null> | null = null;
let sharedGpuPromise: Promise<SharedPlanetGpuContext | null> | null = null;
let pointQueryChain: Promise<unknown> = Promise.resolve();
const latestCoalesceToken = new Map<string, number>();

const watchedLostDevices = new WeakSet<GPUDevice>();

/**
 * Resolves the singleton WebGPU device/format shared with `<WebGPUCanvas>` so
 * terrain/prop/compute pipelines and 3D renderers never duplicate `GPUDevice`s.
 */
export function getSharedPlanetGpuDevice(): Promise<SharedPlanetGpuDevice | null> {
  if (sharedDevicePromise) return sharedDevicePromise;
  sharedDevicePromise = (async (): Promise<SharedPlanetGpuDevice | null> => {
    const device = await acquireSharedWebGPUDevice('high-performance');
    if (!device) return null;
    if (!watchedLostDevices.has(device)) {
      watchedLostDevices.add(device);
      void device.lost?.then(() => {
        sharedDevicePromise = null;
        sharedBatchQueryPromise = null;
        sharedAtlasPromise?.then((a) => a?.destroy()).catch(() => {});
        sharedAtlasPromise = null;
        sharedGpuPromise = null;
      });
    }
    const format = navigator.gpu.getPreferredCanvasFormat();
    return { device, format };
  })().catch((err) => {
    console.error('[Stage 3] Failed to acquire shared planet WebGPU device:', err);
    sharedDevicePromise = null;
    return null;
  });
  return sharedDevicePromise;
}

function getSharedBatchQueryContext(): Promise<SharedBatchQueryContext | null> {
  if (sharedBatchQueryPromise) return sharedBatchQueryPromise;
  sharedBatchQueryPromise = (async (): Promise<SharedBatchQueryContext | null> => {
    const [dev, atlas] = await Promise.all([
      getSharedPlanetGpuDevice(),
      getSharedPlanetAtlas(),
    ]);
    if (!dev || !atlas) return null;
    const { device, format } = dev;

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
    const batchWindOutBuf = device.createBuffer({
      size: batchBytes,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC,
    });
    const batchWindReadBuf = device.createBuffer({
      size: batchBytes,
      usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST,
    });
    const batchBindGroup = device.createBindGroup({
      layout: batchPipeline.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: batchUniformBuf } },
        { binding: 1, resource: { buffer: batchDirsBuf } },
        { binding: 2, resource: { buffer: batchOutBuf } },
        { binding: 3, resource: atlas.climateSim.climateCacheView },
        { binding: 4, resource: atlas.climateSim.linearSampler },
        { binding: 5, resource: atlas.climateSim.windCacheView },
        { binding: 6, resource: { buffer: batchWindOutBuf } },
      ],
    });

    const batchHeaderBuf = new ArrayBuffer(PLANET_PARAMS_BYTE_LENGTH + 16);
    return {
      device,
      format,
      batchPipeline,
      batchBindGroup,
      batchUniformBuf,
      batchDirsBuf,
      batchOutBuf,
      batchReadBuf,
      batchWindOutBuf,
      batchWindReadBuf,
      batchHeaderBuf,
      batchHeaderU32: new Uint32Array(batchHeaderBuf),
      batchDirsStaging: new Float32Array(MAX_BATCH_POINT_COUNT * 4),
      paramsStaging: createPlanetParamsBuffer(),
    };
  })().catch((err) => {
    console.error('[Stage 3] Failed to initialize shared batch point query pipeline:', err);
    sharedBatchQueryPromise = null;
    return null;
  });
  return sharedBatchQueryPromise;
}

export function getSharedPlanetAtlas(): Promise<PlanetTileAtlas | null> {
  if (sharedAtlasPromise) return sharedAtlasPromise;
  sharedAtlasPromise = (async (): Promise<PlanetTileAtlas | null> => {
    const dev = await getSharedPlanetGpuDevice();
    if (!dev) return null;
    return PlanetTileAtlas.create(dev.device, {
      capacity: DEFAULT_ATLAS_CAPACITY,
      maxBatchSize: DEFAULT_MAX_BATCH_SIZE,
    });
  })().catch((err) => {
    console.error('[Stage 3] Failed to initialize shared PlanetTileAtlas:', err);
    sharedAtlasPromise = null;
    return null;
  });
  return sharedAtlasPromise;
}

/**
 * Returns the singleton shared WebGPU context (single `GPUDevice`, single `PlanetTileAtlas`,
 * single unified batch point-query compute pipeline) used by Modal `Surface Live` & Surface 2D `Map`.
 * Compiles `PlanetTileAtlas` and `batchPipeline` in parallel.
 */
export function getSharedPlanetGpu(): Promise<SharedPlanetGpuContext | null> {
  if (sharedGpuPromise) return sharedGpuPromise;
  sharedGpuPromise = (async (): Promise<SharedPlanetGpuContext | null> => {
    const [batchCtx, atlas] = await Promise.all([
      getSharedBatchQueryContext(),
      getSharedPlanetAtlas(),
    ]);
    if (!batchCtx || !atlas) return null;
    return { ...batchCtx, atlas };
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
 * by reusing the unified `batchPipeline` with `count = 1` (eliminates duplicate pipeline compile).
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
    const ctx = await getSharedBatchQueryContext();
    if (!ctx) return null;
    if (coalesceKey && latestCoalesceToken.get(coalesceKey) !== myToken) {
      return null;
    }

    const [dx, dy, dz] = latLonDegToDir3D(latDeg, lonDeg);
    const atlas = await getSharedPlanetAtlas();
    const clim = atlas ? atlas.climateSim.ensurePlanetClimate(params) : { baseLayer: 0, active: false };
    packPlanetParams(params, ctx.paramsStaging);
    ctx.batchHeaderU32.set(ctx.paramsStaging.u32, 0);
    ctx.batchHeaderU32[16] = 1;
    ctx.batchHeaderU32[17] = clim.baseLayer >>> 0;
    ctx.batchHeaderU32[18] = clim.active ? 1 : 0;
    ctx.batchHeaderU32[19] = 0;
    ctx.batchDirsStaging[0] = dx;
    ctx.batchDirsStaging[1] = dy;
    ctx.batchDirsStaging[2] = dz;
    ctx.batchDirsStaging[3] = 0;

    ctx.device.queue.writeBuffer(ctx.batchUniformBuf, 0, ctx.batchHeaderBuf);
    ctx.device.queue.writeBuffer(ctx.batchDirsBuf, 0, ctx.batchDirsStaging.buffer, 0, 16);
    const enc = ctx.device.createCommandEncoder();
    const pass = enc.beginComputePass();
    pass.setPipeline(ctx.batchPipeline);
    pass.setBindGroup(0, ctx.batchBindGroup);
    pass.dispatchWorkgroups(1);
    pass.end();
    enc.copyBufferToBuffer(ctx.batchOutBuf, 0, ctx.batchReadBuf, 0, 16);
    enc.copyBufferToBuffer(ctx.batchWindOutBuf, 0, ctx.batchWindReadBuf, 0, 16);
    ctx.device.queue.submit([enc.finish()]);

    await Promise.all([
      ctx.batchReadBuf.mapAsync(GPUMapMode.READ, 0, 16),
      ctx.batchWindReadBuf.mapAsync(GPUMapMode.READ, 0, 16),
    ]);
    const out = new Float32Array(ctx.batchReadBuf.getMappedRange(0, 16).slice(0));
    const windOut = new Float32Array(ctx.batchWindReadBuf.getMappedRange(0, 16).slice(0));
    ctx.batchReadBuf.unmap();
    ctx.batchWindReadBuf.unmap();

    let windE: number;
    let windN: number;
    if (clim.active && params.tectonicMode !== 4) {
      windE = windOut[0];
      windN = windOut[1];
    } else {
      const cpuCell = evalPlanetaryWindCellCpu(
        latDeg,
        params.rotationBands,
        params.rotationBands <= 0.25
      );
      windE = cpuCell.windE;
      windN = cpuCell.windN;
    }

    const raw: GpuPlanetPointSample = {
      elevation: out[0],
      temperatureK: out[1],
      moisture: out[2],
      cloudDensity: out[3],
      windE,
      windN,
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
    const windTel = resolveLocalWindFromClimate({
      windE,
      windN,
      pressureBar: localPressure,
      tempK: raw.temperatureK,
      rotationBands: params.rotationBands,
      elevationMeters,
      isOcean: cls.isOcean,
      isNoSurface: palette.isNoSurface,
      planetSeed: params.planetSeed,
    });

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
      ...windTel,
    };

    return { raw, telemetry };
  });

  pointQueryChain = job.catch(() => null);
  return job;
}

/**
 * Batch async GPU compute readback evaluating `samplePlanet(dir3D, params)` across
 * an arbitrary list of unit direction vectors. Awaits only `batchPipeline` (never `PlanetTileAtlas`).
 */
export function queryPlanetPointsBatchGpu(
  dirs: ReadonlyArray<readonly [number, number, number]>,
  params: PlanetParams
): Promise<GpuPlanetPointSample[] | null> {
  if (dirs.length === 0) return Promise.resolve([]);
  const job = pointQueryChain.then(async () => {
    const ctx = await getSharedBatchQueryContext();
    if (!ctx) return null;

    const atlas = await getSharedPlanetAtlas();
    const clim = atlas ? atlas.climateSim.ensurePlanetClimate(params) : { baseLayer: 0, active: false };
    packPlanetParams(params, ctx.paramsStaging);
    ctx.batchHeaderU32.set(ctx.paramsStaging.u32, 0);
    ctx.batchHeaderU32[17] = clim.baseLayer >>> 0;
    ctx.batchHeaderU32[18] = clim.active ? 1 : 0;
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
