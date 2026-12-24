/**
 * Zook Astro — 3D Orbiting Space Station Renderer for Colonized Worlds
 *
 * Pure rendering layer: uses module-level shared Three.js primitive geometries
 * to render miniature orbiting stations around colonized planets in SystemScene3D.
 */

import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type { ColonyDesignation, SectorEmpire } from '../../../core/generation/empireGen';

export interface PlanetClaimInfo {
  empire: SectorEmpire;
  key: string;
  designation: ColonyDesignation;
}

export interface OrbitalStation3DProps {
  planetRadius: number;
  hasRings: boolean;
  ringOuterRadius: number;
  firstMoonOrbitRadius?: number;
  claimInfo: PlanetClaimInfo;
  simTimeRef: React.MutableRefObject<number>;
  isPlaying: boolean;
  seed: number;
}

// Module-level shared primitive geometries (zero per-instance allocations/leaks)
const SPINE_GEO = new THREE.CylinderGeometry(0.14, 0.14, 1.35, 10);
const HAB_RING_GEO = new THREE.TorusGeometry(0.72, 0.11, 10, 28);
const CAPITAL_RING_GEO = new THREE.TorusGeometry(0.46, 0.08, 8, 22);
const SPOKE_GEO = new THREE.BoxGeometry(1.42, 0.06, 0.06);
const SOLAR_WING_GEO = new THREE.BoxGeometry(1.9, 0.03, 0.34);
const BEACON_GEO = new THREE.SphereGeometry(0.18, 12, 10);

const ORBIT_SEGMENTS = 64;
const ORBIT_TILT_RAD = 0.32; // ~18° inclined orbital plane
const ORBIT_RATE_RAD_PER_YR = 18.0;

export const OrbitalStation3D: React.FC<OrbitalStation3DProps> = React.memo(
  ({
    planetRadius,
    hasRings,
    ringOuterRadius,
    firstMoonOrbitRadius,
    claimInfo,
    simTimeRef,
    isPlaying,
    seed,
  }) => {
    const stationGroupRef = useRef<THREE.Group | null>(null);
    const ringRef = useRef<THREE.Group | null>(null);

    const isCapital = claimInfo.designation === 'Capital';
    const empireColor = claimInfo.empire.color || '#22d3ee';

    const stationOrbitR = useMemo(() => {
      let r = hasRings
        ? Math.max(planetRadius * 1.75, ringOuterRadius * 1.15)
        : planetRadius * 1.7;
      if (firstMoonOrbitRadius && firstMoonOrbitRadius > planetRadius * 2.15) {
        r = Math.min(r, firstMoonOrbitRadius * 0.68);
      }
      return Math.max(planetRadius * 1.28, r);
    }, [planetRadius, hasRings, ringOuterRadius, firstMoonOrbitRadius]);

    const stationScale = planetRadius * (isCapital ? 0.28 : 0.22);
    const initialPhase = ((seed * 1.6180339) % 1) * Math.PI * 2;
    const nodeYaw = ((seed * 2.71828) % 1) * Math.PI * 2;

    const orbitGeo = useMemo(() => {
      const positions = new Float32Array(ORBIT_SEGMENTS * 2 * 3);
      for (let i = 0; i < ORBIT_SEGMENTS; i++) {
        const a0 = (i / ORBIT_SEGMENTS) * Math.PI * 2;
        const a1 = ((i + 1) / ORBIT_SEGMENTS) * Math.PI * 2;
        const o = i * 6;
        positions[o] = Math.cos(a0) * stationOrbitR;
        positions[o + 1] = 0;
        positions[o + 2] = Math.sin(a0) * stationOrbitR;
        positions[o + 3] = Math.cos(a1) * stationOrbitR;
        positions[o + 4] = 0;
        positions[o + 5] = Math.sin(a1) * stationOrbitR;
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      return g;
    }, [stationOrbitR]);

    const materials = useMemo(() => {
      const hullMat = new THREE.MeshBasicMaterial({
        color: '#cbd5e1',
      });
      const accentMat = new THREE.MeshBasicMaterial({
        color: empireColor,
      });
      const wingMat = new THREE.MeshBasicMaterial({
        color: '#38bdf8',
      });
      const beaconMat = new THREE.MeshBasicMaterial({
        color: isCapital ? '#fbbf24' : empireColor,
      });
      const orbitLineMat = new THREE.LineBasicMaterial({
        color: empireColor,
        transparent: true,
        opacity: 0.42,
        depthWrite: false,
      });
      return { hullMat, accentMat, wingMat, beaconMat, orbitLineMat };
    }, [empireColor, isCapital]);

    useEffect(() => {
      return () => {
        orbitGeo.dispose();
        materials.hullMat.dispose();
        materials.accentMat.dispose();
        materials.wingMat.dispose();
        materials.beaconMat.dispose();
        materials.orbitLineMat.dispose();
      };
    }, [orbitGeo, materials]);

    useFrame((_, delta) => {
      const sg = stationGroupRef.current;
      if (sg) {
        const angle = initialPhase + simTimeRef.current * ORBIT_RATE_RAD_PER_YR;
        sg.position.set(
          Math.cos(angle) * stationOrbitR,
          0,
          Math.sin(angle) * stationOrbitR
        );
        sg.rotation.y = -angle;
      }
      if (ringRef.current && isPlaying) {
        ringRef.current.rotation.y += Math.min(delta, 0.05) * 1.3;
      }
    });

    return (
      <group rotation={[0, nodeYaw, ORBIT_TILT_RAD]}>
        <lineSegments
          geometry={orbitGeo}
          material={materials.orbitLineMat}
          raycast={() => null}
        />
        <group
          ref={stationGroupRef}
          position={[
            Math.cos(initialPhase) * stationOrbitR,
            0,
            Math.sin(initialPhase) * stationOrbitR,
          ]}
          scale={stationScale}
        >
          {/* Central docking spine */}
          <mesh geometry={SPINE_GEO} material={materials.hullMat} raycast={() => null} />

          {/* Twin solar / radiator wing arrays */}
          <mesh
            geometry={SOLAR_WING_GEO}
            material={materials.wingMat}
            position={[0, -0.34, 0]}
            raycast={() => null}
          />

          {/* Rotating centrifuge habitat ring & radial spokes */}
          <group ref={ringRef}>
            <mesh
              geometry={HAB_RING_GEO}
              material={materials.accentMat}
              rotation={[Math.PI * 0.5, 0, 0]}
              raycast={() => null}
            />
            <mesh geometry={SPOKE_GEO} material={materials.hullMat} raycast={() => null} />
            <mesh
              geometry={SPOKE_GEO}
              material={materials.hullMat}
              rotation={[0, Math.PI * 0.5, 0]}
              raycast={() => null}
            />
            {isCapital && (
              <mesh
                geometry={CAPITAL_RING_GEO}
                material={materials.beaconMat}
                position={[0, 0.36, 0]}
                rotation={[Math.PI * 0.5, 0, 0]}
                raycast={() => null}
              />
            )}
          </group>

          {/* Navigation beacon */}
          <mesh
            geometry={BEACON_GEO}
            material={materials.beaconMat}
            position={[0, 0.72, 0]}
            raycast={() => null}
          />
        </group>
      </group>
    );
  }
);
