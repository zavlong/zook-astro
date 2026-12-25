import React from 'react';
import {
  Filter,
  ChevronDown,
  X,
  ZoomIn,
  ZoomOut,
  Maximize2,
  Route,
  Hexagon,
  Tag,
  Cloud,
  RotateCw,
  CircleDot,
} from 'lucide-react';
import {
  SectorFilterCategory,
  LifeFilterLogic,
  MassFilterBracket,
} from '../../../core/generation/sectorFilters';
import type { PresenceEntry } from '../../../core/api/realtimeClient';
import { Badge, Button, Popover } from '../../ui';
import { GpuBackendBadge } from '../../ui/inspector/GpuBackendBadge';
import { MultiplayerPresenceBadge } from '../../ui/inspector/MultiplayerPresenceBadge';
import { LifeFilterGroup } from '../ui/LifeFilterGroup';
import type { Sector3DCameraPreset } from '../rendering/SectorScene3D';

export const SECTOR_FILTER_OPTIONS: Array<{
  id: SectorFilterCategory;
  label: string;
  title?: string;
}> = [
  { id: 'all', label: 'All' },
  { id: 'ob', label: 'O/B' },
  { id: 'af', label: 'A/F' },
  { id: 'g', label: 'G' },
  { id: 'km', label: 'K/M' },
  { id: 'remnant', label: 'Remnants' },
  { id: 'non-ms', label: 'Non-MS' },
  { id: 'water-world', label: 'Water Worlds' },
  { id: 'ammonia-world', label: 'Ammonia Worlds' },
  { id: 'multicellular', label: 'Multicellular Life' },
  { id: 'terrestrial-life', label: 'Terrestrial Life' },
];

const COMPACT_SPECTRAL_OPTIONS: Array<{ id: SectorFilterCategory; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'ob', label: 'O/B' },
  { id: 'af', label: 'A/F' },
  { id: 'g', label: 'G' },
  { id: 'km', label: 'K/M' },
  { id: 'remnant', label: 'Rem' },
];

const MASS_PRESETS: Array<{ id: MassFilterBracket; label: string; sub: string }> = [
  { id: 'all', label: 'All Masses', sub: 'Reset mass filter' },
  { id: 'low', label: '< 0.8 M☉', sub: 'Low Mass / Red Dwarfs' },
  { id: 'solar', label: '0.8–2.0 M☉', sub: 'Solar & Intermediate' },
  { id: 'intermediate', label: '2.0–8.0 M☉', sub: 'Intermediate Stars' },
  { id: 'massive', label: '> 8.0 M☉', sub: 'Massive Stars' },
  { id: 'giant', label: '10–50 M☉', sub: 'Giant Star Systems' },
  { id: 'supermassive', label: '> 999k M☉', sub: 'Sagittarius A* SMBH' },
];

export interface SectorFilterOverlayBarProps {
  showUI?: boolean;
  viewMode: '2d' | '3d';
  cameraPreset: Sector3DCameraPreset;
  onSelectCameraPreset: (p: Sector3DCameraPreset) => void;
  autoRotate3D: boolean;
  onToggleAutoRotate3D: () => void;
  showHabitableRings: boolean;
  onToggleHabitableRings: () => void;
  showSectorLabels: boolean;
  onToggleSectorLabels: () => void;
  hasActiveFilters: boolean;
  activeFilterCats: Set<SectorFilterCategory>;
  onToggleFilterCat: (id: SectorFilterCategory) => void;
  lifeFilterLogic: LifeFilterLogic;
  onChangeLifeFilterLogic: (logic: LifeFilterLogic) => void;
  massBracket: MassFilterBracket;
  onSelectMassBracket: (bracket: MassFilterBracket) => void;
  customMinMass: string;
  onChangeCustomMinMass: (val: string) => void;
  customMaxMass: string;
  onChangeCustomMaxMass: (val: string) => void;
  showMassMenu: boolean;
  setShowMassMenu: (show: boolean | ((prev: boolean) => boolean)) => void;
  massFilterButtonLabel?: string;
  onResetFilters: () => void;
  matchingStarsCount: number;
  totalSystemsCount: number;
  zoom: number;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onFitToScreen: () => void;
  showHyperlanes: boolean;
  onToggleHyperlanes: () => void;
  showHexBoundaries: boolean;
  onToggleHexBoundaries: () => void;
  showLabels: boolean;
  onToggleLabels: () => void;
  hasNebula: boolean;
  showNebulae: boolean;
  onToggleNebulae: () => void;
  sectorCachedCount: number;
  hyperlaneCount3D?: number;
  activeCloudGalaxyId?: string | null;
  presence?: PresenceEntry[];
  connectionState?: string;
}

/**
 * Non-colliding single-row bottom HUD strip for Sector Map (DESIGN_SYSTEM.md §7).
 * Uses flex justify-between across the bottom edge so Filter, Camera/Zoom, and GPU Badge
 * never collide or wrap awkwardly.
 */
export const SectorFilterOverlayBar: React.FC<SectorFilterOverlayBarProps> = React.memo(
  ({
    showUI = true,
    viewMode,
    cameraPreset,
    onSelectCameraPreset,
    autoRotate3D,
    onToggleAutoRotate3D,
    showHabitableRings,
    onToggleHabitableRings,
    showSectorLabels,
    onToggleSectorLabels,
    hasActiveFilters,
    activeFilterCats,
    onToggleFilterCat,
    lifeFilterLogic,
    onChangeLifeFilterLogic,
    massBracket,
    onSelectMassBracket,
    customMinMass,
    onChangeCustomMinMass,
    customMaxMass,
    onChangeCustomMaxMass,
    massFilterButtonLabel,
    onResetFilters,
    matchingStarsCount,
    totalSystemsCount,
    zoom,
    onZoomIn,
    onZoomOut,
    onFitToScreen,
    showHyperlanes,
    onToggleHyperlanes,
    showHexBoundaries,
    onToggleHexBoundaries,
    showLabels,
    onToggleLabels,
    hasNebula,
    showNebulae,
    onToggleNebulae,
    sectorCachedCount,
    activeCloudGalaxyId = null,
    presence = [],
    connectionState = 'idle',
  }) => {
    if (!showUI) return null;

    const massLabel =
      massFilterButtonLabel ||
      (massBracket === 'all' ? 'Mass' : massBracket === 'custom' ? `${customMinMass}–${customMaxMass}M☉` : massBracket);

    return (
      <div className="absolute bottom-[var(--zk-hud-inset)] left-[var(--zk-hud-inset)] right-[var(--zk-hud-inset)] z-20 flex items-center justify-between gap-2 pointer-events-none">
        {/* BOTTOM-LEFT: Non-wrapping Filter Capsule */}
        <div className="zk-overlay-panel p-1 flex items-center gap-0.5 flex-nowrap pointer-events-auto">
          <span className="zk-label px-1.5 inline-flex items-center gap-1 shrink-0 whitespace-nowrap">
            <Filter className="size-3 text-accent" aria-hidden />
            <span className="hidden xl:inline">Filter</span>
          </span>

          {COMPACT_SPECTRAL_OPTIONS.map((f) => {
            const isSelected = f.id === 'all' ? !hasActiveFilters : activeFilterCats.has(f.id);
            return (
              <Button
                key={f.id}
                variant="ghost"
                size="xs"
                aria-pressed={isSelected}
                onClick={() => onToggleFilterCat(f.id)}
              >
                {f.label}
              </Button>
            );
          })}

          {/* Life & Non-MS Popover */}
          <Popover
            label="Life and biosphere filters"
            align="start"
            width={340}
            panelClassName="top-auto bottom-full mb-2 mt-0"
            trigger={({ toggle, open, triggerProps }) => (
              <Button
                variant="ghost"
                size="xs"
                aria-pressed={
                  open ||
                  activeFilterCats.has('non-ms') ||
                  activeFilterCats.has('water-world') ||
                  activeFilterCats.has('ammonia-world') ||
                  activeFilterCats.has('multicellular') ||
                  activeFilterCats.has('terrestrial-life')
                }
                onClick={toggle}
                {...triggerProps}
              >
                Life
              </Button>
            )}
          >
            {() => (
              <div className="p-3 flex flex-col gap-2.5">
                <div className="flex items-center justify-between">
                  <span className="zk-label">Biosphere &amp; Evolution</span>
                  <Button
                    variant="ghost"
                    size="xs"
                    aria-pressed={activeFilterCats.has('non-ms')}
                    onClick={() => onToggleFilterCat('non-ms')}
                  >
                    Non-MS (≠ V)
                  </Button>
                </div>
                <LifeFilterGroup
                  activeFilterCats={activeFilterCats}
                  lifeFilterLogic={lifeFilterLogic}
                  onToggleFilterCat={onToggleFilterCat}
                  onChangeLifeFilterLogic={onChangeLifeFilterLogic}
                />
              </div>
            )}
          </Popover>

          {/* Mass Popover (never wraps!) */}
          <Popover
            label="Filter by stellar mass"
            align="start"
            width={280}
            panelClassName="top-auto bottom-full mb-2 mt-0"
            trigger={({ toggle, open, triggerProps }) => (
              <Button
                variant="ghost"
                size="xs"
                iconRight={<ChevronDown />}
                aria-pressed={open || massBracket !== 'all'}
                onClick={toggle}
                className="whitespace-nowrap shrink-0"
                {...triggerProps}
              >
                {massLabel}
              </Button>
            )}
          >
            {(close) => (
              <div className="p-3 flex flex-col gap-3 font-mono text-xs">
                <div className="flex items-center justify-between border-b border-line pb-1.5">
                  <span className="zk-label">Stellar Mass (M☉)</span>
                  <Button variant="ghost" size="xs" onClick={onResetFilters}>
                    Reset
                  </Button>
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  {MASS_PRESETS.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => onSelectMassBracket(p.id)}
                      aria-pressed={massBracket === p.id}
                      className="p-1.5 rounded-sm border border-line bg-surface-2 hover:bg-surface-3 aria-pressed:border-accent aria-pressed:bg-accent-soft text-left cursor-pointer"
                    >
                      <div className="text-[11px] font-medium text-ink">{p.label}</div>
                      <div className="text-[9px] text-ink-3 truncate">{p.sub}</div>
                    </button>
                  ))}
                </div>
                <div className="pt-2 border-t border-line flex items-center gap-2">
                  <input
                    type="number"
                    step="0.1"
                    min="0.08"
                    value={customMinMass}
                    onChange={(e) => {
                      onChangeCustomMinMass(e.target.value);
                      onSelectMassBracket('custom');
                    }}
                    className="h-7 w-full bg-surface-2 border border-line-strong rounded-sm px-2 text-ink text-xs zk-num"
                    placeholder="Min"
                  />
                  <span className="text-ink-3">–</span>
                  <input
                    type="number"
                    step="0.5"
                    min="0.1"
                    value={customMaxMass}
                    onChange={(e) => {
                      onChangeCustomMaxMass(e.target.value);
                      onSelectMassBracket('custom');
                    }}
                    className="h-7 w-full bg-surface-2 border border-line-strong rounded-sm px-2 text-ink text-xs zk-num"
                    placeholder="Max"
                  />
                  <Button variant="primary" size="xs" onClick={close}>
                    Done
                  </Button>
                </div>
              </div>
            )}
          </Popover>

          {hasActiveFilters && (
            <div className="flex items-center gap-1 pl-1 border-l border-line shrink-0">
              <Badge tone="accent" variant="soft" className="zk-num">
                {matchingStarsCount}/{totalSystemsCount}
              </Badge>
              <Button
                variant="ghost"
                size="xs"
                iconOnly
                icon={<X />}
                onClick={onResetFilters}
                aria-label="Clear filters"
              />
            </div>
          )}
        </div>

        {/* BOTTOM-CENTER: Separated Camera / Zoom / Layer Controls */}
        <div className="zk-overlay-panel p-1 flex items-center gap-0.5 flex-nowrap pointer-events-auto">
          {viewMode === '3d' ? (
            <>
              {(['oblique', 'top', 'edge'] as const).map((preset) => (
                <Button
                  key={preset}
                  variant="ghost"
                  size="xs"
                  aria-pressed={cameraPreset === preset}
                  onClick={() => onSelectCameraPreset(preset)}
                >
                  {preset === 'oblique' ? 'Oblique' : preset === 'top' ? 'Top' : 'Edge'}
                </Button>
              ))}
              <Button
                variant="ghost"
                size="xs"
                icon={<RotateCw />}
                aria-pressed={autoRotate3D}
                onClick={onToggleAutoRotate3D}
                title="Auto-rotate 3D Sector"
              >
                <span className="hidden xl:inline">Spin</span>
              </Button>
              <Button
                variant="ghost"
                size="xs"
                icon={<CircleDot />}
                aria-pressed={showHabitableRings}
                onClick={onToggleHabitableRings}
                title="Toggle Habitable & Explored Rings"
              >
                <span className="hidden xl:inline">Habitable</span>
              </Button>
              <Button
                variant="ghost"
                size="xs"
                icon={<Tag />}
                aria-pressed={showSectorLabels}
                onClick={onToggleSectorLabels}
                title="Toggle Sector Coordinate Watermark"
              >
                <span className="hidden 2xl:inline">Coords</span>
              </Button>
            </>
          ) : (
            <>
              <Button variant="ghost" size="xs" iconOnly icon={<ZoomIn />} onClick={onZoomIn} aria-label="Zoom in" />
              <Button variant="ghost" size="xs" iconOnly icon={<ZoomOut />} onClick={onZoomOut} aria-label="Zoom out" />
              <Button variant="ghost" size="xs" icon={<Maximize2 />} onClick={onFitToScreen}>
                <span className="hidden lg:inline">Fit</span>
              </Button>
              <span className="zk-num text-[11px] text-ink-2 px-1 whitespace-nowrap">
                {Math.round(zoom * 100)}%
              </span>
              <Button
                variant="ghost"
                size="xs"
                icon={<Tag />}
                aria-pressed={showLabels}
                onClick={onToggleLabels}
                title="Toggle Star Labels"
              >
                <span className="hidden xl:inline">Labels</span>
              </Button>
            </>
          )}

          <div className="h-4 w-px bg-line shrink-0 mx-0.5" />

          <Button
            variant="ghost"
            size="xs"
            icon={<Route />}
            aria-pressed={showHyperlanes}
            onClick={onToggleHyperlanes}
            title="Toggle Hyperlanes"
          >
            <span className="hidden lg:inline">Lanes</span>
          </Button>
          <Button
            variant="ghost"
            size="xs"
            icon={<Hexagon />}
            aria-pressed={showHexBoundaries}
            onClick={onToggleHexBoundaries}
            title="Toggle Boundaries"
          >
            <span className="hidden xl:inline">Grid</span>
          </Button>
          <Button
            variant="ghost"
            size="xs"
            icon={<Cloud />}
            aria-pressed={showNebulae}
            onClick={onToggleNebulae}
            title={hasNebula ? 'Toggle Nebula Clouds' : 'Toggle Ambient ISM Clouds'}
          >
            <span className="hidden xl:inline">{hasNebula ? 'Nebula' : 'Clouds'}</span>
          </Button>

          {sectorCachedCount > 0 && (
            <Badge tone="ok" variant="soft" className="ml-1 hidden 2xl:inline-flex zk-num">
              {sectorCachedCount} cached
            </Badge>
          )}
        </div>

        {/* BOTTOM-RIGHT: Multiplayer Presence & GPU Backend Badge */}
        <div className="flex items-center gap-1.5 pointer-events-auto shrink-0">
          <MultiplayerPresenceBadge
            galaxyId={activeCloudGalaxyId}
            presence={presence}
            connectionState={connectionState}
          />
          <GpuBackendBadge />
        </div>
      </div>
    );
  }
);

SectorFilterOverlayBar.displayName = 'SectorFilterOverlayBar';
