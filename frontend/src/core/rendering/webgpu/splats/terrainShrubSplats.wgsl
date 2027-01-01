// Zook Astro — Procedural 3DGS Crisp Micro-Splat Understory Shrubs, Ferns & Scrub (WGSL)
//
// Portions adapted from Gaussian-Splat-Lite (`wind-maple`, `storm-meadow`, Apache-2.0):
// slender 5-10 mm dark-wood twig skeletons, hundreds of razor-sharp 3-7 cm individual leaves,
// pinnate fern leaflets, cryo-juniper needles, golden grass plumes, and 1.5-3 cm blossoms
// shaded by the 4-layer volumetric canopy shadow map in true linear HDR radiance.
//
// Concatenated after `samplePlanet.wgsl` + `planetCellNoise.wgsl`.
// Uses `canopyEmitBGL` (5 storage buffers @2..6 + `canopyShadowTex` @7 + `canopyShadowSampler` @8).

struct TerrainUniforms {
  viewProj: mat4x4<f32>, planet: PlanetParams, anchorDir: vec4<f32>, east: vec4<f32>, north: vec4<f32>,
  cameraMeta: vec4<f32>, sunDir: vec4<f32>, flags: vec4<f32>, oceanDeep: vec4<f32>, oceanShallow: vec4<f32>,
  landLow: vec4<f32>, landHigh: vec4<f32>, flora: vec4<f32>, ice: vec4<f32>, atmo: vec4<f32>,
  starColor: vec4<f32>, skyHorizon: vec4<f32>, extra: vec4<f32>, anchorCell: vec4<i32>, anchorFrac: vec4<f32>,
  tileRelCam: vec4<f32>, colonyMeta: vec4<f32>, colonyColor: vec4<f32>, colonyStyle: vec4<f32>,
};
struct ShrubInstance { posAndHeight: vec4<f32>, scaleYawTintAlive: vec4<f32>, };
struct SplatAttr { scaleAlpha: vec4<f32>, quatColor: vec4<u32>, };
struct SplatEmitUniforms {
  counts: vec4<u32>, treeCfg: vec4<u32>, env: vec4<f32>, camMeta: vec4<f32>, windMeta: vec4<f32>,
  gustTimes: vec4<f32>, cloudColor: vec4<f32>, wake0: vec4<f32>, wake1: vec4<f32>, wake2: vec4<f32>,
  extraCounts: vec4<u32>, shadowOriginSpan: vec4<f32>,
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

struct ShSplatSample {
  uPos: vec3<f32>,
  axisDir: vec3<f32>,
  absScaleM: vec3<f32>, // Direct botanical meter scale (tightly clamped for crisp micro-splats)
  kind: u32,            // 0 = leaf/needle/pinna, 1 = 5-10mm woody twig, 2 = 1.5-3cm blossom/spore/plume/frost
  radialAO: f32,
};

fn shHash1(n: u32) -> f32 {
  var x = n;
  x = ((x >> 16u) ^ x) * 0x45d9f3bu;
  x = ((x >> 16u) ^ x) * 0x45d9f3bu;
  x = (x >> 16u) ^ x;
  return f32(x & 0x00ffffffu) / 16777216.0;
}

fn shHash3(seed: u32) -> vec3<f32> {
  return vec3<f32>(
    shHash1(seed * 747796405u + 2891336453u),
    shHash1(seed * 277803737u + 1442695041u),
    shHash1(seed * 374761393u + 668265263u)
  );
}

fn shRotY(p: vec3<f32>, cy: f32, sy: f32) -> vec3<f32> {
  return vec3<f32>(p.x * cy - p.z * sy, p.y, p.x * sy + p.z * cy);
}

fn shQuatFromBasis(c0: vec3<f32>, c1: vec3<f32>, c2: vec3<f32>) -> vec4<f32> {
  let tr = c0.x + c1.y + c2.z;
  var q: vec4<f32>;
  if (tr > 0.0) {
    let s = sqrt(max(1e-8, tr + 1.0)) * 2.0;
    q = vec4<f32>((c1.z - c2.y) / s, (c2.x - c0.z) / s, (c0.y - c1.x) / s, 0.25 * s);
  } else if (c0.x > c1.y && c0.x > c2.z) {
    let s = sqrt(max(1e-8, 1.0 + c0.x - c1.y - c2.z)) * 2.0;
    q = vec4<f32>(0.25 * s, (c1.x + c0.y) / s, (c2.x + c0.z) / s, (c1.z - c2.y) / s);
  } else if (c1.y > c2.z) {
    let s = sqrt(max(1e-8, 1.0 + c1.y - c0.x - c2.z)) * 2.0;
    q = vec4<f32>((c1.x + c0.y) / s, 0.25 * s, (c2.y + c1.z) / s, (c2.x - c0.z) / s);
  } else {
    let s = sqrt(max(1e-8, 1.0 + c2.z - c0.x - c1.y)) * 2.0;
    q = vec4<f32>((c2.x + c0.z) / s, (c2.y + c1.z) / s, 0.25 * s, (c0.y - c1.x) / s);
  }
  return normalize(q);
}

fn shQuatAxisAngle(axis: vec3<f32>, angle: f32) -> vec4<f32> {
  let ha = angle * 0.5;
  return vec4<f32>(axis * sin(ha), cos(ha));
}

fn shQuatMul(a: vec4<f32>, b: vec4<f32>) -> vec4<f32> {
  return vec4<f32>(
    a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y,
    a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x,
    a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w,
    a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z
  );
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
  let ang = shHash1(u.planet.planetSeed + 4127u) * 6.2831853;
  let wDir = vec2<f32>(cos(ang), sin(ang));
  let camEN = vec2<f32>(-u.tileRelCam.x, u.tileRelCam.z);
  let alongCam = dot(posEN - camEN, wDir);
  var imp: f32 = 0.0;
  let gt = se.gustTimes;
  for (var k: u32 = 0u; k < 4u; k = k + 1u) {
    let tTrig = select(select(select(gt.x, gt.y, k == 1u), gt.z, k == 2u), gt.w, k == 3u);
    let dt = timeSec - tTrig;
    if (dt > 0.0 && dt < 12.0) {
      let dFront = alongCam - (dt * 19.0 - 28.0);
      imp = imp + exp(-dFront * dFront * 0.0065) * exp(-dt * 0.22) * 1.40;
    }
  }
  return imp;
}

fn shSampleVariant(varId: u32, i: u32, total: u32, h: vec3<f32>, shrubDim: f32) -> ShSplatSample {
  var s: ShSplatSample;
  s.kind = 0u;

  if (varId == 0u) {
    // Variant 0: Crisp pinnate tropical fern rosette (12 arched rachis spines + razor-sharp 3-7 cm pinnae)
    let fIdx = i % 12u;
    let pIdx = i / 12u;
    let side = select(-1.0, 1.0, (pIdx % 2u) == 0u);
    let a = (f32(fIdx) / 12.0) * 6.2831853 + f32(fIdx % 2u) * 0.12;
    let t = clamp((f32(pIdx / 2u) + 0.5) / max(8.0, f32(total) / 24.0) + (h.y - 0.5) * 0.03, 0.06, 0.99);
    let tierH = select(0.56, 0.84, (fIdx % 2u) == 0u);
    let reach = select(0.60, 0.46, (fIdx % 2u) == 0u);
    let r = t * reach;
    let y = sin(t * 2.15) * tierH * 0.72 + (1.0 - t) * 0.05;
    let fDir = vec3<f32>(cos(a), cos(t * 2.15) * 0.65, sin(a));
    let fLat = vec3<f32>(-sin(a), 0.0, cos(a));
    if (pIdx < 4u) {
      let tr = (f32(pIdx) + 0.5) / 4.0;
      let rr = tr * reach;
      let ry = sin(tr * 2.15) * tierH * 0.72 + (1.0 - tr) * 0.05;
      s.uPos = vec3<f32>(cos(a) * rr, ry, sin(a) * rr);
      s.axisDir = normalize(vec3<f32>(cos(a), cos(tr * 2.15) * 0.65, sin(a)));
      s.absScaleM = vec3<f32>(shrubDim * 0.13, mix(0.009, 0.005, tr), mix(0.008, 0.004, tr));
      s.kind = 1u;
      s.radialAO = 0.28 + tr * 0.58;
      return s;
    }
    let pinnaL = mix(0.032, 0.068, sin(t * 3.14159)) * (0.84 + h.z * 0.32);
    let leafDir = normalize(fLat * side * 0.84 + fDir * 0.45 + vec3<f32>(0.0, -0.22 - t * 0.24, 0.0));
    s.uPos = vec3<f32>(cos(a) * r, y, sin(a) * r) + leafDir * (pinnaL * 0.46 / max(shrubDim, 0.5));
    s.axisDir = leafDir;
    s.absScaleM = vec3<f32>(pinnaL, pinnaL * 0.30, 0.005);
    s.radialAO = clamp(0.28 + t * 0.74 + y * 0.24, 0.22, 1.20);
    return s;
  }

  if (varId == 1u || varId == 2u) {
    // Variant 1: Branching forest bush; Variant 2: Flowering / alien bioluminescent spore shrub
    // Slender 5-10 mm branching dark-wood twig skeleton (primary stems + secondary forks)
    let stemN = select(6u, 7u, varId == 2u);
    let stemSplats = stemN * 6u;
    if (i < stemSplats) {
      let si = i / 6u;
      let seg = i % 6u;
      let a = (f32(si) / f32(stemN)) * 6.2831853 + select(0.0, 0.25, varId == 2u);
      if (seg < 4u) {
        let t = (f32(seg) + 0.5) / 4.0;
        s.uPos = vec3<f32>(cos(a) * t * 0.34, t * 0.54, sin(a) * t * 0.34);
        s.axisDir = normalize(vec3<f32>(cos(a) * 0.52, 0.85, sin(a) * 0.52));
        s.absScaleM = vec3<f32>(shrubDim * 0.11, mix(0.010, 0.0055, t), mix(0.010, 0.0055, t));
        s.radialAO = 0.24 + t * 0.52;
      } else {
        let fa = a + select(-0.55, 0.55, seg == 4u);
        s.uPos = vec3<f32>(cos(a) * 0.28 + cos(fa) * 0.10, 0.46 + 0.11, sin(a) * 0.28 + sin(fa) * 0.10);
        s.axisDir = normalize(vec3<f32>(cos(fa) * 0.65, 0.76, sin(fa) * 0.65));
        s.absScaleM = vec3<f32>(shrubDim * 0.09, 0.0055, 0.0055);
        s.radialAO = 0.52 + 0.22 * f32(seg - 4u);
      }
      s.kind = 1u;
      return s;
    }
    let li = i - stemSplats;
    let bIdx = li % stemN;
    let ba = (f32(bIdx) / f32(stemN)) * 6.2831853 + select(0.0, 0.25, varId == 2u);
    let hub = vec3<f32>(cos(ba) * 0.32, 0.48 + f32(bIdx % 2u) * 0.08, sin(ba) * 0.32);
    let phi = h.x * 6.2831853;
    let elev = acos(clamp(1.0 - h.y * 1.15, -1.0, 1.0));
    let rad = 0.10 + 0.26 * pow(h.z, 0.58);
    let uP = hub + vec3<f32>(sin(elev) * cos(phi), cos(elev) * 0.85, sin(elev) * sin(phi)) * rad;
    s.uPos = vec3<f32>(uP.x, max(0.08, uP.y), uP.z);
    s.axisDir = normalize(vec3<f32>(uP.x, uP.y + 0.18, uP.z) + vec3<f32>((h.x - 0.5) * 0.45, 0.20, (h.y - 0.5) * 0.45));
    let dC = clamp(length(s.uPos - vec3<f32>(0.0, 0.36, 0.0)) / 0.56, 0.0, 1.0);
    s.radialAO = clamp(0.18 + dC * 0.78 + s.uPos.y * 0.24, 0.18, 1.22);
    if (varId == 2u && dC > 0.62 && (li % 6u) == 0u) {
      // Delicate 1.5-3.0 cm blossoms / alien spore buds
      let bl = mix(0.016, 0.030, h.z);
      s.kind = 2u;
      s.absScaleM = vec3<f32>(bl, bl * 0.92, bl * 0.48);
    } else {
      // Razor-crisp 3-7 cm individual leaves
      let lfL = mix(0.032, 0.068, h.z);
      s.absScaleM = vec3<f32>(lfL, lfL * (0.46 + h.y * 0.18), 0.005);
    }
    return s;
  }

  if (varId == 3u) {
    // Variant 3: Frost-dusted cryo-juniper — crooked 5-10 mm woody stems + crisp 3.5-6.5 cm needle sprays
    if (i < 24u) {
      let si = i / 4u;
      let seg = i % 4u;
      let a = (f32(si) / 6.0) * 6.2831853 + 0.35;
      let t = (f32(seg) + 0.5) / 4.0;
      s.uPos = vec3<f32>(cos(a) * t * 0.46, 0.05 + t * 0.24, sin(a) * t * 0.46);
      s.axisDir = normalize(vec3<f32>(cos(a) * 0.85, 0.38, sin(a) * 0.85));
      s.absScaleM = vec3<f32>(shrubDim * 0.11, mix(0.0095, 0.005, t), mix(0.0095, 0.005, t));
      s.kind = 1u;
      s.radialAO = 0.26 + t * 0.52;
      return s;
    }
    let a = h.x * 6.2831853;
    let r = sqrt(h.z) * 0.52;
    let hDome = (1.0 - (r / 0.56) * (r / 0.56)) * 0.52;
    let y = max(0.06, 0.08 + hDome * (0.35 + h.y * 0.72));
    s.uPos = vec3<f32>(cos(a) * r, y, sin(a) * r);
    s.axisDir = normalize(vec3<f32>(cos(a) * 0.85, 0.24 + h.y * 0.36, sin(a) * 0.85));
    s.radialAO = clamp(0.22 + (r / 0.52) * 0.50 + y * 0.72, 0.20, 1.22);
    let nLen = mix(0.035, 0.065, h.z);
    if (y > 0.30 && h.y > 0.68) {
      s.kind = 2u;
      s.absScaleM = vec3<f32>(nLen * 0.85, 0.012, 0.006);
    } else {
      s.absScaleM = vec3<f32>(nLen, 0.013, 0.005);
    }
    return s;
  }

  if (varId == 4u) {
    // Variant 4: Fountain arcs of crisp golden savanna grass + delicate seed plumes
    let bladeId = i / 3u;
    let seg = i % 3u;
    let hb = shHash3(bladeId * 1619u + 77u);
    let a = hb.x * 6.2831853;
    let archR = 0.22 + hb.y * 0.40;
    let archH = 0.62 + hb.z * 0.42;
    let t = select(select(0.24, 0.64, seg == 1u), 0.96, seg == 2u);
    let r = t * archR;
    let y = sin(t * 2.10) * archH;
    s.uPos = vec3<f32>(cos(a) * r, max(0.04, y), sin(a) * r);
    s.axisDir = normalize(vec3<f32>(cos(a) * archR, cos(t * 2.10) * 2.10 * archH, sin(a) * archR));
    s.radialAO = clamp(0.24 + t * 0.88, 0.20, 1.22);
    if (seg == 2u && hb.z > 0.54) {
      s.kind = 2u;
      s.absScaleM = vec3<f32>(0.042, 0.014, 0.012);
    } else {
      s.absScaleM = vec3<f32>(mix(0.095, 0.14, hb.z), mix(0.010, 0.0045, t), 0.004);
    }
    return s;
  }

  // Variant 5: Gnarled silvery arid sagebrush — 6 twisted 5-10 mm woody stems + tiny 3-6 cm aromatic leaves
  if (i < 30u) {
    let si = i / 5u;
    let seg = i % 5u;
    let a = (f32(si) / 6.0) * 6.2831853;
    let t = (f32(seg) + 0.5) / 5.0;
    let twist = sin(t * 5.0 + f32(si)) * 0.07;
    s.uPos = vec3<f32>(cos(a + twist) * t * 0.40, t * (0.44 + f32(si % 2u) * 0.09), sin(a + twist) * t * 0.40);
    s.axisDir = normalize(vec3<f32>(cos(a) * 0.65, 0.76, sin(a) * 0.65));
    s.absScaleM = vec3<f32>(shrubDim * 0.10, mix(0.0095, 0.005, t), mix(0.0095, 0.005, t));
    s.kind = 1u;
    s.radialAO = 0.30 + t * 0.54;
    return s;
  }
  let crownIdx = i % 7u;
  let aC = (f32(crownIdx) / 6.0) * 6.2831853;
  let center = select(
    vec3<f32>(cos(aC) * 0.36, 0.48 + f32(crownIdx % 2u) * 0.08, sin(aC) * 0.36),
    vec3<f32>(0.0, 0.60, 0.0),
    crownIdx == 6u
  );
  let jA = h.x * 6.2831853;
  let jR = 0.15 * sqrt(h.z);
  s.uPos = center + vec3<f32>(cos(jA) * jR, (h.y - 0.45) * 0.16, sin(jA) * jR);
  s.axisDir = normalize(vec3<f32>(cos(jA), 0.45 + (h.y - 0.5) * 0.4, sin(jA)));
  let sageL = mix(0.030, 0.056, h.z);
  s.absScaleM = vec3<f32>(sageL, sageL * 0.44, 0.005);
  s.radialAO = clamp(0.34 + s.uPos.y * 0.76, 0.28, 1.20);
  return s;
}

@compute @workgroup_size(64, 1, 1)
fn cs_emit_shrub_splats(@builtin(global_invocation_id) gid: vec3<u32>) {
  let shrubIdx = gid.x;
  let varId = gid.y;
  let sliceIdx = gid.z;
  let slices = 4u;
  if (sliceIdx >= slices || varId >= SH_VARIANT_COUNT || shrubIdx >= SH_MAX_PER_VAR || se.camMeta.x < 0.5 || se.camMeta.z > 0.5 || se.camMeta.w > 0.5) { return; }
  let lod0Count = min(shrubIndirectArgs[varId * 5u + 1u], SH_MAX_PER_VAR);
  if (shrubIdx >= lod0Count) { return; }

  let inst = shrubInstances[varId * SH_MAX_PER_VAR + shrubIdx];
  if (inst.scaleYawTintAlive.w < 0.5) { return; }

  let shrubH = inst.posAndHeight.w;
  let shrubW = shrubH * inst.scaleYawTintAlive.x;
  let anchorPos = vec3<f32>(inst.posAndHeight.x, inst.posAndHeight.y, -inst.posAndHeight.z);
  let baseRel = anchorPos + u.tileRelCam.xyz;
  let camDist = length(baseRel);
  let lodScale = max(0.35, se.env.w);
  let maxDist = 85.0 * lodScale;
  if (camDist >= maxDist) { return; }

  if (camDist > 14.0) {
    let clip = u.viewProj * vec4<f32>(baseRel + vec3<f32>(0.0, shrubH * 0.45, 0.0), 1.0);
    if (clip.w <= 0.25) { return; }
    let ndc = clip.xy / clip.w;
    if (abs(ndc.x) > 1.38 || abs(ndc.y) > 1.38) { return; }
  }

  let capLimit = select(se.counts.x, min(se.counts.x, se.counts.y), se.counts.y > 0u);
  if (capLimit == 0u || atomicLoad(&emittedCount) >= capLimit) { return; }

  let isHeroNear = camDist < 22.0 * lodScale;
  let isMid = camDist < 48.0 * lodScale;
  let nearCnt = clamp(180u + (se.counts.x / 36000u), 180u, 440u);
  let midCnt = clamp(96u + (se.counts.x / 72000u), 96u, 220u);
  let farCnt = clamp(48u + (se.counts.x / 140000u), 48u, 112u);
  let splatCount = select(farCnt, select(midCnt, nearCnt, isHeroNear), isMid);

  let sliceSize = (splatCount + slices - 1u) / slices;
  let iStart = sliceIdx * sliceSize;
  let iEnd = min(splatCount, iStart + sliceSize);
  if (iStart >= iEnd) { return; }
  let need = iEnd - iStart;
  let baseSlot = atomicAdd(&emittedCount, need);
  if (baseSlot >= capLimit) { return; }
  let writeCount = min(need, capLimit - baseSlot);

  let yaw = inst.scaleYawTintAlive.y;
  let cy = cos(yaw);
  let sy = sin(yaw);
  let tint = inst.scaleYawTintAlive.z;

  let timeSec = se.env.y;
  let windStr = clamp(se.windMeta.x, 0.0, 1.8);
  let gustImp = shEvalGustWave(vec2<f32>(inst.posAndHeight.x, inst.posAndHeight.z), timeSec);
  let swayPh = tint * 12.56637;
  let swayAmp = clamp(u.cameraMeta.y, 0.0, 1.0) * (0.045 + windStr * 0.055 + gustImp * 0.085);
  let gustX = sin(timeSec * (1.9 + windStr * 0.9) + swayPh) + 0.40 * cos(timeSec * 3.4 + swayPh * 1.3);
  let gustZ = cos(timeSec * (1.5 + windStr * 0.7) + swayPh * 0.9) * 0.45;

  var wakeBend = vec3<f32>(0.0);
  for (var wi: u32 = 0u; wi < 3u; wi = wi + 1u) {
    let wk = select(select(se.wake0, se.wake1, wi == 1u), se.wake2, wi == 2u);
    if (wk.w > 0.01) {
      let dW = anchorPos - wk.xyz;
      let dH = vec3<f32>(dW.x, 0.0, dW.z);
      let rW = length(dH);
      if (rW > 0.02 && rW < 3.8 && abs(dW.y) < 3.2) { wakeBend = wakeBend + (dH / rW) * (pow(1.0 - rW / 3.8, 1.7) * wk.w * 0.85); }
    }
  }

  let alienFac = clamp(max((u.flora.b - u.flora.g * 0.55) * 1.45, (u.flora.r - u.flora.g * 0.95) * 1.15), 0.0, 1.0);
  var baseLeaf = u.flora.rgb;
  if (varId == 0u) { baseLeaf = u.flora.rgb * vec3<f32>(0.64, 1.24, 0.56); }
  else if (varId == 1u) { baseLeaf = u.flora.rgb * vec3<f32>(0.76, 1.12, 0.66); }
  else if (varId == 2u) { baseLeaf = u.flora.rgb * vec3<f32>(0.74, 1.08, 0.68); }
  else if (varId == 3u) { baseLeaf = u.flora.rgb * vec3<f32>(0.48, 0.80, 0.86); }
  else if (varId == 4u) { baseLeaf = mix(u.flora.rgb * vec3<f32>(1.14, 1.04, 0.50), u.landLow.rgb * vec3<f32>(1.14, 0.98, 0.44), 0.44); }
  else { baseLeaf = mix(u.flora.rgb * 0.72, vec3<f32>(0.56, 0.68, 0.54), 0.54); }
  baseLeaf = pow(max(baseLeaf, vec3<f32>(0.001)), vec3<f32>(1.30));
  let stemBark = mix(vec3<f32>(0.18, 0.13, 0.09), vec3<f32>(0.18, 0.26, 0.30), alienFac * 0.6);

  let L = normalize(u.sunDir.xyz);
  let dayFactor = smoothstep(-0.14, 0.28, L.y);
  let atmo = clamp(u.cameraMeta.y, 0.0, 1.0);
  let starTint = mix(vec3<f32>(1.0), u.starColor.rgb, 0.34);
  let skyAmbient = mix(vec3<f32>(0.05, 0.07, 0.12), mix(u.skyHorizon.rgb, u.atmo.rgb, 0.38), dayFactor * atmo);
  let groundBounce = u.landLow.rgb * (0.14 + 0.20 * dayFactor);
  let pressureBar = max(0.0, u.cameraMeta.z);
  let fogDensity = smoothstep(0.005, 0.12, pressureBar) * clamp(atmo * 0.92 + clamp(log2(1.0 + pressureBar) * 0.22, 0.0, 0.55), 0.0, 0.98);
  let expFogT = clamp((1.0 - exp(-camDist * (2.5 / max(u.extra.x, 1200.0)))) * fogDensity, 0.0, 0.96);
  let atmoFogColor = mix(vec3<f32>(0.016, 0.026, 0.058), u.skyHorizon.rgb * 1.12, dayFactor) * (0.30 + 0.70 * dayFactor);
  let farFade = 1.0 - smoothstep(70.0 * lodScale, maxDist, camDist);

  let aaFloor = camDist * max(max(se.windMeta.y, 0.0005) * 0.22, 0.00016);
  let sizeMul = clamp(se.env.z, 0.65, 1.60);
  let distScale = select(1.70, select(1.15, 0.86, isHeroNear), isMid) * sizeMul;
  let shrubDim = max(shrubW, shrubH);
  let leafShape = select(0.26, 0.08, varId == 4u);

  for (var k: u32 = 0u; k < writeCount; k = k + 1u) {
    let i = iStart + k;
    let h = shHash3(varId * 131071u + shrubIdx * 2053u + i * 263u + 17u);
    let smp = shSampleVariant(varId, i, splatCount, h, shrubDim);

    let lp = vec3<f32>(smp.uPos.x * shrubW, smp.uPos.y * shrubH, smp.uPos.z * shrubW);
    let hFac = max(0.0, smp.uPos.y);
    let swayed = lp + vec3<f32>(gustX * swayAmp * lp.y, 0.0, gustZ * swayAmp * lp.y);
    let outPos = anchorPos + shRotY(swayed, cy, sy) + wakeBend * (hFac * shrubH * 0.65);

    let axisRaw = shRotY(smp.axisDir, cy, sy) + wakeBend * (hFac * 0.8) + vec3<f32>(0.0, 1e-4, 0.0);
    let axisW = axisRaw / max(length(axisRaw), 1e-4);
    let refV = select(vec3<f32>(1.0, 0.0, 0.0), vec3<f32>(0.0, 1.0, 0.0), abs(axisW.y) < 0.86);
    let sideW = normalize(cross(refV, axisW));
    let baseQ = shQuatFromBasis(axisW, sideW, normalize(cross(axisW, sideW)));
    let flutter = sin(timeSec * (4.8 + windStr * 3.0) + h.x * 20.0 + swayPh + gustImp * 3.0) * (0.12 + windStr * 0.24);
    let qFinal = normalize(shQuatMul(shQuatAxisAngle(axisW, (h.y - 0.5) * 0.72 + flutter), baseQ));

    let sc = vec3<f32>(
      max(smp.absScaleM.x * distScale, aaFloor * 1.08),
      max(smp.absScaleM.y * distScale, aaFloor * 0.82),
      max(smp.absScaleM.z * distScale, aaFloor * 0.44)
    );

    let outN = normalize(shRotY(normalize(smp.uPos + vec3<f32>(0.0, 0.22, 0.0)), cy, sy));
    let viewDir = normalize(outPos + u.tileRelCam.xyz);
    let canopyShad = shSampleCanopyShadow(outPos.x, -outPos.z, max(0.0, outPos.y - anchorPos.y));

    var col = baseLeaf * mix(vec3<f32>(0.74, 0.92, 0.82), vec3<f32>(1.24, 1.06, 0.64), tint * 0.48 + h.x * 0.52);
    var emitGlow = vec3<f32>(0.0);
    if (smp.kind == 1u) {
      col = stemBark * (0.80 + h.x * 0.36);
    } else if (smp.kind == 2u) {
      if (varId == 2u) {
        let earthBloom = select(vec3<f32>(1.28, 0.54, 0.74), vec3<f32>(1.36, 0.96, 0.26), tint > 0.5);
        let alienSpore = select(vec3<f32>(0.22, 1.48, 1.38), vec3<f32>(1.24, 0.36, 1.42), h.x > 0.5);
        col = mix(earthBloom, alienSpore, alienFac);
        emitGlow = col * mix(0.18, 2.85, max(alienFac * 0.82, (1.0 - dayFactor) * 0.85));
      } else if (varId == 3u) {
        col = mix(col, u.ice.rgb * 1.24, 0.80);
      } else if (varId == 4u) {
        col = vec3<f32>(1.38, 1.16, 0.58) * (0.88 + h.y * 0.26);
      }
    }

    let ndl = max(0.0, dot(outN, L)) * canopyShad;
    let wrap = max(0.0, (dot(outN, L) + 0.44) / 1.44) * 0.34 * canopyShad;
    let skyTop = smoothstep(-0.18, 0.86, outN.y);
    let sss = select(0.0, pow(max(0.0, dot(viewDir, L)), 4.0) * (0.50 + 0.75 * smp.radialAO) * dayFactor * (0.30 + 0.70 * canopyShad) * 2.20, smp.kind != 1u);
    let coolSky = skyAmbient * vec3<f32>(0.76, 0.88, 1.14) * (0.28 + 0.40 * skyTop) * (0.46 + 0.54 * canopyShad);

    var lit = col * smp.radialAO * (coolSky + groundBounce * (1.0 - skyTop) * 0.85 + starTint * (ndl * 1.62 + wrap)) +
              col * starTint * vec3<f32>(1.26, 1.36, 0.54) * sss + emitGlow;
    lit = clamp(mix(max(lit, vec3<f32>(0.0)), atmoFogColor, expFogT), vec3<f32>(0.0), vec3<f32>(16.0));

    let shapeOut = select(select(leafShape, 0.22, smp.kind == 1u), 0.20, smp.kind == 2u);
    let slot = baseSlot + k;
    splatPosShape[slot] = vec4<f32>(outPos, shapeOut);
    splatAttrs[slot] = SplatAttr(
      vec4<f32>(sc, clamp(0.95 * farFade, 0.0, 1.0)),
      vec4<u32>(pack2x16float(qFinal.xy), pack2x16float(qFinal.zw), pack2x16float(lit.rg), pack2x16float(vec2<f32>(lit.b, 0.0)))
    );
  }
}
