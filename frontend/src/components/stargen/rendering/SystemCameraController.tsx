/**
 * Smooth floating-origin f64 orbit/tracking/WASD-flight camera controller for SystemScene3D.
 *
 * Maintains authoritative camera and orbit-target positions in JS float64 inside
 * `OrreryOriginStore`, while recentering the GPU `camera.position` to `(0, 0, 0)`
 * and `controls.target` to `targetWorldPos - cameraWorldPos` every frame so local
 * Pass 2 meshes and R3F raycasting operate around the floating origin with zero f32 drift.
 */

import React, { useEffect, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib';
import { useOrbitKeyboardNav } from '../../../core/rendering/useOrbitKeyboardNav';
import { TrackpadOrbitControls } from '../../../core/rendering/TrackpadOrbitControls';
import type { System3DBlueprint } from '../generation/system3DLayoutGen';
import type { SelectedMapEntity } from '../types';
import type { OrreryOriginStore, Vec3F64 } from './orreryFloatingOrigin';
import {
  type OrreryFrameBounds,
  getTrackedEntityKey,
  resetFrameBounds,
} from './orreryRenderPasses';
import type { System3DCameraPreset } from './systemSceneShared';

export const SystemCameraController: React.FC<{
  blueprint: System3DBlueprint;
  defaultDistance: number;
  cameraPreset: System3DCameraPreset;
  presetNonce: number;
  trackedTarget: SelectedMapEntity | null;
  originStore: OrreryOriginStore;
  frameBoundsRef: React.MutableRefObject<OrreryFrameBounds>;
  rtsControlMode?: boolean;
  onClearTrack?: () => void;
}> = ({
  blueprint,
  defaultDistance,
  cameraPreset,
  presetNonce,
  trackedTarget,
  originStore,
  frameBoundsRef,
  rtsControlMode = false,
  onClearTrack,
}) => {
  const controlsRef = useRef<OrbitControlsImpl | null>(null);
  const { camera, gl } = useThree();
  const edgePanVecRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const edgePanRightRef = useRef(new THREE.Vector3());
  const edgePanUpRef = useRef(new THREE.Vector3());

  useEffect(() => {
    if (!rtsControlMode) {
      edgePanVecRef.current.x = 0;
      edgePanVecRef.current.y = 0;
      return;
    }
    const dom = gl.domElement;
    if (!dom) return;
    const margin = 14;
    const onMove = (e: PointerEvent) => {
      if (e.buttons !== 0 || e.target !== dom) {
        edgePanVecRef.current.x = 0;
        edgePanVecRef.current.y = 0;
        return;
      }
      const rect = dom.getBoundingClientRect();
      let ex = 0;
      let ey = 0;
      if (e.clientX - rect.left < margin) ex = -1;
      else if (rect.right - e.clientX < margin) ex = 1;
      if (e.clientY - rect.top < margin) ey = 1;
      else if (rect.bottom - e.clientY < margin) ey = -1;
      edgePanVecRef.current.x = ex;
      edgePanVecRef.current.y = ey;
    };
    const onLeave = () => {
      edgePanVecRef.current.x = 0;
      edgePanVecRef.current.y = 0;
    };
    window.addEventListener('pointermove', onMove);
    dom.addEventListener('pointerleave', onLeave);
    return () => {
      window.removeEventListener('pointermove', onMove);
      dom.removeEventListener('pointerleave', onLeave);
    };
  }, [rtsControlMode, gl]);

  const initializedRef = useRef<boolean>(false);
  const targetCamWorld = useRef<Vec3F64 | null>(null);
  const targetLookAtWorld = useRef<Vec3F64 | null>(null);
  const lastTrackWorld = useRef<Vec3F64>({ x: 0, y: 0, z: 0 });
  const trackInitialized = useRef<boolean>(false);
  const trackZoomTargetDist = useRef<number | null>(null);

  useOrbitKeyboardNav(controlsRef, {
    minSpeed: 0.015,
    maxSpeed: 240,
    yawSpeed: 1.35,
    onUserMove: () => {
      targetCamWorld.current = null;
      targetLookAtWorld.current = null;
      trackZoomTargetDist.current = null;
      if (trackedTarget && onClearTrack) onClearTrack();
    },
  });

  // Reset floating-origin camera framing when a new star system blueprint mounts
  useEffect(() => {
    const d = defaultDistance;
    originStore.setCameraWorldPos(0, d * 0.56, d * 0.85);
    originStore.setTargetWorldPos(0, 0, 0);
    targetCamWorld.current = null;
    targetLookAtWorld.current = null;
    trackInitialized.current = false;
    trackZoomTargetDist.current = null;
    initializedRef.current = true;

    camera.position.set(0, 0, 0);
    const ctrl = controlsRef.current;
    if (ctrl) {
      ctrl.target.set(0, -d * 0.56, -d * 0.85);
      camera.lookAt(ctrl.target);
      ctrl.update();
      camera.position.set(0, 0, 0);
      ctrl.target.set(
        originStore.targetWorldPos.x - originStore.cameraWorldPos.x,
        originStore.targetWorldPos.y - originStore.cameraWorldPos.y,
        originStore.targetWorldPos.z - originStore.cameraWorldPos.z
      );
      camera.lookAt(ctrl.target);
    }
    camera.updateMatrixWorld();
  }, [blueprint, defaultDistance, originStore, camera]);

  useEffect(() => {
    if (presetNonce === 0) return;
    const d = defaultDistance;
    if (cameraPreset === 'top') {
      targetCamWorld.current = { x: 0, y: d * 1.15, z: 0.01 };
    } else if (cameraPreset === 'edge') {
      targetCamWorld.current = { x: 0, y: d * 0.08, z: d * 1.05 };
    } else {
      targetCamWorld.current = { x: 0, y: d * 0.56, z: d * 0.85 };
    }
    targetLookAtWorld.current = { x: 0, y: 0, z: 0 };
  }, [cameraPreset, presetNonce, defaultDistance]);

  useEffect(() => {
    trackInitialized.current = false;
    if (!trackedTarget) {
      trackZoomTargetDist.current = null;
      return;
    }
    let trackedRadius: number | null = null;
    if (trackedTarget.kind === 'star') {
      trackedRadius = blueprint.stars[trackedTarget.starIdx]?.visualRadius ?? null;
    } else if (trackedTarget.kind === 'planet') {
      const z = blueprint.zones.find((zn) => zn.zoneIdx === trackedTarget.zoneIdx);
      trackedRadius =
        z?.planets.find((pl) => pl.bodyIdx === trackedTarget.bodyIdx)?.visualRadius ?? null;
    } else if (trackedTarget.kind === 'moon') {
      const z = blueprint.zones.find((zn) => zn.zoneIdx === trackedTarget.zoneIdx);
      const p = z?.planets.find((pl) => pl.bodyIdx === trackedTarget.bodyIdx);
      trackedRadius =
        p?.moons.find((mn) => mn.moonIdx === trackedTarget.moonIdx)?.visualRadius ?? null;
    } else if (trackedTarget.kind === 'station') {
      const z = blueprint.zones.find((zn) => zn.zoneIdx === trackedTarget.zoneIdx);
      const p = z?.planets.find((pl) => pl.bodyIdx === trackedTarget.bodyIdx);
      if (trackedTarget.moonIdx !== undefined) {
        const mr =
          p?.moons.find((mn) => mn.moonIdx === trackedTarget.moonIdx)?.visualRadius ?? null;
        trackedRadius = mr !== null ? mr * 0.25 : null;
      } else {
        trackedRadius = p ? p.visualRadius * 0.25 : null;
      }
    }
    trackZoomTargetDist.current =
      trackedRadius !== null ? Math.max(0.005, trackedRadius * 6.0) : null;
  }, [trackedTarget, blueprint]);

  // Priority 1: runs after simulation (-5/-4/-3), OrbitControls damping (-1), and WASD (0),
  // and before body floating-origin projection & LOD (2) and two-pass render (3).
  useFrame((_, delta) => {
    const ctrl = controlsRef.current;
    if (!ctrl) return;

    resetFrameBounds(frameBoundsRef.current);
    originStore.resetSkySlots();

    const dt = Math.min(delta, 0.05);
    const camW = originStore.cameraWorldPos;
    const tgtW = originStore.targetWorldPos;

    if (!initializedRef.current) {
      initializedRef.current = true;
      const d = defaultDistance;
      originStore.setCameraWorldPos(0, d * 0.56, d * 0.85);
      originStore.setTargetWorldPos(0, 0, 0);
      camera.position.set(0, 0, 0);
      ctrl.target.set(tgtW.x - camW.x, tgtW.y - camW.y, tgtW.z - camW.z);
      camera.lookAt(ctrl.target);
      camera.updateMatrixWorld();
      return;
    }

    // 1. Absorb any local-frame camera/target movement from OrbitControls, Trackpad, or WASD into f64
    const prevCamX = camW.x;
    const prevCamY = camW.y;
    const prevCamZ = camW.z;
    originStore.setCameraWorldPos(
      prevCamX + camera.position.x,
      prevCamY + camera.position.y,
      prevCamZ + camera.position.z
    );
    originStore.setTargetWorldPos(
      prevCamX + ctrl.target.x,
      prevCamY + ctrl.target.y,
      prevCamZ + ctrl.target.z
    );

    // Optional RTS edge-pan (only when pointer is directly over the canvas edges)
    if (rtsControlMode && (edgePanVecRef.current.x !== 0 || edgePanVecRef.current.y !== 0)) {
      const dist = Math.hypot(tgtW.x - camW.x, tgtW.y - camW.y, tgtW.z - camW.z);
      const edgeAnchor =
        frameBoundsRef.current.hasLocalBody && Number.isFinite(frameBoundsRef.current.minSurfaceDist)
          ? Math.min(dist, Math.max(0.05, frameBoundsRef.current.minSurfaceDist * 1.35))
          : dist;
      const panSpeed = Math.max(0.05, edgeAnchor * 0.65) * dt;
      camera.updateMatrix();
      edgePanRightRef.current.setFromMatrixColumn(camera.matrix, 0);
      edgePanUpRef.current.setFromMatrixColumn(camera.matrix, 1);
      const dx = edgePanVecRef.current.x * panSpeed;
      const dy = edgePanVecRef.current.y * panSpeed;
      const mx = edgePanRightRef.current.x * dx + edgePanUpRef.current.x * dy;
      const my = edgePanRightRef.current.y * dx + edgePanUpRef.current.y * dy;
      const mz = edgePanRightRef.current.z * dx + edgePanUpRef.current.z * dy;
      camW.x += mx; camW.y += my; camW.z += mz;
      tgtW.x += mx; tgtW.y += my; tgtW.z += mz;
      targetCamWorld.current = null;
      targetLookAtWorld.current = null;
      if (trackedTarget && onClearTrack) onClearTrack();
    }

    // 2. Smooth f64 camera preset transitions
    if (targetCamWorld.current && targetLookAtWorld.current) {
      const k = 1 - Math.exp(-dt * 6.5);
      const tc = targetCamWorld.current;
      const tl = targetLookAtWorld.current;
      camW.x += (tc.x - camW.x) * k;
      camW.y += (tc.y - camW.y) * k;
      camW.z += (tc.z - camW.z) * k;
      tgtW.x += (tl.x - tgtW.x) * k;
      tgtW.y += (tl.y - tgtW.y) * k;
      tgtW.z += (tl.z - tgtW.z) * k;

      const rem = Math.hypot(tc.x - camW.x, tc.y - camW.y, tc.z - camW.z);
      if (rem < 0.6) {
        originStore.setCameraWorldPos(tc.x, tc.y, tc.z);
        originStore.setTargetWorldPos(tl.x, tl.y, tl.z);
        targetCamWorld.current = null;
        targetLookAtWorld.current = null;
      }
    } else if (trackedTarget) {
      // 3. Lockstep f64 target tracking directly from OrreryOriginStore (zero matrix lag)
      const key = getTrackedEntityKey(trackedTarget);
      const bodyPos = key ? originStore.getBodyWorldPos(key) : undefined;
      if (bodyPos) {
        if (!trackInitialized.current) {
          trackInitialized.current = true;
          lastTrackWorld.current.x = bodyPos.x;
          lastTrackWorld.current.y = bodyPos.y;
          lastTrackWorld.current.z = bodyPos.z;
        } else {
          const dtx = bodyPos.x - lastTrackWorld.current.x;
          const dty = bodyPos.y - lastTrackWorld.current.y;
          const dtz = bodyPos.z - lastTrackWorld.current.z;
          camW.x += dtx;
          camW.y += dty;
          camW.z += dtz;
          tgtW.x += dtx;
          tgtW.y += dty;
          tgtW.z += dtz;
          lastTrackWorld.current.x = bodyPos.x;
          lastTrackWorld.current.y = bodyPos.y;
          lastTrackWorld.current.z = bodyPos.z;
        }

        if (trackZoomTargetDist.current !== null) {
          const ox = camW.x - bodyPos.x;
          const oy = camW.y - bodyPos.y;
          const oz = camW.z - bodyPos.z;
          const curDist = Math.hypot(ox, oy, oz);
          const goalDist = trackZoomTargetDist.current;
          if (curDist > goalDist * 1.06) {
            let nx = 0;
            let ny = 0.56;
            let nz = 0.85;
            if (curDist > 1e-6) {
              nx = ox / curDist;
              ny = oy / curDist;
              nz = oz / curDist;
            } else {
              const inv = 1 / Math.hypot(nx, ny, nz);
              nx *= inv;
              ny *= inv;
              nz *= inv;
            }
            const logCur = Math.log(Math.max(1e-5, curDist));
            const logGoal = Math.log(Math.max(1e-5, goalDist));
            const nextDist = Math.exp(logCur + (logGoal - logCur) * (1 - Math.exp(-dt * 8.5)));
            camW.x = bodyPos.x + nx * nextDist;
            camW.y = bodyPos.y + ny * nextDist;
            camW.z = bodyPos.z + nz * nextDist;
          } else {
            trackZoomTargetDist.current = null;
          }
        }

        const errX = bodyPos.x - tgtW.x;
        const errY = bodyPos.y - tgtW.y;
        const errZ = bodyPos.z - tgtW.z;
        const errSq = errX * errX + errY * errY + errZ * errZ;
        if (errSq > 1e-12) {
          const k = 1 - Math.exp(-dt * 8);
          tgtW.x += errX * k;
          tgtW.y += errY * k;
          tgtW.z += errZ * k;
          const remX = bodyPos.x - tgtW.x;
          const remY = bodyPos.y - tgtW.y;
          const remZ = bodyPos.z - tgtW.z;
          if (remX * remX + remY * remY + remZ * remZ <= 1e-12) {
            tgtW.x = bodyPos.x;
            tgtW.y = bodyPos.y;
            tgtW.z = bodyPos.z;
          }
        } else {
          tgtW.x = bodyPos.x;
          tgtW.y = bodyPos.y;
          tgtW.z = bodyPos.z;
        }
      }
    }

    // 4. Re-center GPU camera to floating origin (0, 0, 0) with camera-relative orbit target
    camera.position.set(0, 0, 0);
    ctrl.target.set(tgtW.x - camW.x, tgtW.y - camW.y, tgtW.z - camW.z);
    camera.lookAt(ctrl.target);
    camera.updateMatrixWorld();
  }, 1);

  return (
    <TrackpadOrbitControls
      ref={controlsRef}
      enableDamping
      dampingFactor={0.07}
      zoomSpeedMultiplier={1.15}
      getZoomAnchorDist={() =>
        frameBoundsRef.current.hasLocalBody && Number.isFinite(frameBoundsRef.current.minSurfaceDist)
          ? Math.max(0.01, frameBoundsRef.current.minSurfaceDist * 1.35)
          : Infinity
      }
      minDistance={0.00025}
      maxDistance={Math.max(4500, defaultDistance * 4.5)}
      rtsControlMode={rtsControlMode}
      rtsDragAction="pan"
      onStart={() => {
        targetCamWorld.current = null;
        targetLookAtWorld.current = null;
        trackZoomTargetDist.current = null;
      }}
      onInteract={() => {
        targetCamWorld.current = null;
        targetLookAtWorld.current = null;
        trackZoomTargetDist.current = null;
      }}
      onUserPan={() => {
        if (trackedTarget && onClearTrack) onClearTrack();
      }}
    />
  );
};
