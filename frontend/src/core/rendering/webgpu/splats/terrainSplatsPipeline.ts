/**
 * Zook Astro — Multi-Million-Splat Raw WebGPU Surface, Canopy & Sky Pipeline
 *
 * Orchestrates two decoupled GPU paths inside `TerrainViewportCanvas`:
 *   1. Unsorted Reverse-Z 32-byte 2DGS Surface Surfels (`100k`..`4.0M`):
 *      - Dynamic 256k-bucket VRAM allocation (`<= 128 MB` WebGPU binding limit)
 *      - LOD0-priority exact branch-tip foliage micro-splats + LOD1 canopy clusters
 *      - Tangent-aligned 2DGS planetary terrain surfels (Rings 0..5 in `'full'` mode)
 *      - Upright 3D grass/moss tufts on Rings 0..1 (`'hybrid'` & `'full'`)
 *      - Hardware Early-Z alpha-tested draw pass (ZERO sorting needed!)
 *   2. Sorted High-Altitude Volumetric Sky Clouds (`4k`..`32k`):
 *      - Coherent cumulus banks (2.2–3.6 km) & high cirrus (5.5–7.5 km)
 *      - GPU bitonic merge sort (`terrainSplatSort.wgsl`, `< 0.25 ms`)
 *      - Reverse-Z premultiplied-alpha pass after translucent water/domes
 */

import samplePlanetWgsl from '../planetGen/samplePlanet.wgsl?raw';
import planetCellNoiseWgsl from '../planetGen/planetCellNoise.wgsl?raw';
import terrainCanopySurfelsWgsl from './terrainCanopySurfels.wgsl?raw';
import terrainGroundSurfelsWgsl from './terrainGroundSurfels.wgsl?raw';
import terrainSkyCloudSplatsWgsl from './terrainSkyCloudSplats.wgsl?raw';
import terrainSplatSortWgsl from './terrainSplatSort.wgsl?raw';
import {
  GROUND_CLOUD_SORT_MAX_CAPACITY,
  GROUND_SURFACE_MAX_CAPACITY,
  reportSplatTelemetry,
  type SplatTierBudget,
} from './splatConfig';
import { createGroundSplatLayouts } from './terrainSplatLayouts';
import { TREE_ARCHETYPE_COUNT, TREE_MAX_PER_ARCHETYPE } from '../planetGen/terrainTreeMesh';
import type { VolumetricSplatsMode } from '../../graphicsSettings';

const SURFACE_SPLAT_BYTES = 32; // 4B × 4 posAndRad + 4B × 4 packed
const CLOUD_SPLAT_BYTES = 48;   // 3 × vec4<f32>
const SORT_ENTRY_BYTES = 8;     // 2 × u32
const SORT_LOCAL_TILE = 512;
const SURFACE_UNIFORM_BYTES = 64;
const CLOUD_UNIFORM_BYTES = 48;
const CAPACITY_BUCKET = 262_144;

export interface SharedGroundSplatResources {
  canopyEmitBGL: GPUBindGroupLayout;
  terrainEmitBGL: GPUBindGroupLayout;
  surfaceRenderBGL: GPUBindGroupLayout;
  cloudEmitBGL: GPUBindGroupLayout;
  cloudSortBGL: GPUBindGroupLayout;
  cloudRenderBGL: GPUBindGroupLayout;

  resetSurfacePipeline: GPUComputePipeline;
  emitLod0CanopyPipeline: GPUComputePipeline;
  emitLod1CanopyPipeline: GPUComputePipeline;
  emitTerrainPipeline: GPUComputePipeline;
  finalizeSurfacePipeline: GPUComputePipeline;
  surfaceRenderPipeline: GPURenderPipeline;

  resetCloudsPipeline: GPUComputePipeline;
  emitCloudsPipeline: GPUComputePipeline;
  buildCloudKeysPipeline: GPUComputePipeline;
  sortLocalInitPipeline: GPUComputePipeline;
  sortGlobalStepPipeline: GPUComputePipeline;
  sortLocalMergePipeline: GPUComputePipeline;
  cloudRenderPipeline: GPURenderPipeline;
}

export interface CanvasGroundSplatState {
  deviceMaxSplats: number;
  terrainUniformBuf: GPUBuffer;
  treeInstancesBuf: GPUBuffer;
  treeIndirectBuf: GPUBuffer;
  ringMetaBuf: GPUBuffer;
  bakedSamplesBuf: GPUBuffer;
  bakedLandformsBuf: GPUBuffer;
  bakedNormalsBuf: GPUBuffer;

  surfaceCapacity: number;
  surfaceSplatsBuf: GPUBuffer;
  surfaceCountBuf: GPUBuffer;
  surfaceDrawArgsBuf: GPUBuffer;
  surfaceEmitUniformBuf: GPUBuffer;
  surfaceStaging: ArrayBuffer;
  surfaceU32: Uint32Array;
  surfaceF32: Float32Array;
  canopyEmitBG: GPUBindGroup;
  terrainEmitBG: GPUBindGroup;
  surfaceRenderBG: GPUBindGroup;

  cloudsBuf: GPUBuffer;
  cloudCountBuf: GPUBuffer;
  sortEntriesBuf: GPUBuffer;
  cloudDrawArgsBuf: GPUBuffer;
  cloudEmitUniformBuf: GPUBuffer;
  cloudStaging: ArrayBuffer;
  cloudU32: Uint32Array;
  cloudF32: Float32Array;
  cloudEmitBG: GPUBindGroup;
  cloudRenderBG: GPUBindGroup;
  sortStageBufs: Map<string, GPUBuffer>;
  sortStageBGs: Map<string, GPUBindGroup>;

  lastSurfaceEmitKey: string;
  lastSurfCamX: number;
  lastSurfCamY: number;
  lastSurfCamZ: number;
  lastSurfFwdX: number;
  lastSurfFwdY: number;
  lastSurfFwdZ: number;

  lastCloudEmitKey: string;
  lastCloudCamX: number;
  lastCloudCamY: number;
  lastCloudCamZ: number;
  lastCloudFwdX: number;
  lastCloudFwdY: number;
  lastCloudFwdZ: number;
  lastCloudSortN: number;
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
      const prefix = `${samplePlanetWgsl}\n${planetCellNoiseWgsl}\n`;
      const canopyMod = device.createShaderModule({ label: 'terrainCanopySurfelsMod', code: `${prefix}${terrainCanopySurfelsWgsl}` });
      const groundMod = device.createShaderModule({ label: 'terrainGroundSurfelsMod', code: `${prefix}${terrainGroundSurfelsWgsl}` });
      const cloudMod = device.createShaderModule({ label: 'terrainSkyCloudSplatsMod', code: `${prefix}${terrainSkyCloudSplatsWgsl}` });
      const sortMod = device.createShaderModule({ label: 'terrainSplatSortMod', code: terrainSplatSortWgsl });

      const infos = await Promise.all([
        canopyMod.getCompilationInfo(),
        groundMod.getCompilationInfo(),
        cloudMod.getCompilationInfo(),
        sortMod.getCompilationInfo(),
      ]);
      const labels = ['canopySurfels', 'groundSurfels', 'skyCloudSplats', 'splatSort'];
      const errs: string[] = [];
      infos.forEach((info, i) => {
        info.messages.filter((m) => m.type === 'error').forEach((m) => {
          errs.push(`[${labels[i]}] L${m.lineNum}:${m.linePos} ${m.message}`);
        });
      });
      if (errs.length > 0) {
        console.error('[splats] WGSL compile errors:\n' + errs.join('\n'));
        return null;
      }

      const { canopyEmitBGL, terrainEmitBGL, surfaceRenderBGL, cloudEmitBGL, cloudSortBGL, cloudRenderBGL } =
        createGroundSplatLayouts(device);

      const canopyLayout = device.createPipelineLayout({ bindGroupLayouts: [canopyEmitBGL] });
      const terrainLayout = device.createPipelineLayout({ bindGroupLayouts: [terrainEmitBGL] });
      const surfaceRenderLayout = device.createPipelineLayout({ bindGroupLayouts: [surfaceRenderBGL] });
      const cloudEmitLayout = device.createPipelineLayout({ bindGroupLayouts: [cloudEmitBGL] });
      const cloudSortLayout = device.createPipelineLayout({ bindGroupLayouts: [cloudSortBGL] });
      const cloudRenderLayout = device.createPipelineLayout({ bindGroupLayouts: [cloudRenderBGL] });

      const [
        resetSurfacePipeline,
        emitLod0CanopyPipeline,
        emitLod1CanopyPipeline,
        emitTerrainPipeline,
        finalizeSurfacePipeline,
        surfaceRenderPipeline,
        resetCloudsPipeline,
        emitCloudsPipeline,
        buildCloudKeysPipeline,
        sortLocalInitPipeline,
        sortGlobalStepPipeline,
        sortLocalMergePipeline,
        cloudRenderPipeline,
      ] = await Promise.all([
        device.createComputePipelineAsync({ label: 'splatResetSurf', layout: canopyLayout, compute: { module: canopyMod, entryPoint: 'cs_reset_surface_splats' } }),
        device.createComputePipelineAsync({ label: 'splatEmitLod0Canopy', layout: canopyLayout, compute: { module: canopyMod, entryPoint: 'cs_emit_lod0_canopy_splats' } }),
        device.createComputePipelineAsync({ label: 'splatEmitLod1Canopy', layout: canopyLayout, compute: { module: canopyMod, entryPoint: 'cs_emit_lod1_canopy_splats' } }),
        device.createComputePipelineAsync({ label: 'splatEmitTerrain', layout: terrainLayout, compute: { module: groundMod, entryPoint: 'cs_emit_terrain_surface_splats' } }),
        device.createComputePipelineAsync({ label: 'splatFinalizeSurf', layout: canopyLayout, compute: { module: canopyMod, entryPoint: 'cs_finalize_surface_draw' } }),
        device.createRenderPipelineAsync({
          label: 'splatSurfaceRender',
          layout: surfaceRenderLayout,
          vertex: { module: canopyMod, entryPoint: 'vs_surface_splat' },
          fragment: { module: canopyMod, entryPoint: 'fs_surface_splat', targets: [{ format }] },
          primitive: { topology: 'triangle-list', cullMode: 'none' },
          depthStencil: { format: 'depth32float', depthWriteEnabled: true, depthCompare: 'greater' },
        }),
        device.createComputePipelineAsync({ label: 'splatResetClouds', layout: cloudEmitLayout, compute: { module: cloudMod, entryPoint: 'cs_reset_clouds' } }),
        device.createComputePipelineAsync({ label: 'splatEmitClouds', layout: cloudEmitLayout, compute: { module: cloudMod, entryPoint: 'cs_emit_sky_clouds' } }),
        device.createComputePipelineAsync({ label: 'splatCloudKeys', layout: cloudEmitLayout, compute: { module: cloudMod, entryPoint: 'cs_build_cloud_sort_keys' } }),
        device.createComputePipelineAsync({ label: 'splatSortInit', layout: cloudSortLayout, compute: { module: sortMod, entryPoint: 'cs_bitonic_local_init' } }),
        device.createComputePipelineAsync({ label: 'splatSortGlobal', layout: cloudSortLayout, compute: { module: sortMod, entryPoint: 'cs_bitonic_global_step' } }),
        device.createComputePipelineAsync({ label: 'splatSortMerge', layout: cloudSortLayout, compute: { module: sortMod, entryPoint: 'cs_bitonic_local_merge' } }),
        device.createRenderPipelineAsync({
          label: 'splatCloudRender',
          layout: cloudRenderLayout,
          vertex: { module: cloudMod, entryPoint: 'vs_sky_cloud_splat' },
          fragment: {
            module: cloudMod,
            entryPoint: 'fs_sky_cloud_splat',
            targets: [{
              format,
              blend: {
                color: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' },
                alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' },
              },
            }],
          },
          primitive: { topology: 'triangle-list', cullMode: 'none' },
          depthStencil: { format: 'depth32float', depthWriteEnabled: false, depthCompare: 'greater-equal' },
        }),
      ]);

      return {
        canopyEmitBGL,
        terrainEmitBGL,
        surfaceRenderBGL,
        cloudEmitBGL,
        cloudSortBGL,
        cloudRenderBGL,
        resetSurfacePipeline,
        emitLod0CanopyPipeline,
        emitLod1CanopyPipeline,
        emitTerrainPipeline,
        finalizeSurfacePipeline,
        surfaceRenderPipeline,
        resetCloudsPipeline,
        emitCloudsPipeline,
        buildCloudKeysPipeline,
        sortLocalInitPipeline,
        sortGlobalStepPipeline,
        sortLocalMergePipeline,
        cloudRenderPipeline,
      };
    } catch (err) {
      console.error('[splats] Failed to initialize ground splat pipelines:', err);
      sharedResCache.delete(device);
      return null;
    }
  })();

  sharedResCache.set(device, promise);
  return promise;
}

function buildSurfaceBindGroups(
  device: GPUDevice,
  res: SharedGroundSplatResources,
  state: Pick<CanvasGroundSplatState, 'terrainUniformBuf' | 'surfaceEmitUniformBuf' | 'treeInstancesBuf' | 'treeIndirectBuf' | 'ringMetaBuf' | 'bakedSamplesBuf' | 'bakedLandformsBuf' | 'bakedNormalsBuf' | 'surfaceSplatsBuf' | 'surfaceCountBuf' | 'surfaceDrawArgsBuf'>
) {
  return {
    canopyEmitBG: device.createBindGroup({
      layout: res.canopyEmitBGL,
      entries: [
        { binding: 0, resource: { buffer: state.terrainUniformBuf } },
        { binding: 1, resource: { buffer: state.surfaceEmitUniformBuf } },
        { binding: 2, resource: { buffer: state.treeInstancesBuf } },
        { binding: 3, resource: { buffer: state.treeIndirectBuf } },
        { binding: 4, resource: { buffer: state.surfaceSplatsBuf } },
        { binding: 5, resource: { buffer: state.surfaceCountBuf } },
        { binding: 6, resource: { buffer: state.surfaceDrawArgsBuf } },
      ],
    }),
    terrainEmitBG: device.createBindGroup({
      layout: res.terrainEmitBGL,
      entries: [
        { binding: 0, resource: { buffer: state.terrainUniformBuf } },
        { binding: 1, resource: { buffer: state.surfaceEmitUniformBuf } },
        { binding: 2, resource: { buffer: state.ringMetaBuf } },
        { binding: 3, resource: { buffer: state.bakedSamplesBuf } },
        { binding: 4, resource: { buffer: state.bakedLandformsBuf } },
        { binding: 5, resource: { buffer: state.bakedNormalsBuf } },
        { binding: 6, resource: { buffer: state.surfaceSplatsBuf } },
        { binding: 7, resource: { buffer: state.surfaceCountBuf } },
      ],
    }),
    surfaceRenderBG: device.createBindGroup({
      layout: res.surfaceRenderBGL,
      entries: [
        { binding: 0, resource: { buffer: state.terrainUniformBuf } },
        { binding: 1, resource: { buffer: state.surfaceEmitUniformBuf } },
        { binding: 7, resource: { buffer: state.surfaceSplatsBuf } },
      ],
    }),
  };
}

function quantizeSurfaceCapacity(requested: number, deviceMaxSplats: number): number {
  const bucketed = Math.ceil(Math.max(CAPACITY_BUCKET, requested) / CAPACITY_BUCKET) * CAPACITY_BUCKET;
  return Math.min(deviceMaxSplats, bucketed);
}

export function createCanvasGroundSplatState(
  device: GPUDevice,
  res: SharedGroundSplatResources,
  terrainUniformBuf: GPUBuffer,
  treeInstancesBuf: GPUBuffer,
  treeIndirectBuf: GPUBuffer,
  ringMetaBuf: GPUBuffer,
  bakedSamplesBuf: GPUBuffer,
  bakedLandformsBuf: GPUBuffer,
  bakedNormalsBuf: GPUBuffer
): CanvasGroundSplatState {
  const maxBindBytes = device.limits?.maxStorageBufferBindingSize ?? 134_217_728;
  const deviceMaxSplats = Math.min(GROUND_SURFACE_MAX_CAPACITY, Math.floor(maxBindBytes / SURFACE_SPLAT_BYTES));
  const surfaceCapacity = quantizeSurfaceCapacity(524_288, deviceMaxSplats);

  const surfaceSplatsBuf = device.createBuffer({ label: 'groundSurfaceSplatsBuf', size: surfaceCapacity * SURFACE_SPLAT_BYTES, usage: GPUBufferUsage.STORAGE });
  const surfaceCountBuf = device.createBuffer({ label: 'groundSurfaceCountBuf', size: 16, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
  const surfaceDrawArgsBuf = device.createBuffer({ label: 'groundSurfaceDrawArgsBuf', size: 16, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.INDIRECT | GPUBufferUsage.COPY_DST });
  const surfaceEmitUniformBuf = device.createBuffer({ label: 'groundSurfaceEmitUniformBuf', size: SURFACE_UNIFORM_BYTES, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });

  const cloudsBuf = device.createBuffer({ label: 'groundSkyCloudsBuf', size: GROUND_CLOUD_SORT_MAX_CAPACITY * CLOUD_SPLAT_BYTES, usage: GPUBufferUsage.STORAGE });
  const cloudCountBuf = device.createBuffer({ label: 'groundSkyCloudCountBuf', size: 16, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
  const sortEntriesBuf = device.createBuffer({ label: 'groundCloudSortEntriesBuf', size: GROUND_CLOUD_SORT_MAX_CAPACITY * SORT_ENTRY_BYTES, usage: GPUBufferUsage.STORAGE });
  const cloudDrawArgsBuf = device.createBuffer({ label: 'groundSkyCloudDrawArgsBuf', size: 16, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.INDIRECT | GPUBufferUsage.COPY_DST });
  const cloudEmitUniformBuf = device.createBuffer({ label: 'groundSkyCloudEmitUniformBuf', size: CLOUD_UNIFORM_BYTES, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });

  const bgs = buildSurfaceBindGroups(device, res, {
    terrainUniformBuf, surfaceEmitUniformBuf, treeInstancesBuf, treeIndirectBuf,
    ringMetaBuf, bakedSamplesBuf, bakedLandformsBuf, bakedNormalsBuf,
    surfaceSplatsBuf, surfaceCountBuf, surfaceDrawArgsBuf,
  });

  const cloudEmitBG = device.createBindGroup({
    layout: res.cloudEmitBGL,
    entries: [
      { binding: 0, resource: { buffer: terrainUniformBuf } },
      { binding: 1, resource: { buffer: cloudEmitUniformBuf } },
      { binding: 2, resource: { buffer: cloudsBuf } },
      { binding: 3, resource: { buffer: cloudCountBuf } },
      { binding: 4, resource: { buffer: sortEntriesBuf } },
      { binding: 5, resource: { buffer: cloudDrawArgsBuf } },
    ],
  });
  const cloudRenderBG = device.createBindGroup({
    layout: res.cloudRenderBGL,
    entries: [
      { binding: 0, resource: { buffer: terrainUniformBuf } },
      { binding: 1, resource: { buffer: cloudEmitUniformBuf } },
      { binding: 6, resource: { buffer: cloudsBuf } },
      { binding: 7, resource: { buffer: sortEntriesBuf } },
    ],
  });

  const surfaceStaging = new ArrayBuffer(SURFACE_UNIFORM_BYTES);
  const cloudStaging = new ArrayBuffer(CLOUD_UNIFORM_BYTES);

  return {
    deviceMaxSplats, terrainUniformBuf, treeInstancesBuf, treeIndirectBuf,
    ringMetaBuf, bakedSamplesBuf, bakedLandformsBuf, bakedNormalsBuf,
    surfaceCapacity, surfaceSplatsBuf, surfaceCountBuf, surfaceDrawArgsBuf, surfaceEmitUniformBuf,
    surfaceStaging, surfaceU32: new Uint32Array(surfaceStaging), surfaceF32: new Float32Array(surfaceStaging),
    ...bgs,
    cloudsBuf, cloudCountBuf, sortEntriesBuf, cloudDrawArgsBuf, cloudEmitUniformBuf,
    cloudStaging, cloudU32: new Uint32Array(cloudStaging), cloudF32: new Float32Array(cloudStaging),
    cloudEmitBG, cloudRenderBG,
    sortStageBufs: new Map(), sortStageBGs: new Map(),
    lastSurfaceEmitKey: '', lastSurfCamX: Infinity, lastSurfCamY: Infinity, lastSurfCamZ: Infinity,
    lastSurfFwdX: 0, lastSurfFwdY: 0, lastSurfFwdZ: 1,
    lastCloudEmitKey: '', lastCloudCamX: Infinity, lastCloudCamY: Infinity, lastCloudCamZ: Infinity,
    lastCloudFwdX: 0, lastCloudFwdY: 0, lastCloudFwdZ: 1, lastCloudSortN: 0,
  };
}

function getSortStageBG(device: GPUDevice, state: CanvasGroundSplatState, sortBGL: GPUBindGroupLayout, sortN: number, k: number, j: number): GPUBindGroup {
  const key = `${sortN}:${k}:${j}`;
  const cached = state.sortStageBGs.get(key);
  if (cached) return cached;
  const buf = device.createBuffer({ label: `cloudSort-${key}`, size: 16, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  device.queue.writeBuffer(buf, 0, new Uint32Array([sortN, k, j, 0]));
  const bg = device.createBindGroup({ layout: sortBGL, entries: [{ binding: 0, resource: { buffer: buf } }, { binding: 1, resource: { buffer: state.sortEntriesBuf } }] });
  state.sortStageBufs.set(key, buf);
  state.sortStageBGs.set(key, bg);
  return bg;
}

export interface DispatchGroundSplatsArgs {
  splatMode: VolumetricSplatsMode;
  budget: SplatTierBudget;
  splatSizeScale: number;
  cloudCoverage: number;
  cloudQualityInt: number;
  cloudColorRgb: readonly [number, number, number];
  planetRadiusM: number;
  hasBiosphere: boolean;
  hasLiquid: boolean;
  isMolten: boolean;
  isNoSurface: boolean;
  displayLayer: number;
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
  const desiredCap = quantizeSurfaceCapacity(args.budget.surfaceSplatBudget, state.deviceMaxSplats);
  let capacityChanged = false;
  if (desiredCap > state.surfaceCapacity) {
    state.surfaceSplatsBuf.destroy();
    state.surfaceCapacity = desiredCap;
    state.surfaceSplatsBuf = device.createBuffer({ label: 'groundSurfaceSplatsBuf', size: desiredCap * SURFACE_SPLAT_BYTES, usage: GPUBufferUsage.STORAGE });
    Object.assign(state, buildSurfaceBindGroups(device, res, state));
    capacityChanged = true;
  }

  const maxSplats = Math.min(state.surfaceCapacity, args.budget.surfaceSplatBudget);
  const fullTerrain = args.splatMode === 'full' && !args.isNoSurface && args.displayLayer === 0;
  const ringCount = fullTerrain ? 6 : args.isNoSurface ? 0 : 2;
  const subDiv = fullTerrain ? args.budget.terrainSubDiv : Math.max(2, Math.min(6, Math.round(Math.sqrt(args.budget.grassTuftsPerCell))));

  const surfKey = [
    args.planetSeed, args.scatterVersion, args.splatMode, maxSplats, subDiv,
    args.budget.lod0PuffsPerTree, args.budget.lod1PuffsPerTree, args.budget.grassTuftsPerCell,
    args.splatSizeScale.toFixed(2), fullTerrain ? 1 : 0, Math.floor(args.timeSec * 3),
  ].join('|');

  const surfMove = Number.isFinite(state.lastSurfCamX) ? Math.hypot(args.camPos[0] - state.lastSurfCamX, args.camPos[1] - state.lastSurfCamY, args.camPos[2] - state.lastSurfCamZ) : Infinity;
  const surfDot = args.camFwd[0] * state.lastSurfFwdX + args.camFwd[1] * state.lastSurfFwdY + args.camFwd[2] * state.lastSurfFwdZ;
  const needSurfaceEmit = capacityChanged || args.forceEmit || surfKey !== state.lastSurfaceEmitKey || surfMove > 2.5 || surfDot < 0.9945;

  const t0 = performance.now();
  let lastEmitMs: number | undefined;
  if (needSurfaceEmit) {
    const u32 = state.surfaceU32;
    const f32 = state.surfaceF32;
    u32[0] = maxSplats;
    u32[1] = Math.floor(maxSplats * (fullTerrain ? 0.35 : 0.72)); // guaranteed foreground LOD0 canopy reserve
    u32[2] = subDiv;
    u32[3] = args.budget.grassTuftsPerCell;
    u32[4] = args.budget.lod0PuffsPerTree;
    u32[5] = args.budget.lod1PuffsPerTree;
    u32[6] = fullTerrain ? 1 : 0;
    u32[7] = ringCount;
    f32[8] = args.cloudCoverage;
    f32[9] = args.timeSec;
    f32[10] = args.splatSizeScale;
    f32[11] = args.lodDistanceScale;
    f32[12] = args.hasBiosphere ? 1 : 0;
    f32[13] = args.hasLiquid ? 1 : 0;
    f32[14] = args.isMolten ? 1 : 0;
    f32[15] = args.isNoSurface ? 1 : 0;
    device.queue.writeBuffer(state.surfaceEmitUniformBuf, 0, state.surfaceStaging);

    const pReset = enc.beginComputePass();
    pReset.setPipeline(res.resetSurfacePipeline);
    pReset.setBindGroup(0, state.canopyEmitBG);
    pReset.dispatchWorkgroups(1, 1, 1);
    pReset.end();

    const treeWG = Math.ceil(TREE_MAX_PER_ARCHETYPE / 64);
    if (args.hasBiosphere && !args.isMolten && !args.isNoSurface) {
      const pLod0 = enc.beginComputePass();
      pLod0.setPipeline(res.emitLod0CanopyPipeline);
      pLod0.setBindGroup(0, state.canopyEmitBG);
      pLod0.dispatchWorkgroups(treeWG, TREE_ARCHETYPE_COUNT, 1);
      pLod0.end();

      const pLod1 = enc.beginComputePass();
      pLod1.setPipeline(res.emitLod1CanopyPipeline);
      pLod1.setBindGroup(0, state.canopyEmitBG);
      pLod1.dispatchWorkgroups(treeWG, TREE_ARCHETYPE_COUNT, 1);
      pLod1.end();
    }

    if (ringCount > 0) {
      const axisWG = Math.ceil((64 * subDiv) / 8);
      const pTerr = enc.beginComputePass();
      pTerr.setPipeline(res.emitTerrainPipeline);
      pTerr.setBindGroup(0, state.terrainEmitBG);
      pTerr.dispatchWorkgroups(axisWG, axisWG, ringCount);
      pTerr.end();
    }

    const pFin = enc.beginComputePass();
    pFin.setPipeline(res.finalizeSurfacePipeline);
    pFin.setBindGroup(0, state.canopyEmitBG);
    pFin.dispatchWorkgroups(1, 1, 1);
    pFin.end();

    state.lastSurfaceEmitKey = surfKey;
    state.lastSurfCamX = args.camPos[0]; state.lastSurfCamY = args.camPos[1]; state.lastSurfCamZ = args.camPos[2];
    state.lastSurfFwdX = args.camFwd[0]; state.lastSurfFwdY = args.camFwd[1]; state.lastSurfFwdZ = args.camFwd[2];
    lastEmitMs = performance.now() - t0;
  }

  // Dedicated high-altitude sorted volumetric sky clouds
  const sortN = Math.min(GROUND_CLOUD_SORT_MAX_CAPACITY, Math.max(SORT_LOCAL_TILE, args.budget.groundSortCapacity));
  const cloudKey = [args.planetSeed, sortN, args.budget.groundSkyCloudSplats, args.cloudQualityInt, Math.round(args.cloudCoverage * 20), Math.floor(args.timeSec * 2), args.splatSizeScale.toFixed(2)].join('|');
  const needCloudEmit = args.forceEmit || cloudKey !== state.lastCloudEmitKey;
  const cloudDot = args.camFwd[0] * state.lastCloudFwdX + args.camFwd[1] * state.lastCloudFwdY + args.camFwd[2] * state.lastCloudFwdZ;
  const needCloudSort = needCloudEmit || cloudDot < 0.9986 || state.lastCloudSortN !== sortN;

  let lastSortMs: number | undefined;
  if (args.budget.groundSkyCloudSplats > 0 && args.cloudQualityInt > 0 && args.cloudCoverage > 0.02 && (needCloudEmit || needCloudSort)) {
    const tSort = performance.now();
    const cu = state.cloudU32;
    const cf = state.cloudF32;
    cu[0] = args.budget.groundSkyCloudSplats; cu[1] = sortN; cu[2] = args.cloudQualityInt; cu[3] = 0;
    cf[4] = args.cloudCoverage; cf[5] = args.timeSec; cf[6] = args.splatSizeScale; cf[7] = args.planetRadiusM;
    cf[8] = args.cloudColorRgb[0]; cf[9] = args.cloudColorRgb[1]; cf[10] = args.cloudColorRgb[2]; cf[11] = 0;
    device.queue.writeBuffer(state.cloudEmitUniformBuf, 0, state.cloudStaging);

    if (needCloudEmit) {
      const pCR = enc.beginComputePass();
      pCR.setPipeline(res.resetCloudsPipeline); pCR.setBindGroup(0, state.cloudEmitBG); pCR.dispatchWorkgroups(1, 1, 1); pCR.end();
      const pCE = enc.beginComputePass();
      pCE.setPipeline(res.emitCloudsPipeline); pCE.setBindGroup(0, state.cloudEmitBG); pCE.dispatchWorkgroups(Math.ceil(args.budget.groundSkyCloudSplats / 64), 1, 1); pCE.end();
      state.lastCloudEmitKey = cloudKey;
    }

    const pK = enc.beginComputePass();
    pK.setPipeline(res.buildCloudKeysPipeline); pK.setBindGroup(0, state.cloudEmitBG); pK.dispatchWorkgroups(Math.ceil(sortN / 256), 1, 1); pK.end();

    const numTiles = Math.ceil(sortN / SORT_LOCAL_TILE);
    const numPairs = Math.ceil((sortN >> 1) / 256);
    const sp = enc.beginComputePass();
    sp.setPipeline(res.sortLocalInitPipeline); sp.setBindGroup(0, getSortStageBG(device, state, res.cloudSortBGL, sortN, SORT_LOCAL_TILE, 1)); sp.dispatchWorkgroups(numTiles, 1, 1);
    for (let k = SORT_LOCAL_TILE << 1; k <= sortN; k <<= 1) {
      for (let j = k >> 1; j >= SORT_LOCAL_TILE; j >>= 1) {
        sp.setPipeline(res.sortGlobalStepPipeline); sp.setBindGroup(0, getSortStageBG(device, state, res.cloudSortBGL, sortN, k, j)); sp.dispatchWorkgroups(numPairs, 1, 1);
      }
      sp.setPipeline(res.sortLocalMergePipeline); sp.setBindGroup(0, getSortStageBG(device, state, res.cloudSortBGL, sortN, k, SORT_LOCAL_TILE >> 1)); sp.dispatchWorkgroups(numTiles, 1, 1);
    }
    sp.end();

    state.lastCloudCamX = args.camPos[0]; state.lastCloudCamY = args.camPos[1]; state.lastCloudCamZ = args.camPos[2];
    state.lastCloudFwdX = args.camFwd[0]; state.lastCloudFwdY = args.camFwd[1]; state.lastCloudFwdZ = args.camFwd[2];
    state.lastCloudSortN = sortN;
    lastSortMs = performance.now() - tSort;
  }

  if (lastEmitMs !== undefined || lastSortMs !== undefined) {
    reportSplatTelemetry({
      groundSurfaceSplats: maxSplats,
      groundCanopySplats: Math.floor(maxSplats * (fullTerrain ? 0.35 : 0.72)),
      groundSkySplats: args.budget.groundSkyCloudSplats,
      groundSortCapacity: sortN,
      vramEstimateMb: Math.max(1, Math.round((state.surfaceCapacity * SURFACE_SPLAT_BYTES) / (1024 * 1024))),
      ...(lastEmitMs !== undefined ? { lastEmitMs } : {}),
      ...(lastSortMs !== undefined ? { lastSortMs } : {}),
    });
  }
}

export function encodeSurfaceSplatDraws(pass: GPURenderPassEncoder, res: SharedGroundSplatResources, state: CanvasGroundSplatState): void {
  pass.setPipeline(res.surfaceRenderPipeline);
  pass.setBindGroup(0, state.surfaceRenderBG);
  pass.drawIndirect(state.surfaceDrawArgsBuf, 0);
}

export function encodeSkyCloudSplatDraws(pass: GPURenderPassEncoder, res: SharedGroundSplatResources, state: CanvasGroundSplatState): void {
  pass.setPipeline(res.cloudRenderPipeline);
  pass.setBindGroup(0, state.cloudRenderBG);
  pass.drawIndirect(state.cloudDrawArgsBuf, 0);
}

/** Backwards-compatible helper drawing surface then sky clouds. */
export function encodeGroundSplatDraws(pass: GPURenderPassEncoder, res: SharedGroundSplatResources, state: CanvasGroundSplatState): void {
  encodeSurfaceSplatDraws(pass, res, state);
  encodeSkyCloudSplatDraws(pass, res, state);
}

export function destroyCanvasGroundSplatState(state: CanvasGroundSplatState): void {
  state.surfaceSplatsBuf.destroy();
  state.surfaceCountBuf.destroy();
  state.surfaceDrawArgsBuf.destroy();
  state.surfaceEmitUniformBuf.destroy();
  state.cloudsBuf.destroy();
  state.cloudCountBuf.destroy();
  state.sortEntriesBuf.destroy();
  state.cloudDrawArgsBuf.destroy();
  state.cloudEmitUniformBuf.destroy();
  state.sortStageBufs.forEach((b) => b.destroy());
  state.sortStageBufs.clear();
  state.sortStageBGs.clear();
}
