/**
 * Zook Astro — Shared WebGPU (`three/webgpu` + `three/tsl`) Rendering Library
 *
 * Clean barrel export for Stage 4B 3D scene cutovers.
 */

// `@types/three@0.174` typo-exports `highPrecisionModelViewMatrix` in `Three.TSL.d.ts`
// even though runtime `three/tsl` exports `highpModelViewMatrix`.
declare module 'three/tsl' {
  export const highpModelViewMatrix: typeof import('three/tsl').highpModelNormalViewMatrix;
}

export {
  createWebGPURenderer,
  createR3FWebGPUGLFactory,
  configureHighPrecisionModelView,
  patchWebGPUAttributeDisposal,
  detectWebGPUSupport,
  resolveRendererBackend,
  useGpuBackend,
  getGpuBackendInfo,
  setGpuBackendInfo,
  resetGpuBackendInfo,
  subscribeGpuBackend,
  recordGpuFrame,
  getGpuFps,
  useGpuFps,
  resetGpuFps,
  getDefaultPixelRatio,
  DEFAULT_MAX_DPR,
  type GpuBackendKind,
  type GpuBackendInfo,
  type GpuFpsSnapshot,
  type CreateWebGPURendererOptions,
  type ManagedWebGPURenderer,
  type R3FWebGPUFactoryOptions,
} from './createWebGPURenderer';

export { WebGPUCanvas, type WebGPUCanvasProps } from './WebGPUCanvas';

export {
  createTSLZoneRingMaterial,
  type TSLZoneRingOptions,
  type TSLZoneRingHandle,
} from './tslZoneRings';

export {
  tslHash21,
  tslHash31,
  tslValueNoise2D,
  tslValueNoise3D,
  tslFbm2D,
  tslFbm2D5,
  tslFbm3D,
  tslFbm3D3,
  tslSimplex3D,
  type TSLNode,
} from './tslNoise';

export {
  PROCEDURAL_NOISE_TEXTURE,
  sampleSphereNoise,
} from './tslProceduralNoiseTex';

export {
  createInstancedStarfield,
  type StarfieldSpriteStyle,
  type InstancedStarfieldOptions,
  type InstancedStarfieldUniforms,
  type InstancedStarfieldResult,
} from './instancedStarfield';

export {
  createTSLStarMaterial,
  createTSLOrreryStarMaterial,
  createTSLBrownDwarfMaterial,
  createTSLStarCoronaMaterial,
  type TSLStarMaterialOptions,
  type TSLStarMaterialHandle,
  type TSLBrownDwarfOptions,
} from './tslStarMaterial';

export {
  createTSLPlanetMaterial,
  createTSLPlanetAtmosphereMaterial,
  createTSLPlanetRingMaterial,
  createTSLCityLightsShellMaterial,
  DUMMY_PLANET_DIFFUSE_TEX,
  DUMMY_PLANET_SPECULAR_TEX,
  DUMMY_PLANET_CLOUD_TEX,
  DUMMY_PLANET_NIGHT_TEX,
  type TSLPlanetMaterialOptions,
  type TSLPlanetMaterialHandle,
} from './tslPlanetMaterial';

export {
  createTSLCloudBillboardGeometry,
  createTSLGasCloudMaterial,
  createTSLDustCloudMaterial,
  type TSLCloudMaterialHandle,
} from './tslCloudBillboard';

export {
  createTSLBlackHoleLensedMaterial,
  createTSLBlackHoleRelativisticMaterial,
  type TSLBlackHoleLensedOptions,
  type TSLBlackHoleLensedHandle,
  type TSLBlackHoleRelativisticOptions,
  type TSLBlackHoleRelativisticHandle,
} from './tslBlackHole';

export {
  createTSLPlanetaryNebulaMaterial,
  createTSLRelativisticJetMaterial,
  type NebulaMorphology,
  type TSLPlanetaryNebulaOptions,
  type TSLPlanetaryNebulaHandle,
  type TSLRelativisticJetMode,
  type TSLRelativisticJetOptions,
  type TSLRelativisticJetHandle,
} from './tslNebulaAndJets';

export {
  createTSLStationHullMaterial,
  createTSLStationSolarMaterial,
  createTSLStationTrussMaterial,
  createTSLStationBiodomeMaterial,
  createTSLStationAuraMaterial,
  createTSLStationMaterialSet,
  type TSLStationHullOptions,
  type TSLStationMaterialSetOptions,
} from './tslStationMaterials';

export {
  createTSLSkyDomeMaterial,
  createTSLAtmosphereLimbMaterial,
  type TSLSkyDomeOptions,
  type TSLSkyDomeHandle,
} from './tslSkyDome';

export {
  createTSLSkyBillboard,
  DEFAULT_SKY_BILLBOARD_MAX_COUNT,
  type SkyBillboardKind,
  type TSLSkyBillboardOptions,
  type TSLSkyBillboardHandle,
} from './tslSkyBillboard';

export {
  createTSLEmpireBubbleMaterial,
  createTSLReticleSphereMaterial,
  createTSLBlackHoleMarkerMaterial,
  createTSLPlanetaryNebulaMarkerMaterial,
  createTSLColonyBadgeMaterial,
  createTSLHyperlaneMaterial,
  createTSLGlowSpriteMaterial,
  type TSLEmpireBubbleOptions,
  type TSLBlackHoleMarkerOptions,
  type TSLPlanetaryNebulaMarkerOptions,
  type TSLColonyBadgeOptions,
  type TSLHyperlaneOptions,
  type TSLGlowSpriteOptions,
} from './tslGalaxySectorMaterials';

export {
  PLANET_PARAMS_BYTE_LENGTH,
  PLANET_PARAMS_WORD_COUNT,
  PLANET_PARAMS_OFFSETS,
  PLANET_TECTONIC_MODE,
  SHARED_PLANET_PARAMS_BUFFER,
  EARTH_LIKE_PLANET_PARAMS,
  PLANET_VERIFY_COMPUTE_WGSL,
  DEFAULT_PROBE_DIRECTIONS,
  samplePlanetWgsl,
  createPlanetParamsBuffer,
  packPlanetParams,
  derivePlanetSeed,
  runPlanetParamsGpuSelfTest,
  TILE_INTERIOR_SIZE,
  TILE_GUTTER,
  TILE_ALLOC_SIZE,
  TILE_MIP_LEVEL_COUNT,
  CUBE_FACE_COUNT,
  TILE_JOB_BYTE_LENGTH,
  TileAtlasAllocator,
  PlanetTileAtlas,
  makeTileKey,
  getMipDimension,
  packTileJobs,
  runTileAtlasGpuSelfTest,
  buildPlanetParamsForBody,
  derivePlanetVisualPalette,
  classifyBiomeFromGpuSample,
  createCubeSphereGeometry,
  UNIT_CUBESPHERE_HIGH,
  UNIT_CUBESPHERE_MED,
  getOrCreateRendererPlanetAtlas,
  getSharedPlanetGpu,
  queryPlanetPointGpu,
  queryPlanetPointsBatchGpu,
  createTSLAtlasPlanetMaterial,
  MAX_COLONY_CITIES,
  CITY_POINT_FLOATS,
  CITY_POINTS_BYTE_LENGTH,
  CITY_BIOME_NONE,
  CITY_BIOME_DOWNTOWN,
  CITY_BIOME_SUBURBS,
  CITY_BIOME_AGRICULTURE,
  CITY_BIOME_SPACEPORT,
  CITY_BIOME_OCEANPORT,
  CITY_BIOME_MINE,
  CITY_FLAG_FLOATING,
  CITY_FLAG_DOMED,
  CITY_FLAG_SPACEPORT,
  CITY_FLAG_OCEANPORT,
  DOWNTOWN_BIOME_COLOR,
  SUBURBS_BIOME_COLOR,
  AGRICULTURE_BIOME_COLOR,
  MINE_BIOME_COLOR,
  SPACEPORT_BIOME_COLOR,
  OCEANPORT_BIOME_COLOR,
  CITY_BIOME_COLOR,
  FLOATING_OCEAN_CITY_BIOME_COLOR,
  FLOATING_CLOUD_CITY_BIOME_COLOR,
  FLOATING_OCEAN_DECK_ALT_M,
  FLOATING_CLOUD_DECK_ALT_M,
  FLOATING_OCEAN_COVERAGE_THRESHOLD,
  resolveColonyCityPlacementMode,
  resolveColonyEconomyProfile,
  resolveArchStyleId,
  normalizeColonyTechLevel,
  cityPlacementModeToFloat,
  computeAgriPopFactor,
  computeEffectiveAgriIntensity,
  computeSpaceportCount,
  evalAgriSuitabilityCpu,
  evalMineSuitabilityCpu,
  computeTargetCityCount,
  resolveColonyCitySitesGpu,
  assignCityDistrictsGpu,
  sampleColonyCitySitesCpu,
  applyCityBiomeToTelemetry,
  packCityPointsStorage,
  TerrainViewportCanvas,
  createTangentFrameFromLatLon,
  advanceAndRecenterTangentFrame,
  tangentFrameToLatLonDeg,
  elevationToGroundMeters,
  createTerrainPatchMesh,
  runStage5TerrainParityTest,
  type PlanetTectonicMode,
  type PlanetParams,
  type PlanetParamsBuffer,
  type ProbeDirectionSpec,
  type ProbeSampleResult,
  type ByteOffsetCheckResult,
  type PlanetParamsGpuVerificationResult,
  type CubeFaceIndex,
  type TileCoord,
  type TileJobDescriptor,
  type TileSlotAcquisition,
  type TileAtlasAllocatorStats,
  type PlanetTileAtlasOptions,
  type TileGenerationRequest,
  type TileBatchDispatchResult,
  type ChannelStats,
  type TileAtlasGpuVerificationResult,
  type PlanetVisualPalette,
  type GpuPlanetPointSample,
  type EnsuredBodyAtlasResult,
  type RendererPlanetAtlas,
  type SharedPlanetGpuContext,
  type TSLAtlasPlanetOptions,
  type TSLAtlasPlanetHandle,
  type ColonyCityPlacementMode,
  type ColonyCitySite,
  type TerrainCameraMode,
  type TangentFrame,
  type TerrainPatchMeshData,
  type TerrainViewportCanvasHandle,
  type TerrainViewportCanvasProps,
  type Stage5TerrainParityResult,
} from './planetGen';
