import React from 'react';
import {
  Map as MapIcon,
  Globe,
  Eye,
  Layers,
  Download,
  Hexagon,
  Sparkles,
  Box,
  SlidersHorizontal,
  PanelRight,
  Grid,
  Cloud,
} from 'lucide-react';
import type { SurfaceMapLayerType } from '../surfaceGenMath';
import { Button, Popover, PopoverItem } from '../../../ui';

export type SurfaceDisplayMode = 'map' | 'globe' | 'voxel' | 'terrain' | 'horizon';

export interface SurfaceTopToolbarProps {
  displayMode: SurfaceDisplayMode;
  onChangeDisplayMode: (mode: SurfaceDisplayMode) => void;
  activeLayer: SurfaceMapLayerType;
  onChangeLayer: (layer: SurfaceMapLayerType) => void;
  cloudPct: number;
  canToggleClouds: boolean;
  showCloudsOverlay: boolean;
  onToggleCloudsOverlay: () => void;
  showTileGrid: boolean;
  onToggleTileGrid: () => void;
  showGrid: boolean;
  onToggleGrid: () => void;
  onDownloadMap: () => void;
  onOpenAiSurface: () => void;
  drawerOpen: boolean;
  onToggleDrawer: () => void;
}

const LAYERS: Array<{ id: SurfaceMapLayerType; label: string }> = [
  { id: 'satellite', label: 'Satellite' },
  { id: 'clouds', label: 'Atmosphere' },
  { id: 'biomes', label: 'Biomes' },
  { id: 'topography', label: 'Topography' },
  { id: 'temperature', label: 'Temperature' },
  { id: 'moisture', label: 'Moisture' },
  { id: 'plates', label: 'Tectonic Plates' },
];

export const SurfaceTopToolbar: React.FC<SurfaceTopToolbarProps> = ({
  displayMode,
  onChangeDisplayMode,
  activeLayer,
  onChangeLayer,
  cloudPct,
  canToggleClouds,
  showCloudsOverlay,
  onToggleCloudsOverlay,
  showTileGrid,
  onToggleTileGrid,
  showGrid,
  onToggleGrid,
  onDownloadMap,
  onOpenAiSurface,
  drawerOpen,
  onToggleDrawer,
}) => {
  const is2DMode = displayMode === 'map' || displayMode === 'globe';

  return (
    <div
      className="pointer-events-none absolute top-[var(--zk-hud-inset)] z-20 flex justify-center transition-[left,right] duration-[var(--zk-dur-3)] ease-[var(--zk-ease-out)]"
      style={{
        left: 'var(--zk-hud-inset)',
        right: drawerOpen ? 'calc(420px + 2 * var(--zk-hud-inset))' : 'var(--zk-hud-inset)',
      }}
    >
    <div
      data-tour="surface-toolbar"
      className="pointer-events-auto zk-overlay-panel p-1 flex items-center gap-1 flex-nowrap whitespace-nowrap max-w-full overflow-x-auto"
    >
      <Button
        variant="ghost"
        size="sm"
        aria-pressed={displayMode === 'map'}
        icon={<MapIcon />}
        onClick={() => onChangeDisplayMode('map')}
      >
        <span className="hidden lg:inline">Map</span>
      </Button>
      <Button
        variant="ghost"
        size="sm"
        aria-pressed={displayMode === 'globe'}
        icon={<Globe />}
        onClick={() => onChangeDisplayMode('globe')}
      >
        <span className="hidden lg:inline">Globe</span>
      </Button>
      <Button
        variant="ghost"
        size="sm"
        aria-pressed={displayMode === 'voxel'}
        icon={<Box />}
        onClick={() => onChangeDisplayMode('voxel')}
      >
        <span className="hidden lg:inline">Voxel</span>
      </Button>
      <Button
        variant="ghost"
        size="sm"
        aria-pressed={displayMode === 'terrain'}
        icon={<Hexagon />}
        onClick={() => onChangeDisplayMode('terrain')}
      >
        <span className="hidden lg:inline">Tile 3D</span>
      </Button>
      <Button
        variant="ghost"
        size="sm"
        aria-pressed={displayMode === 'horizon'}
        icon={<Eye />}
        onClick={() => onChangeDisplayMode('horizon')}
      >
        <span className="hidden lg:inline">Horizon</span>
      </Button>

      {is2DMode && (
        <>
          <div className="h-4 w-px bg-line mx-0.5 shrink-0" aria-hidden />
          <Popover
            label="Surface layers and overlays"
            align="end"
            width={230}
            trigger={({ toggle, triggerProps }) => (
              <Button
                variant="ghost"
                size="sm"
                icon={<SlidersHorizontal />}
                onClick={toggle}
                {...triggerProps}
              >
                <span className="hidden md:inline">Layers</span>
              </Button>
            )}
          >
            {(close) => (
              <div className="p-1 flex flex-col gap-0.5">
                <div className="px-2 py-1 zk-label">Surface Layer</div>
                {LAYERS.map((l) => (
                  <PopoverItem
                    key={l.id}
                    icon={<Layers className="size-3.5" />}
                    active={activeLayer === l.id}
                    onClick={() => {
                      onChangeLayer(l.id);
                      close();
                    }}
                  >
                    {l.id === 'clouds' ? `Atmosphere (${cloudPct}%)` : l.label}
                  </PopoverItem>
                ))}

                <div className="my-1 border-t border-line" />
                <div className="px-2 py-1 zk-label">Overlays</div>

                {activeLayer === 'satellite' && canToggleClouds && (
                  <PopoverItem
                    icon={<Cloud className="size-3.5" />}
                    active={showCloudsOverlay}
                    onClick={onToggleCloudsOverlay}
                  >
                    Cloud Deck ({showCloudsOverlay ? `${cloudPct}%` : 'Off'})
                  </PopoverItem>
                )}
                <PopoverItem
                  icon={<Hexagon className="size-3.5" />}
                  active={showTileGrid}
                  onClick={onToggleTileGrid}
                >
                  Goldberg Hex Tiles
                </PopoverItem>
                <PopoverItem
                  icon={<Grid className="size-3.5" />}
                  active={showGrid}
                  onClick={onToggleGrid}
                >
                  Lat / Lon Graticule
                </PopoverItem>

                <div className="my-1 border-t border-line" />
                <PopoverItem
                  icon={<Download className="size-3.5" />}
                  onClick={() => {
                    onDownloadMap();
                    close();
                  }}
                >
                  Export Map PNG
                </PopoverItem>
              </div>
            )}
          </Popover>
        </>
      )}

      <div className="h-4 w-px bg-line mx-0.5 shrink-0" aria-hidden />

      <Button
        variant="ghost"
        size="sm"
        icon={<Sparkles className="text-solar" />}
        onClick={onOpenAiSurface}
        title="Generate AI landscape artwork"
      >
        <span className="hidden xl:inline">AI Art</span>
      </Button>

      <Button
        variant="ghost"
        size="sm"
        aria-pressed={drawerOpen}
        icon={<PanelRight />}
        onClick={onToggleDrawer}
        title="Toggle planetary dossier drawer"
      >
        <span className="hidden md:inline">Dossier</span>
      </Button>
    </div>
    </div>
  );
};
