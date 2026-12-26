// Zook Astro — Shared Planet-Anchored Procedural Colony City Density Field (WGSL)
//
// Self-contained pure module concatenated into `planetAtlasSurface.wgsl`,
// `terrainPatch.wgsl`, `terrainTrees.wgsl`, `terrainShrubs.wgsl`, and `terrainCities.wgsl`.
// Zero identifier collisions with `samplePlanet.wgsl` or `planetCellNoise.wgsl`.
//
// Returns vec2<f32>(cityDensity ∈ [0, 1], cellSeed ∈ [0, 1]):
//   - Downtown core: > 0.72
//   - Mid-rise:      0.42..0.72
//   - Outskirts:     0.15..0.42
//   - Rural / wild:  < 0.15

fn cityHashU32(x: u32) -> u32 {
  var h = x;
  h = h ^ (h >> 16u);
  h = h * 0x85ebca6bu;
  h = h ^ (h >> 13u);
  h = h * 0xc2b2ae35u;
  h = h ^ (h >> 16u);
  return h;
}

fn cityHash3(p: vec3<f32>, seed: u32) -> vec3<f32> {
  let ix = bitcast<u32>(i32(floor(p.x)));
  let iy = bitcast<u32>(i32(floor(p.y)));
  let iz = bitcast<u32>(i32(floor(p.z)));
  let base = cityHashU32((ix * 0x9e3779b1u) ^ (iy * 0x85ebca77u) ^ (iz * 0xc2b2ae3du) ^ seed);
  let h0 = cityHashU32(base ^ 0x27d4eb2fu);
  let h1 = cityHashU32(base ^ 0x165667b1u);
  let h2 = cityHashU32(base ^ 0x94d049bbu);
  return vec3<f32>(
    f32(h0 & 0xffffffu) / 16777216.0,
    f32(h1 & 0xffffffu) / 16777216.0,
    f32(h2 & 0xffffffu) / 16777216.0
  );
}

fn citySmooth01(lo: f32, hi: f32, x: f32) -> f32 {
  let t = clamp((x - lo) / max(1e-5, hi - lo), 0.0, 1.0);
  return t * t * (3.0 - 2.0 * t);
}

fn sampleColonyCityDensity(
  dir3D: vec3<f32>,
  seed: u32,
  colonyIntensity: f32,
  colonyType: f32
) -> vec2<f32> {
  if (colonyIntensity <= 0.01) {
    return vec2<f32>(0.0, 0.0);
  }

  let dNorm = normalize(dir3D);
  let p = dNorm * 7.5;
  let cell = floor(p);
  let fracP = p - cell;

  let cSeed = seed ^ (u32(max(0.0, colonyType) + 1.0) * 0x9e3779b1u);
  let spawnProb = mix(0.24, 0.88, clamp(colonyIntensity, 0.0, 1.0));
  let baseRadius = mix(0.11, 0.24, clamp(colonyIntensity, 0.0, 1.0));

  var bestDensity: f32 = 0.0;
  var bestSeed: f32 = 0.0;

  for (var dz: i32 = -1; dz <= 1; dz = dz + 1) {
    for (var dy: i32 = -1; dy <= 1; dy = dy + 1) {
      for (var dx: i32 = -1; dx <= 1; dx = dx + 1) {
        let off = vec3<f32>(f32(dx), f32(dy), f32(dz));
        let cid = cell + off;
        let h = cityHash3(cid, cSeed);
        if (h.x > spawnProb) {
          continue;
        }
        let site = off + vec3<f32>(0.18) + h * 0.64;
        let diff = fracP - site;
        let dist = length(diff);
        let metroScale = mix(0.68, 1.24, h.y);
        let metroRad = baseRadius * metroScale;
        if (dist >= metroRad * 1.35) {
          continue;
        }
        // Subtle organic metropolitan lobes radiating from the urban core
        let dirSafe = diff / max(dist, 1e-4);
        let lobe = 0.84 + 0.16 * sin(dirSafe.x * 7.0 + dirSafe.z * 5.0 + h.z * 6.2831853)
                        + 0.12 * cos(dirSafe.y * 6.0 - dirSafe.x * 4.0 + h.y * 6.2831853);
        let effDist = dist / max(0.05, metroRad * lobe);
        let density = (1.0 - citySmooth01(0.08, 1.05, effDist));
        // Boost primary metro hubs near the downtown core
        let coreLift = density * mix(0.76, 1.0, h.z);
        if (coreLift > bestDensity) {
          bestDensity = coreLift;
          bestSeed = h.z;
        }
      }
    }
  }

  return vec2<f32>(clamp(bestDensity, 0.0, 1.0), bestSeed);
}
