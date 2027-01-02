/**
 * Zook Astro: Early Space Age — Compact Bottom-Right Map-Mode Icon Dock
 *
 * Moves all surface layer/overlay toggles (`Satellite`, `Biomes`, `Topo`, `Temp`,
 * `Moisture`, `Voronoi`, `Winds`, `Grid`, `Hex`, Clouds, Lighting, Spin) and
 * system view toggles into a crisp corner icon dock.
 */

import {
  Building2,
  CircleDot,
  Cloud,
  Compass,
  Droplets,
  Flag,
  Gem,
  Globe,
  Grid,
  Grid3X3,
  Heart,
  Hexagon,
  Layers,
  Moon,
  Mountain,
  Pause,
  Play,
  Sparkles,
  Sun,
  Thermometer,
  Trees,
  Wind,
} from 'lucide-react';
import {
  SURFACE_OVERLAY_FLAGS,
  hasOverlayFlag,
  toggleOverlayFlag,
  type SurfaceDisplayLayer,
} from '../../components/stargen/surface/data/surfaceDisplayState';
import type { SurfaceGlobeLightingPreset } from '../../components/stargen/surface/rendering/SurfaceGlobe3D';
import type { System3DScaleMode } from '../../components/stargen/generation/system3DLayoutGen';
import type { System3DCameraPreset } from '../../components/stargen/rendering/SystemScene3D';
import { cx } from '../../core/utils/cx';
import { RESOURCE_META } from '../sim/catalog';
import { DEPOSIT_RESOURCE_KEYS } from '../sim/tileTerrainData';
import type { DepositResourceKey } from '../sim/types';
import type { CenterView } from './GameTopBar';
import { ResourceIcon } from './ResourceIcons';

export type SurfaceTileMapMode = 'political' | 'sphere' | 'resources' | 'habitability';
export type SurfaceResourceFilter = DepositResourceKey | 'dominant';

export interface MapModeDockProps {
  centerView: CenterView;
  surfaceMode: 'globe' | 'map';
  displayLayer: SurfaceDisplayLayer;
  overlayFlags: number;
  cloudCoverage: number;
  lightingPreset: SurfaceGlobeLightingPreset;
  autoSpin: boolean;
  showVoronoi: boolean;
  showBuildingPins: boolean;
  surfaceTileMode: SurfaceTileMapMode;
  surfaceResourceFilter: SurfaceResourceFilter;
  mapModeOpacity: number;
  mapModeContrast: number;
  onChangeSurfaceTileMode: (mode: SurfaceTileMapMode) => void;
  onChangeSurfaceResourceFilter: (filter: SurfaceResourceFilter) => void;
  onChangeMapModeOpacity: (opacity: number) => void;
  onChangeMapModeContrast: (contrast: number) => void;
  onChangeDisplayLayer: (layer: SurfaceDisplayLayer) => void;
  onChangeOverlayFlags: (next: number) => void;
  onToggleClouds: () => void;
  onCycleLighting: () => void;
  onToggleAutoSpin: () => void;
  onToggleVoronoi: () => void;
  onToggleBuildingPins: () => void;
  // System view controls
  showOrbits: boolean;
  showBelts: boolean;
  showHZ: boolean;
  scaleMode: System3DScaleMode;
  cameraPreset: System3DCameraPreset;
  onToggleOrbits: () => void;
  onToggleBelts: () => void;
  onToggleHZ: () => void;
  onToggleScaleMode: () => void;
  onSelectCameraPreset: (preset: System3DCameraPreset) => void;
}

const LAYER_ICONS: ReadonlyArray<{
  id: SurfaceDisplayLayer;
  label: string;
  icon: typeof Globe;
}> = [
  { id: 0, label: 'Satellite', icon: Globe },
  { id: 1, label: 'Biomes', icon: Trees },
  { id: 2, label: 'Topography', icon: Mountain },
  { id: 3, label: 'Temperature', icon: Thermometer },
  { id: 4, label: 'Moisture', icon: Droplets },
];

export function MapModeDock(props: MapModeDockProps) {
  const { centerView } = props;

  if (centerView === 'orrery') {
    return (
      <div
        aria-label="System map display dock"
        className="pointer-events-auto zk-glass fixed right-3 bottom-3 z-20 flex items-center gap-1 p-1 rounded-md border border-rim/90 bg-[rgb(6_10_18/0.78)] backdrop-blur-md shadow-zk-2"
      >
        <DockBtn active={props.showOrbits} title="Orbit Lines" onClick={props.onToggleOrbits}>
          <CircleDot className="size-3.5" />
        </DockBtn>
        <DockBtn active={props.showBelts} title="Asteroid Belts" onClick={props.onToggleBelts}>
          <Sparkles className="size-3.5" />
        </DockBtn>
        <DockBtn active={props.showHZ} title="Habitable Zone" onClick={props.onToggleHZ}>
          <Layers className="size-3.5" />
        </DockBtn>
        <div className="w-px h-4 bg-line mx-0.5" aria-hidden />
        <button
          type="button"
          title={
            props.scaleMode === 'game'
              ? 'Scale: Game (Linear · 1 AU = 10☉ · Log Size)'
              : props.scaleMode === 'true'
                ? 'Scale: True Linear'
                : 'Scale: Log'
          }
          aria-label="Toggle system scale mode"
          aria-pressed={props.scaleMode === 'game' || props.scaleMode === 'true'}
          onClick={props.onToggleScaleMode}
          className={cx(
            'inline-flex items-center gap-1 h-7 px-1.5 rounded-[4px] font-mono text-[9.5px] uppercase border cursor-pointer transition-colors',
            props.scaleMode === 'game' || props.scaleMode === 'true'
              ? 'bg-signal/20 text-signal border-signal/45'
              : 'text-ink-3 border-transparent hover:text-ink hover:bg-fill-2'
          )}
        >
          <Compass className="size-3" />
          <span>{props.scaleMode === 'game' ? 'GAME' : props.scaleMode === 'true' ? 'LIN' : 'LOG'}</span>
        </button>
        <div className="w-px h-4 bg-line mx-0.5" aria-hidden />
        {(['oblique', 'top', 'edge'] as const).map((preset) => (
          <button
            key={preset}
            type="button"
            title={`Camera: ${preset}`}
            onClick={() => props.onSelectCameraPreset(preset)}
            className={cx(
              'h-7 px-1.5 rounded-[4px] font-mono text-[9.5px] uppercase border cursor-pointer transition-colors',
              props.cameraPreset === preset
                ? 'bg-accent/20 text-accent border-accent/45'
                : 'text-ink-3 border-transparent hover:text-ink hover:bg-fill-2'
            )}
          >
            {preset === 'oblique' ? '3D' : preset === 'top' ? 'TOP' : 'EDG'}
          </button>
        ))}
      </div>
    );
  }

  const windsOn = hasOverlayFlag(props.overlayFlags, SURFACE_OVERLAY_FLAGS.CLIMATE_FLOW);
  const gridOn = hasOverlayFlag(props.overlayFlags, SURFACE_OVERLAY_FLAGS.GRID);
  const hexOn = hasOverlayFlag(props.overlayFlags, SURFACE_OVERLAY_FLAGS.HEX_TILES);
  const cloudsOn = props.cloudCoverage > 0.005;

  return (
    <div
      aria-label="Surface map-mode dock"
      className="pointer-events-auto zk-glass fixed right-3 bottom-3 z-20 flex flex-col items-end gap-1"
    >
      {props.surfaceTileMode === 'resources' && (
        <div
          aria-label="Resource heatmap filter"
          className="flex items-center gap-0.5 p-1 rounded-md border border-rim/90 bg-[rgb(6_10_18/0.86)] backdrop-blur-md shadow-zk-2 max-w-[calc(100vw-24px)] overflow-x-auto"
        >
          <button
            type="button"
            title="Dominant Resource per Tile"
            onClick={() => props.onChangeSurfaceResourceFilter('dominant')}
            className={cx(
              'h-6 px-1.5 rounded-[4px] font-mono text-[9.5px] uppercase border cursor-pointer transition-colors shrink-0',
              props.surfaceResourceFilter === 'dominant'
                ? 'bg-accent/20 text-accent border-accent/45'
                : 'text-ink-3 border-transparent hover:text-ink hover:bg-fill-2'
            )}
          >
            All
          </button>
          {DEPOSIT_RESOURCE_KEYS.map((res) => (
            <button
              key={res}
              type="button"
              title={RESOURCE_META[res].label}
              aria-label={`Show ${RESOURCE_META[res].label}`}
              aria-pressed={props.surfaceResourceFilter === res}
              onClick={() => props.onChangeSurfaceResourceFilter(res)}
              className={cx(
                'size-6 rounded-[4px] flex items-center justify-center border cursor-pointer transition-colors shrink-0',
                props.surfaceResourceFilter === res
                  ? 'bg-fill-3 border-accent/65'
                  : 'border-transparent hover:bg-fill-2 hover:border-rim'
              )}
            >
              <ResourceIcon resource={res} size={12.5} />
            </button>
          ))}
        </div>
      )}

      {props.surfaceTileMode === 'sphere' && (
        <div
          aria-label="Spheres of influence legend"
          className="flex items-center gap-2 px-2.5 py-1 rounded-md border border-rim/90 bg-[rgb(6_10_18/0.86)] backdrop-blur-md shadow-zk-2 font-mono text-[8.5px] text-ink-2"
        >
          <span className="inline-flex items-center gap-1">
            <span className="size-2 rounded-[2px] bg-signal/80" />
            <span>Direct</span>
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="size-2 rounded-[2px] bg-accent/80" />
            <span>Sphere (≤50%)</span>
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="size-2 rounded-[2px] bg-[#22d3ee]" />
            <span>Equatorial |lat|≤12°</span>
          </span>
        </div>
      )}

      {props.surfaceTileMode === 'habitability' && (
        <div
          aria-label="Habitability legend"
          className="flex items-center gap-2 px-2.5 py-1 rounded-md border border-rim/90 bg-[rgb(6_10_18/0.86)] backdrop-blur-md shadow-zk-2 font-mono text-[9px] text-ink-2"
        >
          <span className="text-ink-3 uppercase">0%</span>
          <div
            className="w-24 h-2 rounded-full"
            style={{
              background:
                'linear-gradient(90deg, #7f1d1d 0%, #dc2626 25%, #f59e0b 50%, #84cc16 75%, #10b981 100%)',
            }}
          />
          <span className="text-ok uppercase">100%</span>
          <span className="text-ink-3 uppercase ml-0.5">Habitability</span>
        </div>
      )}

      {(props.showVoronoi || props.surfaceTileMode !== 'political') && (
        <div
          aria-label="Map mode opacity and contrast controls"
          className="flex flex-col gap-1 px-2.5 py-1.5 rounded-md border border-rim/90 bg-[rgb(6_10_18/0.86)] backdrop-blur-md shadow-zk-2 font-mono text-[9px] text-ink-2"
        >
          <div className="flex items-center gap-2">
            <span className="text-ink-3 uppercase w-12">Opacity</span>
            <input
              type="range"
              min={0}
              max={100}
              step={1}
              value={Math.round(props.mapModeOpacity * 100)}
              aria-label="Map mode opacity"
              onChange={(e) => props.onChangeMapModeOpacity(Number(e.target.value) / 100)}
              className="w-24 h-1.5 accent-[var(--zk-accent)] cursor-pointer"
            />
            <span className="text-ink-2 zk-num w-8 text-right">
              {Math.round(props.mapModeOpacity * 100)}%
            </span>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-ink-3 uppercase w-12">Contrast</span>
            <input
              type="range"
              min={20}
              max={200}
              step={5}
              value={Math.round(props.mapModeContrast * 100)}
              aria-label="Map mode contrast"
              onChange={(e) => props.onChangeMapModeContrast(Number(e.target.value) / 100)}
              className="w-24 h-1.5 accent-[var(--zk-signal)] cursor-pointer"
            />
            <span className="text-ink-2 zk-num w-8 text-right">
              {Math.round(props.mapModeContrast * 100)}%
            </span>
          </div>
        </div>
      )}

      <div className="flex items-center gap-0.5 p-1 rounded-md border border-rim/90 bg-[rgb(6_10_18/0.8)] backdrop-blur-md shadow-zk-2">
        <DockBtn
          active={props.surfaceTileMode === 'political'}
          title="Political Borders"
          tone="accent"
          onClick={() => props.onChangeSurfaceTileMode('political')}
        >
          <Flag className="size-3.5" />
        </DockBtn>
        <DockBtn
          active={props.surfaceTileMode === 'sphere'}
          title="Spheres of Influence & Equatorial Belt"
          tone="accent"
          onClick={() => props.onChangeSurfaceTileMode('sphere')}
        >
          <span data-map-mode-sphere className="inline-flex items-center justify-center">
            <Compass className="size-3.5" />
          </span>
        </DockBtn>
        <DockBtn
          active={props.surfaceTileMode === 'resources'}
          title="Resource Distribution"
          tone="accent"
          onClick={() => props.onChangeSurfaceTileMode('resources')}
        >
          <Gem className="size-3.5" />
        </DockBtn>
        <DockBtn
          active={props.surfaceTileMode === 'habitability'}
          title="Habitability"
          tone="accent"
          onClick={() => props.onChangeSurfaceTileMode('habitability')}
        >
          <Heart className="size-3.5" />
        </DockBtn>

        <div className="w-px h-4 bg-line mx-0.5" aria-hidden />

        {LAYER_ICONS.map(({ id, label, icon: Icon }) => (
          <DockBtn
            key={id}
            active={props.displayLayer === id}
            title={label}
            tone="signal"
            onClick={() => props.onChangeDisplayLayer(id)}
          >
            <Icon className="size-3.5" />
          </DockBtn>
        ))}

        <div className="w-px h-4 bg-line mx-0.5" aria-hidden />

        <DockBtn active={props.showVoronoi} title="Voronoi Borders" tone="accent" onClick={props.onToggleVoronoi}>
          <Grid3X3 className="size-3.5" />
        </DockBtn>
        <DockBtn
          active={props.showBuildingPins}
          title="Building Pins (Hubs Only)"
          tone="accent"
          onClick={props.onToggleBuildingPins}
        >
          <Building2 className="size-3.5" />
        </DockBtn>
        <DockBtn
          active={windsOn}
          title="Winds & Currents"
          tone="signal"
          onClick={() => props.onChangeOverlayFlags(toggleOverlayFlag(props.overlayFlags, SURFACE_OVERLAY_FLAGS.CLIMATE_FLOW))}
        >
          <Wind className="size-3.5" />
        </DockBtn>
        <DockBtn
          active={gridOn}
          title="Lat/Lon Grid"
          tone="signal"
          onClick={() => props.onChangeOverlayFlags(toggleOverlayFlag(props.overlayFlags, SURFACE_OVERLAY_FLAGS.GRID))}
        >
          <Grid className="size-3.5" />
        </DockBtn>
        <DockBtn
          active={hexOn}
          title="Hex Grid"
          tone="signal"
          onClick={() => props.onChangeOverlayFlags(toggleOverlayFlag(props.overlayFlags, SURFACE_OVERLAY_FLAGS.HEX_TILES))}
        >
          <Hexagon className="size-3.5" />
        </DockBtn>

        <div className="w-px h-4 bg-line mx-0.5" aria-hidden />

        <DockBtn active={cloudsOn} title="Toggle Clouds" tone="signal" onClick={props.onToggleClouds}>
          <Cloud className="size-3.5" />
        </DockBtn>
        {props.surfaceMode === 'globe' && (
          <>
            <DockBtn
              active={props.lightingPreset !== 'dayside'}
              title={`Lighting: ${props.lightingPreset}`}
              tone="accent"
              onClick={props.onCycleLighting}
            >
              {props.lightingPreset === 'night' ? (
                <Moon className="size-3.5" />
              ) : (
                <Sun className="size-3.5" />
              )}
            </DockBtn>
            <DockBtn
              active={props.autoSpin}
              title={props.autoSpin ? 'Pause Rotation' : 'Auto-Rotate'}
              tone="accent"
              onClick={props.onToggleAutoSpin}
            >
              {props.autoSpin ? <Pause className="size-3.5" /> : <Play className="size-3.5" />}
            </DockBtn>
          </>
        )}
      </div>
    </div>
  );
}

function DockBtn({
  active,
  title,
  tone = 'signal',
  onClick,
  children,
}: {
  active: boolean;
  title: string;
  tone?: 'signal' | 'accent';
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      title={title}
      aria-label={title}
      aria-pressed={active}
      onClick={onClick}
      className={cx(
        'size-7 rounded-[4px] flex items-center justify-center border cursor-pointer transition-colors',
        active
          ? tone === 'accent'
            ? 'bg-accent/20 text-accent border-accent/45'
            : 'bg-signal/20 text-signal border-signal/45'
          : 'text-ink-3 border-transparent hover:text-ink hover:bg-fill-2'
      )}
    >
      {children}
    </button>
  );
}
