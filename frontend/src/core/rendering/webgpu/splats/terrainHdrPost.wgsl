// Zook Astro — True rgba16float HDR Bloom, Sun-Shafts & ACES Filmic Post-Processing (WGSL)
//
// Fullscreen-triangle post pipeline:
//   1. `fs_bloom_extract`: 4-tap anti-firefly downsample + soft-knee HDR bright extraction.
//   2. `fs_bloom_blur_h` / `fs_bloom_blur_v`: 9-tap separable Gaussian blur at half resolution.
//   3. `fs_bloom_downsample_q` / `fs_bloom_blur_q_h` / `fs_bloom_blur_q_v`: wide quarter-res halo.
//   4. `fs_hdr_composite`: HDR + dual-tier bloom addition, radial screen-space sun-shaft glow,
//      Stephen Hill ACES Filmic tone mapping, atmospheric vignette, and linear->sRGB gamma.

struct HdrPostUniforms {
  texelInfo: vec4<f32>, // .xy = (1/fullW, 1/fullH), .zw = (1/halfW, 1/halfH)
  bloomCfg: vec4<f32>,  // .x = threshold (0.96), .y = knee (0.48), .z = bloomStrength (0.34), .w = exposure (1.05)
  sunInfo: vec4<f32>,   // .xy = sunScreenNdc, .z = sunShaftStrength, .w = applySrgb (1.0 for unorm, 0.0 for srgb)
  sunTint: vec4<f32>,   // .rgb = host star tint, .w = viewport aspect (w / h)
};

@group(0) @binding(0) var<uniform> postU: HdrPostUniforms;
@group(0) @binding(1) var srcTex: texture_2d<f32>;
@group(0) @binding(2) var bloomTex: texture_2d<f32>;
@group(0) @binding(3) var linSampler: sampler;
@group(0) @binding(4) var bloomWideTex: texture_2d<f32>;

struct FullscreenVSOut {
  @builtin(position) pos: vec4<f32>,
  @location(0) uv: vec2<f32>,
};

@vertex
fn vs_fullscreen(@builtin(vertex_index) vid: u32) -> FullscreenVSOut {
  var positions = array<vec2<f32>, 3>(
    vec2<f32>(-1.0, -1.0),
    vec2<f32>( 3.0, -1.0),
    vec2<f32>(-1.0,  3.0)
  );
  let p = positions[vid];
  var out: FullscreenVSOut;
  out.pos = vec4<f32>(p, 0.0, 1.0);
  out.uv = vec2<f32>(p.x * 0.5 + 0.5, 0.5 - p.y * 0.5);
  return out;
}

fn postLuma(c: vec3<f32>) -> f32 {
  return dot(c, vec3<f32>(0.2126, 0.7152, 0.0722));
}

fn karisWeight(c: vec3<f32>) -> f32 {
  return 1.0 / (1.0 + max(postLuma(c), 0.0));
}

fn softKneeExtract(cIn: vec3<f32>, thresh: f32, knee: f32) -> vec3<f32> {
  let c = clamp(cIn, vec3<f32>(0.0), vec3<f32>(16.0));
  let peak = max(postLuma(c), max(c.r, max(c.g, c.b)));
  let soft = clamp(peak - thresh + knee, 0.0, 2.0 * knee);
  let softTerm = (soft * soft) / max(4.0 * knee, 1e-5);
  let contrib = max(peak - thresh, softTerm) / max(peak, 1e-4);
  return min(c * contrib, vec3<f32>(10.0));
}

@fragment
fn fs_bloom_extract(in: FullscreenVSOut) -> @location(0) vec4<f32> {
  let d = postU.texelInfo.xy * 0.5;
  let c0 = max(textureSample(srcTex, linSampler, in.uv + vec2<f32>(-d.x, -d.y)).rgb, vec3<f32>(0.0));
  let c1 = max(textureSample(srcTex, linSampler, in.uv + vec2<f32>( d.x, -d.y)).rgb, vec3<f32>(0.0));
  let c2 = max(textureSample(srcTex, linSampler, in.uv + vec2<f32>(-d.x,  d.y)).rgb, vec3<f32>(0.0));
  let c3 = max(textureSample(srcTex, linSampler, in.uv + vec2<f32>( d.x,  d.y)).rgb, vec3<f32>(0.0));

  // Karis-weighted 4-tap downsample prevents single-pixel specular firefly flickering
  let w0 = karisWeight(c0);
  let w1 = karisWeight(c1);
  let w2 = karisWeight(c2);
  let w3 = karisWeight(c3);
  let avgCol = (c0 * w0 + c1 * w1 + c2 * w2 + c3 * w3) / max(w0 + w1 + w2 + w3, 1e-4);

  let bright = softKneeExtract(avgCol, postU.bloomCfg.x, postU.bloomCfg.y);
  return vec4<f32>(bright, 1.0);
}

fn evalGaussianBlur9(uv: vec2<f32>, stepUv: vec2<f32>) -> vec3<f32> {
  var acc = textureSample(srcTex, linSampler, uv).rgb * 0.22702703;
  acc = acc + (
    textureSample(srcTex, linSampler, uv + stepUv * 1.0).rgb +
    textureSample(srcTex, linSampler, uv - stepUv * 1.0).rgb
  ) * 0.19459459;
  acc = acc + (
    textureSample(srcTex, linSampler, uv + stepUv * 2.0).rgb +
    textureSample(srcTex, linSampler, uv - stepUv * 2.0).rgb
  ) * 0.12162162;
  acc = acc + (
    textureSample(srcTex, linSampler, uv + stepUv * 3.0).rgb +
    textureSample(srcTex, linSampler, uv - stepUv * 3.0).rgb
  ) * 0.05405405;
  acc = acc + (
    textureSample(srcTex, linSampler, uv + stepUv * 4.0).rgb +
    textureSample(srcTex, linSampler, uv - stepUv * 4.0).rgb
  ) * 0.01621622;
  return max(acc, vec3<f32>(0.0));
}

@fragment
fn fs_bloom_blur_h(in: FullscreenVSOut) -> @location(0) vec4<f32> {
  let stepUv = vec2<f32>(postU.texelInfo.z * 1.35, 0.0);
  return vec4<f32>(evalGaussianBlur9(in.uv, stepUv), 1.0);
}

@fragment
fn fs_bloom_blur_v(in: FullscreenVSOut) -> @location(0) vec4<f32> {
  let stepUv = vec2<f32>(0.0, postU.texelInfo.w * 1.35);
  return vec4<f32>(evalGaussianBlur9(in.uv, stepUv), 1.0);
}

@fragment
fn fs_bloom_downsample_q(in: FullscreenVSOut) -> @location(0) vec4<f32> {
  let d = postU.texelInfo.zw * 0.5;
  let c0 = max(textureSample(srcTex, linSampler, in.uv + vec2<f32>(-d.x, -d.y)).rgb, vec3<f32>(0.0));
  let c1 = max(textureSample(srcTex, linSampler, in.uv + vec2<f32>( d.x, -d.y)).rgb, vec3<f32>(0.0));
  let c2 = max(textureSample(srcTex, linSampler, in.uv + vec2<f32>(-d.x,  d.y)).rgb, vec3<f32>(0.0));
  let c3 = max(textureSample(srcTex, linSampler, in.uv + vec2<f32>( d.x,  d.y)).rgb, vec3<f32>(0.0));
  return vec4<f32>((c0 + c1 + c2 + c3) * 0.25, 1.0);
}

@fragment
fn fs_bloom_blur_q_h(in: FullscreenVSOut) -> @location(0) vec4<f32> {
  let stepUv = vec2<f32>(postU.texelInfo.z * 2.0 * 1.65, 0.0);
  return vec4<f32>(evalGaussianBlur9(in.uv, stepUv), 1.0);
}

@fragment
fn fs_bloom_blur_q_v(in: FullscreenVSOut) -> @location(0) vec4<f32> {
  let stepUv = vec2<f32>(0.0, postU.texelInfo.w * 2.0 * 1.65);
  return vec4<f32>(evalGaussianBlur9(in.uv, stepUv), 1.0);
}

fn rrtAndOdtFit(v: vec3<f32>) -> vec3<f32> {
  let a = v * (v + vec3<f32>(0.0245786)) - vec3<f32>(0.000090537);
  let b = v * (0.983729 * v + vec3<f32>(0.4329510)) + vec3<f32>(0.238081);
  return a / b;
}

fn acesFilmicToneMap(colIn: vec3<f32>) -> vec3<f32> {
  // Stephen Hill fitted ACES (sRGB -> AP1 -> RRT+ODT -> sRGB, column-major matrices)
  let mIn = mat3x3<f32>(
    vec3<f32>(0.59719, 0.07600, 0.02840),
    vec3<f32>(0.35458, 0.90834, 0.13383),
    vec3<f32>(0.04823, 0.01566, 0.83777)
  );
  let mOut = mat3x3<f32>(
    vec3<f32>( 1.60475, -0.10208, -0.00327),
    vec3<f32>(-0.53108,  1.10813, -0.07276),
    vec3<f32>(-0.07367, -0.00605,  1.07602)
  );
  let v = mIn * max(colIn, vec3<f32>(0.0));
  return clamp(mOut * rrtAndOdtFit(v), vec3<f32>(0.0), vec3<f32>(1.0));
}

fn linearToSrgb(cIn: vec3<f32>) -> vec3<f32> {
  let c = clamp(cIn, vec3<f32>(0.0), vec3<f32>(1.0));
  let lo = c * 12.92;
  let hi = 1.055 * pow(max(c, vec3<f32>(1e-6)), vec3<f32>(1.0 / 2.4)) - 0.055;
  return select(hi, lo, c <= vec3<f32>(0.0031308));
}

@fragment
fn fs_hdr_composite(in: FullscreenVSOut) -> @location(0) vec4<f32> {
  let hdrCol = max(textureSample(srcTex, linSampler, in.uv).rgb, vec3<f32>(0.0));
  let bloomHalf = max(textureSample(bloomTex, linSampler, in.uv).rgb, vec3<f32>(0.0));
  let bloomWide = max(textureSample(bloomWideTex, linSampler, in.uv).rgb, vec3<f32>(0.0));

  var combined = hdrCol + (bloomHalf * 0.56 + bloomWide * 0.54) * postU.bloomCfg.z;

  // Subtle screen-space radial sun-shaft glow near sunScreenNdc (driven by HDR bloom mask)
  let shaftStrength = postU.sunInfo.z;
  if (shaftStrength > 0.002) {
    let sunUv = vec2<f32>(postU.sunInfo.x * 0.5 + 0.5, 0.5 - postU.sunInfo.y * 0.5);
    let deltaAspect = vec2<f32>((in.uv.x - sunUv.x) * max(postU.sunTint.w, 0.5), in.uv.y - sunUv.y);
    let sunDist = length(deltaAspect);
    let radialMask = exp(-sunDist * 2.8) * (1.0 - smoothstep(0.55, 1.35, sunDist));
    if (radialMask > 0.003) {
      let stepVec = (sunUv - in.uv) * 0.125;
      var shaftAcc = vec3<f32>(0.0);
      var decay: f32 = 1.0;
      var tapUv = in.uv;
      for (var i: u32 = 0u; i < 6u; i = i + 1u) {
        tapUv = tapUv + stepVec;
        let clampedUv = clamp(tapUv, vec2<f32>(0.002), vec2<f32>(0.998));
        shaftAcc = shaftAcc + max(textureSampleLevel(bloomTex, linSampler, clampedUv, 0.0).rgb, vec3<f32>(0.0)) * decay;
        decay = decay * 0.78;
      }
      let starWarm = mix(vec3<f32>(1.0, 0.94, 0.84), postU.sunTint.rgb, 0.55);
      combined = combined + shaftAcc * starWarm * (radialMask * shaftStrength * 0.042);
    }
  }

  // Subtle atmospheric corner vignette
  let vDelta = (in.uv - vec2<f32>(0.5)) * vec2<f32>(1.12, 1.0);
  let vignette = 1.0 - smoothstep(0.46, 1.04, length(vDelta)) * 0.16;
  combined = combined * (postU.bloomCfg.w * vignette);

  let mapped = acesFilmicToneMap(combined);
  let finalRgb = select(mapped, linearToSrgb(mapped), postU.sunInfo.w > 0.5);
  return vec4<f32>(finalRgb, 1.0);
}
