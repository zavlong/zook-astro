/**
 * Unified Planetary Surface Display State & Uniform Contracts
 *
 * Matches the target WebGPU compute/fragment uniform layout:
 * - `displayLayer: u32` (`0..4`: Satellite, Biomes, Topography, Temperature, Moisture)
 * - `cloudCoverage: f32` (`0.0..1.0`: unified atmosphere/cloud deck coverage)
 * - `overlayFlags: u32` bitmask (`HEX_TILES = 1 << 0`, `GRID = 1 << 1`)
 */

export type SurfaceDisplayLayer = 0 | 1 | 2 | 3 | 4;

export type SurfaceMapLayerType =
  | 'satellite'
  | 'biomes'
  | 'topography'
  | 'temperature'
  | 'moisture';

export const SURFACE_DISPLAY_LAYER = {
  SATELLITE: 0,
  BIOMES: 1,
  TOPOGRAPHY: 2,
  TEMPERATURE: 3,
  MOISTURE: 4,
} as const satisfies Record<string, SurfaceDisplayLayer>;

export const SURFACE_OVERLAY_FLAGS = {
  NONE: 0,
  HEX_TILES: 1 << 0,
  GRID: 1 << 1,
  CLIMATE_FLOW: 1 << 2,
} as const;

export const SURFACE_DISPLAY_LAYERS: ReadonlyArray<{
  id: SurfaceDisplayLayer;
  key: SurfaceMapLayerType;
  label: string;
}> = [
  { id: SURFACE_DISPLAY_LAYER.SATELLITE, key: 'satellite', label: 'Satellite' },
  { id: SURFACE_DISPLAY_LAYER.BIOMES, key: 'biomes', label: 'Biomes' },
  { id: SURFACE_DISPLAY_LAYER.TOPOGRAPHY, key: 'topography', label: 'Topography' },
  { id: SURFACE_DISPLAY_LAYER.TEMPERATURE, key: 'temperature', label: 'Temperature' },
  { id: SURFACE_DISPLAY_LAYER.MOISTURE, key: 'moisture', label: 'Moisture' },
];

const LAYER_KEY_BY_ID: Record<SurfaceDisplayLayer, SurfaceMapLayerType> = {
  0: 'satellite',
  1: 'biomes',
  2: 'topography',
  3: 'temperature',
  4: 'moisture',
};

const LAYER_ID_BY_KEY: Record<SurfaceMapLayerType, SurfaceDisplayLayer> = {
  satellite: 0,
  biomes: 1,
  topography: 2,
  temperature: 3,
  moisture: 4,
};

export function displayLayerToMapLayer(layer: SurfaceDisplayLayer): SurfaceMapLayerType {
  return LAYER_KEY_BY_ID[layer] ?? 'satellite';
}

export function mapLayerToDisplayLayer(layer: SurfaceMapLayerType): SurfaceDisplayLayer {
  return LAYER_ID_BY_KEY[layer] ?? SURFACE_DISPLAY_LAYER.SATELLITE;
}

export function isBlankNoSurfaceLayer(
  isNoSurface: boolean,
  displayLayer: SurfaceDisplayLayer
): boolean {
  return (
    isNoSurface &&
    (displayLayer === SURFACE_DISPLAY_LAYER.BIOMES ||
      displayLayer === SURFACE_DISPLAY_LAYER.TOPOGRAPHY ||
      displayLayer === SURFACE_DISPLAY_LAYER.MOISTURE)
  );
}

export function hasOverlayFlag(flags: number, flag: number): boolean {
  return ((flags >>> 0) & (flag >>> 0)) !== 0;
}

export function toggleOverlayFlag(flags: number, flag: number): number {
  return ((flags >>> 0) ^ (flag >>> 0)) >>> 0;
}

export function setOverlayFlag(flags: number, flag: number, enabled: boolean): number {
  const f = flags >>> 0;
  const bit = flag >>> 0;
  return (enabled ? f | bit : f & ~bit) >>> 0;
}

export function clampCloudCoverage(value: number): number {
  return Math.max(0, Math.min(1, Number.isFinite(value) ? value : 0));
}

export function defaultCloudCoverageForModel(
  model: { isNoSurface: boolean; cloudOpacity: number } | null | undefined
): number {
  if (!model) return 0;
  return model.isNoSurface ? 1 : clampCloudCoverage(model.cloudOpacity ?? 0);
}
