/**
 * Zook Astro — Coarse 11-Ring SDF Acceleration Grid & Uniform Packing (Pure CPU)
 *
 * Pure CPU module (zero DOM, zero GPU dependencies). Replaces the polygonal
 * geo-clipmap mesh with an 11-ring nested spatial acceleration grid (`4 m`..`4096 m`
 * cell spacing, Ring 0 = `±128 m`, Ring 10 = `±131,072 m`) storing pure radial
 * terrain altitude bounds `(minAltM, maxAltM, baseHeightM, baseSlope)`, climate
 * `(elev, tempK, moist)`, and landform masks with NO spherical curvature drop baked in.
 */

import {
  TERRAIN_ELEVATION_SCALE_M,
  computeTerrainReliefBounds,
  type Vec3,
} from './terrainFloatingOrigin';

export const SDF_ACCEL_RING_COUNT = 11;
export const SDF_ACCEL_GRID_N = 64;
export const SDF_ACCEL_HALF_CELLS = SDF_ACCEL_GRID_N / 2; // 32
export const SDF_ACCEL_STRIDE = SDF_ACCEL_GRID_N + 1; // 65
export const SDF_ACCEL_VERTS_PER_RING = SDF_ACCEL_STRIDE * SDF_ACCEL_STRIDE; // 4,225
export const SDF_ACCEL_TOTAL_VERTS = SDF_ACCEL_RING_COUNT * SDF_ACCEL_VERTS_PER_RING; // 46,475
export const SDF_ACCEL_BASE_CELL_M = 4.0;
export const SDF_REANCHOR_THRESHOLD_M = 4096.0; // exact multiple of cellSize[0..10]

export const SDF_RING_META_FLOATS = 8; // 32 bytes per ring (2 x vec4)
export const SDF_RING_META_BYTE_LENGTH = SDF_ACCEL_RING_COUNT * SDF_RING_META_FLOATS * 4; // 352 bytes

export const SDF_PROBE_FLOATS = 36;
export const SDF_PROBE_BYTE_LENGTH = SDF_PROBE_FLOATS * 4; // 144 bytes

export const SDF_BAKE_UNIFORMS_BYTE_LENGTH = 192; // 64B PlanetParams + 8 x vec4
export const SDF_RAY_UNIFORMS_BYTE_LENGTH = 96; // 64B invViewProj + 2 x vec4

/** Conservative CPU padding mirrors for SDF cave carve depth and overhang lift margin. */
export const SDF_ACCEL_MAX_CAVE_PAD_M = 2.0;
export const SDF_ACCEL_MAX_OVERHANG_PAD_M = 10.0;

export interface SdfAccelRingState {
  level: number;
  cellSizeM: number;
  halfSpanM: number;
  snapCellE: number;
  snapCellN: number;
  snapEastM: number;
  snapNorthM: number;
  dirty: boolean;
}

export interface SdfAccelRingUpdateResult {
  rings: SdfAccelRingState[];
  anyDirty: boolean;
  /** True when any ring covering the `±4096 m` prop scatter footprint (`0..5`) moved. */
  propsDirty: boolean;
  snaps: Array<[number, number]>;
}

export interface SdfBakeUniformInputs {
  anchorDir: Vec3;
  planetRadiusM: number;
  east: Vec3;
  north: Vec3;
  colonyIntensity: number;
  freezingK: number;
  hasLiquid: boolean;
  isNoSurface: boolean;
  pressureBar: number;
  isMolten: boolean;
  anchorCell: readonly [number, number, number];
  anchorFrac: readonly [number, number, number];
  cityCount: number;
  floatingMode: number;
  camOffsetEastM: number;
  camOffsetNorthM: number;
  currentFeetAltM: number;
  camEyeAltM: number;
  volumetricCaveDistM: number;
  eyeHeightM: number;
  feetInitialized: boolean;
}

export interface SdfRayUniformInputs {
  invViewProj: Float32Array;
  renderWidth: number;
  renderHeight: number;
  globalMinAltM: number;
  globalMaxAltM: number;
  maxTraceDistM: number;
  resolutionScale: number;
}

/**
 * Snaps all 11 nested SDF acceleration grid rings to discrete multiples of their
 * `cellSizeM` (`4, 8, 16, ..., 4096 m`), flagging only rings whose snapped origin
 * changed (or all rings when `forceAllDirty` is set).
 */
export function updateSdfAccelRings(
  camOffsetEastM: number,
  camOffsetNorthM: number,
  prevSnaps?: ReadonlyArray<readonly [number, number]> | null,
  forceAllDirty: boolean = false
): SdfAccelRingUpdateResult {
  const rings: SdfAccelRingState[] = new Array(SDF_ACCEL_RING_COUNT);
  const snaps: Array<[number, number]> = new Array(SDF_ACCEL_RING_COUNT);
  let anyDirty = false;
  let propsDirty = false;

  for (let L = 0; L < SDF_ACCEL_RING_COUNT; L++) {
    const cellSizeM = SDF_ACCEL_BASE_CELL_M * (1 << L);
    const halfSpanM = SDF_ACCEL_HALF_CELLS * cellSizeM;
    const snapStepM = L < SDF_ACCEL_RING_COUNT - 1 ? cellSizeM * 2 : cellSizeM;
    const snapCellE = Math.floor(camOffsetEastM / snapStepM);
    const snapCellN = Math.floor(camOffsetNorthM / snapStepM);
    const snapEastM = snapCellE * snapStepM;
    const snapNorthM = snapCellN * snapStepM;

    const dirty =
      forceAllDirty ||
      !prevSnaps ||
      !prevSnaps[L] ||
      prevSnaps[L][0] !== snapCellE ||
      prevSnaps[L][1] !== snapCellN;

    if (dirty) {
      anyDirty = true;
      if (L <= 5) {
        propsDirty = true;
      }
    }

    rings[L] = {
      level: L,
      cellSizeM,
      halfSpanM,
      snapCellE,
      snapCellN,
      snapEastM,
      snapNorthM,
      dirty,
    };
    snaps[L] = [snapCellE, snapCellN];
  }

  return { rings, anyDirty, propsDirty, snaps };
}

/**
 * Packs 11 `SdfAccelRingMeta` structs (`32` bytes each, `352` bytes total):
 *   0..15  originCell: vec4<f32>(snapEastM, snapNorthM, cellSizeM, halfSpanM)
 *   16..31 flags:      vec4<u32>(dirtyFlag, ringIndex, 0, 0)
 */
export function packSdfRingMeta(
  rings: ReadonlyArray<SdfAccelRingState>,
  f32: Float32Array,
  u32: Uint32Array
): void {
  const count = Math.min(rings.length, SDF_ACCEL_RING_COUNT);
  for (let i = 0; i < count; i++) {
    const r = rings[i];
    const b = i * SDF_RING_META_FLOATS;
    f32[b + 0] = r.snapEastM;
    f32[b + 1] = r.snapNorthM;
    f32[b + 2] = r.cellSizeM;
    f32[b + 3] = r.halfSpanM;
    u32[b + 4] = r.dirty ? 1 : 0;
    u32[b + 5] = r.level >>> 0;
    u32[b + 6] = 0;
    u32[b + 7] = 0;
  }
}

/**
 * Computes conservative global spherical altitude shell bounds `[minAltM, maxAltM]`
 * used by the SDF raymarcher for O(1) empty-sky / air rejection before entering
 * the acceleration grid.
 */
export function computeSdfGlobalShellBoundsM(
  maxElevationMeters: number = TERRAIN_ELEVATION_SCALE_M,
  hasLiquid: boolean = true,
  isNoSurface: boolean = false,
  hasFloatingCloudCity: boolean = false
): { minAltM: number; maxAltM: number } {
  if (isNoSurface) {
    return {
      minAltM: -700.0,
      maxAltM: hasFloatingCloudCity ? 600.0 : 520.0,
    };
  }
  const relief = computeTerrainReliefBounds(maxElevationMeters);
  const minAltM =
    Math.min(relief.minHeightM, hasLiquid ? -12500.0 : -4000.0) - SDF_ACCEL_MAX_CAVE_PAD_M - 120.0;
  const maxAltM =
    Math.max(relief.maxHeightM, maxElevationMeters * 1.25 + 1800.0) +
    SDF_ACCEL_MAX_OVERHANG_PAD_M +
    240.0;
  return { minAltM, maxAltM };
}

/**
 * Packs the 192-byte `SdfBakeUniforms` struct into staging views.
 */
export function packSdfBakeUniforms(
  inputs: SdfBakeUniformInputs,
  planetParamsU32: Uint32Array,
  f32: Float32Array,
  u32: Uint32Array,
  i32: Int32Array
): void {
  u32.set(planetParamsU32, 0); // bytes 0..63
  f32[16] = inputs.anchorDir[0];
  f32[17] = inputs.anchorDir[1];
  f32[18] = inputs.anchorDir[2];
  f32[19] = inputs.planetRadiusM;

  f32[20] = inputs.east[0];
  f32[21] = inputs.east[1];
  f32[22] = inputs.east[2];
  f32[23] = inputs.colonyIntensity;

  f32[24] = inputs.north[0];
  f32[25] = inputs.north[1];
  f32[26] = inputs.north[2];
  f32[27] = inputs.freezingK;

  f32[28] = inputs.hasLiquid ? 1.0 : 0.0;
  f32[29] = inputs.isNoSurface ? 1.0 : 0.0;
  f32[30] = inputs.pressureBar;
  f32[31] = inputs.isMolten ? 1.0 : 0.0;

  i32[32] = inputs.anchorCell[0] | 0;
  i32[33] = inputs.anchorCell[1] | 0;
  i32[34] = inputs.anchorCell[2] | 0;
  i32[35] = Math.max(0, inputs.cityCount | 0);

  f32[36] = inputs.anchorFrac[0];
  f32[37] = inputs.anchorFrac[1];
  f32[38] = inputs.anchorFrac[2];
  f32[39] = inputs.floatingMode;

  f32[40] = inputs.camOffsetEastM;
  f32[41] = inputs.camOffsetNorthM;
  f32[42] = inputs.currentFeetAltM;
  f32[43] = inputs.camEyeAltM;

  f32[44] = inputs.volumetricCaveDistM;
  f32[45] = inputs.eyeHeightM;
  f32[46] = inputs.feetInitialized ? 1.0 : 0.0;
  f32[47] = 0.0;
}

/**
 * Packs the 96-byte `SdfRayUniforms` struct shared by the SDF raymarcher and
 * fullscreen analytical Reverse-Z water shader.
 */
export function packSdfRayUniforms(inputs: SdfRayUniformInputs, f32: Float32Array): void {
  f32.set(inputs.invViewProj, 0); // bytes 0..63
  const w = Math.max(1, inputs.renderWidth);
  const h = Math.max(1, inputs.renderHeight);
  f32[16] = w;
  f32[17] = h;
  f32[18] = 1.0 / w;
  f32[19] = 1.0 / h;
  f32[20] = inputs.globalMinAltM;
  f32[21] = inputs.globalMaxAltM;
  f32[22] = inputs.maxTraceDistM;
  f32[23] = inputs.resolutionScale;
}
