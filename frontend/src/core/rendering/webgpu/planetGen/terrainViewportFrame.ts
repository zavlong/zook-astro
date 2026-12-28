/**
 * Zook Astro — WebGPU Frame Pipeline & Resource Lifecycle for TerrainViewportCanvas
 *
 * Extracted from `TerrainViewportCanvas.tsx` so every module stays strictly <= 500 lines.
 * Owns shared core/prop/cloud pipeline caches, per-canvas GPU bundle lifecycle,
 * and the complete per-frame SDF terrain / analytical water / dome / volumetric cloud pass order.
 */

import samplePlanetWgsl from './samplePlanet.wgsl?raw';
import terrainSkyDomeWgsl from './terrainSkyDome.wgsl?raw';
import {
  FLOATING_CLOUD_DECK_ALT_M,
  FLOATING_OCEAN_DECK_ALT_M,
  SETTLEMENT_BUFFER_BYTE_LENGTH,
  SETTLEMENT_BUFFER_FLOATS,
  cityPlacementModeToFloat,
  resolveColonyCityPlacementMode,
  sampleColonyCitySitesCpu,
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
  createCanvasCloudState,
  createSharedCloudResources,
  destroyCanvasCloudState,
  encodeCloudPasses,
  type CanvasCloudState,
  type SharedCloudResources,
} from './terrainCloudPipeline';
import {
  SDF_PROBE_BYTE_LENGTH,
  computeSdfGlobalShellBoundsM,
  updateSdfAccelRings,
} from './terrainSdfAccel';
import {
  createCanvasTerrainSdfState,
  createSharedTerrainSdfResources,
  destroyCanvasTerrainSdfState,
  encodeCompute,
  encodeOffscreenPass,
  encodeTerrainDraw,
  encodeWaterPass,
  ensureSdfOffscreenTargets,
  writeSdfFrameUniforms,
  type CanvasTerrainSdfState,
  type SharedTerrainSdfResources,
} from './terrainSdfPipeline';
import {
  DEFAULT_MAX_ELEVATION_METERS,
  createPlanetParamsBuffer,
  packPlanetParams,
} from './planetParams';
import type { SharedPlanetGpuDevice } from './sharedPlanetGpu';
import {
  DEFAULT_PATCH_OUTER_SPAN_M,
  buildLookAtMatrix,
  buildReverseZInfinitePerspectiveMatrix,
  clampEyeUnderCeiling,
  computeLocalPressureBar,
  computeLocalSkyOpacity,
  computePlanetCameraState,
  computePlanetCellOrigin,
  computeSunDirLocal,
  computeTerrainReliefBounds,
  invertMat4,
  multiplyMat4,
  parseSdfProbeReadback,
  sampleSdfFloorPatchBilinear,
  stepSmoothGroundFloor,
} from './terrainFloatingOrigin';
import {
  computeEffectivePixelRatio,
  deriveSdfQualityConfig,
  getGraphicsSettings,
} from '../../graphicsSettings';
import {
  SKY_DOME_UNIFORM_BYTE_LENGTH,
  TERRAIN_UNIFORM_BYTE_LENGTH,
  packSkyDomeUniforms,
  packTerrainUniforms,
  syncSettlementStaging,
  type SettlementSyncKey,
} from './terrainUniformPack';
import {
  compileShaderOrThrow,
  computeCamAltExactM,
  computeTerrainBakeKey,
  emitGroundTelemetryIfNeeded,
  resetStateForReanchor,
  stepViewportMovement,
  type TerrainLatestProps,
  type TerrainViewportState,
} from './terrainViewportHelpers';

export interface SharedCoreResources {
  skyPipeline: GPURenderPipeline;
  sdf: SharedTerrainSdfResources;
}

export interface CanvasGpuBundle {
  ctx: SharedPlanetGpuDevice;
  canvasCtx: GPUCanvasContext;
  res: SharedCoreResources;
  sdfState: CanvasTerrainSdfState;
  propRes: SharedPropResources | null;
  propState: CanvasPropState | null;
  cloudRes: SharedCloudResources | null;
  cloudState: CanvasCloudState | null;
  skyBuf: GPUBuffer;
  skyBG: GPUBindGroup;
  terrainBuf: GPUBuffer;
  cityPointsBuf: GPUBuffer;
  cityPointsStaging: Float32Array;
  lastPackedCityCount: number;
  lastSettlementKey: SettlementSyncKey | null;
  depthTex: GPUTexture | null;
  depthTexView: GPUTextureView | null;
  depthW: number;
  depthH: number;
  skyStaging: ArrayBuffer;
  skyF32: Float32Array;
  skyU32: Uint32Array;
  terrainStaging: ArrayBuffer;
  terrainF32: Float32Array;
  terrainU32: Uint32Array;
  terrainI32: Int32Array;
  paramsStaging: ReturnType<typeof createPlanetParamsBuffer>;
  projMat: Float32Array;
  viewMat: Float32Array;
  vpMat: Float32Array;
  invVpMat: Float32Array;
  lastBakeKey: string;
  destroyed: boolean;
}

let cachedCorePromise: Promise<SharedCoreResources | null> | null = null;
let cachedPropPromise: Promise<SharedPropResources | null> | null = null;
let cachedCloudPromise: Promise<SharedCloudResources | null> | null = null;

export function getOrCreateSharedCore(ctx: SharedPlanetGpuDevice): Promise<SharedCoreResources | null> {
  if (cachedCorePromise) return cachedCorePromise;
  cachedCorePromise = (async () => {
    const [skyMod, sdf] = await Promise.all([
      compileShaderOrThrow(ctx.device, 'terrainSkyDomeModule', `${samplePlanetWgsl}\n${terrainSkyDomeWgsl}`),
      createSharedTerrainSdfResources(ctx, compileShaderOrThrow),
    ]);
    const skyPipeline = await ctx.device.createRenderPipelineAsync({
      label: 'terrainSkyDomePipeline',
      layout: 'auto',
      vertex: { module: skyMod, entryPoint: 'vs_main' },
      fragment: { module: skyMod, entryPoint: 'fs_main', targets: [{ format: ctx.format }] },
      primitive: { topology: 'triangle-list', cullMode: 'none' },
      depthStencil: { format: 'depth32float', depthWriteEnabled: false, depthCompare: 'greater-equal' },
    });
    return { skyPipeline, sdf };
  })().catch((err) => {
    console.error('[SDF Terrain] Failed to compile core pipelines:', err);
    cachedCorePromise = null;
    return null;
  });
  return cachedCorePromise;
}

export function getOrCreateSharedProps(ctx: SharedPlanetGpuDevice): Promise<SharedPropResources | null> {
  if (cachedPropPromise) return cachedPropPromise;
  cachedPropPromise = createSharedPropResources(ctx, compileShaderOrThrow).catch((err) => {
    console.error('[SDF Terrain] Failed to compile prop pipelines:', err);
    cachedPropPromise = null;
    return null;
  });
  return cachedPropPromise;
}

export function getOrCreateSharedClouds(ctx: SharedPlanetGpuDevice): Promise<SharedCloudResources | null> {
  if (cachedCloudPromise) return cachedCloudPromise;
  cachedCloudPromise = createSharedCloudResources(ctx, compileShaderOrThrow).catch((err) => {
    console.error('[SDF Terrain] Failed to compile volumetric cloud pipelines:', err);
    cachedCloudPromise = null;
    return null;
  });
  return cachedCloudPromise;
}

export function createCanvasGpuBundle(
  ctx: SharedPlanetGpuDevice,
  canvasCtx: GPUCanvasContext,
  res: SharedCoreResources
): CanvasGpuBundle {
  const skyBuf = ctx.device.createBuffer({
    size: SKY_DOME_UNIFORM_BYTE_LENGTH,
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
  });
  const terrainBuf = ctx.device.createBuffer({
    size: TERRAIN_UNIFORM_BYTE_LENGTH,
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
  });
  const cityPointsBuf = ctx.device.createBuffer({
    label: 'terrainSettlementBuf',
    size: SETTLEMENT_BUFFER_BYTE_LENGTH,
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
  });
  const sdfState = createCanvasTerrainSdfState(ctx.device, ctx.format, res.sdf, terrainBuf, cityPointsBuf);
  const skyBG = ctx.device.createBindGroup({
    layout: res.skyPipeline.getBindGroupLayout(0),
    entries: [{ binding: 0, resource: { buffer: skyBuf } }],
  });
  const skyStaging = new ArrayBuffer(SKY_DOME_UNIFORM_BYTE_LENGTH);
  const terrainStaging = new ArrayBuffer(TERRAIN_UNIFORM_BYTE_LENGTH);
  return {
    ctx, canvasCtx, res, sdfState, propRes: null, propState: null, cloudRes: null, cloudState: null,
    skyBuf, skyBG, terrainBuf, cityPointsBuf,
    cityPointsStaging: new Float32Array(SETTLEMENT_BUFFER_FLOATS),
    lastPackedCityCount: 0, lastSettlementKey: null,
    depthTex: null, depthTexView: null, depthW: 0, depthH: 0,
    skyStaging, skyF32: new Float32Array(skyStaging), skyU32: new Uint32Array(skyStaging),
    terrainStaging, terrainF32: new Float32Array(terrainStaging), terrainU32: new Uint32Array(terrainStaging), terrainI32: new Int32Array(terrainStaging),
    paramsStaging: createPlanetParamsBuffer(),
    projMat: new Float32Array(16), viewMat: new Float32Array(16), vpMat: new Float32Array(16), invVpMat: new Float32Array(16),
    lastBakeKey: '', destroyed: false,
  };
}

export function attachPropsToBundle(bundle: CanvasGpuBundle, propRes: SharedPropResources): void {
  bundle.propRes = propRes;
  bundle.propState = createCanvasPropState(
    bundle.ctx.device, propRes, bundle.terrainBuf,
    bundle.sdfState.sdfRingMetaBuf, bundle.sdfState.sdfAccelBoundsBuf,
    bundle.sdfState.sdfAccelClimateBuf, bundle.sdfState.sdfAccelLandformBuf,
    bundle.cityPointsBuf
  );
  bundle.lastBakeKey = '';
}

export function attachCloudsToBundle(bundle: CanvasGpuBundle, cloudRes: SharedCloudResources): void {
  bundle.cloudRes = cloudRes;
  bundle.cloudState = createCanvasCloudState(bundle.ctx.device, cloudRes);
}

export function destroyCanvasGpuBundle(g: CanvasGpuBundle): void {
  g.destroyed = true;
  g.depthTex?.destroy();
  g.skyBuf.destroy();
  g.terrainBuf.destroy();
  g.cityPointsBuf.destroy();
  if (g.propState) destroyCanvasPropState(g.propState);
  if (g.cloudState) destroyCanvasCloudState(g.cloudState);
  destroyCanvasTerrainSdfState(g.sdfState);
}

/**
 * Advances movement/SDF collision, updates uniforms & acceleration grid, and
 * encodes Passes 1-5 (`SkyDome -> SDF Terrain -> Props -> Water -> Domes -> Clouds`).
 */
export function renderTerrainFrame(
  g: CanvasGpuBundle,
  canvas: HTMLCanvasElement,
  s: TerrainViewportState,
  p: TerrainLatestProps,
  now: number,
  dt: number,
  sampleGroundHeight: (force?: boolean) => void,
  getLatestProps: () => TerrainLatestProps
): void {
  const gfx = getGraphicsSettings();
  const sdfCfg = deriveSdfQualityConfig(gfx);
  const hasOcean = p.palette.hasLiquid && !p.palette.isNoSurface && p.params.seaLevel > 0.001;
  const isFp = p.cameraMode === 'first-person';
  stepViewportMovement(s, p, dt, now, hasOcean, gfx.walkSpeedScale, sampleGroundHeight);

  const dpr = computeEffectivePixelRatio(gfx, window.devicePixelRatio || 1);
  const w = Math.max(2, Math.round((canvas.clientWidth || 640) * dpr));
  const h = Math.max(2, Math.round((canvas.clientHeight || 360) * dpr));
  if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
  if (!g.depthTex || !g.depthTexView || g.depthW !== w || g.depthH !== h) {
    g.depthTex?.destroy();
    const nextDepthTex = g.ctx.device.createTexture({
      size: [w, h],
      format: 'depth32float',
      usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
    });
    g.depthTex = nextDepthTex;
    g.depthTexView = nextDepthTex.createView();
    g.depthW = w; g.depthH = h;
  }
  const depthTexView = g.depthTexView;
  const sdfTargets = ensureSdfOffscreenTargets(g.sdfState, g.res.sdf, w, h, sdfCfg.resolutionScale);

  if (s.sdfFloorPatch25) {
    s.groundHeightM = sampleSdfFloorPatchBilinear(
      s.sdfFloorPatch25, s.frame.camOffsetEastM - s.sdfProbeOriginE, s.frame.camOffsetNorthM - s.sdfProbeOriginN
    );
    if (now - s.lastElevEmitMs > 500) { s.lastElevEmitMs = now; emitGroundTelemetryIfNeeded(s, p, false); }
  }
  if (s.groundHeightM >= 0) { s.fpDiveDepthM = 0; s.overviewDiveM = 0; }

  const cityMode = resolveColonyCityPlacementMode(p.params, p.palette);
  const siteSample = p.citySites && p.citySites.length > 0 ? sampleColonyCitySitesCpu(s.frame.anchorDir, p.citySites, p.params.planetSeed) : null;
  const onFloatingCity = Boolean(
    siteSample &&
    (cityMode === 'floating-cloud' || siteSample.isFloating || siteSample.oceanPortMask > 0.35) &&
    (siteSample.cityDensity >= 0.16 || siteSample.spaceportMask >= 0.35 || siteSample.oceanPortMask >= 0.35)
  );
  let surfaceFloorM = s.groundHeightM;
  let effectiveEyeM = p.eyeHeightM;
  if (cityMode === 'floating-cloud' && onFloatingCity) surfaceFloorM = FLOATING_CLOUD_DECK_ALT_M;
  else if (hasOcean && s.groundHeightM < 0) {
    if (isFp) {
      if (s.fpDiveDepthM > 0.01) { surfaceFloorM = Math.max(s.groundHeightM + 1.5, -s.fpDiveDepthM); effectiveEyeM = 0; }
      else surfaceFloorM = onFloatingCity ? FLOATING_OCEAN_DECK_ALT_M : 0.0;
    } else surfaceFloorM = s.overviewDiveM > 0.5 ? Math.max(s.groundHeightM + 8.0, -s.overviewDiveM) : onFloatingCity ? FLOATING_OCEAN_DECK_ALT_M : 0.0;
  }
  const divingNow = isFp ? s.fpDiveDepthM > 0.01 : s.overviewDiveM > 0.5;
  if (p.cameraMode !== s.lastCameraMode || divingNow !== s.lastDivingActive) {
    s.lastCameraMode = p.cameraMode; s.lastDivingActive = divingNow; s.smoothFloorInitialized = false;
  }
  let cameraFloorM = surfaceFloorM;
  if (isFp) {
    s.smoothSurfaceFloorM = s.smoothFloorInitialized ? stepSmoothGroundFloor(s.smoothSurfaceFloorM, surfaceFloorM, dt, effectiveEyeM, 16.0) : surfaceFloorM;
    s.smoothFloorInitialized = true;
    cameraFloorM = s.smoothSurfaceFloorM;
    if (!divingNow && effectiveEyeM > 0) effectiveEyeM = clampEyeUnderCeiling(cameraFloorM, effectiveEyeM, s.sdfCeilingAltM, 0.45);
  }

  const maxElevM = p.params.maxElevationMeters ?? DEFAULT_MAX_ELEVATION_METERS;
  const camState = computePlanetCameraState(s.frame, p.resolvedRadiusM, cameraFloorM, p.cameraMode, s.orbitYaw, s.orbitPitch, s.orbitDistM, s.fpYaw, s.fpPitch, effectiveEyeM, maxElevM);
  const camAltExactM = computeCamAltExactM(camState.tileRelCam, p.resolvedRadiusM);
  const localRefAltM = isFp ? camAltExactM : s.groundHeightM;
  const localPressureBar = computeLocalPressureBar(p.pressureBar, localRefAltM, p.params.gravity, p.palette.hasLiquid);
  const localSkyOpacity = computeLocalSkyOpacity(localPressureBar, p.palette.isNoSurface);
  const reliefBounds = computeTerrainReliefBounds(maxElevM, DEFAULT_PATCH_OUTER_SPAN_M, localPressureBar);
  buildLookAtMatrix([0, 0, 0], camState.lookDirLocal, camState.upLocal, g.viewMat);
  const headingDeg = Math.round(((camState.headingRad * 180) / Math.PI + 360) % 360);
  if (headingDeg !== s.lastHeadingDeg) { s.lastHeadingDeg = headingDeg; p.onHeadingChange?.(headingDeg); }

  const fovDeg = p.cameraMode === 'overview' ? 52 : s.fpFovDeg;
  buildReverseZInfinitePerspectiveMatrix((fovDeg * Math.PI) / 180, w / h, camState.nearM, g.projMat);
  multiplyMat4(g.projMat, g.viewMat, g.vpMat);
  invertMat4(g.vpMat, g.invVpMat);

  const sunLocal = computeSunDirLocal(p.timeOfDayDeg);
  const cellOrigin = computePlanetCellOrigin(s.frame.anchorDir, p.resolvedRadiusM);
  packPlanetParams(p.params, g.paramsStaging);

  const underwaterDepthM = hasOcean && camAltExactM < 0 ? -camAltExactM : 0;
  packSkyDomeUniforms({
    f32: g.skyF32, u32: g.skyU32, invVpMat: g.invVpMat, sunLocal, timeSec: s.timeSec,
    palette: p.palette, localSkyOpacity, starAngularDiameterDeg: p.starAngularDiameterDeg,
    cloudCoverage: p.cloudCoverage, skyZenithHex: p.skyZenithHex, skyHorizonHex: p.skyHorizonHex,
    localPressureBar, params: p.params, paramsStaging: g.paramsStaging, frame: s.frame,
    planetaryNebula: p.planetaryNebula, underwaterDepthM, resolvedRadiusM: p.resolvedRadiusM, gfx,
  });
  g.ctx.device.queue.writeBuffer(g.skyBuf, 0, g.skyStaging);

  const hasColonyNow = Boolean(p.colonyDesignation);
  const sSync = syncSettlementStaging(
    g.lastSettlementKey, g.lastPackedCityCount, hasColonyNow, p.citySites,
    p.roadSegments, p.interCityRoadCount ?? 0, p.resolvedRadiusM, g.cityPointsStaging
  );
  if (sSync.changed) {
    g.lastPackedCityCount = sSync.packedCityCount;
    g.lastSettlementKey = sSync.nextKey;
    g.ctx.device.queue.writeBuffer(g.cityPointsBuf, 0, g.cityPointsStaging.buffer, g.cityPointsStaging.byteOffset, sSync.uploadBytes);
  }

  const siteTempK = s.lastTelemetry?.temperatureK ?? (p.moon ? p.moon.surfaceTempK : p.planet.surfaceTempK) ?? p.params.eqTemp;
  const tMeta = packTerrainUniforms({
    f32: g.terrainF32, u32: g.terrainU32, i32: g.terrainI32, vpMat: g.vpMat,
    paramsStaging: g.paramsStaging, params: p.params, palette: p.palette, frame: s.frame,
    resolvedRadiusM: p.resolvedRadiusM, localRefAltM, camHeightM: camState.camHeightM, camAltExactM,
    localSkyOpacity, localPressureBar, timeSec: s.timeSec, sunLocal, skyHorizonHex: p.skyHorizonHex,
    fogMaxDistM: p.cameraMode === 'overview' ? reliefBounds.fogMaxDistOverviewM : reliefBounds.fogMaxDistFpM,
    displayLayer: p.displayLayer ?? 0, nearM: camState.nearM, cloudCoverage: p.cloudCoverage,
    cellOrigin, tileRelCam: camState.tileRelCam, lookDirLocal: camState.lookDirLocal, fovDeg,
    sdfRenderHeightPx: sdfTargets.renderH, gfx, colonyDesignation: p.colonyDesignation,
    colonyPopulation: p.colonyPopulation, colonyPhenotypeId: p.colonyPhenotypeId,
    colonyTechLevel: p.colonyTechLevel, colonyIsHivemind: p.colonyIsHivemind,
    colonyEmpireSeed: p.colonyEmpireSeed, empireColor: p.empireColor,
    cityMode, siteTempK, packedCityCount: g.lastPackedCityCount,
  });
  g.ctx.device.queue.writeBuffer(g.terrainBuf, 0, g.terrainStaging);

  const bakeKey = computeTerrainBakeKey(p, s.frame.anchorDir, maxElevM, tMeta.archStyleId, tMeta.techLevel, tMeta.mineDensity, g.lastPackedCityCount);
  const needsFullRebake = bakeKey !== g.lastBakeKey;
  if (needsFullRebake) { g.lastBakeKey = bakeKey; resetStateForReanchor(s, false); }

  const ringUpdate = updateSdfAccelRings(s.frame.camOffsetEastM, s.frame.camOffsetNorthM, s.prevRingSnaps, needsFullRebake);
  if (ringUpdate.anyDirty) s.prevRingSnaps = ringUpdate.snaps;

  const probeDistM = Number.isFinite(s.lastProbeReqE) ? Math.hypot(s.frame.camOffsetEastM - s.lastProbeReqE, s.frame.camOffsetNorthM - s.lastProbeReqN) : Infinity;
  const wantProbe = !g.sdfState.probeReadInFlight && (needsFullRebake || !s.sdfFloorPatch25 || probeDistM >= 1.5);
  const shellBounds = computeSdfGlobalShellBoundsM(maxElevM, p.palette.hasLiquid, p.palette.isNoSurface, cityMode === 'floating-cloud' && hasColonyNow);

  writeSdfFrameUniforms(
    g.sdfState,
    { invViewProj: g.invVpMat, renderWidth: sdfTargets.renderW, renderHeight: sdfTargets.renderH, globalMinAltM: shellBounds.minAltM, globalMaxAltM: shellBounds.maxAltM, maxTraceDistM: 131_072, resolutionScale: sdfCfg.resolutionScale },
    ringUpdate.anyDirty || wantProbe ? {
      anchorDir: s.frame.anchorDir, planetRadiusM: p.resolvedRadiusM, east: s.frame.east, north: s.frame.north,
      colonyIntensity: tMeta.colonyCfg ? tMeta.colonyCfg.intensity : 0.0, freezingK: p.palette.freezingPointK,
      hasLiquid: p.palette.hasLiquid, isNoSurface: p.palette.isNoSurface, pressureBar: p.pressureBar, isMolten: p.palette.isMolten,
      anchorCell: cellOrigin.cell, anchorFrac: cellOrigin.frac, cityCount: g.lastPackedCityCount,
      floatingMode: cityPlacementModeToFloat(cityMode), camOffsetEastM: s.frame.camOffsetEastM, camOffsetNorthM: s.frame.camOffsetNorthM,
      currentFeetAltM: cameraFloorM, camEyeAltM: camAltExactM, volumetricCaveDistM: sdfCfg.caveDetailDistM,
      eyeHeightM: effectiveEyeM, feetInitialized: Boolean(s.sdfFloorPatch25),
    } : null,
    ringUpdate.anyDirty || wantProbe ? g.paramsStaging.u32 : null,
    ringUpdate.anyDirty ? ringUpdate.rings : null
  );

  const propsActive = gfx.propDensity > 0.001;
  const drawTrees = propsActive && !p.palette.isNoSurface && !p.palette.isMolten && p.palette.hasBiosphere;
  const drawRocks = propsActive && !p.palette.isNoSurface;
  const drawIcebergs = propsActive && !p.palette.isNoSurface && !p.palette.isMolten && p.palette.hasLiquid && p.params.seaLevel > 0.001 && p.palette.freezingPointK > 1;
  const drawMarineFlora = propsActive && !p.palette.isNoSurface && !p.palette.isMolten && p.palette.hasBiosphere && p.palette.hasLiquid && p.params.seaLevel > 0.001;
  const drawCities = Boolean(p.colonyDesignation && !p.palette.isMolten && (g.lastPackedCityCount > 0 || tMeta.agriMultiplier > 0 || tMeta.solarMultiplier > 0 || tMeta.mineDensity > 0));
  const propMovedM = Number.isFinite(s.lastPropScatterE) ? Math.hypot(ringUpdate.rings[0].snapEastM - s.lastPropScatterE, ringUpdate.rings[0].snapNorthM - s.lastPropScatterN) : Infinity;
  const propsNeedScatter = Boolean(g.propRes && g.propState && (needsFullRebake || ringUpdate.propsDirty || !Number.isFinite(s.lastPropScatterE) || propMovedM >= 64.0 || Math.abs(gfx.propDensity - s.lastPropDensity) > 0.001));

  const enc = g.ctx.device.createCommandEncoder();
  encodeCompute(enc, g.res.sdf, g.sdfState, { anyRingsDirty: ringUpdate.anyDirty, runProbe: wantProbe, copyProbeToReadback: wantProbe });
  const probeReqE = s.frame.camOffsetEastM, probeReqN = s.frame.camOffsetNorthM;
  if (wantProbe) { s.lastProbeReqE = probeReqE; s.lastProbeReqN = probeReqN; g.sdfState.probeReadInFlight = true; }
  if (propsNeedScatter && g.propRes && g.propState) {
    dispatchPropPlacement(g.ctx.device, enc, g.propRes, g.propState, { drawTrees, drawRocks, drawIcebergs, drawMarineFlora, drawCities, treesDirty: true, rocksDirty: true });
    s.lastPropScatterE = ringUpdate.rings[0].snapEastM; s.lastPropScatterN = ringUpdate.rings[0].snapNorthM; s.lastPropDensity = gfx.propDensity;
  }
  if (sdfTargets.useOffscreen) encodeOffscreenPass(enc, g.res.sdf, g.sdfState);

  const swapchainView = g.canvasCtx.getCurrentTexture().createView();
  const pass1 = enc.beginRenderPass({
    label: 'terrainOpaquePass',
    colorAttachments: [{ view: swapchainView, loadOp: 'clear', storeOp: 'store', clearValue: { r: 0.012, g: 0.018, b: 0.036, a: 1 } }],
    depthStencilAttachment: { view: depthTexView, depthClearValue: 0.0, depthLoadOp: 'clear', depthStoreOp: 'store' },
  });
  pass1.setPipeline(g.res.skyPipeline); pass1.setBindGroup(0, g.skyBG); pass1.draw(3);
  const enableLocalSdf =
    !p.palette.isNoSurface &&
    sdfCfg.caveDetailDistM > 1 &&
    (isFp || s.orbitDistM <= sdfCfg.caveDetailDistM * 1.35);
  encodeTerrainDraw(pass1, g.res.sdf, g.sdfState, enableLocalSdf);
  if (g.propRes && g.propState) encodePropDraws(pass1, g.propRes, g.propState, { drawTrees, drawRocks, drawIcebergs, drawMarineFlora, drawCities });
  pass1.end();

  if (hasOcean) encodeWaterPass(enc, g.res.sdf, g.sdfState, swapchainView, depthTexView);
  if (drawCities && g.propRes && g.propState) {
    const domePass = enc.beginRenderPass({
      label: 'cityDomesPass',
      colorAttachments: [{ view: swapchainView, loadOp: 'load', storeOp: 'store' }],
      depthStencilAttachment: { view: depthTexView, depthLoadOp: 'load', depthStoreOp: 'store' },
    });
    encodeCityDomeDraws(domePass, g.propRes, g.propState, true);
    domePass.end();
  }
  if (g.cloudRes && g.cloudState) {
    encodeCloudPasses(enc, g.cloudRes, g.cloudState, swapchainView, depthTexView, w, h, {
      invViewProj: g.invVpMat, params: p.params, anchorDir: s.frame.anchorDir, east: s.frame.east, north: s.frame.north,
      planetRadiusM: p.resolvedRadiusM, anchorCell: cellOrigin.cell, anchorFrac: cellOrigin.frac, tileRelCam: camState.tileRelCam,
      camForwardLocal: camState.lookDirLocal, camAltExactM, nearM: camState.nearM, sunDirLocal: sunLocal, timeSec: s.timeSec,
      pressureBar: p.pressureBar, localPressureBar, atmoOpacity: localSkyOpacity,
      cloudCoverage: p.palette.isNoSurface ? 0.85 : p.cloudCoverage, hasLiquid: p.palette.hasLiquid, isNoSurface: p.palette.isNoSurface,
      isUnderwater: underwaterDepthM > 0.05, cloudHex: p.palette.cloudHex, atmoHex: p.palette.atmoHex,
      starColorHex: p.palette.starColorHex, skyZenithHex: p.skyZenithHex, skyHorizonHex: p.skyHorizonHex, cloudsQuality: gfx.cloudsQuality,
    });
  }
  g.ctx.device.queue.submit([enc.finish()]);

  if (wantProbe) {
    g.sdfState.sdfProbeReadBuf.mapAsync(GPUMapMode.READ, 0, SDF_PROBE_BYTE_LENGTH).then(() => {
      if (g.sdfState.destroyed) return;
      const parsed = parseSdfProbeReadback(new Float32Array(g.sdfState.sdfProbeReadBuf.getMappedRange(0, SDF_PROBE_BYTE_LENGTH).slice(0)));
      g.sdfState.sdfProbeReadBuf.unmap();
      s.sdfFloorPatch25 = parsed.floorPatch25;
      s.sdfProbeOriginE = probeReqE; s.sdfProbeOriginN = probeReqN;
      s.sdfCeilingAltM = parsed.ceilingAltM; s.sdfCamDistM = parsed.camSdfDistM;
      s.sdfCaveMask = parsed.caveMask; s.sdfWallNormal = parsed.wallNormal;
      s.sdfPushOutM = parsed.pushOutM;
      s.groundHeightM = sampleSdfFloorPatchBilinear(parsed.floorPatch25, s.frame.camOffsetEastM - probeReqE, s.frame.camOffsetNorthM - probeReqN);
      emitGroundTelemetryIfNeeded(s, getLatestProps(), true);
      g.sdfState.probeReadInFlight = false;
    }).catch(() => { if (!g.sdfState.destroyed) g.sdfState.probeReadInFlight = false; });
  }
}
