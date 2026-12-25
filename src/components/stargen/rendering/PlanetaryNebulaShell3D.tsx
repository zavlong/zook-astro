/**
 * Zook Astro — 3D Volumetric Planetary Nebula / Supernova Remnant Shell
 *
 * Pure rendering layer: renders enveloping dual-band emission shells (ring,
 * bipolar hourglass, nested Cat's Eye, or filamentary Crab SNR) around dead
 * star systems (WD, NS, stellar BH) in 3D System Orrery view.
 */

import React, { useEffect, useMemo } from 'react';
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
  varying vec3 vViewNormal;
  varying vec3 vViewDir;

  void main() {
    vLocalDir = normalize(position);
    vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
    vViewNormal = normalize(normalMatrix * normal);
    vViewDir = normalize(-mvPos.xyz);
    gl_Position = projectionMatrix * mvPos;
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
  uniform float uIsBackSide;

  varying vec3 vLocalDir;
  varying vec3 vViewNormal;
  varying vec3 vViewDir;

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

    // Subtle slow volumetric drift
    vec3 np = p * 3.1 + vec3(uSeed * 0.013, uTime * 0.015, -uTime * 0.011);
    float n1 = fbm3(np);
    float n2 = fbm3(p * 6.4 - vec3(n1 * 1.1, uSeed * 0.021, uTime * 0.02));
    float filaments = smoothstep(0.28, 0.82, n1 * 0.58 + n2 * 0.42);
    float tendrils = pow(max(0.0, 1.0 - abs(n2 - 0.5) * 3.0), 2.2);

    float ndv = abs(dot(normalize(vViewNormal), normalize(vViewDir)));
    float limb = pow(max(0.0, 1.0 - ndv), 1.65);

    float structMask = 0.0;
    float colorMix = 0.0;
    float accentMask = 0.0;

    if (uMorph < 0.5) {
      // 0: Helix/Ring toroidal planetary nebula
      float torus = exp(-pow((ay - 0.06) * 2.55, 2.0));
      float innerFill = (1.0 - torus) * 0.36;
      structMask = (torus * (0.65 + filaments * 0.72) + innerFill * (0.35 + n1 * 0.65));
      colorMix = clamp(torus * 0.78 + n2 * 0.3, 0.0, 1.0);
      accentMask = tendrils * 0.55 * torus;
    } else if (uMorph < 1.5) {
      // 1: Bipolar hourglass outflow lobes
      float waist = exp(-ay * ay * 8.5) * 0.55;
      float lobes = smoothstep(0.18, 0.88, ay) * (0.58 + filaments * 0.82);
      structMask = lobes + waist * (0.5 + n2 * 0.5);
      colorMix = clamp(ay * 0.92 + (n1 - 0.5) * 0.35, 0.0, 1.0);
      accentMask = waist * 0.7 + tendrils * 0.45 * lobes;
    } else if (uMorph < 2.5) {
      // 2: Nested Cat's Eye multi-shell interference arcs
      float shells = 0.55 + 0.45 * sin((ay * 10.5 + n1 * 3.2) * 1.4);
      float knots = pow(max(0.0, n2), 1.8) * 0.8;
      structMask = (shells * 0.75 + knots * 0.65) * (0.65 + 0.35 * limb);
      colorMix = clamp(shells * 0.62 + n1 * 0.38, 0.0, 1.0);
      accentMask = smoothstep(0.72, 0.96, shells) * 0.65 + tendrils * 0.35;
    } else {
      // 3: Filamentary Crab-type supernova remnant
      float web = pow(max(0.0, 1.0 - abs(n1 - 0.52) * 2.8), 1.85);
      float shock = smoothstep(0.32, 0.88, n2) * 0.72;
      structMask = (web * 0.95 + shock * 0.68 + tendrils * 0.55);
      colorMix = clamp(shock * 0.75 + (1.0 - ndv) * 0.45, 0.0, 1.0);
      accentMask = web * 0.62 + tendrils * 0.55;
    }

    vec3 col = mix(uInnerColor, uOuterColor, colorMix);
    col = mix(col, uAccentColor, clamp(accentMask, 0.0, 0.72));

    float shellWeight = uIsBackSide > 0.5 ? (0.48 + limb * 0.58) : (0.18 + limb * 1.15);
    float alpha = clamp(structMask * shellWeight * uOpacity, 0.0, 0.78);
    if (alpha < 0.004) discard;
    gl_FragColor = vec4(col * alpha, alpha);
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
  ({ nebula, maxExtentScene, isPlaying }) => {
    const outerRadius = Math.max(maxExtentScene * 1.45, 220);
    const morphIdx = morphologyToIndex(nebula.morphology);

    const { backMat, frontMat } = useMemo(() => {
      const makeMat = (isBackSide: boolean, opacity: number) =>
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
            uIsBackSide: { value: isBackSide ? 1.0 : 0.0 },
          },
          transparent: true,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
          side: isBackSide ? THREE.BackSide : THREE.FrontSide,
        });

      return {
        backMat: makeMat(true, 0.34),
        frontMat: makeMat(false, 0.16),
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
        backMat.dispose();
        frontMat.dispose();
      };
    }, [backMat, frontMat]);

    useFrame((_, delta) => {
      const dt = Math.min(delta, 0.05);
      const step = isPlaying ? dt : dt * 0.2;
      backMat.uniforms.uTime.value += step;
      frontMat.uniforms.uTime.value += step;
    });

    return (
      <group rotation={[nebula.tiltX, 0, nebula.tiltZ]}>
        {/* Enveloping inner/background shell visible even when zoomed into planets */}
        <mesh
          geometry={PN_SHELL_GEO}
          scale={outerRadius}
          material={backMat}
          renderOrder={0}
          raycast={() => null}
        />
        {/* Fainter outer rim shell for parallax depth when zoomed out */}
        <mesh
          geometry={PN_SHELL_GEO}
          scale={outerRadius * 0.92}
          material={frontMat}
          renderOrder={0}
          raycast={() => null}
        />
      </group>
    );
  }
);
