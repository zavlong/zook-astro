import { describe, expect, it } from 'vitest';
import samplePlanetWgsl from './samplePlanet.wgsl?raw';
import {
  DEFAULT_MAX_ELEVATION_METERS,
  EARTH_LIKE_PLANET_PARAMS,
  PLANET_PARAMS_BYTE_LENGTH,
  PLANET_PARAMS_OFFSETS,
  PLANET_PARAMS_WORD_COUNT,
  PLANET_TECTONIC_MODE,
  SHARED_PLANET_PARAMS_BUFFER,
  createPlanetParamsBuffer,
  derivePlanetSeed,
  packPlanetParams,
} from './planetParams';

describe('PlanetParams 64-byte uniform layout & packer', () => {
  it('enforces exact 64-byte (4 x 16-byte) layout and offsets', () => {
    expect(PLANET_PARAMS_BYTE_LENGTH).toBe(64);
    expect(PLANET_PARAMS_WORD_COUNT).toBe(16);
    expect(PLANET_PARAMS_BYTE_LENGTH % 16).toBe(0);

    expect(PLANET_PARAMS_OFFSETS).toEqual({
      spinAxisX: 0,
      spinAxisY: 4,
      spinAxisZ: 8,
      gravity: 12,
      seaLevel: 16,
      obliquity: 20,
      rotationBands: 24,
      eqTemp: 28,
      planetSeed: 32,
      tectonicMode: 36,
      continentScale: 40,
      ridgeStrength: 44,
      moistureBias: 48,
      lapseRate: 52,
      craterDensity: 56,
      maxElevationMeters: 60,
    });
  });

  it('packs every field at exact little-endian byte offsets including high-bit u32 planetSeed', () => {
    const out = createPlanetParamsBuffer();
    const seed = 0xdeadbeef; // 3735928559 (> 2^31 - 1, catches signed int32 truncation)
    const ret = packPlanetParams(
      {
        spinAxis: [0, 3, 4],
        gravity: 1.35,
        seaLevel: 0.42,
        obliquity: 0.4091,
        rotationBands: 3.0,
        eqTemp: 291.5,
        planetSeed: seed,
        tectonicMode: PLANET_TECTONIC_MODE.TIDAL_VOLCANIC,
        continentScale: 2.25,
        ridgeStrength: 0.78,
        moistureBias: -0.15,
        lapseRate: 61.25,
        craterDensity: 0.72,
        maxElevationMeters: 26500,
      },
      out
    );

    expect(ret).toBe(out.buffer);
    const dv = new DataView(ret);

    // Block 0 (0..15)
    expect(dv.getFloat32(0, true)).toBeCloseTo(0, 6);
    expect(dv.getFloat32(4, true)).toBeCloseTo(0.6, 6);
    expect(dv.getFloat32(8, true)).toBeCloseTo(0.8, 6);
    expect(dv.getFloat32(12, true)).toBeCloseTo(1.35, 6);

    // Block 1 (16..31)
    expect(dv.getFloat32(16, true)).toBeCloseTo(0.42, 6);
    expect(dv.getFloat32(20, true)).toBeCloseTo(0.4091, 6);
    expect(dv.getFloat32(24, true)).toBeCloseTo(3.0, 6);
    expect(dv.getFloat32(28, true)).toBeCloseTo(291.5, 6);

    // Block 2 (32..47)
    expect(dv.getUint32(32, true)).toBe(0xdeadbeef);
    expect(out.u32[8]).toBe(0xdeadbeef);
    expect(dv.getUint32(36, true)).toBe(PLANET_TECTONIC_MODE.TIDAL_VOLCANIC);
    expect(out.u32[9]).toBe(3);
    expect(dv.getFloat32(40, true)).toBeCloseTo(2.25, 6);
    expect(dv.getFloat32(44, true)).toBeCloseTo(0.78, 6);

    // Block 3 (48..63)
    expect(dv.getFloat32(48, true)).toBeCloseTo(-0.15, 6);
    expect(dv.getFloat32(52, true)).toBeCloseTo(61.25, 6);
    expect(dv.getFloat32(56, true)).toBeCloseTo(0.72, 6);
    expect(dv.getFloat32(60, true)).toBeCloseTo(26500, 3);

    // Defaults craterDensity to 0 and maxElevationMeters to DEFAULT_MAX_ELEVATION_METERS when omitted
    const omitted = packPlanetParams({
      ...EARTH_LIKE_PLANET_PARAMS,
      craterDensity: undefined,
      maxElevationMeters: undefined,
    });
    expect(new DataView(omitted).getFloat32(56, true)).toBe(0);
    expect(new DataView(omitted).getFloat32(60, true)).toBeCloseTo(DEFAULT_MAX_ELEVATION_METERS, 3);
  });

  it('reuses default shared 64-byte buffer and normalizes degenerate spinAxis to [0, 1, 0]', () => {
    const first = packPlanetParams({ ...EARTH_LIKE_PLANET_PARAMS, spinAxis: [0, 0, 0] });
    const second = packPlanetParams({ ...EARTH_LIKE_PLANET_PARAMS, eqTemp: 310 });
    expect(first).toBe(SHARED_PLANET_PARAMS_BUFFER.buffer);
    expect(second).toBe(SHARED_PLANET_PARAMS_BUFFER.buffer);
    expect(SHARED_PLANET_PARAMS_BUFFER.f32[0]).toBe(0);
    expect(SHARED_PLANET_PARAMS_BUFFER.f32[1]).toBe(1);
    expect(SHARED_PLANET_PARAMS_BUFFER.f32[2]).toBe(0);
    expect(SHARED_PLANET_PARAMS_BUFFER.f32[7]).toBe(310);

    expect(() => packPlanetParams(EARTH_LIKE_PLANET_PARAMS, new ArrayBuffer(32))).toThrow(RangeError);
  });

  it('derives deterministic unsigned 32-bit planet seeds', () => {
    const s1 = derivePlanetSeed(42, 0);
    const s2 = derivePlanetSeed(42, 0);
    const s3 = derivePlanetSeed(42, 1);
    expect(s1).toBe(s2);
    expect(s1).not.toBe(s3);
    expect(s1).toBeGreaterThanOrEqual(0);
    expect(s1).toBeLessThanOrEqual(0xffffffff);
    expect(Number.isInteger(s1)).toBe(true);
  });

  it('keeps WGSL struct fields and samplePlanet signature in strict alignment', () => {
    const structMatch = samplePlanetWgsl.match(/struct\s+PlanetParams\s*\{([\s\S]*?)\};/);
    expect(structMatch).not.toBeNull();
    const fields = Array.from(structMatch![1].matchAll(/^\s*([A-Za-z0-9_]+)\s*:\s*([^,\r\n]+),/gm)).map(
      (m) => `${m[1]}:${m[2].replace(/\s+/g, '')}`
    );

    expect(fields).toEqual([
      'spinAxis:vec3<f32>',
      'gravity:f32',
      'seaLevel:f32',
      'obliquity:f32',
      'rotationBands:f32',
      'eqTemp:f32',
      'planetSeed:u32',
      'tectonicMode:u32',
      'continentScale:f32',
      'ridgeStrength:f32',
      'moistureBias:f32',
      'lapseRate:f32',
      'craterDensity:f32',
      'maxElevationMeters:f32',
    ]);

    expect(samplePlanetWgsl).toMatch(
      /fn\s+samplePlanet\s*\(\s*dir\s*:\s*vec3<f32>\s*,\s*p\s*:\s*PlanetParams\s*\)\s*->\s*vec4<f32>/
    );
  });
});
