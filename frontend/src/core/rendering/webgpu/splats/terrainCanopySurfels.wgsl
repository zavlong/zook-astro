// Zook Astro — Procedural 3DGS `#wind-maple` 3-Tier Hierarchical Botanical Crowns (WGSL)
//
// Portions adapted from Gaussian-Splat-Lite (`wind-maple/model.js`, `crown.js`, `grow.js`, `sunlight.js`, Apache-2.0):
// 16-way GPU Z-slice parallelization, 3-tier proportional crowns (30% deep-AO inner bough-core volume,
// 65% opposite-paired 5-lobe folded leaf fans, 5% sunlit outer tips + drifting falling leaves),
// and two-sided leaf lighting (real quaternion +Z normal, front specular gloss, backlit chlorophyll/autumn SSS).
// Concatenated after `samplePlanet.wgsl` + `planetCellNoise.wgsl`. Uses `canopyEmitBGL`.

struct TerrainUniforms {
  viewProj: mat4x4<f32>, planet: PlanetParams, anchorDir: vec4<f32>, east: vec4<f32>, north: vec4<f32>,
  cameraMeta: vec4<f32>, sunDir: vec4<f32>, flags: vec4<f32>, oceanDeep: vec4<f32>, oceanShallow: vec4<f32>,
  landLow: vec4<f32>, landHigh: vec4<f32>, flora: vec4<f32>, ice: vec4<f32>, atmo: vec4<f32>,
  starColor: vec4<f32>, skyHorizon: vec4<f32>, extra: vec4<f32>, anchorCell: vec4<i32>, anchorFrac: vec4<f32>,
  tileRelCam: vec4<f32>, colonyMeta: vec4<f32>, colonyColor: vec4<f32>, colonyStyle: vec4<f32>,
};
struct TreeInstance { posAndHeight: vec4<f32>, scaleYawTintAlive: vec4<f32>, };
struct SplatAttr { scaleAlpha: vec4<f32>, quatColor: vec4<u32>, };
struct SplatEmitUniforms {
  counts: vec4<u32>, treeCfg: vec4<u32>, env: vec4<f32>, camMeta: vec4<f32>, windMeta: vec4<f32>,
  gustTimes: vec4<f32>, cloudColor: vec4<f32>, wake0: vec4<f32>, wake1: vec4<f32>, wake2: vec4<f32>,
  extraCounts: vec4<u32>, shadowOriginSpan: vec4<f32>,
};

const TC_ARCHETYPE_COUNT: u32 = 15u;
const TC_MAX_PER_ARCH: u32 = 8192u;

@group(0) @binding(0) var<uniform> u: TerrainUniforms;
@group(0) @binding(1) var<uniform> se: SplatEmitUniforms;
@group(0) @binding(2) var<storage, read> treeInstances: array<TreeInstance>;
@group(0) @binding(3) var<storage, read> treeIndirectArgs: array<u32>;
@group(0) @binding(4) var<storage, read_write> splatPosShape: array<vec4<f32>>;
@group(0) @binding(5) var<storage, read_write> splatAttrs: array<SplatAttr>;
@group(0) @binding(6) var<storage, read_write> emittedCount: atomic<u32>;
@group(0) @binding(7) var canopyShadowTex: texture_2d<f32>;
@group(0) @binding(8) var canopyShadowSampler: sampler;

struct TcLeafSample {
  uPos: vec3<f32>, axisDir: vec3<f32>, leafSizeMul: f32, radialDepth: f32,
  lobeLenMul: f32, dihedralRad: f32, tierKind: u32, isAccent: f32,
};

fn tcHash1(n: u32) -> f32 {
  var x = ((n >> 16u) ^ n) * 0x45d9f3bu;
  x = ((x >> 16u) ^ x) * 0x45d9f3bu;
  return f32(((x >> 16u) ^ x) & 0x00ffffffu) / 16777216.0;
}
fn tcHash3(seed: u32) -> vec3<f32> {
  return vec3<f32>(tcHash1(seed * 747796405u + 2891336453u), tcHash1(seed * 277803737u + 1442695041u), tcHash1(seed * 374761393u + 668265263u));
}
fn tcRotY(p: vec3<f32>, cy: f32, sy: f32) -> vec3<f32> { return vec3<f32>(p.x * cy - p.z * sy, p.y, p.x * sy + p.z * cy); }
fn tcQuadBez(p0: vec3<f32>, p1: vec3<f32>, p2: vec3<f32>, t: f32) -> vec3<f32> {
  let u1 = 1.0 - t; return p0 * (u1 * u1) + p1 * (2.0 * u1 * t) + p2 * (t * t);
}
fn tcQuatFromBasis(c0: vec3<f32>, c1: vec3<f32>, c2: vec3<f32>) -> vec4<f32> {
  let tr = c0.x + c1.y + c2.z; var q: vec4<f32>;
  if (tr > 0.0) { let s = sqrt(max(1e-8, tr + 1.0)) * 2.0; q = vec4<f32>((c1.z - c2.y) / s, (c2.x - c0.z) / s, (c0.y - c1.x) / s, 0.25 * s); }
  else if (c0.x > c1.y && c0.x > c2.z) { let s = sqrt(max(1e-8, 1.0 + c0.x - c1.y - c2.z)) * 2.0; q = vec4<f32>(0.25 * s, (c1.x + c0.y) / s, (c2.x + c0.z) / s, (c1.z - c2.y) / s); }
  else if (c1.y > c2.z) { let s = sqrt(max(1e-8, 1.0 + c1.y - c0.x - c2.z)) * 2.0; q = vec4<f32>((c1.x + c0.y) / s, 0.25 * s, (c2.y + c1.z) / s, (c2.x - c0.z) / s); }
  else { let s = sqrt(max(1e-8, 1.0 + c2.z - c0.x - c1.y)) * 2.0; q = vec4<f32>((c2.x + c0.z) / s, (c2.y + c1.z) / s, 0.25 * s, (c0.y - c1.x) / s); }
  return normalize(q);
}
fn tcQuatAxisAngle(axis: vec3<f32>, angle: f32) -> vec4<f32> { let ha = angle * 0.5; return vec4<f32>(axis * sin(ha), cos(ha)); }
fn tcQuatMul(a: vec4<f32>, b: vec4<f32>) -> vec4<f32> {
  return vec4<f32>(
    a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y, a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x,
    a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w, a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z
  );
}
// Exact animated local +Z leaf surface normal from quaternion `q` (matches `quatToMat3` col 2).
fn tcQuatAxisZ(q: vec4<f32>) -> vec3<f32> {
  return normalize(vec3<f32>(2.0 * (q.x * q.z + q.w * q.y), 2.0 * (q.y * q.z - q.w * q.x), 1.0 - 2.0 * (q.x * q.x + q.y * q.y)));
}
fn tcSampleCanopyShadow(eastM: f32, northM: f32, heightAboveGroundM: f32) -> f32 {
  let h = max(0.0, heightAboveGroundM);
  let sunSlope = vec2<f32>(u.sunDir.x, -u.sunDir.z) * se.shadowOriginSpan.w;
  let suv = (vec2<f32>(eastM, northM) - sunSlope * clamp(h, 0.0, 26.0) - se.shadowOriginSpan.xy) / max(se.shadowOriginSpan.z, 1.0) + 0.5;
  let inEdge = smoothstep(0.01, 0.07, suv.x) * smoothstep(0.01, 0.07, suv.y) * (1.0 - smoothstep(0.93, 0.99, suv.x)) * (1.0 - smoothstep(0.93, 0.99, suv.y));
  let sh = textureSampleLevel(canopyShadowTex, canopyShadowSampler, clamp(suv, vec2<f32>(0.01), vec2<f32>(0.99)), 0.0);
  var bVal: f32 = 1.0;
  if (h < 3.0) { bVal = mix(sh.r, sh.g, h / 3.0); }
  else if (h < 8.0) { bVal = mix(sh.g, sh.b, (h - 3.0) / 5.0); }
  else if (h < 15.0) { bVal = mix(sh.b, sh.a, (h - 8.0) / 7.0); }
  else if (h < 22.0) { bVal = mix(sh.a, 1.0, (h - 15.0) / 7.0); }
  return mix(1.0, clamp(bVal, 0.0, 1.0), inEdge);
}
fn tcWindDir() -> vec2<f32> { let ang = tcHash1(u.planet.planetSeed + 4127u) * 6.2831853; return vec2<f32>(cos(ang), sin(ang)); }
fn tcEvalGustWave(posEN: vec2<f32>, wDir: vec2<f32>, timeSec: f32) -> f32 {
  let alongCam = dot(posEN - vec2<f32>(-u.tileRelCam.x, u.tileRelCam.z), wDir);
  var imp: f32 = 0.0; let gt = se.gustTimes;
  for (var k: u32 = 0u; k < 4u; k = k + 1u) {
    let dt = timeSec - select(select(select(gt.x, gt.y, k == 1u), gt.z, k == 2u), gt.w, k == 3u);
    if (dt > 0.0 && dt < 12.0) { let dF = alongCam - (dt * 19.0 - 28.0); imp = imp + exp(-dF * dF * 0.0065) * exp(-dt * 0.22) * 1.35; }
  }
  return imp;
}
fn tcBiomeLeafAlbedo(biome: u32, tint: f32, alienFac: f32) -> vec3<f32> {
  if (biome == 0u) { return u.flora.rgb * vec3<f32>(0.46, 0.78, 0.86); }
  if (biome == 1u) {
    let lush = u.flora.rgb * vec3<f32>(0.70, 1.16, 0.54);
    let autumn = mix(vec3<f32>(1.28, 0.82, 0.22), vec3<f32>(1.20, 0.34, 0.14), smoothstep(0.56, 0.96, tint));
    let earthMaple = mix(lush, autumn, smoothstep(0.34, 0.92, tint) * 0.74);
    return mix(earthMaple, mix(vec3<f32>(0.18, 1.04, 0.92), vec3<f32>(0.88, 0.36, 1.18), tint), alienFac * 0.76);
  }
  if (biome == 2u) { return u.flora.rgb * vec3<f32>(0.50, 1.24, 0.54); }
  if (biome == 3u) { return mix(u.flora.rgb * vec3<f32>(1.04, 1.02, 0.46), u.landLow.rgb * vec3<f32>(0.98, 0.96, 0.44), 0.28); }
  return mix(u.flora.rgb * 0.72, u.landLow.rgb * 0.88, 0.32);
}

// Places one lobe of an opposite-paired 5-lobe folded botanical leaf fan (`wind-maple/model.js` `blade()`).
fn tcBuildPairedFanLobe(
  pairCenter: vec3<f32>, sprayDir: vec3<f32>, tierKind: u32, pairSide: f32, pairOff: f32,
  lobeIdx: u32, lobeLenMul: f32, fanReach: f32, fanH: vec3<f32>, h: vec3<f32>, outPosPtr: ptr<function, vec3<f32>>
) -> vec3<f32> {
  let hzLen = max(length(sprayDir.xz), 1e-4);
  let horizSide = vec3<f32>(-sprayDir.z / hzLen, 0.0, sprayDir.x / hzLen);
  let fanBase = pairCenter + horizSide * select(0.0, pairSide * pairOff, tierKind == 1u);
  let pSpray = normalize(sprayDir + horizSide * select(0.0, pairSide * 0.64, tierKind == 1u));
  let refUp = select(vec3<f32>(1.0, 0.0, 0.0), vec3<f32>(0.0, 1.0, 0.0), abs(pSpray.y) < 0.88);
  let side = normalize(cross(refUp, pSpray));
  let upV = normalize(cross(pSpray, side));
  let lobeOff = f32(lobeIdx) - 2.0;
  let fanAng = lobeOff * 0.58 + (h.x - 0.5) * 0.14;
  let pitch = 0.18 + (fanH.y - 0.5) * 0.46 - abs(lobeOff) * 0.06 + (h.y - 0.5) * 0.16;
  let dir = normalize(pSpray * cos(fanAng) + side * sin(fanAng) + upV * pitch);
  *outPosPtr = fanBase + dir * select(fanReach * 0.46, fanReach * lobeLenMul, tierKind == 1u);
  return dir;
}

// 3-Tier Hierarchical Crown Sampler aligned 1:1 with `terrainTreeMesh.ts` & `terrainHeroTreeWoodSplats.wgsl`.
// tierKind: 0 = Inner shaded bough-core (30%), 1 = Opposite-paired 5-lobe leaf fans (65%), 2 = Outer tips / drifting (5%).
fn tcSampleBiomeLeaf(biome: u32, variant: u32, i: u32, total: u32, baseSeed: u32, cryoFac: f32) -> TcLeafSample {
  var outS: TcLeafSample;
  let rot = f32(variant) * 0.72;
  let grp5 = i / 5u; let lobeIdx = i % 5u;
  let slot20 = (grp5 * 7u) % 20u;
  let tierKind = select(select(2u, 1u, slot20 < 19u), 0u, slot20 < 6u);
  let lobeOff = f32(lobeIdx) - 2.0;
  let lobeLenMul = select(select(1.00, 0.86, abs(lobeOff) < 1.5), 0.62, abs(lobeOff) > 1.5);
  outS.tierKind = tierKind;
  outS.lobeLenMul = select(1.0, lobeLenMul, tierKind == 1u);
  outS.dihedralRad = select((tcHash1(baseSeed + i * 97u) - 0.5) * 0.65, lobeOff * 0.18, tierKind == 1u);
  outS.isAccent = 0.0;

  let h = tcHash3(baseSeed + i * 257u + 31u);
  let fanH = tcHash3(baseSeed + grp5 * 733u + 109u);
  let fanIdx = select(0u, slot20 - 6u, tierKind == 1u);
  let pairSide = select(-1.0, 1.0, (fanIdx % 2u) == 0u);
  let pairH = tcHash3(baseSeed + (grp5 / 20u) * 1009u + (fanIdx / 2u) * 137u + 53u);
  let hubH = select(fanH, pairH, tierKind == 1u);

  if (biome == 0u) {
    let lean = select(select(0.02, -0.04, variant == 1u), 0.075, variant == 2u);
    let wMul = select(select(1.02, 1.24, variant == 1u), 0.90, variant == 2u);
    let tP0 = vec3<f32>(0.0, -0.01, 0.0); let tP1 = vec3<f32>(lean * 0.52 + 0.014, 0.48, -0.010); let tP2 = vec3<f32>(lean, 0.96, 0.0);
    let tierSel = (grp5 / 2u) % 7u;
    var posW: vec3<f32>;
    if (tierSel == 6u) {
      let sy = 0.84 + hubH.y * 0.16; let ang = hubH.x * 6.2831853;
      let sr = (1.02 - sy) * 0.42 * wMul * select(sqrt(hubH.z), 0.45 * hubH.z, tierKind == 0u);
      outS.axisDir = tcBuildPairedFanLobe(vec3<f32>(lean * sy + cos(ang) * sr, sy, sin(ang) * sr), normalize(vec3<f32>(cos(ang) * 0.78, 0.42, sin(ang) * 0.78)), tierKind, pairSide, 0.012, lobeIdx, lobeLenMul, 0.012, fanH, h, &posW);
      outS.uPos = posW; outS.leafSizeMul = 0.86; outS.radialDepth = clamp(select(0.65, 0.25, tierKind == 0u) + (sy - 0.84) * 2.0, 0.0, 1.0);
      outS.isAccent = select(0.0, 1.0, cryoFac > 0.22 && tierKind != 0u && h.z > 0.58);
      return outS;
    }
    let ty = 0.20 + f32(tierSel) * 0.132; let tr = (0.22 - f32(tierSel) * 0.029) * wMul; let bN = select(5u, 4u, tierSel >= 4u);
    let tC = tcQuadBez(tP0, tP1, tP2, clamp((ty + 0.01) / 0.97, 0.0, 1.0));
    let ba = rot + f32(tierSel) * 0.62 + (f32((grp5 / 14u) % bN) / f32(bN)) * 6.2831853;
    let sAlong = select(select(0.86 + 0.18 * hubH.y, 0.24 + 0.80 * sqrt(hubH.y), tierKind == 1u), 0.16 + 0.60 * hubH.y, tierKind == 0u);
    let bPt = tcQuadBez(tC, tC + vec3<f32>(cos(ba) * tr * 0.56, -0.050, sin(ba) * tr * 0.56), tC + vec3<f32>(cos(ba) * tr, -0.022, sin(ba) * tr), clamp(sAlong, 0.05, 1.04));
    let pairCtr = bPt + vec3<f32>(-sin(ba), 0.0, cos(ba)) * ((hubH.x - 0.5) * select(0.042, 0.068, tierKind == 0u) * wMul) + vec3<f32>(0.0, (hubH.z - 0.5) * select(0.026, 0.038, tierKind == 0u), 0.0);
    outS.axisDir = tcBuildPairedFanLobe(pairCtr, normalize(vec3<f32>(cos(ba), -0.26, sin(ba))), tierKind, pairSide, (0.018 + 0.032 * (1.0 - sAlong * 0.35)) * wMul, lobeIdx, lobeLenMul, 0.014, fanH, h, &posW);
    outS.uPos = posW; outS.leafSizeMul = 0.94; outS.radialDepth = clamp(select(sAlong * 0.85 + f32(tierSel) * 0.03, sAlong * 0.55, tierKind == 0u), 0.0, 1.0);
    outS.isAccent = select(0.0, 1.0, cryoFac > 0.20 && sAlong > 0.72 && tierKind != 0u && h.z > 0.56);
    return outS;
  }

  if (biome == 1u) {
    let forkH = select(select(0.42, 0.46, variant == 1u), 0.34, variant == 2u);
    let swayX = select(select(0.025, 0.045, variant == 1u), -0.050, variant == 2u);
    let limbN = select(5u, 4u, variant == 2u);
    let spread = select(select(0.31, 0.26, variant == 1u), 0.25, variant == 2u);
    let crownY = select(select(0.68, 0.72, variant == 1u), 0.70, variant == 2u);
    let crownCtr = vec3<f32>(swayX, crownY + 0.03, 0.0);
    let bSlot = (grp5 / 2u) % (limbN * 4u + 2u);
    var twigPt = vec3<f32>(swayX * 0.92, crownY + 0.19, -0.010);
    var sprayDir = normalize(vec3<f32>(cos(hubH.x * 6.2831853), 0.52, sin(hubH.x * 6.2831853)));
    var padR = 0.095;
    if (bSlot < limbN * 4u) {
      let li = bSlot / 4u; let sub = bSlot % 4u;
      let a = rot + (f32(li) / f32(limbN)) * 6.2831853;
      let forkPt = vec3<f32>(swayX, forkH * 0.92, 0.0);
      let pMid = vec3<f32>(swayX + cos(a) * spread * 0.52, forkH + (crownY - forkH) * 0.58, sin(a) * spread * 0.52);
      let pEnd = vec3<f32>(swayX + cos(a) * spread, crownY - 0.03 + f32(li % 2u) * 0.06, sin(a) * spread);
      let s0 = mix(pMid, pEnd, 0.28);
      if (tierKind == 0u) {
        twigPt = tcQuadBez(forkPt, pMid, pEnd, 0.38 + 0.58 * hubH.y) + vec3<f32>(0.0, 0.03 + hubH.z * 0.06, 0.0);
        sprayDir = normalize(twigPt - crownCtr + vec3<f32>(0.0, 0.18, 0.0)); padR = 0.115;
      } else if (sub == 0u) {
        twigPt = pEnd + vec3<f32>(cos(a) * 0.045, 0.032, sin(a) * 0.045);
        sprayDir = normalize(vec3<f32>(cos(a), 0.26, sin(a))); padR = 0.105;
      } else {
        let si = select(1u, 0u, sub == 1u); let a2 = a + select(-0.56, 0.56, si == 0u);
        let sEnd = s0 + vec3<f32>(cos(a2) * 0.145, 0.145 + f32(si) * 0.035, sin(a2) * 0.145);
        let ta = a2 + select(-0.46, 0.46, sub == 3u) * select(1.0, 0.0, sub == 1u);
        twigPt = sEnd + vec3<f32>(cos(ta) * 0.062, 0.045, sin(ta) * 0.062);
        sprayDir = normalize(vec3<f32>(cos(ta), 0.34, sin(ta))); padR = 0.095;
      }
    } else if (bSlot == limbN * 4u) { twigPt = vec3<f32>(swayX * 1.04, crownY + 0.09, 0.01); padR = 0.115; }
    padR = padR + 0.025;
    let jAng = hubH.x * 6.2831853; let jEl = (hubH.y - 0.42) * 1.05;
    let jRad = padR * select(select(0.76 + 0.28 * hubH.z, 0.22 + 0.78 * sqrt(hubH.z), tierKind == 1u), 0.18 + 0.62 * hubH.z, tierKind == 0u);
    let pairCtr = twigPt + vec3<f32>(cos(jAng) * cos(jEl), sin(jEl) * 0.68, sin(jAng) * cos(jEl)) * jRad;
    var posW: vec3<f32>;
    outS.axisDir = tcBuildPairedFanLobe(pairCtr, sprayDir, tierKind, pairSide, 0.022, lobeIdx, lobeLenMul, 0.016, fanH, h, &posW);
    outS.uPos = posW; outS.leafSizeMul = select(1.06, 1.02, tierKind == 2u);
    outS.radialDepth = clamp(length(outS.uPos - crownCtr) / 0.37, 0.0, 1.0);
    outS.isAccent = select(0.0, 1.0, tierKind == 2u || (outS.radialDepth > 0.76 && h.z > 0.80));
    return outS;
  }

  if (biome == 2u) {
    if (variant == 1u) {
      let top = vec3<f32>(0.138, 0.80, -0.028);
      let fIdx = i % 10u; let pairN = i / 10u; let side = select(-1.0, 1.0, (pairN % 2u) == 0u);
      let s = clamp((f32(pairN / 2u) + 0.5) / max(4.0, f32(total) / 20.0) + (h.y - 0.5) * 0.025, 0.06, 0.99);
      let a = rot + (f32(fIdx) / 10.0) * 6.2831853; let rise = select(0.05, 0.11, (fIdx % 2u) == 0u);
      let spinePt = tcQuadBez(top, top + vec3<f32>(cos(a) * 0.20, rise + 0.03, sin(a) * 0.20), top + vec3<f32>(cos(a) * 0.39, rise * 0.42 - 0.15, sin(a) * 0.39), s);
      let leafOut = normalize(vec3<f32>(-sin(a), 0.0, cos(a)) * side * 0.84 + vec3<f32>(cos(a), 0.0, sin(a)) * 0.38 + vec3<f32>(0.0, -0.46 - s * 0.44, 0.0));
      outS.uPos = spinePt + leafOut * ((0.068 * sin(clamp(s, 0.05, 0.98) * 3.14159) + 0.022) * 0.50);
      outS.axisDir = leafOut; outS.leafSizeMul = 1.42 * sin(clamp(s, 0.08, 0.96) * 3.14159) + 0.46;
      outS.radialDepth = clamp(select(0.32 + s * 0.68, 0.18 + s * 0.32, s < 0.24), 0.0, 1.0);
      outS.tierKind = select(1u, 0u, s < 0.22); outS.lobeLenMul = 1.0;
      return outS;
    }
    let leanX = select(0.03, -0.04, variant == 2u); let topY = select(0.70, 0.74, variant == 2u);
    let bIdx = (grp5 / 2u) % 7u;
    var padC = vec3<f32>(leanX, topY + 0.14, 0.0); var padR = 0.135;
    var sprayDir = normalize(vec3<f32>(cos(hubH.x * 6.2831853), 0.36, sin(hubH.x * 6.2831853)));
    if (bIdx < 5u) {
      let a = rot + (f32(bIdx) / 5.0) * 6.2831853; let reach = 0.28 + f32(bIdx % 2u) * 0.045;
      let bMid = vec3<f32>(leanX + cos(a) * reach * 0.54, topY + 0.055, sin(a) * reach * 0.54);
      let bEnd = vec3<f32>(leanX + cos(a) * reach, topY + 0.05 + f32(bIdx % 2u) * 0.045, sin(a) * reach);
      padC = select(bEnd, mix(bMid, bEnd, 0.42), tierKind == 0u);
      sprayDir = normalize(vec3<f32>(cos(a), 0.22, sin(a))); padR = select(0.125, 0.105, tierKind == 0u);
    } else if (bIdx == 5u && variant == 2u) {
      let a = rot + 0.4 + f32((grp5 / 14u) % 4u) * 1.570796;
      padC = vec3<f32>(leanX * 0.62 + cos(a) * 0.24, 0.54, sin(a) * 0.24);
      sprayDir = normalize(vec3<f32>(cos(a), 0.18, sin(a))); padR = 0.115;
    }
    let jAng = hubH.x * 6.2831853; let rDist = padR * select(0.24 + 0.76 * sqrt(hubH.z), 0.15 + 0.58 * hubH.z, tierKind == 0u);
    var posW: vec3<f32>;
    outS.axisDir = tcBuildPairedFanLobe(padC + vec3<f32>(cos(jAng) * rDist, (hubH.y - 0.44) * 0.56 * padR, sin(jAng) * rDist), sprayDir, tierKind, pairSide, 0.020, lobeIdx, lobeLenMul, 0.017, fanH, h, &posW);
    outS.uPos = posW; outS.leafSizeMul = 1.18;
    outS.radialDepth = clamp(length(outS.uPos - vec3<f32>(leanX, topY + 0.04, 0.0)) / 0.39, 0.0, 1.0);
    return outS;
  }

  if (biome == 3u) {
    let isBaobab = variant == 1u;
    let leanX = select(select(-0.03, 0.03, isBaobab), 0.05, variant == 2u);
    let forkY = select(0.45, 0.60, isBaobab);
    let rOut = select(select(0.32, 0.24, isBaobab), 0.27, variant == 2u);
    let bIdx = (grp5 / 2u) % 6u;
    var padC = vec3<f32>(leanX, select(0.77, 0.85, isBaobab), 0.0); var padR = select(0.185, 0.125, isBaobab);
    var sprayDir = normalize(vec3<f32>(cos(hubH.x * 6.2831853), 0.12, sin(hubH.x * 6.2831853)));
    if (bIdx < 5u) {
      let a = rot + (f32(bIdx) / 5.0) * 6.2831853;
      let hOut = select(select(0.69 + f32(bIdx % 2u) * 0.045, 0.81, variant == 2u && (bIdx % 2u) == 0u), 0.80 + f32(bIdx % 2u) * 0.04, isBaobab);
      let bMid = vec3<f32>(leanX + cos(a) * rOut * 0.54, forkY + (hOut - forkY) * select(0.72, 0.55, isBaobab), sin(a) * rOut * 0.54);
      let bEnd = vec3<f32>(leanX + cos(a) * rOut, hOut + 0.03, sin(a) * rOut);
      padC = select(bEnd, mix(bMid, bEnd, 0.55), tierKind == 0u);
      sprayDir = normalize(vec3<f32>(cos(a), select(0.08, 0.26, isBaobab), sin(a))); padR = select(0.165, 0.115, isBaobab);
    }
    padR = padR + 0.028;
    let jAng = hubH.x * 6.2831853; let rDist = padR * select(0.20 + 0.80 * sqrt(hubH.z), 0.12 + 0.55 * hubH.z, tierKind == 0u);
    let yTh = select(select(0.032, 0.068, isBaobab), 0.024, tierKind == 0u);
    var posW: vec3<f32>;
    outS.axisDir = tcBuildPairedFanLobe(padC + vec3<f32>(cos(jAng) * rDist, (hubH.y - 0.48) * yTh, sin(jAng) * rDist), sprayDir, tierKind, pairSide, 0.018, lobeIdx, lobeLenMul, 0.013, fanH, h, &posW);
    outS.uPos = posW; outS.leafSizeMul = select(0.88, 1.02, isBaobab);
    outS.radialDepth = clamp(length(outS.uPos - vec3<f32>(leanX, 0.72, 0.0)) / 0.41, 0.0, 1.0);
    return outS;
  }

  let stemN = select(5u, 6u, variant == 1u); let sIdx = (grp5 / 2u) % (stemN + 1u);
  var padC = vec3<f32>(0.0, 0.44, 0.0); var padR = 0.11;
  var sprayDir = normalize(vec3<f32>(cos(hubH.x * 6.2831853), 0.44, sin(hubH.x * 6.2831853)));
  if (sIdx < stemN) {
    let a = rot + (f32(sIdx) / f32(stemN)) * 6.2831853;
    let sH = 0.32 + f32(variant) * 0.035 + f32(sIdx % 2u) * 0.045;
    padC = vec3<f32>(cos(a) * select(0.24, 0.15, tierKind == 0u), sH + 0.06, sin(a) * select(0.24, 0.15, tierKind == 0u));
    sprayDir = normalize(vec3<f32>(cos(a), 0.36, sin(a))); padR = 0.10;
  }
  let jAng = hubH.x * 6.2831853;
  var posW: vec3<f32>;
  outS.axisDir = tcBuildPairedFanLobe(padC + vec3<f32>(cos(jAng) * sqrt(hubH.z), (hubH.y - 0.45) * 0.70, sin(jAng) * sqrt(hubH.z)) * padR, sprayDir, tierKind, pairSide, 0.012, lobeIdx, lobeLenMul, 0.011, fanH, h, &posW);
  outS.uPos = posW; outS.leafSizeMul = 0.86;
  outS.radialDepth = clamp(length(outS.uPos - vec3<f32>(0.0, 0.34, 0.0)) / 0.34, 0.0, 1.0);
  outS.isAccent = select(0.0, 1.0, (tierKind == 2u || outS.radialDepth > 0.60) && h.z > 0.78);
  return outS;
}

fn tcEmitTreeCanopy(treeIdx: u32, arch: u32, sliceIdx: u32, isLod0Pass: bool) {
  if ((!isLod0Pass && sliceIdx > 0u) || arch >= TC_ARCHETYPE_COUNT || treeIdx >= TC_MAX_PER_ARCH || se.camMeta.x < 0.5 || se.camMeta.z > 0.5 || se.camMeta.w > 0.5) { return; }
  let lod0Count = min(treeIndirectArgs[arch * 5u + 1u], TC_MAX_PER_ARCH);
  let lod1Count = min(treeIndirectArgs[(TC_ARCHETYPE_COUNT + arch) * 5u + 1u], TC_MAX_PER_ARCH);
  if (treeIdx >= max(lod0Count, lod1Count)) { return; }

  let inst = treeInstances[arch * TC_MAX_PER_ARCH + treeIdx];
  if (inst.scaleYawTintAlive.w < 0.5) { return; }

  let treeH = inst.posAndHeight.w; let treeW = treeH * inst.scaleYawTintAlive.x;
  let anchorPos = vec3<f32>(inst.posAndHeight.x, inst.posAndHeight.y, -inst.posAndHeight.z);
  let baseRel = anchorPos + u.tileRelCam.xyz;
  let camDist = length(baseRel);
  let lodScale = max(0.35, se.env.w);
  let heroCloseEnd = 22.0 * lodScale; let driftEnd = 24.0 * lodScale;
  let heroEnd = 42.0 * lodScale; let nearEnd = 95.0 * lodScale; let midEnd = 340.0 * lodScale;
  if ((isLod0Pass && camDist >= nearEnd) || (!isLod0Pass && (camDist < nearEnd || camDist >= midEnd))) { return; }

  if (camDist > 26.0) {
    let clip = u.viewProj * vec4<f32>(baseRel + vec3<f32>(0.0, treeH * 0.62, 0.0), 1.0);
    if (clip.w <= 0.5) { return; }
    let ndc = clip.xy / clip.w;
    if (abs(ndc.x) > 1.48 || abs(ndc.y) > 1.48) { return; }
  }

  let isHeroClose = isLod0Pass && camDist < heroCloseEnd;
  let isHero = isLod0Pass && camDist < heroEnd;
  let rawCap = select(se.counts.x, min(se.counts.x, se.counts.y), se.counts.y > 0u);
  let capLimit = select((rawCap * 88u) / 100u, rawCap, isHero || !isLod0Pass);
  if (capLimit == 0u || atomicLoad(&emittedCount) >= capLimit) { return; }

  // 16-way Z-slice parallel budgets: heroClose up to 1,280 (<22m), heroMid ~620, near ~240, far ~110 (55-60 FPS safe)
  let heroCloseCnt = (clamp((se.treeCfg.x * 32u) / 100u, 640u, 1280u) / 20u) * 20u;
  let heroMidCnt = (clamp((se.treeCfg.x * 16u) / 100u, 320u, 620u) / 20u) * 20u;
  let nearCnt = (clamp((se.treeCfg.x * 6u) / 100u, 140u, 240u) / 20u) * 20u;
  let farCnt = (clamp((se.treeCfg.y * 30u) / 100u, 70u, 110u) / 5u) * 5u;
  let puffCount = select(farCnt, select(nearCnt, select(heroMidCnt, heroCloseCnt, isHeroClose), isHero), isLod0Pass);

  let slices = select(1u, 16u, isLod0Pass);
  let sliceSize = (puffCount + slices - 1u) / slices;
  let iStart = sliceIdx * sliceSize; let iEnd = min(puffCount, iStart + sliceSize);
  if (iStart >= iEnd) { return; }
  let need = iEnd - iStart; let baseSlot = atomicAdd(&emittedCount, need);
  if (baseSlot >= capLimit) { return; }
  let writeCount = min(need, capLimit - baseSlot);

  let biome = arch / 3u; let variant = arch % 3u;
  let yaw = inst.scaleYawTintAlive.y; let cy = cos(yaw); let sy = sin(yaw); let tint = inst.scaleYawTintAlive.z;
  let alienFac = clamp(max((u.flora.b - u.flora.g * 0.55) * 1.45, (u.flora.r - u.flora.g * 0.95) * 1.15), 0.0, 1.0);
  let cryoFac = clamp((270.0 - u.planet.eqTemp) / 48.0, 0.0, 1.0);
  let baseLeafCol = pow(max(tcBiomeLeafAlbedo(biome, tint, alienFac), vec3<f32>(0.001)), vec3<f32>(1.30));

  let timeSec = se.env.y; let windStr = clamp(se.windMeta.x, 0.0, 1.8); let wDir = tcWindDir();
  let gustImp = tcEvalGustWave(vec2<f32>(inst.posAndHeight.x, inst.posAndHeight.z), wDir, timeSec);
  let atmo = clamp(u.cameraMeta.y, 0.0, 1.0);
  let swayScale = atmo * (0.025 + windStr * 0.032 + gustImp * 0.045) * select(1.0, 0.25, biome == 4u);
  let swayPh = tint * 12.56637;
  let gustX = sin(timeSec * (1.35 + windStr * 0.65) + swayPh) + 0.38 * cos(timeSec * 2.65 + swayPh * 1.7);
  let gustZ = cos(timeSec * (1.10 + windStr * 0.55) + swayPh * 0.8) * 0.45;
  let crownCenter = vec3<f32>(0.0, select(0.68, 0.36, biome == 4u), 0.0);
  let aaFloor = camDist * max(max(se.windMeta.y, 0.0005) * 0.22, 0.00016);
  let sizeMul = clamp(se.env.z, 0.60, 1.65);
  let densityComp = clamp(sqrt(1280.0 / max(110.0, f32(puffCount))), 0.92, 2.35);
  let fanSizeBase = clamp(treeW * 0.072, 0.24, 0.78) * sizeMul;
  let biomeWidthMul = select(select(select(select(0.95, 0.88, biome == 3u), select(1.16, 0.62, variant == 1u), biome == 2u), 1.06, biome == 1u), 0.68, biome == 0u);

  let L = normalize(u.sunDir.xyz); let dayFactor = smoothstep(-0.14, 0.28, L.y);
  let starTint = mix(vec3<f32>(1.0), u.starColor.rgb, 0.34);
  let skyAmbient = mix(vec3<f32>(0.05, 0.07, 0.12), mix(u.skyHorizon.rgb, u.atmo.rgb, 0.38), dayFactor * atmo);
  let groundBounce = u.landLow.rgb * (0.14 + 0.22 * dayFactor);
  let pressureBar = max(0.0, u.cameraMeta.z);
  let fogDensity = smoothstep(0.005, 0.12, pressureBar) * clamp(atmo * 0.92 + clamp(log2(1.0 + pressureBar) * 0.22, 0.0, 0.55), 0.0, 0.98);
  let expFogT = clamp((1.0 - exp(-camDist * (2.5 / max(u.extra.x, 1200.0)))) * fogDensity, 0.0, 0.96);
  let atmoFogColor = mix(vec3<f32>(0.016, 0.026, 0.058), u.skyHorizon.rgb * 1.12, dayFactor) * (0.30 + 0.70 * dayFactor);
  let farAlphaFade = select(1.0 - smoothstep(midEnd * 0.80, midEnd, camDist), 1.0, isLod0Pass);
  let allowDrift = isLod0Pass && camDist < driftEnd && atmo > 0.05 && biome != 0u;
  let autumnW = smoothstep(0.36, 0.92, tint) * select(0.0, 1.0, biome == 1u);
  let transShift = mix(mix(vec3<f32>(1.18, 1.48, 0.42), vec3<f32>(1.56, 0.98, 0.24), autumnW), vec3<f32>(1.28, 1.32, 1.38), alienFac);

  for (var k: u32 = 0u; k < writeCount; k = k + 1u) {
    let i = iStart + k;
    let baseSeed = arch * 196613u + treeIdx * 4099u;
    let h = tcHash3(baseSeed + i * 257u + 31u);
    let smp = tcSampleBiomeLeaf(biome, variant, i, puffCount, baseSeed, cryoFac);

    let isDrifting = allowDrift && smp.tierKind == 2u && (i % 5u) >= 3u;
    var uPos = smp.uPos; var driftFade: f32 = 1.0; var driftSpin: f32 = 0.0;
    if (isDrifting) {
      let ph = fract(timeSec * (0.095 + h.z * 0.085 + windStr * 0.035) + h.x);
      let driftDist = ph * (0.28 + windStr * 0.46 + gustImp * 0.26);
      let wLocal = tcRotY(vec3<f32>(wDir.x, 0.0, -wDir.y), cy, -sy);
      uPos = vec3<f32>(uPos.x + wLocal.x * driftDist + sin(ph * 14.0 + h.y * 6.2831853) * 0.075, max(0.03, uPos.y * (1.0 - ph * 0.92)), uPos.z + wLocal.z * driftDist + cos(ph * 11.0 + h.x * 6.28) * 0.06);
      driftFade = smoothstep(0.0, 0.08, ph) * (1.0 - smoothstep(0.86, 1.0, ph));
      driftSpin = timeSec * (2.6 + h.y * 2.4) + h.z * 6.2831853;
    }

    let lp = vec3<f32>(uPos.x * treeW, uPos.y * treeH, uPos.z * treeW);
    let hSway = max(0.0, lp.y);
    let outPos = anchorPos + tcRotY(lp + vec3<f32>(gustX * swayScale * hSway, 0.0, gustZ * swayScale * hSway), cy, sy);
    let crownRaw = uPos - crownCenter + vec3<f32>(0.0, 0.16, 0.0);
    let crownN = tcRotY(crownRaw / max(length(crownRaw), 1e-4), cy, sy);
    let leafAxisW = normalize(tcRotY(smp.axisDir, cy, sy));
    let refV = select(vec3<f32>(1.0, 0.0, 0.0), vec3<f32>(0.0, 1.0, 0.0), abs(leafAxisW.y) < 0.86);
    let leafSide = normalize(cross(refV, leafAxisW));
    let baseQ = tcQuatFromBasis(leafAxisW, leafSide, normalize(cross(leafAxisW, leafSide)));
    let flutter = sin(timeSec * (5.2 + windStr * 3.5) + h.x * 24.0 + swayPh + gustImp * 3.5) * (0.14 + windStr * 0.28 + gustImp * 0.22);
    let qFinal = normalize(tcQuatMul(tcQuatAxisAngle(leafAxisW, smp.dihedralRad + flutter + driftSpin), baseQ));

    // Proportional botanical leaf-fan sizing: lush overlapping bough-core pads + crisp 5-lobe fans
    let lodMul = select(densityComp * 1.48, select(densityComp * 0.98, select(densityComp * 0.86, densityComp * 1.16, isHeroClose), isHero), isLod0Pass);
    let szFan = fanSizeBase * smp.leafSizeMul * lodMul * (0.86 + h.z * 0.28);
    var sx: f32 = 0.06; var syS: f32 = 0.022; var sz: f32 = 0.006;
    if (smp.tierKind == 0u) {
      let coreMul = select(1.42, 1.24, isHeroClose);
      sx = max(szFan * 0.44 * coreMul, aaFloor * 1.25);
      syS = max(szFan * 0.30 * coreMul * max(biomeWidthMul, 0.86), aaFloor * 1.05);
      sz = max(szFan * 0.14 * coreMul, aaFloor * 0.55);
    } else if (isLod0Pass) {
      sx = max(szFan * smp.lobeLenMul * 0.36, aaFloor * 1.15);
      syS = max(szFan * 0.165 * biomeWidthMul, aaFloor * 0.90);
      sz = max(szFan * 0.048, aaFloor * 0.40);
    } else {
      let farSc = clamp(szFan * 0.92, 0.22, 1.15);
      sx = max(farSc, aaFloor * 1.35);
      syS = max(farSc * max(biomeWidthMul * 0.62, 0.56), aaFloor * 1.10);
      sz = max(farSc * 0.28, aaFloor * 0.52);
    }

    let sightVec = outPos + u.tileRelCam.xyz; let toSplat = sightVec / max(length(sightVec), 1e-4); let V = -toSplat;
    let leafN = tcQuatAxisZ(qFinal); let nFront = select(-leafN, leafN, dot(leafN, V) >= 0.0);
    let canopyShad = tcSampleCanopyShadow(outPos.x, -outPos.z, max(0.0, outPos.y - anchorPos.y));
    var crownAO: f32;
    if (smp.tierKind == 0u) { crownAO = mix(0.18, 0.44, clamp(smp.radialDepth * 0.65 + uPos.y * 0.35, 0.0, 1.0)); }
    else if (smp.tierKind == 2u) { crownAO = mix(0.94, 1.18, h.z); }
    else { crownAO = clamp(0.46 + smp.radialDepth * 0.48 + clamp((uPos.y - 0.18) * 1.15, 0.0, 1.0) * 0.22, 0.42, 1.14); }
    let shadeHue = mix(vec3<f32>(0.68, 0.92, 0.86), vec3<f32>(1.26, 1.08, 0.60), clamp(h.x * 0.58 + smp.radialDepth * 0.42, 0.0, 1.0));
    var leafTint = baseLeafCol * shadeHue * select(1.0, 0.84, smp.tierKind == 0u);
    var duskGlow = vec3<f32>(0.0);
    if (isDrifting) { leafTint = mix(leafTint, mix(vec3<f32>(1.38, 0.78, 0.22), vec3<f32>(0.26, 1.36, 1.28), alienFac), 0.55); }
    else if (smp.isAccent > 0.5) {
      if (biome == 0u) { leafTint = mix(leafTint, u.ice.rgb * 1.22, 0.72); }
      else if (biome == 1u) { let tc = mix(vec3<f32>(1.42, 0.82, 0.24), vec3<f32>(0.26, 1.44, 1.32), alienFac); leafTint = mix(leafTint, tc, 0.48); duskGlow = tc * alienFac * (0.85 + (1.0 - dayFactor) * 2.35); }
      else if (biome == 4u) { let bc = mix(select(vec3<f32>(1.32, 0.56, 0.72), vec3<f32>(1.36, 1.02, 0.28), h.x > 0.5), vec3<f32>(0.28, 1.46, 1.36), alienFac); leafTint = bc; duskGlow = bc * mix(0.22, 2.80, max(alienFac, (1.0 - dayFactor) * 0.85)); }
    }
    // Two-sided leaf lighting (`wind-maple/sunlight.js` L249-278): front specular gloss + backlit transmittance
    let ndlFront = dot(nFront, L); let frontLit = max(0.0, ndlFront) * canopyShad;
    let hSum = L + V; let H = hSum / max(length(hSum), 1e-4); let tierFx = select(1.0, 0.32, smp.tierKind == 0u);
    let sp1 = abs(dot(leafN, H)); let sp2 = sp1 * sp1; let sp4 = sp2 * sp2; let sp8 = sp4 * sp4;
    let specGloss = (sp8 * sp8 * sp8) * select(0.30, 0.42, biome == 2u && variant != 1u) * smoothstep(-0.08, 0.35, ndlFront) * dayFactor * canopyShad * tierFx;
    let backDot = max(0.0, -ndlFront); let bv = max(0.0, dot(toSplat, L));
    let through = (backDot * 0.65 + (bv * bv * bv) * (0.50 + 0.50 * backDot)) * (0.38 + 0.62 * smp.radialDepth) * dayFactor * (0.28 + 0.72 * canopyShad) * tierFx;
    let macroN = normalize(nFront * 0.68 + crownN * 0.32); let skyTop = smoothstep(-0.22, 0.88, macroN.y);
    let wrap = max(0.0, (dot(macroN, L) + 0.38) / 1.38) * 0.26 * canopyShad;
    let coolSky = skyAmbient * vec3<f32>(0.76, 0.88, 1.14) * (0.28 + 0.42 * skyTop) * (0.46 + 0.54 * canopyShad);
    var lit = leafTint * crownAO * (coolSky + groundBounce * (1.0 - skyTop) * 0.80 + starTint * (frontLit * 1.54 + wrap))
            + leafTint * starTint * transShift * (through * select(1.42, 1.82, biome == 1u || biome == 2u || biome == 3u))
            + mix(skyAmbient, starTint, 0.68) * specGloss + duskGlow;
    lit = clamp(mix(max(lit, vec3<f32>(0.0)), atmoFogColor, expFogT), vec3<f32>(0.0), vec3<f32>(16.0));
    let slot = baseSlot + k;
    splatPosShape[slot] = vec4<f32>(outPos, select(0.20, select(0.32, 0.28, smp.tierKind == 0u), isLod0Pass));
    splatAttrs[slot] = SplatAttr(
      vec4<f32>(sx, syS, sz, clamp(select(0.92, 0.94, isLod0Pass) * farAlphaFade * driftFade, 0.0, 1.0)),
      vec4<u32>(pack2x16float(qFinal.xy), pack2x16float(qFinal.zw), pack2x16float(lit.rg), pack2x16float(vec2<f32>(lit.b, 0.0)))
    );
  }
}

@compute @workgroup_size(64, 1, 1)
fn cs_emit_lod0_canopy_splats(@builtin(global_invocation_id) gid: vec3<u32>) { tcEmitTreeCanopy(gid.x, gid.y, gid.z, true); }

@compute @workgroup_size(64, 1, 1)
fn cs_emit_lod1_canopy_splats(@builtin(global_invocation_id) gid: vec3<u32>) { tcEmitTreeCanopy(gid.x, gid.y, gid.z, false); }
