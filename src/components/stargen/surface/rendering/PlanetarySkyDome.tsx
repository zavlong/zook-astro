import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { MeshBasicNodeMaterial } from 'three/webgpu';
import {
  clamp,
  dot,
  max,
  mix,
  normalView,
  positionLocal,
  positionViewDirection,
  pow,
  smoothstep,
  uniform,
} from 'three/tsl';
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

  const skyMat = useMemo(() => {
    const uZenith = uniform(new THREE.Color(skyLighting.zenithHex));
    const uHorizon = uniform(new THREE.Color(skyLighting.horizonHex));
    const uSunCol = uniform(
      new THREE.Color(skyLighting.sunLightHex).lerp(
        new THREE.Color(surfaceModel.starColorHex || '#fff4e6'),
        0.4
      )
    );
    const uSunDir = uniform(sunDir.clone());
    const uAtmo = uniform(skyLighting.atmoDensity);
    const uSunCosHalf = uniform(sunCosHalf);

    const dir = positionLocal.normalize();
    const h = clamp(dir.y, -0.15, 1.0);
    const horizonMix = pow(max(1e-4, clamp(h, 0.0, 1.0).oneMinus()), mix(1.2, 2.5, uAtmo));
    const skyBase = mix(uZenith, uHorizon, horizonMix);
    const sunDot = max(1e-4, dot(dir, uSunDir.normalize()));
    const mieHalo = pow(sunDot, 16.0).mul(uAtmo.mul(0.28).add(0.14));
    const aureoleEdge = max(0.0, uSunCosHalf.sub(0.0008));
    const sunCore = smoothstep(aureoleEdge, uSunCosHalf, sunDot).mul(uAtmo.mul(0.42).add(0.28));
    const skyLit = skyBase.add(uSunCol.mul(mieHalo.add(sunCore)));
    const below = mix(uHorizon, uHorizon.mul(0.45), clamp(h.negate().mul(4.0), 0.0, 1.0));
    const finalSky = mix(skyLit, below, smoothstep(0.0, -0.02, h));

    const m = new MeshBasicNodeMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
    });
    m.colorNode = finalSky;
    return m;
  }, [skyLighting, surfaceModel.starColorHex, sunDir, sunCosHalf]);

  const limbMat = useMemo(() => {
    const uColor = uniform(new THREE.Color(skyLighting.horizonHex));
    const fresnel = pow(max(1e-4, max(0.0, dot(normalView.normalize(), positionViewDirection.normalize())).oneMinus()), 3.2);
    const m = new MeshBasicNodeMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.FrontSide,
    });
    m.colorNode = uColor;
    m.opacityNode = fresnel.mul(0.65);
    return m;
  }, [skyLighting.horizonHex]);

  useEffect(() => () => starGeo.dispose(), [starGeo]);
  useEffect(() => () => skyMat.dispose(), [skyMat]);
  useEffect(() => () => limbMat.dispose(), [limbMat]);

  if (mode === 'planet') {
    const showLimb = pressureBar > 0.015 || surfaceModel.isNoSurface;
    return (
      <>
        <color attach="background" args={['#03060e']} />
        <points geometry={starGeo}>
          <pointsMaterial size={1.25} vertexColors transparent opacity={0.9} sizeAttenuation={false} />
        </points>
        {showLimb && (
          <mesh material={limbMat}>
            <sphereGeometry args={[globeRadius + 0.95, 64, 48]} />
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
        <mesh material={skyMat}>
          <sphereGeometry args={[950, 48, 32]} />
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
