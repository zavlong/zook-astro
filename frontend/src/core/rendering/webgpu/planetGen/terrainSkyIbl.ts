/**
 * Zook Astro — Live GPU Procedural HDR Sky IBL Cubemap & Unified EnvLighting Manager
 *
 * Manages the shared `envLightBGL` (512-byte uniform + 64×64×6 rgba16float HDR cubemap
 * with 5 roughness mips + 1024×1024×2 depth32float CSM array), zero storage buffers.
 * Updates IBL cubemap + L2 SH coefficients on GPU with zero CPU readback.
 */

import terrainEnvLightWgsl from './terrainEnvLight.wgsl?raw';
import terrainSkyIblWgsl from './terrainSkyIbl.wgsl?raw';
import type { CelestialLightingState } from './planetCelestialLighting';

export const ENV_LIGHT_UNIFORM_BYTES = 512;
export const ENV_IBL_SIZE = 64;
export const ENV_IBL_MIPS = 5; // 64, 32, 16, 8, 4
export const CSM_SHADOW_RES = 1024;
export const CSM_CASCADE_COUNT = 2;

/** Injects `@group(g)` bindings for `terrainEnvLight.wgsl` (0 storage buffers). */
export function makeEnvLightBindingsWgsl(groupIdx: number): string {
  return `
@group(${groupIdx}) @binding(0) var<uniform> envU: EnvLightingUniforms;
@group(${groupIdx}) @binding(1) var prefilteredEnvTex: texture_cube<f32>;
@group(${groupIdx}) @binding(2) var envLinearSampler: sampler;
@group(${groupIdx}) @binding(3) var csmShadowTex: texture_depth_2d_array;
@group(${groupIdx}) @binding(4) var csmCompareSampler: sampler_comparison;
`;
}

/** Concatenates `terrainEnvLight.wgsl` + group-indexed bindings for any pipeline. */
export function buildEnvLightWgsl(groupIdx: number): string {
  return `${terrainEnvLightWgsl}\n${makeEnvLightBindingsWgsl(groupIdx)}\n`;
}

export interface SharedEnvLightingResources {
  envLightBGL: GPUBindGroupLayout;
  linearSampler: GPUSampler;
  csmCompareSampler: GPUSampler;
  bakeBGL: GPUBindGroupLayout;
  prefilterBGL: GPUBindGroupLayout;
  shBGL: GPUBindGroupLayout;
  bakePipeline: GPUComputePipeline;
  prefilterPipeline: GPUComputePipeline;
  shPipeline: GPUComputePipeline;
}

export interface CanvasEnvLightingState {
  envUniformBuf: GPUBuffer;
  envStaging: ArrayBuffer;
  envF32: Float32Array;
  iblUniformBuf: GPUBuffer;
  iblStaging: ArrayBuffer;
  iblF32: Float32Array;
  shStorageBuf: GPUBuffer;
  prefilterParamBufs: GPUBuffer[];
  envCubeTex: GPUTexture;
  envCubeView: GPUTextureView;
  envWriteTex: GPUTexture;
  envMipArrViews: GPUTextureView[];
  csmShadowTex: GPUTexture;
  csmShadowArrayView: GPUTextureView;
  csmCascadeViews: [GPUTextureView, GPUTextureView];
  envLightBG: GPUBindGroup;
  bakeBG: GPUBindGroup;
  prefilterBGs: GPUBindGroup[];
  shBG: GPUBindGroup;
  lastIblKey: string;
  lastIblUpdateTime: number;
  csmClearedOnce: boolean;
}

export interface EnvLightingFrameArgs {
  sunDirLocal: readonly [number, number, number];
  starColorRgb: readonly [number, number, number];
  atmoColorRgb: readonly [number, number, number];
  atmoOpacity: number;
  skyZenithRgb: readonly [number, number, number];
  skyHorizonRgb: readonly [number, number, number];
  groundTintRgb: readonly [number, number, number];
  pressureBar: number;
  cloudCoverage: number;
  hasOcean: boolean;
  auroraLightRgb: readonly [number, number, number];
  auroraStrength: number;
  auroraDirLocal: readonly [number, number, number];
  nebulaTintRgb: readonly [number, number, number];
  nebulaIntensity: number;
  celestial: CelestialLightingState;
  timeSec: number;
  exposureGain: number;
  iblIntensity?: number;
  specIblIntensity?: number;
  csmEnabled?: boolean;
  csmViewProj0?: Float32Array;
  csmViewProj1?: Float32Array;
  csm0RadiusM?: number;
  csm1RadiusM?: number;
  bodyRadiusKm?: number;
  localLatRad?: number;
  forceIblUpdate?: boolean;
}

const sharedEnvResCache = new WeakMap<GPUDevice, Promise<SharedEnvLightingResources | null>>();

export function getOrCreateSharedEnvLightingResources(
  device: GPUDevice
): Promise<SharedEnvLightingResources | null> {
  const cached = sharedEnvResCache.get(device);
  if (cached) return cached;

  const p = (async (): Promise<SharedEnvLightingResources | null> => {
    try {
      const mod = device.createShaderModule({ label: 'terrainSkyIblMod', code: terrainSkyIblWgsl });
      const info = await mod.getCompilationInfo();
      const errs = info.messages.filter((m) => m.type === 'error');
      if (errs.length > 0) {
        console.error('[envIbl] WGSL compile errors:\n' + errs.map((m) => `L${m.lineNum}:${m.linePos} ${m.message}`).join('\n'));
        return null;
      }

      const VFC = GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT | GPUShaderStage.COMPUTE;
      const C = GPUShaderStage.COMPUTE;
      const envLightBGL = device.createBindGroupLayout({
        label: 'sharedEnvLightBGL',
        entries: [
          { binding: 0, visibility: VFC, buffer: { type: 'uniform' } },
          { binding: 1, visibility: VFC, texture: { sampleType: 'float', viewDimension: 'cube' } },
          { binding: 2, visibility: VFC, sampler: { type: 'filtering' } },
          { binding: 3, visibility: VFC, texture: { sampleType: 'depth', viewDimension: '2d-array' } },
          { binding: 4, visibility: VFC, sampler: { type: 'comparison' } },
        ],
      });

      const bakeBGL = device.createBindGroupLayout({
        label: 'iblBakeBGL',
        entries: [
          { binding: 0, visibility: C, buffer: { type: 'uniform' } },
          { binding: 1, visibility: C, storageTexture: { access: 'write-only', format: 'rgba16float', viewDimension: '2d-array' } },
        ],
      });
      const prefilterBGL = device.createBindGroupLayout({
        label: 'iblPrefilterBGL',
        entries: [
          { binding: 2, visibility: C, texture: { sampleType: 'float', viewDimension: 'cube' } },
          { binding: 3, visibility: C, sampler: { type: 'filtering' } },
          { binding: 4, visibility: C, storageTexture: { access: 'write-only', format: 'rgba16float', viewDimension: '2d-array' } },
          { binding: 5, visibility: C, buffer: { type: 'uniform' } },
        ],
      });
      const shBGL = device.createBindGroupLayout({
        label: 'iblShBGL',
        entries: [
          { binding: 6, visibility: C, texture: { sampleType: 'float', viewDimension: 'cube' } },
          { binding: 7, visibility: C, sampler: { type: 'filtering' } },
          { binding: 8, visibility: C, buffer: { type: 'storage' } },
        ],
      });

      const [bakePipeline, prefilterPipeline, shPipeline] = await Promise.all([
        device.createComputePipelineAsync({
          label: 'iblBakePipeline',
          layout: device.createPipelineLayout({ bindGroupLayouts: [bakeBGL] }),
          compute: { module: mod, entryPoint: 'cs_bake_sky_ibl' },
        }),
        device.createComputePipelineAsync({
          label: 'iblPrefilterPipeline',
          layout: device.createPipelineLayout({ bindGroupLayouts: [prefilterBGL] }),
          compute: { module: mod, entryPoint: 'cs_prefilter_env_mip' },
        }),
        device.createComputePipelineAsync({
          label: 'iblShPipeline',
          layout: device.createPipelineLayout({ bindGroupLayouts: [shBGL] }),
          compute: { module: mod, entryPoint: 'cs_integrate_sh_l2' },
        }),
      ]);

      const linearSampler = device.createSampler({
        label: 'envLinearSampler',
        magFilter: 'linear',
        minFilter: 'linear',
        mipmapFilter: 'linear',
      });
      const csmCompareSampler = device.createSampler({
        label: 'csmCompareSampler',
        compare: 'less',
        magFilter: 'linear',
        minFilter: 'linear',
      });

      return {
        envLightBGL,
        linearSampler,
        csmCompareSampler,
        bakeBGL,
        prefilterBGL,
        shBGL,
        bakePipeline,
        prefilterPipeline,
        shPipeline,
      };
    } catch (err) {
      console.error('[envIbl] Failed to initialize shared env lighting resources:', err);
      sharedEnvResCache.delete(device);
      return null;
    }
  })();

  sharedEnvResCache.set(device, p);
  return p;
}

export function createCanvasEnvLightingState(
  device: GPUDevice,
  res: SharedEnvLightingResources
): CanvasEnvLightingState {
  const envUniformBuf = device.createBuffer({
    label: 'envLightingUniformBuf',
    size: ENV_LIGHT_UNIFORM_BYTES,
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
  });
  const envStaging = new ArrayBuffer(ENV_LIGHT_UNIFORM_BYTES);
  const iblUniformBuf = device.createBuffer({
    label: 'skyIblUniformBuf',
    size: 288, // 18 vec4<f32>
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
  });
  const iblStaging = new ArrayBuffer(288);
  const shStorageBuf = device.createBuffer({
    label: 'skyIblShStorageBuf',
    size: 144, // 9 vec4<f32>
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC,
  });

  const envCubeTex = device.createTexture({
    label: 'skyIblEnvCubeTex',
    size: [ENV_IBL_SIZE, ENV_IBL_SIZE, 6],
    mipLevelCount: ENV_IBL_MIPS,
    dimension: '2d',
    format: 'rgba16float',
    usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
  });
  const envWriteTex = device.createTexture({
    label: 'skyIblEnvWriteTex',
    size: [ENV_IBL_SIZE, ENV_IBL_SIZE, 6],
    mipLevelCount: ENV_IBL_MIPS,
    dimension: '2d',
    format: 'rgba16float',
    usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.COPY_SRC,
  });
  const envCubeView = envCubeTex.createView({ dimension: 'cube', baseMipLevel: 0, mipLevelCount: ENV_IBL_MIPS });
  const envMipCubeViews: GPUTextureView[] = [];
  const envMipArrViews: GPUTextureView[] = [];
  for (let m = 0; m < ENV_IBL_MIPS; m++) {
    envMipCubeViews.push(
      envCubeTex.createView({ dimension: 'cube', baseMipLevel: m, mipLevelCount: 1 })
    );
    envMipArrViews.push(
      envWriteTex.createView({ dimension: '2d-array', baseArrayLayer: 0, arrayLayerCount: 6, baseMipLevel: m, mipLevelCount: 1 })
    );
  }

  const csmShadowTex = device.createTexture({
    label: 'csmShadowDepthArray',
    size: [CSM_SHADOW_RES, CSM_SHADOW_RES, CSM_CASCADE_COUNT],
    dimension: '2d',
    format: 'depth32float',
    usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
  });
  const csmShadowArrayView = csmShadowTex.createView({ dimension: '2d-array', baseArrayLayer: 0, arrayLayerCount: CSM_CASCADE_COUNT });
  const csmCascadeViews: [GPUTextureView, GPUTextureView] = [
    csmShadowTex.createView({ dimension: '2d', baseArrayLayer: 0, arrayLayerCount: 1 }),
    csmShadowTex.createView({ dimension: '2d', baseArrayLayer: 1, arrayLayerCount: 1 }),
  ];

  const prefilterParamBufs: GPUBuffer[] = [];
  const prefilterBGs: GPUBindGroup[] = [];
  for (let m = 1; m < ENV_IBL_MIPS; m++) {
    const dstSz = ENV_IBL_SIZE >> m;
    const pb = device.createBuffer({ size: 16, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    device.queue.writeBuffer(pb, 0, new Float32Array([m - 1, m / (ENV_IBL_MIPS - 1), dstSz, 0]));
    prefilterParamBufs.push(pb);
    prefilterBGs.push(
      device.createBindGroup({
        layout: res.prefilterBGL,
        entries: [
          { binding: 2, resource: envMipCubeViews[m - 1] },
          { binding: 3, resource: res.linearSampler },
          { binding: 4, resource: envMipArrViews[m] },
          { binding: 5, resource: { buffer: pb } },
        ],
      })
    );
  }

  const bakeBG = device.createBindGroup({
    layout: res.bakeBGL,
    entries: [
      { binding: 0, resource: { buffer: iblUniformBuf } },
      { binding: 1, resource: envMipArrViews[0] },
    ],
  });
  const shBG = device.createBindGroup({
    layout: res.shBGL,
    entries: [
      { binding: 6, resource: envCubeView },
      { binding: 7, resource: res.linearSampler },
      { binding: 8, resource: { buffer: shStorageBuf } },
    ],
  });
  const envLightBG = device.createBindGroup({
    layout: res.envLightBGL,
    entries: [
      { binding: 0, resource: { buffer: envUniformBuf } },
      { binding: 1, resource: envCubeView },
      { binding: 2, resource: res.linearSampler },
      { binding: 3, resource: csmShadowArrayView },
      { binding: 4, resource: res.csmCompareSampler },
    ],
  });

  return {
    envUniformBuf, envStaging, envF32: new Float32Array(envStaging),
    iblUniformBuf, iblStaging, iblF32: new Float32Array(iblStaging),
    shStorageBuf, prefilterParamBufs, envCubeTex, envCubeView, envWriteTex, envMipArrViews,
    csmShadowTex, csmShadowArrayView, csmCascadeViews,
    envLightBG, bakeBG, prefilterBGs, shBG,
    lastIblKey: '', lastIblUpdateTime: -99, csmClearedOnce: false,
  };
}

export function dispatchEnvLightingUpdate(
  device: GPUDevice,
  enc: GPUCommandEncoder,
  res: SharedEnvLightingResources,
  state: CanvasEnvLightingState,
  args: EnvLightingFrameArgs
): void {
  const { celestial: c } = args;
  // Clear CSM depth once to 1.0 before Phase 2 renders live cascades
  if (!state.csmClearedOnce) {
    for (let i = 0; i < CSM_CASCADE_COUNT; i++) {
      const rp = enc.beginRenderPass({
        colorAttachments: [],
        depthStencilAttachment: {
          view: state.csmCascadeViews[i],
          depthClearValue: 1.0,
          depthLoadOp: 'clear',
          depthStoreOp: 'store',
        },
      });
      rp.end();
    }
    state.csmClearedOnce = true;
  }

  // Write bytes 144..511 of envUniformBuf (preserving bytes 0..143 for GPU-written L2 SH!)
  const ef = state.envF32;
  ef[36] = args.iblIntensity ?? 0.92;
  ef[37] = args.specIblIntensity ?? 0.88;
  ef[38] = args.exposureGain;
  ef[39] = 0.5;
  if (args.csmViewProj0) ef.set(args.csmViewProj0, 40);
  if (args.csmViewProj1) ef.set(args.csmViewProj1, 56);
  ef[72] = args.csmEnabled ? 1.0 : 0.0;
  ef[73] = args.csm0RadiusM ?? 45.0;
  ef[74] = args.csm1RadiusM ?? 220.0;
  ef[75] = 1.0 / CSM_SHADOW_RES;
  ef[76] = c.star2.dirLocal[0]; ef[77] = c.star2.dirLocal[1]; ef[78] = c.star2.dirLocal[2]; ef[79] = c.star2.angularRadiusRad;
  ef[80] = c.star2.colorRgb[0]; ef[81] = c.star2.colorRgb[1]; ef[82] = c.star2.colorRgb[2]; ef[83] = c.star2.intensity;
  ef[84] = c.star3.dirLocal[0]; ef[85] = c.star3.dirLocal[1]; ef[86] = c.star3.dirLocal[2]; ef[87] = c.star3.angularRadiusRad;
  ef[88] = c.star3.colorRgb[0]; ef[89] = c.star3.colorRgb[1]; ef[90] = c.star3.colorRgb[2]; ef[91] = c.star3.intensity;
  ef[92] = c.celestial.dirLocal[0]; ef[93] = c.celestial.dirLocal[1]; ef[94] = c.celestial.dirLocal[2]; ef[95] = c.celestial.angularRadiusRad;
  ef[96] = c.celestial.colorRgb[0]; ef[97] = c.celestial.colorRgb[1]; ef[98] = c.celestial.colorRgb[2]; ef[99] = c.celestial.intensity;
  ef[100] = c.ring.axisLocal[0]; ef[101] = c.ring.axisLocal[1]; ef[102] = c.ring.axisLocal[2]; ef[103] = c.ring.opticalDepth;
  ef[104] = c.ring.innerRp; ef[105] = c.ring.outerRp; ef[106] = c.ring.shadowFactor; ef[107] = c.eclipseDimFactor;
  ef[108] = c.ring.colorRgb[0]; ef[109] = c.ring.colorRgb[1]; ef[110] = c.ring.colorRgb[2]; ef[111] = c.ring.shineIntensity;
  ef[112] = 0.0; ef[113] = args.sunDirLocal[1]; ef[114] = args.localLatRad ?? 0; ef[115] = args.bodyRadiusKm ?? 6371;
  ef[116] = c.celestial.phase; ef[117] = c.celestial.isHostPlanet ? 1.0 : 0.0; ef[118] = c.celestial.bandFactor; ef[119] = c.eclipseSepRad;
  device.queue.writeBuffer(state.envUniformBuf, 144, state.envStaging, 144, ENV_LIGHT_UNIFORM_BYTES - 144);

  const iblKey = [
    args.sunDirLocal[0].toFixed(2), args.sunDirLocal[1].toFixed(2), args.sunDirLocal[2].toFixed(2),
    args.skyZenithRgb[0].toFixed(2), args.skyHorizonRgb[0].toFixed(2),
    args.cloudCoverage.toFixed(2), args.atmoOpacity.toFixed(2), args.auroraStrength.toFixed(2),
    c.star2.intensity.toFixed(2), c.star3.intensity.toFixed(2),
    c.celestial.intensity.toFixed(2), c.ring.opticalDepth.toFixed(2), c.sunTransmittance.toFixed(2),
  ].join('|');

  const needIbl =
    Boolean(args.forceIblUpdate) ||
    state.lastIblKey === '' ||
    (iblKey !== state.lastIblKey && Math.abs(args.timeSec - state.lastIblUpdateTime) >= 0.08);
  if (!needIbl) return;

  state.lastIblKey = iblKey;
  state.lastIblUpdateTime = args.timeSec;

  const u = state.iblF32;
  u[0] = args.sunDirLocal[0]; u[1] = args.sunDirLocal[1]; u[2] = args.sunDirLocal[2]; u[3] = args.timeSec;
  u[4] = args.starColorRgb[0]; u[5] = args.starColorRgb[1]; u[6] = args.starColorRgb[2]; u[7] = c.sunTransmittance;
  u[8] = args.atmoColorRgb[0]; u[9] = args.atmoColorRgb[1]; u[10] = args.atmoColorRgb[2]; u[11] = args.atmoOpacity;
  u[12] = args.skyZenithRgb[0]; u[13] = args.skyZenithRgb[1]; u[14] = args.skyZenithRgb[2]; u[15] = args.pressureBar;
  u[16] = args.skyHorizonRgb[0]; u[17] = args.skyHorizonRgb[1]; u[18] = args.skyHorizonRgb[2]; u[19] = args.cloudCoverage;
  u[20] = args.groundTintRgb[0]; u[21] = args.groundTintRgb[1]; u[22] = args.groundTintRgb[2]; u[23] = args.hasOcean ? 1.0 : 0.0;
  u[24] = args.auroraLightRgb[0]; u[25] = args.auroraLightRgb[1]; u[26] = args.auroraLightRgb[2]; u[27] = args.auroraStrength;
  u[28] = args.auroraDirLocal[0]; u[29] = args.auroraDirLocal[1]; u[30] = args.auroraDirLocal[2]; u[31] = 0;
  u[32] = c.star2.dirLocal[0]; u[33] = c.star2.dirLocal[1]; u[34] = c.star2.dirLocal[2]; u[35] = c.star2.angularRadiusRad;
  u[36] = c.star2.colorRgb[0]; u[37] = c.star2.colorRgb[1]; u[38] = c.star2.colorRgb[2]; u[39] = c.star2.intensity;
  u[40] = c.star3.dirLocal[0]; u[41] = c.star3.dirLocal[1]; u[42] = c.star3.dirLocal[2]; u[43] = c.star3.angularRadiusRad;
  u[44] = c.star3.colorRgb[0]; u[45] = c.star3.colorRgb[1]; u[46] = c.star3.colorRgb[2]; u[47] = c.star3.intensity;
  u[48] = c.celestial.dirLocal[0]; u[49] = c.celestial.dirLocal[1]; u[50] = c.celestial.dirLocal[2]; u[51] = c.celestial.angularRadiusRad;
  u[52] = c.celestial.colorRgb[0]; u[53] = c.celestial.colorRgb[1]; u[54] = c.celestial.colorRgb[2]; u[55] = c.celestial.intensity;
  u[56] = c.ring.axisLocal[0]; u[57] = c.ring.axisLocal[1]; u[58] = c.ring.axisLocal[2]; u[59] = c.ring.opticalDepth;
  u[60] = c.ring.colorRgb[0]; u[61] = c.ring.colorRgb[1]; u[62] = c.ring.colorRgb[2]; u[63] = c.ring.opticalDepth;
  u[64] = c.ring.innerRp; u[65] = c.ring.outerRp; u[66] = c.celestial.angularRadiusRad; u[67] = c.celestial.phase;
  u[68] = args.nebulaTintRgb[0]; u[69] = args.nebulaTintRgb[1]; u[70] = args.nebulaTintRgb[2]; u[71] = args.nebulaIntensity;
  device.queue.writeBuffer(state.iblUniformBuf, 0, state.iblStaging);

  const pBake = enc.beginComputePass({ label: 'iblBakePass' });
  pBake.setPipeline(res.bakePipeline);
  pBake.setBindGroup(0, state.bakeBG);
  pBake.dispatchWorkgroups(8, 8, 6);
  pBake.end();
  enc.copyTextureToTexture(
    { texture: state.envWriteTex, mipLevel: 0 },
    { texture: state.envCubeTex, mipLevel: 0 },
    [ENV_IBL_SIZE, ENV_IBL_SIZE, 6]
  );

  for (let m = 1; m < ENV_IBL_MIPS; m++) {
    const dstSz = ENV_IBL_SIZE >> m;
    const wg = Math.max(1, Math.ceil(dstSz / 8));
    const pm = enc.beginComputePass({ label: `iblPrefilterMip_${m}` });
    pm.setPipeline(res.prefilterPipeline);
    pm.setBindGroup(0, state.prefilterBGs[m - 1]);
    pm.dispatchWorkgroups(wg, wg, 6);
    pm.end();
    enc.copyTextureToTexture(
      { texture: state.envWriteTex, mipLevel: m },
      { texture: state.envCubeTex, mipLevel: m },
      [dstSz, dstSz, 6]
    );
  }

  const pSh = enc.beginComputePass({ label: 'iblShReducePass' });
  pSh.setPipeline(res.shPipeline);
  pSh.setBindGroup(0, state.shBG);
  pSh.dispatchWorkgroups(1);
  pSh.end();

  enc.copyBufferToBuffer(state.shStorageBuf, 0, state.envUniformBuf, 0, 144);
}

export function destroyCanvasEnvLightingState(state: CanvasEnvLightingState | null): void {
  if (!state) return;
  state.envUniformBuf.destroy();
  state.iblUniformBuf.destroy();
  state.shStorageBuf.destroy();
  for (const pb of state.prefilterParamBufs) pb.destroy();
  state.envCubeTex.destroy();
  state.envWriteTex.destroy();
  state.csmShadowTex.destroy();
}
