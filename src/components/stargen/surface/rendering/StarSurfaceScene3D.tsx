/**
 * Zook Astro — Three.js / R3F Stellar Photosphere & Black Hole Scene
 *
 * Rendering layer: converts pure `GeneratedStarPhotosphereData` and `GeneratedStarPatchData`
 * into Three.js textures & BufferGeometries and renders the interactive 3D canvas.
 */

import React, { useEffect, useMemo, useRef } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib';
import * as THREE from 'three';
import { useOrbitKeyboardNav } from '../../../../core/rendering/useOrbitKeyboardNav';
import { createWebGPURenderer } from '../../../../core/rendering/webgpuRenderer';
import { BlackHoleRelativisticScene } from './BlackHoleRelativisticScene';
import type {
  GeneratedStarPatchData,
  GeneratedStarPhotosphereData,
  StarViewMode,
} from '../data/starSurfaceData';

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

const StarCameraControls: React.FC<{ mode: StarViewMode; isBlackHole: boolean }> = ({
  mode,
  isBlackHole,
}) => {
  const controlsRef = useRef<OrbitControlsImpl | null>(null);
  const { camera } = useThree();

  useEffect(() => {
    if (isBlackHole) {
      camera.position.set(0, 10, 56);
    } else if (mode === 'globe') {
      camera.position.set(0, 14, 62);
    } else {
      camera.position.set(0, 26, 42);
    }
    if (controlsRef.current) {
      controlsRef.current.target.set(0, 0, 0);
      controlsRef.current.update();
    }
  }, [mode, isBlackHole, camera]);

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
  starColorHex: string;
  photosphereData: GeneratedStarPhotosphereData;
  patchData: GeneratedStarPatchData;
}

export const StarSurfaceScene3D: React.FC<StarSurfaceScene3DProps> = ({
  mode,
  autoSpin,
  isBlackHole,
  starMass = 10,
  starColorHex,
  photosphereData,
  patchData,
}) => {
  const textures = useMemo(() => {
    const makeTex = (buf: Uint8Array, srgb: boolean) => {
      const tex = new THREE.DataTexture(buf, photosphereData.width, photosphereData.height, THREE.RGBAFormat);
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.ClampToEdgeWrapping;
      tex.magFilter = THREE.LinearFilter;
      tex.minFilter = THREE.LinearMipmapLinearFilter;
      tex.generateMipmaps = true;
      if (srgb) tex.colorSpace = THREE.SRGBColorSpace;
      tex.needsUpdate = true;
      return tex;
    };
    return {
      surfaceMap: makeTex(photosphereData.colorRgba, true),
      bumpMap: makeTex(photosphereData.bumpRgba, false),
    };
  }, [photosphereData]);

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
      textures.surfaceMap.dispose();
      textures.bumpMap.dispose();
    };
  }, [textures]);
  useEffect(() => () => chunkGeo.dispose(), [chunkGeo]);

  const coronaHex = photosphereData.coronaHex;

  return (
    <Canvas
      camera={{
        position: isBlackHole ? [0, 10, 56] : mode === 'globe' ? [0, 14, 62] : [0, 26, 42],
        fov: 45,
        near: 0.5,
        far: 800,
      }}
      dpr={[1, 2]}
      gl={createWebGPURenderer()}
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
              <>
                <mesh>
                  <sphereGeometry args={[22, 96, 64]} />
                  <meshStandardMaterial
                    map={textures.surfaceMap}
                    bumpMap={textures.bumpMap}
                    bumpScale={0.4}
                    emissiveMap={textures.surfaceMap}
                    emissive="#ffffff"
                    emissiveIntensity={0.88}
                    roughness={0.7}
                  />
                </mesh>
                <mesh>
                  <sphereGeometry args={[23.4, 64, 48]} />
                  <meshBasicMaterial
                    color={coronaHex}
                    transparent
                    opacity={0.18}
                    blending={THREE.AdditiveBlending}
                    depthWrite={false}
                  />
                </mesh>
              </>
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
    </Canvas>
  );
};
