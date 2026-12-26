// Zook Astro — Shared Planet-Anchored Discrete City Seeds, Downtown Cores & Suburbs Biomes (WGSL)
//
// Self-contained pure module concatenated into `planetAtlasSurface.wgsl`,
// `terrainPatch.wgsl`, `terrainWater.wgsl`, `terrainTrees.wgsl`,
// `terrainShrubs.wgsl`, `terrainRocksIce.wgsl`, and `terrainCities.wgsl`.
//
// All identifiers are `city`-prefixed so there are zero collisions with `samplePlanet.wgsl`.
//
// Biome IDs:
//   0u = CITY_BIOME_NONE     (natural terrain / water / ice)
//   1u = CITY_BIOME_DOWNTOWN (tiny dense urban core + bright concentrated night-lights)
//   2u = CITY_BIOME_SUBURBS  (sprawling organic tendrils + dimmed speckled night-lights)

const MAX_COLONY_CITIES: u32 = 64u;
const CITY_BIOME_NONE: u32 = 0u;
const CITY_BIOME_DOWNTOWN: u32 = 1u;
const CITY_BIOME_SUBURBS: u32 = 2u;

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
