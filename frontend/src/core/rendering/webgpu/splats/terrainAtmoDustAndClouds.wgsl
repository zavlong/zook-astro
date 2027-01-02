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
  auroraLight: vec4<f32>, auroraDir: vec4<f32>,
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

// ── Entrypoint 1: Faithful `#storm-meadow` (`motes.js` + `dust.js`) Sweeping Dust Plumes & Paired Seeds ──
@compute @workgroup_size(64, 1, 1)
fn cs_emit_atmo_dust_splats(@builtin(global_invocation_id) gid: vec3<u32>) {
  let maxDust = se.extraCounts.x;
  let pressureBar = max(0.0, u.cameraMeta.z);
  let isMolten = se.camMeta.z > 0.5;
  if (gid.x >= maxDust || maxDust == 0u || se.camMeta.w > 0.5 || (pressureBar < 0.002 && !isMolten) || atomicLoad(&emittedCount) >= se.counts.x) { return; }

  let idx = gid.x;
  let seed = u.planet.planetSeed;
  let r = adHash3(idx * 1664525u + seed * 1013904223u + 733u);
  let hPos = adHash3(idx * 2246822519u + seed * 3266489917u + 2917u);

  let camEN = vec2<f32>(-u.tileRelCam.x, u.tileRelCam.z);
  let camFwdRaw = unpack2x16float(se.extraCounts.w);
  let fwdLen = length(camFwdRaw);
  let camFwdEN = select(vec2<f32>(0.0, 1.0), camFwdRaw / max(fwdLen, 1e-4), fwdLen > 0.1);
  let timeSec = se.env.y;
  let windStr = clamp(se.windMeta.x, 0.0, 1.8);
  let windDir = wfResolveWindDir(vec2<f32>(u.ice.w, u.atmo.w), seed);
  let windPerp = vec2<f32>(-windDir.y, windDir.x);

  // Importance-sampled near-to-mid forward patch (`4..88 m`, concentrated near camera like `scatter.js`)
  let spanM = select(86.0, 44.0, (idx & 1u) == 0u);
  let anchorEN = camEN + camFwdEN * (spanM * 0.48);
  let startEN = adWrapEN((hPos.xy - vec2<f32>(0.5)) * spanM * 2.0, anchorEN, spanM);

  // Exact `motes.js` + `dust.js` shared advection for wisp + paired tumbling seed
  let speedNorm = pow(max(windStr, 0.0), 0.65);
  let speedBase = 0.65 + speedNorm * 7.2;
  let drift = speedBase * 0.78;
  let life = r.g * 1.4 + 2.7;
  let age = fract(timeSec / life + r.r);
  let elapsed = age * life;
  let originEN = startEN - windDir * (life * drift * 0.5);
  let launch = smGust(originEN, timeSec - elapsed, windDir, windPerp, speedBase);
  let phase = age * (2.6 + speedNorm * 4.5) + r.b * 37.0;
  let sway = sin(phase) * age * 0.37;
  let speed = (launch * 0.5 + r.b * 0.14 + 0.7) * drift;
  var xz = originEN + windDir * (elapsed * speed) + windPerp * sway;

  var wakeBrush = vec2<f32>(0.0);
  for (var wi: u32 = 0u; wi < 3u; wi = wi + 1u) {
    let wk = select(select(se.wake0, se.wake1, wi == 1u), se.wake2, wi == 2u);
    if (wk.w > 0.01) {
      let dEN = xz - vec2<f32>(wk.x, -wk.z);
      let rW = length(dEN);
      if (rW > 0.02 && rW < 3.6) { wakeBrush = wakeBrush + (dEN / rW) * (pow(max(1e-4, 1.0 - rW / 3.6), 1.8) * wk.w * 0.42); }
    }
  }
  let liftSeed = min(1.0, length(wakeBrush));
  xz = xz + wakeBrush * 0.24;

  let horizDist = length(xz - camEN);
  if (horizDist < 2.6 || horizDist > 92.0) { return; }
  let gs = adSampleGround(xz.x, xz.y);
  if (!gs.valid) { return; }
  let seaGate = select(1.0, smoothstep(-1.5, 0.2, gs.heightM), se.camMeta.y > 0.5 && u.planet.seaLevel > 0.001);
  if (seaGate <= 0.01) { return; }

  let fl = smFlow(xz, timeSec, windStr, se.gustTimes, windDir, windPerp, speedBase);
  let plume = smField(vec2<f32>(fl.along * smCellsPer(6.0), fl.across * smCellsPer(2.6)));
  let streak = smField(vec2<f32>(fl.along * smCellsPer(4.8), (fl.across + plume.b) * smCellsPer(0.72)));

  let upwindEN = xz - windDir * (age * 2.7 + 0.75);
  let gsUp = adSampleGround(upwindEN.x, upwindEN.y);
  let lee = select(0.0, clamp(gsUp.heightM - gs.heightM, 0.0, 1.8) * 0.69, gsUp.valid);
  let gsAhead = adSampleGround(xz.x + windDir.x * 0.85, xz.y + windDir.y * 0.85);
  let gsBehind = adSampleGround(xz.x - windDir.x * 0.85, xz.y - windDir.y * 0.85);
  let slopeAng = clamp((select(gs.heightM, gsAhead.heightM, gsAhead.valid) - select(gs.heightM, gsBehind.heightM, gsBehind.valid)) * 0.29, -0.46, 0.46);

  let L = normalize(u.sunDir.xyz);
  let dayFactor = smoothstep(-0.14, 0.28, L.y);
  let starTint = mix(vec3<f32>(1.0), u.starColor.rgb, 0.36);
  let sizeMul = clamp(se.env.z, 0.6, 1.6) * (0.6 + 0.8 * hPos.z);

  let wispLoft = (r.b * 0.68 + 0.08) * (plume.a * 0.5 + 0.75);
  let wispRise = sin(age * 3.14159265) * (plume.r * 0.7 + streak.b * 0.48 + 0.39) * ((fl.wind + 1.0) * 0.68);
  let wispY = gs.heightM + 0.19 + wispLoft * (lee + wispRise) + sin(phase) * 0.06;
  let wispPos = vec3<f32>(xz.x, wispY, -xz.y);
  let wispSight = wispPos + u.tileRelCam.xyz;
  let wispDist = length(wispSight);
  let clip = u.viewProj * vec4<f32>(wispSight, 1.0);
  if (clip.w <= 0.4 || abs(clip.x) > 1.35 * clip.w || abs(clip.y) > 1.35 * clip.w) { return; }

  let viewDir = wispSight / max(wispDist, 1e-4);
  let back = pow(max(0.0, dot(viewDir, L)), 5.0);
  let veil = smoothstep(0.2, 0.78, plume.g) * 0.48 + smoothstep(0.2, 0.8, streak.a) * 0.38 + 0.14;
  let fade = smoothstep(0.0, 0.18, age) * (1.0 - smoothstep(0.58, 1.0, age));
  let closeW = smoothstep(3.0, 7.0, wispDist);
  let cShad = adSampleCanopyShadow(xz.x, xz.y, max(0.0, wispY - gs.heightM));
  let sunlit = smCloudBreaks(xz, timeSec, windDir, se.env.x, windStr) * dayFactor * cShad;
  let lifted = fl.blow / (fl.wind + 1.0);
  let remaining = lifted * (plume.b * 0.66 + 0.5);
  let exposed = (0.55 + 0.45 * cShad);
  let ridgeBoost = smoothstep(0.18, 0.42, gs.slope) * 0.82 + 0.54;
  let dustScale = mix(0.62, 1.0, clamp(se.camMeta.x + (1.0 - gs.moist) * 0.55, 0.0, 1.0)) * smoothstep(0.03, 0.20, windStr);
  let wispAlpha = clamp(mix(lifted, remaining, age * 0.4 + 0.28) * veil * exposed * ridgeBoost * (back * 0.072 + 0.068) * fade * closeW * (sunlit * 0.55 + 0.45) * seaGate * dustScale, 0.0, 0.135);

  let isPairedSeed = (idx % 50u) == 0u;
  let reserveN = select(1u, 2u, isPairedSeed && wispDist < 36.0);
  let baseSlot = atomicAdd(&emittedCount, reserveN);
  if (baseSlot >= se.counts.x) { return; }

  let wDir3 = normalize(vec3<f32>(windDir.x, sin(slopeAng), -windDir.y));
  let wSide3 = normalize(cross(wDir3, vec3<f32>(0.0, 1.0, 0.0)));
  let wUp3 = normalize(cross(wSide3, wDir3));
  let wispQ = adQuatFromBasis(wDir3, wUp3, wSide3);
  let grow = age * 0.52 + 0.8;
  var mistCol = mix(vec3<f32>(0.4275, 0.4575, 0.4275), vec3<f32>(0.90125, 0.88, 0.7655), sunlit) * starTint * mix(0.08, 1.0, dayFactor) + u.auroraLight.rgb * (1.15 * cShad);
  if (se.camMeta.x < 0.5) { mistCol = mix(u.landLow.rgb * 0.65, u.landLow.rgb * 1.15, sunlit) * starTint * mix(0.08, 1.0, dayFactor) + u.auroraLight.rgb * (1.15 * cShad); }
  if (isMolten) { mistCol = mix(mistCol, vec3<f32>(2.35, 0.72, 0.20), 0.72); }
  if (wispAlpha >= 0.002) {
    adWriteSplat(baseSlot, wispPos, 0.0, vec3<f32>(0.34, 0.08, 0.078) * sizeMul * grow, wispAlpha, wispQ, mistCol, 0.0);
  }

  if (reserveN == 2u && baseSlot + 1u < se.counts.x) {
    let seedLoft = r.b * r.b + 0.34;
    let seedRise = sin(age * 3.14159265) * (plume.r * 0.7 + streak.b * 0.48 + 0.95) * ((fl.wind + 1.0) * 0.68);
    let seedY = gs.heightM + 0.19 + seedLoft * (lee + seedRise) + liftSeed * 0.62 + sin(phase) * 0.06;
    let seedPos = vec3<f32>(xz.x, seedY, -xz.y);
    let tumble = sin(phase * 1.4) * 1.25;
    let sDir3 = normalize(vec3<f32>(windDir.x * cos(tumble), sin(tumble), -windDir.y * cos(tumble)));
    let sSide3 = normalize(cross(sDir3, vec3<f32>(0.0, 1.0, 0.0)));
    let sQ = adQuatFromBasis(sDir3, normalize(cross(sSide3, sDir3)), sSide3);
    let fleck = (fl.blow * 0.68 + lifted * 0.54) * (abs(cos(tumble * 2.0)) * 0.88 + 0.12);
    let seedAlpha = clamp(fleck * fade * closeW * (sunlit * 0.55 + 0.45) * seaGate * smoothstep(0.03, 0.20, windStr), 0.0, 0.92);
    var seedCol = mix(vec3<f32>(0.47, 0.50, 0.45), vec3<f32>(0.95, 0.92, 0.764), sunlit) * starTint * mix(0.08, 1.0, dayFactor) + u.auroraLight.rgb * (0.95 * cShad);
    if (isMolten) { seedCol = vec3<f32>(3.1, 0.82, 0.18); }
    adWriteSplat(baseSlot + 1u, seedPos, 0.0, vec3<f32>(0.022, 0.007, 0.004) * sizeMul * grow, seedAlpha, sQ, seedCol, 0.0);
  }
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
  let windDir = wfResolveWindDir(vec2<f32>(u.ice.w, u.atmo.w), seed);
  let windPerp = vec2<f32>(-windDir.y, windDir.x);
  let windSpeed = (0.35 + clamp(se.windMeta.x, 0.0, 1.8) * 0.85) * select(12.0, 28.0, isCirrus);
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
