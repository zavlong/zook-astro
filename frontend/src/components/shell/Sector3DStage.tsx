import React, { useMemo } from 'react';
import { Shuffle } from 'lucide-react';
import type { FilterCategory } from '../../types/astrophysics';
import type { Sector3DState } from '../../hooks/useSector3D';
import { useResizableColumns } from '../../hooks/useResizableColumns';
import { SectorControls } from '../ui/SectorControls';
import { StellarInspector } from '../ui/StellarInspector';
import { GenerationLoadingOverlay } from '../ui/GenerationLoadingOverlay';
import { lazyWithRetry } from '../ui/AppErrorBoundary';
import { Button, Tabs } from '../ui';

const SectorView3D = lazyWithRetry(
  () => import('../canvas/SectorView3D').then((m) => ({ default: m.SectorView3D })),
  'SectorView3D'
);

export interface Sector3DStageProps {
  sector: Sector3DState;
  showUI: boolean;
}

function ResizeHandle({ onStart, onReset }: { onStart: () => void; onReset: () => void }) {
  return (
    <div
      onMouseDown={onStart}
      onDoubleClick={onReset}
      role="separator"
      aria-orientation="vertical"
      title="Drag to resize · double-click to reset"
      className="w-2 h-full cursor-col-resize flex items-center justify-center group z-30 shrink-0"
    >
      <div className="w-px h-10 bg-line-strong group-hover:bg-ink-3 group-hover:h-16 transition-all" />
    </div>
  );
}

/**
 * 3D Sector Sim sandbox layout: controls | 3D canvas | inspector (resizable).
 * Spectral filters (formerly in the legacy Header) float as a toolbar over the canvas.
 */
export function Sector3DStage({ sector, showUI }: Sector3DStageProps) {
  const { colWidths, mainContainerRef, startDrag, resetColWidths } = useResizableColumns();
  const { stars, config, activeFilter, setActiveFilter } = sector;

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

  return (
    <main ref={mainContainerRef} className="w-full h-full flex flex-row min-h-0 relative overflow-hidden select-none">
      {sector.isGenerating && (
        <GenerationLoadingOverlay
          title={`Synthesizing 3D Sector (${sector.morphologyLabel})`}
          subtitle={`${config.starCount.toLocaleString()} Stellar Systems • Radius ${config.radiusLy} ly • Seed #${config.seed}`}
          detail="Computing 3D spatial distribution, stellar evolution tracks, and habitable zones..."
          accentColor="#e3a849"
        />
      )}
      {showUI && (
        <div style={{ width: `${colWidths.left}%` }} className="h-full flex flex-col min-w-[210px] shrink-0 p-2 pr-0">
          <SectorControls
            config={config}
            onChangeConfig={sector.handleChangeConfig}
            onRegenerate={() => sector.handleRegenerate(config)}
            onNewSeed={sector.handleNewSeed}
          />
        </div>
      )}
      {showUI && <ResizeHandle onStart={() => startDrag('left')} onReset={resetColWidths} />}

      <section
        style={{ width: showUI ? `${colWidths.center}%` : '100%' }}
        className="h-full flex-1 flex flex-col relative overflow-hidden min-w-[240px]"
      >
        <React.Suspense fallback={null}>
          <SectorView3D
            stars={stars}
            selectedStar={sector.selectedStar}
            onSelectStar={sector.selectStar}
            activeFilter={activeFilter}
            radiusLy={config.radiusLy}
          />
        </React.Suspense>
        {showUI && (
          <div className="absolute top-[var(--zk-hud-inset)] left-1/2 -translate-x-1/2 z-20 max-w-[calc(100%-24px)] flex items-center gap-1 flex-nowrap zk-overlay-panel p-1 overflow-x-auto">
            <Tabs aria-label="Spectral filter" items={filterItems} value={activeFilter} onChange={setActiveFilter} className="min-w-0 shrink-0" />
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
        )}
      </section>

      {showUI && <ResizeHandle onStart={() => startDrag('right')} onReset={resetColWidths} />}
      {showUI && (
        <div style={{ width: `${colWidths.right}%` }} className="h-full flex flex-col min-w-[280px] shrink-0 p-2 pl-0">
          <StellarInspector
            selectedStar={sector.selectedStar}
            onScrubProgress={sector.handleScrubProgress}
            selectedPlanetIndex={sector.selectedPlanetIndex}
            onSelectPlanet={sector.setSelectedPlanetIndex}
          />
        </div>
      )}
    </main>
  );
}
