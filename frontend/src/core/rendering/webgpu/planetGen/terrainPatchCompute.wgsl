// Zook Astro — Stage 5 Pure Planet-Anchored Terrain & Central-Difference Normal Bake (WGSL)
//
// Concatenated after `samplePlanet.wgsl` and `planetCellNoise.wgsl` at compile time.
// Evaluates a strictly pure planet-anchored field (ZERO camera-relative `r = length(xz)`
// weights, ZERO periodic `& mask` wraps) keyed on snapped global `i32` 1-meter planet
// cell IDs + local `f32` fractional offsets. Computes continuous 4-tap central-difference
// normals (±4.0 m) plus analytical spherical curvature slope directly from the pure field.
//
// Exports `bakedSamples`, `bakedLandforms`, `bakedNormals`, and the `11×11` `centerHeights` window.

struct TerrainBakeUniforms {
  // 0..63 (exact 64-byte PlanetParams)
  planet: PlanetParams,
  // 64..79 (.xyz = up/anchorDir, .w = planetRadiusM)
  anchorDir: vec4<f32>,
  // 80..95 (.xyz = east, .w = gridStride = 321.0)
  east: vec4<f32>,
  // 96..111 (.xyz = north, .w = freezingK)
  north: vec4<f32>,
  // 112..127 (hasLiquid, isNoSurface, pressureBar, isMolten)
  flags: vec4<f32>,
  // 128..143 (.xyz = floor(anchorDir * R) in signed i32 meters, .w = 0)
  anchorCell: vec4<i32>,
  // 144..159 (.xyz = anchorDir * R - anchorCell in [0, 1), .w = 0.0)
  anchorFrac: vec4<f32>,
  // 160..175 (.x = camOffsetEastM, .y = camOffsetNorthM, .z = 0.0, .w = 0.0)
  camProbeXZ: vec4<f32>,
  // 176..191 (.x = climateBaseLayer, .y = hasClimate [0/1], .z = hasCustomHeightmap [0/1], .w = flattenPadCount)
  climateMeta: vec4<u32>,
  // 192..1215 (up to 64 auto-leveling hub skirts & manual Terraform pads: .xyz = unit dir, .w = radiusRad)
  flattenPads: array<vec4<f32>, 64>,
  // 1216..2239 (.x = mode [0=flatten, 1=raise, 2=lower, 3=level], .y = targetOrDeltaM, .zw = reserved)
  flattenPadMeta: array<vec4<f32>, 64>,
};

struct ClipmapRingMeta {
  // (.x = snapEastM, .y = snapNorthM, .z = cellSizeM, .w = skirtDropM)
  originCellSkirt: vec4<f32>,
  // (.x = minE, .y = minN, .z = maxE, .w = maxN) of inner ring L-1
  innerBounds: vec4<f32>,
  // (.x = parityX, .y = parityZ, .z = isOutermost, .w = ringIndex)
  morphMeta: vec4<u32>,
  // (.x = dirtyFlag)
  flags: vec4<u32>,
};

@group(0) @binding(0) var<uniform> bake: TerrainBakeUniforms;
@group(0) @binding(1) var<storage, read> ringMeta: array<ClipmapRingMeta>;
@group(0) @binding(2) var<storage, read_write> bakedSamples: array<vec4<f32>>;
@group(0) @binding(3) var<storage, read_write> centerHeights: array<f32>;
@group(0) @binding(4) var<storage, read_write> bakedLandforms: array<vec4<f32>>;
@group(0) @binding(5) var<storage, read_write> bakedNormals: array<vec4<f32>>;
@group(0) @binding(6) var<storage, read_write> bakedTapHeights: array<f32>;
@group(0) @binding(7) var<storage, read_write> groundProbeOut: array<vec4<f32>>;
@group(0) @binding(8) var climateCacheTex: texture_2d_array<f32>;
@group(0) @binding(9) var climateSampler: sampler;
@group(0) @binding(10) var customHeightmapTex: texture_2d<f32>;
@group(0) @binding(11) var customHeightmapSamp: sampler;

fn sampleEquirectHeightTerrain(d_in: vec3<f32>) -> f32 {
  let d = normalize(d_in);
  let lon = atan2(d.x, d.z);
  let lat = asin(clamp(d.y, -1.0, 1.0));
  let u = fract(lon / 6.283185307 + 0.5);
  let v = clamp(0.5 - lat / 3.141592653, 0.0005, 0.9995);
  return textureSampleLevel(customHeightmapTex, customHeightmapSamp, vec2<f32>(u, v), 0.0).r;
}

fn sampleClimateCacheTerrain(d_in: vec3<f32>, baseLayer: u32) -> vec4<f32> {
  let d = normalize(d_in);
  let ad = abs(d);
  var face: f32 = 4.0;
  var sc: f32 = 0.0;
  var tc: f32 = 0.0;
  var ma: f32 = 1.0;
  if (ad.x >= ad.y && ad.x >= ad.z) {
    ma = ad.x;
    if (d.x > 0.0) { face = 0.0; sc = -d.z; tc = d.y; }
    else { face = 1.0; sc = d.z; tc = d.y; }
  } else if (ad.y >= ad.x && ad.y >= ad.z) {
    ma = ad.y;
    if (d.y > 0.0) { face = 2.0; sc = d.x; tc = -d.z; }
    else { face = 3.0; sc = d.x; tc = d.z; }
  } else {
    ma = ad.z;
    if (d.z > 0.0) { face = 4.0; sc = d.x; tc = d.y; }
    else { face = 5.0; sc = -d.x; tc = d.y; }
  }
  let fuv = vec2<f32>((sc / ma) * 0.5 + 0.5, (tc / ma) * 0.5 + 0.5);
  let uv = (fuv * 64.0 + vec2<f32>(1.0)) / 66.0;
  return textureSampleLevel(climateCacheTex, climateSampler, uv, i32(baseLayer + u32(face)), 0.0);
}

const CLIPMAP_BAKE_STRIDE: u32 = 67u;
const CLIPMAP_BAKE_VERTS_PER_RING: u32 = 4489u;
const CLIPMAP_RING_COUNT: u32 = 12u;

struct PureTerrainEval {
  elevRefined: f32,
  tempRefined: f32,
  moistRefined: f32,
  heightM: f32, // pure signed height above seaLevel datum (NO curvature drop)
  landform: vec4<f32>,
};

fn evalTerrainFromDetail(
  det: PlanetSampleDetail,
  dir3D: vec3<f32>,
  localOffsetM: vec3<f32>,
  R: f32
) -> PureTerrainEval {
  let metricR = min(R, 16000000.0);
  let seed = bake.planet.planetSeed;
  let aCell = bake.anchorCell.xyz;
  let aFrac = bake.anchorFrac.xyz;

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

  let pressureBar = bake.flags.z;
  let isMolten = bake.flags.w;
  let isNoSurface = bake.flags.y > 0.5;
  let freezingK = bake.north.w;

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
    let isCustomMap = bake.climateMeta.z == 1u;
    let seaLevel = bake.planet.seaLevel;
    let ridgeK = clamp(bake.planet.ridgeStrength, 0.25, 1.8);
    let hasSea = bake.flags.x > 0.5 && seaLevel > 0.001;
    let coastDetail =
      (mesoRidge * 0.0036 + localHill * 0.0024 + cragRidge * 0.0008) *
      (0.75 + 0.35 * ridgeK) *
      select(1.0, 0.25, isCustomMap);
    elevRefined = clamp(s.r + coastDetail, 0.0, 1.0);

    // 5. Archipelago Islands & Coastal Sea Stacks (sparse, shelf-bound, C²-smooth blending)
    var islandLiftM: f32 = 0.0;
    let archMask = smootherstep(0.62, 0.84, fbm3D(dir3D * (metricR / 36000.0), seed + 9719u, 2));
    let islandZone =
      smootherstep(seaLevel - 0.085, seaLevel - 0.015, elevRefined) *
      (1.0 - smootherstep(seaLevel - 0.005, seaLevel + 0.035, elevRefined));
    let stackZone =
      smootherstep(seaLevel - 0.04, seaLevel - 0.008, elevRefined) *
      (1.0 - smootherstep(seaLevel, seaLevel + 0.022, elevRefined));
    let volcDepthFade = select(1.0, smootherstep(seaLevel - 0.06, seaLevel - 0.01, elevRefined), hasSea);

    let needVorA = (!isCustomMap && hasSea && archMask > 0.01 && islandZone > 0.001) || (volcDepthFade > 0.002);
    var vorA = vec4<f32>(10.0, 1.0, 0.0, 0.0);
    if (needVorA) {
      vorA = evalPlanetCellVoronoi3D(splitPlanetCell(aCell, aFrac, localOffsetM, 11u), seed + 9103u);
    }

    if (!isCustomMap && hasSea && archMask > 0.01 && (islandZone > 0.001 || stackZone > 0.001)) {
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
    let maxElevM = select(10500.0, bake.planet.maxElevationMeters, bake.planet.maxElevationMeters > 0.0);
    let reliefScale = clamp(maxElevM / 10500.0, 0.35, 4.5);
    let peakReliefGain = mix(1.0, reliefScale, smootherstep(0.35, 0.85, altNorm));

    // Shared C¹ upper-tail hypsometric curve: gentle plains, tall peaks past 15–25+ km on low-g worlds
    let macroH = evalMacroElevationMeters(altNorm, maxElevM, hasSea);

    let coastalRamp = select(1.0, smootherstep(0.0, 0.18, altNorm), hasSea);
    let reliefGain = (coastalRamp * coastalRamp) * (0.22 + 0.58 * midRelief.w + 0.65 * altNorm) * (0.55 + 0.55 * ridgeK);
    let fineDetailM =
      (localHill * 48.0 +
        cragRidge * 11.0 +
        microBump * 1.0) *
      reliefGain *
      select(1.0, 0.45, isCustomMap);
    let detailMeters =
      (mesoRidge * 145.0) *
        reliefGain *
        select(1.0, 0.45, isCustomMap) +
      fineDetailM;

    var landH = macroH + detailMeters + islandLiftM;

    // 1. Mid-Level Hills, Plate-Boundary Cordillera Ranges, Valleys & Surface Landforms
    let hillMidM = hillSwell * (55.0 + 175.0 * midRelief.w) * coastalRamp * (0.50 + 0.50 * ridgeK);
    let rangeAmp = clamp(midRelief.y * 1.15 + smootherstep(0.18, 0.72, altNorm) * 0.42, 0.0, 1.35) * ridgeK * coastalRamp;
    let rangeMidM = (pow(max(0.0, rangeSpine), 1.45) * 1100.0 + max(0.0, spurRidge + 0.14) * 320.0) * rangeAmp * peakReliefGain;
    let valleyUpland = select(1.0, smootherstep(0.10, 0.36, altNorm), hasSea);
    let valleyMidM = (valleyClose * valleyClose * valleyUpland) * (45.0 + 210.0 * midRelief.y + 115.0 * midRelief.z) * coastalRamp * (0.55 + 0.40 * ridgeK);
    let midReliefMeters = (hillMidM + rangeMidM - valleyMidM) * select(1.0, 0.22, isCustomMap);
    landH = landH + midReliefMeters;

    let mtnGate = smootherstep(0.14, 0.68, altNorm) * ridgeK * coastalRamp;
    let mtnMeso = pow(clamp(mesoRidge + 0.42, 0.0, 1.0), 1.65) * 460.0;
    let mtnCrag = pow(clamp(cragRidge + 0.40, 0.0, 1.0), 1.5) * 45.0;
    let fineMtnCragM = mtnCrag * mtnGate * peakReliefGain;
    landH = landH + mtnMeso * mtnGate * peakReliefGain + fineMtnCragM;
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
    let mesaM = sin(macroH * 0.018 + localHill * 3.2) * 12.0 * mesaGate;
    landH = landH + mesaM;

    let duneGate =
      smootherstep(0.015, 0.09, pressureBar) *
      (1.0 - smootherstep(0.15, 0.38, s.b)) *
      (1.0 - smootherstep(0.18, 0.46, altNorm)) *
      coastalRamp;
    let cDune = splitPlanetCell(aCell, aFrac, localOffsetM, 8u);
    let duneWave = pow(sin(planetWavePhase(cDune, vec3<f32>(1.0, 0.0, 1.0)) + localHill * 4.5) * 0.5 + 0.5, 1.6) - 0.5;
    let duneM = duneWave * 14.0 * duneGate;
    landH = landH + duneM;

    // 2. Broad Sloped Rift Valleys, Tectonic Grabens & Cryotectonic Ice Lineae
    let cryoW = 1.0 - smootherstep(245.0, 268.0, s.g);
    let isVolcOrMolten = select(0.0, 1.0, isMolten > 0.5 || bake.planet.tectonicMode == 3u);
    let tectW = select(
      0.0,
      1.0,
      bake.planet.tectonicMode == 0u ||
        bake.planet.tectonicMode == 2u ||
        isVolcOrMolten > 0.5
    );
    let fActiveW = max(tectW, cryoW);
    let fLandFade = select(1.0, smootherstep(seaLevel + 0.02, seaLevel + 0.10, elevRefined), hasSea);
    if (fActiveW * fLandFade > 0.002) {
      let riftZone = select(
        smootherstep(0.48, 0.76, fbm3D(dir3D * (metricR / 24000.0), seed + 8233u, 3)),
        smootherstep(0.18, 0.68, plate.z),
        bake.planet.tectonicMode == 0u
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
        let isIceShellMode = bake.planet.tectonicMode == 2u;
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
    if (isMolten > 0.5 || bake.planet.tectonicMode == 3u) {
      volcProb = 0.42;
    } else if (bake.planet.tectonicMode == 0u && ridgeK > 0.35) {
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

        let isActiveVolc = isMolten > 0.5 || bake.planet.tectonicMode == 3u;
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
    let atmoCraterSuppress = 1.0 - smootherstep(0.10, 0.35, pressureBar);
    let craterProm = bake.planet.craterDensity * atmoCraterSuppress * craterCoastalFade * (1.0 - isMolten);
    var craterLandM: f32 = 0.0;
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
      craterLandM = craterDH * craterCoastalFade;
      landH = landH + craterLandM;
      craterEjecta = clamp(craterEjecta + craterEj * craterCoastalFade, -1.0, 1.0);
    }

    // Guarantee C²-smooth shoreline entry into 0 m water, above-sea-level land safety, seabed & polar ice cliffs
    let shoreEntry = select(1.0, smootherstep(seaLevel, seaLevel + 0.016, elevRefined), hasSea);
    let finalIsSea = hasSea && elevRefined <= seaLevel;
    let depthNorm = clamp((seaLevel - elevRefined) / max(0.01, seaLevel), 0.0, 1.0);
    let bLow = smootherstep(0.0, 0.20, depthNorm);
    let bedMacro = -(depthNorm * 0.14 * bLow + pow(depthNorm, 1.45) * 0.86) * 10500.0 * clamp(reliefScale, 0.45, 1.8);
    let bedDetail = detailMeters * 0.35 * smootherstep(0.0, 0.12, depthNorm);
    let bedH = min(-0.05, bedMacro + bedDetail + islandLiftM * 0.45);

    // Continuous planet-anchored polar ice shelf & ocean-facing calving cliff (constant cliffSpanK)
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

    let smoothPadTargetH = landH - fineDetailM - fineMtnCragM - mesaM - duneM - craterLandM;
    let safeLandH = select(landH, smax(landH, 1.5, 18.0), hasSea);
    let groundedIceBase = select(0.0, max(0.0, shelfWallH), hasActiveShelf);
    let landFinalH = groundedIceBase + safeLandH * shoreEntry;
    let seaFinalH = select(bedH, max(bedH, shelfWallH), hasActiveShelf);
    heightM = select(landFinalH, seaFinalH, finalIsSea);

    // Auto-leveling hub foundation skirts & chronological manual Terraform (flatten / raise / lower / level) pads
    let padCount = min(bake.climateMeta.w, 64u);
    if (padCount > 0u) {
      for (var pi: u32 = 0u; pi < padCount; pi = pi + 1u) {
        let pad = bake.flattenPads[pi];
        if (pad.w <= 0.00001) { continue; }
        let padMeta = bake.flattenPadMeta[pi];
        let mode = u32(padMeta.x + 0.5);
        let dPad = length(dir3D - pad.xyz);
        let w = 1.0 - smootherstep(pad.w * 0.45, pad.w * 1.0, dPad);
        if (w <= 0.001) { continue; }
        if (mode == 0u) {
          if (!finalIsSea) {
            let terraceTarget = select(smoothPadTargetH, max(1.8, smoothPadTargetH), hasSea);
            heightM = mix(heightM, terraceTarget, w * 0.92);
          }
        } else if (mode == 1u) {
          heightM = heightM + padMeta.y * w;
        } else if (mode == 2u) {
          heightM = heightM - padMeta.y * w;
        } else if (mode == 3u) {
          heightM = mix(heightM, padMeta.y, w * 0.95);
        }
      }
    }

    // Exosphere-clamped incremental atmospheric lapse cooling (no cooling on airless worlds)
    let gravityScale = clamp(bake.planet.gravity, 0.25, 3.0);
    let lapseKPerKm = (bake.planet.lapseRate / 8.0) * (0.65 + 0.35 * gravityScale);
    let extraAltKm = max(0.0, heightM - macroH) * 0.001;
    let tropoKm = clamp(14.0 / gravityScale, 6.0, 28.0);
    let extraDropK = select(
      0.0,
      tropoKm * (1.0 - exp(-extraAltKm / tropoKm)) * lapseKPerKm * 0.65,
      bake.planet.lapseRate > 0.001
    );
    let exosphereFloorK = min(s.g, max(35.0, bake.planet.eqTemp * 0.68));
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

  return PureTerrainEval(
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

@compute @workgroup_size(8, 8, 1)
fn cs_main(@builtin(global_invocation_id) gid: vec3<u32>) {
  // Unified single call-site for both clipmap bake and 1-thread ground probe
  // (`camProbeXZ.z > 0.5` probe-only, or appended Z-slice `gid.z == 60u`).
  // Prevents D3D11/FXC from inlining `samplePlanetDetailed` + `evalTerrainFromDetail` 3×.
  let isProbeOnly = bake.camProbeXZ.z > 0.5;
  let isProbeSlice = !isProbeOnly && (gid.z == CLIPMAP_RING_COUNT * 5u);
  let isProbe = isProbeOnly || isProbeSlice;
  let ringIdx = gid.z / 5u;
  let tap = gid.z % 5u;

  var xz = bake.camProbeXZ.xy;
  var idx: u32 = 0u;
  var tapOffset = vec3<f32>(0.0);

  if (isProbe) {
    if (gid.x != 0u || gid.y != 0u || (isProbeOnly && gid.z != 0u)) {
      return;
    }
  } else {
    if (gid.x >= CLIPMAP_BAKE_STRIDE || gid.y >= CLIPMAP_BAKE_STRIDE || ringIdx >= CLIPMAP_RING_COUNT) {
      return;
    }
    let rMeta = ringMeta[ringIdx];
    if (rMeta.flags.x == 0u) {
      return;
    }
    let cellSize = rMeta.originCellSkirt.z;
    let eps = max(2.0, cellSize * 0.5);
    xz = vec2<f32>(f32(gid.x) - 33.0, f32(gid.y) - 33.0) * cellSize + rMeta.originCellSkirt.xy;
    idx = ringIdx * CLIPMAP_BAKE_VERTS_PER_RING + gid.y * CLIPMAP_BAKE_STRIDE + gid.x;
    if (tap == 1u) {
      tapOffset = bake.east.xyz * eps;
    } else if (tap == 2u) {
      tapOffset = -bake.east.xyz * eps;
    } else if (tap == 3u) {
      tapOffset = bake.north.xyz * eps;
    } else if (tap == 4u) {
      tapOffset = -bake.north.xyz * eps;
    }
  }

  let R = max(bake.anchorDir.w, 1000.0);
  let invR = 1.0 / R;
  let localOffsetM = bake.east.xyz * xz.x + bake.north.xyz * xz.y + tapOffset;
  let dir3D = normalize(bake.anchorDir.xyz + localOffsetM * invR);
  var det = samplePlanetDetailed(dir3D, bake.planet);
  if (bake.climateMeta.z == 1u) {
    det.sample.x = clamp(sampleEquirectHeightTerrain(dir3D), 0.0, 1.0);
  }
  if (bake.climateMeta.y == 1u && bake.planet.tectonicMode != 4u) {
    let simC = sampleClimateCacheTerrain(dir3D, bake.climateMeta.x);
    let elev = clamp(det.sample.x, 0.0, 1.0);
    let hasSea = bake.planet.seaLevel > 0.001;
    let landMask = select(1.0, smoothstep(bake.planet.seaLevel - 0.04, bake.planet.seaLevel + 0.04, elev), hasSea);
    let altNorm = select(
      elev,
      max(0.0, (elev - bake.planet.seaLevel) / max(0.01, 1.0 - bake.planet.seaLevel)) * landMask,
      hasSea
    );
    let maxElevM = select(10500.0, bake.planet.maxElevationMeters, bake.planet.maxElevationMeters > 0.0);
    let altKm = evalMacroElevationMeters(altNorm, maxElevM, hasSea) * 0.001;
    let simTempK = applyClampedLapseRate(simC.x, altKm, bake.planet);
    let localM = (fbm3D(dir3D * 9.5, bake.planet.planetSeed + 547u, 2) - 0.5) * 0.08;
    let valleyBoost = det.midRelief.z * 0.06 - det.midRelief.y * 0.03;
    let simMoist = mix(1.0, clamp(simC.y + localM + valleyBoost, 0.02, 0.98), landMask);
    let simCloud = clamp(det.sample.w * mix(0.62, 1.38, simC.w), 0.0, 1.0);
    det.sample = vec4<f32>(elev, simTempK, simMoist, simCloud);
  }
  let res = evalTerrainFromDetail(det, dir3D, localOffsetM, R);

  if (isProbe) {
    let curDrop = (xz.x * xz.x + xz.y * xz.y) * (0.5 * invR);
    groundProbeOut[0] = vec4<f32>(res.elevRefined, res.tempRefined, res.moistRefined, res.heightM - curDrop);
    return;
  }

  if (tap == 0u) {
    let curDrop = (xz.x * xz.x + xz.y * xz.y) * (0.5 * invR);
    let finalH = res.heightM - curDrop;
    bakedSamples[idx] = vec4<f32>(res.elevRefined, res.tempRefined, res.moistRefined, finalH);
    bakedLandforms[idx] = res.landform;

    if (
      ringIdx == 0u &&
      gid.x >= 21u &&
      gid.x <= 45u &&
      gid.y >= 21u &&
      gid.y <= 45u
    ) {
      let cx = gid.x - 21u;
      let cz = gid.y - 21u;
      centerHeights[cz * 25u + cx] = finalH;
    }
  } else {
    bakedTapHeights[idx * 4u + (tap - 1u)] = res.heightM;
  }
}

@compute @workgroup_size(8, 8, 1)
fn cs_normals(@builtin(global_invocation_id) gid: vec3<u32>) {
  let ringIdx = gid.z;
  if (gid.x >= CLIPMAP_BAKE_STRIDE || gid.y >= CLIPMAP_BAKE_STRIDE || ringIdx >= CLIPMAP_RING_COUNT) {
    return;
  }
  let rMeta = ringMeta[ringIdx];
  if (rMeta.flags.x == 0u) {
    return;
  }
  let cellSize = rMeta.originCellSkirt.z;
  let eps = max(2.0, cellSize * 0.5);
  let xz = vec2<f32>(f32(gid.x) - 33.0, f32(gid.y) - 33.0) * cellSize + rMeta.originCellSkirt.xy;
  let idx = ringIdx * CLIPMAP_BAKE_VERTS_PER_RING + gid.y * CLIPMAP_BAKE_STRIDE + gid.x;
  let invR = 1.0 / max(bake.anchorDir.w, 1000.0);

  let base = idx * 4u;
  let hEPos = bakedTapHeights[base + 0u];
  let hENeg = bakedTapHeights[base + 1u];
  let hNPos = bakedTapHeights[base + 2u];
  let hNNeg = bakedTapHeights[base + 3u];

  let invTwoEps = 1.0 / (2.0 * eps);
  let dhdxPure = (hEPos - hENeg) * invTwoEps;
  let dhdyPure = (hNPos - hNNeg) * invTwoEps;
  let nPure = normalize(vec3<f32>(-dhdxPure, 1.0, dhdyPure));
  let pureSlope = clamp(1.0 - max(0.0, nPure.y), 0.0, 1.0);

  // Add analytical spherical curvature slope for the rendered tangent-frame normal
  let dhdxRender = dhdxPure - xz.x * invR;
  let dhdyRender = dhdyPure - xz.y * invR;
  let nRender = normalize(vec3<f32>(-dhdxRender, 1.0, dhdyRender));
  bakedNormals[idx] = vec4<f32>(nRender, pureSlope);
}
