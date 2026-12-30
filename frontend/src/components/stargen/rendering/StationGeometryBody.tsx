/**
 * Designation-specific orbital station 3D sub-assemblies (Mining, Research,
 * Industrial, Agri-World, Colony/Capital, plus tech superstructure overlays).
 */

import React from 'react';
import * as THREE from 'three';
import type { ColonyDesignation } from '../../../core/data/empireData';
import type { StationVisualProfile } from './stationArchitectureProfile';
import type { StationMaterials } from './stationMaterials';
import {
  AGRI_ARM_GEO,
  AGRI_RING_GEO,
  ANTENNA_GEO,
  AURA_SHELL_GEO,
  BAY_LIGHT_STRIP_GEO,
  BIODOME_GEO,
  CAPITAL_RING_GEO,
  COMMAND_TOWER_GEO,
  COMMS_MAST_GEO,
  CORE_SPINE_GEO,
  DISH_GEO,
  DOCK_ACCENT_GEO,
  DOCK_ANGLES,
  DOCK_BAY_GEO,
  DOCKING_COLLAR_GEO,
  DOME_BASE_GEO,
  DRYDOCK_CROSS_GEO,
  DRYDOCK_RAIL_GEO,
  DRYDOCK_RIB_GEO,
  FLOATING_PYLON_GEO,
  FOUNDRY_BLOCK_GEO,
  GANTRY_PYLON_GEO,
  GYRO_FIELD_RING_GEO,
  HAB_RING_GEO,
  HEX_ANGLES,
  LAB_POD_GEO,
  MEGA_RING_GEO,
  MEGA_SPOKE_GEO,
  MINING_BOOM_GEO,
  OBS_DISH_LARGE_GEO,
  OBS_DISH_SIDE_GEO,
  OPP_ANGLES,
  ORE_SILO_GEO,
  OUTER_WING_OFFSETS,
  RADIATOR_FIN_GEO,
  RADIATOR_WING_GEO,
  REACTOR_HULL_GEO,
  REACTOR_RING_GEO,
  SCIENCE_BOOM_GEO,
  SCIENCE_SPINE_GEO,
  SILO_CAP_GEO,
  SMELTER_CORE_GEO,
  SMELTER_VENT_GEO,
  SOLAR_BOOM_GEO,
  SOLAR_PANEL_GEO,
  SPOKE_CAP_GEO,
  SPOKE_GEO,
  STROBE_GEO,
  TRI_ANGLES,
  WING_OFFSETS,
  ZP_CORE_GEO,
} from './stationGeometries';

const PowerArrayWings: React.FC<{
  profile: StationVisualProfile;
  mats: StationMaterials;
  position?: [number, number, number];
  rotation?: [number, number, number];
  scale?: [number, number, number];
}> = ({ profile, mats, position = [0, -0.24, 0], rotation = [0.18, 0, 0], scale = [1, 1, 1] }) => {
  if (profile.powerStyle === 'graviton' || profile.powerStyle === 'ascendant') {
    return (
      <group position={position} rotation={rotation} scale={scale}>
        {DOCK_ANGLES.map((a, idx) => (
          <mesh
            key={`grfin-${idx}`}
            geometry={RADIATOR_WING_GEO}
            material={mats.radiatorGlowMat}
            position={[Math.cos(a) * 0.56, 0, Math.sin(a) * 0.56]}
            rotation={[0, -a, 0]}
            scale={[0.72, 1, 0.72]}
            raycast={() => null}
          />
        ))}
      </group>
    );
  }
  if (profile.powerStyle === 'radiator') {
    return (
      <group position={position} rotation={rotation} scale={scale}>
        <mesh geometry={SOLAR_BOOM_GEO} material={mats.trussMat} scale={[0.88, 1, 1]} raycast={() => null} />
        {WING_OFFSETS.map((ox, idx) => (
          <mesh
            key={`rfin-${idx}`}
            geometry={RADIATOR_WING_GEO}
            material={mats.radiatorGlowMat}
            position={[ox * 0.88, 0, 0]}
            raycast={() => null}
          />
        ))}
      </group>
    );
  }
  const offsets = profile.popClass === 0 ? OUTER_WING_OFFSETS : WING_OFFSETS;
  return (
    <group position={position} rotation={rotation} scale={scale}>
      <mesh
        geometry={SOLAR_BOOM_GEO}
        material={mats.trussMat}
        scale={[profile.popClass === 0 ? 0.68 : 1.0, 1, 1]}
        raycast={() => null}
      />
      {offsets.map((ox, idx) => (
        <mesh key={`wing-${idx}`} geometry={SOLAR_PANEL_GEO} material={mats.solarMat} position={[ox, 0, 0]} raycast={() => null} />
      ))}
      <mesh geometry={STROBE_GEO} material={mats.strobeMat} position={[profile.popClass === 0 ? -0.82 : -1.2, 0, 0]} scale={0.75} raycast={() => null} />
      <mesh geometry={STROBE_GEO} material={mats.strobeMat} position={[profile.popClass === 0 ? 0.82 : 1.2, 0, 0]} scale={0.75} raycast={() => null} />
    </group>
  );
};

const TechSuperstructureOverlays: React.FC<{
  profile: StationVisualProfile;
  mats: StationMaterials;
  gyroRingRef: React.MutableRefObject<THREE.Group | null>;
}> = ({ profile, mats, gyroRingRef }) => {
  if (!profile.hasGyroFieldRings && !profile.hasFloatingPylons && !profile.hasZeroPointCore && !profile.hasShieldAura) {
    return null;
  }
  const pylonAngles = profile.techTier >= 5 ? HEX_ANGLES : DOCK_ANGLES;
  return (
    <>
      {profile.hasGyroFieldRings && (
        <group ref={gyroRingRef}>
          <mesh geometry={GYRO_FIELD_RING_GEO} material={mats.fieldRingMat} rotation={[Math.PI * 0.28, 0, Math.PI * 0.14]} raycast={() => null} />
          {profile.techTier >= 5 && (
            <mesh
              geometry={GYRO_FIELD_RING_GEO}
              material={mats.accentGlowMat}
              rotation={[-Math.PI * 0.28, Math.PI * 0.35, -Math.PI * 0.18]}
              scale={1.06}
              raycast={() => null}
            />
          )}
        </group>
      )}
      {profile.hasFloatingPylons &&
        pylonAngles.map((a, idx) => (
          <mesh
            key={`fpylon-${idx}`}
            geometry={FLOATING_PYLON_GEO}
            material={profile.techTier >= 5 ? mats.cyanGlowMat : mats.hullMat}
            position={[Math.cos(a) * 1.18, idx % 2 === 0 ? 0.22 : -0.22, Math.sin(a) * 1.18]}
            scale={[0.85, 1.85, 0.85]}
            raycast={() => null}
          />
        ))}
      {profile.hasZeroPointCore && <mesh geometry={ZP_CORE_GEO} material={mats.fieldRingMat} position={[0, 0, 0]} raycast={() => null} />}
      {profile.hasShieldAura && <mesh geometry={AURA_SHELL_GEO} material={mats.auraMat} raycast={() => null} />}
    </>
  );
};

const MegaOuterRing: React.FC<{
  mats: StationMaterials;
  outerRingRef: React.MutableRefObject<THREE.Group | null>;
  y?: number;
}> = ({ mats, outerRingRef, y = -0.04 }) => (
  <group ref={outerRingRef} position={[0, y, 0]}>
    <mesh geometry={MEGA_RING_GEO} material={mats.ringHullMat} rotation={[Math.PI * 0.5, 0, 0]} raycast={() => null} />
    <mesh geometry={MEGA_SPOKE_GEO} material={mats.trussMat} rotation={[0, 0, Math.PI * 0.5]} raycast={() => null} />
    <mesh geometry={MEGA_SPOKE_GEO} material={mats.trussMat} rotation={[Math.PI * 0.5, 0, 0]} raycast={() => null} />
    {DOCK_ANGLES.map((a, idx) => (
      <mesh
        key={`megacap-${idx}`}
        geometry={SPOKE_CAP_GEO}
        material={mats.accentGlowMat}
        position={[Math.cos(a) * 1.12, 0, Math.sin(a) * 1.12]}
        rotation={[0, -a, Math.PI * 0.5]}
        raycast={() => null}
      />
    ))}
  </group>
);

export const StationGeometryBody: React.FC<{
  designation: ColonyDesignation;
  profile: StationVisualProfile;
  mats: StationMaterials;
  mainRingRef: React.MutableRefObject<THREE.Group | null>;
  upperRingRef: React.MutableRefObject<THREE.Group | null>;
  outerRingRef: React.MutableRefObject<THREE.Group | null>;
  gyroRingRef: React.MutableRefObject<THREE.Group | null>;
}> = ({ designation, profile, mats, mainRingRef, upperRingRef, outerRingRef, gyroRingRef }) => {
  const overlays = <TechSuperstructureOverlays profile={profile} mats={mats} gyroRingRef={gyroRingRef} />;

  if (designation === 'Mining Outpost') {
    return (
      <>
        <mesh geometry={SMELTER_CORE_GEO} material={mats.trussMat} raycast={() => null} />
        <mesh geometry={SMELTER_VENT_GEO} material={mats.amberGlowMat} position={[0, 0, 0]} rotation={[Math.PI * 0.5, 0, 0]} raycast={() => null} />
        <mesh geometry={CORE_SPINE_GEO} material={mats.hullMat} position={[0, 0.25, 0]} scale={[0.85, 0.9, 0.85]} raycast={() => null} />
        <mesh geometry={REACTOR_HULL_GEO} material={mats.trussMat} position={[0, -0.42, 0]} raycast={() => null} />
        {TRI_ANGLES.map((a, idx) => (
          <React.Fragment key={`silo-${idx}`}>
            <group position={[Math.cos(a) * 0.34, 0.28, Math.sin(a) * 0.34]}>
              <mesh geometry={ORE_SILO_GEO} material={mats.hullMat} raycast={() => null} />
              <mesh geometry={SILO_CAP_GEO} material={mats.trussMat} position={[0, 0.24, 0]} scale={[1, 0.55, 1]} raycast={() => null} />
            </group>
            {profile.popClass >= 1 && (
              <group position={[Math.cos(a + 0.52) * 0.34, -0.26, Math.sin(a + 0.52) * 0.34]}>
                <mesh geometry={ORE_SILO_GEO} material={mats.hullMat} raycast={() => null} />
                <mesh geometry={SILO_CAP_GEO} material={mats.trussMat} position={[0, -0.24, 0]} scale={[1, 0.55, 1]} raycast={() => null} />
              </group>
            )}
            {profile.popClass >= 3 && (
              <group position={[Math.cos(a + 1.04) * 0.62, 0.0, Math.sin(a + 1.04) * 0.62]}>
                <mesh geometry={ORE_SILO_GEO} material={mats.hullMat} scale={[1.15, 1.25, 1.15]} raycast={() => null} />
                <mesh geometry={SILO_CAP_GEO} material={mats.trussMat} position={[0, 0.3, 0]} scale={[1.15, 0.55, 1.15]} raycast={() => null} />
              </group>
            )}
          </React.Fragment>
        ))}
        {profile.hasUpperRing && (
          <group ref={upperRingRef} position={[0, 0.42, 0]}>
            <mesh geometry={CAPITAL_RING_GEO} material={mats.ringHullMat} rotation={[Math.PI * 0.5, 0, 0]} scale={0.92} raycast={() => null} />
          </group>
        )}
        {profile.hasMegaOuterRing && (
          <>
            <mesh geometry={SMELTER_VENT_GEO} material={mats.amberGlowMat} position={[0, -0.22, 0]} rotation={[Math.PI * 0.5, 0, 0]} scale={1.35} raycast={() => null} />
            <MegaOuterRing mats={mats} outerRingRef={outerRingRef} y={-0.06} />
          </>
        )}
        <mesh geometry={MINING_BOOM_GEO} material={mats.trussMat} position={[0.62, 0.08, 0]} raycast={() => null} />
        <mesh geometry={MINING_BOOM_GEO} material={mats.trussMat} position={[-0.48, -0.14, 0.22]} rotation={[0, 0.35, 0]} scale={[0.78, 1, 1]} raycast={() => null} />
        {DOCK_ANGLES.map((a, idx) => (
          <mesh key={`mrad-${idx}`} geometry={RADIATOR_FIN_GEO} material={mats.trussMat} position={[Math.cos(a) * 0.28, -0.58, Math.sin(a) * 0.28]} rotation={[0, -a, 0]} raycast={() => null} />
        ))}
        <mesh geometry={STROBE_GEO} material={mats.amberGlowMat} position={[1.08, 0.08, 0]} raycast={() => null} />
        <mesh geometry={STROBE_GEO} material={mats.strobeMat} position={[0, 0.62, 0]} raycast={() => null} />
        {overlays}
      </>
    );
  }

  if (designation === 'Research Station') {
    return (
      <>
        <mesh geometry={SCIENCE_SPINE_GEO} material={mats.trussMat} raycast={() => null} />
        <mesh geometry={DOCKING_COLLAR_GEO} material={mats.hullMat} scale={[0.85, 1.2, 0.85]} raycast={() => null} />
        <mesh geometry={LAB_POD_GEO} material={mats.cyanGlowMat} position={[0, 0.42, 0]} raycast={() => null} />
        <mesh geometry={REACTOR_RING_GEO} material={mats.hullMat} position={[0, 0.42, 0]} rotation={[Math.PI * 0.5, 0, 0]} scale={[2.05, 2.05, 1.2]} raycast={() => null} />
        <mesh geometry={OBS_DISH_LARGE_GEO} material={mats.hullMat} position={[0, 0.84, 0.08]} rotation={[0.45, 0, 0]} raycast={() => null} />
        {profile.popClass >= 1 && (
          <>
            <mesh geometry={LAB_POD_GEO} material={mats.cyanGlowMat} position={[0, -0.44, 0]} scale={0.85} raycast={() => null} />
            <mesh geometry={SCIENCE_BOOM_GEO} material={mats.trussMat} position={[0.38, 0.06, 0]} rotation={[0, 0, Math.PI * 0.5]} raycast={() => null} />
            <mesh geometry={OBS_DISH_SIDE_GEO} material={mats.hullMat} position={[0.74, 0.06, 0.05]} rotation={[0.65, 0.25, -0.4]} raycast={() => null} />
            <mesh geometry={SCIENCE_BOOM_GEO} material={mats.trussMat} position={[-0.38, 0.06, 0]} rotation={[0, 0, Math.PI * 0.5]} raycast={() => null} />
            <mesh geometry={OBS_DISH_SIDE_GEO} material={mats.hullMat} position={[-0.74, 0.06, -0.05]} rotation={[-0.65, -0.25, 0.4]} raycast={() => null} />
          </>
        )}
        {profile.popClass >= 2 && (
          <>
            <mesh geometry={LAB_POD_GEO} material={mats.cyanGlowMat} position={[0.38, -0.38, 0.22]} scale={0.62} raycast={() => null} />
            <mesh geometry={LAB_POD_GEO} material={mats.cyanGlowMat} position={[-0.38, -0.38, -0.22]} scale={0.62} raycast={() => null} />
            <group ref={mainRingRef} position={[0, -0.14, 0]}>
              <mesh geometry={HAB_RING_GEO} material={mats.ringHullMat} rotation={[Math.PI * 0.5, 0, 0]} scale={0.84} raycast={() => null} />
            </group>
          </>
        )}
        {profile.popClass >= 3 && (
          <>
            <mesh geometry={OBS_DISH_SIDE_GEO} material={mats.hullMat} position={[0, 0.06, 0.78]} rotation={[0.5, 0, 0]} raycast={() => null} />
            <mesh geometry={OBS_DISH_SIDE_GEO} material={mats.hullMat} position={[0, 0.06, -0.78]} rotation={[-0.5, 0, 0]} raycast={() => null} />
            <MegaOuterRing mats={mats} outerRingRef={outerRingRef} y={0.02} />
          </>
        )}
        <PowerArrayWings profile={profile} mats={mats} position={[0, -0.08, 0]} rotation={[0.15, Math.PI * 0.5, 0]} scale={[0.92, 0.85, 0.85]} />
        <mesh geometry={STROBE_GEO} material={mats.strobeMat} position={[0, 0.95, 0]} raycast={() => null} />
        {overlays}
      </>
    );
  }

  if (designation === 'Industrial Hub') {
    const ribs = profile.popClass === 0 ? [-0.42, 0.42] : [-0.68, -0.22, 0.22, 0.68];
    const railScale: [number, number, number] = [profile.popClass === 0 ? 0.68 : 1, 1, 1];
    return (
      <>
        <mesh geometry={DRYDOCK_RAIL_GEO} material={mats.trussMat} position={[0, 0.34, 0.36]} scale={railScale} raycast={() => null} />
        <mesh geometry={DRYDOCK_RAIL_GEO} material={mats.trussMat} position={[0, 0.34, -0.36]} scale={railScale} raycast={() => null} />
        <mesh geometry={DRYDOCK_RAIL_GEO} material={mats.trussMat} position={[0, -0.34, 0.36]} scale={railScale} raycast={() => null} />
        <mesh geometry={DRYDOCK_RAIL_GEO} material={mats.trussMat} position={[0, -0.34, -0.36]} scale={railScale} raycast={() => null} />
        <mesh geometry={BAY_LIGHT_STRIP_GEO} material={mats.amberGlowMat} position={[0, 0.28, 0.31]} scale={railScale} raycast={() => null} />
        <mesh geometry={BAY_LIGHT_STRIP_GEO} material={mats.amberGlowMat} position={[0, 0.28, -0.31]} scale={railScale} raycast={() => null} />
        <mesh geometry={BAY_LIGHT_STRIP_GEO} material={mats.amberGlowMat} position={[0, -0.28, 0.31]} scale={railScale} raycast={() => null} />
        <mesh geometry={BAY_LIGHT_STRIP_GEO} material={mats.amberGlowMat} position={[0, -0.28, -0.31]} scale={railScale} raycast={() => null} />
        {ribs.map((rx, idx) => (
          <React.Fragment key={`rib-${idx}`}>
            <mesh geometry={DRYDOCK_RIB_GEO} material={mats.trussMat} position={[rx, 0, 0.36]} raycast={() => null} />
            <mesh geometry={DRYDOCK_RIB_GEO} material={mats.trussMat} position={[rx, 0, -0.36]} raycast={() => null} />
            <mesh geometry={DRYDOCK_CROSS_GEO} material={mats.trussMat} position={[rx, 0.34, 0]} raycast={() => null} />
            <mesh geometry={DRYDOCK_CROSS_GEO} material={mats.trussMat} position={[rx, -0.34, 0]} raycast={() => null} />
          </React.Fragment>
        ))}
        <mesh geometry={FOUNDRY_BLOCK_GEO} material={mats.hullMat} position={[-0.62, 0, 0.56]} raycast={() => null} />
        <mesh geometry={FOUNDRY_BLOCK_GEO} material={mats.hullMat} position={[0.62, 0, -0.56]} raycast={() => null} />
        {profile.popClass >= 1 && (
          <>
            <mesh geometry={FOUNDRY_BLOCK_GEO} material={mats.hullMat} position={[0.62, 0, 0.56]} raycast={() => null} />
            <mesh geometry={FOUNDRY_BLOCK_GEO} material={mats.hullMat} position={[-0.62, 0, -0.56]} raycast={() => null} />
          </>
        )}
        {profile.popClass >= 2 && (
          <>
            <mesh geometry={FOUNDRY_BLOCK_GEO} material={mats.hullMat} position={[0, 0.52, 0.44]} scale={[0.85, 0.72, 0.72]} raycast={() => null} />
            <mesh geometry={FOUNDRY_BLOCK_GEO} material={mats.hullMat} position={[0, -0.52, -0.44]} scale={[0.85, 0.72, 0.72]} raycast={() => null} />
            <group ref={upperRingRef} position={[0, 0.56, 0]}>
              <mesh geometry={CAPITAL_RING_GEO} material={mats.ringHullMat} rotation={[Math.PI * 0.5, 0, 0]} scale={0.95} raycast={() => null} />
            </group>
          </>
        )}
        {profile.hasMegaOuterRing && <MegaOuterRing mats={mats} outerRingRef={outerRingRef} y={0} />}
        <mesh geometry={DOCKING_COLLAR_GEO} material={mats.hullMat} position={[0, 0.44, 0]} scale={[1.1, 0.85, 1.1]} raycast={() => null} />
        <mesh geometry={COMMS_MAST_GEO} material={mats.trussMat} position={[0, 0.66, 0]} raycast={() => null} />
        <mesh geometry={STROBE_GEO} material={mats.amberGlowMat} position={[0.88, 0.38, 0.36]} raycast={() => null} />
        <mesh geometry={STROBE_GEO} material={mats.amberGlowMat} position={[-0.88, 0.38, -0.36]} raycast={() => null} />
        {overlays}
      </>
    );
  }

  if (designation === 'Agri-World') {
    const innerDomeAngles = profile.popClass === 0 ? OPP_ANGLES : TRI_ANGLES;
    return (
      <>
        <mesh geometry={CORE_SPINE_GEO} material={mats.hullMat} scale={[1.05, 0.85, 1.05]} raycast={() => null} />
        <mesh geometry={COMMAND_TOWER_GEO} material={mats.hullMat} position={[0, 0.42, 0]} raycast={() => null} />
        <mesh geometry={COMMS_MAST_GEO} material={mats.trussMat} position={[0, 0.66, 0]} raycast={() => null} />
        <mesh geometry={STROBE_GEO} material={mats.strobeMat} position={[0, 0.84, 0]} raycast={() => null} />
        {innerDomeAngles.map((a, idx) => (
          <group key={`dome-${idx}`} rotation={[0, a, 0]}>
            <mesh geometry={AGRI_ARM_GEO} material={mats.trussMat} position={[0.38, -0.06, 0]} raycast={() => null} />
            <group position={[0.76, -0.02, 0]}>
              <mesh geometry={DOME_BASE_GEO} material={mats.hullMat} position={[0, -0.06, 0]} raycast={() => null} />
              <mesh geometry={BIODOME_GEO} material={mats.biodomeMat} raycast={() => null} />
            </group>
          </group>
        ))}
        {profile.popClass >= 2 && (
          <group ref={upperRingRef} position={[0, 0.32, 0]}>
            <mesh geometry={CAPITAL_RING_GEO} material={mats.ringHullMat} rotation={[Math.PI * 0.5, 0, 0]} scale={0.94} raycast={() => null} />
          </group>
        )}
        {profile.popClass >= 3 && (
          <>
            {TRI_ANGLES.map((a, idx) => (
              <group key={`odome-${idx}`} rotation={[0, a + Math.PI / 3, 0]}>
                <group position={[1.08, 0.14, 0]}>
                  <mesh geometry={DOME_BASE_GEO} material={mats.hullMat} position={[0, -0.06, 0]} scale={0.82} raycast={() => null} />
                  <mesh geometry={BIODOME_GEO} material={mats.biodomeMat} scale={0.82} raycast={() => null} />
                </group>
              </group>
            ))}
            <MegaOuterRing mats={mats} outerRingRef={outerRingRef} y={-0.08} />
          </>
        )}
        <group ref={mainRingRef} position={[0, -0.18, 0]}>
          <mesh geometry={AGRI_RING_GEO} material={mats.accentGlowMat} rotation={[Math.PI * 0.5, 0, 0]} raycast={() => null} />
        </group>
        <PowerArrayWings profile={profile} mats={mats} position={[0, -0.34, 0]} rotation={[0.22, 0.3, 0]} scale={[0.88, 0.9, 0.9]} />
        {overlays}
      </>
    );
  }

  if (designation === 'Tourism Station') {
    return (
      <>
        <mesh geometry={CORE_SPINE_GEO} material={mats.hullMat} scale={[0.82, 0.9, 0.82]} raycast={() => null} />
        <mesh geometry={DOME_BASE_GEO} material={mats.hullMat} position={[0, 0.12, 0]} scale={[1.18, 0.85, 1.18]} raycast={() => null} />
        <mesh geometry={BIODOME_GEO} material={mats.biodomeMat} position={[0, 0.18, 0]} scale={[1.18, 1.12, 1.18]} raycast={() => null} />
        <mesh geometry={STROBE_GEO} material={mats.strobeMat} position={[0, 0.56, 0]} raycast={() => null} />
        <group ref={mainRingRef} position={[0, 0.04, 0]}>
          <mesh geometry={HAB_RING_GEO} material={mats.ringHullMat} rotation={[Math.PI * 0.5, 0, 0]} scale={0.96} raycast={() => null} />
          <mesh geometry={AGRI_RING_GEO} material={mats.accentGlowMat} rotation={[Math.PI * 0.5, 0, 0]} scale={0.86} raycast={() => null} />
          <mesh geometry={SPOKE_GEO} material={mats.trussMat} scale={[0.94, 0.94, 0.94]} rotation={[0, 0, Math.PI * 0.5]} raycast={() => null} />
          <mesh geometry={SPOKE_GEO} material={mats.trussMat} scale={[0.94, 0.94, 0.94]} rotation={[Math.PI * 0.5, 0, 0]} raycast={() => null} />
        </group>
        <group ref={upperRingRef} position={[0, -0.22, 0]}>
          <mesh geometry={CAPITAL_RING_GEO} material={mats.cyanGlowMat} rotation={[Math.PI * 0.5, 0, 0]} scale={1.12} raycast={() => null} />
        </group>
        {TRI_ANGLES.map((a, idx) => (
          <group key={`tpod-${idx}`} rotation={[0, a, 0]}>
            <mesh geometry={LAB_POD_GEO} material={mats.hullMat} position={[0.78, 0.04, 0]} scale={0.58} raycast={() => null} />
          </group>
        ))}
        <PowerArrayWings profile={profile} mats={mats} position={[0, -0.4, 0]} scale={[0.85, 0.9, 0.85]} />
        {overlays}
      </>
    );
  }

  if (designation === 'Trade Station') {
    return (
      <>
        <mesh geometry={CORE_SPINE_GEO} material={mats.hullMat} scale={[1.15, 0.95, 1.15]} raycast={() => null} />
        <mesh geometry={DOCKING_COLLAR_GEO} material={mats.trussMat} scale={[1.45, 1.25, 1.45]} raycast={() => null} />
        <mesh geometry={COMMAND_TOWER_GEO} material={mats.hullMat} position={[0, 0.44, 0]} raycast={() => null} />
        <mesh geometry={STROBE_GEO} material={mats.strobeMat} position={[0, 0.62, 0]} raycast={() => null} />
        {HEX_ANGLES.map((a, idx) => (
          <group key={`tbay-${idx}`} rotation={[0, a, 0]}>
            <mesh geometry={DOCK_BAY_GEO} material={mats.hullMat} position={[0.38, 0, 0]} rotation={[0, 0, Math.PI * 0.5]} scale={[1.15, 1.35, 1.15]} raycast={() => null} />
            <mesh geometry={DOCK_ACCENT_GEO} material={mats.cyanGlowMat} position={[0.48, 0, 0]} rotation={[0, Math.PI * 0.5, 0]} scale={1.18} raycast={() => null} />
          </group>
        ))}
        <group ref={mainRingRef} position={[0, 0.14, 0]}>
          <mesh geometry={HAB_RING_GEO} material={mats.ringHullMat} rotation={[Math.PI * 0.5, 0, 0]} scale={1.06} raycast={() => null} />
          <mesh geometry={SPOKE_GEO} material={mats.trussMat} scale={[1.05, 1.05, 1.05]} rotation={[0, 0, Math.PI * 0.5]} raycast={() => null} />
        </group>
        <group ref={upperRingRef} position={[0, -0.18, 0]}>
          <mesh geometry={HAB_RING_GEO} material={mats.accentGlowMat} rotation={[Math.PI * 0.5, 0, 0]} scale={[0.92, 0.92, 0.45]} raycast={() => null} />
        </group>
        <PowerArrayWings profile={profile} mats={mats} position={[0, -0.44, 0]} scale={[0.95, 0.9, 0.95]} />
        {overlays}
      </>
    );
  }

  // Colony & Capital
  const dockAngles = profile.popClass === 0 ? OPP_ANGLES : DOCK_ANGLES;
  return (
    <>
      <mesh geometry={CORE_SPINE_GEO} material={mats.hullMat} raycast={() => null} />
      <mesh geometry={COMMAND_TOWER_GEO} material={mats.hullMat} position={[0, 0.47, 0]} raycast={() => null} />
      <mesh geometry={DOCKING_COLLAR_GEO} material={mats.trussMat} raycast={() => null} />
      <mesh geometry={REACTOR_HULL_GEO} material={mats.trussMat} position={[0, -0.52, 0]} raycast={() => null} />
      <mesh geometry={REACTOR_RING_GEO} material={mats.accentGlowMat} position={[0, -0.56, 0]} rotation={[Math.PI * 0.5, 0, 0]} raycast={() => null} />
      {profile.techTier >= 3 && (
        <mesh geometry={REACTOR_RING_GEO} material={mats.cyanGlowMat} position={[0, -0.66, 0]} rotation={[Math.PI * 0.5, 0, 0]} scale={1.18} raycast={() => null} />
      )}
      <mesh geometry={COMMS_MAST_GEO} material={mats.trussMat} position={[0, 0.74, 0]} raycast={() => null} />
      <mesh geometry={DISH_GEO} material={mats.hullMat} position={[0.07, 0.74, 0.05]} rotation={[0.55, 0.35, -0.45]} raycast={() => null} />
      <mesh geometry={ANTENNA_GEO} material={mats.trussMat} position={[-0.04, 0.88, -0.02]} raycast={() => null} />
      <mesh geometry={STROBE_GEO} material={mats.strobeMat} position={[0, 0.92, 0]} raycast={() => null} />
      {dockAngles.map((a, idx) => (
        <group key={`dock-${idx}`} rotation={[0, a, 0]}>
          <mesh geometry={DOCK_BAY_GEO} material={mats.hullMat} position={[0.2, 0, 0]} rotation={[0, 0, Math.PI * 0.5]} raycast={() => null} />
          <mesh geometry={DOCK_ACCENT_GEO} material={mats.accentGlowMat} position={[0.28, 0, 0]} rotation={[0, Math.PI * 0.5, 0]} raycast={() => null} />
        </group>
      ))}
      {DOCK_ANGLES.map((a, idx) => (
        <mesh
          key={`rad-${idx}`}
          geometry={RADIATOR_FIN_GEO}
          material={mats.trussMat}
          position={[Math.cos(a + Math.PI * 0.25) * 0.22, -0.52, Math.sin(a + Math.PI * 0.25) * 0.22]}
          rotation={[0, -(a + Math.PI * 0.25), 0]}
          raycast={() => null}
        />
      ))}
      <group ref={mainRingRef}>
        <mesh geometry={HAB_RING_GEO} material={mats.ringHullMat} rotation={[Math.PI * 0.5, 0, 0]} raycast={() => null} />
        <mesh geometry={SPOKE_GEO} material={mats.trussMat} rotation={[0, 0, Math.PI * 0.5]} raycast={() => null} />
        {profile.popClass >= 1 && <mesh geometry={SPOKE_GEO} material={mats.trussMat} rotation={[Math.PI * 0.5, 0, 0]} raycast={() => null} />}
        {dockAngles.map((a, idx) => (
          <mesh
            key={`cap-${idx}`}
            geometry={SPOKE_CAP_GEO}
            material={mats.hullMat}
            position={[Math.cos(a) * 0.78, 0, Math.sin(a) * 0.78]}
            rotation={[0, -a, Math.PI * 0.5]}
            raycast={() => null}
          />
        ))}
      </group>
      {profile.hasUpperRing && (
        <>
          <group ref={upperRingRef} position={[0, 0.34, 0]}>
            <mesh geometry={CAPITAL_RING_GEO} material={mats.ringHullMat} rotation={[Math.PI * 0.5, 0, 0]} raycast={() => null} />
            <mesh geometry={SPOKE_GEO} material={mats.trussMat} scale={[0.66, 0.66, 0.66]} rotation={[0, 0, Math.PI * 0.5]} raycast={() => null} />
            <mesh geometry={SPOKE_GEO} material={mats.trussMat} scale={[0.66, 0.66, 0.66]} rotation={[Math.PI * 0.5, 0, 0]} raycast={() => null} />
          </group>
          {DOCK_ANGLES.map((a, idx) => (
            <mesh key={`gantry-${idx}`} geometry={GANTRY_PYLON_GEO} material={mats.trussMat} position={[Math.cos(a) * 0.34, -0.32, Math.sin(a) * 0.34]} raycast={() => null} />
          ))}
        </>
      )}
      {profile.hasMegaOuterRing && <MegaOuterRing mats={mats} outerRingRef={outerRingRef} y={-0.06} />}
      <PowerArrayWings profile={profile} mats={mats} />
      {overlays}
    </>
  );
};
