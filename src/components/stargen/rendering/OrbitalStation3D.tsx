/**
 * Zook Astro — Detailed Star-Lit 3D Orbiting Space Station Models (6 Distinct Types)
 *
 * Pure rendering layer: renders designation-specific sci-fi orbital station models
 * built from shared module-level Three.js primitive geometries with custom view-space
 * GLSL shaders for brushed titanium hull plating, empire livery stripes, illuminated
 * habitat viewport windows, sapphire photovoltaic solar arrays, gunmetal trusses,
 * and glowing geodesic biodomes.
 *
 * Station archetypes by ColonyDesignation:
 *  - Capital:          Imperial Citadel Starbase (dual counter-rotating rings + shipyard pylons)
 *  - Colony:           Stanford Torus Ring Station (single illuminated centrifuge + solar wings)
 *  - Mining Outpost:   Orbital Ore Refinery & Mass-Driver Rig (6 ore silos + furnace vent)
 *  - Research Station: Deep-Space Observatory & Xenology Array (3 dishes + cyan lab pods)
 *  - Industrial Hub:   Orbital Drydock Shipyard & Heavy Foundry (parallel gantry frame + foundry bays)
 *  - Agri-World:       Orbital Hydroponic Bio-Dome Hub (3 geodesic emerald greenhouse domes)
 */

import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type { ColonyDesignation, SectorEmpire } from '../../../core/generation/empireGen';
import {
  deriveStationVisualProfile,
  type StationVisualProfile,
} from './stationArchitectureProfile';
import {
  createBioCarapaceNodeMaterial,
  createCrystalHullNodeMaterial,
  createEtherealPlasmaNodeMaterial,
  createStationAuraNodeMaterial,
  createStationBiodomeNodeMaterial,
  createStationHullNodeMaterial,
  createStationSolarNodeMaterial,
  createStationTrussNodeMaterial,
  createSyntheticMonolithNodeMaterial,
} from './orbitalStationMaterials';
import { MilitaryBastionBody, SpeciesStationBody } from './stationSpeciesBodies';
import { OrbitalFleet3D } from './OrbitalFleet3D';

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
  hostStarPosRef?: React.MutableRefObject<THREE.Vector3>;
  hostStarColorHex?: string;
  onHover?: () => void;
  onHoverEnd?: () => void;
  onClick?: () => void;
  onDoubleClick?: () => void;
  registerStationRef?: (group: THREE.Group | null) => void;
  population?: number;
  techTier?: number;
  techLevel?: number;
}

// ============================================================================
// MODULE-LEVEL SHARED PRIMITIVE GEOMETRIES (Zero Per-Instance Allocations)
// ============================================================================

// Shared structural core & accents
const CORE_SPINE_GEO = new THREE.CylinderGeometry(0.11, 0.13, 0.72, 8);
const COMMAND_TOWER_GEO = new THREE.CylinderGeometry(0.065, 0.11, 0.24, 8);
const DOCKING_COLLAR_GEO = new THREE.CylinderGeometry(0.18, 0.18, 0.14, 8);
const REACTOR_HULL_GEO = new THREE.CylinderGeometry(0.12, 0.085, 0.34, 8);
const REACTOR_RING_GEO = new THREE.TorusGeometry(0.09, 0.018, 8, 20);
const COMMS_MAST_GEO = new THREE.CylinderGeometry(0.014, 0.022, 0.34, 8);
const DISH_GEO = new THREE.CylinderGeometry(0.14, 0.02, 0.055, 16, 1, true);
const ANTENNA_GEO = new THREE.CylinderGeometry(0.005, 0.008, 0.22, 6);
const DOCK_BAY_GEO = new THREE.CylinderGeometry(0.048, 0.054, 0.16, 8);
const DOCK_ACCENT_GEO = new THREE.TorusGeometry(0.046, 0.009, 6, 16);
const RADIATOR_FIN_GEO = new THREE.BoxGeometry(0.28, 0.22, 0.012);
const SOLAR_BOOM_GEO = new THREE.BoxGeometry(2.38, 0.032, 0.032);
const SOLAR_PANEL_GEO = new THREE.BoxGeometry(0.46, 0.012, 0.26);
const STROBE_GEO = new THREE.SphereGeometry(0.022, 8, 8);

// Capital / Colony centrifuge rings
const HAB_RING_GEO = new THREE.TorusGeometry(0.82, 0.062, 12, 40);
const CAPITAL_RING_GEO = new THREE.TorusGeometry(0.54, 0.048, 10, 32);
const SPOKE_GEO = new THREE.CylinderGeometry(0.022, 0.026, 1.62, 8);
const SPOKE_CAP_GEO = new THREE.CylinderGeometry(0.036, 0.036, 0.08, 8);
const GANTRY_PYLON_GEO = new THREE.BoxGeometry(0.035, 0.62, 0.035);

// Mining Outpost refinery silos & smelter booms
const ORE_SILO_GEO = new THREE.CylinderGeometry(0.14, 0.14, 0.48, 10);
const SILO_CAP_GEO = new THREE.SphereGeometry(0.14, 10, 8);
const MINING_BOOM_GEO = new THREE.BoxGeometry(0.95, 0.06, 0.06);
const SMELTER_CORE_GEO = new THREE.CylinderGeometry(0.19, 0.16, 0.22, 8);
const SMELTER_VENT_GEO = new THREE.TorusGeometry(0.18, 0.024, 8, 20);

// Research Station observatory dishes & lab spheres
const SCIENCE_SPINE_GEO = new THREE.CylinderGeometry(0.045, 0.055, 1.65, 8);
const LAB_POD_GEO = new THREE.SphereGeometry(0.17, 16, 12);
const OBS_DISH_LARGE_GEO = new THREE.CylinderGeometry(0.32, 0.04, 0.11, 20, 1, true);
const OBS_DISH_SIDE_GEO = new THREE.CylinderGeometry(0.21, 0.03, 0.075, 16, 1, true);
const SCIENCE_BOOM_GEO = new THREE.CylinderGeometry(0.015, 0.018, 0.72, 6);

// Industrial Hub parallel drydock shipyard gantry & foundry hulls
const DRYDOCK_RAIL_GEO = new THREE.BoxGeometry(1.75, 0.09, 0.10);
const DRYDOCK_RIB_GEO = new THREE.BoxGeometry(0.06, 0.72, 0.08);
const DRYDOCK_CROSS_GEO = new THREE.BoxGeometry(0.06, 0.07, 0.78);
const FOUNDRY_BLOCK_GEO = new THREE.BoxGeometry(0.34, 0.28, 0.28);
const BAY_LIGHT_STRIP_GEO = new THREE.BoxGeometry(1.45, 0.024, 0.024);

// Agri-World geodesic biodomes & collector ring
const BIODOME_GEO = new THREE.SphereGeometry(0.30, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.56);
const DOME_BASE_GEO = new THREE.CylinderGeometry(0.31, 0.28, 0.12, 12);
const AGRI_ARM_GEO = new THREE.BoxGeometry(0.76, 0.048, 0.085);
const AGRI_RING_GEO = new THREE.TorusGeometry(0.95, 0.022, 8, 36);
const STATION_PICK_GEO = new THREE.SphereGeometry(1.45, 10, 8);

// Population & Tech evolution superstructures (shared module-level primitives)
const MEGA_RING_GEO = new THREE.TorusGeometry(1.12, 0.052, 12, 48);
const MEGA_SPOKE_GEO = new THREE.CylinderGeometry(0.02, 0.024, 2.22, 8);
const GYRO_FIELD_RING_GEO = new THREE.TorusGeometry(1.04, 0.015, 8, 48);
const FLOATING_PYLON_GEO = new THREE.OctahedronGeometry(0.095, 0);
const ZP_CORE_GEO = new THREE.IcosahedronGeometry(0.15, 1);
const AURA_SHELL_GEO = new THREE.SphereGeometry(1.24, 24, 18);
const RADIATOR_WING_GEO = new THREE.BoxGeometry(0.48, 0.014, 0.20);

const HEX_ANGLES = [0, Math.PI / 3, (Math.PI * 2) / 3, Math.PI, (Math.PI * 4) / 3, (Math.PI * 5) / 3];
const OPP_ANGLES = [0, Math.PI];
const OUTER_WING_OFFSETS = [-0.44, 0.44];

const ORBIT_SEGMENTS = 64;
const ORBIT_TILT_RAD = 0.32;
const ORBIT_RATE_RAD_PER_YR = 16.0;

const DOCK_ANGLES = [0, Math.PI * 0.5, Math.PI, Math.PI * 1.5];
const TRI_ANGLES = [0, (Math.PI * 2) / 3, (Math.PI * 4) / 3];
const WING_OFFSETS = [-0.94, -0.44, 0.44, 0.94];

function getDesignationScaleMult(designation: ColonyDesignation): number {
  switch (designation) {
    case 'Capital':
      return 0.21;
    case 'Military Station':
      return 0.19;
    case 'Industrial Hub':
      return 0.17;
    case 'Research Station':
    case 'Agri-World':
      return 0.16;
    case 'Mining Outpost':
    case 'Colony':
    default:
      return 0.15;
  }
}

function useStationMaterials(
  empireColor: string,
  isCapital: boolean,
  profile: StationVisualProfile,
  hostStarColorHex: string = '#fff4e6'
) {
  const mats = useMemo(() => {
    const initLight = new THREE.Vector3(0.65, 0.35, 0.65).normalize();
    const lightCol = new THREE.Color(hostStarColorHex || '#fff4e6');
    const makeHull = (
      baseHex: string,
      panelX: number,
      panelY: number,
      stripe: boolean,
      windows: boolean
    ) =>
      createStationHullNodeMaterial({
        baseHex,
        trimHex: empireColor,
        lightDir: initLight,
        lightColor: lightCol,
        panelX,
        panelY,
        stripe,
        windows,
        windowDensity: profile.windowDensity,
        conduitGlow: profile.conduitGlow,
        fresnelBoost: profile.fresnelBoost,
      });

    const hull = makeHull(profile.hullBaseHex, 8, 6, true, false);
    const ringHull = makeHull(profile.ringBaseHex, 22, 4, true, true);
    const solar = createStationSolarNodeMaterial(initLight, lightCol);
    const truss = createStationTrussNodeMaterial(initLight, lightCol);
    const biodome = createStationBiodomeNodeMaterial(initLight, lightCol);
    const hullMat = hull.mat;
    const ringHullMat = ringHull.mat;
    const solarMat = solar.mat;
    const trussMat = truss.mat;
    const biodomeMat = biodome.mat;

    const needBio = profile.speciesStyle === 'biological';
    const needCrystal = profile.speciesStyle === 'crystalline';
    const needSynth = profile.speciesStyle === 'synthetic';
    const needEthereal = profile.speciesStyle === 'ethereal';

    const bio = needBio
      ? createBioCarapaceNodeMaterial({
          baseHex: profile.hullBaseHex,
          veinHex: profile.bioSubTintHex || empireColor,
          lightDir: initLight,
          lightColor: lightCol,
          poreDensity: profile.popClass * 0.15 + 0.1,
        })
      : null;
    const crystal = needCrystal
      ? createCrystalHullNodeMaterial({
          baseHex: profile.hullBaseHex,
          trimHex: empireColor,
          lightDir: initLight,
          lightColor: lightCol,
        })
      : null;
    const synth = needSynth
      ? createSyntheticMonolithNodeMaterial({
          baseHex: profile.hullBaseHex,
          trimHex: empireColor,
          lightDir: initLight,
          lightColor: lightCol,
          conduitGlow: profile.conduitGlow,
        })
      : null;
    const ethereal = needEthereal
      ? createEtherealPlasmaNodeMaterial({
          trimHex: empireColor,
          lightColor: lightCol,
        })
      : null;

    const bioMat = bio ? bio.mat : hullMat;
    const crystalMat = crystal ? crystal.mat : hullMat;
    const synthMat = synth ? synth.mat : hullMat;
    const etherealMat = ethereal ? ethereal.mat : hullMat;
    const lightDirUniforms = [
      hull.uLightDir,
      ringHull.uLightDir,
      solar.uLightDir,
      truss.uLightDir,
      biodome.uLightDir,
      ...(bio ? [bio.uLightDir] : []),
      ...(crystal ? [crystal.uLightDir] : []),
      ...(synth ? [synth.uLightDir] : []),
    ];
    const pulseTimeUniforms = [
      ...(bio ? [bio.uPulseTime] : []),
      ...(ethereal ? [ethereal.uPulseTime] : []),
    ];
    const bioGlowMat = new THREE.MeshBasicMaterial({
      color: profile.bioSubTintHex || empireColor,
      transparent: true,
      opacity: 0.9,
    });
    const accentGlowMat = new THREE.MeshBasicMaterial({
      color: empireColor,
      transparent: true,
      opacity: 0.9,
    });
    const amberGlowMat = new THREE.MeshBasicMaterial({
      color: '#f97316',
      transparent: true,
      opacity: 0.92,
    });
    const cyanGlowMat = new THREE.MeshBasicMaterial({
      color: '#38bdf8',
      transparent: true,
      opacity: 0.9,
    });
    const radiatorGlowMat = new THREE.MeshBasicMaterial({
      color: profile.techTier >= 4 ? '#38bdf8' : '#fb923c',
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
    });
    const fieldRingMat = new THREE.MeshBasicMaterial({
      color: profile.techTier >= 5 ? '#e0f2fe' : '#38bdf8',
      transparent: true,
      opacity: profile.techTier >= 5 ? 0.88 : 0.72,
    });
    const auraMat = createStationAuraNodeMaterial(empireColor);
    const strobeMat = new THREE.MeshBasicMaterial({
      color: isCapital || profile.techTier >= 5 ? '#fbbf24' : '#38bdf8',
      transparent: true,
      opacity: 0.95,
    });
    const orbitLineMat = new THREE.LineBasicMaterial({
      color: empireColor,
      transparent: true,
      opacity: 0.34,
      depthWrite: false,
    });

    return {
      hullMat,
      ringHullMat,
      solarMat,
      trussMat,
      biodomeMat,
      bioMat,
      bioGlowMat,
      crystalMat,
      synthMat,
      etherealMat,
      accentGlowMat,
      amberGlowMat,
      cyanGlowMat,
      radiatorGlowMat,
      fieldRingMat,
      auraMat,
      strobeMat,
      orbitLineMat,
      lightDirUniforms,
      pulseTimeUniforms,
    };
  }, [
    empireColor,
    isCapital,
    profile.hullBaseHex,
    profile.ringBaseHex,
    profile.bioSubTintHex,
    profile.windowDensity,
    profile.conduitGlow,
    profile.fresnelBoost,
    profile.techTier,
    profile.popClass,
    profile.speciesStyle,
    hostStarColorHex,
  ]);

  useEffect(() => {
    return () => {
      const uniqueMats = new Set<THREE.Material>([
        mats.hullMat,
        mats.ringHullMat,
        mats.solarMat,
        mats.trussMat,
        mats.biodomeMat,
        mats.bioMat,
        mats.bioGlowMat,
        mats.crystalMat,
        mats.synthMat,
        mats.etherealMat,
        mats.accentGlowMat,
        mats.amberGlowMat,
        mats.cyanGlowMat,
        mats.radiatorGlowMat,
        mats.fieldRingMat,
        mats.auraMat,
        mats.strobeMat,
        mats.orbitLineMat,
      ]);
      uniqueMats.forEach((m) => m.dispose());
    };
  }, [mats]);

  return mats;
}

type StationMaterials = ReturnType<typeof useStationMaterials>;

const PowerArrayWings: React.FC<{
  profile: StationVisualProfile;
  mats: StationMaterials;
  position?: [number, number, number];
  rotation?: [number, number, number];
  scale?: [number, number, number];
}> = ({ profile, mats, position = [0, -0.24, 0], rotation = [0.18, 0, 0], scale = [1, 1, 1] }) => {
  if (profile.powerStyle === 'graviton' || profile.powerStyle === 'ascendant') {
    // High-tech graviton/ascendant stations replace bulky solar wings with compact plasma stabilizer fins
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
    // Tier III Antimatter Era: glowing thermal radiator fins instead of photovoltaic wings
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
        <mesh
          key={`wing-${idx}`}
          geometry={SOLAR_PANEL_GEO}
          material={mats.solarMat}
          position={[ox, 0, 0]}
          raycast={() => null}
        />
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
          <mesh
            geometry={GYRO_FIELD_RING_GEO}
            material={mats.fieldRingMat}
            rotation={[Math.PI * 0.28, 0, Math.PI * 0.14]}
            raycast={() => null}
          />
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
      {profile.hasZeroPointCore && (
        <mesh
          geometry={ZP_CORE_GEO}
          material={mats.fieldRingMat}
          position={[0, 0, 0]}
          raycast={() => null}
        />
      )}
      {profile.hasShieldAura && (
        <mesh
          geometry={AURA_SHELL_GEO}
          material={mats.auraMat}
          raycast={() => null}
        />
      )}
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

const StationGeometryBody: React.FC<{
  designation: ColonyDesignation;
  profile: StationVisualProfile;
  mats: StationMaterials;
  mainRingRef: React.MutableRefObject<THREE.Group | null>;
  upperRingRef: React.MutableRefObject<THREE.Group | null>;
  outerRingRef: React.MutableRefObject<THREE.Group | null>;
  gyroRingRef: React.MutableRefObject<THREE.Group | null>;
}> = ({ designation, profile, mats, mainRingRef, upperRingRef, outerRingRef, gyroRingRef }) => {
  const overlays = <TechSuperstructureOverlays profile={profile} mats={mats} gyroRingRef={gyroRingRef} />;

  if (profile.speciesStyle !== 'standard') {
    return (
      <>
        <SpeciesStationBody
          designation={designation}
          profile={profile}
          mats={mats}
          mainRingRef={mainRingRef}
          upperRingRef={upperRingRef}
          gyroRingRef={gyroRingRef}
        />
        {overlays}
      </>
    );
  }

  if (designation === 'Military Station') {
    return (
      <>
        <MilitaryBastionBody mats={mats} mainRingRef={mainRingRef} />
        {overlays}
      </>
    );
  }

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
                <mesh geometry={SILO_CAP_GEO} material={mats.trussMat} position={[0, 0.30, 0]} scale={[1.15, 0.55, 1.15]} raycast={() => null} />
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
        <PowerArrayWings
          profile={profile}
          mats={mats}
          position={[0, -0.08, 0]}
          rotation={[0.15, Math.PI * 0.5, 0]}
          scale={[0.92, 0.85, 0.85]}
        />
        <mesh geometry={STROBE_GEO} material={mats.strobeMat} position={[0, 0.95, 0]} raycast={() => null} />
        {overlays}
      </>
    );
  }

  if (designation === 'Industrial Hub') {
    const ribs = profile.popClass === 0 ? [-0.42, 0.42] : [-0.68, -0.22, 0.22, 0.68];
    return (
      <>
        <mesh geometry={DRYDOCK_RAIL_GEO} material={mats.trussMat} position={[0, 0.34, 0.36]} scale={[profile.popClass === 0 ? 0.68 : 1, 1, 1]} raycast={() => null} />
        <mesh geometry={DRYDOCK_RAIL_GEO} material={mats.trussMat} position={[0, 0.34, -0.36]} scale={[profile.popClass === 0 ? 0.68 : 1, 1, 1]} raycast={() => null} />
        <mesh geometry={DRYDOCK_RAIL_GEO} material={mats.trussMat} position={[0, -0.34, 0.36]} scale={[profile.popClass === 0 ? 0.68 : 1, 1, 1]} raycast={() => null} />
        <mesh geometry={DRYDOCK_RAIL_GEO} material={mats.trussMat} position={[0, -0.34, -0.36]} scale={[profile.popClass === 0 ? 0.68 : 1, 1, 1]} raycast={() => null} />
        <mesh geometry={BAY_LIGHT_STRIP_GEO} material={mats.amberGlowMat} position={[0, 0.28, 0.31]} scale={[profile.popClass === 0 ? 0.68 : 1, 1, 1]} raycast={() => null} />
        <mesh geometry={BAY_LIGHT_STRIP_GEO} material={mats.amberGlowMat} position={[0, 0.28, -0.31]} scale={[profile.popClass === 0 ? 0.68 : 1, 1, 1]} raycast={() => null} />
        <mesh geometry={BAY_LIGHT_STRIP_GEO} material={mats.amberGlowMat} position={[0, -0.28, 0.31]} scale={[profile.popClass === 0 ? 0.68 : 1, 1, 1]} raycast={() => null} />
        <mesh geometry={BAY_LIGHT_STRIP_GEO} material={mats.amberGlowMat} position={[0, -0.28, -0.31]} scale={[profile.popClass === 0 ? 0.68 : 1, 1, 1]} raycast={() => null} />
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
        {profile.hasMegaOuterRing && (
          <MegaOuterRing mats={mats} outerRingRef={outerRingRef} y={0} />
        )}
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
        <PowerArrayWings
          profile={profile}
          mats={mats}
          position={[0, -0.34, 0]}
          rotation={[0.22, 0.3, 0]}
          scale={[0.88, 0.9, 0.9]}
        />
        {overlays}
      </>
    );
  }

  // Colony & Capital (Stanford Torus -> Dual-Ring Citadel -> Triple-Ring Mega Arcology)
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
          <mesh geometry={DOCK_BAY_GEO} material={mats.hullMat} position={[0.20, 0, 0]} rotation={[0, 0, Math.PI * 0.5]} raycast={() => null} />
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
        {profile.popClass >= 1 && (
          <mesh geometry={SPOKE_GEO} material={mats.trussMat} rotation={[Math.PI * 0.5, 0, 0]} raycast={() => null} />
        )}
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
      {profile.hasMegaOuterRing && (
        <MegaOuterRing mats={mats} outerRingRef={outerRingRef} y={-0.06} />
      )}
      <PowerArrayWings profile={profile} mats={mats} />
      {overlays}
    </>
  );
};

export interface OrbitalStationShowcaseModelProps {
  designation: ColonyDesignation;
  empireColor: string;
  empire?: SectorEmpire | null;
  seed?: number;
  population?: number;
  techTier?: number;
  techLevel?: number;
  hostStarColorHex?: string;
}

/**
 * Standalone interactive showcase model rendered inside ColonyStatusModal.
 * Shares the exact primitive geometries and TSL shaders with OrbitalStation3D.
 */
export const OrbitalStationShowcaseModel: React.FC<OrbitalStationShowcaseModelProps> = React.memo(
  ({ designation, empireColor, empire, seed = 1, population, techTier, techLevel, hostStarColorHex = '#fff4e6' }) => {
    const rootRef = useRef<THREE.Group | null>(null);
    const mainRingRef = useRef<THREE.Group | null>(null);
    const upperRingRef = useRef<THREE.Group | null>(null);
    const outerRingRef = useRef<THREE.Group | null>(null);
    const gyroRingRef = useRef<THREE.Group | null>(null);
    const tmpLightWorld = useRef(new THREE.Vector3(2.2, 1.4, 2.0).normalize());
    const tmpLightView = useRef(new THREE.Vector3());
    const tmpViewRot = useRef(new THREE.Matrix3());
    const strobeTimeRef = useRef<number>(seed * 0.7);

    const isCapital = designation === 'Capital';
    const profile = useMemo(
      () => deriveStationVisualProfile({ designation, population, techTier, techLevel, empire, seed }),
      [designation, population, techTier, techLevel, empire, seed]
    );
    const mats = useStationMaterials(empireColor || '#22d3ee', isCapital, profile, hostStarColorHex);

    useFrame((state, delta) => {
      const dt = Math.min(delta, 0.05);
      if (rootRef.current) rootRef.current.rotation.y += dt * 0.22;
      if (mainRingRef.current) mainRingRef.current.rotation.y += dt * 0.72;
      if (upperRingRef.current) upperRingRef.current.rotation.y -= dt * 1.1;
      if (outerRingRef.current) outerRingRef.current.rotation.y -= dt * 0.36;
      if (gyroRingRef.current) {
        gyroRingRef.current.rotation.y += dt * 0.62;
        gyroRingRef.current.rotation.x += dt * 0.34;
      }

      tmpViewRot.current.setFromMatrix4(state.camera.matrixWorldInverse);
      tmpLightView.current.copy(tmpLightWorld.current).applyMatrix3(tmpViewRot.current).normalize();
      for (const u of mats.lightDirUniforms) u.value.copy(tmpLightView.current);

      strobeTimeRef.current += dt;
      for (const u of mats.pulseTimeUniforms) u.value = strobeTimeRef.current;
      mats.strobeMat.opacity =
        0.28 + 0.72 * Math.pow(0.5 + 0.5 * Math.sin(strobeTimeRef.current * 4.2), 4.0);
    });

    const baseScale =
      designation === 'Industrial Hub'
        ? 0.88
        : designation === 'Agri-World'
        ? 0.92
        : designation === 'Research Station'
        ? 0.90
        : profile.isMilitary
        ? 0.78
        : 0.95;
    const scale = baseScale * profile.showcaseScaleMult;

    return (
      <group ref={rootRef} scale={scale} rotation={[0.12, 0.4, 0]}>
        <StationGeometryBody
          designation={designation}
          profile={profile}
          mats={mats}
          mainRingRef={mainRingRef}
          upperRingRef={upperRingRef}
          outerRingRef={outerRingRef}
          gyroRingRef={gyroRingRef}
        />
        {profile.isMilitary && profile.fleetShipCount > 0 && (
          <OrbitalFleet3D
            shipCount={profile.fleetShipCount}
            speciesStyle={profile.speciesStyle}
            seed={seed}
            isPlaying
            showcase
            hullMat={mats.hullMat}
            accentGlowMat={mats.accentGlowMat}
            cyanGlowMat={mats.cyanGlowMat}
            bioMat={mats.bioMat}
            bioGlowMat={mats.bioGlowMat}
            crystalMat={mats.crystalMat}
            synthMat={mats.synthMat}
            etherealMat={mats.etherealMat}
          />
        )}
      </group>
    );
  }
);

OrbitalStationShowcaseModel.displayName = 'OrbitalStationShowcaseModel';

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
    hostStarPosRef,
    hostStarColorHex = '#fff4e6',
    onHover,
    onHoverEnd,
    onClick,
    onDoubleClick,
    registerStationRef,
    population,
    techTier,
    techLevel,
  }) => {
    const stationGroupRef = useRef<THREE.Group | null>(null);

    useEffect(() => {
      registerStationRef?.(stationGroupRef.current);
      return () => {
        registerStationRef?.(null);
      };
    }, [registerStationRef]);
    const mainRingRef = useRef<THREE.Group | null>(null);
    const upperRingRef = useRef<THREE.Group | null>(null);
    const outerRingRef = useRef<THREE.Group | null>(null);
    const gyroRingRef = useRef<THREE.Group | null>(null);
    const tmpStationWorld = useRef(new THREE.Vector3());
    const tmpLightWorld = useRef(new THREE.Vector3());
    const tmpLightView = useRef(new THREE.Vector3());
    const tmpViewRot = useRef(new THREE.Matrix3());
    const strobeTimeRef = useRef<number>(seed * 0.7);

    const designation = claimInfo.designation;
    const isCapital = designation === 'Capital';
    const empireColor = claimInfo.empire.color || '#22d3ee';
    const profile = useMemo(
      () =>
        deriveStationVisualProfile({
          designation,
          population,
          techTier,
          techLevel,
          empire: claimInfo.empire,
          seed,
        }),
      [designation, population, techTier, techLevel, claimInfo.empire, seed]
    );

    const stationOrbitR = useMemo(() => {
      let r = hasRings
        ? Math.max(planetRadius * 1.75, ringOuterRadius * 1.15)
        : planetRadius * 1.68;
      if (firstMoonOrbitRadius && firstMoonOrbitRadius > planetRadius * 2.15) {
        r = Math.min(r, firstMoonOrbitRadius * 0.68);
      }
      return Math.max(planetRadius * 1.28, r);
    }, [planetRadius, hasRings, ringOuterRadius, firstMoonOrbitRadius]);

    const stationScale = Math.min(
      planetRadius * 0.27,
      planetRadius * getDesignationScaleMult(designation) * profile.scaleMult
    );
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

    const mats = useStationMaterials(empireColor, isCapital, profile, hostStarColorHex);

    useEffect(() => {
      return () => {
        orbitGeo.dispose();
      };
    }, [orbitGeo]);

    useFrame((state, delta) => {
      const dt = Math.min(delta, 0.05);
      const sg = stationGroupRef.current;
      if (sg) {
        const angle = initialPhase + simTimeRef.current * ORBIT_RATE_RAD_PER_YR;
        sg.position.set(
          Math.cos(angle) * stationOrbitR,
          0,
          Math.sin(angle) * stationOrbitR
        );
        sg.rotation.y = -angle;

        if (hostStarPosRef) {
          sg.getWorldPosition(tmpStationWorld.current);
          tmpLightWorld.current.subVectors(hostStarPosRef.current, tmpStationWorld.current);
          if (tmpLightWorld.current.lengthSq() > 1e-8) {
            tmpLightWorld.current.normalize();
            tmpViewRot.current.setFromMatrix4(state.camera.matrixWorldInverse);
            tmpLightView.current.copy(tmpLightWorld.current).applyMatrix3(tmpViewRot.current).normalize();
            for (const u of mats.lightDirUniforms) u.value.copy(tmpLightView.current);
          }
        }
      }

      if (isPlaying) {
        if (mainRingRef.current) mainRingRef.current.rotation.y += dt * 0.85;
        if (upperRingRef.current) upperRingRef.current.rotation.y -= dt * 1.3;
        if (outerRingRef.current) outerRingRef.current.rotation.y -= dt * 0.42;
        if (gyroRingRef.current) {
          gyroRingRef.current.rotation.y += dt * 0.7;
          gyroRingRef.current.rotation.x += dt * 0.38;
        }
      }

      strobeTimeRef.current += dt;
      for (const u of mats.pulseTimeUniforms) u.value = strobeTimeRef.current;
      mats.strobeMat.opacity =
        0.25 + 0.75 * Math.pow(0.5 + 0.5 * Math.sin(strobeTimeRef.current * 4.2), 4.0);
    });

    return (
      <group rotation={[0, nodeYaw, ORBIT_TILT_RAD]}>
        <lineSegments
          geometry={orbitGeo}
          material={mats.orbitLineMat}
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
          <StationGeometryBody
            designation={designation}
            profile={profile}
            mats={mats}
            mainRingRef={mainRingRef}
            upperRingRef={upperRingRef}
            outerRingRef={outerRingRef}
            gyroRingRef={gyroRingRef}
          />
          {profile.isMilitary && profile.fleetShipCount > 0 && (
            <OrbitalFleet3D
              shipCount={profile.fleetShipCount}
              speciesStyle={profile.speciesStyle}
              seed={seed}
              isPlaying={isPlaying}
              simTimeRef={simTimeRef}
              hullMat={mats.hullMat}
              accentGlowMat={mats.accentGlowMat}
              cyanGlowMat={mats.cyanGlowMat}
              bioMat={mats.bioMat}
              bioGlowMat={mats.bioGlowMat}
              crystalMat={mats.crystalMat}
              synthMat={mats.synthMat}
              etherealMat={mats.etherealMat}
            />
          )}
          {(onHover || onClick || onDoubleClick) && (
            <mesh
              geometry={STATION_PICK_GEO}
              onPointerOver={(e) => {
                e.stopPropagation();
                onHover?.();
              }}
              onPointerOut={() => {
                onHoverEnd?.();
              }}
              onClick={(e) => {
                if (e.delta > 4) return;
                e.stopPropagation();
                onClick?.();
              }}
              onDoubleClick={(e) => {
                e.stopPropagation();
                onDoubleClick?.();
              }}
            >
              <meshBasicMaterial transparent opacity={0} depthWrite={false} />
            </mesh>
          )}
        </group>
      </group>
    );
  }
);
