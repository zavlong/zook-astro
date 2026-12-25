/**
 * Zook Astro — Shared WebGPU (`three/webgpu` + `three/tsl`) Rendering Library
 *
 * Clean barrel export for Stage 4B 3D scene cutovers.
 */

export {
  createWebGPURenderer,
  createR3FWebGPUGLFactory,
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
  createTSLOrreryPlanetMaterial,
  createTSLPlanetAtmosphereMaterial,
  createTSLPlanetRingMaterial,
  createTSLCityLightsShellMaterial,
  type TSLPlanetMaterialOptions,
  type TSLPlanetMaterialHandle,
  type TSLOrreryPlanetOptions,
  type TSLOrreryPlanetHandle,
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
