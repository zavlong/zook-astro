import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import {
  createInstancedStarfield,
  createTSLAtmosphereLimbMaterial,
  createTSLSkyDomeMaterial,
} from '../../../../core/rendering/webgpu';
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

  const starVis =
    mode === 'planet'
      ? 0.9
      : pressureBar < 0.35 && !surfaceModel.isNoSurface
      ? Math.max(0.2, 1 - pressureBar * 2.5)
      : 0;

  const starfield = useMemo(() => {
    const count = 1400;
    const positions = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);
    const sizes = new Float32Array(count);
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
      positions[i * 3] = rad * sq * Math.cos(theta);
      positions[i * 3 + 1] = rad * u;
      positions[i * 3 + 2] = rad * sq * Math.sin(theta);

      const tint = rand();
      const bright = 0.55 + rand() * 0.45;
      colors[i * 3] = tint > 0.7 ? bright : bright * 0.85;
      colors[i * 3 + 1] = bright * 0.92;
      colors[i * 3 + 2] = tint < 0.35 ? bright : bright * 0.88;
      sizes[i] = 1.6 + rand() * 1.6;
    }
    const sf = createInstancedStarfield({
      positions,
      colors,
      sizes,
      style: 'soft-glow',
      opacity: 0.9,
      distanceScale: mode === 'planet' ? 420 : 950,
      minPixelSize: 1.3,
      maxPixelSize: 3.4,
      depthWrite: false,
      depthTest: true,
    });
    sf.material.fog = false;
    return sf;
  }, [surfaceModel.seed, mode]);

  useEffect(() => {
    starfield.uniforms.opacity.value = starVis;
  }, [starfield, starVis]);

  useEffect(() => () => starfield.dispose(), [starfield]);

  const sunDir = useMemo(() => new THREE.Vector3(0.55, 0.42, 0.45).normalize(), []);
  const sunDist = 720;
  const sunAngularDeg = Math.max(0.03, Math.min(75, surfaceModel.starAngularDiameterDeg || 0.53));
  const sunHalfAngleRad = (sunAngularDeg * Math.PI) / 360;
  const sunCosHalf = Math.cos(sunHalfAngleRad);
  const sunRadius = Math.max(0.45, sunDist * Math.tan(sunHalfAngleRad));

  const skyHandle = useMemo(
    () =>
      createTSLSkyDomeMaterial({
        zenithHex: skyLighting.zenithHex,
        horizonHex: skyLighting.horizonHex,
        sunColorHex: skyLighting.sunLightHex,
        sunDir,
        atmoDensity: skyLighting.atmoDensity,
        sunCosHalfAngle: sunCosHalf,
      }),
    [skyLighting.zenithHex, skyLighting.horizonHex, skyLighting.sunLightHex, skyLighting.atmoDensity, sunDir, sunCosHalf]
  );

  useEffect(() => () => skyHandle.dispose(), [skyHandle]);

  const limbHandle = useMemo(
    () => createTSLAtmosphereLimbMaterial(skyLighting.horizonHex, 0.65),
    [skyLighting.horizonHex]
  );

  useEffect(() => () => limbHandle.dispose(), [limbHandle]);

  if (mode === 'planet') {
    const showLimb = pressureBar > 0.015 || surfaceModel.isNoSurface;
    return (
      <>
        <color attach="background" args={['#03060e']} />
        <primitive object={starfield.sprite} />
        {showLimb && (
          <mesh material={limbHandle.material}>
            <sphereGeometry args={[globeRadius + 0.95, 64, 48]} />
          </mesh>
        )}
      </>
    );
  }

  const fogNear = pressureBar > 0.015 || surfaceModel.isNoSurface ? 240 : 520;
  const fogFar = pressureBar > 0.015 || surfaceModel.isNoSurface ? 820 : 1200;

  return (
    <>
      <color attach="background" args={[skyLighting.horizonHex]} />
      <fog attach="fog" args={[skyLighting.fogHex, fogNear, fogFar]} />

      <group ref={skyGroupRef}>
        {/* Atmospheric Sky Dome */}
        <mesh material={skyHandle.material}>
          <sphereGeometry args={[950, 48, 32]} />
        </mesh>

        {/* Stars on thin / airless worlds */}
        {starVis > 0.05 && <primitive object={starfield.sprite} />}

        {/* Host Star Disc (exact angular diameter, zero parallax) */}
        <mesh position={[sunDir.x * sunDist, sunDir.y * sunDist, sunDir.z * sunDist]}>
          <sphereGeometry args={[sunRadius, 24, 16]} />
          <meshBasicMaterial color={surfaceModel.starColorHex || '#fff4e6'} fog={false} />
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
