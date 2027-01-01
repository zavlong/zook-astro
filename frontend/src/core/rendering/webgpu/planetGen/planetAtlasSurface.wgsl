// Zook Astro — Stage 3 Unified Fragment Surface Shader (WGSL)
//
// Shared by:
//   - Telemetry Modal `Surface Live` 3D orbital globe (viewMode == 0)
//   - `Surface & Topography` 2D equirectangular map   (viewMode == 1)
//
// Samples the shared RGBA16F mipmapped `texture_2d_array` atlas with exact
// gutter-safe UVs (`(uv * 128 + 1) / 130`) and continuous `dpdx`/`dpdy` LOD.
// All layer, biome, cloud, and overlay switching is instant (<1 ms uniform write).

struct SurfaceViewUniforms {
  // 0..15
  resolution: vec2<f32>,
  rotYaw: f32,
  rotPitch: f32,
  // 16..31
  viewMode: u32,       // 0 = globe, 1 = equirectangular map
  displayLayer: u32,   // 0=Sat, 1=Biomes, 2=Topo, 3=Temp, 4=Moisture
  overlayFlags: u32,   // bit 0 = hex tiles, bit 1 = lat/lon grid
  cloudCoverage: f32,
  // 32..47
  layers0: vec4<u32>,  // faces 0..3
  // 48..63
  layers1: vec4<u32>,  // faces 4..5, pad
  // 64..79
  seaLevel: f32,
  freezingK: f32,
  hasBiosphere: f32,
  hasLiquid: f32,
  // 80..95
  isMolten: f32,
  isNoSurface: f32,
  atmoOpacity: f32,
  globeZoom: f32,
  // 96..111
  selectedLatLon: vec2<f32>, // radians (lat, lon)
  hasRings: f32,
  axialTiltRad: f32,
  // 112..127
  oceanDeep: vec4<f32>,
  // 128..143
  oceanShallow: vec4<f32>,
  // 144..159
  landLow: vec4<f32>,
  // 160..175
  landHigh: vec4<f32>,
  // 176..191
  flora: vec4<f32>,
  // 192..207
  ice: vec4<f32>,
  // 208..223
  cloud: vec4<f32>,
  // 224..239
  atmo: vec4<f32>,
  // 240..255
  starColor: vec4<f32>,
  // 256..271 (.rgb = colony city accent color, .w = colonyIntensity)
  colonyColorIntensity: vec4<f32>,
  // 272..287 (.x = floatingMode [0=land,1=ocean,2=cloud], .y = planetSeedLow, .z = planetSeedHigh, .w = cityCount)
  colonyParams: vec4<f32>,
  // 288..303 (.x = climateBaseLayer, .y = hasClimate [0/1], .z = 0, .w = 0)
  climateMeta: vec4<u32>,
};

@group(0) @binding(0) var<uniform> u: SurfaceViewUniforms;
@group(0) @binding(1) var atlasTex: texture_2d_array<f32>;
@group(0) @binding(2) var atlasSampler: sampler;
@group(0) @binding(3) var<storage, read> settlement: SettlementBuffer;
@group(0) @binding(4) var windCacheTex: texture_2d_array<f32>;
@group(0) @binding(5) var windSampler: sampler;

fn sampleWindCache(d_in: vec3<f32>, baseLayer: u32) -> vec4<f32> {
  let f = dirToCubeFaceUV(normalize(d_in));
  let uv = (f.xy * 64.0 + vec2<f32>(1.0)) / 66.0;
  return textureSampleLevel(windCacheTex, windSampler, uv, i32(baseLayer + u32(f.z)), 0.0);
}

// Draws crisp spherical directional chevrons for surface winds (white) & warm/cold ocean currents (coral/cyan).
fn applyClimateFlowOverlay(col_in: vec3<f32>, dir_in: vec3<f32>, hasOcean: f32, isMap: bool) -> vec3<f32> {
  if ((u.overlayFlags & 4u) == 0u || u.climateMeta.y == 0u || u.isNoSurface > 0.5) {
    return col_in;
  }
  let d = normalize(dir_in);
  let lat = asin(clamp(d.y, -1.0, 1.0));
  let lon = atan2(d.x, d.z);
  let rows: f32 = select(16.0, 15.0, isMap);
  let latNorm = (lat / 3.14159265) + 0.5;
  let rowIdx = floor(clamp(latNorm * rows, 0.0, rows - 1.0));
  let latCenter = ((rowIdx + 0.5) / rows - 0.5) * 3.14159265;
  let cosLat = max(0.18, cos(latCenter));
  let cols = select(max(6.0, floor(32.0 * cosLat + 0.5)), 30.0, isMap);
  let lonNorm = fract(lon / 6.2831853 + 0.5);
  let colIdx = floor(clamp(lonNorm * cols, 0.0, cols - 1.0));
  let lonCenter = ((colIdx + 0.5) / cols - 0.5) * 6.2831853;

  let localX = (lonNorm * cols - (colIdx + 0.5));
  let localY = (latNorm * rows - (rowIdx + 0.5));
  let localPos = vec2<f32>(localX, localY);

  let cellDir = normalize(vec3<f32>(
    cos(latCenter) * sin(lonCenter),
    sin(latCenter),
    cos(latCenter) * cos(lonCenter)
  ));
  let w = sampleWindCache(cellDir, u.climateMeta.x);
  let vel = vec2<f32>(w.x, w.y);
  let spd = length(vel);
  if (spd < 0.04) {
    return col_in;
  }

  let fwd = vel / spd;
  let right = vec2<f32>(fwd.y, -fwd.x);
  let along = dot(localPos, fwd);
  let across = dot(localPos, right);

  let arrowLen = clamp(0.18 + spd * 0.14, 0.18, 0.32);
  let halfHead = arrowLen * 0.56;
  let shaftMask = (1.0 - smoothstep(0.020, 0.048, abs(across)))
    * smoothstep(-arrowLen - 0.03, -arrowLen + 0.02, along)
    * (1.0 - smoothstep(arrowLen * 0.52, arrowLen * 0.68, along));
  let headDist = abs(abs(across) - max(0.0, arrowLen - along) * 0.68);
  let headMask = (1.0 - smoothstep(0.022, 0.056, headDist))
    * smoothstep(arrowLen - halfHead - 0.03, arrowLen - halfHead + 0.02, along)
    * (1.0 - smoothstep(arrowLen, arrowLen + 0.04, along));
  let arrow = max(shaftMask, headMask);
  if (arrow <= 0.005) {
    return col_in;
  }

  let elevC = sampleAtlasElev(cellDir, 2.0);
  let isOceanCell = select(0.0, 1.0 - smootherstep(u.seaLevel - 0.004, u.seaLevel + 0.004, elevC), hasOcean > 0.5);
  let sstAnom = w.z;
  let anomStr = smoothstep(1.5, 6.0, abs(sstAnom)) * isOceanCell;
  let currentCol = select(vec3<f32>(0.24, 0.84, 1.0), vec3<f32>(1.0, 0.52, 0.26), sstAnom > 0.0);
  let windCol = vec3<f32>(0.90, 0.96, 1.0);
  let tint = mix(windCol, currentCol, anomStr * 0.92);
  let strength = arrow * clamp(0.28 + smoothstep(0.04, 0.45, spd) * 0.40 + anomStr * 0.18, 0.0, 0.82);
  return mix(col_in, tint, strength);
}

struct LayerEvalOut {
  color: vec3<f32>,
  cityBiomeId: u32,
  cityCoreMask: f32,
  citySuburbMask: f32,
  agriMask: f32,
  domeMask: f32,
  portRingMask: f32,
  roadMask: f32,
  roadType: u32,
};

struct VSOut {
  @builtin(position) pos: vec4<f32>,
  @location(0) uv: vec2<f32>,
};

@vertex
fn vs_main(@builtin(vertex_index) vid: u32) -> VSOut {
  var p = array<vec2<f32>, 3>(
    vec2<f32>(-1.0, -1.0),
    vec2<f32>( 3.0, -1.0),
    vec2<f32>(-1.0,  3.0)
  );
  var out: VSOut;
  out.pos = vec4<f32>(p[vid], 0.0, 1.0);
  out.uv = p[vid] * 0.5 + 0.5;
  return out;
}

fn getLayer(face: u32) -> i32 {
  if (face == 0u) { return i32(u.layers0.x); }
  if (face == 1u) { return i32(u.layers0.y); }
  if (face == 2u) { return i32(u.layers0.z); }
  if (face == 3u) { return i32(u.layers0.w); }
  if (face == 4u) { return i32(u.layers1.x); }
  return i32(u.layers1.y);
}

fn dirToCubeFaceUV(d: vec3<f32>) -> vec3<f32> {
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

  return vec3<f32>((sc / ma) * 0.5 + 0.5, (tc / ma) * 0.5 + 0.5, face);
}

fn hexEdgeMask(dir: vec3<f32>) -> f32 {
  let ad = abs(dir);
  var fuv = vec2<f32>(dir.x / max(ad.z, 1e-4), dir.y / max(ad.z, 1e-4));
  if (ad.x >= ad.y && ad.x >= ad.z) {
    fuv = vec2<f32>(dir.z / max(ad.x, 1e-4), dir.y / max(ad.x, 1e-4));
  } else if (ad.y >= ad.x && ad.y >= ad.z) {
    fuv = vec2<f32>(dir.x / max(ad.y, 1e-4), dir.z / max(ad.y, 1e-4));
  }
  let q = fuv * 8.5;
  let r = vec2<f32>(1.0, 1.7320508);
  let h = r * 0.5;
  let a = (q - floor(q / r) * r) - h;
  let qb = q - h;
  let b = (qb - floor(qb / r) * r) - h;
  var gv = abs(b);
  if (dot(a, a) < dot(b, b)) {
    gv = abs(a);
  }
  let hexDist = max(dot(gv, normalize(r)), gv.x);
  return smoothstep(0.455, 0.495, hexDist);
}

fn smootherstep(lo: f32, hi: f32, x: f32) -> f32 {
  let t = clamp((x - lo) / max(1e-5, hi - lo), 0.0, 1.0);
  return t * t * t * (t * (t * 6.0 - 15.0) + 10.0);
}

fn sampleAtlasElev(d: vec3<f32>, lod: f32) -> f32 {
  let f = dirToCubeFaceUV(normalize(d));
  let uv = (f.xy * 384.0 + vec2<f32>(1.0)) / 386.0;
  let lyr = getLayer(u32(f.z));
  return textureSampleLevel(atlasTex, atlasSampler, uv, lyr, lod).r;
}

fn evaluateLayerColor(
  raw: vec4<f32>,
  dir: vec3<f32>,
  fissureCurv: f32,
  atlasSlope: f32,
  lod: f32,
  pxFootprint: f32
) -> LayerEvalOut {
  let elev = clamp(raw.r, 0.0, 1.0);
  let tempK = raw.g;
  let moist = clamp(raw.b, 0.0, 1.0);
  let cloudD = clamp(raw.a, 0.0, 1.0);

  let hasOceanNow = u.hasLiquid * step(0.001, u.seaLevel);
  let hasFreeze = step(1.0, u.freezingK) * (1.0 - u.isMolten);
  let oceanMask = (1.0 - smootherstep(u.seaLevel - 0.004, u.seaLevel + 0.004, elev)) * hasOceanNow;
  let altNorm = clamp((elev - u.seaLevel) / max(0.01, 1.0 - u.seaLevel), 0.0, 1.0);
  let depthNorm = clamp((u.seaLevel - elev) / max(0.01, u.seaLevel), 0.0, 1.0);

  // Two-stage bathymetry: luminous shallow coastal shelf -> mid-ocean -> oceanDeep
  let shallowShelf = 1.0 - smootherstep(0.0, 0.24, depthNorm);
  let oceanBase = mix(u.oceanShallow.rgb, u.oceanDeep.rgb, smootherstep(0.02, 0.78, depthNorm));
  let oceanShelfCol = mix(oceanBase, u.oceanShallow.rgb * 1.15, shallowShelf * 0.55);

  // Two-stage sea-ice transition (thin translucent pack ice -> thick bright pack ice)
  let seaIceMask = (1.0 - smootherstep(u.freezingK - 18.0, u.freezingK + 4.0, tempK)) * hasFreeze;
  let thinIceCol = mix(u.oceanShallow.rgb, u.ice.rgb, 0.58);
  let seaIceCol = mix(thinIceCol, u.ice.rgb, smootherstep(0.45, 1.0, seaIceMask));
  let waterCol = mix(oceanShelfCol, seaIceCol, smootherstep(0.0, 0.55, seaIceMask));

  // Moisture- & altitude-coupled snowpack / glacier (eliminates hard white terminator walls)
  let snowBase = (1.0 - smootherstep(u.freezingK - 22.0, u.freezingK + 6.0, tempK)) * hasFreeze;
  let alpineSnow =
    smootherstep(0.50, 0.90, altNorm) *
    (1.0 - smootherstep(u.freezingK - 6.0, u.freezingK + 18.0, tempK)) *
    hasFreeze;
  let landSnowMask = clamp(
    snowBase * (0.42 + 0.68 * smootherstep(0.08, 0.55, moist)) + alpineSnow * 0.72,
    0.0,
    1.0
  );

  // C² 5-biome vegetated shading: Shrubland, Grassland/Savanna, Subarctic Boreal, Temperate Broadleaf, Tropical Rainforest
  let dT = select(tempK - 273.15, tempK - u.freezingK, hasFreeze > 0.5);
  let heatBioW = 1.0 - smootherstep(52.0, 74.0, dT);
  let scorchedMask = smootherstep(58.0, 88.0, dT) * (1.0 - landSnowMask) * (1.0 - u.isMolten);
  let aridMask =
    max(
      (1.0 - smootherstep(0.10, 0.28, moist)) * smootherstep(-4.0, 22.0, dT),
      scorchedMask * 0.65
    );
  let shrubMask =
    smootherstep(0.14, 0.24, moist) *
    (1.0 - smootherstep(0.28, 0.38, moist)) *
    (1.0 - smootherstep(0.32, 0.64, altNorm)) *
    u.hasBiosphere *
    heatBioW;
  let grassMask =
    smootherstep(0.26, 0.36, moist) *
    (1.0 - smootherstep(0.46, 0.56, moist)) *
    smootherstep(6.0, 14.0, dT) *
    (1.0 - smootherstep(0.32, 0.66, altNorm)) *
    u.hasBiosphere *
    heatBioW;
  let forestMask =
    smootherstep(0.40, 0.54, moist) *
    (1.0 - smootherstep(0.36, 0.74, altNorm)) *
    u.hasBiosphere *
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
    (1.0 - u.isMolten) *
    (1.0 - landSnowMask * 0.7);

  let desertCol = u.landLow.rgb * vec3<f32>(1.16, 1.06, 0.86);
  let sandTint = mix(u.landLow.rgb * 1.18, vec3<f32>(0.78, 0.73, 0.59), 0.45);
  let midlandCol = mix(u.landLow.rgb, u.landHigh.rgb, 0.45) * vec3<f32>(1.03, 1.01, 0.97);
  let alpineRockCol = mix(u.landHigh.rgb, u.ice.rgb * 0.72 + vec3<f32>(0.22, 0.23, 0.25), 0.34);
  var landCol = mix(u.landLow.rgb, desertCol, aridMask * (1.0 - landSnowMask));
  landCol = mix(landCol, midlandCol, smootherstep(0.06, 0.42, altNorm));
  landCol = mix(landCol, u.landHigh.rgb, smootherstep(0.32, 0.74, altNorm));
  landCol = mix(landCol, alpineRockCol, smootherstep(0.64, 0.96, altNorm));
  landCol = mix(landCol, shrubCol, shrubMask * (1.0 - landSnowMask));
  landCol = mix(landCol, grassCol, grassMask * (1.0 - landSnowMask));
  landCol = mix(landCol, forestCol, forestMask * (1.0 - landSnowMask));
  landCol = mix(landCol, sandTint, beachMask * 0.72);
  landCol = mix(landCol, scorchedCol, scorchedMask * 0.75);
  landCol = mix(landCol, mix(u.landHigh.rgb * 0.82, u.ice.rgb * 0.76, 0.42), tundraMask * 0.60);
  landCol = mix(landCol, u.ice.rgb, landSnowMask);
  // Stain large planetary-scale cryotectonic ice fissures deep sapphire-cyan (matches Orrery 3D)
  let dryIceTrough = (1.0 - smootherstep(0.08, 0.44, altNorm)) * (1.0 - hasOceanNow);
  let iceFissureMask = clamp(
    smootherstep(0.006, 0.040, fissureCurv) * 0.95 + dryIceTrough * 0.65,
    0.0,
    1.0
  ) * landSnowMask * (1.0 - u.isMolten);
  let fissureCol = mix(vec3<f32>(0.09, 0.34, 0.60), vec3<f32>(0.18, 0.56, 0.80), smootherstep(0.15, 0.85, fissureCurv * 22.0));
  landCol = mix(landCol, fissureCol, iceFissureMask * 0.88);
  var biomeCol = mix(landCol, waterCol, oceanMask);

  if (u.isNoSurface > 0.5) {
    let bandT = smootherstep(0.24, 0.76, sin(dir.y * 18.0 + raw.r * 6.0) * 0.5 + 0.5);
    let fineBelt = smootherstep(0.35, 0.85, sin(dir.y * 42.0 - raw.r * 4.5) * 0.5 + 0.5);
    biomeCol = mix(u.oceanDeep.rgb, u.landLow.rgb, bandT);
    biomeCol = mix(biomeCol, mix(u.oceanShallow.rgb, u.landHigh.rgb, 0.5), fineBelt * 0.22);
  }

  // Discrete CityPoint Biomes & Districts: Spaceport (4u), OceanPort (5u), Downtown (1u), Suburbs (2u)
  let cityCount = min(u32(max(0.0, u.colonyParams.w) + 0.5), MAX_COLONY_CITIES);
  let floatingMode = u.colonyParams.x;
  let isIce = (landSnowMask >= 0.08) || (seaIceMask >= 0.08);
  let isFlatLand =
    (u.isNoSurface < 0.5) &&
    (u.isMolten < 0.5) &&
    (oceanMask < 0.04) &&
    (altNorm <= 0.48) &&
    (atlasSlope < 0.075);
  let isLandAgriOk = floatingMode < 0.5 && isFlatLand && !isIce;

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
  var roadMask: f32 = 0.0;
  var roadTypeOut: u32 = 0u;
  let isSolarMode = (u.layers1.z & 0x80000000u) != 0u;
  let ruralMag = f32(u.layers1.z & 0x7fffffffu) * 0.0001;
  let agriIntensity = select(ruralMag, 0.0, isSolarMode);
  let solarIntensity = select(0.0, ruralMag, isSolarMode);
  let mineDensity = f32(u.layers1.w) * 0.0001;
  let seedLow = u32(max(0.0, u.colonyParams.y) + 0.5);
  let seedHigh = u32(max(0.0, u.colonyParams.z) + 0.5);
  let citySeed = seedLow | (seedHigh << 16u);
  let dCity = normalize(dir);
  let isOceanRoad = oceanMask >= 0.04;
  let isSatOrBiome = u.displayLayer == 0u || u.displayLayer == 1u;
  if (isSatOrBiome && cityCount > 0u && u.colonyColorIntensity.w > 0.01 && u.isMolten < 0.5) {
    let hdrInter = min(u32(max(0.0, settlement.roads[0].aAndWidth.x) + 0.5), MAX_ROAD_SEGMENTS - 1u);
    let hdrTotal = min(u32(max(0.0, settlement.roads[0].aAndWidth.y) + 0.5), MAX_ROAD_SEGMENTS - 1u);
    let hwWidthMin = clamp(pxFootprint * 1.15, 0.00025, 0.0055);
    let stWidthMin = clamp(pxFootprint * 0.72, 0.00016, 0.0032);
    for (var ri: u32 = 1u; ri <= hdrInter; ri = ri + 1u) {
      let seg = settlement.roads[ri];
      let a = seg.aAndWidth.xyz;
      let b = seg.bAndType.xyz;
      let rType = roadSegmentType(seg);
      if (isTileBorderRoadType(rType)) { continue; }
      let effW = max(seg.aAndWidth.w, hwWidthMin);
      let mid = (a + b) * 0.5;
      let halfL = length(b - a) * 0.5;
      if (length(dCity - mid) > halfL + effW * 1.6) { continue; }
      if (!roadSegmentMatchesSurface(rType, isFlatLand, isIce, isOceanRoad)) { continue; }
      let dSeg = distToRoadSegment(dCity, a, b);
      let m = 1.0 - smoothstep(effW * 0.35, effW * 1.15, dSeg);
      if (m > roadMask) {
        roadMask = m;
        roadTypeOut = rType;
      }
    }
    for (var ci: u32 = 0u; ci < cityCount; ci = ci + 1u) {
      let cp = settlement.cities[ci];
      let cFlags = cityPointFlags(cp);
      if (cityPointLandmarkType(cp) > 0u) {
        let padR = max(cp.radiiAndMeta.x, 0.00028);
        let lmDist = length(dCity - cp.dirAndCore.xyz);
        if (lmDist < padR * 1.25) {
          let lmPad = 1.0 - citySmooth01(padR * 0.72, padR * 1.05, lmDist);
          bestSpaceport = max(bestSpaceport, lmPad);
          bestSpClear = max(bestSpClear, lmPad);
        }
        continue;
      }
      let isIndBrush = (cFlags & CITY_FLAG_PAINT_INDUSTRIAL) != 0u && cp.dirAndCore.w <= 0.00001;
      if ((cFlags & (CITY_FLAG_PAINT_AGRI | CITY_FLAG_PAINT_SOLAR | CITY_FLAG_PAINT_MINE)) != 0u || isIndBrush) {
        let pm = evalRuralPaintMask(dCity, cp, ci, citySeed);
        if ((cFlags & CITY_FLAG_PAINT_AGRI) != 0u) { paintedAgri = max(paintedAgri, pm); }
        if ((cFlags & CITY_FLAG_PAINT_SOLAR) != 0u) { paintedSolar = max(paintedSolar, pm); }
        if ((cFlags & CITY_FLAG_PAINT_MINE) != 0u) { paintedMine = max(paintedMine, pm); }
        if (isIndBrush) { paintedIndustrial = max(paintedIndustrial, pm); }
        continue;
      }
      let isSuburbPaint = (cFlags & CITY_FLAG_PAINT_SUBURB) != 0u;
      let cFloat = (cFlags & CITY_FLAG_FLOATING) != 0u;
      let cDomed = (cFlags & CITY_FLAG_DOMED) != 0u;
      let cCityOk = select(
        isFlatLand && (!isIce || cDomed),
        select((u.isNoSurface < 0.5) && !isIce, u.isNoSurface > 0.5, floatingMode >= 1.5),
        cFloat
      );
      let cOpOk = (u.isNoSurface < 0.5) && !isIce && (cFloat || depthNorm < 0.24);
      if (cCityOk || cOpOk) {
        let distOut = evalCityDistricts(dCity, cp);
        if (cCityOk && distOut.x > bestSpaceport) {
          bestSpaceport = distOut.x;
          bestSpRing = max(bestSpRing, distOut.w);
        }
        if (cCityOk && distOut.y > bestSpClear) { bestSpClear = distOut.y; }
        if (cOpOk && distOut.z > bestOceanPort) { bestOceanPort = distOut.z; }
      }
      if (cCityOk) {
        let csmp = evalCityPoint(dCity, cp, ci, citySeed);
        if (!isSuburbPaint && csmp.y > bestCore) {
          bestCore = csmp.y;
          bestFloat = select(bestFloat, 1.0, cFloat);
          if (cDomed) {
            bestDome = max(bestDome, csmp.y);
            bestDomeRing = max(bestDomeRing, smoothstep(0.24, 0.42, csmp.y) * (1.0 - smoothstep(0.46, 0.68, csmp.y)));
          }
        }
        if (csmp.z > bestSuburb) {
          bestSuburb = csmp.z;
          if (bestCore <= 0.35) { bestFloat = select(bestFloat, 1.0, cFloat); }
          if (cDomed) { bestDome = max(bestDome, csmp.z * 0.45); }
        }
      }
      // Local intra-urban roads: evaluated ONLY inside this city's suburbRadius when zoomed in
      let rOff = cityRoadOffset(cp);
      let rCnt = cityRoadCount(cp);
      if (rCnt > 0u && pxFootprint < 0.008 && length(dCity - cp.dirAndCore.xyz) < cp.radiiAndMeta.x * 1.45) {
        let rEnd = min(rOff + rCnt, hdrTotal + 1u);
        for (var lri: u32 = rOff; lri < rEnd; lri = lri + 1u) {
          let seg = settlement.roads[lri];
          let rType = roadSegmentType(seg);
          let effW = max(seg.aAndWidth.w, stWidthMin);
          let a = seg.aAndWidth.xyz;
          let b = seg.bAndType.xyz;
          let mid = (a + b) * 0.5;
          let halfL = length(b - a) * 0.5;
          if (length(dCity - mid) > halfL + effW * 1.5) { continue; }
          if (!roadSegmentMatchesSurface(rType, isFlatLand, isIce, isOceanRoad)) { continue; }
          let dSeg = distToRoadSegment(dCity, a, b);
          let m = 1.0 - smoothstep(effW * 0.32, effW * 1.10, dSeg);
          if (m > roadMask) {
            roadMask = m;
            roadTypeOut = rType;
          }
        }
      }
    }
    bestSuburb = bestSuburb * (1.0 - bestSpClear * 0.92);
    // Spaceport & OceanPort are buildings/harbors, not painted biomes: Downtown > Suburbs > None.
    if (bestCore > 0.35) {
      cityBiomeId = CITY_BIOME_DOWNTOWN;
    } else if (bestSuburb > 0.14) {
      cityBiomeId = CITY_BIOME_SUBURBS;
    }
    if (cityBiomeId != CITY_BIOME_NONE) {
      let subT = smoothstep(0.14, 0.82, bestSuburb);
      let coreT = smoothstep(0.32, 0.78, bestCore);
      let isCloudHit = floatingMode >= 1.5 && u.isNoSurface > 0.5;
      if (u.displayLayer == 1u) {
        var dtCol = vec3<f32>(0.88, 0.62, 0.24);
        var subCol = vec3<f32>(0.49, 0.55, 0.64);
        if (bestFloat > 0.5 && !isCloudHit) {
          dtCol = vec3<f32>(0.48, 0.78, 0.91);
          subCol = vec3<f32>(0.36, 0.56, 0.68);
        } else if (isCloudHit) {
          dtCol = vec3<f32>(0.85, 0.71, 0.41);
          subCol = vec3<f32>(0.62, 0.56, 0.42);
        }
        biomeCol = mix(biomeCol, subCol, subT * 0.85);
        if (cityBiomeId == CITY_BIOME_DOWNTOWN) {
          biomeCol = mix(biomeCol, mix(dtCol, u.colonyColorIntensity.rgb, 0.28), max(coreT, 0.88));
        }
        if (bestDome > 0.08) {
          biomeCol = mix(biomeCol, vec3<f32>(0.45, 0.92, 1.0), clamp(bestDomeRing * 0.85 + bestDome * 0.18, 0.0, 0.85));
        }
      } else if (u.displayLayer == 0u) {
        let subAlb = mix(vec3<f32>(0.46, 0.45, 0.43), u.colonyColorIntensity.rgb, 0.08);
        let dtAlb = mix(vec3<f32>(0.24, 0.26, 0.31), u.colonyColorIntensity.rgb, 0.14);
        biomeCol = mix(biomeCol, subAlb, subT * 0.52);
        if (cityBiomeId == CITY_BIOME_DOWNTOWN) {
          biomeCol = mix(biomeCol, dtAlb, max(coreT, 0.82) * 0.92);
        }
        if (bestDome > 0.08) {
          biomeCol = mix(biomeCol, vec3<f32>(0.52, 0.90, 1.0), clamp(bestDome * 0.22 + bestDomeRing * 0.72, 0.0, 0.80));
        }
      }
    }
  }

  // Rural Solar Array (7u), Extraction / Mine (6u) & Rural Agriculture (3u): strictly below city districts
  if (
    isSatOrBiome &&
    cityBiomeId == CITY_BIOME_NONE &&
    u.isNoSurface < 0.5 &&
    u.isMolten < 0.5 &&
    oceanMask < 0.04 &&
    u.colonyColorIntensity.w > 0.01 &&
    floatingMode < 0.5
  ) {
    var mineScore: f32 = 0.0;
    if (mineDensity > 0.001) {
      mineScore = evalMineSuitability(dCity, altNorm, atlasSlope * 2.2, mineDensity, citySeed);
    }
    mineScore = max(mineScore, paintedMine);
    var solarScore: f32 = 0.0;
    if (isLandAgriOk && solarIntensity > 0.01) {
      solarScore = evalSolarSuitability(dCity, tempK, u.freezingK, moist, solarIntensity, citySeed);
    }
    var agriScore: f32 = 0.0;
    if (isLandAgriOk && agriIntensity > 0.01) {
      agriScore = evalAgriSuitability(dCity, tempK, u.freezingK, moist, agriIntensity, citySeed);
    }
    if (!isIce) {
      solarScore = max(solarScore, paintedSolar);
      agriScore = max(agriScore, paintedAgri);
    }
    if (paintedIndustrial > 0.30) {
      agriMask = smoothstep(0.30, 0.62, paintedIndustrial);
      if (u.displayLayer == 1u) {
        biomeCol = mix(biomeCol, vec3<f32>(0.76, 0.42, 0.16), agriMask * 0.88);
      } else if (u.displayLayer == 0u) {
        let indCol = vec3<f32>(0.24, 0.26, 0.29);
        biomeCol = mix(biomeCol, indCol, agriMask * 0.88);
      }
    } else if (solarScore > 0.32 && solarScore >= mineScore) {
      agriMask = smoothstep(0.32, 0.64, solarScore);
      if (solarScore > 0.36) {
        cityBiomeId = CITY_BIOME_SOLAR_ARRAY;
      }
      if (u.displayLayer == 1u) {
        biomeCol = mix(biomeCol, vec3<f32>(0.12, 0.23, 0.38), agriMask * 0.90);
      } else if (u.displayLayer == 0u) {
        let vorFade = 1.0 - smoothstep(1.0, 3.8, lod);
        let sAlb = evalSolarArrayAlbedo(dCity, 95.0, vorFade, citySeed);
        biomeCol = mix(biomeCol, sAlb.rgb, agriMask * 0.92);
      }
    } else if (mineScore > 0.32 && (mineScore >= agriScore || isIce || !isLandAgriOk)) {
      agriMask = smoothstep(0.32, 0.64, mineScore);
      if (mineScore > 0.36) {
        cityBiomeId = CITY_BIOME_MINE;
      }
      if (u.displayLayer == 1u) {
        biomeCol = mix(biomeCol, vec3<f32>(0.61, 0.40, 0.27), agriMask * 0.88);
      } else if (u.displayLayer == 0u) {
        let vorFade = 1.0 - smoothstep(1.0, 3.8, lod);
        let mineCol = evalMineQuarryAlbedo(dCity, 85.0, vorFade, citySeed);
        biomeCol = mix(biomeCol, mineCol, agriMask * 0.88);
      }
    } else if (agriScore > 0.32) {
      agriMask = smoothstep(0.32, 0.64, agriScore);
      if (agriScore > 0.36) {
        cityBiomeId = CITY_BIOME_AGRICULTURE;
      }
      if (u.displayLayer == 1u) {
        biomeCol = mix(biomeCol, vec3<f32>(0.72, 0.66, 0.29), agriMask * 0.88);
      } else if (u.displayLayer == 0u) {
        let vorFade = 1.0 - smoothstep(1.0, 3.8, lod);
        let vor = evalAgriVoronoi3D(dCity, 95.0, citySeed);
        let agriCol = evalAgriAlbedo(vor.x, vor.y, vor.z, vorFade);
        biomeCol = mix(biomeCol, agriCol, agriMask * 0.86);
      }
    }
  }

  // Blend inter-city highways & intra-urban road networks cleanly across Satellite & Biomes
  if (roadMask > 0.02 && (u.displayLayer == 0u || u.displayLayer == 1u)) {
    var rCol = vec3<f32>(0.24, 0.25, 0.28);
    if (u.displayLayer == 1u) {
      rCol = vec3<f32>(0.92, 0.80, 0.44);
      if (roadTypeOut == ROAD_TYPE_CAUSEWAY) { rCol = vec3<f32>(0.28, 0.86, 0.90); }
      else if (roadTypeOut == ROAD_TYPE_DOMED_CORRIDOR) { rCol = vec3<f32>(0.68, 0.90, 1.0); }
      else if (roadTypeOut == ROAD_TYPE_UNDERWATER_TUBE) { rCol = vec3<f32>(0.18, 0.68, 0.84); }
      else if (roadTypeOut == ROAD_TYPE_STREET) { rCol = vec3<f32>(0.64, 0.68, 0.74); }
      else if (roadTypeOut == ROAD_TYPE_DIRT) { rCol = vec3<f32>(0.64, 0.48, 0.30); }
    } else {
      if (roadTypeOut == ROAD_TYPE_CAUSEWAY) { rCol = vec3<f32>(0.34, 0.56, 0.62); }
      else if (roadTypeOut == ROAD_TYPE_DOMED_CORRIDOR) { rCol = vec3<f32>(0.56, 0.78, 0.90); }
      else if (roadTypeOut == ROAD_TYPE_UNDERWATER_TUBE) { rCol = vec3<f32>(0.16, 0.48, 0.62); }
      else if (roadTypeOut == ROAD_TYPE_HIGHWAY) { rCol = vec3<f32>(0.76, 0.68, 0.46); }
      else if (roadTypeOut == ROAD_TYPE_DIRT) { rCol = vec3<f32>(0.46, 0.36, 0.26); }
    }
    let rBlend = select(roadMask * 0.86, roadMask * 0.46, roadTypeOut == ROAD_TYPE_UNDERWATER_TUBE);
    biomeCol = mix(biomeCol, rCol, rBlend);
  }

  var outCol: vec3<f32>;
  if (u.displayLayer == 0u) {
    let rawCloud = clamp(cloudD, 0.0, 1.0);
    let shroudW = smoothstep(0.88, 0.96, u.cloudCoverage);
    let cloudMaxAlpha = mix(0.94, 0.99, shroudW);
    let cAlpha = clamp(rawCloud * u.cloudCoverage * (1.0 - u.isNoSurface), 0.0, cloudMaxAlpha);
    let shroudTone = mix(vec3<f32>(0.76, 0.68, 0.54), vec3<f32>(1.06), smoothstep(0.74, 0.98, rawCloud));
    let stormTopTone = vec3<f32>(mix(0.86, 1.05, smoothstep(0.35, 0.92, rawCloud)));
    let cloudShadeCol = u.cloud.rgb * mix(stormTopTone, shroudTone, shroudW);
    let shadowedBiome = biomeCol * (1.0 - cAlpha * (1.0 - shroudW) * 0.18);
    outCol = mix(shadowedBiome, cloudShadeCol, cAlpha);
  } else if (u.displayLayer == 1u) {
    outCol = biomeCol;
  } else if (u.displayLayer == 2u) {
    // Smooth 6-stop hypsometric bathymetry + elevation ramp (C² quintic blending)
    let oceanMid = mix(
      vec3<f32>(0.14, 0.56, 0.80),
      vec3<f32>(0.05, 0.24, 0.52),
      smootherstep(0.0, 0.52, depthNorm)
    );
    let oceanRamp = mix(
      oceanMid,
      vec3<f32>(0.02, 0.06, 0.20),
      smootherstep(0.38, 1.0, depthNorm)
    );
    var landRamp = mix(
      vec3<f32>(0.18, 0.52, 0.30),
      vec3<f32>(0.44, 0.64, 0.32),
      smootherstep(0.0, 0.28, altNorm)
    );
    landRamp = mix(landRamp, vec3<f32>(0.76, 0.66, 0.38), smootherstep(0.20, 0.54, altNorm));
    landRamp = mix(landRamp, vec3<f32>(0.62, 0.42, 0.28), smootherstep(0.46, 0.78, altNorm));
    landRamp = mix(landRamp, vec3<f32>(0.95, 0.97, 0.99), smootherstep(0.70, 1.0, altNorm));
    let oceanMaskTopo = (1.0 - smootherstep(u.seaLevel - 0.008, u.seaLevel + 0.008, elev)) * hasOceanNow;
    outCol = mix(landRamp, oceanRamp, oceanMaskTopo);
  } else if (u.displayLayer == 3u) {
    let t = clamp((tempK - 200.0) / 140.0, 0.0, 1.0);
    let cold = mix(vec3<f32>(0.08, 0.14, 0.56), vec3<f32>(0.18, 0.62, 0.92), smoothstep(0.0, 0.33, t));
    let mid = mix(cold, vec3<f32>(0.96, 0.80, 0.24), smoothstep(0.33, 0.66, t));
    outCol = mix(mid, vec3<f32>(0.92, 0.18, 0.12), smoothstep(0.66, 1.0, t));
  } else {
    let mLow = mix(vec3<f32>(0.78, 0.58, 0.30), vec3<f32>(0.58, 0.52, 0.38), smoothstep(0.0, 0.35, moist));
    let mMid = mix(mLow, vec3<f32>(0.18, 0.66, 0.54), smoothstep(0.35, 0.70, moist));
    outCol = mix(mMid, vec3<f32>(0.08, 0.36, 0.78), smoothstep(0.70, 1.0, moist));
  }
  return LayerEvalOut(outCol, cityBiomeId, bestCore, bestSuburb, agriMask, bestDomeRing, bestSpRing, roadMask, roadTypeOut);
}

@fragment
fn fs_main(in: VSOut) -> @location(0) vec4<f32> {
  let px = vec2<f32>(in.uv.x, 1.0 - in.uv.y);

  // Compute BOTH map and globe direction vectors unconditionally so dpdx/dpdy stay uniform.
  let lon = (px.x * 2.0 - 1.0) * 3.14159265;
  let lat = (0.5 - px.y) * 3.14159265;
  let mapDir = vec3<f32>(cos(lat) * sin(lon), sin(lat), cos(lat) * cos(lon));

  let aspect = u.resolution.x / max(u.resolution.y, 1.0);
  let rScale = select(2.35, 2.95, u.hasRings > 0.5) / max(0.5, u.globeZoom);
  let centered = (px - vec2<f32>(0.5, 0.5)) * vec2<f32>(aspect, 1.0) * rScale;
  let r2 = dot(centered, centered);
  let nz = sqrt(max(0.0, 1.0 - r2));
  let camN = normalize(vec3<f32>(centered.x, -centered.y, nz));

  // Rotate camera normal by pitch (X) then yaw (Y)
  let cp = cos(u.rotPitch);
  let sp = sin(u.rotPitch);
  let pN = vec3<f32>(camN.x, camN.y * cp - camN.z * sp, camN.y * sp + camN.z * cp);
  let cy = cos(u.rotYaw);
  let sy = sin(u.rotYaw);
  let globeDir = normalize(vec3<f32>(pN.x * cy + pN.z * sy, pN.y, -pN.x * sy + pN.z * cy));

  let dir = select(globeDir, mapDir, u.viewMode == 1u);
  let ddx = dpdx(dir);
  let ddy = dpdy(dir);
  let texTier = (u.overlayFlags >> 8u) & 3u;
  var mipBias: f32 = 0.0;
  if (texTier == 0u) {
    mipBias = 1.8;
  } else if (texTier == 1u) {
    mipBias = 0.8;
  } else if (texTier == 3u) {
    mipBias = -0.5;
  }
  let lod = clamp(log2(max(max(length(ddx), length(ddy)) * 192.0, 1e-5)) + mipBias, 0.0, 8.0);

  let faceUV = dirToCubeFaceUV(dir);
  let atlasUV = (faceUV.xy * 384.0 + vec2<f32>(1.0)) / 386.0;
  let layer = getLayer(u32(faceUV.z));
  let raw = textureSampleLevel(atlasTex, atlasSampler, atlasUV, layer, lod);
  let tStep = 1.0 / 386.0;
  let resScale = 384.0 / 128.0;
  let fL = textureSampleLevel(atlasTex, atlasSampler, atlasUV + vec2<f32>(-tStep, 0.0), layer, lod).r;
  let fR = textureSampleLevel(atlasTex, atlasSampler, atlasUV + vec2<f32>(tStep, 0.0), layer, lod).r;
  let fD = textureSampleLevel(atlasTex, atlasSampler, atlasUV + vec2<f32>(0.0, -tStep), layer, lod).r;
  let fU = textureSampleLevel(atlasTex, atlasSampler, atlasUV + vec2<f32>(0.0, tStep), layer, lod).r;
  let fissureCurv = max(0.0, (fL + fR + fD + fU) * 0.25 - clamp(raw.r, 0.0, 1.0)) * (resScale * 1.45);
  let atlasSlope = length(vec2<f32>(fR - fL, fU - fD)) * resScale;
  let pxFootprint = max(length(ddx), length(ddy));
  let evalOut = evaluateLayerColor(raw, dir, fissureCurv, atlasSlope, lod, pxFootprint);
  var col = evalOut.color;

  if (u.viewMode == 1u) {
    // Seam-free spherical NW hillshade on solid terrain (highlights planetary craters & ridges)
    if ((u.displayLayer == 0u || u.displayLayer == 2u) && u.isNoSurface < 0.5) {
      let hasOceanNow = u.hasLiquid * step(0.001, u.seaLevel);
      let oceanMaskHS = (1.0 - smootherstep(u.seaLevel - 0.004, u.seaLevel + 0.004, raw.r)) * hasOceanNow;
      let landW = 1.0 - oceanMaskHS;
      let eastDir = vec3<f32>(cos(lon), 0.0, -sin(lon));
      let northDir = vec3<f32>(-sin(lat) * sin(lon), cos(lat), -sin(lat) * cos(lon));
      let eps = 0.011;
      let hE = sampleAtlasElev(mapDir + eastDir * eps, lod);
      let hN = sampleAtlasElev(mapDir + northDir * eps, lod);
      let slopeGrad = ((raw.r - hE) * 0.72 + (hN - raw.r) * 0.69) * 26.0 * landW;
      let loShade = select(0.86, 0.78, u.displayLayer == 0u);
      let hiShade = select(1.14, 1.24, u.displayLayer == 0u);
      col = col * clamp(1.0 + slopeGrad, loShade, hiShade);
    }

    // 2D Equirectangular Map overlays
    if ((u.overlayFlags & 1u) != 0u && u.isNoSurface < 0.5) {
      let edge = hexEdgeMask(dir);
      col = mix(col, vec3<f32>(0.84, 0.91, 0.98), edge * 0.34);
    }
    if ((u.overlayFlags & 2u) != 0u) {
      let latDist = abs(fract(px.y * 6.0 + 0.5) - 0.5);
      let lonDist = abs(fract(px.x * 12.0 + 0.5) - 0.5);
      let minor = max(1.0 - smoothstep(0.004, 0.015, latDist), 1.0 - smoothstep(0.004, 0.014, lonDist));
      let eqLine = 1.0 - smoothstep(0.0015, 0.004, abs(px.y - 0.5));
      let pmLine = 1.0 - smoothstep(0.0012, 0.003, abs(px.x - 0.5));
      col = mix(col, vec3<f32>(1.0), minor * 0.18);
      col = mix(col, vec3<f32>(0.22, 0.74, 0.97), max(eqLine, pmLine) * 0.45);
    }
    col = applyClimateFlowOverlay(col, dir, u.hasLiquid * step(0.001, u.seaLevel), true);

    // Selected site reticle
    let selPx = vec2<f32>(u.selectedLatLon.y / 6.2831853 + 0.5, 0.5 - u.selectedLatLon.x / 3.14159265);
    let md = (px - selPx) * vec2<f32>(2.0, 1.0);
    let mDist = length(md);
    let ring = (1.0 - smoothstep(0.002, 0.005, abs(mDist - 0.016)));
    let dotM = 1.0 - smoothstep(0.003, 0.007, mDist);
    col = mix(col, vec3<f32>(0.22, 0.74, 0.97), max(ring, dotM));
    return vec4<f32>(col, 1.0);
  }

  // 3D Orbital Globe shading (Telemetry Modal `Surface Live`)
  let L = normalize(vec3<f32>(-0.58, -0.30, 0.76));
  var bg = vec3<f32>(0.02, 0.032, 0.064);

  if (r2 > 1.0) {
    let dist = sqrt(r2);
    let haloT = clamp(1.0 - (dist - 1.0) / 0.22, 0.0, 1.0);
    if (u.atmoOpacity > 0.01) {
      let sunSide = clamp(dot(normalize(vec3<f32>(centered.x, -centered.y, 0.0)), L) + 0.45, 0.15, 1.0);
      bg = bg + u.atmo.rgb * (haloT * haloT * haloT) * u.atmoOpacity * sunSide * 0.65;
    }
    return vec4<f32>(bg, 1.0);
  }

  var shadeN = camN;
  if (u.displayLayer == 0u && u.isNoSurface < 0.5) {
    let hasOceanNow = u.hasLiquid * step(0.001, u.seaLevel);
    let oceanMaskB = (1.0 - smootherstep(u.seaLevel - 0.004, u.seaLevel + 0.004, raw.r)) * hasOceanNow;
    let landW = 1.0 - oceanMaskB;
    let upRef = select(vec3<f32>(0.0, 1.0, 0.0), vec3<f32>(1.0, 0.0, 0.0), abs(camN.y) > 0.96);
    let camT = normalize(cross(upRef, camN));
    let camB = normalize(cross(camN, camT));
    let pT = vec3<f32>(camT.x, camT.y * cp - camT.z * sp, camT.y * sp + camT.z * cp);
    let dirT = vec3<f32>(pT.x * cy + pT.z * sy, pT.y, -pT.x * sy + pT.z * cy);
    let pB = vec3<f32>(camB.x, camB.y * cp - camB.z * sp, camB.y * sp + camB.z * cp);
    let dirB = vec3<f32>(pB.x * cy + pB.z * sy, pB.y, -pB.x * sy + pB.z * cy);
    let epsG = 0.011;
    let hT = sampleAtlasElev(globeDir + dirT * epsG, lod);
    let hB = sampleAtlasElev(globeDir + dirB * epsG, lod);
    shadeN = normalize(camN - (camT * (hT - raw.r) + camB * (hB - raw.r)) * (22.0 * landW));
    let cloudAlphaB = clamp(clamp(raw.a, 0.0, 1.0) * u.cloudCoverage * (1.0 - u.isNoSurface), 0.0, 0.99);
    shadeN = normalize(mix(shadeN, camN, smoothstep(0.28, 0.78, cloudAlphaB)));
  }

  let ndl = max(0.0, dot(shadeN, L));
  let dayShade = 0.09 + ndl * 1.12;
  let starTint = mix(vec3<f32>(1.0), u.starColor.rgb, 0.32);
  var lit = col * dayShade * starTint;
  if (u.displayLayer == 0u && evalOut.cityBiomeId == CITY_BIOME_SOLAR_ARRAY && ndl > 0.02) {
    let H = normalize(L + vec3<f32>(0.0, 0.0, 1.0));
    let sGlint = pow(max(0.0, dot(shadeN, H)), 56.0) * 0.85 * evalOut.agriMask * (1.0 - clamp(raw.a * u.cloudCoverage, 0.0, 1.0));
    lit = lit + mix(vec3<f32>(0.45, 0.72, 1.0), starTint, 0.5) * sGlint;
  }
  if (u.displayLayer == 0u && u.colonyColorIntensity.w > 0.01 && (evalOut.cityBiomeId != CITY_BIOME_NONE || evalOut.roadMask > 0.04)) {
    let nightMask = smoothstep(0.12, -0.22, dot(camN, L));
    if (nightMask > 0.01) {
      if (evalOut.roadMask > 0.04) {
        var rGlowCol = mix(vec3<f32>(1.0, 0.78, 0.42), u.colonyColorIntensity.rgb, 0.35);
        if (evalOut.roadType == ROAD_TYPE_CAUSEWAY || evalOut.roadType == ROAD_TYPE_UNDERWATER_TUBE) {
          rGlowCol = vec3<f32>(0.24, 0.90, 0.96);
        } else if (evalOut.roadType == ROAD_TYPE_DOMED_CORRIDOR) {
          rGlowCol = vec3<f32>(0.55, 0.92, 1.0);
        }
        let rGain = select(select(0.55, 0.28, evalOut.roadType == ROAD_TYPE_UNDERWATER_TUBE), 0.0, evalOut.roadType == ROAD_TYPE_DIRT);
        lit = lit + rGlowCol * evalOut.roadMask * rGain * u.colonyColorIntensity.w * nightMask;
      }
      if (evalOut.cityBiomeId != CITY_BIOME_NONE) {
      let seedLow = u32(max(0.0, u.colonyParams.y) + 0.5);
      let seedHigh = u32(max(0.0, u.colonyParams.z) + 0.5);
      let citySeed = seedLow | (seedHigh << 16u);
      if (evalOut.cityBiomeId == CITY_BIOME_DOWNTOWN) {
        let dtGlow = (0.85 + 0.70 * evalOut.cityCoreMask) * u.colonyColorIntensity.w;
        lit = lit + u.colonyColorIntensity.rgb * dtGlow * nightMask;
        lit = lit + vec3<f32>(0.35, 0.88, 1.0) * evalOut.domeMask * 0.45 * nightMask;
      } else if (evalOut.cityBiomeId == CITY_BIOME_SUBURBS) {
        let speckle = citySuburbSpeckle(normalize(globeDir), citySeed);
        let subGlow = 0.38 * smoothstep(0.14, 0.82, evalOut.citySuburbMask) * speckle * u.colonyColorIntensity.w;
        lit = lit + u.colonyColorIntensity.rgb * subGlow * nightMask;
      } else if (evalOut.cityBiomeId == CITY_BIOME_MINE) {
        let mf = mineFloodlights(normalize(globeDir), citySeed);
        lit = lit + vec3<f32>(1.0, 0.68, 0.34) * mf * 0.42 * evalOut.agriMask * u.colonyColorIntensity.w * nightMask;
      } else if (evalOut.cityBiomeId == CITY_BIOME_SOLAR_ARRAY) {
        let sf = solarSubstationLights(normalize(globeDir), citySeed);
        lit = lit + mix(vec3<f32>(0.25, 0.82, 1.0), vec3<f32>(1.0, 0.78, 0.32), 0.25) * sf * 0.38 * evalOut.agriMask * u.colonyColorIntensity.w * nightMask;
      } else {
        let rural = agriRuralPinpricks(normalize(globeDir), citySeed);
        let agriColGlow = mix(vec3<f32>(1.0, 0.84, 0.52), u.colonyColorIntensity.rgb, 0.35);
        lit = lit + agriColGlow * rural * 0.22 * evalOut.agriMask * u.colonyColorIntensity.w * nightMask;
      }
      }
    }
  }
  if (u.displayLayer == 0u && u.isMolten > 0.5 && u.hasLiquid > 0.5) {
    let glowMask = 1.0 - smoothstep(u.seaLevel - 0.015, u.seaLevel + 0.01, raw.r);
    lit = max(lit, col * glowMask * 1.15);
  }
  if (u.displayLayer == 0u && u.atmoOpacity > 0.01) {
    let fresnel = pow(max(0.0, 1.0 - nz), 2.8);
    let rim = fresnel * smoothstep(-0.2, 0.55, dot(camN, L)) * u.atmoOpacity * 0.78;
    lit = mix(lit, u.atmo.rgb, clamp(rim, 0.0, 0.85));
  }
  lit = applyClimateFlowOverlay(lit, globeDir, u.hasLiquid * step(0.001, u.seaLevel), false);
  return vec4<f32>(lit, 1.0);
}
