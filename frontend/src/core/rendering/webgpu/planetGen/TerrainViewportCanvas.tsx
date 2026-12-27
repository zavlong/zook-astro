/**
 * Zook Astro — Unified WebGPU 3D SDF Terrain, Analytical Water & Volumetric Clouds Canvas
 *
 * Thin React shell over `terrainViewportFrame.ts`, `terrainViewportHelpers.ts`, and
 * `terrainUniformPack.ts`. Switching `cameraMode` updates only camera uniforms —
 * zero remount, zero rebuild, zero shader recompilation.
 */

import React, { useEffect, useImperativeHandle, useRef, useState } from 'react';
import type { PlanetaryNebulaData, RealisticPlanetBody } from '../../../../core/data/starSystemData';
import type { RealisticMoon } from '../../../../types/astrophysics';
import type { SurfacePointTelemetry } from '../../../../components/stargen/surface/data/surfaceModelData';
import type { AlienPhenotypeId, ColonyDesignation } from '../../../data/empireData';
import { applyCityBiomeToTelemetry, type CityPoint, type RoadSegment } from './planetCityField';
import { DEFAULT_MAX_ELEVATION_METERS, type PlanetParams } from './planetParams';
import type { PlanetVisualPalette } from './planetParamsBuilder';
import { getSharedPlanetGpuDevice, queryPlanetPointGpu } from './sharedPlanetGpu';
import { SDF_REANCHOR_THRESHOLD_M } from './terrainSdfAccel';
import {
  DEFAULT_PATCH_OUTER_SPAN_M,
  MIN_COMPRESSED_SURFACE_RADIUS_M,
  type TerrainCameraMode,
  advanceAndRecenterTangentFrame,
  compressSurfaceRadiusM,
  computeTerrainReliefBounds,
  createTangentFrameFromLatLon,
  elevationToGroundMeters,
  tangentFrameToLatLonDeg,
} from './terrainFloatingOrigin';
import { getGraphicsSettings } from '../../graphicsSettings';
import { recordGpuFrame } from '../createWebGPURenderer';
import { clampNum } from './terrainUniformPack';
import {
  TERRAIN_MOVEMENT_KEY_CODES,
  createInitialTerrainViewportState,
  emitGroundTelemetryIfNeeded,
  resetStateForReanchor,
  type TerrainLatestProps,
} from './terrainViewportHelpers';
import {
  attachCloudsToBundle,
  attachPropsToBundle,
  createCanvasGpuBundle,
  destroyCanvasGpuBundle,
  getOrCreateSharedClouds,
  getOrCreateSharedCore,
  getOrCreateSharedProps,
  renderTerrainFrame,
  type CanvasGpuBundle,
} from './terrainViewportFrame';

export interface TerrainViewportCanvasHandle {
  capturePngDataUrl: () => string | null;
  resetCamera: () => void;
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
  onCoordsChange?: (coords: { lat: number; lon: number }) => void;
  onGroundTelemetry?: (telemetry: SurfacePointTelemetry) => void;
  onHeadingChange?: (headingDeg: number) => void;
  active?: boolean;
  className?: string;
}

/** Prewarms WebGPU SDF terrain, prop, and cloud pipelines in the background. */
export function prewarmTerrainResources(): void {
  void getSharedPlanetGpuDevice()
    .then(async (dev) => {
      if (!dev) return;
      await getOrCreateSharedCore(dev);
      void getOrCreateSharedProps(dev);
      void getOrCreateSharedClouds(dev);
    })
    .catch(() => {});
}

export const TerrainViewportCanvas = React.forwardRef<TerrainViewportCanvasHandle, TerrainViewportCanvasProps>(
  (props, ref) => {
    const {
      planet, moon, params, palette, skyZenithHex, skyHorizonHex,
      starAngularDiameterDeg = 0.6, cloudCoverage, initialCoords, cameraMode,
      eyeHeightM = 1.7, timeOfDayDeg = 52, planetRadiusM, pressureBar = 1.0,
      planetaryNebula = null, displayLayer = 0, colonyDesignation, colonyPopulation,
      colonyPhenotypeId, colonyTechLevel, colonyIsHivemind, colonyEmpireSeed,
      empireColor, citySites, roadSegments, interCityRoadCount = 0,
      onCoordsChange, onGroundTelemetry, onHeadingChange, active = true, className,
    } = props;

    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const [gpuReady, setGpuReady] = useState(false);

    const rawRadiusM = moon
      ? (moon.radiusKm || 1737) * 1000
      : Math.max(0.2, planet.radiusEarth || 1.0) * 6_371_000;
    const resolvedRadiusM = Math.max(
      MIN_COMPRESSED_SURFACE_RADIUS_M,
      planetRadiusM ?? compressSurfaceRadiusM(rawRadiusM)
    );

    const stateRef = useRef(
      createInitialTerrainViewportState(initialCoords.lat, initialCoords.lon, params.planetSeed, cameraMode)
    );
    const latestSnapshot: TerrainLatestProps = {
      planet, moon, params, palette, skyZenithHex, skyHorizonHex, starAngularDiameterDeg,
      cloudCoverage, cameraMode, eyeHeightM, timeOfDayDeg, resolvedRadiusM, pressureBar,
      planetaryNebula, displayLayer, colonyDesignation, colonyPopulation, colonyPhenotypeId,
      colonyTechLevel, colonyIsHivemind, colonyEmpireSeed, empireColor, citySites, roadSegments,
      interCityRoadCount, onCoordsChange, onGroundTelemetry, onHeadingChange,
    };
    const latestRef = useRef<TerrainLatestProps>(latestSnapshot);
    latestRef.current = latestSnapshot;
    const gpuRef = useRef<CanvasGpuBundle | null>(null);

    const sampleGroundHeight = (force = false) => {
      const s = stateRef.current;
      const p = latestRef.current;
      if (s.queryInFlight) return;
      const cur = tangentFrameToLatLonDeg(s.frame, p.resolvedRadiusM);
      if (!force && Number.isFinite(s.lastQueryLat) && Math.hypot(cur.lat - s.lastQueryLat, cur.lon - s.lastQueryLon) < 0.0025) {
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
          if (!s.sdfFloorPatch25) {
            s.groundHeightM = elevationToGroundMeters(
              res.raw.elevation, p.params.seaLevel, p.palette.hasLiquid, p.palette.isNoSurface, p.params.maxElevationMeters
            );
            p.onGroundTelemetry?.(
              applyCityBiomeToTelemetry(
                res.telemetry, s.frame.anchorDir, res.raw, p.params, p.palette, p.citySites,
                p.colonyDesignation, undefined, p.colonyPopulation, p.colonyPhenotypeId
              )
            );
          } else {
            emitGroundTelemetryIfNeeded(s, p, true);
          }
        })
        .catch(() => {})
        .finally(() => { s.queryInFlight = false; });
    };

    useImperativeHandle(ref, () => ({
      capturePngDataUrl: () => {
        try { return canvasRef.current?.toDataURL('image/png') ?? null; } catch { return null; }
      },
      resetCamera: () => {
        const s = stateRef.current;
        s.orbitYaw = 0.65; s.orbitPitch = 0.56; s.orbitDistM = 7500;
        s.fpYaw = 0.0; s.fpPitch = -0.05; s.fpFovDeg = 52; s.fpDiveDepthM = 0; s.overviewDiveM = 0;
      },
    }));

    // Re-anchor on world switch or distant coordinate jump
    useEffect(() => {
      const s = stateRef.current;
      const seedChanged = s.lastSeed !== params.planetSeed;
      const coordJump =
        Math.abs(initialCoords.lat - s.lastInitLat) > 0.35 ||
        Math.abs(initialCoords.lon - s.lastInitLon) > 0.35;
      if (seedChanged || coordJump) {
        s.lastSeed = params.planetSeed; s.lastInitLat = initialCoords.lat; s.lastInitLon = initialCoords.lon;
        s.velEastMps = 0; s.velNorthMps = 0; s.fpDiveDepthM = 0; s.overviewDiveM = 0;
        resetStateForReanchor(s, true);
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
        const ctx = await getSharedPlanetGpuDevice();
        if (!ctx || cancelled) return;
        const res = await getOrCreateSharedCore(ctx);
        if (!res || cancelled) return;
        const canvasCtx = canvas.getContext('webgpu');
        if (!canvasCtx) return;
        canvasCtx.configure({ device: ctx.device, format: ctx.format, alphaMode: 'opaque' });
        const bundle = createCanvasGpuBundle(ctx, canvasCtx, res);
        gpuRef.current = bundle;
        setGpuReady(true);
        sampleGroundHeight(true);
        // Compile secondary prop & cloud pipelines AFTER core SDF terrain is ready to avoid cold-load contention
        void getOrCreateSharedProps(ctx).then((propRes) => {
          if (propRes && !cancelled && !bundle.destroyed) attachPropsToBundle(bundle, propRes);
        });
        void getOrCreateSharedClouds(ctx).then((cloudRes) => {
          if (cloudRes && !cancelled && !bundle.destroyed) attachCloudsToBundle(bundle, cloudRes);
        });
      })();

      return () => {
        cancelled = true;
        const g = gpuRef.current;
        gpuRef.current = null;
        if (g) destroyCanvasGpuBundle(g);
      };
    }, []);

    // Animation, input movement & render loop (paused when tab/view is hidden)
    useEffect(() => {
      if (!gpuReady || !active) return;
      let rafId = 0;
      let prevTime = performance.now();

      const onKeyDown = (e: KeyboardEvent) => {
        if (e.key === 'Escape') { stateRef.current.keys.clear(); return; }
        const tag = (e.target as HTMLElement | null)?.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
        if (typeof document !== 'undefined' && document.querySelector('[role="dialog"][aria-modal="true"]')) return;
        if (TERRAIN_MOVEMENT_KEY_CODES.has(e.code)) {
          if (e.code === 'Space') e.preventDefault();
          stateRef.current.keys.add(e.code);
        }
      };
      const onKeyUp = (e: KeyboardEvent) => { stateRef.current.keys.delete(e.code); };
      const onBlur = () => { stateRef.current.keys.clear(); stateRef.current.dragging = false; };
      window.addEventListener('keydown', onKeyDown);
      window.addEventListener('keyup', onKeyUp);
      window.addEventListener('blur', onBlur);

      const frameTick = (now: number) => {
        rafId = requestAnimationFrame(frameTick);
        const g = gpuRef.current;
        const canvas = canvasRef.current;
        if (!g || !canvas) return;
        recordGpuFrame(now);
        const s = stateRef.current;
        const rawDt = Math.min(0.05, Math.max(0.001, (now - prevTime) * 0.001));
        prevTime = now;
        s.smoothDt = s.smoothDt > 0 ? s.smoothDt + (rawDt - s.smoothDt) * 0.35 : rawDt;
        s.timeSec += s.smoothDt;
        renderTerrainFrame(g, canvas, s, latestRef.current, now, s.smoothDt, sampleGroundHeight, () => latestRef.current);
      };

      rafId = requestAnimationFrame(frameTick);
      return () => {
        cancelAnimationFrame(rafId);
        window.removeEventListener('keydown', onKeyDown);
        window.removeEventListener('keyup', onKeyUp);
        window.removeEventListener('blur', onBlur);
      };
    }, [gpuReady, active]);

    // Non-passive wheel listener for smooth zoom / FOV control
    useEffect(() => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const onNativeWheel = (e: WheelEvent) => {
        e.preventDefault();
        e.stopPropagation();
        const s = stateRef.current;
        const p = latestRef.current;
        const dy = clampNum(e.deltaMode === 1 ? e.deltaY * 24 : e.deltaMode === 2 ? e.deltaY * 240 : e.deltaY, -300, 300);
        if (p.cameraMode === 'overview') {
          const wb = computeTerrainReliefBounds(p.params.maxElevationMeters ?? DEFAULT_MAX_ELEVATION_METERS, DEFAULT_PATCH_OUTER_SPAN_M, p.pressureBar);
          s.orbitDistM = clampNum(s.orbitDistM * Math.exp(dy * 0.0014), 120, wb.maxOrbitDistM);
        } else {
          s.fpFovDeg = clampNum(s.fpFovDeg * Math.exp(dy * 0.001), 22, 72);
        }
      };
      canvas.addEventListener('wheel', onNativeWheel, { passive: false });
      return () => canvas.removeEventListener('wheel', onNativeWheel);
    }, []);

    const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
      e.currentTarget.setPointerCapture(e.pointerId);
      const s = stateRef.current;
      s.dragging = true; s.rightDrag = e.button === 2 || e.shiftKey; s.lastPtrX = e.clientX; s.lastPtrY = e.clientY;
    };
    const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
      const s = stateRef.current;
      if (!s.dragging) return;
      const dx = e.clientX - s.lastPtrX;
      const dy = e.clientY - s.lastPtrY;
      s.lastPtrX = e.clientX; s.lastPtrY = e.clientY;
      const p = latestRef.current;
      if (p.cameraMode === 'overview') {
        if (s.rightDrag) {
          const pan = Math.max(8, s.orbitDistM * 0.0014), cy = Math.cos(s.orbitYaw), sy = Math.sin(s.orbitYaw);
          const next = advanceAndRecenterTangentFrame(s.frame, (-dx * cy + dy * sy) * pan, (dx * sy + dy * cy) * pan, p.resolvedRadiusM, SDF_REANCHOR_THRESHOLD_M);
          s.frame = next.frame;
          if (next.recentered) { resetStateForReanchor(s, true); sampleGroundHeight(false); }
        } else {
          s.orbitYaw += dx * 0.0065;
          s.orbitPitch = clampNum(s.orbitPitch + dy * 0.0055, s.overviewDiveM > 1.0 ? -0.42 : 0.16, 1.42);
        }
      } else {
        const sens = getGraphicsSettings().mouseSensitivity;
        s.fpYaw += dx * 0.0045 * sens;
        s.fpPitch = clampNum(s.fpPitch - dy * 0.0045 * sens, -1.36, 1.36);
      }
    };
    const handlePointerUp = () => {
      const s = stateRef.current;
      if (!s.dragging) return;
      s.dragging = false;
      const p = latestRef.current;
      const ll = tangentFrameToLatLonDeg(s.frame, p.resolvedRadiusM);
      s.lastInitLat = ll.lat; s.lastInitLon = ll.lon;
      p.onCoordsChange?.({ lat: +ll.lat.toFixed(2), lon: +ll.lon.toFixed(2) });
      sampleGroundHeight(false);
    };

    return (
      <canvas
        ref={canvasRef}
        className={className ? `touch-none overscroll-none cursor-grab active:cursor-grabbing ${className}` : 'w-full h-full block touch-none overscroll-none cursor-grab active:cursor-grabbing'}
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
