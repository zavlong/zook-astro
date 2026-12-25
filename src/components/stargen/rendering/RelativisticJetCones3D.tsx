/**
 * Zook Astro — Volumetric Relativistic Jet Cones for Pulsars & Accreting Black Holes (WebGPU / TSL)
 *
 * Pure rendering layer: renders additive view-space TSL plasma cones with soft
 * silhouette falloff, longitudinal tapering, helical plasma flow, and traveling
 * shock knots. Uses shared module-level unit geometries (zero per-instance leaks).
 */

import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { MeshBasicNodeMaterial } from 'three/webgpu';
import {
  abs,
  clamp,
  cos,
  dot,
  exp,
  float,
  max,
  mix,
  mx_noise_float,
  normalView,
  positionViewDirection,
  pow,
  sin,
  smoothstep,
  step,
  uniform,
  uv,
  vec3,
} from 'three/tsl';
import { tslFbm3 } from '../../../core/rendering/tslNoise';

export type RelativisticJetMode = 'pulsar' | 'blackhole' | 'smbh';

export interface RelativisticJetCones3DProps {
  mode: RelativisticJetMode;
  visualRadius: number;
  isPlaying: boolean;
  seed: number;
}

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

    const spinAxisTiltZ = 0.22 + ((seed * 0.13) % 0.18);
    const spinAxisTiltX = ((seed * 0.07) % 0.22) - 0.11;
    const magneticObliquity = 0.38 + ((seed * 0.09) % 0.14);
    const initialSpin = ((seed * 1.618) % 1) * Math.PI * 2;

    const { outerMat, innerMat, polarMat, outerTimeU, innerTimeU } = useMemo(() => {
      const makeMat = (opacity: number, tightness: number) => {
        const uTime = uniform(0);
        const uCoreColor = uniform(new THREE.Color(cfg.coreColor));
        const uOuterColor = uniform(new THREE.Color(cfg.outerColor));
        const uBaseColor = uniform(new THREE.Color(cfg.baseColor));
        const uOpacity = uniform(opacity);
        const uFlowSpeed = uniform(cfg.flowSpeed);
        const uSeed = uniform(seed);

        const vUv = uv();
        const h = vUv.y;
        const facing = max(1e-4, abs(dot(normalView.normalize(), positionViewDirection.normalize())));
        const sheath = pow(facing, 1.55);
        const axialCore = pow(facing, tightness);

        const launchFade = smoothstep(0.0, 0.08, h);
        const tipFade = pow(max(1e-4, float(1.0).sub(h)), 1.75);
        const envelope = launchFade.mul(tipFade);

        const ang = vUv.x.mul(6.2831853).add(h.mul(4.5)).sub(uTime.mul(uFlowSpeed.mul(0.45))).add(uSeed);
        const flowPos = vec3(
          sin(ang).mul(1.4).add(cos(ang).mul(0.7)),
          h.mul(5.2).sub(uTime.mul(uFlowSpeed)).add(uSeed.mul(0.3)),
          cos(ang).mul(1.1)
        );
        const plasma = tslFbm3(flowPos, 4);
        const fineStrands = mx_noise_float(
          vec3(ang.mul(2.2), h.mul(11.0).sub(uTime.mul(uFlowSpeed.mul(1.65))), uSeed)
        )
          .mul(0.5)
          .add(0.5);

        const knotWave = pow(
          max(1e-4, sin(h.mul(14.0).sub(uTime.mul(uFlowSpeed.mul(2.2))).add(uSeed)).mul(0.5).add(0.5)),
          3.2
        );
        const knot = knotWave
          .mul(axialCore)
          .mul(smoothstep(0.04, 0.25, h))
          .mul(float(1.0).sub(smoothstep(0.6, 0.96, h)));

        const baseGlow = exp(h.mul(-7.5)).mul(pow(facing, 1.25));
        const intensity = envelope
          .mul(sheath.mul(plasma.mul(0.52).add(0.38)).add(axialCore.mul(fineStrands.mul(0.45).add(0.72))))
          .add(knot.mul(0.75))
          .add(baseGlow.mul(0.85));

        const colMid = mix(uOuterColor, uCoreColor, clamp(axialCore.mul(0.9).add(knot.mul(0.75)), 0.0, 1.0));
        const col = mix(colMid, uBaseColor, clamp(baseGlow.mul(0.85), 0.0, 0.8));
        const alpha = clamp(intensity.mul(uOpacity), 0.0, 0.96);

        const mat = new MeshBasicNodeMaterial({
          transparent: true,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
          side: THREE.DoubleSide,
        });
        mat.colorNode = col.mul(alpha);
        mat.opacityNode = alpha.mul(step(float(0.004), alpha));
        return { mat, timeU: uTime };
      };

      const o = makeMat(cfg.outerOpacity, 1.8);
      const inn = makeMat(cfg.innerOpacity, 3.6);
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
        outerMat: o.mat,
        innerMat: inn.mat,
        polarMat: pMat,
        outerTimeU: o.timeU,
        innerTimeU: inn.timeU,
      };
    }, [cfg, mode, seed]);

    useEffect(() => {
      return () => {
        outerMat.dispose();
        innerMat.dispose();
        polarMat?.dispose();
      };
    }, [outerMat, innerMat, polarMat]);

    useFrame((_, delta) => {
      const dt = Math.min(delta, 0.05);
      const adv = isPlaying ? dt : dt * 0.25;
      outerTimeU.value += adv;
      innerTimeU.value += adv;
      if (mode === 'pulsar' && spinRef.current) {
        spinRef.current.rotation.y += dt * (isPlaying ? 1.8 : 0.35);
      }
    });

    const bipolarCones = (
      <>
        <mesh
          geometry={JET_UNIT_CONE_GEO}
          material={outerMat}
          position={[0, baseOffset, 0]}
          scale={[outerR, length, outerR]}
          renderOrder={6}
          raycast={() => null}
        />
        <mesh
          geometry={JET_UNIT_CONE_GEO}
          material={innerMat}
          position={[0, baseOffset * 0.96, 0]}
          scale={[innerR, length * 0.92, innerR]}
          renderOrder={7}
          raycast={() => null}
        />
        <mesh
          geometry={JET_UNIT_CONE_GEO}
          material={outerMat}
          position={[0, -baseOffset, 0]}
          rotation={[Math.PI, 0, 0]}
          scale={[outerR, length, outerR]}
          renderOrder={6}
          raycast={() => null}
        />
        <mesh
          geometry={JET_UNIT_CONE_GEO}
          material={innerMat}
          position={[0, -baseOffset * 0.96, 0]}
          rotation={[Math.PI, 0, 0]}
          scale={[innerR, length * 0.92, innerR]}
          renderOrder={7}
          raycast={() => null}
        />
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
    return <group>{bipolarCones}</group>;
  }
);
