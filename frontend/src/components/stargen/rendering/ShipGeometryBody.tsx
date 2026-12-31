/**
 * High-fidelity multi-part 3D spacecraft assemblies matching `OrbitalStation3D`'s
 * WebGPU TSL materials (`hullMat`, `ringHullMat`, `solarMat`, `trussMat`, `biodomeMat`,
 * glowing conduits, radiator fins, nav strobes, and Fresnel warp aura).
 */

import React from 'react';
import * as THREE from 'three';
import type { StationMaterials } from './stationMaterials';
import {
  ARK_DOME_GEO,
  ARK_KEEL_GEO,
  ARK_RING_GEO,
  ARK_RING_INNER_GEO,
  ARK_SHIELD_GEO,
  ARK_SPOKE_GEO,
  CORVETTE_HULL_GEO,
  CORVETTE_PROW_GEO,
  CORVETTE_STRAKE_GEO,
  FREIGHTER_BRIDGE_GEO,
  FREIGHTER_KEEL_GEO,
  FREIGHTER_POD_GEO,
  FREIGHTER_TANK_GEO,
  FRIGATE_BRIDGE_GEO,
  FRIGATE_HULL_GEO,
  FRIGATE_TURRET_GEO,
  FTL_AURA_GEO,
  FTL_CORE_GEO,
  FTL_NEEDLE_GEO,
  FTL_PROW_GEO,
  FTL_PYLON_GEO,
  FTL_WARP_COIL_GEO,
  FTL_WARP_RING_GEO,
  HEX_ANGLES,
  LANDER_BASE_GEO,
  LANDER_CABIN_GEO,
  LANDER_FOOT_GEO,
  LANDER_LEG_GEO,
  LANDER_TANK_GEO,
  PROBE_BOOM_GEO,
  PROBE_BUS_GEO,
  PROBE_DISH_GEO,
  PROBE_EYE_GEO,
  QUAD_ANGLES,
  RAILGUN_BARREL_GEO,
  SHIP_DOCK_COLLAR_GEO,
  SHIP_NOZZLE_GEO,
  SHIP_PLUME_GEO,
  SHIP_RADIATOR_FIN_GEO,
  SHIP_SOLAR_WING_GEO,
  SHIP_STROBE_GEO,
  SHUTTLE_BODY_GEO,
  SHUTTLE_CANOPY_GEO,
  SHUTTLE_NOSE_GEO,
  SHUTTLE_OMS_GEO,
  SHUTTLE_STRIPE_GEO,
  SHUTTLE_TAIL_GEO,
  SHUTTLE_WING_GEO,
  TRI_ANGLES,
} from './shipGeometries';

export interface ShipGeometryBodyProps {
  shipClassId: string;
  mats: StationMaterials;
  inTransit: boolean;
  ringARef: React.MutableRefObject<THREE.Group | null>;
  ringBRef: React.MutableRefObject<THREE.Group | null>;
  plumeGroupRef?: React.MutableRefObject<THREE.Group | null>;
}

const ThrusterCluster: React.FC<{
  mats: StationMaterials;
  offsets: ReadonlyArray<[number, number, number]>;
  inTransit: boolean;
  cyan?: boolean;
  scale?: number;
  plumeGroupRef?: React.MutableRefObject<THREE.Group | null>;
}> = ({ mats, offsets, inTransit, cyan = false, scale = 1, plumeGroupRef }) => {
  const plumeScaleZ = inTransit ? 1.85 : 0.65;
  const plumeMat = cyan ? mats.cyanGlowMat : mats.amberGlowMat;
  return (
    <>
      {offsets.map(([x, y, z], i) => (
        <group key={`eng-${i}`} position={[x, y, z]} scale={scale}>
          <mesh geometry={SHIP_NOZZLE_GEO} material={mats.trussMat} raycast={() => null} />
        </group>
      ))}
      <group ref={plumeGroupRef}>
        {offsets.map(([x, y, z], i) => (
          <group key={`plume-${i}`} position={[x, y, z]} scale={scale}>
            <mesh
              geometry={SHIP_PLUME_GEO}
              material={plumeMat}
              position={[0, 0, -0.34 * plumeScaleZ]}
              scale={[0.85, 0.85, plumeScaleZ]}
              raycast={() => null}
            />
          </group>
        ))}
      </group>
    </>
  );
};

export const ShipGeometryBody: React.FC<ShipGeometryBodyProps> = ({
  shipClassId,
  mats,
  inTransit,
  ringARef,
  ringBRef,
  plumeGroupRef,
}) => {
  if (shipClassId === 'probe') {
    return (
      <group>
        <mesh geometry={PROBE_BUS_GEO} material={mats.hullMat} raycast={() => null} />
        <mesh geometry={PROBE_DISH_GEO} material={mats.ringHullMat} position={[0, 0, 0.36]} rotation={[Math.PI, 0, 0]} raycast={() => null} />
        <mesh geometry={PROBE_EYE_GEO} material={mats.cyanGlowMat} position={[0, 0, 0.34]} raycast={() => null} />
        <mesh geometry={SHIP_SOLAR_WING_GEO} material={mats.solarMat} position={[-0.74, 0, -0.05]} raycast={() => null} />
        <mesh geometry={SHIP_SOLAR_WING_GEO} material={mats.solarMat} position={[0.74, 0, -0.05]} raycast={() => null} />
        <mesh geometry={PROBE_BOOM_GEO} material={mats.trussMat} position={[0, 0.08, -0.82]} raycast={() => null} />
        <mesh geometry={SHIP_STROBE_GEO} material={mats.strobeMat} position={[0, 0.08, -1.5]} raycast={() => null} />
        <ThrusterCluster mats={mats} offsets={[[0, 0, -0.32]]} inTransit={inTransit} cyan scale={0.7} plumeGroupRef={plumeGroupRef} />
      </group>
    );
  }

  if (shipClassId === 'lander') {
    return (
      <group rotation={[Math.PI / 2, 0, 0]}>
        <mesh geometry={LANDER_BASE_GEO} material={mats.hullMat} position={[0, -0.18, 0]} raycast={() => null} />
        <mesh geometry={LANDER_CABIN_GEO} material={mats.ringHullMat} position={[0, 0.22, 0]} raycast={() => null} />
        <mesh geometry={SHIP_DOCK_COLLAR_GEO} material={mats.trussMat} position={[0, 0.48, 0]} rotation={[Math.PI / 2, 0, 0]} raycast={() => null} />
        {QUAD_ANGLES.map((a, i) => (
          <group key={`leg-${i}`} rotation={[0, a + Math.PI / 4, 0]}>
            <mesh geometry={LANDER_TANK_GEO} material={mats.ringHullMat} position={[0.32, -0.16, 0]} raycast={() => null} />
            <mesh geometry={LANDER_LEG_GEO} material={mats.trussMat} position={[0.48, -0.38, 0]} rotation={[0, 0, -0.45]} raycast={() => null} />
            <mesh geometry={LANDER_FOOT_GEO} material={mats.hullMat} position={[0.64, -0.7, 0]} raycast={() => null} />
          </group>
        ))}
        <mesh geometry={SHIP_STROBE_GEO} material={mats.strobeMat} position={[0, 0.56, 0]} raycast={() => null} />
        <ThrusterCluster mats={mats} offsets={[[0, -0.44, 0]]} inTransit={inTransit} scale={0.95} plumeGroupRef={plumeGroupRef} />
      </group>
    );
  }

  if (shipClassId === 'freighter') {
    return (
      <group>
        <mesh geometry={FREIGHTER_KEEL_GEO} material={mats.trussMat} raycast={() => null} />
        <mesh geometry={FREIGHTER_BRIDGE_GEO} material={mats.ringHullMat} position={[0, 0.14, 1.15]} raycast={() => null} />
        <mesh geometry={SHIP_DOCK_COLLAR_GEO} material={mats.hullMat} position={[0, 0.14, 1.42]} raycast={() => null} />
        {HEX_ANGLES.map((a, i) => (
          <mesh
            key={`pod-${i}`}
            geometry={FREIGHTER_POD_GEO}
            material={i % 2 === 0 ? mats.hullMat : mats.ringHullMat}
            position={[Math.cos(a) * 0.34, Math.sin(a) * 0.34, 0.35 - (i % 2) * 0.62]}
            raycast={() => null}
          />
        ))}
        <mesh geometry={FREIGHTER_TANK_GEO} material={mats.hullMat} position={[-0.36, 0, -0.78]} raycast={() => null} />
        <mesh geometry={FREIGHTER_TANK_GEO} material={mats.hullMat} position={[0.36, 0, -0.78]} raycast={() => null} />
        <mesh geometry={SHIP_RADIATOR_FIN_GEO} material={mats.radiatorGlowMat} position={[0.52, 0.32, -0.82]} rotation={[0, 0, -0.65]} raycast={() => null} />
        <mesh geometry={SHIP_RADIATOR_FIN_GEO} material={mats.radiatorGlowMat} position={[-0.52, 0.32, -0.82]} rotation={[0, 0, 0.65]} raycast={() => null} />
        <mesh geometry={SHIP_STROBE_GEO} material={mats.strobeMat} position={[0, 0.38, 1.15]} raycast={() => null} />
        <ThrusterCluster
          mats={mats}
          offsets={[
            [-0.22, -0.18, -1.24],
            [0.22, -0.18, -1.24],
            [-0.22, 0.18, -1.24],
            [0.22, 0.18, -1.24],
          ]}
          inTransit={inTransit}
          scale={0.95}
          plumeGroupRef={plumeGroupRef}
        />
      </group>
    );
  }

  if (shipClassId === 'colony_ark') {
    return (
      <group>
        <mesh geometry={ARK_KEEL_GEO} material={mats.trussMat} raycast={() => null} />
        <mesh geometry={ARK_SHIELD_GEO} material={mats.hullMat} position={[0, 0, 1.56]} raycast={() => null} />
        <mesh geometry={ARK_DOME_GEO} material={mats.biodomeMat} position={[0, 0.24, 0.96]} raycast={() => null} />
        <group ref={ringARef} position={[0, 0, 0.42]}>
          <mesh geometry={ARK_RING_GEO} material={mats.ringHullMat} raycast={() => null} />
          <mesh geometry={ARK_SPOKE_GEO} material={mats.trussMat} raycast={() => null} />
          <mesh geometry={ARK_SPOKE_GEO} material={mats.trussMat} rotation={[0, 0, Math.PI / 2]} raycast={() => null} />
        </group>
        <group ref={ringBRef} position={[0, 0, -0.32]}>
          <mesh geometry={ARK_RING_INNER_GEO} material={mats.ringHullMat} raycast={() => null} />
          <mesh geometry={ARK_SPOKE_GEO} material={mats.trussMat} scale={[0.72, 1, 1]} rotation={[0, 0, Math.PI / 4]} raycast={() => null} />
        </group>
        {QUAD_ANGLES.map((a, i) => (
          <mesh
            key={`ark-rad-${i}`}
            geometry={SHIP_RADIATOR_FIN_GEO}
            material={mats.radiatorGlowMat}
            position={[Math.cos(a) * 0.48, Math.sin(a) * 0.48, -1.05]}
            rotation={[0, 0, a]}
            scale={[1, 0.95, 1.1]}
            raycast={() => null}
          />
        ))}
        <ThrusterCluster
          mats={mats}
          offsets={TRI_ANGLES.map((a) => [Math.cos(a) * 0.24, Math.sin(a) * 0.24, -1.52])}
          inTransit={inTransit}
          cyan
          scale={1.15}
          plumeGroupRef={plumeGroupRef}
        />
      </group>
    );
  }

  if (shipClassId === 'corvette') {
    return (
      <group>
        <mesh geometry={CORVETTE_HULL_GEO} material={mats.hullMat} raycast={() => null} />
        <mesh geometry={CORVETTE_PROW_GEO} material={mats.ringHullMat} position={[0, 0, 1.2]} raycast={() => null} />
        <mesh geometry={RAILGUN_BARREL_GEO} material={mats.trussMat} position={[0, 0.22, 0.72]} raycast={() => null} />
        <mesh geometry={CORVETTE_STRAKE_GEO} material={mats.hullMat} position={[-0.36, -0.02, -0.22]} raycast={() => null} />
        <mesh geometry={CORVETTE_STRAKE_GEO} material={mats.hullMat} position={[0.36, -0.02, -0.22]} raycast={() => null} />
        <mesh geometry={SHUTTLE_TAIL_GEO} material={mats.ringHullMat} position={[0, 0.34, -0.45]} scale={[0.9, 0.75, 0.85]} raycast={() => null} />
        <mesh geometry={SHIP_RADIATOR_FIN_GEO} material={mats.radiatorGlowMat} position={[-0.56, 0.14, -0.68]} rotation={[0, 0, 1.2]} scale={[1, 0.72, 0.75]} raycast={() => null} />
        <mesh geometry={SHIP_RADIATOR_FIN_GEO} material={mats.radiatorGlowMat} position={[0.56, 0.14, -0.68]} rotation={[0, 0, -1.2]} scale={[1, 0.72, 0.75]} raycast={() => null} />
        <mesh geometry={SHIP_STROBE_GEO} material={mats.strobeMat} position={[0, 0.56, -0.45]} raycast={() => null} />
        <ThrusterCluster mats={mats} offsets={[[0, 0, -1.04]]} inTransit={inTransit} cyan scale={1.35} plumeGroupRef={plumeGroupRef} />
      </group>
    );
  }

  if (shipClassId === 'frigate') {
    return (
      <group>
        <mesh geometry={FRIGATE_HULL_GEO} material={mats.hullMat} raycast={() => null} />
        <mesh geometry={CORVETTE_PROW_GEO} material={mats.ringHullMat} position={[0, 0, 1.5]} scale={[1.4, 1.4, 1.2]} raycast={() => null} />
        <mesh geometry={FRIGATE_BRIDGE_GEO} material={mats.ringHullMat} position={[0, 0.42, -0.35]} raycast={() => null} />
        <mesh geometry={RAILGUN_BARREL_GEO} material={mats.trussMat} position={[0, 0.28, 1.0]} scale={[1.2, 1.2, 1.2]} raycast={() => null} />
        <mesh geometry={FRIGATE_TURRET_GEO} material={mats.hullMat} position={[-0.44, 0.18, 0.38]} raycast={() => null} />
        <mesh geometry={FRIGATE_TURRET_GEO} material={mats.hullMat} position={[0.44, 0.18, 0.38]} raycast={() => null} />
        <mesh geometry={FRIGATE_TURRET_GEO} material={mats.hullMat} position={[-0.44, -0.18, -0.12]} raycast={() => null} />
        <mesh geometry={FRIGATE_TURRET_GEO} material={mats.hullMat} position={[0.44, -0.18, -0.12]} raycast={() => null} />
        {QUAD_ANGLES.map((a, i) => (
          <mesh
            key={`frig-rad-${i}`}
            geometry={SHIP_RADIATOR_FIN_GEO}
            material={mats.radiatorGlowMat}
            position={[Math.cos(a) * 0.62, Math.sin(a) * 0.62, -0.82]}
            rotation={[0, 0, a]}
            scale={[1, 0.9, 1.0]}
            raycast={() => null}
          />
        ))}
        <mesh geometry={SHIP_STROBE_GEO} material={mats.strobeMat} position={[0, 0.68, -0.35]} raycast={() => null} />
        <ThrusterCluster
          mats={mats}
          offsets={TRI_ANGLES.map((a) => [Math.cos(a) * 0.26, Math.sin(a) * 0.26, -1.32])}
          inTransit={inTransit}
          cyan
          scale={1.2}
          plumeGroupRef={plumeGroupRef}
        />
      </group>
    );
  }

  if (shipClassId === 'ftl_vessel') {
    return (
      <group>
        <mesh geometry={FTL_NEEDLE_GEO} material={mats.hullMat} raycast={() => null} />
        <mesh geometry={FTL_PROW_GEO} material={mats.ringHullMat} position={[0, 0, 1.82]} raycast={() => null} />
        <mesh geometry={FTL_CORE_GEO} material={mats.fieldRingMat} position={[0, 0, -0.1]} raycast={() => null} />
        <group ref={ringARef} position={[0, 0, 0.42]}>
          <mesh geometry={FTL_WARP_RING_GEO} material={mats.ringHullMat} raycast={() => null} />
          <mesh geometry={FTL_WARP_COIL_GEO} material={mats.fieldRingMat} raycast={() => null} />
        </group>
        <group ref={ringBRef} position={[0, 0, -0.62]}>
          <mesh geometry={FTL_WARP_RING_GEO} material={mats.ringHullMat} raycast={() => null} />
          <mesh geometry={FTL_WARP_COIL_GEO} material={mats.cyanGlowMat} raycast={() => null} />
        </group>
        {QUAD_ANGLES.map((a, i) => (
          <mesh
            key={`ftl-pylon-${i}`}
            geometry={FTL_PYLON_GEO}
            material={mats.trussMat}
            position={[Math.cos(a) * 0.56, Math.sin(a) * 0.56, -0.1]}
            rotation={[0, 0, a - Math.PI / 2]}
            raycast={() => null}
          />
        ))}
        <mesh geometry={FTL_AURA_GEO} material={mats.auraMat} scale={[1, 1, 1.25]} raycast={() => null} />
        <ThrusterCluster mats={mats} offsets={[[0, 0, -1.52]]} inTransit={inTransit} cyan scale={1.45} plumeGroupRef={plumeGroupRef} />
      </group>
    );
  }

  // Default: Orbital Shuttle (detailed spaceplane)
  return (
    <group>
      <mesh geometry={SHUTTLE_BODY_GEO} material={mats.hullMat} raycast={() => null} />
      <mesh geometry={SHUTTLE_NOSE_GEO} material={mats.ringHullMat} position={[0, -0.02, 1.02]} raycast={() => null} />
      <mesh geometry={SHUTTLE_CANOPY_GEO} material={mats.biodomeMat} position={[0, 0.16, 0.52]} scale={[0.92, 0.72, 1.45]} raycast={() => null} />
      <mesh geometry={SHUTTLE_WING_GEO} material={mats.hullMat} position={[0, -0.14, -0.12]} raycast={() => null} />
      <mesh geometry={SHUTTLE_STRIPE_GEO} material={mats.accentGlowMat} position={[-0.62, -0.09, -0.32]} rotation={[0, -0.32, 0]} raycast={() => null} />
      <mesh geometry={SHUTTLE_STRIPE_GEO} material={mats.accentGlowMat} position={[0.62, -0.09, -0.32]} rotation={[0, 0.32, 0]} raycast={() => null} />
      <mesh geometry={SHUTTLE_TAIL_GEO} material={mats.ringHullMat} position={[0, 0.38, -0.44]} raycast={() => null} />
      <mesh geometry={SHUTTLE_OMS_GEO} material={mats.ringHullMat} position={[-0.26, 0.12, -0.48]} raycast={() => null} />
      <mesh geometry={SHUTTLE_OMS_GEO} material={mats.ringHullMat} position={[0.26, 0.12, -0.48]} raycast={() => null} />
      <mesh geometry={SHIP_STROBE_GEO} material={mats.strobeMat} position={[-1.04, -0.1, -0.68]} raycast={() => null} />
      <mesh geometry={SHIP_STROBE_GEO} material={mats.strobeMat} position={[1.04, -0.1, -0.68]} raycast={() => null} />
      <mesh geometry={SHIP_STROBE_GEO} material={mats.strobeMat} position={[0, 0.66, -0.66]} raycast={() => null} />
      <ThrusterCluster
        mats={mats}
        offsets={[
          [-0.14, -0.04, -0.78],
          [0.14, -0.04, -0.78],
          [0, 0.14, -0.78],
        ]}
        inTransit={inTransit}
        scale={0.85}
        plumeGroupRef={plumeGroupRef}
      />
    </group>
  );
};
