/**
 * Zook Astro — 3D Volumetric Planetary Nebula / Supernova Remnant Shell
 *
 * Pure rendering layer: renders enveloping dual-band emission shells (ring,
 * bipolar hourglass, nested Cat's Eye, or filamentary Crab SNR) around dead
 * star systems (WD, NS, stellar BH) in 3D System Orrery view via WebGPU TSL.
 */

import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type { PlanetaryNebulaData } from '../../../core/data/starSystemData';
import { createTSLPlanetaryNebulaMaterial } from '../../../core/rendering/webgpu';

export interface PlanetaryNebulaShell3DProps {
  nebula: PlanetaryNebulaData;
  maxExtentScene: number;
  isPlaying: boolean;
}

const PN_SHELL_GEO = new THREE.SphereGeometry(1, 48, 36);

export const PlanetaryNebulaShell3D: React.FC<PlanetaryNebulaShell3DProps> = React.memo(
  ({ nebula, maxExtentScene: _maxExtentScene, isPlaying }) => {
    const groupRef = useRef<THREE.Group | null>(null);
    const outerMeshRef = useRef<THREE.Mesh | null>(null);
    const innerMeshRef = useRef<THREE.Mesh | null>(null);

    const { outerHandle, innerHandle } = useMemo(() => {
      const common = {
        innerColorHex: nebula.innerColorHex,
        outerColorHex: nebula.outerColorHex,
        accentColorHex: nebula.accentColorHex,
        morphology: nebula.morphology,
        seed: nebula.seed,
      };
      return {
        outerHandle: createTSLPlanetaryNebulaMaterial({
          ...common,
          layer: 0,
          opacity: 0.24,
        }),
        innerHandle: createTSLPlanetaryNebulaMaterial({
          ...common,
          layer: 1,
          opacity: 0.18,
        }),
      };
    }, [
      nebula.innerColorHex,
      nebula.outerColorHex,
      nebula.accentColorHex,
      nebula.morphology,
      nebula.seed,
    ]);

    useEffect(() => {
      return () => {
        outerHandle.dispose();
        innerHandle.dispose();
      };
    }, [outerHandle, innerHandle]);

    useFrame((state, delta) => {
      const dt = Math.min(delta, 0.05);
      const step = isPlaying ? dt : dt * 0.2;
      outerHandle.uniforms.time.value += step;
      innerHandle.uniforms.time.value += step;

      // Track camera as a true frustum-safe skybox so binaries/wide systems never clip the shell
      if (groupRef.current) {
        groupRef.current.position.copy(state.camera.position);
      }
      const safeR = Math.max(120, Math.min(state.camera.far * 0.42, 2400));
      if (outerMeshRef.current) {
        outerMeshRef.current.scale.setScalar(safeR);
      }
      if (innerMeshRef.current) {
        innerMeshRef.current.scale.setScalar(safeR * 0.92);
      }
    });

    return (
      <group ref={groupRef} rotation={[nebula.tiltX, 0, nebula.tiltZ]}>
        {/* Rich enveloping emission veil skybox shell */}
        <mesh
          ref={outerMeshRef}
          geometry={PN_SHELL_GEO}
          scale={1200}
          material={outerHandle.material}
          renderOrder={-10}
          frustumCulled={false}
          raycast={() => null}
        />
        {/* Luminous filament & accent knot inner shell (slightly counter-tilted for parallax depth) */}
        <mesh
          ref={innerMeshRef}
          geometry={PN_SHELL_GEO}
          scale={1104}
          rotation={[0.08, 0.14, -0.06]}
          material={innerHandle.material}
          renderOrder={-9}
          frustumCulled={false}
          raycast={() => null}
        />
      </group>
    );
  }
);
