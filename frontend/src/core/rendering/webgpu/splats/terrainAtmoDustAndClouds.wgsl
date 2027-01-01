// Zook Astro — Procedural 3DGS Atmospheric Ground Mist, Backlit Motes & Sky Clouds (WGSL)
//
// Portions adapted from Gaussian-Splat-Lite (`storm-meadow`, `infinite-meadow/clouds.js`,
// Apache-2.0): windward crest mist wisps, backlit airborne pollen/ash motes, and multi-step
// optical-depth (`tau`) sun-marching cumulus & cirrus volumetric clouds with silver-lining.
//
// Concatenated after `samplePlanet.wgsl` + `planetCellNoise.wgsl`.
// Emits into locked SoA buffers (`splatPosShape` + `splatAttrs` + `emittedCount`) using
// `atmoEmitBGL` (exact same 7 storage buffers 2..8 as `terrainEmitBGL`).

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

struct ClipmapRingMeta {
  originCellSkirt: vec4<f32>,
  innerBounds: vec4<f32>,
  morphMeta: vec4<u32>,
  flags: vec4<u32>,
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
  var x = n;
  x = ((x >> 16u) ^ x) * 0x45d9f3bu;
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

fn adWriteSplat(
  slot: u32,
  pos: vec3<f32>,
  shapeAmt: f32,
  scaleV: vec3<f32>,
  alphaV: f32,
  qIn: vec4<f32>,
  rgbIn: vec3<f32>,
  flagsF: f32
) {
  let q = normalize(qIn);
  let rgb = clamp(rgbIn, vec3<f32>(0.0), vec3<f32>(16.0));
  splatPosShape[slot] = vec4<f32>(pos, shapeAmt);
  splatAttrs[slot] = SplatAttr(
    vec4<f32>(max(scaleV, vec3<f32>(0.001)), clamp(alphaV, 0.0, 1.0)),
    vec4<u32>(
      pack2x16float(q.xy),
      pack2x16float(q.zw),
      pack2x16float(rgb.rg),
      pack2x16float(vec2<f32>(rgb.b, flagsF))
    )
  );
}

fn adWindDir() -> vec2<f32> {
  let ang = adHash1(u.planet.planetSeed + 4127u) * 6.2831853;
  return vec2<f32>(cos(ang), sin(ang));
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

struct AdGroundSample {
  valid: bool,
  heightM: f32,
  moist: f32,
  normalV: vec3<f32>,
  slope: f32,
};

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

// ── Entrypoint 1: Ground Mist Wisps & Backlit Pollen / Seed / Ash Motes ───────
@compute @workgroup_size(64, 1, 1)
fn cs_emit_atmo_dust_splats(@builtin(global_invocation_id) gid: vec3<u32>) {
  let maxDust = se.extraCounts.x;
  let pressureBar = max(0.0, u.cameraMeta.z);
  let isMolten = se.camMeta.z > 0.5;
  if (gid.x >= maxDust || maxDust == 0u || se.camMeta.w > 0.5 || (pressureBar < 0.002 && !isMolten) || atomicLoad(&emittedCount) >= se.counts.x) {
    return;
  }

  let idx = gid.x;
  let isMist = (idx % 12u) == 0u;
  let seed = u.planet.planetSeed;
  let h = adHash3(idx * 1664525u + seed * 1013904223u + 733u);
  let h2 = adHash3(idx * 2246822519u + seed * 3266489917u + 2917u);

  let camE = -u.tileRelCam.x;
  let camN = u.tileRelCam.z;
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
    // Low-opacity ground mist wisps lifting off windward crests & trailing across lee slopes
    let spanM = 160.0;
    let speed = 2.8 + windStr * 5.2;
    let drift = windDir * (timeSec * speed);
    let rawE = (h.x - 0.5) * spanM * 2.0 + drift.x;
    let rawN = (h.y - 0.5) * spanM * 2.0 + drift.y;
    let eastM = camE + (fract((rawE - camE) / (spanM * 2.0) + 0.5) - 0.5) * spanM * 2.0;
    let northM = camN + (fract((rawN - camN) / (spanM * 2.0) + 0.5) - 0.5) * spanM * 2.0;
    let horizDist = length(vec2<f32>(eastM - camE, northM - camN));
    if (horizDist < 7.0 || horizDist > spanM * 0.94) {
      return;
    }

    let gs = adSampleGround(eastM, northM);
    if (!gs.valid) { return; }
    let gustB = adGustBoost(vec2<f32>(eastM, northM), vec2<f32>(camE, camN), windDir, timeSec);
    // Windward slope faces into the wind; lee slope faces downwind
    let slopeDot = dot(vec2<f32>(gs.normalV.x, -gs.normalV.z), -windDir);
    let crestFactor = clamp(0.45 + gs.slope * 1.4 + max(0.0, slopeDot) * 0.75, 0.0, 1.0);
    let leeTrail = max(0.0, -slopeDot) * 2.6;
    let anchorPos = vec3<f32>(eastM, gs.heightM + 0.5 + h.z * 2.2 + leeTrail * 0.6 + gustB * 0.9, -northM);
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
    let wUp3 = normalize(cross(wSide3, wAxis3));
    let q = adQuatFromBasis(wAxis3, wUp3, wSide3);

    let lenM = mix(5.5, 15.5, h2.y) * (1.0 + windStr * 0.25 + gustB * 0.20) * sizeMul;
    let thickM = mix(1.1, 3.2, h2.z) * sizeMul;
    let widM = mix(3.2, 8.2, h.z) * sizeMul;

    let viewDir = normalize(sight);
    let fwdGlow = pow(max(0.0, dot(viewDir, L)), 4.0) * 0.72 * dayFactor;
    var mistCol = mix(skyTint, se.cloudColor.rgb * starTint, 0.45 + 0.35 * dayFactor) + starTint * fwdGlow;
    if (isMolten) {
      mistCol = mix(mistCol, vec3<f32>(1.15, 0.44, 0.16), 0.72);
    }
    mistCol = mistCol / (vec3<f32>(0.88) + mistCol * 0.30);
    adWriteSplat(slot, anchorPos, 0.0, vec3<f32>(lenM, thickM, widM), alpha, q, mistCol, 0.0);
    return;
  }

  // Sparkling backlit airborne pollen / seed / volcanic ash motes (kept low & sparse)
  if ((idx % 3u) != 0u) { return; }
  let moteSpan = 28.0;
  let gustSpeed = 1.6 + windStr * 4.4;
  let swirlPh = timeSec * (1.2 + h2.x * 1.4) + h.z * 6.28318;
  let driftEN = windDir * (timeSec * gustSpeed * (0.75 + h2.y * 0.5)) + windPerp * (sin(swirlPh) * 1.8);
  let rawE = (h.x - 0.5) * moteSpan * 2.0 + driftEN.x;
  let rawN = (h.y - 0.5) * moteSpan * 2.0 + driftEN.y;
  let eastM = camE + (fract((rawE - camE) / (moteSpan * 2.0) + 0.5) - 0.5) * moteSpan * 2.0;
  let northM = camN + (fract((rawN - camN) / (moteSpan * 2.0) + 0.5) - 0.5) * moteSpan * 2.0;
  let horizDist = length(vec2<f32>(eastM - camE, northM - camN));
  if (horizDist < 1.8 || horizDist > moteSpan * 0.94) {
    return;
  }

  let gs = adSampleGround(eastM, northM);
  if (!gs.valid) {
    return;
  }
  let gustB = adGustBoost(vec2<f32>(eastM, northM), vec2<f32>(camE, camN), windDir, timeSec);
  let bobY = 0.18 + h.z * 1.85 + sin(swirlPh * 1.35 + h2.z * 6.28) * 0.25 + gustB * 0.35;
  let anchorPos = vec3<f32>(eastM, gs.heightM + bobY, -northM);
  let sight = anchorPos + u.tileRelCam.xyz;
  let camDist = length(sight);
  if (camDist < 1.8 || camDist > 26.0) {
    return;
  }
  let clip = u.viewProj * vec4<f32>(sight, 1.0);
  if (clip.w <= 0.1) {
    return;
  }
  let ndc = clip.xy / clip.w;
  if (abs(ndc.x) > 1.18 || abs(ndc.y) > 1.18) {
    return;
  }

  let slot = atomicAdd(&emittedCount, 1u);
  if (slot >= se.counts.x) {
    return;
  }

  let pixelRad = max(se.windMeta.y, 0.0007);
  let aaFloor = camDist * max(pixelRad * 0.42, 0.00032);
  let vel3 = normalize(vec3<f32>(
    windDir.x * (1.0 + windStr + gustB) + windPerp.x * cos(swirlPh) * 0.35,
    cos(swirlPh * 1.35) * 0.25 + gustB * 0.18,
    -(windDir.y * (1.0 + windStr + gustB) + windPerp.y * cos(swirlPh) * 0.35)
  ));
  let side3 = normalize(cross(vel3, vec3<f32>(0.0, 1.0, 0.0)));
  let up3 = normalize(cross(side3, vel3));
  let q = adQuatFromBasis(vel3, up3, side3);

  let moteLen = max((0.014 + (windStr + gustB) * 0.018) * sizeMul, aaFloor * 1.15);
  let moteRad = max((0.006 + h2.z * 0.006) * sizeMul, aaFloor * 0.65);

  let viewDir = normalize(sight);
  let sparkle = 0.50 + 0.50 * sin(timeSec * (4.2 + h2.x * 5.5) + h.x * 62.83);
  let fwdSpark = pow(max(0.0, dot(viewDir, L)), 6.0) * 1.35 * dayFactor;
  let skyFade = 1.0 - smoothstep(0.08, 0.28, viewDir.y);
  let rangeFade = smoothstep(1.8, 3.8, camDist) * (1.0 - smoothstep(16.0, 26.0, camDist)) * skyFade;
  let alpha = clamp(mix(0.14, 0.36, sparkle * (0.38 + 0.62 * min(1.0, fwdSpark))) * rangeFade, 0.0, 0.36);

  var baseCol = mix(vec3<f32>(1.05, 0.96, 0.72), u.flora.rgb * vec3<f32>(1.25, 1.32, 0.82), 0.38);
  if (se.camMeta.x < 0.5) {
    baseCol = mix(u.landLow.rgb * 1.25, se.cloudColor.rgb, 0.45);
  }
  if (isMolten) {
    baseCol = vec3<f32>(2.2, 0.62, 0.14);
  }
  var lit = baseCol * (0.35 + 0.75 * dayFactor + fwdSpark) * starTint;
  if (isMolten) {
    lit = baseCol * (0.95 + sparkle * 1.2);
  }
  lit = lit / (vec3<f32>(0.88) + lit * 0.30);
  adWriteSplat(slot, anchorPos, 0.0, vec3<f32>(moteLen, moteRad, moteRad), alpha, q, lit, 0.0);
}

// ── Entrypoint 2: Multi-Deck Anisotropic Cumulus & Cirrus Sky Clouds (`flagsF = 1.0`) ──
@compute @workgroup_size(64, 1, 1)
fn cs_emit_sky_cloud_splats(@builtin(global_invocation_id) gid: vec3<u32>) {
  let maxClouds = select(u32(se.windMeta.z), se.extraCounts.y, se.extraCounts.y > 0u);
  let cov = se.env.x;
  if (gid.x >= maxClouds || maxClouds == 0u || se.windMeta.w < 0.5 || cov <= 0.02 || se.camMeta.w > 0.5) {
    return;
  }
  if (atomicLoad(&emittedCount) >= se.counts.x) {
    return;
  }

  let idx = gid.x;
  let isCirrus = (idx % 5u) == 0u;
  let bankId = idx / 12u;
  let subId = idx % 12u;
  let seed = u.planet.planetSeed;
  let hb = adHash3(bankId * 2246822519u + seed * 3266489917u + 131u);
  let hp = adHash3(idx * 1664525u + bankId * 1013904223u + 577u);

  // Guaranteed high altitude above camera: 2.2–3.6 km cumulus, 5.5–7.5 km cirrus
  let camBaseAltM = max(0.0, u.cameraMeta.x) + max(0.0, -u.tileRelCam.y);
  let spanM = select(11500.0, 17500.0, isCirrus);
  let windDir = adWindDir();
  let windSpeed = (1.0 + clamp(se.windMeta.x, 0.0, 1.8) * 0.85) * select(12.0, 26.0, isCirrus);
  let drift = windDir * (se.env.y * windSpeed);
  let camE = -u.tileRelCam.x;
  let camN = u.tileRelCam.z;

  let rawE = (hb.x - 0.5) * spanM * 2.0 + drift.x;
  let rawN = (hb.z - 0.5) * spanM * 2.0 + drift.y;
  let bankE = camE + (fract((rawE - camE) / (spanM * 2.0) + 0.5) - 0.5) * spanM * 2.0;
  let bankN = camN + (fract((rawN - camN) / (spanM * 2.0) + 0.5) - 0.5) * spanM * 2.0;

  let bankBaseAlt = camBaseAltM + select(2200.0 + hb.y * 1400.0, 5500.0 + hb.y * 2000.0, isCirrus);
  let macroSample = vec3<f32>(bankE * 0.00018, bankBaseAlt * 0.00009, bankN * 0.00018);
  let macroDens = fbm3D(macroSample, seed + 911u, 3);
  let thresh = mix(0.68, 0.28, cov);
  let bankMask = smoothstep(thresh - 0.06, thresh + 0.20, macroDens);
  if (bankMask <= 0.06) {
    return;
  }

  let subAng = f32(subId) * 2.39996 + hp.x * 0.65;
  let spreadR = select(115.0 + sqrt(hp.y) * 510.0, 260.0 + sqrt(hp.y) * 1120.0, isCirrus);
  let deckThick = select(420.0, 140.0, isCirrus);
  let domeLift = select(pow(max(0.0, 1.0 - spreadR / 660.0), 1.35) * 330.0 + hp.z * 90.0, hp.z * 70.0, isCirrus);
  let posE = bankE + cos(subAng) * spreadR;
  let posN = bankN + sin(subAng) * spreadR;
  let posY = bankBaseAlt + domeLift;
  let anchorPos = vec3<f32>(posE, posY, -posN);
  let sight = anchorPos + u.tileRelCam.xyz;

  // Frustum cull clouds behind or outside camera cone
  let clip = u.viewProj * vec4<f32>(sight, 1.0);
  if (clip.w <= 1.0) {
    return;
  }
  let ndc = clip.xy / clip.w;
  if (abs(ndc.x) > 1.46 || abs(ndc.y) > 1.46) {
    return;
  }

  let distHoriz = length(vec2<f32>(posE - camE, posN - camN));
  let edgeFade = 1.0 - smoothstep(spanM * 0.68, spanM * 0.96, distHoriz);
  let alpha = clamp(bankMask * edgeFade * select(0.54, 0.22, isCirrus), 0.0, 0.76);
  if (alpha < 0.01) {
    return;
  }

  let slot = atomicAdd(&emittedCount, 1u);
  if (slot >= se.counts.x) {
    return;
  }

  // Anisotropic horizontal cumulus billows / sheared high-altitude cirrus wisps
  let puffRad = select(95.0 + bankMask * 155.0, 235.0 + bankMask * 270.0, isCirrus) * clamp(se.env.z, 0.6, 1.6);
  let aspect = select(1.42 + hp.y * 0.48, 2.55 + hp.x * 0.95, isCirrus);
  let sx = puffRad * aspect;
  let sy = puffRad * select(0.56 + hp.z * 0.14, 0.20 + hp.z * 0.08, isCirrus);
  let sz = puffRad * (0.86 + hp.x * 0.28);

  let shearAng = atan2(windDir.y, windDir.x) + select((hp.x - 0.5) * 1.4, (hp.x - 0.5) * 0.35, isCirrus);
  let axisX = vec3<f32>(cos(shearAng), 0.0, -sin(shearAng));
  let axisY = vec3<f32>(0.0, 1.0, 0.0);
  let axisZ = normalize(cross(axisX, axisY));
  let q = adQuatFromBasis(axisX, axisY, axisZ);

  // `infinite-meadow/clouds.js` multi-step optical-depth (`tau`) sun-marching scatter
  let L = normalize(u.sunDir.xyz);
  let rayDir = normalize(sight);
  let stepDist = select(165.0, 260.0, isCirrus);
  var tau: f32 = 0.0;
  for (var s: u32 = 1u; s <= 4u; s = s + 1u) {
    let sp = anchorPos + L * (f32(s) * stepDist);
    let altRel = (sp.y - bankBaseAlt) / deckThick;
    let vEnv = smoothstep(-0.18, 0.24, altRel) * (1.0 - smoothstep(0.68, 1.18, altRel));
    let dSample = fbm3D(vec3<f32>(sp.x * 0.00018, sp.y * 0.00009, -sp.z * 0.00018), seed + 911u, 3);
    let localD = smoothstep(thresh - 0.08, thresh + 0.22, dSample) * vEnv;
    tau = tau + localD * select(0.72, 0.28, isCirrus);
  }
  let directTrans = exp(-tau * 1.35);
  let powder = 1.0 - exp(-tau * 2.1) * 0.42;

  let dayFactor = smoothstep(-0.14, 0.28, L.y);
  let termBand = smoothstep(-0.18, 0.04, L.y) * (1.0 - smoothstep(0.04, 0.28, L.y));
  let starTint = mix(vec3<f32>(1.0), u.starColor.rgb, 0.34);
  let baseAlb = se.cloudColor.rgb;
  let domeFactor = clamp(0.45 + (domeLift / deckThick) * 0.65, 0.42, 1.12);

  let shadowCol = mix(vec3<f32>(0.04, 0.06, 0.11), mix(u.skyHorizon.rgb, baseAlb, 0.48) * 0.54, dayFactor);
  let sunCol = baseAlb * starTint * 1.24;
  let scatterW = clamp(directTrans * powder * domeFactor, 0.0, 1.2);
  var lit = mix(shadowCol, sunCol, smoothstep(0.18, 0.92, scatterW));
  lit = mix(lit, vec3<f32>(1.08, 0.56, 0.28) * starTint, termBand * 0.62);

  // Silver-lining forward scatter (`pow(max(0, dot(ray, sun)), 15)`) + soft Mie halo
  let cosTheta = max(0.0, dot(rayDir, L));
  let silver = pow(cosTheta, 15.0) * (0.42 + 0.92 * exp(-tau * 0.72)) * (dayFactor + termBand * 0.85);
  let mieHalo = pow(cosTheta, 3.0) * 0.26 * directTrans * dayFactor;
  lit = mix(vec3<f32>(0.025, 0.04, 0.075), lit, dayFactor) + sunCol * (silver * 1.15 + mieHalo);

  // Blend distant horizon clouds softly into atmospheric sky horizon
  let horizHaze = smoothstep(spanM * 0.52, spanM * 0.98, distHoriz) * 0.45;
  let skyHoriz = mix(vec3<f32>(0.02, 0.032, 0.064), u.skyHorizon.rgb, dayFactor);
  lit = mix(lit, skyHoriz, horizHaze);
  lit = lit / (vec3<f32>(0.88) + lit * 0.26);

  adWriteSplat(slot, anchorPos, 0.0, vec3<f32>(sx, sy, sz), alpha, q, lit, 1.0);
}
