import React, { useEffect, useMemo, useState } from 'react';
import {
  RotateCcw,
  Compass,
  Sun,
  Layers,
  ArrowLeft,
  Cloud,
  ZoomIn,
  Sprout,
  Maximize2,
} from 'lucide-react';
import { RealisticPlanetBody } from '../../../core/generation/realisticStarGen';
import { RealisticMoon } from '../../../types/astrophysics';
import type { PlanetarySurfaceModel } from './surfaceGenMath';
import { GoldbergPlanetaryTile, PlanetaryGoldbergGrid } from './goldbergTileGrid';
import { onBiomeTexturesLoaded } from '../../../core/textures/biomeTextureAtlas';
import type { PlanetaryEcosystemSummary } from '../../../core/xenobiology/floraGen';
import {
  clearTileTerrainCache,
  compassLabelFromAzimuth,
  generateTileTerrainData,
} from './generation/tileTerrainGen';
import { TileTerrainScene3D } from './rendering/TileTerrainScene3D';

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
  const [zoom, setZoom] = useState<number>(1.28);
  const [resetNonce, setResetNonce] = useState<number>(0);
  const [showGeologyPanel, setShowGeologyPanel] = useState<boolean>(false);
  const [showClouds3D, setShowClouds3D] = useState<boolean>(true);
  const [textureVersion, setTextureVersion] = useState<number>(0);

  useEffect(() => {
    return onBiomeTexturesLoaded(() => {
      clearTileTerrainCache();
      setTextureVersion((v) => v + 1);
    });
  }, []);

  const activeBody = moon || planet;
  const pBarAtmo = surfaceModel.isNoSurface ? 100 : (activeBody.pressureBar ?? 0);
  const hasAtmosphere = surfaceModel.isNoSurface || pBarAtmo >= 0.002;

  const neighborTiles = useMemo(
    () =>
      activeTile.neighbors.map((nId, idx) => ({
        tile: goldbergGrid.tiles[nId],
        azimuthDeg: activeTile.neighborAzimuthDeg[idx] ?? idx * 60,
        compass: compassLabelFromAzimuth(activeTile.neighborAzimuthDeg[idx] ?? idx * 60),
      })),
    [activeTile, goldbergGrid]
  );

  const meshData = useMemo(
    () =>
      generateTileTerrainData({
        surfaceModel,
        activeTile,
        neighborTiles,
        pBarAtmo,
        hasAtmosphere,
        textureVersion,
        ecosystem,
      }),
    [surfaceModel, activeTile, neighborTiles, pBarAtmo, hasAtmosphere, textureVersion, ecosystem]
  );

  return (
    <div className={isFullscreen ? 'w-full h-full p-0 m-0' : 'w-full flex flex-col gap-3'}>
      {!isFullscreen && (
        <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-950/90 px-3 py-2 rounded-lg border border-slate-800">
          <div className="flex items-center gap-2.5 flex-wrap">
            <button
              type="button"
              onClick={onBackToGlobe}
              className="px-2.5 py-1 rounded-md bg-slate-900 hover:bg-slate-800 border border-slate-700 text-sky-300 font-bold flex items-center gap-1.5 cursor-pointer transition text-[11px]"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Back to Planetary Grid
            </button>

            <div className="flex items-center gap-2 flex-wrap">
              <span className="inline-flex items-center -space-x-1">
                <span
                  className="w-3 h-3 rounded-full border border-white/30"
                  style={{ backgroundColor: activeTile.biomeColor }}
                />
                {activeTile.secondaryBiomeColor && (
                  <span
                    className="w-3 h-3 rounded-full border border-white/40"
                    style={{ backgroundColor: activeTile.secondaryBiomeColor }}
                  />
                )}
              </span>
              <span className="text-white font-bold text-xs">
                {moon?.name || planet.planetClass}
              </span>
              <span className="text-slate-200 font-semibold text-xs">
                • {activeTile.biomeName}
              </span>
              <span className="px-2 py-0.5 rounded-md bg-sky-950/90 border border-sky-500/60 text-sky-200 font-mono font-bold text-xs tracking-wide shadow-sm">
                {activeTile.centerLat >= 0 ? `${activeTile.centerLat}°N` : `${Math.abs(activeTile.centerLat)}°S`},{' '}
                {activeTile.centerLon >= 0 ? `${activeTile.centerLon}°E` : `${Math.abs(activeTile.centerLon)}°W`}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <div className="flex items-center gap-1">
              <ZoomIn className="w-3.5 h-3.5 text-sky-400" />
              <span className="text-[10px] text-slate-400">ZOOM:</span>
              <input
                type="range"
                min="0.75"
                max="2.4"
                step="0.05"
                value={zoom}
                onChange={(e) => setZoom(+e.target.value)}
                className="w-16 accent-sky-400 cursor-pointer"
              />
              <span className="text-[10px] text-sky-300 w-7 font-bold">{zoom.toFixed(1)}×</span>
            </div>

            <div className="flex items-center gap-1">
              <Sun className="w-3.5 h-3.5 text-amber-400" />
              <span className="text-[10px] text-slate-400">SUN:</span>
              <input
                type="range"
                min="-60"
                max="180"
                step="5"
                value={timeOfDayDeg}
                onChange={(e) => onChangeTimeOfDay(+e.target.value)}
                className="w-16 accent-amber-400 cursor-pointer"
              />
            </div>

            {hasAtmosphere && (
              <button
                type="button"
                onClick={() => setShowClouds3D((v) => !v)}
                className={`px-2 py-0.5 rounded border text-[10px] font-bold flex items-center gap-1 cursor-pointer transition ${
                  showClouds3D
                    ? 'bg-sky-900/60 border-sky-500/70 text-sky-200'
                    : 'bg-slate-900 border-slate-700 text-slate-400'
                }`}
                title="Toggle 3D floating clouds & ground cloud shadows"
              >
                <Cloud className="w-3 h-3" />
                Clouds
              </button>
            )}

            <button
              type="button"
              onClick={() => setShowGeologyPanel((v) => !v)}
              className={`px-2 py-0.5 rounded border text-[10px] font-bold flex items-center gap-1 cursor-pointer transition ${
                showGeologyPanel
                  ? 'bg-amber-900/60 border-amber-500/70 text-amber-200'
                  : 'bg-slate-900 border-slate-700 text-slate-300 hover:text-white'
              }`}
              title="Toggle Local Geology & Crust Composition Panel"
            >
              <Layers className="w-3 h-3" />
              Local Geology
            </button>

            {onToggleFlora && (
              <button
                type="button"
                onClick={onToggleFlora}
                className={`px-2 py-0.5 rounded border text-[10px] font-bold flex items-center gap-1 cursor-pointer transition ${
                  isFloraOpen
                    ? 'bg-emerald-900/80 border-emerald-400 text-emerald-200 shadow-sm'
                    : 'bg-emerald-950/60 border-emerald-700/60 text-emerald-300 hover:text-white hover:bg-emerald-900/50'
                }`}
                title="Toggle Tile Indigenous Xenoflora & Species Catalog"
              >
                <Sprout className="w-3 h-3 text-emerald-400" />
                Tile Flora
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                setZoom(1.28);
                setResetNonce((n) => n + 1);
              }}
              className="px-2 py-0.5 rounded bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-300 text-[10px] flex items-center gap-1 cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" />
              Reset
            </button>

            {onToggleFullscreen && (
              <button
                type="button"
                onClick={onToggleFullscreen}
                className="px-2 py-0.5 rounded border text-[10px] font-bold flex items-center gap-1 cursor-pointer transition bg-slate-900 border-slate-700 text-slate-300 hover:text-white"
                title="Toggle Fullscreen"
              >
                <Maximize2 className="w-3 h-3" />
                Fullscreen
              </button>
            )}
          </div>
        </div>
      )}

      {showGeologyPanel && !isFullscreen && (
        <div className="bg-slate-950/95 border border-amber-500/40 rounded-lg p-3 text-xs text-slate-300 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div>
            <div className="text-[10px] font-bold uppercase tracking-wider text-amber-400 mb-0.5">
              Crust & Bedrock Composition
            </div>
            <div className="text-white font-semibold">
              {surfaceModel.compositionPalette.compositionLabel}
            </div>
            <div className="text-[11px] text-slate-400 mt-0.5">{activeTile.featureName}</div>
          </div>
          <div>
            <div className="text-[10px] font-bold uppercase tracking-wider text-sky-400 mb-0.5">
              Elevation & Relief
            </div>
            <div className="text-white font-mono">
              Mean Elevation: {activeTile.elevationKm >= 0 ? `+${activeTile.elevationKm.toFixed(1)} km` : `${activeTile.elevationKm.toFixed(1)} km`}
            </div>
            <div className="text-[11px] text-slate-400">
              Relief Range: {surfaceModel.minElevationKm.toFixed(1)} to +{surfaceModel.maxElevationKm.toFixed(1)} km
            </div>
          </div>
          <div>
            <div className="text-[10px] font-bold uppercase tracking-wider text-emerald-400 mb-0.5">
              Tectonic & Impact Drivers
            </div>
            <div className="text-slate-200">
              Crater Preservation: <span className="font-mono text-white">{Math.round(activeTile.craterIntensity * 100)}%</span>
            </div>
            <div className="text-slate-200">
              Volcanic / Tectonic: <span className="font-mono text-white">{Math.round(Math.max(activeTile.volcanoIntensity, activeTile.fractureIntensity) * 100)}%</span>
            </div>
          </div>
          <div>
            <div className="text-[10px] font-bold uppercase tracking-wider text-purple-400 mb-0.5">
              Surface Solvent & Biosphere
            </div>
            <div className="text-slate-200">
              Liquid Solvent: <span className="text-white font-semibold">{surfaceModel.hasLiquid ? surfaceModel.seaPalette.displayName : 'None (Dry)'}</span>
            </div>
            {surfaceModel.floraPalette.hasAnyLife && (
              <div className="text-[11px] text-emerald-300">
                Pigment: {surfaceModel.floraPalette.pigmentName}
              </div>
            )}
          </div>
        </div>
      )}

      <div className={isFullscreen ? 'w-full h-full relative p-0 m-0' : 'grid gap-3 grid-cols-1 lg:grid-cols-4'}>
        <div
          className={
            isFullscreen
              ? 'w-full h-full relative overflow-hidden bg-slate-950 p-0 m-0 border-0 rounded-none'
              : 'lg:col-span-3 relative rounded-lg overflow-hidden border border-slate-800 bg-slate-950 cursor-grab active:cursor-grabbing'
          }
        >
          <TileTerrainScene3D
            meshData={meshData}
            surfaceModel={surfaceModel}
            activeTile={activeTile}
            neighborTiles={neighborTiles}
            timeOfDayDeg={timeOfDayDeg}
            zoom={zoom}
            onZoomChange={setZoom}
            resetNonce={resetNonce}
            showClouds3D={showClouds3D}
            hasAtmosphere={hasAtmosphere}
            pBarAtmo={pBarAtmo}
            isFullscreen={isFullscreen}
            onSelectTile={(nextTile) =>
              React.startTransition(() => {
                onSelectTile(nextTile);
              })
            }
          />
        </div>

        {!isFullscreen && (
          <div className="bg-slate-950/90 rounded-lg border border-slate-800 p-3 flex flex-col justify-between gap-3">
            <div>
              <div className="text-xs font-bold text-sky-400 tracking-wide flex items-center gap-1.5 mb-2.5">
                <Compass className="w-3.5 h-3.5" />
                Adjacent Tiles (Click to travel)
              </div>

              <div className="flex flex-col gap-1.5">
                {neighborTiles.map((nb) => (
                  <button
                    key={nb.tile.tileId}
                    type="button"
                    onClick={() => {
                      React.startTransition(() => {
                        onSelectTile(nb.tile);
                      });
                    }}
                    className="w-full text-left px-2.5 py-1.5 rounded-md bg-slate-900/90 hover:bg-slate-800 border border-slate-800 hover:border-sky-500/50 transition flex items-center justify-between cursor-pointer group"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="text-[10px] font-mono font-bold px-1.5 py-0.5 rounded bg-slate-950 text-sky-300 border border-slate-800 w-7 text-center shrink-0">
                        {nb.compass}
                      </span>
                      <span className="inline-flex items-center -space-x-1 shrink-0">
                        <span
                          className="w-2.5 h-2.5 rounded-full border border-white/20"
                          style={{ backgroundColor: nb.tile.biomeColor }}
                        />
                        {nb.tile.secondaryBiomeColor && (
                          <span
                            className="w-2.5 h-2.5 rounded-full border border-white/30"
                            style={{ backgroundColor: nb.tile.secondaryBiomeColor }}
                          />
                        )}
                      </span>
                      <span className="text-xs text-slate-200 truncate group-hover:text-white font-medium">
                        {nb.tile.biomeName}
                      </span>
                    </div>
                    <span className="text-[10px] font-mono text-slate-400 shrink-0">
                      {nb.tile.elevationKm >= 0 ? `+${nb.tile.elevationKm.toFixed(1)}k` : `${nb.tile.elevationKm.toFixed(1)}k`}
                    </span>
                  </button>
                ))}
              </div>
            </div>

            <div className="pt-2 border-t border-slate-800/80 text-[10px] text-slate-400 flex flex-col gap-1">
              <div className="flex justify-between">
                <span>Tile ID:</span>
                <span className="font-mono text-white">#{activeTile.tileId}</span>
              </div>
              <div className="flex justify-between">
                <span>Crater Density:</span>
                <span className="font-mono text-white">{Math.round(activeTile.craterIntensity * 100)}%</span>
              </div>
              <div className="flex justify-between">
                <span>Relief Factor:</span>
                <span className="font-mono text-white">{(activeTile.reliefSpanKm ?? 1).toFixed(1)} km</span>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
