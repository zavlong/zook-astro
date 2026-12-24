/**
 * Zook Astro — 3D Star System Orrery View Shell
 *
 * Thin UI wrapper pairing `SystemScene3D`, `SystemBodyTooltip`, a collapsible
 * quick-jump hierarchy drawer, and bottom-left playback/camera/layer controls.
 */

import React, { useMemo, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  CircleDot,
  Compass,
  Crosshair,
  Disc,
  Globe,
  ListTree,
  Pause,
  Play,
  Sparkles,
  X,
} from 'lucide-react';
import type { RealisticStarSystemResult } from '../../../core/data/starSystemData';
import type { SelectedMapEntity } from '../types';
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
  onOpenSurfaceGen?: (target: PlanetarySurfaceTarget) => void;
}

const SPEED_OPTIONS = [
  { label: '0.2×', value: 0.2 },
  { label: '1×', value: 1 },
  { label: '5×', value: 5 },
  { label: '25×', value: 25 },
];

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
  onOpenSurfaceGen,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [scaleMode, setScaleMode] = useState<System3DScaleMode>('true');
  const [cameraPreset, setCameraPreset] = useState<System3DCameraPreset>('oblique');
  const [presetNonce, setPresetNonce] = useState<number>(0);
  const [showOrbits, setShowOrbits] = useState<boolean>(true);
  const [showBelts, setShowBelts] = useState<boolean>(true);
  const [showHZ, setShowHZ] = useState<boolean>(true);
  const [showTree, setShowTree] = useState<boolean>(false);
  const [hoveredBody, setHoveredBody] = useState<HoveredSystemBody | null>(null);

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
        speedMultiplier={speed}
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
      />

      <SystemBodyTooltip body={hoveredBody} containerRef={containerRef} />

      {/* Left Collapsible Quick-Jump System Hierarchy Drawer */}
      {showUI && (
        <div className="absolute top-3 left-3 z-20 flex items-start gap-1.5">
          <button
            type="button"
            onClick={() => setShowTree((v) => !v)}
            className="px-2 py-1.5 rounded-lg bg-slate-950/88 hover:bg-slate-900 border border-slate-700/80 text-sky-300 text-[10.5px] font-mono font-bold flex items-center gap-1 shadow-xl backdrop-blur-md cursor-pointer"
            title="Toggle System Hierarchy Quick-Jump"
          >
            <ListTree className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">System Tree</span>
            {showTree ? <ChevronLeft className="w-3 h-3" /> : <ChevronRight className="w-3 h-3" />}
          </button>

          {showTree && (
            <div className="w-64 max-h-[65vh] overflow-y-auto custom-scrollbar rounded-xl bg-slate-950/92 border border-slate-800 backdrop-blur-md shadow-2xl p-2.5 text-[11px] font-mono flex flex-col gap-2">
              <div className="text-[10px] uppercase tracking-wider text-slate-400 font-bold border-b border-slate-800 pb-1">
                {systemResult.step1?.name || 'Star System'} &bull; {systemResult.hierarchy.archName}
              </div>

              {/* Stars */}
              <div className="flex flex-col gap-1">
                {blueprint.stars.map((s) => (
                  <div
                    key={s.label}
                    className="flex items-center justify-between gap-1 px-1.5 py-1 rounded bg-slate-900/80 hover:bg-slate-800 border border-slate-800/80"
                  >
                    <button
                      type="button"
                      onClick={() => setSelectedEntity({ kind: 'star', starIdx: s.starIdx })}
                      className="flex items-center gap-1.5 min-w-0 flex-1 text-left cursor-pointer"
                    >
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: s.colorHex, boxShadow: `0 0 6px ${s.colorHex}` }}
                      />
                      <span className="text-slate-100 truncate font-semibold">Star {s.label}</span>
                      <span className="text-[9.5px] text-slate-400 truncate">
                        {s.star.spectralType}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setTrackedTarget({ kind: 'star', starIdx: s.starIdx })}
                      className="p-0.5 text-slate-400 hover:text-cyan-300 cursor-pointer"
                      title="Track Star"
                    >
                      <Crosshair className="w-3 h-3" />
                    </button>
                  </div>
                ))}
              </div>

              {/* Zones & Planets */}
              {blueprint.zones.map((z) => (
                <div key={z.title} className="flex flex-col gap-1 pt-1 border-t border-slate-800/70">
                  <div className="text-[9.5px] uppercase text-sky-400 font-bold">{z.title}</div>
                  {z.planets.map((p) => (
                    <div
                      key={`${z.zoneIdx}-${p.bodyIdx}`}
                      className="flex items-center justify-between gap-1 px-1.5 py-1 rounded hover:bg-slate-900 border border-transparent hover:border-slate-800"
                    >
                      <button
                        type="button"
                        onClick={() =>
                          setSelectedEntity({ kind: 'planet', zoneIdx: p.zoneIdx, bodyIdx: p.bodyIdx })
                        }
                        className="flex items-center gap-1.5 min-w-0 flex-1 text-left cursor-pointer"
                      >
                        <span
                          className="w-2.5 h-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: p.baseColorHex }}
                        />
                        <span className="text-slate-200 truncate">{p.label}</span>
                        {p.habitableKind === 'water' && (
                          <span
                            className="w-1.5 h-1.5 rounded-full bg-emerald-400 shrink-0"
                            title="Water Habitable Zone world"
                          />
                        )}
                        {p.habitableKind === 'ammonia' && (
                          <span
                            className="w-1.5 h-1.5 rounded-full bg-blue-400 shrink-0"
                            title="Ammonia (NH₃-H₂O) Habitable Zone world"
                          />
                        )}
                      </button>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() =>
                            setTrackedTarget({
                              kind: 'planet',
                              zoneIdx: p.zoneIdx,
                              bodyIdx: p.bodyIdx,
                            })
                          }
                          className="p-0.5 text-slate-400 hover:text-cyan-300 cursor-pointer"
                          title="Track Planet"
                        >
                          <Crosshair className="w-3 h-3" />
                        </button>
                        {onOpenSurfaceGen && (
                          <button
                            type="button"
                            onClick={() => {
                              const zoneData = systemResult.zones[p.zoneIdx];
                              onOpenSurfaceGen({
                                planet: p.planet,
                                zone: zoneData,
                                stars: systemResult.hierarchy.stars,
                              });
                            }}
                            className="p-0.5 text-slate-400 hover:text-emerald-300 cursor-pointer"
                            title="Explore Planet Surface"
                          >
                            <Globe className="w-3 h-3" />
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                  {z.belts.map((b) => (
                    <div
                      key={`${z.zoneIdx}-b-${b.bodyIdx}`}
                      className="flex items-center gap-1.5 px-1.5 py-0.5 text-[10px] text-slate-400"
                    >
                      <Disc className="w-2.5 h-2.5 text-slate-500" />
                      <span className="truncate">{b.label}</span>
                    </div>
                  ))}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Active Tracking Pill */}
      {showUI && trackedLabel && (
        <div className="absolute top-3 right-3 z-20 flex items-center gap-2 px-3 py-1 rounded-full bg-cyan-950/90 border border-cyan-500/60 text-cyan-200 text-[10.5px] font-mono shadow-xl backdrop-blur-md">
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

      {/* Bottom-Left Floating 3D Controls Bar */}
      {showUI && (
        <div className="absolute bottom-4 left-4 z-20 flex flex-wrap items-center gap-1.5 bg-slate-950/88 backdrop-blur-md p-1.5 rounded-xl border border-slate-800 text-[10px] font-mono shadow-2xl">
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

          <div className="flex items-center gap-0.5 bg-slate-900/90 p-0.5 rounded-lg border border-slate-800">
            {SPEED_OPTIONS.map((opt) => (
              <button
                key={opt.label}
                type="button"
                onClick={() => setSpeed(opt.value)}
                className={`px-1.5 py-0.5 rounded cursor-pointer transition ${
                  Math.abs(speed - opt.value) < 0.05
                    ? 'bg-sky-600 text-white font-bold'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                {opt.label}
              </button>
            ))}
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
