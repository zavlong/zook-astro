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
  VolumetricNebulaController,
  type VolumetricNebulaControllerOptions,
} from './volumetricNebulaController';
export {
  VolumetricNebulaBloom,
  type VolumetricNebulaBloomProps,
} from './volumetricNebulaBloom';
