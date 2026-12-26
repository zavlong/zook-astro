// Zook Astro — Shared Planet-Anchored Discrete Colony City Biome Field (WGSL)
//
// Self-contained pure module concatenated into `planetAtlasSurface.wgsl`,
// `terrainPatch.wgsl`, `terrainTrees.wgsl`, `terrainShrubs.wgsl`,
// `terrainRocksIce.wgsl`, and `terrainCities.wgsl`.
//
// Evaluates a single discrete flat non-ice city site packed as
// `vec4<f32>(dir.x, dir.y, dir.z, radiusRad)`.
// Returns `vec2<f32>(cityDensity ∈ [0, 1], siteSeed ∈ [0, 1])`:
//   - Downtown core: > 0.72
//   - Mid-rise:      0.42..0.72
//   - Outskirts:     0.16..0.42
//   - Rural / wild:  < 0.16

const MAX_COLONY_CITIES: u32 = 32u;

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

fn citySmooth01(lo: f32, hi: f32, x: f32) -> f32 {
  let t = clamp((x - lo) / max(1e-5, hi - lo), 0.0, 1.0);
  return t * t * (3.0 - 2.0 * t);
}

fn evalSingleCitySite(
  dNorm: vec3<f32>,
  site: vec4<f32>,
  siteIndex: u32,
  seed: u32
) -> vec2<f32> {
  let rad = site.w;
  if (rad <= 0.0001) {
    return vec2<f32>(0.0, 0.0);
  }
  let diff = dNorm - site.xyz;
  let dist = length(diff);
  if (dist >= rad * 1.32) {
    return vec2<f32>(0.0, 0.0);
  }
  let sU = seed ^ ((siteIndex + 1u) * 0x9e3779b1u);
  let h1 = cityHash01(sU ^ 0x165667b1u);
  let h2 = cityHash01(sU ^ 0x94d049bbu);
  let dirSafe = diff / max(dist, 1e-4);
  let lobe = 0.85 + 0.14 * sin(dirSafe.x * 7.0 + dirSafe.z * 5.0 + h2 * 6.2831853)
                  + 0.10 * cos(dirSafe.y * 6.0 - dirSafe.x * 4.0 + h1 * 6.2831853);
  let effDist = dist / max(0.001, rad * lobe);
  let density = 1.0 - citySmooth01(0.08, 1.02, effDist);
  return vec2<f32>(clamp(density, 0.0, 1.0), h2);
}
