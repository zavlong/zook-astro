// Zook Astro — Stage 5 Pure 3D Volumetric Cloud Density & Shadow Field (WGSL)
//
// Strictly pure module (NO `@group` or `@binding` declarations).
// Concatenated after `samplePlanet.wgsl` and `planetCellNoise.wgsl`.
//
// Shared across `terrainVolumetricClouds.wgsl`, `terrainSdfRaymarch.wgsl`, and `terrainWater.wgsl`
// so overhead 3D volumetric clouds and cast ground/ocean shadows stay 100% planet-anchored
// and synchronized in space and wind-advected time.

// Computes spherical atmospheric cloud-shell altitude bounds in meters above datum `R`:
//   returns vec4<f32>(cloudBaseM, cloudTopM, cirrusAltM, densityScale).
// Airless worlds (`pressureBar < 0.02 && isNoSurface < 0.5`) return `vec4<f32>(0.0)`.
fn computeCloudShellBoundsM(
  planet: PlanetParams,
  pressureBar: f32,
  isNoSurface: f32
) -> vec4<f32> {
  if (pressureBar < 0.02 && isNoSurface < 0.5) {
    return vec4<f32>(0.0);
  }
  if (isNoSurface > 0.5) {
    return vec4<f32>(1200.0, 5400.0, 8800.0, 1.25);
  }
  if (planet.rotationBands < -0.5 || planet.rotationBands >= 7.0 || pressureBar > 12.0) {
    return vec4<f32>(1400.0, 6800.0, 11200.0, 1.65);
  }
  if (pressureBar > 3.0) {
    return vec4<f32>(900.0, 3600.0, 7400.0, 1.25);
  }

  // Earth-like / thin-to-moderate atmosphere: scale height inversely with surface gravity,
  // clamped cleanly inside [1200..6500] m for the main cumulus deck.
  let gClamped = clamp(planet.gravity, 0.35, 2.8);
  let invG = clamp(1.0 / gClamped, 0.55, 1.45);
  let cloudBaseM = clamp(1800.0 * invG, 1200.0, 3200.0);
  let cloudTopM = clamp(4800.0 * invG, 2600.0, 6500.0);
  let cirrusAltM = clamp(9200.0 * invG, 5800.0, 13500.0);
  let densityScale = mix(0.55, 1.05, smootherstep(0.02, 0.85, pressureBar));
  return vec4<f32>(cloudBaseM, cloudTopM, cirrusAltM, densityScale);
}

// Samples the macro planetary meteorological cloud field once (surface or no-surface).
// Callers in march/light-march loops should sample once and pass `baseField` to
// `evalVolumetricCloudDensityFromBase` so `samplePlanetCloudField` is never re-inlined.
fn sampleVolumetricCloudMacroField(
  dir3D: vec3<f32>,
  timeSec: f32,
  planet: PlanetParams,
  isNoSurface: f32
) -> f32 {
  let rawAxisLen = length(planet.spinAxis);
  let axis = select(vec3<f32>(0.0, 1.0, 0.0), planet.spinAxis / rawAxisLen, rawAxisLen > 0.001);
  let dirAdv = rotateAroundAxis3D(dir3D, axis, timeSec * 0.00002);
  if (isNoSurface > 0.5) {
    let sinLat = dot(dirAdv, axis);
    let bandNoise = fbm3D(vec3<f32>(dirAdv.x * 1.8, sinLat * 6.5, dirAdv.z * 1.8), planet.planetSeed + 503u, 3);
    return clamp(0.42 + bandNoise * 0.58, 0.0, 1.0);
  }
  return samplePlanetCloudField(dirAdv, planet);
}

// Evaluates 3D planet-anchored volumetric cloud density from a pre-sampled macro `baseField`.
// Zero `samplePlanetCloudField` calls inside — fast and FXC/DXC-light for inner light-march loops.
// `detailLevel`: 0 = coarse/light-march/shadow tap, 1 = standard billow, 2+ = fine wisp erosion.
fn evalVolumetricCloudDensityFromBase(
  baseField: f32,
  altM: f32,
  localOffsetM: vec3<f32>,
  cloudBounds: vec4<f32>,
  cloudCoverage: f32,
  timeSec: f32,
  planet: PlanetParams,
  aCell: vec3<i32>,
  aFrac: vec3<f32>,
  isNoSurface: f32,
  detailLevel: u32
) -> f32 {
  let cloudBaseM = cloudBounds.x;
  let cloudTopM = cloudBounds.y;
  let densityScale = cloudBounds.w;
  let slabThick = cloudTopM - cloudBaseM;
  if (slabThick <= 1.0 || densityScale <= 0.001 || cloudCoverage <= 0.005) {
    return 0.0;
  }
  if (altM < cloudBaseM || altM > cloudTopM) {
    return 0.0;
  }

  let hFrac = clamp((altM - cloudBaseM) / slabThick, 0.0, 1.0);
  // Flat condensation base, dense convective core, rounded cauliflower upper domes
  let vertProfile = smootherstep(0.0, 0.16, hFrac) * (1.0 - smootherstep(0.42, 1.0, hFrac));
  if (vertProfile <= 0.002) {
    return 0.0;
  }

  let covClamped = clamp(cloudCoverage, 0.0, 1.0);
  let fieldMod = select(baseField * 1.55, mix(0.45, 1.0, baseField), isNoSurface > 0.5);
  let localCov = clamp(fieldMod * covClamped, 0.0, 1.0);
  if (localCov <= 0.01) {
    return 0.0;
  }

  let seed = planet.planetSeed;
  // Uniform planet-space wind advection (exact cell-boundary & anchor-snap continuity)
  let pCloudM = localOffsetM + vec3<f32>(timeSec * 14.0, timeSec * 1.2, timeSec * 6.5);
  let w0 = noise3DPlanetCell(splitPlanetCell(aCell, aFrac, pCloudM, 11u), seed + 2111u) - 0.5;
  let qM = pCloudM + vec3<f32>(w0, 0.0, -w0 * 0.72) * 620.0;

  // Macro cumulus shape (2048 m + 1024 m planet-space octaves)
  let baseShape = fbm3DPlanetCell(aCell, aFrac, qM, 11u, seed + 3011u, 2u);
  let thresh = mix(0.68, 0.20, localCov);
  var dens = clamp((baseShape - thresh) / max(0.18, 1.0 - thresh), 0.0, 1.0) * vertProfile;
  if (dens <= 0.001) {
    return 0.0;
  }

  // Mid-scale Perlin-Worley-like billow erosion (512 m single-tap ridged billow)
  if (detailLevel >= 1u) {
    let bn = noise3DPlanetCell(splitPlanetCell(aCell, aFrac, qM + vec3<f32>(0.0, altM * 0.18, 0.0), 9u), seed + 4129u);
    let br = 1.0 - abs(bn * 2.0 - 1.0);
    let billow = br * br;
    let erodeW = (1.0 - dens) * mix(0.28, 0.52, hFrac);
    dens = clamp((dens - (1.0 - billow) * erodeW) / max(0.25, 1.0 - erodeW), 0.0, 1.0);
  }

  // Fine high-frequency cauliflower wisp erosion (128 m single-tap detail)
  if (detailLevel >= 2u && dens > 0.005) {
    let wisp = noise3DPlanetCell(splitPlanetCell(aCell, aFrac, qM + vec3<f32>(17.0, -23.0, 11.0), 7u), seed + 5381u);
    let fineErode = (1.0 - dens) * 0.24;
    dens = clamp(dens - (1.0 - wisp) * fineErode, 0.0, 1.0);
  }

  let covFade = smootherstep(0.01, 0.14, localCov);
  return clamp(dens * densityScale * covFade, 0.0, 2.0);
}

// Convenience wrapper sampling the macro planetary cloud field once and delegating to
// `evalVolumetricCloudDensityFromBase`.
fn evalVolumetricCloudDensity(
  dir3D: vec3<f32>,
  altM: f32,
  localOffsetM: vec3<f32>,
  cloudBounds: vec4<f32>,
  cloudCoverage: f32,
  timeSec: f32,
  planet: PlanetParams,
  aCell: vec3<i32>,
  aFrac: vec3<f32>,
  isNoSurface: f32,
  detailLevel: u32
) -> f32 {
  let cloudBaseM = cloudBounds.x;
  let cloudTopM = cloudBounds.y;
  if (cloudTopM <= cloudBaseM + 1.0 || cloudBounds.w <= 0.001 || cloudCoverage <= 0.005 || altM < cloudBaseM || altM > cloudTopM) {
    return 0.0;
  }
  let baseField = sampleVolumetricCloudMacroField(dir3D, timeSec, planet, isNoSurface);
  return evalVolumetricCloudDensityFromBase(
    baseField,
    altM,
    localOffsetM,
    cloudBounds,
    cloudCoverage,
    timeSec,
    planet,
    aCell,
    aFrac,
    isNoSurface,
    detailLevel
  );
}

// Fast analytical 2-tap sun-ray transmittance through the overhead cloud deck.
// Samples the macro cloud field once at slab midpoint and loops 2 local 3D density taps
// (1 call site each for Tint/DXC/FXC compile speed). Returns `[0.25..1.0]`.
fn evalCloudShadowTransmittance(
  dir3D: vec3<f32>,
  altM: f32,
  localOffsetM: vec3<f32>,
  sunDirLocal: vec3<f32>,
  cloudBounds: vec4<f32>,
  cloudCoverage: f32,
  timeSec: f32,
  planet: PlanetParams,
  aCell: vec3<i32>,
  aFrac: vec3<f32>,
  east: vec3<f32>,
  north: vec3<f32>,
  anchorDir: vec3<f32>,
  R: f32,
  isNoSurface: f32
) -> f32 {
  let cloudBaseM = cloudBounds.x;
  let cloudTopM = cloudBounds.y;
  let densityScale = cloudBounds.w;
  if (
    cloudTopM <= cloudBaseM + 1.0 ||
    densityScale <= 0.001 ||
    cloudCoverage <= 0.005 ||
    altM >= cloudTopM ||
    sunDirLocal.y <= 0.015
  ) {
    return 1.0;
  }

  // Convert local render-frame sun direction (+X=east, +Y=up, -Z=north) into planet space
  let sunWorldDir = normalize(
    east * sunDirLocal.x +
    anchorDir * sunDirLocal.y -
    north * sunDirLocal.z
  );
  let sunUp = max(sunDirLocal.y, 0.12);
  let lowAlt = max(altM, cloudBaseM);
  let hMid = mix(lowAlt, cloudTopM, 0.50);
  let tMid = clamp((hMid - altM) / sunUp, 0.0, 28000.0);
  let invR = 1.0 / max(R, 1000.0);
  let dirMid = normalize(dir3D + (sunWorldDir * tMid) * invR);
  let baseField = sampleVolumetricCloudMacroField(dirMid, timeSec, planet, isNoSurface);

  var avgDens: f32 = 0.0;
  for (var si: u32 = 0u; si < 2u; si = si + 1u) {
    let frac = select(0.72, 0.30, si == 0u);
    let weight = select(0.42, 0.58, si == 0u);
    let hTap = mix(lowAlt, cloudTopM, frac);
    let tTap = clamp((hTap - altM) / sunUp, 0.0, 28000.0);
    let offTap = localOffsetM + sunWorldDir * tTap;
    let dTap = evalVolumetricCloudDensityFromBase(
      baseField, hTap, offTap, cloudBounds, cloudCoverage, timeSec, planet, aCell, aFrac, isNoSurface, 0u
    );
    avgDens = avgDens + dTap * weight;
  }

  let pathFrac = clamp((cloudTopM - lowAlt) / max(1.0, cloudTopM - cloudBaseM), 0.0, 1.0);
  let sunFade = smootherstep(0.015, 0.14, sunDirLocal.y);
  let trans = mix(1.0, exp(-avgDens * pathFrac * 1.85), sunFade);
  return clamp(trans, 0.25, 1.0);
}
