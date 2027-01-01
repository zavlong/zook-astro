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
  // .x = domeRadiusM, .y = dState (1=built, 2=constr, 3=blueprint, 4=holoOk, 5=holoBad), .z = seedJitter, .w = alive
  radMeta: vec4<f32>,
  // .rgb = custom tint (0,0,0 = default), .w = tier01*0.95 + (isFlatTop ? 2.0 : 0.0)
  tintAndStyle: vec4<f32>,
};

struct ClipmapRingMeta {
  originCellSkirt: vec4<f32>,
  innerBounds: vec4<f32>,
  morphMeta: vec4<u32>,
  flags: vec4<u32>,
};

const CITY_VARIANT_COUNT: u32 = 54u;
const CITY_MAX_PER_VAR: u32 = 65536u;
const DOME_MAX_INSTANCES: u32 = 128u;
const CITY_SCATTER_RADIUS_M: f32 = 3550.0;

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

var<private> g_cityGridIdx: u32 = 0u;

fn isNearActiveRoad(dir3D: vec3<f32>, padRad: f32, cityCount: u32) -> bool {
  let hdrInter = min(u32(max(0.0, settlement.roads[0].aAndWidth.x) + 0.5), MAX_ROAD_SEGMENTS - 1u);
  let hdrTotal = min(u32(max(0.0, settlement.roads[0].aAndWidth.y) + 0.5), MAX_ROAD_SEGMENTS - 1u);
  for (var ri: u32 = 1u; ri <= hdrInter; ri = ri + 1u) {
    let seg = settlement.roads[ri];
    if (isTileBorderRoadType(roadSegmentType(seg))) { continue; }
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
  for (var L: u32 = 0u; L < 9u; L = L + 1u) {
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
  // Record building/rural-prop occupancy for exact tree/shrub/rock clearance (skip giant skirts, bridges & tunnels)
  if (variantId != 23u && variantId < 44u) {
    let prev = cityFootprintGrid[g_cityGridIdx];
    let radM = footM * 0.65 + 4.0;
    cityFootprintGrid[g_cityGridIdx] = vec4<f32>(posE, posN, max(prev.z, radM), 1.0);
  }
}

@compute @workgroup_size(8, 8, 1)
fn cs_place_cities(@builtin(global_invocation_id) gid: vec3<u32>) {
  if (gid.x >= 256u || gid.y >= 256u) {
    return;
  }
  g_cityGridIdx = gid.y * 256u + gid.x;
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
      let sFlags = cityPointFlags(scp);
      if ((sFlags & CITY_FLAG_SPACEPORT) == 0u || scp.spaceport.w <= 0.00005) { continue; }
      let sDiff = scp.spaceport.xyz - u.anchorDir.xyz;
      let sPosE = dot(sDiff, u.east.xyz) * Rsp;
      let sPosN = dot(sDiff, u.north.xyz) * Rsp;
      if (length(vec2<f32>(sPosE - camE, sPosN - camN)) > 24000.0) { continue; }
      let sRing = findClipmapRing(sPosE, sPosN);
      if (sRing.x < 0.0) { continue; }
      let srb = u32(sRing.x) * 4489u;
      let six = clamp(u32(floor(sRing.y)), 0u, 65u);
      let siz = clamp(u32(floor(sRing.z)), 0u, 65u);
      let sCurDrop = (sPosE * sPosE + sPosN * sPosN) * (0.5 / Rsp);
      let sFloat = (sFlags & CITY_FLAG_FLOATING) != 0u;
      let sConstr = (sFlags & CITY_FLAG_UNDER_CONSTRUCTION) != 0u;
      let sBlue = (sFlags & CITY_FLAG_BLUEPRINT) != 0u;
      let sHoloOk = (sFlags & CITY_FLAG_HOLOGRAM_OK) != 0u;
      let sHoloBad = (sFlags & CITY_FLAG_HOLOGRAM_BAD) != 0u;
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
      let sBaseSeed = fract(abs(scp.radiiAndMeta.y));
      let sYaw = sBaseSeed * 6.2831853;
      let sStateOff = select(select(select(select(0.0, 2.0, sConstr), 4.0, sBlue), 6.0, sHoloOk), 8.0, sHoloBad);
      let sSeedMod = sBaseSeed + sStateOff;
      let sHScale = select(select(1.0, 0.48, sConstr), 0.25, sBlue);
      emitCityInst(19u, sPosE, sBaseY - sSinkM, sPosN, sHeightM * sHScale, sFootM, sYaw, sSeedMod);
    }

    // Spawn ONE unique hero 3D landmark megastructure per discrete SimCity building (28..34)
    for (var lci: u32 = 0u; lci < cityCount; lci = lci + 1u) {
      let lcp = settlement.cities[lci];
      let lmType = cityPointLandmarkType(lcp);
      if (lmType == 0u) { continue; }
      let lDiff = lcp.dirAndCore.xyz - u.anchorDir.xyz;
      let lPosE = dot(lDiff, u.east.xyz) * Rsp;
      let lPosN = dot(lDiff, u.north.xyz) * Rsp;
      if (length(vec2<f32>(lPosE - camE, lPosN - camN)) > 24000.0) { continue; }
      let lRing = findClipmapRing(lPosE, lPosN);
      if (lRing.x < 0.0) { continue; }
      let lrb = u32(lRing.x) * 4489u;
      let lix = clamp(u32(floor(lRing.y)), 0u, 65u);
      let liz = clamp(u32(floor(lRing.z)), 0u, 65u);
      let lCurDrop = (lPosE * lPosE + lPosN * lPosN) * (0.5 / Rsp);
      let lFlags = cityPointFlags(lcp);
      let lFloat = (lFlags & CITY_FLAG_FLOATING) != 0u;
      let lConstr = (lFlags & CITY_FLAG_UNDER_CONSTRUCTION) != 0u;
      let lBlue = (lFlags & CITY_FLAG_BLUEPRINT) != 0u;
      let lHoloOk = (lFlags & CITY_FLAG_HOLOGRAM_OK) != 0u;
      let lHoloBad = (lFlags & CITY_FLAG_HOLOGRAM_BAD) != 0u;
      let lSample = bakedSamples[lrb + liz * 67u + lix];
      let lSlope = bakedNormals[lrb + liz * 67u + lix].w;
      var lmFootM: f32 = 190.0;
      var lmHeightM: f32 = 105.0;
      if (lmType == 1u) { lmFootM = 215.0; lmHeightM = 92.0; }       // University campus
      else if (lmType == 2u) { lmFootM = 195.0; lmHeightM = 84.0; }  // Data Center
      else if (lmType == 3u) { lmFootM = 205.0; lmHeightM = 152.0; } // Trade Exchange
      else if (lmType == 4u) { lmFootM = 215.0; lmHeightM = 128.0; } // Alloy Foundry
      else if (lmType == 5u) { lmFootM = 210.0; lmHeightM = 88.0; }  // Electronics Fab
      else if (lmType == 6u) { lmFootM = 195.0; lmHeightM = 136.0; } // Polymer Plant
      else if (lmType == 7u) { lmFootM = 180.0; lmHeightM = 148.0; } // Deep Core Mine
      else if (lmType == 8u) { lmFootM = 235.0; lmHeightM = 96.0; }  // Deepwater Seaport
      else if (lmType == 9u) { lmFootM = 250.0; lmHeightM = 295.0; } // Planetary Capital supertall admin skyscraper
      else if (lmType == 10u) { lmFootM = 215.0; lmHeightM = 132.0; } // Nuclear Fission Plant
      else if (lmType == 11u) { lmFootM = 235.0; lmHeightM = 118.0; } // Fusion Power Plant
      else if (lmType == 12u) { lmFootM = 205.0; lmHeightM = 74.0; }  // Floating Farm
      else if (lmType == 13u) { lmFootM = 215.0; lmHeightM = 112.0; } // Floating Residence / Habitat
      else if (lmType == 14u) { lmFootM = 220.0; lmHeightM = 96.0; }  // Floating Factory
      else if (lmType == 15u) { lmFootM = 175.0; lmHeightM = 138.0; } // Offshore Oil Rig
      else if (lmType == 16u) { lmFootM = 190.0; lmHeightM = 84.0; }  // Tidal Power Platform
      else if (lmType == 17u) { lmFootM = 205.0; lmHeightM = 104.0; } // Oxygen / MOXIE Plant
      else if (lmType == 18u) {
        // Large Modular Frontier Initial Outpost Base (scales continuously with tile population)
        lmFootM = clamp(lcp.radiiAndMeta.x * Rsp * 1.75, 310.0, 540.0);
        lmHeightM = clamp(lmFootM * 0.28, 86.0, 138.0);
      }
      var lMinH = lSample.w;
      var lMaxH = lSample.w;
      var lSumH = lSample.w;
      var lCnt: f32 = 1.0;
      if (lmType == 18u) {
        let r1 = lmFootM * 0.92;
        let r1d = r1 * 0.70710678;
        let r2 = lmFootM * 0.48;
        let oOffs = array<vec2<f32>, 12>(
          vec2<f32>(r1, 0.0), vec2<f32>(-r1, 0.0),
          vec2<f32>(0.0, r1), vec2<f32>(0.0, -r1),
          vec2<f32>(r1d, r1d), vec2<f32>(-r1d, r1d),
          vec2<f32>(r1d, -r1d), vec2<f32>(-r1d, -r1d),
          vec2<f32>(r2, 0.0), vec2<f32>(-r2, 0.0),
          vec2<f32>(0.0, r2), vec2<f32>(0.0, -r2)
        );
        for (var lk: u32 = 0u; lk < 12u; lk = lk + 1u) {
          let lpRing = findClipmapRing(lPosE + oOffs[lk].x, lPosN + oOffs[lk].y);
          if (lpRing.x >= 0.0) {
            let lprb = u32(lpRing.x) * 4489u;
            let lpix = clamp(u32(floor(lpRing.y)), 0u, 65u);
            let lpiz = clamp(u32(floor(lpRing.z)), 0u, 65u);
            let lpH = bakedSamples[lprb + lpiz * 67u + lpix].w;
            lMinH = min(lMinH, lpH);
            lMaxH = max(lMaxH, lpH);
            lSumH = lSumH + lpH;
            lCnt = lCnt + 1.0;
          }
        }
      } else {
        let lOffs = array<vec2<f32>, 4>(
          vec2<f32>(75.0, 0.0), vec2<f32>(-75.0, 0.0),
          vec2<f32>(0.0, 75.0), vec2<f32>(0.0, -75.0)
        );
        for (var lk: u32 = 0u; lk < 4u; lk = lk + 1u) {
          let lpRing = findClipmapRing(lPosE + lOffs[lk].x, lPosN + lOffs[lk].y);
          if (lpRing.x >= 0.0) {
            let lprb = u32(lpRing.x) * 4489u;
            let lpix = clamp(u32(floor(lpRing.y)), 0u, 65u);
            let lpiz = clamp(u32(floor(lpRing.z)), 0u, 65u);
            let lpH = bakedSamples[lprb + lpiz * 67u + lpix].w;
            lMinH = min(lMinH, lpH);
            lMaxH = max(lMaxH, lpH);
            lSumH = lSumH + lpH;
            lCnt = lCnt + 1.0;
          }
        }
      }
      let lAvgH = lSumH / lCnt;
      let lGroundH = select(
        min(lSample.w, mix(lMinH, lAvgH, 0.55) + 4.0),
        max(lSample.w, lMaxH) + 3.5,
        lmType == 18u
      );
      let lFloatY = select(max(lGroundH, 3.0 - lCurDrop), 240.0 - lCurDrop, floatingMode >= 1.5);
      let lBaseY = select(lGroundH, lFloatY, lFloat);
      let lSinkM = select(max(3.0, lSlope * 24.0), 0.0, lFloat || floatingMode >= 1.5 || lmType == 18u);
      let lBaseSeed = fract(abs(lcp.radiiAndMeta.y));
      let lYaw = lBaseSeed * 6.2831853;
      let lStateOff = select(select(select(select(0.0, 2.0, lConstr), 4.0, lBlue), 6.0, lHoloOk), 8.0, lHoloBad);
      let lSeedMod = lBaseSeed + lStateOff;
      let lHScale = select(select(1.0, 0.48, lConstr), 0.30, lBlue);
      let lmVarIdEmit = select(select(27u + lmType, 51u, lmType == 17u), 53u, lmType == 18u);
      emitCityInst(lmVarIdEmit, lPosE, lBaseY - lSinkM, lPosN, lmHeightM * lHScale, lmFootM, lYaw, lSeedMod);
    }

    // Spawn 3D Bridge Spans (44u cable-stayed, 48u arch, 49u viaduct, 50u truss) & Pylons (45u) along bridge segments
    let hdrInterB = min(u32(max(0.0, settlement.roads[0].aAndWidth.x) + 0.5), MAX_ROAD_SEGMENTS - 1u);
    let hasOceanB = u.flags.y > 0.5 && u.planet.seaLevel > 0.001;
    for (var bri: u32 = 1u; bri <= hdrInterB; bri = bri + 1u) {
      let bSeg = settlement.roads[bri];
      let bType = roadSegmentType(bSeg);
      if (!isBridgeRoadType(bType)) { continue; }
      var spanVar: u32 = 44u;
      var spanH: f32 = 44.0;
      if (bType == ROAD_TYPE_BRIDGE_ARCH) { spanVar = 48u; spanH = 56.0; }
      else if (bType == ROAD_TYPE_BRIDGE_VIADUCT) { spanVar = 49u; spanH = 44.0; }
      else if (bType == ROAD_TYPE_BRIDGE_TRUSS) { spanVar = 50u; spanH = 52.0; }
      let aDiffB = bSeg.aAndWidth.xyz - u.anchorDir.xyz;
      let bDiffB = bSeg.bAndType.xyz - u.anchorDir.xyz;
      let aE = dot(aDiffB, u.east.xyz) * Rsp;
      let aN = dot(aDiffB, u.north.xyz) * Rsp;
      let bE = dot(bDiffB, u.east.xyz) * Rsp;
      let bN = dot(bDiffB, u.north.xyz) * Rsp;
      let midE = 0.5 * (aE + bE);
      let midN = 0.5 * (aN + bN);
      if (length(vec2<f32>(midE - camE, midN - camN)) > 24000.0) { continue; }
      let segLenM = length(vec2<f32>(bE - aE, bN - aN));
      if (segLenM < 6.0) { continue; }
      let dE = (bE - aE) / segLenM;
      let dN = (bN - aN) / segLenM;
      let bYaw = atan2(-dE, -dN);

      var hA: f32 = 0.0;
      let ringA = findClipmapRing(aE, aN);
      if (ringA.x >= 0.0) {
        let arb = u32(ringA.x) * 4489u;
        let aix = clamp(u32(floor(ringA.y)), 0u, 65u);
        let aiz = clamp(u32(floor(ringA.z)), 0u, 65u);
        hA = bakedSamples[arb + aiz * 67u + aix].w;
      }
      var hB: f32 = 0.0;
      let ringB = findClipmapRing(bE, bN);
      if (ringB.x >= 0.0) {
        let brb = u32(ringB.x) * 4489u;
        let bix = clamp(u32(floor(ringB.y)), 0u, 65u);
        let biz = clamp(u32(floor(ringB.z)), 0u, 65u);
        hB = bakedSamples[brb + biz * 67u + bix].w;
      }

      let numSpans = clamp(u32(ceil(segLenM / 68.0)), 1u, 32u);
      let spanLenM = segLenM / f32(numSpans);
      let footM = max(spanLenM, 44.0);
      let curDropA = (aE * aE + aN * aN) * (0.5 / Rsp);
      let curDropB = (bE * bE + bN * bN) * (0.5 / Rsp);
      let isWaterA = hasOceanB && ((hA + curDropA) <= 0.5);
      let isWaterB = hasOceanB && ((hB + curDropB) <= 0.5);
      let yA = select(hA + 2.5, 18.0 - curDropA, isWaterA);
      let yB = select(hB + 2.5, 18.0 - curDropB, isWaterB);
      var archLift: f32 = 0.0;
      let ringMidC = findClipmapRing(midE, midN);
      if (ringMidC.x >= 0.0) {
        let mcrb = u32(ringMidC.x) * 4489u;
        let mcix = clamp(u32(floor(ringMidC.y)), 0u, 65u);
        let mciz = clamp(u32(floor(ringMidC.z)), 0u, 65u);
        let hMidC = bakedSamples[mcrb + mciz * 67u + mcix].w;
        let curDropMidC = (midE * midE + midN * midN) * (0.5 / Rsp);
        let midIsWater = hasOceanB && ((hMidC + curDropMidC) <= 0.5);
        archLift = select(0.0, max(0.0, (18.0 - curDropMidC) - 0.5 * (yA + yB)), midIsWater);
      }
      for (var si: u32 = 0u; si < numSpans; si = si + 1u) {
        let t0 = f32(si) / f32(numSpans);
        let t1 = f32(si + 1u) / f32(numSpans);
        let tMid = 0.5 * (t0 + t1);
        let y0 = mix(yA, yB, t0) + archLift * sin(3.14159265 * t0);
        let y1 = mix(yA, yB, t1) + archLift * sin(3.14159265 * t1);
        let yMid = 0.5 * (y0 + y1);
        let slopeTan = clamp((y1 - y0) / max(spanLenM, 1.0), -0.65, 0.65);
        let sE = mix(aE, bE, tMid);
        let sN = mix(aN, bN, tMid);
        if (findClipmapRing(sE, sN).x < 0.0) { continue; }
        emitCityInst(spanVar, sE, yMid, sN, spanH, footM, bYaw, slopeTan);
        let isInterior = numSpans < 3u || (si > 0u && si + 1u < numSpans);
        if (bType == ROAD_TYPE_CAUSEWAY && isInterior && (bri + si) % 5u == 2u) {
          emitCityInst(45u, sE, yMid, sN, 74.0, max(spanLenM * 1.15, 58.0), bYaw, 0.35);
        }
      }
    }

    // Spawn 3D Reinforced-Concrete Tunnel Portals (46u) at exposed entrances & exits of ROAD_TYPE_TUNNEL strokes
    for (var tri: u32 = 1u; tri <= hdrInterB; tri = tri + 1u) {
      let tSeg = settlement.roads[tri];
      if (roadSegmentType(tSeg) != ROAD_TYPE_TUNNEL) { continue; }
      let aDiffT = tSeg.aAndWidth.xyz - u.anchorDir.xyz;
      let bDiffT = tSeg.bAndType.xyz - u.anchorDir.xyz;
      let aE = dot(aDiffT, u.east.xyz) * Rsp;
      let aN = dot(aDiffT, u.north.xyz) * Rsp;
      let bE = dot(bDiffT, u.east.xyz) * Rsp;
      let bN = dot(bDiffT, u.north.xyz) * Rsp;
      if (length(vec2<f32>(0.5 * (aE + bE) - camE, 0.5 * (aN + bN) - camN)) > 24000.0) { continue; }
      let segLenM = length(vec2<f32>(bE - aE, bN - aN));
      if (segLenM < 6.0) { continue; }
      let dE = (bE - aE) / segLenM;
      let dN = (bN - aN) / segLenM;
      let portalFoot = clamp(tSeg.aAndWidth.w * Rsp * 3.8, 36.0, 68.0);

      var isStartExposed = tri == 1u;
      if (!isStartExposed) {
        let prevSeg = settlement.roads[tri - 1u];
        isStartExposed = roadSegmentType(prevSeg) != ROAD_TYPE_TUNNEL || length(prevSeg.bAndType.xyz - tSeg.aAndWidth.xyz) > 0.0001;
      }
      if (isStartExposed) {
        let ringA = findClipmapRing(aE, aN);
        if (ringA.x >= 0.0) {
          let arb = u32(ringA.x) * 4489u;
          let aix = clamp(u32(floor(ringA.y)), 0u, 65u);
          let aiz = clamp(u32(floor(ringA.z)), 0u, 65u);
          let hA = bakedSamples[arb + aiz * 67u + aix].w;
          emitCityInst(46u, aE, hA, aN, 28.0, portalFoot, atan2(-dE, -dN), 0.25);
        }
      }

      var isEndExposed = tri == hdrInterB;
      if (!isEndExposed) {
        let nextSeg = settlement.roads[tri + 1u];
        isEndExposed = roadSegmentType(nextSeg) != ROAD_TYPE_TUNNEL || length(nextSeg.aAndWidth.xyz - tSeg.bAndType.xyz) > 0.0001;
      }
      if (isEndExposed) {
        let ringB = findClipmapRing(bE, bN);
        if (ringB.x >= 0.0) {
          let brb = u32(ringB.x) * 4489u;
          let bix = clamp(u32(floor(ringB.y)), 0u, 65u);
          let biz = clamp(u32(floor(ringB.z)), 0u, 65u);
          let hB = bakedSamples[brb + biz * 67u + bix].w;
          emitCityInst(46u, bE, hB, bN, 28.0, portalFoot, atan2(dE, dN), 0.25);
        }
      }
    }

    // Spawn 3D High-Voltage Transmission Pylons (47u) along ROAD_TYPE_POWER_LINE corridors
    for (var pri: u32 = 1u; pri <= hdrInterB; pri = pri + 1u) {
      let pSeg = settlement.roads[pri];
      if (roadSegmentType(pSeg) != ROAD_TYPE_POWER_LINE) { continue; }
      let aDiffP = pSeg.aAndWidth.xyz - u.anchorDir.xyz;
      let bDiffP = pSeg.bAndType.xyz - u.anchorDir.xyz;
      let aE = dot(aDiffP, u.east.xyz) * Rsp;
      let aN = dot(aDiffP, u.north.xyz) * Rsp;
      let bE = dot(bDiffP, u.east.xyz) * Rsp;
      let bN = dot(bDiffP, u.north.xyz) * Rsp;
      if (length(vec2<f32>(0.5 * (aE + bE) - camE, 0.5 * (aN + bN) - camN)) > 24000.0) { continue; }
      let segLenM = length(vec2<f32>(bE - aE, bN - aN));
      if (segLenM < 12.0) { continue; }
      let dE = (bE - aE) / segLenM;
      let dN = (bN - aN) / segLenM;
      let pYaw = atan2(-dE, -dN);
      let numPylons = clamp(u32(ceil(segLenM / 110.0)), 1u, 24u);
      for (var pi: u32 = 0u; pi <= numPylons; pi = pi + 1u) {
        let tP = f32(pi) / f32(numPylons);
        let pE = mix(aE, bE, tP);
        let pN = mix(aN, bN, tP);
        let ringP = findClipmapRing(pE, pN);
        if (ringP.x < 0.0) { continue; }
        let prb = u32(ringP.x) * 4489u;
        let pix = clamp(u32(floor(ringP.y)), 0u, 65u);
        let piz = clamp(u32(floor(ringP.z)), 0u, 65u);
        let hP = bakedSamples[prb + piz * 67u + pix].w;
        emitCityInst(47u, pE, hP, pN, 38.0, 20.0, pYaw, 0.25);
      }
    }

    // Spawn 3D Pressurized Transit Tube Spans (52u) along ROAD_TYPE_DOMED_CORRIDOR strokes
    for (var cti: u32 = 1u; cti <= hdrInterB; cti = cti + 1u) {
      let cSeg = settlement.roads[cti];
      if (roadSegmentType(cSeg) != ROAD_TYPE_DOMED_CORRIDOR) { continue; }
      let aDiffC = cSeg.aAndWidth.xyz - u.anchorDir.xyz;
      let bDiffC = cSeg.bAndType.xyz - u.anchorDir.xyz;
      let aE = dot(aDiffC, u.east.xyz) * Rsp;
      let aN = dot(aDiffC, u.north.xyz) * Rsp;
      let bE = dot(bDiffC, u.east.xyz) * Rsp;
      let bN = dot(bDiffC, u.north.xyz) * Rsp;
      let midCE = 0.5 * (aE + bE);
      let midCN = 0.5 * (aN + bN);
      if (length(vec2<f32>(midCE - camE, midCN - camN)) > 24000.0) { continue; }
      let segLenM = length(vec2<f32>(bE - aE, bN - aN));
      if (segLenM < 4.0) { continue; }
      let dE = (bE - aE) / segLenM;
      let dN = (bN - aN) / segLenM;
      let cYaw = atan2(-dE, -dN);
      let numSpans = clamp(u32(ceil(segLenM / 36.0)), 1u, 32u);
      let spanLenM = segLenM / f32(numSpans);
      let tubeFootM = max(spanLenM, 26.0);
      for (var si: u32 = 0u; si < numSpans; si = si + 1u) {
        let t0 = f32(si) / f32(numSpans);
        let t1 = f32(si + 1u) / f32(numSpans);
        let tMid = 0.5 * (t0 + t1);
        let e0 = mix(aE, bE, t0);
        let n0 = mix(aN, bN, t0);
        let e1 = mix(aE, bE, t1);
        let n1 = mix(aN, bN, t1);
        let sE = mix(aE, bE, tMid);
        let sN = mix(aN, bN, tMid);
        let rMid = findClipmapRing(sE, sN);
        if (rMid.x < 0.0) { continue; }
        let mrb = u32(rMid.x) * 4489u;
        let hMid = bakedSamples[mrb + clamp(u32(floor(rMid.z)), 0u, 65u) * 67u + clamp(u32(floor(rMid.y)), 0u, 65u)].w;
        var y0 = hMid;
        let r0 = findClipmapRing(e0, n0);
        if (r0.x >= 0.0) {
          let rb0 = u32(r0.x) * 4489u;
          y0 = bakedSamples[rb0 + clamp(u32(floor(r0.z)), 0u, 65u) * 67u + clamp(u32(floor(r0.y)), 0u, 65u)].w;
        }
        var y1 = hMid;
        let r1 = findClipmapRing(e1, n1);
        if (r1.x >= 0.0) {
          let rb1 = u32(r1.x) * 4489u;
          y1 = bakedSamples[rb1 + clamp(u32(floor(r1.z)), 0u, 65u) * 67u + clamp(u32(floor(r1.y)), 0u, 65u)].w;
        }
        let yMid = 0.5 * (y0 + y1);
        let slopeTan = clamp((y1 - y0) / max(spanLenM, 1.0), -0.65, 0.65);
        emitCityInst(52u, sE, yMid, sN, 22.0, tubeFootM, cYaw, slopeTan);
      }
    }
  }

  let CELL_M: f32 = 28.0;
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

  let blockA0 = cityFloorDivI32(cellAInt, 28);
  let blockB0 = cityFloorDivI32(cellBInt, 28);
  let fracA0 = (f32(cityPosModI32(cellAInt, 28)) + rawA) / CELL_M;
  let fracB0 = (f32(cityPosModI32(cellBInt, 28)) + rawB) / CELL_M;

  let relA = i32(gid.x) - 128;
  let relB = i32(gid.y) - 128;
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
  var hitConstr = false;
  var hitBlue = false;
  var hitHoloOk = false;
  var hitHoloBad = false;
  var hitIndComplex = false;
  var hitCityIdx: u32 = 0u;
  var paintedAgri: f32 = 0.0;
  var paintedSolar: f32 = 0.0;
  var paintedMine: f32 = 0.0;
  var paintedIndustrial: f32 = 0.0;
  // Pre-pass: check whether this cell lies inside any standalone Pressurized Dome shell (skip previews!)
  var insideAnyDomeShell = false;
  var shellDomeMaxH: f32 = 1e6;
  let dRShell = 1.0 / invR;
  for (var dsi: u32 = 0u; dsi < cityCount; dsi = dsi + 1u) {
    let dscp = settlement.cities[dsi];
    let dsFlags = cityPointFlags(dscp);
    if ((dsFlags & CITY_FLAG_DOME_SHELL) == 0u || (dsFlags & (CITY_FLAG_BLUEPRINT | CITY_FLAG_HOLOGRAM_OK | CITY_FLAG_HOLOGRAM_BAD)) != 0u) { continue; }
    let dsR = clamp(dscp.dirAndCore.w * dRShell, 180.0, 1350.0);
    let dsDiff = dscp.dirAndCore.xyz - u.anchorDir.xyz;
    let dsE = dot(dsDiff, u.east.xyz) * dRShell;
    let dsN = dot(dsDiff, u.north.xyz) * dRShell;
    let dsDist = length(vec2<f32>(posE - dsE, posN - dsN));
    if (dsDist < dsR * 0.94) {
      let dsCustomH = dscp.spaceport.w;
      let dsH = select(max(135.0, dsR * 0.44), clamp(dsCustomH, 40.0, 520.0), dsCustomH > 1.0);
      let dsFlat = dscp.oceanPort.y > 0.5;
      let dsU = clamp(dsDist / max(dsR, 1.0), 0.0, 1.0);
      let curMax = select(dsH * sqrt(max(0.08, 1.0 - dsU * dsU)) * 0.80, dsH * 0.88, dsFlat);
      if (!insideAnyDomeShell) {
        insideAnyDomeShell = true;
        shellDomeMaxH = curMax;
      } else {
        shellDomeMaxH = max(shellDomeMaxH, curMax);
      }
    }
  }
  for (var ci: u32 = 0u; ci < cityCount; ci = ci + 1u) {
    let cp = settlement.cities[ci];
    let cFlags = cityPointFlags(cp);
    if ((cFlags & CITY_FLAG_DOME_SHELL) != 0u) {
      continue;
    }
    if ((cFlags & CITY_FLAG_DOME_CLIPPED) != 0u && !insideAnyDomeShell) {
      continue;
    }
    if (cityPointLandmarkType(cp) > 0u) {
      let lmDist = length(dir3D - cp.dirAndCore.xyz);
      if (lmDist < max(cp.radiiAndMeta.x, 180.0 * invR) * 1.15) {
        bestSpClr = 1.0;
      }
      continue;
    }
    let cConstr = (cFlags & CITY_FLAG_UNDER_CONSTRUCTION) != 0u;
    let cBlue = (cFlags & CITY_FLAG_BLUEPRINT) != 0u;
    let cHoloOk = (cFlags & CITY_FLAG_HOLOGRAM_OK) != 0u;
    let cHoloBad = (cFlags & CITY_FLAG_HOLOGRAM_BAD) != 0u;
    let isIndFlag = (cFlags & CITY_FLAG_PAINT_INDUSTRIAL) != 0u;
    let isIndBrush = isIndFlag && cp.dirAndCore.w <= 0.00001;
    if ((cFlags & (CITY_FLAG_PAINT_AGRI | CITY_FLAG_PAINT_SOLAR | CITY_FLAG_PAINT_MINE)) != 0u || isIndBrush) {
      let pm = evalRuralPaintMask(dir3D, cp, ci, seed);
      if ((cFlags & CITY_FLAG_PAINT_AGRI) != 0u) { paintedAgri = max(paintedAgri, pm); }
      if ((cFlags & CITY_FLAG_PAINT_SOLAR) != 0u) { paintedSolar = max(paintedSolar, pm); }
      if ((cFlags & CITY_FLAG_PAINT_MINE) != 0u) { paintedMine = max(paintedMine, pm); }
      if (isIndBrush) { paintedIndustrial = max(paintedIndustrial, pm); }
      if (pm > 0.34 && cConstr) { hitConstr = true; }
      if (pm > 0.34 && cBlue) { hitBlue = true; }
      if (pm > 0.34 && cHoloOk) { hitHoloOk = true; }
      if (pm > 0.34 && cHoloBad) { hitHoloBad = true; }
      continue;
    }
    let isSuburbPaint = (cFlags & CITY_FLAG_PAINT_SUBURB) != 0u;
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
    if (!isSuburbPaint && csmp.y > bestCore) {
      bestCore = csmp.y;
      hitFloat = cFloat;
      hitDomed = cDomed;
      hitConstr = cConstr;
      hitBlue = cBlue;
      hitHoloOk = cHoloOk;
      hitHoloBad = cHoloBad;
      hitIndComplex = isIndFlag;
      hitCityIdx = ci;
    }
    if (csmp.z > bestSuburb) {
      bestSuburb = csmp.z;
      if (bestCore <= 0.35) {
        hitFloat = cFloat;
        hitDomed = cDomed;
        hitConstr = cConstr;
        hitBlue = cBlue;
        hitHoloOk = cHoloOk;
        hitHoloBad = cHoloBad;
        hitIndComplex = isIndFlag;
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
  let isAnyHolo = hitHoloOk || hitHoloBad;
  if (bestCore > 0.35 || bestSuburb > 0.14) {
    if (roadBlocked && !isAnyHolo) { return; }
    if (lf.x >= 0.08 && !isAnyHolo) { return; }

    // Keep domed cities strictly enclosed inside their ~1 km main dome or 2 satellite domes (with height ceiling)
    var domeMaxH: f32 = 1e6;
    if (hitDomed && !hitFloat && floatingMode < 1.5) {
      let dcp = settlement.cities[hitCityIdx];
      let dR = 1.0 / invR;
      let dCoreM = dcp.dirAndCore.w * dR;
      let dMainR = clamp(dCoreM * 1.10, 220.0, 580.0);
      let dMainH = clamp(dMainR * 0.46, 85.0, 235.0);
      let dSubR = clamp(dMainR * 0.36, 95.0, 190.0);
      let dSubH = dMainH * 0.46;
      let cDiff = dcp.dirAndCore.xyz - u.anchorDir.xyz;
      let cE = dot(cDiff, u.east.xyz) * dR;
      let cN = dot(cDiff, u.north.xyz) * dR;
      let mainDist = length(vec2<f32>(posE - cE, posN - cN));
      var inAnyDome = mainDist < dMainR * 0.94;
      if (inAnyDome) {
        let uMain = clamp(mainDist / max(dMainR, 1.0), 0.0, 1.0);
        domeMaxH = dMainH * sqrt(max(0.08, 1.0 - uMain * uMain)) * 0.80;
      }
      if (!inAnyDome) {
        for (var dk: u32 = 0u; dk < 2u; dk = dk + 1u) {
          let sAng = dcp.radiiAndMeta.y * 6.2831853 + f32(dk) * 2.399963 + 0.7;
          let sE = cE + cos(sAng) * dMainR * 1.48;
          let sN = cN + sin(sAng) * dMainR * 1.48;
          let subDist = length(vec2<f32>(posE - sE, posN - sN));
          if (subDist < dSubR * 0.90) {
            inAnyDome = true;
            let uSub = clamp(subDist / max(dSubR, 1.0), 0.0, 1.0);
            domeMaxH = dSubH * sqrt(max(0.08, 1.0 - uSub * uSub)) * 0.80;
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
      if (hasOcean && trueGroundM <= 1.5 && !isAnyHolo) { return; }
      if (!hitDomed && isIce && !isAnyHolo) { return; }
      if (isDt && coarseSlope >= 0.18 && !isAnyHolo) { return; }
      if (!isDt && coarseSlope >= 0.24 && !isAnyHolo) { return; }
    }

    // Floating buoyant octagonal platform skirts beneath clusters
    if (hitFloat && (cityPosModI32(ce, 3) == 1) && (cityPosModI32(cn, 3) == 1)) {
      emitCityInst(23u, posE, baseY - 0.8, posN, 8.0, 44.0, 0.0, h.z);
    }

    let keepProb = select(0.42, mix(0.46, 0.88, smoothstep(0.18, 0.72, techLevel)), isDt);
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
      // Swap needle-spire skyscraper archetypes for low-profile modular/civic blocks in small settlements
      if (techLevel < 0.42 && (varId == 6u || varId == 7u)) {
        varId = select(8u, 5u, h.y > 0.5);
      }
    }
    if (hitIndComplex) {
      if (h.x < 0.34) { varId = 16u; }
      else if (h.x < 0.62) { varId = 18u; }
      else if (h.x < 0.84) { varId = 21u; }
      else { varId = 5u; }
    } else if (isIndPick) {
      varId = select(16u, 18u, h.y > 0.5);
    } else if (!isDt && h.x > 0.84) {
      varId = select(12u, 21u, h.y > 0.5);
    }

    let riseCurve = smoothstep(0.18, 0.92, techLevel);
    let skyCurve = riseCurve * riseCurve;
    let footM = select(mix(13.0, 17.5, h.y), mix(15.5, 19.5, h.y), isDt) * 1.15;
    var bldgH: f32 = 14.0;
    if (hitIndComplex) {
      bldgH = select(mix(14.0, 26.0, h.z), mix(20.0, 38.0, h.z), isDt);
    } else if (isDt) {
      // Compact low-rise frontier outposts rising organically into skyscrapers as maturity grows
      let dtMinH = mix(9.5, 42.0, riseCurve);
      let dtMaxH = mix(22.0, 215.0, skyCurve);
      let taper = pow(clamp(bestCore, 0.35, 1.0), 1.5);
      bldgH = mix(dtMinH, dtMaxH, h.z) * mix(0.55, 1.0, taper);
    } else {
      bldgH = mix(8.0, 18.0, h.z) * mix(0.85, 1.25, riseCurve);
    }
    if (varId == 21u || varId == 16u || varId == 18u) {
      bldgH = min(bldgH, select(26.0, 32.0, varId == 18u) * mix(1.0, 1.25, techLevel));
    }
    if (hitDomed && !hitFloat && floatingMode < 1.5) {
      bldgH = min(bldgH, domeMaxH);
    }
    // Clamp any building enclosed inside a standalone Pressurized Dome shell so nothing pokes through its canopy
    if (!hitFloat && floatingMode < 1.5 && insideAnyDomeShell) {
      bldgH = min(bldgH, shellDomeMaxH);
    }
    if (!hitFloat && floatingMode < 1.5) {
      sinkM = max(1.0, sinkSlope * footM * 0.72);
    }
    let bStateOff = select(select(select(select(0.0, 2.0, hitConstr), 4.0, hitBlue), 6.0, hitHoloOk), 8.0, hitHoloBad);
    let bSeedMod = h.z + bStateOff;
    let bHScale = select(select(1.0, 0.45, hitConstr), 0.35, hitBlue);
    emitCityInst(varId, posE, baseY - sinkM, posN, bldgH * bHScale, footM, baseYaw, bSeedMod);
    return;
  }

  // Rural areas require dry non-lava land clear of inter-city highways
  if (floatingMode >= 0.5 || (hasOcean && trueGroundM <= 1.2) || lf.x >= 0.08 || roadBlocked) {
    return;
  }

  // 3.5) INDUSTRIAL FACTORY ZONE (area-measured paint brush)
  if (paintedIndustrial > 0.34 && coarseSlope < 0.26) {
    let keepI = mix(0.14, 0.42, smoothstep(0.34, 0.68, paintedIndustrial));
    if (hExtra > keepI) { return; }
    var iVar: u32 = 21u;
    var iH: f32 = mix(12.0, 22.0, h.z);
    if (h.x < 0.28) { iVar = 5u; iH = mix(16.0, 34.0, h.z); }
    else if (h.x < 0.56) { iVar = 16u; iH = mix(14.0, 28.0, h.z); }
    else if (h.x < 0.78) { iVar = 18u; iH = mix(18.0, 32.0, h.z); }
    let footM = mix(15.0, 22.0, h.y);
    let sinkM = max(1.0, sinkSlope * footM * 0.72);
    let iStateOff = select(select(select(select(0.0, 2.0, hitConstr), 4.0, hitBlue), 6.0, hitHoloOk), 8.0, hitHoloBad);
    let iSeedMod = h.z + iStateOff;
    let iHScale = select(select(1.0, 0.45, hitConstr), 0.35, hitBlue);
    emitCityInst(iVar, posE, heightM - sinkM, posN, iH * iHScale, footM, baseYaw, iSeedMod);
    return;
  }

  // 4) RURAL EXTRACTION / MINE (ignores temp & moisture!)
  let mineSc = max(evalMineSuitability(dir3D, altNorm, coarseSlope, mineDensity, seed), paintedMine);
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

  // 5) RURAL SOLAR ARRAYS (synthetic/cybernetic or painted) OR RURAL AGRICULTURE (organic or painted)
  let agriIntensity = max(0.0, u.tileRelCam.w);
  let solarIntensity = max(0.0, -u.tileRelCam.w);
  let solarSc = max(
    select(0.0, evalSolarSuitability(dir3D, smp.y, u.sunDir.w, smp.z, solarIntensity, seed), solarIntensity > 0.01),
    paintedSolar
  );
  let agriSc = max(
    select(0.0, evalAgriSuitability(dir3D, smp.y, u.sunDir.w, smp.z, agriIntensity, seed), agriIntensity > 0.01),
    paintedAgri
  );
  if (!isIce && coarseSlope < 0.24 && altNorm <= 0.55 && solarSc > 0.34) {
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
  } else if (!isIce && coarseSlope < 0.24 && altNorm <= 0.55 && agriSc > 0.34) {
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

// ── Translucent Geodesic Dome Shell Compute Placement ───────────────────────
fn emitDome(posE: f32, baseY: f32, posN: f32, domeH: f32, domeR: f32, dState: f32, seedJ: f32, tintRgb: vec3<f32>, stylePacked: f32) {
  let slot = atomicAdd(&domeIndirectArgs[1u], 1u);
  if (slot >= DOME_MAX_INSTANCES) { return; }
  atomicAdd(&domeIndirectArgs[6u], 1u);
  var d: DomeInstance;
  d.posAndHeight = vec4<f32>(posE, baseY, posN, domeH);
  d.radMeta = vec4<f32>(domeR, dState, seedJ, 1.0);
  d.tintAndStyle = vec4<f32>(tintRgb, stylePacked);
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
  if (length(vec2<f32>(posE - camE, posN - camN)) > 24000.0) { return; }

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
  let dFlags = cityPointFlags(cp);
  let dState = select(select(select(select(1.0, 2.0, (dFlags & CITY_FLAG_UNDER_CONSTRUCTION) != 0u), 3.0, (dFlags & CITY_FLAG_BLUEPRINT) != 0u), 4.0, (dFlags & CITY_FLAG_HOLOGRAM_OK) != 0u), 5.0, (dFlags & CITY_FLAG_HOLOGRAM_BAD) != 0u);
  let lmD = cityPointLandmarkType(cp);
  if (lmD == 12u || lmD == 13u) {
    emitDome(posE, baseY - 1.5, posN, 76.0, 172.0, dState, cp.radiiAndMeta.y, vec3<f32>(0.0), 0.15);
    return;
  }
  if ((dFlags & CITY_FLAG_DOME_SHELL) != 0u) {
    let shellR = clamp(coreRM, 180.0, 1350.0);
    let customH = cp.spaceport.w;
    let shellH = select(max(135.0, shellR * 0.44), clamp(customH, 40.0, 520.0), customH > 1.0);
    let tier01 = clamp(cp.oceanPort.x, 0.0, 1.0);
    let isFlatTop = cp.oceanPort.y > 0.5;
    let stylePacked = tier01 * 0.95 + select(0.0, 2.0, isFlatTop);
    emitDome(posE, baseY - 2.5, posN, shellH, shellR, dState, cp.radiiAndMeta.y, cp.spaceport.xyz, stylePacked);
    return;
  }
  let domeR = clamp(coreRM * 1.10, 220.0, 580.0);
  let domeH = max(135.0, domeR * 0.42);
  emitDome(posE, baseY - 2.5, posN, domeH, domeR, dState, cp.radiiAndMeta.y, vec3<f32>(0.0), 0.25);

  // Two smaller suburban cluster domes, strictly avoiding any Spaceport launch pad!
  let subR = clamp(domeR * 0.36, 95.0, 190.0);
  let spPos = cp.spaceport.xyz;
  let spR = cp.spaceport.w;
  for (var k: u32 = 0u; k < 2u; k = k + 1u) {
    let ang = cp.radiiAndMeta.y * 6.2831853 + f32(k) * 2.399963 + 0.7;
    let sE = posE + cos(ang) * domeR * 1.48;
    let sN = posN + sin(ang) * domeR * 1.48;
    let sDir = normalize(u.anchorDir.xyz + (u.east.xyz * sE + u.north.xyz * sN) / R);
    if ((dFlags & CITY_FLAG_SPACEPORT) != 0u && spR > 0.0001 && length(sDir - spPos) < spR * 1.65) { continue; }
    let sr = findClipmapRing(sE, sN);
    if (sr.x < 0.0) { continue; }
    var sY = baseY;
    if ((cityPointFlags(cp) & CITY_FLAG_FLOATING) == 0u && u.colonyColor.w < 1.5) {
      let srb = u32(sr.x) * 4489u;
      sY = bakedSamples[srb + clamp(u32(floor(sr.z)), 0u, 65u) * 67u + clamp(u32(floor(sr.y)), 0u, 65u)].w;
    }
    emitDome(sE, sY - 2.0, sN, domeH * 0.46, subR, 0.0, fract(cp.radiiAndMeta.y + f32(k) * 0.37), vec3<f32>(0.0), 0.20);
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

  let isHeroSp = abs((inst.scaleYawSeedVar.w - 1.0) - 19.0) < 0.5 || (inst.scaleYawSeedVar.w - 1.0) >= 27.5;
  let altFade = 1.0 - smoothstep(select(11000.0, 15000.0, isHeroSp), select(26000.0, 34000.0, isHeroSp), max(0.0, u.cameraMeta.x));
  if (altFade <= 0.005) {
    out.pos = vec4<f32>(2.0, 2.0, -1.0, 1.0);
    return out;
  }

  let baseRel = vec3<f32>(inst.posAndHeight.x, inst.posAndHeight.y, -inst.posAndHeight.z) + u.tileRelCam.xyz;
  let camDist = length(baseRel);
  let lodScaleC = select(clamp(u.north.w, 0.35, 2.5), 1.0, u.north.w <= 0.001);
  let cityLodCut = 1800.0 * lodScaleC;
  let baseMaxR = select(max(CITY_SCATTER_RADIUS_M * 2.0, 7200.0), 24000.0, isHeroSp);
  let cityMaxR = baseMaxR * max(0.75, lodScaleC);
  if ((!isLod1 && camDist >= cityLodCut) || (isLod1 && (camDist < cityLodCut || camDist >= cityMaxR))) {
    out.pos = vec4<f32>(2.0, 2.0, -1.0, 1.0);
    return out;
  }

  let distFade = (1.0 - smoothstep(cityMaxR * 0.80, cityMaxR, camDist)) * altFade;
  if (distFade <= 0.005) {
    out.pos = vec4<f32>(2.0, 2.0, -1.0, 1.0);
    return out;
  }

  let footM = inst.scaleYawSeedVar.x;
  let bldgH = inst.posAndHeight.w * distFade;
  let yaw = inst.scaleYawSeedVar.y;
  let cy = cos(yaw);
  let sy = sin(yaw);

  let vIdSpan = inst.scaleYawSeedVar.w - 1.0;
  let isBridgeSpan = abs(vIdSpan - 44.0) < 0.5 || abs(vIdSpan - 48.0) < 0.5 || abs(vIdSpan - 49.0) < 0.5 || abs(vIdSpan - 50.0) < 0.5 || abs(vIdSpan - 52.0) < 0.5;
  let slopeTan = select(0.0, clamp(inst.scaleYawSeedVar.z, -0.65, 0.65), isBridgeSpan);
  let lp = vec3<f32>(in.pos.x * footM, in.pos.y * bldgH + (in.pos.z * footM) * slopeTan, in.pos.z * footM);
  let nSheared = select(in.normal, normalize(vec3<f32>(in.normal.x, in.normal.y, in.normal.z - in.normal.y * slopeTan)), isBridgeSpan);
  let rotPos = vec3<f32>(lp.x * cy - lp.z * sy, lp.y, lp.x * sy + lp.z * cy);
  let rotN = normalize(vec3<f32>(nSheared.x * cy - nSheared.z * sy, nSheared.y, nSheared.x * sy + nSheared.z * cy));
  let relPos = baseRel + rotPos;

  out.pos = u.viewProj * vec4<f32>(relPos, 1.0);
  out.relPos = relPos;
  out.normalLocal = rotN;
  out.uv = in.uv;
  out.localPosM = lp;
  out.cMeta = vec4<f32>(select(inst.scaleYawSeedVar.z, 0.25, isBridgeSpan), inst.scaleYawSeedVar.w - 1.0, camDist, bldgH);
  return out;
}

@vertex fn vs_city_lod0(in: CityVSIn, @builtin(instance_index) iid: u32) -> CityVSOut { return evalCityVS(in, iid, false); }
@vertex fn vs_city_lod1(in: CityVSIn, @builtin(instance_index) iid: u32) -> CityVSOut { return evalCityVS(in, iid, true); }

@fragment
fn fs_city(in: CityVSOut) -> @location(0) vec4<f32> {
  let matTag = in.uv.x;
  let rawSeed = in.cMeta.x;
  let isHoloBad = rawSeed >= 7.5;
  let isHoloOk = rawSeed >= 5.5 && rawSeed < 7.5;
  let isBlueprint = rawSeed >= 3.5 && rawSeed < 5.5;
  let isConstructing = rawSeed >= 1.5 && rawSeed < 3.5;
  let seedJ = select(select(select(select(rawSeed, rawSeed - 2.0, isConstructing), rawSeed - 4.0, isBlueprint), rawSeed - 6.0, isHoloOk), rawSeed - 8.0, isHoloBad);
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
  let lmVarId = u32(varIdF + 0.5);
  let isLandmark = lmVarId >= 28u && lmVarId <= 53u;
  let isRoof = abs(baseN.y) > 0.72;
  let sideAxis = select(in.localPosM.x, in.localPosM.z, abs(baseN.x) > abs(baseN.z));
  let sideT = select(vec3<f32>(1.0, 0.0, 0.0), vec3<f32>(0.0, 0.0, 1.0), abs(baseN.x) > abs(baseN.z));
  let weatherN = cityFbm3D(in.localPosM * 0.14 + vec3<f32>(seedJ * 11.3, 0.0, seedJ * 7.1), u.planet.planetSeed + 62119u, 2);

  var albedo = vec3<f32>(0.52, 0.54, 0.57);
  var specPower: f32 = mix(14.0, 56.0, techLevel);
  var specGain: f32 = mix(0.08, 0.34, techLevel);
  var emissive = vec3<f32>(0.0);

  if (matTag < 0.06) {
    // Poured architectural concrete / Spaceport reinforced apron deck
    let baseAO = mix(0.46, 1.0, smoothstep(0.0, 0.24, in.uv.y));
    let px = select(in.localPosM.x, sideAxis, !isRoof);
    let py = select(in.localPosM.z, in.localPosM.y, !isRoof);
    let uP = fract(px / 4.0);
    let vP = fract(py / 2.8);
    let seamX = min(uP, 1.0 - uP);
    let seamY = min(vP, 1.0 - vP);
    let seam = (1.0 - smoothstep(0.0, 0.032, seamX)) + (1.0 - smoothstep(0.0, 0.042, seamY));
    let seamClamped = clamp(seam, 0.0, 1.0) * detailFade;
    let panelTone = (hash3f(i32(floor(px / 4.0)), i32(floor(py / 2.8)), i32(seedJ * 313.0), u.planet.planetSeed + 60103u) - 0.5) * 0.10 * detailFade;
    let grime = (weatherN - 0.5) * 0.14 * mix(1.0, 0.5, in.uv.y);
    let tieDot = (1.0 - smoothstep(0.0, 0.045, length(vec2<f32>((uP - 0.5), (vP - 0.5)) * 1.4))) * microFade;
    var concCol = mix(vec3<f32>(0.42, 0.43, 0.44), vec3<f32>(0.58, 0.62, 0.66), techLevel * 0.62);
    concCol = concCol * (1.0 + panelTone + grime - seamClamped * 0.24 - tieDot * 0.14) * mix(0.90, 1.08, seedJ) * baseAO;
    if (isSpaceport && isRoof) {
      // Concrete apron expansion slabs + dual launch-pad scorch/blast rings + muted amber safety markings
      let padDistL = length(in.localPosM.xz - vec2<f32>(-88.0, 0.0));
      let padDistR = length(in.localPosM.xz - vec2<f32>(88.0, 0.0));
      let pDist = min(padDistL, padDistR);
      let scorch = (1.0 - smoothstep(10.0, 32.0, pDist)) * 0.42;
      let hazardRing = smoothstep(32.0, 34.0, pDist) * (1.0 - smoothstep(36.0, 38.0, pDist));
      let apronLine = smoothstep(0.46, 0.50, abs(fract(in.localPosM.x / 18.0) - 0.5)) * 0.08 * detailFade;
      concCol = mix(concCol, vec3<f32>(0.16, 0.15, 0.14), scorch);
      concCol = mix(concCol, vec3<f32>(0.76, 0.58, 0.22), hazardRing * 0.65);
      concCol = concCol * (1.0 - apronLine);
    } else if (isRoof) {
      // Gravel/membrane rooftop tiling & tar seams
      let roofGrain = (cityNoise3D(in.localPosM * 0.65, u.planet.planetSeed + 60719u) - 0.5) * 0.10 * detailFade;
      concCol = concCol * (0.86 + roofGrain);
    }
    // Subtle micro-normal bevel along panel joints
    if (detailFade > 0.05) {
      let bx = select(0.0, select(-1.0, 1.0, uP > 0.5) * (1.0 - smoothstep(0.0, 0.05, seamX)), seamX < 0.05);
      N = normalize(N + sideT * bx * 0.12 * detailFade);
    }
    albedo = concCol;
    specGain = mix(0.06, 0.16, techLevel);
  } else if (matTag < 0.18) {
    // Species organic shell with procedural chitin/bark/cellular micro-texture
    var orgCol = vec3<f32>(0.46, 0.36, 0.24);
    var orgTex: f32 = 0.0;
    if (archStyleId == 0u) {
      orgCol = vec3<f32>(0.50, 0.39, 0.24); // Hivemind amber-chitin
      let hexP = sin(sideAxis * 2.1) * sin(in.localPosM.y * 2.1 + floor(sideAxis * 0.66) * 1.57);
      orgTex = hexP * 0.12 * detailFade;
    } else if (archStyleId == 2u) {
      orgCol = mix(vec3<f32>(0.24, 0.48, 0.28), u.flora.rgb, 0.45); // Plantoid striated bark/vine
      orgTex = (sin(sideAxis * 3.2 + weatherN * 3.0) * 0.5) * 0.14 * detailFade;
    } else if (archStyleId == 3u) {
      orgCol = vec3<f32>(0.48, 0.33, 0.52); // Fungoid cellular pores
      orgTex = (cityNoise3D(in.localPosM * 0.85, u.planet.planetSeed + 61001u) - 0.5) * 0.24 * detailFade;
    }
    albedo = orgCol * (1.0 + orgTex + (weatherN - 0.5) * 0.12) * mix(0.84, 1.14, seedJ) * mix(0.62, 1.0, smoothstep(0.0, 0.24, in.uv.y));
    specGain = mix(0.08, 0.24, techLevel);
  } else if (matTag < 0.31) {
    // Multi-scale curtain-wall facade: floor spandrels, primary columns, secondary mullions, blinds & interior depth
    let floorH: f32 = 3.6;
    let bayW: f32 = 3.2;
    let floorIdx = floor(max(0.0, in.localPosM.y) / floorH);
    let fy = fract(max(0.0, in.localPosM.y) / floorH);
    let colIdx = floor((sideAxis + 120.0) / bayW);
    let fx = fract((sideAxis + 120.0) / bayW);
    let subFx = fract(fx * 2.0);
    let isPrimaryCol = fx < 0.08 || fx > 0.92;
    let isSecondaryMullion = subFx < 0.045 || subFx > 0.955;
    let isSpandrel = fy < 0.24 || fy > 0.88;
    let isWindow = !isRoof && !isPrimaryCol && !isSpandrel;

    var wallTint = mix(vec3<f32>(0.46, 0.48, 0.51), vec3<f32>(0.64, 0.69, 0.76), techLevel * 0.65);
    if (archStyleId == 1u) { wallTint = mix(vec3<f32>(0.18, 0.21, 0.25), vec3<f32>(0.30, 0.35, 0.42), techLevel); }
    else if (archStyleId == 3u) { wallTint = vec3<f32>(0.54, 0.36, 0.50); }
    else if (archStyleId == 4u) { wallTint = vec3<f32>(0.26, 0.45, 0.55); }
    wallTint = mix(wallTint, cityAccent * 0.62, 0.12 * seedJ);

    if (isWindow) {
      let winH = hash3f(i32(colIdx), i32(floorIdx), i32(seedJ * 997.0), u.planet.planetSeed + 61211u);
      let blindH = hash3f(i32(colIdx), i32(floorIdx), i32(seedJ * 419.0), u.planet.planetSeed + 61409u);
      let warmBias = hash3f(i32(colIdx), i32(floorIdx), 7, u.planet.planetSeed + 61603u);
      let inBlind = fy > (0.38 + blindH * 0.44);
      let sillAO = smoothstep(0.24, 0.36, fy);
      let fres = pow(1.0 - max(0.0, dot(N, V)), 3.2);
      let roomBase = mix(vec3<f32>(0.08, 0.13, 0.20), vec3<f32>(0.18, 0.22, 0.26), step(0.5, warmBias));
      let skyRefl = mix(roomBase, skyAmbient * 1.25, 0.42 + 0.48 * fres);
      var paneCol = mix(roomBase * 0.65, skyRefl, mix(0.65, 1.0, detailFade)) * mix(0.75, 1.0, sillAO);
      if (inBlind && detailFade > 0.15) {
        paneCol = mix(paneCol, mix(vec3<f32>(0.36, 0.34, 0.30), vec3<f32>(0.50, 0.54, 0.58), techLevel) * (0.45 + 0.55 * dayFactor), 0.32 * detailFade);
      }
      if (isSecondaryMullion && microFade > 0.05) {
        paneCol = mix(paneCol, wallTint * 0.72, 0.75 * microFade);
        specGain = 0.28;
      } else {
        specPower = 84.0;
        specGain = 0.80;
      }
      let isLit = winH < mix(0.08, 0.48, nightFactor);
      if (isLit && !isSecondaryMullion) {
        let roomTint = mix(vec3<f32>(1.0, 0.76, 0.42), vec3<f32>(0.70, 0.88, 1.0), warmBias * (0.35 + 0.65 * techLevel));
        let blindDim = select(1.0, 0.45, inBlind);
        emissive = mix(roomTint, techGlowCol, 0.25) * mix(0.08, 0.76, nightFactor) * blindDim * (0.65 + 0.35 * detailFade);
      }
      albedo = paneCol;
      if (microFade > 0.05) {
        let bev = select(0.0, select(-1.0, 1.0, fy > 0.55), fy < 0.29 || fy > 0.84);
        N = normalize(N + vec3<f32>(0.0, bev * 0.18 * microFade, 0.0));
      }
    } else {
      let spGrime = (weatherN - 0.5) * 0.12;
      albedo = wallTint * (1.0 + spGrime) * mix(0.84, 1.06, clamp(in.uv.y, 0.0, 1.0));
      if (isRoof) {
        let roofSeam = smoothstep(0.45, 0.50, abs(fract(in.localPosM.x / 4.0) - 0.5)) * 0.14 * detailFade;
        albedo = albedo * (0.86 - roofSeam);
      }
      specGain = mix(0.10, 0.24, techLevel);
    }
  } else if (matTag < 0.43) {
    // Rural barn wood planks / hay ridges
    let plank = abs(fract(sideAxis * 1.8) - 0.5);
    let plankSeam = 1.0 - smoothstep(0.40, 0.48, plank);
    albedo = mix(vec3<f32>(0.58, 0.25, 0.18), vec3<f32>(0.72, 0.62, 0.30), step(0.5, seedJ));
    albedo = albedo * (0.86 + 0.18 * plankSeam * detailFade + (weatherN - 0.5) * 0.10) * mix(0.84, 1.12, in.uv.y);
    specGain = 0.06;
  } else if (matTag < 0.56) {
    // Glass domes, observation cabs & greenhouses with structural ribs & sky Fresnel
    let ribX = 1.0 - smoothstep(0.0, 0.06, min(fract(in.localPosM.x * 0.35), 1.0 - fract(in.localPosM.x * 0.35)));
    let ribZ = 1.0 - smoothstep(0.0, 0.06, min(fract(in.localPosM.z * 0.35), 1.0 - fract(in.localPosM.z * 0.35)));
    let rib = clamp(max(ribX, ribZ), 0.0, 1.0) * detailFade * 0.65;
    let fres = pow(1.0 - max(0.0, dot(N, V)), 2.8);
    let glassBase = mix(vec3<f32>(0.18, 0.42, 0.46), skyAmbient * 1.18, 0.38 + 0.48 * fres);
    albedo = mix(glassBase, vec3<f32>(0.42, 0.48, 0.54), rib);
    specPower = 110.0;
    specGain = 0.90;
    emissive = mix(vec3<f32>(0.88, 0.94, 0.62), crispLed, techLevel) * mix(0.06, 0.30, nightFactor) * (1.0 - rib);
  } else if (matTag < 0.68) {
    // Stratified spoil heaps / ore stockpiles / excavated earth
    let strata = sin(in.localPosM.y * 1.8 + weatherN * 5.0) * 0.5 + 0.5;
    albedo = mix(vec3<f32>(0.34, 0.25, 0.19), vec3<f32>(0.54, 0.38, 0.25), mix(seedJ, strata, 0.45 * detailFade)) * mix(0.75, 1.10, in.uv.y);
    specGain = 0.05;
  } else if (matTag < 0.81) {
    // Corrugated / riveted brushed alloy cladding, silos, gantries & Spaceport hardware
    let rib = sin(sideAxis * 14.0) * 0.5 + 0.5;
    let pU = fract(sideAxis / 3.2);
    let pV = fract(in.localPosM.y / 3.2);
    let plateSeam = clamp((1.0 - smoothstep(0.0, 0.035, min(pU, 1.0 - pU))) + (1.0 - smoothstep(0.0, 0.035, min(pV, 1.0 - pV))), 0.0, 1.0) * detailFade;
    let wear = (weatherN - 0.5) * 0.16;
    var metalCol = mix(vec3<f32>(0.50, 0.54, 0.58), vec3<f32>(0.72, 0.76, 0.80), techLevel * 0.60);
    if (isSpaceport && in.uv.y > 0.12 && in.uv.y < 0.45) {
      // Subtle aerospace white-silver cryo tank finish
      metalCol = mix(metalCol, vec3<f32>(0.78, 0.80, 0.82), 0.42);
    }
    metalCol = metalCol * (0.92 + 0.08 * rib * microFade + wear - plateSeam * 0.20);
    if (microFade > 0.05) {
      N = normalize(N + sideT * (cos(sideAxis * 14.0) * 0.08 * microFade));
    }
    albedo = metalCol;
    specPower = 54.0;
    specGain = 0.56;
  } else if (matTag < 0.87) {
    // Riveted maritime hull skirts / piers / drydocks
    let pU = fract(sideAxis / 2.8);
    let pV = fract(in.localPosM.y / 2.2);
    let seam = clamp((1.0 - smoothstep(0.0, 0.04, min(pU, 1.0 - pU))) + (1.0 - smoothstep(0.0, 0.04, min(pV, 1.0 - pV))), 0.0, 1.0) * detailFade;
    albedo = vec3<f32>(0.24, 0.38, 0.46) * (1.0 - seam * 0.22 + (weatherN - 0.5) * 0.10) * mix(0.88, 1.12, seedJ);
    specPower = 44.0;
    specGain = 0.44;
  } else if (matTag < 0.95) {
    // Photovoltaic solar panels & heliostat mirrors: dark metallic cobalt/obsidian + high glint
    let pvGrid = (abs(fract(in.localPosM.x * 1.4) - 0.5) < 0.06) || (abs(fract(in.localPosM.z * 1.4) - 0.5) < 0.06);
    let pvBase = mix(vec3<f32>(0.04, 0.10, 0.22), vec3<f32>(0.07, 0.16, 0.32), seedJ);
    albedo = select(pvBase, pvBase + vec3<f32>(0.12, 0.16, 0.20), pvGrid && detailFade > 0.2);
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
    emissive = bCol * select(0.55 + 0.55 * pulse, 1.65, isSolarTower);
  }

  let H = normalize(L + V);
  let ndl = max(0.0, dot(N, L));
  let spec = pow(max(0.0, dot(N, H)), specPower) * specGain * dayFactor;
  if (isLandmark && !isBlueprint && !isConstructing) {
    if (lmVarId == 28u) {
      // University: warm limestone / terracotta campus with crisp sapphire observatory dome
      if (matTag < 0.06) { albedo = albedo * vec3<f32>(1.14, 1.06, 0.90); }
      else if (matTag >= 0.43 && matTag < 0.56) { albedo = vec3<f32>(0.24, 0.52, 0.78); }
      else if (matTag >= 0.95) { emissive = vec3<f32>(1.0, 0.85, 0.48) * 0.7; }
    } else if (lmVarId == 29u) {
      // Data Center: sleek gunmetal slate halls + electric cyan LED status bands
      if (matTag < 0.06 || (matTag >= 0.68 && matTag < 0.81)) { albedo = albedo * vec3<f32>(0.58, 0.64, 0.74); }
      else if (matTag >= 0.95) { albedo = vec3<f32>(0.18, 0.90, 1.0); emissive = vec3<f32>(0.18, 0.90, 1.0) * 1.45; }
    } else if (lmVarId == 30u) {
      // Trade Exchange: warm champagne marble plaza & gleaming gold-tinted glass atrium
      if (matTag < 0.06) { albedo = albedo * vec3<f32>(1.18, 1.10, 0.96); }
      else if (matTag >= 0.18 && matTag < 0.31) { albedo = mix(albedo, vec3<f32>(0.76, 0.64, 0.36), 0.32); }
      else if (matTag >= 0.43 && matTag < 0.56) { albedo = mix(albedo, vec3<f32>(0.88, 0.76, 0.42), 0.45); }
      else if (matTag >= 0.95) { emissive = vec3<f32>(1.0, 0.82, 0.32) * 0.95; }
    } else if (lmVarId == 31u) {
      // Alloy Foundry: dark weathered smelter steel + fiery molten-orange furnace beacons
      if (matTag < 0.06 || (matTag >= 0.68 && matTag < 0.81)) { albedo = albedo * vec3<f32>(0.68, 0.58, 0.52); }
      else if (matTag >= 0.95) { albedo = vec3<f32>(1.0, 0.42, 0.12); emissive = vec3<f32>(1.0, 0.46, 0.10) * 1.85; }
    } else if (lmVarId == 32u) {
      // Electronics Fab: crisp ultra-clean white/silver mega-hall + cyan gas spheres
      if (matTag < 0.06 || (matTag >= 0.68 && matTag < 0.81)) { albedo = mix(albedo, vec3<f32>(0.86, 0.90, 0.94), 0.55); }
      else if (matTag >= 0.43 && matTag < 0.56) { albedo = mix(albedo, vec3<f32>(0.42, 0.82, 0.96), 0.48); }
    } else if (lmVarId == 33u) {
      // Polymer Chemical Plant: industrial slate-teal towers + warm amber refinery flare
      if (matTag >= 0.68 && matTag < 0.81) { albedo = albedo * vec3<f32>(0.76, 0.90, 0.94); }
      else if (matTag >= 0.95) { albedo = vec3<f32>(1.0, 0.62, 0.16); emissive = vec3<f32>(1.0, 0.58, 0.12) * 1.95; }
    } else if (lmVarId == 34u) {
      // Deep Core Mine: heavy safety-yellow / oxidized steel drill derrick
      if (matTag >= 0.68 && matTag < 0.81) { albedo = mix(albedo, vec3<f32>(0.86, 0.68, 0.22), 0.42); }
      else if (matTag >= 0.95) { albedo = vec3<f32>(0.76, 0.96, 0.28); emissive = vec3<f32>(0.68, 0.94, 0.22) * 1.25; }
    } else if (lmVarId == 39u) {
      // Floating Farm: hexagonal marine hull, lush green/golden crop rows, tilled loam, classic red farmhouse barn & greenhouse
      if (matTag >= 0.06 && matTag < 0.18) {
        let rowStripe = fract((in.localPosM.x + in.localPosM.z * 0.25) * 0.14);
        let plotPick = step(0.0, in.localPosM.x);
        let greenCrop = mix(vec3<f32>(0.22, 0.52, 0.18), vec3<f32>(0.32, 0.64, 0.24), smoothstep(0.2, 0.8, rowStripe));
        let goldCrop = mix(vec3<f32>(0.68, 0.58, 0.22), vec3<f32>(0.78, 0.68, 0.28), smoothstep(0.2, 0.8, rowStripe));
        albedo = mix(greenCrop, goldCrop, plotPick * 0.65);
        specGain = 0.05;
      } else if (matTag >= 0.56 && matTag < 0.68) {
        albedo = vec3<f32>(0.30, 0.21, 0.14);
        specGain = 0.04;
      } else if (matTag >= 0.31 && matTag < 0.43) {
        albedo = vec3<f32>(0.58, 0.20, 0.15);
      } else if (matTag < 0.06) {
        albedo = mix(albedo, vec3<f32>(0.74, 0.76, 0.78), 0.35);
      } else if (matTag >= 0.43 && matTag < 0.56) {
        albedo = mix(albedo, vec3<f32>(0.68, 0.86, 0.90), 0.45);
        emissive = vec3<f32>(0.92, 0.95, 0.65) * mix(0.04, 0.45, nightFactor);
      }
    } else if (lmVarId == 40u) {
      // Floating Habitat (Suburb): hexagonal marine hull, green lawns & yard trees, coastal stucco houses & terracotta/slate pitched roofs
      if (matTag >= 0.06 && matTag < 0.18) {
        let lawnVar = 0.92 + 0.16 * cityNoise3D(in.localPosM * 0.22, u.planet.planetSeed + 64123u);
        albedo = vec3<f32>(0.24, 0.50, 0.22) * lawnVar;
        specGain = 0.04;
      } else if (matTag >= 0.31 && matTag < 0.43) {
        let roofTone = step(0.5, fract((in.localPosM.x * 0.06 + in.localPosM.z * 0.08)));
        albedo = mix(vec3<f32>(0.56, 0.28, 0.20), vec3<f32>(0.32, 0.36, 0.42), roofTone);
      } else if (matTag >= 0.18 && matTag < 0.31) {
        albedo = mix(albedo, vec3<f32>(0.88, 0.86, 0.80), 0.42);
      } else if (matTag < 0.06) {
        albedo = mix(albedo, vec3<f32>(0.78, 0.80, 0.82), 0.38);
      } else if (matTag >= 0.95) {
        emissive = vec3<f32>(1.0, 0.84, 0.46) * mix(0.12, 0.95, nightFactor);
      }
    } else if (lmVarId == 41u) {
      // Floating Factory: maritime gunmetal hull + industrial safety-amber crane steel
      if (matTag >= 0.68 && matTag < 0.81) { albedo = mix(albedo, vec3<f32>(0.86, 0.60, 0.18), 0.38); }
      else if (matTag >= 0.95) { albedo = vec3<f32>(1.0, 0.62, 0.16); emissive = vec3<f32>(1.0, 0.58, 0.12) * 1.45; }
    } else if (lmVarId == 42u) {
      // Offshore Oil Rig: red-orange/gunmetal rig steel & fiery orange flare beacon
      if (matTag >= 0.68 && matTag < 0.81) { albedo = mix(albedo, vec3<f32>(0.76, 0.30, 0.16), 0.44); }
      else if (matTag >= 0.95) {
        albedo = vec3<f32>(1.0, 0.44, 0.10);
        emissive = vec3<f32>(1.0, 0.44, 0.10) * 2.10;
      }
    } else if (lmVarId == 43u) {
      // Tidal Power Platform: clean marine white/teal turbines & cyan grid beacon
      if (matTag >= 0.68 && matTag < 0.81) { albedo = mix(albedo, vec3<f32>(0.72, 0.86, 0.90), 0.45); }
      else if (matTag >= 0.43 && matTag < 0.56) { albedo = mix(albedo, vec3<f32>(0.22, 0.82, 0.88), 0.40); }
      else if (matTag >= 0.95) { albedo = vec3<f32>(0.22, 0.94, 1.0); emissive = vec3<f32>(0.22, 0.94, 1.0) * 1.40; }
    } else if (lmVarId == 44u) {
      // Modular Bridge Span: dark asphalt top roadway w/ dashed yellow centerline + galvanized steel trusses
      if (isRoof && matTag < 0.06 && abs(in.localPosM.x) < 10.0 && in.localPosM.y >= -0.6) {
        var deckCol = vec3<f32>(0.15, 0.16, 0.18);
        let dash = step(0.45, fract(in.localPosM.z * 0.08));
        if (abs(in.localPosM.x) < 0.48 && dash > 0.5) {
          deckCol = vec3<f32>(0.92, 0.74, 0.22);
        } else if (abs(abs(in.localPosM.x) - 8.2) < 0.36) {
          deckCol = vec3<f32>(0.88, 0.90, 0.92);
        }
        albedo = deckCol;
      } else if (matTag >= 0.68 && matTag < 0.81) {
        albedo = mix(albedo, vec3<f32>(0.62, 0.66, 0.70), 0.55);
      } else if (matTag >= 0.95) {
        albedo = vec3<f32>(1.0, 0.86, 0.56);
        emissive = vec3<f32>(1.0, 0.84, 0.50) * mix(0.25, 1.35, nightFactor);
      }
    } else if (lmVarId == 45u) {
      // Cable-Stayed Bridge Pylon: architectural light-grey concrete, bright steel cables, pulsing red-orange beacons
      if (matTag < 0.06) {
        albedo = mix(albedo, vec3<f32>(0.78, 0.80, 0.82), 0.45);
      } else if (matTag >= 0.68 && matTag < 0.81) {
        albedo = mix(albedo, vec3<f32>(0.82, 0.85, 0.88), 0.60);
      } else if (matTag >= 0.95) {
        let blink = 0.45 + 0.55 * sin(u.cameraMeta.w * 4.2);
        albedo = vec3<f32>(1.0, 0.28, 0.14);
        emissive = vec3<f32>(1.0, 0.26, 0.10) * (1.5 * blink);
      }
    } else if (lmVarId == 46u) {
      // Reinforced-Concrete Tunnel Portal: light concrete headwall, pitch-dark bore interior, steel vent louvers, clearance beacons
      if (matTag >= 0.56 && matTag < 0.68) {
        albedo = vec3<f32>(0.015, 0.018, 0.024);
        specGain = 0.0;
        emissive = vec3<f32>(0.0);
      } else if (matTag < 0.06) {
        albedo = mix(albedo, vec3<f32>(0.72, 0.74, 0.76), 0.45);
      } else if (matTag >= 0.68 && matTag < 0.81) {
        albedo = mix(albedo, vec3<f32>(0.30, 0.34, 0.38), 0.45);
      } else if (matTag >= 0.95) {
        albedo = vec3<f32>(1.0, 0.80, 0.28);
        emissive = vec3<f32>(1.0, 0.78, 0.26) * 1.45;
      }
    } else if (lmVarId == 47u) {
      // High-Voltage Transmission Pylon: galvanized steel lattice + glowing amber transmission beacons
      if (matTag >= 0.68 && matTag < 0.81) {
        albedo = mix(albedo, vec3<f32>(0.72, 0.76, 0.80), 0.58);
      } else if (matTag >= 0.95) {
        albedo = vec3<f32>(1.0, 0.78, 0.20);
        emissive = vec3<f32>(1.0, 0.76, 0.18) * 1.55;
      }
    } else if (lmVarId == 48u) {
      // Steel Tied-Arch Bridge Span: asphalt roadway + architectural silver-blue steel arches + warm sodium lights
      if (isRoof && matTag < 0.06 && abs(in.localPosM.x) < 10.0 && in.localPosM.y >= -0.6) {
        var deckCol = vec3<f32>(0.15, 0.16, 0.18);
        let dash = step(0.45, fract(in.localPosM.z * 0.08));
        if (abs(in.localPosM.x) < 0.48 && dash > 0.5) {
          deckCol = vec3<f32>(0.92, 0.74, 0.22);
        } else if (abs(abs(in.localPosM.x) - 8.2) < 0.36) {
          deckCol = vec3<f32>(0.88, 0.90, 0.92);
        }
        albedo = deckCol;
      } else if (matTag >= 0.68 && matTag < 0.81) {
        albedo = mix(albedo, vec3<f32>(0.52, 0.64, 0.76), 0.60);
      } else if (matTag >= 0.95) {
        albedo = vec3<f32>(1.0, 0.84, 0.52);
        emissive = vec3<f32>(1.0, 0.82, 0.48) * mix(0.28, 1.35, nightFactor);
      }
    } else if (lmVarId == 49u) {
      // Precast Concrete Highway Viaduct Span: asphalt roadway + bright precast concrete + crisp warm-white median LEDs
      if (isRoof && matTag < 0.06 && abs(in.localPosM.x) < 10.0 && in.localPosM.y >= -0.6) {
        var deckCol = vec3<f32>(0.15, 0.16, 0.18);
        let dash = step(0.45, fract(in.localPosM.z * 0.08));
        if (abs(in.localPosM.x) < 0.48 && dash > 0.5) {
          deckCol = vec3<f32>(0.92, 0.74, 0.22);
        } else if (abs(abs(in.localPosM.x) - 8.2) < 0.36) {
          deckCol = vec3<f32>(0.88, 0.90, 0.92);
        }
        albedo = deckCol;
      } else if (matTag < 0.06) {
        albedo = mix(albedo, vec3<f32>(0.78, 0.79, 0.77), 0.50);
      } else if (matTag >= 0.95) {
        albedo = vec3<f32>(1.0, 0.96, 0.86);
        emissive = vec3<f32>(1.0, 0.95, 0.84) * mix(0.24, 1.35, nightFactor);
      }
    } else if (lmVarId == 50u) {
      // Heavy Industrial Steel Through-Truss Bridge Span: asphalt roadway + weathered oxide-red steel + amber clearance beacons
      if (isRoof && matTag < 0.06 && abs(in.localPosM.x) < 10.0 && in.localPosM.y >= -0.6) {
        var deckCol = vec3<f32>(0.15, 0.16, 0.18);
        let dash = step(0.45, fract(in.localPosM.z * 0.08));
        if (abs(in.localPosM.x) < 0.48 && dash > 0.5) {
          deckCol = vec3<f32>(0.92, 0.74, 0.22);
        } else if (abs(abs(in.localPosM.x) - 8.2) < 0.36) {
          deckCol = vec3<f32>(0.88, 0.90, 0.92);
        }
        albedo = deckCol;
      } else if (matTag >= 0.68 && matTag < 0.81) {
        albedo = mix(albedo, vec3<f32>(0.54, 0.24, 0.18), 0.62);
      } else if (matTag < 0.06) {
        albedo = mix(albedo, vec3<f32>(0.68, 0.66, 0.62), 0.42);
      } else if (matTag >= 0.95) {
        albedo = vec3<f32>(1.0, 0.72, 0.18);
        emissive = vec3<f32>(1.0, 0.68, 0.16) * mix(0.32, 1.55, nightFactor);
      }
    } else if (lmVarId == 51u) {
      // Oxygen / MOXIE Electrolysis Plant: aerospace white-silver alloy, icy-cyan cryo O₂ spheres, slate concrete pad, cyan beacons
      if (matTag < 0.06) {
        albedo = mix(albedo, vec3<f32>(0.48, 0.53, 0.58), 0.55);
      } else if (matTag >= 0.43 && matTag < 0.56) {
        albedo = mix(vec3<f32>(0.56, 0.88, 0.98), skyAmbient * 1.15, 0.25);
        specPower = 96.0;
        specGain = 0.85;
      } else if (matTag >= 0.68 && matTag < 0.81) {
        albedo = mix(albedo, vec3<f32>(0.84, 0.89, 0.94), 0.62);
      } else if (matTag >= 0.95) {
        albedo = vec3<f32>(0.16, 0.90, 1.0);
        emissive = vec3<f32>(0.14, 0.88, 1.0) * 1.45;
      }
    } else if (lmVarId == 52u) {
      // 3D Pressurized Transit Tube Span: dark concrete bed, glossy sky-cyan glass barrel canopy, white-titanium ribs, cyan beacons
      if (matTag < 0.06) {
        albedo = mix(albedo, vec3<f32>(0.24, 0.27, 0.31), 0.55);
      } else if (matTag >= 0.43 && matTag < 0.56) {
        let fresTube = pow(1.0 - max(0.0, dot(N, V)), 2.4);
        albedo = mix(vec3<f32>(0.22, 0.56, 0.72), skyAmbient * 1.25, 0.35 + 0.50 * fresTube);
        specPower = 120.0;
        specGain = 0.95;
        emissive = vec3<f32>(0.26, 0.78, 0.95) * mix(0.14, 0.68, nightFactor);
      } else if (matTag >= 0.68 && matTag < 0.81) {
        albedo = mix(albedo, vec3<f32>(0.84, 0.88, 0.92), 0.65);
      } else if (matTag >= 0.95) {
        albedo = vec3<f32>(0.22, 0.92, 1.0);
        emissive = vec3<f32>(0.22, 0.92, 1.0) * mix(0.65, 1.65, nightFactor);
      }
    } else if (lmVarId == 53u) {
      // Modular Frontier Initial Outpost Base: muted regolith-concrete apron, ivory-white aerospace
      // composite pressure hulls, dark hangar bay doors, faceted steel-blue geodesic glass atrium dome
      // with mullion grid & warm interior night glow, sapphire PV solar strips, crimson airlock collar,
      // and warm-white floodlights / cyan-amber beacons.
      if (matTag < 0.06) {
        albedo = mix(albedo, vec3<f32>(0.48, 0.44, 0.40), 0.52);
        specGain = 0.06;
      } else if (matTag >= 0.18 && matTag < 0.31) {
        albedo = vec3<f32>(0.10, 0.12, 0.15);
        specPower = 48.0;
        specGain = 0.36;
        emissive = vec3<f32>(0.98, 0.80, 0.48) * mix(0.02, 0.35, nightFactor);
      } else if (matTag >= 0.31 && matTag < 0.43) {
        // Aerospace crimson docking ring collar & utility cargo accents
        albedo = vec3<f32>(0.74, 0.20, 0.16);
        specGain = 0.22;
      } else if (matTag >= 0.43 && matTag < 0.56) {
        let fresAtrium = pow(1.0 - max(0.0, dot(N, V)), 2.2);
        let az = atan2(in.localPosM.z, in.localPosM.x);
        let elev = in.localPosM.y;
        let d1 = abs(fract(az * 2.546 + elev * 0.055) - 0.5);
        let d2 = abs(fract(az * 2.546 - elev * 0.055) - 0.5);
        let mullion = step(0.45, max(d1, d2));
        let glassCol = mix(vec3<f32>(0.18, 0.30, 0.42), skyAmbient * 1.15, 0.25 + 0.52 * fresAtrium);
        albedo = mix(glassCol, vec3<f32>(0.68, 0.74, 0.80), mullion * 0.65);
        specPower = 110.0;
        specGain = 0.90 * (1.0 - mullion * 0.7);
        emissive = vec3<f32>(1.0, 0.84, 0.56) * mix(0.06, 0.55, nightFactor) * (1.0 - mullion * 0.8);
      } else if (matTag >= 0.68 && matTag < 0.81) {
        albedo = mix(albedo, vec3<f32>(0.90, 0.88, 0.82), 0.76);
        specPower = 38.0;
        specGain = 0.24;
      } else if (matTag >= 0.86 && matTag < 0.94) {
        let cellG = max(
          step(0.90, fract(in.localPosM.x * 0.45)),
          step(0.90, fract(in.localPosM.z * 0.45))
        );
        albedo = mix(vec3<f32>(0.05, 0.11, 0.26), vec3<f32>(0.34, 0.44, 0.58), cellG * 0.55);
        specPower = 96.0;
        specGain = 0.78;
      } else if (matTag >= 0.95) {
        albedo = vec3<f32>(1.0, 0.94, 0.80);
        emissive = vec3<f32>(1.0, 0.92, 0.76) * mix(0.75, 1.85, nightFactor);
      }
    }
  }
  var lit = albedo * (skyAmbient * (0.36 + 0.28 * max(0.0, N.y)) + starTint * ndl * 1.18) + starTint * spec + emissive;
  if (isConstructing) {
    let scaf = step(0.65, fract(in.localPosM.y * 0.25)) + step(0.75, fract((in.localPosM.x + in.localPosM.z) * 0.18));
    let scafCol = mix(vec3<f32>(0.32, 0.34, 0.38), vec3<f32>(0.96, 0.66, 0.16), clamp(scaf, 0.0, 1.0));
    lit = mix(lit * 0.55, scafCol, 0.62);
  } else if (isBlueprint) {
    let edgeGlow = pow(1.0 - max(0.0, dot(N, V)), 1.6);
    lit = mix(vec3<f32>(0.08, 0.52, 0.84), vec3<f32>(0.42, 0.94, 1.0), edgeGlow);
  } else if (isHoloOk) {
    let scan = 0.72 + 0.28 * sin(in.localPosM.y * 0.32 - u.cameraMeta.w * 5.0);
    let edgeGlow = pow(1.0 - max(0.0, dot(N, V)), 1.5);
    lit = mix(vec3<f32>(0.06, 0.66, 0.38), vec3<f32>(0.36, 1.0, 0.66), edgeGlow) * scan;
  } else if (isHoloBad) {
    let scan = 0.72 + 0.28 * sin(in.localPosM.y * 0.32 - u.cameraMeta.w * 6.5);
    let edgeGlow = pow(1.0 - max(0.0, dot(N, V)), 1.5);
    lit = mix(vec3<f32>(0.78, 0.12, 0.16), vec3<f32>(1.0, 0.38, 0.32), edgeGlow) * scan;
  }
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
  @location(4) dMeta: vec2<f32>, // .x = alphaFade, .y = dState
  @location(5) dTint: vec4<f32>, // .rgb = custom tint, .w = tier01*0.95 + (isFlatTop ? 2.0 : 0.0)
};

fn evalDomeVS(in: CityVSIn, iid: u32, isLod1: bool) -> DomeVSOut {
  let inst = domeInstances[iid];
  var out: DomeVSOut;
  if (inst.radMeta.w < 0.5) {
    out.pos = vec4<f32>(2.0, 2.0, -1.0, 1.0);
    return out;
  }
  let altFade = 1.0 - smoothstep(5500.0, 12500.0, max(0.0, u.cameraMeta.x));
  if (altFade <= 0.005) {
    out.pos = vec4<f32>(2.0, 2.0, -1.0, 1.0);
    return out;
  }
  let baseRel = vec3<f32>(inst.posAndHeight.x, inst.posAndHeight.y, -inst.posAndHeight.z) + u.tileRelCam.xyz;
  let camDist = length(baseRel);
  if ((!isLod1 && camDist >= 620.0) || (isLod1 && (camDist < 620.0 || camDist >= 12000.0))) {
    out.pos = vec4<f32>(2.0, 2.0, -1.0, 1.0);
    return out;
  }
  let r = inst.radMeta.x;
  let h = inst.posAndHeight.w;
  let isFlatTop = inst.tintAndStyle.w >= 1.5;
  var posYUnit = in.pos.y;
  var nLocal = vec3<f32>(in.normal.x * h, in.normal.y * r, in.normal.z * h);
  if (isFlatTop) {
    // Flat-topped crater dome canopy with crisp level roof plateau & beveled rim
    posYUnit = min(in.pos.y, 0.56) / 0.56;
    if (in.pos.y >= 0.55) {
      nLocal = vec3<f32>(0.0, 1.0, 0.0);
    }
  }
  let lp = vec3<f32>(in.pos.x * r, posYUnit * h, in.pos.z * r);
  let relPos = baseRel + lp;
  out.pos = u.viewProj * vec4<f32>(relPos, 1.0);
  out.relPos = relPos;
  out.normalLocal = normalize(nLocal);
  out.uv = in.uv;
  out.objPos = in.pos;
  out.dMeta = vec2<f32>(altFade, inst.radMeta.y);
  out.dTint = inst.tintAndStyle;
  return out;
}

@vertex fn vs_dome_lod0(in: CityVSIn, @builtin(instance_index) iid: u32) -> DomeVSOut { return evalDomeVS(in, iid, false); }
@vertex fn vs_dome_lod1(in: CityVSIn, @builtin(instance_index) iid: u32) -> DomeVSOut { return evalDomeVS(in, iid, true); }

@fragment
fn fs_dome(in: DomeVSOut) -> @location(0) vec4<f32> {
  let techLevel = clamp(u.colonyStyle.y, 0.0, 1.0);
  let isFlatTop = in.dTint.w >= 1.5;
  let tier01 = clamp(select(in.dTint.w, in.dTint.w - 2.0, isFlatTop) / 0.95, 0.0, 1.0);
  let N = normalize(in.normalLocal);
  let V = normalize(-in.relPos);
  let L = normalize(u.sunDir.xyz);
  let H = normalize(L + V);
  let fresnel = pow(1.0 - max(0.0, dot(N, V)), 2.2);
  let dayFactor = smoothstep(-0.16, 0.28, L.y);
  let nightFactor = 1.0 - smoothstep(-0.10, 0.22, L.y);

  // Structural ribs & collar thicken continuously with environmental tier01
  let latGrid = abs(fract(in.uv.y * 8.0) - 0.5);
  let ang = atan2(in.objPos.z, in.objPos.x);
  let lonGrid = abs(fract(ang * 2.546) - 0.5);
  let poleFade = smoothstep(0.08, 0.26, length(in.objPos.xz));
  let baseRibW = mix(0.064, 0.018, techLevel) * mix(1.0, 2.25, tier01);
  let gridDist = min(latGrid, mix(1.0, lonGrid, poleFade));
  let ribStrength = (1.0 - smoothstep(baseRibW * 0.5, baseRibW, gridDist)) * mix(0.92, 0.28, techLevel * (1.0 - tier01 * 0.7));
  let collarBand = 1.0 - smoothstep(mix(0.04, 0.12, tier01), mix(0.06, 0.15, tier01), in.uv.y);

  let dState = in.dMeta.y;
  let isDomeHoloBad = dState >= 4.5;
  let isDomeHoloOk = dState >= 3.5 && dState < 4.5;
  let isDomeBlueprint = dState >= 2.5 && dState < 3.5;
  let isDomeConstructing = dState >= 1.5 && dState < 2.5;
  let hasCustomTint = dot(in.dTint.rgb, in.dTint.rgb) > 0.001;
  var glassCol = select(mix(vec3<f32>(0.38, 0.78, 0.94), u.atmo.rgb, 0.30), in.dTint.rgb, hasCustomTint);
  var ribCol = mix(vec3<f32>(0.54, 0.60, 0.66), vec3<f32>(0.76, 0.90, 0.98), techLevel);
  if (hasCustomTint) {
    ribCol = mix(ribCol, in.dTint.rgb, 0.32);
  }
  let collarCol = mix(vec3<f32>(0.28, 0.32, 0.36), vec3<f32>(0.18, 0.20, 0.24), tier01);
  var holoPulse: f32 = 1.0;
  if (isDomeConstructing) {
    glassCol = vec3<f32>(0.92, 0.64, 0.18);
    ribCol = vec3<f32>(0.98, 0.74, 0.22);
  } else if (isDomeBlueprint) {
    glassCol = vec3<f32>(0.22, 0.86, 1.0);
    ribCol = vec3<f32>(0.48, 0.96, 1.0);
  } else if (isDomeHoloOk) {
    holoPulse = 0.78 + 0.22 * sin(u.cameraMeta.w * 5.0 + in.uv.y * 18.0);
    glassCol = vec3<f32>(0.10, 0.88, 0.48);
    ribCol = vec3<f32>(0.38, 1.0, 0.66);
  } else if (isDomeHoloBad) {
    holoPulse = 0.78 + 0.22 * sin(u.cameraMeta.w * 6.5 + in.uv.y * 18.0);
    glassCol = vec3<f32>(0.92, 0.16, 0.20);
    ribCol = vec3<f32>(1.0, 0.38, 0.34);
  }
  let spec = pow(max(0.0, dot(N, H)), 72.0) * (0.82 + tier01 * 0.28) * dayFactor;
  let nightGlow = mix(vec3<f32>(0.95, 0.80, 0.48), vec3<f32>(0.42, 0.88, 1.0), techLevel) * nightFactor * 0.28;
  var col = mix(glassCol * (0.35 + 0.65 * dayFactor) + vec3<f32>(spec) + nightGlow, ribCol, ribStrength) * holoPulse;
  col = mix(col, collarCol, collarBand * select(0.88, 0.35, isDomeHoloOk || isDomeHoloBad));
  let tierGlassBoost = tier01 * 0.14;
  let baseAlpha = select(0.10 + tierGlassBoost + fresnel * 0.38 + ribStrength * 0.52 + collarBand * 0.28, 0.10 + fresnel * 0.28 + ribStrength * 0.65, isDomeConstructing || isDomeBlueprint || isDomeHoloOk || isDomeHoloBad);
  let alpha = clamp(baseAlpha * in.dMeta.x, 0.0, 0.86);
  return vec4<f32>(col, alpha);
}
