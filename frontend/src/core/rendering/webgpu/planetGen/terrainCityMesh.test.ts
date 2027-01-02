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
    const isGlassShell = label.startsWith('Dome') && range.variantId === 1;
    expect(minY, `${label} var ${range.variantId} minY`).toBeLessThanOrEqual(isGlassShell ? -0.03 : -0.15);
    const minFloor = range.variantId === 19 ? -0.86 : -0.35;
    expect(minY, `${label} var ${range.variantId} minY`).toBeGreaterThanOrEqual(minFloor);
    expect(maxY, `${label} var ${range.variantId} maxY`).toBeLessThanOrEqual(1.02);
  }
}

describe('createProceduralCityAtlasMeshes', () => {
  it('builds 28 valid species/building/rural/port/floating/solar archetypes across LOD0 and LOD1 with foundation plinths', () => {
    const { lod0, lod1 } = createProceduralCityAtlasMeshes();
    expect(CITY_VARIANT_COUNT).toBe(28);
    expect(CITY_MAX_PER_VARIANT).toBeGreaterThanOrEqual(CITY_GRID_DIM * CITY_GRID_DIM);
    expect((CITY_MAX_PER_VARIANT * CITY_INSTANCE_STRIDE) % 256).toBe(0);
    validateCityAtlas('LOD0', lod0, 28);
    validateCityAtlas('LOD1', lod1, 28);
    expect(lod0.indexCount).toBeGreaterThan(lod1.indexCount);
  });

  it('builds valid translucent geodesic dome shells across LOD0 and LOD1 with hollow outer foundation collars', () => {
    const domes = createTranslucentDomeShellMeshes();
    validateCityAtlas('DomeLOD0', domes.lod0, 2);
    validateCityAtlas('DomeLOD1', domes.lod1, 2);
    expect(domes.lod0.indexCount).toBeGreaterThan(domes.lod1.indexCount);

    const fpb = CITY_VERTEX_STRIDE / 4;
    for (const [label, atlas] of [['DomeLOD0', domes.lod0], ['DomeLOD1', domes.lod1]] as const) {
      let metalCount = 0;
      let domeCount = 0;
      let minMetalY = Infinity;
      for (let vi = 0; vi < atlas.vertexCount; vi++) {
        const b = vi * fpb;
        const x = atlas.vertices[b + 0];
        const y = atlas.vertices[b + 1];
        const z = atlas.vertices[b + 2];
        const matTag = atlas.vertices[b + 6];
        const rad = Math.hypot(x, z);

        if (y <= 0.05) {
          expect(rad, `${label} vert ${vi} (y=${y.toFixed(3)}) must stay on perimeter`).toBeGreaterThanOrEqual(0.95);
        }
        if (Math.abs(matTag - 0.75) < 0.02) {
          metalCount++;
          if (y < minMetalY) minMetalY = y;
          expect(rad, `${label} collar vert ${vi} perimeter radius`).toBeGreaterThanOrEqual(0.99);
        } else if (Math.abs(matTag - 0.50) < 0.02) {
          domeCount++;
        }
      }
      expect(metalCount, `${label} should include MAT_METAL foundation collar`).toBeGreaterThan(0);
      expect(domeCount, `${label} should include MAT_DOME glass hemisphere`).toBeGreaterThan(0);
      expect(minMetalY, `${label} collar should sink to <= -0.20`).toBeLessThanOrEqual(-0.20);
    }
  });
});
