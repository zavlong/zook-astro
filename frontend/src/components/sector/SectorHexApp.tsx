import React, { useState, useMemo } from 'react';
import './sectorTours';
import { SectorHexConfig, type SectorHexSystem } from '../../core/data/sectorData';
import type { StarGenParams } from '../../core/data/starSystemData';
import { stargenApi } from '../../core/api/stargenApi';
import { universeCache } from '../../core/storage/universeCache';
import { GenerationLoadingOverlay } from '../ui/GenerationLoadingOverlay';
import { toast } from '../ui';
import { SystemEditorModal } from './SystemEditorModal';
import { SpawnEmpireModal } from './SpawnEmpireModal';
import { SectorExportImportModal } from './SectorExportImportModal';
import { SectorTopToolbar, SECTOR_PRESETS } from './panels/SectorTopToolbar';
import { SectorParametersModal } from './modals/SectorParametersModal';
import { PlaceSectorInGalaxyModal } from './modals/PlaceSectorInGalaxyModal';
import { SectorFilterOverlayBar } from './panels/SectorFilterOverlayBar';
import { SectorSystemInspector } from './panels/SectorSystemInspector';
import { type AdjacentSectorDescriptor } from './generation/adjacentSectorsGen';
import { type Sector3DCameraPreset } from './rendering/SectorScene3D';
import { useSector3DBuffersWorker } from './generation/useSector3DBuffersWorker';
import { SectorSystemTooltip } from './ui/SectorSystemTooltip';
import { GalaxySectorTooltip } from '../galaxy/ui/GalaxySectorTooltip';
import { ActiveEmpireBar } from './ui/ActiveEmpireBar';
import { useSectorHexState } from './useSectorHexState';
import { useSectorHexCamera } from './useSectorHexCamera';
import { useSectorAppHandlers } from './useSectorAppHandlers';
import { useSectorCampaignSync } from './useSectorCampaignSync';
import { SectorStageViewport } from './SectorStageViewport';
import { SectorEconomyHudOverlay } from './SectorEconomyHudOverlay';

import type { GalaxySectorHex } from '../../core/data/galaxyData';

interface SectorHexAppProps {
  onLaunchStarGen: (params: StarGenParams, coord?: string) => void;
  onBackToGalaxy?: (targetCoord?: string) => void;
  initialConfig?: Partial<SectorHexConfig> | null;
  initialAdjacentGalaxySectors?: GalaxySectorHex[] | null;
  initialSelectedCoord?: string | null;
  returnTransition?: boolean;
  showUI?: boolean;
}

export type { SectorFilterCategory, MassFilterBracket } from '../../core/generation/sectorFilters';

export const SectorHexApp: React.FC<SectorHexAppProps> = ({
  onLaunchStarGen,
  onBackToGalaxy,
  initialConfig,
  initialAdjacentGalaxySectors,
  initialSelectedCoord,
  returnTransition,
  showUI = true,
}) => {
  const st = useSectorHexState(initialConfig, initialAdjacentGalaxySectors);
  useSectorCampaignSync({ config: st.config, selectedSystem: st.selectedSystem, empires: st.empires });

  const [showConfigModal, setShowConfigModal] = useState(false);
  const [inspectorOpen, setInspectorOpen] = useState(true);
  const [showSectorExportModal, setShowSectorExportModal] = useState(false);
  const [showPlaceInGalaxyModal, setShowPlaceInGalaxyModal] = useState(false);

  const [viewMode, setViewMode] = useState<'2d' | '3d'>('3d');
  const [cameraPreset, setCameraPreset] = useState<Sector3DCameraPreset>('oblique');
  const [presetNonce, setPresetNonce] = useState(0);
  const [autoRotate3D, setAutoRotate3D] = useState(false);
  const [showHabitableRings, setShowHabitableRings] = useState(false);
  const [showHyperlanes, setShowHyperlanes] = useState(false);
  const [showHexBoundaries, setShowHexBoundaries] = useState(false);
  const [showLabels, setShowLabels] = useState(false);
  const [showNebulae, setShowNebulae] = useState(true);
  const [showSectorLabels, setShowSectorLabels] = useState(true);
  const [hoveredAdjacentSector, setHoveredAdjacentSector] = useState<AdjacentSectorDescriptor | null>(null);

  const cam = useSectorHexCamera({
    config: st.config,
    gridData: st.gridData,
    selectedSystem: st.selectedSystem,
    setSelectedSystem: st.setSelectedSystem,
    setSelectedCoord: st.setSelectedCoord,
    hoveredSystem: st.hoveredSystem,
    initialSelectedCoord,
    returnTransition,
    showHyperlanes,
    isMovingSystem: st.isMovingSystem,
    setIsMovingSystem: st.setIsMovingSystem,
    isSectorEditMode: st.isSectorEditMode,
    handleMoveSystem: st.handleMoveSystem,
    handlePlaceNewSystem: st.handlePlaceNewSystem,
    empireMap: st.empireMap,
    activeEmpire: st.activeEmpire,
    setCachedSystemCount: st.setCachedSystemCount,
    onLaunchStarGen,
    onBackToGalaxy,
    isActive2D: viewMode === '2d',
  });

  const h = useSectorAppHandlers({
    st,
    cam,
    showSectorExportModal,
    showPlaceInGalaxyModal,
    setShowNebulae,
    setHoveredAdjacentSector,
    onBackToGalaxy,
  });

  const sectorCloudOpacity =
    typeof st.gridData.config.galaxyOpacity === 'number'
      ? Math.max(0.04, Math.min(1.0, st.gridData.config.galaxyOpacity))
      : Math.max(0.18, Math.min(1.0, st.gridData.config.density));

  const { sector3DData, adjacent3DBuffers } = useSector3DBuffersWorker({
    gridData: st.gridData,
    viewMode,
    adjacentSectors: st.adjacentSectors,
  });

  const hoveredAdjacentGalaxySector = useMemo(() => {
    if (!hoveredAdjacentSector) return null;
    return st.activeGalaxyData.sectors.find((s) => s.coord === hoveredAdjacentSector.coord) || null;
  }, [hoveredAdjacentSector, st.activeGalaxyData.sectors]);

  const sectorCachedCount = useMemo(
    () => st.gridData.systems.reduce((acc, sys) => acc + (universeCache.hasCachedSystem(sys.id) ? 1 : 0), 0),
    [st.gridData.systems, st.cachedSystemCount]
  );

  const hydrateAndOpenEditor = (sys: SectorHexSystem) => {
    const cached = sys.sysResult || universeCache.getCachedSystem(sys.id);
    if (cached) {
      st.setSystemToEdit({ ...sys, sysResult: cached });
      st.setIsSystemEditorOpen(true);
      return;
    }
    void stargenApi
      .fetchSystemCached({
        sysMass: sys.mass,
        age: sys.age,
        feh: sys.metallicity,
        id: sys.id,
        name: sys.name,
        forcedMult: 'auto',
      })
      .then((res) => {
        universeCache.cacheLoadedSystem(sys.id, res);
        st.setSystemToEdit({ ...sys, sysResult: res });
        st.setIsSystemEditorOpen(true);
      })
      .catch(() => toast({ tone: 'danger', title: `Failed to load ${sys.name}` }));
  };

  const hydrateAndOpenEmpireModal = (sys: SectorHexSystem) => {
    const cached = sys.sysResult || universeCache.getCachedSystem(sys.id);
    if (cached) {
      st.setEmpireTargetSystem({ ...sys, sysResult: cached });
      st.setIsEmpireModalOpen(true);
      return;
    }
    void stargenApi
      .fetchSystemCached({
        sysMass: sys.mass,
        age: sys.age,
        feh: sys.metallicity,
        id: sys.id,
        name: sys.name,
        forcedMult: 'auto',
      })
      .then((res) => {
        universeCache.cacheLoadedSystem(sys.id, res);
        st.setEmpireTargetSystem({ ...sys, sysResult: res });
        st.setIsEmpireModalOpen(true);
      })
      .catch(() => {
        st.setEmpireTargetSystem(sys);
        st.setIsEmpireModalOpen(true);
      });
  };

  return (
    <div
      className={`w-full h-full relative overflow-hidden bg-canvas text-ink select-none ${
        cam.isExitingToGalaxy ? 'animate-sector-exit' : 'animate-sector-enter'
      }`}
    >
      {st.isGeneratingSector && (
        <GenerationLoadingOverlay
          title={`Generating ${st.config.name || (st.config.coord ? `Sector ${st.config.coord}` : 'Stellar Sector')}`}
          subtitle={`${st.config.columns}×${st.config.rows} Hex Grid · ${Math.round(st.config.density * 100)}% Density · Seed #${st.config.seed}`}
          detail="Sampling Initial Mass Function, binary hierarchies, and hyperlane topology..."
          accentColor="#e3a849"
        />
      )}

      <SectorStageViewport
        viewMode={viewMode}
        containerRef={cam.containerRef}
        isDragging={cam.isDragging}
        dragStartRef={cam.dragStartRef}
        handleMouseDown={cam.handleMouseDown}
        handleMouseMove={cam.handleMouseMove}
        handleMouseUp={cam.handleMouseUp}
        gridData={st.gridData}
        sector3DData={sector3DData}
        selectedSystem={st.selectedSystem}
        selectedCoord={st.selectedCoord}
        hoveredSystem={st.hoveredSystem}
        empireMap={st.empireMap}
        colonyMap={st.colonyMap}
        matchedSystemIds={st.matchedSystemIds}
        cachedSystemIds={st.cachedSystemIds}
        showHyperlanes={showHyperlanes}
        showHexBoundaries={showHexBoundaries}
        showNebulae={showNebulae}
        showHabitableRings={showHabitableRings}
        showSectorLabels={showSectorLabels}
        showLabels={showLabels}
        sectorCloudOpacity={sectorCloudOpacity}
        autoRotate3D={autoRotate3D}
        cameraPreset={cameraPreset}
        presetNonce={presetNonce}
        pan={cam.pan}
        zoom={cam.zoom}
        isEnteringSystem={cam.isEnteringSystem}
        isReturningFromSystem={cam.isReturningFromSystem}
        transitionSystem={cam.transitionSystem}
        visibleSystems={cam.visibleSystems}
        visibleHyperlanes={cam.visibleHyperlanes}
        adjacentSectors={st.adjacentSectors}
        adjacent3DBuffers={adjacent3DBuffers}
        onHoverSystem={st.setHoveredSystem}
        onSelectSystemClick={h.handleSelectSystemClick}
        onEnterSystem={cam.handleLaunchSystemGenerator}
        onSelectAdjacentSector={h.handleSelectAdjacentSector}
        onHoverAdjacentSector={setHoveredAdjacentSector}
      />

      <SectorTopToolbar
        showUI={showUI}
        config={st.config}
        gridData={st.gridData}
        activePreset={h.activePreset}
        onSelectPreset={h.handleSelectPreset}
        presets={SECTOR_PRESETS}
        paramsOpen={showConfigModal}
        inspectorOpen={inspectorOpen}
        onToggleParams={() => setShowConfigModal((v) => !v)}
        searchCoord={h.searchCoord}
        onSearchCoordChange={h.setSearchCoord}
        onSearchSubmit={h.handleSearchSubmit}
        isSpawnEmpireMode={st.isSpawnEmpireMode}
        onStartSpawnEmpire={st.handleStartSpawnEmpire}
        isSectorEditMode={st.isSectorEditMode}
        onToggleSectorEditMode={() => {
          st.setIsSectorEditMode((prev) => {
            const next = !prev;
            if (next) setViewMode('2d');
            return next;
          });
          st.setIsMovingSystem(false);
        }}
        viewMode={viewMode}
        setViewMode={setViewMode}
        onRollNewSector={() => st.setConfig((p) => ({ ...p, seed: Math.floor(Math.random() * 90000) + 1000 }))}
        onOpenSectorExportModal={() => setShowSectorExportModal(true)}
        onOpenPlaceInGalaxyModal={() => setShowPlaceInGalaxyModal(true)}
        isMovingSystem={st.isMovingSystem}
        onToggleMovingSystem={() => st.setIsMovingSystem((p) => !p)}
        selectedCoord={st.selectedCoord}
        selectedSystem={st.selectedSystem}
        onPlaceNewSystem={st.handlePlaceNewSystem}
        onOpenSystemEditor={hydrateAndOpenEditor}
        onDeleteSystem={st.handleDeleteSystem}
      />

      <ActiveEmpireBar
        showUI={showUI}
        empires={st.empires}
        activeEmpire={st.activeEmpire}
        isSpawnEmpireMode={st.isSpawnEmpireMode}
        onSelectActiveEmpire={st.setActiveEmpireId}
        onStartSpawnEmpire={st.handleStartSpawnEmpire}
        onCancelSpawnMode={() => st.setIsSpawnEmpireMode(false)}
        onExportEmpires={st.handleExportEmpires}
        onImportEmpiresFile={st.handleImportEmpiresFile}
        onDeleteEmpire={(empId) => {
          st.setEmpires((prev) => prev.filter((e) => e.id !== empId));
          st.setActiveEmpireId((prev) => (prev === empId ? null : prev));
        }}
        onClearAllEmpires={() => {
          if (window.confirm(`Disband all ${st.empires.length} empires in this sector?`)) {
            st.setEmpires([]);
            st.setActiveEmpireId(null);
          }
        }}
      />

      <SectorSystemTooltip
        system={st.hoveredSystem}
        containerRef={cam.containerRef}
        empire={st.hoveredSystem ? st.empireMap.get(st.hoveredSystem.id) ?? null : null}
        colonyInfo={st.hoveredSystem ? st.colonyMap.get(st.hoveredSystem.id) ?? null : null}
        isCached={st.hoveredSystem ? st.cachedSystemIds.has(st.hoveredSystem.id) : false}
      />
      <GalaxySectorTooltip
        sector={!st.hoveredSystem ? hoveredAdjacentGalaxySector : null}
        containerRef={cam.containerRef}
        isCached={Boolean(hoveredAdjacentSector?.cachedSystems)}
        starCountOverride={hoveredAdjacentSector?.cachedSystems?.length}
        actionHint="Click to spawn & enter sector"
      />

      <SectorEconomyHudOverlay
        showUI={showUI}
        paramsOpen={showConfigModal}
        inspectorOpen={inspectorOpen}
        activeEmpireId={st.activeEmpire?.id ?? null}
        activeEmpireName={st.activeEmpire?.name ?? null}
        claimedCount={st.activeEmpire?.claimedSystemIds.length ?? 0}
      />

      <SectorFilterOverlayBar
        showUI={showUI}
        viewMode={viewMode}
        cameraPreset={cameraPreset}
        onSelectCameraPreset={(p) => {
          setCameraPreset(p);
          setPresetNonce((n) => n + 1);
        }}
        autoRotate3D={autoRotate3D}
        onToggleAutoRotate3D={() => setAutoRotate3D((v) => !v)}
        showHabitableRings={showHabitableRings}
        onToggleHabitableRings={() => setShowHabitableRings((v) => !v)}
        showSectorLabels={showSectorLabels}
        onToggleSectorLabels={() => setShowSectorLabels((v) => !v)}
        hasActiveFilters={st.hasActiveFilters}
        activeFilterCats={st.activeFilterCats}
        onToggleFilterCat={st.toggleFilterCat}
        lifeFilterLogic={st.lifeFilterLogic}
        onChangeLifeFilterLogic={st.setLifeFilterLogic}
        massBracket={st.massBracket}
        onSelectMassBracket={st.setMassBracket}
        customMinMass={st.customMinMass}
        onChangeCustomMinMass={st.setCustomMinMass}
        customMaxMass={st.customMaxMass}
        onChangeCustomMaxMass={st.setCustomMaxMass}
        showMassMenu={st.showMassMenu}
        setShowMassMenu={st.setShowMassMenu}
        onResetFilters={() => {
          st.setActiveFilterCats(new Set());
          st.setMassBracket('all');
        }}
        matchingStarsCount={st.matchingStarsCount}
        totalSystemsCount={st.gridData.systems.length}
        zoom={cam.zoom}
        onZoomIn={() => {
          if (cam.containerRef.current) {
            const r = cam.containerRef.current.getBoundingClientRect();
            cam.zoomAtScreenPoint(r.width / 2, r.height / 2, 1.25);
          }
        }}
        onZoomOut={() => {
          if (cam.zoom <= 0.085 && onBackToGalaxy) cam.handleBackToGalaxyWithTransition();
          else if (cam.containerRef.current) {
            const r = cam.containerRef.current.getBoundingClientRect();
            cam.zoomAtScreenPoint(r.width / 2, r.height / 2, 0.8);
          }
        }}
        onFitToScreen={cam.handleFitToScreen}
        showHyperlanes={showHyperlanes}
        onToggleHyperlanes={() => setShowHyperlanes((v) => !v)}
        showHexBoundaries={showHexBoundaries}
        onToggleHexBoundaries={() => setShowHexBoundaries((v) => !v)}
        showLabels={showLabels}
        onToggleLabels={() => setShowLabels((v) => !v)}
        hasNebula={st.gridData.hasNebula}
        showNebulae={showNebulae}
        onToggleNebulae={() => setShowNebulae((v) => !v)}
        sectorCachedCount={sectorCachedCount}
        activeCloudGalaxyId={st.activeCloudGalaxyId}
        presence={st.presence}
        connectionState={st.rtState}
      />

      <SectorParametersModal
        isOpen={showConfigModal}
        onClose={() => setShowConfigModal(false)}
        showUI={showUI}
        draftCols={h.draftCols}
        setDraftCols={h.setDraftCols}
        draftRows={h.draftRows}
        setDraftRows={h.setDraftRows}
        draftDensity={h.draftDensity}
        setDraftDensity={h.setDraftDensity}
        draftAge={h.draftAge}
        setDraftAge={h.setDraftAge}
        draftAgeRange={h.draftAgeRange}
        setDraftAgeRange={h.setDraftAgeRange}
        draftAgeDistribution={h.draftAgeDistribution}
        setDraftAgeDistribution={h.setDraftAgeDistribution}
        draftFeh={h.draftFeh}
        setDraftFeh={h.setDraftFeh}
        draftSeed={h.draftSeed}
        setDraftSeed={h.setDraftSeed}
        draftHasNebula={h.draftHasNebula}
        setDraftHasNebula={h.setDraftHasNebula}
        onApply={h.handleApplyCustomGrid}
      />

      <SectorSystemInspector
        showUI={showUI}
        open={inspectorOpen}
        onOpenChange={setInspectorOpen}
        selectedSystem={st.selectedSystem}
        selectedCoord={st.selectedCoord}
        gridData={st.gridData}
        empires={st.empires}
        activeEmpire={st.activeEmpire}
        systemTraitsMap={st.systemTraitsMap}
        onLaunchSystemGenerator={cam.handleLaunchSystemGenerator}
        onOpenSystemEditor={hydrateAndOpenEditor}
        onDeleteSystem={st.handleDeleteSystem}
        onOpenSpawnEmpireModal={hydrateAndOpenEmpireModal}
        onClaimToggle={st.handleClaimToggle}
        onSelectSystem={(sys) => {
          st.setSelectedSystem(sys);
          st.setSelectedCoord(sys.coord);
        }}
        onOpenSectorExportModal={() => setShowSectorExportModal(true)}
        onPlaceNewSystem={st.handlePlaceNewSystem}
      />

      <SpawnEmpireModal
        isOpen={st.isEmpireModalOpen}
        onClose={() => {
          st.setIsEmpireModalOpen(false);
          st.setEmpireTargetSystem(null);
        }}
        homeworldSystem={st.empireTargetSystem}
        existingEmpires={st.empires}
        onFoundEmpire={st.handleFoundEmpire}
      />

      <SectorExportImportModal
        isOpen={showSectorExportModal}
        onClose={() => setShowSectorExportModal(false)}
        gridData={st.gridData}
        empires={st.empires}
        activeEmpireId={st.activeEmpireId}
        onImportSector={st.handleImportSector}
      />

      <PlaceSectorInGalaxyModal
        isOpen={showPlaceInGalaxyModal}
        onClose={() => setShowPlaceInGalaxyModal(false)}
        gridData={st.gridData}
        onPlaceInGalaxy={(targetCoord, targetName, shouldNavigate) => {
          const updatedData = universeCache.placeSectorAtCoord(targetCoord, st.gridData, undefined, targetName);
          st.setConfig((prev) => ({ ...prev, coord: targetCoord, name: targetName }));
          st.setGridData(updatedData);
          st.setIsFromCache(true);
          setShowPlaceInGalaxyModal(false);
          toast({ tone: 'ok', title: `Placed "${targetName}" into Sector ${targetCoord}` });
          if (shouldNavigate && onBackToGalaxy) cam.handleBackToGalaxyWithTransition(targetCoord);
        }}
      />

      {st.isSystemEditorOpen && (st.systemToEdit || st.selectedSystem)?.sysResult && (
        <SystemEditorModal
          isOpen={st.isSystemEditorOpen}
          systemResult={(st.systemToEdit || st.selectedSystem)!.sysResult!}
          sectorSystem={st.systemToEdit || st.selectedSystem}
          onSave={st.handleSaveEditedSystem}
          onClose={() => {
            st.setIsSystemEditorOpen(false);
            st.setSystemToEdit(null);
          }}
        />
      )}
    </div>
  );
};
