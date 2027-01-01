// Zook Astro — Procedural 3DGS Atmospheric Ground Mist, Backlit Motes & Fractal Sky Clouds (WGSL)
//
// Portions adapted from Gaussian-Splat-Lite (`storm-meadow`, `infinite-meadow/clouds.js`,
// Apache-2.0): windward crest mist wisps, backlit airborne pollen/ash motes, multi-scale
// fractal cumulus towers (80 puffs/bank) + sheared cirrus streaks, and 6-step optical-depth
// (`tau`) sun-marching with dual-lobe Henyey-Greenstein forward scattering.
// Concatenated after `samplePlanet.wgsl` + `planetCellNoise.wgsl`. Uses `atmoEmitBGL`.

struct TerrainUniforms {
  viewProj: mat4x4<f32>, planet: PlanetParams, anchorDir: vec4<f32>, east: vec4<f32>, north: vec4<f32>,
  cameraMeta: vec4<f32>, sunDir: vec4<f32>, flags: vec4<f32>, oceanDeep: vec4<f32>, oceanShallow: vec4<f32>,
  landLow: vec4<f32>, landHigh: vec4<f32>, flora: vec4<f32>, ice: vec4<f32>, atmo: vec4<f32>,
  starColor: vec4<f32>, skyHorizon: vec4<f32>, extra: vec4<f32>, anchorCell: vec4<i32>, anchorFrac: vec4<f32>,
  tileRelCam: vec4<f32>, colonyMeta: vec4<f32>, colonyColor: vec4<f32>, colonyStyle: vec4<f32>,
};

struct ClipmapRingMeta {
  originCellSkirt: vec4<f32>, innerBounds: vec4<f32>, morphMeta: vec4<u32>, flags: vec4<u32>,
};

struct SplatAttr { scaleAlpha: vec4<f32>, quatColor: vec4<u32> };

struct SplatEmitUniforms {
  counts: vec4<u32>,      // .x = maxSplats, .y = nearCanopyCap, .z = terrainSubDiv, .w = grassBladeBudget
  treeCfg: vec4<u32>,     // .x = lod0Puffs, .y = lod1Puffs, .z = fullTerrainMode, .w = ringCount
  env: vec4<f32>,         // .x = cloudCov, .y = timeSec, .z = sizeScale, .w = lodScale
  camMeta: vec4<f32>,     // .x = hasBio, .y = hasLiquid, .z = isMolten, .w = isNoSurface
  windMeta: vec4<f32>,    // .x = windStrength, .y = pixelRad, .z = skyCloudCount, .w = cloudQualityInt
  gustTimes: vec4<f32>,   // last 4 manual gust timestamps (-99 if inactive)
  cloudColor: vec4<f32>,  // .rgb = cloud albedo, .w = planetRadiusM
  wake0: vec4<f32>, wake1: vec4<f32>, wake2: vec4<f32>,
  extraCounts: vec4<u32>, // .x = atmoDustSplats, .y = skyCloudSplats, .z = grassMaxCap, .w = 0u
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

fn adHash1(n: u32) -> f32 {
  var x = ((n >> 16u) ^ n) * 0x45d9f3bu;
  x = ((x >> 16u) ^ x) * 0x45d9f3bu;
  x = (x >> 16u) ^ x;
  return f32(x & 0x00ffffffu) / 16777216.0;
}

fn adHash3(seed: u32) -> vec3<f32> {
  return vec3<f32>(
    adHash1(seed * 747796405u + 2891336453u),
    adHash1(seed * 277803737u + 1442695041u),
    adHash1(seed * 374761393u + 668265263u)
  );
}

fn adQuatFromBasis(c0: vec3<f32>, c1: vec3<f32>, c2: vec3<f32>) -> vec4<f32> {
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

fn adWriteSplat(slot: u32, pos: vec3<f32>, shapeAmt: f32, scaleV: vec3<f32>, alphaV: f32, qIn: vec4<f32>, rgbIn: vec3<f32>, flagsF: f32) {
  let q = normalize(qIn);
  let rgb = clamp(rgbIn, vec3<f32>(0.0), vec3<f32>(16.0));
  splatPosShape[slot] = vec4<f32>(pos, shapeAmt);
  splatAttrs[slot] = SplatAttr(
    vec4<f32>(max(scaleV, vec3<f32>(0.001)), clamp(alphaV, 0.0, 1.0)),
    vec4<u32>(pack2x16float(q.xy), pack2x16float(q.zw), pack2x16float(rgb.rg), pack2x16float(vec2<f32>(rgb.b, flagsF)))
  );
}

fn adWindDir() -> vec2<f32> {
  let ang = adHash1(u.planet.planetSeed + 4127u) * 6.2831853;
  return vec2<f32>(cos(ang), sin(ang));
}

fn adWrapEN(raw: vec2<f32>, camEN: vec2<f32>, spanM: f32) -> vec2<f32> {
  let boxW = spanM * 2.0;
  return camEN + (fract((raw - camEN) / boxW + vec2<f32>(0.5)) - vec2<f32>(0.5)) * boxW;
}

fn adGustBoost(posEN: vec2<f32>, camEN: vec2<f32>, windDir: vec2<f32>, timeSec: f32) -> f32 {
  let alongCam = dot(posEN - camEN, windDir);
  var boost: f32 = 0.0;
  let gt = se.gustTimes;
  for (var k: u32 = 0u; k < 4u; k = k + 1u) {
    let tTrig = select(select(select(gt.x, gt.y, k == 1u), gt.z, k == 2u), gt.w, k == 3u);
    let dt = timeSec - tTrig;
    if (dt > 0.0 && dt < 12.0) {
      let dFront = alongCam - (dt * 19.0 - 28.0);
      boost = boost + exp(-dFront * dFront * 0.0065) * exp(-dt * 0.22) * 1.4;
    }
  }
  return boost;
}

struct AdGroundSample { valid: bool, heightM: f32, moist: f32, normalV: vec3<f32>, slope: f32 };

fn adSampleGround(eastM: f32, northM: f32) -> AdGroundSample {
  let maxRings = min(4u, se.treeCfg.w);
  for (var rIdx: u32 = 0u; rIdx < maxRings; rIdx = rIdx + 1u) {
    let rm = ringMeta[rIdx];
    let cs = rm.originCellSkirt.z;
    let dx = eastM - rm.originCellSkirt.x;
    let dz = northM - rm.originCellSkirt.y;
    let halfSpan = 31.0 * cs;
    if (abs(dx) <= halfSpan && abs(dz) <= halfSpan) {
      let fuv = vec2<f32>(dx / cs + 33.0, dz / cs + 33.0);
      let ringBase = rIdx * 4489u;
      let ix0 = clamp(u32(floor(fuv.x)), 0u, 65u);
      let iz0 = clamp(u32(floor(fuv.y)), 0u, 65u);
      let tx = fract(fuv.x);
      let tz = fract(fuv.y);
      let i00 = ringBase + iz0 * 67u + ix0;
      let s4 = mix(mix(bakedSamples[i00], bakedSamples[i00 + 1u], tx), mix(bakedSamples[i00 + 67u], bakedSamples[i00 + 68u], tx), tz);
      let n4 = mix(mix(bakedNormals[i00], bakedNormals[i00 + 1u], tx), mix(bakedNormals[i00 + 67u], bakedNormals[i00 + 68u], tx), tz);
      return AdGroundSample(true, s4.w, clamp(s4.z, 0.0, 1.0), normalize(n4.xyz), clamp(n4.w, 0.0, 1.0));
    }
  }
  return AdGroundSample(false, 0.0, 0.0, vec3<f32>(0.0, 1.0, 0.0), 0.0);
}

fn adCloudDensitySample(sp: vec3<f32>, baseAlt: f32, deckThick: f32, thresh: f32, seed: u32, isCirrus: bool) -> f32 {
  let altRel = (sp.y - baseAlt) / max(120.0, deckThick);
  let vEnv = select(
    smoothstep(-0.08, 0.12, altRel) * (1.0 - smoothstep(0.60, 1.08, altRel)),
    smoothstep(-0.22, 0.25, altRel) * (1.0 - smoothstep(0.55, 1.15, altRel)),
    isCirrus
  );
  if (vEnv <= 0.005) { return 0.0; }
  let macroFreq = select(0.00017, 0.00011, isCirrus);
  let macroN = fbm3D(vec3<f32>(sp.x * macroFreq, sp.y * 0.00008, -sp.z * macroFreq), seed + 911u, 3);
  let billowN = fbm3D(vec3<f32>(sp.x * 0.00052, sp.y * 0.00034, -sp.z * 0.00052), seed + 2311u, 2);
  let combined = macroN - (1.0 - billowN) * select(0.18, 0.10, isCirrus);
  return smoothstep(thresh - 0.07, thresh + 0.22, combined) * vEnv;
}

// ── Entrypoint 1: Ground Mist Wisps & Backlit Pollen / Seed / Ash Motes ───────
@compute @workgroup_size(64, 1, 1)
fn cs_emit_atmo_dust_splats(@builtin(global_invocation_id) gid: vec3<u32>) {
  let maxDust = se.extraCounts.x;
  let pressureBar = max(0.0, u.cameraMeta.z);
  let isMolten = se.camMeta.z > 0.5;
  if (gid.x >= maxDust || maxDust == 0u || se.camMeta.w > 0.5 || (pressureBar < 0.002 && !isMolten) || atomicLoad(&emittedCount) >= se.counts.x) { return; }

  let idx = gid.x;
  let isMist = (idx % 12u) == 0u;
  let seed = u.planet.planetSeed;
  let h = adHash3(idx * 1664525u + seed * 1013904223u + 733u);
  let h2 = adHash3(idx * 2246822519u + seed * 3266489917u + 2917u);

  let camEN = vec2<f32>(-u.tileRelCam.x, u.tileRelCam.z);
  let timeSec = se.env.y;
  let windStr = clamp(se.windMeta.x, 0.0, 1.8);
  let windDir = adWindDir();
  let windPerp = vec2<f32>(-windDir.y, windDir.x);

  let L = normalize(u.sunDir.xyz);
  let dayFactor = smoothstep(-0.14, 0.28, L.y);
  let atmo = clamp(u.cameraMeta.y, 0.0, 1.0);
  let starTint = mix(vec3<f32>(1.0), u.starColor.rgb, 0.34);
  let skyTint = mix(vec3<f32>(0.05, 0.07, 0.12), mix(u.skyHorizon.rgb, se.cloudColor.rgb, 0.45), dayFactor);
  let sizeMul = clamp(se.env.z, 0.6, 1.6);

  if (isMist) {
    let spanM = 160.0;
    let posEN = adWrapEN((h.xy - vec2<f32>(0.5)) * spanM * 2.0 + windDir * (timeSec * (2.8 + windStr * 5.2)), camEN, spanM);
    let horizDist = length(posEN - camEN);
    if (horizDist < 7.0 || horizDist > spanM * 0.94) { return; }
    let gs = adSampleGround(posEN.x, posEN.y);
    if (!gs.valid) { return; }
    let gustB = adGustBoost(posEN, camEN, windDir, timeSec);
    let slopeDot = dot(vec2<f32>(gs.normalV.x, -gs.normalV.z), -windDir);
    let crestFactor = clamp(0.45 + gs.slope * 1.4 + max(0.0, slopeDot) * 0.75, 0.0, 1.0);
    let anchorPos = vec3<f32>(posEN.x, gs.heightM + 0.45 + h.z * 1.85 + max(0.0, -slopeDot) * 1.2 + gustB * 0.7, -posEN.y);
    let sight = anchorPos + u.tileRelCam.xyz;
    if (length(sight) > 180.0) { return; }
    let clip = u.viewProj * vec4<f32>(sight, 1.0);
    if (clip.w <= 0.5) { return; }
    let ndc = clip.xy / clip.w;
    if (abs(ndc.x) > 1.38 || abs(ndc.y) > 1.38) { return; }

    let edgeFade = smoothstep(7.0, 18.0, horizDist) * (1.0 - smoothstep(spanM * 0.65, spanM * 0.94, horizDist));
    let atmoWeight = clamp(atmo * (0.45 + 0.55 * max(gs.moist, se.env.x)), 0.15, 1.0);
    let alpha = clamp(mix(0.012, 0.038, crestFactor * atmoWeight * (0.72 + 0.28 * h2.x)) * edgeFade, 0.0, 0.04);
    if (alpha < 0.004) { return; }
    let slot = atomicAdd(&emittedCount, 1u);
    if (slot >= se.counts.x) { return; }

    let wAxis3 = normalize(vec3<f32>(windDir.x, clamp(-slopeDot * 0.24, -0.25, 0.35), -windDir.y));
    let wSide3 = normalize(cross(wAxis3, vec3<f32>(0.0, 1.0, 0.0)));
    let q = adQuatFromBasis(wAxis3, normalize(cross(wSide3, wAxis3)), wSide3);
    let lenM = mix(5.5, 15.5, h2.y) * (1.0 + windStr * 0.25 + gustB * 0.20) * sizeMul;
    let fwdGlow = pow(max(0.0, dot(normalize(sight), L)), 4.0) * 0.72 * dayFactor;
    var mistCol = mix(skyTint, se.cloudColor.rgb * starTint, 0.45 + 0.35 * dayFactor) + starTint * fwdGlow;
    if (isMolten) { mistCol = mix(mistCol, vec3<f32>(1.15, 0.44, 0.16), 0.72); }
    mistCol = mistCol / (vec3<f32>(0.88) + mistCol * 0.30);
    adWriteSplat(slot, anchorPos, 0.0, vec3<f32>(lenM, mix(1.1, 3.0, h2.z) * sizeMul, mix(3.2, 8.2, h.z) * sizeMul), alpha, q, mistCol, 0.0);
    return;
  }

  // Subtle low-altitude backlit pollen / seed / ash motes (strictly bobY <= 1.85 m, zero sky snow dots)
  if ((idx % 3u) != 0u) { return; }
  let moteSpan = 28.0;
  let swirlPh = timeSec * (1.2 + h2.x * 1.4) + h.z * 6.28318;
  let driftEN = windDir * (timeSec * (1.6 + windStr * 4.4) * (0.75 + h2.y * 0.5)) + windPerp * (sin(swirlPh) * 1.8);
  let posEN = adWrapEN((h.xy - vec2<f32>(0.5)) * moteSpan * 2.0 + driftEN, camEN, moteSpan);
  let horizDist = length(posEN - camEN);
  if (horizDist < 1.8 || horizDist > moteSpan * 0.94) { return; }
  let gs = adSampleGround(posEN.x, posEN.y);
  if (!gs.valid) { return; }

  let gustB = adGustBoost(posEN, camEN, windDir, timeSec);
  let bobY = clamp(0.18 + h.z * 1.32 + sin(swirlPh * 1.35 + h2.z * 6.28) * 0.18 + gustB * 0.17, 0.14, 1.85);
  let anchorPos = vec3<f32>(posEN.x, gs.heightM + bobY, -posEN.y);
  let sight = anchorPos + u.tileRelCam.xyz;
  let camDist = length(sight);
  if (camDist < 1.8 || camDist > 26.0) { return; }
  let clip = u.viewProj * vec4<f32>(sight, 1.0);
  if (clip.w <= 0.1) { return; }
  let ndc = clip.xy / clip.w;
  if (abs(ndc.x) > 1.18 || abs(ndc.y) > 1.18) { return; }

  let viewDir = normalize(sight);
  let skyFade = 1.0 - smoothstep(0.06, 0.24, viewDir.y);
  if (skyFade <= 0.01) { return; }
  let slot = atomicAdd(&emittedCount, 1u);
  if (slot >= se.counts.x) { return; }

  let aaFloor = camDist * max(max(se.windMeta.y, 0.0007) * 0.42, 0.00032);
  let velEN = windDir * (1.0 + windStr + gustB) + windPerp * cos(swirlPh) * 0.35;
  let vel3 = normalize(vec3<f32>(velEN.x, cos(swirlPh * 1.35) * 0.22 + gustB * 0.15, -velEN.y));
  let side3 = normalize(cross(vel3, vec3<f32>(0.0, 1.0, 0.0)));
  let q = adQuatFromBasis(vel3, normalize(cross(side3, vel3)), side3);
  let moteLen = max((0.014 + (windStr + gustB) * 0.018) * sizeMul, aaFloor * 1.15);
  let moteRad = max((0.006 + h2.z * 0.006) * sizeMul, aaFloor * 0.65);

  let sparkle = 0.50 + 0.50 * sin(timeSec * (4.2 + h2.x * 5.5) + h.x * 62.83);
  let fwdSpark = pow(max(0.0, dot(viewDir, L)), 6.0) * 1.35 * dayFactor;
  let rangeFade = smoothstep(1.8, 3.8, camDist) * (1.0 - smoothstep(16.0, 26.0, camDist)) * skyFade;
  let alpha = clamp(mix(0.14, 0.34, sparkle * (0.38 + 0.62 * min(1.0, fwdSpark))) * rangeFade, 0.0, 0.34);

  var baseCol = mix(vec3<f32>(1.05, 0.96, 0.72), u.flora.rgb * vec3<f32>(1.25, 1.32, 0.82), 0.38);
  if (se.camMeta.x < 0.5) { baseCol = mix(u.landLow.rgb * 1.25, se.cloudColor.rgb, 0.45); }
  if (isMolten) { baseCol = vec3<f32>(2.2, 0.62, 0.14); }
  var lit = select(baseCol * (0.35 + 0.75 * dayFactor + fwdSpark) * starTint, baseCol * (0.95 + sparkle * 1.2), isMolten);
  lit = lit / (vec3<f32>(0.88) + lit * 0.30);
  adWriteSplat(slot, anchorPos, 0.0, vec3<f32>(moteLen, moteRad, moteRad), alpha, q, lit, 0.0);
}

// ── Entrypoint 2: Fractal Cumulus Towers (80 puffs/bank) & Sheared Cirrus (`flagsF = 1.0`) ──
@compute @workgroup_size(64, 1, 1)
fn cs_emit_sky_cloud_splats(@builtin(global_invocation_id) gid: vec3<u32>) {
  let maxClouds = select(u32(se.windMeta.z), se.extraCounts.y, se.extraCounts.y > 0u);
  let cov = se.env.x;
  if (gid.x >= maxClouds || maxClouds == 0u || se.windMeta.w < 0.5 || cov <= 0.02 || se.camMeta.w > 0.5 || atomicLoad(&emittedCount) >= se.counts.x) { return; }

  let idx = gid.x;
  let bankSize: u32 = 80u;
  let bankId = idx / bankSize;
  let subId = idx % bankSize;
  let isCirrus = (bankId % 5u) == 0u;
  let seed = u.planet.planetSeed;
  let hb = adHash3(bankId * 2246822519u + seed * 3266489917u + 131u);
  let hp = adHash3(idx * 1664525u + bankId * 1013904223u + 577u);
  let hp2 = adHash3(idx * 374761393u + seed * 668265263u + 1993u);

  let camBaseAltM = max(0.0, u.cameraMeta.x) + max(0.0, -u.tileRelCam.y);
  let spanM = select(14500.0, 21000.0, isCirrus);
  let windDir = adWindDir();
  let windPerp = vec2<f32>(-windDir.y, windDir.x);
  let windSpeed = (1.0 + clamp(se.windMeta.x, 0.0, 1.8) * 0.85) * select(11.0, 28.0, isCirrus);
  let camEN = vec2<f32>(-u.tileRelCam.x, u.tileRelCam.z);
  let bankEN = adWrapEN((vec2<f32>(hb.x, hb.z) - vec2<f32>(0.5)) * spanM * 2.0 + windDir * (se.env.y * windSpeed), camEN, spanM);

  // Flat cumulus condensation base 2.1–2.5 km; sweeping sheared cirrus 6.0–8.0 km
  let bankBaseAlt = camBaseAltM + select(2100.0 + hb.y * 400.0, 6000.0 + hb.y * 2000.0, isCirrus);
  let macroFreq = select(0.00017, 0.00011, isCirrus);
  let macroDens = fbm3D(vec3<f32>(bankEN.x * macroFreq, bankBaseAlt * 0.00008, bankEN.y * macroFreq), seed + 911u, 3);
  let thresh = mix(0.68, 0.24, cov);
  let bankMask = smoothstep(thresh - 0.06, thresh + 0.22, macroDens);
  if (bankMask <= 0.05) { return; }

  let bankScale = (0.78 + hb.x * 0.52) * (0.72 + bankMask * 0.55);
  let towerHeight = select((1320.0 + bankMask * 620.0) * (0.85 + hb.z * 0.30), 210.0, isCirrus);
  let sizeMul = clamp(se.env.z, 0.6, 1.6);

  var offEN = vec2<f32>(0.0);
  var liftY: f32 = 0.0;
  var heightFrac: f32 = 0.5;
  var scaleV = vec3<f32>(160.0, 90.0, 120.0);
  var puffAlphaBase: f32 = 0.48;
  var fringeBoost: f32 = 0.0;

  if (isCirrus) {
    let ribbonId = f32(subId % 4u) - 1.5;
    let alongT = f32(subId / 4u) / 19.0 - 0.5;
    let streakLen = (2600.0 + hb.z * 1800.0) * bankScale;
    let waveCross = sin(alongT * 5.2 + hb.x * 6.283 + ribbonId * 0.9) * 340.0 + ribbonId * 280.0;
    offEN = windDir * (alongT * streakLen + (hp.x - 0.5) * 240.0) + windPerp * (waveCross + (hp.y - 0.5) * 190.0);
    liftY = (hp.z - 0.25) * 180.0 + alongT * 140.0;
    heightFrac = clamp(0.65 + hp.z * 0.35, 0.5, 1.0);
    let endTaper = 1.0 - smoothstep(0.32, 0.52, abs(alongT));
    let puffRad = (190.0 + bankMask * 210.0) * (0.65 + 0.35 * endTaper) * sizeMul;
    scaleV = puffRad * vec3<f32>(3.1 + hp.x * 1.35, 0.15 + hp.z * 0.07, 0.58 + hp.y * 0.24);
    puffAlphaBase = mix(0.11, 0.25, endTaper * (0.6 + 0.4 * hp2.x));
    fringeBoost = 0.65;
  } else {
    let goldenAng = f32(subId) * 2.3999632 + hp.x * 0.48;
    let gDir = vec2<f32>(cos(goldenAng), sin(goldenAng));
    if (subId < 24u) {
      // Layer 0: Flat cool-shadowed condensation cloud base (2.1–2.5 km)
      offEN = gDir * ((75.0 + sqrt((f32(subId) + hp.y) / 24.0) * 620.0) * bankScale);
      liftY = hp.z * 115.0;
      heightFrac = clamp(liftY / max(300.0, towerHeight), 0.0, 0.14);
      let puffRad = (155.0 + bankMask * 125.0) * (0.82 + hp2.x * 0.36) * sizeMul;
      scaleV = puffRad * vec3<f32>(1.58 + hp.x * 0.46, 0.36 + hp.z * 0.12, 1.24 + hp.y * 0.32);
      puffAlphaBase = 0.56;
    } else if (subId < 54u) {
      // Layer 1: Mid-tower billowing core lobes clustered around 4 sub-turrets
      let lIdx = subId - 24u;
      let ht = adHash3(bankId * 919u + (lIdx % 4u) * 4177u + seed);
      let tAng = ht.x * 6.2831853;
      let climb = (f32(lIdx / 4u) + hp.z) / 8.0;
      offEN = vec2<f32>(cos(tAng), sin(tAng)) * ((85.0 + ht.y * 280.0) * bankScale) + gDir * ((55.0 + sqrt(hp.y) * 255.0) * bankScale * (1.05 - climb * 0.35));
      liftY = 135.0 + climb * towerHeight * (0.58 + ht.z * 0.16);
      heightFrac = clamp(liftY / max(300.0, towerHeight), 0.12, 0.72);
      let puffRad = (118.0 + bankMask * 105.0) * (1.08 - climb * 0.24) * sizeMul;
      scaleV = puffRad * vec3<f32>(1.24 + hp.x * 0.32, 0.72 + hp.z * 0.22, 1.04 + hp.y * 0.28);
      puffAlphaBase = 0.52;
    } else if (subId < 70u) {
      // Layer 2: Upper billowing stacked cauliflower turrets rising to 3.6–4.4 km
      let uIdx = subId - 54u;
      let ht = adHash3(bankId * 1361u + (uIdx % 3u) * 6151u + seed + 17u);
      let tAng = ht.x * 6.2831853;
      let tierT = (f32(uIdx / 3u) + hp.z) / 5.5;
      offEN = vec2<f32>(cos(tAng), sin(tAng)) * ((40.0 + ht.y * 195.0) * bankScale) + gDir * ((30.0 + sqrt(hp.y) * 148.0) * bankScale * (1.0 - tierT * 0.42)) + windDir * (tierT * 110.0);
      liftY = towerHeight * (0.54 + tierT * 0.46) * (0.88 + ht.z * 0.22);
      heightFrac = clamp(liftY / max(300.0, towerHeight), 0.54, 1.0);
      let puffRad = (84.0 + bankMask * 78.0) * (1.02 - tierT * 0.28) * sizeMul;
      scaleV = puffRad * vec3<f32>(1.06 + hp.x * 0.24, 0.86 + hp.z * 0.24, 0.98 + hp.y * 0.22);
      puffAlphaBase = 0.48;
      fringeBoost = 0.28;
    } else {
      // Layer 3: Ragged wispy sunlit fringes & wind-sheared edge scud
      offEN = gDir * ((420.0 + hp.y * 420.0) * bankScale) + windDir * (140.0 + hp2.y * 220.0);
      liftY = 120.0 + hp.z * towerHeight * 0.78;
      heightFrac = clamp(liftY / max(300.0, towerHeight), 0.14, 0.92);
      let puffRad = (62.0 + bankMask * 68.0) * (0.75 + hp2.x * 0.50) * sizeMul;
      scaleV = puffRad * vec3<f32>(1.85 + hp.x * 0.75, 0.42 + hp.z * 0.20, 0.78 + hp.y * 0.30);
      puffAlphaBase = mix(0.16, 0.32, hp2.z);
      fringeBoost = 0.85;
    }
  }

  let posEN = bankEN + offEN;
  let anchorPos = vec3<f32>(posEN.x, bankBaseAlt + liftY, -posEN.y);
  let sight = anchorPos + u.tileRelCam.xyz;
  let clip = u.viewProj * vec4<f32>(sight, 1.0);
  if (clip.w <= 1.0) { return; }
  let ndc = clip.xy / clip.w;
  if (abs(ndc.x) > 1.48 || abs(ndc.y) > 1.48) { return; }

  let distHoriz = length(posEN - camEN);
  let alpha = clamp(bankMask * (1.0 - smoothstep(spanM * 0.66, spanM * 0.96, distHoriz)) * puffAlphaBase, 0.0, 0.78);
  if (alpha < 0.008) { return; }
  let slot = atomicAdd(&emittedCount, 1u);
  if (slot >= se.counts.x) { return; }

  let shearAng = atan2(windDir.y, windDir.x) + select((hp.x - 0.5) * 1.45, (hp.x - 0.5) * 0.28, isCirrus);
  let axisX = vec3<f32>(cos(shearAng), 0.0, -sin(shearAng));
  let q = adQuatFromBasis(axisX, vec3<f32>(0.0, 1.0, 0.0), normalize(cross(axisX, vec3<f32>(0.0, 1.0, 0.0))));

  // 6-step exponentially-spaced optical-depth (`tau`) sun-marching
  let L = normalize(u.sunDir.xyz);
  let rayDir = normalize(sight);
  let baseStep = select(105.0, 210.0, isCirrus);
  let stepMults = array<f32, 6>(0.55, 1.15, 2.0, 3.1, 4.5, 6.2);
  let stepWeights = array<f32, 6>(0.95, 0.90, 0.82, 0.72, 0.60, 0.48);
  var tau: f32 = select((1.0 - heightFrac) * (0.62 * bankMask + 0.16), 0.08, isCirrus);
  let extMul = select(0.58, 0.22, isCirrus);
  for (var s: u32 = 0u; s < 6u; s = s + 1u) {
    let sp = anchorPos + L * (stepMults[s] * baseStep);
    tau = tau + adCloudDensitySample(sp, bankBaseAlt, towerHeight, thresh, seed, isCirrus) * stepWeights[s] * extMul;
  }

  let directTrans = exp(-tau * 1.42);
  let multiScatter = exp(-tau * 0.42) * 0.46;
  let powder = 1.0 - exp(-tau * 2.35) * 0.44;
  let dayFactor = smoothstep(-0.14, 0.28, L.y);
  let termBand = smoothstep(-0.18, 0.03, L.y) * (1.0 - smoothstep(0.03, 0.30, L.y));
  let starTint = mix(vec3<f32>(1.0), u.starColor.rgb, 0.34);
  let heightLift = mix(0.36, 1.24, smoothstep(0.0, 0.88, heightFrac));

  // Deep cool storm-base contrast vs bright sunlit cauliflower tops + warm golden-orange/crimson sunset rim
  let coolAmbient = mix(vec3<f32>(0.035, 0.052, 0.095), mix(u.skyHorizon.rgb, vec3<f32>(0.34, 0.44, 0.58), 0.48) * 0.46, dayFactor);
  let stormBaseTint = mix(coolAmbient * 0.66, coolAmbient, smoothstep(0.0, 0.32, heightFrac));
  let sunCol = se.cloudColor.rgb * starTint * 1.32;
  let scatterW = clamp((directTrans * 0.78 + multiScatter) * powder * heightLift, 0.0, 1.35);
  var lit = mix(stormBaseTint, sunCol, smoothstep(0.14, 0.96, scatterW));

  let sunsetRimCol = mix(vec3<f32>(0.92, 0.28, 0.22), vec3<f32>(1.32, 0.66, 0.24), smoothstep(0.12, 0.85, heightFrac + directTrans * 0.4));
  lit = mix(lit, sunsetRimCol * starTint, termBand * (0.48 + 0.34 * (directTrans + fringeBoost * 0.35)));

  // Dual-lobe Henyey-Greenstein forward scattering: crisp silver-lining rim (`pow(..., 16)`) + broad Mie halo (`pow(..., 3)`)
  let cosTheta = max(0.0, dot(rayDir, L));
  let edgeTrans = 0.36 + 0.94 * exp(-tau * 0.68) + fringeBoost * 0.45;
  let silverRim = pow(cosTheta, 16.0) * edgeTrans * (dayFactor + termBand * 1.15);
  let mieHalo = pow(cosTheta, 3.0) * (0.28 * directTrans + 0.14 * multiScatter) * (dayFactor + termBand * 0.75);
  let rimTint = mix(sunCol, vec3<f32>(1.38, 0.74, 0.32) * starTint, termBand * 0.75);
  lit = mix(vec3<f32>(0.020, 0.032, 0.062), lit, dayFactor) + rimTint * (silverRim * 1.25 + mieHalo);

  // Smooth horizon aerial perspective blend
  let horizHaze = smoothstep(spanM * 0.48, spanM * 0.98, distHoriz) * 0.56;
  let skyHoriz = mix(vec3<f32>(0.018, 0.028, 0.058), u.skyHorizon.rgb, dayFactor);
  lit = mix(lit, skyHoriz, horizHaze);
  lit = lit / (vec3<f32>(0.88) + lit * 0.26);

  adWriteSplat(slot, anchorPos, 0.0, scaleV, alpha, q, lit, 1.0);
}
