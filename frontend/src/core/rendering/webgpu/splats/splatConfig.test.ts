import { describe, expect, it } from 'vitest';
import {
  DEFAULT_GRAPHICS_SETTINGS,
  applyGraphicsPreset,
  packTerrainGraphicsFlags,
  resetGraphicsSettings,
  updateGraphicsSettings,
} from '../../graphicsSettings';
import {
  GLOBE_CLOUD_MAX_CAPACITY,
  GROUND_CLOUD_SORT_MAX_CAPACITY,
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

  it('scales SoA 3DGS surface, grass, wood, shrub, canopy, cloud, nebula, and globe budgets from 100k to 4.0M', () => {
    expect(GROUND_CLOUD_SORT_MAX_CAPACITY).toBe(98_304);
    expect(GLOBE_CLOUD_MAX_CAPACITY).toBe(260_000);

    const low = resolveSplatBudget(
      { terrainDetail: 'low', cloudsQuality: 'high', volumetricSplats: 'full', splatCountTarget: 100_000 },
      'webgpu'
    );
    const full1M = resolveSplatBudget(
      { terrainDetail: 'high', cloudsQuality: 'high', volumetricSplats: 'full', splatCountTarget: 1_000_000 },
      'webgpu'
    );
    const hybrid1M = resolveSplatBudget(
      { terrainDetail: 'high', cloudsQuality: 'high', volumetricSplats: 'hybrid', splatCountTarget: 1_000_000 },
      'webgpu'
    );
    const high2M = resolveSplatBudget(
      { terrainDetail: 'high', cloudsQuality: 'high', volumetricSplats: 'full', splatCountTarget: 2_000_000 },
      'webgpu'
    );
    const max4MFull = resolveSplatBudget(
      { terrainDetail: 'ultra', cloudsQuality: 'high', volumetricSplats: 'full', splatCountTarget: 4_000_000 },
      'webgpu'
    );
    const max4MHybrid = resolveSplatBudget(
      { terrainDetail: 'ultra', cloudsQuality: 'high', volumetricSplats: 'hybrid', splatCountTarget: 4_000_000 },
      'webgpu'
    );
    const gl2Low = resolveSplatBudget(
      { terrainDetail: 'medium', cloudsQuality: 'high', volumetricSplats: 'full', splatCountTarget: 100_000 },
      'webgl2'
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
    expect(max4MFull.surfaceSplatBudget).toBe(GROUND_SURFACE_MAX_CAPACITY);

    // Terrain subdivision stays cleanly within 2..8 for seamless Rings 0..5.
    expect(low.terrainSubDiv).toBe(2);
    expect(max4MFull.terrainSubDiv).toBe(8);
    expect(max4MFull.terrainSubDiv).toBeGreaterThan(high2M.terrainSubDiv);

    // Aggressive LOD0 (520..1800) & LOD1 (140..320) canopy budgets.
    expect(low.lod0PuffsPerTree).toBe(520);
    expect(max4MFull.lod0PuffsPerTree).toBe(1800);
    expect(low.lod1PuffsPerTree).toBe(140);
    expect(max4MFull.lod1PuffsPerTree).toBe(320);
    expect(high2M.canopySplatsPerTree).toBe(high2M.lod0PuffsPerTree);

    // Aggressive grass budgets: hybrid ~600k @ 1M -> ~2.2M @ 4M; full ~480k @ 1M -> ~1.7M @ 4M; multiples of 64.
    for (const b of [low, full1M, hybrid1M, high2M, max4MFull, max4MHybrid]) {
      expect(b.grassBladeBudget % 64).toBe(0);
      expect(b.heroWoodCap % 64).toBe(0);
      expect(b.shrubSplatCap % 64).toBe(0);
      expect(b.atmoDustSplats % 64).toBe(0);
    }
    expect(hybrid1M.grassBladeBudget).toBeGreaterThanOrEqual(580_000);
    expect(hybrid1M.grassBladeBudget).toBeLessThanOrEqual(680_000);
    expect(max4MHybrid.grassBladeBudget).toBeGreaterThanOrEqual(2_150_000);
    expect(max4MHybrid.grassBladeBudget).toBeLessThanOrEqual(2_200_000);
    expect(full1M.grassBladeBudget).toBeGreaterThanOrEqual(460_000);
    expect(full1M.grassBladeBudget).toBeLessThanOrEqual(540_000);
    expect(max4MFull.grassBladeBudget).toBeGreaterThanOrEqual(1_680_000);
    expect(max4MFull.grassBladeBudget).toBeLessThanOrEqual(1_700_000);
    expect(hybrid1M.grassBladeBudget).toBeGreaterThan(full1M.grassBladeBudget);
    expect(max4MHybrid.grassBladeBudget).toBeGreaterThan(max4MFull.grassBladeBudget);

    // New heroWoodCap (~8%, min 16_384) & shrubSplatCap (~10%, min 24_576).
    expect(low.heroWoodCap).toBe(16_384);
    expect(low.shrubSplatCap).toBe(24_576);
    expect(full1M.heroWoodCap).toBe(80_000);
    expect(full1M.shrubSplatCap).toBe(99_968);
    expect(max4MFull.heroWoodCap).toBe(320_000);
    expect(max4MFull.shrubSplatCap).toBe(400_000);

    // Volumetric 3DGS nebula budgets: 60k..240k WebGPU, 20k..65k WebGL2.
    expect(low.nebulaSplats).toBe(60_000);
    expect(max4MFull.nebulaSplats).toBe(240_000);
    expect(gl2Low.nebulaSplats).toBe(20_000);
    expect(gl2.nebulaSplats).toBe(65_000);

    // Fractal ground sky clouds: 16_384..81_920 capped at GROUND_CLOUD_SORT_MAX_CAPACITY.
    expect(low.groundSkyCloudSplats).toBe(16_384);
    expect(max4MFull.groundSkyCloudSplats).toBe(81_920);
    expect(max4MFull.groundSkyCloudSplats).toBeLessThanOrEqual(GROUND_CLOUD_SORT_MAX_CAPACITY);

    // Atmospheric mist/mote budgets.
    expect(max4MFull.atmoDustSplats).toBeGreaterThan(low.atmoDustSplats);
    expect(gl2.atmoDustSplats).toBeLessThanOrEqual(8_192);

    // Hard WebGPU invariant: every single SoA storage buffer stays strictly <= 128 MiB at 4M splats.
    const maxSingleBufferMiB = (max4MFull.surfaceSplatBudget * SOA_MAX_SINGLE_BUFFER_BYTES_PER_SPLAT) / (1024 * 1024);
    expect(maxSingleBufferMiB).toBeLessThanOrEqual(WEBGPU_MAX_SINGLE_BUFFER_MIB);
    expect(max4MFull.vramEstimateMb).toBe(Math.round((max4MFull.surfaceSplatBudget * SOA_BYTES_PER_SPLAT) / (1024 * 1024)));
    expect(max4MFull.vramEstimateMb).toBeGreaterThan(high2M.vramEstimateMb);

    // 5-deck orbital globe clouds: 60k..260k WebGPU, 12k..36k WebGL2.
    expect(low.globeCloudSplats).toBe(60_000);
    expect(max4MFull.globeCloudSplats).toBe(GLOBE_CLOUD_MAX_CAPACITY);
    expect(max4MFull.globeSurfaceSplats).toBe(450_000);
    expect(gl2.surfaceSplatBudget).toBe(500_000);
    expect(gl2Low.globeCloudSplats).toBe(12_000);
    expect(gl2.globeCloudSplats).toBe(36_000);
    expect(gl2.globeCloudSplats).toBeLessThan(max4MFull.globeCloudSplats);
    expect(gl2.globeSurfaceSplats).toBeLessThanOrEqual(120_000);
    expect(gl2.globeSurfaceSplats).toBeLessThan(max4MFull.globeSurfaceSplats);
    expect(cloudsOff.groundSkyCloudSplats).toBe(0);
    expect(cloudsOff.globeCloudSplats).toBe(0);
    expect(formatSplatCount(500_000)).toBe('500k');
    expect(formatSplatCount(2_000_000)).toBe('2.0M');
    expect(splatCountToStepIndex(1_000_000)).toBe(3);
  });

  it('generates deterministic unit-normalized 5-deck Fibonacci cloud and globe surface surfel attributes', () => {
    const a = generateGlobeCloudSplatAttributes(150, 1337);
    const b = generateGlobeCloudSplatAttributes(150, 1337);
    expect(a.centerDir).toEqual(b.centerDir);
    const shells = new Set<number>();
    for (let i = 0; i < 150; i++) {
      expect(Math.hypot(a.centerDir[i * 3], a.centerDir[i * 3 + 1], a.centerDir[i * 3 + 2])).toBeCloseTo(1.0, 4);
      shells.add(a.altScale[i * 4 + 3]);
    }
    expect(shells.size).toBe(5);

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
