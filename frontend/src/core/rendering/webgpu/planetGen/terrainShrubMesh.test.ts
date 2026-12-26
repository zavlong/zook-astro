import { describe, expect, it } from 'vitest';
import {
  SHRUB_VARIANT_COUNT,
  SHRUB_VERTEX_STRIDE,
  createProceduralShrubAtlasMeshes,
  type ShrubAtlasMeshData,
} from './terrainShrubMesh';

function validateShrubAtlas(label: string, atlas: ShrubAtlasMeshData) {
  const fpb = SHRUB_VERTEX_STRIDE / 4;
  expect(atlas.variantRanges.length, `${label} variantRanges length`).toBe(SHRUB_VARIANT_COUNT);
  expect(atlas.vertexCount, `${label} vertexCount`).toBeGreaterThan(0);

  for (const range of atlas.variantRanges) {
    expect(range.indexCount, `${label} var ${range.variantId} indexCount`).toBeGreaterThan(0);
    expect(range.indexCount % 3, `${label} var ${range.variantId} triangles`).toBe(0);
    expect(range.firstIndex + range.indexCount).toBeLessThanOrEqual(atlas.indices.length);

    let minY = Infinity;
    let maxY = -Infinity;
    for (let i = range.firstIndex; i < range.firstIndex + range.indexCount; i++) {
      const vi = atlas.indices[i];
      expect(vi).toBeGreaterThanOrEqual(0);
      expect(vi).toBeLessThan(atlas.vertexCount);
      const b = vi * fpb;
      const y = atlas.vertices[b + 1];
      const nLen = Math.hypot(atlas.vertices[b + 3], atlas.vertices[b + 4], atlas.vertices[b + 5]);
      const u = atlas.vertices[b + 8];
      const v = atlas.vertices[b + 9];
      expect(Number.isFinite(y)).toBe(true);
      expect(nLen).toBeCloseTo(1, 3);
      expect(u).toBeGreaterThanOrEqual(0);
      expect(u).toBeLessThanOrEqual(1);
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(1);
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
    expect(minY, `${label} var ${range.variantId} minY`).toBeGreaterThanOrEqual(-0.04);
    expect(maxY, `${label} var ${range.variantId} maxY`).toBeLessThanOrEqual(1.05);
  }
}

describe('createProceduralShrubAtlasMeshes', () => {
  it('builds 6 valid understory shrub, bush, and fern archetypes across LOD0 and LOD1', () => {
    const { lod0, lod1 } = createProceduralShrubAtlasMeshes();
    validateShrubAtlas('LOD0', lod0);
    validateShrubAtlas('LOD1', lod1);
    expect(lod0.indexCount).toBeGreaterThan(lod1.indexCount);
  });
});
