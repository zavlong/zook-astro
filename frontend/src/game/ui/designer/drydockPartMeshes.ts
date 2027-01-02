/**
 * Zook Astro: Early Space Age — Modular 3D Ship & Station Part Builders + Thumbnail Cache
 *
 * Builds distinct multi-part 3D assemblies for all 17 ship modules and all 6 station/aerostat
 * bays, plus a holographic blueprint ghost mode and a single-pass offscreen WebGL2 renderer
 * that caches 128×128 PNG data URLs for the left component palette (zero extra live contexts).
 */

import * as THREE from 'three';
import { SHIP_MODULES, STATION_BAYS } from '../../sim/designerCatalog';
import type { StationBayId } from '../../sim/types';
import { createDrydockMaterials, type DrydockMaterials } from './drydockMaterials';

function addMesh(
  parent: THREE.Object3D,
  geo: THREE.BufferGeometry,
  mat: THREE.Material,
  pos?: [number, number, number],
  rot?: [number, number, number],
  scale?: [number, number, number]
): THREE.Mesh {
  const m = new THREE.Mesh(geo, mat);
  if (pos) m.position.set(pos[0], pos[1], pos[2]);
  if (rot) m.rotation.set(rot[0], rot[1], rot[2]);
  if (scale) m.scale.set(scale[0], scale[1], scale[2]);
  parent.add(m);
  return m;
}

function applyGhostOverlay(root: THREE.Group, mats: DrydockMaterials): void {
  const wires: Array<{ parent: THREE.Object3D; geo: THREE.BufferGeometry; pos: THREE.Vector3; rot: THREE.Euler; scale: THREE.Vector3 }> = [];
  root.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      obj.material = mats.ghostMat;
      if (obj.parent) {
        wires.push({
          parent: obj.parent,
          geo: obj.geometry,
          pos: obj.position.clone(),
          rot: obj.rotation.clone(),
          scale: obj.scale.clone(),
        });
      }
    }
  });
  for (const w of wires) {
    const wm = new THREE.Mesh(w.geo, mats.ghostWireMat);
    wm.position.copy(w.pos);
    wm.rotation.copy(w.rot);
    wm.scale.copy(w.scale.clone().multiplyScalar(1.012));
    w.parent.add(wm);
  }
}

export function disposeGroupGeometries(root: THREE.Object3D): void {
  root.traverse((obj) => {
    if (obj instanceof THREE.Mesh || obj instanceof THREE.LineSegments) {
      obj.geometry.dispose();
    }
  });
}

/**
 * Builds one of the 17 ship module parts in local hardpoint space.
 * Propulsion points aft along `-Z`, power extends laterally along `±X`,
 * sensors/weapons mount dorsally along `+Y`, cargo mounts radially/ventrally.
 */
export function buildShipPartGroup(
  partId: string,
  mats: DrydockMaterials,
  opts?: { burn?: boolean; ghost?: boolean; tankPropellant?: string }
): THREE.Group {
  const g = new THREE.Group();
  const burn = Boolean(opts?.burn);
  const plumeLen = burn ? 1.85 : 0.01;

  switch (partId) {
    case 'hydrox_bell': {
      // Twin flared cryogenic Hydrolox bell nozzles + silver LH2 spherical manifold + frost collars
      addMesh(g, new THREE.CylinderGeometry(0.28, 0.32, 0.22, 14), mats.hullDarkMat, [0, 0, -0.11], [Math.PI / 2, 0, 0]);
      addMesh(g, new THREE.SphereGeometry(0.22, 14, 12), mats.cryoMat, [0, 0, -0.22]);
      for (const sx of [-0.15, 0.15]) {
        addMesh(g, new THREE.CylinderGeometry(0.085, 0.185, 0.42, 14), mats.hullMat, [sx, 0, -0.46], [Math.PI / 2, 0, 0]);
        addMesh(g, new THREE.TorusGeometry(0.18, 0.018, 8, 18), mats.cyanGlowMat, [sx, 0, -0.66]);
        if (burn && !opts?.ghost) {
          addMesh(g, new THREE.ConeGeometry(0.145, 0.72 * plumeLen, 12), mats.cyanGlowMat, [sx, 0, -0.68 - 0.35 * plumeLen], [-Math.PI / 2, 0, 0]);
        }
      }
      break;
    }
    case 'fusion_torch': {
      // Magnetic pinch fusion drive + glowing containment rings + 4 wing radiators
      addMesh(g, new THREE.CylinderGeometry(0.30, 0.34, 0.34, 16), mats.hullDarkMat, [0, 0, -0.17], [Math.PI / 2, 0, 0]);
      addMesh(g, new THREE.TorusGeometry(0.29, 0.045, 10, 26), mats.cyanGlowMat, [0, 0, -0.34]);
      addMesh(g, new THREE.TorusGeometry(0.24, 0.036, 10, 26), mats.amberGlowMat, [0, 0, -0.50]);
      addMesh(g, new THREE.CylinderGeometry(0.18, 0.32, 0.44, 16), mats.trussMat, [0, 0, -0.68], [Math.PI / 2, 0, 0]);
      for (let i = 0; i < 4; i++) {
        const a = (i * Math.PI) / 2 + Math.PI / 4;
        addMesh(g, new THREE.BoxGeometry(0.032, 0.30, 0.42), mats.radiatorMat, [Math.cos(a) * 0.32, Math.sin(a) * 0.32, -0.44], [0, 0, a + Math.PI / 2]);
      }
      if (burn && !opts?.ghost) {
        addMesh(g, new THREE.ConeGeometry(0.25, 1.05 * plumeLen, 16), mats.cyanGlowMat, [0, 0, -0.92 - 0.5 * plumeLen], [-Math.PI / 2, 0, 0]);
      }
      break;
    }
    case 'antimatter_torch': {
      // Superconducting violet-magenta Penning trap rings + twin magnetic coils + heavy radiators
      addMesh(g, new THREE.CylinderGeometry(0.30, 0.34, 0.38, 16), mats.hullDarkMat, [0, 0, -0.19], [Math.PI / 2, 0, 0]);
      for (const z of [-0.28, -0.44, -0.62]) {
        addMesh(g, new THREE.TorusGeometry(0.31, 0.038, 10, 26), mats.greenReactorMat, [0, 0, z]);
        addMesh(g, new THREE.TorusGeometry(0.24, 0.028, 10, 26), mats.accentGlowMat, [0, 0, z]);
      }
      addMesh(g, new THREE.CylinderGeometry(0.22, 0.38, 0.46, 16), mats.trussMat, [0, 0, -0.82], [Math.PI / 2, 0, 0]);
      for (let i = 0; i < 6; i++) {
        const a = (i * Math.PI) / 3;
        addMesh(g, new THREE.BoxGeometry(0.028, 0.34, 0.56), mats.radiatorMat, [Math.cos(a) * 0.36, Math.sin(a) * 0.36, -0.46], [0, 0, a + Math.PI / 2]);
      }
      if (burn && !opts?.ghost) {
        addMesh(g, new THREE.ConeGeometry(0.28, 1.35 * plumeLen, 16), mats.violetGlowMat, [0, 0, -1.06 - 0.65 * plumeLen], [-Math.PI / 2, 0, 0]);
        addMesh(g, new THREE.ConeGeometry(0.14, 0.95 * plumeLen, 12), mats.cyanGlowMat, [0, 0, -1.06 - 0.45 * plumeLen], [-Math.PI / 2, 0, 0]);
      }
      break;
    }
    case 'ftl_alcubierre': {
      // Decoupled Alcubierre FTL Warp Drive: twin concentric field rings + exotic-matter core + struts
      addMesh(g, new THREE.TorusGeometry(0.68, 0.068, 12, 36), mats.hullMat, [0, 0, -0.16]);
      addMesh(g, new THREE.TorusGeometry(0.68, 0.034, 10, 36), mats.cyanGlowMat, [0, 0, -0.10]);
      addMesh(g, new THREE.TorusGeometry(0.64, 0.062, 12, 36), mats.hullDarkMat, [0, 0, 0.16]);
      addMesh(g, new THREE.TorusGeometry(0.64, 0.032, 10, 36), mats.accentGlowMat, [0, 0, 0.10]);
      for (let i = 0; i < 4; i++) {
        const a = (i * Math.PI) / 2 + Math.PI / 4;
        addMesh(g, new THREE.BoxGeometry(0.065, 0.42, 0.08), mats.trussMat, [Math.cos(a) * 0.48, Math.sin(a) * 0.48, 0], [0, 0, a + Math.PI / 2]);
      }
      addMesh(g, new THREE.SphereGeometry(0.18, 14, 12), mats.cyanGlowMat, [0, 0, 0]);
      break;
    }
    case 'chem_bell': {
      // Tri-cluster flared Methalox bell nozzles + spherical manifold + turbopump dome
      addMesh(g, new THREE.CylinderGeometry(0.28, 0.34, 0.24, 14), mats.hullDarkMat, [0, 0, -0.12], [Math.PI / 2, 0, 0]);
      addMesh(g, new THREE.SphereGeometry(0.22, 12, 10), mats.goldFoilMat, [0, 0, -0.22]);
      const offsets: Array<[number, number]> = [
        [0, 0.17],
        [-0.16, -0.11],
        [0.16, -0.11],
      ];
      for (const [x, y] of offsets) {
        addMesh(g, new THREE.CylinderGeometry(0.08, 0.16, 0.36, 12), mats.trussMat, [x, y, -0.44], [Math.PI / 2, 0, 0]);
        addMesh(g, new THREE.TorusGeometry(0.15, 0.016, 8, 16), mats.hullMat, [x, y, -0.61]);
        if (burn && !opts?.ghost) {
          addMesh(g, new THREE.ConeGeometry(0.13, 0.62 * plumeLen, 10), mats.amberGlowMat, [x, y, -0.62 - 0.3 * plumeLen], [-Math.PI / 2, 0, 0]);
        }
      }
      break;
    }
    case 'ion_hall': {
      // Wide Xenon Hall plasma thruster ring + magnetic coil shroud + cyan glow torus
      addMesh(g, new THREE.CylinderGeometry(0.32, 0.34, 0.28, 18), mats.hullDarkMat, [0, 0, -0.14], [Math.PI / 2, 0, 0]);
      addMesh(g, new THREE.TorusGeometry(0.29, 0.055, 10, 28), mats.trussMat, [0, 0, -0.3]);
      addMesh(g, new THREE.TorusGeometry(0.21, 0.04, 10, 28), mats.cyanGlowMat, [0, 0, -0.34]);
      addMesh(g, new THREE.CylinderGeometry(0.08, 0.1, 0.22, 10), mats.hullMat, [0, 0, -0.32], [Math.PI / 2, 0, 0]);
      for (let i = 0; i < 4; i++) {
        const a = (i * Math.PI) / 2;
        addMesh(g, new THREE.BoxGeometry(0.05, 0.18, 0.26), mats.hullMat, [Math.cos(a) * 0.34, Math.sin(a) * 0.34, -0.18], [0, 0, a + Math.PI / 2]);
      }
      if (burn && !opts?.ghost) {
        addMesh(g, new THREE.ConeGeometry(0.22, 0.72 * plumeLen, 16), mats.cyanGlowMat, [0, 0, -0.36 - 0.34 * plumeLen], [-Math.PI / 2, 0, 0]);
      }
      break;
    }
    case 'ntr_core': {
      // Long cylindrical Nuclear Thermal core + green fission band + shadow shield + big nozzle
      addMesh(g, new THREE.CylinderGeometry(0.28, 0.3, 0.12, 14), mats.hullDarkMat, [0, 0, -0.06], [Math.PI / 2, 0, 0]);
      addMesh(g, new THREE.CylinderGeometry(0.21, 0.23, 0.54, 14), mats.hullMat, [0, 0, -0.36], [Math.PI / 2, 0, 0]);
      addMesh(g, new THREE.TorusGeometry(0.235, 0.028, 8, 22), mats.greenReactorMat, [0, 0, -0.26]);
      addMesh(g, new THREE.TorusGeometry(0.235, 0.028, 8, 22), mats.greenReactorMat, [0, 0, -0.46]);
      for (let i = 0; i < 4; i++) {
        const a = (i * Math.PI) / 2 + Math.PI / 4;
        addMesh(g, new THREE.BoxGeometry(0.03, 0.26, 0.34), mats.radiatorMat, [Math.cos(a) * 0.29, Math.sin(a) * 0.29, -0.36], [0, 0, a + Math.PI / 2]);
      }
      addMesh(g, new THREE.CylinderGeometry(0.14, 0.27, 0.38, 16), mats.trussMat, [0, 0, -0.78], [Math.PI / 2, 0, 0]);
      if (burn && !opts?.ghost) {
        addMesh(g, new THREE.ConeGeometry(0.24, 0.85 * plumeLen, 14), mats.amberGlowMat, [0, 0, -0.96 - 0.4 * plumeLen], [-Math.PI / 2, 0, 0]);
      }
      break;
    }
    case 'pv_wing': {
      // Paired deployable photovoltaic accordion wings with dark frames & gimbal yokes
      for (const side of [-1, 1] as const) {
        addMesh(g, new THREE.BoxGeometry(0.26, 0.05, 0.05), mats.trussMat, [side * 0.13, 0, 0]);
        addMesh(g, new THREE.BoxGeometry(0.92, 0.025, 0.42), mats.hullDarkMat, [side * 0.68, 0, 0]);
        addMesh(g, new THREE.BoxGeometry(0.86, 0.032, 0.36), mats.solarMat, [side * 0.68, 0, 0]);
        addMesh(g, new THREE.BoxGeometry(0.025, 0.036, 0.38), mats.trussMat, [side * 0.46, 0, 0]);
        addMesh(g, new THREE.BoxGeometry(0.025, 0.036, 0.38), mats.trussMat, [side * 0.68, 0, 0]);
        addMesh(g, new THREE.BoxGeometry(0.025, 0.036, 0.38), mats.trussMat, [side * 0.9, 0, 0]);
      }
      break;
    }
    case 'rtg_array': {
      // Paired angled finned plutonium RTG canisters on outrigger booms
      for (const side of [-1, 1] as const) {
        addMesh(g, new THREE.BoxGeometry(0.32, 0.04, 0.04), mats.trussMat, [side * 0.16, 0, 0]);
        const pod = new THREE.Group();
        pod.position.set(side * 0.42, 0, 0);
        pod.rotation.z = side * -0.45;
        addMesh(pod, new THREE.CylinderGeometry(0.095, 0.095, 0.54, 10), mats.rtgMat);
        for (let i = 0; i < 4; i++) {
          const a = (i * Math.PI) / 2;
          addMesh(pod, new THREE.BoxGeometry(0.28, 0.44, 0.022), mats.radiatorMat, [0, 0, 0], [0, a, 0]);
        }
        g.add(pod);
      }
      break;
    }
    case 'fission_bus': {
      // Compact fission reactor drum with glowing green core bands + orange radiator fins
      addMesh(g, new THREE.CylinderGeometry(0.18, 0.18, 0.58, 12), mats.hullDarkMat, [0, 0, 0], [Math.PI / 2, 0, 0]);
      addMesh(g, new THREE.TorusGeometry(0.195, 0.024, 8, 18), mats.greenReactorMat, [0, 0, 0.14]);
      addMesh(g, new THREE.TorusGeometry(0.195, 0.024, 8, 18), mats.greenReactorMat, [0, 0, -0.14]);
      for (const side of [-1, 1] as const) {
        addMesh(g, new THREE.BoxGeometry(0.76, 0.024, 0.44), mats.radiatorMat, [side * 0.52, 0, 0]);
        addMesh(g, new THREE.BoxGeometry(0.78, 0.04, 0.03), mats.trussMat, [side * 0.52, 0, 0]);
      }
      break;
    }
    case 'payload_pod': {
      // Open truss cargo rack packed with gold-foil payload crates
      addMesh(g, new THREE.BoxGeometry(0.74, 0.24, 0.56), mats.trussMat, [0, -0.04, 0]);
      addMesh(g, new THREE.BoxGeometry(0.28, 0.22, 0.42), mats.goldFoilMat, [-0.18, 0.06, 0]);
      addMesh(g, new THREE.BoxGeometry(0.28, 0.22, 0.42), mats.hullMat, [0.18, 0.06, 0]);
      break;
    }
    case 'colony_berths': {
      // Twin pressurized cylindrical residential berth drums joined by an armored cross-tunnel
      addMesh(g, new THREE.CylinderGeometry(0.10, 0.10, 0.62, 12), mats.hullDarkMat, [0, 0, 0], [0, 0, Math.PI / 2]);
      addMesh(g, new THREE.BoxGeometry(0.74, 0.055, 0.20), mats.trussMat, [0, -0.15, 0.16]);
      addMesh(g, new THREE.BoxGeometry(0.74, 0.055, 0.20), mats.trussMat, [0, -0.15, -0.16]);
      // Ventral gold-foil thermal MLI shield plate
      addMesh(g, new THREE.BoxGeometry(0.68, 0.032, 0.58), mats.goldFoilMat, [0, -0.20, 0]);
      for (const side of [-1, 1] as const) {
        const bx = side * 0.30;
        // Main pressurized berth drum + hemispherical pressure endcaps
        addMesh(g, new THREE.CylinderGeometry(0.17, 0.17, 0.68, 16), mats.hullMat, [bx, 0, 0], [Math.PI / 2, 0, 0]);
        addMesh(g, new THREE.SphereGeometry(0.17, 14, 10), mats.hullMat, [bx, 0, 0.34]);
        addMesh(g, new THREE.SphereGeometry(0.17, 14, 10), mats.hullMat, [bx, 0, -0.34]);
        // Structural docking collars & accent ribs
        addMesh(g, new THREE.TorusGeometry(0.176, 0.022, 8, 20), mats.hullDarkMat, [bx, 0, 0.24]);
        addMesh(g, new THREE.TorusGeometry(0.176, 0.022, 8, 20), mats.hullDarkMat, [bx, 0, -0.24]);
        addMesh(g, new THREE.TorusGeometry(0.174, 0.016, 8, 20), mats.accentMat, [bx, 0, 0]);
        // Warm-amber residential cabin viewport strips
        addMesh(g, new THREE.BoxGeometry(0.03, 0.055, 0.14), mats.amberGlowMat, [bx + side * 0.162, 0.04, 0.12]);
        addMesh(g, new THREE.BoxGeometry(0.03, 0.055, 0.14), mats.amberGlowMat, [bx + side * 0.162, 0.04, -0.12]);
        // Dorsal airlock hatch dome
        addMesh(g, new THREE.CylinderGeometry(0.055, 0.068, 0.06, 10), mats.hullDarkMat, [bx, 0.18, 0]);
      }
      break;
    }
    case 'hab_ring': {
      // Large pressurized centrifuge habitation ring with 4 radial spokes & viewport collar
      addMesh(g, new THREE.TorusGeometry(0.72, 0.095, 12, 34), mats.hullMat);
      addMesh(g, new THREE.TorusGeometry(0.72, 0.035, 8, 34), mats.accentGlowMat, [0, 0, 0.08]);
      addMesh(g, new THREE.CylinderGeometry(0.19, 0.19, 0.26, 12), mats.hullDarkMat, [0, 0, 0], [Math.PI / 2, 0, 0]);
      for (let i = 0; i < 4; i++) {
        addMesh(g, new THREE.BoxGeometry(1.42, 0.055, 0.065), mats.trussMat, [0, 0, 0], [0, 0, (i * Math.PI) / 4]);
      }
      break;
    }
    case 'cryo_bay': {
      // Paired insulated cryogenic cargo capsules + manifold rings
      for (const side of [-1, 1] as const) {
        addMesh(g, new THREE.CylinderGeometry(0.15, 0.15, 0.62, 14), mats.cryoMat, [side * 0.36, 0, 0], [Math.PI / 2, 0, 0]);
        addMesh(g, new THREE.SphereGeometry(0.15, 12, 10), mats.cryoMat, [side * 0.36, 0, 0.31]);
        addMesh(g, new THREE.SphereGeometry(0.15, 12, 10), mats.cryoMat, [side * 0.36, 0, -0.31]);
        addMesh(g, new THREE.TorusGeometry(0.16, 0.018, 8, 16), mats.accentMat, [side * 0.36, 0, 0.14]);
        addMesh(g, new THREE.TorusGeometry(0.16, 0.018, 8, 16), mats.accentMat, [side * 0.36, 0, -0.14]);
        addMesh(g, new THREE.BoxGeometry(0.32, 0.05, 0.08), mats.trussMat, [side * 0.18, 0, 0]);
      }
      break;
    }
    case 'arcology_cryo_pod': {
      // Heavy cryo-spine + 4 radial frosted stasis capsules + dorsal emerald biosphere dome + gold baffles
      addMesh(g, new THREE.CylinderGeometry(0.16, 0.16, 0.86, 16), mats.hullDarkMat, [0, 0, 0], [Math.PI / 2, 0, 0]);
      addMesh(g, new THREE.TorusGeometry(0.19, 0.028, 8, 22), mats.trussMat, [0, 0, 0.40]);
      addMesh(g, new THREE.TorusGeometry(0.19, 0.028, 8, 22), mats.trussMat, [0, 0, -0.40]);
      addMesh(g, new THREE.TorusGeometry(0.175, 0.020, 8, 22), mats.cyanGlowMat, [0, 0, 0.18]);
      addMesh(g, new THREE.TorusGeometry(0.175, 0.020, 8, 22), mats.cyanGlowMat, [0, 0, -0.18]);

      // 4 radial frosted cryo-sleeper stasis capsules in an X-cluster
      for (let i = 0; i < 4; i++) {
        const ang = (i * Math.PI) / 2 + Math.PI / 4;
        const cx = Math.cos(ang) * 0.34;
        const cy = Math.sin(ang) * 0.34;
        addMesh(g, new THREE.BoxGeometry(0.28, 0.045, 0.09), mats.trussMat, [cx * 0.52, cy * 0.52, 0.16], [0, 0, ang]);
        addMesh(g, new THREE.BoxGeometry(0.28, 0.045, 0.09), mats.trussMat, [cx * 0.52, cy * 0.52, -0.16], [0, 0, ang]);
        addMesh(g, new THREE.CylinderGeometry(0.125, 0.125, 0.64, 14), mats.cryoMat, [cx, cy, 0], [Math.PI / 2, 0, 0]);
        addMesh(g, new THREE.SphereGeometry(0.125, 12, 10), mats.cryoMat, [cx, cy, 0.32]);
        addMesh(g, new THREE.SphereGeometry(0.125, 12, 10), mats.cryoMat, [cx, cy, -0.32]);
        addMesh(g, new THREE.TorusGeometry(0.132, 0.016, 8, 16), mats.accentMat, [cx, cy, 0.14]);
        addMesh(g, new THREE.TorusGeometry(0.132, 0.016, 8, 16), mats.accentMat, [cx, cy, -0.14]);
        addMesh(g, new THREE.TorusGeometry(0.130, 0.014, 8, 16), mats.cyanGlowMat, [cx, cy, 0]);
      }

      // Prominent dorsal emerald biosphere / greenhouse dome (represents carried arcology prefabs)
      addMesh(g, new THREE.CylinderGeometry(0.21, 0.24, 0.10, 16), mats.hullMat, [0, 0.22, 0]);
      addMesh(g, new THREE.SphereGeometry(0.185, 16, 12, 0, Math.PI * 2, 0, Math.PI / 2), mats.greenBioMat, [0, 0.26, 0]);
      addMesh(g, new THREE.SphereGeometry(0.22, 18, 12, 0, Math.PI * 2, 0, Math.PI / 2), mats.biodomeMat, [0, 0.26, 0]);
      addMesh(g, new THREE.TorusGeometry(0.22, 0.018, 8, 22), mats.hullMat, [0, 0.26, 0], [Math.PI / 2, 0, 0]);

      // Paired gold-foil thermal baffle fins
      for (const side of [-1, 1] as const) {
        addMesh(g, new THREE.BoxGeometry(0.20, 0.032, 0.05), mats.trussMat, [side * 0.44, 0, 0]);
        addMesh(g, new THREE.BoxGeometry(0.024, 0.26, 0.44), mats.goldFoilMat, [side * 0.56, 0, 0]);
      }
      break;
    }
    case 'optical_mast': {
      // Articulated cylindrical optical telescope mast with glowing cyan lens head
      addMesh(g, new THREE.CylinderGeometry(0.06, 0.09, 0.12, 10), mats.hullDarkMat, [0, 0.06, 0]);
      addMesh(g, new THREE.CylinderGeometry(0.032, 0.04, 0.36, 8), mats.trussMat, [0, 0.28, 0]);
      addMesh(g, new THREE.CylinderGeometry(0.11, 0.11, 0.2, 14), mats.hullMat, [0, 0.48, 0.02], [Math.PI / 2, 0, 0]);
      addMesh(g, new THREE.SphereGeometry(0.075, 12, 10), mats.cyanGlowMat, [0, 0.48, 0.11]);
      break;
    }
    case 'lidar_suite': {
      // Steerable parabolic SAR/LIDAR dish on yoke + dual laser emitter barrels
      addMesh(g, new THREE.BoxGeometry(0.18, 0.18, 0.12), mats.hullDarkMat, [0, 0.09, 0]);
      addMesh(g, new THREE.CylinderGeometry(0.035, 0.045, 0.26, 8), mats.trussMat, [0, 0.24, 0]);
      addMesh(g, new THREE.ConeGeometry(0.26, 0.12, 20, 1, true), mats.hullMat, [0, 0.38, 0.04], [-Math.PI / 2, 0, 0]);
      addMesh(g, new THREE.SphereGeometry(0.05, 10, 8), mats.cyanGlowMat, [0, 0.38, 0.1]);
      addMesh(g, new THREE.CylinderGeometry(0.02, 0.02, 0.26, 8), mats.goldFoilMat, [-0.14, 0.26, 0.08], [Math.PI / 2, 0, 0]);
      addMesh(g, new THREE.CylinderGeometry(0.02, 0.02, 0.26, 8), mats.goldFoilMat, [0.14, 0.26, 0.08], [Math.PI / 2, 0, 0]);
      break;
    }
    case 'deep_relay': {
      // Tall cross-braced high-gain deep-space dish mast + gold feed horn
      addMesh(g, new THREE.CylinderGeometry(0.03, 0.05, 0.58, 8), mats.trussMat, [0, 0.29, 0]);
      addMesh(g, new THREE.ConeGeometry(0.38, 0.16, 26, 1, true), mats.hullMat, [0, 0.58, 0.06], [-Math.PI / 2, 0, 0]);
      addMesh(g, new THREE.TorusGeometry(0.38, 0.018, 8, 26), mats.accentMat, [0, 0.58, 0.06]);
      addMesh(g, new THREE.ConeGeometry(0.06, 0.14, 10), mats.goldFoilMat, [0, 0.58, 0.18], [-Math.PI / 2, 0, 0]);
      addMesh(g, new THREE.BoxGeometry(0.46, 0.025, 0.025), mats.trussMat, [0, 0.26, 0]);
      break;
    }
    case 'whipple_plate': {
      // Layered spaced Whipple micrometeoroid shield plates with stand-off struts
      for (const side of [-1, 1] as const) {
        addMesh(g, new THREE.BoxGeometry(0.04, 0.3, 0.52), mats.hullMat, [side * 0.24, 0.08, 0], [0, side * -0.22, 0]);
        addMesh(g, new THREE.BoxGeometry(0.035, 0.24, 0.44), mats.hullDarkMat, [side * 0.32, 0.08, 0], [0, side * -0.22, 0]);
        addMesh(g, new THREE.BoxGeometry(0.14, 0.035, 0.035), mats.trussMat, [side * 0.18, 0.14, 0.12]);
        addMesh(g, new THREE.BoxGeometry(0.14, 0.035, 0.035), mats.trussMat, [side * 0.18, 0.02, -0.12]);
      }
      break;
    }
    case 'ciws_turret': {
      // Armored dual-barrel rotary railgun CIWS turret with drum magazine
      addMesh(g, new THREE.CylinderGeometry(0.16, 0.19, 0.14, 10), mats.hullDarkMat, [0, 0.07, 0]);
      addMesh(g, new THREE.BoxGeometry(0.24, 0.16, 0.24), mats.hullMat, [0, 0.18, -0.02]);
      addMesh(g, new THREE.CylinderGeometry(0.026, 0.032, 0.54, 8), mats.trussMat, [-0.055, 0.19, 0.26], [Math.PI / 2, 0, 0]);
      addMesh(g, new THREE.CylinderGeometry(0.026, 0.032, 0.54, 8), mats.trussMat, [0.055, 0.19, 0.26], [Math.PI / 2, 0, 0]);
      addMesh(g, new THREE.CylinderGeometry(0.06, 0.06, 0.12, 10), mats.goldFoilMat, [0.14, 0.16, -0.02], [0, 0, Math.PI / 2]);
      break;
    }
    case 'torpedo_rack': {
      // Paired armored VLS kinetic missile pods with glowing amber warhead tips
      for (const side of [-1, 1] as const) {
        addMesh(g, new THREE.BoxGeometry(0.22, 0.2, 0.52), mats.hullDarkMat, [side * 0.26, 0.14, 0]);
        addMesh(g, new THREE.BoxGeometry(0.18, 0.04, 0.44), mats.accentMat, [side * 0.26, 0.25, 0]);
        for (const [ox, oy] of [[-0.05, 0.18], [0.05, 0.18], [-0.05, 0.1], [0.05, 0.1]]) {
          addMesh(g, new THREE.SphereGeometry(0.03, 8, 8), mats.amberGlowMat, [side * 0.26 + ox, oy, 0.27]);
        }
      }
      break;
    }
    case 'truss_extender': {
      // Open 4-rail structural spaceframe truss girder extending along +X with end docking collars
      const len = 0.72;
      const half = 0.11;
      for (const [oy, oz] of [[-half, -half], [half, -half], [-half, half], [half, half]]) {
        addMesh(g, new THREE.BoxGeometry(len, 0.036, 0.036), mats.trussMat, [len / 2, oy, oz]);
      }
      for (const x of [0.12, 0.36, 0.6]) {
        addMesh(g, new THREE.BoxGeometry(0.032, half * 2 + 0.04, 0.032), mats.hullDarkMat, [x, 0, half]);
        addMesh(g, new THREE.BoxGeometry(0.032, half * 2 + 0.04, 0.032), mats.hullDarkMat, [x, 0, -half]);
        addMesh(g, new THREE.BoxGeometry(0.032, 0.032, half * 2 + 0.04), mats.hullDarkMat, [x, half, 0]);
        addMesh(g, new THREE.BoxGeometry(0.032, 0.032, half * 2 + 0.04), mats.hullDarkMat, [x, -half, 0]);
      }
      addMesh(g, new THREE.TorusGeometry(0.17, 0.024, 8, 18), mats.hullMat, [0.02, 0, 0], [0, Math.PI / 2, 0]);
      addMesh(g, new THREE.TorusGeometry(0.17, 0.024, 8, 18), mats.accentMat, [len, 0, 0], [0, Math.PI / 2, 0]);
      break;
    }
    case 'prop_tank_module': {
      // Insulated pressurized cryo/propellant tank pod with color-coded propellant bands & manifold
      const bandMat = mats.propTankMats[opts?.tankPropellant ?? 'gas'] ?? mats.accentMat;
      addMesh(g, new THREE.BoxGeometry(0.24, 0.06, 0.08), mats.trussMat, [0.12, 0, 0]);
      addMesh(g, new THREE.CylinderGeometry(0.17, 0.17, 0.62, 16), mats.cryoMat, [0.24, 0, 0], [Math.PI / 2, 0, 0]);
      addMesh(g, new THREE.SphereGeometry(0.17, 14, 12), mats.cryoMat, [0.24, 0, 0.31]);
      addMesh(g, new THREE.SphereGeometry(0.17, 14, 12), mats.cryoMat, [0.24, 0, -0.31]);
      addMesh(g, new THREE.TorusGeometry(0.178, 0.024, 8, 22), bandMat, [0.24, 0, 0.15]);
      addMesh(g, new THREE.TorusGeometry(0.178, 0.024, 8, 22), bandMat, [0.24, 0, -0.15]);
      addMesh(g, new THREE.TorusGeometry(0.176, 0.018, 8, 22), mats.hullDarkMat, [0.24, 0, 0]);
      addMesh(g, new THREE.CylinderGeometry(0.03, 0.03, 0.72, 8), mats.hullDarkMat, [0.09, 0.09, 0], [Math.PI / 2, 0, 0]);
      break;
    }
    case 'radiator_fin': {
      // Central thermal manifold boom + dual louvered heat-rejection wings + edge stiffeners
      addMesh(g, new THREE.BoxGeometry(0.86, 0.06, 0.06), mats.hullDarkMat, [0.43, 0, 0]);
      addMesh(g, new THREE.BoxGeometry(0.76, 0.022, 0.38), mats.radiatorMat, [0.48, 0, 0.22]);
      addMesh(g, new THREE.BoxGeometry(0.76, 0.022, 0.38), mats.radiatorMat, [0.48, 0, -0.22]);
      addMesh(g, new THREE.BoxGeometry(0.78, 0.034, 0.03), mats.trussMat, [0.48, 0, 0.42]);
      addMesh(g, new THREE.BoxGeometry(0.78, 0.034, 0.03), mats.trussMat, [0.48, 0, -0.42]);
      addMesh(g, new THREE.TorusGeometry(0.11, 0.02, 8, 16), mats.hullMat, [0.02, 0, 0], [0, Math.PI / 2, 0]);
      addMesh(g, new THREE.BoxGeometry(0.03, 0.038, 0.84), mats.hullDarkMat, [0.85, 0, 0]);
      break;
    }
    default: {
      addMesh(g, new THREE.BoxGeometry(0.28, 0.28, 0.28), mats.hullMat);
    }
  }

  if (opts?.ghost) applyGhostOverlay(g, mats);
  return g;
}

/**
 * Builds one of the 6 modular station/aerostat bay assemblies extending outward along `+X`
 * from its docking collar at `(0, 0, 0)`.
 */
export function buildStationBayGroup(
  bayId: StationBayId,
  mats: DrydockMaterials,
  opts?: { active?: boolean; ghost?: boolean }
): THREE.Group {
  const g = new THREE.Group();
  const collar = new THREE.CylinderGeometry(0.24, 0.26, 0.18, 12);
  addMesh(g, collar, mats.hullDarkMat, [0.09, 0, 0], [0, 0, Math.PI / 2]);

  switch (bayId) {
    case 'propellant_depot': {
      // Truss cage holding 4 large cryo-spheres + axial collar
      addMesh(g, new THREE.BoxGeometry(0.92, 0.56, 0.56), mats.trussMat, [0.64, 0, 0], undefined, [1, 0.12, 0.12]);
      for (const [x, y, z] of [
        [0.44, 0.24, 0.22],
        [0.44, -0.24, -0.22],
        [0.86, 0.24, -0.22],
        [0.86, -0.24, 0.22],
      ]) {
        addMesh(g, new THREE.SphereGeometry(0.22, 14, 12), mats.cryoMat, [x, y, z]);
        addMesh(g, new THREE.TorusGeometry(0.225, 0.016, 8, 18), mats.accentMat, [x, y, z], [Math.PI / 2, 0, 0]);
      }
      break;
    }
    case 'solar_radiator': {
      // Long rotating truss boom + wide twin photovoltaic wings + glowing orange radiator vanes
      addMesh(g, new THREE.BoxGeometry(1.38, 0.08, 0.08), mats.trussMat, [0.82, 0, 0]);
      for (const zSide of [-1, 1] as const) {
        addMesh(g, new THREE.BoxGeometry(1.06, 0.028, 0.42), mats.solarMat, [0.92, 0, zSide * 0.34]);
        addMesh(g, new THREE.BoxGeometry(1.1, 0.02, 0.45), mats.hullDarkMat, [0.92, -0.008, zSide * 0.34]);
      }
      addMesh(g, new THREE.BoxGeometry(0.56, 0.46, 0.025), mats.radiatorMat, [0.56, 0, 0]);
      break;
    }
    case 'orbital_shipyard': {
      // Open box-truss zero-g drydock gantry bay with crane arms & amber work beacons
      addMesh(g, new THREE.BoxGeometry(1.18, 0.08, 0.08), mats.hullDarkMat, [0.76, 0.36, 0.34]);
      addMesh(g, new THREE.BoxGeometry(1.18, 0.08, 0.08), mats.hullDarkMat, [0.76, 0.36, -0.34]);
      addMesh(g, new THREE.BoxGeometry(1.18, 0.08, 0.08), mats.hullDarkMat, [0.76, -0.36, 0.34]);
      addMesh(g, new THREE.BoxGeometry(1.18, 0.08, 0.08), mats.hullDarkMat, [0.76, -0.36, -0.34]);
      for (const x of [0.35, 0.85, 1.32]) {
        addMesh(g, new THREE.BoxGeometry(0.06, 0.72, 0.06), mats.trussMat, [x, 0, 0.34]);
        addMesh(g, new THREE.BoxGeometry(0.06, 0.72, 0.06), mats.trussMat, [x, 0, -0.34]);
        addMesh(g, new THREE.BoxGeometry(0.06, 0.06, 0.68), mats.trussMat, [x, 0.36, 0]);
        addMesh(g, new THREE.BoxGeometry(0.06, 0.06, 0.68), mats.trussMat, [x, -0.36, 0]);
      }
      addMesh(g, new THREE.SphereGeometry(0.06, 8, 8), mats.amberGlowMat, [1.34, 0.4, 0.34]);
      addMesh(g, new THREE.SphereGeometry(0.06, 8, 8), mats.amberGlowMat, [1.34, -0.4, -0.34]);
      if (opts?.active && !opts?.ghost) {
        addMesh(g, new THREE.BoxGeometry(0.45, 0.14, 0.18), mats.accentGlowMat, [0.85, 0, 0]);
      }
      break;
    }
    case 'sensor_relay': {
      // Multi-dish deep-space telemetry boom + primary parabolic dish + phased array
      addMesh(g, new THREE.BoxGeometry(1.12, 0.08, 0.08), mats.trussMat, [0.68, 0, 0]);
      addMesh(g, new THREE.ConeGeometry(0.46, 0.18, 24, 1, true), mats.hullMat, [1.18, 0.18, 0], [0, 0, -Math.PI / 2]);
      addMesh(g, new THREE.ConeGeometry(0.08, 0.18, 10), mats.goldFoilMat, [1.28, 0.18, 0], [0, 0, -Math.PI / 2]);
      addMesh(g, new THREE.SphereGeometry(0.06, 10, 8), mats.cyanGlowMat, [1.36, 0.18, 0]);
      addMesh(g, new THREE.BoxGeometry(0.04, 0.56, 0.32), mats.solarMat, [0.66, -0.24, 0]);
      break;
    }
    case 'gas_scoop': {
      // Flared electromagnetic intake funnel with glowing cyan magnetic containment rings
      addMesh(g, new THREE.CylinderGeometry(0.2, 0.24, 0.36, 14), mats.hullDarkMat, [0.34, 0, 0], [0, 0, Math.PI / 2]);
      addMesh(g, new THREE.CylinderGeometry(0.52, 0.22, 0.68, 20, 1, true), mats.hullMat, [0.84, 0, 0], [0, 0, -Math.PI / 2]);
      for (const [x, r] of [[0.64, 0.33], [0.88, 0.44], [1.12, 0.54]] as const) {
        addMesh(g, new THREE.TorusGeometry(r, 0.026, 10, 28), mats.cyanGlowMat, [x, 0, 0], [0, Math.PI / 2, 0]);
      }
      break;
    }
    case 'hydroponics': {
      // Translucent emerald greenhouse biodome cylinder with structural ribs & foliage core
      addMesh(g, new THREE.CylinderGeometry(0.32, 0.32, 0.88, 18), mats.greenBioMat, [0.64, 0, 0], [0, 0, Math.PI / 2]);
      addMesh(g, new THREE.SphereGeometry(0.32, 16, 12), mats.greenBioMat, [1.08, 0, 0]);
      for (const x of [0.36, 0.64, 0.92]) {
        addMesh(g, new THREE.TorusGeometry(0.33, 0.024, 8, 24), mats.hullMat, [x, 0, 0], [0, Math.PI / 2, 0]);
      }
      break;
    }
    case 'habitation_ring': {
      // Pressurized cylindrical residential node + mini-centrifuge torus collar + warm cabin viewports
      addMesh(g, new THREE.CylinderGeometry(0.28, 0.28, 0.82, 16), mats.hullMat, [0.58, 0, 0], [0, 0, Math.PI / 2]);
      addMesh(g, new THREE.TorusGeometry(0.54, 0.12, 12, 32), mats.hullMat, [0.66, 0, 0], [0, Math.PI / 2, 0]);
      addMesh(g, new THREE.TorusGeometry(0.54, 0.045, 8, 32), mats.amberGlowMat, [0.66, 0, 0], [0, Math.PI / 2, 0]);
      addMesh(g, new THREE.BoxGeometry(0.14, 1.02, 0.06), mats.trussMat, [0.66, 0, 0]);
      addMesh(g, new THREE.BoxGeometry(0.14, 0.06, 1.02), mats.trussMat, [0.66, 0, 0]);
      addMesh(g, new THREE.SphereGeometry(0.26, 14, 10), mats.hullDarkMat, [1.02, 0, 0]);
      addMesh(g, new THREE.TorusGeometry(0.29, 0.024, 8, 22), mats.accentMat, [0.28, 0, 0], [0, Math.PI / 2, 0]);
      break;
    }
    case 'research_biodome': {
      // Pressurized lab deck + geodesic translucent glass dome over lush emerald botanical interior
      addMesh(g, new THREE.CylinderGeometry(0.46, 0.48, 0.26, 16), mats.hullMat, [0.76, -0.06, 0]);
      addMesh(g, new THREE.BoxGeometry(0.48, 0.16, 0.26), mats.hullDarkMat, [0.34, -0.04, 0]);
      addMesh(g, new THREE.SphereGeometry(0.36, 16, 12, 0, Math.PI * 2, 0, Math.PI / 2), mats.greenBioMat, [0.76, 0.06, 0]);
      addMesh(g, new THREE.SphereGeometry(0.44, 18, 12, 0, Math.PI * 2, 0, Math.PI / 2), mats.biodomeMat, [0.76, 0.06, 0]);
      addMesh(g, new THREE.TorusGeometry(0.45, 0.026, 8, 26), mats.accentMat, [0.76, 0.06, 0], [Math.PI / 2, 0, 0]);
      addMesh(g, new THREE.CylinderGeometry(0.025, 0.04, 0.46, 8), mats.trussMat, [0.76, 0.56, 0]);
      addMesh(g, new THREE.SphereGeometry(0.055, 8, 8), mats.cyanGlowMat, [0.76, 0.8, 0]);
      break;
    }
  }

  if (opts?.ghost) applyGhostOverlay(g, mats);
  return g;
}

let cachedThumbnails: Record<string, string> | null = null;

/**
 * Lazily renders all 23 3D part thumbnails (17 ship modules + 6 station bays) once using
 * a single temporary offscreen WebGL2 renderer, caches PNG data URLs, and immediately
 * frees the WebGL context.
 */
export function getCachedPartThumbnails(): Record<string, string> {
  if (cachedThumbnails) return cachedThumbnails;
  const out: Record<string, string> = {};
  if (typeof document === 'undefined') {
    cachedThumbnails = out;
    return out;
  }

  let renderer: THREE.WebGLRenderer | null = null;
  const mats = createDrydockMaterials('#38bdf8');
  try {
    const size = 128;
    renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: true,
      preserveDrawingBuffer: true,
      powerPreference: 'low-power',
    });
    renderer.setSize(size, size, false);
    renderer.setClearColor(0x0b1424, 0);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(34, 1, 0.1, 20);
    scene.add(new THREE.AmbientLight(0xdbeafe, 0.78));
    const key = new THREE.DirectionalLight(0xf8fafc, 1.85);
    key.position.set(3.2, 4.0, 3.8);
    scene.add(key);
    const rim = new THREE.DirectionalLight(0x38bdf8, 0.85);
    rim.position.set(-3.0, -1.5, -2.5);
    scene.add(rim);

    const renderGroup = (grp: THREE.Group, keyName: string) => {
      scene.add(grp);
      const box = new THREE.Box3().setFromObject(grp);
      const center = new THREE.Vector3();
      const dim = new THREE.Vector3();
      box.getCenter(center);
      box.getSize(dim);
      grp.position.sub(center);
      const maxDim = Math.max(0.4, dim.x, dim.y, dim.z);
      const dist = maxDim * 2.15;
      camera.position.set(dist * 0.78, dist * 0.48, dist * 0.88);
      camera.lookAt(0, 0, 0);
      renderer!.render(scene, camera);
      out[keyName] = renderer!.domElement.toDataURL('image/png');
      scene.remove(grp);
      disposeGroupGeometries(grp);
    };

    for (const mod of SHIP_MODULES) {
      const grp = buildShipPartGroup(mod.id, mats, { burn: false });
      renderGroup(grp, mod.id);
    }
    for (const bay of STATION_BAYS) {
      const grp = buildStationBayGroup(bay.id, mats, { active: false });
      renderGroup(grp, `bay:${bay.id}`);
    }
  } catch {
    // Graceful fallback if headless WebGL is unavailable
  } finally {
    mats.disposeAll();
    if (renderer) {
      renderer.dispose();
      renderer.forceContextLoss();
    }
  }

  cachedThumbnails = out;
  return out;
}
