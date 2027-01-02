/**
 * Zook Astro — Splatbox (`?splatDebug=1`) Top Control Header
 *
 * Extracted from `SplatDebugView.tsx` so both files stay cleanly under 500 lines.
 */

import React from 'react';
import {
  applyGraphicsPreset,
  updateGraphicsSettings,
  type GraphicsSettings,
  type VolumetricSplatsMode,
} from '../../graphicsSettings';
import type { LightingScenario } from '../planetGen';
import type { SurfaceGlobeLightingPreset } from '../../../../components/stargen/surface/rendering/SurfaceGlobe3D';
import {
  SPLAT_COUNT_STEPS,
  formatSplatCount,
  splatCountToStepIndex,
} from './splatConfig';
import {
  AURORA_MODES,
  LIGHTING_PRESETS,
  PRESET_WORLDS,
  QUALITY_TIERS,
  STAR_SPECTRAL_PRESETS,
  type AuroraToggleMode,
  type StarSpectralPreset,
} from './splatDebugPresets';
import { SPLAT_COLONY_MODES, type SplatColonyMode } from './splatDebugColony';

const SKY_SCENARIOS: readonly { id: LightingScenario; label: string }[] = [
  { id: 'auto', label: 'Auto' },
  { id: 'binary', label: 'Binary' },
  { id: 'ringed-moon', label: 'Ringed' },
];

export interface SplatDebugHeaderProps {
  gpuBackend: string;
  gfx: GraphicsSettings;
  viewMode: 'globe-ab' | 'ground' | 'nebula';
  onSetViewMode: (mode: 'globe-ab' | 'ground' | 'nebula') => void;
  worldIdx: number;
  onSelectWorld: (idx: number) => void;
  cloudCoverage: number;
  onSetCloudCoverage: (v: number) => void;
  windOverrideEnabled: boolean;
  onSetWindOverrideEnabled: (v: boolean) => void;
  windOverrideVal: number;
  onSetWindOverrideVal: (v: number) => void;
  autoWindStr: number;
  windLabelCompact: string;
  windBeaufort: string;
  windSpeedKmh: number;
  windCompass: string;
  auroraMode: AuroraToggleMode;
  onSetAuroraMode: (m: AuroraToggleMode) => void;
  colonyMode: SplatColonyMode;
  onSetColonyMode: (m: SplatColonyMode) => void;
  lightingScenario: LightingScenario;
  onSetLightingScenario: (s: LightingScenario) => void;
  starPresetId: StarSpectralPreset['id'];
  onSetStarPresetId: (id: StarSpectralPreset['id']) => void;
  lightingPreset: SurfaceGlobeLightingPreset;
  onSetLightingPreset: (p: SurfaceGlobeLightingPreset) => void;
  autoSpin: boolean;
  onToggleAutoSpin: () => void;
  groundCamMode: 'first-person' | 'overview';
  onSetGroundCamMode: (m: 'first-person' | 'overview') => void;
  timeOfDayDeg: number;
  onSetTimeOfDayDeg: (deg: number) => void;
}

export const SplatDebugHeader: React.FC<SplatDebugHeaderProps> = ({
  gpuBackend, gfx, viewMode, onSetViewMode, worldIdx, onSelectWorld,
  cloudCoverage, onSetCloudCoverage, windOverrideEnabled, onSetWindOverrideEnabled,
  windOverrideVal, onSetWindOverrideVal, autoWindStr, windLabelCompact,
  windBeaufort, windSpeedKmh, windCompass, auroraMode, onSetAuroraMode,
  colonyMode, onSetColonyMode,
  lightingScenario, onSetLightingScenario, starPresetId, onSetStarPresetId, lightingPreset, onSetLightingPreset,
  autoSpin, onToggleAutoSpin, groundCamMode, onSetGroundCamMode,
  timeOfDayDeg, onSetTimeOfDayDeg,
}) => (
  <header className="shrink-0 flex flex-wrap items-center gap-3 px-4 py-2.5 border-b border-white/10 bg-[#080d17]/90 backdrop-blur-md">
    <div className="flex items-center gap-2.5 mr-2">
      <span className="size-2 rounded-full bg-[#f5b84c] shadow-[0_0_8px_#f5b84c]" />
      <h1 className="font-display text-[13px] font-semibold uppercase tracking-[0.12em]">
        Gaussian Splat Sandbox
      </h1>
      <span className="font-mono text-[10px] px-1.5 py-0.5 rounded border border-[#58c4ff]/35 text-[#58c4ff] uppercase">
        {gpuBackend}
      </span>
    </div>

    {/* Mode Switch */}
    <div className="inline-flex rounded border border-white/15 bg-black/40 p-0.5">
      {([
        { id: 'globe-ab', label: 'Globe A/B' },
        { id: 'ground', label: 'Ground Terrain' },
        { id: 'nebula', label: 'NEBULA VOL' },
      ] as const).map((m) => (
        <button
          key={m.id}
          type="button"
          onClick={() => onSetViewMode(m.id)}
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
          onClick={() => onSelectWorld(i)}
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
        onChange={(e) => onSetCloudCoverage(Number(e.target.value))}
        className="w-20 accent-[#f5b84c]"
      />
    </label>

    {/* Splat Mode (Classic / Hybrid / Full) — Globe A/B edits globeVolumetricSplats independently */}
    <div
      className="inline-flex rounded border border-white/15 bg-black/40 p-0.5"
      title={viewMode === 'globe-ab' ? 'Orbital Globe splat mode (independent of Ground)' : 'Ground & Nebula splat mode'}
    >
      {([
        { id: 'off', label: 'Classic' },
        { id: 'hybrid', label: 'Hybrid' },
        { id: 'full', label: 'Full' },
      ] as readonly { id: VolumetricSplatsMode; label: string }[]).map((sm) => {
        const activeMode = viewMode === 'globe-ab' ? gfx.globeVolumetricSplats : gfx.volumetricSplats;
        return (
          <button
            key={sm.id}
            type="button"
            onClick={() =>
              updateGraphicsSettings(
                viewMode === 'globe-ab'
                  ? { globeVolumetricSplats: sm.id }
                  : { volumetricSplats: sm.id }
              )
            }
            className={`px-2 py-1 rounded text-[10.5px] font-mono uppercase cursor-pointer transition-colors ${
              activeMode === sm.id ? 'bg-[#f5b84c]/20 text-[#f5b84c]' : 'text-slate-400 hover:text-white'
            }`}
          >
            {sm.label}
          </button>
        );
      })}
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

    {/* Live Climate Wind Readout + AUTO / OVR */}
    <div
      className="inline-flex items-center gap-1.5 rounded border border-white/15 bg-black/40 px-1.5 py-0.5 text-[10.5px] font-mono text-slate-300"
      title={`Climate Sim: ${windLabelCompact}`}
    >
      <span className="whitespace-nowrap">
        Wind{' '}
        <strong className={windOverrideEnabled ? 'text-[#f5b84c]' : 'text-emerald-300'}>
          {windOverrideEnabled
            ? `${windOverrideVal.toFixed(2)}×`
            : windBeaufort === 'Vacuum'
              ? 'Vacuum'
              : `${Math.round(windSpeedKmh)} km/h${windCompass !== '—' ? ` ${windCompass}` : ''}`}
        </strong>
      </span>
      <div className="inline-flex rounded border border-white/10 bg-black/50 p-0.5">
        <button
          type="button"
          aria-pressed={!windOverrideEnabled}
          onClick={() => onSetWindOverrideEnabled(false)}
          className={`px-1.5 py-0.5 rounded text-[9.5px] uppercase cursor-pointer transition-colors ${!windOverrideEnabled ? 'bg-emerald-500/20 text-emerald-300' : 'text-slate-400 hover:text-white'}`}
        >
          Auto
        </button>
        <button
          type="button"
          aria-pressed={windOverrideEnabled}
          onClick={() => {
            if (!windOverrideEnabled) onSetWindOverrideVal(Number(autoWindStr.toFixed(2)));
            onSetWindOverrideEnabled(true);
          }}
          className={`px-1.5 py-0.5 rounded text-[9.5px] uppercase cursor-pointer transition-colors ${windOverrideEnabled ? 'bg-[#f5b84c]/20 text-[#f5b84c]' : 'text-slate-400 hover:text-white'}`}
        >
          Ovr
        </button>
      </div>
      <input
        type="range"
        min={0}
        max={1.8}
        step={0.05}
        disabled={!windOverrideEnabled}
        value={windOverrideEnabled ? windOverrideVal : autoWindStr}
        aria-label="Wind strength"
        onChange={(e) => onSetWindOverrideVal(Number(e.target.value))}
        className={`w-16 ${windOverrideEnabled ? 'accent-[#f5b84c] cursor-pointer' : 'accent-emerald-400 opacity-50 cursor-not-allowed'}`}
      />
    </div>

    <button
      type="button"
      aria-pressed={gfx.splatDof}
      onClick={() => updateGraphicsSettings({ splatDof: !gfx.splatDof })}
      className={`px-2 py-1 rounded border text-[10.5px] font-mono uppercase cursor-pointer transition-colors ${gfx.splatDof ? 'border-[#58c4ff]/50 bg-[#58c4ff]/15 text-[#58c4ff]' : 'border-white/15 text-slate-400 hover:text-white'}`}
    >
      DOF {gfx.splatDof ? 'Subtle' : 'Off'}
    </button>

    {/* Aurora Toggle Pill */}
    <div className="inline-flex items-center rounded border border-white/15 bg-black/40 p-0.5" title="Polar & sky aurora intensity">
      <span className="px-1.5 text-[10px] font-mono uppercase text-slate-400">Aurora</span>
      {AURORA_MODES.map((am) => (
        <button key={am.id} type="button" onClick={() => onSetAuroraMode(am.id)}
          className={`px-1.5 py-1 rounded text-[10.5px] font-mono uppercase cursor-pointer transition-colors ${auroraMode === am.id ? 'bg-emerald-500/20 text-emerald-300' : 'text-slate-400 hover:text-white'}`}>
          {am.label}
        </button>
      ))}
    </div>

    {/* Colony Architectural PBR Reference Toggle */}
    {viewMode !== 'nebula' && (
      <div className="inline-flex items-center rounded border border-white/15 bg-black/40 p-0.5" title="Spawn local colony buildings, roads, domes, or bio-chitin architecture">
        <span className="px-1.5 text-[10px] font-mono uppercase text-slate-400">Colony</span>
        {SPLAT_COLONY_MODES.map((cm) => (
          <button
            key={cm.id}
            type="button"
            aria-pressed={colonyMode === cm.id}
            onClick={() => onSetColonyMode(cm.id)}
            className={`px-1.5 py-1 rounded text-[10.5px] font-mono uppercase cursor-pointer transition-colors ${colonyMode === cm.id ? 'bg-[#f5b84c]/20 text-[#f5b84c]' : 'text-slate-400 hover:text-white'}`}
          >
            {cm.label}
          </button>
        ))}
      </div>
    )}

    {/* Celestial Lighting Scenario Pill */}
    {viewMode !== 'nebula' && (
      <div className="inline-flex items-center rounded border border-white/15 bg-black/40 p-0.5" title="Host star spectral type">
        <span className="px-1.5 text-[10px] font-mono uppercase text-slate-400">Star</span>
        {STAR_SPECTRAL_PRESETS.map((sp) => (
          <button
            key={sp.id}
            type="button"
            title={`${sp.spectralType} (${sp.Teff} K)`}
            aria-pressed={starPresetId === sp.id}
            onClick={() => onSetStarPresetId(sp.id)}
            className={`px-1.5 py-1 rounded text-[10.5px] font-mono uppercase cursor-pointer transition-colors ${starPresetId === sp.id ? 'bg-[#58c4ff]/20 text-[#58c4ff]' : 'text-slate-400 hover:text-white'}`}
          >
            {sp.id}
          </button>
        ))}
      </div>
    )}

    {viewMode !== 'nebula' && (
      <div className="inline-flex items-center rounded border border-white/15 bg-black/40 p-0.5" title="Celestial sky lighting scenario">
        <span className="px-1.5 text-[10px] font-mono uppercase text-slate-400">Sky</span>
        {SKY_SCENARIOS.map((sc) => (
          <button
            key={sc.id}
            type="button"
            aria-pressed={lightingScenario === sc.id}
            onClick={() => onSetLightingScenario(sc.id)}
            className={`px-1.5 py-1 rounded text-[10.5px] font-mono uppercase cursor-pointer transition-colors ${lightingScenario === sc.id ? 'bg-[#f5b84c]/20 text-[#f5b84c]' : 'text-slate-400 hover:text-white'}`}
          >
            {sc.label}
          </button>
        ))}
      </div>
    )}

    {/* Lighting / Time of Day */}
    {viewMode === 'globe-ab' ? (
      <div className="inline-flex items-center gap-1">
        {LIGHTING_PRESETS.map((lp) => (
          <button key={lp.id} type="button" onClick={() => onSetLightingPreset(lp.id)}
            className={`px-2 py-1 rounded border text-[10.5px] font-mono uppercase cursor-pointer ${lightingPreset === lp.id ? 'border-[#f5b84c]/50 bg-[#f5b84c]/15 text-[#f5b84c]' : 'border-white/10 text-slate-400 hover:text-white'}`}>
            {lp.label}
          </button>
        ))}
        <button type="button" onClick={onToggleAutoSpin}
          className={`ml-1 px-2 py-1 rounded border text-[10.5px] font-mono uppercase cursor-pointer ${autoSpin ? 'border-[#58c4ff]/50 bg-[#58c4ff]/15 text-[#58c4ff]' : 'border-white/10 text-slate-400 hover:text-white'}`}>
          {autoSpin ? 'Spin On' : 'Spin Off'}
        </button>
      </div>
    ) : viewMode === 'ground' ? (
      <div className="inline-flex items-center gap-2">
        <div className="inline-flex rounded border border-white/15 bg-black/40 p-0.5">
          {([{ id: 'first-person', label: 'First-Person' }, { id: 'overview', label: 'Overview' }] as const).map((cm) => (
            <button key={cm.id} type="button" onClick={() => onSetGroundCamMode(cm.id)}
              className={`px-2 py-1 rounded text-[10.5px] font-mono uppercase cursor-pointer ${groundCamMode === cm.id ? 'bg-[#58c4ff]/20 text-[#58c4ff]' : 'text-slate-400 hover:text-white'}`}>
              {cm.label}
            </button>
          ))}
        </div>
        <label className="inline-flex items-center gap-1.5 text-[10.5px] font-mono text-slate-300">
          Sun {Math.round(timeOfDayDeg)}°
          <input type="range" min={-15} max={195} step={1} value={timeOfDayDeg}
            onChange={(e) => onSetTimeOfDayDeg(Number(e.target.value))} className="w-16 accent-[#f5b84c]" />
        </label>
        <div className="inline-flex rounded border border-white/15 bg-black/40 p-0.5">
          {([{ deg: 34, label: 'Day' }, { deg: -5, label: 'Dusk' }, { deg: -12, label: 'Night' }] as const).map((tod) => (
            <button key={tod.label} type="button" onClick={() => onSetTimeOfDayDeg(tod.deg)}
              className={`px-1.5 py-0.5 rounded text-[10px] font-mono uppercase cursor-pointer transition-colors ${Math.abs(timeOfDayDeg - tod.deg) <= 2 ? 'bg-[#f5b84c]/20 text-[#f5b84c]' : 'text-slate-400 hover:text-white'}`}>
              {tod.label}
            </button>
          ))}
        </div>
      </div>
    ) : null}

    <a
      href="/"
      className="ml-auto px-2.5 py-1 rounded border border-white/15 text-[10.5px] font-mono uppercase text-slate-300 hover:text-white hover:border-white/30"
    >
      ← App
    </a>
  </header>
);
