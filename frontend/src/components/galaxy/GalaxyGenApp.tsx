import React, { useState, useMemo, useCallback } from 'react';
import './galaxyTours';
import { GalaxyConfig, GalaxySectorHex, GalaxyGridData } from '../../core/data/galaxyData';
import { SectorHexConfig, SectorHexGridData } from '../../core/data/sectorData';
import type { StarGenParams } from '../../core/data/starSystemData';
import { saveEmpiresForSector } from '../../core/data/empireSession';
import { GenerationLoadingOverlay } from '../ui/GenerationLoadingOverlay';
import { ImageQuantizerModal } from './ImageQuantizerModal';
import { SavedGalaxiesModal } from './SavedGalaxiesModal';
import { GalaxyTopToolbar } from './panels/GalaxyTopToolbar';
import { GalaxySectorInspector } from './panels/GalaxySectorInspector';
import { GalaxyParametersModal } from './modals/GalaxyParametersModal';
import { generateGalaxy3DPointCloud } from './generation/galaxy3DPointCloudGen';
import { type Galaxy3DCameraPreset } from './rendering/GalaxyScene3D';
import { GalaxySectorTooltip } from './ui/GalaxySectorTooltip';
import { SectorSystemTooltip } from '../sector/ui/SectorSystemTooltip';
import { SpawnEmpireModal } from '../sector/SpawnEmpireModal';
import { ActiveEmpireBar } from '../sector/ui/ActiveEmpireBar';
import { SectorSystemInspector } from '../sector/panels/SectorSystemInspector';
import { GalaxyHudOverlays } from './GalaxyHudOverlays';
import { GalaxyViewportStage } from './GalaxyViewportStage';
import { GalaxyExportModalWrapper } from './GalaxyExportModalWrapper';
import { useGalaxyState } from './useGalaxyState';
import { useGalaxyCamera2D } from './useGalaxyCamera2D';
import { useGalaxyActions } from './useGalaxyActions';
import { useGalaxyCampaignSync } from './useGalaxyCampaignSync';

interface GalaxyGenAppProps {
  onSelectSector: (sector: GalaxySectorHex, adjacentSectors?: GalaxySectorHex[]) => void;
  onOpenAsSector?: (sectorConfig: Partial<SectorHexConfig>) => void;
  onLaunchStarGen?: (params: StarGenParams, coord?: string) => void;
  galaxyMode?: 'sectors' | 'compact';
  onChangeGalaxyMode?: (mode: 'sectors' | 'compact') => void;
  onGoHome?: () => void;
  initialConfig?: Partial<GalaxyConfig>;
  initialSelectedCoord?: string | null;
  returnTransition?: boolean;
  showUI?: boolean;
}

export const GalaxyGenApp: React.FC<GalaxyGenAppProps> = ({
  onSelectSector,
  onOpenAsSector,
  onLaunchStarGen,
  galaxyMode: galaxyModeProp,
  onChangeGalaxyMode,
  initialConfig,
  initialSelectedCoord,
  returnTransition,
  showUI = true,
}) => {
  const [localGalaxyMode, setLocalGalaxyMode] = useState<'sectors' | 'compact'>('sectors');
  const galaxyMode = galaxyModeProp ?? localGalaxyMode;
  const setGalaxyMode = useCallback(
    (mode: 'sectors' | 'compact') => {
      if (onChangeGalaxyMode) onChangeGalaxyMode(mode);
      else setLocalGalaxyMode(mode);
    },
    [onChangeGalaxyMode]
  );

  const state = useGalaxyState({ initialConfig, initialSelectedCoord, galaxyMode, onLaunchStarGen });
  useGalaxyCampaignSync({
    config: state.config,
    galaxyMode,
    selectedSector: state.selectedSector,
    customSectorNames: state.customSectorNames,
  });

  const [showConfigModal, setShowConfigModal] = useState<boolean>(false);
  const [inspectorOpen, setInspectorOpen] = useState<boolean>(true);
  const [showSavedGalaxiesModal, setShowSavedGalaxiesModal] = useState<boolean>(false);
  const [showSectorExportModal, setShowSectorExportModal] = useState<boolean>(false);
  const [exportSectorGridData, setExportSectorGridData] = useState<SectorHexGridData | null>(null);
  const [showImageModal, setShowImageModal] = useState<boolean>(false);

  const [bgImageOpacity, setBgImageOpacity] = useState<number>(0.35);
  const [sectorOpacity, setSectorOpacity] = useState<number>(0.85);
  const [showHexBoundaries, setShowHexBoundaries] = useState<boolean>(
    state.config.morphology === 'empty'
  );
  const [showLabels, setShowLabels] = useState<boolean>(false);
  const [viewMode, setViewMode] = useState<'2d' | '3d'>('3d');
  const [cameraPreset, setCameraPreset] = useState<Galaxy3DCameraPreset>('oblique');
  const [presetNonce, setPresetNonce] = useState<number>(0);
  const [autoRotate3D, setAutoRotate3D] = useState<boolean>(false);
  const [showGasAndDust, setShowGasAndDust] = useState<boolean>(true);
  const [showCompactHyperlanes, setShowCompactHyperlanes] = useState<boolean>(true);
  const [showCompactWormholes, setShowCompactWormholes] = useState<boolean>(true);
  const [showCompactHabitableRings, setShowCompactHabitableRings] = useState<boolean>(false);

  const cam2D = useGalaxyCamera2D({
    config: state.config,
    galaxyData: state.galaxyData,
    sectorByCoordMap: state.sectorByCoordMap,
    selectedSector: state.selectedSector,
    setSelectedSector: state.setSelectedSector,
    hoveredSector: state.hoveredSector,
    initialSelectedCoord,
    returnTransition,
    bgImageUrl: state.bgImageUrl,
    customSectorNames: state.customSectorNames,
    onSelectSector,
    isActive2D: viewMode === '2d',
  });

  const galaxy3DPointCloud = useMemo(
    () => (viewMode === '3d' ? generateGalaxy3DPointCloud(state.galaxyData) : null),
    [viewMode, state.galaxyData]
  );

  const actions = useGalaxyActions({
    state,
    cam2D,
    galaxyMode,
    showSavedGalaxiesModal,
    showImageModal,
    setExportSectorGridData,
    setShowSectorExportModal,
  });

  const starCountLabel =
    galaxyMode === 'compact' && state.compactGalaxy
      ? `${state.compactGalaxy.gridData.systems.length.toLocaleString()} sys · ${state.compactStandardLaneCount} lanes${
          state.compactWormholeCount > 0 ? ` · ${state.compactWormholeCount} wormholes` : ''
        }`
      : `${(galaxy3DPointCloud?.starCount ?? 0).toLocaleString()} stars`;

  return (
    <div className="w-full h-full relative overflow-hidden bg-canvas text-ink select-none">
      {state.isGeneratingGalaxy && (
        <GenerationLoadingOverlay
          title={`Synthesizing ${state.config.name || `Galaxy Seed #${state.config.seed}`}`}
          subtitle={`${state.config.columns}×${state.config.rows} Sector Grid · ${state.config.morphology.toUpperCase()}`}
          detail="Computing spiral density waves, metallicity gradients, and H-II nebulae..."
          accentColor="#e3a849"
        />
      )}
      {state.isGeneratingCompact && (
        <GenerationLoadingOverlay
          title={`Populating Compact Galaxy (Seed #${state.config.seed})`}
          subtitle="Game Mode · Spawning individual star systems"
          detail="Generating stellar hierarchies, planetary systems, and hyperlane network..."
          accentColor="#e3a849"
        />
      )}

      <GalaxyViewportStage
        viewMode={viewMode}
        galaxyMode={galaxyMode}
        containerRef={cam2D.containerRef}
        isDragging={cam2D.isDragging}
        handleMouseDown={cam2D.handleMouseDown}
        handleMouseMove={cam2D.handleMouseMove}
        handleMouseUp={cam2D.handleMouseUp}
        config={state.config}
        galaxyData={state.galaxyData}
        sectorByCoordMap={state.sectorByCoordMap}
        galaxy3DPointCloud={galaxy3DPointCloud}
        selectedSector={state.selectedSector}
        hoveredSector={state.hoveredSector}
        cachedSectorCoords={state.cachedSectorCoords}
        showHexBoundaries={showHexBoundaries}
        showLabels={showLabels}
        showGasAndDust={showGasAndDust}
        sectorOpacity={sectorOpacity}
        bgImageOpacity={bgImageOpacity}
        autoRotate3D={autoRotate3D}
        cameraPreset={cameraPreset}
        presetNonce={presetNonce}
        onHoverSector={state.setHoveredSector}
        onSelectSector={state.setSelectedSector}
        onEnterSector={cam2D.handleTriggerEnterSector}
        compactGalaxy={state.compactGalaxy}
        selectedCompactSystem={state.selectedCompactSystem}
        hoveredCompactSystem={state.hoveredCompactSystem}
        compactEmpireMap={state.compactEmpireMap}
        compactColonyMap={state.compactColonyMap}
        compactMatchedSystemIds={state.compactMatchedSystemIds}
        compactCachedSystemIds={state.compactCachedSystemIds}
        showCompactHyperlanes={showCompactHyperlanes}
        showCompactWormholes={showCompactWormholes}
        showCompactHabitableRings={showCompactHabitableRings}
        isSpawnCompactEmpireMode={state.isSpawnCompactEmpireMode}
        onHoverCompactSystem={state.setHoveredCompactSystem}
        onSelectCompactSystem={actions.handleSelectCompactSystem}
        onEnterCompactSystem={state.handleLaunchCompactStarGen}
        pan={cam2D.pan}
        zoom={cam2D.zoom}
        gridBoundingSize={cam2D.gridBoundingSize}
        isEnteringSector={cam2D.isEnteringSector}
        isReturningFromSector={cam2D.isReturningFromSector}
        activeBgUrl={cam2D.activeBgUrl}
        hexRadius={cam2D.hexRadius}
        hexWidth={cam2D.hexWidth}
        hexHeight={cam2D.hexHeight}
        colSpacing={cam2D.colSpacing}
        rowSpacing={cam2D.rowSpacing}
        hexPoints={cam2D.hexPoints}
        hexGridOverlayUrl={cam2D.hexGridOverlayUrl}
        getHexCenter={cam2D.getHexCenter}
        visibleSectors={cam2D.visibleSectors}
      />

      <GalaxyTopToolbar
        showUI={showUI}
        config={state.config}
        galaxyData={state.galaxyData}
        customGalaxyData={state.customGalaxyData}
        searchCoord={actions.searchCoord}
        setSearchCoord={actions.setSearchCoord}
        handleSearchSubmit={actions.handleSearchSubmit}
        handleMorphologyChange={(m) => {
          if (m === 'empty') setShowHexBoundaries(true);
          state.handleMorphologyChange(m);
        }}
        handleSaveCurrentGalaxy={state.handleSaveCurrentGalaxy}
        setShowSavedGalaxiesModal={setShowSavedGalaxiesModal}
        setShowImageModal={setShowImageModal}
        handleResetToProcedural={() => {
          state.setCustomGalaxyData(null);
          state.setBgImageUrl(null);
        }}
        paramsOpen={showConfigModal}
        inspectorOpen={inspectorOpen}
        onToggleParams={() => setShowConfigModal((v) => !v)}
        handleRollGalaxy={state.handleRollGalaxy}
        viewMode={viewMode}
        setViewMode={setViewMode}
        galaxyMode={galaxyMode}
        setGalaxyMode={setGalaxyMode}
        isSpawnEmpireMode={state.isSpawnCompactEmpireMode}
        onStartSpawnEmpire={actions.handleStartSpawnCompactEmpire}
        onSaveCompactAsSector={state.compactGalaxy ? actions.handleSaveCompactAsSector : undefined}
        compactStats={
          state.compactGalaxy
            ? {
                systemCount: state.compactGalaxy.gridData.systems.length,
                hyperlaneCount: state.compactGalaxy.gridData.hyperlanes.length,
                habitableCount: state.compactGalaxy.gridData.stats.habitableCount,
              }
            : null
        }
      />

      {galaxyMode === 'compact' && (
        <ActiveEmpireBar
          showUI={showUI}
          empires={state.compactEmpires}
          activeEmpire={state.activeCompactEmpire}
          isSpawnEmpireMode={state.isSpawnCompactEmpireMode}
          onSelectActiveEmpire={state.setActiveCompactEmpireId}
          onStartSpawnEmpire={actions.handleStartSpawnCompactEmpire}
          onCancelSpawnMode={() => state.setIsSpawnCompactEmpireMode(false)}
          onExportEmpires={state.handleExportCompactEmpires}
          onImportEmpiresFile={state.handleImportCompactEmpiresFile}
          onDeleteEmpire={(id) => {
            state.setCompactEmpires((prev) => prev.filter((e) => e.id !== id));
            state.setActiveCompactEmpireId((prev) => (prev === id ? null : prev));
          }}
          onClearAllEmpires={() => {
            if (window.confirm(`Disband all ${state.compactEmpires.length} empires?`)) {
              state.setCompactEmpires([]);
              state.setActiveCompactEmpireId(null);
              saveEmpiresForSector(state.compactEmpireSeed, [], null, state.config.columns, state.config.rows, true);
            }
          }}
          scopeLabel="galaxy"
        />
      )}

      {galaxyMode === 'compact' ? (
        <SectorSystemTooltip
          system={state.hoveredCompactSystem}
          containerRef={cam2D.containerRef}
          empire={state.hoveredCompactSystem ? state.compactEmpireMap.get(state.hoveredCompactSystem.id) ?? null : null}
          colonyInfo={state.hoveredCompactSystem ? state.compactColonyMap.get(state.hoveredCompactSystem.id) ?? null : null}
          isCached={state.hoveredCompactSystem ? state.compactCachedSystemIds.has(state.hoveredCompactSystem.id) : false}
          wormholeTargetLabel={
            state.hoveredCompactSystem ? state.wormholeTargetBySystemId.get(state.hoveredCompactSystem.id) ?? null : null
          }
        />
      ) : (
        <GalaxySectorTooltip
          sector={state.hoveredSector}
          containerRef={cam2D.containerRef}
          customName={state.hoveredSector ? state.customSectorNames[state.hoveredSector.coord] : undefined}
          isCached={state.hoveredSector ? state.cachedSectorCoords.has(state.hoveredSector.coord) : false}
        />
      )}

      <GalaxyHudOverlays
        showUI={showUI}
        viewMode={viewMode}
        galaxyMode={galaxyMode}
        cameraPreset={cameraPreset}
        setCameraPreset={setCameraPreset}
        bumpPresetNonce={() => setPresetNonce((n) => n + 1)}
        autoRotate3D={autoRotate3D}
        setAutoRotate3D={setAutoRotate3D}
        showGasAndDust={showGasAndDust}
        setShowGasAndDust={setShowGasAndDust}
        showCompactHyperlanes={showCompactHyperlanes}
        setShowCompactHyperlanes={setShowCompactHyperlanes}
        showCompactWormholes={showCompactWormholes}
        setShowCompactWormholes={setShowCompactWormholes}
        showCompactHabitableRings={showCompactHabitableRings}
        setShowCompactHabitableRings={setShowCompactHabitableRings}
        showHexBoundaries={showHexBoundaries}
        setShowHexBoundaries={setShowHexBoundaries}
        showLabels={showLabels}
        setShowLabels={setShowLabels}
        sectorOpacity={sectorOpacity}
        setSectorOpacity={setSectorOpacity}
        bgImageOpacity={bgImageOpacity}
        setBgImageOpacity={setBgImageOpacity}
        hasCustomImage={Boolean(state.bgImageUrl)}
        hasBackdrop={Boolean(cam2D.activeBgUrl)}
        zoom={cam2D.zoom}
        onZoomIn={() => {
          if (cam2D.zoom >= 2.05 && state.selectedSector) cam2D.handleTriggerEnterSector(state.selectedSector);
          else if (cam2D.containerRef.current) {
            const r = cam2D.containerRef.current.getBoundingClientRect();
            cam2D.zoomAtScreenPoint(r.width / 2, r.height / 2, 1.25);
          }
        }}
        onZoomOut={() => {
          if (cam2D.containerRef.current) {
            const r = cam2D.containerRef.current.getBoundingClientRect();
            cam2D.zoomAtScreenPoint(r.width / 2, r.height / 2, 0.8);
          }
        }}
        onFitGalaxy={cam2D.handleFitGalaxy}
        starCountLabel={starCountLabel}
        compactLifeFilters={state.compactLifeFilters}
        compactLifeLogic={state.compactLifeLogic}
        onToggleCompactLifeFilter={state.toggleCompactLifeFilter}
        onChangeCompactLifeLogic={state.setCompactLifeLogic}
        onClearCompactLifeFilters={() => state.setCompactLifeFilters(new Set())}
        compactMatchingCount={
          state.compactMatchedSystemIds
            ? state.compactMatchedSystemIds.size
            : (state.compactGalaxy?.gridData.systems.length ?? 0)
        }
        compactTotalCount={state.compactGalaxy?.gridData.systems.length ?? 0}
        isEnteringSector={cam2D.isEnteringSector}
        transitionSector={cam2D.transitionSector}
        selectedSector={state.selectedSector}
        activeCloudGalaxyId={state.activeCloudGalaxyId}
        presence={state.presence}
        connectionState={state.rtState}
      />

      <GalaxyParametersModal
        showConfigModal={showConfigModal}
        setShowConfigModal={setShowConfigModal}
        showUI={showUI}
        draftConfig={state.draftConfig}
        setDraftConfig={state.setDraftConfig}
        onLiveCommit={(next) => {
          if (next.morphology === 'empty') setShowHexBoundaries(true);
          state.handleLiveCommitConfig(next);
        }}
        onRerollSeed={state.handleRollGalaxy}
      />

      {galaxyMode === 'compact' && state.compactGalaxy ? (
        <SectorSystemInspector
          showUI={showUI}
          open={inspectorOpen}
          onOpenChange={setInspectorOpen}
          selectedSystem={state.selectedCompactSystem}
          selectedCoord={state.selectedCompactSystem?.coord ?? null}
          gridData={state.compactGalaxy.gridData}
          empires={state.compactEmpires}
          activeEmpire={state.activeCompactEmpire}
          systemTraitsMap={state.compactTraitsMap}
          onLaunchSystemGenerator={state.handleLaunchCompactStarGen}
          onSelectSystem={state.setSelectedCompactSystem}
          onOpenSystemEditor={() => {}}
          onDeleteSystem={() => {}}
          onOpenSpawnEmpireModal={(sys) => {
            state.setCompactEmpireTargetSystem(sys);
            state.setIsCompactEmpireModalOpen(true);
            state.setIsSpawnCompactEmpireMode(false);
          }}
          onClaimToggle={actions.handleCompactClaimToggle}
          onOpenSectorExportModal={() => {
            setExportSectorGridData(state.compactGalaxy!.gridData);
            setShowSectorExportModal(true);
          }}
          onPlaceNewSystem={() => {}}
        />
      ) : (
        <GalaxySectorInspector
          showUI={showUI}
          open={inspectorOpen}
          onOpenChange={setInspectorOpen}
          selectedSector={state.selectedSector}
          customSectorNames={state.customSectorNames}
          isEditingSectorName={actions.isEditingSectorName}
          setIsEditingSectorName={actions.setIsEditingSectorName}
          sectorNameDraft={actions.sectorNameDraft}
          setSectorNameDraft={actions.setSectorNameDraft}
          handleSaveSectorName={actions.handleSaveSectorName}
          handleTriggerEnterSector={cam2D.handleTriggerEnterSector}
          setExportSectorGridData={setExportSectorGridData}
          setShowSectorExportModal={setShowSectorExportModal}
          onQuickGenerateSector={state.handleQuickGenerateSector}
          onClearSector={state.handleClearSector}
        />
      )}

      {showImageModal && (
        <ImageQuantizerModal
          isOpen={showImageModal}
          onClose={() => setShowImageModal(false)}
          onApplyQuantizedGalaxy={(data: GalaxyGridData, imageUrl?: string) => {
            state.setCustomGalaxyData(data);
            if (imageUrl) state.setBgImageUrl(imageUrl);
            const core = data.sectors.find((s) => s.col === 25 && s.row === 25);
            if (core) state.setSelectedSector(core);
          }}
          currentRadiusKpc={state.config.radiusKpc}
        />
      )}

      {showSavedGalaxiesModal && (
        <SavedGalaxiesModal
          key={state.saveCatalogVersion}
          isOpen={showSavedGalaxiesModal}
          onClose={() => setShowSavedGalaxiesModal(false)}
          currentConfig={state.config}
          currentStats={{
            activeSectors: state.galaxyData.stats.activeSectors,
            totalEstimatedStars: state.galaxyData.stats.totalEstimatedStars,
            avgDensity: state.galaxyData.stats.avgDensity,
            avgAge: state.galaxyData.stats.avgAge,
            nebulaCount: state.galaxyData.stats.nebulaCount,
          }}
          onLoadGalaxy={(saved) => {
            state.handleLoadSavedGalaxy(saved);
            setShowSavedGalaxiesModal(false);
          }}
        />
      )}

      <SpawnEmpireModal
        isOpen={state.isCompactEmpireModalOpen}
        onClose={() => {
          state.setIsCompactEmpireModalOpen(false);
          state.setCompactEmpireTargetSystem(null);
        }}
        homeworldSystem={state.compactEmpireTargetSystem}
        existingEmpires={state.compactEmpires}
        onFoundEmpire={actions.handleFoundCompactEmpire}
      />

      <GalaxyExportModalWrapper
        isOpen={showSectorExportModal}
        onClose={() => setShowSectorExportModal(false)}
        exportSectorGridData={exportSectorGridData}
        setExportSectorGridData={setExportSectorGridData}
        galaxyMode={galaxyMode}
        config={state.config}
        selectedSector={state.selectedSector}
        compactGalaxy={state.compactGalaxy}
        compactEmpireSeed={state.compactEmpireSeed}
        compactEmpires={state.compactEmpires}
        activeCompactEmpireId={state.activeCompactEmpireId}
        setCompactEmpires={state.setCompactEmpires}
        setActiveCompactEmpireId={state.setActiveCompactEmpireId}
        setCompactGalaxy={state.setCompactGalaxy}
        buildCompactSectorPayload={actions.buildCompactSectorPayload}
        onOpenAsSector={onOpenAsSector}
      />
    </div>
  );
};
