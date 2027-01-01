import { describe, expect, it } from 'vitest';
import {
  DEFAULT_GRAPHICS_SETTINGS,
  applyGraphicsPreset,
  packTerrainGraphicsFlags,
  resetGraphicsSettings,
  updateGraphicsSettings,
} from '../../graphicsSettings';
import {
  generateGlobeCloudSplatAttributes,
  resolveSplatBudget,
} from './splatConfig';

describe('splatConfig & graphicsSettings integration', () => {
  it('packs volumetricSplats hybrid flag into bit 12 (4096) without disturbing existing bits', () => {
    const offFlags = packTerrainGraphicsFlags({
      ...DEFAULT_GRAPHICS_SETTINGS,
      volumetricSplats: 'off',
    });
    const hybridFlags = packTerrainGraphicsFlags({
      ...DEFAULT_GRAPHICS_SETTINGS,
      volumetricSplats: 'hybrid',
    });

    expect((offFlags & 4096) === 0).toBe(true);
    expect((hybridFlags & 4096) !== 0).toBe(true);
    expect(hybridFlags & ~4096).toBe(offFlags);
  });

  it('preserves volumetricSplats mode when switching quality presets', () => {
    resetGraphicsSettings();
    updateGraphicsSettings({ volumetricSplats: 'hybrid' });
    const afterPreset = applyGraphicsPreset('ultra');
    expect(afterPreset.volumetricSplats).toBe('hybrid');
    expect(afterPreset.preset).toBe('ultra');
    resetGraphicsSettings();
  });

  it('computes adaptive WebGPU vs WebGL2 budgets and zeroes clouds when cloudsQuality is off', () => {
    const webgpuHigh = resolveSplatBudget(
      { terrainDetail: 'high', cloudsQuality: 'high', volumetricSplats: 'hybrid' },
      'webgpu'
    );
    const webgl2High = resolveSplatBudget(
      { terrainDetail: 'high', cloudsQuality: 'high', volumetricSplats: 'hybrid' },
      'webgl2'
    );
    const webgpuCloudsOff = resolveSplatBudget(
      { terrainDetail: 'high', cloudsQuality: 'off', volumetricSplats: 'hybrid' },
      'webgpu'
    );

    expect(webgpuHigh.groundSortCapacity).toBe(65536);
    expect(webgpuHigh.groundSortCapacity & (webgpuHigh.groundSortCapacity - 1)).toBe(0);
    expect(webgpuHigh.globeCloudSplats).toBe(28000);
    expect(webgl2High.globeCloudSplats).toBe(10000);
    expect(webgl2High.globeCloudSplats).toBeLessThan(webgpuHigh.globeCloudSplats);
    expect(webgpuCloudsOff.groundSkyCloudSplats).toBe(0);
    expect(webgpuCloudsOff.globeCloudSplats).toBe(0);
    expect(webgpuCloudsOff.orreryCloudSplats).toBe(0);
  });

  it('generates deterministic unit-normalized Fibonacci cloud attributes across 3 shells', () => {
    const a = generateGlobeCloudSplatAttributes(120, 1337);
    const b = generateGlobeCloudSplatAttributes(120, 1337);
    expect(a.centerDir).toEqual(b.centerDir);
    expect(a.altScale).toEqual(b.altScale);
    expect(a.splatSeed).toEqual(b.splatSeed);

    const shells = new Set<number>();
    for (let i = 0; i < 120; i++) {
      const x = a.centerDir[i * 3];
      const y = a.centerDir[i * 3 + 1];
      const z = a.centerDir[i * 3 + 2];
      const len = Math.hypot(x, y, z);
      expect(len).toBeCloseTo(1.0, 4);
      shells.add(a.altScale[i * 4 + 3]);
    }
    expect(shells.size).toBe(3);
  });
});
