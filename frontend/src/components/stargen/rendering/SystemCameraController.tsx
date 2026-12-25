/**
 * Smooth orbit/tracking/WASD-flight camera controller for SystemScene3D.
 */

import React, { useEffect, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib';
import * as THREE from 'three';
import { useOrbitKeyboardNav } from '../../../core/rendering/useOrbitKeyboardNav';
import { TrackpadOrbitControls } from '../../../core/rendering/TrackpadOrbitControls';
import type { System3DBlueprint } from '../generation/system3DLayoutGen';
import type { SelectedMapEntity } from '../types';
import type { System3DCameraPreset } from './systemSceneShared';

export const SystemCameraController: React.FC<{
  blueprint: System3DBlueprint;
  defaultDistance: number;
  cameraPreset: System3DCameraPreset;
  presetNonce: number;
  trackedTarget: SelectedMapEntity | null;
  bodyRefsMap: React.MutableRefObject<Map<string, THREE.Object3D>>;
  onClearTrack?: () => void;
}> = ({
  blueprint,
  defaultDistance,
  cameraPreset,
  presetNonce,
  trackedTarget,
  bodyRefsMap,
  onClearTrack,
}) => {
  const controlsRef = useRef<OrbitControlsImpl | null>(null);
  const { camera } = useThree();
  const targetCamPos = useRef<THREE.Vector3 | null>(null);
  const targetLookAt = useRef<THREE.Vector3 | null>(null);
  const lastTrackPos = useRef<THREE.Vector3>(new THREE.Vector3());
  const tmpPos = useRef<THREE.Vector3>(new THREE.Vector3());
  const tmpDelta = useRef<THREE.Vector3>(new THREE.Vector3());
  const tmpOffset = useRef<THREE.Vector3>(new THREE.Vector3());
  const trackInitialized = useRef<boolean>(false);
  const trackZoomTargetDist = useRef<number | null>(null);

  useOrbitKeyboardNav(controlsRef, {
    minSpeed: 0.015,
    maxSpeed: 240,
    yawSpeed: 1.35,
    onUserMove: () => {
      targetCamPos.current = null;
      targetLookAt.current = null;
      trackZoomTargetDist.current = null;
      if (trackedTarget && onClearTrack) onClearTrack();
    },
  });

  useEffect(() => {
    if (presetNonce === 0) return;
    const d = defaultDistance;
    const p: [number, number, number] =
      cameraPreset === 'top'
        ? [0, d * 1.15, 0.01]
        : cameraPreset === 'edge'
          ? [0, d * 0.08, d * 1.05]
          : [0, d * 0.56, d * 0.85];
    targetCamPos.current = new THREE.Vector3(p[0], p[1], p[2]);
    targetLookAt.current = new THREE.Vector3(0, 0, 0);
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

  useFrame((_, delta) => {
    const ctrl = controlsRef.current;
    if (!ctrl) return;
    const dt = Math.min(delta, 0.05);

    const camDist = camera.position.distanceTo(ctrl.target);
    const desiredNear = Math.max(0.00015, Math.min(0.5, camDist * 0.05));
    const desiredFar = Math.max(
      10000,
      camDist * 20,
      defaultDistance * 18,
      blueprint.maxExtentScene * 6.0
    );
    if (
      Math.abs(camera.near - desiredNear) / Math.max(1e-6, camera.near) > 0.15 ||
      Math.abs(camera.far - desiredFar) / Math.max(1e-6, camera.far) > 0.15
    ) {
      camera.near = desiredNear;
      camera.far = desiredFar;
      camera.updateProjectionMatrix();
    }

    if (targetCamPos.current && targetLookAt.current) {
      const k = 1 - Math.exp(-dt * 6.5);
      camera.position.lerp(targetCamPos.current, k);
      ctrl.target.lerp(targetLookAt.current, k);
      ctrl.update();
      if (camera.position.distanceTo(targetCamPos.current) < 0.6) {
        camera.position.copy(targetCamPos.current);
        ctrl.target.copy(targetLookAt.current);
        targetCamPos.current = null;
        targetLookAt.current = null;
        ctrl.update();
      }
      return;
    }

    if (trackedTarget) {
      const key =
        trackedTarget.kind === 'star'
          ? `s:${trackedTarget.starIdx}`
          : trackedTarget.kind === 'planet'
            ? `p:${trackedTarget.zoneIdx}:${trackedTarget.bodyIdx}`
            : trackedTarget.kind === 'moon'
              ? `m:${trackedTarget.zoneIdx}:${trackedTarget.bodyIdx}:${trackedTarget.moonIdx}`
              : trackedTarget.kind === 'station'
                ? trackedTarget.moonIdx !== undefined
                  ? `stm:${trackedTarget.zoneIdx}:${trackedTarget.bodyIdx}:${trackedTarget.moonIdx}`
                  : `st:${trackedTarget.zoneIdx}:${trackedTarget.bodyIdx}`
                : '';
      const obj = bodyRefsMap.current.get(key);
      if (obj) {
        obj.getWorldPosition(tmpPos.current);
        if (!trackInitialized.current) {
          trackInitialized.current = true;
          lastTrackPos.current.copy(tmpPos.current);
        }
        tmpDelta.current.subVectors(tmpPos.current, lastTrackPos.current);
        camera.position.add(tmpDelta.current);
        if (trackZoomTargetDist.current !== null) {
          const curDist = camera.position.distanceTo(tmpPos.current);
          const goalDist = trackZoomTargetDist.current;
          if (curDist > goalDist * 1.4) {
            tmpOffset.current.subVectors(camera.position, tmpPos.current);
            if (tmpOffset.current.lengthSq() < 1e-6) {
              tmpOffset.current.set(0, 0.56, 0.85).normalize();
            } else {
              tmpOffset.current.normalize();
            }
            const nextDist = curDist + (goalDist - curDist) * (1 - Math.exp(-dt * 5.5));
            camera.position.copy(tmpPos.current).addScaledVector(tmpOffset.current, nextDist);
          } else {
            trackZoomTargetDist.current = null;
          }
        }
        ctrl.target.lerp(tmpPos.current, 1 - Math.exp(-dt * 8));
        lastTrackPos.current.copy(tmpPos.current);
        ctrl.update();
      }
    }
  });

  return (
    <TrackpadOrbitControls
      ref={controlsRef}
      enableDamping
      dampingFactor={0.07}
      minDistance={0.0006}
      maxDistance={Math.max(4500, defaultDistance * 4.5)}
      onStart={() => {
        targetCamPos.current = null;
        targetLookAt.current = null;
        trackZoomTargetDist.current = null;
      }}
      onInteract={() => {
        targetCamPos.current = null;
        targetLookAt.current = null;
        trackZoomTargetDist.current = null;
      }}
    />
  );
};
