/**
 * Zook Astro — 3D Volumetric Planetary Nebula / Supernova Remnant Shell
 *
 * Pure rendering layer: renders enveloping dual-band emission shells (ring,
 * bipolar hourglass, nested Cat's Eye, or filamentary Crab SNR) around dead
 * star systems (WD, NS, stellar BH) in 3D System Orrery view.
 */

import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type { PlanetaryNebulaData } from '../../../core/data/starSystemData';

export interface PlanetaryNebulaShell3DProps {
  nebula: PlanetaryNebulaData;
  maxExtentScene: number;
  isPlaying: boolean;
}

const PN_SHELL_GEO = new THREE.SphereGeometry(1, 48, 36);

const PN_SHELL_VERT = `
  varying vec3 vLocalDir;

  void main() {
    vLocalDir = normalize(position);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const PN_SHELL_FRAG = `
  uniform vec3 uInnerColor;
  uniform vec3 uOuterColor;
  uniform vec3 uAccentColor;
  uniform float uMorph;
  uniform float uTime;
  uniform float uSeed;
  uniform float uOpacity;
  uniform float uLayer;

  varying vec3 vLocalDir;

  float hash31(vec3 p) {
    p = fract(p * 0.1031);
    p += dot(p, p.zyx + 31.32);
    return fract((p.x + p.y) * p.z);
  }

  float vnoise3(vec3 p) {
    vec3 i = floor(p);
    vec3 f = fract(p);
    vec3 u = f * f * (3.0 - 2.0 * f);
    float n000 = hash31(i + vec3(0.0, 0.0, 0.0));
    float n100 = hash31(i + vec3(1.0, 0.0, 0.0));
    float n010 = hash31(i + vec3(0.0, 1.0, 0.0));
    float n110 = hash31(i + vec3(1.0, 1.0, 0.0));
    float n001 = hash31(i + vec3(0.0, 0.0, 1.0));
    float n101 = hash31(i + vec3(1.0, 0.0, 1.0));
    float n011 = hash31(i + vec3(0.0, 1.0, 1.0));
    float n111 = hash31(i + vec3(1.0, 1.0, 1.0));
    return mix(
      mix(mix(n000, n100, u.x), mix(n010, n110, u.x), u.y),
      mix(mix(n001, n101, u.x), mix(n011, n111, u.x), u.y),
      u.z
    );
  }

  float fbm3(vec3 p) {
    float v = 0.0;
    float a = 0.5;
    for (int i = 0; i < 4; i++) {
      v += a * vnoise3(p);
      p = p * 2.04 + vec3(9.3, 5.7, 3.1);
      a *= 0.5;
    }
    return v;
  }

  void main() {
    vec3 p = normalize(vLocalDir);
    float ay = abs(p.y);

    // Subtle slow volumetric drift, differentiated slightly per shell layer
    float layerShift = uLayer * 1.7;
    vec3 np = p * (uLayer > 0.5 ? 4.4 : 2.9) + vec3(uSeed * 0.013 + layerShift, uTime * 0.014, -uTime * 0.011);
    float n1 = fbm3(np);
    float n2 = fbm3(p * (uLayer > 0.5 ? 7.8 : 5.6) - vec3(n1 * 1.25, uSeed * 0.021, uTime * 0.018));
    float filaments = smoothstep(0.24, 0.78, n1 * 0.56 + n2 * 0.44);
    float tendrils = pow(max(0.0, 1.0 - abs(n2 - 0.5) * 2.8), 2.0);
    float knots = pow(max(0.0, n1 * 0.5 + n2 * 0.5), 1.8);

    float structMask = 0.0;
    float colorMix = 0.0;
    float accentMask = 0.0;
    float highlight = 0.0;

    if (uMorph < 0.5) {
      // 0: Helix/Ring toroidal planetary nebula
      float warp = (n1 - 0.5) * 0.16;
      float bandDist = abs(ay - 0.08 + warp);
      float torus = exp(-bandDist * bandDist * 8.5);
      float outerRim = exp(-pow(bandDist - 0.24, 2.0) * 18.0) * 0.78;
      float innerVeil = (1.0 - torus) * (0.28 + n1 * 0.48);
      if (uLayer > 0.5) {
        structMask = torus * (0.45 + tendrils * 0.95) + outerRim * (0.55 + filaments * 0.65);
        highlight = tendrils * torus * 0.75;
      } else {
        structMask = torus * (0.72 + filaments * 0.68) + outerRim * 0.65 + innerVeil * 0.65;
        highlight = knots * torus * 0.45;
      }
      colorMix = clamp(torus * 0.52 + outerRim * 0.72 + n2 * 0.25, 0.0, 1.0);
      accentMask = clamp(outerRim * 0.55 + tendrils * 0.65 * torus, 0.0, 0.85);
    } else if (uMorph < 1.5) {
      // 1: Bipolar hourglass outflow lobes
      float waist = exp(-ay * ay * 9.5) * 0.9;
      float lobes = smoothstep(0.14, 0.86, ay + (n1 - 0.5) * 0.18) * (0.55 + filaments * 0.88);
      float shockArc = exp(-pow(ay - 0.64 - (n2 - 0.5) * 0.14, 2.0) * 24.0);
      if (uLayer > 0.5) {
        structMask = shockArc * (0.65 + tendrils * 0.85) + waist * (0.5 + n2 * 0.6);
        highlight = (shockArc + waist) * 0.45 * tendrils;
      } else {
        structMask = lobes * 0.85 + waist * (0.58 + n1 * 0.48) + shockArc * 0.45;
        highlight = knots * lobes * 0.42;
      }
      colorMix = clamp(ay * 0.88 + (n1 - 0.5) * 0.3, 0.0, 1.0);
      accentMask = clamp(waist * 0.75 + shockArc * 0.58 + tendrils * 0.4, 0.0, 0.88);
    } else if (uMorph < 2.5) {
      // 2: Nested Cat's Eye multi-shell interference arcs
      float shells = 0.52 + 0.48 * sin((ay * 10.5 + n1 * 3.4) * 1.35);
      float ridges = smoothstep(0.58, 0.96, shells);
      if (uLayer > 0.5) {
        structMask = ridges * (0.65 + tendrils * 0.85) + knots * 0.55;
        highlight = ridges * tendrils * 0.72;
      } else {
        structMask = shells * 0.72 + ridges * 0.48 + n2 * 0.36;
        highlight = knots * 0.48;
      }
      colorMix = clamp(shells * 0.58 + n1 * 0.42, 0.0, 1.0);
      accentMask = clamp(ridges * 0.7 + tendrils * 0.45, 0.0, 0.85);
    } else {
      // 3: Filamentary Crab-type supernova remnant
      float web = pow(max(0.0, 1.0 - abs(n1 - 0.52) * 2.6), 1.65);
      float shock = smoothstep(0.28, 0.84, n2) * 0.82;
      if (uLayer > 0.5) {
        structMask = web * 0.92 + tendrils * 0.82;
        highlight = web * tendrils * 0.82;
      } else {
        structMask = web * 0.75 + shock * 0.78 + n1 * 0.32;
        highlight = knots * 0.45;
      }
      colorMix = clamp(shock * 0.72 + web * 0.38, 0.0, 1.0);
      accentMask = clamp(web * 0.65 + tendrils * 0.6, 0.0, 0.88);
    }

    vec3 col = mix(uInnerColor, uOuterColor, colorMix);
    col = mix(col, uAccentColor, accentMask * 0.72);
    col = mix(col, vec3(1.0), clamp(highlight * 0.28, 0.0, 0.42));

    float alpha = clamp(structMask * uOpacity, 0.0, 0.88);
    if (alpha < 0.004) discard;
    // AdditiveBlending uses SrcAlpha + One: do NOT premultiply col by alpha
    gl_FragColor = vec4(col, alpha);
  }
`;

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

    const { outerMat, innerMat } = useMemo(() => {
      const makeMat = (layer: number, opacity: number) =>
        new THREE.ShaderMaterial({
          vertexShader: PN_SHELL_VERT,
          fragmentShader: PN_SHELL_FRAG,
          uniforms: {
            uInnerColor: { value: new THREE.Color(nebula.innerColorHex) },
            uOuterColor: { value: new THREE.Color(nebula.outerColorHex) },
            uAccentColor: { value: new THREE.Color(nebula.accentColorHex) },
            uMorph: { value: morphIdx },
            uTime: { value: 0 },
            uSeed: { value: nebula.seed },
            uOpacity: { value: opacity },
            uLayer: { value: layer },
          },
          transparent: true,
          depthTest: false,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
          side: THREE.BackSide,
        });

      return {
        outerMat: makeMat(0.0, 0.62),
        innerMat: makeMat(1.0, 0.42),
      };
    }, [
      nebula.innerColorHex,
      nebula.outerColorHex,
      nebula.accentColorHex,
      nebula.seed,
      morphIdx,
    ]);

    useEffect(() => {
      return () => {
        outerMat.dispose();
        innerMat.dispose();
      };
    }, [outerMat, innerMat]);

    useFrame((state, delta) => {
      const dt = Math.min(delta, 0.05);
      const step = isPlaying ? dt : dt * 0.2;
      outerMat.uniforms.uTime.value += step;
      innerMat.uniforms.uTime.value += step;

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
          material={outerMat}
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
          material={innerMat}
          renderOrder={-9}
          frustumCulled={false}
          raycast={() => null}
        />
      </group>
    );
  }
);
