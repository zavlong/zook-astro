// Zook Astro — Stage 5 Translucent 3D Spectral Storm Ocean & Exotic Solvent Shader (WGSL)
//
// Direct 1:1 WGSL port of `WilliamLiu-1997/Gaussian-Splat-Lite` (`storm-meadow/sea.js`,
// `storm-meadow/waves.js`, `water-simulation/water.js`, Apache-2.0):
//   - 256-packet spectral wave height/curvature/slope textures (`@group(1)` `stormWavesTex`, `stormSlopesTex`)
//   - Exact 16-step crest-to-trough parallax raymarch (`sea.js` L57-70)
//   - Anisotropic wind-sheared `spray` & `eddy` ripple breakup (`stormCloudTex`)
//   - Planet-adaptive deep/shallow solvents, backlit crests, solar glitter ribbon & Worley seabed caustics
// Concatenated after `samplePlanet.wgsl`, `planetCellNoise.wgsl`, `terrainCityField.wgsl`, `terrainStormMaps.wgsl`.

struct TerrainUniforms {
  viewProj: mat4x4<f32>, planet: PlanetParams, anchorDir: vec4<f32>, east: vec4<f32>, north: vec4<f32>,
  cameraMeta: vec4<f32>, sunDir: vec4<f32>, flags: vec4<f32>, oceanDeep: vec4<f32>, oceanShallow: vec4<f32>,
  landLow: vec4<f32>, landHigh: vec4<f32>, flora: vec4<f32>, ice: vec4<f32>, atmo: vec4<f32>,
  starColor: vec4<f32>, skyHorizon: vec4<f32>, extra: vec4<f32>, anchorCell: vec4<i32>, anchorFrac: vec4<f32>,
  tileRelCam: vec4<f32>, colonyMeta: vec4<f32>, colonyColor: vec4<f32>, colonyStyle: vec4<f32>,
  auroraLight: vec4<f32>, auroraDir: vec4<f32>,
};
struct ClipmapRingMeta { originCellSkirt: vec4<f32>, innerBounds: vec4<f32>, morphMeta: vec4<u32>, flags: vec4<u32>, };

@group(0) @binding(0) var<uniform> u: TerrainUniforms;
@group(0) @binding(1) var<storage, read> ringVerts: array<vec4<f32>>;
@group(0) @binding(2) var<storage, read> bakedSamples: array<vec4<f32>>;
@group(0) @binding(3) var<storage, read> ringMeta: array<ClipmapRingMeta>;
@group(0) @binding(4) var<storage, read> settlement: SettlementBuffer;

struct WaterVSOut {
  @builtin(position) pos: vec4<f32>, @location(0) relPos: vec3<f32>, @location(1) waterDepthM: f32,
  @location(2) tempK: f32, @location(3) localOffsetM: vec3<f32>, @location(4) seaY: f32,
  @location(5) patchXZ: vec2<f32>, @location(6) @interpolate(flat) innerBounds: vec4<f32>,
  @location(7) skirtFlag: f32, @location(8) cityMasks: vec4<f32>,
  @location(9) districtRings: vec2<f32>, @location(10) dir3D: vec3<f32>,
};

const TW_WAVE_CYCLES: f32 = 12.0;

fn twHash1(n: u32) -> f32 {
  var x = ((n >> 16u) ^ n) * 0x45d9f3bu; x = ((x >> 16u) ^ x) * 0x45d9f3bu;
  return f32(((x >> 16u) ^ x) & 0x00ffffffu) / 16777216.0;
}
fn twWindDir(seed: u32) -> vec2<f32> { let ang = twHash1(seed + 4127u) * 6.283185307; return vec2<f32>(cos(ang), sin(ang)); }
fn twResolveWindDir(dirEN: vec2<f32>, seed: u32) -> vec2<f32> {
  let mag = length(dirEN);
  return select(twWindDir(seed), dirEN / max(mag, 1e-5), mag > 0.05);
}
fn twRot2(p: vec2<f32>, ang: f32) -> vec2<f32> { let c = cos(ang); let s = sin(ang); return vec2<f32>(p.x * c - p.y * s, p.x * s + p.y * c); }
fn twHash2i(ix: i32, iz: i32, seed: u32) -> vec2<f32> {
  let h0 = pcgMixU32((bitcast<u32>(ix) * 0x27d4eb2du) ^ (bitcast<u32>(iz) * 0x165667b1u) ^ (seed * 0x9e3779b9u));
  return vec2<f32>(f32(h0 & 0x00ffffffu), f32(pcgMixU32(h0 ^ 0x85ebca6bu) & 0x00ffffffu)) * (1.0 / 16777216.0);
}
fn twWorley2D(p: vec2<f32>, seed: u32) -> f32 {
  let cell = floor(p); let frac = p - cell; let bx = i32(cell.x); let bz = i32(cell.y); var minD: f32 = 8.0;
  for (var dz: i32 = -1; dz <= 1; dz = dz + 1) {
    for (var dx: i32 = -1; dx <= 1; dx = dx + 1) {
      let d = vec2<f32>(f32(dx), f32(dz)) + twHash2i(bx + dx, bz + dz, seed) * 0.72 + vec2<f32>(0.14) - frac;
      minD = min(minD, dot(d, d));
    }
  }
  return sqrt(minD);
}
fn twBedCaustics(xz: vec2<f32>, slopeEN: vec2<f32>, depthM: f32, lively: f32, tSec: f32, seed: u32) -> f32 {
  let pushed = xz + slopeEN * (clamp(depthM * 0.28, 0.08, 1.95) * 2.5);
  let c1 = pow(min(1.0, twWorley2D(twRot2(pushed, 0.42) * 0.74 + vec2<f32>(3.7, tSec * 0.24), seed + 19001u) * 1.5), 1.45);
  let c2 = pow(min(1.0, twWorley2D(twRot2(pushed, 2.08) * 1.14 + vec2<f32>(11.3, tSec * 0.38), seed + 19333u) * 1.5), 1.45);
  return max(0.0, min(c1, c2) - 0.09) * 2.85 * lively * clamp(depthM / 0.85, 0.25, 1.45);
}

// Exact `storm-meadow/sea.js` spectral wave-packet band (`group = phase / 2`, crests advance inside group).
fn twSeaBandHeight(p: vec2<f32>, span: f32, height: f32, offset: vec2<f32>, tSec: f32, gEff: f32, lod: f32) -> f32 {
  let k = (6.283185307 * TW_WAVE_CYCLES) / span;
  let travel = tSec * 0.5 * sqrt(max(1e-5, gEff / k));
  let ang = travel * k;
  let ph = vec2<f32>(cos(ang), -sin(ang));
  let lvl = max(0.0, lod - log2(span));
  let uv = (p - vec2<f32>(0.0, travel)) / span + offset;
  let f = textureSampleLevel(stormWavesTex, stormSampler, uv, lvl) - vec4<f32>(0.5);
  return dot(f.rg, ph) * height;
}

struct TwBandSample { gradient: vec2<f32>, crest: f32, };

fn twSeaBandSample(p: vec2<f32>, span: f32, height: f32, offset: vec2<f32>, tSec: f32, gEff: f32, lod: f32) -> TwBandSample {
  let k = (6.283185307 * TW_WAVE_CYCLES) / span;
  let travel = tSec * 0.5 * sqrt(max(1e-5, gEff / k));
  let ang = travel * k;
  let ph = vec2<f32>(cos(ang), -sin(ang));
  let lvl = max(0.0, lod - log2(span));
  let uv = (p - vec2<f32>(0.0, travel)) / span + offset;
  let f = textureSampleLevel(stormWavesTex, stormSampler, uv, lvl) - vec4<f32>(0.5);
  let pair = textureSampleLevel(stormSlopesTex, stormSampler, uv, lvl) - vec4<f32>(0.5);
  let grad = (pair.rg * ph.x + pair.ba * ph.y) * (height * k);
  return TwBandSample(grad, dot(f.ba, ph));
}

fn twSkylight(reflected: vec3<f32>, tSec: f32, wind2: vec2<f32>, dayFactor: f32, atmo: f32, speedNorm: f32, cloudCov: f32, surfRough: f32) -> vec3<f32> {
  let drift = wind2 * (tSec * (0.00018 + speedNorm * 0.0012) + 0.167);
  let skyLod = mix(1.2, 3.2, clamp(surfRough * 1.25, 0.0, 1.0));
  let deck = reflected.xz / (max(0.0, reflected.y) + 0.27) * 0.213;
  let mass = textureSampleLevel(stormCloudTex, stormSampler, deck * 0.64 - drift, skyLod) - vec4<f32>(0.5);
  let curl = (textureSampleLevel(stormCloudTex, stormSampler, deck * 1.36 - drift + mass.rg * 0.12, skyLod) - vec4<f32>(0.5)).ba;
  let fold = deck + curl * 0.045 - drift;
  let body = textureSampleLevel(stormCloudTex, stormSampler, fold * 1.62, max(0.8, skyLod - 0.5)) - vec4<f32>(0.5);
  let shade = smoothstep(-0.22, 0.28, body.b + mass.a * 0.72);
  let cloudDark = mix(vec3<f32>(0.015, 0.025, 0.048), mix(u.atmo.rgb * 0.26, vec3<f32>(0.10, 0.145, 0.19), 0.65), dayFactor * max(0.25, atmo));
  let cloudLit = mix(vec3<f32>(0.032, 0.046, 0.072), mix(u.skyHorizon.rgb * 0.86, vec3<f32>(0.34, 0.38, 0.42), 0.48), dayFactor * max(0.25, atmo));
  let upMix = smoothstep(0.0, 0.75, max(0.0, reflected.y));
  let clearZen = mix(vec3<f32>(0.016, 0.026, 0.056), mix(u.atmo.rgb * vec3<f32>(0.24, 0.48, 0.92), vec3<f32>(0.14, 0.28, 0.56), 0.40), dayFactor * max(0.25, atmo));
  let horizCol = mix(vec3<f32>(0.022, 0.034, 0.064), mix(u.skyHorizon.rgb * 0.84, vec3<f32>(0.36, 0.42, 0.48), 0.44), dayFactor * max(0.25, atmo));
  let skyGrad = mix(horizCol, clearZen, upMix);
  let cover = smoothstep(-0.04, 0.44, reflected.y + body.b * 0.24) * smoothstep(0.08, 0.65, cloudCov) * smoothstep(-0.08, 0.24, body.b + mass.a * 0.65 + (cloudCov - 0.35) * 0.55);
  let aurAlign = max(0.0, dot(normalize(reflected), u.auroraDir.xyz));
  let aurBand = smoothstep(0.02, 0.32, reflected.y) * (1.0 - smoothstep(0.55, 0.92, reflected.y));
  let aurSky = u.auroraLight.rgb * (0.38 + 1.15 * pow(aurAlign, 2.2) * (0.35 + 0.65 * aurBand));
  return mix(skyGrad, mix(cloudLit, cloudDark, shade), clamp(cover, 0.0, 0.92)) + aurSky;
}

@vertex
fn vs_water(@builtin(vertex_index) vid: u32, @builtin(instance_index) ringIdx: u32) -> WaterVSOut {
  let v = ringVerts[vid];
  let rMeta = ringMeta[ringIdx];
  let cellSize = rMeta.originCellSkirt.z;
  let xz = vec2<f32>(v.x, v.y) * cellSize + rMeta.originCellSkirt.xy;
  let bakeIdx = u32(v.z + 0.5);
  let ringBase = ringIdx * 4489u;
  let isSkirt = v.w > 0.5;

  var s4 = bakedSamples[ringBase + bakeIdx];
  let morphT = select(smoothstep(0.7, 1.0, max(abs(v.x), abs(v.y)) / 32.0), 0.0, rMeta.morphMeta.z == 1u);
  if (morphT > 0.001) {
    let oddX = (u32(i32(round(v.x)) + 32) + rMeta.morphMeta.x) & 1u;
    let oddZ = (u32(i32(round(v.y)) + 32) + rMeta.morphMeta.y) & 1u;
    if (oddX == 1u || oddZ == 1u) {
      var off: u32 = 1u;
      if (oddX == 0u && oddZ == 1u) { off = 67u; } else if (oddX == 1u && oddZ == 1u) { off = 68u; }
      s4 = mix(s4, 0.5 * (bakedSamples[ringBase + bakeIdx - off] + bakedSamples[ringBase + bakeIdx + off]), morphT);
    }
  }

  let invR = 1.0 / max(u.anchorDir.w, 1000.0);
  let seaY = -(xz.x * xz.x + xz.y * xz.y) * (0.5 * invR);
  let waterDepthM = select(seaY - s4.w, -10.0, isSkirt);
  let freezingK = u.sunDir.w; let isMolten = u.flags.z;
  let seaIceMask = (1.0 - smootherstep(freezingK - 9.5, freezingK - 5.5, s4.y)) * step(1.0, freezingK) * (1.0 - isMolten);
  let isMethane = (isMolten < 0.5) && (freezingK > 1.0) && (freezingK < 120.0);
  let isAmmonia = (isMolten < 0.5) && (freezingK >= 120.0) && (freezingK < 230.0);

  let localOffsetM = u.east.xyz * xz.x + u.north.xyz * xz.y;
  let dir3DW = normalize(u.anchorDir.xyz + localOffsetM * invR);
  var bestCoreW: f32 = 0.0; var bestSubW: f32 = 0.0; var bestSpW: f32 = 0.0; var bestSpClrW: f32 = 0.0;
  var bestSpRingW: f32 = 0.0; var bestOpW: f32 = 0.0; var bestDomeRingW: f32 = 0.0;
  let cityCountW = min(u32(max(0.0, u.colonyMeta.w) + 0.5), MAX_COLONY_CITIES);
  if (cityCountW > 0u && u.colonyMeta.x > 0.01 && seaIceMask < 0.08 && isMolten < 0.5) {
    for (var ci: u32 = 0u; ci < cityCountW; ci = ci + 1u) {
      let cp = settlement.cities[ci]; let cFlags = cityPointFlags(cp);
      if ((cFlags & CITY_FLAG_FLOATING) != 0u) {
        let csmp = evalCityPoint(dir3DW, cp, ci, u.planet.planetSeed);
        let dOut = evalCityDistricts(dir3DW, cp);
        bestCoreW = max(bestCoreW, csmp.y); bestSubW = max(bestSubW, csmp.z);
        bestSpW = max(bestSpW, dOut.x); bestSpClrW = max(bestSpClrW, dOut.y);
        bestSpRingW = max(bestSpRingW, dOut.w); bestOpW = max(bestOpW, dOut.z);
        if ((cFlags & CITY_FLAG_DOMED) != 0u) {
          bestDomeRingW = max(bestDomeRingW, smoothstep(0.24, 0.42, csmp.y) * (1.0 - smoothstep(0.46, 0.68, csmp.y)));
        }
      } else if ((cFlags & CITY_FLAG_OCEANPORT) != 0u && waterDepthM < 180.0) {
        bestOpW = max(bestOpW, evalCityDistricts(dir3DW, cp).z);
      }
    }
  }
  bestSubW = bestSubW * (1.0 - bestSpClrW * 0.92);
  let deckLiftT = max(smoothstep(0.14, 0.24, max(bestCoreW, bestSubW)), smoothstep(0.32, 0.55, max(bestSpW, bestOpW)));
  let depthDamp = smoothstep(0.0, 2.8, max(0.0, waterDepthM));
  let wind2 = twResolveWindDir(vec2<f32>(u.ice.w, u.atmo.w), u.planet.planetSeed); let side2 = vec2<f32>(-wind2.y, wind2.x);
  let wPos = vec2<f32>(dot(xz, side2), dot(xz, wind2));
  let gEff = clamp(u.planet.gravity, 0.12, 4.0) * 9.81;
  let windStr = clamp(u.flora.w, 0.0, 2.0);
  let seaState = clamp(windStr, 0.0, 1.8);
  let atmoGateW = smoothstep(0.02, 0.20, clamp(u.cameraMeta.y, 0.0, 1.0));
  let solventAmp = select(select(select(0.88, 0.72, isAmmonia), 0.46, isMethane), 0.16, isMolten > 0.5);
  let swAmp = solventAmp * (0.04 * atmoGateW + 0.96 * pow(seaState, 0.78));
  let chAmp = solventAmp * (0.015 * atmoGateW + 1.05 * seaState);
  let tW = u.cameraMeta.w * select(1.0, 0.22, isMolten > 0.5);
  let waveH = twSeaBandHeight(wPos, 244.0, 2.67 * swAmp, vec2<f32>(0.34, 0.53), tW, gEff, 0.0)
            + select(0.0, twSeaBandHeight(wPos, 57.0, 0.61 * chAmp, vec2<f32>(0.72, 0.81), tW, gEff, 0.0), cellSize < 8.0);
  let waveDisp = waveH * depthDamp * (1.0 - seaIceMask) * (1.0 - deckLiftT) * (1.0 - smoothstep(12.0, 64.0, cellSize));

  let shoreLift = smoothstep(2.0, -1.0, waterDepthM) * 0.06 * step(-3.0, waterDepthM);
  let deckLiftM = deckLiftT * select(2.2, 2.8, max(bestCoreW, max(bestSubW, bestSpW)) > 0.14);
  let relPos = vec3<f32>(xz.x, seaY + waveDisp + shoreLift + deckLiftM, -xz.y) + u.tileRelCam.xyz;

  var out: WaterVSOut;
  out.pos = u.viewProj * vec4<f32>(relPos, 1.0); out.relPos = relPos; out.waterDepthM = waterDepthM;
  out.tempK = s4.y; out.localOffsetM = localOffsetM; out.seaY = seaY; out.patchXZ = xz;
  out.innerBounds = rMeta.innerBounds; out.skirtFlag = select(0.0, 1.0, isSkirt);
  out.cityMasks = vec4<f32>(bestCoreW, bestSubW, bestSpW, bestOpW); out.districtRings = vec2<f32>(bestSpRingW, bestDomeRingW); out.dir3D = dir3DW;
  return out;
}

@fragment
fn fs_water(in: WaterVSOut) -> @location(0) vec4<f32> {
  // UNIFORM CONTROL FLOW: compute screen-space derivatives BEFORE any branch or discard!
  let ddxPatch = dpdx(in.patchXZ);
  let ddyPatch = dpdy(in.patchXZ);
  let waterLod = log2(max(mix(length(ddxPatch), length(ddyPatch), 0.28) * 512.0, 1e-4));

  if (in.skirtFlag > 0.0001) { discard; }
  if (in.patchXZ.x > in.innerBounds.x && in.patchXZ.x < in.innerBounds.z &&
      in.patchXZ.y > in.innerBounds.y && in.patchXZ.y < in.innerBounds.w) { discard; }

  let dist = length(in.relPos);
  let seed = u.planet.planetSeed;
  let aCell = u.anchorCell.xyz; let aFrac = u.anchorFrac.xyz; let lp = in.localOffsetM;
  let microCoastM = (noise3DPlanetCell(splitPlanetCell(aCell, aFrac, lp, 4u), seed + 5101u) - 0.5) * 0.55 * (1.0 - smoothstep(4500.0, 18000.0, dist));
  let waterDepth = in.waterDepthM - microCoastM;
  if (waterDepth <= 0.0) { discard; }

  let depthM = max(0.0, waterDepth);
  let freezingK = u.sunDir.w; let isMolten = u.flags.z;
  let seaIceMask = (1.0 - smootherstep(freezingK - 9.5, freezingK - 5.5, in.tempK)) * step(1.0, freezingK) * (1.0 - isMolten);
  let isMethane = (isMolten < 0.5) && (freezingK > 1.0) && (freezingK < 120.0);
  let isAmmonia = (isMolten < 0.5) && (freezingK >= 120.0) && (freezingK < 230.0);

  let L = normalize(u.sunDir.xyz); let V = normalize(-in.relPos); let ray = -V;
  let dayFactor = smoothstep(-0.14, 0.28, L.y);
  let atmo = clamp(u.cameraMeta.y, 0.0, 1.0);
  let pressureBar = max(0.0, u.cameraMeta.z);
  let starTint = mix(vec3<f32>(1.0), u.starColor.rgb, 0.32);
  let windStr = clamp(u.flora.w, 0.0, 2.0); let cloudCov = clamp(u.skyHorizon.w, 0.0, 1.0);
  let speedNorm = pow(windStr, 0.65); let seaState = clamp(windStr, 0.0, 1.8);
  let tSec = u.cameraMeta.w;
  let wind2 = twResolveWindDir(vec2<f32>(u.ice.w, u.atmo.w), seed); let side2 = vec2<f32>(-wind2.y, wind2.x);
  let skyReflectCol = mix(vec3<f32>(0.018, 0.032, 0.072), mix(u.atmo.rgb * vec3<f32>(0.22, 0.42, 0.78), u.skyHorizon.rgb * 0.44, 0.18), dayFactor * max(0.25, atmo));

  let isUnderwater = u.flags.y > 0.5 && u.planet.seaLevel > 0.001 && u.cameraMeta.x < 0.0;
  let dH = -max(0.0, min(u.east.w, 22000.0)) / (8400.0 / max(0.2, u.planet.gravity));
  let baroRatio = select(1.0 - 0.5 * dH, (1.0 - exp(-dH)) / dH, abs(dH) > 0.02);
  let localFogP = clamp(pressureBar * clamp(baroRatio, 0.08, 4.5), 0.0, 200.0);
  let fogDensity = smoothstep(0.005, 0.12, localFogP) * clamp(atmo * 0.92 + clamp(log2(1.0 + localFogP) * 0.22, 0.0, 0.55), 0.0, 0.98);
  let fogBlend = clamp((1.0 - exp(-dist * (2.6 / max(u.extra.x, 1200.0)) * clamp(baroRatio, 0.18, 3.2))) * fogDensity, 0.0, 0.96);
  let edgeFade = smoothstep(max(78000.0, u.extra.x * 1.05), max(128000.0, u.extra.x * 1.48), dist);
  let atmoFogColor = mix(vec3<f32>(0.02, 0.032, 0.064), u.skyHorizon.rgb, dayFactor) * (0.35 + 0.65 * dayFactor) + u.auroraLight.rgb * (0.14 * (1.0 - dayFactor));
  let horizonFallback = mix(vec3<f32>(0.012, 0.018, 0.036), atmoFogColor, clamp(atmo, 0.0, 1.0));

  // Buoyant floating-city megaplatforms, outer Spaceport decks & coastal OceanPort piers
  let wCore = in.cityMasks.x; let wSub = in.cityMasks.y; let wSp = in.cityMasks.z; let wOp = in.cityMasks.w;
  if ((wSp > 0.35 || wOp > 0.35 || wCore > 0.35 || wSub > 0.16) && seaIceMask < 0.08 && isMolten < 0.5) {
    let isBiomeLayer = u.extra.y > 0.5 && u.extra.y < 1.5; let nightW = 1.0 - smoothstep(-0.12, 0.22, L.y);
    var deckBase = vec3<f32>(0.36, 0.50, 0.58); var deckGlow = vec3<f32>(0.0);
    if (wSp > 0.35) {
      deckBase = select(mix(vec3<f32>(0.15, 0.18, 0.23), vec3<f32>(0.55, 0.92, 1.0), in.districtRings.x * 0.88),
        mix(vec3<f32>(0.22, 0.74, 0.97), vec3<f32>(0.88, 0.97, 1.0), in.districtRings.x * 0.75), isBiomeLayer);
      deckGlow = vec3<f32>(0.55, 0.92, 1.0) * u.colonyMeta.x * (0.65 + 0.85 * in.districtRings.x) * nightW;
    } else if (wOp > 0.35) {
      deckBase = select(vec3<f32>(0.17, 0.42, 0.44), vec3<f32>(0.08, 0.72, 0.65), isBiomeLayer);
      deckGlow = vec3<f32>(0.28, 0.92, 0.82) * u.colonyMeta.x * 0.78 * nightW;
    } else if (wCore > 0.35) {
      deckBase = mix(select(vec3<f32>(0.42, 0.47, 0.53), mix(vec3<f32>(0.48, 0.78, 0.91), u.colonyColor.rgb, 0.28), isBiomeLayer), vec3<f32>(0.50, 0.92, 1.0), in.districtRings.y * 0.80);
      deckGlow = u.colonyColor.rgb * u.colonyMeta.x * 0.72 * nightW + vec3<f32>(0.35, 0.88, 1.0) * in.districtRings.y * 0.42 * nightW;
    } else {
      deckBase = select(vec3<f32>(0.36, 0.50, 0.58), vec3<f32>(0.36, 0.56, 0.68), isBiomeLayer);
      deckGlow = u.colonyColor.rgb * u.colonyMeta.x * 0.22 * nightW;
    }
    var dLit = deckBase * (skyReflectCol * 0.36 + starTint * max(0.0, L.y) * 1.15) + deckGlow;
    dLit = dLit / (vec3<f32>(0.88) + dLit * 0.32);
    return vec4<f32>(mix(mix(dLit, atmoFogColor, fogBlend), horizonFallback, edgeFade), 1.0);
  }
  // Aquatic / floating causeway decks & underwater transit tubes
  let wCityCount = min(u32(max(0.0, u.colonyMeta.w) + 0.5), MAX_COLONY_CITIES);
  if (wCityCount > 0u && u.colonyMeta.x > 0.01 && seaIceMask < 0.08 && isMolten < 0.5) {
    let dW = normalize(in.dir3D);
    let hdrInter = min(u32(max(0.0, settlement.roads[0].aAndWidth.x) + 0.5), MAX_ROAD_SEGMENTS - 1u);
    let hdrTotal = min(u32(max(0.0, settlement.roads[0].aAndWidth.y) + 0.5), MAX_ROAD_SEGMENTS - 1u);
    let minVisW = (0.35 + dist * 0.0014) / max(u.anchorDir.w, 1000.0);
    var wRoadM: f32 = 0.0; var wRoadT: u32 = 0u;
    for (var ri: u32 = 1u; ri <= hdrInter; ri = ri + 1u) {
      let seg = settlement.roads[ri]; let rt = roadSegmentType(seg);
      if (rt != ROAD_TYPE_CAUSEWAY && rt != ROAD_TYPE_UNDERWATER_TUBE) { continue; }
      let effW = max(seg.aAndWidth.w, minVisW); let a = seg.aAndWidth.xyz; let b = seg.bAndType.xyz;
      if (length(dW - (a + b) * 0.5) > length(b - a) * 0.5 + effW * 1.6) { continue; }
      let m = 1.0 - smoothstep(effW * 0.72, effW * 1.15, distToRoadSegment(dW, a, b));
      if (m > wRoadM) { wRoadM = m; wRoadT = rt; }
    }
    for (var ci: u32 = 0u; ci < wCityCount; ci = ci + 1u) {
      let cp = settlement.cities[ci]; let rOff = cityRoadOffset(cp); let rCnt = cityRoadCount(cp);
      if (rCnt > 0u && length(dW - cp.dirAndCore.xyz) < cp.radiiAndMeta.x * 1.45) {
        let rEnd = min(rOff + rCnt, hdrTotal + 1u);
        for (var lri: u32 = rOff; lri < rEnd; lri = lri + 1u) {
          let seg = settlement.roads[lri]; let rt = roadSegmentType(seg);
          if (rt != ROAD_TYPE_CAUSEWAY && rt != ROAD_TYPE_UNDERWATER_TUBE) { continue; }
          let effW = max(seg.aAndWidth.w, minVisW * 0.75); let a = seg.aAndWidth.xyz; let b = seg.bAndType.xyz;
          if (length(dW - (a + b) * 0.5) > length(b - a) * 0.5 + effW * 1.6) { continue; }
          let m = 1.0 - smoothstep(effW * 0.70, effW * 1.12, distToRoadSegment(dW, a, b));
          if (m > wRoadM) { wRoadM = m; wRoadT = rt; }
        }
      }
    }
    if (wRoadM > 0.04) {
      let nightW = 1.0 - smoothstep(-0.12, 0.22, L.y); let isTube = wRoadT == ROAD_TYPE_UNDERWATER_TUBE;
      let rc = select(vec3<f32>(0.32, 0.52, 0.58), vec3<f32>(0.18, 0.62, 0.76), isTube);
      var rLit = rc * (skyReflectCol * 0.36 + starTint * max(0.0, L.y) * 1.15) + vec3<f32>(0.24, 0.90, 0.96) * select(0.55, 0.35, isTube) * nightW * u.colonyMeta.x;
      rLit = rLit / (vec3<f32>(0.88) + rLit * 0.32);
      return vec4<f32>(mix(mix(rLit, atmoFogColor, fogBlend), horizonFallback, edgeFade), select(clamp(wRoadM, 0.0, 1.0), clamp(wRoadM * 0.42, 0.0, 0.55), isTube));
    }
  }
  // Molten silicate magma seas
  if (isMolten > 0.5) {
    let mt = tSec * 0.16;
    let m1 = noise3DPlanetCell(splitPlanetCell(aCell, aFrac, lp + vec3<f32>(mt * 25.6, 0.0, -mt * 20.48), 6u), seed + 15013u);
    let d2 = vec3<f32>(-mt * 16.0, mt * 6.4, mt * 12.8);
    let m2 = noise3DPlanetCell(splitPlanetCell(aCell, aFrac, lp + d2, 5u), seed + 15401u);
    let m3 = noise3DPlanetCell(splitPlanetCell(aCell, aFrac, lp - d2 * 0.5, 3u), seed + 15731u);
    let crack = 1.0 - smootherstep(0.0, 0.17, abs(m1 * 0.60 + m2 * 0.30 + m3 * 0.10 - 0.5));
    var mCol = mix(vec3<f32>(0.085, 0.055, 0.050) * (0.65 + 0.55 * m3), mix(vec3<f32>(1.65, 0.32, 0.03), vec3<f32>(3.15, 1.65, 0.34), smoothstep(0.62, 0.96, crack)), clamp(crack * 1.15 + 0.10, 0.0, 1.0));
    mCol = mCol / (vec3<f32>(0.88) + mCol * 0.18);
    return vec4<f32>(mix(mix(mCol, atmoFogColor, fogBlend), horizonFallback, edgeFade), smootherstep(0.0, 0.6, depthM) * 0.985);
  }

  // Exact `storm-meadow/sea.js` 256-wave-packet spectrum + 16-step crest-to-trough parallax raymarch
  let gEff = clamp(u.planet.gravity, 0.12, 4.0) * 9.81;
  let speed = 0.35 + speedNorm * 6.4;
  let atmoGateW = smoothstep(0.02, 0.20, atmo);
  let solventAmp = select(select(0.88, 0.72, isAmmonia), 0.46, isMethane);
  let swAmp = solventAmp * (0.04 * atmoGateW + 0.96 * pow(seaState, 0.78));
  let chAmp = solventAmp * (0.015 * atmoGateW + 1.05 * seaState);
  let flat = vec2<f32>(dot(in.patchXZ, side2), dot(in.patchXZ, wind2));
  let depthDamp = smoothstep(0.0, 2.8, depthM) * (1.0 - seaIceMask);
  let parallaxFade = 1.0 - smootherstep(420.0, 3200.0, dist);
  let swOff = vec2<f32>(0.34, 0.53); let chOff = vec2<f32>(0.72, 0.81);
  let swH = 2.67 * swAmp * depthDamp; let chH = 0.61 * chAmp * depthDamp;

  var surface: f32 = 0.0;
  var hit = flat;
  if (parallaxFade > 0.01 && !isUnderwater && depthDamp > 0.04 && ray.y < -0.002) {
    let rayEN = vec2<f32>(ray.x, -ray.z);
    let parallax = vec2<f32>(dot(rayEN, side2), dot(rayEN, wind2)) / max(-ray.y, 0.046);
    let limit = max(0.08, 2.4 * swAmp) * depthDamp * parallaxFade;
    let stepH = (2.0 * limit) / 16.0;
    surface = -limit;
    var previous: f32 = 0.0;
    for (var i: u32 = 0u; i <= 16u; i = i + 1u) {
      let h = limit - f32(i) * stepH;
      let pS = flat - parallax * h;
      let err = twSeaBandHeight(pS, 244.0, swH, swOff, tSec, gEff, waterLod)
              + twSeaBandHeight(pS, 57.0, chH, chOff, tSec, gEff, waterLod) - h;
      if (err >= 0.0) {
        surface = select(h + (err / max(err - previous, 1e-5)) * stepH, limit, i == 0u);
        break;
      }
      previous = err;
    }
    hit = flat - parallax * surface;
  }

  let longW = twSeaBandSample(hit, 244.0, swH, swOff, tSec, gEff, waterLod);
  let medW = twSeaBandSample(hit, 57.0, chH, chOff, tSec, gEff, waterLod);
  let flow = hit - vec2<f32>(0.0, tSec * speed * 0.5);
  let group = smField(flow * smCellsPer(34.0)) - vec4<f32>(0.5);
  let shift = smField(flow * smCellsPer(7.0)) - vec4<f32>(0.5);
  let p = hit + shift.rg * 2.15 + group.ba * 6.2;

  let foamPoint = p - vec2<f32>(0.0, tSec * speed * 0.58);
  let foamRot = twRot2(foamPoint, 0.72) * 1.35 + shift.gr * 0.18;
  let sprayA = textureSampleLevel(stormCloudTex, stormSampler, foamPoint * vec2<f32>(0.135, 0.145) + shift.br * 0.18, max(0.0, waterLod - 2.9)) - vec4<f32>(0.5);
  let sprayB = textureSampleLevel(stormCloudTex, stormSampler, foamRot * 0.115, max(0.0, waterLod - 2.7)) - vec4<f32>(0.5);
  let spray = sprayA * 0.58 + sprayB * 0.42;
  let eddy = textureSampleLevel(stormCloudTex, stormSampler, (p - vec2<f32>(0.0, tSec * speed * 0.33)) * vec2<f32>(0.52, 0.46) + spray.ba * 0.18, max(0.0, waterLod - 1.2)) - vec4<f32>(0.5);

  let strength = windStr * (group.g * 0.6 + shift.b * 0.33 + 1.0);
  let capillary = smoothstep(0.01, 0.14, windStr) * 0.18;
  let roughness = (capillary + strength * 0.58) * (surface * 0.29 + 1.0) * (1.0 - seaIceMask);
  let small = (eddy.rg * 1.18 + spray.gb * 0.85) * 0.42;
  let gradient = longW.gradient + medW.gradient + small * roughness;
  let slopeEN = side2 * gradient.x + wind2 * gradient.y;
  let normal = normalize(vec3<f32>(-slopeEN.x * (1.0 - seaIceMask), 1.0, slopeEN.y * (1.0 - seaIceMask)));
  let hitEN = side2 * hit.x + wind2 * hit.y;
  let cloudSun = smCloudBreaks(hitEN, tSec, wind2, cloudCov, windStr);

  // Drifting surface algae blooms & Sargassum mats
  let hasBio = (u.flags.x > 0.5 || u.oceanShallow.w > 0.5) && isMolten < 0.5;
  var bloomMask: f32 = 0.0; var matMask: f32 = 0.0; var matDetail: f32 = 0.5;
  if (hasBio && seaIceMask < 0.95 && depthM < 160.0 && (freezingK <= 1.0 || in.tempK > freezingK + 12.0)) {
    let dTW = select(in.tempK - 273.15, in.tempK - freezingK, freezingK > 1.0);
    let gate = (1.0 - smootherstep(95.0, 160.0, depthM)) * select(1.0, smootherstep(freezingK + 12.0, freezingK + 17.0, in.tempK), freezingK > 1.0) * (1.0 - smootherstep(58.0, 88.0, dTW)) * (1.0 - seaIceMask);
    let aD = vec3<f32>(tSec * 0.64, 0.0, -tSec * 0.42) * (0.15 + speedNorm * 0.85);
    let b1 = noise3DPlanetCell(splitPlanetCell(aCell, aFrac, lp + aD, 8u), seed + 31121u);
    let b2 = noise3DPlanetCell(splitPlanetCell(aCell, aFrac, lp + aD * 0.65, 7u), seed + 31799u);
    bloomMask = smoothstep(0.46, 0.78, b1 * 0.60 + b2 * 0.40) * (0.38 + 0.62 * exp(-depthM * 0.012)) * gate;
    let mFade = 1.0 - smootherstep(1200.0, 2800.0, dist);
    if (mFade > 0.005) {
      let mC = noise3DPlanetCell(splitPlanetCell(aCell, aFrac, lp + aD * 1.1, 5u), seed + 32413u);
      matDetail = noise3DPlanetCell(splitPlanetCell(aCell, aFrac, lp + aD * 1.35, 3u), seed + 32993u);
      matMask = smoothstep(0.42, 0.74, mC * 0.62 + matDetail * 0.38) * smoothstep(0.48, 0.72, b1 * 0.55 + mC * 0.45) * mFade * gate;
    }
  }

  // Underwater Snell's window
  if (isUnderwater) {
    let underN = -normal; let ndvU = max(0.0, dot(underN, V)); let snell = smoothstep(0.56, 0.72, ndvU);
    let subDepth = clamp(-u.cameraMeta.x / 180.0, 0.0, 1.0);
    let waterFogCol = mix(u.oceanShallow.rgb, u.oceanDeep.rgb, smoothstep(0.0, 0.72, subDepth)) * (0.20 + 0.80 * dayFactor);
    let tirCol = mix(u.oceanDeep.rgb, u.oceanShallow.rgb * 0.65, ndvU * 0.55) * (0.28 + 0.72 * dayFactor);
    let sunG = pow(max(0.0, dot(reflect(-L, underN), -V)), 42.0) * dayFactor * 0.85;
    let winCol = mix(skyReflectCol * 1.25, starTint * 1.65, clamp(sunG, 0.0, 0.95));
    var underCol = mix(mix(tirCol, winCol, snell), mix(u.oceanShallow.rgb, u.ice.rgb, 0.55) * (0.25 + 0.75 * dayFactor), smootherstep(0.10, 0.70, seaIceMask));
    underCol = mix(underCol, waterFogCol, clamp(1.0 - exp(-dist * mix(0.0085, 0.018, subDepth)), 0.0, 0.96));
    return vec4<f32>(underCol, clamp(mix(0.92, 0.42, snell * (1.0 - seaIceMask)) * smoothstep(0.0, 1.5, depthM), 0.0, 0.98));
  }

  // Exact `storm-meadow/sea.js` lighting, crest translucency, solar glitter & sheared foam
  let reflected = reflect(ray, normal);
  let grazing = pow(1.0 - clamp(-dot(ray, normal), 0.0, 1.0), 4.0);
  let sunLen = length(L.xz);
  let sunward = select(vec2<f32>(1.0, 0.0), L.xz / max(sunLen, 1e-4), sunLen > 1e-4);
  let refEN = vec2<f32>(reflected.x, -reflected.z);
  let facing = max(0.0, dot(refEN, sunward));
  let lateral = dot(refEN, vec2<f32>(sunward.y, -sunward.x));

  let csmWater = envEvalCsmShadow(in.relPos, dist, normal, L);
  let skyAnalytic = twSkylight(reflected, tSec, wind2, dayFactor, atmo, speedNorm, cloudCov, roughness);
  let skyIbl = envSampleSpecularIbl(reflected, 0.06);
  let sky = mix(skyAnalytic, skyIbl * 0.85 + skyAnalytic * 0.22, clamp(envU.iblMeta.y * 0.72, 0.0, 0.78));
  let light = (group.a * 0.52 + shift.a * 0.2 + 1.06) * (0.45 + 0.55 * cloudSun * csmWater);
  let crest = longW.crest * 0.68 + medW.crest * 0.55 + eddy.b * 0.26;
  let thin = smoothstep(-0.55, 1.1, surface + crest * 1.37) * depthDamp;
  let deepBase = select(select(mix(vec3<f32>(0.073, 0.122, 0.158), u.oceanDeep.rgb * 0.45, 0.42), mix(u.oceanDeep.rgb, vec3<f32>(0.03, 0.09, 0.24), 0.55), isAmmonia), mix(u.oceanDeep.rgb, vec3<f32>(0.06, 0.03, 0.015), 0.55), isMethane);
  let thinBase = select(select(mix(vec3<f32>(0.166, 0.265, 0.288), u.oceanShallow.rgb * 0.72, 0.36), mix(u.oceanShallow.rgb, vec3<f32>(0.08, 0.36, 0.52), 0.50), isAmmonia), mix(u.oceanShallow.rgb, vec3<f32>(0.26, 0.14, 0.045), 0.50), isMethane);
  var deep = mix(deepBase, thinBase, thin);
  if (bloomMask > 0.005) { deep = mix(deep, mix(u.oceanShallow.rgb * vec3<f32>(0.55, 1.15, 0.72), u.flora.rgb, 0.58), bloomMask * 0.56); }

  let visible = smoothstep(-0.77, 0.0, reflected.y) * 0.32 + 0.68;
  let dayGlow = dot(vec2<f32>(normal.x, -normal.z), sunward) * 0.18 * dayFactor * cloudSun;
  var waterLit = (mix(deep, sky, (grazing * 0.59 + 0.3) * visible) + starTint * vec3<f32>(1.0, 0.94, 0.85) * dayGlow) * light;

  // Dual-layer drifting Worley seabed caustics refracted onto shallow beds (`depthM < 12 m`)
  if (depthM < 12.0 && dist < 260.0 && seaIceMask < 0.95 && matMask < 0.95) {
    let cW = smoothstep(0.06, 0.75, depthM) * (1.0 - smoothstep(4.5, 12.0, depthM)) * (1.0 - smoothstep(85.0, 260.0, dist)) * exp(-depthM * 0.16) * dayFactor * cloudSun * (1.0 - seaIceMask) * (1.0 - matMask);
    let cVal = twBedCaustics(hitEN, slopeEN, depthM, clamp(0.42 + length(slopeEN) * 1.45, 0.28, 1.15), tSec, seed);
    let cTint = select(select(vec3<f32>(0.58, 1.04, 0.96), vec3<f32>(0.48, 0.88, 1.12), isAmmonia), vec3<f32>(0.92, 0.62, 0.24), isMethane);
    waterLit = waterLit + cTint * starTint * (cVal * cW * select(0.55, 0.26, isMethane));
  }

  let opening = exp((facing - 1.0) * 14.0);
  let gLat = lateral / 0.054; let gEl = (reflected.y - clamp(L.y * 0.42, 0.08, 0.38)) / 0.178;
  let glint = exp(-(gLat * gLat + gEl * gEl));
  let daylight = opening * (glint * 0.96 + 0.34) * (smoothstep(-0.15, 0.075, reflected.y) * 0.68 + 0.32) * dayFactor * smoothstep(0.24, 0.82, cloudSun) * csmWater * envSunTransmittance();
  let secW = envEvalSecondaryLights(normal, V, 0.08, 0.88, 0.0, 1.0);
  waterLit = waterLit + (starTint * vec3<f32>(1.0, 0.915, 0.78) * daylight + secW.spec * 1.15 + secW.diff * 0.16) * (1.0 - seaIceMask) * (1.0 - matMask * 0.85);
  if (u.auroraLight.w > 0.002) {
    let aurHorz = vec2<f32>(u.auroraDir.x, -u.auroraDir.z);
    let aurHLen = length(aurHorz);
    let aurWard = select(vec2<f32>(0.0, 1.0), aurHorz / max(aurHLen, 1e-4), aurHLen > 1e-4);
    let aurFacing = max(0.0, dot(refEN, aurWard));
    let aurLat = dot(refEN, vec2<f32>(aurWard.y, -aurWard.x));
    let aurOpen = exp((aurFacing - 1.0) * 6.5);
    let aurGlint = exp(-(aurLat * aurLat / 0.032 + pow((reflected.y - clamp(u.auroraDir.y * 0.55, 0.10, 0.48)) / 0.24, 2.0)));
    let aurRimCol = mix(u.auroraLight.rgb, u.auroraLight.rgb * vec3<f32>(1.18, 0.88, 1.38), u.auroraDir.w);
    waterLit = waterLit + aurRimCol * aurOpen * (aurGlint * 1.35 + 0.42) * (smoothstep(-0.12, 0.12, reflected.y) * 0.72 + 0.28) * 1.65 * (1.0 - seaIceMask) * (1.0 - matMask * 0.80);
  }

  if (matMask > 0.005) {
    let matBase = mix(u.flora.rgb * 0.85, u.flora.rgb * vec3<f32>(1.15, 1.10, 0.65), matDetail);
    waterLit = mix(waterLit, matBase * (skyReflectCol * 0.48 + starTint * max(0.18, dot(normal, L) * cloudSun) * 0.96), matMask * 0.92);
  }

  let whitecapGate = smoothstep(0.08, 0.42, windStr);
  let shoreAmp = 0.14 + 0.86 * smoothstep(0.02, 0.38, windStr);
  let breaking = crest - gradient.y * 0.14 + group.b * 0.16 + (strength - 1.0) * 0.095;
  let froth = smoothstep(-0.15, 0.14, spray.a + eddy.a * 0.6);
  let spill = smoothstep(0.145, 0.406, breaking + spray.r * 0.36);
  let trail = smoothstep(0.14, 0.38, breaking + longW.gradient.y * 0.9);
  let shoreFoam = (1.0 - smoothstep(0.10, 0.90, depthM)) * smoothstep(0.0, 0.10, depthM) * (0.62 + 0.38 * sin(depthM * 3.6 - tSec * (0.55 + speedNorm * 1.85))) * shoreAmp;
  let foamFade = 1.0 - smootherstep(1800.0, 5200.0, dist);
  let foam = clamp(max(shoreFoam * 0.72, (spill * (froth * 0.73 + 0.27) + trail * froth * 0.24) * whitecapGate * depthDamp) * foamFade * (1.0 - seaIceMask) * select(1.0, 0.36, isMethane), 0.0, 0.92);
  let foamCol = select(select(vec3<f32>(0.493, 0.523, 0.525) * (0.45 + 0.55 * dayFactor), vec3<f32>(0.46, 0.58, 0.66), isAmmonia), vec3<f32>(0.54, 0.39, 0.22), isMethane) + u.auroraLight.rgb * 0.65;
  waterLit = waterLit + foamCol * foam;

  let seaIceCol = mix(mix(u.oceanShallow.rgb, u.ice.rgb, 0.58), u.ice.rgb, smootherstep(0.42, 1.0, seaIceMask));
  var outCol = mix(waterLit, seaIceCol * (skyReflectCol * 0.45 + u.auroraLight.rgb * 0.85 + starTint * max(0.0, L.y) * 1.15), smootherstep(0.05, 0.65, seaIceMask));
  let trans = exp(-depthM * select(0.11, 0.16, isMethane));
  let shoreFeather = smoothstep(0.0, 0.85, depthM);
  var outAlpha = mix(max(clamp(1.0 - trans * 0.88, 0.34, 0.985), grazing * 0.78), 1.0, smootherstep(0.25, 0.80, seaIceMask)) * shoreFeather;
  outAlpha = max(max(outAlpha, matMask * 0.92 * shoreFeather), foam * 0.80);
  outCol = outCol / (vec3<f32>(1.0) + outCol * 0.28);
  return vec4<f32>(mix(mix(outCol, atmoFogColor, fogBlend), horizonFallback, edgeFade), clamp(outAlpha, 0.0, 1.0));
}
