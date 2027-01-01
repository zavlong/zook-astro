import { describe, expect, it } from 'vitest';
import {
  MORPHOLOGY_ID_MAP,
  STAGE_ID_MAP,
  VOLUMETRIC_NEBULA_PRESETS,
  buildTileableNebulaNoiseData,
  hexToLinearRgb,
  mapGraphicsDetailToNebulaQuality,
  normalizeBlobAnchors,
  resolveStepBudget,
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

    // Periodic continuity across x=0 and x=size-1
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
    expect(resolveStepBudget('balanced', false)).toBe(72);
    expect(resolveStepBudget('balanced', true)).toBe(128);
    expect(resolveStepBudget('quality', false)).toBe(96);
    expect(resolveStepBudget('quality', true)).toBe(184);
    expect(resolveStepBudget('ultra', false)).toBe(128);
    expect(resolveStepBudget('ultra', true)).toBe(240);

    for (const q of ['balanced', 'quality', 'ultra'] as const) {
      expect(resolveStepBudget(q, true)).toBeGreaterThan(resolveStepBudget(q, false));
    }
  });

  it('maps graphics detail tiers to nebula quality tiers', () => {
    expect(mapGraphicsDetailToNebulaQuality('low')).toBe('balanced');
    expect(mapGraphicsDetailToNebulaQuality('medium')).toBe('balanced');
    expect(mapGraphicsDetailToNebulaQuality('high')).toBe('quality');
    expect(mapGraphicsDetailToNebulaQuality('ultra')).toBe('ultra');
  });

  it('exposes all 5 presets and valid morphology/stage ID mappings', () => {
    expect(VOLUMETRIC_NEBULA_PRESETS).toHaveLength(5);
    expect(Object.keys(MORPHOLOGY_ID_MAP)).toEqual([
      'bipolar',
      'ring',
      'nursery',
      'cats-eye',
      'crab-snr',
    ]);
    expect(STAGE_ID_MAP).toEqual({ source: 0, relit: 1, fine: 2 });

    for (const preset of VOLUMETRIC_NEBULA_PRESETS) {
      for (const hex of [preset.innerColorHex, preset.outerColorHex, preset.accentColorHex, preset.dustColorHex]) {
        const rgb = hexToLinearRgb(hex);
        for (const c of rgb) {
          expect(Number.isFinite(c)).toBe(true);
          expect(c).toBeGreaterThanOrEqual(0);
          expect(c).toBeLessThanOrEqual(1);
        }
      }
    }
  });

  it('clamps and pads blob anchors to exactly 4 entries', () => {
    const out = normalizeBlobAnchors([[2, -2, 0.3, 1.5]]);
    expect(out).toHaveLength(4);
    expect(out[0]).toEqual([0.85, -0.85, 0.3, 1]);
    expect(out[1]).toEqual([0, 0, 0, 0]);
  });
});
