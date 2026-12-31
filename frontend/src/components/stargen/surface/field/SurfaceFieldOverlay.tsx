import { useMemo, useState } from 'react';
import { BookOpen, MapPin } from 'lucide-react';
import type { RealisticPlanetBody } from '../../../../core/data/starSystemData';
import type { RealisticMoon } from '../../../../types/astrophysics';
import type {
  PlanetaryEcosystemSummary,
  PlanetaryFungiSummary,
  SpecimenSpecies,
} from '../../../../core/data/botanicalSpecimenData';
import type { ColonyDesignation } from '../../../../core/data/empireData';
import { shellCommands } from '../../../shell/shellEvents';
import { Button } from '../../../ui';
import type { SurfaceDisplayMode } from '../ui/SurfaceTopToolbar';
import type { PlanetarySurfaceModel, SurfacePointTelemetry } from '../surfaceGenMath';
import { useSurfacePersistence } from './useSurfacePersistence';
import { SurfaceFieldScanner } from './SurfaceFieldScanner';
import { SurfaceBookmarksDrawer } from './SurfaceBookmarksDrawer';
import { SurfaceDiscoveryLog } from './SurfaceDiscoveryLog';

export interface SurfaceFieldOverlayProps {
  showUI: boolean;
  planet: RealisticPlanetBody;
  moon?: RealisticMoon | null;
  surfaceModel: PlanetarySurfaceModel | null;
  selectedCoords: { lat: number; lon: number };
  displayMode: SurfaceDisplayMode;
  currentTelemetry: SurfacePointTelemetry;
  ecosystem: PlanetaryEcosystemSummary;
  fungiEcosystem: PlanetaryFungiSummary;
  colonyDesignation?: ColonyDesignation;
  colonyPopulation?: number;
  onJumpToCoords: (coords: { lat: number; lon: number }) => void;
  onChangeDisplayMode: (mode: SurfaceDisplayMode) => void;
}

/**
 * Non-colliding spatial-glass HUD wrapper mounting Field Scanner, Beacons drawer,
 * and Xenobiology Discovery Log inside DESIGN_SYSTEM §7 left-side safe zones.
 */
export function SurfaceFieldOverlay({
  showUI,
  planet,
  moon,
  surfaceModel,
  selectedCoords,
  displayMode,
  currentTelemetry,
  ecosystem,
  fungiEcosystem,
  colonyDesignation,
  colonyPopulation,
  onJumpToCoords,
  onChangeDisplayMode,
}: SurfaceFieldOverlayProps) {
  const [leftDrawer, setLeftDrawer] = useState<'none' | 'beacons' | 'log'>('none');

  const p = useSurfacePersistence({
    planet,
    moon,
    surfaceModel,
    selectedCoords,
    displayMode,
    currentTelemetry,
    colonyDesignation,
    colonyPopulation,
    onRestoreCoords: onJumpToCoords,
    onRestoreMode: onChangeDisplayMode,
  });

  const candidateSpecies = useMemo<SpecimenSpecies[]>(() => {
    const out: SpecimenSpecies[] = [];
    for (const f of ecosystem.speciesList ?? []) out.push(f);
    for (const fn of fungiEcosystem.speciesList ?? []) out.push(fn);
    return out;
  }, [ecosystem.speciesList, fungiEcosystem.speciesList]);

  if (!showUI) return null;

  const openCloudPrompt = () => shellCommands.openCampaignManager('saves');

  return (
    <>
      <div className="absolute top-[var(--zk-hud-inset)] left-[var(--zk-hud-inset)] z-20 flex flex-col gap-1.5 pointer-events-none">
        <div className="zk-overlay-panel p-1 flex items-center gap-1 pointer-events-auto self-start">
          <Button
            variant="ghost"
            size="xs"
            icon={<MapPin />}
            aria-pressed={leftDrawer === 'beacons'}
            onClick={() => setLeftDrawer((d) => (d === 'beacons' ? 'none' : 'beacons'))}
          >
            Beacons
            {p.bookmarks.length > 0 && <span className="zk-num text-[10px] text-signal">{p.bookmarks.length}</span>}
          </Button>
          <Button
            variant="ghost"
            size="xs"
            icon={<BookOpen />}
            aria-pressed={leftDrawer === 'log'}
            onClick={() => setLeftDrawer((d) => (d === 'log' ? 'none' : 'log'))}
          >
            Log
            {p.discoveries.length > 0 && <span className="zk-num text-[10px] text-accent">{p.discoveries.length}</span>}
          </Button>
        </div>

        {leftDrawer === 'none' && (
          <SurfaceFieldScanner
            canPersist={p.canPersist}
            isScanning={p.isScanning}
            detectedFeature={p.detectedFeature}
            lastScanResult={p.lastScanResult}
            planetFirstDiscovery={p.planetFirstDiscovery}
            currentUserId={p.currentUserId}
            onScan={() => void p.scanCurrentSite({ includeFeature: true })}
            onRequireCloud={openCloudPrompt}
          />
        )}
      </div>

      <SurfaceBookmarksDrawer
        open={leftDrawer === 'beacons'}
        onOpenChange={(v) => setLeftDrawer(v ? 'beacons' : 'none')}
        canPersist={p.canPersist}
        planetTitle={p.planetTitle}
        selectedCoords={selectedCoords}
        bookmarks={p.bookmarks}
        colonies={p.colonies}
        isSavingBookmark={p.isSavingBookmark}
        isSavingColony={p.isSavingColony}
        onCreateBookmark={p.createBookmark}
        onDeleteBookmark={p.deleteBookmark}
        onCreateColony={p.createColony}
        onJumpToCoords={onJumpToCoords}
        onRequireCloud={openCloudPrompt}
      />

      <SurfaceDiscoveryLog
        open={leftDrawer === 'log'}
        onOpenChange={(v) => setLeftDrawer(v ? 'log' : 'none')}
        canPersist={p.canPersist}
        currentUserId={p.currentUserId}
        discoveries={p.discoveries}
        candidateSpecies={candidateSpecies}
        firstDiscoveryByScope={p.firstDiscoveryByScope}
        isLoggingDiscovery={p.isLoggingDiscovery}
        onLogSpecimen={p.logSpecimen}
        onRequireCloud={openCloudPrompt}
      />
    </>
  );
}
