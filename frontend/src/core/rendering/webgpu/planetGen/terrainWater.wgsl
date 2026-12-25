// Zook Astro — Stage 5 Translucent 3D Liquid Water Layer Shader (WGSL)
//
// Concatenated after `samplePlanet.wgsl` at compile time so `hash3f` is reused directly.
// Reuses the exact 400-byte `TerrainUniforms` (`terrainBuf`), `patchXZ`, and `bakedSamples`
// buffers — zero extra meshes or uniform buffers. Renders as a real translucent liquid
// surface at `y = -curDrop` over the continuous 3D submerged seabed mesh:
//   - Depth-driven Beer-Lambert optical absorption (clear shallows -> deep ocean)
//   - Traveling multi-directional wave displacement & animated capillary normals
//   - Schlick Fresnel sky reflections & grazing-angle opacity
//   - Dual-lobe solar specular sun glint
//   - Animated breaking shoreline foam ribbon (`depth ∈ [0, 2.4 m]`)
//   - Frosted sea-ice transition & viscous incandescent molten magma crust plates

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
  anchorMetricMod: vec4<f32>,
};

@group(0) @binding(0) var<uniform> u: TerrainUniforms;
@group(0) @binding(1) var<storage, read> patchXZ: array<vec2<f32>>;
@group(0) @binding(2) var<storage, read> bakedSamples: array<vec4<f32>>;

fn waterQuintic(lo: f32, hi: f32, x: f32) -> f32 {
  let t = clamp((x - lo) / max(1e-5, hi - lo), 0.0, 1.0);
  return t * t * t * (t * (t * 6.0 - 15.0) + 10.0);
}

fn waterNoise3D(p: vec3<f32>, mask: i32, seed: u32) -> f32 {
  let i = floor(p);
  let f = p - i;
  let uq = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);

  let ix0 = i32(i.x) & mask;
  let iy0 = i32(i.y) & mask;
  let iz0 = i32(i.z) & mask;
  let ix1 = (ix0 + 1) & mask;
  let iy1 = (iy0 + 1) & mask;
  let iz1 = (iz0 + 1) & mask;

  let n000 = hash3f(ix0, iy0, iz0, seed);
  let n100 = hash3f(ix1, iy0, iz0, seed);
  let n010 = hash3f(ix0, iy1, iz0, seed);
  let n110 = hash3f(ix1, iy1, iz0, seed);
  let n001 = hash3f(ix0, iy0, iz1, seed);
  let n101 = hash3f(ix1, iy0, iz1, seed);
  let n011 = hash3f(ix0, iy1, iz1, seed);
  let n111 = hash3f(ix1, iy1, iz1, seed);

  let nx00 = mix(n000, n100, uq.x);
  let nx10 = mix(n010, n110, uq.x);
  let nx01 = mix(n001, n101, uq.x);
  let nx11 = mix(n011, n111, uq.x);
  return mix(mix(nx00, nx10, uq.y), mix(nx01, nx11, uq.y), uq.z);
}

struct WaterVSOut {
  @builtin(position) pos: vec4<f32>,
  @location(0) relPos: vec3<f32>,
  @location(1) waterDepthM: f32,
  @location(2) tempK: f32,
  @location(3) metricPos: vec3<f32>,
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
  let seaIceMask = (1.0 - waterQuintic(freezingK - 18.0, freezingK + 4.0, s4.y)) * hasFreeze;

  let r = length(xz);
  let waveFade = 1.0 - waterQuintic(1200.0, 14000.0, r);
  let depthDamp = clamp(waterDepthM / 6.0, 0.0, 1.0);
  let maxAmp = select(0.45, 0.18, isMolten > 0.5);
  let waveAmp = depthDamp * waveFade * (1.0 - seaIceMask) * maxAmp;

  let mp = u.anchorMetricMod.xyz + u.east.xyz * xz.x + u.north.xyz * xz.y;
  let t = u.cameraMeta.w * select(1.0, 0.25, isMolten > 0.5);
  let w1 = sin(dot(mp.xz, vec2<f32>(0.085, 0.042)) + t * 1.45);
  let w2 = sin(dot(mp.xz, vec2<f32>(-0.052, 0.094)) + t * 1.15 + 1.3);
  let w3 = sin(dot(mp.xz, vec2<f32>(0.138, -0.081)) - t * 1.95 + 2.7);
  let waveDisp = (w1 * 0.48 + w2 * 0.34 + w3 * 0.18) * waveAmp;

  let relPos = vec3<f32>(
    xz.x - u.east.w,
    (seaY + waveDisp) - u.cameraMeta.x,
    -(xz.y - u.north.w)
  );

  var out: WaterVSOut;
  out.pos = u.viewProj * vec4<f32>(relPos, 1.0);
  out.relPos = relPos;
  out.waterDepthM = waterDepthM;
  out.tempK = s4.y;
  out.metricPos = mp;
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
  let freezingK = u.sunDir.w;
  let isMolten = u.flags.z;
  let hasFreeze = step(1.0, freezingK) * (1.0 - isMolten);
  let seaIceMask = (1.0 - waterQuintic(freezingK - 18.0, freezingK + 4.0, in.tempK)) * hasFreeze;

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
  let edgeFade = smoothstep(78000.0, 128000.0, dist);
  let atmoFogColor = mix(vec3<f32>(0.02, 0.032, 0.064), u.skyHorizon.rgb, dayFactor) * (0.35 + 0.65 * dayFactor);
  let horizonFallback = mix(vec3<f32>(0.012, 0.018, 0.036), atmoFogColor, clamp(atmo, 0.0, 1.0));
  let fogBlend = clamp(fogT * clamp(atmo * 0.92, 0.0, 0.92), 0.0, 1.0);

  // Molten silicate magma seas: dark viscous crust plates + glowing convection cracks
  if (isMolten > 0.5) {
    let mt = u.cameraMeta.w * 0.16;
    let pM = in.metricPos * 0.015 + vec3<f32>(mt * 0.4, 0.0, -mt * 0.32);
    let m1 = waterNoise3D(pM, 15, seed + 15013u);
    let m2 = waterNoise3D(pM * 2.0 + vec3<f32>(-mt * 0.5, mt * 0.2, mt * 0.4), 31, seed + 15401u);
    let crack = 1.0 - waterQuintic(0.0, 0.16, abs(m1 * 0.65 + m2 * 0.35 - 0.5));
    let crustCol = vec3<f32>(0.09, 0.06, 0.055);
    let magmaGlow = mix(vec3<f32>(1.35, 0.28, 0.03), vec3<f32>(1.95, 1.18, 0.28), crack);
    var mCol = mix(crustCol, magmaGlow, clamp(crack * 1.15 + 0.12, 0.0, 1.0));
    mCol = mCol / (vec3<f32>(0.88) + mCol * 0.32);
    mCol = mix(mCol, atmoFogColor, fogBlend);
    mCol = mix(mCol, horizonFallback, edgeFade);
    let mAlpha = waterQuintic(0.0, 0.6, depthM) * 0.985;
    return vec4<f32>(mCol, mAlpha);
  }

  // Animated multi-scale traveling wave normals (periodic metric space, horizon-faded)
  let t = u.cameraMeta.w * 0.72;
  let swellFade = 1.0 - waterQuintic(2200.0, 26000.0, dist);
  let rippleFade = 1.0 - waterQuintic(160.0, 2200.0, dist);
  let eDir = u.east.xyz;
  let nDir = u.north.xyz;
  let mp = in.metricPos;

  var gX: f32 = 0.0;
  var gZ: f32 = 0.0;
  if (swellFade > 0.005) {
    let pS1 = mp * 0.03125 + vec3<f32>(t * 0.22, 0.0, -t * 0.16);
    let pS2 = mp * 0.0625 + vec3<f32>(-t * 0.18, t * 0.12, t * 0.24);
    let s0 = waterNoise3D(pS1, 31, seed + 16007u) * 0.6 + waterNoise3D(pS2, 63, seed + 16301u) * 0.4;
    let sE = waterNoise3D(pS1 + eDir * 0.09, 31, seed + 16007u) * 0.6 + waterNoise3D(pS2 + eDir * 0.18, 63, seed + 16301u) * 0.4;
    let sN = waterNoise3D(pS1 + nDir * 0.09, 31, seed + 16007u) * 0.6 + waterNoise3D(pS2 + nDir * 0.18, 63, seed + 16301u) * 0.4;
    gX = gX - (sE - s0) * 1.45 * swellFade;
    gZ = gZ + (sN - s0) * 1.45 * swellFade;
  }
  if (rippleFade > 0.005) {
    let pR = mp * 0.25 + vec3<f32>(t * 0.65, 0.0, t * 0.48);
    let r0 = waterNoise3D(pR, 255, seed + 16703u);
    let rE = waterNoise3D(pR + eDir * 0.20, 255, seed + 16703u);
    let rN = waterNoise3D(pR + nDir * 0.20, 255, seed + 16703u);
    gX = gX - (rE - r0) * 0.85 * rippleFade;
    gZ = gZ + (rN - r0) * 0.85 * rippleFade;
  }
  let waveN = normalize(vec3<f32>(gX * (1.0 - seaIceMask), 1.0, gZ * (1.0 - seaIceMask)));

  // Beer-Lambert optical absorption & translucent shallow shelf color
  let trans = exp(-depthM * 0.075);
  let bodyCol = mix(u.oceanDeep.rgb, u.oceanShallow.rgb * 1.08, exp(-depthM * 0.045));
  let ndl = max(0.0, dot(waveN, L));
  let ambient = mix(vec3<f32>(0.08, 0.09, 0.13), skyReflectCol, 0.55);
  var waterLit = bodyCol * (ambient * 0.42 + starTint * ndl * 0.92);

  // Physical Schlick Fresnel sky reflection
  let ndv = max(0.0, dot(waveN, V));
  let fresnel = 0.02 + 0.98 * pow(1.0 - ndv, 5.0);
  waterLit = mix(waterLit, skyReflectCol * 1.08, clamp(fresnel * 0.88, 0.0, 0.86));

  // Dual-lobe solar specular glint path
  let H = normalize(L + V);
  let ndh = max(0.0, dot(waveN, H));
  let spec = (pow(ndh, 180.0) * 1.35 + pow(ndh, 28.0) * 0.25) * dayFactor * (1.0 - seaIceMask);
  waterLit = waterLit + starTint * spec;

  // Animated breaking shoreline foam ribbon strictly in [0, 2.4 m] depth
  let foamFade = 1.0 - waterQuintic(1400.0, 4500.0, dist);
  let foamOsc = 0.65 + 0.35 * sin(depthM * 3.8 - u.cameraMeta.w * 2.1 + mp.x * 0.12 + mp.z * 0.09);
  let foamBand =
    (1.0 - waterQuintic(0.25, 2.4, depthM)) *
    waterQuintic(0.0, 0.22, depthM) *
    foamOsc *
    foamFade *
    (1.0 - seaIceMask);
  let foamCol = mix(u.ice.rgb, vec3<f32>(0.95, 0.98, 1.0), 0.65);
  waterLit = mix(waterLit, foamCol, clamp(foamBand * 0.72, 0.0, 0.82));

  // Smooth transition to solid frosted pack ice when frozen
  let thinIceCol = mix(u.oceanShallow.rgb, u.ice.rgb, 0.58);
  let seaIceCol = mix(thinIceCol, u.ice.rgb, waterQuintic(0.42, 1.0, seaIceMask));
  let iceLit = seaIceCol * (ambient * 0.45 + starTint * max(0.0, dot(vec3<f32>(0.0, 1.0, 0.0), L)) * 1.15);
  var outCol = mix(waterLit, iceLit, waterQuintic(0.05, 0.65, seaIceMask));

  // Soft Beer-Lambert + Fresnel + shoreline feather alpha
  let shoreFeather = waterQuintic(0.0, 0.45, depthM);
  let liquidAlpha = clamp(1.0 - trans * 0.84, 0.18, 0.985);
  let outAlpha = mix(max(liquidAlpha, fresnel * 0.78), 1.0, waterQuintic(0.25, 0.80, seaIceMask)) * shoreFeather;
  let finalAlpha = max(outAlpha, foamBand * 0.58);

  outCol = outCol / (vec3<f32>(0.88) + outCol * 0.32);
  outCol = mix(outCol, atmoFogColor, fogBlend);
  outCol = mix(outCol, horizonFallback, edgeFade);
  return vec4<f32>(outCol, clamp(finalAlpha, 0.0, 1.0));
}
