// Zook Astro — Stage 5 Pure 3D Volumetric Terrain SDF Field (WGSL)
//
// Strictly pure module (NO `@group` or `@binding` declarations).
// Concatenated after `samplePlanet.wgsl`, `planetCellNoise.wgsl`, and `terrainCityField.wgsl`.
//
// Floating-origin right-handed local render frame:
//   +X = east,  +Y = up (anchorDir),  -Z = north.
//   pAnchor = pRel - tileRelCam, dx = pAnchor.x, dy = pAnchor.y, dn = -pAnchor.z
//   localOffsetM = east * dx + north * dn + anchorDir * dy.
//
// Exports exact 1:1 base planetary elevation (`evalBaseTerrainHeight`) plus continuous
// 3D solid exterior geology (`evalTerrainSdf3D`) with eroded stratified ledges and subtle
// solid cliff buttress/caprock relief, smoothly suppressed inside cities/ports/roads.
// Zero cave/void/hollow carving (`SDF_MAX_CAVE_CARVE_M = 0.0`, `altM < baseH` is always solid).

// Conservative acceleration-grid padding margins (meters) and Lipschitz step scale.
// Every solid buttress/ledge stays strictly below `baseH + SDF_MAX_OVERHANG_LIFT_M`,
// and nothing carves below `baseH` (`SDF_MAX_CAVE_CARVE_M = 0.0`).
const SDF_MAX_CAVE_CARVE_M: f32 = 0.0;
const SDF_MAX_OVERHANG_LIFT_M: f32 = 8.0;
const SDF_LIPSCHITZ_SCALE: f32 = 0.72;

// C² cubic polynomial smooth minimum (Lipschitz-preserving convex gradient blend).
fn sminPoly(a: f32, b: f32, k: f32) -> f32 {
  let kk = max(k, 1e-5);
  let h = max(kk - abs(a - b), 0.0) / kk;
  return min(a, b) - h * h * h * kk * (1.0 / 6.0);
}

// C² cubic polynomial smooth maximum (exact dual of `sminPoly`).
fn smaxPoly(a: f32, b: f32, k: f32) -> f32 {
  let kk = max(k, 1e-5);
  let h = max(kk - abs(a - b), 0.0) / kk;
  return max(a, b) + h * h * h * kk * (1.0 / 6.0);
}

// Cancellation-free spherical radial altitude (meters above datum `R`) and unit sphere direction.
// Avoids catastrophic `sqrt((R+dy)^2 + rHoriz^2) - R` cancellation in `f32`.
fn computeExactSphereAltAndDir(
  dx: f32,
  dy: f32,
  dn: f32,
  anchorDir: vec3<f32>,
  east: vec3<f32>,
  north: vec3<f32>,
  R: f32
) -> vec4<f32> {
  let rHorizSq = dx * dx + dn * dn;
  let rPlusDy = R + dy;
  let rSum = sqrt(rPlusDy * rPlusDy + rHorizSq) + R;
  let altM = (rHorizSq + dy * (2.0 * R + dy)) / max(rSum, 1.0);
  let invR = 1.0 / max(R, 1000.0);
  let dir3D = normalize(anchorDir * (1.0 + dy * invR) + (east * dx + north * dn) * invR);
  return vec4<f32>(dir3D, altM);
}

struct SdfPlanetCtx {
  planet: PlanetParams,
  anchorDir: vec3<f32>,
  R: f32,
  east: vec3<f32>,
  north: vec3<f32>,
  anchorCell: vec3<i32>,
  anchorFrac: vec3<f32>,
  freezingK: f32,
  hasLiquid: f32,
  isNoSurface: f32,
  pressureBar: f32,
  isMolten: f32,
  colonyIntensity: f32,
  cityCount: u32,
  floatingMode: f32,
};

struct BaseTerrainEval {
  elevRefined: f32,
  tempRefined: f32,
  moistRefined: f32,
  heightM: f32,
  landform: vec4<f32>,
};

struct SdfSampleOut {
  dist: f32,
  caveMask: f32,
  overhangMask: f32,
  lavaTubeGlow: f32,
};

// Pure planet-anchored base terrain evaluator (exact 1:1 fidelity with Stage 5 topography).
// Contains the single `samplePlanetDetailed` call site in this module for FXC/Tint safety.
fn evalBaseTerrainHeight(
  dir3D: vec3<f32>,
  localOffsetM: vec3<f32>,
  ctx: SdfPlanetCtx
) -> BaseTerrainEval {
  let R = max(ctx.R, 1000.0);
  let metricR = min(R, 16000000.0);
  let seed = ctx.planet.planetSeed;
  let aCell = ctx.anchorCell;
  let aFrac = ctx.anchorFrac;

  let det = samplePlanetDetailed(dir3D, ctx.planet);
  let s = det.sample;
  let plate = det.plate;
  let midRelief = det.midRelief;

  // Strictly planet-anchored spherical octaves + exact integer-cell metric detail
  let mesoRidge = ridgedFbm3D(dir3D * (metricR / 3800.0), seed + 1409u, 3) - 0.42;
  let localHill = fbm3D(dir3D * (metricR / 720.0), seed + 1877u, 3) - 0.5;
  let cragRidge = ridgedFbm3DPlanetCell(aCell, aFrac, localOffsetM, 7u, seed + 2503u, 2u) - 0.40;
  let microBump = fbm3DPlanetCell(aCell, aFrac, localOffsetM, 5u, seed + 3187u, 2u) - 0.5;

  // Mid-level spherical geomorphology noise map (coupled to plate boundaries)
  let midWarpClose = vec3<f32>(
    fbm3D(dir3D * (metricR / 22000.0), seed + 15803u, 2) - 0.5,
    fbm3D(dir3D * (metricR / 22000.0) + vec3<f32>(4.7, -8.3, 2.9), seed + 15859u, 2) - 0.5,
    fbm3D(dir3D * (metricR / 22000.0) + vec3<f32>(-6.1, 3.4, 7.2), seed + 15913u, 2) - 0.5
  ) * 0.18;
  let rangeSpine = ridgedFbm3D(dir3D * (metricR / 16000.0) + midWarpClose, seed + 16001u, 3);
  let valleyCloseRaw = abs(fbm3D(dir3D * (metricR / 13000.0) + midWarpClose * 1.15, seed + 16127u, 3) - 0.5) * 2.0;
  let valleyClose = 1.0 - smootherstep(0.0, 0.30, valleyCloseRaw);
  let rawBroadHill = fbm3D(dir3D * (metricR / 6200.0) + midWarpClose * 0.55, seed + 16301u, 3);
  let hillSwell = smootherstep(0.28, 0.84, rawBroadHill) - 0.14;
  let spurRidge = ridgedFbm3D(dir3D * (metricR / 4800.0), seed + 16451u, 3) - 0.42;

  let pressureBar = ctx.pressureBar;
  let isMolten = ctx.isMolten;
  let isNoSurface = ctx.isNoSurface > 0.5;
  let freezingK = ctx.freezingK;

  var elevRefined: f32 = s.r;
  var tempRefined: f32 = s.g;
  var moistRefined: f32 = s.b;
  var heightM: f32 = 0.0;
  var lavaGlow: f32 = 0.0;
  var fissureDepth: f32 = 0.0;
  var craterEjecta: f32 = 0.0;
  var mountainRidge: f32 = 0.0;

  if (isNoSurface) {
    heightM = (fbm3D(dir3D * 42.0, seed + 613u, 3) - 0.5) * 420.0 + localHill * 95.0;
  } else {
    let seaLevel = ctx.planet.seaLevel;
    let ridgeK = clamp(ctx.planet.ridgeStrength, 0.25, 1.8);
    let hasSea = ctx.hasLiquid > 0.5 && seaLevel > 0.001;
    let coastDetail =
      (mesoRidge * 0.0036 + localHill * 0.0024 + cragRidge * 0.0008) *
      (0.75 + 0.35 * ridgeK);
    elevRefined = clamp(s.r + coastDetail, 0.0, 1.0);

    // Archipelago Islands & Coastal Sea Stacks (sparse, shelf-bound, C²-smooth blending)
    var islandLiftM: f32 = 0.0;
    let archMask = smootherstep(0.62, 0.84, fbm3D(dir3D * (metricR / 36000.0), seed + 9719u, 2));
    let islandZone =
      smootherstep(seaLevel - 0.085, seaLevel - 0.015, elevRefined) *
      (1.0 - smootherstep(seaLevel - 0.005, seaLevel + 0.035, elevRefined));
    let stackZone =
      smootherstep(seaLevel - 0.04, seaLevel - 0.008, elevRefined) *
      (1.0 - smootherstep(seaLevel, seaLevel + 0.022, elevRefined));
    let volcDepthFade = select(1.0, smootherstep(seaLevel - 0.06, seaLevel - 0.01, elevRefined), hasSea);

    let needVorA = (hasSea && archMask > 0.01 && islandZone > 0.001) || (volcDepthFade > 0.002);
    var vorA = vec4<f32>(10.0, 1.0, 0.0, 0.0);
    if (needVorA) {
      vorA = evalPlanetCellVoronoi3D(splitPlanetCell(aCell, aFrac, localOffsetM, 11u), seed + 9103u);
    }

    if (hasSea && archMask > 0.01 && (islandZone > 0.001 || stackZone > 0.001)) {
      if (islandZone > 0.001 && vorA.y < 0.10) {
        let iRad = 0.20 + vorA.z * 0.20;
        let iShape = 1.0 - smootherstep(0.0, iRad, vorA.x + localHill * 0.09);
        let iSmooth = iShape * iShape * islandZone * archMask;
        if (iSmooth > 0.001) {
          let iTarget = seaLevel + iSmooth * (0.018 + vorA.z * 0.022) - 0.004 * (1.0 - iSmooth);
          elevRefined = mix(elevRefined, smax(elevRefined, iTarget, 0.014), smootherstep(0.0, 0.18, iSmooth));
          islandLiftM = islandLiftM + iSmooth * (12.0 + vorA.z * 78.0);
        }
      }
      if (stackZone > 0.001) {
        let vorB = evalPlanetCellVoronoi3D(splitPlanetCell(aCell, aFrac, localOffsetM, 9u), seed + 9419u);
        if (vorB.y < 0.045) {
          let sRad = 0.16 + vorB.z * 0.18;
          let sShape = 1.0 - smootherstep(0.0, sRad, vorB.x + microBump * 0.05);
          let sSmooth = sShape * sShape * stackZone * archMask;
          if (sSmooth > 0.001) {
            let sTarget = seaLevel + sSmooth * 0.014 - 0.003 * (1.0 - sSmooth);
            elevRefined = mix(elevRefined, smax(elevRefined, sTarget, 0.009), smootherstep(0.0, 0.18, sSmooth));
            islandLiftM = islandLiftM + sSmooth * (6.0 + vorB.z * 22.0);
          }
        }
      }
    }

    let altNorm = clamp((elevRefined - seaLevel) / max(0.01, 1.0 - seaLevel), 0.0, 1.0);
    let maxElevM = select(10500.0, ctx.planet.maxElevationMeters, ctx.planet.maxElevationMeters > 0.0);
    let reliefScale = clamp(maxElevM / 10500.0, 0.35, 4.5);
    let peakReliefGain = mix(1.0, reliefScale, smootherstep(0.35, 0.85, altNorm));

    // Shared C¹ upper-tail hypsometric curve
    let macroH = evalMacroElevationMeters(altNorm, maxElevM, hasSea);

    let coastalRamp = select(1.0, smootherstep(0.0, 0.18, altNorm), hasSea);
    let reliefGain = (coastalRamp * coastalRamp) * (0.22 + 0.58 * midRelief.w + 0.65 * altNorm) * (0.55 + 0.55 * ridgeK);
    let detailMeters =
      (mesoRidge * 145.0 +
        localHill * 48.0 +
        cragRidge * 11.0 +
        microBump * 1.0) *
      reliefGain;

    var landH = macroH + detailMeters + islandLiftM;

    // 1. Mid-Level Hills, Plate-Boundary Cordillera Ranges, Valleys & Surface Landforms
    let hillMidM = hillSwell * (55.0 + 175.0 * midRelief.w) * coastalRamp * (0.50 + 0.50 * ridgeK);
    let rangeAmp = clamp(midRelief.y * 1.15 + smootherstep(0.18, 0.72, altNorm) * 0.42, 0.0, 1.35) * ridgeK * coastalRamp;
    let rangeMidM = (pow(max(0.0, rangeSpine), 1.45) * 1100.0 + max(0.0, spurRidge + 0.14) * 320.0) * rangeAmp * peakReliefGain;
    let valleyUpland = select(1.0, smootherstep(0.10, 0.36, altNorm), hasSea);
    let valleyMidM = (valleyClose * valleyClose * valleyUpland) * (45.0 + 210.0 * midRelief.y + 115.0 * midRelief.z) * coastalRamp * (0.55 + 0.40 * ridgeK);
    let midReliefMeters = hillMidM + rangeMidM - valleyMidM;
    landH = landH + midReliefMeters;

    let mtnGate = smootherstep(0.14, 0.68, altNorm) * ridgeK * coastalRamp;
    let mtnMeso = pow(clamp(mesoRidge + 0.42, 0.0, 1.0), 1.65) * 460.0;
    let mtnCrag = pow(clamp(cragRidge + 0.40, 0.0, 1.0), 1.5) * 45.0;
    landH = landH + (mtnMeso + mtnCrag) * mtnGate * peakReliefGain;
    mountainRidge = clamp(
      max(((mtnMeso / 460.0) + (mtnCrag / 45.0)) * mtnGate, rangeAmp * (0.45 * rangeSpine + 0.35 * max(0.0, spurRidge + 0.14))),
      0.0,
      1.0
    );

    let mesaGate =
      smootherstep(0.12, 0.30, altNorm) *
      (1.0 - smootherstep(0.44, 0.68, altNorm)) *
      (1.0 - smootherstep(0.18, 0.44, s.b)) *
      coastalRamp;
    landH = landH + sin(macroH * 0.018 + localHill * 3.2) * 12.0 * mesaGate;

    let duneGate =
      smootherstep(0.015, 0.09, pressureBar) *
      (1.0 - smootherstep(0.15, 0.38, s.b)) *
      (1.0 - smootherstep(0.18, 0.46, altNorm)) *
      coastalRamp;
    let cDune = splitPlanetCell(aCell, aFrac, localOffsetM, 8u);
    let duneWave = pow(sin(planetWavePhase(cDune, vec3<f32>(1.0, 0.0, 1.0)) + localHill * 4.5) * 0.5 + 0.5, 1.6) - 0.5;
    landH = landH + duneWave * 14.0 * duneGate;

    // 2. Broad Sloped Rift Valleys, Tectonic Grabens & Cryotectonic Ice Lineae
    let cryoW = 1.0 - smootherstep(245.0, 268.0, s.g);
    let isVolcOrMolten = select(0.0, 1.0, isMolten > 0.5 || ctx.planet.tectonicMode == 3u);
    let tectW = select(
      0.0,
      1.0,
      ctx.planet.tectonicMode == 0u ||
        ctx.planet.tectonicMode == 2u ||
        isVolcOrMolten > 0.5
    );
    let fActiveW = max(tectW, cryoW);
    let fLandFade = select(1.0, smootherstep(seaLevel + 0.02, seaLevel + 0.10, elevRefined), hasSea);
    if (fActiveW * fLandFade > 0.002) {
      let riftZone = select(
        smootherstep(0.48, 0.76, fbm3D(dir3D * (metricR / 24000.0), seed + 8233u, 3)),
        smootherstep(0.18, 0.68, plate.z),
        ctx.planet.tectonicMode == 0u
      );
      let zoneW = max(riftZone, max(cryoW, isVolcOrMolten));
      if (zoneW > 0.002) {
        let fWarp = (fbm3D(dir3D * (metricR / 5500.0), seed + 8011u, 3) - 0.5) * 0.38;
        let fDist = abs(
          fbm3D(dir3D * (metricR / 3000.0) + vec3<f32>(fWarp, -fWarp * 0.7, fWarp * 0.5), seed + 8111u, 3) - 0.5
        );
        let fOuter = 1.0 - smootherstep(0.0, 0.072, fDist);
        let shoulder = smootherstep(0.032, 0.068, fDist) * (1.0 - smootherstep(0.068, 0.125, fDist));
        let envW = coastalRamp * fActiveW * fLandFade * zoneW;
        let isIceShellMode = ctx.planet.tectonicMode == 2u;
        let fCarve = fOuter * fOuter * envW;
        let carveDepth = select(mix(110.0, 185.0, max(cryoW, isVolcOrMolten)), 420.0, isIceShellMode);
        let shoulderH = select(26.0, 58.0, isIceShellMode);
        landH = landH - fCarve * carveDepth + shoulder * shoulderH * envW;
        let macroLineae = select(0.0, 1.0 - smootherstep(0.18, 0.46, s.r), isIceShellMode && !hasSea);
        fissureDepth = clamp(max(fCarve, macroLineae * 0.92), 0.0, 1.0);
        if (isVolcOrMolten > 0.5) {
          lavaGlow = max(lavaGlow, smootherstep(0.55, 0.95, fCarve));
        }
      }
    }

    // 3. Volcanic Cones, Shield Volcanoes & Active Calderas (2048 m planet-cell Voronoi)
    var volcProb: f32 = 0.05;
    if (isMolten > 0.5 || ctx.planet.tectonicMode == 3u) {
      volcProb = 0.42;
    } else if (ctx.planet.tectonicMode == 0u && ridgeK > 0.35) {
      volcProb = mix(0.018, 0.095, smootherstep(0.22, 0.72, max(plate.y, plate.z)));
    }
    let edgeFadeA = smootherstep(0.0, 0.11, vorA.w);
    let isVolcCell = vorA.y < volcProb;
    if (isVolcCell && volcDepthFade > 0.002) {
      let vRad = 0.24 + vorA.z * 0.12;
      let uv = vorA.x / vRad;
      if (uv < 1.15) {
        let volcReliefGain = mix(1.0, reliefScale * 1.45, smootherstep(0.20, 0.75, altNorm));
        let vH = (260.0 + vorA.z * 360.0) * edgeFadeA * volcDepthFade * volcReliefGain;
        let cone = pow(max(0.0, 1.0 - uv / 1.15), 2.15) * vH;
        let calderaDip = (1.0 - smootherstep(0.0, 0.24, uv)) * vH * 0.38;
        landH = landH + cone - calderaDip;
        if (hasSea && cone > 10.0) {
          let emergeW = smootherstep(10.0, 420.0, cone);
          let blendW = smootherstep(10.0, 85.0, cone);
          elevRefined = mix(elevRefined, smax(elevRefined, seaLevel + emergeW * 0.085, 0.014), blendW);
        }
        mountainRidge = max(mountainRidge, (1.0 - smootherstep(0.15, 0.85, uv)) * edgeFadeA * volcDepthFade * 0.82);

        let isActiveVolc = isMolten > 0.5 || ctx.planet.tectonicMode == 3u;
        if (isActiveVolc) {
          let pool = (1.0 - smootherstep(0.06, 0.16, uv)) * edgeFadeA;
          let cFlow = splitPlanetCell(aCell, aFrac, localOffsetM, 9u);
          let flowPhase = planetWavePhase(cFlow, vec3<f32>(1.0, 0.0, 1.0)) + localHill * 4.2;
          let flowChan = smootherstep(0.68, 0.88, sin(flowPhase));
          let flankMask = smootherstep(0.14, 0.24, uv) * (1.0 - smootherstep(0.75, 1.05, uv)) * edgeFadeA;
          lavaGlow = max(lavaGlow, max(pool, flowChan * flankMask * 0.78));
        }
      }
    }

    // 4. Multi-Scale Overlap-Safe Impact Craters (4 pure planet-cell tiers: 2048/512/128/32 m)
    let craterCoastalFade = select(1.0, smootherstep(seaLevel, seaLevel + 0.045, elevRefined), hasSea);
    let craterProm =
      max(ctx.planet.craterDensity, mix(0.92, 0.10, smootherstep(0.01, 0.55, pressureBar))) *
      craterCoastalFade *
      (1.0 - isMolten);
    if (craterProm > 0.01) {
      let cA = evalPlanetCellCraters3D(
        splitPlanetCell(aCell, aFrac, localOffsetM, 11u), seed + 10111u, craterProm * 0.52, 150.0, 380.0, true
      );
      let cB = evalPlanetCellCraters3D(
        splitPlanetCell(aCell, aFrac, localOffsetM, 9u), seed + 10427u, craterProm * 0.55, 34.0, 92.0, true
      );
      let cC = evalPlanetCellCraters3D(
        splitPlanetCell(aCell, aFrac, localOffsetM, 7u), seed + 10753u, craterProm * 0.58, 5.5, 17.0, false
      );
      var craterDH = cA.x + cB.x + cC.x;
      var craterEj = cA.y + cB.y * 0.90 + cC.y * 0.80;
      if (craterProm > 0.18) {
        let cD = evalPlanetCellCraters3D(
          splitPlanetCell(aCell, aFrac, localOffsetM, 5u), seed + 11119u, craterProm * 0.50, 1.1, 3.2, false
        );
        craterDH = craterDH + cD.x;
        craterEj = craterEj + cD.y * 0.65;
      }
      landH = landH + craterDH * craterCoastalFade;
      craterEjecta = clamp(craterEjecta + craterEj * craterCoastalFade, -1.0, 1.0);
    }

    // C²-smooth shoreline entry, seabed bathymetry & polar ice calving cliffs
    let shoreEntry = select(1.0, smootherstep(seaLevel, seaLevel + 0.016, elevRefined), hasSea);
    let finalIsSea = hasSea && elevRefined <= seaLevel;
    let depthNorm = clamp((seaLevel - elevRefined) / max(0.01, seaLevel), 0.0, 1.0);
    let bLow = smootherstep(0.0, 0.20, depthNorm);
    let bedMacro = -(depthNorm * 0.14 * bLow + pow(depthNorm, 1.45) * 0.86) * 10500.0 * clamp(reliefScale, 0.45, 1.8);
    let bedDetail = detailMeters * 0.35 * smootherstep(0.0, 0.12, depthNorm);
    let bedH = min(-0.05, bedMacro + bedDetail + islandLiftM * 0.45);

    var shelfWallH: f32 = -1000.0;
    var hasActiveShelf: bool = false;
    if (hasSea && isMolten < 0.5 && freezingK > 1.0) {
      let frontJitter =
        (fbm3D(dir3D * (metricR / 11000.0), seed + 18119u, 3) - 0.5) * 3.0 +
        (fbm3D(dir3D * (metricR / 2400.0), seed + 18307u, 2) - 0.5) * 1.0 +
        (fbm3D(dir3D * (metricR / 600.0), seed + 18401u, 2) - 0.5) * 0.22;
      let effIceTemp = s.g + frontJitter;
      let iceMarginK = (freezingK - 1.2) - effIceTemp;
      let cliffSpanK: f32 = 0.065;
      let cliffT = smootherstep(-0.008, cliffSpanK, iceMarginK);
      if (cliffT > 0.001) {
        hasActiveShelf = true;
        let shelfUndul =
          fbm3D(dir3D * (metricR / 4200.0), seed + 18521u, 3) * 12.0 +
          max(0.0, localHill) * 4.5;
        let shelfTopH = 26.0 + shelfUndul;
        shelfWallH = mix(-20.0, shelfTopH, cliffT);
      }
    }

    let safeLandH = select(landH, smax(landH, 1.5, 18.0), hasSea);
    let groundedIceBase = select(0.0, max(0.0, shelfWallH), hasActiveShelf);
    let landFinalH = groundedIceBase + safeLandH * shoreEntry;
    let seaFinalH = select(bedH, max(bedH, shelfWallH), hasActiveShelf);
    heightM = select(landFinalH, seaFinalH, finalIsSea);

    // Exosphere-clamped incremental atmospheric lapse cooling
    let gravityScale = clamp(ctx.planet.gravity, 0.25, 3.0);
    let lapseKPerKm = (ctx.planet.lapseRate / 8.0) * (0.65 + 0.35 * gravityScale);
    let extraAltKm = max(0.0, heightM - macroH) * 0.001;
    let tropoKm = clamp(14.0 / gravityScale, 6.0, 28.0);
    let extraDropK = select(
      0.0,
      tropoKm * (1.0 - exp(-extraAltKm / tropoKm)) * lapseKPerKm * 0.65,
      ctx.planet.lapseRate > 0.001
    );
    let exosphereFloorK = min(s.g, max(35.0, ctx.planet.eqTemp * 0.68));
    tempRefined = max(15.0, max(exosphereFloorK, s.g - extraDropK + localHill * 2.4));
    let moistLocal =
      ((fbm3D(dir3D * (metricR / 1400.0), seed + 4099u, 3) - 0.5) * 0.18) +
      (valleyClose * valleyClose * (0.06 + 0.10 * midRelief.z)) -
      (rangeAmp * 0.05 * rangeSpine) -
      mesoRidge * 0.10 -
      cragRidge * 0.06;
    let landBlend = select(1.0, smootherstep(seaLevel, seaLevel + 0.045, elevRefined), hasSea);
    moistRefined = select(clamp(s.b + moistLocal * landBlend, 0.02, 0.98), 1.0, finalIsSea);
  }

  return BaseTerrainEval(
    elevRefined,
    tempRefined,
    moistRefined,
    heightM,
    vec4<f32>(
      clamp(lavaGlow, 0.0, 1.0),
      clamp(fissureDepth, 0.0, 1.0),
      clamp(craterEjecta, -1.0, 1.0),
      clamp(mountainRidge, 0.0, 1.0)
    )
  );
}

// Pure 3D solid exterior terrain signed distance field (ZERO caves, voids, or hollow carving).
// Convention: `dist > 0` = open air, `dist < 0` = solid terrain, `dist == 0` = surface.
// Smoothly suppressed by `(1.0 - settlementClear)` inside cities, ports, and roads.
fn evalTerrainSdf3D(
  localOffsetM: vec3<f32>,
  altM: f32,
  baseH: f32,
  baseSlope: f32,
  elev: f32,
  tempK: f32,
  moist: f32,
  volumetricWeight: f32,
  settlementClear: f32,
  ctx: SdfPlanetCtx
) -> SdfSampleOut {
  let dBase = altM - baseH;
  let cosSlope = max(0.38, 1.0 - clamp(baseSlope, 0.0, 0.85));
  let dBaseEuclid = dBase * cosSlope;
  let clearW = clamp(1.0 - settlementClear, 0.0, 1.0);
  let effVol = select(clamp(volumetricWeight, 0.0, 1.0) * clearW, 0.0, ctx.isNoSurface > 0.5);

  // Ultra-fast O(1) early-out (0 noise taps) for plains, rolling hills, open air, and bedrock.
  if (effVol <= 0.005 || baseSlope < 0.22 || dBase > 10.0 || dBase < -12.0) {
    return SdfSampleOut(dBaseEuclid, 0.0, 0.0, 0.0);
  }

  let ledgeInBand = abs(dBase) < 8.0;
  let cliffInSlope = baseSlope > 0.30;
  if (!ledgeInBand && !cliffInSlope) {
    return SdfSampleOut(dBaseEuclid, 0.0, 0.0, 0.0);
  }

  let seed = ctx.planet.planetSeed;
  let aCell = ctx.anchorCell;
  let aFrac = ctx.anchorFrac;

  var d: f32 = dBaseEuclid;
  var overhangMask: f32 = 0.0;

  let w0 = noise3DPlanetCell(splitPlanetCell(aCell, aFrac, localOffsetM, 7u), seed + 22109u) - 0.5;

  // 1. Subtle eroded stratified geological ledges on steep slopes (`baseSlope > 0.22`, `abs(dBase) < 8.0`).
  // Single low-frequency warped wave (`<= 0.14` amp) avoids washboard/zebra normals on airless worlds,
  // and stays strictly additive (`d <= dBaseEuclid`) so `altM < baseH` is always solid rock.
  if (ledgeInBand) {
    let slopeLedge = smootherstep(0.22, 0.46, baseSlope) * (1.0 - 0.45 * clamp(moist, 0.0, 1.0));
    let ledgeEnv = smootherstep(-8.0, -2.0, dBase) * (1.0 - smootherstep(2.0, 8.0, dBase));
    if (slopeLedge * ledgeEnv > 0.005) {
      let strataPhase = (altM + w0 * 14.0) * 0.06;
      let strataOut = sin(strataPhase) * 0.5 + 0.5;
      d = d - strataOut * (0.14 * SDF_LIPSCHITZ_SCALE) * slopeLedge * ledgeEnv * effVol;
    }
  }

  // 2. Subtle solid cliff buttress / caprock relief (`sminPoly` ONLY, <= 6 m lift, `baseSlope > 0.30`).
  // C²-smoothly saturates to `dBaseEuclid` before `dBase = +10.0` and `-12.0` at 1-Lipschitz slope.
  if (cliffInSlope) {
    let slopeCliff = smootherstep(0.30, 0.54, baseSlope);
    let cliffActive = slopeCliff * effVol;
    if (cliffActive > 0.005) {
      let pWarped = localOffsetM + vec3<f32>(w0, -w0 * 0.7, w0 * 0.85) * 18.0;
      let n64A = noise3DPlanetCell(splitPlanetCell(aCell, aFrac, pWarped, 6u), seed + 24509u);
      let cliffPenalty = (1.0 - cliffActive) * 14.0;
      let buttressTopH = clamp(10.0 * (1.0 - cosSlope) - 1.6, 0.0, 6.0);
      let buttressVert = max(dBase - buttressTopH, 0.5 - dBase);
      let buttressHoriz = (0.56 - n64A) * (18.0 * SDF_LIPSCHITZ_SCALE);
      let dButtress = max(buttressVert, buttressHoriz) + cliffPenalty;
      let dBefore = d;
      d = sminPoly(d, dButtress, 1.6);
      overhangMask = max(overhangMask, smootherstep(0.05, 1.5, dBefore - d));
    }
  }

  return SdfSampleOut(
    d,
    0.0,
    clamp(overhangMask, 0.0, 1.0),
    0.0
  );
}

// Fast distance-only query (guaranteed identical to `evalTerrainSdf3D(...).dist`).
fn evalTerrainSdfDistOnly(
  localOffsetM: vec3<f32>,
  altM: f32,
  baseH: f32,
  baseSlope: f32,
  elev: f32,
  tempK: f32,
  moist: f32,
  volumetricWeight: f32,
  settlementClear: f32,
  ctx: SdfPlanetCtx
) -> f32 {
  return evalTerrainSdf3D(
    localOffsetM,
    altM,
    baseH,
    baseSlope,
    elev,
    tempK,
    moist,
    volumetricWeight,
    settlementClear,
    ctx
  ).dist;
}

// 4-tap tetrahedron SDF gradient normal in local render frame (+X=east, +Y=up, -Z=north).
// Uses a single looped call site so Tint/DXC/FXC never expands 4 inline copies of the SDF.
fn evalTerrainSdfNormal(
  localOffsetM: vec3<f32>,
  altM: f32,
  baseH: f32,
  baseSlope: f32,
  baseGradEN: vec2<f32>,
  elev: f32,
  tempK: f32,
  moist: f32,
  eps: f32,
  volumetricWeight: f32,
  settlementClear: f32,
  ctx: SdfPlanetCtx
) -> vec3<f32> {
  let clearW = clamp(1.0 - settlementClear, 0.0, 1.0);
  let effVol = select(clamp(volumetricWeight, 0.0, 1.0) * clearW, 0.0, ctx.isNoSurface > 0.5);
  let baseN = normalize(vec3<f32>(-baseGradEN.x, 1.0, baseGradEN.y));
  if (effVol <= 0.005) {
    return baseN;
  }

  let e = max(eps, 0.02);
  var g = vec3<f32>(0.0);
  for (var ti: u32 = 0u; ti < 4u; ti = ti + 1u) {
    let kx = select(-1.0, 1.0, ti == 0u || ti == 3u);
    let ky = select(-1.0, 1.0, ti >= 2u);
    let kz = select(-1.0, 1.0, ti == 1u || ti == 3u);
    let k = vec3<f32>(kx, ky, kz);
    let dx = kx * e;
    let dy = ky * e;
    let dn = -kz * e;
    let off = ctx.east * dx + ctx.anchorDir * dy + ctx.north * dn;
    let hTap = baseH + baseGradEN.x * dx + baseGradEN.y * dn;
    let dTap = evalTerrainSdfDistOnly(
      localOffsetM + off,
      altM + dy,
      hTap,
      baseSlope,
      elev,
      tempK,
      moist,
      volumetricWeight,
      settlementClear,
      ctx
    );
    g = g + k * dTap;
  }

  let gLen = length(g);
  if (gLen < 1e-6) {
    return baseN;
  }
  return g / gLen;
}

// Pure settlement clearance mask [0..1] for a single CityPoint (downtown, suburbs, spaceport, ocean port).
// Returns 1.0 inside built-up zones so 3D caves/overhangs never hollow out settlements.
fn evalCityClearanceForPoint(
  dir3D: vec3<f32>,
  cp: CityPoint,
  siteIdx: u32,
  seed: u32
) -> f32 {
  let cityEval = evalCityPoint(dir3D, cp, siteIdx, seed);
  let distEval = evalCityDistricts(dir3D, cp);
  let urbanMask = max(cityEval.y, cityEval.z);
  let urbanClear = smootherstep(0.02, 0.24, urbanMask);
  let portMask = max(max(distEval.x, distEval.y), distEval.z);
  let portClear = smootherstep(0.02, 0.20, portMask);
  return clamp(max(urbanClear, portClear), 0.0, 1.0);
}

// Pure settlement clearance mask [0..1] for a single RoadSegment with angular safety padding `padRad`.
fn evalRoadClearanceForSeg(
  dir3D: vec3<f32>,
  seg: RoadSegment,
  padRad: f32
) -> f32 {
  let halfW = seg.aAndWidth.w;
  if (halfW <= 0.0) {
    return 0.0;
  }
  let pad = max(padRad, 0.0);
  let outerR = (halfW + pad) * 1.5;
  let dist = distToRoadSegment(dir3D, seg.aAndWidth.xyz, seg.bAndType.xyz);
  if (dist >= outerR) {
    return 0.0;
  }
  let innerR = max(halfW * 0.85, 0.0);
  return 1.0 - smootherstep(innerR, max(innerR + 1e-6, outerR), dist);
}
