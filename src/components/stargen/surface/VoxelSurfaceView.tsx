/**
 * Zook Astro — Voxel Planetary Surface View Coordinator
 *
 * Thin orchestration shell wiring together:
 * - `data/` (`voxelData`, `voxelSectorCache`)
 * - `generation/` (`VoxelSectorWorkerPool`, `computeAtmoSkyAndLighting`, `voxelSurfaceGen`)
 * - `rendering/` (`VoxelScene3D`, `voxelMeshBuilder`)
 * - `ui/` (`VoxelToolbar`, `VoxelHudOverlay`, `VoxelTexturesModal`)
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ThreeEvent } from '@react-three/fiber';
import * as THREE from 'three';
import type { PlanetarySurfaceModel } from './data/surfaceModelData';
import type { VoxelHoverInfo, VoxelSubMode } from './data/voxelData';
import { makeSectorCacheKey, storeSectorInLru } from './data/voxelSectorCache';
import {
  PixelBiomePlanetContext,
  samplePixelBiomeAtLatLon,
} from './pixelBiomeBackup';
import { centidegToDeg, degToCentideg, formatCentideg } from './generation/voxelSurfaceGen';
import { VoxelSectorWorkerPool } from './generation/voxelWorkerPool';
import { computeAtmoSkyAndLighting } from './generation/atmosphereLightingGen';
import {
  RenderedVoxelSector,
  build2DGlobeTextures,
  buildBiomeThreeTextures,
  buildRenderedVoxelSector,
  disposeRenderedVoxelSector,
} from './rendering/voxelMeshBuilder';
import { VoxelScene3D } from './rendering/VoxelScene3D';
import { VoxelToolbar } from './ui/VoxelToolbar';
import { VoxelHudOverlay } from './ui/VoxelHudOverlay';
import { VoxelTexturesModal } from './ui/VoxelTexturesModal';
import { onBiomeTexturesLoaded } from '../../../core/textures/biomeTextureAtlas';
import {
  getVoxelBlockAtlasTexture,
  onVoxelAtlasUpdated,
  reloadVoxelFolderTextures,
  uploadCustomVoxelBlockTexture,
} from './voxelBlockTextures';
import { RealisticPlanetBody } from '../../../core/generation/realisticStarGen';
import { RealisticMoon } from '../../../types/astrophysics';
import type { ColonyDesignation } from '../../../core/generation/empireGen';

interface VoxelSurfaceViewProps {
  surfaceModel: PlanetarySurfaceModel;
  pixelBuffer: { width: number; height: number; pixels: Uint8ClampedArray };
  planetCtx: PixelBiomePlanetContext;
  planet: RealisticPlanetBody;
  moon?: RealisticMoon | null;
  selectedCoords: { lat: number; lon: number };
  onSelectCoords: (coords: { lat: number; lon: number }) => void;
  isFullscreen?: boolean;
  colonyDesignation?: ColonyDesignation;
  empireColor?: string;
}

export const VoxelSurfaceView: React.FC<VoxelSurfaceViewProps> = ({
  surfaceModel,
  pixelBuffer,
  planetCtx,
  planet,
  moon,
  selectedCoords,
  onSelectCoords,
  isFullscreen = false,
  colonyDesignation,
  empireColor,
}) => {
  const [subMode, setSubMode] = useState<VoxelSubMode>('chunk');
  const [lodLevel, setLodLevel] = useState<number>(0);
  const [verticalBoxIdx, setVerticalBoxIdx] = useState<number>(0);
  const [autoLod, setAutoLod] = useState<boolean>(true);
  const [includeClouds, setIncludeClouds] = useState<boolean>(true);
  const [smoothPasses, setSmoothPasses] = useState<number>(3);
  const [autoSpin, setAutoSpin] = useState<boolean>(false);
  const [texVersion, setTexVersion] = useState<number>(0);
  const [useBiomeTint, setUseBiomeTint] = useState<boolean>(true);
  const [showTexturesModal, setShowTexturesModal] = useState<boolean>(false);
  const [hoverInfo, setHoverInfo] = useState<VoxelHoverInfo | null>(null);
  const [chunkPinPos, setChunkPinPos] = useState<[number, number, number] | null>(null);
  const [altitudeInfo, setAltitudeInfo] = useState<{ aglM: number; aslM: number }>({
    aglM: 800,
    aslM: 1200,
  });
  const [activeSector, setActiveSector] = useState<RenderedVoxelSector | null>(null);
  const [isStreamingSector, setIsStreamingSector] = useState<boolean>(false);
  const [cachedSectorCount, setCachedSectorCount] = useState<number>(0);
  const [workerCount, setWorkerCount] = useState<number>(0);
  const [planetCtxVersion, setPlanetCtxVersion] = useState<number>(0);
  const groupRef = useRef<THREE.Group | null>(null);
  const sectorCacheRef = useRef<Map<string, RenderedVoxelSector>>(new Map());
  const workerPoolRef = useRef<VoxelSectorWorkerPool | null>(null);

  useEffect(() => {
    const pool = new VoxelSectorWorkerPool();
    workerPoolRef.current = pool;
    setWorkerCount(pool.getWorkerCount());
    const cache = sectorCacheRef.current;
    return () => {
      pool.dispose();
      workerPoolRef.current = null;
      cache.forEach(disposeRenderedVoxelSector);
      cache.clear();
    };
  }, []);

  useEffect(() => {
    const unsub1 = onBiomeTexturesLoaded(() => setTexVersion((v) => v + 1));
    const unsub2 = onVoxelAtlasUpdated(() => setTexVersion((v) => v + 1));
    return () => {
      unsub1();
      unsub2();
    };
  }, []);

  const voxelBlockAtlas = useMemo(() => {
    void texVersion;
    return getVoxelBlockAtlasTexture();
  }, [texVersion]);

  useEffect(() => {
    setVerticalBoxIdx(0);
    setChunkPinPos(null);
  }, [surfaceModel.seed]);

  useEffect(() => {
    const pool = workerPoolRef.current;
    if (!pool) return;
    sectorCacheRef.current.forEach(disposeRenderedVoxelSector);
    sectorCacheRef.current.clear();
    setActiveSector(null);
    setCachedSectorCount(0);
    pool.setPlanetContext(surfaceModel, pixelBuffer, planetCtx, planet, moon);
    setPlanetCtxVersion((v) => v + 1);
  }, [surfaceModel, pixelBuffer, planetCtx, planet, moon]);

  useEffect(() => {
    if (subMode !== 'chunk' || planetCtxVersion === 0) {
      setIsStreamingSector(false);
      return;
    }
    const pool = workerPoolRef.current;
    if (!pool) return;

    const snappedLatCd = Math.max(-8900, Math.min(8900, degToCentideg(selectedCoords.lat)));
    const snappedLonCd = degToCentideg(selectedCoords.lon);
    const cacheKey = makeSectorCacheKey(
      surfaceModel.seed,
      snappedLatCd,
      snappedLonCd,
      lodLevel,
      verticalBoxIdx,
      includeClouds,
      smoothPasses
    );
    const cache = sectorCacheRef.current;
    let cancelled = false;

    const scheduleNeighborPrefetches = () => {
      const stepCd = lodLevel === 2 ? 0.2 : lodLevel === 1 ? 0.5 : 1.0;
      const strideCd = Math.max(1, Math.round(21 * stepCd));
      const wrapLonCd = (cd: number) => (cd > 18000 ? cd - 36000 : cd < -18000 ? cd + 36000 : cd);
      const targets = [
        ...(verticalBoxIdx < 5 ? [{ latCd: snappedLatCd, lonCd: snappedLonCd, boxIdx: verticalBoxIdx + 1 }] : []),
        ...(verticalBoxIdx > -1 ? [{ latCd: snappedLatCd, lonCd: snappedLonCd, boxIdx: verticalBoxIdx - 1 }] : []),
        { latCd: Math.max(-8900, Math.min(8900, snappedLatCd + strideCd)), lonCd: snappedLonCd, boxIdx: verticalBoxIdx },
        { latCd: Math.max(-8900, Math.min(8900, snappedLatCd - strideCd)), lonCd: snappedLonCd, boxIdx: verticalBoxIdx },
        { latCd: snappedLatCd, lonCd: wrapLonCd(snappedLonCd + strideCd), boxIdx: verticalBoxIdx },
        { latCd: snappedLatCd, lonCd: wrapLonCd(snappedLonCd - strideCd), boxIdx: verticalBoxIdx },
      ];

      for (const t of targets) {
        const nKey = makeSectorCacheKey(
          surfaceModel.seed,
          t.latCd,
          t.lonCd,
          lodLevel,
          t.boxIdx,
          includeClouds,
          smoothPasses
        );
        if (cache.has(nKey)) continue;
        pool
          .requestSector(
            {
              cacheKey: nKey,
              centerLat: centidegToDeg(t.latCd),
              centerLon: centidegToDeg(t.lonCd),
              lodLevel,
              verticalBoxIdx: t.boxIdx,
              includeClouds,
              smoothPasses,
            },
            'low'
          )
          .then((raw) => {
            if (!raw || cancelled) return;
            storeSectorInLru(cache, nKey, buildRenderedVoxelSector(raw), disposeRenderedVoxelSector, cacheKey);
            setCachedSectorCount(cache.size);
          });
      }
    };

    const hit = cache.get(cacheKey);
    if (hit) {
      cache.delete(cacheKey);
      cache.set(cacheKey, hit);
      setActiveSector(hit);
      setIsStreamingSector(false);
      setCachedSectorCount(cache.size);
      scheduleNeighborPrefetches();
      return () => {
        cancelled = true;
      };
    }

    setIsStreamingSector(true);
    pool
      .requestSector(
        {
          cacheKey,
          centerLat: centidegToDeg(snappedLatCd),
          centerLon: centidegToDeg(snappedLonCd),
          lodLevel,
          verticalBoxIdx,
          includeClouds,
          smoothPasses,
        },
        'high'
      )
      .then((raw) => {
        if (!raw) {
          if (!cancelled) setIsStreamingSector(false);
          return;
        }
        const entry = buildRenderedVoxelSector(raw);
        if (cancelled) {
          storeSectorInLru(cache, cacheKey, entry, disposeRenderedVoxelSector);
          setCachedSectorCount(cache.size);
          return;
        }
        storeSectorInLru(cache, cacheKey, entry, disposeRenderedVoxelSector, cacheKey);
        setActiveSector(entry);
        setIsStreamingSector(false);
        setCachedSectorCount(cache.size);
        scheduleNeighborPrefetches();
      });

    return () => {
      cancelled = true;
    };
  }, [
    subMode,
    planetCtxVersion,
    surfaceModel.seed,
    lodLevel,
    verticalBoxIdx,
    includeClouds,
    smoothPasses,
    selectedCoords.lat,
    selectedCoords.lon,
  ]);

  const voxelChunk = activeSector?.chunk ?? null;

  const globeTextures = useMemo(
    () => build2DGlobeTextures(surfaceModel, pixelBuffer, Boolean(colonyDesignation)),
    [surfaceModel, pixelBuffer, colonyDesignation]
  );

  useEffect(() => {
    return () => {
      globeTextures.surfaceMap.dispose();
      globeTextures.bumpMap.dispose();
      globeTextures.normalMap.dispose();
      globeTextures.cloudMap.dispose();
      globeTextures.cityLightsMap?.dispose();
    };
  }, [globeTextures]);

  const dominantBiome = useMemo(
    () =>
      samplePixelBiomeAtLatLon(
        selectedCoords.lat,
        selectedCoords.lon,
        pixelBuffer,
        planetCtx,
        true
      ),
    [selectedCoords.lat, selectedCoords.lon, pixelBuffer, planetCtx]
  );

  const biomeTextures = useMemo(() => {
    return buildBiomeThreeTextures(surfaceModel, dominantBiome.biomeId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [surfaceModel, dominantBiome.biomeId, texVersion]);

  useEffect(() => {
    return () => {
      biomeTextures.detailMap.dispose();
      biomeTextures.bumpMap.dispose();
      biomeTextures.waterBumpMap.dispose();
    };
  }, [biomeTextures]);

  const resolveHitCoordsCentideg = (
    e: ThreeEvent<PointerEvent | MouseEvent>
  ): { latCd: number; lonCd: number } | null => {
    if (subMode === 'planet') {
      if (e.uv) {
        return {
          lonCd: degToCentideg(e.uv.x * 360 - 180),
          latCd: degToCentideg(e.uv.y * 180 - 90),
        };
      }
      return null;
    }
    if (!voxelChunk) return null;
    const pt = e.point.clone();
    if (groupRef.current) groupRef.current.worldToLocal(pt);
    return {
      latCd: Math.max(-8900, Math.min(8900, Math.round(voxelChunk.centerLatCentideg - pt.z * voxelChunk.stepCentideg))),
      lonCd: Math.round(voxelChunk.centerLonCentideg + pt.x * voxelChunk.stepCentideg),
    };
  };

  const handlePointerMove = (e: ThreeEvent<PointerEvent>) => {
    e.stopPropagation();
    const hit = resolveHitCoordsCentideg(e);
    if (!hit) return;
    const decoded = samplePixelBiomeAtLatLon(
      centidegToDeg(hit.latCd),
      centidegToDeg(hit.lonCd),
      pixelBuffer,
      planetCtx,
      true
    );
    setHoverInfo({
      latLabel: formatCentideg(hit.latCd),
      lonLabel: formatCentideg(hit.lonCd),
      biomeName: decoded.biomeName,
      hex: decoded.pixelHex,
    });
  };

  const handleSurfaceClick = (e: ThreeEvent<MouseEvent>) => {
    if (e.delta > 4) return;
    e.stopPropagation();
    const hit = resolveHitCoordsCentideg(e);
    if (!hit) return;
    if (subMode === 'chunk') {
      const pt = e.point.clone();
      if (groupRef.current) groupRef.current.worldToLocal(pt);
      setChunkPinPos([pt.x, pt.y, pt.z]);
    } else {
      onSelectCoords({
        lat: centidegToDeg(hit.latCd),
        lon: centidegToDeg(hit.lonCd),
      });
    }
  };

  const skyLighting = useMemo(
    () => computeAtmoSkyAndLighting(planet, moon, surfaceModel),
    [planet, moon, surfaceModel]
  );

  const totalTris =
    (activeSector?.solid?.triangleCount ?? 0) +
    (activeSector?.algal?.triangleCount ?? 0) +
    (activeSector?.emissive?.triangleCount ?? 0) +
    (activeSector?.clouds?.triangleCount ?? 0);

  const pressureBar = (moon ? moon.pressureBar : planet.pressureBar) ?? 0;
  const globeRadius = 28;
  const camDist = subMode === 'planet' ? globeRadius * 2.45 : 72;
  const displayLatLabel = voxelChunk
    ? formatCentideg(voxelChunk.centerLatCentideg)
    : formatCentideg(degToCentideg(selectedCoords.lat));
  const displayLonLabel = voxelChunk
    ? formatCentideg(voxelChunk.centerLonCentideg)
    : formatCentideg(degToCentideg(selectedCoords.lon));

  return (
    <div className={isFullscreen ? 'w-screen h-screen relative overflow-hidden bg-[#050811]' : 'w-full flex flex-col gap-2'}>
      <VoxelToolbar
        isFullscreen={isFullscreen}
        subMode={subMode}
        verticalBoxIdx={verticalBoxIdx}
        lodLevel={lodLevel}
        displayLatLabel={displayLatLabel}
        displayLonLabel={displayLonLabel}
        smoothPasses={smoothPasses}
        autoLod={autoLod}
        includeClouds={includeClouds}
        autoSpin={autoSpin}
        showTexturesModal={showTexturesModal}
        onSelectChunkMode={() => {
          if (verticalBoxIdx >= 5) setVerticalBoxIdx(0);
          setSubMode('chunk');
        }}
        onSelectPlanetMode={() => setSubMode('planet')}
        onSetSmoothPasses={setSmoothPasses}
        onToggleAutoLod={() => setAutoLod((a) => !a)}
        onSelectManualLod={(l) => {
          setAutoLod(false);
          setLodLevel(l);
        }}
        onToggleClouds={() => setIncludeClouds((c) => !c)}
        onToggleSpin={() => setAutoSpin((s) => !s)}
        onToggleTexturesModal={() => setShowTexturesModal((v) => !v)}
      />

      <div
        className={`relative w-full bg-[#050811] overflow-hidden ${
          isFullscreen ? 'w-screen h-screen border-0 rounded-none' : 'h-[450px] rounded-lg border border-slate-800'
        }`}
      >
        <VoxelScene3D
          subMode={subMode}
          camDist={camDist}
          globeRadius={globeRadius}
          pressureBar={pressureBar}
          surfaceModel={surfaceModel}
          skyLighting={skyLighting}
          activeSector={activeSector}
          globeTextures={globeTextures}
          biomeTextures={biomeTextures}
          colonyDesignation={colonyDesignation}
          empireColor={empireColor}
          voxelBlockAtlas={voxelBlockAtlas}
          texVersion={texVersion}
          useBiomeTint={useBiomeTint}
          includeClouds={includeClouds}
          autoSpin={autoSpin}
          autoLod={autoLod}
          lodLevel={lodLevel}
          verticalBoxIdx={verticalBoxIdx}
          isSectorLoading={isStreamingSector}
          selectedCoords={selectedCoords}
          chunkPinPos={chunkPinPos}
          groupRef={groupRef}
          onPointerMove={handlePointerMove}
          onPointerOut={() => setHoverInfo(null)}
          onSurfaceClick={handleSurfaceClick}
          onChangeLod={setLodLevel}
          onChangeVerticalBox={setVerticalBoxIdx}
          onAutoExitToPlanet={() => setSubMode('planet')}
          onEdgeCrossSwap={onSelectCoords}
          onAltitudeUpdate={setAltitudeInfo}
        />

        <VoxelHudOverlay
          subMode={subMode}
          hoverInfo={hoverInfo}
          biomeArchetype={biomeTextures.archetype}
          altitudeInfo={altitudeInfo}
          isStreamingSector={isStreamingSector}
          planetBufferWidth={pixelBuffer.width}
          planetBufferHeight={pixelBuffer.height}
          seed={surfaceModel.seed}
          verticalBoxIdx={verticalBoxIdx}
          lodLevel={lodLevel}
          totalTris={totalTris}
          cachedSectorCount={cachedSectorCount}
          workerCount={workerCount}
        />

        {showTexturesModal && (
          <VoxelTexturesModal
            useBiomeTint={useBiomeTint}
            onToggleBiomeTint={setUseBiomeTint}
            onReloadFolder={() => reloadVoxelFolderTextures(true)}
            onUploadBlockTexture={uploadCustomVoxelBlockTexture}
            onClose={() => setShowTexturesModal(false)}
          />
        )}
      </div>
    </div>
  );
};
