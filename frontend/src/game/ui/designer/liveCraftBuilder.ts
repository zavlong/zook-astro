/**
 * Zook Astro: Early Space Age — Shared Live 3D Craft & Station Builder
 *
 * Pure Three.js assembly module (zero React, zero WebGL-only shaders) that builds
 * normalized Snap-Tree spacecraft (with separate burn-phase `plumeGroup`) and
 * 4-core rotating stations directly from the Drydock procedural builders so ships
 * and megastructures look identical across Drydock, System View, and Planet Orbit.
 */

import * as THREE from 'three';
import type {
  CraftAssemblyTree,
  CraftPaintLivery,
  StationBayId,
  StationChassis,
} from '../../sim/types';
import { resolveAssemblyNodeSockets, symmetryAnglesFor } from './DrydockAssemblyNodes';
import {
  buildShipChassisGroup,
  buildStationChassisGroup,
  getStationHardpoints,
} from './drydockChassisMeshes';
import type { DrydockMaterials } from './drydockMaterials';
import { buildShipPartGroup, buildStationBayGroup } from './drydockPartMeshes';
import { buildSporeHullAssemblyGroup } from './sporeHullMeshes';

export interface LiveStationRenderSpec {
  chassis: StationChassis;
  bays: readonly StationBayId[];
  spinRadiusM?: number;
  spinRpm?: number;
  paint?: CraftPaintLivery;
}

function rotateAroundZ(p: [number, number, number], angleRad: number): [number, number, number] {
  const c = Math.cos(angleRad);
  const s = Math.sin(angleRad);
  return [p[0] * c - p[1] * s, p[0] * s + p[1] * c, p[2]];
}

function pickPlumeMaterial(partId: string, mats: DrydockMaterials): THREE.Material {
  switch (partId) {
    case 'antimatter_torch':
      return mats.violetGlowMat;
    case 'chem_bell':
    case 'ntr_core':
      return mats.amberGlowMat;
    case 'hydrox_bell':
    case 'ion_hall':
    case 'fusion_torch':
    default:
      return mats.cyanGlowMat;
  }
}

/**
 * Builds a complete, normalized Snap-Tree ship assembly in local space (`+Z` nose,
 * `-Z` aft) with a detached `plumeGroup` toggled dynamically during transit burns.
 */
export function buildLiveShipAssemblyGroup(
  tree: CraftAssemblyTree,
  mats: DrydockMaterials
): { root: THREE.Group; plumeGroup: THREE.Group; spinRingA: THREE.Object3D | null; spinRingB: THREE.Object3D | null } {
  const inner = new THREE.Group();
  const chassis =
    tree.hullBlocks && tree.hullBlocks.length > 0
      ? buildSporeHullAssemblyGroup(tree.hullBlocks, mats, tree.rootHullId)
      : buildShipChassisGroup(tree.rootHullId, mats, tree.hullConfig);
  inner.add(chassis);

  const plumeGroup = new THREE.Group();
  plumeGroup.name = 'liveShipPlumes';
  plumeGroup.visible = false;
  inner.add(plumeGroup);

  const { socketWorldMap } = resolveAssemblyNodeSockets(tree);
  for (const node of tree.nodes) {
    const sock = socketWorldMap.get(node.socketId);
    if (!sock) continue;
    const angles = node.symmetry > 1 ? symmetryAnglesFor(node.symmetry) : sock.angleOffsets;
    const scl = Math.max(0.6, Math.min(1.8, node.scale));

    for (const angle of angles) {
      const rotPos = rotateAroundZ(sock.pos, angle);
      const partGrp = buildShipPartGroup(node.partId, mats, {
        burn: false,
        tankPropellant: node.tankPropellant,
      });
      partGrp.position.set(rotPos[0], rotPos[1], rotPos[2]);
      partGrp.rotation.set(0, 0, angle);
      partGrp.scale.setScalar(scl);
      inner.add(partGrp);

      if (node.category === 'propulsion') {
        const plumeMat = pickPlumeMaterial(node.partId, mats);
        const coneLen = (node.partId === 'antimatter_torch' ? 1.5 : node.partId === 'fusion_torch' ? 1.15 : 0.85) * scl;
        const coneRad = 0.2 * scl;
        const cone = new THREE.Mesh(new THREE.ConeGeometry(coneRad, coneLen, 10), plumeMat);
        cone.position.set(rotPos[0], rotPos[1], rotPos[2] - 0.72 * scl - coneLen * 0.5);
        cone.rotation.set(-Math.PI / 2, 0, 0);
        plumeGroup.add(cone);
      }
    }
  }

  if (tree.paint?.showEmblem) {
    const badge = new THREE.Mesh(new THREE.CircleGeometry(0.095, 6), mats.accentGlowMat);
    badge.position.set(0, 0.36, 0.25);
    badge.rotation.set(-Math.PI / 2, 0, 0);
    inner.add(badge);
  }

  // Normalize visual span (~2.1 units total diameter -> radius ~1.05) cleanly
  const box = new THREE.Box3().setFromObject(chassis);
  const size = new THREE.Vector3();
  box.getSize(size);
  const maxSpan = Math.max(1.2, size.x, size.y, size.z);
  const normScale = 2.05 / maxSpan;
  inner.scale.setScalar(normScale);

  const root = new THREE.Group();
  root.add(inner);

  return {
    root,
    plumeGroup,
    spinRingA: chassis.getObjectByName('spinRingA') ?? null,
    spinRingB: chassis.getObjectByName('spinRingB') ?? null,
  };
}

/**
 * Builds a complete, normalized 4-core Space Station assembly (Orbital Truss,
 * rotating Stanford Torus, counter-rotating O'Neill Cylinder, Cloud Aerostat)
 * with every installed modular bay mounted on its exact collar.
 */
export function buildLiveStationAssemblyGroup(
  spec: LiveStationRenderSpec,
  mats: DrydockMaterials
): { root: THREE.Group; spinHabitatA: THREE.Object3D | null; spinHabitatB: THREE.Object3D | null } {
  const inner = new THREE.Group();
  const chassis = buildStationChassisGroup(spec.chassis, mats, {
    spinRadiusM: spec.spinRadiusM,
  });
  inner.add(chassis);

  const hardpoints = getStationHardpoints(spec.chassis);
  for (let i = 0; i < Math.min(hardpoints.length, spec.bays.length); i++) {
    const bayId = spec.bays[i];
    if (!bayId) continue;
    const hp = hardpoints[i];
    const bayGrp = buildStationBayGroup(bayId, mats, { active: true });
    bayGrp.position.set(hp.position[0], hp.position[1], hp.position[2]);
    bayGrp.rotation.set(hp.rotation[0], hp.rotation[1], hp.rotation[2]);
    inner.add(bayGrp);
  }

  const box = new THREE.Box3().setFromObject(chassis);
  const size = new THREE.Vector3();
  box.getSize(size);
  const maxSpan = Math.max(1.8, size.x, size.y, size.z);
  const normScale = 2.25 / maxSpan;
  inner.scale.setScalar(normScale);

  const root = new THREE.Group();
  root.add(inner);

  return {
    root,
    spinHabitatA: chassis.getObjectByName('spinHabitatA') ?? null,
    spinHabitatB: chassis.getObjectByName('spinHabitatB') ?? null,
  };
}
