import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  CITY_PBR_FALLBACK_SPECS,
  CITY_PBR_LAYER,
  CITY_PBR_MATERIAL_NAMES,
  CITY_PBR_MIP_COUNT,
  CITY_PBR_TEX_SIZE,
} from './cityPbrTextures';

describe('cityPbrTextures', () => {
  it('defines 10 architectural layers at 1024px with full mip pyramid', () => {
    expect(CITY_PBR_TEX_SIZE).toBe(1024);
    expect(CITY_PBR_MIP_COUNT).toBe(11);
    expect(CITY_PBR_LAYER.COUNT).toBe(10);
    expect(CITY_PBR_MATERIAL_NAMES).toHaveLength(CITY_PBR_LAYER.COUNT);
    expect(CITY_PBR_FALLBACK_SPECS).toHaveLength(CITY_PBR_LAYER.COUNT);
  });

  it('has matching seamless albedo and normal WebP assets on disk for every layer', () => {
    const cityDir = resolve(process.cwd(), 'public/textures/city');
    for (const name of CITY_PBR_MATERIAL_NAMES) {
      expect(existsSync(resolve(cityDir, `${name}_albedo.webp`))).toBe(true);
      expect(existsSync(resolve(cityDir, `${name}_nrm.webp`))).toBe(true);
    }
  });
});
