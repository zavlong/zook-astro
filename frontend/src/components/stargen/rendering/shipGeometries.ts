/**
 * Shared module-level Three.js geometries for all 8 TSL 3D spacecraft classes.
 * All assemblies are oriented nose-forward along `+Z` so `grp.lookAt(...)` aims forward.
 */

import * as THREE from 'three';

function rotZtoFwd(geo: THREE.BufferGeometry): THREE.BufferGeometry {
  geo.rotateX(Math.PI / 2);
  return geo;
}

// Common / utility
export const SHIP_PICK_GEO = new THREE.SphereGeometry(2.1, 10, 8);
export const SHIP_STROBE_GEO = new THREE.SphereGeometry(0.06, 8, 8);
export const SHIP_PLUME_GEO = (() => {
  const g = new THREE.ConeGeometry(0.14, 0.72, 10);
  g.rotateX(-Math.PI / 2);
  return g;
})();
export const SHIP_NOZZLE_GEO = rotZtoFwd(new THREE.CylinderGeometry(0.12, 0.19, 0.24, 12));
export const SHIP_RADIATOR_FIN_GEO = new THREE.BoxGeometry(0.028, 0.72, 0.54);
export const SHIP_SOLAR_WING_GEO = new THREE.BoxGeometry(0.88, 0.024, 0.34);
export const SHIP_DOCK_COLLAR_GEO = rotZtoFwd(new THREE.CylinderGeometry(0.14, 0.16, 0.12, 12));

// Shuttle (tapered spaceplane with swept delta wings, cockpit canopy, OMS pods)
export const SHUTTLE_BODY_GEO = rotZtoFwd(new THREE.CylinderGeometry(0.24, 0.32, 1.35, 16));
export const SHUTTLE_NOSE_GEO = rotZtoFwd(new THREE.ConeGeometry(0.24, 0.72, 16));
export const SHUTTLE_CANOPY_GEO = new THREE.SphereGeometry(0.17, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.55);
export const SHUTTLE_TAIL_GEO = new THREE.BoxGeometry(0.055, 0.54, 0.52);
export const SHUTTLE_WING_GEO = (() => {
  const shape = new THREE.Shape();
  shape.moveTo(0, 0.55);
  shape.lineTo(1.08, -0.58);
  shape.lineTo(0.88, -0.74);
  shape.lineTo(0, -0.58);
  shape.lineTo(-0.88, -0.74);
  shape.lineTo(-1.08, -0.58);
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.06,
    bevelEnabled: true,
    bevelThickness: 0.015,
    bevelSize: 0.015,
    bevelSegments: 2,
  });
  geo.rotateX(Math.PI / 2);
  geo.translate(0, 0.03, 0);
  return geo;
})();
export const SHUTTLE_OMS_GEO = rotZtoFwd(new THREE.CylinderGeometry(0.09, 0.11, 0.52, 10));
export const SHUTTLE_STRIPE_GEO = new THREE.BoxGeometry(0.12, 0.03, 0.62);

// Probe (octagonal bus, parabolic dish, solar wings, magnetometer boom)
export const PROBE_BUS_GEO = rotZtoFwd(new THREE.CylinderGeometry(0.28, 0.3, 0.48, 8));
export const PROBE_DISH_GEO = rotZtoFwd(new THREE.ConeGeometry(0.52, 0.24, 24, 1, true));
export const PROBE_BOOM_GEO = rotZtoFwd(new THREE.CylinderGeometry(0.025, 0.03, 1.35, 6));
export const PROBE_EYE_GEO = new THREE.SphereGeometry(0.11, 12, 10);

// Lander (hex descent stage, 4 angled legs + pads, twin tanks, ascent cabin)
export const LANDER_BASE_GEO = new THREE.CylinderGeometry(0.46, 0.52, 0.34, 6);
export const LANDER_CABIN_GEO = new THREE.CylinderGeometry(0.28, 0.38, 0.42, 8);
export const LANDER_TANK_GEO = new THREE.SphereGeometry(0.16, 12, 10);
export const LANDER_LEG_GEO = new THREE.CylinderGeometry(0.03, 0.035, 0.72, 6);
export const LANDER_FOOT_GEO = new THREE.CylinderGeometry(0.11, 0.12, 0.04, 10);

// Freighter (spaceframe spine, modular cargo pods, cryo tanks, bridge block)
export const FREIGHTER_KEEL_GEO = rotZtoFwd(new THREE.BoxGeometry(0.22, 0.22, 2.35));
export const FREIGHTER_POD_GEO = rotZtoFwd(new THREE.CylinderGeometry(0.22, 0.22, 0.56, 6));
export const FREIGHTER_BRIDGE_GEO = new THREE.BoxGeometry(0.48, 0.36, 0.44);
export const FREIGHTER_TANK_GEO = new THREE.SphereGeometry(0.24, 14, 12);

// Colony Ark (monumental keel, dual counter-rotating centrifuge rings, biodome, ice shield)
export const ARK_KEEL_GEO = rotZtoFwd(new THREE.CylinderGeometry(0.18, 0.24, 2.9, 10));
export const ARK_RING_GEO = new THREE.TorusGeometry(0.92, 0.11, 12, 42);
export const ARK_RING_INNER_GEO = new THREE.TorusGeometry(0.66, 0.075, 10, 32);
export const ARK_SPOKE_GEO = new THREE.BoxGeometry(1.84, 0.055, 0.08);
export const ARK_SHIELD_GEO = rotZtoFwd(new THREE.ConeGeometry(0.62, 0.38, 16));
export const ARK_DOME_GEO = new THREE.SphereGeometry(0.24, 14, 10);

// Corvette & Frigate (angular torchship hulls, armor strakes, railgun, bridge, torch drive)
export const CORVETTE_HULL_GEO = rotZtoFwd(new THREE.CylinderGeometry(0.16, 0.36, 1.85, 6));
export const CORVETTE_PROW_GEO = rotZtoFwd(new THREE.ConeGeometry(0.18, 0.56, 6));
export const CORVETTE_STRAKE_GEO = new THREE.BoxGeometry(0.16, 0.24, 1.15);
export const RAILGUN_BARREL_GEO = rotZtoFwd(new THREE.CylinderGeometry(0.032, 0.045, 0.92, 8));
export const FRIGATE_HULL_GEO = rotZtoFwd(new THREE.CylinderGeometry(0.26, 0.48, 2.45, 8));
export const FRIGATE_BRIDGE_GEO = new THREE.BoxGeometry(0.32, 0.42, 0.52);
export const FRIGATE_TURRET_GEO = new THREE.BoxGeometry(0.18, 0.14, 0.36);

// FTL Vessel (Alcubierre dual coaxial warp rings, titanium command needle, reactor core, aura)
export const FTL_NEEDLE_GEO = rotZtoFwd(new THREE.CylinderGeometry(0.14, 0.24, 2.85, 12));
export const FTL_PROW_GEO = rotZtoFwd(new THREE.ConeGeometry(0.15, 0.85, 12));
export const FTL_WARP_RING_GEO = new THREE.TorusGeometry(1.08, 0.13, 14, 48);
export const FTL_WARP_COIL_GEO = new THREE.TorusGeometry(0.95, 0.045, 10, 48);
export const FTL_PYLON_GEO = new THREE.BoxGeometry(0.09, 1.05, 0.22);
export const FTL_CORE_GEO = new THREE.SphereGeometry(0.3, 16, 12);
export const FTL_AURA_GEO = new THREE.SphereGeometry(1.38, 24, 18);

export const QUAD_ANGLES: readonly number[] = [0, Math.PI / 2, Math.PI, Math.PI * 1.5];
export const TRI_ANGLES: readonly number[] = [0, (Math.PI * 2) / 3, (Math.PI * 4) / 3];
export const HEX_ANGLES: readonly number[] = [0, 1, 2, 3, 4, 5].map((i) => (i * Math.PI) / 3);
