// Zook Astro — Shared Structs, Bindings & PBR Ground Helpers for 3DGS Terrain/Grass (WGSL)
//
// Concatenated after `samplePlanet.wgsl` + `planetCellNoise.wgsl` + `terrainWindField.wgsl`
// + `terrainStormMaps.wgsl`, and before `terrainGroundSurfels.wgsl` or `terrainGrassSplats.wgsl`.
// Uses `terrainEmitBGL` (@group(0)), `stormMaps.bgl` (@group(1)), and `pbrMaps.bgl` (@group(2)).

struct TerrainUniforms {
  viewProj: mat4x4<f32>, planet: PlanetParams, anchorDir: vec4<f32>, east: vec4<f32>, north: vec4<f32>,
  cameraMeta: vec4<f32>, sunDir: vec4<f32>, flags: vec4<f32>, oceanDeep: vec4<f32>, oceanShallow: vec4<f32>,
  landLow: vec4<f32>, landHigh: vec4<f32>, flora: vec4<f32>, ice: vec4<f32>, atmo: vec4<f32>,
  starColor: vec4<f32>, skyHorizon: vec4<f32>, extra: vec4<f32>, anchorCell: vec4<i32>, anchorFrac: vec4<f32>,
  tileRelCam: vec4<f32>, colonyMeta: vec4<f32>, colonyColor: vec4<f32>, colonyStyle: vec4<f32>,
  auroraLight: vec4<f32>, auroraDir: vec4<f32>,
};
struct ClipmapRingMeta { originCellSkirt: vec4<f32>, innerBounds: vec4<f32>, morphMeta: vec4<u32>, flags: vec4<u32>, };
struct SplatAttr { scaleAlpha: vec4<f32>, quatColor: vec4<u32>, };
struct SplatEmitUniforms {
  counts: vec4<u32>, treeCfg: vec4<u32>, env: vec4<f32>, camMeta: vec4<f32>, windMeta: vec4<f32>,
  gustTimes: vec4<f32>, cloudColor: vec4<f32>, wake0: vec4<f32>, wake1: vec4<f32>, wake2: vec4<f32>,
  extraCounts: vec4<u32>, shadowOriginSpan: vec4<f32>, cityMaskOriginSpan: vec4<f32>, bioFlags: vec4<f32>,
};

@group(0) @binding(0) var<uniform> u: TerrainUniforms;
@group(0) @binding(1) var<uniform> se: SplatEmitUniforms;
@group(0) @binding(2) var<storage, read> ringMeta: array<ClipmapRingMeta>;
@group(0) @binding(3) var<storage, read> bakedSamples: array<vec4<f32>>;
@group(0) @binding(4) var<storage, read> bakedLandforms: array<vec4<f32>>;
@group(0) @binding(5) var<storage, read> bakedNormals: array<vec4<f32>>;
@group(0) @binding(6) var<storage, read_write> splatPosShape: array<vec4<f32>>;
@group(0) @binding(7) var<storage, read_write> splatAttrs: array<SplatAttr>;
@group(0) @binding(8) var<storage, read_write> emittedCount: atomic<u32>;
@group(0) @binding(9) var canopyShadowTex: texture_2d<f32>;
@group(0) @binding(10) var canopyShadowSampler: sampler;
@group(0) @binding(11) var cityMaskTex: texture_2d<f32>;

@group(2) @binding(0) var pbrAlbedoTex: texture_2d_array<f32>;
@group(2) @binding(1) var pbrNormalTex: texture_2d_array<f32>;
@group(2) @binding(2) var pbrSampler: sampler;

const PBR_SOIL_HUMUS: i32 = 2;
const PBR_SOIL_LITTER: i32 = 3;
const PBR_ROCK_GRANITE: i32 = 4;
const PBR_ROCK_BASALT: i32 = 5;
const PBR_SAND_REGOLITH: i32 = 6;
const PBR_SNOW_CRUST: i32 = 7;
const PBR_ROCK_MARTIAN: i32 = 8;
const PBR_ROCK_SULFUR_VOLC: i32 = 9;
const PBR_ICE_GLACIAL: i32 = 10;
const PBR_ASPHALT_ROAD: i32 = 11;
const PBR_ARCH_CONCRETE: i32 = 12;

fn tgSelectRockLayer(
  landLow: vec3<f32>, landHigh: vec3<f32>, isMolten: f32,
  tempK: f32, freezingK: f32, hasFreeze: f32, tectonicMode: f32
) -> i32 {
  let isCryo = (tempK < freezingK + 1.0 && hasFreeze > 0.5 && landHigh.b > landHigh.r * 1.05)
    || (landHigh.b > landHigh.r * 1.14 && landHigh.b > 0.52);
  if (isCryo) { return PBR_ICE_GLACIAL; }
  if (isMolten > 0.5 || dot(landHigh, vec3<f32>(0.3, 0.6, 0.1)) < 0.30) { return PBR_ROCK_BASALT; }
  let isSulfur = (landHigh.r > 0.42 && landHigh.g > 0.33 && landHigh.b < landHigh.r * 0.72 && landHigh.r < landHigh.g * 1.38)
    || (tectonicMode > 1.5 && landHigh.r > landHigh.b * 1.2);
  if (isSulfur) { return PBR_ROCK_SULFUR_VOLC; }
  if (landLow.r > landLow.b * 1.38 && landLow.r > landLow.g * 1.12) { return PBR_ROCK_MARTIAN; }
  return PBR_ROCK_GRANITE;
}

fn tgHash1(n: u32) -> f32 {
  var x = ((n >> 16u) ^ n) * 0x45d9f3bu;
  x = ((x >> 16u) ^ x) * 0x45d9f3bu;
  return f32(((x >> 16u) ^ x) & 0x00ffffffu) / 16777216.0;
}
fn tgHash3(seed: u32) -> vec3<f32> {
  return vec3<f32>(tgHash1(seed * 747796405u + 2891336453u), tgHash1(seed * 277803737u + 1442695041u), tgHash1(seed * 374761393u + 668265263u));
}
fn tgQuatFromBasis(c0: vec3<f32>, c1: vec3<f32>, c2: vec3<f32>) -> vec4<f32> {
  let tr = c0.x + c1.y + c2.z; var q: vec4<f32>;
  if (tr > 0.0) { let s = sqrt(max(1e-8, tr + 1.0)) * 2.0; q = vec4<f32>((c1.z - c2.y) / s, (c2.x - c0.z) / s, (c0.y - c1.x) / s, 0.25 * s); }
  else if (c0.x > c1.y && c0.x > c2.z) { let s = sqrt(max(1e-8, 1.0 + c0.x - c1.y - c2.z)) * 2.0; q = vec4<f32>(0.25 * s, (c1.x + c0.y) / s, (c2.x + c0.z) / s, (c1.z - c2.y) / s); }
  else if (c1.y > c2.z) { let s = sqrt(max(1e-8, 1.0 + c1.y - c0.x - c2.z)) * 2.0; q = vec4<f32>((c1.x + c0.y) / s, 0.25 * s, (c2.y + c1.z) / s, (c2.x - c0.z) / s); }
  else { let s = sqrt(max(1e-8, 1.0 + c2.z - c0.x - c1.y)) * 2.0; q = vec4<f32>((c2.x + c0.z) / s, (c2.y + c1.z) / s, 0.25 * s, (c0.y - c1.x) / s); }
  return normalize(q);
}
fn tgQuatAxisAngle(axis: vec3<f32>, angle: f32) -> vec4<f32> { let ha = angle * 0.5; return vec4<f32>(axis * sin(ha), cos(ha)); }
fn tgQuatMul(a: vec4<f32>, b: vec4<f32>) -> vec4<f32> {
  return vec4<f32>(a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y, a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x,
                   a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w, a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z);
}
fn tgWriteSplat(slot: u32, pos: vec3<f32>, shapeAmt: f32, scaleV: vec3<f32>, alphaV: f32, qIn: vec4<f32>, rgbIn: vec3<f32>, flagsF: f32) {
  let q = normalize(qIn); let rgb = clamp(rgbIn, vec3<f32>(0.0), vec3<f32>(16.0));
  splatPosShape[slot] = vec4<f32>(pos, shapeAmt);
  splatAttrs[slot] = SplatAttr(vec4<f32>(max(scaleV, vec3<f32>(0.0005)), clamp(alphaV, 0.0, 1.0)),
    vec4<u32>(pack2x16float(q.xy), pack2x16float(q.zw), pack2x16float(rgb.rg), pack2x16float(vec2<f32>(rgb.b, flagsF))));
}
fn tgSampleCityMask(eastM: f32, northM: f32) -> vec4<f32> {
  if (se.cityMaskOriginSpan.w < 0.5) { return vec4<f32>(0.0); }
  let uv = (vec2<f32>(eastM, northM) - se.cityMaskOriginSpan.xy) / max(se.cityMaskOriginSpan.z, 1.0) + vec2<f32>(0.5);
  if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) { return vec4<f32>(0.0); }
  return textureSampleLevel(cityMaskTex, canopyShadowSampler, uv, 0.0);
}
fn tgSampleCanopyShadow(eastM: f32, northM: f32, heightAboveGroundM: f32) -> f32 {
  let h = max(0.0, heightAboveGroundM);
  let shearedEN = vec2<f32>(eastM, northM) - vec2<f32>(u.sunDir.x, -u.sunDir.z) * se.shadowOriginSpan.w * clamp(h, 0.0, 26.0);
  let suv = (shearedEN - se.shadowOriginSpan.xy) / max(se.shadowOriginSpan.z, 1.0) + 0.5;
  let inEdge = smoothstep(0.01, 0.07, suv.x) * smoothstep(0.01, 0.07, suv.y) * (1.0 - smoothstep(0.93, 0.99, suv.x)) * (1.0 - smoothstep(0.93, 0.99, suv.y));
  let sh = textureSampleLevel(canopyShadowTex, canopyShadowSampler, clamp(suv, vec2<f32>(0.01), vec2<f32>(0.99)), 0.0);
  var bandVal: f32 = 1.0;
  if (h < 3.0) { bandVal = mix(sh.r, sh.g, h / 3.0); } else if (h < 8.0) { bandVal = mix(sh.g, sh.b, (h - 3.0) / 5.0); }
  else if (h < 15.0) { bandVal = mix(sh.b, sh.a, (h - 8.0) / 7.0); } else if (h < 22.0) { bandVal = mix(sh.a, 1.0, (h - 15.0) / 7.0); }
  return mix(1.0, clamp(bandVal, 0.0, 1.0), inEdge);
}
// Fast 6-step exponential macro clipmap horizon shadow raymarch (mountain/crater shadows at low sun).
fn tgEvalHorizonShadow(eastM: f32, northM: f32, groundH: f32, lDir: vec3<f32>) -> f32 {
  if (lDir.y <= 0.01 || lDir.y >= 0.62) { return 1.0; }
  let horzL = vec2<f32>(lDir.x, -lDir.z);
  let hLen = length(horzL);
  if (hLen < 1e-4) { return 1.0; }
  let stepDir = horzL / hLen;
  let tanEl = lDir.y / hLen;
  var occ: f32 = 0.0;
  var dStep: f32 = 36.0;
  for (var si: u32 = 0u; si < 6u; si = si + 1u) {
    let pEN = vec2<f32>(eastM, northM) + stepDir * dStep;
    let rayH = groundH + dStep * tanEl;
    var found = false;
    for (var ri: u32 = 0u; ri < 9u; ri = ri + 1u) {
      let rm = ringMeta[ri];
      let cSz = rm.originCellSkirt.z;
      if (cSz <= 0.01) { continue; }
      let gPos = (pEN - rm.originCellSkirt.xy) / cSz + vec2<f32>(33.0);
      if (gPos.x >= 1.0 && gPos.x <= 65.0 && gPos.y >= 1.0 && gPos.y <= 65.0) {
        let idx = ri * 4489u + u32(gPos.y) * 67u + u32(gPos.x);
        let terrH = bakedSamples[idx].w;
        occ = max(occ, clamp((terrH - rayH) / max(dStep * 0.045, 2.0), 0.0, 1.0));
        found = true;
        break;
      }
    }
    if (!found) { break; }
    dStep = dStep * 2.25;
  }
  return clamp(1.0 - occ * 0.82 * smoothstep(0.01, 0.06, lDir.y) * (1.0 - smoothstep(0.45, 0.62, lDir.y)), 0.16, 1.0);
}
fn tgApplyHdrFog(litIn: vec3<f32>, camDist: f32, dayFactor: f32, atmo: f32) -> vec3<f32> {
  let pressureBar = max(0.0, u.cameraMeta.z);
  let fogDensity = smoothstep(0.005, 0.12, pressureBar) * clamp(atmo * 0.92 + clamp(log2(1.0 + pressureBar) * 0.22, 0.0, 0.55), 0.0, 0.98);
  let expFogT = clamp((1.0 - exp(-camDist * (2.5 / max(u.extra.x, 1200.0)))) * fogDensity, 0.0, 0.96);
  let atmoFogColor = mix(vec3<f32>(0.016, 0.026, 0.058), u.skyHorizon.rgb * 0.86, dayFactor) * (0.30 + 0.70 * dayFactor) + u.auroraLight.rgb * (0.14 * (1.0 - dayFactor));
  return clamp(mix(max(litIn, vec3<f32>(0.0)), atmoFogColor, expFogT), vec3<f32>(0.0), vec3<f32>(16.0));
}
fn tgCloudShadowFactor(eastM: f32, northM: f32, timeSec: f32, windDir: vec2<f32>, cov: f32, camDist: f32) -> f32 {
  if (cov <= 0.04 || camDist >= 2200.0) { return 1.0; }
  let p = vec2<f32>(eastM, northM) - windDir * (timeSec * 14.0);
  let w0 = sin(dot(p, vec2<f32>(0.00431, 0.00147)) + 0.7); let w1 = sin(dot(p, vec2<f32>(-0.00293, 0.00389)) + w0 * 0.85 + 2.1);
  let w2 = sin(dot(p, vec2<f32>(0.00791, -0.00563)) + w1 * 0.65 + 4.3); let w3 = sin(dot(p, vec2<f32>(-0.00241, -0.00973)) + w0 * 0.55 + 1.4);
  let cloudShad = mix(1.0, 0.48, clamp(cov, 0.0, 1.0) * smoothstep(0.32, 0.76, 0.5 + 0.24 * w0 + 0.20 * w1 + 0.14 * w2 + 0.10 * w3));
  return mix(cloudShad, 1.0, smoothstep(600.0, 2200.0, camDist));
}
fn tgCircularArc(bend: f32, along: f32) -> vec3<f32> {
  if (bend <= 1e-3) { return vec3<f32>(bend * along, 0.5 * bend * along * along, along); }
  let angle = min(1.46, bend * along); let straight = along - angle / bend;
  return vec3<f32>(angle, (1.0 - cos(angle)) / bend + straight * sin(angle), sin(angle) / bend + straight * cos(angle));
}
fn tgSnowMask(altNorm: f32, tempK: f32, moist: f32, freezingK: f32, hasFreeze: f32) -> f32 {
  let snowBase = (1.0 - smootherstep(freezingK - 22.0, freezingK + 6.0, tempK)) * hasFreeze;
  let alpineSnow = smootherstep(0.50, 0.90, altNorm) * (1.0 - smootherstep(freezingK - 6.0, freezingK + 18.0, tempK)) * hasFreeze;
  return clamp(snowBase * (0.42 + 0.68 * smootherstep(0.08, 0.55, moist)) + alpineSnow * 0.72, 0.0, 1.0);
}
// Mean-normalized dual-octave planetary PBR lookup for compute ground surfels.
// Returns `vec4(detailMul.rgb, relAO)` where `detailMul → vec3(1.0)` & `relAO → 1.0`
// seamlessly as mip → 8, eliminating any dark-to-pale brightness cutoff!
fn tgSampleGroundPbr(
  posEN: vec2<f32>, camDist: f32, aridW: f32, grassW: f32, forestW: f32,
  cliffW: f32, snowW: f32, beachW: f32, rockLayer: i32
) -> vec4<f32> {
  let fineW = 1.0 - smoothstep(90.0, 520.0, camDist);
  let macroW = smoothstep(18.0, 110.0, camDist) * (1.0 - smoothstep(2200.0, 7200.0, camDist));
  let anyW = max(fineW, macroW);
  if (anyW < 0.005) { return vec4<f32>(1.0); }

  let warp = (smField(posEN * smCellsPer(4.2)).rg - vec2<f32>(0.5)) * 0.24;
  let uvA = vec2<f32>(0.29 * posEN.x - 0.12 * posEN.y, 0.12 * posEN.x + 0.29 * posEN.y) + warp;
  let uvB = vec2<f32>(uvA.x * 1.49 + uvA.y * 0.19, uvA.y * 1.49 - uvA.x * 0.19);
  let fineMip = clamp(log2(max(1.0, camDist * 0.22)), 0.0, 8.0);
  let macroMip = clamp(log2(max(1.0, camDist * 0.048)), 0.0, 8.0);
  let uvMacro = uvA * 0.13 + vec2<f32>(0.37, -0.21);

  let sHum = mix(
    textureSampleLevel(pbrAlbedoTex, pbrSampler, uvMacro, PBR_SOIL_HUMUS, macroMip),
    textureSampleLevel(pbrAlbedoTex, pbrSampler, uvA, PBR_SOIL_HUMUS, fineMip),
    fineW
  );
  let sLit = mix(
    textureSampleLevel(pbrAlbedoTex, pbrSampler, uvMacro * 1.49, PBR_SOIL_LITTER, macroMip),
    textureSampleLevel(pbrAlbedoTex, pbrSampler, uvB, PBR_SOIL_LITTER, fineMip),
    fineW
  );
  let sSnd = mix(
    textureSampleLevel(pbrAlbedoTex, pbrSampler, uvMacro * 0.85, PBR_SAND_REGOLITH, macroMip),
    textureSampleLevel(pbrAlbedoTex, pbrSampler, uvA * 0.85, PBR_SAND_REGOLITH, fineMip),
    fineW
  );
  let sRckBase = mix(
    textureSampleLevel(pbrAlbedoTex, pbrSampler, uvMacro * 0.72, rockLayer, macroMip),
    textureSampleLevel(pbrAlbedoTex, pbrSampler, uvA * 0.72, rockLayer, fineMip),
    fineW
  );
  let sIce = mix(
    textureSampleLevel(pbrAlbedoTex, pbrSampler, uvMacro * 0.72, PBR_ICE_GLACIAL, macroMip),
    textureSampleLevel(pbrAlbedoTex, pbrSampler, uvA * 0.72, PBR_ICE_GLACIAL, fineMip),
    fineW
  );
  let sSnw = mix(
    textureSampleLevel(pbrAlbedoTex, pbrSampler, uvMacro * 0.65, PBR_SNOW_CRUST, macroMip),
    textureSampleLevel(pbrAlbedoTex, pbrSampler, uvA * 0.65, PBR_SNOW_CRUST, fineMip),
    fineW
  );
  let mHum = textureSampleLevel(pbrAlbedoTex, pbrSampler, vec2<f32>(0.5), PBR_SOIL_HUMUS, 8.0);
  let mLit = textureSampleLevel(pbrAlbedoTex, pbrSampler, vec2<f32>(0.5), PBR_SOIL_LITTER, 8.0);
  let mSnd = textureSampleLevel(pbrAlbedoTex, pbrSampler, vec2<f32>(0.5), PBR_SAND_REGOLITH, 8.0);
  let mRckBase = textureSampleLevel(pbrAlbedoTex, pbrSampler, vec2<f32>(0.5), rockLayer, 8.0);
  let mIce = textureSampleLevel(pbrAlbedoTex, pbrSampler, vec2<f32>(0.5), PBR_ICE_GLACIAL, 8.0);
  let mSnw = textureSampleLevel(pbrAlbedoTex, pbrSampler, vec2<f32>(0.5), PBR_SNOW_CRUST, 8.0);

  let iceClW = clamp(snowW * cliffW * 0.85, 0.0, 1.0);
  let bank = clamp(0.45 + (smField(posEN * smCellsPer(3.1)).b - 0.5) * 1.3, 0.0, 1.0);
  let litMixW = clamp(forestW * 0.72 + bank * 0.30, 0.0, 1.0);
  let vegW = clamp(grassW + forestW, 0.0, 1.0);
  let sndW = clamp(max(aridW, beachW * 0.88), 0.0, 1.0);
  let clkW = clamp(cliffW * 0.90, 0.0, 1.0);

  let sRck = mix(sRckBase, sIce, iceClW);
  let mRck = mix(mRckBase, mIce, iceClW);
  let pbrS = mix(mix(mix(mix(sRck, mix(sHum, sLit, litMixW), vegW), sSnd, sndW), sRck, clkW), sSnw, clamp(snowW, 0.0, 1.0));
  let meanS = mix(mix(mix(mix(mRck, mix(mHum, mLit, litMixW), vegW), mSnd, sndW), mRck, clkW), mSnw, clamp(snowW, 0.0, 1.0));

  let pbrLin = pow(max(pbrS.rgb, vec3<f32>(0.004)), vec3<f32>(2.2));
  let meanLin = pow(max(meanS.rgb, vec3<f32>(0.015)), vec3<f32>(2.2));
  let detailMul = mix(vec3<f32>(1.0), clamp(pbrLin / max(meanLin, vec3<f32>(0.015)), vec3<f32>(0.56), vec3<f32>(1.58)), anyW * 0.90);
  let aoRel = mix(1.0, clamp(pbrS.a / max(meanS.a, 0.25), 0.52, 1.18), anyW * 0.82);
  return vec4<f32>(detailMul, aoRel);
}
