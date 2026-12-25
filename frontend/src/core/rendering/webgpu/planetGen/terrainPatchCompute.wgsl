// Zook Astro — Stage 5 High-Resolution Terrain & Landform Compute Bake Pass (WGSL)
//
// Concatenated after `samplePlanet.wgsl` at compile time. Evaluates `samplePlanet`
// ONCE per vertex only when `anchorDir` or planet parameters change, applies a
// C¹-smooth hypsometric coastal shelf, layers Nyquist-safe metric octaves, and
// synthesizes all 5 procedural landform families directly on the GPU:
//   1. Alpine mountains, badland terraces & wind-swept dunes
//   2. Tectonic fissures, rift canyons & cryotectonic ice lineae
//   3. Volcanic cones, shield volcanoes & active calderas w/ radial lava channels
//   4. Pressure-scaled impact craters w/ raised rims, bowls & central peaks
//   5. Organic archipelago islands, volcanic atolls & coastal sea stacks
//
// Exports `bakedSamples`, `bakedLandforms`, and the `11×11` `centerHeights` window.

struct TerrainBakeUniforms {
  // 0..63 (exact 64-byte PlanetParams)
  planet: PlanetParams,
  // 64..79 (.xyz = up/anchorDir, .w = planetRadiusM)
  anchorDir: vec4<f32>,
  // 80..95 (.xyz = east, .w = gridStride = 321.0)
  east: vec4<f32>,
  // 96..111 (.xyz = north, .w = freezingK)
  north: vec4<f32>,
  // 112..127 (hasLiquid, isNoSurface, pressureBar, isMolten)
  flags: vec4<f32>,
  // 128..143 (.xyz = f64 (anchorDir * R) mod 16384.0, .w = 16384.0)
  anchorMetricMod: vec4<f32>,
};

@group(0) @binding(0) var<uniform> bake: TerrainBakeUniforms;
@group(0) @binding(1) var<storage, read> patchXZ: array<vec2<f32>>;
@group(0) @binding(2) var<storage, read_write> bakedSamples: array<vec4<f32>>;
@group(0) @binding(3) var<storage, read_write> centerHeights: array<f32>;
@group(0) @binding(4) var<storage, read_write> bakedLandforms: array<vec4<f32>>;

// Power-of-two periodic 3D value noise wrapping seamlessly across `16384 m`.
fn noise3DPeriodicBake(p: vec3<f32>, mask: i32, seed: u32) -> f32 {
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

fn fbm3DPeriodicBake(p_in: vec3<f32>, baseMask: i32, seed: u32, octaves: i32) -> f32 {
  var value: f32 = 0.0;
  var amp: f32 = 0.5;
  var freq: f32 = 1.0;
  var mask: i32 = baseMask;
  var norm: f32 = 0.0;
  for (var i: i32 = 0; i < octaves; i = i + 1) {
    value = value + amp * noise3DPeriodicBake(p_in * freq, mask, seed + u32(i) * 7919u);
    norm = norm + amp;
    freq = freq * 2.0;
    mask = (mask << 1) | 1;
    amp = amp * 0.5;
  }
  return value / max(norm, 1e-5);
}

fn ridgedFbm3DPeriodicBake(p_in: vec3<f32>, baseMask: i32, seed: u32, octaves: i32) -> f32 {
  var value: f32 = 0.0;
  var amp: f32 = 0.55;
  var freq: f32 = 1.0;
  var mask: i32 = baseMask;
  var norm: f32 = 0.0;
  for (var i: i32 = 0; i < octaves; i = i + 1) {
    let n = noise3DPeriodicBake(p_in * freq, mask, seed + u32(i) * 6151u);
    let r = 1.0 - abs(n * 2.0 - 1.0);
    value = value + amp * (r * r);
    norm = norm + amp;
    freq = freq * 2.0;
    mask = (mask << 1) | 1;
    amp = amp * 0.5;
  }
  return value / max(norm, 1e-5);
}

// Compact periodic 3D Voronoi cell query (3×3×3 wrapped by `& mask`).
// Returns vec4<f32>(minDist, cellHashA, cellHashB, atan2(delta.z, delta.x)).
fn evalPeriodicVoronoi3D(p: vec3<f32>, mask: i32, seed: u32) -> vec4<f32> {
  let base = floor(p);
  let bx = i32(base.x);
  let by = i32(base.y);
  let bz = i32(base.z);

  var minDist: f32 = 10.0;
  var secondDist: f32 = 10.0;
  var bestA: f32 = 0.0;
  var bestB: f32 = 0.0;
  var bestAng: f32 = 0.0;

  for (var dz: i32 = -1; dz <= 1; dz = dz + 1) {
    for (var dy: i32 = -1; dy <= 1; dy = dy + 1) {
      for (var dx: i32 = -1; dx <= 1; dx = dx + 1) {
        let ix = bx + dx;
        let iy = by + dy;
        let iz = bz + dz;
        let wx = ix & mask;
        let wy = iy & mask;
        let wz = iz & mask;
        let jitter = hash3vec(wx, wy, wz, seed) * 0.60 + vec3<f32>(0.20);
        let site = vec3<f32>(f32(ix), f32(iy), f32(iz)) + jitter;
        let delta = p - site;
        let dist = length(delta);
        if (dist < minDist) {
          secondDist = minDist;
          minDist = dist;
          bestA = hash3f(wx, wy, wz, seed + 409u);
          bestB = hash3f(wx, wy, wz, seed + 827u);
          bestAng = atan2(delta.z, delta.x);
        } else if (dist < secondDist) {
          secondDist = dist;
        }
      }
    }
  }
  // Pack cell-border fade smoothly into `bestAng`? No — return borderDist via helper!
  return vec4<f32>(minDist, bestA, bestB, clamp(secondDist - minDist, 0.0, 1.0));
}

// C² quintic Hermite interpolation (zero slope and curvature at both endpoints).
// Always pass lo < hi; use `1.0 - smootherstep(lo, hi, x)` for descending ramps.
fn smootherstep(lo: f32, hi: f32, x: f32) -> f32 {
  let t = clamp((x - lo) / max(1e-5, hi - lo), 0.0, 1.0);
  return t * t * t * (t * (t * 6.0 - 15.0) + 10.0);
}

// C² polynomial smooth maximum (eliminates hard C⁰ ring creases).
fn smax(a: f32, b: f32, k: f32) -> f32 {
  let h = max(k - abs(a - b), 0.0) / max(1e-5, k);
  return max(a, b) + h * h * h * k * (1.0 / 6.0);
}

// Overlap-safe 3x3x3 periodic crater tier (zero Voronoi border clipping, craters nest cleanly).
// Returns vec2<f32>(deltaHeightM, ejectaSignal).
fn evalPeriodicCraters3D(
  p: vec3<f32>,
  mask: i32,
  seed: u32,
  spawnProb: f32,
  depthMin: f32,
  depthMax: f32,
  allowPeak: bool
) -> vec2<f32> {
  let base = floor(p);
  let bx = i32(base.x);
  let by = i32(base.y);
  let bz = i32(base.z);

  var dh: f32 = 0.0;
  var ej: f32 = 0.0;
  for (var dz: i32 = -1; dz <= 1; dz = dz + 1) {
    for (var dy: i32 = -1; dy <= 1; dy = dy + 1) {
      for (var dx: i32 = -1; dx <= 1; dx = dx + 1) {
        let ix = bx + dx;
        let iy = by + dy;
        let iz = bz + dz;
        let wx = ix & mask;
        let wy = iy & mask;
        let wz = iz & mask;
        if (hash3f(wx, wy, wz, seed + 409u) > spawnProb) {
          continue;
        }
        let jitter = hash3vec(wx, wy, wz, seed) * 0.60 + vec3<f32>(0.20);
        let site = vec3<f32>(f32(ix), f32(iy), f32(iz)) + jitter;
        let sizeH = hash3f(wx, wy, wz, seed + 827u);
        let rad = 0.16 + 0.24 * sizeH;
        let dist = length(p - site);
        let uc = dist / rad;
        if (uc < 1.38) {
          let cDepth = mix(depthMin, depthMax, sizeH);
          let bowl = 1.0 - smootherstep(0.0, 0.84, uc);
          let rim = smootherstep(0.54, 0.88, uc) * (1.0 - smootherstep(0.88, 1.38, uc));
          let peak = select(0.0, (1.0 - smootherstep(0.0, 0.28, uc)) * cDepth * 0.34, allowPeak && sizeH > 0.48);
          dh = dh - bowl * cDepth + peak + rim * cDepth * 0.38;
          ej = ej + (rim * 0.85 - bowl * 0.55);
        }
      }
    }
  }
  return vec2<f32>(dh, ej);
}

@compute @workgroup_size(8, 8, 1)
fn cs_main(@builtin(global_invocation_id) gid: vec3<u32>) {
  let stride = u32(bake.east.w + 0.5);
  if (gid.x >= stride || gid.y >= stride) {
    return;
  }
  let idx = gid.y * stride + gid.x;
  let xz = patchXZ[idx];
  let R = max(bake.anchorDir.w, 1000.0);
  let invR = 1.0 / R;
  let metricR = min(R, 16000000.0);
  let seed = bake.planet.planetSeed;

  let dir3D = normalize(
    bake.anchorDir.xyz + (bake.east.xyz * xz.x + bake.north.xyz * xz.y) * invR
  );
  let metricP = bake.anchorMetricMod.xyz + bake.east.xyz * xz.x + bake.north.xyz * xz.y;
  let det = samplePlanetDetailed(dir3D, bake.planet);
  let s = det.sample;
  let plate = det.plate;
  let midRelief = det.midRelief;

  // Smooth overlapping radial Nyquist falloffs (>= 4 vertices per shortest wavelength)
  let r = length(xz);
  let wMicro = 1.0 - smoothstep(45.0, 420.0, r);
  let wCrag = 1.0 - smoothstep(220.0, 3800.0, r);
  let wHill = 1.0 - smoothstep(2500.0, 22000.0, r);
  let wMeso = 1.0 - smoothstep(18000.0, 95000.0, r);
  let wBroadHill = 1.0 - smootherstep(26000.0, 88000.0, r);
  let wRange = 1.0 - smootherstep(72000.0, 145000.0, r);

  // Macro/meso spherical octaves + f32-exact snap-invariant 2-octave local detail
  let mesoRidge = ridgedFbm3D(dir3D * (metricR / 3800.0), seed + 1409u, 3) - 0.42;
  let localHill = fbm3D(dir3D * (metricR / 720.0), seed + 1877u, 3) - 0.5;
  let cragRidge = ridgedFbm3DPeriodicBake(metricP * (1.0 / 128.0), 127, seed + 2503u, 2) - 0.40;
  let microBump = fbm3DPeriodicBake(metricP * (1.0 / 32.0), 511, seed + 3187u, 2) - 0.5;

  // Mid-level spherical geomorphology noise map (snap-invariant, coupled to plate boundaries)
  let midWarpClose = vec3<f32>(
    fbm3D(dir3D * (metricR / 22000.0), seed + 15803u, 2) - 0.5,
    fbm3D(dir3D * (metricR / 22000.0) + vec3<f32>(4.7, -8.3, 2.9), seed + 15859u, 2) - 0.5,
    fbm3D(dir3D * (metricR / 22000.0) + vec3<f32>(-6.1, 3.4, 7.2), seed + 15913u, 2) - 0.5
  ) * 0.18;
  let rangeSpine = ridgedFbm3D(dir3D * (metricR / 16000.0) + midWarpClose, seed + 16001u, 3);
  let valleyCloseRaw = abs(fbm3D(dir3D * (metricR / 13000.0) + midWarpClose * 1.15, seed + 16127u, 3) - 0.5) * 2.0;
  let valleyClose = 1.0 - smootherstep(0.0, 0.30, valleyCloseRaw);
  let rawBroadHill = fbm3D(dir3D * (metricR / 6200.0) + midWarpClose * 0.55, seed + 16301u, 3);
  let hillSwell = smootherstep(0.28, 0.84, rawBroadHill) - 0.14;
  let spurRidge = ridgedFbm3D(dir3D * (metricR / 4800.0), seed + 16451u, 3) - 0.42;

  let pressureBar = bake.flags.z;
  let isMolten = bake.flags.w;
  let isNoSurface = bake.flags.y > 0.5;
  let freezingK = bake.north.w;

  var elevRefined: f32 = s.r;
  var tempRefined: f32 = s.g;
  var moistRefined: f32 = s.b;
  var heightM: f32 = 0.0;
  var lavaGlow: f32 = 0.0;
  var fissureDepth: f32 = 0.0;
  var craterEjecta: f32 = 0.0;
  var mountainRidge: f32 = 0.0;

  if (isNoSurface) {
    heightM = (fbm3D(dir3D * 42.0, seed + 613u, 3) - 0.5) * 420.0 + localHill * 95.0 * wHill;
  } else {
    let seaLevel = bake.planet.seaLevel;
    let ridgeK = clamp(bake.planet.ridgeStrength, 0.25, 1.8);
    let hasSea = bake.flags.x > 0.5 && seaLevel > 0.001;
    let coastDetail =
      (mesoRidge * 0.0036 * wMeso + localHill * 0.0024 * wHill + cragRidge * 0.0008 * wCrag) *
      (0.75 + 0.35 * ridgeK);
    elevRefined = clamp(s.r + coastDetail, 0.0, 1.0);

    // Grid A (2048 m cells) & Grid B (512 m cells) — shared across islands, volcanoes & craters
    let vorA = evalPeriodicVoronoi3D(metricP * (1.0 / 2048.0), 7, seed + 9103u);
    let vorB = select(
      vec4<f32>(10.0, 0.0, 0.0, 0.0),
      evalPeriodicVoronoi3D(metricP * (1.0 / 512.0), 31, seed + 9419u),
      wCrag > 0.01
    );

    // 5. Archipelago Islands & Coastal Sea Stacks (sparse, shelf-bound, C²-smooth blending)
    var islandLiftM: f32 = 0.0;
    let archMask = smootherstep(0.62, 0.84, fbm3D(dir3D * (metricR / 36000.0), seed + 9719u, 2));
    let islandZone =
      smootherstep(seaLevel - 0.085, seaLevel - 0.015, elevRefined) *
      (1.0 - smootherstep(seaLevel - 0.005, seaLevel + 0.035, elevRefined));
    let stackZone =
      smootherstep(seaLevel - 0.04, seaLevel - 0.008, elevRefined) *
      (1.0 - smootherstep(seaLevel, seaLevel + 0.022, elevRefined));
    if (hasSea && archMask > 0.01 && (islandZone > 0.001 || stackZone > 0.001)) {
      if (islandZone > 0.001 && vorA.y < 0.10) {
        let iRad = 0.20 + vorA.z * 0.20;
        let iShape = 1.0 - smootherstep(0.0, iRad, vorA.x + localHill * 0.09);
        let iSmooth = iShape * iShape * islandZone * archMask * wHill;
        if (iSmooth > 0.001) {
          let iTarget = seaLevel + iSmooth * (0.018 + vorA.z * 0.022) - 0.004 * (1.0 - iSmooth);
          elevRefined = mix(elevRefined, smax(elevRefined, iTarget, 0.014), smootherstep(0.0, 0.18, iSmooth));
          islandLiftM = islandLiftM + iSmooth * (12.0 + vorA.z * 78.0);
        }
      }
      if (stackZone > 0.001 && wCrag > 0.01 && vorB.y < 0.045) {
        let sRad = 0.16 + vorB.z * 0.18;
        let sShape = 1.0 - smootherstep(0.0, sRad, vorB.x + microBump * 0.05);
        let sSmooth = sShape * sShape * stackZone * archMask * wCrag;
        if (sSmooth > 0.001) {
          let sTarget = seaLevel + sSmooth * 0.014 - 0.003 * (1.0 - sSmooth);
          elevRefined = mix(elevRefined, smax(elevRefined, sTarget, 0.009), smootherstep(0.0, 0.18, sSmooth));
          islandLiftM = islandLiftM + sSmooth * (6.0 + vorB.z * 22.0);
        }
      }
    }

    let altNorm = clamp((elevRefined - seaLevel) / max(0.01, 1.0 - seaLevel), 0.0, 1.0);

    // C²-smooth 4-zone hypsometric coastal shelf on liquid worlds; continuous power curve on dry worlds
    let zLow = smootherstep(0.0, 0.24, altNorm);
    let zMid = smootherstep(0.18, 0.62, altNorm);
    let zHigh = smootherstep(0.52, 1.00, altNorm);
    let macroShelf =
      (altNorm * 0.12 * zLow +
        pow(altNorm, 1.65) * 0.43 * (0.25 + 0.75 * zMid) +
        pow(altNorm, 2.15) * 0.45 * (0.30 + 0.70 * zHigh)) * 12000.0;
    let macroDry = pow(altNorm, 1.2) * 12000.0;
    let macroH = select(macroDry, macroShelf, hasSea);

    let coastalRamp = select(1.0, smootherstep(0.0, 0.18, altNorm), hasSea);
    let reliefGain = (coastalRamp * coastalRamp) * (0.22 + 0.58 * midRelief.w + 0.65 * altNorm) * (0.55 + 0.55 * ridgeK);
    let detailMeters =
      (mesoRidge * 145.0 * wMeso +
        localHill * 48.0 * wHill +
        cragRidge * 11.0 * wCrag +
        microBump * 1.0 * wMicro) *
      reliefGain;

    var landH = macroH + detailMeters + islandLiftM;

    // 1. Mid-Level Hills, Plate-Boundary Cordillera Ranges, Valleys & Surface Landforms
    let hillMidM = hillSwell * (55.0 + 175.0 * midRelief.w) * wBroadHill * coastalRamp * (0.50 + 0.50 * ridgeK);
    let rangeAmp = clamp(midRelief.y * 1.15 + smootherstep(0.18, 0.72, altNorm) * 0.42, 0.0, 1.35) * ridgeK * coastalRamp;
    let rangeMidM = (pow(max(0.0, rangeSpine), 1.45) * 760.0 * wRange + max(0.0, spurRidge + 0.14) * 240.0 * wBroadHill) * rangeAmp;
    let valleyUpland = select(1.0, smootherstep(0.10, 0.36, altNorm), hasSea);
    let valleyMidM = (valleyClose * valleyClose * wRange * valleyUpland) * (45.0 + 210.0 * midRelief.y + 115.0 * midRelief.z) * coastalRamp * (0.55 + 0.40 * ridgeK);
    let midReliefMeters = hillMidM + rangeMidM - valleyMidM;
    landH = landH + midReliefMeters;

    let mtnGate = smootherstep(0.14, 0.68, altNorm) * ridgeK * coastalRamp;
    let mtnMeso = pow(clamp(mesoRidge + 0.42, 0.0, 1.0), 1.65) * 340.0 * wMeso;
    let mtnCrag = pow(clamp(cragRidge + 0.40, 0.0, 1.0), 1.5) * 45.0 * wCrag;
    landH = landH + (mtnMeso + mtnCrag) * mtnGate;
    mountainRidge = clamp(
      max(((mtnMeso / 360.0) + (mtnCrag / 45.0)) * mtnGate, rangeAmp * (0.45 * rangeSpine + 0.35 * max(0.0, spurRidge + 0.14))),
      0.0,
      1.0
    );

    let mesaGate =
      smootherstep(0.12, 0.30, altNorm) *
      (1.0 - smootherstep(0.44, 0.68, altNorm)) *
      (1.0 - smootherstep(0.18, 0.44, s.b)) *
      coastalRamp;
    landH = landH + sin(macroH * 0.018 + localHill * 3.2) * 12.0 * wHill * mesaGate;

    let duneGate =
      smootherstep(0.015, 0.09, pressureBar) *
      (1.0 - smootherstep(0.15, 0.38, s.b)) *
      (1.0 - smootherstep(0.18, 0.46, altNorm)) *
      coastalRamp;
    let duneWave = pow(sin(metricP.x * 0.026 + metricP.z * 0.011 + localHill * 4.5) * 0.5 + 0.5, 1.6) - 0.5;
    landH = landH + duneWave * 14.0 * wCrag * duneGate;

    // 2. Broad Sloped Rift Valleys, Tectonic Grabens & Cryotectonic Ice Lineae (no vertical cliff slots)
    let cryoW = 1.0 - smootherstep(245.0, 268.0, s.g);
    let isVolcOrMolten = select(0.0, 1.0, isMolten > 0.5 || bake.planet.tectonicMode == 3u);
    let tectW = select(
      0.0,
      1.0,
      bake.planet.tectonicMode == 0u ||
        bake.planet.tectonicMode == 2u ||
        isVolcOrMolten > 0.5
    );
    let fActiveW = max(tectW, cryoW);
    let fLandFade = select(1.0, smootherstep(seaLevel + 0.02, seaLevel + 0.10, elevRefined), hasSea);
    if (fActiveW * fLandFade > 0.002) {
      let riftZone = select(
        smootherstep(0.48, 0.76, fbm3D(dir3D * (metricR / 24000.0), seed + 8233u, 3)),
        smootherstep(0.18, 0.68, plate.z),
        bake.planet.tectonicMode == 0u
      );
      let zoneW = max(riftZone, max(cryoW, isVolcOrMolten));
      if (zoneW > 0.002) {
        let fWarp = (fbm3D(dir3D * (metricR / 5500.0), seed + 8011u, 3) - 0.5) * 0.38;
        let fDist = abs(
          fbm3D(dir3D * (metricR / 3000.0) + vec3<f32>(fWarp, -fWarp * 0.7, fWarp * 0.5), seed + 8111u, 3) - 0.5
        );
        let fOuter = 1.0 - smootherstep(0.0, 0.072, fDist);
        let shoulder = smootherstep(0.032, 0.068, fDist) * (1.0 - smootherstep(0.068, 0.125, fDist));
        let envW = wHill * coastalRamp * fActiveW * fLandFade * zoneW;
        let fCarve = fOuter * fOuter * envW;
        let carveDepth = mix(110.0, 185.0, max(cryoW, isVolcOrMolten));
        landH = landH - fCarve * carveDepth + shoulder * 26.0 * envW;
        fissureDepth = clamp(fCarve, 0.0, 1.0);
        if (isVolcOrMolten > 0.5) {
          lavaGlow = max(lavaGlow, smootherstep(0.55, 0.95, fCarve));
        }
      }
    }

    // 3. Volcanic Cones, Shield Volcanoes & Active Calderas (Grid A, border-safe & depth-faded)
    var volcProb: f32 = 0.05;
    if (isMolten > 0.5 || bake.planet.tectonicMode == 3u) {
      volcProb = 0.42;
    } else if (bake.planet.tectonicMode == 0u && ridgeK > 0.35) {
      volcProb = mix(0.018, 0.095, smootherstep(0.22, 0.72, max(plate.y, plate.z)));
    }
    let edgeFadeA = smootherstep(0.0, 0.11, vorA.w);
    let edgeFadeB = smootherstep(0.0, 0.11, vorB.w);
    let isVolcCell = vorA.y < volcProb;
    let volcDepthFade = select(1.0, smootherstep(seaLevel - 0.06, seaLevel - 0.01, elevRefined), hasSea);
    if (isVolcCell && volcDepthFade > 0.002 && wHill > 0.01) {
      let vRad = 0.24 + vorA.z * 0.12;
      let uv = vorA.x / vRad;
      if (uv < 1.15) {
        let vH = (260.0 + vorA.z * 360.0) * wHill * edgeFadeA * volcDepthFade;
        // True concave stratovolcano profile (sweeping gentle flanks rising to a smooth caldera rim)
        let cone = pow(max(0.0, 1.0 - uv / 1.15), 2.15) * vH;
        let calderaDip = (1.0 - smootherstep(0.0, 0.24, uv)) * vH * 0.38;
        landH = landH + cone - calderaDip;
        if (hasSea && cone > 10.0) {
          let emergeW = smootherstep(10.0, 420.0, cone);
          let blendW = smootherstep(10.0, 85.0, cone);
          elevRefined = mix(elevRefined, smax(elevRefined, seaLevel + emergeW * 0.085, 0.014), blendW);
        }
        mountainRidge = max(mountainRidge, (1.0 - smootherstep(0.15, 0.85, uv)) * edgeFadeA * volcDepthFade * 0.82);

        // Only emit glowing lava on genuinely molten/volcanic worlds (never dormant/airless)
        let isActiveVolc = isMolten > 0.5 || bake.planet.tectonicMode == 3u;
        if (isActiveVolc) {
          let pool = (1.0 - smootherstep(0.06, 0.16, uv)) * edgeFadeA;
          let flowPhase = metricP.x * 0.012 + metricP.z * 0.015 + localHill * 4.2;
          let flowChan = smootherstep(0.68, 0.88, sin(flowPhase));
          let flankMask = smootherstep(0.14, 0.24, uv) * (1.0 - smootherstep(0.75, 1.05, uv)) * edgeFadeA;
          lavaGlow = max(lavaGlow, max(pool, flowChan * flankMask * 0.78));
        }
      }
    }

    // 4. Multi-Scale Overlap-Safe Impact Craters (4 Nyquist-safe periodic tiers: 2048/512/128/32 m)
    let craterCoastalFade = select(1.0, smootherstep(seaLevel, seaLevel + 0.045, elevRefined), hasSea);
    let craterProm =
      max(bake.planet.craterDensity, mix(0.92, 0.10, smootherstep(0.01, 0.55, pressureBar))) *
      craterCoastalFade *
      (1.0 - isMolten);
    if (craterProm > 0.01) {
      let wCraterA = 1.0 - smootherstep(4500.0, 28000.0, r);
      let wCraterB = 1.0 - smootherstep(900.0, 7000.0, r);
      let wCraterC = 1.0 - smootherstep(240.0, 2000.0, r);
      if (wCraterA > 0.01) {
        let cA = evalPeriodicCraters3D(
          metricP * (1.0 / 2048.0), 7, seed + 10111u, craterProm * 0.52, 150.0, 380.0, true
        );
        landH = landH + cA.x * wCraterA * craterCoastalFade;
        craterEjecta = clamp(craterEjecta + cA.y * wCraterA * craterCoastalFade, -1.0, 1.0);
      }
      if (wCraterB > 0.01) {
        let cB = evalPeriodicCraters3D(
          metricP * (1.0 / 512.0), 31, seed + 10427u, craterProm * 0.55, 34.0, 92.0, true
        );
        landH = landH + cB.x * wCraterB * craterCoastalFade;
        craterEjecta = clamp(craterEjecta + cB.y * wCraterB * craterCoastalFade * 0.90, -1.0, 1.0);
      }
      if (wCraterC > 0.01) {
        let cC = evalPeriodicCraters3D(
          metricP * (1.0 / 128.0), 127, seed + 10753u, craterProm * 0.58, 5.5, 17.0, false
        );
        landH = landH + cC.x * wCraterC * craterCoastalFade;
        craterEjecta = clamp(craterEjecta + cC.y * wCraterC * craterCoastalFade * 0.80, -1.0, 1.0);
      }
      if (wMicro > 0.01 && craterProm > 0.18) {
        let cD = evalPeriodicCraters3D(
          metricP * (1.0 / 32.0), 511, seed + 11119u, craterProm * 0.50, 1.1, 3.2, false
        );
        landH = landH + cD.x * wMicro * craterCoastalFade;
        craterEjecta = clamp(craterEjecta + cD.y * wMicro * craterCoastalFade * 0.65, -1.0, 1.0);
      }
    }

    // Guarantee C²-smooth shoreline entry into 0 m water, above-sea-level land safety, seabed & polar ice cliffs
    let shoreEntry = select(1.0, smootherstep(seaLevel, seaLevel + 0.016, elevRefined), hasSea);
    let finalIsSea = hasSea && elevRefined <= seaLevel;
    let depthNorm = clamp((seaLevel - elevRefined) / max(0.01, seaLevel), 0.0, 1.0);
    let bLow = smootherstep(0.0, 0.20, depthNorm);
    let bedMacro = -(depthNorm * 0.14 * bLow + pow(depthNorm, 1.45) * 0.86) * 10500.0;
    let bedDetail = detailMeters * 0.35 * smootherstep(0.0, 0.12, depthNorm);
    let bedH = min(-0.05, bedMacro + bedDetail + islandLiftM * 0.45);

    // Continuous polar ice shelf & ocean-facing calving cliff (strictly at the open-ocean edge;
    // frozen polar continents rise smoothly above the shelf with zero backwards inland cliff)
    var shelfWallH: f32 = -1000.0;
    var hasActiveShelf: bool = false;
    if (hasSea && isMolten < 0.5 && freezingK > 1.0) {
      let frontJitter =
        (fbm3D(dir3D * (metricR / 11000.0), seed + 18119u, 3) - 0.5) * 3.0 +
        (fbm3D(dir3D * (metricR / 2400.0), seed + 18307u, 2) - 0.5) * 1.0 * wMeso +
        (fbm3D(dir3D * (metricR / 600.0), seed + 18401u, 2) - 0.5) * 0.22 * wHill;
      let effIceTemp = s.g + frontJitter;
      let iceMarginK = (freezingK - 1.2) - effIceTemp;
      let cliffSpanK = mix(0.036, 0.24, smoothstep(600.0, 14000.0, r));
      let cliffT = smootherstep(-0.008, cliffSpanK, iceMarginK);
      if (cliffT > 0.001) {
        hasActiveShelf = true;
        let shelfUndul =
          fbm3D(dir3D * (metricR / 4200.0), seed + 18521u, 3) * 12.0 +
          max(0.0, localHill) * 4.5 * wHill;
        let shelfTopH = 26.0 + shelfUndul;
        shelfWallH = mix(-20.0, shelfTopH, cliffT);
      }
    }

    let safeLandH = select(landH, smax(landH, 1.5, 18.0), hasSea);
    let groundedIceBase = select(0.0, max(0.0, shelfWallH), hasActiveShelf);
    let landFinalH = groundedIceBase + safeLandH * shoreEntry;
    let seaFinalH = select(bedH, max(bedH, shelfWallH), hasActiveShelf);
    heightM = select(landFinalH, seaFinalH, finalIsSea);

    let dElev = elevRefined - s.r;
    tempRefined = max(
      15.0,
      s.g - dElev * bake.planet.lapseRate * 1.4 - ((detailMeters + midReliefMeters) / 1000.0) * 5.8 + localHill * 2.4 * wHill
    );
    let moistLocal =
      ((fbm3D(dir3D * (metricR / 1400.0), seed + 4099u, 3) - 0.5) * 0.18 * wHill) +
      (valleyClose * valleyClose * wRange * (0.06 + 0.10 * midRelief.z)) -
      (rangeAmp * 0.05 * rangeSpine) -
      mesoRidge * 0.10 * wMeso -
      cragRidge * 0.06 * wCrag;
    let landBlend = select(1.0, smootherstep(seaLevel, seaLevel + 0.045, elevRefined), hasSea);
    moistRefined = select(clamp(s.b + moistLocal * landBlend, 0.02, 0.98), 1.0, finalIsSea);
  }

  let curDrop = (xz.x * xz.x + xz.y * xz.y) * (0.5 * invR);
  let finalH = heightM - curDrop;
  bakedSamples[idx] = vec4<f32>(elevRefined, tempRefined, moistRefined, finalH);
  bakedLandforms[idx] = vec4<f32>(
    clamp(lavaGlow, 0.0, 1.0),
    clamp(fissureDepth, 0.0, 1.0),
    clamp(craterEjecta, -1.0, 1.0),
    clamp(mountainRidge, 0.0, 1.0)
  );

  let centerIdx = stride / 2u;
  if (
    gid.x + 5u >= centerIdx &&
    gid.x <= centerIdx + 5u &&
    gid.y + 5u >= centerIdx &&
    gid.y <= centerIdx + 5u
  ) {
    let cx = gid.x + 5u - centerIdx;
    let cz = gid.y + 5u - centerIdx;
    centerHeights[cz * 11u + cx] = finalH;
  }
}
