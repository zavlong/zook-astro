/**
 * Zook Astro — Stage 0/1/2/3 Continuous GPU Planetary Generation Contract
 */

export {
  PLANET_PARAMS_BYTE_LENGTH,
  PLANET_PARAMS_WORD_COUNT,
  PLANET_PARAMS_OFFSETS,
  PLANET_TECTONIC_MODE,
  SHARED_PLANET_PARAMS_BUFFER,
  EARTH_LIKE_PLANET_PARAMS,
  createPlanetParamsBuffer,
  packPlanetParams,
  derivePlanetSeed,
  type PlanetTectonicMode,
  type PlanetParams,
  type PlanetParamsBuffer,
} from './planetParams';

export {
  applyClampedLapseRateCpu,
  computeHorizontalTempDamping,
  computeLightGasFraction,
  computeOpticalDepthIR,
  evalLocalSurfaceTempK,
  evalZeroMeanTempPerturbation,
} from './planetTemperatureModel';

export {
  bearingToCompass16,
  classifyBeaufort,
  computeClimateWindFeedbackCpu,
  formatLocalWindCompact,
  resolveLocalWindFromClimate,
  type ClimateWindFeedback,
  type LocalWindInput,
  type LocalWindTelemetry,
} from './planetWindPhysics';

export {
  classifyPlanetBiosphere,
  normalizeBiosphereDescription,
  type BiosphereClassification,
  type BiosphereFloraTier,
  type ClassifyBiosphereInput,
} from './planetBiosphereClass';

export {
  derivePhysicalAtmosphereColors,
  evalStarSpectralTint,
  type PhysicalAtmosphereColors,
  type PhysicalAtmosphereInput,
} from './planetAtmosphereColor';

export {
  deriveGroundCloudRegime,
  type GroundCloudRegime,
  type GroundCloudRegimeInput,
} from './terrainCloudRegimes';

export {
  computePhysicalExposure,
  evalEclipseDimFactor,
  evalPlanetaryRingShadowTransmittance,
  hexToLinearRgb,
  resolveCelestialLighting,
  resolveOrbitalSecondaryStar,
  type CelestialLightVec,
  type CelestialLightingState,
  type LightingScenario,
  type OrbitalSecondaryStar,
  type ResolveCelestialLightingInput,
  type RingLightState,
} from './planetCelestialLighting';

export { evalPlanetaryWindCellCpu } from './planetClimateSim';

export { default as samplePlanetWgsl } from './samplePlanet.wgsl?raw';

export {
  PLANET_VERIFY_COMPUTE_WGSL,
  DEFAULT_PROBE_DIRECTIONS,
  runPlanetParamsGpuSelfTest,
  type ProbeDirectionSpec,
  type ProbeSampleResult,
  type ByteOffsetCheckResult,
  type PlanetParamsGpuVerificationResult,
} from './planetParamsGpuTest';

export {
  TILE_INTERIOR_SIZE,
  TILE_GUTTER,
  TILE_ALLOC_SIZE,
  TILE_MIP_LEVEL_COUNT,
  CUBE_FACE_COUNT,
  TILE_JOB_HEADER_WORDS,
  TILE_JOB_WORD_COUNT,
  TILE_JOB_BYTE_LENGTH,
  DEFAULT_ATLAS_CAPACITY,
  DEFAULT_MAX_BATCH_SIZE,
  TileAtlasAllocator,
  makeTileKey,
  getMipDimension,
  packTileJobs,
  type CubeFaceIndex,
  type TileCoord,
  type TileJobDescriptor,
  type TileSlotAcquisition,
  type TileAtlasAllocatorStats,
} from './tileAtlasAllocator';

export {
  PlanetTileAtlas,
  TILE_GEN_COMPUTE_WGSL,
  TILE_MIP_COMPUTE_WGSL,
  type PlanetTileAtlasOptions,
  type TileGenerationRequest,
  type TileBatchDispatchResult,
} from './planetTileAtlas';

export {
  runTileAtlasGpuSelfTest,
  type ChannelStats,
  type TileAtlasGpuVerificationResult,
} from './tileAtlasGpuTest';

export {
  buildPlanetParamsForBody,
  derivePlanetVisualPalette,
  classifyBiomeFromGpuSample,
  type PlanetVisualPalette,
  type GpuPlanetPointSample,
} from './planetParamsBuilder';

export {
  createCubeSphereGeometry,
  UNIT_CUBESPHERE_HIGH,
  UNIT_CUBESPHERE_MED,
} from './cubeSphereGeometry';

export {
  getOrCreateRendererPlanetAtlas,
  getSharedPlanetGpu,
  getSharedPlanetGpuDevice,
  latLonDegToDir3D,
  queryPlanetPointGpu,
  queryPlanetPointsBatchGpu,
  type EnsuredBodyAtlasResult,
  type RendererPlanetAtlas,
  type SharedPlanetGpuContext,
  type SharedPlanetGpuDevice,
  type SharedBatchQueryContext,
} from './sharedPlanetGpu';

export {
  createTSLAtlasPlanetMaterial,
  type TSLAtlasPlanetOptions,
  type TSLAtlasPlanetHandle,
} from './tslAtlasPlanetMaterial';

export {
  createTSLFallbackPlanetMaterial,
  type TSLFallbackPlanetOptions,
  type TSLFallbackPlanetHandle,
} from './tslFallbackPlanetMaterial';

export {
  createTSLAtlasCloudLayerMaterial,
  createTSLFallbackCloudLayerMaterial,
  type TSLAtlasCloudLayerOptions,
  type TSLFallbackCloudLayerOptions,
  type TSLPlanetCloudLayerHandle,
} from './tslPlanetCloudLayerMaterial';

export {
  VOLUMETRIC_CLOUD_R_INNER,
  VOLUMETRIC_CLOUD_R_OUTER,
  VOLUMETRIC_CLOUD_THICKNESS,
  createTSLVolumetricGlobeCloudsMaterial,
  type TSLVolumetricGlobeCloudsOptions,
  type TSLVolumetricGlobeCloudsHandle,
} from './tslVolumetricGlobeClouds';

export {
  MAX_VORONOI_SITES,
  createTSLVoronoiOverlayMaterial,
  type GlobeVoronoiSiteData,
  type TSLVoronoiOverlayOptions,
  type TSLVoronoiOverlayHandle,
} from './tslVoronoiOverlayMaterial';

export {
  AtlasPlanetCanvas,
  type AtlasPlanetCanvasHandle,
  type AtlasPlanetCanvasProps,
} from './AtlasPlanetCanvas';

export {
  TERRAIN_ELEVATION_SCALE_M,
  SURFACE_SCALE_COMPRESSION,
  MIN_COMPRESSED_SURFACE_RADIUS_M,
  DEFAULT_SNAP_THRESHOLD_M,
  DEFAULT_PATCH_GRID_N,
  DEFAULT_PATCH_INNER_SPAN_M,
  DEFAULT_PATCH_MID_SPAN_M,
  DEFAULT_PATCH_OUTER_SPAN_M,
  CENTER_HEIGHT_HALF,
  CENTER_HEIGHT_SIDE,
  compressSurfaceRadiusM,
  orthonormalizeTangentBasis,
  createTangentFrameFromLatLon,
  advanceAndRecenterTangentFrame,
  tangentFrameToLatLonDeg,
  elevationToGroundMeters,
  elevationToSignedMeters,
  createTerrainPatchMesh,
  sampleCenterHeightBilinear,
  computeAnchorMetricMod,
  buildPerspectiveMatrix,
  buildLookAtMatrix,
  multiplyMat4,
  invertMat4,
  computeSunDirLocal,
  type Vec3,
  type TerrainCameraMode,
  type TangentFrame,
  type TerrainPatchMeshData,
} from './terrainFloatingOrigin';

export {
  TerrainViewportCanvas,
  prewarmTerrainResources,
  type TerrainViewportCanvasHandle,
  type TerrainViewportCanvasProps,
} from './TerrainViewportCanvas';

export {
  runStage5TerrainParityTest,
  type Stage5TerrainParityResult,
} from './stage5TerrainGpuTest';

export {
  TREE_GRID_SIDE,
  TREE_BIOME_COUNT,
  TREE_ARCHETYPES_PER_BIOME,
  TREE_ARCHETYPE_COUNT,
  TREE_MAX_PER_ARCHETYPE,
  TREE_MAX_INSTANCES,
  TREE_VERTEX_STRIDE,
  TREE_SPECIES_SUBARCTIC,
  TREE_SPECIES_TEMPERATE,
  TREE_SPECIES_TROPICAL,
  TREE_SPECIES_GRASSLAND,
  TREE_SPECIES_SHRUBLAND,
  TREE_SPECIES_COUNT,
  createBiomeTreeAtlasMeshes,
  createProceduralTreeMesh,
  createProceduralTreeLod1Mesh,
  type BiomeTreeSpeciesRange,
  type BiomeTreeAtlasMeshData,
  type ProceduralTreeMeshData,
} from './terrainTreeMesh';

export {
  PROP_VERTEX_STRIDE,
  ROCK_GRID_SIDE,
  ROCK_VARIANT_COUNT,
  ROCK_MAX_PER_VARIANT,
  ROCK_INSTANCE_STRIDE,
  ICEBERG_GRID_SIDE,
  ICEBERG_VARIANT_COUNT,
  ICEBERG_MAX_PER_VARIANT,
  ICEBERG_INSTANCE_STRIDE,
  createProceduralRockAtlasMeshes,
  createProceduralIcebergAtlasMeshes,
  type PropVariantRange,
  type PropAtlasMeshData,
} from './terrainRockIceMesh';

export {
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
  CITY_BIOME_SOLAR_ARRAY,
  CITY_FLAG_FLOATING,
  CITY_FLAG_DOMED,
  CITY_FLAG_SPACEPORT,
  CITY_FLAG_OCEANPORT,
  DOWNTOWN_BIOME_COLOR,
  SUBURBS_BIOME_COLOR,
  AGRICULTURE_BIOME_COLOR,
  MINE_BIOME_COLOR,
  SOLAR_ARRAY_BIOME_COLOR,
  SPACEPORT_BIOME_COLOR,
  OCEANPORT_BIOME_COLOR,
  CITY_BIOME_COLOR,
  FLOATING_OCEAN_CITY_BIOME_COLOR,
  FLOATING_CLOUD_CITY_BIOME_COLOR,
  FLOATING_OCEAN_DECK_ALT_M,
  FLOATING_CLOUD_DECK_ALT_M,
  FLOATING_OCEAN_COVERAGE_THRESHOLD,
  colonyDesignationToTypeIndex,
  computeAgriPopFactor,
  computeEffectiveAgriIntensity,
  computeEffectiveSolarIntensity,
  encodeRuralIntensity,
  isSyntheticOrCybernetic,
  computeColonyPressurizedMode,
  computeSpaceportCount,
  resolveColonyCityPlacementMode,
  resolveColonyEconomyProfile,
  resolveArchStyleId,
  normalizeColonyTechLevel,
  ARCH_STYLE_NAMES,
  cityPlacementModeToFloat,
  computeTargetCityCount,
  evalAgriSuitabilityCpu,
  evalMineSuitabilityCpu,
  evalSolarSuitabilityCpu,
  evalSingleCitySiteCpu,
  sampleColonyCitySitesCpu,
  packCityPointsStorage,
  generateRandomCityCandidateDirs,
  selectFlatNonIceCitySites,
  resolveColonyCitySitesGpu,
  resolveColonySettlementGpu,
  assignCityDistrictsGpu,
  assignCityDistrictsFromSamples,
  applyCityBiomeToTelemetry,
  generateCityName,
  generateSpaceportName,
  distributeCityPopulations,
  formatCityPopulation,
  type CityNameOptions,
  MAX_ROAD_SEGMENTS,
  MAX_INTER_CITY_ROADS,
  ROAD_SEGMENT_FLOATS,
  ROAD_SEGMENTS_BYTE_LENGTH,
  SETTLEMENT_BUFFER_FLOATS,
  SETTLEMENT_BUFFER_BYTE_LENGTH,
  ROAD_TYPE_HIGHWAY,
  ROAD_TYPE_ARTERIAL,
  ROAD_TYPE_STREET,
  ROAD_TYPE_CAUSEWAY,
  ROAD_TYPE_DOMED_CORRIDOR,
  ROAD_TYPE_UNDERWATER_TUBE,
  ROAD_TYPE_CANAL,
  packRoadSegmentsStorage,
  buildInterCityCandidatePlan,
  selectInterCityEdgesFromSamples,
  generateLocalCityRoads,
  buildPlanetRoadNetworkGpu,
  type CityBiomeId,
  type CityPoint,
  type ColonyCityPlacementMode,
  type ColonyCitySite,
  type ColonyCitySample,
  type CityCandidateTaps,
  type BatchQueryPointsFn,
  type ColonyType,
  type ColonyEconomyProfile,
  type ArchStyleId,
  type SyntheticCheckOpts,
  type RoadTypeId,
  type RoadSegment,
  type ColonyRoadNetwork,
  type InterCityCandidateEdge,
} from './planetCityField';

export {
  preloadCustomSurfaceMaps,
  getLoadedCustomHeightmap,
  getLoadedCustomAlbedoTexture,
  getOrCreateGpuHeightmapTexture,
  subscribeCustomSurfaceMaps,
  useCustomSurfaceMapsVersion,
  type LoadedHeightmapAsset,
} from './customSurfaceMapCache';

export {
  CITY_VARIANT_COUNT,
  CITY_MAX_PER_VARIANT,
  CITY_INSTANCE_STRIDE,
  CITY_VERTEX_STRIDE,
  DOME_MAX_INSTANCES,
  createProceduralCityAtlasMeshes,
  createTranslucentDomeShellMeshes,
  type CityAtlasMeshData,
} from './terrainCityMesh';
