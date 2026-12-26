import { describe, expect, it } from 'vitest';
import generateTileWgsl from './generateTile.wgsl?raw';
import generateTileMipWgsl from './generateTileMip.wgsl?raw';
import { EARTH_LIKE_PLANET_PARAMS, PLANET_TECTONIC_MODE } from './planetParams';
import {
  TILE_ALLOC_SIZE,
  TILE_GUTTER,
  TILE_INTERIOR_SIZE,
  TILE_JOB_BYTE_LENGTH,
  TILE_JOB_WORD_COUNT,
  TILE_MIP_LEVEL_COUNT,
  TileAtlasAllocator,
  getMipDimension,
  makeTileKey,
  packTileJobs,
} from './tileAtlasAllocator';

describe('TileAtlasAllocator & TileJob packer (Stage 2)', () => {
  it('defines 386x386 guttered tiles with 9 mip levels and 96-byte TileJob stride', () => {
    expect(TILE_INTERIOR_SIZE).toBe(384);
    expect(TILE_GUTTER).toBe(1);
    expect(TILE_ALLOC_SIZE).toBe(386);
    expect(TILE_MIP_LEVEL_COUNT).toBe(9);
    expect(TILE_JOB_WORD_COUNT).toBe(24);
    expect(TILE_JOB_BYTE_LENGTH).toBe(96);

    const dims = Array.from({ length: TILE_MIP_LEVEL_COUNT }, (_, m) =>
      getMipDimension(TILE_ALLOC_SIZE, m)
    );
    expect(dims).toEqual([386, 193, 96, 48, 24, 12, 6, 3, 1]);
  });

  it('performs LRU eviction, protects pinned slots, and releases planets cleanly', () => {
    const alloc = new TileAtlasAllocator(3);
    const k0 = makeTileKey({ planetSeed: 1, face: 0, level: 0, tileX: 0, tileY: 0 });
    const k1 = makeTileKey({ planetSeed: 1, face: 1, level: 0, tileX: 0, tileY: 0 });
    const k2 = makeTileKey({ planetSeed: 2, face: 0, level: 0, tileX: 0, tileY: 0 });
    const k3 = makeTileKey({ planetSeed: 3, face: 0, level: 0, tileX: 0, tileY: 0 });

    const a0 = alloc.acquire(k0);
    const a1 = alloc.acquire(k1);
    const a2 = alloc.acquire(k2);
    expect(a0.hit).toBe(false);
    expect(a1.hit).toBe(false);
    expect(a2.hit).toBe(false);
    expect(new Set([a0.layer, a1.layer, a2.layer]).size).toBe(3);

    // Pin k0 and touch k0; k1 is now the least recently used unpinned slot
    alloc.pin(k0);
    expect(alloc.acquire(k0)).toEqual({ layer: a0.layer, hit: true, evictedKey: null });

    const a3 = alloc.acquire(k3);
    expect(a3.hit).toBe(false);
    expect(a3.evictedKey).toBe(k1);
    expect(a3.layer).toBe(a1.layer);
    expect(alloc.has(k1)).toBe(false);
    expect(alloc.has(k0)).toBe(true);

    // Releasing planet 1 frees pinned k0
    expect(alloc.releasePlanet(1)).toBe(1);
    expect(alloc.stats()).toEqual({ capacity: 3, used: 2, free: 1, pinned: 0 });
  });

  it('packs multi-planet batches without overwriting embedded PlanetParams', () => {
    const pA = { ...EARTH_LIKE_PLANET_PARAMS, planetSeed: 0xdeadbeef, eqTemp: 288.0 };
    const pB = {
      ...EARTH_LIKE_PLANET_PARAMS,
      planetSeed: 0x13579bdf,
      eqTemp: 410.5,
      tectonicMode: PLANET_TECTONIC_MODE.TIDAL_VOLCANIC,
    };

    const packed = packTileJobs([
      { face: 0, level: 0, tileX: 0, tileY: 0, atlasLayer: 2, planet: pA },
      { face: 5, level: 2, tileX: 3, tileY: 1, atlasLayer: 7, planet: pB },
    ]);
    expect(packed.byteLength).toBe(TILE_JOB_BYTE_LENGTH * 2);

    const dv = new DataView(packed);

    // Job 0 header + embedded PlanetParams (base = 0)
    expect(dv.getUint32(0, true)).toBe(0);
    expect(dv.getUint32(4, true)).toBe(0);
    expect(dv.getUint32(16, true)).toBe(2);
    expect(dv.getFloat32(32 + 28, true)).toBeCloseTo(288.0, 5);
    expect(dv.getUint32(32 + 32, true)).toBe(0xdeadbeef);

    // Job 1 header + embedded PlanetParams (base = 96)
    expect(dv.getUint32(96 + 0, true)).toBe(5);
    expect(dv.getUint32(96 + 4, true)).toBe(2);
    expect(dv.getUint32(96 + 8, true)).toBe(3);
    expect(dv.getUint32(96 + 12, true)).toBe(1);
    expect(dv.getUint32(96 + 16, true)).toBe(7);
    expect(dv.getFloat32(96 + 32 + 28, true)).toBeCloseTo(410.5, 5);
    expect(dv.getUint32(96 + 32 + 32, true)).toBe(0x13579bdf);
    expect(dv.getUint32(96 + 32 + 36, true)).toBe(PLANET_TECTONIC_MODE.TIDAL_VOLCANIC);
  });

  it('keeps fused WGSL tile & mip kernels aligned with rgba16float 386x386 layout', () => {
    expect(generateTileWgsl).toMatch(/struct\s+TileJob/);
    expect(generateTileWgsl).toMatch(/texture_storage_2d_array<rgba16float,\s*write>/);
    expect(generateTileWgsl).toMatch(/textureStore\(/);
    expect(generateTileWgsl).toMatch(/386u/);
    expect(generateTileWgsl).toMatch(/384\.0/);
    expect(generateTileMipWgsl).toMatch(/texture_2d_array<f32>/);
    expect(generateTileMipWgsl).toMatch(/texture_storage_2d_array<rgba16float,\s*write>/);
    expect(generateTileMipWgsl).toMatch(/textureLoad\(/);
    expect(generateTileMipWgsl).toMatch(/textureStore\(/);
  });
});
