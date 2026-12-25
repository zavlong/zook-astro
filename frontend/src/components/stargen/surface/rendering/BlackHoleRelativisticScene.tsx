/**
 * Zook Astro — Real-Time Schwarzschild Ray-Marched Black Hole Shader (WebGPU TSL)
 *
 * Pure rendering layer backed by `createTSLBlackHoleRelativisticMaterial`.
 */

import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { createTSLBlackHoleRelativisticMaterial } from '../../../../core/rendering/webgpu';

export interface BlackHoleRelativisticSceneProps {
  autoSpin: boolean;
  starMass?: number;
}

const WORLD_TO_RS = 1.0 / 5.5;

export const BlackHoleRelativisticScene: React.FC<BlackHoleRelativisticSceneProps> = ({
  autoSpin,
  starMass = 10,
}) => {
  const { camera, size } = useThree();
  const timeRef = useRef<number>(0);

  const rightVec = useRef(new THREE.Vector3());
  const upVec = useRef(new THREE.Vector3());
  const fwdVec = useRef(new THREE.Vector3());

  const { geometry, handle } = useMemo(() => {
    const geo = new THREE.PlaneGeometry(2, 2);
    const matHandle = createTSLBlackHoleRelativisticMaterial({
      isSMBH: starMass >= 1000,
    });
    return { geometry: geo, handle: matHandle };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    handle.uniforms.isSMBH.value = starMass >= 1000 ? 1.0 : 0.0;
  }, [handle, starMass]);

  useEffect(() => {
    return () => {
      geometry.dispose();
      handle.dispose();
    };
  }, [geometry, handle]);

  useFrame((_, delta) => {
    if (autoSpin) {
      timeRef.current += Math.min(delta, 0.05) * 0.65;
    }

    camera.updateMatrixWorld();
    camera.matrixWorld.extractBasis(rightVec.current, upVec.current, fwdVec.current);
    // In Three.js, camera looks down its local -Z axis
    fwdVec.current.negate().normalize();
    rightVec.current.normalize();
    upVec.current.normalize();

    const u = handle.uniforms;
    u.camPos.value.copy(camera.position).multiplyScalar(WORLD_TO_RS);
    u.camRight.value.copy(rightVec.current);
    u.camUp.value.copy(upVec.current);
    u.camForward.value.copy(fwdVec.current);
    const fov = (camera as THREE.PerspectiveCamera).fov || 45;
    u.tanHalfFov.value = Math.tan(THREE.MathUtils.degToRad(fov * 0.5));
    u.aspect.value = size.width / Math.max(1, size.height);
    u.time.value = timeRef.current;
  });

  return <mesh geometry={geometry} material={handle.material} frustumCulled={false} renderOrder={-1} />;
};
