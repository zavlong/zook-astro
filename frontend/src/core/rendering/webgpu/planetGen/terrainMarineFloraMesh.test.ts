import { describe, expect, it } from 'vitest';
import {
  MARINE_VARIANT_COUNT,
  createProceduralMarineFloraAtlasMeshes,
} from './terrainMarineFloraMesh';
import { PROP_VERTEX_STRIDE } from './terrainRockIceMesh';

describe('terrainMarineFloraMesh', () => {
  it('builds 6 valid seaweed & coral archetypes at LOD0 and simplified LOD1 with kind tags', () => {
    const atlas = createProceduralMarineFloraAtlasMeshes();
    const floatsPerVert = PROP_VERTEX_STRIDE / 4;

    expect(atlas.lod0.variantRanges).toHaveLength(MARINE_VARIANT_COUNT);
    expect(atlas.lod1.variantRanges).toHaveLength(MARINE_VARIANT_COUNT);

    for (const lod of [atlas.lod0, atlas.lod1]) {
      for (let i = 0; i < lod.vertices.length; i++) {
        expect(Number.isFinite(lod.vertices[i])).toBe(true);
      }
      const vertCount = lod.vertices.length / floatsPerVert;
      for (let i = 0; i < lod.indices.length; i++) {
        expect(lod.indices[i]).toBeLessThan(vertCount);
      }
    }

    for (let v = 0; v < MARINE_VARIANT_COUNT; v++) {
      const r0 = atlas.lod0.variantRanges[v];
      const r1 = atlas.lod1.variantRanges[v];
      expect(r0.indexCount).toBeGreaterThan(0);
      expect(r1.indexCount).toBeGreaterThan(0);
      expect(r1.indexCount).toBeLessThan(r0.indexCount);

      const expectedKind = v <= 1 ? 0 : 1;
      for (let i = r0.firstIndex; i < r0.firstIndex + r0.indexCount; i += 3) {
        const vi = atlas.lod0.indices[i];
        const kind = atlas.lod0.vertices[vi * floatsPerVert + 6];
        expect(kind).toBe(expectedKind);
      }
    }
  });
});
