// Zook Astro — GPU Instanced Pre-Baked `#wind-maple` Hero-LOD 3DGS Canopy Renderer (WGSL)
//
// Portions adapted from Gaussian-Splat-Lite (`wind-maple/model.js`, `crown.js`, `sunlight.js`, Apache-2.0):
//   - Pre-baked 15-archetype templates (`20,480` interleaved twig + 5-lobe folded leaf splats/arch) at
//     `canopyEmitBGL` bindings 9 (`tmplPos`) & 10 (`tmplAttr`) — 7 storage buffers total.
//   - 32-way near (<90 m) + 4-way mid/far (90 m..1.51 km) continuous 100%-splat canopy rendering
//     over interleaved 20,480-splat pre-baked templates (zero polygon canopy fallback, zero gap/starvation).
//   - Coupled cantilever sway (`wfEvalTreeCantileverSway`) locked 100% to `terrainTrees.wgsl` &
//     `terrainHeroTreeWoodSplats.wgsl`, two-sided gloss + backlit SSS, 4-layer canopy shadow & drifting leaves.
//
// Concatenated after `samplePlanet.wgsl` + `planetCellNoise.wgsl` + `terrainWindField.wgsl`. Uses `canopyEmitBGL`.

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
  extraCounts: vec4<u32>, shadowOriginSpan: vec4<f32>, cityMaskOriginSpan: vec4<f32>,
};

const TC_ARCHETYPE_COUNT: u32 = 15u;
const TC_MAX_PER_ARCH: u32 = 8192u;
const TC_SCATTER_RADIUS_M: f32 = 1510.0;
const TREE_TEMPLATE_SPLATS_PER_ARCH: u32 = 20480u;

@group(0) @binding(0) var<uniform> u: TerrainUniforms;
@group(0) @binding(1) var<uniform> se: SplatEmitUniforms;
@group(0) @binding(2) var<storage, read> treeInstances: array<TreeInstance>;
@group(0) @binding(3) var<storage, read> treeIndirectArgs: array<u32>;
@group(0) @binding(4) var<storage, read_write> splatPosShape: array<vec4<f32>>;
@group(0) @binding(5) var<storage, read_write> splatAttrs: array<SplatAttr>;
@group(0) @binding(6) var<storage, read_write> emittedCount: atomic<u32>;
@group(0) @binding(7) var canopyShadowTex: texture_2d<f32>;
@group(0) @binding(8) var canopyShadowSampler: sampler;
@group(0) @binding(9) var<storage, read> tmplPos: array<vec4<f32>>;
@group(0) @binding(10) var<storage, read> tmplAttr: array<vec4<u32>>;
@group(0) @binding(11) var cityMaskTex: texture_2d<f32>;

fn tcOnCityRoadOrPlaza(eastM: f32, northM: f32) -> bool {
  if (se.cityMaskOriginSpan.w < 0.5) { return false; }
  let uv = (vec2<f32>(eastM, northM) - se.cityMaskOriginSpan.xy) / max(se.cityMaskOriginSpan.z, 1.0) + 0.5;
  if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) { return false; }
  let cm = textureSampleLevel(cityMaskTex, canopyShadowSampler, uv, 0.0);
  return cm.r > 0.10 || cm.g > 0.25;
}

fn tcHash1(n: u32) -> f32 {
  var x = ((n >> 16u) ^ n) * 0x45d9f3bu;
  x = ((x >> 16u) ^ x) * 0x45d9f3bu;
  return f32(((x >> 16u) ^ x) & 0x00ffffffu) / 16777216.0;
}

fn tcRotY(p: vec3<f32>, cy: f32, sy: f32) -> vec3<f32> {
  return vec3<f32>(p.x * cy - p.z * sy, p.y, p.x * sy + p.z * cy);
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

// Exact animated local +Z leaf face normal from unit quaternion `q` (matches `quatToMat3` col 2).
fn tcQuatAxisZ(q: vec4<f32>) -> vec3<f32> {
  return normalize(vec3<f32>(2.0 * (q.x * q.z + q.w * q.y), 2.0 * (q.y * q.z - q.w * q.x), 1.0 - 2.0 * (q.x * q.x + q.y * q.y)));
}

// Strictly capped monotonic slot reservation: never overshoots `capLimit`, so hero forests never starve grass/dust.
fn tcReserveSlots(need: u32, capLimit: u32) -> vec2<u32> {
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

fn tcSampleCanopyShadow(eastM: f32, northM: f32, heightAboveGroundM: f32, sunSlope: vec2<f32>) -> f32 {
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

fn tcBiomeLeafAlbedo(biome: u32, tint: f32) -> vec3<f32> {
  let f = clamp(u.flora.rgb, vec3<f32>(0.02), vec3<f32>(0.92));
  if (biome == 0u) { return clamp(f * vec3<f32>(0.74, 0.86, 0.92), vec3<f32>(0.015), vec3<f32>(0.85)); }
  if (biome == 1u) {
    let greenDom = clamp((f.g - max(f.r, f.b)) * 4.0, 0.0, 1.0);
    let earthAutumn = mix(vec3<f32>(0.82, 0.52, 0.14), vec3<f32>(0.76, 0.22, 0.10), smoothstep(0.56, 0.96, tint));
    let nativeSenescent = clamp(mix(f * vec3<f32>(1.26, 0.82, 0.72), f * vec3<f32>(0.74, 0.68, 1.18), smoothstep(0.55, 0.96, tint)), vec3<f32>(0.015), vec3<f32>(0.85));
    let seasonal = mix(nativeSenescent, earthAutumn, greenDom);
    return clamp(mix(f, seasonal, smoothstep(0.34, 0.92, tint) * 0.72), vec3<f32>(0.015), vec3<f32>(0.90));
  }
  if (biome == 2u) { return clamp(f * mix(vec3<f32>(0.84, 1.04, 0.86), vec3<f32>(1.06, 1.00, 0.82), tint * 0.4), vec3<f32>(0.015), vec3<f32>(0.90)); }
  if (biome == 3u) { return clamp(mix(f * vec3<f32>(1.06, 0.98, 0.72), u.landLow.rgb * vec3<f32>(0.96, 0.92, 0.64), 0.30), vec3<f32>(0.015), vec3<f32>(0.88)); }
  return clamp(mix(f * 0.78, u.landLow.rgb * 0.86, 0.34), vec3<f32>(0.015), vec3<f32>(0.85));
}

fn tcBiomeWoodAlbedo(biome: u32, variant: u32, tint: f32, cryoFac: f32) -> vec3<f32> {
  var barkScale: f32 = 0.44;
  var barkTint = vec3<f32>(0.94, 0.84, 0.74);
  if (biome == 0u) {
    barkScale = 0.38;
    barkTint = mix(vec3<f32>(0.88, 0.76, 0.68), vec3<f32>(0.68, 0.84, 0.98), cryoFac * 0.72);
  } else if (biome == 1u) {
    barkScale = select(0.46, 0.78, variant == 2u);
    barkTint = select(vec3<f32>(0.94, 0.76, 0.62), vec3<f32>(1.14, 1.10, 1.04), variant == 2u);
  } else if (biome == 2u) {
    barkScale = 0.36;
    barkTint = vec3<f32>(0.90, 0.86, 0.76);
  } else if (biome == 3u) {
    barkScale = select(0.50, 0.60, variant == 1u);
    barkTint = vec3<f32>(0.92, 0.80, 0.66);
  } else {
    barkScale = 0.48;
    barkTint = vec3<f32>(0.94, 0.84, 0.70);
  }
  return max(u.landLow.rgb * barkScale * barkTint * (0.86 + tint * 0.26), vec3<f32>(0.025));
}

fn tcEmitTreeCanopy(treeIdx: u32, arch: u32, sliceIdx: u32, isLod0Pass: bool) {
  if ((!isLod0Pass && sliceIdx >= 4u) || arch >= TC_ARCHETYPE_COUNT || treeIdx >= TC_MAX_PER_ARCH || se.camMeta.x < 0.5 || se.camMeta.z > 0.5 || se.camMeta.w > 0.5) { return; }
  let lod0Count = min(treeIndirectArgs[arch * 5u + 1u], TC_MAX_PER_ARCH);
  let lod1Count = min(treeIndirectArgs[(TC_ARCHETYPE_COUNT + arch) * 5u + 1u], TC_MAX_PER_ARCH);
  if (treeIdx >= max(lod0Count, lod1Count)) { return; }

  let inst = treeInstances[arch * TC_MAX_PER_ARCH + treeIdx];
  if (inst.scaleYawTintAlive.w < 0.5) { return; }

  let anchorPos = vec3<f32>(inst.posAndHeight.x, inst.posAndHeight.y, -inst.posAndHeight.z);
  let baseRel = anchorPos + u.tileRelCam.xyz;
  let camDist = length(baseRel);
  let lodScale = max(0.35, se.env.w);
  let nearPassEnd = 90.0 * lodScale;
  if ((isLod0Pass && camDist >= nearPassEnd) || (!isLod0Pass && camDist < nearPassEnd)) { return; }

  // Scatter-centered, noise-warped organic dissolve (identical seed & rim math as `terrainTrees.wgsl`).
  let instSeed = tcHash1((bitcast<u32>(i32(floor(inst.posAndHeight.x))) * 73856093u) ^ (bitcast<u32>(i32(floor(inst.posAndHeight.z))) * 19349663u) ^ u.planet.planetSeed);
  let dE = inst.posAndHeight.x - u.landLow.w; let dN = inst.posAndHeight.z - u.landHigh.w;
  let dScatter = length(vec2<f32>(dE, dN));
  let rimAng = atan2(dN, dE);
  let rimWarp = 0.88 + 0.08 * sin(rimAng * 3.0 + 0.7) * cos(rimAng * 2.0 - 1.1) + 0.05 * sin(rimAng * 5.0 + 2.3);
  let effR = TC_SCATTER_RADIUS_M * rimWarp;
  let dStart = effR * (0.38 + instSeed * 0.34);
  let dEnd = min(TC_SCATTER_RADIUS_M, dStart + effR * 0.26);
  let rimDissolve = 1.0 - smoothstep(dStart, dEnd, dScatter);
  let altDissolve = 1.0 - smoothstep(1800.0 + instSeed * 900.0, 4200.0 + instSeed * 1200.0, max(0.0, u.cameraMeta.x));
  let distFade = rimDissolve * altDissolve * (1.0 - smoothstep(2200.0 * lodScale, 3600.0 * lodScale, camDist));
  if (distFade <= 0.01) { return; }

  // True opacity dissolve: keep physical crown size full so distant trees never shrink into hard dots.
  let heightSoft = mix(0.86, 1.0, distFade);
  let treeH = inst.posAndHeight.w * heightSoft;
  let treeW = treeH * inst.scaleYawTintAlive.x;

  // Conservative crown-sphere frustum cull so off-screen/behind-camera trees never burn budget.
  let crownRad = max(treeH, treeW) * 0.62;
  if (camDist > crownRad + 4.0) {
    let clip = u.viewProj * vec4<f32>(baseRel + vec3<f32>(0.0, treeH * 0.55, 0.0), 1.0);
    if (clip.w < -crownRad) { return; }
    if (clip.w > 0.5) {
      let ndc = clip.xy / clip.w;
      let pad = 1.18 + (crownRad * 2.0) / clip.w;
      if (abs(ndc.x) > pad || abs(ndc.y) > pad) { return; }
    }
  }

  let rawCap = select(se.counts.x, min(se.counts.x, se.counts.y), se.counts.y > 0u);
  let isHeroFg = isLod0Pass && camDist < 28.0 * lodScale;
  // Near pass runs FIRST (55%/62%); mid/far runs SECOND up to 88% so Overview gets full canopy coverage with zero bald ring.
  let capLimit = select(
    (rawCap * 88u) / 100u,
    select((rawCap * 55u) / 100u, (rawCap * 62u) / 100u, isHeroFg),
    isLod0Pass
  );
  if (capLimit == 0u || atomicLoad(&emittedCount) >= capLimit) { return; }

  // Continuous smooth distance-density curve (identical in both passes -> zero seam at `nearPassEnd`).
  let budgetScale = clamp(f32(se.counts.x) / 4000000.0, 0.25, 2.5);
  let heroMax = min(TREE_TEMPLATE_SPLATS_PER_ARCH, max(4096u, u32(f32(se.treeCfg.x) * 4.0)));
  let farMin = clamp(u32(16.0 * sqrt(budgetScale)), 10u, 32u);
  let dNorm = max(1.0, camDist / (18.0 * lodScale));
  let rawCount = f32(heroMax) * pow(budgetScale, 0.22) / pow(dNorm, 1.80);
  let splatCount = clamp(u32(rawCount + 0.5), farMin, heroMax);
  let lodScaleBoost = clamp(0.54 * pow(16384.0 / max(f32(splatCount), 1.0), 0.42), 0.50, 9.8);
  let leafShape = mix(0.58, 0.14, smoothstep(26.0 * lodScale, 220.0 * lodScale, camDist));
  let farVol = smoothstep(80.0 * lodScale, 320.0 * lodScale, camDist);

  let slices = select(4u, 32u, isLod0Pass);
  let sliceSize = (splatCount + slices - 1u) / slices;
  let iStart = sliceIdx * sliceSize;
  let iEnd = min(splatCount, iStart + sliceSize);
  if (iStart >= iEnd) { return; }

  let resSlot = tcReserveSlots(iEnd - iStart, capLimit);
  let baseSlot = resSlot.x; let writeCount = resSlot.y;
  if (writeCount == 0u) { return; }

  let biome = arch / 3u; let variant = arch % 3u; let isShrub = biome == 4u;
  let yaw = inst.scaleYawTintAlive.y; let cy = cos(yaw); let sy = sin(yaw);
  // Matches `tcRotY` (rotates +X to (cy, 0, sy) = right-handed rotation by -yaw around +Y).
  let qYaw = vec4<f32>(0.0, -sin(yaw * 0.5), 0.0, cos(yaw * 0.5));
  let tint = inst.scaleYawTintAlive.z; let swayPh = tint * 12.56637;

  let treePosEN = vec2<f32>(inst.posAndHeight.x, inst.posAndHeight.z);
  let camEN = vec2<f32>(-u.tileRelCam.x, u.tileRelCam.z);
  let timeSec = se.env.y; let windStr = clamp(se.windMeta.x, 0.0, 1.8);
  let speedNorm = pow(max(windStr, 0.0), 0.65);
  let atmo = clamp(u.cameraMeta.y, 0.0, 1.0); let seed = u.planet.planetSeed;
  let wDir = wfResolveWindDir(vec2<f32>(u.ice.w, u.atmo.w), seed);
  let wLocal = tcRotY(vec3<f32>(wDir.x, 0.0, -wDir.y), cy, -sy);
  let gustEnv = wfEvalStormWind2D(treePosEN, camEN, wDir, timeSec, windStr, se.gustTimes, seed).z;

  let cryoFac = clamp((270.0 - u.planet.eqTemp) / 48.0, 0.0, 1.0);
  let floraPig = clamp(u.flora.rgb, vec3<f32>(0.02), vec3<f32>(0.92));
  let baseLeafCol = clamp(pow(max(tcBiomeLeafAlbedo(biome, tint), vec3<f32>(0.001)), vec3<f32>(1.30)), vec3<f32>(0.01), vec3<f32>(0.90));
  let barkCol = tcBiomeWoodAlbedo(biome, variant, tint, cryoFac);
  let fNorm = clamp(u.flora.rgb / max(dot(u.flora.rgb, vec3<f32>(0.3, 0.6, 0.1)), 0.08), vec3<f32>(0.55), vec3<f32>(1.45));
  let transShift = mix(vec3<f32>(1.0), fNorm, 0.55) * vec3<f32>(1.14, 1.08, 0.96);

  let crownCenter = vec3<f32>(0.0, select(0.66, 0.36, isShrub), 0.0);
  let rawSizeMul = clamp(se.env.z, 0.60, 1.65);
  let sizeMul = mix(0.96, rawSizeMul, 0.65);
  let biomeLeafMul = select(1.0, 1.32, biome == 0u);
  let effLeafH = mix(min(treeH, 15.0), treeH, farVol);
  let leafScaleFactor = effLeafH * sizeMul * biomeLeafMul * lodScaleBoost;
  let woodScaleFactor = min(treeH, 12.5) * 0.46 * sizeMul * (1.0 + max(0.0, min(lodScaleBoost, 3.2) - 0.70) * 0.32);
  let aaFloor = camDist * max(se.windMeta.y, 0.0005) * 0.19;
  let leanInv = 1.0 / max(treeH * 0.55, 1.0);

  let L = normalize(u.sunDir.xyz); let dayFactor = smoothstep(-0.14, 0.28, L.y);
  let sunVis = smoothstep(-0.06, 0.14, L.y);
  let starTint = mix(vec3<f32>(1.0), u.starColor.rgb, 0.34);
  let skyAmbient = mix(vec3<f32>(0.026, 0.038, 0.060), mix(u.skyHorizon.rgb, u.atmo.rgb, 0.38), dayFactor * atmo);
  let groundBounce = u.landLow.rgb * (0.04 + 0.28 * dayFactor);
  let pressureBar = max(0.0, u.cameraMeta.z);
  let fogDensity = smoothstep(0.005, 0.12, pressureBar) * clamp(atmo * 0.92 + clamp(log2(1.0 + pressureBar) * 0.22, 0.0, 0.55), 0.0, 0.98);
  let expFogT = clamp((1.0 - exp(-camDist * (2.5 / max(u.extra.x, 1200.0)))) * fogDensity, 0.0, 0.96);
  let atmoFogColor = mix(vec3<f32>(0.016, 0.026, 0.058), u.skyHorizon.rgb * 1.12, dayFactor) * (0.30 + 0.70 * dayFactor) + u.auroraLight.rgb * (0.14 * (1.0 - dayFactor));
  let aurDir = u.auroraDir.xyz;
  let aurRimCol = mix(u.auroraLight.rgb, u.auroraLight.rgb * vec3<f32>(1.18, 0.88, 1.38), u.auroraDir.w);
  let distAlphaFade = distFade * distFade;
  let applySway = camDist < 360.0 * lodScale;
  let applyFlutter = camDist < 180.0 * lodScale;
  let sunSlope = vec2<f32>(u.sunDir.x, -u.sunDir.z) * se.shadowOriginSpan.w;

  let allowDrift = isLod0Pass && camDist < 22.0 * lodScale && atmo > 0.05 && biome != 0u;
  let driftMod = select(8u, 5u, windStr > 1.15);
  let tmplBase = arch * TREE_TEMPLATE_SPLATS_PER_ARCH;
  let seedBase = arch * 196613u + treeIdx * 4099u;
  let glossyTropical = biome == 2u && variant != 1u;
  let richTrans = biome == 1u || biome == 2u || biome == 3u;

  for (var k: u32 = 0u; k < writeCount; k = k + 1u) {
    let i = iStart + k;
    let slotTmpl = tmplBase + i;
    let tPos = tmplPos[slotTmpl]; let tAttr = tmplAttr[slotTmpl];
    let wMeta = tPos.w; let isWood = wMeta < 0.0; let isAccent = wMeta > 1.5;
    let barkShade = clamp(-wMeta, 0.0, 1.0);
    let radialDepth = select(clamp(wMeta, 0.0, 1.0), clamp(wMeta - 2.0, 0.0, 1.0), isAccent);

    let qRaw = vec4<f32>(unpack2x16float(tAttr.x), unpack2x16float(tAttr.y));
    let qLenSq = dot(qRaw, qRaw);
    let localQ = select(vec4<f32>(0.0, 0.0, 0.0, 1.0), qRaw * inverseSqrt(max(qLenSq, 1e-8)), qLenSq > 1e-8);
    let scXY = unpack2x16float(tAttr.z); let scZH = unpack2x16float(tAttr.w);
    let uScale = max(vec3<f32>(scXY.x, scXY.y, scZH.x), vec3<f32>(0.0005));
    let leafHash01 = clamp(scZH.y, 0.0, 1.0);

    var uPos = tPos.xyz;
    let swayD = select(vec3<f32>(0.0), wfEvalTreeCantileverSway(treePosEN, uPos, treeH, treeW, yaw, tint, timeSec, atmo, windStr, seed, camEN, se.gustTimes, isShrub, wDir), applySway);

    let isDrifting = allowDrift && !isWood && i < 160u && (i % driftMod) == 0u;
    var driftFade: f32 = 1.0; var driftSpin: f32 = 0.0; var swayMul: f32 = 1.0;
    if (isDrifting) {
      let h2 = tcHash1(seedBase + i * 257u + 31u);
      let ph = fract(timeSec * (0.035 + h2 * 0.035 + speedNorm * 0.055) + leafHash01);
      let driftDist = ph * (0.18 + speedNorm * 0.48 + gustEnv * 0.22);
      uPos = vec3<f32>(
        uPos.x + wLocal.x * driftDist + sin(ph * 14.0 + h2 * 6.2831853) * 0.075,
        max(0.03, uPos.y * (1.0 - ph * 0.92)),
        uPos.z + wLocal.z * driftDist + cos(ph * 11.0 + leafHash01 * 6.2831853) * 0.06
      );
      driftFade = smoothstep(0.0, 0.08, ph) * (1.0 - smoothstep(0.86, 1.0, ph));
      driftSpin = timeSec * (0.9 + h2 * 1.0 + speedNorm * 1.4) + leafHash01 * 6.2831853;
      swayMul = 1.0 - smoothstep(0.0, 0.25, ph);
    }

    let swayEff = swayD * swayMul;
    let lp = vec3<f32>(uPos.x * treeW, uPos.y * treeH, uPos.z * treeW) + swayEff;
    let outPos = anchorPos + tcRotY(lp, cy, sy);
    let sightVec = outPos + u.tileRelCam.xyz;
    if (isDrifting) {
      driftFade = driftFade * smoothstep(3.2, 6.2, length(sightVec));
    }

    let leanVec = vec3<f32>(clamp(swayEff.z * leanInv, -0.55, 0.55), 0.0, clamp(-swayEff.x * leanInv, -0.55, 0.55));
    let leanAng = length(leanVec);
    let qLean = select(vec4<f32>(0.0, 0.0, 0.0, 1.0), tcQuatAxisAngle(leanVec / max(leanAng, 1e-5), leanAng), leanAng > 1e-4);
    var qFinal = tcQuatMul(qYaw, tcQuatMul(qLean, localQ));
    if (!isWood && applyFlutter) {
      let flutterFreq = 1.35 + speedNorm * 4.2;
      let flutterAmp = (0.022 + windStr * 0.18 + gustEnv * 0.16) * atmo;
      let flutterRoll = sin(timeSec * flutterFreq + leafHash01 * 24.0 + swayPh + gustEnv * 2.2) * flutterAmp;
      let flutterPitch = cos(timeSec * (flutterFreq * 0.78) + leafHash01 * 17.0 + swayPh * 1.3) * (flutterAmp * 0.58);
      qFinal = tcQuatMul(qFinal, tcQuatMul(tcQuatAxisAngle(vec3<f32>(1.0, 0.0, 0.0), flutterRoll), tcQuatAxisAngle(vec3<f32>(0.0, 1.0, 0.0), flutterPitch)));
      if (isDrifting) { qFinal = tcQuatMul(tcQuatAxisAngle(vec3<f32>(0.60, 0.50, 0.6245), driftSpin), qFinal); }
    }
    qFinal = normalize(qFinal);

    let toSplat = sightVec / max(length(sightVec), 1e-4);
    let V = -toSplat;
    let leafN = tcQuatAxisZ(qFinal);
    let nFront = select(-leafN, leafN, dot(leafN, V) >= 0.0);
    let crownRaw = uPos - crownCenter + vec3<f32>(0.0, 0.16, 0.0);
    let crownN = tcRotY(crownRaw / max(length(crownRaw), 1e-4), cy, sy);
    let canopyShad = tcSampleCanopyShadow(outPos.x, -outPos.z, max(0.0, outPos.y - anchorPos.y), sunSlope);
    let macroN = normalize(nFront * 0.68 + crownN * 0.32);
    let skyTop = smoothstep(-0.22, 0.88, macroN.y);
    let coolSkyBase = skyAmbient * vec3<f32>(0.76, 0.88, 1.14) * (0.28 + 0.42 * skyTop);
    let coolSky = mix(coolSkyBase, envEvalSHDiffuse(macroN) * 0.88, clamp(envU.iblMeta.x * 0.75, 0.0, 0.75)) * (0.46 + 0.54 * canopyShad);

    var lit: vec3<f32>; var outScale: vec3<f32>; var shapeAmt: f32; var alphaOut: f32;
    if (isWood) {
      // Exact `wind-maple/wind.js` sub-pixel shoot/petiole softening so twigs blend cleanly with foliage
      let sc = uScale * woodScaleFactor;
      let thin = 1.0 - smoothstep(0.006, 0.04, sc.y);
      let spread = 1.0 + thin * 0.53;
      outScale = vec3<f32>(max(sc.x, aaFloor * 1.05), max(sc.y * spread, aaFloor * 0.62), max(sc.z * spread, aaFloor * 0.62));
      let rootAO = mix(0.46, 1.0, smoothstep(0.0, 0.24, uPos.y));
      let woodAO = mix(0.56, 1.08, barkShade) * rootAO;
      let twigAlbedo = mix(barkCol * 0.76, barkCol * vec3<f32>(1.38, 1.12, 0.90), barkShade) * mix(vec3<f32>(0.88, 0.92, 0.96), vec3<f32>(1.14, 1.02, 0.84), tint) * (0.82 + leafHash01 * 0.36);
      let ndlW = max(0.0, dot(macroN, L)) * canopyShad;
      let wrapW = max(0.0, (dot(macroN, L) + 0.36) / 1.36) * 0.28 * canopyShad;
      let sunRim = pow(max(0.0, dot(toSplat, L)), 3.5) * sunVis * (0.28 + 0.72 * canopyShad) * 0.44;
      let aurTopW = u.auroraLight.rgb * (0.30 + 0.70 * max(0.0, dot(macroN, aurDir))) * (0.28 + 0.72 * canopyShad);
      let aurRimW = aurRimCol * pow(1.0 - max(0.0, dot(macroN, V)), 3.0) * smoothstep(-0.12, 0.65, dot(macroN, aurDir)) * (0.30 + 0.70 * canopyShad) * 0.28;
      lit = twigAlbedo * woodAO * (coolSky + aurTopW + starTint * (ndlW * 1.48 + wrapW) * sunVis) + twigAlbedo * starTint * sunRim + aurRimW;
      lit = lit / (vec3<f32>(1.0) + lit * 0.35);
      shapeAmt = mix(0.28, 0.0, smoothstep(20.0 * lodScale, 90.0 * lodScale, camDist));
      alphaOut = (1.0 - thin * 0.50) * 0.94 * distAlphaFade;
    } else {
      let scRaw = uScale * leafScaleFactor;
      let sc = vec3<f32>(scRaw.x, mix(scRaw.y, scRaw.x * 0.82, farVol), mix(scRaw.z, scRaw.x * 0.62, farVol)) * select(1.0, 0.78, isDrifting);
      outScale = vec3<f32>(max(sc.x, aaFloor * 1.15), max(sc.y, aaFloor * 0.85), max(sc.z, aaFloor * 0.42));
      let crownAO = clamp(mix(0.22, 1.15, radialDepth) * (0.90 + 0.20 * clamp((uPos.y - 0.14) * 1.15, 0.0, 1.0)), 0.22, 1.22);
      let shadeHue = mix(vec3<f32>(0.80, 0.88, 0.96), vec3<f32>(1.14, 1.04, 0.88), clamp(leafHash01 * 0.52 + radialDepth * 0.32 + tint * 0.16, 0.0, 1.0));
      let crownTintVar = mix(vec3<f32>(0.90, 0.96, 1.02), vec3<f32>(1.08, 0.98, 0.88), tint);
      var leafTint = clamp(baseLeafCol * shadeHue * crownTintVar, vec3<f32>(0.01), vec3<f32>(0.92)); var duskGlow = vec3<f32>(0.0);
      let nightBio = 1.0 - smoothstep(-0.08, 0.20, L.y);
      if (isDrifting) {
        leafTint = clamp(mix(leafTint, floraPig * vec3<f32>(1.18, 0.94, 0.86), 0.45), vec3<f32>(0.01), vec3<f32>(0.92));
      } else if (isAccent) {
        if (biome == 0u) { leafTint = clamp(mix(leafTint, u.ice.rgb * 0.92, 0.72 * max(cryoFac, 0.35)), vec3<f32>(0.01), vec3<f32>(0.94)); }
        else if (biome == 1u) { let tc = clamp(floraPig * mix(vec3<f32>(1.24, 0.92, 0.84), vec3<f32>(0.88, 0.84, 1.22), leafHash01), vec3<f32>(0.02), vec3<f32>(0.94)); leafTint = clamp(mix(leafTint, tc, 0.50), vec3<f32>(0.01), vec3<f32>(0.94)); duskGlow = tc * nightBio * 0.42; }
        else if (isShrub) {
          let bc = clamp(floraPig * mix(vec3<f32>(1.28, 0.94, 1.06), vec3<f32>(1.18, 1.14, 0.78), leafHash01), vec3<f32>(0.04), vec3<f32>(0.94));
          leafTint = bc;
          // Faint cool moonlit/aurora petal sheen (~5-9%) on normal/Aurora worlds; never a bright glowing lamp
          let moonAurTint = mix(vec3<f32>(0.72, 0.82, 1.0), normalize(u.auroraLight.rgb + vec3<f32>(0.02)), clamp(u.auroraLight.w * 1.4, 0.0, 0.75));
          duskGlow = bc * moonAurTint * nightBio * (0.045 + 0.045 * clamp(u.auroraLight.w, 0.0, 1.0));
        }
        else { leafTint = clamp(leafTint * vec3<f32>(1.10, 1.08, 0.92), vec3<f32>(0.01), vec3<f32>(0.92)); }
      }
      // Exact `wind-maple/sunlight.js` two-sided leaf reflection, backlighting & saturation boost
      let facing = dot(leafN, L); let turned = dot(leafN, V);
      let side = (facing * turned) / (abs(turned) + 0.1);
      let into = max(0.0, dot(toSplat, L));
      let through = max(0.0, -side) * (into * into * 0.9 + 0.8) * (canopyShad * 0.7 + 0.3) * (0.35 + 0.65 * radialDepth) * sunVis;
      let diffuse = abs(facing) * 0.57 + through * 0.3 + 0.67;
      let exposed = canopyShad + 0.45;
      let grey = dot(leafTint, vec3<f32>(0.3, 0.6, 0.1));
      leafTint = clamp(mix(vec3<f32>(grey), leafTint, 1.0 + through * 0.28), vec3<f32>(0.01), vec3<f32>(0.94));
      let hSum = L + V; let H = hSum / max(length(hSum), 1e-4);
      let sp = abs(dot(leafN, H)); let sp2 = sp * sp; let sp4 = sp2 * sp2; let sp8 = sp4 * sp4;
      let sheen = (sp8 * sp4) * smoothstep(0.0, 0.35, side) * canopyShad * sunVis * select(0.16, 0.24, glossyTropical);
      let aurTopL = u.auroraLight.rgb * (0.28 + 0.72 * max(0.0, dot(macroN, aurDir))) * (0.25 + 0.75 * canopyShad);
      let aurRimL = aurRimCol * pow(1.0 - abs(dot(nFront, V)), 2.8) * smoothstep(-0.15, 0.65, dot(macroN, aurDir)) * (0.20 + 0.80 * radialDepth) * (0.35 + 0.65 * canopyShad) * 0.34;
      let aurBackL = leafTint * u.auroraLight.rgb * pow(max(0.0, dot(toSplat, aurDir)), 3.0) * (0.30 + 0.70 * radialDepth) * (0.30 + 0.70 * canopyShad) * 0.55;
      let secL = envEvalSecondaryLights(macroN, V, 0.55, 0.12, 0.58, canopyShad);
      let csmLeaf = envEvalCsmShadow(sightVec, camDist, macroN, L);
      lit = leafTint * crownAO * (coolSky * 0.52 + groundBounce * (1.0 - skyTop) * 0.45 + aurTopL + secL.diff + starTint * diffuse * exposed * 0.66 * sunVis * envSunTransmittance() * mix(0.35, 1.0, csmLeaf))
          + leafTint * starTint * transShift * (through * select(0.65, 0.92, richTrans) * csmLeaf)
          + vec3<f32>(1.0, 0.95, 0.84) * starTint * sheen * csmLeaf + secL.spec + aurRimL + aurBackL + duskGlow;
      lit = lit / (vec3<f32>(1.0) + lit * 0.34);
      shapeAmt = leafShape;
      alphaOut = select(0.92, 0.95, isLod0Pass) * distAlphaFade * driftFade;
    }

    // Prevent stray overhanging leaves or drifting petals from floating over paved roads or plazas
    let slot = baseSlot + k;
    if (tcOnCityRoadOrPlaza(outPos.x, -outPos.z)) {
      splatPosShape[slot] = vec4<f32>(0.0, -9999.0, 0.0, 0.0);
      splatAttrs[slot] = SplatAttr(vec4<f32>(0.0), vec4<u32>(0u));
      continue;
    }
    lit = clamp(mix(max(lit, vec3<f32>(0.0)), atmoFogColor, expFogT), vec3<f32>(0.0), vec3<f32>(16.0));
    let leafFlag = select(0.0, 2.0, !isWood && camDist < 120.0 * lodScale);
    splatPosShape[slot] = vec4<f32>(outPos, shapeAmt);
    splatAttrs[slot] = SplatAttr(
      vec4<f32>(max(outScale, vec3<f32>(0.002)), clamp(alphaOut, 0.0, 1.0)),
      vec4<u32>(pack2x16float(qFinal.xy), pack2x16float(qFinal.zw), pack2x16float(lit.rg), pack2x16float(vec2<f32>(lit.b, leafFlag)))
    );
  }
}

@compute @workgroup_size(64, 1, 1)
fn cs_emit_lod0_canopy_splats(@builtin(global_invocation_id) gid: vec3<u32>) { tcEmitTreeCanopy(gid.x, gid.y, gid.z, true); }

@compute @workgroup_size(64, 1, 1)
fn cs_emit_lod1_canopy_splats(@builtin(global_invocation_id) gid: vec3<u32>) { tcEmitTreeCanopy(gid.x, gid.y, gid.z, false); }
