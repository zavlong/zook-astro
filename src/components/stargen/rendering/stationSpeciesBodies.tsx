/**
 * Zook Astro — Species-Specific & Military Bastion 3D Station Architectures
 *
 * Pure rendering module: builds distinct sci-fi & organic station silhouettes
 * from shared module-level Three.js primitive geometries (zero per-instance leaks).
 * Covers standard Military Bastions plus 7 species styles:
 *  - biological  (chitinous hive carapace, curved ribs, pulsing brood sacs & synaptic crown)
 *  - crystalline (faceted quartz obelisk, orbiting crystal prism shards & lance needles)
 *  - synthetic   (brutalist cybernetic monolith cube-lattice & glowing data-cube core)
 *  - aquatic     (smooth pelagic pressure spheres, nautilus ribs & sweeping hydro-fins)
 *  - avian       (slender soaring needle spire, crescent wing blades & twin halos)
 *  - reptilian   (heavy armored hexagonal/wedge dreadnought citadel & broadside sponsons)
 *  - ethereal    (levitating energy rings & detached prism pylons around plasma core)
 */

import React from 'react';
import * as THREE from 'three';
import type { ColonyDesignation } from '../../../core/generation/empireGen';
import type { StationVisualProfile } from './stationArchitectureProfile';

export interface SpeciesStationMats {
  hullMat: THREE.Material;
  ringHullMat: THREE.Material;
  trussMat: THREE.Material;
  accentGlowMat: THREE.Material;
  amberGlowMat: THREE.Material;
  cyanGlowMat: THREE.Material;
  fieldRingMat: THREE.Material;
  strobeMat: THREE.Material;
  biodomeMat: THREE.Material;
  bioMat: THREE.Material;
  bioGlowMat: THREE.Material;
  crystalMat: THREE.Material;
  synthMat: THREE.Material;
  etherealMat: THREE.Material;
}

// Shared module-level primitive geometries
const MIL_CORE_GEO = new THREE.CylinderGeometry(0.24, 0.28, 0.62, 8);
const MIL_RING_GEO = new THREE.TorusGeometry(0.76, 0.085, 8, 8);
const MIL_ARM_GEO = new THREE.BoxGeometry(0.68, 0.14, 0.16);
const MIL_TURRET_BLOCK_GEO = new THREE.BoxGeometry(0.24, 0.20, 0.24);
const MIL_BARREL_GEO = new THREE.CylinderGeometry(0.016, 0.022, 0.34, 6);
const MIL_SPIRE_GEO = new THREE.CylinderGeometry(0.055, 0.14, 0.56, 8);
const MIL_SHIELD_DOME_GEO = new THREE.SphereGeometry(0.10, 10, 8);

// Biological / Hive Mind organic geometries
const BIO_CORE_GEO = new THREE.SphereGeometry(0.36, 18, 14);
const BIO_CAP_GEO = new THREE.SphereGeometry(0.24, 16, 12);
const BIO_RIB_GEO = new THREE.TorusGeometry(0.56, 0.048, 10, 24, Math.PI * 1.15);
const BIO_SAC_GEO = new THREE.SphereGeometry(0.15, 14, 10);
const BIO_TENDRIL_GEO = new THREE.ConeGeometry(0.055, 0.62, 8);
const BIO_RING_GEO = new THREE.TorusGeometry(0.84, 0.058, 10, 28);
const BIO_SPINE_GEO = new THREE.ConeGeometry(0.042, 0.44, 7);

// Crystalline geometries
const CRYS_OBELISK_GEO = new THREE.CylinderGeometry(0.14, 0.26, 0.92, 6);
const CRYS_APEX_GEO = new THREE.ConeGeometry(0.18, 0.38, 6);
const CRYS_SHARD_GEO = new THREE.OctahedronGeometry(0.17, 0);
const CRYS_RING_GEO = new THREE.TorusGeometry(0.76, 0.044, 6, 6);

// Synthetic / Cybernetic geometries
const SYN_CUBE_GEO = new THREE.BoxGeometry(0.54, 0.54, 0.54);
const SYN_FRAME_BEAM_GEO = new THREE.BoxGeometry(1.18, 0.085, 0.085);
const SYN_NODE_BOX_GEO = new THREE.BoxGeometry(0.24, 0.24, 0.24);
const SYN_CORE_GEO = new THREE.BoxGeometry(0.30, 0.30, 0.30);
const SYN_PYLON_GEO = new THREE.BoxGeometry(0.10, 0.88, 0.10);

// Aquatic geometries
const AQUA_SPHERE_GEO = new THREE.SphereGeometry(0.32, 18, 14);
const AQUA_SHELL_RING_GEO = new THREE.TorusGeometry(0.70, 0.056, 12, 32);
const AQUA_FIN_GEO = new THREE.ConeGeometry(0.18, 0.72, 12);
const AQUA_POD_GEO = new THREE.SphereGeometry(0.13, 12, 10);

// Avian geometries
const AV_SPIRE_GEO = new THREE.CylinderGeometry(0.04, 0.16, 1.38, 8);
const AV_WING_GEO = new THREE.BoxGeometry(0.92, 0.036, 0.24);
const AV_HALO_GEO = new THREE.TorusGeometry(0.68, 0.036, 10, 36);

// Reptilian geometries
const REP_SLAB_GEO = new THREE.BoxGeometry(0.64, 0.26, 0.52);
const REP_RIDGE_GEO = new THREE.ConeGeometry(0.12, 0.58, 4);
const REP_SPONSON_GEO = new THREE.BoxGeometry(0.34, 0.18, 0.30);

// Ethereal geometries
const ETH_CORE_GEO = new THREE.OctahedronGeometry(0.24, 1);
const ETH_RING_A_GEO = new THREE.TorusGeometry(0.64, 0.028, 10, 40);
const ETH_RING_B_GEO = new THREE.TorusGeometry(0.92, 0.022, 10, 44);
const ETH_PRISM_GEO = new THREE.OctahedronGeometry(0.12, 0);

const QUAD_ANGLES = [0, Math.PI * 0.5, Math.PI, Math.PI * 1.5];
const HEX_ANGLES = [0, Math.PI / 3, (Math.PI * 2) / 3, Math.PI, (Math.PI * 4) / 3, (Math.PI * 5) / 3];
const TRI_ANGLES = [0, (Math.PI * 2) / 3, (Math.PI * 4) / 3];

export const MilitaryBastionBody: React.FC<{
  mats: SpeciesStationMats;
  mainRingRef: React.MutableRefObject<THREE.Group | null>;
}> = ({ mats, mainRingRef }) => (
  <>
    <mesh geometry={MIL_CORE_GEO} material={mats.hullMat} raycast={() => null} />
    <mesh geometry={MIL_SPIRE_GEO} material={mats.hullMat} position={[0, 0.52, 0]} raycast={() => null} />
    <mesh geometry={MIL_SPIRE_GEO} material={mats.trussMat} position={[0, -0.52, 0]} rotation={[Math.PI, 0, 0]} raycast={() => null} />
    <mesh geometry={MIL_SHIELD_DOME_GEO} material={mats.cyanGlowMat} position={[0, 0.84, 0]} raycast={() => null} />
    <mesh geometry={MIL_SHIELD_DOME_GEO} material={mats.accentGlowMat} position={[0, -0.84, 0]} raycast={() => null} />

    <group ref={mainRingRef}>
      <mesh geometry={MIL_RING_GEO} material={mats.ringHullMat} rotation={[Math.PI * 0.5, 0, 0]} raycast={() => null} />
      {QUAD_ANGLES.map((a, idx) => (
        <group key={`mbast-${idx}`} rotation={[0, -a, 0]}>
          <mesh geometry={MIL_ARM_GEO} material={mats.trussMat} position={[0.48, 0, 0]} raycast={() => null} />
          <mesh geometry={MIL_TURRET_BLOCK_GEO} material={mats.hullMat} position={[0.88, 0, 0]} raycast={() => null} />
          <mesh geometry={MIL_BARREL_GEO} material={mats.trussMat} position={[1.08, 0.04, 0.055]} rotation={[0, 0, Math.PI * 0.5]} raycast={() => null} />
          <mesh geometry={MIL_BARREL_GEO} material={mats.trussMat} position={[1.08, 0.04, -0.055]} rotation={[0, 0, Math.PI * 0.5]} raycast={() => null} />
          <mesh geometry={MIL_SHIELD_DOME_GEO} material={mats.amberGlowMat} position={[0.88, 0.13, 0]} scale={[0.48, 0.35, 0.48]} raycast={() => null} />
        </group>
      ))}
    </group>
  </>
);

export const SpeciesStationBody: React.FC<{
  designation: ColonyDesignation;
  profile: StationVisualProfile;
  mats: SpeciesStationMats;
  mainRingRef: React.MutableRefObject<THREE.Group | null>;
  upperRingRef: React.MutableRefObject<THREE.Group | null>;
  gyroRingRef: React.MutableRefObject<THREE.Group | null>;
}> = ({ designation, profile, mats, mainRingRef, upperRingRef, gyroRingRef }) => {
  const isCap = designation === 'Capital';
  const isMil = profile.isMilitary;

  switch (profile.speciesStyle) {
    case 'biological':
      return (
        <>
          {/* Bulbous living chrysalis core + upper synaptic brain bulb + brood belly */}
          <mesh geometry={BIO_CORE_GEO} material={mats.bioMat} scale={[1.0, 1.32, 1.0]} raycast={() => null} />
          <mesh geometry={BIO_CAP_GEO} material={mats.bioMat} position={[0, 0.48, 0]} scale={[0.92, 1.15, 0.92]} raycast={() => null} />
          <mesh geometry={BIO_CAP_GEO} material={mats.bioGlowMat} position={[0, 0.68, 0]} scale={[0.45, 0.42, 0.45]} raycast={() => null} />
          <mesh geometry={BIO_SAC_GEO} material={mats.bioGlowMat} position={[0, -0.50, 0]} scale={[1.35, 0.9, 1.35]} raycast={() => null} />

          {/* 6 curved chitinous carapace ribs cradling the hive heart */}
          {HEX_ANGLES.map((a, idx) => (
            <group key={`brib-${idx}`} rotation={[0, a, 0]}>
              <mesh
                geometry={BIO_RIB_GEO}
                material={mats.bioMat}
                position={[0.12, -0.02, 0]}
                rotation={[0, 0, Math.PI * 0.44]}
                scale={[0.88, 1.05, 0.72]}
                raycast={() => null}
              />
              {/* Organic docking tendrils / harvester stalks radiating outward */}
              <mesh
                geometry={BIO_TENDRIL_GEO}
                material={mats.bioMat}
                position={[Math.cos(0) * 0.56, -0.34, 0]}
                rotation={[0, 0, -Math.PI * 0.66]}
                raycast={() => null}
              />
            </group>
          ))}

          {/* Pulsing bioluminescent brood-sacs / spore pods */}
          <group ref={mainRingRef}>
            <mesh geometry={BIO_RING_GEO} material={mats.bioMat} rotation={[Math.PI * 0.5, 0, 0]} scale={[1, 1, 1.25]} raycast={() => null} />
            {(isCap || isMil ? HEX_ANGLES : TRI_ANGLES).map((a, idx) => (
              <group key={`bsac-${idx}`} rotation={[0, -a, 0]}>
                <mesh geometry={BIO_SAC_GEO} material={mats.bioGlowMat} position={[0.78, 0.08, 0]} scale={[1.05, 0.85, 0.85]} raycast={() => null} />
                {isMil && (
                  <mesh
                    geometry={BIO_SPINE_GEO}
                    material={mats.bioMat}
                    position={[1.02, 0.0, 0]}
                    rotation={[0, 0, -Math.PI * 0.5]}
                    raycast={() => null}
                  />
                )}
              </group>
            ))}
          </group>

          {/* Upper synaptic ring crown on Capital or Metropolis bio-hives */}
          {(isCap || profile.hasUpperRing) && (
            <group ref={upperRingRef} position={[0, 0.42, 0]} scale={[0.72, 0.72, 0.72]}>
              <mesh geometry={BIO_RING_GEO} material={mats.bioGlowMat} rotation={[Math.PI * 0.5, 0, 0]} raycast={() => null} />
              {QUAD_ANGLES.map((a, idx) => (
                <mesh
                  key={`bspine-${idx}`}
                  geometry={BIO_SPINE_GEO}
                  material={mats.bioMat}
                  position={[Math.cos(a) * 0.78, 0.24, Math.sin(a) * 0.78]}
                  rotation={[Math.sin(a) * 0.35, 0, -Math.cos(a) * 0.35]}
                  raycast={() => null}
                />
              ))}
            </group>
          )}
        </>
      );

    case 'crystalline':
      return (
        <>
          <mesh geometry={CRYS_OBELISK_GEO} material={mats.crystalMat} raycast={() => null} />
          <mesh geometry={CRYS_APEX_GEO} material={mats.crystalMat} position={[0, 0.65, 0]} raycast={() => null} />
          <mesh geometry={CRYS_APEX_GEO} material={mats.crystalMat} position={[0, -0.65, 0]} rotation={[Math.PI, 0, 0]} raycast={() => null} />
          <group ref={mainRingRef}>
            <mesh geometry={CRYS_RING_GEO} material={mats.crystalMat} rotation={[Math.PI * 0.5, 0, 0]} raycast={() => null} />
            {HEX_ANGLES.map((a, idx) => (
              <mesh
                key={`cshard-${idx}`}
                geometry={CRYS_SHARD_GEO}
                material={idx % 2 === 0 ? mats.crystalMat : mats.accentGlowMat}
                position={[Math.cos(a) * 0.78, Math.sin(idx * 1.4) * 0.14, Math.sin(a) * 0.78]}
                scale={isMil ? [0.95, 1.85, 0.75] : [0.75, 1.25, 0.65]}
                rotation={[0, -a, Math.PI * 0.25]}
                raycast={() => null}
              />
            ))}
          </group>
          {(isCap || profile.hasUpperRing) && (
            <group ref={upperRingRef} position={[0, 0.34, 0]} scale={[0.66, 0.66, 0.66]}>
              <mesh geometry={CRYS_RING_GEO} material={mats.fieldRingMat} rotation={[Math.PI * 0.5, 0, 0]} raycast={() => null} />
            </group>
          )}
        </>
      );

    case 'synthetic':
      return (
        <>
          {/* Brutalist dark cube-lattice cybernetic nexus */}
          <mesh geometry={SYN_CORE_GEO} material={mats.accentGlowMat} raycast={() => null} />
          <mesh geometry={SYN_CUBE_GEO} scale={[1.18, 1.18, 1.18]} raycast={() => null}>
            <meshBasicMaterial color="#94a3b8" wireframe transparent opacity={0.48} />
          </mesh>
          <group ref={mainRingRef}>
            {QUAD_ANGLES.map((a, idx) => (
              <group key={`synbox-${idx}`} rotation={[0, a, 0]}>
                <mesh geometry={SYN_FRAME_BEAM_GEO} material={mats.synthMat} position={[0, 0.52, 0.52]} raycast={() => null} />
                <mesh geometry={SYN_FRAME_BEAM_GEO} material={mats.synthMat} position={[0, -0.52, 0.52]} raycast={() => null} />
                <mesh geometry={SYN_NODE_BOX_GEO} material={mats.synthMat} position={[0.58, 0.42, 0.58]} raycast={() => null} />
                <mesh geometry={SYN_NODE_BOX_GEO} material={mats.synthMat} position={[0.58, -0.42, 0.58]} raycast={() => null} />
                {isMil && (
                  <mesh geometry={SYN_PYLON_GEO} material={mats.accentGlowMat} position={[0.78, 0, 0]} scale={[0.45, 0.92, 0.45]} raycast={() => null} />
                )}
              </group>
            ))}
          </group>
          {(isCap || profile.hasUpperRing) && (
            <group ref={upperRingRef} rotation={[0, Math.PI * 0.25, 0]}>
              <mesh geometry={SYN_CUBE_GEO} material={mats.synthMat} scale={[1.45, 0.22, 1.45]} raycast={() => null} />
            </group>
          )}
        </>
      );

    case 'aquatic':
      return (
        <>
          <mesh geometry={AQUA_SPHERE_GEO} material={mats.hullMat} scale={[1.0, 1.25, 1.0]} raycast={() => null} />
          <mesh geometry={AQUA_POD_GEO} material={mats.cyanGlowMat} position={[0, 0.48, 0]} raycast={() => null} />
          <group ref={mainRingRef}>
            <mesh geometry={AQUA_SHELL_RING_GEO} material={mats.ringHullMat} rotation={[Math.PI * 0.5, 0, 0]} raycast={() => null} />
            {TRI_ANGLES.map((a, idx) => (
              <group key={`aqfin-${idx}`} rotation={[0, -a, 0]}>
                <mesh geometry={AQUA_FIN_GEO} material={mats.hullMat} position={[0.72, -0.06, 0]} rotation={[0, 0, -Math.PI * 0.46]} scale={[0.75, 1.1, 0.35]} raycast={() => null} />
                <mesh geometry={AQUA_POD_GEO} material={mats.biodomeMat} position={[0.72, 0.10, 0]} raycast={() => null} />
              </group>
            ))}
          </group>
          {(isCap || profile.hasUpperRing) && (
            <group ref={upperRingRef} position={[0, 0.34, 0]} scale={[0.68, 0.68, 0.68]}>
              <mesh geometry={AQUA_SHELL_RING_GEO} material={mats.cyanGlowMat} rotation={[Math.PI * 0.5, 0, 0]} raycast={() => null} />
            </group>
          )}
        </>
      );

    case 'avian':
      return (
        <>
          <mesh geometry={AV_SPIRE_GEO} material={mats.hullMat} raycast={() => null} />
          <mesh geometry={MIL_SHIELD_DOME_GEO} material={mats.accentGlowMat} position={[0, 0.72, 0]} scale={[0.75, 0.75, 0.75]} raycast={() => null} />
          <group ref={mainRingRef}>
            <mesh geometry={AV_HALO_GEO} material={mats.ringHullMat} rotation={[Math.PI * 0.5, 0, 0]} raycast={() => null} />
            {QUAD_ANGLES.map((a, idx) => (
              <mesh
                key={`avw-${idx}`}
                geometry={AV_WING_GEO}
                material={mats.hullMat}
                position={[Math.cos(a) * 0.62, 0.08, Math.sin(a) * 0.62]}
                rotation={[0, -a, 0.24]}
                scale={[0.85, 1, isMil ? 1.15 : 0.85]}
                raycast={() => null}
              />
            ))}
          </group>
          {(isCap || profile.hasUpperRing) && (
            <group ref={upperRingRef} position={[0, 0.38, 0]} scale={[0.70, 0.70, 0.70]}>
              <mesh geometry={AV_HALO_GEO} material={mats.amberGlowMat} rotation={[Math.PI * 0.5, 0, 0]} raycast={() => null} />
            </group>
          )}
        </>
      );

    case 'reptilian':
      return (
        <>
          <mesh geometry={REP_SLAB_GEO} material={mats.hullMat} raycast={() => null} />
          <mesh geometry={REP_RIDGE_GEO} material={mats.hullMat} position={[0, 0.42, 0]} raycast={() => null} />
          <mesh geometry={REP_RIDGE_GEO} material={mats.trussMat} position={[0, -0.42, 0]} rotation={[Math.PI, 0, 0]} raycast={() => null} />
          <group ref={mainRingRef}>
            <mesh geometry={MIL_RING_GEO} material={mats.ringHullMat} rotation={[Math.PI * 0.5, 0, 0]} scale={[0.98, 0.98, 1.15]} raycast={() => null} />
            {QUAD_ANGLES.map((a, idx) => (
              <group key={`repsp-${idx}`} rotation={[0, -a, 0]}>
                <mesh geometry={REP_SPONSON_GEO} material={mats.hullMat} position={[0.78, 0, 0]} raycast={() => null} />
                {isMil && (
                  <>
                    <mesh geometry={MIL_BARREL_GEO} material={mats.trussMat} position={[1.04, 0.03, 0.06]} rotation={[0, 0, Math.PI * 0.5]} raycast={() => null} />
                    <mesh geometry={MIL_BARREL_GEO} material={mats.trussMat} position={[1.04, 0.03, -0.06]} rotation={[0, 0, Math.PI * 0.5]} raycast={() => null} />
                  </>
                )}
              </group>
            ))}
          </group>
        </>
      );

    case 'ethereal':
    default:
      return (
        <>
          {/* Levitating luminous plasma core & detached orbiting prism rings */}
          <mesh geometry={ETH_CORE_GEO} material={mats.accentGlowMat} raycast={() => null} />
          <mesh geometry={ETH_CORE_GEO} material={mats.etherealMat} scale={[1.85, 1.85, 1.85]} raycast={() => null} />
          <group ref={mainRingRef}>
            <mesh geometry={ETH_RING_A_GEO} material={mats.etherealMat} rotation={[Math.PI * 0.5, 0.25, 0]} raycast={() => null} />
            {QUAD_ANGLES.map((a, idx) => (
              <mesh
                key={`etpr-${idx}`}
                geometry={ETH_PRISM_GEO}
                material={mats.etherealMat}
                position={[Math.cos(a) * 0.86, Math.sin(idx * 2.1) * 0.18, Math.sin(a) * 0.86]}
                scale={[0.85, 1.9, 0.85]}
                raycast={() => null}
              />
            ))}
          </group>
          <group ref={gyroRingRef}>
            <mesh geometry={ETH_RING_B_GEO} material={mats.fieldRingMat} rotation={[Math.PI * 0.32, 0, 0.45]} raycast={() => null} />
          </group>
        </>
      );
  }
};
