/**
 * Zook Astro — Hybrid 11-Ring Polygonal Clipmap + Local 3D SDF Terrain Pipeline Manager
 *
 * Manages shared WebGPU compute/render pipelines and per-canvas buffers for:
 *   1. 11-ring SDF acceleration grid (`cs_bake_sdf_accel`, `cs_build_sdf_bounds`)
 *   2. 5×5 local 3D SDF floor, ceiling & wall-collision probe (`cs_probe_sdf`)
 *   3. Pass 1A: Watertight 11-ring hardware-rasterized polygonal clipmap (`vs_poly_terrain`/`fs_poly_terrain`)
 *   4. Pass 1B: Local 3D SDF steep-cliff overlay (`vs_sdf`/`fs_sdf_local`)
 *   5. Pass 2: Fullscreen Reverse-Z analytical sea-level water shader (reads `depthTex`)
 */

import samplePlanetWgsl from './samplePlanet.wgsl?raw';
import planetCellNoiseWgsl from './planetCellNoise.wgsl?raw';
import terrainGroundMaterialsWgsl from './terrainGroundMaterials.wgsl?raw';
import terrainCityFieldWgsl from './terrainCityField.wgsl?raw';
import terrainSdfFieldWgsl from './terrainSdfField.wgsl?raw';
import terrainCloudFieldWgsl from './terrainCloudField.wgsl?raw';
import terrainSdfAccelWgsl from './terrainSdfAccel.wgsl?raw';
import terrainSdfRaymarchWgsl from './terrainSdfRaymarch.wgsl?raw';
import terrainWaterWgsl from './terrainWater.wgsl?raw';
import type { SharedPlanetGpuDevice } from './sharedPlanetGpu';
import {
  SDF_ACCEL_GRID_N,
  SDF_ACCEL_RING_COUNT,
  SDF_ACCEL_STRIDE,
  SDF_ACCEL_TOTAL_VERTS,
  SDF_BAKE_UNIFORMS_BYTE_LENGTH,
  SDF_PROBE_BYTE_LENGTH,
  SDF_RAY_UNIFORMS_BYTE_LENGTH,
  SDF_RING_META_BYTE_LENGTH,
  packSdfBakeUniforms,
  packSdfRayUniforms,
  packSdfRingMeta,
  type SdfAccelRingState,
  type SdfBakeUniformInputs,
  type SdfRayUniformInputs,
} from './terrainSdfAccel';

export type SdfShaderCompiler = (
  device: GPUDevice,
  label: string,
  code: string
) => Promise<GPUShaderModule>;

const POLY_VERTS_PER_RING = SDF_ACCEL_GRID_N * SDF_ACCEL_GRID_N * 6; // 24,576

export interface SharedTerrainSdfResources {
  device: GPUDevice;
  format: GPUTextureFormat;
  terrainDrawBGL: GPUBindGroupLayout;
  bakeAccelPipeline: GPUComputePipeline;
  buildBoundsPipeline: GPUComputePipeline;
  probeSdfPipeline: GPUComputePipeline;
  polyTerrainPipeline: GPURenderPipeline;
  localSdfPipeline: GPURenderPipeline;
  waterPipeline: GPURenderPipeline;
}

export interface CanvasTerrainSdfState {
  device: GPUDevice;
  format: GPUTextureFormat;
  terrainUniformBuf: GPUBuffer;
  settlementBuf: GPUBuffer;
  bakeUniformBuf: GPUBuffer;
  rayUniformBuf: GPUBuffer;
  sdfRingMetaBuf: GPUBuffer;
  sdfAccelBoundsBuf: GPUBuffer;
  sdfAccelClimateBuf: GPUBuffer;
  sdfAccelLandformBuf: GPUBuffer;
  sdfBaseHeightScratchBuf: GPUBuffer;
  sdfProbeGpuBuf: GPUBuffer;
  sdfProbeReadBuf: GPUBuffer;
  bakeAccelBG: GPUBindGroup;
  buildBoundsBG: GPUBindGroup;
  probeSdfBG: GPUBindGroup;
  terrainDrawBG: GPUBindGroup;
  waterBG: GPUBindGroup | null;
  cachedWaterDepthView: GPUTextureView | null;
  bakeStaging: ArrayBuffer;
  bakeF32: Float32Array;
  bakeU32: Uint32Array;
  bakeI32: Int32Array;
  ringMetaStaging: ArrayBuffer;
  ringMetaF32: Float32Array;
  ringMetaU32: Uint32Array;
  rayStaging: ArrayBuffer;
  rayF32: Float32Array;
  probeReadInFlight: boolean;
  destroyed: boolean;
}

export interface SdfComputeDispatchOpts {
  anyRingsDirty: boolean;
  runProbe: boolean;
  copyProbeToReadback: boolean;
}

const TRI_NONE: GPUPrimitiveState = { topology: 'triangle-list', cullMode: 'none' };
const REV_Z_DEPTH: GPUDepthStencilState = {
  format: 'depth32float',
  depthWriteEnabled: true,
  depthCompare: 'greater-equal',
};

function makeBuf(device: GPUDevice, label: string, size: number, usage: GPUBufferUsageFlags): GPUBuffer {
  return device.createBuffer({ label, size, usage });
}

function bufEntries(pairs: ReadonlyArray<readonly [number, GPUBuffer]>): GPUBindGroupEntry[] {
  return pairs.map(([binding, buffer]) => ({ binding, resource: { buffer } }));
}

export async function createSharedTerrainSdfResources(
  ctx: SharedPlanetGpuDevice,
  compileShader: SdfShaderCompiler
): Promise<SharedTerrainSdfResources> {
  const { device, format } = ctx;
  const baseHeader = `${samplePlanetWgsl}\n${planetCellNoiseWgsl}\n${terrainCityFieldWgsl}`;
  const [accelMod, terrainMod, waterMod] = await Promise.all([
    compileShader(device, 'terrainSdfAccelModule', `${baseHeader}\n${terrainSdfFieldWgsl}\n${terrainSdfAccelWgsl}`),
    compileShader(
      device,
      'terrainHybridModule',
      `${samplePlanetWgsl}\n${planetCellNoiseWgsl}\n${terrainGroundMaterialsWgsl}\n${terrainCityFieldWgsl}\n${terrainSdfFieldWgsl}\n${terrainCloudFieldWgsl}\n${terrainSdfRaymarchWgsl}`
    ),
    compileShader(device, 'terrainWaterModule', `${baseHeader}\n${terrainSdfFieldWgsl}\n${terrainCloudFieldWgsl}\n${terrainWaterWgsl}`),
  ]);

  const VF = GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT;
  const F = GPUShaderStage.FRAGMENT;
  const terrainDrawBGL = device.createBindGroupLayout({
    label: 'terrainHybridDrawBGL',
    entries: [
      { binding: 0, visibility: VF, buffer: { type: 'uniform' } },
      { binding: 1, visibility: F, buffer: { type: 'uniform' } },
      { binding: 2, visibility: VF, buffer: { type: 'read-only-storage' } },
      { binding: 3, visibility: VF, buffer: { type: 'read-only-storage' } },
      { binding: 4, visibility: F, buffer: { type: 'read-only-storage' } },
      { binding: 5, visibility: F, buffer: { type: 'read-only-storage' } },
      { binding: 6, visibility: VF, buffer: { type: 'read-only-storage' } },
    ],
  });
  const terrainDrawLayout = device.createPipelineLayout({
    label: 'terrainHybridDrawLayout',
    bindGroupLayouts: [terrainDrawBGL],
  });

  const [
    bakeAccelPipeline,
    buildBoundsPipeline,
    probeSdfPipeline,
    polyTerrainPipeline,
    localSdfPipeline,
    waterPipeline,
  ] = await Promise.all([
    device.createComputePipelineAsync({ label: 'terrainSdfBakeAccelPipeline', layout: 'auto', compute: { module: accelMod, entryPoint: 'cs_bake_sdf_accel' } }),
    device.createComputePipelineAsync({ label: 'terrainSdfBuildBoundsPipeline', layout: 'auto', compute: { module: accelMod, entryPoint: 'cs_build_sdf_bounds' } }),
    device.createComputePipelineAsync({ label: 'terrainSdfProbePipeline', layout: 'auto', compute: { module: accelMod, entryPoint: 'cs_probe_sdf' } }),
    device.createRenderPipelineAsync({
      label: 'terrainPolyClipmapPipeline',
      layout: terrainDrawLayout,
      vertex: { module: terrainMod, entryPoint: 'vs_poly_terrain' },
      fragment: { module: terrainMod, entryPoint: 'fs_poly_terrain', targets: [{ format }] },
      primitive: TRI_NONE,
      depthStencil: REV_Z_DEPTH,
    }),
    device.createRenderPipelineAsync({
      label: 'terrainLocalSdfPipeline',
      layout: terrainDrawLayout,
      vertex: { module: terrainMod, entryPoint: 'vs_sdf' },
      fragment: { module: terrainMod, entryPoint: 'fs_sdf_local', targets: [{ format }] },
      primitive: TRI_NONE,
      depthStencil: REV_Z_DEPTH,
    }),
    device.createRenderPipelineAsync({
      label: 'terrainWaterAnalyticalPipeline',
      layout: 'auto',
      vertex: { module: waterMod, entryPoint: 'vs_water' },
      fragment: {
        module: waterMod,
        entryPoint: 'fs_water',
        targets: [{
          format,
          blend: {
            color: { srcFactor: 'src-alpha', dstFactor: 'one-minus-src-alpha', operation: 'add' },
            alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' },
          },
        }],
      },
      primitive: TRI_NONE,
    }),
  ]);

  return {
    device,
    format,
    terrainDrawBGL,
    bakeAccelPipeline,
    buildBoundsPipeline,
    probeSdfPipeline,
    polyTerrainPipeline,
    localSdfPipeline,
    waterPipeline,
  };
}

export function createCanvasTerrainSdfState(
  device: GPUDevice,
  format: GPUTextureFormat,
  res: SharedTerrainSdfResources,
  terrainUniformBuf: GPUBuffer,
  settlementBuf: GPUBuffer
): CanvasTerrainSdfState {
  const U = GPUBufferUsage;
  const bakeUniformBuf = makeBuf(device, 'terrainSdfBakeUniformBuf', SDF_BAKE_UNIFORMS_BYTE_LENGTH, U.UNIFORM | U.COPY_DST);
  const rayUniformBuf = makeBuf(device, 'terrainSdfRayUniformBuf', SDF_RAY_UNIFORMS_BYTE_LENGTH, U.UNIFORM | U.COPY_DST);
  const sdfRingMetaBuf = makeBuf(device, 'terrainSdfRingMetaBuf', SDF_RING_META_BYTE_LENGTH, U.STORAGE | U.COPY_DST);
  const sdfAccelBoundsBuf = makeBuf(device, 'terrainSdfAccelBoundsBuf', SDF_ACCEL_TOTAL_VERTS * 16, U.STORAGE);
  const sdfAccelClimateBuf = makeBuf(device, 'terrainSdfAccelClimateBuf', SDF_ACCEL_TOTAL_VERTS * 16, U.STORAGE);
  const sdfAccelLandformBuf = makeBuf(device, 'terrainSdfAccelLandformBuf', SDF_ACCEL_TOTAL_VERTS * 16, U.STORAGE);
  const sdfBaseHeightScratchBuf = makeBuf(device, 'terrainSdfBaseHeightScratchBuf', SDF_ACCEL_TOTAL_VERTS * 4, U.STORAGE);
  const sdfProbeGpuBuf = makeBuf(device, 'terrainSdfProbeGpuBuf', SDF_PROBE_BYTE_LENGTH, U.STORAGE | U.COPY_SRC);
  const sdfProbeReadBuf = makeBuf(device, 'terrainSdfProbeReadBuf', SDF_PROBE_BYTE_LENGTH, U.MAP_READ | U.COPY_DST);

  const bakeAccelBG = device.createBindGroup({
    layout: res.bakeAccelPipeline.getBindGroupLayout(0),
    entries: bufEntries([
      [0, bakeUniformBuf], [1, sdfRingMetaBuf], [2, sdfAccelBoundsBuf],
      [3, sdfAccelClimateBuf], [4, sdfAccelLandformBuf], [5, sdfBaseHeightScratchBuf],
    ]),
  });
  const buildBoundsBG = device.createBindGroup({
    layout: res.buildBoundsPipeline.getBindGroupLayout(0),
    entries: bufEntries([
      [0, bakeUniformBuf], [1, sdfRingMetaBuf], [2, sdfAccelBoundsBuf],
      [3, sdfAccelClimateBuf], [5, sdfBaseHeightScratchBuf], [7, settlementBuf],
    ]),
  });
  const probeSdfBG = device.createBindGroup({
    layout: res.probeSdfPipeline.getBindGroupLayout(0),
    entries: bufEntries([
      [0, bakeUniformBuf], [1, sdfRingMetaBuf], [2, sdfAccelBoundsBuf],
      [3, sdfAccelClimateBuf], [6, sdfProbeGpuBuf],
    ]),
  });
  const terrainDrawBG = device.createBindGroup({
    layout: res.terrainDrawBGL,
    entries: bufEntries([
      [0, terrainUniformBuf], [1, rayUniformBuf], [2, sdfRingMetaBuf],
      [3, sdfAccelBoundsBuf], [4, sdfAccelClimateBuf], [5, sdfAccelLandformBuf], [6, settlementBuf],
    ]),
  });

  const bakeStaging = new ArrayBuffer(SDF_BAKE_UNIFORMS_BYTE_LENGTH);
  const ringMetaStaging = new ArrayBuffer(SDF_RING_META_BYTE_LENGTH);
  const rayStaging = new ArrayBuffer(SDF_RAY_UNIFORMS_BYTE_LENGTH);

  return {
    device,
    format,
    terrainUniformBuf,
    settlementBuf,
    bakeUniformBuf,
    rayUniformBuf,
    sdfRingMetaBuf,
    sdfAccelBoundsBuf,
    sdfAccelClimateBuf,
    sdfAccelLandformBuf,
    sdfBaseHeightScratchBuf,
    sdfProbeGpuBuf,
    sdfProbeReadBuf,
    bakeAccelBG,
    buildBoundsBG,
    probeSdfBG,
    terrainDrawBG,
    waterBG: null,
    cachedWaterDepthView: null,
    bakeStaging,
    bakeF32: new Float32Array(bakeStaging),
    bakeU32: new Uint32Array(bakeStaging),
    bakeI32: new Int32Array(bakeStaging),
    ringMetaStaging,
    ringMetaF32: new Float32Array(ringMetaStaging),
    ringMetaU32: new Uint32Array(ringMetaStaging),
    rayStaging,
    rayF32: new Float32Array(rayStaging),
    probeReadInFlight: false,
    destroyed: false,
  };
}

/** Retained as a lightweight pass-through since the hybrid renderer runs at native resolution. */
export function ensureSdfOffscreenTargets(
  _state: CanvasTerrainSdfState,
  _res: SharedTerrainSdfResources,
  fullW: number,
  fullH: number,
  _resolutionScale: number
): { useOffscreen: boolean; renderW: number; renderH: number } {
  return { useOffscreen: false, renderW: fullW, renderH: fullH };
}

export function writeSdfFrameUniforms(
  state: CanvasTerrainSdfState,
  rayInputs: SdfRayUniformInputs,
  bakeInputs?: SdfBakeUniformInputs | null,
  planetParamsU32?: Uint32Array | null,
  rings?: ReadonlyArray<SdfAccelRingState> | null
): void {
  packSdfRayUniforms(rayInputs, state.rayF32);
  state.device.queue.writeBuffer(state.rayUniformBuf, 0, state.rayStaging);
  if (bakeInputs && planetParamsU32) {
    packSdfBakeUniforms(bakeInputs, planetParamsU32, state.bakeF32, state.bakeU32, state.bakeI32);
    state.device.queue.writeBuffer(state.bakeUniformBuf, 0, state.bakeStaging);
  }
  if (rings) {
    packSdfRingMeta(rings, state.ringMetaF32, state.ringMetaU32);
    state.device.queue.writeBuffer(state.sdfRingMetaBuf, 0, state.ringMetaStaging);
  }
}

export function encodeCompute(
  enc: GPUCommandEncoder,
  res: SharedTerrainSdfResources,
  state: CanvasTerrainSdfState,
  opts: SdfComputeDispatchOpts
): void {
  if (opts.anyRingsDirty) {
    const wg = Math.ceil(SDF_ACCEL_STRIDE / 8); // 9
    const bakePass = enc.beginComputePass({ label: 'sdfBakeAccelPass' });
    bakePass.setPipeline(res.bakeAccelPipeline);
    bakePass.setBindGroup(0, state.bakeAccelBG);
    bakePass.dispatchWorkgroups(wg, wg, SDF_ACCEL_RING_COUNT);
    bakePass.end();

    const boundsPass = enc.beginComputePass({ label: 'sdfBuildBoundsPass' });
    boundsPass.setPipeline(res.buildBoundsPipeline);
    boundsPass.setBindGroup(0, state.buildBoundsBG);
    boundsPass.dispatchWorkgroups(wg, wg, SDF_ACCEL_RING_COUNT);
    boundsPass.end();
  }
  if (opts.runProbe) {
    const probePass = enc.beginComputePass({ label: 'sdfProbePass' });
    probePass.setPipeline(res.probeSdfPipeline);
    probePass.setBindGroup(0, state.probeSdfBG);
    probePass.dispatchWorkgroups(1, 1, 1);
    probePass.end();
    if (opts.copyProbeToReadback && !state.probeReadInFlight) {
      enc.copyBufferToBuffer(state.sdfProbeGpuBuf, 0, state.sdfProbeReadBuf, 0, SDF_PROBE_BYTE_LENGTH);
    }
  }
}

/** Retained as a no-op export for API compatibility. */
export function encodeOffscreenPass(
  _enc: GPUCommandEncoder,
  _res: SharedTerrainSdfResources,
  _state: CanvasTerrainSdfState
): void {}

export function encodeTerrainDraw(
  pass: GPURenderPassEncoder,
  res: SharedTerrainSdfResources,
  state: CanvasTerrainSdfState,
  enableLocalSdf: boolean
): void {
  // Pass 1A: Watertight 11-ring hardware-rasterized polygonal clipmap base (0..131 km)
  pass.setPipeline(res.polyTerrainPipeline);
  pass.setBindGroup(0, state.terrainDrawBG);
  pass.draw(POLY_VERTS_PER_RING, SDF_ACCEL_RING_COUNT);

  // Pass 1B: Optional near-field 3D SDF cliff buttress/ledge overlay
  if (enableLocalSdf) {
    pass.setPipeline(res.localSdfPipeline);
    pass.setBindGroup(0, state.terrainDrawBG);
    pass.draw(3);
  }
}

export function encodeWaterPass(
  enc: GPUCommandEncoder,
  res: SharedTerrainSdfResources,
  state: CanvasTerrainSdfState,
  swapchainView: GPUTextureView,
  depthTexView: GPUTextureView
): void {
  if (!state.waterBG || state.cachedWaterDepthView !== depthTexView) {
    state.waterBG = state.device.createBindGroup({
      layout: res.waterPipeline.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: state.terrainUniformBuf } },
        { binding: 1, resource: { buffer: state.rayUniformBuf } },
        { binding: 2, resource: depthTexView },
        { binding: 3, resource: { buffer: state.sdfRingMetaBuf } },
        { binding: 4, resource: { buffer: state.sdfAccelBoundsBuf } },
        { binding: 5, resource: { buffer: state.sdfAccelClimateBuf } },
        { binding: 6, resource: { buffer: state.settlementBuf } },
      ],
    });
    state.cachedWaterDepthView = depthTexView;
  }
  const pass = enc.beginRenderPass({
    label: 'analyticalWaterPass',
    colorAttachments: [{ view: swapchainView, loadOp: 'load', storeOp: 'store' }],
  });
  pass.setPipeline(res.waterPipeline);
  pass.setBindGroup(0, state.waterBG);
  pass.draw(3);
  pass.end();
}

export function destroyCanvasTerrainSdfState(state: CanvasTerrainSdfState): void {
  state.destroyed = true;
  try { state.sdfProbeReadBuf.unmap(); } catch {}
  for (const r of [
    state.bakeUniformBuf, state.rayUniformBuf,
    state.sdfRingMetaBuf, state.sdfAccelBoundsBuf, state.sdfAccelClimateBuf,
    state.sdfAccelLandformBuf, state.sdfBaseHeightScratchBuf, state.sdfProbeGpuBuf, state.sdfProbeReadBuf,
  ]) {
    r?.destroy();
  }
}
