/**
 * Zook Astro — Stage 5 Depth-Aware Volumetric Cloud Pipeline & CPU Reference Math
 *
 * Manages the offscreen RGBA16F volumetric raymarch pass (`fs_cloud_march`) and
 * full-res depth-aware bilateral upsample composite pass (`fs_cloud_composite`),
 * plus pure exported CPU math helpers tested by Vitest.
 */

import samplePlanetWgsl from './samplePlanet.wgsl?raw';
import planetCellNoiseWgsl from './planetCellNoise.wgsl?raw';
import terrainCloudFieldWgsl from './terrainCloudField.wgsl?raw';
import terrainVolumetricCloudsWgsl from './terrainVolumetricClouds.wgsl?raw';
import {
  createPlanetParamsBuffer,
  packPlanetParams,
  type PlanetParams,
  type PlanetParamsBuffer,
} from './planetParams';
import type { SharedPlanetGpuDevice } from './sharedPlanetGpu';

export type CloudQualityTier = 'off' | 'low' | 'high' | 'ultra';

export interface CloudQualityConfig {
  enabled: boolean;
  resolutionScale: number;
  marchSteps: number;
  lightSteps: number;
  enableCirrus: boolean;
}

export interface CloudShellBounds {
  cloudBaseM: number;
  cloudTopM: number;
  cirrusAltM: number;
  densityScale: number;
}

export interface CloudSlabIntervals {
  count: 0 | 1 | 2;
  t0Near: number;
  t0Far: number;
  t1Near: number;
  t1Far: number;
}

export interface CloudPassFrameInputs {
  invViewProj: Float32Array;
  params: PlanetParams;
  anchorDir: readonly [number, number, number];
  east: readonly [number, number, number];
  north: readonly [number, number, number];
  planetRadiusM: number;
  anchorCell: readonly [number, number, number];
  anchorFrac: readonly [number, number, number];
  tileRelCam: readonly [number, number, number];
  camForwardLocal: readonly [number, number, number];
  /** Exact camera radial altitude above datum radius `planetRadiusM` (meters). */
  camAltExactM: number;
  nearM: number;
  sunDirLocal: readonly [number, number, number];
  timeSec: number;
  /** Surface-level atmospheric pressure (bar) driving cloud deck altitude bounds. */
  pressureBar: number;
  /** Optional local barometric pressure at camera altitude for haze (defaults to `pressureBar`). */
  localPressureBar?: number;
  atmoOpacity: number;
  cloudCoverage: number;
  hasLiquid: boolean;
  isNoSurface: boolean;
  isUnderwater: boolean;
  cloudHex: string;
  atmoHex: string;
  starColorHex: string;
  skyZenithHex: string;
  skyHorizonHex: string;
  cloudsQuality: CloudQualityTier;
}

export type CloudShaderCompilerFn = (
  device: GPUDevice,
  label: string,
  code: string
) => Promise<GPUShaderModule>;

export interface SharedCloudResources {
  marchPipeline: GPURenderPipeline;
  compositePipeline: GPURenderPipeline;
}

export interface CanvasCloudState {
  device: GPUDevice;
  uniformBuf: GPUBuffer;
  uniformStaging: ArrayBuffer;
  uniformF32: Float32Array;
  uniformU32: Uint32Array;
  uniformI32: Int32Array;
  paramsStaging: PlanetParamsBuffer;
  cloudTex: GPUTexture | null;
  cloudTexView: GPUTextureView | null;
  cloudW: number;
  cloudH: number;
  cachedDepthTexView: GPUTextureView | null;
  marchBG: GPUBindGroup | null;
  compositeBG: GPUBindGroup | null;
}

export const CLOUD_UNIFORM_BYTE_LENGTH = 368;
const MIN_CLOUD_COVERAGE = 0.005;
const MIN_ATMO_PRESSURE_BAR = 0.02;

const CLOUD_QUALITY_TABLE: Readonly<Record<CloudQualityTier, CloudQualityConfig>> = {
  off: { enabled: false, resolutionScale: 0.5, marchSteps: 0, lightSteps: 0, enableCirrus: false },
  low: { enabled: true, resolutionScale: 0.5, marchSteps: 24, lightSteps: 3, enableCirrus: false },
  high: { enabled: true, resolutionScale: 0.75, marchSteps: 44, lightSteps: 4, enableCirrus: true },
  ultra: { enabled: true, resolutionScale: 1.0, marchSteps: 64, lightSteps: 6, enableCirrus: true },
};

/** Maps `CloudQualityTier` to offscreen scale, march/light step budgets, and cirrus toggle. */
export function resolveCloudQualityConfig(quality: CloudQualityTier): CloudQualityConfig {
  return { ...CLOUD_QUALITY_TABLE[quality] };
}

function clampNum(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

/**
 * Pure CPU reference mirror of `computeCloudShellBoundsM` in `terrainCloudField.wgsl`.
 * Scales cloud base/top/cirrus altitudes by planet class, atmospheric pressure, and gravity.
 */
export function computeCloudShellBoundsCpu(
  planet: Pick<PlanetParams, 'gravity' | 'rotationBands'>,
  pressureBar: number,
  isNoSurface: boolean
): CloudShellBounds {
  const pBar = Number.isFinite(pressureBar) ? Math.max(0, pressureBar) : 0;
  if (pBar < MIN_ATMO_PRESSURE_BAR && !isNoSurface) {
    return { cloudBaseM: 0, cloudTopM: 0, cirrusAltM: 0, densityScale: 0 };
  }
  const g = clampNum(Number.isFinite(planet.gravity) && planet.gravity > 0 ? planet.gravity : 1.0, 0.15, 6.0);
  const gScale = clampNum(1.0 / Math.pow(g, 0.45), 0.58, 1.85);

  if (isNoSurface) {
    const base = clampNum(1200 * gScale, 900, 3200);
    const top = clampNum(5400 * gScale, base + 1400, 8200);
    return { cloudBaseM: base, cloudTopM: top, cirrusAltM: clampNum(top + 3200 * gScale, top + 1500, 14000), densityScale: 1.35 };
  }
  const isDenseShroud = planet.rotationBands < -0.5 || planet.rotationBands >= 7.0 || pBar > 12.0;
  if (isDenseShroud) {
    const base = clampNum(1400 * gScale, 1000, 2800);
    const top = clampNum(6800 * gScale, base + 2400, 9500);
    return { cloudBaseM: base, cloudTopM: top, cirrusAltM: clampNum(top + 3800 * gScale, top + 1800, 16000), densityScale: 1.65 };
  }
  if (pBar > 3.0) {
    const base = clampNum(900 * gScale, 700, 2200);
    const top = clampNum(3600 * gScale, base + 1200, 6200);
    return { cloudBaseM: base, cloudTopM: top, cirrusAltM: clampNum(top + 3600 * gScale, top + 1800, 12500), densityScale: 1.25 };
  }
  const base = clampNum(1800 * gScale, 1200, 3400);
  const top = clampNum(4800 * gScale, Math.max(base + 1200, 2400), 6500);
  const cirrus = clampNum(9200 * gScale, top + 2000, 16000);
  const thinAtten = clampNum((pBar - MIN_ATMO_PRESSURE_BAR) / 0.18, 0.35, 1.0);
  return { cloudBaseM: base, cloudTopM: top, cirrusAltM: cirrus, densityScale: thinAtten };
}

/**
 * Pure CPU reference mirror of Reverse-Z `depth32float` linear ray distance reconstruction
 * (`clear = 0.0`, `near -> 1.0`). Returns `1e9` for background sky (`rawDepth <= 1e-7`).
 */
export function reconstructReverseZRayDistanceCpu(
  rawDepth: number,
  nearM: number,
  rayDirLocal: readonly [number, number, number],
  camForwardLocal: readonly [number, number, number]
): number {
  if (!Number.isFinite(rawDepth) || rawDepth <= 1e-7) return 1e9;
  const cosAngle =
    rayDirLocal[0] * camForwardLocal[0] +
    rayDirLocal[1] * camForwardLocal[1] +
    rayDirLocal[2] * camForwardLocal[2];
  return (Math.max(nearM, 1e-4) / rawDepth) / Math.max(cosAngle, 1e-4);
}

function intersectSphereCpu(b: number, camAlt: number, hShell: number, R: number): { hit: boolean; t0: number; t1: number } {
  const cTerm = (camAlt - hShell) * (2.0 * R + camAlt + hShell);
  const disc = b * b - cTerm;
  if (disc < 0) return { hit: false, t0: 0, t1: 0 };
  const s = Math.sqrt(disc);
  const q = b >= 0 ? -b - s : -b + s;
  if (Math.abs(q) < 1e-6) return { hit: true, t0: -s, t1: s };
  const r1 = cTerm / q;
  return { hit: true, t0: Math.min(q, r1), t1: Math.max(q, r1) };
}

/**
 * Cancellation-free CPU reference mirror of `vcIntersectCloudSlab` in `terrainVolumetricClouds.wgsl`.
 * Solves exact `[tNear, tFar]` ray intervals (including optional far-limb 2nd interval) from
 * below cloud base, inside the cloud deck, or above cloud top, with scene depth & ocean occlusion.
 */
export function intersectCloudSlabCpu(
  camAltExactM: number,
  rayDirLocal: readonly [number, number, number],
  tileRelCam: readonly [number, number, number],
  planetRadiusM: number,
  cloudBaseM: number,
  cloudTopM: number,
  sceneDepthM: number = 1e9,
  oceanOcclude: boolean = false
): CloudSlabIntervals {
  const empty: CloudSlabIntervals = { count: 0, t0Near: 0, t0Far: 0, t1Near: 0, t1Far: 0 };
  if (cloudTopM <= cloudBaseM + 1.0) return empty;

  const rLen = Math.hypot(rayDirLocal[0], rayDirLocal[1], rayDirLocal[2]) || 1;
  const rx = rayDirLocal[0] / rLen;
  const ry = rayDirLocal[1] / rLen;
  const rz = rayDirLocal[2] / rLen;
  const R = Math.max(planetRadiusM, 1000);
  const b = R * ry + (-tileRelCam[0] * rx - tileRelCam[1] * ry - tileRelCam[2] * rz);

  let tMax = Math.max(0, sceneDepthM);
  if (oceanOcclude && camAltExactM > 0) {
    const seaHit = intersectSphereCpu(b, camAltExactM, 0, R);
    if (seaHit.hit && seaHit.t0 > 0) tMax = Math.min(tMax, seaHit.t0);
  }
  if (tMax <= 0.5) return empty;

  const outHit = intersectSphereCpu(b, camAltExactM, cloudTopM, R);
  if (!outHit.hit || outHit.t1 <= 0) return empty;
  const inHit = intersectSphereCpu(b, camAltExactM, cloudBaseM, R);

  let rawA0 = 0;
  let rawB0 = outHit.t1;
  let rawA1 = 0;
  let rawB1 = 0;
  let hasSecond = false;

  if (camAltExactM < cloudBaseM) {
    rawA0 = Math.max(0, inHit.t1);
  } else {
    rawA0 = camAltExactM <= cloudTopM ? 0 : Math.max(0, outHit.t0);
    if (inHit.hit && inHit.t0 > 0) {
      rawB0 = Math.min(inHit.t0, outHit.t1);
      if (inHit.t1 < outHit.t1) {
        rawA1 = inHit.t1;
        rawB1 = outHit.t1;
        hasSecond = true;
      }
    }
  }

  let count: 0 | 1 | 2 = 0;
  let t0Near = 0;
  let t0Far = 0;
  let t1Near = 0;
  let t1Far = 0;
  const push = (a: number, bVal: number) => {
    const lo = Math.max(0, a);
    const hi = Math.min(tMax, bVal);
    if (hi <= lo + 0.5) return;
    if (count === 0) { t0Near = lo; t0Far = hi; count = 1; }
    else { t1Near = lo; t1Far = hi; count = 2; }
  };
  push(rawA0, rawB0);
  if (hasSecond) push(rawA1, rawB1);
  return { count, t0Near, t0Far, t1Near, t1Far };
}

function writeHex4(f32: Float32Array, offset: number, hex: string, w: number): void {
  const clean = (hex || '#ffffff').replace('#', '');
  const full = clean.length === 3 ? clean.split('').map((ch) => ch + ch).join('') : clean;
  const parsed = parseInt(full, 16);
  const safe = Number.isFinite(parsed) ? parsed : 0xffffff;
  f32[offset + 0] = ((safe >> 16) & 255) / 255;
  f32[offset + 1] = ((safe >> 8) & 255) / 255;
  f32[offset + 2] = (safe & 255) / 255;
  f32[offset + 3] = w;
}

async function defaultCompileShader(
  device: GPUDevice,
  label: string,
  code: string
): Promise<GPUShaderModule> {
  const mod = device.createShaderModule({ label, code });
  const info = await mod.getCompilationInfo();
  const errs = info.messages.filter((m) => m.type === 'error');
  if (errs.length > 0) {
    throw new Error(
      `${label} WGSL compilation failed:\n${errs.map((m) => `L${m.lineNum}:${m.linePos} ${m.message}`).join('\n')}`
    );
  }
  return mod;
}

/** Compiles and caches the volumetric cloud march and bilateral composite render pipelines. */
export async function createSharedCloudResources(
  ctx: SharedPlanetGpuDevice,
  compileShader: CloudShaderCompilerFn = defaultCompileShader
): Promise<SharedCloudResources> {
  const cloudMod = await compileShader(
    ctx.device,
    'terrainVolumetricCloudsModule',
    `${samplePlanetWgsl}\n${planetCellNoiseWgsl}\n${terrainCloudFieldWgsl}\n${terrainVolumetricCloudsWgsl}`
  );
  const [marchPipeline, compositePipeline] = await Promise.all([
    ctx.device.createRenderPipelineAsync({
      label: 'terrainVolumetricCloudMarchPipeline',
      layout: 'auto',
      vertex: { module: cloudMod, entryPoint: 'vs_cloud_quad' },
      fragment: { module: cloudMod, entryPoint: 'fs_cloud_march', targets: [{ format: 'rgba16float' }] },
      primitive: { topology: 'triangle-list', cullMode: 'none' },
    }),
    ctx.device.createRenderPipelineAsync({
      label: 'terrainVolumetricCloudCompositePipeline',
      layout: 'auto',
      vertex: { module: cloudMod, entryPoint: 'vs_cloud_quad' },
      fragment: {
        module: cloudMod,
        entryPoint: 'fs_cloud_composite',
        targets: [
          {
            format: ctx.format,
            blend: {
              color: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' },
              alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' },
            },
          },
        ],
      },
      primitive: { topology: 'triangle-list', cullMode: 'none' },
    }),
  ]);
  return { marchPipeline, compositePipeline };
}

/** Allocates per-canvas uniform buffers and lazily managed offscreen texture/bind-group cache. */
export function createCanvasCloudState(device: GPUDevice, _res: SharedCloudResources): CanvasCloudState {
  const uniformBuf = device.createBuffer({
    label: 'terrainCloudUniformBuf',
    size: CLOUD_UNIFORM_BYTE_LENGTH,
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
  });
  const uniformStaging = new ArrayBuffer(CLOUD_UNIFORM_BYTE_LENGTH);
  return {
    device,
    uniformBuf,
    uniformStaging,
    uniformF32: new Float32Array(uniformStaging),
    uniformU32: new Uint32Array(uniformStaging),
    uniformI32: new Int32Array(uniformStaging),
    paramsStaging: createPlanetParamsBuffer(),
    cloudTex: null,
    cloudTexView: null,
    cloudW: 0,
    cloudH: 0,
    cachedDepthTexView: null,
    marchBG: null,
    compositeBG: null,
  };
}

/** Releases GPU resources owned by a `CanvasCloudState`. */
export function destroyCanvasCloudState(state: CanvasCloudState): void {
  state.cloudTex?.destroy();
  state.cloudTex = null;
  state.cloudTexView = null;
  state.cachedDepthTexView = null;
  state.marchBG = null;
  state.compositeBG = null;
  state.uniformBuf.destroy();
}

/**
 * Encodes Pass 4 (offscreen RGBA16F volumetric raymarch) and Pass 5 (full-res depth-aware
 * bilateral premultiplied-alpha composite onto `swapchainView`).
 * Skips cleanly (returns `false`) when clouds are off, underwater, airless, or `cloudCoverage <= 0.005`.
 */
export function encodeCloudPasses(
  enc: GPUCommandEncoder,
  res: SharedCloudResources,
  state: CanvasCloudState,
  swapchainView: GPUTextureView,
  depthTexView: GPUTextureView,
  w: number,
  h: number,
  inputs: CloudPassFrameInputs
): boolean {
  const cfg = resolveCloudQualityConfig(inputs.cloudsQuality);
  const effCoverage = inputs.isNoSurface ? Math.max(inputs.cloudCoverage, 0.85) : inputs.cloudCoverage;
  const isAirless = !inputs.isNoSurface && inputs.pressureBar < MIN_ATMO_PRESSURE_BAR;
  if (!cfg.enabled || inputs.isUnderwater || isAirless || effCoverage <= MIN_CLOUD_COVERAGE || w < 2 || h < 2) {
    return false;
  }

  const lowW = Math.max(2, Math.round(w * cfg.resolutionScale));
  const lowH = Math.max(2, Math.round(h * cfg.resolutionScale));
  let needBG = state.cachedDepthTexView !== depthTexView || !state.marchBG || !state.compositeBG;

  if (!state.cloudTex || state.cloudW !== lowW || state.cloudH !== lowH) {
    state.cloudTex?.destroy();
    state.cloudTex = state.device.createTexture({
      label: 'terrainVolumetricCloudOffscreenTex',
      size: [lowW, lowH],
      format: 'rgba16float',
      usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
    });
    state.cloudTexView = state.cloudTex.createView();
    state.cloudW = lowW;
    state.cloudH = lowH;
    needBG = true;
  }

  if (needBG && state.cloudTexView) {
    state.marchBG = state.device.createBindGroup({
      label: 'terrainCloudMarchBG',
      layout: res.marchPipeline.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: state.uniformBuf } },
        { binding: 1, resource: depthTexView },
      ],
    });
    state.compositeBG = state.device.createBindGroup({
      label: 'terrainCloudCompositeBG',
      layout: res.compositePipeline.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: state.uniformBuf } },
        { binding: 1, resource: depthTexView },
        { binding: 2, resource: state.cloudTexView },
      ],
    });
    state.cachedDepthTexView = depthTexView;
  }
  if (!state.cloudTexView || !state.marchBG || !state.compositeBG) return false;

  packPlanetParams(inputs.params, state.paramsStaging);
  const f = state.uniformF32;
  const u = state.uniformU32;
  const iv = state.uniformI32;

  f.set(inputs.invViewProj, 0);
  u.set(state.paramsStaging.u32, 16);
  f[32] = inputs.anchorDir[0]; f[33] = inputs.anchorDir[1]; f[34] = inputs.anchorDir[2]; f[35] = inputs.planetRadiusM;
  f[36] = inputs.east[0]; f[37] = inputs.east[1]; f[38] = inputs.east[2]; f[39] = inputs.camAltExactM;
  f[40] = inputs.north[0]; f[41] = inputs.north[1]; f[42] = inputs.north[2]; f[43] = inputs.nearM;
  f[44] = inputs.tileRelCam[0]; f[45] = inputs.tileRelCam[1]; f[46] = inputs.tileRelCam[2]; f[47] = inputs.timeSec;
  f[48] = inputs.camForwardLocal[0]; f[49] = inputs.camForwardLocal[1]; f[50] = inputs.camForwardLocal[2]; f[51] = effCoverage;
  f[52] = inputs.sunDirLocal[0]; f[53] = inputs.sunDirLocal[1]; f[54] = inputs.sunDirLocal[2]; f[55] = inputs.pressureBar;
  writeHex4(f, 56, inputs.cloudHex, inputs.localPressureBar ?? inputs.pressureBar);
  writeHex4(f, 60, inputs.atmoHex, inputs.atmoOpacity);
  writeHex4(f, 64, inputs.starColorHex, inputs.hasLiquid ? 1.0 : 0.0);
  writeHex4(f, 68, inputs.skyZenithHex, inputs.isNoSurface ? 1.0 : 0.0);
  writeHex4(f, 72, inputs.skyHorizonHex, cfg.resolutionScale);
  iv[76] = inputs.anchorCell[0] | 0; iv[77] = inputs.anchorCell[1] | 0; iv[78] = inputs.anchorCell[2] | 0; iv[79] = cfg.marchSteps | 0;
  f[80] = inputs.anchorFrac[0]; f[81] = inputs.anchorFrac[1]; f[82] = inputs.anchorFrac[2]; f[83] = cfg.lightSteps;
  f[84] = cfg.enableCirrus ? 1.0 : 0.0; f[85] = lowW; f[86] = lowH; f[87] = w;
  f[88] = h; f[89] = 0; f[90] = 0; f[91] = 0;

  state.device.queue.writeBuffer(state.uniformBuf, 0, state.uniformStaging);

  const marchPass = enc.beginRenderPass({
    label: 'terrainVolumetricCloudMarchPass',
    colorAttachments: [{ view: state.cloudTexView, loadOp: 'clear', storeOp: 'store', clearValue: { r: 0, g: 0, b: 0, a: 0 } }],
  });
  marchPass.setPipeline(res.marchPipeline);
  marchPass.setBindGroup(0, state.marchBG);
  marchPass.draw(3);
  marchPass.end();

  const compPass = enc.beginRenderPass({
    label: 'terrainVolumetricCloudCompositePass',
    colorAttachments: [{ view: swapchainView, loadOp: 'load', storeOp: 'store' }],
  });
  compPass.setPipeline(res.compositePipeline);
  compPass.setBindGroup(0, state.compositeBG);
  compPass.draw(3);
  compPass.end();
  return true;
}
