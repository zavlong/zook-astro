import React from 'react';
import { Compass, Sparkles } from 'lucide-react';
import type { SectorHexGridData, SectorHexSystem, SectorHyperlane } from '../../core/data/sectorData';
import type { SectorEmpire, SystemColonySummary } from '../../core/data/empireSession';
import type { AdjacentSectors3DBuffers, AdjacentSectorDescriptor } from './generation/adjacentSectorsGen';
import type { Sector3DSceneData } from './generation/sector3DPointCloudGen';
import { SectorScene3D, type Sector3DCameraPreset } from './rendering/SectorScene3D';
import { SectorSvgMap2D } from './SectorSvgMap2D';

interface SectorStageViewportProps {
  viewMode: '2d' | '3d';
  containerRef: React.RefObject<HTMLDivElement | null>;
  isDragging: boolean;
  dragStartRef: React.MutableRefObject<{ x: number; y: number }>;
  handleMouseDown: (e: React.MouseEvent) => void;
  handleMouseMove: (e: React.MouseEvent) => void;
  handleMouseUp: (e: React.MouseEvent) => void;
  handleWheel: (e: React.WheelEvent) => void;
  gridData: SectorHexGridData;
  sector3DData: Sector3DSceneData | null;
  selectedSystem: SectorHexSystem | null;
  selectedCoord: string | null;
  hoveredSystem: SectorHexSystem | null;
  empireMap: Map<string, SectorEmpire>;
  colonyMap: Map<string, SystemColonySummary>;
  matchedSystemIds: Set<string> | null;
  cachedSystemIds: Set<string>;
  showHyperlanes: boolean;
  showHexBoundaries: boolean;
  showNebulae: boolean;
  showHabitableRings: boolean;
  showSectorLabels: boolean;
  showLabels: boolean;
  sectorCloudOpacity: number;
  autoRotate3D: boolean;
  cameraPreset: Sector3DCameraPreset;
  presetNonce: number;
  pan: { x: number; y: number };
  zoom: number;
  isEnteringSystem: boolean;
  isReturningFromSystem: boolean;
  transitionSystem: SectorHexSystem | null;
  visibleSystems: SectorHexSystem[];
  visibleHyperlanes: SectorHyperlane[];
  adjacentSectors: AdjacentSectorDescriptor[];
  adjacent3DBuffers: AdjacentSectors3DBuffers | null;
  onHoverSystem: (s: SectorHexSystem | null) => void;
  onSelectSystemClick: (s: SectorHexSystem, shiftKey: boolean) => void;
  onEnterSystem: (s: SectorHexSystem) => void;
  onSelectAdjacentSector: (n: AdjacentSectorDescriptor) => void;
  onHoverAdjacentSector: (n: AdjacentSectorDescriptor | null) => void;
}

export const SectorStageViewport: React.FC<SectorStageViewportProps> = ({
  viewMode,
  containerRef,
  isDragging,
  dragStartRef,
  handleMouseDown,
  handleMouseMove,
  handleMouseUp,
  handleWheel,
  gridData,
  sector3DData,
  selectedSystem,
  selectedCoord,
  hoveredSystem,
  empireMap,
  colonyMap,
  matchedSystemIds,
  cachedSystemIds,
  showHyperlanes,
  showHexBoundaries,
  showNebulae,
  showHabitableRings,
  showSectorLabels,
  showLabels,
  sectorCloudOpacity,
  autoRotate3D,
  cameraPreset,
  presetNonce,
  pan,
  zoom,
  isEnteringSystem,
  isReturningFromSystem,
  transitionSystem,
  visibleSystems,
  visibleHyperlanes,
  adjacentSectors,
  adjacent3DBuffers,
  onHoverSystem,
  onSelectSystemClick,
  onEnterSystem,
  onSelectAdjacentSector,
  onHoverAdjacentSector,
}) => (
  <>
    <div
      ref={containerRef}
      data-tour="sector-canvas"
      onMouseDown={viewMode === '2d' ? handleMouseDown : undefined}
      onMouseMove={viewMode === '2d' ? handleMouseMove : undefined}
      onMouseUp={viewMode === '2d' ? handleMouseUp : undefined}
      onMouseLeave={viewMode === '2d' ? handleMouseUp : undefined}
      onWheel={viewMode === '2d' ? handleWheel : undefined}
      className={`w-full h-full absolute inset-0 overflow-hidden bg-canvas ${
        viewMode === '2d' ? (isDragging ? 'cursor-grabbing' : 'cursor-grab') : 'cursor-default'
      }`}
    >
      {viewMode === '3d' && sector3DData && sector3DData.systems3D.length > 0 ? (
        <SectorScene3D
          gridData={gridData}
          sceneData={sector3DData}
          selectedSystem={selectedSystem}
          hoveredSystem={hoveredSystem}
          empireMap={empireMap}
          colonyMap={colonyMap}
          matchedSystemIds={matchedSystemIds}
          cachedSystemIds={cachedSystemIds}
          showHyperlanes={showHyperlanes}
          showHexBoundaries={showHexBoundaries}
          showNebulae={showNebulae}
          showHabitableRings={showHabitableRings}
          showSectorLabels={showSectorLabels}
          gasOpacity={(gridData.hasNebula ? 0.44 : 0.14) * Math.max(gridData.hasNebula ? 0.65 : 0.45, sectorCloudOpacity)}
          dustOpacity={(gridData.hasNebula ? 0.38 : 0.11) * Math.max(gridData.hasNebula ? 0.65 : 0.45, sectorCloudOpacity)}
          autoRotate={autoRotate3D}
          cameraPreset={cameraPreset}
          presetNonce={presetNonce}
          onHoverSystem={onHoverSystem}
          onSelectSystem={onSelectSystemClick}
          onEnterSystem={onEnterSystem}
          adjacentBuffers={adjacent3DBuffers}
          onSelectAdjacentSector={onSelectAdjacentSector}
          onHoverAdjacentSector={onHoverAdjacentSector}
        />
      ) : (
        <SectorSvgMap2D
          gridData={gridData}
          pan={pan}
          zoom={zoom}
          isEnteringSystem={isEnteringSystem}
          isReturningFromSystem={isReturningFromSystem}
          sectorCloudOpacity={sectorCloudOpacity}
          showNebulae={showNebulae}
          showSectorLabels={showSectorLabels}
          showHyperlanes={showHyperlanes}
          showHexBoundaries={showHexBoundaries}
          showLabels={showLabels}
          visibleSystems={visibleSystems}
          visibleHyperlanes={visibleHyperlanes}
          selectedSystem={selectedSystem}
          selectedCoord={selectedCoord}
          hoveredSystem={hoveredSystem}
          matchedSystemIds={matchedSystemIds}
          cachedSystemIds={cachedSystemIds}
          empireMap={empireMap}
          colonyMap={colonyMap}
          adjacentSectors={adjacentSectors}
          dragStartRef={dragStartRef}
          onHoverAdjacentSector={onHoverAdjacentSector}
          onSelectAdjacentSector={onSelectAdjacentSector}
          onHoverSystem={onHoverSystem}
          onSelectSystemClick={onSelectSystemClick}
          onDoubleClickSystem={onEnterSystem}
        />
      )}
    </div>

    {zoom >= 1.5 && selectedSystem && !isEnteringSystem && (
      <div className="zk-hud-pill absolute top-[calc(var(--zk-hud-inset)+var(--zk-toolbar-h)+12px)] left-1/2 -translate-x-1/2 text-[11px] text-ink pointer-events-none z-20">
        <Sparkles className="size-3.5 text-solar" aria-hidden />
        <span>
          Double-click or zoom further to enter <strong>{selectedSystem.name}</strong>
        </span>
      </div>
    )}

    {isEnteringSystem && transitionSystem && (
      <div className="absolute inset-0 z-30 pointer-events-none flex flex-col items-center justify-center bg-canvas/75 backdrop-blur-sm">
        <div className="size-20 rounded-full border border-accent flex items-center justify-center bg-surface-1">
          <Compass className="size-8 text-accent animate-spin" style={{ animationDuration: '3s' }} />
        </div>
        <div className="mt-5 text-center space-y-1 font-mono">
          <div className="zk-label text-accent">Entering System {transitionSystem.coord}</div>
          <h3 className="text-lg font-semibold text-ink">{transitionSystem.name}</h3>
          <p className="zk-num text-[11px] text-ink-2">
            {transitionSystem.primaryClass} · {transitionSystem.mass.toFixed(2)} M☉ · {transitionSystem.age.toFixed(1)} Gyr
          </p>
        </div>
      </div>
    )}
  </>
);
