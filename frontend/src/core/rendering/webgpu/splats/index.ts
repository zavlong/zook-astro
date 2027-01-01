export {
  SPLAT_COUNT_STEPS,
  GROUND_SURFACE_MAX_CAPACITY,
  GROUND_CLOUD_SORT_MAX_CAPACITY,
  GROUND_SORT_MAX_CAPACITY,
  GLOBE_CLOUD_MAX_CAPACITY,
  GLOBE_SURFACE_MAX_CAPACITY,
  formatSplatCount,
  splatCountToStepIndex,
  resolveSplatBudget,
  generateGlobeCloudSplatAttributes,
  generateGlobeSurfaceSplatAttributes,
  reportSplatTelemetry,
  getSplatTelemetry,
  useSplatTelemetry,
  type SplatTierBudget,
  type SplatTelemetrySnapshot,
  type GlobeCloudSplatAttributes,
  type GlobeSurfaceSplatAttributes,
} from './splatConfig';

export {
  createTSLVolumetricCloudSplats,
  type TSLCloudSplatRef,
  type TSLVolumetricCloudSplatsOptions,
  type TSLVolumetricCloudSplatsHandle,
} from './tslVolumetricCloudSplats';

export {
  createTSLVolumetricPlanetSplats,
  type TSLPlanetSplatRef,
  type TSLVolumetricPlanetSplatsOptions,
  type TSLVolumetricPlanetSplatsHandle,
} from './tslVolumetricPlanetSplats';

export {
  createSharedGroundSplatResources,
  createCanvasGroundSplatState,
  dispatchGroundSplats,
  encodeSurfaceSplatDraws,
  encodeSkyCloudSplatDraws,
  encodeGroundSplatDraws,
  destroyCanvasGroundSplatState,
  type SharedGroundSplatResources,
  type CanvasGroundSplatState,
  type DispatchGroundSplatsArgs,
} from './terrainSplatsPipeline';
