/**
 * Zook Astro — Unified True 3DGS Raw-WebGPU Ground, Flora, Water, Mist & Sky Pipeline
 *
 * Orchestrates the single-pass sorted 3DGS engine inside `TerrainViewportCanvas`:
 *   0. Real-Time 4-Layer Volumetric Canopy Shadow Map (`terrainCanopyShadow.wgsl`)
 *   1. Procedural SoA Biome, Water & Sky-Aurora Emitters (up to `20M` splats, dynamic capacity bucketing)
 *   2. EWA 3D-to-2D Covariance Projection & Compaction (`terrainSplatEwaProject.wgsl`)
 *   3. 3-Pass 8-Bit LSD GPU Radix Sort (`terrainSplatRadixSort.wgsl`)
 *   4. Exact Flat-Top Super-Gaussian Linear HDR Reverse-Z Rasterizer (`terrainSplatRender.wgsl`)
 */

import { reportSplatTelemetry, type SplatTierBudget } from './splatConfig';
import {
  CANOPY_SHADOW_RES, CANOPY_SHADOW_SPAN_M, createCanopyShadowState,
  destroyCanopyShadowState, dispatchCanopyShadow, type CanopyShadowState,
} from './terrainCanopyShadow';
import {
  MAX_SPLAT_DRIVER_CAPACITY, SPLAT_TOTAL_BYTES_PER_SPLAT, computeDeviceMaxSplats,
  createSplatSortDriverState, destroySplatSortDriverState, encodeEwaProjectAndRadixSort,
  encodeResetEmitted, quantizeSplatCapacity, resizeSplatSortDriverState, writeEwaAndRenderUniforms,
  type SplatSortDriverState,
} from './terrainSplatSortDriver';
import { createSharedGroundSplatResources, type SharedGroundSplatResources } from './terrainSplatsInit';
import { TREE_ARCHETYPE_COUNT, TREE_MAX_PER_ARCHETYPE } from '../planetGen/terrainTreeMesh';
import { SHRUB_MAX_PER_VARIANT, SHRUB_VARIANT_COUNT } from '../planetGen/terrainShrubMesh';
import { SETTLEMENT_BUFFER_BYTE_LENGTH } from '../planetGen/planetCityField';
import type { VolumetricSplatsMode } from '../../graphicsSettings';

export { createSharedGroundSplatResources, type SharedGroundSplatResources };

const SPLAT_EMIT_UNIFORM_BYTES = 224;
const CITY_MASK_RES = 512;
const CITY_MASK_SPAN_M = 768.0;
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

export interface CanvasGroundSplatState {
  deviceMaxSplats: number;
  terrainUniformBuf: GPUBuffer;
  treeInstancesBuf: GPUBuffer;
  treeIndirectBuf: GPUBuffer;
  treeTemplatePosBuf: GPUBuffer;
  treeTemplateAttrBuf: GPUBuffer;
  shrubInstancesBuf?: GPUBuffer;
  shrubIndirectBuf?: GPUBuffer;
  rockInstancesBuf?: GPUBuffer;
  rockIndirectBuf?: GPUBuffer;
  ringMetaBuf: GPUBuffer;
  bakedSamplesBuf: GPUBuffer;
  bakedLandformsBuf: GPUBuffer;
  bakedNormalsBuf: GPUBuffer;
  emitUniformBuf: GPUBuffer;
  emitStaging: ArrayBuffer;
  emitU32: Uint32Array;
  emitF32: Float32Array;
  cityMaskTex: GPUTexture;
  cityMaskView: GPUTextureView;
  cityMaskUniformBuf: GPUBuffer;
  cityMaskFallbackBuf: GPUBuffer | null;
  cityMaskBakeBG: GPUBindGroup;
  lastCityMaskKey: string;
  shadowState: CanopyShadowState;
  canopyEmitBG: GPUBindGroup;
  woodEmitBG: GPUBindGroup;
  shrubEmitBG: GPUBindGroup | null;
  rockScreeEmitBG: GPUBindGroup | null;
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
  hasMarineFlora?: boolean;
  hasMicrobialAlgalMats?: boolean;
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
  envLightBG?: GPUBindGroup | null;
  hasColony?: boolean;
  settlementVersion?: number;
  camAltM?: number;
  forceEmit: boolean;
}

function buildEmitBindGroups(
  device: GPUDevice,
  res: SharedGroundSplatResources,
  s: Pick<
    CanvasGroundSplatState,
    | 'terrainUniformBuf' | 'emitUniformBuf' | 'treeInstancesBuf' | 'treeIndirectBuf'
    | 'shrubInstancesBuf' | 'shrubIndirectBuf' | 'rockInstancesBuf' | 'rockIndirectBuf' | 'ringMetaBuf' | 'bakedSamplesBuf'
    | 'bakedLandformsBuf' | 'bakedNormalsBuf' | 'shadowState' | 'driver' | 'cityMaskView'
  >
) {
  const { splatPosShapeBuf, splatAttrsBuf, emittedCountBuf } = s.driver;
  const { canopyShadowView, canopyShadowSampler } = s.shadowState;
  const mkFlora = (instBuf: GPUBuffer, indBuf: GPUBuffer, tmplP: GPUBuffer, tmplA: GPUBuffer) => device.createBindGroup({
    layout: res.layouts.canopyEmitBGL,
    entries: [
      { binding: 0, resource: { buffer: s.terrainUniformBuf } }, { binding: 1, resource: { buffer: s.emitUniformBuf } },
      { binding: 2, resource: { buffer: instBuf } }, { binding: 3, resource: { buffer: indBuf } },
      { binding: 4, resource: { buffer: splatPosShapeBuf } }, { binding: 5, resource: { buffer: splatAttrsBuf } },
      { binding: 6, resource: { buffer: emittedCountBuf } },
      { binding: 7, resource: canopyShadowView }, { binding: 8, resource: canopyShadowSampler },
      { binding: 9, resource: { buffer: tmplP } },
      { binding: 10, resource: { buffer: tmplA } },
      { binding: 11, resource: s.cityMaskView },
    ],
  });
  return {
    canopyEmitBG: mkFlora(s.treeInstancesBuf, s.treeIndirectBuf, res.treeTemplatePosBuf, res.treeTemplateAttrBuf),
    woodEmitBG: mkFlora(s.treeInstancesBuf, s.treeIndirectBuf, res.treeWoodTemplatePosBuf, res.treeWoodTemplateAttrBuf),
    shrubEmitBG: s.shrubInstancesBuf && s.shrubIndirectBuf ? mkFlora(s.shrubInstancesBuf, s.shrubIndirectBuf, res.treeTemplatePosBuf, res.treeTemplateAttrBuf) : null,
    rockScreeEmitBG: s.rockInstancesBuf && s.rockIndirectBuf
      ? device.createBindGroup({
          layout: res.layouts.rockScreeEmitBGL,
          entries: [
            { binding: 0, resource: { buffer: s.terrainUniformBuf } },
            { binding: 1, resource: { buffer: s.emitUniformBuf } },
            { binding: 2, resource: { buffer: s.rockInstancesBuf } },
            { binding: 3, resource: { buffer: s.rockIndirectBuf } },
            { binding: 4, resource: { buffer: splatPosShapeBuf } },
            { binding: 5, resource: { buffer: splatAttrsBuf } },
            { binding: 6, resource: { buffer: emittedCountBuf } },
          ],
        })
      : null,
    terrainEmitBG: device.createBindGroup({
      layout: res.layouts.terrainEmitBGL,
      entries: [
        { binding: 0, resource: { buffer: s.terrainUniformBuf } }, { binding: 1, resource: { buffer: s.emitUniformBuf } },
        { binding: 2, resource: { buffer: s.ringMetaBuf } }, { binding: 3, resource: { buffer: s.bakedSamplesBuf } },
        { binding: 4, resource: { buffer: s.bakedLandformsBuf } }, { binding: 5, resource: { buffer: s.bakedNormalsBuf } },
        { binding: 6, resource: { buffer: splatPosShapeBuf } }, { binding: 7, resource: { buffer: splatAttrsBuf } },
        { binding: 8, resource: { buffer: emittedCountBuf } },
        { binding: 9, resource: canopyShadowView }, { binding: 10, resource: canopyShadowSampler },
        { binding: 11, resource: s.cityMaskView },
      ],
    }),
  };
}

export function createCanvasGroundSplatState(
  device: GPUDevice, res: SharedGroundSplatResources,
  terrainUniformBuf: GPUBuffer, treeInstancesBuf: GPUBuffer, treeIndirectBuf: GPUBuffer,
  ringMetaBuf: GPUBuffer, bakedSamplesBuf: GPUBuffer, bakedLandformsBuf: GPUBuffer, bakedNormalsBuf: GPUBuffer,
  shrubInstancesBuf?: GPUBuffer, shrubIndirectBuf?: GPUBuffer, cityPointsBuf?: GPUBuffer,
  rockInstancesBuf?: GPUBuffer, rockIndirectBuf?: GPUBuffer
): CanvasGroundSplatState {
  const deviceMaxSplats = computeDeviceMaxSplats(device, MAX_SPLAT_DRIVER_CAPACITY);
  const initialCapacity = quantizeSplatCapacity(524_288, deviceMaxSplats);
  const emitUniformBuf = device.createBuffer({
    label: 'groundSplatEmitUniformBuf', size: SPLAT_EMIT_UNIFORM_BYTES,
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
  });
  const emitStaging = new ArrayBuffer(SPLAT_EMIT_UNIFORM_BYTES);
  const cityMaskTex = device.createTexture({
    label: 'groundSplatCityMask512',
    size: [CITY_MASK_RES, CITY_MASK_RES],
    format: 'rgba8unorm',
    usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING,
  });
  const cityMaskView = cityMaskTex.createView();
  const cityMaskUniformBuf = device.createBuffer({
    label: 'groundSplatCityMaskUniformBuf', size: 16,
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
  });
  const cityMaskFallbackBuf = cityPointsBuf
    ? null
    : device.createBuffer({
        label: 'groundSplatCityMaskFallbackSettlement',
        size: SETTLEMENT_BUFFER_BYTE_LENGTH,
        usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
      });
  const cityMaskBakeBG = device.createBindGroup({
    layout: res.layouts.cityMaskBakeBGL,
    entries: [
      { binding: 0, resource: { buffer: terrainUniformBuf } },
      { binding: 1, resource: { buffer: cityPointsBuf ?? cityMaskFallbackBuf! } },
      { binding: 2, resource: { buffer: cityMaskUniformBuf } },
      { binding: 3, resource: cityMaskView },
    ],
  });
  const shadowState = createCanopyShadowState(
    device, res.shadowPipes, treeInstancesBuf, treeIndirectBuf, shrubInstancesBuf, shrubIndirectBuf
  );
  const driver = createSplatSortDriverState(device, res.layouts, initialCapacity);
  const emitBGs = buildEmitBindGroups(device, res, {
    terrainUniformBuf, emitUniformBuf, treeInstancesBuf, treeIndirectBuf,
    shrubInstancesBuf, shrubIndirectBuf, rockInstancesBuf, rockIndirectBuf, ringMetaBuf, bakedSamplesBuf, bakedLandformsBuf, bakedNormalsBuf,
    shadowState, driver, cityMaskView,
  });
  return {
    deviceMaxSplats, terrainUniformBuf, treeInstancesBuf, treeIndirectBuf,
    treeTemplatePosBuf: res.treeTemplatePosBuf, treeTemplateAttrBuf: res.treeTemplateAttrBuf,
    shrubInstancesBuf, shrubIndirectBuf, rockInstancesBuf, rockIndirectBuf, ringMetaBuf, bakedSamplesBuf, bakedLandformsBuf, bakedNormalsBuf,
    emitUniformBuf, emitStaging, emitU32: new Uint32Array(emitStaging), emitF32: new Float32Array(emitStaging),
    cityMaskTex, cityMaskView, cityMaskUniformBuf, cityMaskFallbackBuf, cityMaskBakeBG, lastCityMaskKey: '',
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
    Object.assign(state, buildEmitBindGroups(device, res, state));
    capacityChanged = true;
  }

  const maxSplats = Math.min(state.driver.capacity, args.budget.surfaceSplatBudget);
  const extBudget = args.budget as ExtendedBudget;
  const camAltM = Math.max(0, args.camAltM ?? 0);
  const fullTerrain = args.splatMode === 'full' && !args.isNoSurface && args.displayLayer === 0 && camAltM <= 180;
  const ringCount = fullTerrain ? 5 : 0;
  const subDiv = args.budget.terrainSubDiv;
  const heroWoodCap = extBudget.heroWoodCap ?? Math.max(16_384, Math.floor(maxSplats * 0.10));
  const shrubSplatCap = extBudget.shrubSplatCap ?? Math.max(24_576, Math.floor(maxSplats * 0.10));
  const baseNearCap = Math.floor(maxSplats * (fullTerrain ? 0.46 : 0.52));
  const nearCanopyCap = Math.min(Math.floor(maxSplats * 0.56), Math.max(baseNearCap, heroWoodCap + shrubSplatCap));
  const grassAltScale = camAltM > 215 ? 0 : camAltM > 110 ? 1 - (camAltM - 110) / 105 : 1;
  const rawGrassBudget = Math.min(1_500_000, extBudget.grassBladeBudget ?? Math.min(262_144, Math.floor((maxSplats * 0.28) / 64) * 64));
  const grassBladeBudget = Math.floor((rawGrassBudget * grassAltScale) / 64) * 64;
  const atmoDustSplats = args.isNoSurface ? 0 : (extBudget.atmoDustSplats ?? Math.min(16_384, Math.max(4_096, Math.floor((maxSplats * 0.015) / 64) * 64)));
  // Sky clouds are now rendered via True 3D Perlin-Worley volumetric raymarching (`terrainSkyClouds.wgsl`).
  const skyCloudSplats = 0;

  const windStrength = args.windStrength ?? 1.0;
  const gustTimes = args.gustTimes ?? [-99, -99, -99, -99];
  const [wake0, wake1, wake2] = args.wakeTrail ?? ([[0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]] as const);
  const pixelRad = args.fovRad / Math.max(1, args.viewport[1]);

  const [sunX, sunY, sunZ] = args.sunDir ?? ([0.45, 0.7, 0.45] as const);
  const dayShadT = Math.max(0, Math.min(1, (sunY + 0.02) / 0.12));
  const dayShadSmooth = dayShadT * dayShadT * (3 - 2 * dayShadT);
  const invSunY = dayShadSmooth / Math.max(0.24, sunY);
  const texelM = CANOPY_SHADOW_SPAN_M / CANOPY_SHADOW_RES;
  const shOrigE = Math.round(args.camPos[0] / texelM) * texelM;
  const shOrigN = Math.round(-args.camPos[2] / texelM) * texelM;

  const fwdE = args.camFwd[0], fwdN = -args.camFwd[2], fwdLen = Math.hypot(fwdE, fwdN);
  const packedCamFwdEN = fwdLen > 1e-4 ? pack2x16Float(fwdE / fwdLen, fwdN / fwdLen) : 0;

  const floraActive = args.hasBiosphere && !args.isMolten && !args.isNoSurface;
  const pressureBar = args.pressureBar ?? 1.0;
  const atmoActive = atmoDustSplats > 0 && (pressureBar > 0.002 || args.isMolten);
  const waterActive = args.hasLiquid && !args.isNoSurface && args.displayLayer === 0;
  const marineAlgaeActive = Boolean(args.hasMarineFlora) && waterActive && !args.isMolten;
  const waterBudget = waterActive
    ? marineAlgaeActive
      ? Math.min(196_608, Math.max(65_536, Math.floor((maxSplats * 0.05) / 64) * 64))
      : Math.min(65_536, Math.floor(maxSplats / 48))
    : 0;
  // Terrestrial ground aurora now renders via curved-shell volumetric raymarching in terrainSkyDome.wgsl;
  // keep `emitSkyAuroraPipeline` strictly for Mode B Gas-Giant float-probe cloud canyons (`isNoSurface`).
  const skyAuroraCount = args.isNoSurface
    ? Math.min(98_304, Math.max(32_768, Math.floor((maxSplats * 0.025) / 64) * 64))
    : 0;
  const hasAnimated = floraActive || atmoActive || skyCloudSplats > 0 || waterActive || skyAuroraCount > 0;
  const hasColony = Boolean(args.hasColony);
  const cmOrigE = Math.round(args.camPos[0] / 32) * 32;
  const cmOrigN = Math.round(-args.camPos[2] / 32) * 32;
  const cityMaskKey = hasColony
    ? `${args.planetSeed}|${args.settlementVersion ?? 0}|${cmOrigE}|${cmOrigN}`
    : 'off';

  const emitKey = [
    args.planetSeed, args.scatterVersion, args.splatMode, maxSplats, subDiv, grassBladeBudget, res.pbrMaps.version,
    cityMaskKey,
    atmoActive ? atmoDustSplats : 0, skyCloudSplats, waterBudget, skyAuroraCount,
    args.hasMarineFlora ? 1 : 0, args.hasMicrobialAlgalMats ? 1 : 0,
    args.cloudQualityInt, Math.round(args.cloudCoverage * 20),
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

    if (hasColony && (capacityChanged || args.forceEmit || cityMaskKey !== state.lastCityMaskKey)) {
      device.queue.writeBuffer(state.cityMaskUniformBuf, 0, new Float32Array([cmOrigE, cmOrigN, CITY_MASK_SPAN_M, 1.0]));
      const cmPass = enc.beginComputePass();
      cmPass.setPipeline(res.bakeCityMaskPipeline);
      cmPass.setBindGroup(0, state.cityMaskBakeBG);
      cmPass.dispatchWorkgroups(CITY_MASK_RES / 8, CITY_MASK_RES / 8, 1);
      cmPass.end();
      state.lastCityMaskKey = cityMaskKey;
    } else if (!hasColony) {
      state.lastCityMaskKey = 'off';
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
    f32[48] = cmOrigE; f32[49] = cmOrigN; f32[50] = CITY_MASK_SPAN_M; f32[51] = hasColony ? 1.0 : 0.0;
    f32[52] = args.hasMarineFlora ? 1 : 0; f32[53] = args.hasMicrobialAlgalMats ? 1 : 0;
    f32[54] = args.hasBiosphere ? 1 : 0; f32[55] = 0;
    device.queue.writeBuffer(state.emitUniformBuf, 0, state.emitStaging);

    res.stormMaps.updateGusts(device, args.timeSec);
    encodeResetEmitted(enc, res.sortPipes, state.driver);

    const treeWG = Math.ceil(TREE_MAX_PER_ARCHETYPE / 64);
    const shrubWG = Math.ceil(SHRUB_MAX_PER_VARIANT / 64);
    const pEmit = enc.beginComputePass();
    pEmit.setBindGroup(1, res.stormMaps.bindGroup);
    if (floraActive) {
      if (args.envLightBG) pEmit.setBindGroup(2, args.envLightBG);
      if (camAltM <= 120) {
        pEmit.setPipeline(res.emitLod0CanopyPipeline); pEmit.setBindGroup(0, state.canopyEmitBG);
        pEmit.dispatchWorkgroups(treeWG, TREE_ARCHETYPE_COUNT, 32);
      }
      if (camAltM <= 2650) {
        pEmit.setPipeline(res.emitLod1CanopyPipeline); pEmit.setBindGroup(0, state.canopyEmitBG);
        pEmit.dispatchWorkgroups(treeWG, TREE_ARCHETYPE_COUNT, 4);
        if (state.shrubEmitBG) {
          pEmit.setPipeline(res.emitShrubSplatsPipeline); pEmit.setBindGroup(0, state.shrubEmitBG);
          pEmit.dispatchWorkgroups(shrubWG, SHRUB_VARIANT_COUNT, 4);
        }
      }
      if (!args.isNoSurface && args.displayLayer === 0) {
        pEmit.setPipeline(res.emitDistantCanopyPipeline); pEmit.setBindGroup(0, state.terrainEmitBG);
        pEmit.setBindGroup(2, res.pbrMaps.bindGroup);
        if (args.envLightBG) pEmit.setBindGroup(3, args.envLightBG);
        pEmit.dispatchWorkgroups(8, 8, 5);
      }
    }
    if (camAltM <= 180 && state.rockScreeEmitBG && args.envLightBG && !args.isNoSurface && args.displayLayer === 0) {
      pEmit.setPipeline(res.emitRockScreePipeline);
      pEmit.setBindGroup(0, state.rockScreeEmitBG);
      pEmit.setBindGroup(1, args.envLightBG);
      pEmit.dispatchWorkgroups(64, 4, 1);
      pEmit.setBindGroup(1, res.stormMaps.bindGroup);
    }
    if (skyAuroraCount > 0) {
      pEmit.setPipeline(res.emitSkyAuroraPipeline); pEmit.setBindGroup(0, state.terrainEmitBG);
      pEmit.dispatchWorkgroups(Math.ceil(skyAuroraCount / 64), 1, 1);
    }
    if (atmoActive) {
      pEmit.setPipeline(res.emitAtmoDustPipeline); pEmit.setBindGroup(0, state.terrainEmitBG);
      pEmit.dispatchWorkgroups(Math.ceil(atmoDustSplats / 64), 1, 1);
    }
    if (waterActive && waterBudget > 0) {
      pEmit.setPipeline(res.emitWaterSplatsPipeline); pEmit.setBindGroup(0, state.terrainEmitBG);
      if (args.envLightBG) pEmit.setBindGroup(2, args.envLightBG);
      pEmit.dispatchWorkgroups(Math.ceil(waterBudget / 64), 1, 1);
    }
    if (fullTerrain && ringCount > 0) {
      const axisWG = Math.ceil((64 * subDiv) / 8);
      pEmit.setPipeline(res.emitTerrainPipeline); pEmit.setBindGroup(0, state.terrainEmitBG);
      pEmit.setBindGroup(2, res.pbrMaps.bindGroup);
      if (args.envLightBG) pEmit.setBindGroup(3, args.envLightBG);
      pEmit.dispatchWorkgroups(axisWG, axisWG, ringCount);
    }
    if (!args.isNoSurface && grassBladeBudget > 0) {
      const totalGrassWG = Math.ceil(grassBladeBudget / 64);
      pEmit.setPipeline(res.emitGrassPipeline); pEmit.setBindGroup(0, state.terrainEmitBG);
      pEmit.setBindGroup(2, res.pbrMaps.bindGroup);
      if (args.envLightBG) pEmit.setBindGroup(3, args.envLightBG);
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
    groundSurfaceSplats: maxSplats, groundCanopySplats: nearCanopyCap, groundSkySplats: skyCloudSplats + skyAuroraCount,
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
  state.cityMaskTex.destroy();
  state.cityMaskUniformBuf.destroy();
  state.cityMaskFallbackBuf?.destroy();
  destroyCanopyShadowState(state.shadowState);
  destroySplatSortDriverState(state.driver);
}
