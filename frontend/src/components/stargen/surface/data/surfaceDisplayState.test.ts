import { describe, expect, it } from 'vitest';
import {
  SURFACE_DISPLAY_LAYER,
  SURFACE_DISPLAY_LAYERS,
  SURFACE_OVERLAY_FLAGS,
  clampCloudCoverage,
  defaultCloudCoverageForModel,
  displayLayerToMapLayer,
  hasOverlayFlag,
  isBlankNoSurfaceLayer,
  mapLayerToDisplayLayer,
  setOverlayFlag,
  toggleOverlayFlag,
} from './surfaceDisplayState';

describe('surfaceDisplayState uniform contracts', () => {
  it('defines displayLayer u32 values 0..4 without plates or clouds', () => {
    expect(SURFACE_DISPLAY_LAYER.SATELLITE).toBe(0);
    expect(SURFACE_DISPLAY_LAYER.BIOMES).toBe(1);
    expect(SURFACE_DISPLAY_LAYER.TOPOGRAPHY).toBe(2);
    expect(SURFACE_DISPLAY_LAYER.TEMPERATURE).toBe(3);
    expect(SURFACE_DISPLAY_LAYER.MOISTURE).toBe(4);

    expect(SURFACE_DISPLAY_LAYERS).toHaveLength(5);
    expect(SURFACE_DISPLAY_LAYERS.map((l) => l.id)).toEqual([0, 1, 2, 3, 4]);
    expect(SURFACE_DISPLAY_LAYERS.map((l) => l.key)).toEqual([
      'satellite',
      'biomes',
      'topography',
      'temperature',
      'moisture',
    ]);

    for (const entry of SURFACE_DISPLAY_LAYERS) {
      expect(displayLayerToMapLayer(entry.id)).toBe(entry.key);
      expect(mapLayerToDisplayLayer(entry.key)).toBe(entry.id);
    }
  });

  it('handles overlayFlags u32 bitmask operations cleanly', () => {
    expect(SURFACE_OVERLAY_FLAGS.NONE).toBe(0);
    expect(SURFACE_OVERLAY_FLAGS.HEX_TILES).toBe(1);
    expect(SURFACE_OVERLAY_FLAGS.GRID).toBe(2);
    expect(SURFACE_OVERLAY_FLAGS.CLIMATE_FLOW).toBe(4);

    let flags: number = SURFACE_OVERLAY_FLAGS.NONE;
    expect(hasOverlayFlag(flags, SURFACE_OVERLAY_FLAGS.HEX_TILES)).toBe(false);
    expect(hasOverlayFlag(flags, SURFACE_OVERLAY_FLAGS.GRID)).toBe(false);
    expect(hasOverlayFlag(flags, SURFACE_OVERLAY_FLAGS.CLIMATE_FLOW)).toBe(false);

    flags = toggleOverlayFlag(flags, SURFACE_OVERLAY_FLAGS.HEX_TILES);
    expect(flags).toBe(1);
    expect(hasOverlayFlag(flags, SURFACE_OVERLAY_FLAGS.HEX_TILES)).toBe(true);
    expect(hasOverlayFlag(flags, SURFACE_OVERLAY_FLAGS.GRID)).toBe(false);

    flags = toggleOverlayFlag(flags, SURFACE_OVERLAY_FLAGS.GRID);
    expect(flags).toBe(3);
    expect(hasOverlayFlag(flags, SURFACE_OVERLAY_FLAGS.HEX_TILES)).toBe(true);
    expect(hasOverlayFlag(flags, SURFACE_OVERLAY_FLAGS.GRID)).toBe(true);

    flags = toggleOverlayFlag(flags, SURFACE_OVERLAY_FLAGS.CLIMATE_FLOW);
    expect(flags).toBe(7);
    expect(hasOverlayFlag(flags, SURFACE_OVERLAY_FLAGS.CLIMATE_FLOW)).toBe(true);

    flags = setOverlayFlag(flags, SURFACE_OVERLAY_FLAGS.HEX_TILES, false);
    expect(flags).toBe(6);
    expect(hasOverlayFlag(flags, SURFACE_OVERLAY_FLAGS.HEX_TILES)).toBe(false);
    expect(hasOverlayFlag(flags, SURFACE_OVERLAY_FLAGS.GRID)).toBe(true);

    flags = setOverlayFlag(flags, SURFACE_OVERLAY_FLAGS.CLIMATE_FLOW, false);
    expect(flags).toBe(2);

    flags = setOverlayFlag(flags, SURFACE_OVERLAY_FLAGS.HEX_TILES, true);
    expect(flags).toBe(3);
  });

  it('clamps cloudCoverage f32 values and derives model defaults', () => {
    expect(clampCloudCoverage(-0.5)).toBe(0);
    expect(clampCloudCoverage(0.64)).toBe(0.64);
    expect(clampCloudCoverage(1.8)).toBe(1);
    expect(clampCloudCoverage(Number.NaN)).toBe(0);
    expect(clampCloudCoverage(Number.POSITIVE_INFINITY)).toBe(0);

    expect(defaultCloudCoverageForModel(null)).toBe(0);
    expect(defaultCloudCoverageForModel({ isNoSurface: true, cloudOpacity: 0.2 })).toBe(1);
    expect(defaultCloudCoverageForModel({ isNoSurface: false, cloudOpacity: 0.64 })).toBe(0.64);
  });

  it('identifies blank no-surface layers accurately', () => {
    expect(isBlankNoSurfaceLayer(true, SURFACE_DISPLAY_LAYER.SATELLITE)).toBe(false);
    expect(isBlankNoSurfaceLayer(true, SURFACE_DISPLAY_LAYER.TEMPERATURE)).toBe(false);
    expect(isBlankNoSurfaceLayer(true, SURFACE_DISPLAY_LAYER.BIOMES)).toBe(true);
    expect(isBlankNoSurfaceLayer(true, SURFACE_DISPLAY_LAYER.TOPOGRAPHY)).toBe(true);
    expect(isBlankNoSurfaceLayer(true, SURFACE_DISPLAY_LAYER.MOISTURE)).toBe(true);
    expect(isBlankNoSurfaceLayer(false, SURFACE_DISPLAY_LAYER.BIOMES)).toBe(false);
  });
});
