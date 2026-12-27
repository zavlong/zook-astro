// Zook Astro — Stage 5 True 3D Depth-Aware Volumetric Cloud Raymarch & Bilateral Upsample (WGSL)
//
// Concatenated after `samplePlanet.wgsl`, `planetCellNoise.wgsl`, and `terrainCloudField.wgsl`.
// - Entry point `vs_cloud_quad`: fullscreen triangle at Reverse-Z infinite far plane.
// - Entry point `fs_cloud_march`: offscreen `rgba16float` volumetric raymarch (0.5x / 0.75x / 1.0x)
//   with cancellation-free spherical shell intersection (works below, inside, and above clouds,
//   including 2-interval far-limb views), Reverse-Z `depthTex` + analytical ocean sphere occlusion,
//   IGN ray-start jitter, Beer-Lambert + powder sugar edge effect, 3–6 step sun light-march,
//   dual-lobe Henyey-Greenstein phase, multi-scattering sky/ground bounce, wispy cirrus shell,
//   and sky-dome-matched atmospheric aerial perspective. Outputs premultiplied RGBA.
//   FXC/Tint compile-time safe: unified pass/step loop keeps `sampleVolumetricCloudMacroField`
//   at EXACTLY 1 call site in the entire shader and delegates density/light-march taps to
//   `evalVolumetricCloudDensityFromBase` (zero repeated Voronoi weather AST expansions).
// - Entry point `fs_cloud_composite`: full-res premultiplied-alpha depth-aware bilateral upsample.

struct CloudUniforms {
  // 0..63 (words 0..15)
  invViewProj: mat4x4<f32>,
  // 64..127 (words 16..31)
  planet: PlanetParams,
  // 128..143 (.xyz = anchorDir, .w = planetRadiusM)
  anchorDir: vec4<f32>,
  // 144..159 (.xyz = east, .w = camAltExactM)
  east: vec4<f32>,
  // 160..175 (.xyz = north, .w = nearM)
  north: vec4<f32>,
  // 176..191 (.xyz = tileRelCam, .w = timeSec)
  tileRelCam: vec4<f32>,
  // 192..207 (.xyz = camForwardLocal, .w = cloudCoverage)
  camForward: vec4<f32>,
  // 208..223 (.xyz = sunDirLocal, .w = surfacePressureBar)
  sunDir: vec4<f32>,
  // 224..239 (.rgb = cloudColor, .w = localPressureBar)
  cloudColor: vec4<f32>,
  // 240..255 (.rgb = atmoColor, .w = atmoOpacity)
  atmoColor: vec4<f32>,
  // 256..271 (.rgb = starColor, .w = hasLiquid)
  starColor: vec4<f32>,
  // 272..287 (.rgb = skyZenith, .w = isNoSurface)
  skyZenith: vec4<f32>,
  // 288..303 (.rgb = skyHorizon, .w = resolutionScale)
  skyHorizon: vec4<f32>,
  // 304..319 (.xyz = anchorCell, .w = marchSteps)
  anchorCell: vec4<i32>,
  // 320..335 (.xyz = anchorFrac, .w = lightSteps)
  anchorFrac: vec4<f32>,
  // 336..351 (.x = enableCirrus, .y = lowW, .z = lowH, .w = fullW)
  qualityDims: vec4<f32>,
  // 352..367 (.x = fullH, .yzw = reserved)
  viewportExtra: vec4<f32>,
};

@group(0) @binding(0) var<uniform> c: CloudUniforms;
@group(0) @binding(1) var depthTex: texture_depth_2d;
@group(0) @binding(2) var cloudTex: texture_2d<f32>;

struct CloudVSOut {
  @builtin(position) pos: vec4<f32>,
  @location(0) ndc: vec2<f32>,
};

@vertex
fn vs_cloud_quad(@builtin(vertex_index) vid: u32) -> CloudVSOut {
  var p = array<vec2<f32>, 3>(
    vec2<f32>(-1.0, -1.0),
    vec2<f32>( 3.0, -1.0),
    vec2<f32>(-1.0,  3.0)
  );
  var out: CloudVSOut;
  out.pos = vec4<f32>(p[vid], 0.0, 1.0);
  out.ndc = p[vid];
  return out;
}

struct VcSphereHit {
  hit: bool,
  t0: f32,
  t1: f32,
};

struct VcSlabIntervals {
  count: u32,
  t0Near: f32,
  t0Far: f32,
  t1Near: f32,
  t1Far: f32,
};

// Cancellation-free sphere intersection for |C + t*D|^2 = (R + hShell)^2 using
// factorized cTerm = (camAlt - hShell) * (2*R + camAlt + hShell) and stable quadratic roots.
fn vcIntersectSphere(b: f32, camAlt: f32, hShell: f32, R: f32) -> VcSphereHit {
  let cTerm = (camAlt - hShell) * (2.0 * R + camAlt + hShell);
  let disc = b * b - cTerm;
  if (disc < 0.0) {
    return VcSphereHit(false, 0.0, 0.0);
  }
  let s = sqrt(disc);
  let q = select(-b + s, -b - s, b >= 0.0);
  if (abs(q) < 1e-6) {
    return VcSphereHit(true, -s, s);
  }
  let r0 = q;
  let r1 = cTerm / q;
  return VcSphereHit(true, min(r0, r1), max(r0, r1));
}

// Solves 0, 1, or 2 clamped [tNear, tFar] ray intervals inside spherical shell [hBase, hTop]
// from any camera altitude (below cloud base, inside cloud deck, or above cloud top).
fn vcIntersectCloudSlab(
  b: f32,
  camAlt: f32,
  hBase: f32,
  hTop: f32,
  R: f32,
  tMax: f32
) -> VcSlabIntervals {
  var res = VcSlabIntervals(0u, 0.0, 0.0, 0.0, 0.0);
  if (hTop <= hBase + 1.0 || tMax <= 0.5) {
    return res;
  }

  let outHit = vcIntersectSphere(b, camAlt, hTop, R);
  if (!outHit.hit || outHit.t1 <= 0.0) {
    return res;
  }
  let inHit = vcIntersectSphere(b, camAlt, hBase, R);

  var rawA0: f32 = 0.0;
  var rawB0: f32 = outHit.t1;
  var rawA1: f32 = 0.0;
  var rawB1: f32 = 0.0;
  var hasSecond: bool = false;

  if (camAlt < hBase) {
    rawA0 = max(0.0, inHit.t1);
  } else {
    rawA0 = select(max(0.0, outHit.t0), 0.0, camAlt <= hTop);
    if (inHit.hit && inHit.t0 > 0.0) {
      rawB0 = min(inHit.t0, outHit.t1);
      if (inHit.t1 < outHit.t1) {
        rawA1 = inHit.t1;
        rawB1 = outHit.t1;
        hasSecond = true;
      }
    }
  }

  let cA0 = max(0.0, rawA0);
  let cB0 = min(tMax, rawB0);
  if (cB0 > cA0 + 0.5) {
    res.t0Near = cA0;
    res.t0Far = cB0;
    res.count = 1u;
  }

  if (hasSecond) {
    let cA1 = max(0.0, rawA1);
    let cB1 = min(tMax, rawB1);
    if (cB1 > cA1 + 0.5) {
      if (res.count == 0u) {
        res.t0Near = cA1;
        res.t0Far = cB1;
        res.count = 1u;
      } else {
        res.t1Near = cA1;
        res.t1Far = cB1;
        res.count = 2u;
      }
    }
  }
  return res;
}

// Cancellation-free spherical altitude (m) and unit planet direction from local anchor offsets.
fn vcSphereAltAndDir(
  dx: f32,
  dy: f32,
  dn: f32,
  anchorDir: vec3<f32>,
  east: vec3<f32>,
  north: vec3<f32>,
  R: f32
) -> vec4<f32> {
  let rHorizSq = dx * dx + dn * dn;
  let rSum = sqrt((R + dy) * (R + dy) + rHorizSq) + R;
  let altM = (rHorizSq + dy * (2.0 * R + dy)) / max(rSum, 1.0);
  let invR = 1.0 / max(R, 1000.0);
  let dir3D = normalize(anchorDir * (1.0 + dy * invR) + (east * dx + north * dn) * invR);
  return vec4<f32>(dir3D, altM);
}

// Reconstruct linear ray distance (m) from Reverse-Z depth32float (clear 0.0, near -> 1.0).
fn vcReconstructSceneDist(
  rawD: f32,
  nearM: f32,
  rayDir: vec3<f32>,
  camForward: vec3<f32>
) -> f32 {
  if (rawD <= 1e-7) {
    return 1e9;
  }
  let viewZ = nearM / rawD;
  return viewZ / max(dot(rayDir, camForward), 1e-4);
}

// Maps an offscreen low-res pixel coordinate deterministically to its matched full-res depth pixel.
fn vcFullCoordFromLow(pLow: vec2<i32>, lowDims: vec2<i32>, fullDims: vec2<i32>) -> vec2<i32> {
  let uv = (vec2<f32>(pLow) + vec2<f32>(0.5)) / max(vec2<f32>(lowDims), vec2<f32>(1.0));
  let fc = vec2<i32>(floor(uv * vec2<f32>(fullDims)));
  return clamp(fc, vec2<i32>(0), fullDims - vec2<i32>(1));
}

// Spatially uniform, temporally stable Interleaved Gradient Noise (IGN) ray-start jitter.
fn vcIgnJitter(pixel: vec2<f32>) -> f32 {
  return fract(52.9829189 * fract(dot(pixel, vec2<f32>(0.06711056, 0.00583715))));
}

// Normalized Henyey-Greenstein phase function (isotropic = 1.0).
fn vcHgNorm(cosTheta: f32, g: f32) -> f32 {
  let g2 = g * g;
  let denom = max(1e-3, 1.0 + g2 - 2.0 * g * cosTheta);
  return (1.0 - g2) / (denom * sqrt(denom));
}

// Dual-lobe Henyey-Greenstein scattering: bright silver lining toward star + soft back-scatter.
fn vcDualHgPhase(cosTheta: f32) -> f32 {
  let fwd = vcHgNorm(cosTheta, 0.68);
  let back = vcHgNorm(cosTheta, -0.26);
  return clamp(mix(back, fwd, 0.72), 0.35, 3.8);
}

// Atmospheric sky horizon haze color matching `terrainSkyDome.wgsl`.
fn vcHorizonHazeColor(dayFactor: f32, twilight: f32, atmoDensity: f32) -> vec3<f32> {
  let dayHorizon = mix(c.skyHorizon.rgb, c.atmoColor.rgb, 0.25 + 0.20 * atmoDensity);
  let duskHorizon = mix(
    vec3<f32>(0.92, 0.44, 0.22),
    c.atmoColor.rgb * vec3<f32>(1.15, 0.72, 0.48),
    0.35
  );
  return mix(
    mix(vec3<f32>(0.045, 0.068, 0.12), duskHorizon, twilight * 0.78),
    dayHorizon,
    dayFactor
  );
}

@fragment
fn fs_cloud_march(in: CloudVSOut) -> @location(0) vec4<f32> {
  // Singularity-free Reverse-Z infinite-far ray unprojection
  let pNear = c.invViewProj * vec4<f32>(in.ndc, 1.0, 1.0);
  let pMid = c.invViewProj * vec4<f32>(in.ndc, 0.5, 1.0);
  let ray = normalize((pMid.xyz / pMid.w) - (pNear.xyz / pNear.w));

  let surfPressure = max(0.0, c.sunDir.w);
  let isNoSurf = c.skyZenith.w;
  let cloudBounds = computeCloudShellBoundsM(c.planet, surfPressure, isNoSurf);
  let hBase = cloudBounds.x;
  let hTop = cloudBounds.y;
  let cirrusAltM = cloudBounds.z;
  let densityScale = cloudBounds.w;
  let cloudCov = clamp(c.camForward.w, 0.0, 1.0);
  if (hTop <= hBase + 1.0 || densityScale <= 0.001 || cloudCov <= 0.005) {
    return vec4<f32>(0.0);
  }

  let R = max(c.anchorDir.w, 1000.0);
  let camAlt = c.east.w;
  let nearM = max(c.north.w, 0.05);

  // Sample Reverse-Z depth texture at matched full-res pixel coordinate
  let fullDims = vec2<i32>(textureDimensions(depthTex));
  let lowDims = vec2<i32>(max(1, i32(c.qualityDims.y + 0.5)), max(1, i32(c.qualityDims.z + 0.5)));
  let pLow = clamp(vec2<i32>(in.pos.xy), vec2<i32>(0), lowDims - vec2<i32>(1));
  let pFull = vcFullCoordFromLow(pLow, lowDims, fullDims);
  let rawD = textureLoad(depthTex, pFull, 0);
  let tSceneDepth = vcReconstructSceneDist(rawD, nearM, ray, normalize(c.camForward.xyz));

  // Cancellation-free radial dot product b = dot(C_minus_O, ray)
  let b = R * ray.y + dot(-c.tileRelCam.xyz, ray);

  // Analytical ocean / planet limb occlusion (Pass 2 analytical water does not write depthTex)
  var tOcclude: f32 = tSceneDepth;
  let hasLiquidOcean = c.starColor.w > 0.5 && c.planet.seaLevel > 0.001 && isNoSurf < 0.5;
  if (hasLiquidOcean) {
    if (camAlt > 0.0) {
      let seaHit = vcIntersectSphere(b, camAlt, 0.0, R);
      if (seaHit.hit && seaHit.t0 > 0.0) {
        tOcclude = min(tOcclude, seaHit.t0);
      }
    }
  } else if (isNoSurf < 0.5 && camAlt > -16000.0) {
    let coreHit = vcIntersectSphere(b, camAlt, -16000.0, R);
    if (coreHit.hit && coreHit.t0 > 0.0) {
      tOcclude = min(tOcclude, coreHit.t0);
    }
  }

  // Horizon distance cap scaled cleanly to planetary curvature
  let maxCloudDist = clamp(sqrt(2.0 * R * max(hTop, 4000.0)) * 1.45, 90000.0, 260000.0);
  let tMaxCumulus = min(tOcclude, maxCloudDist);
  let slab = vcIntersectCloudSlab(b, camAlt, hBase, hTop, R, tMaxCumulus);

  let enableCirrus = c.qualityDims.x > 0.5 && cirrusAltM > hTop + 200.0;
  var tCirrus: f32 = -1.0;
  let maxCirDist = clamp(sqrt(2.0 * R * max(cirrusAltM, 8000.0)) * 1.45, 110000.0, 320000.0);
  if (enableCirrus) {
    let cirHit = vcIntersectSphere(b, camAlt, cirrusAltM, R);
    if (cirHit.hit) {
      let tCand = select(cirHit.t0, cirHit.t1, camAlt < cirrusAltM);
      if (tCand > 0.5 && tCand < min(tOcclude, maxCirDist)) {
        tCirrus = tCand;
      }
    }
  }

  let hasCirrus = tCirrus > 0.0;
  if (slab.count == 0u && !hasCirrus) {
    return vec4<f32>(0.0);
  }

  // Shared lighting terms matched to `terrainSkyDome.wgsl`
  let L = normalize(c.sunDir.xyz);
  let mu = dot(ray, L);
  let phase = vcDualHgPhase(mu);
  let dayFactor = smoothstep(-0.18, 0.28, L.y);
  let twilight = smoothstep(-0.22, 0.04, L.y) * (1.0 - smoothstep(0.04, 0.34, L.y));
  let sunVis = smoothstep(-0.16, 0.14, L.y);

  let localP = max(0.0, c.cloudColor.w);
  let atmo = clamp(c.atmoColor.w, 0.0, 1.0);
  let atmoDensity =
    smoothstep(0.04, 1.0, localP) * 0.40 +
    clamp(log2(1.0 + localP) / 5.0, 0.0, 1.0) * 0.60;

  let starSoft = mix(vec3<f32>(1.0), c.starColor.rgb, 0.38);
  let twilightCol = mix(
    vec3<f32>(1.0, 0.50, 0.24),
    c.atmoColor.rgb * vec3<f32>(1.25, 0.70, 0.42),
    0.32
  );
  let sunCol = mix(twilightCol, starSoft * 1.32, dayFactor) * max(sunVis, twilight * 0.45);
  let skyAmbBase =
    mix(c.skyZenith.rgb * 0.68, c.skyHorizon.rgb * 0.88, 0.42) *
    (0.18 + 0.82 * max(dayFactor, twilight * 0.55)) *
    max(0.24, atmo);
  let nightAmb = vec3<f32>(0.032, 0.046, 0.082) * (1.0 - dayFactor);

  let slabThick = max(400.0, hTop - hBase);
  let invSlabThick = 1.0 / slabThick;
  let extCoeff = 0.0021 * clamp(densityScale, 0.35, 2.5);
  let totalSteps = max(8, c.anchorCell.w);
  let lightSteps = max(2, i32(c.anchorFrac.w + 0.5));
  let jitter = vcIgnJitter(in.pos.xy);
  let timeSec = c.tileRelCam.w;
  let aCell = c.anchorCell.xyz;
  let aFrac = c.anchorFrac.xyz;
  let hasSunLight = L.y > -0.18;
  let allowUltra = totalSteps >= 56;
  let sunStepBase = clamp(slabThick * 0.075, 85.0, 340.0);

  // Depth-ordered unified pass schedule:
  //   cirrusInFront -> [cirrus, slab0, (slab1)]
  //   otherwise     -> [slab0, (slab1), cirrus]
  // Keeps `samplePlanetCloudField` at literally 1 call site in the entire shader!
  let cirrusInFront = hasCirrus && (slab.count == 0u || tCirrus < slab.t0Near);
  let passCount = slab.count + select(0u, 1u, hasCirrus);
  let len0 = slab.t0Far - slab.t0Near;
  let len1 = slab.t1Far - slab.t1Near;
  let steps0 = select(
    totalSteps,
    max(6, i32(round(f32(totalSteps) * clamp(len0 / max(len0 + len1, 1.0), 0.25, 0.80)))),
    slab.count == 2u
  );
  let steps1 = max(4, totalSteps - steps0);

  var accLight = vec3<f32>(0.0);
  var accTrans: f32 = 1.0;
  var accWeightedT: f32 = 0.0;
  var accWeightSum: f32 = 0.0;

  for (var pIdx: u32 = 0u; pIdx < passCount; pIdx = pIdx + 1u) {
    if (accTrans < 0.015) {
      break;
    }
    let isCirrusPass = hasCirrus && select(pIdx == slab.count, pIdx == 0u, cirrusInFront);
    let slabIdx = select(pIdx, pIdx - 1u, cirrusInFront && pIdx > 0u);

    var tStart: f32 = tCirrus;
    var tEnd: f32 = tCirrus;
    var segSteps: i32 = 1;
    if (!isCirrusPass) {
      tStart = select(slab.t1Near, slab.t0Near, slabIdx == 0u);
      tEnd = select(slab.t1Far, slab.t0Far, slabIdx == 0u);
      segSteps = select(steps1, steps0, slabIdx == 0u);
    }
    let span = max(0.0, tEnd - tStart);
    let nearBias = select(
      (1.0 - smoothstep(0.0, 3200.0, tStart)) * smoothstep(10000.0, 32000.0, span) * 0.45,
      0.0,
      isCirrusPass
    );
    let invSteps = 1.0 / f32(max(1, segSteps));

    var tPrev = tStart;
    var cachedBaseField: f32 = 0.0;
    var hasBaseField: bool = false;

    for (var i: i32 = 0; i < segSteps; i = i + 1) {
      if (accTrans < 0.015) {
        break;
      }

      var tSample: f32 = tCirrus;
      var stepDt: f32 = 1.0;
      if (!isCirrusPass) {
        let uNext = f32(i + 1) * invSteps;
        let sNext = mix(uNext, uNext * uNext, nearBias);
        let tNext = min(tEnd, tStart + span * sNext);
        stepDt = tNext - tPrev;
        if (stepDt <= 0.05) {
          tPrev = tNext;
          continue;
        }
        tSample = tPrev + stepDt * jitter;
        tPrev = tNext;
      }

      let pAnchor = ray * tSample - c.tileRelCam.xyz;
      let dx = pAnchor.x;
      let dy = pAnchor.y;
      let dn = -pAnchor.z;
      let ad = vcSphereAltAndDir(dx, dy, dn, c.anchorDir.xyz, c.east.xyz, c.north.xyz, R);
      let altM = ad.w;
      if (!isCirrusPass && (altM < hBase - 25.0 || altM > hTop + 25.0)) {
        continue;
      }

      // Single `sampleVolumetricCloudMacroField` call site in the entire shader (refreshed every 4th step)
      if (isCirrusPass || !hasBaseField || (i & 3) == 0) {
        cachedBaseField = sampleVolumetricCloudMacroField(ad.xyz, timeSec, c.planet, isNoSurf);
        hasBaseField = true;
      }

      let localOffsetM = c.east.xyz * dx + c.north.xyz * dn + c.anchorDir.xyz * dy;

      if (isCirrusPass) {
        let cirCov = clamp(cachedBaseField * 1.35 * cloudCov, 0.0, 1.0);
        if (cirCov > 0.015) {
          let windDrift = c.east.xyz * (timeSec * 16.0) + c.north.xyz * (timeSec * 7.0);
          let cirOff = localOffsetM + windDrift;
          let cirSeed = c.planet.planetSeed + 4409u;
          let warp = fbm3DPlanetCell(aCell, aFrac, cirOff, 12u, cirSeed, 2u);
          let streakOff = cirOff + c.east.xyz * ((warp - 0.5) * 4200.0) + c.north.xyz * ((warp - 0.5) * 1400.0);
          let wispA = fbm3DPlanetCell(aCell, aFrac, streakOff, 11u, cirSeed + 317u, 3u);
          let wispB = ridgedFbm3DPlanetCell(aCell, aFrac, streakOff, 10u, cirSeed + 883u, 2u);
          let cirRaw = wispA * 0.62 + wispB * 0.38;
          let thresh = mix(0.73, 0.36, cirCov);
          let distFade = 1.0 - smoothstep(maxCirDist * 0.65, maxCirDist, tSample);
          let depthFade = smoothstep(0.0, 260.0, tOcclude - tSample);
          let cirAlpha =
            smoothstep(thresh, thresh + 0.22, cirRaw) *
            (0.22 + 0.30 * cirCov) *
            smoothstep(0.015, 0.16, cirCov) *
            distFade *
            depthFade;
          if (cirAlpha > 0.002) {
            let cirLit = c.cloudColor.rgb * (
              skyAmbBase * 0.55 +
              sunCol * (0.68 + 0.32 * clamp(phase, 0.5, 2.2)) * (0.35 + 0.65 * dayFactor)
            );
            let contrib = cirAlpha * accTrans;
            accLight = accLight + cirLit * contrib;
            accWeightedT = accWeightedT + tSample * contrib;
            accWeightSum = accWeightSum + contrib;
            accTrans = accTrans * (1.0 - cirAlpha);
          }
        }
        continue;
      }

      // Cumulus density from pre-sampled planetary weather field (`0u` far, `1u` mid, `2u` close/ultra)
      var detailLvl: u32 = 1u;
      if (tSample > 65000.0) {
        detailLvl = 0u;
      } else if ((allowUltra && tSample < 22000.0) || tSample < 8500.0) {
        detailLvl = 2u;
      }
      var dens = evalVolumetricCloudDensityFromBase(
        cachedBaseField,
        altM,
        localOffsetM,
        cloudBounds,
        cloudCov,
        timeSec,
        c.planet,
        aCell,
        aFrac,
        isNoSurf,
        detailLvl
      );
      if (dens <= 0.002) {
        continue;
      }

      // Soft volumetric depth fade where mountains/terrain pierce through clouds
      if (tOcclude < 1e8) {
        let softFadeM = clamp(stepDt * 1.15, 25.0, 280.0);
        dens = dens * smoothstep(0.0, softFadeM, tOcclude - tSample);
        if (dens <= 0.001) {
          continue;
        }
      }

      // Sun light-march self-shadowing (reuses `cachedBaseField` — zero Voronoi weather re-eval!)
      var directEnergy: f32 = 0.0;
      if (hasSunLight) {
        var sunOptDepth: f32 = 0.0;
        var lDist: f32 = 0.0;
        var lStepLen: f32 = sunStepBase;
        for (var li: i32 = 0; li < lightSteps; li = li + 1) {
          lDist = lDist + lStepLen * (0.65 + 0.35 * jitter);
          let pAnchorL = pAnchor + L * lDist;
          let dxL = pAnchorL.x;
          let dyL = pAnchorL.y;
          let dnL = -pAnchorL.z;
          let adL = vcSphereAltAndDir(dxL, dyL, dnL, c.anchorDir.xyz, c.east.xyz, c.north.xyz, R);
          if (adL.w > hTop + 40.0 || adL.w < hBase - 40.0) {
            break;
          }
          let localOffsetL = c.east.xyz * dxL + c.north.xyz * dnL + c.anchorDir.xyz * dyL;
          let lDens = evalVolumetricCloudDensityFromBase(
            cachedBaseField,
            adL.w,
            localOffsetL,
            cloudBounds,
            cloudCov,
            timeSec,
            c.planet,
            aCell,
            aFrac,
            isNoSurf,
            0u
          );
          sunOptDepth = sunOptDepth + lDens * lStepLen * extCoeff;
          lStepLen = lStepLen * 1.85;
        }
        let beer = exp(-sunOptDepth);
        let beerMs = max(beer, exp(-sunOptDepth * 0.25) * 0.68);
        let powder = 1.0 - exp(-dens * 2.0);
        let powderMod = mix(0.62 + 0.72 * powder, 1.0, clamp(mu * 0.5 + 0.5, 0.0, 1.0) * 0.60);
        directEnergy = beerMs * powderMod;
      }

      let hFrac = clamp((altM - hBase) * invSlabThick, 0.0, 1.0);
      let ambientHeight = mix(0.30, 1.0, hFrac);
      let groundBounce = mix(c.skyHorizon.rgb * 0.34, c.cloudColor.rgb * 0.42, 0.5) * (1.0 - hFrac) * 0.28 * dayFactor;
      let ambientLight = (skyAmbBase * ambientHeight + groundBounce + nightAmb) * c.cloudColor.rgb;
      let directLight = sunCol * c.cloudColor.rgb * directEnergy * phase * 1.40;
      let scatterRad = directLight + ambientLight;

      let sigmaT = dens * extCoeff;
      let stepTrans = exp(-sigmaT * stepDt);
      let contribW = accTrans * (1.0 - stepTrans);

      accLight = accLight + scatterRad * contribW;
      accWeightedT = accWeightedT + tSample * contribW;
      accWeightSum = accWeightSum + contribW;
      accTrans = accTrans * stepTrans;
    }
  }

  var alpha = clamp(1.0 - accTrans, 0.0, 1.0);
  if (alpha <= 0.001) {
    return vec4<f32>(0.0);
  }

  // Gentle Reinhard compression + sky-matched atmospheric aerial perspective
  var cRgb = accLight / max(alpha, 1e-4);
  cRgb = cRgb / (vec3<f32>(0.90) + cRgb * 0.28);

  let avgT = accWeightedT / max(accWeightSum, 1e-4);
  let distFade = 1.0 - smoothstep(maxCloudDist * 0.74, maxCloudDist * 1.05, avgT);
  alpha = alpha * distFade;

  let aerialSigma = (0.85 + 2.4 * atmoDensity) / max(maxCloudDist * 0.62, 18000.0);
  let aerialT = clamp(
    (1.0 - exp(-avgT * aerialSigma)) * atmo * (0.28 + 0.72 * max(dayFactor, twilight * 0.65)),
    0.0,
    0.88
  );
  let hazeCol = vcHorizonHazeColor(dayFactor, twilight, atmoDensity);
  cRgb = mix(cRgb, hazeCol, aerialT);

  // Premultiplied alpha output
  return vec4<f32>(cRgb * alpha, alpha);
}

@fragment
fn fs_cloud_composite(in: CloudVSOut) -> @location(0) vec4<f32> {
  let fullDims = vec2<i32>(textureDimensions(depthTex));
  let lowDims = vec2<i32>(max(1, i32(c.qualityDims.y + 0.5)), max(1, i32(c.qualityDims.z + 0.5)));
  let pFull = clamp(vec2<i32>(in.pos.xy), vec2<i32>(0), fullDims - vec2<i32>(1));

  // Full-resolution Ultra fast path: 1:1 exact texel lookup (zero upsample blur)
  if (lowDims.x == fullDims.x && lowDims.y == fullDims.y) {
    return textureLoad(cloudTex, pFull, 0);
  }

  // Depth-aware bilateral 2x2 upsample preserving sharp mountain silhouettes against clouds
  let rawCenter = textureLoad(depthTex, pFull, 0);
  let isSkyCenter = rawCenter <= 1e-7;

  let scale = vec2<f32>(lowDims) / max(vec2<f32>(fullDims), vec2<f32>(1.0));
  let fLow = (vec2<f32>(pFull) + vec2<f32>(0.5)) * scale - vec2<f32>(0.5);
  let p0 = vec2<i32>(floor(fLow));
  let frac = clamp(fLow - vec2<f32>(p0), vec2<f32>(0.0), vec2<f32>(1.0));

  var sumCol = vec4<f32>(0.0);
  var sumW: f32 = 0.0;

  for (var dy: i32 = 0; dy <= 1; dy = dy + 1) {
    let wy = select(1.0 - frac.y, frac.y, dy == 1);
    for (var dx: i32 = 0; dx <= 1; dx = dx + 1) {
      let wx = select(1.0 - frac.x, frac.x, dx == 1);
      let wSpat = wx * wy;
      let pTap = clamp(p0 + vec2<i32>(dx, dy), vec2<i32>(0), lowDims - vec2<i32>(1));
      let cTap = textureLoad(cloudTex, pTap, 0);
      let rawTap = textureLoad(depthTex, vcFullCoordFromLow(pTap, lowDims, fullDims), 0);
      let isSkyTap = rawTap <= 1e-7;

      var wDepth: f32 = 1.0;
      if (isSkyCenter != isSkyTap) {
        wDepth = 0.002;
      } else if (!isSkyCenter) {
        let relDiff = abs(rawCenter - rawTap) / max(max(rawCenter, rawTap), 1e-5);
        wDepth = exp(-relDiff * relDiff * 36.0);
      }

      let w = max(wSpat * wDepth, 1e-6);
      sumCol = sumCol + cTap * w;
      sumW = sumW + w;
    }
  }

  return sumCol / max(sumW, 1e-5);
}
