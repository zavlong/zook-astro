// Zook Astro — Shared Planet-Anchored Discrete City Seeds, Downtown Cores & Suburbs Biomes (WGSL)
//
// Self-contained pure module concatenated into `planetAtlasSurface.wgsl`,
// `terrainPatch.wgsl`, `terrainWater.wgsl`, `terrainTrees.wgsl`,
// `terrainShrubs.wgsl`, `terrainRocksIce.wgsl`, and `terrainCities.wgsl`.
//
// All identifiers are `city`-prefixed so there are zero collisions with `samplePlanet.wgsl`.
//
// Biome IDs (strict precedence: Downtown > Suburbs > Rural Agriculture > Natural):
//   0u = CITY_BIOME_NONE        (natural terrain / water / ice)
//   1u = CITY_BIOME_DOWNTOWN    (tiny dense urban core + bright concentrated night-lights)
//   2u = CITY_BIOME_SUBURBS     (sprawling organic tendrils + dimmed speckled night-lights)
//   3u = CITY_BIOME_AGRICULTURE (widespread Voronoi farmland + sparse rural pinpricks)

const MAX_COLONY_CITIES: u32 = 64u;
const CITY_BIOME_NONE: u32 = 0u;
const CITY_BIOME_DOWNTOWN: u32 = 1u;
const CITY_BIOME_SUBURBS: u32 = 2u;
const CITY_BIOME_AGRICULTURE: u32 = 3u;

// 32 bytes (2 × vec4<f32>) per discrete city seed in a read-only storage buffer.
struct CityPoint {
  dirAndCore: vec4<f32>,   // .xyz = unit sphere dir, .w = coreRadius (rad)
  radiiAndMeta: vec4<f32>, // .x = suburbRadius (rad), .y = siteSeed [0..1], .z = 0, .w = 0
};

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

  let f1 = cityFbm3D(dNorm * 28.0 + siteOff, sU, 3);
  let f2 = cityFbm3D(dNorm * 72.0 - siteOff * 1.7, sU ^ 0x517cc1b7u, 3);
  let t1 = clamp((f1 - 0.5) * 3.0 + 0.5, 0.0, 1.0);
  let t2 = clamp((f2 - 0.5) * 3.4 + 0.5, 0.0, 1.0);

  let effCoreR = max(0.0005, coreR * (0.72 + 0.56 * t1));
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
// Returns `vec3<f32>(cellId, edgeDist, cellId2)` — zero UV seams or orthogonal grids.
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

// Warmer olive/gold farmland palette with soft irregular polygon shifts & altitude fade.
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

  // Soft organic hedgerow tint along Voronoi polygon boundaries (never crisp wireframe lines)
  let softBorder = 1.0 - smoothstep(0.0, 0.14, edgeDist);
  let hedgeCol = vec3<f32>(0.29, 0.35, 0.19);
  return mix(fieldCol, hedgeCol, softBorder * 0.22 * detailFade);
}

// Very sparse isolated rural farmstead night-light pinpricks.
fn agriRuralPinpricks(dNorm: vec3<f32>, seed: u32) -> f32 {
  let n1 = cityNoise3D(dNorm * 145.0, seed ^ 0x510e527fu);
  let n2 = cityNoise3D(dNorm * 320.0, seed ^ 0x9b05688cu);
  let p = smoothstep(0.74, 0.94, n1 * 0.55 + n2 * 0.45);
  return p * p * sqrt(max(p, 0.0));
}
