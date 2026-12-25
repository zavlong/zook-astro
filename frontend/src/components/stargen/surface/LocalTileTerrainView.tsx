import React, { useEffect, useRef, useState, useMemo } from 'react';
import {
  RotateCcw,
  Compass,
  Layers,
  ArrowLeft,
  Cloud,
  Sprout,
  Maximize2,
} from 'lucide-react';
import { RealisticPlanetBody } from '../../../core/data/starSystemData';
import { RealisticMoon } from '../../../types/astrophysics';
import { PlanetarySurfaceModel } from './surfaceGenMath';
import { GoldbergPlanetaryTile, PlanetaryGoldbergGrid } from './goldbergTileGrid';
import { onBiomeTexturesLoaded } from '../../../core/textures/biomeTextureAtlas';
import { generateTileTrees } from './proceduralTrees';
import { PlanetaryEcosystemSummary } from '../../../core/data/botanicalSpecimenData';
import {
  compassLabelFromAzimuth,
  tileMeshCache,
  type TileMeshData,
} from './generation/tileTerrainTypes';
import { buildTileTerrainGeometry } from './generation/tileTerrainHeightGen';
import { buildTileTerrainTextures } from './generation/tileTerrainTextureGen';
import { buildTileCloudPuffs } from './generation/tileTerrainCloudGen';
import { renderTileTerrainFrame } from './rendering/tileTerrainCanvasRenderer';
import { Badge, Button, Slider } from '../../ui';

interface LocalTileTerrainViewProps {
  surfaceModel: PlanetarySurfaceModel;
  goldbergGrid: PlanetaryGoldbergGrid;
  activeTile: GoldbergPlanetaryTile;
  planet: RealisticPlanetBody;
  moon?: RealisticMoon | null;
  ecosystem?: PlanetaryEcosystemSummary;
  timeOfDayDeg: number;
  onChangeTimeOfDay: (deg: number) => void;
  onSelectTile: (tile: GoldbergPlanetaryTile) => void;
  onBackToGlobe: () => void;
  onToggleFlora?: () => void;
  isFloraOpen?: boolean;
  isFullscreen?: boolean;
  onToggleFullscreen?: () => void;
}

export const LocalTileTerrainView: React.FC<LocalTileTerrainViewProps> = ({
  surfaceModel,
  goldbergGrid,
  activeTile,
  planet,
  moon,
  ecosystem,
  timeOfDayDeg,
  onChangeTimeOfDay,
  onSelectTile,
  onBackToGlobe,
  onToggleFlora,
  isFloraOpen,
  isFullscreen,
  onToggleFullscreen,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const offscreenCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const zBufferRef = useRef<Float32Array | null>(null);
  const colorBufferRef = useRef<Uint32Array | null>(null);
  const imageDataRef = useRef<ImageData | null>(null);

  const [rotYaw, setRotYaw] = useState<number>(0.62);
  const [rotPitch, setRotPitch] = useState<number>(0.54);
  const [zoom, setZoom] = useState<number>(1.28);
  const verticalExag = 0.6;
  const [showGeologyPanel, setShowGeologyPanel] = useState<boolean>(false);
  const [showClouds3D, setShowClouds3D] = useState<boolean>(true);
  const [isDragging, setIsDragging] = useState<boolean>(false);
  const [textureVersion, setTextureVersion] = useState<number>(0);

  useEffect(() => {
    const unsub = onBiomeTexturesLoaded(() => setTextureVersion((v) => v + 1));
    return () => {
      unsub();
    };
  }, []);

  const dragRafRef = useRef<number | null>(null);
  const dragRef = useRef<{
    startX: number;
    startY: number;
    startYaw: number;
    startPitch: number;
  } | null>(null);

  const activeBody = moon || planet;
  const pBarAtmo = surfaceModel.isNoSurface ? 100 : (activeBody.pressureBar ?? 0);
  const hasAtmosphere = surfaceModel.isNoSurface || pBarAtmo >= 0.002;

  const neighborTiles = useMemo(() => {
    return activeTile.neighbors.map((nId, idx) => ({
      tile: goldbergGrid.tiles[nId],
      azimuthDeg: activeTile.neighborAzimuthDeg[idx] ?? idx * 60,
      compass: compassLabelFromAzimuth(activeTile.neighborAzimuthDeg[idx] ?? idx * 60),
    }));
  }, [activeTile, goldbergGrid]);

  const meshData = useMemo<TileMeshData>(() => {
    const cacheKey = `${surfaceModel.seed}_${activeTile.tileId}_${activeTile.biomeId}_${activeTile.secondaryBiomeId}_${activeTile.craterIntensity}_${surfaceModel.hasLiquid}_${pBarAtmo}`;
    const cached = tileMeshCache.get(cacheKey);
    if (cached) return cached;

    const geom = buildTileTerrainGeometry({
      surfaceModel,
      activeTile,
      neighborTiles,
      pBarAtmo,
      hasAtmosphere,
    });
    const tex = buildTileTerrainTextures({
      surfaceModel,
      activeTile,
      pBarAtmo,
      geom,
    });
    const cloudPuffs = buildTileCloudPuffs({
      surfaceModel,
      activeTile,
      neighborEntries: geom.neighborEntries,
      tileSeed: geom.tileSeed,
      effCloudCover: geom.effCloudCover,
      sampleCloudDensityAt: geom.sampleCloudDensityAt,
    });
    const trees = generateTileTrees({
      tile: activeTile,
      surfaceModel,
      ecosystem,
      tileSeed: geom.tileSeed,
      sampleHeight: (px, pz) => geom.sampleHeightOnly(px, pz),
      sides: geom.sides,
      corners: geom.corners,
    });

    const result: TileMeshData = {
      sides: geom.sides,
      corners: geom.corners,
      vertices: geom.vertices,
      triangles: geom.triangles,
      perimeterIndices: geom.perimeterIndices,
      cloudPuffs,
      effCloudCover: geom.effCloudCover,
      ...tex,
      tileSeed: geom.tileSeed,
      trees,
    };

    if (tileMeshCache.size >= 16) {
      const oldestKey = tileMeshCache.keys().next().value;
      if (oldestKey) tileMeshCache.delete(oldestKey);
    }
    tileMeshCache.set(cacheKey, result);
    return result;
  }, [surfaceModel, activeTile, neighborTiles, pBarAtmo, hasAtmosphere, textureVersion, ecosystem]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const W = isFullscreen ? Math.min(1920, window.innerWidth || 1200) : 900;
    const H = isFullscreen ? Math.min(1080, window.innerHeight || 800) : 550;
    if (canvas.width !== W || canvas.height !== H) {
      canvas.width = W;
      canvas.height = H;
    }

    if (!offscreenCanvasRef.current) {
      offscreenCanvasRef.current = document.createElement('canvas');
    }
    const offCanvas = offscreenCanvasRef.current;
    if (offCanvas.width !== W || offCanvas.height !== H) {
      offCanvas.width = W;
      offCanvas.height = H;
      zBufferRef.current = new Float32Array(W * H);
      imageDataRef.current = new ImageData(W, H);
      colorBufferRef.current = new Uint32Array(imageDataRef.current.data.buffer);
    }

    renderTileTerrainFrame({
      canvas,
      ctx,
      offCanvas,
      zBuffer: zBufferRef.current!,
      colorBuffer: colorBufferRef.current!,
      imgData: imageDataRef.current!,
      W,
      H,
      meshData,
      surfaceModel,
      activeTile,
      neighborTiles,
      rotYaw,
      rotPitch,
      zoom,
      verticalExag,
      showClouds3D,
      timeOfDayDeg,
      hasAtmosphere,
      pBarAtmo,
      isFullscreen: Boolean(isFullscreen),
    });
  }, [
    meshData,
    rotYaw,
    rotPitch,
    zoom,
    verticalExag,
    showClouds3D,
    timeOfDayDeg,
    surfaceModel,
    neighborTiles,
    hasAtmosphere,
    pBarAtmo,
    activeTile,
    isFullscreen,
  ]);

  return (
    <div className={isFullscreen ? 'w-full h-full p-0 m-0' : 'w-full flex flex-col gap-3'}>
      {!isFullscreen && (
        <div className="flex flex-wrap items-center justify-between gap-2 bg-surface-1 px-3 py-2 rounded-md border border-line">
          <div className="flex items-center gap-2.5 flex-wrap">
            <Button variant="secondary" size="xs" icon={<ArrowLeft />} onClick={onBackToGlobe}>
              Planetary Grid
            </Button>
            <div className="flex items-center gap-2 flex-wrap text-xs">
              <span className="inline-flex items-center -space-x-1">
                <span className="size-3 rounded-full border border-line-strong" style={{ backgroundColor: activeTile.biomeColor }} />
                {activeTile.secondaryBiomeColor && (
                  <span className="size-3 rounded-full border border-line-strong" style={{ backgroundColor: activeTile.secondaryBiomeColor }} />
                )}
              </span>
              <span className="text-ink font-semibold">{moon?.name || planet.planetClass}</span>
              <span className="text-ink-2">• {activeTile.biomeName}</span>
              <Badge tone="signal" variant="soft">
                {activeTile.centerLat >= 0 ? `${activeTile.centerLat}°N` : `${Math.abs(activeTile.centerLat)}°S`},{' '}
                {activeTile.centerLon >= 0 ? `${activeTile.centerLon}°E` : `${Math.abs(activeTile.centerLon)}°W`}
              </Badge>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <div className="w-28">
              <Slider label="Zoom" min={0.75} max={2.4} step={0.05} value={zoom} unit="×" format={(v) => v.toFixed(1)} onChange={setZoom} />
            </div>
            <div className="w-28">
              <Slider label="Sun" min={-60} max={180} step={5} value={timeOfDayDeg} unit="°" onChange={onChangeTimeOfDay} />
            </div>

            {hasAtmosphere && (
              <Button variant="ghost" size="xs" aria-pressed={showClouds3D} icon={<Cloud />} onClick={() => setShowClouds3D((v) => !v)}>
                Clouds
              </Button>
            )}
            <Button variant="ghost" size="xs" aria-pressed={showGeologyPanel} icon={<Layers />} onClick={() => setShowGeologyPanel((v) => !v)}>
              Geology
            </Button>
            {onToggleFlora && (
              <Button variant="ghost" size="xs" aria-pressed={isFloraOpen} icon={<Sprout />} onClick={onToggleFlora}>
                Flora
              </Button>
            )}
            <Button variant="ghost" size="xs" icon={<RotateCcw />} onClick={() => { setRotYaw(0.62); setRotPitch(0.54); setZoom(1.28); }}>
              Reset
            </Button>
            {onToggleFullscreen && (
              <Button variant="ghost" size="xs" icon={<Maximize2 />} onClick={onToggleFullscreen}>
                Fullscreen
              </Button>
            )}
          </div>
        </div>
      )}

      {showGeologyPanel && !isFullscreen && (
        <div className="bg-surface-1 border border-line rounded-md p-3 text-xs text-ink-2 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div>
            <div className="zk-label mb-0.5">Crust &amp; Bedrock</div>
            <div className="text-ink font-medium">{surfaceModel.compositionPalette.compositionLabel}</div>
            <div className="text-[11px] text-ink-3 mt-0.5">{activeTile.featureName}</div>
          </div>
          <div>
            <div className="zk-label mb-0.5">Elevation &amp; Relief</div>
            <div className="text-ink font-mono zk-num">
              {activeTile.elevationKm >= 0 ? `+${activeTile.elevationKm.toFixed(1)} km` : `${activeTile.elevationKm.toFixed(1)} km`}
            </div>
            <div className="text-[11px] text-ink-3 font-mono zk-num">
              Range: {surfaceModel.minElevationKm.toFixed(1)} to +{surfaceModel.maxElevationKm.toFixed(1)} km
            </div>
          </div>
          <div>
            <div className="zk-label mb-0.5">Tectonic &amp; Impact Drivers</div>
            <div>Crater Preservation: <span className="font-mono text-ink zk-num">{Math.round(activeTile.craterIntensity * 100)}%</span></div>
            <div>Volcanic / Tectonic: <span className="font-mono text-ink zk-num">{Math.round(Math.max(activeTile.volcanoIntensity, activeTile.fractureIntensity) * 100)}%</span></div>
          </div>
          <div>
            <div className="zk-label mb-0.5">Solvent &amp; Biosphere</div>
            <div>Liquid: <span className="text-ink font-medium">{surfaceModel.hasLiquid ? surfaceModel.seaPalette.displayName : 'None'}</span></div>
            {surfaceModel.floraPalette.hasAnyLife && (
              <div className="text-[11px] text-ok">Pigment: {surfaceModel.floraPalette.pigmentName}</div>
            )}
          </div>
        </div>
      )}

      <div className={isFullscreen ? 'w-full h-full relative p-0 m-0' : 'grid gap-3 grid-cols-1 lg:grid-cols-4'}>
        <div
          className={`${
            isFullscreen
              ? 'w-full h-full relative overflow-hidden bg-canvas flex items-center justify-center p-0 m-0 border-0 rounded-none'
              : 'lg:col-span-3 relative rounded-md overflow-hidden border border-line bg-canvas'
          } select-none ${isDragging ? 'cursor-grabbing' : 'cursor-grab'}`}
          onMouseDown={(e) => {
            setIsDragging(true);
            dragRef.current = { startX: e.clientX, startY: e.clientY, startYaw: rotYaw, startPitch: rotPitch };
          }}
          onMouseMove={(e) => {
            if (!isDragging || !dragRef.current) return;
            const dx = e.clientX - dragRef.current.startX;
            const dy = e.clientY - dragRef.current.startY;
            if (dragRafRef.current !== null) cancelAnimationFrame(dragRafRef.current);
            dragRafRef.current = requestAnimationFrame(() => {
              if (!dragRef.current) return;
              setRotYaw(dragRef.current.startYaw - dx * 0.0085);
              setRotPitch(Math.max(0.18, Math.min(1.28, dragRef.current.startPitch + dy * 0.0065)));
              dragRafRef.current = null;
            });
          }}
          onMouseUp={() => {
            if (dragRafRef.current !== null) { cancelAnimationFrame(dragRafRef.current); dragRafRef.current = null; }
            setIsDragging(false);
            dragRef.current = null;
          }}
          onMouseLeave={() => {
            if (dragRafRef.current !== null) { cancelAnimationFrame(dragRafRef.current); dragRafRef.current = null; }
            setIsDragging(false);
            dragRef.current = null;
          }}
          onWheel={(e) => {
            e.preventDefault();
            setZoom((z) => Math.max(0.75, Math.min(2.4, +(z - e.deltaY * 0.0012).toFixed(2))));
          }}
        >
          <canvas
            ref={canvasRef}
            className={isFullscreen ? 'w-full h-full max-w-full max-h-full object-cover block' : 'w-full h-[380px] sm:h-[440px] block object-cover'}
          />
        </div>

        {!isFullscreen && (
          <div className="bg-surface-1 rounded-md border border-line p-3 flex flex-col justify-between gap-3">
            <div>
              <div className="zk-label flex items-center gap-1.5 mb-2.5 text-ink-2">
                <Compass className="size-3.5 text-accent" />
                Adjacent Tiles
              </div>
              <div className="flex flex-col gap-1.5">
                {neighborTiles.map((nb) => (
                  <button
                    key={nb.tile.tileId}
                    type="button"
                    onClick={() => React.startTransition(() => onSelectTile(nb.tile))}
                    className="w-full text-left px-2.5 py-1.5 rounded-sm bg-surface-2 hover:bg-surface-3 border border-line transition flex items-center justify-between cursor-pointer"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="text-[10px] font-mono font-semibold px-1.5 py-0.5 rounded-xs bg-surface-1 text-signal border border-line w-7 text-center shrink-0">
                        {nb.compass}
                      </span>
                      <span className="inline-flex items-center -space-x-1 shrink-0">
                        <span className="size-2.5 rounded-full border border-line-strong" style={{ backgroundColor: nb.tile.biomeColor }} />
                        {nb.tile.secondaryBiomeColor && (
                          <span className="size-2.5 rounded-full border border-line-strong" style={{ backgroundColor: nb.tile.secondaryBiomeColor }} />
                        )}
                      </span>
                      <span className="text-xs text-ink truncate font-medium">{nb.tile.biomeName}</span>
                    </div>
                    <span className="text-[10px] font-mono text-ink-3 shrink-0 zk-num">
                      {nb.tile.elevationKm >= 0 ? `+${nb.tile.elevationKm.toFixed(1)}k` : `${nb.tile.elevationKm.toFixed(1)}k`}
                    </span>
                  </button>
                ))}
              </div>
            </div>

            <div className="pt-2 border-t border-line text-[10px] text-ink-3 flex flex-col gap-1 font-mono zk-num">
              <div className="flex justify-between"><span>Tile ID</span><span className="text-ink">#{activeTile.tileId}</span></div>
              <div className="flex justify-between"><span>Crater Density</span><span className="text-ink">{Math.round(activeTile.craterIntensity * 100)}%</span></div>
              <div className="flex justify-between"><span>Relief Span</span><span className="text-ink">{(activeTile.reliefSpanKm ?? 1).toFixed(1)} km</span></div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
