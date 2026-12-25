import React, { useEffect, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib';
import * as THREE from 'three';
import { useOrbitKeyboardNav } from '../../../core/rendering/useOrbitKeyboardNav';
import { TrackpadOrbitControls } from '../../../core/rendering/TrackpadOrbitControls';

export type Sector3DCameraPreset = 'oblique' | 'top' | 'edge';

export const SECTOR_PRESET_POSITIONS: Record<Sector3DCameraPreset, [number, number, number]> = {
  oblique: [0, 115, 145],
  top: [0, 200, 0.01],
  edge: [0, 14, 185],
};

export const SectorCameraController: React.FC<{
  cameraPreset: Sector3DCameraPreset;
  presetNonce: number;
  autoRotate: boolean;
}> = ({ cameraPreset, presetNonce, autoRotate }) => {
  const controlsRef = useRef<OrbitControlsImpl | null>(null);
  const { camera } = useThree();
  const targetCamPos = useRef<THREE.Vector3 | null>(null);
  const targetLookAt = useRef<THREE.Vector3>(new THREE.Vector3(0, 0, 0));

  useOrbitKeyboardNav(controlsRef, {
    onUserMove: () => {
      targetCamPos.current = null;
    },
  });

  useEffect(() => {
    if (presetNonce === 0) return;
    const p = SECTOR_PRESET_POSITIONS[cameraPreset];
    targetCamPos.current = new THREE.Vector3(p[0], p[1], p[2]);
  }, [cameraPreset, presetNonce]);

  useFrame((_, delta) => {
    const ctrl = controlsRef.current;
    if (!ctrl || !targetCamPos.current) return;
    const k = 1 - Math.exp(-delta * 6.5);
    camera.position.lerp(targetCamPos.current, k);
    ctrl.target.lerp(targetLookAt.current, k);
    ctrl.update();
    if (camera.position.distanceTo(targetCamPos.current) < 0.8) {
      camera.position.copy(targetCamPos.current);
      ctrl.target.copy(targetLookAt.current);
      targetCamPos.current = null;
      ctrl.update();
    }
  });

  return (
    <TrackpadOrbitControls
      ref={controlsRef}
      enableDamping
      dampingFactor={0.07}
      autoRotate={autoRotate}
      autoRotateSpeed={0.42}
      minDistance={18}
      maxDistance={560}
      onStart={() => {
        targetCamPos.current = null;
      }}
      onInteract={() => {
        targetCamPos.current = null;
      }}
    />
  );
};
