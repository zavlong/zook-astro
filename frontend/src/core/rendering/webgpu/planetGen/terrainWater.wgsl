// Zook Astro — Stage 5 Translucent 3D Liquid Water Layer Shader (WGSL)
//
// Concatenated after `samplePlanet.wgsl` and `planetCellNoise.wgsl` at compile time.
// Uses exact planet-space integer cell IDs (`anchorCell` + `anchorFrac` + `localOffsetM`),
// CPU `f64`-subtracted `tileRelCam`, and symmetric central-difference wave normals.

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
};

@group(0) @binding(0) var<uniform> u: TerrainUniforms;
@group(0) @binding(1) var<storage, read> patchXZ: array<vec2<f32>>;
@group(0) @binding(2) var<storage, read> bakedSamples: array<vec4<f32>>;

struct WaterVSOut {
  @builtin(position) pos: vec4<f32>,
  @location(0) relPos: vec3<f32>,
  @location(1) waterDepthM: f32,
  @location(2) tempK: f32,
  @location(3) localOffsetM: vec3<f32>,
  @location(4) seaY: f32,
};

@vertex
fn vs_water(@builtin(vertex_index) vid: u32) -> WaterVSOut {
  let xz = patchXZ[vid];
  let s4 = bakedSamples[vid];
  let invR = 1.0 / max(u.anchorDir.w, 1000.0);
  let curDrop = (xz.x * xz.x + xz.y * xz.y) * (0.5 * invR);
  let seaY = -curDrop;
  let waterDepthM = seaY - s4.w;

  let freezingK = u.sunDir.w;
  let isMolten = u.flags.z;
  let hasFreeze = step(1.0, freezingK) * (1.0 - isMolten);
  let seaIceMask = (1.0 - smootherstep(freezingK - 9.5, freezingK - 5.5, s4.y)) * hasFreeze;

  let depthDamp = clamp(waterDepthM / 6.0, 0.0, 1.0);
  let maxAmp = select(0.45, 0.18, isMolten > 0.5);
  let waveAmp = depthDamp * (1.0 - seaIceMask) * maxAmp;

  let localOffsetM = u.east.xyz * xz.x + u.north.xyz * xz.y;
  let c7 = splitPlanetCell(u.anchorCell.xyz, u.anchorFrac.xyz, localOffsetM, 7u);
  let t = u.cameraMeta.w * select(1.0, 0.25, isMolten > 0.5);
  let w1 = sin(planetWavePhase(c7, vec3<f32>(2.0, 0.0, 1.0)) + t * 1.45);
  let w2 = sin(planetWavePhase(c7, vec3<f32>(-1.0, 0.0, 2.0)) + t * 1.15 + 1.3);
  let w3 = sin(planetWavePhase(c7, vec3<f32>(3.0, 1.0, -2.0)) - t * 1.95 + 2.7);
  let waveDisp = (w1 * 0.48 + w2 * 0.34 + w3 * 0.18) * waveAmp;

  let relPos = vec3<f32>(xz.x, seaY + waveDisp, -xz.y) + u.tileRelCam.xyz;

  var out: WaterVSOut;
  out.pos = u.viewProj * vec4<f32>(relPos, 1.0);
  out.relPos = relPos;
  out.waterDepthM = waterDepthM;
  out.tempK = s4.y;
  out.localOffsetM = localOffsetM;
  out.seaY = seaY;
  return out;
}

@fragment
fn fs_water(in: WaterVSOut) -> @location(0) vec4<f32> {
  if (in.waterDepthM <= 0.0) {
    discard;
  }

  let depthM = max(0.0, in.waterDepthM);
  let dist = length(in.relPos);
  let seed = u.planet.planetSeed;
  let aCell = u.anchorCell.xyz;
  let aFrac = u.anchorFrac.xyz;
  let lp = in.localOffsetM;
  let freezingK = u.sunDir.w;
  let isMolten = u.flags.z;
  let hasFreeze = step(1.0, freezingK) * (1.0 - isMolten);
  let seaIceMask = (1.0 - smootherstep(freezingK - 9.5, freezingK - 5.5, in.tempK)) * hasFreeze;

  let L = normalize(u.sunDir.xyz);
  let V = normalize(-in.relPos);
  let dayFactor = smoothstep(-0.14, 0.28, L.y);
  let atmo = clamp(u.cameraMeta.y, 0.0, 1.0);
  let starTint = mix(vec3<f32>(1.0), u.starColor.rgb, 0.32);
  let skyReflectCol = mix(
    vec3<f32>(0.04, 0.055, 0.095),
    mix(u.skyHorizon.rgb, u.atmo.rgb, 0.42),
    dayFactor * max(0.25, atmo)
  );

  let fogT = smoothstep(u.extra.x * 0.14, u.extra.x, dist);
  let edgeFade = smoothstep(max(78000.0, u.extra.x * 1.05), max(128000.0, u.extra.x * 1.48), dist);
  let atmoFogColor = mix(vec3<f32>(0.02, 0.032, 0.064), u.skyHorizon.rgb, dayFactor) * (0.35 + 0.65 * dayFactor);
  let horizonFallback = mix(vec3<f32>(0.012, 0.018, 0.036), atmoFogColor, clamp(atmo, 0.0, 1.0));
  let fogBlend = clamp(fogT * clamp(atmo * 0.92, 0.0, 0.92), 0.0, 1.0);

  // Molten silicate magma seas: dark viscous crust plates + glowing convection cracks
  if (isMolten > 0.5) {
    let mt = u.cameraMeta.w * 0.16;
    let d1 = vec3<f32>(mt * 25.6, 0.0, -mt * 20.48);
    let d2 = vec3<f32>(-mt * 16.0, mt * 6.4, mt * 12.8);
    let m1 = noise3DPlanetCell(splitPlanetCell(aCell, aFrac, lp + d1, 6u), seed + 15013u);
    let m2 = noise3DPlanetCell(splitPlanetCell(aCell, aFrac, lp + d2, 5u), seed + 15401u);
    let crack = 1.0 - smootherstep(0.0, 0.16, abs(m1 * 0.65 + m2 * 0.35 - 0.5));
    let crustCol = vec3<f32>(0.09, 0.06, 0.055);
    let magmaGlow = mix(vec3<f32>(1.35, 0.28, 0.03), vec3<f32>(1.95, 1.18, 0.28), crack);
    var mCol = mix(crustCol, magmaGlow, clamp(crack * 1.15 + 0.12, 0.0, 1.0));
    mCol = mCol / (vec3<f32>(0.88) + mCol * 0.32);
    mCol = mix(mCol, atmoFogColor, fogBlend);
    mCol = mix(mCol, horizonFallback, edgeFade);
    let mAlpha = smootherstep(0.0, 0.6, depthM) * 0.985;
    return vec4<f32>(mCol, mAlpha);
  }

  // Animated multi-scale traveling wave normals via symmetric central differences
  let t = u.cameraMeta.w * 0.72;
  let swellFade = 1.0 - smootherstep(2200.0, 26000.0, dist);
  let rippleFade = 1.0 - smootherstep(160.0, 2200.0, dist);
  let eDir = u.east.xyz;
  let nDir = u.north.xyz;

  var gX: f32 = 0.0;
  var gZ: f32 = 0.0;
  if (swellFade > 0.005) {
    let dS1 = vec3<f32>(t * 7.04, 0.0, -t * 5.12);
    let dS2 = vec3<f32>(-t * 2.88, t * 1.92, t * 3.84);
    let epsS: f32 = 2.88;
    let sEP = noise3DPlanetCell(splitPlanetCell(aCell, aFrac, lp + dS1 + eDir * epsS, 5u), seed + 16007u) * 0.6
            + noise3DPlanetCell(splitPlanetCell(aCell, aFrac, lp + dS2 + eDir * epsS, 4u), seed + 16301u) * 0.4;
    let sEN = noise3DPlanetCell(splitPlanetCell(aCell, aFrac, lp + dS1 - eDir * epsS, 5u), seed + 16007u) * 0.6
            + noise3DPlanetCell(splitPlanetCell(aCell, aFrac, lp + dS2 - eDir * epsS, 4u), seed + 16301u) * 0.4;
    let sNP = noise3DPlanetCell(splitPlanetCell(aCell, aFrac, lp + dS1 + nDir * epsS, 5u), seed + 16007u) * 0.6
            + noise3DPlanetCell(splitPlanetCell(aCell, aFrac, lp + dS2 + nDir * epsS, 4u), seed + 16301u) * 0.4;
    let sNN = noise3DPlanetCell(splitPlanetCell(aCell, aFrac, lp + dS1 - nDir * epsS, 5u), seed + 16007u) * 0.6
            + noise3DPlanetCell(splitPlanetCell(aCell, aFrac, lp + dS2 - nDir * epsS, 4u), seed + 16301u) * 0.4;
    gX = gX - (sEP - sEN) * 0.725 * swellFade;
    gZ = gZ + (sNP - sNN) * 0.725 * swellFade;
  }
  if (rippleFade > 0.005) {
    let dR = vec3<f32>(t * 2.6, 0.0, t * 1.92);
    let epsR: f32 = 0.8;
    let rEP = noise3DPlanetCell(splitPlanetCell(aCell, aFrac, lp + dR + eDir * epsR, 2u), seed + 16703u);
    let rEN = noise3DPlanetCell(splitPlanetCell(aCell, aFrac, lp + dR - eDir * epsR, 2u), seed + 16703u);
    let rNP = noise3DPlanetCell(splitPlanetCell(aCell, aFrac, lp + dR + nDir * epsR, 2u), seed + 16703u);
    let rNN = noise3DPlanetCell(splitPlanetCell(aCell, aFrac, lp + dR - nDir * epsR, 2u), seed + 16703u);
    gX = gX - (rEP - rEN) * 0.425 * rippleFade;
    gZ = gZ + (rNP - rNN) * 0.425 * rippleFade;
  }
  let waveN = normalize(vec3<f32>(gX * (1.0 - seaIceMask), 1.0, gZ * (1.0 - seaIceMask)));

  let trans = exp(-depthM * 0.075);
  let bodyCol = mix(u.oceanDeep.rgb, u.oceanShallow.rgb * 1.08, exp(-depthM * 0.045));
  let ndl = max(0.0, dot(waveN, L));
  let ambient = mix(vec3<f32>(0.08, 0.09, 0.13), skyReflectCol, 0.55);
  var waterLit = bodyCol * (ambient * 0.42 + starTint * ndl * 0.92);

  let ndv = max(0.0, dot(waveN, V));
  let fresnel = 0.02 + 0.98 * pow(1.0 - ndv, 5.0);
  waterLit = mix(waterLit, skyReflectCol * 1.08, clamp(fresnel * 0.88, 0.0, 0.86));

  let H = normalize(L + V);
  let ndh = max(0.0, dot(waveN, H));
  let spec = (pow(ndh, 180.0) * 1.35 + pow(ndh, 28.0) * 0.25) * dayFactor * (1.0 - seaIceMask);
  waterLit = waterLit + starTint * spec;

  let foamFade = 1.0 - smootherstep(1400.0, 4500.0, dist);
  let foamPhase = planetWavePhase(splitPlanetCell(aCell, aFrac, lp, 6u), vec3<f32>(1.0, 0.0, 1.0));
  let foamOsc = 0.65 + 0.35 * sin(depthM * 3.8 - u.cameraMeta.w * 2.1 + foamPhase);
  let foamBand =
    (1.0 - smootherstep(0.25, 2.4, depthM)) *
    smootherstep(0.0, 0.22, depthM) *
    foamOsc *
    foamFade *
    (1.0 - seaIceMask);
  let foamCol = mix(u.ice.rgb, vec3<f32>(0.95, 0.98, 1.0), 0.65);
  waterLit = mix(waterLit, foamCol, clamp(foamBand * 0.72, 0.0, 0.82));

  let thinIceCol = mix(u.oceanShallow.rgb, u.ice.rgb, 0.58);
  let seaIceCol = mix(thinIceCol, u.ice.rgb, smootherstep(0.42, 1.0, seaIceMask));
  let iceLit = seaIceCol * (ambient * 0.45 + starTint * max(0.0, dot(vec3<f32>(0.0, 1.0, 0.0), L)) * 1.15);
  var outCol = mix(waterLit, iceLit, smootherstep(0.05, 0.65, seaIceMask));

  let shoreFeather = smootherstep(0.0, 0.45, depthM);
  let liquidAlpha = clamp(1.0 - trans * 0.84, 0.18, 0.985);
  let outAlpha = mix(max(liquidAlpha, fresnel * 0.78), 1.0, smootherstep(0.25, 0.80, seaIceMask)) * shoreFeather;
  let finalAlpha = max(outAlpha, foamBand * 0.58);

  outCol = outCol / (vec3<f32>(0.88) + outCol * 0.32);
  outCol = mix(outCol, atmoFogColor, fogBlend);
  outCol = mix(outCol, horizonFallback, edgeFade);
  return vec4<f32>(outCol, clamp(finalAlpha, 0.0, 1.0));
}
