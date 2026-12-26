import { describe, expect, it } from 'vitest';
import {
  CLIPMAP_BAKE_STRIDE,
  CLIPMAP_GRID_N,
  CLIPMAP_HOLE_HALF_CELLS,
  CLIPMAP_RING_COUNT,
  CLIPMAP_RING_META_BYTE_LENGTH,
  CLIPMAP_RING_META_FLOATS,
  createClipmapRingMesh,
  packClipmapRingMeta,
  updateClipmapRings,
} from './terrainClipmap';

describe('Stage 5 nested 12-ring geo-clipmaps', () => {
  it('builds solid & hollow-donut ring geometry with perimeter skirts and in-bounds indices', () => {
    const mesh = createClipmapRingMesh();
    const expectedSurfaceQuads = CLIPMAP_GRID_N * CLIPMAP_GRID_N;
    const expectedHoleQuads = (CLIPMAP_HOLE_HALF_CELLS * 2) ** 2;
    const expectedSkirtQuads = 4 * CLIPMAP_GRID_N;

    expect(mesh.solidIndexCount).toBe((expectedSurfaceQuads + expectedSkirtQuads) * 6);
    expect(mesh.hollowIndexCount).toBe((expectedSurfaceQuads - expectedHoleQuads + expectedSkirtQuads) * 6);
    expect(mesh.centerGridCoords.length).toBe(11);
    expect(mesh.centerGridCoords[0]).toBe(-10);
    expect(mesh.centerGridCoords[10]).toBe(10);

    for (let i = 0; i < mesh.solidIndexCount; i++) {
      expect(mesh.solidIndices[i]).toBeLessThan(mesh.vertexCount);
    }
    for (let i = 0; i < mesh.hollowIndexCount; i++) {
      expect(mesh.hollowIndices[i]).toBeLessThan(mesh.vertexCount);
    }

    // Confirm every bakeIdx sits strictly inside [1..65] border-padded 67×67 grid
    let skirtCount = 0;
    for (let v = 0; v < mesh.vertexCount; v++) {
      const bakeIdx = mesh.ringVerts[v * 4 + 2];
      const bx = bakeIdx % CLIPMAP_BAKE_STRIDE;
      const bz = Math.floor(bakeIdx / CLIPMAP_BAKE_STRIDE);
      expect(bx).toBeGreaterThanOrEqual(1);
      expect(bx).toBeLessThanOrEqual(CLIPMAP_BAKE_STRIDE - 2);
      expect(bz).toBeGreaterThanOrEqual(1);
      expect(bz).toBeLessThanOrEqual(CLIPMAP_BAKE_STRIDE - 2);
      if (mesh.ringVerts[v * 4 + 3] > 0.5) skirtCount++;
    }
    expect(skirtCount).toBe(4 * (CLIPMAP_GRID_N + 1));
  });

  it('snaps rings to discrete cellSize multiples and tracks incremental dirty flags', () => {
    const first = updateClipmapRings(0.5, 0.5, 8850, null, false);
    expect(first.rings).toHaveLength(CLIPMAP_RING_COUNT);
    expect(first.anyDirty).toBe(true);
    expect(first.treesDirty).toBe(true);
    expect(first.rings[0].cellSizeM).toBe(2);
    expect(first.rings[CLIPMAP_RING_COUNT - 1].cellSizeM).toBe(4096);
    expect(first.rings[0].innerBounds[0]).toBeGreaterThan(first.rings[0].innerBounds[2]);

    // Walk 0.5 m inside Ring 0's 2 m cell -> ZERO rings dirty
    const sameCell = updateClipmapRings(1.2, 1.4, 8850, first.snaps, false);
    expect(sameCell.anyDirty).toBe(false);
    expect(sameCell.treesDirty).toBe(false);

    // Cross into next 2 m cell -> ONLY Ring 0 dirty (Rings 1..11 stay clean!)
    const stepR0 = updateClipmapRings(2.1, 1.4, 8850, sameCell.snaps, false);
    expect(stepR0.anyDirty).toBe(true);
    expect(stepR0.treesDirty).toBe(true);
    expect(stepR0.rings[0].dirty).toBe(true);
    for (let L = 1; L < CLIPMAP_RING_COUNT; L++) {
      expect(stepR0.rings[L].dirty).toBe(false);
    }

    // Confirm every ring origin is an exact discrete multiple of its cellSizeM
    // and innerBounds matches Ring L-1's exact outer footprint
    const shifted = updateClipmapRings(137.4, -85.9, 30000, null, true);
    for (let L = 0; L < CLIPMAP_RING_COUNT; L++) {
      const r = shifted.rings[L];
      expect(Math.abs(r.snapEastM % r.cellSizeM)).toBe(0);
      expect(Math.abs(r.snapNorthM % r.cellSizeM)).toBe(0);
      expect(r.aabbMax[1]).toBeGreaterThan(35000);
      if (L >= 1) {
        const prev = shifted.rings[L - 1];
        const prevHalf = 32 * prev.cellSizeM;
        expect(r.innerBounds).toEqual([
          prev.snapEastM - prevHalf,
          prev.snapNorthM - prevHalf,
          prev.snapEastM + prevHalf,
          prev.snapNorthM + prevHalf,
        ]);
      }
    }

    // Pack metadata into exact 768-byte buffer
    const buf = new ArrayBuffer(CLIPMAP_RING_META_BYTE_LENGTH);
    const f32 = new Float32Array(buf);
    const u32 = new Uint32Array(buf);
    packClipmapRingMeta(shifted.rings, f32, u32);
    expect(f32[CLIPMAP_RING_META_FLOATS * 11 + 2]).toBe(4096);
    expect(u32[CLIPMAP_RING_META_FLOATS * 11 + 10]).toBe(1); // isOutermost
    expect(u32[CLIPMAP_RING_META_FLOATS * 0 + 10]).toBe(0);
  });
});
