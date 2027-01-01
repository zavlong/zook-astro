/**
 * Zook Astro — WebGPU 3D Compute-Baked Volumetric Nebula Engine Exports
 */

export {
  LIGHT_DIM,
  MATTER_DIM,
  MORPHOLOGY_ID_MAP,
  OCC_DIM,
  STAGE_ID_MAP,
  VOLUMETRIC_NEBULA_PRESETS,
  hexToLinearRgb,
  mapGraphicsDetailToNebulaQuality,
  normalizeBlobAnchors,
  resolveStepBudget,
  type NebulaBlobAnchor,
  type VolumetricNebulaMorphology,
  type VolumetricNebulaParams,
  type VolumetricNebulaPhase,
  type VolumetricNebulaPresetSpec,
  type VolumetricNebulaQuality,
  type VolumetricNebulaStage,
  type VolumetricNebulaStatus,
} from './volumetricNebulaTypes';
export {
  buildTileableNebulaNoiseData,
  getSharedNebulaNoiseTexture,
} from './volumetricNebulaNoise';
export {
  buildFilamentStreamsData,
  getCachedStreamsTexture,
  refillStreamsTexture,
} from './volumetricNebulaStreams';
export {
  VolumetricNebulaController,
  type VolumetricNebulaControllerOptions,
} from './volumetricNebulaController';
export {
  VolumetricNebulaBloom,
  type VolumetricNebulaBloomProps,
} from './volumetricNebulaBloom';
export {
  DEFAULT_RECIPES_BY_MORPHOLOGY,
  SLIDER_SPECS,
  WEBB_PALETTES,
  WEBB_PALETTE_MAP,
  cloneRecipe,
  decodeRecipeHash,
  deleteSavedNebula,
  encodeRecipeHash,
  isRecipeModifiedFromPreset,
  loadSavedNebulae,
  resolvePaletteColors,
  saveNebulaVersion,
  shuffleLayerSeed,
  shuffleMainSeed,
  validateRecipe,
  varyRecipe,
  type NebulaCreationSliders,
  type NebulaLayerKey,
  type NebulaLayerLocks,
  type NebulaLayerSeeds,
  type NebulaRecipe,
  type SavedNebulaVersion,
  type SliderSpec,
  type WebbPaletteId,
  type WebbPaletteSpec,
} from './volumetricNebulaRecipes';
export { NebulaCreateDrawer, type NebulaCreateDrawerProps } from './NebulaCreateDrawer';
export { NebulaLibraryModal, type NebulaLibraryModalProps } from './NebulaLibraryModal';
