import { describe, expect, it } from 'vitest';
import {
  DEFAULT_RECIPES_BY_MORPHOLOGY,
  MORPHOLOGY_ID_MAP,
  SLIDER_SPECS,
  STAGE_ID_MAP,
  VOLUMETRIC_NEBULA_PRESETS,
  WEBB_PALETTES,
  buildFilamentStreamsData,
  buildTileableNebulaNoiseData,
  decodeRecipeHash,
  encodeRecipeHash,
  hexToLinearRgb,
  isRecipeModifiedFromPreset,
  mapGraphicsDetailToNebulaQuality,
  normalizeBlobAnchors,
  resolveStepBudget,
  shuffleMainSeed,
  validateRecipe,
  varyRecipe,
} from './index';

describe('volumetricNebula engine config & noise', () => {
  it('generates deterministic tileable 3D noise with variance across all RGBA channels', () => {
    const a = buildTileableNebulaNoiseData(16, 42);
    const b = buildTileableNebulaNoiseData(16, 42);
    expect(a.length).toBe(16 * 16 * 16 * 4);
    expect(Array.from(a)).toEqual(Array.from(b));

    for (let ch = 0; ch < 4; ch++) {
      let minV = 255;
      let maxV = 0;
      for (let i = ch; i < a.length; i += 4) {
        if (a[i] < minV) minV = a[i];
        if (a[i] > maxV) maxV = a[i];
      }
      expect(maxV - minV).toBeGreaterThan(80);
    }

    let maxEdgeDiff = 0;
    for (let z = 0; z < 16; z++) {
      for (let y = 0; y < 16; y++) {
        const i0 = (z * 16 * 16 + y * 16 + 0) * 4;
        const i1 = (z * 16 * 16 + y * 16 + 15) * 4;
        maxEdgeDiff = Math.max(maxEdgeDiff, Math.abs(a[i0] - a[i1]));
      }
    }
    expect(maxEdgeDiff).toBeLessThan(120);
  });

  it('scales step budgets monotonically from orbit to settled across quality tiers', () => {
    expect(resolveStepBudget('balanced', false)).toBe(120);
    expect(resolveStepBudget('balanced', true)).toBe(220);
    expect(resolveStepBudget('quality', false)).toBe(180);
    expect(resolveStepBudget('quality', true)).toBe(340);
    expect(resolveStepBudget('ultra', false)).toBe(260);
    expect(resolveStepBudget('ultra', true)).toBe(480);
  });

  it('builds deterministic 2D branching filament charts with variance across all channels', () => {
    const a = buildFilamentStreamsData(128, 64, 42);
    const b = buildFilamentStreamsData(128, 64, 42);
    expect(a.length).toBe(128 * 64 * 4);
    expect(Array.from(a)).toEqual(Array.from(b));

    for (let ch = 0; ch < 4; ch++) {
      let maxV = 0;
      for (let i = ch; i < a.length; i += 4) {
        if (a[i] > maxV) maxV = a[i];
      }
      expect(maxV).toBeGreaterThan(80);
    }
  });

  it('maps graphics detail tiers to nebula quality tiers', () => {
    expect(mapGraphicsDetailToNebulaQuality('low')).toBe('balanced');
    expect(mapGraphicsDetailToNebulaQuality('medium')).toBe('balanced');
    expect(mapGraphicsDetailToNebulaQuality('high')).toBe('quality');
    expect(mapGraphicsDetailToNebulaQuality('ultra')).toBe('ultra');
  });

  it('exposes all 7 morphology IDs including sector-hii and galaxy-disk', () => {
    expect(VOLUMETRIC_NEBULA_PRESETS).toHaveLength(5);
    expect(MORPHOLOGY_ID_MAP).toEqual({
      bipolar: 0,
      ring: 1,
      nursery: 2,
      'cats-eye': 3,
      'crab-snr': 4,
      'sector-hii': 5,
      'galaxy-disk': 6,
    });
    expect(STAGE_ID_MAP).toEqual({ source: 0, relit: 1, fine: 2 });
  });

  it('exposes 8 valid Webb HDR palettes and 11 slider specs', () => {
    expect(WEBB_PALETTES).toHaveLength(8);
    expect(SLIDER_SPECS).toHaveLength(11);
    const instant = SLIDER_SPECS.filter((s) => !s.rebake).map((s) => s.key);
    expect(instant).toEqual(['dust', 'excitation', 'filaments']);

    for (const pal of WEBB_PALETTES) {
      for (const hex of [pal.innerColorHex, pal.outerColorHex, pal.accentColorHex, pal.dustColorHex]) {
        const rgb = hexToLinearRgb(hex);
        for (const c of rgb) {
          expect(Number.isFinite(c)).toBe(true);
          expect(c).toBeGreaterThanOrEqual(0);
          expect(c).toBeLessThanOrEqual(1);
        }
      }
    }
  });

  it('validates recipes, respects layer locks, and roundtrips URL hashes', () => {
    const base = DEFAULT_RECIPES_BY_MORPHOLOGY.bipolar;
    expect(isRecipeModifiedFromPreset(base)).toBe(false);

    const locked = { form: true, pulses: false, threads: true, dust: false };
    const shuffled = shuffleMainSeed(base, locked);
    expect(shuffled.layerSeeds.form).toBe(base.layerSeeds.form);
    expect(shuffled.layerSeeds.threads).toBe(base.layerSeeds.threads);
    expect(shuffled.sliders).toEqual(base.sliders);

    const varied = varyRecipe(base, locked);
    expect(varied.layerSeeds.form).toBe(base.layerSeeds.form);
    expect(varied.layerSeeds.threads).toBe(base.layerSeeds.threads);
    expect(isRecipeModifiedFromPreset(varied)).toBe(true);

    const clamped = validateRecipe({
      preset: 'ring',
      seed: -5,
      sliders: { dust: 99, flare: -2 },
      palette: 'copper',
      exposure: 5,
    });
    expect(clamped?.preset).toBe('ring');
    expect(clamped?.sliders.dust).toBe(1);
    expect(clamped?.sliders.flare).toBe(0);
    expect(clamped?.exposure).toBe(2);
    expect(validateRecipe(null)).toBeNull();
    expect(decodeRecipeHash('#recipe=' + 'a'.repeat(20000))).toBeNull();

    const roundtrip = decodeRecipeHash(encodeRecipeHash(varied));
    expect(roundtrip).toEqual(varied);
  });

  it('clamps and pads blob anchors to exactly 4 entries', () => {
    const out = normalizeBlobAnchors([[2, -2, 0.3, 1.5]]);
    expect(out).toHaveLength(4);
    expect(out[0]).toEqual([0.85, -0.85, 0.3, 1]);
    expect(out[1]).toEqual([0, 0, 0, 0]);
  });
});
