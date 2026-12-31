import React, { useState, useEffect, Suspense } from 'react';
import type { ActiveAppMode } from './types/astrophysics';
import { ShowcaseHome } from './components/home/ShowcaseHome';
import type { StarGenParams } from './core/data/starSystemData';
import type { GalaxySectorHex } from './core/data/galaxyData';
import type { SectorHexConfig } from './core/data/sectorData';
import type { PlanetarySurfaceTarget } from './components/surface/PlanetarySurfaceApp';
import { GenerationLoadingOverlay } from './components/ui/GenerationLoadingOverlay';
import { AppErrorBoundary, lazyWithRetry, tryRecoverFromChunkError } from './components/ui/AppErrorBoundary';
import { AppShell } from './components/shell/AppShell';
import { CampaignProvider } from './core/campaign';
import { usePathname, isAdminPath } from './hooks/usePathname';

function runViewTransition(cb: () => void): void {
  if (typeof document !== 'undefined' && 'startViewTransition' in document) {
    try {
      (document as unknown as { startViewTransition: (fn: () => void) => void }).startViewTransition(cb);
      return;
    } catch {
      // Fallback below if View Transition fails or is rejected
    }
  }
  cb();
}

const isTypingTarget = (t: EventTarget | null) => {
  const el = t as HTMLElement | null;
  return !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable);
};

const RealisticStarGenApp = lazyWithRetry(
  () => import('./components/stargen/RealisticStarGenApp').then((m) => ({ default: m.RealisticStarGenApp })),
  'RealisticStarGenApp'
);
const SectorHexApp = lazyWithRetry(
  () => import('./components/sector/SectorHexApp').then((m) => ({ default: m.SectorHexApp })),
  'SectorHexApp'
);
const GalaxyGenApp = lazyWithRetry(
  () => import('./components/galaxy/GalaxyGenApp').then((m) => ({ default: m.GalaxyGenApp })),
  'GalaxyGenApp'
);
const PlanetarySurfaceApp = lazyWithRetry(
  () => import('./components/surface/PlanetarySurfaceApp').then((m) => ({ default: m.PlanetarySurfaceApp })),
  'PlanetarySurfaceApp'
);
const CellDesignerApp = lazyWithRetry(
  () => import('./components/celldesigner/CellDesignerApp').then((m) => ({ default: m.CellDesignerApp })),
  'CellDesignerApp'
);
const AdminLayout = lazyWithRetry(
  () => import('./components/admin/AdminLayout').then((m) => ({ default: m.AdminLayout })),
  'AdminLayout'
);

const VIEW = 'w-full h-full relative';

export const App: React.FC = () => {
  // Chrome (CommandBar + module HUDs) is visible by default. U/H toggles cinema mode.
  const [showUI, setShowUI] = useState<boolean>(true);
  const { pathname, navigate: navigatePath } = usePathname();

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (isTypingTarget(e.target) || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === 'u' || e.key === 'U' || e.key === 'h' || e.key === 'H') {
        setShowUI((prev) => !prev);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  // Automatically recover once if Vite fails to preload a stale chunk after a deploy
  useEffect(() => {
    const handlePreloadError = (e: Event) => {
      e.preventDefault();
      tryRecoverFromChunkError('vite_preload');
    };
    window.addEventListener('vite:preloadError', handlePreloadError);
    return () => window.removeEventListener('vite:preloadError', handlePreloadError);
  }, []);

  // Application mode starts at the home screen
  const [activeApp, setActiveApp] = useState<ActiveAppMode>('home');
  const [starGenInitialParams, setStarGenInitialParams] = useState<StarGenParams | null>(null);
  const [sectorInitialConfig, setSectorInitialConfig] = useState<Partial<SectorHexConfig> | null>(null);
  const [sectorInitialNeighbors, setSectorInitialNeighbors] = useState<GalaxySectorHex[] | null>(null);

  const [lastGalaxySector, setLastGalaxySector] = useState<GalaxySectorHex | null>(null);
  const [returnToGalaxyTransition, setReturnToGalaxyTransition] = useState<boolean>(false);

  const [lastSectorSystemCoord, setLastSectorSystemCoord] = useState<string | null>(null);
  const [returnToSectorTransition, setReturnToSectorTransition] = useState<boolean>(false);
  const [galaxyMode, setGalaxyMode] = useState<'sectors' | 'compact'>('sectors');
  const [starGenReturnTarget, setStarGenReturnTarget] = useState<'sector-hex' | 'galaxy-gen'>('sector-hex');

  const [surfaceInitialTarget, setSurfaceInitialTarget] = useState<PlanetarySurfaceTarget | null>(null);

  const handleLaunchSurfaceGen = (target: PlanetarySurfaceTarget) => {
    setSurfaceInitialTarget(target);
    runViewTransition(() => setActiveApp('surface-gen'));
  };

  const handleBackToStarGen = () => {
    runViewTransition(() => setActiveApp('stargen-lab'));
  };

  const handleSelectGalaxySector = (sector: GalaxySectorHex, adjacentSectors?: GalaxySectorHex[]) => {
    const safeAgeRange = Number.isFinite(sector.ageRange) ? sector.ageRange : 4.0;
    const safeDensity = Number.isFinite(sector.density) ? sector.density : 0.5;
    const safeMeanAge = Number.isFinite(sector.meanAge) ? sector.meanAge : 4.8;
    const safeMetallicity = Number.isFinite(sector.metallicityMean) ? sector.metallicityMean : 0.0;
    const safeCoord = typeof sector.coord === 'string' ? sector.coord : undefined;

    setLastGalaxySector(sector);
    setReturnToGalaxyTransition(false);
    setSectorInitialNeighbors(adjacentSectors && adjacentSectors.length > 0 ? adjacentSectors : null);
    setSectorInitialConfig({
      seed: sector.seed,
      name: sector.name,
      coord: safeCoord,
      columns: 50,
      rows: 50,
      density: safeDensity,
      meanAge: safeMeanAge,
      ageRange: safeAgeRange,
      ageDistribution: sector.ageDistribution,
      ageSigma:
        sector.ageDistribution === 'uniform'
          ? +(safeAgeRange / Math.sqrt(12)).toFixed(2)
          : +(safeAgeRange / 2.2).toFixed(2),
      metallicityMean: safeMetallicity,
      hasNebula: sector.hasNebula,
      galaxyColorHex: sector.colorHex,
      galaxyOpacity: sector.opacity,
    });

    runViewTransition(() => setActiveApp('sector-hex'));
  };

  const handleOpenSectorConfig = (sectorConfig: Partial<SectorHexConfig>) => {
    setReturnToGalaxyTransition(false);
    setSectorInitialNeighbors(null);
    setSectorInitialConfig(sectorConfig);
    runViewTransition(() => setActiveApp('sector-hex'));
  };

  const handleBackToGalaxy = (targetCoord?: string) => {
    if (typeof targetCoord === 'string' && targetCoord.trim().length > 0) {
      const clean = targetCoord.trim().padStart(4, '0');
      const c = parseInt(clean.slice(0, 2), 10) || 25;
      const r = parseInt(clean.slice(2, 4), 10) || 25;
      setLastGalaxySector((prev) => ({
        ...(prev || {
          name: `Sector ${clean}`,
          seed: 4289,
          seedString: `SEC-${clean}`,
          rNorm: 0.5,
          rKpc: 15,
          thetaRad: 0,
          density: 0.5,
          meanAge: 4.5,
          ageRange: 4.0,
          ageDistribution: 'normal',
          ageMin: 2.5,
          ageMax: 6.5,
          metallicityMean: 0.0,
          colorHex: '#38bdf8',
          opacity: 0.7,
          region: 'Galactic Disk',
          estimatedStars50x50: 100,
          giantStars: [],
          hasNebula: false,
        }),
        coord: clean,
        col: c,
        row: r,
      }));
    }
    setReturnToGalaxyTransition(true);
    runViewTransition(() => setActiveApp('galaxy-gen'));
  };

  const handleLaunchStarGenFromSector = (params: StarGenParams, coord?: string) => {
    setStarGenReturnTarget('sector-hex');
    setLastSectorSystemCoord(coord || params.id || null);
    setReturnToSectorTransition(false);
    setStarGenInitialParams(params);
    runViewTransition(() => setActiveApp('stargen-lab'));
  };

  const handleLaunchStarGenFromGalaxy = (params: StarGenParams, coord?: string) => {
    setStarGenReturnTarget('galaxy-gen');
    if (coord) setLastSectorSystemCoord(coord);
    setStarGenInitialParams(params);
    runViewTransition(() => setActiveApp('stargen-lab'));
  };

  const handleBackToSectorHex = () => {
    setReturnToSectorTransition(true);
    runViewTransition(() => setActiveApp('sector-hex'));
  };

  const handleBackFromStarGen = () => {
    if (starGenReturnTarget === 'galaxy-gen') handleBackToGalaxy();
    else handleBackToSectorHex();
  };

  /** CommandBar navigation: zooming *out* along the pipeline reuses the cinematic return paths. */
  const handleNavigate = (mode: ActiveAppMode) => {
    if (mode === activeApp) return;
    const deeper = activeApp === 'sector-hex' || activeApp === 'stargen-lab' || activeApp === 'surface-gen';
    if (mode === 'galaxy-gen' && deeper) return handleBackToGalaxy();
    if (mode === 'sector-hex' && (activeApp === 'stargen-lab' || activeApp === 'surface-gen')) return handleBackToSectorHex();
    if (mode === 'stargen-lab' && activeApp === 'surface-gen') return handleBackToStarGen();
    runViewTransition(() => setActiveApp(mode));
  };

  // View level hotkeys: Page Up = zoom out (Surface -> System -> Sector -> Galaxy), Page Down = zoom in
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (isTypingTarget(e.target)) return;
      if (e.key === 'PageUp' || e.code === 'PageUp') {
        if (activeApp === 'surface-gen') {
          e.preventDefault();
          handleBackToStarGen();
        } else if (activeApp === 'stargen-lab') {
          e.preventDefault();
          handleBackFromStarGen();
        } else if (activeApp === 'home') {
          e.preventDefault();
          setActiveApp('galaxy-gen');
        }
      } else if (e.key === 'PageDown' || e.code === 'PageDown') {
        if (activeApp === 'home') {
          e.preventDefault();
          setActiveApp('galaxy-gen');
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [activeApp]);

  const loadingFallback = (
    <main className={VIEW}>
      <GenerationLoadingOverlay
        title="Loading Module..."
        subtitle="Preparing interactive view"
        detail="Almost ready..."
        accentColor="#e3a849"
      />
    </main>
  );

  if (isAdminPath(pathname)) {
    return (
      <AppErrorBoundary onReturnHome={() => navigatePath('/')}>
        <Suspense fallback={loadingFallback}>
          <AdminLayout onExit={() => navigatePath('/')} />
        </Suspense>
      </AppErrorBoundary>
    );
  }

  return (
    <CampaignProvider>
      <AppShell
        activeApp={activeApp}
        onNavigate={handleNavigate}
        showUI={showUI}
        onShowUIChange={setShowUI}
        onOpenAdmin={() => navigatePath('/admin')}
      >
        <AppErrorBoundary key={activeApp} onReturnHome={() => setActiveApp('home')}>
          <Suspense fallback={loadingFallback}>
            {activeApp === 'home' ? (
              <main className={VIEW}>
                <ShowcaseHome onSelectApp={handleNavigate} />
              </main>
            ) : activeApp === 'galaxy-gen' ? (
              <main className={VIEW}>
                <GalaxyGenApp
                  onSelectSector={handleSelectGalaxySector}
                  onOpenAsSector={handleOpenSectorConfig}
                  onLaunchStarGen={handleLaunchStarGenFromGalaxy}
                  galaxyMode={galaxyMode}
                  onChangeGalaxyMode={setGalaxyMode}
                  onGoHome={() => setActiveApp('home')}
                  initialSelectedCoord={lastGalaxySector?.coord}
                  returnTransition={returnToGalaxyTransition}
                  showUI={showUI}
                />
              </main>
            ) : activeApp === 'sector-hex' ? (
              <main className={VIEW}>
                <SectorHexApp
                  initialConfig={sectorInitialConfig}
                  initialAdjacentGalaxySectors={sectorInitialNeighbors}
                  initialSelectedCoord={lastSectorSystemCoord}
                  returnTransition={returnToSectorTransition}
                  onBackToGalaxy={handleBackToGalaxy}
                  onLaunchStarGen={handleLaunchStarGenFromSector}
                  showUI={showUI}
                />
              </main>
            ) : activeApp === 'stargen-lab' || activeApp === 'surface-gen' ? (
              <main className={VIEW}>
                <div
                  className={`spa-view-cached ${activeApp === 'stargen-lab' ? '' : 'spa-view-inactive'}`}
                  aria-hidden={activeApp !== 'stargen-lab'}
                >
                  <RealisticStarGenApp
                    initialParams={starGenInitialParams}
                    onBackToSectorHex={handleBackFromStarGen}
                    showUI={showUI}
                    onOpenSurfaceGen={handleLaunchSurfaceGen}
                    isActive={activeApp === 'stargen-lab'}
                  />
                </div>
                {activeApp === 'surface-gen' && (
                  <div className="absolute inset-0 overflow-hidden">
                    <PlanetarySurfaceApp initialTarget={surfaceInitialTarget} onBackToStarGen={handleBackToStarGen} />
                  </div>
                )}
              </main>
            ) : (
              <main className={VIEW}>
                <CellDesignerApp onGoHome={() => setActiveApp('home')} />
              </main>
            )}
          </Suspense>
        </AppErrorBoundary>
      </AppShell>
    </CampaignProvider>
  );
};
