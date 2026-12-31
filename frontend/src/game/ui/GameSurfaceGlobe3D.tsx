/**
 * Zook Astro: Early Space Age — Unified 2D Map & 3D Globe Planetary Surface View
 *
 * Uses crisp, GPU-shader anti-aliased, high-density coastline-separated Voronoi overlays:
 * - `3D Globe`: `SurfaceGlobe3D` with `createTSLVoronoiOverlayMaterial`
 * - `2D Map`: `AtlasPlanetCanvas mode="map"` with `VoronoiMap2DOverlay`
 * Full Zook Astro layer/overlay toolbar & bottom Aerostat/Orbital tray animate smoothly
 * around open `GlassDrawer` sidebars.
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Cloud,
  Globe,
  Grid,
  Grid3X3,
  Hexagon,
  Lock,
  Map as MapIcon,
  Orbit,
  Pause,
  Play,
  Wind,
} from 'lucide-react';
import { Badge } from '../../components/ui/Badge';
import { cx } from '../../core/utils/cx';
import {
  AtlasPlanetCanvas,
  buildPlanetParamsForBody,
  derivePlanetVisualPalette,
  getLoadedCustomHeightmap,
  type ColonyCitySite,
  type GlobeVoronoiSiteData,
} from '../../core/rendering/webgpu/planetGen';
import {
  SURFACE_DISPLAY_LAYERS,
  SURFACE_OVERLAY_FLAGS,
  hasOverlayFlag,
  toggleOverlayFlag,
  type SurfaceDisplayLayer,
} from '../../components/stargen/surface/data/surfaceDisplayState';
import {
  SurfaceGlobe3D,
  type SurfaceGlobeLightingPreset,
} from '../../components/stargen/surface/rendering/SurfaceGlobe3D';
import type { RealisticPlanetBody } from '../../core/data/starSystemData';
import { AEROSTAT_MODULES, DISTRICTS, ORBITAL_MODULES } from '../sim/catalog';
import { isEarthLandAtLatLon } from '../sim/earthLandMask';
import { evaluateBodyAccess } from '../sim/habitabilityRules';
import type { DistrictType, GameState, WorldBody } from '../sim/types';

function districtToRuralKind(d: DistrictType | null): 0 | 1 | 2 | 3 {
  if (d === 'agriculture') return 1;
  if (d === 'extraction' || d === 'deep_mining') return 2;
  if (d === 'energy') return 3;
  return 0;
}
import { findVoronoiCellAtLatLon } from '../sim/voronoiGen';
import { VoronoiMap2DOverlay } from './VoronoiMap2DOverlay';

export interface GameSurfaceGlobe3DProps {
  state: GameState;
  body: WorldBody;
  selectedCellId: string | null;
  selectedAerostatSlot: number | null;
  selectedOrbitalSlot: number | null;
  leftDrawerOpen?: boolean;
  rightDrawerOpen?: boolean;
  showUI?: boolean;
  onSelectCell: (cellId: string) => void;
  onSelectAerostatSlot: (slotIndex: number) => void;
  onSelectOrbitalSlot: (slotIndex: number) => void;
  onExitSurface: () => void;
}

type SurfaceMode = 'globe' | 'map';

interface CachedHeightmapPixels {
  url: string;
  width: number;
  height: number;
  data: Uint8ClampedArray;
}

export function GameSurfaceGlobe3D({
  state,
  body,
  selectedCellId,
  selectedAerostatSlot,
  selectedOrbitalSlot,
  leftDrawerOpen = false,
  rightDrawerOpen = false,
  showUI = true,
  onSelectCell,
  onSelectAerostatSlot,
  onSelectOrbitalSlot,
  onExitSurface,
}: GameSurfaceGlobe3DProps) {
  const [surfaceMode, setSurfaceMode] = useState<SurfaceMode>('globe');
  const [displayLayer, setDisplayLayer] = useState<SurfaceDisplayLayer>(0);
  const [overlayFlags, setOverlayFlags] = useState<number>(SURFACE_OVERLAY_FLAGS.NONE);
  const [lightingPreset, setLightingPreset] = useState<SurfaceGlobeLightingPreset>('dayside');
  const [autoSpin, setAutoSpin] = useState(true);
  const [showVoronoi, setShowVoronoi] = useState(true);
  const hmPixelsRef = useRef<CachedHeightmapPixels | null>(null);

  const player = useMemo(() => state.factions.find((f) => f.isPlayer)!, [state.factions]);
  const factionById = useMemo(
    () => Object.fromEntries(state.factions.map((f) => [f.id, f])),
    [state.factions]
  );

  const access = useMemo(
    () =>
      evaluateBodyAccess(
        body,
        state.homeworldTempK,
        state.homeworldPressureBar,
        player.unlockedTechs
      ),
    [body, state.homeworldTempK, state.homeworldPressureBar, player.unlockedTechs]
  );

  const source = useMemo(() => {
    const zone = state.starSystem.zones[body.sourceZoneIdx] ?? state.starSystem.zones[0];
    const rawBody = zone?.bodies[body.sourceBodyIdx];
    const planet = (rawBody && rawBody.kind === 'planet'
      ? rawBody
      : zone?.bodies.find((b): b is RealisticPlanetBody => b.kind === 'planet'))!;
    const moon =
      body.sourceMoonIdx !== undefined ? planet?.moons[body.sourceMoonIdx] ?? null : null;
    const stars = state.starSystem.hierarchy.stars;
    return { planet, moon, zone, stars };
  }, [state.starSystem, body.sourceZoneIdx, body.sourceBodyIdx, body.sourceMoonIdx]);

  const planetParams = useMemo(
    () => buildPlanetParamsForBody(source.planet, source.moon, source.zone, source.stars),
    [source]
  );
  const visualPalette = useMemo(
    () => derivePlanetVisualPalette(source.planet, source.moon, source.zone, source.stars),
    [source]
  );
  const customMaps = (source.moon ? source.moon.customSurfaceMaps : source.planet.customSurfaceMaps) ?? null;

  const [cloudCoverage, setCloudCoverage] = useState<number>(visualPalette.defaultCloudCoverage);
  useEffect(() => {
    setCloudCoverage(visualPalette.defaultCloudCoverage);
  }, [body.id, visualPalette.defaultCloudCoverage]);

  const queuedCellIds = useMemo(() => {
    const s = new Set<string>();
    for (const o of state.pendingOrders) {
      if (o.kind === 'build_district' && o.bodyId === body.id) s.add(o.cellId);
    }
    return s;
  }, [state.pendingOrders, body.id]);

  // Only show floating labels on claimed/built/constructing/selected cells so 80 tiles stay clean.
  const citySites = useMemo<ColonyCitySite[]>(() => {
    if (body.isGasOrIceGiant || body.voronoiCells.length === 0) return [];
    const activeCells = body.voronoiCells.filter(
      (c) =>
        c.ownerFactionId ||
        c.district ||
        c.construction ||
        c.id === selectedCellId ||
        queuedCellIds.has(c.id)
    );
    const list = activeCells.length > 0 ? activeCells : body.voronoiCells.filter((c) => !c.isOcean).slice(0, 6);
    return list.map((c) => {
      const districtTag = c.district
        ? DISTRICTS[c.district].shortLabel
        : c.construction
          ? `${DISTRICTS[c.construction.item].shortLabel}…`
          : queuedCellIds.has(c.id)
            ? 'Q'
            : '';
      const isPureRural = districtToRuralKind(c.district) > 0;
      const coreRadius = isPureRural ? 0.006 : c.district ? 0.028 : 0.014;
      const suburbRadius = isPureRural ? 0.011 : c.district ? 0.052 : 0.026;
      return {
        dir: c.dir,
        lat: c.lat,
        lon: c.lon,
        coreRadius,
        suburbRadius,
        radiusRad: suburbRadius,
        seed: c.siteIndex + planetParams.planetSeed,
        isDomed: !body.isHomeworld || body.pressureBar < 0.25,
        hasSpaceport: c.district === 'spaceport',
        spaceportPos: c.dir,
        name: districtTag ? `${c.name} [${districtTag}]` : c.name,
        population: c.district ? 65_000_000 : 1_500_000,
      };
    });
  }, [body, selectedCellId, queuedCellIds, planetParams.planetSeed]);

  const voronoiSites = useMemo<GlobeVoronoiSiteData[]>(() => {
    if (body.isGasOrIceGiant || body.voronoiCells.length === 0) return [];
    return body.voronoiCells.map((c) => {
      const isSelected = c.id === selectedCellId;
      const isQueued = queuedCellIds.has(c.id);
      const owner = c.ownerFactionId ? factionById[c.ownerFactionId] : null;
      const stateCode: 0 | 1 | 2 | 3 = isSelected ? 3 : isQueued ? 2 : owner ? 1 : 0;
      const colorHex = isSelected
        ? '#f5b84c'
        : owner?.colorHex ?? (isQueued ? player.colorHex : c.isOcean ? '#3a7cb8' : '#d6e6f8');
      return {
        dir: c.dir,
        isOcean: c.isOcean,
        colorHex,
        state: stateCode,
        ruralKind: districtToRuralKind(c.district),
      };
    });
  }, [body.isGasOrIceGiant, body.voronoiCells, selectedCellId, queuedCellIds, factionById, player.colorHex]);

  const primaryOwnerColor = useMemo(() => {
    const firstOwned = body.voronoiCells.find((c) => c.ownerFactionId);
    if (firstOwned?.ownerFactionId) {
      return factionById[firstOwned.ownerFactionId]?.colorHex ?? player.colorHex;
    }
    return player.colorHex;
  }, [body.voronoiCells, factionById, player.colorHex]);

  const hasOwnedColony = useMemo(
    () => body.voronoiCells.some((c) => Boolean(c.ownerFactionId || c.district)),
    [body.voronoiCells]
  );

  // Sample exact heightmap pixel (or landmask fallback) so clicks respect shorelines 1:1.
  const classifyClickDomain = useCallback(
    (latDeg: number, lonDeg: number): 'land' | 'ocean' | 'any' => {
      if (!body.isHomeworld) return 'any';
      const url = customMaps?.heightmapUrl;
      if (url) {
        if (!hmPixelsRef.current || hmPixelsRef.current.url !== url) {
          const loaded = getLoadedCustomHeightmap(url);
          if (loaded?.bitmap) {
            const w = Math.min(512, loaded.width);
            const h = Math.min(256, loaded.height);
            const off = document.createElement('canvas');
            off.width = w;
            off.height = h;
            const ctx = off.getContext('2d', { willReadFrequently: true });
            if (ctx) {
              ctx.drawImage(loaded.bitmap, 0, 0, w, h);
              hmPixelsRef.current = {
                url,
                width: w,
                height: h,
                data: ctx.getImageData(0, 0, w, h).data,
              };
            }
          }
        }
        const cache = hmPixelsRef.current;
        if (cache && cache.url === url) {
          const uRaw = lonDeg / 360 + 0.5;
          const u = uRaw - Math.floor(uRaw);
          const v = Math.min(0.9999, Math.max(0, 0.5 - latDeg / 180));
          const px = Math.min(cache.width - 1, Math.floor(u * cache.width));
          const py = Math.min(cache.height - 1, Math.floor(v * cache.height));
          const r = cache.data[(py * cache.width + px) * 4] / 255;
          return r < planetParams.seaLevel ? 'ocean' : 'land';
        }
      }
      return isEarthLandAtLatLon(latDeg, lonDeg) ? 'land' : 'ocean';
    },
    [body.isHomeworld, customMaps?.heightmapUrl, planetParams.seaLevel]
  );

  const selectedCell =
    body.voronoiCells.find((c) => c.id === selectedCellId) ??
    body.voronoiCells.find((c) => !c.isOcean) ??
    body.voronoiCells[0] ??
    null;

  const selectedCoords = selectedCell
    ? { lat: selectedCell.lat, lon: selectedCell.lon }
    : { lat: 15, lon: 0 };

  const handleGlobeSelect = useCallback(
    (coords: { lat: number; lon: number }) => {
      setAutoSpin(false);
      const domain = classifyClickDomain(coords.lat, coords.lon);
      const cell = findVoronoiCellAtLatLon(body.voronoiCells, coords.lat, coords.lon, domain);
      if (cell) onSelectCell(cell.id);
    },
    [body.voronoiCells, classifyClickDomain, onSelectCell]
  );

  const handleMapClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const u = (e.clientX - rect.left) / rect.width;
    const v = (e.clientY - rect.top) / rect.height;
    const lon = (u - 0.5) * 360;
    const lat = (0.5 - v) * 180;
    const domain = classifyClickDomain(lat, lon);
    const cell = findVoronoiCellAtLatLon(body.voronoiCells, lat, lon, domain);
    if (cell) onSelectCell(cell.id);
  };

  const cloudsOn = cloudCoverage > 0.005;
  const windsOn = hasOverlayFlag(overlayFlags, SURFACE_OVERLAY_FLAGS.CLIMATE_FLOW);
  const gridOn = hasOverlayFlag(overlayFlags, SURFACE_OVERLAY_FLAGS.GRID);
  const hexOn = hasOverlayFlag(overlayFlags, SURFACE_OVERLAY_FLAGS.HEX_TILES);

  const leftInset = leftDrawerOpen ? 'calc(316px + 2 * var(--zk-hud-inset))' : 'var(--zk-hud-inset)';
  const rightInset = rightDrawerOpen ? 'calc(332px + 2 * var(--zk-hud-inset))' : 'var(--zk-hud-inset)';

  return (
    <div className="relative w-full h-full overflow-hidden bg-[#02040a]">
      {surfaceMode === 'globe' ? (
        <SurfaceGlobe3D
          planet={source.planet}
          moon={source.moon}
          zone={source.zone}
          stars={source.stars}
          planetParams={planetParams}
          visualPalette={visualPalette}
          displayLayer={displayLayer}
          cloudCoverage={cloudCoverage}
          overlayFlags={overlayFlags}
          selectedCoords={selectedCoords}
          lightingPreset={lightingPreset}
          autoSpin={autoSpin}
          colonyDesignation={hasOwnedColony ? 'Colony' : undefined}
          colonyPopulation={hasOwnedColony ? 1_200_000_000 : 0}
          colonyPhenotypeId="humanoid"
          empireColor={primaryOwnerColor}
          citySites={citySites}
          voronoiSites={voronoiSites}
          showVoronoiBorders={showVoronoi}
          disableGlobalRural
          active
          onSelectCoords={handleGlobeSelect}
          onDoubleClickCoords={handleGlobeSelect}
          onUserInteract={() => setAutoSpin(false)}
        />
      ) : (
        <div
          className="absolute inset-y-0 flex items-center justify-center pt-20 pb-24 transition-[left,right] duration-[var(--zk-dur-3)] ease-[var(--zk-ease-out)]"
          style={{ left: leftInset, right: rightInset }}
        >
          <div className="relative w-full max-w-[1180px] aspect-[2/1] rounded-md overflow-hidden border border-rim bg-[#050912] shadow-zk-2">
            <AtlasPlanetCanvas
              mode="map"
              params={planetParams}
              palette={visualPalette}
              displayLayer={displayLayer}
              cloudCoverage={cloudCoverage}
              overlayFlags={overlayFlags}
              selectedCoords={selectedCoords}
              colonyDesignation={hasOwnedColony ? 'Colony' : undefined}
              colonyPopulation={hasOwnedColony ? 1_200_000_000 : 0}
              colonyPhenotypeId="humanoid"
              empireColor={primaryOwnerColor}
              citySites={citySites}
              disableGlobalRural
              onClick={handleMapClick}
              className="w-full h-full block cursor-crosshair"
            />
            <VoronoiMap2DOverlay
              body={body}
              factions={state.factions}
              selectedCellId={selectedCellId}
              pendingOrders={state.pendingOrders}
              heightmapUrl={customMaps?.heightmapUrl ?? null}
              seaLevel={planetParams.seaLevel}
              showBorders={showVoronoi}
              displayLayer={displayLayer}
              planetSeed={planetParams.planetSeed}
            />
          </div>
        </div>
      )}

      {showUI && (
        <>
          {/* Top-center compact Zook Astro 2D/3D Surface Toolbar clearing open GlassDrawers */}
          <div
            className="pointer-events-none absolute top-[var(--zk-hud-inset)] z-20 flex flex-wrap items-center justify-center gap-1 transition-[left,right] duration-[var(--zk-dur-3)] ease-[var(--zk-ease-out)]"
            style={{ left: leftInset, right: rightInset }}
          >
            <div className="pointer-events-auto zk-overlay-panel p-1 flex flex-wrap items-center justify-center gap-1 text-[10px] font-mono max-w-full">
              <button
                type="button"
                onClick={onExitSurface}
                title="Back to System Map (Esc or PageUp)"
                className="inline-flex items-center gap-1 h-6 px-2 rounded-xs border border-accent/45 bg-accent/15 text-accent hover:bg-accent/25 cursor-pointer transition-colors font-semibold"
              >
                <ArrowLeft className="size-3" />
                <span>System Map</span>
                <kbd className="ml-0.5 px-1 rounded-[2px] border border-accent/40 text-[8.5px] leading-tight text-accent/90">Esc</kbd>
              </button>

              <div className="h-3.5 w-px bg-line mx-0.5" />

              <div className="inline-flex items-center p-0.5 rounded-xs bg-fill-1 border border-line">
                <button
                  type="button"
                  onClick={() => setSurfaceMode('globe')}
                  aria-pressed={surfaceMode === 'globe'}
                  className={cx(
                    'inline-flex items-center gap-1 h-5 px-1.5 rounded-xs cursor-pointer transition-colors',
                    surfaceMode === 'globe' ? 'bg-accent/20 text-accent' : 'text-ink-2 hover:text-ink'
                  )}
                >
                  <Globe className="size-3" />
                  3D Globe
                </button>
                <button
                  type="button"
                  onClick={() => setSurfaceMode('map')}
                  aria-pressed={surfaceMode === 'map'}
                  className={cx(
                    'inline-flex items-center gap-1 h-5 px-1.5 rounded-xs cursor-pointer transition-colors',
                    surfaceMode === 'map' ? 'bg-signal/20 text-signal' : 'text-ink-2 hover:text-ink'
                  )}
                >
                  <MapIcon className="size-3" />
                  2D Map
                </button>
              </div>

              <div className="h-3.5 w-px bg-line mx-0.5" />

              {SURFACE_DISPLAY_LAYERS.map((layer) => (
                <button
                  key={layer.id}
                  type="button"
                  onClick={() => setDisplayLayer(layer.id)}
                  aria-pressed={displayLayer === layer.id}
                  className={cx(
                    'h-6 px-1.5 rounded-xs border cursor-pointer transition-colors',
                    displayLayer === layer.id
                      ? 'bg-signal/18 text-signal border-signal/45'
                      : 'text-ink-2 border-transparent hover:text-ink hover:bg-fill-2'
                  )}
                >
                  {layer.label === 'Temperature' ? 'Temp' : layer.label === 'Topography' ? 'Topo' : layer.label}
                </button>
              ))}

              <div className="h-3.5 w-px bg-line mx-0.5" />

              <button
                type="button"
                onClick={() => setShowVoronoi((v) => !v)}
                aria-pressed={showVoronoi}
                className={cx(
                  'inline-flex items-center gap-1 h-6 px-1.5 rounded-xs border cursor-pointer transition-colors',
                  showVoronoi
                    ? 'bg-accent/18 text-accent border-accent/45'
                    : 'text-ink-2 border-transparent hover:text-ink hover:bg-fill-2'
                )}
                title="Toggle Voronoi colony borders"
              >
                <Grid3X3 className="size-3" />
                Voronoi
              </button>
              <button
                type="button"
                onClick={() => setOverlayFlags((f) => toggleOverlayFlag(f, SURFACE_OVERLAY_FLAGS.CLIMATE_FLOW))}
                aria-pressed={windsOn}
                className={cx(
                  'inline-flex items-center gap-1 h-6 px-1.5 rounded-xs border cursor-pointer transition-colors',
                  windsOn ? 'bg-signal/18 text-signal border-signal/45' : 'text-ink-2 border-transparent hover:text-ink'
                )}
                title="Toggle Winds & Ocean Currents overlay"
              >
                <Wind className="size-3" />
                Winds
              </button>
              <button
                type="button"
                onClick={() => setOverlayFlags((f) => toggleOverlayFlag(f, SURFACE_OVERLAY_FLAGS.GRID))}
                aria-pressed={gridOn}
                className={cx(
                  'inline-flex items-center gap-1 h-6 px-1.5 rounded-xs border cursor-pointer transition-colors',
                  gridOn ? 'bg-signal/18 text-signal border-signal/45' : 'text-ink-2 border-transparent hover:text-ink'
                )}
                title="Toggle Lat/Lon Grid overlay"
              >
                <Grid className="size-3" />
                Grid
              </button>
              <button
                type="button"
                onClick={() => setOverlayFlags((f) => toggleOverlayFlag(f, SURFACE_OVERLAY_FLAGS.HEX_TILES))}
                aria-pressed={hexOn}
                className={cx(
                  'inline-flex items-center gap-1 h-6 px-1.5 rounded-xs border cursor-pointer transition-colors',
                  hexOn ? 'bg-signal/18 text-signal border-signal/45' : 'text-ink-2 border-transparent hover:text-ink'
                )}
                title="Toggle Hex tiles overlay"
              >
                <Hexagon className="size-3" />
                Hex
              </button>

              {!visualPalette.isNoSurface && (
                <div className="inline-flex items-center gap-1 pl-1 border-l border-line">
                  <button
                    type="button"
                    onClick={() =>
                      setCloudCoverage(cloudsOn ? 0 : Math.max(0.28, visualPalette.defaultCloudCoverage))
                    }
                    aria-pressed={cloudsOn}
                    className={cx(
                      'inline-flex items-center gap-1 h-6 px-1.5 rounded-xs border cursor-pointer',
                      cloudsOn ? 'text-ink border-rim bg-fill-2' : 'text-ink-3 border-transparent'
                    )}
                    title="Toggle cloud cover"
                  >
                    <Cloud className="size-3" />
                  </button>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={Math.round(cloudCoverage * 100)}
                    onChange={(e) => setCloudCoverage(Number(e.target.value) / 100)}
                    aria-label="Cloud coverage"
                    className="w-12 cursor-pointer"
                  />
                </div>
              )}

              {surfaceMode === 'globe' && (
                <>
                  <div className="h-3.5 w-px bg-line mx-0.5" />
                  {(['dayside', 'term', 'night'] as const).map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setLightingPreset(preset)}
                      aria-pressed={lightingPreset === preset}
                      className={cx(
                        'h-6 px-1.5 rounded-xs border cursor-pointer transition-colors',
                        lightingPreset === preset
                          ? 'bg-fill-3 text-ink border-rim'
                          : 'text-ink-3 border-transparent hover:text-ink'
                      )}
                    >
                      {preset === 'dayside' ? 'Day' : preset === 'term' ? 'Term' : 'Night'}
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => setAutoSpin((v) => !v)}
                    aria-pressed={autoSpin}
                    aria-label={autoSpin ? 'Pause globe rotation' : 'Resume globe rotation'}
                    className="h-6 w-6 grid place-items-center rounded-xs border border-transparent text-ink-2 hover:text-ink hover:bg-fill-2 cursor-pointer"
                  >
                    {autoSpin ? <Pause className="size-3" /> : <Play className="size-3" />}
                  </button>
                </>
              )}
            </div>
          </div>

          {!access.canGround && (
            <div
              className="pointer-events-none absolute top-[68px] z-20 max-w-[380px] zk-glass px-3 py-2 flex items-start gap-2 border-warn/40 transition-[left] duration-[var(--zk-dur-3)] ease-[var(--zk-ease-out)]"
              style={{ left: leftInset }}
            >
              <Lock className="size-4 text-warn shrink-0 mt-0.5" />
              <div className="text-[11px] leading-snug">
                <span className="font-semibold text-warn">
                  {access.groundIsPermanentPreFtlLock ? 'Pre-FTL Surface Lock: ' : 'Tech-Gated Surface: '}
                </span>
                <span className="text-ink-2">{access.groundLockReason}</span>
              </div>
            </div>
          )}

          {/* Bottom floating Aerostat (~1-bar) + Orbital Zone Slot Tray clearing open GlassDrawers */}
          <div
            className="pointer-events-none absolute bottom-[var(--zk-hud-inset)] z-20 flex flex-wrap gap-2 transition-[left,right] duration-[var(--zk-dur-3)] ease-[var(--zk-ease-out)]"
            style={{ left: leftInset, right: rightInset }}
          >
            {body.hasAerostatSweetSpot && (
              <div className="pointer-events-auto zk-glass px-2.5 py-2 flex-1 min-w-[210px]">
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <span className="flex items-center gap-1 font-mono text-[9.5px] uppercase tracking-[0.06em] text-signal">
                    <Cloud className="size-3" />
                    Aerostat ~1-Bar ({body.aerostatSlotCap} max)
                  </span>
                  <Badge tone={access.canAerostat ? 'ok' : 'warn'}>
                    {access.canAerostat ? 'Open' : 'Act II'}
                  </Badge>
                </div>
                <div className="flex gap-1.5">
                  {body.aerostatSlots.map((slot) => {
                    const owner = slot.ownerFactionId ? factionById[slot.ownerFactionId] : null;
                    const sel = selectedAerostatSlot === slot.slotIndex;
                    return (
                      <button
                        key={slot.slotIndex}
                        type="button"
                        onClick={() => onSelectAerostatSlot(slot.slotIndex)}
                        className={cx(
                          'flex-1 text-left px-2 py-1 rounded-xs border cursor-pointer text-[10px] font-mono',
                          sel
                            ? 'bg-accent/18 border-accent text-ink'
                            : 'bg-fill-1 border-line text-ink-2 hover:border-line-strong'
                        )}
                      >
                        <div className="flex justify-between gap-1">
                          <span>#{slot.slotIndex + 1}</span>
                          {owner && <span style={{ color: owner.colorHex }}>{owner.shortName}</span>}
                        </div>
                        <div className="truncate text-ink mt-0.5">
                          {slot.module
                            ? AEROSTAT_MODULES[slot.module].shortLabel
                            : slot.construction
                              ? `${AEROSTAT_MODULES[slot.construction.item].shortLabel} ${slot.construction.monthsRemaining}m`
                              : 'Empty'}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="pointer-events-auto zk-glass px-2.5 py-2 flex-1 min-w-[220px]">
              <div className="flex items-center justify-between gap-2 mb-1.5">
                <span className="flex items-center gap-1 font-mono text-[9.5px] uppercase tracking-[0.06em] text-accent">
                  <Orbit className="size-3" />
                  Orbital Zone ({body.orbitalSlotCap} slots)
                </span>
                <span className="font-mono text-[9px] text-ink-3">Shared Output Splits</span>
              </div>
              <div className="flex gap-1.5">
                {body.orbitalZone.slots.map((slot) => {
                  const owner = slot.ownerFactionId ? factionById[slot.ownerFactionId] : null;
                  const sel = selectedOrbitalSlot === slot.slotIndex;
                  return (
                    <button
                      key={slot.slotIndex}
                      type="button"
                      onClick={() => onSelectOrbitalSlot(slot.slotIndex)}
                      className={cx(
                        'flex-1 text-left px-2 py-1 rounded-xs border cursor-pointer text-[10px] font-mono',
                        sel
                          ? 'bg-signal/18 border-signal text-ink'
                          : 'bg-fill-1 border-line text-ink-2 hover:border-line-strong'
                      )}
                    >
                      <div className="flex justify-between gap-1">
                        <span>ORB {slot.slotIndex + 1}</span>
                        {owner && <span style={{ color: owner.colorHex }}>{owner.shortName}</span>}
                      </div>
                      <div className="truncate text-ink mt-0.5">
                        {slot.module
                          ? ORBITAL_MODULES[slot.module].shortLabel
                          : slot.construction
                            ? `${ORBITAL_MODULES[slot.construction.item].shortLabel} ${slot.construction.monthsRemaining}m`
                            : 'Empty'}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
