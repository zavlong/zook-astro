// Zook Astro — Procedural 3DGS Sweeping Ground Dust Streamers, Sunlit Motes & Wispy Sky Cloud Fringes (WGSL)
//
// Portions adapted from Gaussian-Splat-Lite (`storm-meadow/dust.js`, `infinite-meadow/clouds.js`,
// Apache-2.0): wind-stretched atmospheric dust veils & mist ribbons lifting off windward ridges
// and sweeping across grass with canopy shadow darkening + HDR backlit gold glow, low-skimming
// backlit seed/pollen flecks, and ultra-soft wispy cloud-edge fringes blending seamlessly onto
// `terrainSkyDome.wgsl`'s continuous volumetric raymarched cloud deck.
// Concatenated after `samplePlanet.wgsl` + `planetCellNoise.wgsl` + `terrainWindField.wgsl`. Uses `terrainEmitBGL`.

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

// Locked 192-byte cross-worker `SplatEmitUniforms` layout (`shadowOriginSpan` at bytes 176..191).
struct SplatEmitUniforms {
  counts: vec4<u32>,           // .x = maxSplats, .y = nearCanopyCap, .z = terrainSubDiv, .w = grassBladeBudget
  treeCfg: vec4<u32>,          // .x = lod0Puffs, .y = lod1Puffs, .z = fullTerrainMode, .w = ringCount
  env: vec4<f32>,              // .x = cloudCov, .y = timeSec, .z = sizeScale, .w = lodScale
  camMeta: vec4<f32>,          // .x = hasBio, .y = hasLiquid, .z = isMolten, .w = isNoSurface
  windMeta: vec4<f32>,         // .x = windStrength, .y = pixelRad, .z = skyCloudCount, .w = cloudQualityInt
  gustTimes: vec4<f32>,        // last 4 manual gust timestamps (-99 if inactive)
  cloudColor: vec4<f32>,       // .rgb = cloud albedo, .w = planetRadiusM
  wake0: vec4<f32>, wake1: vec4<f32>, wake2: vec4<f32>,
  extraCounts: vec4<u32>,      // .x = atmoDustSplats, .y = skyCloudSplats, .z = grassMaxCap, .w = packedCamFwdEN
  shadowOriginSpan: vec4<f32>, // .x = camAnchorEast, .y = camAnchorNorth, .z = shadowSpanM, .w = 1/max(0.24, sunDir.y)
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
    let sc = sqrt(max(1e-8, tr + 1.0)) * 2.0;
    q = vec4<f32>((c1.z - c2.y) / sc, (c2.x - c0.z) / sc, (c0.y - c1.x) / sc, 0.25 * sc);
  } else if (c0.x > c1.y && c0.x > c2.z) {
    let sc = sqrt(max(1e-8, 1.0 + c0.x - c1.y - c2.z)) * 2.0;
    q = vec4<f32>(0.25 * sc, (c1.x + c0.y) / sc, (c2.x + c0.z) / sc, (c1.z - c2.y) / sc);
  } else if (c1.y > c2.z) {
    let sc = sqrt(max(1e-8, 1.0 + c1.y - c0.x - c2.z)) * 2.0;
    q = vec4<f32>((c1.x + c0.y) / sc, 0.25 * sc, (c2.y + c1.z) / sc, (c2.x - c0.z) / sc);
  } else {
    let sc = sqrt(max(1e-8, 1.0 + c2.z - c0.x - c1.y)) * 2.0;
    q = vec4<f32>((c2.x + c0.z) / sc, (c2.y + c1.z) / sc, 0.25 * sc, (c0.y - c1.x) / sc);
  }
  return normalize(q);
}

fn adWriteSplat(slot: u32, pos: vec3<f32>, shapeAmt: f32, scaleV: vec3<f32>, alphaV: f32, qIn: vec4<f32>, rgbIn: vec3<f32>, flagsF: f32) {
  let q = normalize(qIn);
  // Linear HDR radiance clamped safely to 16.0 for IEEE-754 f16 packing
  let rgb = clamp(rgbIn, vec3<f32>(0.0), vec3<f32>(16.0));
  splatPosShape[slot] = vec4<f32>(pos, shapeAmt);
  splatAttrs[slot] = SplatAttr(
    vec4<f32>(max(scaleV, vec3<f32>(0.001)), clamp(alphaV, 0.0, 1.0)),
    vec4<u32>(pack2x16float(q.xy), pack2x16float(q.zw), pack2x16float(rgb.rg), pack2x16float(vec2<f32>(rgb.b, flagsF)))
  );
}

fn adWrapEN(raw: vec2<f32>, anchorEN: vec2<f32>, spanM: f32) -> vec2<f32> {
  let boxW = spanM * 2.0;
  return anchorEN + (fract((raw - anchorEN) / boxW + vec2<f32>(0.5)) - vec2<f32>(0.5)) * boxW;
}

// 4-layer volumetric canopy transmittance lookup (matches `terrainCanopyShadow.wgsl`).
fn adSampleCanopyShadow(eastM: f32, northM: f32, heightAboveGroundM: f32) -> f32 {
  if (se.shadowOriginSpan.z <= 1.0) { return 1.0; }
  let sunSlope = vec2<f32>(u.sunDir.x, -u.sunDir.z) * se.shadowOriginSpan.w;
  let shearedEN = vec2<f32>(eastM, northM) - sunSlope * clamp(heightAboveGroundM, 0.0, 26.0);
  let suv = (shearedEN - se.shadowOriginSpan.xy) / max(se.shadowOriginSpan.z, 1.0) + vec2<f32>(0.5);
  let inEdge = smoothstep(0.01, 0.07, suv.x) * smoothstep(0.01, 0.07, suv.y)
             * (1.0 - smoothstep(0.93, 0.99, suv.x)) * (1.0 - smoothstep(0.93, 0.99, suv.y));
  let sh = textureSampleLevel(canopyShadowTex, canopyShadowSampler, clamp(suv, vec2<f32>(0.01), vec2<f32>(0.99)), 0.0);
  let h = max(0.0, heightAboveGroundM);
  var bandVal: f32 = 1.0;
  if (h < 3.0) {
    bandVal = mix(sh.r, sh.g, h / 3.0);
  } else if (h < 8.0) {
    bandVal = mix(sh.g, sh.b, (h - 3.0) / 5.0);
  } else if (h < 15.0) {
    bandVal = mix(sh.b, sh.a, (h - 8.0) / 7.0);
  } else {
    bandVal = mix(sh.a, 1.0, clamp((h - 15.0) / 7.0, 0.0, 1.0));
  }
  return mix(1.0, bandVal, inEdge);
}

struct AdGroundSample { valid: bool, heightM: f32, moist: f32, normalV: vec3<f32>, slope: f32 };

fn adSampleGround(eastM: f32, northM: f32) -> AdGroundSample {
  let maxRings = select(4u, min(4u, se.treeCfg.w), se.treeCfg.w > 0u);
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
    smoothstep(-0.08, 0.14, altRel) * (1.0 - smoothstep(0.55, 1.06, altRel)),
    smoothstep(-0.22, 0.25, altRel) * (1.0 - smoothstep(0.55, 1.15, altRel)),
    isCirrus
  );
  if (vEnv <= 0.005) { return 0.0; }
  let macroFreq = select(0.00016, 0.00010, isCirrus);
  let macroN = fbm3D(vec3<f32>(sp.x * macroFreq, sp.y * 0.00008, -sp.z * macroFreq), seed + 911u, 3);
  let billowN = fbm3D(vec3<f32>(sp.x * 0.00048, sp.y * 0.00032, -sp.z * 0.00048), seed + 2311u, 2);
  let combined = macroN - (1.0 - billowN) * select(0.18, 0.10, isCirrus);
  return smoothstep(thresh - 0.07, thresh + 0.22, combined) * vEnv;
}

// ── Entrypoint 1: Dramatic `#storm-meadow/dust.js` Sweeping Ground Dust Streamers & Sunlit Flecks ──
@compute @workgroup_size(64, 1, 1)
fn cs_emit_atmo_dust_splats(@builtin(global_invocation_id) gid: vec3<u32>) {
  let maxDust = se.extraCounts.x;
  let pressureBar = max(0.0, u.cameraMeta.z);
  let isMolten = se.camMeta.z > 0.5;
  if (gid.x >= maxDust || maxDust == 0u || se.camMeta.w > 0.5 || (pressureBar < 0.002 && !isMolten) || atomicLoad(&emittedCount) >= se.counts.x) { return; }

  let idx = gid.x;
  let lane = idx % 8u;
  let isStreamer = lane < 5u;
  // ~1,920 layered sweeping wind ribbons (`idx < 3072u`) driven by coupled `wfEvalStormWind2D`
  if (isStreamer && idx >= 3072u) { return; }
  let seed = u.planet.planetSeed;
  let h = adHash3(idx * 1664525u + seed * 1013904223u + 733u);
  let h2 = adHash3(idx * 2246822519u + seed * 3266489917u + 2917u);

  let camEN = vec2<f32>(-u.tileRelCam.x, u.tileRelCam.z);
  let camFwdRaw = unpack2x16float(se.extraCounts.w);
  let fwdLen = length(camFwdRaw);
  let camFwdEN = select(vec2<f32>(0.0, 1.0), camFwdRaw / max(fwdLen, 1e-4), fwdLen > 0.1);
  let timeSec = se.env.y;
  let windStr = clamp(se.windMeta.x, 0.0, 1.8);
  let windDir = wfWindDir(seed);
  let windPerp = vec2<f32>(-windDir.y, windDir.x);

  let L = normalize(u.sunDir.xyz);
  let dayFactor = smoothstep(-0.14, 0.28, L.y);
  let twilight = smoothstep(-0.18, 0.04, L.y) * (1.0 - smoothstep(0.04, 0.32, L.y));
  let atmo = clamp(u.cameraMeta.y, 0.0, 1.0);
  let starTint = mix(vec3<f32>(1.0), u.starColor.rgb, 0.36);
  let skyTint = mix(vec3<f32>(0.04, 0.06, 0.11), mix(u.skyHorizon.rgb, se.cloudColor.rgb, 0.42), dayFactor);
  let sizeMul = clamp(se.env.z, 0.6, 1.6);

  if (isStreamer) {
    // Two distance bands: dense low-skimming near ribbons (5..58 m) + ridge-lifting mid storm dust veils (30..180 m)
    let isNearRibbon = lane < 3u;
    let spanM = select(165.0, 56.0, isNearRibbon);
    let anchorEN = camEN + camFwdEN * select(52.0, 18.0, isNearRibbon);
    let speedMps = select(6.2 + windStr * 9.6, 4.4 + windStr * 7.8, isNearRibbon) * (0.76 + h2.x * 0.48);
    let baseEN = adWrapEN((h.xy - vec2<f32>(0.5)) * spanM * 2.0 + windDir * (timeSec * speedMps), anchorEN, spanM);
    let advW = wfEvalStormWind2D(baseEN, camEN, windDir, timeSec, windStr, se.gustTimes, seed);
    let swirlCross = sin(timeSec * (0.85 + h2.y * 0.70) + h.z * 6.28318 + advW.z * 1.4) * select(5.2, 2.2, isNearRibbon);
    let posEN = adWrapEN(baseEN + advW.xy * select(3.6, 1.45, isNearRibbon) + windPerp * swirlCross, anchorEN, spanM);
    let horizDist = length(posEN - camEN);
    let minD = select(30.0, 5.0, isNearRibbon);
    let maxD = select(180.0, 58.0, isNearRibbon);
    if (horizDist < minD || horizDist > maxD) { return; }

    let gs = adSampleGround(posEN.x, posEN.y);
    if (!gs.valid) { return; }

    // Exact coupled storm wind field directly over rolling grass waves
    let stormW = wfEvalStormWind2D(posEN, camEN, windDir, timeSec, windStr, se.gustTimes, seed);
    let gustEnv = stormW.z;
    let gustPulse = smoothstep(0.18, 1.45, gustEnv);
    let flowMag = length(stormW.xy);
    let flowDirEN = select(windDir, stormW.xy / flowMag, flowMag > 0.05);
    let slopeDot = dot(vec2<f32>(gs.normalV.x, -gs.normalV.z), -flowDirEN);
    let windwardLift = max(0.0, slopeDot);
    let crestFactor = clamp(0.36 + gs.slope * 1.45 + windwardLift * 0.90 + gustEnv * 0.28, 0.0, 1.0);

    // Near ribbons skim low over grass (0.18..1.6 m); mid veils surge & lift off ridges (0.8..5.5 m)
    let liftH = select(
      clamp(0.80 + h.z * 2.20 + windwardLift * 1.65 + gs.slope * 0.85 + gustEnv * 0.72, 0.80, 5.50),
      clamp(0.18 + h.z * 0.78 + windwardLift * 0.34 + gustEnv * 0.26, 0.18, 1.60),
      isNearRibbon
    );
    let anchorPos = vec3<f32>(posEN.x, gs.heightM + liftH, -posEN.y);
    let sight = anchorPos + u.tileRelCam.xyz;
    let camDist = length(sight);
    if (camDist < minD || camDist > maxD + 22.0) { return; }
    let clip = u.viewProj * vec4<f32>(sight, 1.0);
    if (clip.w <= 0.4) { return; }
    let ndc = clip.xy / clip.w;
    if (abs(ndc.x) > 1.38 || abs(ndc.y) > 1.38) { return; }

    // Wispy silky veil opacity (~1,920 ribbons): near `0.005..0.016`, mid `0.004..0.012` (zero white fog wall)
    let edgeFade = smoothstep(minD, minD + select(22.0, 6.5, isNearRibbon), horizDist)
                 * (1.0 - smoothstep(maxD * 0.68, maxD, horizDist));
    let waterMask = select(1.0, smoothstep(-1.5, 0.8, gs.heightM) * 0.75 + 0.25, se.camMeta.y > 0.5 && u.planet.seaLevel > 0.001);
    let atmoWeight = clamp(atmo * (0.46 + 0.54 * max(gs.moist, se.env.x)), 0.24, 1.0);
    let surgeW = clamp(crestFactor * atmoWeight * (0.46 + 0.54 * h2.x) * (0.58 + 0.52 * gustPulse) + gustPulse * 0.24, 0.0, 1.0);
    let baseAlpha = select(mix(0.004, 0.012, surgeW), mix(0.005, 0.016, surgeW), isNearRibbon);
    let alpha = clamp(baseAlpha * edgeFade * waterMask, 0.0, select(0.014, 0.018, isNearRibbon));
    if (alpha < 0.002) { return; }

    let slot = atomicAdd(&emittedCount, 1u);
    if (slot >= se.counts.x) { return; }

    // Align ribbon smoothly along local curved storm airflow & terrain slope
    let pitchSlope = clamp(-slopeDot * 0.28 + windwardLift * 0.18 + gustPulse * 0.06, -0.30, 0.40);
    let wAxis3 = normalize(vec3<f32>(flowDirEN.x, pitchSlope, -flowDirEN.y));
    let wSide3 = normalize(cross(wAxis3, vec3<f32>(0.0, 1.0, 0.0)));
    let wUp3 = normalize(cross(wSide3, wAxis3));
    let q = adQuatFromBasis(wAxis3, wUp3, wSide3);

    let aspect = mix(3.4, 5.8, h2.y) * (0.92 + gustPulse * 0.32);
    let widM = select(mix(2.0, 4.2, h2.z), mix(0.68, 1.48, h2.z), isNearRibbon) * sizeMul;
    let lenM = widM * aspect * (1.0 + windStr * 0.18 + gustEnv * 0.16);
    let thickM = widM * mix(0.20, 0.34, h.z);

    // Real canopy tree-shade darkening + vivid linear HDR golden backlit scatter
    let canopySh = adSampleCanopyShadow(posEN.x, posEN.y, liftH);
    let cosSun = max(0.0, dot(normalize(sight), L));
    let cs2 = cosSun * cosSun; let cs4 = cs2 * cs2; let cs7 = cs4 * cs2 * cosSun;
    let cs22 = select(0.0, pow(cosSun, 2.2), cosSun > 1e-4);
    let fwdGold = (cs7 * 2.10 + cs22 * 0.56) * (0.88 + 0.36 * gustPulse);
    let dustTint = mix(u.landLow.rgb * 1.18 + vec3<f32>(0.24, 0.19, 0.10), se.cloudColor.rgb, 0.38 + gs.moist * 0.34);
    let shadeAmb = skyTint * (0.32 + 0.30 * canopySh);
    let litBase = mix(shadeAmb, dustTint * starTint * (0.80 + 0.36 * dayFactor), canopySh * (0.38 + 0.62 * dayFactor));
    let goldRimCol = mix(vec3<f32>(1.65, 1.24, 0.64), vec3<f32>(2.15, 1.02, 0.38), twilight * 0.85) * starTint;
    var mistCol = litBase + goldRimCol * fwdGold * canopySh * (dayFactor + twilight * 1.20);
    if (isMolten) {
      mistCol = mix(mistCol, vec3<f32>(2.45, 0.72, 0.22) * (0.65 + 0.60 * h2.x), 0.76);
    }

    adWriteSplat(slot, anchorPos, 0.0, vec3<f32>(lenM, thickM, widM), alpha, q, mistCol, 0.0);
    return;
  }

  // Subtle low-skimming sunlit seed / pollen flecks (strictly bobY <= 1.6 m, zero sky snow dots)
  if (lane > 6u) { return; }
  let moteSpan = 26.0;
  let swirlPh = timeSec * (1.25 + h2.x * 1.45) + h.z * 6.28318;
  let driftEN = windDir * (timeSec * (1.8 + windStr * 4.6) * (0.75 + h2.y * 0.5)) + windPerp * (sin(swirlPh) * 1.6);
  let posEN = adWrapEN((h.xy - vec2<f32>(0.5)) * moteSpan * 2.0 + driftEN, camEN, moteSpan);
  let horizDist = length(posEN - camEN);
  if (horizDist < 1.8 || horizDist > moteSpan * 0.94) { return; }
  let gs = adSampleGround(posEN.x, posEN.y);
  if (!gs.valid) { return; }

  let moteW = wfEvalStormWind2D(posEN, camEN, windDir, timeSec, windStr, se.gustTimes, seed);
  let gustB = moteW.z;
  let bobY = clamp(0.14 + h.z * 1.12 + sin(swirlPh * 1.35 + h2.z * 6.28) * 0.14 + gustB * 0.18, 0.12, 1.60);
  let anchorPos = vec3<f32>(posEN.x, gs.heightM + bobY, -posEN.y);
  let sight = anchorPos + u.tileRelCam.xyz;
  let camDist = length(sight);
  if (camDist < 1.8 || camDist > 24.0) { return; }
  let clip = u.viewProj * vec4<f32>(sight, 1.0);
  if (clip.w <= 0.1) { return; }
  let ndc = clip.xy / clip.w;
  if (abs(ndc.x) > 1.16 || abs(ndc.y) > 1.16) { return; }

  let viewDir = normalize(sight);
  let skyFade = 1.0 - smoothstep(0.05, 0.22, viewDir.y);
  if (skyFade <= 0.01) { return; }
  let slot = atomicAdd(&emittedCount, 1u);
  if (slot >= se.counts.x) { return; }

  let aaFloor = camDist * max(max(se.windMeta.y, 0.0007) * 0.42, 0.00032);
  let velEN = moteW.xy + windDir * 0.35 + windPerp * cos(swirlPh) * 0.35;
  let vel3 = normalize(vec3<f32>(velEN.x, cos(swirlPh * 1.35) * 0.20 + gustB * 0.16, -velEN.y));
  let side3 = normalize(cross(vel3, vec3<f32>(0.0, 1.0, 0.0)));
  let q = adQuatFromBasis(vel3, normalize(cross(side3, vel3)), side3);
  let moteLen = max((0.014 + (windStr + gustB * 0.75) * 0.016) * sizeMul, aaFloor * 1.10);
  let moteRad = max((0.005 + h2.z * 0.005) * sizeMul, aaFloor * 0.60);

  let canopySh = adSampleCanopyShadow(posEN.x, posEN.y, bobY);
  let sparkle = 0.50 + 0.50 * sin(timeSec * (4.2 + h2.x * 5.5) + h.x * 62.83);
  let mvL = max(0.0, dot(viewDir, L)); let mv2 = mvL * mvL; let mv6 = mv2 * mv2 * mv2;
  let fwdSpark = mv6 * 1.85 * (dayFactor + twilight * 0.9) * canopySh;
  let rangeFade = smoothstep(1.8, 3.8, camDist) * (1.0 - smoothstep(15.0, 24.0, camDist)) * skyFade;
  let alpha = clamp(mix(0.10, 0.28, sparkle * (0.36 + 0.64 * min(1.0, fwdSpark))) * rangeFade, 0.0, 0.28);

  var baseCol = mix(vec3<f32>(1.18, 1.02, 0.66), u.flora.rgb * vec3<f32>(1.30, 1.35, 0.80), 0.34);
  if (se.camMeta.x < 0.5) { baseCol = mix(u.landLow.rgb * 1.25, se.cloudColor.rgb, 0.45); }
  if (isMolten) { baseCol = vec3<f32>(3.2, 0.78, 0.16); }
  let lit = select(
    baseCol * (0.24 + (0.78 * dayFactor + fwdSpark) * canopySh) * starTint,
    baseCol * (0.95 + sparkle * 1.35),
    isMolten
  );
  adWriteSplat(slot, anchorPos, 0.0, vec3<f32>(moteLen, moteRad, moteRad), alpha, q, lit, 0.0);
}

// ── Entrypoint 2: Ultra-Soft Wispy Cloud-Edge Tendrils (`flagsF = 1.0`) ──────
// Blends seamlessly onto `terrainSkyDome.wgsl`'s continuous 20-step raymarched cloud deck
// with wide wind-sheared low-opacity fringes (`alpha 0.025..0.075`) and zero discrete cotton balls.
@compute @workgroup_size(64, 1, 1)
fn cs_emit_sky_cloud_splats(@builtin(global_invocation_id) gid: vec3<u32>) {
  let maxClouds = select(u32(se.windMeta.z), se.extraCounts.y, se.extraCounts.y > 0u);
  let cov = se.env.x;
  if (gid.x >= maxClouds || maxClouds == 0u || se.windMeta.w < 0.5 || cov <= 0.02 || se.camMeta.w > 0.5 || atomicLoad(&emittedCount) >= se.counts.x) { return; }

  let idx = gid.x;
  let bankSize: u32 = 32u;
  let bankId = idx / bankSize;
  let subId = idx % bankSize;
  let isCirrus = (bankId % 4u) == 0u;
  let seed = u.planet.planetSeed;
  let hb = adHash3(bankId * 2246822519u + seed * 3266489917u + 131u);
  let hp = adHash3(idx * 1664525u + bankId * 1013904223u + 577u);
  let hp2 = adHash3(idx * 374761393u + seed * 668265263u + 1993u);

  let camBaseAltM = max(0.0, u.cameraMeta.x) + max(0.0, -u.tileRelCam.y);
  let spanM = select(15000.0, 22000.0, isCirrus);
  let windDir = wfWindDir(seed);
  let windPerp = vec2<f32>(-windDir.y, windDir.x);
  let windSpeed = (1.0 + clamp(se.windMeta.x, 0.0, 1.8) * 0.85) * select(12.0, 28.0, isCirrus);
  let camEN = vec2<f32>(-u.tileRelCam.x, u.tileRelCam.z);
  let bankEN = adWrapEN((vec2<f32>(hb.x, hb.z) - vec2<f32>(0.5)) * spanM * 2.0 + windDir * (se.env.y * windSpeed), camEN, spanM);

  // Aligned to `terrainSkyDome.wgsl`: 2.0–4.4 km cumulus fringes + 7.2 km streaky cirrus wisps
  let bankBaseAlt = camBaseAltM + select(2050.0 + hb.y * 450.0, 6800.0 + hb.y * 850.0, isCirrus);
  let macroFreq = select(0.00016, 0.00010, isCirrus);
  let macroDens = fbm3D(vec3<f32>(bankEN.x * macroFreq, bankBaseAlt * 0.00008, bankEN.y * macroFreq), seed + 911u, 3);
  let thresh = mix(0.66, 0.22, cov);
  let bankMask = smoothstep(thresh - 0.07, thresh + 0.22, macroDens);
  if (bankMask <= 0.04) { return; }

  let bankScale = (0.85 + hb.x * 0.55) * (0.78 + bankMask * 0.50);
  let towerHeight = select((1350.0 + bankMask * 750.0) * (0.85 + hb.z * 0.30), 260.0, isCirrus);
  let sizeMul = clamp(se.env.z, 0.6, 1.6);

  var offEN = vec2<f32>(0.0);
  var liftY: f32 = 0.0;
  var heightFrac: f32 = 0.5;
  var scaleV = vec3<f32>(420.0, 95.0, 175.0);
  var fringeAlpha: f32 = 0.045;

  if (isCirrus) {
    // Wide wind-sheared high cirrus ribbons at ~7.2 km
    let ribbonId = f32(subId % 4u) - 1.5;
    let alongT = f32(subId / 4u) / 7.0 - 0.5;
    let streakLen = (3200.0 + hb.z * 2100.0) * bankScale;
    let waveCross = sin(alongT * 4.8 + hb.x * 6.283 + ribbonId * 0.85) * 420.0 + ribbonId * 340.0;
    offEN = windDir * (alongT * streakLen + (hp.x - 0.5) * 320.0) + windPerp * (waveCross + (hp.y - 0.5) * 240.0);
    liftY = (hp.z - 0.35) * 210.0 + alongT * 120.0;
    heightFrac = clamp(0.68 + hp.z * 0.32, 0.5, 1.0);
    let endTaper = 1.0 - smoothstep(0.28, 0.52, abs(alongT));
    let wRad = (280.0 + bankMask * 240.0) * (0.72 + 0.28 * endTaper) * sizeMul;
    scaleV = wRad * vec3<f32>(3.8 + hp.x * 1.4, 0.14 + hp.z * 0.06, 0.82 + hp.y * 0.32);
    fringeAlpha = mix(0.025, 0.058, endTaper * (0.55 + 0.45 * hp2.x));
  } else {
    // Broad wind-sheared wispy cloud-edge fringes hugging cumulus tops & flanks (zero cotton balls!)
    let goldenAng = f32(subId) * 2.3999632 + hp.x * 0.55;
    let gDir = vec2<f32>(cos(goldenAng), sin(goldenAng));
    let isUpperVeil = subId >= 18u;
    let ringRad = select(360.0 + sqrt(hp.y) * 680.0, 180.0 + sqrt(hp.y) * 520.0, isUpperVeil) * bankScale;
    offEN = gDir * ringRad + windDir * ((hp2.y - 0.30) * 460.0 * bankScale);
    liftY = select(hp.z * towerHeight * 0.52, towerHeight * (0.48 + hp.z * 0.52), isUpperVeil);
    heightFrac = clamp(liftY / max(320.0, towerHeight), 0.05, 1.0);
    let wRad = (230.0 + bankMask * 220.0) * (0.78 + hp2.x * 0.48) * sizeMul;
    let stretch = mix(2.4, 4.2, hp.x);
    scaleV = wRad * vec3<f32>(stretch, 0.28 + hp.z * 0.18, 0.88 + hp.y * 0.36);
    fringeAlpha = mix(0.028, 0.075, bankMask * (0.48 + 0.52 * hp2.z));
  }

  let posEN = bankEN + offEN;
  let anchorPos = vec3<f32>(posEN.x, bankBaseAlt + liftY, -posEN.y);
  let sight = anchorPos + u.tileRelCam.xyz;
  let clip = u.viewProj * vec4<f32>(sight, 1.0);
  if (clip.w <= 1.0) { return; }
  let ndc = clip.xy / clip.w;
  if (abs(ndc.x) > 1.50 || abs(ndc.y) > 1.50) { return; }

  let distHoriz = length(posEN - camEN);
  let alpha = clamp(bankMask * (1.0 - smoothstep(spanM * 0.62, spanM * 0.96, distHoriz)) * fringeAlpha, 0.0, 0.075);
  if (alpha < 0.006) { return; }
  let slot = atomicAdd(&emittedCount, 1u);
  if (slot >= se.counts.x) { return; }

  let shearAng = atan2(windDir.y, windDir.x) + select((hp.x - 0.5) * 0.72, (hp.x - 0.5) * 0.22, isCirrus);
  let axisX = vec3<f32>(cos(shearAng), 0.0, -sin(shearAng));
  let q = adQuatFromBasis(axisX, vec3<f32>(0.0, 1.0, 0.0), normalize(cross(axisX, vec3<f32>(0.0, 1.0, 0.0))));

  // 5-step sun-marching optical depth (`tau`) matching `terrainSkyDome.wgsl`
  let L = normalize(u.sunDir.xyz);
  let rayDir = normalize(sight);
  let baseStep = select(125.0, 220.0, isCirrus);
  var stepMults = array<f32, 5>(0.6, 1.35, 2.4, 3.8, 5.6);
  var stepWeights = array<f32, 5>(0.90, 0.85, 0.76, 0.66, 0.54);
  var tau: f32 = select((1.0 - heightFrac) * (0.55 * bankMask + 0.14), 0.08, isCirrus);
  let extMul = select(0.54, 0.20, isCirrus);
  for (var sIdx: u32 = 0u; sIdx < 5u; sIdx = sIdx + 1u) {
    let sp = anchorPos + L * (stepMults[sIdx] * baseStep);
    tau = tau + adCloudDensitySample(sp, bankBaseAlt, towerHeight, thresh, seed, isCirrus) * stepWeights[sIdx] * extMul;
  }

  let directTrans = exp(-tau * 1.45);
  let multiScatter = exp(-tau * 0.38) * 0.45;
  let powder = 1.0 - exp(-tau * 2.40) * 0.44;
  let dayFactor = smoothstep(-0.14, 0.28, L.y);
  let termBand = smoothstep(-0.18, 0.04, L.y) * (1.0 - smoothstep(0.04, 0.34, L.y));
  let starTint = mix(vec3<f32>(1.0), u.starColor.rgb, 0.36);
  let heightLift = mix(0.42, 1.26, smoothstep(0.0, 0.88, heightFrac));

  // True linear HDR cloud-fringe radiance (no SDR crush; ACES tone maps in `terrainHdrPost.wgsl`)
  let coolAmbient = mix(vec3<f32>(0.032, 0.048, 0.090), mix(u.skyHorizon.rgb, vec3<f32>(0.28, 0.38, 0.54), 0.48) * 0.46, dayFactor);
  let sunCol = se.cloudColor.rgb * starTint * 1.58;
  let scatterW = clamp((directTrans * 0.80 + multiScatter) * powder * heightLift, 0.0, 1.45);
  var lit = mix(coolAmbient, sunCol, smoothstep(0.12, 0.96, scatterW));

  let sunsetCol = mix(vec3<f32>(1.35, 0.34, 0.24), vec3<f32>(2.05, 0.92, 0.36), smoothstep(0.12, 0.85, heightFrac + directTrans * 0.4));
  lit = mix(lit, sunsetCol * starTint, termBand * (0.50 + 0.34 * directTrans));

  // Dual-lobe Henyey-Greenstein HDR silver-lining rim (`1.5..3.6`) + Mie halo
  let cosTheta = max(0.0, dot(rayDir, L));
  let edgeTrans = 0.44 + 0.96 * exp(-tau * 0.62);
  let silverRim = pow(cosTheta, 15.0) * edgeTrans * (dayFactor + termBand * 1.25);
  let mieHalo = pow(cosTheta, 3.0) * (0.34 * directTrans + 0.16 * multiScatter) * (dayFactor + termBand * 0.80);
  let rimTint = mix(sunCol, vec3<f32>(2.15, 0.98, 0.42) * starTint, termBand * 0.78);
  lit = mix(vec3<f32>(0.018, 0.028, 0.056), lit, dayFactor) + rimTint * (silverRim * 1.45 + mieHalo);

  // Smooth horizon aerial perspective blend
  let horizHaze = smoothstep(spanM * 0.46, spanM * 0.96, distHoriz) * 0.56;
  let skyHoriz = mix(vec3<f32>(0.016, 0.026, 0.054), u.skyHorizon.rgb, dayFactor);
  lit = mix(lit, skyHoriz, horizHaze);

  adWriteSplat(slot, anchorPos, 0.0, scaleV, alpha, q, lit, 1.0);
}
