/**
 * Zook Astro — Raw-WebGPU 3DGS EWA Projection & 3-Pass 8-Bit LSD Radix Sort Driver
 *
 * Manages SoA splat buffers (strictly `<= 128 MiB` at 4M splats), explicit bind
 * groups, EWA 3D-to-2D covariance projection, indirect 3-pass radix sort, and
 * soft premultiplied-alpha Reverse-Z rendering.
 */

import type { GroundSplatBindGroupLayouts } from './terrainSplatLayouts';

export const SPLAT_POS_SHAPE_BYTES = 16;         // vec4<f32>
export const SPLAT_ATTR_BYTES = 32;              // vec4<f32> + vec4<u32>
export const PROJECTED_SPLAT_BYTES = 32;         // 8 x 4 B
export const SPLAT_TOTAL_BYTES_PER_SPLAT = 96;   // 16 + 32 + 32 + 16 (keys/vals ping-pong)
export const MAX_SPLAT_DRIVER_CAPACITY = 20_000_000;

const EWA_UNIFORM_BYTES = 192;
const RENDER_UNIFORM_BYTES = 32;
const RADIX_EPWG = 2048;
const SCAN_TILE = 512;
const SMALL_CAPACITY_BUCKET = 262_144;
const LARGE_CAPACITY_BUCKET = 524_288;
const LARGE_BUCKET_THRESHOLD = 2_097_152;

export function computeDeviceMaxSplats(
  device: GPUDevice,
  cap = MAX_SPLAT_DRIVER_CAPACITY
): number {
  const maxBindBytes = device.limits?.maxStorageBufferBindingSize ?? 134_217_728;
  return Math.max(
    SMALL_CAPACITY_BUCKET,
    Math.min(cap, Math.floor(maxBindBytes / SPLAT_ATTR_BYTES))
  );
}

export function quantizeSplatCapacity(requested: number, deviceMaxSplats: number): number {
  const clampedReq = Math.max(SMALL_CAPACITY_BUCKET, requested);
  const bucket = clampedReq > LARGE_BUCKET_THRESHOLD ? LARGE_CAPACITY_BUCKET : SMALL_CAPACITY_BUCKET;
  return Math.min(deviceMaxSplats, Math.ceil(clampedReq / bucket) * bucket);
}

export interface SplatSortPipelines {
  resetEmittedPipeline: GPUComputePipeline;
  prepareProjectPipeline: GPUComputePipeline;
  ewaProjectPipeline: GPUComputePipeline;
  finalizeProjectionPipeline: GPUComputePipeline;
  radixHistPipeline: GPUComputePipeline;
  prefixScan512Pipeline: GPUComputePipeline;
  prefixAdd512Pipeline: GPUComputePipeline;
  radixReorderPipeline: GPUComputePipeline;
  splatRenderPipeline: GPURenderPipeline;
}

export interface SplatSortDriverState {
  capacity: number;
  splatPosShapeBuf: GPUBuffer;
  splatAttrsBuf: GPUBuffer;
  emittedCountBuf: GPUBuffer;
  projectedSplatsBuf: GPUBuffer;
  sortKeysABuf: GPUBuffer;
  sortKeysBBuf: GPUBuffer;
  sortValsABuf: GPUBuffer;
  sortValsBBuf: GPUBuffer;
  blockSumsBuf: GPUBuffer;
  l1SumsBuf: GPUBuffer;
  l2SumsBuf: GPUBuffer;
  dummyZeroBuf: GPUBuffer;
  visibleCountBuf: GPUBuffer;
  drawIndirectArgsBuf: GPUBuffer;
  sortInfoBuf: GPUBuffer;
  sortIndirectArgsBuf: GPUBuffer;
  ewaUniformBuf: GPUBuffer;
  ewaStaging: ArrayBuffer;
  ewaF32: Float32Array;
  ewaU32: Uint32Array;
  renderUniformBuf: GPUBuffer;
  renderStaging: ArrayBuffer;
  renderF32: Float32Array;
  constUniformBufs: GPUBuffer[];
  ewaResetFinalizeBG: GPUBindGroup;
  ewaProjectBG: GPUBindGroup;
  radixHistBGs: [GPUBindGroup, GPUBindGroup, GPUBindGroup];
  scanLevelBGs: [GPUBindGroup, GPUBindGroup, GPUBindGroup];
  radixReorderBGs: [GPUBindGroup, GPUBindGroup, GPUBindGroup];
  splatRenderBG: GPUBindGroup;
}

export interface EwaProjectFrameParams {
  viewMat: Float32Array;
  projMat: Float32Array;
  tileRelCam: readonly [number, number, number];
  nearM: number;
  viewport: readonly [number, number];
  maxSplats: number;
  dofEnabled: boolean;
  focusDistM?: number;
  dofStrength?: number;
  preBlurVar?: number;
}

function createConstU32Uniform(device: GPUDevice, label: string, val: number): GPUBuffer {
  const buf = device.createBuffer({ label, size: 16, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  device.queue.writeBuffer(buf, 0, new Uint32Array([val, 0, 0, 0]));
  return buf;
}

function mkBG(
  device: GPUDevice,
  layout: GPUBindGroupLayout,
  pairs: readonly (readonly [number, GPUBuffer])[]
): GPUBindGroup {
  return device.createBindGroup({
    layout,
    entries: pairs.map(([binding, buffer]) => ({ binding, resource: { buffer } })),
  });
}

function allocateCapacityBuffers(device: GPUDevice, capacity: number) {
  const maxNumWG = Math.max(1, Math.ceil(capacity / RADIX_EPWG));
  const maxHistLen = 256 * maxNumWG;
  const maxL1WG = Math.max(1, Math.ceil(maxHistLen / SCAN_TILE));
  const maxL2WG = Math.max(1, Math.ceil(maxL1WG / SCAN_TILE));
  const S = GPUBufferUsage.STORAGE;

  return {
    splatPosShapeBuf: device.createBuffer({ label: 'splatPosShapeBuf', size: capacity * SPLAT_POS_SHAPE_BYTES, usage: S }),
    splatAttrsBuf: device.createBuffer({ label: 'splatAttrsBuf', size: capacity * SPLAT_ATTR_BYTES, usage: S }),
    projectedSplatsBuf: device.createBuffer({ label: 'projectedSplatsBuf', size: capacity * PROJECTED_SPLAT_BYTES, usage: S }),
    sortKeysABuf: device.createBuffer({ label: 'splatSortKeysABuf', size: capacity * 4, usage: S }),
    sortKeysBBuf: device.createBuffer({ label: 'splatSortKeysBBuf', size: capacity * 4, usage: S }),
    sortValsABuf: device.createBuffer({ label: 'splatSortValsABuf', size: capacity * 4, usage: S }),
    sortValsBBuf: device.createBuffer({ label: 'splatSortValsBBuf', size: capacity * 4, usage: S }),
    blockSumsBuf: device.createBuffer({ label: 'splatRadixBlockSumsBuf', size: Math.max(16, maxHistLen * 4), usage: S }),
    l1SumsBuf: device.createBuffer({ label: 'splatRadixL1SumsBuf', size: Math.max(16, maxL1WG * 4), usage: S }),
    l2SumsBuf: device.createBuffer({ label: 'splatRadixL2SumsBuf', size: Math.max(16, maxL2WG * 4), usage: S }),
  };
}

function buildSortDriverBindGroups(
  device: GPUDevice,
  layouts: GroundSplatBindGroupLayouts,
  s: Pick<
    SplatSortDriverState,
    | 'ewaUniformBuf' | 'renderUniformBuf' | 'emittedCountBuf' | 'visibleCountBuf'
    | 'drawIndirectArgsBuf' | 'sortInfoBuf' | 'sortIndirectArgsBuf' | 'splatPosShapeBuf'
    | 'splatAttrsBuf' | 'projectedSplatsBuf' | 'sortKeysABuf' | 'sortKeysBBuf'
    | 'sortValsABuf' | 'sortValsBBuf' | 'blockSumsBuf' | 'l1SumsBuf' | 'l2SumsBuf'
    | 'dummyZeroBuf' | 'constUniformBufs'
  >
) {
  const [shift0, shift8, shift16, lvl0, lvl1, lvl2] = s.constUniformBufs;

  const ewaResetFinalizeBG = mkBG(device, layouts.ewaResetFinalizeBGL, [
    [0, s.ewaUniformBuf], [1, s.emittedCountBuf], [2, s.visibleCountBuf],
    [3, s.drawIndirectArgsBuf], [4, s.sortInfoBuf], [5, s.sortIndirectArgsBuf],
  ]);

  const ewaProjectBG = mkBG(device, layouts.ewaProjectBGL, [
    [0, s.ewaUniformBuf], [2, s.visibleCountBuf], [6, s.splatPosShapeBuf],
    [7, s.splatAttrsBuf], [8, s.sortInfoBuf], [9, s.projectedSplatsBuf],
    [10, s.sortKeysABuf], [11, s.sortValsABuf],
  ]);

  const radixHistBGs: [GPUBindGroup, GPUBindGroup, GPUBindGroup] = [
    mkBG(device, layouts.radixHistBGL, [[0, shift0], [1, s.sortInfoBuf], [2, s.sortKeysABuf], [3, s.blockSumsBuf]]),
    mkBG(device, layouts.radixHistBGL, [[0, shift8], [1, s.sortInfoBuf], [2, s.sortKeysBBuf], [3, s.blockSumsBuf]]),
    mkBG(device, layouts.radixHistBGL, [[0, shift16], [1, s.sortInfoBuf], [2, s.sortKeysABuf], [3, s.blockSumsBuf]]),
  ];

  const scanLevelBGs: [GPUBindGroup, GPUBindGroup, GPUBindGroup] = [
    mkBG(device, layouts.radixScanBGL, [[0, lvl0], [1, s.sortInfoBuf], [4, s.blockSumsBuf], [5, s.l1SumsBuf]]),
    mkBG(device, layouts.radixScanBGL, [[0, lvl1], [1, s.sortInfoBuf], [4, s.l1SumsBuf], [5, s.l2SumsBuf]]),
    mkBG(device, layouts.radixScanBGL, [[0, lvl2], [1, s.sortInfoBuf], [4, s.l2SumsBuf], [5, s.dummyZeroBuf]]),
  ];

  const radixReorderBGs: [GPUBindGroup, GPUBindGroup, GPUBindGroup] = [
    mkBG(device, layouts.radixReorderBGL, [
      [0, shift0], [1, s.sortInfoBuf], [2, s.sortKeysABuf], [6, s.sortValsABuf],
      [7, s.blockSumsBuf], [8, s.sortKeysBBuf], [9, s.sortValsBBuf],
    ]),
    mkBG(device, layouts.radixReorderBGL, [
      [0, shift8], [1, s.sortInfoBuf], [2, s.sortKeysBBuf], [6, s.sortValsBBuf],
      [7, s.blockSumsBuf], [8, s.sortKeysABuf], [9, s.sortValsABuf],
    ]),
    mkBG(device, layouts.radixReorderBGL, [
      [0, shift16], [1, s.sortInfoBuf], [2, s.sortKeysABuf], [6, s.sortValsABuf],
      [7, s.blockSumsBuf], [8, s.sortKeysBBuf], [9, s.sortValsBBuf],
    ]),
  ];

  const splatRenderBG = mkBG(device, layouts.splatRenderBGL, [
    [0, s.renderUniformBuf], [1, s.projectedSplatsBuf], [2, s.sortValsBBuf],
  ]);

  return { ewaResetFinalizeBG, ewaProjectBG, radixHistBGs, scanLevelBGs, radixReorderBGs, splatRenderBG };
}

export function createSplatSortDriverState(
  device: GPUDevice,
  layouts: GroundSplatBindGroupLayouts,
  initialCapacity: number
): SplatSortDriverState {
  const capBufs = allocateCapacityBuffers(device, initialCapacity);
  const SC = GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST;
  const SCI = SC | GPUBufferUsage.INDIRECT;
  const UC = GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST;

  const emittedCountBuf = device.createBuffer({ label: 'splatEmittedCountBuf', size: 16, usage: SC });
  const visibleCountBuf = device.createBuffer({ label: 'splatVisibleCountBuf', size: 16, usage: SC });
  const drawIndirectArgsBuf = device.createBuffer({ label: 'splatDrawIndirectBuf', size: 16, usage: SCI });
  const sortInfoBuf = device.createBuffer({ label: 'splatSortInfoBuf', size: 32, usage: SC });
  const sortIndirectArgsBuf = device.createBuffer({ label: 'splatSortIndirectBuf', size: 64, usage: SCI });
  const dummyZeroBuf = device.createBuffer({ label: 'splatRadixDummyZeroBuf', size: 16, usage: GPUBufferUsage.STORAGE });
  const ewaUniformBuf = device.createBuffer({ label: 'splatEwaUniformBuf', size: EWA_UNIFORM_BYTES, usage: UC });
  const renderUniformBuf = device.createBuffer({ label: 'splatRenderUniformBuf', size: RENDER_UNIFORM_BYTES, usage: UC });

  const constUniformBufs = [
    createConstU32Uniform(device, 'splatShift0U', 0),
    createConstU32Uniform(device, 'splatShift8U', 8),
    createConstU32Uniform(device, 'splatShift16U', 16),
    createConstU32Uniform(device, 'splatScanLvl0U', 0),
    createConstU32Uniform(device, 'splatScanLvl1U', 1),
    createConstU32Uniform(device, 'splatScanLvl2U', 2),
  ];

  const ewaStaging = new ArrayBuffer(EWA_UNIFORM_BYTES);
  const renderStaging = new ArrayBuffer(RENDER_UNIFORM_BYTES);
  const partial = {
    capacity: initialCapacity,
    ...capBufs,
    emittedCountBuf,
    visibleCountBuf,
    drawIndirectArgsBuf,
    sortInfoBuf,
    sortIndirectArgsBuf,
    dummyZeroBuf,
    ewaUniformBuf,
    ewaStaging,
    ewaF32: new Float32Array(ewaStaging),
    ewaU32: new Uint32Array(ewaStaging),
    renderUniformBuf,
    renderStaging,
    renderF32: new Float32Array(renderStaging),
    constUniformBufs,
  };

  return { ...partial, ...buildSortDriverBindGroups(device, layouts, partial) };
}

export function resizeSplatSortDriverState(
  device: GPUDevice,
  layouts: GroundSplatBindGroupLayouts,
  state: SplatSortDriverState,
  newCapacity: number
): void {
  state.splatPosShapeBuf.destroy();
  state.splatAttrsBuf.destroy();
  state.projectedSplatsBuf.destroy();
  state.sortKeysABuf.destroy();
  state.sortKeysBBuf.destroy();
  state.sortValsABuf.destroy();
  state.sortValsBBuf.destroy();
  state.blockSumsBuf.destroy();
  state.l1SumsBuf.destroy();
  state.l2SumsBuf.destroy();

  Object.assign(state, { capacity: newCapacity }, allocateCapacityBuffers(device, newCapacity));
  Object.assign(state, buildSortDriverBindGroups(device, layouts, state));
}

export function writeEwaAndRenderUniforms(
  device: GPUDevice,
  state: SplatSortDriverState,
  params: EwaProjectFrameParams
): void {
  const f32 = state.ewaF32;
  const u32 = state.ewaU32;
  const w = Math.max(1, params.viewport[0]);
  const h = Math.max(1, params.viewport[1]);

  f32.set(params.viewMat, 0);
  f32.set(params.projMat, 16);
  f32[32] = params.tileRelCam[0];
  f32[33] = params.tileRelCam[1];
  f32[34] = params.tileRelCam[2];
  f32[35] = Math.max(0.05, params.nearM);
  f32[36] = w;
  f32[37] = h;
  f32[38] = params.projMat[0] * (w * 0.5);
  f32[39] = params.projMat[5] * (h * 0.5);
  f32[40] = params.dofEnabled ? 1.0 : 0.0;
  f32[41] = params.focusDistM ?? 18.0;
  f32[42] = params.dofStrength ?? 2.2;
  f32[43] = params.preBlurVar ?? 0.025;
  u32[44] = params.maxSplats >>> 0;
  u32[45] = 0; u32[46] = 0; u32[47] = 0;
  device.queue.writeBuffer(state.ewaUniformBuf, 0, state.ewaStaging);

  const rf = state.renderF32;
  rf[0] = w; rf[1] = h; rf[2] = 1 / w; rf[3] = 1 / h;
  rf[4] = 1 / 255; rf[5] = 0; rf[6] = 0; rf[7] = 0;
  device.queue.writeBuffer(state.renderUniformBuf, 0, state.renderStaging);
}

export function encodeResetEmitted(
  enc: GPUCommandEncoder,
  pipes: SplatSortPipelines,
  state: SplatSortDriverState
): void {
  const p = enc.beginComputePass();
  p.setPipeline(pipes.resetEmittedPipeline);
  p.setBindGroup(0, state.ewaResetFinalizeBG);
  p.dispatchWorkgroups(1, 1, 1);
  p.end();
}

export function encodeEwaProjectAndRadixSort(
  enc: GPUCommandEncoder,
  pipes: SplatSortPipelines,
  state: SplatSortDriverState
): void {
  // 1. Clamp emitted count, reset visible count, write EWA project indirect args (byte offset 48)
  const pPrep = enc.beginComputePass();
  pPrep.setPipeline(pipes.prepareProjectPipeline);
  pPrep.setBindGroup(0, state.ewaResetFinalizeBG);
  pPrep.dispatchWorkgroups(1, 1, 1);
  pPrep.end();

  // 2. EWA 3D-to-2D projection & visibility compaction
  const pProj = enc.beginComputePass();
  pProj.setPipeline(pipes.ewaProjectPipeline);
  pProj.setBindGroup(0, state.ewaProjectBG);
  pProj.dispatchWorkgroupsIndirect(state.sortIndirectArgsBuf, 48);
  pProj.end();

  // 3. Finalize visible count, sortInfo, radix indirect dispatch args (offsets 0/16/32), and drawIndirect
  const pFin = enc.beginComputePass();
  pFin.setPipeline(pipes.finalizeProjectionPipeline);
  pFin.setBindGroup(0, state.ewaResetFinalizeBG);
  pFin.dispatchWorkgroups(1, 1, 1);
  pFin.end();

  // 4. 3-pass 8-bit LSD Radix Sort (bits 0, 8, 16; sorted indices land in sortValsBBuf)
  const pSort = enc.beginComputePass();
  for (let passIdx = 0; passIdx < 3; passIdx++) {
    pSort.setPipeline(pipes.radixHistPipeline);
    pSort.setBindGroup(0, state.radixHistBGs[passIdx]);
    pSort.dispatchWorkgroupsIndirect(state.sortIndirectArgsBuf, 0);

    pSort.setPipeline(pipes.prefixScan512Pipeline);
    pSort.setBindGroup(0, state.scanLevelBGs[0]);
    pSort.dispatchWorkgroupsIndirect(state.sortIndirectArgsBuf, 16);
    pSort.setBindGroup(0, state.scanLevelBGs[1]);
    pSort.dispatchWorkgroupsIndirect(state.sortIndirectArgsBuf, 32);
    pSort.setBindGroup(0, state.scanLevelBGs[2]);
    pSort.dispatchWorkgroups(1, 1, 1);

    pSort.setPipeline(pipes.prefixAdd512Pipeline);
    pSort.setBindGroup(0, state.scanLevelBGs[1]);
    pSort.dispatchWorkgroupsIndirect(state.sortIndirectArgsBuf, 32);
    pSort.setBindGroup(0, state.scanLevelBGs[0]);
    pSort.dispatchWorkgroupsIndirect(state.sortIndirectArgsBuf, 16);

    pSort.setPipeline(pipes.radixReorderPipeline);
    pSort.setBindGroup(0, state.radixReorderBGs[passIdx]);
    pSort.dispatchWorkgroupsIndirect(state.sortIndirectArgsBuf, 0);
  }
  pSort.end();
}

export function destroySplatSortDriverState(state: SplatSortDriverState): void {
  state.splatPosShapeBuf.destroy();
  state.splatAttrsBuf.destroy();
  state.emittedCountBuf.destroy();
  state.projectedSplatsBuf.destroy();
  state.sortKeysABuf.destroy();
  state.sortKeysBBuf.destroy();
  state.sortValsABuf.destroy();
  state.sortValsBBuf.destroy();
  state.blockSumsBuf.destroy();
  state.l1SumsBuf.destroy();
  state.l2SumsBuf.destroy();
  state.dummyZeroBuf.destroy();
  state.visibleCountBuf.destroy();
  state.drawIndirectArgsBuf.destroy();
  state.sortInfoBuf.destroy();
  state.sortIndirectArgsBuf.destroy();
  state.ewaUniformBuf.destroy();
  state.renderUniformBuf.destroy();
  state.constUniformBufs.forEach((b) => b.destroy());
}
