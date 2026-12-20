import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Canvas, ThreeEvent, useFrame, useThree } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib';
import * as THREE from 'three';
import { Box, Cloud, Globe, Layers, Play, Pause, Sparkles, Image as ImageIcon, Upload, X } from 'lucide-react';
import { PlanetarySurfaceModel } from './surfaceGenMath';
import {
  PixelBiomePlanetContext,
  samplePixelBiomeAtLatLon,
} from './pixelBiomeBackup';
import {
  VoxelChunkSummary,
  centidegToDeg,
  degToCentideg,
  formatCentideg,
} from './voxelSurfaceGen';
import {
  build2DGlobeTextures,
  buildBiomeThreeTextures,
} from './voxelMeshBuilder';
import {
  CachedSectorEntry,
  VoxelSectorWorkerPool,
  disposeCachedSector,
} from './voxelWorkerPool';
import { PlanetarySkyDome, computeAtmoSkyAndLighting } from './PlanetarySkyDome';
import { onBiomeTexturesLoaded } from '../../../core/textures/biomeTextureAtlas';
import {
  getVoxelBlockAtlasTexture,
  onVoxelAtlasUpdated,
  reloadVoxelFolderTextures,
  uploadCustomVoxelBlockTexture,
} from './voxelBlockTextures';
import { VOXEL_BLOCK_REGISTRY } from './voxelBlockTypes';
import { RealisticPlanetBody } from '../../../core/generation/realisticStarGen';
import { RealisticMoon } from '../../../types/astrophysics';

interface VoxelSurfaceViewProps {
  surfaceModel: PlanetarySurfaceModel;
  pixelBuffer: { width: number; height: number; pixels: Uint8ClampedArray };
  planetCtx: PixelBiomePlanetContext;
  planet: RealisticPlanetBody;
  moon?: RealisticMoon | null;
  selectedCoords: { lat: number; lon: number };
  onSelectCoords: (coords: { lat: number; lon: number }) => void;
  isFullscreen?: boolean;
}

type VoxelSubMode = 'planet' | 'chunk';

interface HoverInfo {
  latLabel: string;
  lonLabel: string;
  biomeName: string;
  hex: string;
}

const MAX_SECTOR_CACHE = 24;

function makeSectorCacheKey(
  seed: number,
  latCd: number,
  lonCd: number,
  lodLevel: number,
  verticalBoxIdx: number,
  includeClouds: boolean,
  smoothPasses: number
): string {
  return `${seed}_${latCd}_${lonCd}_${lodLevel}_${verticalBoxIdx}_${includeClouds ? 1 : 0}_${smoothPasses}`;
}

function storeSectorInLru(
  cache: Map<string, CachedSectorEntry>,
  key: string,
  entry: CachedSectorEntry,
  activeKey?: string
): void {
  const existing = cache.get(key);
  if (existing && existing !== entry) {
    disposeCachedSector(entry);
    cache.delete(key);
    cache.set(key, existing);
    return;
  }
  cache.delete(key);
  cache.set(key, entry);
  while (cache.size > MAX_SECTOR_CACHE) {
    const oldestKey = cache.keys().next().value;
    if (oldestKey === undefined) break;
    if (oldestKey === activeKey) {
      // Keep the currently visible sector pinned
      const pinned = cache.get(oldestKey);
      cache.delete(oldestKey);
      if (pinned) cache.set(oldestKey, pinned);
      if (cache.size <= MAX_SECTOR_CACHE) break;
      continue;
    }
    const oldest = cache.get(oldestKey);
    if (oldest) disposeCachedSector(oldest);
    cache.delete(oldestKey);
  }
}

const UP_VEC = new THREE.Vector3(0, 1, 0);

const GlobeSelectionPointer: React.FC<{ lat: number; lon: number; radius: number }> = ({ lat, lon, radius }) => {
  const { pos, quat } = useMemo(() => {
    const latRad = (lat * Math.PI) / 180;
    const lonRad = (lon * Math.PI) / 180;
    const normal = new THREE.Vector3(
      Math.cos(latRad) * Math.cos(lonRad),
      Math.sin(latRad),
      -Math.cos(latRad) * Math.sin(lonRad)
    ).normalize();
    const q = new THREE.Quaternion().setFromUnitVectors(UP_VEC, normal);
    return { pos: normal.multiplyScalar(radius + 0.15), quat: q };
  }, [lat, lon, radius]);

  return (
    <group position={pos} quaternion={quat}>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.08, 0]}>
        <ringGeometry args={[0.65, 1.05, 32]} />
        <meshBasicMaterial color="#38bdf8" side={THREE.DoubleSide} transparent opacity={0.95} />
      </mesh>
      <mesh position={[0, 1.2, 0]}>
        <cylinderGeometry args={[0.08, 0.12, 2.2, 12]} />
        <meshBasicMaterial color="#38bdf8" />
      </mesh>
      <mesh position={[0, 2.55, 0]}>
        <octahedronGeometry args={[0.45, 0]} />
        <meshStandardMaterial color="#38bdf8" emissive="#0ea5e9" emissiveIntensity={1.6} roughness={0.2} />
      </mesh>
    </group>
  );
};

const ChunkSelectionPointer: React.FC<{ position: [number, number, number] }> = ({ position }) => (
  <group position={position}>
    <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.18, 0]}>
      <ringGeometry args={[0.9, 1.45, 32]} />
      <meshBasicMaterial color="#38bdf8" side={THREE.DoubleSide} transparent opacity={0.92} />
    </mesh>
    <mesh position={[0, 1.6, 0]}>
      <cylinderGeometry args={[0.1, 0.14, 3.0, 12]} />
      <meshBasicMaterial color="#38bdf8" />
    </mesh>
    <mesh position={[0, 3.35, 0]}>
      <octahedronGeometry args={[0.55, 0]} />
      <meshStandardMaterial color="#38bdf8" emissive="#0ea5e9" emissiveIntensity={1.6} roughness={0.2} />
    </mesh>
  </group>
);

const RotatingGroup: React.FC<{
  autoSpin: boolean;
  groupRef: React.RefObject<THREE.Group | null>;
  children: React.ReactNode;
}> = ({ autoSpin, groupRef, children }) => {
  useFrame((_, delta) => {
    if (autoSpin && groupRef.current) {
      groupRef.current.rotation.y += delta * 0.22;
    }
  });
  return <group ref={groupRef}>{children}</group>;
};

function sampleChunkFloorWorldY(chunk: VoxelChunkSummary, wx: number, wz: number): number {
  const fx = wx + chunk.halfX + 0.5;
  const fz = wz + chunk.halfZ + 0.5;
  const x0 = Math.max(0, Math.min(chunk.dimX - 1, Math.floor(fx)));
  const x1 = Math.max(0, Math.min(chunk.dimX - 1, x0 + 1));
  const z0 = Math.max(0, Math.min(chunk.dimZ - 1, Math.floor(fz)));
  const z1 = Math.max(0, Math.min(chunk.dimZ - 1, z0 + 1));
  const tx = Math.max(0, Math.min(1, fx - Math.floor(fx)));
  const tz = Math.max(0, Math.min(1, fz - Math.floor(fz)));

  const h00 = chunk.solidHeights[z0 * chunk.dimX + x0] ?? 4;
  const h10 = chunk.solidHeights[z0 * chunk.dimX + x1] ?? 4;
  const h01 = chunk.solidHeights[z1 * chunk.dimX + x0] ?? 4;
  const h11 = chunk.solidHeights[z1 * chunk.dimX + x1] ?? 4;
  const hTop = h00 + (h10 - h00) * tx;
  const hBot = h01 + (h11 - h01) * tx;
  return hTop + (hBot - hTop) * tz;
}

const VoxelCameraRig: React.FC<{
  subMode: VoxelSubMode;
  voxelChunk: VoxelChunkSummary | null;
  isSectorLoading: boolean;
  surfaceModel: PlanetarySurfaceModel;
  globeRadius: number;
  autoLod: boolean;
  currentLod: number;
  verticalBoxIdx: number;
  onChangeLod: (lod: number) => void;
  onChangeVerticalBox: (box: number) => void;
  onAutoExitToPlanet: () => void;
  onEdgeCrossSwap: (newCoords: { lat: number; lon: number }) => void;
  onAltitudeUpdate: (info: { aglM: number; aslM: number }) => void;
}> = ({
  subMode,
  voxelChunk,
  isSectorLoading,
  surfaceModel,
  globeRadius,
  autoLod,
  currentLod,
  verticalBoxIdx,
  onChangeLod,
  onChangeVerticalBox,
  onAutoExitToPlanet,
  onEdgeCrossSwap,
  onAltitudeUpdate,
}) => {
  const controlsRef = useRef<OrbitControlsImpl | null>(null);
  const { camera } = useThree();
  const keysRef = useRef<Set<string>>(new Set());
  const forwardVec = useMemo(() => new THREE.Vector3(), []);
  const rightVec = useMemo(() => new THREE.Vector3(), []);
  const prevChunkRef = useRef<VoxelChunkSummary | null>(null);
  const prevSeedRef = useRef<number>(surfaceModel.seed);
  const appliedChunkKeyRef = useRef<string>('');
  const swapCooldownRef = useRef<number>(0);
  const lodCooldownRef = useRef<number>(0);
  const altEmitTimerRef = useRef<number>(0);
  const isOrbitDraggingRef = useRef<boolean>(false);
  const lastOrbitDistRef = useRef<number>(4.0);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      keysRef.current.add(e.code);
    };
    const onKeyUp = (e: KeyboardEvent) => {
      keysRef.current.delete(e.code);
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, []);

  // Place camera on initial entry or seamlessly map live physical position onto newly streamed chunk
  useEffect(() => {
    const ctrl = controlsRef.current;
    if (!ctrl) return;
    if (prevSeedRef.current !== surfaceModel.seed) {
      prevSeedRef.current = surfaceModel.seed;
      prevChunkRef.current = null;
      appliedChunkKeyRef.current = '';
    }
    if (subMode === 'chunk' && voxelChunk) {
      const chunkKey = `${surfaceModel.seed}_${voxelChunk.centerLatCentideg}_${voxelChunk.centerLonCentideg}_${voxelChunk.lodLevel}_${voxelChunk.verticalBoxIdx}`;
      if (appliedChunkKeyRef.current === chunkKey) return;
      appliedChunkKeyRef.current = chunkKey;

      const prevChunk = prevChunkRef.current;
      prevChunkRef.current = voxelChunk;

      if (prevChunk) {
        // Compute camera's exact live physical (lat, lon) in the previous chunk at swap arrival time
        const physLat = prevChunk.centerLatCentideg / 100 - camera.position.z * prevChunk.stepDeg;
        let physLon = prevChunk.centerLonCentideg / 100 + camera.position.x * prevChunk.stepDeg;
        if (physLon > 180) physLon -= 360;
        if (physLon < -180) physLon += 360;

        let dLon = physLon - voxelChunk.centerLonCentideg / 100;
        if (dLon > 180) dLon -= 360;
        if (dLon < -180) dLon += 360;

        const newCamX = dLon / voxelChunk.stepDeg;
        const newCamZ = (voxelChunk.centerLatCentideg / 100 - physLat) / voxelChunk.stepDeg;

        if (Math.abs(newCamX) <= voxelChunk.halfX && Math.abs(newCamZ) <= voxelChunk.halfZ) {
          const lookOffset = ctrl.target.clone().sub(camera.position);
          camera.position.x = newCamX;
          camera.position.z = newCamZ;
          const floorY = sampleChunkFloorWorldY(voxelChunk, newCamX, newCamZ);
          if (camera.position.y < floorY + 2.0) camera.position.y = floorY + 2.0;
          ctrl.target.copy(camera.position).add(lookOffset);
          ctrl.update();
          return;
        }
      }

      const centerFloorY = sampleChunkFloorWorldY(voxelChunk, 0, 0);
      const spawnY = Math.max(centerFloorY, voxelChunk.hasLiquid ? voxelChunk.seaLevelWorldY : centerFloorY);
      camera.position.set(0, spawnY + 4.5, 0);
      ctrl.target.set(0, spawnY + 3.8, -4.0);
      ctrl.update();
    } else if (subMode === 'planet') {
      appliedChunkKeyRef.current = '';
      prevChunkRef.current = null;
      camera.position.set(globeRadius * 1.75, globeRadius * 0.9, globeRadius * 1.75);
      ctrl.target.set(0, 0, 0);
      ctrl.update();
    }
  }, [
    subMode,
    surfaceModel.seed,
    voxelChunk?.centerLatCentideg,
    voxelChunk?.centerLonCentideg,
    voxelChunk?.lodLevel,
    voxelChunk?.verticalBoxIdx,
    globeRadius,
    camera,
  ]);

  useFrame((_, delta) => {
    const ctrl = controlsRef.current;
    if (!ctrl) return;
    if (swapCooldownRef.current > 0) {
      swapCooldownRef.current = Math.max(0, swapCooldownRef.current - delta);
    }
    if (lodCooldownRef.current > 0) {
      lodCooldownRef.current = Math.max(0, lodCooldownRef.current - delta);
    }

    // WASD + R/F (Up/Down altitude) movement in chunk mode
    if (subMode === 'chunk' && voxelChunk && keysRef.current.size > 0) {
      const speed = (keysRef.current.has('ShiftLeft') || keysRef.current.has('ShiftRight') ? 30 : 15) * Math.min(0.05, delta);
      camera.getWorldDirection(forwardVec);
      forwardVec.y = 0;
      if (forwardVec.lengthSq() > 1e-5) forwardVec.normalize();
      rightVec.crossVectors(forwardVec, camera.up).normalize();

      const move = new THREE.Vector3();
      if (keysRef.current.has('KeyW') || keysRef.current.has('ArrowUp')) move.addScaledVector(forwardVec, speed);
      if (keysRef.current.has('KeyS') || keysRef.current.has('ArrowDown')) move.addScaledVector(forwardVec, -speed);
      if (keysRef.current.has('KeyD') || keysRef.current.has('ArrowRight')) move.addScaledVector(rightVec, speed);
      if (keysRef.current.has('KeyA') || keysRef.current.has('ArrowLeft')) move.addScaledVector(rightVec, -speed);
      if (keysRef.current.has('KeyR')) move.y += speed * 0.85;
      if (keysRef.current.has('KeyF')) move.y -= speed * 0.85;

      if (move.lengthSq() > 0) {
        camera.position.add(move);
        ctrl.target.add(move);
      }
    }

    if (subMode === 'chunk' && voxelChunk) {
      const floorY = sampleChunkFloorWorldY(voxelChunk, camera.position.x, camera.position.z);
      const minCamY = floorY + 2.0;
      const maxCamY = 275;
      if (camera.position.y < minCamY) {
        const lift = minCamY - camera.position.y;
        camera.position.y = minCamY;
        ctrl.target.y += lift * 0.65;
      } else if (camera.position.y > maxCamY) {
        camera.position.y = maxCamY;
      }

      // Vertical box auto-swapping as camera flies up or down through altitude layers
      if (!isSectorLoading && swapCooldownRef.current === 0) {
        if (camera.position.y > voxelChunk.worldBaseY + voxelChunk.dimY - 10) {
          if (verticalBoxIdx < 5) {
            swapCooldownRef.current = 0.35;
            onChangeVerticalBox(verticalBoxIdx + 1);
            return;
          } else {
            swapCooldownRef.current = 0.5;
            onAutoExitToPlanet();
            return;
          }
        } else if (camera.position.y < voxelChunk.worldBaseY + 10 && verticalBoxIdx > -1) {
          swapCooldownRef.current = 0.35;
          onChangeVerticalBox(verticalBoxIdx - 1);
          return;
        }
      }

      // Compute & report physical altitude (AGL & ASL in meters)
      altEmitTimerRef.current += delta;
      if (altEmitTimerRef.current >= 0.12) {
        altEmitTimerRef.current = 0;
        const spanKm = Math.max(2, (surfaceModel.maxElevationKm ?? 10) - (surfaceModel.minElevationKm ?? -5));
        const metersPerVoxelY = (spanKm * 1000) / 64;
        const aglM = Math.max(0, Math.round((camera.position.y - floorY) * metersPerVoxelY));
        const seaRefY = voxelChunk.seaLevelWorldY;
        const aslM = Math.round((camera.position.y - seaRefY) * metersPerVoxelY);
        onAltitudeUpdate({ aglM, aslM });
      }

      const targetFloorY = sampleChunkFloorWorldY(voxelChunk, ctrl.target.x, ctrl.target.z);
      if (ctrl.target.y < targetFloorY - 2.0) {
        ctrl.target.y = targetFloorY - 2.0;
      }

      const recenterAtCamera = (targetLod: number) => {
        // Compute the camera's exact physical (lat, lon) in the world
        const physLat = voxelChunk.centerLatCentideg / 100 - camera.position.z * voxelChunk.stepDeg;
        let physLon = voxelChunk.centerLonCentideg / 100 + camera.position.x * voxelChunk.stepDeg;
        if (physLon > 180) physLon -= 360;
        if (physLon < -180) physLon += 360;

        const nextLatCd = Math.max(-8900, Math.min(8900, degToCentideg(physLat)));
        const nextLonCd = degToCentideg(physLon);
        if (targetLod !== currentLod) {
          onChangeLod(targetLod);
        }
        if (nextLatCd !== voxelChunk.centerLatCentideg || nextLonCd !== voxelChunk.centerLonCentideg) {
          onEdgeCrossSwap({
            lat: centidegToDeg(nextLatCd),
            lon: centidegToDeg(nextLonCd),
          });
        }
      };

      // Keep the loaded chunk centered on the camera's physical 1st-person location (skip mid-drag or loading)
      const recenterDist = voxelChunk.halfX * 0.42;
      if (
        !isSectorLoading &&
        !isOrbitDraggingRef.current &&
        swapCooldownRef.current === 0 &&
        (Math.abs(camera.position.x) > recenterDist || Math.abs(camera.position.z) > recenterDist)
      ) {
        swapCooldownRef.current = 0.35;
        recenterAtCamera(currentLod);
        return;
      }

      // Auto-LOD refinement: only evaluate on movement/altitude/zoom changes, never from pure camera rotation
      const orbitDist = camera.position.distanceTo(ctrl.target);
      const zoomChanged = Math.abs(orbitDist - lastOrbitDistRef.current) > 0.35;
      if (zoomChanged) {
        lastOrbitDistRef.current = orbitDist;
      }
      const isTranslating = keysRef.current.size > 0;

      if (
        autoLod &&
        !isSectorLoading &&
        !isOrbitDraggingRef.current &&
        (isTranslating || zoomChanged) &&
        lodCooldownRef.current === 0
      ) {
        const camAlt = camera.position.y - floorY;
        let desiredLod = currentLod;
        if (currentLod === 0 && camAlt < 10.5) desiredLod = 1;
        else if (currentLod === 1 && camAlt < 5.0) desiredLod = 2;
        else if (currentLod === 2 && camAlt > 8.5) desiredLod = 1;
        else if (currentLod === 1 && camAlt > 17.0) desiredLod = 0;

        if (desiredLod !== currentLod) {
          lodCooldownRef.current = 0.85;
          recenterAtCamera(desiredLod);
        }
      }
    } else if (subMode === 'planet') {
      const minDist = globeRadius + 2.5;
      if (camera.position.length() < minDist) {
        camera.position.setLength(minDist);
      }
    }
  });

  return (
    <OrbitControls
      ref={controlsRef}
      enableDamping
      dampingFactor={0.08}
      minDistance={subMode === 'planet' ? globeRadius * 1.15 : 1.5}
      maxDistance={subMode === 'planet' ? globeRadius * 5.0 : 120}
      onStart={() => {
        isOrbitDraggingRef.current = true;
      }}
      onEnd={() => {
        isOrbitDraggingRef.current = false;
      }}
    />
  );
};

export const VoxelSurfaceView: React.FC<VoxelSurfaceViewProps> = ({
  surfaceModel,
  pixelBuffer,
  planetCtx,
  planet,
  moon,
  selectedCoords,
  onSelectCoords,
  isFullscreen = false,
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
  const [hoverInfo, setHoverInfo] = useState<HoverInfo | null>(null);
  const [chunkPinPos, setChunkPinPos] = useState<[number, number, number] | null>(null);
  const [altitudeInfo, setAltitudeInfo] = useState<{ aglM: number; aslM: number }>({ aglM: 800, aslM: 1200 });
  const [activeSector, setActiveSector] = useState<CachedSectorEntry | null>(null);
  const [isStreamingSector, setIsStreamingSector] = useState<boolean>(false);
  const [cachedSectorCount, setCachedSectorCount] = useState<number>(0);
  const [workerCount, setWorkerCount] = useState<number>(0);
  const [planetCtxVersion, setPlanetCtxVersion] = useState<number>(0);
  const groupRef = useRef<THREE.Group | null>(null);
  const sectorCacheRef = useRef<Map<string, CachedSectorEntry>>(new Map());
  const workerPoolRef = useRef<VoxelSectorWorkerPool | null>(null);

  useEffect(() => {
    const pool = new VoxelSectorWorkerPool();
    workerPoolRef.current = pool;
    setWorkerCount(pool.getWorkerCount());
    const cache = sectorCacheRef.current;
    return () => {
      pool.dispose();
      workerPoolRef.current = null;
      cache.forEach(disposeCachedSector);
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

  // Sync active planet context to all Web Workers and invalidate stale cached sectors
  useEffect(() => {
    const pool = workerPoolRef.current;
    if (!pool) return;
    sectorCacheRef.current.forEach(disposeCachedSector);
    sectorCacheRef.current.clear();
    setActiveSector(null);
    setCachedSectorCount(0);
    pool.setPlanetContext(surfaceModel, pixelBuffer, planetCtx, planet, moon);
    setPlanetCtxVersion((v) => v + 1);
  }, [surfaceModel, pixelBuffer, planetCtx, planet, moon]);

  // Async Web Worker sector streaming + background prefetch of adjacent vertical boxes & cardinal tiles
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
      const targets: Array<{ latCd: number; lonCd: number; boxIdx: number }> = [];

      if (verticalBoxIdx < 5) targets.push({ latCd: snappedLatCd, lonCd: snappedLonCd, boxIdx: verticalBoxIdx + 1 });
      if (verticalBoxIdx > -1) targets.push({ latCd: snappedLatCd, lonCd: snappedLonCd, boxIdx: verticalBoxIdx - 1 });

      const wrapLonCd = (cd: number) => {
        if (cd > 18000) return cd - 36000;
        if (cd < -18000) return cd + 36000;
        return cd;
      };
      targets.push({ latCd: Math.max(-8900, Math.min(8900, snappedLatCd + strideCd)), lonCd: snappedLonCd, boxIdx: verticalBoxIdx });
      targets.push({ latCd: Math.max(-8900, Math.min(8900, snappedLatCd - strideCd)), lonCd: snappedLonCd, boxIdx: verticalBoxIdx });
      targets.push({ latCd: snappedLatCd, lonCd: wrapLonCd(snappedLonCd + strideCd), boxIdx: verticalBoxIdx });
      targets.push({ latCd: snappedLatCd, lonCd: wrapLonCd(snappedLonCd - strideCd), boxIdx: verticalBoxIdx });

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
          .then((entry) => {
            if (!entry || cancelled) {
              if (entry) disposeCachedSector(entry);
              return;
            }
            storeSectorInLru(cache, nKey, entry, cacheKey);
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
      .then((entry) => {
        if (!entry) {
          if (!cancelled) setIsStreamingSector(false);
          return;
        }
        if (cancelled) {
          storeSectorInLru(cache, cacheKey, entry);
          setCachedSectorCount(cache.size);
          return;
        }
        storeSectorInLru(cache, cacheKey, entry, cacheKey);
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
  const chunkMeshes = activeSector;

  const globeTextures = useMemo(() => {
    return build2DGlobeTextures(surfaceModel, pixelBuffer);
  }, [surfaceModel, pixelBuffer]);

  useEffect(() => {
    return () => {
      globeTextures.surfaceMap.dispose();
      globeTextures.bumpMap.dispose();
      globeTextures.cloudMap.dispose();
    };
  }, [globeTextures]);

  const dominantBiome = useMemo(() => {
    return samplePixelBiomeAtLatLon(
      selectedCoords.lat,
      selectedCoords.lon,
      pixelBuffer,
      planetCtx,
      true
    );
  }, [selectedCoords.lat, selectedCoords.lon, pixelBuffer, planetCtx]);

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
        const lonCd = degToCentideg(e.uv.x * 360 - 180);
        const latCd = degToCentideg(e.uv.y * 180 - 90);
        return { latCd, lonCd };
      }
      return null;
    }
    if (!voxelChunk) return null;
    const pt = e.point.clone();
    if (groupRef.current) {
      groupRef.current.worldToLocal(pt);
    }
    const latCd = Math.max(
      -8900,
      Math.min(8900, Math.round(voxelChunk.centerLatCentideg - pt.z * voxelChunk.stepCentideg))
    );
    const lonCd = Math.round(voxelChunk.centerLonCentideg + pt.x * voxelChunk.stepCentideg);
    return { latCd, lonCd };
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

  const handleGlobeClick = (e: ThreeEvent<MouseEvent>) => {
    if (e.delta > 4) return; // Ignore drag-releases when rotating the globe
    e.stopPropagation();
    const hit = resolveHitCoordsCentideg(e);
    if (hit) {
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
    }
  };

  const totalTris =
    (chunkMeshes?.solid?.triangleCount ?? 0) +
    (chunkMeshes?.emissive?.triangleCount ?? 0) +
    (chunkMeshes?.clouds?.triangleCount ?? 0);

  const skyLighting = useMemo(() => {
    return computeAtmoSkyAndLighting(planet, moon, surfaceModel);
  }, [planet, moon, surfaceModel]);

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
      {/* Voxel Toolbar (floating bottom dock in fullscreen) */}
      <div
        className={
          isFullscreen
            ? 'fixed bottom-3 left-1/2 -translate-x-1/2 z-[100000] flex flex-wrap items-center justify-center gap-2 bg-[#0c121e]/85 backdrop-blur-md border border-slate-700/80 rounded-xl px-3 py-1.5 text-[11px] font-mono shadow-2xl'
            : 'flex flex-wrap items-center justify-between gap-2 bg-[#0c121e] border border-slate-800 rounded-lg px-2.5 py-1.5 text-[11px] font-mono'
        }
      >
        <div className="flex items-center gap-1.5 flex-wrap">
          <button
            type="button"
            onClick={() => {
              if (verticalBoxIdx >= 5) setVerticalBoxIdx(0);
              setSubMode('chunk');
            }}
            className={`px-2.5 py-1 rounded border font-bold flex items-center gap-1.5 cursor-pointer transition ${
              subMode === 'chunk'
                ? 'bg-emerald-950/90 border-emerald-400 text-emerald-200'
                : 'bg-slate-900 border-slate-700 text-slate-400 hover:text-slate-200'
            }`}
          >
            <Layers className="w-3.5 h-3.5" />
            Voxel 100²×64 (Box {verticalBoxIdx} • LOD {lodLevel} • {displayLatLabel}, {displayLonLabel})
          </button>
          <button
            type="button"
            onClick={() => setSubMode('planet')}
            className={`px-2.5 py-1 rounded border font-bold flex items-center gap-1.5 cursor-pointer transition ${
              subMode === 'planet'
                ? 'bg-violet-950/90 border-violet-400 text-violet-200'
                : 'bg-slate-900 border-slate-700 text-slate-400 hover:text-slate-200'
            }`}
          >
            <Globe className="w-3.5 h-3.5" />
            3D Globe (2D Surface)
          </button>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {subMode === 'chunk' && (
            <>
              <div className="flex items-center gap-1 bg-slate-900 border border-slate-700 rounded px-1.5 py-0.5">
                <span className="text-[10px] text-slate-400">MESH:</span>
                <button
                  type="button"
                  onClick={() => setSmoothPasses(3)}
                  className={`px-1.5 py-0.5 rounded text-[10px] cursor-pointer ${
                    smoothPasses > 0 ? 'bg-sky-600 text-white font-bold' : 'text-slate-400 hover:text-white'
                  }`}
                >
                  Smoothed
                </button>
                <button
                  type="button"
                  onClick={() => setSmoothPasses(0)}
                  className={`px-1.5 py-0.5 rounded text-[10px] cursor-pointer ${
                    smoothPasses === 0 ? 'bg-amber-600 text-white font-bold' : 'text-slate-400 hover:text-white'
                  }`}
                >
                  Blocky
                </button>
              </div>

              <div className="flex items-center gap-1 bg-slate-900 border border-slate-700 rounded px-1.5 py-0.5">
                <Box className="w-3 h-3 text-emerald-400" />
                <span className="text-[10px] text-slate-400">LOD:</span>
                <button
                  type="button"
                  onClick={() => setAutoLod((a) => !a)}
                  className={`px-1.5 py-0.5 rounded text-[10px] cursor-pointer ${
                    autoLod ? 'bg-sky-600 text-white font-bold' : 'text-slate-400 hover:text-white'
                  }`}
                >
                  Auto
                </button>
                {[
                  { label: '1.0°', l: 0 },
                  { label: '0.5°', l: 1 },
                  { label: '0.2°', l: 2 },
                ].map((opt) => (
                  <button
                    key={opt.l}
                    type="button"
                    onClick={() => {
                      setAutoLod(false);
                      setLodLevel(opt.l);
                    }}
                    className={`px-1.5 py-0.5 rounded text-[10px] cursor-pointer ${
                      lodLevel === opt.l
                        ? 'bg-emerald-600 text-white font-bold'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </>
          )}

          <button
            type="button"
            onClick={() => setIncludeClouds((c) => !c)}
            className={`px-2 py-1 rounded border font-bold flex items-center gap-1 cursor-pointer transition ${
              includeClouds
                ? 'bg-sky-950/80 border-sky-500 text-sky-200'
                : 'bg-slate-900 border-slate-700 text-slate-400'
            }`}
          >
            <Cloud className="w-3 h-3" />
            Clouds
          </button>

          <button
            type="button"
            onClick={() => setAutoSpin((s) => !s)}
            className={`px-2 py-1 rounded border font-bold flex items-center gap-1 cursor-pointer transition ${
              autoSpin
                ? 'bg-amber-950/80 border-amber-500 text-amber-200'
                : 'bg-slate-900 border-slate-700 text-slate-400'
            }`}
          >
            {autoSpin ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
            Spin
          </button>

          {subMode === 'chunk' && (
            <button
              type="button"
              onClick={() => setShowTexturesModal((v) => !v)}
              className={`px-2 py-1 rounded border font-bold flex items-center gap-1 cursor-pointer transition ${
                showTexturesModal
                  ? 'bg-teal-950/80 border-teal-400 text-teal-200'
                  : 'bg-slate-900 border-slate-700 text-slate-300 hover:text-white'
              }`}
              title="Customize or upload textures for each voxel block type (public/assets/textures/voxels/)"
            >
              <ImageIcon className="w-3 h-3" />
              Block Textures
            </button>
          )}
        </div>
      </div>

      {/* 3D Canvas */}
      <div
        className={`relative w-full bg-[#050811] overflow-hidden ${
          isFullscreen ? 'w-screen h-screen border-0 rounded-none' : 'h-[450px] rounded-lg border border-slate-800'
        }`}
      >
        <Canvas
          key={`${subMode}`}
          camera={{ position: [camDist * 0.72, camDist * 0.44, camDist * 0.72], fov: 45, near: 0.5, far: 1600 }}
          dpr={[1, 2]}
        >
          <PlanetarySkyDome
            surfaceModel={surfaceModel}
            skyLighting={skyLighting}
            pressureBar={pressureBar}
            mode={subMode}
            globeRadius={globeRadius}
          />

          <hemisphereLight
            args={[
              skyLighting.hemiSkyHex,
              skyLighting.hemiGroundHex,
              0.55 + skyLighting.atmoDensity * 0.25,
            ]}
          />
          <ambientLight intensity={0.18 + skyLighting.atmoDensity * 0.14} color={skyLighting.hemiSkyHex} />
          <directionalLight
            position={[110, 84, 90]}
            intensity={1.95}
            color={skyLighting.sunLightHex}
          />
          <directionalLight position={[-65, -35, -55]} intensity={0.22 + skyLighting.atmoDensity * 0.18} color={skyLighting.horizonHex} />

          <RotatingGroup autoSpin={autoSpin} groupRef={groupRef}>
            {subMode === 'planet' ? (
              <>
                <mesh
                  onPointerMove={handlePointerMove}
                  onPointerOut={() => setHoverInfo(null)}
                  onClick={handleGlobeClick}
                >
                  <sphereGeometry args={[globeRadius, 128, 96]} />
                  <meshStandardMaterial
                    map={globeTextures.surfaceMap}
                    bumpMap={globeTextures.bumpMap}
                    bumpScale={surfaceModel.isNoSurface ? 0.05 : 0.45}
                    roughness={surfaceModel.isNoSurface ? 0.92 : surfaceModel.hasLiquid ? 0.65 : 0.88}
                    metalness={0.05}
                  />
                </mesh>

                {includeClouds && surfaceModel.cloudOpacity > 0.04 && (
                  <mesh>
                    <sphereGeometry args={[globeRadius + 0.35, 96, 64]} />
                    <meshStandardMaterial
                      map={globeTextures.cloudMap}
                      transparent
                      opacity={0.85}
                      roughness={0.95}
                      depthWrite={false}
                    />
                  </mesh>
                )}

                <GlobeSelectionPointer
                  lat={selectedCoords.lat}
                  lon={selectedCoords.lon}
                  radius={globeRadius}
                />
              </>
            ) : (
              voxelChunk && (
                <>
                  {chunkMeshes?.solid && (
                    <mesh
                      geometry={chunkMeshes.solid.geometry}
                      onPointerMove={handlePointerMove}
                      onPointerOut={() => setHoverInfo(null)}
                      onClick={handleGlobeClick}
                    >
                      <meshStandardMaterial
                        key={`solid-mat-${texVersion}-${useBiomeTint ? 'tint' : 'raw'}`}
                        vertexColors={useBiomeTint}
                        map={voxelChunk.isNoSurface ? undefined : voxelBlockAtlas || biomeTextures.detailMap}
                        roughness={voxelChunk.isNoSurface ? 0.95 : 0.86}
                        metalness={0.04}
                      />
                    </mesh>
                  )}

                  {/* Low-Res Outer Horizon Terrain Skirt */}
                  {chunkMeshes?.outerSkirt && (
                    <mesh geometry={chunkMeshes.outerSkirt} onClick={handleGlobeClick}>
                      <meshStandardMaterial
                        vertexColors
                        map={voxelChunk.isNoSurface ? undefined : biomeTextures.detailMap}
                        roughness={voxelChunk.isNoSurface ? 0.95 : 0.9}
                        metalness={0.02}
                        side={THREE.DoubleSide}
                      />
                    </mesh>
                  )}

                  {chunkMeshes?.emissive && (
                    <mesh
                      geometry={chunkMeshes.emissive.geometry}
                      onPointerMove={handlePointerMove}
                      onPointerOut={() => setHoverInfo(null)}
                    >
                      <meshStandardMaterial
                        vertexColors
                        map={voxelBlockAtlas || biomeTextures.detailMap}
                        emissive="#ff4d00"
                        emissiveIntensity={1.25}
                        roughness={0.4}
                      />
                    </mesh>
                  )}

                  {voxelChunk.hasLiquid && (
                    <mesh
                      position={[-0.5, voxelChunk.seaLevelWorldY, -0.5]}
                      rotation={[-Math.PI / 2, 0, 0]}
                      onPointerMove={handlePointerMove}
                      onPointerOut={() => setHoverInfo(null)}
                    >
                      <planeGeometry args={[voxelChunk.dimX * 3.4, voxelChunk.dimZ * 3.4]} />
                      <meshStandardMaterial
                        color={voxelChunk.seaColorHex}
                        bumpMap={biomeTextures.waterBumpMap}
                        bumpScale={0.08}
                        transparent
                        opacity={0.62}
                        roughness={0.14}
                        metalness={0.22}
                        side={THREE.DoubleSide}
                      />
                    </mesh>
                  )}

                  {chunkMeshes?.clouds && (
                    <mesh geometry={chunkMeshes.clouds.geometry}>
                      <meshStandardMaterial
                        vertexColors
                        map={voxelBlockAtlas || undefined}
                        transparent
                        opacity={voxelChunk.isNoSurface ? 0.62 : 0.42}
                        roughness={0.96}
                        depthWrite={false}
                      />
                    </mesh>
                  )}

                  {chunkPinPos && <ChunkSelectionPointer position={chunkPinPos} />}
                </>
              )
            )}
          </RotatingGroup>

          <VoxelCameraRig
            subMode={subMode}
            voxelChunk={voxelChunk}
            isSectorLoading={isStreamingSector}
            surfaceModel={surfaceModel}
            globeRadius={globeRadius}
            autoLod={autoLod}
            currentLod={lodLevel}
            verticalBoxIdx={verticalBoxIdx}
            onChangeLod={setLodLevel}
            onChangeVerticalBox={setVerticalBoxIdx}
            onAutoExitToPlanet={() => setSubMode('planet')}
            onEdgeCrossSwap={onSelectCoords}
            onAltitudeUpdate={setAltitudeInfo}
          />
        </Canvas>

        {/* Live Hover HUD */}
        <div className="absolute top-2.5 left-2.5 pointer-events-none bg-slate-950/85 border border-slate-700/80 rounded-lg px-2.5 py-1.5 text-[11px] font-mono backdrop-blur-xs">
          {hoverInfo ? (
            <div className="flex items-center gap-2">
              <span
                className="w-3 h-3 rounded-xs border border-white/30 shrink-0"
                style={{ backgroundColor: hoverInfo.hex }}
              />
              <div>
                <div className="text-emerald-300 font-bold">{hoverInfo.biomeName}</div>
                <div className="text-[10px] text-slate-400">
                  {hoverInfo.latLabel}, {hoverInfo.lonLabel} • Texture: {biomeTextures.archetype}
                </div>
              </div>
            </div>
          ) : (
            <div className="flex items-center gap-1.5 text-slate-400">
              <Sparkles className="w-3.5 h-3.5 text-violet-400" />
              <span>
                {subMode === 'planet'
                  ? '2D-mapped 3D Globe • Click surface to inspect 1°×1° Voxel Chunk'
                  : `WASD Move • R/F Up/Down • ALT ${altitudeInfo.aglM.toLocaleString()}m AGL (${altitudeInfo.aslM >= 0 ? '+' : ''}${altitudeInfo.aslM.toLocaleString()}m ASL)`}
              </span>
            </div>
          )}
        </div>

        {/* Mesh Stats Badge */}
        <div className="absolute bottom-2.5 right-2.5 pointer-events-none flex items-center gap-2 bg-slate-950/85 border border-slate-800 rounded px-2 py-1 text-[10px] font-mono text-slate-400">
          {isStreamingSector && subMode === 'chunk' && (
            <span className="inline-flex items-center gap-1 text-emerald-300 animate-pulse">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
              Streaming...
            </span>
          )}
          <span>
            {subMode === 'planet'
              ? `2D Equirectangular Sphere (${pixelBuffer.width}×${pixelBuffer.height}) • Seed #${surfaceModel.seed}`
              : `100×64×100 • Box ${verticalBoxIdx} • LOD ${lodLevel} (${totalTris.toLocaleString()} tris) • ${cachedSectorCount} cached • ${workerCount > 0 ? `${workerCount}W` : 'sync'}`}
          </span>
        </div>

        {/* Custom Block Texture Uploader Popover */}
        {showTexturesModal && (
          <div className="absolute top-2.5 right-2.5 z-[100001] w-72 max-h-[75%] overflow-y-auto bg-slate-950/95 border border-teal-500/60 rounded-xl p-3 shadow-2xl font-mono text-[11px] backdrop-blur-md">
            <div className="flex items-center justify-between mb-2 pb-1.5 border-b border-slate-800">
              <span className="font-bold text-teal-300 flex items-center gap-1.5">
                <ImageIcon className="w-3.5 h-3.5" />
                Voxel Block Textures
              </span>
              <button
                type="button"
                onClick={() => setShowTexturesModal(false)}
                className="text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="flex items-center justify-between gap-2 mb-2">
              <p className="text-[10px] text-slate-400">
                Folder: <code className="text-teal-200">public/assets/textures/voxels/</code>
              </p>
              <button
                type="button"
                onClick={() => reloadVoxelFolderTextures(true)}
                className="px-2 py-0.5 rounded bg-sky-900/70 hover:bg-sky-800 border border-sky-600/60 text-sky-200 text-[10px] cursor-pointer shrink-0"
              >
                Reload Folder
              </button>
            </div>
            <label className="flex items-center gap-2 mb-2 text-[10px] text-slate-300 cursor-pointer bg-slate-900/70 border border-slate-800 rounded px-2 py-1">
              <input
                type="checkbox"
                checked={useBiomeTint}
                onChange={(e) => setUseBiomeTint(e.target.checked)}
                className="accent-teal-400"
              />
              <span>Tint textures with planet biome colors</span>
            </label>
            <div className="flex flex-col gap-1.5">
              {VOXEL_BLOCK_REGISTRY.map((b) => (
                <div
                  key={b.id}
                  className="flex items-center justify-between bg-slate-900/90 border border-slate-800 rounded px-2 py-1"
                >
                  <div>
                    <div className="text-slate-200 font-bold">{b.label}</div>
                    <div className="text-[9px] text-slate-500">{b.filename}</div>
                  </div>
                  <label className="px-2 py-0.5 rounded bg-teal-900/70 hover:bg-teal-800 border border-teal-600/60 text-teal-200 text-[10px] cursor-pointer flex items-center gap-1">
                    <Upload className="w-2.5 h-2.5" />
                    Upload
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) uploadCustomVoxelBlockTexture(b.id, f);
                      }}
                    />
                  </label>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
