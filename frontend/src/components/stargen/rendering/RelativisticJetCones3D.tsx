/**
 * Zook Astro — Volumetric Relativistic Jet Cones for Pulsars & Accreting Black Holes
 *
 * Pure rendering layer: renders additive view-space TSL plasma cones with soft
 * silhouette falloff, longitudinal tapering, helical plasma flow, and traveling
 * shock knots on WebGPU/WebGL2. Uses shared module-level unit geometries.
 */

import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import {
  createTSLRelativisticJetMaterial,
  type TSLRelativisticJetMode,
} from '../../../core/rendering/webgpu';

export type RelativisticJetMode = TSLRelativisticJetMode;

export interface RelativisticJetCones3DProps {
  mode: RelativisticJetMode;
  visualRadius: number;
  isPlaying: boolean;
  seed: number;
}

// Module-level shared open unit cone: apex (r=0.08) at y=0, flared mouth (r=1.0) at y=+1.0
const JET_UNIT_CONE_GEO = (() => {
  const g = new THREE.CylinderGeometry(1.0, 0.08, 1.0, 32, 1, true);
  g.translate(0, 0.5, 0);
  return g;
})();

const POLAR_CAP_GEO = new THREE.SphereGeometry(1, 16, 12);

const JET_CONFIG: Record<
  RelativisticJetMode,
  {
    coreColor: string;
    outerColor: string;
    baseColor: string;
    lengthMult: number;
    outerRadiusMult: number;
    innerRadiusMult: number;
    baseOffsetMult: number;
    outerOpacity: number;
    innerOpacity: number;
    flowSpeed: number;
  }
> = {
  pulsar: {
    coreColor: '#f0f9ff',
    outerColor: '#818cf8',
    baseColor: '#38bdf8',
    lengthMult: 13.5,
    outerRadiusMult: 2.3,
    innerRadiusMult: 0.92,
    baseOffsetMult: 0.85,
    outerOpacity: 0.42,
    innerOpacity: 0.86,
    flowSpeed: 2.4,
  },
  blackhole: {
    coreColor: '#e0f2fe',
    outerColor: '#8b5cf6',
    baseColor: '#fb923c',
    lengthMult: 14.0,
    outerRadiusMult: 2.2,
    innerRadiusMult: 0.85,
    baseOffsetMult: 0.95,
    outerOpacity: 0.44,
    innerOpacity: 0.84,
    flowSpeed: 3.0,
  },
  smbh: {
    coreColor: '#f5d0fe',
    outerColor: '#c084fc',
    baseColor: '#f59e0b',
    lengthMult: 18.5,
    outerRadiusMult: 2.75,
    innerRadiusMult: 1.05,
    baseOffsetMult: 0.95,
    outerOpacity: 0.48,
    innerOpacity: 0.9,
    flowSpeed: 2.6,
  },
};

export const RelativisticJetCones3D: React.FC<RelativisticJetCones3DProps> = React.memo(
  ({ mode, visualRadius, isPlaying, seed }) => {
    const spinRef = useRef<THREE.Group | null>(null);
    const cfg = JET_CONFIG[mode];

    const length = visualRadius * cfg.lengthMult;
    const outerR = visualRadius * cfg.outerRadiusMult;
    const innerR = visualRadius * cfg.innerRadiusMult;
    const baseOffset = visualRadius * cfg.baseOffsetMult;

    // Seeded lighthouse obliquity for pulsars
    const spinAxisTiltZ = 0.22 + ((seed * 0.13) % 0.18);
    const spinAxisTiltX = ((seed * 0.07) % 0.22) - 0.11;
    const magneticObliquity = 0.38 + ((seed * 0.09) % 0.14); // ~22–30°
    const initialSpin = ((seed * 1.618) % 1) * Math.PI * 2;

    const { outerHandle, innerHandle, polarMat } = useMemo(() => {
      const common = {
        mode,
        coreColorHex: cfg.coreColor,
        outerColorHex: cfg.outerColor,
        baseColorHex: cfg.baseColor,
        flowSpeed: cfg.flowSpeed,
        seed,
      };

      const pMat =
        mode === 'pulsar'
          ? new THREE.MeshBasicMaterial({
              color: '#e0f2fe',
              transparent: true,
              opacity: 0.72,
              depthWrite: false,
              blending: THREE.AdditiveBlending,
            })
          : null;

      return {
        outerHandle: createTSLRelativisticJetMaterial({
          ...common,
          opacity: cfg.outerOpacity,
          coreTightness: 1.8,
        }),
        innerHandle: createTSLRelativisticJetMaterial({
          ...common,
          opacity: cfg.innerOpacity,
          coreTightness: 3.6,
        }),
        polarMat: pMat,
      };
    }, [cfg, mode, seed]);

    useEffect(() => {
      return () => {
        outerHandle.dispose();
        innerHandle.dispose();
        polarMat?.dispose();
      };
    }, [outerHandle, innerHandle, polarMat]);

    useFrame((_, delta) => {
      const dt = Math.min(delta, 0.05);
      const timeAdvance = isPlaying ? dt : dt * 0.25;
      outerHandle.uniforms.time.value += timeAdvance;
      innerHandle.uniforms.time.value += timeAdvance;
      if (mode === 'pulsar' && spinRef.current) {
        spinRef.current.rotation.y += dt * (isPlaying ? 1.8 : 0.35);
      }
    });

    const bipolarCones = (
      <>
        {/* +Y Jet Cone (outer plasma sheath + bright collimated inner core) */}
        <mesh
          geometry={JET_UNIT_CONE_GEO}
          material={outerHandle.material}
          position={[0, baseOffset, 0]}
          scale={[outerR, length, outerR]}
          renderOrder={6}
          raycast={() => null}
        />
        <mesh
          geometry={JET_UNIT_CONE_GEO}
          material={innerHandle.material}
          position={[0, baseOffset * 0.96, 0]}
          scale={[innerR, length * 0.92, innerR]}
          renderOrder={7}
          raycast={() => null}
        />

        {/* -Y Opposing Jet Cone */}
        <mesh
          geometry={JET_UNIT_CONE_GEO}
          material={outerHandle.material}
          position={[0, -baseOffset, 0]}
          rotation={[Math.PI, 0, 0]}
          scale={[outerR, length, outerR]}
          renderOrder={6}
          raycast={() => null}
        />
        <mesh
          geometry={JET_UNIT_CONE_GEO}
          material={innerHandle.material}
          position={[0, -baseOffset * 0.96, 0]}
          rotation={[Math.PI, 0, 0]}
          scale={[innerR, length * 0.92, innerR]}
          renderOrder={7}
          raycast={() => null}
        />

        {/* Subtle magnetic-pole hotspot glows for pulsars */}
        {polarMat && (
          <>
            <mesh
              geometry={POLAR_CAP_GEO}
              material={polarMat}
              position={[0, visualRadius * 0.94, 0]}
              scale={visualRadius * 0.42}
              renderOrder={8}
              raycast={() => null}
            />
            <mesh
              geometry={POLAR_CAP_GEO}
              material={polarMat}
              position={[0, -visualRadius * 0.94, 0]}
              scale={visualRadius * 0.42}
              renderOrder={8}
              raycast={() => null}
            />
          </>
        )}
      </>
    );

    if (mode === 'pulsar') {
      return (
        <group rotation={[spinAxisTiltX, 0, spinAxisTiltZ]}>
          <group ref={spinRef} rotation={[0, initialSpin, 0]}>
            <group rotation={[0, 0, magneticObliquity]}>{bipolarCones}</group>
          </group>
        </group>
      );
    }

    // Black hole & SMBH jets align strictly along local ±Y perpendicular to accretion disk XZ plane
    return <group>{bipolarCones}</group>;
  }
);
