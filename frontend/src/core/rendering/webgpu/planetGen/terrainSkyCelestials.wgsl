// Zook Astro — Companion Stars, Moons, Giant Host Planets & Arching Rings in Sky Dome (WGSL)
//
// Concatenated after `buildEnvLightWgsl(1)` inside `terrainSkyDomeModule` so `envU` is in scope.
// No WGSL reserved keywords used.

// Renders a companion star HDR disc, corona, and atmospheric Mie aureole.
fn evalCompanionStarSky(
  ray: vec3<f32>,
  starDir: vec4<f32>,
  starCol: vec4<f32>,
  atmo: f32,
  atmoDensity: f32,
  pressureBar: f32,
  horizonVis: f32
) -> vec3<f32> {
  let intensity = starCol.w;
  if (intensity <= 0.005 || starDir.w <= 0.001) {
    return vec3<f32>(0.0);
  }
  let lDir = normalize(starDir.xyz + vec3<f32>(0.0, 1e-5, 0.0));
  if (lDir.y <= -0.16) {
    return vec3<f32>(0.0);
  }
  let cosAng = dot(ray, lDir);
  let mu = max(0.0, cosAng);
  let riseFade = smoothstep(-0.14, 0.06, lDir.y);
  let starSoft = mix(vec3<f32>(1.0), starCol.rgb, 0.65);

  let angRad = clamp(starDir.w, 0.010, 0.075);
  let discEdge = cos(angRad);
  let starVeil = 1.0 - smoothstep(1.5, 18.0, pressureBar) * 0.76;
  let disc = smoothstep(discEdge - 0.0022, discEdge + 0.0005, cosAng) * starVeil;
  let corona = pow(mu, mix(135.0, 24.0, atmoDensity)) * (0.50 + 0.60 * (1.0 - atmo * 0.30));

  var mie: f32 = 0.0;
  if (atmo > 0.01) {
    let dayF = smoothstep(-0.18, 0.28, lDir.y);
    let twiF = smoothstep(-0.22, 0.04, lDir.y) * (1.0 - smoothstep(0.04, 0.36, lDir.y));
    let mieTight = pow(mu, mix(11.0, 3.4, atmoDensity));
    let mieWide = pow(mu, 2.2) * 0.14;
    mie = (mieTight * (0.32 + twiF * 0.72 + atmoDensity * 0.35) + mieWide) * atmo * (0.32 + 0.68 * dayF);
  }

  let radiance = starSoft * (4.0 * disc + 1.25 * corona + mie);
  return radiance * (intensity * riseFade * horizonVis);
}

// Companion-star forward-scatter silver lining & diffuse boost for cumulus / cirrus clouds.
fn evalCompanionCloudBoost(
  ray: vec3<f32>,
  starDir: vec4<f32>,
  starCol: vec4<f32>,
  transFrac: f32
) -> vec3<f32> {
  let intensity = starCol.w;
  if (intensity <= 0.01) {
    return vec3<f32>(0.0);
  }
  let lDir = normalize(starDir.xyz + vec3<f32>(0.0, 1e-5, 0.0));
  if (lDir.y <= -0.10) {
    return vec3<f32>(0.0);
  }
  let riseFade = smoothstep(-0.10, 0.14, lDir.y);
  let mu = max(0.0, dot(ray, lDir));
  let forward = pow(mu, 10.0) * 1.15 + pow(mu, 2.5) * 0.26;
  return starCol.rgb * (intensity * riseFade * (0.14 + forward * transFrac) * 0.65);
}

// Phase-lit Moon or massive banded Giant Host Planet looming across the sky dome.
// Returns `.rgb` linear HDR radiance and `.a` occlusion alpha (rendered behind clouds).
fn evalSkyCelestialBody(
  ray: vec3<f32>,
  sunL: vec3<f32>,
  starSoft: vec3<f32>,
  atmo: f32,
  dayFactor: f32,
  horizonVis: f32,
  seed: u32
) -> vec4<f32> {
  let angR = envU.celestialDir.w;
  if (angR <= 0.004 || envU.celestialCol.w <= 0.002 || ray.y <= -0.05) {
    return vec4<f32>(0.0);
  }
  let cDir = normalize(envU.celestialDir.xyz + vec3<f32>(0.0, 1e-5, 0.0));
  let dist = 1.0 / clamp(sin(angR), 0.004, 0.72);
  let center = cDir * dist;
  let b = dot(center, ray);
  if (b <= 0.0) {
    return vec4<f32>(0.0);
  }
  let cVal = dot(center, center) - 1.0;
  let disc = b * b - cVal;
  if (disc <= -0.08) {
    return vec4<f32>(0.0);
  }

  let isHost = envU.celestialExtra.y > 0.5;
  let bandF = clamp(envU.celestialExtra.z, 0.0, 1.0);
  let baseTint = envU.celestialCol.rgb;

  // Soft outer atmospheric halo for host planets even slightly outside solid limb
  if (disc <= 0.0) {
    if (!isHost) { return vec4<f32>(0.0); }
    let rimGap = sqrt(max(0.0, -disc));
    let halo = exp(-rimGap * 7.5) * max(0.0, dot(cDir, sunL) * -0.5 + 0.55) * 0.28;
    return vec4<f32>(baseTint * halo * horizonVis, 0.0);
  }

  let sqrtD = sqrt(max(0.0, disc));
  let tHit = b - sqrtD;
  if (tHit <= 0.0) {
    return vec4<f32>(0.0);
  }
  let hitP = ray * tHit;
  let nSurf = normalize(hitP - center);
  let limbCos = clamp(dot(nSurf, -ray), 0.0, 1.0);
  let edge = smoothstep(0.0, 0.045, limbCos);

  // Build stable local planet basis for procedural cloud belts / craters
  let pUp = normalize(vec3<f32>(0.24, 0.92, -0.30));
  let pRight = normalize(cross(pUp, cDir));
  let pFwd = normalize(cross(pRight, pUp));
  let lp = vec3<f32>(dot(nSurf, pRight), dot(nSurf, pUp), dot(nSurf, pFwd));

  var albedo = baseTint;
  if (isHost && bandF > 0.35) {
    let warp = fbm3D(lp * 2.6, seed + 211u, 3);
    let latBand = lp.y * 12.5 + warp * 1.45;
    let beltA = sin(latBand) * 0.5 + 0.5;
    let beltB = sin(latBand * 2.15 + 0.8 + warp * 2.2) * 0.5 + 0.5;
    let fine = fbm3D(vec3<f32>(lp.x * 3.8 + warp * 0.8, lp.y * 14.0, lp.z * 3.8), seed + 499u, 3);
    let warmBand = baseTint * vec3<f32>(1.18, 1.02, 0.84);
    let coolBand = baseTint * vec3<f32>(0.62, 0.54, 0.48);
    let stormOval = exp(-(pow((lp.x - 0.25) * 4.2, 2.0) + pow((lp.y + 0.18) * 7.5, 2.0)));
    albedo = mix(coolBand, warmBand, clamp(beltA * 0.62 + beltB * 0.22 + fine * 0.26, 0.0, 1.0));
    albedo = mix(albedo, vec3<f32>(1.15, 0.58, 0.36), stormOval * 0.58);
  } else if (isHost) {
    let cont = fbm3D(lp * 2.4, seed + 307u, 4);
    let cloud = smoothstep(0.46, 0.72, fbm3D(lp * 3.6 + vec3<f32>(1.4, -0.7, 2.2), seed + 887u, 3));
    albedo = mix(baseTint * 0.45, baseTint * 1.25, smoothstep(0.42, 0.58, cont));
    albedo = mix(albedo, vec3<f32>(0.94, 0.96, 1.0), cloud * 0.68);
  } else {
    let mare = fbm3D(lp * 2.8, seed + 619u, 4);
    let craters = ridgedFbm3D(lp * 7.5, seed + 997u, 3);
    let mareMask = smoothstep(0.38, 0.62, mare);
    albedo = mix(baseTint * 0.48, baseTint * 1.12, mareMask) * (0.80 + 0.28 * craters);
  }

  let ndl1 = max(0.0, dot(nSurf, sunL));
  let ndl2 = max(0.0, dot(nSurf, normalize(envU.star2Dir.xyz + vec3<f32>(0.0, 1e-5, 0.0))));
  let lit1 = smoothstep(-0.08, 0.18, dot(nSurf, sunL)) * (0.28 + 0.72 * ndl1);
  let litCol = starSoft * (1.18 * lit1) + envU.star2Col.rgb * (envU.star2Col.w * ndl2 * 0.95);
  let fresnel = pow(1.0 - limbCos, 3.0);
  let atmoRim = select(0.0, 0.72, isHost) * fresnel * (0.24 + 0.76 * smoothstep(-0.18, 0.35, dot(nSurf, sunL)));
  let litMask = clamp(lit1 + envU.star2Col.w * ndl2 * 0.65, 0.0, 1.0);

  let earthShine = albedo * vec3<f32>(0.015, 0.022, 0.036);
  let radiance = (albedo * litCol + baseTint * atmoRim + earthShine) * horizonVis;
  // Unlit dark hemisphere fades naturally into sunlit daytime sky while occluding stars at night
  let alpha = edge * horizonVis * (1.0 - atmo * dayFactor * 0.85 * (1.0 - litMask));
  return vec4<f32>(radiance, clamp(alpha, 0.0, 1.0));
}

// Arching planetary rings sweeping across the sky from an observer at P0 = (0, 1, 0) Rp,
// including multi-band Cassini gaps and the planet's cylindrical shadow dark notch.
fn evalSkyArchingRings(
  ray: vec3<f32>,
  sunL: vec3<f32>,
  starSoft: vec3<f32>,
  atmo: f32,
  dayFactor: f32,
  horizonVis: f32
) -> vec4<f32> {
  let tauBase = envU.ringAxis.w;
  let innerRp = envU.ringGeom.x;
  let outerRp = envU.ringGeom.y;
  if (tauBase <= 0.01 || outerRp <= innerRp + 0.02 || ray.y <= 0.005) {
    return vec4<f32>(0.0);
  }
  let rAxis = normalize(envU.ringAxis.xyz + vec3<f32>(0.0, 1e-5, 0.0));
  let p0 = vec3<f32>(0.0, 1.0, 0.0);
  let denom = dot(ray, rAxis);
  if (abs(denom) < 1e-4) {
    return vec4<f32>(0.0);
  }
  let tHit = -dot(p0, rAxis) / denom;
  if (tHit <= 0.0) {
    return vec4<f32>(0.0);
  }
  let hPos = p0 + ray * tHit;
  let r = length(hPos);
  if (r < innerRp || r > outerRp) {
    return vec4<f32>(0.0);
  }

  let u = clamp((r - innerRp) / (outerRp - innerRp), 0.0, 1.0);
  let bandA = 0.62 + 0.38 * sin(u * 38.0) * cos(u * 13.0 + 0.4);
  let bandB = 0.80 + 0.20 * sin(u * 112.0 + 1.1);
  let cassini = 1.0 - smoothstep(0.55, 0.585, u) * (1.0 - smoothstep(0.62, 0.655, u)) * 0.90;
  let encke = 1.0 - smoothstep(0.84, 0.855, u) * (1.0 - smoothstep(0.865, 0.88, u)) * 0.65;
  let edgeFade = smoothstep(0.0, 0.07, u) * (1.0 - smoothstep(0.91, 1.0, u));
  let dens = clamp(tauBase * bandA * bandB * cassini * encke * edgeFade, 0.0, 1.25);
  if (dens <= 0.005) {
    return vec4<f32>(0.0);
  }

  // Planet cylindrical shadow slicing across the night/twilight ring arch
  let bShad = dot(hPos, sunL);
  var planetShadow: f32 = 1.0;
  if (bShad < 0.0) {
    let dSq = max(0.0, dot(hPos, hPos) - bShad * bShad);
    planetShadow = smoothstep(0.965, 1.04, sqrt(dSq));
  }

  let grainPhase = 0.68 + 0.52 * pow(max(0.0, dot(ray, sunL)), 4.0);
  let sunLit = starSoft * (1.12 * grainPhase * (0.04 + 0.96 * planetShadow));
  let compLit = envU.star2Col.rgb * (envU.star2Col.w * 0.72);
  let bandTint = mix(envU.ringCol.rgb * 0.84, envU.ringCol.rgb * 1.12, bandA);
  let skyFade = (1.0 - atmo * dayFactor * 0.28) * smoothstep(0.005, 0.14, ray.y) * horizonVis;
  let alpha = clamp((1.0 - exp(-dens * 1.45)) * skyFade, 0.0, 0.88);
  let radiance = bandTint * (sunLit + compLit) * alpha;
  return vec4<f32>(radiance, alpha);
}
