import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  addOrReplaceAssemblyNode,
  createInitialShipAssembly,
  setAssemblyHullConfig,
  setAssemblyPaint,
} from '../../sim/craftAssembly';
import { createDrydockMaterials } from './drydockMaterials';
import { disposeGroupGeometries } from './drydockPartMeshes';
import {
  buildLiveShipAssemblyGroup,
  buildLiveStationAssemblyGroup,
} from './liveCraftBuilder';

function countMeshes(root: THREE.Object3D): number {
  let n = 0;
  root.traverse((obj) => {
    if (obj instanceof THREE.Mesh) n++;
  });
  return n;
}

describe('liveCraftBuilder (Phase 3 Shared Live 3D Rendering)', () => {
  it('builds normalized Snap-Tree ships with radial symmetry scaling & detached plumeGroup', () => {
    const mats = createDrydockMaterials('#38bdf8', '#d4dde8', { liveSpace: true });
    try {
      const baseTree = createInitialShipAssembly('shuttle');
      const symTree = addOrReplaceAssemblyNode(baseTree, {
        id: 'sym-tanks',
        partId: 'prop_tank_module',
        socketId: 'radial_aft',
        symmetry: 4,
        scale: 1.15,
        tankPropellant: 'gas',
      });

      const baseBuilt = buildLiveShipAssemblyGroup(baseTree, mats);
      const symBuilt = buildLiveShipAssemblyGroup(symTree, mats);

      expect(countMeshes(symBuilt.root)).toBeGreaterThan(countMeshes(baseBuilt.root));
      expect(countMeshes(baseBuilt.plumeGroup)).toBeGreaterThanOrEqual(1);
      expect(baseBuilt.plumeGroup.visible).toBe(false);

      disposeGroupGeometries(baseBuilt.root);
      disposeGroupGeometries(symBuilt.root);
    } finally {
      mats.disposeAll();
    }
  });

  it('builds all 4 station cores with mounted bays and preserves rotating habitat groups', () => {
    const mats = createDrydockMaterials('#38bdf8', '#d4dde8', { liveSpace: true });
    try {
      const truss = buildLiveStationAssemblyGroup(
        { chassis: 'orbital', bays: ['sensor_relay', 'solar_radiator'] },
        mats
      );
      expect(countMeshes(truss.root)).toBeGreaterThan(10);

      const torus = buildLiveStationAssemblyGroup(
        {
          chassis: 'stanford_torus',
          bays: ['habitation_ring', 'hydroponics', 'research_biodome'],
          spinRadiusM: 600,
          spinRpm: 1.22,
        },
        mats
      );
      expect(torus.spinHabitatA).not.toBeNull();
      expect(countMeshes(torus.root)).toBeGreaterThan(20);

      const oneill = buildLiveStationAssemblyGroup(
        {
          chassis: 'oneill_cylinder',
          bays: ['habitation_ring', 'habitation_ring', 'hydroponics'],
          spinRadiusM: 1200,
          spinRpm: 0.86,
        },
        mats
      );
      expect(oneill.spinHabitatA).not.toBeNull();
      expect(oneill.spinHabitatB).not.toBeNull();

      const aero = buildLiveStationAssemblyGroup(
        { chassis: 'aerostat', bays: ['gas_scoop', 'solar_radiator'] },
        mats
      );
      expect(countMeshes(aero.root)).toBeGreaterThan(10);

      disposeGroupGeometries(truss.root);
      disposeGroupGeometries(torus.root);
      disposeGroupGeometries(oneill.root);
      disposeGroupGeometries(aero.root);
    } finally {
      mats.disposeAll();
    }
  });

  it('sculpts distinct parametric hulls across nose, profile, fins & armor cladding', () => {
    const mats = createDrydockMaterials('#ef4444', '#64748b', {
      liveSpace: true,
      finish: 'carbon_stealth',
    });
    try {
      const bare = {
        ...setAssemblyHullConfig(createInitialShipAssembly('corvette'), {
          noseStyle: 'conical',
          crossSection: 'cylindrical',
          finStyle: 'none',
          armorCladding: 0,
        }),
        hullBlocks: undefined,
      };
      const armored = setAssemblyPaint(
        setAssemblyHullConfig(bare, {
          lengthScale: 1.35,
          radiusScale: 1.2,
          noseStyle: 'heavy_prow',
          crossSection: 'hexagonal',
          finStyle: 'armor_strakes',
          armorCladding: 90,
        }),
        { finish: 'carbon_stealth' }
      );
      const b1 = buildLiveShipAssemblyGroup(bare, mats);
      const b2 = buildLiveShipAssemblyGroup(armored, mats);
      expect(countMeshes(b2.root)).toBeGreaterThan(countMeshes(b1.root));
      disposeGroupGeometries(b1.root);
      disposeGroupGeometries(b2.root);
    } finally {
      mats.disposeAll();
    }
  });
});
