/**
 * Zook Astro: Early Space Age — Live 3D Orbiting Ships & Stations in Planet Globe View
 *
 * Renders completed orbital stations (Truss, rotating Stanford Torus, counter-rotating
 * O'Neill Cylinder), floating cloud-deck Aerostats, and docked Snap-Tree ships gently
 * orbiting around the 3D planet globe (`PLANET_RADIUS = 1.0`). WebGPU-safe PBR +
 * emissive bounce lighting (does not affect the TSL planet shader).
 */

import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { buildLegacyShipAssembly } from '../sim/craftAssembly';
import { isFleetInTransit } from '../sim/fleetTransit';
import type { GameState, WorldBody } from '../sim/types';
import { LiveShipAssembly3D, LiveStationAssembly3D } from './designer/LiveCraft3D';
import type { LiveStationRenderSpec } from './designer/liveCraftBuilder';

const ORBIT_SEGMENTS = 72;

function OrbitPathRing({ radius, tiltX, tiltZ, color }: { radius: number; tiltX: number; tiltZ: number; color: string }) {
  const geo = useMemo(() => {
    const pts = new Float32Array(ORBIT_SEGMENTS * 2 * 3);
    for (let i = 0; i < ORBIT_SEGMENTS; i++) {
      const a0 = (i / ORBIT_SEGMENTS) * Math.PI * 2;
      const a1 = ((i + 1) / ORBIT_SEGMENTS) * Math.PI * 2;
      const o = i * 6;
      pts[o] = Math.cos(a0) * radius;
      pts[o + 1] = 0;
      pts[o + 2] = Math.sin(a0) * radius;
      pts[o + 3] = Math.cos(a1) * radius;
      pts[o + 4] = 0;
      pts[o + 5] = Math.sin(a1) * radius;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pts, 3));
    return g;
  }, [radius]);

  const mat = useMemo(
    () =>
      new THREE.LineBasicMaterial({
        color,
        transparent: true,
        opacity: 0.34,
      }),
    [color]
  );

  useEffect(() => {
    return () => {
      geo.dispose();
      mat.dispose();
    };
  }, [geo, mat]);

  return (
    <group rotation={[tiltX, 0, tiltZ]}>
      <lineSegments geometry={geo} material={mat} raycast={() => null} />
    </group>
  );
}

function OrbitingCraftNode({
  radius,
  speed,
  initialAngle,
  tiltX,
  tiltZ,
  children,
}: {
  radius: number;
  speed: number;
  initialAngle: number;
  tiltX: number;
  tiltZ: number;
  children: React.ReactNode;
}) {
  const grpRef = useRef<THREE.Group | null>(null);
  const angleRef = useRef(initialAngle);

  useFrame((_, rawDelta) => {
    const dt = Math.min(rawDelta, 0.05);
    angleRef.current += dt * speed;
    const a = angleRef.current;
    if (grpRef.current) {
      grpRef.current.position.set(Math.cos(a) * radius, 0, Math.sin(a) * radius);
      grpRef.current.rotation.y = -a;
    }
  });

  return (
    <group rotation={[tiltX, 0, tiltZ]}>
      <group
        ref={grpRef}
        position={[Math.cos(initialAngle) * radius, 0, Math.sin(initialAngle) * radius]}
        rotation={[0, -initialAngle, 0]}
      >
        {children}
      </group>
    </group>
  );
}

export interface PlanetOrbitCraftLayerProps {
  state: GameState;
  body: WorldBody;
}

export const PlanetOrbitCraftLayer: React.FC<PlanetOrbitCraftLayerProps> = React.memo(
  ({ state, body }) => {
    const factionMap = useMemo(
      () => new Map(state.factions.map((f) => [f.id, f])),
      [state.factions]
    );

    const orbitingStations = useMemo(() => {
      const list: Array<{
        key: string;
        spec: LiveStationRenderSpec;
        colorHex: string;
        radius: number;
        tiltX: number;
        tiltZ: number;
        phase: number;
        speed: number;
        scale: number;
      }> = [];

      const builtOrb = body.orbitalZone.slots.filter(
        (s) => s.ownerFactionId && !s.construction && s.module
      );
      builtOrb.forEach((s, idx) => {
        const fac = factionMap.get(s.ownerFactionId!);
        const ch = s.chassis ?? 'orbital';
        const isMega = ch === 'stanford_torus' || ch === 'oneill_cylinder';
        list.push({
          key: `orb-${s.slotIndex}`,
          spec: {
            chassis: ch,
            bays: s.bays ?? [],
            spinRadiusM: s.spinRadiusM,
            spinRpm: s.spinRpm,
          },
          colorHex: fac?.colorHex ?? '#38bdf8',
          radius: 1.32 + (idx % 3) * 0.08,
          tiltX: 0.14 + (idx % 2) * 0.1,
          tiltZ: -0.18 + idx * 0.14,
          phase: idx * 1.45 + 0.4,
          speed: 0.11 - (idx % 3) * 0.018,
          scale: isMega ? 0.095 : 0.068,
        });
      });

      const builtAero = body.aerostatSlots.filter(
        (s) => s.ownerFactionId && !s.construction && s.module
      );
      builtAero.forEach((s, idx) => {
        const fac = factionMap.get(s.ownerFactionId!);
        list.push({
          key: `aero-${s.slotIndex}`,
          spec: {
            chassis: 'aerostat',
            bays: s.bays ?? [],
          },
          colorHex: fac?.colorHex ?? '#38bdf8',
          radius: 1.12,
          tiltX: 0.08,
          tiltZ: 0.25 - idx * 0.22,
          phase: idx * 2.1 + 0.9,
          speed: 0.055,
          scale: 0.052,
        });
      });

      return list;
    }, [body.orbitalZone.slots, body.aerostatSlots, factionMap]);

    const dockedShips = useMemo(() => {
      return state.fleets
        .filter((fl) => !isFleetInTransit(fl) && fl.bodyId === body.id && fl.hull > 0)
        .slice(0, 8)
        .map((fl, idx) => {
          const fac = factionMap.get(fl.factionId);
          const design =
            (fl.designId ? state.shipDesigns.find((d) => d.id === fl.designId) : undefined) ??
            state.shipDesigns.find((d) => d.hullId === fl.shipClass);
          const assembly = design
            ? design.assembly ??
              buildLegacyShipAssembly(design, {
                primaryHex: '#d4dde8',
                accentHex: fac?.colorHex ?? '#4fa8ff',
                showEmblem: true,
              })
            : null;
          return {
            id: fl.id,
            assembly,
            colorHex: fac?.colorHex ?? '#4fa8ff',
            radius: 1.54 + (idx % 3) * 0.075,
            tiltX: -0.16 + (idx % 3) * 0.14,
            tiltZ: 0.12 - (idx % 2) * 0.24,
            phase: idx * 0.88,
            speed: 0.16 + (idx % 2) * 0.035,
            scale: 0.056,
          };
        })
        .filter((item) => item.assembly !== null);
    }, [state.fleets, state.shipDesigns, body.id, factionMap]);

    if (orbitingStations.length === 0 && dockedShips.length === 0) return null;

    return (
      <group>
        <ambientLight intensity={0.55} />
        <directionalLight position={[6, 3, 5]} intensity={1.85} color="#f8fafc" />
        <directionalLight position={[-4, -2, -3]} intensity={0.65} color="#38bdf8" />

        {orbitingStations.map((st) => (
          <React.Fragment key={st.key}>
            <OrbitPathRing
              radius={st.radius}
              tiltX={st.tiltX}
              tiltZ={st.tiltZ}
              color={st.colorHex}
            />
            <OrbitingCraftNode
              radius={st.radius}
              speed={st.speed}
              initialAngle={st.phase}
              tiltX={st.tiltX}
              tiltZ={st.tiltZ}
            >
              <LiveStationAssembly3D
                spec={st.spec}
                empireColor={st.colorHex}
                isPlaying
                scale={st.scale}
              />
            </OrbitingCraftNode>
          </React.Fragment>
        ))}

        {dockedShips.map((sh) => (
          <OrbitingCraftNode
            key={sh.id}
            radius={sh.radius}
            speed={sh.speed}
            initialAngle={sh.phase}
            tiltX={sh.tiltX}
            tiltZ={sh.tiltZ}
          >
            <LiveShipAssembly3D
              assembly={sh.assembly!}
              empireColor={sh.colorHex}
              scale={sh.scale}
              burnActive={false}
            />
          </OrbitingCraftNode>
        ))}
      </group>
    );
  }
);
PlanetOrbitCraftLayer.displayName = 'PlanetOrbitCraftLayer';
