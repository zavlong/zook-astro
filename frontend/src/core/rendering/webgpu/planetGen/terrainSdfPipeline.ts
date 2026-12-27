/**
 * Zook Astro — GPU-Driven SDF Terrain & Analytical Water Pipeline Manager
 *
 * Manages shared WebGPU compute/render pipelines and per-canvas buffers for:
 *   1. 11-ring SDF acceleration grid (`cs_bake_sdf_accel`, `cs_build_sdf_bounds`)
 *   2. 5×5 local 3D SDF floor, ceiling & wall-collision probe (`cs_probe_sdf`)
 *   3. Fullscreen 3D SDF terrain raymarcher (full-res Reverse-Z OR scaled offscreen
 *      `rgba16float` + `r32float` with depth-aware bilateral resolve)
 *   4. Fullscreen Reverse-Z analytical sea-level water shader (Pass 2, reads `depthTex`)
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

const SDF_RESOLVE_WGSL = /* wgsl */ `
@group(0) @binding(0) var offColorTex: texture_2d<f32>;
@group(0) @binding(1) var offDepthTex: texture_2d<f32>;
struct ResolveVSOut { @builtin(position) pos: vec4<f32>, @location(0) uv: vec2<f32> };
struct ResolveFSOut { @location(0) color: vec4<f32>, @builtin(frag_depth) depth: f32 };
@vertex fn vs_resolve(@builtin(vertex_index) vid: u32) -> ResolveVSOut {
  var p = array<vec2<f32>, 3>(vec2<f32>(-1.0, -1.0), vec2<f32>(3.0, -1.0), vec2<f32>(-1.0, 3.0));
  let ndc = p[vid];
  return ResolveVSOut(vec4<f32>(ndc, 0.0, 1.0), vec2<f32>(ndc.x * 0.5 + 0.5, 0.5 - ndc.y * 0.5));
}
@fragment fn fs_resolve(in: ResolveVSOut) -> ResolveFSOut {
  let dims = vec2<i32>(textureDimensions(offDepthTex));
  let maxC = dims - vec2<i32>(1);
  let nearestP = clamp(vec2<i32>(floor(in.uv * vec2<f32>(dims))), vec2<i32>(0), maxC);
  let dCenter = textureLoad(offDepthTex, nearestP, 0).x;
  if (dCenter <= 1e-7) { discard; }
  let fCoord = in.uv * vec2<f32>(dims) - vec2<f32>(0.5);
  let base = vec2<i32>(floor(fCoord));
  let f = fract(fCoord);
  let p00 = clamp(base, vec2<i32>(0), maxC);
  let p10 = clamp(base + vec2<i32>(1, 0), vec2<i32>(0), maxC);
  let p01 = clamp(base + vec2<i32>(0, 1), vec2<i32>(0), maxC);
  let p11 = clamp(base + vec2<i32>(1, 1), vec2<i32>(0), maxC);
  let d00 = textureLoad(offDepthTex, p00, 0).x;
  let d10 = textureLoad(offDepthTex, p10, 0).x;
  let d01 = textureLoad(offDepthTex, p01, 0).x;
  let d11 = textureLoad(offDepthTex, p11, 0).x;
  let tol = max(dCenter * 0.12, 1e-5);
  let b00 = select(0.0, (1.0 - f.x) * (1.0 - f.y) * exp(-abs(d00 - dCenter) / tol), d00 > 1e-7);
  let b10 = select(0.0, f.x * (1.0 - f.y) * exp(-abs(d10 - dCenter) / tol), d10 > 1e-7);
  let b01 = select(0.0, (1.0 - f.x) * f.y * exp(-abs(d01 - dCenter) / tol), d01 > 1e-7);
  let b11 = select(0.0, f.x * f.y * exp(-abs(d11 - dCenter) / tol), d11 > 1e-7);
  let wSum = b00 + b10 + b01 + b11;
  var outCol = textureLoad(offColorTex, nearestP, 0).rgb;
  if (wSum > 1e-4) {
    outCol = (
      textureLoad(offColorTex, p00, 0).rgb * b00 + textureLoad(offColorTex, p10, 0).rgb * b10 +
      textureLoad(offColorTex, p01, 0).rgb * b01 + textureLoad(offColorTex, p11, 0).rgb * b11
    ) / wSum;
  }
  return ResolveFSOut(vec4<f32>(outCol, 1.0), clamp(dCenter, 0.0, 1.0));
}
`;

export interface SharedTerrainSdfResources {
  device: GPUDevice;
  format: GPUTextureFormat;
  raymarchMod: GPUShaderModule;
  resolveMod: GPUShaderModule;
  resolveLayout: GPUPipelineLayout;
  bakeAccelPipeline: GPUComputePipeline;
  buildBoundsPipeline: GPUComputePipeline;
  probeSdfPipeline: GPUComputePipeline;
  sdfFullResPipeline: GPURenderPipeline;
  sdfOffscreenPipeline: GPURenderPipeline | null;
  sdfResolvePipeline: GPURenderPipeline | null;
  offscreenInitPromise: Promise<void> | null;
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
  sdfRaymarchBG: GPUBindGroup;
  sdfOffscreenBG: GPUBindGroup | null;
  waterBG: GPUBindGroup | null;
  cachedWaterDepthView: GPUTextureView | null;
  offscreenColorTex: GPUTexture | null;
  offscreenColorView: GPUTextureView | null;
  offscreenDepthTex: GPUTexture | null;
  offscreenDepthView: GPUTextureView | null;
  offscreenResolveBG: GPUBindGroup | null;
  offscreenW: number;
  offscreenH: number;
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
  const [accelMod, raymarchMod, resolveMod, waterMod] = await Promise.all([
    compileShader(device, 'terrainSdfAccelModule', `${baseHeader}\n${terrainSdfFieldWgsl}\n${terrainSdfAccelWgsl}`),
    compileShader(
      device, 'terrainSdfRaymarchModule',
      `${samplePlanetWgsl}\n${planetCellNoiseWgsl}\n${terrainGroundMaterialsWgsl}\n${terrainCityFieldWgsl}\n${terrainSdfFieldWgsl}\n${terrainCloudFieldWgsl}\n${terrainSdfRaymarchWgsl}`
    ),
    compileShader(device, 'terrainSdfResolveModule', SDF_RESOLVE_WGSL),
    compileShader(device, 'terrainWaterModule', `${baseHeader}\n${terrainSdfFieldWgsl}\n${terrainCloudFieldWgsl}\n${terrainWaterWgsl}`),
  ]);

  const resolveLayout = device.createPipelineLayout({
    label: 'terrainSdfResolvePipelineLayout',
    bindGroupLayouts: [
      device.createBindGroupLayout({
        label: 'terrainSdfResolveBGL',
        entries: [
          { binding: 0, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'unfilterable-float' } },
          { binding: 1, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'unfilterable-float' } },
        ],
      }),
    ],
  });

  // Defer offscreen/resolve compilation until resolutionScale < 0.99 to speed up cold load.
  const [bakeAccelPipeline, buildBoundsPipeline, probeSdfPipeline, sdfFullResPipeline, waterPipeline] = await Promise.all([
    device.createComputePipelineAsync({ label: 'terrainSdfBakeAccelPipeline', layout: 'auto', compute: { module: accelMod, entryPoint: 'cs_bake_sdf_accel' } }),
    device.createComputePipelineAsync({ label: 'terrainSdfBuildBoundsPipeline', layout: 'auto', compute: { module: accelMod, entryPoint: 'cs_build_sdf_bounds' } }),
    device.createComputePipelineAsync({ label: 'terrainSdfProbePipeline', layout: 'auto', compute: { module: accelMod, entryPoint: 'cs_probe_sdf' } }),
    device.createRenderPipelineAsync({
      label: 'terrainSdfFullResPipeline', layout: 'auto',
      vertex: { module: raymarchMod, entryPoint: 'vs_sdf' },
      fragment: { module: raymarchMod, entryPoint: 'fs_sdf_main', targets: [{ format }] },
      primitive: TRI_NONE, depthStencil: REV_Z_DEPTH,
    }),
    device.createRenderPipelineAsync({
      label: 'terrainWaterAnalyticalPipeline', layout: 'auto',
      vertex: { module: waterMod, entryPoint: 'vs_water' },
      fragment: {
        module: waterMod, entryPoint: 'fs_water',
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
    device, format, raymarchMod, resolveMod, resolveLayout,
    bakeAccelPipeline, buildBoundsPipeline, probeSdfPipeline,
    sdfFullResPipeline, sdfOffscreenPipeline: null, sdfResolvePipeline: null,
    offscreenInitPromise: null, waterPipeline,
  };
}

function kickOffLazyOffscreenPipelines(res: SharedTerrainSdfResources): void {
  if (res.sdfOffscreenPipeline || res.offscreenInitPromise) return;
  res.offscreenInitPromise = Promise.all([
    res.device.createRenderPipelineAsync({
      label: 'terrainSdfOffscreenPipeline', layout: 'auto',
      vertex: { module: res.raymarchMod, entryPoint: 'vs_sdf' },
      fragment: { module: res.raymarchMod, entryPoint: 'fs_sdf_offscreen', targets: [{ format: 'rgba16float' }, { format: 'r32float' }] },
      primitive: TRI_NONE,
    }),
    res.device.createRenderPipelineAsync({
      label: 'terrainSdfResolvePipeline', layout: res.resolveLayout,
      vertex: { module: res.resolveMod, entryPoint: 'vs_resolve' },
      fragment: { module: res.resolveMod, entryPoint: 'fs_resolve', targets: [{ format: res.format }] },
      primitive: TRI_NONE, depthStencil: REV_Z_DEPTH,
    }),
  ]).then(([offPipe, resPipe]) => {
    res.sdfOffscreenPipeline = offPipe;
    res.sdfResolvePipeline = resPipe;
  }).catch(() => { res.offscreenInitPromise = null; });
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
  const rayEntries = bufEntries([
    [0, terrainUniformBuf], [1, rayUniformBuf], [2, sdfRingMetaBuf],
    [3, sdfAccelBoundsBuf], [4, sdfAccelClimateBuf], [5, sdfAccelLandformBuf], [6, settlementBuf],
  ]);
  const sdfRaymarchBG = device.createBindGroup({ layout: res.sdfFullResPipeline.getBindGroupLayout(0), entries: rayEntries });
  const sdfOffscreenBG = res.sdfOffscreenPipeline
    ? device.createBindGroup({ layout: res.sdfOffscreenPipeline.getBindGroupLayout(0), entries: rayEntries })
    : null;

  const bakeStaging = new ArrayBuffer(SDF_BAKE_UNIFORMS_BYTE_LENGTH);
  const ringMetaStaging = new ArrayBuffer(SDF_RING_META_BYTE_LENGTH);
  const rayStaging = new ArrayBuffer(SDF_RAY_UNIFORMS_BYTE_LENGTH);

  return {
    device, format, terrainUniformBuf, settlementBuf,
    bakeUniformBuf, rayUniformBuf, sdfRingMetaBuf,
    sdfAccelBoundsBuf, sdfAccelClimateBuf, sdfAccelLandformBuf,
    sdfBaseHeightScratchBuf, sdfProbeGpuBuf, sdfProbeReadBuf,
    bakeAccelBG, buildBoundsBG, probeSdfBG, sdfRaymarchBG, sdfOffscreenBG,
    waterBG: null, cachedWaterDepthView: null,
    offscreenColorTex: null, offscreenColorView: null,
    offscreenDepthTex: null, offscreenDepthView: null,
    offscreenResolveBG: null, offscreenW: 0, offscreenH: 0,
    bakeStaging, bakeF32: new Float32Array(bakeStaging), bakeU32: new Uint32Array(bakeStaging), bakeI32: new Int32Array(bakeStaging),
    ringMetaStaging, ringMetaF32: new Float32Array(ringMetaStaging), ringMetaU32: new Uint32Array(ringMetaStaging),
    rayStaging, rayF32: new Float32Array(rayStaging),
    probeReadInFlight: false, destroyed: false,
  };
}

export function ensureSdfOffscreenTargets(
  state: CanvasTerrainSdfState,
  res: SharedTerrainSdfResources,
  fullW: number,
  fullH: number,
  resolutionScale: number
): { useOffscreen: boolean; renderW: number; renderH: number } {
  if (resolutionScale >= 0.99) {
    state.offscreenColorTex?.destroy();
    state.offscreenDepthTex?.destroy();
    state.offscreenColorTex = state.offscreenDepthTex = null;
    state.offscreenColorView = state.offscreenDepthView = null;
    state.offscreenResolveBG = null;
    state.offscreenW = state.offscreenH = 0;
    return { useOffscreen: false, renderW: fullW, renderH: fullH };
  }
  if (!res.sdfOffscreenPipeline || !res.sdfResolvePipeline) {
    kickOffLazyOffscreenPipelines(res);
    return { useOffscreen: false, renderW: fullW, renderH: fullH };
  }
  if (!state.sdfOffscreenBG) {
    state.sdfOffscreenBG = state.device.createBindGroup({
      layout: res.sdfOffscreenPipeline.getBindGroupLayout(0),
      entries: bufEntries([
        [0, state.terrainUniformBuf], [1, state.rayUniformBuf], [2, state.sdfRingMetaBuf],
        [3, state.sdfAccelBoundsBuf], [4, state.sdfAccelClimateBuf], [5, state.sdfAccelLandformBuf], [6, state.settlementBuf],
      ]),
    });
  }
  const offW = Math.max(2, Math.round(fullW * Math.max(0.5, Math.min(0.98, resolutionScale))));
  const offH = Math.max(2, Math.round(fullH * Math.max(0.5, Math.min(0.98, resolutionScale))));
  if (state.offscreenColorTex && state.offscreenW === offW && state.offscreenH === offH) {
    return { useOffscreen: true, renderW: offW, renderH: offH };
  }
  state.offscreenColorTex?.destroy();
  state.offscreenDepthTex?.destroy();
  const usage = GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING;
  state.offscreenColorTex = state.device.createTexture({ label: 'terrainSdfOffscreenColorTex', size: [offW, offH], format: 'rgba16float', usage });
  state.offscreenColorView = state.offscreenColorTex.createView();
  state.offscreenDepthTex = state.device.createTexture({ label: 'terrainSdfOffscreenDepthTex', size: [offW, offH], format: 'r32float', usage });
  state.offscreenDepthView = state.offscreenDepthTex.createView();
  state.offscreenResolveBG = state.device.createBindGroup({
    layout: res.sdfResolvePipeline.getBindGroupLayout(0),
    entries: [
      { binding: 0, resource: state.offscreenColorView },
      { binding: 1, resource: state.offscreenDepthView },
    ],
  });
  state.offscreenW = offW;
  state.offscreenH = offH;
  return { useOffscreen: true, renderW: offW, renderH: offH };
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

export function encodeOffscreenPass(enc: GPUCommandEncoder, res: SharedTerrainSdfResources, state: CanvasTerrainSdfState): void {
  if (!res.sdfOffscreenPipeline || !state.sdfOffscreenBG || !state.offscreenColorView || !state.offscreenDepthView) return;
  const zero = { r: 0, g: 0, b: 0, a: 0 };
  const pass = enc.beginRenderPass({
    label: 'sdfOffscreenRaymarchPass',
    colorAttachments: [
      { view: state.offscreenColorView, loadOp: 'clear', storeOp: 'store', clearValue: zero },
      { view: state.offscreenDepthView, loadOp: 'clear', storeOp: 'store', clearValue: zero },
    ],
  });
  pass.setPipeline(res.sdfOffscreenPipeline);
  pass.setBindGroup(0, state.sdfOffscreenBG);
  pass.draw(3);
  pass.end();
}

export function encodeTerrainDraw(
  pass: GPURenderPassEncoder,
  res: SharedTerrainSdfResources,
  state: CanvasTerrainSdfState,
  useOffscreen: boolean
): void {
  if (useOffscreen && res.sdfResolvePipeline && state.offscreenResolveBG) {
    pass.setPipeline(res.sdfResolvePipeline);
    pass.setBindGroup(0, state.offscreenResolveBG);
  } else {
    pass.setPipeline(res.sdfFullResPipeline);
    pass.setBindGroup(0, state.sdfRaymarchBG);
  }
  pass.draw(3);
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
    state.offscreenColorTex, state.offscreenDepthTex, state.bakeUniformBuf, state.rayUniformBuf,
    state.sdfRingMetaBuf, state.sdfAccelBoundsBuf, state.sdfAccelClimateBuf,
    state.sdfAccelLandformBuf, state.sdfBaseHeightScratchBuf, state.sdfProbeGpuBuf, state.sdfProbeReadBuf,
  ]) {
    r?.destroy();
  }
}
