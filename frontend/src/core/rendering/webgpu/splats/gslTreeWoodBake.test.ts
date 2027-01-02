import { describe, expect, it } from 'vitest';
import {
  TREE_WOOD_SPLATS_PER_ARCH,
  TREE_WOOD_TOTAL_SPLATS,
  bakeTreeWoodTemplates,
} from './gslTreeWoodBake';

function f16ToF32(h: number): number {
  const sign = (h & 0x8000) !== 0 ? -1 : 1;
  const exp = (h >>> 10) & 0x1f;
  const mant = h & 0x03ff;
  if (exp === 0) return sign * Math.pow(2, -14) * (mant / 1024);
  if (exp === 31) return mant === 0 ? sign * Infinity : NaN;
  return sign * Math.pow(2, exp - 15) * (1 + mant / 1024);
}
const unpackLo = (p: number) => f16ToF32(p & 0xffff);
const unpackHi = (p: number) => f16ToF32((p >>> 16) & 0xffff);

describe('gslTreeWoodBake', () => {
  const t0 = performance.now();
  const baked = bakeTreeWoodTemplates();
  const elapsedMs = performance.now() - t0;

  it('produces exact buffer sizes and completes within CI time budget', () => {
    expect(TREE_WOOD_SPLATS_PER_ARCH).toBe(8_192);
    expect(TREE_WOOD_TOTAL_SPLATS).toBe(122_880);
    expect(baked.posMeta.length).toBe(TREE_WOOD_TOTAL_SPLATS * 4);
    expect(baked.attrs.length).toBe(TREE_WOOD_TOTAL_SPLATS * 4);
    expect(elapsedMs).toBeLessThan(2_500);
  });

  it('contains finite positions, valid unit quaternions, and root+bark coverage per archetype', () => {
    const { posMeta, attrs } = baked;
    let bad = 0;
    for (let arch = 0; arch < 15; arch++) {
      const base = arch * TREE_WOOD_SPLATS_PER_ARCH;
      let minY = 1, maxY = 0, mossCount = 0;
      for (let i = 0; i < TREE_WOOD_SPLATS_PER_ARCH; i++) {
        const o = (base + i) * 4;
        const x = posMeta[o], y = posMeta[o + 1], z = posMeta[o + 2], w = posMeta[o + 3];
        if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z) || !Number.isFinite(w)) bad++;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
        if (w > 0) mossCount++;
        const qLen = Math.hypot(unpackLo(attrs[o]), unpackHi(attrs[o]), unpackLo(attrs[o + 1]), unpackHi(attrs[o + 1]));
        if (qLen < 0.98 || qLen > 1.02) bad++;
      }
      expect(minY).toBeLessThan(0.06);
      expect(maxY).toBeGreaterThan(0.32);
      expect(mossCount).toBeGreaterThan(50);
    }
    expect(bad).toBe(0);
  });

  it('is 100% deterministic across repeated calls', () => {
    const second = bakeTreeWoodTemplates();
    let mismatches = 0;
    for (let i = 0; i < baked.posMeta.length; i += 521) {
      if (second.posMeta[i] !== baked.posMeta[i] || second.attrs[i] !== baked.attrs[i]) mismatches++;
    }
    expect(mismatches).toBe(0);
  });
});
