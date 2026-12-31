/**
 * Zook Astro — Stage 0/1 Planetary Uniform Contract (`PlanetParams`)
 *
 * Single 64-byte (4 × 16-byte aligned) uniform struct shared between TypeScript
 * and pure WGSL (`samplePlanet.wgsl`). Zero active-renderer coupling.
 *
 * Layout:
 *   Block 0 (bytes  0–15): spinAxis: vec3<f32>, gravity: f32
 *   Block 1 (bytes 16–31): seaLevel: f32, obliquity: f32, rotationBands: f32, eqTemp: f32
 *   Block 2 (bytes 32–47): planetSeed: u32, tectonicMode: u32, continentScale: f32, ridgeStrength: f32
 *   Block 3 (bytes 48–63): moistureBias: f32, lapseRate: f32, craterDensity: f32, maxElevationMeters: f32
 */

export const PLANET_PARAMS_BYTE_LENGTH = 64;
export const PLANET_PARAMS_WORD_COUNT = 16;
export const DEFAULT_MAX_ELEVATION_METERS = 10500.0;
export const MAX_PLANET_ELEVATION_METERS = 45000.0;

export const PLANET_PARAMS_OFFSETS = {
  spinAxisX: 0,
  spinAxisY: 4,
  spinAxisZ: 8,
  gravity: 12,
  seaLevel: 16,
  obliquity: 20,
  rotationBands: 24,
  eqTemp: 28,
  planetSeed: 32,
  tectonicMode: 36,
  continentScale: 40,
  ridgeStrength: 44,
  moistureBias: 48,
  lapseRate: 52,
  craterDensity: 56,
  maxElevationMeters: 60,
} as const;

export const PLANET_TECTONIC_MODE = {
  TERRESTRIAL_PLATES: 0,
  STAGNANT_LID: 1,
  OCEAN_ICE_SHELL: 2,
  TIDAL_VOLCANIC: 3,
  GAS_ENVELOPE: 4,
} as const;

export type PlanetTectonicMode =
  (typeof PLANET_TECTONIC_MODE)[keyof typeof PLANET_TECTONIC_MODE];

export interface PlanetParams {
  /** Normalized planetary spin axis (fallback `[0, 1, 0]` if degenerate). */
  spinAxis: readonly [number, number, number];
  /** Surface gravity in Earth g. */
  gravity: number;
  /** Normalized sea-level threshold in `[0, 1]`. */
  seaLevel: number;
  /** Effective axial tilt (obliquity) in radians, `[0, pi/2]`. */
  obliquity: number;
  /** Circulation regime driver: `<= 0.25` tidally locked, `~1` slow, `~3` 3-cell, `>= 4.5` rapid. */
  rotationBands: number;
  /** Global equilibrium / base surface temperature in Kelvin. */
  eqTemp: number;
  /** Deterministic unsigned 32-bit GPU noise seed (`u32`). */
  planetSeed: number;
  /** Internal elevation generator mode (`u32`, never stored in tile atlas). */
  tectonicMode: PlanetTectonicMode;
  /** Spatial frequency multiplier for continental/plate noise. */
  continentScale: number;
  /** Amplitude of tectonic/ridged orogeny uplift. */
  ridgeStrength: number;
  /** Additive moisture bias applied before `[0, 1]` clamping. */
  moistureBias: number;
  /** Temperature lapse drop (K) across `[seaLevel .. 1.0]` elevation span. */
  lapseRate: number;
  /** Atmospheric/tectonic impact cratering prominence in `[0, 1]` (defaults to `0`). */
  craterDensity?: number;
  /** Max macro terrain elevation in meters (~10.5 km Earth up to 25–42 km low-g/Mars; defaults to `10500`). */
  maxElevationMeters?: number;
  /** Surface atmospheric pressure in bar (TS metadata for climate thermal redistribution; not packed in 64-byte GPU block). */
  surfacePressureBar?: number;
  /** Radiative equilibrium temperature `T_eq` in K (absorbed stellar flux; TS metadata). */
  radiativeEqTempK?: number;
  /** Uniform global greenhouse baseline offset `T_surf - T_eq` in K (TS metadata). */
  greenhouseDeltaK?: number;
  /** Infrared optical depth `tau_IR` derived from grey Eddington balance (TS metadata). */
  tauIR?: number;
  /** Horizontal heat-redistribution damping factor in `(0, 1]` (TS metadata). */
  horizTempDamping?: number;
  /** Optional URL to a pre-programmed equirectangular grayscale heightmap (TS metadata). */
  customHeightmapUrl?: string;
  /** Optional URL to a pre-programmed equirectangular albedo texture (TS metadata). */
  customAlbedoUrl?: string;
  /** Optional longitude phase shift in degrees (TS metadata). */
  customLonOffsetDeg?: number;
}

export interface PlanetParamsBuffer {
  readonly buffer: ArrayBuffer;
  readonly f32: Float32Array;
  readonly u32: Uint32Array;
}

/** Allocates a 64-byte `ArrayBuffer` with overlapping `Float32Array` and `Uint32Array` views. */
export function createPlanetParamsBuffer(): PlanetParamsBuffer {
  const buffer = new ArrayBuffer(PLANET_PARAMS_BYTE_LENGTH);
  return {
    buffer,
    f32: new Float32Array(buffer),
    u32: new Uint32Array(buffer),
  };
}

/** Reusable module-level 64-byte uniform staging buffer. */
export const SHARED_PLANET_PARAMS_BUFFER: PlanetParamsBuffer = createPlanetParamsBuffer();

const cachedViews = new WeakMap<ArrayBuffer, { f32: Float32Array; u32: Uint32Array }>();

function getOrCreateViews(buf: ArrayBuffer): { f32: Float32Array; u32: Uint32Array } {
  if (buf === SHARED_PLANET_PARAMS_BUFFER.buffer) {
    return SHARED_PLANET_PARAMS_BUFFER;
  }
  let views = cachedViews.get(buf);
  if (!views) {
    views = {
      f32: new Float32Array(buf, 0, PLANET_PARAMS_WORD_COUNT),
      u32: new Uint32Array(buf, 0, PLANET_PARAMS_WORD_COUNT),
    };
    cachedViews.set(buf, views);
  }
  return views;
}

/**
 * Packs `PlanetParams` into a 64-byte aligned `ArrayBuffer` reusing overlapping
 * `Float32Array` and `Uint32Array` views with zero per-call heap allocations.
 */
export function packPlanetParams(
  p: PlanetParams,
  outBuffer?: ArrayBuffer | PlanetParamsBuffer
): ArrayBuffer {
  let targetBuf: ArrayBuffer;
  let f32: Float32Array;
  let u32: Uint32Array;

  if (!outBuffer) {
    targetBuf = SHARED_PLANET_PARAMS_BUFFER.buffer;
    f32 = SHARED_PLANET_PARAMS_BUFFER.f32;
    u32 = SHARED_PLANET_PARAMS_BUFFER.u32;
  } else if (outBuffer instanceof ArrayBuffer) {
    if (outBuffer.byteLength < PLANET_PARAMS_BYTE_LENGTH) {
      throw new RangeError(
        `PlanetParams outBuffer must be at least ${PLANET_PARAMS_BYTE_LENGTH} bytes (got ${outBuffer.byteLength}).`
      );
    }
    targetBuf = outBuffer;
    const views = getOrCreateViews(outBuffer);
    f32 = views.f32;
    u32 = views.u32;
  } else {
    if (outBuffer.buffer.byteLength < PLANET_PARAMS_BYTE_LENGTH) {
      throw new RangeError(
        `PlanetParams outBuffer must be at least ${PLANET_PARAMS_BYTE_LENGTH} bytes (got ${outBuffer.buffer.byteLength}).`
      );
    }
    targetBuf = outBuffer.buffer;
    f32 = outBuffer.f32;
    u32 = outBuffer.u32;
  }

  const rawX = p.spinAxis[0];
  const rawY = p.spinAxis[1];
  const rawZ = p.spinAxis[2];
  const len = Math.hypot(rawX, rawY, rawZ);
  const ax = len >= 1e-6 && Number.isFinite(len) ? rawX / len : 0;
  const ay = len >= 1e-6 && Number.isFinite(len) ? rawY / len : 1;
  const az = len >= 1e-6 && Number.isFinite(len) ? rawZ / len : 0;

  // Block 0 (bytes 0–15)
  f32[0] = ax;
  f32[1] = ay;
  f32[2] = az;
  f32[3] = p.gravity;

  // Block 1 (bytes 16–31)
  f32[4] = p.seaLevel;
  f32[5] = p.obliquity;
  f32[6] = p.rotationBands;
  f32[7] = p.eqTemp;

  // Block 2 (bytes 32–47)
  u32[8] = p.planetSeed >>> 0;
  u32[9] = p.tectonicMode >>> 0;
  f32[10] = p.continentScale;
  f32[11] = p.ridgeStrength;

  // Block 3 (bytes 48–63)
  f32[12] = p.moistureBias;
  f32[13] = p.lapseRate;
  f32[14] = Math.max(0, Math.min(1, p.craterDensity ?? 0));
  f32[15] = Math.max(0, Math.min(MAX_PLANET_ELEVATION_METERS, p.maxElevationMeters ?? DEFAULT_MAX_ELEVATION_METERS));

  return targetBuf;
}

/**
 * Deterministic unsigned 32-bit `planetSeed` derivation for the Two-Seed Split
 * (systemSeed on CPU -> planetSeed on GPU).
 */
export function derivePlanetSeed(systemSeed: number, bodyIndex: number, salt = 0): number {
  let h = (systemSeed >>> 0) ^ Math.imul(bodyIndex + 1, 0x9e3779b1) ^ Math.imul(salt + 1, 0x85ebca6b);
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}

/** Realistic Earth-like preset for Stage 0/1 verification and defaults. */
export const EARTH_LIKE_PLANET_PARAMS: PlanetParams = {
  spinAxis: [0, 1, 0],
  gravity: 1.0,
  seaLevel: 0.48,
  obliquity: (23.44 * Math.PI) / 180,
  rotationBands: 3.0,
  eqTemp: 288.0,
  planetSeed: 0x1a2b3c4d,
  tectonicMode: PLANET_TECTONIC_MODE.TERRESTRIAL_PLATES,
  continentScale: 1.6,
  ridgeStrength: 0.42,
  moistureBias: 0.0,
  lapseRate: 52.0,
  craterDensity: 0.08,
  maxElevationMeters: 10500.0,
  surfacePressureBar: 1.0,
  radiativeEqTempK: 255.0,
  greenhouseDeltaK: 33.0,
  tauIR: 0.84,
  horizTempDamping: 0.456,
};
