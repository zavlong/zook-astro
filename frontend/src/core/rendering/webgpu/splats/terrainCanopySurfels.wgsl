// Zook Astro — Procedural 3DGS Folded Anisotropic Canopy Leaf/Frond/Needle Emitter (WGSL)
//
// Portions adapted from Gaussian-Splat-Lite (`wind-maple`, `storm-meadow`, Apache-2.0):
// thin folded anisotropic ellipsoidal leaf blades, dihedral twig roll, subsurface canopy
// translucency, and synchronized wind-gust flutter.
//
// Concatenated after `samplePlanet.wgsl` + `planetCellNoise.wgsl`.
// Emits LOD0 and LOD1 foliage splats matching exact `terrainTreeMesh.ts` branch-tip anchors
// for all 15 archetypes (5 biomes × 3 variants) into locked SoA buffers (5 storage buffers).

struct TerrainUniforms {
  viewProj: mat4x4<f32>,
  planet: PlanetParams,
  anchorDir: vec4<f32>,
  east: vec4<f32>,
  north: vec4<f32>,
  cameraMeta: vec4<f32>,
  sunDir: vec4<f32>,
  flags: vec4<f32>,
  oceanDeep: vec4<f32>,
  oceanShallow: vec4<f32>,
  landLow: vec4<f32>,
  landHigh: vec4<f32>,
  flora: vec4<f32>,
  ice: vec4<f32>,
  atmo: vec4<f32>,
  starColor: vec4<f32>,
  skyHorizon: vec4<f32>,
  extra: vec4<f32>,
  anchorCell: vec4<i32>,
  anchorFrac: vec4<f32>,
  tileRelCam: vec4<f32>,
  colonyMeta: vec4<f32>,
  colonyColor: vec4<f32>,
  colonyStyle: vec4<f32>,
};

struct TreeInstance {
  posAndHeight: vec4<f32>,
  scaleYawTintAlive: vec4<f32>,
};

struct SplatAttr {
  scaleAlpha: vec4<f32>,
  quatColor: vec4<u32>,
};

struct SplatEmitUniforms {
  counts: vec4<u32>,      // .x = maxSplats, .y = nearCanopyCap, .z = terrainSubDiv, .w = grassBladeBudget
  treeCfg: vec4<u32>,     // .x = lod0Puffs, .y = lod1Puffs, .z = fullTerrainMode, .w = ringCount
  env: vec4<f32>,         // .x = cloudCov, .y = timeSec, .z = sizeScale, .w = lodScale
  camMeta: vec4<f32>,     // .x = hasBio, .y = hasLiquid, .z = isMolten, .w = isNoSurface
  windMeta: vec4<f32>,    // .x = windStrength (0..1.8), .y = pixelRad (fovRad/height), .z = skyCloudCount, .w = cloudQualityInt
  gustTimes: vec4<f32>,   // last 4 manual gust trigger timestamps (-99 if inactive)
  cloudColor: vec4<f32>,  // .rgb = cloud albedo, .w = planetRadiusM
  wake0: vec4<f32>,
  wake1: vec4<f32>,
  wake2: vec4<f32>,
  extraCounts: vec4<u32>, // .x = atmoDustSplats, .y = skyCloudSplats, .z = grassMaxCap, .w = 0u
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

fn tcBiomeLeafAlbedo(biome: u32, tint: f32) -> vec3<f32> {
  if (biome == 0u) {
    return u.flora.rgb * vec3<f32>(0.58, 0.80, 0.88);
  }
  if (biome == 1u) {
    return u.flora.rgb * mix(vec3<f32>(0.88, 1.12, 0.78), vec3<f32>(1.24, 0.96, 0.58), tint * 0.56);
  }
  if (biome == 2u) {
    return u.flora.rgb * vec3<f32>(0.68, 1.24, 0.72);
  }
  if (biome == 3u) {
    return mix(u.flora.rgb * vec3<f32>(1.08, 1.04, 0.64), u.landLow.rgb * vec3<f32>(0.96, 1.04, 0.58), 0.25);
  }
  return mix(u.flora.rgb * 0.78, u.landLow.rgb * 0.96, 0.36);
}

// Exact unit-tree branch-tip anchor `(localPos, clusterRadius)` matching `terrainTreeMesh.ts`
// across all 15 archetypes (`5 biomes × 3 variants`).
fn tcSampleBranchAnchor(biome: u32, variant: u32, i: u32, total: u32, h: vec3<f32>) -> vec4<f32> {
  let fi = f32(i) / max(1.0, f32(total));
  let rot = f32(variant) * 0.72;
  if (biome == 0u) {
    // Subarctic conifer: 6 drooping needle whorls hugging curved trunk
    let lean = select(select(0.02, -0.04, variant == 1u), 0.08, variant == 2u);
    let wMul = select(select(1.02, 1.24, variant == 1u), 0.90, variant == 2u);
    let tier = i % 6u;
    let ty = 0.22 + f32(tier) * 0.13;
    let tr = (0.18 - f32(tier) * 0.028) * wMul;
    let ang = rot + f32(tier) * 0.48 + fi * 25.1327 + (h.x - 0.5) * 0.55;
    let rad = tr * (0.28 + 0.85 * sqrt(h.y));
    return vec4<f32>(lean * ty + cos(ang) * rad, ty + (h.z - 0.5) * 0.06, sin(ang) * rad, 0.072 * wMul);
  }
  if (biome == 1u) {
    // Temperate broadleaf (Oak, Maple, Birch): primary/secondary limb tips + upper crown dome
    let forkH = select(0.44, 0.34, variant == 2u);
    let swayX = select(select(0.02, 0.04, variant == 1u), -0.05, variant == 2u);
    let limbN = select(4u, 5u, variant == 0u);
    let spread = select(select(0.28, 0.21, variant == 1u), 0.24, variant == 2u);
    let crownY = select(0.68, 0.72, variant == 1u);
    let slot = i % (limbN * 2u + 2u);
    var c = vec3<f32>(swayX, crownY + 0.11, 0.0);
    var lobeR = 0.145;
    if (slot < limbN) {
      let a = rot + (f32(slot) / f32(limbN)) * 6.2831853;
      c = vec3<f32>(swayX + cos(a) * spread, crownY - 0.08 + f32(slot % 2u) * 0.06, sin(a) * spread);
      lobeR = 0.125;
    } else if (slot < limbN * 2u) {
      let li = slot - limbN;
      let a = rot + (f32(li) / f32(limbN)) * 6.2831853;
      let mid = vec3<f32>(swayX + cos(a) * spread * 0.54, forkH + (crownY - forkH) * 0.48, sin(a) * spread * 0.54);
      let a2 = a + select(-0.58, 0.58, (li % 2u) == 0u);
      c = mid + vec3<f32>(cos(a2) * 0.13, 0.14, sin(a2) * 0.13);
      lobeR = 0.11;
    } else if (slot == limbN * 2u + 1u) {
      c = vec3<f32>(swayX, crownY + 0.20, 0.0);
      lobeR = 0.095;
    }
    let jAng = h.x * 6.2831853;
    let jElev = (h.y - 0.45) * 1.15;
    let jDist = lobeR * (0.18 + 0.85 * sqrt(h.z));
    let off = vec3<f32>(cos(jAng) * cos(jElev), sin(jElev) * 0.72, sin(jAng) * cos(jElev)) * jDist;
    return vec4<f32>(c + off, 0.068);
  }
  if (biome == 2u) {
    // Tropical: arched fan palm (v==1) or buttressed kapok multi-tier crown
    if (variant == 1u) {
      let top = vec3<f32>(sin(1.45) * 0.13, 0.80, -0.025);
      let fIdx = i % 10u;
      let a = rot + (f32(fIdx) / 10.0) * 6.2831853;
      let rise = select(0.04, 0.09, (fIdx % 2u) == 0u);
      let along = 0.06 + h.y * 0.34;
      let drop = along * along * 0.95;
      let lat = (h.x - 0.5) * 0.06;
      return vec4<f32>(top.x + cos(a) * along - sin(a) * lat, top.y + rise - drop, top.z + sin(a) * along + cos(a) * lat, 0.066);
    }
    let leanX = select(0.03, -0.04, variant == 2u);
    let topY = select(0.70, 0.74, variant == 2u);
    let bIdx = i % 7u;
    var c = vec3<f32>(leanX, topY + 0.15, 0.0);
    var lobeR = 0.15;
    if (bIdx < 5u) {
      let a = rot + (f32(bIdx) / 5.0) * 6.2831853;
      let reach = 0.27 + f32(bIdx % 2u) * 0.04;
      c = vec3<f32>(leanX + cos(a) * reach, topY + 0.04 + f32(bIdx % 2u) * 0.04, sin(a) * reach);
      lobeR = 0.13;
    } else if (bIdx == 5u && variant == 2u) {
      let a = rot + 0.4 + fi * 6.2831853;
      c = vec3<f32>(leanX * 0.7 + cos(a) * 0.22, 0.54, sin(a) * 0.22);
      lobeR = 0.12;
    }
    let jAng = h.x * 6.2831853;
    let off = vec3<f32>(cos(jAng) * sqrt(h.z), (h.y - 0.45) * 0.65, sin(jAng) * sqrt(h.z)) * lobeR;
    return vec4<f32>(c + off, 0.072);
  }
  if (biome == 3u) {
    // Savanna umbrella acacia / baobab: 5 wide crooked limbs + flat parasol canopy
    let leanX = select(-0.03, 0.06, variant == 2u);
    let bIdx = i % 6u;
    var c = vec3<f32>(leanX, 0.79, 0.0);
    var lobeR = 0.16;
    if (bIdx < 5u) {
      let a = rot + (f32(bIdx) / 5.0) * 6.2831853;
      let rOut = select(0.25, 0.30, variant == 0u);
      let hOut = select(0.68 + f32(bIdx % 2u) * 0.05, 0.82, variant == 2u && bIdx == 0u);
      c = vec3<f32>(leanX + cos(a) * rOut, hOut + 0.035, sin(a) * rOut);
      lobeR = 0.14;
    }
    let jAng = h.x * 6.2831853;
    let off = vec3<f32>(cos(jAng) * sqrt(h.z), (h.y - 0.5) * 0.36, sin(jAng) * sqrt(h.z)) * lobeR;
    return vec4<f32>(c + off, 0.064);
  }
  // Shrubland / chaparral: 5..6 low grounded stems hugging y = 0.16..0.54
  let stemN = select(5u, 6u, variant == 1u);
  let sIdx = i % (stemN + 1u);
  var c = vec3<f32>(0.0, 0.42, 0.0);
  var lobeR = 0.12;
  if (sIdx < stemN) {
    let a = rot + (f32(sIdx) / f32(stemN)) * 6.2831853;
    c = vec3<f32>(cos(a) * 0.20, 0.34 + f32(variant) * 0.03 + f32(sIdx % 2u) * 0.04, sin(a) * 0.20);
    lobeR = 0.11;
  }
  let jAng = h.x * 6.2831853;
  let off = vec3<f32>(cos(jAng) * sqrt(h.z), (h.y - 0.45) * 0.85, sin(jAng) * sqrt(h.z)) * lobeR;
  return vec4<f32>(c + off, 0.088);
}

fn tcEvalGustWave(posEN: vec2<f32>, timeSec: f32) -> f32 {
  let ang = tcHash1(u.planet.planetSeed + 4127u) * 6.2831853;
  let wDir = vec2<f32>(cos(ang), sin(ang));
  let camEN = vec2<f32>(-u.tileRelCam.x, u.tileRelCam.z);
  let alongCam = dot(posEN - camEN, wDir);
  var imp: f32 = 0.0;
  let gt = se.gustTimes;
  for (var k: u32 = 0u; k < 4u; k = k + 1u) {
    var tTrig: f32 = gt.x;
    if (k == 1u) { tTrig = gt.y; }
    else if (k == 2u) { tTrig = gt.z; }
    else if (k == 3u) { tTrig = gt.w; }
    let dt = timeSec - tTrig;
    if (dt > 0.0 && dt < 12.0) {
      let dFront = alongCam - (dt * 19.0 - 28.0);
      imp = imp + exp(-dFront * dFront * 0.0065) * exp(-dt * 0.22) * 1.35;
    }
  }
  return imp;
}

fn tcEmitTreeCanopy(treeIdx: u32, arch: u32, isLod0Pass: bool) {
  if (arch >= TC_ARCHETYPE_COUNT || treeIdx >= TC_MAX_PER_ARCH || se.camMeta.x < 0.5 || se.camMeta.z > 0.5 || se.camMeta.w > 0.5) {
    return;
  }
  let lod0Count = min(treeIndirectArgs[arch * 5u + 1u], TC_MAX_PER_ARCH);
  let lod1Count = min(treeIndirectArgs[(TC_ARCHETYPE_COUNT + arch) * 5u + 1u], TC_MAX_PER_ARCH);
  let totalArchTrees = max(lod0Count, lod1Count);
  if (treeIdx >= totalArchTrees) {
    return;
  }

  let inst = treeInstances[arch * TC_MAX_PER_ARCH + treeIdx];
  if (inst.scaleYawTintAlive.w < 0.5) {
    return;
  }

  let treeH = inst.posAndHeight.w;
  let treeW = treeH * inst.scaleYawTintAlive.x;
  let anchorPos = vec3<f32>(inst.posAndHeight.x, inst.posAndHeight.y, -inst.posAndHeight.z);
  let baseRel = anchorPos + u.tileRelCam.xyz;
  let camDist = length(baseRel);
  let lodScale = max(0.35, se.env.w);
  let lod0End = 110.0 * lodScale;
  let lod1End = 360.0 * lodScale;

  if (isLod0Pass && camDist >= lod0End) {
    return;
  }
  if (!isLod0Pass && (camDist < lod0End || camDist >= lod1End)) {
    return;
  }

  // Frustum cull crowns outside camera cone (keep overhead boughs within 28 m)
  let crownRel = baseRel + vec3<f32>(0.0, treeH * 0.65, 0.0);
  if (camDist > 28.0) {
    let clip = u.viewProj * vec4<f32>(crownRel, 1.0);
    if (clip.w <= 0.5) {
      return;
    }
    let ndc = clip.xy / clip.w;
    if (abs(ndc.x) > 1.48 || abs(ndc.y) > 1.48) {
      return;
    }
  }

  // Budget both LOD0 & LOD1 cleanly within `se.counts.y` (`nearCanopyCap`)
  let capLimit = select(se.counts.x, min(se.counts.x, se.counts.y), se.counts.y > 0u);
  if (capLimit == 0u || atomicLoad(&emittedCount) >= capLimit) {
    return;
  }
  let puffCount = select(max(12u, se.treeCfg.y), max(36u, se.treeCfg.x), isLod0Pass);
  let baseSlot = atomicAdd(&emittedCount, puffCount);
  if (baseSlot >= capLimit) {
    return;
  }
  let writeCount = min(puffCount, capLimit - baseSlot);

  let biome = arch / 3u;
  let variant = arch % 3u;
  let yaw = inst.scaleYawTintAlive.y;
  let cy = cos(yaw);
  let sy = sin(yaw);
  let tint = inst.scaleYawTintAlive.z;
  let baseLeafCol = tcBiomeLeafAlbedo(biome, tint);

  let timeSec = se.env.y;
  let windStr = clamp(se.windMeta.x, 0.0, 1.8);
  let gustImp = tcEvalGustWave(vec2<f32>(inst.posAndHeight.x, inst.posAndHeight.z), timeSec);
  let swayScale = clamp(u.cameraMeta.y, 0.0, 1.0) * (0.025 + windStr * 0.032 + gustImp * 0.045) * select(1.0, 0.25, biome == 4u);
  let swayPh = tint * 12.56637;
  let gustX = sin(timeSec * (1.35 + windStr * 0.65) + swayPh) + 0.38 * cos(timeSec * 2.65 + swayPh * 1.7);
  let gustZ = cos(timeSec * (1.10 + windStr * 0.55) + swayPh * 0.8) * 0.45;

  let sizeMul = clamp(se.env.z, 0.5, 1.8) * select(1.80, 1.25, isLod0Pass);
  let crownCenter = vec3<f32>(0.0, select(0.68, 0.36, biome == 4u), 0.0);
  let pixelRad = max(se.windMeta.y, 0.0007);
  let aaFloor = camDist * max(pixelRad * 0.30, 0.00025);

  let L = normalize(u.sunDir.xyz);
  let dayFactor = smoothstep(-0.14, 0.28, L.y);
  let atmo = clamp(u.cameraMeta.y, 0.0, 1.0);
  let starTint = mix(vec3<f32>(1.0), u.starColor.rgb, 0.34);
  let skyAmbient = mix(vec3<f32>(0.08, 0.10, 0.14), mix(u.skyHorizon.rgb, u.atmo.rgb, 0.34), dayFactor * atmo);
  let pressureBar = max(0.0, u.cameraMeta.z);
  let fogDensity = smoothstep(0.005, 0.12, pressureBar) * clamp(atmo * 0.92 + clamp(log2(1.0 + pressureBar) * 0.22, 0.0, 0.55), 0.0, 0.98);
  let expFogT = clamp((1.0 - exp(-camDist * (2.6 / max(u.extra.x, 1200.0)))) * fogDensity, 0.0, 0.96);
  let atmoFogColor = mix(vec3<f32>(0.02, 0.032, 0.064), u.skyHorizon.rgb, dayFactor) * (0.35 + 0.65 * dayFactor);
  let farAlphaFade = select(1.0 - smoothstep(lod1End * 0.80, lod1End, camDist), 1.0, isLod0Pass);

  // Biome-specific leaf length-to-width proportions (`#wind-maple` folded blades vs conifer needles vs palm fronds)
  let widthAspect = select(
    select(select(select(0.82, 0.94, biome == 3u), 0.44, biome == 2u && variant == 1u), 0.88, biome == 1u),
    0.54,
    biome == 0u
  );
  let shapeAmt = select(0.18, 0.28, isLod0Pass);

  for (var i: u32 = 0u; i < writeCount; i = i + 1u) {
    let h = tcHash3(arch * 196613u + treeIdx * 4099u + i * 257u + 31u);
    let bAnchor = tcSampleBranchAnchor(biome, variant, i, puffCount, h);
    let lp = vec3<f32>(bAnchor.x * treeW, bAnchor.y * treeH, bAnchor.z * treeW);
    let swayed = lp + vec3<f32>(gustX * swayScale * lp.y, 0.0, gustZ * swayScale * lp.y);
    let rotOff = tcRotY(swayed, cy, sy);
    let outPos = anchorPos + rotOff;

    let outDir = normalize(bAnchor.xyz - crownCenter + vec3<f32>(0.0, 0.18, 0.0));
    let crownN = normalize(tcRotY(outDir, cy, sy));

    // `#wind-maple` folded leaf orientation along branch-tip normal + dihedral fold + gust flutter
    let refV = select(vec3<f32>(1.0, 0.0, 0.0), vec3<f32>(0.0, 1.0, 0.0), abs(crownN.y) < 0.85);
    let tang0 = normalize(cross(refV, crownN));
    let bitang0 = normalize(cross(crownN, tang0));
    let fanAng = h.x * 6.2831853;
    let leafDir = normalize(tang0 * cos(fanAng) + bitang0 * sin(fanAng) + crownN * (0.28 + h.y * 0.38));
    let leafSide = normalize(cross(crownN, leafDir));
    let leafUp = normalize(cross(leafDir, leafSide));
    let baseQ = tcQuatFromBasis(leafDir, leafSide, leafUp);

    let foldAng = (h.y - 0.5) * 0.72;
    let flutter = sin(timeSec * (3.6 + windStr * 2.5) + h.x * 18.84 + swayPh + gustImp * 2.8) * (0.12 + windStr * 0.22 + gustImp * 0.18);
    let qFinal = normalize(tcQuatMul(tcQuatAxisAngle(leafDir, foldAng + flutter), baseQ));

    // Crisp painterly folded `#wind-maple` leaf/frond/needle clusters with pixel-floor AA
    let leafL = clamp(bAnchor.w * max(treeW, treeH * 0.72) * sizeMul * (0.85 + h.z * 0.42), 0.36, select(3.6, 2.0, isLod0Pass));
    let leafW = leafL * widthAspect * (0.88 + h.y * 0.28);
    let sx = max(leafL * 0.44, aaFloor * 1.40);
    let sy = max(leafW * 0.24, aaFloor * 1.05);
    let sz = max(leafW * 0.08, aaFloor * 0.55);
    let scaleV = vec3<f32>(sx, sy, sz);

    // Painterly botanical shading: top sky highlights, crown height AO, warm backlit translucency
    let viewDir = normalize(outPos + u.tileRelCam.xyz);
    let hAO = clamp(0.46 + (bAnchor.y - 0.18) * 0.76, 0.42, 1.0);
    let leafTint = baseLeafCol * mix(vec3<f32>(0.84, 0.96, 0.82), vec3<f32>(1.18, 1.06, 0.74), h.x);
    let ndl = max(0.0, dot(crownN, L));
    let wrap = max(0.0, (dot(crownN, L) + 0.48) / 1.48) * 0.44;
    let skyTop = smoothstep(-0.15, 0.85, crownN.y);
    let sss = pow(max(0.0, dot(viewDir, L)), 3.2) * (0.50 + 0.50 * hAO) * dayFactor;
    let shade = hAO * (0.84 + skyTop * 0.24);
    var lit = leafTint * shade * (skyAmbient * (0.42 + 0.34 * skyTop) + starTint * (ndl * 1.14 + wrap)) +
              leafTint * starTint * vec3<f32>(1.26, 1.36, 0.58) * sss;
    lit = lit / (vec3<f32>(0.88) + lit * 0.30);
    lit = mix(lit, atmoFogColor, expFogT);
    lit = clamp(lit, vec3<f32>(0.0), vec3<f32>(16.0));

    let slot = baseSlot + i;
    splatPosShape[slot] = vec4<f32>(outPos, shapeAmt);
    splatAttrs[slot] = SplatAttr(
      vec4<f32>(scaleV, clamp(0.92 * farAlphaFade, 0.0, 1.0)),
      vec4<u32>(
        pack2x16float(qFinal.xy),
        pack2x16float(qFinal.zw),
        pack2x16float(lit.rg),
        pack2x16float(vec2<f32>(lit.b, 0.0))
      )
    );
  }
}

@compute @workgroup_size(64, 1, 1)
fn cs_emit_lod0_canopy_splats(@builtin(global_invocation_id) gid: vec3<u32>) {
  tcEmitTreeCanopy(gid.x, gid.y, true);
}

@compute @workgroup_size(64, 1, 1)
fn cs_emit_lod1_canopy_splats(@builtin(global_invocation_id) gid: vec3<u32>) {
  tcEmitTreeCanopy(gid.x, gid.y, false);
}
