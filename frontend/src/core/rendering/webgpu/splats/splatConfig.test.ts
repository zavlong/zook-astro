import { describe, expect, it } from 'vitest';
import {
  DEFAULT_GRAPHICS_SETTINGS,
  applyGraphicsPreset,
  packTerrainGraphicsFlags,
  resetGraphicsSettings,
  updateGraphicsSettings,
} from '../../graphicsSettings';
import {
  GROUND_SURFACE_MAX_CAPACITY,
  SOA_BYTES_PER_SPLAT,
  SOA_MAX_SINGLE_BUFFER_BYTES_PER_SPLAT,
  WEBGPU_MAX_SINGLE_BUFFER_MIB,
  formatSplatCount,
  generateGlobeCloudSplatAttributes,
  generateGlobeSurfaceSplatAttributes,
  resolveSplatBudget,
  splatCountToStepIndex,
} from './splatConfig';

describe('splatConfig & graphicsSettings integration', () => {
  it('packs volumetricSplats mode into bits 12 (4096) and 13 (8192) cleanly', () => {
    const offFlags = packTerrainGraphicsFlags({ ...DEFAULT_GRAPHICS_SETTINGS, volumetricSplats: 'off' });
    const hybridFlags = packTerrainGraphicsFlags({ ...DEFAULT_GRAPHICS_SETTINGS, volumetricSplats: 'hybrid' });
    const fullFlags = packTerrainGraphicsFlags({ ...DEFAULT_GRAPHICS_SETTINGS, volumetricSplats: 'full' });

    expect(offFlags & (4096 | 8192)).toBe(0);
    expect(hybridFlags & (4096 | 8192)).toBe(4096);
    expect(fullFlags & (4096 | 8192)).toBe(4096 | 8192);
    expect(hybridFlags & ~(4096 | 8192)).toBe(offFlags);
    expect(fullFlags & ~(4096 | 8192)).toBe(offFlags);
  });

  it('preserves splat mode, count target, size scale, windStrength, and splatDof across quality presets', () => {
    resetGraphicsSettings();
    expect(DEFAULT_GRAPHICS_SETTINGS.windStrength).toBe(1.0);
    expect(DEFAULT_GRAPHICS_SETTINGS.splatDof).toBe(false);

    updateGraphicsSettings({
      volumetricSplats: 'full',
      splatCountTarget: 2_000_000,
      splatSizeScale: 1.25,
      windStrength: 1.45,
      splatDof: true,
    });
    const afterPreset = applyGraphicsPreset('ultra');
    expect(afterPreset.volumetricSplats).toBe('full');
    expect(afterPreset.splatCountTarget).toBe(2_000_000);
    expect(afterPreset.splatSizeScale).toBe(1.25);
    expect(afterPreset.windStrength).toBe(1.45);
    expect(afterPreset.splatDof).toBe(true);

    const clamped = updateGraphicsSettings({
      splatCountTarget: 99_000_000,
      splatSizeScale: 9.0,
      windStrength: 9.0,
    });
    expect(clamped.splatCountTarget).toBe(4_000_000);
    expect(clamped.splatSizeScale).toBe(1.8);
    expect(clamped.windStrength).toBe(1.8);

    const clampedLow = updateGraphicsSettings({ windStrength: -1.0 });
    expect(clampedLow.windStrength).toBe(0.0);

    const reset = resetGraphicsSettings();
    expect(reset.windStrength).toBe(1.0);
    expect(reset.splatDof).toBe(false);
  });

  it('scales SoA 3DGS surface, grass, mist/motes, canopy, cloud, and globe budgets from 100k to 4.0M', () => {
    const low = resolveSplatBudget(
      { terrainDetail: 'high', cloudsQuality: 'high', volumetricSplats: 'full', splatCountTarget: 100_000 },
      'webgpu'
    );
    const mid500k = resolveSplatBudget(
      { terrainDetail: 'high', cloudsQuality: 'high', volumetricSplats: 'full', splatCountTarget: 500_000 },
      'webgpu'
    );
    const high2M = resolveSplatBudget(
      { terrainDetail: 'high', cloudsQuality: 'high', volumetricSplats: 'full', splatCountTarget: 2_000_000 },
      'webgpu'
    );
    const max4M = resolveSplatBudget(
      { terrainDetail: 'high', cloudsQuality: 'high', volumetricSplats: 'full', splatCountTarget: 4_000_000 },
      'webgpu'
    );
    const gl2 = resolveSplatBudget(
      { terrainDetail: 'high', cloudsQuality: 'high', volumetricSplats: 'full', splatCountTarget: 4_000_000 },
      'webgl2'
    );
    const cloudsOff = resolveSplatBudget(
      { terrainDetail: 'high', cloudsQuality: 'off', volumetricSplats: 'full', splatCountTarget: 1_000_000 },
      'webgpu'
    );

    expect(high2M.surfaceSplatBudget).toBe(2_000_000);
    expect(max4M.surfaceSplatBudget).toBe(GROUND_SURFACE_MAX_CAPACITY);
    expect(max4M.terrainSubDiv).toBeGreaterThan(high2M.terrainSubDiv);
    expect(high2M.lod0PuffsPerTree).toBeGreaterThan(low.lod0PuffsPerTree);
    expect(high2M.canopySplatsPerTree).toBe(high2M.lod0PuffsPerTree);

    // Grass blade & atmospheric mist/mote budgets scale monotonically and stay exact multiples of 64.
    expect(low.grassBladeBudget % 64).toBe(0);
    expect(mid500k.grassBladeBudget % 64).toBe(0);
    expect(high2M.grassBladeBudget % 64).toBe(0);
    expect(max4M.grassBladeBudget % 64).toBe(0);
    expect(mid500k.grassBladeBudget).toBeGreaterThan(low.grassBladeBudget);
    expect(high2M.grassBladeBudget).toBeGreaterThan(mid500k.grassBladeBudget);
    expect(max4M.grassBladeBudget).toBeGreaterThan(high2M.grassBladeBudget);
    expect(max4M.grassBladeBudget).toBeLessThanOrEqual(max4M.surfaceSplatBudget * 0.25);

    expect(low.atmoDustSplats % 64).toBe(0);
    expect(max4M.atmoDustSplats % 64).toBe(0);
    expect(max4M.atmoDustSplats).toBeGreaterThan(low.atmoDustSplats);
    expect(gl2.atmoDustSplats).toBeLessThanOrEqual(8_192);

    // Hard WebGPU invariant: every single SoA storage buffer stays strictly <= 128 MiB at 4M splats.
    const maxSingleBufferMiB = (max4M.surfaceSplatBudget * SOA_MAX_SINGLE_BUFFER_BYTES_PER_SPLAT) / (1024 * 1024);
    expect(maxSingleBufferMiB).toBeLessThanOrEqual(WEBGPU_MAX_SINGLE_BUFFER_MIB);
    expect(max4M.vramEstimateMb).toBe(Math.round((max4M.surfaceSplatBudget * SOA_BYTES_PER_SPLAT) / (1024 * 1024)));
    expect(max4M.vramEstimateMb).toBeGreaterThan(high2M.vramEstimateMb);

    expect(max4M.globeCloudSplats).toBe(120_000);
    expect(max4M.globeSurfaceSplats).toBe(450_000);
    expect(gl2.surfaceSplatBudget).toBe(500_000);
    expect(gl2.globeCloudSplats).toBeLessThanOrEqual(20_000);
    expect(gl2.globeCloudSplats).toBeLessThan(max4M.globeCloudSplats);
    expect(gl2.globeSurfaceSplats).toBeLessThanOrEqual(120_000);
    expect(gl2.globeSurfaceSplats).toBeLessThan(max4M.globeSurfaceSplats);
    expect(cloudsOff.groundSkyCloudSplats).toBe(0);
    expect(cloudsOff.globeCloudSplats).toBe(0);
    expect(formatSplatCount(500_000)).toBe('500k');
    expect(formatSplatCount(2_000_000)).toBe('2.0M');
    expect(splatCountToStepIndex(1_000_000)).toBe(3);
  });

  it('generates deterministic unit-normalized Fibonacci cloud and globe surface surfel attributes', () => {
    const a = generateGlobeCloudSplatAttributes(120, 1337);
    const b = generateGlobeCloudSplatAttributes(120, 1337);
    expect(a.centerDir).toEqual(b.centerDir);
    const shells = new Set<number>();
    for (let i = 0; i < 120; i++) {
      expect(Math.hypot(a.centerDir[i * 3], a.centerDir[i * 3 + 1], a.centerDir[i * 3 + 2])).toBeCloseTo(1.0, 4);
      shells.add(a.altScale[i * 4 + 3]);
    }
    expect(shells.size).toBe(3);

    const sa = generateGlobeSurfaceSplatAttributes(200, 42);
    const sb = generateGlobeSurfaceSplatAttributes(200, 42);
    expect(sa.centerDir).toEqual(sb.centerDir);
    expect(sa.surfelMeta).toEqual(sb.surfelMeta);
    for (let i = 0; i < 200; i++) {
      expect(Math.hypot(sa.centerDir[i * 3], sa.centerDir[i * 3 + 1], sa.centerDir[i * 3 + 2])).toBeCloseTo(1.0, 4);
      expect(sa.surfelMeta[i * 4]).toBeGreaterThan(0);
    }
  });
});
