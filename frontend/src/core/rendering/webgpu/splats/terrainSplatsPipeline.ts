/**
 * Zook Astro — Raw WebGPU Procedural Ground Splat Pipeline
 *
 * Manages GPU compute emission of species-tailored flora canopy puffs and
 * curved-shell sky cloud puffs, GPU bitonic merge sort (descending depth),
 * and Reverse-Z premultiplied-alpha indirect rendering inside `TerrainViewportCanvas`.
 *
 * Zero CPU readbacks. Re-emits only on scatter/settings changes; re-sorts only
 * when the camera moves `> 2 m` or turns `> 1.5°` (or right after emit).
 */

import samplePlanetWgsl from '../planetGen/samplePlanet.wgsl?raw';
import planetCellNoiseWgsl from '../planetGen/planetCellNoise.wgsl?raw';
import terrainCanopySplatsWgsl from './terrainCanopySplats.wgsl?raw';
import terrainSplatSortWgsl from './terrainSplatSort.wgsl?raw';
import { GROUND_SORT_MAX_CAPACITY, reportSplatTelemetry, type SplatTierBudget } from './splatConfig';
import {
  TREE_ARCHETYPE_COUNT,
  TREE_MAX_PER_ARCHETYPE,
} from '../planetGen/terrainTreeMesh';

const SPLAT_STRIDE_BYTES = 64; // 4 × vec4<f32>
const SORT_ENTRY_BYTES = 8; // 2 × u32
const SORT_LOCAL_TILE = 512;
const SPLAT_EMIT_UNIFORM_BYTES = 48; // 3 × vec4

export interface SharedGroundSplatResources {
  emitBGL: GPUBindGroupLayout;
  sortBGL: GPUBindGroupLayout;
  renderBGL: GPUBindGroupLayout;
  resetPipeline: GPUComputePipeline;
  emitCanopyPipeline: GPUComputePipeline;
  emitSkyPipeline: GPUComputePipeline;
  buildKeysPipeline: GPUComputePipeline;
  sortLocalInitPipeline: GPUComputePipeline;
  sortGlobalStepPipeline: GPUComputePipeline;
  sortLocalMergePipeline: GPUComputePipeline;
  renderPipeline: GPURenderPipeline;
}

export interface CanvasGroundSplatState {
  splatsBuf: GPUBuffer;
  splatCountBuf: GPUBuffer;
  sortEntriesBuf: GPUBuffer;
  drawArgsBuf: GPUBuffer;
  emitUniformBuf: GPUBuffer;
  emitStaging: ArrayBuffer;
  emitU32: Uint32Array;
  emitF32: Float32Array;

  emitBG: GPUBindGroup;
  renderBG: GPUBindGroup;

  // One tiny uniform buffer per bitonic sort stage so GPU executes all stages in a single pass.
  sortStageBufs: Map<string, GPUBuffer>;
  sortStageBGs: Map<string, GPUBindGroup>;

  lastEmitKey: string;
  lastSortCamX: number;
  lastSortCamY: number;
  lastSortCamZ: number;
  lastSortFwdX: number;
  lastSortFwdY: number;
  lastSortFwdZ: number;
  lastSortN: number;
}

const sharedResCache = new WeakMap<GPUDevice, Promise<SharedGroundSplatResources | null>>();

export function createSharedGroundSplatResources(
  device: GPUDevice,
  format: GPUTextureFormat
): Promise<SharedGroundSplatResources | null> {
  const existing = sharedResCache.get(device);
  if (existing) return existing;

  const promise = (async (): Promise<SharedGroundSplatResources | null> => {
    try {
      const splatModule = device.createShaderModule({
        label: 'terrainCanopySplatsModule',
        code: `${samplePlanetWgsl}\n${planetCellNoiseWgsl}\n${terrainCanopySplatsWgsl}`,
      });
      const sortModule = device.createShaderModule({
        label: 'terrainSplatSortModule',
        code: terrainSplatSortWgsl,
      });

      const [splatInfo, sortInfo] = await Promise.all([
        splatModule.getCompilationInfo(),
        sortModule.getCompilationInfo(),
      ]);
      const errs = [...splatInfo.messages, ...sortInfo.messages].filter((m) => m.type === 'error');
      if (errs.length > 0) {
        console.error(
          '[splats] WGSL compile errors:\n' +
            errs.map((m) => `L${m.lineNum}:${m.linePos} ${m.message}`).join('\n')
        );
        return null;
      }

      const C = GPUShaderStage.COMPUTE;
      const emitBGL = device.createBindGroupLayout({
        label: 'groundSplatEmitBGL',
        entries: [
          { binding: 0, visibility: C, buffer: { type: 'uniform' } },
          { binding: 1, visibility: C, buffer: { type: 'uniform' } },
          { binding: 2, visibility: C, buffer: { type: 'read-only-storage' } },
          { binding: 3, visibility: C, buffer: { type: 'read-only-storage' } },
          { binding: 4, visibility: C, buffer: { type: 'storage' } },
          { binding: 5, visibility: C, buffer: { type: 'storage' } },
          { binding: 6, visibility: C, buffer: { type: 'storage' } },
          { binding: 7, visibility: C, buffer: { type: 'storage' } },
        ],
      });
      const sortBGL = device.createBindGroupLayout({
        label: 'groundSplatSortBGL',
        entries: [
          { binding: 0, visibility: C, buffer: { type: 'uniform' } },
          { binding: 1, visibility: C, buffer: { type: 'storage' } },
        ],
      });
      const renderBGL = device.createBindGroupLayout({
        label: 'groundSplatRenderBGL',
        entries: [
          { binding: 0, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, buffer: { type: 'uniform' } },
          { binding: 8, visibility: GPUShaderStage.VERTEX, buffer: { type: 'read-only-storage' } },
          { binding: 9, visibility: GPUShaderStage.VERTEX, buffer: { type: 'read-only-storage' } },
        ],
      });
      const emitLayout = device.createPipelineLayout({ bindGroupLayouts: [emitBGL] });
      const sortLayout = device.createPipelineLayout({ bindGroupLayouts: [sortBGL] });
      const renderLayout = device.createPipelineLayout({ bindGroupLayouts: [renderBGL] });

      const [
        resetPipeline,
        emitCanopyPipeline,
        emitSkyPipeline,
        buildKeysPipeline,
        sortLocalInitPipeline,
        sortGlobalStepPipeline,
        sortLocalMergePipeline,
        renderPipeline,
      ] = await Promise.all([
        device.createComputePipelineAsync({ label: 'splatResetPipeline', layout: emitLayout, compute: { module: splatModule, entryPoint: 'cs_reset_splats' } }),
        device.createComputePipelineAsync({ label: 'splatEmitCanopyPipeline', layout: emitLayout, compute: { module: splatModule, entryPoint: 'cs_emit_canopy_splats' } }),
        device.createComputePipelineAsync({ label: 'splatEmitSkyPipeline', layout: emitLayout, compute: { module: splatModule, entryPoint: 'cs_emit_sky_cloud_splats' } }),
        device.createComputePipelineAsync({ label: 'splatBuildKeysPipeline', layout: emitLayout, compute: { module: splatModule, entryPoint: 'cs_build_sort_keys' } }),
        device.createComputePipelineAsync({ label: 'splatSortLocalInitPipeline', layout: sortLayout, compute: { module: sortModule, entryPoint: 'cs_bitonic_local_init' } }),
        device.createComputePipelineAsync({ label: 'splatSortGlobalStepPipeline', layout: sortLayout, compute: { module: sortModule, entryPoint: 'cs_bitonic_global_step' } }),
        device.createComputePipelineAsync({ label: 'splatSortLocalMergePipeline', layout: sortLayout, compute: { module: sortModule, entryPoint: 'cs_bitonic_local_merge' } }),
        device.createRenderPipelineAsync({
          label: 'groundSplatRenderPipeline',
          layout: renderLayout,
          vertex: { module: splatModule, entryPoint: 'vs_ground_splat' },
          fragment: {
            module: splatModule,
            entryPoint: 'fs_ground_splat',
            targets: [
              {
                format,
                blend: {
                  color: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' },
                  alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' },
                },
              },
            ],
          },
          primitive: { topology: 'triangle-list', cullMode: 'none' },
          depthStencil: { format: 'depth32float', depthWriteEnabled: false, depthCompare: 'greater-equal' },
        }),
      ]);

      return {
        emitBGL,
        sortBGL,
        renderBGL,
        resetPipeline,
        emitCanopyPipeline,
        emitSkyPipeline,
        buildKeysPipeline,
        sortLocalInitPipeline,
        sortGlobalStepPipeline,
        sortLocalMergePipeline,
        renderPipeline,
      };
    } catch (err) {
      console.warn('[splats] Failed to initialize ground splat pipelines:', err);
      sharedResCache.delete(device);
      return null;
    }
  })();

  sharedResCache.set(device, promise);
  return promise;
}

export function createCanvasGroundSplatState(
  device: GPUDevice,
  res: SharedGroundSplatResources,
  terrainUniformBuf: GPUBuffer,
  treeInstancesBuf: GPUBuffer,
  treeIndirectBuf: GPUBuffer
): CanvasGroundSplatState {
  const splatsBuf = device.createBuffer({
    label: 'groundSplatsBuf',
    size: GROUND_SORT_MAX_CAPACITY * SPLAT_STRIDE_BYTES,
    usage: GPUBufferUsage.STORAGE,
  });
  const splatCountBuf = device.createBuffer({
    label: 'groundSplatCountBuf',
    size: 16,
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
  });
  const sortEntriesBuf = device.createBuffer({
    label: 'groundSplatSortEntriesBuf',
    size: GROUND_SORT_MAX_CAPACITY * SORT_ENTRY_BYTES,
    usage: GPUBufferUsage.STORAGE,
  });
  const drawArgsBuf = device.createBuffer({
    label: 'groundSplatDrawArgsBuf',
    size: 16,
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.INDIRECT | GPUBufferUsage.COPY_DST,
  });
  const emitUniformBuf = device.createBuffer({
    label: 'groundSplatEmitUniformBuf',
    size: SPLAT_EMIT_UNIFORM_BYTES,
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
  });

  const emitStaging = new ArrayBuffer(SPLAT_EMIT_UNIFORM_BYTES);

  const emitBG = device.createBindGroup({
    label: 'groundSplatEmitBG',
    layout: res.emitBGL,
    entries: [
      { binding: 0, resource: { buffer: terrainUniformBuf } },
      { binding: 1, resource: { buffer: emitUniformBuf } },
      { binding: 2, resource: { buffer: treeInstancesBuf } },
      { binding: 3, resource: { buffer: treeIndirectBuf } },
      { binding: 4, resource: { buffer: splatsBuf } },
      { binding: 5, resource: { buffer: splatCountBuf } },
      { binding: 6, resource: { buffer: sortEntriesBuf } },
      { binding: 7, resource: { buffer: drawArgsBuf } },
    ],
  });

  const renderBG = device.createBindGroup({
    label: 'groundSplatRenderBG',
    layout: res.renderBGL,
    entries: [
      { binding: 0, resource: { buffer: terrainUniformBuf } },
      { binding: 8, resource: { buffer: splatsBuf } },
      { binding: 9, resource: { buffer: sortEntriesBuf } },
    ],
  });

  return {
    splatsBuf,
    splatCountBuf,
    sortEntriesBuf,
    drawArgsBuf,
    emitUniformBuf,
    emitStaging,
    emitU32: new Uint32Array(emitStaging),
    emitF32: new Float32Array(emitStaging),
    emitBG,
    renderBG,
    sortStageBufs: new Map(),
    sortStageBGs: new Map(),
    lastEmitKey: '',
    lastSortCamX: Infinity,
    lastSortCamY: Infinity,
    lastSortCamZ: Infinity,
    lastSortFwdX: 0,
    lastSortFwdY: 0,
    lastSortFwdZ: 1,
    lastSortN: 0,
  };
}

function getSortStageBG(
  device: GPUDevice,
  state: CanvasGroundSplatState,
  sortBGL: GPUBindGroupLayout,
  sortN: number,
  k: number,
  j: number
): GPUBindGroup {
  const key = `${sortN}:${k}:${j}`;
  const cached = state.sortStageBGs.get(key);
  if (cached) return cached;

  const buf = device.createBuffer({ label: `splatSortParams-${key}`, size: 16, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  device.queue.writeBuffer(buf, 0, new Uint32Array([sortN, k, j, 0]));
  const bg = device.createBindGroup({
    layout: sortBGL,
    entries: [
      { binding: 0, resource: { buffer: buf } },
      { binding: 1, resource: { buffer: state.sortEntriesBuf } },
    ],
  });
  state.sortStageBufs.set(key, buf);
  state.sortStageBGs.set(key, bg);
  return bg;
}

export interface DispatchGroundSplatsArgs {
  budget: SplatTierBudget;
  cloudCoverage: number;
  cloudQualityInt: number;
  cloudColorRgb: readonly [number, number, number];
  timeSec: number;
  lodDistanceScale: number;
  planetSeed: number;
  scatterVersion: string;
  camPos: readonly [number, number, number];
  camFwd: readonly [number, number, number];
  forceEmit: boolean;
}

export function dispatchGroundSplats(
  device: GPUDevice,
  enc: GPUCommandEncoder,
  res: SharedGroundSplatResources,
  state: CanvasGroundSplatState,
  args: DispatchGroundSplatsArgs
): void {
  const sortN = Math.min(GROUND_SORT_MAX_CAPACITY, Math.max(SORT_LOCAL_TILE, args.budget.groundSortCapacity));
  const cloudBucket = Math.round(args.cloudCoverage * 20);
  const timeBucket = Math.floor(args.timeSec * 4); // Re-emit cloud drift at 4 Hz (smooth & cheap).
  const emitKey = [
    args.planetSeed,
    args.scatterVersion,
    sortN,
    args.budget.canopySplatsPerTree,
    args.budget.groundSkyCloudSplats,
    args.cloudQualityInt,
    cloudBucket,
    timeBucket,
  ].join('|');

  const needEmit = args.forceEmit || emitKey !== state.lastEmitKey;
  const moveDist = Number.isFinite(state.lastSortCamX)
    ? Math.hypot(
        args.camPos[0] - state.lastSortCamX,
        args.camPos[1] - state.lastSortCamY,
        args.camPos[2] - state.lastSortCamZ
      )
    : Infinity;
  const fwdDot =
    args.camFwd[0] * state.lastSortFwdX +
    args.camFwd[1] * state.lastSortFwdY +
    args.camFwd[2] * state.lastSortFwdZ;
  const needSort = needEmit || moveDist > 2.0 || fwdDot < 0.99965 || state.lastSortN !== sortN; // ~1.5°

  if (!needEmit && !needSort) return;

  const u32 = state.emitU32;
  const f32 = state.emitF32;
  u32[0] = sortN;
  u32[1] = args.budget.canopySplatsPerTree;
  u32[2] = args.budget.groundSkyCloudSplats;
  u32[3] = 0;
  f32[4] = args.cloudCoverage;
  f32[5] = args.cloudQualityInt;
  f32[6] = args.timeSec;
  f32[7] = args.lodDistanceScale;
  f32[8] = args.cloudColorRgb[0];
  f32[9] = args.cloudColorRgb[1];
  f32[10] = args.cloudColorRgb[2];
  f32[11] = sortN;
  device.queue.writeBuffer(state.emitUniformBuf, 0, state.emitStaging);

  const t0 = performance.now();
  if (needEmit) {
    const resetPass = enc.beginComputePass();
    resetPass.setPipeline(res.resetPipeline);
    resetPass.setBindGroup(0, state.emitBG);
    resetPass.dispatchWorkgroups(1, 1, 1);
    resetPass.end();

    const canopyPass = enc.beginComputePass();
    canopyPass.setPipeline(res.emitCanopyPipeline);
    canopyPass.setBindGroup(0, state.emitBG);
    canopyPass.dispatchWorkgroups(Math.ceil(TREE_MAX_PER_ARCHETYPE / 64), TREE_ARCHETYPE_COUNT, 1);
    canopyPass.end();

    if (args.budget.groundSkyCloudSplats > 0 && args.cloudQualityInt > 0 && args.cloudCoverage > 0.02) {
      const skyPass = enc.beginComputePass();
      skyPass.setPipeline(res.emitSkyPipeline);
      skyPass.setBindGroup(0, state.emitBG);
      skyPass.dispatchWorkgroups(Math.ceil(args.budget.groundSkyCloudSplats / 64), 1, 1);
      skyPass.end();
    }
    state.lastEmitKey = emitKey;
  }

  const keyPass = enc.beginComputePass();
  keyPass.setPipeline(res.buildKeysPipeline);
  keyPass.setBindGroup(0, state.emitBG);
  keyPass.dispatchWorkgroups(Math.ceil(sortN / 256), 1, 1);
  keyPass.end();

  // GPU Bitonic Merge Sort (descending distance -> back-to-front painter's order).
  const numTiles = Math.ceil(sortN / SORT_LOCAL_TILE);
  const numPairs = Math.ceil((sortN >> 1) / 256);

  const sortPass = enc.beginComputePass();
  sortPass.setPipeline(res.sortLocalInitPipeline);
  sortPass.setBindGroup(0, getSortStageBG(device, state, res.sortBGL, sortN, SORT_LOCAL_TILE, 1));
  sortPass.dispatchWorkgroups(numTiles, 1, 1);

  for (let k = SORT_LOCAL_TILE << 1; k <= sortN; k <<= 1) {
    for (let j = k >> 1; j >= SORT_LOCAL_TILE; j >>= 1) {
      sortPass.setPipeline(res.sortGlobalStepPipeline);
      sortPass.setBindGroup(0, getSortStageBG(device, state, res.sortBGL, sortN, k, j));
      sortPass.dispatchWorkgroups(numPairs, 1, 1);
    }
    sortPass.setPipeline(res.sortLocalMergePipeline);
    sortPass.setBindGroup(0, getSortStageBG(device, state, res.sortBGL, sortN, k, SORT_LOCAL_TILE >> 1));
    sortPass.dispatchWorkgroups(numTiles, 1, 1);
  }
  sortPass.end();

  state.lastSortCamX = args.camPos[0];
  state.lastSortCamY = args.camPos[1];
  state.lastSortCamZ = args.camPos[2];
  state.lastSortFwdX = args.camFwd[0];
  state.lastSortFwdY = args.camFwd[1];
  state.lastSortFwdZ = args.camFwd[2];
  state.lastSortN = sortN;

  const elapsed = performance.now() - t0;
  reportSplatTelemetry({
    groundSortCapacity: sortN,
    groundSkySplats: args.budget.groundSkyCloudSplats,
    groundCanopySplats: Math.max(0, sortN - args.budget.groundSkyCloudSplats),
    lastEmitMs: needEmit ? elapsed : undefined,
    lastSortMs: elapsed,
  });
}

export function encodeGroundSplatDraws(
  pass: GPURenderPassEncoder,
  res: SharedGroundSplatResources,
  state: CanvasGroundSplatState
): void {
  pass.setPipeline(res.renderPipeline);
  pass.setBindGroup(0, state.renderBG);
  pass.drawIndirect(state.drawArgsBuf, 0);
}

export function destroyCanvasGroundSplatState(state: CanvasGroundSplatState): void {
  state.splatsBuf.destroy();
  state.splatCountBuf.destroy();
  state.sortEntriesBuf.destroy();
  state.drawArgsBuf.destroy();
  state.emitUniformBuf.destroy();
  state.sortStageBufs.forEach((b) => b.destroy());
  state.sortStageBufs.clear();
  state.sortStageBGs.clear();
}
