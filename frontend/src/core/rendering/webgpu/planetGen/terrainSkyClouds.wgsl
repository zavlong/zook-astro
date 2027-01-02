// Zook Astro — Stage 5 Pre-Baked 3D Perlin-Worley Cauliflower Sky Clouds (WGSL)
//
// Samples two seamless GPU-baked 3D volumes at `@group(2)`:
//   - `cloudShapeTex3D` (`96³`): `.r` = Perlin-Worley FBM, `.g/.b/.a` = Worley F1 (4, 8, 16)
//   - `cloudDetailTex3D` (`32³`): `.r/.g/.b` = Worley F1 (4, 8, 16), `.a` = curl turbulence
//
// Driven continuously by planetary climate cloud regimes (`cloudRegimeA`, `cloudRegimeB`):
//   - Warm/humid worlds -> billowing cauliflower cumulus & cumulonimbus anvils
//   - Dry/cool/thin-air worlds -> delicate windswept high-altitude crystalline cirrus
//   - Dense/overcast marine worlds -> layered stratocumulus / altostratus sheets
//   - Stormy/windy/molten worlds -> higher cellular erosion & turbulent micro-billows

@group(2) @binding(0) var cloudShapeTex3D: texture_3d<f32>;
@group(2) @binding(1) var cloudDetailTex3D: texture_3d<f32>;
@group(2) @binding(2) var cloudNoiseSampler: sampler;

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

fn cloudRemap(v: f32, lo0: f32, hi0: f32, lo1: f32, hi1: f32) -> f32 {
  return lo1 + ((v - lo0) / max(hi0 - lo0, 1e-5)) * (hi1 - lo1);
}

// Blends flat stratus shelf (0), rounded cumulus dome (0.5), and towering anvil (1.0).
fn evalCloudHeightGrad(hFrac: f32, cType: f32) -> f32 {
  let stratusG = smoothstep(0.0, 0.10, hFrac) * (1.0 - smoothstep(0.24, 0.42, hFrac));
  let cumulusG = smoothstep(0.0, 0.14, hFrac) * (1.0 - smoothstep(0.46, 0.78, hFrac));
  let anvilG = smoothstep(0.0, 0.10, hFrac) * (1.0 - smoothstep(0.76, 0.99, hFrac));
  let loBlend = mix(stratusG, cumulusG, clamp(cType * 2.0, 0.0, 1.0));
  return mix(loBlend, anvilG, clamp(cType * 2.0 - 1.0, 0.0, 1.0));
}

// Exact 2-tap hardware 3D Perlin-Worley density with Schneider height-dependent erosion.
fn sampleVolCloudDensity(
  pKm: vec3<f32>,
  horizDistKm: f32,
  hFrac: f32,
  localCov: f32,
  windEN: vec2<f32>,
  windStr: f32,
  regimeA: vec4<f32>,
  regimeB: vec4<f32>,
  seedOff: vec3<f32>,
  timeSec: f32,
  detailed: bool
) -> f32 {
  if (hFrac <= 0.002 || hFrac >= 0.998) {
    return 0.0;
  }
  let cumW = regimeA.x;
  let stratW = regimeA.y;
  let anvilW = regimeA.z;
  let erosionStr = regimeB.z;
  let turbScale = regimeB.w;

  // Altitude-dependent wind shear tilts convective turrets naturally downwind.
  let shearKm = vec3<f32>(windEN.x, 0.0, -windEN.y) * hFrac * (0.55 + windStr * 1.15);
  let pS = pKm + shearKm;

  // Tap 1: Tileable 96³ Perlin-Worley macro cloud volume (~6.8 km cycle -> rich multi-puff cumulus).
  let shapeUv = vec3<f32>(pS.x / 6.8, clamp(hFrac, 0.0, 1.0), pS.z / 6.8) + seedOff;
  let shapeS = textureSampleLevel(cloudShapeTex3D, cloudNoiseSampler, shapeUv, 0.0);

  // Spatially varying weather type blended across climate-weighted stratus/cumulus/anvil.
  let typeVar = shapeS.g;
  let baseType = (cumW * 0.50 + anvilW * 0.95) / max(cumW + stratW + anvilW, 0.08);
  let cType = clamp(mix(baseType, typeVar, 0.34), 0.0, 1.0);
  let heightGrad = evalCloudHeightGrad(hFrac, cType);
  if (heightGrad <= 0.003) {
    return 0.0;
  }

  let lfFbm = shapeS.g * 0.625 + shapeS.b * 0.25 + shapeS.a * 0.125;
  let baseRaw = clamp(cloudRemap(shapeS.r, (1.0 - lfFbm) * 0.42, 1.0, 0.0, 1.0), 0.0, 1.0);
  let baseCloud = baseRaw * heightGrad;

  // Climate-scaled coverage gate preserving pure cirrus skies on dry/cold worlds & blue breaks on humid worlds.
  let covScale = clamp(0.10 + 0.96 * max(cumW, stratW) + 0.24 * anvilW, 0.05, 1.25);
  let covEff = clamp(localCov * covScale, 0.0, 0.98);
  let shroudT = smoothstep(0.88, 0.97, localCov);
  let covThresh = mix(mix(0.74, 0.16, covEff), 0.04, shroudT);
  let covCloud = clamp(cloudRemap(baseCloud, covThresh, 1.0, 0.0, 1.0), 0.0, 1.0);
  if (covCloud <= 0.004) {
    return 0.0;
  }

  if (!detailed) {
    return covCloud * mix(1.95, 2.95, covEff);
  }

  // Tap 2 & 3: Multi-octave 32³ cellular Worley detail for razor-sharp billowing cauliflower knuckles.
  let detPeriod = 1.45 / max(turbScale, 0.6);
  let detDrift = vec3<f32>(-windEN.x, 0.22, windEN.y) * (timeSec * (0.012 + windStr * 0.016));
  let detUv = vec3<f32>(pS.x / detPeriod, (hFrac * 2.8) / max(turbScale * 0.85, 0.6), pS.z / detPeriod)
    + detDrift + seedOff * 1.7;
  let detS = textureSampleLevel(cloudDetailTex3D, cloudNoiseSampler, detUv, 0.0);

  // Distance-based detail band-limiting prevents low-angle horizon stipple aliasing.
  let detailLod = 1.0 - smoothstep(10.0, 26.0, horizDistKm);
  let curlShift = (detS.a - 0.5) * 0.11 * turbScale;
  let detW = textureSampleLevel(
    cloudDetailTex3D,
    cloudNoiseSampler,
    detUv + vec3<f32>(curlShift, curlShift * 0.6, -curlShift),
    0.0
  );
  var hfFbm = detW.r * 0.625 + detW.g * 0.25 + detW.b * 0.125;
  if (detailLod > 0.05) {
    let detHi = textureSampleLevel(
      cloudDetailTex3D,
      cloudNoiseSampler,
      detUv * 2.35 + vec3<f32>(-curlShift * 1.4, curlShift, curlShift * 0.8) + seedOff * 0.7,
      0.0
    );
    let hfHi = detHi.r * 0.65 + detHi.b * 0.35;
    hfFbm = mix(hfFbm, hfFbm * 0.66 + hfHi * 0.34, detailLod);
  }

  // `cloudDetailTex3D` is inverted Worley F1 (1 = puff dome center, 0 = crevice):
  // erode `1 - hfFbm` at upper heights so crevices carve sharply while crowns bulge solid!
  let heightMod = mix(hfFbm, 1.0 - hfFbm, clamp(hFrac * 4.2, 0.0, 1.0));
  let erodeAmt = clamp(heightMod * erosionStr * mix(0.30, 0.82, hFrac) * mix(0.30, 1.0, detailLod), 0.0, 0.86);
  let eroded = clamp(cloudRemap(covCloud, erodeAmt, 1.0, 0.0, 1.0), 0.0, 1.0);
  return smoothstep(0.08, 0.42, eroded) * mix(2.45, 3.45, covEff);
}

// Fast 6-step exponential shape-only sun-march through the cumulus shell.
fn marchCloudSunTau(
  samplePos: vec3<f32>,
  hFrac: f32,
  L: vec3<f32>,
  localCov: f32,
  windEN: vec2<f32>,
  windStr: f32,
  regimeA: vec4<f32>,
  regimeB: vec4<f32>,
  seedOff: vec3<f32>,
  timeSec: f32
) -> f32 {
  var stepKm = array<f32, 6>(0.14, 0.34, 0.72, 1.35, 2.30, 3.80);
  var stepW = array<f32, 6>(0.22, 0.30, 0.42, 0.56, 0.72, 0.92);
  let invThick = 1.0 / max(0.8, regimeB.y - regimeB.x);
  var tau: f32 = 0.0;
  for (var j: i32 = 0; j < 6; j = j + 1) {
    let distKm = stepKm[j];
    let shH = hFrac + L.y * distKm * invThick;
    if (shH > 1.04 || shH < -0.04) {
      break;
    }
    tau = tau + sampleVolCloudDensity(
      samplePos + L * distKm, 20.0, clamp(shH, 0.0, 1.0), localCov,
      windEN, windStr, regimeA, regimeB, seedOff, timeSec, false
    ) * stepW[j];
  }
  return tau;
}

// Full climate-adaptive 2-layer volumetric cloud deck + crepuscular god-rays in linear HDR.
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
  planet: PlanetParams,
  regimeA: vec4<f32>,
  regimeB: vec4<f32>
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
  let windDriftKm = windEN * (timeSec * (0.045 + windStr * 0.16));
  let camOff = vec3<f32>(camEastKm * 0.15 - windDriftKm.x, 0.0, camNorthKm * 0.15 + windDriftKm.y);
  let seedOff = vec3<f32>(
    fract(f32(seed) * 0.0173),
    fract(f32(seed) * 0.0317),
    fract(f32(seed) * 0.0251)
  );

  let hgTight = skyHgPhase(cosAng, 0.80);
  let silverRim = pow(mu, 16.0) * 1.85 + hgTight * 0.36;

  // High-contrast sunlit snowy cauliflower crowns vs cool sky-tinted crevices (linear HDR).
  let sunLitCol = mix(
    vec3<f32>(0.10, 0.14, 0.24),
    mix(vec3<f32>(1.90, 0.80, 0.32) * starSoft, starSoft * 1.82, dayFactor),
    max(dayFactor, twilight * 0.90)
  ) * sunTrans;
  let sunsetUnderCol = mix(vec3<f32>(1.50, 0.30, 0.20), vec3<f32>(2.25, 0.94, 0.32), smoothstep(0.0, 0.85, mu)) * starSoft;
  let shadowBaseCol = mix(
    vec3<f32>(0.018, 0.030, 0.065),
    mix(skyZenithRgb * 0.46, vec3<f32>(0.06, 0.10, 0.20), 0.46),
    max(dayFactor, twilight * 0.50)
  );

  let baseAltKm = regimeB.x;
  let topAltKm = regimeB.y;
  let thickKm = max(0.8, topAltKm - baseAltKm);
  let tEnter = intersectCloudShell(elev, rShellKm, baseAltKm);
  let tExit = intersectCloudShell(elev, rShellKm, topAltKm);
  let marchLen = min(42.0, max(0.35, tExit - tEnter));
  let pMid = ray * (tEnter + 0.42 * marchLen);
  let cloudDir = normalize(anchorDir * rShellKm + eastDir * pMid.x - northDir * pMid.z);
  let fieldVal = samplePlanetCloudField(cloudDir, planet);
  let shroudW = smoothstep(0.91, 0.98, cloudCov);
  let localCov = clamp(mix(cloudCov, fieldVal * 1.12 * cloudCov, 0.32), 0.0, mix(0.86, 1.0, shroudW));
  let covFade = smoothstep(0.015, 0.12, localCov);

  var trans: f32 = 1.0;
  var accLight = vec3<f32>(0.0);
  let jitter = skyIgn(pix);
  let isHighQual = cloudQual >= 1.5;

  // Layer 1: 32 adaptive steps (`high`) / 14 (`low`) strictly on hardware 3D textures.
  if (localCov > 0.015 && max(regimeA.x, max(regimeA.y, regimeA.z)) > 0.04) {
    let maxSteps: i32 = select(14, 32, isHighQual);
    let baseDt = marchLen / f32(maxSteps);
    var tCur: f32 = tEnter + jitter * baseDt;
    let tEnd: f32 = tEnter + marchLen;

    for (var i: i32 = 0; i < 32; i = i + 1) {
      if (i >= maxSteps || tCur >= tEnd || trans < 0.018) {
        break;
      }
      let frac = clamp((tCur - tEnter) / max(marchLen, 1e-4), 0.0, 1.0);
      let horizDistKm = length((ray * tCur).xz);
      let samplePos = ray * tCur + camOff;
      let coarse = sampleVolCloudDensity(samplePos, horizDistKm, frac, localCov, windEN, windStr, regimeA, regimeB, seedOff, timeSec, false);
      if (coarse > 0.004) {
        let dens = select(
          coarse,
          sampleVolCloudDensity(samplePos, horizDistKm, frac, localCov, windEN, windStr, regimeA, regimeB, seedOff, timeSec, true),
          isHighQual
        );
        if (dens > 0.008) {
          let tau = marchCloudSunTau(samplePos, frac, L, localCov, windEN, windStr, regimeA, regimeB, seedOff, timeSec);
          let directBeer = exp(-tau * 1.55);
          let multiScatter = exp(-tau * 0.34) * 0.48;
          let powder = 1.0 - exp(-tau * 2.65) * 0.46;
          let litFactor = clamp((directBeer * 0.80 + multiScatter) * powder + frac * 0.16, 0.0, 1.42);

          let baseLit = mix(shadowBaseCol, cloudRgb * sunLitCol * mix(0.84, 1.46, frac), litFactor);
          let underMask = (1.0 - smoothstep(0.18, 0.78, frac)) * 0.68 + directBeer * 0.50;
          var stepCol = mix(baseLit, sunsetUnderCol * cloudRgb, twilight * clamp(underMask * 0.86, 0.0, 0.88));
          let edgeTrans = exp(-tau * 0.58) * (0.45 + 0.55 * (1.0 - dens * 0.52));
          let rimTint = mix(starSoft * 1.42, vec3<f32>(2.15, 0.96, 0.42) * starSoft, twilight * 0.80);
          stepCol = stepCol + rimTint * silverRim * edgeTrans * (dayFactor * 0.55 + twilight * 1.12) * sunTrans;
          stepCol = stepCol + evalCompanionCloudBoost(ray, envU.star2Dir, envU.star2Col, edgeTrans);
          stepCol = stepCol + evalCompanionCloudBoost(ray, envU.star3Dir, envU.star3Col, edgeTrans);

          let distFade = 1.0 - smoothstep(22.0, 38.0, tCur);
          let densityScale = 0.92 * (2.6 / max(thickKm, 1.2)) * distFade;
          let stepAlpha = 1.0 - exp(-dens * baseDt * densityScale * covFade);
          accLight = accLight + stepCol * trans * stepAlpha;
          trans = trans * (1.0 - stepAlpha);
        }
        tCur = tCur + baseDt;
      } else {
        tCur = tCur + baseDt * 1.45;
      }
    }
  }

  // Layer 2: Climate-weighted high-altitude wind-combed crystalline cirrus (hardware 3D tex).
  let cirrusW = regimeA.w;
  if (cirrusW > 0.08 && trans > 0.04) {
    let tCirrus = intersectCloudShell(elev, rShellKm, 7.6);
    let cirPos = ray * tCirrus + camOff * 0.42 + vec3<f32>(-windDriftKm.x * 1.35, 0.0, windDriftKm.y * 1.35);
    // Rotate into wind-aligned frame for authentic mares'-tails & ice-crystal streaks.
    let along = dot(cirPos.xz, windEN);
    let crossW = cirPos.x * (-windEN.y) + cirPos.z * windEN.x;
    let cUvA = vec3<f32>(along * 0.028, 0.52, crossW * 0.13) + seedOff * 2.1;
    let cShape = textureSampleLevel(cloudShapeTex3D, cloudNoiseSampler, cUvA, 0.0);
    let cUvB = vec3<f32>(along * 0.056 + (cShape.a - 0.5) * 0.28, 0.35 + (cShape.g - 0.5) * 0.2, crossW * 0.24) + seedOff * 3.3;
    let cDet = textureSampleLevel(cloudDetailTex3D, cloudNoiseSampler, cUvB, 0.0);
    let cirSig = cShape.r * 0.52 + cDet.r * 0.30 + cDet.g * 0.18;
    let cirCov = clamp(localCov * (0.45 + cirrusW * 0.72), 0.0, 0.96);
    let cirThresh = mix(0.74, 0.34, cirCov);
    let cirAlpha = smoothstep(cirThresh, cirThresh + 0.16, cirSig)
      * clamp(0.18 + cirrusW * 0.42, 0.0, 0.72) * covFade * trans;
    let cirCol = mix(cloudRgb * sunLitCol * 1.24, sunsetUnderCol * cloudRgb, twilight * 0.72)
      + starSoft * silverRim * 0.48 * (dayFactor + twilight) * sunTrans;
    accLight = accLight + cirCol * cirAlpha;
    trans = trans * (1.0 - cirAlpha);
  }

  // Fast 4-tap crepuscular god-ray shafts using hardware shape texture lookups.
  var godRays = vec3<f32>(0.0);
  if (isHighQual && mu > 0.32 && (dayFactor + twilight) > 0.05 && cloudCov > 0.06 && elev > 0.015 && elev < 0.72) {
    let shaftMask = pow(max(1e-5, smoothstep(0.32, 0.985, mu)), 3.6) * smoothstep(0.015, 0.14, elev) * (1.0 - smoothstep(0.42, 0.72, elev));
    let tShaftBase = intersectCloudShell(max(0.06, elev), rShellKm, baseAltKm + 0.35);
    var openSum: f32 = 0.0;
    for (var k: i32 = 0; k < 4; k = k + 1) {
      let kt = (f32(k) + jitter) / 4.0;
      let shaftDir = normalize(mix(ray, L, kt * 0.58));
      let pShaft = shaftDir * min(34.0, tShaftBase * (0.65 + kt * 0.55)) + camOff;
      openSum = openSum + exp(-sampleVolCloudDensity(pShaft, 20.0, 0.28 + kt * 0.30, localCov, windEN, windStr, regimeA, regimeB, seedOff, timeSec, false) * 2.4);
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
