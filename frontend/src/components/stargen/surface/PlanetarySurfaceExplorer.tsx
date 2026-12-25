import React, { useEffect, useRef, useState, useMemo } from 'react';
import { createPortal } from 'react-dom';
import {
  Map as MapIcon,
  Globe,
  Eye,
  Layers,
  Download,
  Play,
  Pause,
  RotateCcw,
  Hexagon,
  Sprout,
  Sparkles,
  Maximize2,
  Minimize2,
  Box,
} from 'lucide-react';
import type {
  RealisticPlanetBody,
  RealisticPlanetaryZone,
} from '../../../core/data/starSystemData';
import { resolveHostStarForBody } from '../../../core/data/starSystemHelpers';
import { RealisticMoon, RealisticStarNode } from '../../../types/astrophysics';
import {
  generatePlanetarySurfaceModel,
  getCachedPlanetarySurfaceModel,
  sampleSurfacePoint,
  renderSurfaceProjectedGlobeToCanvas,
  pickLatLonFromProjectedGlobe,
  PlanetarySurfaceModel,
  SurfacePointTelemetry,
  SurfaceMapLayerType,
} from './surfaceGenMath';
import {
  getPlanetaryGoldbergGrid,
  getGoldbergTileAtLatLon,
  GoldbergPlanetaryTile,
  PlanetaryGoldbergGrid,
} from './goldbergTileGrid';
import {
  extractPixelBiomePlanetContext,
  buildPixelEncodedSurfaceBuffer,
  samplePixelBiomeAtLatLon,
  PixelBiomePlanetContext,
} from './pixelBiomeBackup';
import { LocalTileTerrainView } from './LocalTileTerrainView';
import { FirstPersonSurfaceView } from './FirstPersonSurfaceView';
import { VoxelSurfaceView } from './VoxelSurfaceView';
import {
  drawEquirectangularMapCanvas,
  rasterizeEquirectangularMapPixels,
} from './rendering/surfaceMapCanvasRenderer';
import { SurfaceTelemetryFooter } from './ui/SurfaceTelemetryFooter';
import { PlanetaryChemistrySection } from './PlanetaryChemistrySection';
import { SurfaceEcosystemPanel } from './SurfaceEcosystemPanel';
import { AiImageGenModal, AiImageTarget } from '../modals/AiImageGenModal';
import type {
  PlanetaryEcosystemSummary,
  PlanetaryFungiSummary,
  SpecimenSpecies,
} from '../../../core/data/botanicalSpecimenData';
import { surfaceApi } from '../../../core/api/surfaceApi';
import type { ColonyDesignation } from '../../../core/data/empireData';

interface PlanetarySurfaceExplorerProps {
  planet: RealisticPlanetBody;
  moon?: RealisticMoon | null;
  zone: RealisticPlanetaryZone;
  stars: RealisticStarNode[];
  colonyDesignation?: ColonyDesignation;
  empireColor?: string;
}

type MapLayer = SurfaceMapLayerType;
type DisplayMode = 'map' | 'globe' | 'voxel' | 'terrain' | 'horizon';

export const PlanetarySurfaceExplorer: React.FC<PlanetarySurfaceExplorerProps> = ({
  planet,
  moon,
  zone,
  stars,
  colonyDesignation,
  empireColor,
}) => {
  const [displayMode, setDisplayMode] = useState<DisplayMode>('map');
  const [activeLayer, setActiveLayer] = useState<MapLayer>('satellite');
  const [showCloudsOverlay, setShowCloudsOverlay] = useState<boolean>(true);
  const [selectedCoords, setSelectedCoords] = useState<{ lat: number; lon: number }>({ lat: 0, lon: 0 });
  const [hoverCoords, setHoverCoords] = useState<{ lat: number; lon: number } | null>(null);
  const [timeOfDayDeg, setTimeOfDayDeg] = useState<number>(45); // 0 = Sunrise, 90 = Noon, 180 = Sunset, 270 = Midnight
  const [showGrid, setShowGrid] = useState<boolean>(false);
  const [showTileGrid, setShowTileGrid] = useState<boolean>(false);
  const [showEcosystemPanel, setShowEcosystemPanel] = useState<boolean>(false);
  const [aiGenTarget, setAiGenTarget] = useState<AiImageTarget | null>(null);

  // Interactive 3D Globe Rotation State
  const [globeYaw, setGlobeYaw] = useState<number>(0);
  const [globePitch, setGlobePitch] = useState<number>(0);
  const [isDraggingGlobe, setIsDraggingGlobe] = useState<boolean>(false);
  const [autoSpinGlobe, setAutoSpinGlobe] = useState<boolean>(false);
  const globeDragRef = useRef<{
    startX: number;
    startY: number;
    startYaw: number;
    startPitch: number;
    moved: boolean;
  } | null>(null);
  const globeGeomRef = useRef<{ cx: number; cy: number; R: number }>({ cx: 210, cy: 170, R: 140 });

  const mapCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const globeCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const surfaceContainerRef = useRef<HTMLDivElement | null>(null);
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
    const onFullscreenChange = () => {
      if (!document.fullscreenElement) {
        setIsFullscreen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isFullscreen) {
        setIsFullscreen(false);
        if (document.fullscreenElement && document.exitFullscreen) {
          document.exitFullscreen().catch(() => {});
        }
      }
    };
    document.addEventListener('fullscreenchange', onFullscreenChange);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('fullscreenchange', onFullscreenChange);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [isFullscreen]);

  // Surface model generation (lazy deferred to eliminate tab-switch freeze)
  // Pixel-encoded biome buffer is the primary/default biome path; Goldberg hex grid is built lazily only if requested.
  const [surfaceModel, setSurfaceModel] = useState<PlanetarySurfaceModel | null>(() => {
    return getCachedPlanetarySurfaceModel(planet, moon, zone, stars);
  });
  const [goldbergGrid, setGoldbergGrid] = useState<PlanetaryGoldbergGrid | null>(null);
  const [isSynthesizing, setIsSynthesizing] = useState<boolean>(() => {
    const cachedModel = getCachedPlanetarySurfaceModel(planet, moon, zone, stars);
    return !cachedModel;
  });
  const [synthesisStage, setSynthesisStage] = useState<string>('Synthesizing spherical topography & pixel biomes...');

  useEffect(() => {
    const currentCached = getCachedPlanetarySurfaceModel(planet, moon, zone, stars);
    if (currentCached && surfaceModel === currentCached) {
      setIsSynthesizing(false);
      return;
    }

    let isCancelled = false;
    setIsSynthesizing(true);
    setGoldbergGrid(null);
    setSynthesisStage('Synthesizing spherical topography & pixel biomes...');

    // Defer heavy calculation by 25ms + rAF so the UI shell & synthesis HUD render immediately
    const timer = setTimeout(() => {
      requestAnimationFrame(() => {
        if (isCancelled) return;
        setSynthesisStage('Encoding planetary biomes into surface pixels...');

        requestAnimationFrame(() => {
          if (isCancelled) return;
          try {
            const model = currentCached || generatePlanetarySurfaceModel(planet, moon, zone, stars);
            if (!isCancelled) {
              setSurfaceModel(model);
              setIsSynthesizing(false);
            }
          } catch (e) {
            console.error('Failed to synthesize planetary surface:', e);
            if (!isCancelled) setIsSynthesizing(false);
          }
        });
      });
    }, 25);

    // Hydrate authoritative telemetry & palettes from Go `/api/surface/model`
    surfaceApi
      .fetchSurfaceModelCached({ planet, moon, zone, stars })
      .then((res) => {
        if (isCancelled || !res?.telemetry) return;
        setSurfaceModel((prev) =>
          prev
            ? {
                ...prev,
                ...res.telemetry,
              }
            : prev
        );
      })
      .catch(() => {});

    return () => {
      isCancelled = true;
      clearTimeout(timer);
    };
  }, [planet, moon, zone, stars, surfaceModel]);

  // Lazily build Goldberg hex grid ONLY when Hex Tiles overlay or 3D Tile Terrain/Horizon view is active
  const needsGoldbergGrid = showTileGrid || displayMode === 'terrain' || displayMode === 'horizon';
  useEffect(() => {
    if (!needsGoldbergGrid || !surfaceModel || goldbergGrid) return;
    const rafId = requestAnimationFrame(() => {
      try {
        const grid = getPlanetaryGoldbergGrid(surfaceModel, planet, moon);
        setGoldbergGrid(grid);
      } catch (e) {
        console.error('Failed to build optional Goldberg tile grid:', e);
      }
    });
    return () => cancelAnimationFrame(rafId);
  }, [needsGoldbergGrid, surfaceModel, goldbergGrid, planet, moon]);

  const pixelBiomeContext = useMemo<PixelBiomePlanetContext | null>(() => {
    if (!surfaceModel) return null;
    return extractPixelBiomePlanetContext(planet, surfaceModel, moon, zone, stars);
  }, [planet, surfaceModel, moon, zone, stars]);

  const pixelBiomeBuffer = useMemo(() => {
    if (!surfaceModel) return null;
    return buildPixelEncodedSurfaceBuffer(surfaceModel, { embedLsbTag: true });
  }, [surfaceModel]);

  const hostStarTeff = useMemo(() => {
    return surfaceModel?.starTeff || resolveHostStarForBody(planet, zone, stars).starTeff;
  }, [surfaceModel, planet, zone, stars]);

  const EMPTY_FLORA: PlanetaryEcosystemSummary = useMemo(
    () => ({
      hasPlantLife: false,
      isMulticellular: false,
      dominantPigment: 'None',
      dominantPigmentHex: '#64748b',
      photosynthesisType: 'None',
      biochemistrySolvent: 'None',
      structuralBase: 'None',
      canopyHeightRangeM: { min: 0, max: 0 },
      totalSpeciesCount: 0,
      diversityTier: 'Sterile',
      summaryText: 'Loading indigenous flora catalog...',
      speciesList: [],
    }),
    []
  );
  const EMPTY_FUNGI: PlanetaryFungiSummary = useMemo(
    () => ({
      hasFungi: false,
      isMulticellular: false,
      dominantTrophicType: 'None',
      dominantPolymer: 'None',
      totalSpeciesCount: 0,
      diversityTier: 'Sterile',
      summaryText: 'Loading indigenous mycota catalog...',
      speciesList: [],
    }),
    []
  );

  const [ecosystem, setEcosystem] = useState<PlanetaryEcosystemSummary>(EMPTY_FLORA);
  const [fungiEcosystem, setFungiEcosystem] = useState<PlanetaryFungiSummary>(EMPTY_FUNGI);

  // Authoritative Plant & Fungi Xenobiology synthesis via Go `/api/surface/xenobiology`
  useEffect(() => {
    if (!surfaceModel) return;
    let cancelled = false;
    const coveragePct =
      (moon ? moon.hydrosphere?.coveragePct : planet.hydrosphere?.coveragePct) ??
      (surfaceModel.hasLiquid ? 70 : 0);
    const hasLand = surfaceModel.hasLiquid
      ? coveragePct < 100 && !surfaceModel.isNoSurface
      : true;
    const surfaceTempK =
      (moon ? moon.surfaceTempK : planet.surfaceTempK) ??
      (surfaceModel.temperatureGrid ? surfaceModel.temperatureGrid[180 * 180 + 90] : undefined);

    surfaceApi
      .fetchXenobiologyCached({
        seed: surfaceModel.seed,
        hasBiosphere: surfaceModel.hasBiosphere,
        biosphereDescription: (moon ? moon.hydrosphere?.biosphere : planet.hydrosphere?.biosphere) || undefined,
        starTeff: hostStarTeff,
        gravityG: moon ? moon.gravityG : planet.gravityG,
        pressureBar: moon ? moon.pressureBar : planet.pressureBar,
        solventKey:
          surfaceModel.seaPalette?.solventKey ||
          (moon ? moon.hydrosphere?.solvent : planet.hydrosphere?.solvent) ||
          'H2O',
        hasLiquid: surfaceModel.hasLiquid,
        hasLand,
        coveragePct,
        surfaceTempK,
        planet,
        moon,
        zone,
        stars,
      })
      .then((res) => {
        if (cancelled) return;
        if (res.flora) setEcosystem(res.flora);
        if (res.fungi) setFungiEcosystem(res.fungi);
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [surfaceModel, planet, moon, zone, stars, hostStarTeff]);

  // Authoritative Go point telemetry sample when user selects a coordinate on the globe/map
  const [serverSelectedPoint, setServerSelectedPoint] = useState<SurfacePointTelemetry | null>(null);
  useEffect(() => {
    let cancelled = false;
    surfaceApi
      .sampleSurfacePoints({
        planet,
        moon,
        zone,
        stars,
        lat: selectedCoords.lat,
        lon: selectedCoords.lon,
      })
      .then((res) => {
        if (!cancelled && res.samples?.[0]) {
          setServerSelectedPoint(res.samples[0]);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [planet, moon, zone, stars, selectedCoords.lat, selectedCoords.lon]);

  const selectedTile = useMemo<GoldbergPlanetaryTile | null>(() => {
    if (!goldbergGrid) return null;
    return getGoldbergTileAtLatLon(goldbergGrid, selectedCoords.lat, selectedCoords.lon);
  }, [goldbergGrid, selectedCoords]);

  const hoveredTile = useMemo<GoldbergPlanetaryTile | null>(() => {
    if (!goldbergGrid || !hoverCoords) return null;
    return getGoldbergTileAtLatLon(goldbergGrid, hoverCoords.lat, hoverCoords.lon);
  }, [goldbergGrid, hoverCoords]);

  const activeInspectedTile = hoveredTile || selectedTile;

  // Selected telemetry point (snapped to the Goldberg tile when showTileGrid or terrain/horizon mode is active)
  const currentTelemetry = useMemo<SurfacePointTelemetry>(() => {
    if (!surfaceModel) {
      const defaultTemp = (moon ? moon.surfaceTempK : planet.surfaceTempK) ?? 288;
      return {
        lat: selectedCoords.lat,
        lon: selectedCoords.lon,
        elevationKm: 0,
        elevationMeters: 0,
        temperatureK: defaultTemp,
        temperatureC: Math.round(defaultTemp - 273.15),
        pressureBar: (moon ? moon.pressureBar : planet.pressureBar) ?? 1.0,
        biome: 'Synthesizing...',
        biomeColor: '#38bdf8',
        isOcean: false,
        featureName: 'Planetary Surface',
      };
    }
    if ((showTileGrid || displayMode === 'terrain' || displayMode === 'horizon') && activeInspectedTile) {
      const t = activeInspectedTile;
      return {
        lat: t.centerLat,
        lon: t.centerLon,
        elevationKm: t.elevationKm,
        elevationMeters: t.elevationMeters,
        temperatureK: t.temperatureK,
        temperatureC: t.temperatureC,
        pressureBar: t.pressureBar,
        biome: t.biomeName,
        biomeColor: t.biomeColor,
        isOcean: t.isOcean,
        featureName: t.featureName,
      };
    }
    const coords = hoverCoords || selectedCoords;
    const basePoint =
      !hoverCoords &&
      serverSelectedPoint &&
      Math.abs(serverSelectedPoint.lat - selectedCoords.lat) < 0.01 &&
      Math.abs(serverSelectedPoint.lon - selectedCoords.lon) < 0.01
        ? serverSelectedPoint
        : sampleSurfacePoint(surfaceModel, planet, moon, coords.lat, coords.lon);
    if (pixelBiomeBuffer && pixelBiomeContext) {
      const pixelDecoded = samplePixelBiomeAtLatLon(
        coords.lat,
        coords.lon,
        pixelBiomeBuffer,
        pixelBiomeContext,
        true
      );
      return {
        ...basePoint,
        biome: pixelDecoded.biomeName,
        biomeColor: pixelDecoded.anchorHex,
        isOcean: pixelDecoded.isOcean,
      };
    }
    return basePoint;
  }, [surfaceModel, planet, moon, hoverCoords, selectedCoords, serverSelectedPoint, showTileGrid, displayMode, activeInspectedTile, pixelBiomeBuffer, pixelBiomeContext]);

  const handleOpenSurfaceAiGen = () => {
    const isTidallyLocked = moon
      ? Boolean(moon.periodDays && moon.periodDays <= 5)
      : Boolean(planet.spinState?.toLowerCase().includes('lock') || planet.rotationHours > 1000);
    let timeOfDay = 'midday';
    if (timeOfDayDeg >= 315 || timeOfDayDeg < 45) timeOfDay = 'sunrise';
    else if (timeOfDayDeg >= 45 && timeOfDayDeg < 135) timeOfDay = 'noon';
    else if (timeOfDayDeg >= 135 && timeOfDayDeg < 225) timeOfDay = 'sunset';
    else timeOfDay = 'night';

    const planetName = moon ? `Moon ${moon.name} of ${planet.planetClass}` : planet.planetClass;

    setAiGenTarget({
      type: 'surface',
      planetName,
      planetClass: moon ? moon.moonClass : planet.planetClass,
      biomeName: showTileGrid && selectedTile ? selectedTile.biomeName : currentTelemetry.biome || 'Planetary Terrain',
      secondaryBiomeName: selectedTile?.secondaryBiomeName || undefined,
      elevationMeters: currentTelemetry.elevationMeters,
      temperatureK: currentTelemetry.temperatureK,
      pressureBar: currentTelemetry.pressureBar,
      solventKey: surfaceModel?.seaPalette?.solventKey || (moon ? moon.hydrosphere?.solvent : planet.hydrosphere?.solvent) || 'H2O',
      liquidCoveragePct: surfaceModel?.hasLiquid ? 70 : 0,
      cloudCoveragePct: Math.round((showTileGrid ? (selectedTile?.cloudCover ?? (surfaceModel?.cloudOpacity ?? 0)) : (surfaceModel?.cloudOpacity ?? 0)) * 100),
      hasBiosphere: Boolean(surfaceModel?.hasBiosphere),
      biosphereSummary: (moon ? moon.hydrosphere?.biosphere : planet.hydrosphere?.biosphere) || undefined,
      hostStarTeff,
      starColorHex: stars[0]?.colorHex || '#fff4e6',
      timeOfDay,
      isTidallyLocked,
    });
  };

  const handleOpenSpeciesAiGen = (species: SpecimenSpecies) => {
    const planetName = moon ? `Moon ${moon.name} of ${planet.planetClass}` : planet.planetClass;
    setAiGenTarget({
      type: 'species',
      species,
      planetName,
      starTeff: hostStarTeff,
      gravityG: moon ? moon.gravityG : planet.gravityG,
      pressureBar: moon ? moon.pressureBar : planet.pressureBar,
      solventKey: surfaceModel?.seaPalette?.solventKey || (moon ? moon.hydrosphere?.solvent : planet.hydrosphere?.solvent) || 'H2O',
    });
  };

  const isBlankSurfaceLayer = Boolean(
    surfaceModel?.isNoSurface &&
    (activeLayer === 'biomes' || activeLayer === 'topography' || activeLayer === 'moisture' || activeLayer === 'plates')
  );

  // Auto-spin loop for 3D Globe view
  useEffect(() => {
    if (displayMode !== 'globe' || !autoSpinGlobe || isDraggingGlobe) return;
    let rafId = 0;
    const step = () => {
      setGlobeYaw((prev) => (prev + 0.022) % (Math.PI * 2));
      rafId = requestAnimationFrame(step);
    };
    rafId = requestAnimationFrame(step);
    return () => cancelAnimationFrame(rafId);
  }, [displayMode, autoSpinGlobe, isDraggingGlobe]);

  const baseMapPixels = useMemo<Uint8ClampedArray | null>(() => {
    if (!surfaceModel) return null;
    return rasterizeEquirectangularMapPixels(
      surfaceModel,
      activeLayer,
      showCloudsOverlay,
      showTileGrid,
      isBlankSurfaceLayer,
      goldbergGrid
    );
  }, [surfaceModel, activeLayer, showCloudsOverlay, showTileGrid, isBlankSurfaceLayer, goldbergGrid]);

  useEffect(() => {
    if (displayMode !== 'map' || !baseMapPixels) return;
    const canvas = mapCanvasRef.current;
    if (!canvas) return;
    drawEquirectangularMapCanvas(canvas, baseMapPixels, {
      showGrid,
      showTileGrid,
      isBlankSurfaceLayer,
      goldbergGrid,
      selectedCoords,
      selectedTile,
      hoveredTile,
    });
  }, [
    displayMode,
    baseMapPixels,
    showGrid,
    showTileGrid,
    selectedCoords,
    selectedTile,
    hoveredTile,
    goldbergGrid,
    isBlankSurfaceLayer,
  ]);

  // Render 3D Projected Globe View (projecting the exact 360x180 surface map onto a 3D sphere + optional Goldberg hex overlay)
  useEffect(() => {
    if (displayMode !== 'globe' || !surfaceModel) return;
    const canvas = globeCanvasRef.current;
    if (!canvas) return;

    const isFast = isDraggingGlobe || autoSpinGlobe;
    canvas.width = isFast ? 320 : 420;
    canvas.height = isFast ? 250 : 330;

    const geom = renderSurfaceProjectedGlobeToCanvas(canvas, surfaceModel, planet, moon, {
      activeLayer,
      showCloudsOverlay,
      showGrid,
      rotYaw: globeYaw,
      rotPitch: globePitch,
      transparentBg: false,
      includeRings: !moon,
      selectedCoords: (showTileGrid && selectedTile)
        ? { lat: selectedTile.centerLat, lon: selectedTile.centerLon }
        : selectedCoords,
      goldbergOverlay: showTileGrid && goldbergGrid
        ? {
            texelTileId: goldbergGrid.topology.texelTileId,
            cells: goldbergGrid.topology.cells,
            selectedTileId: selectedTile?.tileId ?? -1,
            hoveredTileId: hoveredTile?.tileId ?? null,
          }
        : null,
    });
    globeGeomRef.current = geom;
  }, [
    displayMode,
    activeLayer,
    showCloudsOverlay,
    showGrid,
    showTileGrid,
    globeYaw,
    globePitch,
    isDraggingGlobe,
    autoSpinGlobe,
    surfaceModel,
    planet,
    moon,
    selectedCoords,
    selectedTile,
    hoveredTile,
    goldbergGrid,
  ]);

  // Click on 2D map to inspect and land
  const handleMapClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = mapCanvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const xDeg = ((e.clientX - rect.left) / rect.width) * 360;
    const yDeg = ((e.clientY - rect.top) / rect.height) * 180;

    const lon = Math.round(Math.max(-180, Math.min(180, xDeg - 180)));
    const lat = Math.round(Math.max(-90, Math.min(90, 90 - yDeg)));

    setSelectedCoords({ lat, lon });
  };

  // Double-click on 2D map tile to open the linked 3D Local Terrain Block
  const handleMapDoubleClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = mapCanvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const xDeg = ((e.clientX - rect.left) / rect.width) * 360;
    const yDeg = ((e.clientY - rect.top) / rect.height) * 180;

    const lon = Math.round(Math.max(-180, Math.min(180, xDeg - 180)));
    const lat = Math.round(Math.max(-90, Math.min(90, 90 - yDeg)));

    setSelectedCoords({ lat, lon });
    setDisplayMode('terrain');
  };

  const handleMapMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = mapCanvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const xDeg = ((e.clientX - rect.left) / rect.width) * 360;
    const yDeg = ((e.clientY - rect.top) / rect.height) * 180;

    const lon = Math.round(Math.max(-180, Math.min(180, xDeg - 180)));
    const lat = Math.round(Math.max(-90, Math.min(90, 90 - yDeg)));

    setHoverCoords({ lat, lon });
  };

  // Click / Hover on 3D Globe to inspect and land
  const getCoordsFromGlobeEvent = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = globeCanvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;
    const px = (e.clientX - rect.left) * scaleX;
    const py = (e.clientY - rect.top) * scaleY;
    const { cx, cy, R } = globeGeomRef.current;
    const tilt = (moon || planet).axialTiltDeg ?? 0;
    return pickLatLonFromProjectedGlobe(px, py, cx, cy, R, globeYaw, globePitch, tilt);
  };

  const handleDownloadMap = () => {
    const canvas = displayMode === 'globe' ? globeCanvasRef.current : mapCanvasRef.current;
    if (!canvas) return;
    const link = document.createElement('a');
    link.download = `${(moon?.name || planet.planetClass).toLowerCase().replace(/[^a-z0-9]/g, '_')}_${displayMode}.png`;
    link.href = canvas.toDataURL('image/png');
    link.click();
  };

  const surfaceNavigationToolbar = (
        <div className="flex flex-wrap items-center justify-between gap-3 bg-[#151d2c] p-2.5 rounded-xl border border-slate-800 shrink-0">
          <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={() => setDisplayMode('map')}
            className={`px-3 py-1.5 rounded-lg border font-bold flex items-center gap-1.5 transition cursor-pointer ${
              displayMode === 'map'
                ? 'bg-sky-950/80 border-sky-500 text-sky-200'
                : 'bg-slate-900 border-slate-700 text-slate-400 hover:text-slate-200'
            }`}
          >
            <MapIcon className="w-3.5 h-3.5" />
            Cartographic Map
          </button>

          <button
            type="button"
            onClick={() => setDisplayMode('globe')}
            className={`px-3 py-1.5 rounded-lg border font-bold flex items-center gap-1.5 transition cursor-pointer ${
              displayMode === 'globe'
                ? 'bg-indigo-950/80 border-indigo-500 text-indigo-200'
                : 'bg-slate-900 border-slate-700 text-slate-400 hover:text-slate-200'
            }`}
          >
            <Globe className="w-3.5 h-3.5" />
            3D Globe View
          </button>

          <button
            type="button"
            onClick={() => setDisplayMode('voxel')}
            className={`px-3 py-1.5 rounded-lg border font-bold flex items-center gap-1.5 transition cursor-pointer ${
              displayMode === 'voxel'
                ? 'bg-violet-950/80 border-violet-500 text-violet-200'
                : 'bg-slate-900 border-slate-700 text-slate-400 hover:text-slate-200'
            }`}
            title="Explore 3D Voxel Planet Sphere & Local Voxel Terrain Strata"
          >
            <Box className="w-3.5 h-3.5" />
            Voxel Surface
          </button>

          <button
            type="button"
            onClick={() => setDisplayMode('terrain')}
            className={`px-3 py-1.5 rounded-lg border font-bold flex items-center gap-1.5 transition cursor-pointer ${
              displayMode === 'terrain'
                ? 'bg-emerald-950/80 border-emerald-500 text-emerald-200'
                : 'bg-slate-900 border-slate-700 text-slate-400 hover:text-slate-200'
            }`}
            title="Inspect 3D Isometric Terrain Block for the selected Goldberg Tile (or double-click any tile)"
          >
            <Hexagon className="w-3.5 h-3.5" />
            3D Tile Terrain
          </button>

          <button
            type="button"
            onClick={() => setDisplayMode('horizon')}
            className={`px-3 py-1.5 rounded-lg border font-bold flex items-center gap-1.5 transition cursor-pointer ${
              displayMode === 'horizon'
                ? 'bg-amber-950/80 border-amber-500 text-amber-200'
                : 'bg-slate-900 border-slate-700 text-slate-400 hover:text-slate-200'
            }`}
            title="Explore the active Goldberg Tile in a real-time 3D First-Person Surface View (WASD + Mouse Look)"
          >
            <Eye className="w-3.5 h-3.5" />
            First-Person View
          </button>

          <button
            type="button"
            onClick={handleOpenSurfaceAiGen}
            className="px-3 py-1.5 rounded-lg border border-sky-500/60 bg-gradient-to-r from-sky-950/80 via-indigo-950/80 to-purple-950/80 text-sky-200 hover:text-white font-bold flex items-center gap-1.5 transition cursor-pointer shadow-md shadow-sky-950/40 hover:brightness-110"
            title="Generate a photorealistic landscape image of this planetary surface with Google Imagen 3"
          >
            <Sparkles className="w-3.5 h-3.5 text-amber-300 animate-pulse" />
            AI Surface Art
          </button>

          <button
            type="button"
            onClick={toggleFullscreen}
            className={`px-3 py-1.5 rounded-lg border font-bold flex items-center gap-1.5 transition cursor-pointer ${
              isFullscreen
                ? 'bg-purple-950/90 border-purple-400 text-purple-200 shadow-md shadow-purple-950/50'
                : 'bg-slate-900 border-slate-700 text-slate-300 hover:text-white hover:border-slate-500'
            }`}
            title={isFullscreen ? 'Exit Fullscreen Surface View (Esc)' : 'Enter Fullscreen Surface View'}
          >
            {isFullscreen ? (
              <Minimize2 className="w-3.5 h-3.5 text-purple-300" />
            ) : (
              <Maximize2 className="w-3.5 h-3.5 text-slate-300" />
            )}
            {isFullscreen ? 'Exit Fullscreen' : 'Fullscreen'}
          </button>
        </div>

        {displayMode === 'map' || displayMode === 'globe' ? (
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="text-[10px] text-slate-400 mr-1 flex items-center gap-1">
              <Layers className="w-3 h-3" />
              LAYER:
            </span>
            {(['satellite', 'clouds', 'biomes', 'topography', 'temperature', 'moisture', 'plates'] as MapLayer[]).map(
              (layer) => (
                <button
                  key={layer}
                  type="button"
                  onClick={() => setActiveLayer(layer)}
                  className={`px-2 py-1 rounded text-[11px] font-bold border transition capitalize cursor-pointer ${
                    activeLayer === layer
                      ? 'bg-indigo-950/80 border-indigo-400 text-indigo-200'
                      : 'bg-slate-900/80 border-slate-800 text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {layer === 'clouds' ? `Atmosphere (${Math.round((surfaceModel?.cloudOpacity ?? 0) * 100)}%)` : layer}
                </button>
              )
            )}

            {activeLayer === 'satellite' && surfaceModel && !surfaceModel.isNoSurface && surfaceModel.cloudOpacity > 0.001 && (
              <button
                type="button"
                onClick={() => setShowCloudsOverlay(!showCloudsOverlay)}
                className={`px-2 py-1 rounded text-[11px] border font-bold cursor-pointer transition ${
                  showCloudsOverlay
                    ? 'bg-sky-950/80 border-sky-500 text-sky-200'
                    : 'bg-slate-900 border-slate-800 text-slate-400'
                }`}
                title="Toggle Atmospheric & Cloud Deck Overlay on Satellite View"
              >
                Clouds: {showCloudsOverlay ? `${Math.round((surfaceModel?.cloudOpacity ?? 0) * 100)}%` : 'Off'}
              </button>
            )}

            <button
              type="button"
              onClick={() => setShowTileGrid(!showTileGrid)}
              className={`px-2 py-1 rounded text-[11px] border font-bold flex items-center gap-1 cursor-pointer transition ${
                showTileGrid
                  ? 'bg-emerald-950/80 border-emerald-500 text-emerald-300'
                  : 'bg-slate-900 border-slate-800 text-slate-400'
              }`}
              title="Toggle Goldberg Polyhedron (480 Hexagons + 12 Pentagons) Tile Grid Overlay & Per-Tile Snapping"
            >
              <Hexagon className="w-3 h-3" />
              Hex Tiles
            </button>

            <button
              type="button"
              onClick={() => setShowGrid(!showGrid)}
              className={`px-2 py-1 rounded text-[11px] border font-bold cursor-pointer transition ${
                showGrid
                  ? 'bg-cyan-950/80 border-cyan-500 text-cyan-300'
                  : 'bg-slate-900 border-slate-800 text-slate-400'
              }`}
              title="Toggle Latitude/Longitude Grid Lines"
            >
              Grid
            </button>

            <button
              type="button"
              onClick={() => setShowEcosystemPanel(prev => !prev)}
              className={`px-2 py-1 rounded text-[11px] border font-bold flex items-center gap-1.5 cursor-pointer transition ${
                showEcosystemPanel
                  ? 'bg-emerald-900 border-emerald-400 text-emerald-200 shadow-md shadow-emerald-950/40'
                  : surfaceModel?.hasBiosphere
                  ? 'bg-emerald-950/70 border-emerald-500/60 text-emerald-300 hover:bg-emerald-900/50'
                  : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-300'
              }`}
              title="Toggle Indigenous Xenoflora, Xenofungi & Ecosystem Species Catalog"
            >
              <Sprout className="w-3.5 h-3.5 text-emerald-400" />
              <span>Ecosystem</span>
              {surfaceModel?.hasBiosphere && (
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
              )}
            </button>

            <button
              type="button"
              onClick={handleDownloadMap}
              className="p-1 rounded bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-300 cursor-pointer ml-1"
              title="Download High-Res Surface Map or Globe"
            >
              <Download className="w-3.5 h-3.5" />
            </button>
          </div>
        ) : null}
      </div>
  );

  const mainDisplayArea = (
    <div className={`w-full flex flex-col items-center justify-center ${
      isFullscreen ? 'w-screen h-screen p-0 m-0 border-0 rounded-none bg-[#050811] overflow-hidden' : 'relative bg-[#0c121d] rounded-xl border border-slate-800 overflow-hidden p-2'
    }`}>
        {isSynthesizing || !surfaceModel ? (
          <div className="w-full min-h-[360px] flex flex-col items-center justify-center p-8 text-center relative overflow-hidden">
            {/* Ambient scanning background effect */}
            <div className="absolute inset-0 bg-gradient-to-b from-sky-950/20 via-transparent to-slate-950/40 pointer-events-none" />
            <div className="absolute inset-0 bg-[radial-gradient(circle_at_50%_50%,rgba(56,189,248,0.08),transparent_70%)] pointer-events-none" />

            <div className="relative z-10 flex flex-col items-center gap-3.5 max-w-md">
              <div className="relative flex items-center justify-center w-16 h-16">
                <div className="absolute inset-0 rounded-full border-2 border-sky-500/20 animate-ping" />
                <div className="absolute inset-0 rounded-full border border-sky-400/40 animate-spin [animation-duration:4s]" />
                <Globe className="w-8 h-8 text-sky-400 animate-pulse" />
              </div>

              <div>
                <div className="flex items-center justify-center gap-2">
                  <span className="w-2 h-2 rounded-full bg-sky-400 animate-ping" />
                  <h3 className="text-sm font-bold text-white tracking-wide uppercase font-mono">
                    Synthesizing Planetary Topography
                  </h3>
                </div>
                <p className="text-xs text-sky-300 font-mono mt-1">
                  {synthesisStage}
                </p>
                <p className="text-[11px] text-slate-400 font-mono mt-1">
                  Generating plate tectonics, hypsometric relief, thermal biomes & Goldberg tile mesh
                </p>
              </div>

              {/* Shimmer progress bar */}
              <div className="w-48 h-1.5 rounded-full bg-slate-900 border border-slate-800 overflow-hidden relative">
                <div className="absolute inset-0 bg-gradient-to-r from-sky-500 via-indigo-400 to-cyan-400 animate-pulse" />
              </div>
            </div>
          </div>
        ) : displayMode === 'map' ? (
          <div className={`w-full flex flex-col items-center relative ${isFullscreen ? 'flex-1 h-full min-h-0 justify-center' : ''}`}>
            <canvas
              ref={mapCanvasRef}
              onClick={handleMapClick}
              onDoubleClick={handleMapDoubleClick}
              onMouseMove={handleMapMouseMove}
              onMouseLeave={() => setHoverCoords(null)}
              className={
                isFullscreen
                  ? 'max-w-full max-h-full w-auto h-auto object-contain rounded-lg border border-slate-800 shadow-2xl cursor-crosshair'
                  : 'w-full max-w-4xl h-auto rounded-lg border border-slate-800/80 shadow-inner cursor-crosshair transition'
              }
            />
            {isBlankSurfaceLayer && (
              <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none px-4 text-center">
                <div className="bg-slate-950/85 border border-slate-700/80 rounded-xl px-4 py-3 shadow-2xl">
                  <p className="text-sky-300 font-bold text-xs tracking-wide uppercase">
                    No Solid Surface — Continuous Fluid / Gas Envelope
                  </p>
                  <p className="text-slate-400 text-[11px] mt-1">
                    {surfaceModel.isSupercritical
                      ? 'Supercritical water worlds lack a solid crust; switch to Satellite or Atmosphere (100%) to inspect the Class II water cloud deck.'
                      : `Gas and ice giants lack a solid surface; switch to Satellite or Atmosphere (100%) to inspect the ${surfaceModel.atmospherePalette.classLabel}.`}
                  </p>
                </div>
              </div>
            )}
            {!isFullscreen && (
              <div className="w-full flex justify-between items-center text-[10px] text-slate-500 px-2 mt-1 flex-wrap gap-2">
                <span>
                  Equirectangular Projection (360° × 180°) •{' '}
                  {showTileGrid && goldbergGrid
                    ? `Goldberg Grid (${goldbergGrid.tileCount} Tiles: 480 Hex, 12 Pent) • Double-click tile for 3D Terrain`
                    : surfaceModel.isNoSurface
                    ? `${surfaceModel.atmospherePalette.classLabel} (100% Cloud Envelope)`
                    : `Pixel-Encoded Biomes • Crust: ${surfaceModel.compositionPalette.compositionLabel}`}
                </span>
                <span>
                  Tilt: {surfaceModel.axialTiltDeg.toFixed(1)}° ({surfaceModel.climateRegime}) • Weather: {surfaceModel.weatherRegime}
                  {surfaceModel.hasActiveGeology ? ` • Active Geology (${surfaceModel.volcanoCount} Cones)` : ''}
                </span>
              </div>
            )}
          </div>
        ) : displayMode === 'globe' ? (
          <div className={`w-full flex flex-col items-center relative ${isFullscreen ? 'flex-1 h-full min-h-0 justify-center' : ''}`}>
            {/* Top 3D Globe Orientation & Spin Controls */}
            <div className="absolute top-3 left-3 z-10 flex items-center gap-1.5 bg-slate-950/80 backdrop-blur-xs px-2 py-1 rounded-lg border border-slate-800 text-[10px]">
              <button
                type="button"
                onClick={() => setAutoSpinGlobe((s) => !s)}
                className={`px-2 py-0.5 rounded flex items-center gap-1 cursor-pointer transition ${
                  autoSpinGlobe ? 'bg-sky-600 text-white font-bold' : 'text-slate-300 hover:text-white'
                }`}
              >
                {autoSpinGlobe ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
                Spin
              </button>
              <button
                type="button"
                onClick={() => {
                  setAutoSpinGlobe(false);
                  setGlobeYaw(-0.52);
                  setGlobePitch(-0.18);
                }}
                className="px-1.5 py-0.5 rounded text-amber-300 hover:bg-slate-800 cursor-pointer"
              >
                ☀ Dayside
              </button>
              <button
                type="button"
                onClick={() => {
                  setAutoSpinGlobe(false);
                  setGlobeYaw(0);
                  setGlobePitch(0);
                }}
                className="px-1.5 py-0.5 rounded text-sky-300 hover:bg-slate-800 cursor-pointer"
              >
                ◐ Term
              </button>
              <button
                type="button"
                onClick={() => {
                  setAutoSpinGlobe(false);
                  setGlobeYaw(2.55);
                  setGlobePitch(0.18);
                }}
                className="px-1.5 py-0.5 rounded text-indigo-300 hover:bg-slate-800 cursor-pointer"
              >
                ☾ Night
              </button>
              {(Math.abs(globeYaw) > 0.01 || Math.abs(globePitch) > 0.01) && (
                <button
                  type="button"
                  onClick={() => {
                    setAutoSpinGlobe(false);
                    setGlobeYaw(0);
                    setGlobePitch(0);
                  }}
                  className="p-0.5 rounded text-slate-400 hover:text-white cursor-pointer"
                  title="Reset 3D Globe Orientation"
                >
                  <RotateCcw className="w-3 h-3" />
                </button>
              )}
            </div>

            <canvas
              ref={globeCanvasRef}
              className={
                isFullscreen
                  ? `max-h-[88vh] max-w-[88vw] w-auto h-auto rounded-xl border border-slate-800 shadow-2xl transition ${
                      isDraggingGlobe ? 'cursor-grabbing' : 'cursor-grab'
                    }`
                  : `h-80 sm:h-96 w-auto rounded-lg border border-slate-800/80 shadow-2xl transition ${
                      isDraggingGlobe ? 'cursor-grabbing' : 'cursor-grab'
                    }`
              }
              onMouseDown={(e) => {
                if (e.button !== 0) return;
                setIsDraggingGlobe(true);
                globeDragRef.current = {
                  startX: e.clientX,
                  startY: e.clientY,
                  startYaw: globeYaw,
                  startPitch: globePitch,
                  moved: false,
                };
              }}
              onMouseMove={(e) => {
                if (isDraggingGlobe && globeDragRef.current) {
                  const dx = e.clientX - globeDragRef.current.startX;
                  const dy = e.clientY - globeDragRef.current.startY;
                  if (Math.abs(dx) > 3 || Math.abs(dy) > 3) {
                    globeDragRef.current.moved = true;
                  }
                  setGlobeYaw(globeDragRef.current.startYaw - dx * 0.014);
                  setGlobePitch(Math.max(-1.35, Math.min(1.35, globeDragRef.current.startPitch + dy * 0.013)));
                } else {
                  const coords = getCoordsFromGlobeEvent(e);
                  setHoverCoords(coords);
                }
              }}
              onMouseUp={(e) => {
                if (globeDragRef.current && !globeDragRef.current.moved) {
                  const coords = getCoordsFromGlobeEvent(e);
                  if (coords) setSelectedCoords(coords);
                }
                setIsDraggingGlobe(false);
                globeDragRef.current = null;
              }}
              onDoubleClick={(e) => {
                const coords = getCoordsFromGlobeEvent(e);
                if (coords) {
                  setSelectedCoords(coords);
                  setDisplayMode('terrain');
                }
              }}
              onMouseLeave={() => {
                setIsDraggingGlobe(false);
                globeDragRef.current = null;
                setHoverCoords(null);
              }}
            />

            {isBlankSurfaceLayer && (
              <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none px-4 text-center">
                <div className="bg-slate-950/85 border border-slate-700/80 rounded-xl px-4 py-3 shadow-2xl">
                  <p className="text-sky-300 font-bold text-xs tracking-wide uppercase">
                    No Solid Surface — Continuous Fluid / Gas Envelope
                  </p>
                  <p className="text-slate-400 text-[11px] mt-1">
                    Switch to Satellite or Atmosphere (100%) to inspect the 3D spherical cloud envelope.
                  </p>
                </div>
              </div>
            )}

            {!isFullscreen && (
              <div className="w-full flex justify-between items-center text-[10px] text-slate-500 px-2 mt-1 flex-wrap gap-2">
                <span>
                  3D Spherical Projection •{' '}
                  {showTileGrid && goldbergGrid
                    ? `Goldberg Grid (${goldbergGrid.tileCount} Tiles) • Double-click tile to open 3D Terrain`
                    : surfaceModel.isNoSurface
                    ? 'Fluid/Gas Envelope'
                    : `Pixel-Encoded Biomes • Crust: ${surfaceModel.compositionPalette.compositionLabel}`}{' '}
                  • Drag to rotate
                </span>
                <span>
                  Tilt: {surfaceModel.axialTiltDeg.toFixed(1)}° ({surfaceModel.climateRegime}) • {surfaceModel.weatherRegime} • {surfaceModel.atmospherePalette.classLabel} ({Math.round(surfaceModel.cloudOpacity * 100)}%)
                </span>
              </div>
            )}
          </div>
        ) : displayMode === 'voxel' && pixelBiomeBuffer && pixelBiomeContext ? (
          <VoxelSurfaceView
            surfaceModel={surfaceModel}
            pixelBuffer={pixelBiomeBuffer}
            planetCtx={pixelBiomeContext}
            planet={planet}
            moon={moon}
            selectedCoords={selectedCoords}
            onSelectCoords={setSelectedCoords}
            isFullscreen={isFullscreen}
            colonyDesignation={colonyDesignation}
            empireColor={empireColor}
          />
        ) : displayMode === 'terrain' && selectedTile && goldbergGrid ? (
          <LocalTileTerrainView
            surfaceModel={surfaceModel}
            goldbergGrid={goldbergGrid}
            activeTile={selectedTile}
            planet={planet}
            moon={moon}
            ecosystem={ecosystem}
            timeOfDayDeg={timeOfDayDeg}
            onChangeTimeOfDay={setTimeOfDayDeg}
            onSelectTile={(nextTile) =>
              React.startTransition(() => {
                setSelectedCoords({
                  lat: Math.round(nextTile.centerLat),
                  lon: Math.round(nextTile.centerLon),
                });
              })
            }
            onBackToGlobe={() => setDisplayMode('globe')}
            onToggleFlora={() => setShowEcosystemPanel(prev => !prev)}
            isFloraOpen={showEcosystemPanel}
            isFullscreen={isFullscreen}
            onToggleFullscreen={toggleFullscreen}
          />
        ) : displayMode === 'horizon' && selectedTile && goldbergGrid ? (
          <FirstPersonSurfaceView
            surfaceModel={surfaceModel}
            goldbergGrid={goldbergGrid}
            activeTile={selectedTile}
            planet={planet}
            moon={moon}
            timeOfDayDeg={timeOfDayDeg}
            onChangeTimeOfDay={setTimeOfDayDeg}
            onSelectTile={(nextTile) =>
              React.startTransition(() => {
                setSelectedCoords({
                  lat: Math.round(nextTile.centerLat),
                  lon: Math.round(nextTile.centerLon),
                });
              })
            }
            onSwitchToBlockView={() => setDisplayMode('terrain')}
            onToggleFlora={() => setShowEcosystemPanel(prev => !prev)}
            isFloraOpen={showEcosystemPanel}
            isFullscreen={isFullscreen}
            onToggleFullscreen={toggleFullscreen}
          />
        ) : (
          <div className="p-8 text-center text-slate-400 font-mono text-xs">
            Preparing 3D Terrain & Horizon Vista...
          </div>
        )}
      </div>
  );

  return (
    <div
      ref={surfaceContainerRef}
      className="font-mono text-xs select-none flex flex-col gap-4"
      style={{
        contentVisibility: isFullscreen ? 'visible' : 'auto',
        containIntrinsicSize: isFullscreen ? 'none' : 'auto 720px',
      }}
    >
      {isFullscreen && typeof document !== 'undefined'
        ? createPortal(
            <div className="fixed inset-0 z-[99999] w-screen h-screen bg-[#050811] overflow-hidden font-mono text-xs select-none">
              <button
                type="button"
                onClick={toggleFullscreen}
                className="fixed top-3 right-3 z-[100000] px-3 py-1.5 rounded-lg bg-slate-950/85 hover:bg-slate-900 border border-slate-700/80 text-white text-xs font-mono flex items-center gap-1.5 shadow-2xl backdrop-blur-md cursor-pointer transition opacity-80 hover:opacity-100"
                title="Exit Fullscreen (Esc)"
              >
                <Minimize2 className="w-3.5 h-3.5 text-purple-300" />
                <span>Exit Fullscreen (Esc)</span>
              </button>
              {mainDisplayArea}
            </div>,
            document.body
          )
        : null}

      {!isFullscreen && surfaceNavigationToolbar}
      {!isFullscreen && mainDisplayArea}

      {/* Interactive Surface Site Telemetry Inspector (hidden in fullscreen) */}
      {!isFullscreen && (
        <SurfaceTelemetryFooter
          currentTelemetry={currentTelemetry}
          showTileGrid={showTileGrid}
          isNoSurface={Boolean(surfaceModel?.isNoSurface)}
          isMoltenWorld={Boolean(surfaceModel?.isMoltenWorld)}
          cloudPct={Math.round(
            (showTileGrid || displayMode === 'terrain' || displayMode === 'horizon'
              ? activeInspectedTile?.cloudCover ?? (surfaceModel?.cloudOpacity ?? 0)
              : surfaceModel?.cloudOpacity ?? 0) * 100
          )}
        />
      )}

      {/* Indigenous Xenoflora, Xenofungi & Detailed Ecosystem Catalog (hidden in fullscreen) */}
      {!isFullscreen && (
        <SurfaceEcosystemPanel
          ecosystem={ecosystem}
          fungiEcosystem={fungiEcosystem}
          activeTile={selectedTile}
          isTileView={displayMode === 'terrain' || displayMode === 'horizon'}
          isOpen={showEcosystemPanel}
          onClose={() => setShowEcosystemPanel(false)}
          onGenerateAiImage={handleOpenSpeciesAiGen}
          onGenerateAiSurface={handleOpenSurfaceAiGen}
        />
      )}

      {/* Surface & Internal Geochemistry Composition Tables (hidden in fullscreen) */}
      {!isFullscreen && surfaceModel && (
        <PlanetaryChemistrySection planet={planet} moon={moon} surfaceModel={surfaceModel} />
      )}

      {/* AI Image Generation Modal (Google Imagen 3) */}
      <AiImageGenModal
        target={aiGenTarget}
        isOpen={Boolean(aiGenTarget)}
        onClose={() => setAiGenTarget(null)}
      />
    </div>
  );
};


