/**
 * Zook Astro — Volumetric Relativistic Jet Cones for Pulsars & Accreting Black Holes
 *
 * Pure rendering layer: renders additive view-space GLSL plasma cones with soft
 * silhouette falloff, longitudinal tapering, helical plasma flow, and traveling
 * shock knots. Uses shared module-level unit geometries (zero per-instance leaks).
 */

import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';

export type RelativisticJetMode = 'pulsar' | 'blackhole' | 'smbh';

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

const JET_VERT = `
  varying vec2 vUv;
  varying vec3 vNormal;
  varying vec3 vViewDir;

  void main() {
    vUv = uv;
    vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
    vNormal = normalize(normalMatrix * normal);
    vViewDir = normalize(-mvPos.xyz);
    gl_Position = projectionMatrix * mvPos;
  }
`;

const JET_FRAG = `
  uniform float uTime;
  uniform vec3 uCoreColor;
  uniform vec3 uOuterColor;
  uniform vec3 uBaseColor;
  uniform float uOpacity;
  uniform float uFlowSpeed;
  uniform float uSeed;
  uniform float uCoreTightness;
  varying vec2 vUv;
  varying vec3 vNormal;
  varying vec3 vViewDir;

  float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }

  float vnoise2(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    float a = hash21(i);
    float b = hash21(i + vec2(1.0, 0.0));
    float c = hash21(i + vec2(0.0, 1.0));
    float d = hash21(i + vec2(1.0, 1.0));
    return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
  }

  float fbm2(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    for (int i = 0; i < 4; i++) {
      v += a * vnoise2(p);
      p = p * 2.07 + vec2(7.3, 11.7);
      a *= 0.5;
    }
    return v;
  }

  void main() {
    float h = vUv.y;
    // Soft volumetric falloff toward cone silhouette edge (zero hard polygon border)
    float facing = abs(dot(normalize(vNormal), normalize(vViewDir)));
    float sheath = pow(facing, 1.55);
    float axialCore = pow(facing, uCoreTightness);

    // Smooth launch ramp at pole/disk base + long power-law taper to zero before tip
    float launchFade = smoothstep(0.0, 0.08, h);
    float tipFade = pow(max(0.0, 1.0 - h), 1.75);
    float envelope = launchFade * tipFade;

    // Helical outward-streaming relativistic plasma filaments
    float ang = vUv.x * 6.2831853 + h * 4.5 - uTime * (uFlowSpeed * 0.45) + uSeed;
    vec2 flowUv = vec2(sin(ang) * 1.4 + cos(ang) * 0.7, h * 5.2 - uTime * uFlowSpeed + uSeed * 0.3);
    float plasma = fbm2(flowUv);
    float fineStrands = vnoise2(vec2(ang * 2.2, h * 11.0 - uTime * uFlowSpeed * 1.65));

    // Traveling relativistic shock knots pulsing outward along the jet axis
    float knotWave = pow(max(0.0, 0.5 + 0.5 * sin(h * 14.0 - uTime * (uFlowSpeed * 2.2) + uSeed)), 3.2);
    float knot = knotWave * axialCore * smoothstep(0.04, 0.25, h) * (1.0 - smoothstep(0.6, 0.96, h));

    // Hot launch glow near the magnetic pole / inner accretion funnel
    float baseGlow = exp(-h * 7.5) * pow(facing, 1.25);

    float intensity = envelope * (
      sheath * (0.38 + plasma * 0.52) +
      axialCore * (0.72 + fineStrands * 0.45)
    ) + knot * 0.75 + baseGlow * 0.85;

    vec3 col = mix(uOuterColor, uCoreColor, clamp(axialCore * 0.9 + knot * 0.75, 0.0, 1.0));
    col = mix(col, uBaseColor, clamp(baseGlow * 0.85, 0.0, 0.8));

    float alpha = clamp(intensity * uOpacity, 0.0, 0.96);
    if (alpha < 0.004) discard;
    gl_FragColor = vec4(col * alpha, alpha);
  }
`;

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

    const { outerMat, innerMat, polarMat } = useMemo(() => {
      const makeMat = (opacity: number, tightness: number) =>
        new THREE.ShaderMaterial({
          vertexShader: JET_VERT,
          fragmentShader: JET_FRAG,
          uniforms: {
            uTime: { value: 0 },
            uCoreColor: { value: new THREE.Color(cfg.coreColor) },
            uOuterColor: { value: new THREE.Color(cfg.outerColor) },
            uBaseColor: { value: new THREE.Color(cfg.baseColor) },
            uOpacity: { value: opacity },
            uFlowSpeed: { value: cfg.flowSpeed },
            uSeed: { value: seed },
            uCoreTightness: { value: tightness },
          },
          transparent: true,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
          side: THREE.DoubleSide,
        });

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
        outerMat: makeMat(cfg.outerOpacity, 1.8),
        innerMat: makeMat(cfg.innerOpacity, 3.6),
        polarMat: pMat,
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
      const timeAdvance = isPlaying ? dt : dt * 0.25;
      outerMat.uniforms.uTime.value += timeAdvance;
      innerMat.uniforms.uTime.value += timeAdvance;
      if (mode === 'pulsar' && spinRef.current) {
        spinRef.current.rotation.y += dt * (isPlaying ? 1.8 : 0.35);
      }
    });

    const bipolarCones = (
      <>
        {/* +Y Jet Cone (outer plasma sheath + bright collimated inner core) */}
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

        {/* -Y Opposing Jet Cone */}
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
