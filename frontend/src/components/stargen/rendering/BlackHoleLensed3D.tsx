/**
 * Zook Astro — Real-Time Schwarzschild Geodesic Gravitational Lensing Renderer
 *
 * Pure rendering layer: ray-marches curved null geodesics via WebGPU TSL
 * (`createTSLBlackHoleLensedMaterial`) inside a bounding sphere surrounding a
 * black hole so the accretion disk naturally bends over and under the event
 * horizon shadow, forms a crisp photon ring, exhibits relativistic Doppler
 * beaming and gravitational redshift, and stretches background starlight into
 * Einstein rings.
 */

import React, { useEffect, useMemo, useRef } from 'react';
import { ThreeEvent, useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { createTSLBlackHoleLensedMaterial } from '../../../core/rendering/webgpu';
import type { System3DStarSpec } from '../generation/system3DLayoutGen';
import type { SelectedMapEntity } from '../types';
import type { HoveredSystemBody } from './SystemScene3D';
import { RelativisticJetCones3D } from './RelativisticJetCones3D';

export interface BlackHoleLensed3DProps {
  spec: System3DStarSpec;
  isPlaying: boolean;
  dilationFactorRef?: React.MutableRefObject<number>;
  hoverPayload: HoveredSystemBody;
  onHoverBody: (body: HoveredSystemBody | null) => void;
  onSelectEntity: (entity: SelectedMapEntity) => void;
  onTrackEntity: (entity: SelectedMapEntity) => void;
}

const R_BOUND = 6.2;

// Shared module-level unit geometries (zero per-instance leaks)
const BH_LENS_VOLUME_GEO = new THREE.SphereGeometry(R_BOUND, 48, 36);
const BH_SHADOW_OCCLUDER_GEO = new THREE.SphereGeometry(1.02, 32, 24);
const BH_PICK_GEO = new THREE.SphereGeometry(1.15, 16, 12);

export const BlackHoleLensed3D: React.FC<BlackHoleLensed3DProps> = ({
  spec,
  isPlaying,
  dilationFactorRef,
  hoverPayload,
  onHoverBody,
  onSelectEntity,
  onTrackEntity,
}) => {
  const lensMeshRef = useRef<THREE.Mesh | null>(null);
  const tmpCamLocal = useRef(new THREE.Vector3());
  const tmpQuat = useRef(new THREE.Quaternion());
  const tmpMat4 = useRef(new THREE.Matrix4());

  const lensHandle = useMemo(
    () =>
      createTSLBlackHoleLensedMaterial({
        isSMBH: spec.isSMBH,
        isAccreting: spec.isAccretingBH,
        seed: spec.jetSeed * 0.17,
      }),
    [spec.isSMBH, spec.isAccretingBH, spec.jetSeed]
  );

  useEffect(() => () => lensHandle.dispose(), [lensHandle]);

  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.05);
    const dilation = dilationFactorRef?.current ?? 1;
    if (isPlaying) {
      lensHandle.uniforms.time.value += dt * (1.0 + Math.log2(Math.max(1, dilation)) * 0.45);
    } else {
      lensHandle.uniforms.time.value += dt * 0.35;
    }

    const mesh = lensMeshRef.current;
    if (!mesh) return;
    tmpCamLocal.current.copy(state.camera.position);
    mesh.worldToLocal(tmpCamLocal.current);
    lensHandle.uniforms.camLocal.value.copy(tmpCamLocal.current);

    mesh.getWorldQuaternion(tmpQuat.current);
    tmpMat4.current.makeRotationFromQuaternion(tmpQuat.current);
    lensHandle.uniforms.modelRot.value.setFromMatrix4(tmpMat4.current);
  });

  const ent: SelectedMapEntity = { kind: 'star', starIdx: spec.starIdx };

  const handleClick = (e: ThreeEvent<MouseEvent>) => {
    if (e.delta > 4) return;
    e.stopPropagation();
    onSelectEntity(ent);
  };

  return (
    <group rotation={[0.14, 0, 0.16]}>
      {/* Invisible raycast pick proxy matching the apparent shadow size */}
      <mesh
        geometry={BH_PICK_GEO}
        scale={spec.visualRadius}
        onPointerOver={(e) => {
          e.stopPropagation();
          onHoverBody(hoverPayload);
        }}
        onPointerOut={() => onHoverBody(null)}
        onClick={handleClick}
        onDoubleClick={(e) => {
          e.stopPropagation();
          onTrackEntity(ent);
        }}
      >
        <meshBasicMaterial transparent opacity={0} depthWrite={false} />
      </mesh>

      {/* Ray-marched Schwarzschild gravitational lensing volume */}
      <mesh
        ref={lensMeshRef}
        geometry={BH_LENS_VOLUME_GEO}
        scale={spec.visualRadius}
        material={lensHandle.material}
        renderOrder={3}
        raycast={() => null}
      />

      {/* Depth-only event horizon occluder so the far relativistic jet disappears cleanly behind the shadow */}
      <mesh
        geometry={BH_SHADOW_OCCLUDER_GEO}
        scale={spec.visualRadius}
        renderOrder={4}
        raycast={() => null}
      >
        <meshBasicMaterial colorWrite={false} depthWrite depthTest />
      </mesh>

      {spec.isAccretingBH && (
        <RelativisticJetCones3D
          mode={spec.isSMBH ? 'smbh' : 'blackhole'}
          visualRadius={spec.visualRadius}
          isPlaying={isPlaying}
          seed={spec.jetSeed}
        />
      )}
    </group>
  );
};
