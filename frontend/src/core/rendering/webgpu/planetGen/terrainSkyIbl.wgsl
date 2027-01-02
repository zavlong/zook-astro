// Zook Astro — Live GPU Procedural HDR Sky Cubemap, Specular Prefilter & L2 SH Integration (WGSL)
//
// 3 lightweight compute entrypoints running once on world/sun/time changes (~0.15 ms total):
//   1. `cs_bake_sky_ibl`      -> renders 64x64x6 rgba16float mip 0 HDR sky+ground+celestial cubemap
//   2. `cs_prefilter_env_mip` -> cosine-weighted 16-tap roughness filter (mips 1..4)
//   3. `cs_integrate_sh_l2`   -> integrates mip 2 (16x16x6) into 9 L2 irradiance SH coefficients

struct SkyIblUniforms {
  sunDir: vec4<f32>,         // .xyz = primary sun local dir, .w = timeSec
  starColor: vec4<f32>,      // .rgb = primary star tint, .w = sunTransmittance
  atmoColor: vec4<f32>,      // .rgb = atmo tint, .w = atmoOpacity
  skyZenith: vec4<f32>,      // .rgb = zenith tint, .w = pressureBar
  skyHorizon: vec4<f32>,     // .rgb = horizon tint, .w = cloudCoverage
  groundTint: vec4<f32>,     // .rgb = landLow bounce, .w = hasOcean
  auroraLight: vec4<f32>,    // .rgb = aurora ground light, .w = auroraStrength
  auroraDir: vec4<f32>,      // .xyz = local aurora dir, .w = unused
  star2Dir: vec4<f32>,
  star2Col: vec4<f32>,
  star3Dir: vec4<f32>,
  star3Col: vec4<f32>,
  celestialDir: vec4<f32>,
  celestialCol: vec4<f32>,
  ringAxis: vec4<f32>,
  ringCol: vec4<f32>,        // .rgb = ring color, .w = ringOpticalDepth
  ringBounds: vec4<f32>,     // .x = innerRp, .y = outerRp, .z = celestialAngR, .w = celestialPhase
  nebulaTint: vec4<f32>,     // .rgb = nebula avg tint, .w = nebulaIntensity
};

@group(0) @binding(0) var<uniform> iblU: SkyIblUniforms;
@group(0) @binding(1) var iblOutTex: texture_storage_2d_array<rgba16float, write>;

@group(0) @binding(2) var prefilterSrcCube: texture_cube<f32>;
@group(0) @binding(3) var prefilterSampler: sampler;
@group(0) @binding(4) var prefilterDstArr: texture_storage_2d_array<rgba16float, write>;
@group(0) @binding(5) var<uniform> prefilterParams: vec4<f32>; // .x = srcMip, .y = roughness, .z = dstSize, .w = unused

@group(0) @binding(6) var shSrcCube: texture_cube<f32>;
@group(0) @binding(7) var shSampler: sampler;
@group(0) @binding(8) var<storage, read_write> shOutBuf: array<vec4<f32>, 9>;

fn iblFaceUvToDir(face: u32, u: f32, v: f32) -> vec3<f32> {
  // Standard WebGPU cube face orientation (+X, -X, +Y, -Y, +Z, -Z)
  let s = u * 2.0 - 1.0;
  let t = 1.0 - v * 2.0;
  if (face == 0u) { return normalize(vec3<f32>( 1.0,  t, -s)); }
  if (face == 1u) { return normalize(vec3<f32>(-1.0,  t,  s)); }
  if (face == 2u) { return normalize(vec3<f32>( s,  1.0, -t)); }
  if (face == 3u) { return normalize(vec3<f32>( s, -1.0,  t)); }
  if (face == 4u) { return normalize(vec3<f32>( s,  t,  1.0)); }
  return normalize(vec3<f32>(-s,  t, -1.0));
}

fn evalOneStarSky(ray: vec3<f32>, lRaw: vec3<f32>, col: vec3<f32>, weight: f32, atmo: f32, atmoDens: f32) -> vec3<f32> {
  if (weight <= 0.002) { return vec3<f32>(0.0); }
  let l = normalize(lRaw + vec3<f32>(0.0, 1e-5, 0.0));
  let dayF = smoothstep(-0.18, 0.28, l.y);
  let twiF = smoothstep(-0.22, 0.04, l.y) * (1.0 - smoothstep(0.04, 0.36, l.y));
  let mu = max(0.0, dot(ray, l));
  let mie = (pow(mu, mix(10.0, 3.2, atmoDens)) * (0.35 + twiF * 0.75) + pow(mu, 2.2) * 0.16) * atmo * (0.35 + 0.65 * dayF);
  let disc = pow(mu, mix(120.0, 22.0, atmoDens)) * 0.95 * smoothstep(-0.08, 0.04, ray.y);
  return col * ((mie + disc) * weight);
}

@compute @workgroup_size(8, 8, 1)
fn cs_bake_sky_ibl(@builtin(global_invocation_id) gid: vec3<u32>) {
  if (gid.x >= 64u || gid.y >= 64u || gid.z >= 6u) { return; }
  let u = (f32(gid.x) + 0.5) / 64.0;
  let v = (f32(gid.y) + 0.5) / 64.0;
  let ray = iblFaceUvToDir(gid.z, u, v);
  let elev = ray.y;
  let l = normalize(iblU.sunDir.xyz + vec3<f32>(0.0, 1e-5, 0.0));
  let atmo = clamp(iblU.atmoColor.w, 0.0, 1.0);
  let pressureBar = max(0.0, iblU.skyZenith.w);
  let atmoDens = smoothstep(0.04, 1.0, pressureBar) * 0.40 + clamp(log2(1.0 + pressureBar) / 5.0, 0.0, 1.0) * 0.60;
  let dayF = smoothstep(-0.18, 0.28, l.y);
  let twiF = smoothstep(-0.22, 0.04, l.y) * (1.0 - smoothstep(0.04, 0.36, l.y));
  let starSoft = mix(vec3<f32>(1.0), iblU.starColor.rgb, 0.40);
  let sunTrans = clamp(iblU.starColor.w, 0.08, 1.0);

  var sky = vec3<f32>(0.012, 0.018, 0.036);
  if (iblU.nebulaTint.w > 0.005) {
    let nebMask = (1.0 - clamp(atmo * dayF * 0.92, 0.0, 0.92)) * smoothstep(-0.08, 0.25, elev);
    sky = sky + iblU.nebulaTint.rgb * (iblU.nebulaTint.w * 0.45 * nebMask);
  }

  if (atmo > 0.01) {
    let hazePow = mix(2.7, 1.15, atmoDens);
    let hT = pow(clamp(1.0 - max(0.0, elev), 0.0, 1.0), hazePow);
    let dayZen = mix(iblU.skyZenith.rgb, iblU.atmoColor.rgb, 0.16 + 0.12 * atmoDens);
    let dayHor = mix(iblU.skyHorizon.rgb, iblU.atmoColor.rgb, 0.14 + 0.12 * atmoDens);
    let duskHor = mix(iblU.skyHorizon.rgb * vec3<f32>(1.28, 0.72, 0.44), vec3<f32>(1.22, 0.48, 0.24) * starSoft, 0.42);
    let curZen = mix(vec3<f32>(0.018, 0.030, 0.068), dayZen * sunTrans, dayF);
    let curHor = mix(mix(vec3<f32>(0.042, 0.064, 0.118), duskHor * sunTrans, twiF * 0.85), dayHor * sunTrans, dayF);
    let atmoCol = mix(curZen, curHor, hT);
    let blend = clamp(atmo * (0.28 + 0.72 * max(dayF, twiF * 0.75)), 0.0, 0.985);
    sky = mix(sky, atmoCol, blend);

    // High-contrast sunlit cloud streaks & horizon glow band for crisp mirror reflections on glass skyscrapers
    let cov = clamp(iblU.skyHorizon.w, 0.0, 1.0);
    if (elev > 0.015) {
      let cProj = ray.xz / max(0.12, elev + 0.16);
      let cWave = sin(cProj.x * 1.45 + cProj.y * 0.72 + iblU.sunDir.w * 0.012) * 0.5
        + cos(cProj.y * 2.15 - cProj.x * 0.85) * 0.32
        + sin((cProj.x + cProj.y) * 3.4) * 0.18;
      let cBand = smoothstep(-0.08, 0.56, cWave) * smoothstep(0.02, 0.16, elev) * (1.0 - smoothstep(0.50, 0.86, elev));
      let cWeight = clamp(0.16 + cov * 0.52, 0.12, 0.68) * cBand;
      let cSunLit = 0.72 + 0.95 * pow(max(0.0, dot(ray, l)), 3.0);
      let cCol = mix(vec3<f32>(0.06, 0.08, 0.12), mix(starSoft * cSunLit * 1.18, duskHor * 1.05, twiF * 0.55), dayF) * sunTrans;
      sky = mix(sky, cCol, cWeight);
      // Crisp bright horizon reflection rim band (makes glass curtain walls read unmistakably as sky vs ground)
      let horBand = exp(-pow(elev * 7.8, 2.0)) * (0.28 + 0.62 * dayF) * sunTrans;
      sky = sky + mix(vec3<f32>(0.10, 0.14, 0.22), dayHor * 1.25, dayF) * horBand * 0.45;
    }

    let mu = max(0.0, dot(ray, l));
    let mie = (pow(mu, mix(11.0, 3.4, atmoDens)) * (0.42 + twiF * 0.90) + pow(mu, 2.2) * 0.22) * atmo * (0.35 + 0.65 * dayF);
    let mieTint = mix(starSoft, vec3<f32>(1.48, 0.80, 0.38) * starSoft, twiF * 0.72);
    sky = sky + mieTint * (mie * sunTrans);
  }

  let mu0 = max(0.0, dot(ray, l));
  sky = sky + starSoft * ((pow(mu0, mix(140.0, 26.0, atmoDens)) * 4.2 + pow(mu0, 18.0) * 0.85) * sunTrans * smoothstep(-0.06, 0.04, elev));

  // Companion stars (binary / trinary)
  sky = sky + evalOneStarSky(ray, iblU.star2Dir.xyz, iblU.star2Col.rgb, iblU.star2Col.w, atmo, atmoDens);
  sky = sky + evalOneStarSky(ray, iblU.star3Dir.xyz, iblU.star3Col.rgb, iblU.star3Col.w, atmo, atmoDens);

  // Aurora hemisphere glow (subtle so explicit directional aurora bounce isn't double-counted)
  if (iblU.auroraLight.w > 0.01 && elev > 0.0) {
    let aDir = normalize(iblU.auroraDir.xyz + vec3<f32>(0.0, 1e-5, 0.0));
    let aAlign = 0.28 + 0.72 * pow(max(0.0, dot(ray, aDir)), 2.2);
    sky = sky + iblU.auroraLight.rgb * (aAlign * 0.42 * smoothstep(0.0, 0.22, elev));
  }

  // Moon or host-planet HDR disc glow (visibly reflected in nighttime skyscraper glass!)
  let celAng = iblU.ringBounds.z;
  if (iblU.celestialCol.w > 0.005 && celAng > 0.004 && elev > -0.05) {
    let cDir = normalize(iblU.celestialDir.xyz + vec3<f32>(0.0, 1e-5, 0.0));
    let cd = dot(ray, cDir);
    let inDisc = smoothstep(cos(celAng) - 0.04, cos(celAng) + 0.02, cd);
    let halo = pow(max(0.0, cd), 12.0) * 0.65;
    sky = sky + iblU.celestialCol.rgb * ((inDisc * 2.4 + halo) * iblU.celestialCol.w * (0.45 + 0.55 * iblU.ringBounds.w));
  }

  // Arching planetary ring band contribution
  if (iblU.ringCol.w > 0.02 && elev > 0.02) {
    let rAxis = normalize(iblU.ringAxis.xyz + vec3<f32>(0.0, 1e-5, 0.0));
    let planeBand = exp(-pow(abs(dot(ray, rAxis)) * 7.5, 2.0));
    sky = sky + iblU.ringCol.rgb * (planeBand * min(0.75, iblU.ringCol.w * 0.60) * smoothstep(0.02, 0.18, elev));
  }

  // Sunlit lower-hemisphere ground bounce for realistic downward L2 SH irradiance
  if (elev < 0.0) {
    let bT = smoothstep(0.0, -0.35, elev);
    let gBounce = iblU.groundTint.rgb * (0.025 + 0.62 * dayF * sunTrans) + iblU.auroraLight.rgb * 0.08;
    sky = mix(sky, gBounce, bT * 0.92);
  }

  textureStore(iblOutTex, vec2<i32>(i32(gid.x), i32(gid.y)), i32(gid.z), vec4<f32>(clamp(sky, vec3<f32>(0.0), vec3<f32>(14.0)), 1.0));
}

@compute @workgroup_size(8, 8, 1)
fn cs_prefilter_env_mip(@builtin(global_invocation_id) gid: vec3<u32>) {
  let dstSz = u32(prefilterParams.z + 0.5);
  if (gid.x >= dstSz || gid.y >= dstSz || gid.z >= 6u) { return; }
  let u = (f32(gid.x) + 0.5) / f32(dstSz);
  let v = (f32(gid.y) + 0.5) / f32(dstSz);
  let n = iblFaceUvToDir(gid.z, u, v);
  let refUp = select(vec3<f32>(0.0, 1.0, 0.0), vec3<f32>(1.0, 0.0, 0.0), abs(n.y) > 0.92);
  let t = normalize(cross(refUp, n));
  let b = normalize(cross(n, t));
  let srcMip = prefilterParams.x;
  let spread = clamp(prefilterParams.y, 0.05, 1.0) * 0.72;

  var acc = vec3<f32>(0.0);
  var wSum: f32 = 0.0;
  for (var i: u32 = 0u; i < 16u; i = i + 1u) {
    let fi = (f32(i) + 0.5) / 16.0;
    let ang = f32(i) * 2.3999632;
    let rad = sqrt(fi) * spread;
    let sDir = normalize(n + (t * cos(ang) + b * sin(ang)) * rad);
    let w = max(0.05, dot(n, sDir));
    acc = acc + textureSampleLevel(prefilterSrcCube, prefilterSampler, sDir, 0.0).rgb * w;
    wSum = wSum + w;
  }
  let res = acc / max(wSum, 1e-4);
  textureStore(prefilterDstArr, vec2<i32>(i32(gid.x), i32(gid.y)), i32(gid.z), vec4<f32>(res, 1.0));
}

var<workgroup> shPartial: array<array<vec3<f32>, 9>, 64>;

@compute @workgroup_size(64, 1, 1)
fn cs_integrate_sh_l2(@builtin(local_invocation_id) lid: vec3<u32>) {
  let tid = lid.x;
  var acc: array<vec3<f32>, 9>;
  for (var k: u32 = 0u; k < 9u; k = k + 1u) { acc[k] = vec3<f32>(0.0); }

  // Integrate 16x16x6 = 1536 texels of mip 2 (24 texels per thread)
  let totalTexels: u32 = 1536u;
  for (var idx: u32 = tid; idx < totalTexels; idx = idx + 64u) {
    let face = idx / 256u;
    let rem = idx % 256u;
    let y = rem / 16u;
    let x = rem % 16u;
    let u = (f32(x) + 0.5) / 16.0;
    let v = (f32(y) + 0.5) / 16.0;
    let su = u * 2.0 - 1.0;
    let tv = 1.0 - v * 2.0;
    let d = iblFaceUvToDir(face, u, v);
    let tmp = 1.0 + su * su + tv * tv;
    let dOmega = (4.0 / (256.0 * tmp * sqrt(tmp)));
    let col = clamp(textureSampleLevel(shSrcCube, shSampler, d, 2.0).rgb, vec3<f32>(0.0), vec3<f32>(1.35)) * dOmega;

    // Cosine-lobe convolved L2 irradiance SH factors (A_0 = pi, A_1 = 2*pi/3, A_2 = pi/4)
    acc[0] = acc[0] + col * (0.8862269);
    acc[1] = acc[1] + col * (1.0233267 * d.y);
    acc[2] = acc[2] + col * (1.0233267 * d.z);
    acc[3] = acc[3] + col * (1.0233267 * d.x);
    acc[4] = acc[4] + col * (0.8580855 * d.x * d.y);
    acc[5] = acc[5] + col * (0.8580855 * d.y * d.z);
    acc[6] = acc[6] + col * (0.2477080 * (3.0 * d.z * d.z - 1.0));
    acc[7] = acc[7] + col * (0.8580855 * d.x * d.z);
    acc[8] = acc[8] + col * (0.4290428 * (d.x * d.x - d.y * d.y));
  }

  for (var k: u32 = 0u; k < 9u; k = k + 1u) { shPartial[tid][k] = acc[k]; }
  workgroupBarrier();

  for (var stride: u32 = 32u; stride > 0u; stride = stride >> 1u) {
    if (tid < stride) {
      for (var k: u32 = 0u; k < 9u; k = k + 1u) {
        shPartial[tid][k] = shPartial[tid][k] + shPartial[tid + stride][k];
      }
    }
    workgroupBarrier();
  }

  if (tid < 9u) {
    // Divide by pi * 0.62 to normalize irradiance directly into linear surface diffuse multiplier
    shOutBuf[tid] = vec4<f32>(shPartial[0][tid] * 0.1973521, 0.0);
  }
}
