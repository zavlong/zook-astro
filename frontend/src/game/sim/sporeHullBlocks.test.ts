import { describe, expect, it } from 'vitest';
import { createInitialShipAssembly } from './craftAssembly';
import {
  SPORE_HULL_BLOCK_DEFS,
  addSporeHullBlock,
  computeSporeHullBlocksStats,
  createBlankSporeTree,
  createDefaultSporeHull,
  duplicateSporeHullBlock,
  ensureSporeHullBlocks,
  removeSporeHullBlock,
  resetSporeHullBlocks,
  updateSporeHullBlock,
} from './sporeHullBlocks';
import type { ShipClassId } from './types';
import { createDrydockMaterials } from '../ui/designer/drydockMaterials';
import { buildSporeHullAssemblyGroup } from '../ui/designer/sporeHullMeshes';

const ALL_CLASSES: readonly ShipClassId[] = [
  'shuttle',
  'probe',
  'lander',
  'corvette',
  'frigate',
  'freighter',
  'colony_ark',
  'ftl_vessel',
];

describe('Spore 3D Hull Sculptor', () => {
  it('defines 12 distinct sculptural hull blocks across 4 categories', () => {
    expect(SPORE_HULL_BLOCK_DEFS).toHaveLength(12);
    const kinds = new Set(SPORE_HULL_BLOCK_DEFS.map((d) => d.kind));
    expect(kinds.size).toBe(12);
  });

  it('seeds valid starting sculptures for all 8 ship classes', () => {
    for (const cls of ALL_CLASSES) {
      const blocks = createDefaultSporeHull(cls);
      expect(blocks.length).toBeGreaterThanOrEqual(3);
      for (const blk of blocks) {
        expect(blk.id).toBeTruthy();
        expect(blk.scale[0]).toBeGreaterThan(0.2);
        expect(blk.scale[1]).toBeGreaterThan(0.2);
        expect(blk.scale[2]).toBeGreaterThan(0.2);
      }
    }
  });

  it('supports add, update, duplicate, remove (guarding last block), and reset', () => {
    const base = createInitialShipAssembly('shuttle');
    const initialCount = base.hullBlocks!.length;

    const added = addSporeHullBlock(base, {
      kind: 'body_saucer',
      position: [1.1, 0.25, 0.5],
      scale: [5.0, 0.1, 1.4], // verifies clamping
      mirrorX: true,
      colorSlot: 'gold',
    });
    expect(added.tree.hullBlocks).toHaveLength(initialCount + 1);
    const newBlk = added.tree.hullBlocks!.find((b) => b.id === added.addedId)!;
    expect(newBlk.colorSlot).toBe('gold');
    expect(newBlk.scale[0]).toBe(2.8);
    expect(newBlk.scale[1]).toBe(0.25);

    const updated = updateSporeHullBlock(added.tree, added.addedId, {
      colorSlot: 'accent',
      mirrorX: false,
      position: [9, -9, 0.5],
    });
    const updBlk = updated.hullBlocks!.find((b) => b.id === added.addedId)!;
    expect(updBlk.colorSlot).toBe('accent');
    expect(updBlk.mirrorX).toBe(false);
    expect(updBlk.position[0]).toBe(3.6);
    expect(updBlk.position[1]).toBe(-3.6);

    const dup = duplicateSporeHullBlock(updated, added.addedId);
    expect(dup.addedId).toBeTruthy();
    expect(dup.tree.hullBlocks).toHaveLength(initialCount + 2);

    let trimmed = dup.tree;
    for (const b of [...trimmed.hullBlocks!]) {
      trimmed = removeSporeHullBlock(trimmed, b.id);
    }
    expect(trimmed.hullBlocks).toHaveLength(1);

    const reset = resetSporeHullBlocks(trimmed);
    expect(reset.hullBlocks).toHaveLength(initialCount);
  });

  it('scales structural stats with block volume and bilateral mirror symmetry', () => {
    const single = computeSporeHullBlocksStats([
      {
        id: 'a',
        kind: 'body_armored_hull',
        position: [0.8, 0, 0],
        rotation: [0, 0, 0],
        scale: [1, 1, 1],
        mirrorX: false,
        colorSlot: 'dark',
      },
    ]);
    const mirrored = computeSporeHullBlocksStats([
      {
        id: 'a',
        kind: 'body_armored_hull',
        position: [0.8, 0, 0],
        rotation: [0, 0, 0],
        scale: [1, 1, 1],
        mirrorX: true,
        colorSlot: 'dark',
      },
    ]);
    const scaled = computeSporeHullBlocksStats([
      {
        id: 'a',
        kind: 'body_armored_hull',
        position: [0.8, 0, 0],
        rotation: [0, 0, 0],
        scale: [2, 2, 2],
        mirrorX: true,
        colorSlot: 'dark',
      },
    ]);

    expect(mirrored.extraDryMassT).toBeGreaterThanOrEqual(single.extraDryMassT);
    expect(scaled.extraHullBonus).toBeGreaterThan(mirrored.extraHullBonus);
    expect(scaled.extraDryMassT).toBeGreaterThan(mirrored.extraDryMassT);
    expect(scaled.extraAlloys).toBeGreaterThan(mirrored.extraAlloys);
  });

  it('builds bilateral X-mirror twins only when mirrorX is true and |x| > 0.04', () => {
    const mats = createDrydockMaterials('#38bdf8', '#d4dde8', { finish: 'brushed_titanium' });
    const grp = buildSporeHullAssemblyGroup(
      [
        {
          id: 'center',
          kind: 'body_fuselage',
          position: [0, 0, 0],
          rotation: [0, 0, 0],
          scale: [1, 1, 1],
          mirrorX: true,
          colorSlot: 'primary',
        },
        {
          id: 'wing',
          kind: 'wing_nacelle',
          position: [0.75, 0.1, -0.2],
          rotation: [0.1, 0.2, 0.3],
          scale: [1.2, 0.9, 1.1],
          mirrorX: true,
          colorSlot: 'accent',
        },
        {
          id: 'solo',
          kind: 'trim_scoop',
          position: [-0.6, 0.2, 0],
          rotation: [0, 0, 0],
          scale: [1, 1, 1],
          mirrorX: false,
          colorSlot: 'gold',
        },
      ],
      mats,
      'ftl_vessel'
    );

    expect(grp.getObjectByName('spore-blk-center')).toBeTruthy();
    expect(grp.getObjectByName('spore-blk-mirror-center')).toBeUndefined();

    const wingPrimary = grp.getObjectByName('spore-blk-wing')!;
    const wingMirror = grp.getObjectByName('spore-blk-mirror-wing')!;
    expect(wingPrimary).toBeTruthy();
    expect(wingMirror).toBeTruthy();
    expect(wingMirror.position.x).toBeCloseTo(-0.75, 4);
    expect(wingMirror.rotation.x).toBeCloseTo(0.1, 4);
    expect(wingMirror.rotation.y).toBeCloseTo(-0.2, 4);
    expect(wingMirror.rotation.z).toBeCloseTo(-0.3, 4);
    expect(wingMirror.scale.x).toBeCloseTo(-1.2, 4);

    expect(grp.getObjectByName('spore-blk-solo')).toBeTruthy();
    expect(grp.getObjectByName('spore-blk-mirror-solo')).toBeUndefined();

    // FTL vessel keeps coaxial warp rings
    expect(grp.getObjectByName('spinRingA')).toBeTruthy();
    expect(grp.getObjectByName('spinRingB')).toBeTruthy();

    mats.disposeAll();
  });

  it('supports a true blank template with zero stats and centered first block', () => {
    const blank = createBlankSporeTree('shuttle', {
      primaryHex: '#d4dde8',
      accentHex: '#38bdf8',
      showEmblem: true,
      finish: 'brushed_titanium',
    });
    expect(blank.hullBlocks).toEqual([]);
    expect(blank.nodes).toEqual([]);
    expect(ensureSporeHullBlocks(blank)).toEqual([]);
    expect(computeSporeHullBlocksStats([])).toEqual({
      extraDryMassT: 0,
      extraHullBonus: 0,
      extraFuelT: 0,
      extraAlloys: 0,
    });

    const first = addSporeHullBlock(blank, { kind: 'body_saucer' });
    expect(first.tree.hullBlocks).toHaveLength(1);
    expect(first.tree.hullBlocks![0].position).toEqual([0, 0, 0]);
  });
});
