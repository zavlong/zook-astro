// Zook Astro — Procedural 3DGS Super-Gaussian Terrain Surfels & Forward-Biased Biome Grass (WGSL)
//
// Portions adapted from Gaussian-Splat-Lite (`storm-meadow`, `infinite-meadow`, `wind-maple`,
// Apache-2.0): eye-ray push-back depth ordering, forward-biased frustum-packed grass rings,
// circular arc-length wind bending, backlit ridge glow, and biome-tuned grass morphology.
//
// Concatenated after `samplePlanet.wgsl` + `planetCellNoise.wgsl`.
// Emits into locked SoA buffers (`splatPosShape` + `splatAttrs` + `emittedCount`) using
// exactly 7 storage buffers (bindings 2..8, strictly <= WebGPU limit).

struct TerrainUniforms {
  viewProj: mat4x4<f32>, planet: PlanetParams, anchorDir: vec4<f32>, east: vec4<f32>, north: vec4<f32>,
  cameraMeta: vec4<f32>, sunDir: vec4<f32>, flags: vec4<f32>, oceanDeep: vec4<f32>, oceanShallow: vec4<f32>,
  landLow: vec4<f32>, landHigh: vec4<f32>, flora: vec4<f32>, ice: vec4<f32>, atmo: vec4<f32>,
  starColor: vec4<f32>, skyHorizon: vec4<f32>, extra: vec4<f32>, anchorCell: vec4<i32>, anchorFrac: vec4<f32>,
  tileRelCam: vec4<f32>, colonyMeta: vec4<f32>, colonyColor: vec4<f32>, colonyStyle: vec4<f32>,
};
struct ClipmapRingMeta { originCellSkirt: vec4<f32>, innerBounds: vec4<f32>, morphMeta: vec4<u32>, flags: vec4<u32>, };
struct SplatAttr { scaleAlpha: vec4<f32>, quatColor: vec4<u32>, };
struct SplatEmitUniforms {
  counts: vec4<u32>, treeCfg: vec4<u32>, env: vec4<f32>, camMeta: vec4<f32>, windMeta: vec4<f32>,
  gustTimes: vec4<f32>, cloudColor: vec4<f32>, wake0: vec4<f32>, wake1: vec4<f32>, wake2: vec4<f32>,
  extraCounts: vec4<u32>, // .x = atmoDust, .y = skyClouds, .z = grassMaxCap, .w = pack2x16float(camFwdEN)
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

fn tgHash1(n: u32) -> f32 {
  var x = n;
  x = ((x >> 16u) ^ x) * 0x45d9f3bu;
  x = ((x >> 16u) ^ x) * 0x45d9f3bu;
  x = (x >> 16u) ^ x;
  return f32(x & 0x00ffffffu) / 16777216.0;
}

fn tgHash3(seed: u32) -> vec3<f32> {
  return vec3<f32>(tgHash1(seed * 747796405u + 2891336453u), tgHash1(seed * 277803737u + 1442695041u), tgHash1(seed * 374761393u + 668265263u));
}

fn tgQuatFromBasis(c0: vec3<f32>, c1: vec3<f32>, c2: vec3<f32>) -> vec4<f32> {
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

fn tgQuatAxisAngle(axis: vec3<f32>, angle: f32) -> vec4<f32> {
  let ha = angle * 0.5;
  return vec4<f32>(axis * sin(ha), cos(ha));
}

fn tgQuatMul(a: vec4<f32>, b: vec4<f32>) -> vec4<f32> {
  return vec4<f32>(
    a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y, a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x,
    a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w, a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z
  );
}

fn tgWriteSplat(slot: u32, pos: vec3<f32>, shapeAmt: f32, scaleV: vec3<f32>, alphaV: f32, qIn: vec4<f32>, rgbIn: vec3<f32>) {
  let q = normalize(qIn);
  let rgb = clamp(rgbIn, vec3<f32>(0.0), vec3<f32>(16.0));
  splatPosShape[slot] = vec4<f32>(pos, shapeAmt);
  splatAttrs[slot] = SplatAttr(
    vec4<f32>(max(scaleV, vec3<f32>(0.0005)), clamp(alphaV, 0.0, 1.0)),
    vec4<u32>(pack2x16float(q.xy), pack2x16float(q.zw), pack2x16float(rgb.rg), pack2x16float(vec2<f32>(rgb.b, 0.0)))
  );
}

fn tgApplyFogAndCompress(litIn: vec3<f32>, camDist: f32, dayFactor: f32, atmo: f32) -> vec3<f32> {
  let lit = litIn / (vec3<f32>(0.88) + litIn * 0.30);
  let pressureBar = max(0.0, u.cameraMeta.z);
  let fogDensity = smoothstep(0.005, 0.12, pressureBar) * clamp(atmo * 0.92 + clamp(log2(1.0 + pressureBar) * 0.22, 0.0, 0.55), 0.0, 0.98);
  let expFogT = clamp((1.0 - exp(-camDist * (2.6 / max(u.extra.x, 1200.0)))) * fogDensity, 0.0, 0.96);
  let atmoFogColor = mix(vec3<f32>(0.02, 0.032, 0.064), u.skyHorizon.rgb, dayFactor) * (0.35 + 0.65 * dayFactor);
  return mix(lit, atmoFogColor, expFogT);
}

fn tgWindDir() -> vec2<f32> {
  let ang = tgHash1(u.planet.planetSeed + 4127u) * 6.2831853;
  return vec2<f32>(cos(ang), sin(ang));
}

fn tgCloudShadowFactor(eastM: f32, northM: f32, timeSec: f32, windDir: vec2<f32>, cov: f32) -> f32 {
  if (cov <= 0.04) { return 1.0; }
  let p = vec2<f32>(eastM, northM) - windDir * (timeSec * 14.0);
  let c0 = sin(p.x * 0.017 + p.y * 0.011) * cos(p.x * 0.009 - p.y * 0.019);
  let c1 = sin(p.x * 0.037 - p.y * 0.029 + 1.7) * 0.5;
  return mix(1.0, 0.52, clamp(cov, 0.0, 1.0) * smoothstep(0.12, 0.72, 0.5 + 0.38 * c0 + 0.24 * c1));
}

fn tgEvalGustFront(posEN: vec2<f32>, camEN: vec2<f32>, windDir: vec2<f32>, timeSec: f32) -> f32 {
  let alongCam = dot(posEN - camEN, windDir);
  var imp: f32 = 0.0;
  let gt = se.gustTimes;
  for (var k: u32 = 0u; k < 4u; k = k + 1u) {
    let tTrig = select(select(select(gt.x, gt.y, k == 1u), gt.z, k == 2u), gt.w, k == 3u);
    let dt = timeSec - tTrig;
    if (dt > 0.0 && dt < 12.0) {
      let dFront = alongCam - (dt * 19.0 - 28.0);
      imp = imp + exp(-dFront * dFront * 0.0065) * exp(-dt * 0.22) * 1.45;
    }
  }
  return imp;
}

fn tgCircularArc(bend: f32, along: f32) -> vec3<f32> {
  if (bend <= 1e-3) { return vec3<f32>(bend * along, 0.5 * bend * along * along, along); }
  let angle = min(1.46, bend * along);
  let straight = along - angle / bend;
  return vec3<f32>(angle, (1.0 - cos(angle)) / bend + straight * sin(angle), sin(angle) / bend + straight * cos(angle));
}

fn tgSnowMask(altNorm: f32, tempK: f32, moist: f32, freezingK: f32, hasFreeze: f32) -> f32 {
  let snowBase = (1.0 - smootherstep(freezingK - 22.0, freezingK + 6.0, tempK)) * hasFreeze;
  let alpineSnow = smootherstep(0.50, 0.90, altNorm) * (1.0 - smootherstep(freezingK - 6.0, freezingK + 18.0, tempK)) * hasFreeze;
  return clamp(snowBase * (0.42 + 0.68 * smootherstep(0.08, 0.55, moist)) + alpineSnow * 0.72, 0.0, 1.0);
}

// ── Layer 1: Rings 0..5 Super-Gaussian Terrain Surfels (`shapeAmount = 0.35`) ──
@compute @workgroup_size(8, 8, 1)
fn cs_emit_terrain_surface_splats(@builtin(global_invocation_id) gid: vec3<u32>) {
  let ringIdx = gid.z;
  let sub = max(1u, se.counts.z);
  let gridPerAxis = 64u * sub;
  if (se.treeCfg.z == 0u || ringIdx >= se.treeCfg.w || ringIdx >= 6u || se.camMeta.w > 0.5 || gid.x >= gridPerAxis || gid.y >= gridPerAxis) { return; }
  let gx = gid.x / sub;
  let gz = gid.y / sub;
  if (ringIdx >= 1u && gx >= 17u && gx < 47u && gz >= 17u && gz < 47u) { return; }

  let rMeta = ringMeta[ringIdx];
  let cellSize = rMeta.originCellSkirt.z;
  let spacing = cellSize / f32(sub);
  let seed = u.planet.planetSeed;
  let h0 = tgHash1(ringIdx * 1000003u + gid.y * 16381u + gid.x * 263u + seed);
  let h1 = tgHash1(ringIdx * 2000003u + gid.y * 12289u + gid.x * 419u + seed + 71u);
  let h2 = tgHash1(ringIdx * 3000017u + gid.y * 8191u + gid.x * 613u + seed + 197u);

  let uCell = (f32(gid.x) + 0.5 + (h0 - 0.5) * 0.34) / f32(sub);
  let vCell = (f32(gid.y) + 0.5 + (h1 - 0.5) * 0.34) / f32(sub);
  let eastM = (uCell - 32.0) * cellSize + rMeta.originCellSkirt.x;
  let northM = (vCell - 32.0) * cellSize + rMeta.originCellSkirt.y;

  let fx = uCell + 1.0;
  let fz = vCell + 1.0;
  let i00 = ringIdx * 4489u + clamp(u32(floor(fz)), 0u, 65u) * 67u + clamp(u32(floor(fx)), 0u, 65u);
  let tx = fract(fx);
  let tz = fract(fz);
  let s4 = mix(mix(bakedSamples[i00], bakedSamples[i00 + 1u], tx), mix(bakedSamples[i00 + 67u], bakedSamples[i00 + 68u], tx), tz);
  let lf = mix(mix(bakedLandforms[i00], bakedLandforms[i00 + 1u], tx), mix(bakedLandforms[i00 + 67u], bakedLandforms[i00 + 68u], tx), tz);
  let n4 = mix(mix(bakedNormals[i00], bakedNormals[i00 + 1u], tx), mix(bakedNormals[i00 + 67u], bakedNormals[i00 + 68u], tx), tz);

  let anchorPos = vec3<f32>(eastM, s4.w, -northM);
  let sight = anchorPos + u.tileRelCam.xyz;
  let camDist = length(sight);
  if (camDist > 6.0) {
    let clip = u.viewProj * vec4<f32>(sight, 1.0);
    if (clip.w <= 0.1 || abs(clip.x) > 1.34 * clip.w || abs(clip.y) > 1.34 * clip.w) { return; }
  }

  let elev = clamp(s4.x, 0.0, 1.0);
  let tempK = s4.y;
  let moist = clamp(s4.z, 0.0, 1.0);
  let seaLevel = u.planet.seaLevel;
  let freezingK = u.sunDir.w;
  let hasBio = se.camMeta.x;
  let hasSea = se.camMeta.y > 0.5 && seaLevel > 0.001;
  let isMolten = se.camMeta.z;
  let hasFreeze = step(1.0, freezingK) * (1.0 - isMolten);
  let altNorm = clamp((elev - seaLevel) / max(0.01, 1.0 - seaLevel), 0.0, 1.0);
  let trueGroundM = s4.w + (eastM * eastM + northM * northM) * (0.5 / max(u.anchorDir.w, 1000.0));
  let submerged = hasSea && trueGroundM < -0.1;
  if (submerged && u.cameraMeta.x >= 0.0 && trueGroundM < -0.5) { return; }

  let N = normalize(n4.xyz);
  let cliffMask = smootherstep(0.14, 0.52, clamp(n4.w, 0.0, 1.0));
  let dT = select(tempK - 273.15, tempK - freezingK, hasFreeze > 0.5);
  let heatBioW = 1.0 - smootherstep(52.0, 74.0, dT);
  let landSnow = tgSnowMask(altNorm, tempK, moist, freezingK, hasFreeze);
  let aridMask = 1.0 - smootherstep(0.10, 0.28, moist);
  let grassMask = smootherstep(0.24, 0.36, moist) * (1.0 - smootherstep(0.46, 0.58, moist)) * smootherstep(4.0, 12.0, dT) * (1.0 - smootherstep(0.32, 0.68, altNorm)) * hasBio * heatBioW;
  let forestMask = smootherstep(0.40, 0.54, moist) * (1.0 - smootherstep(0.36, 0.74, altNorm)) * hasBio * heatBioW;
  let beachMask = select(0.0, (1.0 - smootherstep(0.0, 0.06, altNorm)) * (1.0 - landSnow * 0.7), hasSea && isMolten < 0.5);
  let wetShore = select(0.0, 1.0 - smoothstep(0.0, 2.2, abs(trueGroundM)), hasSea && isMolten < 0.5);

  let forestCol = mix(mix(u.flora.rgb * vec3<f32>(0.62, 0.80, 0.88), u.flora.rgb, smootherstep(10.0, 18.0, dT)), u.flora.rgb * vec3<f32>(0.76, 1.12, 0.78), smootherstep(22.0, 30.0, dT));
  let grassCol = mix(u.landLow.rgb * vec3<f32>(1.06, 1.04, 0.74), u.flora.rgb * vec3<f32>(1.14, 1.08, 0.68), 0.58);
  let sandCol = mix(u.landLow.rgb * 1.18, vec3<f32>(0.78, 0.73, 0.59), 0.45);

  var col = mix(u.landLow.rgb, u.landLow.rgb * vec3<f32>(1.16, 1.06, 0.86), aridMask * (1.0 - landSnow));
  col = mix(col, mix(u.landLow.rgb, u.landHigh.rgb, 0.45), smootherstep(0.06, 0.42, altNorm));
  col = mix(col, u.landHigh.rgb, smootherstep(0.32, 0.74, altNorm));
  col = mix(col, grassCol, grassMask * (1.0 - landSnow) * (1.0 - cliffMask * 0.8));
  col = mix(col, forestCol, forestMask * (1.0 - landSnow) * (1.0 - cliffMask * 0.85));
  col = mix(col, sandCol, beachMask * 0.72);
  col = mix(col, u.ice.rgb, landSnow * (1.0 - cliffMask * 0.65));
  if (cliffMask > 0.05) {
    let strata = sin(trueGroundM * 0.22 + h2 * 3.0) * 0.5 + 0.5;
    let rock = mix(u.landLow.rgb * 0.68, u.landHigh.rgb * 0.86, strata);
    col = mix(col, mix(rock, mix(vec3<f32>(0.24, 0.58, 0.82), u.ice.rgb, strata), landSnow * 0.9), cliffMask * 0.85);
  }
  if (submerged) { col = mix(sandCol * 0.72, u.oceanDeep.rgb * 0.65, clamp(-trueGroundM / 60.0, 0.0, 1.0)); }
  let lp = u.east.xyz * eastM + u.north.xyz * northM + u.anchorDir.xyz * s4.w;
  let grain = noise3DPlanetCell(splitPlanetCell(u.anchorCell.xyz, u.anchorFrac.xyz, lp, 0u), seed + 7103u) - 0.5;
  col = clamp(col * (1.0 - wetShore * 0.24 + (h2 - 0.5) * 0.18) * (1.0 + grain * 0.24), vec3<f32>(0.0), vec3<f32>(1.0));

  let L = normalize(u.sunDir.xyz);
  let V = normalize(-sight);
  let dayFactor = smoothstep(-0.14, 0.28, L.y);
  let atmo = clamp(u.cameraMeta.y, 0.0, 1.0);
  let starTint = mix(vec3<f32>(1.0), u.starColor.rgb, 0.34);
  let skyAmbient = mix(vec3<f32>(0.08, 0.10, 0.14), mix(u.skyHorizon.rgb, u.atmo.rgb, 0.34), dayFactor * atmo);
  let cloudShad = tgCloudShadowFactor(eastM, northM, se.env.y, tgWindDir(), se.env.x);

  let ndl = max(0.0, dot(N, L)) * cloudShad;
  let spec = pow(max(0.0, dot(N, normalize(L + V))), mix(64.0, 6.0, mix(0.84, 0.20, max(wetShore, landSnow * 0.5)))) * mix(0.08, 0.62, max(wetShore, landSnow * 0.45)) * ndl * dayFactor;
  let ao = clamp(0.82 + (1.0 - cliffMask) * 0.14 + grain * 0.16, 0.62, 1.0);
  var lit = col * ao * (skyAmbient * (0.42 + 0.26 * max(0.0, N.y)) + starTint * (ndl * 1.18 + 0.06)) + starTint * spec;
  if (lf.x > 0.05) { lit = mix(lit, vec3<f32>(2.4, 0.68, 0.12), clamp(lf.x, 0.0, 1.0)); }
  lit = tgApplyFogAndCompress(lit, camDist, dayFactor, atmo);

  let slot = atomicAdd(&emittedCount, 1u);
  if (slot >= se.counts.x) { return; }

  let T = normalize(cross(select(vec3<f32>(1.0, 0.0, 0.0), vec3<f32>(0.0, 0.0, 1.0), abs(N.x) > 0.8), N));
  let q = tgQuatFromBasis(T, N, normalize(cross(T, N)));
  let sizeMul = clamp(se.env.z, 0.5, 1.8);
  let radXZ = spacing * 1.12 * sizeMul * min(2.10, 1.0 / max(0.42, N.y));
  let radY = max(0.02, spacing * 0.08 * sizeMul);
  let back = min(8.0, 1.0 + (radXZ * 2.1 + 0.4) / max(camDist, 0.5));
  tgWriteSplat(slot, anchorPos + sight * (back - 1.0), 0.35, vec3<f32>(radXZ, radY, radXZ) * back, 1.0, q, lit);
}

// ── Layer 2: 10× Forward-Biased `#storm-meadow` Curved Biome Grass (`shapeAmount = 0.105`) ──
@compute @workgroup_size(64, 1, 1)
fn cs_emit_grass_splats(@builtin(global_invocation_id) gid: vec3<u32>) {
  let totalBlades = se.counts.w;
  let grassCap = select(se.counts.x, min(se.counts.x, se.extraCounts.z), se.extraCounts.z > 0u);
  if (gid.x >= totalBlades || totalBlades == 0u || se.camMeta.x < 0.5 || se.camMeta.z > 0.5 || se.camMeta.w > 0.5 || atomicLoad(&emittedCount) >= grassCap) { return; }

  // Forward-biased concentric bands (0..24m hero, 15..56m mid, 44..110m far) shifted by camFwdEN * (rMax * 0.52)
  let rawFwd = unpack2x16float(se.extraCounts.w);
  let fwdLen = length(rawFwd);
  let camFwdEN = select(vec2<f32>(0.0), rawFwd / fwdLen, fwdLen > 0.05);

  let n0 = (totalBlades * 56u) / 100u;
  let n1 = (totalBlades * 28u) / 100u;
  var bandId: u32 = 2u; var localIdx: u32 = 0u; var bandN: u32 = max(1u, totalBlades - n0 - n1);
  var rMax: f32 = 110.0;
  if (gid.x < n0) { bandId = 0u; localIdx = gid.x; bandN = max(1u, n0); rMax = 24.0; }
  else if (gid.x < n0 + n1) { bandId = 1u; localIdx = gid.x - n0; bandN = max(1u, n1); rMax = 56.0; }
  else { localIdx = gid.x - n0 - n1; }

  let sideG = max(4u, u32(floor(sqrt(f32(bandN)))));
  if (localIdx >= sideG * sideG) { return; }
  let stepM = (rMax * 2.02) / f32(sideG);
  let camEN = vec2<f32>(-u.tileRelCam.x, u.tileRelCam.z);
  let centerEN = camEN + camFwdEN * (rMax * 0.52);
  let halfG = i32(sideG / 2u);
  let ix = i32(floor(centerEN.x / stepM)) - halfG + i32(localIdx % sideG);
  let iz = i32(floor(centerEN.y / stepM)) - halfG + i32(localIdx / sideG);

  let cellSeed = (bitcast<u32>(ix) * 73856093u) ^ (bitcast<u32>(iz) * 19349663u) ^ (bandId * 83492791u) ^ u.planet.planetSeed;
  let h = tgHash3(cellSeed + 19u);
  let hExtra = tgHash3(cellSeed + 997u);

  let eastM = (f32(ix) + 0.08 + h.x * 0.84) * stepM;
  let northM = (f32(iz) + 0.08 + h.y * 0.84) * stepM;
  let posEN = vec2<f32>(eastM, northM);
  let distFromCenter = length(posEN - centerEN);
  if (distFromCenter > rMax) { return; }

  // Nested shifted-disk crossfade: full 360° dense coverage >= 11.5 m around feet (exceeding 8 m)
  let horizDist = length(posEN - camEN);
  if (bandId == 0u && horizDist > 8.0 && hExtra.z > mix(1.0, 0.58, smoothstep(8.0, 34.0, horizDist))) { return; }
  if (bandId == 1u) {
    let d0 = length(posEN - (camEN + camFwdEN * (24.0 * 0.52)));
    if (d0 < 15.0 || (d0 < 24.0 && hExtra.z > smoothstep(15.0, 24.0, d0))) { return; }
  }
  if (bandId == 2u) {
    let d1 = length(posEN - (camEN + camFwdEN * (56.0 * 0.52)));
    if (d1 < 44.0 || (d1 < 56.0 && hExtra.z > smoothstep(44.0, 56.0, d1))) { return; }
  }

  let maxRingCheck = min(4u, se.treeCfg.w);
  var foundRing: i32 = -1;
  var fuv = vec2<f32>(0.0);
  for (var rIdx: u32 = 0u; rIdx < maxRingCheck; rIdx = rIdx + 1u) {
    let rm = ringMeta[rIdx];
    let cs = rm.originCellSkirt.z;
    let dx = eastM - rm.originCellSkirt.x;
    let dz = northM - rm.originCellSkirt.y;
    if (abs(dx) <= 31.0 * cs && abs(dz) <= 31.0 * cs) {
      foundRing = i32(rIdx);
      fuv = vec2<f32>(dx / cs + 33.0, dz / cs + 33.0);
      break;
    }
  }
  if (foundRing < 0) { return; }

  let i00 = u32(foundRing) * 4489u + clamp(u32(floor(fuv.y)), 0u, 65u) * 67u + clamp(u32(floor(fuv.x)), 0u, 65u);
  let tx = fract(fuv.x);
  let tz = fract(fuv.y);
  let s4 = mix(mix(bakedSamples[i00], bakedSamples[i00 + 1u], tx), mix(bakedSamples[i00 + 67u], bakedSamples[i00 + 68u], tx), tz);
  let lf = mix(mix(bakedLandforms[i00], bakedLandforms[i00 + 1u], tx), mix(bakedLandforms[i00 + 67u], bakedLandforms[i00 + 68u], tx), tz);
  let n4 = mix(mix(bakedNormals[i00], bakedNormals[i00 + 1u], tx), mix(bakedNormals[i00 + 67u], bakedNormals[i00 + 68u], tx), tz);

  let anchorPos = vec3<f32>(eastM, s4.w, -northM);
  let sight = anchorPos + u.tileRelCam.xyz;
  let camDist = length(sight);
  if (camDist > 170.0) { return; }
  if (camDist > 2.2) {
    let clip = u.viewProj * vec4<f32>(sight, 1.0);
    if (clip.w <= 0.05 || abs(clip.x) > 1.26 * clip.w || abs(clip.y) > 1.26 * clip.w) { return; }
  }

  let elev = clamp(s4.x, 0.0, 1.0);
  let tempK = s4.y;
  let moist = clamp(s4.z, 0.0, 1.0);
  let seaLevel = u.planet.seaLevel;
  let freezingK = u.sunDir.w;
  let hasSea = se.camMeta.y > 0.5 && seaLevel > 0.001;
  let hasFreeze = step(1.0, freezingK);
  let altNorm = clamp((elev - seaLevel) / max(0.01, 1.0 - seaLevel), 0.0, 1.0);
  let trueGroundM = s4.w + (eastM * eastM + northM * northM) * (0.5 / max(u.anchorDir.w, 1000.0));
  let slope = clamp(n4.w, 0.0, 1.0);
  let dT = select(tempK - 273.15, tempK - freezingK, hasFreeze > 0.5);
  let landSnow = tgSnowMask(altNorm, tempK, moist, freezingK, hasFreeze);
  if ((hasSea && trueGroundM < 0.12) || slope > 0.42 || landSnow > 0.48 || lf.x > 0.06) { return; }

  let vegW = smootherstep(0.15, 0.32, moist) * smootherstep(-1.0, 9.0, dT) * (1.0 - smootherstep(0.36, 0.70, altNorm)) * (1.0 - smootherstep(52.0, 74.0, dT)) * (1.0 - smoothstep(0.22, 0.42, slope));
  if (vegW < 0.10 || hExtra.y > clamp(vegW * 1.18, 0.0, 1.0)) { return; }

  // Biome-tuned groundcover: Temperate meadow, Alien tendrils, Savanna plumes, Tropical shoots, Tundra sedge
  let alienFac = clamp(max((u.flora.b - u.flora.g * 0.55) * 1.45, (u.flora.r - u.flora.g * 0.95) * 1.15), 0.0, 1.0);
  let isTundra = dT < 11.0;
  let isTropical = !isTundra && dT >= 25.0 && moist >= 0.48;
  let isSavanna = !isTundra && !isTropical && dT >= 15.0 && moist < 0.44;
  let isAlienTendril = alienFac > 0.28;

  let patchN = 0.5 + 0.5 * sin(eastM * 0.11 + northM * 0.08) * cos(eastM * 0.07 - northM * 0.13);
  let tuftN = 0.5 + 0.5 * sin(eastM * 0.72 + northM * 0.58 + h.z * 3.14);
  let hMix = clamp(0.20 + patchN * 0.46 + tuftN * 0.18 + h.z * 0.16, 0.0, 1.0);
  let sizeMul = clamp(se.env.z, 0.6, 1.6);

  var lenMin: f32 = 0.36; var lenMax: f32 = 0.58; var wScale: f32 = 1.0;
  if (isTundra) { lenMin = 0.18; lenMax = 0.32; wScale = 0.88; }
  else if (isSavanna) { lenMin = 0.48; lenMax = 0.78; wScale = 1.05; }
  else if (isTropical) { lenMin = 0.44; lenMax = 0.68; wScale = 1.65; }
  else if (isAlienTendril) { lenMin = 0.38; lenMax = 0.64; wScale = 0.82; }
  let bladeLen = mix(lenMin, lenMax, hMix) * mix(0.78, 1.16, vegW) * sizeMul;
  let baseW = mix(0.0038, 0.0080, hExtra.x) * wScale * clamp(sizeMul, 0.75, 1.45);
  let aaFloor = camDist * max(max(se.windMeta.y, 0.0007) * 0.28, 0.0002);

  let timeSec = se.env.y;
  let windStr = clamp(se.windMeta.x, 0.0, 1.8);
  let windDir = tgWindDir();
  let windPerp = vec2<f32>(-windDir.y, windDir.x);
  let alongW = dot(posEN, windDir);
  let acrossW = dot(posEN, windPerp);
  let wave0 = sin(alongW * 0.14 - timeSec * (2.4 + windStr * 1.7) + acrossW * 0.05) * 0.5 + 0.5;
  let wave1 = sin(alongW * 0.31 - timeSec * (3.9 + windStr * 2.1) + patchN * 4.2) * 0.5 + 0.5;
  let eddy = cos(acrossW * 0.24 - timeSec * 1.85 + alongW * 0.08) * 0.42;
  let gustImp = tgEvalGustFront(posEN, camEN, windDir, timeSec);
  let idleSway = sin(timeSec * (1.7 + h.x * 1.5) + h.y * 6.28318) * select(0.16, 0.34, isAlienTendril);
  let flexMul = select(select(1.0, 0.62, isTundra), 1.32, isSavanna || isAlienTendril);
  let wVec2 = (windDir * (0.28 + windStr * (0.95 + wave0 * 0.95 + wave1 * 0.55) + gustImp + idleSway) + windPerp * (eddy * (0.35 + windStr * 0.65) + (h.z - 0.5) * 0.52)) * flexMul;
  var bend3 = vec3<f32>(wVec2.x, 0.0, -wVec2.y);

  for (var wi: u32 = 0u; wi < 3u; wi = wi + 1u) {
    let wk = select(select(se.wake0, se.wake1, wi == 1u), se.wake2, wi == 2u);
    if (wk.w > 0.01) {
      let dW = anchorPos - wk.xyz;
      let dH = vec3<f32>(dW.x, 0.0, dW.z);
      let rW = length(dH);
      if (rW > 0.02 && rW < 3.6 && abs(dW.y) < 3.2) { bend3 = bend3 + (dH / rW) * (pow(1.0 - rW / 3.6, 1.8) * wk.w * 3.2); }
    }
  }

  let N = normalize(n4.xyz);
  let bendTan = bend3 - N * dot(bend3, N);
  let bendLen = length(bendTan);
  let T = normalize(cross(select(vec3<f32>(1.0, 0.0, 0.0), vec3<f32>(0.0, 0.0, 1.0), abs(N.x) > 0.8), N));
  let B = normalize(cross(T, N));
  let yaw = h.x * 6.2831853;
  let restSide = normalize(T * cos(yaw) + B * sin(yaw));
  let restQuat = tgQuatFromBasis(N, restSide, normalize(cross(N, restSide)));
  let bendDir = select(restSide, bendTan / max(1e-5, bendLen), bendLen > 1e-4);
  let bend = clamp(bendLen * (0.72 + h.y * 0.45), 0.0, 5.2);
  let bendAxis = normalize(cross(N, bendDir));

  let L = normalize(u.sunDir.xyz);
  let viewDir = normalize(sight);
  let dayFactor = smoothstep(-0.14, 0.28, L.y);
  let atmo = clamp(u.cameraMeta.y, 0.0, 1.0);
  let starTint = mix(vec3<f32>(1.0), u.starColor.rgb, 0.34);
  let skyAmbient = mix(vec3<f32>(0.07, 0.09, 0.13), mix(u.skyHorizon.rgb, u.atmo.rgb, 0.35), dayFactor * atmo);
  let cloudShad = tgCloudShadowFactor(eastM, northM, timeSec, windDir, se.env.x);

  var bladeBaseCol = mix(u.landLow.rgb * vec3<f32>(1.06, 1.08, 0.68), u.flora.rgb * vec3<f32>(1.02, 1.26, 0.72), 0.48 + patchN * 0.34);
  var tipAccentCol = bladeBaseCol * vec3<f32>(1.18, 1.22, 0.74);
  var tipBioGlow = vec3<f32>(0.0);
  if (isTundra) {
    bladeBaseCol = mix(u.flora.rgb * vec3<f32>(0.68, 0.76, 0.74), u.landLow.rgb * vec3<f32>(0.86, 0.78, 0.62), 0.42);
    tipAccentCol = mix(bladeBaseCol * 1.18, u.ice.rgb * 1.12, clamp(0.42 + (11.0 - dT) * 0.045, 0.25, 0.88));
  } else if (isSavanna) {
    bladeBaseCol = mix(u.landLow.rgb * vec3<f32>(1.24, 1.06, 0.56), u.flora.rgb * vec3<f32>(1.18, 1.12, 0.54), 0.35 + patchN * 0.25);
    tipAccentCol = vec3<f32>(1.32, 1.16, 0.62);
  } else if (isTropical) {
    bladeBaseCol = u.flora.rgb * vec3<f32>(0.58, 1.28, 0.62) * (0.86 + patchN * 0.28);
    tipAccentCol = u.flora.rgb * vec3<f32>(0.82, 1.42, 0.68);
  }
  if (isAlienTendril) {
    let xenoTip = mix(vec3<f32>(0.28, 1.22, 1.18), vec3<f32>(0.96, 0.48, 1.24), h.z);
    tipAccentCol = mix(tipAccentCol, xenoTip, alienFac * 0.78);
    tipBioGlow = xenoTip * alienFac * (0.14 + (1.0 - dayFactor) * 0.72);
  }
  bladeBaseCol = bladeBaseCol * (0.84 + h.z * 0.32);

  let ndl = max(0.0, dot(N, L)) * cloudShad;
  let farFade = 1.0 - smoothstep(88.0, 110.0, distFromCenter);
  let isFore = camDist < 32.0;
  let segCount: u32 = select(1u, 2u, isFore);
  let seedThresh = select(0.024, 0.060, isSavanna);
  let isSeed = isFore && vegW > 0.24 && hExtra.x < seedThresh;
  let isFlower = isFore && vegW > 0.28 && hExtra.x >= seedThresh && hExtra.x < seedThresh + 0.005;
  let baseSlot = atomicAdd(&emittedCount, segCount + select(0u, 1u, isSeed || isFlower));
  if (baseSlot >= grassCap) { return; }

  for (var si: u32 = 0u; si < segCount; si = si + 1u) {
    if (baseSlot + si >= grassCap) { break; }
    let mid = select(0.52, select(0.25, 0.75, si == 1u), isFore);
    let arc = tgCircularArc(bend, mid * bladeLen);
    let segPos = anchorPos + N * arc.z + bendDir * arc.y;
    let segQuat = normalize(tgQuatMul(tgQuatAxisAngle(bendAxis, arc.x), restQuat));

    let segLen = select(bladeLen * 0.48, bladeLen * 0.28, isFore);
    let w = max(baseW * select(1.12 * (1.0 + smoothstep(28.0, 105.0, camDist) * 1.45), 1.25 - 0.77 * mid, isFore), aaFloor);
    let above = clamp(arc.z / max(0.20, bladeLen), 0.0, 1.0);
    let backlit = pow(max(0.0, dot(viewDir, L)), 5.0) * smoothstep(0.16, 0.40, above) * select(1.25, 1.55, isTropical || isSavanna) * dayFactor * cloudShad;
    let sheen = sin(arc.x) * sin(arc.x) * mid * (1.0 - smoothstep(0.95, 1.44, arc.x) * 0.55) * select(0.32, 0.52, isTropical) * (0.35 + 0.65 * dayFactor) * cloudShad;
    let tipCol = mix(bladeBaseCol, tipAccentCol, mid * 0.72);
    var lit = tipCol * (0.46 + 0.68 * mid) * (skyAmbient * 0.52 + starTint * (ndl * 0.96 + 0.26 * cloudShad)) +
              tipCol * starTint * vec3<f32>(1.28, 1.32, 0.62) * backlit + mix(skyAmbient, starTint, 0.55) * sheen +
              tipBioGlow * smoothstep(0.45, 0.80, mid);
    tgWriteSplat(baseSlot + si, segPos, 0.105, vec3<f32>(segLen, w, w * 0.46), clamp(0.94 * farFade, 0.0, 1.0), segQuat, tgApplyFogAndCompress(lit, camDist, dayFactor, atmo));
  }

  if ((isSeed || isFlower) && baseSlot + segCount < grassCap) {
    let arc = tgCircularArc(bend, select(1.0, 1.04, isSeed) * bladeLen);
    let tipQuat = normalize(tgQuatMul(tgQuatAxisAngle(bendAxis, arc.x), restQuat));
    let plumeMul = select(1.0, 1.55, isSavanna);
    var tipScale = vec3<f32>(max(0.026 * plumeMul, aaFloor * 1.5), max(0.012 * plumeMul, aaFloor * 1.1), max(0.012 * plumeMul, aaFloor * 1.1));
    var tipAlb = mix(bladeBaseCol, vec3<f32>(1.28, 1.14, 0.70), 0.82);
    var emitGlow: f32 = 0.0;
    if (isFlower) {
      tipScale = vec3<f32>(max(0.022, aaFloor * 1.45), max(0.020, aaFloor * 1.45), max(0.014, aaFloor * 1.15));
      tipAlb = mix(select(vec3<f32>(1.18, 0.88, 0.24), vec3<f32>(0.98, 0.56, 0.92), h.z > 0.55), vec3<f32>(0.36, 1.24, 1.18), alienFac);
      emitGlow = mix(0.18, 0.95, max(alienFac, 1.0 - dayFactor));
    }
    let tipLit = tgApplyFogAndCompress(tipAlb * (skyAmbient * 0.55 + starTint * (ndl * 1.10 + 0.34 * cloudShad)) + tipAlb * emitGlow, camDist, dayFactor, atmo);
    tgWriteSplat(baseSlot + segCount, anchorPos + N * arc.z + bendDir * arc.y, 0.05, tipScale, clamp(0.96 * farFade, 0.0, 1.0), tipQuat, tipLit);
  }
}
