/**
 * Zook Astro — Real-Time 4-Layer Volumetric Canopy Shadow Map Driver
 *
 * Adapted from Gaussian-Splat-Lite (`wind-maple/shadows.js`, Apache-2.0):
 *   - `512x512` `rgba16float` `canopyShadowTex` (`TEXTURE_BINDING | STORAGE_BINDING`)
 *   - `512x512x4` `u32` atomic density buffer (`4 MiB`)
 *   - Explicit GPUBindGroupLayouts (zero `'auto'`, max 3 storage buffers/stage)
 */

import terrainCanopyShadowWgsl from './terrainCanopyShadow.wgsl?raw';
import { TREE_ARCHETYPE_COUNT, TREE_MAX_PER_ARCHETYPE } from '../planetGen/terrainTreeMesh';
import { SHRUB_MAX_PER_VARIANT, SHRUB_VARIANT_COUNT } from '../planetGen/terrainShrubMesh';

export const CANOPY_SHADOW_RES = 512;
export const CANOPY_SHADOW_SPAN_M = 192.0;
const SHADOW_DENSITY_BYTES = CANOPY_SHADOW_RES * CANOPY_SHADOW_RES * 4 * 4; // 4 MiB
const SHADOW_UNIFORM_BYTES = 48;

export interface CanopyShadowPipelines {
  clearBGL: GPUBindGroupLayout;
  splatBGL: GPUBindGroupLayout;
  resolveBGL: GPUBindGroupLayout;
  clearPipeline: GPUComputePipeline;
  splatTreesPipeline: GPUComputePipeline;
  splatShrubsPipeline: GPUComputePipeline;
  resolvePipeline: GPUComputePipeline;
}

export interface CanopyShadowState {
  canopyShadowTex: GPUTexture;
  canopyShadowView: GPUTextureView;
  canopyShadowSampler: GPUSampler;
  densityBuf: GPUBuffer;
  uniformBuf: GPUBuffer;
  uniformStaging: ArrayBuffer;
  uniformF32: Float32Array;
  clearBG: GPUBindGroup;
  splatTreesBG: GPUBindGroup;
  splatShrubsBG: GPUBindGroup | null;
  resolveBG: GPUBindGroup;
}

export interface DispatchCanopyShadowArgs {
  originEast: number;
  originNorth: number;
  spanM?: number;
  sunDir: readonly [number, number, number];
  invSunY: number;
  floraActive: boolean;
  attenK?: number;
}

export async function createCanopyShadowPipelines(
  device: GPUDevice
): Promise<CanopyShadowPipelines> {
  const mod = device.createShaderModule({
    label: 'terrainCanopyShadowMod',
    code: terrainCanopyShadowWgsl,
  });
  const info = await mod.getCompilationInfo();
  const errs = info.messages.filter((m) => m.type === 'error');
  if (errs.length > 0) {
    throw new Error(
      `[canopyShadow] WGSL compile errors:\n${errs.map((m) => `L${m.lineNum}:${m.linePos} ${m.message}`).join('\n')}`
    );
  }

  const C = GPUShaderStage.COMPUTE;
  const clearBGL = device.createBindGroupLayout({
    label: 'canopyShadowClearBGL',
    entries: [
      { binding: 0, visibility: C, buffer: { type: 'uniform' } },
      { binding: 1, visibility: C, buffer: { type: 'storage' } },
    ],
  });
  const splatBGL = device.createBindGroupLayout({
    label: 'canopyShadowSplatBGL',
    entries: [
      { binding: 0, visibility: C, buffer: { type: 'uniform' } },
      { binding: 1, visibility: C, buffer: { type: 'storage' } },
      { binding: 2, visibility: C, buffer: { type: 'read-only-storage' } },
      { binding: 3, visibility: C, buffer: { type: 'read-only-storage' } },
    ],
  });
  const resolveBGL = device.createBindGroupLayout({
    label: 'canopyShadowResolveBGL',
    entries: [
      { binding: 0, visibility: C, buffer: { type: 'uniform' } },
      { binding: 4, visibility: C, buffer: { type: 'read-only-storage' } },
      { binding: 5, visibility: C, storageTexture: { access: 'write-only', format: 'rgba16float' } },
    ],
  });

  const pl = (bgl: GPUBindGroupLayout) => device.createPipelineLayout({ bindGroupLayouts: [bgl] });
  const cp = (label: string, layout: GPUPipelineLayout, entryPoint: string) =>
    device.createComputePipelineAsync({ label, layout, compute: { module: mod, entryPoint } });

  const clearPL = pl(clearBGL);
  const splatPL = pl(splatBGL);
  const resolvePL = pl(resolveBGL);

  const [clearPipeline, splatTreesPipeline, splatShrubsPipeline, resolvePipeline] = await Promise.all([
    cp('canopyShadowClearPipe', clearPL, 'cs_clear_shadow'),
    cp('canopyShadowSplatTreesPipe', splatPL, 'cs_splat_tree_shadows'),
    cp('canopyShadowSplatShrubsPipe', splatPL, 'cs_splat_shrub_shadows'),
    cp('canopyShadowResolvePipe', resolvePL, 'cs_resolve_shadow'),
  ]);

  return {
    clearBGL,
    splatBGL,
    resolveBGL,
    clearPipeline,
    splatTreesPipeline,
    splatShrubsPipeline,
    resolvePipeline,
  };
}

export function createCanopyShadowState(
  device: GPUDevice,
  pipes: CanopyShadowPipelines,
  treeInstancesBuf: GPUBuffer,
  treeIndirectBuf: GPUBuffer,
  shrubInstancesBuf?: GPUBuffer,
  shrubIndirectBuf?: GPUBuffer
): CanopyShadowState {
  const canopyShadowTex = device.createTexture({
    label: 'terrainCanopyShadowTex512',
    size: [CANOPY_SHADOW_RES, CANOPY_SHADOW_RES],
    format: 'rgba16float',
    usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.STORAGE_BINDING,
  });
  const canopyShadowView = canopyShadowTex.createView();
  const canopyShadowSampler = device.createSampler({
    label: 'terrainCanopyShadowLinearSampler',
    magFilter: 'linear',
    minFilter: 'linear',
    addressModeU: 'clamp-to-edge',
    addressModeV: 'clamp-to-edge',
  });
  const densityBuf = device.createBuffer({
    label: 'terrainCanopyShadowDensityBuf',
    size: SHADOW_DENSITY_BYTES,
    usage: GPUBufferUsage.STORAGE,
  });
  const uniformBuf = device.createBuffer({
    label: 'terrainCanopyShadowUniformBuf',
    size: SHADOW_UNIFORM_BYTES,
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
  });
  const uniformStaging = new ArrayBuffer(SHADOW_UNIFORM_BYTES);

  const clearBG = device.createBindGroup({
    layout: pipes.clearBGL,
    entries: [
      { binding: 0, resource: { buffer: uniformBuf } },
      { binding: 1, resource: { buffer: densityBuf } },
    ],
  });
  const makeSplatBG = (instBuf: GPUBuffer, indBuf: GPUBuffer) =>
    device.createBindGroup({
      layout: pipes.splatBGL,
      entries: [
        { binding: 0, resource: { buffer: uniformBuf } },
        { binding: 1, resource: { buffer: densityBuf } },
        { binding: 2, resource: { buffer: instBuf } },
        { binding: 3, resource: { buffer: indBuf } },
      ],
    });
  const splatTreesBG = makeSplatBG(treeInstancesBuf, treeIndirectBuf);
  const splatShrubsBG =
    shrubInstancesBuf && shrubIndirectBuf ? makeSplatBG(shrubInstancesBuf, shrubIndirectBuf) : null;
  const resolveBG = device.createBindGroup({
    layout: pipes.resolveBGL,
    entries: [
      { binding: 0, resource: { buffer: uniformBuf } },
      { binding: 4, resource: { buffer: densityBuf } },
      { binding: 5, resource: canopyShadowView },
    ],
  });

  return {
    canopyShadowTex,
    canopyShadowView,
    canopyShadowSampler,
    densityBuf,
    uniformBuf,
    uniformStaging,
    uniformF32: new Float32Array(uniformStaging),
    clearBG,
    splatTreesBG,
    splatShrubsBG,
    resolveBG,
  };
}

export function dispatchCanopyShadow(
  device: GPUDevice,
  enc: GPUCommandEncoder,
  pipes: CanopyShadowPipelines,
  state: CanopyShadowState,
  args: DispatchCanopyShadowArgs
): void {
  const spanM = args.spanM ?? CANOPY_SHADOW_SPAN_M;
  const f = state.uniformF32;
  f[0] = args.originEast;
  f[1] = args.originNorth;
  f[2] = spanM;
  f[3] = args.invSunY;
  f[4] = args.sunDir[0];
  f[5] = args.sunDir[1];
  f[6] = args.sunDir[2];
  f[7] = args.floraActive ? 1.0 : 0.0;
  f[8] = 1.0 / Math.max(spanM, 1.0);
  f[9] = spanM / CANOPY_SHADOW_RES;
  f[10] = args.attenK ?? 4.2;
  f[11] = 0.0;
  device.queue.writeBuffer(state.uniformBuf, 0, state.uniformStaging);

  const p = enc.beginComputePass();
  // 1. Clear 512x512x4 atomic density grid
  p.setPipeline(pipes.clearPipeline);
  p.setBindGroup(0, state.clearBG);
  p.dispatchWorkgroups((CANOPY_SHADOW_RES * CANOPY_SHADOW_RES * 4) / 256, 1, 1);

  // 2. Splat live trees (<= 105 m) & shrubs (<= 90 m) when flora is active (vertical sky occlusion at night)
  if (args.floraActive) {
    p.setPipeline(pipes.splatTreesPipeline);
    p.setBindGroup(0, state.splatTreesBG);
    p.dispatchWorkgroups(Math.ceil(TREE_MAX_PER_ARCHETYPE / 64), TREE_ARCHETYPE_COUNT, 1);

    if (state.splatShrubsBG) {
      p.setPipeline(pipes.splatShrubsPipeline);
      p.setBindGroup(0, state.splatShrubsBG);
      p.dispatchWorkgroups(Math.ceil(SHRUB_MAX_PER_VARIANT / 64), SHRUB_VARIANT_COUNT, 1);
    }
  }

  // 3. 3x3 soft blur + cumulative top-down transmittance into rgba16float canopyShadowTex
  p.setPipeline(pipes.resolvePipeline);
  p.setBindGroup(0, state.resolveBG);
  p.dispatchWorkgroups(CANOPY_SHADOW_RES / 8, CANOPY_SHADOW_RES / 8, 1);
  p.end();
}

export function destroyCanopyShadowState(state: CanopyShadowState): void {
  state.canopyShadowTex.destroy();
  state.densityBuf.destroy();
  state.uniformBuf.destroy();
}
