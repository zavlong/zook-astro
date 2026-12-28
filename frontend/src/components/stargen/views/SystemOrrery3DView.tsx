/**
 * Zook Astro — 3D Star System Orrery View Shell (Observatory UI)
 *
 * Thin UI wrapper pairing WebGPU `SystemScene3D`, `SystemBodyTooltip`, a
 * collapsible quick-jump hierarchy `GlassDrawer`, Observatory bottom-left
 * camera/layer controls, and bottom-right GPU backend badge.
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
  Target,
  X,
} from 'lucide-react';
import {
  type RealisticPlanetBody,
  type RealisticStarSystemResult,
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
import {
  ColonizationBadgesOverlay,
  type ProjectedBadgePos,
} from '../ui/ColonizationBadges3D';
import type { ColonizationOverlayController } from '../ui/useColonizationOverlay';
import type { PlanetarySurfaceTarget } from '../../surface/PlanetarySurfaceApp';
import { Badge, Button, GpuBackendBadge } from '../../ui';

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
  setActiveHierarchyPlanet?: React.Dispatch<
    React.SetStateAction<ActiveHierarchyPlanetTarget | null>
  >;
  resolvedActivePlanet?: ResolvedActivePlanet | null;
  onOpenSurfaceGen?: (target: PlanetarySurfaceTarget) => void;
  getPlanetClaimInfo?: (
    b: RealisticPlanetBody,
    zoneIdx: number,
    bIdx: number,
    moonIdx?: number
  ) => PlanetClaimInfo | null;
  colonizationOverlay?: ColonizationOverlayController;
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
  colonizationOverlay,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const badgePositionsRef = useRef<Map<string, ProjectedBadgePos>>(new Map());
  const [scaleMode, setScaleMode] = useState<System3DScaleMode>('true');
  const [cameraPreset, setCameraPreset] = useState<System3DCameraPreset>('oblique');
  const [presetNonce, setPresetNonce] = useState<number>(0);
  const [showOrbits, setShowOrbits] = useState<boolean>(true);
  const [showBelts, setShowBelts] = useState<boolean>(true);
  const [showHZ, setShowHZ] = useState<boolean>(true);
  const [localShowQuickJump, setLocalShowQuickJump] = useState<boolean>(true);
  const [localActivePlanet, setLocalActivePlanet] =
    useState<ActiveHierarchyPlanetTarget | null>(null);
  const [hoveredBody, setHoveredBody] = useState<HoveredSystemBody | null>(null);
  const [bhDilation, setBhDilation] = useState<BlackHoleTimeDilationState | null>(null);
  const [orreryBackend, setOrreryBackend] = useState<'webgpu' | 'webgl2' | null>(null);

  const showQuickJump =
    propsShowQuickJump !== undefined ? propsShowQuickJump : localShowQuickJump;
  const setShowQuickJump = propsSetShowQuickJump || setLocalShowQuickJump;
  const setActiveHierarchyPlanet =
    propsSetActiveHierarchyPlanet || setLocalActivePlanet;

  const resolvedActivePlanet = useMemo<ResolvedActivePlanet | null>(() => {
    if (propsResolvedActivePlanet !== undefined) return propsResolvedActivePlanet;
    const target = localActivePlanet;
    if (target) {
      const z = systemResult.zones[target.zoneIdx];
      const b = z?.bodies[target.bodyIdx];
      if (z && b && b.kind === 'planet') {
        const m =
          target.kind === 'moon' && target.moonIdx !== undefined
            ? b.moons[target.moonIdx]
            : null;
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
    <div ref={containerRef} className="relative w-full h-full overflow-hidden bg-canvas">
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
        onBackendReady={setOrreryBackend}
        colonizationOverlay={colonizationOverlay}
        badgePositionsRef={badgePositionsRef}
      />

      {colonizationOverlay && (
        <ColonizationBadgesOverlay
          active={colonizationOverlay.active}
          bestFit={colonizationOverlay.bestFit}
          resultsMap={colonizationOverlay.resultsMap}
          targetsMap={colonizationOverlay.targetsMap}
          positionsRef={badgePositionsRef}
          pinnedKey={colonizationOverlay.pinnedKey}
          onHoverKey={colonizationOverlay.setHoveredKey}
          onPinKey={colonizationOverlay.setPinnedKey}
        />
      )}

      <SystemBodyTooltip body={hoveredBody} containerRef={containerRef} />

      <SystemHierarchyPanel
        systemResult={systemResult}
        showQuickJump={showQuickJump}
        setShowQuickJump={setShowQuickJump}
        showUI={showUI}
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

      {/* Gravitational Time Dilation Pill */}
      {bhDilation?.active && isPlaying && (
        <div
          className="pointer-events-none absolute top-[calc(var(--zk-hud-inset)+44px)] left-1/2 -translate-x-1/2 z-20 flex items-center gap-2 px-3 py-1 rounded-full zk-overlay-panel text-[11px] font-mono text-ink"
          title="Schwarzschild gravitational time dilation near the event horizon."
        >
          <span className="size-1.5 rounded-full bg-accent animate-pulse" />
          <span className="font-semibold text-accent">
            GR {formatDilationFactor(bhDilation.factor)}
          </span>
          <span className="text-ink-3">&bull;</span>
          <span className="zk-num text-ink-2">
            d&tau;/dt {bhDilation.properRate < 0.01 ? '< 0.01' : bhDilation.properRate.toFixed(2)}
          </span>
          <span className="text-ink-3">&bull;</span>
          <span className="zk-num text-accent font-semibold">
            {formatEffectiveSpeedDaysPerSec(speed * bhDilation.factor)}
          </span>
        </div>
      )}

      {/* Top-Right Active Tracking & Planetary Nebula Telemetry Pills */}
      {showUI && (trackedLabel || systemResult.planetaryNebula) && (
        <div className="absolute top-[var(--zk-hud-inset)] right-[var(--zk-hud-inset)] z-20 flex flex-col items-end gap-1.5">
          {trackedLabel && (
            <div className="flex items-center gap-2 px-2.5 py-1 rounded-md zk-overlay-panel text-[11px] font-mono text-ink">
              <Crosshair className="size-3.5 text-signal" />
              <span>
                Tracking: <strong className="text-signal">{trackedLabel}</strong>
              </span>
              <button
                type="button"
                onClick={() => setTrackedTarget(null)}
                className="text-ink-3 hover:text-ink cursor-pointer"
                title="Clear tracking lock"
                aria-label="Clear tracking lock"
              >
                <X className="size-3.5" />
              </button>
            </div>
          )}
          {systemResult.planetaryNebula && (
            <div
              className="flex items-center gap-2 px-2.5 py-1 rounded-md zk-overlay-panel text-[11px] font-mono text-ink-2"
              title={`Host: Star ${systemResult.planetaryNebula.hostStarLabel} (${systemResult.planetaryNebula.hostRemnantClass}) • Expansion ${systemResult.planetaryNebula.expansionKmS.toLocaleString()} km/s • Age ${systemResult.planetaryNebula.ageKyr.toFixed(1)} kyr`}
            >
              <Sparkles className="size-3.5 text-accent" />
              <span>
                {systemResult.planetaryNebula.kind === 'supernova-remnant'
                  ? 'Remnant Nebula'
                  : 'Planetary Nebula'}{' '}
                &bull; <strong className="text-ink">{systemResult.planetaryNebula.name}</strong> &bull;{' '}
                <span className="zk-num">{systemResult.planetaryNebula.radiusLy.toFixed(2)} ly</span>
              </span>
            </div>
          )}
        </div>
      )}

      {/* Bottom-Left Floating 3D Observatory Controls Bar */}
      {showUI && (
        <div
          className="absolute z-20 flex flex-wrap items-center gap-1 zk-overlay-panel p-1 text-[11px] font-mono transition-[left] duration-200 ease-out"
          style={{
            left: showQuickJump ? 'calc(var(--zk-drawer-w) + 24px)' : 'var(--zk-hud-inset)',
            bottom: 'var(--zk-hud-inset)',
          }}
        >
          <Button
            variant="ghost"
            size="sm"
            aria-pressed={isPlaying}
            onClick={() => setIsPlaying((v) => !v)}
            icon={isPlaying ? <Pause className="size-3.5" /> : <Play className="size-3.5" />}
            title="Play / Pause orbital simulation"
          >
            {isPlaying ? 'Pause' : 'Play'}
          </Button>

          <div
            className="flex items-center gap-1.5 bg-surface-2 px-2 py-1 rounded-sm border border-line"
            title="Orbital speed (1–1000 Earth days per second)"
          >
            <Gauge className="size-3.5 text-signal shrink-0" />
            <input
              type="range"
              min={0}
              max={1}
              step={0.005}
              value={speedToSlider(speed)}
              onChange={(e) => setSpeed(sliderToSpeed(parseFloat(e.target.value)))}
              aria-label="Orbital speed in Earth days per second"
              className="w-20 sm:w-24 cursor-pointer"
            />
            {isPlaying && bhDilation?.active ? (
              <span className="flex items-center gap-1 zk-num">
                <span className="text-accent font-semibold min-w-[52px] text-right">
                  {formatEffectiveSpeedDaysPerSec(speed * bhDilation.factor)}
                </span>
                <Badge tone="accent" variant="outline">
                  GR {formatDilationFactor(bhDilation.factor)}
                </Badge>
              </span>
            ) : (
              <span className="text-signal font-semibold zk-num min-w-[52px] text-right">
                {formatSpeedDaysPerSec(speed)}
              </span>
            )}
          </div>

          <div className="h-4 w-px bg-line mx-0.5" />

          {(
            [
              { id: 'oblique', label: 'Oblique' },
              { id: 'top', label: 'Top-Down' },
              { id: 'edge', label: 'Edge-On' },
            ] as const
          ).map((p) => (
            <Button
              key={p.id}
              variant="ghost"
              size="xs"
              aria-pressed={cameraPreset === p.id}
              onClick={() => {
                setCameraPreset(p.id);
                setPresetNonce((n) => n + 1);
              }}
            >
              {p.label}
            </Button>
          ))}

          <div className="h-4 w-px bg-line mx-0.5" />

          <Button
            variant="ghost"
            size="xs"
            aria-pressed={showOrbits}
            onClick={() => setShowOrbits((v) => !v)}
            icon={<Compass className="size-3" />}
          >
            Orbits
          </Button>
          <Button
            variant="ghost"
            size="xs"
            aria-pressed={showBelts}
            onClick={() => setShowBelts((v) => !v)}
            icon={<Sparkles className="size-3" />}
          >
            Belts
          </Button>
          <Button
            variant="ghost"
            size="xs"
            aria-pressed={showHZ}
            onClick={() => setShowHZ((v) => !v)}
            title="Toggle Water (green) & Ammonia (blue) Habitable Zones + Snow Line"
            icon={<CircleDot className="size-3" />}
          >
            <span>HZ</span>
            <span className="flex items-center gap-0.5 ml-0.5" aria-hidden="true">
              <span className="size-1.5 rounded-full bg-ok" />
              <span className="size-1.5 rounded-full bg-signal" />
            </span>
          </Button>
          {colonizationOverlay && (
            <Button
              variant={colonizationOverlay.active ? 'accent' : 'ghost'}
              size="xs"
              aria-pressed={colonizationOverlay.active}
              onClick={() => colonizationOverlay.setActive((v) => !v)}
              title="Toggle Colonization Suitability & Efficiency Overlay"
              icon={<Target className="size-3" />}
            >
              Suitability
            </Button>
          )}

          <div className="flex items-center gap-0.5 bg-surface-2 p-0.5 rounded-sm border border-line">
            {(
              [
                {
                  id: 'true',
                  label: 'Linear',
                  title: 'Linear scale — proportional AU distances and sphere sizes',
                },
                {
                  id: 'sqrt',
                  label: 'Sqrt',
                  title: 'Square-root scale — distances ∝ √a and sphere sizes ∝ √R',
                },
                {
                  id: 'compressed',
                  label: 'Log',
                  title: 'Logarithmic scale — compressed distances and sphere sizes',
                },
              ] as const
            ).map((opt) => (
              <Button
                key={opt.id}
                variant={scaleMode === opt.id ? 'accent' : 'ghost'}
                size="xs"
                aria-pressed={scaleMode === opt.id}
                onClick={() => setScaleMode(opt.id)}
                title={opt.title}
              >
                {opt.label}
              </Button>
            ))}
          </div>

          <span
            className="px-1.5 text-[10px] text-ink-3 hidden xl:inline"
            title="Hold Shift for 2.4× boost"
          >
            WASD &bull; Q/E &bull; R/F
          </span>
        </div>
      )}

      {/* Bottom-Right GPU Backend Telemetry Badge */}
      {showUI && (
        <div className="pointer-events-none absolute bottom-[var(--zk-hud-inset)] right-[var(--zk-hud-inset)] z-20">
          <GpuBackendBadge backendOverride={orreryBackend} />
        </div>
      )}
    </div>
  );
};
