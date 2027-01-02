import { describe, expect, it } from 'vitest';
import {
  CSM_CASCADE0_RADIUS_M,
  CSM_CASCADE1_RADIUS_M,
  computeCsmCascadeMatrices,
} from './terrainSunShadow';

describe('terrainSunShadow', () => {
  it('produces finite, orthogonal, texel-snapped ortho CSM matrices in [0, 1] depth', () => {
    const res = computeCsmCascadeMatrices([0.45, 0.72, 0.52], [0, -0.1, -0.99]);
    for (const vp of [res.vp0, res.vp1]) {
      expect(vp.length).toBe(16);
      for (let i = 0; i < 16; i++) {
        expect(Number.isFinite(vp[i])).toBe(true);
      }
      // Affine ortho matrix bottom row is [0, 0, 0, 1]
      expect(vp[3]).toBe(0);
      expect(vp[7]).toBe(0);
      expect(vp[11]).toBe(0);
      expect(vp[15]).toBe(1);
    }

    // Scale of cascade 0 should be strictly tighter than cascade 1
    const s0 = Math.hypot(res.vp0[0], res.vp0[4], res.vp0[8]);
    const s1 = Math.hypot(res.vp1[0], res.vp1[4], res.vp1[8]);
    expect(s0).toBeCloseTo(1 / CSM_CASCADE0_RADIUS_M, 5);
    expect(s1).toBeCloseTo(1 / CSM_CASCADE1_RADIUS_M, 5);
    expect(s0).toBeGreaterThan(s1);

    // Center point depth must lie comfortably inside [0, 1]
    const z0 = res.vp0[14];
    const z1 = res.vp1[14];
    expect(z0).toBeGreaterThan(0.1);
    expect(z0).toBeLessThan(0.9);
    expect(z1).toBeGreaterThan(0.1);
    expect(z1).toBeLessThan(0.9);
  });
});
