import React from 'react';
import {
  Compass,
  ZoomIn,
  ZoomOut,
  Maximize2,
  Hexagon,
  Tag,
  Sliders,
  RotateCw,
  Cloud,
  Route,
  CircleDot,
  Orbit,
  Sparkles,
} from 'lucide-react';
import type { GalaxySectorHex } from '../../core/data/galaxyData';
import type {
  SectorFilterCategory,
  LifeFilterLogic,
} from '../../core/generation/sectorFilters';
import type { PresenceEntry } from '../../core/api/realtimeClient';
import { universeCache } from '../../core/storage/universeCache';
import { Button, Popover, Slider } from '../ui';
import { GpuBackendBadge } from '../ui/inspector/GpuBackendBadge';
import { MultiplayerPresenceBadge } from '../ui/inspector/MultiplayerPresenceBadge';
import { LifeFilterGroup } from '../sector/ui/LifeFilterGroup';
import type { Galaxy3DCameraPreset } from './rendering/GalaxyScene3D';

export interface GalaxyHudOverlaysProps {
  showUI: boolean;
  viewMode: '2d' | '3d';
  galaxyMode: 'sectors' | 'compact';
  cameraPreset: Galaxy3DCameraPreset;
  setCameraPreset: (p: Galaxy3DCameraPreset) => void;
  bumpPresetNonce: () => void;
  autoRotate3D: boolean;
  setAutoRotate3D: React.Dispatch<React.SetStateAction<boolean>>;
  showGasAndDust: boolean;
  setShowGasAndDust: React.Dispatch<React.SetStateAction<boolean>>;
  showCompactHyperlanes: boolean;
  setShowCompactHyperlanes: React.Dispatch<React.SetStateAction<boolean>>;
  showCompactWormholes: boolean;
  setShowCompactWormholes: React.Dispatch<React.SetStateAction<boolean>>;
  showCompactHabitableRings: boolean;
  setShowCompactHabitableRings: React.Dispatch<React.SetStateAction<boolean>>;
  showHexBoundaries: boolean;
  setShowHexBoundaries: React.Dispatch<React.SetStateAction<boolean>>;
  showLabels: boolean;
  setShowLabels: React.Dispatch<React.SetStateAction<boolean>>;
  sectorOpacity: number;
  setSectorOpacity: (v: number) => void;
  bgImageOpacity: number;
  setBgImageOpacity: (v: number) => void;
  hasCustomImage: boolean;
  hasBackdrop: boolean;
  zoom: number;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onFitGalaxy: () => void;
  starCountLabel: string;
  compactLifeFilters: Set<SectorFilterCategory>;
  compactLifeLogic: LifeFilterLogic;
  onToggleCompactLifeFilter: (id: SectorFilterCategory) => void;
  onChangeCompactLifeLogic: (logic: LifeFilterLogic) => void;
  onClearCompactLifeFilters: () => void;
  compactMatchingCount: number;
  compactTotalCount: number;
  isEnteringSector: boolean;
  transitionSector: GalaxySectorHex | null;
  selectedSector: GalaxySectorHex | null;
  activeCloudGalaxyId: string | null;
  presence: PresenceEntry[];
  connectionState: string;
}

export const GalaxyHudOverlays: React.FC<GalaxyHudOverlaysProps> = ({
  showUI,
  viewMode,
  galaxyMode,
  cameraPreset,
  setCameraPreset,
  bumpPresetNonce,
  autoRotate3D,
  setAutoRotate3D,
  showGasAndDust,
  setShowGasAndDust,
  showCompactHyperlanes,
  setShowCompactHyperlanes,
  showCompactWormholes,
  setShowCompactWormholes,
  showCompactHabitableRings,
  setShowCompactHabitableRings,
  showHexBoundaries,
  setShowHexBoundaries,
  showLabels,
  setShowLabels,
  sectorOpacity,
  setSectorOpacity,
  bgImageOpacity,
  setBgImageOpacity,
  hasCustomImage,
  hasBackdrop,
  zoom,
  onZoomIn,
  onZoomOut,
  onFitGalaxy,
  starCountLabel,
  compactLifeFilters,
  compactLifeLogic,
  onToggleCompactLifeFilter,
  onChangeCompactLifeLogic,
  onClearCompactLifeFilters,
  compactMatchingCount,
  compactTotalCount,
  isEnteringSector,
  transitionSector,
  selectedSector,
  activeCloudGalaxyId,
  presence,
  connectionState,
}) => {
  const cachedSectorsCount = universeCache.getLoadedSectorCount();

  return (
    <>
      {/* Compact Game Mode Life Filter Capsule (Bottom-Left above main bar) */}
      {showUI && galaxyMode === 'compact' && compactTotalCount > 0 && (
        <div className="absolute bottom-[calc(var(--zk-hud-inset)+var(--zk-toolbar-h)+8px)] left-1/2 -translate-x-1/2 z-20 pointer-events-auto">
          <LifeFilterGroup
            standalone
            activeFilterCats={compactLifeFilters}
            lifeFilterLogic={compactLifeLogic}
            onToggleFilterCat={onToggleCompactLifeFilter}
            onChangeLifeFilterLogic={onChangeCompactLifeLogic}
            matchingCount={compactMatchingCount}
            totalCount={compactTotalCount}
            onClear={onClearCompactLifeFilters}
          />
        </div>
      )}

      {/* BOTTOM-CENTER: Single-Row Camera & Display Toolbar (no wrapping, no offscreen clipping) */}
      {showUI && (
        <div className="zk-overlay-panel absolute bottom-[var(--zk-hud-inset)] left-1/2 -translate-x-1/2 z-20 p-1 flex items-center gap-1 flex-nowrap max-w-[calc(100%-260px)]">
          {viewMode === '3d' ? (
            <>
              {(['oblique', 'top', 'edge'] as const).map((preset) => (
                <Button
                  key={preset}
                  variant="ghost"
                  size="sm"
                  aria-pressed={cameraPreset === preset}
                  onClick={() => {
                    setCameraPreset(preset);
                    bumpPresetNonce();
                  }}
                >
                  {preset === 'oblique' ? 'Oblique' : preset === 'top' ? 'Top' : 'Edge'}
                </Button>
              ))}
              <Button
                variant="ghost"
                size="sm"
                icon={<RotateCw />}
                aria-pressed={autoRotate3D}
                onClick={() => setAutoRotate3D((v) => !v)}
                title="Auto-rotate 3D galaxy"
              >
                <span className="hidden lg:inline">Spin</span>
              </Button>
              <Button
                variant="ghost"
                size="sm"
                icon={<Cloud />}
                aria-pressed={showGasAndDust}
                onClick={() => setShowGasAndDust((v) => !v)}
                title="Toggle 3D Gas & Dark Dust Clouds"
              >
                <span className="hidden lg:inline">Clouds</span>
              </Button>
              {galaxyMode === 'compact' && (
                <>
                  <Button
                    variant="ghost"
                    size="sm"
                    icon={<Route />}
                    aria-pressed={showCompactHyperlanes}
                    onClick={() => setShowCompactHyperlanes((v) => !v)}
                    title="Toggle hyperlanes"
                  >
                    <span className="hidden xl:inline">Lanes</span>
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    icon={<Orbit />}
                    aria-pressed={showCompactWormholes}
                    onClick={() => setShowCompactWormholes((v) => !v)}
                    title="Toggle wormholes"
                  >
                    <span className="hidden xl:inline">Wormholes</span>
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    icon={<CircleDot />}
                    aria-pressed={showCompactHabitableRings}
                    onClick={() => setShowCompactHabitableRings((v) => !v)}
                    title="Toggle habitable rings"
                  >
                    <span className="hidden xl:inline">Habitable</span>
                  </Button>
                </>
              )}
            </>
          ) : (
            <>
              <Button variant="ghost" size="sm" iconOnly icon={<ZoomIn />} onClick={onZoomIn} aria-label="Zoom in" />
              <Button variant="ghost" size="sm" iconOnly icon={<ZoomOut />} onClick={onZoomOut} aria-label="Zoom out" />
              <Button variant="ghost" size="sm" icon={<Maximize2 />} onClick={onFitGalaxy}>
                <span className="hidden sm:inline">Fit</span>
              </Button>
              <span className="zk-num text-[11px] text-ink-2 px-1.5 whitespace-nowrap">
                {Math.round(zoom * 100)}%
              </span>
            </>
          )}

          <div className="h-4 w-px bg-line shrink-0" />

          <Button
            variant="ghost"
            size="sm"
            icon={<Hexagon />}
            aria-pressed={showHexBoundaries}
            onClick={() => setShowHexBoundaries((v) => !v)}
            title="Toggle hex boundaries"
          >
            <span className="hidden lg:inline">Grid</span>
          </Button>
          <Button
            variant="ghost"
            size="sm"
            icon={<Tag />}
            aria-pressed={showLabels}
            onClick={() => setShowLabels((v) => !v)}
            title="Toggle coordinate labels"
          >
            <span className="hidden lg:inline">Labels</span>
          </Button>

          {/* Compact Display Sliders + Nav Hint Popover (prevents clipping / wrapping!) */}
          <Popover
            label="Display and navigation"
            align="end"
            width={240}
            panelClassName="top-auto bottom-full mb-2 mt-0"
            trigger={({ toggle, open, triggerProps }) => (
              <Button
                variant="ghost"
                size="sm"
                icon={<Sliders />}
                aria-pressed={open}
                onClick={toggle}
                title="Display opacity & controls"
                {...triggerProps}
              >
                <span className="hidden md:inline">Display</span>
              </Button>
            )}
          >
            {() => (
              <div className="p-3 flex flex-col gap-3">
                <Slider
                  label="Sector Fill"
                  min={0}
                  max={1}
                  step={0.05}
                  unit="%"
                  format={(v) => String(Math.round(v * 100))}
                  value={sectorOpacity}
                  onChange={setSectorOpacity}
                />
                {hasBackdrop && (
                  <Slider
                    label={hasCustomImage ? 'Photo Opacity' : 'Nebula Glow'}
                    min={0}
                    max={1}
                    step={0.05}
                    unit="%"
                    format={(v) => String(Math.round(v * 100))}
                    value={bgImageOpacity}
                    onChange={setBgImageOpacity}
                  />
                )}
                <div className="pt-2 border-t border-line flex items-center justify-between text-[11px] font-mono text-ink-3">
                  <span>{starCountLabel}</span>
                  {cachedSectorsCount > 0 && (
                    <span className="text-ok zk-num">{cachedSectorsCount} cached</span>
                  )}
                </div>
                {viewMode === '3d' && (
                  <div className="text-[10px] font-mono text-ink-3 whitespace-nowrap">
                    Fly: WASD · Q/E · R/F (Shift 2.4×)
                  </div>
                )}
              </div>
            )}
          </Popover>
        </div>
      )}

      {/* BOTTOM-RIGHT: Multiplayer Presence & GPU Backend Badge (DESIGN_SYSTEM.md §13) */}
      {showUI && (
        <div className="absolute bottom-[var(--zk-hud-inset)] right-[var(--zk-hud-inset)] z-20 flex items-center gap-1.5 pointer-events-auto">
          <MultiplayerPresenceBadge
            galaxyId={activeCloudGalaxyId}
            presence={presence}
            connectionState={connectionState}
          />
          <GpuBackendBadge />
        </div>
      )}

      {/* High Zoom Threshold Pill */}
      {zoom >= 1.6 && selectedSector && !isEnteringSector && (
        <div className="zk-overlay-panel absolute top-16 left-1/2 -translate-x-1/2 px-3 py-1.5 text-[11px] font-mono text-ink flex items-center gap-2 pointer-events-none z-20">
          <Sparkles className="size-3.5 text-accent" aria-hidden />
          <span>
            Zoom further or double-click to enter Sector <strong>{selectedSector.coord}</strong>
          </span>
        </div>
      )}

      {/* Cinematic Warp Transition Overlay */}
      {isEnteringSector && transitionSector && (
        <div className="absolute inset-0 z-30 pointer-events-none flex flex-col items-center justify-center bg-canvas/75 backdrop-blur-sm">
          <div className="size-20 rounded-full border border-accent flex items-center justify-center bg-surface-1">
            <Compass className="size-8 text-accent animate-spin" style={{ animationDuration: '3s' }} />
          </div>
          <div className="mt-5 text-center space-y-1 font-mono">
            <div className="zk-label text-accent">
              Entering Sector {transitionSector.coord}
            </div>
            <h3 className="text-lg font-semibold text-ink">{transitionSector.name}</h3>
            <p className="zk-num text-[11px] text-ink-2">
              50×50 Sector Grid · {Math.round(transitionSector.density * 100)}% Stellar Density
            </p>
          </div>
        </div>
      )}
    </>
  );
};
