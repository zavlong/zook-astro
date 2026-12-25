/**
 * Bottom floating camera focus, playback, orientation & zoom toolbar for 2D Orrery.
 */

import React from 'react';
import {
  Compass,
  Crosshair,
  Gauge,
  Move,
  Pause,
  Play,
  Rocket,
  Tag,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { RealisticStarSystemResult } from '../../../core/data/starSystemData';
import type { System2DLayout } from '../math/kepler';
import { formatSpeedDaysPerSec, sliderToSpeed, speedToSlider } from '../math/kepler';
import { Button } from '../../ui';
import { type SelectedMapEntity, type Vec2AU, clamp, log10 } from '../types';

export const Orrery2DCameraBar: React.FC<{
  res: RealisticStarSystemResult;
  layout: System2DLayout;
  showQuickJump: boolean;
  orreryPlaying: boolean;
  setOrreryPlaying: React.Dispatch<React.SetStateAction<boolean>>;
  orrerySpeed: number;
  setOrrerySpeed: React.Dispatch<React.SetStateAction<number>>;
  orreryDragMode: 'rotate' | 'pan';
  setOrreryDragMode: React.Dispatch<React.SetStateAction<'rotate' | 'pan'>>;
  orreryYaw: number;
  setOrreryYaw: React.Dispatch<React.SetStateAction<number>>;
  orreryPitch: number;
  setOrreryPitch: React.Dispatch<React.SetStateAction<number>>;
  orreryIncScale: number;
  setOrreryIncScale: React.Dispatch<React.SetStateAction<number>>;
  orreryPxPerAU: number;
  setOrreryPxPerAU: React.Dispatch<React.SetStateAction<number>>;
  showLabels: boolean;
  setShowLabels: React.Dispatch<React.SetStateAction<boolean>>;
  showLagrange: boolean;
  setShowLagrange: React.Dispatch<React.SetStateAction<boolean>>;
  trackedTarget: SelectedMapEntity | null;
  setTrackedTarget: React.Dispatch<React.SetStateAction<SelectedMapEntity | null>>;
  fitOrreryToFullSystem: (res: RealisticStarSystemResult) => void;
  focusCameraOn: (centerAU: Vec2AU, targetOuterAU: number) => void;
}> = ({
  res,
  layout,
  showQuickJump,
  orreryPlaying,
  setOrreryPlaying,
  orrerySpeed,
  setOrrerySpeed,
  orreryDragMode,
  setOrreryDragMode,
  setOrreryYaw,
  setOrreryPitch,
  orreryIncScale,
  setOrreryIncScale,
  orreryPxPerAU,
  setOrreryPxPerAU,
  showLabels,
  setShowLabels,
  showLagrange,
  setShowLagrange,
  trackedTarget,
  setTrackedTarget,
  fitOrreryToFullSystem,
  focusCameraOn,
}) => {
  return (
    <div
      className="absolute bottom-[var(--zk-hud-inset)] z-20 flex items-center gap-1 zk-overlay-panel p-1 overflow-x-auto max-w-[calc(100%-2*var(--zk-hud-inset))] transition-all"
      style={{
        left: showQuickJump
          ? 'calc(var(--zk-drawer-w) + 24px)'
          : 'var(--zk-hud-inset)',
        right: showLagrange
          ? 'calc(var(--zk-drawer-w) + 24px)'
          : 'var(--zk-hud-inset)',
      }}
    >
      <Button
        variant="ghost"
        size="sm"
        onClick={() => setOrreryPlaying((p) => !p)}
        aria-pressed={orreryPlaying}
        icon={orreryPlaying ? <Pause className="size-3.5" /> : <Play className="size-3.5" />}
      >
        <span className="hidden lg:inline">{orreryPlaying ? 'Pause' : 'Orbit'}</span>
      </Button>

      <div
        className="flex items-center gap-1.5 bg-surface-2 px-2 h-7 rounded-sm border border-line text-[11px]"
        title="Orbital speed (1–1000 Earth days per second)"
      >
        <Gauge className="size-3.5 text-signal shrink-0" />
        <input
          type="range"
          min={0}
          max={1}
          step={0.005}
          value={speedToSlider(orrerySpeed)}
          onChange={(e) => setOrrerySpeed(sliderToSpeed(parseFloat(e.target.value)))}
          aria-label="Orbital speed"
          className="w-16 h-1 cursor-pointer"
        />
        <span className="text-ink zk-num min-w-[50px] text-right">
          {formatSpeedDaysPerSec(orrerySpeed)}
        </span>
      </div>

      <div className="h-4 w-px bg-line mx-0.5 shrink-0" />

      <Button
        variant="ghost"
        size="sm"
        onClick={() => {
          setTrackedTarget(null);
          fitOrreryToFullSystem(res);
        }}
      >
        Fit
      </Button>

      {res.hierarchy.stars.map((st) => {
        const sPos = layout.starPos[st.label] || { x: 0, y: 0 };
        const sZone = res.zones.find((z) => z.title.startsWith(`Star ${st.label} `));
        const maxPlanetA = sZone
          ? sZone.bodies.reduce((m, b) => Math.max(m, b.a), sZone.a_in * 4)
          : 2.5;
        return (
          <Button
            key={st.label}
            variant="ghost"
            size="sm"
            onClick={() => {
              setTrackedTarget(null);
              focusCameraOn(sPos, maxPlanetA * 1.25);
            }}
          >
            {st.label}
          </Button>
        );
      })}

      <div className="h-4 w-px bg-line mx-0.5 shrink-0" />

      <Button
        variant="ghost"
        size="sm"
        aria-pressed={orreryDragMode === 'rotate'}
        onClick={() => setOrreryDragMode(orreryDragMode === 'rotate' ? 'pan' : 'rotate')}
        icon={
          orreryDragMode === 'rotate' ? (
            <Compass className="size-3.5" />
          ) : (
            <Move className="size-3.5" />
          )
        }
        title="Toggle Left-Drag between 3D Rotate and Pan"
      >
        <span className="hidden lg:inline">
          {orreryDragMode === 'rotate' ? 'Rotate' : 'Pan'}
        </span>
      </Button>

      <Button
        variant="ghost"
        size="sm"
        onClick={() => {
          setOrreryYaw(-0.42);
          setOrreryPitch(0.94);
        }}
      >
        Iso
      </Button>
      <Button
        variant="ghost"
        size="sm"
        onClick={() => {
          setOrreryYaw(0);
          setOrreryPitch(1.42);
        }}
      >
        Edge
      </Button>
      <Button
        variant="ghost"
        size="sm"
        onClick={() => {
          setOrreryYaw(0);
          setOrreryPitch(0);
        }}
      >
        Top
      </Button>

      <Button
        variant="ghost"
        size="sm"
        aria-pressed={orreryIncScale > 1}
        onClick={() => setOrreryIncScale((s) => (s === 1 ? 4 : 1))}
      >
        <span className="zk-num">{orreryIncScale}&times;</span>
      </Button>

      <Button
        variant="ghost"
        size="sm"
        aria-pressed={showLabels}
        onClick={() => setShowLabels((v) => !v)}
        icon={<Tag className="size-3.5" />}
        kbd="L"
      >
        <span className="hidden lg:inline">Labels</span>
      </Button>

      <Button
        variant="ghost"
        size="sm"
        aria-pressed={showLagrange}
        onClick={() => setShowLagrange((v) => !v)}
        icon={<Rocket className="size-3.5" />}
        kbd="P"
      >
        <span className="hidden lg:inline">Orbital</span>
      </Button>

      <div className="h-4 w-px bg-line mx-0.5 shrink-0" />

      <Button
        variant="ghost"
        size="sm"
        iconOnly
        aria-label="Zoom out"
        onClick={() => setOrreryPxPerAU((p) => clamp(p / 1.45, 0.05, 5000000))}
      >
        <ZoomOut className="size-3.5" />
      </Button>
      <input
        type="range"
        min={-1.3}
        max={6.7}
        step={0.02}
        value={log10(Math.max(0.05, orreryPxPerAU))}
        onChange={(e) => setOrreryPxPerAU(Math.pow(10, parseFloat(e.target.value)))}
        aria-label="Proportional Zoom"
        className="w-16 cursor-pointer"
      />
      <Button
        variant="ghost"
        size="sm"
        iconOnly
        aria-label="Zoom in"
        onClick={() => setOrreryPxPerAU((p) => clamp(p * 1.45, 0.05, 5000000))}
      >
        <ZoomIn className="size-3.5" />
      </Button>
      <span className="text-[11px] text-ink-2 zk-num min-w-[66px] text-right pr-1">
        {orreryPxPerAU >= 10 ? `${Math.round(orreryPxPerAU)} px/AU` : `${orreryPxPerAU.toFixed(2)} px/AU`}
      </span>

      {trackedTarget && (
        <Button
          variant="accent"
          size="xs"
          onClick={() => setTrackedTarget(null)}
          icon={<Crosshair className="size-3" />}
        >
          <span>Unlock</span>
          <X className="size-3" />
        </Button>
      )}
    </div>
  );
};
