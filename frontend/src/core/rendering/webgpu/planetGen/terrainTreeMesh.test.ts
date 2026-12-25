import { describe, expect, it } from 'vitest';
import {
  TREE_SPECIES_COUNT,
  createBiomeTreeAtlasMeshes,
} from './terrainTreeMesh';

function validateAtlas(label: string, atlas: ReturnType<typeof createBiomeTreeAtlasMeshes>['lod0']) {
  expect(atlas.speciesRanges.length, `${label} speciesRanges length`).toBe(TREE_SPECIES_COUNT);
  expect(atlas.vertexCount, `${label} vertexCount`).toBeGreaterThan(0);

  for (const range of atlas.speciesRanges) {
    expect(range.indexCount, `${label} species ${range.speciesId} indexCount`).toBeGreaterThan(0);
    expect(range.indexCount % 3, `${label} species ${range.speciesId} triangles`).toBe(0);
    expect(
      range.firstIndex + range.indexCount,
      `${label} species ${range.speciesId} index bounds`
    ).toBeLessThanOrEqual(atlas.indices.length);

    let minY = Infinity;
    let maxY = -Infinity;
    let signedVol = 0;
    for (let i = range.firstIndex; i < range.firstIndex + range.indexCount; i += 3) {
      const i0 = atlas.indices[i];
      const i1 = atlas.indices[i + 1];
      const i2 = atlas.indices[i + 2];
      for (const vi of [i0, i1, i2]) {
        expect(vi).toBeGreaterThanOrEqual(0);
        expect(vi).toBeLessThan(atlas.vertexCount);
        const base = vi * 8;
        const y = atlas.vertices[base + 1];
        const nx = atlas.vertices[base + 3];
        const ny = atlas.vertices[base + 4];
        const nz = atlas.vertices[base + 5];
        const nLen = Math.hypot(nx, ny, nz);
        expect(Number.isFinite(y)).toBe(true);
        expect(Number.isFinite(nLen)).toBe(true);
        expect(nLen).toBeCloseTo(1, 3);
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
      const b0 = i0 * 8, b1 = i1 * 8, b2 = i2 * 8;
      const ax = atlas.vertices[b0], ay = atlas.vertices[b0 + 1], az = atlas.vertices[b0 + 2];
      const bx = atlas.vertices[b1], by = atlas.vertices[b1 + 1], bz = atlas.vertices[b1 + 2];
      const cx = atlas.vertices[b2], cy = atlas.vertices[b2 + 1], cz = atlas.vertices[b2 + 2];
      signedVol +=
        (ax * (by * cz - bz * cy) + ay * (bz * cx - bx * cz) + az * (bx * cy - by * cx)) / 6;
    }

    const minAllowedY = range.speciesId >= 5 ? -0.32 : -0.04;
    expect(minY, `${label} species ${range.speciesId} minY`).toBeGreaterThanOrEqual(minAllowedY);
    expect(maxY, `${label} species ${range.speciesId} maxY`).toBeLessThanOrEqual(1.05);
    expect(signedVol, `${label} species ${range.speciesId} outward signedVolume`).toBeGreaterThan(0);
  }
}

describe('createBiomeTreeAtlasMeshes', () => {
  it('builds 7 valid distinct LOD0 and LOD1 biome flora & iceberg meshes', () => {
    const { lod0, lod1 } = createBiomeTreeAtlasMeshes();
    validateAtlas('LOD0', lod0);
    validateAtlas('LOD1', lod1);
  });
});
