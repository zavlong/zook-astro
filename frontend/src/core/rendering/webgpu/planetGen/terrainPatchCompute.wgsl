// Zook Astro — Stage 5 High-Resolution Terrain Patch Compute Bake Pass (WGSL)
//
// Concatenated after `samplePlanet.wgsl` at compile time. Evaluates `samplePlanet`
// ONCE per vertex only when `anchorDir` or planet parameters change, layers 4
// deterministic metric-scale high-resolution octaves (3.8 km, 720 m, plus f32-exact
// periodic 128 m & 32 m octaves that never quantize on large planets), applies a
// smooth hypsometric coastal shelf on liquid worlds, and exports the exact center
// 11×11 height window for smooth First-Person camera ground tracking.

struct TerrainBakeUniforms {
  // 0..63 (exact 64-byte PlanetParams)
  planet: PlanetParams,
  // 64..79 (.xyz = up/anchorDir, .w = planetRadiusM)
  anchorDir: vec4<f32>,
  // 80..95 (.xyz = east, .w = gridStride = 321.0)
  east: vec4<f32>,
  // 96..111 (.xyz = north, .w = 0.0)
  north: vec4<f32>,
  // 112..127 (hasLiquid, isNoSurface, 0.0, 0.0)
  flags: vec4<f32>,
  // 128..143 (.xyz = f64 (anchorDir * R) mod 16384.0, .w = 16384.0)
  anchorMetricMod: vec4<f32>,
};

@group(0) @binding(0) var<uniform> bake: TerrainBakeUniforms;
@group(0) @binding(1) var<storage, read> patchXZ: array<vec2<f32>>;
@group(0) @binding(2) var<storage, read_write> bakedSamples: array<vec4<f32>>;
@group(0) @binding(3) var<storage, read_write> centerHeights: array<f32>;

// Power-of-two periodic 3D value noise wrapping seamlessly across `16384 m`.
fn noise3DPeriodicBake(p: vec3<f32>, mask: i32, seed: u32) -> f32 {
  let i = floor(p);
  let f = p - i;
  let uq = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);

  let ix0 = i32(i.x) & mask;
  let iy0 = i32(i.y) & mask;
  let iz0 = i32(i.z) & mask;
  let ix1 = (ix0 + 1) & mask;
  let iy1 = (iy0 + 1) & mask;
  let iz1 = (iz0 + 1) & mask;

  let n000 = hash3f(ix0, iy0, iz0, seed);
  let n100 = hash3f(ix1, iy0, iz0, seed);
  let n010 = hash3f(ix0, iy1, iz0, seed);
  let n110 = hash3f(ix1, iy1, iz0, seed);
  let n001 = hash3f(ix0, iy0, iz1, seed);
  let n101 = hash3f(ix1, iy0, iz1, seed);
  let n011 = hash3f(ix0, iy1, iz1, seed);
  let n111 = hash3f(ix1, iy1, iz1, seed);

  let nx00 = mix(n000, n100, uq.x);
  let nx10 = mix(n010, n110, uq.x);
  let nx01 = mix(n001, n101, uq.x);
  let nx11 = mix(n011, n111, uq.x);
  return mix(mix(nx00, nx10, uq.y), mix(nx01, nx11, uq.y), uq.z);
}

fn fbm3DPeriodicBake(p_in: vec3<f32>, baseMask: i32, seed: u32, octaves: i32) -> f32 {
  var value: f32 = 0.0;
  var amp: f32 = 0.5;
  var freq: f32 = 1.0;
  var mask: i32 = baseMask;
  var norm: f32 = 0.0;
  for (var i: i32 = 0; i < octaves; i = i + 1) {
    value = value + amp * noise3DPeriodicBake(p_in * freq, mask, seed + u32(i) * 7919u);
    norm = norm + amp;
    freq = freq * 2.0;
    mask = (mask << 1) | 1;
    amp = amp * 0.5;
  }
  return value / max(norm, 1e-5);
}

fn ridgedFbm3DPeriodicBake(p_in: vec3<f32>, baseMask: i32, seed: u32, octaves: i32) -> f32 {
  var value: f32 = 0.0;
  var amp: f32 = 0.55;
  var freq: f32 = 1.0;
  var mask: i32 = baseMask;
  var norm: f32 = 0.0;
  for (var i: i32 = 0; i < octaves; i = i + 1) {
    let n = noise3DPeriodicBake(p_in * freq, mask, seed + u32(i) * 6151u);
    let r = 1.0 - abs(n * 2.0 - 1.0);
    value = value + amp * (r * r);
    norm = norm + amp;
    freq = freq * 2.0;
    mask = (mask << 1) | 1;
    amp = amp * 0.5;
  }
  return value / max(norm, 1e-5);
}

@compute @workgroup_size(8, 8, 1)
fn cs_main(@builtin(global_invocation_id) gid: vec3<u32>) {
  let stride = u32(bake.east.w + 0.5);
  if (gid.x >= stride || gid.y >= stride) {
    return;
  }
  let idx = gid.y * stride + gid.x;
  let xz = patchXZ[idx];
  let R = max(bake.anchorDir.w, 1000.0);
  let invR = 1.0 / R;
  let metricR = min(R, 16000000.0);
  let seed = bake.planet.planetSeed;

  let dir3D = normalize(
    bake.anchorDir.xyz + (bake.east.xyz * xz.x + bake.north.xyz * xz.y) * invR
  );
  let metricP = bake.anchorMetricMod.xyz + bake.east.xyz * xz.x + bake.north.xyz * xz.y;
  let s = samplePlanet(dir3D, bake.planet);

  // Isotropic radial Nyquist attenuation (crisp near camera, band-limited to smooth horizon)
  let r = length(xz);
  let wMicro = 1.0 - smoothstep(140.0, 520.0, r);
  let wCrag = 1.0 - smoothstep(900.0, 3200.0, r);
  let wHill = 1.0 - smoothstep(5500.0, 22000.0, r);
  let wMeso = 1.0 - smoothstep(32000.0, 95000.0, r);

  // Macro/meso spherical octaves + f32-exact snap-invariant periodic local octaves
  let mesoRidge = ridgedFbm3D(dir3D * (metricR / 3800.0), seed + 1409u, 4) - 0.42;
  let localHill = fbm3D(dir3D * (metricR / 720.0), seed + 1877u, 4) - 0.5;
  let cragRidge = ridgedFbm3DPeriodicBake(metricP * (1.0 / 128.0), 127, seed + 2503u, 3) - 0.40;
  let microBump = fbm3DPeriodicBake(metricP * (1.0 / 32.0), 511, seed + 3187u, 3) - 0.5;

  var elevRefined: f32 = s.r;
  var tempRefined: f32 = s.g;
  var moistRefined: f32 = s.b;
  var heightM: f32 = 0.0;

  if (bake.flags.y > 0.5) {
    heightM = (fbm3D(dir3D * 42.0, seed + 613u, 3) - 0.5) * 420.0 + localHill * 95.0 * wHill;
  } else {
    let seaLevel = bake.planet.seaLevel;
    let ridgeK = clamp(bake.planet.ridgeStrength, 0.25, 1.8);
    let coastDetail =
      (mesoRidge * 0.0065 * wMeso + localHill * 0.0048 * wHill + cragRidge * 0.0016 * wCrag) *
      (0.75 + 0.35 * ridgeK);
    elevRefined = clamp(s.r + coastDetail, 0.0, 1.0);

    let hasSea = bake.flags.x > 0.5 && seaLevel > 0.001;
    let isSea = hasSea && elevRefined <= seaLevel;
    let altNorm = clamp((elevRefined - seaLevel) / max(0.01, 1.0 - seaLevel), 0.0, 1.0);

    // Smooth hypsometric shelf on liquid worlds so beaches slope gently into water
    let coastalRamp = select(1.0, smoothstep(0.0, 0.14, altNorm), hasSea);
    let reliefGain = (coastalRamp * coastalRamp) * (0.38 + 1.12 * altNorm) * (0.55 + 0.55 * ridgeK);
    let detailMeters =
      (mesoRidge * 340.0 * wMeso +
        localHill * 145.0 * wHill +
        cragRidge * 52.0 * wCrag +
        microBump * 14.0 * wMicro) *
      reliefGain;
    let macroLinear = ((elevRefined - seaLevel) / max(0.01, 1.0 - seaLevel)) * 12000.0;
    let macroShelf = altNorm * (0.22 + 0.78 * altNorm) * 12000.0;
    let macroH = select(macroLinear, macroShelf, hasSea);
    heightM = select(macroH + detailMeters, 0.0, isSea);

    let dElev = elevRefined - s.r;
    tempRefined = max(
      15.0,
      s.g - dElev * bake.planet.lapseRate * 1.4 - (detailMeters / 1000.0) * 6.2 + localHill * 2.4 * wHill
    );
    let moistLocal =
      ((fbm3D(dir3D * (metricR / 1400.0), seed + 4099u, 3) - 0.5) * 0.18 * wHill) -
      mesoRidge * 0.10 * wMeso -
      cragRidge * 0.06 * wCrag;
    let landBlend = select(1.0, smoothstep(seaLevel, seaLevel + 0.032, elevRefined), hasSea);
    moistRefined = select(clamp(s.b + moistLocal * landBlend, 0.02, 0.98), 1.0, isSea);
  }

  let curDrop = (xz.x * xz.x + xz.y * xz.y) * (0.5 * invR);
  let finalH = heightM - curDrop;
  bakedSamples[idx] = vec4<f32>(elevRefined, tempRefined, moistRefined, finalH);

  let centerIdx = stride / 2u;
  if (
    gid.x + 5u >= centerIdx &&
    gid.x <= centerIdx + 5u &&
    gid.y + 5u >= centerIdx &&
    gid.y <= centerIdx + 5u
  ) {
    let cx = gid.x + 5u - centerIdx;
    let cz = gid.y + 5u - centerIdx;
    centerHeights[cz * 11u + cx] = finalH;
  }
}
