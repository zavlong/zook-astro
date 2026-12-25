// Zook Astro — Stage 5 Terrain Patch Compute Bake Pass (WGSL)
//
// Concatenated after `samplePlanet.wgsl` at compile time. Evaluates `samplePlanet`
// ONCE per vertex only when `anchorDir` or planet parameters change, eliminating
// 5× redundant `samplePlanet` calls in the vertex shader (huge compile & frame win)
// and guaranteeing exact `macroH` height parity with `queryPlanetPointGpu` so
// First-Person `eyeHeightM = 1.7m` can never slip underneath displaced geometry.

struct TerrainBakeUniforms {
  // 0..63 (exact 64-byte PlanetParams)
  planet: PlanetParams,
  // 64..79 (.xyz = up/anchorDir, .w = planetRadiusM)
  anchorDir: vec4<f32>,
  // 80..95 (.xyz = east, .w = gridStride = 161.0)
  east: vec4<f32>,
  // 96..111 (.xyz = north, .w = 0.0)
  north: vec4<f32>,
  // 112..127 (hasLiquid, isNoSurface, 0.0, 0.0)
  flags: vec4<f32>,
};

@group(0) @binding(0) var<uniform> bake: TerrainBakeUniforms;
@group(0) @binding(1) var<storage, read> patchXZ: array<vec2<f32>>;
@group(0) @binding(2) var<storage, read_write> bakedSamples: array<vec4<f32>>;

@compute @workgroup_size(8, 8, 1)
fn cs_main(@builtin(global_invocation_id) gid: vec3<u32>) {
  let stride = u32(bake.east.w + 0.5);
  if (gid.x >= stride || gid.y >= stride) {
    return;
  }
  let idx = gid.y * stride + gid.x;
  let xz = patchXZ[idx];
  let invR = 1.0 / max(bake.anchorDir.w, 1000.0);
  let dir3D = normalize(
    bake.anchorDir.xyz + (bake.east.xyz * xz.x + bake.north.xyz * xz.y) * invR
  );
  let s = samplePlanet(dir3D, bake.planet);

  var heightM: f32 = 0.0;
  if (bake.flags.y > 0.5) {
    heightM = (fbm3D(dir3D * 42.0, bake.planet.planetSeed + 613u, 3) - 0.5) * 420.0;
  } else {
    let seaLevel = bake.planet.seaLevel;
    let macroH = ((s.r - seaLevel) / max(0.01, 1.0 - seaLevel)) * 12000.0;
    let isSea = bake.flags.x > 0.5 && seaLevel > 0.001 && s.r <= seaLevel;
    heightM = select(macroH, 0.0, isSea);
  }

  let curDrop = (xz.x * xz.x + xz.y * xz.y) * (0.5 * invR);
  bakedSamples[idx] = vec4<f32>(s.r, s.g, s.b, heightM - curDrop);
}
