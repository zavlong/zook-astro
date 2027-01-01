// Zook Astro — Procedural 3DGS Near-Field Dispersive Ocean, Breaking Surf & Exotic Liquid Splats (WGSL)
//
// Portions adapted from Gaussian-Splat-Lite (`storm-meadow/sea.js`, `waves.js`,
// `water-simulation/water.js`, Apache-2.0): wave-faceted 3DGS liquid surface (`shapeAmount = 0.14`),
// gravity-capillary dispersive swells + wavelets, seething 3D breaking surf lumps, wind-blown
// sea-spray mist wisps, Worley shallow caustic sparkle, and exotic solvent regimes (Water,
// Ammonia, Hydrocarbon Methane, and Molten Silicate Magma + rising HDR embers).
//
// Concatenated after `samplePlanet.wgsl` + `planetCellNoise.wgsl`. Reuses `terrainEmitBGL` identically.
// Expected dispatch: `wgX = Math.ceil(waterBudget / 64)`, `waterBudget = numWg.x * 64u`.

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

fn wsHash1(n: u32) -> f32 {
  var x = ((n >> 16u) ^ n) * 0x45d9f3bu;
  x = ((x >> 16u) ^ x) * 0x45d9f3bu;
  return f32(((x >> 16u) ^ x) & 0x00ffffffu) / 16777216.0;
}
fn wsHash3(seed: u32) -> vec3<f32> {
  return vec3<f32>(wsHash1(seed * 747796405u + 2891336453u), wsHash1(seed * 277803737u + 1442695041u), wsHash1(seed * 374761393u + 668265263u));
}
fn wsHash2i(ix: i32, iz: i32, seed: u32) -> vec2<f32> {
  let h0 = pcgMixU32((bitcast<u32>(ix) * 0x27d4eb2du) ^ (bitcast<u32>(iz) * 0x165667b1u) ^ (seed * 0x9e3779b9u));
  return vec2<f32>(f32(h0 & 0x00ffffffu), f32(pcgMixU32(h0 ^ 0x85ebca6bu) & 0x00ffffffu)) * (1.0 / 16777216.0);
}
fn wsWrapPhase(ph: f32) -> f32 { return ph - floor(ph * 0.15915494309) * 6.28318530718; }
fn wsRot2(p: vec2<f32>, ang: f32) -> vec2<f32> { let c = cos(ang); let s = sin(ang); return vec2<f32>(p.x * c - p.y * s, p.x * s + p.y * c); }
fn wsWindDir() -> vec2<f32> { let ang = wsHash1(u.planet.planetSeed + 4127u) * 6.283185307; return vec2<f32>(cos(ang), sin(ang)); }
fn wsQuatFromBasis(c0: vec3<f32>, c1: vec3<f32>, c2: vec3<f32>) -> vec4<f32> {
  let tr = c0.x + c1.y + c2.z; var q: vec4<f32>;
  if (tr > 0.0) { let sc = sqrt(max(1e-8, tr + 1.0)) * 2.0; q = vec4<f32>((c1.z - c2.y) / sc, (c2.x - c0.z) / sc, (c0.y - c1.x) / sc, 0.25 * sc); }
  else if (c0.x > c1.y && c0.x > c2.z) { let sc = sqrt(max(1e-8, 1.0 + c0.x - c1.y - c2.z)) * 2.0; q = vec4<f32>(0.25 * sc, (c1.x + c0.y) / sc, (c2.x + c0.z) / sc, (c1.z - c2.y) / sc); }
  else if (c1.y > c2.z) { let sc = sqrt(max(1e-8, 1.0 + c1.y - c0.x - c2.z)) * 2.0; q = vec4<f32>((c1.x + c0.y) / sc, 0.25 * sc, (c2.y + c1.z) / sc, (c2.x - c0.z) / sc); }
  else { let sc = sqrt(max(1e-8, 1.0 + c2.z - c0.x - c1.y)) * 2.0; q = vec4<f32>((c2.x + c0.z) / sc, (c2.y + c1.z) / sc, 0.25 * sc, (c0.y - c1.x) / sc); }
  return normalize(q);
}
fn wsWriteSplat(slot: u32, pos: vec3<f32>, shapeAmt: f32, scaleV: vec3<f32>, alphaV: f32, qIn: vec4<f32>, rgbIn: vec3<f32>) {
  let q = normalize(qIn); let rgb = clamp(rgbIn, vec3<f32>(0.0), vec3<f32>(16.0));
  splatPosShape[slot] = vec4<f32>(pos, shapeAmt);
  splatAttrs[slot] = SplatAttr(vec4<f32>(max(scaleV, vec3<f32>(0.001)), clamp(alphaV, 0.0, 1.0)),
    vec4<u32>(pack2x16float(q.xy), pack2x16float(q.zw), pack2x16float(rgb.rg), pack2x16float(vec2<f32>(rgb.b, 0.0))));
}
fn wsSampleCanopyShadow(eastM: f32, northM: f32) -> f32 {
  if (se.shadowOriginSpan.z <= 1.0) { return 1.0; }
  let suv = (vec2<f32>(eastM, northM) - se.shadowOriginSpan.xy) / max(se.shadowOriginSpan.z, 1.0) + vec2<f32>(0.5);
  let inEdge = smoothstep(0.01, 0.07, suv.x) * smoothstep(0.01, 0.07, suv.y)
             * (1.0 - smoothstep(0.93, 0.99, suv.x)) * (1.0 - smoothstep(0.93, 0.99, suv.y));
  return mix(1.0, clamp(textureSampleLevel(canopyShadowTex, canopyShadowSampler, clamp(suv, vec2<f32>(0.01), vec2<f32>(0.99)), 0.0).r, 0.0, 1.0), inEdge);
}
fn wsApplyHdrFog(litIn: vec3<f32>, camDist: f32, dayFactor: f32, atmo: f32) -> vec3<f32> {
  let pressureBar = max(0.0, u.cameraMeta.z);
  let fogDensity = smoothstep(0.005, 0.12, pressureBar) * clamp(atmo * 0.92 + clamp(log2(1.0 + pressureBar) * 0.22, 0.0, 0.55), 0.0, 0.98);
  let expFogT = clamp((1.0 - exp(-camDist * (2.5 / max(u.extra.x, 1200.0)))) * fogDensity, 0.0, 0.96);
  let atmoFogColor = mix(vec3<f32>(0.016, 0.026, 0.058), u.skyHorizon.rgb * 1.12, dayFactor) * (0.30 + 0.70 * dayFactor);
  return clamp(mix(max(litIn, vec3<f32>(0.0)), atmoFogColor, expFogT), vec3<f32>(0.0), vec3<f32>(16.0));
}
fn wsWorley2D(p: vec2<f32>, seed: u32) -> f32 {
  let cell = floor(p); let frac = p - cell; let bx = i32(cell.x); let bz = i32(cell.y);
  var minD: f32 = 8.0;
  for (var dz: i32 = -1; dz <= 1; dz = dz + 1) {
    for (var dx: i32 = -1; dx <= 1; dx = dx + 1) {
      let d = vec2<f32>(f32(dx), f32(dz)) + wsHash2i(bx + dx, bz + dz, seed) * 0.72 + vec2<f32>(0.14) - frac;
      minD = min(minD, dot(d, d));
    }
  }
  return sqrt(minD);
}
fn wsBedCaustics(xz: vec2<f32>, slopeEN: vec2<f32>, depthM: f32, tSec: f32, seed: u32) -> f32 {
  let pushed = xz + slopeEN * (clamp(depthM * 0.28, 0.08, 1.85) * 2.4);
  let c1 = pow(min(1.0, wsWorley2D(wsRot2(pushed, 0.42) * 0.74 + vec2<f32>(3.7, tSec * 0.24), seed + 19001u) * 1.5), 1.45);
  let c2 = pow(min(1.0, wsWorley2D(wsRot2(pushed, 2.08) * 1.14 + vec2<f32>(11.3, tSec * 0.38), seed + 19333u) * 1.5), 1.45);
  return max(0.0, min(c1, c2) - 0.09) * 2.9 * clamp(depthM / 0.85, 0.25, 1.45);
}
fn wsOmega(k: f32, gEff: f32, sigmaRho: f32) -> f32 { return sqrt(max(1e-5, gEff * k + sigmaRho * k * k * k)); }

struct WsWaveOut { waveH: f32, gradW: vec2<f32>, crest: f32, flowW: vec2<f32>, groupMod: f32, };

// Phase-locked with `terrainWater.wgsl`: 2 gravity swell bands + 6 rotated capillary wavelets.
fn wsEvalWaves(wPos: vec2<f32>, tSec: f32, gEff: f32, sigmaRho: f32, ampScale: f32, camDist: f32) -> WsWaveOut {
  var waveH: f32 = 0.0; var gradW = vec2<f32>(0.0); var crest: f32 = 0.0; var flowW = vec2<f32>(0.0, 0.35);
  let gc0 = wPos - vec2<f32>(0.0, (0.5 * wsOmega(0.145, gEff, sigmaRho) / 0.145) * tSec);
  let gSig0 = sin(gc0.x * 0.023 + gc0.y * 0.017 + 0.6) * cos(gc0.x * 0.015 - gc0.y * 0.021 + 1.9);
  let gc1 = wPos - vec2<f32>(0.0, (0.5 * wsOmega(0.52, gEff, sigmaRho) / 0.52) * tSec);
  let gSig1 = sin(gc1.x * 0.068 - gc1.y * 0.052 + 2.4) * cos(gc1.x * 0.049 + gc1.y * 0.061 + 0.8);

  var k0 = array<f32, 3>(0.1083, 0.1532, 0.2027);
  var ang0 = array<f32, 3>(0.07, -0.34, 0.43);
  var wt0 = array<f32, 3>(0.46, 0.32, 0.22);
  var ph0 = array<f32, 3>(0.4, 2.1, 4.3);
  let a0 = 0.92 * ampScale * (0.58 + 0.42 * gSig0);
  for (var i: u32 = 0u; i < 3u; i = i + 1u) {
    let k = k0[i]; let dir = vec2<f32>(sin(ang0[i]), cos(ang0[i]));
    let ph = wsWrapPhase(dot(wPos, dir) * k - wsOmega(k, gEff, sigmaRho) * tSec + ph0[i]);
    let s = sin(ph); let c = cos(ph); let amp = a0 * wt0[i];
    waveH = waveH + amp * (s + 0.20 * (s * s - 0.5));
    gradW = gradW + dir * (amp * k * c * (1.0 + 0.40 * s));
    flowW = flowW + dir * (amp * s * 0.65);
    crest = crest + amp * (s + 0.35 * (s * s - c * c)) * 0.68;
  }

  var k1 = array<f32, 3>(0.359, 0.5325, 0.7953);
  var ang1 = array<f32, 3>(-0.21, 0.52, -0.68);
  var wt1 = array<f32, 3>(0.44, 0.33, 0.23);
  var ph1 = array<f32, 3>(1.1, 3.6, 5.2);
  let a1 = 0.34 * ampScale * (0.54 + 0.46 * gSig1);
  for (var j: u32 = 0u; j < 3u; j = j + 1u) {
    let k = k1[j]; let dir = vec2<f32>(sin(ang1[j]), cos(ang1[j]));
    let ph = wsWrapPhase(dot(wPos, dir) * k - wsOmega(k, gEff, sigmaRho) * tSec + ph1[j]);
    let s = sin(ph); let c = cos(ph); let amp = a1 * wt1[j];
    waveH = waveH + amp * (s + 0.22 * (s * s - 0.5));
    gradW = gradW + dir * (amp * k * c * (1.0 + 0.44 * s));
    flowW = flowW + dir * (amp * s * 0.45);
    crest = crest + amp * (s + 0.35 * (s * s - c * c)) * 1.15;
  }

  var capK = array<f32, 6>(1.85, 2.92, 4.65, 7.39, 12.08, 20.27);
  var capAmp = array<f32, 6>(0.056, 0.036, 0.022, 0.013, 0.0075, 0.0042);
  var capAng = array<f32, 6>(0.58, 2.674, 4.769, 1.31, 3.404, 5.499);
  var capPh = array<f32, 6>(0.7, 2.4, 4.1, 1.3, 3.8, 5.5);
  let warpP = wPos + vec2<f32>(gSig0 * 0.45 + gSig1 * 0.22, gSig1 * 0.38 - gSig0 * 0.25);
  for (var ci: u32 = 0u; ci < 6u; ci = ci + 1u) {
    let k = capK[ci]; let lambda = 6.2831853 / k;
    let dFade = 1.0 - smoothstep(14.0 * lambda, 64.0 * lambda, camDist);
    if (dFade > 0.01) {
      let dir = vec2<f32>(cos(capAng[ci]), sin(capAng[ci]));
      let w = wsOmega(k, gEff, sigmaRho);
      let pkCoord = dot(warpP, vec2<f32>(-dir.y, dir.x)) * (k * 0.28) + dot(warpP, dir) * (k * 0.14) - tSec * (0.05 * w);
      let amp = capAmp[ci] * ampScale * (0.55 + 0.45 * sin(wsWrapPhase(pkCoord + capPh[ci] * 2.1))) * dFade;
      let ph = wsWrapPhase(dot(warpP, dir) * k - w * tSec + capPh[ci]);
      let s = sin(ph);
      waveH = waveH + amp * s;
      gradW = gradW + dir * (amp * k * cos(ph));
      crest = crest + amp * s * 1.8;
    }
  }
  return WsWaveOut(waveH, gradW, crest, flowW, clamp(0.5 + 0.5 * (gSig0 * 0.65 + gSig1 * 0.35), 0.0, 1.0));
}

// Multi-scale seething surf foam cover & 3D lump height (`water.js` `surf()`).
fn wsSurfLumps(posEN: vec2<f32>, rise: f32, amount: f32, seed: u32) -> vec2<f32> {
  let p0 = wsRot2(posEN, 0.5) * 0.62;
  let p1 = wsRot2(posEN, 1.7) * 1.25 + vec2<f32>(3.3, 1.9);
  let p2 = wsRot2(posEN, 2.9) * 2.40 + vec2<f32>(7.1, 5.4);
  let n0 = abs(noise3D(vec3<f32>(p0.x, rise * 0.55, p0.y), seed + 21011u) * 2.0 - 1.0);
  let n1 = abs(noise3D(vec3<f32>(p1.x, rise * 0.90, p1.y), seed + 21407u) * 2.0 - 1.0);
  let n2 = abs(noise3D(vec3<f32>(p2.x, rise * 1.35, p2.y), seed + 21803u) * 2.0 - 1.0);
  let body = min(amount * 1.35 - 0.02, amount * 0.75 + 0.20) - (n0 + n1 * 0.70 + n2 * 0.35) * 0.53;
  let cover = smoothstep(0.0, 0.38, body) * (0.60 + 0.40 * smoothstep(0.18, 0.95, body));
  return vec2<f32>(cover, cover * (0.25 + 0.75 * min(1.0, n0 * 0.55 + n1 * 0.35 + n2 * 0.22)));
}

@compute @workgroup_size(64, 1, 1)
fn cs_emit_water_splats(
  @builtin(global_invocation_id) gid: vec3<u32>,
  @builtin(num_workgroups) numWg: vec3<u32>
) {
  if (se.camMeta.y < 0.5 || u.planet.seaLevel <= 0.001 || se.camMeta.w > 0.5) { return; }
  let waterBudget = numWg.x * 64u;
  let tid = gid.y * 2097152u + gid.x;
  if (tid >= waterBudget || waterBudget == 0u || atomicLoad(&emittedCount) >= se.counts.x) { return; }
  let isMolten = se.camMeta.z > 0.5;
  if (u.cameraMeta.x < -1.5 && !isMolten) { return; }

  let rawFwd = unpack2x16float(se.extraCounts.w);
  let fwdLen = length(rawFwd);
  let camFwdEN = select(vec2<f32>(0.0), rawFwd / fwdLen, fwdLen > 0.05);

  // 3 forward-biased distance bands across 0..160 m (world-snapped -> zero swimming)
  let bucket20 = tid % 20u; let grp = tid / 20u;
  var bandId: u32 = 2u; var localIdx: u32 = 0u;
  var bandN: u32 = max(1u, (waterBudget / 20u) * 4u); var rMax: f32 = 158.0;
  if (bucket20 < 9u) { bandId = 0u; localIdx = grp * 9u + bucket20; bandN = max(1u, (waterBudget / 20u) * 9u); rMax = 30.0; }
  else if (bucket20 < 16u) { bandId = 1u; localIdx = grp * 7u + (bucket20 - 9u); bandN = max(1u, (waterBudget / 20u) * 7u); rMax = 78.0; }
  else { localIdx = grp * 4u + (bucket20 - 16u); }

  let sideG = max(4u, u32(floor(sqrt(f32(bandN)))));
  if (localIdx >= sideG * sideG) { return; }
  let stepM = (rMax * 2.04) / f32(sideG);
  let camEN = vec2<f32>(-u.tileRelCam.x, u.tileRelCam.z);
  let centerEN = camEN + camFwdEN * (rMax * 0.48);
  let halfG = i32(sideG / 2u);
  let ix = i32(floor(centerEN.x / stepM)) - halfG + i32(localIdx % sideG);
  let iz = i32(floor(centerEN.y / stepM)) - halfG + i32(localIdx / sideG);

  let seed = u.planet.planetSeed;
  let cellSeed = (bitcast<u32>(ix) * 73856093u) ^ (bitcast<u32>(iz) * 19349663u) ^ (bandId * 83492791u) ^ (seed + 9103u);
  let h = wsHash3(cellSeed + 23u); let h2 = wsHash3(cellSeed + 1091u);
  let eastM = (f32(ix) + 0.08 + h.x * 0.84) * stepM;
  let northM = (f32(iz) + 0.08 + h.y * 0.84) * stepM;
  let posEN = vec2<f32>(eastM, northM);
  let distCenter = length(posEN - centerEN);
  if (distCenter > rMax) { return; }

  if (bandId == 0u && distCenter > 18.0 && h2.z > 1.0 - smoothstep(18.0, 30.0, distCenter)) { return; }
  if (bandId == 1u) {
    let keep1 = smoothstep(16.0, 28.0, length(posEN - (camEN + camFwdEN * 14.4))) * (1.0 - smoothstep(54.0, 78.0, distCenter));
    if (keep1 <= 0.001 || h2.z > keep1) { return; }
  }
  if (bandId == 2u) {
    let keep2 = smoothstep(50.0, 72.0, length(posEN - (camEN + camFwdEN * 37.44))) * (1.0 - smoothstep(122.0, 158.0, distCenter));
    if (keep2 <= 0.001 || h2.z > keep2) { return; }
  }

  // Anchor to Clipmap Rings 0..3 (works in both Full & Hybrid 3DGS modes)
  let maxRingCheck = select(4u, min(4u, se.treeCfg.w), se.treeCfg.w > 0u);
  var foundRing: i32 = -1; var fuv = vec2<f32>(0.0);
  for (var rIdx: u32 = 0u; rIdx < maxRingCheck; rIdx = rIdx + 1u) {
    let rm = ringMeta[rIdx]; let cs = rm.originCellSkirt.z;
    let dx = eastM - rm.originCellSkirt.x; let dz = northM - rm.originCellSkirt.y;
    if (abs(dx) <= 31.0 * cs && abs(dz) <= 31.0 * cs) {
      foundRing = i32(rIdx); fuv = vec2<f32>(dx / cs + 33.0, dz / cs + 33.0); break;
    }
  }
  if (foundRing < 0) { return; }

  let i00 = u32(foundRing) * 4489u + clamp(u32(floor(fuv.y)), 0u, 65u) * 67u + clamp(u32(floor(fuv.x)), 0u, 65u);
  let tx = fract(fuv.x); let tz = fract(fuv.y);
  let s4 = mix(mix(bakedSamples[i00], bakedSamples[i00 + 1u], tx), mix(bakedSamples[i00 + 67u], bakedSamples[i00 + 68u], tx), tz);
  let lf = mix(mix(bakedLandforms[i00], bakedLandforms[i00 + 1u], tx), mix(bakedLandforms[i00 + 67u], bakedLandforms[i00 + 68u], tx), tz);
  let n4 = mix(mix(bakedNormals[i00], bakedNormals[i00 + 1u], tx), mix(bakedNormals[i00 + 67u], bakedNormals[i00 + 68u], tx), tz);

  let curDrop = (eastM * eastM + northM * northM) * (0.5 / max(u.anchorDir.w, 1000.0));
  let seaY = -curDrop;
  let trueGroundM = s4.w + curDrop;
  if (trueGroundM > 0.35) { return; }

  let depthM = max(0.0, -trueGroundM);
  let freezingK = u.sunDir.w;
  let seaIceMask = (1.0 - smootherstep(freezingK - 9.5, freezingK - 5.5, s4.y)) * step(1.0, freezingK) * select(1.0, 0.0, isMolten);
  if (seaIceMask > 0.86) { return; }

  let baseSight = vec3<f32>(eastM, seaY, -northM) + u.tileRelCam.xyz;
  let camDist = length(baseSight);
  if (camDist > 162.0) { return; }
  if (camDist > 3.0) {
    let clip = u.viewProj * vec4<f32>(baseSight, 1.0);
    if (clip.w <= 0.08 || abs(clip.x) > 1.32 * clip.w || abs(clip.y) > 1.32 * clip.w) { return; }
  }

  let L = normalize(u.sunDir.xyz);
  let dayFactor = smoothstep(-0.14, 0.28, L.y); let atmo = clamp(u.cameraMeta.y, 0.0, 1.0);
  let starTint = mix(vec3<f32>(1.0), u.starColor.rgb, 0.34);
  let skyReflect = mix(vec3<f32>(0.03, 0.05, 0.10), mix(u.atmo.rgb * vec3<f32>(0.42, 0.68, 1.08), u.skyHorizon.rgb * 0.72, 0.24), dayFactor * max(0.25, atmo));
  let wind2 = wsWindDir(); let side2 = vec2<f32>(-wind2.y, wind2.x);
  let windStr = clamp(se.windMeta.x, 0.0, 1.8); let timeSec = se.env.y;
  let sizeMul = clamp(se.env.z, 0.6, 1.6);
  let aaFloor = camDist * max(max(se.windMeta.y, 0.0006) * 0.28, 0.00022);
  let outerFade = 1.0 - smoothstep(118.0, 160.0, camDist);
  let canopySh = wsSampleCanopyShadow(eastM, northM);

  // ── Exotic Regime 4: Molten Silicate Magma Convection Ribbons + Rising Glowing Embers ──
  if (isMolten) {
    let mt = timeSec * 0.16; let lp = u.east.xyz * eastM + u.north.xyz * northM;
    let m1 = noise3DPlanetCell(splitPlanetCell(u.anchorCell.xyz, u.anchorFrac.xyz, lp + vec3<f32>(mt * 25.6, 0.0, -mt * 20.48), 6u), seed + 15013u);
    let m2 = noise3DPlanetCell(splitPlanetCell(u.anchorCell.xyz, u.anchorFrac.xyz, lp + vec3<f32>(-mt * 16.0, mt * 6.4, mt * 12.8), 5u), seed + 15401u);
    let crack = clamp((1.0 - smootherstep(0.0, 0.18, abs(m1 * 0.65 + m2 * 0.35 - 0.5))) + lf.x * 0.45, 0.0, 1.0);
    let lavaH = (m1 - 0.5) * 0.34 * clamp(depthM / 4.0, 0.0, 1.0);
    let emitEmber = crack > 0.45 && camDist < 85.0 && h2.x > 0.68;
    let slot0 = atomicAdd(&emittedCount, select(1u, 2u, emitEmber));
    if (slot0 >= se.counts.x) { return; }

    let flowAng = atan2(wind2.y, wind2.x) + (m2 - 0.5) * 1.4;
    let ax = vec3<f32>(cos(flowAng), 0.0, -sin(flowAng));
    let qL = wsQuatFromBasis(ax, vec3<f32>(0.0, 1.0, 0.0), normalize(cross(ax, vec3<f32>(0.0, 1.0, 0.0))));
    let rad = max(stepM * 0.86 * sizeMul, aaFloor * 1.2);
    let lavaCol = mix(vec3<f32>(0.10, 0.06, 0.055), mix(vec3<f32>(2.85, 0.72, 0.08), vec3<f32>(5.4, 2.5, 0.45), smoothstep(0.45, 0.95, crack)), crack);
    wsWriteSplat(slot0, vec3<f32>(eastM, seaY + lavaH + 0.04, -northM), 0.25, vec3<f32>(rad * (1.2 + crack * 0.65), max(0.04, rad * 0.14), rad * 0.78),
      clamp(0.86 * smoothstep(0.28, -0.25, trueGroundM) * outerFade, 0.0, 0.92), qL, wsApplyHdrFog(lavaCol, camDist, dayFactor, atmo));

    if (emitEmber && slot0 + 1u < se.counts.x) {
      let cycle = fract(timeSec * (0.16 + h.z * 0.14) + h2.y);
      let driftEN = wind2 * (cycle * (1.8 + windStr * 2.2)) + side2 * (sin(timeSec * 2.8 + h.x * 6.283) * 0.45);
      let emberPos = vec3<f32>(eastM + driftEN.x, seaY + lavaH + 0.28 + cycle * (2.6 + h.z * 2.4), -(northM + driftEN.y));
      let eRad = max(mix(0.022, 0.065, h.z) * sizeMul, aaFloor * 1.15);
      let eCol = mix(vec3<f32>(4.2, 1.15, 0.14), vec3<f32>(6.8, 3.2, 0.55), h2.z) * (0.75 + 0.45 * sin(timeSec * 9.0 + h.x * 40.0));
      let eFade = sin(cycle * 3.14159265) * (1.0 - smoothstep(55.0, 85.0, camDist));
      wsWriteSplat(slot0 + 1u, emberPos, 0.0, vec3<f32>(eRad * 0.9, eRad * 1.85, eRad * 0.9), clamp(0.88 * eFade, 0.0, 0.92), vec4<f32>(0.0, 0.0, 0.0, 1.0), wsApplyHdrFog(eCol, camDist, dayFactor, atmo));
    }
    return;
  }

  // Solvent classification: Water / Ammonia / Hydrocarbon Methane
  let isMethane = (freezingK > 1.0) && (freezingK < 120.0);
  let isAmmonia = (freezingK >= 120.0) && (freezingK < 230.0);
  let gEff = clamp(u.planet.gravity, 0.12, 4.0) * 9.81;
  let sigmaRho = select(select(7.3e-5, 4.2e-5, isAmmonia), 2.8e-5, isMethane);
  let ampScale = select(select(1.0, 0.85, isAmmonia), 0.52, isMethane) * (0.85 + windStr * 0.25);
  let depthDamp = clamp(depthM / 6.5, 0.0, 1.0) * (1.0 - seaIceMask);

  let wf = wsEvalWaves(vec2<f32>(dot(posEN, side2), dot(posEN, wind2)), timeSec, gEff, sigmaRho, ampScale * (0.24 + 0.76 * depthDamp), camDist);
  var wakeBoost: f32 = 0.0; var wakeWave: f32 = 0.0;
  for (var wi: u32 = 0u; wi < 3u; wi = wi + 1u) {
    let wk = select(select(se.wake0, se.wake1, wi == 1u), se.wake2, wi == 2u);
    if (wk.w > 0.02) {
      let rW = length(vec2<f32>(eastM - wk.x, northM + wk.z));
      if (rW < 4.5) {
        let envW = (1.0 - rW / 4.5) * wk.w;
        wakeWave = wakeWave + sin(rW * 5.2 - timeSec * 5.5) * 0.09 * envW;
        wakeBoost = max(wakeBoost, envW * 0.75);
      }
    }
  }

  let waveH = wf.waveH * depthDamp + wakeWave;
  let gradEN = side2 * wf.gradW.x + wind2 * wf.gradW.y;
  let facet = normalize(vec3<f32>(-gradEN.x * (1.0 - seaIceMask), 1.0, gradEN.y * (1.0 - seaIceMask)));

  let swashPh = wsWrapPhase(dot(posEN, vec2<f32>(0.24, 0.19)) + (h.x - 0.5) * 0.4);
  let swashCycle = 0.5 + 0.5 * sin(depthM * 3.1 - timeSec * 2.25 + swashPh);
  let shoreSurfW = (1.0 - smoothstep(0.08, 0.65, depthM)) * smoothstep(0.18, -0.02, trueGroundM - swashCycle * 0.20);
  let openBreak = smoothstep(0.50, 0.90, wf.crest - wf.gradW.y * 0.18 + (wf.groupMod - 0.5) * 0.28) * depthDamp * select(1.0, 0.34, isMethane);
  let beaten = clamp(max(shoreSurfW * (0.48 + 0.52 * swashCycle), openBreak) + wakeBoost, 0.0, 1.0) * (1.0 - seaIceMask);

  var surfOut = vec2<f32>(0.0);
  if (beaten > 0.14) { surfOut = wsSurfLumps(posEN - wind2 * (timeSec * 0.85), timeSec * 0.38, beaten, seed); }
  let emitSurface = trueGroundM <= 0.14;
  let emitFoam = surfOut.x > 0.34 && camDist < 110.0;
  let emitSpray = emitFoam && beaten > 0.38 && camDist < 72.0 && h2.x > select(0.68, 0.86, isMethane);
  let totalSlots = select(0u, 1u, emitSurface) + select(0u, 1u, emitFoam) + select(0u, 1u, emitSpray);
  if (totalSlots == 0u) { return; }

  let baseSlot = atomicAdd(&emittedCount, totalSlots);
  if (baseSlot >= se.counts.x) { return; }
  var curSlot = baseSlot;

  let surfPos = vec3<f32>(eastM, seaY + waveH + smoothstep(0.45, -0.05, trueGroundM) * 0.04, -northM);
  let V = normalize(-(surfPos + u.tileRelCam.xyz)); let ray = -V;
  let ndl = max(0.0, dot(facet, L)) * canopySh; let ndv = max(0.0, dot(facet, V));
  let ambient = mix(vec3<f32>(0.07, 0.085, 0.13), skyReflect, 0.55) * (0.58 + 0.42 * canopySh);

  let deepCol = select(select(u.oceanDeep.rgb * vec3<f32>(0.36, 0.62, 1.06), mix(u.oceanDeep.rgb, vec3<f32>(0.05, 0.14, 0.38), 0.55), isAmmonia),
    mix(u.oceanDeep.rgb, vec3<f32>(0.08, 0.045, 0.018), 0.55), isMethane);
  let shallowCol = select(select(u.oceanShallow.rgb * vec3<f32>(0.42, 1.08, 1.04), mix(u.oceanShallow.rgb, vec3<f32>(0.12, 0.48, 0.68), 0.55), isAmmonia),
    mix(u.oceanShallow.rgb, vec3<f32>(0.36, 0.20, 0.06), 0.52), isMethane);
  let sssTint = select(select(vec3<f32>(0.05, 0.74, 0.64),
    vec3<f32>(0.12, 0.48, 0.80), isAmmonia), vec3<f32>(0.54, 0.25, 0.05), isMethane);
  let foamTint = select(select(mix(u.ice.rgb, vec3<f32>(0.97, 0.99, 1.0), 0.72), vec3<f32>(0.78, 0.92, 0.99), isAmmonia),
    vec3<f32>(0.74, 0.55, 0.32), isMethane);

  // ── Layer A: 3DGS Wave-Faceted Liquid Surface (`shapeAmount = 0.14`) ──
  if (emitSurface && curSlot < se.counts.x) {
    let thin = smoothstep(-0.4, 1.0, waveH + wf.crest) * depthDamp;
    let backLit = pow(max(0.0, dot(V, -L)), 2.6) * 0.72 + 0.28;
    let bodyCol = mix(mix(deepCol, shallowCol, exp(-depthM * 0.065)), sssTint, thin * (0.44 + 0.44 * backLit));
    var litS = bodyCol * (ambient * 0.42 + starTint * (ndl * 0.96 + thin * backLit * 0.48 * dayFactor));
    if (depthM < 12.0 && camDist < 140.0) {
      let cVal = wsBedCaustics(posEN, gradEN, depthM, timeSec, seed);
      let cW = smoothstep(0.04, 0.65, depthM) * (1.0 - smoothstep(4.5, 12.0, depthM)) * exp(-depthM * 0.16) * dayFactor * canopySh;
      let cCol = select(select(vec3<f32>(0.62, 1.08, 0.98), vec3<f32>(0.50, 0.90, 1.15), isAmmonia), vec3<f32>(0.94, 0.64, 0.26), isMethane);
      litS = litS + cCol * starTint * (cVal * cW * select(0.62, 0.28, isMethane));
    }
    let f0 = select(0.02, 0.052, isMethane);
    let fresnel = f0 + (1.0 - f0) * pow(1.0 - ndv, 5.0);
    litS = mix(litS, skyReflect * 1.14, clamp(fresnel * 0.52, 0.0, 0.54));
    let ndh = max(0.0, dot(facet, normalize(L + V)));
    let glint = pow(ndh, select(190.0, 260.0, isMethane)) * 2.2 + pow(max(0.0, dot(reflect(ray, facet), L)), 38.0) * 0.65;
    litS = litS / (vec3<f32>(0.88) + litS * 0.28) + select(starTint, starTint * vec3<f32>(1.24, 0.88, 0.42), isMethane) * (glint * dayFactor * canopySh);

    let flowEN = side2 * wf.flowW.x + wind2 * wf.flowW.y; let fLen = length(flowEN);
    let fDir3 = normalize(vec3<f32>(select(wind2.x, flowEN.x / fLen, fLen > 0.02), 0.0, -select(wind2.y, flowEN.y / fLen, fLen > 0.02)));
    let tanX = normalize(fDir3 - facet * dot(fDir3, facet));
    let qSurf = wsQuatFromBasis(tanX, facet, normalize(cross(tanX, facet)));
    let baseRad = max(stepM * 0.54 * sizeMul * min(1.50, 1.0 + length(gradEN) * 0.36), aaFloor * 1.15);
    let stretch = clamp(0.18 + fLen * 0.35 + surfOut.x * 0.45, 0.0, 0.75);
    let surfAlpha = clamp(mix(0.18, 0.46, max(fresnel, 1.0 - exp(-depthM * 0.22))) * smoothstep(0.14, -0.35, trueGroundM) * outerFade * (1.0 - seaIceMask * 0.7), 0.0, 0.46);
    wsWriteSplat(curSlot, surfPos, 0.14, vec3<f32>(baseRad * (1.0 + stretch), max(0.024, baseRad * 0.13), baseRad * (1.0 - stretch * 0.18)), surfAlpha, qSurf, wsApplyHdrFog(litS, camDist, dayFactor, atmo));
    curSlot = curSlot + 1u;
  }

  // ── Layer B1: Seething 3D Breaking Surf & Whitecap Foam Lumps ──
  if (emitFoam && curSlot < se.counts.x) {
    let slopeN = normalize(mix(facet, normalize(n4.xyz), shoreSurfW * 0.45));
    let riseM = (0.05 + surfOut.y * (0.14 + beaten * 0.28)) * select(1.0, 0.55, isMethane);
    let foamPos = surfPos + slopeN * riseM + vec3<f32>(wind2.x, 0.0, -wind2.y) * (surfOut.y * 0.12);
    let foamRad = max(clamp(stepM * 0.34, 0.05, 0.36) * (0.68 + h.z * 0.64) * sizeMul, aaFloor * 1.15);
    let wAxis = normalize(vec3<f32>(wind2.x, 0.0, -wind2.y));
    let wProj = wAxis - slopeN * dot(wAxis, slopeN);
    let wT = select(normalize(cross(vec3<f32>(0.0, 1.0, 0.0), slopeN)), normalize(wProj), dot(wProj, wProj) > 1e-4);
    let qFoam = wsQuatFromBasis(wT, slopeN, normalize(cross(wT, slopeN)));
    let scFoam = vec3<f32>(foamRad * mix(1.35, 2.35, openBreak * 0.75 + h2.y * 0.25), foamRad * (0.36 + surfOut.y * 0.34), foamRad * (0.82 + h.x * 0.34));
    let foamLit = mix(shallowCol, foamTint, smoothstep(0.22, 0.82, surfOut.y)) * (0.86 + surfOut.y * 0.32 + pow(h2.y, 3.0) * 0.35) * (ambient * 0.58 + starTint * (0.28 + 1.08 * ndl));
    let fAlpha = clamp(surfOut.x * mix(0.36, 0.62, beaten) * (1.0 - smoothstep(78.0, 110.0, camDist)) * outerFade * select(1.0, 0.58, isMethane), 0.0, 0.62);
    wsWriteSplat(curSlot, foamPos, 0.12, scFoam, fAlpha, qFoam, wsApplyHdrFog(foamLit, camDist, dayFactor, atmo));
    curSlot = curSlot + 1u;
  }

  // ── Layer B2: Wind-Blown Sea-Spray Mist Wisps ──
  if (emitSpray && curSlot < se.counts.x) {
    let spCycle = fract(timeSec * (0.42 + h.z * 0.35) + h2.y);
    let sprayRun = wind2 * (spCycle * (0.85 + windStr * 1.65)) + side2 * ((h.x - 0.5) * 0.55);
    let sprayPos = surfPos + vec3<f32>(sprayRun.x, 0.18 + spCycle * (0.55 + windStr * 0.55 + beaten * 0.45), -sprayRun.y);
    let spDir = normalize(vec3<f32>(wind2.x, 0.24, -wind2.y));
    let spSide = normalize(cross(spDir, vec3<f32>(0.0, 1.0, 0.0)));
    let qSpray = wsQuatFromBasis(spDir, normalize(cross(spSide, spDir)), spSide);
    let spW = max(clamp(stepM * 0.62, 0.14, 0.95) * (0.8 + spCycle * 0.65) * sizeMul, aaFloor * 1.25);
    let fwdGlow = pow(max(0.0, dot(normalize(sprayPos + u.tileRelCam.xyz), L)), 5.0) * 1.35 * dayFactor * canopySh;
    let sprayLit = foamTint * (ambient * 0.62 + starTint * (0.55 * dayFactor * canopySh + fwdGlow));
    let spAlpha = clamp(mix(0.07, 0.21, beaten * surfOut.x) * sin(spCycle * 3.14159265) * (1.0 - smoothstep(46.0, 72.0, camDist)), 0.0, 0.22);
    wsWriteSplat(curSlot, sprayPos, 0.0, vec3<f32>(spW * (2.4 + windStr * 1.15), spW * 0.48, spW * 0.88), spAlpha, qSpray, wsApplyHdrFog(sprayLit, camDist, dayFactor, atmo));
  }
}
