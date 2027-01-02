/**
 * Zook Astro — Stage 3 Unified WebGPU `RGBA16F` Atlas Canvas (`AtlasPlanetCanvas`)
 *
 * Powers BOTH:
 *   - Telemetry Modal `Surface Live` 3D orbital globe (`mode="globe"`)
 *   - `Surface & Topography` 2D equirectangular map (`mode="map"`)
 *
 * Shares ONE singleton `GPUDevice` and `PlanetTileAtlas` (`getSharedPlanetGpu()`).
 * Switching `displayLayer`, `cloudCoverage`, `overlayFlags`, or rotation updates
 * only a 256-byte uniform buffer (<0.5 ms, zero regeneration, zero recompilation).
 */

import React, { useEffect, useImperativeHandle, useRef, useState } from 'react';
import surfaceWgsl from './planetAtlasSurface.wgsl?raw';
import terrainCityFieldWgsl from './terrainCityField.wgsl?raw';
import type { AlienPhenotypeId, ColonyDesignation } from '../../../data/empireData';
import { getColonyCityLightConfig } from '../../../../components/stargen/rendering/cityLightsTextureGen';
import {
  CITY_POINT_FLOATS,
  MAX_COLONY_CITIES,
  SETTLEMENT_BUFFER_BYTE_LENGTH,
  SETTLEMENT_BUFFER_FLOATS,
  cityPlacementModeToFloat,
  computeEffectiveAgriIntensity,
  computeEffectiveSolarIntensity,
  isSyntheticOrCybernetic,
  packCityPointsStorage,
  packRoadSegmentsStorage,
  resolveColonyCityPlacementMode,
  resolveColonyEconomyProfile,
  type CityPoint,
  type RoadSegment,
} from './planetCityField';
import type { PlanetParams } from './planetParams';
import type { PlanetVisualPalette } from './planetParamsBuilder';
import { getSharedPlanetGpu, type SharedPlanetGpuContext } from './sharedPlanetGpu';
import { useCustomSurfaceMapsVersion } from './customSurfaceMapCache';
import {
  computeEffectivePixelRatio,
  textureResolutionToTier,
  useGraphicsSettings,
} from '../../graphicsSettings';

export interface AtlasPlanetCanvasHandle {
  capturePngDataUrl: () => string | null;
  zoomByWheelDelta: (deltaY: number, deltaMode?: number) => void;
}

export interface AtlasPlanetCanvasProps {
  mode: 'globe' | 'map';
  params: PlanetParams;
  palette: PlanetVisualPalette;
  displayLayer?: number;
  cloudCoverage?: number;
  overlayFlags?: number;
  rotYaw?: number;
  rotPitch?: number;
  selectedCoords?: { lat: number; lon: number };
  hasRings?: boolean;
  axialTiltDeg?: number;
  colonyDesignation?: ColonyDesignation;
  colonyPopulation?: number;
  colonyPhenotypeId?: AlienPhenotypeId;
  empireColor?: string;
  citySites?: readonly CityPoint[];
  roadSegments?: readonly RoadSegment[];
  interCityRoadCount?: number;
  planetRadiusM?: number;
  disableGlobalRural?: boolean;
  className?: string;
  onClick?: React.MouseEventHandler<HTMLCanvasElement>;
  onDoubleClick?: React.MouseEventHandler<HTMLCanvasElement>;
  onMouseMove?: React.MouseEventHandler<HTMLCanvasElement>;
  onMouseLeave?: React.MouseEventHandler<HTMLCanvasElement>;
  onReady?: () => void;
}

interface SharedPipelineEntry {
  pipeline: GPURenderPipeline;
  bindGroup: GPUBindGroup;
  uniformBuf: GPUBuffer;
  settlementBuf: GPUBuffer;
  settlementStaging: Float32Array;
  lastCityCount: number;
  lastSettlementKey: {
    hasColony: boolean;
    citySites: readonly CityPoint[] | undefined;
    roadSegments: readonly RoadSegment[] | undefined;
    interCityRoadCount: number;
    planetRadiusM: number;
  } | null;
  // Weak-free single staging buffer updated strictly right before draw
  staging: ArrayBuffer;
  f32: Float32Array;
  u32: Uint32Array;
}

let cachedRenderPipelinePromise: Promise<GPURenderPipeline | null> | null = null;

function getOrCreateSurfaceRenderPipeline(
  ctx: SharedPlanetGpuContext
): Promise<GPURenderPipeline | null> {
  if (cachedRenderPipelinePromise) return cachedRenderPipelinePromise;
  cachedRenderPipelinePromise = (async () => {
    const module = ctx.device.createShaderModule({
      label: 'planetAtlasSurfaceModule',
      code: `${terrainCityFieldWgsl}\n${surfaceWgsl}`,
    });
    const info = await module.getCompilationInfo();
    const errs = info.messages.filter((m) => m.type === 'error');
    if (errs.length > 0) {
      throw new Error(
        `planetAtlasSurface WGSL failed:\n${errs.map((m) => `L${m.lineNum}:${m.linePos} ${m.message}`).join('\n')}`
      );
    }
    return ctx.device.createRenderPipelineAsync({
      label: 'planetAtlasSurfacePipeline',
      layout: 'auto',
      vertex: { module, entryPoint: 'vs_main' },
      fragment: { module, entryPoint: 'fs_main', targets: [{ format: ctx.format }] },
      primitive: { topology: 'triangle-list' },
    });
  })().catch((err) => {
    console.error('[Stage 3] Surface render pipeline compile failed:', err);
    cachedRenderPipelinePromise = null;
    return null;
  });
  return cachedRenderPipelinePromise;
}

function hexToRgb01(hex: string): [number, number, number] {
  const clean = (hex || '#888888').replace('#', '');
  const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean;
  const num = parseInt(full, 16) || 0x888888;
  return [((num >> 16) & 255) / 255, ((num >> 8) & 255) / 255, (num & 255) / 255];
}

function writeColorVec4(f32: Float32Array, wordOffset: number, hex: string): void {
  const [r, g, b] = hexToRgb01(hex);
  f32[wordOffset + 0] = r;
  f32[wordOffset + 1] = g;
  f32[wordOffset + 2] = b;
  f32[wordOffset + 3] = 1.0;
}

export const AtlasPlanetCanvas = React.forwardRef<AtlasPlanetCanvasHandle, AtlasPlanetCanvasProps>(
  (
    {
      mode,
      params,
      palette,
      displayLayer = 0,
      cloudCoverage,
      overlayFlags = 0,
      rotYaw = 0,
      rotPitch = 0,
      selectedCoords = { lat: 0, lon: 0 },
      hasRings = false,
      axialTiltDeg = 0,
      colonyDesignation,
      colonyPopulation,
      colonyPhenotypeId,
      empireColor,
      citySites,
      roadSegments,
      interCityRoadCount = 0,
      planetRadiusM = 637_100,
      disableGlobalRural = false,
      className,
      onClick,
      onDoubleClick,
      onMouseMove,
      onMouseLeave,
      onReady,
    },
    ref
  ) => {
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const gpuRef = useRef<{
      ctx: SharedPlanetGpuContext;
      canvasCtx: GPUCanvasContext;
      entry: SharedPipelineEntry;
    } | null>(null);
    const layersRef = useRef<[number, number, number, number, number, number]>([0, 1, 2, 3, 4, 5]);
    const lastSeedRef = useRef<number | null>(null);
    const zoomRef = useRef<number>(1.0);
    const modeRef = useRef<'map' | 'globe'>(mode);
    modeRef.current = mode;
    const gpuReadyRef = useRef<boolean>(false);
    const [gpuReady, setGpuReady] = useState(false);
    gpuReadyRef.current = gpuReady;
    const gfx = useGraphicsSettings();

    const drawRef = useRef<() => void>(() => {});

    const applyWheelZoom = (deltaY: number, deltaMode = 0) => {
      if (modeRef.current !== 'globe') return;
      const normalized =
        deltaMode === 1 ? deltaY * 24 : deltaMode === 2 ? deltaY * 240 : deltaY;
      const dy = Math.max(-300, Math.min(300, normalized));
      zoomRef.current = Math.max(0.7, Math.min(4.5, zoomRef.current * Math.exp(-dy * 0.0012)));
      if (gpuReadyRef.current) drawRef.current();
    };

    useImperativeHandle(ref, () => ({
      capturePngDataUrl: () => {
        const c = canvasRef.current;
        if (!c) return null;
        drawRef.current();
        try {
          return c.toDataURL('image/png');
        } catch {
          return null;
        }
      },
      zoomByWheelDelta: applyWheelZoom,
    }));

    const customMapsVer = useCustomSurfaceMapsVersion(
      params.customHeightmapUrl ? { heightmapUrl: params.customHeightmapUrl } : null
    );
    const lastCustomVerRef = useRef<number>(customMapsVer);

    drawRef.current = () => {
      const state = gpuRef.current;
      const canvas = canvasRef.current;
      if (!state || !canvas) return;

      const { ctx, canvasCtx, entry } = state;
      const customChanged = Boolean(
        params.customHeightmapUrl && customMapsVer !== lastCustomVerRef.current
      );
      if (lastSeedRef.current !== params.planetSeed || customChanged) {
        const res = ctx.atlas.ensurePlanetRootTiles(params, {
          pin: false,
          force: customChanged,
        });
        layersRef.current = [
          res.layers[0] ?? 0,
          res.layers[1] ?? 0,
          res.layers[2] ?? 0,
          res.layers[3] ?? 0,
          res.layers[4] ?? 0,
          res.layers[5] ?? 0,
        ];
        lastSeedRef.current = params.planetSeed;
        lastCustomVerRef.current = customMapsVer;
        if (!customChanged) zoomRef.current = 1.0;
      }

      const dpr = computeEffectivePixelRatio(gfx, window.devicePixelRatio || 1);
      const rectW = canvas.clientWidth || canvas.width || 360;
      const rectH = canvas.clientHeight || canvas.height || 180;
      const w = Math.max(2, Math.round(rectW * dpr));
      const h = Math.max(2, Math.round(rectH * dpr));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }

      const { f32, u32 } = entry;
      const layers = layersRef.current;

      // 0..15: resolution, rotYaw, rotPitch
      f32[0] = w;
      f32[1] = h;
      f32[2] = rotYaw;
      f32[3] = rotPitch;
      // 16..31: viewMode, displayLayer, overlayFlags (bits 8..9 = texTier), cloudCoverage
      const texTier = textureResolutionToTier(gfx.textureResolution);
      const baseCloud = cloudCoverage ?? palette.defaultCloudCoverage;
      u32[4] = mode === 'map' ? 1 : 0;
      u32[5] = displayLayer >>> 0;
      u32[6] = ((overlayFlags & 0xff) | (texTier << 8)) >>> 0;
      f32[7] = gfx.cloudsQuality === 'off' ? 0 : Math.max(0, Math.min(1, baseCloud));
      // 32..63: layers0, layers1
      u32[8] = layers[0] >>> 0;
      u32[9] = layers[1] >>> 0;
      u32[10] = layers[2] >>> 0;
      u32[11] = layers[3] >>> 0;
      u32[12] = layers[4] >>> 0;
      u32[13] = layers[5] >>> 0;
      if (disableGlobalRural) {
        u32[14] = 0;
        u32[15] = 0;
      } else {
        const ecoProf = resolveColonyEconomyProfile(colonyDesignation, colonyPhenotypeId);
        const isSynth = isSyntheticOrCybernetic(colonyPhenotypeId);
        const ruralMag = isSynth
          ? computeEffectiveSolarIntensity(colonyPopulation, colonyDesignation, colonyPhenotypeId)
          : computeEffectiveAgriIntensity(colonyPopulation, colonyDesignation, colonyPhenotypeId);
        u32[14] = ((isSynth ? 0x80000000 : 0) | (Math.round(ruralMag * 10000) & 0x7fffffff)) >>> 0;
        u32[15] = Math.round(ecoProf.mineDensity * 10000) >>> 0;
      }
      // 64..95: physical thresholds
      f32[16] = params.seaLevel;
      f32[17] = palette.freezingPointK;
      f32[18] = palette.hasTerrestrialFlora ? 1.0 : 0.0;
      f32[19] = palette.hasLiquid ? 1.0 : 0.0;
      f32[20] = palette.isMolten ? 1.0 : 0.0;
      f32[21] = palette.isNoSurface ? 1.0 : 0.0;
      f32[22] = palette.atmosphereOpacity;
      f32[23] = mode === 'globe' ? zoomRef.current : 1.0;
      // 96..111: selectedLatLon, hasRings, axialTiltRad
      f32[24] = (selectedCoords.lat * Math.PI) / 180;
      f32[25] = (selectedCoords.lon * Math.PI) / 180;
      f32[26] = hasRings ? 1.0 : 0.0;
      f32[27] = (axialTiltDeg * Math.PI) / 180;
      // 112..255: palette colors
      writeColorVec4(f32, 28, palette.oceanDeepHex);
      writeColorVec4(f32, 32, palette.oceanShallowHex);
      writeColorVec4(f32, 36, palette.landLowHex);
      writeColorVec4(f32, 40, palette.landHighHex);
      writeColorVec4(f32, 44, palette.floraHex);
      writeColorVec4(f32, 48, palette.iceHex);
      writeColorVec4(f32, 52, palette.cloudHex);
      writeColorVec4(f32, 56, palette.atmoHex);
      writeColorVec4(f32, 60, palette.starColorHex);
      // 272..287: colony city accent color, intensity, floatingMode, split 32-bit planetSeed, cityCount
      const hasColonyNow = Boolean(colonyDesignation);
      const prevSk = entry.lastSettlementKey;
      const settlementChanged =
        !prevSk ||
        prevSk.hasColony !== hasColonyNow ||
        prevSk.citySites !== citySites ||
        prevSk.roadSegments !== roadSegments ||
        prevSk.interCityRoadCount !== interCityRoadCount ||
        prevSk.planetRadiusM !== planetRadiusM;
      if (settlementChanged) {
        let packedCityCount = 0;
        let packedRoadCount = 0;
        if (hasColonyNow) {
          packedCityCount = packCityPointsStorage(citySites, entry.settlementStaging, 0);
          packedRoadCount = packRoadSegmentsStorage(
            roadSegments,
            interCityRoadCount,
            planetRadiusM,
            entry.settlementStaging,
            MAX_COLONY_CITIES * CITY_POINT_FLOATS
          );
        } else {
          entry.settlementStaging.fill(0, 0, MAX_COLONY_CITIES * CITY_POINT_FLOATS + 8);
        }
        entry.lastCityCount = packedCityCount;
        entry.lastSettlementKey = {
          hasColony: hasColonyNow,
          citySites,
          roadSegments,
          interCityRoadCount,
          planetRadiusM,
        };
        const uploadBytes = (MAX_COLONY_CITIES * CITY_POINT_FLOATS + (1 + packedRoadCount) * 8) * 4;
        ctx.device.queue.writeBuffer(
          entry.settlementBuf,
          0,
          entry.settlementStaging.buffer,
          entry.settlementStaging.byteOffset,
          Math.min(entry.settlementStaging.byteLength, uploadBytes)
        );
      }
      if (colonyDesignation) {
        const cfg = getColonyCityLightConfig(colonyDesignation, empireColor);
        f32[64] = cfg.rgb[0];
        f32[65] = cfg.rgb[1];
        f32[66] = cfg.rgb[2];
        f32[67] = cfg.intensity;
        f32[68] = cityPlacementModeToFloat(resolveColonyCityPlacementMode(params, palette));
        f32[69] = params.planetSeed & 0xffff;
        f32[70] = (params.planetSeed >>> 16) & 0xffff;
        f32[71] = entry.lastCityCount;
      } else {
        f32.fill(0, 64, 72);
      }
      // 288..303: solved climate wind/current overlay metadata
      const clim = ctx.atlas.climateSim.ensurePlanetClimate(params);
      u32[72] = clim.baseLayer >>> 0;
      u32[73] = clim.active ? 1 : 0;
      u32[74] = 0;
      u32[75] = 0;

      ctx.device.queue.writeBuffer(entry.uniformBuf, 0, entry.staging);

      const enc = ctx.device.createCommandEncoder();
      const pass = enc.beginRenderPass({
        colorAttachments: [
          {
            view: canvasCtx.getCurrentTexture().createView(),
            loadOp: 'clear',
            storeOp: 'store',
            clearValue: { r: 0.02, g: 0.032, b: 0.064, a: 1 },
          },
        ],
      });
      pass.setPipeline(entry.pipeline);
      pass.setBindGroup(0, entry.bindGroup);
      pass.draw(3);
      pass.end();
      ctx.device.queue.submit([enc.finish()]);
    };

    useEffect(() => {
      let cancelled = false;
      const canvas = canvasRef.current;
      if (!canvas) return;

      (async () => {
        const ctx = await getSharedPlanetGpu();
        if (!ctx || cancelled) return;
        const pipeline = await getOrCreateSurfaceRenderPipeline(ctx);
        if (!pipeline || cancelled) return;

        const canvasCtx = canvas.getContext('webgpu');
        if (!canvasCtx) return;
        canvasCtx.configure({
          device: ctx.device,
          format: ctx.format,
          alphaMode: 'opaque',
        });

        const uniformBuf = ctx.device.createBuffer({
          size: 304,
          usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
        });
        const settlementBuf = ctx.device.createBuffer({
          label: 'atlasSettlementBuf',
          size: SETTLEMENT_BUFFER_BYTE_LENGTH,
          usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
        });
        const bindGroup = ctx.device.createBindGroup({
          layout: pipeline.getBindGroupLayout(0),
          entries: [
            { binding: 0, resource: { buffer: uniformBuf } },
            { binding: 1, resource: ctx.atlas.sampleView },
            { binding: 2, resource: ctx.atlas.linearSampler },
            { binding: 3, resource: { buffer: settlementBuf } },
            { binding: 4, resource: ctx.atlas.climateSim.windCacheView },
            { binding: 5, resource: ctx.atlas.climateSim.linearSampler },
          ],
        });
        const staging = new ArrayBuffer(304);
        const settlementStaging = new Float32Array(SETTLEMENT_BUFFER_FLOATS);

        gpuRef.current = {
          ctx,
          canvasCtx,
          entry: {
            pipeline,
            bindGroup,
            uniformBuf,
            settlementBuf,
            settlementStaging,
            lastCityCount: 0,
            lastSettlementKey: null,
            staging,
            f32: new Float32Array(staging),
            u32: new Uint32Array(staging),
          },
        };
        setGpuReady(true);
        onReady?.();
        drawRef.current();
      })();

      return () => {
        cancelled = true;
        const state = gpuRef.current;
        gpuRef.current = null;
        state?.entry.uniformBuf.destroy();
        state?.entry.settlementBuf.destroy();
      };
    }, []);

    // Instant <0.5 ms uniform-only redraw on any prop switch
    useEffect(() => {
      if (gpuReady) drawRef.current();
    }, [
      gpuReady,
      mode,
      params,
      palette,
      displayLayer,
      cloudCoverage,
      overlayFlags,
      rotYaw,
      rotPitch,
      selectedCoords.lat,
      selectedCoords.lon,
      hasRings,
      axialTiltDeg,
      colonyDesignation,
      colonyPopulation,
      colonyPhenotypeId,
      empireColor,
      citySites,
      roadSegments,
      interCityRoadCount,
      planetRadiusM,
      disableGlobalRural,
      gfx.resolutionScale,
      gfx.textureResolution,
      gfx.cloudsQuality,
    ]);

    // Reset globe zoom when switching between map & globe modes
    useEffect(() => {
      zoomRef.current = 1.0;
    }, [mode]);

    // Non-passive wheel zoom so scrolling inside the 3D globe zooms instead of scrolling the page
    useEffect(() => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const onNativeWheel = (e: WheelEvent) => {
        e.preventDefault();
        e.stopPropagation();
        applyWheelZoom(e.deltaY, e.deltaMode);
      };
      canvas.addEventListener('wheel', onNativeWheel, { passive: false });
      return () => canvas.removeEventListener('wheel', onNativeWheel);
    }, []);

    // Resize observer keeps sharp DPR when layout changes
    useEffect(() => {
      const canvas = canvasRef.current;
      if (!canvas || typeof ResizeObserver === 'undefined') return;
      const ro = new ResizeObserver(() => {
        if (gpuReady) drawRef.current();
      });
      ro.observe(canvas);
      return () => ro.disconnect();
    }, [gpuReady]);

    return (
      <canvas
        ref={canvasRef}
        className={className ? `overscroll-none ${className}` : 'overscroll-none'}
        onClick={onClick}
        onDoubleClick={onDoubleClick}
        onMouseMove={onMouseMove}
        onMouseLeave={onMouseLeave}
      />
    );
  }
);

AtlasPlanetCanvas.displayName = 'AtlasPlanetCanvas';
