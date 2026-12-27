// Zook Astro — Stage 5 Atmospheric Sky, Volumetric Layered Clouds & Underwater Backdrop (WGSL)
//
// Concatenated after `samplePlanet.wgsl` at shader compile time so it reuses
// `fbm3D` directly with zero duplicate noise math.
// - Two-layer curved spherical-shell volumetric cloud canopy (6-step billowing cumulus deck
//   with Beer-Lambert self-shadowing + Henyey-Greenstein silver lining + high cirrus wisps).
// - Dense-atmosphere Mie aureole & horizon haze scaled by `pressureBar`.
// - Deep solvent underwater backdrop when `underwaterColor.w > 0.0`.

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
  // 272..287 (.x = planetRadiusKm, .y = isNoSurface, .z = 0, .w = 0)
  cloudShellParams: vec4<f32>,
  // 288..351 (64 bytes, 16-byte aligned)
  planet: PlanetParams,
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

fn sampleCumulusDensity(pKm: vec3<f32>, hFrac: f32, cov: f32, seed: u32) -> f32 {
  let warp = vec3<f32>(
    fbm3D(pKm * 0.095, seed + 17u, 2) - 0.5,
    0.0,
    fbm3D(pKm * 0.095 + vec3<f32>(3.7, 0.0, -5.1), seed + 53u, 2) - 0.5
  ) * 2.2;
  let q = pKm + warp;
  let macroShape = fbm3D(q * vec3<f32>(0.11, 0.22, 0.11), seed, 4);
  let billow = fbm3D(q * vec3<f32>(0.29, 0.35, 0.29) + vec3<f32>(1.7, 3.1, -2.3), seed + 293u, 3);
  let shape = macroShape * 0.68 + billow * 0.32;
  // Flat cloud base, rounded puffy cumulus tops
  let profile = smoothstep(0.0, 0.22, hFrac) * (1.0 - smoothstep(0.45, 1.0, hFrac));
  let thresh = mix(0.68, 0.24, cov);
  return clamp((shape - thresh) / max(0.18, 1.0 - thresh), 0.0, 1.0) * profile * 1.65;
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
  let twilight = smoothstep(-0.22, 0.04, sunElev) * (1.0 - smoothstep(0.04, 0.34, sunElev));

  // Rotate ray into planetary unit direction for stable starfield across re-centering
  let worldRay = normalize(ray.x * s.east.xyz + ray.y * s.anchorDir.xyz - ray.z * s.north.xyz);

  // Night / airless space backdrop + deterministic stars
  var sky = vec3<f32>(0.012, 0.018, 0.036);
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
      let starBright = (1.0 - smoothstep(0.0, radius, d)) * (0.5 + 1.35 * mag);
      let starTint = mix(vec3<f32>(0.76, 0.86, 1.0), vec3<f32>(1.0, 0.92, 0.78), fract(h * 37.1));
      sky = sky + starTint * starBright * starFade;
    }
  }

  // Enveloping system planetary nebula / supernova remnant backdrop (dim & atmospheric)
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
      sky = sky + nebCol * clamp(nebWeight, 0.0, 0.42);
    }
  }

  // Atmospheric Rayleigh zenith/horizon gradient scaled by density (`pressureBar`) + twilight Mie band
  if (atmo > 0.01) {
    let hazePow = mix(2.6, 1.15, atmoDensity);
    let hT = pow(clamp(1.0 - max(0.0, elev), 0.0, 1.0), hazePow);
    let dayZenith = mix(s.skyZenith.rgb, s.atmoColor.rgb, 0.35 + 0.25 * atmoDensity);
    let dayHorizon = mix(s.skyHorizon.rgb, s.atmoColor.rgb, 0.25 + 0.20 * atmoDensity);
    let duskHorizon = mix(vec3<f32>(0.92, 0.44, 0.22), s.atmoColor.rgb * vec3<f32>(1.15, 0.72, 0.48), 0.35);
    let curZenith = mix(vec3<f32>(0.02, 0.032, 0.07), dayZenith, dayFactor);
    let curHorizon = mix(
      mix(vec3<f32>(0.045, 0.068, 0.12), duskHorizon, twilight * 0.78),
      dayHorizon,
      dayFactor
    );
    let atmoSky = mix(curZenith, curHorizon, hT);
    let atmoBlend = clamp(atmo * (0.28 + 0.72 * max(dayFactor, twilight * 0.7)), 0.0, 0.99);
    sky = mix(sky, atmoSky, atmoBlend);

    // Forward Mie aureole — broadens into a diffused glow on thick Venus/Titan skies
    let mu = max(0.0, dot(ray, L));
    let mieTight = pow(mu, mix(10.0, 3.2, atmoDensity));
    let mie = mieTight * (0.25 + twilight * 0.55 + atmoDensity * 0.35) * atmo * (0.4 + 0.6 * dayFactor);
    let starSoft = mix(vec3<f32>(1.0), s.starColor.rgb, 0.38);
    sky = sky + starSoft * mie;
  }

  // Host star disc + corona glow (veiled gently on thick high-pressure atmospheres)
  let cosAng = dot(ray, L);
  let sunAng = clamp(s.starColor.w, 0.012, 0.09);
  let discEdge = cos(sunAng);
  let starSoft = mix(vec3<f32>(1.0), s.starColor.rgb, 0.42);
  let starVeil = 1.0 - smoothstep(1.5, 18.0, pressureBar) * 0.78;
  let disc = smoothstep(discEdge - 0.0025, discEdge + 0.0005, cosAng) * starVeil;
  let corona = pow(max(0.0, cosAng), mix(140.0, 26.0, atmoDensity)) * (0.45 + 0.55 * (1.0 - atmo * 0.35));
  let horizonVis = smoothstep(-0.06, 0.02, elev);
  sky = sky + (starSoft * 2.2 * disc + starSoft * corona * 0.9) * horizonVis;

  // Two-layer curved spherical-shell volumetric cloud canopy driven by `samplePlanetCloudField`
  let cloudCov = clamp(s.cloudColor.w, 0.0, 1.0);
  let isNoSurf = s.cloudShellParams.y > 0.5;
  let cloudQual = s.cloudShellParams.z; // 0=off, 1=low (2-step), 2=high (6-step + cirrus)
  if (!isNoSurf && cloudQual > 0.5 && cloudCov > 0.01 && atmo > 0.02 && elev > 0.012) {
    let seed = u32(s.anchorDir.w) + 991u;
    let rShellKm = max(120.0, s.cloudShellParams.x);
    let windKm = s.sunDir.w * 0.14;
    let camOff = vec3<f32>(s.east.w * 0.15 + windKm, 0.0, s.north.w * 0.15 + windKm * 0.45);
    let mu = max(0.0, dot(ray, L));
    // Henyey-Greenstein forward-scattering silver lining around host star
    let hg = 0.42 / pow(1.0 + 0.36 - 1.2 * mu, 1.5);
    let silverLining = clamp(hg * 0.22, 0.0, 0.95) * dayFactor;
    let sunLitBase = mix(
      vec3<f32>(0.22, 0.26, 0.34),
      mix(vec3<f32>(1.0, 0.62, 0.42), starSoft * 1.15, dayFactor),
      max(dayFactor, twilight * 0.85)
    );
    let shadowTint = mix(
      vec3<f32>(0.08, 0.10, 0.16),
      mix(s.skyZenith.rgb * 0.72, s.cloudColor.rgb * 0.56, 0.52),
      max(dayFactor, twilight * 0.55)
    );

    // Layer 1: 6-step volumetric billowing cumulus shell (2.6 km .. 4.8 km)
    let tEnter = intersectCloudShell(elev, rShellKm, 2.6);
    let tExit = intersectCloudShell(elev, rShellKm, 4.8);
    let marchLen = min(42.0, tExit - tEnter);
    let dMid = tEnter + 0.5 * marchLen;
    let pMid = ray * dMid;
    let cloudDir = normalize(s.anchorDir.xyz * rShellKm + s.east.xyz * pMid.x - s.north.xyz * pMid.z);
    let fieldVal = samplePlanetCloudField(cloudDir, s.planet);
    let fieldMod = select(fieldVal * 1.65, mix(0.45, 1.0, fieldVal), isNoSurf);
    let localCov = clamp(fieldMod * cloudCov, 0.0, 1.0);
    let covFade = smoothstep(0.012, 0.16, localCov);

    var trans: f32 = 1.0;
    var accLight = vec3<f32>(0.0);

    if (localCov > 0.012) {
      let steps: i32 = select(2, 6, cloudQual >= 1.5);
      let dt = marchLen / f32(steps);
      for (var i: i32 = 0; i < steps; i = i + 1) {
        if (trans < 0.03) {
          break;
        }
        let frac = (f32(i) + 0.5) / f32(steps);
        let dKm = tEnter + frac * marchLen;
        let samplePos = ray * dKm + camOff;
        let dens = sampleCumulusDensity(samplePos, frac, localCov, seed);
        if (dens > 0.005) {
          // Single directional Beer-Lambert shadow tap toward the host star
          let shDens = sampleCumulusDensity(samplePos + L * 1.6, clamp(frac + 0.28, 0.0, 1.0), localCov, seed);
          let lightT = exp(-shDens * 1.9);
          let stepAlpha = 1.0 - exp(-dens * dt * 0.42 * (0.55 + localCov * 0.65) * covFade);
          let topLift = mix(0.62, 1.18, frac);
          let cCol = mix(shadowTint, s.cloudColor.rgb * sunLitBase * topLift, clamp(lightT * 0.88 + 0.12, 0.0, 1.0));
          let litCol = cCol + starSoft * silverLining * (1.0 - lightT * 0.4) * 0.48;
          accLight = accLight + litCol * trans * stepAlpha;
          trans = trans * (1.0 - stepAlpha);
        }
      }
    }

    // Layer 2: High-altitude wispy cirrus shell (9.2 km) coupled to cloud field at cirrus intercept
    if (cloudQual >= 1.5) {
      let tCirrus = intersectCloudShell(elev, rShellKm, 9.2);
      let pCir = ray * tCirrus;
      let cirDir = normalize(s.anchorDir.xyz * rShellKm + s.east.xyz * pCir.x - s.north.xyz * pCir.z);
      let cirField = samplePlanetCloudField(cirDir, s.planet);
      let cirMod = select(cirField * 1.45, mix(0.45, 1.0, cirField), isNoSurf);
      let cirCov = clamp(cirMod * cloudCov, 0.0, 1.0);
      if (cirCov > 0.015) {
        let cirPos = pCir + camOff * 0.45 + vec3<f32>(windKm * 0.8, 0.0, 0.0);
        let cWarp = fbm3D(cirPos * vec3<f32>(0.06, 0.06, 0.12), seed + 4409u, 2);
        let cirRaw = fbm3D(cirPos * vec3<f32>(0.14, 0.08, 0.05) + vec3<f32>(cWarp * 1.6, 0.0, 0.0), seed + 4729u, 3);
        let cirThresh = mix(0.72, 0.34, cirCov);
        let cirAlpha = smoothstep(cirThresh, cirThresh + 0.22, cirRaw) * (0.28 + 0.28 * cirCov) * smoothstep(0.015, 0.18, cirCov) * trans;
        let cirCol = mix(s.cloudColor.rgb * 0.88, sunLitBase * s.cloudColor.rgb, 0.72);
        accLight = accLight + cirCol * cirAlpha;
        trans = trans * (1.0 - cirAlpha);
      }
    }

    let horizonCloudFade = smoothstep(0.012, 0.16, elev);
    let finalCloudAlpha = clamp((1.0 - trans) * horizonCloudFade, 0.0, 0.96);
    if (finalCloudAlpha > 0.001) {
      let cRgb = accLight / max(1.0 - trans, 1e-4);
      // Softly blend distant cloud deck into horizon haze for dense atmospheres
      let cloudHaze = pow(1.0 - clamp(elev, 0.0, 1.0), 3.0) * (0.25 + 0.55 * atmoDensity);
      let hazyCloud = mix(cRgb, mix(s.skyHorizon.rgb, s.atmoColor.rgb, 0.3) * (0.25 + 0.75 * dayFactor), cloudHaze);
      sky = mix(sky, hazyCloud, finalCloudAlpha);
    }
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

  return vec4<f32>(sky, 1.0);
}
