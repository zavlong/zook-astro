// Zook Astro — Procedural 3DGS First-Person Sky Aurora Curtains & Gas-Giant Cloud Canyons (WGSL)
//
// Concatenated after `samplePlanet.wgsl` + `planetCellNoise.wgsl`.
// Reuses `terrainEmitBGL` identically (`@binding(0..10)`) with zero changes to `SplatEmitUniforms`:
//  - Mode A (`!isNoSurface && pressureBar > 0.02`): First-Person overhead 3DGS aurora curtains
//    (`10k–28k` vertically elongated pleated light curtains across `alt = 320..950 m`,
//    `radius = 500..2200 m`), firing cleanly at twilight/night (`u.sunDir.y < 0.30`) with
//    spectroscopic HDR radiance (`1.4..3.8`): `427.8 nm` violet -> `557.7 nm` emerald -> `630.0 nm` crimson.
//  - Mode B (`isNoSurface > 0.5`): Gas-Giant atmospheric float-probe 3DGS cloud canyons
//    (`32k–96k` billowing wind-sheared ammonia/methane storm towers, deep layered cloud shelves,
//    and warm internal electrical storm lightning flashes surging around the viewer).

struct TerrainUniforms {
  viewProj: mat4x4<f32>, planet: PlanetParams, anchorDir: vec4<f32>, east: vec4<f32>, north: vec4<f32>,
  cameraMeta: vec4<f32>, sunDir: vec4<f32>, flags: vec4<f32>, oceanDeep: vec4<f32>, oceanShallow: vec4<f32>,
  landLow: vec4<f32>, landHigh: vec4<f32>, flora: vec4<f32>, ice: vec4<f32>, atmo: vec4<f32>,
  starColor: vec4<f32>, skyHorizon: vec4<f32>, extra: vec4<f32>, anchorCell: vec4<i32>, anchorFrac: vec4<f32>,
  tileRelCam: vec4<f32>, colonyMeta: vec4<f32>, colonyColor: vec4<f32>, colonyStyle: vec4<f32>,
};

struct ClipmapRingMeta {
  originCellSkirt: vec4<f32>, innerBounds: vec4<f32>, morphMeta: vec4<u32>, flags: vec4<u32>,
};

struct SplatAttr { scaleAlpha: vec4<f32>, quatColor: vec4<u32> };

// Locked 192-byte cross-worker `SplatEmitUniforms` layout (identical to `terrainAtmoDustAndClouds.wgsl`).
struct SplatEmitUniforms {
  counts: vec4<u32>,           // .x = maxSplats, .y = nearCanopyCap, .z = terrainSubDiv, .w = grassBladeBudget
  treeCfg: vec4<u32>,          // .x = lod0Puffs, .y = lod1Puffs, .z = fullTerrainMode, .w = ringCount
  env: vec4<f32>,              // .x = cloudCov, .y = timeSec, .z = sizeScale, .w = lodScale
  camMeta: vec4<f32>,          // .x = hasBio, .y = hasLiquid, .z = isMolten, .w = isNoSurface
  windMeta: vec4<f32>,         // .x = windStrength, .y = pixelRad, .z = skyCloudCount, .w = cloudQualityInt
  gustTimes: vec4<f32>,        // last 4 manual gust timestamps (-99 if inactive)
  cloudColor: vec4<f32>,       // .rgb = cloud albedo, .w = planetRadiusM
  wake0: vec4<f32>, wake1: vec4<f32>, wake2: vec4<f32>,
  extraCounts: vec4<u32>,      // .x = atmoDustSplats, .y = skyCloudSplats, .z = grassMaxCap, .w = packedCamFwdEN
  shadowOriginSpan: vec4<f32>, // .x = camAnchorEast, .y = camAnchorNorth, .z = shadowSpanM, .w = 1/max(0.24, sunDir.y)
};

@group(0) @binding(0) var<uniform> u: TerrainUniforms;
@group(0) @binding(1) var<uniform> se: SplatEmitUniforms;
@group(0) @binding(2) var<storage, read> ringMeta: array<ClipmapRingMeta>;
@group(0) @binding(3) var<storage, read> bakedSamples: array<vec4<f32>>;
@group(0) @binding(4) var<storage, read> bakedLandforms: array<vec4<f32>>;
@group(0) @binding(5) var<storage, read> bakedNormals: array<vec4<f32>>;
@group(0) @binding(6) var<storage, read_write> splatPosShape: array<vec4<f32>>;
@group(0) @binding(7) var<storage, read_write> splatAttrs: array<SplatAttr>;
@group(0) @binding(8) var<storage, read_write> emittedCount: atomic<u32>;
@group(0) @binding(9) var canopyShadowTex: texture_2d<f32>;
@group(0) @binding(10) var canopyShadowSampler: sampler;

fn saHash1(n: u32) -> f32 {
  var x = ((n >> 16u) ^ n) * 0x45d9f3bu;
  x = ((x >> 16u) ^ x) * 0x45d9f3bu;
  x = (x >> 16u) ^ x;
  return f32(x & 0x00ffffffu) / 16777216.0;
}

fn saHash3(seed: u32) -> vec3<f32> {
  return vec3<f32>(
    saHash1(seed * 747796405u + 2891336453u),
    saHash1(seed * 277803737u + 1442695041u),
    saHash1(seed * 374761393u + 668265263u)
  );
}

fn saQuatFromBasis(c0: vec3<f32>, c1: vec3<f32>, c2: vec3<f32>) -> vec4<f32> {
  let tr = c0.x + c1.y + c2.z;
  var q: vec4<f32>;
  if (tr > 0.0) {
    let sc = sqrt(max(1e-8, tr + 1.0)) * 2.0;
    q = vec4<f32>((c1.z - c2.y) / sc, (c2.x - c0.z) / sc, (c0.y - c1.x) / sc, 0.25 * sc);
  } else if (c0.x > c1.y && c0.x > c2.z) {
    let sc = sqrt(max(1e-8, 1.0 + c0.x - c1.y - c2.z)) * 2.0;
    q = vec4<f32>(0.25 * sc, (c1.x + c0.y) / sc, (c2.x + c0.z) / sc, (c1.z - c2.y) / sc);
  } else if (c1.y > c2.z) {
    let sc = sqrt(max(1e-8, 1.0 + c1.y - c0.x - c2.z)) * 2.0;
    q = vec4<f32>((c1.x + c0.y) / sc, 0.25 * sc, (c2.y + c1.z) / sc, (c2.x - c0.z) / sc);
  } else {
    let sc = sqrt(max(1e-8, 1.0 + c2.z - c0.x - c1.y)) * 2.0;
    q = vec4<f32>((c2.x + c0.z) / sc, (c2.y + c1.z) / sc, 0.25 * sc, (c0.y - c1.x) / sc);
  }
  return normalize(q);
}

fn saWriteSplat(
  slot: u32,
  pos: vec3<f32>,
  shapeAmt: f32,
  scaleV: vec3<f32>,
  alphaV: f32,
  qIn: vec4<f32>,
  rgbIn: vec3<f32>,
  flagsF: f32
) {
  let q = normalize(qIn);
  let rgb = clamp(rgbIn, vec3<f32>(0.0), vec3<f32>(16.0));
  splatPosShape[slot] = vec4<f32>(pos, shapeAmt);
  splatAttrs[slot] = SplatAttr(
    vec4<f32>(max(scaleV, vec3<f32>(0.001)), clamp(alphaV, 0.0, 1.0)),
    vec4<u32>(pack2x16float(q.xy), pack2x16float(q.zw), pack2x16float(rgb.rg), pack2x16float(vec2<f32>(rgb.b, flagsF)))
  );
}

fn saWrapEN(raw: vec2<f32>, anchorEN: vec2<f32>, spanM: f32) -> vec2<f32> {
  let boxW = spanM * 2.0;
  return anchorEN + (fract((raw - anchorEN) / boxW + vec2<f32>(0.5)) - vec2<f32>(0.5)) * boxW;
}

// Evaluates Mode A travelling Alfvén-wave curtain lateral deflection along an arc coordinate `uArc`.
fn saAuroraPleat(uArc: f32, ribbonF: f32, timeSec: f32, seedPhase: f32) -> f32 {
  return sin(uArc * 10.5 + timeSec * 0.68 + ribbonF * 2.2 + seedPhase) * 140.0
       + sin(uArc * 21.0 - timeSec * 1.14 + ribbonF * 3.7) * 56.0
       + cos(uArc * 37.0 + timeSec * 1.88 - seedPhase * 1.4) * 24.0;
}

// Evaluates Mode B volumetric gas-giant cloud-canyon density at anchor position `p` for sun-marching.
fn saGasCanyonDens(p: vec3<f32>, camEN: vec2<f32>, refAlt: f32, canyonAxis: vec2<f32>, canyonPerp: vec2<f32>, windDir: vec2<f32>, windPerp: vec2<f32>, timeSec: f32, seed: u32) -> f32 {
  let relEN = vec2<f32>(p.x, -p.z) - camEN;
  let alongC = dot(relEN, canyonAxis);
  let crossC = dot(relEN, canyonPerp);
  let dy = p.y - refAlt;
  let meander = sin(alongC * 0.00078 + f32(seed & 255u) * 0.05) * 180.0 * smoothstep(220.0, 750.0, abs(alongC));
  let wallT = clamp((abs(crossC - meander) - 320.0) / 380.0, 0.0, 1.0);
  let canyonWall = smoothstep(0.0, 1.0, sqrt(wallT));
  let shelfEnv = smoothstep(-680.0, -560.0, dy) * (1.0 - smoothstep(-280.0, -190.0, dy));
  let towerEnv = canyonWall * smoothstep(-400.0, -160.0, dy) * (1.0 - smoothstep(520.0, 820.0, dy));
  let en = vec2<f32>(p.x, -p.z);
  let q = vec3<f32>((dot(en, windDir) - timeSec * 22.0) * 0.00052, dy * 0.00092, dot(en, windPerp) * 0.00084);
  let billow = fbm3D(q, seed + 613u, 3);
  let turret = ridgedFbm3D(q * 1.95 + vec3<f32>(2.4, -1.7, 3.1), seed + 1481u, 2);
  let rawD = mix(billow, turret, 0.42) * max(shelfEnv * 0.92, towerEnv);
  return smoothstep(0.16, 0.60, rawD);
}

// Mode A: Ground First-Person Overhead 3DGS Aurora Curtains (`10k–28k` splats, `alt = 320..950 m`).
fn emitOverheadAurora(idx: u32, totalSlots: u32) {
  let pressureBar = max(0.0, u.cameraMeta.z);
  let sunY = normalize(u.sunDir.xyz).y;
  if (pressureBar <= 0.02 || sunY >= 0.30 || idx >= 28672u) { return; }

  let nightVis = 1.0 - smoothstep(-0.08, 0.30, sunY);
  if (nightVis <= 0.01) { return; }

  let seed = u.planet.planetSeed;
  let seedPhase = f32(seed & 0xfffu) * 0.0061;
  let timeSec = se.env.y;
  let sizeMul = clamp(se.env.z, 0.65, 1.55);

  let camEN = vec2<f32>(-u.tileRelCam.x, u.tileRelCam.z);
  let camAltM = -u.tileRelCam.y;
  let latAbs = abs(u.anchorDir.y);
  let latBoost = mix(0.68, 1.32, smoothstep(0.42, 0.88, latAbs));

  // Partition threads evenly across 6 nested folded sky curtains spanning `500..2200 m`
  let ribbonCount: u32 = 6u;
  let ribbonId = idx % ribbonCount;
  let alongIdx = idx / ribbonCount;
  let perRibbon = max(1u, min(totalSlots, 28672u) / ribbonCount);
  let ribbonF = f32(ribbonId);

  let h = saHash3(idx * 1664525u + seed * 1013904223u + 911u);
  let h2 = saHash3(idx * 2246822519u + seed * 3266489917u + 3571u);

  // Orient curtain bands roughly East-West (geomagnetic oval azimuth) with organic per-planet yaw
  let ovalYaw = (saHash1(seed + 419u) - 0.5) * 0.55 + (ribbonF - 2.5) * 0.08;
  let arcAxis = vec2<f32>(cos(ovalYaw), sin(ovalYaw));
  let crossAxis = vec2<f32>(-arcAxis.y, arcAxis.x);

  // Poleward offset places curtains sweeping majestically across upper sky dome (`500..2200 m`)
  let poleSign = select(1.0, -1.0, u.anchorDir.y < 0.0);
  let bandOffM = (520.0 + ribbonF * 285.0 + (h2.x - 0.5) * 58.0) * poleSign;
  let uArc = (f32(alongIdx) + h.x) / f32(perRibbon) - 0.5;
  let arcLenM = 2800.0 + ribbonF * 340.0;

  let pleat = saAuroraPleat(uArc, ribbonF, timeSec, seedPhase);
  let pleatStep = saAuroraPleat(uArc + 0.004, ribbonF, timeSec, seedPhase);
  let swayCurve = sin(uArc * 4.4 + ribbonF * 1.15 + seedPhase) * 260.0;
  let swayStep = sin((uArc + 0.004) * 4.4 + ribbonF * 1.15 + seedPhase) * 260.0;

  let posEN = camEN + arcAxis * (uArc * arcLenM) + crossAxis * (bandOffM + swayCurve + pleat);
  let nextEN = camEN + arcAxis * ((uArc + 0.004) * arcLenM) + crossAxis * (bandOffM + swayStep + pleatStep);
  let horizDist = length(posEN - camEN);
  if (horizDist < 460.0 || horizDist > 2280.0) { return; }

  // Vertical curtain altitude strictly in `[320..950 m]` above camera elevation
  let hFrac = pow(max(1e-5, h.y), 1.08);
  let baseWave = sin(uArc * 8.5 - timeSec * 0.52 + ribbonF * 1.7) * 42.0;
  let curtainBottom = camAltM + clamp(330.0 + ribbonF * 26.0 + baseWave, 320.0, 490.0);
  let curtainHeight = 360.0 + sin(uArc * 5.2 + ribbonF * 2.1) * 55.0 + h2.y * 65.0;
  let altM = min(camAltM + 950.0, curtainBottom + hFrac * curtainHeight);

  let anchorPos = vec3<f32>(posEN.x, altM, -posEN.y);
  let sight = anchorPos + u.tileRelCam.xyz;
  let clip = u.viewProj * vec4<f32>(sight, 1.0);
  if (clip.w <= 1.0) { return; }
  let ndc = clip.xy / clip.w;
  if (abs(ndc.x) > 1.44 || abs(ndc.y) > 1.44) { return; }

  // Electron precipitation ray striations + downward travelling substorm waves
  let rayWave = pow(max(0.0, 0.5 + 0.5 * sin(uArc * 72.0 + pleat * 0.018 + timeSec * 1.95 + ribbonF * 2.4)), 2.1);
  let fineRay = pow(max(0.0, 0.5 + 0.5 * sin(uArc * 138.0 - timeSec * 3.10 + h.z * 6.283)), 1.7);
  let surge = 0.55 + 0.45 * sin(uArc * 9.0 - timeSec * 0.58 + ribbonF * 1.9 + seedPhase);
  let precip = 0.72 + 0.28 * sin(hFrac * 9.0 + timeSec * 4.4 + h2.z * 6.283);
  let rayEnergy = clamp((rayWave * 0.65 + fineRay * 0.35) * surge * precip, 0.10, 1.35);

  let rangeFade = smoothstep(460.0, 640.0, horizDist) * (1.0 - smoothstep(1760.0, 2260.0, horizDist));
  let endFade = 1.0 - smoothstep(0.36, 0.50, abs(uArc));
  let vEnv = smoothstep(0.0, 0.10, hFrac) * (1.0 - smoothstep(0.58, 1.0, hFrac) * 0.80);

  let tang2 = normalize(nextEN - posEN);
  let tang3 = vec3<f32>(tang2.x, 0.0, -tang2.y);
  // Slight magnetic field-line inclination (~8 deg poleward lean)
  let upRay3 = normalize(vec3<f32>(crossAxis.x * 0.14 * poleSign, 1.0, -crossAxis.y * 0.14 * poleSign));
  let norm3 = normalize(cross(tang3, upRay3));
  let orthoTang3 = normalize(cross(upRay3, norm3));
  let q = saQuatFromBasis(orthoTang3, upRay3, norm3);

  // Edge-on drapery folding concentrates apparent column optical depth naturally
  let viewDir = normalize(sight);
  let edgeView = clamp(1.0 - abs(dot(viewDir, norm3)), 0.0, 1.0);
  let draperyBoost = 0.65 + pow(edgeView, 1.6) * 1.15;

  let alpha = clamp(
    (0.048 + rayEnergy * 0.092) * rangeFade * endFade * vEnv * nightVis * (0.72 + edgeView * 0.48),
    0.0,
    0.165
  );
  if (alpha < 0.005) { return; }

  let slot = atomicAdd(&emittedCount, 1u);
  if (slot >= se.counts.x) { return; }

  // Spectroscopically accurate O I / N2+ altitude ramp (`space-physics`):
  // `427.8 nm` violet-magenta lower border -> `557.7 nm` emerald green core -> `630.0 nm` crimson upper rays
  let colViolet = vec3<f32>(0.96, 0.22, 1.72);
  let colEmerald = vec3<f32>(0.14, 1.88, 0.62);
  let colCrimson = vec3<f32>(1.78, 0.16, 0.30);
  let tCore = smoothstep(0.07, 0.20, hFrac);
  let tUpper = smoothstep(0.55, 0.78, hFrac);
  let specCol = mix(mix(colViolet, colEmerald, tCore), colCrimson, tUpper);

  // Linear HDR radiance `1.4..3.8` for crisp ACES + bloom glow in `terrainHdrPost.wgsl`
  let hdrGain = clamp((1.42 + rayEnergy * 1.55 + draperyBoost * 0.48) * nightVis * latBoost, 1.10, 3.85);
  let finalRgb = specCol * hdrGain;

  let densityScale = sqrt(18432.0 / f32(max(4096u, min(totalSlots, 28672u))));
  let segW = (24.0 + h2.x * 22.0) * densityScale * sizeMul;
  let rayH = (82.0 + hFrac * 96.0 + h2.y * 44.0) * sizeMul;
  let thickM = max(6.5, segW * 0.32);

  saWriteSplat(slot, anchorPos, 0.0, vec3<f32>(segW, rayH, thickM), alpha, q, finalRgb, 1.0);
}

// Mode B: Gas-Giant Atmospheric Float-Probe 3DGS Cloud Canyons (`32k–96k` splats).
fn emitGasGiantCloudCanyons(idx: u32, totalSlots: u32) {
  let maxGas = min(totalSlots, 98304u);
  if (idx >= maxGas) { return; }

  let seed = u.planet.planetSeed;
  let timeSec = se.env.y;
  let sizeMul = clamp(se.env.z, 0.65, 1.6);
  let windStr = clamp(se.windMeta.x, 0.2, 2.0);
  let camEN = vec2<f32>(-u.tileRelCam.x, u.tileRelCam.z);
  let camAltM = -u.tileRelCam.y;

  let h = saHash3(idx * 1664525u + seed * 1013904223u + 1237u);
  let h2 = saHash3(idx * 2246822519u + seed * 3266489917u + 4817u);
  let h3 = saHash3(idx * 374761393u + seed * 668265263u + 7919u);

  let windAng = saHash1(seed + 823u) * 6.2831853;
  let windDir = vec2<f32>(cos(windAng), sin(windAng));
  let windPerp = vec2<f32>(-windDir.y, windDir.x);
  let rawFwd = unpack2x16float(se.extraCounts.w);
  let fwdLen = length(rawFwd);
  let canyonAxis = select(vec2<f32>(0.0, 1.0), rawFwd / max(fwdLen, 1e-5), fwdLen > 0.05);
  let canyonPerp = vec2<f32>(-canyonAxis.y, canyonAxis.x);

  // 4-lane 2-scale canyon partition: 0..2 abyssal shelves, 3..5 macro cliffs, 6..8 crisp turrets, 9 cirrus
  let lane = idx % 10u;
  let isShelf = lane < 3u;
  let isMacroWall = lane >= 3u && lane < 6u;
  let isTurret = lane >= 6u && lane < 9u;
  let isCirrus = lane == 9u;

  let spanM = select(2200.0, 2600.0, isCirrus);
  let jetSpeed = select(select(select(42.0, 24.0, isTurret), 20.0, isMacroWall), 14.0, isShelf) * (0.75 + windStr * 0.45);
  let rawEN = (h.xy - vec2<f32>(0.5)) * spanM * 2.0 + windDir * (timeSec * jetSpeed);
  var posEN = saWrapEN(rawEN, camEN, spanM);

  // Align open flight corridor to camera forward (`meander == 0` around viewer)
  let relEN = posEN - camEN;
  let alongC = dot(relEN, canyonAxis);
  let crossC = dot(relEN, canyonPerp);
  let meander = sin(alongC * 0.00078 + f32(seed & 255u) * 0.05) * 180.0 * smoothstep(220.0, 750.0, abs(alongC));
  let canyonDist = abs(crossC - meander);
  let wallSide = select(-1.0, 1.0, crossC >= meander);

  var altOff: f32 = 0.0;
  var heightFrac: f32 = 0.5;
  var scaleV = vec3<f32>(80.0, 40.0, 60.0);
  var baseAlpha: f32 = 0.24;
  var alphaCap: f32 = 0.46;
  var shapeAmount: f32 = 0.22;

  if (isShelf) {
    // Deep terraced abyssal cloud decks beneath the probe (`-620..-240 m`)
    let deckStep = floor(h.z * 4.0);
    altOff = clamp(-580.0 + deckStep * 100.0 + (h2.x - 0.5) * 64.0 + canyonDist * 0.015, -620.0, -240.0);
    heightFrac = clamp((altOff + 640.0) / 1380.0, 0.04, 0.42);
    let wR = (28.0 + h2.y * 30.0) * sizeMul;
    scaleV = vec3<f32>(wR * (2.1 + h2.z * 1.1), wR * (0.34 + h3.x * 0.18), wR * (1.15 + h3.y * 0.45));
    baseAlpha = mix(0.26, 0.46, h2.x);
    alphaCap = 0.48;
    shapeAmount = 0.24;
  } else if (isMacroWall) {
    // Towering macro storm canyon cliffs flanking open corridor (`360..1150 m`)
    if (canyonDist < 360.0) {
      let pushedDist = 360.0 + h2.x * 790.0;
      posEN = posEN + canyonPerp * (wallSide * (pushedDist - canyonDist));
    }
    altOff = clamp(-320.0 + h.z * 1040.0, -320.0, 720.0);
    heightFrac = clamp((altOff + 360.0) / 1120.0, 0.06, 1.0);
    let wR = (32.0 + h2.y * 34.0) * sizeMul;
    let shearStretch = 1.18 + heightFrac * 0.62 + h2.z * 0.34;
    scaleV = vec3<f32>(wR * shearStretch, wR * (0.88 + h3.x * 0.52), wR * (0.82 + h3.y * 0.32));
    baseAlpha = mix(0.26, 0.46, 0.40 + 0.60 * h3.z);
    alphaCap = 0.46;
    shapeAmount = 0.22;
  } else if (isTurret) {
    // Crisp inner-wall cauliflower cumulus turrets (`340..780 m`)
    let turretDist = 340.0 + pow(max(1e-5, h2.x), 1.28) * 440.0;
    posEN = camEN + canyonAxis * alongC + canyonPerp * (meander + wallSide * turretDist);
    altOff = -140.0 + h.z * 700.0;
    heightFrac = clamp((altOff + 360.0) / 1120.0, 0.16, 0.94);
    let wR = (14.0 + h2.y * 18.0) * sizeMul;
    scaleV = vec3<f32>(wR * (1.12 + h2.z * 0.42), wR * (0.94 + h3.x * 0.50), wR * (0.86 + h3.y * 0.34));
    baseAlpha = mix(0.40, 0.65, 0.35 + 0.65 * h3.z);
    alphaCap = 0.65;
    shapeAmount = 0.34;
  } else {
    // High wind-sheared ammonia/methane cirrus streaks (`+420..+1100 m`)
    altOff = 420.0 + h.z * 680.0;
    heightFrac = clamp(0.74 + h.z * 0.26, 0.72, 1.0);
    let wR = (55.0 + h2.y * 55.0) * sizeMul;
    scaleV = vec3<f32>(wR * (3.8 + h2.z * 1.6), wR * 0.14, wR * (0.64 + h3.y * 0.30));
    baseAlpha = mix(0.06, 0.14, h2.x);
    alphaCap = 0.14;
    shapeAmount = 0.04;
  }

  let anchorPos = vec3<f32>(posEN.x, camAltM + altOff, -posEN.y);
  let sight = anchorPos + u.tileRelCam.xyz;
  let camDist = length(sight);
  if (camDist < 260.0 || camDist > spanM * 1.08) { return; }

  let clip = u.viewProj * vec4<f32>(sight, 1.0);
  if (clip.w <= 1.0) { return; }
  let ndc = clip.xy / clip.w;
  if (abs(ndc.x) > 1.48 || abs(ndc.y) > 1.48) { return; }

  // Sculpt crisp cauliflower silhouettes; nudge probe into canyon cliff along `canyonPerp`
  let densPos = select(anchorPos, anchorPos + vec3<f32>(canyonPerp.x * wallSide * 65.0, 0.0, -canyonPerp.y * wallSide * 65.0), isMacroWall || isTurret);
  let densHere = saGasCanyonDens(densPos, camEN, camAltM, canyonAxis, canyonPerp, windDir, windPerp, timeSec, seed);
  let shelfFloor = (1.0 - smoothstep(-520.0, -250.0, altOff)) * 0.46;
  let keepDens = select(select(densHere, max(densHere, shelfFloor), isShelf), max(densHere, 0.36 * h2.z), isCirrus);
  if (keepDens < 0.08) { return; }

  let nearFade = smoothstep(260.0, 440.0, camDist);
  let farFade = 1.0 - smoothstep(spanM * 0.58, spanM * 0.96, length(posEN - camEN));
  let densityScale = sqrt(65536.0 / f32(max(16384u, maxGas)));
  let densGain = select(clamp(0.45 + keepDens * 0.95, 0.0, 1.25), keepDens, isCirrus);
  let alpha = clamp(baseAlpha * densGain * nearFade * farFade * min(1.30, densityScale), 0.0, alphaCap);
  if (alpha < 0.006) { return; }

  let slot = atomicAdd(&emittedCount, 1u);
  if (slot >= se.counts.x) { return; }

  // Wind-sheared orientation with billowing updraft tilt on macro walls and cauliflower turrets
  let yawJitter = select((h3.x - 0.5) * 0.46, (h3.x - 0.5) * 0.16, isCirrus);
  let shearAng = windAng + yawJitter;
  let tiltUp = select(0.0, (h3.y - 0.35) * 0.30, isMacroWall || isTurret);
  let axisX = normalize(vec3<f32>(cos(shearAng), tiltUp, -sin(shearAng)));
  let axisZ = normalize(cross(axisX, vec3<f32>(0.0, 1.0, 0.0)));
  let axisY = normalize(cross(axisZ, axisX));
  let q = saQuatFromBasis(axisX, axisY, axisZ);

  // 4-step sun-marching optical depth through surrounding two-scale canyon cliffs & turrets
  let L = normalize(u.sunDir.xyz);
  var tau: f32 = (1.0 - heightFrac) * 0.72;
  var stepDist = array<f32, 4>(48.0, 140.0, 330.0, 680.0);
  var stepWt = array<f32, 4>(0.95, 0.85, 0.72, 0.56);
  for (var k: u32 = 0u; k < 4u; k = k + 1u) {
    let sp = anchorPos + L * stepDist[k];
    tau = tau + saGasCanyonDens(sp, camEN, camAltM, canyonAxis, canyonPerp, windDir, windPerp, timeSec, seed) * stepWt[k] * 0.68;
  }

  let trans = exp(-tau * 2.25);
  let multiScat = exp(-tau * 0.55) * 0.22;
  let powder = 1.0 - exp(-tau * 2.8) * 0.35;
  let dayFactor = smoothstep(-0.14, 0.32, L.y);
  let termBand = smoothstep(-0.18, 0.04, L.y) * (1.0 - smoothstep(0.04, 0.34, L.y));
  let starTint = mix(vec3<f32>(1.0), u.starColor.rgb, 0.32);

  // High-contrast chemistry-adaptive gas-giant canyon palette
  let isHot = u.planet.eqTemp >= 900.0;
  let isIce = !isHot && (u.atmo.b > u.atmo.r * 1.15 && u.atmo.b > 0.45);
  var deepCol = vec3<f32>(0.05, 0.02, 0.015);
  var midBandCol = vec3<f32>(0.68, 0.30, 0.12) * starTint;
  var litCol = vec3<f32>(1.85, 1.55, 1.15) * starTint;
  if (isIce) {
    deepCol = vec3<f32>(0.025, 0.09, 0.26);
    midBandCol = vec3<f32>(0.14, 0.46, 0.82) * starTint;
    litCol = mix(vec3<f32>(0.42, 0.82, 1.08), vec3<f32>(1.25, 1.48, 1.65), select(heightFrac * 0.52, 0.85, isCirrus)) * starTint;
  } else if (isHot) {
    deepCol = vec3<f32>(0.10, 0.035, 0.05);
    midBandCol = vec3<f32>(0.58, 0.22, 0.14) * starTint;
    litCol = vec3<f32>(1.15, 0.62, 0.36) * starTint;
  }

  let turretBoost = select(1.0, 1.14, isTurret);
  let scatterW = clamp((trans * 0.92 + multiScat) * powder * mix(0.32, 1.32, heightFrac) * turretBoost, 0.0, 1.42);
  let finalCross = dot(posEN - camEN, windPerp);
  let bandStripe = 0.5 + 0.5 * sin(heightFrac * 15.0 + finalCross * 0.0024 + f32(seed & 63u) * 0.1);
  let midTint = mix(deepCol * 1.40, midBandCol, 0.52 + 0.48 * bandStripe) * (0.28 + 0.72 * dayFactor);
  let lowToMid = mix(deepCol * (0.22 + 0.78 * dayFactor), midTint, smoothstep(0.08, 0.46, scatterW));
  var col = mix(lowToMid, litCol, smoothstep(0.40, 0.92, scatterW) * dayFactor);
  let sunsetTint = select(vec3<f32>(1.90, 0.78, 0.30), vec3<f32>(0.75, 0.88, 1.55), isIce);
  col = mix(col, sunsetTint * starTint, termBand * (0.42 + 0.34 * trans));

  // Forward Mie silver/gold storm-crest rim
  let cosSun = max(0.0, dot(normalize(sight), L));
  let mieRim = (pow(cosSun, 12.0) * 1.35 + pow(cosSun, 2.8) * 0.30) * (dayFactor + termBand * 1.1) * (0.35 + 0.65 * trans);
  col = col + mix(litCol, sunsetTint, termBand * 0.72) * mieRim;

  // Hot Jupiter incandescent abyssal thermal glow radiating upward from deep interior
  if (isHot) {
    let abyssGlow = pow(max(0.0, 1.0 - heightFrac), 1.8) * (0.65 + 0.75 * densHere);
    col = col + vec3<f32>(2.45, 0.68, 0.16) * abyssGlow;
  }

  // Vivid amber-gold internal lightning bursts strictly ahead inside flanking storm walls
  var flashCol = vec3<f32>(0.0);
  for (var fIdx: u32 = 0u; fIdx < 6u; fIdx = fIdx + 1u) {
    let fh = saHash3(seed * 131u + fIdx * 4099u + 73u);
    let fFreq = 0.85 + fh.x * 0.75;
    let fPhase = fh.y * 6.28318 + f32(fIdx) * 1.05;
    let strokeA = pow(max(0.0, sin(timeSec * fFreq + fPhase)), 14.0);
    let strokeB = pow(max(0.0, sin(timeSec * fFreq + fPhase - 0.18)), 22.0) * 0.72;
    let pulse = strokeA + strokeB;
    if (pulse > 0.02) {
      let sideSign = select(-1.0, 1.0, (fIdx & 1u) == 0u);
      let alongCell = 420.0 + fh.x * 1230.0;
      let cellMeander = sin(alongCell * 0.00078 + f32(seed & 255u) * 0.05) * 180.0 * smoothstep(220.0, 750.0, abs(alongCell));
      let crossCell = cellMeander + sideSign * (420.0 + fh.z * 460.0);
      let cellEN = camEN + canyonAxis * alongCell + canyonPerp * crossCell;
      let cellPos = vec3<f32>(cellEN.x, camAltM - 40.0 + (fh.y - 0.5) * 440.0, -cellEN.y);
      let dVec = anchorPos - cellPos;
      let d2 = dot(dVec, dVec);
      let halo = exp(-d2 * 0.0000085);
      let coreW = exp(-d2 * 0.000028);
      let ambGold = mix(vec3<f32>(2.2, 1.05, 0.32), vec3<f32>(5.2, 3.4, 1.35), clamp(coreW * 0.85 + 0.15, 0.0, 1.0));
      let boltTint = select(ambGold, vec3<f32>(1.8, 3.4, 5.2), isIce);
      flashCol = flashCol + boltTint * (halo * pulse);
    }
  }
  col = col + min(flashCol, vec3<f32>(4.8, 3.4, 3.8)) * (0.55 + 0.45 * (1.0 - heightFrac));

  // Low aerial perspective haze (`<= 0.18`) preserves crisp mid-canyon cauliflower contrast
  let hazeT = min(0.18, smoothstep(spanM * 0.48, spanM * 0.96, length(posEN - camEN)) * 0.18);
  let hazeCol = mix(deepCol * 0.55, u.skyHorizon.rgb * 0.65, dayFactor);
  col = mix(col, hazeCol, hazeT);

  let maxAxis = camDist * 0.22;
  let finalScale = min(scaleV * min(1.25, densityScale), vec3<f32>(maxAxis));
  saWriteSplat(slot, anchorPos, shapeAmount, finalScale, alpha, q, col, 1.0);
}

@compute @workgroup_size(64, 1, 1)
fn cs_emit_sky_aurora_splats(
  @builtin(global_invocation_id) gid: vec3<u32>,
  @builtin(num_workgroups) numWg: vec3<u32>
) {
  let totalSlots = numWg.x * 64u;
  if (gid.x >= totalSlots || totalSlots == 0u || atomicLoad(&emittedCount) >= se.counts.x) { return; }

  if (se.camMeta.w > 0.5) {
    emitGasGiantCloudCanyons(gid.x, totalSlots);
  } else {
    emitOverheadAurora(gid.x, totalSlots);
  }
}
