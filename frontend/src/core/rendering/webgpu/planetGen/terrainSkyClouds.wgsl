// Zook Astro — Stage 5 True 3D Volumetric Cumulus Sky Clouds (WGSL)
//
// High-FPS Early-Z-friendly multi-puff cumulus raymarcher (`12` high / `6` low steps,
// `3`-step exponential Beer-Lambert sun-march) with ~2.4x higher-frequency banks,
// ridged cauliflower billows, 1-oct fine scalloped puff detail, and bold blue-sky breaks.

struct SkyCloudResult {
  rgb: vec3<f32>,
  alpha: f32,
  godRays: vec3<f32>,
  trans: f32,
};

fn intersectCloudShell(rayY: f32, rKm: f32, hKm: f32) -> f32 {
  let rShell = rKm + hKm;
  let b = rKm * rayY;
  let disc = max(0.0, b * b + rShell * rShell - rKm * rKm);
  return max(0.0, -b + sqrt(disc));
}

fn skyIgn(pix: vec2<f32>) -> f32 {
  return fract(52.9829189 * fract(dot(pix, vec2<f32>(0.06711056, 0.00583715))));
}

fn skyHgPhase(cosTheta: f32, g: f32) -> f32 {
  let g2 = g * g;
  let denom = max(0.04, 1.0 + g2 - 2.0 * g * cosTheta);
  return (1.0 - g2) / pow(denom, 1.5);
}

// Multi-puff cumulus density (~4 km banks, ~1.6 km cauliflower lobes, ~0.7 km scalloped edges).
fn sampleCumulusDensity(
  pKm: vec3<f32>,
  hFrac: f32,
  cov: f32,
  windEN: vec2<f32>,
  windStr: f32,
  seed: u32,
  detailed: bool
) -> f32 {
  if (hFrac <= 0.002 || hFrac >= 0.998) {
    return 0.0;
  }
  let shearKm = vec3<f32>(windEN.x, 0.0, -windEN.y) * hFrac * (0.45 + windStr * 0.85);
  let pS = pKm + shearKm;

  // Remap tight `fbm3D` range (~[0.34..0.66]) to full [0..1] for distinct cloud banks & open sky.
  let macroRaw = fbm3D(pS * vec3<f32>(0.24, 0.28, 0.24), seed, select(1, 2, detailed));
  let macroC = clamp((macroRaw - 0.34) / 0.32, 0.0, 1.0);
  let topCap = mix(0.42, 0.96, macroC);
  let baseProf = smoothstep(0.0, 0.14, hFrac);
  let topProf = 1.0 - smoothstep(topCap * 0.44, topCap, hFrac);
  let prof = baseProf * topProf;
  if (prof <= 0.003) {
    return 0.0;
  }

  let shroudT = smoothstep(0.88, 0.97, cov);
  let thresh = mix(mix(0.76, 0.26, cov), 0.08, shroudT);
  var baseDens = smoothstep(thresh, min(0.99, thresh + mix(0.20, 0.30, cov)), macroC);
  if (baseDens <= 0.003) {
    return 0.0;
  }

  if (detailed) {
    let billow = ridgedFbm3D(pS * vec3<f32>(0.58, 0.68, 0.58) + vec3<f32>(1.7, 3.1, -2.3), seed + 293u, 2);
    let puff = noise3D(pS * vec3<f32>(1.35, 1.50, 1.35) + vec3<f32>(3.7, -1.9, 2.3), seed + 701u);
    let carve = (1.0 - billow) * mix(0.26, 0.52, hFrac) * (1.0 - baseDens * 0.48);
    let edge = (1.0 - puff) * 0.22 * (1.0 - baseDens * 0.62);
    baseDens = smoothstep(0.06, 0.72, clamp(baseDens - carve - edge + billow * 0.14 * hFrac, 0.0, 1.0));
  }

  return baseDens * prof * mix(1.65, 2.45, cov);
}

// Fast 3-step exponential sun-march through the cumulus shell (2.0..4.6 km).
fn marchCloudSunTau(
  samplePos: vec3<f32>,
  hFrac: f32,
  L: vec3<f32>,
  localCov: f32,
  windEN: vec2<f32>,
  windStr: f32,
  seed: u32
) -> f32 {
  var stepKm = array<f32, 3>(0.24, 0.75, 1.65);
  var stepW = array<f32, 3>(0.28, 0.44, 0.68);
  let invThick = 1.0 / 2.6;
  var tau: f32 = 0.0;
  for (var j: i32 = 0; j < 3; j = j + 1) {
    let distKm = stepKm[j];
    let shH = hFrac + L.y * distKm * invThick;
    if (shH > 1.04 || shH < -0.04) {
      break;
    }
    tau = tau + sampleCumulusDensity(samplePos + L * distKm, clamp(shH, 0.0, 1.0), localCov, windEN, windStr, seed, false) * stepW[j];
  }
  return tau;
}

// Full 2-layer volumetric cloud deck + crepuscular god-ray shafts in linear HDR.
fn evalVolumetricSkyClouds(
  ray: vec3<f32>,
  L: vec3<f32>,
  pix: vec2<f32>,
  starSoft: vec3<f32>,
  skyZenithRgb: vec3<f32>,
  skyHorizonRgb: vec3<f32>,
  atmoRgb: vec3<f32>,
  cloudRgb: vec3<f32>,
  cloudCov: f32,
  cloudQual: f32,
  atmo: f32,
  atmoDensity: f32,
  dayFactor: f32,
  twilight: f32,
  sunTrans: f32,
  rShellKm: f32,
  timeSec: f32,
  camEastKm: f32,
  camNorthKm: f32,
  anchorDir: vec3<f32>,
  eastDir: vec3<f32>,
  northDir: vec3<f32>,
  windRawEN: vec2<f32>,
  windStrRaw: f32,
  seed: u32,
  planet: PlanetParams
) -> SkyCloudResult {
  var res: SkyCloudResult;
  res.rgb = vec3<f32>(0.0);
  res.alpha = 0.0;
  res.godRays = vec3<f32>(0.0);
  res.trans = 1.0;

  let elev = ray.y;
  let cosAng = dot(ray, L);
  let mu = max(0.0, cosAng);
  let windLen = length(windRawEN);
  let windEN = select(vec2<f32>(0.91, 0.41), windRawEN / max(windLen, 1e-4), windLen > 0.05);
  let windStr = clamp(windStrRaw, 0.0, 2.0);
  let windDriftKm = windEN * (timeSec * (0.04 + windStr * 0.16));
  let camOff = vec3<f32>(camEastKm * 0.15 - windDriftKm.x, 0.0, camNorthKm * 0.15 + windDriftKm.y);

  let hgTight = skyHgPhase(cosAng, 0.78);
  let silverRim = pow(mu, 16.0) * 1.65 + hgTight * 0.35;

  // High-contrast sunlit white tops vs cool deep slate-blue shadowed undersides (true linear HDR).
  let sunLitCol = mix(
    vec3<f32>(0.10, 0.14, 0.24),
    mix(vec3<f32>(1.85, 0.78, 0.32) * starSoft, starSoft * 1.65, dayFactor),
    max(dayFactor, twilight * 0.90)
  ) * sunTrans;
  let sunsetUnderCol = mix(vec3<f32>(1.45, 0.32, 0.22), vec3<f32>(2.15, 0.92, 0.32), smoothstep(0.0, 0.85, mu)) * starSoft;
  let shadowBaseCol = mix(
    vec3<f32>(0.02, 0.032, 0.068),
    mix(skyZenithRgb * 0.45, vec3<f32>(0.055, 0.095, 0.19), 0.48),
    max(dayFactor, twilight * 0.50)
  );

  // Layer 1: 12 adaptive steps (`high`) / 6 (`low`) with coarse empty-space skip.
  let tEnter = intersectCloudShell(elev, rShellKm, 2.0);
  let tExit = intersectCloudShell(elev, rShellKm, 4.6);
  let marchLen = min(38.0, max(0.30, tExit - tEnter));
  let pMid = ray * (tEnter + 0.42 * marchLen);
  let cloudDir = normalize(anchorDir * rShellKm + eastDir * pMid.x - northDir * pMid.z);
  let fieldVal = samplePlanetCloudField(cloudDir, planet);
  let shroudW = smoothstep(0.91, 0.98, cloudCov);
  let localCov = clamp(mix(cloudCov, fieldVal * 1.12 * cloudCov, 0.35), 0.0, mix(0.84, 1.0, shroudW));
  let covFade = smoothstep(0.015, 0.14, localCov);

  var trans: f32 = 1.0;
  var accLight = vec3<f32>(0.0);
  let jitter = skyIgn(pix);
  let isHighQual = cloudQual >= 1.5;

  if (localCov > 0.015) {
    let maxSteps: i32 = select(6, 12, isHighQual);
    let baseDt = marchLen / f32(maxSteps);
    var tCur: f32 = tEnter + jitter * baseDt;
    let tEnd: f32 = tEnter + marchLen;

    for (var i: i32 = 0; i < 12; i = i + 1) {
      if (i >= maxSteps || tCur >= tEnd || trans < 0.02) {
        break;
      }
      let frac = clamp((tCur - tEnter) / marchLen, 0.0, 1.0);
      let samplePos = ray * tCur + camOff;
      let coarseDens = sampleCumulusDensity(samplePos, frac, localCov, windEN, windStr, seed, false);
      if (coarseDens > 0.004) {
        let dens = select(coarseDens, sampleCumulusDensity(samplePos, frac, localCov, windEN, windStr, seed, true), isHighQual);
        if (dens > 0.008) {
          let tau = marchCloudSunTau(samplePos, frac, L, localCov, windEN, windStr, seed);
          let directBeer = exp(-tau * 1.45);
          let multiScatter = exp(-tau * 0.34) * 0.44;
          let powder = 1.0 - exp(-tau * 2.4) * 0.42;
          let litFactor = clamp((directBeer * 0.78 + multiScatter) * powder + frac * 0.18, 0.0, 1.35);

          let baseLit = mix(shadowBaseCol, cloudRgb * sunLitCol * mix(0.82, 1.42, frac), litFactor);
          let underMask = (1.0 - smoothstep(0.18, 0.78, frac)) * 0.65 + directBeer * 0.52;
          var stepCol = mix(baseLit, sunsetUnderCol * cloudRgb, twilight * clamp(underMask * 0.84, 0.0, 0.88));
          let edgeTrans = exp(-tau * 0.58) * (0.45 + 0.55 * (1.0 - dens * 0.52));
          let rimTint = mix(starSoft * 1.35, vec3<f32>(2.05, 0.94, 0.42) * starSoft, twilight * 0.78);
          stepCol = stepCol + rimTint * silverRim * edgeTrans * (dayFactor * 0.55 + twilight * 1.05) * sunTrans;
          stepCol = stepCol + evalCompanionCloudBoost(ray, envU.star2Dir, envU.star2Col, edgeTrans);
          stepCol = stepCol + evalCompanionCloudBoost(ray, envU.star3Dir, envU.star3Col, edgeTrans);

          let stepAlpha = 1.0 - exp(-dens * baseDt * 0.48 * covFade);
          accLight = accLight + stepCol * trans * stepAlpha;
          trans = trans * (1.0 - stepAlpha);
        }
        tCur = tCur + baseDt;
      } else {
        tCur = tCur + baseDt * 1.35;
      }
    }
  }

  // Layer 2: Crisp high streaky cirrus deck at 7.2 km.
  if (isHighQual && trans > 0.04) {
    let tCirrus = intersectCloudShell(elev, rShellKm, 7.2);
    let cirPos = ray * tCirrus + camOff * 0.45 + vec3<f32>(-windDriftKm.x * 1.2, 0.0, windDriftKm.y * 1.2);
    let cRaw = fbm3D(cirPos * vec3<f32>(0.09, 0.11, 0.22), seed + 4409u, 2);
    let cStr = ridgedFbm3D(cirPos * vec3<f32>(0.26, 0.12, 0.075) + vec3<f32>(cRaw * 2.2, 0.0, 0.0), seed + 5119u, 2);
    let cirThresh = mix(0.76, 0.36, localCov);
    let cirAlpha = smoothstep(cirThresh, cirThresh + 0.18, cRaw * 0.62 + cStr * 0.38) * (0.20 + 0.28 * localCov) * covFade * trans;
    let cirCol = mix(cloudRgb * sunLitCol * 1.05, sunsetUnderCol * cloudRgb, twilight * 0.72) + starSoft * silverRim * 0.38 * (dayFactor + twilight) * sunTrans;
    accLight = accLight + cirCol * cirAlpha;
    trans = trans * (1.0 - cirAlpha);
  }

  // Subtle crepuscular god-ray shafts piercing cloud breaks toward the viewer.
  var godRays = vec3<f32>(0.0);
  if (isHighQual && mu > 0.32 && (dayFactor + twilight) > 0.05 && cloudCov > 0.06 && elev > 0.015 && elev < 0.72) {
    let shaftMask = pow(max(1e-5, smoothstep(0.32, 0.985, mu)), 3.6) * smoothstep(0.015, 0.14, elev) * (1.0 - smoothstep(0.42, 0.72, elev));
    let tShaftBase = intersectCloudShell(max(0.06, elev), rShellKm, 2.35);
    var openSum: f32 = 0.0;
    for (var k: i32 = 0; k < 4; k = k + 1) {
      let kt = (f32(k) + jitter) / 4.0;
      let shaftDir = normalize(mix(ray, L, kt * 0.58));
      let pShaft = shaftDir * min(34.0, tShaftBase * (0.65 + kt * 0.55)) + camOff;
      openSum = openSum + exp(-sampleCumulusDensity(pShaft, 0.28 + kt * 0.30, localCov, windEN, windStr, seed, false) * 2.4);
    }
    let breakContrast = smoothstep(0.10, 0.58, localCov) * (1.0 - smoothstep(0.84, 1.0, localCov) * 0.65);
    let shaftTint = mix(starSoft * vec3<f32>(1.15, 1.05, 0.92), vec3<f32>(1.85, 0.88, 0.42) * starSoft, twilight * 0.82);
    godRays = shaftTint * shaftMask * (openSum * 0.25) * breakContrast * (0.22 + 0.30 * atmoDensity) * (dayFactor * 0.85 + twilight * 1.15);
  }

  let finalAlpha = clamp((1.0 - trans) * smoothstep(0.008, 0.14, elev), 0.0, 0.98);
  if (finalAlpha > 0.001) {
    let cRgb = accLight / max(1.0 - trans, 1e-4);
    let cloudHaze = pow(1.0 - clamp(elev, 0.0, 1.0), 4.6) * (0.14 + 0.28 * atmoDensity);
    let hazyHorizon = mix(skyHorizonRgb, atmoRgb, 0.26) * (0.22 + 0.78 * dayFactor) + vec3<f32>(0.65, 0.28, 0.14) * twilight * 0.45;
    res.rgb = mix(cRgb, hazyHorizon, cloudHaze);
    res.alpha = finalAlpha;
  }
  res.godRays = godRays;
  res.trans = trans;
  return res;
}
