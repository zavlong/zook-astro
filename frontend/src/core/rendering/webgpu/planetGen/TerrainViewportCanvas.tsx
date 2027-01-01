/**
 * Zook Astro — Stage 5 Unified WebGPU Close-Up Terrain & First-Person Canvas
 *
 * Single cached GPU renderer (`terrainSkyDomePipeline` + `terrainPatchPipeline` +
 * one static `160×160` cubic-warped patch mesh) directly evaluating `samplePlanet(dir3D, p)`.
 *
 * Supports BOTH camera modes on the exact same mesh & shaders:
 *   - `'overview'` (`Tile 3D` replacement): angled orbit camera around `anchorDir`
 *   - `'first-person'`: eye-height camera (`groundHeight + eyeOffsetM`) using local
 *     `(east, north, up)` basis with WASD/Arrow movement & mouse-look
 *
 * Switching `cameraMode` updates ONLY camera uniforms — zero remount, zero rebuild,
 * zero shader recompilation.
 */

import React, { useEffect, useImperativeHandle, useRef, useState } from 'react';
import type { PlanetaryNebulaData, RealisticPlanetBody } from '../../../../core/data/starSystemData';
import type { RealisticMoon } from '../../../../types/astrophysics';
import type { SurfacePointTelemetry } from '../../../../components/stargen/surface/data/surfaceModelData';
import samplePlanetWgsl from './samplePlanet.wgsl?raw';
import planetCellNoiseWgsl from './planetCellNoise.wgsl?raw';
import terrainGroundMaterialsWgsl from './terrainGroundMaterials.wgsl?raw';
import terrainCityFieldWgsl from './terrainCityField.wgsl?raw';
import terrainPatchComputeWgsl from './terrainPatchCompute.wgsl?raw';
import terrainPatchWgsl from './terrainPatch.wgsl?raw';
import terrainSkyDomeWgsl from './terrainSkyDome.wgsl?raw';
import terrainWaterWgsl from './terrainWater.wgsl?raw';
import type { AlienPhenotypeId, ColonyDesignation } from '../../../data/empireData';
import { getColonyCityLightConfig } from '../../../../components/stargen/rendering/cityLightsTextureGen';
import {
  CITY_POINT_FLOATS,
  FLOATING_CLOUD_DECK_ALT_M,
  FLOATING_OCEAN_DECK_ALT_M,
  MAX_COLONY_CITIES,
  SETTLEMENT_BUFFER_BYTE_LENGTH,
  SETTLEMENT_BUFFER_FLOATS,
  applyCityBiomeToTelemetry,
  cityPlacementModeToFloat,
  colonyDesignationToTypeIndex,
  computeColonyPressurizedMode,
  encodeRuralIntensity,
  normalizeColonyTechLevel,
  packCityPointsStorage,
  packRoadSegmentsStorage,
  resolveArchStyleId,
  resolveColonyCityPlacementMode,
  resolveColonyEconomyProfile,
  sampleColonyCitySitesCpu,
  type CityPoint,
  type RoadSegment,
} from './planetCityField';
import {
  createCanvasPropState,
  createSharedPropResources,
  destroyCanvasPropState,
  dispatchPropPlacement,
  encodeCityDomeDraws,
  encodePropDraws,
  type CanvasPropState,
  type SharedPropResources,
} from './terrainPropPipeline';
import {
  DEFAULT_MAX_ELEVATION_METERS,
  packPlanetParams,
  createPlanetParamsBuffer,
  type PlanetParams,
} from './planetParams';
import {
  CLIPMAP_BAKE_STRIDE,
  CLIPMAP_REANCHOR_THRESHOLD_M,
  CLIPMAP_RING_COUNT,
  CLIPMAP_RING_META_BYTE_LENGTH,
  CLIPMAP_TOTAL_BAKE_VERTS,
  createClipmapRingMesh,
  packClipmapRingMeta,
  updateClipmapRings,
} from './terrainClipmap';
import type { PlanetVisualPalette } from './planetParamsBuilder';
import {
  getOrCreateGpuHeightmapTexture,
  useCustomSurfaceMapsVersion,
} from './customSurfaceMapCache';
import {
  getSharedPlanetAtlas,
  getSharedPlanetGpuDevice,
  queryPlanetPointGpu,
  type SharedPlanetGpuDevice,
} from './sharedPlanetGpu';
import type { PlanetClimateSim } from './planetClimateSim';
import {
  DEFAULT_PATCH_OUTER_SPAN_M,
  MIN_COMPRESSED_SURFACE_RADIUS_M,
  type TangentFrame,
  type TerrainCameraMode,
  advanceAndRecenterTangentFrame,
  buildLookAtMatrix,
  buildReverseZInfinitePerspectiveMatrix,
  compressSurfaceRadiusM,
  computeLocalPressureBar,
  computeLocalSkyOpacity,
  computePlanetCameraState,
  computePlanetCellOrigin,
  computeSunDirLocal,
  computeTerrainReliefBounds,
  createTangentFrameFromLatLon,
  elevationToGroundMeters,
  invertMat4,
  isBoxInsideFrustum,
  multiplyMat4,
  sampleCenterHeightBilinear,
  stepDampedVelocity,
  stepSmoothGroundFloor,
  tangentFrameToLatLonDeg,
} from './terrainFloatingOrigin';
import {
  cloudsQualityToInt,
  computeEffectivePixelRatio,
  getGraphicsSettings,
  packTerrainGraphicsFlags,
} from '../../graphicsSettings';
import { recordGpuFrame } from '../createWebGPURenderer';

export interface TerrainViewportCanvasHandle {
  capturePngDataUrl: () => string | null;
  resetCamera: () => void;
  pickScreenToDir: (clientX: number, clientY: number) => [number, number, number] | null;
  projectWorldBrushEllipse: (
    clientX: number,
    clientY: number,
    radiusM: number
  ) => { widthPx: number; heightPx: number; heightM: number } | null;
  getCenterDir: () => [number, number, number];
  getResolvedRadiusM: () => number;
  focusOnDir: (dir: [number, number, number], targetOrbitDistM?: number) => void;
}

export interface TerrainViewportCanvasProps {
  planet: RealisticPlanetBody;
  moon?: RealisticMoon | null;
  params: PlanetParams;
  palette: PlanetVisualPalette;
  skyZenithHex: string;
  skyHorizonHex: string;
  starAngularDiameterDeg?: number;
  cloudCoverage: number;
  initialCoords: { lat: number; lon: number };
  initialOrbitDistM?: number;
  cameraMode: TerrainCameraMode;
  eyeHeightM?: number;
  timeOfDayDeg?: number;
  planetRadiusM?: number;
  pressureBar?: number;
  planetaryNebula?: PlanetaryNebulaData | null;
  displayLayer?: number;
  colonyDesignation?: ColonyDesignation;
  colonyPopulation?: number;
  colonyPhenotypeId?: AlienPhenotypeId;
  colonyTechLevel?: number;
  colonyIsHivemind?: boolean;
  colonyEmpireSeed?: number;
  empireColor?: string;
  citySites?: readonly CityPoint[];
  roadSegments?: readonly RoadSegment[];
  interCityRoadCount?: number;
  /** Auto-leveling hub skirts & chronological manual Terraform pads (up to 64). */
  flattenPads?: ReadonlyArray<{
    dir: [number, number, number];
    radiusRad: number;
    mode?: 'flatten' | 'raise' | 'lower' | 'level';
    targetHeightM?: number;
  }>;
  /** Optional architectural theme style override (`1, 5, 6, 7, 8`). */
  archStyleOverride?: number | null;
  /** Optional density cap tech-level override (`0.25 = Low-Rise`, `0.65 = Mid-Rise`, `1.0 = High-Rise`). */
  densityScaleOverride?: number | null;
  onCoordsChange?: (coords: { lat: number; lon: number }) => void;
  onCenterDirChange?: (dir: [number, number, number]) => void;
  onGroundTelemetry?: (telemetry: SurfacePointTelemetry) => void;
  onHeadingChange?: (headingDeg: number) => void;
  active?: boolean;
  disableLeftDrag?: boolean;
  className?: string;
}

interface SharedTerrainCoreResources {
  skyPipeline: GPURenderPipeline;
  bakePipeline: GPUComputePipeline;
  bakeNormalsPipeline: GPUComputePipeline;
  terrainPipeline: GPURenderPipeline;
  waterPipeline: GPURenderPipeline;
  ringVertsBuf: GPUBuffer;
  solidIndexBuf: GPUBuffer;
  hollowIndexBuf: GPUBuffer;
  centerGridCoords: Float32Array;
  solidIndexCount: number;
  hollowIndexCount: number;
  solidSurfaceIndexCount: number;
  hollowSurfaceIndexCount: number;
}

let cachedCoreResourcesPromise: Promise<SharedTerrainCoreResources | null> | null = null;
let cachedPropResourcesPromise: Promise<SharedPropResources | null> | null = null;

async function compileShaderOrThrow(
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

function getOrCreateSharedPropResources(
  ctx: SharedPlanetGpuDevice
): Promise<SharedPropResources | null> {
  if (cachedPropResourcesPromise) return cachedPropResourcesPromise;
  cachedPropResourcesPromise = createSharedPropResources(ctx, compileShaderOrThrow).catch((err) => {
    console.error('[Stage 5] Failed to compile terrain prop pipelines:', err);
    cachedPropResourcesPromise = null;
    return null;
  });
  return cachedPropResourcesPromise;
}

function getOrCreateSharedTerrainCoreResources(
  ctx: SharedPlanetGpuDevice
): Promise<SharedTerrainCoreResources | null> {
  if (cachedCoreResourcesPromise) return cachedCoreResourcesPromise;
  cachedCoreResourcesPromise = (async () => {
    const [skyMod, bakeMod, terrainMod, waterMod] = await Promise.all([
      compileShaderOrThrow(
        ctx.device,
        'terrainSkyDomeModule',
        `${samplePlanetWgsl}\n${terrainSkyDomeWgsl}`
      ),
      compileShaderOrThrow(
        ctx.device,
        'terrainPatchComputeModule',
        `${samplePlanetWgsl}\n${planetCellNoiseWgsl}\n${terrainPatchComputeWgsl}`
      ),
      compileShaderOrThrow(
        ctx.device,
        'terrainPatchModule',
        `${samplePlanetWgsl}\n${planetCellNoiseWgsl}\n${terrainGroundMaterialsWgsl}\n${terrainCityFieldWgsl}\n${terrainPatchWgsl}`
      ),
      compileShaderOrThrow(
        ctx.device,
        'terrainWaterModule',
        `${samplePlanetWgsl}\n${planetCellNoiseWgsl}\n${terrainCityFieldWgsl}\n${terrainWaterWgsl}`
      ),
    ]);

    const [skyPipeline, bakePipeline, bakeNormalsPipeline, terrainPipeline, waterPipeline] = await Promise.all([
      ctx.device.createRenderPipelineAsync({
        label: 'terrainSkyDomePipeline',
        layout: 'auto',
        vertex: { module: skyMod, entryPoint: 'vs_main' },
        fragment: { module: skyMod, entryPoint: 'fs_main', targets: [{ format: ctx.format }] },
        primitive: { topology: 'triangle-list', cullMode: 'none' },
        depthStencil: {
          format: 'depth32float',
          depthWriteEnabled: false,
          depthCompare: 'greater-equal',
        },
      }),
      ctx.device.createComputePipelineAsync({
        label: 'terrainPatchBakePipeline',
        layout: 'auto',
        compute: { module: bakeMod, entryPoint: 'cs_main' },
      }),
      ctx.device.createComputePipelineAsync({
        label: 'terrainPatchNormalsPipeline',
        layout: 'auto',
        compute: { module: bakeMod, entryPoint: 'cs_normals' },
      }),
      ctx.device.createRenderPipelineAsync({
        label: 'terrainPatchPipeline',
        layout: 'auto',
        vertex: { module: terrainMod, entryPoint: 'vs_main' },
        fragment: { module: terrainMod, entryPoint: 'fs_main', targets: [{ format: ctx.format }] },
        primitive: { topology: 'triangle-list', frontFace: 'ccw', cullMode: 'back' },
        depthStencil: {
          format: 'depth32float',
          depthWriteEnabled: true,
          depthCompare: 'greater',
        },
      }),
      ctx.device.createRenderPipelineAsync({
        label: 'terrainWaterPipeline',
        layout: 'auto',
        vertex: { module: waterMod, entryPoint: 'vs_water' },
        fragment: {
          module: waterMod,
          entryPoint: 'fs_water',
          targets: [
            {
              format: ctx.format,
              blend: {
                color: {
                  srcFactor: 'src-alpha',
                  dstFactor: 'one-minus-src-alpha',
                  operation: 'add',
                },
                alpha: {
                  srcFactor: 'one',
                  dstFactor: 'one-minus-src-alpha',
                  operation: 'add',
                },
              },
            },
          ],
        },
        primitive: { topology: 'triangle-list', cullMode: 'none' },
        depthStencil: {
          format: 'depth32float',
          depthWriteEnabled: false,
          depthCompare: 'greater',
        },
      }),
    ]);

    const mesh = createClipmapRingMesh();
    const ringVertsBuf = ctx.device.createBuffer({
      label: 'terrainClipmapRingVertsBuf',
      size: mesh.ringVerts.byteLength,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    });
    ctx.device.queue.writeBuffer(ringVertsBuf, 0, mesh.ringVerts.buffer);

    const solidIndexBuf = ctx.device.createBuffer({
      label: 'terrainClipmapSolidIndexBuf',
      size: mesh.solidIndices.byteLength,
      usage: GPUBufferUsage.INDEX | GPUBufferUsage.COPY_DST,
    });
    ctx.device.queue.writeBuffer(solidIndexBuf, 0, mesh.solidIndices.buffer);

    const hollowIndexBuf = ctx.device.createBuffer({
      label: 'terrainClipmapHollowIndexBuf',
      size: mesh.hollowIndices.byteLength,
      usage: GPUBufferUsage.INDEX | GPUBufferUsage.COPY_DST,
    });
    ctx.device.queue.writeBuffer(hollowIndexBuf, 0, mesh.hollowIndices.buffer);

    return {
      skyPipeline,
      bakePipeline,
      bakeNormalsPipeline,
      terrainPipeline,
      waterPipeline,
      ringVertsBuf,
      solidIndexBuf,
      hollowIndexBuf,
      centerGridCoords: mesh.centerGridCoords,
      solidIndexCount: mesh.solidIndexCount,
      hollowIndexCount: mesh.hollowIndexCount,
      solidSurfaceIndexCount: mesh.solidSurfaceIndexCount,
      hollowSurfaceIndexCount: mesh.hollowSurfaceIndexCount,
    };
  })().catch((err) => {
    console.error('[Stage 5] Failed to compile terrain core pipelines:', err);
    cachedCoreResourcesPromise = null;
    return null;
  });
  return cachedCoreResourcesPromise;
}

/**
 * Warms up WebGPU terrain core and prop pipelines in the background while the
 * user is inspecting the Globe/Map so switching to Overview/First-Person is instant.
 */
export function prewarmTerrainResources(): void {
  void getSharedPlanetGpuDevice()
    .then(async (dev) => {
      if (!dev) return;
      await getOrCreateSharedTerrainCoreResources(dev);
      void getOrCreateSharedPropResources(dev);
    })
    .catch(() => {});
}

function hexToRgb01(hex: string): [number, number, number] {
  const clean = (hex || '#888888').replace('#', '');
  const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean;
  const num = parseInt(full, 16) || 0x888888;
  return [((num >> 16) & 255) / 255, ((num >> 8) & 255) / 255, (num & 255) / 255];
}

function writeHex4(f32: Float32Array, offset: number, hex: string, w = 1.0): void {
  const [r, g, b] = hexToRgb01(hex);
  f32[offset + 0] = r;
  f32[offset + 1] = g;
  f32[offset + 2] = b;
  f32[offset + 3] = w;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

export const TerrainViewportCanvas = React.forwardRef<
  TerrainViewportCanvasHandle,
  TerrainViewportCanvasProps
>(
  (
    {
      planet,
      moon,
      params,
      palette,
      skyZenithHex,
      skyHorizonHex,
      starAngularDiameterDeg = 0.6,
      cloudCoverage,
      initialCoords,
      initialOrbitDistM = 7500,
      cameraMode,
      eyeHeightM = 1.7,
      timeOfDayDeg = 52,
      planetRadiusM,
      pressureBar = 1.0,
      planetaryNebula = null,
      displayLayer = 0,
      colonyDesignation,
      colonyPopulation,
      colonyPhenotypeId,
      colonyTechLevel,
      colonyIsHivemind,
      colonyEmpireSeed,
      empireColor,
      citySites,
      roadSegments,
      interCityRoadCount = 0,
      flattenPads,
      archStyleOverride = null,
      densityScaleOverride = null,
      onCoordsChange,
      onCenterDirChange,
      onGroundTelemetry,
      onHeadingChange,
      active = true,
      disableLeftDrag = false,
      className,
    },
    ref
  ) => {
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const [gpuReady, setGpuReady] = useState(false);
    const customMapsVer = useCustomSurfaceMapsVersion(
      params.customHeightmapUrl ? { heightmapUrl: params.customHeightmapUrl } : null
    );

    const rawRadiusM = moon
      ? (moon.radiusKm || 1737) * 1000
      : Math.max(0.2, planet.radiusEarth || 1.0) * 6_371_000;
    const resolvedRadiusM = Math.max(
      MIN_COMPRESSED_SURFACE_RADIUS_M,
      planetRadiusM ?? compressSurfaceRadiusM(rawRadiusM)
    );

    const stateRef = useRef<{
      frame: TangentFrame;
      groundHeightM: number;
      smoothSurfaceFloorM: number;
      smoothFloorInitialized: boolean;
      lastCameraMode: TerrainCameraMode;
      lastDivingActive: boolean;
      centerHeights: Float32Array | null;
      centerHeightsOriginE: number;
      centerHeightsOriginN: number;
      ring0OriginE: number;
      ring0OriginN: number;
      prevRingSnaps: Array<[number, number]> | null;
      analyticProbeH: number | null;
      analyticProbeE: number;
      analyticProbeN: number;
      lastProbeReqE: number;
      lastProbeReqN: number;
      velEastMps: number;
      velNorthMps: number;
      smoothDt: number;
      lastPropScatterE: number;
      lastPropScatterN: number;
      lastPropDensity: number;
      lastEmittedLat: number;
      lastEmittedLon: number;
      lastEmittedDir: [number, number, number] | null;
      lastDirEmitMs: number;
      lastMovingCoordsFlush: boolean;
      lastSampleQueryMs: number;
      orbitYaw: number;
      orbitPitch: number;
      orbitDistM: number;
      fpYaw: number;
      fpPitch: number;
      fpFovDeg: number;
      fpDiveDepthM: number;
      overviewDiveM: number;
      lastSeed: number;
      lastInitLat: number;
      lastInitLon: number;
      lastQueryLat: number;
      lastQueryLon: number;
      queryInFlight: boolean;
      dragging: boolean;
      rightDrag: boolean;
      lastPtrX: number;
      lastPtrY: number;
      keys: Set<string>;
      timeSec: number;
      lastReportMs: number;
      lastHeadingDeg: number;
      lastTelemetry: SurfacePointTelemetry | null;
      lastRawSample: { elevation: number; temperatureK: number; moisture: number; cloudDensity: number } | null;
      lastReportedElevM: number;
      lastElevEmitMs: number;
    }>({
      frame: createTangentFrameFromLatLon(initialCoords.lat, initialCoords.lon),
      groundHeightM: 0,
      smoothSurfaceFloorM: 0,
      smoothFloorInitialized: false,
      lastCameraMode: cameraMode,
      lastDivingActive: false,
      centerHeights: null,
      centerHeightsOriginE: 0,
      centerHeightsOriginN: 0,
      ring0OriginE: 0,
      ring0OriginN: 0,
      prevRingSnaps: null,
      analyticProbeH: null,
      analyticProbeE: NaN,
      analyticProbeN: NaN,
      lastProbeReqE: NaN,
      lastProbeReqN: NaN,
      velEastMps: 0,
      velNorthMps: 0,
      smoothDt: 0,
      lastPropScatterE: NaN,
      lastPropScatterN: NaN,
      lastPropDensity: -1,
      lastEmittedLat: NaN,
      lastEmittedLon: NaN,
      lastEmittedDir: null as [number, number, number] | null,
      lastDirEmitMs: 0,
      lastMovingCoordsFlush: false,
      lastSampleQueryMs: 0,
      orbitYaw: 0.65,
      orbitPitch: 0.56,
      orbitDistM: initialOrbitDistM,
      fpYaw: 0.0,
      fpPitch: -0.05,
      fpFovDeg: 52,
      fpDiveDepthM: 0,
      overviewDiveM: 0,
      lastSeed: params.planetSeed,
      lastInitLat: initialCoords.lat,
      lastInitLon: initialCoords.lon,
      lastQueryLat: NaN,
      lastQueryLon: NaN,
      queryInFlight: false,
      dragging: false,
      rightDrag: false,
      lastPtrX: 0,
      lastPtrY: 0,
      keys: new Set(),
      timeSec: 0,
      lastReportMs: 0,
      lastHeadingDeg: -1,
      lastTelemetry: null,
      lastRawSample: null,
      lastReportedElevM: NaN,
      lastElevEmitMs: 0,
    });

    const latestPropsRef = useRef({
      planet,
      moon,
      params,
      palette,
      skyZenithHex,
      skyHorizonHex,
      starAngularDiameterDeg,
      cloudCoverage,
      cameraMode,
      eyeHeightM,
      timeOfDayDeg,
      resolvedRadiusM,
      pressureBar,
      planetaryNebula,
      displayLayer,
      colonyDesignation,
      colonyPopulation,
      colonyPhenotypeId,
      colonyTechLevel,
      colonyIsHivemind,
      colonyEmpireSeed,
      empireColor,
      citySites,
      roadSegments,
      interCityRoadCount,
      onCoordsChange,
      onCenterDirChange,
      onGroundTelemetry,
      onHeadingChange,
      initialOrbitDistM,
      customMapsVer,
      disableLeftDrag,
      flattenPads,
      archStyleOverride,
      densityScaleOverride,
    });
    latestPropsRef.current = {
      planet,
      moon,
      params,
      palette,
      skyZenithHex,
      skyHorizonHex,
      starAngularDiameterDeg,
      cloudCoverage,
      cameraMode,
      eyeHeightM,
      timeOfDayDeg,
      resolvedRadiusM,
      pressureBar,
      planetaryNebula,
      displayLayer,
      colonyDesignation,
      colonyPopulation,
      colonyPhenotypeId,
      colonyTechLevel,
      colonyIsHivemind,
      colonyEmpireSeed,
      empireColor,
      citySites,
      roadSegments,
      interCityRoadCount,
      onCoordsChange,
      onCenterDirChange,
      onGroundTelemetry,
      onHeadingChange,
      initialOrbitDistM,
      customMapsVer,
      disableLeftDrag,
      flattenPads,
      archStyleOverride,
      densityScaleOverride,
    };

    const gpuRef = useRef<{
      ctx: SharedPlanetGpuDevice;
      climateSim: PlanetClimateSim;
      canvasCtx: GPUCanvasContext;
      res: SharedTerrainCoreResources;
      propRes: SharedPropResources | null;
      skyBuf: GPUBuffer;
      bakeBuf: GPUBuffer;
      ringMetaBuf: GPUBuffer;
      bakedSamplesBuf: GPUBuffer;
      bakedLandformsBuf: GPUBuffer;
      bakedNormalsBuf: GPUBuffer;
      bakedTapHeightsBuf: GPUBuffer;
      groundProbeGpuBuf: GPUBuffer;
      groundProbeReadBuf: GPUBuffer;
      probeReadInFlight: boolean;
      propState: CanvasPropState | null;
      centerHeightsGpuBuf: GPUBuffer;
      centerHeightsReadBuf: GPUBuffer;
      centerReadInFlight: boolean;
      centerReadPending: boolean;
      destroyed: boolean;
      terrainBuf: GPUBuffer;
      cityPointsBuf: GPUBuffer;
      cityPointsStaging: Float32Array;
      lastPackedCityCount: number;
      lastSettlementKey: {
        hasColony: boolean;
        citySites: readonly CityPoint[] | undefined;
        roadSegments: readonly RoadSegment[] | undefined;
        interCityRoadCount: number;
        resolvedRadiusM: number;
      } | null;
      skyBG: GPUBindGroup;
      bakeBG: GPUBindGroup;
      bakeNormalsBG: GPUBindGroup;
      dummyHeightmapTex: GPUTexture;
      customHeightmapSamp: GPUSampler;
      customBakeBGs: Map<GPUTexture, GPUBindGroup>;
      terrainBG: GPUBindGroup;
      waterBG: GPUBindGroup;
      depthTex: GPUTexture | null;
      depthW: number;
      depthH: number;
      skyStaging: ArrayBuffer;
      skyF32: Float32Array;
      skyU32: Uint32Array;
      bakeStaging: ArrayBuffer;
      bakeF32: Float32Array;
      bakeU32: Uint32Array;
      bakeI32: Int32Array;
      ringMetaStaging: ArrayBuffer;
      ringMetaF32: Float32Array;
      ringMetaU32: Uint32Array;
      lastBakeKey: string;
      terrainStaging: ArrayBuffer;
      terrainF32: Float32Array;
      terrainU32: Uint32Array;
      terrainI32: Int32Array;
      paramsStaging: ReturnType<typeof createPlanetParamsBuffer>;
      projMat: Float32Array;
      viewMat: Float32Array;
      vpMat: Float32Array;
      invVpMat: Float32Array;
    } | null>(null);

    const emitLiveGroundTelemetry = (force = false) => {
      const s = stateRef.current;
      const p = latestPropsRef.current;
      if (!p.onGroundTelemetry || !s.lastTelemetry) return;
      const liveElevM = p.palette.isNoSurface ? 0 : Math.round(s.groundHeightM);
      if (!force && liveElevM === s.lastReportedElevM) return;
      s.lastReportedElevM = liveElevM;
      const liveElevKm = +(liveElevM / 1000).toFixed(2);
      const activeBody = p.moon || p.planet;
      const basePressure = activeBody.pressureBar ?? 0;
      const scaleHeightKm = 8.4 / Math.max(0.2, activeBody.gravityG || 1);
      const localPressure =
        liveElevKm > 0 && basePressure > 0
          ? Math.max(0, Number((basePressure * Math.exp(-liveElevKm / scaleHeightKm)).toFixed(3)))
          : basePressure;
      const ll = tangentFrameToLatLonDeg(s.frame, p.resolvedRadiusM);
      const baseTel: SurfacePointTelemetry = {
        ...s.lastTelemetry,
        lat: +ll.lat.toFixed(2),
        lon: +ll.lon.toFixed(2),
        elevationMeters: liveElevM,
        elevationKm: liveElevKm,
        pressureBar: localPressure,
      };
      p.onGroundTelemetry(
        applyCityBiomeToTelemetry(
          baseTel,
          s.frame.anchorDir,
          s.lastRawSample,
          p.params,
          p.palette,
          p.citySites,
          p.colonyDesignation,
          undefined,
          p.colonyPopulation,
          p.colonyPhenotypeId
        )
      );
    };

    const sampleGroundHeight = (force = false) => {
      const s = stateRef.current;
      const p = latestPropsRef.current;
      if (s.queryInFlight) return;
      const cur = tangentFrameToLatLonDeg(s.frame, p.resolvedRadiusM);
      if (
        !force &&
        Number.isFinite(s.lastQueryLat) &&
        Math.hypot(cur.lat - s.lastQueryLat, cur.lon - s.lastQueryLon) < 0.0025
      ) {
        return;
      }
      s.queryInFlight = true;
      s.lastQueryLat = cur.lat;
      s.lastQueryLon = cur.lon;
      queryPlanetPointGpu(cur.lat, cur.lon, p.params, p.palette, p.planet, p.moon)
        .then((res) => {
          if (!res) return;
          s.lastRawSample = res.raw;
          s.lastTelemetry = res.telemetry;
          if (!s.centerHeights) {
            s.groundHeightM = elevationToGroundMeters(
              res.raw.elevation,
              p.params.seaLevel,
              p.palette.hasLiquid,
              p.palette.isNoSurface,
              p.params.maxElevationMeters
            );
            p.onGroundTelemetry?.(
              applyCityBiomeToTelemetry(
                res.telemetry,
                s.frame.anchorDir,
                res.raw,
                p.params,
                p.palette,
                p.citySites,
                p.colonyDesignation,
                undefined,
                p.colonyPopulation,
                p.colonyPhenotypeId
              )
            );
          } else {
            emitLiveGroundTelemetry(true);
          }
        })
        .catch(() => {})
        .finally(() => {
          s.queryInFlight = false;
        });
    };

    const resetCamera = () => {
      const s = stateRef.current;
      s.orbitYaw = 0.65;
      s.orbitPitch = 0.56;
      s.orbitDistM = latestPropsRef.current.initialOrbitDistM ?? 7500;
      s.fpYaw = 0.0;
      s.fpPitch = -0.05;
      s.fpFovDeg = 52;
      s.fpDiveDepthM = 0;
      s.overviewDiveM = 0;
    };

    useImperativeHandle(ref, () => ({
      capturePngDataUrl: () => {
        try {
          return canvasRef.current?.toDataURL('image/png') ?? null;
        } catch {
          return null;
        }
      },
      resetCamera,
      pickScreenToDir: (clientX: number, clientY: number): [number, number, number] | null => {
        const canvas = canvasRef.current;
        const g = gpuRef.current;
        if (!canvas || !g) return null;
        const rect = canvas.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) return null;
        const nx = ((clientX - rect.left) / rect.width) * 2 - 1;
        const ny = 1 - ((clientY - rect.top) / rect.height) * 2;
        const m = g.invVpMat;
        const unproject = (nz: number): [number, number, number] => {
          const x = m[0] * nx + m[4] * ny + m[8] * nz + m[12];
          const y = m[1] * nx + m[5] * ny + m[9] * nz + m[13];
          const z = m[2] * nx + m[6] * ny + m[10] * nz + m[14];
          const w = m[3] * nx + m[7] * ny + m[11] * nz + m[15] || 1;
          return [x / w, y / w, z / w];
        };
        const pNear = unproject(1.0);
        const pMid = unproject(0.5);
        const rx = pMid[0] - pNear[0];
        const ry = pMid[1] - pNear[1];
        const rz = pMid[2] - pNear[2];
        const rLen = Math.hypot(rx, ry, rz) || 1;
        const rayX = rx / rLen;
        const rayY = ry / rLen;
        const rayZ = rz / rLen;
        if (Math.abs(rayY) < 1e-4) return null;

        const s = stateRef.current;
        const p = latestPropsRef.current;
        const hasSea = p.palette.hasLiquid && !p.palette.isNoSurface && p.params.seaLevel > 0.001;
        const surfaceH = hasSea ? Math.max(0, s.groundHeightM) : s.groundHeightM;
        const planeY0 = g.terrainF32[105] + surfaceH;
        let t = planeY0 / rayY;
        if (!(t > 0 && t < 180_000)) return null;

        let hitE = t * rayX - g.terrainF32[104];
        let hitN = -(t * rayZ - g.terrainF32[106]);
        // Refine once for planetary curvature drop so ocean/bridge picks stay exact across wide views
        const curDrop = (hitE * hitE + hitN * hitN) / (2 * Math.max(1000, p.resolvedRadiusM));
        const tRefined = (planeY0 - curDrop) / rayY;
        if (tRefined > 0 && tRefined < 180_000) {
          t = tRefined;
          hitE = t * rayX - g.terrainF32[104];
          hitN = -(t * rayZ - g.terrainF32[106]);
        }
        const invR = 1 / Math.max(1000, p.resolvedRadiusM);
        const dx = s.frame.anchorDir[0] + (s.frame.east[0] * hitE + s.frame.north[0] * hitN) * invR;
        const dy = s.frame.anchorDir[1] + (s.frame.east[1] * hitE + s.frame.north[1] * hitN) * invR;
        const dz = s.frame.anchorDir[2] + (s.frame.east[2] * hitE + s.frame.north[2] * hitN) * invR;
        const dLen = Math.hypot(dx, dy, dz) || 1;
        return [dx / dLen, dy / dLen, dz / dLen];
      },
      projectWorldBrushEllipse: (
        clientX: number,
        clientY: number,
        radiusM: number
      ): { widthPx: number; heightPx: number; heightM: number } | null => {
        const canvas = canvasRef.current;
        const g = gpuRef.current;
        if (!canvas || !g) return null;
        const rect = canvas.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) return null;
        const nx = ((clientX - rect.left) / rect.width) * 2 - 1;
        const ny = 1 - ((clientY - rect.top) / rect.height) * 2;
        const im = g.invVpMat;
        const unproject = (nz: number): [number, number, number] => {
          const x = im[0] * nx + im[4] * ny + im[8] * nz + im[12];
          const y = im[1] * nx + im[5] * ny + im[9] * nz + im[13];
          const z = im[2] * nx + im[6] * ny + im[10] * nz + im[14];
          const w = im[3] * nx + im[7] * ny + im[11] * nz + im[15] || 1;
          return [x / w, y / w, z / w];
        };
        const pNear = unproject(1.0);
        const pMid = unproject(0.5);
        const rx = pMid[0] - pNear[0];
        const ry = pMid[1] - pNear[1];
        const rz = pMid[2] - pNear[2];
        const rLen = Math.hypot(rx, ry, rz) || 1;
        const rayX = rx / rLen;
        const rayY = ry / rLen;
        const rayZ = rz / rLen;
        if (Math.abs(rayY) < 1e-4) return null;

        const s = stateRef.current;
        const p = latestPropsRef.current;
        const hasSea = p.palette.hasLiquid && !p.palette.isNoSurface && p.params.seaLevel > 0.001;
        const surfaceH = hasSea ? Math.max(0, s.groundHeightM) : s.groundHeightM;
        const planeY0 = g.terrainF32[105] + surfaceH;
        let t = planeY0 / rayY;
        if (!(t > 0 && t < 180_000)) return null;

        let hx = t * rayX;
        let hy = t * rayY;
        let hz = t * rayZ;
        let hitE = hx - g.terrainF32[104];
        let hitN = -(hz - g.terrainF32[106]);
        const curDrop = (hitE * hitE + hitN * hitN) / (2 * Math.max(1000, p.resolvedRadiusM));
        const tRefined = (planeY0 - curDrop) / rayY;
        if (tRefined > 0 && tRefined < 180_000) {
          t = tRefined;
          hx = t * rayX;
          hy = t * rayY;
          hz = t * rayZ;
          hitE = hx - g.terrainF32[104];
          hitN = -(hz - g.terrainF32[106]);
        }

        const fwdLen = Math.hypot(rayX, rayZ) || 1;
        const fx = rayX / fwdLen;
        const fz = rayZ / fwdLen;
        const sx = -fz;
        const sz = fx;

        const m = g.vpMat;
        const projectPx = (wx: number, wy: number, wz: number): [number, number] | null => {
          const cx = m[0] * wx + m[4] * wy + m[8] * wz + m[12];
          const cy = m[1] * wx + m[5] * wy + m[9] * wz + m[13];
          const cw = m[3] * wx + m[7] * wy + m[11] * wz + m[15];
          if (!(cw > 1e-3)) return null;
          return [((cx / cw) * 0.5 + 0.5) * rect.width, (0.5 - (cy / cw) * 0.5) * rect.height];
        };

        const rM = Math.max(5, radiusM);
        const pR1 = projectPx(hx + sx * rM, hy, hz + sz * rM);
        const pR2 = projectPx(hx - sx * rM, hy, hz - sz * rM);
        const pF1 = projectPx(hx + fx * rM, hy, hz + fz * rM);
        const pF2 = projectPx(hx - fx * rM, hy, hz - fz * rM);
        const rawW = pR1 && pR2 ? Math.hypot(pR1[0] - pR2[0], pR1[1] - pR2[1]) : 48;
        const rawH = pF1 && pF2 ? Math.hypot(pF1[0] - pF2[0], pF1[1] - pF2[1]) : rawW * 0.7;

        let heightM = s.groundHeightM;
        if (s.centerHeights) {
          const relE = hitE - s.centerHeightsOriginE;
          const relN = hitN - s.centerHeightsOriginN;
          if (Math.abs(relE) <= 1800 && Math.abs(relN) <= 1800) {
            heightM = sampleCenterHeightBilinear(s.centerHeights, g.res.centerGridCoords, relE, relN);
          }
        }
        return {
          widthPx: clamp(rawW, 10, 2400),
          heightPx: clamp(rawH, 10, 2400),
          heightM,
        };
      },
      getCenterDir: (): [number, number, number] => {
        const s = stateRef.current;
        return [s.frame.anchorDir[0], s.frame.anchorDir[1], s.frame.anchorDir[2]];
      },
      getResolvedRadiusM: (): number => latestPropsRef.current.resolvedRadiusM,
      focusOnDir: (dir: [number, number, number], targetOrbitDistM?: number): void => {
        const s = stateRef.current;
        const len = Math.hypot(dir[0], dir[1], dir[2]) || 1;
        const nx = dir[0] / len;
        const ny = clamp(dir[1] / len, -1, 1);
        const nz = dir[2] / len;
        const latDeg = (Math.asin(ny) * 180) / Math.PI;
        const lonDeg = (Math.atan2(nx, nz) * 180) / Math.PI;
        s.frame = createTangentFrameFromLatLon(latDeg, lonDeg);
        s.lastInitLat = latDeg;
        s.lastInitLon = lonDeg;
        s.prevRingSnaps = null;
        s.centerHeights = null;
        s.analyticProbeH = null;
        s.lastProbeReqE = NaN;
        s.lastPropScatterE = NaN;
        s.lastPropScatterN = NaN;
        if (targetOrbitDistM !== undefined) {
          s.orbitDistM = targetOrbitDistM;
        }
        sampleGroundHeight(true);
      },
    }));

    // Re-anchor smoothly when user switches world or picks a distant Map/Globe coordinate
    useEffect(() => {
      const s = stateRef.current;
      const seedChanged = s.lastSeed !== params.planetSeed;
      const coordJump =
        Math.abs(initialCoords.lat - s.lastInitLat) > 0.35 ||
        Math.abs(initialCoords.lon - s.lastInitLon) > 0.35;
      if (seedChanged || coordJump) {
        s.lastSeed = params.planetSeed;
        s.lastInitLat = initialCoords.lat;
        s.lastInitLon = initialCoords.lon;
        s.centerHeights = null;
        s.centerHeightsOriginE = 0;
        s.centerHeightsOriginN = 0;
        s.smoothFloorInitialized = false;
        s.velEastMps = 0;
        s.velNorthMps = 0;
        s.lastPropScatterE = NaN;
        s.lastPropScatterN = NaN;
        s.prevRingSnaps = null;
        s.analyticProbeH = null;
        s.lastProbeReqE = NaN;
        s.fpDiveDepthM = 0;
        s.overviewDiveM = 0;
        s.frame = createTangentFrameFromLatLon(initialCoords.lat, initialCoords.lon);
        sampleGroundHeight(true);
      }
    }, [params.planetSeed, initialCoords.lat, initialCoords.lon]);

    // Initialize shared WebGPU resources ONCE per canvas mount
    useEffect(() => {
      let cancelled = false;
      const canvas = canvasRef.current;
      if (!canvas) return;

      (async () => {
        const [ctx, atlas] = await Promise.all([
          getSharedPlanetGpuDevice(),
          getSharedPlanetAtlas(),
        ]);
        if (!ctx || !atlas || cancelled) return;
        // Start core terrain AND prop pipeline compilation in parallel immediately
        const propsPromise = getOrCreateSharedPropResources(ctx);
        const res = await getOrCreateSharedTerrainCoreResources(ctx);
        if (!res || cancelled) return;

        const canvasCtx = canvas.getContext('webgpu');
        if (!canvasCtx) return;
        canvasCtx.configure({ device: ctx.device, format: ctx.format, alphaMode: 'opaque' });

        const skyBuf = ctx.device.createBuffer({
          size: 352,
          usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
        });
        const bakeBuf = ctx.device.createBuffer({
          size: 2240,
          usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
        });
        const ringMetaBuf = ctx.device.createBuffer({
          label: 'terrainClipmapRingMetaBuf',
          size: CLIPMAP_RING_META_BYTE_LENGTH,
          usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
        });
        const bakedSamplesBuf = ctx.device.createBuffer({
          label: 'terrainBakedSamplesBuf',
          size: CLIPMAP_TOTAL_BAKE_VERTS * 16,
          usage: GPUBufferUsage.STORAGE,
        });
        const bakedLandformsBuf = ctx.device.createBuffer({
          label: 'terrainBakedLandformsBuf',
          size: CLIPMAP_TOTAL_BAKE_VERTS * 16,
          usage: GPUBufferUsage.STORAGE,
        });
        const bakedNormalsBuf = ctx.device.createBuffer({
          label: 'terrainBakedNormalsBuf',
          size: CLIPMAP_TOTAL_BAKE_VERTS * 16,
          usage: GPUBufferUsage.STORAGE,
        });
        const bakedTapHeightsBuf = ctx.device.createBuffer({
          label: 'terrainBakedTapHeightsBuf',
          size: CLIPMAP_TOTAL_BAKE_VERTS * 16,
          usage: GPUBufferUsage.STORAGE,
        });
        const groundProbeGpuBuf = ctx.device.createBuffer({
          label: 'terrainGroundProbeGpuBuf',
          size: 16,
          usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC,
        });
        const groundProbeReadBuf = ctx.device.createBuffer({
          label: 'terrainGroundProbeReadBuf',
          size: 16,
          usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST,
        });
        const centerHeightsGpuBuf = ctx.device.createBuffer({
          label: 'terrainCenterHeightsGpuBuf',
          size: 2560, // 25×25 f32 (2500 bytes) rounded up to 2560 bytes
          usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC,
        });
        const centerHeightsReadBuf = ctx.device.createBuffer({
          label: 'terrainCenterHeightsReadBuf',
          size: 2560,
          usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST,
        });
        const terrainBuf = ctx.device.createBuffer({
          size: 480,
          usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
        });
        const cityPointsBuf = ctx.device.createBuffer({
          label: 'terrainSettlementBuf',
          size: SETTLEMENT_BUFFER_BYTE_LENGTH,
          usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
        });
        const cityPointsStaging = new Float32Array(SETTLEMENT_BUFFER_FLOATS);
        const skyBG = ctx.device.createBindGroup({
          layout: res.skyPipeline.getBindGroupLayout(0),
          entries: [{ binding: 0, resource: { buffer: skyBuf } }],
        });
        const dummyHeightmapTex = ctx.device.createTexture({
          label: 'terrainDummyHeightmapTex',
          size: [1, 1, 1],
          format: 'rgba8unorm',
          usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
        });
        ctx.device.queue.writeTexture(
          { texture: dummyHeightmapTex },
          new Uint8Array([128, 128, 128, 255]),
          { bytesPerRow: 4, rowsPerImage: 1 },
          [1, 1, 1]
        );
        const customHeightmapSamp = ctx.device.createSampler({
          label: 'terrainCustomHeightmapSamp',
          addressModeU: 'repeat',
          addressModeV: 'clamp-to-edge',
          magFilter: 'linear',
          minFilter: 'linear',
        });
        const bakeBG = ctx.device.createBindGroup({
          layout: res.bakePipeline.getBindGroupLayout(0),
          entries: [
            { binding: 0, resource: { buffer: bakeBuf } },
            { binding: 1, resource: { buffer: ringMetaBuf } },
            { binding: 2, resource: { buffer: bakedSamplesBuf } },
            { binding: 3, resource: { buffer: centerHeightsGpuBuf } },
            { binding: 4, resource: { buffer: bakedLandformsBuf } },
            { binding: 6, resource: { buffer: bakedTapHeightsBuf } },
            { binding: 7, resource: { buffer: groundProbeGpuBuf } },
            { binding: 8, resource: atlas.climateSim.climateCacheView },
            { binding: 9, resource: atlas.climateSim.linearSampler },
            { binding: 10, resource: dummyHeightmapTex.createView() },
            { binding: 11, resource: customHeightmapSamp },
          ],
        });
        const bakeNormalsBG = ctx.device.createBindGroup({
          layout: res.bakeNormalsPipeline.getBindGroupLayout(0),
          entries: [
            { binding: 0, resource: { buffer: bakeBuf } },
            { binding: 1, resource: { buffer: ringMetaBuf } },
            { binding: 5, resource: { buffer: bakedNormalsBuf } },
            { binding: 6, resource: { buffer: bakedTapHeightsBuf } },
          ],
        });
        const terrainBG = ctx.device.createBindGroup({
          layout: res.terrainPipeline.getBindGroupLayout(0),
          entries: [
            { binding: 0, resource: { buffer: terrainBuf } },
            { binding: 1, resource: { buffer: res.ringVertsBuf } },
            { binding: 2, resource: { buffer: bakedSamplesBuf } },
            { binding: 3, resource: { buffer: bakedLandformsBuf } },
            { binding: 4, resource: { buffer: bakedNormalsBuf } },
            { binding: 5, resource: { buffer: ringMetaBuf } },
            { binding: 6, resource: { buffer: cityPointsBuf } },
          ],
        });
        const waterBG = ctx.device.createBindGroup({
          layout: res.waterPipeline.getBindGroupLayout(0),
          entries: [
            { binding: 0, resource: { buffer: terrainBuf } },
            { binding: 1, resource: { buffer: res.ringVertsBuf } },
            { binding: 2, resource: { buffer: bakedSamplesBuf } },
            { binding: 3, resource: { buffer: ringMetaBuf } },
            { binding: 4, resource: { buffer: cityPointsBuf } },
          ],
        });
        const skyStaging = new ArrayBuffer(352);
        const bakeStaging = new ArrayBuffer(2240);
        const ringMetaStaging = new ArrayBuffer(CLIPMAP_RING_META_BYTE_LENGTH);
        const terrainStaging = new ArrayBuffer(480);

        const curGpu = {
          ctx,
          climateSim: atlas.climateSim,
          canvasCtx,
          res,
          propRes: null as SharedPropResources | null,
          skyBuf,
          bakeBuf,
          ringMetaBuf,
          bakedSamplesBuf,
          bakedLandformsBuf,
          bakedNormalsBuf,
          bakedTapHeightsBuf,
          groundProbeGpuBuf,
          groundProbeReadBuf,
          probeReadInFlight: false,
          propState: null as CanvasPropState | null,
          centerHeightsGpuBuf,
          centerHeightsReadBuf,
          centerReadInFlight: false,
          centerReadPending: false,
          destroyed: false,
          terrainBuf,
          cityPointsBuf,
          cityPointsStaging,
          lastPackedCityCount: 0,
          lastSettlementKey: null,
          skyBG,
          bakeBG,
          bakeNormalsBG,
          dummyHeightmapTex,
          customHeightmapSamp,
          customBakeBGs: new Map<GPUTexture, GPUBindGroup>(),
          terrainBG,
          waterBG,
          depthTex: null,
          depthW: 0,
          depthH: 0,
          skyStaging,
          skyF32: new Float32Array(skyStaging),
          skyU32: new Uint32Array(skyStaging),
          bakeStaging,
          bakeF32: new Float32Array(bakeStaging),
          bakeU32: new Uint32Array(bakeStaging),
          bakeI32: new Int32Array(bakeStaging),
          ringMetaStaging,
          ringMetaF32: new Float32Array(ringMetaStaging),
          ringMetaU32: new Uint32Array(ringMetaStaging),
          lastBakeKey: '',
          terrainStaging,
          terrainF32: new Float32Array(terrainStaging),
          terrainU32: new Uint32Array(terrainStaging),
          terrainI32: new Int32Array(terrainStaging),
          paramsStaging: createPlanetParamsBuffer(),
          projMat: new Float32Array(16),
          viewMat: new Float32Array(16),
          vpMat: new Float32Array(16),
          invVpMat: new Float32Array(16),
        };
        gpuRef.current = curGpu;
        setGpuReady(true);
        sampleGroundHeight(true);

        // Attach props asynchronously as soon as they finish compiling — zero delay to first terrain frame
        void propsPromise.then((propRes) => {
          if (!propRes || cancelled || curGpu.destroyed) return;
          curGpu.propRes = propRes;
          curGpu.propState = createCanvasPropState(
            ctx.device,
            propRes,
            terrainBuf,
            ringMetaBuf,
            bakedSamplesBuf,
            bakedLandformsBuf,
            bakedNormalsBuf,
            cityPointsBuf
          );
          // Force clean prop placement pass on next frame
          curGpu.lastBakeKey = '';
        });
      })();

      return () => {
        cancelled = true;
        const g = gpuRef.current;
        gpuRef.current = null;
        if (g) {
          g.destroyed = true;
          try { g.centerHeightsReadBuf.unmap(); } catch {}
          try { g.groundProbeReadBuf.unmap(); } catch {}
          g.depthTex?.destroy();
          g.skyBuf.destroy();
          g.bakeBuf.destroy();
          g.ringMetaBuf.destroy();
          g.bakedSamplesBuf.destroy();
          g.bakedLandformsBuf.destroy();
          g.bakedNormalsBuf.destroy();
          g.bakedTapHeightsBuf.destroy();
          g.groundProbeGpuBuf.destroy();
          g.groundProbeReadBuf.destroy();
          if (g.propState) destroyCanvasPropState(g.propState);
          g.centerHeightsGpuBuf.destroy();
          g.centerHeightsReadBuf.destroy();
          g.terrainBuf.destroy();
          g.cityPointsBuf.destroy();
          g.dummyHeightmapTex.destroy();
        }
      };
    }, []);

    // Animation, input movement & render loop (ZERO React re-renders per frame; paused when hidden)
    useEffect(() => {
      if (!gpuReady || !active) return;
      let rafId = 0;
      let prevTime = performance.now();

      const onKeyDown = (e: KeyboardEvent) => {
        if (e.key === 'Escape') {
          stateRef.current.keys.clear();
          return;
        }
        const tag = (e.target as HTMLElement | null)?.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
        if (typeof document !== 'undefined' && document.querySelector('[role="dialog"][aria-modal="true"]')) {
          return;
        }
        if (
          [
            'KeyW',
            'KeyA',
            'KeyS',
            'KeyD',
            'KeyQ',
            'KeyE',
            'KeyC',
            'Space',
            'ControlLeft',
            'ArrowUp',
            'ArrowDown',
            'ArrowLeft',
            'ArrowRight',
            'ShiftLeft',
            'ShiftRight',
          ].includes(e.code)
        ) {
          if (e.code === 'Space') e.preventDefault();
          stateRef.current.keys.add(e.code);
        }
      };
      const onKeyUp = (e: KeyboardEvent) => {
        stateRef.current.keys.delete(e.code);
      };
      const onWindowBlur = () => {
        stateRef.current.keys.clear();
        stateRef.current.dragging = false;
      };
      window.addEventListener('keydown', onKeyDown);
      window.addEventListener('keyup', onKeyUp);
      window.addEventListener('blur', onWindowBlur);

      const frameTick = (now: number) => {
        rafId = requestAnimationFrame(frameTick);
        const g = gpuRef.current;
        const canvas = canvasRef.current;
        if (!g || !canvas) return;
        recordGpuFrame(now);

        const s = stateRef.current;
        const p = latestPropsRef.current;
        const gfx = getGraphicsSettings();

        const rawDt = Math.min(0.05, Math.max(0.001, (now - prevTime) * 0.001));
        prevTime = now;
        s.smoothDt = s.smoothDt > 0 ? s.smoothDt + (rawDt - s.smoothDt) * 0.35 : rawDt;
        const dt = s.smoothDt;
        s.timeSec += dt;

        // Horizontal movement in local (east, north) basis
        let moveFwd = 0;
        let moveRight = 0;
        if (s.keys.has('KeyW') || s.keys.has('ArrowUp')) moveFwd += 1;
        if (s.keys.has('KeyS') || s.keys.has('ArrowDown')) moveFwd -= 1;
        if (s.keys.has('KeyD') || s.keys.has('ArrowRight')) moveRight += 1;
        if (s.keys.has('KeyA') || s.keys.has('ArrowLeft')) moveRight -= 1;

        // Vertical swim / dive controls on liquid worlds (E/Space ascend, Q/C/Ctrl descend)
        const hasOceanSurface =
          p.palette.hasLiquid && !p.palette.isNoSurface && p.params.seaLevel > 0.001;
        let moveVert = 0;
        if (s.keys.has('KeyE') || s.keys.has('Space')) moveVert += 1;
        if (s.keys.has('KeyQ') || s.keys.has('KeyC') || s.keys.has('ControlLeft')) moveVert -= 1;

        const isFp = p.cameraMode === 'first-person';
        const boost = s.keys.has('ShiftLeft') || s.keys.has('ShiftRight') ? (isFp ? 4.5 : 5.0) : 1.0;
        const baseSpeed =
          p.cameraMode === 'overview'
            ? Math.max(120, s.orbitDistM * 0.65)
            : (p.eyeHeightM <= 3 ? 9.0 : Math.max(14, p.eyeHeightM * 1.4)) * gfx.walkSpeedScale;
        const stepM = baseSpeed * boost * dt;

        if (hasOceanSurface) {
          if (isFp) {
            const maxDive = Math.max(0, -s.groundHeightM);
            if (moveVert !== 0 && (s.groundHeightM < -0.5 || s.fpDiveDepthM > 0.01)) {
              s.fpDiveDepthM = clamp(s.fpDiveDepthM - moveVert * stepM * 0.9, 0, maxDive);
            }
            if (
              moveFwd !== 0 &&
              s.groundHeightM < -0.5 &&
              (s.fpDiveDepthM > 0.05 || (s.fpPitch < -0.18 && moveFwd > 0))
            ) {
              s.fpDiveDepthM = clamp(
                s.fpDiveDepthM - Math.sin(s.fpPitch) * moveFwd * stepM * 0.85,
                0,
                maxDive
              );
            }
          } else {
            const maxOvDive = Math.max(0, -s.groundHeightM - 15);
            if (moveVert !== 0) {
              s.overviewDiveM = clamp(s.overviewDiveM - moveVert * stepM * 0.45, 0, maxOvDive);
            }
          }
        } else {
          s.fpDiveDepthM = 0;
          s.overviewDiveM = 0;
        }

        // Smooth damped horizontal velocity (zero instant stop/start jerks)
        let targetVelE = 0;
        let targetVelN = 0;
        if (moveFwd !== 0 || moveRight !== 0) {
          const yaw = p.cameraMode === 'overview' ? s.orbitYaw : s.fpYaw;
          const fx = Math.sin(yaw);
          const fz = Math.cos(yaw);
          const rx = Math.cos(yaw);
          const rz = -Math.sin(yaw);
          const len = Math.hypot(moveFwd, moveRight) || 1;
          const speedMps = baseSpeed * boost;
          targetVelE = ((fx * moveFwd + rx * moveRight) / len) * speedMps;
          targetVelN = ((fz * moveFwd + rz * moveRight) / len) * speedMps;
        }
        if (isFp) {
          const [ve, vn] = stepDampedVelocity(s.velEastMps, s.velNorthMps, targetVelE, targetVelN, dt, 12.0);
          s.velEastMps = Math.abs(ve) < 0.005 && targetVelE === 0 ? 0 : ve;
          s.velNorthMps = Math.abs(vn) < 0.005 && targetVelN === 0 ? 0 : vn;
        } else {
          s.velEastMps = targetVelE;
          s.velNorthMps = targetVelN;
        }

        const speedNow = Math.hypot(s.velEastMps, s.velNorthMps);
        if (speedNow > 0.01) {
          const dEast = s.velEastMps * dt;
          const dNorth = s.velNorthMps * dt;
          const next = advanceAndRecenterTangentFrame(
            s.frame,
            dEast,
            dNorth,
            p.resolvedRadiusM,
            CLIPMAP_REANCHOR_THRESHOLD_M
          );
          s.frame = next.frame;
          if (next.recentered) {
            s.prevRingSnaps = null;
            s.centerHeights = null;
            s.smoothFloorInitialized = false;
            s.lastPropScatterE = NaN;
            s.lastPropScatterN = NaN;
            s.analyticProbeH = null;
            s.lastProbeReqE = NaN;
            sampleGroundHeight(false);
          }

          s.lastMovingCoordsFlush = true;
          if (now - s.lastReportMs > 600) {
            s.lastReportMs = now;
            const ll = tangentFrameToLatLonDeg(s.frame, p.resolvedRadiusM);
            const rLat = +ll.lat.toFixed(2);
            const rLon = +ll.lon.toFixed(2);
            s.lastInitLat = ll.lat;
            s.lastInitLon = ll.lon;
            if (rLat !== s.lastEmittedLat || rLon !== s.lastEmittedLon) {
              s.lastEmittedLat = rLat;
              s.lastEmittedLon = rLon;
              p.onCoordsChange?.({ lat: rLat, lon: rLon });
            }
            if (
              now - s.lastSampleQueryMs > 1200 &&
              (!Number.isFinite(s.lastQueryLat) ||
                Math.hypot(ll.lat - s.lastQueryLat, ll.lon - s.lastQueryLon) >= 0.04)
            ) {
              s.lastSampleQueryMs = now;
              sampleGroundHeight(false);
            }
          }
        } else if (s.lastMovingCoordsFlush) {
          s.lastMovingCoordsFlush = false;
          const ll = tangentFrameToLatLonDeg(s.frame, p.resolvedRadiusM);
          const rLat = +ll.lat.toFixed(2);
          const rLon = +ll.lon.toFixed(2);
          s.lastInitLat = ll.lat;
          s.lastInitLon = ll.lon;
          if (rLat !== s.lastEmittedLat || rLon !== s.lastEmittedLon) {
            s.lastEmittedLat = rLat;
            s.lastEmittedLon = rLon;
            p.onCoordsChange?.({ lat: rLat, lon: rLon });
          }
        }

        if (p.onCenterDirChange && now - s.lastDirEmitMs >= 100) {
          const ad = s.frame.anchorDir;
          const prev = s.lastEmittedDir;
          const dot = prev ? prev[0] * ad[0] + prev[1] * ad[1] + prev[2] * ad[2] : -1;
          if (!prev || dot < Math.cos(0.0012)) {
            s.lastDirEmitMs = now;
            s.lastEmittedDir = [ad[0], ad[1], ad[2]];
            p.onCenterDirChange([ad[0], ad[1], ad[2]]);
          }
        }

        // DPR-safe canvas & depth buffer resize driven by live Graphics Settings
        const dpr = computeEffectivePixelRatio(gfx, window.devicePixelRatio || 1);
        const w = Math.max(2, Math.round((canvas.clientWidth || 640) * dpr));
        const h = Math.max(2, Math.round((canvas.clientHeight || 360) * dpr));
        if (canvas.width !== w || canvas.height !== h) {
          canvas.width = w;
          canvas.height = h;
        }
        if (!g.depthTex || g.depthW !== w || g.depthH !== h) {
          g.depthTex?.destroy();
          g.depthTex = g.ctx.device.createTexture({
            size: [w, h],
            format: 'depth32float',
            usage: GPUTextureUsage.RENDER_ATTACHMENT,
          });
          g.depthW = w;
          g.depthH = h;
        }

        // Zero-latency bilinear sampling from the widened 25×25 Ring 0 window (atomic origin!)
        if (s.centerHeights) {
          s.groundHeightM = sampleCenterHeightBilinear(
            s.centerHeights,
            g.res.centerGridCoords,
            s.frame.camOffsetEastM - s.centerHeightsOriginE,
            s.frame.camOffsetNorthM - s.centerHeightsOriginN
          );
        } else if (s.analyticProbeH !== null) {
          s.groundHeightM = s.analyticProbeH;
        }
        if (s.centerHeights && now - s.lastElevEmitMs > 500) {
          s.lastElevEmitMs = now;
          emitLiveGroundTelemetry(false);
        }
        if (s.groundHeightM >= 0) {
          s.fpDiveDepthM = 0;
          s.overviewDiveM = 0;
        }
        const cityMode = resolveColonyCityPlacementMode(p.params, p.palette);
        const siteSample =
          p.citySites && p.citySites.length > 0
            ? sampleColonyCitySitesCpu(s.frame.anchorDir, p.citySites, p.params.planetSeed)
            : null;
        const onFloatingCity = Boolean(
          siteSample &&
            (cityMode === 'floating-cloud' ||
              siteSample.isFloating ||
              siteSample.oceanPortMask > 0.35) &&
            (siteSample.cityDensity >= 0.16 ||
              siteSample.spaceportMask >= 0.35 ||
              siteSample.oceanPortMask >= 0.35)
        );

        let surfaceFloorM = s.groundHeightM;
        let effectiveEyeM = p.eyeHeightM;
        if (cityMode === 'floating-cloud' && onFloatingCity) {
          surfaceFloorM = FLOATING_CLOUD_DECK_ALT_M;
        } else if (hasOceanSurface && s.groundHeightM < 0) {
          if (p.cameraMode === 'first-person') {
            if (s.fpDiveDepthM > 0.01) {
              const targetCamY = Math.max(s.groundHeightM + 1.5, -s.fpDiveDepthM);
              surfaceFloorM = targetCamY;
              effectiveEyeM = 0;
            } else {
              surfaceFloorM = onFloatingCity ? FLOATING_OCEAN_DECK_ALT_M : 0.0;
            }
          } else {
            surfaceFloorM =
              s.overviewDiveM > 0.5
                ? Math.max(s.groundHeightM + 8.0, -s.overviewDiveM)
                : onFloatingCity
                  ? FLOATING_OCEAN_DECK_ALT_M
                  : 0.0;
          }
        }

        // Smooth First-Person vertical ground tracking with uphill anti-clip clamp
        const divingNow = isFp ? s.fpDiveDepthM > 0.01 : s.overviewDiveM > 0.5;
        if (p.cameraMode !== s.lastCameraMode || divingNow !== s.lastDivingActive) {
          s.lastCameraMode = p.cameraMode;
          s.lastDivingActive = divingNow;
          s.smoothFloorInitialized = false;
        }
        let cameraFloorM = surfaceFloorM;
        if (isFp) {
          if (!s.smoothFloorInitialized) {
            s.smoothSurfaceFloorM = surfaceFloorM;
            s.smoothFloorInitialized = true;
          } else {
            s.smoothSurfaceFloorM = stepSmoothGroundFloor(
              s.smoothSurfaceFloorM,
              surfaceFloorM,
              dt,
              effectiveEyeM,
              16.0
            );
          }
          cameraFloorM = s.smoothSurfaceFloorM;
        }

        // Authoritative f64 planet-centered camera & CPU-side f32(tileOrigin_f64 - camPos_f64)
        const maxElevM = p.params.maxElevationMeters ?? DEFAULT_MAX_ELEVATION_METERS;
        const camState = computePlanetCameraState(
          s.frame,
          p.resolvedRadiusM,
          cameraFloorM,
          p.cameraMode,
          s.orbitYaw,
          s.orbitPitch,
          s.orbitDistM,
          s.fpYaw,
          s.fpPitch,
          effectiveEyeM,
          maxElevM
        );
        // Barometric local pressure: camera height in First-Person, inspected site ground height in Overview
        const localRefAltM = p.cameraMode === 'first-person' ? camState.camHeightM : s.groundHeightM;
        const localPressureBar = computeLocalPressureBar(
          p.pressureBar,
          localRefAltM,
          p.params.gravity,
          p.palette.hasLiquid
        );
        const localSkyOpacity = computeLocalSkyOpacity(localPressureBar, p.palette.isNoSurface);
        const reliefBounds = computeTerrainReliefBounds(
          maxElevM,
          DEFAULT_PATCH_OUTER_SPAN_M,
          localPressureBar
        );
        buildLookAtMatrix([0, 0, 0], camState.lookDirLocal, camState.upLocal, g.viewMat);

        const headingDeg = Math.round(((camState.headingRad * 180) / Math.PI + 360) % 360);
        if (headingDeg !== s.lastHeadingDeg) {
          s.lastHeadingDeg = headingDeg;
          p.onHeadingChange?.(headingDeg);
        }

        // Reverse-Z infinite-far perspective matrix (near -> 1.0, far -> 0.0)
        buildReverseZInfinitePerspectiveMatrix(
          ((p.cameraMode === 'overview' ? 52 : s.fpFovDeg) * Math.PI) / 180,
          w / h,
          camState.nearM,
          g.projMat
        );
        multiplyMat4(g.projMat, g.viewMat, g.vpMat);
        invertMat4(g.vpMat, g.invVpMat);

        const sunLocal = computeSunDirLocal(p.timeOfDayDeg);
        const cellOrigin = computePlanetCellOrigin(s.frame.anchorDir, p.resolvedRadiusM);

        // Pack PlanetParams once per frame for both SkyDome (cloud field) and Terrain Patch
        packPlanetParams(p.params, g.paramsStaging);

        // Pack Sky Dome Uniforms (352 bytes)
        const sf = g.skyF32;
        sf.set(g.invVpMat, 0);
        sf[16] = sunLocal[0]; sf[17] = sunLocal[1]; sf[18] = sunLocal[2]; sf[19] = s.timeSec;
        writeHex4(sf, 20, p.palette.atmoHex, localSkyOpacity);
        const sunAngRad = clamp(((p.starAngularDiameterDeg || 0.6) * Math.PI) / 360, 0.015, 0.085);
        writeHex4(sf, 24, p.palette.starColorHex, sunAngRad);
        writeHex4(sf, 28, p.palette.cloudHex, p.palette.isNoSurface ? 0.85 : p.cloudCoverage);
        writeHex4(sf, 32, p.skyZenithHex, localPressureBar);
        writeHex4(sf, 36, p.skyHorizonHex, p.params.eqTemp);
        sf[40] = s.frame.anchorDir[0]; sf[41] = s.frame.anchorDir[1]; sf[42] = s.frame.anchorDir[2]; sf[43] = p.params.planetSeed & 0xffff;
        const cloudOrigEKm = (((s.frame.worldOriginEastM + s.frame.camOffsetEastM) * 0.001) % 512 + 512) % 512;
        const cloudOrigNKm = (((s.frame.worldOriginNorthM + s.frame.camOffsetNorthM) * 0.001) % 512 + 512) % 512;
        sf[44] = s.frame.east[0]; sf[45] = s.frame.east[1]; sf[46] = s.frame.east[2]; sf[47] = cloudOrigEKm;
        sf[48] = s.frame.north[0]; sf[49] = s.frame.north[1]; sf[50] = s.frame.north[2]; sf[51] = cloudOrigNKm;
        const neb = p.planetaryNebula;
        if (neb) {
          const morphIdx =
            neb.morphology === 'ring' ? 0 : neb.morphology === 'bipolar' ? 1 : neb.morphology === 'cats-eye' ? 2 : 3;
          writeHex4(sf, 52, neb.innerColorHex, 0.34);
          writeHex4(sf, 56, neb.outerColorHex, neb.seed & 0xffff);
          writeHex4(sf, 60, neb.accentColorHex, morphIdx);
        } else {
          sf.fill(0, 52, 64);
        }
        const underwaterDepthM = hasOceanSurface && camState.camHeightM < 0 ? -camState.camHeightM : 0;
        writeHex4(sf, 64, p.palette.oceanDeepHex, underwaterDepthM);
        sf[68] = p.resolvedRadiusM * 0.001;
        sf[69] = p.palette.isNoSurface ? 1 : 0;
        sf[70] = cloudsQualityToInt(gfx.cloudsQuality);
        sf[71] = 0;
        g.skyU32.set(g.paramsStaging.u32, 72); // bytes 288..351
        g.ctx.device.queue.writeBuffer(g.skyBuf, 0, g.skyStaging);

        // Pack Terrain Patch Uniforms (432 bytes)
        const tf = g.terrainF32;
        const tu = g.terrainU32;
        const ti = g.terrainI32;
        tf.set(g.vpMat, 0);
        tu.set(g.paramsStaging.u32, 16); // bytes 64..127
        tf[32] = s.frame.anchorDir[0]; tf[33] = s.frame.anchorDir[1]; tf[34] = s.frame.anchorDir[2]; tf[35] = p.resolvedRadiusM;
        tf[36] = s.frame.east[0]; tf[37] = s.frame.east[1]; tf[38] = s.frame.east[2]; tf[39] = localRefAltM;
        tf[40] = s.frame.north[0]; tf[41] = s.frame.north[1]; tf[42] = s.frame.north[2]; tf[43] = gfx.lodDistanceScale;
        tf[44] = camState.camHeightM; tf[45] = localSkyOpacity; tf[46] = localPressureBar; tf[47] = s.timeSec;
        tf[48] = sunLocal[0]; tf[49] = sunLocal[1]; tf[50] = sunLocal[2]; tf[51] = p.palette.freezingPointK;
        tf[52] = p.palette.hasBiosphere ? 1.0 : 0.0;
        tf[53] = p.palette.hasLiquid ? 1.0 : 0.0;
        tf[54] = p.palette.isMolten ? 1.0 : 0.0;
        tf[55] = p.palette.isNoSurface ? 1.0 : 0.0;
        writeHex4(tf, 56, p.palette.oceanDeepHex);
        writeHex4(tf, 60, p.palette.oceanShallowHex);
        writeHex4(tf, 64, p.palette.landLowHex);
        writeHex4(tf, 68, p.palette.landHighHex);
        writeHex4(tf, 72, p.palette.floraHex);
        writeHex4(tf, 76, p.palette.iceHex);
        writeHex4(tf, 80, p.palette.atmoHex);
        writeHex4(tf, 84, p.palette.starColorHex);
        writeHex4(tf, 88, p.skyHorizonHex);
        tf[92] = p.cameraMode === 'overview' ? reliefBounds.fogMaxDistOverviewM : reliefBounds.fogMaxDistFpM;
        tf[93] = p.displayLayer ?? 0;
        tf[94] = CLIPMAP_BAKE_STRIDE;
        tf[95] = reliefBounds.skirtDropM;
        ti[96] = cellOrigin.cell[0]; ti[97] = cellOrigin.cell[1]; ti[98] = cellOrigin.cell[2]; ti[99] = packTerrainGraphicsFlags(gfx);
        tf[100] = cellOrigin.frac[0]; tf[101] = cellOrigin.frac[1]; tf[102] = cellOrigin.frac[2]; tf[103] = gfx.propDensity;
        const profile = resolveColonyEconomyProfile(p.colonyDesignation, p.colonyPhenotypeId);
        const ruralSigned = encodeRuralIntensity(
          p.colonyPopulation,
          p.colonyDesignation,
          p.colonyPhenotypeId
        );
        const archStyleId =
          p.archStyleOverride !== undefined && p.archStyleOverride !== null
            ? p.archStyleOverride
            : resolveArchStyleId(
                p.colonyPhenotypeId,
                Boolean(p.colonyIsHivemind),
                p.colonyEmpireSeed ?? p.params.planetSeed
              );
        const baseTechLevel = normalizeColonyTechLevel(p.colonyTechLevel, p.colonyDesignation);
        const techLevel =
          p.densityScaleOverride !== undefined && p.densityScaleOverride !== null
            ? p.densityScaleOverride
            : baseTechLevel;
        tf[104] = camState.tileRelCam[0]; tf[105] = camState.tileRelCam[1]; tf[106] = camState.tileRelCam[2]; tf[107] = ruralSigned;
        const colonyCfg = p.colonyDesignation
          ? getColonyCityLightConfig(p.colonyDesignation, p.empireColor)
          : null;
        const colonyType = colonyDesignationToTypeIndex(p.colonyDesignation);
        const siteTempK =
          s.lastTelemetry?.temperatureK ??
          (p.moon ? p.moon.surfaceTempK : p.planet.surfaceTempK) ??
          p.params.eqTemp;
        const pressurizedMode = colonyCfg
          ? computeColonyPressurizedMode(p.palette, localPressureBar, siteTempK)
          : false;
        const floatingModeF = cityPlacementModeToFloat(cityMode);
        const hasRoadSegsNow = (p.roadSegments?.length ?? 0) > 0;
        tf[108] = Math.max(colonyCfg ? colonyCfg.intensity : 0.0, hasRoadSegsNow ? 0.25 : 0.0);
        tf[109] = colonyType;
        tf[110] = pressurizedMode ? 1.0 : 0.0;
        const hasColonyNow = Boolean(colonyCfg);
        const curInterCnt = p.interCityRoadCount ?? 0;
        const prevSk = g.lastSettlementKey;
        const settlementChanged =
          !prevSk ||
          prevSk.hasColony !== hasColonyNow ||
          prevSk.citySites !== p.citySites ||
          prevSk.roadSegments !== p.roadSegments ||
          prevSk.interCityRoadCount !== curInterCnt ||
          prevSk.resolvedRadiusM !== p.resolvedRadiusM;
        if (settlementChanged) {
          const packedCityCount = hasColonyNow
            ? packCityPointsStorage(p.citySites as readonly CityPoint[] | undefined, g.cityPointsStaging, 0)
            : packCityPointsStorage(undefined, g.cityPointsStaging, 0);
          let packedRoadCount = 0;
          if (hasColonyNow || hasRoadSegsNow) {
            packedRoadCount = packRoadSegmentsStorage(
              p.roadSegments,
              curInterCnt,
              p.resolvedRadiusM,
              g.cityPointsStaging,
              MAX_COLONY_CITIES * CITY_POINT_FLOATS
            );
          } else {
            g.cityPointsStaging.fill(0, MAX_COLONY_CITIES * CITY_POINT_FLOATS, MAX_COLONY_CITIES * CITY_POINT_FLOATS + 8);
          }
          g.lastPackedCityCount = packedCityCount;
          g.lastSettlementKey = {
            hasColony: hasColonyNow,
            citySites: p.citySites,
            roadSegments: p.roadSegments,
            interCityRoadCount: curInterCnt,
            resolvedRadiusM: p.resolvedRadiusM,
          };
          const uploadBytes =
            (MAX_COLONY_CITIES * CITY_POINT_FLOATS + (1 + packedRoadCount) * 8) * 4;
          g.ctx.device.queue.writeBuffer(
            g.cityPointsBuf,
            0,
            g.cityPointsStaging.buffer,
            g.cityPointsStaging.byteOffset,
            Math.min(g.cityPointsStaging.byteLength, uploadBytes)
          );
        }
        tf[111] = g.lastPackedCityCount;
        writeHex4(tf, 112, colonyCfg ? colonyCfg.colorHex : '#ffbe5c', floatingModeF);
        tf[116] = archStyleId;
        tf[117] = techLevel;
        tf[118] = profile.mineDensity;
        tf[119] = profile.industrialCityBias;
        g.ctx.device.queue.writeBuffer(g.terrainBuf, 0, g.terrainStaging);

        let citySig = '';
        if (p.citySites && p.citySites.length > 0) {
          let sum = 0;
          let solidCount = 0;
          for (let i = 0; i < p.citySites.length; i++) {
            const c = p.citySites[i];
            if (c.isDomeShell && c.buildState === 'blueprint') continue;
            solidCount++;
            sum +=
              c.lat * 1.3 +
              c.lon * 2.1 +
              c.coreRadius * 97 +
              c.suburbRadius * 131 +
              (c.isDomed ? 7 : 0) +
              (c.hasSpaceport ? 13 : 0) +
              (c.paintZone === 'agri' ? 19 : c.paintZone === 'solar' ? 23 : c.paintZone === 'mine' ? 29 : c.paintZone === 'suburb' ? 31 : 0);
          }
          citySig = `${solidCount}:${sum.toFixed(4)}`;
        }
        const customHeightmapTex = p.params.customHeightmapUrl
          ? getOrCreateGpuHeightmapTexture(g.ctx.device, p.params.customHeightmapUrl)
          : null;
        let flattenSig = '';
        if (p.flattenPads && p.flattenPads.length > 0) {
          const nPad = Math.min(64, p.flattenPads.length);
          let fsum = 0;
          for (let i = 0; i < nPad; i++) {
            const fp = p.flattenPads[i];
            const mCode = fp.mode === 'raise' ? 1 : fp.mode === 'lower' ? 2 : fp.mode === 'level' ? 3 : 0;
            fsum +=
              fp.dir[0] * 1.7 +
              fp.dir[1] * 2.3 +
              fp.dir[2] * 3.1 +
              fp.radiusRad * 97 +
              mCode * 13.7 +
              (fp.targetHeightM ?? 0) * 0.19;
          }
          flattenSig = `${nPad}:${fsum.toFixed(4)}`;
        }
        const bakeKey = [
          p.params.planetSeed,
          customHeightmapTex ? p.params.customHeightmapUrl || 'custom' : 'proc',
          p.params.seaLevel.toFixed(4),
          p.params.tectonicMode,
          p.params.continentScale.toFixed(4),
          p.params.ridgeStrength.toFixed(4),
          (p.params.craterDensity ?? 0).toFixed(4),
          maxElevM.toFixed(1),
          p.palette.freezingPointK.toFixed(2),
          p.palette.hasLiquid ? 1 : 0,
          p.palette.isNoSurface ? 1 : 0,
          p.palette.isMolten ? 1 : 0,
          p.palette.hasBiosphere ? 1 : 0,
          p.pressureBar.toFixed(3),
          Math.round(p.resolvedRadiusM),
          p.colonyDesignation ?? '',
          archStyleId,
          techLevel.toFixed(2),
          profile.mineDensity.toFixed(2),
          g.lastPackedCityCount,
          p.roadSegments?.length ?? 0,
          p.interCityRoadCount ?? 0,
          citySig,
          flattenSig,
          s.frame.anchorDir[0].toFixed(7),
          s.frame.anchorDir[1].toFixed(7),
          s.frame.anchorDir[2].toFixed(7),
        ].join('|');

        const propsActive = gfx.propDensity > 0.001;
        const drawTrees = propsActive && !p.palette.isNoSurface && !p.palette.isMolten && p.palette.hasBiosphere;
        const drawRocks = propsActive && !p.palette.isNoSurface;
        const drawIcebergs =
          propsActive &&
          !p.palette.isNoSurface &&
          !p.palette.isMolten &&
          p.palette.hasLiquid &&
          p.params.seaLevel > 0.001 &&
          p.palette.freezingPointK > 1;
        const drawMarineFlora =
          propsActive &&
          !p.palette.isNoSurface &&
          !p.palette.isMolten &&
          p.palette.hasBiosphere &&
          p.palette.hasLiquid &&
          p.params.seaLevel > 0.001;
        const drawCities = Boolean(
          p.colonyDesignation &&
            !p.palette.isMolten &&
            (g.lastPackedCityCount > 0 || profile.agriMultiplier > 0 || profile.solarMultiplier > 0 || profile.mineDensity > 0)
        );
        const drawWater = p.palette.hasLiquid && !p.palette.isNoSurface && p.params.seaLevel > 0.001;
        const enc = g.ctx.device.createCommandEncoder();
        const needsFullRebake = bakeKey !== g.lastBakeKey;
        if (needsFullRebake) {
          g.lastBakeKey = bakeKey;
          s.prevRingSnaps = null;
          s.analyticProbeH = null;
          s.lastProbeReqE = NaN;
        }

        const clipUpdate = updateClipmapRings(
          s.frame.camOffsetEastM,
          s.frame.camOffsetNorthM,
          maxElevM,
          s.prevRingSnaps,
          needsFullRebake
        );
        // Only run the initial 1-thread analytic probe before the widened 25×25 Ring 0 window arrives
        const shouldProbe =
          !g.probeReadInFlight &&
          !s.centerHeights &&
          (needsFullRebake || !Number.isFinite(s.lastProbeReqE));

        let shouldMapCenter = false;
        let centerCopySnapE = 0;
        let centerCopySnapN = 0;
        let shouldMapProbe = false;
        const propMovedM = Number.isFinite(s.lastPropScatterE)
          ? Math.hypot(clipUpdate.rings[0].snapEastM - s.lastPropScatterE, clipUpdate.rings[0].snapNorthM - s.lastPropScatterN)
          : Infinity;
        const propsNeedScatter = Boolean(
          g.propRes &&
            g.propState &&
            (needsFullRebake ||
              settlementChanged ||
              !Number.isFinite(s.lastPropScatterE) ||
              propMovedM >= 64.0 ||
              Math.abs(gfx.propDensity - s.lastPropDensity) > 0.001)
        );
        if (clipUpdate.anyDirty || shouldProbe) {
          const bf = g.bakeF32;
          const bu = g.bakeU32;
          const bi = g.bakeI32;
          bu.set(g.paramsStaging.u32, 0); // bytes 0..63
          bf[16] = s.frame.anchorDir[0]; bf[17] = s.frame.anchorDir[1]; bf[18] = s.frame.anchorDir[2]; bf[19] = p.resolvedRadiusM;
          bf[20] = s.frame.east[0]; bf[21] = s.frame.east[1]; bf[22] = s.frame.east[2]; bf[23] = CLIPMAP_BAKE_STRIDE;
          bf[24] = s.frame.north[0]; bf[25] = s.frame.north[1]; bf[26] = s.frame.north[2]; bf[27] = p.palette.freezingPointK;
          bf[28] = p.palette.hasLiquid ? 1.0 : 0.0;
          bf[29] = p.palette.isNoSurface ? 1.0 : 0.0;
          bf[30] = p.pressureBar;
          bf[31] = p.palette.isMolten ? 1.0 : 0.0;
          bi[32] = cellOrigin.cell[0]; bi[33] = cellOrigin.cell[1]; bi[34] = cellOrigin.cell[2]; bi[35] = 0;
          bf[36] = cellOrigin.frac[0]; bf[37] = cellOrigin.frac[1]; bf[38] = cellOrigin.frac[2]; bf[39] = 0;
          bf[40] = s.frame.camOffsetEastM; bf[41] = s.frame.camOffsetNorthM;
          bf[42] = !clipUpdate.anyDirty && shouldProbe ? 1.0 : 0.0;
          bf[43] = 0;
          const clim = g.climateSim.ensurePlanetClimate(p.params, customHeightmapTex);
          bu[44] = clim.baseLayer >>> 0;
          bu[45] = clim.active ? 1 : 0;
          bu[46] = customHeightmapTex ? 1 : 0;
          const padCount = p.flattenPads ? Math.min(64, p.flattenPads.length) : 0;
          bu[47] = padCount;
          bf.fill(0, 48, 560);
          for (let i = 0; i < padCount; i++) {
            const fp = p.flattenPads![i];
            const o = 48 + i * 4;
            bf[o + 0] = fp.dir[0];
            bf[o + 1] = fp.dir[1];
            bf[o + 2] = fp.dir[2];
            bf[o + 3] = fp.radiusRad;
            const mo = 304 + i * 4;
            const mCode = fp.mode === 'raise' ? 1 : fp.mode === 'lower' ? 2 : fp.mode === 'level' ? 3 : 0;
            bf[mo + 0] = mCode;
            bf[mo + 1] = fp.targetHeightM ?? (mCode === 1 || mCode === 2 ? 35 : 0);
            bf[mo + 2] = 0;
            bf[mo + 3] = 0;
          }
          g.ctx.device.queue.writeBuffer(g.bakeBuf, 0, g.bakeStaging);
        }

        let activeBakeBG = g.bakeBG;
        if (customHeightmapTex) {
          let cached = g.customBakeBGs.get(customHeightmapTex);
          if (!cached) {
            cached = g.ctx.device.createBindGroup({
              layout: g.res.bakePipeline.getBindGroupLayout(0),
              entries: [
                { binding: 0, resource: { buffer: g.bakeBuf } },
                { binding: 1, resource: { buffer: g.ringMetaBuf } },
                { binding: 2, resource: { buffer: g.bakedSamplesBuf } },
                { binding: 3, resource: { buffer: g.centerHeightsGpuBuf } },
                { binding: 4, resource: { buffer: g.bakedLandformsBuf } },
                { binding: 6, resource: { buffer: g.bakedTapHeightsBuf } },
                { binding: 7, resource: { buffer: g.groundProbeGpuBuf } },
                { binding: 8, resource: g.climateSim.climateCacheView },
                { binding: 9, resource: g.climateSim.linearSampler },
                { binding: 10, resource: customHeightmapTex.createView() },
                { binding: 11, resource: g.customHeightmapSamp },
              ],
            });
            g.customBakeBGs.set(customHeightmapTex, cached);
          }
          activeBakeBG = cached;
        }

        if (clipUpdate.anyDirty) {
          s.prevRingSnaps = clipUpdate.snaps;
          s.ring0OriginE = clipUpdate.rings[0].snapEastM;
          s.ring0OriginN = clipUpdate.rings[0].snapNorthM;
          packClipmapRingMeta(clipUpdate.rings, g.ringMetaF32, g.ringMetaU32);
          g.ctx.device.queue.writeBuffer(g.ringMetaBuf, 0, g.ringMetaStaging);

          const wg = Math.ceil(CLIPMAP_BAKE_STRIDE / 8); // 9
          // Pass 1: 1-tap-per-thread across dirty clipmap rings (12 rings × 5 taps, +1 probe slice if needed)
          const cPass1 = enc.beginComputePass();
          cPass1.setPipeline(g.res.bakePipeline);
          cPass1.setBindGroup(0, activeBakeBG);
          cPass1.dispatchWorkgroups(wg, wg, CLIPMAP_RING_COUNT * 5 + (shouldProbe ? 1 : 0));
          cPass1.end();
          if (shouldProbe) {
            s.lastProbeReqE = s.frame.camOffsetEastM;
            s.lastProbeReqN = s.frame.camOffsetNorthM;
            enc.copyBufferToBuffer(g.groundProbeGpuBuf, 0, g.groundProbeReadBuf, 0, 16);
            shouldMapProbe = true;
            g.probeReadInFlight = true;
          }

          // Pass 2: Central-difference normal assembly across dirty rings
          const cPass2 = enc.beginComputePass();
          cPass2.setPipeline(g.res.bakeNormalsPipeline);
          cPass2.setBindGroup(0, g.bakeNormalsBG);
          cPass2.dispatchWorkgroups(wg, wg, CLIPMAP_RING_COUNT);
          cPass2.end();

          const centerDistFromOrigin = Math.hypot(
            clipUpdate.rings[0].snapEastM - s.centerHeightsOriginE,
            clipUpdate.rings[0].snapNorthM - s.centerHeightsOriginN
          );
          const wantCenterRead =
            needsFullRebake || !s.centerHeights || centerDistFromOrigin >= 12.0 || g.centerReadPending;
          if (wantCenterRead) {
            if (!g.centerReadInFlight) {
              centerCopySnapE = clipUpdate.rings[0].snapEastM;
              centerCopySnapN = clipUpdate.rings[0].snapNorthM;
              enc.copyBufferToBuffer(g.centerHeightsGpuBuf, 0, g.centerHeightsReadBuf, 0, 2560);
              shouldMapCenter = true;
              g.centerReadInFlight = true;
              g.centerReadPending = false;
            } else if (centerDistFromOrigin >= 12.0) {
              g.centerReadPending = true;
            }
          }
        } else if (shouldProbe) {
          s.lastProbeReqE = s.frame.camOffsetEastM;
          s.lastProbeReqN = s.frame.camOffsetNorthM;
          const pPass = enc.beginComputePass();
          pPass.setPipeline(g.res.bakePipeline);
          pPass.setBindGroup(0, activeBakeBG);
          pPass.dispatchWorkgroups(1, 1, 1);
          pPass.end();
          enc.copyBufferToBuffer(g.groundProbeGpuBuf, 0, g.groundProbeReadBuf, 0, 16);
          shouldMapProbe = true;
          g.probeReadInFlight = true;
        }

        // Pass 3: Decoupled GPU-driven prop scatter (re-runs every 64 m walked or on density change, keeping cityFootprintGrid synced)
        if (propsNeedScatter && g.propRes && g.propState) {
          dispatchPropPlacement(g.ctx.device, enc, g.propRes, g.propState, {
            drawTrees,
            drawRocks,
            drawIcebergs,
            drawMarineFlora,
            drawCities,
            treesDirty: true,
            rocksDirty: true,
          });
          s.lastPropScatterE = clipUpdate.rings[0].snapEastM;
          s.lastPropScatterN = clipUpdate.rings[0].snapNorthM;
          s.lastPropDensity = gfx.propDensity;
        }

        const pass = enc.beginRenderPass({
          colorAttachments: [
            {
              view: g.canvasCtx.getCurrentTexture().createView(),
              loadOp: 'clear',
              storeOp: 'store',
              clearValue: { r: 0.012, g: 0.018, b: 0.036, a: 1 },
            },
          ],
          depthStencilAttachment: {
            view: g.depthTex.createView(),
            depthClearValue: 0.0, // Reverse-Z far plane
            depthLoadOp: 'clear',
            depthStoreOp: 'store',
          },
        });

        // Draw Sky Dome (Reverse-Z infinite far plane z = 0.0, depth-compare greater-equal)
        pass.setPipeline(g.res.skyPipeline);
        pass.setBindGroup(0, g.skyBG);
        pass.draw(3);

        // Per-ring conservative relief-scaled frustum culling
        const visibleRings: boolean[] = new Array(CLIPMAP_RING_COUNT);
        for (let L = 0; L < CLIPMAP_RING_COUNT; L++) {
          const r = clipUpdate.rings[L];
          visibleRings[L] = isBoxInsideFrustum(
            [
              r.aabbMin[0] + camState.tileRelCam[0],
              r.aabbMin[1] + camState.tileRelCam[1],
              r.aabbMin[2] + camState.tileRelCam[2],
            ],
            [
              r.aabbMax[0] + camState.tileRelCam[0],
              r.aabbMax[1] + camState.tileRelCam[1],
              r.aabbMax[2] + camState.tileRelCam[2],
            ],
            g.vpMat
          );
        }

        // Draw 12 nested geo-clipmap rings (skip farthest 2 rings in First-Person Low terrainDetail)
        const maxActiveRing =
          isFp && gfx.terrainDetail === 'low' ? CLIPMAP_RING_COUNT - 2 : CLIPMAP_RING_COUNT;
        pass.setPipeline(g.res.terrainPipeline);
        pass.setBindGroup(0, g.terrainBG);
        if (visibleRings[0]) {
          pass.setIndexBuffer(g.res.solidIndexBuf, 'uint32');
          pass.drawIndexed(g.res.solidIndexCount, 1, 0, 0, 0);
        }
        pass.setIndexBuffer(g.res.hollowIndexBuf, 'uint32');
        for (let L = 1; L < maxActiveRing; L++) {
          if (visibleRings[L]) {
            pass.drawIndexed(g.res.hollowIndexCount, 1, 0, 0, L);
          }
        }

        // Draw GPU-driven rocks, fractured icebergs (before water!), and 3-tier LOD biome trees
        if (g.propRes && g.propState) {
          encodePropDraws(pass, g.propRes, g.propState, {
            drawTrees,
            drawRocks,
            drawIcebergs,
            drawMarineFlora,
            drawCities,
          });
        }

        // Draw translucent 3D liquid water layer over nested clipmap rings (surface indices only — zero skirts)
        if (drawWater) {
          pass.setPipeline(g.res.waterPipeline);
          pass.setBindGroup(0, g.waterBG);
          if (visibleRings[0]) {
            pass.setIndexBuffer(g.res.solidIndexBuf, 'uint32');
            pass.drawIndexed(g.res.solidSurfaceIndexCount, 1, 0, 0, 0);
          }
          pass.setIndexBuffer(g.res.hollowIndexBuf, 'uint32');
          for (let L = 1; L < CLIPMAP_RING_COUNT; L++) {
            if (visibleRings[L]) {
              pass.drawIndexed(g.res.hollowSurfaceIndexCount, 1, 0, 0, L);
            }
          }
        }

        // Translucent geodesic dome shells composited over terrain, buildings, and floating decks
        if (g.propRes && g.propState) {
          encodeCityDomeDraws(pass, g.propRes, g.propState, drawCities);
        }

        pass.end();
        g.ctx.device.queue.submit([enc.finish()]);

        if (shouldMapCenter) {
          const snapE = centerCopySnapE;
          const snapN = centerCopySnapN;
          g.centerHeightsReadBuf
            .mapAsync(GPUMapMode.READ)
            .then(() => {
              if (g.destroyed) return;
              const copy = new Float32Array(g.centerHeightsReadBuf.getMappedRange(0, 625 * 4).slice(0));
              g.centerHeightsReadBuf.unmap();
              // Atomic swap of height grid AND its exact origin prevents sawtooth jumps on Ring 0 snap
              stateRef.current.centerHeights = copy;
              stateRef.current.centerHeightsOriginE = snapE;
              stateRef.current.centerHeightsOriginN = snapN;
              stateRef.current.groundHeightM = sampleCenterHeightBilinear(
                copy,
                g.res.centerGridCoords,
                stateRef.current.frame.camOffsetEastM - snapE,
                stateRef.current.frame.camOffsetNorthM - snapN
              );
              emitLiveGroundTelemetry(true);
              g.centerReadInFlight = false;
            })
            .catch(() => {
              if (!g.destroyed) g.centerReadInFlight = false;
            });
        }
        if (shouldMapProbe) {
          const reqE = s.lastProbeReqE;
          const reqN = s.lastProbeReqN;
          g.groundProbeReadBuf
            .mapAsync(GPUMapMode.READ)
            .then(() => {
              if (g.destroyed) return;
              const out = new Float32Array(g.groundProbeReadBuf.getMappedRange(0, 16).slice(0));
              g.groundProbeReadBuf.unmap();
              stateRef.current.analyticProbeH = out[3];
              stateRef.current.analyticProbeE = reqE;
              stateRef.current.analyticProbeN = reqN;
              g.probeReadInFlight = false;
            })
            .catch(() => {
              if (!g.destroyed) g.probeReadInFlight = false;
            });
        }
      };

      rafId = requestAnimationFrame(frameTick);
      return () => {
        cancelAnimationFrame(rafId);
        window.removeEventListener('keydown', onKeyDown);
        window.removeEventListener('keyup', onKeyUp);
        window.removeEventListener('blur', onWindowBlur);
      };
    }, [gpuReady, active]);

    // Non-passive native wheel listener so scrolling zooms instead of scrolling the window
    useEffect(() => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const onNativeWheel = (e: WheelEvent) => {
        e.preventDefault();
        e.stopPropagation();
        const s = stateRef.current;
        const p = latestPropsRef.current;
        const normalized =
          e.deltaMode === 1 ? e.deltaY * 24 : e.deltaMode === 2 ? e.deltaY * 240 : e.deltaY;
        const dy = clamp(normalized, -300, 300);
        if (p.cameraMode === 'overview') {
          const wb = computeTerrainReliefBounds(
            p.params.maxElevationMeters ?? DEFAULT_MAX_ELEVATION_METERS,
            DEFAULT_PATCH_OUTER_SPAN_M,
            p.pressureBar
          );
          s.orbitDistM = clamp(s.orbitDistM * Math.exp(dy * 0.0014), 120, wb.maxOrbitDistM);
        } else {
          s.fpFovDeg = clamp(s.fpFovDeg * Math.exp(dy * 0.001), 22, 72);
        }
      };
      canvas.addEventListener('wheel', onNativeWheel, { passive: false });
      return () => canvas.removeEventListener('wheel', onNativeWheel);
    }, []);

    const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
      if (latestPropsRef.current.disableLeftDrag && e.button === 0 && !e.shiftKey) {
        return;
      }
      e.currentTarget.setPointerCapture(e.pointerId);
      const s = stateRef.current;
      s.dragging = true;
      s.rightDrag = e.button === 2 || (e.button === 0 && e.shiftKey);
      s.lastPtrX = e.clientX;
      s.lastPtrY = e.clientY;
    };

    const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
      const s = stateRef.current;
      if (!s.dragging) return;
      const dx = e.clientX - s.lastPtrX;
      const dy = e.clientY - s.lastPtrY;
      s.lastPtrX = e.clientX;
      s.lastPtrY = e.clientY;

      const p = latestPropsRef.current;
      if (p.cameraMode === 'overview') {
        if (s.rightDrag) {
          const panScale = Math.max(8, s.orbitDistM * 0.0014);
          const cy = Math.cos(s.orbitYaw);
          const sy = Math.sin(s.orbitYaw);
          const dEast = (-dx * cy + dy * sy) * panScale;
          const dNorth = (dx * sy + dy * cy) * panScale;
          const next = advanceAndRecenterTangentFrame(
            s.frame,
            dEast,
            dNorth,
            p.resolvedRadiusM,
            CLIPMAP_REANCHOR_THRESHOLD_M
          );
          s.frame = next.frame;
          if (next.recentered) {
            s.prevRingSnaps = null;
            s.analyticProbeH = null;
            s.lastProbeReqE = NaN;
            sampleGroundHeight(false);
          }
        } else {
          s.orbitYaw += dx * 0.0065;
          const minPitch = s.overviewDiveM > 1.0 ? -0.42 : 0.16;
          s.orbitPitch = clamp(s.orbitPitch + dy * 0.0055, minPitch, 1.42);
        }
      } else {
        const sens = getGraphicsSettings().mouseSensitivity;
        s.fpYaw += dx * 0.0045 * sens;
        s.fpPitch = clamp(s.fpPitch - dy * 0.0045 * sens, -1.36, 1.36);
      }
    };

    const handlePointerUp = () => {
      const s = stateRef.current;
      if (!s.dragging) return;
      s.dragging = false;
      const p = latestPropsRef.current;
      const ll = tangentFrameToLatLonDeg(s.frame, p.resolvedRadiusM);
      s.lastInitLat = ll.lat;
      s.lastInitLon = ll.lon;
      p.onCoordsChange?.({ lat: +ll.lat.toFixed(2), lon: +ll.lon.toFixed(2) });
      sampleGroundHeight(false);
    };

    return (
      <canvas
        ref={canvasRef}
        className={
          className
            ? `touch-none overscroll-none cursor-grab active:cursor-grabbing ${className}`
            : 'w-full h-full block touch-none overscroll-none cursor-grab active:cursor-grabbing'
        }
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onContextMenu={(e) => e.preventDefault()}
      />
    );
  }
);

TerrainViewportCanvas.displayName = 'TerrainViewportCanvas';
