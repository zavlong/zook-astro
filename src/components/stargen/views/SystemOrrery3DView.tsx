/**
 * Zook Astro — 3D Star System Orrery View Shell
 *
 * Thin UI wrapper pairing `SystemScene3D`, `SystemBodyTooltip`, a collapsible
 * quick-jump hierarchy drawer, and bottom-left playback/camera/layer controls.
 */

import React, { useMemo, useRef, useState } from 'react';
import {
  CircleDot,
  Compass,
  Crosshair,
  Gauge,
  Pause,
  Play,
  Sparkles,
  X,
} from 'lucide-react';
import type {
  RealisticPlanetBody,
  RealisticStarSystemResult,
} from '../../../core/data/starSystemData';
import type { PlanetClaimInfo } from '../rendering/OrbitalStation3D';
import type { SelectedMapEntity } from '../types';
import {
  formatSpeedDaysPerSec,
  sliderToSpeed,
  speedToSlider,
} from '../math/kepler';
import {
  type BlackHoleTimeDilationState,
  formatDilationFactor,
  formatEffectiveSpeedDaysPerSec,
} from '../math/blackHolePhysics';
import {
  type System3DScaleMode,
  buildSystem3DBlueprint,
} from '../generation/system3DLayoutGen';
import {
  type HoveredSystemBody,
  type System3DCameraPreset,
  SystemScene3D,
} from '../rendering/SystemScene3D';
import { SystemBodyTooltip } from '../ui/SystemBodyTooltip';
import {
  type ActiveHierarchyPlanetTarget,
  type ResolvedActivePlanet,
  SystemHierarchyPanel,
} from '../ui/SystemHierarchyPanel';
import type { PlanetarySurfaceTarget } from '../../surface/PlanetarySurfaceApp';

export interface SystemOrrery3DViewProps {
  systemResult: RealisticStarSystemResult;
  selectedEntity: SelectedMapEntity | null;
  setSelectedEntity: React.Dispatch<React.SetStateAction<SelectedMapEntity | null>>;
  trackedTarget: SelectedMapEntity | null;
  setTrackedTarget: React.Dispatch<React.SetStateAction<SelectedMapEntity | null>>;
  isPlaying: boolean;
  setIsPlaying: React.Dispatch<React.SetStateAction<boolean>>;
  speed: number;
  setSpeed: React.Dispatch<React.SetStateAction<number>>;
  showUI?: boolean;
  showQuickJump?: boolean;
  setShowQuickJump?: React.Dispatch<React.SetStateAction<boolean>>;
  setActiveHierarchyPlanet?: React.Dispatch<React.SetStateAction<ActiveHierarchyPlanetTarget | null>>;
  resolvedActivePlanet?: ResolvedActivePlanet | null;
  onOpenSurfaceGen?: (target: PlanetarySurfaceTarget) => void;
  getPlanetClaimInfo?: (
    b: RealisticPlanetBody,
    zoneIdx: number,
    bIdx: number,
    moonIdx?: number
  ) => PlanetClaimInfo | null;
}

export const SystemOrrery3DView: React.FC<SystemOrrery3DViewProps> = ({
  systemResult,
  selectedEntity,
  setSelectedEntity,
  trackedTarget,
  setTrackedTarget,
  isPlaying,
  setIsPlaying,
  speed,
  setSpeed,
  showUI = true,
  showQuickJump: propsShowQuickJump,
  setShowQuickJump: propsSetShowQuickJump,
  setActiveHierarchyPlanet: propsSetActiveHierarchyPlanet,
  resolvedActivePlanet: propsResolvedActivePlanet,
  onOpenSurfaceGen,
  getPlanetClaimInfo,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [scaleMode, setScaleMode] = useState<System3DScaleMode>('true');
  const [cameraPreset, setCameraPreset] = useState<System3DCameraPreset>('oblique');
  const [presetNonce, setPresetNonce] = useState<number>(0);
  const [showOrbits, setShowOrbits] = useState<boolean>(true);
  const [showBelts, setShowBelts] = useState<boolean>(true);
  const [showHZ, setShowHZ] = useState<boolean>(true);
  const [localShowQuickJump, setLocalShowQuickJump] = useState<boolean>(true);
  const [localActivePlanet, setLocalActivePlanet] = useState<ActiveHierarchyPlanetTarget | null>(null);
  const [hoveredBody, setHoveredBody] = useState<HoveredSystemBody | null>(null);
  const [bhDilation, setBhDilation] = useState<BlackHoleTimeDilationState | null>(null);

  const showQuickJump = propsShowQuickJump !== undefined ? propsShowQuickJump : localShowQuickJump;
  const setShowQuickJump = propsSetShowQuickJump || setLocalShowQuickJump;
  const setActiveHierarchyPlanet = propsSetActiveHierarchyPlanet || setLocalActivePlanet;

  const resolvedActivePlanet = useMemo<ResolvedActivePlanet | null>(() => {
    if (propsResolvedActivePlanet !== undefined) return propsResolvedActivePlanet;
    const target = localActivePlanet;
    if (target) {
      const z = systemResult.zones[target.zoneIdx];
      const b = z?.bodies[target.bodyIdx];
      if (z && b && b.kind === 'planet') {
        const m = target.kind === 'moon' && target.moonIdx !== undefined ? b.moons[target.moonIdx] : null;
        return {
          kind: m ? 'moon' : 'planet',
          zoneIdx: target.zoneIdx,
          bodyIdx: target.bodyIdx,
          moonIdx: m ? target.moonIdx : undefined,
          zone: z,
          planet: b,
          moon: m,
        };
      }
    }
    for (let zi = 0; zi < systemResult.zones.length; zi++) {
      const z = systemResult.zones[zi];
      const bi = z.bodies.findIndex((b) => b.kind === 'planet');
      if (bi >= 0) {
        const b = z.bodies[bi];
        if (b.kind === 'planet') {
          return { kind: 'planet', zoneIdx: zi, bodyIdx: bi, zone: z, planet: b, moon: null };
        }
      }
    }
    return null;
  }, [propsResolvedActivePlanet, localActivePlanet, systemResult]);

  const blueprint = useMemo(
    () => buildSystem3DBlueprint(systemResult, scaleMode),
    [systemResult, scaleMode]
  );

  const trackedLabel = useMemo(() => {
    if (!trackedTarget) return null;
    if (trackedTarget.kind === 'star') {
      const s = blueprint.stars[trackedTarget.starIdx];
      return s ? `Star ${s.label}` : 'Star';
    }
    if (trackedTarget.kind === 'planet') {
      const z = blueprint.zones[trackedTarget.zoneIdx];
      const p = z?.planets.find((pl) => pl.bodyIdx === trackedTarget.bodyIdx);
      return p ? p.label : 'Planet';
    }
    if (trackedTarget.kind === 'moon') {
      const z = blueprint.zones[trackedTarget.zoneIdx];
      const p = z?.planets.find((pl) => pl.bodyIdx === trackedTarget.bodyIdx);
      const m = p?.moons.find((mn) => mn.moonIdx === trackedTarget.moonIdx);
      return m?.moon.name || 'Moon';
    }
    if (trackedTarget.kind === 'station') {
      const z = blueprint.zones[trackedTarget.zoneIdx];
      const p = z?.planets.find((pl) => pl.bodyIdx === trackedTarget.bodyIdx);
      if (trackedTarget.moonIdx !== undefined) {
        const m = p?.moons.find((mn) => mn.moonIdx === trackedTarget.moonIdx);
        return `Station (${m?.moon.name || 'Moon'})`;
      }
      return `Station (${p?.label || 'Planet'})`;
    }
    return null;
  }, [trackedTarget, blueprint]);

  return (
    <div
      ref={containerRef}
      className="relative flex-1 w-full h-full min-h-[420px] rounded-xl overflow-hidden bg-[#02040b]"
    >
      <SystemScene3D
        systemResult={systemResult}
        blueprint={blueprint}
        scaleMode={scaleMode}
        isPlaying={isPlaying}
        speedDaysPerSec={speed}
        showOrbits={showOrbits}
        showBelts={showBelts}
        showHZ={showHZ}
        selectedEntity={selectedEntity}
        trackedTarget={trackedTarget}
        cameraPreset={cameraPreset}
        presetNonce={presetNonce}
        onHoverBody={setHoveredBody}
        onSelectEntity={(ent) => setSelectedEntity(ent)}
        onTrackEntity={(ent) => setTrackedTarget(ent)}
        onClearTrack={() => setTrackedTarget(null)}
        getPlanetClaimInfo={getPlanetClaimInfo}
        onTimeDilationChange={setBhDilation}
      />

      <SystemBodyTooltip body={hoveredBody} containerRef={containerRef} />

      {/* Shared Left-Hand Collapsible System Hierarchy Quick-Jump Panel (matches 2D Orrery) */}
      <SystemHierarchyPanel
        systemResult={systemResult}
        showQuickJump={showQuickJump}
        setShowQuickJump={setShowQuickJump}
        selectedEntity={selectedEntity}
        setSelectedEntity={setSelectedEntity}
        trackedTarget={trackedTarget}
        setTrackedTarget={setTrackedTarget}
        setActiveHierarchyPlanet={setActiveHierarchyPlanet}
        resolvedActivePlanet={resolvedActivePlanet}
        onZoomToEntity={(ent) => {
          if (ent.kind === 'belt') setSelectedEntity(ent);
          else setTrackedTarget(ent);
        }}
        onTrackEntity={(ent) => setTrackedTarget(ent)}
        onResetView={() => {
          setTrackedTarget(null);
          setPresetNonce((n) => n + 1);
        }}
        onOpenSurfaceGen={onOpenSurfaceGen}
        getPlanetClaimInfo={getPlanetClaimInfo}
      />

      {/* Gravitational Time Dilation Banner when zoomed near a Black Hole */}
      {bhDilation?.active && isPlaying && (
        <div
          className="absolute top-3 left-1/2 -translate-x-1/2 z-20 flex items-center gap-2 px-3 py-1 rounded-full bg-violet-950/88 border border-amber-400/55 text-amber-100 text-[10.5px] font-mono shadow-xl backdrop-blur-md pointer-events-none"
          title="Schwarzschild gravitational time dilation: orbital time accelerates relative to your local clock near the event horizon."
        >
          <span className="w-1.5 h-1.5 rounded-full bg-amber-400 animate-pulse" />
          <span className="font-bold text-amber-300">
            GR Time Dilation {formatDilationFactor(bhDilation.factor)}
          </span>
          <span className="text-violet-300/80">&bull;</span>
          <span className="text-slate-200 tabular-nums">
            d&tau;/dt {bhDilation.properRate < 0.01 ? '< 0.01' : bhDilation.properRate.toFixed(2)}
          </span>
          <span className="text-violet-300/80">&bull;</span>
          <span className="text-amber-200 font-bold tabular-nums">
            {formatEffectiveSpeedDaysPerSec(speed * bhDilation.factor)}
          </span>
        </div>
      )}

      {/* Active Tracking & Planetary Nebula Pills */}
      {showUI && (trackedLabel || systemResult.planetaryNebula) && (
        <div className="absolute top-3 right-3 z-20 flex flex-col items-end gap-1.5">
          {trackedLabel && (
            <div className="flex items-center gap-2 px-3 py-1 rounded-full bg-cyan-950/90 border border-cyan-500/60 text-cyan-200 text-[10.5px] font-mono shadow-xl backdrop-blur-md">
              <Crosshair className="w-3 h-3 text-cyan-400" />
              <span>Tracking: <strong>{trackedLabel}</strong></span>
              <button
                type="button"
                onClick={() => setTrackedTarget(null)}
                className="hover:text-white cursor-pointer"
                title="Clear tracking lock"
              >
                <X className="w-3 h-3" />
              </button>
            </div>
          )}
          {systemResult.planetaryNebula && (
            <div
              className="flex items-center gap-2 px-3 py-1 rounded-full border text-cyan-100 text-[10.5px] font-mono shadow-xl backdrop-blur-md"
              style={{
                borderColor: `${systemResult.planetaryNebula.innerColorHex}88`,
                background: `linear-gradient(135deg, ${systemResult.planetaryNebula.innerColorHex}28, ${systemResult.planetaryNebula.outerColorHex}22 70%, rgba(2,6,23,0.9))`,
              }}
              title={`Host: Star ${systemResult.planetaryNebula.hostStarLabel} (${systemResult.planetaryNebula.hostRemnantClass}) • Expansion ${systemResult.planetaryNebula.expansionKmS.toLocaleString()} km/s • Age ${systemResult.planetaryNebula.ageKyr.toFixed(1)} kyr`}
            >
              <Sparkles className="w-3 h-3 text-cyan-300" />
              <span>
                {systemResult.planetaryNebula.kind === 'supernova-remnant'
                  ? 'Remnant Nebula'
                  : 'Planetary Nebula'}{' '}
                &bull; <strong>{systemResult.planetaryNebula.name}</strong> &bull;{' '}
                {systemResult.planetaryNebula.radiusLy.toFixed(2)} ly
              </span>
            </div>
          )}
        </div>
      )}

      {/* Bottom-Left Floating 3D Controls Bar */}
      {showUI && (
        <div
          className={`absolute bottom-4 ${
            showQuickJump ? 'left-[19rem] sm:left-[21rem]' : 'left-4'
          } z-20 flex flex-wrap items-center gap-1.5 bg-slate-950/88 backdrop-blur-md p-1.5 rounded-xl border border-slate-800 text-[10px] font-mono shadow-2xl transition-all`}
        >
          <button
            type="button"
            onClick={() => setIsPlaying((v) => !v)}
            className={`px-2 py-1 rounded-lg flex items-center gap-1 transition cursor-pointer ${
              isPlaying
                ? 'bg-cyan-950/90 text-cyan-200 border border-cyan-600/80 font-bold'
                : 'text-slate-300 hover:bg-slate-800 border border-transparent'
            }`}
            title="Play / Pause orbital simulation"
          >
            {isPlaying ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
            <span>{isPlaying ? 'Pause' : 'Play'}</span>
          </button>

          <div
            className="flex items-center gap-1.5 bg-slate-900/90 px-2 py-1 rounded-lg border border-slate-800"
            title="Orbital speed (1–1000 Earth days per second)"
          >
            <Gauge className="w-3 h-3 text-sky-400 shrink-0" />
            <input
              type="range"
              min={0}
              max={1}
              step={0.005}
              value={speedToSlider(speed)}
              onChange={(e) => setSpeed(sliderToSpeed(parseFloat(e.target.value)))}
              aria-label="Orbital speed in Earth days per second"
              className="w-20 sm:w-24 h-1 accent-sky-400 cursor-pointer"
            />
            {isPlaying && bhDilation?.active ? (
              <span
                className="flex items-center gap-1 tabular-nums"
                title={`Base speed ${formatSpeedDaysPerSec(speed)} × ${formatDilationFactor(bhDilation.factor)} gravitational time dilation near Star ${bhDilation.bhLabel}`}
              >
                <span className="text-amber-300 font-bold min-w-[54px] text-right">
                  {formatEffectiveSpeedDaysPerSec(speed * bhDilation.factor)}
                </span>
                <span className="px-1 py-0.5 rounded bg-violet-950/90 border border-amber-400/50 text-[9px] font-bold text-amber-300">
                  GR {formatDilationFactor(bhDilation.factor)}
                </span>
              </span>
            ) : (
              <span className="text-sky-300 font-bold tabular-nums min-w-[54px] text-right">
                {formatSpeedDaysPerSec(speed)}
              </span>
            )}
          </div>

          <div className="h-4 w-px bg-slate-800 mx-0.5" />

          {([
            { id: 'oblique', label: 'Oblique' },
            { id: 'top', label: 'Top-Down' },
            { id: 'edge', label: 'Edge-On' },
          ] as const).map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => {
                setCameraPreset(p.id);
                setPresetNonce((n) => n + 1);
              }}
              className={`px-2 py-1 rounded-lg cursor-pointer transition ${
                cameraPreset === p.id
                  ? 'text-cyan-200 bg-cyan-950/80 border border-cyan-600/80 font-bold'
                  : 'text-slate-400 hover:text-white hover:bg-slate-800 border border-transparent'
              }`}
            >
              {p.label}
            </button>
          ))}

          <div className="h-4 w-px bg-slate-800 mx-0.5" />

          <button
            type="button"
            onClick={() => setShowOrbits((v) => !v)}
            className={`px-2 py-1 rounded-lg cursor-pointer flex items-center gap-1 transition ${
              showOrbits
                ? 'text-sky-200 bg-sky-950/70 border border-sky-700/80'
                : 'text-slate-500 hover:text-slate-200 border border-transparent'
            }`}
          >
            <Compass className="w-3 h-3" />
            <span>Orbits</span>
          </button>
          <button
            type="button"
            onClick={() => setShowBelts((v) => !v)}
            className={`px-2 py-1 rounded-lg cursor-pointer flex items-center gap-1 transition ${
              showBelts
                ? 'text-amber-200 bg-amber-950/70 border border-amber-700/80'
                : 'text-slate-500 hover:text-slate-200 border border-transparent'
            }`}
          >
            <Sparkles className="w-3 h-3" />
            <span>Belts</span>
          </button>
          <button
            type="button"
            onClick={() => setShowHZ((v) => !v)}
            title="Toggle Water (green) & Ammonia (blue) Habitable Zones + Snow Line"
            className={`px-2 py-1 rounded-lg cursor-pointer flex items-center gap-1 transition ${
              showHZ
                ? 'text-emerald-200 bg-emerald-950/70 border border-emerald-700/80'
                : 'text-slate-500 hover:text-slate-200 border border-transparent'
            }`}
          >
            <CircleDot className="w-3 h-3" />
            <span>HZ</span>
            <span className="flex items-center gap-0.5 ml-0.5" aria-hidden="true">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
              <span className="w-1.5 h-1.5 rounded-full bg-blue-400" />
            </span>
          </button>

          <div className="flex items-center gap-0.5 bg-slate-900/90 p-0.5 rounded-lg border border-slate-800">
            {([
              {
                id: 'true',
                label: 'Linear',
                title: 'Linear scale — proportional AU distances and sphere sizes (1 R☉ ≈ 109 R⊕)',
              },
              {
                id: 'sqrt',
                label: 'Sqrt',
                title: 'Quadratic / square-root scale — distances ∝ √a and sphere sizes ∝ √R',
              },
              {
                id: 'compressed',
                label: 'Log',
                title: 'Logarithmic scale — compressed distances and sphere sizes',
              },
            ] as const).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setScaleMode(opt.id)}
                title={opt.title}
                className={`px-1.5 py-0.5 rounded cursor-pointer transition ${
                  scaleMode === opt.id
                    ? 'bg-sky-600 text-white font-bold'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div className="h-4 w-px bg-slate-800 mx-0.5 hidden lg:block" />
          <span
            className="px-1.5 text-[9.5px] text-slate-500 hidden lg:inline"
            title="Hold Shift for 2.4× boost"
          >
            WASD &bull; Q/E &bull; R/F
          </span>
        </div>
      )}
    </div>
  );
};
