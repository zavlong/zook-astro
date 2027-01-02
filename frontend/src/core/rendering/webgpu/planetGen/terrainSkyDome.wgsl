// Zook Astro — Stage 5 Atmospheric Sky, Volumetric Clouds & Underwater Backdrop (WGSL)
//
// Concatenated after `samplePlanet.wgsl`, `terrainSkyAurora.wgsl`, `buildEnvLightWgsl(1)`,
// `terrainSkyCelestials.wgsl`, and `terrainSkyClouds.wgsl` at shader compile time.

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
  // 416..431 (.x = cumulusW, .y = stratusW, .z = anvilW, .w = cirrusW)
  cloudRegimeA: vec4<f32>,
  // 432..447 (.x = baseAltKm, .y = topAltKm, .z = erosionStr, .w = turbulenceScale)
  cloudRegimeB: vec4<f32>,
  // 448..463 (.x = iceFrac, .y = updraftSpeed, .z = eddyStr, .w = windShearRad)
  cloudRegimeC: vec4<f32>,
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

fn boostSkyChroma(c: vec3<f32>, sat: f32) -> vec3<f32> {
  let luma = dot(c, vec3<f32>(0.2126, 0.7152, 0.0722));
  return max(mix(vec3<f32>(luma), c, sat), vec3<f32>(0.0));
}

@fragment
fn fs_main(in: SkyVSOut) -> @location(0) vec4<f32> {
  // Singularity-free Reverse-Z infinite-far ray unprojection (z=1 near, z=0.5 mid)
  let pNear = s.invViewProj * vec4<f32>(in.ndc, 1.0, 1.0);
  let pMid = s.invViewProj * vec4<f32>(in.ndc, 0.5, 1.0);
  let ray = normalize((pMid.xyz / pMid.w) - (pNear.xyz / pNear.w));

  let zenLin = boostSkyChroma(pow(max(s.skyZenith.rgb, vec3<f32>(0.0)), vec3<f32>(2.2)), 1.45) * 1.18;
  let horLin = boostSkyChroma(pow(max(s.skyHorizon.rgb, vec3<f32>(0.0)), vec3<f32>(2.2)), 1.24);
  let atmoLin = boostSkyChroma(pow(max(s.atmoColor.rgb, vec3<f32>(0.0)), vec3<f32>(2.2)), 1.25);
  let cloudLin = pow(max(s.cloudColor.rgb, vec3<f32>(0.0)), vec3<f32>(2.2));
  let starLin = pow(max(s.starColor.rgb, vec3<f32>(0.0)), vec3<f32>(2.2));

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

  let starSoft = mix(vec3<f32>(1.0), starLin, 0.40);
  let sunTrans = envSunTransmittance();
  let cosAng = dot(ray, L);
  let mu = max(0.0, cosAng);

  // Atmospheric Rayleigh zenith/horizon gradient in true linear HDR space + twilight Mie band
  if (atmo > 0.01) {
    let hazePow = mix(3.4, 1.65, atmoDensity);
    let hT = pow(clamp(1.0 - max(0.0, elev), 0.0, 1.0), hazePow);
    let dayZenith = mix(zenLin, atmoLin, 0.14 + 0.10 * atmoDensity);
    let dayHorizon = mix(horLin, atmoLin, 0.20 + 0.10 * atmoDensity);
    let duskHorizon = mix(horLin * vec3<f32>(1.32, 0.62, 0.30), vec3<f32>(1.22, 0.42, 0.18) * starSoft, 0.44);
    let curZenith = mix(vec3<f32>(0.008, 0.016, 0.042), dayZenith, dayFactor);
    let curHorizon = mix(
      mix(vec3<f32>(0.018, 0.032, 0.072), duskHorizon, twilight * 0.85),
      dayHorizon,
      dayFactor
    );
    let atmoSky = mix(curZenith, curHorizon, hT);
    let atmoBlend = clamp(atmo * (0.28 + 0.72 * max(dayFactor, twilight * 0.75)), 0.0, 0.992);
    sky = mix(sky, atmoSky, atmoBlend);

    // Focused Mie solar aureole so the rest of the daytime sky stays vivid azure blue.
    let mieTight = pow(mu, mix(20.0, 7.5, atmoDensity));
    let mieWide = pow(mu, 4.2) * 0.048;
    let mie = (mieTight * (0.34 + twilight * 0.78 + atmoDensity * 0.28) + mieWide) * atmo * (0.35 + 0.65 * dayFactor) * sunTrans;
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

  // True 3D Perlin-Worley volumetric raymarched clouds (48 adaptive high / 18 low) + curved cirrus + god-rays
  let cloudCov = clamp(s.cloudColor.w, 0.0, 1.0);
  let isNoSurf = s.cloudShellParams.y > 0.5;
  let cloudQual = s.cloudShellParams.z;
  if (!isNoSurf && cloudQual > 0.5 && cloudCov > 0.01 && atmo > 0.02 && elev > 0.008) {
    let cRes = evalVolumetricSkyClouds(
      ray, L, in.pos.xy, starSoft, zenLin, horLin,
      atmoLin, cloudLin, cloudCov, cloudQual, atmo, atmoDensity,
      dayFactor, twilight, sunTrans, max(120.0, s.cloudShellParams.x), s.sunDir.w,
      s.east.w, s.north.w, s.anchorDir.xyz, s.east.xyz, s.north.xyz,
      vec2<f32>(s.auroraLowerCol.w, s.auroraCoreCol.w), s.auroraUpperCol.w,
      u32(s.anchorDir.w) + 991u, s.planet, s.cloudRegimeA, s.cloudRegimeB, s.cloudRegimeC
    );
    if (cRes.alpha > 0.001) {
      sky = mix(sky, cRes.rgb, cRes.alpha);
    }
    sky = sky + cRes.godRays * (0.35 + 0.65 * cRes.trans);
  }

  // Ground-hemisphere subtle fallback tint if looking below horizon
  if (elev < 0.0) {
    let belowT = smoothstep(0.0, -0.25, elev);
    sky = mix(sky, horLin * (0.14 + 0.36 * dayFactor), belowT * 0.85);
  }

  // Underwater deep solvent backdrop outside Snell's window (never shows dry sky below horizon)
  if (s.underwaterColor.w > 0.0) {
    let subDepth = clamp(s.underwaterColor.w / 180.0, 0.0, 1.0);
    let deepCol = pow(max(s.underwaterColor.rgb, vec3<f32>(0.0)), vec3<f32>(2.2)) * (0.20 + 0.80 * dayFactor);
    let skyThroughWindow = mix(sky, deepCol, smoothstep(0.0, 0.95, subDepth) * 0.65);
    let outsideWindow = 1.0 - smoothstep(0.46, 0.66, elev);
    sky = mix(skyThroughWindow, deepCol, outsideWindow);
  }

  return vec4<f32>(clamp(sky, vec3<f32>(0.0), vec3<f32>(16.0)), 1.0);
}
