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

export const TERRAIN_ELEVATION_SCALE_M = 10500.0;
export const SURFACE_SCALE_COMPRESSION = 10.0;
export const MIN_COMPRESSED_SURFACE_RADIUS_M = 240_000;
export const DEFAULT_SNAP_THRESHOLD_M = 16.0;
export const DEFAULT_PATCH_GRID_N = 320;
export const DEFAULT_PATCH_INNER_SPAN_M = 640.0;
export const DEFAULT_PATCH_MID_SPAN_M = 11000.0;
export const DEFAULT_PATCH_OUTER_SPAN_M = 160000.0;
export const CENTER_HEIGHT_HALF = 12;
export const CENTER_HEIGHT_SIDE = CENTER_HEIGHT_HALF * 2 + 1;
export const SDF_PROBE_GRID_SIDE = 5;
export const SDF_PROBE_GRID_STEP_M = 2.0;
export const SDF_PROBE_GRID_HALF_M = ((SDF_PROBE_GRID_SIDE - 1) * SDF_PROBE_GRID_STEP_M) * 0.5;
export const SDF_PROBE_FLOAT_COUNT = 36;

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
 * Parallel-transports `(prevEast, prevUp)` along the minimal geodesic rotation taking
 * `prevUp` to `nextUp`, avoiding pole/gimbal singularities across cube-face seams.
 */
export function parallelTransportTangentBasis(
  prevUp: Vec3,
  prevEast: Vec3,
  nextUp: Vec3
): { east: Vec3; north: Vec3; up: Vec3 } {
  const u0 = normalize3(prevUp);
  const u1 = normalize3(nextUp);
  const c = dot3(u0, u1);
  if (c > 1 - 1e-12) {
    return orthonormalizeTangentBasis(u1, prevEast);
  }
  if (c < -1 + 1e-6) {
    return orthonormalizeTangentBasis(u1, prevEast);
  }
  const d = dot3(prevEast, u1) / (1 + c);
  const east = normalize3([
    prevEast[0] - d * (u0[0] + u1[0]),
    prevEast[1] - d * (u0[1] + u1[1]),
    prevEast[2] - d * (u0[2] + u1[2]),
  ]);
  const north = normalize3(cross3(u1, east));
  return { east, north, up: u1 };
}

/**
 * Advances the camera horizontally in meters along local `(east, north)` and snaps
 * `anchorDir` in `f64` whenever residual offset exceeds `snapThresholdM`, using
 * minimal-rotation parallel transport so crossing seams never snaps or flips.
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

  const basis = parallelTransportTangentBasis(frame.up, frame.east, movedUp);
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

function smoothstep01(lo: number, hi: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - lo) / Math.max(1e-5, hi - lo)));
  return t * t * (3 - 2 * t);
}

/**
 * Exact elevation-to-meters contract matching `evalMacroElevationMeters` in `samplePlanet.wgsl`.
 * Keeps normal continents/plains gently sloped (`<= 3.8 km`) while mountain ranges and shield
 * volcanoes shoot up to `maxElevationMeters` (~10 km average Earth up to 25–42 km low-g worlds).
 */
export function elevationToGroundMeters(
  elevation: number,
  seaLevel: number,
  hasLiquid: boolean,
  isNoSurface: boolean,
  maxElevationMeters: number = TERRAIN_ELEVATION_SCALE_M
): number {
  if (isNoSurface) return 0;
  const maxElevM = Math.max(0, Math.min(45000, maxElevationMeters));
  if (maxElevM <= 0) return 0;
  const altNorm = Math.max(0, Math.min(1, (elevation - seaLevel) / Math.max(0.01, 1 - seaLevel)));
  if (altNorm <= 0) return 0;
  const baseCap = Math.min(3800.0, maxElevM * 0.48);
  const extraRelief = Math.max(0.0, maxElevM - baseCap);
  const shelfRamp = hasLiquid && seaLevel > 0.001 ? smootherstep01(0.0, 0.18, altNorm) : 1.0;
  const baseLand = altNorm * baseCap * (0.28 + 0.72 * shelfRamp);
  const peakMask = smoothstep01(0.38, 0.88, altNorm);
  return baseLand + Math.pow(peakMask, 1.85) * extraRelief;
}

/**
 * Signed elevation in meters matching `terrainPatchCompute.wgsl` 1:1 (including
 * relief-scaled negative bathymetry below `seaLevel` on liquid worlds).
 */
export function elevationToSignedMeters(
  elevation: number,
  seaLevel: number,
  hasLiquid: boolean,
  isNoSurface: boolean,
  maxElevationMeters: number = TERRAIN_ELEVATION_SCALE_M
): number {
  if (isNoSurface) return 0;
  if (hasLiquid && seaLevel > 0.001 && elevation <= seaLevel) {
    const depthNorm = Math.max(0, Math.min(1, (seaLevel - elevation) / Math.max(0.01, seaLevel)));
    if (depthNorm === 0) return 0;
    const reliefScale = Math.max(0.45, Math.min(1.8, maxElevationMeters / 10500.0));
    const bLow = smootherstep01(0.0, 0.20, depthNorm);
    return -(depthNorm * 0.14 * bLow + Math.pow(depthNorm, 1.45) * 0.86) * 10500.0 * reliefScale;
  }
  return elevationToGroundMeters(elevation, seaLevel, hasLiquid, isNoSurface, maxElevationMeters);
}

export function computeAtmosphericScaleHeightKm(gravityG: number): number {
  const g = Number.isFinite(gravityG) && gravityG > 0 ? gravityG : 1.0;
  return 8.4 / Math.max(0.2, g);
}

/**
 * Barometric local atmospheric pressure (bar) at a given surface/camera altitude.
 * Matches HUD telemetry (`H = 8.4 / max(0.2, g)` km) and clamps below sea level on
 * liquid-covered worlds (`0 m`) or deep dry basins (`-8 km`).
 */
export function computeLocalPressureBar(
  seaLevelPressureBar: number,
  altitudeMeters: number,
  gravityG: number,
  hasLiquidSurface: boolean = false
): number {
  if (!Number.isFinite(seaLevelPressureBar) || seaLevelPressureBar <= 0) return 0;
  const minAltKm = hasLiquidSurface ? 0 : -8.0;
  const effAltKm = Math.max(minAltKm, altitudeMeters * 0.001);
  const scaleHeightKm = computeAtmosphericScaleHeightKm(gravityG);
  return Math.max(0, seaLevelPressureBar * Math.exp(-effAltKm / scaleHeightKm));
}

/**
 * Continuous Rayleigh-style sky/atmosphere opacity [0..1] derived from local barometric
 * pressure (bar). Near-vacuum altitudes darken smoothly toward starry space while
 * dense sea-level or Venusian atmospheres reach full sky opacity.
 */
export function computeLocalSkyOpacity(
  localPressureBar: number,
  isNoSurface: boolean = false
): number {
  if (isNoSurface) return 0.78;
  if (!Number.isFinite(localPressureBar) || localPressureBar <= 0.0005) return 0.0;
  const raw = 1.0 - Math.exp(-Math.pow(localPressureBar / 0.28, 0.62));
  return Math.max(0, Math.min(1, raw));
}

/**
 * Maps atmospheric surface pressure (bar) to a fog distance multiplier.
 * Vacuum worlds (`< 0.005 bar`) return `0` (zero fog); dense atmospheres
 * (`5–100+ bar`) collapse visibility down to moody, enveloping haze.
 */
export function computeAtmoFogDistanceScale(pressureBar: number): number {
  if (!Number.isFinite(pressureBar) || pressureBar < 0.005) return 0;
  if (pressureBar <= 0.3) {
    const t = (pressureBar - 0.005) / 0.295;
    return 1.65 - t * 0.35; // 1.65x -> 1.30x (thin Mars-like haze)
  }
  if (pressureBar <= 1.2) {
    const t = (pressureBar - 0.3) / 0.9;
    return 1.3 - t * 0.35; // 1.30x -> 0.95x (Earth-like aerial perspective)
  }
  // Thick/crushing atmospheres drop rapidly: 2.5 bar ≈ 0.42x, 10 bar ≈ 0.18x, 60 bar ≈ 0.055x
  return Math.max(0.032, 0.95 / Math.pow(pressureBar / 1.0, 0.72));
}

export interface TerrainReliefBounds {
  maxElevationMeters: number;
  reliefScale: number;
  minHeightM: number;
  maxHeightM: number;
  skirtDropM: number;
  overviewFarM: number;
  fpFarM: number;
  maxOrbitDistM: number;
  fogMaxDistOverviewM: number;
  fogMaxDistFpM: number;
}

export interface ClipmapRingBounds {
  ringSpanM: number;
  skirtDropM: number;
  min: Vec3;
  max: Vec3;
}

/**
 * Derives relief-scaled vertical bounds, camera far planes, pressure-coupled fog
 * distances, orbit zoom limits, and vertical perimeter skirt depths so 25–42 km peaks
 * never clip or cull and dense atmospheres look visibly foggier.
 */
export function computeTerrainReliefBounds(
  maxElevationMeters: number = TERRAIN_ELEVATION_SCALE_M,
  outerSpanM: number = DEFAULT_PATCH_OUTER_SPAN_M,
  pressureBar: number = 1.0
): TerrainReliefBounds {
  const maxElevM = Math.max(0, Math.min(45000, maxElevationMeters));
  const reliefScale = Math.max(0.35, Math.min(4.5, maxElevM / 10500.0));
  const bathyScale = Math.max(0.45, Math.min(1.8, reliefScale));
  const minHeightM = -10500 * bathyScale - 2000;
  const maxHeightM = maxElevM + Math.max(1500, 3500 * reliefScale);
  const skirtDropM = Math.max(1500, maxElevM * 0.25 + 1500);
  const spanPad = Math.max(outerSpanM * 0.75, maxHeightM * 4.0);
  const fogScale = computeAtmoFogDistanceScale(pressureBar);
  const baseFogOverview = Math.max(72000, 72000 + Math.max(0, maxElevM - 10500) * 1.4);
  const baseFogFp = Math.max(54000, 54000 + Math.max(0, maxElevM - 10500) * 1.1);
  return {
    maxElevationMeters: maxElevM,
    reliefScale,
    minHeightM,
    maxHeightM,
    skirtDropM,
    overviewFarM: Math.max(280000, outerSpanM + spanPad),
    fpFarM: Math.max(220000, outerSpanM + spanPad * 0.75),
    maxOrbitDistM: Math.max(55000, maxElevM * 3.2 + 25000),
    fogMaxDistOverviewM: fogScale > 0 ? Math.max(1800, baseFogOverview * fogScale) : 140000,
    fogMaxDistFpM: fogScale > 0 ? Math.max(1400, baseFogFp * fogScale) : 140000,
  };
}

/** Builds conservative relief-scaled local AABBs and skirt depths for nested clipmap rings. */
export function createClipmapRingBounds(
  ringSpansM: ReadonlyArray<number>,
  maxElevationMeters: number = TERRAIN_ELEVATION_SCALE_M
): ClipmapRingBounds[] {
  const b = computeTerrainReliefBounds(maxElevationMeters);
  return ringSpansM.map((span) => ({
    ringSpanM: span,
    skirtDropM: b.skirtDropM,
    min: [-span, b.minHeightM - b.skirtDropM, -span],
    max: [span, b.maxHeightM, span],
  }));
}

/**
 * Conservative Gribb-Hartmann AABB frustum test for column-major WebGPU `[0, 1]` NDC matrices.
 */
export function isBoxInsideFrustum(
  min: Vec3,
  max: Vec3,
  m: Float32Array
): boolean {
  const r0x = m[0], r0y = m[4], r0z = m[8], r0w = m[12];
  const r1x = m[1], r1y = m[5], r1z = m[9], r1w = m[13];
  const r2x = m[2], r2y = m[6], r2z = m[10], r2w = m[14];
  const r3x = m[3], r3y = m[7], r3z = m[11], r3w = m[15];

  const planes: Array<[number, number, number, number]> = [
    [r3x + r0x, r3y + r0y, r3z + r0z, r3w + r0w], // Left
    [r3x - r0x, r3y - r0y, r3z - r0z, r3w - r0w], // Right
    [r3x + r1x, r3y + r1y, r3z + r1z, r3w + r1w], // Bottom
    [r3x - r1x, r3y - r1y, r3z - r1z, r3w - r1w], // Top
    [r2x, r2y, r2z, r2w],                         // Near (z >= 0)
    [r3x - r2x, r3y - r2y, r3z - r2z, r3w - r2w], // Far (z <= w)
  ];

  for (let i = 0; i < 6; i++) {
    const [a, b, c, d] = planes[i];
    const px = a >= 0 ? max[0] : min[0];
    const py = b >= 0 ? max[1] : min[1];
    const pz = c >= 0 ? max[2] : min[2];
    if (a * px + b * py + c * pz + d < 0) {
      return false;
    }
  }
  return true;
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

  const tOf = (i: number): number => Math.max(-1, Math.min(1, ((i - 1) / Math.max(1, n - 2)) * 2 - 1));
  let vIdx = 0;
  for (let iz = 0; iz <= n; iz++) {
    const tz = tOf(iz);
    for (let ix = 0; ix <= n; ix++) {
      const tx = tOf(ix);
      // C∞ smooth elliptical square-to-disc radial mapping; outer ring (0 / n) shares
      // exact rim XZ with its inner neighbor and drops vertically by skirtDropM in vs_main.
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
    const t = tOf(centerIdx - CENTER_HEIGHT_HALF + i);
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

/**
 * Frame-rate-independent exponential velocity smoothing for buttery-smooth
 * First-Person WASD acceleration and deceleration.
 */
export function stepDampedVelocity(
  curE: number,
  curN: number,
  targetE: number,
  targetN: number,
  dt: number,
  rate: number = 12.0
): [number, number] {
  const safeDt = Number.isFinite(dt) && dt > 0 ? Math.min(0.25, dt) : 0;
  if (safeDt === 0) return [curE, curN];
  const alpha = 1.0 - Math.exp(-Math.max(0.1, rate) * safeDt);
  return [curE + (targetE - curE) * alpha, curN + (targetN - curN) * alpha];
}

/**
 * Frame-rate-independent exponential vertical ground-floor smoothing with an
 * uphill anti-clip clamp so First-Person walking glides smoothly over hills
 * without bouncing or clipping underground.
 */
export function stepSmoothGroundFloor(
  curFloorM: number,
  targetFloorM: number,
  dt: number,
  eyeHeightM: number,
  rate: number = 16.0
): number {
  const safeDt = Number.isFinite(dt) && dt > 0 ? Math.min(0.25, dt) : 0;
  if (safeDt === 0) return curFloorM;
  const alpha = 1.0 - Math.exp(-Math.max(0.1, rate) * safeDt);
  const smoothed = curFloorM + (targetFloorM - curFloorM) * alpha;
  const maxLagDownM = Math.max(0.35, Math.max(0.1, eyeHeightM) * 0.35);
  return Math.max(smoothed, targetFloorM - maxLagDownM);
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
  /** Unit camera up vector in local render frame (continuous spherical up in First-Person). */
  upLocal: Vec3;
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
  eyeHeightM: number,
  maxElevationMeters: number = TERRAIN_ELEVATION_SCALE_M
): PlanetCameraState {
  const reliefBounds = computeTerrainReliefBounds(maxElevationMeters);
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
  let upLocal: Vec3;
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
    upLocal = [0, 1, 0];
    const altApprox = Math.max(20, Math.abs(sp * orbitDistM));
    nearM = Math.max(1.0, Math.min(250.0, Math.min(orbitDistM, altApprox) * 0.02));
    farM = reliefBounds.overviewFarM;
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
    upLocal = [0, 1, 0];
    nearM = Math.max(0.25, Math.min(25.0, Math.max(0.5, eyeHeightM) * 0.15));
    farM = reliefBounds.fpFarM;
    headingRad = fpYaw;
  }

  const camPosPlanetF64: Vec3 = [
    tileOriginPlanetF64[0] + frame.east[0] * camLocalE + frame.north[0] * camLocalN + frame.up[0] * camLocalUp,
    tileOriginPlanetF64[1] + frame.east[1] * camLocalE + frame.north[1] * camLocalN + frame.up[1] * camLocalUp,
    tileOriginPlanetF64[2] + frame.east[2] * camLocalE + frame.north[2] * camLocalN + frame.up[2] * camLocalUp,
  ];

  if (cameraMode === 'first-person') {
    // Orient First-Person camera smoothly to continuous spherical up = normalize(camPos_f64)
    const camUpPlanetF64 = normalize3(camPosPlanetF64);
    const camUpLocal = normalize3([
      dot3(camUpPlanetF64, frame.east),
      dot3(camUpPlanetF64, frame.up),
      -dot3(camUpPlanetF64, frame.north),
    ]);
    const basis = parallelTransportTangentBasis([0, 1, 0], [1, 0, 0], camUpLocal);
    const cp = Math.cos(fpPitch);
    const sp = Math.sin(fpPitch);
    const sy = Math.sin(fpYaw);
    const cy = Math.cos(fpYaw);
    // basis.north is +Z (south) in right-handed local frame (+east, +up, -north)
    const fwdX = basis.east[0] * sy + basis.north[0] * cy;
    const fwdY = basis.east[1] * sy + basis.north[1] * cy;
    const fwdZ = basis.east[2] * sy + basis.north[2] * cy;
    lookDirLocal = normalize3([
      fwdX * cp + basis.up[0] * sp,
      fwdY * cp + basis.up[1] * sp,
      fwdZ * cp + basis.up[2] * sp,
    ]);
    upLocal = basis.up;
  }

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
    upLocal,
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

/**
 * Column-major WebGPU Reverse-Z infinite-far perspective matrix:
 * maps `z_view = -near -> 1.0`, `z_view = -infinity -> 0.0` for uniform
 * floating-point depth precision from eye height (0.25 m) to planetary orbit.
 */
export function buildReverseZInfinitePerspectiveMatrix(
  fovYRad: number,
  aspect: number,
  near: number,
  out: Float32Array = new Float32Array(16)
): Float32Array {
  const f = 1.0 / Math.tan(fovYRad * 0.5);
  const safeAspect = Math.max(0.1, aspect);
  out.fill(0);
  out[0] = f / safeAspect;
  out[5] = f;
  out[10] = 0;
  out[11] = -1;
  out[14] = Math.max(1e-3, near);
  return out;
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

export interface SdfProbeReadback {
  /** 5×5 local floor altitudes (m, radial) around feet at 2 m spacing (`[-4, -2, 0, +2, +4]`). */
  floorPatch25: Float32Array;
  /** Exact 3D SDF floor altitude at `(0, 0)` feet position (m). */
  centerFloorAltM: number;
  /** Overhead 3D SDF ceiling altitude (m), or large value when open sky. */
  ceilingAltM: number;
  /** Signed distance from camera eye to nearest 3D SDF solid surface (m). */
  camSdfDistM: number;
  /** Volumetric cave mask `[0..1]` at camera/feet location. */
  caveMask: number;
  /** Unit outward 3D SDF normal at camera/wall in local render frame `(+X=east, +Y=up, -Z=north)`. */
  wallNormal: Vec3;
  /** Recommended push-out distance (m) when penetrating or grazing a wall. */
  pushOutM: number;
}

export interface SdfWallPushOutResult {
  velE: number;
  velN: number;
  pushE: number;
  pushN: number;
  collided: boolean;
}

/**
 * Unpacks the 144-byte (36-float) `sdfProbeOut` GPU readback buffer:
 *   `[0..24]`  5×5 floor altitudes at 2 m spacing (`[-4, -2, 0, +2, +4]`), row-major `(iz * 5 + ix)`
 *   `[25..28]` `(centerFloorAltM, ceilingAltM, camSdfDistM, caveMask)`
 *   `[29..32]` `(wallNx, wallNy, wallNz, pushOutM)` in local render frame `(+X=east, +Y=up, -Z=north)`
 *   `[33..35]` reserved
 */
export function parseSdfProbeReadback(floats36: ArrayLike<number>): SdfProbeReadback {
  const safeFinite = (v: number | undefined, fallback: number): number =>
    typeof v === 'number' && Number.isFinite(v) ? v : fallback;

  const centerFloorAltM = safeFinite(floats36[25], 0);
  const floorPatch25 = new Float32Array(SDF_PROBE_GRID_SIDE * SDF_PROBE_GRID_SIDE);
  for (let i = 0; i < 25; i++) {
    floorPatch25[i] = safeFinite(floats36[i], centerFloorAltM);
  }

  const ceilingAltM = safeFinite(floats36[26], 1e6);
  const camSdfDistM = safeFinite(floats36[27], 1e6);
  const caveMask = Math.max(0, Math.min(1, safeFinite(floats36[28], 0)));

  const rawNx = safeFinite(floats36[29], 0);
  const rawNy = safeFinite(floats36[30], 1);
  const rawNz = safeFinite(floats36[31], 0);
  const nLen = Math.hypot(rawNx, rawNy, rawNz);
  const wallNormal: Vec3 =
    nLen > 1e-5 ? [rawNx / nLen, rawNy / nLen, rawNz / nLen] : [0, 1, 0];
  const pushOutM = Math.max(0, safeFinite(floats36[32], 0));

  return {
    floorPatch25,
    centerFloorAltM,
    ceilingAltM,
    camSdfDistM,
    caveMask,
    wallNormal,
    pushOutM,
  };
}

/**
 * Bilinearly samples the 5×5 local 3D SDF floor patch (`[-4, -2, 0, +2, +4]` m at 2 m spacing,
 * indexed `iz * 5 + ix` with `ix` = east, `iz` = north) at `(eastM, northM)`, clamped safely
 * to `[-4, +4]` m so walking under overhangs or inside caves follows the floor without roof snaps.
 */
export function sampleSdfFloorPatchBilinear(
  floor25: ArrayLike<number>,
  eastM: number,
  northM: number
): number {
  if (floor25.length < 25) return 0;
  const e = Math.max(-SDF_PROBE_GRID_HALF_M, Math.min(SDF_PROBE_GRID_HALF_M, eastM));
  const n = Math.max(-SDF_PROBE_GRID_HALF_M, Math.min(SDF_PROBE_GRID_HALF_M, northM));

  const gx = (e + SDF_PROBE_GRID_HALF_M) / SDF_PROBE_GRID_STEP_M;
  const gz = (n + SDF_PROBE_GRID_HALF_M) / SDF_PROBE_GRID_STEP_M;
  const ix0 = Math.min(SDF_PROBE_GRID_SIDE - 2, Math.max(0, Math.floor(gx)));
  const iz0 = Math.min(SDF_PROBE_GRID_SIDE - 2, Math.max(0, Math.floor(gz)));
  const tx = Math.max(0, Math.min(1, gx - ix0));
  const tz = Math.max(0, Math.min(1, gz - iz0));

  const h00 = floor25[iz0 * SDF_PROBE_GRID_SIDE + ix0];
  const h10 = floor25[iz0 * SDF_PROBE_GRID_SIDE + ix0 + 1];
  const h01 = floor25[(iz0 + 1) * SDF_PROBE_GRID_SIDE + ix0];
  const h11 = floor25[(iz0 + 1) * SDF_PROBE_GRID_SIDE + ix0 + 1];

  const h0 = h00 + (h10 - h00) * tx;
  const h1 = h01 + (h11 - h01) * tx;
  return h0 + (h1 - h0) * tz;
}

/**
 * Resolves 3D SDF wall/cliff/cave-side collision in First-Person mode by projecting out
 * inward horizontal velocity along the wall normal and returning a smooth outward push
 * displacement `(pushE, pushN)` when `camSdfDistM < minClearanceM` or `pushOutM > 0`.
 *
 * `wallNormal` is in local render frame `(+X=east, +Y=up, -Z=north)`, so horizontal
 * outward direction in `(east, north)` is `(wallNormal[0], -wallNormal[2])`.
 */
export function applySdfWallPushOut(
  velE: number,
  velN: number,
  camSdfDistM: number,
  wallNormal: Vec3,
  pushOutM: number,
  minClearanceM: number = 0.85
): SdfWallPushOutResult {
  const safeClearance = Math.max(0.05, Number.isFinite(minClearanceM) ? minClearanceM : 0.85);
  const penFromDist = Number.isFinite(camSdfDistM) ? Math.max(0, safeClearance - camSdfDistM) : 0;
  const penFromProbe = Number.isFinite(pushOutM) ? Math.max(0, pushOutM) : 0;
  const effPush = Math.min(2.5, Math.max(penFromDist, penFromProbe));

  if (effPush <= 1e-5) {
    return { velE, velN, pushE: 0, pushN: 0, collided: false };
  }

  // Convert render-frame outward normal (+X=east, +Y=up, -Z=north) into (east, north)
  const nE = Number.isFinite(wallNormal[0]) ? wallNormal[0] : 0;
  const nUp = Number.isFinite(wallNormal[1]) ? wallNormal[1] : 1;
  const nN = Number.isFinite(wallNormal[2]) ? -wallNormal[2] : 0;
  const horizLen = Math.hypot(nE, nN);

  // Ignore nearly flat horizontal floors/ceilings so ceiling/floor contacts never shove laterally
  if (horizLen <= 0.18 || Math.abs(nUp) >= 0.96) {
    return { velE, velN, pushE: 0, pushN: 0, collided: false };
  }

  const hE = nE / horizLen;
  const hN = nN / horizLen;
  const inwardDot = velE * hE + velN * hN;
  let outVelE = velE;
  let outVelN = velN;
  if (inwardDot < 0) {
    outVelE -= inwardDot * hE;
    outVelN -= inwardDot * hN;
  }

  return {
    velE: outVelE,
    velN: outVelN,
    pushE: hE * effPush,
    pushN: hN * effPush,
    collided: true,
  };
}

/**
 * Clamps First-Person eye height above `feetAltM` beneath an overhead 3D SDF cave ceiling
 * or rock arch (`ceilingAltM`) while preserving `headMarginM` clearance so the camera never
 * clips into ceilings or snaps up onto the roof.
 */
export function clampEyeUnderCeiling(
  feetAltM: number,
  targetEyeM: number,
  ceilingAltM: number,
  headMarginM: number = 0.45
): number {
  const safeTarget = Math.max(0.15, Number.isFinite(targetEyeM) ? targetEyeM : 1.7);
  const safeMargin = Math.max(0.05, Number.isFinite(headMarginM) ? headMarginM : 0.45);
  if (!Number.isFinite(feetAltM) || !Number.isFinite(ceilingAltM)) {
    return safeTarget;
  }
  const gapM = ceilingAltM - feetAltM;
  // Ignore invalid/uninitialized ceilings at or below feet level
  if (gapM <= 0.05) {
    return safeTarget;
  }
  const availableEyeM = gapM - safeMargin;
  if (availableEyeM >= safeTarget) {
    return safeTarget;
  }
  if (availableEyeM >= 0.25) {
    return availableEyeM;
  }
  // Very tight crawlspace: stay strictly between floor and ceiling
  return Math.max(0.1, Math.min(safeTarget, gapM * 0.5));
}
