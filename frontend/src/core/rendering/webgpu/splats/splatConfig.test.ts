import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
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
  NEBULA_MAX_CAPACITY,
  SOA_BYTES_PER_SPLAT,
  SOA_MAX_SINGLE_BUFFER_BYTES_PER_SPLAT,
  SPLAT_COUNT_STEPS,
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
    expect(DEFAULT_GRAPHICS_SETTINGS.globeVolumetricSplats).toBe('hybrid');

    updateGraphicsSettings({
      volumetricSplats: 'full',
      globeVolumetricSplats: 'full',
      splatCountTarget: 2_000_000,
      splatSizeScale: 1.25,
      windStrength: 1.45,
      splatDof: true,
    });
    const afterPreset = applyGraphicsPreset('ultra');
    expect(afterPreset.volumetricSplats).toBe('full');
    expect(afterPreset.globeVolumetricSplats).toBe('full');
    expect(afterPreset.splatCountTarget).toBe(2_000_000);
    expect(afterPreset.splatSizeScale).toBe(1.25);
    expect(afterPreset.windStrength).toBe(1.45);
    expect(afterPreset.splatDof).toBe(true);

    // Changing globe mode never mutates ground/nebula mode or packed terrain flags.
    const baseFlags = packTerrainGraphicsFlags(afterPreset);
    const afterGlobeOnly = updateGraphicsSettings({ globeVolumetricSplats: 'hybrid' });
    expect(afterGlobeOnly.volumetricSplats).toBe('full');
    expect(afterGlobeOnly.globeVolumetricSplats).toBe('hybrid');
    expect(packTerrainGraphicsFlags(afterGlobeOnly)).toBe(baseFlags);

    const clamped = updateGraphicsSettings({
      splatCountTarget: 99_000_000,
      splatSizeScale: 9.0,
      windStrength: 9.0,
    });
    expect(clamped.splatCountTarget).toBe(20_000_000);
    expect(clamped.splatSizeScale).toBe(1.8);
    expect(clamped.windStrength).toBe(1.8);

    const clampedLow = updateGraphicsSettings({ windStrength: -1.0 });
    expect(clampedLow.windStrength).toBe(0.0);

    const reset = resetGraphicsSettings();
    expect(reset.windStrength).toBe(1.0);
    expect(reset.splatDof).toBe(false);
    expect(reset.globeVolumetricSplats).toBe('hybrid');
  });

  it('scales SoA 3DGS surface, grass, wood, shrub, canopy, dust, cloud, nebula, and globe budgets from 250k to 20.0M', () => {
    expect(SPLAT_COUNT_STEPS).toEqual([
      250_000, 500_000, 1_000_000, 2_000_000, 4_000_000,
      8_000_000, 12_000_000, 16_000_000, 20_000_000,
    ]);
    expect(GROUND_SURFACE_MAX_CAPACITY).toBe(20_000_000);
    expect(GROUND_CLOUD_SORT_MAX_CAPACITY).toBe(32_768);
    expect(GLOBE_CLOUD_MAX_CAPACITY).toBe(450_000);
    expect(NEBULA_MAX_CAPACITY).toBe(1_200_000);

    const low = resolveSplatBudget(
      { terrainDetail: 'low', cloudsQuality: 'high', volumetricSplats: 'full', splatCountTarget: 250_000 },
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
    const high4M = resolveSplatBudget(
      { terrainDetail: 'high', cloudsQuality: 'high', volumetricSplats: 'full', splatCountTarget: 4_000_000 },
      'webgpu'
    );
    const max20MFull = resolveSplatBudget(
      { terrainDetail: 'ultra', cloudsQuality: 'high', volumetricSplats: 'full', splatCountTarget: 20_000_000 },
      'webgpu'
    );
    const max20MHybrid = resolveSplatBudget(
      { terrainDetail: 'ultra', cloudsQuality: 'high', volumetricSplats: 'hybrid', splatCountTarget: 20_000_000 },
      'webgpu'
    );
    const gl2Low = resolveSplatBudget(
      { terrainDetail: 'medium', cloudsQuality: 'high', volumetricSplats: 'full', splatCountTarget: 250_000 },
      'webgl2'
    );
    const gl2 = resolveSplatBudget(
      { terrainDetail: 'high', cloudsQuality: 'high', volumetricSplats: 'full', splatCountTarget: 20_000_000 },
      'webgl2'
    );
    const cloudsOff = resolveSplatBudget(
      { terrainDetail: 'high', cloudsQuality: 'off', volumetricSplats: 'full', splatCountTarget: 4_000_000 },
      'webgpu'
    );

    expect(low.surfaceSplatBudget).toBe(250_000);
    expect(high4M.surfaceSplatBudget).toBe(4_000_000);
    expect(max20MFull.surfaceSplatBudget).toBe(GROUND_SURFACE_MAX_CAPACITY);

    // Terrain subdivision stays cleanly within 2..6 across Rings 0..5 (`5` at `4M`).
    expect(low.terrainSubDiv).toBe(2);
    expect(high4M.terrainSubDiv).toBe(5);
    expect(max20MFull.terrainSubDiv).toBe(6);

    // Micro-leaf LOD0 (900..6,000) & LOD1 (180..480) canopy budgets.
    expect(low.lod0PuffsPerTree).toBe(900);
    expect(max20MFull.lod0PuffsPerTree).toBe(6_000);
    expect(low.lod1PuffsPerTree).toBe(180);
    expect(max20MFull.lod1PuffsPerTree).toBe(480);
    expect(high4M.canopySplatsPerTree).toBe(high4M.lod0PuffsPerTree);

    // All compute-dispatched budgets are exact multiples of 64.
    for (const b of [low, full1M, hybrid1M, high4M, max20MFull, max20MHybrid, gl2Low, gl2]) {
      expect(b.grassBladeBudget % 64).toBe(0);
      expect(b.heroWoodCap % 64).toBe(0);
      expect(b.shrubSplatCap % 64).toBe(0);
      expect(b.atmoDustSplats % 64).toBe(0);
      expect(b.groundSkyCloudSplats % 64).toBe(0);
    }

    // Grass blade / bare-world micro-pebble budgets scale cleanly up to 9.6M ('hybrid') / 7.6M ('full') at 20M.
    expect(hybrid1M.grassBladeBudget).toBeGreaterThan(full1M.grassBladeBudget);
    expect(max20MHybrid.grassBladeBudget).toBe(9_600_000);
    expect(max20MFull.grassBladeBudget).toBe(7_600_000);

    // heroWoodCap & shrubSplatCap strictly 10% of budget (exact multiple of 64).
    expect(low.heroWoodCap).toBe(24_960);
    expect(low.shrubSplatCap).toBe(24_960);
    expect(full1M.heroWoodCap).toBe(99_968);
    expect(full1M.shrubSplatCap).toBe(99_968);
    expect(high4M.heroWoodCap).toBe(400_000);
    expect(high4M.shrubSplatCap).toBe(400_000);
    expect(max20MFull.heroWoodCap).toBe(2_000_000);
    expect(max20MFull.shrubSplatCap).toBe(2_000_000);

    // Volumetric 3DGS nebula budgets: 250k..1.2M WebGPU, 30k..80k WebGL2.
    expect(low.nebulaSplats).toBe(250_000);
    expect(max20MFull.nebulaSplats).toBe(NEBULA_MAX_CAPACITY);
    expect(gl2Low.nebulaSplats).toBe(30_000);
    expect(gl2.nebulaSplats).toBe(80_000);

    // Sweeping ground dust streamers: 8_192..65_536 WebGPU, capped cleanly on WebGL2.
    expect(low.atmoDustSplats).toBe(8_192);
    expect(max20MFull.atmoDustSplats).toBe(65_536);
    expect(gl2.atmoDustSplats).toBeLessThanOrEqual(16_384);

    // Both ground sky clouds and orbital clouds are now True 3D Volumetric Raymarched (0 splats).
    expect(low.groundSkyCloudSplats).toBe(0);
    expect(max20MFull.groundSkyCloudSplats).toBe(0);
    expect(max20MFull.groundSkyCloudSplats).toBeLessThanOrEqual(GROUND_CLOUD_SORT_MAX_CAPACITY);

    // Single storage buffer stays <= 1024 MiB elevated WebGPU limit at 20M (640 MiB).
    const maxSingleBufferMiB = (max20MFull.surfaceSplatBudget * SOA_MAX_SINGLE_BUFFER_BYTES_PER_SPLAT) / (1024 * 1024);
    expect(maxSingleBufferMiB).toBeLessThanOrEqual(1024);
    expect(max20MFull.vramEstimateMb).toBe(Math.round((max20MFull.surfaceSplatBudget * SOA_BYTES_PER_SPLAT) / (1024 * 1024)));
    expect(max20MFull.vramEstimateMb).toBeGreaterThan(high4M.vramEstimateMb);

    // Orbital globe clouds use True 3D Volumetric Raymarching (0 splats); surface surfels remain 120k..900k.
    expect(low.globeCloudSplats).toBe(0);
    expect(max20MFull.globeCloudSplats).toBe(0);
    expect(max20MFull.globeSurfaceSplats).toBe(900_000);
    expect(gl2.surfaceSplatBudget).toBe(500_000);
    expect(gl2Low.globeCloudSplats).toBe(0);
    expect(gl2.globeCloudSplats).toBe(0);
    expect(gl2.globeSurfaceSplats).toBeLessThanOrEqual(120_000);
    expect(gl2.globeSurfaceSplats).toBeLessThan(max20MFull.globeSurfaceSplats);
    expect(cloudsOff.groundSkyCloudSplats).toBe(0);
    expect(cloudsOff.globeCloudSplats).toBe(0);
    expect(formatSplatCount(500_000)).toBe('500k');
    expect(formatSplatCount(20_000_000)).toBe('20.0M');
    expect(splatCountToStepIndex(1_000_000)).toBe(2);
    expect(splatCountToStepIndex(20_000_000)).toBe(8);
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

  it('removes alienFac across flora splats and wires algal mat splat contracts', () => {
    const dir = resolve(process.cwd(), 'src/core/rendering/webgpu/splats');
    const canopy = readFileSync(resolve(dir, 'terrainCanopySurfels.wgsl'), 'utf8');
    const shrub = readFileSync(resolve(dir, 'terrainShrubSplats.wgsl'), 'utf8');
    const grass = readFileSync(resolve(dir, 'terrainGrassSplats.wgsl'), 'utf8');
    const wood = readFileSync(resolve(dir, 'terrainHeroTreeWoodSplats.wgsl'), 'utf8');
    const water = readFileSync(resolve(dir, 'terrainWaterSplats.wgsl'), 'utf8');
    const pipeline = readFileSync(resolve(dir, 'terrainSplatsPipeline.ts'), 'utf8');

    for (const src of [canopy, shrub, grass, wood]) {
      expect(src).not.toContain('alienFac');
    }
    expect(water).toContain('bioFlags: vec4<f32>');
    expect(water).toContain('stormWavesTex');
    expect(water).toContain('160.0');
    expect(water).toContain('seaIceMask');
    expect(water).toContain('freezingK + 12.0');
    expect(water).toContain('emitAlgaePad');
    expect(grass).toContain('se.bioFlags.y');
    expect(grass).toContain('se.bioFlags.x');
    expect(pipeline).toContain('SPLAT_EMIT_UNIFORM_BYTES = 224');
    expect(pipeline).toContain('hasMarineFlora');
    expect(pipeline).toContain('hasMicrobialAlgalMats');
  });
});
