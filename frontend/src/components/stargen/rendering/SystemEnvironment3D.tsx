/**
 * SystemScene3D environmental meshes: WebGPU instanced deep-space starfield,
 * asteroid/Kuiper belt clouds, binary split orbits, and HZ/snowline rings.
 */

import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { createInstancedStarfield } from '../../../core/rendering/webgpu';
import type { System3DBeltSpec, System3DSplitKinematic } from '../generation/system3DLayoutGen';

export const BgStarfield: React.FC<{ maxExtentScene: number }> = ({ maxExtentScene }) => {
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
    const bgR = Math.max(4200, maxExtentScene * 3.2);
    for (let i = 0; i < count; i++) {
      const u = rand() * 2 - 1;
      const th = rand() * Math.PI * 2;
      const r = bgR + rand() * bgR * 0.25;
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
      opacity: 0.7,
      distanceScale: bgR * 1.2,
      minDistance: 50,
      minPixelSize: 1.3,
      maxPixelSize: 3.4,
    });
    sf.sprite.frustumCulled = false;
    return sf;
  }, [maxExtentScene]);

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
    const sizes = new Float32Array(count).fill(1.6);
    const sf = createInstancedStarfield({
      positions: new Float32Array(belt.positions),
      colors: new Float32Array(belt.colors),
      sizes,
      count,
      style: 'soft-glow',
      opacity: 0.72,
      blending: THREE.NormalBlending,
      distanceScale: 60,
      minDistance: 4,
      minPixelSize: 1.4,
      maxPixelSize: 4.0,
    });
    sf.sprite.frustumCulled = false;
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
  const hzGeo = useMemo(
    () => (hzOuter > hzInner ? new THREE.RingGeometry(hzInner, hzOuter, 128) : null),
    [hzInner, hzOuter]
  );
  const ammoniaHzGeo = useMemo(
    () =>
      ammoniaHzOuter > ammoniaHzInner && ammoniaHzInner > 0
        ? new THREE.RingGeometry(ammoniaHzInner, ammoniaHzOuter, 128)
        : null,
    [ammoniaHzInner, ammoniaHzOuter]
  );
  const snowGeo = useMemo(() => {
    if (snowLine <= 2) return null;
    const halfW = Math.max(0.14, Math.min(0.45, snowLine * 0.006));
    return new THREE.RingGeometry(Math.max(0.5, snowLine - halfW), snowLine + halfW, 128);
  }, [snowLine]);

  useEffect(() => {
    return () => {
      hzGeo?.dispose();
      ammoniaHzGeo?.dispose();
      snowGeo?.dispose();
    };
  }, [hzGeo, ammoniaHzGeo, snowGeo]);

  return (
    <>
      {hzGeo && (
        <mesh geometry={hzGeo} rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.05, 0]}>
          <meshBasicMaterial
            color="#10b981"
            transparent
            opacity={0.17}
            depthWrite={false}
            side={THREE.DoubleSide}
          />
        </mesh>
      )}
      {ammoniaHzGeo && (
        <mesh geometry={ammoniaHzGeo} rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.06, 0]}>
          <meshBasicMaterial
            color="#3b82f6"
            transparent
            opacity={0.16}
            depthWrite={false}
            side={THREE.DoubleSide}
          />
        </mesh>
      )}
      {snowGeo && (
        <mesh geometry={snowGeo} rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.03, 0]}>
          <meshBasicMaterial
            color="#bae6fd"
            transparent
            opacity={0.22}
            depthWrite={false}
            side={THREE.DoubleSide}
          />
        </mesh>
      )}
    </>
  );
};
