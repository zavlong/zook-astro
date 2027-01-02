// Zook Astro — Procedural 3DGS Crisp Understory Shrubs, Ferns & Scrub (WGSL)
//
// Portions adapted from Gaussian-Splat-Lite (`wind-maple/model.js`, `sunlight.js`, `storm-meadow`, Apache-2.0):
// 4-way GPU Z-slice parallelization, branching dark woody twig skeletons, tightly proportioned folded leaf,
// frond, needle & blossom clusters, and two-sided glossy + backlit translucent leaf shading in linear HDR.
//
// Concatenated after `samplePlanet.wgsl` + `planetCellNoise.wgsl`. Uses `canopyEmitBGL`.

struct TerrainUniforms {
  viewProj: mat4x4<f32>, planet: PlanetParams, anchorDir: vec4<f32>, east: vec4<f32>, north: vec4<f32>,
  cameraMeta: vec4<f32>, sunDir: vec4<f32>, flags: vec4<f32>, oceanDeep: vec4<f32>, oceanShallow: vec4<f32>,
  landLow: vec4<f32>, landHigh: vec4<f32>, flora: vec4<f32>, ice: vec4<f32>, atmo: vec4<f32>,
  starColor: vec4<f32>, skyHorizon: vec4<f32>, extra: vec4<f32>, anchorCell: vec4<i32>, anchorFrac: vec4<f32>,
  tileRelCam: vec4<f32>, colonyMeta: vec4<f32>, colonyColor: vec4<f32>, colonyStyle: vec4<f32>,
  auroraLight: vec4<f32>, auroraDir: vec4<f32>,
};
struct ShrubInstance { posAndHeight: vec4<f32>, scaleYawTintAlive: vec4<f32>, };
struct SplatAttr { scaleAlpha: vec4<f32>, quatColor: vec4<u32>, };
struct SplatEmitUniforms {
  counts: vec4<u32>, treeCfg: vec4<u32>, env: vec4<f32>, camMeta: vec4<f32>, windMeta: vec4<f32>,
  gustTimes: vec4<f32>, cloudColor: vec4<f32>, wake0: vec4<f32>, wake1: vec4<f32>, wake2: vec4<f32>,
  extraCounts: vec4<u32>, shadowOriginSpan: vec4<f32>, cityMaskOriginSpan: vec4<f32>,
};

const SH_VARIANT_COUNT: u32 = 6u;
const SH_MAX_PER_VAR: u32 = 4096u;

@group(0) @binding(0) var<uniform> u: TerrainUniforms;
@group(0) @binding(1) var<uniform> se: SplatEmitUniforms;
@group(0) @binding(2) var<storage, read> shrubInstances: array<ShrubInstance>;
@group(0) @binding(3) var<storage, read> shrubIndirectArgs: array<u32>;
@group(0) @binding(4) var<storage, read_write> splatPosShape: array<vec4<f32>>;
@group(0) @binding(5) var<storage, read_write> splatAttrs: array<SplatAttr>;
@group(0) @binding(6) var<storage, read_write> emittedCount: atomic<u32>;
@group(0) @binding(7) var canopyShadowTex: texture_2d<f32>;
@group(0) @binding(8) var canopyShadowSampler: sampler;
@group(0) @binding(11) var cityMaskTex: texture_2d<f32>;

fn shOnCityRoadOrPlaza(eastM: f32, northM: f32) -> bool {
  if (se.cityMaskOriginSpan.w < 0.5) { return false; }
  let uv = (vec2<f32>(eastM, northM) - se.cityMaskOriginSpan.xy) / max(se.cityMaskOriginSpan.z, 1.0) + 0.5;
  if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) { return false; }
  let cm = textureSampleLevel(cityMaskTex, canopyShadowSampler, uv, 0.0);
  return cm.r > 0.10 || cm.g > 0.25;
}

struct ShSplatSample {
  uPos: vec3<f32>,
  axisDir: vec3<f32>,
  absScaleM: vec3<f32>, // Direct botanical meter scale matched to grass & tree leaf fans
  kind: u32,            // 0 = leaf/needle/pinna, 1 = 4-9mm woody twig, 2 = blossom/spore/plume/frost
  radialAO: f32,
  dihedralRad: f32,
};

fn shHash1(n: u32) -> f32 {
  var x = ((n >> 16u) ^ n) * 0x45d9f3bu;
  x = ((x >> 16u) ^ x) * 0x45d9f3bu;
  return f32(((x >> 16u) ^ x) & 0x00ffffffu) / 16777216.0;
}
fn shHash3(seed: u32) -> vec3<f32> {
  return vec3<f32>(shHash1(seed * 747796405u + 2891336453u), shHash1(seed * 277803737u + 1442695041u), shHash1(seed * 374761393u + 668265263u));
}
fn shRotY(p: vec3<f32>, cy: f32, sy: f32) -> vec3<f32> { return vec3<f32>(p.x * cy - p.z * sy, p.y, p.x * sy + p.z * cy); }

fn shQuatFromBasis(c0: vec3<f32>, c1: vec3<f32>, c2: vec3<f32>) -> vec4<f32> {
  let tr = c0.x + c1.y + c2.z; var q: vec4<f32>;
  if (tr > 0.0) { let s = sqrt(max(1e-8, tr + 1.0)) * 2.0; q = vec4<f32>((c1.z - c2.y) / s, (c2.x - c0.z) / s, (c0.y - c1.x) / s, 0.25 * s); }
  else if (c0.x > c1.y && c0.x > c2.z) { let s = sqrt(max(1e-8, 1.0 + c0.x - c1.y - c2.z)) * 2.0; q = vec4<f32>(0.25 * s, (c1.x + c0.y) / s, (c2.x + c0.z) / s, (c1.z - c2.y) / s); }
  else if (c1.y > c2.z) { let s = sqrt(max(1e-8, 1.0 + c1.y - c0.x - c2.z)) * 2.0; q = vec4<f32>((c1.x + c0.y) / s, 0.25 * s, (c2.y + c1.z) / s, (c2.x - c0.z) / s); }
  else { let s = sqrt(max(1e-8, 1.0 + c2.z - c0.x - c1.y)) * 2.0; q = vec4<f32>((c2.x + c0.z) / s, (c2.y + c1.z) / s, 0.25 * s, (c0.y - c1.x) / s); }
  return normalize(q);
}
fn shQuatAxisAngle(axis: vec3<f32>, angle: f32) -> vec4<f32> { let ha = angle * 0.5; return vec4<f32>(axis * sin(ha), cos(ha)); }
fn shQuatMul(a: vec4<f32>, b: vec4<f32>) -> vec4<f32> {
  return vec4<f32>(
    a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y, a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x,
    a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w, a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z
  );
}
fn shQuatAxisZ(q: vec4<f32>) -> vec3<f32> {
  return normalize(vec3<f32>(2.0 * (q.x * q.z + q.w * q.y), 2.0 * (q.y * q.z - q.w * q.x), 1.0 - 2.0 * (q.x * q.x + q.y * q.y)));
}

fn shSampleCanopyShadow(eastM: f32, northM: f32, heightAboveGroundM: f32) -> f32 {
  let h = max(0.0, heightAboveGroundM);
  let sunSlope = vec2<f32>(u.sunDir.x, -u.sunDir.z) * se.shadowOriginSpan.w;
  let shearedEN = vec2<f32>(eastM, northM) - sunSlope * clamp(h, 0.0, 26.0);
  let suv = (shearedEN - se.shadowOriginSpan.xy) / max(se.shadowOriginSpan.z, 1.0) + 0.5;
  let inEdge = smoothstep(0.01, 0.07, suv.x) * smoothstep(0.01, 0.07, suv.y)
             * (1.0 - smoothstep(0.93, 0.99, suv.x)) * (1.0 - smoothstep(0.93, 0.99, suv.y));
  let sh = textureSampleLevel(canopyShadowTex, canopyShadowSampler, clamp(suv, vec2<f32>(0.01), vec2<f32>(0.99)), 0.0);
  var bandVal: f32 = 1.0;
  if (h < 3.0) { bandVal = mix(sh.r, sh.g, h / 3.0); }
  else if (h < 8.0) { bandVal = mix(sh.g, sh.b, (h - 3.0) / 5.0); }
  else if (h < 15.0) { bandVal = mix(sh.b, sh.a, (h - 8.0) / 7.0); }
  else if (h < 22.0) { bandVal = mix(sh.a, 1.0, (h - 15.0) / 7.0); }
  return mix(1.0, clamp(bandVal, 0.0, 1.0), inEdge);
}

fn shEvalGustWave(posEN: vec2<f32>, timeSec: f32) -> f32 {
  let wDir = wfResolveWindDir(vec2<f32>(u.ice.w, u.atmo.w), u.planet.planetSeed);
  let alongCam = dot(posEN - vec2<f32>(-u.tileRelCam.x, u.tileRelCam.z), wDir);
  var imp: f32 = 0.0; let gt = se.gustTimes;
  for (var k: u32 = 0u; k < 4u; k = k + 1u) {
    let dt = timeSec - select(select(select(gt.x, gt.y, k == 1u), gt.z, k == 2u), gt.w, k == 3u);
    if (dt > 0.0 && dt < 12.0) {
      let dFront = alongCam - (dt * 19.0 - 28.0);
      imp = imp + exp(-dFront * dFront * 0.0065) * exp(-dt * 0.22) * 1.40;
    }
  }
  return imp;
}

fn shSampleVariant(varId: u32, i: u32, total: u32, h: vec3<f32>, grpH: vec3<f32>, shrubDim: f32) -> ShSplatSample {
  var s: ShSplatSample;
  s.kind = 0u;
  s.dihedralRad = (h.y - 0.5) * 0.56;
  let leafBase = clamp(shrubDim * 0.024, 0.024, 0.058);

  if (varId == 0u) {
    // Variant 0: Crisp pinnate tropical fern rosette (12 arched rachis spines + paired folded pinnae)
    let fIdx = i % 12u; let pIdx = i / 12u;
    let side = select(-1.0, 1.0, (pIdx % 2u) == 0u);
    let a = (f32(fIdx) / 12.0) * 6.2831853 + f32(fIdx % 2u) * 0.14;
    let tierH = select(0.56, 0.86, (fIdx % 2u) == 0u);
    let reach = select(0.62, 0.48, (fIdx % 2u) == 0u);
    let rSegs = select(4u, 2u, total < 96u);
    if (pIdx < rSegs) {
      let tr = (f32(pIdx) + 0.5) / f32(rSegs);
      s.uPos = vec3<f32>(cos(a) * tr * reach, sin(tr * 2.15) * tierH * 0.72 + (1.0 - tr) * 0.04, sin(a) * tr * reach);
      s.axisDir = normalize(vec3<f32>(cos(a), cos(tr * 2.15) * 0.65, sin(a)));
      s.absScaleM = vec3<f32>(shrubDim * select(0.125, 0.24, rSegs == 2u), mix(0.0085, 0.0042, tr), mix(0.0075, 0.0038, tr));
      s.kind = 1u; s.radialAO = 0.24 + tr * 0.56; s.dihedralRad = 0.0;
      return s;
    }
    let pinnaPairs = max(2.0, (f32(total) / 12.0 - f32(rSegs)) * 0.5);
    let t = clamp((f32((pIdx - rSegs) / 2u) + 0.5) / pinnaPairs + (h.y - 0.5) * 0.025, 0.05, 0.99);
    let r = t * reach; let y = sin(t * 2.15) * tierH * 0.72 + (1.0 - t) * 0.04;
    let fDir = vec3<f32>(cos(a), cos(t * 2.15) * 0.65, sin(a));
    let fLat = vec3<f32>(-sin(a), 0.0, cos(a));
    let pinnaL = leafBase * (0.62 + 0.96 * sin(t * 3.14159)) * (0.86 + h.z * 0.28);
    let leafDir = normalize(fLat * side * 0.85 + fDir * 0.44 + vec3<f32>(0.0, -0.20 - t * 0.24, 0.0));
    s.uPos = vec3<f32>(cos(a) * r, y, sin(a) * r) + leafDir * (pinnaL * 0.50 / max(shrubDim, 0.5));
    s.axisDir = leafDir;
    s.absScaleM = vec3<f32>(pinnaL, pinnaL * 0.28, 0.0042);
    s.radialAO = clamp(0.24 + t * 0.74 + y * 0.22, 0.20, 1.16);
    s.dihedralRad = side * 0.26 + (h.y - 0.5) * 0.20;
    return s;
  }

  if (varId == 1u || varId == 2u) {
    // Variant 1: Broadleaf forest bush; Variant 2: Flowering / alien bioluminescent spore shrub
    // Curved dark-wood primary stems + secondary forks (4-9 mm) with tightly hugging 3-leaf spray clusters
    let stemN = select(6u, 7u, varId == 2u);
    let segsPerStem = select(6u, 3u, total < 96u);
    let stemSplats = stemN * segsPerStem;
    if (i < stemSplats) {
      let si = i / segsPerStem; let seg = i % segsPerStem;
      let a = (f32(si) / f32(stemN)) * 6.2831853 + select(0.0, 0.25, varId == 2u);
      let mainSegs = select(4u, 2u, segsPerStem == 3u);
      if (seg < mainSegs) {
        let t = (f32(seg) + 0.5) / f32(mainSegs);
        let bend = sin(t * 2.4) * 0.05;
        s.uPos = vec3<f32>(cos(a + bend) * t * 0.34, t * 0.52, sin(a + bend) * t * 0.34);
        s.axisDir = normalize(vec3<f32>(cos(a) * 0.54, 0.84, sin(a) * 0.54));
        s.absScaleM = vec3<f32>(shrubDim * select(0.105, 0.19, mainSegs == 2u), mix(0.009, 0.0048, t), mix(0.009, 0.0048, t));
        s.radialAO = 0.22 + t * 0.52;
      } else {
        let fa = a + select(-0.56, 0.56, seg == mainSegs);
        s.uPos = vec3<f32>(cos(a) * 0.27 + cos(fa) * 0.11, 0.44 + 0.12, sin(a) * 0.27 + sin(fa) * 0.11);
        s.axisDir = normalize(vec3<f32>(cos(fa) * 0.66, 0.75, sin(fa) * 0.66));
        s.absScaleM = vec3<f32>(shrubDim * 0.088, 0.0048, 0.0048);
        s.radialAO = 0.48 + 0.24 * f32(seg - mainSegs);
      }
      s.kind = 1u; s.dihedralRad = 0.0;
      return s;
    }
    let li = i - stemSplats;
    let grp3 = li / 3u;
    let leafInTri = li % 3u;
    let forkSlot = grp3 % (stemN * 2u);
    let bIdx = forkSlot / 2u;
    let forkSgn = select(-1.0, 1.0, (forkSlot % 2u) == 0u);
    let ba = (f32(bIdx) / f32(stemN)) * 6.2831853 + select(0.0, 0.25, varId == 2u);
    let fa = ba + forkSgn * 0.56;
    // Tightly anchor leaf cluster right onto real secondary fork tips (zero floating confetti!)
    let hub = vec3<f32>(cos(ba) * 0.29 + cos(fa) * 0.12, 0.50 + f32(bIdx % 2u) * 0.07, sin(ba) * 0.29 + sin(fa) * 0.12);
    let phi = grpH.x * 6.2831853;
    let el = (grpH.y - 0.38) * 1.10;
    let isInner = (grp3 % 4u) == 0u;
    let rad = select(0.05 + 0.17 * sqrt(grpH.z), 0.03 + 0.10 * grpH.z, isInner);
    let clBase = hub + vec3<f32>(cos(phi) * cos(el), sin(el) * 0.80, sin(phi) * cos(el)) * rad;
    let triOff = f32(leafInTri) - 1.0;
    let leafAng = phi + triOff * 0.72 + (h.x - 0.5) * 0.18;
    let leafDir = normalize(vec3<f32>(cos(leafAng), 0.28 + (grpH.y - 0.45) * 0.45, sin(leafAng)));
    s.uPos = vec3<f32>(clBase.x, max(0.08, clBase.y), clBase.z) + leafDir * 0.018;
    s.axisDir = leafDir;
    let dC = clamp(length(s.uPos - vec3<f32>(0.0, 0.38, 0.0)) / 0.52, 0.0, 1.0);
    s.radialAO = select(clamp(0.42 + dC * 0.56 + s.uPos.y * 0.20, 0.38, 1.16), mix(0.16, 0.36, dC), isInner);
    s.dihedralRad = triOff * 0.28 + (h.y - 0.5) * 0.24;
    if (varId == 2u && !isInner && dC > 0.58 && (grp3 % 5u) == 0u) {
      let bl = clamp(shrubDim * 0.013, 0.014, 0.028) * (0.85 + h.z * 0.30);
      s.kind = 2u; s.absScaleM = vec3<f32>(bl, bl * 0.88, bl * 0.44);
    } else {
      let lfL = leafBase * (0.78 + h.z * 0.44) * select(1.0, 1.24, isInner);
      s.absScaleM = vec3<f32>(lfL, lfL * (0.42 + h.y * 0.14), 0.0044);
    }
    return s;
  }

  if (varId == 3u) {
    // Variant 3: Frost-dusted cryo-juniper — crooked prostrate woody stems + tightly layered fan needle sprays
    if (i < 24u) {
      let si = i / 4u; let seg = i % 4u;
      let a = (f32(si) / 6.0) * 6.2831853 + 0.35; let t = (f32(seg) + 0.5) / 4.0;
      s.uPos = vec3<f32>(cos(a) * t * 0.46, 0.05 + t * 0.24, sin(a) * t * 0.46);
      s.axisDir = normalize(vec3<f32>(cos(a) * 0.85, 0.38, sin(a) * 0.85));
      s.absScaleM = vec3<f32>(shrubDim * 0.11, mix(0.009, 0.0046, t), mix(0.009, 0.0046, t));
      s.kind = 1u; s.radialAO = 0.24 + t * 0.52; s.dihedralRad = 0.0;
      return s;
    }
    let si = (i / 3u) % 6u;
    let aBase = (f32(si) / 6.0) * 6.2831853 + 0.35;
    let a = aBase + (grpH.x - 0.5) * 0.82;
    let r = (0.14 + sqrt(grpH.z) * 0.38);
    let hDome = (1.0 - (r / 0.56) * (r / 0.56)) * 0.50;
    let y = max(0.06, 0.08 + hDome * (0.35 + grpH.y * 0.70));
    let nOff = f32(i % 3u) - 1.0;
    s.uPos = vec3<f32>(cos(a) * r, y, sin(a) * r);
    s.axisDir = normalize(vec3<f32>(cos(a + nOff * 0.34) * 0.85, 0.24 + h.y * 0.34, sin(a + nOff * 0.34) * 0.85));
    s.radialAO = clamp(0.20 + (r / 0.52) * 0.48 + y * 0.70, 0.18, 1.18);
    s.dihedralRad = nOff * 0.24;
    let nLen = clamp(shrubDim * 0.024, 0.026, 0.054) * (0.84 + h.z * 0.32);
    if (y > 0.29 && h.y > 0.66) { s.kind = 2u; s.absScaleM = vec3<f32>(nLen * 0.84, 0.011, 0.005); }
    else { s.absScaleM = vec3<f32>(nLen, 0.012, 0.0044); }
    return s;
  }

  if (varId == 4u) {
    // Variant 4: Crisp fountain-arcing savanna grass clumps + sunlit seed plumes
    let bladeId = i / 4u; let seg = i % 4u;
    let hb = shHash3(bladeId * 1619u + 77u);
    let a = hb.x * 6.2831853;
    let archR = 0.22 + hb.y * 0.40; let archH = 0.60 + hb.z * 0.42;
    let t = (f32(seg) + 0.55) / 4.0;
    s.uPos = vec3<f32>(cos(a) * t * archR, max(0.03, sin(t * 2.12) * archH), sin(a) * t * archR);
    s.axisDir = normalize(vec3<f32>(cos(a) * archR, cos(t * 2.12) * 2.12 * archH, sin(a) * archR));
    s.radialAO = clamp(0.20 + t * 0.90, 0.18, 1.18);
    s.dihedralRad = (hb.y - 0.5) * 0.40;
    if (seg == 3u && hb.z > 0.54) { s.kind = 2u; s.absScaleM = vec3<f32>(0.038, 0.012, 0.010); }
    else { s.absScaleM = vec3<f32>(clamp(shrubDim * 0.068, 0.065, 0.115), mix(0.009, 0.004, t), 0.0036); }
    return s;
  }

  // Variant 5: Gnarled silvery arid sagebrush — 6 twisted woody stems + tight aromatic micro-leaf rosettes
  if (i < 30u) {
    let si = i / 5u; let seg = i % 5u;
    let a = (f32(si) / 6.0) * 6.2831853; let t = (f32(seg) + 0.5) / 5.0;
    let twist = sin(t * 5.0 + f32(si)) * 0.07;
    s.uPos = vec3<f32>(cos(a + twist) * t * 0.40, t * (0.44 + f32(si % 2u) * 0.09), sin(a + twist) * t * 0.40);
    s.axisDir = normalize(vec3<f32>(cos(a) * 0.65, 0.76, sin(a) * 0.65));
    s.absScaleM = vec3<f32>(shrubDim * 0.095, mix(0.009, 0.0046, t), mix(0.009, 0.0046, t));
    s.kind = 1u; s.radialAO = 0.28 + t * 0.52; s.dihedralRad = 0.0;
    return s;
  }
  let crownIdx = (i / 3u) % 7u;
  let aC = (f32(crownIdx) / 6.0) * 6.2831853;
  let center = select(vec3<f32>(cos(aC) * 0.36, 0.48 + f32(crownIdx % 2u) * 0.08, sin(aC) * 0.36), vec3<f32>(0.0, 0.58, 0.0), crownIdx == 6u);
  let jA = grpH.x * 6.2831853; let jR = 0.13 * sqrt(grpH.z);
  let triOff = f32(i % 3u) - 1.0;
  let leafDir = normalize(vec3<f32>(cos(jA + triOff * 0.55), 0.44 + (grpH.y - 0.5) * 0.38, sin(jA + triOff * 0.55)));
  s.uPos = center + vec3<f32>(cos(jA) * jR, (grpH.y - 0.45) * 0.14, sin(jA) * jR) + leafDir * 0.014;
  s.axisDir = leafDir;
  let sageL = clamp(shrubDim * 0.022, 0.024, 0.048) * (0.82 + h.z * 0.36);
  s.absScaleM = vec3<f32>(sageL, sageL * 0.42, 0.0044);
  s.radialAO = clamp(0.30 + s.uPos.y * 0.78, 0.24, 1.18);
  s.dihedralRad = triOff * 0.26;
  return s;
}

@compute @workgroup_size(64, 1, 1)
fn cs_emit_shrub_splats(@builtin(global_invocation_id) gid: vec3<u32>) {
  let shrubIdx = gid.x; let varId = gid.y; let sliceIdx = gid.z;
  let slices = 4u;
  if (sliceIdx >= slices || varId >= SH_VARIANT_COUNT || shrubIdx >= SH_MAX_PER_VAR || se.camMeta.x < 0.5 || se.camMeta.z > 0.5 || se.camMeta.w > 0.5) { return; }
  let lod0Count = min(shrubIndirectArgs[varId * 5u + 1u], SH_MAX_PER_VAR);
  if (shrubIdx >= lod0Count) { return; }

  let inst = shrubInstances[varId * SH_MAX_PER_VAR + shrubIdx];
  if (inst.scaleYawTintAlive.w < 0.5) { return; }

  let shrubH = inst.posAndHeight.w; let shrubW = shrubH * inst.scaleYawTintAlive.x;
  let anchorPos = vec3<f32>(inst.posAndHeight.x, inst.posAndHeight.y, -inst.posAndHeight.z);
  let baseRel = anchorPos + u.tileRelCam.xyz;
  let camDist = length(baseRel);
  let lodScale = max(0.35, se.env.w);
  let maxDist = min(340.0, 340.0 * max(0.55, lodScale));
  let sSeed = shHash1((bitcast<u32>(i32(floor(inst.posAndHeight.x))) * 73856093u) ^ (bitcast<u32>(i32(floor(inst.posAndHeight.z))) * 19349663u) ^ u.planet.planetSeed);
  let dE = inst.posAndHeight.x - u.landLow.w; let dN = inst.posAndHeight.z - u.landHigh.w;
  let dScatter = length(vec2<f32>(dE, dN)); let rimAng = atan2(dN, dE);
  let rimWarp = 0.88 + 0.08 * sin(rimAng * 3.0 + 0.7) * cos(rimAng * 2.0 - 1.1) + 0.05 * sin(rimAng * 5.0 + 2.3);
  let effR = maxDist * rimWarp;
  let dStart = effR * (0.38 + sSeed * 0.34); let dEnd = min(maxDist, dStart + effR * 0.26);
  let rimDissolve = 1.0 - smoothstep(dStart, dEnd, dScatter);
  let altDissolve = 1.0 - smoothstep(350.0 + sSeed * 200.0, 950.0 + sSeed * 250.0, max(0.0, u.cameraMeta.x));
  let shrubFade = rimDissolve * altDissolve;
  if (camDist >= maxDist || shrubFade <= 0.01) { return; }

  if (camDist > 14.0) {
    let clip = u.viewProj * vec4<f32>(baseRel + vec3<f32>(0.0, shrubH * 0.45, 0.0), 1.0);
    if (clip.w <= 0.25) { return; }
    let ndc = clip.xy / clip.w;
    if (abs(ndc.x) > 1.38 || abs(ndc.y) > 1.38) { return; }
  }

  let capLimit = select(se.counts.x, min(se.counts.x, se.counts.y), se.counts.y > 0u);
  if (capLimit == 0u || atomicLoad(&emittedCount) >= capLimit) { return; }

  let dNorm = max(1.0, camDist / (16.0 * lodScale));
  let nearMax = clamp(192u + (se.counts.x / 32000u), 192u, 456u);
  let splatCount = clamp(u32(f32(nearMax) / pow(dNorm, 1.45) + 0.5), 18u, nearMax);

  let sliceSize = (splatCount + slices - 1u) / slices;
  let iStart = sliceIdx * sliceSize;
  let iEnd = min(splatCount, iStart + sliceSize);
  if (iStart >= iEnd) { return; }
  let need = iEnd - iStart;
  let baseSlot = atomicAdd(&emittedCount, need);
  if (baseSlot >= capLimit) { return; }
  let writeCount = min(need, capLimit - baseSlot);

  let yaw = inst.scaleYawTintAlive.y; let cy = cos(yaw); let sy = sin(yaw); let tint = inst.scaleYawTintAlive.z;
  let timeSec = se.env.y; let windStr = clamp(se.windMeta.x, 0.0, 1.8);
  let gustImp = shEvalGustWave(vec2<f32>(inst.posAndHeight.x, inst.posAndHeight.z), timeSec);
  let wDirSh = wfResolveWindDir(vec2<f32>(u.ice.w, u.atmo.w), u.planet.planetSeed);
  let swayPh = tint * 12.56637;
  let swayAmp = clamp(u.cameraMeta.y, 0.0, 1.0) * (windStr * 0.072 + gustImp * 0.092);
  let gustOsc = 0.35 + 0.65 * sin(timeSec * (1.9 + windStr * 0.9) + swayPh) + 0.32 * cos(timeSec * 3.4 + swayPh * 1.3);
  let gustX = wDirSh.x * gustOsc - wDirSh.y * cos(timeSec * (1.5 + windStr * 0.7) + swayPh * 0.9) * 0.35;
  let gustZ = -wDirSh.y * gustOsc - wDirSh.x * cos(timeSec * (1.5 + windStr * 0.7) + swayPh * 0.9) * 0.35;

  var wakeBend = vec3<f32>(0.0);
  for (var wi: u32 = 0u; wi < 3u; wi = wi + 1u) {
    let wk = select(select(se.wake0, se.wake1, wi == 1u), se.wake2, wi == 2u);
    if (wk.w > 0.01) {
      let dW = anchorPos - wk.xyz; let dH = vec3<f32>(dW.x, 0.0, dW.z); let rW = length(dH);
      if (rW > 0.02 && rW < 3.8 && abs(dW.y) < 3.2) { wakeBend = wakeBend + (dH / rW) * (pow(1.0 - rW / 3.8, 1.7) * wk.w * 0.85); }
    }
  }

  let f = clamp(u.flora.rgb, vec3<f32>(0.02), vec3<f32>(0.90));
  var baseLeaf = f;
  if (varId == 0u) { baseLeaf = f * vec3<f32>(0.88, 1.06, 0.86); }
  else if (varId == 1u) { baseLeaf = f * vec3<f32>(0.92, 1.02, 0.92); }
  else if (varId == 2u) { baseLeaf = f * vec3<f32>(0.96, 0.98, 0.96); }
  else if (varId == 3u) { baseLeaf = f * vec3<f32>(0.76, 0.86, 0.94); }
  else if (varId == 4u) { baseLeaf = mix(f * vec3<f32>(1.06, 0.98, 0.72), u.landLow.rgb * vec3<f32>(0.96, 0.90, 0.62), 0.40); }
  else { baseLeaf = mix(f * 0.76, u.landLow.rgb * 0.82, 0.46); }
  baseLeaf = clamp(pow(max(baseLeaf, vec3<f32>(0.001)), vec3<f32>(1.30)), vec3<f32>(0.01), vec3<f32>(0.90));
  let stemBark = max(u.landLow.rgb * 0.40 * vec3<f32>(0.88, 0.78, 0.68), vec3<f32>(0.025));

  let L = normalize(u.sunDir.xyz);
  let dayFactor = smoothstep(-0.14, 0.28, L.y);
  let sunVis = smoothstep(-0.06, 0.14, L.y);
  let atmo = clamp(u.cameraMeta.y, 0.0, 1.0);
  let starTint = mix(vec3<f32>(1.0), u.starColor.rgb, 0.34);
  let skyAmbient = mix(vec3<f32>(0.026, 0.038, 0.060), mix(u.skyHorizon.rgb, u.atmo.rgb, 0.38), dayFactor * atmo);
  let groundBounce = u.landLow.rgb * (0.04 + 0.26 * dayFactor);
  let pressureBar = max(0.0, u.cameraMeta.z);
  let fogDensity = smoothstep(0.005, 0.12, pressureBar) * clamp(atmo * 0.92 + clamp(log2(1.0 + pressureBar) * 0.22, 0.0, 0.55), 0.0, 0.98);
  let expFogT = clamp((1.0 - exp(-camDist * (2.5 / max(u.extra.x, 1200.0)))) * fogDensity, 0.0, 0.96);
  let atmoFogColor = mix(vec3<f32>(0.016, 0.026, 0.058), u.skyHorizon.rgb * 1.12, dayFactor) * (0.30 + 0.70 * dayFactor) + u.auroraLight.rgb * (0.14 * (1.0 - dayFactor));
  let aurDir = u.auroraDir.xyz;
  let aurRimCol = mix(u.auroraLight.rgb, u.auroraLight.rgb * vec3<f32>(1.18, 0.88, 1.38), u.auroraDir.w);
  let farFade = shrubFade * shrubFade;
  let fNorm = clamp(u.flora.rgb / max(dot(u.flora.rgb, vec3<f32>(0.3, 0.6, 0.1)), 0.08), vec3<f32>(0.55), vec3<f32>(1.45));
  let transShift = mix(vec3<f32>(1.0), fNorm, 0.55) * vec3<f32>(1.14, 1.08, 0.96);
  let nightBio = 1.0 - smoothstep(-0.08, 0.20, L.y);

  let aaFloor = camDist * max(max(se.windMeta.y, 0.0005) * 0.22, 0.00016);
  let sizeMul = 0.78 * mix(1.0, clamp(se.env.z, 0.65, 1.60), 0.45);
  let distScale = clamp(0.88 * pow(f32(nearMax) / max(f32(splatCount), 1.0), 0.34), 0.88, 3.2) * sizeMul;
  let shrubDim = max(shrubW, shrubH);
  let leafShape = select(0.46, 0.14, varId == 4u);

  for (var k: u32 = 0u; k < writeCount; k = k + 1u) {
    let i = iStart + k;
    let baseSeed = varId * 131071u + shrubIdx * 2053u;
    let h = shHash3(baseSeed + i * 263u + 17u);
    let grpH = shHash3(baseSeed + (i / 3u) * 641u + 89u);
    let smp = shSampleVariant(varId, i, splatCount, h, grpH, shrubDim);

    let lp = vec3<f32>(smp.uPos.x * shrubW, smp.uPos.y * shrubH, smp.uPos.z * shrubW);
    let hFac = max(0.0, smp.uPos.y);
    let swayed = lp + vec3<f32>(gustX * swayAmp * lp.y, 0.0, gustZ * swayAmp * lp.y);
    let outPos = anchorPos + shRotY(swayed, cy, sy) + wakeBend * (hFac * shrubH * 0.65);

    let axisRaw = shRotY(smp.axisDir, cy, sy) + wakeBend * (hFac * 0.8) + vec3<f32>(0.0, 1e-4, 0.0);
    let axisW = axisRaw / max(length(axisRaw), 1e-4);
    let refV = select(vec3<f32>(1.0, 0.0, 0.0), vec3<f32>(0.0, 1.0, 0.0), abs(axisW.y) < 0.86);
    let sideW = normalize(cross(refV, axisW));
    let baseQ = shQuatFromBasis(axisW, sideW, normalize(cross(axisW, sideW)));
    let flutter = select(sin(timeSec * (4.8 + windStr * 3.0) + h.x * 20.0 + swayPh + gustImp * 3.0) * (0.12 + windStr * 0.24), 0.0, smp.kind == 1u);
    let qFinal = normalize(shQuatMul(shQuatAxisAngle(axisW, smp.dihedralRad + flutter), baseQ));

    let sc = vec3<f32>(
      max(smp.absScaleM.x * distScale, aaFloor * 1.06),
      max(smp.absScaleM.y * distScale, aaFloor * 0.80),
      max(smp.absScaleM.z * distScale, aaFloor * 0.40)
    );

    let sightVec = outPos + u.tileRelCam.xyz;
    let toSplat = sightVec / max(length(sightVec), 1e-4);
    let V = -toSplat;
    let leafN = shQuatAxisZ(qFinal);
    let nFront = select(-leafN, leafN, dot(leafN, V) >= 0.0);
    let outN = normalize(shRotY(normalize(smp.uPos + vec3<f32>(0.0, 0.22, 0.0)), cy, sy));
    let canopyShad = shSampleCanopyShadow(outPos.x, -outPos.z, max(0.0, outPos.y - anchorPos.y));

    var col = clamp(baseLeaf * mix(vec3<f32>(0.84, 0.92, 0.96), vec3<f32>(1.14, 1.04, 0.86), tint * 0.48 + h.x * 0.52), vec3<f32>(0.01), vec3<f32>(0.90));
    var emitGlow = vec3<f32>(0.0);
    if (smp.kind == 1u) {
      col = stemBark * (0.82 + h.x * 0.34);
    } else if (smp.kind == 2u) {
      if (varId == 2u) {
        col = clamp(mix(f * vec3<f32>(1.28, 0.96, 1.18), f * vec3<f32>(1.18, 1.16, 0.78), tint), vec3<f32>(0.08), vec3<f32>(0.92));
        // Faint cool moonlit/aurora petal sheen (~5-9%) on normal/Aurora worlds instead of bright lamps
        let moonAurTint = mix(vec3<f32>(0.72, 0.82, 1.0), normalize(u.auroraLight.rgb + vec3<f32>(0.02)), clamp(u.auroraLight.w * 1.4, 0.0, 0.75));
        emitGlow = col * moonAurTint * nightBio * (0.045 + 0.045 * clamp(u.auroraLight.w, 0.0, 1.0));
      } else if (varId == 3u) { col = clamp(mix(col, u.ice.rgb * 0.92, 0.80), vec3<f32>(0.02), vec3<f32>(0.94)); }
      else if (varId == 4u) { col = clamp(mix(f * 1.18, u.landLow.rgb * vec3<f32>(0.98, 0.88, 0.54), 0.48) * (0.88 + h.y * 0.20), vec3<f32>(0.02), vec3<f32>(0.92)); }
    }

    var lit: vec3<f32>;
    if (smp.kind == 1u) {
      // Deep linear HDR dark-wood twig shading matched to `terrainHeroTreeWoodSplats.wgsl`
      let ndlW = max(0.0, dot(outN, L)) * canopyShad;
      let wrapW = max(0.0, (dot(outN, L) + 0.30) / 1.30) * 0.20 * canopyShad;
      let coolW = mix(skyAmbient * vec3<f32>(0.78, 0.88, 1.12) * (0.28 + 0.30 * smoothstep(-0.22, 0.85, outN.y)), envEvalSHDiffuse(outN) * 0.78, clamp(envU.iblMeta.x * 0.75, 0.0, 0.75)) * (0.50 + 0.50 * canopyShad);
      let aurTopW = u.auroraLight.rgb * (0.30 + 0.70 * max(0.0, dot(outN, aurDir))) * (0.28 + 0.72 * canopyShad);
      let aurRimW = aurRimCol * pow(1.0 - max(0.0, dot(outN, V)), 3.0) * smoothstep(-0.12, 0.65, dot(outN, aurDir)) * (0.30 + 0.70 * canopyShad) * 0.26;
      lit = col * smp.radialAO * (coolW + aurTopW + starTint * (ndlW * 1.18 + wrapW) * sunVis) + aurRimW;
      lit = lit / (vec3<f32>(1.0) + lit * 0.35);
    } else {
      // Two-sided glossy + backlit translucent leaf shading (`wind-maple/sunlight.js`)
      let ndlFront = dot(nFront, L);
      let frontLit = max(0.0, ndlFront) * canopyShad;
      let hSum = L + V; let H = hSum / max(length(hSum), 1e-4);
      let glossK = select(0.18, 0.10, smp.kind == 2u);
      let sp1 = abs(dot(leafN, H)); let sp2 = sp1 * sp1; let sp4 = sp2 * sp2; let sp8 = sp4 * sp4;
      let specGloss = (sp8 * sp4) * glossK * smoothstep(-0.08, 0.35, ndlFront) * sunVis * canopyShad;
      let backDot = max(0.0, -ndlFront);
      let bv = max(0.0, dot(toSplat, L));
      let through = (backDot * 0.64 + (bv * bv * bv) * (0.48 + 0.52 * backDot)) * (0.42 + 0.58 * smp.radialAO) * sunVis * (0.28 + 0.72 * canopyShad);
      let macroN = normalize(nFront * 0.68 + outN * 0.32);
      let skyTop = smoothstep(-0.18, 0.86, macroN.y);
      let wrap = max(0.0, (dot(macroN, L) + 0.38) / 1.38) * 0.26 * canopyShad;
      let coolSky = mix(skyAmbient * vec3<f32>(0.76, 0.88, 1.14) * (0.28 + 0.40 * skyTop), envEvalSHDiffuse(macroN) * 0.86, clamp(envU.iblMeta.x * 0.75, 0.0, 0.75)) * (0.46 + 0.54 * canopyShad);
      let aurTopL = u.auroraLight.rgb * (0.28 + 0.72 * max(0.0, dot(macroN, aurDir))) * (0.25 + 0.75 * canopyShad);
      let aurRimL = aurRimCol * pow(1.0 - abs(dot(nFront, V)), 2.8) * smoothstep(-0.15, 0.65, dot(macroN, aurDir)) * (0.25 + 0.75 * smp.radialAO) * (0.35 + 0.65 * canopyShad) * 0.30;
      let secSh = envEvalSecondaryLights(macroN, V, 0.55, 0.10, 0.52, canopyShad);
      let csmSh = envEvalCsmShadow(sightVec, camDist, macroN, L);
      lit = col * smp.radialAO * (coolSky + groundBounce * (1.0 - skyTop) * 0.80 + aurTopL + secSh.diff + starTint * (frontLit * 1.18 + wrap) * sunVis * envSunTransmittance() * mix(0.35, 1.0, csmSh))
          + col * starTint * transShift * (through * 1.65 * csmSh)
          + mix(skyAmbient, starTint, 0.68) * specGloss * csmSh + secSh.spec + aurRimL + emitGlow;
      lit = lit / (vec3<f32>(1.0) + lit * 0.34);
    }
    let slot = baseSlot + k;
    if (shOnCityRoadOrPlaza(outPos.x, -outPos.z)) {
      splatPosShape[slot] = vec4<f32>(0.0, -9999.0, 0.0, 0.0);
      splatAttrs[slot] = SplatAttr(vec4<f32>(0.0), vec4<u32>(0u));
      continue;
    }
    lit = clamp(mix(max(lit, vec3<f32>(0.0)), atmoFogColor, expFogT), vec3<f32>(0.0), vec3<f32>(16.0));

    let shapeOut = select(select(leafShape, 0.16, smp.kind == 1u), 0.22, smp.kind == 2u);
    let alphaOut = clamp(select(0.88, 0.96, smp.kind == 1u) * farFade, 0.0, 1.0);
    let leafFlag = select(0.0, 2.0, smp.kind == 0u && camDist < 90.0 * lodScale);
    splatPosShape[slot] = vec4<f32>(outPos, shapeOut);
    splatAttrs[slot] = SplatAttr(
      vec4<f32>(sc, alphaOut),
      vec4<u32>(pack2x16float(qFinal.xy), pack2x16float(qFinal.zw), pack2x16float(lit.rg), pack2x16float(vec2<f32>(lit.b, leafFlag)))
    );
  }
}
