// Zook Astro — Stage 5 GPU-Driven Procedural Rocks & Fractured Icebergs (WGSL)
//
// Concatenated after `samplePlanet.wgsl` and `planetCellNoise.wgsl`.
// Zero external baked textures — 100% procedural WGSL/compute:
//   - Rocks (`cs_place_rocks`): 4 m planet-anchored snapped cells (96×96 = ±192 m),
//     biased toward steeper slopes, ridges, crater rims & scree; sunk 15–25% below ground;
//     partially blends up-vector toward terrain normal; 4 deformed icosphere variants × 2 LODs.
//     Fragment shader: object-space 3D triplanar fBm/strata, Voronoi micro-normal bump faded
//     by `1 - smoothstep(20, 150, dist)`, and upward-facing biome dust/snow/moss cap
//     (`smoothstep(0.55, 0.85, worldNormal.y)`).
//   - Icebergs (`cs_place_icebergs`): 32 m planet-anchored snapped cells (96×96 = ±1536 m),
//     strictly where `elevation < seaLevel` and near/below freezing; 2 fractured deep-keel
//     variants × 2 LODs. Slow per-instance bob/tilt, snow top, glacial blue vertical faces,
//     view-dependent fake subsurface glow, and dark wet glossy rim above waterline.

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
  colonyMeta: vec4<f32>,
  colonyColor: vec4<f32>,
  colonyStyle: vec4<f32>,
  auroraLight: vec4<f32>,
  auroraDir: vec4<f32>,
};

struct RockInstance {
  // .x = dxEastM, .y = heightM - sinkM, .z = dzNorthM, .w = radiusM
  posAndScale: vec4<f32>,
  // .x = yawRad, .y = tintJitter, .z = capBiomeType (0=dust,1=moss,2=snow), .w = variantId+1
  yawTintCapVar: vec4<f32>,
  // .xyz = terrain normal in render frame, .w = up-vector blend weight [0.35..0.65]
  terrainNormalBlend: vec4<f32>,
};

struct IcebergInstance {
  // .x = dxEastM, .y = -curDrop (seaLevel), .z = dzNorthM, .w = bergHeightM
  posAndHeight: vec4<f32>,
  // .x = widthScale, .y = yawRad, .z = bobPhase, .w = variantId+1
  scaleYawPhaseVar: vec4<f32>,
};

struct ClipmapRingMeta {
  originCellSkirt: vec4<f32>,
  innerBounds: vec4<f32>,
  morphMeta: vec4<u32>,
  flags: vec4<u32>,
};

const ROCK_VARIANT_COUNT: u32 = 4u;
const ROCK_MAX_PER_VAR: u32 = 4096u;
const ROCK_SCATTER_RADIUS_M: f32 = 440.0;

const ICE_VARIANT_COUNT: u32 = 4u;
const ICE_MAX_PER_VAR: u32 = 2048u;
const ICE_SCATTER_RADIUS_M: f32 = 2016.0;

@group(0) @binding(0) var<uniform> u: TerrainUniforms;
@group(0) @binding(1) var<storage, read> ringMeta: array<ClipmapRingMeta>;
@group(0) @binding(2) var<storage, read> bakedSamples: array<vec4<f32>>;
@group(0) @binding(3) var<storage, read> bakedLandforms: array<vec4<f32>>;
@group(0) @binding(4) var<storage, read> bakedNormals: array<vec4<f32>>;
@group(0) @binding(5) var<storage, read_write> rockPlaceOut: array<RockInstance>;
@group(0) @binding(6) var<storage, read_write> rockIndirectArgs: array<atomic<u32>>;
@group(0) @binding(7) var<storage, read_write> icePlaceOut: array<IcebergInstance>;
@group(0) @binding(8) var<storage, read_write> iceIndirectArgs: array<atomic<u32>>;
@group(0) @binding(9) var<storage, read> rockInstances: array<RockInstance>;
@group(0) @binding(10) var<storage, read> iceInstances: array<IcebergInstance>;
@group(0) @binding(11) var<storage, read> settlement: SettlementBuffer;
@group(0) @binding(12) var<storage, read> cityFootprintGrid: array<vec4<f32>>;
@group(1) @binding(0) var pbrAlbedoTex: texture_2d_array<f32>;
@group(1) @binding(1) var pbrNormalTex: texture_2d_array<f32>;
@group(1) @binding(2) var pbrSampler: sampler;

fn rockBlockedByRoadOrBuilding(posE: f32, posN: f32, rockDir: vec3<f32>, cityCount: u32) -> bool {
  let padRad = 4.0 / max(u.anchorDir.w, 1000.0);
  let hdrInter = min(u32(max(0.0, settlement.roads[0].aAndWidth.x) + 0.5), MAX_ROAD_SEGMENTS - 1u);
  let hdrTotal = min(u32(max(0.0, settlement.roads[0].aAndWidth.y) + 0.5), MAX_ROAD_SEGMENTS - 1u);
  for (var ri: u32 = 1u; ri <= hdrInter; ri = ri + 1u) {
    let seg = settlement.roads[ri];
    let a = seg.aAndWidth.xyz;
    let b = seg.bAndType.xyz;
    let clr = seg.aAndWidth.w * 1.15 + padRad;
    if (length(rockDir - (a + b) * 0.5) > length(b - a) * 0.5 + clr) { continue; }
    if (distToRoadSegment(rockDir, a, b) < clr) { return true; }
  }
  for (var ci: u32 = 0u; ci < cityCount; ci = ci + 1u) {
    let cp = settlement.cities[ci];
    let rOff = cityRoadOffset(cp);
    let rCnt = cityRoadCount(cp);
    if (rCnt > 0u && length(rockDir - cp.dirAndCore.xyz) < cp.radiiAndMeta.x * 1.45) {
      let rEnd = min(rOff + rCnt, hdrTotal + 1u);
      for (var lri: u32 = rOff; lri < rEnd; lri = lri + 1u) {
        let seg = settlement.roads[lri];
        let a = seg.aAndWidth.xyz;
        let b = seg.bAndType.xyz;
        let clr = seg.aAndWidth.w * 1.15 + padRad;
        if (length(rockDir - (a + b) * 0.5) > length(b - a) * 0.5 + clr) { continue; }
        if (distToRoadSegment(rockDir, a, b) < clr) { return true; }
      }
    }
  }
  let ad = u.anchorDir.xyz;
  let absA = abs(ad);
  let camE0 = ringMeta[0].originCellSkirt.x;
  let camN0 = ringMeta[0].originCellSkirt.y;
  let p0 = splitPlanetCell(u.anchorCell.xyz, u.anchorFrac.xyz, camE0 * u.east.xyz + camN0 * u.north.xyz, 0u);
  let pR = splitPlanetCell(u.anchorCell.xyz, u.anchorFrac.xyz, posE * u.east.xyz + posN * u.north.xyz, 0u);
  var bA0: i32 = 0; var bB0: i32 = 0; var bAR: i32 = 0; var bBR: i32 = 0;
  if (absA.y >= absA.x && absA.y >= absA.z) {
    bA0 = cityFloorDivI32(p0.cell.x, 20); bB0 = cityFloorDivI32(p0.cell.z, 20);
    bAR = cityFloorDivI32(pR.cell.x, 20); bBR = cityFloorDivI32(pR.cell.z, 20);
  } else if (absA.x >= absA.z) {
    bA0 = cityFloorDivI32(p0.cell.y, 20); bB0 = cityFloorDivI32(p0.cell.z, 20);
    bAR = cityFloorDivI32(pR.cell.y, 20); bBR = cityFloorDivI32(pR.cell.z, 20);
  } else {
    bA0 = cityFloorDivI32(p0.cell.x, 20); bB0 = cityFloorDivI32(p0.cell.y, 20);
    bAR = cityFloorDivI32(pR.cell.x, 20); bBR = cityFloorDivI32(pR.cell.y, 20);
  }
  let gX = (bAR - bA0) + 80;
  let gY = (bBR - bB0) + 80;
  if (gX >= 0 && gX < 160 && gY >= 0 && gY < 160) {
    for (var dy: i32 = -1; dy <= 1; dy = dy + 1) {
      let ny = gY + dy;
      if (ny < 0 || ny >= 160) { continue; }
      for (var dx: i32 = -1; dx <= 1; dx = dx + 1) {
        let nx = gX + dx;
        if (nx < 0 || nx >= 160) { continue; }
        let occ = cityFootprintGrid[u32(ny) * 160u + u32(nx)];
        if (occ.w > 0.5 && length(vec2<f32>(posE - occ.x, posN - occ.y)) < occ.z + 2.5) {
          return true;
        }
      }
    }
  }
  return false;
}

fn sampleClipmapAt(eastM: f32, northM: f32, maxRing: u32) -> i32 {
  for (var L: u32 = 0u; L <= maxRing; L = L + 1u) {
    let rMeta = ringMeta[L];
    let cs = rMeta.originCellSkirt.z;
    let half = 31.0 * cs;
    if (abs(eastM - rMeta.originCellSkirt.x) <= half && abs(northM - rMeta.originCellSkirt.y) <= half) {
      return i32(L);
    }
  }
  return -1;
}

@compute @workgroup_size(8, 8, 1)
fn cs_place_rocks(@builtin(global_invocation_id) gid: vec3<u32>) {
  let propDensR = clamp(u.anchorFrac.w, 0.0, 2.0);
  if (gid.x >= 224u || gid.y >= 224u || u.flags.w >= 0.5 || propDensR <= 0.001) {
    return;
  }

  // Frustum-forward planet-anchored 4 m lattice (shift = 2)
  let CELL_M: f32 = 4.0;
  let ad = u.anchorDir.xyz;
  let absA = abs(ad);
  let camE0 = u.landLow.w;
  let camN0 = u.landHigh.w;
  let camDelta = camE0 * u.east.xyz + camN0 * u.north.xyz;
  let c2 = splitPlanetCell(u.anchorCell.xyz, u.anchorFrac.xyz, camDelta, 2u);

  let relA = i32(gid.x) - 112;
  let relB = i32(gid.y) - 112;

  var cellA0: i32 = 0; var cellB0: i32 = 0;
  var fracA0: f32 = 0.0; var fracB0: f32 = 0.0;
  var faceId: i32 = 0;
  if (absA.y >= absA.x && absA.y >= absA.z) {
    cellA0 = c2.cell.x; cellB0 = c2.cell.z; fracA0 = c2.frac.x; fracB0 = c2.frac.z;
    faceId = select(0, 1, ad.y < 0.0);
  } else if (absA.x >= absA.z) {
    cellA0 = c2.cell.y; cellB0 = c2.cell.z; fracA0 = c2.frac.y; fracB0 = c2.frac.z;
    faceId = select(2, 3, ad.x < 0.0);
  } else {
    cellA0 = c2.cell.x; cellB0 = c2.cell.y; fracA0 = c2.frac.x; fracB0 = c2.frac.y;
    faceId = select(4, 5, ad.z < 0.0);
  }

  let ce = cellA0 + relA;
  let cn = cellB0 + relB;
  let seed = u.planet.planetSeed;

  let hJit = hash3vec(ce, cn, faceId, seed + 22111u);
  let offA = (f32(relA) + 0.14 + hJit.x * 0.72 - fracA0) * CELL_M;
  let offB = (f32(relB) + 0.14 + hJit.y * 0.72 - fracB0) * CELL_M;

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
  if (length(vec2<f32>(localOffE, localOffN)) > ROCK_SCATTER_RADIUS_M) {
    return;
  }

  let rockEastM = camE0 + localOffE;
  let rockNorthM = camN0 + localOffN;
  let foundRing = sampleClipmapAt(rockEastM, rockNorthM, 6u);
  if (foundRing < 0) {
    return;
  }

  let rMeta = ringMeta[u32(foundRing)];
  let cs = rMeta.originCellSkirt.z;
  let fuv = vec2<f32>((rockEastM - rMeta.originCellSkirt.x) / cs + 33.0, (rockNorthM - rMeta.originCellSkirt.y) / cs + 33.0);
  let ringBase = u32(foundRing) * 4489u;
  let ix0 = clamp(u32(floor(fuv.x)), 0u, 65u);
  let iz0 = clamp(u32(floor(fuv.y)), 0u, 65u);
  let fx = fract(fuv.x);
  let fz = fract(fuv.y);

  let i00 = ringBase + iz0 * 67u + ix0;
  let i10 = i00 + 1u;
  let i01 = i00 + 67u;
  let i11 = i01 + 1u;

  let s4 = mix(mix(bakedSamples[i00], bakedSamples[i10], fx), mix(bakedSamples[i01], bakedSamples[i11], fx), fz);
  let lf = mix(mix(bakedLandforms[i00], bakedLandforms[i10], fx), mix(bakedLandforms[i01], bakedLandforms[i11], fx), fz);
  let n4 = mix(mix(bakedNormals[i00], bakedNormals[i10], fx), mix(bakedNormals[i01], bakedNormals[i11], fx), fz);

  let tempK = s4.y;
  let moist = s4.z;
  let heightM = s4.w;
  let slope = n4.w;
  let seaLevel = u.planet.seaLevel;
  let freezingK = u.sunDir.w;
  let hasOcean = u.flags.y > 0.5 && seaLevel > 0.001;
  let curDrop = (rockEastM * rockEastM + rockNorthM * rockNorthM) * (0.5 / max(u.anchorDir.w, 1000.0));
  let trueGroundM = heightM + curDrop;

  if (hasOcean && trueGroundM < -0.25) {
    return;
  }

  // Suppress surface rocks only under deep wet snowpacks or flat sea-ice shelves,
  // preserving dry cold-desert (Mars) sandstone boulders & cryo-ice shoreline outcrops.
  let elev = s4.x;
  let altNorm = clamp((elev - seaLevel) / max(0.01, 1.0 - seaLevel), 0.0, 1.0);
  let isDryColdDesert = !hasOcean;
  let isCryoOutcrop = (u.landHigh.b > u.landHigh.r * 1.04) || (hasOcean && tempK <= freezingK + 6.0 && altNorm > 0.015);
  if (freezingK > 1.0 && u.flags.z < 0.5) {
    if (hasOcean && elev <= seaLevel + 0.008 && tempK <= freezingK + 2.5) {
      return;
    }
    let snowBase = 1.0 - smootherstep(freezingK - 22.0, freezingK + 6.0, tempK);
    let alpineSnow = smootherstep(0.50, 0.90, altNorm) * (1.0 - smootherstep(freezingK - 6.0, freezingK + 18.0, tempK));
    let landSnowMask = clamp(snowBase * (0.42 + 0.68 * smootherstep(0.08, 0.55, moist)) + alpineSnow * 0.72, 0.0, 1.0);
    if (!isDryColdDesert && !isCryoOutcrop && landSnowMask > 0.78) {
      return;
    }
  }

  // Always clear rocks on active roads (even on steeper road cuts), then apply city/rural masks
  var suburbRockThin: f32 = 1.0;
  let rockCityCount = min(u32(max(0.0, u.colonyMeta.w) + 0.5), MAX_COLONY_CITIES);
  if (u.colonyMeta.x > 0.01) {
    let invRRock = 1.0 / max(u.anchorDir.w, 1000.0);
    let rockDir = normalize(u.anchorDir.xyz + (rockEastM * u.east.xyz + rockNorthM * u.north.xyz) * invRRock);
    if (rockBlockedByRoadOrBuilding(rockEastM, rockNorthM, rockDir, rockCityCount)) {
      return;
    }
    if (slope < 0.14) {
      let isIceRock = freezingK > 1.0 && tempK <= freezingK + 8.0;
      var inSuburbRock = false;
      for (var ci: u32 = 0u; ci < rockCityCount; ci = ci + 1u) {
        let cp = settlement.cities[ci];
        let cDomed = (cityPointFlags(cp) & CITY_FLAG_DOMED) != 0u;
        if (isIceRock && !cDomed) { continue; }
        let dOut = evalCityDistricts(rockDir, cp);
        if (dOut.x > 0.20 || dOut.y > 0.25) {
          return;
        }
        let csmp = evalCityPoint(rockDir, cp, ci, seed);
        if (csmp.y > 0.30) {
          return;
        }
        if (csmp.z > 0.16) {
          inSuburbRock = true;
          suburbRockThin = min(suburbRockThin, 1.0 - csmp.z * 0.65);
        }
      }
      if (!inSuburbRock && u.colonyColor.w < 0.5) {
        let mineSc = evalMineSuitability(rockDir, altNorm, slope, u.colonyStyle.z, seed);
        if (mineSc > 0.34) {
          suburbRockThin = min(suburbRockThin, mix(1.0, 0.12, smoothstep(0.34, 0.58, mineSc)));
        }
        let agriIntR = max(0.0, u.tileRelCam.w);
        let solarIntR = max(0.0, -u.tileRelCam.w);
        if (!isIceRock && solarIntR > 0.01 && altNorm <= 0.48) {
          let solarSc = evalSolarSuitability(rockDir, tempK, freezingK, moist, solarIntR, seed);
          if (solarSc > 0.34) {
            suburbRockThin = min(suburbRockThin, mix(1.0, 0.05, smoothstep(0.34, 0.58, solarSc)));
          }
        }
        if (!isIceRock && agriIntR > 0.01 && altNorm <= 0.48) {
          let agriSc = evalAgriSuitability(rockDir, tempK, freezingK, moist, agriIntR, seed);
          if (agriSc > 0.34) {
            let agriW = smoothstep(0.34, 0.62, agriSc);
            suburbRockThin = min(suburbRockThin, mix(1.0, 0.10, agriW));
          }
        }
      }
    }
  }

  let hKeep = hash3f(ce, cn, faceId + 3, seed + 22481u);
  let barrenBoost = select(0.0, 0.24, u.flags.x < 0.5 || u.cameraMeta.y < 0.08 || isDryColdDesert || isCryoOutcrop);
  // Biased toward steeper slopes, ridges (`lf.w`), crater rims (`max(0, lf.z)`), and scree
  let rockSuit = clamp(
    0.04 + smoothstep(0.06, 0.50, slope) * 0.28 + lf.w * 0.20 + max(0.0, lf.z) * 0.18 + barrenBoost,
    0.0,
    0.66
  ) * suburbRockThin * propDensR;
  if (hKeep > rockSuit) {
    return;
  }

  let hSize = hash3f(ce, cn, faceId + 9, seed + 22741u);
  let hSink = hash3f(ce, cn, faceId + 15, seed + 22993u);
  let hVar = hash3f(ce, cn, faceId + 21, seed + 23173u);
  let hTilt = hash3f(ce, cn, faceId + 27, seed + 23311u);

  let variantId = min(3u, u32(hVar * 4.0));
  let maxRockR = select(2.8, 3.8, isDryColdDesert || isCryoOutcrop);
  let radiusM = mix(0.45, maxRockR, pow(hSize, 1.65));
  // Sink 15–25% below groundHeight for rock-solid grounding
  let sinkM = radiusM * (0.15 + hSink * 0.10);

  let hasBio = u.flags.x > 0.5 && u.flags.z < 0.5;
  var capBiome: f32 = 0.0; // 0 = dust/regolith
  if (freezingK > 1.0 && tempK < freezingK + 3.0) {
    capBiome = 2.0; // snow
  } else if (hasBio && moist > 0.26) {
    capBiome = 1.0; // moss/lichen
  }

  let slot = atomicAdd(&rockIndirectArgs[variantId * 5u + 1u], 1u);
  if (slot >= ROCK_MAX_PER_VAR) {
    return;
  }
  atomicAdd(&rockIndirectArgs[(ROCK_VARIANT_COUNT + variantId) * 5u + 1u], 1u);

  var inst: RockInstance;
  inst.posAndScale = vec4<f32>(rockEastM, heightM - sinkM, rockNorthM, radiusM);
  inst.yawTintCapVar = vec4<f32>(hJit.z * 6.2831853, hash3f(ce, cn, faceId, seed + 23603u), capBiome, f32(variantId) + 1.0);
  inst.terrainNormalBlend = vec4<f32>(normalize(n4.xyz), 0.35 + hTilt * 0.30);
  rockPlaceOut[variantId * ROCK_MAX_PER_VAR + slot] = inst;
}

@compute @workgroup_size(8, 8, 1)
fn cs_place_icebergs(@builtin(global_invocation_id) gid: vec3<u32>) {
  let propDensI = clamp(u.anchorFrac.w, 0.0, 2.0);
  if (gid.x >= 128u || gid.y >= 128u || propDensI <= 0.001) {
    return;
  }
  let seaLevel = u.planet.seaLevel;
  let freezingK = u.sunDir.w;
  let hasOcean = u.flags.y > 0.5 && seaLevel > 0.001 && u.flags.z < 0.5 && u.flags.w < 0.5;
  if (!hasOcean || freezingK <= 1.0) {
    return;
  }

  // Camera-centered planet-anchored 32 m lattice (shift = 5)
  let CELL_M: f32 = 32.0;
  let ad = u.anchorDir.xyz;
  let absA = abs(ad);
  let camE0 = ringMeta[0].originCellSkirt.x;
  let camN0 = ringMeta[0].originCellSkirt.y;
  let camDelta = camE0 * u.east.xyz + camN0 * u.north.xyz;
  let c5 = splitPlanetCell(u.anchorCell.xyz, u.anchorFrac.xyz, camDelta, 5u);

  let relA = i32(gid.x) - 64;
  let relB = i32(gid.y) - 64;

  var cellA0: i32 = 0; var cellB0: i32 = 0;
  var fracA0: f32 = 0.0; var fracB0: f32 = 0.0;
  var faceId: i32 = 0;
  if (absA.y >= absA.x && absA.y >= absA.z) {
    cellA0 = c5.cell.x; cellB0 = c5.cell.z; fracA0 = c5.frac.x; fracB0 = c5.frac.z;
    faceId = select(0, 1, ad.y < 0.0);
  } else if (absA.x >= absA.z) {
    cellA0 = c5.cell.y; cellB0 = c5.cell.z; fracA0 = c5.frac.y; fracB0 = c5.frac.z;
    faceId = select(2, 3, ad.x < 0.0);
  } else {
    cellA0 = c5.cell.x; cellB0 = c5.cell.y; fracA0 = c5.frac.x; fracB0 = c5.frac.y;
    faceId = select(4, 5, ad.z < 0.0);
  }

  let ce = cellA0 + relA;
  let cn = cellB0 + relB;
  let seed = u.planet.planetSeed;

  let hJit = hash3vec(ce, cn, faceId, seed + 31121u);
  let offA = (f32(relA) + 0.14 + hJit.x * 0.72 - fracA0) * CELL_M;
  let offB = (f32(relB) + 0.14 + hJit.y * 0.72 - fracB0) * CELL_M;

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
  if (length(vec2<f32>(localOffE, localOffN)) > ICE_SCATTER_RADIUS_M) {
    return;
  }

  let bergEastM = camE0 + localOffE;
  let bergNorthM = camN0 + localOffN;
  let foundRing = sampleClipmapAt(bergEastM, bergNorthM, 7u);
  if (foundRing < 0) {
    return;
  }

  let rMeta = ringMeta[u32(foundRing)];
  let cs = rMeta.originCellSkirt.z;
  let fuv = vec2<f32>((bergEastM - rMeta.originCellSkirt.x) / cs + 33.0, (bergNorthM - rMeta.originCellSkirt.y) / cs + 33.0);
  let ringBase = u32(foundRing) * 4489u;
  let ix0 = clamp(u32(floor(fuv.x)), 0u, 65u);
  let iz0 = clamp(u32(floor(fuv.y)), 0u, 65u);
  let fx = fract(fuv.x);
  let fz = fract(fuv.y);

  let i00 = ringBase + iz0 * 67u + ix0;
  let i10 = i00 + 1u;
  let i01 = i00 + 67u;
  let i11 = i01 + 1u;
  let s4 = mix(mix(bakedSamples[i00], bakedSamples[i10], fx), mix(bakedSamples[i01], bakedSamples[i11], fx), fz);

  let tempK = s4.y;
  let heightM = s4.w;
  let curDrop = (bergEastM * bergEastM + bergNorthM * bergNorthM) * (0.5 / max(u.anchorDir.w, 1000.0));
  let trueGroundM = heightM + curDrop;

  // Strictly over open ocean (`elevation < seaLevel`) and near/below freezing
  if (trueGroundM >= -2.0 || tempK > freezingK + 12.0 || tempK < freezingK - 7.5) {
    return;
  }

  let bergBand =
    smootherstep(freezingK - 7.5, freezingK - 2.0, tempK) *
    (1.0 - smootherstep(freezingK + 2.5, freezingK + 12.0, tempK));
  let hKeep = hash3f(ce, cn, faceId, seed + 31489u);
  if (bergBand <= 0.02 || hKeep > bergBand * 0.095 * propDensI) {
    return;
  }

  let hVar = hash3f(ce, cn, faceId + 7, seed + 31687u);
  let variantId = select(select(select(3u, 2u, hVar < 0.80), 1u, hVar < 0.58), 0u, hVar < 0.34);
  let bergScale = mix(0.50, 1.0, bergBand);
  let bergH = clamp((8.0 + hJit.x * 20.0) * bergScale, 6.0, 30.0);
  let bergW = select(
    select(1.18 + hJit.y * 0.78, 1.32 + hJit.y * 0.82, variantId == 2u),
    select(1.10 + hJit.y * 0.75, 1.52 + hJit.y * 0.92, variantId == 0u),
    variantId <= 1u
  );

  let slot = atomicAdd(&iceIndirectArgs[variantId * 5u + 1u], 1u);
  if (slot >= ICE_MAX_PER_VAR) {
    return;
  }
  atomicAdd(&iceIndirectArgs[(ICE_VARIANT_COUNT + variantId) * 5u + 1u], 1u);

  var inst: IcebergInstance;
  inst.posAndHeight = vec4<f32>(bergEastM, -curDrop, bergNorthM, bergH);
  inst.scaleYawPhaseVar = vec4<f32>(bergW, hJit.z * 6.2831853, hash3f(ce, cn, faceId, seed + 31991u) * 6.2831853, f32(variantId) + 1.0);
  icePlaceOut[variantId * ICE_MAX_PER_VAR + slot] = inst;
}

// ── Procedural Object-Space 3D Noise Helpers (Rock & Ice Shading) ────────────
fn hash31p(p: vec3<f32>) -> f32 {
  var q = fract(p * 0.1031);
  q = q + dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}

fn vnoise3p(p: vec3<f32>) -> f32 {
  let i = floor(p);
  let f = fract(p);
  let u3 = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(
      mix(hash31p(i), hash31p(i + vec3<f32>(1.0, 0.0, 0.0)), u3.x),
      mix(hash31p(i + vec3<f32>(0.0, 1.0, 0.0)), hash31p(i + vec3<f32>(1.0, 1.0, 0.0)), u3.x),
      u3.y
    ),
    mix(
      mix(hash31p(i + vec3<f32>(0.0, 0.0, 1.0)), hash31p(i + vec3<f32>(1.0, 0.0, 1.0)), u3.x),
      mix(hash31p(i + vec3<f32>(0.0, 1.0, 1.0)), hash31p(i + vec3<f32>(1.0, 1.0, 1.0)), u3.x),
      u3.y
    ),
    u3.z
  );
}

fn fbm3p(p: vec3<f32>) -> f32 {
  var sum: f32 = 0.0;
  var amp: f32 = 0.5;
  var q = p;
  for (var i: u32 = 0u; i < 3u; i = i + 1u) {
    sum = sum + vnoise3p(q) * amp;
    q = q * 2.05;
    amp = amp * 0.5;
  }
  return sum;
}

fn voronoi3p(p: vec3<f32>) -> f32 {
  let i = floor(p);
  let f = fract(p);
  var md: f32 = 4.0;
  for (var dz: i32 = -1; dz <= 1; dz = dz + 1) {
    for (var dy: i32 = -1; dy <= 1; dy = dy + 1) {
      for (var dx: i32 = -1; dx <= 1; dx = dx + 1) {
        let g = vec3<f32>(f32(dx), f32(dy), f32(dz));
        let o = vec3<f32>(
          hash31p(i + g),
          hash31p(i + g + vec3<f32>(17.3, 4.1, 9.2)),
          hash31p(i + g + vec3<f32>(3.7, 29.5, 11.8))
        );
        let d = length(g + o - f);
        md = min(md, d);
      }
    }
  }
  return md;
}

struct PropVSIn {
  @location(0) pos: vec3<f32>,
  @location(1) normal: vec3<f32>,
  @location(2) aux: vec2<f32>,
};

// ── Rock Render Pipeline ─────────────────────────────────────────────────────
struct RockVSOut {
  @builtin(position) pos: vec4<f32>,
  @location(0) relPos: vec3<f32>,
  @location(1) worldNormal: vec3<f32>,
  @location(2) objPos: vec3<f32>,
  @location(3) objNormal: vec3<f32>,
  @location(4) aux: vec2<f32>,
  @location(5) instMeta: vec4<f32>, // .x = tint, .y = capBiome, .z = camDist, .w = radiusM
};

fn evalRockVertex(in: PropVSIn, instanceIdx: u32, isLod1: bool) -> RockVSOut {
  let inst = rockInstances[instanceIdx];
  var out: RockVSOut;
  if (inst.yawTintCapVar.w < 0.5) {
    out.pos = vec4<f32>(2.0, 2.0, -1.0, 1.0);
    return out;
  }

  let baseRel = vec3<f32>(inst.posAndScale.x, inst.posAndScale.y, -inst.posAndScale.z) + u.tileRelCam.xyz;
  let camDist = length(baseRel);
  let lodScaleR = select(clamp(u.north.w, 0.35, 2.5), 1.0, u.north.w <= 0.001);
  let rockLodCut = 110.0 * lodScaleR;
  if ((!isLod1 && camDist >= rockLodCut) || (isLod1 && camDist < rockLodCut)) {
    out.pos = vec4<f32>(2.0, 2.0, -1.0, 1.0);
    return out;
  }

  let rockMaxR = min(ROCK_SCATTER_RADIUS_M, ROCK_SCATTER_RADIUS_M * max(0.55, lodScaleR));
  let dE = inst.posAndScale.x - u.landLow.w; let dN = inst.posAndScale.z - u.landHigh.w;
  let dScatter = length(vec2<f32>(dE, dN)); let rimAng = atan2(dN, dE);
  let rimWarp = 0.88 + 0.08 * sin(rimAng * 3.0 + 0.7) * cos(rimAng * 2.0 - 1.1) + 0.05 * sin(rimAng * 5.0 + 2.3);
  let effR = rockMaxR * rimWarp;
  let prom = clamp(inst.yawTintCapVar.y * 0.55 + clamp((inst.posAndScale.w - 0.6) / 4.5, 0.0, 1.0) * 0.45, 0.0, 1.0);
  let dStart = effR * (0.62 + prom * 0.20); let dEnd = min(rockMaxR, effR * 0.98);
  let distFade = (1.0 - smoothstep(dStart, dEnd, dScatter)) * (1.0 - smoothstep(450.0 + prom * 250.0, 1200.0 + prom * 350.0, max(0.0, u.cameraMeta.x)));
  if (distFade <= 0.01) {
    out.pos = vec4<f32>(2.0, 2.0, -1.0, 1.0);
    return out;
  }

  // Blend rock up-vector partially toward the underlying terrain normal (strictly right-handed det = +1)
  let upDir = normalize(mix(vec3<f32>(0.0, 1.0, 0.0), normalize(inst.terrainNormalBlend.xyz), inst.terrainNormalBlend.w));
  let refV = select(vec3<f32>(0.0, 0.0, 1.0), vec3<f32>(1.0, 0.0, 0.0), abs(upDir.x) < 0.85);
  let bitangent = normalize(cross(refV, upDir));
  let tangent = normalize(cross(upDir, bitangent));

  let yaw = inst.yawTintCapVar.x;
  let cy = cos(yaw);
  let sy = sin(yaw);
  let scale = inst.posAndScale.w * distFade;
  let rp = vec3<f32>(in.pos.x * cy - in.pos.z * sy, in.pos.y, in.pos.x * sy + in.pos.z * cy) * scale;
  let rn = normalize(vec3<f32>(in.normal.x * cy - in.normal.z * sy, in.normal.y, in.normal.x * sy + in.normal.z * cy));

  let relPos = baseRel + tangent * rp.x + upDir * rp.y + bitangent * rp.z;
  let worldN = normalize(tangent * rn.x + upDir * rn.y + bitangent * rn.z);

  out.pos = u.viewProj * vec4<f32>(relPos, 1.0);
  out.relPos = relPos;
  out.worldNormal = worldN;
  out.objPos = in.pos;
  out.objNormal = normalize(in.normal);
  out.aux = in.aux;
  out.instMeta = vec4<f32>(inst.yawTintCapVar.y, inst.yawTintCapVar.z, camDist, inst.posAndScale.w);
  return out;
}

@vertex fn vs_rock_lod0(in: PropVSIn, @builtin(instance_index) idx: u32) -> RockVSOut {
  return evalRockVertex(in, idx, false);
}
@vertex fn vs_rock_lod1(in: PropVSIn, @builtin(instance_index) idx: u32) -> RockVSOut {
  return evalRockVertex(in, idx, true);
}

@fragment
fn fs_rock(in: RockVSOut) -> @location(0) vec4<f32> {
  let tint = in.instMeta.x;
  let capBiome = in.instMeta.y;
  let camDist = in.instMeta.z;
  let radiusM = max(0.35, in.instMeta.w);
  let detailFade = 1.0 - smoothstep(90.0, 460.0, camDist);

  // World-metric triplanar PBR sampling prevents coarse stretching on large boulders
  let w3 = pow(abs(in.objNormal), vec3<f32>(4.5));
  let triW = w3 / max(1e-4, w3.x + w3.y + w3.z);
  let metricScale = clamp(radiusM * 0.62, 0.55, 2.8);
  let pS = in.objPos * metricScale + vec3<f32>(tint * 1.73, tint * 0.61, tint * 2.19);
  let rockMip = clamp(log2(max(1.0, camDist * 0.14)), 0.0, 8.0);
  let isCryoRock = (capBiome > 1.5 && u.landHigh.b > u.landHigh.r * 1.05) || (u.landHigh.b > u.landHigh.r * 1.14 && u.landHigh.b > 0.52);
  let isBasaltRock = u.flags.z > 0.5 || dot(u.landHigh.rgb, vec3<f32>(0.3, 0.6, 0.1)) < 0.30;
  let isSulfurRock = (u.landHigh.r > 0.42 && u.landHigh.g > 0.33 && u.landHigh.b < u.landHigh.r * 0.72 && u.landHigh.r < u.landHigh.g * 1.38)
    || (f32(u.planet.tectonicMode) > 1.5 && u.landHigh.r > u.landHigh.b * 1.2);
  let isMartianRock = u.landLow.r > u.landLow.b * 1.38 && u.landLow.r > u.landLow.g * 1.12;
  var rockLayer: i32 = 4; // rock_granite
  if (isCryoRock) { rockLayer = 10; } // ice_glacial
  else if (isBasaltRock) { rockLayer = 5; } // rock_basalt
  else if (isSulfurRock) { rockLayer = 9; } // rock_sulfur_volc
  else if (isMartianRock) { rockLayer = 8; } // rock_martian
  let aXY = textureSampleLevel(pbrAlbedoTex, pbrSampler, pS.xy, rockLayer, rockMip);
  let aYZ = textureSampleLevel(pbrAlbedoTex, pbrSampler, pS.yz, rockLayer, rockMip);
  let aXZ = textureSampleLevel(pbrAlbedoTex, pbrSampler, pS.xz, rockLayer, rockMip);
  let rockPbr = aXY * triW.z + aYZ * triW.x + aXZ * triW.y;

  let nXY = textureSampleLevel(pbrNormalTex, pbrSampler, pS.xy, rockLayer, rockMip);
  let nYZ = textureSampleLevel(pbrNormalTex, pbrSampler, pS.yz, rockLayer, rockMip);
  let nXZ = textureSampleLevel(pbrNormalTex, pbrSampler, pS.xz, rockLayer, rockMip);
  let nBlend = nXY * triW.z + nYZ * triW.x + nXZ * triW.y;

  let triFbm = fbm3p(in.objPos * 3.1 + vec3<f32>(tint * 11.3, 0.0, tint * 5.7));
  let microCrevice = select(1.0, mix(0.68, 1.0, smoothstep(0.08, 0.42, voronoi3p(in.objPos * clamp(radiusM * 2.4, 2.5, 9.0)))), detailFade > 0.04);
  let strata = sin(in.objPos.y * 13.0 + triFbm * 4.2) * 0.5 + 0.5;

  // Proper triplanar UDN normal blending across XY / YZ / XZ planes for crisp stony micro-relief
  var N = normalize(in.worldNormal);
  if (detailFade > 0.01) {
    let tXY = (nXY.xy * 2.0 - 1.0) * 1.28;
    let tYZ = (nYZ.xy * 2.0 - 1.0) * 1.28;
    let tXZ = (nXZ.xy * 2.0 - 1.0) * 1.28;
    let uXY = vec3<f32>(N.x + tXY.x, N.y + tXY.y, N.z);
    let uYZ = vec3<f32>(N.x, N.y + tYZ.y, N.z + tYZ.x);
    let uXZ = vec3<f32>(N.x + tXZ.x, N.y, N.z + tXZ.y);
    N = normalize(mix(N, normalize(uXY * triW.z + uYZ * triW.x + uXZ * triW.y), detailFade * 0.88));
  }

  let rockMean = textureSampleLevel(pbrAlbedoTex, pbrSampler, vec2<f32>(0.5), rockLayer, 8.0);
  let rockLin = pow(max(rockPbr.rgb, vec3<f32>(0.004)), vec3<f32>(2.2));
  let rockMeanLin = pow(max(rockMean.rgb, vec3<f32>(0.015)), vec3<f32>(2.2));
  let rockNormMul = clamp(rockLin / max(rockMeanLin, vec3<f32>(0.015)), vec3<f32>(0.56), vec3<f32>(1.58));
  let geoTint = mix(u.landHigh.rgb * 0.78, u.landLow.rgb * 0.70, strata * 0.45 + triFbm * 0.55) * mix(vec3<f32>(0.88, 0.91, 0.98), vec3<f32>(1.12, 1.03, 0.90), tint);
  let rockVar = geoTint * mix(vec3<f32>(1.0), rockNormMul, 0.90) * microCrevice;
  let rockLuma = max(0.05, dot(rockPbr.rgb, vec3<f32>(0.299, 0.587, 0.114)));

  // Photo mossy humus (layer 2), snow crust (layer 7) & pale crustose lichen on upward faces
  let sSnow = textureSample(pbrAlbedoTex, pbrSampler, pS.xz * 1.15, 7);
  let sMoss = textureSample(pbrAlbedoTex, pbrSampler, pS.xz * 1.25, 2);
  let lichenMask = smoothstep(0.56, 0.82, triFbm + N.y * 0.18 - 0.12) * smoothstep(0.25, 0.75, N.y) * select(0.0, 0.42, u.flags.x > 0.5 && u.flags.z < 0.5);
  let capMask = smoothstep(0.50, 0.84, N.y) * (0.68 + 0.32 * triFbm);
  var capColor = mix(u.landHigh.rgb, u.landLow.rgb, 0.45);
  var capAO = 1.0;
  if (capBiome > 1.5) {
    capColor = mix(u.ice.rgb, vec3<f32>(0.96, 0.98, 1.0), 0.58) * mix(0.76, 1.18, sSnow.r);
    capAO = mix(1.0, sSnow.a, 0.65);
  } else if (capBiome > 0.5) {
    capColor = mix(u.flora.rgb * 0.68, u.landLow.rgb * 0.58, 0.25) * mix(0.62, 1.42, sMoss.g);
    capAO = mix(1.0, sMoss.a, 0.75);
  }
  let baseLichen = mix(rockVar, vec3<f32>(0.60, 0.64, 0.56) * mix(0.75, 1.15, rockLuma), lichenMask);
  let groundAO = mix(0.38, 1.0, smoothstep(0.0, 0.42, in.aux.x));
  let photoAO = mix(rockPbr.a, capAO, capMask);
  let albedo = mix(baseLichen, capColor, capMask) * in.aux.y * groundAO * mix(1.0, photoAO, 0.85);

  let L = normalize(u.sunDir.xyz);
  let V = normalize(-in.relPos);
  let H = normalize(L + V);
  let ndl = max(0.0, dot(N, L));
  let dayFactor = smoothstep(-0.14, 0.28, L.y);
  let sunVis = smoothstep(-0.06, 0.14, L.y);
  let atmo = clamp(u.cameraMeta.y, 0.0, 1.0);
  let skyAmbient = mix(vec3<f32>(0.026, 0.036, 0.058), mix(u.skyHorizon.rgb, u.atmo.rgb, 0.32), dayFactor * atmo);
  let starTint = mix(vec3<f32>(1.0), u.starColor.rgb, 0.30);

  // Subtle quartz/mica crystalline mineral micro-glint (and glossy glacial cryo-ice sheen) driven by PBR roughness map
  let rough = select(clamp(nBlend.a, 0.34, 0.98), clamp(nBlend.a, 0.14, 0.42), isCryoRock);
  let crystalSpec = pow(max(0.0, dot(N, H)), mix(72.0, 10.0, rough)) * clamp((0.76 - rough) * 1.6, 0.0, 0.68) * (1.0 - capMask * 0.45) * ndl * sunVis;
  let cryoSss = select(vec3<f32>(0.0), vec3<f32>(0.14, 0.48, 0.72) * pow(clamp(dot(V, normalize(-L + N * 0.4)), 0.0, 1.0), 3.0) * dayFactor * 0.65, isCryoRock);

  let aurDir = u.auroraDir.xyz;
  let aurRimCol = mix(u.auroraLight.rgb, u.auroraLight.rgb * vec3<f32>(1.18, 0.88, 1.38), u.auroraDir.w);
  let aurTop = u.auroraLight.rgb * (0.32 + 0.68 * max(0.0, dot(N, aurDir)));
  let aurRim = aurRimCol * pow(1.0 - max(0.0, dot(N, V)), 3.0) * smoothstep(-0.12, 0.65, dot(N, aurDir)) * (0.24 + capMask * 0.22) * groundAO;
  let csmRock = envEvalCsmShadow(in.relPos, camDist, N, L);
  let iblRock = mix(skyAmbient * (0.36 + 0.28 * max(0.0, N.y)), envEvalSHDiffuse(N) * 0.86, clamp(envU.iblMeta.x * 0.75, 0.0, 0.75));
  let iblRockSpec = envSampleSpecularIbl(reflect(-V, N), rough) * pow(1.0 - max(0.0, dot(N, V)), 4.0) * clamp((0.76 - rough), 0.0, 0.58) * select(0.35, 0.68, isCryoRock);
  let secR = envEvalSecondaryLights(N, V, rough, select(0.22, 0.48, isCryoRock), 0.0, 1.0);
  var lit = albedo * (iblRock + aurTop + secR.diff + starTint * ndl * 1.24 * sunVis * envSunTransmittance() * csmRock) + cryoSss * csmRock + starTint * crystalSpec * csmRock + secR.spec + iblRockSpec + aurRim;
  lit = lit / (vec3<f32>(0.88) + lit * 0.30);

  let isUnderwater = u.flags.y > 0.5 && u.planet.seaLevel > 0.001 && u.cameraMeta.x < 0.0;
  if (isUnderwater) {
    let subDepth = clamp(-u.cameraMeta.x / 180.0, 0.0, 1.0);
    let waterFogCol = mix(u.oceanShallow.rgb, u.oceanDeep.rgb, smoothstep(0.0, 0.72, subDepth)) * (0.20 + 0.80 * dayFactor);
    let uFogT = 1.0 - exp(-camDist * mix(0.0085, 0.018, subDepth));
    lit = mix(lit * max(0.22, mix(1.0, 0.32, subDepth)), waterFogCol, clamp(uFogT, 0.0, 0.96));
  } else {
    let pressureBar = max(0.0, u.cameraMeta.z);
    let fogDensity = smoothstep(0.005, 0.12, pressureBar) * clamp(atmo * 0.92 + clamp(log2(1.0 + pressureBar) * 0.22, 0.0, 0.55), 0.0, 0.98);
    let expFogT = clamp((1.0 - exp(-camDist * (2.6 / max(u.extra.x, 1200.0)))) * fogDensity, 0.0, 0.96);
    let atmoFogColor = mix(vec3<f32>(0.02, 0.032, 0.064), u.skyHorizon.rgb, dayFactor) * (0.35 + 0.65 * dayFactor) + u.auroraLight.rgb * (0.14 * (1.0 - dayFactor));
    lit = mix(lit, atmoFogColor, expFogT);
  }

  return vec4<f32>(lit, 1.0);
}

// ── Iceberg Render Pipeline ──────────────────────────────────────────────────
struct IceVSOut {
  @builtin(position) pos: vec4<f32>,
  @location(0) relPos: vec3<f32>,
  @location(1) worldNormal: vec3<f32>,
  @location(2) objPos: vec3<f32>,
  @location(3) aux: vec2<f32>,
  @location(4) waterMeta: vec3<f32>, // .x = waterHeightM, .y = phase, .z = camDist
};

fn evalIcebergVertex(in: PropVSIn, instanceIdx: u32, isLod1: bool) -> IceVSOut {
  let inst = iceInstances[instanceIdx];
  var out: IceVSOut;
  if (inst.scaleYawPhaseVar.w < 0.5) {
    out.pos = vec4<f32>(2.0, 2.0, -1.0, 1.0);
    return out;
  }

  let baseRel = vec3<f32>(inst.posAndHeight.x, inst.posAndHeight.y, -inst.posAndHeight.z) + u.tileRelCam.xyz;
  let camDist = length(baseRel);
  let lodScaleI = select(clamp(u.north.w, 0.35, 2.5), 1.0, u.north.w <= 0.001);
  let iceLodCut = 480.0 * lodScaleI;
  if ((!isLod1 && camDist >= iceLodCut) || (isLod1 && camDist < iceLodCut)) {
    out.pos = vec4<f32>(2.0, 2.0, -1.0, 1.0);
    return out;
  }

  let iceMaxR = min(ICE_SCATTER_RADIUS_M, ICE_SCATTER_RADIUS_M * max(0.55, lodScaleI));
  let dE = inst.posAndHeight.x - u.landLow.w; let dN = inst.posAndHeight.z - u.landHigh.w;
  let dScatter = length(vec2<f32>(dE, dN)); let rimAng = atan2(dN, dE);
  let rimWarp = 0.88 + 0.08 * sin(rimAng * 3.0 + 0.7) * cos(rimAng * 2.0 - 1.1) + 0.05 * sin(rimAng * 5.0 + 2.3);
  let effR = iceMaxR * rimWarp;
  let instSeed = fract(inst.scaleYawPhaseVar.z * 0.15915494);
  let dStart = effR * (0.42 + instSeed * 0.32); let dEnd = min(iceMaxR, dStart + effR * 0.24);
  let distFade = (1.0 - smoothstep(dStart, dEnd, dScatter)) * (1.0 - smoothstep(3000.0 + instSeed * 1200.0, 7000.0 + instSeed * 1500.0, max(0.0, u.cameraMeta.x)));
  if (distFade <= 0.01) {
    out.pos = vec4<f32>(2.0, 2.0, -1.0, 1.0);
    return out;
  }

  let bergH = inst.posAndHeight.w * distFade;
  let bergW = bergH * inst.scaleYawPhaseVar.x;
  let yaw = inst.scaleYawPhaseVar.y;
  let phase = inst.scaleYawPhaseVar.z;
  let t = u.cameraMeta.w;

  // Slow per-instance bob + gentle pitch/roll tilt motion
  let bob = sin(t * 0.55 + phase) * 0.35;
  let pitch = sin(t * 0.38 + phase * 1.7) * 0.032;
  let roll = cos(t * 0.31 + phase * 2.3) * 0.028;

  var lp = vec3<f32>(in.pos.x * bergW, in.pos.y * bergH, in.pos.z * bergW);
  // Inverse-transpose normal scaling for non-uniform (bergW, bergH, bergW) stretch
  var ln = normalize(in.normal / vec3<f32>(max(bergW, 0.01), max(bergH, 0.01), max(bergW, 0.01)));
  // Apply small pitch around X then roll around Z
  let cp = cos(pitch); let sp = sin(pitch);
  lp = vec3<f32>(lp.x, lp.y * cp - lp.z * sp, lp.y * sp + lp.z * cp);
  ln = vec3<f32>(ln.x, ln.y * cp - ln.z * sp, ln.y * sp + ln.z * cp);
  let cr = cos(roll); let sr = sin(roll);
  lp = vec3<f32>(lp.x * cr - lp.y * sr, lp.x * sr + lp.y * cr, lp.z);
  ln = vec3<f32>(ln.x * cr - ln.y * sr, ln.x * sr + ln.y * cr, ln.z);
  lp.y = lp.y + bob;

  let cy = cos(yaw); let sy = sin(yaw);
  let rotP = vec3<f32>(lp.x * cy - lp.z * sy, lp.y, lp.x * sy + lp.z * cy);
  let rotN = normalize(vec3<f32>(ln.x * cy - ln.z * sy, ln.y, ln.x * sy + ln.z * cy));
  let relPos = baseRel + rotP;

  out.pos = u.viewProj * vec4<f32>(relPos, 1.0);
  out.relPos = relPos;
  out.worldNormal = rotN;
  out.objPos = in.pos;
  out.aux = in.aux;
  out.waterMeta = vec3<f32>(rotP.y, phase, camDist);
  return out;
}

@vertex fn vs_iceberg_lod0(in: PropVSIn, @builtin(instance_index) idx: u32) -> IceVSOut {
  return evalIcebergVertex(in, idx, false);
}
@vertex fn vs_iceberg_lod1(in: PropVSIn, @builtin(instance_index) idx: u32) -> IceVSOut {
  return evalIcebergVertex(in, idx, true);
}

@fragment
fn fs_iceberg(in: IceVSOut) -> @location(0) vec4<f32> {
  let waterH = in.waterMeta.x;
  let camDist = in.waterMeta.z;
  let detailFade = 1.0 - smoothstep(140.0, 950.0, camDist);

  // Triplanar photographic cryo-ice (`ice_glacial` layer 10) & snow crust (`snow_crust` layer 7)
  let baseN = normalize(in.worldNormal);
  let triW3 = pow(abs(baseN), vec3<f32>(4.0));
  let triW = triW3 / max(1e-4, triW3.x + triW3.y + triW3.z);
  let iceUv = in.objPos * vec3<f32>(1.15, 1.85, 1.15) + vec3<f32>(in.waterMeta.y * 0.37);
  let iceMip = clamp(log2(max(1.0, camDist * 0.035)), 0.0, 4.5);
  let iceAlb = textureSampleLevel(pbrAlbedoTex, pbrSampler, iceUv.xy, 10, iceMip) * triW.z
    + textureSampleLevel(pbrAlbedoTex, pbrSampler, iceUv.yz, 10, iceMip) * triW.x
    + textureSampleLevel(pbrAlbedoTex, pbrSampler, iceUv.xz, 10, iceMip) * triW.y;
  let iceNrm = textureSampleLevel(pbrNormalTex, pbrSampler, iceUv.xy, 10, iceMip) * triW.z
    + textureSampleLevel(pbrNormalTex, pbrSampler, iceUv.yz, 10, iceMip) * triW.x
    + textureSampleLevel(pbrNormalTex, pbrSampler, iceUv.xz, 10, iceMip) * triW.y;
  let snowAlb = textureSampleLevel(pbrAlbedoTex, pbrSampler, iceUv.xz * 1.1, 7, iceMip);

  var N = baseN;
  if (detailFade > 0.01) {
    let tN = (iceNrm.xyz * 2.0 - 1.0) * vec3<f32>(1.15, 1.15, 1.0);
    let upRefI = select(vec3<f32>(0.0, 1.0, 0.0), vec3<f32>(1.0, 0.0, 0.0), abs(baseN.y) > 0.90);
    let tVecI = normalize(cross(upRefI, baseN));
    let bVecI = normalize(cross(baseN, tVecI));
    let nPertI = normalize(tVecI * tN.x + bVecI * tN.y + baseN * max(0.28, tN.z));
    // Subtle wind-sculpted snow-drift micro-relief so tabular tops aren't flat white
    let driftP = in.objPos * vec3<f32>(3.6, 5.2, 3.6) + vec3<f32>(in.waterMeta.y * 0.71);
    let drift0 = fbm3p(driftP);
    let driftX = fbm3p(driftP + vec3<f32>(0.14, 0.0, 0.0));
    let driftZ = fbm3p(driftP + vec3<f32>(0.0, 0.0, 0.14));
    let snowDriftN = normalize(baseN + vec3<f32>(drift0 - driftX, 0.0, drift0 - driftZ) * 1.45);
    let topBlend = clamp(smoothstep(0.55, 0.85, baseN.y) * 0.65 + in.aux.x * 0.35, 0.0, 1.0);
    N = normalize(mix(baseN, mix(nPertI, snowDriftN, topBlend * 0.65), detailFade * 0.82));
  }

  let L = normalize(u.sunDir.xyz);
  let V = normalize(-in.relPos);
  let H = normalize(L + V);
  let ndl = max(0.0, dot(N, L));
  let dayFactor = smoothstep(-0.14, 0.28, L.y);
  let sunVis = smoothstep(-0.06, 0.14, L.y);
  let atmo = clamp(u.cameraMeta.y, 0.0, 1.0);
  let skyAmbient = mix(vec3<f32>(0.026, 0.036, 0.058), mix(u.skyHorizon.rgb, u.atmo.rgb, 0.36), dayFactor * atmo);
  let starTint = mix(vec3<f32>(1.0), u.starColor.rgb, 0.30);

  // Snow top vs fractured glacial cyan-blue vertical faces modulated by Nano Banana PBR textures
  let snowMask = clamp(smoothstep(0.55, 0.85, N.y) * 0.78 + in.aux.x * 0.52, 0.0, 1.0) * smoothstep(0.35, 2.1, waterH);
  let iceLuma = max(0.08, dot(iceAlb.rgb, vec3<f32>(0.299, 0.587, 0.114)));
  let glacialBlue = mix(vec3<f32>(0.24, 0.62, 0.86), u.ice.rgb * vec3<f32>(0.76, 0.94, 1.12), 0.48)
    * clamp(iceAlb.rgb / iceLuma, vec3<f32>(0.72), vec3<f32>(1.32)) * mix(0.68, 1.36, iceLuma);
  let snowTop = mix(u.ice.rgb, vec3<f32>(0.97, 0.99, 1.0), 0.68) * mix(0.76, 1.18, snowAlb.r);
  var baseCol = mix(glacialBlue, snowTop, snowMask) * in.aux.y * mix(1.0, mix(iceAlb.a, snowAlb.a, snowMask), 0.78);

  // Dark wet glossy rim right above the waterline (0..1.8 m)
  let wetRim = (1.0 - smoothstep(0.0, 1.8, max(0.0, waterH))) * smoothstep(-0.6, 0.05, waterH);
  baseCol = baseCol * (1.0 - 0.44 * wetRim);

  // Subtle submerged keel attenuation under water surface
  let subMask = smoothstep(0.2, -4.5, waterH);
  baseCol = mix(baseCol, u.oceanDeep.rgb * vec3<f32>(0.65, 1.05, 1.25), subMask * 0.58);

  // View-dependent fake subsurface scattering glow through glacial faces
  let sssDir = normalize(-L + N * 0.45);
  let sss = pow(clamp(dot(V, sssDir), 0.0, 1.0), 3.0) * (1.0 - snowMask * 0.72) * dayFactor * smoothstep(-3.0, 1.0, waterH);
  let sssGlow = vec3<f32>(0.18, 0.68, 0.92) * sss * 0.85;

  let iceRough = mix(clamp(iceNrm.a, 0.10, 0.42), 0.08, wetRim);
  let specPower = mix(96.0, 18.0, iceRough);
  let specGain = mix(0.42, 0.92, max(wetRim, 1.0 - iceRough));
  let spec = pow(max(0.0, dot(N, H)), specPower) * specGain * sunVis;
  let wrap = max(0.0, (dot(N, L) + 0.52) / 1.52);
  let aurDir = u.auroraDir.xyz;
  let aurRimCol = mix(u.auroraLight.rgb, u.auroraLight.rgb * vec3<f32>(1.18, 0.88, 1.38), u.auroraDir.w);
  let aurTop = u.auroraLight.rgb * (0.38 + 0.62 * max(0.0, dot(N, aurDir)));
  let aurSpec = pow(max(0.0, dot(N, normalize(aurDir + V))), 24.0) * 0.45 * u.auroraLight.rgb;
  let aurRim = aurRimCol * pow(1.0 - max(0.0, dot(N, V)), 3.0) * smoothstep(-0.12, 0.68, dot(N, aurDir)) * (0.28 + snowMask * 0.34);

  let csmIce = envEvalCsmShadow(in.relPos, camDist, N, L);
  let iblIce = mix(skyAmbient * (0.56 + 0.34 * max(0.0, N.y)), envEvalSHDiffuse(N) * 0.92, clamp(envU.iblMeta.x * 0.75, 0.0, 0.75));
  let iblIceSpec = envSampleSpecularIbl(reflect(-V, N), iceRough) * pow(1.0 - max(0.0, dot(N, V)), 3.2) * mix(0.28, 0.68, max(wetRim, 1.0 - iceRough));
  let secI = envEvalSecondaryLights(N, V, iceRough, 0.45, 0.25, 1.0);
  var lit = baseCol * (iblIce + aurTop + secI.diff + starTint * (ndl * 0.92 + wrap * 0.40) * sunVis * envSunTransmittance() * csmIce) + sssGlow * csmIce + starTint * spec * csmIce + secI.spec + iblIceSpec + aurSpec + aurRim;
  lit = lit / (vec3<f32>(0.88) + lit * 0.30);

  let isUnderwater = u.flags.y > 0.5 && u.planet.seaLevel > 0.001 && u.cameraMeta.x < 0.0;
  if (isUnderwater) {
    let subDepth = clamp(-u.cameraMeta.x / 180.0, 0.0, 1.0);
    let waterFogCol = mix(u.oceanShallow.rgb, u.oceanDeep.rgb, smoothstep(0.0, 0.72, subDepth)) * (0.20 + 0.80 * dayFactor);
    let uFogT = 1.0 - exp(-camDist * mix(0.0085, 0.018, subDepth));
    lit = mix(lit * max(0.24, mix(1.0, 0.36, subDepth)), waterFogCol, clamp(uFogT, 0.0, 0.96));
  } else {
    let pressureBar = max(0.0, u.cameraMeta.z);
    let fogDensity = smoothstep(0.005, 0.12, pressureBar) * clamp(atmo * 0.92 + clamp(log2(1.0 + pressureBar) * 0.22, 0.0, 0.55), 0.0, 0.98);
    let expFogT = clamp((1.0 - exp(-camDist * (2.6 / max(u.extra.x, 1200.0)))) * fogDensity, 0.0, 0.96);
    let atmoFogColor = mix(vec3<f32>(0.02, 0.032, 0.064), u.skyHorizon.rgb, dayFactor) * (0.35 + 0.65 * dayFactor) + u.auroraLight.rgb * (0.14 * (1.0 - dayFactor));
    lit = mix(lit, atmoFogColor, expFogT);
  }

  return vec4<f32>(lit, 1.0);
}
