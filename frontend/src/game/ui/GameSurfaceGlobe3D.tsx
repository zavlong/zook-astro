/**
 * Zook Astro: Early Space Age — Full-Bleed 2D Map & 3D Globe Surface View
 *
 * Uses crisp, GPU-shader anti-aliased hairline Voronoi borders with Earth
 * island-locking (Tokyo, Osaka, Jakarta, Santo Domingo) and circular SVG
 * district badges (names revealed on hover/selection).
 */

import React, { useCallback, useMemo, useRef, useState } from 'react';
import {
  AtlasPlanetCanvas,
  buildPlanetParamsForBody,
  derivePlanetVisualPalette,
  getLoadedCustomHeightmap,
  type GlobeVoronoiSiteData,
} from '../../core/rendering/webgpu/planetGen';
import type { RealisticPlanetBody } from '../../core/data/starSystemData';
import type { SurfaceDisplayLayer } from '../../components/stargen/surface/data/surfaceDisplayState';
import {
  SurfaceGlobe3D,
  type SurfaceGlobeLightingPreset,
} from '../../components/stargen/surface/rendering/SurfaceGlobe3D';
import { getEarthLandmassIdAtLatLon, isEarthLandAtLatLon } from '../sim/earthLandMask';
import { evaluateAirlessTileThermal, isAirlessBody } from '../sim/habitabilityRules';
import { ICE_FREEZE_MARGIN_K, resolveSolventFreezingK } from '../sim/planetFieldSampler';
import {
  computeTileHabitability,
  habitabilityToHex,
  resourceModeTileHex,
} from '../sim/tileTerrainData';
import { getTileSphereLeader } from '../sim/sphereOfInfluence';
import type { GameState, WorldBody } from '../sim/types';
import { findVoronoiCellAtLatLon } from '../sim/voronoiGen';
import {
  buildGameSurfaceCitiesAndRoads,
  districtToSurfaceZoneKind,
} from './gameSurfaceRoads';
import type { SurfaceResourceFilter, SurfaceTileMapMode } from './MapModeDock';
import { PlanetOrbitCraftLayer } from './PlanetOrbitCraftLayer';
import { VoronoiMap2DOverlay } from './VoronoiMap2DOverlay';

export interface GameSurfaceGlobe3DProps {
  state: GameState;
  body: WorldBody;
  surfaceMode: 'globe' | 'map';
  displayLayer: SurfaceDisplayLayer;
  overlayFlags: number;
  cloudCoverage: number;
  lightingPreset: SurfaceGlobeLightingPreset;
  autoSpin: boolean;
  showVoronoi: boolean;
  showBuildingPins: boolean;
  surfaceTileMode: SurfaceTileMapMode;
  surfaceResourceFilter: SurfaceResourceFilter;
  mapModeOpacity: number;
  mapModeContrast: number;
  selectedCellId: string | null;
  onSelectCell: (cellId: string) => void;
  onPauseSpin: () => void;
}

interface CachedHeightmapPixels {
  url: string;
  width: number;
  height: number;
  data: Uint8ClampedArray;
}

export function GameSurfaceGlobe3D({
  state,
  body,
  surfaceMode,
  displayLayer,
  overlayFlags,
  cloudCoverage,
  lightingPreset,
  autoSpin,
  showVoronoi,
  showBuildingPins,
  surfaceTileMode,
  surfaceResourceFilter,
  mapModeOpacity,
  mapModeContrast,
  selectedCellId,
  onSelectCell,
  onPauseSpin,
}: GameSurfaceGlobe3DProps) {
  const [hoveredCellId, setHoveredCellId] = useState<string | null>(null);
  const hmPixelsRef = useRef<CachedHeightmapPixels | null>(null);

  const player = useMemo(() => state.factions.find((f) => f.isPlayer)!, [state.factions]);
  const factionById = useMemo(
    () => Object.fromEntries(state.factions.map((f) => [f.id, f])),
    [state.factions]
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
  const isEarth = body.isHomeworld && body.name === 'Earth';

  const queuedCellIds = useMemo(() => {
    const s = new Set<string>();
    for (const o of state.pendingOrders) {
      if ((o.kind === 'claim_tile' || o.kind === 'build_district') && o.bodyId === body.id) {
        s.add(o.cellId);
      }
    }
    return s;
  }, [state.pendingOrders, body.id]);

  const planetRadiusM = useMemo(
    () => Math.max(120_000, Math.round((source.moon?.radiusEarth ?? source.planet.radiusEarth ?? 1) * 637_100)),
    [source.moon?.radiusEarth, source.planet.radiusEarth]
  );

  // Active city sites, circular SVG badges, inter-city continental highways & local city roads
  const { citySites, badgeByIndex, roadSegments, interCityRoadCount } = useMemo(
    () =>
      buildGameSurfaceCitiesAndRoads({
        body,
        factionById,
        selectedCellId,
        queuedCellIds,
        planetSeed: planetParams.planetSeed,
        planetRadiusM,
      }),
    [body, factionById, selectedCellId, queuedCellIds, planetParams.planetSeed, planetRadiusM]
  );

  const airlessThermalMeta = useMemo(() => {
    if (!isAirlessBody(body) || body.voronoiCells.length === 0) {
      return { isAirless: false, hasPartialAccess: false, unlockedById: null as Map<string, boolean> | null };
    }
    const unlockedById = new Map<string, boolean>();
    let eligible = 0;
    let total = 0;
    for (const c of body.voronoiCells) {
      if (c.isOcean) continue;
      total++;
      const th = evaluateAirlessTileThermal(c, body, state.homeworldTempK, player.unlockedTechs);
      unlockedById.set(c.id, th.unlocked);
      if (th.unlocked) eligible++;
    }
    return {
      isAirless: true,
      hasPartialAccess: total > 0 && eligible < total,
      unlockedById,
    };
  }, [body, state.homeworldTempK, player.unlockedTechs]);

  const effectiveShowVoronoi =
    showVoronoi || surfaceTileMode !== 'political' || airlessThermalMeta.hasPartialAccess;
  const hasIceSites = useMemo(
    () => !isEarth && body.voronoiCells.some((c) => Boolean(c.isIce)),
    [isEarth, body.voronoiCells]
  );
  const voronoiIceFreezeK = useMemo(() => {
    if (isEarth || !hasIceSites) return 0;
    const freezeK = resolveSolventFreezingK(body);
    return freezeK > 1 ? Math.max(0, freezeK - ICE_FREEZE_MARGIN_K) : 0;
  }, [isEarth, hasIceSites, body]);

  const voronoiSites = useMemo<GlobeVoronoiSiteData[]>(() => {
    if (body.isGasOrIceGiant || body.voronoiCells.length === 0) return [];
    return body.voronoiCells.map((c) => {
      const isSelected = c.id === selectedCellId;
      const isHovered = c.id === hoveredCellId && !isSelected;
      const isQueued = queuedCellIds.has(c.id) || Boolean(c.pendingClaim);
      const owner = c.ownerFactionId ? factionById[c.ownerFactionId] : null;
      const pendingOwner = c.pendingClaim ? factionById[c.pendingClaim.factionId] : null;

      let stateCode: 0 | 1 | 2 | 3 | 4;
      let colorHex: string;

      if (surfaceTileMode === 'habitability') {
        if (c.isOcean) {
          stateCode = isSelected ? 3 : isHovered ? 4 : 0;
          colorHex = isSelected ? '#f5b84c' : isHovered ? '#e2e8f0' : '#3a7cb8';
        } else {
          const hab = c.habitability ?? computeTileHabitability(c, body);
          stateCode = isSelected ? 3 : isHovered ? 4 : 1;
          colorHex = habitabilityToHex(hab);
        }
      } else if (surfaceTileMode === 'sphere') {
        const sphereLeaderId = c.isUnalignedSovereign ? getTileSphereLeader(c) : null;
        const sphereOwner = sphereLeaderId ? factionById[sphereLeaderId] : null;
        const isEquatorial = !c.isOcean && Math.abs(c.lat) <= 12;
        stateCode = isSelected
          ? 3
          : isHovered
            ? 4
            : owner
              ? 1
              : sphereOwner
                ? 2
                : isEquatorial
                  ? 1
                  : 0;
        colorHex = owner
          ? owner.colorHex
          : sphereOwner
            ? sphereOwner.colorHex
            : isSelected
              ? '#f5b84c'
              : isHovered
                ? '#e2e8f0'
                : isEquatorial
                  ? '#22d3ee'
                  : c.isOcean
                    ? '#1e3a5f'
                    : '#475569';
      } else if (surfaceTileMode === 'resources') {
        const resInfo = resourceModeTileHex(c, body, surfaceResourceFilter);
        stateCode = isSelected ? 3 : isHovered ? 4 : resInfo.active ? 1 : 0;
        colorHex = resInfo.hex;
      } else {
        const isAirlessLocked =
          airlessThermalMeta.hasPartialAccess &&
          !owner &&
          !pendingOwner &&
          !c.isOcean &&
          airlessThermalMeta.unlockedById?.get(c.id) === false;
        const isAirlessEligible =
          airlessThermalMeta.hasPartialAccess &&
          !owner &&
          !pendingOwner &&
          !c.isOcean &&
          airlessThermalMeta.unlockedById?.get(c.id) === true;

        stateCode = isSelected
          ? 3
          : isHovered
            ? 4
            : isQueued
              ? 2
              : owner || isAirlessEligible
                ? 1
                : 0;
        colorHex = owner
          ? owner.colorHex
          : pendingOwner
            ? pendingOwner.colorHex
            : isSelected
              ? '#f5b84c'
              : isHovered
                ? '#e2e8f0'
                : isQueued
                  ? player.colorHex
                  : isAirlessEligible
                    ? '#22d3ee'
                    : isAirlessLocked
                      ? '#7c2d12'
                      : c.isOcean
                        ? '#3a7cb8'
                        : '#d6e6f8';
      }

      return {
        dir: c.localDir ?? c.dir,
        isOcean: c.isOcean,
        landmassId: isEarth ? c.landmassId : c.isIce ? 2 : c.isOcean ? 1 : 0,
        colorHex,
        state: stateCode,
        ruralKind: districtToSurfaceZoneKind(c.district),
      };
    });
  }, [
    body,
    selectedCellId,
    hoveredCellId,
    queuedCellIds,
    factionById,
    player.colorHex,
    surfaceTileMode,
    surfaceResourceFilter,
    airlessThermalMeta,
  ]);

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

  const classifyClickRegion = useCallback(
    (latDeg: number, lonDeg: number) => {
      if (!isEarth) return 'any' as const;
      let isLand: boolean | undefined;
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
          isLand = cache.data[(py * cache.width + px) * 4] / 255 >= planetParams.seaLevel;
        }
      }
      const land = isLand ?? isEarthLandAtLatLon(latDeg, lonDeg);
      return getEarthLandmassIdAtLatLon(latDeg, lonDeg, land);
    },
    [isEarth, customMaps?.heightmapUrl, planetParams.seaLevel]
  );

  const selectedCell =
    body.voronoiCells.find((c) => c.id === selectedCellId) ??
    body.voronoiCells.find((c) => !c.isOcean) ??
    body.voronoiCells[0] ??
    null;
  const selectedCoords = selectedCell ? { lat: selectedCell.lat, lon: selectedCell.lon } : { lat: 15, lon: 0 };

  const handleSelectAtCoords = useCallback(
    (coords: { lat: number; lon: number }) => {
      onPauseSpin();
      const region = classifyClickRegion(coords.lat, coords.lon);
      const cell = findVoronoiCellAtLatLon(body.voronoiCells, coords.lat, coords.lon, region);
      if (cell) onSelectCell(cell.id);
    },
    [body.voronoiCells, classifyClickRegion, onPauseSpin, onSelectCell]
  );

  const handleHoverAtCoords = useCallback(
    (coords: { lat: number; lon: number } | null) => {
      if (!coords) {
        setHoveredCellId(null);
        return;
      }
      const region = classifyClickRegion(coords.lat, coords.lon);
      const cell = findVoronoiCellAtLatLon(body.voronoiCells, coords.lat, coords.lon, region);
      setHoveredCellId(cell?.id ?? null);
    },
    [body.voronoiCells, classifyClickRegion]
  );

  const handleMapClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const lon = ((e.clientX - rect.left) / rect.width - 0.5) * 360;
    const lat = (0.5 - (e.clientY - rect.top) / rect.height) * 180;
    handleSelectAtCoords({ lat, lon });
  };

  const handleMapMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const lon = ((e.clientX - rect.left) / rect.width - 0.5) * 360;
    const lat = (0.5 - (e.clientY - rect.top) / rect.height) * 180;
    handleHoverAtCoords({ lat, lon });
  };

  return (
    <div
      className="relative w-full h-full overflow-hidden bg-[#02040a]"
      onContextMenu={(e) => e.preventDefault()}
    >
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
          roadSegments={roadSegments}
          interCityRoadCount={interCityRoadCount}
          planetRadiusM={planetRadiusM}
          voronoiSites={voronoiSites}
          showVoronoiBorders={effectiveShowVoronoi}
          voronoiOpacity={mapModeOpacity}
          voronoiContrast={mapModeContrast}
          voronoiIceFreezeK={voronoiIceFreezeK}
          useEarthRegions={isEarth}
          districtBadgeMode={showBuildingPins}
          hideCityMarkers={!showBuildingPins}
          badgeByIndex={badgeByIndex}
          disableGlobalRural
          rtsControlMode
          active
          onHoverCoords={handleHoverAtCoords}
          onSelectCoords={handleSelectAtCoords}
          onDoubleClickCoords={handleSelectAtCoords}
          onUserInteract={onPauseSpin}
          orbitChildren={<PlanetOrbitCraftLayer state={state} body={body} />}
        />
      ) : (
        <div className="absolute inset-0 flex items-center justify-center px-16 pt-20 pb-16">
          <div className="relative w-full max-w-[1280px] aspect-[2/1] rounded-md overflow-hidden border border-rim bg-[#050912] shadow-zk-2">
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
              roadSegments={roadSegments}
              interCityRoadCount={interCityRoadCount}
              planetRadiusM={planetRadiusM}
              disableGlobalRural
              onClick={handleMapClick}
              onMouseMove={handleMapMove}
              onMouseLeave={() => setHoveredCellId(null)}
              className="w-full h-full block cursor-crosshair"
            />
            <VoronoiMap2DOverlay
              body={body}
              factions={state.factions}
              selectedCellId={selectedCellId}
              hoveredCellId={hoveredCellId}
              pendingOrders={state.pendingOrders}
              heightmapUrl={customMaps?.heightmapUrl ?? null}
              seaLevel={planetParams.seaLevel}
              showBorders={effectiveShowVoronoi}
              showBuildingPins={showBuildingPins}
              overlayOpacity={mapModeOpacity}
              overlayContrast={mapModeContrast}
              surfaceTileMode={surfaceTileMode}
              surfaceResourceFilter={surfaceResourceFilter}
              displayLayer={displayLayer}
              planetSeed={planetParams.planetSeed}
              homeworldTempK={state.homeworldTempK}
            />
          </div>
        </div>
      )}
    </div>
  );
}
