// Zook Astro — Stage 5 Unified Close-Up Terrain Patch Shader (WGSL)
//
// Concatenated after `samplePlanet.wgsl` and `planetCellNoise.wgsl` at shader compile time.
// Floating-origin right-handed local frame: +X = east, +Y = up (anchorDir), -Z = north.
// Vertex positions use CPU `f64`-subtracted `tileRelCam`; normals come directly from
// the continuous central-difference `bakedNormals` buffer; fragment micro-noise &
// micro-craters use exact planet-space integer cell IDs + local `f32` offsets.

struct TerrainUniforms {
  // 0..63
  viewProj: mat4x4<f32>,
  // 64..127 (exact 64-byte PlanetParams)
  planet: PlanetParams,
  // 128..143 (.xyz = up/anchorDir, .w = planetRadiusM)
  anchorDir: vec4<f32>,
  // 144..159 (.xyz = east, .w = 0)
  east: vec4<f32>,
  // 160..175 (.xyz = north, .w = 0)
  north: vec4<f32>,
  // 176..191 (camHeightM, atmoOpacity, pressureBar, timeSec)
  cameraMeta: vec4<f32>,
  // 192..207 (.xyz = local sunDir, .w = freezingK)
  sunDir: vec4<f32>,
  // 208..223 (hasBiosphere, hasLiquid, isMolten, isNoSurface)
  flags: vec4<f32>,
  // 224..239
  oceanDeep: vec4<f32>,
  // 240..255
  oceanShallow: vec4<f32>,
  // 256..271
  landLow: vec4<f32>,
  // 272..287
  landHigh: vec4<f32>,
  // 288..303
  flora: vec4<f32>,
  // 304..319
  ice: vec4<f32>,
  // 320..335
  atmo: vec4<f32>,
  // 336..351
  starColor: vec4<f32>,
  // 352..367
  skyHorizon: vec4<f32>,
  // 368..383 (fogMaxDistM, displayLayer, gridStride, skirtDropM)
  extra: vec4<f32>,
  // 384..399 (.xyz = floor(anchorDir * R) in signed i32 meters, .w = 0)
  anchorCell: vec4<i32>,
  // 400..415 (.xyz = anchorDir * R - anchorCell in [0, 1), .w = 0.0)
  anchorFrac: vec4<f32>,
  // 416..431 (.xyz = CPU f64-subtracted f32(tileOrigin_f64 - camPos_f64) in local render basis, .w = 0.0)
  tileRelCam: vec4<f32>,
  // 432..447 (.x = intensity, .y = colonyType, .z = pressurizedMode, .w = cityCount)
  colonyMeta: vec4<f32>,
  // 448..463 (.rgb = city accent / night-light color, .w = floatingMode [0=land,1=ocean,2=cloud])
  colonyColor: vec4<f32>,
  // 464..479 (.x = archStyleId [0..9], .y = techLevel [0..1], .z = mineDensity [0..1], .w = industrialCityBias [0..1])
  colonyStyle: vec4<f32>,
};

struct ClipmapRingMeta {
  // (.x = snapEastM, .y = snapNorthM, .z = cellSizeM, .w = skirtDropM)
  originCellSkirt: vec4<f32>,
  // (.x = minE, .y = minN, .z = maxE, .w = maxN) of inner ring L-1 (inverted on Ring 0)
  innerBounds: vec4<f32>,
  // (.x = parityX, .y = parityZ, .z = isOutermost, .w = ringIndex)
  morphMeta: vec4<u32>,
  // (.x = dirtyFlag)
  flags: vec4<u32>,
};

@group(0) @binding(0) var<uniform> u: TerrainUniforms;
@group(0) @binding(1) var<storage, read> ringVerts: array<vec4<f32>>;
@group(0) @binding(2) var<storage, read> bakedSamples: array<vec4<f32>>;
@group(0) @binding(3) var<storage, read> bakedLandforms: array<vec4<f32>>;
@group(0) @binding(4) var<storage, read> bakedNormals: array<vec4<f32>>;
@group(0) @binding(5) var<storage, read> ringMeta: array<ClipmapRingMeta>;
@group(0) @binding(6) var<storage, read> settlement: SettlementBuffer;

struct VSOut {
  @builtin(position) pos: vec4<f32>,
  @location(0) relPos: vec3<f32>,
  @location(1) normalLocal: vec3<f32>,
  @location(2) sampleXYZ: vec3<f32>, // (elevation, temperatureK, moisture) — NO cloud .w
  @location(3) dir3D: vec3<f32>,
  @location(4) localOffsetM: vec3<f32>,
  @location(5) landform: vec4<f32>, // (lavaGlow, fissureDepth, craterEjecta, mountainRidge)
  @location(6) groundHeightM: f32,
  @location(7) surfaceSlope: f32,
  @location(8) patchXZ: vec2<f32>,
  @location(9) @interpolate(flat) innerBounds: vec4<f32>,
};

@vertex
fn vs_main(
  @builtin(vertex_index) vid: u32,
  @builtin(instance_index) ringIdx: u32
) -> VSOut {
  let v = ringVerts[vid];
  let rMeta = ringMeta[ringIdx];
  let cellSize = rMeta.originCellSkirt.z;
  let xz = vec2<f32>(v.x, v.y) * cellSize + rMeta.originCellSkirt.xy;
  let bakeIdx = u32(v.z + 0.5);
  let ringBase = ringIdx * 4489u;
  let idx0 = ringBase + bakeIdx;
  let isSkirt = v.w > 0.5;

  var s4 = bakedSamples[idx0];
  var n4 = bakedNormals[idx0];
  var lf = bakedLandforms[idx0];

  // Parity-exact vertex morphing toward coarser neighbor heights along outer ring band [0.7..1.0]
  let edgeDist = max(abs(v.x), abs(v.y)) / 32.0;
  let morphT = select(smoothstep(0.7, 1.0, edgeDist), 0.0, rMeta.morphMeta.z == 1u);
  if (morphT > 0.001) {
    let gx = u32(i32(round(v.x)) + 32);
    let gz = u32(i32(round(v.y)) + 32);
    let oddX = (gx + rMeta.morphMeta.x) & 1u;
    let oddZ = (gz + rMeta.morphMeta.y) & 1u;
    if (oddX == 1u || oddZ == 1u) {
      var off: u32 = 1u;
      if (oddX == 0u && oddZ == 1u) {
        off = 67u;
      } else if (oddX == 1u && oddZ == 1u) {
        off = 68u;
      }
      let idxA = ringBase + bakeIdx - off;
      let idxB = ringBase + bakeIdx + off;
      let sCoarse = 0.5 * (bakedSamples[idxA] + bakedSamples[idxB]);
      let nCoarse = 0.5 * (bakedNormals[idxA] + bakedNormals[idxB]);
      let lfCoarse = 0.5 * (bakedLandforms[idxA] + bakedLandforms[idxB]);
      s4 = mix(s4, sCoarse, morphT);
      let nMix = mix(n4.xyz, nCoarse.xyz, morphT);
      n4 = vec4<f32>(normalize(nMix), mix(n4.w, nCoarse.w, morphT));
      lf = mix(lf, lfCoarse, morphT);
    }
  }

  let skirtDrop = select(0.0, rMeta.originCellSkirt.w, isSkirt);
  let invR = 1.0 / max(u.anchorDir.w, 1000.0);
  let horizOffset = u.east.xyz * xz.x + u.north.xyz * xz.y;
  let dir3D = normalize(u.anchorDir.xyz + horizOffset * invR);

  // Floating cloud-city deck (+240 m) & per-city floating-ocean core clamping to sea level
  var vertY = s4.w;
  var vertN = n4.xyz;
  let cityCountV = min(u32(max(0.0, u.colonyMeta.w) + 0.5), MAX_COLONY_CITIES);
  if (cityCountV > 0u && u.colonyMeta.x > 0.01 && u.flags.z < 0.5) {
    let curDropV = (xz.x * xz.x + xz.y * xz.y) * (0.5 * invR);
    if (u.flags.w > 0.5 && u.colonyColor.w >= 1.5) {
      var cDenV: f32 = 0.0;
      for (var ci: u32 = 0u; ci < cityCountV; ci = ci + 1u) {
        let cpV = settlement.cities[ci];
        let vFlags = cityPointFlags(cpV);
        if (
          (vFlags & (CITY_FLAG_PAINT_AGRI | CITY_FLAG_PAINT_SOLAR | CITY_FLAG_PAINT_MINE)) != 0u ||
          ((vFlags & CITY_FLAG_PAINT_INDUSTRIAL) != 0u && cpV.dirAndCore.w <= 0.00001) ||
          cityPointLandmarkType(cpV) > 0u
        ) {
          continue;
        }
        let csmp = evalCityPoint(dir3D, cpV, ci, u.planet.planetSeed);
        cDenV = max(cDenV, max(csmp.y, csmp.z));
      }
      if (cDenV > 0.14) {
        let liftT = smoothstep(0.14, 0.24, cDenV);
        vertY = mix(vertY, 240.0 - curDropV, liftT);
        vertN = normalize(mix(vertN, vec3<f32>(0.0, 1.0, 0.0), liftT));
      }
    }
  }

  // Camera-relative render offset computed on CPU in f64 (`u.tileRelCam.xyz`)
  let relPos = vec3<f32>(xz.x, vertY - skirtDrop, -xz.y) + u.tileRelCam.xyz;

  var out: VSOut;
  out.pos = u.viewProj * vec4<f32>(relPos, 1.0);
  out.relPos = relPos;
  out.normalLocal = vertN;
  out.sampleXYZ = s4.xyz;
  out.dir3D = dir3D;
  out.localOffsetM = horizOffset + u.anchorDir.xyz * vertY;
  out.landform = lf;
  out.groundHeightM = vertY + (xz.x * xz.x + xz.y * xz.y) * (0.5 * invR);
  out.surfaceSlope = n4.w;
  out.patchXZ = xz;
  out.innerBounds = rMeta.innerBounds;
  return out;
}

@fragment
fn fs_main(in: VSOut) -> @location(0) vec4<f32> {
  // Hollow-ring overlap discard: cut outer ring strictly at Ring L-1's exact footprint
  if (
    in.patchXZ.x > in.innerBounds.x &&
    in.patchXZ.x < in.innerBounds.z &&
    in.patchXZ.y > in.innerBounds.y &&
    in.patchXZ.y < in.innerBounds.w
  ) {
    discard;
  }

  let elev = clamp(in.sampleXYZ.x, 0.0, 1.0);
  let tempK = in.sampleXYZ.y;
  let moist = clamp(in.sampleXYZ.z, 0.0, 1.0);

  let seaLevel = u.planet.seaLevel;
  let freezingK = u.sunDir.w;
  let hasBiosphere = u.flags.x;
  let hasLiquid = u.flags.y;
  let isMolten = u.flags.z;
  let isNoSurface = u.flags.w;

  let dist = length(in.relPos);
  var N = normalize(in.normalLocal);
  // Pure planet-space terrain slope from central differences (zero curvature bias)
  let slope = clamp(in.surfaceSlope, 0.0, 1.0);
  let cliffMask = smootherstep(0.14, 0.52, slope);
  let lavaGlow = clamp(in.landform.x, 0.0, 1.0);
  let fissure = clamp(in.landform.y, 0.0, 1.0);
  let ejecta = in.landform.z;
  let mtnRidge = clamp(in.landform.w, 0.0, 1.0);

  let aCell = u.anchorCell.xyz;
  let aFrac = u.anchorFrac.xyz;
  let lp = in.localOffsetM;
  let seed = u.planet.planetSeed;
  let texTier = u32(u.anchorCell.w & 3);
  let terrainTier = u32((u.anchorCell.w >> 4) & 3);
  var texScale: f32 = 1.0;
  if (texTier == 0u) {
    texScale = 0.35;
  } else if (texTier == 1u) {
    texScale = 0.70;
  } else if (texTier == 3u) {
    texScale = 1.55;
  }
  let fade16 = 1.0 - smoothstep(12000.0 * texScale, 42000.0 * texScale, dist);
  let fade4 = 1.0 - smoothstep(900.0 * texScale, 7500.0 * texScale, dist);
  let fade1 = 1.0 - smoothstep(80.0 * texScale, 1100.0 * texScale, dist);

  let n16 = noise3DPlanetCell(splitPlanetCell(aCell, aFrac, lp, 4u), seed + 5101u) - 0.5;
  var n4: f32 = 0.0;
  var n1: f32 = 0.0;
  if (fade4 > 0.005) {
    n4 = noise3DPlanetCell(splitPlanetCell(aCell, aFrac, lp, 2u), seed + 6101u) - 0.5;
  }
  if (fade1 > 0.005) {
    n1 = noise3DPlanetCell(splitPlanetCell(aCell, aFrac, lp, 0u), seed + 7103u) - 0.5;
  }

  // Smooth continuous fragment-shader shoreline (zero sawtooth grid intersections)
  let hasOceanNow = hasLiquid * step(0.001, seaLevel);
  let hasFreeze = step(1.0, freezingK) * (1.0 - isMolten);
  let seaIceMask = (1.0 - smootherstep(freezingK - 18.0, freezingK + 4.0, tempK)) * hasFreeze;
  let altNorm = clamp((elev - seaLevel) / max(0.01, 1.0 - seaLevel), 0.0, 1.0);
  let depthNorm = clamp((seaLevel - elev) / max(0.01, seaLevel), 0.0, 1.0);
  let microCoastM = n16 * 0.55 * fade16;
  let waterDepth = -(in.groundHeightM + microCoastM);
  let submergedMask = smoothstep(0.0, 2.0, waterDepth) * hasOceanNow;

  // Moisture- & altitude-coupled snowpack / glacier (no ruler-straight white walls)
  let snowBase = (1.0 - smootherstep(freezingK - 22.0, freezingK + 6.0, tempK)) * hasFreeze;
  let alpineSnow =
    smootherstep(0.50, 0.90, altNorm) *
    (1.0 - smootherstep(freezingK - 6.0, freezingK + 18.0, tempK)) *
    hasFreeze;
  let landSnowMask = clamp(
    snowBase * (0.42 + 0.68 * smootherstep(0.08, 0.55, moist)) + alpineSnow * 0.72,
    0.0,
    1.0
  );

  // C² 5-biome vegetated shading
  let dT = select(tempK - 273.15, tempK - freezingK, hasFreeze > 0.5);
  let heatBioW = 1.0 - smootherstep(52.0, 74.0, dT);
  let scorchedMask = smootherstep(58.0, 88.0, dT) * (1.0 - landSnowMask) * (1.0 - isMolten);
  let aridMask =
    max(
      (1.0 - smootherstep(0.10, 0.28, moist)) * smootherstep(-4.0, 22.0, dT),
      scorchedMask * 0.65
    );
  let shrubMask =
    smootherstep(0.14, 0.24, moist) *
    (1.0 - smootherstep(0.28, 0.38, moist)) *
    (1.0 - smootherstep(0.32, 0.64, altNorm)) *
    hasBiosphere *
    heatBioW;
  let grassMask =
    smootherstep(0.26, 0.36, moist) *
    (1.0 - smootherstep(0.46, 0.56, moist)) *
    smootherstep(6.0, 14.0, dT) *
    (1.0 - smootherstep(0.32, 0.66, altNorm)) *
    hasBiosphere *
    heatBioW;
  let forestMask =
    smootherstep(0.40, 0.54, moist) *
    (1.0 - smootherstep(0.36, 0.74, altNorm)) *
    hasBiosphere *
    heatBioW;
  let borealCol = u.flora.rgb * vec3<f32>(0.62, 0.80, 0.88);
  let tropCol = u.flora.rgb * vec3<f32>(0.76, 1.12, 0.78);
  let forestCol = mix(
    mix(borealCol, u.flora.rgb, smootherstep(10.0, 18.0, dT)),
    tropCol,
    smootherstep(22.0, 30.0, dT)
  );
  let shrubCol = mix(u.landLow.rgb * 1.02, u.flora.rgb * 0.76, 0.34);
  let grassCol = mix(u.landLow.rgb * vec3<f32>(1.06, 1.04, 0.74), u.flora.rgb * vec3<f32>(1.14, 1.08, 0.68), 0.58);
  let scorchedCol = mix(u.landLow.rgb * vec3<f32>(1.18, 0.92, 0.68), u.landHigh.rgb * vec3<f32>(1.08, 0.84, 0.62), 0.35);
  let tundraMask = (1.0 - smootherstep(-8.0, 6.0, dT)) * hasFreeze;
  let beachMask =
    (1.0 - smootherstep(0.0, 0.065, altNorm)) *
    hasOceanNow *
    (1.0 - isMolten) *
    (1.0 - landSnowMask * 0.7);
  let wetShoreMask =
    smoothstep(-1.4, 0.35, waterDepth) *
    (1.0 - smoothstep(0.35, 2.2, waterDepth)) *
    hasOceanNow *
    (1.0 - isMolten) *
    (1.0 - seaIceMask);

  let desertCol = u.landLow.rgb * vec3<f32>(1.16, 1.06, 0.86);
  let sandTint = mix(u.landLow.rgb * 1.18, vec3<f32>(0.78, 0.73, 0.59), 0.45);
  let midlandCol = mix(u.landLow.rgb, u.landHigh.rgb, 0.45) * vec3<f32>(1.03, 1.01, 0.97);
  let alpineRockCol = mix(u.landHigh.rgb, u.ice.rgb * 0.72 + vec3<f32>(0.22, 0.23, 0.25), 0.34);
  var landCol = mix(u.landLow.rgb, desertCol, aridMask * (1.0 - landSnowMask));
  landCol = mix(landCol, midlandCol, smootherstep(0.06, 0.42, altNorm));
  landCol = mix(landCol, u.landHigh.rgb, smootherstep(0.32, 0.74, altNorm));
  landCol = mix(landCol, alpineRockCol, smootherstep(0.64, 0.96, altNorm));
  landCol = mix(landCol, shrubCol, shrubMask * (1.0 - landSnowMask) * (1.0 - cliffMask * 0.8));
  landCol = mix(landCol, grassCol, grassMask * (1.0 - landSnowMask) * (1.0 - cliffMask * 0.8));
  landCol = mix(landCol, forestCol, forestMask * (1.0 - landSnowMask) * (1.0 - cliffMask * 0.85));
  landCol = mix(landCol, sandTint, beachMask * 0.72);
  landCol = mix(landCol, scorchedCol, scorchedMask * 0.75 * (1.0 - cliffMask * 0.5));
  landCol = landCol * (1.0 - wetShoreMask * 0.28);
  landCol = mix(landCol, mix(u.landHigh.rgb * 0.82, u.ice.rgb * 0.76, 0.42), tundraMask * 0.60);
  landCol = mix(landCol, u.ice.rgb, landSnowMask * (1.0 - cliffMask * 0.65));

  // Landform albedo tinting: alpine ridges, crater ejecta/bowls & smooth thermal fissures/ice lineae
  let airlessK = 1.0 - smootherstep(0.01, 0.25, u.cameraMeta.z);
  landCol = mix(landCol, u.landHigh.rgb * 0.90, mtnRidge * 0.45 * (1.0 - landSnowMask * 0.5));
  let rimDust = max(0.0, ejecta);
  let bowlDark = min(0.0, ejecta);
  landCol = mix(landCol, mix(landCol * 1.32, u.ice.rgb, 0.22), rimDust * mix(0.55, 0.78, airlessK));
  landCol = landCol * (1.0 + bowlDark * mix(0.28, 0.42, airlessK));
  if (fissure > 0.005) {
    let cryoFissureW = (1.0 - smootherstep(freezingK - 12.0, freezingK + 4.0, tempK)) * hasFreeze;
    let fissureRockCol = landCol * (1.0 - fissure * 0.46);
    let fissureIceCol = mix(landCol, vec3<f32>(0.18, 0.54, 0.78), fissure * 0.72);
    landCol = mix(fissureRockCol, fissureIceCol, cryoFissureW);
  }

  // Exposed bedrock strata on steep slopes (pure radial groundHeightM; glacial cyan-blue on frozen cliffs)
  if (cliffMask > 0.01 && isNoSurface < 0.5) {
    let strataBand = sin(in.groundHeightM * 0.14 + n16 * 5.0 + n4 * 1.8) * 0.5 + 0.5;
    let bedrock = mix(u.landLow.rgb * 0.72, u.landHigh.rgb * 0.85, strataBand);
    let glacialWall = mix(vec3<f32>(0.24, 0.58, 0.82), u.ice.rgb * vec3<f32>(0.78, 0.95, 1.08), strataBand);
    let wallMat = mix(bedrock, glacialWall, clamp(landSnowMask * 0.92, 0.0, 1.0));
    landCol = mix(landCol, wallMat, cliffMask * 0.88);
  }

  // Distinct procedural ground material weights (grass, forest floor, sand, rock/cliff, snow, glacial ice, tundra)
  let glacialIceW = clamp(landSnowMask * cliffMask * 1.15, 0.0, 1.0);
  let wSnow = clamp(landSnowMask * (1.0 - cliffMask), 0.0, 1.0);
  let wIce = glacialIceW;
  let wGrass = clamp((grassMask + shrubMask * 0.5) * (1.0 - landSnowMask) * (1.0 - cliffMask * 0.85), 0.0, 1.0);
  let wForest = clamp(forestMask * (1.0 - landSnowMask) * (1.0 - cliffMask * 0.88), 0.0, 1.0);
  let wSand = clamp(max(aridMask * (1.0 - airlessK), max(beachMask * 0.92, scorchedMask * 0.55)) * (1.0 - landSnowMask) * (1.0 - cliffMask * 0.8), 0.0, 1.0);
  let wTundra = clamp(tundraMask * 0.75 * (1.0 - landSnowMask) * (1.0 - cliffMask * 0.8), 0.0, 1.0);
  let coveredW = clamp(wSnow + wIce + wGrass + wForest + wSand + wTundra, 0.0, 1.0);
  let wRock = max(max(cliffMask * (1.0 - wIce), scorchedMask * 0.45 * (1.0 - wIce)), max(0.0, 1.0 - coveredW));

  // Discrete CityPoint Biomes & Districts: Spaceport (4u), OceanPort (5u), Downtown (1u), Suburbs (2u), Agri (3u)
  var cityNightGlow = vec3<f32>(0.0);
  var cityGroundMask: f32 = 0.0;
  var cityUrbCol = vec3<f32>(0.32, 0.34, 0.39);
  var cityBiomeId: u32 = CITY_BIOME_NONE;
  var bestCore: f32 = 0.0;
  var bestSuburb: f32 = 0.0;
  var bestSpaceport: f32 = 0.0;
  var bestSpClear: f32 = 0.0;
  var bestSpRing: f32 = 0.0;
  var bestOceanPort: f32 = 0.0;
  var bestFloat: f32 = 0.0;
  var bestDome: f32 = 0.0;
  var bestDomeRing: f32 = 0.0;
  var agriMask: f32 = 0.0;
  var paintedAgri: f32 = 0.0;
  var paintedSolar: f32 = 0.0;
  var paintedMine: f32 = 0.0;
  var paintedIndustrial: f32 = 0.0;
  var constructingMask: f32 = 0.0;
  var blueprintMask: f32 = 0.0;
  var roadMask: f32 = 0.0;
  var roadTypeOut: u32 = 0u;
  var roadDistEdge: f32 = 1.0;
  var roadDistM: f32 = 1e6;
  var roadHalfM: f32 = 6.0;
  var roadAlongM: f32 = 0.0;
  var borderMask: f32 = 0.0;
  var borderActive: f32 = 0.0;
  var borderAlongM: f32 = 0.0;
  var solarGlintCell: f32 = 0.0;
  let agriIntensity = max(0.0, u.tileRelCam.w);
  let solarIntensity = max(0.0, -u.tileRelCam.w);
  let cityCount = min(u32(max(0.0, u.colonyMeta.w) + 0.5), MAX_COLONY_CITIES);
  let isCloudCityMode = u.colonyColor.w >= 1.5 && isNoSurface > 0.5;
  let isLandCityMode = u.colonyColor.w < 0.5 && isNoSurface < 0.5;
  let isIceGuard = (landSnowMask >= 0.08) || (seaIceMask >= 0.08);
  let isFlatLandGuard =
    (isNoSurface < 0.5) &&
    (isMolten < 0.5) &&
    (submergedMask < 0.02) &&
    (altNorm <= 0.48) &&
    (in.surfaceSlope < 0.14);
  let dCity = normalize(in.dir3D);
  let nightW = 1.0 - smoothstep(-0.12, 0.22, normalize(u.sunDir.xyz).y);
  let isOceanRoadT = submergedMask >= 0.02;
  // Evaluate Voronoi tile surveyor borders even on unclaimed tiles (cityCount == 0u)
  if (isMolten < 0.5) {
    let hdrBorder = min(u32(max(0.0, settlement.roads[0].aAndWidth.x) + 0.5), MAX_ROAD_SEGMENTS - 1u);
    let minBorderW = (1.6 + dist * 0.0024) / max(u.anchorDir.w, 1000.0);
    for (var bi: u32 = 1u; bi <= hdrBorder; bi = bi + 1u) {
      let bSeg = settlement.roads[bi];
      let bType = roadSegmentType(bSeg);
      if (!isTileBorderRoadType(bType)) { continue; }
      let ba = bSeg.aAndWidth.xyz;
      let bb = bSeg.bAndType.xyz;
      let isAct = bType == ROAD_TYPE_TILE_BORDER_ACTIVE;
      let bEffW = max(bSeg.aAndWidth.w, minBorderW * select(0.75, 1.15, isAct));
      let bMid = (ba + bb) * 0.5;
      if (length(dCity - bMid) > length(bb - ba) * 0.5 + bEffW * 1.6) { continue; }
      let bdA = distToRoadSegmentWithAlong(dCity, ba, bb);
      let bm = 1.0 - smoothstep(bEffW * 0.55, bEffW * 1.1, bdA.x);
      let bActF = select(0.0, 1.0, isAct);
      if (bm > borderMask || (isAct && bm > 0.15 && borderActive < 0.5)) {
        borderMask = max(borderMask, bm);
        if (isAct && bm > 0.15) { borderActive = 1.0; }
        borderAlongM = bdA.y * u.anchorDir.w;
      }
    }
  }
  if (cityCount > 0u && u.colonyMeta.x > 0.01 && isMolten < 0.5) {
    let hdrInter = min(u32(max(0.0, settlement.roads[0].aAndWidth.x) + 0.5), MAX_ROAD_SEGMENTS - 1u);
    let hdrTotal = min(u32(max(0.0, settlement.roads[0].aAndWidth.y) + 0.5), MAX_ROAD_SEGMENTS - 1u);
    let minVisW = (0.35 + dist * 0.0014) / max(u.anchorDir.w, 1000.0);
    for (var ri: u32 = 1u; ri <= hdrInter; ri = ri + 1u) {
      let seg = settlement.roads[ri];
      let a = seg.aAndWidth.xyz;
      let b = seg.bAndType.xyz;
      let rType = roadSegmentType(seg);
      if (isBridgeRoadType(rType) || isTileBorderRoadType(rType)) { continue; }
      let effW = max(seg.aAndWidth.w, minVisW);
      let mid = (a + b) * 0.5;
      if (length(dCity - mid) > length(b - a) * 0.5 + effW * 1.6) { continue; }
      if (!roadSegmentMatchesSurface(rType, isFlatLandGuard, isIceGuard, isOceanRoadT)) { continue; }
      let dAndA = distToRoadSegmentWithAlong(dCity, a, b);
      let dSeg = dAndA.x;
      let m = 1.0 - smoothstep(effW * 0.92, effW * 1.04, dSeg);
      if (m > roadMask) {
        roadMask = m;
        roadTypeOut = rType;
        roadDistEdge = dSeg / max(effW, 1e-6);
        roadDistM = dSeg * u.anchorDir.w;
        roadHalfM = effW * u.anchorDir.w;
        roadAlongM = dAndA.y * u.anchorDir.w;
      }
    }
    let invRDome = 1.0 / max(u.anchorDir.w, 1000.0);
    var insideAnyDomeShell = false;
    for (var dsi: u32 = 0u; dsi < cityCount; dsi = dsi + 1u) {
      let dscp = settlement.cities[dsi];
      let dsFlags = cityPointFlags(dscp);
      if ((dsFlags & CITY_FLAG_DOME_SHELL) == 0u || (dsFlags & CITY_FLAG_BLUEPRINT) != 0u) { continue; }
      let dsR = clamp(dscp.dirAndCore.w, 180.0 * invRDome, 1350.0 * invRDome);
      if (length(dCity - dscp.dirAndCore.xyz) < dsR * 0.98) {
        insideAnyDomeShell = true;
        break;
      }
    }
    for (var ci: u32 = 0u; ci < cityCount; ci = ci + 1u) {
      let cp = settlement.cities[ci];
      let cFlags = cityPointFlags(cp);
      let isIndBrush = (cFlags & CITY_FLAG_PAINT_INDUSTRIAL) != 0u && cp.dirAndCore.w <= 0.00001;
      let isRuralPaint = (cFlags & (CITY_FLAG_PAINT_AGRI | CITY_FLAG_PAINT_SOLAR | CITY_FLAG_PAINT_MINE)) != 0u || isIndBrush;
      let cConstr = (cFlags & CITY_FLAG_UNDER_CONSTRUCTION) != 0u;
      let cBlue = (cFlags & CITY_FLAG_BLUEPRINT) != 0u;
      if ((cFlags & CITY_FLAG_DOME_SHELL) != 0u) {
        let domeR = max(cp.dirAndCore.w, 0.00028);
        let dmDist = length(dCity - cp.dirAndCore.xyz);
        if (dmDist < domeR * 1.06) {
          let ringT = smoothstep(domeR * 0.93, domeR * 0.97, dmDist) * (1.0 - smoothstep(domeR * 0.99, domeR * 1.03, dmDist));
          bestDomeRing = max(bestDomeRing, ringT);
          bestDome = max(bestDome, ringT * 0.85);
          if (cConstr) { constructingMask = max(constructingMask, ringT); }
          if (cBlue) { blueprintMask = max(blueprintMask, ringT); }
        }
        continue;
      }
      if ((cFlags & CITY_FLAG_DOME_CLIPPED) != 0u && !insideAnyDomeShell) {
        continue;
      }
      if (cityPointLandmarkType(cp) > 0u) {
        if ((cFlags & CITY_FLAG_FLOATING) == 0u) {
          let padR = max(cp.radiiAndMeta.x, 0.00028);
          let lmDist = length(dCity - cp.dirAndCore.xyz);
          if (lmDist < padR * 1.25) {
            let lmPad = 1.0 - citySmooth01(padR * 0.72, padR * 1.05, lmDist);
            bestSpaceport = max(bestSpaceport, lmPad);
            bestSpClear = max(bestSpClear, lmPad);
            if (cConstr) { constructingMask = max(constructingMask, lmPad); }
            if (cBlue) { blueprintMask = max(blueprintMask, lmPad); }
          }
        }
        continue;
      }
      if (isRuralPaint) {
        let pm = evalRuralPaintMask(dCity, cp, ci, seed);
        if ((cFlags & CITY_FLAG_PAINT_AGRI) != 0u) { paintedAgri = max(paintedAgri, pm); }
        if ((cFlags & CITY_FLAG_PAINT_SOLAR) != 0u) { paintedSolar = max(paintedSolar, pm); }
        if ((cFlags & CITY_FLAG_PAINT_MINE) != 0u) { paintedMine = max(paintedMine, pm); }
        if (isIndBrush) { paintedIndustrial = max(paintedIndustrial, pm); }
        if (cConstr) { constructingMask = max(constructingMask, pm); }
        if (cBlue) { blueprintMask = max(blueprintMask, pm); }
        continue;
      }
      let isSuburbPaint = (cFlags & CITY_FLAG_PAINT_SUBURB) != 0u;
      let cFloat = (cFlags & CITY_FLAG_FLOATING) != 0u;
      let cDomed = (cFlags & CITY_FLAG_DOMED) != 0u;
      let cCityOk = select(
        isFlatLandGuard && (!isIceGuard || cDomed),
        select((isNoSurface < 0.5) && !isIceGuard, isCloudCityMode, isCloudCityMode),
        cFloat
      );
      let cOpOk = (isNoSurface < 0.5) && !isIceGuard && (cFloat || depthNorm < 0.24);
      if (cCityOk || cOpOk) {
        let dOut = evalCityDistricts(dCity, cp);
        if (cCityOk && dOut.x > bestSpaceport) {
          bestSpaceport = dOut.x;
          bestSpRing = max(bestSpRing, dOut.w);
          if (cConstr) { constructingMask = max(constructingMask, dOut.x); }
          if (cBlue) { blueprintMask = max(blueprintMask, dOut.x); }
        }
        if (cCityOk && dOut.y > bestSpClear) { bestSpClear = dOut.y; }
        if (cOpOk && dOut.z > bestOceanPort) { bestOceanPort = dOut.z; }
      }
      if (cCityOk) {
        let csmp = evalCityPoint(dCity, cp, ci, seed);
        if (!isSuburbPaint && csmp.y > bestCore) {
          bestCore = csmp.y;
          bestFloat = select(bestFloat, 1.0, cFloat);
          if (cConstr) { constructingMask = max(constructingMask, csmp.y); }
          if (cBlue) { blueprintMask = max(blueprintMask, csmp.y); }
          if (cDomed) {
            bestDome = max(bestDome, csmp.y);
            bestDomeRing = max(bestDomeRing, smoothstep(0.24, 0.42, csmp.y) * (1.0 - smoothstep(0.46, 0.68, csmp.y)));
          }
        }
        if (csmp.z > bestSuburb) {
          bestSuburb = csmp.z;
          if (cConstr) { constructingMask = max(constructingMask, csmp.z * 0.85); }
          if (cBlue) { blueprintMask = max(blueprintMask, csmp.z * 0.85); }
          if (bestCore <= 0.35) { bestFloat = select(bestFloat, 1.0, cFloat); }
          if (cDomed) { bestDome = max(bestDome, csmp.z * 0.45); }
        }
      }
      // Local intra-urban road segments strictly inside suburbRadius
      let rOff = cityRoadOffset(cp);
      let rCnt = cityRoadCount(cp);
      if (rCnt > 0u && length(dCity - cp.dirAndCore.xyz) < cp.radiiAndMeta.x * 1.45) {
        let rEnd = min(rOff + rCnt, hdrTotal + 1u);
        for (var lri: u32 = rOff; lri < rEnd; lri = lri + 1u) {
          let seg = settlement.roads[lri];
          let rType = roadSegmentType(seg);
          if (isBridgeRoadType(rType) && isOceanRoadT) { continue; }
          let effW = max(seg.aAndWidth.w, minVisW * 0.72);
          let a = seg.aAndWidth.xyz;
          let b = seg.bAndType.xyz;
          if (length(dCity - (a + b) * 0.5) > length(b - a) * 0.5 + effW * 1.6) { continue; }
          if (!roadSegmentMatchesSurface(rType, isFlatLandGuard, isIceGuard, isOceanRoadT)) { continue; }
          if (rType == ROAD_TYPE_CANAL && altNorm >= 0.16) { continue; }
          let dAndA = distToRoadSegmentWithAlong(dCity, a, b);
          let dSeg = dAndA.x;
          let m = 1.0 - smoothstep(effW * 0.92, effW * 1.04, dSeg);
          if (m > roadMask) {
            roadMask = m;
            roadTypeOut = rType;
            roadDistEdge = dSeg / max(effW, 1e-6);
            roadDistM = dSeg * u.anchorDir.w;
            roadHalfM = effW * u.anchorDir.w;
            roadAlongM = dAndA.y * u.anchorDir.w;
          }
        }
      }
    }
    bestSuburb = bestSuburb * (1.0 - bestSpClear * 0.92);
    // Spaceport & OceanPort are buildings/harbors, NOT biomes: Downtown > Suburbs > None.
    if (bestCore > 0.35) {
      cityBiomeId = CITY_BIOME_DOWNTOWN;
    } else if (bestSuburb > 0.14) {
      cityBiomeId = CITY_BIOME_SUBURBS;
    }
    if (cityBiomeId != CITY_BIOME_NONE) {
      let subT = smoothstep(0.14, 0.82, bestSuburb);
      let coreT = smoothstep(0.32, 0.78, bestCore);
      let lotNoise = noise3DPlanetCell(splitPlanetCell(aCell, aFrac, lp, 3u), seed + 29173u);
      if (cityBiomeId == CITY_BIOME_DOWNTOWN) {
        let dtBase = select(vec3<f32>(0.24, 0.26, 0.31), vec3<f32>(0.54, 0.50, 0.40), isCloudCityMode);
        cityUrbCol = mix(dtBase * (0.86 + 0.28 * lotNoise), u.colonyColor.rgb, 0.12);
        cityGroundMask = max(coreT, 0.82) * 0.92;
        cityNightGlow = u.colonyColor.rgb * u.colonyMeta.x * (0.75 + 0.65 * bestCore) * nightW * 0.72;
        if (bestDome > 0.08) {
          cityUrbCol = mix(cityUrbCol, vec3<f32>(0.52, 0.90, 1.0), clamp(bestDome * 0.14 + bestDomeRing * 0.72, 0.0, 0.80));
          cityNightGlow = cityNightGlow + vec3<f32>(0.35, 0.88, 1.0) * bestDomeRing * 0.42 * nightW;
        }
      } else {
        let subBase = select(vec3<f32>(0.45, 0.44, 0.42), vec3<f32>(0.44, 0.43, 0.39), isCloudCityMode);
        cityUrbCol = mix(subBase * (0.88 + 0.24 * lotNoise), u.colonyColor.rgb, 0.06);
        cityGroundMask = subT * select(0.50, 0.82, isCloudCityMode);
        let speckle = citySuburbSpeckle(dCity, seed);
        cityNightGlow = u.colonyColor.rgb * u.colonyMeta.x * 0.32 * subT * speckle * nightW;
      }
      landCol = mix(landCol, cityUrbCol, cityGroundMask);
    } else if (bestSpaceport > 0.35) {
      // Subtle dark tarmac pad strictly beneath the massive Spaceport megastructure (not a biome swatch).
      let spT = smoothstep(0.32, 0.72, bestSpaceport);
      landCol = mix(landCol, vec3<f32>(0.15, 0.17, 0.20), spT * 0.85);
      cityGroundMask = max(cityGroundMask, spT * 0.85);
      cityNightGlow = max(cityNightGlow, vec3<f32>(0.55, 0.90, 1.0) * u.colonyMeta.x * bestSpRing * 0.55 * nightW);
    }
  }
  // Rural Solar Array (7u), Extraction / Mine (6u) & Rural Agriculture (3u)
  if (
    cityBiomeId == CITY_BIOME_NONE &&
    isNoSurface < 0.5 &&
    isMolten < 0.5 &&
    submergedMask < 0.02 &&
    u.colonyMeta.x > 0.01 &&
    u.colonyColor.w < 0.5
  ) {
    var mineScore: f32 = 0.0;
    if (u.colonyStyle.z > 0.001) {
      mineScore = evalMineSuitability(dCity, altNorm, in.surfaceSlope, u.colonyStyle.z, seed);
    }
    mineScore = max(mineScore, paintedMine);
    var solarScore: f32 = 0.0;
    if (isFlatLandGuard && !isIceGuard && solarIntensity > 0.01) {
      solarScore = evalSolarSuitability(dCity, tempK, freezingK, moist, solarIntensity, seed);
    }
    var agriScore: f32 = 0.0;
    if (isFlatLandGuard && !isIceGuard && agriIntensity > 0.01) {
      agriScore = evalAgriSuitability(dCity, tempK, freezingK, moist, agriIntensity, seed);
    }
    if (!isIceGuard && in.surfaceSlope < 0.28) {
      solarScore = max(solarScore, paintedSolar);
      agriScore = max(agriScore, paintedAgri);
    }
    if (paintedIndustrial > 0.30 && in.surfaceSlope < 0.28) {
      agriMask = smoothstep(0.30, 0.62, paintedIndustrial);
      let camAltPos = max(0.0, u.cameraMeta.x);
      let yFade = (1.0 - smoothstep(8000.0, 32000.0, dist)) * (1.0 - smoothstep(9000.0, 28000.0, camAltPos));
      let gx = abs(fract(dCity.x * u.anchorDir.w * 0.032) - 0.5);
      let gz = abs(fract(dCity.z * u.anchorDir.w * 0.032) - 0.5);
      let yardLine = 1.0 - smoothstep(0.0, 0.08, min(gx, gz));
      let yardNoise = noise3DPlanetCell(splitPlanetCell(aCell, aFrac, lp, 3u), seed + 44123u);
      var indCol = vec3<f32>(0.22, 0.24, 0.27) * (0.88 + 0.24 * yardNoise);
      indCol = mix(indCol, vec3<f32>(0.34, 0.36, 0.40), yardLine * 0.35 * yFade);
      cityUrbCol = indCol;
      cityGroundMask = agriMask * 0.90;
      landCol = mix(landCol, cityUrbCol, cityGroundMask);
      let indLights = mineFloodlights(dCity, seed ^ 0x4b1d2e3fu);
      cityNightGlow = vec3<f32>(1.0, 0.66, 0.28) * indLights * 0.42 * agriMask * u.colonyMeta.x * nightW;
    } else if (solarScore > 0.32 && solarScore >= mineScore) {
      agriMask = smoothstep(0.32, 0.64, solarScore);
      if (solarScore > 0.36) {
        cityBiomeId = CITY_BIOME_SOLAR_ARRAY;
      }
      let camAltPos = max(0.0, u.cameraMeta.x);
      let fineFade = (1.0 - smoothstep(1800.0, 12000.0, dist)) * (1.0 - smoothstep(2200.0, 11000.0, camAltPos));
      let macroFade = (1.0 - smoothstep(8000.0, 48000.0, dist)) * (1.0 - smoothstep(9000.0, 38000.0, camAltPos));
      let vFreq = clamp(u.anchorDir.w / 260.0, 600.0, 4800.0);
      let sMean = vec4<f32>(0.07, 0.14, 0.25, 0.72);
      var sFine = sMean;
      if (fineFade > 0.01) {
        sFine = evalSolarArrayAlbedo(dCity, vFreq, fineFade, seed);
      }
      var sMacro = sMean;
      if (macroFade > 0.01) {
        sMacro = evalSolarArrayAlbedo(dCity, vFreq * 0.22, macroFade, seed ^ 0x243f6a88u);
      }
      cityUrbCol = mix(sMacro.rgb, sFine.rgb, 0.55 + 0.30 * fineFade);
      solarGlintCell = mix(sMacro.w, sFine.w, 0.55 + 0.30 * fineFade);
      cityGroundMask = agriMask * 0.92;
      landCol = mix(landCol, cityUrbCol, cityGroundMask);
      let sf = solarSubstationLights(dCity, seed);
      cityNightGlow = mix(vec3<f32>(0.25, 0.82, 1.0), vec3<f32>(1.0, 0.78, 0.32), 0.25) * sf * 0.36 * agriMask * u.colonyMeta.x * nightW;
    } else if (mineScore > 0.32 && (mineScore >= agriScore || isIceGuard || !isFlatLandGuard)) {
      agriMask = smoothstep(0.32, 0.64, mineScore);
      if (mineScore > 0.36) {
        cityBiomeId = CITY_BIOME_MINE;
      }
      let camAltPos = max(0.0, u.cameraMeta.x);
      let qFade = (1.0 - smoothstep(8000.0, 32000.0, dist)) * (1.0 - smoothstep(9000.0, 28000.0, camAltPos));
      let vFreq = clamp(u.anchorDir.w / 280.0, 500.0, 4200.0);
      cityUrbCol = vec3<f32>(0.42, 0.31, 0.25);
      if (qFade > 0.01) {
        cityUrbCol = evalMineQuarryAlbedo(dCity, vFreq, qFade, seed);
      }
      cityGroundMask = agriMask * 0.88;
      landCol = mix(landCol, cityUrbCol, cityGroundMask);
      let mf = mineFloodlights(dCity, seed);
      cityNightGlow = vec3<f32>(1.0, 0.68, 0.34) * mf * 0.38 * agriMask * u.colonyMeta.x * nightW;
    } else if (agriScore > 0.32) {
      agriMask = smoothstep(0.32, 0.64, agriScore);
      if (agriScore > 0.36) {
        cityBiomeId = CITY_BIOME_AGRICULTURE;
      }
      let camAltPos = max(0.0, u.cameraMeta.x);
      let fineFade = (1.0 - smoothstep(1800.0, 12000.0, dist)) * (1.0 - smoothstep(2200.0, 11000.0, camAltPos));
      let macroFade = (1.0 - smoothstep(8000.0, 48000.0, dist)) * (1.0 - smoothstep(9000.0, 38000.0, camAltPos));
      let vFreq = clamp(u.anchorDir.w / 260.0, 600.0, 4800.0);
      let agriMean = vec3<f32>(0.55, 0.52, 0.26);
      var cFine = agriMean;
      if (fineFade > 0.01) {
        let vFine = evalAgriVoronoi3D(dCity, vFreq, seed);
        cFine = evalAgriAlbedo(vFine.x, vFine.y, vFine.z, fineFade);
      }
      var cMacro = agriMean;
      if (macroFade > 0.01) {
        let vMacro = evalAgriVoronoi3D(dCity, vFreq * 0.22, seed ^ 0x243f6a88u);
        cMacro = evalAgriAlbedo(vMacro.x, vMacro.y, vMacro.z, macroFade);
      }
      cityUrbCol = mix(cMacro, cFine, 0.55 + 0.30 * fineFade);
      cityGroundMask = agriMask * 0.86;
      landCol = mix(landCol, cityUrbCol, cityGroundMask);
      let rural = agriRuralPinpricks(dCity, seed);
      let agriGlowCol = mix(vec3<f32>(1.0, 0.84, 0.52), u.colonyColor.rgb, 0.35);
      cityNightGlow = agriGlowCol * rural * 0.20 * agriMask * u.colonyMeta.x * nightW;
    }
  }

  // SimCity Phase 1: distinct Under-Construction hazard stripes & Draft Blueprint grid overlays
  if (constructingMask > 0.14 && isNoSurface < 0.5 && isMolten < 0.5) {
    let stripeCoord = (dCity.x + dCity.z) * u.anchorDir.w * 0.045;
    let stripe = step(0.5, fract(stripeCoord));
    let hazardCol = mix(vec3<f32>(0.18, 0.20, 0.24), vec3<f32>(0.96, 0.66, 0.14), stripe);
    let cm = smoothstep(0.14, 0.52, constructingMask);
    landCol = mix(landCol, hazardCol, cm * 0.62);
    cityGroundMask = max(cityGroundMask, cm * 0.65);
  }
  if (blueprintMask > 0.14 && isNoSurface < 0.5 && isMolten < 0.5) {
    let gx = abs(fract(dCity.x * u.anchorDir.w * 0.025) - 0.5);
    let gz = abs(fract(dCity.z * u.anchorDir.w * 0.025) - 0.5);
    let gridLine = 1.0 - smoothstep(0.0, 0.10, min(gx, gz));
    let bpCol = mix(vec3<f32>(0.08, 0.44, 0.68), vec3<f32>(0.34, 0.90, 1.0), gridLine);
    let bm = smoothstep(0.14, 0.48, blueprintMask);
    landCol = mix(landCol, bpCol, bm * (0.36 + 0.34 * gridLine));
    cityNightGlow = max(cityNightGlow, vec3<f32>(0.24, 0.85, 1.0) * bm * (0.25 + 0.45 * gridLine));
  }

  // Submerged seabed material OR elevated polar ice-shelf cliff wall / snow plateau
  var biomeCol = landCol;
  var shelfIceMask: f32 = 0.0;
  if (submergedMask > 0.005) {
    let bedSand = sandTint * 0.78;
    let bedRock = mix(u.landHigh.rgb * 0.42, u.landLow.rgb * 0.36, 0.45);
    var seabedCol = mix(bedSand, bedRock, smootherstep(0.0, 0.22, depthNorm));
    if (isMolten > 0.5) {
      seabedCol = mix(u.landLow.rgb * 0.24, u.oceanDeep.rgb * 0.45, smootherstep(0.0, 0.35, depthNorm));
    } else if (depthNorm < 0.08 && seaIceMask < 0.5) {
      let cFade = (1.0 - smootherstep(0.0, 0.08, depthNorm)) * (1.0 - smoothstep(180.0, 1600.0, dist));
      let ct = u.cameraMeta.w * 0.9;
      let c1 = noise3DPlanetCell(splitPlanetCell(aCell, aFrac, lp + vec3<f32>(ct * 2.0, 0.0, -ct * 1.44), 3u), seed + 17011u);
      let c2 = noise3DPlanetCell(splitPlanetCell(aCell, aFrac, lp + vec3<f32>(-ct * 0.8, ct * 0.6, ct * 0.88), 2u), seed + 17327u);
      let caustic = smoothstep(0.56, 0.85, (c1 * 0.55 + c2 * 0.45)) * cFade * 0.48;
      seabedCol = seabedCol + vec3<f32>(caustic * 0.9, caustic * 1.0, caustic * 1.05);
    }
    let shelfTempOk = (1.0 - smootherstep(freezingK + 1.5, freezingK + 4.5, tempK)) * hasFreeze * (1.0 - isMolten);
    let aboveSeaIce = smootherstep(-0.25, 0.35, in.groundHeightM);
    let deepShelfSkirt = smootherstep(-16.0, -0.5, in.groundHeightM) * smootherstep(0.008, 0.03, depthNorm);
    let shelfVis = max(aboveSeaIce, deepShelfSkirt) * shelfTempOk;
    if (shelfVis > 0.01) {
      let iceStrata = sin(in.groundHeightM * 0.28 + n16 * 4.5 + n4 * 1.6) * 0.5 + 0.5;
      let iceCliffCol = mix(vec3<f32>(0.24, 0.58, 0.82), u.ice.rgb * vec3<f32>(0.78, 0.95, 1.08), iceStrata);
      let iceTopCol = mix(u.ice.rgb, vec3<f32>(0.95, 0.98, 1.0), 0.45) * clamp(1.0 + n16 * 0.12 * fade16, 0.88, 1.12);
      let shelfCol = mix(iceTopCol, iceCliffCol, cliffMask);
      seabedCol = mix(seabedCol, shelfCol, shelfVis);
      shelfIceMask = shelfVis * submergedMask;
    }
    biomeCol = mix(landCol, seabedCol, submergedMask);
  }
  if (isNoSurface > 0.5) {
    let bandT = smoothstep(0.28, 0.72, sin(in.dir3D.y * 18.0 + elev * 6.0) * 0.5 + 0.5);
    biomeCol = mix(u.oceanDeep.rgb, u.landLow.rgb, bandT);
    if (isCloudCityMode && cityGroundMask > 0.01) {
      biomeCol = mix(biomeCol, cityUrbCol, cityGroundMask);
    }
  }

  let L = normalize(u.sunDir.xyz);
  let V = normalize(-in.relPos);
  let H = normalize(L + V);
  let displayLayer = u32(u.extra.y + 0.5);

  var matRough: f32 = 0.78;
  var matSpec: f32 = 0.10;
  var matSpark: f32 = 0.0;

  // Evaluate distinct procedural surface textures only in Satellite mode (`displayLayer == 0`)
  if (isNoSurface < 0.5 && displayLayer == 0u) {
    let dryScale = (1.0 - submergedMask) * (1.0 - cityGroundMask);
    let matOut = evalGroundMaterials(
      wGrass * dryScale,
      wForest * dryScale,
      wSand * dryScale,
      wRock * dryScale,
      wSnow * dryScale,
      clamp(wIce * dryScale + shelfIceMask, 0.0, 1.0),
      wTundra * dryScale,
      wetShoreMask,
      max(0.0, submergedMask - shelfIceMask),
      aCell,
      aFrac,
      lp,
      u.east.xyz,
      u.north.xyz,
      in.groundHeightM,
      depthNorm,
      dist,
      seed,
      H
    );
    biomeCol = clamp(biomeCol * mix(vec3<f32>(1.0), matOut.albedoMul, 1.0 - cityGroundMask) + matOut.albedoAdd * (1.0 - cityGroundMask), vec3<f32>(0.0), vec3<f32>(1.5));
    biomeCol = mix(biomeCol, cityUrbCol, cityGroundMask * 0.65);
    N = normalize(N + vec3<f32>(matOut.normalGrad.x, 0.0, matOut.normalGrad.y) * (1.0 - cityGroundMask));
    matRough = mix(matOut.roughness, select(0.76, 0.84, cityBiomeId == CITY_BIOME_DOWNTOWN), cityGroundMask);
    matSpec = mix(matOut.specGain, select(0.14, 0.10, cityBiomeId == CITY_BIOME_DOWNTOWN), cityGroundMask);
    if (cityBiomeId == CITY_BIOME_SOLAR_ARRAY) {
      matRough = mix(matRough, 0.12, cityGroundMask);
      matSpec = mix(matSpec, 0.95, cityGroundMask);
      let pvGlint = pow(max(0.0, dot(N, H)), 64.0) * solarGlintCell * 0.55 * cityGroundMask;
      matSpark = max(matSpark, pvGlint);
    }
    if (bestDomeRing > 0.12) {
      matRough = mix(matRough, 0.22, bestDomeRing);
      matSpec = mix(matSpec, 0.55, bestDomeRing);
    }
    matSpark = matOut.sparkle * (1.0 - cityGroundMask);
  }

  // Multi-layer procedural road material authored in TRUE physical meters (`roadDistM`, `roadHalfM`):
  // dark slate asphalt aggregate, subtle tire tracks, raised concrete curb + embankment lip,
  // graded gravel verge, narrow muted realistic lane markings, PBR roughness, & strict nightW glow.
  if (roadMask > 0.02 && isNoSurface < 0.5) {
    let techL = clamp(u.colonyStyle.y, 0.0, 1.0);
    let markFade = 1.0 - smoothstep(120.0, 420.0, dist);
    let gritFade = 1.0 - smoothstep(45.0, 300.0, dist);

    // 100% anchor-shift-invariant planet-anchored asphalt aggregate (1 m & 2 m cells)
    let pCell0 = splitPlanetCell(aCell, aFrac, lp, 0u);
    let pCell1 = splitPlanetCell(aCell, aFrac, lp, 1u);
    let nAsph0 = noise3DPlanetCell(pCell0, seed + 31337u) - 0.5;
    let nAsph1 = noise3DPlanetCell(pCell1, seed + 32411u) - 0.5;
    let nTarPatch = noise3DPlanetCell(splitPlanetCell(aCell, aFrac, lp, 2u), seed + 33503u);
    let aggGrain = (nAsph0 * 0.60 + nAsph1 * 0.40) * gritFade;
    let tarMask = smoothstep(0.68, 0.80, nTarPatch) * 0.24;
    let wearFade = 1.0 - smoothstep(0.55, 0.90, abs(aggGrain) * 2.2);

    // True-meter cross-section: carriageway | slim/standard curb | graded verge (no curb on Dirt Road)
    let curbW = select(0.75, 0.36, roadTypeOut == ROAD_TYPE_STREET);
    let vergeW = select(0.60, 0.30, roadTypeOut == ROAD_TYPE_STREET);
    let carriageHalfM = max(1.6, roadHalfM - (curbW + vergeW));
    let curbOuterM = carriageHalfM + curbW;
    let isSurfaceRoad = roadTypeOut <= ROAD_TYPE_STREET;
    let inCurb = isSurfaceRoad && (roadDistM >= carriageHalfM) && (roadDistM < curbOuterM);
    let inVerge = isSurfaceRoad && (roadDistM >= curbOuterM);

    // Base tarmac / deck albedo & PBR values
    var roadAlb = mix(vec3<f32>(0.085, 0.090, 0.100), vec3<f32>(0.115, 0.125, 0.142), techL);
    roadAlb = roadAlb * (1.0 + aggGrain * 0.44 - tarMask);
    var rRough = mix(0.86, 0.42, techL);
    var rSpec = mix(0.12, 0.34, techL);
    var rGlowCol = mix(vec3<f32>(1.0, 0.78, 0.42), u.colonyColor.rgb, 0.30);
    var paintMask: f32 = 0.0;
    var paintCol = vec3<f32>(0.84, 0.83, 0.79);

    // Darker polished tire-wear tracks + subtle gutter AO right against the curb
    if (isSurfaceRoad) {
      let rut1 = 1.0 - smoothstep(0.22, 0.62, abs(roadDistM - carriageHalfM * 0.35));
      let rut2 = 1.0 - smoothstep(0.22, 0.62, abs(roadDistM - carriageHalfM * 0.68));
      let rutMask = max(rut1, rut2);
      roadAlb = roadAlb * (1.0 - rutMask * 0.22);
      rRough = mix(rRough, 0.62, rutMask);
      rSpec = mix(rSpec, 0.24, rutMask);
      // Gutter AO darkening within 0.35 m inside the curb
      let gutterAO = 1.0 - smoothstep(0.0, 0.35, carriageHalfM - roadDistM);
      if (roadDistM < carriageHalfM) {
        roadAlb = roadAlb * mix(1.0, 0.72, gutterAO);
      }
    }

    let joint4 = step(0.46, abs(fract(roadAlongM * 0.25) - 0.5)) * gritFade;
    let joint10 = (1.0 - step(0.05, fract(roadAlongM / 10.0))) * markFade;
    let warmAmber = vec3<f32>(0.84, 0.66, 0.22);
    let mutedWhite = vec3<f32>(0.84, 0.83, 0.79);

    if (roadTypeOut == ROAD_TYPE_HIGHWAY) {
      // Narrow double amber centerline (0.14 m wide each, centered at 0.20 m)
      let centerDbl = smoothstep(0.11, 0.14, roadDistM) * (1.0 - smoothstep(0.26, 0.29, roadDistM));
      // Dashed 0.15 m white lane dividers (3 m dash / 9 m gap) at carriageHalfM * 0.50
      let laneDash = (1.0 - smoothstep(0.055, 0.085, abs(roadDistM - carriageHalfM * 0.50)))
        * (1.0 - step(0.25, fract(roadAlongM / 12.0)));
      // Solid 0.16 m white edge lines at carriageHalfM - 0.35
      let edgeLine = 1.0 - smoothstep(0.06, 0.09, abs(roadDistM - (carriageHalfM - 0.35)));
      if (centerDbl > 0.01) {
        paintMask = centerDbl;
        paintCol = warmAmber;
      } else {
        paintMask = max(laneDash, edgeLine);
        paintCol = mutedWhite;
      }
      paintMask = paintMask * markFade * (0.76 + 0.24 * wearFade);
    } else if (roadTypeOut == ROAD_TYPE_ARTERIAL) {
      // Single 0.15 m dashed amber centerline (3 m dash / 7 m gap) + solid 0.14 m white shoulder lines
      let cDash = (1.0 - smoothstep(0.055, 0.085, roadDistM)) * (1.0 - step(0.30, fract(roadAlongM / 10.0)));
      let edgeLine = 1.0 - smoothstep(0.05, 0.08, abs(roadDistM - (carriageHalfM - 0.32)));
      if (cDash > edgeLine) {
        paintMask = cDash * markFade * (0.76 + 0.24 * wearFade);
        paintCol = warmAmber;
      } else {
        paintMask = edgeLine * markFade * (0.76 + 0.24 * wearFade);
        paintCol = mutedWhite;
      }
    } else if (roadTypeOut == ROAD_TYPE_STREET) {
      // Subtle 5 m transverse slab joints + faint 0.12 m dashed pale centerline (2.5 m dash / 6.5 m gap)
      roadAlb = mix(vec3<f32>(0.105, 0.112, 0.122), vec3<f32>(0.145, 0.155, 0.172), techL) * (1.0 + aggGrain * 0.38);
      let slabJoint = step(0.47, abs(fract(roadAlongM / 5.0) - 0.5)) * 0.14 * gritFade;
      roadAlb = roadAlb * (1.0 - slabJoint);
      let cTick = (1.0 - smoothstep(0.045, 0.07, roadDistM)) * (1.0 - step(2.5 / 9.0, fract(roadAlongM / 9.0)));
      paintMask = cTick * markFade * 0.58;
      paintCol = vec3<f32>(0.78, 0.78, 0.74);
    } else if (roadTypeOut == ROAD_TYPE_DIRT) {
      // Unpaved compacted dirt/regolith track: twin darker wheel ruts, dusty center crown, zero paint/glow
      let baseDirt = mix(biomeCol * 0.74, vec3<f32>(0.43, 0.31, 0.21), 0.52);
      roadAlb = baseDirt * (1.0 + aggGrain * 0.52 - tarMask * 0.5);
      let rutL = 1.0 - smoothstep(roadHalfM * 0.14, roadHalfM * 0.30, abs(roadDistM - roadHalfM * 0.36));
      roadAlb = roadAlb * (1.0 - rutL * 0.26);
      let crownDust = 1.0 - smoothstep(0.0, roadHalfM * 0.22, roadDistM);
      roadAlb = mix(roadAlb, biomeCol * 0.92, crownDust * 0.22);
      rRough = 0.96;
      rSpec = 0.04;
      rGlowCol = vec3<f32>(0.0);
      paintMask = 0.0;
    } else if (roadTypeOut == ROAD_TYPE_CAUSEWAY) {
      roadAlb = vec3<f32>(0.22, 0.26, 0.30) * (1.0 + aggGrain * 0.22 - joint10 * 0.32);
      rRough = 0.34;
      rSpec = 0.44;
      rGlowCol = vec3<f32>(0.24, 0.88, 0.94);
      let rail = 1.0 - smoothstep(0.18, 0.28, abs(roadDistM - (roadHalfM - 0.55)));
      roadAlb = mix(roadAlb, vec3<f32>(0.50, 0.54, 0.58), rail * 0.84);
      paintMask = (1.0 - smoothstep(0.09, 0.13, roadDistM)) * markFade * 0.78;
      paintCol = mutedWhite;
    } else if (roadTypeOut == ROAD_TYPE_DOMED_CORRIDOR) {
      let ribShadow = (1.0 - step(0.08, fract(roadAlongM / 12.0))) * markFade;
      roadAlb = vec3<f32>(0.28, 0.34, 0.40) * (1.0 - ribShadow * 0.28 + aggGrain * 0.14);
      rRough = 0.32;
      rSpec = 0.48;
      rGlowCol = vec3<f32>(0.55, 0.90, 1.0);
      let rail = 1.0 - smoothstep(0.18, 0.28, abs(roadDistM - (roadHalfM - 0.55)));
      roadAlb = mix(roadAlb, vec3<f32>(0.52, 0.58, 0.64), rail * 0.80);
      paintMask = (1.0 - smoothstep(0.09, 0.13, roadDistM)) * markFade * 0.76;
      paintCol = vec3<f32>(0.76, 0.86, 0.92);
    } else if (roadTypeOut == ROAD_TYPE_UNDERWATER_TUBE) {
      let ringJ = (1.0 - step(0.08, fract(roadAlongM / 10.0))) * markFade;
      roadAlb = mix(vec3<f32>(0.14, 0.42, 0.54), vec3<f32>(0.38, 0.46, 0.52), ringJ * 0.82);
      rRough = 0.24;
      rSpec = 0.56;
      rGlowCol = vec3<f32>(0.24, 0.88, 0.94);
      let rail = 1.0 - smoothstep(0.18, 0.28, abs(roadDistM - (roadHalfM - 0.55)));
      roadAlb = mix(roadAlb, vec3<f32>(0.42, 0.50, 0.56), rail * 0.78);
      paintMask = (1.0 - smoothstep(0.09, 0.13, roadDistM)) * markFade * 0.62;
      paintCol = vec3<f32>(0.68, 0.86, 0.92);
    } else if (roadTypeOut == ROAD_TYPE_TUNNEL) {
      let dash = 1.0 - step(0.48, fract(roadAlongM / 22.0));
      let rail = 1.0 - smoothstep(0.18, 0.34, abs(roadDistM - (roadHalfM - 0.9)));
      let centerTick = (1.0 - smoothstep(0.12, 0.24, roadDistM)) * dash;
      roadAlb = mix(vec3<f32>(0.08, 0.24, 0.30), vec3<f32>(0.28, 0.84, 0.96), max(rail * 0.72, centerTick));
      rRough = 0.28;
      rSpec = 0.45;
      rGlowCol = vec3<f32>(0.28, 0.84, 0.96);
      paintMask = max(rail * 0.55, centerTick);
      paintCol = vec3<f32>(0.28, 0.84, 0.96);
    } else if (roadTypeOut == ROAD_TYPE_POWER_LINE) {
      let pylonPad = 1.0 - step(0.14, fract(roadAlongM / 40.0));
      let centerLine = 1.0 - smoothstep(0.08, 0.22, roadDistM);
      roadAlb = mix(vec3<f32>(0.24, 0.20, 0.10), vec3<f32>(0.96, 0.76, 0.20), max(centerLine * 0.72, pylonPad * 0.85));
      rRough = 0.38;
      rSpec = 0.42;
      rGlowCol = vec3<f32>(0.96, 0.76, 0.20);
      paintMask = max(centerLine * 0.55, pylonPad * 0.70);
      paintCol = vec3<f32>(0.98, 0.82, 0.28);
    } else if (roadTypeOut == ROAD_TYPE_OXYGEN_PIPE) {
      let flange = 1.0 - step(0.16, fract(roadAlongM / 14.0));
      let pipeEdge = 1.0 - smoothstep(0.18, 0.34, abs(roadDistM - (roadHalfM - 0.65)));
      roadAlb = mix(vec3<f32>(0.10, 0.42, 0.50), vec3<f32>(0.22, 0.86, 0.96), max(flange * 0.78, pipeEdge * 0.65));
      rRough = 0.26;
      rSpec = 0.62;
      rGlowCol = vec3<f32>(0.22, 0.86, 0.96);
      paintMask = max(flange * 0.50, pipeEdge * 0.35);
      paintCol = vec3<f32>(0.55, 0.94, 1.0);
    } else if (roadTypeOut == ROAD_TYPE_POWER_UNDERGROUND) {
      let ugDash = 1.0 - step(0.42, fract(roadAlongM / 18.0));
      roadAlb = vec3<f32>(0.96, 0.76, 0.20) * (0.45 + 0.55 * ugDash);
      rRough = 0.42;
      rSpec = 0.28;
      rGlowCol = vec3<f32>(0.96, 0.76, 0.20);
      paintMask = ugDash * 0.72;
      paintCol = vec3<f32>(0.98, 0.82, 0.28);
    } else if (roadTypeOut == ROAD_TYPE_OXYGEN_UNDERGROUND) {
      let ugDash = 1.0 - step(0.42, fract(roadAlongM / 18.0));
      roadAlb = vec3<f32>(0.22, 0.86, 0.96) * (0.45 + 0.55 * ugDash);
      rRough = 0.36;
      rSpec = 0.36;
      rGlowCol = vec3<f32>(0.22, 0.86, 0.96);
      paintMask = ugDash * 0.72;
      paintCol = vec3<f32>(0.55, 0.94, 1.0);
    } else if (roadTypeOut == ROAD_TYPE_CANAL) {
      let quayWallStart = max(3.0, roadHalfM - 2.4);
      if (roadDistM < quayWallStart) {
        // Deep reflective ocean-tinted canal water with animated planet-anchored wave ripples
        let ct = u.cameraMeta.w * 0.85;
        let w1 = noise3DPlanetCell(splitPlanetCell(aCell, aFrac, lp + vec3<f32>(ct * 2.2, 0.0, -ct * 1.4), 1u), seed + 44017u) - 0.5;
        let w2 = noise3DPlanetCell(splitPlanetCell(aCell, aFrac, lp + vec3<f32>(-ct * 1.1, ct * 0.5, ct * 1.8), 0u), seed + 44909u) - 0.5;
        let wEdge = 1.0 - smoothstep(0.0, 2.2, quayWallStart - roadDistM);
        roadAlb = mix(u.oceanShallow.rgb, u.oceanDeep.rgb, 0.45 + 0.15 * w1) * mix(1.0, 0.58, wEdge);
        rRough = 0.08;
        rSpec = 0.86;
        rGlowCol = vec3<f32>(0.0);
        N = normalize(N + vec3<f32>(w1 * 0.18, 0.0, w2 * 0.18));
      } else {
        // Weathered concrete seawall / dock quay embankment with 4 m joints & water-side drop shadow
        let dropShad = 1.0 - smoothstep(0.0, 0.45, roadDistM - quayWallStart);
        roadAlb = vec3<f32>(0.36, 0.37, 0.38) * (1.0 + aggGrain * 0.24 - joint4 * 0.28) * mix(1.0, 0.58, dropShad);
        rRough = 0.86;
        rSpec = 0.14;
        rGlowCol = vec3<f32>(0.95, 0.78, 0.46);
      }
      paintMask = 0.0;
    }

    // Apply crisp muted markings strictly on the carriageway
    if (roadDistM < carriageHalfM) {
      roadAlb = mix(roadAlb, paintCol, paintMask * 0.84);
    }

    // Raised concrete curb (0.75 m) with 4 m joints + outer drop-off bevel shadow, then graded verge (0.60 m)
    if (isSurfaceRoad) {
      if (inCurb) {
        let curbCol = vec3<f32>(0.38, 0.39, 0.40) * (1.0 + aggGrain * 0.24 - joint4 * 0.26);
        let outerBevel = 1.0 - smoothstep(0.0, 0.18, curbOuterM - roadDistM);
        roadAlb = mix(curbCol, curbCol * 0.66, outerBevel * 0.78);
        rRough = 0.88;
        rSpec = 0.11;
      } else if (inVerge) {
        let gravelCol = mix(biomeCol * 0.76, vec3<f32>(0.34, 0.32, 0.28) * (1.0 + aggGrain * 0.46), 0.70);
        let embShadow = 1.0 - smoothstep(0.0, 0.20, roadDistM - curbOuterM);
        roadAlb = mix(gravelCol * mix(1.0, 0.68, embShadow), biomeCol, smoothstep(curbOuterM + 0.15, roadHalfM, roadDistM));
        rRough = 0.92;
        rSpec = 0.08;
      }
    }

    // Fine asphalt grit normal perturbation + crisp inner/outer curb lip tilt
    let innerLip = (1.0 - smoothstep(0.0, 0.16, abs(roadDistM - carriageHalfM))) * select(0.0, 1.0, isSurfaceRoad);
    let outerLip = (1.0 - smoothstep(0.0, 0.16, abs(roadDistM - curbOuterM))) * select(0.0, 1.0, isSurfaceRoad);
    N = normalize(N + vec3<f32>(aggGrain * 0.16 + innerLip * 0.22 - outerLip * 0.18, 0.0, nAsph1 * gritFade * 0.12));

    let tunnelDash = select(1.0, 0.22 + 0.44 * (1.0 - step(0.48, fract(roadAlongM / 22.0))), roadTypeOut == ROAD_TYPE_TUNNEL);
    let isUgUtil = roadTypeOut == ROAD_TYPE_POWER_UNDERGROUND || roadTypeOut == ROAD_TYPE_OXYGEN_UNDERGROUND;
    let ugUtilDash = 0.14 + 0.34 * (1.0 - step(0.42, fract(roadAlongM / 18.0)));
    let dirtSoft = 1.0 - smoothstep(roadHalfM * 0.60, roadHalfM, roadDistM);
    let rBlend = select(
      select(
        select(
          select(
            select(
              select(roadMask * 0.97, roadMask * 0.90 * dirtSoft, roadTypeOut == ROAD_TYPE_DIRT),
              roadMask * 0.56,
              roadTypeOut == ROAD_TYPE_UNDERWATER_TUBE
            ),
            roadMask * 0.62,
            roadTypeOut == ROAD_TYPE_POWER_LINE
          ),
          roadMask * 0.88,
          roadTypeOut == ROAD_TYPE_OXYGEN_PIPE
        ),
        roadMask * ugUtilDash,
        isUgUtil
      ),
      roadMask * tunnelDash,
      roadTypeOut == ROAD_TYPE_TUNNEL
    );
    biomeCol = mix(biomeCol, roadAlb, rBlend);
    matRough = mix(matRough, rRough, rBlend);
    matSpec = mix(matSpec, rSpec, rBlend);
    // Strict nightW gating: crisp dark asphalt in daylight, subtle guides only at dusk/night!
    if (nightW > 0.01) {
      cityNightGlow = max(cityNightGlow, rGlowCol * (roadMask * 0.18 + paintMask * 0.48) * u.colonyMeta.x * nightW);
    }
    cityGroundMask = max(cityGroundMask, rBlend);
  }

  // Luminous Voronoi tile surveyor boundaries rendered cleanly above terrain & roads
  if (borderMask > 0.02 && isNoSurface < 0.5) {
    let dashLen = select(180.0, 120.0, borderActive > 0.5);
    let dashPat = 0.55 + 0.45 * (1.0 - step(0.62, fract(borderAlongM / dashLen)));
    let bCol = select(vec3<f32>(0.55, 0.78, 0.90), vec3<f32>(0.35, 0.92, 1.0), borderActive > 0.5);
    let bAlpha = borderMask * select(0.42, 0.85, borderActive > 0.5) * dashPat;
    biomeCol = mix(biomeCol, bCol, bAlpha);
    cityNightGlow = max(cityNightGlow, bCol * bAlpha * 0.95);
  }

  // Symmetric central-difference fragment micro-normals on solid land & submerged seabed
  let microNormGain = select(0.0, mix(0.65, 1.25, f32(terrainTier) / 3.0), terrainTier > 0u);
  if (isNoSurface < 0.5 && microNormGain > 0.01 && fade16 > 0.005 && cityGroundMask < 0.85) {
    let landW = mix(0.65, 0.45, submergedMask) * microNormGain;
    let eDir = u.east.xyz;
    let nDir = u.north.xyz;
    var gX: f32 = 0.0;
    var gZ: f32 = 0.0;

    if (fade16 > 0.005) {
      let gxP = noise3DPlanetCell(splitPlanetCell(aCell, aFrac, lp + eDir * 2.0, 4u), seed + 5101u);
      let gxN = noise3DPlanetCell(splitPlanetCell(aCell, aFrac, lp - eDir * 2.0, 4u), seed + 5101u);
      let gzP = noise3DPlanetCell(splitPlanetCell(aCell, aFrac, lp + nDir * 2.0, 4u), seed + 5101u);
      let gzN = noise3DPlanetCell(splitPlanetCell(aCell, aFrac, lp - nDir * 2.0, 4u), seed + 5101u);
      gX = gX - (gxP - gxN) * 0.42 * fade16;
      gZ = gZ + (gzP - gzN) * 0.42 * fade16;
    }
    if (fade4 > 0.005) {
      let gxP = noise3DPlanetCell(splitPlanetCell(aCell, aFrac, lp + eDir * 0.75, 2u), seed + 6101u);
      let gxN = noise3DPlanetCell(splitPlanetCell(aCell, aFrac, lp - eDir * 0.75, 2u), seed + 6101u);
      let gzP = noise3DPlanetCell(splitPlanetCell(aCell, aFrac, lp + nDir * 0.75, 2u), seed + 6101u);
      let gzN = noise3DPlanetCell(splitPlanetCell(aCell, aFrac, lp - nDir * 0.75, 2u), seed + 6101u);
      gX = gX - (gxP - gxN) * 0.45 * fade4;
      gZ = gZ + (gzP - gzN) * 0.45 * fade4;
    }
    if (fade1 > 0.005) {
      let gxP = noise3DPlanetCell(splitPlanetCell(aCell, aFrac, lp + eDir * 0.25, 0u), seed + 7103u);
      let gxN = noise3DPlanetCell(splitPlanetCell(aCell, aFrac, lp - eDir * 0.25, 0u), seed + 7103u);
      let gzP = noise3DPlanetCell(splitPlanetCell(aCell, aFrac, lp + nDir * 0.25, 0u), seed + 7103u);
      let gzN = noise3DPlanetCell(splitPlanetCell(aCell, aFrac, lp - nDir * 0.25, 0u), seed + 7103u);
      gX = gX - (gxP - gxN) * 0.34 * fade1;
      gZ = gZ + (gzP - gzN) * 0.34 * fade1;

      // Analytical 8 m non-periodic planet-cell micro-crater dimples (1.4–3.2 m radius) on airless/thin worlds
      if (airlessK > 0.05 && submergedMask < 0.2 && isMolten < 0.5) {
        let c8 = splitPlanetCell(aCell, aFrac, lp, 3u);
        let microSpawn = mix(0.0, 0.46, airlessK);
        var microAlb: f32 = 0.0;
        for (var dz: i32 = -1; dz <= 1; dz = dz + 1) {
          for (var dy: i32 = -1; dy <= 1; dy = dy + 1) {
            for (var dx: i32 = -1; dx <= 1; dx = dx + 1) {
              let ix = c8.cell.x + dx;
              let iy = c8.cell.y + dy;
              let iz = c8.cell.z + dz;
              if (hash3f(ix, iy, iz, seed + 14009u) > microSpawn) {
                continue;
              }
              let jit = hash3vec(ix, iy, iz, seed + 14207u) * 0.60 + vec3<f32>(0.20);
              let diff = c8.frac - (vec3<f32>(f32(dx), f32(dy), f32(dz)) + jit);
              let sizeH = hash3f(ix, iy, iz, seed + 14519u);
              let r8 = 0.175 + 0.225 * sizeH;
              let dist8 = length(diff);
              let uc = dist8 / r8;
              if (uc < 1.35) {
                let tB = clamp(uc / 0.82, 0.0, 1.0);
                let dBowl = (30.0 * tB * tB * (1.0 - tB) * (1.0 - tB)) / 0.82;
                let tR1 = clamp((uc - 0.54) / 0.32, 0.0, 1.0);
                let sR1 = tR1 * tR1 * tR1 * (tR1 * (tR1 * 6.0 - 15.0) + 10.0);
                let dR1 = (30.0 * tR1 * tR1 * (1.0 - tR1) * (1.0 - tR1)) / 0.32;
                let tR2 = clamp((uc - 0.86) / 0.49, 0.0, 1.0);
                let sR2 = 1.0 - tR2 * tR2 * tR2 * (tR2 * (tR2 * 6.0 - 15.0) + 10.0);
                let dR2 = -(30.0 * tR2 * tR2 * (1.0 - tR2) * (1.0 - tR2)) / 0.49;
                let dHdu = (dBowl + 0.34 * (dR1 * sR2 + sR1 * dR2)) / r8;
                let radDir = diff / max(dist8, 1e-4);
                let gain8 = 0.14 * fade1 * airlessK * (0.6 + 0.7 * sizeH);
                gX = gX - dot(radDir, eDir) * dHdu * gain8;
                gZ = gZ + dot(radDir, nDir) * dHdu * gain8;
                let rim8 = sR1 * sR2;
                let bowl8 = 1.0 - tB * tB * tB * (tB * (tB * 6.0 - 15.0) + 10.0);
                microAlb = microAlb + (rim8 * 0.22 - bowl8 * 0.14) * fade1 * airlessK;
              }
            }
          }
        }
        biomeCol = biomeCol * clamp(1.0 + microAlb, 0.72, 1.28);
      }
    }
    N = normalize(N + vec3<f32>(gX, 0.0, gZ) * landW);
  }

  // Diagnostic surface layer views matching planetAtlasSurface.wgsl (1=Biomes, 2=Topo, 3=Temp, 4=Moisture)
  if (displayLayer == 1u && (cityBiomeId != CITY_BIOME_NONE || roadMask > 0.04)) {
    if (roadMask > 0.04) {
      var rBio = vec3<f32>(0.92, 0.80, 0.44);
      if (roadTypeOut == ROAD_TYPE_CANAL) { rBio = vec3<f32>(0.12, 0.48, 0.78); }
      else if (roadTypeOut == ROAD_TYPE_CAUSEWAY) { rBio = vec3<f32>(0.28, 0.86, 0.90); }
      else if (roadTypeOut == ROAD_TYPE_DOMED_CORRIDOR) { rBio = vec3<f32>(0.68, 0.90, 1.0); }
      else if (roadTypeOut == ROAD_TYPE_UNDERWATER_TUBE) { rBio = vec3<f32>(0.18, 0.68, 0.84); }
      else if (roadTypeOut == ROAD_TYPE_STREET) { rBio = vec3<f32>(0.64, 0.68, 0.74); }
      else if (roadTypeOut == ROAD_TYPE_DIRT) { rBio = vec3<f32>(0.64, 0.48, 0.30); }
      biomeCol = mix(biomeCol, rBio, roadMask * 0.90);
    } else if (cityBiomeId == CITY_BIOME_SOLAR_ARRAY) {
      biomeCol = mix(biomeCol, vec3<f32>(0.12, 0.23, 0.38), agriMask * 0.90);
    } else if (cityBiomeId == CITY_BIOME_MINE) {
      biomeCol = mix(biomeCol, vec3<f32>(0.61, 0.40, 0.27), agriMask * 0.88);
    } else if (cityBiomeId == CITY_BIOME_AGRICULTURE) {
      biomeCol = mix(biomeCol, vec3<f32>(0.72, 0.66, 0.29), agriMask * 0.88);
    } else {
      let dtSw = select(select(vec3<f32>(0.88, 0.62, 0.24), vec3<f32>(0.48, 0.78, 0.91), bestFloat > 0.5), vec3<f32>(0.85, 0.71, 0.41), isCloudCityMode);
      let subSw = select(select(vec3<f32>(0.49, 0.55, 0.64), vec3<f32>(0.36, 0.56, 0.68), bestFloat > 0.5), vec3<f32>(0.62, 0.56, 0.42), isCloudCityMode);
      let subT = smoothstep(0.14, 0.82, bestSuburb);
      let coreT = smoothstep(0.32, 0.78, bestCore);
      biomeCol = mix(biomeCol, subSw, subT * 0.85);
      if (cityBiomeId == CITY_BIOME_DOWNTOWN) {
        biomeCol = mix(biomeCol, mix(dtSw, u.colonyColor.rgb, 0.28), max(coreT, 0.88));
      }
      if (bestDome > 0.08) {
        biomeCol = mix(biomeCol, vec3<f32>(0.45, 0.92, 1.0), clamp(bestDomeRing * 0.85 + bestDome * 0.18, 0.0, 0.85));
      }
    }
  } else if (displayLayer == 2u) {
    let oceanMid = mix(vec3<f32>(0.14, 0.56, 0.80), vec3<f32>(0.05, 0.24, 0.52), smootherstep(0.0, 0.52, depthNorm));
    let oceanRamp = mix(oceanMid, vec3<f32>(0.02, 0.06, 0.20), smootherstep(0.38, 1.0, depthNorm));
    var landRamp = mix(vec3<f32>(0.18, 0.52, 0.30), vec3<f32>(0.44, 0.64, 0.32), smootherstep(0.0, 0.28, altNorm));
    landRamp = mix(landRamp, vec3<f32>(0.76, 0.66, 0.38), smootherstep(0.20, 0.54, altNorm));
    landRamp = mix(landRamp, vec3<f32>(0.62, 0.42, 0.28), smootherstep(0.46, 0.78, altNorm));
    landRamp = mix(landRamp, vec3<f32>(0.95, 0.97, 0.99), smootherstep(0.70, 1.0, altNorm));
    biomeCol = mix(landRamp, oceanRamp, (1.0 - smootherstep(seaLevel - 0.008, seaLevel + 0.008, elev)) * hasOceanNow);
  } else if (displayLayer == 3u) {
    let tNorm = clamp((tempK - 200.0) / 140.0, 0.0, 1.0);
    let cold = mix(vec3<f32>(0.08, 0.14, 0.56), vec3<f32>(0.18, 0.62, 0.92), smoothstep(0.0, 0.33, tNorm));
    let mid = mix(cold, vec3<f32>(0.96, 0.80, 0.24), smoothstep(0.33, 0.66, tNorm));
    biomeCol = mix(mid, vec3<f32>(0.92, 0.18, 0.12), smoothstep(0.66, 1.0, tNorm));
  } else if (displayLayer == 4u) {
    let mLow = mix(vec3<f32>(0.78, 0.58, 0.30), vec3<f32>(0.58, 0.52, 0.38), smoothstep(0.0, 0.35, moist));
    let mMid = mix(mLow, vec3<f32>(0.18, 0.66, 0.54), smoothstep(0.35, 0.70, moist));
    biomeCol = mix(mMid, vec3<f32>(0.08, 0.36, 0.78), smoothstep(0.70, 1.0, moist));
  }

  let ndl = max(0.0, dot(N, L));
  let dayFactor = smoothstep(-0.14, 0.28, L.y);
  let atmo = clamp(u.cameraMeta.y, 0.0, 1.0);
  let pressureBar = max(0.0, u.cameraMeta.z);
  let skyAmbient = mix(vec3<f32>(0.09, 0.10, 0.14), mix(u.skyHorizon.rgb, u.atmo.rgb, 0.35), dayFactor * atmo);
  let starTint = mix(vec3<f32>(1.0), u.starColor.rgb, 0.32);

  // Material-driven Blinn-Phong specular + velvety grass/snow grazing sheen + crystal sparkle
  let isSatLayer = select(0.0, 1.0, displayLayer == 0u);
  if (isCloudCityMode && cityGroundMask > 0.01) {
    matRough = mix(matRough, 0.76, cityGroundMask);
    matSpec = mix(matSpec, 0.16, cityGroundMask);
  }
  let specPow = mix(112.0, 12.0, matRough);
  let specTerm = pow(max(0.0, dot(N, H)), specPow) * matSpec * dayFactor * isSatLayer;
  let grazingSheen = pow(1.0 - max(0.0, dot(N, V)), 4.0) * (wGrass * 0.16 + wSnow * 0.14) * (1.0 - submergedMask) * dayFactor * isSatLayer;

  var lit = biomeCol * (skyAmbient * (0.28 + 0.32 * max(0.0, N.y)) + starTint * ndl * 1.24) + starTint * (specTerm + matSpark * dayFactor + grazingSheen) + cityNightGlow;

  // Subtle underwater sunlight caustics across shallow ocean floors
  let isUnderwater = hasOceanNow > 0.5 && u.cameraMeta.x < 0.0;
  if (isUnderwater && in.groundHeightM < -0.1 && in.groundHeightM > -65.0 && isMolten < 0.5) {
    let ct = u.cameraMeta.w * 0.9;
    let cw1 = noise3DPlanetCell(splitPlanetCell(aCell, aFrac, lp + vec3<f32>(ct * 2.0, 0.0, -ct * 1.44), 3u), seed + 17011u);
    let cw2 = noise3DPlanetCell(splitPlanetCell(aCell, aFrac, lp + vec3<f32>(-ct * 0.8, ct * 0.6, ct * 0.88), 2u), seed + 17327u);
    let uCaustic = smoothstep(0.54, 0.84, cw1 * 0.55 + cw2 * 0.45) * (1.0 - smoothstep(-2.0, -65.0, in.groundHeightM)) * dayFactor * 0.45;
    lit = lit + mix(vec3<f32>(0.85, 1.0, 1.05), u.oceanShallow.rgb * 1.8, 0.35) * uCaustic;
  }

  if (lavaGlow > 0.01) {
    let magmaCol = mix(
      vec3<f32>(1.45, 0.34, 0.04),
      vec3<f32>(1.95, 1.25, 0.36),
      smoothstep(0.55, 1.0, lavaGlow)
    );
    lit = max(lit, magmaCol * lavaGlow);
  }

  lit = lit / (vec3<f32>(0.88) + lit * 0.32);

  if (isUnderwater) {
    let subDepth = clamp(-u.cameraMeta.x / 180.0, 0.0, 1.0);
    let waterFogCol = mix(u.oceanShallow.rgb, u.oceanDeep.rgb, smoothstep(0.0, 0.72, subDepth)) * (0.20 + 0.80 * dayFactor);
    let fogSigma = mix(0.0085, 0.018, subDepth);
    let uFogT = 1.0 - exp(-dist * fogSigma);
    let depthDim = mix(1.0, 0.28, smoothstep(0.15, 0.95, subDepth));
    lit = mix(lit * max(0.16, depthDim), waterFogCol, clamp(uFogT, 0.0, 0.96));
  } else {
    // Local barometric path-integrated aerial perspective + distance fog (airless worlds stay razor-sharp)
    let scaleHM = 8400.0 / max(0.2, u.planet.gravity);
    let altFloorM = select(-8000.0, 0.0, u.flags.y > 0.5);
    let refAltM = max(altFloorM, min(u.east.w, 22000.0));
    let fragAltM = max(altFloorM, in.groundHeightM);
    let dH = (fragAltM - refAltM) / scaleHM;
    let baroRatio = select(1.0 - 0.5 * dH, (1.0 - exp(-dH)) / dH, abs(dH) > 0.02);
    let localFogP = clamp(pressureBar * clamp(baroRatio, 0.08, 4.5), 0.0, 200.0);
    let fogDensity = smoothstep(0.005, 0.12, localFogP) * clamp(atmo * 0.92 + clamp(log2(1.0 + localFogP) * 0.22, 0.0, 0.55), 0.0, 0.98);
    let fogSigma = (2.6 / max(u.extra.x, 1200.0)) * clamp(baroRatio, 0.18, 3.2);
    let expFogT = (1.0 - exp(-dist * fogSigma)) * fogDensity;
    let edgeFade = smoothstep(max(78000.0, u.extra.x * 1.05), max(128000.0, u.extra.x * 1.48), dist);
    let atmoFogColor = mix(vec3<f32>(0.02, 0.032, 0.064), u.skyHorizon.rgb, dayFactor) * (0.35 + 0.65 * dayFactor);
    let horizonFallback = mix(vec3<f32>(0.012, 0.018, 0.036), atmoFogColor, clamp(atmo, 0.0, 1.0));
    lit = mix(lit, atmoFogColor, clamp(expFogT, 0.0, 0.96));
    lit = mix(lit, horizonFallback, edgeFade);
  }

  return vec4<f32>(lit, 1.0);
}
