// Zook Astro — Stage 5 Translucent 3D Dispersive Liquid Ocean & Exotic Solvent Shader (WGSL)
//
// Portions adapted from Gaussian-Splat-Lite (`storm-meadow/sea.js`, `waves.js`,
// `water-simulation/water.js`, Apache-2.0): gravity-capillary dispersive wave packets,
// 10-step crest-to-trough parallax raymarch, backlit crest translucency, anisotropic
// wind-sheared breaking whitecaps, elongated solar glitter path, and drifting dual-layer
// Worley seabed caustics. Concatenated after `samplePlanet.wgsl`, `planetCellNoise.wgsl`,
// and `terrainCityField.wgsl`.

struct TerrainUniforms {
  viewProj: mat4x4<f32>, planet: PlanetParams, anchorDir: vec4<f32>, east: vec4<f32>, north: vec4<f32>,
  cameraMeta: vec4<f32>, sunDir: vec4<f32>, flags: vec4<f32>, oceanDeep: vec4<f32>, oceanShallow: vec4<f32>,
  landLow: vec4<f32>, landHigh: vec4<f32>, flora: vec4<f32>, ice: vec4<f32>, atmo: vec4<f32>,
  starColor: vec4<f32>, skyHorizon: vec4<f32>, extra: vec4<f32>, anchorCell: vec4<i32>, anchorFrac: vec4<f32>,
  tileRelCam: vec4<f32>, colonyMeta: vec4<f32>, colonyColor: vec4<f32>, colonyStyle: vec4<f32>,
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

fn twHash1(n: u32) -> f32 {
  var x = ((n >> 16u) ^ n) * 0x45d9f3bu; x = ((x >> 16u) ^ x) * 0x45d9f3bu;
  return f32(((x >> 16u) ^ x) & 0x00ffffffu) / 16777216.0;
}
fn twWindDir(seed: u32) -> vec2<f32> { let ang = twHash1(seed + 4127u) * 6.283185307; return vec2<f32>(cos(ang), sin(ang)); }
fn twWrapPhase(ph: f32) -> f32 { return ph - floor(ph * 0.15915494309) * 6.28318530718; }
fn twRot2(p: vec2<f32>, ang: f32) -> vec2<f32> { let c = cos(ang); let s = sin(ang); return vec2<f32>(p.x * c - p.y * s, p.x * s + p.y * c); }
fn twHash2i(ix: i32, iz: i32, seed: u32) -> vec2<f32> {
  let h0 = pcgMixU32((bitcast<u32>(ix) * 0x27d4eb2du) ^ (bitcast<u32>(iz) * 0x165667b1u) ^ (seed * 0x9e3779b9u));
  return vec2<f32>(f32(h0 & 0x00ffffffu), f32(pcgMixU32(h0 ^ 0x85ebca6bu) & 0x00ffffffu)) * (1.0 / 16777216.0);
}
fn twWorley2D(p: vec2<f32>, seed: u32) -> f32 {
  let cell = floor(p); let frac = p - cell; let bx = i32(cell.x); let bz = i32(cell.y);
  var minD: f32 = 8.0;
  for (var dz: i32 = -1; dz <= 1; dz = dz + 1) {
    for (var dx: i32 = -1; dx <= 1; dx = dx + 1) {
      let d = vec2<f32>(f32(dx), f32(dz)) + twHash2i(bx + dx, bz + dz, seed) * 0.72 + vec2<f32>(0.14) - frac;
      minD = min(minD, dot(d, d));
    }
  }
  return sqrt(minD);
}
// Dual-layer drifting Worley/Voronoi seabed caustics (`water.js` `bedLight()`).
fn twBedCaustics(xz: vec2<f32>, slopeEN: vec2<f32>, depthM: f32, lively: f32, tSec: f32, seed: u32) -> f32 {
  let pushed = xz + slopeEN * (clamp(depthM * 0.28, 0.08, 1.95) * 2.5);
  let c1 = pow(min(1.0, twWorley2D(twRot2(pushed, 0.42) * 0.74 + vec2<f32>(3.7, tSec * 0.24), seed + 19001u) * 1.5), 1.45);
  let c2 = pow(min(1.0, twWorley2D(twRot2(pushed, 2.08) * 1.14 + vec2<f32>(11.3, tSec * 0.38), seed + 19333u) * 1.5), 1.45);
  return max(0.0, min(c1, c2) - 0.09) * 2.85 * lively * clamp(depthM / 0.85, 0.25, 1.45);
}
fn twOmega(k: f32, gEff: f32, sigmaRho: f32) -> f32 { return sqrt(max(1e-5, gEff * k + sigmaRho * k * k * k)); }

// Fast 2-band dispersive curved wave-packet height (vertex displacement & 10-step parallax raymarch).
fn twEvalSwellHeight(wPos: vec2<f32>, tSec: f32, gEff: f32, sigmaRho: f32, ampScale: f32, includeChop: bool) -> f32 {
  var k0 = array<f32, 3>(0.1083, 0.1532, 0.2027); var ang0 = array<f32, 3>(0.07, -0.34, 0.43);
  var wt0 = array<f32, 3>(0.46, 0.32, 0.22); var ph0 = array<f32, 3>(0.4, 2.1, 4.3);
  let g0 = wPos - vec2<f32>(0.0, (0.5 * twOmega(0.145, gEff, sigmaRho) / 0.145) * tSec);
  let env0 = 0.58 + 0.42 * sin(g0.x * 0.023 + g0.y * 0.017 + 0.6) * cos(g0.x * 0.015 - g0.y * 0.021 + 1.9);
  var hSum: f32 = 0.0;
  for (var i: u32 = 0u; i < 3u; i = i + 1u) {
    let k = k0[i]; let s = sin(twWrapPhase(dot(wPos, vec2<f32>(sin(ang0[i]), cos(ang0[i]))) * k - twOmega(k, gEff, sigmaRho) * tSec + ph0[i]));
    hSum = hSum + wt0[i] * (s + 0.20 * (s * s - 0.5));
  }
  var totalH = hSum * (0.92 * ampScale * env0);
  if (includeChop) {
    var k1 = array<f32, 3>(0.359, 0.5325, 0.7953); var ang1 = array<f32, 3>(-0.21, 0.52, -0.68);
    var wt1 = array<f32, 3>(0.44, 0.33, 0.23); var ph1 = array<f32, 3>(1.1, 3.6, 5.2);
    let g1 = wPos - vec2<f32>(0.0, (0.5 * twOmega(0.52, gEff, sigmaRho) / 0.52) * tSec);
    let env1 = 0.54 + 0.46 * sin(g1.x * 0.068 - g1.y * 0.052 + 2.4) * cos(g1.x * 0.049 + g1.y * 0.061 + 0.8);
    var cSum: f32 = 0.0;
    for (var j: u32 = 0u; j < 3u; j = j + 1u) {
      let k = k1[j]; let s = sin(twWrapPhase(dot(wPos, vec2<f32>(sin(ang1[j]), cos(ang1[j]))) * k - twOmega(k, gEff, sigmaRho) * tSec + ph1[j]));
      cSum = cSum + wt1[j] * (s + 0.22 * (s * s - 0.5));
    }
    totalH = totalH + cSum * (0.34 * ampScale * env1);
  }
  return totalH;
}

struct TwWaveField { waveH: f32, gradW: vec2<f32>, crest: f32, groupMod: f32, swellGradY: f32, };

// Full 2-band dispersive swell + 6 rotated multi-direction capillary wavelets (zero grid stripes).
fn twEvalFullWaves(
  wPos: vec2<f32>, tSec: f32, gEff: f32, sigmaRho: f32, ampScale: f32, dist: f32, swellFade: f32, rippleFade: f32
) -> TwWaveField {
  var waveH: f32 = 0.0; var gradW = vec2<f32>(0.0); var crest: f32 = 0.0; var swellGradY: f32 = 0.0;
  let g0 = wPos - vec2<f32>(0.0, (0.5 * twOmega(0.145, gEff, sigmaRho) / 0.145) * tSec);
  let gSig0 = sin(g0.x * 0.023 + g0.y * 0.017 + 0.6) * cos(g0.x * 0.015 - g0.y * 0.021 + 1.9);
  let g1 = wPos - vec2<f32>(0.0, (0.5 * twOmega(0.52, gEff, sigmaRho) / 0.52) * tSec);
  let gSig1 = sin(g1.x * 0.068 - g1.y * 0.052 + 2.4) * cos(g1.x * 0.049 + g1.y * 0.061 + 0.8);

  if (swellFade > 0.005) {
    var k0 = array<f32, 3>(0.1083, 0.1532, 0.2027); var ang0 = array<f32, 3>(0.07, -0.34, 0.43);
    var wt0 = array<f32, 3>(0.46, 0.32, 0.22); var ph0 = array<f32, 3>(0.4, 2.1, 4.3);
    let a0 = 0.92 * ampScale * (0.58 + 0.42 * gSig0) * swellFade;
    for (var i: u32 = 0u; i < 3u; i = i + 1u) {
      let k = k0[i]; let dir = vec2<f32>(sin(ang0[i]), cos(ang0[i]));
      let ph = twWrapPhase(dot(wPos, dir) * k - twOmega(k, gEff, sigmaRho) * tSec + ph0[i]);
      let s = sin(ph); let c = cos(ph); let amp = a0 * wt0[i];
      waveH = waveH + amp * (s + 0.20 * (s * s - 0.5));
      let dg = amp * k * c * (1.0 + 0.40 * s);
      gradW = gradW + dir * dg; swellGradY = swellGradY + dir.y * dg;
      crest = crest + amp * (s + 0.35 * (s * s - c * c)) * 0.68;
    }
    var k1 = array<f32, 3>(0.359, 0.5325, 0.7953); var ang1 = array<f32, 3>(-0.21, 0.52, -0.68);
    var wt1 = array<f32, 3>(0.44, 0.33, 0.23); var ph1 = array<f32, 3>(1.1, 3.6, 5.2);
    let a1 = 0.34 * ampScale * (0.54 + 0.46 * gSig1) * swellFade * (1.0 - smoothstep(260.0, 2600.0, dist));
    for (var j: u32 = 0u; j < 3u; j = j + 1u) {
      let k = k1[j]; let dir = vec2<f32>(sin(ang1[j]), cos(ang1[j]));
      let ph = twWrapPhase(dot(wPos, dir) * k - twOmega(k, gEff, sigmaRho) * tSec + ph1[j]);
      let s = sin(ph); let c = cos(ph); let amp = a1 * wt1[j];
      waveH = waveH + amp * (s + 0.22 * (s * s - 0.5));
      gradW = gradW + dir * (amp * k * c * (1.0 + 0.44 * s));
      crest = crest + amp * (s + 0.35 * (s * s - c * c)) * 1.15;
    }
  }
  if (rippleFade > 0.005) {
    var capK = array<f32, 6>(1.85, 2.92, 4.65, 7.39, 12.08, 20.27); var capAmp = array<f32, 6>(0.056, 0.036, 0.022, 0.013, 0.0075, 0.0042);
    var capAng = array<f32, 6>(0.58, 2.674, 4.769, 1.31, 3.404, 5.499); var capPh = array<f32, 6>(0.7, 2.4, 4.1, 1.3, 3.8, 5.5);
    let warpP = wPos + vec2<f32>(gSig0 * 0.45 + gSig1 * 0.22, gSig1 * 0.38 - gSig0 * 0.25);
    for (var ci: u32 = 0u; ci < 6u; ci = ci + 1u) {
      let k = capK[ci]; let lambda = 6.2831853 / k;
      let dFade = 1.0 - smoothstep(16.0 * lambda, 76.0 * lambda, dist);
      if (dFade > 0.005) {
        let dir = vec2<f32>(cos(capAng[ci]), sin(capAng[ci]));
        let w = twOmega(k, gEff, sigmaRho);
        let pkCoord = dot(warpP, vec2<f32>(-dir.y, dir.x)) * (k * 0.28) + dot(warpP, dir) * (k * 0.14) - tSec * (0.05 * w);
        let amp = capAmp[ci] * ampScale * (0.55 + 0.45 * sin(twWrapPhase(pkCoord + capPh[ci] * 2.1))) * dFade * rippleFade;
        let ph = twWrapPhase(dot(warpP, dir) * k - w * tSec + capPh[ci]);
        let s = sin(ph);
        waveH = waveH + amp * s;
        gradW = gradW + dir * (amp * k * cos(ph));
        crest = crest + amp * s * 1.8;
      }
    }
  }
  return TwWaveField(waveH, gradW, crest, clamp(0.5 + 0.5 * (gSig0 * 0.65 + gSig1 * 0.35), 0.0, 1.0), swellGradY);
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
  let freezingK = u.sunDir.w;
  let isMolten = u.flags.z;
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
      let cp = settlement.cities[ci];
      let cFlags = cityPointFlags(cp);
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
  let depthDamp = clamp(max(0.0, waterDepthM) / 7.5, 0.0, 1.0);
  let wind2 = twWindDir(u.planet.planetSeed);
  let side2 = vec2<f32>(-wind2.y, wind2.x);
  let wPos = vec2<f32>(dot(xz, side2), dot(xz, wind2));
  let gEff = clamp(u.planet.gravity, 0.12, 4.0) * 9.81;
  let sigmaRho = select(select(7.3e-5, 4.2e-5, isAmmonia), 2.8e-5, isMethane);
  let ampScale = select(select(select(0.55, 0.46, isAmmonia), 0.28, isMethane), 0.18, isMolten > 0.5);
  let waveDisp = twEvalSwellHeight(wPos, u.cameraMeta.w * select(1.0, 0.22, isMolten > 0.5), gEff, sigmaRho, ampScale, false)
    * depthDamp * (1.0 - seaIceMask) * (1.0 - deckLiftT) * (1.0 - smoothstep(12.0, 64.0, cellSize));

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
  let skyReflectCol = mix(vec3<f32>(0.03, 0.05, 0.10), mix(u.atmo.rgb * vec3<f32>(0.42, 0.68, 1.08), u.skyHorizon.rgb * 0.72, 0.24), dayFactor * max(0.25, atmo));

  let isUnderwater = u.flags.y > 0.5 && u.planet.seaLevel > 0.001 && u.cameraMeta.x < 0.0;
  let dH = -max(0.0, min(u.east.w, 22000.0)) / (8400.0 / max(0.2, u.planet.gravity));
  let baroRatio = select(1.0 - 0.5 * dH, (1.0 - exp(-dH)) / dH, abs(dH) > 0.02);
  let localFogP = clamp(pressureBar * clamp(baroRatio, 0.08, 4.5), 0.0, 200.0);
  let fogDensity = smoothstep(0.005, 0.12, localFogP) * clamp(atmo * 0.92 + clamp(log2(1.0 + localFogP) * 0.22, 0.0, 0.55), 0.0, 0.98);
  let fogBlend = clamp((1.0 - exp(-dist * (2.6 / max(u.extra.x, 1200.0)) * clamp(baroRatio, 0.18, 3.2))) * fogDensity, 0.0, 0.96);
  let edgeFade = smoothstep(max(78000.0, u.extra.x * 1.05), max(128000.0, u.extra.x * 1.48), dist);
  let atmoFogColor = mix(vec3<f32>(0.02, 0.032, 0.064), u.skyHorizon.rgb, dayFactor) * (0.35 + 0.65 * dayFactor);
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
  // Aquatic / floating causeway decks & faint underwater transit tubes across unfrozen ocean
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
  // Molten silicate magma seas: viscous crust plates + HDR glowing convection cracks
  if (isMolten > 0.5) {
    let mt = u.cameraMeta.w * 0.16;
    let m1 = noise3DPlanetCell(splitPlanetCell(aCell, aFrac, lp + vec3<f32>(mt * 25.6, 0.0, -mt * 20.48), 6u), seed + 15013u);
    let d2 = vec3<f32>(-mt * 16.0, mt * 6.4, mt * 12.8);
    let m2 = noise3DPlanetCell(splitPlanetCell(aCell, aFrac, lp + d2, 5u), seed + 15401u);
    let m3 = noise3DPlanetCell(splitPlanetCell(aCell, aFrac, lp - d2 * 0.5, 3u), seed + 15731u);
    let crack = 1.0 - smootherstep(0.0, 0.17, abs(m1 * 0.60 + m2 * 0.30 + m3 * 0.10 - 0.5));
    var mCol = mix(vec3<f32>(0.085, 0.055, 0.050) * (0.65 + 0.55 * m3), mix(vec3<f32>(1.65, 0.32, 0.03), vec3<f32>(3.15, 1.65, 0.34), smoothstep(0.62, 0.96, crack)), clamp(crack * 1.15 + 0.10, 0.0, 1.0));
    mCol = mCol / (vec3<f32>(0.88) + mCol * 0.18);
    return vec4<f32>(mix(mix(mCol, atmoFogColor, fogBlend), horizonFallback, edgeFade), smootherstep(0.0, 0.6, depthM) * 0.985);
  }

  // Gravity-capillary dispersive wave synthesis + 10-step crest-to-trough parallax raymarch (`sea.js` L56-70)
  let waterHigh = ((u.anchorCell.w >> 8) & 1) != 0;
  let tSec = u.cameraMeta.w;
  let gEff = clamp(u.planet.gravity, 0.12, 4.0) * 9.81;
  let sigmaRho = select(select(7.3e-5, 4.2e-5, isAmmonia), 2.8e-5, isMethane);
  let ampScale = select(select(1.0, 0.85, isAmmonia), 0.52, isMethane);
  let wind2 = twWindDir(seed); let side2 = vec2<f32>(-wind2.y, wind2.x);
  let flatWind = vec2<f32>(dot(in.patchXZ, side2), dot(in.patchXZ, wind2));
  let depthDamp = clamp(depthM / 7.5, 0.0, 1.0) * (1.0 - seaIceMask);

  let swellFade = select(0.0, 1.0 - smootherstep(2400.0, 28000.0, dist), waterHigh);
  let rippleFade = select(0.0, 1.0 - smootherstep(180.0, 2400.0, dist), waterHigh);
  let parallaxFade = select(0.0, 1.0 - smootherstep(380.0, 2600.0, dist), waterHigh);

  var hitWind = flatWind; var surfaceH: f32 = 0.0;
  if (parallaxFade > 0.01 && !isUnderwater && depthDamp > 0.04 && ray.y < -0.002) {
    let rayEN = vec2<f32>(ray.x, -ray.z);
    let parallax = vec2<f32>(dot(rayEN, side2), dot(rayEN, wind2)) / max(-ray.y, 0.055);
    let limit = 1.38 * ampScale * depthDamp * parallaxFade;
    let stepH = (2.0 * limit) / 10.0;
    var prevErr: f32 = -1.0; var hitFound = false;
    for (var st: u32 = 0u; st <= 10u; st = st + 1u) {
      let h = limit - f32(st) * stepH;
      let err = twEvalSwellHeight(flatWind - parallax * h, tSec, gEff, sigmaRho, ampScale * depthDamp * parallaxFade, true) - h;
      if (err >= 0.0) {
        surfaceH = select(h + (err / max(err - prevErr, 1e-5)) * stepH, limit, st == 0u);
        hitFound = true; break;
      }
      prevErr = err;
    }
    if (!hitFound) { surfaceH = -limit; }
    hitWind = flatWind - parallax * surfaceH;
  }

  let wf = twEvalFullWaves(hitWind, tSec, gEff, sigmaRho, ampScale, dist, swellFade * depthDamp, rippleFade * (0.30 + 0.70 * depthDamp));
  let hitEN = side2 * hitWind.x + wind2 * hitWind.y;
  let hitLp = u.east.xyz * hitEN.x + u.north.xyz * hitEN.y;

  // Anisotropic wind-sheared streak breakup (eliminates regular reflection grid)
  let windDrift = tSec * (2.6 + sqrt(gEff * 0.14));
  let streakN = noise3DPlanetCell(splitPlanetCell(aCell, aFrac, u.east.xyz * (hitWind.x * 1.36) + u.north.xyz * (hitWind.y * 0.40 - windDrift * 0.96), 2u), seed + 16703u);
  let eddyN = noise3DPlanetCell(splitPlanetCell(aCell, aFrac, u.east.xyz * (hitWind.x * 1.15) + u.north.xyz * (hitWind.y * 0.85 - windDrift * 0.35), 1u), seed + 16927u);
  let gradW = wf.gradW + vec2<f32>(streakN - 0.5, eddyN - 0.5) * (0.19 * rippleFade * (1.0 - seaIceMask) * ampScale);
  let gradEN = side2 * gradW.x + wind2 * gradW.y;
  let waveN = normalize(vec3<f32>(-gradEN.x * (1.0 - seaIceMask), 1.0, gradEN.y * (1.0 - seaIceMask)));

  // Drifting surface algae blooms & floating Sargassum mats on living worlds
  let hasBio = u.flags.x > 0.5 && isMolten < 0.5;
  var bloomMask: f32 = 0.0; var matMask: f32 = 0.0; var matDetail: f32 = 0.5;
  if (hasBio && seaIceMask < 0.95 && depthM < 160.0 && (freezingK <= 1.0 || in.tempK > freezingK + 12.0)) {
    let dTWater = select(in.tempK - 273.15, in.tempK - freezingK, freezingK > 1.0);
    let algaeGate = (1.0 - smootherstep(95.0, 160.0, depthM)) * select(1.0, smootherstep(freezingK + 12.0, freezingK + 17.0, in.tempK), freezingK > 1.0)
      * (1.0 - smootherstep(58.0, 88.0, dTWater)) * (1.0 - seaIceMask);
    let aDrift = vec3<f32>(tSec * 0.64, 0.0, -tSec * 0.42);
    let bloom1 = noise3DPlanetCell(splitPlanetCell(aCell, aFrac, lp + aDrift, 8u), seed + 31121u);
    let bloom2 = noise3DPlanetCell(splitPlanetCell(aCell, aFrac, lp + aDrift * 0.65, 7u), seed + 31799u);
    bloomMask = smoothstep(0.46, 0.78, bloom1 * 0.60 + bloom2 * 0.40) * (0.38 + 0.62 * exp(-depthM * 0.012)) * algaeGate;
    let matFade = 1.0 - smootherstep(1200.0, 2800.0, dist);
    if (matFade > 0.005) {
      let mCoarse = noise3DPlanetCell(splitPlanetCell(aCell, aFrac, lp + aDrift * 1.1, 5u), seed + 32413u);
      matDetail = noise3DPlanetCell(splitPlanetCell(aCell, aFrac, lp + aDrift * 1.35, 3u), seed + 32993u);
      matMask = smoothstep(0.42, 0.74, mCoarse * 0.62 + matDetail * 0.38) * smoothstep(0.48, 0.72, bloom1 * 0.55 + mCoarse * 0.45) * matFade * algaeGate;
    }
  }

  // Underwater Snell's window + total internal reflection when looking UP from beneath sea level
  if (isUnderwater) {
    let underN = -waveN; let ndvUnder = max(0.0, dot(underN, V));
    let snell = smoothstep(0.56, 0.72, ndvUnder);
    let subDepth = clamp(-u.cameraMeta.x / 180.0, 0.0, 1.0);
    let waterFogCol = mix(u.oceanShallow.rgb, u.oceanDeep.rgb, smoothstep(0.0, 0.72, subDepth)) * (0.20 + 0.80 * dayFactor);
    let tirCol = mix(u.oceanDeep.rgb, u.oceanShallow.rgb * 0.65, ndvUnder * 0.55) * (0.28 + 0.72 * dayFactor);
    let sunGlint = pow(max(0.0, dot(reflect(-L, underN), -V)), 42.0) * dayFactor * 0.85;
    var windowCol = mix(skyReflectCol * 1.25, starTint * 1.65, clamp(sunGlint, 0.0, 0.95));
    if (matMask > 0.01 || bloomMask > 0.05) {
      let algaeTintU = mix(u.flora.rgb * 0.42, u.oceanShallow.rgb * vec3<f32>(0.45, 0.85, 0.48), 0.32) * (0.28 + 0.72 * dayFactor);
      windowCol = mix(windowCol, algaeTintU, clamp(matMask * 0.72 + bloomMask * 0.22, 0.0, 0.82));
    }
    var underCol = mix(mix(tirCol, windowCol, snell), mix(u.oceanShallow.rgb, u.ice.rgb, 0.55) * (0.25 + 0.75 * dayFactor), smootherstep(0.10, 0.70, seaIceMask));
    underCol = mix(underCol, waterFogCol, clamp(1.0 - exp(-dist * mix(0.0085, 0.018, subDepth)), 0.0, 0.96));
    return vec4<f32>(underCol, clamp(mix(0.92, 0.42, snell * (1.0 - seaIceMask)) * smoothstep(0.0, 1.5, depthM), 0.0, 0.98));
  }

  // Solvent-adaptive body + translucent backlit wave-crest subsurface glow
  let deepCol = select(select(u.oceanDeep.rgb * vec3<f32>(0.38, 0.64, 1.08), mix(u.oceanDeep.rgb, vec3<f32>(0.05, 0.14, 0.34), 0.45), isAmmonia),
    mix(u.oceanDeep.rgb, vec3<f32>(0.09, 0.05, 0.02), 0.48), isMethane);
  let shallowCol = select(select(u.oceanShallow.rgb * 1.08, mix(u.oceanShallow.rgb, vec3<f32>(0.12, 0.44, 0.62), 0.45), isAmmonia),
    mix(u.oceanShallow.rgb, vec3<f32>(0.34, 0.19, 0.06), 0.45), isMethane);
  let trans = exp(-depthM * select(0.075, 0.12, isMethane));
  var bodyCol = mix(deepCol, shallowCol, exp(-depthM * 0.05));
  if (bloomMask > 0.005) { bodyCol = mix(bodyCol, mix(u.oceanShallow.rgb * vec3<f32>(0.55, 1.15, 0.72), u.flora.rgb, 0.58), bloomMask * 0.62); }

  let sssTint = select(select(mix(u.oceanShallow.rgb * vec3<f32>(0.35, 1.24, 0.96), vec3<f32>(0.08, 0.58, 0.48), 0.55),
    vec3<f32>(0.12, 0.46, 0.76), isAmmonia), vec3<f32>(0.52, 0.24, 0.05), isMethane);
  let thin = smoothstep(-0.4, 1.0, wf.waveH + wf.crest) * depthDamp;
  let backLit = pow(max(0.0, dot(V, -L)), 2.6) * 0.72 + 0.28;
  bodyCol = mix(bodyCol, sssTint, thin * (0.42 + 0.44 * backLit) * (1.0 - matMask * 0.85));

  let ndl = max(0.0, dot(waveN, L));
  let ambient = mix(vec3<f32>(0.08, 0.09, 0.13), skyReflectCol, 0.55);
  var waterLit = bodyCol * (ambient * 0.42 + starTint * (ndl * 0.94 + thin * backLit * 0.42 * dayFactor));

  // Dual-layer drifting Worley seabed caustics refracted onto shallow beds (`depthM < 12 m`)
  if (waterHigh && depthM < 12.0 && dist < 260.0 && seaIceMask < 0.95 && matMask < 0.95) {
    let cW = smoothstep(0.06, 0.75, depthM) * (1.0 - smoothstep(4.5, 12.0, depthM)) * (1.0 - smoothstep(85.0, 260.0, dist))
      * exp(-depthM * 0.16) * dayFactor * (1.0 - seaIceMask) * (1.0 - matMask);
    let cVal = twBedCaustics(hitEN, gradEN, depthM, clamp(0.42 + length(gradEN) * 1.45, 0.28, 1.15), tSec, seed);
    let cTint = select(select(vec3<f32>(0.58, 1.04, 0.96), vec3<f32>(0.48, 0.88, 1.12), isAmmonia), vec3<f32>(0.92, 0.62, 0.24), isMethane);
    waterLit = waterLit + cTint * starTint * (cVal * cW * select(0.55, 0.26, isMethane));
  }

  // Schlick Fresnel sky reflection + elongated solar glitter path (`sea.js` L129-139)
  let ndv = max(0.0, dot(waveN, V));
  let f0 = select(0.02, 0.048, isMethane);
  let fresnel = f0 + (1.0 - f0) * pow(1.0 - ndv, 5.0);
  waterLit = mix(waterLit, skyReflectCol * 1.10, clamp(fresnel * 0.54 * (1.0 - matMask * 0.72), 0.0, 0.58));

  let reflected = reflect(ray, waveN);
  let sunHorizLen = length(L.xz);
  let sunward = select(vec2<f32>(1.0, 0.0), L.xz / max(sunHorizLen, 1e-4), sunHorizLen > 1e-4);
  let aligned = dot(reflected.xz, sunward);
  let opening = exp(-abs(aligned - sunHorizLen) * 10.0) * smoothstep(-0.05, 0.08, aligned);
  let dLat = dot(reflected.xz, vec2<f32>(sunward.y, -sunward.x)) / select(0.058, 0.044, isMethane);
  let dEl = (reflected.y - clamp(L.y, 0.08, 0.92)) / 0.185;
  let glitterPath = opening * (exp(-(dLat * dLat + dEl * dEl)) * 0.96 + 0.34) * (smoothstep(-0.15, 0.075, reflected.y) * 0.68 + 0.32);
  let ndh = max(0.0, dot(waveN, normalize(L + V)));
  let specMicro = pow(ndh, select(210.0, 290.0, isMethane)) * 1.45 + pow(ndh, 30.0) * 0.22;
  let glitterTint = select(starTint, starTint * vec3<f32>(1.18, 0.86, 0.44), isMethane);
  waterLit = waterLit + glitterTint * ((glitterPath * 0.92 + specMicro) * dayFactor * (1.0 - seaIceMask) * (1.0 - matMask * 0.88));

  if (matMask > 0.005) {
    let matBase = mix(u.flora.rgb * 0.85, u.flora.rgb * vec3<f32>(1.15, 1.10, 0.65), matDetail);
    waterLit = mix(waterLit, matBase * (ambient * 0.48 + starTint * max(0.18, ndl) * 0.96), matMask * 0.92);
  }

  // Anisotropic wind-sheared breaking whitecaps (`sea.js` L141-149) + rhythmic shoreline swash foam
  let foamFade = 1.0 - smootherstep(1500.0, 4800.0, dist);
  let foamPhase = planetWavePhase(splitPlanetCell(aCell, aFrac, hitLp, 6u), vec3<f32>(1.0, 0.0, 1.0));
  let shoreFoam = (1.0 - smoothstep(0.10, 0.85, depthM)) * smoothstep(0.0, 0.10, depthM) * (0.62 + 0.38 * sin(depthM * 3.6 - tSec * 2.15 + foamPhase));
  let breaking = wf.crest - gradW.y * 0.16 + (wf.groupMod - 0.5) * 0.34;
  let froth = smoothstep(0.26, 0.72, streakN * 0.62 + eddyN * 0.38);
  let whitecap = (smoothstep(0.42, 0.78, breaking + (streakN - 0.5) * 0.42) * (0.30 + 0.70 * froth)
    + smoothstep(0.40, 0.74, breaking + wf.swellGradY * 0.85) * froth * 0.28) * depthDamp * select(1.0, 0.36, isMethane);
  let foamAmt = clamp(max(shoreFoam * 0.68, whitecap * 0.65) * foamFade * (1.0 - seaIceMask) * (1.0 - matMask * 0.8), 0.0, 0.65);
  let foamCol = select(select(mix(u.ice.rgb, vec3<f32>(0.96, 0.99, 1.0), 0.70), vec3<f32>(0.76, 0.90, 0.98), isAmmonia),
    vec3<f32>(0.70, 0.52, 0.30), isMethane) * (ambient * 0.52 + starTint * (0.35 + 0.85 * ndl));
  waterLit = mix(waterLit, foamCol, foamAmt);

  let seaIceCol = mix(mix(u.oceanShallow.rgb, u.ice.rgb, 0.58), u.ice.rgb, smootherstep(0.42, 1.0, seaIceMask));
  var outCol = mix(waterLit, seaIceCol * (ambient * 0.45 + starTint * max(0.0, L.y) * 1.15), smootherstep(0.05, 0.65, seaIceMask));

  let shoreFeather = smoothstep(0.0, 2.0, depthM);
  var outAlpha = mix(max(clamp(1.0 - trans * 0.84, 0.18, 0.985), fresnel * 0.78), 1.0, smootherstep(0.25, 0.80, seaIceMask)) * shoreFeather;
  outAlpha = max(max(outAlpha, matMask * 0.92 * shoreFeather), foamAmt * 0.72);
  outCol = outCol / (vec3<f32>(0.88) + outCol * 0.28);
  return vec4<f32>(mix(mix(outCol, atmoFogColor, fogBlend), horizonFallback, edgeFade), clamp(outAlpha, 0.0, 1.0));
}
