/**
 * Zook Astro — Star System Synthesizer & Observatory Stage
 */

import React from 'react';
import type { StarGenParams } from '../../core/data/starSystemData';
import { registerHelpTour } from '../../core/help/helpTopics';
import { universeCache } from '../../core/storage/universeCache';
import type { PlanetarySurfaceTarget } from '../surface/PlanetarySurfaceApp';
import { GenerationLoadingOverlay, GpuBackendBadge } from '../ui';
import { EntityDossierRouterModal } from './modals/EntityDossierRouterModal';
import { PreProgramStarModal } from './modals/PreProgramStarModal';
import { SystemEditorModal } from './modals/SystemEditorModal';
import { SystemJsonManagerModal } from './modals/SystemJsonManagerModal';
import { StarGenHeaderControls } from './panels/StarGenHeaderControls';
import { StarGenParamsDrawer } from './panels/StarGenParamsDrawer';
import { ColonizationBreakdownCard } from './ui/ColonizationBreakdownCard';
import { ColonizationOverlayBar } from './ui/ColonizationOverlayBar';
import { useColonizationOverlay } from './ui/useColonizationOverlay';
import { useStarGenSystemState } from './useStarGenSystemState';
import { SystemOrrery3DView } from './views/SystemOrrery3DView';
import { SystemOrreryView } from './views/SystemOrreryView';
import { SystemSchematicView } from './views/SystemSchematicView';

registerHelpTour({
  id: 'stargen-lab',
  title: 'Star system',
  steps: [
    {
      id: 'intro',
      title: 'Star System Observatory',
      body: 'Inspect the stellar hierarchy, orbital mechanics, and worlds synthesized from Kroupa/Chabrier IMFs and protoplanetary disk condensation.',
    },
    {
      id: 'views',
      title: 'Switch System Views',
      body: 'Toggle between the WebGPU 3D Orrery, 2D Keplerian Orrery, and Logarithmic System Schematic.',
      target: '[data-tour="stargen-views"]',
      placement: 'bottom',
    },
    {
      id: 'toolbar',
      title: 'Roll & Program Stars',
      body: 'Roll fresh systems, program custom multi-star architectures in real time, or import/export JSON, SpaceEngine, and Stellaris scripts.',
      target: '[data-tour="stargen-toolbar"]',
      placement: 'bottom',
    },
    {
      id: 'params',
      title: 'Astrophysical Parameters',
      body: 'Adjust system mass, age, metallicity [Fe/H], multiplicity, or load named benchmark presets.',
      target: '[data-tour="stargen-params"]',
      placement: 'bottom',
    },
  ],
});

export interface RealisticStarGenAppProps {
  initialParams?: StarGenParams | null;
  onBackToSectorHex?: () => void;
  showUI?: boolean;
  onOpenSurfaceGen?: (target: PlanetarySurfaceTarget) => void;
  isActive?: boolean;
}

export const RealisticStarGenApp: React.FC<RealisticStarGenAppProps> = ({
  initialParams,
  onBackToSectorHex,
  showUI = false,
  onOpenSurfaceGen,
  isActive = true,
}) => {
  const s = useStarGenSystemState({
    initialParams,
    isActive,
    onBackToSectorHex,
    onOpenSurfaceGen,
  });

  const openPreProgramDrawer = () => {
    s.setShowParamsDrawer(false);
    s.setShowLagrange(false);
    s.setShowPreProgramModal((v) => !v);
  };

  const toggleParamsDrawer = () => {
    s.setShowPreProgramModal(false);
    s.setShowLagrange(false);
    s.setShowParamsDrawer((v) => !v);
  };

  const colonizationOverlay = useColonizationOverlay({
    systemResult: s.systemResult,
    currentEmpire: s.currentEmpire,
    sectorEmpires: s.sectorEmpires,
    getPlanetClaimInfo: s.getPlanetClaimInfo,
    onToggleClaimPlanet: s.handleToggleClaimPlanet,
  });

  return (
    <div className="relative w-full h-full overflow-hidden bg-canvas text-ink select-none">
      {s.isGeneratingSystem && (
        <GenerationLoadingOverlay
          title={`Synthesizing ${s.generatingSystemLabel}`}
          subtitle={`Mass: ${s.sysMass} M☉ • Age: ${s.age.toFixed(2)} Gyr • [Fe/H]: ${s.feh >= 0 ? `+${s.feh.toFixed(2)}` : s.feh.toFixed(2)} dex`}
          detail="Computing protoplanetary disk condensation zones, Keplerian resonances, atmospheres, and biospheres..."
          accentColor="#e3a849"
        />
      )}

      <StarGenHeaderControls
        showUI={showUI}
        mapMode={s.mapMode}
        setMapMode={s.setMapMode}
        mapZoom={s.mapZoom}
        setMapZoom={s.setMapZoom}
        showLabels={s.showLabels}
        setShowLabels={s.setShowLabels}
        showParamsDrawer={s.showParamsDrawer}
        setShowParamsDrawer={toggleParamsDrawer as React.Dispatch<React.SetStateAction<boolean>>}
        showPreProgramModal={s.showPreProgramModal}
        currentEmpire={s.currentEmpire}
        systemResult={s.systemResult}
        isFromCache={s.isFromCache}
        customStellarConfig={s.customStellarConfig}
        onRollPureIMF={s.handleRollPureIMF}
        onRerollKeepSliders={s.handleRerollKeepSliders}
        onRerollPlanetsOnly={s.handleRerollPlanetsOnly}
        onOpenSystemEditor={() => s.setShowSystemEditorModal(true)}
        onOpenPreProgramModal={openPreProgramDrawer}
        onOpenJsonModal={() => s.setShowJsonModal(true)}
        showColonizationOverlay={colonizationOverlay.active}
        onToggleColonizationOverlay={() => colonizationOverlay.setActive((v) => !v)}
      />

      {showUI && colonizationOverlay.active && s.systemResult && (
        <ColonizationOverlayBar
          bestFit={colonizationOverlay.bestFit}
          setBestFit={colonizationOverlay.setBestFit}
          focus={colonizationOverlay.focus}
          setFocus={colonizationOverlay.setFocus}
          tier={colonizationOverlay.tier}
          setTier={colonizationOverlay.setTier}
          speciesName={colonizationOverlay.speciesName}
          onClose={() => {
            colonizationOverlay.setActive(false);
            colonizationOverlay.setPinnedKey(null);
            colonizationOverlay.setHoveredKey(null);
          }}
        />
      )}

      {showUI &&
        colonizationOverlay.active &&
        colonizationOverlay.activeTooltipTarget &&
        colonizationOverlay.activeTooltipResult && (
          <ColonizationBreakdownCard
            target={colonizationOverlay.activeTooltipTarget}
            result={colonizationOverlay.activeTooltipResult}
            pinned={colonizationOverlay.pinnedKey === colonizationOverlay.activeTooltipTarget.id}
            canSpawnAnyEmpire={colonizationOverlay.canSpawnAnyEmpire}
            onSpawnHere={colonizationOverlay.handleSpawnHere}
            onClosePin={() => colonizationOverlay.setPinnedKey(null)}
          />
        )}

      {s.systemResult && (
        <div className="w-full h-full">
          {s.mapMode === 'orrery3d' ? (
            <SystemOrrery3DView
              systemResult={s.systemResult}
              selectedEntity={s.selectedEntity}
              setSelectedEntity={s.setSelectedEntity}
              trackedTarget={s.trackedTarget}
              setTrackedTarget={s.setTrackedTarget}
              isPlaying={s.orreryPlaying}
              setIsPlaying={s.setOrreryPlaying}
              speed={s.orrerySpeed}
              setSpeed={s.setOrrerySpeed}
              showUI={showUI}
              showQuickJump={s.showQuickJump}
              setShowQuickJump={s.setShowQuickJump}
              setActiveHierarchyPlanet={s.setActiveHierarchyPlanet}
              resolvedActivePlanet={s.resolvedActivePlanet}
              onOpenSurfaceGen={onOpenSurfaceGen}
              getPlanetClaimInfo={s.getPlanetClaimInfo}
              colonizationOverlay={colonizationOverlay}
            />
          ) : s.mapMode === 'schematic' ? (
            <div className="w-full h-full overflow-auto pt-14 px-3 pb-3">
              <SystemSchematicView
                systemResult={s.systemResult}
                mapZoom={s.mapZoom}
                setMapZoom={s.setMapZoom}
                selectedEntity={s.selectedEntity}
                setSelectedEntity={s.setSelectedEntity}
                setMapMode={(m) => {
                  if (m === 'schematic' || m === 'orrery2d') s.setMapMode(m);
                }}
                handleTrackBody={s.handleTrackBody}
                getPlanetClaimInfo={s.getPlanetClaimInfo}
                currentEmpire={s.currentEmpire}
                colonizationOverlay={colonizationOverlay}
              />
            </div>
          ) : (
            <SystemOrreryView
              systemResult={s.systemResult}
              initialParams={initialParams}
              orreryTimeYr={s.orreryTimeYr}
              setOrreryTimeYr={s.setOrreryTimeYr}
              orreryPlaying={s.orreryPlaying}
              setOrreryPlaying={s.setOrreryPlaying}
              orrerySpeed={s.orrerySpeed}
              setOrrerySpeed={s.setOrrerySpeed}
              orreryPxPerAU={s.orreryPxPerAU}
              setOrreryPxPerAU={s.setOrreryPxPerAU}
              orreryCamAU={s.orreryCamAU}
              setOrreryCamAU={s.setOrreryCamAU}
              orreryYaw={s.orreryYaw}
              setOrreryYaw={s.setOrreryYaw}
              orreryPitch={s.orreryPitch}
              setOrreryPitch={s.setOrreryPitch}
              orreryDragMode={s.orreryDragMode}
              setOrreryDragMode={s.setOrreryDragMode}
              isDraggingOrrery={s.isDraggingOrrery}
              setIsDraggingOrrery={s.setIsDraggingOrrery}
              dragStartRef={s.dragStartRef}
              orrerySvgRef={s.orrerySvgRef}
              setOrreryContainer={s.setOrreryContainer}
              orreryIncScale={s.orreryIncScale}
              setOrreryIncScale={s.setOrreryIncScale}
              selectedEntity={s.selectedEntity}
              setSelectedEntity={s.setSelectedEntity}
              trackedTarget={s.trackedTarget}
              setTrackedTarget={s.setTrackedTarget}
              handleTrackBody={s.handleTrackBody}
              handleZoomToEntity={s.handleZoomToEntity}
              fitOrreryToFullSystem={s.fitOrreryToFullSystem}
              showLagrange={s.showLagrange}
              setShowLagrange={(next) => {
                s.setShowPreProgramModal(false);
                s.setShowParamsDrawer(false);
                s.setShowLagrange(next);
              }}
              showQuickJump={s.showQuickJump}
              setShowQuickJump={s.setShowQuickJump}
              showUI={showUI}
              showLabels={s.showLabels}
              setShowLabels={s.setShowLabels}
              showEnteringOverlay={s.showEnteringOverlay}
              setShowEnteringOverlay={s.setShowEnteringOverlay}
              isEnteringFading={s.isEnteringFading}
              setIsEnteringFading={s.setIsEnteringFading}
              enteringTimerRef={s.enteringTimerRef}
              enteringFadeTimerRef={s.enteringFadeTimerRef}
              systemBriefingStats={s.systemBriefingStats}
              activeHierarchyPlanet={s.activeHierarchyPlanet}
              setActiveHierarchyPlanet={s.setActiveHierarchyPlanet}
              resolvedActivePlanet={s.resolvedActivePlanet}
              navZoneIdx={s.navZoneIdx}
              setNavZoneIdx={s.setNavZoneIdx}
              navOriginIdx={s.navOriginIdx}
              setNavOriginIdx={s.setNavOriginIdx}
              navDestIdx={s.navDestIdx}
              setNavDestIdx={s.setNavDestIdx}
              currentEmpire={s.currentEmpire}
              getPlanetClaimInfo={s.getPlanetClaimInfo}
              customStellarConfig={s.customStellarConfig}
              setShowPreProgramModal={s.setShowPreProgramModal}
              handleRerollPlanetsOnly={s.handleRerollPlanetsOnly}
              onOpenSurfaceGen={onOpenSurfaceGen}
              onBackToSectorHex={onBackToSectorHex}
              colonizationOverlay={colonizationOverlay}
            />
          )}
        </div>
      )}

      {showUI && s.mapMode !== 'orrery3d' && (
        <div className="pointer-events-none absolute bottom-[var(--zk-hud-inset)] right-[var(--zk-hud-inset)] z-20">
          <GpuBackendBadge />
        </div>
      )}

      <StarGenParamsDrawer
        open={showUI && s.showParamsDrawer}
        onClose={() => s.setShowParamsDrawer(false)}
        logMass={s.logMass}
        age={s.age}
        feh={s.feh}
        forcedMult={s.forcedMult}
        presetKey={s.presetKey}
        customStellarConfig={s.customStellarConfig}
        currentEmpire={s.currentEmpire}
        currentSysId={s.currentSysId}
        systemResult={s.systemResult}
        isFromCache={s.isFromCache}
        onParamChange={s.handleParamChange}
        onSelectPreset={s.handleSelectPreset}
        onRollPureIMF={s.handleRollPureIMF}
        onRerollKeepSliders={s.handleRerollKeepSliders}
        onOpenPreProgramModal={openPreProgramDrawer}
      />

      <PreProgramStarModal
        open={showUI && s.showPreProgramModal}
        currentConfig={s.customStellarConfig}
        currentAge={s.age}
        currentFeh={s.feh}
        currentSystem={s.systemResult}
        onApplyAndGeneratePlanets={s.handleApplyCustomStars}
        onDisableCustomStars={() => s.setCustomStellarConfig(undefined)}
        onClose={() => s.setShowPreProgramModal(false)}
      />

      <EntityDossierRouterModal
        selectedEntity={s.selectedEntity}
        systemResult={s.systemResult}
        onSelectEntity={s.setSelectedEntity}
        onTrackInOrrery={(ent) => {
          s.handleTrackBody(ent);
          s.setMapMode((prev) => (prev === 'schematic' ? 'orrery3d' : prev));
        }}
        onOpenPreProgramStars={openPreProgramDrawer}
        onClose={() => s.setSelectedEntity(null)}
        currentEmpire={s.currentEmpire}
        sectorEmpires={s.sectorEmpires}
        getPlanetClaimInfo={s.getPlanetClaimInfo}
        onToggleClaimPlanet={s.handleToggleClaimPlanet}
        onOpenSurfaceGen={onOpenSurfaceGen}
      />

      {s.showJsonModal && (
        <SystemJsonManagerModal
          systemResult={s.systemResult}
          onImportSystem={(imported) => {
            universeCache.setLastActiveSystem(imported);
            s.setSystemResult(imported);
            s.setSelectedEntity(null);
            s.setTrackedTarget(null);
            s.fitOrreryToFullSystem(imported);
            s.setShowJsonModal(false);
          }}
          onClose={() => s.setShowJsonModal(false)}
        />
      )}

      {s.showSystemEditorModal && s.systemResult && (
        <SystemEditorModal
          isOpen={s.showSystemEditorModal}
          systemResult={s.systemResult}
          onSave={(updated) => {
            const sysId = updated.step1?.id || initialParams?.id || 'system';
            universeCache.cacheLoadedSystem(sysId, updated);
            universeCache.setLastActiveSystem(updated);
            s.setSystemResult(updated);
            s.setSelectedEntity(null);
            s.fitOrreryToFullSystem(updated);
            s.setShowSystemEditorModal(false);
          }}
          onClose={() => s.setShowSystemEditorModal(false)}
        />
      )}
    </div>
  );
};
