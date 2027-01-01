/**
 * Zook Astro — `?splatDebug=1` Side-by-Side Volumetric Gaussian Splat Benchmark Sandbox
 *
 * Dynamically loaded ONLY when `?splatDebug=1` is in the URL (zero main-bundle impact).
 * Provides:
 *   - Side-by-Side A/B Orbital Globe (Classic Cloud Shell vs. Hybrid Volumetric Cloud Splats)
 *   - Ground Terrain View (`TerrainViewportCanvas` with live Classic vs. Hybrid Splats switch)
 *   - World presets, Quality Tier selector, Cloud Coverage, Sun Angle & Auto-Spin controls
 *   - Live FPS, frame-time, GPU backend (`WebGPU` / `WebGL2`), and active splat counts
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  applyGraphicsPreset,
  updateGraphicsSettings,
  useGraphicsSettings,
  type GraphicsPresetId,
} from '../../graphicsSettings';
import { useGpuBackend, useGpuFps } from '../createWebGPURenderer';
import {
  TerrainViewportCanvas,
  buildPlanetParamsForBody,
  derivePlanetVisualPalette,
  getSharedPlanetGpuDevice,
  latLonDegToDir3D,
  queryPlanetPointsBatchGpu,
} from '../planetGen';
import {
  SurfaceGlobe3D,
  type SurfaceGlobeLightingPreset,
} from '../../../../components/stargen/surface/rendering/SurfaceGlobe3D';
import type { RealisticPlanetBody } from '../../../data/starSystemData';
import {
  SPLAT_COUNT_STEPS,
  formatSplatCount,
  resolveSplatBudget,
  splatCountToStepIndex,
  useSplatTelemetry,
} from './splatConfig';
import { SplatDebugNebulaPane } from './SplatDebugNebulaPane';
import type { VolumetricSplatsMode } from '../../graphicsSettings';

interface SplatPresetWorld {
  id: string;
  label: string;
  description: string;
  seed: number;
  cloudCoverage: number;
  timeOfDayDeg: number;
  coords: { lat: number; lon: number };
  body: RealisticPlanetBody;
}

function makeWorld(
  id: string,
  label: string,
  description: string,
  seed: number,
  cloudCoverage: number,
  eqTempK: number,
  pressureBar: number,
  atmoHex: string,
  floraHex: string,
  gravityG: number,
  oceanPct: number,
  coords: { lat: number; lon: number }
): SplatPresetWorld {
  const solvent = id === 'ammonia' ? 'Ammonia' : 'Water';
  const customPalette =
    id === 'ammonia'
      ? {
          floraHex: '#22a896',
          landLowHex: '#594238',
          landHighHex: '#7d6352',
          atmoHex: '#58c4ff',
          cloudHex: '#e6d7c3',
        }
      : id === 'savanna'
        ? {
            floraHex: '#7c8f32',
            landLowHex: '#9c7e4c',
          }
        : undefined;
  const body = {
    kind: 'planet',
    id: `splat-debug-${id}`,
    name: label,
    planetClass: id === 'storm' ? 'Temperate Super-Earth' : 'Earth-like Terrestrial',
    massEarth: gravityG,
    radiusEarth: 1.0,
    gravityG,
    semiMajorAxisAU: 1.0,
    eccentricity: 0.01,
    orbitalPeriodDays: 365,
    T_eq: eqTempK - 22,
    surfaceTempK: eqTempK,
    pressureBar,
    gases: id === 'ammonia' ? { N2: 0.72, CH4: 0.16, NH3: 0.12 } : { N2: 0.78, O2: 0.21, CO2: 0.0004 },
    atmosphereColor: atmoHex,
    hydrosphere: {
      solvent,
      coveragePct: oceanPct,
      state: 'Liquid',
      biosphere: { complexity: 'Complex', productivity: 0.85, dominantPigment: floraHex },
    },
    cloudCoverage,
    floraColorHex: floraHex,
    customPalette,
    iceFrac: id === 'ammonia' ? 0.35 : 0.05,
    gasFrac: 0.0,
    rockFrac: 0.65,
    moons: [],
    rings: false,
    axialTiltDeg: 18,
    rotationHours: 24,
  } as unknown as RealisticPlanetBody;

  return { id, label, description, seed, cloudCoverage, timeOfDayDeg: 34, coords, body };
}

const PRESET_WORLDS: readonly SplatPresetWorld[] = [
  makeWorld('earth', 'Temperate Earth-like', 'Cumulus decks, temperate oak groves, crisp oceans', 42891, 0.46, 288, 1.0, '#60a5fa', '#2f6e3c', 1.0, 58, { lat: 26.2, lon: 18.4 }),
  makeWorld('ammonia', 'Alien Ammonia Forest', 'Dense amber haze, teal cryo-canopies, twilight clouds', 91733, 0.62, 224, 1.8, '#58c4ff', '#1e8a7a', 0.85, 42, { lat: 18.0, lon: -42.5 }),
  makeWorld('storm', 'Storm Super-Earth', 'Heavy multi-shell cloud bands & tropical rainforest', 66104, 0.78, 302, 2.6, '#8ab4f8', '#22703a', 1.35, 76, { lat: 8.2, lon: 88.0 }),
  makeWorld('savanna', 'Golden Savanna', 'Scattered fair-weather puffs & umbrella acacia canopies', 11209, 0.28, 297, 0.9, '#fbbf24', '#868b33', 0.92, 28, { lat: -12.0, lon: 25.0 }),
];

const QUALITY_TIERS: readonly { id: GraphicsPresetId; label: string }[] = [
  { id: 'low', label: 'Low' },
  { id: 'medium', label: 'Med' },
  { id: 'high', label: 'High' },
  { id: 'ultra', label: 'Ultra' },
];

const LIGHTING_PRESETS: readonly { id: SurfaceGlobeLightingPreset; label: string }[] = [
  { id: 'dayside', label: 'Day' },
  { id: 'term', label: 'Terminator' },
  { id: 'night', label: 'Night' },
];

const forestCoordCache = new Map<string, { lat: number; lon: number }>();

const FOREST_SAMPLE_POINTS: ReadonlyArray<{ lat: number; lon: number; dir: readonly [number, number, number] }> = (() => {
  const pts: Array<{ lat: number; lon: number; dir: readonly [number, number, number] }> = [];
  const lats = [-44, -32, -20, -8, 8, 20, 32, 44]; // 8 latitudes
  const lonSteps = 24; // 8 * 24 = 192 points
  for (const lat of lats) {
    for (let i = 0; i < lonSteps; i++) {
      const lon = -180 + i * (360 / lonSteps);
      pts.push({ lat, lon, dir: latLonDegToDir3D(lat, lon) });
    }
  }
  return pts;
})();

export const SplatDebugView: React.FC = () => {
  const gfx = useGraphicsSettings();
  const gpu = useGpuBackend();
  const fps = useGpuFps(350);
  const splatTel = useSplatTelemetry();

  const [viewMode, setViewMode] = useState<'globe-ab' | 'ground' | 'nebula'>('globe-ab');
  const [groundCamMode, setGroundCamMode] = useState<'first-person' | 'overview'>('first-person');
  const [worldIdx, setWorldIdx] = useState(0);
  const [cloudCoverage, setCloudCoverage] = useState(PRESET_WORLDS[0].cloudCoverage);
  const [lightingPreset, setLightingPreset] = useState<SurfaceGlobeLightingPreset>('term');
  const [timeOfDayDeg, setTimeOfDayDeg] = useState(34);
  const [autoSpin, setAutoSpin] = useState(true);
  const [selectedCoords, setSelectedCoords] = useState(PRESET_WORLDS[0].coords);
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
  const params = useMemo(() => buildPlanetParamsForBody(world.body, null, null, null), [world]);
  const palette = useMemo(() => derivePlanetVisualPalette(world.body, null, null, null), [world]);
  const budget = useMemo(() => resolveSplatBudget(gfx, gpu.backend), [gfx, gpu.backend]);
  const rightGlobeMode: VolumetricSplatsMode = gfx.volumetricSplats === 'hybrid' ? 'hybrid' : 'full';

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
    const cached = forestCoordCache.get(world.id);
    if (cached) { if (!manualCoordsRef.current) setSelectedCoords(cached); return; }
    let cancelled = false;
    void queryPlanetPointsBatchGpu(FOREST_SAMPLE_POINTS.map((p) => p.dir), params).then((samples) => {
      if (cancelled || !samples || samples.length === 0) return;
      const seaLevel = params.seaLevel;
      const hasSea = palette.hasLiquid && seaLevel > 0.001;
      const minTemp = (palette.freezingPointK > 1 ? palette.freezingPointK : 273.15) + 12;
      let bestScore = -Infinity, fallbackScore = -Infinity;
      let bestCoords: { lat: number; lon: number } | null = null;
      let fallbackCoords: { lat: number; lon: number } | null = null;
      for (let i = 0; i < samples.length; i++) {
        const s = samples[i];
        if (hasSea && s.elevation <= seaLevel) continue;
        const altNorm = hasSea ? (s.elevation - seaLevel) / Math.max(0.01, 1 - seaLevel) : s.elevation;
        const dryLowScore = s.moisture - Math.abs(altNorm - 0.16);
        if (dryLowScore > fallbackScore) {
          fallbackScore = dryLowScore;
          fallbackCoords = { lat: FOREST_SAMPLE_POINTS[i].lat, lon: FOREST_SAMPLE_POINTS[i].lon };
        }
        if (s.elevation > seaLevel + 0.03 && altNorm >= 0.08 && altNorm <= 0.28 && s.temperatureK > minTemp && s.moisture > bestScore) {
          bestScore = s.moisture;
          bestCoords = { lat: FOREST_SAMPLE_POINTS[i].lat, lon: FOREST_SAMPLE_POINTS[i].lon };
        }
      }
      const chosen = bestCoords ?? fallbackCoords;
      if (chosen) { forestCoordCache.set(world.id, chosen); if (!manualCoordsRef.current) setSelectedCoords(chosen); }
    });
    return () => { cancelled = true; };
  }, [world.id, params, palette.hasLiquid, palette.freezingPointK]);

  const handleManualCoords = (coords: { lat: number; lon: number }) => {
    manualCoordsRef.current = true;
    setSelectedCoords(coords);
  };

  const selectWorld = (idx: number) => {
    const w = PRESET_WORLDS[idx];
    manualCoordsRef.current = false;
    setWorldIdx(idx);
    setCloudCoverage(w.cloudCoverage);
    setSelectedCoords(forestCoordCache.get(w.id) ?? w.coords);
  };

  return (
    <div className="h-screen w-screen flex flex-col bg-[#03060d] text-[#eaf1fb] font-sans overflow-hidden">
      {/* Top Control Header */}
      <header className="shrink-0 flex flex-wrap items-center gap-3 px-4 py-2.5 border-b border-white/10 bg-[#080d17]/90 backdrop-blur-md">
        <div className="flex items-center gap-2.5 mr-2">
          <span className="size-2 rounded-full bg-[#f5b84c] shadow-[0_0_8px_#f5b84c]" />
          <h1 className="font-display text-[13px] font-semibold uppercase tracking-[0.12em]">
            Gaussian Splat Sandbox
          </h1>
          <span className="font-mono text-[10px] px-1.5 py-0.5 rounded border border-[#58c4ff]/35 text-[#58c4ff] uppercase">
            {gpu.backend}
          </span>
        </div>

        {/* Mode Switch */}
        <div className="inline-flex rounded border border-white/15 bg-black/40 p-0.5">
          {([
            { id: 'globe-ab', label: 'Globe A/B' },
            { id: 'ground', label: 'Ground Terrain' },
            { id: 'nebula', label: 'NEBULA 3DGS' },
          ] as const).map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => setViewMode(m.id)}
              className={`px-2.5 py-1 rounded text-[11px] font-mono uppercase tracking-[0.06em] cursor-pointer transition-colors ${
                viewMode === m.id ? 'bg-[#f5b84c]/20 text-[#f5b84c]' : 'text-slate-400 hover:text-white'
              }`}
            >
              {m.label}
            </button>
          ))}
        </div>

        {/* World Presets */}
        <div className="inline-flex rounded border border-white/15 bg-black/40 p-0.5">
          {PRESET_WORLDS.map((w, i) => (
            <button
              key={w.id}
              type="button"
              title={w.description}
              onClick={() => selectWorld(i)}
              className={`px-2 py-1 rounded text-[10.5px] font-mono cursor-pointer transition-colors ${
                worldIdx === i ? 'bg-[#58c4ff]/20 text-[#58c4ff]' : 'text-slate-400 hover:text-white'
              }`}
            >
              {w.label.split(' ')[0]}
            </button>
          ))}
        </div>

        {/* Quality Tiers */}
        <div className="inline-flex rounded border border-white/15 bg-black/40 p-0.5">
          {QUALITY_TIERS.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => applyGraphicsPreset(t.id)}
              className={`px-2 py-1 rounded text-[10.5px] font-mono uppercase cursor-pointer transition-colors ${
                gfx.terrainDetail === t.id ? 'bg-emerald-500/20 text-emerald-300' : 'text-slate-400 hover:text-white'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {/* Cloud Coverage */}
        <label className="inline-flex items-center gap-2 text-[10.5px] font-mono text-slate-300">
          Clouds {Math.round(cloudCoverage * 100)}%
          <input
            type="range"
            min={0}
            max={1}
            step={0.02}
            value={cloudCoverage}
            onChange={(e) => setCloudCoverage(Number(e.target.value))}
            className="w-20 accent-[#f5b84c]"
          />
        </label>

        {/* Splat Mode (Classic / Hybrid / Full) */}
        <div className="inline-flex rounded border border-white/15 bg-black/40 p-0.5">
          {([
            { id: 'off', label: 'Classic' },
            { id: 'hybrid', label: 'Hybrid' },
            { id: 'full', label: 'Full' },
          ] as readonly { id: VolumetricSplatsMode; label: string }[]).map((sm) => (
            <button
              key={sm.id}
              type="button"
              onClick={() => updateGraphicsSettings({ volumetricSplats: sm.id })}
              className={`px-2 py-1 rounded text-[10.5px] font-mono uppercase cursor-pointer transition-colors ${
                gfx.volumetricSplats === sm.id ? 'bg-[#f5b84c]/20 text-[#f5b84c]' : 'text-slate-400 hover:text-white'
              }`}
            >
              {sm.label}
            </button>
          ))}
        </div>

        {/* Splat Count & Size */}
        <label className="inline-flex items-center gap-1.5 text-[10.5px] font-mono text-slate-300">
          Splats <strong className="text-[#f5b84c] w-9">{formatSplatCount(gfx.splatCountTarget)}</strong>
          <input
            type="range" min={0} max={SPLAT_COUNT_STEPS.length - 1} step={1}
            value={splatCountToStepIndex(gfx.splatCountTarget)}
            onChange={(e) => updateGraphicsSettings({ splatCountTarget: SPLAT_COUNT_STEPS[Number(e.target.value)] ?? 1_000_000 })}
            className="w-20 accent-[#f5b84c]"
          />
        </label>
        <label className="inline-flex items-center gap-1.5 text-[10.5px] font-mono text-slate-300">
          Size {gfx.splatSizeScale.toFixed(2)}×
          <input
            type="range" min={0.5} max={1.8} step={0.05}
            value={gfx.splatSizeScale}
            onChange={(e) => updateGraphicsSettings({ splatSizeScale: Number(e.target.value) })}
            className="w-16 accent-[#58c4ff]"
          />
        </label>
        <label className="inline-flex items-center gap-1.5 text-[10.5px] font-mono text-slate-300">
          Wind {gfx.windStrength.toFixed(2)}×
          <input
            type="range" min={0} max={1.8} step={0.05} value={gfx.windStrength} aria-label="Wind strength"
            onChange={(e) => updateGraphicsSettings({ windStrength: Number(e.target.value) })}
            className="w-16 accent-emerald-400"
          />
        </label>
        <button type="button" aria-pressed={gfx.splatDof} onClick={() => updateGraphicsSettings({ splatDof: !gfx.splatDof })}
          className={`px-2 py-1 rounded border text-[10.5px] font-mono uppercase cursor-pointer transition-colors ${gfx.splatDof ? 'border-[#58c4ff]/50 bg-[#58c4ff]/15 text-[#58c4ff]' : 'border-white/15 text-slate-400 hover:text-white'}`}>
          DOF {gfx.splatDof ? 'Subtle' : 'Off'}
        </button>

        {/* Lighting / Time of Day */}
        {viewMode === 'globe-ab' ? (
          <div className="inline-flex items-center gap-1">
            {LIGHTING_PRESETS.map((lp) => (
              <button key={lp.id} type="button" onClick={() => setLightingPreset(lp.id)}
                className={`px-2 py-1 rounded border text-[10.5px] font-mono uppercase cursor-pointer ${lightingPreset === lp.id ? 'border-[#f5b84c]/50 bg-[#f5b84c]/15 text-[#f5b84c]' : 'border-white/10 text-slate-400 hover:text-white'}`}>
                {lp.label}
              </button>
            ))}
            <button type="button" onClick={() => setAutoSpin((v) => !v)}
              className={`ml-1 px-2 py-1 rounded border text-[10.5px] font-mono uppercase cursor-pointer ${autoSpin ? 'border-[#58c4ff]/50 bg-[#58c4ff]/15 text-[#58c4ff]' : 'border-white/10 text-slate-400 hover:text-white'}`}>
              {autoSpin ? 'Spin On' : 'Spin Off'}
            </button>
          </div>
        ) : viewMode === 'ground' ? (
          <div className="inline-flex items-center gap-2">
            <div className="inline-flex rounded border border-white/15 bg-black/40 p-0.5">
              {([{ id: 'first-person', label: 'First-Person' }, { id: 'overview', label: 'Overview' }] as const).map((cm) => (
                <button key={cm.id} type="button" onClick={() => setGroundCamMode(cm.id)}
                  className={`px-2 py-1 rounded text-[10.5px] font-mono uppercase cursor-pointer ${groundCamMode === cm.id ? 'bg-[#58c4ff]/20 text-[#58c4ff]' : 'text-slate-400 hover:text-white'}`}>
                  {cm.label}
                </button>
              ))}
            </div>
            <label className="inline-flex items-center gap-1.5 text-[10.5px] font-mono text-slate-300">
              Sun {Math.round(timeOfDayDeg)}°
              <input type="range" min={-15} max={195} step={1} value={timeOfDayDeg}
                onChange={(e) => setTimeOfDayDeg(Number(e.target.value))} className="w-16 accent-[#f5b84c]" />
            </label>
          </div>
        ) : null}

        <a
          href="/"
          className="ml-auto px-2.5 py-1 rounded border border-white/15 text-[10.5px] font-mono uppercase text-slate-300 hover:text-white hover:border-white/30"
        >
          ← App
        </a>
      </header>

      {/* Main Viewport */}
      <main className="relative flex-1 min-h-0">
        {viewMode === 'globe-ab' ? (
          <div className="grid grid-cols-1 md:grid-cols-2 h-full w-full gap-px bg-white/10">
            <section className="relative h-full w-full bg-[#02040a]">
              <div className="pointer-events-none absolute top-3 left-3 z-10 px-2.5 py-1 rounded border border-white/15 bg-black/70 backdrop-blur font-mono text-[10.5px] uppercase tracking-[0.1em] text-slate-300">
                Classic Single-Shell Clouds
              </div>
              <SurfaceGlobe3D
                planet={world.body}
                planetParams={params}
                visualPalette={palette}
                displayLayer={0}
                cloudCoverage={cloudCoverage}
                overlayFlags={0}
                selectedCoords={selectedCoords}
                lightingPreset={lightingPreset}
                autoSpin={autoSpin}
                forceVolumetricSplats={false}
                onSelectCoords={handleManualCoords}
                onDoubleClickCoords={handleManualCoords}
              />
            </section>
            <section className="relative h-full w-full bg-[#02040a]">
              <div className="pointer-events-none absolute top-3 left-3 z-10 px-2.5 py-1 rounded border border-[#f5b84c]/45 bg-black/70 backdrop-blur font-mono text-[10.5px] uppercase tracking-[0.1em] text-[#f5b84c]">
                {rightGlobeMode === 'full'
                  ? `Full 2DGS Globe (${formatSplatCount(budget.globeSurfaceSplats)} surfels + ${formatSplatCount(budget.globeCloudSplats)} clouds)`
                  : `Hybrid Volumetric Clouds (${formatSplatCount(budget.globeCloudSplats)} puffs)`}
              </div>
              <SurfaceGlobe3D
                planet={world.body} planetParams={params} visualPalette={palette} displayLayer={0}
                cloudCoverage={cloudCoverage} overlayFlags={0} selectedCoords={selectedCoords}
                lightingPreset={lightingPreset} autoSpin={autoSpin} forceVolumetricSplats={rightGlobeMode}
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
              planet={world.body} params={params} palette={palette} skyZenithHex="#0b1f4a"
              skyHorizonHex={palette.atmoHex} cloudCoverage={cloudCoverage} initialCoords={selectedCoords}
              cameraMode={groundCamMode} timeOfDayDeg={timeOfDayDeg} pressureBar={world.body.pressureBar ?? 1.0}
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
        {(splatTel.deviceMaxSplats ?? 0) > 0 && (
          <span>GPU Cap: <strong className={gfx.splatCountTarget > (splatTel.deviceMaxSplats ?? 0) ? 'text-amber-300' : 'text-slate-300'}>{formatSplatCount(splatTel.deviceMaxSplats ?? 0)} ({splatTel.deviceMaxStorageBindingMiB ?? 128} MiB)</strong></span>
        )}
        {splatTel.lastSortMs > 0 && <span>Sort: <strong className="text-[#f5b84c]">{splatTel.lastSortMs.toFixed(2)} ms</strong></span>}
        <span className="ml-auto text-slate-500">{world.label}</span>
      </footer>
    </div>
  );
};
