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
  return normalize(tVec * tN.x + bVec * tN.y + N * max(0.28, tN.z));
}

fn citySelectRockLayer() -> i32 {
  let isCryo = u.landHigh.b > u.landHigh.r * 1.14 && u.landHigh.b > 0.52;
  if (isCryo) { return 10; }
  if (u.flags.z > 0.5 || dot(u.landHigh.rgb, vec3<f32>(0.3, 0.6, 0.1)) < 0.30) { return 5; }
  let isSulfur = (u.landHigh.r > 0.42 && u.landHigh.g > 0.33 && u.landHigh.b < u.landHigh.r * 0.72 && u.landHigh.r < u.landHigh.g * 1.38)
    || (f32(u.planet.tectonicMode) > 1.5 && u.landHigh.r > u.landHigh.b * 1.2);
  if (isSulfur) { return 9; }
  if (u.landLow.r > u.landLow.b * 1.38 && u.landLow.r > u.landLow.g * 1.12) { return 8; }
  return 4;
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

fn emitCityInst(variantId: u32, posE: f32, baseY: f32, posN: f32, bldgH: f32, footM: f32, yaw: f32, seedJ: f32) {
  let slot = atomicAdd(&cityIndirectArgs[variantId * 5u + 1u], 1u);
  if (slot >= CITY_MAX_PER_VAR) {
    return;
  }
  atomicAdd(&cityIndirectArgs[(CITY_VARIANT_COUNT + variantId) * 5u + 1u], 1u);
  var inst: CityInstance;
  inst.posAndHeight = vec4<f32>(posE, baseY, posN, bldgH);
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
      let sPosE = dot(sDiff, u.east.xyz) * Rsp;
      let sPosN = dot(sDiff, u.north.xyz) * Rsp;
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
      let sFootM = mix(195.0, 260.0, spTech);
      let sHeightM = mix(115.0, 195.0, spTech);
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

    // Keep domed cities strictly enclosed inside their ~1 km main dome or 2 satellite domes
    if (hitDomed && !hitFloat && floatingMode < 1.5) {
      let dcp = settlement.cities[hitCityIdx];
      let dR = 1.0 / invR;
      let dCoreM = dcp.dirAndCore.w * dR;
      let dMainR = clamp(dCoreM * 1.10, 220.0, 580.0);
      let dSubR = clamp(dMainR * 0.36, 95.0, 190.0);
      let cDiff = dcp.dirAndCore.xyz - u.anchorDir.xyz;
      let cE = dot(cDiff, u.east.xyz) * dR;
      let cN = dot(cDiff, u.north.xyz) * dR;
      var inAnyDome = length(vec2<f32>(posE - cE, posN - cN)) < dMainR * 0.94;
      if (!inAnyDome) {
        for (var dk: u32 = 0u; dk < 2u; dk = dk + 1u) {
          let sAng = dcp.radiiAndMeta.y * 6.2831853 + f32(dk) * 2.399963 + 0.7;
          let sE = cE + cos(sAng) * dMainR * 1.48;
          let sN = cN + sin(sAng) * dMainR * 1.48;
          if (length(vec2<f32>(posE - sE, posN - sN)) < dSubR * 0.90) {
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

  let ringRes = findClipmapRing(posE, posN);
  var baseY: f32 = 0.0;
  let curDrop = (posE * posE + posN * posN) * (0.5 / R);
  if (u.colonyColor.w >= 1.5 && u.flags.w > 0.5) {
    baseY = 240.0 - curDrop;
  } else if ((cityPointFlags(cp) & CITY_FLAG_FLOATING) != 0u) {
    baseY = 3.0 - curDrop;
  } else if (ringRes.x >= 0.0) {
    let rb = u32(ringRes.x) * 4489u;
    let ix = clamp(u32(floor(ringRes.y)), 0u, 65u);
    let iz = clamp(u32(floor(ringRes.z)), 0u, 65u);
    baseY = bakedSamples[rb + iz * 67u + ix].w;
  } else {
    return;
  }

  let coreRM = cp.dirAndCore.w * R;
  let domeR = clamp(coreRM * 1.10, 220.0, 580.0);
  let domeH = max(135.0, domeR * 0.42);
  emitDome(posE, baseY - 2.5, posN, domeH, domeR, 1.0, cp.radiiAndMeta.y);

  // Two smaller suburban cluster domes, strictly avoiding any Spaceport launch pad!
  let subR = clamp(domeR * 0.36, 95.0, 190.0);
  let spPos = cp.spaceport.xyz;
  let spR = cp.spaceport.w;
  for (var k: u32 = 0u; k < 2u; k = k + 1u) {
    let ang = cp.radiiAndMeta.y * 6.2831853 + f32(k) * 2.399963 + 0.7;
    let sE = posE + cos(ang) * domeR * 1.48;
    let sN = posN + sin(ang) * domeR * 1.48;
    let sDir = normalize(u.anchorDir.xyz + (u.east.xyz * sE + u.north.xyz * sN) / R);
    if (spR > 0.0001 && length(sDir - spPos) < spR * 1.65) { continue; }
    let sr = findClipmapRing(sE, sN);
    if (sr.x < 0.0) { continue; }
    var sY = baseY;
    if ((cityPointFlags(cp) & CITY_FLAG_FLOATING) == 0u && u.colonyColor.w < 1.5) {
      let srb = u32(sr.x) * 4489u;
      sY = bakedSamples[srb + clamp(u32(floor(sr.z)), 0u, 65u) * 67u + clamp(u32(floor(sr.y)), 0u, 65u)].w;
    }
    emitDome(sE, sY - 2.0, sN, domeH * 0.46, subR, 0.0, fract(cp.radiiAndMeta.y + f32(k) * 0.37));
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
  return out;
}

@vertex fn vs_city_lod0(in: CityVSIn, @builtin(instance_index) iid: u32) -> CityVSOut { return evalCityVS(in, iid, false); }
@vertex fn vs_city_lod1(in: CityVSIn, @builtin(instance_index) iid: u32) -> CityVSOut { return evalCityVS(in, iid, true); }

@fragment
fn fs_city(in: CityVSOut) -> @location(0) vec4<f32> {
  let matTag = in.uv.x;
  let seedJ = in.cMeta.x;
  let varIdF = in.cMeta.y;
  let camDist = in.cMeta.z;
  let techLevel = clamp(u.colonyStyle.y, 0.0, 1.0);
  let archStyleId = min(9u, u32(max(0.0, u.colonyStyle.x) + 0.5));
  let L = normalize(u.sunDir.xyz);
  let baseN = normalize(in.normalLocal);
  var N = baseN;
  let V = normalize(-in.relPos);

  let dayFactor = smoothstep(-0.16, 0.28, L.y);
  let nightFactor = 1.0 - smoothstep(-0.10, 0.22, L.y);
  let atmo = clamp(u.cameraMeta.y, 0.0, 1.0);
  let skyAmbient = mix(vec3<f32>(0.08, 0.09, 0.14), mix(u.skyHorizon.rgb, u.atmo.rgb, 0.42), dayFactor * max(0.25, atmo));
  let starTint = mix(vec3<f32>(1.0), u.starColor.rgb, 0.30);
  let cityAccent = u.colonyColor.rgb;
  let detailFade = 1.0 - smoothstep(140.0, 760.0, camDist);
  let microFade = 1.0 - smoothstep(45.0, 320.0, camDist);
  let warmSodium = vec3<f32>(1.0, 0.72, 0.36);
  let crispLed = mix(vec3<f32>(0.55, 0.90, 1.0), cityAccent, 0.38);
  let techGlowCol = mix(warmSodium, crispLed, techLevel);
  let isSpaceport = abs(varIdF - 19.0) < 0.5;
  let isRoof = abs(baseN.y) > 0.72;
  let sideAxis = select(in.localPosM.x, in.localPosM.z, abs(baseN.x) > abs(baseN.z));
  let sideT = select(vec3<f32>(1.0, 0.0, 0.0), vec3<f32>(0.0, 0.0, 1.0), abs(baseN.x) > abs(baseN.z));
  let weatherN = cityFbm3D(in.localPosM * 0.14 + vec3<f32>(seedJ * 11.3, 0.0, seedJ * 7.1), u.planet.planetSeed + 62119u, 2);

  var albedo = vec3<f32>(0.52, 0.54, 0.57);
  var specPower: f32 = mix(14.0, 56.0, techLevel);
  var specGain: f32 = mix(0.08, 0.34, techLevel);
  var pbrAO: f32 = 1.0;
  var pbrRough: f32 = 0.72;
  let pbrMip = clamp(log2(max(1.0, camDist * 0.12)), 0.0, 6.0);
  let pbrFade = 1.0 - smoothstep(110.0, 560.0, camDist);
  let wallUv = vec2<f32>(select(in.localPosM.x, sideAxis, !isRoof), select(in.localPosM.z, in.localPosM.y, !isRoof));
  var emissive = vec3<f32>(0.0);

  if (matTag < 0.06) {
    // Poured architectural concrete / Spaceport reinforced apron deck (`arch_concrete` layer 12)
    let baseAO = mix(0.46, 1.0, smoothstep(0.0, 0.24, in.uv.y));
    let px = wallUv.x;
    let py = wallUv.y;
    let cAlb = textureSampleLevel(pbrAlbedoTex, pbrSampler, wallUv * 0.085, 12, pbrMip);
    let cNrm = textureSampleLevel(pbrNormalTex, pbrSampler, wallUv * 0.085, 12, pbrMip);
    let cLuma = max(0.06, dot(cAlb.rgb, vec3<f32>(0.299, 0.587, 0.114)));
    let uP = fract(px / 4.0);
    let vP = fract(py / 2.8);
    let seamX = min(uP, 1.0 - uP);
    let seamY = min(vP, 1.0 - vP);
    let seamClamped = clamp((1.0 - smoothstep(0.0, 0.032, seamX)) + (1.0 - smoothstep(0.0, 0.042, seamY)), 0.0, 1.0) * detailFade;
    let grime = (weatherN - 0.5) * 0.12 * mix(1.0, 0.5, in.uv.y);
    var concCol = mix(vec3<f32>(0.44, 0.45, 0.46), vec3<f32>(0.60, 0.63, 0.67), techLevel * 0.60);
    concCol = concCol * mix(vec3<f32>(1.0), clamp(cAlb.rgb / cLuma, vec3<f32>(0.80), vec3<f32>(1.24)) * mix(0.68, 1.32, cLuma), pbrFade * 0.88);
    concCol = concCol * (1.0 + grime - seamClamped * 0.16) * mix(0.90, 1.08, seedJ) * baseAO;
    if (isSpaceport && isRoof) {
      let pDist = min(length(in.localPosM.xz - vec2<f32>(-88.0, 0.0)), length(in.localPosM.xz - vec2<f32>(88.0, 0.0)));
      let scorch = (1.0 - smoothstep(10.0, 32.0, pDist)) * 0.42;
      let hazardRing = smoothstep(32.0, 34.0, pDist) * (1.0 - smoothstep(36.0, 38.0, pDist));
      concCol = mix(concCol, vec3<f32>(0.16, 0.15, 0.14), scorch);
      concCol = mix(concCol, vec3<f32>(0.76, 0.58, 0.22), hazardRing * 0.65);
    }
    if (pbrFade > 0.02) { N = cityPerturbNormal(N, cNrm.xyz, 0.85 * pbrFade); }
    albedo = concCol;
    pbrAO = mix(1.0, cAlb.a, pbrFade * 0.82);
    pbrRough = mix(0.84, clamp(cNrm.a, 0.54, 0.94), pbrFade * 0.85);
    specGain = mix(0.08, 0.18, techLevel);
  } else if (matTag < 0.18) {
    // Species organic shell with photographic chitin/mycelial bio-shell (`arch_bio_chitin` layer 16)
    let bAlb = textureSampleLevel(pbrAlbedoTex, pbrSampler, wallUv * 0.11, 16, pbrMip);
    let bNrm = textureSampleLevel(pbrNormalTex, pbrSampler, wallUv * 0.11, 16, pbrMip);
    let bLuma = max(0.06, dot(bAlb.rgb, vec3<f32>(0.299, 0.587, 0.114)));
    var orgCol = vec3<f32>(0.50, 0.42, 0.30);
    if (archStyleId == 2u) { orgCol = mix(vec3<f32>(0.24, 0.48, 0.28), u.flora.rgb, 0.45); }
    else if (archStyleId == 3u) { orgCol = vec3<f32>(0.48, 0.33, 0.52); }
    albedo = orgCol * mix(vec3<f32>(1.0), clamp(bAlb.rgb / bLuma, vec3<f32>(0.72), vec3<f32>(1.32)) * mix(0.62, 1.38, bLuma), 0.90)
      * mix(0.84, 1.14, seedJ) * mix(0.62, 1.0, smoothstep(0.0, 0.24, in.uv.y));
    if (pbrFade > 0.02) { N = cityPerturbNormal(N, bNrm.xyz, 1.1 * pbrFade); }
    pbrAO = mix(1.0, bAlb.a, pbrFade * 0.86);
    pbrRough = mix(0.52, clamp(bNrm.a, 0.24, 0.82), pbrFade * 0.85);
    specPower = mix(64.0, 18.0, pbrRough);
    specGain = mix(0.18, 0.42, 1.0 - pbrRough);
  } else if (matTag < 0.31) {
    // High-rise curtain-wall facade (`arch_curtainwall` layer 13) + lit interior night windows
    let cwUv = wallUv * 0.055;
    let cwAlb = textureSampleLevel(pbrAlbedoTex, pbrSampler, cwUv, 13, pbrMip);
    let cwNrm = textureSampleLevel(pbrNormalTex, pbrSampler, cwUv, 13, pbrMip);
    let cwRoof = textureSampleLevel(pbrAlbedoTex, pbrSampler, wallUv * 0.09, 12, pbrMip);
    let floorH: f32 = 3.6;
    let bayW: f32 = 3.2;
    let floorIdx = floor(max(0.0, in.localPosM.y) / floorH);
    let fy = fract(max(0.0, in.localPosM.y) / floorH);
    let colIdx = floor((sideAxis + 120.0) / bayW);
    let fx = fract((sideAxis + 120.0) / bayW);
    let isPrimaryCol = fx < 0.08 || fx > 0.92;
    let isSpandrel = fy < 0.24 || fy > 0.88;
    let isWindow = !isRoof && !isPrimaryCol && !isSpandrel;

    var wallTint = mix(vec3<f32>(0.52, 0.56, 0.62), vec3<f32>(0.72, 0.78, 0.86), techLevel * 0.65);
    if (archStyleId == 1u) { wallTint = mix(vec3<f32>(0.24, 0.28, 0.34), vec3<f32>(0.36, 0.44, 0.52), techLevel); }
    else if (archStyleId == 3u) { wallTint = vec3<f32>(0.58, 0.42, 0.56); }
    else if (archStyleId == 4u) { wallTint = vec3<f32>(0.34, 0.52, 0.62); }
    wallTint = mix(wallTint, cityAccent * 0.72, 0.14 * seedJ);

    if (isRoof) {
      let rL = max(0.06, dot(cwRoof.rgb, vec3<f32>(0.299, 0.587, 0.114)));
      albedo = wallTint * 0.76 * mix(vec3<f32>(1.0), clamp(cwRoof.rgb / rL, vec3<f32>(0.80), vec3<f32>(1.22)) * mix(0.70, 1.28, rL), pbrFade * 0.85);
      pbrAO = mix(1.0, cwRoof.a, pbrFade * 0.78);
      pbrRough = 0.82;
      specGain = 0.14;
    } else {
      let cwLuma = max(0.05, dot(cwAlb.rgb, vec3<f32>(0.299, 0.587, 0.114)));
      let fres = pow(1.0 - max(0.0, dot(N, V)), 3.0);
      var paneCol = mix(cwAlb.rgb * wallTint * 1.45, skyAmbient * 1.15, 0.18 + 0.42 * fres);
      paneCol = mix(cwAlb.rgb * wallTint * 1.25, paneCol, mix(0.65, 1.0, detailFade));
      if (isWindow) {
        let winH = hash3f(i32(colIdx), i32(floorIdx), i32(seedJ * 997.0), u.planet.planetSeed + 61211u);
        let warmBias = hash3f(i32(colIdx), i32(floorIdx), 7, u.planet.planetSeed + 61603u);
        let isLit = winH < mix(0.08, 0.48, nightFactor);
        if (isLit) {
          let roomTint = mix(vec3<f32>(1.0, 0.76, 0.42), vec3<f32>(0.70, 0.88, 1.0), warmBias * (0.35 + 0.65 * techLevel));
          emissive = mix(roomTint, techGlowCol, 0.25) * mix(0.08, 0.78, nightFactor) * smoothstep(0.06, 0.18, 1.0 - cwLuma);
        }
      }
      if (pbrFade > 0.02) { N = cityPerturbNormal(N, cwNrm.xyz, 1.05 * pbrFade); }
      albedo = paneCol;
      pbrAO = mix(1.0, cwAlb.a, pbrFade * 0.78);
      pbrRough = mix(0.24, clamp(cwNrm.a, 0.10, 0.56), pbrFade * 0.90);
      specPower = mix(108.0, 26.0, pbrRough);
      specGain = mix(0.86, 0.26, pbrRough);
    }
  } else if (matTag < 0.43) {
    // Rural timber barn wood planks (`bark_broadleaf` layer 1 stretched as planks)
    let wAlb = textureSampleLevel(pbrAlbedoTex, pbrSampler, vec2<f32>(sideAxis * 0.18, in.localPosM.y * 0.36), 1, pbrMip);
    let wNrm = textureSampleLevel(pbrNormalTex, pbrSampler, vec2<f32>(sideAxis * 0.18, in.localPosM.y * 0.36), 1, pbrMip);
    let wLuma = max(0.05, dot(wAlb.rgb, vec3<f32>(0.299, 0.587, 0.114)));
    albedo = mix(vec3<f32>(0.58, 0.25, 0.18), vec3<f32>(0.72, 0.62, 0.30), step(0.5, seedJ))
      * mix(vec3<f32>(1.0), clamp(wAlb.rgb / wLuma, vec3<f32>(0.72), vec3<f32>(1.28)) * mix(0.66, 1.34, wLuma), 0.88) * mix(0.84, 1.12, in.uv.y);
    if (pbrFade > 0.02) { N = cityPerturbNormal(N, wNrm.xyz, 0.95 * pbrFade); }
    pbrAO = mix(1.0, wAlb.a, pbrFade * 0.80);
    pbrRough = 0.86;
    specGain = 0.08;
  } else if (matTag < 0.56) {
    // Geodesic glass domes, observation cabs & greenhouses (`dome_geodesic_glass` layer 15)
    let gUv = wallUv * 0.09;
    let gAlb = textureSampleLevel(pbrAlbedoTex, pbrSampler, gUv, 15, pbrMip);
    let gNrm = textureSampleLevel(pbrNormalTex, pbrSampler, gUv, 15, pbrMip);
    let fres = pow(1.0 - max(0.0, dot(N, V)), 2.6);
    let glassBase = mix(gAlb.rgb * vec3<f32>(0.72, 0.96, 1.06), skyAmbient * 1.25, 0.28 + 0.48 * fres);
    if (pbrFade > 0.02) { N = cityPerturbNormal(N, gNrm.xyz, 1.15 * pbrFade); }
    albedo = glassBase;
    pbrAO = mix(1.0, gAlb.a, pbrFade * 0.72);
    pbrRough = mix(0.16, clamp(gNrm.a, 0.08, 0.42), pbrFade * 0.88);
    specPower = mix(116.0, 32.0, pbrRough);
    specGain = 0.92;
    emissive = mix(vec3<f32>(0.88, 0.94, 0.62), crispLed, techLevel) * mix(0.06, 0.30, nightFactor);
  } else if (matTag < 0.68) {
    // Stratified spoil heaps / ore stockpiles using planet rock PBR layer
    let rLayer = citySelectRockLayer();
    let rAlb = textureSampleLevel(pbrAlbedoTex, pbrSampler, in.localPosM.xz * 0.14, rLayer, pbrMip);
    let rNrm = textureSampleLevel(pbrNormalTex, pbrSampler, in.localPosM.xz * 0.14, rLayer, pbrMip);
    let rL = max(0.06, dot(rAlb.rgb, vec3<f32>(0.299, 0.587, 0.114)));
    albedo = mix(vec3<f32>(0.36, 0.28, 0.22), vec3<f32>(0.54, 0.42, 0.30), seedJ)
      * clamp(rAlb.rgb / rL, vec3<f32>(0.74), vec3<f32>(1.28)) * mix(0.65, 1.38, rL) * mix(0.75, 1.10, in.uv.y);
    if (pbrFade > 0.02) { N = cityPerturbNormal(N, rNrm.xyz, 0.95 * pbrFade); }
    pbrAO = mix(1.0, rAlb.a, pbrFade * 0.85);
    pbrRough = 0.88;
    specGain = 0.06;
  } else if (matTag < 0.81) {
    // Riveted brushed aerospace alloy cladding, silos, gantries & Spaceport hardware (`arch_alloy_metal` layer 14)
    let mUv = wallUv * 0.095;
    let mAlb = textureSampleLevel(pbrAlbedoTex, pbrSampler, mUv, 14, pbrMip);
    let mNrm = textureSampleLevel(pbrNormalTex, pbrSampler, mUv, 14, pbrMip);
    let mLuma = max(0.06, dot(mAlb.rgb, vec3<f32>(0.299, 0.587, 0.114)));
    var metalCol = mix(vec3<f32>(0.52, 0.56, 0.60), vec3<f32>(0.76, 0.80, 0.84), techLevel * 0.60);
    if (isSpaceport && in.uv.y > 0.12 && in.uv.y < 0.45) {
      metalCol = mix(metalCol, vec3<f32>(0.82, 0.84, 0.86), 0.42);
    }
    albedo = metalCol * mix(vec3<f32>(1.0), clamp(mAlb.rgb / mLuma, vec3<f32>(0.80), vec3<f32>(1.22)) * mix(0.66, 1.34, mLuma), pbrFade * 0.90) * (1.0 + (weatherN - 0.5) * 0.10);
    if (pbrFade > 0.02) { N = cityPerturbNormal(N, mNrm.xyz, 1.0 * pbrFade); }
    pbrAO = mix(1.0, mAlb.a, pbrFade * 0.82);
    pbrRough = mix(0.32, clamp(mNrm.a, 0.14, 0.56), pbrFade * 0.88);
    specPower = mix(92.0, 28.0, pbrRough);
    specGain = mix(0.76, 0.34, pbrRough);
  } else if (matTag < 0.87) {
    // Riveted maritime hull skirts / piers / drydocks (`arch_alloy_metal` layer 14)
    let mAlb = textureSampleLevel(pbrAlbedoTex, pbrSampler, wallUv * 0.11, 14, pbrMip);
    let mNrm = textureSampleLevel(pbrNormalTex, pbrSampler, wallUv * 0.11, 14, pbrMip);
    let mLuma = max(0.06, dot(mAlb.rgb, vec3<f32>(0.299, 0.587, 0.114)));
    albedo = vec3<f32>(0.26, 0.40, 0.48) * clamp(mAlb.rgb / mLuma, vec3<f32>(0.80), vec3<f32>(1.20)) * mix(0.68, 1.32, mLuma) * mix(0.88, 1.12, seedJ);
    if (pbrFade > 0.02) { N = cityPerturbNormal(N, mNrm.xyz, 0.90 * pbrFade); }
    pbrAO = mix(1.0, mAlb.a, pbrFade * 0.80);
    pbrRough = clamp(mNrm.a, 0.22, 0.62);
    specPower = 54.0;
    specGain = 0.52;
  } else if (matTag < 0.95) {
    // Photovoltaic solar panels & heliostat mirrors (`arch_curtainwall` silicon cell grid)
    let sAlb = textureSampleLevel(pbrAlbedoTex, pbrSampler, in.localPosM.xz * 0.18, 13, pbrMip);
    let sNrm = textureSampleLevel(pbrNormalTex, pbrSampler, in.localPosM.xz * 0.18, 13, pbrMip);
    let pvBase = mix(vec3<f32>(0.05, 0.12, 0.26), vec3<f32>(0.09, 0.20, 0.38), seedJ);
    albedo = pvBase * mix(vec3<f32>(1.0), clamp(sAlb.rgb * 2.1, vec3<f32>(0.55), vec3<f32>(1.45)), pbrFade * 0.65);
    if (pbrFade > 0.02) { N = cityPerturbNormal(N, sNrm.xyz, 0.65 * pbrFade); }
    pbrRough = 0.12;
    specPower = 128.0;
    specGain = 0.96;
    let fres = pow(1.0 - max(0.0, dot(N, V)), 3.0);
    emissive = vec3<f32>(0.10, 0.28, 0.52) * fres * 0.22 * dayFactor;
  } else {
    // Restrained crisp aviation strobes / LED slits / solar thermal receivers (no blinding white blocks!)
    let isSolarTower = abs(varIdF - 25.0) < 0.5;
    var bCol = select(mix(vec3<f32>(0.98, 0.36, 0.24), techGlowCol, 0.45), vec3<f32>(1.0, 0.90, 0.58), isSolarTower);
    if (!isSolarTower && archStyleId == 1u) { bCol = mix(vec3<f32>(0.16, 0.84, 1.0), vec3<f32>(1.0, 0.62, 0.14), step(0.55, seedJ)); }
    else if (!isSolarTower && archStyleId == 3u) { bCol = vec3<f32>(0.24, 0.94, 0.72); }
    let pulse = 0.55 + 0.45 * sin(u.cameraMeta.w * 2.6 + seedJ * 12.566);
    albedo = bCol * 0.85;
    pbrRough = 0.25;
    emissive = bCol * select(0.55 + 0.55 * pulse, 1.65, isSolarTower);
  }

  let H = normalize(L + V);
  let ndl = max(0.0, dot(N, L));
  let spec = pow(max(0.0, dot(N, H)), specPower) * specGain * dayFactor;
  let csmCity = envEvalCsmShadow(in.relPos, camDist, N, L);
  let iblCity = mix(skyAmbient * (0.36 + 0.28 * max(0.0, N.y)), envEvalSHDiffuse(N) * 0.90, clamp(envU.iblMeta.x * 0.75, 0.0, 0.75));
  let cityRefl = envSampleSpecularIbl(reflect(-V, N), pbrRough) * pow(1.0 - max(0.0, dot(N, V)), 3.2) * specGain * 0.65;
  let secC = envEvalSecondaryLights(N, V, pbrRough, specGain, 0.0, 1.0);
  var lit = albedo * pbrAO * (iblCity + secC.diff + starTint * ndl * 1.18 * smoothstep(-0.06, 0.14, L.y) * envSunTransmittance() * csmCity) + starTint * spec * csmCity + secC.spec + cityRefl + emissive;
  lit = lit / (vec3<f32>(0.90) + lit * 0.38);

  let pressureBar = max(0.0, u.cameraMeta.z);
  let fogDensity = smoothstep(0.005, 0.12, pressureBar) * clamp(atmo * 0.92 + clamp(log2(1.0 + pressureBar) * 0.22, 0.0, 0.55), 0.0, 0.98);
  let expFogT = clamp((1.0 - exp(-camDist * (2.6 / max(u.extra.x, 1200.0)))) * fogDensity, 0.0, 0.96);
  let atmoFogColor = mix(vec3<f32>(0.02, 0.032, 0.064), u.skyHorizon.rgb, dayFactor) * (0.35 + 0.65 * dayFactor);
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

  // Triplanar photographic geodesic dome hex/tri strut lattice (`dome_geodesic_glass` layer 15)
  let triW3 = pow(abs(baseN), vec3<f32>(4.0));
  let triW = triW3 / max(1e-4, triW3.x + triW3.y + triW3.z);
  let dScale = select(6.5, 11.0, in.dMeta.y > 0.5);
  let dUv = in.objPos * dScale;
  let dMip = clamp(log2(max(1.0, camDist * 0.04)), 0.0, 6.0);
  let dAlb = textureSampleLevel(pbrAlbedoTex, pbrSampler, dUv.xy, 15, dMip) * triW.z
    + textureSampleLevel(pbrAlbedoTex, pbrSampler, dUv.yz, 15, dMip) * triW.x
    + textureSampleLevel(pbrAlbedoTex, pbrSampler, dUv.xz, 15, dMip) * triW.y;
  let dNrm = textureSampleLevel(pbrNormalTex, pbrSampler, dUv.xy, 15, dMip) * triW.z
    + textureSampleLevel(pbrNormalTex, pbrSampler, dUv.yz, 15, dMip) * triW.x
    + textureSampleLevel(pbrNormalTex, pbrSampler, dUv.xz, 15, dMip) * triW.y;

  let N = cityPerturbNormal(baseN, dNrm.xyz, 1.05 * (1.0 - smoothstep(180.0, 1200.0, camDist)));
  let H = normalize(L + V);
  let fresnel = pow(1.0 - max(0.0, dot(N, V)), 2.4);
  let dLuma = dot(dAlb.rgb, vec3<f32>(0.299, 0.587, 0.114));
  // Dark brushed titanium struts vs bright cyan-tinted architectural glass panes
  let strutMask = clamp((1.0 - smoothstep(0.28, 0.54, dLuma)) * mix(1.0, 0.35, techLevel * 0.65), 0.0, 1.0);
  let glassCol = mix(vec3<f32>(0.34, 0.72, 0.90), u.atmo.rgb, 0.28) * mix(0.85, 1.15, dLuma);
  let strutCol = mix(vec3<f32>(0.28, 0.33, 0.38), vec3<f32>(0.54, 0.62, 0.70), techLevel) * mix(0.55, 1.10, dayFactor);
  let glassRough = mix(0.08, 0.24, techLevel * 0.3 + strutMask * 0.7);
  let iblRefl = envSampleSpecularIbl(reflect(-V, N), glassRough) * (0.28 + 0.72 * fresnel) * (1.0 - strutMask * 0.55);
  let spec = pow(max(0.0, dot(N, H)), mix(112.0, 32.0, strutMask)) * mix(0.95, 0.42, strutMask) * dayFactor * u.starColor.rgb;
  let nightGlow = mix(vec3<f32>(0.95, 0.80, 0.48), vec3<f32>(0.42, 0.88, 1.0), techLevel) * nightFactor * 0.22 * (1.0 - strutMask * 0.8);
  let col = mix(glassCol * (0.26 + 0.62 * dayFactor) + iblRefl + spec + nightGlow, strutCol + spec * 0.35, strutMask);
  let alpha = clamp((0.12 + fresnel * 0.44 + strutMask * 0.62) * in.dMeta.x, 0.0, 0.88);
  return vec4<f32>(col, alpha);
}
