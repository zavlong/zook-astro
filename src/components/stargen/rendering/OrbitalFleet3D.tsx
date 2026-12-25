/**
 * Zook Astro — Orbiting Military Defense Fleet (3–6 Patrolling Warships)
 *
 * Pure rendering module: spawns 3–6 deterministic warships in staggered, gently
 * inclined patrol orbits around Capital & Military Stations, styled to match
 * the empire's species architecture (bio-ships, crystal darts, cybernetic wedges,
 * pelagic mantas, avian raptors, ethereal prisms, and naval dreadnoughts).
 */

import React, { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type { StationSpeciesStyle } from './stationArchitectureProfile';

export interface OrbitalFleet3DProps {
  shipCount: number;
  speciesStyle: StationSpeciesStyle;
  seed: number;
  isPlaying: boolean;
  simTimeRef?: React.MutableRefObject<number>;
  showcase?: boolean;
  hullMat: THREE.Material;
  accentGlowMat: THREE.Material;
  cyanGlowMat: THREE.Material;
  bioMat: THREE.Material;
  bioGlowMat: THREE.Material;
  crystalMat: THREE.Material;
  synthMat: THREE.Material;
  etherealMat: THREE.Material;
}

// Shared module-level ship primitive geometries (nose aligned along +Z!)
const STD_HULL_GEO = new THREE.BoxGeometry(0.11, 0.065, 0.36);
const STD_PROW_GEO = new THREE.ConeGeometry(0.065, 0.16, 4);
const STD_BRIDGE_GEO = new THREE.BoxGeometry(0.055, 0.06, 0.09);
const STD_NACELLE_GEO = new THREE.BoxGeometry(0.04, 0.04, 0.18);
const STD_THRUSTER_GEO = new THREE.SphereGeometry(0.032, 8, 6);

const BIO_BODY_GEO = new THREE.SphereGeometry(0.085, 10, 8);
const BIO_WING_GEO = new THREE.ConeGeometry(0.06, 0.24, 6);
const BIO_TAIL_GEO = new THREE.ConeGeometry(0.03, 0.20, 6);

const CRYS_DART_GEO = new THREE.OctahedronGeometry(0.075, 0);
const SYN_WEDGE_GEO = new THREE.BoxGeometry(0.14, 0.085, 0.32);
const ETH_CORE_GEO = new THREE.OctahedronGeometry(0.065, 0);
const ETH_ARC_GEO = new THREE.TorusGeometry(0.12, 0.012, 6, 20);

interface ShipOrbitSpec {
  orbitR: number;
  tiltX: number;
  tiltZ: number;
  speed: number;
  phase: number;
  scale: number;
  isFlagship: boolean;
  bankRad: number;
}

const WarshipMesh: React.FC<{
  speciesStyle: StationSpeciesStyle;
  isFlagship: boolean;
  hullMat: THREE.Material;
  accentGlowMat: THREE.Material;
  cyanGlowMat: THREE.Material;
  bioMat: THREE.Material;
  bioGlowMat: THREE.Material;
  crystalMat: THREE.Material;
  synthMat: THREE.Material;
  etherealMat: THREE.Material;
}> = ({
  speciesStyle,
  isFlagship,
  hullMat,
  accentGlowMat,
  cyanGlowMat,
  bioMat,
  bioGlowMat,
  crystalMat,
  synthMat,
  etherealMat,
}) => {
  if (speciesStyle === 'biological') {
    return (
      <group>
        <mesh geometry={BIO_BODY_GEO} material={bioMat} scale={[0.85, 0.72, 2.35]} raycast={() => null} />
        <mesh geometry={BIO_BODY_GEO} material={bioGlowMat} position={[0, 0.02, 0.14]} scale={[0.52, 0.42, 0.75]} raycast={() => null} />
        <mesh geometry={BIO_WING_GEO} material={bioMat} position={[0.11, 0, -0.02]} rotation={[Math.PI * 0.5, 0, -Math.PI * 0.35]} raycast={() => null} />
        <mesh geometry={BIO_WING_GEO} material={bioMat} position={[-0.11, 0, -0.02]} rotation={[Math.PI * 0.5, 0, Math.PI * 0.35]} raycast={() => null} />
        <mesh geometry={BIO_TAIL_GEO} material={bioGlowMat} position={[0, 0, -0.24]} rotation={[-Math.PI * 0.5, 0, 0]} raycast={() => null} />
      </group>
    );
  }
  if (speciesStyle === 'crystalline') {
    return (
      <group>
        <mesh geometry={CRYS_DART_GEO} material={crystalMat} scale={[0.75, 0.58, 2.9]} raycast={() => null} />
        <mesh geometry={CRYS_DART_GEO} material={accentGlowMat} position={[0.11, 0, -0.04]} scale={[0.45, 0.32, 1.4]} raycast={() => null} />
        <mesh geometry={CRYS_DART_GEO} material={accentGlowMat} position={[-0.11, 0, -0.04]} scale={[0.45, 0.32, 1.4]} raycast={() => null} />
        <mesh geometry={STD_THRUSTER_GEO} material={cyanGlowMat} position={[0, 0, -0.22]} raycast={() => null} />
      </group>
    );
  }
  if (speciesStyle === 'synthetic') {
    return (
      <group>
        <mesh geometry={SYN_WEDGE_GEO} material={synthMat} scale={isFlagship ? [1.2, 1.15, 1.25] : [0.9, 0.85, 1.0]} raycast={() => null} />
        <mesh geometry={STD_NACELLE_GEO} material={accentGlowMat} position={[0, 0, 0.02]} scale={[0.6, 0.4, 1.65]} raycast={() => null} />
        <mesh geometry={STD_THRUSTER_GEO} material={cyanGlowMat} position={[0, 0, -0.20]} scale={[1.1, 0.8, 0.9]} raycast={() => null} />
      </group>
    );
  }
  if (speciesStyle === 'ethereal') {
    return (
      <group>
        <mesh geometry={ETH_CORE_GEO} material={accentGlowMat} scale={[0.9, 0.9, 1.9]} raycast={() => null} />
        <mesh geometry={ETH_ARC_GEO} material={etherealMat} rotation={[0, Math.PI * 0.5, 0]} raycast={() => null} />
      </group>
    );
  }
  // Standard / Reptilian / Avian / Aquatic detailed warship hull
  const wingScale = speciesStyle === 'avian' || speciesStyle === 'aquatic' ? 1.75 : 1.0;
  return (
    <group>
      <mesh geometry={STD_HULL_GEO} material={hullMat} scale={speciesStyle === 'reptilian' ? [1.3, 1.1, 1.1] : [1, 1, 1]} raycast={() => null} />
      <mesh geometry={STD_PROW_GEO} material={hullMat} position={[0, 0, 0.24]} rotation={[Math.PI * 0.5, Math.PI * 0.25, 0]} raycast={() => null} />
      <mesh geometry={STD_BRIDGE_GEO} material={hullMat} position={[0, 0.058, -0.05]} raycast={() => null} />
      <mesh geometry={STD_NACELLE_GEO} material={hullMat} position={[0.095 * wingScale, 0, -0.08]} scale={[wingScale, 1, 1]} raycast={() => null} />
      <mesh geometry={STD_NACELLE_GEO} material={hullMat} position={[-0.095 * wingScale, 0, -0.08]} scale={[wingScale, 1, 1]} raycast={() => null} />
      <mesh geometry={STD_THRUSTER_GEO} material={cyanGlowMat} position={[0.095 * wingScale, 0, -0.18]} raycast={() => null} />
      <mesh geometry={STD_THRUSTER_GEO} material={cyanGlowMat} position={[-0.095 * wingScale, 0, -0.18]} raycast={() => null} />
      <mesh geometry={STD_THRUSTER_GEO} material={accentGlowMat} position={[0, 0.095, -0.05]} scale={[0.45, 0.45, 0.45]} raycast={() => null} />
    </group>
  );
};

export const OrbitalFleet3D: React.FC<OrbitalFleet3DProps> = React.memo(
  ({
    shipCount,
    speciesStyle,
    seed,
    isPlaying,
    simTimeRef,
    showcase = false,
    hullMat,
    accentGlowMat,
    cyanGlowMat,
    bioMat,
    bioGlowMat,
    crystalMat,
    synthMat,
    etherealMat,
  }) => {
    const shipRefs = useRef<(THREE.Group | null)[]>([]);
    const localTimeRef = useRef<number>(0);

    const ships = useMemo<ShipOrbitSpec[]>(() => {
      const clamped = Math.max(3, Math.min(6, Math.round(shipCount)));
      const out: ShipOrbitSpec[] = [];
      let s = (Math.floor(seed * 131 + 17) * 2654435761) >>> 0;
      const rnd = () => {
        s = (s + 0x6d2b79f5) >>> 0;
        let t = Math.imul(s ^ (s >>> 15), 1 | s);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
      };

      const baseMinR = showcase ? 1.38 : 1.56;
      const stepR = showcase ? 0.14 : 0.22;
      for (let i = 0; i < clamped; i++) {
        const isFlagship = i === 0;
        const isCruiser = i === 1 || (clamped >= 5 && i === 2);
        const dir = i % 2 === 0 ? 1 : -1;
        out.push({
          orbitR: baseMinR + i * stepR + rnd() * 0.08,
          tiltX: (rnd() - 0.5) * 0.42,
          tiltZ: (rnd() - 0.5) * 0.42,
          speed: dir * (isFlagship ? 0.48 : isCruiser ? 0.68 : 0.92 + rnd() * 0.25),
          phase: (i / clamped) * Math.PI * 2 + rnd() * 0.5,
          scale: isFlagship ? 1.25 : isCruiser ? 0.98 : 0.76,
          isFlagship,
          bankRad: dir * 0.22,
        });
      }
      return out;
    }, [shipCount, seed, showcase]);

    useFrame((_, delta) => {
      const dt = Math.min(delta, 0.05);
      if (isPlaying || showcase) {
        localTimeRef.current += dt * (showcase ? 0.75 : 1.0);
      }
      const t = simTimeRef && !showcase ? simTimeRef.current * 4.5 + localTimeRef.current : localTimeRef.current;

      for (let i = 0; i < ships.length; i++) {
        const grp = shipRefs.current[i];
        if (!grp) continue;
        const sp = ships[i];
        const ang = sp.phase + t * sp.speed;
        grp.position.set(Math.cos(ang) * sp.orbitR, 0, Math.sin(ang) * sp.orbitR);
        // Velocity tangent along circle is (-sin(ang), 0, cos(ang)); +Z maps to (sin(ry), 0, cos(ry))
        const dirSign = sp.speed >= 0 ? 0 : Math.PI;
        grp.rotation.set(0, -ang + dirSign, sp.bankRad);
      }
    });

    if (shipCount <= 0) return null;

    return (
      <group>
        {ships.map((sp, idx) => (
          <group key={`fleet-orb-${idx}`} rotation={[sp.tiltX, 0, sp.tiltZ]}>
            <group
              ref={(el) => {
                shipRefs.current[idx] = el;
              }}
              position={[Math.cos(sp.phase) * sp.orbitR, 0, Math.sin(sp.phase) * sp.orbitR]}
              scale={sp.scale}
            >
              <WarshipMesh
                speciesStyle={speciesStyle}
                isFlagship={sp.isFlagship}
                hullMat={hullMat}
                accentGlowMat={accentGlowMat}
                cyanGlowMat={cyanGlowMat}
                bioMat={bioMat}
                bioGlowMat={bioGlowMat}
                crystalMat={crystalMat}
                synthMat={synthMat}
                etherealMat={etherealMat}
              />
            </group>
          </group>
        ))}
      </group>
    );
  }
);

OrbitalFleet3D.displayName = 'OrbitalFleet3D';
