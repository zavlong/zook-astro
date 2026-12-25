import React from 'react';
import {
  Search,
  Sliders,
  RefreshCw,
  Crown,
  Edit3,
  Download,
  Save,
  Plus,
  Move,
  Trash2,
  MapPin,
  Box,
  Map as MapIcon,
  MoreHorizontal,
} from 'lucide-react';
import {
  SectorHexConfig,
  SectorHexGridData,
  SectorHexSystem,
} from '../../../core/data/sectorData';
import { universeCache } from '../../../core/storage/universeCache';
import { Button, Popover, PopoverItem, Select, toast } from '../../ui';
import {
  SECTOR_PRESETS,
  type SectorPreset,
  type SectorPresetKey,
} from './sectorPresets';

export { SECTOR_PRESETS, type SectorPreset, type SectorPresetKey };

export interface SectorTopToolbarProps {
  showUI?: boolean;
  config: SectorHexConfig;
  gridData: SectorHexGridData;
  activePreset: SectorPresetKey | null;
  onSelectPreset: (preset: SectorPreset) => void;
  presets?: SectorPreset[];
  paramsOpen: boolean;
  inspectorOpen?: boolean;
  onToggleParams: () => void;
  searchCoord: string;
  onSearchCoordChange: (value: string) => void;
  onSearchSubmit: (e: React.FormEvent) => void;
  isSpawnEmpireMode: boolean;
  onStartSpawnEmpire: () => void;
  isSectorEditMode: boolean;
  onToggleSectorEditMode: () => void;
  onRollNewSector: () => void;
  onOpenSectorExportModal: () => void;
  onOpenPlaceInGalaxyModal?: () => void;
  onSaveUniverse?: () => void;
  isMovingSystem: boolean;
  onToggleMovingSystem: () => void;
  selectedCoord: string | null;
  selectedSystem: SectorHexSystem | null;
  onPlaceNewSystem: (col: number, row: number) => void;
  onOpenSystemEditor: (system: SectorHexSystem) => void;
  onDeleteSystem: (system: SectorHexSystem) => void;
  viewMode?: '2d' | '3d';
  setViewMode?: (mode: '2d' | '3d') => void;
}

/**
 * Single-row TOP-CENTER Observatory floating HUD capsule (DESIGN_SYSTEM.md §7).
 * Never wraps; overflows secondary sector actions into a Popover menu.
 */
export const SectorTopToolbar: React.FC<SectorTopToolbarProps> = React.memo(
  ({
    showUI = true,
    config,
    gridData,
    activePreset,
    onSelectPreset,
    presets = SECTOR_PRESETS,
    paramsOpen,
    inspectorOpen = false,
    onToggleParams,
    searchCoord,
    onSearchCoordChange,
    onSearchSubmit,
    isSpawnEmpireMode,
    onStartSpawnEmpire,
    isSectorEditMode,
    onToggleSectorEditMode,
    onRollNewSector,
    onOpenSectorExportModal,
    onOpenPlaceInGalaxyModal,
    onSaveUniverse,
    isMovingSystem,
    onToggleMovingSystem,
    selectedCoord,
    selectedSystem,
    onPlaceNewSystem,
    onOpenSystemEditor,
    onDeleteSystem,
    viewMode = '3d',
    setViewMode,
  }) => {
    const handleSave = () => {
      if (onSaveUniverse) {
        onSaveUniverse();
        return;
      }
      const galConfig = universeCache.getActiveGalaxyConfig();
      const secCount = universeCache.getLoadedSectorCount();
      const sysCount = universeCache.getLoadedSystemCount();
      void universeCache
        .saveCurrentUniverseToCloud(
          galConfig,
          galConfig.name || `Galaxy Seed #${galConfig.seed}`,
          `Saved from Sector ${config.name || config.coord || ''}`
        )
        .then((saved) => {
          toast({
            tone: 'ok',
            title: `Saved Universe (Seed #${saved.seed})`,
            description: `${secCount} sectors · ${sysCount} systems cached`,
          });
        });
    };

    return (
      <>
        {showUI && (
          <div
            className="pointer-events-none absolute top-[var(--zk-hud-inset)] z-20 flex justify-center transition-[left,right] duration-[var(--zk-dur-3)] ease-[var(--zk-ease-out)]"
            style={{
              left: paramsOpen ? 'calc(var(--zk-drawer-w) + 2 * var(--zk-hud-inset))' : 'var(--zk-hud-inset)',
              right: inspectorOpen ? 'calc(var(--zk-drawer-w) + 2 * var(--zk-hud-inset))' : 'var(--zk-hud-inset)',
            }}
          >
            <div
              data-tour="sector-toolbar"
              className="pointer-events-auto zk-overlay-panel p-1 flex items-center gap-1 flex-nowrap max-w-full"
            >
              <Button
                variant="ghost"
                size="sm"
                icon={<Sliders />}
                aria-pressed={paramsOpen}
                onClick={onToggleParams}
                title="Toggle Sector Parameters Drawer"
              >
                <span className="hidden 2xl:inline">Params</span>
              </Button>

            {setViewMode && (
              <>
                <div className="h-4 w-px bg-line shrink-0" />
                <div className="flex items-center gap-0.5 shrink-0">
                  <Button
                    variant="ghost"
                    size="sm"
                    icon={<Box />}
                    aria-pressed={viewMode === '3d'}
                    onClick={() => setViewMode('3d')}
                    title="3D WebGPU Sector View"
                  >
                    3D
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    icon={<MapIcon />}
                    aria-pressed={viewMode === '2d'}
                    onClick={() => setViewMode('2d')}
                    title="2D Hex Sector Map"
                  >
                    2D
                  </Button>
                </div>
              </>
            )}

            <div className="h-4 w-px bg-line shrink-0 hidden md:block" />

            {/* Compact Preset Select */}
            <div className="hidden md:block w-40 shrink-0">
              <Select
                aria-label="Sector preset"
                size="sm"
                value={activePreset ?? 'disk'}
                options={presets.map((p) => ({ value: p.id, label: p.label }))}
                onChange={(val) => {
                  const found = presets.find((p) => p.id === val);
                  if (found) onSelectPreset(found);
                }}
              />
            </div>

            <span className="hidden 2xl:inline-flex items-center gap-1.5 px-2 text-[11px] zk-num text-ink-2 whitespace-nowrap shrink-0">
              <span>{config.columns}×{config.rows}</span>
              <span className="text-ink-3">·</span>
              <span>{gridData.systems.length} sys</span>
              <span className="text-ink-3">·</span>
              <span>{Math.round(config.density * 100)}%</span>
            </span>

            {/* Search Popover */}
            <Popover
              label="Search star or coordinate"
              align="end"
              width={250}
              trigger={({ toggle, open, triggerProps }) => (
                <Button
                  variant="ghost"
                  size="sm"
                  iconOnly
                  icon={<Search />}
                  aria-pressed={open}
                  onClick={toggle}
                  aria-label="Find star or coordinate"
                  title="Find star or coordinate (e.g. 0408, Sol)"
                  {...triggerProps}
                />
              )}
            >
              {(close) => (
                <form
                  onSubmit={(e) => {
                    onSearchSubmit(e);
                    close();
                  }}
                  className="p-2.5 flex items-center gap-1.5"
                >
                  <input
                    type="text"
                    placeholder="Coord or star name…"
                    value={searchCoord}
                    onChange={(e) => onSearchCoordChange(e.target.value)}
                    autoFocus
                    className="h-7 flex-1 min-w-0 px-2 text-xs font-mono bg-surface-2 border border-line-strong rounded-sm text-ink placeholder:text-ink-3 focus:outline-none focus:border-accent"
                  />
                  <Button type="submit" variant="primary" size="sm">
                    Go
                  </Button>
                </form>
              )}
            </Popover>

            <Button
              variant={isSpawnEmpireMode ? 'accent' : 'ghost'}
              size="sm"
              icon={<Crown />}
              onClick={onStartSpawnEmpire}
              title="Establish an alien empire on a habitable system"
            >
              <span className="hidden lg:inline">
                {isSpawnEmpireMode ? 'Pick Star…' : 'Empire'}
              </span>
            </Button>

            <Button
              variant={isSectorEditMode ? 'accent' : 'ghost'}
              size="sm"
              icon={<Edit3 />}
              aria-pressed={isSectorEditMode}
              onClick={onToggleSectorEditMode}
              title="Toggle Sector Edit Mode"
            >
              <span className="hidden lg:inline">
                {isSectorEditMode ? 'Editing' : 'Edit'}
              </span>
            </Button>

            <Button
              variant="primary"
              size="sm"
              icon={<RefreshCw />}
              onClick={onRollNewSector}
              title="Generate a new randomized sector"
            >
              <span className="hidden lg:inline">Roll</span>
            </Button>

            <Popover
              label="Sector actions"
              align="end"
              width={220}
              trigger={({ toggle, open, triggerProps }) => (
                <Button
                  variant="ghost"
                  size="sm"
                  iconOnly
                  icon={<MoreHorizontal />}
                  aria-pressed={open}
                  onClick={toggle}
                  aria-label="More sector actions"
                  title="Export, Place in Galaxy, Save"
                  {...triggerProps}
                />
              )}
            >
              {(close) => (
                <div className="py-1.5">
                  <PopoverItem
                    icon={<Download />}
                    onClick={() => {
                      onOpenSectorExportModal();
                      close();
                    }}
                  >
                    Export / Import Sector
                  </PopoverItem>
                  {onOpenPlaceInGalaxyModal && (
                    <PopoverItem
                      icon={<MapPin />}
                      hint={config.coord ? `#${config.coord}` : undefined}
                      onClick={() => {
                        onOpenPlaceInGalaxyModal();
                        close();
                      }}
                    >
                      Place in Galaxy
                    </PopoverItem>
                  )}
                  <PopoverItem
                    icon={<Save />}
                    onClick={() => {
                      handleSave();
                      close();
                    }}
                  >
                    Save Universe
                  </PopoverItem>
                </div>
              )}
            </Popover>
            </div>
          </div>
        )}

        {/* Compact Edit Mode Floating Sub-Bar */}
        {showUI && isSectorEditMode && (
          <div className="zk-overlay-panel zk-corner-ticks zk-corner-ticks-solar absolute top-[calc(var(--zk-hud-inset)+var(--zk-toolbar-h)+8px)] left-1/2 -translate-x-1/2 z-20 p-1 flex items-center gap-1 flex-nowrap border-solar/40">
            <span className="zk-label text-solar px-2 whitespace-nowrap">
              {isMovingSystem && selectedSystem
                ? `Click hex to move ${selectedSystem.name}`
                : 'Architect Edit'}
            </span>
            <Button
              variant="secondary"
              size="xs"
              icon={<Plus />}
              onClick={() => {
                if (selectedCoord) {
                  onPlaceNewSystem(
                    parseInt(selectedCoord.slice(0, 2), 10),
                    parseInt(selectedCoord.slice(2, 4), 10)
                  );
                } else {
                  onPlaceNewSystem(Math.round(config.columns / 2), Math.round(config.rows / 2));
                }
              }}
            >
              Place Star
            </Button>
            {selectedSystem && (
              <>
                <Button
                  variant="secondary"
                  size="xs"
                  icon={<Edit3 />}
                  onClick={() => onOpenSystemEditor(selectedSystem)}
                >
                  Edit System
                </Button>
                <Button
                  variant={isMovingSystem ? 'accent' : 'ghost'}
                  size="xs"
                  icon={<Move />}
                  onClick={onToggleMovingSystem}
                >
                  {isMovingSystem ? 'Cancel' : 'Move'}
                </Button>
                <Button
                  variant="danger"
                  size="xs"
                  icon={<Trash2 />}
                  onClick={() => onDeleteSystem(selectedSystem)}
                >
                  Delete
                </Button>
              </>
            )}
          </div>
        )}
      </>
    );
  }
);

SectorTopToolbar.displayName = 'SectorTopToolbar';
