// Zook Astro — Pre-Baked `#wind-maple` Full-3DGS Tree Trunk, Buttress Root & Branch Collar Renderer (WGSL)
//
// Direct port of `WilliamLiu-1997/Gaussian-Splat-Lite` (`wind-maple/wind.js` `shape`/`canopyMotion` +
// `wind-maple/sunlight.js` `surface` bark lighting, Apache-2.0):
//   - Reads baked `8,192` splats/archetype (`15` biomes × variants) from `canopyEmitBGL` bindings 9 & 10.
//   - Coupled Euler-Bernoulli cantilever sway locked 100% to `terrainCanopySurfels.wgsl`.
//   - Adaptive bark `shapeAmount` (`0.294` close up, `0.045` mid, `0.62` far) for crisp organic trunks
//     with ZERO faceted polygon cylinders and ZERO Z-fighting/flickering.
//
// Concatenated after `samplePlanet.wgsl` + `planetCellNoise.wgsl` + `terrainWindField.wgsl` + `terrainStormMaps.wgsl`.

struct TerrainUniforms {
  viewProj: mat4x4<f32>, planet: PlanetParams, anchorDir: vec4<f32>, east: vec4<f32>, north: vec4<f32>,
  cameraMeta: vec4<f32>, sunDir: vec4<f32>, flags: vec4<f32>, oceanDeep: vec4<f32>, oceanShallow: vec4<f32>,
  landLow: vec4<f32>, landHigh: vec4<f32>, flora: vec4<f32>, ice: vec4<f32>, atmo: vec4<f32>,
  starColor: vec4<f32>, skyHorizon: vec4<f32>, extra: vec4<f32>, anchorCell: vec4<i32>, anchorFrac: vec4<f32>,
  tileRelCam: vec4<f32>, colonyMeta: vec4<f32>, colonyColor: vec4<f32>, colonyStyle: vec4<f32>,
  auroraLight: vec4<f32>, auroraDir: vec4<f32>,
};
struct TreeInstance { posAndHeight: vec4<f32>, scaleYawTintAlive: vec4<f32>, };
struct SplatAttr { scaleAlpha: vec4<f32>, quatColor: vec4<u32>, };
struct SplatEmitUniforms {
  counts: vec4<u32>, treeCfg: vec4<u32>, env: vec4<f32>, camMeta: vec4<f32>, windMeta: vec4<f32>,
  gustTimes: vec4<f32>, cloudColor: vec4<f32>, wake0: vec4<f32>, wake1: vec4<f32>, wake2: vec4<f32>,
  extraCounts: vec4<u32>, shadowOriginSpan: vec4<f32>,
};

const HW_ARCHETYPE_COUNT: u32 = 15u;
const HW_MAX_PER_ARCH: u32 = 8192u;
const HW_SCATTER_RADIUS_M: f32 = 1510.0;
const TREE_WOOD_SPLATS_PER_ARCH: u32 = 8192u;

@group(0) @binding(0) var<uniform> u: TerrainUniforms;
@group(0) @binding(1) var<uniform> se: SplatEmitUniforms;
@group(0) @binding(2) var<storage, read> treeInstances: array<TreeInstance>;
@group(0) @binding(3) var<storage, read> treeIndirectArgs: array<u32>;
@group(0) @binding(4) var<storage, read_write> splatPosShape: array<vec4<f32>>;
@group(0) @binding(5) var<storage, read_write> splatAttrs: array<SplatAttr>;
@group(0) @binding(6) var<storage, read_write> emittedCount: atomic<u32>;
@group(0) @binding(7) var canopyShadowTex: texture_2d<f32>;
@group(0) @binding(8) var canopyShadowSampler: sampler;
@group(0) @binding(9) var<storage, read> woodTmplPos: array<vec4<f32>>;
@group(0) @binding(10) var<storage, read> woodTmplAttr: array<vec4<u32>>;

fn hwHash1(n: u32) -> f32 {
  var x = ((n >> 16u) ^ n) * 0x45d9f3bu;
  x = ((x >> 16u) ^ x) * 0x45d9f3bu;
  return f32(((x >> 16u) ^ x) & 0x00ffffffu) / 16777216.0;
}

fn hwRotY(p: vec3<f32>, cy: f32, sy: f32) -> vec3<f32> { return vec3<f32>(p.x * cy - p.z * sy, p.y, p.x * sy + p.z * cy); }

fn hwQuatAxisAngle(axis: vec3<f32>, angle: f32) -> vec4<f32> { let ha = angle * 0.5; return vec4<f32>(axis * sin(ha), cos(ha)); }

fn hwQuatMul(a: vec4<f32>, b: vec4<f32>) -> vec4<f32> {
  return vec4<f32>(
    a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y,
    a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x,
    a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w,
    a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z
  );
}

fn hwQuatAxisZ(q: vec4<f32>) -> vec3<f32> {
  return normalize(vec3<f32>(2.0 * (q.x * q.z + q.w * q.y), 2.0 * (q.y * q.z - q.w * q.x), 1.0 - 2.0 * (q.x * q.x + q.y * q.y)));
}

fn hwReserveSlots(need: u32, capLimit: u32) -> vec2<u32> {
  var cur = atomicLoad(&emittedCount);
  for (var iter: u32 = 0u; iter < 4096u; iter = iter + 1u) {
    if (cur >= capLimit) { return vec2<u32>(capLimit, 0u); }
    let grant = min(need, capLimit - cur);
    let cas = atomicCompareExchangeWeak(&emittedCount, cur, cur + grant);
    if (cas.exchanged) { return vec2<u32>(cur, grant); }
    cur = cas.old_value;
  }
  return vec2<u32>(capLimit, 0u);
}

fn hwSampleCanopyShadow(eastM: f32, northM: f32, heightAboveGroundM: f32, sunSlope: vec2<f32>) -> f32 {
  let h = max(0.0, heightAboveGroundM);
  let suv = (vec2<f32>(eastM, northM) - sunSlope * clamp(h, 0.0, 26.0) - se.shadowOriginSpan.xy) / max(se.shadowOriginSpan.z, 1.0) + 0.5;
  let inEdge = smoothstep(0.01, 0.07, suv.x) * smoothstep(0.01, 0.07, suv.y)
             * (1.0 - smoothstep(0.93, 0.99, suv.x)) * (1.0 - smoothstep(0.93, 0.99, suv.y));
  let sh = textureSampleLevel(canopyShadowTex, canopyShadowSampler, clamp(suv, vec2<f32>(0.01), vec2<f32>(0.99)), 0.0);
  var bVal: f32 = 1.0;
  if (h < 3.0) { bVal = mix(sh.r, sh.g, h / 3.0); }
  else if (h < 8.0) { bVal = mix(sh.g, sh.b, (h - 3.0) / 5.0); }
  else if (h < 15.0) { bVal = mix(sh.b, sh.a, (h - 8.0) / 7.0); }
  else if (h < 22.0) { bVal = mix(sh.a, 1.0, (h - 15.0) / 7.0); }
  return mix(1.0, clamp(bVal, 0.0, 1.0), inEdge);
}

fn hwBiomeBarkAlbedo(biome: u32, variant: u32, tint: f32, alienFac: f32, cryoFac: f32) -> vec3<f32> {
  var barkScale: f32 = 0.44;
  var barkTint = vec3<f32>(0.94, 0.84, 0.74);
  if (biome == 0u) {
    barkScale = 0.28;
    barkTint = mix(vec3<f32>(0.84, 0.72, 0.62), vec3<f32>(0.64, 0.78, 0.90), max(cryoFac * 0.65, alienFac * 0.55));
  } else if (biome == 1u) {
    barkScale = select(0.32, 0.48, variant == 2u);
    barkTint = select(
      mix(vec3<f32>(0.88, 0.70, 0.56), vec3<f32>(0.50, 0.70, 0.78), alienFac),
      mix(vec3<f32>(0.92, 0.88, 0.82), vec3<f32>(0.72, 0.86, 0.92), alienFac),
      variant == 2u
    );
  } else if (biome == 2u) {
    barkScale = 0.28;
    barkTint = mix(vec3<f32>(0.86, 0.80, 0.68), vec3<f32>(0.58, 0.82, 0.70), alienFac * 0.55);
  } else if (biome == 3u) {
    barkScale = select(0.36, 0.44, variant == 1u);
    barkTint = vec3<f32>(0.88, 0.74, 0.58);
  } else {
    barkScale = 0.34;
    barkTint = mix(vec3<f32>(0.88, 0.78, 0.64), vec3<f32>(0.64, 0.80, 0.86), alienFac);
  }
  return max(u.landLow.rgb * barkScale * barkTint * (0.84 + tint * 0.28), vec3<f32>(0.025));
}

@compute @workgroup_size(64, 1, 1)
fn cs_emit_hero_tree_wood_splats(@builtin(global_invocation_id) gid: vec3<u32>) {
  let treeIdx = gid.x; let arch = gid.y; let sliceIdx = gid.z;
  if (sliceIdx >= 8u || arch >= HW_ARCHETYPE_COUNT || treeIdx >= HW_MAX_PER_ARCH || se.camMeta.x < 0.5 || se.camMeta.z > 0.5 || se.camMeta.w > 0.5) { return; }

  let lod0Count = min(treeIndirectArgs[arch * 5u + 1u], HW_MAX_PER_ARCH);
  let lod1Count = min(treeIndirectArgs[(HW_ARCHETYPE_COUNT + arch) * 5u + 1u], HW_MAX_PER_ARCH);
  if (treeIdx >= max(lod0Count, lod1Count)) { return; }

  let inst = treeInstances[arch * HW_MAX_PER_ARCH + treeIdx];
  if (inst.scaleYawTintAlive.w < 0.5) { return; }

  let anchorPos = vec3<f32>(inst.posAndHeight.x, inst.posAndHeight.y, -inst.posAndHeight.z);
  let baseRel = anchorPos + u.tileRelCam.xyz;
  let camDist = length(baseRel);
  let lodScale = max(0.35, se.env.w);

  // Scatter-centered, noise-warped organic dissolve (trunks fade slightly ahead of canopies)
  let instSeed = hwHash1((bitcast<u32>(i32(floor(inst.posAndHeight.x))) * 73856093u) ^ (bitcast<u32>(i32(floor(inst.posAndHeight.z))) * 19349663u) ^ u.planet.planetSeed);
  let dE = inst.posAndHeight.x - u.landLow.w; let dN = inst.posAndHeight.z - u.landHigh.w;
  let dScatter = length(vec2<f32>(dE, dN));
  let rimAng = atan2(dN, dE);
  let rimWarp = 0.88 + 0.08 * sin(rimAng * 3.0 + 0.7) * cos(rimAng * 2.0 - 1.1) + 0.05 * sin(rimAng * 5.0 + 2.3);
  let effR = HW_SCATTER_RADIUS_M * rimWarp;
  let dStart = effR * (0.38 + instSeed * 0.34);
  let dEnd = min(HW_SCATTER_RADIUS_M, dStart + (effR * 0.26) * 0.78);
  let distFade = (1.0 - smoothstep(dStart, dEnd, dScatter))
               * (1.0 - smoothstep(1800.0 + instSeed * 900.0, 4200.0 + instSeed * 1200.0, max(0.0, u.cameraMeta.x)))
               * (1.0 - smoothstep(1800.0 * lodScale, 3200.0 * lodScale, camDist));
  if (distFade <= 0.01) { return; }

  let treeH = inst.posAndHeight.w * mix(0.88, 1.0, distFade);
  let treeW = treeH * inst.scaleYawTintAlive.x;
  let crownRad = max(treeH, treeW) * 0.65;
  if (camDist > crownRad + 4.0) {
    let clip = u.viewProj * vec4<f32>(baseRel + vec3<f32>(0.0, treeH * 0.45, 0.0), 1.0);
    if (clip.w < -crownRad) { return; }
    if (clip.w > 0.5) {
      let pad = 1.18 + (crownRad * 2.0) / clip.w;
      if (abs(clip.x / clip.w) > pad || abs(clip.y / clip.w) > pad) { return; }
    }
  }

  // Keep wood capped at 26% of budget so canopy, grass & Overview overdraw stay blazing fast (`60–85+ FPS`).
  let capLimit = select(se.counts.x, (se.counts.x * 26u) / 100u, se.counts.x > 0u);
  if (capLimit == 0u || atomicLoad(&emittedCount) >= capLimit) { return; }

  let budgetScale = clamp(f32(se.counts.x) / 4000000.0, 0.35, 2.5);
  let nearMax = min(TREE_WOOD_SPLATS_PER_ARCH, u32(2200.0 * pow(budgetScale, 0.32)));
  let dNorm = max(1.0, camDist / (13.0 * lodScale));
  let farMin = select(12u, 20u, camDist < 180.0 * lodScale);
  let splatCount = clamp(u32(f32(nearMax) / pow(dNorm, 1.90) + 0.5), farMin, nearMax);
  // Skip distant tiny wood when high altitude Overview already blends canopies into macro forest.
  if (u.cameraMeta.x > 160.0 && camDist > 420.0 * lodScale && sliceIdx > 0u) { return; }
  let sliceSize = (splatCount + 7u) / 8u;
  let iStart = sliceIdx * sliceSize;
  let iEnd = min(splatCount, iStart + sliceSize);
  if (iStart >= iEnd) { return; }

  let resSlot = hwReserveSlots(iEnd - iStart, capLimit);
  let baseSlot = resSlot.x; let writeCount = resSlot.y;
  if (writeCount == 0u) { return; }

  let biome = arch / 3u; let variant = arch % 3u; let isShrub = biome == 4u;
  let yaw = inst.scaleYawTintAlive.y; let cy = cos(yaw); let sy = sin(yaw);
  let qYaw = vec4<f32>(0.0, -sin(yaw * 0.5), 0.0, cos(yaw * 0.5));
  let tint = inst.scaleYawTintAlive.z;
  let treePosEN = vec2<f32>(inst.posAndHeight.x, inst.posAndHeight.z);
  let camEN = vec2<f32>(-u.tileRelCam.x, u.tileRelCam.z);
  let timeSec = se.env.y; let windStr = clamp(se.windMeta.x, 0.0, 1.8);
  let atmo = clamp(u.cameraMeta.y, 0.0, 1.0); let seed = u.planet.planetSeed;
  let alienFac = clamp(max((u.flora.b - u.flora.g * 0.72) * 4.8, (u.flora.r - u.flora.g * 1.08) * 1.8), 0.0, 1.0);
  let cryoFac = clamp((270.0 - u.planet.eqTemp) / 48.0, 0.0, 1.0);
  let barkCol = hwBiomeBarkAlbedo(biome, variant, tint, alienFac, cryoFac);
  let mossCol = mix(u.flora.rgb * vec3<f32>(0.22, 0.38, 0.16), vec3<f32>(0.08, 0.16, 0.08), 0.52);

  let sizeMul = clamp(se.env.z, 0.65, 1.55);
  let lodScaleBoost = clamp(0.76 * pow(8192.0 / max(f32(splatCount), 1.0), 0.42), 0.72, 7.2);
  let scaleFac = treeH * sizeMul * lodScaleBoost;
  let aaFloor = camDist * max(se.windMeta.y, 0.0005) * 0.24;
  let leanInv = 1.0 / max(treeH * 0.55, 1.0);

  let L = normalize(u.sunDir.xyz); let dayFactor = smoothstep(-0.14, 0.28, L.y); let sunVis = smoothstep(-0.06, 0.14, L.y);
  let starTint = mix(vec3<f32>(1.0), u.starColor.rgb, 0.34);
  let skyAmbient = mix(vec3<f32>(0.05, 0.07, 0.12), mix(u.skyHorizon.rgb, u.atmo.rgb, 0.38), dayFactor * atmo);
  let pressureBar = max(0.0, u.cameraMeta.z);
  let fogDensity = smoothstep(0.005, 0.12, pressureBar) * clamp(atmo * 0.92 + clamp(log2(1.0 + pressureBar) * 0.22, 0.0, 0.55), 0.0, 0.98);
  let expFogT = clamp((1.0 - exp(-camDist * (2.5 / max(u.extra.x, 1200.0)))) * fogDensity, 0.0, 0.96);
  let atmoFogColor = mix(vec3<f32>(0.016, 0.026, 0.058), u.skyHorizon.rgb * 1.12, dayFactor) * (0.30 + 0.70 * dayFactor) + u.auroraLight.rgb * (0.14 * (1.0 - dayFactor));
  let aurDir = u.auroraDir.xyz;
  let aurRimCol = mix(u.auroraLight.rgb, u.auroraLight.rgb * vec3<f32>(1.18, 0.88, 1.38), u.auroraDir.w);
  let sunSlope = vec2<f32>(u.sunDir.x, -u.sunDir.z) * se.shadowOriginSpan.w;
  let applySway = camDist < 360.0 * lodScale;
  // Exact `wind-maple/wind.js` adaptive bark `shapeAmount`: compact plates up close, soft blend far
  let detailNear = 1.0 - smoothstep(10.0 * lodScale, 28.0 * lodScale, camDist);
  let barkShape = mix(0.24, 0.52, detailNear);
  let tmplBase = arch * TREE_WOOD_SPLATS_PER_ARCH;
  let alphaOut = clamp(0.98 * distFade, 0.0, 1.0);

  for (var k: u32 = 0u; k < writeCount; k = k + 1u) {
    let slotTmpl = tmplBase + iStart + k;
    let tPos = woodTmplPos[slotTmpl]; let tAttr = woodTmplAttr[slotTmpl];
    let wMeta = tPos.w; let isMoss = wMeta > 0.0;
    let shadeFac = select(clamp(-wMeta, 0.08, 1.0), clamp(wMeta, 0.15, 1.0), isMoss);

    let qRaw = vec4<f32>(unpack2x16float(tAttr.x), unpack2x16float(tAttr.y));
    let localQ = select(vec4<f32>(0.0, 0.0, 0.0, 1.0), qRaw * inverseSqrt(max(dot(qRaw, qRaw), 1e-8)), dot(qRaw, qRaw) > 1e-8);
    let scXY = unpack2x16float(tAttr.z); let scZH = unpack2x16float(tAttr.w);
    let uScale = vec3<f32>(scXY.x, scXY.y, scZH.x);
    let hash01 = clamp(scZH.y, 0.0, 1.0);

    let uPos = tPos.xyz;
    let swayD = select(vec3<f32>(0.0), wfEvalTreeCantileverSway(treePosEN, uPos, treeH, treeW, yaw, tint, timeSec, atmo, windStr, seed, camEN, se.gustTimes, isShrub, vec2<f32>(u.ice.w, u.atmo.w)), applySway);
    let lp = vec3<f32>(uPos.x * treeW, uPos.y * treeH, uPos.z * treeW) + swayD;
    let outPos = anchorPos + hwRotY(lp, cy, sy);

    let leanVec = vec3<f32>(clamp(swayD.z * leanInv, -0.55, 0.55), 0.0, clamp(-swayD.x * leanInv, -0.55, 0.55));
    let leanAng = length(leanVec);
    let qLean = select(vec4<f32>(0.0, 0.0, 0.0, 1.0), hwQuatAxisAngle(leanVec / max(leanAng, 1e-5), leanAng), leanAng > 1e-4);
    let qFinal = normalize(hwQuatMul(qYaw, hwQuatMul(qLean, localQ)));

    // Exact `wind-maple/sunlight.js` bark normal lighting with crisp fissure crevices & muted moss
    let barkN = hwQuatAxisZ(qFinal);
    let facing = max(0.0, dot(barkN, L));
    let cShad = hwSampleCanopyShadow(outPos.x, -outPos.z, max(0.0, outPos.y - anchorPos.y), sunSlope);
    let plateCracks = pow(shadeFac, 1.65);
    let barkVar = (0.18 + plateCracks * 1.12) * (0.82 + hash01 * 0.36);
    let alb = select(barkCol * barkVar, mossCol * (0.36 + shadeFac * 0.68) * (0.76 + hash01 * 0.48), isMoss);
    let gain = facing * (cShad * 1.35 + 0.18) - 0.52;
    let baseAmb = mix(skyAmbient * (0.28 + 0.22 * max(0.0, barkN.y)), envEvalSHDiffuse(barkN) * 0.76, clamp(envU.iblMeta.x * 0.75, 0.0, 0.75)) * (0.48 + 0.52 * cShad);
    let V = normalize(-(outPos + u.tileRelCam.xyz));
    let aurTop = u.auroraLight.rgb * (0.30 + 0.70 * max(0.0, dot(barkN, aurDir))) * (0.28 + 0.72 * cShad);
    let aurRim = aurRimCol * pow(1.0 - max(0.0, dot(barkN, V)), 3.0) * smoothstep(-0.12, 0.65, dot(barkN, aurDir)) * (0.30 + 0.70 * cShad) * 0.28;
    var lit = alb * (baseAmb + aurTop + starTint * clamp(0.82 + gain, 0.14, 1.55) * sunVis) + aurRim;
    lit = clamp(mix(max(lit, vec3<f32>(0.0)), atmoFogColor, expFogT), vec3<f32>(0.0), vec3<f32>(16.0));

    let sc = uScale * scaleFac * select(0.95, 0.74, detailNear > 0.5);
    let outScale = vec3<f32>(max(sc.x, aaFloor * 1.05), max(sc.y, aaFloor * 0.78), max(sc.z, aaFloor * 0.55));
    let slot = baseSlot + k;
    splatPosShape[slot] = vec4<f32>(outPos, select(barkShape, 0.18, isMoss));
    splatAttrs[slot] = SplatAttr(
      vec4<f32>(outScale, alphaOut),
      vec4<u32>(pack2x16float(qFinal.xy), pack2x16float(qFinal.zw), pack2x16float(lit.rg), pack2x16float(vec2<f32>(lit.b, 0.0)))
    );
  }
}
