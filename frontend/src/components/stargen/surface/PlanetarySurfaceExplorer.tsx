import React, { useEffect, useRef, useState, useMemo } from 'react';
import { Play, Pause, RotateCcw } from 'lucide-react';
import type { RealisticPlanetBody, RealisticPlanetaryZone } from '../../../core/data/starSystemData';
import type { RealisticMoon, RealisticStarNode } from '../../../types/astrophysics';
import {
  sampleSurfacePoint,
  renderSurfaceProjectedGlobeToCanvas,
  pickLatLonFromProjectedGlobe,
  SurfacePointTelemetry,
  SurfaceMapLayerType,
} from './surfaceGenMath';
import {
  getGoldbergTileAtLatLon,
  GoldbergPlanetaryTile,
} from './goldbergTileGrid';
import { samplePixelBiomeAtLatLon } from './pixelBiomeBackup';
import { LocalTileTerrainView } from './LocalTileTerrainView';
import { FirstPersonSurfaceView } from './FirstPersonSurfaceView';
import { VoxelSurfaceView } from './VoxelSurfaceView';
import { drawEquirectangularMapCanvas, rasterizeEquirectangularMapPixels } from './rendering/surfaceMapCanvasRenderer';
import { AiImageGenModal, AiImageTarget } from '../modals/AiImageGenModal';
import type { SpecimenSpecies } from '../../../core/data/botanicalSpecimenData';
import type { ColonyDesignation } from '../../../core/data/empireData';
import { useGpuBackend } from '../../../core/rendering/webgpu';
import { Badge, Button, GenerationLoadingOverlay, type SelectOption } from '../../ui';
import { SurfaceTopToolbar, type SurfaceDisplayMode } from './ui/SurfaceTopToolbar';
import { SurfaceDossierDrawer } from './ui/SurfaceDossierDrawer';
import { SurfaceEmbeddedView } from './ui/SurfaceEmbeddedView';
import { useSurfaceExplorerData } from './generation/useSurfaceExplorerData';

interface PlanetarySurfaceExplorerProps {
  planet: RealisticPlanetBody;
  moon?: RealisticMoon | null;
  zone: RealisticPlanetaryZone;
  stars: RealisticStarNode[];
  colonyDesignation?: ColonyDesignation;
  empireColor?: string;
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
  layoutMode = 'embedded',
  showUI = true,
  worldOptions,
  selectedBodyId,
  onSelectBodyId,
  onRandomExoplanet,
  isLoadingWorld = false,
}) => {
  const isFullBleed = layoutMode === 'full-bleed';
  const { backend } = useGpuBackend();

  const [displayMode, setDisplayMode] = useState<SurfaceDisplayMode>('map');
  const [activeLayer, setActiveLayer] = useState<SurfaceMapLayerType>('satellite');
  const [showCloudsOverlay, setShowCloudsOverlay] = useState<boolean>(true);
  const [selectedCoords, setSelectedCoords] = useState<{ lat: number; lon: number }>({ lat: 0, lon: 0 });
  const [hoverCoords, setHoverCoords] = useState<{ lat: number; lon: number } | null>(null);
  const [timeOfDayDeg, setTimeOfDayDeg] = useState<number>(45);
  const [showGrid, setShowGrid] = useState<boolean>(false);
  const [showTileGrid, setShowTileGrid] = useState<boolean>(false);
  const [showEcosystemPanel, setShowEcosystemPanel] = useState<boolean>(false);
  const [drawerOpen, setDrawerOpen] = useState<boolean>(true);
  const [aiGenTarget, setAiGenTarget] = useState<AiImageTarget | null>(null);

  const [globeYaw, setGlobeYaw] = useState<number>(0);
  const [globePitch, setGlobePitch] = useState<number>(0);
  const [isDraggingGlobe, setIsDraggingGlobe] = useState<boolean>(false);
  const [autoSpinGlobe, setAutoSpinGlobe] = useState<boolean>(false);
  const globeDragRef = useRef<{ startX: number; startY: number; startYaw: number; startPitch: number; moved: boolean } | null>(null);
  const globeGeomRef = useRef<{ cx: number; cy: number; R: number }>({ cx: 210, cy: 170, R: 140 });

  const mapCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const globeCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);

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

  const needsGoldbergGrid = showTileGrid || displayMode === 'terrain' || displayMode === 'horizon';
  const {
    surfaceModel,
    goldbergGrid,
    isSynthesizing,
    synthesisStage,
    pixelBiomeContext,
    pixelBiomeBuffer,
    hostStarTeff,
    ecosystem,
    fungiEcosystem,
    serverSelectedPoint,
  } = useSurfaceExplorerData({
    planet,
    moon,
    zone,
    stars,
    selectedCoords,
    needsGoldbergGrid,
  });

  const selectedTile = useMemo<GoldbergPlanetaryTile | null>(
    () => (goldbergGrid ? getGoldbergTileAtLatLon(goldbergGrid, selectedCoords.lat, selectedCoords.lon) : null),
    [goldbergGrid, selectedCoords]
  );
  const hoveredTile = useMemo<GoldbergPlanetaryTile | null>(
    () => (goldbergGrid && hoverCoords ? getGoldbergTileAtLatLon(goldbergGrid, hoverCoords.lat, hoverCoords.lon) : null),
    [goldbergGrid, hoverCoords]
  );
  const activeInspectedTile = hoveredTile || selectedTile;

  const currentTelemetry = useMemo<SurfacePointTelemetry>(() => {
    if (!surfaceModel) {
      const defaultTemp = (moon ? moon.surfaceTempK : planet.surfaceTempK) ?? 288;
      return {
        lat: selectedCoords.lat, lon: selectedCoords.lon, elevationKm: 0, elevationMeters: 0,
        temperatureK: defaultTemp, temperatureC: Math.round(defaultTemp - 273.15),
        pressureBar: (moon ? moon.pressureBar : planet.pressureBar) ?? 1.0,
        biome: 'Synthesizing...', biomeColor: '#38bdf8', isOcean: false, featureName: 'Planetary Surface',
      };
    }
    if ((showTileGrid || displayMode === 'terrain' || displayMode === 'horizon') && activeInspectedTile) {
      const t = activeInspectedTile;
      return {
        lat: t.centerLat, lon: t.centerLon, elevationKm: t.elevationKm, elevationMeters: t.elevationMeters,
        temperatureK: t.temperatureK, temperatureC: t.temperatureC, pressureBar: t.pressureBar,
        biome: t.biomeName, biomeColor: t.biomeColor, isOcean: t.isOcean, featureName: t.featureName,
      };
    }
    const coords = hoverCoords || selectedCoords;
    const basePoint =
      !hoverCoords && serverSelectedPoint && Math.abs(serverSelectedPoint.lat - selectedCoords.lat) < 0.01 && Math.abs(serverSelectedPoint.lon - selectedCoords.lon) < 0.01
        ? serverSelectedPoint
        : sampleSurfacePoint(surfaceModel, planet, moon, coords.lat, coords.lon);
    if (pixelBiomeBuffer && pixelBiomeContext) {
      const pixelDecoded = samplePixelBiomeAtLatLon(coords.lat, coords.lon, pixelBiomeBuffer, pixelBiomeContext, true);
      return { ...basePoint, biome: pixelDecoded.biomeName, biomeColor: pixelDecoded.anchorHex, isOcean: pixelDecoded.isOcean };
    }
    return basePoint;
  }, [surfaceModel, planet, moon, hoverCoords, selectedCoords, serverSelectedPoint, showTileGrid, displayMode, activeInspectedTile, pixelBiomeBuffer, pixelBiomeContext]);

  const handleOpenSurfaceAiGen = () => {
    const isTidallyLocked = moon ? Boolean(moon.periodDays && moon.periodDays <= 5) : Boolean(planet.spinState?.toLowerCase().includes('lock') || planet.rotationHours > 1000);
    const timeOfDay = timeOfDayDeg >= 315 || timeOfDayDeg < 45 ? 'sunrise' : timeOfDayDeg < 135 ? 'noon' : timeOfDayDeg < 225 ? 'sunset' : 'night';
    const planetName = moon ? `Moon ${moon.name} of ${planet.planetClass}` : planet.planetClass;
    setAiGenTarget({
      type: 'surface', planetName, planetClass: moon ? moon.moonClass : planet.planetClass,
      biomeName: showTileGrid && selectedTile ? selectedTile.biomeName : currentTelemetry.biome || 'Planetary Terrain',
      secondaryBiomeName: selectedTile?.secondaryBiomeName || undefined,
      elevationMeters: currentTelemetry.elevationMeters, temperatureK: currentTelemetry.temperatureK, pressureBar: currentTelemetry.pressureBar,
      solventKey: surfaceModel?.seaPalette?.solventKey || (moon ? moon.hydrosphere?.solvent : planet.hydrosphere?.solvent) || 'H2O',
      liquidCoveragePct: surfaceModel?.hasLiquid ? 70 : 0,
      cloudCoveragePct: Math.round((showTileGrid ? selectedTile?.cloudCover ?? surfaceModel?.cloudOpacity ?? 0 : surfaceModel?.cloudOpacity ?? 0) * 100),
      hasBiosphere: Boolean(surfaceModel?.hasBiosphere),
      biosphereSummary: (moon ? moon.hydrosphere?.biosphere : planet.hydrosphere?.biosphere) || undefined,
      hostStarTeff, starColorHex: stars[0]?.colorHex || '#fff4e6', timeOfDay, isTidallyLocked,
    });
  };

  const handleOpenSpeciesAiGen = (species: SpecimenSpecies) => {
    setAiGenTarget({
      type: 'species', species, planetName: moon ? `Moon ${moon.name} of ${planet.planetClass}` : planet.planetClass,
      starTeff: hostStarTeff, gravityG: moon ? moon.gravityG : planet.gravityG, pressureBar: moon ? moon.pressureBar : planet.pressureBar,
      solventKey: surfaceModel?.seaPalette?.solventKey || (moon ? moon.hydrosphere?.solvent : planet.hydrosphere?.solvent) || 'H2O',
    });
  };

  const isBlankSurfaceLayer = Boolean(
    surfaceModel?.isNoSurface && (activeLayer === 'biomes' || activeLayer === 'topography' || activeLayer === 'moisture' || activeLayer === 'plates')
  );

  useEffect(() => {
    if (displayMode !== 'globe' || !autoSpinGlobe || isDraggingGlobe) return;
    let rafId = 0;
    const step = () => { setGlobeYaw((prev) => (prev + 0.022) % (Math.PI * 2)); rafId = requestAnimationFrame(step); };
    rafId = requestAnimationFrame(step);
    return () => cancelAnimationFrame(rafId);
  }, [displayMode, autoSpinGlobe, isDraggingGlobe]);

  const baseMapPixels = useMemo<Uint8ClampedArray | null>(
    () => (surfaceModel ? rasterizeEquirectangularMapPixels(surfaceModel, activeLayer, showCloudsOverlay, showTileGrid, isBlankSurfaceLayer, goldbergGrid) : null),
    [surfaceModel, activeLayer, showCloudsOverlay, showTileGrid, isBlankSurfaceLayer, goldbergGrid]
  );

  useEffect(() => {
    if (displayMode !== 'map' || !baseMapPixels || !mapCanvasRef.current) return;
    drawEquirectangularMapCanvas(mapCanvasRef.current, baseMapPixels, {
      showGrid, showTileGrid, isBlankSurfaceLayer, goldbergGrid, selectedCoords, selectedTile, hoveredTile,
    });
  }, [displayMode, baseMapPixels, showGrid, showTileGrid, selectedCoords, selectedTile, hoveredTile, goldbergGrid, isBlankSurfaceLayer]);

  useEffect(() => {
    if (displayMode !== 'globe' || !surfaceModel || !globeCanvasRef.current) return;
    const canvas = globeCanvasRef.current;
    const isFast = isDraggingGlobe || autoSpinGlobe;
    canvas.width = isFullBleed ? (isFast ? 480 : 680) : isFast ? 320 : 420;
    canvas.height = isFullBleed ? (isFast ? 380 : 540) : isFast ? 250 : 330;
    globeGeomRef.current = renderSurfaceProjectedGlobeToCanvas(canvas, surfaceModel, planet, moon, {
      activeLayer, showCloudsOverlay, showGrid, rotYaw: globeYaw, rotPitch: globePitch, transparentBg: false, includeRings: !moon,
      selectedCoords: showTileGrid && selectedTile ? { lat: selectedTile.centerLat, lon: selectedTile.centerLon } : selectedCoords,
      goldbergOverlay: showTileGrid && goldbergGrid
        ? { texelTileId: goldbergGrid.topology.texelTileId, cells: goldbergGrid.topology.cells, selectedTileId: selectedTile?.tileId ?? -1, hoveredTileId: hoveredTile?.tileId ?? null }
        : null,
    });
  }, [displayMode, activeLayer, showCloudsOverlay, showGrid, showTileGrid, globeYaw, globePitch, isDraggingGlobe, autoSpinGlobe, surfaceModel, planet, moon, selectedCoords, selectedTile, hoveredTile, goldbergGrid, isFullBleed]);

  const mapEventToCoords = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = mapCanvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    return {
      lon: Math.round(Math.max(-180, Math.min(180, ((e.clientX - rect.left) / rect.width) * 360 - 180))),
      lat: Math.round(Math.max(-90, Math.min(90, 90 - ((e.clientY - rect.top) / rect.height) * 180))),
    };
  };

  const getCoordsFromGlobeEvent = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = globeCanvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    const px = (e.clientX - rect.left) * (canvas.width / rect.width);
    const py = (e.clientY - rect.top) * (canvas.height / rect.height);
    const { cx, cy, R } = globeGeomRef.current;
    return pickLatLonFromProjectedGlobe(px, py, cx, cy, R, globeYaw, globePitch, (moon || planet).axialTiltDeg ?? 0);
  };

  const handleDownloadMap = () => {
    const canvas = displayMode === 'globe' ? globeCanvasRef.current : mapCanvasRef.current;
    if (!canvas) return;
    const link = document.createElement('a');
    link.download = `${(moon?.name || planet.planetClass).toLowerCase().replace(/[^a-z0-9]/g, '_')}_${displayMode}.png`;
    link.href = canvas.toDataURL('image/png');
    link.click();
  };

  const mainDisplayArea = (
    <div
      data-tour="surface-canvas"
      className={
        isFullBleed
          ? 'absolute inset-0 flex items-center justify-center bg-canvas overflow-hidden'
          : `w-full flex flex-col items-center justify-center ${isFullscreen ? 'w-screen h-screen bg-canvas overflow-hidden' : 'relative bg-surface-1 rounded-md border border-line overflow-hidden p-2'}`
      }
    >
      {isSynthesizing || !surfaceModel ? (
        <GenerationLoadingOverlay
          title="Synthesizing Planetary Topography"
          subtitle={synthesisStage}
          detail="Generating plate tectonics, hypsometric relief, thermal biomes & pixel encoding..."
          accentColor="#e3a849"
        />
      ) : displayMode === 'map' ? (
        <div className="w-full h-full flex items-center justify-center relative p-2">
          <canvas
            ref={mapCanvasRef}
            onClick={(e) => { const c = mapEventToCoords(e); if (c) setSelectedCoords(c); }}
            onDoubleClick={(e) => { const c = mapEventToCoords(e); if (c) { setSelectedCoords(c); setDisplayMode('terrain'); } }}
            onMouseMove={(e) => { const c = mapEventToCoords(e); if (c) setHoverCoords(c); }}
            onMouseLeave={() => setHoverCoords(null)}
            className={isFullBleed || isFullscreen ? 'max-w-full max-h-full w-auto h-auto object-contain rounded-sm border border-line cursor-crosshair' : 'w-full max-w-4xl h-auto rounded-sm border border-line cursor-crosshair'}
          />
          {isBlankSurfaceLayer && (
            <div className="absolute inset-0 flex items-center justify-center pointer-events-none px-4 text-center">
              <div className="zk-overlay-panel px-4 py-3 max-w-md">
                <p className="text-signal font-medium text-xs">No Solid Surface — Fluid / Gas Envelope</p>
                <p className="text-ink-2 text-[11px] mt-1">Switch to Satellite or Atmosphere to inspect the cloud deck.</p>
              </div>
            </div>
          )}
        </div>
      ) : displayMode === 'globe' ? (
        <div className="w-full h-full flex items-center justify-center relative">
          {showUI && (
            <div className="zk-overlay-panel absolute top-3 left-3 z-10 p-1 flex items-center gap-1">
              <Button variant="ghost" size="xs" aria-pressed={autoSpinGlobe} icon={autoSpinGlobe ? <Pause /> : <Play />} onClick={() => setAutoSpinGlobe((s) => !s)}>
                Spin
              </Button>
              <Button variant="ghost" size="xs" onClick={() => { setAutoSpinGlobe(false); setGlobeYaw(-0.52); setGlobePitch(-0.18); }}>Dayside</Button>
              <Button variant="ghost" size="xs" onClick={() => { setAutoSpinGlobe(false); setGlobeYaw(0); setGlobePitch(0); }}>Term</Button>
              <Button variant="ghost" size="xs" onClick={() => { setAutoSpinGlobe(false); setGlobeYaw(2.55); setGlobePitch(0.18); }}>Night</Button>
              {(Math.abs(globeYaw) > 0.01 || Math.abs(globePitch) > 0.01) && (
                <Button variant="ghost" size="xs" iconOnly aria-label="Reset orientation" icon={<RotateCcw />} onClick={() => { setAutoSpinGlobe(false); setGlobeYaw(0); setGlobePitch(0); }} />
              )}
            </div>
          )}
          <canvas
            ref={globeCanvasRef}
            className={`${isFullBleed || isFullscreen ? 'max-h-[90vh] max-w-[90vw] w-auto h-auto' : 'h-80 sm:h-96 w-auto'} rounded-sm border border-line ${isDraggingGlobe ? 'cursor-grabbing' : 'cursor-grab'}`}
            onMouseDown={(e) => {
              if (e.button !== 0) return;
              setIsDraggingGlobe(true);
              globeDragRef.current = { startX: e.clientX, startY: e.clientY, startYaw: globeYaw, startPitch: globePitch, moved: false };
            }}
            onMouseMove={(e) => {
              if (isDraggingGlobe && globeDragRef.current) {
                const dx = e.clientX - globeDragRef.current.startX, dy = e.clientY - globeDragRef.current.startY;
                if (Math.abs(dx) > 3 || Math.abs(dy) > 3) globeDragRef.current.moved = true;
                setGlobeYaw(globeDragRef.current.startYaw - dx * 0.014);
                setGlobePitch(Math.max(-1.35, Math.min(1.35, globeDragRef.current.startPitch + dy * 0.013)));
              } else {
                setHoverCoords(getCoordsFromGlobeEvent(e));
              }
            }}
            onMouseUp={(e) => {
              if (globeDragRef.current && !globeDragRef.current.moved) {
                const c = getCoordsFromGlobeEvent(e);
                if (c) setSelectedCoords(c);
              }
              setIsDraggingGlobe(false);
              globeDragRef.current = null;
            }}
            onDoubleClick={(e) => { const c = getCoordsFromGlobeEvent(e); if (c) { setSelectedCoords(c); setDisplayMode('terrain'); } }}
            onMouseLeave={() => { setIsDraggingGlobe(false); globeDragRef.current = null; setHoverCoords(null); }}
          />
        </div>
      ) : displayMode === 'voxel' && pixelBiomeBuffer && pixelBiomeContext ? (
        <VoxelSurfaceView
          surfaceModel={surfaceModel} pixelBuffer={pixelBiomeBuffer} planetCtx={pixelBiomeContext}
          planet={planet} moon={moon} selectedCoords={selectedCoords} onSelectCoords={setSelectedCoords}
          isFullscreen={isFullscreen} fullBleed={isFullBleed} showUI={showUI} drawerOpen={drawerOpen}
          colonyDesignation={colonyDesignation} empireColor={empireColor}
        />
      ) : displayMode === 'terrain' && selectedTile && goldbergGrid ? (
        <LocalTileTerrainView
          surfaceModel={surfaceModel} goldbergGrid={goldbergGrid} activeTile={selectedTile}
          planet={planet} moon={moon} ecosystem={ecosystem} timeOfDayDeg={timeOfDayDeg}
          onChangeTimeOfDay={setTimeOfDayDeg}
          onSelectTile={(nextTile) => React.startTransition(() => setSelectedCoords({ lat: Math.round(nextTile.centerLat), lon: Math.round(nextTile.centerLon) }))}
          onBackToGlobe={() => setDisplayMode('globe')}
          onToggleFlora={() => setShowEcosystemPanel((p) => !p)}
          isFloraOpen={showEcosystemPanel}
          isFullscreen={isFullscreen || isFullBleed}
          onToggleFullscreen={isFullBleed ? undefined : toggleFullscreen}
        />
      ) : displayMode === 'horizon' && selectedTile && goldbergGrid ? (
        <FirstPersonSurfaceView
          surfaceModel={surfaceModel} goldbergGrid={goldbergGrid} activeTile={selectedTile}
          planet={planet} moon={moon} timeOfDayDeg={timeOfDayDeg}
          onChangeTimeOfDay={setTimeOfDayDeg}
          onSelectTile={(nextTile) => React.startTransition(() => setSelectedCoords({ lat: Math.round(nextTile.centerLat), lon: Math.round(nextTile.centerLon) }))}
          onSwitchToBlockView={() => setDisplayMode('terrain')}
          onToggleFlora={() => setShowEcosystemPanel((p) => !p)}
          isFloraOpen={showEcosystemPanel}
          isFullscreen={isFullscreen || isFullBleed}
          onToggleFullscreen={isFullBleed ? undefined : toggleFullscreen}
        />
      ) : (
        <div className="p-8 text-center text-ink-2 font-mono text-xs">Preparing 3D Terrain &amp; Horizon Vista...</div>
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
              activeLayer={activeLayer} onChangeLayer={setActiveLayer}
              cloudPct={Math.round((surfaceModel?.cloudOpacity ?? 0) * 100)}
              canToggleClouds={Boolean(surfaceModel && !surfaceModel.isNoSurface && surfaceModel.cloudOpacity > 0.001)}
              showCloudsOverlay={showCloudsOverlay} onToggleCloudsOverlay={() => setShowCloudsOverlay((v) => !v)}
              showTileGrid={showTileGrid} onToggleTileGrid={() => setShowTileGrid((v) => !v)}
              showGrid={showGrid} onToggleGrid={() => setShowGrid((v) => !v)}
              onDownloadMap={handleDownloadMap} onOpenAiSurface={handleOpenSurfaceAiGen}
              drawerOpen={drawerOpen} onToggleDrawer={() => setDrawerOpen((v) => !v)}
            />

            <SurfaceDossierDrawer
              open={drawerOpen} onOpenChange={setDrawerOpen} showHandle={showUI}
              planet={planet} moon={moon} surfaceModel={surfaceModel} currentTelemetry={currentTelemetry}
              selectedTile={selectedTile} displayMode={displayMode}
              ecosystem={ecosystem} fungiEcosystem={fungiEcosystem}
              colonyDesignation={colonyDesignation} empireColor={empireColor}
              worldOptions={worldOptions} selectedBodyId={selectedBodyId} onSelectBodyId={onSelectBodyId}
              onRandomExoplanet={onRandomExoplanet} isLoadingWorld={isLoadingWorld}
              onGenerateAiImage={handleOpenSpeciesAiGen} onGenerateAiSurface={handleOpenSurfaceAiGen}
            />

            {/* BOTTOM-LEFT: Biome & Site Telemetry Legend */}
            <div
              data-tour="surface-legend"
              className="zk-overlay-panel absolute bottom-[var(--zk-hud-inset)] left-[var(--zk-hud-inset)] z-20 px-3 py-1.5 flex items-center gap-2.5 text-[11px] pointer-events-none"
            >
              <span className="size-3 rounded-xs border border-line-strong shrink-0" style={{ backgroundColor: currentTelemetry.biomeColor }} />
              <div className="min-w-0">
                <div className="text-ink font-medium truncate max-w-[220px]">{currentTelemetry.biome}</div>
                <div className="font-mono text-[10px] text-ink-3 zk-num">
                  {currentTelemetry.lat.toFixed(1)}°, {currentTelemetry.lon.toFixed(1)}° • {currentTelemetry.temperatureK} K • {currentTelemetry.elevationMeters >= 0 ? '+' : ''}{currentTelemetry.elevationMeters}m
                </div>
              </div>
            </div>

            {/* BOTTOM-RIGHT: Reserved GPU Backend Status Badge */}
            <div className="absolute bottom-[var(--zk-hud-inset)] right-[var(--zk-hud-inset)] z-20 pointer-events-none">
              <Badge tone={backend === 'webgpu' ? 'ok' : 'warn'} dot>
                {backend === 'webgpu' ? 'WebGPU' : 'WebGL2'}
              </Badge>
            </div>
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
        activeLayer={activeLayer} onChangeLayer={setActiveLayer}
        showCloudsOverlay={showCloudsOverlay} onToggleCloudsOverlay={() => setShowCloudsOverlay((v) => !v)}
        showTileGrid={showTileGrid} onToggleTileGrid={() => setShowTileGrid((v) => !v)}
        showGrid={showGrid} onToggleGrid={() => setShowGrid((v) => !v)}
        showEcosystemPanel={showEcosystemPanel} onToggleEcosystemPanel={() => setShowEcosystemPanel((v) => !v)}
        isFullscreen={isFullscreen} onToggleFullscreen={toggleFullscreen}
        onOpenSurfaceAiGen={handleOpenSurfaceAiGen} onOpenSpeciesAiGen={handleOpenSpeciesAiGen}
        onDownloadMap={handleDownloadMap} mainDisplayArea={mainDisplayArea}
        currentTelemetry={currentTelemetry} activeInspectedTile={activeInspectedTile}
        selectedTile={selectedTile} ecosystem={ecosystem} fungiEcosystem={fungiEcosystem}
      />
      <AiImageGenModal target={aiGenTarget} isOpen={Boolean(aiGenTarget)} onClose={() => setAiGenTarget(null)} />
    </>
  );
};
