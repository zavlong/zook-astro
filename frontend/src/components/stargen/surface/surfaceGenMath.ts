/**
 * Zook Astro — Browser-Side Surface Canvas / Pixel / Voxel Helpers (Public Barrel)
 *
 * STRANGLER CUTOVER NOTE (Phase 3B -> Stage 4B):
 * - Decomposed into single-purpose modules under `./generation/` and `./rendering/`
 *   so every file stays <= 500 lines while preserving 100% backward-compatible imports
 *   for `voxelChunkWorker.ts`, `planetPortraitRenderer.ts`, `orreryPlanetTextures.ts`,
 *   and `system3DLayoutGen.ts`.
 */

export {
  BIOMES,
  computeSurfaceModelCacheKey,
  getCachedPlanetarySurfaceModel,
  isLavaOceanBiomeId,
  isWaterOceanBiomeId,
} from './data/surfaceModelData';
export type {
  AtmosphereCloudPalette,
  CrustCompositionPalette,
  FloraPigmentPalette,
  GasGiantStormPalette,
  PlanetarySurfaceModel,
  SolventSeaPalette,
  SurfaceMapLayerType,
  SurfacePointTelemetry,
} from './data/surfaceModelData';

export {
  renderSurfaceProjectedGlobeToCanvas,
  pickLatLonFromProjectedGlobe,
} from './rendering/projectedGlobeRenderer';
export type { RenderProjectedGlobeOptions } from './rendering/projectedGlobeRenderer';

export {
  derivePlanetarySurfaceVisualPalette,
} from './generation/surfaceVisualPalette';
export type { PlanetarySurfaceVisualPalette } from './generation/surfaceVisualPalette';

export { generatePlanetarySurfaceModel } from './generation/surfaceModelGenerator';
export {
  resolveSolidBiomeColorHex,
  resolveGasGiantStormColors,
} from './generation/surfaceMapLayerColors';
export {
  evaluateSurfaceMapTexel,
  evaluateSurfaceMapBilinear,
} from './generation/surfaceMapTexelEval';
export { sampleSurfacePoint } from './generation/surfaceMapPointSampler';
