import React, { useState, useEffect, Suspense } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import {
  ActiveAppMode,
} from './types/astrophysics';
import { Header } from './components/ui/Header';
import { ShowcaseHome } from './components/home/ShowcaseHome';
import type { StarGenParams } from './core/generation/realisticStarGen';
import type { GalaxySectorHex } from './core/generation/galaxyGen';
import type { SectorHexConfig } from './core/generation/sectorHex';
import type { PlanetarySurfaceTarget } from './components/surface/PlanetarySurfaceApp';
import { GenerationLoadingOverlay } from './components/ui/GenerationLoadingOverlay';
import {
  AppErrorBoundary,
  lazyWithRetry,
  tryRecoverFromChunkError,
} from './components/ui/AppErrorBoundary';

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

export const App: React.FC = () => {
  // Global HUD UI toggle state (Off by default for full-screen edge-to-edge immersion)
  const [showUI, setShowUI] = useState<boolean>(false);

  // Global hotkey 'u' or 'h' toggles the UI
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }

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

  // Application mode starts at the sensational homepage showcase
  const [activeApp, setActiveApp] = useState<ActiveAppMode>('home');
  const [starGenInitialParams, setStarGenInitialParams] =
    useState<StarGenParams | null>(null);
  const [sectorInitialConfig, setSectorInitialConfig] =
    useState<Partial<SectorHexConfig> | null>(null);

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

  const handleSelectGalaxySector = (sector: GalaxySectorHex) => {
    const safeAgeRange = Number.isFinite(sector.ageRange) ? sector.ageRange : 4.0;
    const safeDensity = Number.isFinite(sector.density) ? sector.density : 0.5;
    const safeMeanAge = Number.isFinite(sector.meanAge) ? sector.meanAge : 4.8;
    const safeMetallicity = Number.isFinite(sector.metallicityMean) ? sector.metallicityMean : 0.0;
    const safeCoord = typeof sector.coord === 'string' ? sector.coord : undefined;

    setLastGalaxySector(sector);
    setReturnToGalaxyTransition(false);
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
    if (starGenReturnTarget === 'galaxy-gen') {
      handleBackToGalaxy();
    } else {
      handleBackToSectorHex();
    }
  };

  // View level hotkeys: Page Up for higher view level (System -> Sector -> Galaxy), Page Down for lower view level
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }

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

  return (
    <div className={`h-screen w-screen flex flex-col ${showUI ? 'p-2 gap-2' : 'p-0 gap-0'} bg-[#03050c] overflow-hidden relative`}>
      {/* Universal Floating HUD Toggle Button */}
      <button
        type="button"
        onClick={() => setShowUI((v) => !v)}
        className={`fixed top-3 right-3 z-50 px-2.5 py-1.5 rounded-xl border backdrop-blur-md shadow-2xl flex items-center gap-2 text-xs font-mono transition cursor-pointer select-none ${
          showUI
            ? 'bg-slate-950/85 hover:bg-slate-900 border-slate-700/80 text-slate-300 hover:text-white'
            : 'bg-slate-950/65 hover:bg-slate-900/90 border-slate-800/80 text-slate-400 hover:text-cyan-300 opacity-80 hover:opacity-100 shadow-cyan-950/40'
        }`}
        title="Toggle User Interface (Hotkey: U or H)"
      >
        {showUI ? (
          <>
            <EyeOff className="w-3.5 h-3.5 text-amber-400" />
            <span className="hidden sm:inline">Hide UI</span>
            <kbd className="px-1 py-0.5 text-[9px] bg-slate-800 rounded text-slate-300 border border-slate-700 font-sans">
              U
            </kbd>
          </>
        ) : (
          <>
            <Eye className="w-3.5 h-3.5 text-cyan-400" />
            <span className="hidden sm:inline">Show UI</span>
            <kbd className="px-1 py-0.5 text-[9px] bg-slate-800/80 rounded text-slate-400 border border-slate-700 font-sans">
              U
            </kbd>
          </>
        )}
      </button>

      {/* Top Header Command Bar (Visible when UI is ON) */}
      {showUI && (
        <Header
          activeApp={activeApp}
          onSelectApp={setActiveApp}
        />
      )}

      {/* Main Multi-App Viewport */}
      <AppErrorBoundary key={activeApp} onReturnHome={() => setActiveApp('home')}>
        <Suspense
        fallback={
          <main className={`w-full flex-1 min-h-0 relative ${showUI ? 'rounded-xl glass-hud border border-slate-800/80' : 'rounded-none border-0'}`}>
            <GenerationLoadingOverlay
              title="Loading Simulation Module..."
              subtitle="Initializing Astrophysics & Rendering Pipeline"
              detail="Preparing interactive viewport..."
              accentColor="#38bdf8"
            />
          </main>
        }
      >
        {activeApp === 'home' ? (
          <main className={`w-full flex-1 min-h-0 relative ${showUI ? 'rounded-xl glass-hud border border-slate-800/80' : 'rounded-none border-0'}`}>
            <ShowcaseHome onSelectApp={setActiveApp} />
          </main>
        ) : activeApp === 'galaxy-gen' ? (
          <main className={`w-full flex-1 min-h-0 relative ${showUI ? 'rounded-xl glass-hud border border-slate-800/80' : 'rounded-none border-0'}`}>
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
          <main className={`w-full flex-1 min-h-0 relative ${showUI ? 'rounded-xl glass-hud border border-slate-800/80' : 'rounded-none border-0'}`}>
            <SectorHexApp
              initialConfig={sectorInitialConfig}
              initialSelectedCoord={lastSectorSystemCoord}
              returnTransition={returnToSectorTransition}
              onBackToGalaxy={handleBackToGalaxy}
              onLaunchStarGen={handleLaunchStarGenFromSector}
              showUI={showUI}
            />
          </main>
        ) : activeApp === 'stargen-lab' || activeApp === 'surface-gen' ? (
          <main className={`w-full flex-1 min-h-0 relative ${showUI ? 'rounded-xl glass-hud border border-slate-800/80' : 'rounded-none border-0'}`}>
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
              <div className="w-full h-full overflow-y-auto custom-scrollbar">
                <PlanetarySurfaceApp
                  initialTarget={surfaceInitialTarget}
                  onBackToStarGen={handleBackToStarGen}
                />
              </div>
            )}
          </main>
        ) : activeApp === 'cell-designer' ? (
          <main className={`w-full flex-1 min-h-0 relative ${showUI ? 'rounded-xl glass-hud border border-slate-800/80' : 'rounded-none border-0'}`}>
            <CellDesignerApp onGoHome={() => setActiveApp('home')} />
          </main>
        ) : (
          <main className={`w-full flex-1 min-h-0 relative ${showUI ? 'rounded-xl glass-hud border border-slate-800/80' : 'rounded-none border-0'}`}>
            <ShowcaseHome onSelectApp={setActiveApp} />
          </main>
        )}
      </Suspense>
      </AppErrorBoundary>
    </div>
  );
};

