/**
 * Zook Astro — Modular State, Telemetry & Input Helpers for TerrainViewportCanvas
 *
 * Extracted from `TerrainViewportCanvas.tsx` to keep every file well under 500 lines.
 * Pure helpers only (zero React hooks); shader compile helper wraps WebGPU `getCompilationInfo`.
 */

import type { PlanetaryNebulaData, RealisticPlanetBody } from '../../../../core/data/starSystemData';
import type { RealisticMoon } from '../../../../types/astrophysics';
import type { SurfacePointTelemetry } from '../../../../components/stargen/surface/data/surfaceModelData';
import type { AlienPhenotypeId, ColonyDesignation } from '../../../data/empireData';
import { applyCityBiomeToTelemetry, type CityPoint, type RoadSegment } from './planetCityField';
import type { PlanetParams } from './planetParams';
import type { PlanetVisualPalette } from './planetParamsBuilder';
import {
  advanceAndRecenterTangentFrame,
  applySdfWallPushOut,
  createTangentFrameFromLatLon,
  stepDampedVelocity,
  tangentFrameToLatLonDeg,
  type TangentFrame,
  type TerrainCameraMode,
} from './terrainFloatingOrigin';
import { SDF_REANCHOR_THRESHOLD_M } from './terrainSdfAccel';
import { clampNum } from './terrainUniformPack';

export interface TerrainViewportState {
  frame: TangentFrame;
  groundHeightM: number;
  smoothSurfaceFloorM: number;
  smoothFloorInitialized: boolean;
  lastCameraMode: TerrainCameraMode;
  lastDivingActive: boolean;
  /** 5×5 SDF floor patch (2m spacing, [-4..+4]) relative to probe origin */
  sdfFloorPatch25: Float32Array | null;
  sdfProbeOriginE: number;
  sdfProbeOriginN: number;
  sdfCeilingAltM: number;
  sdfCamDistM: number;
  sdfCaveMask: number;
  sdfWallNormal: [number, number, number];
  sdfPushOutM: number;
  lastProbeReqE: number;
  lastProbeReqN: number;
  prevRingSnaps: Array<[number, number]> | null;
  velEastMps: number;
  velNorthMps: number;
  smoothDt: number;
  lastPropScatterE: number;
  lastPropScatterN: number;
  lastPropDensity: number;
  lastEmittedLat: number;
  lastEmittedLon: number;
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
  lastRawSample: {
    elevation: number;
    temperatureK: number;
    moisture: number;
    cloudDensity: number;
  } | null;
  lastReportedElevM: number;
  lastElevEmitMs: number;
}

export function createInitialTerrainViewportState(
  lat: number,
  lon: number,
  planetSeed: number,
  cameraMode: TerrainCameraMode
): TerrainViewportState {
  return {
    frame: createTangentFrameFromLatLon(lat, lon),
    groundHeightM: 0,
    smoothSurfaceFloorM: 0,
    smoothFloorInitialized: false,
    lastCameraMode: cameraMode,
    lastDivingActive: false,
    sdfFloorPatch25: null,
    sdfProbeOriginE: 0,
    sdfProbeOriginN: 0,
    sdfCeilingAltM: 1e6,
    sdfCamDistM: 1e6,
    sdfCaveMask: 0,
    sdfWallNormal: [0, 1, 0],
    sdfPushOutM: 0,
    lastProbeReqE: NaN,
    lastProbeReqN: NaN,
    prevRingSnaps: null,
    velEastMps: 0,
    velNorthMps: 0,
    smoothDt: 0,
    lastPropScatterE: NaN,
    lastPropScatterN: NaN,
    lastPropDensity: -1,
    lastEmittedLat: NaN,
    lastEmittedLon: NaN,
    lastMovingCoordsFlush: false,
    lastSampleQueryMs: 0,
    orbitYaw: 0.65,
    orbitPitch: 0.56,
    orbitDistM: 7500,
    fpYaw: 0.0,
    fpPitch: -0.05,
    fpFovDeg: 52,
    fpDiveDepthM: 0,
    overviewDiveM: 0,
    lastSeed: planetSeed,
    lastInitLat: lat,
    lastInitLon: lon,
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
  };
}

export function resetStateForReanchor(s: TerrainViewportState, resetProbeOrigin = true): void {
  s.prevRingSnaps = null;
  s.sdfFloorPatch25 = null;
  s.smoothFloorInitialized = false;
  s.lastPropScatterE = NaN;
  s.lastPropScatterN = NaN;
  s.lastProbeReqE = NaN;
  s.lastProbeReqN = NaN;
  s.sdfCeilingAltM = 1e6;
  s.sdfCamDistM = 1e6;
  s.sdfCaveMask = 0;
  s.sdfPushOutM = 0;
  if (resetProbeOrigin) {
    s.sdfProbeOriginE = 0;
    s.sdfProbeOriginN = 0;
  }
}

/**
 * Cancellation-free exact camera radial altitude above sphere datum `R`
 * matching `computeExactSphereAltAndDir` in `terrainSdfField.wgsl`.
 */
export function computeCamAltExactM(
  tileRelCam: readonly [number, number, number],
  planetRadiusM: number
): number {
  const R = Math.max(planetRadiusM, 1000.0);
  const dx = -tileRelCam[0];
  const dy = -tileRelCam[1];
  const dn = tileRelCam[2];
  const rHorizSq = dx * dx + dn * dn;
  const rSum = Math.sqrt((R + dy) * (R + dy) + rHorizSq) + R;
  return (rHorizSq + dy * (2.0 * R + dy)) / Math.max(rSum, 1.0);
}

/** Computes local tangent-frame horizontal/vertical movement step from keyboard state. */
export function readMovementInput(keys: ReadonlySet<string>): {
  moveFwd: number;
  moveRight: number;
  moveVert: number;
  sprint: boolean;
} {
  let moveFwd = 0;
  let moveRight = 0;
  let moveVert = 0;
  if (keys.has('KeyW') || keys.has('ArrowUp')) moveFwd += 1;
  if (keys.has('KeyS') || keys.has('ArrowDown')) moveFwd -= 1;
  if (keys.has('KeyD') || keys.has('ArrowRight')) moveRight += 1;
  if (keys.has('KeyA') || keys.has('ArrowLeft')) moveRight -= 1;
  if (keys.has('KeyE') || keys.has('Space')) moveVert += 1;
  if (keys.has('KeyQ') || keys.has('KeyC') || keys.has('ControlLeft')) moveVert -= 1;
  const sprint = keys.has('ShiftLeft') || keys.has('ShiftRight');
  return { moveFwd, moveRight, moveVert, sprint };
}

/**
 * Steps keyboard movement, liquid dive/swim depth, damped First-Person velocity,
 * 3D SDF wall push-out collision, floating-origin recentering, and throttled
 * coordinate/telemetry callbacks.
 */
export function stepViewportMovement(
  s: TerrainViewportState,
  p: TerrainLatestProps,
  dt: number,
  now: number,
  hasOcean: boolean,
  walkSpeedScale: number,
  sampleGroundHeight: (force?: boolean) => void
): void {
  const { moveFwd, moveRight, moveVert, sprint } = readMovementInput(s.keys);
  const isFp = p.cameraMode === 'first-person';
  const boost = sprint ? (isFp ? 4.5 : 5.0) : 1.0;
  const baseSpeed = p.cameraMode === 'overview'
    ? Math.max(120, s.orbitDistM * 0.65)
    : (p.eyeHeightM <= 3 ? 9.0 : Math.max(14, p.eyeHeightM * 1.4)) * walkSpeedScale;
  const stepM = baseSpeed * boost * dt;

  if (hasOcean) {
    if (isFp) {
      const maxDive = Math.max(0, -s.groundHeightM);
      if (moveVert !== 0 && (s.groundHeightM < -0.5 || s.fpDiveDepthM > 0.01)) {
        s.fpDiveDepthM = clampNum(s.fpDiveDepthM - moveVert * stepM * 0.9, 0, maxDive);
      }
      if (moveFwd !== 0 && s.groundHeightM < -0.5 && (s.fpDiveDepthM > 0.05 || (s.fpPitch < -0.18 && moveFwd > 0))) {
        s.fpDiveDepthM = clampNum(s.fpDiveDepthM - Math.sin(s.fpPitch) * moveFwd * stepM * 0.85, 0, maxDive);
      }
    } else if (moveVert !== 0) {
      s.overviewDiveM = clampNum(s.overviewDiveM - moveVert * stepM * 0.45, 0, Math.max(0, -s.groundHeightM - 15));
    }
  } else {
    s.fpDiveDepthM = 0;
    s.overviewDiveM = 0;
  }

  let targetVelE = 0, targetVelN = 0;
  if (moveFwd !== 0 || moveRight !== 0) {
    const yaw = p.cameraMode === 'overview' ? s.orbitYaw : s.fpYaw;
    const len = Math.hypot(moveFwd, moveRight) || 1;
    const spd = baseSpeed * boost;
    targetVelE = ((Math.sin(yaw) * moveFwd + Math.cos(yaw) * moveRight) / len) * spd;
    targetVelN = ((Math.cos(yaw) * moveFwd - Math.sin(yaw) * moveRight) / len) * spd;
  }
  if (isFp) {
    const [ve, vn] = stepDampedVelocity(s.velEastMps, s.velNorthMps, targetVelE, targetVelN, dt, 12.0);
    const col = applySdfWallPushOut(ve, vn, s.sdfCamDistM, s.sdfWallNormal, s.sdfPushOutM, 0.85);
    s.velEastMps = Math.abs(col.velE) < 0.005 && targetVelE === 0 ? 0 : col.velE;
    s.velNorthMps = Math.abs(col.velN) < 0.005 && targetVelN === 0 ? 0 : col.velN;
    if (col.collided && (Math.abs(col.pushE) > 1e-4 || Math.abs(col.pushN) > 1e-4)) {
      const pushed = advanceAndRecenterTangentFrame(s.frame, col.pushE, col.pushN, p.resolvedRadiusM, SDF_REANCHOR_THRESHOLD_M);
      s.frame = pushed.frame;
      if (pushed.recentered) { resetStateForReanchor(s, true); sampleGroundHeight(false); }
    }
  } else {
    s.velEastMps = targetVelE;
    s.velNorthMps = targetVelN;
  }

  if (Math.hypot(s.velEastMps, s.velNorthMps) > 0.01) {
    const next = advanceAndRecenterTangentFrame(s.frame, s.velEastMps * dt, s.velNorthMps * dt, p.resolvedRadiusM, SDF_REANCHOR_THRESHOLD_M);
    s.frame = next.frame;
    if (next.recentered) { resetStateForReanchor(s, true); sampleGroundHeight(false); }
    s.lastMovingCoordsFlush = true;
    if (now - s.lastReportMs > 600) {
      s.lastReportMs = now;
      const ll = tangentFrameToLatLonDeg(s.frame, p.resolvedRadiusM);
      const rLat = +ll.lat.toFixed(2), rLon = +ll.lon.toFixed(2);
      s.lastInitLat = ll.lat; s.lastInitLon = ll.lon;
      if (rLat !== s.lastEmittedLat || rLon !== s.lastEmittedLon) {
        s.lastEmittedLat = rLat; s.lastEmittedLon = rLon; p.onCoordsChange?.({ lat: rLat, lon: rLon });
      }
      if (now - s.lastSampleQueryMs > 1200 && (!Number.isFinite(s.lastQueryLat) || Math.hypot(ll.lat - s.lastQueryLat, ll.lon - s.lastQueryLon) >= 0.04)) {
        s.lastSampleQueryMs = now; sampleGroundHeight(false);
      }
    }
  } else if (s.lastMovingCoordsFlush) {
    s.lastMovingCoordsFlush = false;
    const ll = tangentFrameToLatLonDeg(s.frame, p.resolvedRadiusM);
    const rLat = +ll.lat.toFixed(2), rLon = +ll.lon.toFixed(2);
    s.lastInitLat = ll.lat; s.lastInitLon = ll.lon;
    if (rLat !== s.lastEmittedLat || rLon !== s.lastEmittedLon) {
      s.lastEmittedLat = rLat; s.lastEmittedLon = rLon; p.onCoordsChange?.({ lat: rLat, lon: rLon });
    }
  }
}

export async function compileShaderOrThrow(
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

export const TERRAIN_MOVEMENT_KEY_CODES = new Set([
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
]);

export interface TerrainLatestProps {
  planet: RealisticPlanetBody;
  moon?: RealisticMoon | null;
  params: PlanetParams;
  palette: PlanetVisualPalette;
  skyZenithHex: string;
  skyHorizonHex: string;
  starAngularDiameterDeg: number;
  cloudCoverage: number;
  cameraMode: TerrainCameraMode;
  eyeHeightM: number;
  timeOfDayDeg: number;
  resolvedRadiusM: number;
  pressureBar: number;
  planetaryNebula: PlanetaryNebulaData | null;
  displayLayer: number;
  colonyDesignation?: ColonyDesignation;
  colonyPopulation?: number;
  colonyPhenotypeId?: AlienPhenotypeId;
  colonyTechLevel?: number;
  colonyIsHivemind?: boolean;
  colonyEmpireSeed?: number;
  empireColor?: string;
  citySites?: readonly CityPoint[];
  roadSegments?: readonly RoadSegment[];
  interCityRoadCount: number;
  onCoordsChange?: (coords: { lat: number; lon: number }) => void;
  onGroundTelemetry?: (telemetry: SurfacePointTelemetry) => void;
  onHeadingChange?: (headingDeg: number) => void;
}

export function computeTerrainBakeKey(
  p: TerrainLatestProps,
  anchorDir: readonly [number, number, number],
  maxElevM: number,
  archStyleId: number,
  techLevel: number,
  mineDensity: number,
  packedCityCount: number
): string {
  const firstCity =
    p.citySites && p.citySites[0]
      ? `${p.citySites[0].lat},${p.citySites[0].lon},${p.citySites[0].hasSpaceport ? 1 : 0},${p.citySites[0].hasOceanPort ? 1 : 0}`
      : '';
  return [
    p.params.planetSeed,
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
    mineDensity.toFixed(2),
    packedCityCount,
    p.roadSegments?.length ?? 0,
    p.interCityRoadCount ?? 0,
    firstCity,
    anchorDir[0].toFixed(7),
    anchorDir[1].toFixed(7),
    anchorDir[2].toFixed(7),
  ].join('|');
}

export function emitGroundTelemetryIfNeeded(
  s: TerrainViewportState,
  p: TerrainLatestProps,
  force = false
): void {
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
}
