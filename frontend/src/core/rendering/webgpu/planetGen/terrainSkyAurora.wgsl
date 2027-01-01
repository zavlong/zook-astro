// Zook Astro — Curved-Thermosphere Polychromatic Volumetric Sky Aurora (WGSL)
//
// Concatenated after `samplePlanet.wgsl` and before `terrainSkyDome.wgsl` so it reuses
// `fbm3D` and `hash3f` directly with zero duplicate noise code.
// - Intersects a curved `95–290 km` planetary thermosphere shell (so aurora ovals arch
//   organically down to the horizon instead of stopping at a flat box edge).
// - 28-step jittered volumetric raymarch with domain-warped undulating curtains,
//   crisp luminous lower fringes, field-aligned altitude shear & ray striations,
//   polychromatic spatial-patch + spectroscopic O I / N2+ coloring, and
//   hue-preserving HDR shoulder compression (vivid bloom, ZERO white-out!).

fn intersectAuroraShell(rayY: f32, rKm: f32, hKm: f32) -> f32 {
  let rShell = rKm + hKm;
  let b = rKm * rayY;
  let disc = max(0.0, b * b + rShell * rShell - rKm * rKm);
  return max(0.0, -b + sqrt(disc));
}

fn evalPolychromaticSkyAurora(
  ray: vec3<f32>,
  sunElev: f32,
  atmo: f32,
  pressureBar: f32,
  timeSec: f32,
  auroraIntensity: f32,
  anchorDir: vec3<f32>,
  auroraGeo: vec4<f32>,
  lowerCol: vec3<f32>,
  coreCol: vec3<f32>,
  upperCol: vec3<f32>,
  seed: u32,
  jitter: f32
) -> vec3<f32> {
  if (auroraIntensity <= 0.01 || ray.y <= 0.012 || (pressureBar < 0.008 && atmo < 0.06)) {
    return vec3<f32>(0.0);
  }

  // Physically realistic twilight/night ramp in AUTO; subtle storm arc at low/mid sun in VIVID.
  let nightVis = 1.0 - smoothstep(-0.14, 0.16, sunElev);
  let vividBoost = smoothstep(1.35, 1.65, auroraIntensity);
  let dayFloor = vividBoost * 0.24 * (1.0 - smoothstep(0.30, 0.72, sunElev));

  // Observer geomagnetic latitude vs dipole L-shell auroral oval latitude
  let ovalLatRad = clamp(auroraGeo.x, 0.58, 1.48);
  let dipoleTiltRad = auroraGeo.y;
  let magY = anchorDir.x * sin(dipoleTiltRad) + anchorDir.y * cos(dipoleTiltRad);
  let magLatRad = asin(clamp(abs(magY), 0.0, 1.0));
  let hemiSign = select(-1.0, 1.0, magY >= 0.0);
  let deltaLat = magLatRad - ovalLatRad;
  let ovalEnv = exp(-pow(max(0.0, abs(deltaLat) - 0.14) / 0.44, 2.0));
  let latGain = max(ovalEnv, vividBoost * 0.92);
  let poleShift = clamp(-deltaLat * hemiSign * 2.2, -1.25, 1.25) * (1.0 - vividBoost * 0.75);

  let vis = max(nightVis, dayFloor) * clamp(auroraIntensity, 0.0, 1.75) * latGain;
  if (vis <= 0.005) {
    return vec3<f32>(0.0);
  }

  let rRefKm: f32 = 6371.0;
  let hBottomKm: f32 = 95.0;
  let hTopKm: f32 = 290.0;
  let hSpanKm: f32 = hTopKm - hBottomKm;
  let rBottomKm: f32 = rRefKm + hBottomKm;

  let tEnter = intersectAuroraShell(ray.y, rRefKm, hBottomKm);
  let tExit = intersectAuroraShell(ray.y, rRefKm, hTopKm);
  let marchLen = min(680.0, max(12.0, tExit - tEnter));
  let dt = marchLen / 28.0;

  let ovalYaw = (hash3f(i32(seed & 1023u), 17, 31, seed) - 0.5) * 0.7;
  let cy = cos(ovalYaw);
  let sy = sin(ovalYaw);
  let driftT = timeSec * 0.045;
  let isGasWorld = auroraGeo.w > 0.5;

  // Gas-driven spectroscopic emission anchors with gentle polychromatic modulation
  let coreCyanShift = mix(coreCol, vec3<f32>(0.14, 0.96, 1.04), select(0.45, 0.35, isGasWorld));
  let coreVioletShift = mix(coreCol, lowerCol, 0.55);
  let coreGoldShift = mix(coreCol, vec3<f32>(0.68, 1.18, 0.42), 0.38);
  let upperAltShift = mix(upperCol, vec3<f32>(0.74, 0.18, 0.88), select(0.42, 0.55, isGasWorld));

  var acc = vec3<f32>(0.0);
  for (var i: i32 = 0; i < 28; i = i + 1) {
    let tCur = tEnter + (f32(i) + jitter) * dt;
    let p = ray * tCur;
    let rCur = length(vec3<f32>(p.x, p.y + rRefKm, p.z));
    let hNorm = clamp((rCur - rBottomKm) / hSpanKm, 0.0, 1.0);

    // Rotate into geomagnetic oval frame + apply poleward magnetic field-line altitude shear
    let pRot = vec2<f32>(p.x * cy - p.z * sy, p.x * sy + p.z * cy);
    let pShear = pRot - vec2<f32>(0.0, hNorm * 38.0);
    let qXZ = pShear * 0.0042;

    // 2-octave domain warp for organic billowing Alfvén-wave curtain folds
    let warp1 = fbm3D(vec3<f32>(qXZ.x * 0.85 + driftT * 0.6, driftT * 0.35, qXZ.y * 0.85 - driftT * 0.4), seed + 311u, 2) - 0.5;
    let warp2 = fbm3D(vec3<f32>(qXZ.x * 1.9 - driftT * 0.5 + warp1 * 1.4, driftT * 0.45, qXZ.y * 1.9 + driftT * 0.55), seed + 977u, 2) - 0.5;

    // Two sinuous overlapping ribbons shifted poleward when equatorward of the L-shell oval
    let foldA = abs(qXZ.y + poleShift + sin(qXZ.x * 2.1 + driftT * 2.2) * 0.36 + warp1 * 0.82 + warp2 * 0.26 - 0.30);
    let foldB = abs((qXZ.y + poleShift) * 0.92 + cos(qXZ.x * 1.65 - driftT * 1.7 + 1.4) * 0.44 + warp1 * 0.68 - warp2 * 0.30 + 0.38);
    let wA = mix(0.055, 0.18, hNorm);
    let wB = mix(0.068, 0.20, hNorm);
    let ribbonA = exp(-pow(max(0.0, foldA / wA), 2.2));
    let ribbonB = exp(-pow(max(0.0, foldB / wB), 2.0)) * 0.55;
    let curtain = ribbonA + ribbonB;
    if (curtain <= 0.006) {
      continue;
    }

    // Vertical field-aligned electron precipitation ray striations + substorm gaps
    let striaPos = vec3<f32>(qXZ.x * 12.0 + warp1 * 4.2 + driftT * 1.4, hNorm * 0.85, qXZ.y * 8.5 + warp2 * 2.8 - driftT * 0.8);
    let rayN = clamp(fbm3D(striaPos, seed + 2741u, 2), 0.0, 1.0);
    let rays = 0.42 + 0.78 * pow(rayN, 1.45);
    let patchGate = smoothstep(0.24, 0.72, fbm3D(vec3<f32>(qXZ.x * 0.48 - driftT * 0.3, hNorm * 0.3, qXZ.y * 0.48 + driftT * 0.25), seed + 4019u, 2));

    let lowEdge = smoothstep(0.0, 0.085, hNorm);
    let upperFalloff = exp(-max(0.0, hNorm - 0.10) * 2.75);
    let stepDensity = curtain * rays * (0.28 + 0.72 * patchGate) * lowEdge * upperFalloff;
    if (stepDensity <= 0.004) {
      continue;
    }

    // Polychromatic 2-channel spatial patch color variation driven by body atmospheric gases
    let polyA = fbm3D(vec3<f32>(qXZ.x * 0.55 + driftT * 0.22, 0.3, qXZ.y * 0.55 - driftT * 0.18), seed + 5113u, 2);
    let polyB = fbm3D(vec3<f32>(qXZ.x * 0.62 - driftT * 0.16, 1.7, qXZ.y * 0.62 + driftT * 0.24), seed + 6229u, 2);

    var tintCol: vec3<f32>;
    if (isGasWorld) {
      let gMid = mix(lowerCol, coreCol, smoothstep(0.28, 0.74, polyA));
      tintCol = mix(gMid, upperCol, smoothstep(0.42, 0.85, hNorm * 0.75 + polyB * 0.35));
    } else {
      let coreA = mix(coreCol, coreCyanShift, smoothstep(0.36, 0.76, polyA) * 0.48);
      let coreB = mix(coreA, coreVioletShift, smoothstep(0.48, 0.84, polyB) * 0.34);
      let coreC = mix(coreB, coreGoldShift, smoothstep(0.62, 0.90, rayN * 0.7 + ribbonA * 0.35) * 0.28);
      let withLower = mix(lowerCol, coreC, smoothstep(0.03, 0.16, hNorm));
      let highTint = mix(upperCol, upperAltShift, smoothstep(0.32, 0.72, polyB));
      tintCol = mix(withLower, highTint, smoothstep(0.44, 0.82, hNorm));
    }

    // Step weight normalized by march thickness so grazing horizon arcs never over-accumulate
    acc = acc + tintCol * (stepDensity * (dt / 120.0));
  }

  let horizFade = smoothstep(0.015, 0.16, ray.y);
  let rawAurora = acc * vis * horizFade * 1.65;
  // Hue-preserving HDR shoulder compression prevents ACES white-out while keeping vivid bloom
  let aLuma = dot(rawAurora, vec3<f32>(0.2126, 0.7152, 0.0722));
  return rawAurora / (1.0 + aLuma * 0.55);
}
