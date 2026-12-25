/**
 * Zook Astro — WebGPU / TSL Stellar Photosphere & Black Hole Scene
 *
 * Rendering layer: renders stellar globes via TSL photosphere + corona materials,
 * 100^2 plasma patches, and Schwarzschild black holes on `<WebGPUCanvas>`.
 */

import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib';
import * as THREE from 'three';
import {
  WebGPUCanvas,
  createTSLStarCoronaMaterial,
  createTSLStarMaterial,
} from '../../../../core/rendering/webgpu';
import { useOrbitKeyboardNav } from '../../../../core/rendering/useOrbitKeyboardNav';
import type { SpectralCategory } from '../../../../types/astrophysics';
import { BlackHoleRelativisticScene } from './BlackHoleRelativisticScene';
import type {
  GeneratedStarPatchData,
  GeneratedStarPhotosphereData,
  StarViewMode,
} from '../data/starSurfaceData';

function inferSpectralCategory(teff: number, phase: string): SpectralCategory {
  if (/black hole|neutron|white dwarf/i.test(phase)) return 'remnant';
  if (teff < 5200) return 'km';
  if (teff < 6000) return 'g';
  if (teff < 10000) return 'af';
  return 'ob';
}

const StarSpinGroup: React.FC<{ autoSpin: boolean; children: React.ReactNode }> = ({
  autoSpin,
  children,
}) => {
  const ref = useRef<THREE.Group | null>(null);
  useFrame((_, delta) => {
    if (autoSpin && ref.current) {
      ref.current.rotation.y += delta * 0.25;
    }
  });
  return <group ref={ref}>{children}</group>;
};

const TSLStarGlobe: React.FC<{
  starTeff: number;
  starPhase: string;
  starSpectralType: string;
  starColorHex: string;
  coronaHex: string;
}> = ({ starTeff, starPhase, starSpectralType, starColorHex, coronaHex }) => {
  const spectralCat = useMemo(
    () => inferSpectralCategory(starTeff, starPhase),
    [starTeff, starPhase]
  );

  const starHandle = useMemo(
    () =>
      createTSLStarMaterial({
        teff: starTeff,
        phase: starPhase,
        spectralCat,
        spectralMK: starSpectralType,
        baseHex: starColorHex,
      }),
    [starTeff, starPhase, spectralCat, starSpectralType, starColorHex]
  );

  const coronaHandle = useMemo(
    () => createTSLStarCoronaMaterial(coronaHex, 0.95),
    [coronaHex]
  );

  useEffect(() => () => starHandle.dispose(), [starHandle]);
  useEffect(() => () => coronaHandle.dispose(), [coronaHandle]);

  useFrame(({ clock }) => {
    starHandle.updateTime(clock.getElapsedTime());
  });

  return (
    <>
      <mesh material={starHandle.material}>
        <sphereGeometry args={[22, 96, 64]} />
      </mesh>
      <mesh material={coronaHandle.material}>
        <sphereGeometry args={[25.2, 64, 48]} />
      </mesh>
    </>
  );
};

const StarCameraControls: React.FC<{ mode: StarViewMode; isBlackHole: boolean }> = ({
  mode,
  isBlackHole,
}) => {
  const controlsRef = useRef<OrbitControlsImpl | null>(null);

  useOrbitKeyboardNav(controlsRef, {
    minSpeed: 10,
    maxSpeed: 120,
    yawSpeed: 1.35,
  });

  return (
    <OrbitControls
      ref={controlsRef}
      enableDamping
      dampingFactor={0.08}
      minDistance={isBlackHole ? 18 : mode === 'globe' ? 32 : 8}
      maxDistance={180}
    />
  );
};

export interface StarSurfaceScene3DProps {
  mode: StarViewMode;
  autoSpin: boolean;
  isBlackHole: boolean;
  starMass?: number;
  starTeff?: number;
  starPhase?: string;
  starSpectralType?: string;
  starColorHex: string;
  photosphereData: GeneratedStarPhotosphereData;
  patchData: GeneratedStarPatchData;
}

export const StarSurfaceScene3D: React.FC<StarSurfaceScene3DProps> = ({
  mode,
  autoSpin,
  isBlackHole,
  starMass = 10,
  starTeff = 5778,
  starPhase = 'Main Sequence',
  starSpectralType = 'G2V',
  starColorHex,
  photosphereData,
  patchData,
}) => {
  const chunkGeo = useMemo(() => {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(patchData.positions, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(patchData.normals, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(patchData.colors, 3));
    geo.setIndex(new THREE.BufferAttribute(patchData.indices, 1));
    geo.computeBoundingSphere();
    return geo;
  }, [patchData]);

  useEffect(() => {
    return () => {
      chunkGeo.dispose();
    };
  }, [chunkGeo]);

  const coronaHex = photosphereData.coronaHex;

  return (
    <WebGPUCanvas
      key={`${mode}-${isBlackHole ? 'bh' : 'star'}`}
      camera={{
        position: isBlackHole ? [0, 10, 56] : mode === 'globe' ? [0, 14, 62] : [0, 26, 42],
        fov: 45,
        near: 0.5,
        far: 800,
      }}
      dpr={[1, 1.5]}
    >
      <color attach="background" args={['#04060c']} />
      {isBlackHole ? (
        <BlackHoleRelativisticScene autoSpin={autoSpin} starMass={starMass} />
      ) : (
        <>
          <ambientLight intensity={0.45} color={coronaHex} />
          <pointLight position={[0, 25, 25]} intensity={2.2} color={starColorHex} />

          <StarSpinGroup autoSpin={autoSpin && mode === 'globe'}>
            {mode === 'globe' ? (
              <TSLStarGlobe
                starTeff={starTeff}
                starPhase={starPhase}
                starSpectralType={starSpectralType}
                starColorHex={starColorHex}
                coronaHex={coronaHex}
              />
            ) : (
              <mesh geometry={chunkGeo}>
                <meshStandardMaterial
                  vertexColors
                  emissive={coronaHex}
                  emissiveIntensity={0.35}
                  roughness={0.55}
                />
              </mesh>
            )}
          </StarSpinGroup>
        </>
      )}

      <StarCameraControls mode={mode} isBlackHole={isBlackHole} />
    </WebGPUCanvas>
  );
};
