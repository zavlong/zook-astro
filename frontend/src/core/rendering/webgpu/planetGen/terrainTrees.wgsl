// Zook Astro — Stage 5 GPU-Driven 15-Archetype, 3-Tier Foliage LOD Trees (WGSL)
//
// Concatenated after `samplePlanet.wgsl`, `planetCellNoise.wgsl`, `terrainWindField.wgsl`, and `terrainCityField.wgsl`.
// Features:
//   - Planet-anchored 16 m snapped cell scatter (128×128 = ±1024 m, circular cutoff 1008 m)
//   - Low-frequency 3D planet-anchored fBm clumping mask for organic groves & clearings
//   - 5 biomes × 3 procedural archetypes = 15 indirect draw slots per LOD (zero CPU readback)
//   - 3-tier distance LODs:
//       LOD0 (0–45 m):    alpha-masked 8-vertex leaf-cluster cards (`discard`, NO blending)
//       LOD1 (45–160 m):  simplified 4-vertex alpha-masked leaf cards (intermediate leafy stage)
//       LOD2 (160 m+):    opaque grounded impostors (NO `discard`, Early-Z intact)
//   - Cylindrical procedural bark noise, ground-contact AO, per-instance hue/scale/wind sway,
//     fake crown AO, and distance bump/detail fade `1.0 - smoothstep(20.0, 150.0, distToCam)`.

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

struct TreeInstance {
  // .x = dxEastM, .y = heightM, .z = dzNorthM, .w = treeHeightM
  posAndHeight: vec4<f32>,
  // .x = widthScale, .y = yawRad, .z = tintJitter [0..1], .w = archId + 1 (0 = dead)
  scaleYawTintAlive: vec4<f32>,
};

struct ClipmapRingMeta {
  originCellSkirt: vec4<f32>,
  innerBounds: vec4<f32>,
  morphMeta: vec4<u32>,
  flags: vec4<u32>,
};

const TREE_ARCHETYPE_COUNT: u32 = 15u;
const TREE_MAX_PER_ARCH: u32 = 8192u;
const TREE_SCATTER_RADIUS_M: f32 = 2000.0;

@group(0) @binding(0) var<uniform> u: TerrainUniforms;
@group(0) @binding(1) var<storage, read> ringMeta: array<ClipmapRingMeta>;
@group(0) @binding(2) var<storage, read> bakedSamples: array<vec4<f32>>;
@group(0) @binding(3) var<storage, read> bakedLandforms: array<vec4<f32>>;
@group(0) @binding(4) var<storage, read_write> treePlaceOut: array<TreeInstance>;
@group(0) @binding(5) var<storage, read_write> treeIndirectArgs: array<atomic<u32>>;
@group(0) @binding(6) var<storage, read> bakedNormals: array<vec4<f32>>;
@group(0) @binding(7) var<storage, read> settlement: SettlementBuffer;
@group(0) @binding(8) var<storage, read> cityFootprintGrid: array<vec4<f32>>;

fn treeBlockedByRoadOrBuilding(treeEastM: f32, treeNorthM: f32, treeDir: vec3<f32>, cityCount: u32) -> bool {
  let invR = 1.0 / max(u.anchorDir.w, 1000.0);
  let padRad = 17.5 * invR;
  let hdrInter = min(u32(max(0.0, settlement.roads[0].aAndWidth.x) + 0.5), MAX_ROAD_SEGMENTS - 1u);
  let hdrTotal = min(u32(max(0.0, settlement.roads[0].aAndWidth.y) + 0.5), MAX_ROAD_SEGMENTS - 1u);
  for (var ri: u32 = 1u; ri <= hdrInter; ri = ri + 1u) {
    let seg = settlement.roads[ri];
    let a = seg.aAndWidth.xyz;
    let b = seg.bAndType.xyz;
    let clr = seg.aAndWidth.w * 1.15 + padRad;
    if (length(treeDir - (a + b) * 0.5) > length(b - a) * 0.5 + clr) { continue; }
    if (distToRoadSegment(treeDir, a, b) < clr) { return true; }
  }
  for (var ci: u32 = 0u; ci < cityCount; ci = ci + 1u) {
    let cp = settlement.cities[ci];
    let rOff = cityRoadOffset(cp);
    let rCnt = cityRoadCount(cp);
    if (rCnt > 0u && length(treeDir - cp.dirAndCore.xyz) < cp.radiiAndMeta.x * 1.45) {
      let rEnd = min(rOff + rCnt, hdrTotal + 1u);
      for (var lri: u32 = rOff; lri < rEnd; lri = lri + 1u) {
        let seg = settlement.roads[lri];
        let a = seg.aAndWidth.xyz;
        let b = seg.bAndType.xyz;
        let clr = seg.aAndWidth.w * 1.15 + padRad;
        if (length(treeDir - (a + b) * 0.5) > length(b - a) * 0.5 + clr) { continue; }
        if (distToRoadSegment(treeDir, a, b) < clr) { return true; }
      }
    }
  }
  // 3×3 building/rural-prop occupancy check on exact cs_place_cities 20 m dominant-axis grid
  let ad = u.anchorDir.xyz;
  let absA = abs(ad);
  let camE0 = ringMeta[0].originCellSkirt.x;
  let camN0 = ringMeta[0].originCellSkirt.y;
  let p0 = splitPlanetCell(u.anchorCell.xyz, u.anchorFrac.xyz, camE0 * u.east.xyz + camN0 * u.north.xyz, 0u);
  let pT = splitPlanetCell(u.anchorCell.xyz, u.anchorFrac.xyz, treeEastM * u.east.xyz + treeNorthM * u.north.xyz, 0u);
  var bA0: i32 = 0; var bB0: i32 = 0; var bAT: i32 = 0; var bBT: i32 = 0;
  if (absA.y >= absA.x && absA.y >= absA.z) {
    bA0 = cityFloorDivI32(p0.cell.x, 20); bB0 = cityFloorDivI32(p0.cell.z, 20);
    bAT = cityFloorDivI32(pT.cell.x, 20); bBT = cityFloorDivI32(pT.cell.z, 20);
  } else if (absA.x >= absA.z) {
    bA0 = cityFloorDivI32(p0.cell.y, 20); bB0 = cityFloorDivI32(p0.cell.z, 20);
    bAT = cityFloorDivI32(pT.cell.y, 20); bBT = cityFloorDivI32(pT.cell.z, 20);
  } else {
    bA0 = cityFloorDivI32(p0.cell.x, 20); bB0 = cityFloorDivI32(p0.cell.y, 20);
    bAT = cityFloorDivI32(pT.cell.x, 20); bBT = cityFloorDivI32(pT.cell.y, 20);
  }
  let gX = (bAT - bA0) + 80;
  let gY = (bBT - bB0) + 80;
  if (gX >= 0 && gX < 160 && gY >= 0 && gY < 160) {
    for (var dy: i32 = -1; dy <= 1; dy = dy + 1) {
      let ny = gY + dy;
      if (ny < 0 || ny >= 160) { continue; }
      for (var dx: i32 = -1; dx <= 1; dx = dx + 1) {
        let nx = gX + dx;
        if (nx < 0 || nx >= 160) { continue; }
        let occ = cityFootprintGrid[u32(ny) * 160u + u32(nx)];
        if (occ.w > 0.5 && length(vec2<f32>(treeEastM - occ.x, treeNorthM - occ.y)) < occ.z + 7.5) {
          return true;
        }
      }
    }
  }
  return false;
}

@compute @workgroup_size(8, 8, 1)
fn cs_place_trees(@builtin(global_invocation_id) gid: vec3<u32>) {
  if (gid.x >= 256u || gid.y >= 256u) {
    return;
  }

  let propDensT = clamp(u.anchorFrac.w, 0.0, 2.0);
  if (propDensT <= 0.001) {
    return;
  }
  let hasBio = u.flags.x > 0.5 && u.flags.z < 0.5 && u.flags.w < 0.5;
  if (!hasBio) {
    return;
  }

  // Frustum-forward planet-anchored dominant-axis global i32 16 m lattice
  let CELL_M: f32 = 16.0;
  let ad = u.anchorDir.xyz;
  let absA = abs(ad);
  let camE0 = u.landLow.w;
  let camN0 = u.landHigh.w;
  let camAnchorDelta = camE0 * u.east.xyz + camN0 * u.north.xyz;
  let c4 = splitPlanetCell(u.anchorCell.xyz, u.anchorFrac.xyz, camAnchorDelta, 4u);

  let relA = i32(gid.x) - 128;
  let relB = i32(gid.y) - 128;

  var cellA0: i32 = 0;
  var cellB0: i32 = 0;
  var fracA0: f32 = 0.0;
  var fracB0: f32 = 0.0;
  var faceId: i32 = 0;
  if (absA.y >= absA.x && absA.y >= absA.z) {
    cellA0 = c4.cell.x; cellB0 = c4.cell.z;
    fracA0 = c4.frac.x; fracB0 = c4.frac.z;
    faceId = select(0, 1, ad.y < 0.0);
  } else if (absA.x >= absA.z) {
    cellA0 = c4.cell.y; cellB0 = c4.cell.z;
    fracA0 = c4.frac.y; fracB0 = c4.frac.z;
    faceId = select(2, 3, ad.x < 0.0);
  } else {
    cellA0 = c4.cell.x; cellB0 = c4.cell.y;
    fracA0 = c4.frac.x; fracB0 = c4.frac.y;
    faceId = select(4, 5, ad.z < 0.0);
  }

  let ce = cellA0 + relA;
  let cn = cellB0 + relB;
  let seed = u.planet.planetSeed;

  let hJit = hash3vec(ce, cn, faceId, seed + 12497u);
  let offA = (f32(relA) + 0.12 + hJit.x * 0.76 - fracA0) * CELL_M;
  let offB = (f32(relB) + 0.12 + hJit.y * 0.76 - fracB0) * CELL_M;

  var offsetVec: vec3<f32>;
  if (faceId <= 1) {
    let offD = -(offA * ad.x + offB * ad.z) / ad.y;
    offsetVec = vec3<f32>(offA, offD, offB);
  } else if (faceId <= 3) {
    let offD = -(offA * ad.y + offB * ad.z) / ad.x;
    offsetVec = vec3<f32>(offD, offA, offB);
  } else {
    let offD = -(offA * ad.x + offB * ad.y) / ad.z;
    offsetVec = vec3<f32>(offA, offB, offD);
  }

  let localOffE = dot(offsetVec, u.east.xyz);
  let localOffN = dot(offsetVec, u.north.xyz);
  if (length(vec2<f32>(localOffE, localOffN)) > TREE_SCATTER_RADIUS_M) {
    return;
  }

  let treeEastM = camE0 + localOffE;
  let treeNorthM = camN0 + localOffN;

  // Gentle behind-camera cone rejection keeps dense forests well inside TREE_MAX_PER_ARCH.
  let camEN = vec2<f32>(-u.tileRelCam.x, u.tileRelCam.z);
  let toScat = vec2<f32>(camE0, camN0) - camEN;
  let toScatLen = length(toScat);
  if (toScatLen > 120.0) {
    let fwdDir = toScat / toScatLen;
    if (dot(vec2<f32>(treeEastM, treeNorthM) - camEN, fwdDir) < -260.0) {
      return;
    }
  }

  // O(1) lookup of finest nested clipmap ring containing (treeEastM, treeNorthM)
  var foundRing: i32 = -1;
  var fuv = vec2<f32>(0.0);
  for (var L: u32 = 0u; L < 9u; L = L + 1u) {
    let rMeta = ringMeta[L];
    let cs = rMeta.originCellSkirt.z;
    let dx = treeEastM - rMeta.originCellSkirt.x;
    let dz = treeNorthM - rMeta.originCellSkirt.y;
    let half = 31.0 * cs;
    if (abs(dx) <= half && abs(dz) <= half) {
      foundRing = i32(L);
      fuv = vec2<f32>(dx / cs + 33.0, dz / cs + 33.0);
      break;
    }
  }
  if (foundRing < 0) {
    return;
  }

  let ringBase = u32(foundRing) * 4489u;
  let ix0 = clamp(u32(floor(fuv.x)), 0u, 65u);
  let iz0 = clamp(u32(floor(fuv.y)), 0u, 65u);
  let fx = fract(fuv.x);
  let fz = fract(fuv.y);

  let i00 = ringBase + iz0 * 67u + ix0;
  let i10 = i00 + 1u;
  let i01 = i00 + 67u;
  let i11 = i01 + 1u;

  let s4 = mix(
    mix(bakedSamples[i00], bakedSamples[i10], fx),
    mix(bakedSamples[i01], bakedSamples[i11], fx),
    fz
  );
  let lf = mix(
    mix(bakedLandforms[i00], bakedLandforms[i10], fx),
    mix(bakedLandforms[i01], bakedLandforms[i11], fx),
    fz
  );
  let slope = mix(
    mix(bakedNormals[i00].w, bakedNormals[i10].w, fx),
    mix(bakedNormals[i01].w, bakedNormals[i11].w, fx),
    fz
  );

  let elev = s4.x;
  let tempK = s4.y;
  let moist = s4.z;
  let heightM = s4.w;
  let seaLevel = u.planet.seaLevel;
  let freezingK = u.sunDir.w;
  let altNorm = clamp((elev - seaLevel) / max(0.01, 1.0 - seaLevel), 0.0, 1.0);
  let curDrop = (treeEastM * treeEastM + treeNorthM * treeNorthM) * (0.5 / max(u.anchorDir.w, 1000.0));
  let trueGroundM = heightM + curDrop;

  let hasOcean = u.flags.y > 0.5 && seaLevel > 0.001;
  let dryOk = !hasOcean || (trueGroundM > 0.8 && altNorm > 0.012);
  let coastW = select(1.0, smootherstep(0.012, 0.075, altNorm), hasOcean);
  let timberW = 1.0 - smootherstep(0.32, 0.68, altNorm);
  let moistW = smootherstep(0.14, 0.24, moist);
  let dTHeat = select(tempK - 273.15, tempK - freezingK, freezingK > 1.0);
  let heatW = 1.0 - smootherstep(50.0, 72.0, dTHeat);
  let snowBase = 1.0 - smootherstep(freezingK - 22.0, freezingK + 6.0, tempK);
  let alpineSnow = smootherstep(0.50, 0.90, altNorm) * (1.0 - smootherstep(freezingK - 6.0, freezingK + 18.0, tempK));
  let landSnowMask = select(0.0, clamp(snowBase * (0.42 + 0.68 * smootherstep(0.08, 0.55, moist)) + alpineSnow * 0.72, 0.0, 1.0), freezingK > 1.0);
  let snowW = select(1.0, 1.0 - smootherstep(0.32, 0.62, landSnowMask), freezingK > 1.0);
  let tempW = select(1.0, smootherstep(freezingK + 0.5, freezingK + 7.0, tempK), freezingK > 1.0) * heatW * snowW;
  let slopeW = 1.0 - smootherstep(0.20, 0.42, slope);
  let lavaFissureW = (1.0 - smootherstep(0.04, 0.14, lf.x)) * (1.0 - smootherstep(0.35, 0.58, lf.y));
  let baseSuit = coastW * timberW * moistW * tempW * slopeW * lavaFissureW;

  if (!dryOk || baseSuit <= 0.005) {
    return;
  }

  // Tree suppression: Downtown 0%, Suburbs ~30-50%, Mine ~0-5%, Agri ~10-15%
  var suburbTreeThin: f32 = 1.0;
  let treeCityCount = min(u32(max(0.0, u.colonyMeta.w) + 0.5), MAX_COLONY_CITIES);
  if (u.colonyMeta.x > 0.01) {
    let invRTree = 1.0 / max(u.anchorDir.w, 1000.0);
    let treeDir = normalize(u.anchorDir.xyz + (treeEastM * u.east.xyz + treeNorthM * u.north.xyz) * invRTree);
    let isIceTree = freezingK > 1.0 && tempK <= freezingK + 8.0;
    if (treeBlockedByRoadOrBuilding(treeEastM, treeNorthM, treeDir, treeCityCount)) {
      return;
    }
    var inSuburbTree = false;
    if (slope < 0.14) {
      for (var ci: u32 = 0u; ci < treeCityCount; ci = ci + 1u) {
        let cp = settlement.cities[ci];
        let cDomed = (cityPointFlags(cp) & CITY_FLAG_DOMED) != 0u;
        if (isIceTree && !cDomed) { continue; }
        let dOut = evalCityDistricts(treeDir, cp);
        if (dOut.x > 0.20 || dOut.y > 0.25) {
          return;
        }
        let csmp = evalCityPoint(treeDir, cp, ci, seed);
        if (csmp.y > 0.30) {
          return;
        }
        if (csmp.z > 0.16) {
          inSuburbTree = true;
          suburbTreeThin = min(suburbTreeThin, mix(0.50, 0.30, csmp.z));
        }
      }
    }
    if (!inSuburbTree && u.colonyColor.w < 0.5) {
      let mineSc = evalMineSuitability(treeDir, altNorm, slope, u.colonyStyle.z, seed);
      if (mineSc > 0.34) {
        suburbTreeThin = min(suburbTreeThin, mix(1.0, 0.02, smoothstep(0.34, 0.58, mineSc)));
      }
      let agriIntT = max(0.0, u.tileRelCam.w);
      let solarIntT = max(0.0, -u.tileRelCam.w);
      if (!isIceTree && slope < 0.14 && solarIntT > 0.01 && altNorm <= 0.48) {
        let solarSc = evalSolarSuitability(treeDir, tempK, freezingK, moist, solarIntT, seed);
        if (solarSc > 0.34) {
          suburbTreeThin = min(suburbTreeThin, mix(1.0, 0.025, smoothstep(0.34, 0.58, solarSc)));
        }
      }
      if (!isIceTree && slope < 0.14 && agriIntT > 0.01 && altNorm <= 0.48) {
        let agriSc = evalAgriSuitability(treeDir, tempK, freezingK, moist, agriIntT, seed);
        if (agriSc > 0.34) {
          let vFreq = clamp(u.anchorDir.w / 260.0, 600.0, 4800.0);
          let vor = evalAgriVoronoi3D(treeDir, vFreq, seed);
          let hedgerow = 1.0 - smoothstep(0.0, 0.11, vor.y);
          let agriW = smoothstep(0.34, 0.62, agriSc);
          suburbTreeThin = min(suburbTreeThin, mix(1.0, mix(0.03, 0.38, hedgerow), agriW));
        }
      }
    }
  }

  // Low-frequency 3D planet-anchored fBm clumping mask for organic groves & clearings
  let propWorldDelta = treeEastM * u.east.xyz + treeNorthM * u.north.xyz;
  let clumpN = fbm3DPlanetCell(u.anchorCell.xyz, u.anchorFrac.xyz, propWorldDelta, 8u, seed + 19013u, 3u);
  let clumpMask = smoothstep(0.24, 0.76, clumpN);
  let treeSuit = baseSuit * mix(0.18, 1.25, clumpMask);

  let hSpecA = hash3f(ce, cn, faceId + 6, seed + 12703u);
  let hSpecB = hash3f(ce, cn, faceId + 12, seed + 12829u);
  let hKeep = hash3f(ce, cn, faceId, seed + 12007u);
  let hArch = hash3f(ce, cn, faceId + 19, seed + 13513u);

  let dT = select(20.0, tempK - freezingK, freezingK > 1.0) + (hSpecA - 0.5) * 7.0;
  let mJit = moist + (hSpecB - 0.5) * 0.08;

  var biomeId: u32 = 1u;
  var speciesDensity: f32 = 0.72;
  var baseH: f32 = 16.0 + hJit.x * 16.0;
  var widthScale: f32 = 0.92 + hJit.y * 0.34;
  var minH: f32 = 9.0;
  var maxH: f32 = 58.0;

  if (mJit < 0.30 || dT < 3.0) {
    biomeId = 4u;
    speciesDensity = 0.42;
    baseH = 3.2 + hJit.x * 4.4;
    widthScale = 1.15 + hJit.y * 0.45;
    minH = 2.4;
    maxH = 9.5;
  } else if (dT < 14.0 && mJit >= 0.38) {
    biomeId = 0u;
    speciesDensity = 0.74;
    baseH = 15.0 + hJit.x * 18.0;
    widthScale = 0.74 + hJit.y * 0.24;
  } else if (dT >= 26.0 && mJit >= 0.52) {
    biomeId = 2u;
    speciesDensity = 0.84;
    baseH = 22.0 + hJit.x * 22.0;
    widthScale = 1.02 + hJit.y * 0.34;
  } else if (mJit >= 0.48) {
    biomeId = 1u;
    speciesDensity = 0.74;
    baseH = 16.0 + hJit.x * 16.0;
    widthScale = 0.92 + hJit.y * 0.34;
  } else {
    biomeId = 3u;
    speciesDensity = 0.26;
    baseH = 10.0 + hJit.x * 10.0;
    widthScale = 1.12 + hJit.y * 0.36;
    minH = 7.0;
    maxH = 26.0;
  }

  if (hKeep > treeSuit * speciesDensity * suburbTreeThin * propDensT) {
    return;
  }

  let variantId = min(2u, u32(hArch * 3.0));
  let archId = biomeId * 3u + variantId;
  let gravScale = clamp(1.0 / pow(max(0.25, u.planet.gravity), 0.45), 0.55, 1.85);
  let edgeScale = mix(0.55, 1.0, smootherstep(0.0, 0.42, baseSuit));
  let treeH = clamp(baseH * gravScale * edgeScale, minH, maxH);

  let slot = atomicAdd(&treeIndirectArgs[archId * 5u + 1u], 1u);
  if (slot >= TREE_MAX_PER_ARCH) {
    return;
  }
  atomicAdd(&treeIndirectArgs[(TREE_ARCHETYPE_COUNT + archId) * 5u + 1u], 1u);
  atomicAdd(&treeIndirectArgs[(TREE_ARCHETYPE_COUNT * 2u + archId) * 5u + 1u], 1u);

  // Slope-aware root sink keeps wide shrubs & trees grounded even on steep hillsides
  let sinkM = 0.45 + slope * treeH * widthScale * 0.34;
  var inst: TreeInstance;
  inst.posAndHeight = vec4<f32>(treeEastM, heightM - sinkM, treeNorthM, treeH);
  inst.scaleYawTintAlive = vec4<f32>(widthScale, hJit.z * 6.2831853, hash3f(ce, cn, faceId, seed + 13001u), f32(archId) + 1.0);
  treePlaceOut[archId * TREE_MAX_PER_ARCH + slot] = inst;
}

// ── Render Bindings ──────────────────────────────────────────────────────────
@group(0) @binding(1) var<storage, read> treeInstances: array<TreeInstance>;
@group(0) @binding(2) var leafAtlasTex: texture_2d<f32>;
@group(0) @binding(3) var leafAtlasSampler: sampler;
@group(1) @binding(0) var pbrAlbedoTex: texture_2d_array<f32>;
@group(1) @binding(1) var pbrNormalTex: texture_2d_array<f32>;
@group(1) @binding(2) var pbrSampler: sampler;

struct TreeVSIn {
  @location(0) pos: vec3<f32>,
  @location(1) normal: vec3<f32>,
  @location(2) partAndAO: vec2<f32>,
  @location(3) uv: vec2<f32>,
};

struct TreeVSOut {
  @builtin(position) pos: vec4<f32>,
  @location(0) relPos: vec3<f32>,
  @location(1) normalLocal: vec3<f32>,
  @location(2) partAO: vec2<f32>,
  @location(3) uv: vec2<f32>,
  @location(4) metaPacked: vec4<f32>, // .x = tint, .y = biomeId, .z = camDist, .w = localHeight
};

fn evalTreeVertex(in: TreeVSIn, instanceIdx: u32, lodTier: u32) -> TreeVSOut {
  let inst = treeInstances[instanceIdx];
  var out: TreeVSOut;
  // Hybrid/Full Volumetric Splats mode (`bit 12` = 4096 in `u.anchorCell.w`):
  //   - Solid opaque depth-writing wooden trunks & primary limbs render across 0..3600 m;
  //   - Polygon leaf cards/canopies (`in.partAndAO.x > 0.5`) are suppressed across ALL LODs
  //     (0, 1, 2) and replaced by continuous 100%-splat canopies all the way to 1,510 m.
  let splatCanopyActive = (u.anchorCell.w & 4096) != 0;
  let baseRel = vec3<f32>(inst.posAndHeight.x, inst.posAndHeight.y, -inst.posAndHeight.z) + u.tileRelCam.xyz;
  let camDist = length(baseRel);
  let lodScaleS = select(clamp(u.north.w, 0.35, 2.5), 1.0, u.north.w <= 0.001);
  if (inst.scaleYawTintAlive.w < 0.5 || (splatCanopyActive && in.partAndAO.x > 0.5)) {
    out.pos = vec4<f32>(2.0, 2.0, -1.0, 1.0);
    out.relPos = vec3<f32>(0.0);
    out.normalLocal = vec3<f32>(0.0, 1.0, 0.0);
    out.partAO = vec2<f32>(0.0);
    out.uv = vec2<f32>(0.0);
    out.metaPacked = vec4<f32>(0.0);
    return out;
  }

  let archF = max(0.0, inst.scaleYawTintAlive.w - 1.0);
  let biomeF = floor(archF / 3.0 + 0.001);

  // 3-tier distance bands scaled by graphics lodDistanceScale (`u.north.w`)
  let lodScale = lodScaleS;
  let lod0End = 110.0 * lodScale;
  let lod1End = 360.0 * lodScale;
  let inBand =
    (lodTier == 0u && camDist < lod0End) ||
    (lodTier == 1u && camDist >= lod0End && camDist < lod1End) ||
    (lodTier == 2u && camDist >= lod1End);
  if (!inBand) {
    out.pos = vec4<f32>(2.0, 2.0, -1.0, 1.0);
    out.relPos = baseRel;
    out.normalLocal = vec3<f32>(0.0, 1.0, 0.0);
    out.partAO = vec2<f32>(0.0);
    out.uv = vec2<f32>(0.0);
    out.metaPacked = vec4<f32>(0.0, biomeF, camDist, 0.0);
    return out;
  }

  // Scatter-centered, noise-warped organic dissolve (matches `terrainCanopySurfels.wgsl` exactly;
  // in splat mode trunks dissolve slightly ahead of crowns so bare sticks never poke through fading canopies).
  var treeHashU = ((bitcast<u32>(i32(floor(inst.posAndHeight.x))) * 73856093u) ^ (bitcast<u32>(i32(floor(inst.posAndHeight.z))) * 19349663u) ^ u.planet.planetSeed);
  treeHashU = ((treeHashU >> 16u) ^ treeHashU) * 0x45d9f3bu;
  treeHashU = ((treeHashU >> 16u) ^ treeHashU) * 0x45d9f3bu;
  let instSeed = f32(((treeHashU >> 16u) ^ treeHashU) & 0x00ffffffu) / 16777216.0;
  let dE = inst.posAndHeight.x - u.landLow.w;
  let dN = inst.posAndHeight.z - u.landHigh.w;
  let dScatter = length(vec2<f32>(dE, dN));
  let rimAng = atan2(dN, dE);
  let rimWarp = 0.88 + 0.08 * sin(rimAng * 3.0 + 0.7) * cos(rimAng * 2.0 - 1.1) + 0.05 * sin(rimAng * 5.0 + 2.3);
  let effR = TREE_SCATTER_RADIUS_M * rimWarp;
  let dStart = effR * (0.58 + instSeed * 0.24);
  let dEnd = min(TREE_SCATTER_RADIUS_M, dStart + effR * 0.18);
  let dEndTrunk = select(dEnd, dStart + (dEnd - dStart) * 0.72, splatCanopyActive);
  let rimFade = 1.0 - smoothstep(dStart, dEndTrunk, dScatter);
  let altFade = 1.0 - smoothstep(1200.0 + instSeed * 450.0, 2400.0 + instSeed * 450.0, max(0.0, u.cameraMeta.x));
  let distFade = rimFade * altFade * (1.0 - smoothstep(3800.0 * lodScale, 6200.0 * lodScale, camDist));
  if (distFade <= 0.01) {
    out.pos = vec4<f32>(2.0, 2.0, -1.0, 1.0);
    out.relPos = baseRel;
    out.normalLocal = vec3<f32>(0.0, 1.0, 0.0);
    out.partAO = vec2<f32>(0.0);
    out.uv = vec2<f32>(0.0);
    out.metaPacked = vec4<f32>(0.0, biomeF, camDist, 0.0);
    return out;
  }

  let treeH = inst.posAndHeight.w * distFade;
  let treeW = treeH * inst.scaleYawTintAlive.x;
  let yaw = inst.scaleYawTintAlive.y;
  let cy = cos(yaw);
  let sy = sin(yaw);

  var lp = vec3<f32>(in.pos.x * treeW, in.pos.y * treeH, in.pos.z * treeW);
  var localN = in.normal;
  if (lodTier <= 1u) {
    let atmoW = clamp(u.cameraMeta.y, 0.0, 1.0);
    let windStr = clamp(max(0.0, u.flora.w), 0.0, 1.8);
    let swayD = wfEvalTreeCantileverSway(
      vec2<f32>(inst.posAndHeight.x, inst.posAndHeight.z),
      in.pos,
      treeH,
      treeW,
      yaw,
      inst.scaleYawTintAlive.z,
      u.cameraMeta.w,
      atmoW,
      windStr,
      u.planet.planetSeed,
      vec2<f32>(-u.tileRelCam.x, u.tileRelCam.z),
      vec4<f32>(u.oceanDeep.w, -99.0, -99.0, -99.0),
      biomeF > 3.5,
      vec2<f32>(u.ice.w, u.atmo.w)
    );
    lp = lp + swayD;
    let nTilt = in.normal + clamp(vec3<f32>(-swayD.x, 0.0, -swayD.z) / max(treeH * 0.5, 1.0), vec3<f32>(-0.65), vec3<f32>(0.65));
    let nTiltLen = length(nTilt);
    localN = select(in.normal, nTilt / max(nTiltLen, 1e-4), nTiltLen > 1e-4);
    if (!splatCanopyActive && in.partAndAO.x > 0.5) {
      let flutterAmp = atmoW * (0.014 + windStr * 0.020) * select(1.0, 0.30, biomeF > 3.5);
      let ph = inst.scaleYawTintAlive.z * 12.56637 + in.pos.x * 9.0 + in.pos.z * 7.0;
      let hLeaf = max(0.0, lp.y);
      lp.x = lp.x + sin(u.cameraMeta.w * 3.8 + ph) * flutterAmp * hLeaf * 0.16;
      lp.z = lp.z + cos(u.cameraMeta.w * 3.1 + ph * 1.3) * flutterAmp * hLeaf * 0.16;
    }
  }

  let rotPos = vec3<f32>(lp.x * cy - lp.z * sy, lp.y, lp.x * sy + lp.z * cy);
  let rotN = normalize(vec3<f32>(localN.x * cy - localN.z * sy, localN.y, localN.x * sy + localN.z * cy));
  let relPos = baseRel + rotPos;

  out.pos = u.viewProj * vec4<f32>(relPos, 1.0);
  out.relPos = relPos;
  out.normalLocal = rotN;
  out.partAO = in.partAndAO;
  out.uv = in.uv;
  out.metaPacked = vec4<f32>(inst.scaleYawTintAlive.z, biomeF, camDist, in.pos.y);
  return out;
}

@vertex
fn vs_tree_lod0(in: TreeVSIn, @builtin(instance_index) instanceIdx: u32) -> TreeVSOut {
  return evalTreeVertex(in, instanceIdx, 0u);
}

@vertex
fn vs_tree_lod1(in: TreeVSIn, @builtin(instance_index) instanceIdx: u32) -> TreeVSOut {
  return evalTreeVertex(in, instanceIdx, 1u);
}

@vertex
fn vs_tree_lod2(in: TreeVSIn, @builtin(instance_index) instanceIdx: u32) -> TreeVSOut {
  return evalTreeVertex(in, instanceIdx, 2u);
}

fn evalTrunkBark(uv: vec2<f32>, localH: f32, ndlRaw: f32, seed: u32) -> vec3<f32> {
  let ang = uv.x * 6.2831853;
  let cylP = vec3<f32>(cos(ang) * 1.8, uv.y * 2.6, sin(ang) * 1.8);
  let warp = (fbm3D(cylP * vec3<f32>(1.15, 0.9, 1.15), seed + 911u, 3) - 0.5) * 0.65;
  let rAng = ang + warp;
  // Natural interlocking bark plates (~1:3 vertical stretch) + subtle horizontal plate breaks
  let plates = fbm3D(vec3<f32>(cos(rAng) * 3.8, uv.y * 4.4, sin(rAng) * 3.8), seed + 1733u, 3);
  let crossCrack = fbm3D(vec3<f32>(cos(ang) * 2.4, uv.y * 10.5, sin(ang) * 2.4), seed + 2311u, 2);
  let furrowH = smoothstep(0.24, 0.78, plates * 0.76 + crossCrack * 0.24);
  let grain = fbm3D(vec3<f32>(cos(rAng) * 9.0, uv.y * 14.0 + warp * 1.5, sin(rAng) * 9.0), seed + 2909u, 2);
  let mossN = fbm3D(vec3<f32>(cos(ang) * 2.4, uv.y * 4.0, sin(ang) * 2.4), seed + 4127u, 2);
  let shadeSide = 1.0 - smoothstep(-0.05, 0.35, ndlRaw);
  let mossMask = (1.0 - smoothstep(0.05, 0.20, localH)) * shadeSide * smoothstep(0.50, 0.80, mossN);
  return vec3<f32>(furrowH, grain, mossMask);
}

fn shadeTreeSurface(in: TreeVSOut, atlasSample: vec4<f32>, useAtlas: bool) -> vec4<f32> {
  let tint = in.metaPacked.x;
  let biome = u32(in.metaPacked.y + 0.5);
  let camDist = in.metaPacked.z;
  let localH = in.metaPacked.w;
  // Fade all high-frequency procedural bump/noise detail with distance to eliminate shimmering
  let detailFade = 1.0 - smoothstep(20.0, 150.0, camDist);

  let L = normalize(u.sunDir.xyz);
  let N = normalize(in.normalLocal);
  let ndl = max(0.0, dot(N, L));
  let dayFactor = smoothstep(-0.14, 0.28, L.y);
  let sunVis = smoothstep(-0.06, 0.14, L.y);
  let atmo = clamp(u.cameraMeta.y, 0.0, 1.0);
  let skyAmbient = mix(vec3<f32>(0.026, 0.036, 0.058), mix(u.skyHorizon.rgb, u.atmo.rgb, 0.35), dayFactor * atmo);
  let starTint = mix(vec3<f32>(1.0), u.starColor.rgb, 0.32);

  var barkScale: f32 = 0.70;
  var leafTint = u.flora.rgb;
  if (biome == 0u) {
    leafTint = u.flora.rgb * vec3<f32>(0.58, 0.78, 0.86);
    barkScale = 0.64;
  } else if (biome == 1u) {
    leafTint = u.flora.rgb * mix(vec3<f32>(0.94, 1.06, 0.84), vec3<f32>(1.16, 1.00, 0.68), tint * 0.45);
    barkScale = 0.76;
  } else if (biome == 2u) {
    leafTint = u.flora.rgb * vec3<f32>(0.72, 1.18, 0.74);
    barkScale = 0.64;
  } else if (biome == 3u) {
    leafTint = mix(u.flora.rgb * vec3<f32>(1.06, 1.02, 0.66), u.landLow.rgb * vec3<f32>(0.95, 1.02, 0.56), 0.28);
    barkScale = 0.78;
  } else {
    leafTint = mix(u.flora.rgb * 0.78, u.landLow.rgb * 0.96, 0.42);
    barkScale = 0.72;
  }

  let isLeaf = step(0.5, in.partAO.x);
  // Real photographic bark scan (`bark_conifer` layer 0 / `bark_broadleaf` layer 1) + moss & lichen (`wood.js`)
  let barkLayer = select(1, 0, biome == 0u);
  let barkUV = vec2<f32>(in.uv.x * 2.0 + tint * 0.73, in.uv.y * 3.5 + tint * 0.41);
  let barkPbr = textureSample(pbrAlbedoTex, pbrSampler, barkUV, barkLayer);
  let barkNrmPbr = textureSample(pbrNormalTex, pbrSampler, barkUV, barkLayer);
  let mossPbr = textureSample(pbrAlbedoTex, pbrSampler, barkUV * 1.25, 2);
  let barkEval = evalTrunkBark(in.uv, localH, dot(N, L), u.planet.planetSeed);
  var N_eff = N;
  if (isLeaf < 0.5 && detailFade > 0.02) {
    let tN = (barkNrmPbr.xyz * 2.0 - 1.0) * vec3<f32>(1.35, 1.35, 1.0);
    let upRef = select(vec3<f32>(0.0, 1.0, 0.0), vec3<f32>(1.0, 0.0, 0.0), abs(N.y) > 0.92);
    let barkT = normalize(cross(upRef, N));
    let barkB = normalize(cross(N, barkT));
    let nPert = normalize(barkT * tN.x + barkB * tN.y + N * max(0.22, tN.z));
    N_eff = normalize(mix(N, nPert, detailFade * 0.88));
  }
  let furrowH = mix(0.68, barkPbr.a, detailFade);
  let fineG = mix(0.5, barkEval.y, detailFade);
  let rootAO = mix(0.58, 1.0, smoothstep(0.0, 0.24, localH));
  let upperBleach = mix(0.92, 1.16, smoothstep(0.35, 0.92, localH));
  let barkHueVar = mix(vec3<f32>(0.84, 0.80, 0.78), vec3<f32>(1.14, 0.98, 0.84), tint);
  let barkLuma = max(0.05, dot(barkPbr.rgb, vec3<f32>(0.299, 0.587, 0.114)));
  let photoBark = clamp(barkPbr.rgb / barkLuma, vec3<f32>(0.68), vec3<f32>(1.42)) * mix(0.48, 1.48, barkLuma);
  let woodTint = mix(u.landLow.rgb, vec3<f32>(0.50, 0.41, 0.33), 0.72) * barkHueVar * upperBleach;
  var barkCol = woodTint * barkScale * mix(vec3<f32>(1.0), photoBark, 0.45 + 0.55 * detailFade) * mix(0.52, 1.12, furrowH) * rootAO;
  // Pale crustose lichen patches on mid/upper bark (`wood.js`)
  let lichenP = smoothstep(0.58, 0.82, barkEval.y * 0.7 + barkEval.x * 0.3) * smoothstep(0.14, 0.55, localH) * select(0.0, 0.38, biome <= 2u);
  barkCol = mix(barkCol, vec3<f32>(0.54, 0.58, 0.49) * mix(0.65, 1.10, barkPbr.a), lichenP * detailFade);
  // Climbing basal moss sampled from `soil_humus`
  let basalMoss = (1.0 - smoothstep(0.06, 0.28, localH)) * smoothstep(0.38, 0.72, barkEval.z * 0.85 + (1.0 - max(0.0, dot(N, L))) * 0.35);
  if (biome <= 2u && basalMoss > 0.01) {
    let mossCol = u.flora.rgb * vec3<f32>(0.34, 0.54, 0.22) * mix(0.68, 1.44, mossPbr.g) * rootAO;
    barkCol = mix(barkCol, mossCol, basalMoss * 0.62 * detailFade);
  }
  let ndlBark = select(ndl, max(0.0, dot(N_eff, L)) * mix(0.76, 1.12, furrowH), isLeaf < 0.5);

  // Foliage hue variation (per-instance + intra-cluster `.b` shift) + atlas vein/depth shading
  let hueShift = mix(vec3<f32>(0.90, 1.05, 0.90), vec3<f32>(1.12, 0.97, 0.80), tint);
  let clusterShift = select(1.0, atlasSample.b, useAtlas);
  let intraHue = mix(vec3<f32>(0.88, 1.04, 0.90), vec3<f32>(1.14, 1.06, 0.78), clamp((clusterShift - 0.12) * 1.45, 0.0, 1.0));
  let atlasShade = select(1.0, mix(1.0, 0.66 + atlasSample.r * 0.64, detailFade), useAtlas);
  let veinLift = select(0.0, atlasSample.g * 0.18 * detailFade, useAtlas);
  let leafCol = leafTint * hueShift * mix(vec3<f32>(1.0), intraHue, detailFade * 0.85) * atlasShade * (0.86 + in.partAO.y * 0.28) + vec3<f32>(veinLift) * leafTint;

  // Warm backlit subsurface leaf translucency when looking toward the star through canopy cards
  let V = normalize(-in.relPos);
  let sss = pow(max(0.0, dot(V, -L)), 3.0) * isLeaf * (0.28 + 0.52 * select(0.4, atlasSample.g, useAtlas)) * sunVis;
  let sssTint = leafTint * starTint * vec3<f32>(1.28, 1.38, 0.68) * sss * 0.52;

  let baseCol = mix(barkCol, leafCol, isLeaf) * in.partAO.y;
  let wrap = max(0.0, (dot(N, L) + 0.42) / 1.42) * isLeaf * 0.42;
  let barkWrap = (1.0 - isLeaf) * max(0.0, (dot(N_eff, L) + 0.35) / 1.35) * 0.22;
  let skyRim = (1.0 - isLeaf) * pow(1.0 - max(0.0, dot(N, V)), 2.5) * 0.22;
  let aurDir = u.auroraDir.xyz;
  let aurRimCol = mix(u.auroraLight.rgb, u.auroraLight.rgb * vec3<f32>(1.18, 0.88, 1.38), u.auroraDir.w);
  let csmTree = envEvalCsmShadow(in.relPos, camDist, N_eff, L);
  let aurTop = u.auroraLight.rgb * (0.30 + 0.70 * max(0.0, dot(N_eff, aurDir)));
  let aurRim = aurRimCol * pow(1.0 - max(0.0, dot(N_eff, V)), 3.0) * smoothstep(-0.12, 0.65, dot(N_eff, aurDir)) * 0.28;
  let iblTree = mix(skyAmbient * (0.40 + 0.30 * max(0.0, N_eff.y) + skyRim), envEvalSHDiffuse(N_eff) * 0.88 + skyAmbient * skyRim, clamp(envU.iblMeta.x * 0.75, 0.0, 0.75));
  let secT = envEvalSecondaryLights(N_eff, V, 0.72, 0.06, isLeaf * 0.48, 1.0);
  var lit = baseCol * (iblTree + aurTop + secT.diff + starTint * (ndlBark * 1.02 + wrap + barkWrap) * sunVis * envSunTransmittance() * csmTree) + sssTint * csmTree + secT.spec + aurRim;
  lit = lit / (vec3<f32>(1.0) + lit * 0.32);

  let pressureBar = max(0.0, u.cameraMeta.z);
  let fogDensity = smoothstep(0.005, 0.12, pressureBar) * clamp(atmo * 0.92 + clamp(log2(1.0 + pressureBar) * 0.22, 0.0, 0.55), 0.0, 0.98);
  let expFogT = clamp((1.0 - exp(-camDist * (2.6 / max(u.extra.x, 1200.0)))) * fogDensity, 0.0, 0.96);
  let atmoFogColor = mix(vec3<f32>(0.02, 0.032, 0.064), u.skyHorizon.rgb, dayFactor) * (0.35 + 0.65 * dayFactor) + u.auroraLight.rgb * (0.14 * (1.0 - dayFactor));
  lit = mix(lit, atmoFogColor, expFogT);

  return vec4<f32>(lit, 1.0);
}

// LOD0 fragment shader: crisp alpha masking (`discard`), NEVER alpha blending.
@fragment
fn fs_tree_lod0(in: TreeVSOut) -> @location(0) vec4<f32> {
  let atlasSample = textureSample(leafAtlasTex, leafAtlasSampler, in.uv);
  if (in.partAO.x > 0.5 && atlasSample.a < 0.48) {
    discard;
  }
  return shadeTreeSurface(in, atlasSample, true);
}

// LOD1 intermediate simplified leaf-cluster shader: fuller mask threshold keeps mid-distance crowns lush.
@fragment
fn fs_tree_lod1(in: TreeVSOut) -> @location(0) vec4<f32> {
  let atlasSample = textureSample(leafAtlasTex, leafAtlasSampler, in.uv);
  if (in.partAO.x > 0.5 && atlasSample.a < 0.36) {
    discard;
  }
  return shadeTreeSurface(in, atlasSample, true);
}

// LOD2 fragment shader: pure opaque grounded impostors, zero `discard` -> hardware Early-Z intact!
@fragment
fn fs_tree_opaque(in: TreeVSOut) -> @location(0) vec4<f32> {
  return shadeTreeSurface(in, vec4<f32>(1.0), false);
}
