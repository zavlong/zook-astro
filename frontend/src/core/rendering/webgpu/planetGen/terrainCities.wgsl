// Zook Astro — Stage 5 GPU-Driven Colony Buildings, Rural Props & Translucent Geodesic Domes (WGSL)
//
// 28 procedural archetypes across 2 LODs (`CITY_VARIANT_COUNT = 28`, `CITY_MAX_PER_VAR = 25600` = full 160×160 grid ceiling):
//   0..9  : Species & general architecture (`Hivemind`, `Synthetic`, `Plantoid`, `Fungoid`,
//           `Aquatic`, `BrutalistBlock`, `TerracedStepped`, `GlassSpire`, `ModularHex`,
//           `NeoclassicalColonnade`)
//   10..14: Rural Agriculture props (barns, silos, greenhouses, agro-towers, row-crops)
//   15..18: Rural Extraction / Mine props (headframes, conveyors, spoil heaps, ore silos)
//   19..20: Spaceport (un-domed launch pad + gantry, cryo-tanks + terminal)
//   21..22: OceanPort (inland warehouse, narrow pier + crane extending past seaLevel)
//   23    : Floating city wide octagonal buoyant platform skirt
//
// Plus translucent geodesic dome shells (`cs_place_domes`, `vs_dome`, `fs_dome`) wrapping
// domed Downtown & Suburb clusters (never covering Spaceport pads).

struct TerrainUniforms {
  viewProj: mat4x4<f32>,
  planet: PlanetParams,
  anchorDir: vec4<f32>,
  east: vec4<f32>,
  north: vec4<f32>,
  cameraMeta: vec4<f32>,
  sunDir: vec4<f32>,
  flags: vec4<f32>,
  oceanDeep: vec4<f32>,
  oceanShallow: vec4<f32>,
  landLow: vec4<f32>,
  landHigh: vec4<f32>,
  flora: vec4<f32>,
  ice: vec4<f32>,
  atmo: vec4<f32>,
  starColor: vec4<f32>,
  skyHorizon: vec4<f32>,
  extra: vec4<f32>,
  anchorCell: vec4<i32>,
  anchorFrac: vec4<f32>,
  tileRelCam: vec4<f32>,
  colonyMeta: vec4<f32>,  // (.x = intensity, .y = colonyType, .z = pressurizedMode, .w = cityCount)
  colonyColor: vec4<f32>, // (.rgb = city accent / night-light color, .w = floatingMode [0=land,1=ocean,2=cloud])
  colonyStyle: vec4<f32>, // (.x = archStyleId [0..9], .y = techLevel [0..1], .z = mineDensity, .w = industrialCityBias)
  auroraLight: vec4<f32>, // (.rgb = downward aurora irradiance, .w = normalized aurora strength)
  auroraDir: vec4<f32>,   // (.xyz = local poleward/overhead aurora direction, .w = rim tint blend weight)
};

struct CityInstance {
  // .x = dxEastM, .y = heightM - sinkM, .z = dzNorthM, .w = bldgHeightM
  posAndHeight: vec4<f32>,
  // .x = footprintScaleM, .y = yawRad, .z = seedJitter [0..1], .w = variantId + 1 (0 = dead)
  scaleYawSeedVar: vec4<f32>,
};

struct DomeInstance {
  // .x = dxEastM, .y = baseHeightM, .z = dzNorthM, .w = domeHeightM
  posAndHeight: vec4<f32>,
  // .x = domeRadiusM, .y = isMainCore (1 or 0), .z = seedJitter, .w = alive (1 or 0)
  radMeta: vec4<f32>,
};

struct ClipmapRingMeta {
  originCellSkirt: vec4<f32>,
  innerBounds: vec4<f32>,
  morphMeta: vec4<u32>,
  flags: vec4<u32>,
};

const CITY_VARIANT_COUNT: u32 = 28u;
const CITY_MAX_PER_VAR: u32 = 25600u;
const DOME_MAX_INSTANCES: u32 = 128u;
const CITY_SCATTER_RADIUS_M: f32 = 1580.0;

@group(0) @binding(0) var<uniform> u: TerrainUniforms;
@group(0) @binding(1) var<storage, read> ringMeta: array<ClipmapRingMeta>;
@group(0) @binding(2) var<storage, read> bakedSamples: array<vec4<f32>>;
@group(0) @binding(3) var<storage, read> bakedLandforms: array<vec4<f32>>;
@group(0) @binding(4) var<storage, read> bakedNormals: array<vec4<f32>>;
@group(0) @binding(5) var<storage, read_write> cityPlaceOut: array<CityInstance>;
@group(0) @binding(6) var<storage, read_write> cityIndirectArgs: array<atomic<u32>>;
@group(0) @binding(7) var<storage, read> cityInstances: array<CityInstance>;
@group(0) @binding(8) var<storage, read> settlement: SettlementBuffer;

@group(0) @binding(9) var<storage, read_write> domePlaceOut: array<DomeInstance>;
@group(0) @binding(10) var<storage, read_write> domeIndirectArgs: array<atomic<u32>>;
@group(0) @binding(11) var<storage, read> domeInstances: array<DomeInstance>;
@group(0) @binding(12) var<storage, read_write> cityFootprintGrid: array<vec4<f32>>;
@group(1) @binding(0) var pbrAlbedoTex: texture_2d_array<f32>;
@group(1) @binding(1) var pbrNormalTex: texture_2d_array<f32>;
@group(1) @binding(2) var pbrSampler: sampler;

fn cityPerturbNormal(N: vec3<f32>, nSample: vec3<f32>, strength: f32) -> vec3<f32> {
  let tN = (nSample * 2.0 - 1.0) * vec3<f32>(strength, strength, 1.0);
  let upRef = select(vec3<f32>(0.0, 1.0, 0.0), vec3<f32>(1.0, 0.0, 0.0), abs(N.y) > 0.90);
  let tVec = normalize(cross(upRef, N));
  let bVec = normalize(cross(N, tVec));
  return normalize(tVec * tN.x + bVec * tN.y + N * max(0.26, tN.z));
}

struct CityPbrSample {
  albedo: vec4<f32>,
  normal: vec4<f32>,
};

// Object-space triplanar sampling eliminates horizontal UV smearing on 6-/8-/12-sided prisms and cones
fn citySampleTriplanar(objPos: vec3<f32>, objN: vec3<f32>, layer: i32, uvScale: f32, mip: f32) -> CityPbrSample {
  let wRaw = pow(abs(objN) + vec3<f32>(1e-4), vec3<f32>(6.0));
  let w = wRaw / max(1e-4, wRaw.x + wRaw.y + wRaw.z);
  let uvX = vec2<f32>(objPos.z, objPos.y) * uvScale;
  let uvY = vec2<f32>(objPos.x, objPos.z) * uvScale;
  let uvZ = vec2<f32>(objPos.x, objPos.y) * uvScale;
  var outS: CityPbrSample;
  outS.albedo = textureSampleLevel(pbrAlbedoTex, pbrSampler, uvX, layer, mip) * w.x
    + textureSampleLevel(pbrAlbedoTex, pbrSampler, uvY, layer, mip) * w.y
    + textureSampleLevel(pbrAlbedoTex, pbrSampler, uvZ, layer, mip) * w.z;
  outS.normal = textureSampleLevel(pbrNormalTex, pbrSampler, uvX, layer, mip) * w.x
    + textureSampleLevel(pbrNormalTex, pbrSampler, uvY, layer, mip) * w.y
    + textureSampleLevel(pbrNormalTex, pbrSampler, uvZ, layer, mip) * w.z;
  return outS;
}

// Subtle deterministic per-pane glass micro-tilt (±0.032 rad) for Cities: Skylines II reflection sparkle
fn cityGlassPaneNormal(N: vec3<f32>, wallUv: vec2<f32>, bayScale: f32, seedJ: f32) -> vec3<f32> {
  let cell = floor(wallUv * bayScale);
  let hx = hash3f(i32(cell.x), i32(cell.y), i32(seedJ * 503.0), u.planet.planetSeed + 64117u) - 0.5;
  let hy = hash3f(i32(cell.x), i32(cell.y), i32(seedJ * 503.0) + 17, u.planet.planetSeed + 64301u) - 0.5;
  let upRef = select(vec3<f32>(0.0, 1.0, 0.0), vec3<f32>(1.0, 0.0, 0.0), abs(N.y) > 0.90);
  let tVec = normalize(cross(upRef, N));
  let bVec = normalize(cross(N, tVec));
  return normalize(N + tVec * (hx * 0.064) + bVec * (hy * 0.064));
}

// Rich multi-temperature 2D interior room box-parallax behind architectural glazing (true linear HDR at night)
fn cityEvalInteriorParallax(
  wallUv: vec2<f32>,
  objN: vec3<f32>,
  viewObj: vec3<f32>,
  bayScale: f32,
  nightFactor: f32,
  seedJ: f32,
  techLevel: f32,
  techGlow: vec3<f32>,
  hdrBoost: f32
) -> vec3<f32> {
  let cell = floor(wallUv * bayScale);
  let fuv = fract(wallUv * bayScale) * 2.0 - 1.0;
  let tx = select(viewObj.z, viewObj.x, abs(objN.z) >= abs(objN.x));
  let tz = max(0.22, abs(select(viewObj.x, viewObj.z, abs(objN.z) >= abs(objN.x))));
  let projU = clamp(fuv.x - (tx / tz) * 0.44, -1.0, 1.0);
  let projV = clamp(fuv.y - (viewObj.y / tz) * 0.38, -1.0, 1.0);
  let backWall = 1.0 - max(abs(projU), abs(projV)) * 0.48;
  let ceilStrip = smoothstep(0.32, 0.78, projV);
  let roomHash = hash3f(i32(cell.x), i32(cell.y), i32(seedJ * 733.0), u.planet.planetSeed + 61211u);
  let tempHash = hash3f(i32(cell.x), i32(cell.y), 11, u.planet.planetSeed + 61603u);
  let litProb = mix(0.08, 0.56, nightFactor);
  let isLit = select(0.0, 1.0, roomHash < litProb);
  // 2600K warm amber residential, 3600K neutral office, 5600K crisp tech cyan/white, rare warm-gold penthouse
  var roomCol = vec3<f32>(1.0, 0.68, 0.34);
  if (tempHash > 0.76) {
    roomCol = mix(vec3<f32>(0.72, 0.90, 1.08), techGlow, 0.30 * techLevel);
  } else if (tempHash > 0.40) {
    roomCol = vec3<f32>(1.0, 0.86, 0.64);
  } else if (tempHash < 0.08) {
    roomCol = vec3<f32>(1.12, 0.78, 0.32);
  }
  let blindMask = step(projV, mix(-0.88, 0.48, tempHash));
  let backShade = backWall * mix(0.32, 0.78, ceilStrip) * mix(0.70, 1.0, blindMask);
  let ceilGlow = ceilStrip * 0.65;
  let hdrNight = mix(0.16, 4.2 * hdrBoost, nightFactor) * mix(0.65, 1.22, roomHash / max(0.08, litProb));
  let litRoom = roomCol * isLit * (backShade + ceilGlow) * hdrNight;
  let dayInterior = vec3<f32>(0.025, 0.036, 0.048) * backWall * (1.0 - nightFactor * 0.70);
  return dayInterior + litRoom;
}

// Grazing silhouette rim lighting for daytime solar/sky separation & nighttime moon/host-planet/aurora glow
fn cityEvalRimLighting(
  N: vec3<f32>,
  V: vec3<f32>,
  L: vec3<f32>,
  objYNorm: f32,
  dayFactor: f32,
  nightFactor: f32,
  starTint: vec3<f32>,
  skyAmbient: vec3<f32>
) -> vec3<f32> {
  let ndv = max(0.001, dot(N, V));
  let fresRim = pow(1.0 - ndv, 3.2);
  let heightVis = smoothstep(0.04, 0.42, objYNorm);
  var rimAcc = vec3<f32>(0.0);

  // Daytime warm solar grazing rim + cool sky silhouette separation
  let sunVis = smoothstep(-0.06, 0.14, L.y);
  let sunWrap = smoothstep(-0.28, 0.65, dot(N, L)) * (0.35 + 0.75 * pow(max(0.0, dot(V, -L)), 2.2));
  rimAcc = rimAcc + starTint * (fresRim * sunWrap * sunVis * dayFactor * envSunTransmittance() * 1.15 * heightVis);
  rimAcc = rimAcc + skyAmbient * (fresRim * smoothstep(-0.10, 0.60, N.y + 0.35) * dayFactor * 0.55 * heightVis);

  // Nighttime luminous silver-blue moonlight / host-planet HDR rim halo
  if (envU.celestialCol.w > 0.005 && envU.celestialDir.y > -0.06) {
    let moonL = normalize(envU.celestialDir.xyz + vec3<f32>(0.0, 1e-5, 0.0));
    let moonVis = smoothstep(-0.06, 0.14, moonL.y);
    let moonWrap = smoothstep(-0.25, 0.75, dot(N, moonL)) * (0.45 + 0.75 * pow(max(0.0, dot(V, -moonL)), 1.8));
    let moonGain = clamp(envU.celestialCol.w * 7.5, 0.45, 2.4) * (0.35 + 0.95 * nightFactor);
    rimAcc = rimAcc + envU.celestialCol.rgb * (pow(1.0 - ndv, 2.6) * moonWrap * moonVis * heightVis * moonGain);
  }

  // Companion binary star rim
  if (envU.star2Col.w > 0.005 && envU.star2Dir.y > -0.06) {
    let s2L = normalize(envU.star2Dir.xyz + vec3<f32>(0.0, 1e-5, 0.0));
    let s2Wrap = smoothstep(-0.25, 0.65, dot(N, s2L)) * (0.35 + 0.65 * pow(max(0.0, dot(V, -s2L)), 2.0));
    rimAcc = rimAcc + envU.star2Col.rgb * (fresRim * s2Wrap * smoothstep(-0.06, 0.14, s2L.y) * envU.star2Col.w * 1.1 * heightVis);
  }

  // Planetary ring-shine upper cornice glow
  if (envU.ringCol.w > 0.005 && envU.ringAxis.w > 0.01) {
    let ringUp = normalize(select(-envU.ringAxis.xyz, envU.ringAxis.xyz, envU.ringAxis.y >= 0.0) + vec3<f32>(0.0, 0.25, 0.0));
    rimAcc = rimAcc + envU.ringCol.rgb * (pow(1.0 - ndv, 2.8) * smoothstep(-0.1, 0.75, dot(N, ringUp)) * envU.ringCol.w * 1.8 * heightVis);
  }

  // Aurora grazing top/backlit rim
  if (u.auroraLight.w > 0.01) {
    let aurDir = normalize(u.auroraDir.xyz + vec3<f32>(0.0, 1e-5, 0.0));
    let aurRimCol = mix(u.auroraLight.rgb, u.auroraLight.rgb * vec3<f32>(1.18, 0.88, 1.38), u.auroraDir.w);
    rimAcc = rimAcc + aurRimCol * (pow(1.0 - ndv, 2.8) * smoothstep(-0.12, 0.72, dot(N, aurDir)) * heightVis * 0.95);
  }

  return rimAcc;
}

// Energy-conserving Cook-Torrance GGX PBR + live HDR specular IBL + Low-E glass reflection controls
fn cityEvalGgxPbr(
  N: vec3<f32>,
  V: vec3<f32>,
  L: vec3<f32>,
  albedo: vec3<f32>,
  metallic: f32,
  roughIn: f32,
  pbrAO: f32,
  csmShadow: f32,
  starTint: vec3<f32>,
  skyAmbient: vec3<f32>,
  reflBoost: f32,
  f0Override: vec3<f32>,
  sunGlintMul: f32,
  isGlass: bool
) -> vec3<f32> {
  let rough = clamp(roughIn, 0.05, 0.98);
  let a = rough * rough;
  let a2 = a * a;
  let ndv = max(0.001, dot(N, V));
  let ndl = max(0.0, dot(N, L));
  let H = normalize(L + V);
  let ndh = max(0.0, dot(N, H));
  let vdh = max(0.0, dot(V, H));
  let f0 = f0Override;
  let fSchlick = f0 + (vec3<f32>(1.0) - f0) * pow(1.0 - vdh, 5.0);
  let denom = ndh * ndh * (a2 - 1.0) + 1.0;
  let dGgx = a2 / max(1e-5, 3.14159265 * denom * denom);
  let k = (rough + 1.0) * (rough + 1.0) * 0.125;
  let gV = ndv / max(1e-4, ndv * (1.0 - k) + k);
  let gL = ndl / max(1e-4, ndl * (1.0 - k) + k);
  let specBrdf = (dGgx * gV * gL * fSchlick) / max(0.001, 4.0 * ndv * max(0.001, ndl));
  let kD = (vec3<f32>(1.0) - fSchlick) * (1.0 - clamp(metallic, 0.0, 1.0));
  let sunVis = smoothstep(-0.06, 0.14, L.y);
  let directDiff = kD * albedo * (starTint * ndl * 1.24 * sunVis * envSunTransmittance() * csmShadow);
  let directSpec = specBrdf * (starTint * ndl * 1.65 * sunGlintMul * sunVis * envSunTransmittance() * csmShadow);
  let iblDiffBase = mix(skyAmbient * (0.34 + 0.28 * max(0.0, N.y)), envEvalSHDiffuse(N) * 0.92, clamp(envU.iblMeta.x * 0.85, 0.0, 0.85));
  let fIbl = f0 + (max(vec3<f32>(1.0 - rough), f0) - f0) * pow(1.0 - ndv, 4.2);
  let kD_ibl = (vec3<f32>(1.0) - fIbl) * (1.0 - clamp(metallic, 0.0, 1.0));
  let iblDiff = kD_ibl * albedo * iblDiffBase * pbrAO;
  let reflDir = reflect(-V, N);
  var iblEnv = envSampleSpecularIbl(reflDir, rough);
  if (isGlass) {
    // Grounded urban-horizon silhouette contrast makes skyscraper glass unmistakably mirror-reflective
    let skyHorGrad = mix(0.26, 1.24, smoothstep(-0.12, 0.18, reflDir.y));
    iblEnv = iblEnv * skyHorGrad;
  }
  let iblSpec = iblEnv * fIbl * reflBoost * mix(0.68, 1.0, pbrAO);
  let secC = envEvalSecondaryLights(N, V, rough, max(0.22, fIbl.g), metallic, 1.0);
  return iblDiff + directDiff * pbrAO + directSpec + iblSpec + albedo * pbrAO * secC.diff + secC.spec * sunGlintMul * 0.65;
}

// Select 1024px architectural facade layer per archetype (layers 0..6)
fn citySelectFacadeLayer(varId: u32, seedJ: f32) -> i32 {
  if (varId == 0u || varId == 2u || varId == 3u) { return 6; } // city_bio_organic
  if (varId == 1u) { return select(4, 0, seedJ > 0.62); }       // city_scifi_titanium / glass
  if (varId == 4u || varId == 7u || varId == 19u || varId == 20u) { return 0; } // city_glass_curtainwall
  if (varId == 5u) { return 2; }                                // city_brutalist_concrete
  if (varId == 6u || varId == 9u) { return 1; }                 // city_artdeco_stone
  if (varId == 8u) { return 3; }                                // city_residential_modern
  if (varId == 15u || varId == 16u || varId == 18u || varId == 21u || varId == 22u || varId == 23u) { return 5; } // city_industrial_steel
  return 0;
}

fn citySelectBaseLayer(varId: u32) -> i32 {
  if (varId == 0u || varId == 2u || varId == 3u) { return 6; }
  if (varId == 6u || varId == 9u) { return 1; }
  if (varId == 19u || varId == 20u) { return 9; }
  return 2;
}

var<private> g_cityGridIdx: u32 = 0u;

fn isNearActiveRoad(dir3D: vec3<f32>, padRad: f32, cityCount: u32) -> bool {
  let hdrInter = min(u32(max(0.0, settlement.roads[0].aAndWidth.x) + 0.5), MAX_ROAD_SEGMENTS - 1u);
  let hdrTotal = min(u32(max(0.0, settlement.roads[0].aAndWidth.y) + 0.5), MAX_ROAD_SEGMENTS - 1u);
  for (var ri: u32 = 1u; ri <= hdrInter; ri = ri + 1u) {
    let seg = settlement.roads[ri];
    let a = seg.aAndWidth.xyz;
    let b = seg.bAndType.xyz;
    let clearance = seg.aAndWidth.w * 1.15 + padRad;
    if (length(dir3D - (a + b) * 0.5) > length(b - a) * 0.5 + clearance) { continue; }
    if (distToRoadSegment(dir3D, a, b) < clearance) { return true; }
  }
  for (var ci: u32 = 0u; ci < cityCount; ci = ci + 1u) {
    let cp = settlement.cities[ci];
    let rOff = cityRoadOffset(cp);
    let rCnt = cityRoadCount(cp);
    if (rCnt > 0u && length(dir3D - cp.dirAndCore.xyz) < cp.radiiAndMeta.x * 1.45) {
      let rEnd = min(rOff + rCnt, hdrTotal + 1u);
      for (var lri: u32 = rOff; lri < rEnd; lri = lri + 1u) {
        let seg = settlement.roads[lri];
        let a = seg.aAndWidth.xyz;
        let b = seg.bAndType.xyz;
        let clearance = seg.aAndWidth.w * 1.15 + padRad;
        if (length(dir3D - (a + b) * 0.5) > length(b - a) * 0.5 + clearance) { continue; }
        if (distToRoadSegment(dir3D, a, b) < clearance) { return true; }
      }
    }
  }
  return false;
}

// Returns vec2(nearestCanalDistM, nearestCanalHalfWidthM); distM = 1e6 if none nearby.
fn nearestCanalInfo(dir3D: vec3<f32>, cityCount: u32) -> vec2<f32> {
  let R = max(u.anchorDir.w, 1000.0);
  let hdrTotal = min(u32(max(0.0, settlement.roads[0].aAndWidth.y) + 0.5), MAX_ROAD_SEGMENTS - 1u);
  var bestD: f32 = 1e6;
  var bestW: f32 = 0.0;
  for (var ci: u32 = 0u; ci < cityCount; ci = ci + 1u) {
    let cp = settlement.cities[ci];
    let rOff = cityRoadOffset(cp);
    let rCnt = cityRoadCount(cp);
    if (rCnt == 0u || length(dir3D - cp.dirAndCore.xyz) > cp.radiiAndMeta.x * 1.65) { continue; }
    let rEnd = min(rOff + rCnt, hdrTotal + 1u);
    for (var lri: u32 = rOff; lri < rEnd; lri = lri + 1u) {
      let seg = settlement.roads[lri];
      if (roadSegmentType(seg) != ROAD_TYPE_CANAL) { continue; }
      let a = seg.aAndWidth.xyz;
      let b = seg.bAndType.xyz;
      let wRad = seg.aAndWidth.w;
      if (length(dir3D - (a + b) * 0.5) > length(b - a) * 0.5 + wRad + 80.0 / R) { continue; }
      let dM = distToRoadSegment(dir3D, a, b) * R;
      if (dM < bestD) {
        bestD = dM;
        bestW = wRad * R;
      }
    }
  }
  return vec2<f32>(bestD, bestW);
}

fn findClipmapRing(posE: f32, posN: f32) -> vec3<f32> {
  for (var L: u32 = 0u; L < 7u; L = L + 1u) {
    let rMeta = ringMeta[L];
    let cs = rMeta.originCellSkirt.z;
    let dx = posE - rMeta.originCellSkirt.x;
    let dz = posN - rMeta.originCellSkirt.y;
    let half = 31.0 * cs;
    if (abs(dx) <= half && abs(dz) <= half) {
      return vec3<f32>(f32(L), dx / cs + 33.0, dz / cs + 33.0);
    }
  }
  return vec3<f32>(-1.0, 0.0, 0.0);
}

// Camera-invariant macro slope sampled from a fixed coarse clipmap ring (Ring 3 or 4),
// eliminating building pop-in/out when moving across fine clipmap ring boundaries.
fn sampleCoarseRingSlope(posE: f32, posN: f32, fallbackSlope: f32) -> f32 {
  for (var L: u32 = 3u; L <= 4u; L = L + 1u) {
    let rMeta = ringMeta[L];
    let cs = rMeta.originCellSkirt.z;
    let dx = posE - rMeta.originCellSkirt.x;
    let dz = posN - rMeta.originCellSkirt.y;
    let half = 31.0 * cs;
    if (abs(dx) <= half && abs(dz) <= half) {
      let fuv = vec2<f32>(dx / cs + 33.0, dz / cs + 33.0);
      let rb = L * 4489u;
      let ix0 = clamp(u32(floor(fuv.x)), 0u, 65u);
      let iz0 = clamp(u32(floor(fuv.y)), 0u, 65u);
      let fx = fract(fuv.x);
      let fz = fract(fuv.y);
      let i00 = rb + iz0 * 67u + ix0;
      return mix(
        mix(bakedNormals[i00].w, bakedNormals[i00 + 1u].w, fx),
        mix(bakedNormals[i00 + 67u].w, bakedNormals[i00 + 68u].w, fx),
        fz
      );
    }
  }
  return fallbackSlope;
}

// Exact shared constants matching `terrainDomeContainment.ts`
const DOME_BASE_Y_OFFSET_NORM: f32 = -0.04;
const DOME_LOD_CHORD_FACTOR: f32 = 0.92;
const DOME_HEIGHT_SAFETY_SCALE: f32 = 0.90;
const DOME_CLEARANCE_M: f32 = 16.0;
const DOME_MIN_BUILDING_H_M: f32 = 7.5;
const BLDG_MAX_Y_NORM: f32 = 1.05;
const BLDG_CORNER_RADIUS_FACTOR: f32 = 0.78;
const DOME_MAIN_H_RATIO: f32 = 0.50;
const DOME_MAIN_H_MIN_M: f32 = 155.0;
const DOME_SUB_H_RATIO: f32 = 0.48;
const DOME_MIN_SEPARATION_M: f32 = 28.0;

fn cityCenterLocalEN(cp: CityPoint, R: f32) -> vec2<f32> {
  let diffDir = cp.dirAndCore.xyz - u.anchorDir.xyz;
  return vec2<f32>(dot(diffDir, u.east.xyz) * R, dot(diffDir, u.north.xyz) * R);
}

// Non-recursive main dome radius guaranteed not to overlap earlier domed cities `0..ci-1`.
fn resolveCityMainDomeRadius(ci: u32, R: f32) -> f32 {
  let cp = settlement.cities[ci];
  if ((cityPointFlags(cp) & CITY_FLAG_DOMED) == 0u) {
    return 0.0;
  }
  let cEN = cityCenterLocalEN(cp, R);
  var domeR = clamp(cp.dirAndCore.w * R * 1.10, 220.0, 580.0);
  for (var cj: u32 = 0u; cj < ci; cj = cj + 1u) {
    let other = settlement.cities[cj];
    if ((cityPointFlags(other) & CITY_FLAG_DOMED) == 0u) { continue; }
    let oEN = cityCenterLocalEN(other, R);
    let otherR = clamp(other.dirAndCore.w * R * 1.10, 220.0, 580.0);
    let d = length(cEN - oEN);
    if (d < domeR + otherR + DOME_MIN_SEPARATION_M) {
      domeR = min(domeR, d - otherR - DOME_MIN_SEPARATION_M);
    }
  }
  if (domeR < 110.0) {
    return 0.0;
  }
  return domeR;
}

// Checks whether a candidate dome overlaps any city main dome (`0..maxCityIdx-1`), excluding `skipCityIdx`.
fn isDomeCenterClearOfEarlierMainDomes(
  posE: f32,
  posN: f32,
  candR: f32,
  skipCityIdx: u32,
  maxCityIdx: u32,
  R: f32
) -> bool {
  let p = vec2<f32>(posE, posN);
  for (var cj: u32 = 0u; cj < maxCityIdx; cj = cj + 1u) {
    if (cj == skipCityIdx) { continue; }
    let other = settlement.cities[cj];
    if ((cityPointFlags(other) & CITY_FLAG_DOMED) == 0u) { continue; }
    let otherR = clamp(other.dirAndCore.w * R * 1.10, 220.0, 580.0);
    let oEN = cityCenterLocalEN(other, R);
    if (length(p - oEN) < candR + otherR + DOME_MIN_SEPARATION_M) {
      return false;
    }
  }
  return true;
}

// Checks whether a satellite dome `(sE, sN, subR)` for `(ci, k)` clears all main domes, Spaceport, & earlier satellites.
fn isSatelliteDomeClear(
  sE: f32,
  sN: f32,
  subR: f32,
  ci: u32,
  k: u32,
  cityCount: u32,
  R: f32
) -> bool {
  let cp = settlement.cities[ci];
  let spPos = cp.spaceport.xyz;
  let spR = cp.spaceport.w;
  let sDir = normalize(u.anchorDir.xyz + (u.east.xyz * sE + u.north.xyz * sN) / R);
  if (spR > 0.0001 && length(sDir - spPos) < spR * 1.65 + (subR + 24.0) / R) {
    return false;
  }
  if (!isDomeCenterClearOfEarlierMainDomes(sE, sN, subR, ci, cityCount, R)) {
    return false;
  }
  let sEN = vec2<f32>(sE, sN);
  // Avoid overlapping earlier satellite domes from earlier cities `cj < ci` or earlier `pk < k`
  for (var cj: u32 = 0u; cj <= ci; cj = cj + 1u) {
    let ocp = settlement.cities[cj];
    if ((cityPointFlags(ocp) & CITY_FLAG_DOMED) == 0u) { continue; }
    let oDomeR = resolveCityMainDomeRadius(cj, R);
    if (oDomeR <= 0.0) { continue; }
    let oSubR = clamp(oDomeR * 0.36, 95.0, 190.0);
    let oEN = cityCenterLocalEN(ocp, R);
    let maxK = select(2u, k, cj == ci);
    for (var pk: u32 = 0u; pk < maxK; pk = pk + 1u) {
      let ang = ocp.radiiAndMeta.y * 6.2831853 + f32(pk) * 2.399963 + 0.7;
      let pEN = oEN + vec2<f32>(cos(ang), sin(ang)) * oDomeR * 1.48;
      if (length(sEN - pEN) < subR + oSubR + DOME_MIN_SEPARATION_M) {
        return false;
      }
    }
  }
  return true;
}

// Returns vec2(baseY, validFlag) identical between `cs_place_domes` and `clampBuildingHeightToDomes`
fn evalDomeCenterBaseY(domeE: f32, domeN: f32, cFlags: u32, R: f32) -> vec2<f32> {
  let curDrop = (domeE * domeE + domeN * domeN) * (0.5 / R);
  if (u.colonyColor.w >= 1.5 && u.flags.w > 0.5) {
    return vec2<f32>(240.0 - curDrop, 1.0);
  }
  if ((cFlags & CITY_FLAG_FLOATING) != 0u) {
    return vec2<f32>(3.0 - curDrop, 1.0);
  }
  let ringRes = findClipmapRing(domeE, domeN);
  if (ringRes.x < 0.0) {
    return vec2<f32>(0.0, 0.0);
  }
  let rb = u32(ringRes.x) * 4489u;
  let ix = clamp(u32(floor(ringRes.y)), 0u, 65u);
  let iz = clamp(u32(floor(ringRes.z)), 0u, 65u);
  return vec2<f32>(bakedSamples[rb + iz * 67u + ix].w, 1.0);
}

// Computes safe max world-Y ceiling under one hemi-ellipsoidal dome shell (1e9 if outside)
fn evalSingleDomeCeilingY(
  posE: f32,
  posN: f32,
  footM: f32,
  domeE: f32,
  domeN: f32,
  domeBaseY: f32,
  domeR: f32,
  domeH: f32
) -> f32 {
  let cornerR = footM * BLDG_CORNER_RADIUS_FACTOR;
  let dVal = length(vec2<f32>(posE - domeE, posN - domeN));
  if (dVal >= domeR + cornerR) {
    return 1e9;
  }
  let rEff = (dVal + cornerR) / DOME_LOD_CHORD_FACTOR;
  if (rEff >= domeR) {
    return domeBaseY - 1000.0;
  }
  let uR = rEff / domeR;
  let domeCurve = sqrt(max(0.0, 1.0 - uR * uR));
  let safeH = domeH * DOME_HEIGHT_SAFETY_SCALE;
  return domeBaseY + (DOME_BASE_Y_OFFSET_NORM + domeCurve) * safeH - DOME_CLEARANCE_M;
}

// Clamps desired building height against EVERY overlapping domed city main & satellite shell.
// Returns 0.0 when a building cannot fit safely inside the rim skirt.
fn clampBuildingHeightToDomes(
  posE: f32,
  posN: f32,
  bldgBaseY: f32,
  footM: f32,
  desiredH: f32
) -> f32 {
  let cityCount = min(u32(max(0.0, u.colonyMeta.w) + 0.5), MAX_COLONY_CITIES);
  if (cityCount == 0u) {
    return desiredH;
  }
  let R = max(u.anchorDir.w, 1000.0);
  let camE = ringMeta[0].originCellSkirt.x;
  let camN = ringMeta[0].originCellSkirt.y;
  var minCeilY: f32 = 1e9;
  var overlapped: bool = false;

  for (var ci: u32 = 0u; ci < cityCount; ci = ci + 1u) {
    let cp = settlement.cities[ci];
    let cFlags = cityPointFlags(cp);
    if ((cFlags & CITY_FLAG_DOMED) == 0u) { continue; }
    let cEN = cityCenterLocalEN(cp, R);
    let cE = cEN.x;
    let cN = cEN.y;
    if (length(vec2<f32>(cE - camE, cN - camN)) > 1650.0) { continue; }

    let domeR = resolveCityMainDomeRadius(ci, R);
    if (domeR <= 0.0) { continue; }
    let baseRes = evalDomeCenterBaseY(cE, cN, cFlags, R);
    if (baseRes.y < 0.5) { continue; }
    let baseY = baseRes.x;
    let domeH = max(DOME_MAIN_H_MIN_M, domeR * DOME_MAIN_H_RATIO);

    let mainCeil = evalSingleDomeCeilingY(posE, posN, footM, cE, cN, baseY - 2.5, domeR, domeH);
    if (mainCeil < 1e8) {
      overlapped = true;
      minCeilY = min(minCeilY, mainCeil);
    }

    let subR = clamp(domeR * 0.36, 95.0, 190.0);
    let subH = domeH * DOME_SUB_H_RATIO;
    for (var k: u32 = 0u; k < 2u; k = k + 1u) {
      let ang = cp.radiiAndMeta.y * 6.2831853 + f32(k) * 2.399963 + 0.7;
      let sE = cE + cos(ang) * domeR * 1.48;
      let sN = cN + sin(ang) * domeR * 1.48;
      if (!isSatelliteDomeClear(sE, sN, subR, ci, k, cityCount, R)) { continue; }
      let sBaseRes = evalDomeCenterBaseY(sE, sN, cFlags, R);
      if (sBaseRes.y < 0.5) { continue; }
      let sCeil = evalSingleDomeCeilingY(posE, posN, footM, sE, sN, sBaseRes.x - 2.0, subR, subH);
      if (sCeil < 1e8) {
        overlapped = true;
        minCeilY = min(minCeilY, sCeil);
      }
    }
  }

  if (!overlapped) {
    return desiredH;
  }
  let maxAllowedH = (minCeilY - bldgBaseY) / BLDG_MAX_Y_NORM;
  if (maxAllowedH < DOME_MIN_BUILDING_H_M) {
    return 0.0;
  }
  return min(desiredH, maxAllowedH);
}

fn emitCityInst(variantId: u32, posE: f32, baseY: f32, posN: f32, bldgH: f32, footM: f32, yaw: f32, seedJ: f32) {
  var safeH = bldgH;
  if (variantId != 23u && variantId != 19u) {
    safeH = clampBuildingHeightToDomes(posE, posN, baseY, footM, bldgH);
    if (safeH <= 0.0) {
      return;
    }
  }
  let slot = atomicAdd(&cityIndirectArgs[variantId * 5u + 1u], 1u);
  if (slot >= CITY_MAX_PER_VAR) {
    return;
  }
  atomicAdd(&cityIndirectArgs[(CITY_VARIANT_COUNT + variantId) * 5u + 1u], 1u);
  var inst: CityInstance;
  inst.posAndHeight = vec4<f32>(posE, baseY, posN, safeH);
  inst.scaleYawSeedVar = vec4<f32>(footM, yaw, seedJ, f32(variantId) + 1.0);
  cityPlaceOut[variantId * CITY_MAX_PER_VAR + slot] = inst;
  // Record building/rural-prop occupancy for exact tree/shrub/rock clearance (skip giant skirts)
  if (variantId != 23u) {
    let prev = cityFootprintGrid[g_cityGridIdx];
    let radM = footM * 0.65 + 4.0;
    cityFootprintGrid[g_cityGridIdx] = vec4<f32>(posE, posN, max(prev.z, radM), 1.0);
  }
}

@compute @workgroup_size(8, 8, 1)
fn cs_place_cities(@builtin(global_invocation_id) gid: vec3<u32>) {
  if (gid.x >= 160u || gid.y >= 160u) {
    return;
  }
  g_cityGridIdx = gid.y * 160u + gid.x;
  cityFootprintGrid[g_cityGridIdx] = vec4<f32>(0.0);

  let cityCount = min(u32(max(0.0, u.colonyMeta.w) + 0.5), MAX_COLONY_CITIES);
  let floatingMode = u.colonyColor.w;
  if (
    u.colonyMeta.x <= 0.01 ||
    u.flags.z >= 0.5 ||
    (u.flags.w >= 0.5 && floatingMode < 1.5)
  ) {
    return;
  }

  // Spawn ONE massive hero Spaceport megastructure building per city spaceport site (not a grid biome).
  if (gid.x == 0u && gid.y == 0u) {
    let Rsp = max(u.anchorDir.w, 1000.0);
    let camE = ringMeta[0].originCellSkirt.x;
    let camN = ringMeta[0].originCellSkirt.y;
    let spTech = clamp(u.colonyStyle.y, 0.0, 1.0);
    for (var sci: u32 = 0u; sci < cityCount; sci = sci + 1u) {
      let scp = settlement.cities[sci];
      if (scp.spaceport.w <= 0.00005) { continue; }
      let sDiff = scp.spaceport.xyz - u.anchorDir.xyz;
      var sPosE = dot(sDiff, u.east.xyz) * Rsp;
      var sPosN = dot(sDiff, u.north.xyz) * Rsp;
      let sFootM = mix(195.0, 260.0, spTech);
      let sHeightM = mix(115.0, 195.0, spTech);
      let spRadM = sFootM * BLDG_CORNER_RADIUS_FACTOR;

      // Push Spaceport radially outside every active domed city's main dome & satellite domes
      for (var dci: u32 = 0u; dci < cityCount; dci = dci + 1u) {
        let dcp = settlement.cities[dci];
        let dDomeR = resolveCityMainDomeRadius(dci, Rsp);
        if (dDomeR <= 0.0) { continue; }
        let dEN = cityCenterLocalEN(dcp, Rsp);
        let dVec = vec2<f32>(sPosE - dEN.x, sPosN - dEN.y);
        let dLen = length(dVec);
        let minSep = dDomeR + spRadM + 24.0;
        if (dLen < minSep) {
          let pushDir = select(vec2<f32>(1.0, 0.0), dVec / max(dLen, 1e-4), dLen > 1.0);
          sPosE = dEN.x + pushDir.x * (dDomeR + spRadM + 28.0);
          sPosN = dEN.y + pushDir.y * (dDomeR + spRadM + 28.0);
        }
        let dSubR = clamp(dDomeR * 0.36, 95.0, 190.0);
        for (var dk: u32 = 0u; dk < 2u; dk = dk + 1u) {
          let ang = dcp.radiiAndMeta.y * 6.2831853 + f32(dk) * 2.399963 + 0.7;
          let sdEN = dEN + vec2<f32>(cos(ang), sin(ang)) * dDomeR * 1.48;
          if (!isSatelliteDomeClear(sdEN.x, sdEN.y, dSubR, dci, dk, cityCount, Rsp)) { continue; }
          let sv = vec2<f32>(sPosE - sdEN.x, sPosN - sdEN.y);
          let sl = length(sv);
          if (sl < dSubR + spRadM + 24.0) {
            let pDir = select(vec2<f32>(1.0, 0.0), sv / max(sl, 1e-4), sl > 1.0);
            sPosE = sdEN.x + pDir.x * (dSubR + spRadM + 28.0);
            sPosN = sdEN.y + pDir.y * (dSubR + spRadM + 28.0);
          }
        }
      }
      // Verify pushed-out Spaceport does not intersect ANY main dome before emitting
      var spClearOfDomes = true;
      for (var dci2: u32 = 0u; dci2 < cityCount; dci2 = dci2 + 1u) {
        let dDomeR2 = resolveCityMainDomeRadius(dci2, Rsp);
        if (dDomeR2 <= 0.0) { continue; }
        let dEN2 = cityCenterLocalEN(settlement.cities[dci2], Rsp);
        if (length(vec2<f32>(sPosE - dEN2.x, sPosN - dEN2.y)) < dDomeR2 + spRadM + 12.0) {
          spClearOfDomes = false;
        }
      }
      if (!spClearOfDomes) { continue; }
      if (length(vec2<f32>(sPosE - camE, sPosN - camN)) > CITY_SCATTER_RADIUS_M) { continue; }
      let sRing = findClipmapRing(sPosE, sPosN);
      if (sRing.x < 0.0) { continue; }
      let srb = u32(sRing.x) * 4489u;
      let six = clamp(u32(floor(sRing.y)), 0u, 65u);
      let siz = clamp(u32(floor(sRing.z)), 0u, 65u);
      let sCurDrop = (sPosE * sPosE + sPosN * sPosN) * (0.5 / Rsp);
      let sFlags = cityPointFlags(scp);
      let sFloat = (sFlags & CITY_FLAG_FLOATING) != 0u;
      let sSample = bakedSamples[srb + siz * 67u + six];
      let sSlope = bakedNormals[srb + siz * 67u + six].w;
      // Sample 4 cardinal perimeter corners (±90m) so the Spaceport retaining skirt seats solidly into slopes
      var minCornerH = sSample.w;
      var sumCornerH = sSample.w;
      var cornerCount: f32 = 1.0;
      let pOffs = array<vec2<f32>, 4>(
        vec2<f32>(90.0, 0.0), vec2<f32>(-90.0, 0.0),
        vec2<f32>(0.0, 90.0), vec2<f32>(0.0, -90.0)
      );
      for (var pk: u32 = 0u; pk < 4u; pk = pk + 1u) {
        let pRing = findClipmapRing(sPosE + pOffs[pk].x, sPosN + pOffs[pk].y);
        if (pRing.x >= 0.0) {
          let prb = u32(pRing.x) * 4489u;
          let pix = clamp(u32(floor(pRing.y)), 0u, 65u);
          let piz = clamp(u32(floor(pRing.z)), 0u, 65u);
          let pH = bakedSamples[prb + piz * 67u + pix].w;
          minCornerH = min(minCornerH, pH);
          sumCornerH = sumCornerH + pH;
          cornerCount = cornerCount + 1.0;
        }
      }
      let avgCornerH = sumCornerH / cornerCount;
      let groundedH = min(sSample.w, mix(minCornerH, avgCornerH, 0.55) + 4.0);
      let sBaseY = select(groundedH, select(3.0 - sCurDrop, 240.0 - sCurDrop, floatingMode >= 1.5), sFloat);
      let sSinkM = select(max(3.0, sSlope * 28.0), 0.0, sFloat || floatingMode >= 1.5);
      let sYaw = scp.radiiAndMeta.y * 6.2831853;
      emitCityInst(19u, sPosE, sBaseY - sSinkM, sPosN, sHeightM, sFootM, sYaw, scp.radiiAndMeta.y);
    }
  }

  let CELL_M: f32 = 20.0;
  let ad = u.anchorDir.xyz;
  let absA = abs(ad);
  let camE0 = ringMeta[0].originCellSkirt.x;
  let camN0 = ringMeta[0].originCellSkirt.y;
  let camDelta = camE0 * u.east.xyz + camN0 * u.north.xyz;
  let c0 = splitPlanetCell(u.anchorCell.xyz, u.anchorFrac.xyz, camDelta, 0u);

  var rawA: f32 = 0.0;
  var rawB: f32 = 0.0;
  var cellAInt: i32 = 0;
  var cellBInt: i32 = 0;
  var faceId: i32 = 0;
  if (absA.y >= absA.x && absA.y >= absA.z) {
    cellAInt = c0.cell.x; cellBInt = c0.cell.z;
    rawA = c0.frac.x; rawB = c0.frac.z;
    faceId = select(0, 1, ad.y < 0.0);
  } else if (absA.x >= absA.z) {
    cellAInt = c0.cell.y; cellBInt = c0.cell.z;
    rawA = c0.frac.y; rawB = c0.frac.z;
    faceId = select(2, 3, ad.x < 0.0);
  } else {
    cellAInt = c0.cell.x; cellBInt = c0.cell.y;
    rawA = c0.frac.x; rawB = c0.frac.y;
    faceId = select(4, 5, ad.z < 0.0);
  }

  let blockA0 = cityFloorDivI32(cellAInt, 20);
  let blockB0 = cityFloorDivI32(cellBInt, 20);
  let fracA0 = (f32(cityPosModI32(cellAInt, 20)) + rawA) / CELL_M;
  let fracB0 = (f32(cityPosModI32(cellBInt, 20)) + rawB) / CELL_M;

  let relA = i32(gid.x) - 80;
  let relB = i32(gid.y) - 80;
  let ce = blockA0 + relA;
  let cn = blockB0 + relB;
  let seed = u.planet.planetSeed;
  let h = hash3vec(ce, cn, faceId, seed + 55103u);
  let hExtra = hash3f(ce, cn, faceId + 9, seed + 56207u);

  let offA = (f32(relA) + 0.5 - fracA0) * CELL_M;
  let offB = (f32(relB) + 0.5 - fracB0) * CELL_M;

  var offsetVec: vec3<f32>;
  if (faceId <= 1) {
    offsetVec = vec3<f32>(offA, -(offA * ad.x + offB * ad.z) / ad.y, offB);
  } else if (faceId <= 3) {
    offsetVec = vec3<f32>(-(offA * ad.y + offB * ad.z) / ad.x, offA, offB);
  } else {
    offsetVec = vec3<f32>(offA, offB, -(offA * ad.x + offB * ad.y) / ad.z);
  }

  let localOffE = dot(offsetVec, u.east.xyz);
  let localOffN = dot(offsetVec, u.north.xyz);
  if (length(vec2<f32>(localOffE, localOffN)) > CITY_SCATTER_RADIUS_M) {
    return;
  }

  let posE = camE0 + localOffE;
  let posN = camN0 + localOffN;
  let ringRes = findClipmapRing(posE, posN);
  if (ringRes.x < 0.0) {
    return;
  }

  let ringBase = u32(ringRes.x) * 4489u;
  let ix0 = clamp(u32(floor(ringRes.y)), 0u, 65u);
  let iz0 = clamp(u32(floor(ringRes.z)), 0u, 65u);
  let fx = fract(ringRes.y);
  let fz = fract(ringRes.z);
  let i00 = ringBase + iz0 * 67u + ix0;
  let i10 = i00 + 1u;
  let i01 = i00 + 67u;
  let i11 = i01 + 1u;

  let smp = mix(mix(bakedSamples[i00], bakedSamples[i10], fx), mix(bakedSamples[i01], bakedSamples[i11], fx), fz);
  let lf = mix(mix(bakedLandforms[i00], bakedLandforms[i10], fx), mix(bakedLandforms[i01], bakedLandforms[i11], fx), fz);
  let slope = mix(mix(bakedNormals[i00].w, bakedNormals[i10].w, fx), mix(bakedNormals[i01].w, bakedNormals[i11].w, fx), fz);
  let coarseSlope = sampleCoarseRingSlope(posE, posN, slope);
  let sinkSlope = max(slope, coarseSlope);

  let invR = 1.0 / max(u.anchorDir.w, 1000.0);
  let dir3D = normalize(ad + (u.east.xyz * posE + u.north.xyz * posN) * invR);
  let heightM = smp.w;
  let curDrop = (posE * posE + posN * posN) * (0.5 * invR);
  let trueGroundM = heightM + curDrop;
  let hasOcean = u.flags.y > 0.5 && u.planet.seaLevel > 0.001;
  let hasFreeze = step(1.0, u.sunDir.w) * (1.0 - u.flags.z);
  let isIce = (hasFreeze > 0.5) && (smp.y <= u.sunDir.w + 8.0);
  let altNorm = clamp((smp.x - u.planet.seaLevel) / max(0.01, 1.0 - u.planet.seaLevel), 0.0, 1.0);
  let techLevel = clamp(u.colonyStyle.y, 0.0, 1.0);
  let archStyleId = min(9u, u32(max(0.0, u.colonyStyle.x) + 0.5));
  let mineDensity = clamp(u.colonyStyle.z, 0.0, 1.0);
  let indBias = clamp(u.colonyStyle.w, 0.0, 1.0);

  // Evaluate city districts & urban masks
  var bestCore: f32 = 0.0;
  var bestSuburb: f32 = 0.0;
  var bestSp: f32 = 0.0;
  var bestSpClr: f32 = 0.0;
  var bestOp: f32 = 0.0;
  var hitFloat = false;
  var hitDomed = false;
  var hitCityIdx: u32 = 0u;
  for (var ci: u32 = 0u; ci < cityCount; ci = ci + 1u) {
    let cp = settlement.cities[ci];
    let cFlags = cityPointFlags(cp);
    let cFloat = (cFlags & CITY_FLAG_FLOATING) != 0u;
    let cDomed = (cFlags & CITY_FLAG_DOMED) != 0u;
    let dOut = evalCityDistricts(dir3D, cp);
    if (dOut.x > bestSp) {
      bestSp = dOut.x;
      hitFloat = cFloat;
      hitDomed = cDomed;
    }
    bestSpClr = max(bestSpClr, dOut.y);
    if (dOut.z > bestOp) {
      bestOp = dOut.z;
      hitFloat = cFloat;
    }
    let csmp = evalCityPoint(dir3D, cp, ci, seed);
    if (csmp.y > bestCore) {
      bestCore = csmp.y;
      hitFloat = cFloat;
      hitDomed = cDomed;
      hitCityIdx = ci;
    }
    if (csmp.z > bestSuburb) {
      bestSuburb = csmp.z;
      if (bestCore <= 0.35) {
        hitFloat = cFloat;
        hitDomed = cDomed;
        hitCityIdx = ci;
      }
    }
  }
  bestSuburb = bestSuburb * (1.0 - bestSpClr * 0.92);

  let roadBlocked = isNearActiveRoad(dir3D, 16.0 * invR, cityCount);
  let canalInfo = nearestCanalInfo(dir3D, cityCount);
  let inCanalWater = canalInfo.x < canalInfo.y + 4.0;
  let onCanalBank = (canalInfo.x >= canalInfo.y + 5.0) && (canalInfo.x <= canalInfo.y + 28.0);
  let baseYaw = f32(u32(h.y * 4.0) & 3u) * 1.5707963;

  // 1) SPACEPORT CLEARANCE (single massive Variant 19 megastructure spawned on gid == (0,0))
  if (bestSp > 0.15 || bestSpClr > 0.25) {
    return;
  }

  // Strictly keep all buildings & props out of generated canal water channels
  if (inCanalWater) {
    return;
  }

  // 2) OCEAN PORT BUILDINGS — strictly on coastal seashore OR generated canal banks (never a biome blob)
  let onSeashorePort = bestOp > 0.20 && !isIce && lf.x < 0.08 && (hitFloat || (hasOcean && trueGroundM >= -16.0 && trueGroundM <= 12.0));
  let onCanalPort = onCanalBank && !isIce && lf.x < 0.08 && hasOcean && trueGroundM > 0.4 && altNorm < 0.16 && coarseSlope < 0.14;
  if (onSeashorePort) {
    if (hitFloat || (hasOcean && trueGroundM <= 1.2 && trueGroundM >= -16.0)) {
      if (hExtra < 0.34) {
        emitCityInst(22u, posE, -curDrop + 0.8, posN, mix(22.0, 34.0, h.z), 20.0, baseYaw, h.z);
      }
      return;
    } else if (trueGroundM > 0.4 && trueGroundM <= 12.0 && coarseSlope < 0.14 && hExtra < 0.42 && !roadBlocked) {
      let sink = max(1.0, sinkSlope * 14.0);
      emitCityInst(21u, posE, heightM - sink, posN, mix(12.0, 20.0, h.z), 20.0, baseYaw, h.z);
      return;
    }
  } else if (onCanalPort && !roadBlocked && hExtra < 0.46) {
    let sink = max(1.0, sinkSlope * 14.0);
    if (h.x < 0.58) {
      emitCityInst(21u, posE, heightM - sink, posN, mix(12.0, 20.0, h.z), 18.0, baseYaw, h.z);
    } else {
      emitCityInst(22u, posE, heightM - sink * 0.5, posN, mix(20.0, 30.0, h.z), 16.0, baseYaw, h.z);
    }
    return;
  }

  // 3) DOWNTOWN & SUBURBS
  if (bestCore > 0.35 || bestSuburb > 0.14) {
    if (roadBlocked) { return; }
    if (lf.x >= 0.08) { return; }

    // Keep domed cities strictly enclosed inside their resolved non-overlapping main dome or satellite domes
    if (hitDomed && !hitFloat && floatingMode < 1.5) {
      let dcp = settlement.cities[hitCityIdx];
      let dR = 1.0 / invR;
      let dMainR = resolveCityMainDomeRadius(hitCityIdx, dR);
      if (dMainR <= 0.0) { return; }
      let dSubR = clamp(dMainR * 0.36, 95.0, 190.0);
      let cEN = cityCenterLocalEN(dcp, dR);
      var inAnyDome = length(vec2<f32>(posE - cEN.x, posN - cEN.y)) < dMainR * 0.86;
      if (!inAnyDome) {
        for (var dk: u32 = 0u; dk < 2u; dk = dk + 1u) {
          let sAng = dcp.radiiAndMeta.y * 6.2831853 + f32(dk) * 2.399963 + 0.7;
          let sE = cEN.x + cos(sAng) * dMainR * 1.48;
          let sN = cEN.y + sin(sAng) * dMainR * 1.48;
          if (!isSatelliteDomeClear(sE, sN, dSubR, hitCityIdx, dk, cityCount, dR)) { continue; }
          if (length(vec2<f32>(posE - sE, posN - sN)) < dSubR * 0.84) {
            inAnyDome = true;
          }
        }
      }
      if (!inAnyDome) { return; }
    }

    let isDt = bestCore > 0.35;
    var baseY = heightM;
    var sinkM = max(1.0, sinkSlope * 14.0);
    if (floatingMode >= 1.5) {
      baseY = 240.0 - curDrop;
      sinkM = 0.0;
    } else if (hitFloat) {
      if (isIce) { return; }
      baseY = 3.0 - curDrop;
      sinkM = 0.0;
    } else {
      if (hasOcean && trueGroundM <= 1.5) { return; }
      if (!hitDomed && isIce) { return; }
      if (isDt && coarseSlope >= 0.18) { return; }
      if (!isDt && coarseSlope >= 0.24) { return; }
    }

    // Floating buoyant octagonal platform skirts beneath clusters
    if (hitFloat && (cityPosModI32(ce, 3) == 1) && (cityPosModI32(cn, 3) == 1)) {
      emitCityInst(23u, posE, baseY - 0.8, posN, 8.0, 44.0, 0.0, h.z);
    }

    let keepProb = select(0.42, 0.88, isDt);
    if (hExtra > keepProb) { return; }

    let isIndPick = h.x < indBias * select(0.45, 0.32, isDt);
    var varId: u32 = archStyleId;
    // Cohesive district skyline variety for general human/interchangeable styles (5..9)
    if (archStyleId >= 5u) {
      let baseG = archStyleId - 5u;
      if (hExtra < keepProb * 0.50) { varId = archStyleId; }
      else if (hExtra < keepProb * 0.75) { varId = 5u + ((baseG + 2u) % 5u); }
      else if (hExtra < keepProb * 0.90) { varId = 5u + ((baseG + 3u) % 5u); }
      else { varId = 5u + ((baseG + 1u) % 5u); }
    }
    if (isIndPick) {
      varId = select(16u, 18u, h.y > 0.5);
    } else if (!isDt && h.x > 0.84) {
      varId = select(12u, 21u, h.y > 0.5);
    }

    let techScale = mix(1.0, select(1.35, 2.20, isDt), techLevel);
    let footM = select(mix(13.0, 17.5, h.y), mix(15.5, 19.5, h.y), isDt);
    var bldgH: f32 = 14.0;
    if (isDt) {
      // Taper skyline peak smoothly at city.pos into Suburbs
      let taper = pow(clamp(bestCore, 0.35, 1.0), 1.5);
      bldgH = mix(36.0, 118.0, h.z) * taper * techScale;
    } else {
      bldgH = mix(9.5, 22.0, h.z) * techScale;
    }
    if (varId == 21u || varId == 16u || varId == 18u) {
      bldgH = min(bldgH, select(26.0, 32.0, varId == 18u) * mix(1.0, 1.25, techLevel));
    }
    if (!hitFloat && floatingMode < 1.5) {
      sinkM = max(1.0, sinkSlope * footM * 0.72);
    }
    emitCityInst(varId, posE, baseY - sinkM, posN, bldgH, footM, baseYaw, h.z);
    return;
  }

  // Rural areas require dry non-lava land clear of inter-city highways
  if (floatingMode >= 0.5 || (hasOcean && trueGroundM <= 1.2) || lf.x >= 0.08 || roadBlocked) {
    return;
  }

  // 4) RURAL EXTRACTION / MINE (ignores temp & moisture!)
  let mineSc = evalMineSuitability(dir3D, altNorm, coarseSlope, mineDensity, seed);
  if (mineSc > 0.34 && coarseSlope < 0.30) {
    let keepM = mix(0.06, 0.24, smoothstep(0.34, 0.68, mineSc));
    if (hExtra > keepM) { return; }
    var mVar: u32 = 15u + min(3u, u32(h.x * 4.0));
    let footM = mix(14.0, 22.0, h.y);
    var mH = mix(11.0, 28.0, h.z);
    if (mVar == 15u) { mH = mix(22.0, 38.0, h.z); }
    else if (mVar == 17u) { mH = mix(8.0, 16.0, h.z); }
    let sinkM = max(1.0, sinkSlope * footM * 0.72);
    emitCityInst(mVar, posE, heightM - sinkM, posN, mH, footM, h.z * 6.2831853, h.z);
    return;
  }

  // 5) RURAL SOLAR ARRAYS (synthetic/cybernetic) OR RURAL AGRICULTURE (organic)
  let agriIntensity = max(0.0, u.tileRelCam.w);
  let solarIntensity = max(0.0, -u.tileRelCam.w);
  if (!isIce && coarseSlope < 0.20 && altNorm <= 0.48 && solarIntensity > 0.01) {
    let solarSc = evalSolarSuitability(dir3D, smp.y, u.sunDir.w, smp.z, solarIntensity, seed);
    if (solarSc > 0.34) {
      let keepS = mix(0.12, 0.38, smoothstep(0.34, 0.68, solarSc));
      if (hExtra > keepS) { return; }
      var sVar: u32 = 24u;
      var sYaw: f32 = 0.0; // aligned sun-tracking PV rows
      var footM: f32 = mix(14.0, 18.0, h.y);
      var sH: f32 = mix(5.5, 8.5, h.z);
      if (h.x < 0.55) {
        sVar = 24u; // tilted photovoltaic panel racks
      } else if (h.x < 0.69) {
        sVar = 25u; // heliostat ring + central thermal power tower
        footM = mix(20.0, 26.0, h.y);
        sH = mix(26.0, 44.0, h.z);
        sYaw = h.z * 6.2831853;
      } else if (h.x < 0.83) {
        sVar = 26u; // substation box & transformer yard
        footM = mix(13.0, 17.0, h.y);
        sH = mix(8.0, 13.0, h.z);
        sYaw = baseYaw;
      } else {
        sVar = 27u; // modular grid battery bank
        footM = mix(14.0, 18.0, h.y);
        sH = mix(7.0, 11.0, h.z);
        sYaw = baseYaw;
      }
      let sinkM = max(1.0, sinkSlope * footM * 0.72);
      emitCityInst(sVar, posE, heightM - sinkM, posN, sH, footM, sYaw, h.z);
    }
  } else if (!isIce && coarseSlope < 0.20 && altNorm <= 0.48 && agriIntensity > 0.01) {
    let agriSc = evalAgriSuitability(dir3D, smp.y, u.sunDir.w, smp.z, agriIntensity, seed);
    if (agriSc > 0.34) {
      let vFreq = clamp(u.anchorDir.w / 260.0, 600.0, 4800.0);
      let vor = evalAgriVoronoi3D(dir3D, vFreq, seed);
      let borderBias = 1.0 - smoothstep(0.0, 0.24, vor.y);
      let keepA = mix(0.025, 0.18, borderBias) * smoothstep(0.34, 0.62, agriSc);
      if (hExtra > keepA) { return; }
      var aVar: u32 = 10u;
      if (techLevel >= 0.55) {
        // High-tech shifts rural props toward automated hydroponic domes & vertical agro-towers
        aVar = select(12u, 13u, h.x < 0.52);
        if (h.x > 0.85) { aVar = 11u; }
      } else {
        if (h.x < 0.28) { aVar = 10u; }      // barn + hay bales
        else if (h.x < 0.52) { aVar = 11u; } // silos + water tank
        else if (h.x < 0.72) { aVar = 14u; } // row-crop ridges & bales
        else if (h.x < 0.90) { aVar = 12u; } // poly-tunnel greenhouse
        else { aVar = 13u; }                 // harvester shed / agro-tower
      }
      let footM = mix(12.0, 20.0, h.y);
      let aH = select(mix(8.5, 17.0, h.z), mix(20.0, 38.0, h.z) * mix(1.0, 1.35, techLevel), aVar == 13u);
      let sinkM = max(0.85, slope * footM * 0.55);
      emitCityInst(aVar, posE, heightM - sinkM, posN, aH, footM, h.z * 6.2831853, h.z);
    }
  }
}

// ── Translucent Geodesic Dome Shell Compute Placement ───────────────────────
fn emitDome(posE: f32, baseY: f32, posN: f32, domeH: f32, domeR: f32, isMain: f32, seedJ: f32) {
  let slot = atomicAdd(&domeIndirectArgs[1u], 1u);
  if (slot >= DOME_MAX_INSTANCES) { return; }
  atomicAdd(&domeIndirectArgs[6u], 1u);
  var d: DomeInstance;
  d.posAndHeight = vec4<f32>(posE, baseY, posN, domeH);
  d.radMeta = vec4<f32>(domeR, isMain, seedJ, 1.0);
  domePlaceOut[slot] = d;
}

@compute @workgroup_size(64, 1, 1)
fn cs_place_domes(@builtin(global_invocation_id) gid: vec3<u32>) {
  let ci = gid.x;
  let cityCount = min(u32(max(0.0, u.colonyMeta.w) + 0.5), MAX_COLONY_CITIES);
  if (ci >= cityCount || u.colonyMeta.x <= 0.01) { return; }
  let cp = settlement.cities[ci];
  if ((cityPointFlags(cp) & CITY_FLAG_DOMED) == 0u) { return; }

  let R = max(u.anchorDir.w, 1000.0);
  let diffDir = cp.dirAndCore.xyz - u.anchorDir.xyz;
  let camE = ringMeta[0].originCellSkirt.x;
  let camN = ringMeta[0].originCellSkirt.y;
  let posE = dot(diffDir, u.east.xyz) * R;
  let posN = dot(diffDir, u.north.xyz) * R;
  if (length(vec2<f32>(posE - camE, posN - camN)) > 1650.0) { return; }

  let cFlags = cityPointFlags(cp);
  let domeR = resolveCityMainDomeRadius(ci, R);
  if (domeR <= 0.0) { return; }
  let baseRes = evalDomeCenterBaseY(posE, posN, cFlags, R);
  if (baseRes.y < 0.5) { return; }
  let baseY = baseRes.x;

  let domeH = max(DOME_MAIN_H_MIN_M, domeR * DOME_MAIN_H_RATIO);
  emitDome(posE, baseY - 2.5, posN, domeH, domeR, 1.0, cp.radiiAndMeta.y);

  // Two smaller suburban cluster domes, strictly non-overlapping with any main dome, satellite dome, or Spaceport!
  let subR = clamp(domeR * 0.36, 95.0, 190.0);
  let subH = domeH * DOME_SUB_H_RATIO;
  for (var k: u32 = 0u; k < 2u; k = k + 1u) {
    let ang = cp.radiiAndMeta.y * 6.2831853 + f32(k) * 2.399963 + 0.7;
    let sE = posE + cos(ang) * domeR * 1.48;
    let sN = posN + sin(ang) * domeR * 1.48;
    if (!isSatelliteDomeClear(sE, sN, subR, ci, k, cityCount, R)) { continue; }
    let sBaseRes = evalDomeCenterBaseY(sE, sN, cFlags, R);
    if (sBaseRes.y < 0.5) { continue; }
    emitDome(sE, sBaseRes.x - 2.0, sN, subH, subR, 0.0, fract(cp.radiiAndMeta.y + f32(k) * 0.37));
  }
}

struct CityVSIn {
  @location(0) pos: vec3<f32>,
  @location(1) normal: vec3<f32>,
  @location(2) uv: vec2<f32>,
};

struct CityVSOut {
  @builtin(position) pos: vec4<f32>,
  @location(0) relPos: vec3<f32>,
  @location(1) normalLocal: vec3<f32>,
  @location(2) uv: vec2<f32>,
  @location(3) localPosM: vec3<f32>,
  @location(4) cMeta: vec4<f32>, // .x = seed, .y = variantId, .z = camDist, .w = bldgH
  @location(5) objNormal: vec3<f32>,
};

fn evalCityVS(in: CityVSIn, iid: u32, isLod1: bool) -> CityVSOut {
  let inst = cityInstances[iid];
  var out: CityVSOut;
  if (inst.scaleYawSeedVar.w < 0.5) {
    out.pos = vec4<f32>(2.0, 2.0, -1.0, 1.0);
    return out;
  }

  let prom = clamp(inst.scaleYawSeedVar.z * 0.45 + clamp((inst.posAndHeight.w - 8.0) / 140.0, 0.0, 1.0) * 0.55, 0.0, 1.0);
  let altFade = 1.0 - smoothstep(3000.0 + prom * 2200.0, 6600.0 + prom * 2200.0, max(0.0, u.cameraMeta.x));
  if (altFade <= 0.01) {
    out.pos = vec4<f32>(2.0, 2.0, -1.0, 1.0);
    return out;
  }

  let baseRel = vec3<f32>(inst.posAndHeight.x, inst.posAndHeight.y, -inst.posAndHeight.z) + u.tileRelCam.xyz;
  let camDist = length(baseRel);
  let lodScaleC = select(clamp(u.north.w, 0.35, 2.5), 1.0, u.north.w <= 0.001);
  let cityLodCut = 720.0 * lodScaleC;
  let cityMaxR = min(CITY_SCATTER_RADIUS_M, CITY_SCATTER_RADIUS_M * max(0.55, lodScaleC));
  if ((!isLod1 && camDist >= cityLodCut) || (isLod1 && (camDist < cityLodCut || camDist >= cityMaxR * 1.15))) {
    out.pos = vec4<f32>(2.0, 2.0, -1.0, 1.0);
    return out;
  }

  let dE = inst.posAndHeight.x - u.landLow.w; let dN = inst.posAndHeight.z - u.landHigh.w;
  let dScatter = length(vec2<f32>(dE, dN)); let rimAng = atan2(dN, dE);
  let rimWarp = 0.88 + 0.08 * sin(rimAng * 3.0 + 0.7) * cos(rimAng * 2.0 - 1.1) + 0.05 * sin(rimAng * 5.0 + 2.3);
  let effR = cityMaxR * rimWarp;
  let dStart = effR * (0.42 + prom * 0.32); let dEnd = min(cityMaxR, dStart + effR * 0.24);
  let distFade = (1.0 - smoothstep(dStart, dEnd, dScatter)) * altFade;
  if (distFade <= 0.01) {
    out.pos = vec4<f32>(2.0, 2.0, -1.0, 1.0);
    return out;
  }

  let footM = inst.scaleYawSeedVar.x;
  let bldgH = inst.posAndHeight.w * distFade;
  let yaw = inst.scaleYawSeedVar.y;
  let cy = cos(yaw);
  let sy = sin(yaw);

  let lp = vec3<f32>(in.pos.x * footM, in.pos.y * bldgH, in.pos.z * footM);
  let rotPos = vec3<f32>(lp.x * cy - lp.z * sy, lp.y, lp.x * sy + lp.z * cy);
  let rotN = normalize(vec3<f32>(in.normal.x * cy - in.normal.z * sy, in.normal.y, in.normal.x * sy + in.normal.z * cy));
  let relPos = baseRel + rotPos;

  out.pos = u.viewProj * vec4<f32>(relPos, 1.0);
  out.relPos = relPos;
  out.normalLocal = rotN;
  out.uv = in.uv;
  out.localPosM = lp;
  out.cMeta = vec4<f32>(inst.scaleYawSeedVar.z, inst.scaleYawSeedVar.w - 1.0, camDist, bldgH);
  out.objNormal = normalize(in.normal);
  return out;
}

@vertex fn vs_city_lod0(in: CityVSIn, @builtin(instance_index) iid: u32) -> CityVSOut { return evalCityVS(in, iid, false); }
@vertex fn vs_city_lod1(in: CityVSIn, @builtin(instance_index) iid: u32) -> CityVSOut { return evalCityVS(in, iid, true); }

@fragment
fn fs_city(in: CityVSOut) -> @location(0) vec4<f32> {
  let matTag = in.uv.x;
  let seedJ = in.cMeta.x;
  let varIdF = in.cMeta.y;
  let varId = u32(max(0.0, varIdF + 0.5));
  let camDist = in.cMeta.z;
  let techLevel = clamp(u.colonyStyle.y, 0.0, 1.0);
  let archStyleId = min(9u, u32(max(0.0, u.colonyStyle.x) + 0.5));
  let L = normalize(u.sunDir.xyz);
  let baseN = normalize(in.normalLocal);
  let objN = normalize(in.objNormal);
  var N = baseN;
  let V = normalize(-in.relPos);

  let dayFactor = smoothstep(-0.16, 0.28, L.y);
  let nightFactor = 1.0 - smoothstep(-0.10, 0.22, L.y);
  let atmo = clamp(u.cameraMeta.y, 0.0, 1.0);
  let skyAmbient = mix(vec3<f32>(0.05, 0.06, 0.10), mix(u.skyHorizon.rgb, u.atmo.rgb, 0.36), dayFactor * max(0.20, atmo));
  let starTint = mix(vec3<f32>(1.0), u.starColor.rgb, 0.30);
  let cityAccent = u.colonyColor.rgb;
  let detailFade = 1.0 - smoothstep(180.0, 860.0, camDist);
  let warmSodium = vec3<f32>(1.0, 0.72, 0.36);
  let crispLed = mix(vec3<f32>(0.55, 0.90, 1.0), cityAccent, 0.38);
  let techGlowCol = mix(warmSodium, crispLed, techLevel);
  let isSpaceport = varId == 19u;
  let isRoof = abs(objN.y) > 0.72;
  let weatherN = cityFbm3D(in.localPosM * 0.12 + vec3<f32>(seedJ * 11.3, 0.0, seedJ * 7.1), u.planet.planetSeed + 62119u, 2);

  // Heavy ground-contact AO anchors every structure solidly into the plaza (0..5.5 m)
  let contactAO = mix(0.42, 1.0, smoothstep(0.0, 5.5, max(0.0, in.localPosM.y)));
  // Object-space view vector aligned with unrotated local coordinates for parallax glazing
  let viewObj = normalize(vec3<f32>(
    dot(V, vec3<f32>(baseN.x, 0.0, baseN.z) * select(1.0, 0.0, length(baseN.xz) < 1e-4)),
    V.y,
    dot(V, vec3<f32>(-baseN.z, 0.0, baseN.x) * select(1.0, 0.0, length(baseN.xz) < 1e-4))
  ) + vec3<f32>(0.0, 0.0, 1e-4));

  var albedo = vec3<f32>(0.52, 0.54, 0.57);
  var pbrAO: f32 = 1.0;
  var pbrRough: f32 = 0.72;
  var metallic: f32 = 0.0;
  var reflBoost: f32 = 1.0;
  var isGlassSurface: bool = false;
  var f0Custom = vec3<f32>(0.04);
  var sunGlintMul: f32 = 1.0;
  let pbrMip = clamp(log2(max(1.0, camDist * 0.085)), 0.0, 7.0);
  let pbrFade = 1.0 - smoothstep(180.0, 960.0, camDist);
  var emissive = vec3<f32>(0.0);
  let lowEF0 = mix(vec3<f32>(0.09, 0.12, 0.16), vec3<f32>(0.15, 0.19, 0.24), techLevel);

  if (matTag < 0.06) {
    // Architectural concrete / carved stone podium / Spaceport reinforced plaza deck
    let baseLayer = citySelectBaseLayer(varId);
    let triBase = citySampleTriplanar(in.localPosM, objN, baseLayer, 0.105, pbrMip);
    let bAlb = triBase.albedo;
    let bNrm = triBase.normal;
    let isGlassCell = bNrm.a < 0.24 && !isRoof;
    let grime = (weatherN - 0.5) * 0.12 * mix(1.0, 0.45, in.uv.y);
    var concCol = mix(vec3<f32>(0.68, 0.69, 0.70), vec3<f32>(0.84, 0.86, 0.88), techLevel * 0.45);
    if (varId == 0u) { concCol = mix(vec3<f32>(0.76, 0.72, 0.64), vec3<f32>(0.88, 0.84, 0.76), seedJ); }
    else if (varId == 2u) { concCol = mix(vec3<f32>(0.76, 0.82, 0.74), u.flora.rgb * 1.15, 0.22); }
    else if (varId == 3u) { concCol = mix(vec3<f32>(0.78, 0.70, 0.80), cityAccent, 0.14); }
    albedo = mix(bAlb.rgb * concCol, concCol * 0.72, (1.0 - pbrFade) * 0.35) * (1.0 + grime) * mix(0.90, 1.08, seedJ);
    if (isSpaceport && isRoof) {
      let pDist = min(length(in.localPosM.xz - vec2<f32>(-88.0, 0.0)), length(in.localPosM.xz - vec2<f32>(88.0, 0.0)));
      let scorch = (1.0 - smoothstep(10.0, 32.0, pDist)) * 0.46;
      let hazardRing = smoothstep(32.0, 34.0, pDist) * (1.0 - smoothstep(36.0, 38.0, pDist));
      albedo = mix(albedo, vec3<f32>(0.14, 0.13, 0.12), scorch);
      albedo = mix(albedo, vec3<f32>(0.76, 0.56, 0.18), hazardRing * 0.72);
    }
    if (pbrFade > 0.02) { N = cityPerturbNormal(N, bNrm.xyz, select(1.05, 0.28, isGlassCell) * pbrFade); }
    pbrAO = mix(1.0, bAlb.a, pbrFade * 0.88);
    pbrRough = mix(0.80, clamp(bNrm.a, 0.06, 0.94), pbrFade * 0.94);
    metallic = select(0.02, 0.12, bNrm.a < 0.35 && !isGlassCell);
    isGlassSurface = isGlassCell;
    f0Custom = select(mix(vec3<f32>(0.04), albedo, metallic), lowEF0, isGlassCell);
    reflBoost = select(mix(0.75, 1.25, 1.0 - pbrRough), mix(1.45, 2.15, dayFactor), isGlassCell);
    sunGlintMul = select(1.0, 2.4, isGlassCell);
    if (isGlassCell) {
      let wallUv = select(in.localPosM.xy, in.localPosM.zy, abs(objN.x) >= abs(objN.z));
      N = cityGlassPaneNormal(N, wallUv, 0.28, seedJ);
      emissive = cityEvalInteriorParallax(wallUv, objN, viewObj, 0.28, nightFactor, seedJ, techLevel, techGlowCol, 0.85);
    }
  } else if (matTag < 0.18) {
    // Sculptural bio-organic / biomimetic ivory exoskeleton (`city_bio_organic` layer 6)
    let triBio = citySampleTriplanar(in.localPosM, objN, 6, 0.105, pbrMip);
    let bAlb = triBio.albedo;
    let bNrm = triBio.normal;
    let isGlassCell = bNrm.a < 0.24 && !isRoof;
    var ribTint = vec3<f32>(0.96, 0.93, 0.88);
    if (archStyleId == 2u) { ribTint = mix(vec3<f32>(0.84, 0.92, 0.84), mix(vec3<f32>(1.0), u.flora.rgb * 1.35, 0.26), 0.55); }
    else if (archStyleId == 3u) { ribTint = vec3<f32>(0.92, 0.84, 0.94); }
    else if (archStyleId == 0u) { ribTint = vec3<f32>(0.94, 0.88, 0.78); }
    albedo = bAlb.rgb * mix(vec3<f32>(1.0), ribTint, select(1.0, 0.35, isGlassCell)) * mix(0.88, 1.12, seedJ);
    if (isGlassCell) {
      let wallUv = select(in.localPosM.xy, in.localPosM.zy, abs(objN.x) >= abs(objN.z));
      N = cityGlassPaneNormal(N, wallUv, 0.32, seedJ);
      let bioRoom = cityEvalInteriorParallax(wallUv, objN, viewObj, 0.30, nightFactor, seedJ, techLevel, techGlowCol, 1.0);
      let bioBioGlow = mix(vec3<f32>(1.05, 0.68, 0.26), vec3<f32>(0.24, 0.92, 0.78), step(0.5, seedJ)) * nightFactor * 0.42;
      emissive = bioRoom + bioBioGlow;
    }
    if (pbrFade > 0.02) { N = cityPerturbNormal(N, bNrm.xyz, select(1.18, 0.26, isGlassCell) * pbrFade); }
    pbrAO = mix(1.0, bAlb.a, pbrFade * 0.90);
    pbrRough = mix(0.56, clamp(bNrm.a, 0.05, 0.86), pbrFade * 0.96);
    metallic = select(0.02, 0.0, isGlassCell);
    isGlassSurface = isGlassCell;
    f0Custom = select(mix(vec3<f32>(0.04), albedo, metallic), lowEF0 * 1.15, isGlassCell);
    reflBoost = select(0.95, mix(1.45, 2.25, dayFactor), isGlassCell);
    sunGlintMul = select(1.0, 2.4, isGlassCell);
  } else if (matTag < 0.31) {
    // High-resolution triplanar architectural facade across all 10 archetypes + rooftop HVAC (layer 7)
    if (isRoof && !isSpaceport) {
      let triRoof = citySampleTriplanar(in.localPosM, objN, 7, 0.098, pbrMip);
      let rAlb = triRoof.albedo;
      let rNrm = triRoof.normal;
      albedo = rAlb.rgb * mix(0.82, 1.06, seedJ);
      if (pbrFade > 0.02) { N = cityPerturbNormal(N, rNrm.xyz, 1.10 * pbrFade); }
      pbrAO = mix(1.0, rAlb.a, pbrFade * 0.90);
      pbrRough = mix(0.76, clamp(rNrm.a, 0.34, 0.94), pbrFade * 0.90);
      metallic = select(0.06, 0.52, rNrm.a < 0.50);
      f0Custom = mix(vec3<f32>(0.04), albedo, metallic);
      reflBoost = 1.05;
    } else {
      let fLayer = citySelectFacadeLayer(varId, seedJ);
      let fScale = select(0.105, 0.095, fLayer == 0 || fLayer == 3);
      let triFac = citySampleTriplanar(in.localPosM, objN, fLayer, fScale, pbrMip);
      let fAlb = triFac.albedo;
      let fNrm = triFac.normal;
      let isGlassPane = fNrm.a < 0.24 && !isRoof;

      var wallTint = vec3<f32>(1.0);
      if (fLayer == 0) { wallTint = mix(vec3<f32>(0.84, 0.92, 0.98), vec3<f32>(0.96, 1.0, 1.04), techLevel); }
      else if (fLayer == 1) { wallTint = mix(vec3<f32>(0.98, 0.95, 0.90), vec3<f32>(1.04, 1.0, 0.94), seedJ); }
      else if (fLayer == 4) { wallTint = mix(vec3<f32>(0.88, 0.92, 0.96), cityAccent * 0.45 + 0.65, 0.16 * seedJ); }
      else if (fLayer == 6) {
        if (varId == 2u) { wallTint = mix(vec3<f32>(0.90, 0.96, 0.88), u.flora.rgb * 1.35, 0.20); }
        else if (varId == 3u) { wallTint = vec3<f32>(0.94, 0.86, 0.96); }
      }
      wallTint = mix(wallTint, mix(vec3<f32>(1.0), cityAccent * 1.15, 0.35), 0.08 * seedJ);

      albedo = fAlb.rgb * wallTint;
      if (pbrFade > 0.02) { N = cityPerturbNormal(N, fNrm.xyz, select(1.12, 0.24, isGlassPane) * pbrFade); }
      if (isGlassPane) {
        // Mirror-reflective Low-E glass with per-pane tilt jitter + recessed HDR parallax rooms
        let wallUv = select(in.localPosM.xy, in.localPosM.zy, abs(objN.x) >= abs(objN.z));
        let bayS = select(0.28, 0.22, fLayer == 0);
        N = cityGlassPaneNormal(N, wallUv, bayS, seedJ);
        let ndvG = max(0.001, dot(N, V));
        let fGlass = lowEF0 + (vec3<f32>(0.94) - lowEF0) * pow(1.0 - ndvG, 4.2);
        let glassTrans = clamp(1.0 - dot(fGlass, vec3<f32>(0.333)), 0.12, 0.92);
        albedo = albedo * 0.28;
        let hdrRoom = cityEvalInteriorParallax(wallUv, objN, viewObj, bayS, nightFactor, seedJ, techLevel, techGlowCol, 1.08);
        emissive = hdrRoom * mix(0.62, 1.0, nightFactor) * mix(glassTrans, 1.0, nightFactor * 0.72);
        if (fLayer == 6) {
          emissive = emissive + mix(vec3<f32>(1.05, 0.68, 0.26), vec3<f32>(0.24, 0.92, 0.78), step(0.5, seedJ)) * nightFactor * 0.48;
        }
      }
      pbrAO = mix(1.0, fAlb.a, pbrFade * 0.90);
      pbrRough = mix(0.46, clamp(fNrm.a, 0.05, 0.92), pbrFade * 0.96);
      metallic = select(select(0.04, 0.56, fLayer == 4 || fLayer == 5), 0.0, isGlassPane);
      isGlassSurface = isGlassPane;
      f0Custom = select(mix(vec3<f32>(0.04), albedo, metallic), lowEF0, isGlassPane);
      reflBoost = select(1.0, mix(1.45, 2.20, dayFactor), isGlassPane);
      sunGlintMul = select(1.0, 2.45, isGlassPane);
    }
  } else if (matTag < 0.43) {
    // Rural timber barns & crop crates (corrugated steel layer 5 warm-tinted matte)
    let triW = citySampleTriplanar(in.localPosM, objN, 5, 0.14, pbrMip);
    albedo = mix(vec3<f32>(0.60, 0.24, 0.16), vec3<f32>(0.72, 0.60, 0.28), step(0.5, seedJ))
      * mix(vec3<f32>(1.0), triW.albedo.rgb * 1.9, 0.72);
    if (pbrFade > 0.02) { N = cityPerturbNormal(N, triW.normal.xyz, 0.95 * pbrFade); }
    pbrAO = mix(1.0, triW.albedo.a, pbrFade * 0.85);
    pbrRough = 0.88;
    metallic = 0.0;
    f0Custom = vec3<f32>(0.04);
    reflBoost = 0.45;
  } else if (matTag < 0.56) {
    // Geodesic glass domes, observation cabs & greenhouses (`city_geodesic_dome` layer 8)
    let triDome = citySampleTriplanar(in.localPosM, objN, 8, 0.115, pbrMip);
    let gAlb = triDome.albedo;
    let gNrm = triDome.normal;
    let isGlass = gNrm.a < 0.24;
    albedo = select(gAlb.rgb * vec3<f32>(0.76, 0.82, 0.88), gAlb.rgb * vec3<f32>(0.18, 0.30, 0.40), isGlass);
    if (pbrFade > 0.02) { N = cityPerturbNormal(N, gNrm.xyz, select(1.22, 0.22, isGlass) * pbrFade); }
    pbrAO = mix(1.0, gAlb.a, pbrFade * 0.82);
    pbrRough = select(clamp(gNrm.a, 0.34, 0.62), clamp(gNrm.a, 0.05, 0.12), isGlass);
    metallic = select(0.76, 0.0, isGlass);
    isGlassSurface = isGlass;
    f0Custom = select(mix(vec3<f32>(0.04), albedo, metallic), lowEF0 * 1.2, isGlass);
    reflBoost = select(1.15, mix(1.65, 2.35, dayFactor), isGlass);
    sunGlintMul = select(1.0, 2.6, isGlass);
    if (isGlass) {
      emissive = mix(vec3<f32>(0.96, 0.86, 0.52), crispLed, techLevel) * mix(0.04, 1.35, nightFactor);
    }
  } else if (matTag < 0.68) {
    // Stratified spoil heaps / ore stockpiles (`city_plaza_pavers` layer 9 tinted rough mineral)
    let triOre = citySampleTriplanar(in.localPosM, objN, 9, 0.18, pbrMip);
    albedo = mix(vec3<f32>(0.38, 0.28, 0.22), vec3<f32>(0.54, 0.42, 0.30), seedJ) * (triOre.albedo.rgb * 1.9);
    if (pbrFade > 0.02) { N = cityPerturbNormal(N, triOre.normal.xyz, 1.05 * pbrFade); }
    pbrAO = mix(1.0, triOre.albedo.a, pbrFade * 0.88);
    pbrRough = 0.90;
    metallic = 0.04;
    f0Custom = mix(vec3<f32>(0.04), albedo, metallic);
    reflBoost = 0.35;
  } else if (matTag < 0.81) {
    // Brushed aerospace titanium / heavy industrial steel (layers 4 & 5)
    let mLayer = select(4, 5, varId >= 15u && varId <= 23u && varId != 19u && varId != 20u);
    let triMet = citySampleTriplanar(in.localPosM, objN, mLayer, 0.11, pbrMip);
    let mAlb = triMet.albedo;
    let mNrm = triMet.normal;
    var metalTint = mix(vec3<f32>(0.84, 0.88, 0.92), vec3<f32>(0.98, 1.0, 1.02), techLevel * 0.55);
    if (isSpaceport && in.uv.y > 0.12 && in.uv.y < 0.45) {
      metalTint = mix(metalTint, vec3<f32>(1.04, 1.04, 1.06), 0.35);
    }
    albedo = mAlb.rgb * metalTint * (1.0 + (weatherN - 0.5) * 0.10);
    if (pbrFade > 0.02) { N = cityPerturbNormal(N, mNrm.xyz, 1.12 * pbrFade); }
    pbrAO = mix(1.0, mAlb.a, pbrFade * 0.88);
    pbrRough = mix(0.38, clamp(mNrm.a, 0.10, 0.72), pbrFade * 0.92);
    metallic = select(0.74, 0.56, mLayer == 5);
    f0Custom = mix(vec3<f32>(0.04), albedo, metallic);
    reflBoost = 1.35;
    sunGlintMul = 1.35;
  } else if (matTag < 0.87) {
    // Riveted maritime hull skirts / piers / drydocks (`city_industrial_steel` layer 5)
    let triHull = citySampleTriplanar(in.localPosM, objN, 5, 0.115, pbrMip);
    albedo = vec3<f32>(0.36, 0.56, 0.68) * (triHull.albedo.rgb * 1.9) * mix(0.88, 1.12, seedJ);
    if (pbrFade > 0.02) { N = cityPerturbNormal(N, triHull.normal.xyz, 1.0 * pbrFade); }
    pbrAO = mix(1.0, triHull.albedo.a, pbrFade * 0.85);
    pbrRough = clamp(triHull.normal.a, 0.24, 0.68);
    metallic = 0.62;
    f0Custom = mix(vec3<f32>(0.04), albedo, metallic);
    reflBoost = 1.15;
  } else if (matTag < 0.95) {
    // Photovoltaic solar panels & heliostat mirrors (`city_glass_curtainwall` layer 0 silicon cell grid)
    let triPv = citySampleTriplanar(in.localPosM, objN, 0, 0.22, pbrMip);
    albedo = mix(vec3<f32>(0.04, 0.10, 0.22), vec3<f32>(0.08, 0.18, 0.34), seedJ)
      * mix(vec3<f32>(1.0), clamp(triPv.albedo.rgb * 2.4, vec3<f32>(0.65), vec3<f32>(1.35)), pbrFade * 0.68);
    if (pbrFade > 0.02) { N = cityPerturbNormal(N, triPv.normal.xyz, 0.65 * pbrFade); }
    pbrRough = 0.08;
    metallic = 0.25;
    isGlassSurface = true;
    f0Custom = vec3<f32>(0.12, 0.16, 0.24);
    reflBoost = 2.05;
    sunGlintMul = 2.4;
  } else {
    // Crisp true-HDR aviation strobes / LED slits / solar thermal receivers (glow softly via dual-tier bloom!)
    let isSolarTower = varId == 25u;
    var bCol = select(mix(vec3<f32>(1.0, 0.28, 0.18), techGlowCol, 0.45), vec3<f32>(1.0, 0.90, 0.56), isSolarTower);
    if (!isSolarTower && archStyleId == 1u) { bCol = mix(vec3<f32>(0.14, 0.86, 1.0), vec3<f32>(1.0, 0.62, 0.14), step(0.55, seedJ)); }
    else if (!isSolarTower && archStyleId == 3u) { bCol = vec3<f32>(0.22, 0.96, 0.72); }
    let pulse = 0.48 + 0.52 * sin(u.cameraMeta.w * 2.6 + seedJ * 12.566);
    albedo = bCol * 0.88;
    pbrRough = 0.22;
    metallic = 0.0;
    f0Custom = vec3<f32>(0.04);
    emissive = bCol * select(mix(1.15, 3.2 + 3.6 * pulse, nightFactor), 4.2, isSolarTower);
  }

  // Ground-floor retail / lobby arcade glow with crisp mullions & soft vertical falloff
  if (nightFactor > 0.02 && varId <= 9u && !isRoof && in.localPosM.y > 0.6 && in.localPosM.y < 5.2) {
    let lobbyU = select(in.localPosM.x, in.localPosM.z, abs(objN.x) >= abs(objN.z));
    let bayF = fract(lobbyU * 0.42);
    let bayIdx = floor(lobbyU * 0.42);
    let subMull = smoothstep(0.04, 0.10, abs(bayF - 0.5));
    let bayMask = smoothstep(0.10, 0.18, bayF) * (1.0 - smoothstep(0.82, 0.90, bayF)) * subMull;
    let transom = smoothstep(0.08, 0.16, abs(in.localPosM.y - 3.6));
    let vFalloff = smoothstep(5.2, 1.4, in.localPosM.y);
    let shopLit = step(0.28, hash3f(i32(bayIdx), i32(seedJ * 311.0), 5, u.planet.planetSeed + 65111u));
    let shopTint = mix(vec3<f32>(1.0, 0.72, 0.36), mix(vec3<f32>(0.72, 0.88, 1.0), cityAccent, 0.35), step(0.72, seedJ));
    emissive = emissive + shopTint * (bayMask * transom * vFalloff * shopLit * nightFactor * mix(0.42, 0.78, techLevel) * select(0.55, 1.0, isGlassSurface));
  }

  // Subtle architectural crown / spire uplighting preserving facade stone & window detail
  if (nightFactor > 0.02 && varId <= 9u && in.cMeta.w > 32.0 && in.uv.y > 0.76) {
    let crownBand = pow(smoothstep(0.76, 0.96, in.uv.y), 1.8);
    let crownFres = 0.45 + 0.55 * pow(1.0 - max(0.0, dot(N, V)), 2.2);
    let crownTint = mix(vec3<f32>(1.0, 0.82, 0.52), cityAccent, 0.42 + 0.32 * techLevel);
    emissive = emissive + crownTint * albedo * 1.45 * (crownBand * crownFres * nightFactor * mix(0.14, 0.38, seedJ));
  }

  let csmCity = envEvalCsmShadow(in.relPos, camDist, N, L);
  let totalAO = pbrAO * contactAO;
  let rimLight = cityEvalRimLighting(N, V, L, clamp(in.uv.y, 0.0, 1.0), dayFactor, nightFactor, starTint, skyAmbient);
  var lit = cityEvalGgxPbr(
    N, V, L, albedo, metallic, pbrRough, totalAO, csmCity, starTint, skyAmbient,
    reflBoost * detailFade + (1.0 - detailFade) * 0.90,
    f0Custom, sunGlintMul, isGlassSurface
  ) + rimLight + emissive;
  // True linear HDR output (NO inline Reinhard crush!) so specular glints, night windows, beacons & moon rims bloom cleanly
  lit = min(lit, vec3<f32>(12.0));

  let pressureBar = max(0.0, u.cameraMeta.z);
  let fogDensity = smoothstep(0.005, 0.12, pressureBar) * clamp(atmo * 0.92 + clamp(log2(1.0 + pressureBar) * 0.22, 0.0, 0.55), 0.0, 0.98);
  let expFogT = clamp((1.0 - exp(-camDist * (2.6 / max(u.extra.x, 1200.0)))) * fogDensity, 0.0, 0.96);
  let atmoFogColor = mix(vec3<f32>(0.02, 0.032, 0.064), u.skyHorizon.rgb, dayFactor) * (0.35 + 0.65 * dayFactor) + u.auroraLight.rgb * (0.12 * nightFactor);
  lit = mix(lit, atmoFogColor, expFogT);
  return vec4<f32>(lit, 1.0);
}

// ── Translucent Geodesic Dome Shell Render Shaders ───────────────────────────
struct DomeVSOut {
  @builtin(position) pos: vec4<f32>,
  @location(0) relPos: vec3<f32>,
  @location(1) normalLocal: vec3<f32>,
  @location(2) uv: vec2<f32>,
  @location(3) objPos: vec3<f32>,
  @location(4) dMeta: vec2<f32>, // .x = alphaFade, .y = isMain
};

fn evalDomeVS(in: CityVSIn, iid: u32, isLod1: bool) -> DomeVSOut {
  let inst = domeInstances[iid];
  var out: DomeVSOut;
  if (inst.radMeta.w < 0.5) {
    out.pos = vec4<f32>(2.0, 2.0, -1.0, 1.0);
    return out;
  }
  let altFade = 1.0 - smoothstep(2800.0, 7600.0, max(0.0, u.cameraMeta.x));
  if (altFade <= 0.005) {
    out.pos = vec4<f32>(2.0, 2.0, -1.0, 1.0);
    return out;
  }
  let baseRel = vec3<f32>(inst.posAndHeight.x, inst.posAndHeight.y, -inst.posAndHeight.z) + u.tileRelCam.xyz;
  let camDist = length(baseRel);
  if ((!isLod1 && camDist >= 620.0) || (isLod1 && (camDist < 620.0 || camDist >= 2400.0))) {
    out.pos = vec4<f32>(2.0, 2.0, -1.0, 1.0);
    return out;
  }
  let r = inst.radMeta.x;
  let h = inst.posAndHeight.w;
  let lp = vec3<f32>(in.pos.x * r, in.pos.y * h, in.pos.z * r);
  let relPos = baseRel + lp;
  out.pos = u.viewProj * vec4<f32>(relPos, 1.0);
  out.relPos = relPos;
  out.normalLocal = normalize(vec3<f32>(in.normal.x * h, in.normal.y * r, in.normal.z * h));
  out.uv = in.uv;
  out.objPos = in.pos;
  out.dMeta = vec2<f32>(altFade, inst.radMeta.y);
  return out;
}

@vertex fn vs_dome_lod0(in: CityVSIn, @builtin(instance_index) iid: u32) -> DomeVSOut { return evalDomeVS(in, iid, false); }
@vertex fn vs_dome_lod1(in: CityVSIn, @builtin(instance_index) iid: u32) -> DomeVSOut { return evalDomeVS(in, iid, true); }

@fragment
fn fs_dome(in: DomeVSOut) -> @location(0) vec4<f32> {
  let techLevel = clamp(u.colonyStyle.y, 0.0, 1.0);
  let baseN = normalize(in.normalLocal);
  let V = normalize(-in.relPos);
  let L = normalize(u.sunDir.xyz);
  let camDist = length(in.relPos);
  let dayFactor = smoothstep(-0.16, 0.28, L.y);
  let nightFactor = 1.0 - smoothstep(-0.10, 0.22, L.y);
  let atmo = clamp(u.cameraMeta.y, 0.0, 1.0);
  let skyAmbient = mix(vec3<f32>(0.05, 0.06, 0.10), mix(u.skyHorizon.rgb, u.atmo.rgb, 0.36), dayFactor * max(0.20, atmo));
  let starTint = mix(vec3<f32>(1.0), u.starColor.rgb, 0.30);

  let isOutside = dot(baseN, V) >= 0.0;
  let faceN = select(-baseN, baseN, isOutside);

  let pressureBar = max(0.0, u.cameraMeta.z);
  let fogDensity = smoothstep(0.005, 0.12, pressureBar) * clamp(atmo * 0.92 + clamp(log2(1.0 + pressureBar) * 0.22, 0.0, 0.55), 0.0, 0.98);
  let expFogT = clamp((1.0 - exp(-camDist * (2.6 / max(u.extra.x, 1200.0)))) * fogDensity, 0.0, 0.96);
  let atmoFogColor = mix(vec3<f32>(0.02, 0.032, 0.064), u.skyHorizon.rgb, dayFactor) * (0.35 + 0.65 * dayFactor) + u.auroraLight.rgb * (0.12 * nightFactor);

  // Branch A — Solid architectural concrete/titanium foundation collar (`MAT_METAL = 0.75`)
  if (in.uv.x > 0.62) {
    let cScale = select(8.0, 14.0, in.dMeta.y > 0.5);
    let cMip = clamp(log2(max(1.0, camDist * 0.04)), 0.0, 7.0);
    let triCollar = citySampleTriplanar(in.objPos, baseN, 5, cScale, cMip);
    let cAlb = triCollar.albedo;
    let cNrm = triCollar.normal;
    let collarN = cityPerturbNormal(faceN, cNrm.xyz, 0.85 * (1.0 - smoothstep(220.0, 1400.0, camDist)));
    let baseDark = mix(0.68, 1.0, smoothstep(-0.22, 0.02, in.objPos.y));
    let flangeMask = smoothstep(0.014, 0.032, in.objPos.y);
    let baseAlbedo = mix(vec3<f32>(0.34, 0.36, 0.39), vec3<f32>(0.48, 0.52, 0.56), techLevel) * (0.45 + 0.55 * cAlb.rgb) * baseDark;
    let collarAlbedo = mix(baseAlbedo, baseAlbedo * 1.18 + vec3<f32>(0.04, 0.045, 0.05), flangeMask);
    let collarMetal = mix(0.28, 0.68, flangeMask);
    let collarRough = mix(clamp(cNrm.a * 0.95 + 0.18, 0.36, 0.86), 0.30, flangeMask * 0.65);
    let collarF0 = mix(vec3<f32>(0.045), collarAlbedo * 0.85, collarMetal);
    let csmCollar = envEvalCsmShadow(in.relPos, camDist, collarN, L);
    let rimCollar = cityEvalRimLighting(collarN, V, L, 0.25, dayFactor, nightFactor, starTint, skyAmbient) * 0.45;
    let innerTrimGlow = select(flangeMask, 0.0, isOutside) * nightFactor * mix(vec3<f32>(1.0, 0.74, 0.38), u.colonyColor.rgb, 0.45) * 0.22;
    var collarCol = cityEvalGgxPbr(
      collarN, V, L, collarAlbedo, collarMetal, collarRough, clamp(cAlb.a, 0.45, 1.0), csmCollar,
      starTint, skyAmbient, 0.95, collarF0, 0.75, false
    ) + rimCollar + innerTrimGlow;
    collarCol = mix(collarCol, atmoFogColor, expFogT);
    return vec4<f32>(min(collarCol, vec3<f32>(8.0)), clamp(0.98 * in.dMeta.x, 0.0, 1.0));
  }

  // Branch B — Clear interior-aware geodesic glass hemisphere (`MAT_DOME = 0.50`)
  let dScale = select(6.5, 11.0, in.dMeta.y > 0.5);
  let dMip = clamp(log2(max(1.0, camDist * 0.012)), 0.0, 3.5);
  let mipFrac = clamp(dMip / 3.5, 0.0, 1.0);
  let triDome = citySampleTriplanar(in.objPos, baseN, 8, dScale, dMip);
  let dAlb = triDome.albedo;
  let dNrm = triDome.normal;

  let N = cityPerturbNormal(faceN, dNrm.xyz, 1.15 * (1.0 - smoothstep(220.0, 1400.0, camDist)));
  let H = normalize(L + V);
  let ndv = max(0.001, dot(N, V));
  let fresnel = pow(1.0 - ndv, 3.6);
  // Mip-aware crisp strut mask keeps thin structural ribs readable overhead without fogging glass
  let distThin = 1.0 - smoothstep(380.0, 1400.0, camDist) * 0.25;
  let strutMask = smoothstep(mix(0.38, 0.20, mipFrac), mix(0.54, 0.34, mipFrac), dNrm.a) * distThin;
  let glassCol = mix(vec3<f32>(0.16, 0.38, 0.52), u.atmo.rgb * 0.55, 0.25);
  let strutCol = mix(vec3<f32>(0.10, 0.12, 0.15), vec3<f32>(0.22, 0.26, 0.31), techLevel) * mix(0.35, 0.92, dayFactor) * (0.65 + dAlb.rgb * 0.75);
  let glassRough = mix(0.05, 0.32, strutMask);
  let iblRefl = envSampleSpecularIbl(reflect(-V, N), glassRough) * (0.28 + 1.25 * fresnel) * (1.0 - strutMask * 0.60);
  let sunGlint = pow(max(0.0, dot(N, H)), mix(180.0, 42.0, strutMask)) * mix(2.4, 0.55, strutMask) * dayFactor * u.starColor.rgb;
  let moonRim = cityEvalRimLighting(N, V, L, clamp(in.objPos.y, 0.0, 1.0), dayFactor, nightFactor, u.starColor.rgb, u.skyHorizon.rgb) * (0.65 + 0.45 * (1.0 - strutMask));
  let baseBounce = (1.0 - smoothstep(0.0, 0.42, in.objPos.y)) * nightFactor * mix(vec3<f32>(1.0, 0.74, 0.38), u.colonyColor.rgb, 0.35) * 0.48 * strutMask;
  let nightStrutBounce = nightFactor * mix(vec3<f32>(0.55, 0.58, 0.66), u.colonyColor.rgb, 0.28) * 0.14 * strutMask;
  let nightGlow = mix(vec3<f32>(0.95, 0.80, 0.48), vec3<f32>(0.42, 0.88, 1.0), techLevel) * nightFactor * 0.14 * (1.0 - strutMask * 0.82);
  var col = mix(glassCol * (0.16 + 0.38 * dayFactor) + iblRefl + sunGlint + moonRim + nightGlow, strutCol + sunGlint * 0.40 + baseBounce + nightStrutBounce + moonRim * 0.55, strutMask);
  col = mix(col, atmoFogColor, expFogT * 0.75);
  let basePaneAlpha = select(0.045, 0.08, isOutside);
  let fresnelAlpha = select(0.34, 0.52, isOutside) * fresnel;
  let strutAlpha = select(0.60, 0.72, isOutside) * strutMask;
  let alpha = clamp((basePaneAlpha + fresnelAlpha + strutAlpha) * in.dMeta.x, 0.0, 0.92);
  return vec4<f32>(min(col, vec3<f32>(10.0)), alpha);
}
