// Zook Astro — Stage 5 Atmospheric Sky, Continuous Volumetric Clouds, Crepuscular Sun Shafts & Underwater Backdrop (WGSL)
//
// Concatenated after `samplePlanet.wgsl` at shader compile time so it reuses
// `fbm3D`, `ridgedFbm3D`, `hash3f`, `hash3vec`, and `samplePlanetCloudField` directly.
// - AAA continuous 3D volumetric cloud raymarcher (20 adaptive steps through a 2.0–4.4 km
//   curl-warped cumulus/stratus volume + crisp 7.2 km streaky cirrus deck).
// - 5-step sun-marching Beer-Lambert + powder self-shadowing, dual-lobe Henyey-Greenstein
//   silver-lining forward scatter, warm golden-crimson sunset under-lighting, subtle
//   crepuscular god-ray sun shafts, and true linear HDR radiance (for ACES + HDR bloom).

struct SkyDomeUniforms {
  // 0..63
  invViewProj: mat4x4<f32>,
  // 64..79 (.xyz = local sunDir, .w = timeSec)
  sunDir: vec4<f32>,
  // 80..95 (.rgb = atmoColor, .w = atmoOpacity)
  atmoColor: vec4<f32>,
  // 96..111 (.rgb = starColor, .w = starAngularRadiusRad)
  starColor: vec4<f32>,
  // 112..127 (.rgb = cloudColor, .w = cloudCoverage)
  cloudColor: vec4<f32>,
  // 128..143 (.rgb = skyZenith, .w = pressureBar)
  skyZenith: vec4<f32>,
  // 144..159 (.rgb = skyHorizon, .w = eqTemp)
  skyHorizon: vec4<f32>,
  // 160..175 (.xyz = anchorDir/up, .w = seedLow)
  anchorDir: vec4<f32>,
  // 176..191 (.xyz = east, .w = wrappedWorldOriginEastKm)
  east: vec4<f32>,
  // 192..207 (.xyz = north, .w = wrappedWorldOriginNorthKm)
  north: vec4<f32>,
  // 208..223 (.rgb = nebulaInner, .w = nebulaIntensity [0 = off])
  nebulaInner: vec4<f32>,
  // 224..239 (.rgb = nebulaOuter, .w = nebulaSeed)
  nebulaOuter: vec4<f32>,
  // 240..255 (.rgb = nebulaAccent, .w = morphIdx 0..3)
  nebulaAccent: vec4<f32>,
  // 256..271 (.rgb = oceanDeep, .w = underwaterDepthM)
  underwaterColor: vec4<f32>,
  // 272..287 (.x = planetRadiusKm, .y = isNoSurface, .z = cloudQual, .w = auroraIntensity)
  cloudShellParams: vec4<f32>,
  // 288..351 (64 bytes, 16-byte aligned)
  planet: PlanetParams,
  // 352..367 (.x = ovalLatRad, .y = dipoleTiltRad, .z = magnetopauseRp, .w = isGasWorld)
  auroraGeo: vec4<f32>,
  // 368..383 (.rgb = lower curtain fringe RGB, .w = windDirE)
  auroraLowerCol: vec4<f32>,
  // 384..399 (.rgb = main curtain core RGB, .w = windDirN)
  auroraCoreCol: vec4<f32>,
  // 400..415 (.rgb = upper altitude veil RGB, .w = windStrength)
  auroraUpperCol: vec4<f32>,
};

@group(0) @binding(0) var<uniform> s: SkyDomeUniforms;

struct SkyVSOut {
  @builtin(position) pos: vec4<f32>,
  @location(0) ndc: vec2<f32>,
};

@vertex
fn vs_main(@builtin(vertex_index) vid: u32) -> SkyVSOut {
  var p = array<vec2<f32>, 3>(
    vec2<f32>(-1.0, -1.0),
    vec2<f32>( 3.0, -1.0),
    vec2<f32>(-1.0,  3.0)
  );
  var out: SkyVSOut;
  // Place at Reverse-Z infinite far plane (z = 0.0) in WebGPU [1, 0] NDC depth
  out.pos = vec4<f32>(p[vid], 0.0, 1.0);
  out.ndc = p[vid];
  return out;
}

// Positive ray intersection distance (km) from (0, R, 0) to curved shell of radius `R + hKm`.
fn intersectCloudShell(rayY: f32, rKm: f32, hKm: f32) -> f32 {
  let rShell = rKm + hKm;
  let b = rKm * rayY;
  let disc = max(0.0, b * b + rShell * rShell - rKm * rKm);
  return max(0.0, -b + sqrt(disc));
}

// Screen-space interleaved gradient noise for band-free volumetric raymarch jitter.
fn skyIgn(pix: vec2<f32>) -> f32 {
  return fract(52.9829189 * fract(dot(pix, vec2<f32>(0.06711056, 0.00583715))));
}

// Henyey-Greenstein phase function normalized so isotropic = 1.0.
fn skyHgPhase(cosTheta: f32, g: f32) -> f32 {
  let g2 = g * g;
  let denom = max(0.04, 1.0 + g2 - 2.0 * g * cosTheta);
  return (1.0 - g2) / pow(denom, 1.5);
}

// Multi-octave curl-warped volumetric cumulus/stratus density in [2.0..4.4 km] shell.
fn sampleCumulusDensity(pKm: vec3<f32>, hFrac: f32, cov: f32, seed: u32, detailed: bool) -> f32 {
  // Low-frequency convective curl warp for sweeping organic cloud banks
  let wPos = pKm * vec3<f32>(0.072, 0.095, 0.072);
  let wx = fbm3D(wPos, seed + 17u, 2) - 0.5;
  let wz = fbm3D(wPos + vec3<f32>(4.3, 1.1, -5.7), seed + 53u, 2) - 0.5;
  let wy = (wx - wz) * 0.35;
  let curlAmp = mix(1.4, 2.8, hFrac);
  let q = pKm + vec3<f32>(wx, wy, wz) * curlAmp;

  // Macro cloud deck envelope + variable tower heights (flat stratus shelves + towering cumulus)
  let baseOct = select(2, 4, detailed);
  let macroShape = fbm3D(q * vec3<f32>(0.088, 0.14, 0.088), seed, baseOct);
  let towerGate = clamp((macroShape - 0.36) * 2.1, 0.0, 1.0);
  let topCap = mix(0.46, 1.0, towerGate);

  // Flat condensation base, billowing mid-belly, sculpted cauliflower top taper
  let baseProfile = smoothstep(0.0, 0.14, hFrac);
  let topProfile = 1.0 - smoothstep(topCap * 0.42, topCap, hFrac);
  let profile = baseProfile * topProfile;
  if (profile <= 0.002) {
    return 0.0;
  }

  let thresh = mix(0.64, 0.37, cov);
  var baseDens = clamp((macroShape - thresh) / max(0.16, 1.0 - thresh), 0.0, 1.0);
  if (baseDens <= 0.002) {
    return 0.0;
  }

  if (detailed) {
    // Billowing cauliflower turrets + fine curling edge erosion
    let billow = fbm3D(q * vec3<f32>(0.24, 0.29, 0.24) + vec3<f32>(1.7, 3.1, -2.3), seed + 293u, 3);
    let turret = ridgedFbm3D(q * vec3<f32>(0.42, 0.48, 0.42) + vec3<f32>(-2.9, 1.4, 4.1), seed + 613u, 2);
    let cauliflower = mix(billow, turret, 0.35 + 0.35 * hFrac);
    let erosion = (1.0 - cauliflower) * mix(0.32, 0.56, hFrac) * (1.0 - baseDens * 0.45);
    baseDens = clamp(baseDens - erosion + cauliflower * 0.16 * hFrac, 0.0, 1.0);
  } else {
    let coarseBillow = fbm3D(q * vec3<f32>(0.22, 0.26, 0.22) + vec3<f32>(1.7, 3.1, -2.3), seed + 293u, 2);
    baseDens = clamp(baseDens - (1.0 - coarseBillow) * 0.24, 0.0, 1.0);
  }

  return baseDens * profile * mix(1.35, 2.05, cov);
}

// Fast 5-step sun-march through the cumulus shell (2.0..4.4 km) for Beer-Lambert optical depth.
fn marchCloudSunTau(samplePos: vec3<f32>, hFrac: f32, L: vec3<f32>, localCov: f32, seed: u32) -> f32 {
  var stepKm = array<f32, 5>(0.22, 0.55, 1.15, 2.05, 3.35);
  var stepW = array<f32, 5>(0.28, 0.42, 0.62, 0.85, 1.10);
  let invThick = 1.0 / 2.4;
  var tau: f32 = 0.0;
  for (var j: i32 = 0; j < 5; j = j + 1) {
    let distKm = stepKm[j];
    let shH = hFrac + L.y * distKm * invThick;
    if (shH > 1.05 || shH < -0.05) {
      break;
    }
    let shDens = sampleCumulusDensity(samplePos + L * distKm, clamp(shH, 0.0, 1.0), localCov, seed, false);
    tau = tau + shDens * stepW[j];
  }
  return tau;
}

@fragment
fn fs_main(in: SkyVSOut) -> @location(0) vec4<f32> {
  // Singularity-free Reverse-Z infinite-far ray unprojection (z=1 near, z=0.5 mid)
  let pNear = s.invViewProj * vec4<f32>(in.ndc, 1.0, 1.0);
  let pMid = s.invViewProj * vec4<f32>(in.ndc, 0.5, 1.0);
  let ray = normalize((pMid.xyz / pMid.w) - (pNear.xyz / pNear.w));

  let L = normalize(s.sunDir.xyz);
  let elev = ray.y;
  let atmo = clamp(s.atmoColor.w, 0.0, 1.0);
  let pressureBar = max(0.0, s.skyZenith.w);
  let atmoDensity = smoothstep(0.04, 1.0, pressureBar) * 0.40 + clamp(log2(1.0 + pressureBar) / 5.0, 0.0, 1.0) * 0.60;
  let sunElev = L.y;
  let dayFactor = smoothstep(-0.18, 0.28, sunElev);
  let twilight = smoothstep(-0.22, 0.04, sunElev) * (1.0 - smoothstep(0.04, 0.36, sunElev));

  // Rotate ray into planetary unit direction for stable starfield across re-centering
  let worldRay = normalize(ray.x * s.east.xyz + ray.y * s.anchorDir.xyz - ray.z * s.north.xyz);

  // Night / airless space backdrop + deterministic stars
  var sky = vec3<f32>(0.010, 0.016, 0.032);
  let starFade = (1.0 - clamp(atmo * dayFactor * 1.15, 0.0, 1.0)) * smoothstep(-0.08, 0.08, elev);
  if (starFade > 0.01) {
    let pGrid = worldRay * 160.0;
    let cell = floor(pGrid);
    let local = fract(pGrid);
    let h = hash3f(i32(cell.x), i32(cell.y), i32(cell.z), u32(s.anchorDir.w) + 911u);
    if (h > 0.962) {
      let jitter = 0.2 + 0.6 * hash3vec(i32(cell.x), i32(cell.y), i32(cell.z), u32(s.anchorDir.w) + 1307u);
      let d = length(local - jitter);
      let mag = smoothstep(0.962, 0.999, h);
      let radius = mix(0.055, 0.135, mag);
      let starBright = (1.0 - smoothstep(0.0, radius, d)) * (0.55 + 1.85 * mag);
      let starTint = mix(vec3<f32>(0.76, 0.86, 1.0), vec3<f32>(1.0, 0.92, 0.78), fract(h * 37.1));
      sky = sky + starTint * starBright * starFade;
    }
  }

  // Enveloping system planetary nebula / supernova remnant backdrop
  if (s.nebulaInner.w > 0.005) {
    let nebVis = (1.0 - clamp(atmo * dayFactor * 1.05, 0.0, 0.92)) * smoothstep(-0.10, 0.08, elev);
    if (nebVis > 0.005) {
      let nebSeed = u32(s.nebulaOuter.w) + 3313u;
      let morph = u32(s.nebulaAccent.w + 0.5);
      let n1 = fbm3D(worldRay * 2.1 + vec3<f32>(0.0, 0.0, 1.3), nebSeed, 4);
      let n2 = fbm3D(worldRay * 3.8 + vec3<f32>(n1 * 0.45, 2.7, -n1 * 0.35), nebSeed + 719u, 3);
      let filaments = smoothstep(0.24, 0.80, n1 * 0.58 + n2 * 0.42);
      let tendrils = pow(max(0.0, 1.0 - abs(n2 - 0.5) * 2.6), 2.0);
      let ay = abs(worldRay.y);

      var structMask: f32 = 0.0;
      var colorMix: f32 = 0.5;
      var accentMask: f32 = 0.0;
      if (morph == 0u) {
        let band = abs(ay - 0.10 + (n1 - 0.5) * 0.18);
        let torus = exp(band * band * -7.5);
        let rim = exp((band - 0.26) * (band - 0.26) * -16.0) * 0.72;
        structMask = torus * (0.58 + filaments * 0.72) + rim * (0.48 + tendrils * 0.65);
        colorMix = clamp(torus * 0.52 + rim * 0.68 + n2 * 0.25, 0.0, 1.0);
        accentMask = clamp(rim * 0.6 + tendrils * torus * 0.55, 0.0, 0.82);
      } else if (morph == 1u) {
        let waist = exp(ay * ay * -8.5) * 0.85;
        let lobes = smoothstep(0.14, 0.86, ay + (n1 - 0.5) * 0.2) * (0.5 + filaments * 0.85);
        structMask = lobes * 0.82 + waist * (0.48 + n2 * 0.55);
        colorMix = clamp(ay * 0.88 + (n1 - 0.5) * 0.28, 0.0, 1.0);
        accentMask = clamp(waist * 0.7 + tendrils * 0.42, 0.0, 0.85);
      } else if (morph == 2u) {
        let shells = sin(ay * 10.5 + n1 * 3.2) * 0.48 + 0.52;
        let ridges = smoothstep(0.56, 0.95, shells);
        structMask = shells * 0.62 + ridges * (0.48 + tendrils * 0.65);
        colorMix = clamp(shells * 0.58 + n1 * 0.42, 0.0, 1.0);
        accentMask = clamp(ridges * 0.68 + tendrils * 0.42, 0.0, 0.82);
      } else {
        let web = pow(max(0.0, 1.0 - abs(n1 - 0.52) * 2.5), 1.65);
        let shock = smoothstep(0.28, 0.84, n2) * 0.72;
        structMask = web * 0.85 + shock * 0.65;
        colorMix = clamp(shock * 0.7 + web * 0.36, 0.0, 1.0);
        accentMask = clamp(web * 0.62 + tendrils * 0.52, 0.0, 0.85);
      }

      var nebCol = mix(s.nebulaInner.rgb, s.nebulaOuter.rgb, colorMix);
      nebCol = mix(nebCol, s.nebulaAccent.rgb, accentMask * 0.68);
      let nebWeight = pow(clamp(structMask, 0.0, 1.4), 1.45) * s.nebulaInner.w * nebVis;
      sky = sky + nebCol * clamp(nebWeight, 0.0, 0.52);
    }
  }

  let starSoft = mix(vec3<f32>(1.0), s.starColor.rgb, 0.40);
  let sunTrans = envSunTransmittance();
  let cosAng = dot(ray, L);
  let mu = max(0.0, cosAng);

  // Atmospheric Rayleigh zenith/horizon gradient scaled by density (`pressureBar`) + twilight Mie band
  if (atmo > 0.01) {
    let hazePow = mix(2.7, 1.15, atmoDensity);
    let hT = pow(clamp(1.0 - max(0.0, elev), 0.0, 1.0), hazePow);
    let dayZenith = mix(s.skyZenith.rgb, s.atmoColor.rgb, 0.16 + 0.12 * atmoDensity);
    let dayHorizon = mix(s.skyHorizon.rgb, s.atmoColor.rgb, 0.14 + 0.12 * atmoDensity);
    let duskHorizon = mix(s.skyHorizon.rgb * vec3<f32>(1.28, 0.72, 0.44), vec3<f32>(1.22, 0.48, 0.24) * starSoft, 0.42);
    let curZenith = mix(vec3<f32>(0.016, 0.028, 0.064), dayZenith, dayFactor);
    let curHorizon = mix(
      mix(vec3<f32>(0.040, 0.062, 0.115), duskHorizon, twilight * 0.85),
      dayHorizon,
      dayFactor
    );
    let atmoSky = mix(curZenith, curHorizon, hT);
    let atmoBlend = clamp(atmo * (0.28 + 0.72 * max(dayFactor, twilight * 0.75)), 0.0, 0.992);
    sky = mix(sky, atmoSky, atmoBlend);

    // Forward Mie aureole — true linear HDR solar halo that blooms organically
    let mieTight = pow(mu, mix(11.0, 3.4, atmoDensity));
    let mieWide = pow(mu, 2.2) * 0.18;
    let mie = (mieTight * (0.38 + twilight * 0.85 + atmoDensity * 0.42) + mieWide) * atmo * (0.35 + 0.65 * dayFactor) * sunTrans;
    let mieTint = mix(starSoft, vec3<f32>(1.45, 0.78, 0.36) * starSoft, twilight * 0.72);
    sky = sky + mieTint * mie;
  }

  // Host star HDR disc (3.8..4.5 linear radiance) + atmospheric corona glow
  let sunAng = clamp(s.starColor.w, 0.012, 0.09);
  let discEdge = cos(sunAng);
  let starVeil = 1.0 - smoothstep(1.5, 18.0, pressureBar) * 0.76;
  let disc = smoothstep(discEdge - 0.0022, discEdge + 0.0005, cosAng) * starVeil;
  let corona = pow(mu, mix(135.0, 24.0, atmoDensity)) * (0.55 + 0.65 * (1.0 - atmo * 0.30));
  let horizonVis = smoothstep(-0.06, 0.02, elev);
  sky = sky + (starSoft * 4.2 * disc + starSoft * corona * 1.45) * horizonVis * sunTrans;

  // Companion stars (binary / trinary systems)
  sky = sky + evalCompanionStarSky(ray, envU.star2Dir, envU.star2Col, atmo, atmoDensity, pressureBar, horizonVis);
  sky = sky + evalCompanionStarSky(ray, envU.star3Dir, envU.star3Col, atmo, atmoDensity, pressureBar, horizonVis);

  // Arching planetary rings & phase-lit Moon / giant Host Planet (behind clouds & aurora)
  let ringSky = evalSkyArchingRings(ray, L, starSoft, atmo, dayFactor, horizonVis);
  if (ringSky.a > 0.002) {
    sky = sky * (1.0 - ringSky.a * 0.72) + ringSky.rgb;
  }
  let bodySky = evalSkyCelestialBody(ray, L, starSoft, atmo, dayFactor, horizonVis, u32(s.anchorDir.w) + 4129u);
  if (bodySky.a > 0.002) {
    sky = mix(sky, bodySky.rgb, bodySky.a);
  } else {
    sky = sky + bodySky.rgb;
  }

  // Curved-thermosphere polychromatic volumetric aurora (additive over stars, behind volumetric clouds)
  let auroraInt = s.cloudShellParams.w;
  if (auroraInt > 0.01 && elev > 0.012) {
    let auroraSeed = u32(s.anchorDir.w) + 6133u;
    let auroraJitter = skyIgn(in.pos.xy + vec2<f32>(17.3, 31.7));
    let auroraRgb = evalPolychromaticSkyAurora(
      ray, sunElev, atmo, pressureBar, s.sunDir.w, auroraInt,
      s.anchorDir.xyz, s.auroraGeo, s.auroraLowerCol.rgb, s.auroraCoreCol.rgb,
      s.auroraUpperCol.rgb, auroraSeed, auroraJitter
    );
    sky = sky + auroraRgb;
  }

  // Continuous 3D volumetric cloud raymarcher: 20 adaptive steps through 2.0–4.4 km cumulus/stratus
  // + 7.2 km high streaky cirrus deck + subtle crepuscular sun shafts in linear HDR
  let cloudCov = clamp(s.cloudColor.w, 0.0, 1.0);
  let isNoSurf = s.cloudShellParams.y > 0.5;
  let cloudQual = s.cloudShellParams.z; // 0=off, 1=low (8-step), 2=high (20-step + cirrus + shafts)
  if (!isNoSurf && cloudQual > 0.5 && cloudCov > 0.01 && atmo > 0.02 && elev > 0.008) {
    let seed = u32(s.anchorDir.w) + 991u;
    let rShellKm = max(120.0, s.cloudShellParams.x);
    let skyWindRaw = vec2<f32>(s.auroraLowerCol.w, s.auroraCoreCol.w);
    let skyWindLen = length(skyWindRaw);
    let skyWindEN = select(vec2<f32>(0.91, 0.41), skyWindRaw / max(skyWindLen, 1e-4), skyWindLen > 0.05);
    let skyWindSpeed = 0.03 + clamp(s.auroraUpperCol.w, 0.0, 2.0) * 0.14;
    let windDriftKm = skyWindEN * (s.sunDir.w * skyWindSpeed);
    let camOff = vec3<f32>(s.east.w * 0.15 - windDriftKm.x, 0.0, s.north.w * 0.15 + windDriftKm.y);

    // Dual-lobe Henyey-Greenstein forward scattering + subtle back-scatter for luminous rims
    let hgTight = skyHgPhase(cosAng, 0.80);
    let hgWide = skyHgPhase(cosAng, 0.34);
    let hgBack = skyHgPhase(cosAng, -0.22);
    let dualPhase = hgTight * 0.30 + hgWide * 0.52 + hgBack * 0.18;
    let silverRimPhase = pow(mu, 14.0) * 1.65 + hgTight * 0.42;

    let sunLitCol = mix(
      vec3<f32>(0.18, 0.22, 0.32),
      mix(vec3<f32>(1.85, 0.82, 0.38) * starSoft, starSoft * 1.65, dayFactor),
      max(dayFactor, twilight * 0.90)
    ) * sunTrans;
    let sunsetUnderCol = mix(vec3<f32>(1.45, 0.34, 0.26), vec3<f32>(2.15, 0.94, 0.36), smoothstep(0.0, 0.85, mu)) * starSoft;
    let shadowBaseCol = mix(
      vec3<f32>(0.045, 0.062, 0.110),
      mix(s.skyZenith.rgb * 0.48, vec3<f32>(0.24, 0.32, 0.46), 0.48),
      max(dayFactor, twilight * 0.50)
    );

    // Layer 1: 20 adaptive raymarch steps through towering 2.0–4.4 km cumulus/stratus volume
    let hBottomKm: f32 = 2.0;
    let hTopKm: f32 = 4.4;
    let tEnter = intersectCloudShell(elev, rShellKm, hBottomKm);
    let tExit = intersectCloudShell(elev, rShellKm, hTopKm);
    let marchLen = min(46.0, max(0.25, tExit - tEnter));
    let dMid = tEnter + 0.42 * marchLen;
    let pMid = ray * dMid;
    let cloudDir = normalize(s.anchorDir.xyz * rShellKm + s.east.xyz * pMid.x - s.north.xyz * pMid.z);
    let fieldVal = samplePlanetCloudField(cloudDir, s.planet);
    let shroudW = smoothstep(0.90, 0.98, cloudCov);
    let localCov = clamp(mix(cloudCov * 0.52, fieldVal * 1.15 * cloudCov, 0.68), 0.0, mix(0.84, 1.0, shroudW));
    let covFade = smoothstep(0.010, 0.15, localCov);

    var trans: f32 = 1.0;
    var accLight = vec3<f32>(0.0);
    let jitter = skyIgn(in.pos.xy);
    let isHighQual = cloudQual >= 1.5;

    if (localCov > 0.010) {
      let maxSteps: i32 = select(8, 20, isHighQual);
      let baseDt = marchLen / f32(maxSteps);
      var tCur: f32 = tEnter + jitter * baseDt;
      let tEnd: f32 = tEnter + marchLen;

      for (var i: i32 = 0; i < 20; i = i + 1) {
        if (i >= maxSteps || tCur >= tEnd || trans < 0.015) {
          break;
        }
        let frac = clamp((tCur - tEnter) / marchLen, 0.0, 1.0);
        let samplePos = ray * tCur + camOff;
        // Fast coarse probe first for adaptive empty-space acceleration
        let coarseDens = sampleCumulusDensity(samplePos, frac, localCov, seed, false);
        if (coarseDens > 0.004) {
          let dens = select(coarseDens, sampleCumulusDensity(samplePos, frac, localCov, seed, true), isHighQual);
          if (dens > 0.005) {
            let tau = marchCloudSunTau(samplePos, frac, L, localCov, seed);
            let directBeer = exp(-tau * 1.45);
            let multiScatter = exp(-tau * 0.36) * 0.44;
            let powder = 1.0 - exp(-tau * 2.40) * 0.46;
            let energy = (directBeer * 0.84 + multiScatter) * powder;

            // Vertical height ambient lift + cool shadowed cloud undersides
            let vAmbient = mix(0.42, 1.24, smoothstep(0.0, 0.85, frac));
            let baseLit = mix(
              shadowBaseCol * mix(0.68, 1.12, frac),
              s.cloudColor.rgb * sunLitCol * vAmbient,
              clamp(energy * (0.68 + 0.32 * dualPhase), 0.0, 1.45)
            );

            // Warm golden-crimson sunset under-lighting along undersides & sunward edges
            let underMask = (1.0 - smoothstep(0.18, 0.82, frac)) * 0.65 + directBeer * 0.55;
            var stepCol = mix(baseLit, sunsetUnderCol * s.cloudColor.rgb, twilight * clamp(underMask * 0.82, 0.0, 0.85));

            // Vivid HDR silver-lining rim around sunward cloud breaks (1.5..4.2 linear radiance)
            let edgeTrans = exp(-tau * 0.62) * (0.45 + 0.55 * (1.0 - dens * 0.55));
            let rimTint = mix(starSoft * 1.35, vec3<f32>(1.95, 0.92, 0.40) * starSoft, twilight * 0.78);
            stepCol = stepCol + rimTint * silverRimPhase * edgeTrans * (dayFactor * 0.65 + twilight * 1.05) * sunTrans;
            stepCol = stepCol + evalCompanionCloudBoost(ray, envU.star2Dir, envU.star2Col, edgeTrans);
            stepCol = stepCol + evalCompanionCloudBoost(ray, envU.star3Dir, envU.star3Col, edgeTrans);

            let stepAlpha = 1.0 - exp(-dens * baseDt * 0.48 * (0.58 + localCov * 0.62) * covFade);
            accLight = accLight + stepCol * trans * stepAlpha;
            trans = trans * (1.0 - stepAlpha);
          }
          tCur = tCur + baseDt;
        } else {
          // Adaptive empty-space skip outside cloud body
          tCur = tCur + baseDt * 1.35;
        }
      }
    }

    // Layer 2: Crisp high streaky cirrus deck at 7.2 km coupled to planetary cloud field
    if (isHighQual && trans > 0.02) {
      let tCirrus = intersectCloudShell(elev, rShellKm, 7.2);
      let pCir = ray * tCirrus;
      let cirDir = normalize(s.anchorDir.xyz * rShellKm + s.east.xyz * pCir.x - s.north.xyz * pCir.z);
      let cirField = samplePlanetCloudField(cirDir, s.planet);
      let cirCov = clamp(cirField * 1.45 * cloudCov, 0.0, 1.0);
      if (cirCov > 0.015) {
        let cirPos = pCir + camOff * 0.45 + vec3<f32>(-windDriftKm.x * 1.25, 0.0, windDriftKm.y * 1.25);
        let cWarp = fbm3D(cirPos * vec3<f32>(0.048, 0.06, 0.135), seed + 4409u, 2);
        let cWarp2 = fbm3D(cirPos * vec3<f32>(0.11, 0.08, 0.24) + vec3<f32>(cWarp * 2.1, 0.0, -cWarp * 1.2), seed + 4729u, 3);
        let streaks = ridgedFbm3D(cirPos * vec3<f32>(0.18, 0.08, 0.042) + vec3<f32>(cWarp * 2.4, 0.0, cWarp2 * 0.9), seed + 5119u, 2);
        let cirSignal = cWarp2 * 0.62 + streaks * 0.38;
        let cirThresh = mix(0.70, 0.32, cirCov);
        let cirAlpha = smoothstep(cirThresh, cirThresh + 0.20, cirSignal) * (0.24 + 0.32 * cirCov) * smoothstep(0.015, 0.18, cirCov) * trans;
        var cirCol = mix(s.cloudColor.rgb * shadowBaseCol * 1.4, sunLitCol * s.cloudColor.rgb * 1.15, 0.78);
        cirCol = mix(cirCol, sunsetUnderCol * s.cloudColor.rgb, twilight * 0.72);
        cirCol = cirCol + starSoft * silverRimPhase * 0.45 * (dayFactor + twilight) * sunTrans;
        cirCol = cirCol + evalCompanionCloudBoost(ray, envU.star2Dir, envU.star2Col, 0.72);
        cirCol = cirCol + evalCompanionCloudBoost(ray, envU.star3Dir, envU.star3Col, 0.72);
        accLight = accLight + cirCol * cirAlpha;
        trans = trans * (1.0 - cirAlpha);
      }
    }

    // Subtle crepuscular god-ray sun shafts piercing cloud breaks toward the viewer
    var godRays = vec3<f32>(0.0);
    if (isHighQual && mu > 0.32 && (dayFactor + twilight) > 0.05 && cloudCov > 0.06 && elev > 0.015 && elev < 0.72) {
      let shaftMask = pow(max(1e-5, smoothstep(0.32, 0.985, mu)), 3.4) * smoothstep(0.015, 0.14, elev) * (1.0 - smoothstep(0.42, 0.72, elev));
      let tShaftBase = intersectCloudShell(max(0.06, elev), rShellKm, 2.35);
      var openSum: f32 = 0.0;
      for (var k: i32 = 0; k < 5; k = k + 1) {
        let kt = (f32(k) + jitter) / 5.0;
        let shaftDir = normalize(mix(ray, L, kt * 0.58));
        let pShaft = shaftDir * min(38.0, tShaftBase * (0.65 + kt * 0.55)) + camOff;
        let occ = sampleCumulusDensity(pShaft, 0.26 + kt * 0.32, localCov, seed, false);
        openSum = openSum + exp(-occ * 2.6);
      }
      let shaftTrans = openSum * 0.20;
      // Peak when clouds partially break the sun (contrast between lit shafts and dark breaks)
      let breakContrast = smoothstep(0.10, 0.58, localCov) * (1.0 - smoothstep(0.84, 1.0, localCov) * 0.65);
      let shaftTint = mix(starSoft * vec3<f32>(1.15, 1.05, 0.92), vec3<f32>(1.85, 0.88, 0.42) * starSoft, twilight * 0.82);
      godRays = shaftTint * shaftMask * shaftTrans * breakContrast * (0.26 + 0.34 * atmoDensity) * (dayFactor * 0.85 + twilight * 1.15);
    }

    let horizonCloudFade = smoothstep(0.008, 0.14, elev);
    let finalCloudAlpha = clamp((1.0 - trans) * horizonCloudFade, 0.0, 0.98);
    if (finalCloudAlpha > 0.001) {
      let cRgb = accLight / max(1.0 - trans, 1e-4);
      // Softly blend distant cloud deck into horizon aerial perspective
      let cloudHaze = pow(1.0 - clamp(elev, 0.0, 1.0), 3.2) * (0.22 + 0.52 * atmoDensity);
      let hazyHorizon = mix(s.skyHorizon.rgb, s.atmoColor.rgb, 0.28) * (0.22 + 0.78 * dayFactor) + vec3<f32>(0.65, 0.28, 0.14) * twilight * 0.45;
      let hazyCloud = mix(cRgb, hazyHorizon, cloudHaze);
      sky = mix(sky, hazyCloud, finalCloudAlpha);
    }
    sky = sky + godRays * (0.35 + 0.65 * trans);
  }

  // Ground-hemisphere subtle fallback tint if looking below horizon
  if (elev < 0.0) {
    let belowT = smoothstep(0.0, -0.25, elev);
    sky = mix(sky, s.skyHorizon.rgb * (0.14 + 0.36 * dayFactor), belowT * 0.85);
  }

  // Underwater deep solvent backdrop outside Snell's window (never shows dry sky below horizon)
  if (s.underwaterColor.w > 0.0) {
    let subDepth = clamp(s.underwaterColor.w / 180.0, 0.0, 1.0);
    let deepCol = s.underwaterColor.rgb * (0.20 + 0.80 * dayFactor);
    let skyThroughWindow = mix(sky, deepCol, smoothstep(0.0, 0.95, subDepth) * 0.65);
    let outsideWindow = 1.0 - smoothstep(0.46, 0.66, elev);
    sky = mix(skyThroughWindow, deepCol, outsideWindow);
  }

  return vec4<f32>(clamp(sky, vec3<f32>(0.0), vec3<f32>(16.0)), 1.0);
}
