import { describe, expect, it } from 'vitest';
import {
  PBR_FALLBACK_SPECS,
  PBR_LAYER,
  PBR_MATERIAL_NAMES,
  generateRgbaMipChain,
} from './planetaryPbrTextures';

describe('planetaryPbrTextures', () => {
  it('defines 17 unique PBR layers matching material filenames and fallback specs', () => {
    expect(PBR_LAYER.COUNT).toBe(17);
    expect(PBR_MATERIAL_NAMES.length).toBe(PBR_LAYER.COUNT);
    expect(PBR_FALLBACK_SPECS.length).toBe(PBR_LAYER.COUNT);
    expect(new Set(PBR_MATERIAL_NAMES).size).toBe(PBR_LAYER.COUNT);
    expect(PBR_LAYER.BARK_CONIFER).toBe(0);
    expect(PBR_LAYER.BARK_BROADLEAF).toBe(1);
    expect(PBR_LAYER.SOIL_HUMUS).toBe(2);
    expect(PBR_LAYER.SOIL_LITTER).toBe(3);
    expect(PBR_LAYER.ROCK_GRANITE).toBe(4);
    expect(PBR_LAYER.ROCK_BASALT).toBe(5);
    expect(PBR_LAYER.SAND_REGOLITH).toBe(6);
    expect(PBR_LAYER.SNOW_CRUST).toBe(7);
    expect(PBR_LAYER.ROCK_MARTIAN).toBe(8);
    expect(PBR_LAYER.ROCK_SULFUR_VOLC).toBe(9);
    expect(PBR_LAYER.ICE_GLACIAL).toBe(10);
    expect(PBR_LAYER.ASPHALT_ROAD).toBe(11);
    expect(PBR_LAYER.ARCH_CONCRETE).toBe(12);
    expect(PBR_LAYER.ARCH_CURTAINWALL).toBe(13);
    expect(PBR_LAYER.ARCH_ALLOY_METAL).toBe(14);
    expect(PBR_LAYER.DOME_GEODESIC_GLASS).toBe(15);
    expect(PBR_LAYER.ARCH_BIO_CHITIN).toBe(16);

    for (const spec of PBR_FALLBACK_SPECS) {
      expect(spec.albedo.length).toBe(4);
      expect(spec.normal.length).toBe(4);
      for (const c of [...spec.albedo, ...spec.normal]) {
        expect(c).toBeGreaterThanOrEqual(0);
        expect(c).toBeLessThanOrEqual(255);
      }
      expect(spec.normal[2]).toBe(255);
    }
  });

  it('builds a full RGBA8 mip chain down to 1x1 and preserves alpha', () => {
    const size = 8;
    const base = new Uint8Array(size * size * 4);
    for (let i = 0; i < base.length; i += 4) {
      base[i] = 100;
      base[i + 1] = 150;
      base[i + 2] = 200;
      base[i + 3] = 220;
    }
    const mips = generateRgbaMipChain(base, size, false);
    expect(mips.length).toBe(4); // 8, 4, 2, 1
    expect(mips[0].length).toBe(8 * 8 * 4);
    expect(mips[1].length).toBe(4 * 4 * 4);
    expect(mips[2].length).toBe(2 * 2 * 4);
    expect(mips[3].length).toBe(4);
    expect(Array.from(mips[3])).toEqual([100, 150, 200, 220]);
  });

  it('renormalizes tangent-space normal vectors across mip levels', () => {
    const size = 4;
    const base = new Uint8Array(size * size * 4);
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const i = (y * size + x) * 4;
        // Opposing tilted normals average toward +Z; re-normalization keeps unit length.
        const sign = (x + y) % 2 === 0 ? 1 : -1;
        base[i] = Math.round(((sign * 0.65) * 0.5 + 0.5) * 255);
        base[i + 1] = Math.round(((sign * 0.35) * 0.5 + 0.5) * 255);
        base[i + 2] = Math.round(((0.67) * 0.5 + 0.5) * 255);
        base[i + 3] = 190;
      }
    }
    const mips = generateRgbaMipChain(base, size, true);
    expect(mips.length).toBe(3); // 4, 2, 1
    const top = mips[2];
    const nx = top[0] / 127.5 - 1;
    const ny = top[1] / 127.5 - 1;
    const nz = top[2] / 127.5 - 1;
    expect(Math.hypot(nx, ny, nz)).toBeCloseTo(1, 2);
    expect(nz).toBeGreaterThan(0.95);
    expect(top[3]).toBe(190);
  });
});
