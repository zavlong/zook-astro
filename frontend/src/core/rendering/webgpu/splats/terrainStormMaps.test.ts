import { describe, expect, it } from 'vitest';
import {
  GUST_SIZE,
  WAVE_SIZE,
  bakeNoise,
  bakeWaves,
  paintGustSlice,
} from './terrainStormMaps';

describe('terrainStormMaps', () => {
  it('bakes deterministic, smoothly tiling 4-channel noise with variance in every channel', () => {
    const a = bakeNoise(128, 16, 3);
    const b = bakeNoise(128, 16, 3);
    expect(a.length).toBe(128 * 128 * 4);
    expect(a).toEqual(b);

    const mins = [255, 255, 255, 255];
    const maxs = [0, 0, 0, 0];
    for (let i = 0; i < a.length; i += 4) {
      for (let c = 0; c < 4; c++) {
        const v = a[i + c];
        if (v < mins[c]) mins[c] = v;
        if (v > maxs[c]) maxs[c] = v;
      }
    }
    for (let c = 0; c < 4; c++) {
      expect(maxs[c] - mins[c]).toBeGreaterThan(60);
    }

    // Tile edge continuity: average step across wrap seam matches interior smoothness.
    let seamSum = 0;
    for (let y = 0; y < 128; y++) {
      seamSum += Math.abs(a[(y * 128) * 4] - a[(y * 128 + 127) * 4]);
    }
    expect(seamSum / 128).toBeLessThan(20);
  });

  it('paints deterministic 3D gust slices modulated around neutral 128', () => {
    const s1 = new Uint8ClampedArray(GUST_SIZE * GUST_SIZE);
    const s2 = new Uint8ClampedArray(GUST_SIZE * GUST_SIZE);
    paintGustSlice(s1, 10, 0x12345);
    paintGustSlice(s2, 10, 0x12345);
    expect(s1).toEqual(s2);

    let minV = 255;
    let maxV = 0;
    for (let i = 0; i < s1.length; i++) {
      if (s1[i] < minV) minV = s1[i];
      if (s1[i] > maxV) maxV = s1[i];
    }
    expect(minV).toBeLessThan(100);
    expect(maxV).toBeGreaterThan(156);
  });

  it('bakes 512x512 spectral wave packets & slope maps with strong contrast quickly', () => {
    const t0 = performance.now();
    const { waves, slopes } = bakeWaves();
    const ms = performance.now() - t0;

    expect(waves.length).toBe(WAVE_SIZE * WAVE_SIZE * 4);
    expect(slopes.length).toBe(WAVE_SIZE * WAVE_SIZE * 4);
    expect(ms).toBeLessThan(3_000);

    let wMin = 255, wMax = 0, sMin = 255, sMax = 0;
    for (let i = 0; i < waves.length; i += 16) {
      if (waves[i] < wMin) wMin = waves[i];
      if (waves[i] > wMax) wMax = waves[i];
      if (slopes[i] < sMin) sMin = slopes[i];
      if (slopes[i] > sMax) sMax = slopes[i];
    }
    expect(wMax - wMin).toBeGreaterThan(80);
    expect(sMax - sMin).toBeGreaterThan(80);
  });
});
