// Zook Astro — Procedural 3DGS Seamless Ground, Bare-World Micro-Pebbles & `#storm-meadow` Grass (WGSL)
//
// Portions adapted from Gaussian-Splat-Lite (`storm-meadow`, `infinite-meadow`, `wind-maple`,
// Apache-2.0): exact flat-top super-Gaussian seamless surfels, forward-frustum rocky micro-splats,
// circular arc-length wind bending, volumetric canopy shadows, and linear HDR radiance.
//
// Concatenated after `samplePlanet.wgsl` + `planetCellNoise.wgsl` + `terrainWindField.wgsl`.
// Uses `terrainEmitBGL` (7 storage buffers @2..8 + `canopyShadowTex` @9 + `canopyShadowSampler` @10).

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
  extraCounts: vec4<u32>, shadowOriginSpan: vec4<f32>,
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
fn tgApplyHdrFog(litIn: vec3<f32>, camDist: f32, dayFactor: f32, atmo: f32) -> vec3<f32> {
  let pressureBar = max(0.0, u.cameraMeta.z);
  let fogDensity = smoothstep(0.005, 0.12, pressureBar) * clamp(atmo * 0.92 + clamp(log2(1.0 + pressureBar) * 0.22, 0.0, 0.55), 0.0, 0.98);
  let expFogT = clamp((1.0 - exp(-camDist * (2.5 / max(u.extra.x, 1200.0)))) * fogDensity, 0.0, 0.96);
  let atmoFogColor = mix(vec3<f32>(0.016, 0.026, 0.058), u.skyHorizon.rgb * 1.12, dayFactor) * (0.30 + 0.70 * dayFactor) + u.auroraLight.rgb * (0.14 * (1.0 - dayFactor));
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

// ── Layer 1: Anti-Moiré Super-Gaussian Ground Surfels (`shapeAmount = 0.46`, rotated organic disks) ──
@compute @workgroup_size(8, 8, 1)
fn cs_emit_terrain_surface_splats(@builtin(global_invocation_id) gid: vec3<u32>) {
  let ringIdx = gid.z;
  let sub = max(1u, se.counts.z);
  let gridPerAxis = 64u * sub;
  if (se.treeCfg.z == 0u || ringIdx >= se.treeCfg.w || ringIdx >= 6u || se.camMeta.w > 0.5 || gid.x >= gridPerAxis || gid.y >= gridPerAxis) { return; }
  let gx = gid.x / sub; let gz = gid.y / sub;
  if (ringIdx >= 1u && gx >= 17u && gx < 47u && gz >= 17u && gz < 47u) { return; }

  let rMeta = ringMeta[ringIdx];
  let cellSize = rMeta.originCellSkirt.z;
  let spacing = cellSize / f32(sub);
  let seed = u.planet.planetSeed;
  let h = tgHash3((gid.x * 73856093u) ^ (gid.y * 19349663u) ^ (ringIdx * 83492791u) ^ seed);
  let uCell = (f32(gid.x) + 0.5 + (h.x - 0.5) * 0.86) / f32(sub);
  let vCell = (f32(gid.y) + 0.5 + (h.y - 0.5) * 0.86) / f32(sub);
  var ringEdgeAlpha = 1.0;
  if (ringIdx == 5u) {
    let radN = length(vec2<f32>(uCell - 32.0, vCell - 32.0)) / 30.0;
    ringEdgeAlpha = 1.0 - smoothstep(0.48, 0.96, radN + (h.z - 0.5) * 0.16);
    if (ringEdgeAlpha < 0.02) { return; }
  }
  let eastM = (uCell - 32.0) * cellSize + rMeta.originCellSkirt.x; let northM = (vCell - 32.0) * cellSize + rMeta.originCellSkirt.y;
  let fx = uCell + 1.0; let fz = vCell + 1.0;
  let i00 = ringIdx * 4489u + clamp(u32(floor(fz)), 0u, 65u) * 67u + clamp(u32(floor(fx)), 0u, 65u);
  let tx = fract(fx); let tz = fract(fz);
  let s4 = mix(mix(bakedSamples[i00], bakedSamples[i00 + 1u], tx), mix(bakedSamples[i00 + 67u], bakedSamples[i00 + 68u], tx), tz);
  let lf = mix(mix(bakedLandforms[i00], bakedLandforms[i00 + 1u], tx), mix(bakedLandforms[i00 + 67u], bakedLandforms[i00 + 68u], tx), tz);
  let n4 = mix(mix(bakedNormals[i00], bakedNormals[i00 + 1u], tx), mix(bakedNormals[i00 + 67u], bakedNormals[i00 + 68u], tx), tz);
  let anchorPos = vec3<f32>(eastM, s4.w, -northM); let sight = anchorPos + u.tileRelCam.xyz; let camDist = length(sight);
  if (camDist > 6.0) {
    let clip = u.viewProj * vec4<f32>(sight, 1.0);
    if (clip.w <= 0.1 || abs(clip.x) > 1.38 * clip.w || abs(clip.y) > 1.38 * clip.w) { return; }
  }

  let elev = clamp(s4.x, 0.0, 1.0); let tempK = s4.y; let moist = clamp(s4.z, 0.0, 1.0);
  let seaLevel = u.planet.seaLevel; let freezingK = u.sunDir.w;
  let hasBio = se.camMeta.x; let isMolten = se.camMeta.z;
  let hasSea = se.camMeta.y > 0.5 && seaLevel > 0.001;
  let hasFreeze = step(1.0, freezingK) * (1.0 - isMolten);
  let altNorm = clamp((elev - seaLevel) / max(0.01, 1.0 - seaLevel), 0.0, 1.0);
  let trueGroundM = s4.w + (eastM * eastM + northM * northM) * (0.5 / max(u.anchorDir.w, 1000.0));
  let submerged = hasSea && trueGroundM < -0.1;
  if (submerged && u.cameraMeta.x >= 0.0) { return; }

  let N = normalize(n4.xyz);
  let cliffMask = smootherstep(0.14, 0.52, clamp(n4.w, 0.0, 1.0));
  let dT = select(tempK - 273.15, tempK - freezingK, hasFreeze > 0.5);
  let heatBioW = 1.0 - smootherstep(52.0, 74.0, dT);
  let landSnow = tgSnowMask(altNorm, tempK, moist, freezingK, hasFreeze);
  let aridMask = 1.0 - smootherstep(0.10, 0.28, moist);
  let grassMask = smootherstep(0.24, 0.36, moist) * (1.0 - smootherstep(0.46, 0.58, moist)) * smootherstep(4.0, 12.0, dT) * (1.0 - smootherstep(0.32, 0.68, altNorm)) * hasBio * heatBioW;
  let forestMask = smootherstep(0.40, 0.54, moist) * (1.0 - smootherstep(0.36, 0.74, altNorm)) * hasBio * heatBioW;
  let beachMask = select(0.0, (1.0 - smootherstep(0.0, 0.06, altNorm)) * (1.0 - landSnow * 0.7), hasSea && isMolten < 0.5);
  let seaIceM = (1.0 - smootherstep(freezingK - 9.5, freezingK - 5.5, tempK)) * hasFreeze;
  let inWetZone = hasSea && isMolten < 0.5 && trueGroundM >= -0.05 && trueGroundM < 0.65;
  let wetShore = select(0.0, (1.0 - smoothstep(0.02, 0.65, trueGroundM)) * (1.0 - seaIceM), inWetZone);

  let forestCol = mix(mix(u.flora.rgb * vec3<f32>(0.62, 0.80, 0.88), u.flora.rgb * vec3<f32>(0.88, 1.06, 0.64), smootherstep(10.0, 18.0, dT)), u.flora.rgb * vec3<f32>(0.76, 1.12, 0.78), smootherstep(22.0, 30.0, dT));
  let grassCol = mix(u.landLow.rgb * vec3<f32>(0.96, 0.94, 0.64), u.flora.rgb * vec3<f32>(1.04, 1.02, 0.62), 0.58);
  let sandCol = mix(u.landLow.rgb * 1.18, vec3<f32>(0.78, 0.72, 0.58), 0.45);

  var col = mix(u.landLow.rgb, u.landLow.rgb * vec3<f32>(1.16, 1.06, 0.86), aridMask * (1.0 - landSnow));
  col = mix(col, mix(u.landLow.rgb, u.landHigh.rgb, 0.45), smootherstep(0.06, 0.42, altNorm));
  col = mix(col, u.landHigh.rgb, smootherstep(0.32, 0.74, altNorm));
  col = mix(col, grassCol, grassMask * (1.0 - landSnow) * (1.0 - cliffMask * 0.8));
  col = mix(col, forestCol, forestMask * (1.0 - landSnow) * (1.0 - cliffMask * 0.85));
  col = mix(col, sandCol, beachMask * 0.72);
  col = mix(col, u.ice.rgb, landSnow * (1.0 - cliffMask * 0.65));
  if (cliffMask > 0.05) {
    let strata = sin(trueGroundM * 0.24 + h.z * 3.0) * 0.5 + 0.5;
    let rock = mix(u.landLow.rgb * 0.62, u.landHigh.rgb * 0.88, strata);
    col = mix(col, mix(rock, mix(vec3<f32>(0.22, 0.56, 0.82), u.ice.rgb, strata), landSnow * 0.9), cliffMask * 0.85);
  }
  if (submerged) { col = mix(sandCol * 0.72, u.oceanDeep.rgb * 0.65, clamp(-trueGroundM / 60.0, 0.0, 1.0)); }

  let lp = u.east.xyz * eastM + u.north.xyz * northM + u.anchorDir.xyz * s4.w;
  if (camDist > 80.0 && forestMask > 0.2 && landSnow < 0.5) {
    let vCan = evalPlanetCellVoronoi3D(splitPlanetCell(u.anchorCell.xyz, u.anchorFrac.xyz, lp, 4u), seed + 22511u);
    col = mix(col, col * mix(vec3<f32>(0.76, 1.08, 0.62), vec3<f32>(1.38, 1.08, 0.46), smoothstep(0.46, 0.92, vCan.y) * 0.72) * mix(0.52, 1.12, smoothstep(0.0, 0.24, vCan.w) * (1.0 - smoothstep(0.18, 0.62, vCan.x) * 0.45)), forestMask * smoothstep(80.0, 440.0, camDist) * 0.76);
  }
  let macroTone = noise3DPlanetCell(splitPlanetCell(u.anchorCell.xyz, u.anchorFrac.xyz, lp, 3u), seed + 6911u) - 0.5;
  let mesoTone = noise3DPlanetCell(splitPlanetCell(u.anchorCell.xyz, u.anchorFrac.xyz, lp, 1u), seed + 7001u) - 0.5;
  let fineGrain = noise3DPlanetCell(splitPlanetCell(u.anchorCell.xyz, u.anchorFrac.xyz, lp, 0u), seed + 7103u) - 0.5;
  let soilTint = mix(vec3<f32>(0.84, 0.88, 0.94), vec3<f32>(1.14, 1.04, 0.90), clamp(0.5 + macroTone * 0.95, 0.0, 1.0));
  col = clamp(col * soilTint * (1.0 + (h.z - 0.5) * 0.06) * (1.0 + mesoTone * 0.18 + fineGrain * 0.14), vec3<f32>(0.02), vec3<f32>(1.0));
  if (wetShore > 0.005) {
    col = col * (1.0 - wetShore * 0.26);
  }
  let L = normalize(u.sunDir.xyz); let V = normalize(-sight);
  let dayFactor = smoothstep(-0.14, 0.28, L.y); let sunVis = smoothstep(-0.06, 0.14, L.y); let atmo = clamp(u.cameraMeta.y, 0.0, 1.0);
  let starTint = mix(vec3<f32>(1.0), u.starColor.rgb, 0.34);
  let skyAmbient = mix(vec3<f32>(0.026, 0.036, 0.058), mix(u.skyHorizon.rgb, u.atmo.rgb, 0.38), dayFactor * atmo);
  let canopyShad = tgSampleCanopyShadow(eastM, northM, 0.0);
  let totalShad = tgCloudShadowFactor(eastM, northM, se.env.y, wfWindDir(seed), se.env.x, camDist) * canopyShad;
  let ndl = max(0.0, dot(N, L)) * totalShad;
  let spec = pow(max(0.0, dot(N, normalize(L + V))), mix(14.0, 48.0, max(wetShore * 0.55, landSnow * 0.40))) * mix(0.08, 0.26, max(wetShore * 0.55, landSnow * 0.42)) * ndl * dayFactor;
  let wetFresnel = pow(1.0 - max(0.0, dot(N, V)), 4.0) * wetShore * 0.06;
  let ao = clamp(0.76 + (1.0 - cliffMask) * 0.18 + fineGrain * 0.18, 0.55, 1.04);
    let aurNd = max(0.0, dot(N, u.auroraDir.xyz)); let aurTop = u.auroraLight.rgb * (0.32 + 0.68 * aurNd) * (0.28 + 0.72 * canopyShad);
    let aurRim = u.auroraLight.rgb * pow(1.0 - max(0.0, dot(N, V)), 3.2) * smoothstep(-0.1, 0.7, dot(N, u.auroraDir.xyz)) * (0.18 + landSnow * 0.55 + wetShore * 0.65) * 0.32 * canopyShad;
  var lit = col * ao * (skyAmbient * (0.24 + 0.22 * max(0.0, N.y)) * (0.34 + 0.66 * canopyShad) + aurTop + starTint * (ndl * 1.68 * sunVis + 0.012 * dayFactor)) + starTint * spec + skyAmbient * wetFresnel + aurRim;
  if (lf.x > 0.05) { lit = mix(lit, vec3<f32>(4.2, 1.15, 0.18), clamp(lf.x, 0.0, 1.0)); }
  lit = lit / (vec3<f32>(0.88) + lit * 0.32);
  lit = tgApplyHdrFog(lit, camDist, dayFactor, atmo);

  let slot = atomicAdd(&emittedCount, 1u);
  if (slot >= se.counts.x) { return; }

  let T0 = normalize(cross(select(vec3<f32>(1.0, 0.0, 0.0), vec3<f32>(0.0, 0.0, 1.0), abs(N.x) > 0.8), N));
  let B0 = normalize(cross(T0, N));
  let ang = h.z * 6.2831853; let ca = cos(ang); let sa = sin(ang);
  let q = tgQuatFromBasis(T0 * ca + B0 * sa, N, B0 * ca - T0 * sa);
  let sizeMul = mix(1.0, clamp(se.env.z, 0.5, 1.8), 0.40);
  let radJitter = 0.94 + h.x * 0.16; let aspect = 0.88 + h.y * 0.24;
  let radXZ = spacing * 1.18 * radJitter * sizeMul * min(2.25, 1.0 / max(0.38, N.y));
  let radY = max(0.04, spacing * 0.16 * sizeMul);
  let sortBias = -min(spacing * 2.2 + 0.5, 40.0);
  tgWriteSplat(slot, anchorPos, 0.08, vec3<f32>(radXZ * aspect, radY, radXZ / sqrt(aspect)), ringEdgeAlpha, q, lit, sortBias);
}

// ── Layer 2: Forward-Frustum `#storm-meadow` Grass OR Bare-World Micro-Pebbles (2D dispatch up to 12M) ──
@compute @workgroup_size(64, 1, 1)
fn cs_emit_grass_splats(@builtin(global_invocation_id) gid: vec3<u32>) {
  let tid = gid.y * 2097152u + gid.x;
  let totalBlades = se.counts.w;
  let grassCap = select(se.counts.x, min(se.counts.x, se.extraCounts.z), se.extraCounts.z > 0u);
  if (tid >= totalBlades || totalBlades == 0u || se.camMeta.w > 0.5 || atomicLoad(&emittedCount) >= grassCap) { return; }

  let rawFwd = unpack2x16float(se.extraCounts.w);
  let fwdLen = length(rawFwd);
  let camFwdEN = select(vec2<f32>(0.0), rawFwd / fwdLen, fwdLen > 0.05);

  let bucket10 = tid % 10u; let grp = tid / 10u;
  var bandId: u32 = 2u; var localIdx: u32 = 0u; var bandN: u32 = max(1u, (totalBlades / 10u) * 2u); var rMax: f32 = 118.0;
  if (bucket10 < 5u) { bandId = 0u; localIdx = grp * 5u + bucket10; bandN = max(1u, (totalBlades / 10u) * 5u); rMax = 26.0; }
  else if (bucket10 < 8u) { bandId = 1u; localIdx = grp * 3u + (bucket10 - 5u); bandN = max(1u, (totalBlades / 10u) * 3u); rMax = 62.0; }
  else { localIdx = grp * 2u + (bucket10 - 8u); }

  let sideG = max(4u, u32(floor(sqrt(f32(bandN)))));
  if (localIdx >= sideG * sideG) { return; }
  let stepM = (rMax * 2.02) / f32(sideG);
  let camEN = vec2<f32>(-u.tileRelCam.x, u.tileRelCam.z);
  let centerEN = camEN + camFwdEN * (rMax * 0.52);
  let halfG = i32(sideG / 2u);
  let ix = i32(floor(centerEN.x / stepM)) - halfG + i32(localIdx % sideG);
  let iz = i32(floor(centerEN.y / stepM)) - halfG + i32(localIdx / sideG);

  let cellSeed = (bitcast<u32>(ix) * 73856093u) ^ (bitcast<u32>(iz) * 19349663u) ^ (bandId * 83492791u) ^ u.planet.planetSeed;
  let h = tgHash3(cellSeed + 19u); let hExtra = tgHash3(cellSeed + 997u);
  let eastM = (f32(ix) + 0.08 + h.x * 0.84) * stepM;
  let northM = (f32(iz) + 0.08 + h.y * 0.84) * stepM;
  let posEN = vec2<f32>(eastM, northM);
  let distFromCenter = length(posEN - centerEN);
  if (distFromCenter > rMax) { return; }

  if (bandId == 0u && distFromCenter > 15.0 && hExtra.z > 1.0 - smoothstep(15.0, 26.0, distFromCenter)) { return; }
  if (bandId == 1u) {
    let d0 = length(posEN - (camEN + camFwdEN * (26.0 * 0.52)));
    let keep1 = smoothstep(14.0, 24.0, d0) * (1.0 - smoothstep(42.0, 62.0, distFromCenter));
    if (keep1 <= 0.001 || hExtra.z > keep1) { return; }
  }
  if (bandId == 2u) {
    let d1 = length(posEN - (camEN + camFwdEN * (62.0 * 0.52)));
    let keep2 = smoothstep(40.0, 58.0, d1) * (1.0 - smoothstep(90.0, 118.0, distFromCenter));
    if (keep2 <= 0.001 || hExtra.z > keep2) { return; }
  }

  let maxRingCheck = select(4u, min(4u, se.treeCfg.w), se.treeCfg.w > 0u);
  var foundRing: i32 = -1; var fuv = vec2<f32>(0.0);
  for (var rIdx: u32 = 0u; rIdx < maxRingCheck; rIdx = rIdx + 1u) {
    let rm = ringMeta[rIdx]; let cs = rm.originCellSkirt.z;
    let dx = eastM - rm.originCellSkirt.x; let dz = northM - rm.originCellSkirt.y;
    if (abs(dx) <= 31.0 * cs && abs(dz) <= 31.0 * cs) { foundRing = i32(rIdx); fuv = vec2<f32>(dx / cs + 33.0, dz / cs + 33.0); break; }
  }
  if (foundRing < 0) { return; }

  let i00 = u32(foundRing) * 4489u + clamp(u32(floor(fuv.y)), 0u, 65u) * 67u + clamp(u32(floor(fuv.x)), 0u, 65u);
  let tx = fract(fuv.x); let tz = fract(fuv.y);
  let s4 = mix(mix(bakedSamples[i00], bakedSamples[i00 + 1u], tx), mix(bakedSamples[i00 + 67u], bakedSamples[i00 + 68u], tx), tz);
  let lf = mix(mix(bakedLandforms[i00], bakedLandforms[i00 + 1u], tx), mix(bakedLandforms[i00 + 67u], bakedLandforms[i00 + 68u], tx), tz);
  let n4 = mix(mix(bakedNormals[i00], bakedNormals[i00 + 1u], tx), mix(bakedNormals[i00 + 67u], bakedNormals[i00 + 68u], tx), tz);

  let anchorPos = vec3<f32>(eastM, s4.w, -northM);
  let sight = anchorPos + u.tileRelCam.xyz;
  let camDist = length(sight);
  if (camDist > 180.0) { return; }
  if (camDist > 2.2) {
    let clip = u.viewProj * vec4<f32>(sight, 1.0);
    if (clip.w <= 0.05 || abs(clip.x) > 1.26 * clip.w || abs(clip.y) > 1.26 * clip.w) { return; }
  }

  let elev = clamp(s4.x, 0.0, 1.0); let tempK = s4.y; let moist = clamp(s4.z, 0.0, 1.0);
  let seaLevel = u.planet.seaLevel; let freezingK = u.sunDir.w;
  let hasBio = se.camMeta.x; let isMolten = se.camMeta.z;
  let hasSea = se.camMeta.y > 0.5 && seaLevel > 0.001;
  let hasFreeze = step(1.0, freezingK) * (1.0 - isMolten);
  let altNorm = clamp((elev - seaLevel) / max(0.01, 1.0 - seaLevel), 0.0, 1.0);
  let trueGroundM = s4.w + (eastM * eastM + northM * northM) * (0.5 / max(u.anchorDir.w, 1000.0));
  if (hasSea && trueGroundM < 0.08) { return; }

  let N = normalize(n4.xyz); let slope = clamp(n4.w, 0.0, 1.0);
  let dT = select(tempK - 273.15, tempK - freezingK, hasFreeze > 0.5);
  let landSnow = tgSnowMask(altNorm, tempK, moist, freezingK, hasFreeze);
  let vegW = smootherstep(0.15, 0.32, moist) * smootherstep(-1.0, 9.0, dT) * (1.0 - smootherstep(0.36, 0.70, altNorm)) * (1.0 - smootherstep(52.0, 74.0, dT)) * (1.0 - smoothstep(0.22, 0.42, slope)) * hasBio * (1.0 - isMolten);

  let L = normalize(u.sunDir.xyz); let viewDir = normalize(sight);
  let dayFactor = smoothstep(-0.14, 0.28, L.y); let sunVis = smoothstep(-0.06, 0.14, L.y); let atmo = clamp(u.cameraMeta.y, 0.0, 1.0);
  let starTint = mix(vec3<f32>(1.0), u.starColor.rgb, 0.34);
  let skyAmbient = mix(vec3<f32>(0.026, 0.036, 0.058), mix(u.skyHorizon.rgb, u.atmo.rgb, 0.38), dayFactor * atmo);
  let pSeed = u.planet.planetSeed;
  let windDir = wfWindDir(pSeed); let timeSec = se.env.y;
  let cloudShad = tgCloudShadowFactor(eastM, northM, timeSec, windDir, se.env.x, camDist);
  let aaFloor = camDist * max(max(se.windMeta.y, 0.0006) * 0.24, 0.00018);
  let sizeMul = clamp(se.env.z, 0.6, 1.6);
  let T = normalize(cross(select(vec3<f32>(1.0, 0.0, 0.0), vec3<f32>(0.0, 0.0, 1.0), abs(N.x) > 0.8), N));
  let B = normalize(cross(T, N));

  // ── Bare-World / Desert / Alpine / Volcanic Micro-Pebble, Scree & Sand-Ripple Redirect ──
  if (hasBio < 0.5 || isMolten > 0.5 || vegW < 0.10 || slope > 0.42 || landSnow > 0.48 || lf.x > 0.06) {
    if (camDist > 78.0 || hExtra.y > select(select(0.92, 0.62, bandId == 1u), 0.34, bandId == 2u)) { return; }
    let aridMask = 1.0 - smootherstep(0.10, 0.28, moist);
    let isSandRipple = aridMask > 0.48 && slope < 0.22 && landSnow < 0.25 && isMolten < 0.5 && atmo > 0.04 && hExtra.x < 0.56;
    let isIceShard = landSnow > 0.48;
    let isVolcanic = isMolten > 0.5 || lf.x > 0.06;

    let yawR = select(h.x * 6.2831853, atan2(-windDir.x, windDir.y) + (h.x - 0.5) * 0.35, isSandRipple);
    let tiltA = select((h.y - 0.5) * 0.95, (h.y - 0.5) * 0.16, isSandRipple);
    let rawSide = normalize(T * cos(yawR) + B * sin(yawR));
    let upR = normalize(N + rawSide * sin(tiltA));
    let fwdR = normalize(cross(upR, rawSide));
    let qRock = tgQuatFromBasis(fwdR, upR, normalize(cross(fwdR, upR)));

    let distBoost = 1.0 + smoothstep(14.0, 72.0, camDist) * 2.2;
    let pRad = mix(0.015, 0.095, pow(h.z, 2.3)) * sizeMul * mix(1.0, 1.85, smoothstep(0.18, 0.55, slope)) * distBoost;
    var scRock = vec3<f32>(max(pRad * (0.95 + hExtra.x * 0.65), aaFloor * 1.1), max(pRad * (0.38 + h.y * 0.36), aaFloor * 0.72), max(pRad * (0.68 + hExtra.z * 0.48), aaFloor * 0.92));
    var shapeR: f32 = 0.34;
    if (isSandRipple) { scRock = vec3<f32>(max(0.16 * distBoost * sizeMul, aaFloor * 1.2), max(0.024 * sizeMul, aaFloor * 0.6), max(0.042 * distBoost * sizeMul, aaFloor * 0.8)); shapeR = 0.28; }

    var rCol = mix(u.landLow.rgb * 0.66, u.landHigh.rgb * 0.96, mix(altNorm, sin(trueGroundM * 0.32 + h.z * 4.5) * 0.5 + 0.5, 0.45));
    if (isSandRipple) { rCol = mix(u.landLow.rgb * 1.16, vec3<f32>(0.82, 0.74, 0.56), 0.48) * (0.92 + h.z * 0.16); }
    else if (isIceShard) { rCol = mix(u.ice.rgb * 0.92, vec3<f32>(0.76, 0.90, 1.05), h.x * 0.55); }
    else if (isVolcanic) { rCol = mix(vec3<f32>(0.09, 0.08, 0.09), vec3<f32>(0.22, 0.19, 0.17), h.z); }
    else { rCol = pow(max(rCol, vec3<f32>(0.001)), vec3<f32>(1.38)) * mix(0.24, 1.68, hExtra.x) * mix(vec3<f32>(0.88, 0.91, 0.98), vec3<f32>(1.12, 1.02, 0.90), h.y); }

    let totalShad = cloudShad * tgSampleCanopyShadow(eastM, northM, 0.05);
    let ndl = max(0.0, dot(upR, L)) * totalShad;
    let glint = pow(max(0.0, dot(upR, normalize(L - viewDir))), select(46.0, 22.0, isIceShard)) * select(select(0.45, 1.65, hExtra.z > 0.84), 1.35, isIceShard) * ndl * sunVis;
    let microAO = clamp(0.28 + 0.62 * h.z + 0.16 * max(0.0, upR.y), 0.22, 1.05);
    let aurR = u.auroraLight.rgb * (0.35 + 0.65 * max(0.0, dot(upR, u.auroraDir.xyz))) * (0.30 + 0.70 * totalShad);
    let aurRimR = u.auroraLight.rgb * pow(1.0 - max(0.0, dot(upR, -viewDir)), 3.0) * select(0.14, 0.38, isIceShard) * totalShad;
    var litR = rCol * microAO * (skyAmbient * (0.22 + 0.26 * max(0.0, upR.y)) + aurR + starTint * (ndl * 1.78 * sunVis + 0.012 * dayFactor)) + starTint * glint + aurRimR;
    if (lf.x > 0.06) { litR = litR + vec3<f32>(4.4, 1.18, 0.16) * clamp(lf.x * 1.35, 0.0, 1.0) * smoothstep(0.35, 0.92, h.x); }

    let pSlot = atomicAdd(&emittedCount, 1u);
    if (pSlot >= grassCap) { return; }
    tgWriteSplat(pSlot, anchorPos + N * (scRock.y * 0.65), shapeR, scRock, clamp(0.96 * (1.0 - smoothstep(56.0, 78.0, camDist)), 0.0, 1.0), qRock, tgApplyHdrFog(litR, camDist, dayFactor, atmo), 0.0);
    return;
  }

  // ── Faithful `#storm-meadow` Grass (`meadow.js` + `wind.js` + `light.js`) ──
  if (hExtra.y > clamp(vegW * 1.18, 0.0, 1.0)) { return; }
  let alienFac = clamp(max((u.flora.b - u.flora.g * 0.72) * 4.8, (u.flora.r - u.flora.g * 1.08) * 1.8), 0.0, 1.0);
  let isTundra = dT < 11.0; let isTropical = !isTundra && dT >= 25.0 && moist >= 0.48;
  let isSavanna = !isTundra && !isTropical && dT >= 15.0 && moist < 0.44;
  let isAlien = alienFac > 0.28;
  let windStr = clamp(se.windMeta.x, 0.0, 1.8);
  let windPerp = vec2<f32>(-windDir.y, windDir.x);

  // Exact `meadow.js` noise layers: 5.8 m patch, 0.81 m / 0.20 m tuft, 0.75 m lean
  let patchN = smField(posEN * smCellsPer(5.8)).r * 2.0 - 1.0;
  let tuftN = (smField(posEN * smCellsPer(0.81)).g * 0.54 + smField(posEN * smCellsPer(0.20)).b * 0.46) * 2.0 - 1.0;
  let nLean = smField(posEN * smCellsPer(0.75)).rg * 2.0 - 1.0;
  let dryN1 = smField(posEN * smCellsPer(11.6) + vec2<f32>(0.19, 0.41)).r * 2.0 - 1.0;
  let dryN2 = smField(vec2<f32>(posEN.x * 0.28 - posEN.y * 0.13, posEN.y * 0.35 + posEN.x * 0.14) * smCellsPer(1.0)).g * 2.0 - 1.0;

  let bLenMul = select(select(select(select(1.0, 1.32, isSavanna), 1.15, isTropical), 0.58, isTundra), 1.12, isAlien);
  let bWidMul = select(select(select(1.0, 1.38, isTropical), 0.90, isTundra), 0.88, isAlien);
  let grassSize = mix(1.0, sizeMul, 0.42);
  let bladeLen = max(0.14, (0.38 + 0.065 * patchN + 0.096 * tuftN) * mix(0.63, 1.27, h.z) * bLenMul * grassSize);
  let single = min(1.0, 12.0 / max(camDist, 1.0));
  let baseW = mix(0.0019, 0.0038, hExtra.x) * pow(max(camDist, 7.0) / 7.0, 0.72) * bWidMul * grassSize;
  let parts: u32 = select(1u, 2u, tgHash1(cellSeed + 4391u) < (bladeLen + 0.27) * single);

  // Resting axis (`+Y` gravity growth with `meadow.js` chaotic tuft splay & wind pre-lean)
  let turn = h.x * 6.2831853; let restLean = mix(0.05, 0.56, h.y);
  let ldx = restLean * cos(turn) + 0.23 * nLean.x - 0.34 * windDir.x * clamp(windStr, 0.0, 1.0);
  let ldz = restLean * sin(turn) + 0.27 * nLean.y - 0.34 * windDir.y * clamp(windStr, 0.0, 1.0);
  let bladeAxis = normalize(vec3<f32>(ldx, 1.0, -ldz));
  let roll = hExtra.z * 3.14159265;
  let bRef = normalize(cross(select(vec3<f32>(0.0, 0.0, 1.0), vec3<f32>(1.0, 0.0, 0.0), abs(bladeAxis.z) > 0.9), bladeAxis));
  let restSide = normalize(bRef * cos(roll) + cross(bladeAxis, bRef) * sin(roll));
  let restQuat = tgQuatFromBasis(bladeAxis, restSide, normalize(cross(bladeAxis, restSide)));

  // Exact `meadow.js` 3-stop palette (`lush`, `olive`, `straw`) adapted to planet biome
  let floraHint = mix(vec3<f32>(1.0), clamp(u.flora.rgb / max(vec3<f32>(0.18), vec3<f32>(0.139, 0.267, 0.179)), vec3<f32>(0.65), vec3<f32>(1.45)), 0.32);
  var lushC = vec3<f32>(0.139, 0.267, 0.179) * floraHint;
  var oliveC = vec3<f32>(0.311, 0.340, 0.184) * floraHint;
  var strawC = vec3<f32>(0.520, 0.475, 0.312);
  var tipBioGlow = vec3<f32>(0.0);
  if (isTundra) {
    lushC = vec3<f32>(0.17, 0.24, 0.23); oliveC = vec3<f32>(0.30, 0.31, 0.24); strawC = mix(vec3<f32>(0.48, 0.44, 0.36), u.ice.rgb * 0.72, 0.45);
  } else if (isSavanna) {
    lushC = vec3<f32>(0.24, 0.28, 0.14); oliveC = vec3<f32>(0.42, 0.36, 0.17); strawC = vec3<f32>(0.62, 0.50, 0.24);
  } else if (isTropical) {
    lushC = vec3<f32>(0.09, 0.31, 0.15) * floraHint; oliveC = vec3<f32>(0.23, 0.38, 0.14) * floraHint; strawC = vec3<f32>(0.44, 0.46, 0.22);
  }
  if (isAlien) {
    lushC = mix(lushC, u.flora.rgb * 0.72, alienFac * 0.80);
    oliveC = mix(oliveC, mix(vec3<f32>(0.12, 0.46, 0.48), vec3<f32>(0.42, 0.22, 0.52), h.z), alienFac * 0.75);
    strawC = mix(strawC, vec3<f32>(0.22, 0.68, 0.64), alienFac * 0.85);
    tipBioGlow = mix(vec3<f32>(0.18, 0.92, 0.86), vec3<f32>(0.76, 0.28, 0.96), h.z) * alienFac * (0.35 + (1.0 - dayFactor) * 1.65);
  }
  let bladeRng = tgHash1(cellSeed + 7151u);
  let dry = clamp(0.52 + 0.37 * dryN1 + 0.30 * dryN2 + 0.22 * tuftN + (h.z - 0.5) * 0.34, 0.0, 1.0);
  let dry2 = dry * dry;
  let sere = select(dry2 * dry2 * 0.26, 1.0, bladeRng < 0.032 * single);
  let bVal = (1.0 + 0.24 * tuftN) * (1.0 + 0.72 * single * (tgHash1(cellSeed + 3119u) - 0.5));
  let bTint = mix(mix(lushC, oliveC, dry), strawC, sere) * bVal;

  // Exact `wind.js` 3-tap spring-overshoot gust response + camera wake parting
  let leanG = smGrassLean(posEN, timeSec, windStr, se.gustTimes, windDir, windPerp, 6.5);
  var wakeEN = vec2<f32>(0.0);
  for (var wi: u32 = 0u; wi < 3u; wi = wi + 1u) {
    let wk = select(select(se.wake0, se.wake1, wi == 1u), se.wake2, wi == 2u);
    if (wk.w > 0.01) {
      let dW = anchorPos - wk.xyz; let dEN = vec2<f32>(dW.x, -dW.z); let rW = length(dEN);
      if (rW > 0.02 && rW < 3.6 && abs(dW.y) < 3.2) { wakeEN = wakeEN + (dEN / rW) * (pow(max(1e-4, 1.0 - rW / 3.6), 1.8) * wk.w * 0.42); }
    }
  }
  let flat = min(1.0, length(wakeEN));
  let eddy = smField((posEN - windDir * (timeSec * 2.2)) * smCellsPer(1.55));
  let restF = smField((posEN - windDir * (timeSec * 1.12)) * smCellsPer(0.96));
  let flutter = eddy.a * 5.0 + timeSec * 5.5 + bladeAxis.x * 2.4;
  let flex = (restF.a * 0.6 + 0.7) * (bladeLen + 0.62);
  let phase = bladeAxis.x * 13.0 + bladeAxis.z * 19.0 + timeSec * (4.5 - bladeLen * 3.0);
  let idle = ((restF.rb - vec2<f32>(0.5)) * 0.55 + vec2<f32>(sin(phase), cos(phase)) * 0.085) * flex;
  let curveEN = (windDir * (leanG * (3.25 + 0.62 * sin(flutter))) + windPerp * ((eddy.g - 0.5) * 3.2 * leanG) + idle) * (1.0 - flat * 0.94) + wakeEN * 9.4;
  let bend = max(length(curveEN), 0.01); let way = curveEN / bend;
  let bendNorm = vec3<f32>(-way.y, 0.0, -way.x);
  let bCross = cross(bendNorm, bladeAxis); let bTan = bladeAxis - bendNorm * dot(bendNorm, bladeAxis);

  // Exact `light.js` slope-dependent shading, cloud breaks, backlit tips & canopy shadow
  let facing = clamp((dot(N, L) + 0.05) / 0.6, 0.0, 1.0);
  let shaded = (1.0 - facing) * 0.36;
  let back = pow(max(0.0, dot(viewDir, L)), 5.0);
  let directSun = smCloudBreaks(posEN, timeSec, windDir, se.env.x) * sunVis;
  let farFade = 1.0 - smoothstep(92.0, 118.0, distFromCenter);
  let seedFade = 1.0 - smoothstep(20.0, 40.0, camDist);
  let headR = tgHash1(cellSeed + 5171u);
  let isSeed = parts == 2u && seedFade > 0.02 && vegW > 0.22 && headR < 0.022 * single;
  let isFlower = parts == 2u && seedFade > 0.02 && vegW > 0.26 && headR > 0.997 - 0.004 * max(0.0, tuftN);
  let baseSlot = atomicAdd(&emittedCount, parts + select(0u, 1u, isSeed || isFlower));
  if (baseSlot >= grassCap) { return; }

  for (var si: u32 = 0u; si < parts; si = si + 1u) {
    if (baseSlot + si >= grassCap) { break; }
    let mid = select((f32(si) + 0.5) / f32(parts), 0.58, parts == 1u);
    let along = bladeLen * mid;
    let arc = tgCircularArc(bend, along);
    let segPos = anchorPos + bladeAxis * along + bCross * arc.y + bTan * (arc.z - along);
    let segQuat = normalize(tgQuatMul(tgQuatAxisAngle(bendNorm, arc.x), restQuat));
    let segLen = (bladeLen * 0.327) / f32(parts);
    let sy = max(baseW * (1.25 - 0.77 * mid), camDist * max(se.windMeta.y * 0.265, 0.000185));
    let sz = sy * 0.46;
    let shade = mix(0.24, 1.08, pow(mid, 0.85));
    let tip = min(1.0, along / max(bladeLen, 0.05));
    let sinA = sin(arc.x);
    let above = max(0.0, segPos.y - anchorPos.y);
    let cShad = tgSampleCanopyShadow(eastM, northM, above);
    let sheen = sinA * sinA * tip * (1.0 - flat) * (sunVis * cShad * 0.85 + u.auroraLight.w * cShad * 0.35);
    let segCol = (bTint * shade * vec3<f32>(0.94 + 0.15 * mid, 1.0, 1.0) + vec3<f32>(0.084, 0.088, 0.074) * sheen) * (1.0 - flat * 0.19);
    let reached = smoothstep(shaded - 0.20, shaded + 0.32, above) * (facing * 0.68 + 0.32);
    let tips = smoothstep(0.22, 0.45, above) * back * 1.24;
    let skyCol = mix(vec3<f32>(0.018, 0.026, 0.044), mix(vec3<f32>(0.40, 0.46, 0.58), u.skyHorizon.rgb, 0.40) * 0.62, dayFactor * atmo) * (0.18 + 0.82 * cShad) * mix(0.35, 1.0, mid);
    let aurTop = smoothstep(0.16, 0.92, mid) * (0.38 + 0.62 * max(0.0, dot(N, u.auroraDir.xyz))); let aurBack = pow(max(0.0, dot(viewDir, u.auroraDir.xyz)), 3.0) * smoothstep(0.32, 0.95, mid) * 0.85;
    let aurBeam = u.auroraLight.rgb * (0.34 + 0.66 * aurTop + aurBack) * cShad; let beam = vec3<f32>(1.03, 0.96, 0.68) * starTint * (reached + tips) * directSun * cShad;
    var lit = segCol * (skyCol + beam + aurBeam) + u.auroraLight.rgb * (aurBack * 0.12 * cShad) + tipBioGlow * smoothstep(0.45, 0.95, mid); lit = lit / (vec3<f32>(0.88) + lit * 0.32);
    tgWriteSplat(baseSlot + si, segPos, 0.105, vec3<f32>(segLen, sy, sz), clamp(0.94 * farFade, 0.0, 1.0), segQuat, tgApplyHdrFog(lit, camDist, dayFactor, atmo), 0.0);
  }

  if ((isSeed || isFlower) && baseSlot + parts < grassCap) {
    let along = bladeLen * select(1.0, 1.035, isSeed); let arc = tgCircularArc(bend, along);
    let tipPos = anchorPos + bladeAxis * along + bCross * arc.y + bTan * (arc.z - along);
    let tipQuat = normalize(tgQuatMul(tgQuatAxisAngle(bendNorm, arc.x), restQuat));
    let gold = tgHash1(cellSeed + 8861u) < 0.32;
    let tipScale = select(vec3<f32>(max(0.006, aaFloor * 0.7), max(0.011, aaFloor * 0.8), max(0.005, aaFloor * 0.5)), vec3<f32>(max(0.022, aaFloor * 1.1), max(0.0045, aaFloor * 0.6), max(0.0045, aaFloor * 0.6)), isSeed);
    let tipAlb = select(select(vec3<f32>(0.73, 0.73, 0.68), vec3<f32>(0.73, 0.60, 0.19), gold), vec3<f32>(0.45, 0.414, 0.23) * bVal, isSeed);
    let cShad = tgSampleCanopyShadow(eastM, northM, max(0.0, tipPos.y - anchorPos.y));
    let skyCol = mix(vec3<f32>(0.018, 0.026, 0.044), mix(vec3<f32>(0.40, 0.46, 0.58), u.skyHorizon.rgb, 0.40) * 0.62, dayFactor * atmo) * (0.18 + 0.82 * cShad);
    let aurTip = u.auroraLight.rgb * (0.55 + 0.45 * max(0.0, dot(N, u.auroraDir.xyz)) + pow(max(0.0, dot(viewDir, u.auroraDir.xyz)), 3.0) * 0.75) * cShad;
    var tipLit = tipAlb * (skyCol + aurTip + vec3<f32>(1.03, 0.96, 0.68) * starTint * (0.72 + back * 1.24) * directSun * cShad);
    tipLit = tgApplyHdrFog(tipLit / (vec3<f32>(0.88) + tipLit * 0.32), camDist, dayFactor, atmo);
    tgWriteSplat(baseSlot + parts, tipPos, 0.105, tipScale, clamp(0.94 * farFade * seedFade, 0.0, 1.0), tipQuat, tipLit, 0.0);
  }
}
