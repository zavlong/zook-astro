import React from 'react';
import type { GalaxyConfig, GalaxyGridData, GalaxySectorHex } from '../../core/data/galaxyData';
import type { SectorHexSystem } from '../../core/data/sectorData';
import type { SectorEmpire, SystemColonySummary } from '../../core/data/empireSession';
import type { Galaxy3DPointCloudData } from './generation/galaxy3DPointCloudGen';
import { GalaxyScene3D, type Galaxy3DCameraPreset } from './rendering/GalaxyScene3D';
import { SectorScene3D } from '../sector/rendering/SectorScene3D';
import { GalaxySvgMap2D } from './GalaxySvgMap2D';
import type { CompactGalaxyResult } from './useGalaxyCompactState';

interface GalaxyViewportStageProps {
  viewMode: '2d' | '3d';
  galaxyMode: 'sectors' | 'compact';
  containerRef: React.RefObject<HTMLDivElement | null>;
  isDragging: boolean;
  handleMouseDown: (e: React.MouseEvent) => void;
  handleMouseMove: (e: React.MouseEvent) => void;
  handleMouseUp: () => void;
  handleWheel: (e: React.WheelEvent) => void;
  config: GalaxyConfig;
  galaxyData: GalaxyGridData;
  sectorByCoordMap: Map<string, GalaxySectorHex>;
  galaxy3DPointCloud: Galaxy3DPointCloudData | null;
  selectedSector: GalaxySectorHex | null;
  hoveredSector: GalaxySectorHex | null;
  cachedSectorCoords: Set<string>;
  showHexBoundaries: boolean;
  showLabels: boolean;
  showGasAndDust: boolean;
  sectorOpacity: number;
  bgImageOpacity: number;
  autoRotate3D: boolean;
  cameraPreset: Galaxy3DCameraPreset;
  presetNonce: number;
  onHoverSector: (s: GalaxySectorHex | null) => void;
  onSelectSector: (s: GalaxySectorHex) => void;
  onEnterSector: (s: GalaxySectorHex) => void;
  compactGalaxy: CompactGalaxyResult | null;
  selectedCompactSystem: SectorHexSystem | null;
  hoveredCompactSystem: SectorHexSystem | null;
  compactEmpireMap: Map<string, SectorEmpire>;
  compactColonyMap: Map<string, SystemColonySummary>;
  compactMatchedSystemIds: Set<string> | null;
  compactCachedSystemIds: Set<string>;
  showCompactHyperlanes: boolean;
  showCompactWormholes: boolean;
  showCompactHabitableRings: boolean;
  isSpawnCompactEmpireMode: boolean;
  onHoverCompactSystem: (s: SectorHexSystem | null) => void;
  onSelectCompactSystem: (s: SectorHexSystem, shiftKey: boolean) => void;
  onEnterCompactSystem: (s: SectorHexSystem) => void;
  pan: { x: number; y: number };
  zoom: number;
  gridBoundingSize: { width: number; height: number };
  isEnteringSector: boolean;
  isReturningFromSector: boolean;
  activeBgUrl: string | null;
  hexRadius: number;
  hexWidth: number;
  hexHeight: number;
  colSpacing: number;
  rowSpacing: number;
  hexPoints: string;
  hexGridOverlayUrl: string | null;
  getHexCenter: (col: number, row: number) => { cx: number; cy: number };
  visibleSectors: GalaxySectorHex[];
}

export const GalaxyViewportStage: React.FC<GalaxyViewportStageProps> = ({
  viewMode,
  galaxyMode,
  containerRef,
  isDragging,
  handleMouseDown,
  handleMouseMove,
  handleMouseUp,
  handleWheel,
  config,
  galaxyData,
  sectorByCoordMap,
  galaxy3DPointCloud,
  selectedSector,
  hoveredSector,
  cachedSectorCoords,
  showHexBoundaries,
  showLabels,
  showGasAndDust,
  sectorOpacity,
  bgImageOpacity,
  autoRotate3D,
  cameraPreset,
  presetNonce,
  onHoverSector,
  onSelectSector,
  onEnterSector,
  compactGalaxy,
  selectedCompactSystem,
  hoveredCompactSystem,
  compactEmpireMap,
  compactColonyMap,
  compactMatchedSystemIds,
  compactCachedSystemIds,
  showCompactHyperlanes,
  showCompactWormholes,
  showCompactHabitableRings,
  isSpawnCompactEmpireMode,
  onHoverCompactSystem,
  onSelectCompactSystem,
  onEnterCompactSystem,
  pan,
  zoom,
  gridBoundingSize,
  isEnteringSector,
  isReturningFromSector,
  activeBgUrl,
  hexRadius,
  hexWidth,
  hexHeight,
  colSpacing,
  rowSpacing,
  hexPoints,
  hexGridOverlayUrl,
  getHexCenter,
  visibleSectors,
}) => (
  <div
    ref={containerRef}
    data-tour="galaxy-canvas"
    onMouseDown={viewMode === '2d' ? handleMouseDown : undefined}
    onMouseMove={viewMode === '2d' ? handleMouseMove : undefined}
    onMouseUp={viewMode === '2d' ? handleMouseUp : undefined}
    onMouseLeave={viewMode === '2d' ? handleMouseUp : undefined}
    onWheel={viewMode === '2d' ? handleWheel : undefined}
    className={`w-full h-full absolute inset-0 overflow-hidden bg-canvas ${
      viewMode === '2d' ? (isDragging ? 'cursor-grabbing' : 'cursor-grab') : 'cursor-default'
    }`}
  >
    {galaxyMode === 'compact' && viewMode === '3d' && compactGalaxy ? (
      <SectorScene3D
        gridData={compactGalaxy.gridData}
        sceneData={compactGalaxy.sceneData}
        selectedSystem={selectedCompactSystem}
        hoveredSystem={hoveredCompactSystem}
        empireMap={compactEmpireMap}
        colonyMap={compactColonyMap}
        matchedSystemIds={compactMatchedSystemIds}
        cachedSystemIds={compactCachedSystemIds}
        showHyperlanes={showCompactHyperlanes}
        showWormholes={showCompactWormholes}
        showHexBoundaries={showHexBoundaries}
        showNebulae={showGasAndDust}
        showHabitableRings={showCompactHabitableRings || isSpawnCompactEmpireMode}
        showOuterHexBorder={false}
        gasOpacity={Math.max(0, Math.min(0.22, bgImageOpacity * 0.14))}
        dustOpacity={Math.max(0.04, Math.min(0.28, bgImageOpacity * 0.24))}
        autoRotate={autoRotate3D}
        cameraPreset={cameraPreset}
        presetNonce={presetNonce}
        onHoverSystem={onHoverCompactSystem}
        onSelectSystem={onSelectCompactSystem}
        onEnterSystem={onEnterCompactSystem}
      />
    ) : viewMode === '3d' && galaxy3DPointCloud ? (
      <GalaxyScene3D
        galaxyData={galaxyData}
        pointCloud={galaxy3DPointCloud}
        sectorByCoordMap={sectorByCoordMap}
        selectedSector={selectedSector}
        hoveredSector={hoveredSector}
        showHexBoundaries={showHexBoundaries}
        showGasAndDust={showGasAndDust}
        sectorOpacity={sectorOpacity}
        glowOpacity={bgImageOpacity}
        autoRotate={autoRotate3D}
        cameraPreset={cameraPreset}
        presetNonce={presetNonce}
        onHoverSector={onHoverSector}
        onSelectSector={onSelectSector}
        onEnterSector={onEnterSector}
      />
    ) : (
      <GalaxySvgMap2D
        config={config}
        galaxyMode={galaxyMode}
        pan={pan}
        zoom={zoom}
        gridBoundingSize={gridBoundingSize}
        isEnteringSector={isEnteringSector}
        isReturningFromSector={isReturningFromSector}
        activeBgUrl={activeBgUrl}
        bgImageOpacity={bgImageOpacity}
        sectorOpacity={sectorOpacity}
        hexRadius={hexRadius}
        hexWidth={hexWidth}
        hexHeight={hexHeight}
        colSpacing={colSpacing}
        rowSpacing={rowSpacing}
        hexPoints={hexPoints}
        hexGridOverlayUrl={hexGridOverlayUrl}
        getHexCenter={getHexCenter}
        visibleSectors={visibleSectors}
        selectedSector={selectedSector}
        hoveredSector={hoveredSector}
        cachedSectorCoords={cachedSectorCoords}
        showHexBoundaries={showHexBoundaries}
        showLabels={showLabels}
        onHoverSector={onHoverSector}
        onSelectSector={onSelectSector}
        onEnterSector={onEnterSector}
        compactGridData={compactGalaxy?.gridData ?? null}
        selectedCompactSystem={selectedCompactSystem}
        hoveredCompactSystem={hoveredCompactSystem}
        compactEmpireMap={compactEmpireMap}
        compactColonyMap={compactColonyMap}
        compactMatchedSystemIds={compactMatchedSystemIds}
        showCompactHyperlanes={showCompactHyperlanes}
        showCompactWormholes={showCompactWormholes}
        showCompactHabitableRings={showCompactHabitableRings}
        isSpawnCompactEmpireMode={isSpawnCompactEmpireMode}
        onHoverCompactSystem={onHoverCompactSystem}
        onSelectCompactSystem={onSelectCompactSystem}
        onEnterCompactSystem={onEnterCompactSystem}
      />
    )}
  </div>
);
