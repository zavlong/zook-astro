import { describe, expect, it } from 'vitest';
import {
  CITY_GRID_DIM,
  CITY_INSTANCE_STRIDE,
  CITY_MAX_PER_VARIANT,
  CITY_VARIANT_COUNT,
  CITY_VERTEX_STRIDE,
  createProceduralCityAtlasMeshes,
  createTranslucentDomeShellMeshes,
  type CityAtlasMeshData,
} from './terrainCityMesh';

function validateCityAtlas(label: string, atlas: CityAtlasMeshData, expectedVariants: number) {
  const fpb = CITY_VERTEX_STRIDE / 4;
  expect(atlas.variantRanges.length, `${label} variantRanges length`).toBe(expectedVariants);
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
      expect(Number.isFinite(y)).toBe(true);
      expect(nLen).toBeCloseTo(1, 3);
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
    expect(minY, `${label} var ${range.variantId} minY`).toBeLessThanOrEqual(-0.15);
    const minFloor =
      range.variantId === 44 || range.variantId === 45 || (range.variantId >= 48 && range.variantId <= 50)
        ? -1.90
        : range.variantId === 19 || range.variantId >= 28
          ? -0.86
          : -0.35;
    expect(minY, `${label} var ${range.variantId} minY`).toBeGreaterThanOrEqual(minFloor);
    expect(maxY, `${label} var ${range.variantId} maxY`).toBeLessThanOrEqual(1.05);
  }
}

describe('createProceduralCityAtlasMeshes', () => {
  it('builds 54 species/building/rural/port/floating/solar/landmark/bridge/tunnel/pylon/oxygen/tube/outpost archetypes across LOD0 and LOD1 with foundation plinths', () => {
    const { lod0, lod1 } = createProceduralCityAtlasMeshes();
    expect(CITY_VARIANT_COUNT).toBe(54);
    expect(CITY_MAX_PER_VARIANT).toBeGreaterThanOrEqual(CITY_GRID_DIM * CITY_GRID_DIM);
    expect((CITY_MAX_PER_VARIANT * CITY_INSTANCE_STRIDE) % 256).toBe(0);
    validateCityAtlas('LOD0', lod0, 54);
    validateCityAtlas('LOD1', lod1, 54);
    expect(lod0.indexCount).toBeGreaterThan(lod1.indexCount);
  }, 15_000);

  it('builds valid translucent geodesic dome shells across LOD0 and LOD1 with sunk anchor collars', () => {
    const domes = createTranslucentDomeShellMeshes();
    validateCityAtlas('DomeLOD0', domes.lod0, 1);
    validateCityAtlas('DomeLOD1', domes.lod1, 1);
    expect(domes.lod0.indexCount).toBeGreaterThan(domes.lod1.indexCount);
  });
});
