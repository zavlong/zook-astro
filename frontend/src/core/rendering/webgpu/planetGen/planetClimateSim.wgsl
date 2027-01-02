// Zook Astro — Spherical Multi-Pass GPU Climate Simulation (WGSL)
//
// Concatenated after `samplePlanet.wgsl` at compile time.
// Simulates on seamless 6-face 66x66 cube-sphere textures (64x64 interior + 1-texel gutter):
//   1. `cs_bake_topo`        -> elevation, altKm, landMask, sea-level radiative temp T_rad
//   2. `cs_init_flow`        -> surface wind (E, N), convergence, orographic slope, ocean gyres & upwelling
//   3. `cs_step_ocean` (x12) -> semi-Lagrangian ocean SST advection, coastal upwelling & SST anomaly
//   4. `cs_step_atmosphere` (x28) -> Clausius-Clapeyron evaporation, wind advection, orographic rain shadow,
//                                    Foehn warming, continentality & dynamic cloud forcing
//   5. `cs_pack_cache`       -> pack solved fields into 8-slot cache texture arrays
//
// Storage textures per entry point: <= 2 (strictly within WebGPU minimum limits).

struct ClimateSimUniforms {
  // 0..63 (exact 64-byte PlanetParams)
  planet: PlanetParams,
  // 64..79 (.x = stepDt, .y = stepIndex, .z = hasSea [0/1], .w = pressureScale [0..1])
  simMeta: vec4<f32>,
  // 80..95 (.x = cacheBaseLayer, .y = 0, .z = 0, .w = 0)
  cacheMeta: vec4<u32>,
  // 96..111 (.x = radiativeEqTempK, .y = horizTempDamping, .z = greenhouseDeltaK, .w = denseAtmo [0..1])
  atmoMeta: vec4<f32>,
};

@group(0) @binding(0) var<uniform> sim: ClimateSimUniforms;

// 64x64 interior + 1-texel seamless border gutter -> 66x66 per cube face
const CLIM_INNER: f32 = 64.0;
const CLIM_ALLOC: f32 = 66.0;
const CLIM_ALLOC_U: u32 = 66u;

fn climateCubeFaceToDir3D(face: u32, u: f32, v: f32) -> vec3<f32> {
  if (face == 0u) {
    return normalize(vec3<f32>(1.0, v, -u));
  } else if (face == 1u) {
    return normalize(vec3<f32>(-1.0, v, u));
  } else if (face == 2u) {
    return normalize(vec3<f32>(u, 1.0, -v));
  } else if (face == 3u) {
    return normalize(vec3<f32>(u, -1.0, v));
  } else if (face == 4u) {
    return normalize(vec3<f32>(u, v, 1.0));
  }
  return normalize(vec3<f32>(-u, v, -1.0));
}

fn climateDirToFaceUV(d_in: vec3<f32>) -> vec3<f32> {
  let d = normalize(d_in);
  let ad = abs(d);
  var face: f32 = 4.0;
  var sc: f32 = 0.0;
  var tc: f32 = 0.0;
  var ma: f32 = 1.0;

  if (ad.x >= ad.y && ad.x >= ad.z) {
    ma = ad.x;
    if (d.x > 0.0) { face = 0.0; sc = -d.z; tc = d.y; }
    else { face = 1.0; sc = d.z; tc = d.y; }
  } else if (ad.y >= ad.x && ad.y >= ad.z) {
    ma = ad.y;
    if (d.y > 0.0) { face = 2.0; sc = d.x; tc = -d.z; }
    else { face = 3.0; sc = d.x; tc = d.z; }
  } else {
    ma = ad.z;
    if (d.z > 0.0) { face = 4.0; sc = d.x; tc = d.y; }
    else { face = 5.0; sc = -d.x; tc = d.y; }
  }

  return vec3<f32>((sc / ma) * 0.5 + 0.5, (tc / ma) * 0.5 + 0.5, face);
}

fn sampleCube66(tex: texture_2d_array<f32>, samp: sampler, dir: vec3<f32>, baseLayer: u32) -> vec4<f32> {
  let f = climateDirToFaceUV(dir);
  let uv = (f.xy * CLIM_INNER + vec2<f32>(1.0)) / CLIM_ALLOC;
  return textureSampleLevel(tex, samp, uv, i32(baseLayer + u32(f.z)), 0.0);
}

fn climateGidDir(gid: vec3<u32>) -> vec3<f32> {
  let localU = (f32(gid.x) - 0.5) / CLIM_INNER;
  let localV = (f32(gid.y) - 0.5) / CLIM_INNER;
  let faceU = localU * 2.0 - 1.0;
  let faceV = localV * 2.0 - 1.0;
  return climateCubeFaceToDir3D(gid.z, faceU, faceV);
}

struct TangentBasis {
  east: vec3<f32>,
  north: vec3<f32>,
};

fn buildSphereTangentBasis(d: vec3<f32>, axis: vec3<f32>) -> TangentBasis {
  var refUp = axis;
  if (abs(dot(d, refUp)) > 0.992) {
    refUp = select(vec3<f32>(1.0, 0.0, 0.0), vec3<f32>(0.0, 0.0, 1.0), abs(axis.x) > 0.9);
  }
  let east = normalize(cross(refUp, d));
  let north = normalize(cross(d, east));
  return TangentBasis(east, north);
}

// Normalized Clausius-Clapeyron saturation vapor pressure factor relative to planetary mean temp.
fn clausiusClapeyronSat(tempK: f32, eqTemp: f32) -> f32 {
  let t = max(20.0, tempK);
  let tRef = max(60.0, eqTemp);
  // Scales ~e^(L_v/R * (1/T_ref - 1/T)) with tuned effective latent slope for exoplanet solvents
  let exponent = clamp((t - tRef) * 0.036, -3.4, 2.2);
  return clamp(exp(exponent), 0.03, 3.2);
}

// Evaluates sea-level temperature using T_eq-driven zero-mean perturbation + uniform greenhouse offset.
// `damping` scales horizontal gradients down strongly with P, tau_IR, H2/He transport & oceans.
fn evalRadiativeTempK(d: vec3<f32>, p: PlanetParams, tEq: f32, damping: f32, deltaTGH: f32) -> f32 {
  let axis = normalize(p.spinAxis);
  let sinLat = clamp(dot(d, axis), -1.0, 1.0);
  let absLatRad = abs(asin(sinLat));
  let absLatDeg = absLatRad * 57.2957795;
  let warpLatDeg = (fbm3D(d * 2.1, p.planetSeed + 401u, 3) - 0.5) * 18.0;
  let effAbsLatDeg = clamp(absLatDeg + warpLatDeg, 0.0, 90.0);
  let tiltDeg = clamp(p.obliquity * 57.2957795, 0.0, 90.0);
  let inv = smoothstep(42.0, 66.0, tiltDeg);
  let isTidallyLocked = p.rotationBands <= 0.25;
  let wave = (fbm3D(d * 2.4, p.planetSeed + 313u, 3) - 0.5) * (tEq * 0.025 * damping);

  if (isTidallyLocked) {
    var refAxis = vec3<f32>(1.0, 0.0, 0.0);
    if (abs(axis.x) > 0.9) {
      refAxis = vec3<f32>(0.0, 0.0, 1.0);
    }
    let subAxis = normalize(cross(refAxis, axis));
    let cosPsi = clamp(dot(d, subAxis), -1.0, 1.0);
    let gLock = 0.62 * (cosPsi + 0.12 * (1.5 * cosPsi * cosPsi - 0.5));
    return max(15.0, tEq * (1.0 + damping * gLock) + deltaTGH + wave);
  }

  let blendedAbsLat = mix(absLatRad, effAbsLatDeg * 0.0174532925, 0.25);
  let gStd = 0.44 * (cos(blendedAbsLat) - 0.78539816);
  let gInv = 0.22 * (sin(blendedAbsLat) - 0.5);
  let g = mix(gStd, gInv, inv);
  return max(15.0, tEq * (1.0 + damping * g) + deltaTGH + wave);
}

// =============================================================================
// Pass 1: cs_bake_topo -> vec4(elevation, altKm, landMask, T_rad)
// =============================================================================
@group(0) @binding(1) var topoOut: texture_storage_2d_array<rgba16float, write>;
@group(0) @binding(2) var customHeightmapTex_topo: texture_2d<f32>;
@group(0) @binding(3) var customHeightmapSamp_topo: sampler;

fn sampleEquirectHeightClim(d_in: vec3<f32>) -> f32 {
  let d = normalize(d_in);
  let lon = atan2(d.x, d.z);
  let lat = asin(clamp(d.y, -1.0, 1.0));
  let u = fract(lon / 6.283185307 + 0.5);
  let v = clamp(0.5 - lat / 3.141592653, 0.0005, 0.9995);
  return textureSampleLevel(customHeightmapTex_topo, customHeightmapSamp_topo, vec2<f32>(u, v), 0.0).r;
}

@compute @workgroup_size(8, 8, 1)
fn cs_bake_topo(@builtin(global_invocation_id) gid: vec3<u32>) {
  if (gid.x >= CLIM_ALLOC_U || gid.y >= CLIM_ALLOC_U || gid.z >= 6u) {
    return;
  }
  let dir = climateGidDir(gid);
  let det = samplePlanetDetailed(dir, sim.planet);
  var elev = clamp(det.sample.x, 0.0, 1.0);
  if (sim.cacheMeta.y == 1u) {
    elev = clamp(sampleEquirectHeightClim(dir), 0.0, 1.0);
  }
  let hasSea = sim.simMeta.z > 0.5 && sim.planet.seaLevel > 0.001;
  let landMask = select(1.0, smoothstep(sim.planet.seaLevel - 0.03, sim.planet.seaLevel + 0.03, elev), hasSea);
  let altNorm = select(
    elev,
    max(0.0, (elev - sim.planet.seaLevel) / max(0.01, 1.0 - sim.planet.seaLevel)) * landMask,
    hasSea
  );
  let maxElevM = select(10500.0, sim.planet.maxElevationMeters, sim.planet.maxElevationMeters > 0.0);
  let altKm = evalMacroElevationMeters(altNorm, maxElevM, hasSea) * 0.001;
  let tRad = evalRadiativeTempK(dir, sim.planet, sim.atmoMeta.x, sim.atmoMeta.y, sim.atmoMeta.z);

  textureStore(
    topoOut,
    vec2<i32>(i32(gid.x), i32(gid.y)),
    i32(gid.z),
    vec4<f32>(elev, altKm, landMask, tRad)
  );
}

// =============================================================================
// Pass 2: cs_init_flow -> windOut(wE, wN, conv, oroSlope) + oceanInitOut(cE, cN, upwellK, T_rad)
// =============================================================================
@group(0) @binding(1) var topoTex_flow: texture_2d_array<f32>;
@group(0) @binding(2) var climSamp_flow: sampler;
@group(0) @binding(3) var windOut: texture_storage_2d_array<rgba16float, write>;
@group(0) @binding(4) var oceanInitOut: texture_storage_2d_array<rgba16float, write>;

@compute @workgroup_size(8, 8, 1)
fn cs_init_flow(@builtin(global_invocation_id) gid: vec3<u32>) {
  if (gid.x >= CLIM_ALLOC_U || gid.y >= CLIM_ALLOC_U || gid.z >= 6u) {
    return;
  }
  let d = climateGidDir(gid);
  let axis = normalize(sim.planet.spinAxis);
  let tb = buildSphereTangentBasis(d, axis);
  let eps = 0.042;
  let inv2Eps = 1.0 / (2.0 * eps);

  let tc = sampleCube66(topoTex_flow, climSamp_flow, d, 0u);
  let tE = sampleCube66(topoTex_flow, climSamp_flow, normalize(d + tb.east * eps), 0u);
  let tW = sampleCube66(topoTex_flow, climSamp_flow, normalize(d - tb.east * eps), 0u);
  let tN = sampleCube66(topoTex_flow, climSamp_flow, normalize(d + tb.north * eps), 0u);
  let tS = sampleCube66(topoTex_flow, climSamp_flow, normalize(d - tb.north * eps), 0u);

  let altKm = tc.y;
  let landMask = tc.z;
  let tRad = tc.w;
  let dAltE = (tE.y - tW.y) * inv2Eps;
  let dAltN = (tN.y - tS.y) * inv2Eps;
  let dLandE = (tE.z - tW.z) * inv2Eps;
  let dLandN = (tN.z - tS.z) * inv2Eps;

  let sinLat = clamp(dot(d, axis), -1.0, 1.0);
  let latRad = asin(sinLat);
  let latDeg = latRad * 57.2957795;
  let absLatDeg = abs(latDeg);
  let hemiSign = select(-1.0, 1.0, sinLat >= 0.0);
  let tiltDeg = clamp(sim.planet.obliquity * 57.2957795, 0.0, 90.0);
  let inv = smoothstep(42.0, 66.0, tiltDeg);
  let isLocked = sim.planet.rotationBands <= 0.25;
  let isFast = sim.planet.rotationBands >= 4.5;
  let isSlow = sim.planet.rotationBands <= 1.5;

  var wE: f32 = 0.0;
  var wN: f32 = 0.0;
  var conv: f32 = 0.0;

  if (isLocked) {
    // Low-level inflow converges toward the substellar point across the terminator
    var refAxis = vec3<f32>(1.0, 0.0, 0.0);
    if (abs(axis.x) > 0.9) {
      refAxis = vec3<f32>(0.0, 0.0, 1.0);
    }
    let subAxis = normalize(cross(refAxis, axis));
    let toSub = subAxis - d * dot(d, subAxis);
    let lenSub = length(toSub);
    let dirSub = select(tb.east, toSub / max(lenSub, 1e-4), lenSub > 1e-4);
    let cosPsi = clamp(dot(d, subAxis), -1.0, 1.0);
    let psiNorm = acos(cosPsi) * 0.318309886;
    let inflowSpeed = 0.85 * sin(clamp(psiNorm, 0.0, 1.0) * 3.14159265) + 0.15;
    wE = dot(dirSub, tb.east) * inflowSpeed;
    wN = dot(dirSub, tb.north) * inflowSpeed;
    conv = exp(-psiNorm * psiNorm * 12.0) * 1.15 - smoothstep(0.45, 0.95, psiNorm) * 0.55;
  } else if (isFast) {
    // 5-cell rapid rotator jets
    let band = latRad * 5.0;
    wE = -cos(band) * 1.05;
    wN = -sin(band) * 0.32;
    conv = cos(latRad * 10.0) * 0.55;
  } else if (isSlow) {
    // Single broad Hadley cell equator-to-pole with stronger zonal sweep across continents
    wE = -cos(latRad) * 0.72 + sin(abs(latRad) * 2.0) * 0.36;
    wN = -hemiSign * sin(abs(latRad) * 2.0) * 0.42;
    let eBell = exp(-(absLatDeg / 26.0) * (absLatDeg / 26.0));
    let pSub = exp(-((absLatDeg - 76.0) / 18.0) * ((absLatDeg - 76.0) / 18.0));
    conv = eBell * 0.85 - pSub * 0.65;
  } else {
    // Standard 3-cell Earth-like circulation: Trades (0-30), Westerlies (30-60), Polar Easterlies (60-90)
    let tradeZone = 1.0 - smoothstep(23.0, 35.0, absLatDeg);
    let westZone = smoothstep(24.0, 36.0, absLatDeg) * (1.0 - smoothstep(56.0, 68.0, absLatDeg));
    let polarZone = smoothstep(56.0, 68.0, absLatDeg);
    let stdE = -tradeZone * 0.92 + westZone * 1.05 - polarZone * 0.60;
    let stdN = (-tradeZone * 0.48 + westZone * 0.36 - polarZone * 0.25) * hemiSign;
    let itcz = exp(-(absLatDeg / 11.5) * (absLatDeg / 11.5));
    let subtropHigh = exp(-((absLatDeg - 28.0) / 10.5) * ((absLatDeg - 28.0) / 10.5));
    let polarFront = exp(-((absLatDeg - 58.0) / 11.0) * ((absLatDeg - 58.0) / 11.0));
    let stdConv = itcz * 0.92 - subtropHigh * 0.85 + polarFront * 0.62;

    // Inverted high-obliquity regime (>~54° tilt): polar summer heating reverses cells
    let invE = tradeZone * 0.45 - westZone * 0.72 + polarZone * 0.35;
    let invN = (tradeZone * 0.35 + westZone * 0.22 - polarZone * 0.20) * hemiSign;
    let invConv = -itcz * 0.65 + exp(-((absLatDeg - 68.0) / 16.0) * ((absLatDeg - 68.0) / 16.0)) * 0.82;

    wE = mix(stdE, invE, inv);
    wN = mix(stdN, invN, inv);
    conv = mix(stdConv, invConv, inv);
  }

  // Gentle planetary wave meander (Rossby waves) so belts feel organic, never ruler-straight
  let rossby = (fbm3D(d * 3.1 + vec3<f32>(2.3, -1.7, 4.1), sim.planet.planetSeed + 701u, 3) - 0.5);
  wN = wN + rossby * 0.38 * (1.0 - abs(sinLat) * 0.5);
  wE = wE + (fbm3D(d * 2.4 + vec3<f32>(-5.1, 3.2, 1.4), sim.planet.planetSeed + 733u, 2) - 0.5) * 0.18;

  // Mild monsoon inflow from ocean onto warm continents
  let monsoonScale = 0.22 * smoothstep(240.0, 310.0, tRad) * sim.simMeta.w;
  wE = wE + clamp(dLandE, -1.5, 1.5) * monsoonScale;
  wN = wN + clamp(dLandN, -1.5, 1.5) * monsoonScale;

  // Mountain barrier deflection + drag (wind flows around steep ridges while retaining uplift)
  let gradAltMag = sqrt(dAltE * dAltE + dAltN * dAltN);
  let rawOro = wE * dAltE + wN * dAltN;
  if (gradAltMag > 0.5) {
    let gDir = vec2<f32>(dAltE, dAltN) / gradAltMag;
    let wVec = vec2<f32>(wE, wN);
    let perp = dot(wVec, gDir);
    let deflected = wVec - gDir * perp * clamp(gradAltMag * 0.045, 0.0, 0.42);
    wE = deflected.x;
    wN = deflected.y;
  }
  let drag = mix(1.0, 0.80, landMask) / (1.0 + clamp(altKm * 0.06, 0.0, 0.45));
  wE = wE * drag;
  wN = wN * drag;

  // Gate surface wind by atmospheric presence, thermal drive, and exposed ridge acceleration
  let atmoWindGate = smoothstep(0.002, 0.06, sim.simMeta.w);
  let thermalDrive = clamp(0.68 + 0.52 * (sim.atmoMeta.y / 0.45), 0.58, 1.32);
  let ridgeExpose = 1.0 + clamp(gradAltMag * 0.025, 0.0, 0.22) * smoothstep(0.6, 3.5, altKm);
  wE = wE * atmoWindGate * thermalDrive * ridgeExpose;
  wN = wN * atmoWindGate * thermalDrive * ridgeExpose;
  let wMagFinal = sqrt(wE * wE + wN * wN);
  if (wMagFinal > 1.65) {
    let clampScale = 1.65 / wMagFinal;
    wE = wE * clampScale;
    wN = wN * clampScale;
  }

  // Scale orographic slope in physical km/rad units (550 km finite diff: plains ~0.08, mountains ~0.9-1.5)
  let oroSlope = clamp(rawOro * atmoWindGate * 0.014, -1.6, 1.6) * (0.35 + 0.65 * sim.simMeta.w);

  // Surface ocean gyre currents (Ekman drift + coastal deflection -> western warm / eastern cold currents)
  var cE: f32 = 0.0;
  var cN: f32 = 0.0;
  var upwellK: f32 = 0.0;
  let hasSea = sim.simMeta.z > 0.5;
  if (hasSea && landMask < 0.72) {
    let oceanOpen = 1.0 - smoothstep(0.30, 0.72, landMask);
    // Base zonal drift driven by surface wind stress
    cE = wE * 0.72;
    cN = wN * 0.14;
    // Deflect currents tangentially along continental coastlines!
    let lMag = sqrt(dLandE * dLandE + dLandN * dLandN);
    if (lMag > 0.35) {
      let coastN = vec2<f32>(dLandE, dLandN) / lMag;
      let rawC = vec2<f32>(cE, cN);
      let intoLand = dot(rawC, coastN);
      if (intoLand > 0.0) {
        // Poleward warm western-boundary branch when trade/equatorial water hits east coast (dLandE < 0),
        // equatorward cold eastern-boundary branch when westerly water hits west coast (dLandE > 0)!
        let tang = vec2<f32>(-coastN.y, coastN.x);
        let coastBias = select(-1.0, 1.35, dLandE < 0.0) * hemiSign;
        let slide = rawC - coastN * intoLand + tang * (coastBias * 0.72 * intoLand);
        cE = slide.x;
        cN = slide.y;
      }
      // Western-boundary poleward warm intensification along continental east coasts
      cN = cN + hemiSign * 0.42 * smoothstep(0.15, 1.4, -dLandE) * (1.0 - smoothstep(48.0, 72.0, absLatDeg));
      // Coastal upwelling along subtropical eastern boundaries (west coast of continents, equatorward flow)
      let isWestCoast = smoothstep(0.18, 1.5, dLandE);
      let eqFlow = smoothstep(0.02, 0.48, -cN * hemiSign);
      let subTropBand = smoothstep(6.0, 14.0, absLatDeg) * (1.0 - smoothstep(36.0, 52.0, absLatDeg));
      upwellK = isWestCoast * eqFlow * subTropBand * smoothstep(235.0, 295.0, sim.planet.eqTemp) * 11.5 * clamp(sim.atmoMeta.y / 0.45, 0.0, 1.35);
    }
    // Add subtle subtropical western-boundary poleward intensification near continents
    cE = cE * oceanOpen;
    cN = cN * oceanOpen;
  }

  let coord = vec2<i32>(i32(gid.x), i32(gid.y));
  textureStore(windOut, coord, i32(gid.z), vec4<f32>(wE, wN, conv, oroSlope));
  textureStore(oceanInitOut, coord, i32(gid.z), vec4<f32>(cE, cN, upwellK, tRad));
}

// =============================================================================
// Pass 3: cs_step_ocean -> semi-Lagrangian SST advection + coastal upwelling
// oceanPrev/Out = vec4(sstK, sstAnomalyK, cE, cN)
// =============================================================================
@group(0) @binding(1) var topoTex_ocn: texture_2d_array<f32>;
@group(0) @binding(2) var oceanFlowTex: texture_2d_array<f32>;
@group(0) @binding(3) var oceanPrevTex: texture_2d_array<f32>;
@group(0) @binding(4) var climSamp_ocn: sampler;
@group(0) @binding(5) var oceanOut: texture_storage_2d_array<rgba16float, write>;

@compute @workgroup_size(8, 8, 1)
fn cs_step_ocean(@builtin(global_invocation_id) gid: vec3<u32>) {
  if (gid.x >= CLIM_ALLOC_U || gid.y >= CLIM_ALLOC_U || gid.z >= 6u) {
    return;
  }
  let d = climateGidDir(gid);
  let tc = sampleCube66(topoTex_ocn, climSamp_ocn, d, 0u);
  let fl = sampleCube66(oceanFlowTex, climSamp_ocn, d, 0u);
  let curPrev = sampleCube66(oceanPrevTex, climSamp_ocn, d, 0u);
  let landMask = tc.z;
  let tRad = tc.w;
  let cE = fl.x;
  let cN = fl.y;
  let upwellK = fl.z;

  if (sim.simMeta.z < 0.5 || landMask > 0.72) {
    textureStore(
      oceanOut,
      vec2<i32>(i32(gid.x), i32(gid.y)),
      i32(gid.z),
      vec4<f32>(tRad, 0.0, 0.0, 0.0)
    );
    return;
  }

  let axis = normalize(sim.planet.spinAxis);
  let tb = buildSphereTangentBasis(d, axis);
  let dt = sim.simMeta.x;
  let isFirst = sim.simMeta.y < 0.5;
  let curr3D = tb.east * cE + tb.north * cN;
  let prevDir = normalize(d - curr3D * dt);
  let pTopo = sampleCube66(topoTex_ocn, climSamp_ocn, prevDir, 0u);

  var sstAdv = tRad;
  if (!isFirst) {
    let advSample = sampleCube66(oceanPrevTex, climSamp_ocn, prevDir, 0u);
    let selfSst = curPrev.x;
    sstAdv = select(selfSst, advSample.x, pTopo.z < 0.65);

    // 4-neighbor oceanic eddy diffusion
    let dEps = 0.036;
    let sE = sampleCube66(oceanPrevTex, climSamp_ocn, normalize(d + tb.east * dEps), 0u).x;
    let sW = sampleCube66(oceanPrevTex, climSamp_ocn, normalize(d - tb.east * dEps), 0u).x;
    let sN = sampleCube66(oceanPrevTex, climSamp_ocn, normalize(d + tb.north * dEps), 0u).x;
    let sS = sampleCube66(oceanPrevTex, climSamp_ocn, normalize(d - tb.north * dEps), 0u).x;
    let avgN = (sE + sW + sN + sS) * 0.25;
    sstAdv = mix(sstAdv, avgN, 0.14);
  }

  // Radiative damping toward T_rad + eastern-boundary cold upwelling cooling
  let dampRelOcn = clamp(sim.atmoMeta.y / 0.45, 0.0, 1.35);
  let anomCap = max(0.5, 22.0 * dampRelOcn);
  let targetT = max(20.0, tRad - upwellK);
  let sstNext = clamp(mix(sstAdv, targetT, 0.085), 15.0, 4200.0);
  let anom = clamp(sstNext - tRad, -anomCap, anomCap);

  textureStore(
    oceanOut,
    vec2<i32>(i32(gid.x), i32(gid.y)),
    i32(gid.z),
    vec4<f32>(sstNext, anom, cE, cN)
  );
}

// =============================================================================
// Pass 4: cs_step_atmosphere -> semi-Lagrangian moisture/heat advection + rain shadows
// atmoPrev/Out = vec4(T_air, q_vapor, precipSoil, cloudForcing)
// =============================================================================
@group(0) @binding(1) var topoTex_atm: texture_2d_array<f32>;
@group(0) @binding(2) var windTex_atm: texture_2d_array<f32>;
@group(0) @binding(3) var oceanTex_atm: texture_2d_array<f32>;
@group(0) @binding(4) var atmoPrevTex: texture_2d_array<f32>;
@group(0) @binding(5) var climSamp_atm: sampler;
@group(0) @binding(6) var atmoOut: texture_storage_2d_array<rgba16float, write>;

@compute @workgroup_size(8, 8, 1)
fn cs_step_atmosphere(@builtin(global_invocation_id) gid: vec3<u32>) {
  if (gid.x >= CLIM_ALLOC_U || gid.y >= CLIM_ALLOC_U || gid.z >= 6u) {
    return;
  }
  let d = climateGidDir(gid);
  let axis = normalize(sim.planet.spinAxis);
  let tb = buildSphereTangentBasis(d, axis);
  let dt = sim.simMeta.x;
  let isFirst = sim.simMeta.y < 0.5;
  let hasSea = sim.simMeta.z > 0.5;
  let pScale = sim.simMeta.w;

  let tc = sampleCube66(topoTex_atm, climSamp_atm, d, 0u);
  let wd = sampleCube66(windTex_atm, climSamp_atm, d, 0u);
  let oc = sampleCube66(oceanTex_atm, climSamp_atm, d, 0u);

  let altKm = tc.y;
  let landMask = tc.z;
  let tRad = tc.w;
  let wE = wd.x;
  let wN = wd.y;
  let conv = wd.z;
  let oroSlope = wd.w;
  let sstK = oc.x;
  let sstAnom = oc.y;

  let wind3D = tb.east * wE + tb.north * wN;
  let prevDir = normalize(d - wind3D * dt);

  var tAir = select(sstK, tRad, landMask > 0.5 || !hasSea);
  var qVap = select(0.18, 0.85 * clausiusClapeyronSat(sstK, sim.planet.eqTemp), hasSea && landMask < 0.5);
  var pSoil = clamp(0.50 + sim.planet.moistureBias * 0.5, 0.08, 0.92);

  if (!isFirst) {
    let adv = sampleCube66(atmoPrevTex, climSamp_atm, prevDir, 0u);
    let selfA = sampleCube66(atmoPrevTex, climSamp_atm, d, 0u);
    let dEps = 0.04;
    let nE = sampleCube66(atmoPrevTex, climSamp_atm, normalize(d + tb.east * dEps), 0u);
    let nW = sampleCube66(atmoPrevTex, climSamp_atm, normalize(d - tb.east * dEps), 0u);
    let nN = sampleCube66(atmoPrevTex, climSamp_atm, normalize(d + tb.north * dEps), 0u);
    let nS = sampleCube66(atmoPrevTex, climSamp_atm, normalize(d - tb.north * dEps), 0u);
    let avgN = (nE + nW + nN + nS) * 0.25;

    let tDiff = mix(0.09, 0.28, sim.atmoMeta.w);
    tAir = mix(adv.x, avgN.x, tDiff);
    qVap = mix(adv.y, avgN.y, 0.06);
    pSoil = selfA.z;
  }

  // 1. Air Temperature: maritime SST coupling + mild continentality + bounded Foehn/latent/wind-chill equilibrium
  let windSpeedNorm = length(vec2<f32>(wE, wN));
  let upSlope = max(0.0, oroSlope);
  let downSlope = max(0.0, -oroSlope);
  let dampRel = clamp(sim.atmoMeta.y / 0.45, 0.0, 1.35);
  let foehnWarmK = clamp(downSlope * 5.0 * pScale, 0.0, 10.0) * dampRel;
  let latentK = clamp(min(qVap, 0.9) * upSlope * 1.8 * pScale, 0.0, 3.5) * dampRel;
  let windChillK = clamp(smoothstep(0.45, 1.35, windSpeedNorm) * smoothstep(0.5, 3.8, altKm) * 4.5 * pScale, 0.0, 5.5) * dampRel;
  let targetOceanT = select(tRad, sstK, hasSea);
  let contShift = (tRad - sim.planet.eqTemp) * 0.08 * landMask;
  let targetLandT = tRad + contShift + foehnWarmK + latentK - windChillK;
  let relaxT = select(0.28, 0.22, landMask > 0.5);
  tAir = clamp(mix(tAir, mix(targetOceanT, targetLandT, landMask), relaxT), 15.0, 4200.0);

  // 2. Evaporation / Moisture Source (Clausius-Clapeyron + warm/cold ocean current anomalies + onshore/offshore advection)
  let tBase = max(20.0, select(tAir, sstK, hasSea && landMask < 0.5));
  let qSat = clausiusClapeyronSat(tBase, sim.planet.eqTemp);
  let sinLat = clamp(dot(d, axis), -1.0, 1.0);
  let absLatDeg = abs(asin(sinLat)) * 57.2957795;
  let tiltDeg = clamp(sim.planet.obliquity * 57.2957795, 0.0, 90.0);
  let inv = smoothstep(42.0, 66.0, tiltDeg);
  let rotActive = smoothstep(0.25, 0.75, sim.planet.rotationBands);
  // Latitude-based Hadley cell descending-branch subsidence & PET peaking around |lat| ~ 25°
  let hadleyLatOff = (absLatDeg - 25.0) / 10.5;
  let hadleyBell = exp(-(hadleyLatOff * hadleyLatOff)) * rotActive * (1.0 - inv);
  let petDry = hadleyBell * smoothstep(275.0, 305.0, tAir) * landMask;

  // Upwind surface & sea-surface temperature check for onshore vs. offshore coastal moisture advection
  let upwindTopo = sampleCube66(topoTex_atm, climSamp_atm, prevDir, 0u);
  let upwindOcean = sampleCube66(oceanTex_atm, climSamp_atm, prevDir, 0u);
  let upwindLand = upwindTopo.z;
  let upwindSstAnom = upwindOcean.y;
  let isOffshore = smoothstep(0.45, 0.75, upwindLand) * landMask;
  let coldCoastSuppress = select(
    0.0,
    (1.0 - upwindLand) * smoothstep(-0.5, -4.5, upwindSstAnom) * landMask,
    hasSea
  );
  let warmOnshoreBoost = select(
    0.0,
    (1.0 - upwindLand) * smoothstep(0.5, 4.0, upwindSstAnom) * landMask,
    hasSea
  );

  if (hasSea && landMask < 0.5) {
    // Warm poleward currents & brisk winds supercharge evaporation; cold upwelling starves onshore moisture
    let seaIcePenalty = select(0.35, 1.0, sstK > sim.planet.eqTemp * 0.78 || sstK > 268.0);
    let currentEvapGain = mix(0.40, 1.35, clamp(sstAnom * 0.08 + 0.5, 0.0, 1.0));
    let windEvapFac = clamp(0.45 + 0.68 * windSpeedNorm, 0.30, 1.42);
    let windEvapTargetFac = clamp(0.76 + 0.28 * windSpeedNorm, 0.65, 1.18);
    let evapTarget = clamp(currentEvapGain * windEvapTargetFac * qSat, 0.08, 2.0);
    let evapRate = mix(0.35, 0.62, clamp(sstAnom * 0.06 + 0.5, 0.0, 1.0)) * windEvapFac * pScale * seaIcePenalty;
    qVap = mix(qVap, evapTarget, clamp(evapRate, 0.08, 0.78));
  } else {
    // Land wind-fetch transport: offshore winds and cold eastern-boundary currents suppress coastal moisture
    let coastalAdvectMult = mix(1.0, 0.25, isOffshore) * (1.0 - coldCoastSuppress * 0.65) + warmOnshoreBoost * 0.16;
    let evapLand = pSoil * 0.42 * clamp(qSat, 0.20, 1.30) * pScale * coastalAdvectMult;
    qVap = qVap * (0.968 - coldCoastSuppress * 0.08 - petDry * 0.12) + evapLand * 0.055;
  }

  // 3. Condensation, Orographic Uplift, Leeward Rain Shadow, Hadley Subsidence & Dynamical Convergence
  let convRain = max(0.0, conv) * 0.58 * pScale;
  let subsideDry = max(0.0, -conv) * 0.52;
  let oroRain = upSlope * 1.15 * qVap;
  let totalRainRaw = qVap * (0.24 + convRain + 0.14 * smoothstep(0.5, 6.0, altKm)) + oroRain;
  let hadleyRainScale = mix(1.0, 0.22, hadleyBell * 0.85);
  let rainOut = clamp(
    totalRainRaw * (1.0 - subsideDry * 0.68) * hadleyRainScale * (1.0 - coldCoastSuppress * 0.55),
    0.0,
    2.2
  );

  // Strip vapor strongly on tall mountain barriers and subtropical Hadley subsidence belts
  let oroDeplete = exp(-upSlope * 0.85);
  let convDeplete = 1.0 - clamp(conv * 0.035, 0.0, 0.09);
  qVap = clamp(qVap * oroDeplete * convDeplete - petDry * 0.10, 0.015, 2.0);

  // 4. Soil Moisture Equilibrium driven directly by wind-advected humidity, precipitation, desiccation & Hadley PET
  let humidSupply = clamp(qVap / max(0.35, qSat * 0.85), 0.0, 1.25);
  let windDryLand = smoothstep(0.55, 1.35, windSpeedNorm) * (1.0 - clamp(humidSupply, 0.0, 1.0)) * 0.16 * landMask * pScale;
  let moistBias = sim.planet.moistureBias * 0.35;
  let targetSoil = clamp(
    0.06 + humidSupply * 0.50 + rainOut * 0.36 - subsideDry * 0.38 - petDry * 0.42 - coldCoastSuppress * 0.36 - downSlope * 0.34 - windDryLand + moistBias,
    0.02,
    0.98
  );
  let finalSoil = mix(clamp(mix(pSoil, targetSoil, 0.30), 0.02, 0.98), 1.0, (1.0 - landMask) * select(0.0, 1.0, hasSea));
  let windCloudBoost = clamp((windSpeedNorm - 0.65) * 0.10, 0.0, 0.09) * clamp(humidSupply, 0.0, 1.0);
  let cloudForcing = clamp(
    0.34 + rainOut * 0.48 + max(0.0, conv) * 0.28 - subsideDry * 0.40 - downSlope * 0.24 + windCloudBoost,
    0.0,
    1.0
  );

  textureStore(
    atmoOut,
    vec2<i32>(i32(gid.x), i32(gid.y)),
    i32(gid.z),
    vec4<f32>(tAir, qVap, finalSoil, cloudForcing)
  );
}

// =============================================================================
// Pass 5: cs_pack_cache -> pack solved climate & wind/current arrays into slot
// climateCache = vec4(T_air, precipSoil, q_vapor, cloudForcing)
// windCache    = vec4(windE, windN, sstAnomalyK, landMask)
// =============================================================================
@group(0) @binding(1) var topoTex_pk: texture_2d_array<f32>;
@group(0) @binding(2) var windTex_pk: texture_2d_array<f32>;
@group(0) @binding(3) var oceanTex_pk: texture_2d_array<f32>;
@group(0) @binding(4) var atmoTex_pk: texture_2d_array<f32>;
@group(0) @binding(5) var climateCacheOut: texture_storage_2d_array<rgba16float, write>;
@group(0) @binding(6) var windCacheOut: texture_storage_2d_array<rgba16float, write>;

@compute @workgroup_size(8, 8, 1)
fn cs_pack_cache(@builtin(global_invocation_id) gid: vec3<u32>) {
  if (gid.x >= CLIM_ALLOC_U || gid.y >= CLIM_ALLOC_U || gid.z >= 6u) {
    return;
  }
  let coord = vec2<i32>(i32(gid.x), i32(gid.y));
  let srcLayer = i32(gid.z);
  let dstLayer = i32(sim.cacheMeta.x + gid.z);

  let t = textureLoad(topoTex_pk, coord, srcLayer, 0);
  let w = textureLoad(windTex_pk, coord, srcLayer, 0);
  let o = textureLoad(oceanTex_pk, coord, srcLayer, 0);
  let a = textureLoad(atmoTex_pk, coord, srcLayer, 0);

  textureStore(climateCacheOut, coord, dstLayer, vec4<f32>(a.x, a.z, a.y, a.w));
  textureStore(windCacheOut, coord, dstLayer, vec4<f32>(w.x, w.y, o.y, t.z));
}
