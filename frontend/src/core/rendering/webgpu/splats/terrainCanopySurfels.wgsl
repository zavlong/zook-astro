// Zook Astro — Procedural 3DGS `#wind-maple` Micro-Leaf Rosette Canopy Emitter (WGSL)
//
// Portions adapted from Gaussian-Splat-Lite (`wind-maple`, `storm-meadow`, Apache-2.0):
// razor-crisp 4-10 cm folded 5-leaf fans (3k-12k leaves per hero tree), drooping conifer
// needle sprays, ordered pinnate palm leaflets, feathery acacia sheets, volumetric canopy
// self-shadowing, deep crown interior AO, and vivid linear HDR backlit subsurface glow.
//
// Concatenated after `samplePlanet.wgsl` + `planetCellNoise.wgsl`.
// Aligned 1:1 to branch/twig anchors in `terrainHeroTreeWoodSplats.wgsl` across 15 archetypes.
// Uses `canopyEmitBGL` (5 storage buffers @2..6 + `canopyShadowTex` @7 + `canopyShadowSampler` @8).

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
  uPos: vec3<f32>, axisDir: vec3<f32>, leafSizeMul: f32, radialDepth: f32, isAccent: f32,
};

fn tcHash1(n: u32) -> f32 {
  var x = n;
  x = ((x >> 16u) ^ x) * 0x45d9f3bu;
  x = ((x >> 16u) ^ x) * 0x45d9f3bu;
  x = (x >> 16u) ^ x;
  return f32(x & 0x00ffffffu) / 16777216.0;
}

fn tcHash3(seed: u32) -> vec3<f32> {
  return vec3<f32>(
    tcHash1(seed * 747796405u + 2891336453u),
    tcHash1(seed * 277803737u + 1442695041u),
    tcHash1(seed * 374761393u + 668265263u)
  );
}

fn tcRotY(p: vec3<f32>, cy: f32, sy: f32) -> vec3<f32> {
  return vec3<f32>(p.x * cy - p.z * sy, p.y, p.x * sy + p.z * cy);
}

fn tcQuatFromBasis(c0: vec3<f32>, c1: vec3<f32>, c2: vec3<f32>) -> vec4<f32> {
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

fn tcQuatAxisAngle(axis: vec3<f32>, angle: f32) -> vec4<f32> {
  let ha = angle * 0.5;
  return vec4<f32>(axis * sin(ha), cos(ha));
}

fn tcQuatMul(a: vec4<f32>, b: vec4<f32>) -> vec4<f32> {
  return vec4<f32>(
    a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y,
    a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x,
    a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w,
    a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z
  );
}

fn tcSampleCanopyShadow(eastM: f32, northM: f32, heightAboveGroundM: f32) -> f32 {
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

fn tcEvalGustWave(posEN: vec2<f32>, timeSec: f32) -> f32 {
  let ang = tcHash1(u.planet.planetSeed + 4127u) * 6.2831853;
  let wDir = vec2<f32>(cos(ang), sin(ang));
  let alongCam = dot(posEN - vec2<f32>(-u.tileRelCam.x, u.tileRelCam.z), wDir);
  var imp: f32 = 0.0;
  let gt = se.gustTimes;
  for (var k: u32 = 0u; k < 4u; k = k + 1u) {
    let tTrig = select(select(select(gt.x, gt.y, k == 1u), gt.z, k == 2u), gt.w, k == 3u);
    let dt = timeSec - tTrig;
    if (dt > 0.0 && dt < 12.0) {
      let dFront = alongCam - (dt * 19.0 - 28.0);
      imp = imp + exp(-dFront * dFront * 0.0065) * exp(-dt * 0.22) * 1.35;
    }
  }
  return imp;
}

fn tcBiomeLeafAlbedo(biome: u32, tint: f32, alienFac: f32) -> vec3<f32> {
  if (biome == 0u) { return u.flora.rgb * vec3<f32>(0.48, 0.78, 0.86); }
  if (biome == 1u) {
    let lushGreen = u.flora.rgb * vec3<f32>(0.72, 1.16, 0.56);
    let autumnGold = mix(vec3<f32>(1.28, 0.82, 0.24), vec3<f32>(1.18, 0.36, 0.16), smoothstep(0.55, 0.96, tint));
    let earthMaple = mix(lushGreen, autumnGold, smoothstep(0.32, 0.92, tint) * 0.72);
    let alienXeno = mix(vec3<f32>(0.18, 1.04, 0.92), vec3<f32>(0.86, 0.38, 1.16), tint);
    return mix(earthMaple, alienXeno, alienFac * 0.76);
  }
  if (biome == 2u) { return u.flora.rgb * vec3<f32>(0.52, 1.24, 0.56); }
  if (biome == 3u) { return mix(u.flora.rgb * vec3<f32>(1.04, 1.02, 0.48), u.landLow.rgb * vec3<f32>(0.98, 0.96, 0.46), 0.28); }
  return mix(u.flora.rgb * 0.72, u.landLow.rgb * 0.88, 0.32);
}

// Samples exact biome foliage hugging every limb & twig of `terrainHeroTreeWoodSplats.wgsl`.
fn tcSampleBiomeLeaf(biome: u32, variant: u32, i: u32, total: u32, h: vec3<f32>, fanH: vec3<f32>, cryoFac: f32) -> TcLeafSample {
  var outS: TcLeafSample;
  let rot = f32(variant) * 0.72;
  let fi = f32(i) / max(1.0, f32(total));

  if (biome == 0u) {
    // Biome 0: Crisp radiating conifer needle sprays along 6 bough tiers + spire apex
    let lean = select(select(0.02, -0.04, variant == 1u), 0.08, variant == 2u);
    let wMul = select(select(1.02, 1.24, variant == 1u), 0.90, variant == 2u);
    let tier = i % 7u;
    if (tier == 6u) {
      let sy = 0.84 + h.y * 0.17;
      let sr = (1.02 - sy) * 0.44 * wMul * sqrt(h.z);
      let ang = h.x * 6.2831853;
      outS.uPos = vec3<f32>(lean * sy + cos(ang) * sr, sy, sin(ang) * sr);
      outS.axisDir = normalize(vec3<f32>(cos(ang) * 0.72, 0.52, sin(ang) * 0.72));
      outS.leafSizeMul = 0.82;
      outS.radialDepth = clamp(0.55 + (sy - 0.84) * 2.5, 0.0, 1.0);
      outS.isAccent = select(0.0, 1.0, cryoFac > 0.25 && h.z > 0.62);
      return outS;
    }
    let ty = 0.20 + f32(tier) * 0.132;
    let tr = (0.21 - f32(tier) * 0.028) * wMul;
    let bN = select(5u, 4u, tier >= 4u);
    let ba = rot + f32(tier) * 0.62 + (f32((i / 7u) % bN) / f32(bN)) * 6.2831853;
    let sAlong = 0.18 + 0.86 * sqrt(h.y);
    let bLat = vec3<f32>(-sin(ba), 0.0, cos(ba));
    outS.uPos = vec3<f32>(lean * ty + cos(ba) * tr * sAlong, ty - 0.048 * sin(sAlong * 3.14159) - 0.024 * sAlong + (h.z - 0.5) * 0.036, sin(ba) * tr * sAlong) + bLat * ((h.x - 0.5) * 0.088 * (1.14 - sAlong * 0.35));
    outS.axisDir = normalize(vec3<f32>(cos(ba), -0.34, sin(ba)) + bLat * (h.x - 0.5) * 1.55 + vec3<f32>(0.0, (h.z - 0.55) * 0.55, 0.0));
    outS.leafSizeMul = 0.92;
    outS.radialDepth = clamp(sAlong * 0.85 + f32(tier) * 0.04, 0.0, 1.0);
    outS.isAccent = select(0.0, 1.0, cryoFac > 0.22 && sAlong > 0.72 && h.z > 0.58);
    return outS;
  }

  if (biome == 1u) {
    // Biome 1: `#wind-maple` dense folded 5-leaf rosettes hugging primary, secondary & 3 terminal shoots
    let forkH = select(select(0.42, 0.46, variant == 1u), 0.34, variant == 2u);
    let swayX = select(select(0.025, 0.045, variant == 1u), -0.05, variant == 2u);
    let limbN = select(4u, 5u, variant == 0u);
    let spread = select(select(0.30, 0.24, variant == 1u), 0.26, variant == 2u);
    let crownY = select(0.68, 0.72, variant == 1u);

    let lobeSlot = i % 5u;
    let groupIdx = i / 5u;
    let slotCount = limbN * 9u + 2u;
    let slot = groupIdx % slotCount;
    var anchorC = vec3<f32>(swayX, crownY + 0.19, 0.0);
    var lobeR = 0.105;
    if (slot < limbN) {
      let a = rot + (f32(slot) / f32(limbN)) * 6.2831853;
      anchorC = vec3<f32>(swayX + cos(a) * spread, crownY - 0.04 + f32(slot % 2u) * 0.06, sin(a) * spread);
      lobeR = 0.098;
    } else if (slot < limbN * 9u) {
      let rem = slot - limbN;
      let li = (rem / 8u) % limbN;
      let sub = rem % 8u;
      let si = sub / 4u;
      let ti = sub % 4u;
      let a = rot + (f32(li) / f32(limbN)) * 6.2831853;
      let pMid = vec3<f32>(swayX + cos(a) * spread * 0.52, forkH + (crownY - forkH) * 0.56, sin(a) * spread * 0.52);
      let pEnd = vec3<f32>(swayX + cos(a) * spread, crownY - 0.04 + f32(li % 2u) * 0.06, sin(a) * spread);
      let a2 = a + select(-0.58, 0.58, si == 0u);
      let sEnd = mix(pMid, pEnd, 0.25) + vec3<f32>(cos(a2) * 0.145, 0.15 + f32(si) * 0.035, sin(a2) * 0.145);
      if (ti == 0u) {
        anchorC = sEnd;
        lobeR = 0.095;
      } else {
        let ta = a2 + (f32(ti - 1u) - 1.0) * 0.46;
        anchorC = sEnd + vec3<f32>(cos(ta) * 0.078, 0.058 + f32((ti - 1u) % 2u) * 0.022, sin(ta) * 0.078);
        lobeR = 0.082;
      }
    } else if (slot == limbN * 9u) {
      anchorC = vec3<f32>(swayX, crownY + 0.10, 0.0);
      lobeR = 0.12;
    }

    // Shared 5-leaf petiole rosette hub using `fanH`, then fan the 5 crisp leaves outward!
    let jAng = fanH.x * 6.2831853;
    let jEl = (fanH.y - 0.44) * 1.15;
    let jDist = lobeR * (0.12 + 0.88 * sqrt(fanH.z));
    let fanBase = anchorC + vec3<f32>(cos(jAng) * cos(jEl), sin(jEl) * 0.72, sin(jAng) * cos(jEl)) * jDist;
    let lobeFanAng = (f32(lobeSlot) - 2.0) * 0.62 + jAng + (h.x - 0.5) * 0.14;
    let lobeDir = normalize(vec3<f32>(cos(lobeFanAng), 0.26 + (fanH.y - 0.5) * 0.48 + (h.y - 0.5) * 0.22, sin(lobeFanAng)));
    outS.uPos = fanBase + lobeDir * (0.011 + 0.004 * abs(f32(lobeSlot) - 2.0));
    outS.axisDir = lobeDir;
    outS.leafSizeMul = 1.08 - 0.14 * abs(f32(lobeSlot) - 2.0);
    outS.radialDepth = clamp(length(outS.uPos - vec3<f32>(swayX, crownY + 0.04, 0.0)) / 0.36, 0.0, 1.0);
    outS.isAccent = select(0.0, 1.0, outS.radialDepth > 0.70 && h.z > 0.74);
    return outS;
  }

  if (biome == 2u) {
    // Biome 2: Ordered pairs of drooping pinnate palm leaflets (v==1) or lush glossy tropical sprays
    if (variant == 1u) {
      let top = vec3<f32>(sin(1.45) * 0.14, 0.80, -0.028);
      let fIdx = i % 10u;
      let pairIdx = i / 10u;
      let side = select(-1.0, 1.0, (pairIdx % 2u) == 0u);
      let s = clamp((f32(pairIdx / 2u) + 0.5) / max(12.0, f32(total) / 20.0) + (h.y - 0.5) * 0.02, 0.06, 0.99);
      let a = rot + (f32(fIdx) / 10.0) * 6.2831853;
      let rise = select(0.05, 0.11, (fIdx % 2u) == 0u);
      let spinePt = top + vec3<f32>(cos(a) * s * 0.39, rise * sin(s * 1.9) - s * s * 0.145, sin(a) * s * 0.39);
      let leafletLen = 0.066 * sin(clamp(s, 0.05, 0.98) * 3.14159) + 0.022;
      let leafOut = normalize(vec3<f32>(-sin(a), 0.0, cos(a)) * side * 0.82 + vec3<f32>(cos(a), 0.0, sin(a)) * 0.42 + vec3<f32>(0.0, -0.48 - s * 0.40, 0.0));
      outS.uPos = spinePt + leafOut * (leafletLen * 0.48);
      outS.axisDir = leafOut;
      outS.leafSizeMul = 1.45 * sin(clamp(s, 0.08, 0.96) * 3.14159) + 0.45;
      outS.radialDepth = clamp(0.32 + s * 0.68, 0.0, 1.0);
      outS.isAccent = 0.0;
      return outS;
    }
    let leanX = select(0.03, -0.04, variant == 2u);
    let topY = select(0.70, 0.74, variant == 2u);
    let bIdx = i % 7u;
    var anchorC = vec3<f32>(leanX, topY + 0.14, 0.0);
    var lobeR = 0.14;
    if (bIdx < 5u) {
      let a = rot + (f32(bIdx) / 5.0) * 6.2831853;
      let reach = 0.28 + f32(bIdx % 2u) * 0.045;
      anchorC = vec3<f32>(leanX + cos(a) * reach, topY + 0.05 + f32(bIdx % 2u) * 0.045, sin(a) * reach);
      lobeR = 0.125;
    } else if (bIdx == 5u && variant == 2u) {
      let a = rot + 0.4 + fi * 6.2831853;
      anchorC = vec3<f32>(leanX * 0.7 + cos(a) * 0.22, 0.54, sin(a) * 0.22);
      lobeR = 0.115;
    }
    let jAng = h.x * 6.2831853;
    let rDist = sqrt(h.z);
    outS.uPos = anchorC + vec3<f32>(cos(jAng) * rDist, (h.y - 0.45) * 0.58, sin(jAng) * rDist) * lobeR;
    outS.axisDir = normalize(vec3<f32>(cos(jAng), 0.34 + (h.y - 0.5) * 0.48, sin(jAng)));
    outS.leafSizeMul = 1.18;
    outS.radialDepth = clamp(length(outS.uPos - vec3<f32>(leanX, topY + 0.04, 0.0)) / 0.38, 0.0, 1.0);
    outS.isAccent = 0.0;
    return outS;
  }

  if (biome == 3u) {
    // Biome 3: Feathery bipinnate acacia micro-leaflets (v==0,1) or sunlit baobab clusters (v==2)
    let leanX = select(-0.03, 0.04, variant == 2u);
    let bIdx = i % 6u;
    var anchorC = vec3<f32>(leanX, select(0.76, 0.84, variant == 2u), 0.0);
    var lobeR = select(0.18, 0.12, variant == 2u);
    if (bIdx < 5u) {
      let a = rot + (f32(bIdx) / 5.0) * 6.2831853;
      let rOut = select(select(0.27, 0.32, variant == 0u), 0.24, variant == 2u);
      let hOut = select(0.70 + f32(bIdx % 2u) * 0.045, 0.80 + f32(bIdx % 2u) * 0.04, variant == 2u);
      anchorC = vec3<f32>(leanX + cos(a) * rOut, hOut + 0.035, sin(a) * rOut);
      lobeR = select(0.155, 0.11, variant == 2u);
    }
    let jAng = h.x * 6.2831853;
    outS.uPos = anchorC + vec3<f32>(cos(jAng) * sqrt(h.z), (h.y - 0.5) * select(0.20, 0.48, variant == 2u), sin(jAng) * sqrt(h.z)) * lobeR;
    outS.axisDir = normalize(vec3<f32>(cos(jAng), 0.12 + (h.y - 0.5) * 0.22, sin(jAng)));
    outS.leafSizeMul = select(0.86, 1.02, variant == 2u);
    outS.radialDepth = clamp(length(outS.uPos - vec3<f32>(leanX, 0.72, 0.0)) / 0.40, 0.0, 1.0);
    outS.isAccent = 0.0;
    return outS;
  }

  // Biome 4: Chaparral / Alien Moorland — tight aromatic micro-leaf rosettes + blossoms / spore buds
  let stemN = select(5u, 6u, variant == 1u);
  let sIdx = i % (stemN + 1u);
  var anchorC = vec3<f32>(0.0, 0.44, 0.0);
  var lobeR = 0.115;
  if (sIdx < stemN) {
    let a = rot + (f32(sIdx) / f32(stemN)) * 6.2831853;
    anchorC = vec3<f32>(cos(a) * 0.24, 0.38 + f32(variant) * 0.03 + f32(sIdx % 2u) * 0.05, sin(a) * 0.24);
    lobeR = 0.105;
  }
  let jAng = h.x * 6.2831853;
  outS.uPos = anchorC + vec3<f32>(cos(jAng) * sqrt(h.z), (h.y - 0.45) * 0.72, sin(jAng) * sqrt(h.z)) * lobeR;
  outS.axisDir = normalize(vec3<f32>(cos(jAng), 0.42 + (h.y - 0.5) * 0.48, sin(jAng)));
  outS.leafSizeMul = 0.84;
  outS.radialDepth = clamp(length(outS.uPos - vec3<f32>(0.0, 0.34, 0.0)) / 0.34, 0.0, 1.0);
  outS.isAccent = select(0.0, 1.0, outS.radialDepth > 0.56 && h.z > 0.84);
  return outS;
}

fn tcEmitTreeCanopy(treeIdx: u32, arch: u32, isLod0Pass: bool) {
  if (arch >= TC_ARCHETYPE_COUNT || treeIdx >= TC_MAX_PER_ARCH || se.camMeta.x < 0.5 || se.camMeta.z > 0.5 || se.camMeta.w > 0.5) { return; }
  let lod0Count = min(treeIndirectArgs[arch * 5u + 1u], TC_MAX_PER_ARCH);
  let lod1Count = min(treeIndirectArgs[(TC_ARCHETYPE_COUNT + arch) * 5u + 1u], TC_MAX_PER_ARCH);
  if (treeIdx >= max(lod0Count, lod1Count)) { return; }

  let inst = treeInstances[arch * TC_MAX_PER_ARCH + treeIdx];
  if (inst.scaleYawTintAlive.w < 0.5) { return; }

  let treeH = inst.posAndHeight.w;
  let treeW = treeH * inst.scaleYawTintAlive.x;
  let anchorPos = vec3<f32>(inst.posAndHeight.x, inst.posAndHeight.y, -inst.posAndHeight.z);
  let baseRel = anchorPos + u.tileRelCam.xyz;
  let camDist = length(baseRel);
  let lodScale = max(0.35, se.env.w);
  let heroCloseEnd = 24.0 * lodScale;
  let heroEnd = 42.0 * lodScale;
  let nearEnd = 95.0 * lodScale;
  let midEnd = 340.0 * lodScale;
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

  // 3,000-12,000 razor-crisp micro-leaves per closest hero tree at high budgets (rounded to 5-leaf fans)
  let heroCloseCnt = (clamp(se.treeCfg.x * 2u, 1500u, 12000u) / 5u) * 5u;
  let heroMidCnt = (clamp((se.treeCfg.x * 11u) / 10u, 900u, 6000u) / 5u) * 5u;
  let nearCnt = (clamp(se.treeCfg.x / 3u, 320u, 1500u) / 5u) * 5u;
  let farCnt = clamp(se.treeCfg.y, 120u, 480u);
  let puffCount = select(farCnt, select(nearCnt, select(heroMidCnt, heroCloseCnt, isHeroClose), isHero), isLod0Pass);

  let baseSlot = atomicAdd(&emittedCount, puffCount);
  if (baseSlot >= capLimit) { return; }
  let writeCount = min(puffCount, capLimit - baseSlot);

  let biome = arch / 3u;
  let variant = arch % 3u;
  let yaw = inst.scaleYawTintAlive.y;
  let cy = cos(yaw);
  let sy = sin(yaw);
  let tint = inst.scaleYawTintAlive.z;

  let alienFac = clamp(max((u.flora.b - u.flora.g * 0.55) * 1.45, (u.flora.r - u.flora.g * 0.95) * 1.15), 0.0, 1.0);
  let cryoFac = clamp((270.0 - u.planet.eqTemp) / 48.0, 0.0, 1.0);
  let baseLeafCol = tcBiomeLeafAlbedo(biome, tint, alienFac);

  let timeSec = se.env.y;
  let windStr = clamp(se.windMeta.x, 0.0, 1.8);
  let gustImp = tcEvalGustWave(vec2<f32>(inst.posAndHeight.x, inst.posAndHeight.z), timeSec);
  let swayScale = clamp(u.cameraMeta.y, 0.0, 1.0) * (0.025 + windStr * 0.032 + gustImp * 0.045) * select(1.0, 0.25, biome == 4u);
  let swayPh = tint * 12.56637;
  let gustX = sin(timeSec * (1.35 + windStr * 0.65) + swayPh) + 0.38 * cos(timeSec * 2.65 + swayPh * 1.7);
  let gustZ = cos(timeSec * (1.10 + windStr * 0.55) + swayPh * 0.8) * 0.45;

  let crownCenter = vec3<f32>(0.0, select(0.68, 0.36, biome == 4u), 0.0);
  let aaFloor = camDist * max(max(se.windMeta.y, 0.0005) * 0.22, 0.00016);
  let sizeMul = clamp(se.env.z, 0.60, 1.65);
  let densityComp = clamp(sqrt(5200.0 / max(240.0, f32(puffCount))), 0.68, 2.20);

  let L = normalize(u.sunDir.xyz);
  let dayFactor = smoothstep(-0.14, 0.28, L.y);
  let atmo = clamp(u.cameraMeta.y, 0.0, 1.0);
  let starTint = mix(vec3<f32>(1.0), u.starColor.rgb, 0.34);
  let skyAmbient = mix(vec3<f32>(0.05, 0.07, 0.12), mix(u.skyHorizon.rgb, u.atmo.rgb, 0.38), dayFactor * atmo);
  let groundBounce = u.landLow.rgb * (0.14 + 0.22 * dayFactor);
  let pressureBar = max(0.0, u.cameraMeta.z);
  let fogDensity = smoothstep(0.005, 0.12, pressureBar) * clamp(atmo * 0.92 + clamp(log2(1.0 + pressureBar) * 0.22, 0.0, 0.55), 0.0, 0.98);
  let expFogT = clamp((1.0 - exp(-camDist * (2.5 / max(u.extra.x, 1200.0)))) * fogDensity, 0.0, 0.96);
  let atmoFogColor = mix(vec3<f32>(0.016, 0.026, 0.058), u.skyHorizon.rgb * 1.12, dayFactor) * (0.30 + 0.70 * dayFactor);
  let farAlphaFade = select(1.0 - smoothstep(midEnd * 0.80, midEnd, camDist), 1.0, isLod0Pass);

  let widthAspect = select(select(select(select(0.45, 0.36, biome == 3u), 0.24, biome == 2u && variant == 1u), 0.42, biome == 1u), 0.28, biome == 0u);
  let shapeAmt = select(0.24, select(0.34, 0.42, isHero), isLod0Pass);

  for (var i: u32 = 0u; i < writeCount; i = i + 1u) {
    let baseSeed = arch * 196613u + treeIdx * 4099u;
    let h = tcHash3(baseSeed + i * 257u + 31u);
    let fanH = tcHash3(baseSeed + (i / 5u) * 733u + 109u);
    let smp = tcSampleBiomeLeaf(biome, variant, i, puffCount, h, fanH, cryoFac);
    let lp = vec3<f32>(smp.uPos.x * treeW, smp.uPos.y * treeH, smp.uPos.z * treeW);
    let hSway = max(0.0, lp.y);
    let outPos = anchorPos + tcRotY(lp + vec3<f32>(gustX * swayScale * hSway, 0.0, gustZ * swayScale * hSway), cy, sy);

    let crownN = normalize(tcRotY(normalize(smp.uPos - crownCenter + vec3<f32>(0.0, 0.16, 0.0)), cy, sy));
    let leafAxisW = normalize(tcRotY(smp.axisDir, cy, sy));
    let refV = select(vec3<f32>(1.0, 0.0, 0.0), vec3<f32>(0.0, 1.0, 0.0), abs(leafAxisW.y) < 0.86);
    let leafSide = normalize(cross(refV, leafAxisW));
    let baseQ = tcQuatFromBasis(leafAxisW, leafSide, normalize(cross(leafAxisW, leafSide)));
    let foldAng = (h.y - 0.5) * select(0.76, 1.04, biome == 1u);
    let flutter = sin(timeSec * (5.4 + windStr * 3.6) + h.x * 24.0 + swayPh + gustImp * 3.5) * (0.14 + windStr * 0.28 + gustImp * 0.22);
    let qFinal = normalize(tcQuatMul(tcQuatAxisAngle(leafAxisW, foldAng + flutter), baseQ));

    // Real 4-10 cm botanical micro-leaf sizing on hero trees (`sx 0.05..0.11m`, `sy 0.022..0.045m`, `sz 0.006m`)
    let treeScale = clamp(max(treeW, treeH * 0.72) * 0.095, 0.72, 1.65);
    var sx: f32 = 0.08;
    var syS: f32 = 0.032;
    var sz: f32 = 0.006;
    if (isHeroClose) {
      let lx = clamp(mix(0.050, 0.110, h.z) * smp.leafSizeMul * sizeMul * clamp(densityComp, 0.78, 1.38), 0.045, 0.155);
      sx = max(lx, aaFloor * 1.12);
      syS = max(clamp(lx * widthAspect * (0.88 + h.y * 0.26), 0.018, 0.068), aaFloor * 0.90);
      sz = max(0.006 * sizeMul, aaFloor * 0.42);
    } else if (isHero) {
      let lx = clamp(mix(0.085, 0.185, h.z) * smp.leafSizeMul * sizeMul * treeScale * clamp(densityComp, 0.80, 1.55), 0.075, 0.28);
      sx = max(lx, aaFloor * 1.22);
      syS = max(lx * widthAspect * (0.95 + h.y * 0.28), aaFloor * 0.96);
      sz = max(0.012 * sizeMul, aaFloor * 0.46);
    } else {
      let clusterBase = select(0.56, 0.28, isLod0Pass) * treeScale * smp.leafSizeMul * sizeMul * (0.82 + h.z * 0.42);
      let lx = clamp(clusterBase, select(0.36, 0.18, isLod0Pass), select(2.8, 1.25, isLod0Pass));
      sx = max(lx, aaFloor * 1.35);
      syS = max(lx * max(widthAspect, 0.56), aaFloor * 1.08);
      sz = max(lx * 0.22, aaFloor * 0.55);
    }

    let viewDir = normalize(outPos + u.tileRelCam.xyz);
    let hAbove = max(0.0, outPos.y - anchorPos.y);
    let canopyShad = tcSampleCanopyShadow(outPos.x, -outPos.z, hAbove);
    let crownAO = clamp(0.18 + smp.radialDepth * 0.72 + clamp((smp.uPos.y - 0.18) * 1.25, 0.0, 1.0) * 0.35, 0.18, 1.25);

    // Wide sunlit / shaded / autumn / alien per-leaf hue variation
    let shadeHue = mix(vec3<f32>(0.68, 0.90, 0.88), vec3<f32>(1.26, 1.08, 0.62), clamp(h.x * 0.62 + smp.radialDepth * 0.38, 0.0, 1.0));
    var leafTint = baseLeafCol * shadeHue;
    var duskGlow = vec3<f32>(0.0);
    if (smp.isAccent > 0.5) {
      if (biome == 0u) {
        leafTint = mix(leafTint, u.ice.rgb * 1.22, 0.74);
      } else if (biome == 1u) {
        let glowCol = mix(vec3<f32>(1.45, 0.76, 0.24), vec3<f32>(0.26, 1.44, 1.32), alienFac);
        leafTint = mix(leafTint, glowCol, 0.52);
        duskGlow = glowCol * alienFac * (0.85 + (1.0 - dayFactor) * 2.40);
      } else if (biome == 4u) {
        let bloomCol = mix(select(vec3<f32>(1.32, 0.56, 0.72), vec3<f32>(1.36, 1.02, 0.28), h.x > 0.5), vec3<f32>(0.28, 1.46, 1.36), alienFac);
        leafTint = bloomCol;
        duskGlow = bloomCol * mix(0.22, 2.85, max(alienFac, (1.0 - dayFactor) * 0.85));
      }
    }

    let ndl = max(0.0, dot(crownN, L)) * canopyShad;
    let wrap = max(0.0, (dot(crownN, L) + 0.44) / 1.44) * 0.34 * canopyShad;
    let skyTop = smoothstep(-0.20, 0.88, crownN.y);
    let hVec = L - viewDir;
    let halfV = hVec / max(length(hVec), 1e-4);
    let glossSpec = select(0.0, pow(max(0.0, dot(crownN, halfV)), 16.0) * 0.65 * dayFactor * canopyShad, biome == 2u && variant != 1u);
    let sss = pow(max(0.0, dot(viewDir, L)), 4.0) * (0.55 + 0.95 * smp.radialDepth) * dayFactor * (0.30 + 0.70 * canopyShad) * select(1.85, 2.45, biome == 1u || biome == 2u || biome == 3u);
    let coolSky = skyAmbient * vec3<f32>(0.76, 0.88, 1.14) * (0.28 + 0.42 * skyTop) * (0.46 + 0.54 * canopyShad);

    var lit = leafTint * crownAO * (coolSky + groundBounce * (1.0 - skyTop) * 0.85 + starTint * (ndl * 1.62 + wrap)) +
              leafTint * starTint * vec3<f32>(1.28, 1.38, 0.52) * sss + skyAmbient * glossSpec + duskGlow;
    lit = clamp(mix(max(lit, vec3<f32>(0.0)), atmoFogColor, expFogT), vec3<f32>(0.0), vec3<f32>(16.0));

    let slot = baseSlot + i;
    splatPosShape[slot] = vec4<f32>(outPos, shapeAmt);
    splatAttrs[slot] = SplatAttr(
      vec4<f32>(sx, syS, sz, clamp(0.95 * farAlphaFade, 0.0, 1.0)),
      vec4<u32>(pack2x16float(qFinal.xy), pack2x16float(qFinal.zw), pack2x16float(lit.rg), pack2x16float(vec2<f32>(lit.b, 0.0)))
    );
  }
}

@compute @workgroup_size(64, 1, 1)
fn cs_emit_lod0_canopy_splats(@builtin(global_invocation_id) gid: vec3<u32>) { tcEmitTreeCanopy(gid.x, gid.y, true); }

@compute @workgroup_size(64, 1, 1)
fn cs_emit_lod1_canopy_splats(@builtin(global_invocation_id) gid: vec3<u32>) { tcEmitTreeCanopy(gid.x, gid.y, false); }
