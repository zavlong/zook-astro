import React, { useEffect, useRef, useState, useMemo, useCallback } from 'react';
import { Play, Pause, RotateCcw } from 'lucide-react';
import type { PlanetaryNebulaData, RealisticPlanetBody, RealisticPlanetaryZone } from '../../../core/data/starSystemData';
import type { RealisticMoon, RealisticStarNode } from '../../../types/astrophysics';
import {
  SURFACE_DISPLAY_LAYER,
  SURFACE_OVERLAY_FLAGS,
  clampCloudCoverage,
  hasOverlayFlag,
  isBlankNoSurfaceLayer,
  toggleOverlayFlag,
  type SurfaceDisplayLayer,
  type SurfacePointTelemetry,
} from './surfaceGenMath';
import {
  AtlasPlanetCanvas,
  type AtlasPlanetCanvasHandle,
  type ColonyCitySite,
  type GpuPlanetPointSample,
  type RoadSegment,
  applyCityBiomeToTelemetry,
  buildPlanetParamsForBody,
  compressSurfaceRadiusM,
  derivePlanetVisualPalette,
  latLonDegToDir3D,
  prewarmTerrainResources,
  queryPlanetPointGpu,
  queryPlanetPointsBatchGpu,
  resolveColonyCityPlacementMode,
  resolveColonySettlementGpu,
} from '../../../core/rendering/webgpu/planetGen';
import { SurfaceCloseupView } from './SurfaceCloseupView';
import { SurfaceGlobe3D, type SurfaceGlobeLightingPreset } from './rendering/SurfaceGlobe3D';
import { AiImageGenModal, AiImageTarget } from '../modals/AiImageGenModal';
import type { SpecimenSpecies } from '../../../core/data/botanicalSpecimenData';
import type { AlienPhenotypeId, ColonyDesignation } from '../../../core/data/empireData';
import {
  extractPlanetEnvFromBody,
  getOrSpawnColony,
  mapDesignationToColonyRole,
  resolveSpeciesHomeworldFromPhenotypeId,
} from '../../../core/economy';
import { Button, GpuBackendBadge, type SelectOption } from '../../ui';
import { SurfaceTopToolbar, type SurfaceDisplayMode } from './ui/SurfaceTopToolbar';
import { SurfaceDossierDrawer } from './ui/SurfaceDossierDrawer';
import { SurfaceEmbeddedView } from './ui/SurfaceEmbeddedView';
import { SurfaceMapCityOverlay } from './ui/SurfaceMapCityOverlay';
import { useSurfaceExplorerData } from './generation/useSurfaceExplorerData';
import { SurfaceFieldOverlay } from './field';

interface PlanetarySurfaceExplorerProps {
  planet: RealisticPlanetBody;
  moon?: RealisticMoon | null;
  zone: RealisticPlanetaryZone;
  stars: RealisticStarNode[];
  colonyDesignation?: ColonyDesignation;
  empireColor?: string;
  colonyPopulation?: number;
  colonyPhenotypeId?: AlienPhenotypeId;
  colonyTechLevel?: number;
  colonyIsHivemind?: boolean;
  colonyEmpireSeed?: number;
  colonySystemOtherStations?: number;
  planetaryNebula?: PlanetaryNebulaData | null;
  layoutMode?: 'full-bleed' | 'embedded';
  showUI?: boolean;
  worldOptions?: SelectOption<string>[];
  selectedBodyId?: string;
  onSelectBodyId?: (id: string) => void;
  onRandomExoplanet?: () => void;
  isLoadingWorld?: boolean;
}

export const PlanetarySurfaceExplorer: React.FC<PlanetarySurfaceExplorerProps> = ({
  planet,
  moon,
  zone,
  stars,
  colonyDesignation,
  empireColor,
  colonyPopulation,
  colonyPhenotypeId,
  colonyTechLevel,
  colonyIsHivemind,
  colonyEmpireSeed,
  colonySystemOtherStations = 0,
  planetaryNebula = null,
  layoutMode = 'embedded',
  showUI = true,
  worldOptions,
  selectedBodyId,
  onSelectBodyId,
  onRandomExoplanet,
  isLoadingWorld = false,
}) => {
  const isFullBleed = layoutMode === 'full-bleed';

  // Stage 3: Pure algebraic (<0.05 ms) GPU PlanetParams + VisualPalette shared with Orrery & Modal.
  const planetParams = useMemo(
    () => buildPlanetParamsForBody(planet, moon, zone, stars),
    [planet, moon, zone, stars]
  );
  const spawnedColony = useMemo(() => {
    if (!colonyDesignation) return null;
    const env = {
      ...extractPlanetEnvFromBody(planet, moon),
      systemOtherStations: colonySystemOtherStations,
    };
    const species = resolveSpeciesHomeworldFromPhenotypeId(colonyPhenotypeId);
    const role = mapDesignationToColonyRole(colonyDesignation, env);
    const bodyKey = moon ? `${planetParams.planetSeed}_${moon.id || moon.name}` : `${planetParams.planetSeed}`;
    const cacheKey = `surface:${bodyKey}|${colonyPhenotypeId || 'humanoid'}|${colonyDesignation}${role === 'trade_station' ? `|st=${colonySystemOtherStations}` : ''}`;
    const techLevel =
      colonyTechLevel !== undefined
        ? colonyTechLevel > 1
          ? Math.min(1, colonyTechLevel / 10)
          : Math.max(0, colonyTechLevel)
        : 0.35;
    return getOrSpawnColony(cacheKey, {
      id: cacheKey,
      role,
      planet: env,
      speciesHomeworld: species,
      techLevel,
    });
  }, [colonyDesignation, colonyPhenotypeId, colonyTechLevel, colonySystemOtherStations, planet, moon, planetParams.planetSeed]);
  const visualPalette = useMemo(
    () => derivePlanetVisualPalette(planet, moon, zone, stars),
    [planet, moon, zone, stars]
  );

  const [displayMode, setDisplayMode] = useState<SurfaceDisplayMode>('globe');
  const [displayLayer, setDisplayLayer] = useState<SurfaceDisplayLayer>(SURFACE_DISPLAY_LAYER.SATELLITE);
  const [cloudCoverage, setCloudCoverage] = useState<number>(() => visualPalette.defaultCloudCoverage);
  const [overlayFlags, setOverlayFlags] = useState<number>(SURFACE_OVERLAY_FLAGS.NONE);
  const [selectedCoords, setSelectedCoords] = useState<{ lat: number; lon: number }>({ lat: 0, lon: 0 });
  const [hoverCoords, setHoverCoords] = useState<{ lat: number; lon: number } | null>(null);
  const [timeOfDayDeg, setTimeOfDayDeg] = useState<number>(45);
  const [showEcosystemPanel, setShowEcosystemPanel] = useState<boolean>(false);
  const [drawerOpen, setDrawerOpen] = useState<boolean>(true);
  const [aiGenTarget, setAiGenTarget] = useState<AiImageTarget | null>(null);
  const [gpuPointTelemetry, setGpuPointTelemetry] = useState<SurfacePointTelemetry | null>(null);
  const [gpuPointRaw, setGpuPointRaw] = useState<GpuPlanetPointSample | null>(null);
  const [citySites, setCitySites] = useState<ColonyCitySite[]>([]);
  const [roadSegments, setRoadSegments] = useState<RoadSegment[]>([]);
  const [interCityRoadCount, setInterCityRoadCount] = useState<number>(0);
  const [citySitesResolved, setCitySitesResolved] = useState<boolean>(false);

  const [lightingPreset, setLightingPreset] = useState<SurfaceGlobeLightingPreset>('dayside');
  const [autoSpinGlobe, setAutoSpinGlobe] = useState<boolean>(true);
  const [hasOpenedCloseup, setHasOpenedCloseup] = useState<boolean>(false);

  // Background pre-warm 3D terrain & prop pipelines while user inspects Globe/Map
  useEffect(() => {
    const id = window.setTimeout(() => prewarmTerrainResources(), 650);
    return () => window.clearTimeout(id);
  }, []);

  useEffect(() => {
    if (displayMode === 'overview' || displayMode === 'first-person') {
      setHasOpenedCloseup(true);
    }
  }, [displayMode]);

  const mapCanvasRef = useRef<AtlasPlanetCanvasHandle | null>(null);
  const lastCloudSeedRef = useRef<number>(planetParams.planetSeed);
  const lastColonyLandKeyRef = useRef<string>('');
  const cityCycleIdxRef = useRef<number>(0);
  const hoverThrottleTimerRef = useRef<number | null>(null);
  const pendingHoverRef = useRef<{ lat: number; lon: number } | null>(null);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);

  useEffect(() => () => {
    if (hoverThrottleTimerRef.current !== null) {
      window.clearTimeout(hoverThrottleTimerRef.current);
      hoverThrottleTimerRef.current = null;
    }
  }, []);

  const scheduleHoverCoords = useCallback((coords: { lat: number; lon: number }) => {
    pendingHoverRef.current = coords;
    if (hoverThrottleTimerRef.current !== null) return;
    hoverThrottleTimerRef.current = window.setTimeout(() => {
      hoverThrottleTimerRef.current = null;
      const next = pendingHoverRef.current;
      pendingHoverRef.current = null;
      if (next) setHoverCoords(next);
    }, 50);
  }, []);

  const clearHoverCoords = useCallback(() => {
    if (hoverThrottleTimerRef.current !== null) {
      window.clearTimeout(hoverThrottleTimerRef.current);
      hoverThrottleTimerRef.current = null;
    }
    pendingHoverRef.current = null;
    setHoverCoords(null);
  }, []);

  // Sync default cloudCoverage when switching bodies
  useEffect(() => {
    if (lastCloudSeedRef.current !== planetParams.planetSeed) {
      lastCloudSeedRef.current = planetParams.planetSeed;
      setCloudCoverage(visualPalette.defaultCloudCoverage);
    }
  }, [planetParams.planetSeed, visualPalette.defaultCloudCoverage]);

  const cityMode = useMemo(
    () => resolveColonyCityPlacementMode(planetParams, visualPalette),
    [planetParams, visualPalette]
  );

  const resolvedPlanetRadiusM = useMemo(() => {
    const rawM = moon
      ? Math.max(150_000, (moon.radiusKm || 1737) * 1000)
      : Math.max(1_000_000, (planet.radiusEarth || 1.0) * 6_371_000);
    return compressSurfaceRadiusM(rawM);
  }, [moon, planet.radiusEarth]);

  // Resolve discrete random flat non-ice city sites + hyperlane & intra-urban road graphs
  useEffect(() => {
    if (!colonyDesignation) {
      setCitySites([]);
      setRoadSegments([]);
      setInterCityRoadCount(0);
      setCitySitesResolved(true);
      return;
    }
    let cancelled = false;
    setCitySitesResolved(false);
    resolveColonySettlementGpu(
      planetParams,
      visualPalette,
      planet,
      moon,
      colonyDesignation,
      colonyPopulation,
      queryPlanetPointsBatchGpu,
      {
        phenotypeId: colonyPhenotypeId,
        isHivemind: colonyIsHivemind,
        empireSeed: colonyEmpireSeed,
      }
    )
      .then((net) => {
        if (cancelled) return;
        setCitySites(net.sites);
        setRoadSegments(net.roads);
        setInterCityRoadCount(net.interCityCount);
        setCitySitesResolved(true);
        const key = `${planetParams.planetSeed}:${colonyDesignation}:${net.sites.length}`;
        if (net.sites.length > 0 && lastColonyLandKeyRef.current !== key) {
          lastColonyLandKeyRef.current = key;
          cityCycleIdxRef.current = 0;
          setSelectedCoords({ lat: net.sites[0].lat, lon: net.sites[0].lon });
        }
      })
      .catch(() => {
        if (!cancelled) {
          setCitySites([]);
          setRoadSegments([]);
          setInterCityRoadCount(0);
          setCitySitesResolved(true);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [colonyDesignation, colonyPopulation, colonyPhenotypeId, colonyIsHivemind, colonyEmpireSeed, planetParams, visualPalette, planet, moon]);

  const handleLandAtCoords = useCallback((coords: { lat: number; lon: number }) => {
    setSelectedCoords(coords);
    setHoverCoords(null);
    setDisplayMode((prev) => (prev === 'first-person' ? 'first-person' : 'overview'));
  }, []);

  const handleLandInColonyCity = useCallback(() => {
    if (citySites.length === 0) return;
    const idx = cityCycleIdxRef.current % citySites.length;
    cityCycleIdxRef.current = (idx + 1) % citySites.length;
    const target = citySites[idx];
    handleLandAtCoords({ lat: target.lat, lon: target.lon });
  }, [citySites, handleLandAtCoords]);

  // Stage 3: 1-thread (16-byte) async GPU compute readback for landing-site stats
  const activeQueryCoords = hoverCoords || selectedCoords;
  const isHoverQuery = hoverCoords !== null;
  useEffect(() => {
    let cancelled = false;
    queryPlanetPointGpu(
      activeQueryCoords.lat,
      activeQueryCoords.lon,
      planetParams,
      visualPalette,
      planet,
      moon,
      isHoverQuery ? 'surface-hover' : undefined
    )
      .then((res) => {
        if (!cancelled && res?.telemetry) {
          setGpuPointRaw(res.raw);
          setGpuPointTelemetry(res.telemetry);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [activeQueryCoords.lat, activeQueryCoords.lon, isHoverQuery, planetParams, visualPalette, planet, moon]);

  const toggleFullscreen = () => {
    if (!isFullscreen) {
      setIsFullscreen(true);
      if (!document.fullscreenElement && document.documentElement.requestFullscreen) {
        document.documentElement.requestFullscreen().catch(() => {});
      }
    } else {
      setIsFullscreen(false);
      if (document.fullscreenElement && document.exitFullscreen) {
        document.exitFullscreen().catch(() => {});
      }
    }
  };

  useEffect(() => {
    const onFullscreenChange = () => { if (!document.fullscreenElement) setIsFullscreen(false); };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isFullscreen) {
        setIsFullscreen(false);
        if (document.fullscreenElement && document.exitFullscreen) document.exitFullscreen().catch(() => {});
      }
    };
    document.addEventListener('fullscreenchange', onFullscreenChange);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('fullscreenchange', onFullscreenChange);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [isFullscreen]);

  // Stage 5: Zero-grid O(1) metadata; Overview & First-Person run directly on GPU `samplePlanet()`.
  const {
    surfaceModel,
    hostStarTeff,
    ecosystem,
    fungiEcosystem,
  } = useSurfaceExplorerData({
    planet,
    moon,
    zone,
    stars,
  });

  const defaultCloudCoverage = visualPalette.defaultCloudCoverage;
  const canAdjustClouds = !visualPalette.isNoSurface && defaultCloudCoverage > 0.001;

  const handleChangeCloudCoverage = useCallback((next: number) => {
    setCloudCoverage(clampCloudCoverage(next));
  }, []);

  const handleToggleOverlayFlag = useCallback((flag: number) => {
    setOverlayFlags((prev) => toggleOverlayFlag(prev, flag));
  }, []);

  const showHexTiles = hasOverlayFlag(overlayFlags, SURFACE_OVERLAY_FLAGS.HEX_TILES);
  const isCloseupActive = displayMode === 'overview' || displayMode === 'first-person';

  const currentTelemetry = useMemo<SurfacePointTelemetry>(() => {
    if (gpuPointTelemetry) {
      if (gpuPointRaw && colonyDesignation) {
        const dir = latLonDegToDir3D(gpuPointTelemetry.lat, gpuPointTelemetry.lon);
        return applyCityBiomeToTelemetry(
          gpuPointTelemetry,
          dir,
          gpuPointRaw,
          planetParams,
          visualPalette,
          citySites,
          colonyDesignation,
          undefined,
          colonyPopulation,
          colonyPhenotypeId
        );
      }
      return gpuPointTelemetry;
    }
    const defaultTemp = (moon ? moon.surfaceTempK : planet.surfaceTempK) ?? 288;
    return {
      lat: activeQueryCoords.lat,
      lon: activeQueryCoords.lon,
      elevationKm: 0,
      elevationMeters: 0,
      temperatureK: Math.round(defaultTemp),
      temperatureC: Math.round(defaultTemp - 273.15),
      pressureBar: (moon ? moon.pressureBar : planet.pressureBar) ?? 0,
      biome: 'Sampling GPU Atlas...',
      biomeColor: visualPalette.landLowHex,
      isOcean: false,
      featureName: 'Planetary Surface',
    };
  }, [gpuPointTelemetry, gpuPointRaw, citySites, planetParams, colonyDesignation, colonyPopulation, colonyPhenotypeId, activeQueryCoords, moon, planet, visualPalette]);

  const handleOpenSpeciesAiGen = (species: SpecimenSpecies) => {
    setAiGenTarget({
      type: 'species', species, planetName: moon ? `Moon ${moon.name} of ${planet.planetClass}` : planet.planetClass,
      starTeff: hostStarTeff, gravityG: moon ? moon.gravityG : planet.gravityG, pressureBar: moon ? moon.pressureBar : planet.pressureBar,
      solventKey: visualPalette.solventKey || (moon ? moon.hydrosphere?.solvent : planet.hydrosphere?.solvent) || 'H2O',
    });
  };

  const isBlankSurfaceLayer = isBlankNoSurfaceLayer(visualPalette.isNoSurface, displayLayer);

  const mapEventToCoords = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    return {
      lon: +Math.max(-180, Math.min(180, ((e.clientX - rect.left) / rect.width) * 360 - 180)).toFixed(2),
      lat: +Math.max(-90, Math.min(90, 90 - ((e.clientY - rect.top) / rect.height) * 180)).toFixed(2),
    };
  };

  const handleDownloadMap = () => {
    const dataUrl = mapCanvasRef.current?.capturePngDataUrl();
    if (!dataUrl) return;
    const link = document.createElement('a');
    link.download = `${(moon?.name || planet.planetClass).toLowerCase().replace(/[^a-z0-9]/g, '_')}_${displayMode}.png`;
    link.href = dataUrl;
    link.click();
  };

  const isGlobeActive = displayMode === 'globe';

  const mainDisplayArea = (
    <div
      data-tour="surface-canvas"
      className={
        isFullBleed
          ? 'absolute inset-0 flex items-center justify-center bg-canvas overflow-hidden'
          : `w-full flex flex-col items-center justify-center relative ${
              isFullscreen
                ? 'w-screen h-screen bg-canvas overflow-hidden'
                : 'bg-surface-1 rounded-md border border-line overflow-hidden p-2 min-h-[320px] sm:min-h-[420px]'
            }`
      }
    >
      {/* Persistent WebGPU Globe — instant <1 ms uniform switching, zero recompiles */}
      <div
        aria-hidden={!isGlobeActive}
        className={
          isGlobeActive
            ? `w-full relative z-10 overflow-hidden bg-canvas opacity-100 pointer-events-auto ${
                isFullBleed || isFullscreen ? 'h-full' : 'h-80 sm:h-[420px] rounded-sm'
              }`
            : 'absolute inset-0 z-0 overflow-hidden bg-canvas opacity-0 pointer-events-none'
        }
      >
        <SurfaceGlobe3D
          planet={planet}
          moon={moon}
          zone={zone}
          stars={stars}
          planetParams={planetParams}
          visualPalette={visualPalette}
          displayLayer={displayLayer}
          cloudCoverage={cloudCoverage}
          overlayFlags={overlayFlags}
          selectedCoords={selectedCoords}
          lightingPreset={lightingPreset}
          autoSpin={autoSpinGlobe}
          colonyDesignation={colonyDesignation}
          colonyPopulation={colonyPopulation}
          colonyPhenotypeId={colonyPhenotypeId}
          empireColor={empireColor}
          citySites={citySites}
          roadSegments={roadSegments}
          interCityRoadCount={interCityRoadCount}
          planetRadiusM={resolvedPlanetRadiusM}
          active={isGlobeActive}
          onSelectCoords={setSelectedCoords}
          onDoubleClickCoords={(c) => { setSelectedCoords(c); setDisplayMode('overview'); }}
          onUserInteract={() => setAutoSpinGlobe(false)}
        />
        <div aria-hidden className="zk-vignette opacity-60" />
        {showUI && isGlobeActive && (
          <div
            className={`zk-overlay-panel z-20 p-1 flex items-center gap-1 ${
              isFullBleed
                ? 'absolute bottom-[var(--zk-hud-inset)] left-1/2 -translate-x-1/2'
                : 'absolute top-3 left-3'
            }`}
          >
            <Button variant="ghost" size="xs" aria-pressed={autoSpinGlobe} icon={autoSpinGlobe ? <Pause /> : <Play />} onClick={() => setAutoSpinGlobe((s) => !s)}>
              Spin
            </Button>
            <div className="h-3.5 w-px bg-line mx-0.5 shrink-0" aria-hidden />
            <Button variant="ghost" size="xs" aria-pressed={lightingPreset === 'dayside'} onClick={() => setLightingPreset('dayside')}>Dayside</Button>
            <Button variant="ghost" size="xs" aria-pressed={lightingPreset === 'term'} onClick={() => setLightingPreset('term')}>Term</Button>
            <Button variant="ghost" size="xs" aria-pressed={lightingPreset === 'night'} onClick={() => setLightingPreset('night')}>Night</Button>
            {(lightingPreset !== 'dayside' || !autoSpinGlobe) && (
              <Button variant="ghost" size="xs" iconOnly aria-label="Reset globe view" icon={<RotateCcw />} onClick={() => { setLightingPreset('dayside'); setAutoSpinGlobe(true); }} />
            )}
          </div>
        )}
      </div>

      {displayMode === 'map' && (
        <div
          className={`w-full h-full flex items-center justify-center relative z-10 overflow-hidden bg-canvas ${
            isFullBleed ? 'pt-[calc(var(--zk-hud-inset)+var(--zk-toolbar-h)+8px)] pb-[calc(var(--zk-hud-inset)+52px)] px-3' : 'p-1'
          }`}
        >
          <div
            className={`relative block ${
              isFullBleed || isFullscreen
                ? 'w-[min(100%,calc((100vh-var(--zk-commandbar-h)-120px)*2))] aspect-[2/1] h-auto max-h-full'
                : 'w-full aspect-[2/1] h-auto'
            }`}
          >
            <AtlasPlanetCanvas
              ref={mapCanvasRef}
              mode="map"
              params={planetParams}
              palette={visualPalette}
              displayLayer={displayLayer}
              cloudCoverage={cloudCoverage}
              overlayFlags={overlayFlags}
              selectedCoords={selectedCoords}
              colonyDesignation={colonyDesignation}
              colonyPopulation={colonyPopulation}
              colonyPhenotypeId={colonyPhenotypeId}
              empireColor={empireColor}
              citySites={citySites}
              roadSegments={roadSegments}
              interCityRoadCount={interCityRoadCount}
              planetRadiusM={resolvedPlanetRadiusM}
              onClick={(e) => setSelectedCoords(mapEventToCoords(e))}
              onDoubleClick={(e) => { setSelectedCoords(mapEventToCoords(e)); setDisplayMode('overview'); }}
              onMouseMove={(e) => scheduleHoverCoords(mapEventToCoords(e))}
              onMouseLeave={clearHoverCoords}
              className={
                isFullBleed || isFullscreen
                  ? 'w-full h-full block rounded-sm border border-rim shadow-zk-2 cursor-crosshair'
                  : 'w-full h-full block rounded-sm border border-rim cursor-crosshair'
              }
            />
            {colonyDesignation && citySites.length > 0 && !isBlankSurfaceLayer && (
              <SurfaceMapCityOverlay
                citySites={citySites}
                empireColor={empireColor}
                onSelectCoords={(c) => {
                  setSelectedCoords(c);
                  setHoverCoords(null);
                }}
                onLandAtCoords={handleLandAtCoords}
              />
            )}
          </div>
          {isBlankSurfaceLayer && (
            <div className="absolute inset-0 flex items-center justify-center pointer-events-none px-4 text-center">
              <div className="zk-overlay-panel zk-corner-ticks px-4 py-3 max-w-md">
                <p className="text-ice font-medium text-xs font-display uppercase tracking-wide">No Solid Surface — Fluid / Gas Envelope</p>
                <p className="text-ink-2 text-[11px] mt-1">Switch to Satellite or Temperature to inspect the cloud deck.</p>
              </div>
            </div>
          )}
        </div>
      )}

      {(hasOpenedCloseup || isCloseupActive) && (
        <div
          aria-hidden={!isCloseupActive}
          className={
            isCloseupActive
              ? 'w-full h-full relative z-10 flex items-center justify-center bg-canvas opacity-100 pointer-events-auto'
              : 'absolute inset-0 z-0 flex items-center justify-center bg-canvas opacity-0 pointer-events-none'
          }
        >
          <SurfaceCloseupView
            planet={planet}
            moon={moon}
            stars={stars}
            surfaceModel={surfaceModel}
            planetParams={planetParams}
            visualPalette={visualPalette}
            cameraMode={displayMode === 'first-person' ? 'first-person' : 'overview'}
            onChangeCameraMode={(nextMode) => setDisplayMode(nextMode)}
            cloudCoverage={cloudCoverage}
            selectedCoords={selectedCoords}
            onCoordsChange={(c) => {
              setSelectedCoords(c);
              setHoverCoords(null);
            }}
            onGroundTelemetry={(t) => setGpuPointTelemetry(t)}
            timeOfDayDeg={timeOfDayDeg}
            onChangeTimeOfDay={setTimeOfDayDeg}
            displayLayer={displayLayer}
            planetaryNebula={planetaryNebula}
            colonyDesignation={colonyDesignation}
            colonyPopulation={colonyPopulation}
            colonyPhenotypeId={colonyPhenotypeId}
            colonyTechLevel={colonyTechLevel}
            colonyIsHivemind={colonyIsHivemind}
            colonyEmpireSeed={colonyEmpireSeed}
            empireColor={empireColor}
            citySites={citySites}
            roadSegments={roadSegments}
            interCityRoadCount={interCityRoadCount}
            active={isCloseupActive}
            isFullBleed={isFullBleed || isFullscreen}
          />
        </div>
      )}
    </div>
  );

  if (isFullBleed) {
    return (
      <div className="relative w-full h-full overflow-hidden bg-canvas select-none">
        {mainDisplayArea}

        {showUI && (
          <>
            <SurfaceTopToolbar
              displayMode={displayMode} onChangeDisplayMode={setDisplayMode}
              displayLayer={displayLayer} onChangeDisplayLayer={setDisplayLayer}
              cloudCoverage={cloudCoverage}
              defaultCloudCoverage={defaultCloudCoverage}
              canAdjustClouds={canAdjustClouds}
              onChangeCloudCoverage={handleChangeCloudCoverage}
              overlayFlags={overlayFlags}
              onToggleOverlayFlag={handleToggleOverlayFlag}
              onDownloadMap={handleDownloadMap}
              drawerOpen={drawerOpen} onToggleDrawer={() => setDrawerOpen((v) => !v)}
              currentTelemetry={currentTelemetry}
            />

            <SurfaceDossierDrawer
              open={drawerOpen} onOpenChange={setDrawerOpen} showHandle={showUI}
              planet={planet} moon={moon} surfaceModel={surfaceModel} currentTelemetry={currentTelemetry}
              selectedTile={null} displayMode={displayMode}
              ecosystem={ecosystem} fungiEcosystem={fungiEcosystem}
              colonyDesignation={colonyDesignation}
              spawnedColony={spawnedColony}
              empireColor={empireColor}
              cityCount={citySitesResolved ? citySites.length : undefined}
              cityMode={cityMode}
              citySites={citySites}
              selectedCoords={selectedCoords}
              onSelectCityCoords={(c) => {
                setSelectedCoords(c);
                setHoverCoords(null);
              }}
              onLandAtCoords={handleLandAtCoords}
              onLandInColonyCity={colonyDesignation && citySites.length > 0 ? handleLandInColonyCity : undefined}
              worldOptions={worldOptions} selectedBodyId={selectedBodyId} onSelectBodyId={onSelectBodyId}
              onRandomExoplanet={onRandomExoplanet} isLoadingWorld={isLoadingWorld}
              onGenerateAiImage={handleOpenSpeciesAiGen}
            />

            {/* BOTTOM-LEFT: Biome & Site Telemetry Legend */}
            <div
              data-tour="surface-legend"
              className="zk-overlay-panel zk-corner-ticks absolute bottom-[var(--zk-hud-inset)] left-[var(--zk-hud-inset)] z-20 px-3 py-1.5 flex items-center gap-2.5 text-[11px] pointer-events-none"
            >
              <span className="size-3 rounded-xs border border-rim shrink-0" style={{ backgroundColor: currentTelemetry.biomeColor }} />
              <div className="min-w-0">
                <div className="text-ink font-medium truncate max-w-[220px]">{currentTelemetry.biome}</div>
                <div className="font-mono text-[10px] text-ink-2 zk-num">
                  {currentTelemetry.lat.toFixed(1)}°, {currentTelemetry.lon.toFixed(1)}° · {currentTelemetry.temperatureK} K · {currentTelemetry.elevationMeters >= 0 ? '+' : ''}{currentTelemetry.elevationMeters}m
                  {currentTelemetry.windBeaufort === 'Vacuum'
                    ? ' · Vacuum'
                    : currentTelemetry.windSpeedKmh !== undefined
                      ? ` · ${Math.round(currentTelemetry.windSpeedKmh)} km/h${currentTelemetry.windCompass && currentTelemetry.windCompass !== '—' ? ` ${currentTelemetry.windCompass}` : ''}`
                      : ''}
                </div>
              </div>
            </div>

            {/* BOTTOM-RIGHT: Reserved GPU Backend Status Pill */}
            <div className="absolute bottom-[var(--zk-hud-inset)] right-[var(--zk-hud-inset)] z-20 pointer-events-none">
              <GpuBackendBadge />
            </div>

            <SurfaceFieldOverlay
              showUI={showUI} planet={planet} moon={moon} surfaceModel={surfaceModel}
              selectedCoords={selectedCoords} displayMode={displayMode} currentTelemetry={currentTelemetry}
              ecosystem={ecosystem} fungiEcosystem={fungiEcosystem} colonyDesignation={colonyDesignation}
              colonyPopulation={colonyPopulation} onJumpToCoords={(c) => { setSelectedCoords(c); setHoverCoords(null); }}
              onChangeDisplayMode={setDisplayMode}
            />
          </>
        )}

        <AiImageGenModal target={aiGenTarget} isOpen={Boolean(aiGenTarget)} onClose={() => setAiGenTarget(null)} />
      </div>
    );
  }

  return (
    <>
      <SurfaceEmbeddedView
        planet={planet} moon={moon} surfaceModel={surfaceModel}
        displayMode={displayMode} onChangeDisplayMode={setDisplayMode}
        displayLayer={displayLayer} onChangeDisplayLayer={setDisplayLayer}
        cloudCoverage={cloudCoverage}
        defaultCloudCoverage={defaultCloudCoverage}
        canAdjustClouds={canAdjustClouds}
        onChangeCloudCoverage={handleChangeCloudCoverage}
        overlayFlags={overlayFlags}
        onToggleOverlayFlag={handleToggleOverlayFlag}
        showHexTiles={showHexTiles}
        showEcosystemPanel={showEcosystemPanel} onToggleEcosystemPanel={() => setShowEcosystemPanel((v) => !v)}
        isFullscreen={isFullscreen} onToggleFullscreen={toggleFullscreen}
        onOpenSpeciesAiGen={handleOpenSpeciesAiGen}
        onDownloadMap={handleDownloadMap} mainDisplayArea={mainDisplayArea}
        currentTelemetry={currentTelemetry} activeInspectedTile={null}
        selectedTile={null} ecosystem={ecosystem} fungiEcosystem={fungiEcosystem}
      />
      <AiImageGenModal target={aiGenTarget} isOpen={Boolean(aiGenTarget)} onClose={() => setAiGenTarget(null)} />
    </>
  );
};
