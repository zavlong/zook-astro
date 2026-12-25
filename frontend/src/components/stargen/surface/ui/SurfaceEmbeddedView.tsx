import React from 'react';
import { createPortal } from 'react-dom';
import {
  Map as MapIcon,
  Globe,
  Mountain,
  Footprints,
  Layers,
  Download,
  Hexagon,
  Sprout,
  Maximize2,
  Minimize2,
  Cloud,
} from 'lucide-react';
import type { RealisticPlanetBody } from '../../../../core/data/starSystemData';
import type { RealisticMoon } from '../../../../types/astrophysics';
import type {
  PlanetaryEcosystemSummary,
  PlanetaryFungiSummary,
  SpecimenSpecies,
} from '../../../../core/data/botanicalSpecimenData';
import {
  SURFACE_DISPLAY_LAYERS,
  SURFACE_OVERLAY_FLAGS,
  hasOverlayFlag,
  type PlanetarySurfaceModel,
  type SurfaceDisplayLayer,
  type SurfacePointTelemetry,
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
  displayLayer: SurfaceDisplayLayer;
  onChangeDisplayLayer: (layer: SurfaceDisplayLayer) => void;
  cloudCoverage: number;
  defaultCloudCoverage: number;
  canAdjustClouds: boolean;
  onChangeCloudCoverage: (value: number) => void;
  overlayFlags: number;
  onToggleOverlayFlag: (flag: number) => void;
  showHexTiles: boolean;
  showEcosystemPanel: boolean;
  onToggleEcosystemPanel: () => void;
  isFullscreen: boolean;
  onToggleFullscreen: () => void;
  onOpenSpeciesAiGen: (species: SpecimenSpecies) => void;
  onDownloadMap: () => void;
  mainDisplayArea: React.ReactNode;
  currentTelemetry: SurfacePointTelemetry;
  activeInspectedTile: GoldbergPlanetaryTile | null;
  selectedTile: GoldbergPlanetaryTile | null;
  ecosystem: PlanetaryEcosystemSummary;
  fungiEcosystem: PlanetaryFungiSummary;
}

export const SurfaceEmbeddedView: React.FC<SurfaceEmbeddedViewProps> = ({
  planet,
  moon,
  surfaceModel,
  displayMode,
  onChangeDisplayMode,
  displayLayer,
  onChangeDisplayLayer,
  cloudCoverage,
  defaultCloudCoverage,
  canAdjustClouds,
  onChangeCloudCoverage,
  overlayFlags,
  onToggleOverlayFlag,
  showHexTiles,
  showEcosystemPanel,
  onToggleEcosystemPanel,
  isFullscreen,
  onToggleFullscreen,
  onOpenSpeciesAiGen,
  onDownloadMap,
  mainDisplayArea,
  currentTelemetry,
  selectedTile,
  ecosystem,
  fungiEcosystem,
}) => {
  const cloudPct = Math.round(cloudCoverage * 100);
  const cloudsOn = cloudCoverage > 0.001;
  const gridActive = hasOverlayFlag(overlayFlags, SURFACE_OVERLAY_FLAGS.GRID);

  const handleToggleClouds = () => {
    onChangeCloudCoverage(cloudsOn ? 0 : Math.max(0.25, defaultCloudCoverage));
  };

  const toolbar = (
    <div className="flex flex-wrap items-center justify-between gap-2 bg-surface-1 p-2 rounded-md border border-line shrink-0">
      <div className="flex items-center gap-1.5 flex-wrap">
        <Button variant="ghost" size="xs" aria-pressed={displayMode === 'map'} icon={<MapIcon />} onClick={() => onChangeDisplayMode('map')}>
          Map
        </Button>
        <Button variant="ghost" size="xs" aria-pressed={displayMode === 'globe'} icon={<Globe />} onClick={() => onChangeDisplayMode('globe')}>
          Globe
        </Button>
        <Button variant="ghost" size="xs" aria-pressed={displayMode === 'overview'} icon={<Mountain />} onClick={() => onChangeDisplayMode('overview')}>
          Overview
        </Button>
        <Button variant="ghost" size="xs" aria-pressed={displayMode === 'first-person'} icon={<Footprints />} onClick={() => onChangeDisplayMode('first-person')}>
          First-Person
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
          {SURFACE_DISPLAY_LAYERS.map((layer) => (
            <Button
              key={layer.id}
              variant="ghost"
              size="xs"
              aria-pressed={displayLayer === layer.id}
              onClick={() => onChangeDisplayLayer(layer.id)}
            >
              {layer.label}
            </Button>
          ))}
          {canAdjustClouds && (
            <div className="flex items-center gap-1.5 px-1 border-l border-line ml-0.5">
              <Button variant="ghost" size="xs" aria-pressed={cloudsOn} icon={<Cloud />} onClick={handleToggleClouds}>
                Clouds: {cloudsOn ? `${cloudPct}%` : 'Off'}
              </Button>
              <input
                type="range"
                min={0}
                max={100}
                step={1}
                value={cloudPct}
                aria-label="Cloud coverage"
                onChange={(e) => onChangeCloudCoverage(Number(e.target.value) / 100)}
                className="w-16 h-1 accent-accent cursor-pointer"
              />
            </div>
          )}
          <Button
            variant="ghost"
            size="xs"
            aria-pressed={showHexTiles}
            icon={<Hexagon />}
            onClick={() => onToggleOverlayFlag(SURFACE_OVERLAY_FLAGS.HEX_TILES)}
          >
            Hex Tiles
          </Button>
          <Button
            variant="ghost"
            size="xs"
            aria-pressed={gridActive}
            onClick={() => onToggleOverlayFlag(SURFACE_OVERLAY_FLAGS.GRID)}
          >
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
          showTileGrid={displayMode === 'overview' || displayMode === 'first-person'}
          isNoSurface={Boolean(surfaceModel?.isNoSurface)}
          isMoltenWorld={Boolean(surfaceModel?.isMoltenWorld)}
          cloudPct={Math.round(cloudCoverage * 100)}
        />
      )}

      {!isFullscreen && (
        <SurfaceEcosystemPanel
          ecosystem={ecosystem}
          fungiEcosystem={fungiEcosystem}
          activeTile={selectedTile}
          isTileView={displayMode === 'overview' || displayMode === 'first-person'}
          isOpen={showEcosystemPanel}
          onClose={onToggleEcosystemPanel}
          onGenerateAiImage={onOpenSpeciesAiGen}
        />
      )}

      {!isFullscreen && surfaceModel && (
        <PlanetaryChemistrySection planet={planet} moon={moon} surfaceModel={surfaceModel} />
      )}
    </div>
  );
};
