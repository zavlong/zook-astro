// Zook Astro — Procedural 3DGS Breaking Surf Foam, Sea-Spray Mist & Magma Splats (WGSL)
//
//   - 2-band spectral wave sampling (`stormWavesTex`/`stormSlopesTex`) locked 1:1 to `terrainWater.wgsl`
//   - Breaking 3D shoreline surf foam (Layer B1), sea-spray mist (Layer B2),
//     floating algal mats / Sargassum fronds / gas bladders (Layer C), and magma + HDR embers.
//
// Concatenated after `samplePlanet.wgsl` + `planetCellNoise.wgsl` + `terrainWindField.wgsl` + `terrainStormMaps.wgsl` + `envLight(2)`.
// Expected dispatch: `wgX = Math.ceil(waterBudget / 64)`, `waterBudget = numWg.x * 64u`.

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

const TW_WAVE_CYCLES: f32 = 12.0;

fn wsHash1(n: u32) -> f32 {
  var x = ((n >> 16u) ^ n) * 0x45d9f3bu;
  x = ((x >> 16u) ^ x) * 0x45d9f3bu;
  return f32(((x >> 16u) ^ x) & 0x00ffffffu) / 16777216.0;
}
fn wsHash3(seed: u32) -> vec3<f32> {
  return vec3<f32>(wsHash1(seed * 747796405u + 2891336453u), wsHash1(seed * 277803737u + 1442695041u), wsHash1(seed * 374761393u + 668265263u));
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
fn wsSampleCityMask(eastM: f32, northM: f32) -> vec4<f32> {
  if (se.cityMaskOriginSpan.w < 0.5) { return vec4<f32>(0.0); }
  let uv = (vec2<f32>(eastM, northM) - se.cityMaskOriginSpan.xy) / max(se.cityMaskOriginSpan.z, 1.0) + vec2<f32>(0.5);
  if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) { return vec4<f32>(0.0); }
  return textureSampleLevel(cityMaskTex, canopyShadowSampler, uv, 0.0);
}
fn wsApplyHdrFog(litIn: vec3<f32>, camDist: f32, dayFactor: f32, atmo: f32) -> vec3<f32> {
  let pressureBar = max(0.0, u.cameraMeta.z);
  let fogDensity = smoothstep(0.005, 0.12, pressureBar) * clamp(atmo * 0.92 + clamp(log2(1.0 + pressureBar) * 0.22, 0.0, 0.55), 0.0, 0.98);
  let expFogT = clamp((1.0 - exp(-camDist * (2.5 / max(u.extra.x, 1200.0)))) * fogDensity, 0.0, 0.96);
  let atmoFogColor = mix(vec3<f32>(0.016, 0.026, 0.058), u.skyHorizon.rgb * 1.12, dayFactor) * (0.30 + 0.70 * dayFactor) + u.auroraLight.rgb * (0.14 * (1.0 - dayFactor));
  return clamp(mix(max(litIn, vec3<f32>(0.0)), atmoFogColor, expFogT), vec3<f32>(0.0), vec3<f32>(16.0));
}

struct WsWaveOut { waveH: f32, gradW: vec2<f32>, crest: f32, };

// Exact 1:1 spectral wave-packet bands locked to `terrainWater.wgsl` (`stormWavesTex`/`stormSlopesTex`).
fn wsSeaBandSample(p: vec2<f32>, span: f32, height: f32, offset: vec2<f32>, tSec: f32, gEff: f32, lod: f32) -> vec4<f32> {
  let k = (6.283185307 * TW_WAVE_CYCLES) / span;
  let travel = tSec * 0.5 * sqrt(max(1e-5, gEff / k));
  let ang = travel * k;
  let ph = vec2<f32>(cos(ang), -sin(ang));
  let lvl = max(0.0, lod - log2(span));
  let uv = (p - vec2<f32>(0.0, travel)) / span + offset;
  let f = textureSampleLevel(stormWavesTex, stormSampler, uv, lvl) - vec4<f32>(0.5);
  let pair = textureSampleLevel(stormSlopesTex, stormSampler, uv, lvl) - vec4<f32>(0.5);
  let grad = (pair.rg * ph.x + pair.ba * ph.y) * (height * k);
  return vec4<f32>(dot(f.rg, ph) * height, grad.x, grad.y, dot(f.ba, ph));
}

fn wsEvalWaves(wPos: vec2<f32>, tSec: f32, gEff: f32, swAmp: f32, chAmp: f32, camDist: f32) -> WsWaveOut {
  let lod = log2(max(camDist * 0.65, 1.0));
  let b0 = wsSeaBandSample(wPos, 244.0, 2.67 * swAmp, vec2<f32>(0.34, 0.53), tSec, gEff, lod);
  let b1 = wsSeaBandSample(wPos, 57.0, 0.61 * chAmp, vec2<f32>(0.72, 0.81), tSec, gEff, lod);
  return WsWaveOut(b0.x + b1.x, vec2<f32>(b0.y + b1.y, b0.z + b1.z), b0.w * 0.68 + b1.w * 0.55);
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
  let skyReflect = mix(vec3<f32>(0.025, 0.045, 0.095), mix(u.atmo.rgb * vec3<f32>(0.34, 0.60, 1.06), u.skyHorizon.rgb * 0.68, 0.22), dayFactor * max(0.25, atmo));
  let wind2 = wfResolveWindDir(vec2<f32>(u.ice.w, u.atmo.w), u.planet.planetSeed); let side2 = vec2<f32>(-wind2.y, wind2.x);
  let windStr = clamp(se.windMeta.x, 0.0, 2.0); let timeSec = se.env.y;
  let speedNorm = pow(windStr, 0.65); let seaState = clamp(windStr, 0.0, 1.8);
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
  let atmoGateW = smoothstep(0.02, 0.20, atmo);
  let solventAmp = select(select(0.88, 0.72, isAmmonia), 0.46, isMethane);
  let swAmp = solventAmp * (0.04 * atmoGateW + 0.96 * pow(seaState, 0.78));
  let chAmp = solventAmp * (0.015 * atmoGateW + 1.05 * seaState);
  let depthDamp = smoothstep(0.0, 2.8, depthM) * (1.0 - seaIceMask);

  let wf = wsEvalWaves(vec2<f32>(dot(posEN, side2), dot(posEN, wind2)), timeSec, gEff, swAmp, chAmp, camDist);
  var wakeBoost: f32 = 0.0; var wakeWave: f32 = 0.0; var wakePushEN = vec2<f32>(0.0);
  for (var wi: u32 = 0u; wi < 3u; wi = wi + 1u) {
    let wk = select(select(se.wake0, se.wake1, wi == 1u), se.wake2, wi == 2u);
    if (wk.w > 0.02) {
      let dW = vec2<f32>(eastM - wk.x, northM + wk.z);
      let rW = length(dW);
      if (rW < 4.5) {
        let envW = (1.0 - rW / 4.5) * wk.w;
        wakeWave = wakeWave + sin(rW * 5.2 - timeSec * 5.5) * 0.09 * envW;
        wakeBoost = max(wakeBoost, envW * 0.75);
        if (rW > 0.05) { wakePushEN = wakePushEN + (dW / rW) * (envW * 0.42); }
      }
    }
  }

  let waveH = wf.waveH * depthDamp + wakeWave;
  let gradEN = (side2 * wf.gradW.x + wind2 * wf.gradW.y) * depthDamp;
  let facet = normalize(vec3<f32>(-gradEN.x * (1.0 - seaIceMask), 1.0, gradEN.y * (1.0 - seaIceMask)));

  let whitecapGate = smoothstep(0.08, 0.42, windStr);
  let sprayGate = smoothstep(0.28, 0.72, windStr);
  let swashPh = wsWrapPhase(dot(posEN, vec2<f32>(0.24, 0.19)) + (h.x - 0.5) * 0.4);
  let swashCycle = 0.5 + 0.5 * sin(depthM * 3.1 - timeSec * (0.55 + speedNorm * 1.85) + swashPh);
  let shoreSurfW = (1.0 - smoothstep(0.08, 0.65, depthM)) * smoothstep(0.20, -0.02, trueGroundM - swashCycle * 0.20) * (0.18 + 0.82 * smoothstep(0.02, 0.35, windStr));
  let openBreak = smoothstep(0.18, 0.58, wf.crest - wf.gradW.y * 0.14) * depthDamp * whitecapGate * select(1.0, 0.34, isMethane);
  let isBreakZone = (depthM < 0.65 && shoreSurfW > 0.08) || (openBreak > 0.42) || (wakeBoost > 0.12);
  let beaten = clamp(max(shoreSurfW * (0.55 + 0.45 * swashCycle), openBreak) + wakeBoost, 0.0, 1.0) * (1.0 - seaIceMask);

  // Layer C eligibility: floating algal mats / Sargassum rafts (never abyssal deep, icebergs, boiling, or city decks)
  let dTW = select(s4.y - 273.15, s4.y - freezingK, freezingK > 1.0);
  let cityM = wsSampleCityMask(eastM, northM);
  let algaeEligible = se.bioFlags.x > 0.5 && !isMolten && depthM > 0.16 && depthM < 160.0
    && seaIceMask < 0.86 && (freezingK <= 1.0 || s4.y > freezingK + 12.0) && dTW < 88.0
    && max(cityM.r, cityM.g) <= 0.12 && camDist < 158.0;
  var matMask: f32 = 0.0; var matDetail: f32 = 0.5;
  if (algaeEligible) {
    let gate = (1.0 - smootherstep(95.0, 160.0, depthM))
      * select(1.0, smootherstep(freezingK + 12.0, freezingK + 17.0, s4.y), freezingK > 1.0)
      * (1.0 - smootherstep(58.0, 88.0, dTW)) * (1.0 - seaIceMask);
    let lp = u.east.xyz * eastM + u.north.xyz * northM + u.anchorDir.xyz * seaY;
    let aD = vec3<f32>(timeSec * 0.64, 0.0, -timeSec * 0.42) * (0.15 + speedNorm * 0.85);
    let b1 = noise3DPlanetCell(splitPlanetCell(u.anchorCell.xyz, u.anchorFrac.xyz, lp + aD, 8u), seed + 31121u);
    let mC = noise3DPlanetCell(splitPlanetCell(u.anchorCell.xyz, u.anchorFrac.xyz, lp + aD * 1.1, 5u), seed + 32413u);
    matDetail = noise3DPlanetCell(splitPlanetCell(u.anchorCell.xyz, u.anchorFrac.xyz, lp + aD * 1.35, 3u), seed + 32993u);
    let fil = smField((posEN - wind2 * (timeSec * (0.04 + speedNorm * 0.20))) * smCellsPer(1.6)).r;
    matMask = smoothstep(0.40, 0.72, mC * 0.52 + matDetail * 0.30 + fil * 0.18)
      * smoothstep(0.46, 0.72, b1 * 0.55 + mC * 0.45) * gate;
  }

  let emitAlgaePad = algaeEligible && matMask > 0.14;
  let emitAlgaeFrond = emitAlgaePad && camDist < 62.0 && matMask > 0.26;
  let emitAlgaeBladder = emitAlgaePad && camDist < 28.0 && matMask > 0.52 && h2.y > 0.55;
  let algaeSlots = select(0u, 1u, emitAlgaePad) + select(0u, 1u, emitAlgaeFrond) + select(0u, 1u, emitAlgaeBladder);

  var surfOut = vec2<f32>(0.0);
  var emitFoam = false; var emitSpray = false;
  if (isBreakZone && beaten > 0.14) {
    surfOut = wsSurfLumps(posEN - wind2 * (timeSec * (0.14 + speedNorm * 0.92)), timeSec * (0.08 + speedNorm * 0.42), beaten, seed);
    emitFoam = surfOut.x > 0.24 && camDist < 145.0;
    emitSpray = sprayGate > 0.02 && emitFoam && (beaten > 0.36 || openBreak > 0.48) && camDist < 95.0 && h2.x > select(0.84, 0.92, isMethane);
  }
  let totalSlots = algaeSlots + select(0u, 1u, emitFoam) + select(0u, 1u, emitSpray);
  if (totalSlots == 0u) { return; }

  let baseSlot = atomicAdd(&emittedCount, totalSlots);
  if (baseSlot >= se.counts.x) { return; }
  var curSlot = baseSlot;

  let surfPos = vec3<f32>(eastM, seaY + waveH + smoothstep(0.45, -0.05, trueGroundM) * 0.04, -northM);
  let V = normalize(-(surfPos + u.tileRelCam.xyz));
  let ndl = max(0.0, dot(facet, L)) * canopySh;
  let sunVis = smoothstep(-0.06, 0.14, L.y);
  let ambientBase = mix(vec3<f32>(0.06, 0.08, 0.13), skyReflect, 0.55);
  let ambient = mix(ambientBase, envEvalSHDiffuse(vec3<f32>(0.0, 1.0, 0.0)) * 0.85, clamp(envU.iblMeta.x * 0.7, 0.0, 0.7)) * (0.58 + 0.42 * canopySh);

  let shallowCol = select(select(u.oceanShallow.rgb * vec3<f32>(0.36, 0.96, 0.92), mix(u.oceanShallow.rgb, vec3<f32>(0.12, 0.48, 0.68), 0.55), isAmmonia),
    mix(u.oceanShallow.rgb, vec3<f32>(0.36, 0.20, 0.06), 0.52), isMethane);
  let foamTint = select(select(mix(u.ice.rgb, vec3<f32>(0.97, 0.99, 1.0), 0.72), vec3<f32>(0.78, 0.92, 0.99), isAmmonia),
    vec3<f32>(0.74, 0.55, 0.32), isMethane);

  // ── Layer C: Floating Algal Mats, Curled Sargassum Fronds & Glistening Gas Bladders ──
  if (emitAlgaePad && curSlot < se.counts.x) {
    let fPig = clamp(u.flora.rgb, vec3<f32>(0.02), vec3<f32>(0.90));
    let algaeFade = smoothstep(0.14, 0.30, matMask) * (1.0 - smoothstep(115.0, 158.0, camDist)) * outerFade;
    let flowAngA = atan2(wind2.y, wind2.x) + (h.x - 0.5) * 1.15 + sin(timeSec * (0.9 * (0.35 + speedNorm * 0.95)) + h.y * 6.283) * 0.08;
    let rawAx = vec3<f32>(cos(flowAngA), 0.0, -sin(flowAngA));
    let projAx = rawAx - facet * dot(rawAx, facet);
    let axA = select(normalize(cross(vec3<f32>(0.0, 0.0, 1.0), facet)), normalize(projAx), dot(projAx, projAx) > 1e-4);
    let qMat = wsQuatFromBasis(axA, facet, normalize(cross(axA, facet)));
    let padPos = surfPos + vec3<f32>(wakePushEN.x, 0.025 + matMask * 0.035, -wakePushEN.y);
    let padR = max(stepM * mix(0.46, 0.78, matMask) * sizeMul, aaFloor * 1.25);
    let padCol = clamp(mix(fPig * 0.68, fPig * vec3<f32>(1.14, 1.08, 0.80), matDetail * 0.65 + h.z * 0.35), vec3<f32>(0.015), vec3<f32>(0.90));
    let wetSpec = pow(max(0.0, dot(facet, normalize(L + V))), 34.0) * 0.42 * ndl * sunVis;
    let sssA = pow(max(0.0, dot(V, -L)), 3.0) * 0.35 * sunVis * canopySh * matMask;
    let aurA = u.auroraLight.rgb * (0.40 + 0.60 * max(0.0, dot(facet, u.auroraDir.xyz))) * 0.75;
    var matLit = padCol * (ambient * 0.62 + aurA + starTint * (ndl * 1.08 + 0.14 * dayFactor + sssA) * sunVis) + starTint * wetSpec;
    matLit = matLit / (vec3<f32>(1.0) + matLit * 0.34);
    wsWriteSplat(curSlot, padPos, 0.24, vec3<f32>(padR * (1.28 + h2.x * 0.52), max(0.018, padR * 0.12), padR * (0.76 + h.y * 0.34)),
      clamp(0.92 * algaeFade, 0.0, 0.94), qMat, wsApplyHdrFog(matLit, camDist, dayFactor, atmo));
    curSlot = curSlot + 1u;

    if (emitAlgaeFrond && curSlot < se.counts.x) {
      let frondFade = algaeFade * (1.0 - smoothstep(42.0, 62.0, camDist));
      let fYaw = flowAngA + (h2.z - 0.5) * 1.6 + sin(timeSec * (1.7 * (0.35 + speedNorm * 0.95)) + h.x * 18.0) * 0.16;
      let fAx = normalize(vec3<f32>(cos(fYaw), 0.18 + h.z * 0.18, -sin(fYaw)));
      let qFrond = wsQuatFromBasis(fAx, facet, normalize(cross(fAx, facet)));
      let frondLen = max(clamp(stepM * 0.42, 0.10, 0.38) * (0.78 + h.z * 0.54) * sizeMul, aaFloor * 1.15);
      let frondPos = padPos + facet * (0.025 + h.z * 0.04) + axA * ((h.x - 0.5) * padR * 0.45);
      let frondCol = clamp(fPig * mix(vec3<f32>(0.90, 0.96, 0.84), vec3<f32>(1.18, 1.08, 0.82), h2.y), vec3<f32>(0.02), vec3<f32>(0.92));
      var frLit = frondCol * (ambient * 0.58 + aurA + starTint * (ndl * 1.16 + 0.16 * dayFactor + sssA * 1.45) * sunVis) + starTint * wetSpec * 0.65;
      frLit = frLit / (vec3<f32>(1.0) + frLit * 0.34);
      wsWriteSplat(curSlot, frondPos, 0.42, vec3<f32>(frondLen, max(0.014, frondLen * 0.14), frondLen * 0.28),
        clamp(0.88 * frondFade, 0.0, 0.92), qFrond, wsApplyHdrFog(frLit, camDist, dayFactor, atmo));
      curSlot = curSlot + 1u;
    }

    if (emitAlgaeBladder && curSlot < se.counts.x) {
      let bFade = algaeFade * (1.0 - smoothstep(18.0, 28.0, camDist));
      let bRad = max(mix(0.015, 0.030, h.z) * sizeMul, aaFloor * 0.9);
      let bPos = padPos + facet * (0.036 + bRad * 0.7) + vec3<f32>((h2.x - 0.5) * padR * 0.35, 0.0, (h2.z - 0.5) * padR * 0.35);
      let nightBio = 1.0 - smoothstep(-0.08, 0.20, L.y);
      let bCol = clamp(fPig * 1.24, vec3<f32>(0.04), vec3<f32>(0.94));
      let bSpec = pow(max(0.0, dot(facet, normalize(L + V))), 64.0) * 1.35 * ndl * sunVis;
      var bLit = bCol * (ambient * 0.7 + aurA + starTint * (ndl * 1.18 + 0.12 * dayFactor) * sunVis + nightBio * 0.55) + starTint * bSpec;
      bLit = bLit / (vec3<f32>(1.0) + bLit * 0.34);
      wsWriteSplat(curSlot, bPos, 0.12, vec3<f32>(bRad, bRad * 0.85, bRad),
        clamp(0.90 * bFade, 0.0, 0.92), qMat, wsApplyHdrFog(bLit, camDist, dayFactor, atmo));
      curSlot = curSlot + 1u;
    }
  }

  // ── Layer B1: Crashing 3D Breaking Shoreline Surf & Open-Ocean Peak Foam Lumps ──
  if (emitFoam && curSlot < se.counts.x) {
    let slopeN = normalize(mix(facet, normalize(n4.xyz), shoreSurfW * 0.45));
    let riseM = (0.06 + surfOut.y * (0.20 + beaten * 0.40)) * select(1.0, 0.55, isMethane);
    let foamPos = surfPos + slopeN * riseM + vec3<f32>(wind2.x, 0.0, -wind2.y) * (surfOut.y * 0.16);
    let foamRad = max(clamp(stepM * 0.24, 0.04, 0.22) * (0.68 + h.z * 0.64) * sizeMul, aaFloor * 1.15);
    let wAxis = normalize(vec3<f32>(wind2.x, 0.0, -wind2.y));
    let wProj = wAxis - slopeN * dot(wAxis, slopeN);
    let wT = select(normalize(cross(vec3<f32>(0.0, 1.0, 0.0), slopeN)), normalize(wProj), dot(wProj, wProj) > 1e-4);
    let qFoam = wsQuatFromBasis(wT, slopeN, normalize(cross(wT, slopeN)));
    let scFoam = vec3<f32>(foamRad * mix(1.35, 2.55, openBreak * 0.70 + h2.y * 0.30), foamRad * (0.38 + surfOut.y * 0.36), foamRad * (0.82 + h.x * 0.34));
    let backRim = pow(max(0.0, dot(V, -L)), 3.0) * 0.45 * sunVis * canopySh;
    let aurFoam = u.auroraLight.rgb * (0.65 + 0.55 * max(0.0, dot(slopeN, u.auroraDir.xyz)));
    let foamLit = mix(shallowCol, foamTint, smoothstep(0.18, 0.78, surfOut.y)) * (0.88 + surfOut.y * 0.34 + pow(h2.y, 3.0) * 0.35) * (ambient * 0.56 + aurFoam + starTint * (0.26 * dayFactor + 1.10 * ndl * sunVis + backRim));
    let fAlpha = clamp(surfOut.x * mix(0.28, 0.56, beaten) * (1.0 - smoothstep(105.0, 145.0, camDist)) * outerFade * select(1.0, 0.58, isMethane), 0.0, 0.58);
    wsWriteSplat(curSlot, foamPos, 0.16, scFoam, fAlpha, qFoam, wsApplyHdrFog(foamLit, camDist, dayFactor, atmo));
    curSlot = curSlot + 1u;
  }

  // ── Layer B2: Wind-Blown Backlit Sea-Spray Mist Wisps ──
  if (emitSpray && curSlot < se.counts.x) {
    let spCycle = fract(timeSec * (0.14 + h.z * 0.12 + speedNorm * 0.38) + h2.y);
    let sprayRun = wind2 * (spCycle * (1.20 + windStr * 2.40)) + side2 * ((h.x - 0.5) * 0.65);
    let sprayPos = surfPos + vec3<f32>(sprayRun.x, 0.22 + spCycle * (0.75 + windStr * 0.85 + beaten * 0.65), -sprayRun.y);
    let spDir = normalize(vec3<f32>(wind2.x, 0.26, -wind2.y));
    let spSide = normalize(cross(spDir, vec3<f32>(0.0, 1.0, 0.0)));
    let qSpray = wsQuatFromBasis(spDir, normalize(cross(spSide, spDir)), spSide);
    let spW = max(clamp(stepM * 0.66, 0.16, 1.05) * (0.82 + spCycle * 0.68) * sizeMul, aaFloor * 1.25);
    let fwdGlow = pow(max(0.0, dot(normalize(sprayPos + u.tileRelCam.xyz), L)), 4.0) * 1.85 * sunVis * canopySh;
    let sprayLit = foamTint * (ambient * 0.60 + u.auroraLight.rgb * 0.80 + starTint * (0.52 * sunVis * canopySh + fwdGlow));
    let spAlpha = clamp(mix(0.025, 0.075, beaten * surfOut.x) * sin(spCycle * 3.14159265) * (1.0 - smoothstep(62.0, 95.0, camDist)) * sprayGate, 0.0, 0.08);
    wsWriteSplat(curSlot, sprayPos, 0.0, vec3<f32>(spW * (2.60 + windStr * 1.35), spW * 0.52, spW * 0.86), spAlpha, qSpray, wsApplyHdrFog(sprayLit, camDist, dayFactor, atmo));
  }
}
