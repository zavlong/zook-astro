/**
 * Zook Astro — Voxel First-Person & Globe Camera Rig
 *
 * Rendering layer: handles OrbitControls, WASD+R/F flight, terrain collision,
 * live coordinate handoff across async worker swaps, Auto-LOD, and vertical box exits.
 */

import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib';
import * as THREE from 'three';
import type { PlanetarySurfaceModel } from '../data/surfaceModelData';
import type { VoxelChunkSummary, VoxelSubMode } from '../data/voxelData';
import { centidegToDeg, degToCentideg } from '../generation/voxelSurfaceGen';

export function sampleChunkFloorWorldY(chunk: VoxelChunkSummary, wx: number, wz: number): number {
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

export interface VoxelCameraRigProps {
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
}

export const VoxelCameraRig: React.FC<VoxelCameraRigProps> = ({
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
