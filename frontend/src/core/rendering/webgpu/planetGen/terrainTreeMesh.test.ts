import { describe, expect, it } from 'vitest';
import {
  TREE_ARCHETYPE_COUNT,
  TREE_VERTEX_STRIDE,
  createBiomeTreeAtlasMeshes,
  type BiomeTreeAtlasMeshData,
} from './terrainTreeMesh';

function validateAtlas(label: string, atlas: BiomeTreeAtlasMeshData, checkVolume: boolean) {
  const fpb = TREE_VERTEX_STRIDE / 4;
  expect(atlas.speciesRanges.length, `${label} speciesRanges length`).toBe(TREE_ARCHETYPE_COUNT);
  expect(atlas.vertexCount, `${label} vertexCount`).toBeGreaterThan(0);

  for (const range of atlas.speciesRanges) {
    expect(range.indexCount, `${label} arch ${range.speciesId} indexCount`).toBeGreaterThan(0);
    expect(range.indexCount % 3, `${label} arch ${range.speciesId} triangles`).toBe(0);
    expect(
      range.firstIndex + range.indexCount,
      `${label} arch ${range.speciesId} index bounds`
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
        const base = vi * fpb;
        const y = atlas.vertices[base + 1];
        const nx = atlas.vertices[base + 3];
        const ny = atlas.vertices[base + 4];
        const nz = atlas.vertices[base + 5];
        const u = atlas.vertices[base + 8];
        const v = atlas.vertices[base + 9];
        const nLen = Math.hypot(nx, ny, nz);
        expect(Number.isFinite(y)).toBe(true);
        expect(nLen).toBeCloseTo(1, 3);
        expect(u).toBeGreaterThanOrEqual(0);
        expect(u).toBeLessThanOrEqual(1);
        expect(v).toBeGreaterThanOrEqual(0);
        expect(v).toBeLessThanOrEqual(1);
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
      if (checkVolume) {
        const b0 = i0 * fpb, b1 = i1 * fpb, b2 = i2 * fpb;
        const ax = atlas.vertices[b0], ay = atlas.vertices[b0 + 1], az = atlas.vertices[b0 + 2];
        const bx = atlas.vertices[b1], by = atlas.vertices[b1 + 1], bz = atlas.vertices[b1 + 2];
        const cx = atlas.vertices[b2], cy = atlas.vertices[b2 + 1], cz = atlas.vertices[b2 + 2];
        signedVol +=
          (ax * (by * cz - bz * cy) + ay * (bz * cx - bx * cz) + az * (bx * cy - by * cx)) / 6;
      }
    }

    expect(minY, `${label} arch ${range.speciesId} minY`).toBeGreaterThanOrEqual(-0.04);
    expect(maxY, `${label} arch ${range.speciesId} maxY`).toBeLessThanOrEqual(1.05);
    if (checkVolume) {
      expect(signedVol, `${label} arch ${range.speciesId} outward signedVolume`).toBeGreaterThan(0);
    }
  }
}

describe('createBiomeTreeAtlasMeshes', () => {
  it('builds 15 valid biome tree archetypes across LOD0 (leaf cards), LOD1 (simplified leaf cards), and LOD2 (grounded impostors)', () => {
    const { lod0, lod1, lod2 } = createBiomeTreeAtlasMeshes();
    validateAtlas('LOD0', lod0, false);
    validateAtlas('LOD1', lod1, false);
    validateAtlas('LOD2', lod2, true);
    expect(lod0.indexCount).toBeGreaterThan(lod1.indexCount);
    // Ensure shrubland (archetypes 12..14) stays grounded at y <= 0.04 on LOD2 (no floating UFOs)
    const fpb = TREE_VERTEX_STRIDE / 4;
    for (let arch = 12; arch <= 14; arch++) {
      const r = lod2.speciesRanges[arch];
      let minY = Infinity;
      for (let i = r.firstIndex; i < r.firstIndex + r.indexCount; i++) {
        minY = Math.min(minY, lod2.vertices[lod2.indices[i] * fpb + 1]);
      }
      expect(minY, `Shrubland LOD2 arch ${arch} grounded minY`).toBeLessThanOrEqual(0.04);
    }
  }, 20_000);
});
