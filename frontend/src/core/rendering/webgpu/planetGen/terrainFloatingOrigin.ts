/**
 * Zook Astro — Stage 5 Floating-Origin Tangent Frame, Patch Mesh & Camera Math
 *
 * Pure CPU `f64` math module (zero DOM, zero Three.js, zero GPU dependencies).
 * Keeps planetary coordinates in double precision and snaps `anchorDir` whenever
 * local camera displacement exceeds `snapThresholdM` (default 64 m) so GPU
 * vertex offsets stay tiny `f32` meters around `(0, 0, 0)` with zero jitter.
 *
 * Right-handed local render basis:
 *   +X = east,  +Y = up (anchorDir),  -Z = north  (so east × up = -north).
 */

export type Vec3 = [number, number, number];
export type TerrainCameraMode = 'overview' | 'first-person';

export const TERRAIN_ELEVATION_SCALE_M = 12000.0;
export const SURFACE_SCALE_COMPRESSION = 10.0;
export const MIN_COMPRESSED_SURFACE_RADIUS_M = 240_000;
export const DEFAULT_SNAP_THRESHOLD_M = 16.0;
export const DEFAULT_PATCH_GRID_N = 320;
export const DEFAULT_PATCH_INNER_SPAN_M = 640.0;
export const DEFAULT_PATCH_MID_SPAN_M = 11000.0;
export const DEFAULT_PATCH_OUTER_SPAN_M = 160000.0;
export const CENTER_HEIGHT_HALF = 5;
export const CENTER_HEIGHT_SIDE = CENTER_HEIGHT_HALF * 2 + 1;

/**
 * Compresses close-up horizontal planetary surface radius 10:1 so continents,
 * bays, craters, and mountains read dramatically from Overview and First-Person
 * without altering physical telemetry or orbital mechanics.
 */
export function compressSurfaceRadiusM(physicalRadiusM: number): number {
  return Math.max(MIN_COMPRESSED_SURFACE_RADIUS_M, physicalRadiusM / SURFACE_SCALE_COMPRESSION);
}

export interface TangentFrame {
  /** Unit sphere outward normal at the patch origin (`up === anchorDir`). */
  anchorDir: Vec3;
  east: Vec3;
  north: Vec3;
  up: Vec3;
  /** Residual camera offset in meters relative to `anchorDir` (kept within `snapThresholdM`). */
  camOffsetEastM: number;
  camOffsetNorthM: number;
  /** Cumulative meters traveled east/north across anchor snaps for world-locked tree placement. */
  worldOriginEastM: number;
  worldOriginNorthM: number;
}

export interface TerrainPatchMeshData {
  /** Packed `(dxEast, dzNorth)` pairs in meters (`Float32Array`, stride 2 floats). */
  vertices: Float32Array;
  indices: Uint32Array;
  /** Exact 1D coordinates (m) of the `11×11` center height readback window. */
  centerGridCoords: Float32Array;
  vertexCount: number;
  indexCount: number;
  gridN: number;
}

function normalize3(v: Vec3): Vec3 {
  const len = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / len, v[1] / len, v[2] / len];
}

function dot3(a: Vec3, b: Vec3): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

function cross3(a: Vec3, b: Vec3): Vec3 {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}

/**
 * Orthonormalizes `(east, north, up)` via Gram-Schmidt so `up` stays unit length
 * and `east × north = up`.
 */
export function orthonormalizeTangentBasis(upIn: Vec3, eastHint?: Vec3): {
  east: Vec3;
  north: Vec3;
  up: Vec3;
} {
  const up = normalize3(upIn);
  const worldNorth: Vec3 = Math.abs(up[1]) > 0.9995 ? [0, 0, up[1] > 0 ? -1 : 1] : [0, 1, 0];

  let east: Vec3;
  if (eastHint) {
    const d = dot3(eastHint, up);
    const proj: Vec3 = [eastHint[0] - up[0] * d, eastHint[1] - up[1] * d, eastHint[2] - up[2] * d];
    const len = Math.hypot(proj[0], proj[1], proj[2]);
    east = len > 1e-6 ? [proj[0] / len, proj[1] / len, proj[2] / len] : normalize3(cross3(worldNorth, up));
  } else {
    east = normalize3(cross3(worldNorth, up));
  }

  const north = normalize3(cross3(up, east));
  return { east, north, up };
}

/**
 * Matches `latLonDegToDir3D` in `sharedPlanetGpu.ts`:
 *   x = cos(lat)*sin(lon), y = sin(lat), z = cos(lat)*cos(lon).
 */
export function createTangentFrameFromLatLon(latDeg: number, lonDeg: number): TangentFrame {
  const latRad = (Math.max(-89.95, Math.min(89.95, latDeg)) * Math.PI) / 180;
  const lonRad = (lonDeg * Math.PI) / 180;
  const cosLat = Math.cos(latRad);
  const sinLat = Math.sin(latRad);
  const cosLon = Math.cos(lonRad);
  const sinLon = Math.sin(lonRad);

  const up: Vec3 = [cosLat * sinLon, sinLat, cosLat * cosLon];
  const eastHint: Vec3 = [cosLon, 0, -sinLon];
  const basis = orthonormalizeTangentBasis(up, eastHint);
  return {
    anchorDir: basis.up,
    east: basis.east,
    north: basis.north,
    up: basis.up,
    camOffsetEastM: 0,
    camOffsetNorthM: 0,
    worldOriginEastM: 0,
    worldOriginNorthM: 0,
  };
}

/**
 * Advances the camera horizontally in meters along local `(east, north)` and snaps
 * `anchorDir` in `f64` whenever residual offset exceeds `snapThresholdM`.
 */
export function advanceAndRecenterTangentFrame(
  frame: TangentFrame,
  deltaEastM: number,
  deltaNorthM: number,
  planetRadiusM: number,
  snapThresholdM: number = DEFAULT_SNAP_THRESHOLD_M
): { frame: TangentFrame; recentered: boolean } {
  const nextEast = frame.camOffsetEastM + deltaEastM;
  const nextNorth = frame.camOffsetNorthM + deltaNorthM;
  const dist = Math.hypot(nextEast, nextNorth);

  if (dist < snapThresholdM || planetRadiusM <= 1) {
    return {
      frame: { ...frame, camOffsetEastM: nextEast, camOffsetNorthM: nextNorth },
      recentered: false,
    };
  }

  const invR = 1 / planetRadiusM;
  const movedUp: Vec3 = normalize3([
    frame.anchorDir[0] + (frame.east[0] * nextEast + frame.north[0] * nextNorth) * invR,
    frame.anchorDir[1] + (frame.east[1] * nextEast + frame.north[1] * nextNorth) * invR,
    frame.anchorDir[2] + (frame.east[2] * nextEast + frame.north[2] * nextNorth) * invR,
  ]);

  const basis = orthonormalizeTangentBasis(movedUp, frame.east);
  return {
    frame: {
      anchorDir: basis.up,
      east: basis.east,
      north: basis.north,
      up: basis.up,
      camOffsetEastM: 0,
      camOffsetNorthM: 0,
      worldOriginEastM: frame.worldOriginEastM + nextEast,
      worldOriginNorthM: frame.worldOriginNorthM + nextNorth,
    },
    recentered: true,
  };
}

/** Converts the camera's exact `f64` position on the unit sphere back to `(lat, lon)` degrees. */
export function tangentFrameToLatLonDeg(
  frame: TangentFrame,
  planetRadiusM: number
): { lat: number; lon: number } {
  const invR = 1 / Math.max(1, planetRadiusM);
  const d = normalize3([
    frame.anchorDir[0] + (frame.east[0] * frame.camOffsetEastM + frame.north[0] * frame.camOffsetNorthM) * invR,
    frame.anchorDir[1] + (frame.east[1] * frame.camOffsetEastM + frame.north[1] * frame.camOffsetNorthM) * invR,
    frame.anchorDir[2] + (frame.east[2] * frame.camOffsetEastM + frame.north[2] * frame.camOffsetNorthM) * invR,
  ]);
  const lat = (Math.asin(Math.max(-1, Math.min(1, d[1]))) * 180) / Math.PI;
  const lon = (Math.atan2(d[0], d[2]) * 180) / Math.PI;
  return { lat, lon };
}

function smootherstep01(lo: number, hi: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - lo) / Math.max(1e-5, hi - lo)));
  return t * t * t * (t * (t * 6 - 15) + 10);
}

/**
 * Exact elevation-to-meters contract matching `terrainPatchCompute.wgsl` (`elevScaleKm = 12.0`).
 * Liquid worlds use a C²-smooth 4-zone hypsometric coastal shelf curve (`0` slope and
 * curvature at `seaLevel`, gentle beaches `< 100 m` at `altNorm = 0.05`, rising smoothly
 * to `12,000 m` peaks); dry/airless worlds use a continuous `pow(altNorm, 1.2)` curve.
 */
export function elevationToGroundMeters(
  elevation: number,
  seaLevel: number,
  hasLiquid: boolean,
  isNoSurface: boolean
): number {
  if (isNoSurface) return 0;
  const altNorm = Math.max(0, Math.min(1, (elevation - seaLevel) / Math.max(0.01, 1 - seaLevel)));
  if (hasLiquid && seaLevel > 0.001) {
    if (elevation <= seaLevel) return 0;
    const zLow = smootherstep01(0.0, 0.24, altNorm);
    const zMid = smootherstep01(0.18, 0.62, altNorm);
    const zHigh = smootherstep01(0.52, 1.0, altNorm);
    return (
      (altNorm * 0.12 * zLow +
        Math.pow(altNorm, 1.65) * 0.43 * (0.25 + 0.75 * zMid) +
        Math.pow(altNorm, 2.15) * 0.45 * (0.30 + 0.70 * zHigh)) *
      TERRAIN_ELEVATION_SCALE_M
    );
  }
  return Math.pow(altNorm, 1.2) * TERRAIN_ELEVATION_SCALE_M;
}

/**
 * Signed elevation in meters matching `terrainPatchCompute.wgsl` 1:1 (including
 * continuous negative bathymetry below `seaLevel` on liquid worlds).
 */
export function elevationToSignedMeters(
  elevation: number,
  seaLevel: number,
  hasLiquid: boolean,
  isNoSurface: boolean
): number {
  if (isNoSurface) return 0;
  if (hasLiquid && seaLevel > 0.001 && elevation <= seaLevel) {
    const depthNorm = Math.max(0, Math.min(1, (seaLevel - elevation) / Math.max(0.01, seaLevel)));
    if (depthNorm === 0) return 0;
    const bLow = smootherstep01(0.0, 0.20, depthNorm);
    return -(depthNorm * 0.14 * bLow + Math.pow(depthNorm, 1.45) * 0.86) * 10500.0;
  }
  return elevationToGroundMeters(elevation, seaLevel, hasLiquid, isNoSurface);
}

/**
 * Builds one static watertight quintic-warped grid storing `(dxEast, dzNorth)` offsets in meters.
 * Ultra-dense near `(0, 0)` (~4.0 m cell spacing at default 320×320) expanding smoothly
 * to `±outerSpanM` horizon without losing outer LOD coverage.
 */
export function createTerrainPatchMesh(
  gridN: number = DEFAULT_PATCH_GRID_N,
  innerSpanM: number = DEFAULT_PATCH_INNER_SPAN_M,
  outerSpanM: number = DEFAULT_PATCH_OUTER_SPAN_M,
  _midSpanM: number = DEFAULT_PATCH_MID_SPAN_M
): TerrainPatchMeshData {
  const n = Math.max(12, Math.floor(gridN));
  const rowStride = n + 1;
  const vertexCount = rowStride * rowStride;
  const vertices = new Float32Array(vertexCount * 2);
  const indices = new Uint32Array(n * n * 6);
  const centerGridCoords = new Float32Array(CENTER_HEIGHT_SIDE);

  const outerTerm = Math.max(0, outerSpanM - innerSpanM);
  const warpMag = (s: number): number => innerSpanM * s + outerTerm * Math.pow(s, 3.2);
  const warp = (t: number): number => Math.sign(t) * warpMag(Math.abs(t));

  let vIdx = 0;
  for (let iz = 0; iz <= n; iz++) {
    const tz = (iz / n) * 2 - 1;
    for (let ix = 0; ix <= n; ix++) {
      const tx = (ix / n) * 2 - 1;
      // C∞ smooth elliptical square-to-disc radial mapping: zero axis needle
      // slivers, zero diagonal corners, and smooth circular horizon matching fog.
      const ux = tx * Math.sqrt(Math.max(0, 1 - 0.5 * tz * tz));
      const uz = tz * Math.sqrt(Math.max(0, 1 - 0.5 * tx * tx));
      const s = Math.hypot(ux, uz);
      const scale = s > 1e-9 ? warpMag(s) / s : innerSpanM;
      vertices[vIdx++] = ux * scale;
      vertices[vIdx++] = uz * scale;
    }
  }

  const centerIdx = Math.floor(n / 2);
  for (let i = 0; i < CENTER_HEIGHT_SIDE; i++) {
    const t = ((centerIdx - CENTER_HEIGHT_HALF + i) / n) * 2 - 1;
    centerGridCoords[i] = warp(t);
  }

  let iIdx = 0;
  for (let iz = 0; iz < n; iz++) {
    for (let ix = 0; ix < n; ix++) {
      const a = iz * rowStride + ix;
      const b = a + 1;
      const c = a + rowStride;
      const d = c + 1;
      // Local render axes are (+east, +up, -north), so CCW upward winding is (a, b, d), (a, d, c).
      indices[iIdx++] = a;
      indices[iIdx++] = b;
      indices[iIdx++] = d;
      indices[iIdx++] = a;
      indices[iIdx++] = d;
      indices[iIdx++] = c;
    }
  }

  return { vertices, indices, centerGridCoords, vertexCount, indexCount: indices.length, gridN: n };
}

/**
 * Bilinearly samples the baked `11×11` center height window (`heights` indexed by
 * `iz * side + ix`) at local `(eastM, northM)` offset, clamping cleanly inside bounds.
 */
export function sampleCenterHeightBilinear(
  heights: Float32Array,
  coords: Float32Array,
  eastM: number,
  northM: number
): number {
  const side = coords.length;
  if (side < 2 || heights.length < side * side) return 0;

  const minC = coords[0];
  const maxC = coords[side - 1];
  const e = Math.max(minC, Math.min(maxC, eastM));
  const n = Math.max(minC, Math.min(maxC, northM));

  let ix = 0;
  while (ix < side - 2 && coords[ix + 1] < e) ix++;
  let iz = 0;
  while (iz < side - 2 && coords[iz + 1] < n) iz++;

  const dx = coords[ix + 1] - coords[ix];
  const dz = coords[iz + 1] - coords[iz];
  const tx = dx > 1e-6 ? Math.max(0, Math.min(1, (e - coords[ix]) / dx)) : 0;
  const tz = dz > 1e-6 ? Math.max(0, Math.min(1, (n - coords[iz]) / dz)) : 0;

  const h00 = heights[iz * side + ix];
  const h10 = heights[iz * side + ix + 1];
  const h01 = heights[(iz + 1) * side + ix];
  const h11 = heights[(iz + 1) * side + ix + 1];

  const h0 = h00 + (h10 - h00) * tx;
  const h1 = h01 + (h11 - h01) * tx;
  return h0 + (h1 - h0) * tz;
}

export interface PlanetCellOrigin {
  /** Authoritative `f64` planet-centered position of `anchorDir * R` (meters). */
  planetPosF64: Vec3;
  /** Snapped 1-meter signed `i32`-compatible planet-space cell ID (`floor(planetPosF64)`). */
  cell: [number, number, number];
  /** Residual offset inside `[0, 1)` meters (~60 nm precision when cast to `f32`). */
  frac: [number, number, number];
}

export interface PlanetCameraState {
  /** Authoritative `f64` planet-centered tile origin (`anchorDir * R`). */
  tileOriginPlanetF64: Vec3;
  /** Authoritative `f64` planet-centered camera position. */
  camPosPlanetF64: Vec3;
  /** CPU `f64`-subtracted `f32(tileOriginPlanetF64 - camPosPlanetF64)` in local render frame `(+X=east, +Y=up, -Z=north)`. */
  tileRelCam: Vec3;
  /** Unit look direction in local render frame `(+X=east, +Y=up, -Z=north)`. */
  lookDirLocal: Vec3;
  /** Camera height above `y = 0` datum in local tangent frame (meters). */
  camHeightM: number;
  nearM: number;
  farM: number;
  headingRad: number;
}

/**
 * Computes exact `f64` planet-space integer 1-meter cell ID + `[0, 1)` fractional offset
 * for `anchorDir * planetRadiusM` (clamped safely within signed `i32` range).
 */
export function computePlanetCellOrigin(
  anchorDir: Vec3,
  planetRadiusM: number
): PlanetCellOrigin {
  const R = Math.min(Math.max(planetRadiusM, 1000), 2_000_000_000);
  const px = anchorDir[0] * R;
  const py = anchorDir[1] * R;
  const pz = anchorDir[2] * R;
  const cx = Math.floor(px);
  const cy = Math.floor(py);
  const cz = Math.floor(pz);
  return {
    planetPosF64: [px, py, pz],
    cell: [cx, cy, cz],
    frac: [px - cx, py - cy, pz - cz],
  };
}

/**
 * Keeps authoritative tile origin and camera positions in `f64` planet-centered
 * coordinates, subtracting `tileOriginPlanetF64 - camPosPlanetF64` on the CPU
 * before casting to `f32` (`tileRelCam`) for GPU draw calls.
 */
export function computePlanetCameraState(
  frame: TangentFrame,
  planetRadiusM: number,
  surfaceFloorM: number,
  cameraMode: TerrainCameraMode,
  orbitYaw: number,
  orbitPitch: number,
  orbitDistM: number,
  fpYaw: number,
  fpPitch: number,
  eyeHeightM: number
): PlanetCameraState {
  const R = Math.max(planetRadiusM, 1000);
  const tileOriginPlanetF64: Vec3 = [
    frame.anchorDir[0] * R,
    frame.anchorDir[1] * R,
    frame.anchorDir[2] * R,
  ];

  let camLocalE: number;
  let camLocalN: number;
  let camLocalUp: number;
  let lookDirLocal: Vec3;
  let nearM: number;
  let farM: number;
  let headingRad: number;

  if (cameraMode === 'overview') {
    const cp = Math.cos(orbitPitch);
    const sp = Math.sin(orbitPitch);
    camLocalE = frame.camOffsetEastM - Math.sin(orbitYaw) * cp * orbitDistM;
    camLocalN = frame.camOffsetNorthM - Math.cos(orbitYaw) * cp * orbitDistM;
    camLocalUp = surfaceFloorM + sp * orbitDistM;
    lookDirLocal = normalize3([
      Math.sin(orbitYaw) * cp,
      -sp,
      -Math.cos(orbitYaw) * cp,
    ]);
    nearM = Math.max(2.0, Math.min(200.0, orbitDistM * 0.015));
    farM = 280000;
    headingRad = orbitYaw;
  } else {
    camLocalE = frame.camOffsetEastM;
    camLocalN = frame.camOffsetNorthM;
    camLocalUp = surfaceFloorM + eyeHeightM;
    const cp = Math.cos(fpPitch);
    lookDirLocal = normalize3([
      Math.sin(fpYaw) * cp,
      Math.sin(fpPitch),
      -Math.cos(fpYaw) * cp,
    ]);
    nearM = 0.5;
    farM = 220000;
    headingRad = fpYaw;
  }

  const camPosPlanetF64: Vec3 = [
    tileOriginPlanetF64[0] + frame.east[0] * camLocalE + frame.north[0] * camLocalN + frame.up[0] * camLocalUp,
    tileOriginPlanetF64[1] + frame.east[1] * camLocalE + frame.north[1] * camLocalN + frame.up[1] * camLocalUp,
    tileOriginPlanetF64[2] + frame.east[2] * camLocalE + frame.north[2] * camLocalN + frame.up[2] * camLocalUp,
  ];

  const deltaPlanetF64: Vec3 = [
    tileOriginPlanetF64[0] - camPosPlanetF64[0],
    tileOriginPlanetF64[1] - camPosPlanetF64[1],
    tileOriginPlanetF64[2] - camPosPlanetF64[2],
  ];

  const tileRelCam: Vec3 = [
    Math.fround(dot3(deltaPlanetF64, frame.east)),
    Math.fround(dot3(deltaPlanetF64, frame.up)),
    Math.fround(-dot3(deltaPlanetF64, frame.north)),
  ];

  return {
    tileOriginPlanetF64,
    camPosPlanetF64,
    tileRelCam,
    lookDirLocal,
    camHeightM: camLocalUp,
    nearM,
    farM,
    headingRad,
  };
}

/**
 * Computes exact `f64` `(anchorDir * planetRadiusM) mod periodM` wrapped into `[0, periodM)`
 * so snap-invariant periodic fragment noise never swims or loses `f32` precision at any radius.
 */
export function computeAnchorMetricMod(
  anchorDir: Vec3,
  planetRadiusM: number,
  periodM: number = 1024
): Vec3 {
  const modPos = (v: number): number => (((v * planetRadiusM) % periodM) + periodM) % periodM;
  return [modPos(anchorDir[0]), modPos(anchorDir[1]), modPos(anchorDir[2])];
}

/** Column-major WebGPU perspective matrix mapping depth strictly to `[0, 1]`. */
export function buildPerspectiveMatrix(
  fovYRad: number,
  aspect: number,
  near: number,
  far: number,
  out: Float32Array = new Float32Array(16)
): Float32Array {
  const f = 1.0 / Math.tan(fovYRad * 0.5);
  const safeAspect = Math.max(0.1, aspect);
  const invRange = 1.0 / (near - far);

  out.fill(0);
  out[0] = f / safeAspect;
  out[5] = f;
  out[10] = far * invRange;
  out[11] = -1;
  out[14] = far * near * invRange;
  return out;
}

/** Column-major right-handed look-at matrix. */
export function buildLookAtMatrix(
  eye: Vec3,
  target: Vec3,
  up: Vec3,
  out: Float32Array = new Float32Array(16)
): Float32Array {
  const z = normalize3([eye[0] - target[0], eye[1] - target[1], eye[2] - target[2]]);
  const x = normalize3(cross3(up, z));
  const y = cross3(z, x);

  out[0] = x[0]; out[1] = y[0]; out[2] = z[0]; out[3] = 0;
  out[4] = x[1]; out[5] = y[1]; out[6] = z[1]; out[7] = 0;
  out[8] = x[2]; out[9] = y[2]; out[10] = z[2]; out[11] = 0;
  out[12] = -dot3(x, eye);
  out[13] = -dot3(y, eye);
  out[14] = -dot3(z, eye);
  out[15] = 1;
  return out;
}

/** Column-major 4x4 matrix multiply `out = a * b`. */
export function multiplyMat4(
  a: Float32Array,
  b: Float32Array,
  out: Float32Array = new Float32Array(16)
): Float32Array {
  for (let col = 0; col < 4; col++) {
    const b0 = b[col * 4 + 0];
    const b1 = b[col * 4 + 1];
    const b2 = b[col * 4 + 2];
    const b3 = b[col * 4 + 3];
    out[col * 4 + 0] = a[0] * b0 + a[4] * b1 + a[8] * b2 + a[12] * b3;
    out[col * 4 + 1] = a[1] * b0 + a[5] * b1 + a[9] * b2 + a[13] * b3;
    out[col * 4 + 2] = a[2] * b0 + a[6] * b1 + a[10] * b2 + a[14] * b3;
    out[col * 4 + 3] = a[3] * b0 + a[7] * b1 + a[11] * b2 + a[15] * b3;
  }
  return out;
}

/** Column-major 4x4 matrix inverse (Gauss-Jordan / cofactor expansion). */
export function invertMat4(
  m: Float32Array,
  out: Float32Array = new Float32Array(16)
): Float32Array {
  const m00 = m[0], m01 = m[1], m02 = m[2], m03 = m[3];
  const m10 = m[4], m11 = m[5], m12 = m[6], m13 = m[7];
  const m20 = m[8], m21 = m[9], m22 = m[10], m23 = m[11];
  const m30 = m[12], m31 = m[13], m32 = m[14], m33 = m[15];

  const b00 = m00 * m11 - m01 * m10;
  const b01 = m00 * m12 - m02 * m10;
  const b02 = m00 * m13 - m03 * m10;
  const b03 = m01 * m12 - m02 * m11;
  const b04 = m01 * m13 - m03 * m11;
  const b05 = m02 * m13 - m03 * m12;
  const b06 = m20 * m31 - m21 * m30;
  const b07 = m20 * m32 - m22 * m30;
  const b08 = m20 * m33 - m23 * m30;
  const b09 = m21 * m32 - m22 * m31;
  const b10 = m21 * m33 - m23 * m31;
  const b11 = m22 * m33 - m23 * m32;

  const det = b00 * b11 - b01 * b10 + b02 * b09 + b03 * b08 - b04 * b07 + b05 * b06;
  if (Math.abs(det) < 1e-18) {
    out.fill(0);
    out[0] = out[5] = out[10] = out[15] = 1;
    return out;
  }
  const inv = 1.0 / det;

  out[0] = (m11 * b11 - m12 * b10 + m13 * b09) * inv;
  out[1] = (m02 * b10 - m01 * b11 - m03 * b09) * inv;
  out[2] = (m31 * b05 - m32 * b04 + m33 * b03) * inv;
  out[3] = (m22 * b04 - m21 * b05 - m23 * b03) * inv;
  out[4] = (m12 * b08 - m10 * b11 - m13 * b07) * inv;
  out[5] = (m00 * b11 - m02 * b08 + m03 * b07) * inv;
  out[6] = (m32 * b02 - m30 * b05 - m33 * b01) * inv;
  out[7] = (m20 * b05 - m22 * b02 + m23 * b01) * inv;
  out[8] = (m10 * b10 - m11 * b08 + m13 * b06) * inv;
  out[9] = (m01 * b08 - m00 * b10 - m03 * b06) * inv;
  out[10] = (m30 * b04 - m31 * b02 + m33 * b00) * inv;
  out[11] = (m21 * b02 - m20 * b04 - m23 * b00) * inv;
  out[12] = (m11 * b07 - m10 * b09 - m12 * b06) * inv;
  out[13] = (m00 * b09 - m01 * b07 + m02 * b06) * inv;
  out[14] = (m31 * b01 - m30 * b03 - m32 * b00) * inv;
  out[15] = (m20 * b03 - m21 * b01 + m22 * b00) * inv;
  return out;
}

/**
 * Computes unit sun direction in local render frame `(+X=east, +Y=up, -Z=north)`.
 * `0°` = sunrise (East), `90°` = high noon (South-high), `180°` = sunset (West), `270°` = midnight.
 */
export function computeSunDirLocal(timeOfDayDeg: number): Vec3 {
  const rad = (timeOfDayDeg * Math.PI) / 180;
  const x = Math.cos(rad) * 0.92;
  const y = Math.sin(rad) * 0.86;
  const z = 0.36; // slight southward tilt for rich terrain relief shadows
  return normalize3([x, y, z]);
}
