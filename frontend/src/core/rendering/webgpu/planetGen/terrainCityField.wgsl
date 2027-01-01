// Zook Astro — Shared Planet-Anchored Discrete City Seeds & Districts (WGSL)
//
// Self-contained pure module concatenated into `planetAtlasSurface.wgsl`,
// `terrainPatch.wgsl`, `terrainWater.wgsl`, `terrainTrees.wgsl`,
// `terrainShrubs.wgsl`, `terrainRocksIce.wgsl`, and `terrainCities.wgsl`.
//
// Strict precedence: Spaceport (4u) & OceanPort (5u) > Downtown (1u) > Suburbs (2u) > Agri (3u) > Natural (0u).

const MAX_COLONY_CITIES: u32 = 64u;
const CITY_BIOME_NONE: u32 = 0u;
const CITY_BIOME_DOWNTOWN: u32 = 1u;
const CITY_BIOME_SUBURBS: u32 = 2u;
const CITY_BIOME_AGRICULTURE: u32 = 3u;
const CITY_BIOME_SPACEPORT: u32 = 4u;
const CITY_BIOME_OCEANPORT: u32 = 5u;
const CITY_BIOME_MINE: u32 = 6u;
const CITY_BIOME_SOLAR_ARRAY: u32 = 7u;

const CITY_FLAG_FLOATING: u32 = 1u;
const CITY_FLAG_DOMED: u32 = 2u;
const CITY_FLAG_SPACEPORT: u32 = 4u;
const CITY_FLAG_OCEANPORT: u32 = 8u;
const CITY_FLAG_PAINT_AGRI: u32 = 16u;
const CITY_FLAG_PAINT_SOLAR: u32 = 32u;
const CITY_FLAG_PAINT_MINE: u32 = 64u;
const CITY_FLAG_PAINT_SUBURB: u32 = 128u;
const CITY_FLAG_UNDER_CONSTRUCTION: u32 = 256u;
const CITY_FLAG_BLUEPRINT: u32 = 512u;
const CITY_FLAG_PAINT_INDUSTRIAL: u32 = 1024u;
const CITY_LANDMARK_SHIFT: u32 = 11u;
const CITY_LANDMARK_MASK: u32 = 31u << 11u;
const CITY_FLAG_DOME_SHELL: u32 = 65536u;
const CITY_FLAG_DOME_CLIPPED: u32 = 131072u;
const CITY_FLAG_HOLOGRAM_OK: u32 = 262144u;
const CITY_FLAG_HOLOGRAM_BAD: u32 = 524288u;

// 64 bytes (4 × vec4<f32>) per discrete city seed in a read-only storage buffer.
struct CityPoint {
  dirAndCore: vec4<f32>,   // .xyz = unit sphere dir, .w = coreRadius (rad)
  radiiAndMeta: vec4<f32>, // .x = suburbRadius (rad), .y = siteSeed [0..1], .z = flagsBitmask, .w = (roadOffset<<8)|roadCount
  spaceport: vec4<f32>,    // .xyz = spaceportPos (unit dir), .w = spaceportRadius (rad, 0 if !hasSpaceport)
  oceanPort: vec4<f32>,    // .xyz = oceanPortPos (unit dir), .w = oceanPortRadius (rad, 0 if !hasOceanPort)
};

const MAX_ROAD_SEGMENTS: u32 = 4096u;
const ROAD_TYPE_HIGHWAY: u32 = 0u;
const ROAD_TYPE_ARTERIAL: u32 = 1u;
const ROAD_TYPE_STREET: u32 = 2u;
const ROAD_TYPE_CAUSEWAY: u32 = 3u;
const ROAD_TYPE_DOMED_CORRIDOR: u32 = 4u;
const ROAD_TYPE_UNDERWATER_TUBE: u32 = 5u;
const ROAD_TYPE_CANAL: u32 = 6u;
const ROAD_TYPE_TUNNEL: u32 = 7u;
const ROAD_TYPE_POWER_LINE: u32 = 8u;
const ROAD_TYPE_OXYGEN_PIPE: u32 = 9u;
const ROAD_TYPE_POWER_UNDERGROUND: u32 = 10u;
const ROAD_TYPE_OXYGEN_UNDERGROUND: u32 = 11u;
const ROAD_TYPE_BRIDGE_ARCH: u32 = 12u;
const ROAD_TYPE_BRIDGE_VIADUCT: u32 = 13u;
const ROAD_TYPE_BRIDGE_TRUSS: u32 = 14u;
const ROAD_TYPE_DIRT: u32 = 15u;
const ROAD_TYPE_TILE_BORDER: u32 = 16u;
const ROAD_TYPE_TILE_BORDER_ACTIVE: u32 = 17u;

fn isTileBorderRoadType(rt: u32) -> bool {
  return rt == ROAD_TYPE_TILE_BORDER || rt == ROAD_TYPE_TILE_BORDER_ACTIVE;
}

fn isBridgeRoadType(rt: u32) -> bool {
  return rt == ROAD_TYPE_CAUSEWAY || rt == ROAD_TYPE_BRIDGE_ARCH || rt == ROAD_TYPE_BRIDGE_VIADUCT || rt == ROAD_TYPE_BRIDGE_TRUSS;
}

// 32 bytes (2 × vec4<f32>) per road segment. Element 0 is the metadata header:
//   roads[0].aAndWidth = (interCityCount, totalSegCount, resolvedRadiusM, 0)
struct RoadSegment {
  aAndWidth: vec4<f32>, // .xyz = unit dir a, .w = halfWidthRad
  bAndType: vec4<f32>,  // .xyz = unit dir b, .w = f32(roadType)
};

// Combined read-only storage buffer keeping every compute stage <= 8 storage buffers.
struct SettlementBuffer {
  cities: array<CityPoint, 64>,
  roads: array<RoadSegment, 4096>,
};

fn cityPointFlags(cp: CityPoint) -> u32 {
  return u32(max(0.0, cp.radiiAndMeta.z) + 0.5);
}

fn cityPointLandmarkType(cp: CityPoint) -> u32 {
  return (cityPointFlags(cp) >> CITY_LANDMARK_SHIFT) & 31u;
}

fn cityRoadOffset(cp: CityPoint) -> u32 {
  return u32(max(0.0, cp.radiiAndMeta.w) + 0.5) >> 8u;
}

fn cityRoadCount(cp: CityPoint) -> u32 {
  return u32(max(0.0, cp.radiiAndMeta.w) + 0.5) & 255u;
}

fn roadSegmentType(seg: RoadSegment) -> u32 {
  return u32(max(0.0, seg.bAndType.w) + 0.5);
}

// Fast exact unit-sphere chord distance to great-circle segment (a, b) — zero acos precision loss.
fn distToRoadSegment(dNorm: vec3<f32>, a: vec3<f32>, b: vec3<f32>) -> f32 {
  let ab = b - a;
  let ab2 = dot(ab, ab);
  if (ab2 < 1e-12) {
    return length(dNorm - a);
  }
  let t = clamp(dot(dNorm - a, ab) / ab2, 0.0, 1.0);
  let proj = a + ab * t;
  return length(dNorm - normalize(proj));
}

// Returns `vec2(chordDistRad, alongDistRad)` for crisp along-road dashes, expansion joints & curbs.
fn distToRoadSegmentWithAlong(dNorm: vec3<f32>, a: vec3<f32>, b: vec3<f32>) -> vec2<f32> {
  let ab = b - a;
  let ab2 = dot(ab, ab);
  if (ab2 < 1e-12) {
    return vec2<f32>(length(dNorm - a), 0.0);
  }
  let t = clamp(dot(dNorm - a, ab) / ab2, 0.0, 1.0);
  let proj = a + ab * t;
  return vec2<f32>(length(dNorm - normalize(proj)), t * sqrt(ab2));
}

fn roadSegmentMatchesSurface(rType: u32, isFlatLand: bool, isIce: bool, isOcean: bool) -> bool {
  if (
    rType == ROAD_TYPE_TUNNEL ||
    rType == ROAD_TYPE_POWER_LINE ||
    rType == ROAD_TYPE_OXYGEN_PIPE ||
    rType == ROAD_TYPE_POWER_UNDERGROUND ||
    rType == ROAD_TYPE_OXYGEN_UNDERGROUND ||
    isTileBorderRoadType(rType)
  ) {
    return true;
  }
  if (isBridgeRoadType(rType)) {
    return !isIce;
  }
  if (rType == ROAD_TYPE_DOMED_CORRIDOR || rType == ROAD_TYPE_DIRT) {
    return !isOcean;
  }
  if (rType == ROAD_TYPE_UNDERWATER_TUBE) {
    return !isIce && isOcean;
  }
  if (rType == ROAD_TYPE_CANAL) {
    return isFlatLand && !isIce;
  }
  // Standard highway / arterial / street strictly clip at ocean, cliffs, and ice.
  return isFlatLand && !isIce;
}

fn cityFloorDivI32(a: i32, b: i32) -> i32 {
  let q = a / b;
  let r = a % b;
  return select(q, q - 1, (r != 0) && ((r < 0) != (b < 0)));
}

fn cityPosModI32(a: i32, m: i32) -> i32 {
  return ((a % m) + m) % m;
}

fn cityHashU32(x: u32) -> u32 {
  var h = x;
  h = h ^ (h >> 16u);
  h = h * 0x85ebca6bu;
  h = h ^ (h >> 13u);
  h = h * 0xc2b2ae35u;
  h = h ^ (h >> 16u);
  return h;
}

fn cityHash01(x: u32) -> f32 {
  return f32(cityHashU32(x) & 0xffffffu) / 16777216.0;
}

fn cityHash3f(ix: i32, iy: i32, iz: i32, seed: u32) -> f32 {
  let ux = bitcast<u32>(ix) * 0x27d4eb2du;
  let uy = bitcast<u32>(iy) * 0x165667b1u;
  let uz = bitcast<u32>(iz) * 0xd3a2646cu;
  let s = seed * 0x9e3779b9u;
  return cityHash01(ux ^ uy ^ uz ^ s);
}

fn cityNoise3D(p: vec3<f32>, seed: u32) -> f32 {
  let i = floor(p);
  let f = p - i;
  let ix = i32(i.x);
  let iy = i32(i.y);
  let iz = i32(i.z);
  let u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);

  let n000 = cityHash3f(ix, iy, iz, seed);
  let n100 = cityHash3f(ix + 1, iy, iz, seed);
  let n010 = cityHash3f(ix, iy + 1, iz, seed);
  let n110 = cityHash3f(ix + 1, iy + 1, iz, seed);
  let n001 = cityHash3f(ix, iy, iz + 1, seed);
  let n101 = cityHash3f(ix + 1, iy, iz + 1, seed);
  let n011 = cityHash3f(ix, iy + 1, iz + 1, seed);
  let n111 = cityHash3f(ix + 1, iy + 1, iz + 1, seed);

  let nx00 = mix(n000, n100, u.x);
  let nx10 = mix(n010, n110, u.x);
  let nx01 = mix(n001, n101, u.x);
  let nx11 = mix(n011, n111, u.x);
  return mix(mix(nx00, nx10, u.y), mix(nx01, nx11, u.y), u.z);
}

fn cityFbm3D(pIn: vec3<f32>, seed: u32, octaves: i32) -> f32 {
  var value: f32 = 0.0;
  var amp: f32 = 0.5;
  var freq: f32 = 1.0;
  var norm: f32 = 0.0;
  for (var i: i32 = 0; i < octaves; i = i + 1) {
    let octSeed = seed + u32(i) * 7919u;
    value = value + amp * cityNoise3D(pIn * freq, octSeed);
    norm = norm + amp;
    freq = freq * 2.03;
    amp = amp * 0.5;
  }
  return value / max(norm, 1e-5);
}

fn citySmooth01(lo: f32, hi: f32, x: f32) -> f32 {
  let t = clamp((x - lo) / max(1e-5, hi - lo), 0.0, 1.0);
  return t * t * (3.0 - 2.0 * t);
}

// Evaluates Spaceport and OceanPort districts for a single CityPoint.
// Returns `vec4<f32>(spaceportMask, spaceportClearMask, oceanPortMask, spaceportRing)`.
fn evalCityDistricts(dNorm: vec3<f32>, cp: CityPoint) -> vec4<f32> {
  var spMask: f32 = 0.0;
  var spClear: f32 = 0.0;
  var spRing: f32 = 0.0;
  let dFlags = cityPointFlags(cp);
  let spR = cp.spaceport.w;
  if ((dFlags & CITY_FLAG_SPACEPORT) != 0u && spR > 0.00005) {
    let spDist = length(dNorm - cp.spaceport.xyz);
    if (spDist < spR * 1.60) {
      spMask = 1.0 - citySmooth01(spR * 0.72, spR * 1.04, spDist);
      spClear = 1.0 - citySmooth01(spR * 1.05, spR * 1.55, spDist);
      let uR = spDist / spR;
      spRing = smoothstep(0.50, 0.72, uR) * (1.0 - smoothstep(0.78, 0.96, uR));
    }
  }

  var opMask: f32 = 0.0;
  let opR = cp.oceanPort.w;
  if ((dFlags & CITY_FLAG_OCEANPORT) != 0u && opR > 0.00005) {
    let opDist = length(dNorm - cp.oceanPort.xyz);
    if (opDist < opR * 1.20) {
      opMask = 1.0 - citySmooth01(opR * 0.72, opR * 1.04, opDist);
    }
  }
  return vec4<f32>(clamp(spMask, 0.0, 1.0), clamp(spClear, 0.0, 1.0), clamp(opMask, 0.0, 1.0), clamp(spRing, 0.0, 1.0));
}

// Evaluates a single discrete CityPoint using 3D FBM tendril perturbation on the unit sphere.
// Returns `vec4<f32>(biomeIdF, coreMask, suburbMask, siteSeed)`.
fn evalCityPoint(
  dNorm: vec3<f32>,
  cp: CityPoint,
  siteIndex: u32,
  seed: u32
) -> vec4<f32> {
  let coreR = cp.dirAndCore.w;
  let suburbR = cp.radiiAndMeta.x;
  if (suburbR <= 0.0001) {
    return vec4<f32>(0.0, 0.0, 0.0, 0.0);
  }
  let diff = dNorm - cp.dirAndCore.xyz;
  let dist = length(diff);
  if (dist >= suburbR * 1.90) {
    return vec4<f32>(0.0, 0.0, 0.0, 0.0);
  }

  let sU = seed ^ ((siteIndex + 1u) * 0x9e3779b1u);
  let h1 = cityHash01(sU ^ 0x165667b1u);
  let h2 = cityHash01(sU ^ 0x94d049bbu);
  let h3 = cityHash01(sU ^ 0x27d4eb2fu);
  let siteOff = vec3<f32>(h1 * 17.3, h2 * 19.7, h3 * 23.1);

  let f1 = cityFbm3D(dNorm * 95.0 + siteOff, sU, 3);
  let f2 = cityFbm3D(dNorm * 240.0 - siteOff * 1.7, sU ^ 0x517cc1b7u, 3);
  let t1 = clamp((f1 - 0.5) * 3.0 + 0.5, 0.0, 1.0);
  let t2 = clamp((f2 - 0.5) * 3.4 + 0.5, 0.0, 1.0);

  let effCoreR = max(0.00022, coreR * (0.72 + 0.56 * t1));
  let effSuburbR = max(effCoreR * 1.25, suburbR * (0.42 + 0.68 * t1 + 0.72 * t2));

  let coreMask = 1.0 - citySmooth01(effCoreR * 0.55, effCoreR * 1.05, dist);
  let suburbMask = 1.0 - citySmooth01(effCoreR * 0.85, effSuburbR, dist);

  var biomeId: f32 = 0.0;
  if (coreMask > 0.35) {
    biomeId = 1.0; // CITY_BIOME_DOWNTOWN
  } else if (suburbMask > 0.14) {
    biomeId = 2.0; // CITY_BIOME_SUBURBS
  }
  return vec4<f32>(biomeId, clamp(coreMask, 0.0, 1.0), clamp(suburbMask, 0.0, 1.0), cp.radiiAndMeta.y);
}

// Evaluates an organic FBM-feathered painted rural biome zone inside `cp.radiiAndMeta.x`.
fn evalRuralPaintMask(dNorm: vec3<f32>, cp: CityPoint, siteIndex: u32, seed: u32) -> f32 {
  let brushR = cp.radiiAndMeta.x;
  if (brushR <= 0.0001) {
    return 0.0;
  }
  let dist = length(dNorm - cp.dirAndCore.xyz);
  if (dist >= brushR * 1.45) {
    return 0.0;
  }
  let sU = seed ^ ((siteIndex + 17u) * 0x9e3779b1u);
  let n = cityFbm3D(dNorm * 140.0 + vec3<f32>(f32(siteIndex) * 3.1, 1.7, 5.3), sU, 2);
  let effR = brushR * (0.76 + 0.48 * n);
  return 1.0 - citySmooth01(effR * 0.42, effR * 1.08, dist);
}

// High-frequency speckled night-light mask for sprawling Suburbs.
fn citySuburbSpeckle(dNorm: vec3<f32>, seed: u32) -> f32 {
  let nA = cityNoise3D(dNorm * 210.0, seed ^ 0x6a09e667u);
  let nB = cityNoise3D(dNorm * 460.0, seed ^ 0xbb67ae85u);
  return smoothstep(0.42, 0.82, nA * 0.55 + nB * 0.45);
}

// Continuous agricultural suitability on flat non-ice land (zero global grids).
fn evalAgriSuitability(
  dNorm: vec3<f32>,
  tempK: f32,
  freezingK: f32,
  moist: f32,
  popFactor: f32,
  seed: u32
) -> f32 {
  if (popFactor <= 0.001) {
    return 0.0;
  }
  let dT = select(tempK - 273.15, tempK - freezingK, freezingK > 1.0);
  let tempBand = citySmooth01(3.0, 13.0, dT) * (1.0 - citySmooth01(36.0, 54.0, dT));
  let moistBand = citySmooth01(0.15, 0.30, moist) * (1.0 - citySmooth01(0.76, 0.94, moist));
  let fbmPatch = cityFbm3D(dNorm * 7.5 + vec3<f32>(3.7, 1.9, 5.3), seed ^ 0x3c6ef372u, 3);
  let patchMask = citySmooth01(0.30, 0.66, fbmPatch);
  return clamp(tempBand * moistBand * (0.28 + 0.72 * patchMask) * popFactor, 0.0, 1.0);
}

// 3D Worley/Voronoi cellular noise directly on unit sphere direction.
fn evalAgriVoronoi3D(dNorm: vec3<f32>, freq: f32, seed: u32) -> vec3<f32> {
  let p = dNorm * freq;
  let ip = floor(p);
  let fp = p - ip;
  let bx = i32(ip.x);
  let by = i32(ip.y);
  let bz = i32(ip.z);

  var d1: f32 = 1e9;
  var d2: f32 = 1e9;
  var id1: f32 = 0.0;
  var id2: f32 = 0.0;

  for (var dz: i32 = -1; dz <= 1; dz = dz + 1) {
    for (var dy: i32 = -1; dy <= 1; dy = dy + 1) {
      for (var dx: i32 = -1; dx <= 1; dx = dx + 1) {
        let cx = bx + dx;
        let cy = by + dy;
        let cz = bz + dz;
        let jx = 0.12 + 0.76 * cityHash3f(cx, cy, cz, seed ^ 0x13198a2eu);
        let jy = 0.12 + 0.76 * cityHash3f(cx, cy, cz, seed ^ 0x03707344u);
        let jz = 0.12 + 0.76 * cityHash3f(cx, cy, cz, seed ^ 0xa4093822u);
        let diff = vec3<f32>(f32(dx) + jx, f32(dy) + jy, f32(dz) + jz) - fp;
        let dist = length(diff);
        let cid = cityHash3f(cx, cy, cz, seed ^ 0x299f31d0u);
        if (dist < d1) {
          d2 = d1;
          id2 = id1;
          d1 = dist;
          id1 = cid;
        } else if (dist < d2) {
          d2 = dist;
          id2 = cid;
        }
      }
    }
  }
  return vec3<f32>(id1, clamp(d2 - d1, 0.0, 1.0), id2);
}

fn evalAgriAlbedo(cellId: f32, edgeDist: f32, cellId2: f32, detailFade: f32) -> vec3<f32> {
  let cOlive = vec3<f32>(0.54, 0.53, 0.24);
  let cGold = vec3<f32>(0.68, 0.59, 0.27);
  let cPasture = vec3<f32>(0.44, 0.50, 0.24);
  let cFallow = vec3<f32>(0.55, 0.47, 0.30);
  let meanCol = vec3<f32>(0.55, 0.52, 0.26);

  var fieldCol = mix(cOlive, cGold, smoothstep(0.15, 0.85, cellId));
  fieldCol = mix(fieldCol, cPasture, smoothstep(0.62, 0.92, cellId2) * 0.55);
  fieldCol = mix(fieldCol, cFallow, (1.0 - smoothstep(0.05, 0.26, cellId)) * 0.55);
  fieldCol = mix(meanCol, fieldCol, detailFade);

  let softBorder = 1.0 - smoothstep(0.0, 0.14, edgeDist);
  let hedgeCol = vec3<f32>(0.29, 0.35, 0.19);
  return mix(fieldCol, hedgeCol, softBorder * 0.22 * detailFade);
}

fn agriRuralPinpricks(dNorm: vec3<f32>, seed: u32) -> f32 {
  let n1 = cityNoise3D(dNorm * 145.0, seed ^ 0x510e527fu);
  let n2 = cityNoise3D(dNorm * 320.0, seed ^ 0x9b05688cu);
  let p = smoothstep(0.74, 0.94, n1 * 0.55 + n2 * 0.45);
  return p * p * sqrt(max(p, 0.0));
}

// Parallel Rural Extraction / Mine mask — intentionally ignores temp & moisture limits.
fn evalMineSuitability(
  dNorm: vec3<f32>,
  altNorm: f32,
  slope: f32,
  mineDensity: f32,
  seed: u32
) -> f32 {
  if (mineDensity <= 0.001) {
    return 0.0;
  }
  let altBand = citySmooth01(0.02, 0.14, altNorm) * (1.0 - citySmooth01(0.76, 0.94, altNorm));
  let slopeBand = 1.0 - citySmooth01(0.24, 0.42, slope);
  let veinFbm = cityFbm3D(dNorm * 9.5 + vec3<f32>(6.1, 2.3, 4.7), seed ^ 0x7a1c9b3du, 3);
  let veinMask = citySmooth01(0.36, 0.68, veinFbm);
  return clamp(altBand * slopeBand * veinMask * mineDensity, 0.0, 1.0);
}

// Terraced open-pit quarry bench rings via 3D Worley/Voronoi (zero UV seams).
fn evalMineQuarryAlbedo(dNorm: vec3<f32>, freq: f32, detailFade: f32, seed: u32) -> vec3<f32> {
  let vor = evalAgriVoronoi3D(dNorm, freq, seed ^ 0x85ebca77u);
  let terr = abs(fract(vor.y * 5.0) - 0.5) * 2.0;
  let rust = vec3<f32>(0.54, 0.34, 0.22);
  let slate = vec3<f32>(0.30, 0.28, 0.27);
  let gravel = vec3<f32>(0.44, 0.37, 0.30);
  let pitDark = vec3<f32>(0.21, 0.17, 0.15);
  var col = mix(slate, rust, smoothstep(0.18, 0.85, vor.x));
  col = mix(col, gravel, smoothstep(0.55, 0.95, vor.z) * 0.45);
  let bench = mix(pitDark, col * 1.12, smoothstep(0.25, 0.78, terr));
  return mix(col, bench, detailFade * 0.85);
}

// Warm sparse sodium/halogen floodlights on rural mining & extraction sites.
fn mineFloodlights(dNorm: vec3<f32>, seed: u32) -> f32 {
  let n1 = cityNoise3D(dNorm * 165.0, seed ^ 0xc2b2ae39u);
  let n2 = cityNoise3D(dNorm * 350.0, seed ^ 0x27d4eb4fu);
  let p = smoothstep(0.68, 0.90, n1 * 0.52 + n2 * 0.48);
  return p * p;
}

// Synthetic / Cybernetic Solar Array suitability: favors hot, dry, flat, non-ice land.
fn evalSolarSuitability(
  dNorm: vec3<f32>,
  tempK: f32,
  freezingK: f32,
  moist: f32,
  solarIntensity: f32,
  seed: u32
) -> f32 {
  if (solarIntensity <= 0.001) {
    return 0.0;
  }
  let dT = select(tempK - 273.15, tempK - freezingK, freezingK > 1.0);
  let heatW = citySmooth01(2.0, 26.0, dT) * (0.65 + 0.35 * citySmooth01(24.0, 62.0, dT));
  let dryW = 1.0 - 0.72 * citySmooth01(0.18, 0.72, moist);
  let fbmPatch = cityFbm3D(dNorm * 8.2 + vec3<f32>(2.9, 5.1, 1.7), seed ^ 0x5b8f2d41u, 3);
  let patchMask = citySmooth01(0.28, 0.64, fbmPatch);
  return clamp(heatW * dryW * (0.30 + 0.70 * patchMask) * solarIntensity, 0.0, 1.0);
}

// 3D Voronoi cellular dark metallic blue/obsidian photovoltaic patches (zero global wireframe grids).
// Returns `.rgb` albedo and `.w` per-cell specular glint variance [0.45..1.0].
fn evalSolarArrayAlbedo(dNorm: vec3<f32>, freq: f32, detailFade: f32, seed: u32) -> vec4<f32> {
  let vor = evalAgriVoronoi3D(dNorm, freq, seed ^ 0x61c88647u);
  let cObsidian = vec3<f32>(0.04, 0.07, 0.13);
  let cCobalt = vec3<f32>(0.08, 0.16, 0.30);
  let cSlate = vec3<f32>(0.11, 0.21, 0.36);
  let meanCol = vec3<f32>(0.07, 0.14, 0.25);

  var col = mix(cObsidian, cCobalt, smoothstep(0.12, 0.85, vor.x));
  col = mix(col, cSlate, smoothstep(0.58, 0.94, vor.z) * 0.55);
  col = mix(meanCol, col, detailFade);

  let busBorder = 1.0 - smoothstep(0.0, 0.11, vor.y);
  let frameCol = vec3<f32>(0.24, 0.28, 0.34);
  col = mix(col, frameCol, busBorder * 0.38 * detailFade);
  return vec4<f32>(col, 0.45 + 0.55 * vor.x);
}

// Sparse electric cyan-blue/amber substation telemetry lights on Solar Arrays at night.
fn solarSubstationLights(dNorm: vec3<f32>, seed: u32) -> f32 {
  let n1 = cityNoise3D(dNorm * 160.0, seed ^ 0x3f84d5b5u);
  let n2 = cityNoise3D(dNorm * 340.0, seed ^ 0x94d049b7u);
  let p = smoothstep(0.70, 0.92, n1 * 0.54 + n2 * 0.46);
  return p * p;
}
