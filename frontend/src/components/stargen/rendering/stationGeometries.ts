/**
 * Shared module-level Three.js primitive geometries & structural constants for
 * OrbitalStation3D (zero per-instance allocations).
 */

import * as THREE from 'three';
import type { ColonyDesignation } from '../../../core/data/empireData';

// Shared structural core & accents
export const CORE_SPINE_GEO = new THREE.CylinderGeometry(0.11, 0.13, 0.72, 8);
export const COMMAND_TOWER_GEO = new THREE.CylinderGeometry(0.065, 0.11, 0.24, 8);
export const DOCKING_COLLAR_GEO = new THREE.CylinderGeometry(0.18, 0.18, 0.14, 8);
export const REACTOR_HULL_GEO = new THREE.CylinderGeometry(0.12, 0.085, 0.34, 8);
export const REACTOR_RING_GEO = new THREE.TorusGeometry(0.09, 0.018, 8, 20);
export const COMMS_MAST_GEO = new THREE.CylinderGeometry(0.014, 0.022, 0.34, 8);
export const DISH_GEO = new THREE.CylinderGeometry(0.14, 0.02, 0.055, 16, 1, true);
export const ANTENNA_GEO = new THREE.CylinderGeometry(0.005, 0.008, 0.22, 6);
export const DOCK_BAY_GEO = new THREE.CylinderGeometry(0.048, 0.054, 0.16, 8);
export const DOCK_ACCENT_GEO = new THREE.TorusGeometry(0.046, 0.009, 6, 16);
export const RADIATOR_FIN_GEO = new THREE.BoxGeometry(0.28, 0.22, 0.012);
export const SOLAR_BOOM_GEO = new THREE.BoxGeometry(2.38, 0.032, 0.032);
export const SOLAR_PANEL_GEO = new THREE.BoxGeometry(0.46, 0.012, 0.26);
export const STROBE_GEO = new THREE.SphereGeometry(0.022, 8, 8);

// Capital / Colony centrifuge rings
export const HAB_RING_GEO = new THREE.TorusGeometry(0.82, 0.062, 12, 40);
export const CAPITAL_RING_GEO = new THREE.TorusGeometry(0.54, 0.048, 10, 32);
export const SPOKE_GEO = new THREE.CylinderGeometry(0.022, 0.026, 1.62, 8);
export const SPOKE_CAP_GEO = new THREE.CylinderGeometry(0.036, 0.036, 0.08, 8);
export const GANTRY_PYLON_GEO = new THREE.BoxGeometry(0.035, 0.62, 0.035);

// Mining Outpost refinery silos & smelter booms
export const ORE_SILO_GEO = new THREE.CylinderGeometry(0.14, 0.14, 0.48, 10);
export const SILO_CAP_GEO = new THREE.SphereGeometry(0.14, 10, 8);
export const MINING_BOOM_GEO = new THREE.BoxGeometry(0.95, 0.06, 0.06);
export const SMELTER_CORE_GEO = new THREE.CylinderGeometry(0.19, 0.16, 0.22, 8);
export const SMELTER_VENT_GEO = new THREE.TorusGeometry(0.18, 0.024, 8, 20);

// Research Station observatory dishes & lab spheres
export const SCIENCE_SPINE_GEO = new THREE.CylinderGeometry(0.045, 0.055, 1.65, 8);
export const LAB_POD_GEO = new THREE.SphereGeometry(0.17, 16, 12);
export const OBS_DISH_LARGE_GEO = new THREE.CylinderGeometry(0.32, 0.04, 0.11, 20, 1, true);
export const OBS_DISH_SIDE_GEO = new THREE.CylinderGeometry(0.21, 0.03, 0.075, 16, 1, true);
export const SCIENCE_BOOM_GEO = new THREE.CylinderGeometry(0.015, 0.018, 0.72, 6);

// Industrial Hub parallel drydock shipyard gantry & foundry hulls
export const DRYDOCK_RAIL_GEO = new THREE.BoxGeometry(1.75, 0.09, 0.1);
export const DRYDOCK_RIB_GEO = new THREE.BoxGeometry(0.06, 0.72, 0.08);
export const DRYDOCK_CROSS_GEO = new THREE.BoxGeometry(0.06, 0.07, 0.78);
export const FOUNDRY_BLOCK_GEO = new THREE.BoxGeometry(0.34, 0.28, 0.28);
export const BAY_LIGHT_STRIP_GEO = new THREE.BoxGeometry(1.45, 0.024, 0.024);

// Agri-World geodesic biodomes & collector ring
export const BIODOME_GEO = new THREE.SphereGeometry(0.3, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.56);
export const DOME_BASE_GEO = new THREE.CylinderGeometry(0.31, 0.28, 0.12, 12);
export const AGRI_ARM_GEO = new THREE.BoxGeometry(0.76, 0.048, 0.085);
export const AGRI_RING_GEO = new THREE.TorusGeometry(0.95, 0.022, 8, 36);
export const STATION_PICK_GEO = new THREE.SphereGeometry(1.45, 10, 8);

// Population & Tech evolution superstructures
export const MEGA_RING_GEO = new THREE.TorusGeometry(1.12, 0.052, 12, 48);
export const MEGA_SPOKE_GEO = new THREE.CylinderGeometry(0.02, 0.024, 2.22, 8);
export const GYRO_FIELD_RING_GEO = new THREE.TorusGeometry(1.04, 0.015, 8, 48);
export const FLOATING_PYLON_GEO = new THREE.OctahedronGeometry(0.095, 0);
export const ZP_CORE_GEO = new THREE.IcosahedronGeometry(0.15, 1);
export const AURA_SHELL_GEO = new THREE.SphereGeometry(1.24, 24, 18);
export const RADIATOR_WING_GEO = new THREE.BoxGeometry(0.48, 0.014, 0.2);

export const HEX_ANGLES = [
  0,
  Math.PI / 3,
  (Math.PI * 2) / 3,
  Math.PI,
  (Math.PI * 4) / 3,
  (Math.PI * 5) / 3,
];
export const OPP_ANGLES = [0, Math.PI];
export const OUTER_WING_OFFSETS = [-0.44, 0.44];
export const DOCK_ANGLES = [0, Math.PI * 0.5, Math.PI, Math.PI * 1.5];
export const TRI_ANGLES = [0, (Math.PI * 2) / 3, (Math.PI * 4) / 3];
export const WING_OFFSETS = [-0.94, -0.44, 0.44, 0.94];

export const ORBIT_SEGMENTS = 64;
export const ORBIT_TILT_RAD = 0.32;
export const ORBIT_RATE_RAD_PER_YR = 16.0;

export function getDesignationScaleMult(designation: ColonyDesignation): number {
  switch (designation) {
    case 'Capital':
      return 0.21;
    case 'Industrial Hub':
    case 'Trade Station':
      return 0.17;
    case 'Research Station':
    case 'Agri-World':
    case 'Tourism Station':
      return 0.16;
    case 'Mining Outpost':
    case 'Colony':
    default:
      return 0.15;
  }
}
