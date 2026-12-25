/**
 * Zook Astro — 3D Volumetric Planetary Nebula / Supernova Remnant Shell (WebGPU / TSL)
 *
 * Pure rendering layer: renders enveloping dual-band emission shells (ring,
 * bipolar hourglass, nested Cat's Eye, or filamentary Crab SNR) around dead
 * star systems (WD, NS, stellar BH) in 3D System Orrery view.
 */

import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { MeshBasicNodeMaterial } from 'three/webgpu';
import {
  abs,
  clamp,
  exp,
  float,
  max,
  mix,
  positionLocal,
  pow,
  sin,
  smoothstep,
  step,
  uniform,
  vec3,
} from 'three/tsl';
import { tslFbm3 } from '../../../core/rendering/tslNoise';
import type { PlanetaryNebulaData } from '../../../core/data/starSystemData';

export interface PlanetaryNebulaShell3DProps {
  nebula: PlanetaryNebulaData;
  maxExtentScene: number;
  isPlaying: boolean;
}

const PN_SHELL_GEO = new THREE.SphereGeometry(1, 48, 36);

function morphologyToIndex(morphology: PlanetaryNebulaData['morphology']): number {
  switch (morphology) {
    case 'ring':
      return 0;
    case 'bipolar':
      return 1;
    case 'cats-eye':
      return 2;
    case 'crab-snr':
      return 3;
    default:
      return 0;
  }
}

export const PlanetaryNebulaShell3D: React.FC<PlanetaryNebulaShell3DProps> = React.memo(
  ({ nebula, maxExtentScene: _maxExtentScene, isPlaying }) => {
    const groupRef = useRef<THREE.Group | null>(null);
    const outerMeshRef = useRef<THREE.Mesh | null>(null);
    const innerMeshRef = useRef<THREE.Mesh | null>(null);
    const morphIdx = morphologyToIndex(nebula.morphology);

    const { outerMat, innerMat, outerTimeU, innerTimeU } = useMemo(() => {
      const makeMat = (layer: number, opacity: number) => {
        const uInnerColor = uniform(new THREE.Color(nebula.innerColorHex));
        const uOuterColor = uniform(new THREE.Color(nebula.outerColorHex));
        const uAccentColor = uniform(new THREE.Color(nebula.accentColorHex));
        const uTime = uniform(0);
        const uSeed = uniform(nebula.seed);
        const uOpacity = uniform(opacity);
        const isInnerLayer = layer > 0.5;

        const p = positionLocal.normalize();
        const ay = abs(p.y);
        const layerShift = float(layer * 1.7);
        const np = p
          .mul(isInnerLayer ? 4.4 : 2.9)
          .add(vec3(uSeed.mul(0.013).add(layerShift), uTime.mul(0.014), uTime.mul(-0.011)));
        const n1 = tslFbm3(np, 4);
        const n2 = tslFbm3(
          p
            .mul(isInnerLayer ? 7.8 : 5.6)
            .sub(vec3(n1.mul(1.25), uSeed.mul(0.021), uTime.mul(0.018))),
          4
        );
        const filaments = smoothstep(0.24, 0.78, n1.mul(0.56).add(n2.mul(0.44)));
        const tendrils = pow(max(1e-4, float(1.0).sub(abs(n2.sub(0.5)).mul(2.8))), 2.0);
        const knots = pow(max(1e-4, n1.mul(0.5).add(n2.mul(0.5))), 1.8);

        let structMask;
        let colorMix;
        let accentMask;
        let highlight;

        if (morphIdx === 0) {
          const warp = n1.sub(0.5).mul(0.16);
          const bandDist = abs(ay.sub(0.08).add(warp));
          const torus = exp(bandDist.mul(bandDist).mul(-8.5));
          const outerD = bandDist.sub(0.24);
          const outerRim = exp(outerD.mul(outerD).mul(-18.0)).mul(0.78);
          const innerVeil = float(1.0).sub(torus).mul(n1.mul(0.48).add(0.28));
          structMask = isInnerLayer
            ? torus.mul(tendrils.mul(0.95).add(0.45)).add(outerRim.mul(filaments.mul(0.65).add(0.55)))
            : torus.mul(filaments.mul(0.68).add(0.72)).add(outerRim.mul(0.65)).add(innerVeil.mul(0.65));
          highlight = isInnerLayer ? tendrils.mul(torus).mul(0.75) : knots.mul(torus).mul(0.45);
          colorMix = clamp(torus.mul(0.52).add(outerRim.mul(0.72)).add(n2.mul(0.25)), 0.0, 1.0);
          accentMask = clamp(outerRim.mul(0.55).add(tendrils.mul(0.65).mul(torus)), 0.0, 0.85);
        } else if (morphIdx === 1) {
          const waist = exp(ay.mul(ay).mul(-9.5)).mul(0.9);
          const lobes = smoothstep(0.14, 0.86, ay.add(n1.sub(0.5).mul(0.18))).mul(
            filaments.mul(0.88).add(0.55)
          );
          const arcD = ay.sub(0.64).sub(n2.sub(0.5).mul(0.14));
          const shockArc = exp(arcD.mul(arcD).mul(-24.0));
          structMask = isInnerLayer
            ? shockArc.mul(tendrils.mul(0.85).add(0.65)).add(waist.mul(n2.mul(0.6).add(0.5)))
            : lobes.mul(0.85).add(waist.mul(n1.mul(0.48).add(0.58))).add(shockArc.mul(0.45));
          highlight = isInnerLayer ? shockArc.add(waist).mul(0.45).mul(tendrils) : knots.mul(lobes).mul(0.42);
          colorMix = clamp(ay.mul(0.88).add(n1.sub(0.5).mul(0.3)), 0.0, 1.0);
          accentMask = clamp(waist.mul(0.75).add(shockArc.mul(0.58)).add(tendrils.mul(0.4)), 0.0, 0.88);
        } else if (morphIdx === 2) {
          const shells = sin(ay.mul(10.5).add(n1.mul(3.4)).mul(1.35)).mul(0.48).add(0.52);
          const ridges = smoothstep(0.58, 0.96, shells);
          structMask = isInnerLayer
            ? ridges.mul(tendrils.mul(0.85).add(0.65)).add(knots.mul(0.55))
            : shells.mul(0.72).add(ridges.mul(0.48)).add(n2.mul(0.36));
          highlight = isInnerLayer ? ridges.mul(tendrils).mul(0.72) : knots.mul(0.48);
          colorMix = clamp(shells.mul(0.58).add(n1.mul(0.42)), 0.0, 1.0);
          accentMask = clamp(ridges.mul(0.7).add(tendrils.mul(0.45)), 0.0, 0.85);
        } else {
          const web = pow(max(1e-4, float(1.0).sub(abs(n1.sub(0.52)).mul(2.6))), 1.65);
          const shock = smoothstep(0.28, 0.84, n2).mul(0.82);
          structMask = isInnerLayer
            ? web.mul(0.92).add(tendrils.mul(0.82))
            : web.mul(0.75).add(shock.mul(0.78)).add(n1.mul(0.32));
          highlight = isInnerLayer ? web.mul(tendrils).mul(0.82) : knots.mul(0.45);
          colorMix = clamp(shock.mul(0.72).add(web.mul(0.38)), 0.0, 1.0);
          accentMask = clamp(web.mul(0.65).add(tendrils.mul(0.6)), 0.0, 0.88);
        }

        const baseCol = mix(uInnerColor, uOuterColor, colorMix);
        const accented = mix(baseCol, uAccentColor, accentMask.mul(0.72));
        const col = mix(accented, vec3(1.0), clamp(highlight.mul(0.28), 0.0, 0.42));
        const alpha = clamp(structMask.mul(uOpacity), 0.0, 0.88);

        const mat = new MeshBasicNodeMaterial({
          transparent: true,
          depthTest: false,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
          side: THREE.BackSide,
        });
        mat.colorNode = col;
        mat.opacityNode = alpha.mul(step(float(0.004), alpha));
        return { mat, timeU: uTime };
      };

      const o = makeMat(0.0, 0.62);
      const inn = makeMat(1.0, 0.42);
      return { outerMat: o.mat, innerMat: inn.mat, outerTimeU: o.timeU, innerTimeU: inn.timeU };
    }, [nebula.innerColorHex, nebula.outerColorHex, nebula.accentColorHex, nebula.seed, morphIdx]);

    useEffect(() => {
      return () => {
        outerMat.dispose();
        innerMat.dispose();
      };
    }, [outerMat, innerMat]);

    useFrame((state, delta) => {
      const dt = Math.min(delta, 0.05);
      const adv = isPlaying ? dt : dt * 0.2;
      outerTimeU.value += adv;
      innerTimeU.value += adv;

      if (groupRef.current) {
        groupRef.current.position.copy(state.camera.position);
      }
      const safeR = Math.max(120, Math.min(state.camera.far * 0.42, 2400));
      if (outerMeshRef.current) outerMeshRef.current.scale.setScalar(safeR);
      if (innerMeshRef.current) innerMeshRef.current.scale.setScalar(safeR * 0.92);
    });

    return (
      <group ref={groupRef} rotation={[nebula.tiltX, 0, nebula.tiltZ]}>
        <mesh
          ref={outerMeshRef}
          geometry={PN_SHELL_GEO}
          scale={1200}
          material={outerMat}
          renderOrder={-10}
          frustumCulled={false}
          raycast={() => null}
        />
        <mesh
          ref={innerMeshRef}
          geometry={PN_SHELL_GEO}
          scale={1104}
          rotation={[0.08, 0.14, -0.06]}
          material={innerMat}
          renderOrder={-9}
          frustumCulled={false}
          raycast={() => null}
        />
      </group>
    );
  }
);
