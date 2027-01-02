import { describe, expect, it } from 'vitest';
import {
  ICEBERG_VARIANT_COUNT,
  PROP_VERTEX_STRIDE,
  ROCK_VARIANT_COUNT,
  createProceduralIcebergAtlasMeshes,
  createProceduralRockAtlasMeshes,
  type PropAtlasMeshData,
} from './terrainRockIceMesh';

function validatePropAtlas(
  label: string,
  atlas: PropAtlasMeshData,
  expectedVariants: number,
  boundsCheck: (variantId: number, minY: number, maxY: number) => void
) {
  const fpb = PROP_VERTEX_STRIDE / 4;
  expect(atlas.variantRanges.length, `${label} variantRanges`).toBe(expectedVariants);
  expect(atlas.vertexCount, `${label} vertexCount`).toBeGreaterThan(0);

  for (const range of atlas.variantRanges) {
    expect(range.indexCount, `${label} v${range.variantId} indexCount`).toBeGreaterThan(0);
    expect(range.indexCount % 3, `${label} v${range.variantId} tris`).toBe(0);
    expect(range.firstIndex + range.indexCount).toBeLessThanOrEqual(atlas.indices.length);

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
        const nLen = Math.hypot(nx, ny, nz);
        expect(Number.isFinite(y)).toBe(true);
        expect(nLen).toBeCloseTo(1, 3);
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
      const b0 = i0 * fpb, b1 = i1 * fpb, b2 = i2 * fpb;
      const ax = atlas.vertices[b0], ay = atlas.vertices[b0 + 1], az = atlas.vertices[b0 + 2];
      const bx = atlas.vertices[b1], by = atlas.vertices[b1 + 1], bz = atlas.vertices[b1 + 2];
      const cx = atlas.vertices[b2], cy = atlas.vertices[b2 + 1], cz = atlas.vertices[b2 + 2];
      signedVol +=
        (ax * (by * cz - bz * cy) + ay * (bz * cx - bx * cz) + az * (bx * cy - by * cx)) / 6;
    }

    boundsCheck(range.variantId, minY, maxY);
    expect(signedVol, `${label} v${range.variantId} outward signedVolume`).toBeGreaterThan(0);
  }
}

describe('terrainRockIceMesh', () => {
  it('builds 4 valid Voronoi+fBm rock variants with flattened bottoms at LOD0 and LOD1', () => {
    const { lod0, lod1 } = createProceduralRockAtlasMeshes();
    const check = (_v: number, minY: number, maxY: number) => {
      expect(minY).toBeGreaterThanOrEqual(-0.75);
      expect(minY).toBeLessThanOrEqual(-0.15);
      expect(maxY).toBeGreaterThanOrEqual(0.35);
    };
    validatePropAtlas('Rock LOD0', lod0, ROCK_VARIANT_COUNT, check);
    validatePropAtlas('Rock LOD1', lod1, ROCK_VARIANT_COUNT, check);
    expect(lod1.indexCount).toBeLessThan(lod0.indexCount);
  }, 15_000);

  it('builds 4 smooth subdivided iceberg variants with deep tapered underwater keels', () => {
    const { lod0, lod1 } = createProceduralIcebergAtlasMeshes();
    const check = (_v: number, minY: number, maxY: number) => {
      expect(minY).toBeLessThanOrEqual(-1.25);
      expect(maxY).toBeGreaterThanOrEqual(0.65);
    };
    validatePropAtlas('Iceberg LOD0', lod0, ICEBERG_VARIANT_COUNT, check);
    validatePropAtlas('Iceberg LOD1', lod1, ICEBERG_VARIANT_COUNT, check);
    expect(lod1.indexCount).toBeLessThan(lod0.indexCount);
  }, 15_000);
});
