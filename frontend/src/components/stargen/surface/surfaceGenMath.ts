/**
 * Zook Astro — Planetary Surface Metadata & Palette Helpers (Public Barrel)
 *
 * Stage 4: All 360×180 CPU pixel-grid arrays, RGB-to-biome reverse decoders,
 * and synchronous texel baking helpers have been removed. Rendering is driven
 * directly by the shared WebGPU `RGBA16F` tile atlas (`planetGen/`).
 */

export {
  BIOMES,
  SURFACE_DISPLAY_LAYER,
  SURFACE_DISPLAY_LAYERS,
  SURFACE_OVERLAY_FLAGS,
  clampCloudCoverage,
  computeSurfaceModelCacheKey,
  defaultCloudCoverageForModel,
  displayLayerToMapLayer,
  hasOverlayFlag,
  isBlankNoSurfaceLayer,
  isLavaOceanBiomeId,
  isWaterOceanBiomeId,
  mapLayerToDisplayLayer,
  setOverlayFlag,
  toggleOverlayFlag,
} from './data/surfaceModelData';
export type {
  AtmosphereCloudPalette,
  CrustCompositionPalette,
  FloraPigmentPalette,
  GasGiantStormPalette,
  PlanetarySurfaceModel,
  SolventSeaPalette,
  SurfaceDisplayLayer,
  SurfaceMapLayerType,
  SurfacePointTelemetry,
} from './data/surfaceModelData';

export { derivePlanetarySurfaceVisualPalette } from './generation/surfaceVisualPalette';
export type { PlanetarySurfaceVisualPalette } from './generation/surfaceVisualPalette';

export { derivePlanetarySurfaceMetadata } from './generation/surfaceMetadataBuilder';
export {
  resolveSolidBiomeColorHex,
  resolveGasGiantStormColors,
} from './generation/surfaceMapLayerColors';
