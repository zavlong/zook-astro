/**
 * Zook Astro — Pre-Baked Tileable 3D Perlin-Worley, Detail, Curl & 2D Weather Maps
 *
 * Bakes four seamless `rgba8unorm` volumes ONCE per `GPUDevice` on the GPU in `< 4 ms`
 * (~5.6 MB VRAM total):
 *   - `shapeTex` (`96×96×96`, `3d`): `.r` = true Schneider Perlin-Worley FBM,
 *     `.g/.b/.a` = periodic inverted Worley F1 at periods `4, 8, 16`.
 *   - `detailTex` (`64×64×64`, `3d` — 8× more voxels than `32³`):
 *     `.r/.g/.b` = periodic inverted Worley F1 at `4, 8, 16`,
 *     `.a` = periodic wispy Perlin FBM (`period 6, 3 octaves`) for glaciated ice edges.
 *   - `curlTex` (`32×32×32`, `3d`): divergence-free 3D curl velocity field
 *     (`∇ × ψ`, packed `* 0.22 + 0.5`), `.a` = normalized eddy magnitude.
 *   - `weatherTex` (`512×512`, `2d`): seamless mesoscale weather map:
 *     `.r` = primary coverage fronts & cloud streets, `.g` = secondary coverage phase,
 *     `.b` = local convective tower-height / type potential, `.a` = jet-stream cirrus mask.
 *
 * Bound once at `@group(2)` in `terrainSkyDomePipeline`.
 */

export interface SkyCloudNoise3DResources {
  shapeTex: GPUTexture;
  detailTex: GPUTexture;
  curlTex: GPUTexture;
  weatherTex: GPUTexture;
  sampler: GPUSampler;
  bgl: GPUBindGroupLayout;
  bindGroup: GPUBindGroup;
}

const CLOUD_NOISE_BAKE_WGSL = /* wgsl */ `
@group(0) @binding(0) var shapeOut: texture_storage_3d<rgba8unorm, write>;
@group(0) @binding(1) var detailOut: texture_storage_3d<rgba8unorm, write>;
@group(0) @binding(2) var curlOut: texture_storage_3d<rgba8unorm, write>;
@group(0) @binding(3) var weatherOut: texture_storage_2d<rgba8unorm, write>;

fn cHashU(x: u32, y: u32, z: u32, seed: u32) -> u32 {
  var h = x * 374761393u + y * 668265263u + z * 2147483647u + seed * 1274126177u;
  h = (h ^ (h >> 13u)) * 1274126177u;
  return h ^ (h >> 16u);
}

fn cHashF(x: u32, y: u32, z: u32, seed: u32) -> f32 {
  return f32(cHashU(x, y, z, seed) & 0x00ffffffu) / 16777216.0;
}

fn cHashVec3(cx: u32, cy: u32, cz: u32, seed: u32) -> vec3<f32> {
  return vec3<f32>(
    cHashF(cx, cy, cz, seed),
    cHashF(cx, cy, cz, seed + 1013u),
    cHashF(cx, cy, cz, seed + 2027u)
  );
}

fn cWrap(v: i32, period: i32) -> u32 {
  return u32(((v % period) + period) % period);
}

fn cGradDot(ix: u32, iy: u32, iz: u32, f: vec3<f32>, seed: u32) -> f32 {
  let g = normalize(cHashVec3(ix, iy, iz, seed) * 2.0 - 1.0 + vec3<f32>(1e-4, -1e-4, 1e-4));
  return dot(g, f);
}

fn periodicPerlin3D(uvw: vec3<f32>, period: i32, seed: u32) -> f32 {
  let p = uvw * f32(period);
  let i0 = vec3<i32>(floor(p));
  let f = fract(p);
  let u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);

  let x0 = cWrap(i0.x, period); let x1 = cWrap(i0.x + 1, period);
  let y0 = cWrap(i0.y, period); let y1 = cWrap(i0.y + 1, period);
  let z0 = cWrap(i0.z, period); let z1 = cWrap(i0.z + 1, period);

  let n000 = cGradDot(x0, y0, z0, f - vec3<f32>(0.0, 0.0, 0.0), seed);
  let n100 = cGradDot(x1, y0, z0, f - vec3<f32>(1.0, 0.0, 0.0), seed);
  let n010 = cGradDot(x0, y1, z0, f - vec3<f32>(0.0, 1.0, 0.0), seed);
  let n110 = cGradDot(x1, y1, z0, f - vec3<f32>(1.0, 1.0, 0.0), seed);
  let n001 = cGradDot(x0, y0, z1, f - vec3<f32>(0.0, 0.0, 1.0), seed);
  let n101 = cGradDot(x1, y0, z1, f - vec3<f32>(1.0, 0.0, 1.0), seed);
  let n011 = cGradDot(x0, y1, z1, f - vec3<f32>(0.0, 1.0, 1.0), seed);
  let n111 = cGradDot(x1, y1, z1, f - vec3<f32>(1.0, 1.0, 1.0), seed);

  let nx00 = mix(n000, n100, u.x);
  let nx10 = mix(n010, n110, u.x);
  let nx01 = mix(n001, n101, u.x);
  let nx11 = mix(n011, n111, u.x);
  let nxy0 = mix(nx00, nx10, u.y);
  let nxy1 = mix(nx01, nx11, u.y);
  return clamp(mix(nxy0, nxy1, u.z) * 0.72 + 0.5, 0.0, 1.0);
}

fn periodicPerlinFbm(uvw: vec3<f32>, basePeriod: i32, octaves: i32, seed: u32) -> f32 {
  var acc: f32 = 0.0;
  var amp: f32 = 0.5;
  var norm: f32 = 0.0;
  var freq: i32 = basePeriod;
  for (var i: i32 = 0; i < octaves; i = i + 1) {
    acc = acc + amp * periodicPerlin3D(uvw, freq, seed + u32(i) * 7919u);
    norm = norm + amp;
    freq = freq * 2;
    amp = amp * 0.5;
  }
  return acc / max(norm, 1e-5);
}

// Exact 3x3x3 periodic tileable cellular Worley F1 (inverted: 1 at cell center, 0 on edges).
fn periodicWorley3D(uvw: vec3<f32>, period: i32, seed: u32) -> f32 {
  let p = uvw * f32(period);
  let base = vec3<i32>(floor(p));
  let f = fract(p);
  var minD2: f32 = 4.0;
  for (var oz: i32 = -1; oz <= 1; oz = oz + 1) {
    for (var oy: i32 = -1; oy <= 1; oy = oy + 1) {
      for (var ox: i32 = -1; ox <= 1; ox = ox + 1) {
        let off = vec3<i32>(ox, oy, oz);
        let cx = cWrap(base.x + ox, period);
        let cy = cWrap(base.y + oy, period);
        let cz = cWrap(base.z + oz, period);
        let pt = cHashVec3(cx, cy, cz, seed) * 0.84 + 0.08;
        let d = vec3<f32>(off) + pt - f;
        minD2 = min(minD2, dot(d, d));
      }
    }
  }
  return 1.0 - clamp(sqrt(minD2), 0.0, 1.0);
}

fn cRemap(v: f32, lo0: f32, hi0: f32, lo1: f32, hi1: f32) -> f32 {
  return lo1 + ((v - lo0) / max(hi0 - lo0, 1e-5)) * (hi1 - lo1);
}

@compute @workgroup_size(4, 4, 4)
fn cs_bake_shape(@builtin(global_invocation_id) gid: vec3<u32>) {
  let dim = textureDimensions(shapeOut);
  if (gid.x >= dim.x || gid.y >= dim.y || gid.z >= dim.z) { return; }
  let uvw = (vec3<f32>(gid) + 0.5) / vec3<f32>(dim);

  let perlin = periodicPerlinFbm(uvw, 4, 4, 17u);
  let w4 = periodicWorley3D(uvw, 4, 101u);
  let w8 = periodicWorley3D(uvw, 8, 211u);
  let w16 = periodicWorley3D(uvw, 16, 307u);

  // Full-[0..1] cellular cauliflower Perlin-Worley domes (dark clear-sky valleys, bright puffy turrets).
  let worleyFbm = w4 * 0.625 + w8 * 0.25 + w16 * 0.125;
  let pwMix = mix(perlin, worleyFbm, 0.68);
  let shapeR = clamp(cRemap(pwMix, 0.30, 0.76, 0.0, 1.0), 0.0, 1.0);
  textureStore(shapeOut, vec3<i32>(gid), vec4<f32>(shapeR, w4, w8, w16));
}

@compute @workgroup_size(4, 4, 4)
fn cs_bake_detail(@builtin(global_invocation_id) gid: vec3<u32>) {
  let dim = textureDimensions(detailOut);
  if (gid.x >= dim.x || gid.y >= dim.y || gid.z >= dim.z) { return; }
  let uvw = (vec3<f32>(gid) + 0.5) / vec3<f32>(dim);

  let d4 = periodicWorley3D(uvw, 4, 401u);
  let d8 = periodicWorley3D(uvw, 8, 509u);
  let d16 = periodicWorley3D(uvw, 16, 613u);
  let wispyN = periodicPerlinFbm(uvw, 6, 3, 733u);
  textureStore(detailOut, vec3<i32>(gid), vec4<f32>(d4, d8, d16, wispyN));
}

fn evalCurlPot(uvw: vec3<f32>, seed: u32) -> f32 {
  return periodicPerlinFbm(fract(uvw), 4, 2, seed);
}

@compute @workgroup_size(4, 4, 4)
fn cs_bake_curl(@builtin(global_invocation_id) gid: vec3<u32>) {
  let dim = textureDimensions(curlOut);
  if (gid.x >= dim.x || gid.y >= dim.y || gid.z >= dim.z) { return; }
  let uvw = (vec3<f32>(gid) + 0.5) / vec3<f32>(dim);
  let eps = 1.0 / 32.0;
  let dx = vec3<f32>(eps, 0.0, 0.0);
  let dy = vec3<f32>(0.0, eps, 0.0);
  let dz = vec3<f32>(0.0, 0.0, eps);

  let inv2e = 0.5 / eps;
  let dPsiZ_dy = evalCurlPot(uvw + dy, 911u) - evalCurlPot(uvw - dy, 911u);
  let dPsiY_dz = evalCurlPot(uvw + dz, 859u) - evalCurlPot(uvw - dz, 859u);
  let dPsiX_dz = evalCurlPot(uvw + dz, 823u) - evalCurlPot(uvw - dz, 823u);
  let dPsiZ_dx = evalCurlPot(uvw + dx, 911u) - evalCurlPot(uvw - dx, 911u);
  let dPsiY_dx = evalCurlPot(uvw + dx, 859u) - evalCurlPot(uvw - dx, 859u);
  let dPsiX_dy = evalCurlPot(uvw + dy, 823u) - evalCurlPot(uvw - dy, 823u);

  let v = vec3<f32>(dPsiZ_dy - dPsiY_dz, dPsiX_dz - dPsiZ_dx, dPsiY_dx - dPsiX_dy) * inv2e;
  let packed = clamp(v * 0.22 + 0.5, vec3<f32>(0.0), vec3<f32>(1.0));
  let mag = clamp(length(v) * 0.28, 0.0, 1.0);
  textureStore(curlOut, vec3<i32>(gid), vec4<f32>(packed, mag));
}

@compute @workgroup_size(8, 8, 1)
fn cs_bake_weather(@builtin(global_invocation_id) gid: vec3<u32>) {
  let dim = textureDimensions(weatherOut);
  if (gid.x >= dim.x || gid.y >= dim.y) { return; }
  let uv = (vec2<f32>(gid.xy) + 0.5) / vec2<f32>(dim);

  // Subtle domain warp yields sinuous fronts & mesoscale cloud streets with broad clear corridors.
  let warpX = periodicPerlinFbm(vec3<f32>(uv.x, uv.y, 0.21), 2, 2, 1103u) - 0.5;
  let warpY = periodicPerlinFbm(vec3<f32>(uv.x, uv.y, 0.63), 2, 2, 1193u) - 0.5;
  let wUv = fract(uv + vec2<f32>(warpX, warpY) * 0.14);

  let fbmA = periodicPerlinFbm(vec3<f32>(wUv.x, wUv.y, 0.13), 3, 4, 1301u);
  let streetWave = 0.5 + 0.5 * sin((wUv.x * 2.0 + wUv.y * 1.0) * 6.2831853 + warpX * 4.5);
  let covA = clamp(cRemap(mix(fbmA, streetWave * 0.35 + fbmA * 0.65, 0.24), 0.26, 0.76, 0.0, 1.0), 0.0, 1.0);

  let wUvB = fract(uv + vec2<f32>(-warpY, warpX) * 0.12);
  let fbmB = periodicPerlinFbm(vec3<f32>(wUvB.x, wUvB.y, 0.41), 3, 4, 1451u);
  let covB = clamp(cRemap(fbmB, 0.28, 0.74, 0.0, 1.0), 0.0, 1.0);

  let fbmC = periodicPerlinFbm(vec3<f32>(wUv.x, wUv.y, 0.73), 4, 3, 1607u);
  let typePot = clamp(cRemap(fbmC, 0.24, 0.78, 0.0, 1.0), 0.0, 1.0);

  let cirrusWarp = fract(uv + vec2<f32>(warpX * 0.20, warpY * 0.10));
  let fbmD = periodicPerlinFbm(vec3<f32>(cirrusWarp.x, cirrusWarp.y, 0.89), 3, 3, 1747u);
  let cirrusMask = clamp(cRemap(fbmD, 0.26, 0.74, 0.0, 1.0), 0.0, 1.0);

  textureStore(weatherOut, vec2<i32>(gid.xy), vec4<f32>(covA, covB, typePot, cirrusMask));
}
`;

const deviceCache = new WeakMap<GPUDevice, SkyCloudNoise3DResources>();

export function getOrCreateSkyCloudNoise3D(device: GPUDevice): SkyCloudNoise3DResources {
  const existing = deviceCache.get(device);
  if (existing) return existing;

  const shapeTex = device.createTexture({
    label: 'skyCloudShapeTex3D_96',
    size: [96, 96, 96],
    dimension: '3d',
    format: 'rgba8unorm',
    usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING,
  });
  const detailTex = device.createTexture({
    label: 'skyCloudDetailTex3D_64',
    size: [64, 64, 64],
    dimension: '3d',
    format: 'rgba8unorm',
    usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING,
  });
  const curlTex = device.createTexture({
    label: 'skyCloudCurlTex3D_32',
    size: [32, 32, 32],
    dimension: '3d',
    format: 'rgba8unorm',
    usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING,
  });
  const weatherTex = device.createTexture({
    label: 'skyCloudWeatherTex2D_512',
    size: [512, 512, 1],
    dimension: '2d',
    format: 'rgba8unorm',
    usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING,
  });

  const shapeView = shapeTex.createView({ dimension: '3d' });
  const detailView = detailTex.createView({ dimension: '3d' });
  const curlView = curlTex.createView({ dimension: '3d' });
  const weatherView = weatherTex.createView({ dimension: '2d' });

  // Bake all 4 seamless volumes synchronously on the GPU queue in < 4 ms via explicit BGLs.
  const bakeMod = device.createShaderModule({ label: 'skyCloudNoise3DBakeMod', code: CLOUD_NOISE_BAKE_WGSL });
  const bakeBGL = device.createBindGroupLayout({
    label: 'skyCloudNoise3DBakeBGL',
    entries: [
      { binding: 0, visibility: GPUShaderStage.COMPUTE, storageTexture: { access: 'write-only', format: 'rgba8unorm', viewDimension: '3d' } },
      { binding: 1, visibility: GPUShaderStage.COMPUTE, storageTexture: { access: 'write-only', format: 'rgba8unorm', viewDimension: '3d' } },
      { binding: 2, visibility: GPUShaderStage.COMPUTE, storageTexture: { access: 'write-only', format: 'rgba8unorm', viewDimension: '3d' } },
      { binding: 3, visibility: GPUShaderStage.COMPUTE, storageTexture: { access: 'write-only', format: 'rgba8unorm', viewDimension: '2d' } },
    ],
  });
  const bakePL = device.createPipelineLayout({ bindGroupLayouts: [bakeBGL] });
  const bakeShapePipe = device.createComputePipeline({
    label: 'skyCloudBakeShapePipe',
    layout: bakePL,
    compute: { module: bakeMod, entryPoint: 'cs_bake_shape' },
  });
  const bakeDetailPipe = device.createComputePipeline({
    label: 'skyCloudBakeDetailPipe',
    layout: bakePL,
    compute: { module: bakeMod, entryPoint: 'cs_bake_detail' },
  });
  const bakeCurlPipe = device.createComputePipeline({
    label: 'skyCloudBakeCurlPipe',
    layout: bakePL,
    compute: { module: bakeMod, entryPoint: 'cs_bake_curl' },
  });
  const bakeWeatherPipe = device.createComputePipeline({
    label: 'skyCloudBakeWeatherPipe',
    layout: bakePL,
    compute: { module: bakeMod, entryPoint: 'cs_bake_weather' },
  });
  const bakeBG = device.createBindGroup({
    layout: bakeBGL,
    entries: [
      { binding: 0, resource: shapeView },
      { binding: 1, resource: detailView },
      { binding: 2, resource: curlView },
      { binding: 3, resource: weatherView },
    ],
  });

  const enc = device.createCommandEncoder({ label: 'skyCloudNoise3DBakeEnc' });
  const pass = enc.beginComputePass({ label: 'skyCloudNoise3DBakePass' });
  pass.setBindGroup(0, bakeBG);
  pass.setPipeline(bakeShapePipe);
  pass.dispatchWorkgroups(96 / 4, 96 / 4, 96 / 4);
  pass.setPipeline(bakeDetailPipe);
  pass.dispatchWorkgroups(64 / 4, 64 / 4, 64 / 4);
  pass.setPipeline(bakeCurlPipe);
  pass.dispatchWorkgroups(32 / 4, 32 / 4, 32 / 4);
  pass.setPipeline(bakeWeatherPipe);
  pass.dispatchWorkgroups(512 / 8, 512 / 8, 1);
  pass.end();
  device.queue.submit([enc.finish()]);

  const sampler = device.createSampler({
    label: 'skyCloudNoise3DLinearRepeat',
    magFilter: 'linear',
    minFilter: 'linear',
    mipmapFilter: 'linear',
    addressModeU: 'repeat',
    addressModeV: 'repeat',
    addressModeW: 'repeat',
  });
  const bgl = device.createBindGroupLayout({
    label: 'skyCloudNoise3DSampleBGL',
    entries: [
      { binding: 0, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'float', viewDimension: '3d' } },
      { binding: 1, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'float', viewDimension: '3d' } },
      { binding: 2, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'float', viewDimension: '3d' } },
      { binding: 3, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'float', viewDimension: '2d' } },
      { binding: 4, visibility: GPUShaderStage.FRAGMENT, sampler: { type: 'filtering' } },
    ],
  });
  const bindGroup = device.createBindGroup({
    label: 'skyCloudNoise3DSampleBG',
    layout: bgl,
    entries: [
      { binding: 0, resource: shapeView },
      { binding: 1, resource: detailView },
      { binding: 2, resource: curlView },
      { binding: 3, resource: weatherView },
      { binding: 4, resource: sampler },
    ],
  });

  const res: SkyCloudNoise3DResources = { shapeTex, detailTex, curlTex, weatherTex, sampler, bgl, bindGroup };
  deviceCache.set(device, res);
  return res;
}
