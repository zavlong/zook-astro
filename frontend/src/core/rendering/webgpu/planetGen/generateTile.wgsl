// Zook Astro — Stage 2 Fused Tile Generation Compute Kernel (WGSL)
//
// Concatenated after `samplePlanet.wgsl` at shader compile time.
// Writes continuous RGBA16F floats (elevation, temperatureK, moisture, cloudDensity)
// directly into a 130x130 layer (128x128 interior + 1-texel gutter border on all sides)
// indexed batch-safely via `tileJobs[gid.z]`.

struct TileJob {
  // Header (32 bytes = 8 words)
  face: u32,
  level: u32,
  tileX: u32,
  tileY: u32,
  atlasLayer: u32,
  _pad0: u32,
  _pad1: u32,
  _pad2: u32,
  // Embedded PlanetParams (64 bytes = 16 words; total TileJob stride = 96 bytes)
  planet: PlanetParams,
};

@group(0) @binding(0) var<storage, read> tileJobs: array<TileJob>;
@group(0) @binding(1) var atlasOut: texture_storage_2d_array<rgba16float, write>;
@group(0) @binding(2) var climateCacheTex: texture_2d_array<f32>;
@group(0) @binding(3) var climateSampler: sampler;
@group(0) @binding(4) var customHeightmapTex: texture_2d<f32>;
@group(0) @binding(5) var customHeightmapSamp: sampler;

fn sampleEquirectHeightTile(d_in: vec3<f32>) -> f32 {
  let d = normalize(d_in);
  let lon = atan2(d.x, d.z);
  let lat = asin(clamp(d.y, -1.0, 1.0));
  let u = fract(lon / 6.283185307 + 0.5);
  let v = clamp(0.5 - lat / 3.141592653, 0.0005, 0.9995);
  return textureSampleLevel(customHeightmapTex, customHeightmapSamp, vec2<f32>(u, v), 0.0).r;
}

fn sampleClimateCacheTile(d_in: vec3<f32>, baseLayer: u32) -> vec4<f32> {
  let d = normalize(d_in);
  let ad = abs(d);
  var face: f32 = 4.0;
  var sc: f32 = 0.0;
  var tc: f32 = 0.0;
  var ma: f32 = 1.0;
  if (ad.x >= ad.y && ad.x >= ad.z) {
    ma = ad.x;
    if (d.x > 0.0) { face = 0.0; sc = -d.z; tc = d.y; }
    else { face = 1.0; sc = d.z; tc = d.y; }
  } else if (ad.y >= ad.x && ad.y >= ad.z) {
    ma = ad.y;
    if (d.y > 0.0) { face = 2.0; sc = d.x; tc = -d.z; }
    else { face = 3.0; sc = d.x; tc = d.z; }
  } else {
    ma = ad.z;
    if (d.z > 0.0) { face = 4.0; sc = d.x; tc = d.y; }
    else { face = 5.0; sc = -d.x; tc = d.y; }
  }
  let fuv = vec2<f32>((sc / ma) * 0.5 + 0.5, (tc / ma) * 0.5 + 0.5);
  let uv = (fuv * 64.0 + vec2<f32>(1.0)) / 66.0;
  return textureSampleLevel(climateCacheTex, climateSampler, uv, i32(baseLayer + u32(face)), 0.0);
}

// Cube-sphere face mapping with continuous edge adjacency:
//   0 (+X): ( 1,  v, -u)
//   1 (-X): (-1,  v,  u)
//   2 (+Y): ( u,  1, -v)
//   3 (-Y): ( u, -1,  v)
//   4 (+Z): ( u,  v,  1)
//   5 (-Z): (-u,  v, -1)
fn cubeFaceToDir3D(face: u32, u: f32, v: f32) -> vec3<f32> {
  if (face == 0u) {
    return normalize(vec3<f32>(1.0, v, -u));
  } else if (face == 1u) {
    return normalize(vec3<f32>(-1.0, v, u));
  } else if (face == 2u) {
    return normalize(vec3<f32>(u, 1.0, -v));
  } else if (face == 3u) {
    return normalize(vec3<f32>(u, -1.0, v));
  } else if (face == 4u) {
    return normalize(vec3<f32>(u, v, 1.0));
  }
  return normalize(vec3<f32>(-u, v, -1.0));
}

@compute @workgroup_size(8, 8, 1)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
  if (gid.x >= 386u || gid.y >= 386u || gid.z >= arrayLength(&tileJobs)) {
    return;
  }

  let job = tileJobs[gid.z];

  // Gutter-aware mapping:
  //   texel 0   center -> -0.5 / 384.0 (outer gutter)
  //   texel 1   center -> +0.5 / 384.0 (first interior texel)
  //   texel 384 center -> 383.5 / 384.0 (last interior texel)
  //   texel 385 center -> 384.5 / 384.0 (outer gutter)
  // Therefore face edge u=0 sits exactly halfway between texels 0 and 1 (UV = 1/386)
  // and edge u=1 sits exactly halfway between texels 384 and 385 (UV = 385/386).
  let localU = (f32(gid.x) - 0.5) / 384.0;
  let localV = (f32(gid.y) - 0.5) / 384.0;
  let tilesPerSide = f32(1u << job.level);
  let faceU = ((f32(job.tileX) + localU) / tilesPerSide) * 2.0 - 1.0;
  let faceV = ((f32(job.tileY) + localV) / tilesPerSide) * 2.0 - 1.0;

  let dir3D = cubeFaceToDir3D(job.face, faceU, faceV);
  let det = samplePlanetDetailed(dir3D, job.planet);
  var outSample = det.sample;

  // Replace procedural elevation with pre-programmed equirectangular heightmap (e.g. Earth)
  if (job._pad2 == 1u) {
    outSample.x = clamp(sampleEquirectHeightTile(dir3D), 0.0, 1.0);
  }

  // Fuse solved coupled ocean-atmosphere climate (currents, wind belts, rain shadows, Foehn warming)
  if (job._pad1 == 1u && job.planet.tectonicMode != 4u) {
    let simC = sampleClimateCacheTile(dir3D, job._pad0);
    let elev = clamp(outSample.x, 0.0, 1.0);
    let hasSea = job.planet.seaLevel > 0.001;
    let landMask = select(1.0, smoothstep(job.planet.seaLevel - 0.04, job.planet.seaLevel + 0.04, elev), hasSea);
    let altNorm = select(
      elev,
      max(0.0, (elev - job.planet.seaLevel) / max(0.01, 1.0 - job.planet.seaLevel)) * landMask,
      hasSea
    );
    let maxElevM = select(10500.0, job.planet.maxElevationMeters, job.planet.maxElevationMeters > 0.0);
    let altKm = evalMacroElevationMeters(altNorm, maxElevM, hasSea) * 0.001;

    let simTempK = applyClampedLapseRate(simC.x, altKm, job.planet);
    let localM = (fbm3D(dir3D * 9.5, job.planet.planetSeed + 547u, 2) - 0.5) * 0.08;
    let valleyBoost = det.midRelief.z * 0.06 - det.midRelief.y * 0.03;
    let landMoist = clamp(simC.y + localM + valleyBoost, 0.02, 0.98);
    let simMoist = mix(1.0, landMoist, landMask);
    let simCloud = clamp(outSample.w * mix(0.62, 1.38, simC.w), 0.0, 1.0);
    outSample = vec4<f32>(elev, simTempK, simMoist, simCloud);
  }

  textureStore(atlasOut, vec2<i32>(i32(gid.x), i32(gid.y)), i32(job.atlasLayer), outSample);
}
