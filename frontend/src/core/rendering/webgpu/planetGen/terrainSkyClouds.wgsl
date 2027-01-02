// Zook Astro — Stage 5 Thermodynamic & Living-Motion Volumetric Sky Clouds (WGSL)
// `@group(2)`: shape3D (96³), detail3D (64³), curl3D (32³), weather2D (512²), sampler.

@group(2) @binding(0) var cloudShapeTex3D: texture_3d<f32>;
@group(2) @binding(1) var cloudDetailTex3D: texture_3d<f32>;
@group(2) @binding(2) var cloudCurlTex3D: texture_3d<f32>;
@group(2) @binding(3) var cloudWeatherTex2D: texture_2d<f32>;
@group(2) @binding(4) var cloudNoiseSampler: sampler;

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

fn rot2D(v: vec2<f32>, ang: f32) -> vec2<f32> {
  let ca = cos(ang);
  let sa = sin(ang);
  return vec2<f32>(v.x * ca - v.y * sa, v.x * sa + v.y * ca);
}

// Flat LCL condensation base blending stratus shelf (0), cumulus dome (0.5) & anvil (1.0).
fn evalCloudHeightGrad(hFrac: f32, cType: f32) -> f32 {
  let stratusG = smoothstep(0.0, 0.09, hFrac) * (1.0 - smoothstep(0.22, 0.42, hFrac));
  let cumulusG = smoothstep(0.0, 0.09, hFrac) * (1.0 - smoothstep(0.46, 0.80, hFrac));
  let anvilG = smoothstep(0.0, 0.08, hFrac) * (1.0 - smoothstep(0.76, 0.99, hFrac));
  let loBlend = mix(stratusG, cumulusG, clamp(cType * 2.0, 0.0, 1.0));
  return mix(loBlend, anvilG, clamp(cType * 2.0 - 1.0, 0.0, 1.0));
}

// Dual-phase 44 km mesoscale 2D weather map with organic condensation/dissolution morphing.
fn sampleWeatherMap2D(
  pXzKm: vec2<f32>,
  windEN: vec2<f32>,
  windDriftKm: vec2<f32>,
  eddyStr: f32,
  seedOff: vec3<f32>,
  timeSec: f32
) -> vec4<f32> {
  let wUvA = pXzKm / 44.0 + vec2<f32>(-windDriftKm.x, windDriftKm.y) * (0.55 / 44.0) + seedOff.xz;
  let wUvB = pXzKm / 39.0 + vec2<f32>(-windDriftKm.x, windDriftKm.y) * (0.38 / 39.0)
    + vec2<f32>(0.41, -0.27) + vec2<f32>(windEN.y, windEN.x) * (timeSec * 0.000055) + seedOff.zx;
  let wA = textureSampleLevel(cloudWeatherTex2D, cloudNoiseSampler, wUvA, 0.0);
  let wB = textureSampleLevel(cloudWeatherTex2D, cloudNoiseSampler, wUvB, 0.0);
  let phaseW = 0.5 + 0.5 * sin(timeSec * (0.0048 + eddyStr * 0.0055) + wA.b * 6.28318 + wB.a * 3.14159);
  let covField = mix(wA.r, wB.g, phaseW) * 0.72 + max(wA.r, wB.g) * 0.28;
  let topMod = mix(wA.b, wB.b, phaseW);
  let typeBias = mix(wA.b, wB.a, phaseW * 0.5);
  let cirrusMask = mix(wA.a, wB.a, phaseW);
  return vec4<f32>(covField, topMod, typeBias, cirrusMask);
}

// Living volumetric cloud density with Ekman shear, 3D curl eddies, thermal boiling & ice glaciation.
fn sampleVolCloudDensity(
  pKm: vec3<f32>,
  horizDistKm: f32,
  hFrac: f32,
  localCov: f32,
  windEN: vec2<f32>,
  windDriftKm: vec2<f32>,
  windStr: f32,
  regimeA: vec4<f32>,
  regimeB: vec4<f32>,
  regimeC: vec4<f32>,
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
  let iceFrac = regimeC.x;
  let updraftSpeed = regimeC.y;
  let eddyStr = regimeC.z;
  let windShearRad = regimeC.w;

  // Ekman spiral altitude-rotated wind shear tilts & twists upper cloud decks naturally.
  let windAltEN = rot2D(windEN, hFrac * windShearRad);
  let shearKm = vec3<f32>(windAltEN.x, 0.0, -windAltEN.y) * hFrac * (0.50 + windStr * 1.45);
  let pS = pKm + shearKm;

  // Mesoscale 2D weather map breaks up polka-dot repetition into wide cohesive streets & corridors.
  let wMap = sampleWeatherMap2D(pS.xz, windEN, windDriftKm, eddyStr, seedOff, timeSec);
  let covScale = clamp(0.02 + 1.02 * max(cumW, stratW) + 0.24 * anvilW, 0.0, 1.25);
  let effCov = clamp(localCov * covScale * mix(0.28, 1.55, wMap.x), 0.0, 0.99);
  if (effCov <= 0.015) {
    return 0.0;
  }

  let baseType = (cumW * 0.50 + anvilW * 0.95) / max(cumW + stratW + anvilW, 0.08);
  let cType = clamp(mix(baseType, wMap.z, 0.42), 0.0, 1.0);
  let hFracEff = clamp(hFrac / mix(0.62, 1.12, wMap.y), 0.0, 1.0);
  let heightGrad = evalCloudHeightGrad(hFracEff, cType);
  if (heightGrad <= 0.002) {
    return 0.0;
  }

  // Fast coarse/sun path skips curl lookup (~65% fewer texture fetches, big FPS win).
  var curlMacro = vec3<f32>(0.0);
  if (detailed) {
    let curlMacroUv = vec3<f32>(pS.x / 10.5, hFrac * 0.85, pS.z / 10.5)
      + vec3<f32>(windEN.y, 0.14, windEN.x) * (timeSec * (0.0011 + eddyStr * 0.0016)) + seedOff;
    curlMacro = textureSampleLevel(cloudCurlTex3D, cloudNoiseSampler, curlMacroUv, 0.0).xyz * 2.0 - 1.0;
  }
  let boilShiftY = -updraftSpeed * (timeSec * 0.015) * (1.0 - iceFrac * 0.75);

  // Local ice glaciation (cold worlds or freezing tops of tall cumulonimbus anvils).
  let localIce = clamp(iceFrac + smoothstep(0.66, 0.96, hFracEff) * anvilW * 0.75, 0.0, 1.0);
  let alongS = dot(pS.xz, windAltEN);
  let crossS = pS.x * (-windAltEN.y) + pS.z * windAltEN.x;
  let iceStretch = mix(1.0, 0.46, localIce * 0.82);
  let pShapeXZ = windAltEN * (alongS * iceStretch) + vec2<f32>(-windAltEN.y, windAltEN.x) * crossS;

  let shapeUv = vec3<f32>(
    pShapeXZ.x / 7.8,
    clamp(hFracEff * 0.85 + boilShiftY * 0.35, -100.0, 100.0),
    pShapeXZ.y / 7.8
  ) + curlMacro * (eddyStr * (0.032 + 0.055 * hFracEff)) + seedOff;
  let shapeS = textureSampleLevel(cloudShapeTex3D, cloudNoiseSampler, shapeUv, 0.0);

  let lfFbm = shapeS.g * 0.625 + shapeS.b * 0.25 + shapeS.a * 0.125;
  let baseRaw = clamp(cloudRemap(shapeS.r, (1.0 - lfFbm) * 0.40, 1.0, 0.0, 1.0), 0.0, 1.0);
  let baseCloud = baseRaw * heightGrad;

  let shroudT = smoothstep(0.88, 0.97, localCov);
  let covThresh = mix(mix(0.72, 0.14, effCov), 0.04, shroudT);
  let covCloud = clamp(cloudRemap(baseCloud, covThresh, 1.0, 0.0, 1.0), 0.0, 1.0);
  if (covCloud <= 0.003) {
    return 0.0;
  }

  if (!detailed) {
    return covCloud * mix(2.05, 3.05, effCov);
  }

  // High-res 64³ Worley cauliflower detail + gentle micro-curl roiling along crisp rims.
  let detailLod = 1.0 - smoothstep(20.0, 44.0, horizDistKm);
  let curlMicroUv = vec3<f32>(pS.x / 3.8, hFrac * 1.4, pS.z / 3.8)
    + vec3<f32>(-windEN.x * 0.008, -updraftSpeed * 0.015, windEN.y * 0.008) * timeSec + seedOff * 1.9;
  let curlMicro = textureSampleLevel(cloudCurlTex3D, cloudNoiseSampler, curlMicroUv, 0.0).xyz * 2.0 - 1.0;

  let detPeriod = 1.05 / max(turbScale, 0.65);
  let detUv = vec3<f32>(
    pShapeXZ.x / detPeriod,
    hFrac * 2.6 + boilShiftY * 1.15,
    pShapeXZ.y / detPeriod
  ) + curlMicro * (eddyStr * (0.045 + 0.075 * hFracEff)) + seedOff * 1.7;
  let detW = textureSampleLevel(cloudDetailTex3D, cloudNoiseSampler, detUv, 0.0);

  var hfWorley = detW.r * 0.625 + detW.g * 0.25 + detW.b * 0.125;
  if (detailLod > 0.08 && localIce < 0.85) {
    let detHi = textureSampleLevel(
      cloudDetailTex3D,
      cloudNoiseSampler,
      detUv * 2.35 + curlMicro * 0.08 + seedOff * 0.7,
      0.0
    );
    let hfHi = detHi.r * 0.65 + detHi.b * 0.35;
    hfWorley = mix(hfWorley, hfWorley * 0.60 + hfHi * 0.40, detailLod);
  }

  // Direct crevice erosion avoids `mix(hf, 1-hf, 0.5) = 0.5` detail cancellation on cloud bases.
  let hfField = mix(hfWorley, detW.a * 0.72 + detW.r * 0.28, localIce * 0.80);
  let crevice = 1.0 - hfField;
  let liqErodeBoost = mix(1.38, 1.0, localIce);
  let erodeAmt = clamp(crevice * erosionStr * liqErodeBoost * mix(0.40, 0.92, smoothstep(0.0, 0.65, hFracEff)) * mix(0.45, 1.0, detailLod), 0.0, 0.86);
  let eroded = clamp(cloudRemap(covCloud, erodeAmt, 1.0, 0.0, 1.0), 0.0, 1.0);
  let edgeCurve = mix(smoothstep(0.03, 0.16, eroded), smoothstep(0.02, 0.48, eroded), localIce * 0.78);
  return edgeCurve * mix(2.85, 4.10, effCov) * mix(1.0, 0.56, localIce * 0.65);
}

// Fast 6-step exponential shape-only sun-march using exact curved-planet altitude.
fn marchCloudSunTau(
  samplePos: vec3<f32>,
  pRayBase: vec3<f32>,
  rShellKm: f32,
  L: vec3<f32>,
  localCov: f32,
  windEN: vec2<f32>,
  windDriftKm: vec2<f32>,
  windStr: f32,
  regimeA: vec4<f32>,
  regimeB: vec4<f32>,
  regimeC: vec4<f32>,
  seedOff: vec3<f32>,
  timeSec: f32
) -> f32 {
  var stepKm = array<f32, 6>(0.16, 0.38, 0.78, 1.45, 2.45, 4.00);
  var stepW = array<f32, 6>(0.22, 0.30, 0.42, 0.56, 0.72, 0.92);
  let baseAltKm = regimeB.x;
  let invThick = 1.0 / max(0.8, regimeB.y - baseAltKm);
  var tau: f32 = 0.0;
  for (var j: i32 = 0; j < 6; j = j + 1) {
    let distKm = stepKm[j];
    let pS = pRayBase + L * distKm;
    let altKm = length(vec3<f32>(pS.x, pS.y + rShellKm, pS.z)) - rShellKm;
    let shH = (altKm - baseAltKm) * invThick;
    if (shH > 1.04 || shH < -0.04) {
      break;
    }
    tau = tau + sampleVolCloudDensity(
      samplePos + L * distKm, 20.0, clamp(shH, 0.0, 1.0), localCov,
      windEN, windDriftKm, windStr, regimeA, regimeB, regimeC, seedOff, timeSec, false
    ) * stepW[j];
  }
  return tau;
}

// Full climate-adaptive 2-layer volumetric clouds + curved mares'-tail cirrus + god-rays in linear HDR.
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
  regimeB: vec4<f32>,
  regimeC: vec4<f32>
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
  let windDriftKm = windEN * (timeSec * (0.0022 + windStr * 0.0075));
  let camOff = vec3<f32>(camEastKm * 0.15 - windDriftKm.x, 0.0, camNorthKm * 0.15 + windDriftKm.y);
  let seedOff = vec3<f32>(
    fract(f32(seed) * 0.0173),
    fract(f32(seed) * 0.0317),
    fract(f32(seed) * 0.0251)
  );

  let dualHg = mix(skyHgPhase(cosAng, 0.74), skyHgPhase(cosAng, -0.26), 0.28);
  let silverRim = pow(mu, 16.0) * 1.75 + skyHgPhase(cosAng, 0.80) * 0.34;
  let hazyHorizon = mix(skyHorizonRgb, atmoRgb, 0.28) * (0.22 + 0.78 * dayFactor)
    + vec3<f32>(0.65, 0.28, 0.14) * twilight * 0.45;

  let sunLitCol = mix(
    vec3<f32>(0.10, 0.14, 0.24),
    mix(vec3<f32>(1.95, 0.82, 0.32) * starSoft, starSoft * 2.20, dayFactor),
    max(dayFactor, twilight * 0.90)
  ) * sunTrans;
  let sunsetUnderCol = mix(vec3<f32>(1.50, 0.30, 0.20), vec3<f32>(2.25, 0.94, 0.32), smoothstep(0.0, 0.85, mu)) * starSoft;
  let shadowBaseCol = mix(
    vec3<f32>(0.016, 0.026, 0.058),
    mix(skyZenithRgb * 0.36, vec3<f32>(0.042, 0.075, 0.16), 0.52),
    max(dayFactor, twilight * 0.50)
  );

  let baseAltKm = regimeB.x;
  let topAltKm = regimeB.y;
  let thickKm = max(0.8, topAltKm - baseAltKm);
  let tEnter = intersectCloudShell(elev, rShellKm, baseAltKm);
  let tExit = intersectCloudShell(elev, rShellKm, topAltKm);
  let tEnd = min(tExit, tEnter + 52.0);
  let marchSpan = max(0.4, tEnd - tEnter);

  let pMid = ray * (tEnter + 0.42 * min(marchSpan, 40.0));
  let cloudDir = normalize(anchorDir * rShellKm + eastDir * pMid.x - northDir * pMid.z);
  let fieldVal = samplePlanetCloudField(cloudDir, planet);
  let shroudW = smoothstep(0.91, 0.98, cloudCov);
  let localCov = clamp(mix(cloudCov, fieldVal * 1.12 * cloudCov, 0.32), 0.0, mix(0.88, 1.0, shroudW));
  let covFade = smoothstep(0.015, 0.12, localCov);

  var trans: f32 = 1.0;
  var accLight = vec3<f32>(0.0);
  let jitter = skyIgn(pix);
  let isHighQual = cloudQual >= 1.5;

  // Layer 1: Exact spherical altitude + 2-tier adaptive 36-step raymarch + Frostbite integration.
  if (localCov > 0.015 && max(regimeA.x, max(regimeA.y, regimeA.z)) > 0.055) {
    let maxSteps: i32 = select(16, 36, isHighQual);
    let baseDt = clamp(marchSpan / f32(maxSteps), 0.09, 0.82);
    var tCur: f32 = tEnter + jitter * min(baseDt, 0.22);
    var inCloud = false;
    var zeroStreak: i32 = 0;
    let aerialSigma = 0.006 + 0.009 * atmoDensity;

    for (var i: i32 = 0; i < 36; i = i + 1) {
      if (i >= maxSteps || tCur >= tEnd || trans < 0.018) {
        break;
      }
      let pRay = ray * tCur;
      let altKm = length(vec3<f32>(pRay.x, pRay.y + rShellKm, pRay.z)) - rShellKm;
      if (altKm > topAltKm + 0.04 && tCur > tEnter + 0.2) {
        break;
      }
      let hFrac = (altKm - baseAltKm) / thickKm;
      let coarseDt = baseDt * (1.0 + 0.044 * (tCur - tEnter));
      let fineDt = coarseDt * 0.58;
      let horizDistKm = length(pRay.xz);
      let samplePos = pRay + camOff;

      let coarse = sampleVolCloudDensity(
        samplePos, horizDistKm, hFrac, localCov, windEN, windDriftKm, windStr,
        regimeA, regimeB, regimeC, seedOff, timeSec, false
      );
      if (coarse > 0.003) {
        if (!inCloud && isHighQual && tCur > tEnter + fineDt) {
          tCur = max(tEnter, tCur - coarseDt * 0.45);
          inCloud = true;
          zeroStreak = 0;
          continue;
        }
        inCloud = true;
        zeroStreak = 0;
        let dens = select(
          coarse,
          sampleVolCloudDensity(
            samplePos, horizDistKm, hFrac, localCov, windEN, windDriftKm, windStr,
            regimeA, regimeB, regimeC, seedOff, timeSec, true
          ),
          isHighQual
        );
        let curDt = select(coarseDt, fineDt, isHighQual);
        if (dens > 0.006) {
          let tau = marchCloudSunTau(
            samplePos, pRay, rShellKm, L, localCov, windEN, windDriftKm, windStr,
            regimeA, regimeB, regimeC, seedOff, timeSec
          );
          // High-contrast 3-octave Frostbite multi-scattering + Beers-powder relief.
          let directTerm = exp(-tau * 2.25) * dualHg * 0.92;
          let midTerm = exp(-tau * 0.68) * mix(dualHg, 1.0, 0.42) * 0.36;
          let deepTerm = exp(-tau * 0.22) * 0.16;
          let ms = directTerm + midTerm + deepTerm;
          let powder = mix(1.0, 1.0 - exp(-tau * 2.8) * 0.52, clamp(1.0 - mu * 0.65, 0.18, 1.0));
          let baseAo = mix(0.40, 1.0, smoothstep(0.0, 0.44, hFrac));
          let litFactor = clamp(ms * powder * baseAo + smoothstep(0.18, 0.88, hFrac) * 0.10, 0.0, 1.55);

          let zenAmb = skyZenithRgb * mix(0.22, 0.72, smoothstep(0.06, 0.82, hFrac)) * max(dayFactor, twilight * 0.5);
          let baseLit = mix(shadowBaseCol + zenAmb * 0.22, cloudRgb * sunLitCol * mix(0.86, 1.48, hFrac), litFactor);
          let underMask = (1.0 - smoothstep(0.16, 0.76, hFrac)) * 0.68 + exp(-tau * 0.58) * 0.48;
          var stepCol = mix(baseLit, sunsetUnderCol * cloudRgb, twilight * clamp(underMask * 0.86, 0.0, 0.88));
          let edgeTrans = exp(-tau * 0.62) * (0.45 + 0.55 * (1.0 - min(dens, 1.8) * 0.42));
          let rimTint = mix(starSoft * 1.42, vec3<f32>(2.15, 0.96, 0.42) * starSoft, twilight * 0.80);
          stepCol = stepCol + rimTint * silverRim * edgeTrans * (dayFactor * 0.55 + twilight * 1.12) * sunTrans;
          stepCol = stepCol + evalCompanionCloudBoost(ray, envU.star2Dir, envU.star2Col, edgeTrans);
          stepCol = stepCol + evalCompanionCloudBoost(ray, envU.star3Dir, envU.star3Col, edgeTrans);

          // Gentle exponential aerial perspective (keeps mid-sky clouds vivid snow-white).
          let aerialT = exp(-tCur * aerialSigma);
          stepCol = mix(hazyHorizon, stepCol, aerialT);

          // Frostbite energy-conserving analytical step integral.
          let densityScale = 1.05 * (2.6 / max(thickKm, 1.2)) * (1.0 - smoothstep(34.0, 50.0, tCur));
          let sigmaT = dens * densityScale * covFade;
          let stepTrans = exp(-sigmaT * curDt);
          accLight = accLight + trans * stepCol * (1.0 - stepTrans);
          trans = trans * stepTrans;
        }
        tCur = tCur + curDt;
      } else {
        zeroStreak = zeroStreak + 1;
        if (zeroStreak >= 2) {
          inCloud = false;
        }
        tCur = tCur + select(coarseDt * 1.65, fineDt, inCloud);
      }
    }
  }

  // Layer 2: Soft feathery jet-stream cirrus veils & broad mares'-tails (zero kinking/worms).
  let cirrusW = regimeA.w;
  if (cirrusW > 0.08 && trans > 0.04) {
    let tCirrus = intersectCloudShell(elev, rShellKm, 7.8);
    let cirPos = ray * tCirrus + camOff * 0.36 + vec3<f32>(-windDriftKm.x * 1.25, 0.0, windDriftKm.y * 1.25);
    let jetBand = textureSampleLevel(
      cloudWeatherTex2D,
      cloudNoiseSampler,
      cirPos.xz / 68.0 + seedOff.zx * 1.3,
      0.0
    ).a;
    let cirCurlA = textureSampleLevel(
      cloudCurlTex3D,
      cloudNoiseSampler,
      vec3<f32>(cirPos.x / 28.0, 0.35, cirPos.z / 28.0)
        + vec3<f32>(windEN.y, 0.04, windEN.x) * (timeSec * 0.0006) + seedOff * 1.4,
      0.0
    ).xy * 2.0 - 1.0;
    let cirCurlB = textureSampleLevel(
      cloudCurlTex3D,
      cloudNoiseSampler,
      vec3<f32>(cirPos.x / 12.0, 0.62, cirPos.z / 12.0)
        + vec3<f32>(-windEN.x, 0.06, windEN.y) * (timeSec * 0.0011) + seedOff * 2.7,
      0.0
    ).xy * 2.0 - 1.0;
    let warpedCir = cirPos.xz + cirCurlA * 1.45 + cirCurlB * 0.35;
    let along = dot(warpedCir, windEN);
    let crossW = warpedCir.x * (-windEN.y) + warpedCir.y * windEN.x;
    let cUvA = vec3<f32>(along * 0.014, 0.52, crossW * 0.042) + seedOff * 2.1;
    let cShape = textureSampleLevel(cloudShapeTex3D, cloudNoiseSampler, cUvA, 0.0);
    let cUvB = vec3<f32>(along * 0.032 + (cShape.a - 0.5) * 0.14, 0.35, crossW * 0.085) + seedOff * 3.3;
    let cDet = textureSampleLevel(cloudDetailTex3D, cloudNoiseSampler, cUvB, 0.0);
    let cirSig = (cShape.r * 0.56 + cDet.a * 0.34 + cDet.r * 0.10) * mix(0.68, 1.22, jetBand);
    let cirCov = clamp(localCov * (0.48 + cirrusW * 0.72), 0.0, 0.96);
    let cirThresh = mix(0.66, 0.28, cirCov);
    let cirAerial = exp(-tCirrus * (0.008 + 0.010 * atmoDensity));
    let cirFeather = mix(0.45, 1.0, cDet.a);
    let cirAlpha = smoothstep(cirThresh, cirThresh + 0.32, cirSig) * cirFeather
      * clamp(0.12 + cirrusW * 0.32, 0.0, 0.52) * covFade * smoothstep(0.014, 0.11, elev) * trans;
    let cirLit = mix(cloudRgb * sunLitCol * 1.16, sunsetUnderCol * cloudRgb, twilight * 0.72)
      + starSoft * silverRim * 0.26 * (dayFactor + twilight) * sunTrans;
    let cirCol = mix(hazyHorizon, cirLit, cirAerial);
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
      openSum = openSum + exp(-sampleVolCloudDensity(
        pShaft, 20.0, 0.28 + kt * 0.30, localCov, windEN, windDriftKm, windStr,
        regimeA, regimeB, regimeC, seedOff, timeSec, false
      ) * 2.4);
    }
    let breakContrast = smoothstep(0.10, 0.58, localCov) * (1.0 - smoothstep(0.84, 1.0, localCov) * 0.65);
    let shaftTint = mix(starSoft * vec3<f32>(1.15, 1.05, 0.92), vec3<f32>(1.85, 0.88, 0.42) * starSoft, twilight * 0.82);
    godRays = shaftTint * shaftMask * (openSum * 0.25) * breakContrast * (0.22 + 0.30 * atmoDensity) * (dayFactor * 0.85 + twilight * 1.15);
  }

  let finalAlpha = clamp((1.0 - trans) * smoothstep(0.008, 0.12, elev), 0.0, 0.98);
  if (finalAlpha > 0.001) {
    res.rgb = accLight / max(1.0 - trans, 1e-4);
    res.alpha = finalAlpha;
  }
  res.godRays = godRays;
  res.trans = trans;
  return res;
}
