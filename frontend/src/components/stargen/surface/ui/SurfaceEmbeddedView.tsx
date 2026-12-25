import React from 'react';
import { createPortal } from 'react-dom';
import {
  Map as MapIcon,
  Globe,
  Eye,
  Layers,
  Download,
  Hexagon,
  Sprout,
  Sparkles,
  Maximize2,
  Minimize2,
  Box,
} from 'lucide-react';
import type { RealisticPlanetBody } from '../../../../core/data/starSystemData';
import type { RealisticMoon } from '../../../../types/astrophysics';
import type {
  PlanetaryEcosystemSummary,
  PlanetaryFungiSummary,
  SpecimenSpecies,
} from '../../../../core/data/botanicalSpecimenData';
import type {
  PlanetarySurfaceModel,
  SurfaceMapLayerType,
  SurfacePointTelemetry,
} from '../surfaceGenMath';
import type { GoldbergPlanetaryTile } from '../goldbergTileGrid';
import { SurfaceTelemetryFooter } from './SurfaceTelemetryFooter';
import { PlanetaryChemistrySection } from '../PlanetaryChemistrySection';
import { SurfaceEcosystemPanel } from '../SurfaceEcosystemPanel';
import { Button } from '../../../ui';
import type { SurfaceDisplayMode } from './SurfaceTopToolbar';

export interface SurfaceEmbeddedViewProps {
  planet: RealisticPlanetBody;
  moon?: RealisticMoon | null;
  surfaceModel: PlanetarySurfaceModel | null;
  displayMode: SurfaceDisplayMode;
  onChangeDisplayMode: (m: SurfaceDisplayMode) => void;
  activeLayer: SurfaceMapLayerType;
  onChangeLayer: (l: SurfaceMapLayerType) => void;
  showCloudsOverlay: boolean;
  onToggleCloudsOverlay: () => void;
  showTileGrid: boolean;
  onToggleTileGrid: () => void;
  showGrid: boolean;
  onToggleGrid: () => void;
  showEcosystemPanel: boolean;
  onToggleEcosystemPanel: () => void;
  isFullscreen: boolean;
  onToggleFullscreen: () => void;
  onOpenSurfaceAiGen: () => void;
  onOpenSpeciesAiGen: (species: SpecimenSpecies) => void;
  onDownloadMap: () => void;
  mainDisplayArea: React.ReactNode;
  currentTelemetry: SurfacePointTelemetry;
  activeInspectedTile: GoldbergPlanetaryTile | null;
  selectedTile: GoldbergPlanetaryTile | null;
  ecosystem: PlanetaryEcosystemSummary;
  fungiEcosystem: PlanetaryFungiSummary;
}

const LAYERS: SurfaceMapLayerType[] = [
  'satellite',
  'clouds',
  'biomes',
  'topography',
  'temperature',
  'moisture',
  'plates',
];

export const SurfaceEmbeddedView: React.FC<SurfaceEmbeddedViewProps> = ({
  planet,
  moon,
  surfaceModel,
  displayMode,
  onChangeDisplayMode,
  activeLayer,
  onChangeLayer,
  showCloudsOverlay,
  onToggleCloudsOverlay,
  showTileGrid,
  onToggleTileGrid,
  showGrid,
  onToggleGrid,
  showEcosystemPanel,
  onToggleEcosystemPanel,
  isFullscreen,
  onToggleFullscreen,
  onOpenSurfaceAiGen,
  onOpenSpeciesAiGen,
  onDownloadMap,
  mainDisplayArea,
  currentTelemetry,
  activeInspectedTile,
  selectedTile,
  ecosystem,
  fungiEcosystem,
}) => {
  const toolbar = (
    <div className="flex flex-wrap items-center justify-between gap-2 bg-surface-1 p-2 rounded-md border border-line shrink-0">
      <div className="flex items-center gap-1.5 flex-wrap">
        <Button variant="ghost" size="xs" aria-pressed={displayMode === 'map'} icon={<MapIcon />} onClick={() => onChangeDisplayMode('map')}>
          Map
        </Button>
        <Button variant="ghost" size="xs" aria-pressed={displayMode === 'globe'} icon={<Globe />} onClick={() => onChangeDisplayMode('globe')}>
          Globe
        </Button>
        <Button variant="ghost" size="xs" aria-pressed={displayMode === 'voxel'} icon={<Box />} onClick={() => onChangeDisplayMode('voxel')}>
          Voxel
        </Button>
        <Button variant="ghost" size="xs" aria-pressed={displayMode === 'terrain'} icon={<Hexagon />} onClick={() => onChangeDisplayMode('terrain')}>
          Tile 3D
        </Button>
        <Button variant="ghost" size="xs" aria-pressed={displayMode === 'horizon'} icon={<Eye />} onClick={() => onChangeDisplayMode('horizon')}>
          First-Person
        </Button>
        <Button variant="secondary" size="xs" icon={<Sparkles className="text-accent" />} onClick={onOpenSurfaceAiGen}>
          AI Surface Art
        </Button>
        <Button
          variant="ghost"
          size="xs"
          aria-pressed={isFullscreen}
          icon={isFullscreen ? <Minimize2 /> : <Maximize2 />}
          onClick={onToggleFullscreen}
        >
          {isFullscreen ? 'Exit' : 'Fullscreen'}
        </Button>
      </div>

      {(displayMode === 'map' || displayMode === 'globe') && (
        <div className="flex items-center gap-1 flex-wrap">
          <span className="zk-label mr-1 flex items-center gap-1">
            <Layers className="size-3" />
            Layer
          </span>
          {LAYERS.map((layer) => (
            <Button
              key={layer}
              variant="ghost"
              size="xs"
              aria-pressed={activeLayer === layer}
              onClick={() => onChangeLayer(layer)}
              className="capitalize"
            >
              {layer === 'clouds' ? `Atmo (${Math.round((surfaceModel?.cloudOpacity ?? 0) * 100)}%)` : layer}
            </Button>
          ))}
          {activeLayer === 'satellite' && surfaceModel && !surfaceModel.isNoSurface && surfaceModel.cloudOpacity > 0.001 && (
            <Button variant="ghost" size="xs" aria-pressed={showCloudsOverlay} onClick={onToggleCloudsOverlay}>
              Clouds: {showCloudsOverlay ? `${Math.round((surfaceModel?.cloudOpacity ?? 0) * 100)}%` : 'Off'}
            </Button>
          )}
          <Button variant="ghost" size="xs" aria-pressed={showTileGrid} icon={<Hexagon />} onClick={onToggleTileGrid}>
            Hex Tiles
          </Button>
          <Button variant="ghost" size="xs" aria-pressed={showGrid} onClick={onToggleGrid}>
            Grid
          </Button>
          <Button variant="ghost" size="xs" aria-pressed={showEcosystemPanel} icon={<Sprout />} onClick={onToggleEcosystemPanel}>
            Ecosystem
          </Button>
          <Button variant="ghost" size="xs" iconOnly aria-label="Download Map" icon={<Download />} onClick={onDownloadMap} />
        </div>
      )}
    </div>
  );

  return (
    <div className="text-xs select-none flex flex-col gap-3">
      {isFullscreen && typeof document !== 'undefined'
        ? createPortal(
            <div className="fixed inset-0 z-[99999] w-screen h-screen bg-canvas overflow-hidden text-xs select-none">
              <Button
                variant="secondary"
                size="sm"
                icon={<Minimize2 />}
                onClick={onToggleFullscreen}
                className="fixed top-3 right-3 z-[100000]"
              >
                Exit Fullscreen (Esc)
              </Button>
              {mainDisplayArea}
            </div>,
            document.body
          )
        : null}

      {!isFullscreen && toolbar}
      {!isFullscreen && mainDisplayArea}

      {!isFullscreen && (
        <SurfaceTelemetryFooter
          currentTelemetry={currentTelemetry}
          showTileGrid={showTileGrid}
          isNoSurface={Boolean(surfaceModel?.isNoSurface)}
          isMoltenWorld={Boolean(surfaceModel?.isMoltenWorld)}
          cloudPct={Math.round(
            (showTileGrid || displayMode === 'terrain' || displayMode === 'horizon'
              ? activeInspectedTile?.cloudCover ?? surfaceModel?.cloudOpacity ?? 0
              : surfaceModel?.cloudOpacity ?? 0) * 100
          )}
        />
      )}

      {!isFullscreen && (
        <SurfaceEcosystemPanel
          ecosystem={ecosystem}
          fungiEcosystem={fungiEcosystem}
          activeTile={selectedTile}
          isTileView={displayMode === 'terrain' || displayMode === 'horizon'}
          isOpen={showEcosystemPanel}
          onClose={onToggleEcosystemPanel}
          onGenerateAiImage={onOpenSpeciesAiGen}
          onGenerateAiSurface={onOpenSurfaceAiGen}
        />
      )}

      {!isFullscreen && surfaceModel && (
        <PlanetaryChemistrySection planet={planet} moon={moon} surfaceModel={surfaceModel} />
      )}
    </div>
  );
};
