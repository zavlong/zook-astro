// Zook Astro — Stage 0/1 Pure Planetary Surface Sampling Shader (WGSL)
//
// Single continuous GPU source of truth for planetary topography & climate.
// - Strictly 64-byte aligned `PlanetParams` uniform struct (4 x 16-byte blocks)
// - Seamless 3D unit-direction noise & internal 3D tectonic Voronoi (no polar pinch / seams)
// - Returns vec4<f32>(elevation, temperatureK, moisture, cloudDensity)

struct PlanetParams {
  // Block 0 (bytes 0-15)
  spinAxis: vec3<f32>,
  gravity: f32,
  // Block 1 (bytes 16-31)
  seaLevel: f32,
  obliquity: f32,
  rotationBands: f32,
  eqTemp: f32,
  // Block 2 (bytes 32-47)
  planetSeed: u32,
  tectonicMode: u32,
  continentScale: f32,
  ridgeStrength: f32,
  // Block 3 (bytes 48-63)
  moistureBias: f32,
  lapseRate: f32,
  craterDensity: f32,
  maxElevationMeters: f32,
};

fn pcgMixU32(v_in: u32) -> u32 {
  var v = v_in;
  v = v ^ (v >> 16u);
  v = v * 0x7feb352du;
  v = v ^ (v >> 15u);
  v = v * 0x846ca68bu;
  v = v ^ (v >> 16u);
  return v;
}

fn hash3u(ix: i32, iy: i32, iz: i32, seed: u32) -> u32 {
  let ux = bitcast<u32>(ix) * 0x27d4eb2du;
  let uy = bitcast<u32>(iy) * 0x165667b1u;
  let uz = bitcast<u32>(iz) * 0xd3a2646cu;
  return pcgMixU32(ux ^ uy ^ uz ^ (seed * 0x9e3779b9u));
}

fn hash3f(ix: i32, iy: i32, iz: i32, seed: u32) -> f32 {
  return f32(hash3u(ix, iy, iz, seed) & 0x00ffffffu) * (1.0 / 16777216.0);
}

fn hash3vec(ix: i32, iy: i32, iz: i32, seed: u32) -> vec3<f32> {
  let hx = hash3f(ix, iy, iz, seed);
  let hy = hash3f(ix, iy, iz, seed + 1013u);
  let hz = hash3f(ix, iy, iz, seed + 2027u);
  return vec3<f32>(hx, hy, hz);
}

// C2 quintic-interpolated 3D value noise on integer lattice (deterministic u32 hash).
fn noise3D(p: vec3<f32>, seed: u32) -> f32 {
  let i = floor(p);
  let f = p - i;
  let ix = i32(i.x);
  let iy = i32(i.y);
  let iz = i32(i.z);

  let u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);

  let n000 = hash3f(ix, iy, iz, seed);
  let n100 = hash3f(ix + 1, iy, iz, seed);
  let n010 = hash3f(ix, iy + 1, iz, seed);
  let n110 = hash3f(ix + 1, iy + 1, iz, seed);
  let n001 = hash3f(ix, iy, iz + 1, seed);
  let n101 = hash3f(ix + 1, iy, iz + 1, seed);
  let n011 = hash3f(ix, iy + 1, iz + 1, seed);
  let n111 = hash3f(ix + 1, iy + 1, iz + 1, seed);

  let nx00 = mix(n000, n100, u.x);
  let nx10 = mix(n010, n110, u.x);
  let nx01 = mix(n001, n101, u.x);
  let nx11 = mix(n011, n111, u.x);

  let nxy0 = mix(nx00, nx10, u.y);
  let nxy1 = mix(nx01, nx11, u.y);

  return mix(nxy0, nxy1, u.z);
}

fn fbm3D(p_in: vec3<f32>, seed: u32, octaves: i32) -> f32 {
  var value: f32 = 0.0;
  var amp: f32 = 0.5;
  var freq: f32 = 1.0;
  var norm: f32 = 0.0;
  for (var i: i32 = 0; i < octaves; i = i + 1) {
    let octSeed = seed + u32(i) * 7919u;
    value = value + amp * noise3D(p_in * freq, octSeed);
    norm = norm + amp;
    freq = freq * 2.03;
    amp = amp * 0.5;
  }
  return value / max(norm, 1e-5);
}

fn ridgedFbm3D(p_in: vec3<f32>, seed: u32, octaves: i32) -> f32 {
  var value: f32 = 0.0;
  var amp: f32 = 0.55;
  var freq: f32 = 1.0;
  var norm: f32 = 0.0;
  for (var i: i32 = 0; i < octaves; i = i + 1) {
    let octSeed = seed + u32(i) * 6151u;
    let n = noise3D(p_in * freq, octSeed);
    let r = 1.0 - abs(n * 2.0 - 1.0);
    value = value + amp * (r * r);
    norm = norm + amp;
    freq = freq * 2.07;
    amp = amp * 0.5;
  }
  return value / max(norm, 1e-5);
}

// Named `quinticStep` to avoid colliding with `smootherstep` in concatenated terrain shaders.
fn quinticStep(lo: f32, hi: f32, x: f32) -> f32 {
  let t = clamp((x - lo) / max(1e-5, hi - lo), 0.0, 1.0);
  return t * t * t * (t * (t * 6.0 - 15.0) + 10.0);
}

// Internal local-register C² continuum 3D plate tectonics (Wendland kernel, never stored in atlas).
// Eliminates Voronoi polygon-edge cliffs and triple-junction step discontinuities.
// Returns vec3<f32>(smoothBuoyancy, converge, diverge).
fn evalTectonicPlates3D(d: vec3<f32>, scale: f32, seed: u32) -> vec3<f32> {
  let warp = vec3<f32>(
    fbm3D(d * 1.85, seed + 211u, 4) - 0.5,
    fbm3D(d * 1.85 + vec3<f32>(11.3, 4.7, 2.1), seed + 263u, 4) - 0.5,
    fbm3D(d * 1.85 + vec3<f32>(3.9, 13.1, 7.3), seed + 307u, 4) - 0.5
  ) * 0.30;

  let q = (d + warp) * max(scale, 0.35) * 1.45;
  let baseCell = floor(q);
  let baseI = vec3<i32>(i32(baseCell.x), i32(baseCell.y), i32(baseCell.z));

  let R: f32 = 1.12;
  let invR: f32 = 1.0 / R;
  let gScale: f32 = 20.0 / (R * R);

  var sumW: f32 = 0.0;
  var sumBuoy: f32 = 0.0;
  var sumVel = vec3<f32>(0.0);
  var sumDotRV: f32 = 0.0;
  var sumGR = vec3<f32>(0.0);

  for (var dz: i32 = -1; dz <= 1; dz = dz + 1) {
    for (var dy: i32 = -1; dy <= 1; dy = dy + 1) {
      for (var dx: i32 = -1; dx <= 1; dx = dx + 1) {
        let cx = baseI.x + dx;
        let cy = baseI.y + dy;
        let cz = baseI.z + dz;
        let jitter = hash3vec(cx, cy, cz, seed + 101u) * 0.60 + vec3<f32>(0.20);
        let site = vec3<f32>(f32(cx), f32(cy), f32(cz)) + jitter;
        let diff = site - q;
        let dist = sqrt(dot(diff, diff));
        let t = dist * invR;
        if (t < 1.0) {
          let om = 1.0 - t;
          let om2 = om * om;
          let om3 = om2 * om;
          let K = om2 * om2 * (4.0 * t + 1.0);
          let g = gScale * om3;
          let plateBuoy = hash3f(cx, cy, cz, seed + 409u) * 2.0 - 1.0;
          let plateVel = normalize(hash3vec(cx, cy, cz, seed + 521u) * 2.0 - vec3<f32>(1.0) + vec3<f32>(1e-4));

          sumW = sumW + K;
          sumBuoy = sumBuoy + K * plateBuoy;
          sumVel = sumVel + K * plateVel;
          sumDotRV = sumDotRV + g * dot(diff, plateVel);
          sumGR = sumGR + g * diff;
        }
      }
    }
  }

  let invW = 1.0 / max(sumW, 1e-5);
  let smoothBuoy = sumBuoy * invW;
  let velAvg = sumVel * invW;
  let divV = (sumDotRV - dot(sumGR, velAvg)) * invW;
  let converge = clamp(-divV * 0.26, 0.0, 1.0);
  let diverge = clamp(divV * 0.26, 0.0, 1.0);

  return vec3<f32>(smoothBuoy, converge, diverge);
}

struct PlanetSampleDetail {
  sample: vec4<f32>,    // (elevation, temperatureK, moisture, cloudDensity)
  plate: vec3<f32>,     // (smoothBuoy, converge, diverge)
  midRelief: vec4<f32>, // (midElevDelta, rangeMask, valleyMask, hillMask)
};

// Domain-warped mid-level elevation noise map (Nyquist-safe for 128x128 cube atlas).
// Couples rolling hills, strike-aligned cordillera ranges, and valleys to plate boundaries.
fn evalMidLevelElevation3D(
  d: vec3<f32>, cScale: f32, seed: u32, plate: vec3<f32>, ridgeStrength: f32, tectonicMode: u32
) -> vec4<f32> {
  if (tectonicMode == 4u) { return vec4<f32>(0.0); }
  let wFreq = cScale * 2.3;
  let warp = vec3<f32>(
    fbm3D(d * wFreq, seed + 1511u, 3) - 0.5,
    fbm3D(d * wFreq + vec3<f32>(5.7, -3.1, 9.4), seed + 1559u, 3) - 0.5,
    fbm3D(d * wFreq + vec3<f32>(-8.2, 6.9, 2.3), seed + 1597u, 3) - 0.5
  ) * 0.14;
  let dw = d + warp;
  let rawMidHills = fbm3D(dw * cScale * 4.4, seed + 1637u, 3);
  let midHills = rawMidHills - 0.5;
  let hillSwell = quinticStep(0.28, 0.85, rawMidHills) - 0.14;
  let midRidges = ridgedFbm3D(dw * cScale * 5.0, seed + 1709u, 3);
  let vField = abs(fbm3D(dw * cScale * 4.2 + vec3<f32>(4.1, -6.3, 8.7), seed + 1777u, 3) - 0.5) * 2.0;
  let vBand = 1.0 - quinticStep(0.0, 0.34, vField);
  let valleyCarve = vBand * vBand;
  let rK = clamp(ridgeStrength, 0.25, 1.8);
  let hillRegion = quinticStep(0.38, 0.78, fbm3D(d * cScale * 1.9 + vec3<f32>(3.1, -5.4, 2.7), seed + 1613u, 3));

  if (tectonicMode == 0u) {
    let foldPhase = plate.x * 6.5 + (plate.y - plate.z) * 5.2 + midHills * 2.6;
    let foldChain = 0.5 + 0.5 * cos(foldPhase * 3.14159265);
    let foldPeak = foldChain * foldChain;
    let foldTrough = (1.0 - foldChain) * (1.0 - foldChain);
    let overriding = 0.42 + 0.58 * quinticStep(-0.35, 0.30, plate.x);
    let convCore = quinticStep(0.10, 0.72, plate.y) * overriding;
    let convFoothill = quinticStep(0.02, 0.36, plate.y) * (1.0 - 0.45 * convCore);
    let divShoulder = quinticStep(0.06, 0.46, plate.z) * (1.0 - quinticStep(0.46, 0.88, plate.z));
    let divRift = quinticStep(0.36, 0.90, plate.z);
    let rangeLift = convCore * (0.105 + 0.22 * midRidges * (0.45 + 0.55 * foldPeak)) * (0.65 + 0.55 * rK);
    let convValley = -convCore * (0.018 * foldTrough + 0.016 * valleyCarve) * rK;
    let hillLift = (0.014 + 0.026 * hillRegion + 0.034 * convFoothill + 0.024 * divShoulder) * hillSwell * (0.65 + 0.45 * rK)
      + convFoothill * (0.018 * midRidges - 0.007 * valleyCarve) * rK;
    let riftDelta = divShoulder * (0.042 + 0.050 * midRidges) * rK
      - divRift * (0.036 + 0.014 * (0.5 - midHills)) * rK;
    let trench = -quinticStep(0.14, 0.78, plate.y) * (1.0 - quinticStep(-0.35, 0.12, plate.x)) * 0.065 * rK;
    let interiorValley = -0.006 * valleyCarve * quinticStep(-0.15, 0.35, plate.x);
    let midDelta = rangeLift + convValley + hillLift + riftDelta + trench + interiorValley;
    return vec4<f32>(
      midDelta,
      clamp(convCore * (0.35 + 0.65 * foldPeak) + divShoulder * 0.45, 0.0, 1.0),
      clamp(divRift + convCore * max(foldTrough * 0.75, valleyCarve) + valleyCarve * 0.35, 0.0, 1.0),
      clamp(hillRegion * 0.45 + convFoothill * 0.55 + divShoulder * 0.35, 0.0, 1.0)
    );
  }
  if (tectonicMode == 3u) {
    return vec4<f32>(hillSwell * 0.026 + (midRidges - 0.38) * 0.095 * rK - valleyCarve * 0.016, clamp(midRidges * 0.85, 0.0, 1.0), clamp(valleyCarve * 0.75, 0.0, 1.0), 0.28 * (0.35 + 0.65 * hillRegion));
  }
  if (tectonicMode == 2u) {
    return vec4<f32>(hillSwell * 0.014 + (midRidges - 0.45) * 0.045 * rK - valleyCarve * 0.014, clamp(midRidges * 0.35, 0.0, 1.0), clamp(valleyCarve * 0.65, 0.0, 1.0), 0.16 * (0.35 + 0.65 * hillRegion));
  }
  return vec4<f32>(hillSwell * 0.026 + (midRidges - 0.40) * 0.095 * rK - valleyCarve * 0.012, clamp(midRidges * 0.50, 0.0, 1.0), clamp(valleyCarve * 0.55, 0.0, 1.0), 0.32 * (0.35 + 0.65 * hillRegion));
}

// Overlap-safe 3D spherical crater layer (3x3x3 cell neighborhood, zero Voronoi clipping, zero seams).
fn evalSphericalCraterLayer(
  d: vec3<f32>,
  freq: f32,
  seed: u32,
  spawnChance: f32,
  depthScale: f32,
  allowPeak: bool
) -> f32 {
  let q = d * freq;
  let base = floor(q);
  let bx = i32(base.x);
  let by = i32(base.y);
  let bz = i32(base.z);

  var delta: f32 = 0.0;
  for (var dz: i32 = -1; dz <= 1; dz = dz + 1) {
    for (var dy: i32 = -1; dy <= 1; dy = dy + 1) {
      for (var dx: i32 = -1; dx <= 1; dx = dx + 1) {
        let cx = bx + dx;
        let cy = by + dy;
        let cz = bz + dz;
        if (hash3f(cx, cy, cz, seed + 409u) > spawnChance) {
          continue;
        }
        let jitter = hash3vec(cx, cy, cz, seed) * 0.64 + vec3<f32>(0.18);
        let site = vec3<f32>(f32(cx), f32(cy), f32(cz)) + jitter;
        let sizeH = hash3f(cx, cy, cz, seed + 827u);
        let r = 0.18 + 0.24 * sizeH;
        let diff = q - site;
        let dist = length(diff);
        let u = dist / r;
        if (u < 1.38) {
          let bowl = 1.0 - quinticStep(0.0, 0.86, u);
          let rim = quinticStep(0.54, 0.88, u) * (1.0 - quinticStep(0.88, 1.38, u));
          let peak = select(0.0, (1.0 - quinticStep(0.0, 0.28, u)) * 0.30, allowPeak && sizeH > 0.48);
          delta = delta + depthScale * (0.65 + 0.70 * sizeH) * (-bowl + rim * 0.36 + peak);
        }
      }
    }
  }
  return delta;
}

// Obliquity-coupled circulation moisture anomaly mirroring `obliquityClimate.ts`.
fn evalCirculationMoisture(effAbsLat: f32, rotationBands: f32, tiltDeg: f32, inv: f32) -> f32 {
  if (rotationBands >= 4.5) {
    let zonalBands = cos((effAbsLat * 0.0174532925) * 5.5) * (0.22 * (1.0 - 0.35 * inv));
    let pShiftA = (effAbsLat - 70.0) / 16.0;
    let pShiftB = effAbsLat / 18.0;
    let polarShift = exp(-(pShiftA * pShiftA)) * 0.16 - exp(-(pShiftB * pShiftB)) * 0.14;
    return zonalBands + inv * polarShift;
  }

  if (rotationBands <= 1.5) {
    let sA = effAbsLat / 38.0;
    let sB = (effAbsLat - 72.0) / 18.0;
    let iA = (effAbsLat - 68.0) / 20.0;
    let iB = effAbsLat / 26.0;
    let stdTerm = exp(-(sA * sA)) * 0.24 - exp(-(sB * sB)) * 0.26;
    let invTerm = exp(-(iA * iA)) * 0.26 - exp(-(iB * iB)) * 0.26;
    return mix(stdTerm, invTerm, inv);
  }

  let itczWidth = 10.5 + tiltDeg * 0.22;
  let itczAmp = max(0.14, 0.30 - tiltDeg * 0.0022);
  let hadleyCenter = 22.0 + tiltDeg * 0.28;
  let hadleyWidth = 9.5 + tiltDeg * 0.16;
  let hadleyAmp = max(0.16, 0.38 - tiltDeg * 0.003);
  let ferrelCenter = min(68.0, 49.0 + tiltDeg * 0.22);
  let ferrelWidth = 13.5 + tiltDeg * 0.06;

  let tItcz = effAbsLat / itczWidth;
  let tHadley = (effAbsLat - hadleyCenter) / hadleyWidth;
  let tFerrel = (effAbsLat - ferrelCenter) / ferrelWidth;
  let stdTerm =
    exp(-(tItcz * tItcz)) * itczAmp -
    exp(-(tHadley * tHadley)) * hadleyAmp +
    exp(-(tFerrel * tFerrel)) * 0.18;

  let i1 = effAbsLat / 22.0;
  let i2 = (effAbsLat - 68.0) / 18.0;
  let i3 = (effAbsLat - 38.0) / 14.0;
  let invTerm =
    -exp(-(i1 * i1)) * 0.28 +
    exp(-(i2 * i2)) * 0.26 +
    exp(-(i3 * i3)) * 0.08;

  return mix(stdTerm, invTerm, inv);
}

// Obliquity-coupled cloud-belt envelope mirroring `obliquityClimate.ts`.
fn evalCloudEnvelope(effAbsLat: f32, rotationBands: f32, tiltDeg: f32, inv: f32) -> f32 {
  if (rotationBands <= 1.5) {
    let sA = effAbsLat / 28.0;
    let sB = (effAbsLat - 78.0) / 14.0;
    let iA = (effAbsLat - 68.0) / 20.0;
    let iB = effAbsLat / 24.0;
    let stdHood = 0.82 + 0.22 * exp(-(sA * sA)) + 0.18 * exp(-(sB * sB));
    let invHood = 0.82 + 0.28 * exp(-(iA * iA)) - 0.20 * exp(-(iB * iB));
    return mix(stdHood, invHood, inv);
  }

  let itczWidth = 8.5 + tiltDeg * 0.18;
  let itczAmp = max(0.14, 0.36 - tiltDeg * 0.0025);
  let clearCenter = 22.5 + tiltDeg * 0.28;
  let clearWidth = 9.0 + tiltDeg * 0.14;
  let clearAmp = max(0.12, 0.28 - tiltDeg * 0.002);
  let ferrelCenter = min(68.0, 49.0 + tiltDeg * 0.22);
  let ferrelWidth = 14.0 + tiltDeg * 0.06;

  let tItcz = effAbsLat / itczWidth;
  let tClear = (effAbsLat - clearCenter) / clearWidth;
  let tFerrel = (effAbsLat - ferrelCenter) / ferrelWidth;
  let stdEnv =
    0.76 +
    exp(-(tItcz * tItcz)) * itczAmp -
    exp(-(tClear * tClear)) * clearAmp +
    exp(-(tFerrel * tFerrel)) * 0.26;

  let i1 = effAbsLat / 22.0;
  let i2 = (effAbsLat - 68.0) / 18.0;
  let i3 = (effAbsLat - 38.0) / 14.0;
  let invEnv =
    0.76 -
    exp(-(i1 * i1)) * 0.26 +
    exp(-(i2 * i2)) * 0.32 +
    exp(-(i3 * i3)) * 0.10;

  return mix(stdEnv, invEnv, inv);
}

// C¹-smooth upper-tail hypsometric elevation curve:
// Keeps normal continents/plains gently sloped (<= 3.8 km) while mountain ranges
// and shield volcanoes shoot up to `maxElevM` (~10 km average Earth up to 25–42 km low-g).
fn evalMacroElevationMeters(hIn: f32, maxElevMIn: f32, hasSea: bool) -> f32 {
  let h = clamp(hIn, 0.0, 1.0);
  let maxElevM = clamp(maxElevMIn, 0.0, 45000.0);
  if (maxElevM <= 0.0 || h <= 0.0) {
    return 0.0;
  }
  let baseCap = min(3800.0, maxElevM * 0.48);
  let extraRelief = max(0.0, maxElevM - baseCap);
  let shelfRamp = select(1.0, quinticStep(0.0, 0.18, h), hasSea);
  let baseLand = h * baseCap * mix(0.28, 1.0, shelfRamp);
  let peakMask = smoothstep(0.38, 0.88, h);
  return baseLand + pow(peakMask, 1.85) * extraRelief;
}

// Tropospheric adiabatic cooling smoothly saturated at the tropopause/exosphere floor.
// Never cools airless worlds (`lapseRate <= 0.001`) and never warms cold polar/night regions.
fn applyClampedLapseRate(tClimate: f32, altKm: f32, p: PlanetParams) -> f32 {
  if (p.lapseRate <= 0.001 || altKm <= 0.0) {
    return max(15.0, tClimate);
  }
  let gravityScale = clamp(p.gravity, 0.25, 3.0);
  let lapseKPerKm = (p.lapseRate / 8.0) * (0.65 + 0.35 * gravityScale);
  let tropoKm = clamp(14.0 / gravityScale, 6.0, 28.0);
  let effAltKm = tropoKm * (1.0 - exp(-altKm / tropoKm));
  let exosphereFloorK = max(35.0, p.eqTemp * 0.68);
  let maxDropK = max(0.0, tClimate - exosphereFloorK);
  let dropK = min(effAltKm * lapseKPerKm, maxDropK);
  return max(15.0, tClimate - dropK);
}

// Pure continuous planetary surface sampler with pre-evaluated plate attributes
// (lets central-difference normal taps reuse the center point's expensive tectonic plate lookup).
// Output: vec4<f32>(elevation [0..1], temperature [K], moisture [0..1], cloudDensity [0..1]).
fn samplePlanetWithPlate(dir: vec3<f32>, plateIn: vec3<f32>, p: PlanetParams) -> PlanetSampleDetail {
  let d = normalize(dir);
  let axis = normalize(p.spinAxis);
  let cScale = max(p.continentScale, 0.25);

  // 1. Topography (internal plates + seeded 3D fBm, mid-level relief & ridged orogeny)
  var elevation: f32 = 0.5;
  var plate = vec3<f32>(0.0);
  var midRelief = vec4<f32>(0.0);
  if (p.tectonicMode == 4u) {
    // Fluid / gas envelope — continuous banded height field
    let latBand = fbm3D(vec3<f32>(d.x * 0.8, d.y * 5.2, d.z * 0.8), p.planetSeed + 19u, 4);
    elevation = clamp(0.45 + (latBand - 0.5) * 0.18, 0.0, 1.0);
  } else if (p.tectonicMode == 2u) {
    // Glacial / icy world shell with prominent planetary-scale Europa/Enceladus cryotectonic lineae
    let macroIce = fbm3D(d * cScale * 0.9, p.planetSeed + 19u, 4);
    let mesoIce = fbm3D(d * cScale * 2.1, p.planetSeed + 83u, 3);
    let rGain = 0.72 + 0.55 * clamp(p.ridgeStrength, 0.25, 1.5);
    let warp1 = (fbm3D(d * cScale * 1.15, p.planetSeed + 1277u, 3) - 0.5) * 0.22;
    let warp2 = (fbm3D(d * cScale * 1.35 + vec3<f32>(4.1, -3.3, 2.7), p.planetSeed + 1297u, 3) - 0.5) * 0.18;
    let crackA = abs(fbm3D(d * cScale * 1.55 + vec3<f32>(warp1, -warp1 * 0.6, warp1 * 0.8), p.planetSeed + 1319u, 3) - 0.5);
    let dRot = vec3<f32>(d.z, -d.x, d.y);
    let crackB = abs(fbm3D(dRot * cScale * 2.25 + vec3<f32>(-warp2, warp2 * 0.7, warp2 * 0.4), p.planetSeed + 1367u, 3) - 0.5);
    let troughA = 1.0 - smoothstep(0.0, 0.068, crackA);
    let ridgeA = smoothstep(0.048, 0.092, crackA) * (1.0 - smoothstep(0.092, 0.155, crackA));
    let troughB = 1.0 - smoothstep(0.0, 0.052, crackB);
    let ridgeB = smoothstep(0.036, 0.072, crackB) * (1.0 - smoothstep(0.072, 0.125, crackB));
    let crackDelta = (-(troughA * 0.29 + troughB * 0.21) + (ridgeA * 0.075 + ridgeB * 0.050)) * rGain;
    midRelief = evalMidLevelElevation3D(d, cScale, p.planetSeed, plate, p.ridgeStrength, p.tectonicMode);
    let baseElev = macroIce * 0.58 + mesoIce * 0.22 + 0.18 + crackDelta;
    let aboveSea = baseElev - p.seaLevel;
    let negGate = select(1.0, max(quinticStep(0.02, 0.14, aboveSea), 1.0 - quinticStep(-0.06, 0.0, aboveSea)), p.seaLevel > 0.001);
    let midApplied = max(0.0, midRelief.x) + min(0.0, midRelief.x) * negGate;
    elevation = clamp(baseElev + midApplied, 0.0, 1.0);
  } else {
    let macroCont = fbm3D(d * cScale, p.planetSeed, 5);
    let mesoHills = fbm3D(d * cScale * 2.4, p.planetSeed + 73u, 4);
    let ridges = ridgedFbm3D(d * cScale * 1.9, p.planetSeed + 499u, 4);
    let macroC = clamp((macroCont - 0.5) * 1.92 + 0.5, 0.0, 1.0);
    let mesoC = clamp((mesoHills - 0.5) * 1.80 + 0.5, 0.0, 1.0);
    let ridgeGain = 0.55 + 0.65 * max(0.25, p.ridgeStrength);
    var baseElev: f32 = 0.5;

    if (p.tectonicMode == 0u) {
      plate = plateIn;
      midRelief = evalMidLevelElevation3D(d, cScale, p.planetSeed, plate, p.ridgeStrength, p.tectonicMode);
      let buoyancy = plate.x * 0.21;
      let ridgeLift = (ridges - 0.38) * 0.24 * ridgeGain;
      baseElev = macroC * 0.68 + mesoC * 0.20 + 0.06 + buoyancy + ridgeLift;
    } else if (p.tectonicMode == 3u) {
      // Tidal volcanic world with prominent calderas & lava plains
      let shield = ridgedFbm3D(d * cScale * 2.7, p.planetSeed + 773u, 4);
      midRelief = evalMidLevelElevation3D(d, cScale, p.planetSeed, plate, p.ridgeStrength, p.tectonicMode);
      baseElev = macroC * 0.50 + mesoC * 0.24 + 0.13 + ((ridges * 0.45 + shield * 0.55) - 0.32) * 0.42 * ridgeGain;
    } else {
      // Stagnant-lid terrestrial world
      midRelief = evalMidLevelElevation3D(d, cScale, p.planetSeed, plate, p.ridgeStrength, p.tectonicMode);
      baseElev = macroC * 0.66 + mesoC * 0.24 + 0.05 + (ridges - 0.34) * 0.26 * ridgeGain;
    }
    let aboveSea = baseElev - p.seaLevel;
    let negGate = select(1.0, max(quinticStep(0.02, 0.14, aboveSea), 1.0 - quinticStep(-0.06, 0.0, aboveSea)), p.seaLevel > 0.001);
    let midApplied = max(0.0, midRelief.x) + min(0.0, midRelief.x) * negGate;
    elevation = clamp(baseElev + midApplied, 0.0, 1.0);
  }

  // Seamless 3-tier planetary impact craters (giant basins, regional craters, highland pockmarks)
  if (p.tectonicMode != 4u && p.craterDensity > 0.01) {
    let landCraterFade = select(
      1.0,
      quinticStep(p.seaLevel - 0.04, p.seaLevel + 0.06, elevation),
      p.seaLevel > 0.001
    );
    let cd = clamp(p.craterDensity, 0.0, 1.0) * landCraterFade;
    if (cd > 0.01) {
      let cFreqs = array<f32, 3>(2.6, 6.2, 13.5);
      let cSeeds = array<u32, 3>(6007u, 6311u, 6709u);
      let cProbs = array<f32, 3>(0.14, 0.28, 0.42);
      let cDepths = array<f32, 3>(0.15, 0.095, 0.055);
      var cSum: f32 = 0.0;
      for (var ci: u32 = 0u; ci < 3u; ci = ci + 1u) {
        cSum = cSum + evalSphericalCraterLayer(
          d, cFreqs[ci], p.planetSeed + cSeeds[ci], cd * cProbs[ci], cDepths[ci], ci < 2u
        );
      }
      elevation = clamp(elevation + cSum * (0.55 + 0.45 * cd), 0.0, 1.0);
    }
  }

  // 2. Latitude derived from dir3D & spinAxis
  let sinLat = clamp(dot(d, axis), -1.0, 1.0);
  let latRad = asin(sinLat);
  let absLatRad = abs(latRad);
  let absLatDeg = absLatRad * 57.2957795;

  // Domain warp for realistic meandering weather & climate belts
  let warpLatDeg = (fbm3D(d * 2.1, p.planetSeed + 401u, 3) - 0.5) * 28.0;
  let effAbsLatDeg = clamp(absLatDeg + warpLatDeg, 0.0, 90.0);

  // 3. Temperature (K)
  let tiltDeg = clamp(p.obliquity * 57.2957795, 0.0, 90.0);
  let inv = smoothstep(42.0, 66.0, tiltDeg);
  let isTidallyLocked = p.rotationBands <= 0.25;
  let climateWave =
    ((fbm3D(d * 2.4, p.planetSeed + 313u, 3) - 0.5) * 8.0 +
     (fbm3D(d * 4.8, p.planetSeed + 353u, 2) - 0.5) * 3.0);

  var tClimate: f32 = p.eqTemp;
  var distFromSubstellar: f32 = 0.5;
  if (isTidallyLocked) {
    // Pick a deterministic substellar axis orthogonal to spinAxis
    var refAxis = vec3<f32>(1.0, 0.0, 0.0);
    if (abs(axis.x) > 0.9) {
      refAxis = vec3<f32>(0.0, 0.0, 1.0);
    }
    let subAxis = normalize(cross(refAxis, axis));
    let cosPsi = clamp(dot(d, subAxis), -1.0, 1.0);
    distFromSubstellar = acos(cosPsi) * 0.318309886;
    var lockedAnom: f32 = 0.0;
    if (distFromSubstellar <= 0.5) {
      let t = max(0.0, 1.0 - distFromSubstellar * 2.0);
      lockedAnom = 0.5 * sqrt(t) - 0.16 * (distFromSubstellar * 2.0);
    } else {
      let t = max(0.0, (distFromSubstellar - 0.5) * 2.0);
      lockedAnom = -0.16 - 0.66 * sqrt(t);
    }
    tClimate = p.eqTemp * (1.0 + lockedAnom * 0.65) + climateWave;
  } else {
    // Annual-mean insolation profile smoothly inverting above ~54° obliquity
    let blendedAbsLat = mix(absLatRad, effAbsLatDeg * 0.0174532925, 0.38);
    let stdInsol = mix(0.56, 1.24, cos(blendedAbsLat));
    let invInsol = mix(0.84, 1.18, sin(blendedAbsLat));
    let insol = mix(stdInsol, invInsol, inv);
    tClimate = p.eqTemp * (1.0 + (insol - 1.0) * 0.52) + climateWave;
  }

  let hasSurfaceSea = p.tectonicMode != 4u && p.seaLevel > 0.001;
  var landMask: f32 = 1.0;
  if (hasSurfaceSea) {
    landMask = smoothstep(p.seaLevel - 0.04, p.seaLevel + 0.04, elevation);
  }
  var altNorm: f32 = 0.0;
  if (p.tectonicMode != 4u) {
    altNorm = max(0.0, (elevation - p.seaLevel) / max(0.01, 1.0 - p.seaLevel)) * landMask;
  }
  let maxElevM = select(10500.0, p.maxElevationMeters, p.maxElevationMeters > 0.0);
  let altKm = evalMacroElevationMeters(altNorm, maxElevM, hasSurfaceSea) * 0.001;
  let temperature = applyClampedLapseRate(tClimate, altKm, p);

  // 4. Moisture [0..1] (smoothly blended across coastline to avoid 1-texel stair-stepping)
  var moisture: f32 = 1.0;
  if (p.tectonicMode != 4u) {
    let moistNoise =
      fbm3D(d * 2.0 + vec3<f32>(0.0, warpLatDeg * 0.012, 0.0), p.planetSeed + 509u, 4) * 0.74 +
      fbm3D(d * 4.3, p.planetSeed + 547u, 3) * 0.26;
    var circMoist: f32 = 0.0;
    if (isTidallyLocked) {
      let sConv = distFromSubstellar / 0.34;
      let nightDry = max(0.0, min(0.46, (distFromSubstellar - 0.48) * 0.92));
      circMoist = exp(-(sConv * sConv)) * 0.42 - nightDry;
    } else {
      circMoist = evalCirculationMoisture(effAbsLatDeg, p.rotationBands, tiltDeg, inv);
    }
    var coastalBoost: f32 = 0.0;
    if (p.seaLevel > 0.001) {
      coastalBoost = max(0.0, (0.22 - altNorm) * 0.82);
    }
    let continentalDry = max(0.0, (altNorm - 0.18) * 0.45);
    let rawMoist =
      (moistNoise - 0.5) * 1.38 + 0.52 + circMoist + coastalBoost - continentalDry +
      midRelief.z * 0.08 - midRelief.y * 0.05 + p.moistureBias;
    let landMoisture = clamp(rawMoist, 0.02, 0.98);
    moisture = mix(1.0, landMoisture, landMask);
  }

  // 5. Meteorological Cloud Density [0..1] (disabled for gas/ice/supercritical envelopes)
  var cloudDensity: f32 = 0.0;
  if (p.tectonicMode != 4u) {
    cloudDensity = evalMeteorologicalCloudDensity(
      d,
      axis,
      sinLat,
      effAbsLatDeg,
      tiltDeg,
      inv,
      hasSurfaceSea,
      landMask,
      moisture,
      p
    );
  }

  return PlanetSampleDetail(vec4<f32>(elevation, temperature, moisture, cloudDensity), plate, midRelief);
}

fn rotateAroundAxis3D(v: vec3<f32>, k: vec3<f32>, angle: f32) -> vec3<f32> {
  let c = cos(angle);
  let s = sin(angle);
  return v * c + cross(k, v) * s + k * (dot(k, v) * (1.0 - c));
}

// Seamless 3D baroclinic cyclone vortex warp for mid-latitude comma storms.
fn evalBaroclinicVortexWarp3D(d: vec3<f32>, axis: vec3<f32>, freq: f32, seed: u32) -> vec3<f32> {
  let p = d * freq;
  let ip = vec3<i32>(floor(p));
  var bestDistSq: f32 = 1e9;
  var bestCenter = d;
  var bestSeed: f32 = 0.0;
  for (var dz: i32 = -1; dz <= 1; dz = dz + 1) {
    for (var dy: i32 = -1; dy <= 1; dy = dy + 1) {
      for (var dx: i32 = -1; dx <= 1; dx = dx + 1) {
        let ic = ip + vec3<i32>(dx, dy, dz);
        let jitter = vec3<f32>(0.14) + hash3vec(ic.x, ic.y, ic.z, seed) * 0.72;
        let center = vec3<f32>(f32(ic.x), f32(ic.y), f32(ic.z)) + jitter;
        let diff = center - p;
        let dSq = dot(diff, diff);
        if (dSq < bestDistSq) {
          bestDistSq = dSq;
          bestCenter = center;
          bestSeed = hash3f(ic.x, ic.y, ic.z, seed + 53u);
        }
      }
    }
  }
  let cLen = length(bestCenter);
  if (cLen < 0.001) {
    return d;
  }
  let cellDir = bestCenter / cLen;
  let cellAbsLat = abs(dot(cellDir, axis));
  // Baroclinic instability peaks in mid-latitudes (~30°–72°), quiet in subtropics.
  let midLatGate = smoothstep(0.42, 0.62, cellAbsLat) * (1.0 - smoothstep(0.86, 0.97, cellAbsLat));
  let activeStorm = smoothstep(0.32, 0.58, bestSeed);
  let strength = 2.65 * midLatGate * activeStorm;
  if (strength < 0.02) {
    return d;
  }
  let angDist = acos(clamp(dot(d, cellDir), -1.0, 1.0)) * freq;
  let spin = select(-1.0, 1.0, dot(cellDir, axis) >= 0.0);
  let falloff = smoothstep(0.45, 0.0, angDist);
  let twist = spin * strength * falloff * falloff;
  return normalize(rotateAroundAxis3D(d, cellDir, twist));
}

fn evalMeteorologicalCloudDensity(
  d: vec3<f32>,
  axis: vec3<f32>,
  sinLat: f32,
  effAbsLatDeg: f32,
  tiltDeg: f32,
  inv: f32,
  hasSurfaceSea: bool,
  landMask: f32,
  moisture: f32,
  p: PlanetParams
) -> f32 {
  let isDenseShroud = p.rotationBands < -0.5 || p.rotationBands >= 7.0;
  let isTidallyLocked = p.rotationBands <= 0.25;

  var refAxis = vec3<f32>(1.0, 0.0, 0.0);
  if (abs(axis.x) > 0.9) {
    refAxis = vec3<f32>(0.0, 0.0, 1.0);
  }
  let subAxis = normalize(cross(refAxis, axis));
  let eastAxis = normalize(cross(axis, subAxis));

  // Regime 1: Dense super-rotating sulfuric/tholin global shroud (Venusian, Titan)
  if (isDenseShroud) {
    let fineWarp = (fbm3D(d * 2.2, p.planetSeed + 881u, 2) - 0.5) * 0.72;
    let chevAng = -2.65 * (sinLat * sinLat) + 0.48 * sin(sinLat * 4.5) + fineWarp;
    let dChev = rotateAroundAxis3D(d, axis, chevAng);
    let bandPos = dChev * 2.4 + axis * (sinLat * 4.2);
    let bMacro = fbm3D(bandPos, p.planetSeed + 991u, 4);
    let bStreak = ridgedFbm3D(
      dChev * 2.8 + axis * (sinLat * 4.2) + vec3<f32>(bMacro * 1.1, 0.0, -bMacro * 0.8),
      p.planetSeed + 1091u,
      3
    );
    let polarSwirl = rotateAroundAxis3D(d, axis, (1.0 - abs(sinLat)) * 5.0);
    let polarCollar = smoothstep(0.66, 0.90, abs(sinLat));
    let polarBand = fbm3D(polarSwirl * 4.6, p.planetSeed + 1187u, 3);
    let zonalMod = 0.5 + 0.5 * sin(sinLat * 11.5 + (bMacro - 0.5) * 2.4);
    var deck = mix(bMacro * 0.62 + bStreak * 0.38, polarBand * 0.70 + 0.30, polarCollar * 0.65);
    deck = mix(deck, zonalMod * 0.78 + 0.22, 0.24);
    if (isTidallyLocked) {
      let psi = acos(clamp(dot(d, subAxis), -1.0, 1.0));
      let sUp = psi / 0.58;
      deck = deck + exp(-(sUp * sUp)) * 0.14;
    }
    return clamp(0.74 + clamp(deck, 0.0, 1.0) * 0.26, 0.74, 1.0);
  }

  var evapBoost: f32 = 0.88;
  if (hasSurfaceSea) {
    evapBoost = mix(1.16, 0.74 + 0.38 * moisture, landMask);
  }

  // Regime 2: Tidally locked substellar super-cyclone (eye + eyewall + spiral feeder arms)
  if (isTidallyLocked) {
    let cosPsi = clamp(dot(d, subAxis), -1.0, 1.0);
    let psi = acos(cosPsi);
    let rNorm = psi / 1.18;
    let spiralAngle = 4.6 * exp(-rNorm * 1.35) + 1.35 * (1.0 - smoothstep(0.0, 1.45, rNorm));
    let dTwist = rotateAroundAxis3D(d, subAxis, spiralAngle);
    let w1 = fbm3D(dTwist * 3.4, p.planetSeed + 887u, 3);
    let dCurl = normalize(
      dTwist + (axis * (w1 - 0.5) + eastAxis * (0.5 - w1)) * 0.24
    );

    let eyeDip = mix(0.38, 1.0, smoothstep(0.025, 0.115, psi));
    let eWall = (psi - 0.19) / 0.145;
    let eyewall = exp(-(eWall * eWall)) * 0.68;

    let perp = dCurl - subAxis * dot(dCurl, subAxis);
    let pLen = length(perp);
    let pUnit = select(axis, perp / max(pLen, 1e-4), pLen > 1e-4);
    let theta = atan2(dot(pUnit, axis), dot(pUnit, eastAxis));
    let armWave = 0.5 + 0.5 * sin(3.0 * theta + (w1 - 0.5) * 1.85);
    let armWave2 = 0.5 + 0.5 * sin(2.0 * theta - 0.9 + (w1 - 0.5) * 1.3);
    let armMask = smoothstep(0.035, 0.16, psi) * smoothstep(1.85, 0.45, psi);

    let cloudA = fbm3D(dCurl * 4.0, p.planetSeed + 991u, 4);
    let cloudB = ridgedFbm3D(dCurl * 8.2, p.planetSeed + 1097u, 3);
    let cloudC = ridgedFbm3D(dCurl * 16.5, p.planetSeed + 1151u, 2);
    let eyewallTurb = mix(0.55, 1.25, cloudA * 0.50 + cloudB * 0.30 + cloudC * 0.20);
    let eyewallMod = eyewall * eyewallTurb;
    let arms = (cloudA * 0.44 + cloudB * 0.34 + cloudC * 0.22) * mix(0.26, 1.20, armWave * 0.72 + armWave2 * 0.28) * armMask;

    let radialOut = smoothstep(0.55, 1.05, psi) * smoothstep(1.92, 1.22, psi) * (cloudA * 0.65 + cloudB * 0.22 + cloudC * 0.13) * 0.48;
    let dayGate = smoothstep(2.08, 1.30, psi);
    let rawStorm = (eyewallMod + arms * 0.95 + radialOut) * eyeDip * dayGate;
    let seaScale = select(0.76, mix(1.08, 0.78 + 0.30 * moisture, landMask), hasSurfaceSea);
    return clamp((rawStorm * seaScale - 0.14) / 0.78, 0.0, 1.0);
  }

  // Regime 4: Rapid rotator (strong zonal shear + jet-stream cloud streets + compact vortices)
  if (p.rotationBands >= 4.5) {
    let dVort = evalBaroclinicVortexWarp3D(d, axis, 4.6, p.planetSeed + 1291u);
    let dShear = rotateAroundAxis3D(dVort, axis, sinLat * 6.5);
    let swirl = fbm3D(dShear * 3.1, p.planetSeed + 887u, 3);
    let streakPos = dShear * 3.1 + axis * (sinLat * 3.8) + vec3<f32>(swirl - 0.5, 0.0, -(swirl - 0.5)) * 0.9;
    let cNoise = fbm3D(streakPos, p.planetSeed + 991u, 4);
    let jetWave = 0.5 + 0.5 * sin(sinLat * 18.0 + (swirl - 0.5) * 1.4);
    let env = evalCloudEnvelope(effAbsLatDeg, p.rotationBands, tiltDeg, inv) * mix(0.68, 1.22, jetWave);
    return smoothstep(0.24, 0.76, cNoise * env * evapBoost);
  }

  // Regime 5: Slow rotator (broad Hadley bands & polar cloud hoods)
  if (p.rotationBands <= 1.5) {
    let dShear = rotateAroundAxis3D(d, axis, sinLat * 1.65);
    let swirl = fbm3D(dShear * 2.4, p.planetSeed + 887u, 3);
    let swirlPos = dShear * 2.7 + vec3<f32>(swirl - 0.5, (swirl - 0.5) * 0.4, -(swirl - 0.5)) * 1.25;
    let cNoise = fbm3D(swirlPos, p.planetSeed + 991u, 4);
    let env = evalCloudEnvelope(effAbsLatDeg, p.rotationBands, tiltDeg, inv);
    return smoothstep(0.26, 0.78, cNoise * env * evapBoost);
  }

  // Regime 3: Baroclinic temperate rotator (ITCZ + Hadley dry belts + mid-latitude comma cyclones)
  let dVort = evalBaroclinicVortexWarp3D(d, axis, 3.2, p.planetSeed + 1231u);
  let swirl = fbm3D(dVort * 2.9, p.planetSeed + 887u, 3);
  let swirlPos = dVort * 3.25 + vec3<f32>(swirl - 0.5, (swirl - 0.5) * 0.45, -(swirl - 0.5)) * 1.15;
  let cloudNoise = fbm3D(swirlPos, p.planetSeed + 991u, 4);
  let cloudDetail = ridgedFbm3D(dVort * 7.0, p.planetSeed + 1103u, 2);
  let cloudEnv = evalCloudEnvelope(effAbsLatDeg, p.rotationBands, tiltDeg, inv);
  let rawCloud = (cloudNoise * 0.80 + cloudDetail * 0.20) * cloudEnv * evapBoost;
  return smoothstep(0.28, 0.78, rawCloud);
}

fn samplePlanetDetailed(dir: vec3<f32>, p: PlanetParams) -> PlanetSampleDetail {
  let d = normalize(dir);
  let cScale = max(p.continentScale, 0.25);
  var plate = vec3<f32>(0.0);
  if (p.tectonicMode == 0u) {
    plate = evalTectonicPlates3D(d, cScale, p.planetSeed);
  }
  return samplePlanetWithPlate(d, plate, p);
}

fn samplePlanet(dir: vec3<f32>, p: PlanetParams) -> vec4<f32> {
  return samplePlanetDetailed(dir, p).sample;
}

// Fast pure cloud-field query matching `samplePlanetWithPlate`'s cloud channel without
// running tectonic plate Voronoi or mid-level relief noise (used per-pixel in sky raymarch).
fn samplePlanetCloudField(dir: vec3<f32>, p: PlanetParams) -> f32 {
  if (p.tectonicMode == 4u) {
    return 0.0;
  }
  let d = normalize(dir);
  let rawAxisLen = length(p.spinAxis);
  let axis = select(vec3<f32>(0.0, 1.0, 0.0), p.spinAxis / rawAxisLen, rawAxisLen > 0.001);
  let sinLat = clamp(dot(d, axis), -1.0, 1.0);
  let absLatRad = abs(asin(sinLat));
  let absLatDeg = absLatRad * 57.2957795;

  let warpLatDeg = (fbm3D(d * 2.1, p.planetSeed + 401u, 3) - 0.5) * 28.0;
  let effAbsLatDeg = clamp(absLatDeg + warpLatDeg, 0.0, 90.0);

  let tiltDeg = clamp(p.obliquity * 57.2957795, 0.0, 90.0);
  let inv = smoothstep(42.0, 66.0, tiltDeg);
  let isTidallyLocked = p.rotationBands <= 0.25;
  let hasSurfaceSea = p.tectonicMode != 4u && p.seaLevel > 0.001;

  var approxMoist: f32 = 0.6;
  if (hasSurfaceSea && !isTidallyLocked) {
    let circM = evalCirculationMoisture(effAbsLatDeg, p.rotationBands, tiltDeg, inv);
    approxMoist = clamp(0.62 + circM * 0.55 + p.moistureBias * 0.75, 0.05, 0.98);
  }
  return evalMeteorologicalCloudDensity(
    d,
    axis,
    sinLat,
    effAbsLatDeg,
    tiltDeg,
    inv,
    hasSurfaceSea,
    0.5,
    approxMoist,
    p
  );
}
