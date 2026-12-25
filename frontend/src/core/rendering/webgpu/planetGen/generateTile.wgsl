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
  if (gid.x >= 130u || gid.y >= 130u || gid.z >= arrayLength(&tileJobs)) {
    return;
  }

  let job = tileJobs[gid.z];

  // Gutter-aware mapping:
  //   texel 0   center -> -0.5 / 128.0 (outer gutter)
  //   texel 1   center -> +0.5 / 128.0 (first interior texel)
  //   texel 128 center -> 127.5 / 128.0 (last interior texel)
  //   texel 129 center -> 128.5 / 128.0 (outer gutter)
  // Therefore face edge u=0 sits exactly halfway between texels 0 and 1 (UV = 1/130)
  // and edge u=1 sits exactly halfway between texels 128 and 129 (UV = 129/130).
  let localU = (f32(gid.x) - 0.5) / 128.0;
  let localV = (f32(gid.y) - 0.5) / 128.0;
  let tilesPerSide = f32(1u << job.level);
  let faceU = ((f32(job.tileX) + localU) / tilesPerSide) * 2.0 - 1.0;
  let faceV = ((f32(job.tileY) + localV) / tilesPerSide) * 2.0 - 1.0;

  let dir3D = cubeFaceToDir3D(job.face, faceU, faceV);
  let sample = samplePlanet(dir3D, job.planet);

  textureStore(atlasOut, vec2<i32>(i32(gid.x), i32(gid.y)), i32(job.atlasLayer), sample);
}
