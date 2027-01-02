// Zook Astro — Exact `#storm-meadow` Noise, 3D Gust, Air Flow & Cloud Breaks (WGSL)
//
// Direct 1:1 WGSL port of `WilliamLiu-1997/Gaussian-Splat-Lite` (Apache-2.0):
//   - `storm-meadow/noiseMap.js` (`cellsPer`)
//   - `storm-meadow/gusts.js` (`sample`)
//   - `storm-meadow/air.js` (`gust`, `squall`, `flow`)
//   - `storm-meadow/wind.js` (`grassMotion`)
//   - `storm-meadow/light.js` (`breaks`)
//
// Bound on `@group(1)` across 3DGS grass, dust, trees, shrubs, and `terrainWater.wgsl`.
// Kept strictly separate from binding-free `terrainWindField.wgsl`.

@group(1) @binding(0) var stormNoiseTex: texture_2d<f32>;
@group(1) @binding(1) var stormGustsTex: texture_3d<f32>;
@group(1) @binding(2) var stormWavesTex: texture_2d<f32>;
@group(1) @binding(3) var stormSlopesTex: texture_2d<f32>;
@group(1) @binding(4) var stormCloudTex: texture_2d<f32>;
@group(1) @binding(5) var stormSampler: sampler;

const SM_GUST_SPAN: f32 = 480.0;
const SM_GUST_STEP: f32 = 0.4;
const SM_GUST_FRAMES: f32 = 13.0;
const SM_SQUALL_LIFE: f32 = 12.0;

fn smCellsPer(lengthM: f32) -> f32 {
  return 1.0 / (32.0 * max(lengthM, 0.001));
}

fn smField(p: vec2<f32>) -> vec4<f32> {
  return textureSampleLevel(stormNoiseTex, stormSampler, p, 0.0);
}

fn smGustSample(p: vec2<f32>, timeSec: f32) -> f32 {
  let uv = vec3<f32>(p / SM_GUST_SPAN, (timeSec / SM_GUST_STEP + 0.5) / SM_GUST_FRAMES);
  return textureSampleLevel(stormGustsTex, stormSampler, uv, 0.0).r;
}

// Smaller eddies run through each gust front at a different speed (`air.js` `gust`).
fn smGust(xz: vec2<f32>, timeSec: f32, wDir: vec2<f32>, wSide: vec2<f32>, speed: f32) -> f32 {
  let along = dot(xz, wDir) - timeSec * speed;
  let across = dot(xz, wSide);
  let eddy = smField(vec2<f32>((along + timeSec * (speed * 0.20)) * smCellsPer(3.2), across * smCellsPer(4.8)));
  let front = along + (eddy.b - 0.5) * 3.7 + across * 0.16;
  let broad = smGustSample(vec2<f32>(front, across), timeSec);
  let small = smField(vec2<f32>(front * smCellsPer(4.7), across * smCellsPer(5.7)) + vec2<f32>(0.41)).g;
  return smoothstep(0.34, 0.74, broad * 0.54 + small * 0.34 + eddy.a * 0.12);
}

// Last four hand-sent manual `Space` gust fronts (`air.js` `squall`).
fn smSquall(along: f32, across: f32, timeSec: f32, sent: vec4<f32>) -> f32 {
  let patchV = smField(vec2<f32>(across * smCellsPer(8.0), (along - timeSec * 3.0) * smCellsPer(19.0)));
  let edge = along - patchV.b * 7.0 + 22.0;
  var sum: f32 = 0.0;
  for (var k: u32 = 0u; k < 4u; k = k + 1u) {
    let startT = select(select(select(sent.x, sent.y, k == 1u), sent.z, k == 2u), sent.w, k == 3u);
    let age = timeSec - startT;
    if (age > 0.0 && age < SM_SQUALL_LIFE) {
      let behind = age * 19.0 - edge;
      sum = sum
        + smoothstep(0.0, 0.22, age)
        * (1.0 - smoothstep(8.0, SM_SQUALL_LIFE, age))
        * smoothstep(-4.0, 2.0, behind)
        * exp(-max(0.0, behind) / 21.0);
    }
  }
  return min(1.25, sum * (patchV.r * 0.77 + 0.58));
}

struct SmFlow {
  along: f32,
  across: f32,
  wind: f32,
  blow: f32,
};

// Shared world-space wind front sampled by grass roots, dust wisps, and crowns (`air.js` `flow`).
fn smFlow(
  xz: vec2<f32>, timeSec: f32, gale: f32, sent: vec4<f32>,
  wDir: vec2<f32>, wSide: vec2<f32>, speed: f32
) -> SmFlow {
  let drift = speed * 0.78;
  let dist = dot(xz, wDir);
  let along = dist - timeSec * drift;
  let across = dot(xz, wSide);
  var pulse: f32 = 0.0;
  if (timeSec - sent.x < SM_SQUALL_LIFE) {
    pulse = smSquall(dist, across, timeSec, sent);
  }
  let wind = min(1.6, (smGust(xz, timeSec, wDir, wSide, speed) * 1.05 + 0.16 + pulse) * gale);
  let patchR = smField(vec2<f32>((along + across * 0.18) * smCellsPer(10.0), across * smCellsPer(5.4))).r;
  let surge = max(smoothstep(0.22, 1.0, patchR * 0.64 + wind * 0.36), smoothstep(0.0, 0.8, pulse));
  let blow = wind * (surge * 0.92 + 0.28);
  return SmFlow(along, across, wind, blow);
}

// 3-tap spring-overshoot gust response (`wind.js` `grassMotion`).
fn smGrassLean(
  root: vec2<f32>, timeSec: f32, gale: f32, sent: vec4<f32>,
  wDir: vec2<f32>, wSide: vec2<f32>, speed: f32
) -> f32 {
  if (abs(gale) <= 1e-4) { return 0.0; }
  let l0 = smFlow(root, timeSec, gale, sent, wDir, wSide, speed).blow;
  let l1 = smFlow(root, timeSec - 0.26, gale, sent, wDir, wSide, speed).blow;
  let l2 = smFlow(root, timeSec - 0.68, gale, sent, wDir, wSide, speed).blow;
  return l0 * 0.73 + l1 * 0.37 - l2 * 0.10;
}

// Drifting breaks in the clouds (`light.js` `breaks`), smoothly fading to 1.0 on clear worlds.
fn smCloudBreaks(xz: vec2<f32>, timeSec: f32, wDir: vec2<f32>, cloudCov: f32, windStr: f32) -> f32 {
  if (cloudCov <= 0.02) { return 1.0; }
  let p = xz - wDir * (timeSec * (0.35 + pow(max(windStr, 0.0), 0.65) * 3.2));
  let wide = smField(p * smCellsPer(70.0)).r;
  let fine = smField(p * smCellsPer(24.0) + vec2<f32>(0.37)).g;
  let brk = smoothstep(0.47, 0.64, wide * 0.7 + fine * 0.3);
  let shaded = brk * 0.36 + 0.64;
  return mix(1.0, shaded, smoothstep(0.02, 0.35, cloudCov));
}
