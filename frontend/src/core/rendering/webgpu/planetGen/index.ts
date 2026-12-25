/**
 * Zook Astro — Stage 0/1 Continuous GPU Planetary Generation Contract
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
