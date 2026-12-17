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
import {
  RealisticPlanetBody,
  RealisticPlanetaryZone
} from '../../../core/generation/realisticStarGen';
import { RealisticMoon, RealisticStarNode } from '../../../types/astrophysics';
import {
  generatePlanetarySurfaceModel,
  getCachedPlanetarySurfaceModel,
  sampleSurfacePoint,
  evaluateSurfaceMapBilinear,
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
import { formatCentideg, degToCentideg } from './voxelSurfaceGen';
import { PlanetaryChemistrySection } from './PlanetaryChemistrySection';
import { SurfaceEcosystemPanel } from './SurfaceEcosystemPanel';
import { AiImageGenModal, AiImageTarget } from '../modals/AiImageGenModal';
import { SpecimenSpecies } from '../../../core/xenobiology/botanicalArtGen';
import { generatePlantEcosystem } from '../../../core/xenobiology/floraGen';
import { generateFungiEcosystem } from '../../../core/xenobiology/fungiGen';
import { resolveHostStarForBody } from '../../../core/generation/realisticStarGen';

interface PlanetarySurfaceExplorerProps {
  planet: RealisticPlanetBody;
  moon?: RealisticMoon | null;
  zone: RealisticPlanetaryZone;
  stars: RealisticStarNode[];
}

type MapLayer = SurfaceMapLayerType;
type DisplayMode = 'map' | 'globe' | 'voxel' | 'terrain' | 'horizon';

export const PlanetarySurfaceExplorer: React.FC<PlanetarySurfaceExplorerProps> = ({
  planet,
  moon,
  zone,
  stars,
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

  // Procedural Plant Ecosystem & Xenoflora
  const ecosystem = useMemo(() => {
    if (!surfaceModel) {
      return generatePlantEcosystem({
        seed: 1,
        hasBiosphere: false,
        starTeff: hostStarTeff,
        gravityG: 1,
        pressureBar: 1,
        hasLiquid: false,
        hasLand: true,
        coveragePct: 0,
      });
    }
    const coveragePct = (moon ? moon.hydrosphere?.coveragePct : planet.hydrosphere?.coveragePct) ?? (surfaceModel.hasLiquid ? 70 : 0);
    const hasLand = surfaceModel.hasLiquid
      ? coveragePct < 100 && !surfaceModel.isNoSurface
      : true;
    const surfaceTempK = (moon ? moon.surfaceTempK : planet.surfaceTempK) ?? (surfaceModel.temperatureGrid ? surfaceModel.temperatureGrid[180 * 180 + 90] : undefined);

    return generatePlantEcosystem({
      seed: surfaceModel.seed,
      hasBiosphere: surfaceModel.hasBiosphere,
      biosphereDescription: (moon ? moon.hydrosphere?.biosphere : planet.hydrosphere?.biosphere) || undefined,
      starTeff: hostStarTeff,
      gravityG: moon ? moon.gravityG : planet.gravityG,
      pressureBar: moon ? moon.pressureBar : planet.pressureBar,
      solventKey: surfaceModel.seaPalette?.solventKey || (moon ? moon.hydrosphere?.solvent : planet.hydrosphere?.solvent) || 'H2O',
      hasLiquid: surfaceModel.hasLiquid,
      hasLand,
      coveragePct,
      biomeGrid: surfaceModel.biomeGrid,
      surfaceTempK,
    });
  }, [surfaceModel, planet, moon, hostStarTeff]);

  // Procedural Fungi & Mycota Ecosystem
  const fungiEcosystem = useMemo(() => {
    if (!surfaceModel) {
      return generateFungiEcosystem({
        seed: 1,
        hasBiosphere: false,
        starTeff: hostStarTeff,
        gravityG: 1,
        pressureBar: 1,
        hasLiquid: false,
        hasLand: true,
        coveragePct: 0,
        plantMulticellular: false,
      });
    }
    const coveragePct = (moon ? moon.hydrosphere?.coveragePct : planet.hydrosphere?.coveragePct) ?? (surfaceModel.hasLiquid ? 70 : 0);
    const hasLand = surfaceModel.hasLiquid
      ? coveragePct < 100 && !surfaceModel.isNoSurface
      : true;
    const surfaceTempK = (moon ? moon.surfaceTempK : planet.surfaceTempK) ?? (surfaceModel.temperatureGrid ? surfaceModel.temperatureGrid[180 * 180 + 90] : undefined);

    return generateFungiEcosystem({
      seed: surfaceModel.seed,
      hasBiosphere: surfaceModel.hasBiosphere,
      biosphereDescription: (moon ? moon.hydrosphere?.biosphere : planet.hydrosphere?.biosphere) || undefined,
      starTeff: hostStarTeff,
      gravityG: moon ? moon.gravityG : planet.gravityG,
      pressureBar: moon ? moon.pressureBar : planet.pressureBar,
      solventKey: surfaceModel.seaPalette?.solventKey || (moon ? moon.hydrosphere?.solvent : planet.hydrosphere?.solvent) || 'H2O',
      hasLiquid: surfaceModel.hasLiquid,
      hasLand,
      coveragePct,
      biomeGrid: surfaceModel.biomeGrid,
      surfaceTempK,
      plantMulticellular: ecosystem.isMulticellular,
    });
  }, [surfaceModel, planet, moon, hostStarTeff, ecosystem.isMulticellular]);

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
    const basePoint = sampleSurfacePoint(surfaceModel, planet, moon, coords.lat, coords.lon);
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
  }, [surfaceModel, planet, moon, hoverCoords, selectedCoords, showTileGrid, displayMode, activeInspectedTile, pixelBiomeBuffer, pixelBiomeContext]);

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

  // Pre-compute and cache the 720x360 base map (+ optional Goldberg borders if toggled on) so mouse hover is < 1ms
  const baseMapPixels = useMemo<Uint8ClampedArray | null>(() => {
    if (!surfaceModel) return null;
    const width = 720;
    const height = 360;
    const buf = new Uint8ClampedArray(width * height * 4);
    const topo = showTileGrid && goldbergGrid ? goldbergGrid.topology : null;

    for (let y = 0; y < height; y++) {
      const mapY = (y / height) * 180;
      for (let x = 0; x < width; x++) {
        const mapX = (x / width) * 360;
        const pIdx = (y * width + x) * 4;
        const texel = evaluateSurfaceMapBilinear(surfaceModel, mapX, mapY, activeLayer, showCloudsOverlay, true);
        let r = texel.r;
        let g = texel.g;
        let b = texel.b;

        if (topo && !isBlankSurfaceLayer) {
          const hIdx = y * width + x;
          if (topo.hiResIsBorder[hIdx] === 1) {
            const tId = topo.hiResTileId[hIdx];
            const isPent = topo.cells[tId].isPentagon;
            const alpha = isPent ? 0.42 : 0.26;
            r = Math.round(r * (1 - alpha) + (isPent ? 251 : 226) * alpha);
            g = Math.round(g * (1 - alpha) + (isPent ? 191 : 232) * alpha);
            b = Math.round(b * (1 - alpha) + (isPent ? 36 : 240) * alpha);
          }
        }

        buf[pIdx] = r;
        buf[pIdx + 1] = g;
        buf[pIdx + 2] = b;
        buf[pIdx + 3] = 255;
      }
    }
    return buf;
  }, [surfaceModel, activeLayer, showCloudsOverlay, showTileGrid, isBlankSurfaceLayer, goldbergGrid]);

  // Render 2D Cartographic Surface Map (fast memcpy from cached baseMapPixels + optional tile highlight)
  useEffect(() => {
    if (displayMode !== 'map' || !baseMapPixels) return;
    const canvas = mapCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const width = 720;
    const height = 360;
    if (canvas.width !== width) canvas.width = width;
    if (canvas.height !== height) canvas.height = height;

    const imgData = ctx.createImageData(width, height);
    const data = imgData.data;
    data.set(baseMapPixels);

    if (showTileGrid && goldbergGrid && !isBlankSurfaceLayer && selectedTile) {
      const topo = goldbergGrid.topology;
      const selTileId = selectedTile.tileId;
      const hovTileId = hoveredTile?.tileId ?? -1;

      for (let y = 0; y < height; y++) {
        const yDown = Math.min(height - 1, y + 1);
        const rowOff = y * width;
        const downOff = yDown * width;
        for (let x = 0; x < width; x++) {
          const hIdx = rowOff + x;
          const tId = topo.hiResTileId[hIdx];
          const isBorder = topo.hiResIsBorder[hIdx] === 1;

          if (!isBorder && tId !== selTileId && tId !== hovTileId) continue;

          const pIdx = hIdx * 4;
          const r = data[pIdx];
          const g = data[pIdx + 1];
          const b = data[pIdx + 2];

          if (isBorder) {
            const xRight = (x + 1) % width;
            const tRight = topo.hiResTileId[rowOff + xRight];
            const tDown = topo.hiResTileId[downOff + x];
            if (tId === selTileId || tRight === selTileId || tDown === selTileId) {
              data[pIdx] = Math.round(r * 0.15 + 56 * 0.85);
              data[pIdx + 1] = Math.round(g * 0.15 + 189 * 0.85);
              data[pIdx + 2] = Math.round(b * 0.15 + 248 * 0.85);
            } else if (hovTileId >= 0 && (tId === hovTileId || tRight === hovTileId || tDown === hovTileId)) {
              data[pIdx] = Math.round(r * 0.2 + 250 * 0.8);
              data[pIdx + 1] = Math.round(g * 0.2 + 204 * 0.8);
              data[pIdx + 2] = Math.round(b * 0.2 + 21 * 0.8);
            }
          } else if (tId === selTileId) {
            data[pIdx] = Math.round(r * 0.85 + 56 * 0.15);
            data[pIdx + 1] = Math.round(g * 0.85 + 189 * 0.15);
            data[pIdx + 2] = Math.round(b * 0.85 + 248 * 0.15);
          } else if (tId === hovTileId) {
            data[pIdx] = Math.round(r * 0.9 + 250 * 0.1);
            data[pIdx + 1] = Math.round(g * 0.9 + 204 * 0.1);
            data[pIdx + 2] = Math.round(b * 0.9 + 21 * 0.1);
          }
        }
      }
    }

    ctx.putImageData(imgData, 0, 0);

    // Overlay Coordinate Grid & Equator if enabled
    if (showGrid) {
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.15)';
      ctx.lineWidth = 1;

      for (let lat = -60; lat <= 60; lat += 30) {
        const y = ((90 - lat) / 180) * height;
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(width, y);
        ctx.stroke();
      }

      for (let lon = -120; lon <= 120; lon += 60) {
        const x = ((lon + 180) / 360) * width;
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, height);
        ctx.stroke();
      }

      ctx.strokeStyle = 'rgba(56, 189, 248, 0.4)';
      ctx.beginPath();
      ctx.moveTo(0, height * 0.5);
      ctx.lineTo(width, height * 0.5);
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(width * 0.5, 0);
      ctx.lineTo(width * 0.5, height);
      ctx.stroke();
    }

    // Draw Landing Site / Selected Tile Center Marker
    const markerLon = (showTileGrid && selectedTile) ? selectedTile.centerLon : selectedCoords.lon;
    const markerLat = (showTileGrid && selectedTile) ? selectedTile.centerLat : selectedCoords.lat;
    const markerX = ((markerLon + 180) / 360) * width;
    const markerY = ((90 - markerLat) / 180) * height;

    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.arc(markerX, markerY, 7, 0, Math.PI * 2);
    ctx.stroke();

    ctx.fillStyle = '#38bdf8';
    ctx.beginPath();
    ctx.arc(markerX, markerY, 2.5, 0, Math.PI * 2);
    ctx.fill();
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
                  Weather: {surfaceModel.weatherRegime}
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
                  {surfaceModel.weatherRegime} • {surfaceModel.atmospherePalette.classLabel} ({Math.round(surfaceModel.cloudOpacity * 100)}%)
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
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-2.5 bg-[#151d2c] p-3 rounded-xl border border-slate-800">
          <div>
            <span className="text-sky-400 font-bold block text-[10px]">
              LAT / LONG
            </span>
            <b className="text-sky-200 font-mono text-sm">
              {currentTelemetry.lat >= 0
                ? `${formatCentideg(degToCentideg(currentTelemetry.lat))}N`
                : `${formatCentideg(degToCentideg(Math.abs(currentTelemetry.lat)))}S`}
              ,{' '}
              {currentTelemetry.lon >= 0
                ? `${formatCentideg(degToCentideg(currentTelemetry.lon))}E`
                : `${formatCentideg(degToCentideg(Math.abs(currentTelemetry.lon)))}W`}
            </b>
          </div>

          <div>
            <span className="text-emerald-400 font-bold block text-[10px]">
              {showTileGrid ? 'BIOME (HEX TILE)' : 'BIOME (PIXEL)'}
            </span>
            <div className="flex items-center gap-1.5 mt-0.5">
              <span
                className="w-2.5 h-2.5 rounded-sm shrink-0 border border-white/20"
                style={{ backgroundColor: currentTelemetry.biomeColor }}
              />
              <b className="text-emerald-200 text-xs leading-tight truncate" title={currentTelemetry.biome}>
                {currentTelemetry.biome}
              </b>
            </div>
          </div>

          <div>
            <span className="text-slate-400 block text-[10px]">AVERAGE ELEVATION</span>
            <b
              className={
                surfaceModel?.isNoSurface
                  ? 'text-slate-400'
                  : currentTelemetry.isOcean
                  ? surfaceModel?.isMoltenWorld
                    ? 'text-amber-400'
                    : 'text-sky-300'
                  : 'text-amber-200'
              }
            >
              {surfaceModel?.isNoSurface
                ? 'No Solid Surface'
                : currentTelemetry.elevationMeters > 0
                ? `+${currentTelemetry.elevationMeters.toLocaleString()} m`
                : `${currentTelemetry.elevationMeters.toLocaleString()} m`}
            </b>
            <span className="text-[9px] text-slate-400 block">
              {surfaceModel?.isNoSurface
                ? '100% Cloud Envelope'
                : currentTelemetry.isOcean
                ? surfaceModel?.isMoltenWorld
                  ? 'Magma Depth'
                  : 'Abyssal Depth'
                : `${currentTelemetry.elevationKm} km alt`}
            </span>
          </div>

          <div>
            <span className="text-slate-400 block text-[10px]">TEMPERATURE</span>
            <b className={currentTelemetry.temperatureC > 0 ? 'text-amber-300' : 'text-cyan-300'}>
              {currentTelemetry.temperatureK} K ({currentTelemetry.temperatureC}°C)
            </b>
          </div>

          <div>
            <span className="text-slate-400 block text-[10px]">PRESSURE</span>
            <b className="text-white">
              {surfaceModel?.isNoSurface
                ? 'Opaque Deck'
                : currentTelemetry.pressureBar > 0
                ? `${currentTelemetry.pressureBar} bar`
                : '0 bar (Vacuum)'}
            </b>
          </div>

          <div>
            <span className="text-slate-400 block text-[10px]">CLOUD COVERAGE</span>
            <b className="text-sky-200">
              {surfaceModel?.isNoSurface
                ? '100%'
                : currentTelemetry.pressureBar > 0
                ? `${Math.round(
                    (showTileGrid || displayMode === 'terrain' || displayMode === 'horizon'
                      ? activeInspectedTile?.cloudCover ?? (surfaceModel?.cloudOpacity ?? 0)
                      : surfaceModel?.cloudOpacity ?? 0) * 100
                  )}%`
                : '0%'}
            </b>
          </div>
        </div>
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


