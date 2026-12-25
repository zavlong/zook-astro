import React from 'react';
import {
  Save,
  FolderOpen,
  Image as ImageIcon,
  Undo2,
  Search,
  RefreshCw,
  Box,
  Map as MapIcon,
  Gamepad2,
  Grid,
  Crown,
  Hexagon,
  MoreHorizontal,
  Sliders,
} from 'lucide-react';
import {
  GalaxyConfig,
  GalaxyMorphology,
  GalaxyGridData,
} from '../../../core/data/galaxyData';
import { universeCache } from '../../../core/storage/universeCache';
import { Button, Popover, PopoverItem, Select } from '../../ui';
import { GALAXY_MORPHOLOGY_OPTIONS } from '../modals/GalaxyParametersModal';

export const MORPHOLOGY_OPTIONS = GALAXY_MORPHOLOGY_OPTIONS;

export interface GalaxyTopToolbarProps {
  showUI?: boolean;
  config: GalaxyConfig;
  galaxyData: GalaxyGridData;
  customGalaxyData?: GalaxyGridData | null;
  searchCoord: string;
  setSearchCoord: (coord: string) => void;
  handleSearchSubmit: (e: React.FormEvent) => void;
  handleMorphologyChange: (m: GalaxyMorphology) => void;
  handleSaveCurrentGalaxy: () => void;
  setShowSavedGalaxiesModal: (show: boolean) => void;
  setShowImageModal: (show: boolean) => void;
  handleResetToProcedural: () => void;
  paramsOpen: boolean;
  inspectorOpen?: boolean;
  onToggleParams: () => void;
  handleRollGalaxy: () => void;
  viewMode: '2d' | '3d';
  setViewMode: (mode: '2d' | '3d') => void;
  galaxyMode: 'sectors' | 'compact';
  setGalaxyMode: (mode: 'sectors' | 'compact') => void;
  isSpawnEmpireMode?: boolean;
  onStartSpawnEmpire?: () => void;
  onSaveCompactAsSector?: () => void;
  compactStats?: {
    systemCount: number;
    hyperlaneCount: number;
    habitableCount: number;
  } | null;
}

/**
 * Single-row TOP-CENTER Observatory floating HUD capsule (DESIGN_SYSTEM.md §7).
 * Never wraps; overflows secondary actions into a Popover menu.
 */
export const GalaxyTopToolbar: React.FC<GalaxyTopToolbarProps> = React.memo(({
  showUI = true,
  config,
  galaxyData,
  customGalaxyData,
  searchCoord,
  setSearchCoord,
  handleSearchSubmit,
  handleMorphologyChange,
  handleSaveCurrentGalaxy,
  setShowSavedGalaxiesModal,
  setShowImageModal,
  handleResetToProcedural,
  paramsOpen,
  onToggleParams,
  inspectorOpen = false,
  handleRollGalaxy,
  viewMode,
  setViewMode,
  galaxyMode,
  setGalaxyMode,
  isSpawnEmpireMode = false,
  onStartSpawnEmpire,
  onSaveCompactAsSector,
  compactStats,
}) => {
  if (!showUI) return null;

  const savedCount = universeCache.getSavedGalaxies().length;

  return (
    <div
      className="pointer-events-none absolute top-[var(--zk-hud-inset)] z-20 flex justify-center transition-[left,right] duration-[var(--zk-dur-3)] ease-[var(--zk-ease-out)]"
      style={{
        left: paramsOpen ? 'calc(var(--zk-drawer-w) + 2 * var(--zk-hud-inset))' : 'var(--zk-hud-inset)',
        right: inspectorOpen ? 'calc(var(--zk-drawer-w) + 2 * var(--zk-hud-inset))' : 'var(--zk-hud-inset)',
      }}
    >
      <div
        data-tour="galaxy-toolbar"
        className="pointer-events-auto zk-overlay-panel p-1 flex items-center gap-1 flex-nowrap max-w-full"
      >
        {/* Parameters drawer toggle */}
        <Button
          variant="ghost"
          size="sm"
          icon={<Sliders />}
          aria-pressed={paramsOpen}
          onClick={onToggleParams}
          title="Toggle Galaxy Parameters Drawer"
        >
          <span className="hidden 2xl:inline">Params</span>
        </Button>

      <div className="h-4 w-px bg-line shrink-0" />

      {/* 3D / 2D Switch */}
      <div className="flex items-center gap-0.5 shrink-0">
        <Button
          variant="ghost"
          size="sm"
          icon={<Box />}
          aria-pressed={viewMode === '3d'}
          onClick={() => setViewMode('3d')}
          title="3D WebGPU Galaxy View"
        >
          3D
        </Button>
        <Button
          variant="ghost"
          size="sm"
          icon={<MapIcon />}
          aria-pressed={viewMode === '2d'}
          onClick={() => setViewMode('2d')}
          title="2D Hex Map View"
        >
          2D
        </Button>
      </div>

      <div className="h-4 w-px bg-line shrink-0" />

      {/* Sectors / Game Mode Switch */}
      <div className="flex items-center gap-0.5 shrink-0">
        <Button
          variant="ghost"
          size="sm"
          icon={<Grid />}
          aria-pressed={galaxyMode === 'sectors'}
          onClick={() => setGalaxyMode('sectors')}
          title="50×50 Sector Grid"
        >
          <span className="hidden lg:inline">Sectors</span>
        </Button>
        <Button
          variant="ghost"
          size="sm"
          icon={<Gamepad2 />}
          aria-pressed={galaxyMode === 'compact'}
          onClick={() => setGalaxyMode('compact')}
          title="Compact 4X Game Mode"
        >
          <span className="hidden lg:inline">Game</span>
        </Button>
      </div>

      <div className="h-4 w-px bg-line shrink-0 hidden md:block" />

      {/* Compact Morphology Selector */}
      <div className="hidden md:block w-[176px] shrink-0">
        <Select
          aria-label="Galaxy morphology"
          size="sm"
          value={config.morphology}
          options={GALAXY_MORPHOLOGY_OPTIONS.map((m) => ({
            value: m.value,
            label: m.label,
          }))}
          onChange={handleMorphologyChange}
        />
      </div>

      {/* Live Telemetry Summary Pill */}
      <span className="hidden 2xl:inline-flex items-center gap-1.5 px-2 text-[11px] zk-num text-ink-2 whitespace-nowrap shrink-0">
        {galaxyMode === 'compact' && compactStats ? (
          <>
            <span>{compactStats.systemCount.toLocaleString()} sys</span>
            <span className="text-ink-3">·</span>
            <span>{compactStats.habitableCount} HZ</span>
          </>
        ) : (
          <>
            <span>{galaxyData.stats.activeSectors.toLocaleString()} sec</span>
            <span className="text-ink-3">·</span>
            <span>~{(galaxyData.stats.totalEstimatedStars / 1000).toFixed(0)}k ★</span>
          </>
        )}
      </span>

      {/* Quick Search Popover */}
      <Popover
        label="Search sector coordinate"
        align="end"
        width={240}
        trigger={({ toggle, open, triggerProps }) => (
          <Button
            variant="ghost"
            size="sm"
            iconOnly
            icon={<Search />}
            aria-pressed={open}
            onClick={toggle}
            aria-label="Find sector coordinate"
            title="Find sector coordinate (e.g. 2525)"
            {...triggerProps}
          />
        )}
      >
        {(close) => (
          <form
            onSubmit={(e) => {
              handleSearchSubmit(e);
              close();
            }}
            className="p-2.5 flex items-center gap-1.5"
          >
            <input
              type="text"
              placeholder={galaxyMode === 'compact' ? 'Star or coord…' : 'Sector coord (2525)…'}
              value={searchCoord}
              onChange={(e) => setSearchCoord(e.target.value)}
              autoFocus
              className="h-7 flex-1 min-w-0 px-2 text-xs font-mono bg-surface-2 border border-line-strong rounded-sm text-ink placeholder:text-ink-3 focus:outline-none focus:border-accent"
            />
            <Button type="submit" variant="primary" size="sm">
              Go
            </Button>
          </form>
        )}
      </Popover>

      {galaxyMode === 'compact' && onStartSpawnEmpire && (
        <Button
          variant={isSpawnEmpireMode ? 'accent' : 'secondary'}
          size="sm"
          icon={<Crown />}
          onClick={onStartSpawnEmpire}
          title="Establish an empire on a habitable system"
        >
          <span className="hidden lg:inline">
            {isSpawnEmpireMode ? 'Pick Star…' : 'Empire'}
          </span>
        </Button>
      )}

      {/* Reroll */}
      <Button
        variant="primary"
        size="sm"
        icon={<RefreshCw />}
        onClick={handleRollGalaxy}
        title="Roll new galaxy seed"
      >
        <span className="hidden lg:inline">Reroll</span>
      </Button>

      {/* Overflow Actions Popover */}
      <Popover
        label="Galaxy actions"
        align="end"
        width={230}
        trigger={({ toggle, open, triggerProps }) => (
          <Button
            variant="ghost"
            size="sm"
            iconOnly
            icon={<MoreHorizontal />}
            aria-pressed={open}
            onClick={toggle}
            aria-label="More galaxy actions"
            title="Save, Load, Import Image, Export"
            {...triggerProps}
          />
        )}
      >
        {(close) => (
          <div className="py-1.5">
            <PopoverItem
              icon={<Save />}
              hint="Ctrl+S"
              onClick={() => {
                handleSaveCurrentGalaxy();
                close();
              }}
            >
              Save Galaxy
            </PopoverItem>
            <PopoverItem
              icon={<FolderOpen />}
              hint={savedCount > 0 ? String(savedCount) : undefined}
              onClick={() => {
                setShowSavedGalaxiesModal(true);
                close();
              }}
            >
              Saved Galaxies
            </PopoverItem>
            <PopoverItem
              icon={<ImageIcon />}
              onClick={() => {
                setShowImageModal(true);
                close();
              }}
            >
              Import / Quantize Image
            </PopoverItem>
            {customGalaxyData && (
              <PopoverItem
                icon={<Undo2 />}
                onClick={() => {
                  handleResetToProcedural();
                  close();
                }}
              >
                Reset to Procedural
              </PopoverItem>
            )}
            {galaxyMode === 'compact' && onSaveCompactAsSector && (
              <PopoverItem
                icon={<Hexagon />}
                onClick={() => {
                  onSaveCompactAsSector();
                  close();
                }}
              >
                Save as Sector
              </PopoverItem>
            )}
          </div>
        )}
      </Popover>
      </div>
    </div>
  );
});

GalaxyTopToolbar.displayName = 'GalaxyTopToolbar';
