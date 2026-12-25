/**
 * Observatory Top-Center Single-Row Floating HUD Toolbar for StarGen Lab.
 */

import React from 'react';
import {
  Box,
  Compass,
  Dices,
  FileCode,
  Globe,
  Layers,
  MoreHorizontal,
  RefreshCw,
  Settings2,
  Sliders,
  SlidersHorizontal,
  Tag,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type {
  CustomStellarConfig,
  RealisticStarSystemResult,
} from '../../../core/data/starSystemData';
import type { SectorEmpire } from '../../../core/data/empireSession';
import type { StarSystem } from '../../../types/astrophysics';
import { Badge, Button, Popover, PopoverItem, Tabs } from '../../ui';
import { clamp } from '../types';

export interface StarGenHeaderControlsProps {
  showUI: boolean;
  mapMode: 'orrery3d' | 'schematic' | 'orrery2d';
  setMapMode: React.Dispatch<React.SetStateAction<'orrery3d' | 'schematic' | 'orrery2d'>>;
  mapZoom: number;
  setMapZoom: React.Dispatch<React.SetStateAction<number>>;
  showLabels: boolean;
  setShowLabels: React.Dispatch<React.SetStateAction<boolean>>;
  showParamsDrawer: boolean;
  setShowParamsDrawer: React.Dispatch<React.SetStateAction<boolean>>;
  showPreProgramModal: boolean;
  currentEmpire: SectorEmpire | null;
  systemResult: RealisticStarSystemResult | null;
  isFromCache: boolean;
  customStellarConfig: CustomStellarConfig | undefined;
  onRollPureIMF: () => void;
  onRerollKeepSliders: () => void;
  onRerollPlanetsOnly: () => void;
  onOpenSystemEditor: () => void;
  onOpenPreProgramModal: () => void;
  onInspectInSector3D?: (starSystem: StarSystem) => void;
  onSendZoneToArchitect: (zoneIdx: number) => void;
  onOpenJsonModal: () => void;
}

export const StarGenHeaderControls: React.FC<StarGenHeaderControlsProps> = ({
  showUI,
  mapMode,
  setMapMode,
  mapZoom,
  setMapZoom,
  showLabels,
  setShowLabels,
  showParamsDrawer,
  setShowParamsDrawer,
  showPreProgramModal,
  currentEmpire,
  systemResult,
  isFromCache,
  customStellarConfig,
  onRollPureIMF,
  onRerollKeepSliders,
  onRerollPlanetsOnly,
  onOpenSystemEditor,
  onOpenPreProgramModal,
  onInspectInSector3D,
  onSendZoneToArchitect,
  onOpenJsonModal,
}) => {
  if (!showUI) return null;

  const isCustomStars = Boolean(customStellarConfig?.enabled);

  return (
    <div
      data-tour="stargen-toolbar"
      className="pointer-events-auto absolute top-[var(--zk-hud-inset)] left-1/2 -translate-x-1/2 z-30 flex items-center gap-1 zk-overlay-panel p-1 max-w-[calc(100vw-24px)]"
    >
      <div data-tour="stargen-views" className="shrink-0">
        <Tabs
          aria-label="Star system view mode"
          variant="segmented"
          size="sm"
          value={mapMode}
          onChange={(next) => setMapMode(next)}
          items={[
            { id: 'orrery3d', label: '3D', icon: <Box className="size-3.5" /> },
            { id: 'orrery2d', label: '2D', icon: <Compass className="size-3.5" /> },
            { id: 'schematic', label: 'Schematic', icon: <Layers className="size-3.5" /> },
          ]}
        />
      </div>

      <div className="h-4 w-px bg-line mx-0.5 shrink-0" />

      <Button
        variant="secondary"
        size="sm"
        onClick={onRollPureIMF}
        icon={<Dices className="size-3.5 text-accent" />}
        title="Roll random system from Kroupa/Chabrier IMF"
      >
        Roll
      </Button>

      <Button
        variant="ghost"
        size="sm"
        onClick={onRerollKeepSliders}
        icon={<RefreshCw className="size-3.5 text-signal" />}
        title="Re-roll with current mass, age & metallicity"
      >
        Re-Roll
      </Button>

      <Button
        variant={isCustomStars || showPreProgramModal ? 'accent' : 'ghost'}
        size="sm"
        aria-pressed={isCustomStars || showPreProgramModal}
        onClick={onOpenPreProgramModal}
        icon={<Sliders className="size-3.5" />}
        title="Open live Custom Star Programming drawer"
      >
        Stars
      </Button>

      <div data-tour="stargen-params" className="shrink-0">
        <Button
          variant={showParamsDrawer ? 'accent' : 'ghost'}
          size="sm"
          aria-pressed={showParamsDrawer}
          onClick={() => setShowParamsDrawer((v) => !v)}
          icon={<SlidersHorizontal className="size-3.5" />}
          title="Toggle system physical parameters drawer"
        >
          Params
        </Button>
      </div>

      {mapMode === 'orrery2d' && (
        <Button
          variant="ghost"
          size="sm"
          onClick={() => setShowLabels((v) => !v)}
          aria-pressed={showLabels}
          aria-keyshortcuts="l"
          icon={<Tag className="size-3.5" />}
          title="Toggle planet & star labels (L)"
        >
          Labels
        </Button>
      )}

      {mapMode === 'schematic' && (
        <div className="flex items-center gap-0.5 px-1 border-l border-line">
          <Button
            variant="ghost"
            size="sm"
            iconOnly
            onClick={() => setMapZoom((z) => clamp(+(z - 0.2).toFixed(1), 1.0, 2.4))}
            title="Zoom out schematic"
            aria-label="Zoom out schematic"
            icon={<ZoomOut className="size-3.5" />}
          />
          <span className="zk-num text-[11px] text-ink-2 px-1">
            {Math.round(mapZoom * 100)}%
          </span>
          <Button
            variant="ghost"
            size="sm"
            iconOnly
            onClick={() => setMapZoom((z) => clamp(+(z + 0.2).toFixed(1), 1.0, 2.4))}
            title="Zoom in schematic"
            aria-label="Zoom in schematic"
            icon={<ZoomIn className="size-3.5" />}
          />
        </div>
      )}

      {currentEmpire && (
        <Badge tone="accent" variant="outline" className="hidden lg:inline-flex shrink-0">
          <span
            className="size-1.5 rounded-full"
            style={{ backgroundColor: currentEmpire.color }}
          />
          <span className="truncate max-w-[110px]">{currentEmpire.name}</span>
        </Badge>
      )}

      <Popover
        label="System tools and export"
        align="end"
        width={230}
        trigger={({ toggle, triggerProps }) => (
          <Button
            variant="ghost"
            size="sm"
            iconOnly
            onClick={toggle}
            title="More system actions"
            aria-label="More system actions"
            icon={<MoreHorizontal className="size-3.5" />}
            {...triggerProps}
          />
        )}
      >
        {(close) => (
          <div className="py-1">
            <PopoverItem
              icon={<RefreshCw className="size-3.5 text-signal" />}
              onClick={() => {
                close();
                onRerollPlanetsOnly();
              }}
            >
              Re-roll Planets Only
            </PopoverItem>
            <PopoverItem
              icon={<Settings2 className="size-3.5 text-accent" />}
              onClick={() => {
                close();
                onOpenSystemEditor();
              }}
            >
              Edit System
            </PopoverItem>
            <PopoverItem
              icon={<FileCode className="size-3.5 text-ink-2" />}
              onClick={() => {
                close();
                onOpenJsonModal();
              }}
            >
              Import / Export JSON &amp; Script
            </PopoverItem>
            {onInspectInSector3D && systemResult && (
              <PopoverItem
                icon={<Globe className="size-3.5 text-ok" />}
                onClick={() => {
                  close();
                  onInspectInSector3D(systemResult as unknown as StarSystem);
                }}
              >
                Open in Sector 3D
              </PopoverItem>
            )}
            {systemResult && systemResult.zones.length > 0 && (
              <PopoverItem
                icon={<Layers className="size-3.5 text-signal" />}
                onClick={() => {
                  close();
                  onSendZoneToArchitect(0);
                }}
              >
                Send to 3D Architect
              </PopoverItem>
            )}
            {isFromCache && (
              <div className="px-3 py-1.5 border-t border-line text-[10px] text-ink-3 font-mono">
                Loaded from local cache
              </div>
            )}
          </div>
        )}
      </Popover>
    </div>
  );
};
