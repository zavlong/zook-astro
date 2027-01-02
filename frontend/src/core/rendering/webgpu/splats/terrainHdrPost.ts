/**
 * Zook Astro — True `rgba16float` HDR Render Target, Half-Res Bloom & ACES Post Driver
 *
 * Explicit GPUBindGroupLayouts (zero `'auto'`), 0 storage buffers.
 * Pipeline: full-res `hdrColorTex` -> half-res `bloomExtract` (0.96 / knee 0.48)
 * -> 9-tap separable `bloomBlurH` & `bloomBlurV` -> quarter-res `bloomDownQ`
 * -> wide 9-tap separable `bloomBlurQH` & `bloomBlurQV` -> `hdrComposite`
 * (dual-tier bloom*0.34 + radial sun-shafts + Stephen Hill ACES Filmic + vignette + sRGB).
 */

import terrainHdrPostWgsl from './terrainHdrPost.wgsl?raw';

export const HDR_COLOR_FORMAT: GPUTextureFormat = 'rgba16float';
const HDR_POST_UNIFORM_BYTES = 64;

export interface SharedHdrPostResources {
  outputFormat: GPUTextureFormat;
  singleTexBGL: GPUBindGroupLayout;
  compositeBGL: GPUBindGroupLayout;
  linearSampler: GPUSampler;
  bloomExtractPipeline: GPURenderPipeline;
  bloomBlurHPipeline: GPURenderPipeline;
  bloomBlurVPipeline: GPURenderPipeline;
  bloomDownQPipeline: GPURenderPipeline;
  bloomBlurQHPipeline: GPURenderPipeline;
  bloomBlurQVPipeline: GPURenderPipeline;
  hdrCompositePipeline: GPURenderPipeline;
}

export interface CanvasHdrPostState {
  width: number;
  height: number;
  halfWidth: number;
  halfHeight: number;
  quarterWidth: number;
  quarterHeight: number;
  hdrColorTex: GPUTexture;
  hdrColorView: GPUTextureView;
  bloomTexA: GPUTexture;
  bloomViewA: GPUTextureView;
  bloomTexB: GPUTexture;
  bloomViewB: GPUTextureView;
  bloomQuarterA: GPUTexture;
  bloomViewQuarterA: GPUTextureView;
  bloomQuarterB: GPUTexture;
  bloomViewQuarterB: GPUTextureView;
  uniformBuf: GPUBuffer;
  uniformStaging: ArrayBuffer;
  uniformF32: Float32Array;
  bloomExtractBG: GPUBindGroup;
  bloomBlurHBG: GPUBindGroup;
  bloomBlurVBG: GPUBindGroup;
  bloomDownQBG: GPUBindGroup;
  bloomBlurQHBG: GPUBindGroup;
  bloomBlurQVBG: GPUBindGroup;
  hdrCompositeBG: GPUBindGroup;
}

export interface HdrPostFrameParams {
  sunScreenNdc: readonly [number, number];
  sunShaftStrength: number;
  starTintRgb: readonly [number, number, number];
  threshold?: number;
  knee?: number;
  bloomStrength?: number;
  exposure?: number;
}

const sharedHdrCache = new WeakMap<GPUDevice, Map<GPUTextureFormat, Promise<SharedHdrPostResources | null>>>();

export function createSharedHdrPostResources(
  device: GPUDevice,
  outputFormat: GPUTextureFormat
): Promise<SharedHdrPostResources | null> {
  let byFmt = sharedHdrCache.get(device);
  if (!byFmt) { byFmt = new Map(); sharedHdrCache.set(device, byFmt); }
  const existing = byFmt.get(outputFormat);
  if (existing) return existing;

  const promise = (async (): Promise<SharedHdrPostResources | null> => {
    try {
      const mod = device.createShaderModule({ label: 'terrainHdrPostMod', code: terrainHdrPostWgsl });
      const info = await mod.getCompilationInfo();
      const errs = info.messages.filter((m) => m.type === 'error');
      if (errs.length > 0) {
        console.error('[hdrPost] WGSL compile errors:\n' + errs.map((m) => `L${m.lineNum}:${m.linePos} ${m.message}`).join('\n'));
        return null;
      }

      const F = GPUShaderStage.FRAGMENT;
      const singleTexBGL = device.createBindGroupLayout({
        label: 'hdrPostSingleTexBGL',
        entries: [
          { binding: 0, visibility: F, buffer: { type: 'uniform' } },
          { binding: 1, visibility: F, texture: { sampleType: 'float' } },
          { binding: 3, visibility: F, sampler: { type: 'filtering' } },
        ],
      });
      const compositeBGL = device.createBindGroupLayout({
        label: 'hdrPostCompositeBGL',
        entries: [
          { binding: 0, visibility: F, buffer: { type: 'uniform' } },
          { binding: 1, visibility: F, texture: { sampleType: 'float' } },
          { binding: 2, visibility: F, texture: { sampleType: 'float' } },
          { binding: 3, visibility: F, sampler: { type: 'filtering' } },
          { binding: 4, visibility: F, texture: { sampleType: 'float' } },
        ],
      });

      const singlePL = device.createPipelineLayout({ bindGroupLayouts: [singleTexBGL] });
      const compositePL = device.createPipelineLayout({ bindGroupLayouts: [compositeBGL] });
      const linearSampler = device.createSampler({
        label: 'hdrPostLinearClampSampler',
        magFilter: 'linear', minFilter: 'linear',
        addressModeU: 'clamp-to-edge', addressModeV: 'clamp-to-edge',
      });

      const mkPipe = (label: string, layout: GPUPipelineLayout, entryPoint: string, format: GPUTextureFormat) =>
        device.createRenderPipelineAsync({
          label, layout,
          vertex: { module: mod, entryPoint: 'vs_fullscreen' },
          fragment: { module: mod, entryPoint, targets: [{ format }] },
          primitive: { topology: 'triangle-list', cullMode: 'none' },
        });

      const [
        bloomExtractPipeline,
        bloomBlurHPipeline,
        bloomBlurVPipeline,
        bloomDownQPipeline,
        bloomBlurQHPipeline,
        bloomBlurQVPipeline,
        hdrCompositePipeline,
      ] = await Promise.all([
        mkPipe('hdrBloomExtractPipe', singlePL, 'fs_bloom_extract', HDR_COLOR_FORMAT),
        mkPipe('hdrBloomBlurHPipe', singlePL, 'fs_bloom_blur_h', HDR_COLOR_FORMAT),
        mkPipe('hdrBloomBlurVPipe', singlePL, 'fs_bloom_blur_v', HDR_COLOR_FORMAT),
        mkPipe('hdrBloomDownQPipe', singlePL, 'fs_bloom_downsample_q', HDR_COLOR_FORMAT),
        mkPipe('hdrBloomBlurQHPipe', singlePL, 'fs_bloom_blur_q_h', HDR_COLOR_FORMAT),
        mkPipe('hdrBloomBlurQVPipe', singlePL, 'fs_bloom_blur_q_v', HDR_COLOR_FORMAT),
        mkPipe('hdrCompositePipe', compositePL, 'fs_hdr_composite', outputFormat),
      ]);

      return {
        outputFormat, singleTexBGL, compositeBGL, linearSampler,
        bloomExtractPipeline, bloomBlurHPipeline, bloomBlurVPipeline,
        bloomDownQPipeline, bloomBlurQHPipeline, bloomBlurQVPipeline,
        hdrCompositePipeline,
      };
    } catch (err) {
      console.error('[hdrPost] Failed to initialize HDR post pipelines:', err);
      byFmt?.delete(outputFormat);
      return null;
    }
  })();

  byFmt.set(outputFormat, promise);
  return promise;
}

function allocateHdrTargets(device: GPUDevice, res: SharedHdrPostResources, uniformBuf: GPUBuffer, width: number, height: number) {
  const safeW = Math.max(2, width | 0);
  const safeH = Math.max(2, height | 0);
  const halfWidth = Math.max(1, safeW >> 1);
  const halfHeight = Math.max(1, safeH >> 1);
  const quarterWidth = Math.max(1, halfWidth >> 1);
  const quarterHeight = Math.max(1, halfHeight >> 1);
  const usage = GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING;

  const hdrColorTex = device.createTexture({ label: 'terrainHdrColorTex', size: [safeW, safeH], format: HDR_COLOR_FORMAT, usage });
  const bloomTexA = device.createTexture({ label: 'terrainHdrBloomTexA', size: [halfWidth, halfHeight], format: HDR_COLOR_FORMAT, usage });
  const bloomTexB = device.createTexture({ label: 'terrainHdrBloomTexB', size: [halfWidth, halfHeight], format: HDR_COLOR_FORMAT, usage });
  const bloomQuarterA = device.createTexture({ label: 'terrainHdrBloomQuarterA', size: [quarterWidth, quarterHeight], format: HDR_COLOR_FORMAT, usage });
  const bloomQuarterB = device.createTexture({ label: 'terrainHdrBloomQuarterB', size: [quarterWidth, quarterHeight], format: HDR_COLOR_FORMAT, usage });
  const hdrColorView = hdrColorTex.createView();
  const bloomViewA = bloomTexA.createView();
  const bloomViewB = bloomTexB.createView();
  const bloomViewQuarterA = bloomQuarterA.createView();
  const bloomViewQuarterB = bloomQuarterB.createView();

  const mkSingle = (texView: GPUTextureView) =>
    device.createBindGroup({
      layout: res.singleTexBGL,
      entries: [
        { binding: 0, resource: { buffer: uniformBuf } },
        { binding: 1, resource: texView },
        { binding: 3, resource: res.linearSampler },
      ],
    });

  return {
    width: safeW, height: safeH, halfWidth, halfHeight, quarterWidth, quarterHeight,
    hdrColorTex, hdrColorView, bloomTexA, bloomViewA, bloomTexB, bloomViewB,
    bloomQuarterA, bloomViewQuarterA, bloomQuarterB, bloomViewQuarterB,
    bloomExtractBG: mkSingle(hdrColorView),
    bloomBlurHBG: mkSingle(bloomViewA),
    bloomBlurVBG: mkSingle(bloomViewB),
    bloomDownQBG: mkSingle(bloomViewA),
    bloomBlurQHBG: mkSingle(bloomViewQuarterA),
    bloomBlurQVBG: mkSingle(bloomViewQuarterB),
    hdrCompositeBG: device.createBindGroup({
      layout: res.compositeBGL,
      entries: [
        { binding: 0, resource: { buffer: uniformBuf } },
        { binding: 1, resource: hdrColorView },
        { binding: 2, resource: bloomViewA },
        { binding: 3, resource: res.linearSampler },
        { binding: 4, resource: bloomViewQuarterA },
      ],
    }),
  };
}

export function createCanvasHdrPostState(
  device: GPUDevice, res: SharedHdrPostResources, width: number, height: number
): CanvasHdrPostState {
  const uniformBuf = device.createBuffer({
    label: 'terrainHdrPostUniformBuf',
    size: HDR_POST_UNIFORM_BYTES,
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
  });
  const uniformStaging = new ArrayBuffer(HDR_POST_UNIFORM_BYTES);
  const targets = allocateHdrTargets(device, res, uniformBuf, width, height);
  return { ...targets, uniformBuf, uniformStaging, uniformF32: new Float32Array(uniformStaging) };
}

export function resizeCanvasHdrPostState(
  device: GPUDevice, res: SharedHdrPostResources, state: CanvasHdrPostState, width: number, height: number
): void {
  const safeW = Math.max(2, width | 0);
  const safeH = Math.max(2, height | 0);
  if (state.width === safeW && state.height === safeH) return;
  state.hdrColorTex.destroy();
  state.bloomTexA.destroy();
  state.bloomTexB.destroy();
  state.bloomQuarterA.destroy();
  state.bloomQuarterB.destroy();
  Object.assign(state, allocateHdrTargets(device, res, state.uniformBuf, safeW, safeH));
}

export function encodeHdrPostPasses(
  device: GPUDevice, enc: GPUCommandEncoder, res: SharedHdrPostResources, state: CanvasHdrPostState,
  swapchainView: GPUTextureView, params: HdrPostFrameParams
): void {
  const f = state.uniformF32;
  f[0] = 1 / state.width; f[1] = 1 / state.height;
  f[2] = 1 / state.halfWidth; f[3] = 1 / state.halfHeight;
  f[4] = params.threshold ?? 1.35; f[5] = params.knee ?? 0.30;
  f[6] = params.bloomStrength ?? 0.18; f[7] = params.exposure ?? 0.72;
  f[8] = params.sunScreenNdc[0]; f[9] = params.sunScreenNdc[1];
  f[10] = params.sunShaftStrength; f[11] = res.outputFormat.endsWith('-srgb') ? 0.0 : 1.0;
  f[12] = params.starTintRgb[0]; f[13] = params.starTintRgb[1]; f[14] = params.starTintRgb[2];
  f[15] = state.width / Math.max(1, state.height);
  device.queue.writeBuffer(state.uniformBuf, 0, state.uniformStaging);

  const runPass = (view: GPUTextureView, pipe: GPURenderPipeline, bg: GPUBindGroup) => {
    const p = enc.beginRenderPass({
      colorAttachments: [{ view, loadOp: 'clear', storeOp: 'store', clearValue: { r: 0, g: 0, b: 0, a: 1 } }],
    });
    p.setPipeline(pipe);
    p.setBindGroup(0, bg);
    p.draw(3);
    p.end();
  };

  runPass(state.bloomViewA, res.bloomExtractPipeline, state.bloomExtractBG);
  runPass(state.bloomViewB, res.bloomBlurHPipeline, state.bloomBlurHBG);
  runPass(state.bloomViewA, res.bloomBlurVPipeline, state.bloomBlurVBG);
  runPass(state.bloomViewQuarterA, res.bloomDownQPipeline, state.bloomDownQBG);
  runPass(state.bloomViewQuarterB, res.bloomBlurQHPipeline, state.bloomBlurQHBG);
  runPass(state.bloomViewQuarterA, res.bloomBlurQVPipeline, state.bloomBlurQVBG);
  runPass(swapchainView, res.hdrCompositePipeline, state.hdrCompositeBG);
}

export function destroyCanvasHdrPostState(state: CanvasHdrPostState): void {
  state.hdrColorTex.destroy();
  state.bloomTexA.destroy();
  state.bloomTexB.destroy();
  state.bloomQuarterA.destroy();
  state.bloomQuarterB.destroy();
  state.uniformBuf.destroy();
}
