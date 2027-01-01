/**
 * Zook Astro — Unified True 3DGS Raw-WebGPU Ground, Flora, Mist & Sky Pipeline
 *
 * Orchestrates the single-pass sorted 3DGS engine inside `TerrainViewportCanvas`:
 *   0. Real-Time 4-Layer Volumetric Canopy Shadow Map (`terrainCanopyShadow.wgsl`)
 *   1. Procedural SoA Biome Emitters (up to `20M` splats, dynamic capacity bucketing)
 *   2. EWA 3D-to-2D Covariance Projection & Compaction (`terrainSplatEwaProject.wgsl`)
 *   3. 3-Pass 8-Bit LSD GPU Radix Sort (`terrainSplatRadixSort.wgsl`)
 *   4. Exact Flat-Top Super-Gaussian Linear HDR Reverse-Z Rasterizer (`terrainSplatRender.wgsl`)
 */

import samplePlanetWgsl from '../planetGen/samplePlanet.wgsl?raw';
import planetCellNoiseWgsl from '../planetGen/planetCellNoise.wgsl?raw';
import terrainHeroTreeWoodSplatsWgsl from './terrainHeroTreeWoodSplats.wgsl?raw';
import terrainCanopySurfelsWgsl from './terrainCanopySurfels.wgsl?raw';
import terrainShrubSplatsWgsl from './terrainShrubSplats.wgsl?raw';
import terrainGroundSurfelsWgsl from './terrainGroundSurfels.wgsl?raw';
import terrainAtmoDustAndCloudsWgsl from './terrainAtmoDustAndClouds.wgsl?raw';
import terrainSplatEwaProjectWgsl from './terrainSplatEwaProject.wgsl?raw';
import terrainSplatRadixSortWgsl from './terrainSplatRadixSort.wgsl?raw';
import terrainSplatRenderWgsl from './terrainSplatRender.wgsl?raw';
import { reportSplatTelemetry, type SplatTierBudget } from './splatConfig';
import { createGroundSplatLayouts, type GroundSplatBindGroupLayouts } from './terrainSplatLayouts';
import {
  CANOPY_SHADOW_RES, CANOPY_SHADOW_SPAN_M, createCanopyShadowPipelines, createCanopyShadowState,
  destroyCanopyShadowState, dispatchCanopyShadow, type CanopyShadowPipelines, type CanopyShadowState,
} from './terrainCanopyShadow';
import {
  MAX_SPLAT_DRIVER_CAPACITY, SPLAT_TOTAL_BYTES_PER_SPLAT, computeDeviceMaxSplats,
  createSplatSortDriverState, destroySplatSortDriverState, encodeEwaProjectAndRadixSort,
  encodeResetEmitted, quantizeSplatCapacity, resizeSplatSortDriverState, writeEwaAndRenderUniforms,
  type SplatSortDriverState, type SplatSortPipelines,
} from './terrainSplatSortDriver';
import { TREE_ARCHETYPE_COUNT, TREE_MAX_PER_ARCHETYPE } from '../planetGen/terrainTreeMesh';
import { SHRUB_MAX_PER_VARIANT, SHRUB_VARIANT_COUNT } from '../planetGen/terrainShrubMesh';
import type { VolumetricSplatsMode } from '../../graphicsSettings';

const SPLAT_EMIT_UNIFORM_BYTES = 192;
const GRASS_WG_X_MAX = 32_768;
const f16TmpF32 = new Float32Array(1);
const f16TmpU32 = new Uint32Array(f16TmpF32.buffer);

function f32ToF16(val: number): number {
  f16TmpF32[0] = val;
  const x = f16TmpU32[0];
  const sign = (x >>> 16) & 0x8000;
  const exp = ((x >>> 23) & 0xff) - 112;
  let mant = x & 0x007fffff;
  if (exp <= 0) {
    if (exp < -10) return sign;
    mant = (mant | 0x00800000) >>> (1 - exp);
    return sign | ((mant + 0x00001000) >>> 13);
  }
  if (exp === 143) return sign | 0x7c00 | (mant ? 1 : 0);
  mant += 0x00001000;
  if (mant & 0x00800000) return sign | (exp + 1 >= 31 ? 0x7c00 : (exp + 1) << 10);
  return sign | (exp >= 31 ? 0x7c00 : (exp << 10) | (mant >>> 13));
}

function pack2x16Float(x: number, y: number): number {
  return (f32ToF16(x) | (f32ToF16(y) << 16)) >>> 0;
}

export interface SharedGroundSplatResources {
  layouts: GroundSplatBindGroupLayouts;
  shadowPipes: CanopyShadowPipelines;
  sortPipes: SplatSortPipelines;
  emitHeroTreeWoodPipeline: GPUComputePipeline;
  emitLod0CanopyPipeline: GPUComputePipeline;
  emitLod1CanopyPipeline: GPUComputePipeline;
  emitShrubSplatsPipeline: GPUComputePipeline;
  emitTerrainPipeline: GPUComputePipeline;
  emitGrassPipeline: GPUComputePipeline;
  emitAtmoDustPipeline: GPUComputePipeline;
  emitSkyCloudsPipeline: GPUComputePipeline;
}

export interface CanvasGroundSplatState {
  deviceMaxSplats: number;
  terrainUniformBuf: GPUBuffer;
  treeInstancesBuf: GPUBuffer;
  treeIndirectBuf: GPUBuffer;
  shrubInstancesBuf?: GPUBuffer;
  shrubIndirectBuf?: GPUBuffer;
  ringMetaBuf: GPUBuffer;
  bakedSamplesBuf: GPUBuffer;
  bakedLandformsBuf: GPUBuffer;
  bakedNormalsBuf: GPUBuffer;
  emitUniformBuf: GPUBuffer;
  emitStaging: ArrayBuffer;
  emitU32: Uint32Array;
  emitF32: Float32Array;
  shadowState: CanopyShadowState;
  canopyEmitBG: GPUBindGroup;
  shrubEmitBG: GPUBindGroup | null;
  terrainEmitBG: GPUBindGroup;
  driver: SplatSortDriverState;
  lastEmitKey: string; lastShadowKey: string;
  lastEmitCamX: number; lastEmitCamY: number; lastEmitCamZ: number;
  lastEmitFwdX: number; lastEmitFwdY: number; lastEmitFwdZ: number;
}

export type SplatWakePoint = readonly [number, number, number, number];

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
  pressureBar?: number;
  displayLayer: number;
  timeSec: number;
  lodDistanceScale: number;
  planetSeed: number;
  scatterVersion: string;
  camPos: readonly [number, number, number];
  camFwd: readonly [number, number, number];
  tileRelCam: readonly [number, number, number];
  sunDir?: readonly [number, number, number];
  viewMat: Float32Array;
  projMat: Float32Array;
  viewport: readonly [number, number];
  nearM: number;
  fovRad: number;
  windStrength?: number;
  gustTimes?: readonly [number, number, number, number];
  dofEnabled?: boolean;
  wakeTrail?: readonly [SplatWakePoint, SplatWakePoint, SplatWakePoint];
  forceEmit: boolean;
}

const sharedResCache = new WeakMap<GPUDevice, Map<GPUTextureFormat, Promise<SharedGroundSplatResources | null>>>();

export function createSharedGroundSplatResources(
  device: GPUDevice,
  format: GPUTextureFormat = 'rgba16float'
): Promise<SharedGroundSplatResources | null> {
  let byFmt = sharedResCache.get(device);
  if (!byFmt) { byFmt = new Map(); sharedResCache.set(device, byFmt); }
  const existing = byFmt.get(format);
  if (existing) return existing;

  const promise = (async (): Promise<SharedGroundSplatResources | null> => {
    try {
      const prefix = `${samplePlanetWgsl}\n${planetCellNoiseWgsl}\n`;
      const mods: readonly [string, GPUShaderModule][] = [
        ['heroTreeWood', device.createShaderModule({ label: 'terrainHeroTreeWoodMod', code: `${prefix}${terrainHeroTreeWoodSplatsWgsl}` })],
        ['canopySurfels', device.createShaderModule({ label: 'terrainCanopySurfelsMod', code: `${prefix}${terrainCanopySurfelsWgsl}` })],
        ['shrubSplats', device.createShaderModule({ label: 'terrainShrubSplatsMod', code: `${prefix}${terrainShrubSplatsWgsl}` })],
        ['groundSurfels', device.createShaderModule({ label: 'terrainGroundSurfelsMod', code: `${prefix}${terrainGroundSurfelsWgsl}` })],
        ['atmoDustClouds', device.createShaderModule({ label: 'terrainAtmoDustCloudsMod', code: `${prefix}${terrainAtmoDustAndCloudsWgsl}` })],
        ['ewaProject', device.createShaderModule({ label: 'terrainSplatEwaProjectMod', code: terrainSplatEwaProjectWgsl })],
        ['radixSort', device.createShaderModule({ label: 'terrainSplatRadixSortMod', code: terrainSplatRadixSortWgsl })],
        ['splatRender', device.createShaderModule({ label: 'terrainSplatRenderMod', code: terrainSplatRenderWgsl })],
      ];

      const [infos, shadowPipes] = await Promise.all([
        Promise.all(mods.map(([, m]) => m.getCompilationInfo())),
        createCanopyShadowPipelines(device),
      ]);
      const errs: string[] = [];
      infos.forEach((info, i) => {
        info.messages.filter((m) => m.type === 'error').forEach((m) => {
          errs.push(`[${mods[i][0]}] L${m.lineNum}:${m.linePos} ${m.message}`);
        });
      });
      if (errs.length > 0) {
        console.error('[splats] WGSL compile errors:\n' + errs.join('\n'));
        return null;
      }

      const [woodMod, canopyMod, shrubMod, groundMod, atmoMod, ewaMod, radixMod, renderMod] = mods.map(([, m]) => m);
      const layouts = createGroundSplatLayouts(device);
      const pl = (bgl: GPUBindGroupLayout) => device.createPipelineLayout({ bindGroupLayouts: [bgl] });
      const cp = (label: string, layout: GPUPipelineLayout, module: GPUShaderModule, entryPoint: string) =>
        device.createComputePipelineAsync({ label, layout, compute: { module, entryPoint } });

      const canopyPL = pl(layouts.canopyEmitBGL);
      const terrainPL = pl(layouts.terrainEmitBGL);
      const ewaResetPL = pl(layouts.ewaResetFinalizeBGL);
      const ewaProjectPL = pl(layouts.ewaProjectBGL);
      const radixHistPL = pl(layouts.radixHistBGL);
      const radixScanPL = pl(layouts.radixScanBGL);
      const radixReorderPL = pl(layouts.radixReorderBGL);

      const [
        emitHeroTreeWoodPipeline, emitLod0CanopyPipeline, emitLod1CanopyPipeline, emitShrubSplatsPipeline,
        emitTerrainPipeline, emitGrassPipeline, emitAtmoDustPipeline, emitSkyCloudsPipeline,
        resetEmittedPipeline, prepareProjectPipeline, ewaProjectPipeline, finalizeProjectionPipeline,
        radixHistPipeline, prefixScan512Pipeline, prefixAdd512Pipeline, radixReorderPipeline, splatRenderPipeline,
      ] = await Promise.all([
        cp('splatEmitHeroTreeWood', canopyPL, woodMod, 'cs_emit_hero_tree_wood_splats'),
        cp('splatEmitLod0Canopy', canopyPL, canopyMod, 'cs_emit_lod0_canopy_splats'),
        cp('splatEmitLod1Canopy', canopyPL, canopyMod, 'cs_emit_lod1_canopy_splats'),
        cp('splatEmitShrubSplats', canopyPL, shrubMod, 'cs_emit_shrub_splats'),
        cp('splatEmitTerrain', terrainPL, groundMod, 'cs_emit_terrain_surface_splats'),
        cp('splatEmitGrass', terrainPL, groundMod, 'cs_emit_grass_splats'),
        cp('splatEmitAtmoDust', terrainPL, atmoMod, 'cs_emit_atmo_dust_splats'),
        cp('splatEmitSkyClouds', terrainPL, atmoMod, 'cs_emit_sky_cloud_splats'),
        cp('splatResetEmitted', ewaResetPL, ewaMod, 'cs_reset_emitted'),
        cp('splatPrepareProject', ewaResetPL, ewaMod, 'cs_prepare_project'),
        cp('splatEwaProject', ewaProjectPL, ewaMod, 'cs_ewa_project'),
        cp('splatFinalizeProj', ewaResetPL, ewaMod, 'cs_finalize_projection'),
        cp('splatRadixHist', radixHistPL, radixMod, 'cs_radix_histogram'),
        cp('splatPrefixScan512', radixScanPL, radixMod, 'cs_prefix_scan_512'),
        cp('splatPrefixAdd512', radixScanPL, radixMod, 'cs_prefix_add_512'),
        cp('splatRadixReorder', radixReorderPL, radixMod, 'cs_radix_reorder'),
        device.createRenderPipelineAsync({
          label: 'splatSorted3dgsRender',
          layout: pl(layouts.splatRenderBGL),
          vertex: { module: renderMod, entryPoint: 'vs_splat_render' },
          fragment: {
            module: renderMod,
            entryPoint: 'fs_splat_render',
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
        layouts, shadowPipes,
        sortPipes: {
          resetEmittedPipeline, prepareProjectPipeline, ewaProjectPipeline, finalizeProjectionPipeline,
          radixHistPipeline, prefixScan512Pipeline, prefixAdd512Pipeline, radixReorderPipeline, splatRenderPipeline,
        },
        emitHeroTreeWoodPipeline, emitLod0CanopyPipeline, emitLod1CanopyPipeline, emitShrubSplatsPipeline,
        emitTerrainPipeline, emitGrassPipeline, emitAtmoDustPipeline, emitSkyCloudsPipeline,
      };
    } catch (err) {
      console.error('[splats] Failed to initialize 3DGS ground splat pipelines:', err);
      byFmt?.delete(format);
      return null;
    }
  })();

  byFmt.set(format, promise);
  return promise;
}

function buildEmitBindGroups(
  device: GPUDevice,
  layouts: GroundSplatBindGroupLayouts,
  s: Pick<
    CanvasGroundSplatState,
    | 'terrainUniformBuf' | 'emitUniformBuf' | 'treeInstancesBuf' | 'treeIndirectBuf'
    | 'shrubInstancesBuf' | 'shrubIndirectBuf' | 'ringMetaBuf' | 'bakedSamplesBuf'
    | 'bakedLandformsBuf' | 'bakedNormalsBuf' | 'shadowState' | 'driver'
  >
) {
  const { splatPosShapeBuf, splatAttrsBuf, emittedCountBuf } = s.driver;
  const { canopyShadowView, canopyShadowSampler } = s.shadowState;
  const mkFlora = (instBuf: GPUBuffer, indBuf: GPUBuffer) => device.createBindGroup({
    layout: layouts.canopyEmitBGL,
    entries: [
      { binding: 0, resource: { buffer: s.terrainUniformBuf } }, { binding: 1, resource: { buffer: s.emitUniformBuf } },
      { binding: 2, resource: { buffer: instBuf } }, { binding: 3, resource: { buffer: indBuf } },
      { binding: 4, resource: { buffer: splatPosShapeBuf } }, { binding: 5, resource: { buffer: splatAttrsBuf } },
      { binding: 6, resource: { buffer: emittedCountBuf } },
      { binding: 7, resource: canopyShadowView }, { binding: 8, resource: canopyShadowSampler },
    ],
  });
  return {
    canopyEmitBG: mkFlora(s.treeInstancesBuf, s.treeIndirectBuf),
    shrubEmitBG: s.shrubInstancesBuf && s.shrubIndirectBuf ? mkFlora(s.shrubInstancesBuf, s.shrubIndirectBuf) : null,
    terrainEmitBG: device.createBindGroup({
      layout: layouts.terrainEmitBGL,
      entries: [
        { binding: 0, resource: { buffer: s.terrainUniformBuf } }, { binding: 1, resource: { buffer: s.emitUniformBuf } },
        { binding: 2, resource: { buffer: s.ringMetaBuf } }, { binding: 3, resource: { buffer: s.bakedSamplesBuf } },
        { binding: 4, resource: { buffer: s.bakedLandformsBuf } }, { binding: 5, resource: { buffer: s.bakedNormalsBuf } },
        { binding: 6, resource: { buffer: splatPosShapeBuf } }, { binding: 7, resource: { buffer: splatAttrsBuf } },
        { binding: 8, resource: { buffer: emittedCountBuf } },
        { binding: 9, resource: canopyShadowView }, { binding: 10, resource: canopyShadowSampler },
      ],
    }),
  };
}

export function createCanvasGroundSplatState(
  device: GPUDevice, res: SharedGroundSplatResources,
  terrainUniformBuf: GPUBuffer, treeInstancesBuf: GPUBuffer, treeIndirectBuf: GPUBuffer,
  ringMetaBuf: GPUBuffer, bakedSamplesBuf: GPUBuffer, bakedLandformsBuf: GPUBuffer, bakedNormalsBuf: GPUBuffer,
  shrubInstancesBuf?: GPUBuffer, shrubIndirectBuf?: GPUBuffer
): CanvasGroundSplatState {
  const deviceMaxSplats = computeDeviceMaxSplats(device, MAX_SPLAT_DRIVER_CAPACITY);
  const initialCapacity = quantizeSplatCapacity(524_288, deviceMaxSplats);
  const emitUniformBuf = device.createBuffer({
    label: 'groundSplatEmitUniformBuf', size: SPLAT_EMIT_UNIFORM_BYTES,
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
  });
  const emitStaging = new ArrayBuffer(SPLAT_EMIT_UNIFORM_BYTES);
  const shadowState = createCanopyShadowState(
    device, res.shadowPipes, treeInstancesBuf, treeIndirectBuf, shrubInstancesBuf, shrubIndirectBuf
  );
  const driver = createSplatSortDriverState(device, res.layouts, initialCapacity);
  const emitBGs = buildEmitBindGroups(device, res.layouts, {
    terrainUniformBuf, emitUniformBuf, treeInstancesBuf, treeIndirectBuf,
    shrubInstancesBuf, shrubIndirectBuf, ringMetaBuf, bakedSamplesBuf, bakedLandformsBuf, bakedNormalsBuf,
    shadowState, driver,
  });
  return {
    deviceMaxSplats, terrainUniformBuf, treeInstancesBuf, treeIndirectBuf,
    shrubInstancesBuf, shrubIndirectBuf, ringMetaBuf, bakedSamplesBuf, bakedLandformsBuf, bakedNormalsBuf,
    emitUniformBuf, emitStaging, emitU32: new Uint32Array(emitStaging), emitF32: new Float32Array(emitStaging),
    shadowState, ...emitBGs, driver,
    lastEmitKey: '', lastShadowKey: '', lastEmitCamX: Infinity, lastEmitCamY: Infinity, lastEmitCamZ: Infinity,
    lastEmitFwdX: 0, lastEmitFwdY: 0, lastEmitFwdZ: 1,
  };
}

type ExtendedBudget = SplatTierBudget & {
  grassBladeBudget?: number; atmoDustSplats?: number; heroWoodCap?: number; shrubSplatCap?: number;
};

export function dispatchGroundSplats(
  device: GPUDevice, enc: GPUCommandEncoder, res: SharedGroundSplatResources,
  state: CanvasGroundSplatState, args: DispatchGroundSplatsArgs
): void {
  const desiredCap = quantizeSplatCapacity(args.budget.surfaceSplatBudget, state.deviceMaxSplats);
  let capacityChanged = false;
  if (desiredCap > state.driver.capacity) {
    resizeSplatSortDriverState(device, res.layouts, state.driver, desiredCap);
    Object.assign(state, buildEmitBindGroups(device, res.layouts, state));
    capacityChanged = true;
  }

  const maxSplats = Math.min(state.driver.capacity, args.budget.surfaceSplatBudget);
  const extBudget = args.budget as ExtendedBudget;
  const fullTerrain = args.splatMode === 'full' && !args.isNoSurface && args.displayLayer === 0;
  const ringCount = fullTerrain ? 6 : 0;
  const subDiv = args.budget.terrainSubDiv;
  const heroWoodCap = extBudget.heroWoodCap ?? Math.max(16_384, Math.floor(maxSplats * 0.10));
  const shrubSplatCap = extBudget.shrubSplatCap ?? Math.max(24_576, Math.floor(maxSplats * 0.10));
  const baseNearCap = Math.floor(maxSplats * (fullTerrain ? 0.34 : 0.42));
  const nearCanopyCap = Math.min(Math.floor(maxSplats * 0.50), Math.max(baseNearCap, heroWoodCap + shrubSplatCap));
  const grassBladeBudget = extBudget.grassBladeBudget ?? Math.min(262_144, Math.floor((maxSplats * 0.28) / 64) * 64);
  const atmoDustSplats = args.isNoSurface ? 0 : (extBudget.atmoDustSplats ?? Math.min(16_384, Math.floor((maxSplats * 0.015) / 64) * 64));
  const skyCloudSplats = args.cloudQualityInt > 0 && args.cloudCoverage > 0.02 ? args.budget.groundSkyCloudSplats : 0;

  const windStrength = args.windStrength ?? 1.0;
  const gustTimes = args.gustTimes ?? [-99, -99, -99, -99];
  const [wake0, wake1, wake2] = args.wakeTrail ?? ([[0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]] as const);
  const pixelRad = args.fovRad / Math.max(1, args.viewport[1]);

  const [sunX, sunY, sunZ] = args.sunDir ?? ([0.45, 0.7, 0.45] as const);
  const invSunY = 1.0 / Math.max(0.24, sunY);
  const texelM = CANOPY_SHADOW_SPAN_M / CANOPY_SHADOW_RES;
  const shOrigE = Math.round(args.camPos[0] / texelM) * texelM;
  const shOrigN = Math.round(-args.camPos[2] / texelM) * texelM;

  const fwdE = args.camFwd[0], fwdN = -args.camFwd[2], fwdLen = Math.hypot(fwdE, fwdN);
  const packedCamFwdEN = fwdLen > 1e-4 ? pack2x16Float(fwdE / fwdLen, fwdN / fwdLen) : 0;

  const floraActive = args.hasBiosphere && !args.isMolten && !args.isNoSurface;
  const pressureBar = args.pressureBar ?? 1.0;
  const atmoActive = atmoDustSplats > 0 && (pressureBar > 0.002 || args.isMolten);
  const hasAnimated = floraActive || atmoActive || skyCloudSplats > 0;
  const emitKey = [
    args.planetSeed, args.scatterVersion, args.splatMode, maxSplats, subDiv, grassBladeBudget,
    atmoActive ? atmoDustSplats : 0, skyCloudSplats, args.cloudQualityInt, Math.round(args.cloudCoverage * 20),
    args.splatSizeScale.toFixed(2), fullTerrain ? 1 : 0,
    sunX.toFixed(2), sunY.toFixed(2), sunZ.toFixed(2),
    hasAnimated ? Math.floor(args.timeSec * 60) : 0,
  ].join('|');

  const camMove = Number.isFinite(state.lastEmitCamX)
    ? Math.hypot(args.camPos[0] - state.lastEmitCamX, args.camPos[1] - state.lastEmitCamY, args.camPos[2] - state.lastEmitCamZ)
    : Infinity;
  const camDot = args.camFwd[0] * state.lastEmitFwdX + args.camFwd[1] * state.lastEmitFwdY + args.camFwd[2] * state.lastEmitFwdZ;
  const needEmit = capacityChanged || args.forceEmit || hasAnimated || emitKey !== state.lastEmitKey || camMove > 1.5 || camDot < 0.996;

  writeEwaAndRenderUniforms(device, state.driver, {
    viewMat: args.viewMat, projMat: args.projMat, tileRelCam: args.tileRelCam,
    nearM: args.nearM, viewport: args.viewport, maxSplats, dofEnabled: Boolean(args.dofEnabled),
  });

  const tEmit0 = performance.now();
  let lastEmitMs: number | undefined;
  if (needEmit) {
    const shadowKey = `${args.planetSeed}|${args.scatterVersion}|${shOrigE.toFixed(1)}|${shOrigN.toFixed(1)}|${sunX.toFixed(2)}|${sunY.toFixed(2)}|${sunZ.toFixed(2)}|${floraActive ? 1 : 0}`;
    if (capacityChanged || args.forceEmit || shadowKey !== state.lastShadowKey) {
      dispatchCanopyShadow(device, enc, res.shadowPipes, state.shadowState, {
        originEast: shOrigE, originNorth: shOrigN, spanM: CANOPY_SHADOW_SPAN_M,
        sunDir: [sunX, sunY, sunZ], invSunY, floraActive,
      });
      state.lastShadowKey = shadowKey;
    }

    const u32 = state.emitU32;
    const f32 = state.emitF32;
    u32[0] = maxSplats; u32[1] = nearCanopyCap; u32[2] = subDiv; u32[3] = grassBladeBudget;
    u32[4] = args.budget.lod0PuffsPerTree; u32[5] = args.budget.lod1PuffsPerTree;
    u32[6] = fullTerrain ? 1 : 0; u32[7] = ringCount;
    f32[8] = args.cloudCoverage; f32[9] = args.timeSec; f32[10] = args.splatSizeScale; f32[11] = args.lodDistanceScale;
    f32[12] = args.hasBiosphere ? 1 : 0; f32[13] = args.hasLiquid ? 1 : 0;
    f32[14] = args.isMolten ? 1 : 0; f32[15] = args.isNoSurface ? 1 : 0;
    f32[16] = windStrength; f32[17] = pixelRad; f32[18] = skyCloudSplats; f32[19] = args.cloudQualityInt;
    f32[20] = gustTimes[0]; f32[21] = gustTimes[1]; f32[22] = gustTimes[2]; f32[23] = gustTimes[3];
    f32[24] = args.cloudColorRgb[0]; f32[25] = args.cloudColorRgb[1]; f32[26] = args.cloudColorRgb[2]; f32[27] = args.planetRadiusM;
    f32[28] = wake0[0]; f32[29] = wake0[1]; f32[30] = wake0[2]; f32[31] = wake0[3];
    f32[32] = wake1[0]; f32[33] = wake1[1]; f32[34] = wake1[2]; f32[35] = wake1[3];
    f32[36] = wake2[0]; f32[37] = wake2[1]; f32[38] = wake2[2]; f32[39] = wake2[3];
    u32[40] = atmoDustSplats; u32[41] = skyCloudSplats; u32[42] = maxSplats; u32[43] = packedCamFwdEN;
    f32[44] = shOrigE; f32[45] = shOrigN; f32[46] = CANOPY_SHADOW_SPAN_M; f32[47] = invSunY;
    device.queue.writeBuffer(state.emitUniformBuf, 0, state.emitStaging);

    encodeResetEmitted(enc, res.sortPipes, state.driver);

    const treeWG = Math.ceil(TREE_MAX_PER_ARCHETYPE / 64);
    const shrubWG = Math.ceil(SHRUB_MAX_PER_VARIANT / 64);
    const pEmit = enc.beginComputePass();
    if (floraActive) {
      pEmit.setPipeline(res.emitHeroTreeWoodPipeline); pEmit.setBindGroup(0, state.canopyEmitBG);
      pEmit.dispatchWorkgroups(treeWG, TREE_ARCHETYPE_COUNT, 1);
      pEmit.setPipeline(res.emitLod0CanopyPipeline); pEmit.setBindGroup(0, state.canopyEmitBG);
      pEmit.dispatchWorkgroups(treeWG, TREE_ARCHETYPE_COUNT, 16);
      pEmit.setPipeline(res.emitLod1CanopyPipeline); pEmit.setBindGroup(0, state.canopyEmitBG);
      pEmit.dispatchWorkgroups(treeWG, TREE_ARCHETYPE_COUNT, 1);
      if (state.shrubEmitBG) {
        pEmit.setPipeline(res.emitShrubSplatsPipeline); pEmit.setBindGroup(0, state.shrubEmitBG);
        pEmit.dispatchWorkgroups(shrubWG, SHRUB_VARIANT_COUNT, 4);
      }
    }
    if (skyCloudSplats > 0) {
      pEmit.setPipeline(res.emitSkyCloudsPipeline); pEmit.setBindGroup(0, state.terrainEmitBG);
      pEmit.dispatchWorkgroups(Math.ceil(skyCloudSplats / 64), 1, 1);
    }
    if (atmoActive) {
      pEmit.setPipeline(res.emitAtmoDustPipeline); pEmit.setBindGroup(0, state.terrainEmitBG);
      pEmit.dispatchWorkgroups(Math.ceil(atmoDustSplats / 64), 1, 1);
    }
    if (fullTerrain && ringCount > 0) {
      const axisWG = Math.ceil((64 * subDiv) / 8);
      pEmit.setPipeline(res.emitTerrainPipeline); pEmit.setBindGroup(0, state.terrainEmitBG);
      pEmit.dispatchWorkgroups(axisWG, axisWG, ringCount);
    }
    if (!args.isNoSurface && grassBladeBudget > 0) {
      const totalGrassWG = Math.ceil(grassBladeBudget / 64);
      pEmit.setPipeline(res.emitGrassPipeline); pEmit.setBindGroup(0, state.terrainEmitBG);
      pEmit.dispatchWorkgroups(Math.min(totalGrassWG, GRASS_WG_X_MAX), Math.ceil(totalGrassWG / GRASS_WG_X_MAX), 1);
    }
    pEmit.end();

    state.lastEmitKey = emitKey;
    state.lastEmitCamX = args.camPos[0]; state.lastEmitCamY = args.camPos[1]; state.lastEmitCamZ = args.camPos[2];
    state.lastEmitFwdX = args.camFwd[0]; state.lastEmitFwdY = args.camFwd[1]; state.lastEmitFwdZ = args.camFwd[2];
    lastEmitMs = performance.now() - tEmit0;
  }

  const tSort0 = performance.now();
  encodeEwaProjectAndRadixSort(enc, res.sortPipes, state.driver);
  const lastSortMs = performance.now() - tSort0;

  reportSplatTelemetry({
    groundSurfaceSplats: maxSplats, groundCanopySplats: nearCanopyCap, groundSkySplats: skyCloudSplats,
    groundSortCapacity: maxSplats, deviceMaxSplats: state.deviceMaxSplats,
    deviceMaxStorageBindingMiB: Math.round((state.deviceMaxSplats * 32) / (1024 * 1024)),
    vramEstimateMb: Math.max(1, Math.round((state.driver.capacity * SPLAT_TOTAL_BYTES_PER_SPLAT) / (1024 * 1024))),
    ...(lastEmitMs !== undefined ? { lastEmitMs } : {}), lastSortMs,
  });
}

export function encodeSurfaceSplatDraws(pass: GPURenderPassEncoder, res: SharedGroundSplatResources, state: CanvasGroundSplatState): void {
  pass.setPipeline(res.sortPipes.splatRenderPipeline);
  pass.setBindGroup(0, state.driver.splatRenderBG);
  pass.drawIndirect(state.driver.drawIndirectArgsBuf, 0);
}

export function encodeSkyCloudSplatDraws(_pass: GPURenderPassEncoder, _res: SharedGroundSplatResources, _state: CanvasGroundSplatState): void {}

export function encodeGroundSplatDraws(pass: GPURenderPassEncoder, res: SharedGroundSplatResources, state: CanvasGroundSplatState): void {
  encodeSurfaceSplatDraws(pass, res, state);
}

export function destroyCanvasGroundSplatState(state: CanvasGroundSplatState): void {
  state.emitUniformBuf.destroy();
  destroyCanopyShadowState(state.shadowState);
  destroySplatSortDriverState(state.driver);
}
