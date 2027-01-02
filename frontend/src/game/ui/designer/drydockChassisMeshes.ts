/**
 * Zook Astro: Early Space Age — Modular 3D Ship & Station Core Spaceframes & Hardpoints
 *
 * Defines distinct core spaceframes for all 8 ship classes + Orbital Station / Aerostat
 * chassis with exposed docking collars matching every draggable snap hardpoint.
 */

import * as THREE from 'three';
import type { ShipClassId, StationChassis } from '../../sim/types';
import type { DrydockMaterials } from './drydockMaterials';

export interface HardpointSpec {
  id: string;
  label: string;
  position: [number, number, number];
  rotation: [number, number, number];
  attachDir: [number, number, number];
  ringRadius: number;
}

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

function addTrussSpine(parent: THREE.Object3D, length: number, r: number, mats: DrydockMaterials, zCenter = 0) {
  const segs = Math.max(2, Math.round(length / 0.52));
  const dx = r * 0.72;
  for (const [ox, oy] of [[-dx, -dx], [dx, -dx], [-dx, dx], [dx, dx]]) {
    addMesh(parent, new THREE.BoxGeometry(0.045, 0.045, length), mats.trussMat, [ox, oy, zCenter]);
  }
  for (let i = 0; i <= segs; i++) {
    const z = zCenter - length / 2 + (i / segs) * length;
    addMesh(parent, new THREE.BoxGeometry(dx * 2 + 0.04, 0.035, 0.035), mats.hullDarkMat, [0, dx, z]);
    addMesh(parent, new THREE.BoxGeometry(dx * 2 + 0.04, 0.035, 0.035), mats.hullDarkMat, [0, -dx, z]);
    addMesh(parent, new THREE.BoxGeometry(0.035, dx * 2 + 0.04, 0.035), mats.hullDarkMat, [dx, 0, z]);
    addMesh(parent, new THREE.BoxGeometry(0.035, dx * 2 + 0.04, 0.035), mats.hullDarkMat, [-dx, 0, z]);
  }
}

const RADIAL_HP_BY_HULL: Record<ShipClassId, [HardpointSpec, HardpointSpec]> = {
  probe: [
    { id: 'radial_port', label: 'Radial Mid', position: [0.48, 0, 0.02], rotation: [0, 0, 0], attachDir: [1, 0, 0], ringRadius: 0.24 },
    { id: 'radial_aft', label: 'Radial Aft', position: [0.48, 0, -0.22], rotation: [0, 0, 0], attachDir: [1, 0, 0], ringRadius: 0.24 },
  ],
  lander: [
    { id: 'radial_port', label: 'Radial Mid', position: [0.66, 0, 0.1], rotation: [0, 0, 0], attachDir: [1, 0, 0], ringRadius: 0.28 },
    { id: 'radial_aft', label: 'Radial Aft', position: [0.66, 0, -0.35], rotation: [0, 0, 0], attachDir: [1, 0, 0], ringRadius: 0.28 },
  ],
  shuttle: [
    { id: 'radial_port', label: 'Radial Mid', position: [0.68, 0, 0.12], rotation: [0, 0, 0], attachDir: [1, 0, 0], ringRadius: 0.3 },
    { id: 'radial_aft', label: 'Radial Aft', position: [0.68, 0, -0.68], rotation: [0, 0, 0], attachDir: [1, 0, 0], ringRadius: 0.3 },
  ],
  corvette: [
    { id: 'radial_port', label: 'Radial Mid', position: [0.72, 0, 0.22], rotation: [0, 0, 0], attachDir: [1, 0, 0], ringRadius: 0.3 },
    { id: 'radial_aft', label: 'Radial Aft', position: [0.72, 0, -0.78], rotation: [0, 0, 0], attachDir: [1, 0, 0], ringRadius: 0.3 },
  ],
  freighter: [
    { id: 'radial_port', label: 'Radial Mid', position: [0.88, 0, 0.35], rotation: [0, 0, 0], attachDir: [1, 0, 0], ringRadius: 0.34 },
    { id: 'radial_aft', label: 'Radial Aft', position: [0.88, 0, -1.05], rotation: [0, 0, 0], attachDir: [1, 0, 0], ringRadius: 0.34 },
  ],
  frigate: [
    { id: 'radial_port', label: 'Radial Mid', position: [0.86, 0, 0.35], rotation: [0, 0, 0], attachDir: [1, 0, 0], ringRadius: 0.34 },
    { id: 'radial_aft', label: 'Radial Aft', position: [0.86, 0, -1.12], rotation: [0, 0, 0], attachDir: [1, 0, 0], ringRadius: 0.34 },
  ],
  colony_ark: [
    { id: 'radial_port', label: 'Radial Mid', position: [1.15, 0, 0.45], rotation: [0, 0, 0], attachDir: [1, 0, 0], ringRadius: 0.36 },
    { id: 'radial_aft', label: 'Radial Aft', position: [1.15, 0, -1.35], rotation: [0, 0, 0], attachDir: [1, 0, 0], ringRadius: 0.36 },
  ],
  ftl_vessel: [
    { id: 'radial_port', label: 'Radial Mid', position: [1.12, 0, 0.55], rotation: [0, 0, 0], attachDir: [1, 0, 0], ringRadius: 0.36 },
    { id: 'radial_aft', label: 'Radial Aft', position: [1.12, 0, -1.45], rotation: [0, 0, 0], attachDir: [1, 0, 0], ringRadius: 0.36 },
  ],
};

export function getShipHardpoints(hullId: ShipClassId): HardpointSpec[] {
  const rads = RADIAL_HP_BY_HULL[hullId] ?? RADIAL_HP_BY_HULL.shuttle;
  const base = getBaseShipHardpoints(hullId);
  return [...base, ...rads];
}

function getBaseShipHardpoints(hullId: ShipClassId): HardpointSpec[] {
  switch (hullId) {
    case 'probe':
      return [
        { id: 'propulsion', label: 'Propulsion', position: [0, 0, -0.36], rotation: [0, 0, 0], attachDir: [0, 0, -1], ringRadius: 0.34 },
        { id: 'ftl', label: 'FTL Drive', position: [0, 0.08, -0.22], rotation: [0, 0, 0], attachDir: [0, 1, 0], ringRadius: 0.30 },
        { id: 'power', label: 'Power', position: [0, 0, -0.02], rotation: [0, 0, 0], attachDir: [1, 0, 0], ringRadius: 0.32 },
        { id: 'cargo', label: 'Cargo', position: [0, -0.34, 0.02], rotation: [0, 0, 0], attachDir: [0, -1, 0], ringRadius: 0.32 },
        { id: 'sensors', label: 'Sensors', position: [0, 0.28, 0.16], rotation: [0, 0, 0], attachDir: [0, 1, 0], ringRadius: 0.28 },
        { id: 'weapons', label: 'Defense', position: [0, 0.04, 0.42], rotation: [0, 0, 0], attachDir: [0, 0, 1], ringRadius: 0.28 },
      ];
    case 'lander':
      return [
        { id: 'propulsion', label: 'Propulsion', position: [0, -0.32, -0.45], rotation: [0, 0, 0], attachDir: [0, 0, -1], ringRadius: 0.38 },
        { id: 'ftl', label: 'FTL Drive', position: [0, 0.16, -0.32], rotation: [0, 0, 0], attachDir: [0, 1, 0], ringRadius: 0.32 },
        { id: 'power', label: 'Power', position: [0, 0.06, -0.05], rotation: [0, 0, 0], attachDir: [1, 0, 0], ringRadius: 0.34 },
        { id: 'cargo', label: 'Cargo', position: [0, -0.18, 0.15], rotation: [0, 0, 0], attachDir: [0, -1, 0], ringRadius: 0.36 },
        { id: 'sensors', label: 'Sensors', position: [0, 0.48, 0.22], rotation: [0, 0, 0], attachDir: [0, 1, 0], ringRadius: 0.28 },
        { id: 'weapons', label: 'Defense', position: [0, 0.06, 0.56], rotation: [0, 0, 0], attachDir: [0, 0, 1], ringRadius: 0.3 },
      ];
    case 'freighter':
      return [
        { id: 'propulsion', label: 'Propulsion', position: [0, 0, -1.32], rotation: [0, 0, 0], attachDir: [0, 0, -1], ringRadius: 0.46 },
        { id: 'ftl', label: 'FTL Drive', position: [0, 0.14, -0.95], rotation: [0, 0, 0], attachDir: [0, 1, 0], ringRadius: 0.44 },
        { id: 'power', label: 'Power', position: [0, 0, -0.58], rotation: [0, 0, 0], attachDir: [1, 0, 0], ringRadius: 0.42 },
        { id: 'cargo', label: 'Cargo', position: [0, 0, 0.28], rotation: [0, 0, 0], attachDir: [0, -1, 0], ringRadius: 0.52 },
        { id: 'sensors', label: 'Sensors', position: [0, 0.36, 1.04], rotation: [0, 0, 0], attachDir: [0, 1, 0], ringRadius: 0.32 },
        { id: 'weapons', label: 'Defense', position: [0, 0.14, 1.28], rotation: [0, 0, 0], attachDir: [0, 0, 1], ringRadius: 0.34 },
      ];
    case 'colony_ark':
      return [
        { id: 'propulsion', label: 'Propulsion', position: [0, 0, -1.56], rotation: [0, 0, 0], attachDir: [0, 0, -1], ringRadius: 0.52 },
        { id: 'ftl', label: 'FTL Drive', position: [0, 0, -1.24], rotation: [0, 0, 0], attachDir: [0, 1, 0], ringRadius: 0.56 },
        { id: 'power', label: 'Power', position: [0, 0, -0.92], rotation: [0, 0, 0], attachDir: [1, 0, 0], ringRadius: 0.46 },
        { id: 'cargo', label: 'Habitat', position: [0, 0, 0.12], rotation: [0, 0, 0], attachDir: [0, 1, 0], ringRadius: 0.64 },
        { id: 'sensors', label: 'Sensors', position: [0, 0.44, 0.96], rotation: [0, 0, 0], attachDir: [0, 1, 0], ringRadius: 0.34 },
        { id: 'weapons', label: 'Shield', position: [0, 0, 1.48], rotation: [0, 0, 0], attachDir: [0, 0, 1], ringRadius: 0.46 },
      ];
    case 'corvette':
      return [
        { id: 'propulsion', label: 'Propulsion', position: [0, 0, -1.06], rotation: [0, 0, 0], attachDir: [0, 0, -1], ringRadius: 0.42 },
        { id: 'ftl', label: 'FTL Drive', position: [0, 0, -0.72], rotation: [0, 0, 0], attachDir: [0, 1, 0], ringRadius: 0.38 },
        { id: 'power', label: 'Power', position: [0, 0, -0.35], rotation: [0, 0, 0], attachDir: [1, 0, 0], ringRadius: 0.38 },
        { id: 'cargo', label: 'Cargo', position: [0, -0.28, 0.12], rotation: [0, 0, 0], attachDir: [0, -1, 0], ringRadius: 0.38 },
        { id: 'sensors', label: 'Sensors', position: [0, 0.3, 0.56], rotation: [0, 0, 0], attachDir: [0, 1, 0], ringRadius: 0.3 },
        { id: 'weapons', label: 'Weapons', position: [0, 0.24, 0.08], rotation: [0, 0, 0], attachDir: [0, 1, 0], ringRadius: 0.34 },
      ];
    case 'frigate':
      return [
        { id: 'propulsion', label: 'Propulsion', position: [0, 0, -1.36], rotation: [0, 0, 0], attachDir: [0, 0, -1], ringRadius: 0.48 },
        { id: 'ftl', label: 'FTL Drive', position: [0, 0, -0.96], rotation: [0, 0, 0], attachDir: [0, 1, 0], ringRadius: 0.48 },
        { id: 'power', label: 'Power', position: [0, 0, -0.52], rotation: [0, 0, 0], attachDir: [1, 0, 0], ringRadius: 0.44 },
        { id: 'cargo', label: 'Cargo', position: [0, -0.38, 0.18], rotation: [0, 0, 0], attachDir: [0, -1, 0], ringRadius: 0.44 },
        { id: 'sensors', label: 'Sensors', position: [0, 0.44, -0.25], rotation: [0, 0, 0], attachDir: [0, 1, 0], ringRadius: 0.34 },
        { id: 'weapons', label: 'Weapons', position: [0, 0.34, 0.65], rotation: [0, 0, 0], attachDir: [0, 1, 0], ringRadius: 0.38 },
      ];
    case 'ftl_vessel':
      return [
        { id: 'propulsion', label: 'Propulsion', position: [0, 0, -1.56], rotation: [0, 0, 0], attachDir: [0, 0, -1], ringRadius: 0.48 },
        { id: 'ftl', label: 'FTL Drive', position: [0, 0, -0.45], rotation: [0, 0, 0], attachDir: [0, 1, 0], ringRadius: 0.62 },
        { id: 'power', label: 'Power', position: [0, 0, -0.96], rotation: [0, 0, 0], attachDir: [1, 0, 0], ringRadius: 0.44 },
        { id: 'cargo', label: 'Core Bay', position: [0, 0, -0.05], rotation: [0, 0, 0], attachDir: [0, -1, 0], ringRadius: 0.48 },
        { id: 'sensors', label: 'Sensors', position: [0, 0.3, 1.15], rotation: [0, 0, 0], attachDir: [0, 1, 0], ringRadius: 0.32 },
        { id: 'weapons', label: 'Defense', position: [0, 0.18, 0.72], rotation: [0, 0, 0], attachDir: [0, 1, 0], ringRadius: 0.34 },
      ];
    case 'shuttle':
    default:
      return [
        { id: 'propulsion', label: 'Propulsion', position: [0, 0, -1.06], rotation: [0, 0, 0], attachDir: [0, 0, -1], ringRadius: 0.42 },
        { id: 'ftl', label: 'FTL Drive', position: [0, 0, -0.62], rotation: [0, 0, 0], attachDir: [0, 1, 0], ringRadius: 0.40 },
        { id: 'power', label: 'Power', position: [0, 0, -0.18], rotation: [0, 0, 0], attachDir: [1, 0, 0], ringRadius: 0.38 },
        { id: 'cargo', label: 'Cargo', position: [0, -0.12, 0.12], rotation: [0, 0, 0], attachDir: [0, -1, 0], ringRadius: 0.42 },
        { id: 'sensors', label: 'Sensors', position: [0, 0.28, 0.68], rotation: [0, 0, 0], attachDir: [0, 1, 0], ringRadius: 0.3 },
        { id: 'weapons', label: 'Defense', position: [0, 0.26, -0.18], rotation: [0, 0, 0], attachDir: [0, 1, 0], ringRadius: 0.32 },
      ];
  }
}

export function buildShipChassisGroup(hullId: ShipClassId, mats: DrydockMaterials): THREE.Group {
  const g = new THREE.Group();

  switch (hullId) {
    case 'probe': {
      addMesh(g, new THREE.CylinderGeometry(0.28, 0.3, 0.56, 8), mats.hullMat, [0, 0, 0], [Math.PI / 2, 0, 0]);
      addMesh(g, new THREE.CylinderGeometry(0.24, 0.26, 0.14, 8), mats.goldFoilMat, [0, 0, 0.28], [Math.PI / 2, 0, 0]);
      addMesh(g, new THREE.TorusGeometry(0.24, 0.03, 8, 20), mats.hullDarkMat, [0, 0, -0.34]);
      break;
    }
    case 'lander': {
      addMesh(g, new THREE.CylinderGeometry(0.46, 0.52, 0.34, 6), mats.hullMat, [0, -0.12, 0]);
      addMesh(g, new THREE.CylinderGeometry(0.28, 0.38, 0.42, 8), mats.hullDarkMat, [0, 0.26, 0]);
      addMesh(g, new THREE.TorusGeometry(0.24, 0.03, 8, 18), mats.accentMat, [0, -0.12, -0.45]);
      for (let i = 0; i < 4; i++) {
        const a = (i * Math.PI) / 2 + Math.PI / 4;
        addMesh(g, new THREE.CylinderGeometry(0.03, 0.035, 0.68, 6), mats.trussMat, [Math.cos(a) * 0.48, -0.34, Math.sin(a) * 0.48], [Math.sin(a) * 0.42, 0, -Math.cos(a) * 0.42]);
        addMesh(g, new THREE.CylinderGeometry(0.1, 0.12, 0.04, 10), mats.hullMat, [Math.cos(a) * 0.64, -0.64, Math.sin(a) * 0.64]);
      }
      break;
    }
    case 'freighter': {
      addTrussSpine(g, 2.35, 0.34, mats, -0.05);
      addMesh(g, new THREE.BoxGeometry(0.54, 0.44, 0.52), mats.hullMat, [0, 0.08, 1.08]);
      addMesh(g, new THREE.BoxGeometry(0.38, 0.14, 0.1), mats.biodomeMat, [0, 0.16, 1.32]);
      addMesh(g, new THREE.TorusGeometry(0.32, 0.04, 8, 22), mats.hullDarkMat, [0, 0, -1.28]);
      break;
    }
    case 'colony_ark': {
      addTrussSpine(g, 2.85, 0.32, mats, -0.06);
      addMesh(g, new THREE.ConeGeometry(0.68, 0.42, 18), mats.hullMat, [0, 0, 1.48], [Math.PI / 2, 0, 0]);
      addMesh(g, new THREE.CylinderGeometry(0.32, 0.34, 0.54, 12), mats.hullDarkMat, [0, 0, 0.96], [Math.PI / 2, 0, 0]);
      addMesh(g, new THREE.SphereGeometry(0.24, 14, 10), mats.greenBioMat, [0, 0.24, 0.92]);
      addMesh(g, new THREE.TorusGeometry(0.36, 0.045, 8, 24), mats.hullDarkMat, [0, 0, -1.52]);
      break;
    }
    case 'corvette': {
      addTrussSpine(g, 1.45, 0.26, mats, -0.2);
      addMesh(g, new THREE.CylinderGeometry(0.18, 0.36, 1.55, 6), mats.hullMat, [0, 0, 0.05], [Math.PI / 2, 0, 0]);
      addMesh(g, new THREE.ConeGeometry(0.19, 0.62, 6), mats.hullDarkMat, [0, 0, 1.12], [Math.PI / 2, 0, 0]);
      addMesh(g, new THREE.BoxGeometry(0.16, 0.22, 0.95), mats.accentMat, [-0.36, -0.02, -0.2]);
      addMesh(g, new THREE.BoxGeometry(0.16, 0.22, 0.95), mats.accentMat, [0.36, -0.02, -0.2]);
      break;
    }
    case 'frigate': {
      addTrussSpine(g, 2.15, 0.32, mats, -0.15);
      addMesh(g, new THREE.CylinderGeometry(0.28, 0.48, 2.15, 8), mats.hullMat, [0, 0, 0.04], [Math.PI / 2, 0, 0]);
      addMesh(g, new THREE.ConeGeometry(0.28, 0.72, 8), mats.hullDarkMat, [0, 0, 1.45], [Math.PI / 2, 0, 0]);
      addMesh(g, new THREE.BoxGeometry(0.36, 0.4, 0.56), mats.hullDarkMat, [0, 0.36, -0.35]);
      addMesh(g, new THREE.BoxGeometry(0.26, 0.12, 0.08), mats.cyanGlowMat, [0, 0.44, -0.06]);
      break;
    }
    case 'ftl_vessel': {
      addTrussSpine(g, 2.55, 0.24, mats, -0.18);
      addMesh(g, new THREE.CylinderGeometry(0.15, 0.25, 2.65, 12), mats.hullMat, [0, 0, 0.05], [Math.PI / 2, 0, 0]);
      addMesh(g, new THREE.ConeGeometry(0.16, 0.85, 12), mats.hullDarkMat, [0, 0, 1.78], [Math.PI / 2, 0, 0]);
      addMesh(g, new THREE.SphereGeometry(0.28, 14, 12), mats.cyanGlowMat, [0, 0, -0.08]);
      // Twin coaxial Alcubierre warp rings
      for (const z of [0.42, -0.62]) {
        const ring = new THREE.Group();
        ring.position.set(0, 0, z);
        ring.name = z > 0 ? 'spinRingA' : 'spinRingB';
        addMesh(ring, new THREE.TorusGeometry(1.06, 0.12, 14, 48), mats.hullDarkMat);
        addMesh(ring, new THREE.TorusGeometry(0.94, 0.045, 10, 48), mats.cyanGlowMat);
        g.add(ring);
      }
      for (let i = 0; i < 4; i++) {
        const a = (i * Math.PI) / 2;
        addMesh(g, new THREE.BoxGeometry(0.08, 0.98, 0.22), mats.trussMat, [Math.cos(a) * 0.56, Math.sin(a) * 0.56, -0.1], [0, 0, a - Math.PI / 2]);
      }
      break;
    }
    case 'shuttle':
    default: {
      // Exposed truss core spine matching the reference mockup + command pod + aft collar
      addTrussSpine(g, 1.65, 0.28, mats, -0.12);
      addMesh(g, new THREE.CylinderGeometry(0.27, 0.31, 0.56, 12), mats.hullMat, [0, 0, 0.72], [Math.PI / 2, 0, 0]);
      addMesh(g, new THREE.ConeGeometry(0.27, 0.44, 12), mats.hullDarkMat, [0, 0, 1.22], [Math.PI / 2, 0, 0]);
      addMesh(g, new THREE.SphereGeometry(0.16, 12, 10, 0, Math.PI * 2, 0, Math.PI * 0.55), mats.biodomeMat, [0, 0.18, 0.84], [0, 0, 0], [0.95, 0.75, 1.3]);
      // Central docking hub block
      addMesh(g, new THREE.BoxGeometry(0.46, 0.42, 0.44), mats.hullMat, [0, 0, -0.18]);
      // Subtle swept delta aero-strakes (iconic shuttle silhouette)
      addMesh(g, new THREE.BoxGeometry(1.12, 0.04, 0.54), mats.hullDarkMat, [0, -0.14, -0.45]);
      addMesh(g, new THREE.BoxGeometry(0.04, 0.42, 0.44), mats.accentMat, [0, 0.28, -0.78]);
      // Aft docking collar ring
      addMesh(g, new THREE.TorusGeometry(0.29, 0.042, 10, 24), mats.hullDarkMat, [0, 0, -1.02]);
      break;
    }
  }

  return g;
}

export function getStationHardpoints(chassis: StationChassis): HardpointSpec[] {
  if (chassis === 'aerostat') {
    return [0, 1, 2].map((i) => {
      const a = (i * Math.PI * 2) / 3;
      return {
        id: `bay-${i}`,
        label: `Bay ${i + 1}`,
        position: [Math.cos(a) * 0.56, -0.52, Math.sin(a) * 0.56],
        rotation: [0, -a, 0],
        attachDir: [Math.cos(a), 0, Math.sin(a)],
        ringRadius: 0.34,
      };
    });
  }
  if (chassis === 'stanford_torus') {
    return [0, 1, 2, 3, 4, 5].map((i) => {
      const a = (i * Math.PI * 2) / 6;
      return {
        id: `bay-${i}`,
        label: `Bay ${i + 1}`,
        position: [Math.cos(a) * 0.68, 0.28, Math.sin(a) * 0.68],
        rotation: [0, -a, 0],
        attachDir: [Math.cos(a), 0, Math.sin(a)],
        ringRadius: 0.32,
      };
    });
  }
  if (chassis === 'oneill_cylinder') {
    const out: HardpointSpec[] = [];
    for (let ringIdx = 0; ringIdx < 2; ringIdx++) {
      const z = ringIdx === 0 ? 1.55 : -1.55;
      for (let i = 0; i < 4; i++) {
        const a = (i * Math.PI) / 2;
        const bayIdx = ringIdx * 4 + i;
        out.push({
          id: `bay-${bayIdx}`,
          label: `Bay ${bayIdx + 1}`,
          position: [Math.cos(a) * 0.52, Math.sin(a) * 0.52, z],
          rotation: [0, -a, 0],
          attachDir: [Math.cos(a), Math.sin(a), 0],
          ringRadius: 0.28,
        });
      }
    }
    return out;
  }
  return [0, 1, 2, 3].map((i) => {
    const a = (i * Math.PI) / 2;
    return {
      id: `bay-${i}`,
      label: `Bay ${i + 1}`,
      position: [Math.cos(a) * 0.62, 0, Math.sin(a) * 0.62],
      rotation: [0, -a, 0],
      attachDir: [Math.cos(a), 0, Math.sin(a)],
      ringRadius: 0.36,
    };
  });
}

export function buildStationChassisGroup(
  chassis: StationChassis,
  mats: DrydockMaterials,
  opts?: { spinRadiusM?: number }
): THREE.Group {
  const g = new THREE.Group();

  if (chassis === 'stanford_torus') {
    const rawR = opts?.spinRadiusM ?? 500;
    const t = Math.max(0, Math.min(1, (rawR - 150) / 750));
    const majorR = 1.48 + t * 0.92;
    const tubeR = 0.24 + t * 0.08;

    // Non-rotating central zero-g docking hub & command spire
    addMesh(g, new THREE.CylinderGeometry(0.68, 0.68, 0.92, 8), mats.hullMat, [0, 0.22, 0]);
    addMesh(g, new THREE.TorusGeometry(0.7, 0.04, 10, 28), mats.accentGlowMat, [0, 0.6, 0], [Math.PI / 2, 0, 0]);
    addMesh(g, new THREE.CylinderGeometry(0.32, 0.46, 0.72, 12), mats.hullDarkMat, [0, 0.96, 0]);
    addMesh(g, new THREE.SphereGeometry(0.22, 14, 10), mats.biodomeMat, [0, 1.38, 0]);
    addMesh(g, new THREE.CylinderGeometry(0.36, 0.24, 0.62, 10), mats.trussMat, [0, -0.58, 0]);

    // Rotating habitat torus wheel + 6 tension spokes + inner greenery & skylight ring
    const wheel = new THREE.Group();
    wheel.name = 'spinHabitatA';
    wheel.position.set(0, -0.18, 0);
    addMesh(wheel, new THREE.TorusGeometry(majorR, tubeR, 18, 56), mats.hullMat, [0, 0, 0], [Math.PI / 2, 0, 0]);
    addMesh(wheel, new THREE.TorusGeometry(majorR, tubeR * 0.56, 12, 48), mats.greenBioMat, [0, tubeR * 0.14, 0], [Math.PI / 2, 0, 0]);
    addMesh(wheel, new THREE.TorusGeometry(majorR, tubeR * 0.68, 12, 48), mats.biodomeMat, [0, tubeR * 0.68, 0], [Math.PI / 2, 0, 0]);
    addMesh(wheel, new THREE.TorusGeometry(majorR + tubeR * 0.98, 0.036, 8, 48), mats.accentMat, [0, 0, 0], [Math.PI / 2, 0, 0]);
    for (let i = 0; i < 6; i++) {
      const a = (i * Math.PI * 2) / 6;
      addMesh(wheel, new THREE.BoxGeometry(majorR - 0.35, 0.09, 0.09), mats.trussMat, [Math.cos(a) * (majorR * 0.52), 0, Math.sin(a) * (majorR * 0.52)], [0, -a, 0]);
      addMesh(wheel, new THREE.CylinderGeometry(0.11, 0.11, 0.32, 10), mats.hullDarkMat, [Math.cos(a) * (majorR - tubeR * 0.7), 0, Math.sin(a) * (majorR - tubeR * 0.7)], [0, -a, Math.PI / 2]);
    }
    g.add(wheel);
    return g;
  }

  if (chassis === 'oneill_cylinder') {
    const rawR = opts?.spinRadiusM ?? 1200;
    const t = Math.max(0, Math.min(1, (rawR - 400) / 1600));
    const cylR = 0.52 + t * 0.32;
    const cylLen = 2.4 + t * 0.7;

    // Non-rotating axial spine & end docking hubs
    addMesh(g, new THREE.CylinderGeometry(0.14, 0.14, cylLen + 1.5, 10), mats.trussMat, [0, 0, 0], [Math.PI / 2, 0, 0]);
    for (const z of [-1.55, 1.55]) {
      addMesh(g, new THREE.CylinderGeometry(0.52, 0.52, 0.38, 8), mats.hullDarkMat, [0, 0, z], [Math.PI / 2, 0, 0]);
      addMesh(g, new THREE.TorusGeometry(0.56, 0.036, 8, 28), mats.accentGlowMat, [0, 0, z]);
    }

    // Twin counter-rotating O'Neill cylinder habitats
    const buildDrum = (name: string, yOff: number) => {
      const grp = new THREE.Group();
      grp.name = name;
      grp.position.set(0, yOff, 0);
      addMesh(grp, new THREE.CylinderGeometry(cylR, cylR, cylLen, 18, 1, false), mats.hullMat, [0, 0, 0], [Math.PI / 2, 0, 0]);
      addMesh(grp, new THREE.SphereGeometry(cylR, 16, 10), mats.hullDarkMat, [0, 0, cylLen / 2], undefined, [1, 1, 0.32]);
      addMesh(grp, new THREE.SphereGeometry(cylR, 16, 10), mats.hullDarkMat, [0, 0, -cylLen / 2], undefined, [1, 1, 0.32]);
      for (let i = 0; i < 3; i++) {
        const a = (i * Math.PI * 2) / 3;
        addMesh(grp, new THREE.BoxGeometry(0.18, cylR * 0.25, cylLen * 0.86), mats.biodomeMat, [Math.cos(a) * cylR, Math.sin(a) * cylR, 0], [0, 0, a - Math.PI / 2]);
        const ga = a + Math.PI / 3;
        addMesh(grp, new THREE.BoxGeometry(0.24, cylR * 0.14, cylLen * 0.84), mats.greenBioMat, [Math.cos(ga) * (cylR * 0.99), Math.sin(ga) * (cylR * 0.99), 0], [0, 0, ga - Math.PI / 2]);
      }
      addMesh(grp, new THREE.TorusGeometry(cylR + 0.02, 0.032, 8, 28), mats.accentMat, [0, 0, cylLen * 0.28]);
      addMesh(grp, new THREE.TorusGeometry(cylR + 0.02, 0.032, 8, 28), mats.accentMat, [0, 0, -cylLen * 0.28]);
      return grp;
    };

    const offset = cylR + 0.24;
    g.add(buildDrum('spinHabitatA', offset));
    g.add(buildDrum('spinHabitatB', -offset));
    return g;
  }

  if (chassis === 'aerostat') {
    // Pressurized lenticular buoyant lifting envelope with structural ribs + gondola truss
    addMesh(g, new THREE.SphereGeometry(1.18, 28, 18), mats.hullMat, [0, 0.56, 0], undefined, [1.18, 0.44, 1.18]);
    addMesh(g, new THREE.TorusGeometry(1.36, 0.06, 10, 38), mats.accentMat, [0, 0.56, 0], [Math.PI / 2, 0, 0]);
    for (let i = 0; i < 4; i++) {
      addMesh(g, new THREE.TorusGeometry(0.95, 0.024, 8, 28), mats.hullDarkMat, [0, 0.56, 0], [0, (i * Math.PI) / 4, 0], [1.45, 0.55, 1]);
    }
    // Suspension cables + central gondola hub
    addMesh(g, new THREE.CylinderGeometry(0.46, 0.38, 0.68, 8), mats.hullDarkMat, [0, -0.42, 0]);
    addMesh(g, new THREE.CylinderGeometry(0.32, 0.24, 0.26, 8), mats.biodomeMat, [0, -0.82, 0]);
    for (let i = 0; i < 3; i++) {
      const a = (i * Math.PI * 2) / 3;
      addMesh(g, new THREE.CylinderGeometry(0.025, 0.025, 0.85, 6), mats.trussMat, [Math.cos(a) * 0.46, 0.06, Math.sin(a) * 0.46]);
    }
    return g;
  }

  // Orbital Station: central vertical command spire + octagonal docking hub + cupola windows
  addMesh(g, new THREE.CylinderGeometry(0.62, 0.62, 0.72, 8), mats.hullMat, [0, 0, 0]);
  addMesh(g, new THREE.TorusGeometry(0.64, 0.04, 10, 28), mats.accentGlowMat, [0, 0.28, 0], [Math.PI / 2, 0, 0]);
  addMesh(g, new THREE.TorusGeometry(0.64, 0.04, 10, 28), mats.accentGlowMat, [0, -0.28, 0], [Math.PI / 2, 0, 0]);
  // Upper command spire
  addMesh(g, new THREE.CylinderGeometry(0.28, 0.44, 0.82, 12), mats.hullDarkMat, [0, 0.75, 0]);
  addMesh(g, new THREE.SphereGeometry(0.22, 16, 12), mats.biodomeMat, [0, 1.18, 0]);
  addMesh(g, new THREE.CylinderGeometry(0.03, 0.05, 0.64, 8), mats.trussMat, [0, 1.56, 0]);
  addMesh(g, new THREE.SphereGeometry(0.06, 8, 8), mats.amberGlowMat, [0, 1.88, 0]);
  // Lower reactor/docking mast
  addMesh(g, new THREE.CylinderGeometry(0.36, 0.22, 0.68, 10), mats.trussMat, [0, -0.7, 0]);
  addMesh(g, new THREE.TorusGeometry(0.46, 0.035, 8, 24), mats.cyanGlowMat, [0, -0.92, 0], [Math.PI / 2, 0, 0]);

  return g;
}
