/**
 * Zook Astro — `?splatDebug=1` Side-by-Side Volumetric Gaussian Splat Benchmark Sandbox
 *
 * Dynamically loaded ONLY when `?splatDebug=1` is in the URL (zero main-bundle impact).
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  updateGraphicsSettings,
  useGraphicsSettings,
  type VolumetricSplatsMode,
} from '../../graphicsSettings';
import { useGpuBackend, useGpuFps } from '../createWebGPURenderer';
import {
  TerrainViewportCanvas,
  buildPlanetParamsForBody,
  compressSurfaceRadiusM,
  derivePlanetVisualPalette,
  evalPlanetaryWindCellCpu,
  formatLocalWindCompact,
  getSharedPlanetGpuDevice,
  queryPlanetPointGpu,
  resolveLocalWindFromClimate,
  type LightingScenario,
} from '../planetGen';
import type { SurfacePointTelemetry } from '../../../../components/stargen/surface/data/surfaceModelData';
import type { RealisticStarNode } from '../../../../types/astrophysics';
import {
  SurfaceGlobe3D,
  type SurfaceGlobeLightingPreset,
} from '../../../../components/stargen/surface/rendering/SurfaceGlobe3D';
import {
  formatSplatCount,
  resolveSplatBudget,
  useSplatTelemetry,
} from './splatConfig';
import {
  PRESET_WORLDS,
  STAR_SPECTRAL_PRESETS,
  resolvePresetSpawnCoords,
  type AuroraToggleMode,
  type StarSpectralPreset,
} from './splatDebugPresets';
import { SplatDebugHeader } from './SplatDebugHeader';
import { SplatDebugNebulaPane } from './SplatDebugNebulaPane';
import { buildSplatboxColonyOverlay, type SplatColonyMode } from './splatDebugColony';

const forestCoordCache = new Map<string, { lat: number; lon: number }>();

export const SplatDebugView: React.FC = () => {
  const gfx = useGraphicsSettings();
  const gpu = useGpuBackend();
  const fps = useGpuFps(350);
  const splatTel = useSplatTelemetry();

  const [viewMode, setViewMode] = useState<'globe-ab' | 'ground' | 'nebula'>(() => {
    const sp = new URLSearchParams(window.location.search);
    if (sp.get('create') === '1' || window.location.hash.includes('recipe=')) return 'nebula';
    return 'globe-ab';
  });
  const [groundCamMode, setGroundCamMode] = useState<'first-person' | 'overview'>('first-person');
  const [worldIdx, setWorldIdx] = useState(0);
  const [cloudCoverage, setCloudCoverage] = useState(PRESET_WORLDS[0].cloudCoverage);
  const [lightingPreset, setLightingPreset] = useState<SurfaceGlobeLightingPreset>('term');
  const [lightingScenario, setLightingScenario] = useState<LightingScenario>('auto');
  const [starPresetId, setStarPresetId] = useState<StarSpectralPreset['id']>('G');
  const [timeOfDayDeg, setTimeOfDayDeg] = useState(PRESET_WORLDS[0].timeOfDayDeg);
  const [auroraMode, setAuroraMode] = useState<AuroraToggleMode>('auto');
  const [colonyMode, setColonyMode] = useState<SplatColonyMode>('off');
  const [autoSpin, setAutoSpin] = useState(true);
  const [selectedCoords, setSelectedCoords] = useState(PRESET_WORLDS[0].coords);
  const [liveTelemetry, setLiveTelemetry] = useState<SurfacePointTelemetry | null>(null);
  const [windOverrideEnabled, setWindOverrideEnabled] = useState(false);
  const [windOverrideVal, setWindOverrideVal] = useState(1.0);
  const manualCoordsRef = useRef(false);

  useEffect(() => {
    if (gfx.volumetricSplats === 'off' || gfx.splatCountTarget < 1_000_000) {
      updateGraphicsSettings({
        volumetricSplats: gfx.volumetricSplats === 'off' ? 'full' : gfx.volumetricSplats,
        splatCountTarget: 2_000_000,
      });
    }
  }, []);

  const world = PRESET_WORLDS[worldIdx];
  const activeStar = useMemo(() => {
    const sp = STAR_SPECTRAL_PRESETS.find((s) => s.id === starPresetId) ?? STAR_SPECTRAL_PRESETS[2];
    return [{
      label: 'A',
      spectralType: sp.spectralType,
      Teff: sp.Teff,
      colorHex: sp.colorHex,
      lumNum: 1.0,
      radius: 1.0,
      mass: 1.0,
    }] as unknown as RealisticStarNode[];
  }, [starPresetId]);
  const params = useMemo(() => buildPlanetParamsForBody(world.body, null, null, activeStar), [world, activeStar]);
  const palette = useMemo(() => derivePlanetVisualPalette(world.body, null, null, activeStar), [world, activeStar]);
  const budget = useMemo(() => resolveSplatBudget(gfx, gpu.backend), [gfx, gpu.backend]);
  const rightGlobeMode: VolumetricSplatsMode = gfx.globeVolumetricSplats === 'full' ? 'full' : 'hybrid';
  const auroraIntensity =
    auroraMode === 'off' ? 0.0 : auroraMode === 'vivid' ? 1.65 : world.auroraIntensity;
  const resolvedRadiusM = useMemo(
    () => compressSurfaceRadiusM((world.body.radiusEarth ?? 1) * 6371000),
    [world.body.radiusEarth]
  );
  const colonyOverlay = useMemo(
    () => buildSplatboxColonyOverlay(selectedCoords, colonyMode, resolvedRadiusM, params.planetSeed),
    [selectedCoords, colonyMode, resolvedRadiusM, params.planetSeed]
  );

  const fallbackWind = useMemo(() => {
    const cell = evalPlanetaryWindCellCpu(
      selectedCoords.lat,
      params.rotationBands,
      params.rotationBands <= 0.25
    );
    return resolveLocalWindFromClimate({
      windE: cell.windE,
      windN: cell.windN,
      pressureBar: world.body.pressureBar ?? 1.0,
      tempK: world.body.surfaceTempK ?? params.eqTemp,
      rotationBands: params.rotationBands,
      isNoSurface: palette.isNoSurface,
      planetSeed: params.planetSeed,
    });
  }, [world, params, palette, selectedCoords.lat]);

  const resolvedWind =
    liveTelemetry && liveTelemetry.windSpeedKmh !== undefined
      ? {
          windSpeedMs: liveTelemetry.windSpeedMs ?? fallbackWind.windSpeedMs,
          windSpeedKmh: liveTelemetry.windSpeedKmh,
          windDirE: liveTelemetry.windDirE ?? fallbackWind.windDirE,
          windDirN: liveTelemetry.windDirN ?? fallbackWind.windDirN,
          windBearingDeg: liveTelemetry.windBearingDeg ?? fallbackWind.windBearingDeg,
          windCompass: liveTelemetry.windCompass ?? fallbackWind.windCompass,
          windBeaufort: liveTelemetry.windBeaufort ?? fallbackWind.windBeaufort,
          visualWindStrength: liveTelemetry.visualWindStrength ?? fallbackWind.visualWindStrength,
        }
      : fallbackWind;
  const autoWindStr = resolvedWind.visualWindStrength;
  const windLabelCompact = formatLocalWindCompact(resolvedWind);

  useEffect(() => {
    let cancelled = false;
    void queryPlanetPointGpu(
      selectedCoords.lat,
      selectedCoords.lon,
      params,
      palette,
      world.body,
      null,
      'splatDebugWind'
    )
      .then((res) => {
        if (!cancelled && res) setLiveTelemetry(res.telemetry);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [world, params, palette, selectedCoords.lat, selectedCoords.lon]);

  useEffect(() => {
    let cleanup: (() => void) | undefined;
    void getSharedPlanetGpuDevice().then((ctx) => {
      if (!ctx) return;
      const onErr = (ev: Event) => {
        const msg = (ev as GPUUncapturedErrorEvent).error?.message ?? String(ev);
        console.error('[WebGPU uncapturederror]', msg);
      };
      ctx.device.addEventListener('uncapturederror', onErr);
      cleanup = () => ctx.device.removeEventListener('uncapturederror', onErr);
    });
    return () => cleanup?.();
  }, []);

  useEffect(() => {
    if (palette.isNoSurface || world.spawnHint === 'equator') return;
    const cached = forestCoordCache.get(world.id);
    if (cached) { if (!manualCoordsRef.current) setSelectedCoords(cached); return; }
    let cancelled = false;
    void (async () => {
      const chosen = await resolvePresetSpawnCoords(world, params, palette, () => cancelled);
      if (cancelled || !chosen) return;
      forestCoordCache.set(world.id, chosen);
      if (!manualCoordsRef.current) setSelectedCoords(chosen);
    })();
    return () => { cancelled = true; };
  }, [world, params, palette]);

  const handleManualCoords = (coords: { lat: number; lon: number }) => {
    manualCoordsRef.current = true;
    setSelectedCoords(coords);
  };

  const selectWorld = (idx: number) => {
    const w = PRESET_WORLDS[idx];
    manualCoordsRef.current = false;
    setWorldIdx(idx);
    setCloudCoverage(w.cloudCoverage);
    setTimeOfDayDeg(w.timeOfDayDeg);
    setSelectedCoords(forestCoordCache.get(w.id) ?? w.coords);
  };

  return (
    <div className="h-screen w-screen flex flex-col bg-[#03060d] text-[#eaf1fb] font-sans overflow-hidden">
      <SplatDebugHeader
        gpuBackend={gpu.backend}
        gfx={gfx}
        viewMode={viewMode}
        onSetViewMode={setViewMode}
        worldIdx={worldIdx}
        onSelectWorld={selectWorld}
        cloudCoverage={cloudCoverage}
        onSetCloudCoverage={setCloudCoverage}
        windOverrideEnabled={windOverrideEnabled}
        onSetWindOverrideEnabled={setWindOverrideEnabled}
        windOverrideVal={windOverrideVal}
        onSetWindOverrideVal={setWindOverrideVal}
        autoWindStr={autoWindStr}
        windLabelCompact={windLabelCompact}
        windBeaufort={resolvedWind.windBeaufort}
        windSpeedKmh={resolvedWind.windSpeedKmh}
        windCompass={resolvedWind.windCompass}
        auroraMode={auroraMode}
        onSetAuroraMode={setAuroraMode}
        colonyMode={colonyMode}
        onSetColonyMode={setColonyMode}
        lightingScenario={lightingScenario}
        onSetLightingScenario={setLightingScenario}
        starPresetId={starPresetId}
        onSetStarPresetId={setStarPresetId}
        lightingPreset={lightingPreset}
        onSetLightingPreset={setLightingPreset}
        autoSpin={autoSpin}
        onToggleAutoSpin={() => setAutoSpin((v) => !v)}
        groundCamMode={groundCamMode}
        onSetGroundCamMode={setGroundCamMode}
        timeOfDayDeg={timeOfDayDeg}
        onSetTimeOfDayDeg={setTimeOfDayDeg}
      />

      {/* Main Viewport */}
      <main className="relative flex-1 min-h-0">
        {viewMode === 'globe-ab' ? (
          <div className="grid grid-cols-1 md:grid-cols-2 h-full w-full gap-px bg-white/10">
            <section className="relative h-full w-full bg-[#02040a]">
              <div className="pointer-events-none absolute top-3 left-3 z-10 px-2.5 py-1 rounded border border-white/15 bg-black/70 backdrop-blur font-mono text-[10.5px] uppercase tracking-[0.1em] text-slate-300">
                Classic Single-Shell Clouds
              </div>
              <SurfaceGlobe3D
                planet={world.body} stars={activeStar} planetParams={params} visualPalette={palette} displayLayer={0}
                cloudCoverage={cloudCoverage} overlayFlags={0} selectedCoords={selectedCoords}
                lightingPreset={lightingPreset} lightingScenario={lightingScenario} autoSpin={autoSpin} forceVolumetricSplats={false}
                auroraIntensity={auroraIntensity} gasGiantStyle={world.gasGiantStyle}
                onSelectCoords={handleManualCoords} onDoubleClickCoords={handleManualCoords}
              />
            </section>
            <section className="relative h-full w-full bg-[#02040a]">
              <div className="pointer-events-none absolute top-3 left-3 z-10 px-2.5 py-1 rounded border border-[#f5b84c]/45 bg-black/70 backdrop-blur font-mono text-[10.5px] uppercase tracking-[0.1em] text-[#f5b84c]">
                {rightGlobeMode === 'full'
                  ? `Full 2DGS Globe (${formatSplatCount(budget.globeSurfaceSplats)} surfels + ${formatSplatCount(budget.globeCloudSplats)} clouds)`
                  : `Hybrid Volumetric Clouds (${formatSplatCount(budget.globeCloudSplats)} puffs)`}
              </div>
              <SurfaceGlobe3D
                planet={world.body} stars={activeStar} planetParams={params} visualPalette={palette} displayLayer={0}
                cloudCoverage={cloudCoverage} overlayFlags={0} selectedCoords={selectedCoords}
                lightingPreset={lightingPreset} lightingScenario={lightingScenario} autoSpin={autoSpin} forceVolumetricSplats={rightGlobeMode}
                auroraIntensity={auroraIntensity} gasGiantStyle={world.gasGiantStyle}
                onSelectCoords={handleManualCoords} onDoubleClickCoords={handleManualCoords}
              />
            </section>
          </div>
        ) : viewMode === 'nebula' ? (
          <SplatDebugNebulaPane />
        ) : (
          <div className="relative h-full w-full">
            <div className="pointer-events-none absolute top-3 left-3 z-10 px-2.5 py-1 rounded border border-[#f5b84c]/45 bg-black/75 backdrop-blur font-mono text-[10.5px] uppercase tracking-[0.1em] text-[#f5b84c]">
              {gfx.volumetricSplats === 'full'
                ? `Full 2DGS Terrain + Canopy + Sky (${formatSplatCount(budget.surfaceSplatBudget)} budget · ~${budget.vramEstimateMb} MB)`
                : gfx.volumetricSplats === 'hybrid'
                  ? `Hybrid Leaf Micro-Splats + Grass + Sky (${formatSplatCount(budget.surfaceSplatBudget)} budget)`
                  : 'Classic Polygon Clipmap + Leaf Cards + Raymarched Sky'}
            </div>
            <TerrainViewportCanvas
              planet={world.body} stars={activeStar} params={params} palette={palette} skyZenithHex={palette.skyZenithHex ?? '#0b1f4a'}
              skyHorizonHex={palette.skyHorizonHex ?? palette.atmoHex} cloudCoverage={cloudCoverage} initialCoords={selectedCoords}
              cameraMode={groundCamMode} eyeHeightM={world.id === 'ocean' ? 6.5 : 1.7}
              timeOfDayDeg={timeOfDayDeg} pressureBar={world.body.pressureBar ?? 1.0}
              auroraIntensity={auroraIntensity}
              lightingScenario={lightingScenario}
              colonyDesignation={colonyOverlay.colonyDesignation}
              colonyPopulation={colonyOverlay.colonyPopulation}
              colonyTechLevel={colonyOverlay.colonyTechLevel}
              colonyPhenotypeId={colonyOverlay.colonyPhenotypeId}
              colonyIsHivemind={colonyOverlay.colonyIsHivemind}
              empireColor={colonyOverlay.empireColor}
              citySites={colonyOverlay.citySites}
              roadSegments={colonyOverlay.roadSegments}
              interCityRoadCount={colonyOverlay.interCityRoadCount}
              windOverrideStrength={windOverrideEnabled ? windOverrideVal : null}
              onGroundTelemetry={setLiveTelemetry}
              className="w-full h-full"
            />
          </div>
        )}
      </main>

      {/* Live Telemetry Footer */}
      <footer className="shrink-0 flex flex-wrap items-center gap-3 px-4 py-1.5 border-t border-white/10 bg-[#080d17] font-mono text-[10.5px] text-slate-300">
        <span>FPS: <strong className={fps.fps >= 45 ? 'text-emerald-400' : fps.fps >= 25 ? 'text-amber-300' : 'text-rose-400'}>{fps.samples > 0 ? Math.round(fps.fps) : '—'}</strong> ({fps.samples > 0 ? `${fps.frameMs.toFixed(1)} ms` : '—'})</span>
        <span>Surface: <strong className="text-[#58c4ff]">{formatSplatCount(splatTel.groundSurfaceSplats > 0 ? splatTel.groundSurfaceSplats : budget.surfaceSplatBudget)}</strong></span>
        <span>Globe: <strong className="text-[#58c4ff]">{formatSplatCount(budget.globeSurfaceSplats)}</strong></span>
        <span>Clouds: <strong className="text-[#58c4ff]">{formatSplatCount(budget.globeCloudSplats)}</strong></span>
        <span>Nebula: <strong className="text-[#58c4ff]">{formatSplatCount(budget.nebulaSplats)}</strong></span>
        <span>Sky: <strong className="text-[#58c4ff]">{formatSplatCount(splatTel.groundSkySplats > 0 ? splatTel.groundSkySplats : budget.groundSkyCloudSplats)}</strong></span>
        <span>SoA VRAM: <strong className="text-emerald-300">~{splatTel.vramEstimateMb > 0 ? splatTel.vramEstimateMb : budget.vramEstimateMb} MB</strong></span>
        <span>Wind: <strong className={windOverrideEnabled ? 'text-[#f5b84c]' : 'text-emerald-300'}>{windOverrideEnabled ? `${windOverrideVal.toFixed(2)}× OVR (${windLabelCompact})` : windLabelCompact}</strong></span>
        {(splatTel.deviceMaxSplats ?? 0) > 0 && (
          <span>GPU Cap: <strong className={gfx.splatCountTarget > (splatTel.deviceMaxSplats ?? 0) ? 'text-amber-300' : 'text-slate-300'}>{formatSplatCount(splatTel.deviceMaxSplats ?? 0)} ({splatTel.deviceMaxStorageBindingMiB ?? 128} MiB)</strong></span>
        )}
        {splatTel.lastSortMs > 0 && <span>Sort: <strong className="text-[#f5b84c]">{splatTel.lastSortMs.toFixed(2)} ms</strong></span>}
        <span className="ml-auto text-slate-500">{world.label}</span>
      </footer>
    </div>
  );
};
