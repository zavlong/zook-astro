/**
 * SystemScene3D environmental meshes: WebGPU instanced deep-space starfield,
 * asteroid/Kuiper belt clouds, binary split orbits, and HZ/snowline rings.
 */

import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import {
  createInstancedStarfield,
  createTSLZoneRingMaterial,
} from '../../../core/rendering/webgpu';
import type { System3DBeltSpec, System3DSplitKinematic } from '../generation/system3DLayoutGen';

export const BgStarfield: React.FC<{ maxExtentScene?: number }> = () => {
  const starfield = useMemo(() => {
    const count = 1500;
    const pos = new Float32Array(count * 3);
    const col = new Float32Array(count * 3);
    const sizes = new Float32Array(count);
    let s = 0x517cc1b7;
    const rand = () => {
      s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
      return s / 4294967296;
    };
    // Fixed sky-sphere shell centered on Pass 1 skyCamera at (0, 0, 0)
    const bgR = 1600;
    for (let i = 0; i < count; i++) {
      const u = rand() * 2 - 1;
      const th = rand() * Math.PI * 2;
      const r = bgR + rand() * 500;
      const sq = Math.sqrt(Math.max(0, 1 - u * u));
      pos[i * 3] = r * sq * Math.cos(th);
      pos[i * 3 + 1] = r * u;
      pos[i * 3 + 2] = r * sq * Math.sin(th);
      const b = 0.3 + rand() * 0.52;
      col[i * 3] = b * (0.85 + rand() * 0.15);
      col[i * 3 + 1] = b * 0.9;
      col[i * 3 + 2] = b * (0.9 + rand() * 0.1);
      sizes[i] = 1.0 + rand() * 1.2;
    }
    const sf = createInstancedStarfield({
      positions: pos,
      colors: col,
      sizes,
      count,
      style: 'soft-glow',
      opacity: 0.72,
      distanceScale: bgR * 1.25,
      minDistance: 50,
      minPixelSize: 1.3,
      maxPixelSize: 3.4,
      depthWrite: false,
      depthTest: false,
    });
    sf.sprite.frustumCulled = false;
    return sf;
  }, []);

  useEffect(() => () => starfield.dispose(), [starfield]);

  return <primitive object={starfield.sprite} renderOrder={-5} raycast={() => null} />;
};

export const BeltCloud: React.FC<{
  belt: System3DBeltSpec;
  simTimeRef: React.MutableRefObject<number>;
}> = ({ belt, simTimeRef }) => {
  const ref = useRef<THREE.Group | null>(null);
  const starfield = useMemo(() => {
    const count = belt.positions.length / 3;
    const positions = new Float32Array(belt.positions);
    const colors = new Float32Array(belt.colors.length);
    const sizes = new Float32Array(count);

    let outerRadiusScene = 24;
    for (let i = 0; i < count; i++) {
      const px = positions[i * 3];
      const pz = positions[i * 3 + 2];
      const r = Math.hypot(px, pz);
      if (r > outerRadiusScene) outerRadiusScene = r;

      const srcSize = belt.sizes && belt.sizes.length === count ? belt.sizes[i] : 1.4;
      sizes[i] = Math.max(1.0, Math.min(3.4, srcSize * 1.18));

      // Crisp rocky amber-gray & icy cyan-white glitter visible from default Orrery framing
      const cr = belt.colors[i * 3];
      const cg = belt.colors[i * 3 + 1];
      const cb = belt.colors[i * 3 + 2];
      if (belt.isIcy) {
        colors[i * 3] = Math.min(1.0, cr * 1.25 + 0.14);
        colors[i * 3 + 1] = Math.min(1.0, cg * 1.24 + 0.14);
        colors[i * 3 + 2] = Math.min(1.0, cb * 1.15 + 0.1);
      } else {
        colors[i * 3] = Math.min(1.0, cr * 1.32 + 0.12);
        colors[i * 3 + 1] = Math.min(1.0, cg * 1.22 + 0.08);
        colors[i * 3 + 2] = Math.min(1.0, cb * 1.1 + 0.05);
      }
    }

    const sf = createInstancedStarfield({
      positions,
      colors,
      sizes,
      count,
      style: 'soft-glow',
      opacity: belt.isIcy ? 0.85 : 0.78,
      blending: THREE.AdditiveBlending,
      distanceScale: Math.max(120, outerRadiusScene * 2.2),
      minDistance: 6,
      minPixelSize: 1.6,
      maxPixelSize: 4.5,
    });
    sf.sprite.frustumCulled = false;
    sf.sprite.raycast = () => null;
    return sf;
  }, [belt]);

  useEffect(() => () => starfield.dispose(), [starfield]);

  useFrame(() => {
    if (ref.current) {
      ref.current.rotation.y = -simTimeRef.current * belt.angularSpeedRadPerYr;
    }
  });

  return (
    <group ref={ref}>
      <primitive object={starfield.sprite} raycast={() => null} />
    </group>
  );
};

export const SplitOrbitNode: React.FC<{ split: System3DSplitKinematic }> = ({ split }) => {
  const geo1 = useMemo(() => {
    if (split.r1Scene <= 0.05) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(split.orbit1Positions, 3));
    return g;
  }, [split.r1Scene, split.orbit1Positions]);

  const geo2 = useMemo(() => {
    if (split.r2Scene <= 0.05 || Math.abs(split.r2Scene - split.r1Scene) <= 0.08) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(split.orbit2Positions, 3));
    return g;
  }, [split.r1Scene, split.r2Scene, split.orbit2Positions]);

  useEffect(() => {
    return () => {
      geo1?.dispose();
      geo2?.dispose();
    };
  }, [geo1, geo2]);

  const opacity = split.parentBaryKey ? 0.42 : 0.32;

  return (
    <>
      {geo1 && (
        <lineSegments geometry={geo1}>
          <lineBasicMaterial color="#f59e0b" transparent opacity={opacity} depthWrite={false} />
        </lineSegments>
      )}
      {geo2 && (
        <lineSegments geometry={geo2}>
          <lineBasicMaterial color="#f59e0b" transparent opacity={opacity} depthWrite={false} />
        </lineSegments>
      )}
    </>
  );
};

export const ZoneOverlayRings: React.FC<{
  hzInner: number;
  hzOuter: number;
  ammoniaHzInner: number;
  ammoniaHzOuter: number;
  snowLine: number;
}> = ({ hzInner, hzOuter, ammoniaHzInner, ammoniaHzOuter, snowLine }) => {
  const hzRing = useMemo(() => {
    if (hzOuter <= hzInner) return null;
    return {
      geo: new THREE.RingGeometry(hzInner, hzOuter, 128),
      mat: createTSLZoneRingMaterial({
        colorHex: '#10b981',
        innerRadius: hzInner,
        outerRadius: hzOuter,
        bandOpacity: 0.065,
        rimOpacity: 0.28,
      }),
    };
  }, [hzInner, hzOuter]);

  const ammoniaHzRing = useMemo(() => {
    if (ammoniaHzOuter <= ammoniaHzInner || ammoniaHzInner <= 0) return null;
    return {
      geo: new THREE.RingGeometry(ammoniaHzInner, ammoniaHzOuter, 128),
      mat: createTSLZoneRingMaterial({
        colorHex: '#3b82f6',
        innerRadius: ammoniaHzInner,
        outerRadius: ammoniaHzOuter,
        bandOpacity: 0.055,
        rimOpacity: 0.25,
      }),
    };
  }, [ammoniaHzInner, ammoniaHzOuter]);

  const snowRing = useMemo(() => {
    if (snowLine <= 2) return null;
    const halfW = Math.max(0.18, Math.min(0.6, snowLine * 0.008));
    const inner = Math.max(0.5, snowLine - halfW);
    const outer = snowLine + halfW;
    return {
      geo: new THREE.RingGeometry(inner, outer, 128),
      mat: createTSLZoneRingMaterial({
        colorHex: '#bae6fd',
        innerRadius: inner,
        outerRadius: outer,
        rimOpacity: 0.28,
        isLine: true,
      }),
    };
  }, [snowLine]);

  useEffect(() => {
    return () => {
      hzRing?.geo.dispose();
      hzRing?.mat.dispose();
      ammoniaHzRing?.geo.dispose();
      ammoniaHzRing?.mat.dispose();
      snowRing?.geo.dispose();
      snowRing?.mat.dispose();
    };
  }, [hzRing, ammoniaHzRing, snowRing]);

  return (
    <>
      {hzRing && (
        <mesh
          geometry={hzRing.geo}
          material={hzRing.mat.material}
          rotation={[-Math.PI / 2, 0, 0]}
          position={[0, -0.05, 0]}
          raycast={() => null}
        />
      )}
      {ammoniaHzRing && (
        <mesh
          geometry={ammoniaHzRing.geo}
          material={ammoniaHzRing.mat.material}
          rotation={[-Math.PI / 2, 0, 0]}
          position={[0, -0.06, 0]}
          raycast={() => null}
        />
      )}
      {snowRing && (
        <mesh
          geometry={snowRing.geo}
          material={snowRing.mat.material}
          rotation={[-Math.PI / 2, 0, 0]}
          position={[0, -0.03, 0]}
          raycast={() => null}
        />
      )}
    </>
  );
};
