/**
 * Zook Astro — Three.js / R3F Stellar Photosphere & Black Hole Scene
 *
 * Rendering layer: converts pure `GeneratedStarPhotosphereData` and `GeneratedStarPatchData`
 * into Three.js textures & BufferGeometries and renders the interactive 3D canvas.
 */

import React, { useEffect, useMemo, useRef } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import * as THREE from 'three';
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

const StarCameraControls: React.FC<{ mode: StarViewMode }> = ({ mode }) => {
  const { camera } = useThree();
  const keysRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    const down = (e: KeyboardEvent) => keysRef.current.add(e.code);
    const up = (e: KeyboardEvent) => keysRef.current.delete(e.code);
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
    };
  }, []);

  useFrame((_, delta) => {
    if (mode !== 'photosphere' || keysRef.current.size === 0) return;
    const speed = 18 * Math.min(0.05, delta);
    const fwd = new THREE.Vector3();
    camera.getWorldDirection(fwd);
    fwd.y = 0;
    if (fwd.lengthSq() > 1e-5) fwd.normalize();
    const right = new THREE.Vector3().crossVectors(fwd, camera.up).normalize();
    if (keysRef.current.has('KeyW')) camera.position.addScaledVector(fwd, speed);
    if (keysRef.current.has('KeyS')) camera.position.addScaledVector(fwd, -speed);
    if (keysRef.current.has('KeyD')) camera.position.addScaledVector(right, speed);
    if (keysRef.current.has('KeyA')) camera.position.addScaledVector(right, -speed);
    if (keysRef.current.has('KeyR')) camera.position.y += speed;
    if (keysRef.current.has('KeyF')) camera.position.y = Math.max(8, camera.position.y - speed);
  });

  return (
    <OrbitControls
      enableDamping
      dampingFactor={0.08}
      minDistance={mode === 'globe' ? 32 : 8}
      maxDistance={180}
    />
  );
};

export interface StarSurfaceScene3DProps {
  mode: StarViewMode;
  autoSpin: boolean;
  isBlackHole: boolean;
  starColorHex: string;
  photosphereData: GeneratedStarPhotosphereData;
  patchData: GeneratedStarPatchData;
}

export const StarSurfaceScene3D: React.FC<StarSurfaceScene3DProps> = ({
  mode,
  autoSpin,
  isBlackHole,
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
      chunkGeo.dispose();
    };
  }, [textures, chunkGeo]);

  const coronaHex = photosphereData.coronaHex;

  return (
    <Canvas
      key={`${mode}-${isBlackHole ? 'bh' : 'star'}`}
      camera={{ position: mode === 'globe' ? [0, 14, 62] : [0, 26, 42], fov: 45, near: 0.5, far: 800 }}
      dpr={[1, 2]}
    >
      <color attach="background" args={['#04060c']} />
      <ambientLight intensity={0.45} color={coronaHex} />
      <pointLight position={[0, 25, 25]} intensity={2.2} color={starColorHex} />

      <StarSpinGroup autoSpin={autoSpin && mode === 'globe'}>
        {isBlackHole ? (
          <>
            <mesh>
              <sphereGeometry args={[14, 64, 48]} />
              <meshBasicMaterial color="#000000" />
            </mesh>
            <mesh rotation={[Math.PI * 0.44, 0.15, 0]}>
              <ringGeometry args={[17, 36, 96]} />
              <meshBasicMaterial color="#ff8a3d" side={THREE.DoubleSide} transparent opacity={0.85} />
            </mesh>
            <mesh rotation={[Math.PI * 0.44, 0.15, 0]}>
              <ringGeometry args={[15.2, 17, 96]} />
              <meshBasicMaterial color="#fff3d6" side={THREE.DoubleSide} />
            </mesh>
          </>
        ) : mode === 'globe' ? (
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

      <StarCameraControls mode={mode} />
    </Canvas>
  );
};
