/**
 * Zook Astro — Stage 2 Live WebGPU Tile Atlas Verification Dispatch
 *
 * Verifies on a real `GPUDevice`:
 * 1. Zero WebGPU validation errors (`pushErrorScope('validation')`).
 * 2. Batch generation of all 6 root cube-sphere faces into `RGBA16F` `texture_2d_array`
 *    + LRU cache hit on repeat request (`cacheHits === 6, submittedJobs === 0`).
 * 3. Seam-free hardware linear filtering across adjacent cube-face edges using the
 *    1-texel gutter (`+X` right vs `-Z` left, `+Z` top vs `+Y` bottom).
 * 4. All 8 mip levels (`130 -> 65 -> 32 -> 16 -> 8 -> 4 -> 2 -> 1`) populated,
 *    bounded, energy-conserving, and strictly variance-reducing (`mip5 < mip0`).
 * 5. Continuous non-constant elevation/temperature/moisture/cloud gradients across all 6 faces.
 */

import { EARTH_LIKE_PLANET_PARAMS, type PlanetParams } from './planetParams';
import { PlanetTileAtlas } from './planetTileAtlas';
import { CUBE_FACE_COUNT, TILE_MIP_LEVEL_COUNT } from './tileAtlasAllocator';

const ATLAS_PROBE_WGSL = `
struct ProbeReq {
  uv: vec2<f32>,
  layer: u32,
  mip: f32,
};

@group(0) @binding(0) var atlasTex: texture_2d_array<f32>;
@group(0) @binding(1) var atlasSampler: sampler;
@group(0) @binding(2) var<storage, read> probes: array<ProbeReq>;
@group(0) @binding(3) var<storage, read_write> results: array<vec4<f32>>;

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
  let idx = gid.x;
  if (idx >= arrayLength(&probes)) {
    return;
  }
  let req = probes[idx];
  let atlasUV = (req.uv * 128.0 + vec2<f32>(1.0)) / 130.0;
  results[idx] = textureSampleLevel(atlasTex, atlasSampler, atlasUV, i32(req.layer), req.mip);
}
`;

export interface ChannelStats {
  min: number;
  max: number;
  mean: number;
}

export interface TileAtlasGpuVerificationResult {
  ok: boolean;
  validationErrors: string[];
  lruCacheHitCheck: boolean;
  mip0SubmittedJobs: number;
  repeatCacheHits: number;
  allSamplesFiniteAndBounded: boolean;
  seamXPosToZNeg: {
    maxElevDelta: number;
    maxTempDelta: number;
    maxMoistDelta: number;
    maxCloudDelta: number;
  };
  seamZPosToYPos: {
    maxElevDelta: number;
    maxTempDelta: number;
    maxMoistDelta: number;
    maxCloudDelta: number;
  };
  seamCheckPassed: boolean;
  mipEnergyCheck: {
    mip0MeanElev: number;
    mip7Elev: number;
    mip0MeanTempK: number;
    mip7TempK: number;
    elevDelta: number;
    tempDeltaK: number;
    passed: boolean;
  };
  antiShimmerCheck: {
    mip0ElevVariance: number;
    mip5ElevVariance: number;
    varianceRatio: number;
    passed: boolean;
  };
  gradients: {
    elevation: ChannelStats;
    temperatureK: ChannelStats;
    moisture: ChannelStats;
    cloudDensity: ChannelStats;
  };
  mipCountVerified: number;
  atlasStats: { capacity: number; used: number; free: number; pinned: number };
}

interface ProbeSpec {
  u: number;
  v: number;
  layer: number;
  mip: number;
}

function meanAndVariance(values: number[]): { mean: number; variance: number } {
  if (values.length === 0) return { mean: 0, variance: 0 };
  let sum = 0;
  for (const v of values) sum += v;
  const mean = sum / values.length;
  let sq = 0;
  for (const v of values) {
    const d = v - mean;
    sq += d * d;
  }
  return { mean, variance: sq / values.length };
}

function computeStats(values: number[]): ChannelStats {
  let min = Infinity;
  let max = -Infinity;
  let sum = 0;
  for (const v of values) {
    if (v < min) min = v;
    if (v > max) max = v;
    sum += v;
  }
  return { min, max, mean: values.length > 0 ? sum / values.length : 0 };
}

function computeEdgeMaxDeltas(out: Float32Array, startA: number, startB: number, count: number) {
  let maxElevDelta = 0;
  let maxTempDelta = 0;
  let maxMoistDelta = 0;
  let maxCloudDelta = 0;
  for (let i = 0; i < count; i++) {
    const ia = (startA + i) * 4;
    const ib = (startB + i) * 4;
    maxElevDelta = Math.max(maxElevDelta, Math.abs(out[ia + 0] - out[ib + 0]));
    maxTempDelta = Math.max(maxTempDelta, Math.abs(out[ia + 1] - out[ib + 1]));
    maxMoistDelta = Math.max(maxMoistDelta, Math.abs(out[ia + 2] - out[ib + 2]));
    maxCloudDelta = Math.max(maxCloudDelta, Math.abs(out[ia + 3] - out[ib + 3]));
  }
  return { maxElevDelta, maxTempDelta, maxMoistDelta, maxCloudDelta };
}

export async function runTileAtlasGpuSelfTest(
  externalDevice?: GPUDevice,
  planet: PlanetParams = { ...EARTH_LIKE_PLANET_PARAMS, planetSeed: 0xdeadbeef }
): Promise<TileAtlasGpuVerificationResult> {
  let device = externalDevice;
  let ownedDevice = false;

  if (!device) {
    if (typeof navigator === 'undefined' || !navigator.gpu) {
      throw new Error('WebGPU (navigator.gpu) is unavailable in this environment.');
    }
    const adapter = await navigator.gpu.requestAdapter();
    if (!adapter) {
      throw new Error('Failed to acquire a WebGPU adapter.');
    }
    device = await adapter.requestDevice();
    ownedDevice = true;
  }

  device.pushErrorScope('validation');
  const validationErrors: string[] = [];
  let atlas: PlanetTileAtlas | null = null;
  let probeBuf: GPUBuffer | null = null;
  let outBuf: GPUBuffer | null = null;
  let readBuf: GPUBuffer | null = null;

  try {
    atlas = await PlanetTileAtlas.create(device, { capacity: 16, maxBatchSize: 16 });
    const first = atlas.ensurePlanetRootTiles(planet, { pin: true });
    const second = atlas.ensurePlanetRootTiles(planet, { pin: true });
    const layers = first.layers;
    const lruCacheHitCheck = second.submittedJobs === 0 && second.cacheHits === CUBE_FACE_COUNT;

    const probeModule = device.createShaderModule({
      label: 'tileAtlasProbeModule',
      code: ATLAS_PROBE_WGSL,
    });
    const probeInfo = await probeModule.getCompilationInfo();
    for (const msg of probeInfo.messages) {
      if (msg.type === 'error') {
        validationErrors.push(`Probe L${msg.lineNum}:${msg.linePos} ${msg.message}`);
      }
    }

    const probePipeline = await device.createComputePipelineAsync({
      label: 'tileAtlasProbePipeline',
      layout: 'auto',
      compute: { module: probeModule, entryPoint: 'main' },
    });

    const probes: ProbeSpec[] = [];
    const edgeCount = 16;

    // 1. Seam +X (face 0, u=1.0) vs -Z (face 5, u=0.0)
    const seam1A = probes.length;
    for (let i = 0; i < edgeCount; i++) {
      const t = (i + 0.5) / edgeCount;
      probes.push({ u: 1.0, v: t, layer: layers[0], mip: 0 });
    }
    const seam1B = probes.length;
    for (let i = 0; i < edgeCount; i++) {
      const t = (i + 0.5) / edgeCount;
      probes.push({ u: 0.0, v: t, layer: layers[5], mip: 0 });
    }

    // 2. Seam +Z (face 4, v=1.0) vs +Y (face 2, v=0.0)
    const seam2A = probes.length;
    for (let i = 0; i < edgeCount; i++) {
      const t = (i + 0.5) / edgeCount;
      probes.push({ u: t, v: 1.0, layer: layers[4], mip: 0 });
    }
    const seam2B = probes.length;
    for (let i = 0; i < edgeCount; i++) {
      const t = (i + 0.5) / edgeCount;
      probes.push({ u: t, v: 0.0, layer: layers[2], mip: 0 });
    }

    // 3. Mip 0 dense 8x8 interior grid on face 0 (for mip0 mean + anti-shimmer variance)
    const mip0GridStart = probes.length;
    const gridN = 8;
    for (let gy = 0; gy < gridN; gy++) {
      for (let gx = 0; gx < gridN; gx++) {
        probes.push({
          u: (gx + 0.5) / gridN,
          v: (gy + 0.5) / gridN,
          layer: layers[0],
          mip: 0,
        });
      }
    }

    // 4. Mip 5 same 8x8 grid on face 0 (anti-shimmer variance reduction)
    const mip5GridStart = probes.length;
    for (let gy = 0; gy < gridN; gy++) {
      for (let gx = 0; gx < gridN; gx++) {
        probes.push({
          u: (gx + 0.5) / gridN,
          v: (gy + 0.5) / gridN,
          layer: layers[0],
          mip: 5,
        });
      }
    }

    // 5. All mip levels 0..7 center samples on face 0
    const allMipsStart = probes.length;
    for (let m = 0; m < TILE_MIP_LEVEL_COUNT; m++) {
      probes.push({ u: 0.5, v: 0.5, layer: layers[0], mip: m });
    }

    // 6. All 6 faces 4x4 interior grid (gradient stats)
    const allFacesStart = probes.length;
    for (let f = 0; f < CUBE_FACE_COUNT; f++) {
      for (let gy = 0; gy < 4; gy++) {
        for (let gx = 0; gx < 4; gx++) {
          probes.push({
            u: (gx + 0.5) / 4,
            v: (gy + 0.5) / 4,
            layer: layers[f],
            mip: 0,
          });
        }
      }
    }

    const reqBytes = probes.length * 16;
    const reqBufData = new ArrayBuffer(reqBytes);
    const reqF32 = new Float32Array(reqBufData);
    const reqU32 = new Uint32Array(reqBufData);
    for (let i = 0; i < probes.length; i++) {
      reqF32[i * 4 + 0] = probes[i].u;
      reqF32[i * 4 + 1] = probes[i].v;
      reqU32[i * 4 + 2] = probes[i].layer >>> 0;
      reqF32[i * 4 + 3] = probes[i].mip;
    }

    probeBuf = device.createBuffer({
      size: reqBytes,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    });
    outBuf = device.createBuffer({
      size: reqBytes,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC,
    });
    readBuf = device.createBuffer({
      size: reqBytes,
      usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST,
    });

    device.queue.writeBuffer(probeBuf, 0, reqBufData);

    const bindGroup = device.createBindGroup({
      layout: probePipeline.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: atlas.sampleView },
        { binding: 1, resource: atlas.linearSampler },
        { binding: 2, resource: { buffer: probeBuf } },
        { binding: 3, resource: { buffer: outBuf } },
      ],
    });

    const enc = device.createCommandEncoder();
    const pass = enc.beginComputePass();
    pass.setPipeline(probePipeline);
    pass.setBindGroup(0, bindGroup);
    pass.dispatchWorkgroups(Math.ceil(probes.length / 64));
    pass.end();
    enc.copyBufferToBuffer(outBuf, 0, readBuf, 0, reqBytes);
    device.queue.submit([enc.finish()]);

    await readBuf.mapAsync(GPUMapMode.READ);
    const out = new Float32Array(readBuf.getMappedRange().slice(0));
    readBuf.unmap();

    let allSamplesFiniteAndBounded = true;
    for (let i = 0; i < probes.length; i++) {
      const e = out[i * 4 + 0];
      const t = out[i * 4 + 1];
      const m = out[i * 4 + 2];
      const c = out[i * 4 + 3];
      if (
        !Number.isFinite(e) || e < -0.01 || e > 1.01 ||
        !Number.isFinite(t) || t < 14 || t > 5000 ||
        !Number.isFinite(m) || m < -0.01 || m > 1.01 ||
        !Number.isFinite(c) || c < -0.01 || c > 1.01
      ) {
        allSamplesFiniteAndBounded = false;
        break;
      }
    }

    const seamXPosToZNeg = computeEdgeMaxDeltas(out, seam1A, seam1B, edgeCount);
    const seamZPosToYPos = computeEdgeMaxDeltas(out, seam2A, seam2B, edgeCount);
    const seamCheckPassed =
      seamXPosToZNeg.maxElevDelta < 0.01 &&
      seamXPosToZNeg.maxTempDelta < 1.0 &&
      seamXPosToZNeg.maxMoistDelta < 0.01 &&
      seamXPosToZNeg.maxCloudDelta < 0.01 &&
      seamZPosToYPos.maxElevDelta < 0.01 &&
      seamZPosToYPos.maxTempDelta < 1.0 &&
      seamZPosToYPos.maxMoistDelta < 0.01 &&
      seamZPosToYPos.maxCloudDelta < 0.01;

    const mip0Elevs: number[] = [];
    const mip0Temps: number[] = [];
    const mip5Elevs: number[] = [];
    for (let i = 0; i < gridN * gridN; i++) {
      mip0Elevs.push(out[(mip0GridStart + i) * 4 + 0]);
      mip0Temps.push(out[(mip0GridStart + i) * 4 + 1]);
      mip5Elevs.push(out[(mip5GridStart + i) * 4 + 0]);
    }
    const mip0EStats = meanAndVariance(mip0Elevs);
    const mip0TStats = meanAndVariance(mip0Temps);
    const mip5EStats = meanAndVariance(mip5Elevs);

    const mip7Idx = allMipsStart + (TILE_MIP_LEVEL_COUNT - 1);
    const mip7Elev = out[mip7Idx * 4 + 0];
    const mip7TempK = out[mip7Idx * 4 + 1];
    const elevDelta = Math.abs(mip7Elev - mip0EStats.mean);
    const tempDeltaK = Math.abs(mip7TempK - mip0TStats.mean);

    const mipEnergyCheck = {
      mip0MeanElev: mip0EStats.mean,
      mip7Elev,
      mip0MeanTempK: mip0TStats.mean,
      mip7TempK,
      elevDelta,
      tempDeltaK,
      passed: elevDelta < 0.08 && tempDeltaK < 12.0,
    };

    const varianceRatio =
      mip0EStats.variance > 1e-8 ? mip5EStats.variance / mip0EStats.variance : 1.0;
    const antiShimmerCheck = {
      mip0ElevVariance: mip0EStats.variance,
      mip5ElevVariance: mip5EStats.variance,
      varianceRatio,
      passed: mip5EStats.variance < mip0EStats.variance,
    };

    const allE: number[] = [];
    const allT: number[] = [];
    const allM: number[] = [];
    const allC: number[] = [];
    for (let i = 0; i < CUBE_FACE_COUNT * 16; i++) {
      allE.push(out[(allFacesStart + i) * 4 + 0]);
      allT.push(out[(allFacesStart + i) * 4 + 1]);
      allM.push(out[(allFacesStart + i) * 4 + 2]);
      allC.push(out[(allFacesStart + i) * 4 + 3]);
    }

    const gpuErr = await device.popErrorScope();
    if (gpuErr) {
      validationErrors.push(gpuErr.message);
    }

    const gradients = {
      elevation: computeStats(allE),
      temperatureK: computeStats(allT),
      moisture: computeStats(allM),
      cloudDensity: computeStats(allC),
    };
    const hasGradients =
      gradients.elevation.max - gradients.elevation.min > 0.05 &&
      gradients.temperatureK.max - gradients.temperatureK.min > 10 &&
      gradients.moisture.max - gradients.moisture.min > 0.1 &&
      gradients.cloudDensity.max - gradients.cloudDensity.min > 0.1;

    const ok =
      validationErrors.length === 0 &&
      lruCacheHitCheck &&
      allSamplesFiniteAndBounded &&
      seamCheckPassed &&
      mipEnergyCheck.passed &&
      antiShimmerCheck.passed &&
      hasGradients;

    return {
      ok,
      validationErrors,
      lruCacheHitCheck,
      mip0SubmittedJobs: first.submittedJobs,
      repeatCacheHits: second.cacheHits,
      allSamplesFiniteAndBounded,
      seamXPosToZNeg,
      seamZPosToYPos,
      seamCheckPassed,
      mipEnergyCheck,
      antiShimmerCheck,
      gradients,
      mipCountVerified: TILE_MIP_LEVEL_COUNT,
      atlasStats: atlas.stats(),
    };
  } catch (err) {
    const gpuErr = await device.popErrorScope().catch(() => null);
    if (gpuErr) validationErrors.push(gpuErr.message);
    validationErrors.push(err instanceof Error ? err.message : String(err));
    return {
      ok: false,
      validationErrors,
      lruCacheHitCheck: false,
      mip0SubmittedJobs: 0,
      repeatCacheHits: 0,
      allSamplesFiniteAndBounded: false,
      seamXPosToZNeg: { maxElevDelta: 1, maxTempDelta: 999, maxMoistDelta: 1, maxCloudDelta: 1 },
      seamZPosToYPos: { maxElevDelta: 1, maxTempDelta: 999, maxMoistDelta: 1, maxCloudDelta: 1 },
      seamCheckPassed: false,
      mipEnergyCheck: {
        mip0MeanElev: 0,
        mip7Elev: 0,
        mip0MeanTempK: 0,
        mip7TempK: 0,
        elevDelta: 1,
        tempDeltaK: 999,
        passed: false,
      },
      antiShimmerCheck: {
        mip0ElevVariance: 0,
        mip5ElevVariance: 0,
        varianceRatio: 1,
        passed: false,
      },
      gradients: {
        elevation: { min: 0, max: 0, mean: 0 },
        temperatureK: { min: 0, max: 0, mean: 0 },
        moisture: { min: 0, max: 0, mean: 0 },
        cloudDensity: { min: 0, max: 0, mean: 0 },
      },
      mipCountVerified: 0,
      atlasStats: { capacity: 0, used: 0, free: 0, pinned: 0 },
    };
  } finally {
    probeBuf?.destroy();
    outBuf?.destroy();
    readBuf?.destroy();
    atlas?.destroy();
    if (ownedDevice) device.destroy();
  }
}
