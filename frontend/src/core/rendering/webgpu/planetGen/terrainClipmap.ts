/**
 * Zook Astro — Stage 5 Nested 12-Ring Geo-Clipmap Builder & Snapping Math
 *
 * Pure CPU module (zero DOM, zero GPU dependencies). Replaces the single radial
 * warped patch mesh with 12 nested power-of-two geo-clipmap rings (`2 m` .. `4096 m`
 * cell spacing, `±131 km` horizon):
 *   - Discrete `floor(camPos / cellSize) * cellSize` anchor snapping (zero vertex swimming)
 *   - Incremental per-ring dirty tracking (only rings crossing a cell boundary re-bake)
 *   - Hollow-donut outer rings (`L >= 1`) omitting the inner `30×30` quads + exact
 *     inner-footprint bounds for flicker-free fragment discard
 *   - Outward CCW vertical perimeter skirts on every ring against sub-pixel cracks
 *   - Extra 1-cell border baked per ring (`67×67`) for parity-exact vertex morphing
 */

import {
  CENTER_HEIGHT_HALF,
  CENTER_HEIGHT_SIDE,
  TERRAIN_ELEVATION_SCALE_M,
  computeTerrainReliefBounds,
  type Vec3,
} from './terrainFloatingOrigin';

export const CLIPMAP_RING_COUNT = 12;
export const CLIPMAP_GRID_N = 64;
export const CLIPMAP_HALF_CELLS = CLIPMAP_GRID_N / 2; // 32
export const CLIPMAP_RING_STRIDE = CLIPMAP_GRID_N + 1; // 65
export const CLIPMAP_BAKE_STRIDE = CLIPMAP_RING_STRIDE + 2; // 67 (1-cell border for morphing)
export const CLIPMAP_BAKE_VERTS_PER_RING = CLIPMAP_BAKE_STRIDE * CLIPMAP_BAKE_STRIDE; // 4,489
export const CLIPMAP_TOTAL_BAKE_VERTS = CLIPMAP_RING_COUNT * CLIPMAP_BAKE_VERTS_PER_RING; // 53,868
export const CLIPMAP_BASE_CELL_M = 2.0;
export const CLIPMAP_HOLE_HALF_CELLS = 15; // omit [-15..+15] (30×30 inner hole quads)
export const CLIPMAP_REANCHOR_THRESHOLD_M = 4096.0; // exact multiple of cellSize[0..11]
export const CLIPMAP_RING_META_FLOATS = 16; // 64 bytes per ring
export const CLIPMAP_RING_META_BYTE_LENGTH = CLIPMAP_RING_COUNT * CLIPMAP_RING_META_FLOATS * 4; // 768 bytes

export interface ClipmapRingMeshData {
  /** Packed `(gridX, gridZ, bakeIdx, isSkirt)` quads (`Float32Array`, 4 floats/vert). */
  ringVerts: Float32Array;
  /** Solid indices for Ring 0 (`64×64` quads + `4×64` perimeter skirt quads). */
  solidIndices: Uint32Array;
  /** Hollow-donut indices for Rings `1..11` (omits central `30×30` quads + skirts). */
  hollowIndices: Uint32Array;
  /** Exact 1D coordinates (m) of Ring 0's `11×11` center height window (`[-10..+10]`). */
  centerGridCoords: Float32Array;
  vertexCount: number;
  solidIndexCount: number;
  hollowIndexCount: number;
  solidSurfaceIndexCount: number;
  hollowSurfaceIndexCount: number;
}

export interface ClipmapRingState {
  level: number;
  cellSizeM: number;
  snapCellE: number;
  snapCellN: number;
  snapEastM: number;
  snapNorthM: number;
  skirtDropM: number;
  /** `[minE, minN, maxE, maxN]` of inner ring `L-1` (inverted on Ring 0 so nothing discards). */
  innerBounds: [number, number, number, number];
  parityX: number;
  parityZ: number;
  dirty: boolean;
  /** Conservative local-frame AABB (`+X=east, +Y=up, -Z=north`) including skirt & relief. */
  aabbMin: Vec3;
  aabbMax: Vec3;
}

/**
 * Builds the shared vertex/index buffers for all 12 geo-clipmap rings:
 *   - Surface vertices `0..4224`: `gx, gz ∈ [0..64]`, `gridX/Z = g - 32`, `isSkirt = 0`.
 *   - Perimeter skirt vertices `4225..4484` (South, North, West, East edges): `isSkirt = 1`.
 */
export function createClipmapRingMesh(): ClipmapRingMeshData {
  const S = CLIPMAP_RING_STRIDE; // 65
  const surfaceCount = S * S; // 4225
  const skirtVertCount = 4 * S; // 260
  const vertexCount = surfaceCount + skirtVertCount; // 4485
  const ringVerts = new Float32Array(vertexCount * 4);

  const bakeIdxOf = (gx: number, gz: number): number =>
    (gz + 1) * CLIPMAP_BAKE_STRIDE + (gx + 1);

  let vi = 0;
  for (let gz = 0; gz < S; gz++) {
    for (let gx = 0; gx < S; gx++) {
      ringVerts[vi++] = gx - CLIPMAP_HALF_CELLS;
      ringVerts[vi++] = gz - CLIPMAP_HALF_CELLS;
      ringVerts[vi++] = bakeIdxOf(gx, gz);
      ringVerts[vi++] = 0.0;
    }
  }

  // Perimeter skirt vertex start offsets
  const southStart = surfaceCount;
  const northStart = southStart + S;
  const westStart = northStart + S;
  const eastStart = westStart + S;

  // South edge (gz = 0, gx = 0..64)
  for (let gx = 0; gx < S; gx++) {
    ringVerts[vi++] = gx - CLIPMAP_HALF_CELLS;
    ringVerts[vi++] = -CLIPMAP_HALF_CELLS;
    ringVerts[vi++] = bakeIdxOf(gx, 0);
    ringVerts[vi++] = 1.0;
  }
  // North edge (gz = 64, gx = 0..64)
  for (let gx = 0; gx < S; gx++) {
    ringVerts[vi++] = gx - CLIPMAP_HALF_CELLS;
    ringVerts[vi++] = CLIPMAP_HALF_CELLS;
    ringVerts[vi++] = bakeIdxOf(gx, CLIPMAP_GRID_N);
    ringVerts[vi++] = 1.0;
  }
  // West edge (gx = 0, gz = 0..64)
  for (let gz = 0; gz < S; gz++) {
    ringVerts[vi++] = -CLIPMAP_HALF_CELLS;
    ringVerts[vi++] = gz - CLIPMAP_HALF_CELLS;
    ringVerts[vi++] = bakeIdxOf(0, gz);
    ringVerts[vi++] = 1.0;
  }
  // East edge (gx = 64, gz = 0..64)
  for (let gz = 0; gz < S; gz++) {
    ringVerts[vi++] = CLIPMAP_HALF_CELLS;
    ringVerts[vi++] = gz - CLIPMAP_HALF_CELLS;
    ringVerts[vi++] = bakeIdxOf(CLIPMAP_GRID_N, gz);
    ringVerts[vi++] = 1.0;
  }

  const pushSkirtQuads = (out: number[]) => {
    // Outward CCW winding in right-handed local frame (+X=east, +Y=up, -Z=north):
    for (let i = 0; i < CLIPMAP_GRID_N; i++) {
      // South edge (faces +Z outward)
      const r0 = i;
      const r1 = i + 1;
      const k0 = southStart + i;
      const k1 = southStart + i + 1;
      out.push(k0, k1, r1, k0, r1, r0);

      // North edge (faces -Z outward)
      const nr0 = CLIPMAP_GRID_N * S + i;
      const nr1 = nr0 + 1;
      const nk0 = northStart + i;
      const nk1 = northStart + i + 1;
      out.push(nr0, nr1, nk1, nr0, nk1, nk0);

      // West edge (faces -X outward)
      const wr0 = i * S;
      const wr1 = (i + 1) * S;
      const wk0 = westStart + i;
      const wk1 = westStart + i + 1;
      out.push(wk0, wr0, wr1, wk0, wr1, wk1);

      // East edge (faces +X outward)
      const er0 = i * S + CLIPMAP_GRID_N;
      const er1 = (i + 1) * S + CLIPMAP_GRID_N;
      const ek0 = eastStart + i;
      const ek1 = eastStart + i + 1;
      out.push(er0, ek0, ek1, er0, ek1, er1);
    }
  };

  const holeLo = CLIPMAP_HALF_CELLS - CLIPMAP_HOLE_HALF_CELLS; // 17
  const holeHi = CLIPMAP_HALF_CELLS + CLIPMAP_HOLE_HALF_CELLS; // 47

  const solidArr: number[] = [];
  const hollowArr: number[] = [];
  for (let gz = 0; gz < CLIPMAP_GRID_N; gz++) {
    for (let gx = 0; gx < CLIPMAP_GRID_N; gx++) {
      const a = gz * S + gx;
      const b = a + 1;
      const c = a + S;
      const d = c + 1;
      solidArr.push(a, b, d, a, d, c);
      const inHole = gx >= holeLo && gx < holeHi && gz >= holeLo && gz < holeHi;
      if (!inHole) {
        hollowArr.push(a, b, d, a, d, c);
      }
    }
  }
  const solidSurfaceIndexCount = solidArr.length;
  const hollowSurfaceIndexCount = hollowArr.length;
  pushSkirtQuads(solidArr);
  pushSkirtQuads(hollowArr);

  const centerGridCoords = new Float32Array(CENTER_HEIGHT_SIDE);
  for (let i = 0; i < CENTER_HEIGHT_SIDE; i++) {
    centerGridCoords[i] = (i - CENTER_HEIGHT_HALF) * CLIPMAP_BASE_CELL_M;
  }

  return {
    ringVerts,
    solidIndices: new Uint32Array(solidArr),
    hollowIndices: new Uint32Array(hollowArr),
    centerGridCoords,
    vertexCount,
    solidIndexCount: solidArr.length,
    hollowIndexCount: hollowArr.length,
    solidSurfaceIndexCount,
    hollowSurfaceIndexCount,
  };
}

/**
 * Snaps all 12 nested clipmap rings to exact discrete multiples of their `cellSizeM`
 * (`floor(cam / cellSize) * cellSize`) to eliminate vertex swimming, and flags only
 * rings whose snapped anchor moved (or when `forceAllDirty` is set).
 */
export function updateClipmapRings(
  camOffsetEastM: number,
  camOffsetNorthM: number,
  maxElevationMeters: number = TERRAIN_ELEVATION_SCALE_M,
  prevSnaps?: ReadonlyArray<readonly [number, number]> | null,
  forceAllDirty: boolean = false
): { rings: ClipmapRingState[]; anyDirty: boolean; treesDirty: boolean; snaps: Array<[number, number]> } {
  const relief = computeTerrainReliefBounds(maxElevationMeters);
  const rings: ClipmapRingState[] = new Array(CLIPMAP_RING_COUNT);
  const snaps: Array<[number, number]> = new Array(CLIPMAP_RING_COUNT);
  let anyDirty = false;
  let treesDirty = false;

  for (let L = 0; L < CLIPMAP_RING_COUNT; L++) {
    const cellSizeM = CLIPMAP_BASE_CELL_M * (1 << L);
    const snapCellE = Math.floor(camOffsetEastM / cellSizeM);
    const snapCellN = Math.floor(camOffsetNorthM / cellSizeM);
    const snapEastM = snapCellE * cellSizeM;
    const snapNorthM = snapCellN * cellSizeM;
    const halfSpan = CLIPMAP_HALF_CELLS * cellSizeM;

    const dirty =
      forceAllDirty ||
      !prevSnaps ||
      !prevSnaps[L] ||
      prevSnaps[L][0] !== snapCellE ||
      prevSnaps[L][1] !== snapCellN;
    if (dirty) {
      anyDirty = true;
      if (L <= 5) treesDirty = true; // rings 0..5 cover ±4,096 m tree placement footprint
    }

    const skirtDropM =
      L === CLIPMAP_RING_COUNT - 1
        ? relief.skirtDropM
        : Math.min(relief.skirtDropM, Math.max(12.0, cellSizeM * 1.75));

    let innerBounds: [number, number, number, number];
    if (L === 0) {
      innerBounds = [1e9, 1e9, -1e9, -1e9];
    } else {
      const prev = rings[L - 1];
      const prevHalf = CLIPMAP_HALF_CELLS * prev.cellSizeM;
      innerBounds = [
        prev.snapEastM - prevHalf,
        prev.snapNorthM - prevHalf,
        prev.snapEastM + prevHalf,
        prev.snapNorthM + prevHalf,
      ];
    }

    const parityX = ((snapCellE & 1) + 2) & 1;
    const parityZ = ((snapCellN & 1) + 2) & 1;

    // Right-handed local render frame: +X = east, +Y = up, -Z = north
    rings[L] = {
      level: L,
      cellSizeM,
      snapCellE,
      snapCellN,
      snapEastM,
      snapNorthM,
      skirtDropM,
      innerBounds,
      parityX,
      parityZ,
      dirty,
      aabbMin: [snapEastM - halfSpan, relief.minHeightM - skirtDropM, -(snapNorthM + halfSpan)],
      aabbMax: [snapEastM + halfSpan, relief.maxHeightM, -(snapNorthM - halfSpan)],
    };
    snaps[L] = [snapCellE, snapCellN];
  }

  return { rings, anyDirty, treesDirty, snaps };
}

/**
 * Packs `12` `ClipmapRingMeta` structs (`64` bytes each, `768` bytes total) into
 * overlapping `Float32Array` and `Uint32Array` views of `outBuffer`.
 *
 * WGSL layout per ring:
 *   0..15  originCellSkirt: vec4<f32>(snapEastM, snapNorthM, cellSizeM, skirtDropM)
 *   16..31 innerBounds:     vec4<f32>(minE, minN, maxE, maxN)
 *   32..47 morphMeta:       vec4<u32>(parityX, parityZ, isOutermost, ringIndex)
 *   48..63 flags:           vec4<u32>(dirtyFlag, 0, 0, 0)
 */
export function packClipmapRingMeta(
  rings: ReadonlyArray<ClipmapRingState>,
  f32: Float32Array,
  u32: Uint32Array
): void {
  const lastIdx = CLIPMAP_RING_COUNT - 1;
  for (let i = 0; i < rings.length; i++) {
    const r = rings[i];
    const b = i * CLIPMAP_RING_META_FLOATS;
    f32[b + 0] = r.snapEastM;
    f32[b + 1] = r.snapNorthM;
    f32[b + 2] = r.cellSizeM;
    f32[b + 3] = r.skirtDropM;
    f32[b + 4] = r.innerBounds[0];
    f32[b + 5] = r.innerBounds[1];
    f32[b + 6] = r.innerBounds[2];
    f32[b + 7] = r.innerBounds[3];
    u32[b + 8] = r.parityX >>> 0;
    u32[b + 9] = r.parityZ >>> 0;
    u32[b + 10] = r.level === lastIdx ? 1 : 0;
    u32[b + 11] = r.level >>> 0;
    u32[b + 12] = r.dirty ? 1 : 0;
    u32[b + 13] = 0;
    u32[b + 14] = 0;
    u32[b + 15] = 0;
  }
}
