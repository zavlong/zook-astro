import React from 'react';
import { ArrowUpRight, Gauge, Link2, MousePointer, Pause, Play, Plus, Trash2 } from 'lucide-react';
import type { ArchitectViewMode } from '../../types/architect';
import { Button, Popover, Tabs } from '../ui';

const VIEW_TABS = [
  { id: 'galaxy' as const, label: 'Galaxy' },
  { id: 'orrery' as const, label: 'Orrery' },
  { id: 'linear' as const, label: 'Linear' },
];

export interface ArchitectToolbarProps {
  viewMode: ArchitectViewMode;
  onChangeViewMode: (m: ArchitectViewMode) => void;
  galaxyTool: 'select' | 'add' | 'hyperlane' | 'delete';
  onChangeGalaxyTool: (t: 'select' | 'add' | 'hyperlane' | 'delete') => void;
  isPaused: boolean;
  onTogglePause: () => void;
  simSpeed: number;
  onChangeSimSpeed: (s: number) => void;
  onOpenStarGenLab?: () => void;
}

export const ArchitectToolbar: React.FC<ArchitectToolbarProps> = React.memo(
  ({
    viewMode,
    onChangeViewMode,
    galaxyTool,
    onChangeGalaxyTool,
    isPaused,
    onTogglePause,
    simSpeed,
    onChangeSimSpeed,
    onOpenStarGenLab,
  }) => {
    return (
      <div
        data-tour="architect-toolbar"
        className="zk-overlay-panel absolute top-[var(--zk-hud-inset)] left-1/2 -translate-x-1/2 z-20 p-1 flex items-center gap-1 max-w-[calc(100%-2*var(--zk-drawer-w)-48px)]"
      >
        <Tabs
          aria-label="Architect viewport mode"
          items={VIEW_TABS}
          value={viewMode}
          onChange={onChangeViewMode}
        />
        {viewMode === 'galaxy' && (
          <>
            <span aria-hidden className="h-4 w-px bg-line mx-0.5" />
            <Button
              variant="ghost"
              size="sm"
              icon={<MousePointer />}
              aria-pressed={galaxyTool === 'select'}
              onClick={() => onChangeGalaxyTool('select')}
            >
              <span className="hidden lg:inline">Inspect</span>
            </Button>
            <Button
              variant="ghost"
              size="sm"
              icon={<Plus />}
              aria-pressed={galaxyTool === 'add'}
              onClick={() => onChangeGalaxyTool('add')}
            >
              <span className="hidden lg:inline">System</span>
            </Button>
            <Button
              variant="ghost"
              size="sm"
              icon={<Link2 />}
              aria-pressed={galaxyTool === 'hyperlane'}
              onClick={() => onChangeGalaxyTool('hyperlane')}
            >
              <span className="hidden lg:inline">Link</span>
            </Button>
            <Button
              variant="ghost"
              size="sm"
              icon={<Trash2 />}
              aria-pressed={galaxyTool === 'delete'}
              onClick={() => onChangeGalaxyTool('delete')}
            >
              <span className="hidden lg:inline">Remove</span>
            </Button>
          </>
        )}
        <span aria-hidden className="h-4 w-px bg-line mx-0.5" />
        <Button
          variant="ghost"
          size="sm"
          icon={isPaused ? <Play /> : <Pause />}
          onClick={onTogglePause}
          aria-label={isPaused ? 'Play simulation' : 'Pause simulation'}
        >
          <span className="hidden lg:inline">{isPaused ? 'Play' : 'Pause'}</span>
        </Button>
        <Popover
          label="Orbit speed"
          align="end"
          width={196}
          trigger={({ toggle, triggerProps }) => (
            <Button variant="ghost" size="sm" icon={<Gauge />} onClick={toggle} {...triggerProps}>
              <span className="zk-num">{simSpeed.toFixed(1)}×</span>
            </Button>
          )}
        >
          <div className="p-2 flex flex-col gap-2">
            <div className="flex items-center justify-between text-xs">
              <span className="zk-label">Orbit speed</span>
              <span className="zk-num text-ink">{simSpeed.toFixed(1)}×</span>
            </div>
            <input
              type="range"
              min={0.1}
              max={4.0}
              step={0.1}
              value={simSpeed}
              onChange={(e) => onChangeSimSpeed(parseFloat(e.target.value))}
              className="w-full cursor-pointer"
            />
          </div>
        </Popover>
        {onOpenStarGenLab && (
          <Button variant="ghost" size="sm" iconRight={<ArrowUpRight />} onClick={onOpenStarGenLab}>
            <span className="hidden lg:inline">StarGen</span>
          </Button>
        )}
      </div>
    );
  }
);
