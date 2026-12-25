import React, { useEffect, useMemo, useState } from 'react';
import { Shuffle } from 'lucide-react';
import type { FilterCategory } from '../../types/astrophysics';
import type { Sector3DState } from '../../hooks/useSector3D';
import { SectorControls } from '../ui/SectorControls';
import { StellarInspector } from '../ui/StellarInspector';
import { GenerationLoadingOverlay } from '../ui/GenerationLoadingOverlay';
import { lazyWithRetry } from '../ui/AppErrorBoundary';
import { Button, GlassDrawer, Tabs } from '../ui';

const SectorView3D = lazyWithRetry(
  () => import('../canvas/SectorView3D').then((m) => ({ default: m.SectorView3D })),
  'SectorView3D'
);

export interface Sector3DStageProps {
  sector: Sector3DState;
  showUI: boolean;
}

const INSPECTOR_W = 360;

/**
 * 3D Sector Sim sandbox: the WebGPU star cluster is 100% full-bleed (`absolute inset-0`);
 * generator parameters (left) and the stellar inspector (right) float over it as collapsible
 * GlassDrawers with edge handles. Spectral filters float as a top-center toolbar that
 * narrows to the gap between open drawers so nothing ever overlaps.
 */
export function Sector3DStage({ sector, showUI }: Sector3DStageProps) {
  const { stars, config, activeFilter, setActiveFilter, selectedStar } = sector;
  const [paramsOpen, setParamsOpen] = useState(true);
  const [inspectorOpen, setInspectorOpen] = useState(true);

  // Selecting a star re-opens a collapsed inspector.
  useEffect(() => {
    if (selectedStar) setInspectorOpen(true);
  }, [selectedStar]);

  const counts = useMemo(() => {
    const c = { all: stars.length, ob: 0, g: 0, km: 0, remnant: 0, hz: 0 };
    for (const s of stars) {
      if (s.colorData.cat === 'ob') c.ob++;
      if (s.colorData.cat === 'g') c.g++;
      if (s.colorData.cat === 'km') c.km++;
      if (s.starState.isRemnant) c.remnant++;
      if (s.hasHZPlanet) c.hz++;
    }
    return c;
  }, [stars]);

  const filterItems: Array<{ id: FilterCategory; label: React.ReactNode }> = (
    [
      ['all', 'All'],
      ['ob', 'O/B'],
      ['g', 'G'],
      ['km', 'K/M'],
      ['remnant', 'Remnants'],
      ['hz', 'Habitable'],
    ] as Array<[FilterCategory, string]>
  ).map(([id, label]) => ({
    id,
    label: (
      <>
        {label}
        <span className="zk-num text-[10px] text-ink-3">{counts[id]}</span>
      </>
    ),
  }));

  const leftInset = showUI && paramsOpen ? 'calc(var(--zk-drawer-w) + 2 * var(--zk-hud-inset))' : 'var(--zk-hud-inset)';
  const rightInset = showUI && inspectorOpen ? `calc(${INSPECTOR_W}px + 2 * var(--zk-hud-inset))` : 'var(--zk-hud-inset)';

  return (
    <main className="relative w-full h-full min-h-0 overflow-hidden select-none">
      {/* Full-bleed WebGPU star cluster */}
      <div className="absolute inset-0">
        <React.Suspense fallback={null}>
          <SectorView3D
            stars={stars}
            selectedStar={selectedStar}
            onSelectStar={sector.selectStar}
            activeFilter={activeFilter}
            radiusLy={config.radiusLy}
          />
        </React.Suspense>
      </div>
      <div aria-hidden className="zk-vignette opacity-70" />

      {sector.isGenerating && (
        <GenerationLoadingOverlay
          title={`Synthesizing 3D Sector (${sector.morphologyLabel})`}
          subtitle={`${config.starCount.toLocaleString()} Stellar Systems • Radius ${config.radiusLy} ly • Seed #${config.seed}`}
          detail="Computing 3D spatial distribution, stellar evolution tracks, and habitable zones..."
          accentColor="#f5b84c"
        />
      )}

      {showUI && (
        <div
          className="absolute top-[var(--zk-hud-inset)] z-20 flex justify-center pointer-events-none transition-[left,right] duration-[var(--zk-dur-3)] ease-[var(--zk-ease-out)]"
          style={{ left: leftInset, right: rightInset }}
        >
          <div className="pointer-events-auto max-w-full flex items-center gap-1 flex-nowrap zk-overlay-panel p-1 overflow-x-auto">
            <Tabs
              aria-label="Spectral filter"
              items={filterItems}
              value={activeFilter}
              onChange={setActiveFilter}
              className="min-w-0 shrink-0"
            />
            <Button
              variant="ghost"
              size="sm"
              icon={<Shuffle />}
              onClick={sector.handleRandomTarget}
              aria-label="Random target"
              title="Jump to an interesting system"
              className="shrink-0 whitespace-nowrap"
            >
              <span className="hidden 2xl:inline">Random target</span>
            </Button>
          </div>
        </div>
      )}

      <GlassDrawer
        side="left"
        eyebrow="3D Sector Sim"
        title="Generator"
        handleLabel="Generator"
        open={showUI && paramsOpen}
        onOpenChange={setParamsOpen}
        showHandle={showUI}
        bodyClassName="!p-0 !overflow-hidden flex flex-col"
      >
        <div className="zk-drawer-embed flex-1 min-h-0 flex flex-col [&>aside]:flex-1 [&>aside]:min-h-0">
          <SectorControls
            config={config}
            onChangeConfig={sector.handleChangeConfig}
            onRegenerate={() => sector.handleRegenerate(config)}
            onNewSeed={sector.handleNewSeed}
          />
        </div>
      </GlassDrawer>

      <GlassDrawer
        side="right"
        eyebrow="Stellar inspector"
        title={selectedStar ? selectedStar.name : 'No target locked'}
        handleLabel="Inspector"
        width={INSPECTOR_W}
        open={showUI && inspectorOpen}
        onOpenChange={setInspectorOpen}
        showHandle={showUI}
        bodyClassName="!p-0 !overflow-hidden flex flex-col"
      >
        <div className="zk-drawer-embed flex-1 min-h-0 flex flex-col [&>aside]:flex-1 [&>aside]:min-h-0">
          <StellarInspector
            selectedStar={selectedStar}
            onScrubProgress={sector.handleScrubProgress}
            selectedPlanetIndex={sector.selectedPlanetIndex}
            onSelectPlanet={sector.setSelectedPlanetIndex}
          />
        </div>
      </GlassDrawer>
    </main>
  );
}
