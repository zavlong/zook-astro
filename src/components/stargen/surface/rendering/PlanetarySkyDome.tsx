import React, { useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { PlanetarySurfaceModel } from '../data/surfaceModelData';
import type { AtmoSkyAndLighting } from '../data/voxelData';

interface PlanetarySkyDomeProps {
  surfaceModel: PlanetarySurfaceModel;
  skyLighting: AtmoSkyAndLighting;
  pressureBar: number;
  mode: 'chunk' | 'planet';
  globeRadius?: number;
}

export const PlanetarySkyDome: React.FC<PlanetarySkyDomeProps> = ({
  surfaceModel,
  skyLighting,
  pressureBar,
  mode,
  globeRadius = 28,
}) => {
  const skyGroupRef = useRef<THREE.Group | null>(null);
  const { camera } = useThree();

  // Keep sky dome, sun, moons & stars centered on camera to eliminate parallax
  useFrame(() => {
    if (mode === 'chunk' && skyGroupRef.current) {
      skyGroupRef.current.position.copy(camera.position);
    }
  });

  const starGeo = useMemo(() => {
    const count = 1400;
    const pos = new Float32Array(count * 3);
    const col = new Float32Array(count * 3);
    let s = (surfaceModel.seed ^ 0x9e3779b9) >>> 0;
    const rand = () => {
      s = (s * 1664525 + 1013904223) >>> 0;
      return s / 4294967296;
    };
    const rDist = mode === 'planet' ? 320 : 860;
    for (let i = 0; i < count; i++) {
      const u = rand() * 2 - 1;
      const theta = rand() * Math.PI * 2;
      const rad = rDist * (0.85 + rand() * 0.25);
      const sq = Math.sqrt(Math.max(0, 1 - u * u));
      pos[i * 3] = rad * sq * Math.cos(theta);
      pos[i * 3 + 1] = rad * u;
      pos[i * 3 + 2] = rad * sq * Math.sin(theta);

      const tint = rand();
      const bright = 0.55 + rand() * 0.45;
      col[i * 3] = tint > 0.7 ? bright : bright * 0.85;
      col[i * 3 + 1] = bright * 0.92;
      col[i * 3 + 2] = tint < 0.35 ? bright : bright * 0.88;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    return g;
  }, [surfaceModel.seed, mode]);

  const sunDir = useMemo(() => new THREE.Vector3(0.55, 0.42, 0.45).normalize(), []);
  const sunDist = 720;
  const sunAngularDeg = Math.max(0.03, Math.min(75, surfaceModel.starAngularDiameterDeg || 0.53));
  const sunHalfAngleRad = (sunAngularDeg * Math.PI) / 360;
  const sunCosHalf = Math.cos(sunHalfAngleRad);
  const sunRadius = Math.max(0.45, sunDist * Math.tan(sunHalfAngleRad));

  const skyShaderArgs = useMemo(() => {
    const zenithCol = new THREE.Color(skyLighting.zenithHex);
    const horizonCol = new THREE.Color(skyLighting.horizonHex);
    const sunCol = new THREE.Color(skyLighting.sunLightHex).lerp(
      new THREE.Color(surfaceModel.starColorHex || '#fff4e6'),
      0.4
    );

    return {
      uniforms: {
        uZenith: { value: zenithCol },
        uHorizon: { value: horizonCol },
        uSunCol: { value: sunCol },
        uSunDir: { value: sunDir },
        uAtmo: { value: skyLighting.atmoDensity },
        uSunCosHalf: { value: sunCosHalf },
      },
      vertexShader: `
        varying vec3 vLocalDir;
        void main() {
          vLocalDir = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform vec3 uZenith;
        uniform vec3 uHorizon;
        uniform vec3 uSunCol;
        uniform vec3 uSunDir;
        uniform float uAtmo;
        uniform float uSunCosHalf;
        varying vec3 vLocalDir;
        void main() {
          vec3 dir = normalize(vLocalDir);
          float h = clamp(dir.y, -0.15, 1.0);
          float horizonMix = pow(1.0 - clamp(h, 0.0, 1.0), mix(1.2, 2.5, uAtmo));
          vec3 sky = mix(uZenith, uHorizon, horizonMix);
          float sunDot = max(0.0, dot(dir, normalize(uSunDir)));
          float mieHalo = pow(sunDot, 16.0) * (0.14 + 0.28 * uAtmo);
          float aureoleEdge = max(0.0, uSunCosHalf - 0.0008);
          float sunCore = smoothstep(aureoleEdge, uSunCosHalf, sunDot) * (0.28 + 0.42 * uAtmo);
          sky += uSunCol * (mieHalo + sunCore);
          if (h < 0.0) {
            sky = mix(uHorizon, uHorizon * 0.45, clamp(-h * 4.0, 0.0, 1.0));
          }
          gl_FragColor = vec4(sky, 1.0);
        }
      `,
    };
  }, [skyLighting, sunDir, sunCosHalf]);

  const limbShaderArgs = useMemo(() => {
    const rimColor = new THREE.Color(skyLighting.horizonHex);
    return {
      uniforms: {
        uColor: { value: rimColor },
      },
      vertexShader: `
        varying vec3 vNormal;
        varying vec3 vViewDir;
        void main() {
          vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
          vNormal = normalize(normalMatrix * normal);
          vViewDir = normalize(-mvPos.xyz);
          gl_Position = projectionMatrix * mvPos;
        }
      `,
      fragmentShader: `
        uniform vec3 uColor;
        varying vec3 vNormal;
        varying vec3 vViewDir;
        void main() {
          float fresnel = pow(1.0 - max(0.0, dot(vNormal, vViewDir)), 3.2);
          gl_FragColor = vec4(uColor, fresnel * 0.65);
        }
      `,
    };
  }, [skyLighting.horizonHex]);

  if (mode === 'planet') {
    const showLimb = pressureBar > 0.015 || surfaceModel.isNoSurface;
    return (
      <>
        <color attach="background" args={['#03060e']} />
        <points geometry={starGeo}>
          <pointsMaterial size={1.25} vertexColors transparent opacity={0.9} sizeAttenuation={false} />
        </points>
        {showLimb && (
          <mesh>
            <sphereGeometry args={[globeRadius + 0.95, 64, 48]} />
            <shaderMaterial
              args={[limbShaderArgs]}
              transparent
              depthWrite={false}
              blending={THREE.AdditiveBlending}
              side={THREE.FrontSide}
            />
          </mesh>
        )}
      </>
    );
  }

  const starVis = pressureBar < 0.35 && !surfaceModel.isNoSurface ? Math.max(0.2, 1 - pressureBar * 2.5) : 0;
  const fogNear = pressureBar > 0.015 || surfaceModel.isNoSurface ? 240 : 520;
  const fogFar = pressureBar > 0.015 || surfaceModel.isNoSurface ? 820 : 1200;

  return (
    <>
      <color attach="background" args={[skyLighting.horizonHex]} />
      <fog attach="fog" args={[skyLighting.fogHex, fogNear, fogFar]} />

      <group ref={skyGroupRef}>
        {/* Atmospheric Sky Dome */}
        <mesh>
          <sphereGeometry args={[950, 48, 32]} />
          <shaderMaterial args={[skyShaderArgs]} side={THREE.BackSide} depthWrite={false} fog={false} />
        </mesh>

        {/* Stars on thin / airless worlds */}
        {starVis > 0.05 && (
          <points geometry={starGeo}>
            <pointsMaterial size={1.35} vertexColors transparent opacity={starVis} sizeAttenuation={false} fog={false} />
          </points>
        )}

        {/* Host Star Disc (exact angular diameter, zero parallax) */}
        <mesh position={[sunDir.x * sunDist, sunDir.y * sunDist, sunDir.z * sunDist]}>
          <sphereGeometry args={[sunRadius, 24, 16]} />
          <meshBasicMaterial
            color={new THREE.Color(surfaceModel.starColorHex || '#fff4e6').lerp(
              new THREE.Color('#ffffff'),
              0.35
            )}
            fog={false}
          />
        </mesh>

        {/* Moons & Parent Planet in Sky */}
        {(surfaceModel.moonsInSky || []).slice(0, 8).map((m, idx) => {
          const alt = (Math.max(10, m.altitudeDeg) * Math.PI) / 180;
          const az = (m.azimuthDeg * Math.PI) / 180;
          const dist = m.isParentPlanet ? 640 : 680;
          const mx = dist * Math.cos(alt) * Math.sin(az);
          const my = dist * Math.sin(alt);
          const mz = dist * Math.cos(alt) * Math.cos(az);
          const mRad = Math.max(0.55, dist * Math.tan((Math.max(0.08, m.angularDiameterDeg || 0.5) * Math.PI) / 360));
          return (
            <group key={`${m.name}-${idx}`} position={[mx, my, mz]}>
              <mesh>
                <sphereGeometry args={[mRad, m.isParentPlanet ? 32 : 18, m.isParentPlanet ? 24 : 14]} />
                <meshStandardMaterial
                  color={m.visualColor || '#cbd5e1'}
                  emissive={skyLighting.zenithHex}
                  emissiveIntensity={skyLighting.atmoDensity * 0.55}
                  roughness={0.85}
                  fog={false}
                />
              </mesh>
              {m.hasRings && (
                <mesh rotation={[Math.PI * 0.38, 0.22, 0.15]}>
                  <ringGeometry args={[mRad * 1.32, mRad * 2.25, 48]} />
                  <meshStandardMaterial
                    color={m.ringColorHex || '#d6c7b2'}
                    emissive={skyLighting.zenithHex}
                    emissiveIntensity={skyLighting.atmoDensity * 0.4}
                    side={THREE.DoubleSide}
                    transparent
                    opacity={0.78}
                    roughness={0.8}
                    fog={false}
                  />
                </mesh>
              )}
            </group>
          );
        })}
      </group>
    </>
  );
};
