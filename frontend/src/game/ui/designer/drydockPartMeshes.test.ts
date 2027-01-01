import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { SHIP_MODULES, STATION_BAYS } from '../../sim/designerCatalog';
import { createDrydockMaterials } from './drydockMaterials';
import {
  buildShipPartGroup,
  buildStationBayGroup,
  disposeGroupGeometries,
} from './drydockPartMeshes';

function countMeshes(root: THREE.Object3D): number {
  let count = 0;
  root.traverse((obj) => {
    if (obj instanceof THREE.Mesh) count++;
  });
  return count;
}

describe('drydockPartMeshes', () => {
  it('builds detailed multi-part 3D assemblies for every ship module (never a fallback cube)', () => {
    const mats = createDrydockMaterials('#38bdf8');
    try {
      for (const mod of SHIP_MODULES) {
        const grp = buildShipPartGroup(mod.id, mats, { burn: false });
        const meshCount = countMeshes(grp);
        expect(meshCount, `ship module ${mod.id} should have >= 3 meshes`).toBeGreaterThanOrEqual(3);
        disposeGroupGeometries(grp);
      }
    } finally {
      mats.disposeAll();
    }
  });

  it('builds detailed multi-part 3D assemblies for every station bay', () => {
    const mats = createDrydockMaterials('#38bdf8');
    try {
      for (const bay of STATION_BAYS) {
        const grp = buildStationBayGroup(bay.id, mats, { active: false });
        const meshCount = countMeshes(grp);
        expect(meshCount, `station bay ${bay.id} should have >= 4 meshes`).toBeGreaterThanOrEqual(4);
        disposeGroupGeometries(grp);
      }
    } finally {
      mats.disposeAll();
    }
  });
});
