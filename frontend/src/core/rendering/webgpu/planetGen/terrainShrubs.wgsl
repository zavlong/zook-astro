// Zook Astro — Stage 5 GPU-Driven Understory Shrubs, Bushes & Ferns (WGSL)
//
// Concatenated after `samplePlanet.wgsl` and `planetCellNoise.wgsl`.
// Planet-anchored 4.0 m snapped cell scatter (160×160, radius 280 m) populating
// forest floors, savannas, and chaparral with 6 botanical understory variants:
//   0: Tropical Fern Rosette         (Q2)
//   1: Broadleaf Forest Bush         (Q1)
//   2: Flowering / Berry Shrub       (Q3, blossom mask `.b > 0.72`)
//   3: Subarctic Dwarf Pine/Juniper  (Q0)
//   4: Savanna Scrub / Tall Grass    (Q3)
//   5: Arid Chaparral Sagebrush      (Q3)
//
// Zero CPU readbacks; dual-increment indirect draw counters guarantee LOD0 (0–75 m)
// and LOD1 (75–280 m) read from the exact same instance slice without overwriting.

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

struct ShrubInstance {
  // .x = dxEastM, .y = heightM, .z = dzNorthM, .w = shrubHeightM
  posAndHeight: vec4<f32>,
  // .x = widthScale, .y = yawRad, .z = tintJitter [0..1], .w = variantId + 1 (0 = dead)
  scaleYawTintAlive: vec4<f32>,
};

struct ClipmapRingMeta {
  originCellSkirt: vec4<f32>,
  innerBounds: vec4<f32>,
  morphMeta: vec4<u32>,
  flags: vec4<u32>,
};

const SHRUB_VARIANT_COUNT: u32 = 6u;
const SHRUB_MAX_PER_VAR: u32 = 4096u;
const SHRUB_SCATTER_RADIUS_M: f32 = 280.0;

@group(0) @binding(0) var<uniform> u: TerrainUniforms;
@group(0) @binding(1) var<storage, read> ringMeta: array<ClipmapRingMeta>;
@group(0) @binding(2) var<storage, read> bakedSamples: array<vec4<f32>>;
@group(0) @binding(3) var<storage, read> bakedLandforms: array<vec4<f32>>;
@group(0) @binding(4) var<storage, read_write> shrubPlaceOut: array<ShrubInstance>;
@group(0) @binding(5) var<storage, read_write> shrubIndirectArgs: array<atomic<u32>>;
@group(0) @binding(6) var<storage, read> bakedNormals: array<vec4<f32>>;
@group(0) @binding(7) var<storage, read> settlement: SettlementBuffer;
@group(0) @binding(8) var<storage, read> cityFootprintGrid: array<vec4<f32>>;

fn shrubBlockedByRoadOrBuilding(posE: f32, posN: f32, shrubDir: vec3<f32>, cityCount: u32) -> bool {
  let padRad = 4.5 / max(u.anchorDir.w, 1000.0);
  let hdrInter = min(u32(max(0.0, settlement.roads[0].aAndWidth.x) + 0.5), MAX_ROAD_SEGMENTS - 1u);
  let hdrTotal = min(u32(max(0.0, settlement.roads[0].aAndWidth.y) + 0.5), MAX_ROAD_SEGMENTS - 1u);
  for (var ri: u32 = 1u; ri <= hdrInter; ri = ri + 1u) {
    let seg = settlement.roads[ri];
    let a = seg.aAndWidth.xyz;
    let b = seg.bAndType.xyz;
    let clr = seg.aAndWidth.w * 1.15 + padRad;
    if (length(shrubDir - (a + b) * 0.5) > length(b - a) * 0.5 + clr) { continue; }
    if (distToRoadSegment(shrubDir, a, b) < clr) { return true; }
  }
  for (var ci: u32 = 0u; ci < cityCount; ci = ci + 1u) {
    let cp = settlement.cities[ci];
    let rOff = cityRoadOffset(cp);
    let rCnt = cityRoadCount(cp);
    if (rCnt > 0u && length(shrubDir - cp.dirAndCore.xyz) < cp.radiiAndMeta.x * 1.45) {
      let rEnd = min(rOff + rCnt, hdrTotal + 1u);
      for (var lri: u32 = rOff; lri < rEnd; lri = lri + 1u) {
        let seg = settlement.roads[lri];
        let a = seg.aAndWidth.xyz;
        let b = seg.bAndType.xyz;
        let clr = seg.aAndWidth.w * 1.15 + padRad;
        if (length(shrubDir - (a + b) * 0.5) > length(b - a) * 0.5 + clr) { continue; }
        if (distToRoadSegment(shrubDir, a, b) < clr) { return true; }
      }
    }
  }
  let ad = u.anchorDir.xyz;
  let absA = abs(ad);
  let camE0 = ringMeta[0].originCellSkirt.x;
  let camN0 = ringMeta[0].originCellSkirt.y;
  let p0 = splitPlanetCell(u.anchorCell.xyz, u.anchorFrac.xyz, camE0 * u.east.xyz + camN0 * u.north.xyz, 0u);
  let pS = splitPlanetCell(u.anchorCell.xyz, u.anchorFrac.xyz, posE * u.east.xyz + posN * u.north.xyz, 0u);
  var bA0: i32 = 0; var bB0: i32 = 0; var bAS: i32 = 0; var bBS: i32 = 0;
  if (absA.y >= absA.x && absA.y >= absA.z) {
    bA0 = cityFloorDivI32(p0.cell.x, 20); bB0 = cityFloorDivI32(p0.cell.z, 20);
    bAS = cityFloorDivI32(pS.cell.x, 20); bBS = cityFloorDivI32(pS.cell.z, 20);
  } else if (absA.x >= absA.z) {
    bA0 = cityFloorDivI32(p0.cell.y, 20); bB0 = cityFloorDivI32(p0.cell.z, 20);
    bAS = cityFloorDivI32(pS.cell.y, 20); bBS = cityFloorDivI32(pS.cell.z, 20);
  } else {
    bA0 = cityFloorDivI32(p0.cell.x, 20); bB0 = cityFloorDivI32(p0.cell.y, 20);
    bAS = cityFloorDivI32(pS.cell.x, 20); bBS = cityFloorDivI32(pS.cell.y, 20);
  }
  let gX = (bAS - bA0) + 80;
  let gY = (bBS - bB0) + 80;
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

@compute @workgroup_size(8, 8, 1)
fn cs_place_shrubs(@builtin(global_invocation_id) gid: vec3<u32>) {
  let propDensS = clamp(u.anchorFrac.w, 0.0, 2.0);
  if (gid.x >= 160u || gid.y >= 160u || propDensS <= 0.001) {
    return;
  }

  let hasBio = u.flags.x > 0.5 && u.flags.z < 0.5 && u.flags.w < 0.5;
  if (!hasBio) {
    return;
  }

  // Camera-centered planet-anchored dominant-axis global i32 4 m lattice (2^2)
  let CELL_M: f32 = 4.0;
  let ad = u.anchorDir.xyz;
  let absA = abs(ad);
  let camE0 = ringMeta[0].originCellSkirt.x;
  let camN0 = ringMeta[0].originCellSkirt.y;
  let camAnchorDelta = camE0 * u.east.xyz + camN0 * u.north.xyz;
  let c2 = splitPlanetCell(u.anchorCell.xyz, u.anchorFrac.xyz, camAnchorDelta, 2u);

  let relA = i32(gid.x) - 80;
  let relB = i32(gid.y) - 80;

  var cellA0: i32 = 0;
  var cellB0: i32 = 0;
  var fracA0: f32 = 0.0;
  var fracB0: f32 = 0.0;
  var faceId: i32 = 0;
  if (absA.y >= absA.x && absA.y >= absA.z) {
    cellA0 = c2.cell.x; cellB0 = c2.cell.z;
    fracA0 = c2.frac.x; fracB0 = c2.frac.z;
    faceId = select(0, 1, ad.y < 0.0);
  } else if (absA.x >= absA.z) {
    cellA0 = c2.cell.y; cellB0 = c2.cell.z;
    fracA0 = c2.frac.y; fracB0 = c2.frac.z;
    faceId = select(2, 3, ad.x < 0.0);
  } else {
    cellA0 = c2.cell.x; cellB0 = c2.cell.y;
    fracA0 = c2.frac.x; fracB0 = c2.frac.y;
    faceId = select(4, 5, ad.z < 0.0);
  }

  let ce = cellA0 + relA;
  let cn = cellB0 + relB;
  let seed = u.planet.planetSeed;

  let hJit = hash3vec(ce, cn, faceId, seed + 31271u);
  let offA = (f32(relA) + 0.08 + hJit.x * 0.84 - fracA0) * CELL_M;
  let offB = (f32(relB) + 0.08 + hJit.y * 0.84 - fracB0) * CELL_M;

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
  if (length(vec2<f32>(localOffE, localOffN)) > SHRUB_SCATTER_RADIUS_M) {
    return;
  }

  let posE = camE0 + localOffE;
  let posN = camN0 + localOffN;

  // O(1) lookup of finest nested clipmap ring containing (posE, posN)
  var foundRing: i32 = -1;
  var fuv = vec2<f32>(0.0);
  for (var L: u32 = 0u; L < 5u; L = L + 1u) {
    let rMeta = ringMeta[L];
    let cs = rMeta.originCellSkirt.z;
    let dx = posE - rMeta.originCellSkirt.x;
    let dz = posN - rMeta.originCellSkirt.y;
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
  let curDrop = (posE * posE + posN * posN) * (0.5 / max(u.anchorDir.w, 1000.0));
  let trueGroundM = heightM + curDrop;

  let hasOcean = u.flags.y > 0.5 && seaLevel > 0.001;
  let dryOk = !hasOcean || (trueGroundM > 0.45 && altNorm > 0.008);
  let coastW = select(1.0, smootherstep(0.008, 0.055, altNorm), hasOcean);
  let timberW = 1.0 - smootherstep(0.36, 0.72, altNorm);
  let moistW = smootherstep(0.11, 0.22, moist);
  let dTHeat = select(tempK - 273.15, tempK - freezingK, freezingK > 1.0);
  let heatW = 1.0 - smootherstep(52.0, 74.0, dTHeat);
  let snowBase = 1.0 - smootherstep(freezingK - 22.0, freezingK + 6.0, tempK);
  let alpineSnow = smootherstep(0.50, 0.90, altNorm) * (1.0 - smootherstep(freezingK - 6.0, freezingK + 18.0, tempK));
  let landSnowMask = select(0.0, clamp(snowBase * (0.42 + 0.68 * smootherstep(0.08, 0.55, moist)) + alpineSnow * 0.72, 0.0, 1.0), freezingK > 1.0);
  let snowW = select(1.0, 1.0 - smootherstep(0.32, 0.62, landSnowMask), freezingK > 1.0);
  let tempW = select(1.0, smootherstep(freezingK + 0.5, freezingK + 6.5, tempK), freezingK > 1.0) * heatW * snowW;
  let slopeW = 1.0 - smootherstep(0.28, 0.54, slope);
  let lavaW = (1.0 - smootherstep(0.04, 0.14, lf.x)) * (1.0 - smootherstep(0.35, 0.58, lf.y));
  let baseSuit = coastW * timberW * moistW * tempW * slopeW * lavaW;
  if (!dryOk || baseSuit <= 0.01) {
    return;
  }

  // Shrub suppression: Downtown 0%, Suburbs ~30-50%, Mine ~0-5%, Agri ~10-15%
  var suburbShrubThin: f32 = 1.0;
  let shrubCityCount = min(u32(max(0.0, u.colonyMeta.w) + 0.5), MAX_COLONY_CITIES);
  if (u.colonyMeta.x > 0.01) {
    let invRShrub = 1.0 / max(u.anchorDir.w, 1000.0);
    let shrubDir = normalize(u.anchorDir.xyz + (posE * u.east.xyz + posN * u.north.xyz) * invRShrub);
    let isIceShrub = freezingK > 1.0 && tempK <= freezingK + 8.0;
    if (shrubBlockedByRoadOrBuilding(posE, posN, shrubDir, shrubCityCount)) {
      return;
    }
    var inSuburbShrub = false;
    if (slope < 0.14) {
      for (var ci: u32 = 0u; ci < shrubCityCount; ci = ci + 1u) {
        let cp = settlement.cities[ci];
        let cDomed = (cityPointFlags(cp) & CITY_FLAG_DOMED) != 0u;
        if (isIceShrub && !cDomed) { continue; }
        let dOut = evalCityDistricts(shrubDir, cp);
        if (dOut.x > 0.20 || dOut.y > 0.25) {
          return;
        }
        let csmp = evalCityPoint(shrubDir, cp, ci, seed);
        if (csmp.y > 0.30) {
          return;
        }
        if (csmp.z > 0.16) {
          inSuburbShrub = true;
          suburbShrubThin = min(suburbShrubThin, mix(0.50, 0.30, csmp.z));
        }
      }
    }
    if (!inSuburbShrub && u.colonyColor.w < 0.5) {
      let mineSc = evalMineSuitability(shrubDir, altNorm, slope, u.colonyStyle.z, seed);
      if (mineSc > 0.34) {
        suburbShrubThin = min(suburbShrubThin, mix(1.0, 0.02, smoothstep(0.34, 0.58, mineSc)));
      }
      let agriIntS = max(0.0, u.tileRelCam.w);
      let solarIntS = max(0.0, -u.tileRelCam.w);
      if (!isIceShrub && slope < 0.14 && solarIntS > 0.01 && altNorm <= 0.48) {
        let solarSc = evalSolarSuitability(shrubDir, tempK, freezingK, moist, solarIntS, seed);
        if (solarSc > 0.34) {
          suburbShrubThin = min(suburbShrubThin, mix(1.0, 0.03, smoothstep(0.34, 0.58, solarSc)));
        }
      }
      if (!isIceShrub && slope < 0.14 && agriIntS > 0.01 && altNorm <= 0.48) {
        let agriSc = evalAgriSuitability(shrubDir, tempK, freezingK, moist, agriIntS, seed);
        if (agriSc > 0.34) {
          let vFreq = clamp(u.anchorDir.w / 260.0, 600.0, 4800.0);
          let vor = evalAgriVoronoi3D(shrubDir, vFreq, seed);
          let hedgerow = 1.0 - smoothstep(0.0, 0.11, vor.y);
          let agriW = smoothstep(0.34, 0.62, agriSc);
          suburbShrubThin = min(suburbShrubThin, mix(1.0, mix(0.04, 0.35, hedgerow), agriW));
        }
      }
    }
  }

  let clumpDelta = posE * u.east.xyz + posN * u.north.xyz;
  let clumpN = fbm3DPlanetCell(u.anchorCell.xyz, u.anchorFrac.xyz, clumpDelta, 7u, seed + 44917u, 3u);
  let clumpMask = smoothstep(0.22, 0.78, clumpN);

  let hKeep = hash3f(ce, cn, faceId, seed + 32009u);
  let hVar = hash3f(ce, cn, faceId + 7, seed + 33107u);
  let hTint = hash3f(ce, cn, faceId + 13, seed + 34219u);
  let dT = select(20.0, tempK - freezingK, freezingK > 1.0);

  var variantId: u32 = 1u;
  var density: f32 = 0.52;
  var heightBase: f32 = 1.45 + hJit.x * 1.65;
  var widthScale: f32 = 1.05 + hJit.y * 0.50;

  if (moist < 0.28 || dT < 2.0) {
    variantId = select(5u, 4u, hVar > 0.55);
    density = 0.34;
    heightBase = 0.95 + hJit.x * 1.15;
    widthScale = 1.12 + hJit.y * 0.45;
  } else if (dT < 13.5 && moist >= 0.36) {
    variantId = select(3u, 2u, hVar > 0.78);
    density = 0.46;
    heightBase = 1.05 + hJit.x * 1.25;
    widthScale = 1.25 + hJit.y * 0.52;
  } else if (dT >= 25.0 && moist >= 0.50) {
    // Tropical rainforest floor: dense ferns + broadleaf bushes + occasional flowering shrub
    if (hVar < 0.52) {
      variantId = 0u;
      heightBase = 1.15 + hJit.x * 1.45;
      widthScale = 1.22 + hJit.y * 0.55;
    } else if (hVar < 0.84) {
      variantId = 1u;
      heightBase = 1.85 + hJit.x * 2.15;
      widthScale = 1.15 + hJit.y * 0.45;
    } else {
      variantId = 2u;
      heightBase = 1.55 + hJit.x * 1.65;
      widthScale = 1.10 + hJit.y * 0.42;
    }
    density = 0.62;
  } else if (moist >= 0.46) {
    // Temperate forest floor: broadleaf bushes + flowering shrubs + ferns
    if (hVar < 0.48) {
      variantId = 1u;
      heightBase = 1.65 + hJit.x * 1.75;
    } else if (hVar < 0.78) {
      variantId = 2u;
      heightBase = 1.35 + hJit.x * 1.45;
    } else {
      variantId = 0u;
      heightBase = 1.05 + hJit.x * 1.15;
    }
    density = 0.52;
    widthScale = 1.14 + hJit.y * 0.48;
  } else {
    // Savanna / Grassland: tall grass clumps + scrub + occasional flowering bush
    if (hVar < 0.58) {
      variantId = 4u;
      heightBase = 1.05 + hJit.x * 1.25;
      widthScale = 1.10 + hJit.y * 0.40;
    } else if (hVar < 0.86) {
      variantId = 5u;
      heightBase = 1.25 + hJit.x * 1.20;
      widthScale = 1.18 + hJit.y * 0.42;
    } else {
      variantId = 2u;
      heightBase = 1.35 + hJit.x * 1.35;
      widthScale = 1.08 + hJit.y * 0.40;
    }
    density = 0.38;
  }

  let suit = baseSuit * mix(0.28, 1.35, clumpMask) * suburbShrubThin;
  if (hKeep > suit * density * propDensS) {
    return;
  }

  let gravScale = clamp(1.0 / pow(max(0.25, u.planet.gravity), 0.35), 0.65, 1.55);
  let shrubH = clamp(heightBase * gravScale, 0.75, 4.4);

  let slot = atomicAdd(&shrubIndirectArgs[variantId * 5u + 1u], 1u);
  if (slot >= SHRUB_MAX_PER_VAR) {
    return;
  }
  atomicAdd(&shrubIndirectArgs[(SHRUB_VARIANT_COUNT + variantId) * 5u + 1u], 1u);

  let sinkM = 0.16 + slope * shrubH * widthScale * 0.25;
  var inst: ShrubInstance;
  inst.posAndHeight = vec4<f32>(posE, heightM - sinkM, posN, shrubH);
  inst.scaleYawTintAlive = vec4<f32>(widthScale, hJit.z * 6.2831853, hTint, f32(variantId) + 1.0);
  shrubPlaceOut[variantId * SHRUB_MAX_PER_VAR + slot] = inst;
}

// ── Render Bindings ──────────────────────────────────────────────────────────
@group(0) @binding(1) var<storage, read> shrubInstances: array<ShrubInstance>;
@group(0) @binding(2) var leafAtlasTex: texture_2d<f32>;
@group(0) @binding(3) var leafAtlasSampler: sampler;

struct ShrubVSIn {
  @location(0) pos: vec3<f32>,
  @location(1) normal: vec3<f32>,
  @location(2) partAndAO: vec2<f32>,
  @location(3) uv: vec2<f32>,
};

struct ShrubVSOut {
  @builtin(position) pos: vec4<f32>,
  @location(0) relPos: vec3<f32>,
  @location(1) normalLocal: vec3<f32>,
  @location(2) partAO: vec2<f32>,
  @location(3) uv: vec2<f32>,
  @location(4) sMeta: vec4<f32>, // .x = tint, .y = variantId, .z = camDist, .w = localH
};

fn evalShrubVertex(in: ShrubVSIn, instanceIdx: u32, lodTier: u32) -> ShrubVSOut {
  let inst = shrubInstances[instanceIdx];
  var out: ShrubVSOut;
  let splatFloraActive = (u.anchorCell.w & 4096) != 0;
  if (inst.scaleYawTintAlive.w < 0.5 || splatFloraActive) {
    out.pos = vec4<f32>(2.0, 2.0, -1.0, 1.0);
    out.relPos = vec3<f32>(0.0);
    out.normalLocal = vec3<f32>(0.0, 1.0, 0.0);
    out.partAO = vec2<f32>(0.0);
    out.uv = vec2<f32>(0.0);
    out.sMeta = vec4<f32>(0.0);
    return out;
  }

  let variantF = max(0.0, inst.scaleYawTintAlive.w - 1.0);
  // Local render Z-axis is `-northM`
  let baseRel = vec3<f32>(inst.posAndHeight.x, inst.posAndHeight.y, -inst.posAndHeight.z) + u.tileRelCam.xyz;
  let camDist = length(baseRel);

  let lodScaleS = select(clamp(u.north.w, 0.35, 2.5), 1.0, u.north.w <= 0.001);
  let shrubLodCut = 75.0 * lodScaleS;
  let shrubMaxR = min(SHRUB_SCATTER_RADIUS_M, SHRUB_SCATTER_RADIUS_M * max(0.55, lodScaleS));
  let inBand =
    (lodTier == 0u && camDist < shrubLodCut) ||
    (lodTier == 1u && camDist >= shrubLodCut && camDist < shrubMaxR);
  if (!inBand) {
    out.pos = vec4<f32>(2.0, 2.0, -1.0, 1.0);
    out.relPos = baseRel;
    out.normalLocal = vec3<f32>(0.0, 1.0, 0.0);
    out.partAO = vec2<f32>(0.0);
    out.uv = vec2<f32>(0.0);
    out.sMeta = vec4<f32>(0.0, variantF, camDist, 0.0);
    return out;
  }

  var sHashU = ((bitcast<u32>(i32(floor(inst.posAndHeight.x))) * 73856093u) ^ (bitcast<u32>(i32(floor(inst.posAndHeight.z))) * 19349663u) ^ u.planet.planetSeed);
  sHashU = ((sHashU >> 16u) ^ sHashU) * 0x45d9f3bu; sHashU = ((sHashU >> 16u) ^ sHashU) * 0x45d9f3bu;
  let instSeed = f32(((sHashU >> 16u) ^ sHashU) & 0x00ffffffu) / 16777216.0;
  let dE = inst.posAndHeight.x - u.landLow.w; let dN = inst.posAndHeight.z - u.landHigh.w;
  let dScatter = length(vec2<f32>(dE, dN)); let rimAng = atan2(dN, dE);
  let rimWarp = 0.88 + 0.08 * sin(rimAng * 3.0 + 0.7) * cos(rimAng * 2.0 - 1.1) + 0.05 * sin(rimAng * 5.0 + 2.3);
  let effR = shrubMaxR * rimWarp;
  let dStart = effR * (0.38 + instSeed * 0.34); let dEnd = min(shrubMaxR, dStart + effR * 0.26);
  let fade = (1.0 - smoothstep(dStart, dEnd, dScatter)) * (1.0 - smoothstep(350.0 + instSeed * 200.0, 950.0 + instSeed * 250.0, max(0.0, u.cameraMeta.x)));
  if (fade <= 0.01) {
    out.pos = vec4<f32>(2.0, 2.0, -1.0, 1.0);
    out.relPos = baseRel;
    out.normalLocal = vec3<f32>(0.0, 1.0, 0.0);
    out.partAO = vec2<f32>(0.0);
    out.uv = vec2<f32>(0.0);
    out.sMeta = vec4<f32>(0.0, variantF, camDist, 0.0);
    return out;
  }

  let h = inst.posAndHeight.w * fade;
  let w = h * inst.scaleYawTintAlive.x;
  let yaw = inst.scaleYawTintAlive.y;
  let cy = cos(yaw);
  let sy = sin(yaw);

  var lp = vec3<f32>(in.pos.x * w, in.pos.y * h, in.pos.z * w);
  let swayAmp = clamp(u.cameraMeta.y, 0.0, 1.0) * 0.055 * in.partAndAO.x;
  let ph = inst.scaleYawTintAlive.z * 12.56637;
  let gust = sin(u.cameraMeta.w * 1.9 + ph) + 0.4 * cos(u.cameraMeta.w * 3.4 + ph * 1.3);
  lp.x = lp.x + gust * swayAmp * lp.y;
  lp.z = lp.z + cos(u.cameraMeta.w * 1.5 + ph * 0.9) * swayAmp * 0.4 * lp.y;

  let rotPos = vec3<f32>(lp.x * cy - lp.z * sy, lp.y, lp.x * sy + lp.z * cy);
  let rotN = normalize(vec3<f32>(in.normal.x * cy - in.normal.z * sy, in.normal.y, in.normal.x * sy + in.normal.z * cy));
  let relPos = baseRel + rotPos;

  out.pos = u.viewProj * vec4<f32>(relPos, 1.0);
  out.relPos = relPos;
  out.normalLocal = rotN;
  out.partAO = in.partAndAO;
  out.uv = in.uv;
  out.sMeta = vec4<f32>(inst.scaleYawTintAlive.z, variantF, camDist, in.pos.y);
  return out;
}

@vertex
fn vs_shrub_lod0(in: ShrubVSIn, @builtin(instance_index) instanceIdx: u32) -> ShrubVSOut {
  return evalShrubVertex(in, instanceIdx, 0u);
}

@vertex
fn vs_shrub_lod1(in: ShrubVSIn, @builtin(instance_index) instanceIdx: u32) -> ShrubVSOut {
  return evalShrubVertex(in, instanceIdx, 1u);
}

fn shadeShrub(in: ShrubVSOut, atlasSample: vec4<f32>) -> vec4<f32> {
  let tint = in.sMeta.x;
  let varId = u32(in.sMeta.y + 0.5);
  let camDist = in.sMeta.z;
  let localH = in.sMeta.w;
  let detailFade = 1.0 - smoothstep(18.0, 110.0, camDist);

  let L = normalize(u.sunDir.xyz);
  let N = normalize(in.normalLocal);
  let ndl = max(0.0, dot(N, L));
  let dayFactor = smoothstep(-0.14, 0.28, L.y);
  let sunVis = smoothstep(-0.06, 0.14, L.y);
  let atmo = clamp(u.cameraMeta.y, 0.0, 1.0);
  let skyAmbient = mix(vec3<f32>(0.026, 0.036, 0.058), mix(u.skyHorizon.rgb, u.atmo.rgb, 0.35), dayFactor * atmo);
  let starTint = mix(vec3<f32>(1.0), u.starColor.rgb, 0.32);

  var leafTint = u.flora.rgb;
  if (varId == 0u) {
    leafTint = u.flora.rgb * vec3<f32>(0.76, 1.24, 0.68);
  } else if (varId == 1u) {
    leafTint = u.flora.rgb * vec3<f32>(0.88, 1.12, 0.78);
  } else if (varId == 2u) {
    leafTint = u.flora.rgb * vec3<f32>(0.84, 1.06, 0.76);
  } else if (varId == 3u) {
    leafTint = u.flora.rgb * vec3<f32>(0.56, 0.80, 0.84);
  } else if (varId == 4u) {
    leafTint = mix(u.flora.rgb * vec3<f32>(1.08, 1.06, 0.62), u.landLow.rgb * vec3<f32>(1.04, 1.00, 0.56), 0.38);
  } else {
    leafTint = mix(u.flora.rgb * 0.76, vec3<f32>(0.56, 0.64, 0.52), 0.45);
  }

  let isLeaf = step(0.5, in.partAO.x);
  let rootAO = mix(0.45, 1.0, smoothstep(0.0, 0.28, localH));
  let barkCol = u.landLow.rgb * 0.42 * rootAO;

  let hueShift = mix(vec3<f32>(0.90, 1.06, 0.88), vec3<f32>(1.14, 0.96, 0.78), tint);
  let intraHue = mix(vec3<f32>(0.88, 1.04, 0.90), vec3<f32>(1.12, 1.06, 0.76), clamp((atlasSample.b - 0.12) * 1.45, 0.0, 1.0));
  var leafCol = leafTint * hueShift * mix(vec3<f32>(1.0), intraHue, detailFade * 0.85) * (0.64 + atlasSample.r * 0.66) * (0.86 + in.partAO.y * 0.28);
  leafCol = leafCol + vec3<f32>(atlasSample.g * 0.16 * detailFade) * leafTint;

  // Delicate blossom / berry highlights on Variant 2 where leaf atlas encoded `.b > 0.72`
  if (varId == 2u && atlasSample.b > 0.72) {
    let flowerPalette = mix(vec3<f32>(0.96, 0.68, 0.76), vec3<f32>(0.98, 0.88, 0.46), step(0.5, tint));
    leafCol = mix(leafCol, flowerPalette * (0.78 + 0.30 * atlasSample.r), smoothstep(0.72, 0.84, atlasSample.b));
  }

  let V = normalize(-in.relPos);
  let sss = pow(max(0.0, dot(V, -L)), 3.0) * isLeaf * (0.28 + 0.55 * atlasSample.g) * sunVis;
  let sssTint = leafTint * starTint * vec3<f32>(1.30, 1.42, 0.68) * sss * 0.55;

  let baseCol = mix(barkCol, leafCol, isLeaf) * in.partAO.y * rootAO;
  let wrap = max(0.0, (dot(N, L) + 0.44) / 1.44) * isLeaf * 0.44;
  let aurDir = u.auroraDir.xyz;
  let aurRimCol = mix(u.auroraLight.rgb, u.auroraLight.rgb * vec3<f32>(1.18, 0.88, 1.38), u.auroraDir.w);
  let aurTop = u.auroraLight.rgb * (0.30 + 0.70 * max(0.0, dot(N, aurDir)));
  let aurRim = aurRimCol * pow(1.0 - max(0.0, dot(N, V)), 3.0) * smoothstep(-0.12, 0.65, dot(N, aurDir)) * (0.26 * rootAO);
  var lit = baseCol * (skyAmbient * (0.38 + 0.30 * max(0.0, N.y)) + aurTop + starTint * (ndl * 1.15 + wrap) * sunVis) + sssTint + aurRim;
  lit = lit / (vec3<f32>(0.88) + lit * 0.32);

  let pressureBar = max(0.0, u.cameraMeta.z);
  let fogDensity = smoothstep(0.005, 0.12, pressureBar) * clamp(atmo * 0.92 + clamp(log2(1.0 + pressureBar) * 0.22, 0.0, 0.55), 0.0, 0.98);
  let expFogT = clamp((1.0 - exp(-camDist * (2.6 / max(u.extra.x, 1200.0)))) * fogDensity, 0.0, 0.96);
  let atmoFogColor = mix(vec3<f32>(0.02, 0.032, 0.064), u.skyHorizon.rgb, dayFactor) * (0.35 + 0.65 * dayFactor) + u.auroraLight.rgb * (0.14 * (1.0 - dayFactor));
  lit = mix(lit, atmoFogColor, expFogT);

  return vec4<f32>(lit, 1.0);
}

@fragment
fn fs_shrub_lod0(in: ShrubVSOut) -> @location(0) vec4<f32> {
  let atlasSample = textureSample(leafAtlasTex, leafAtlasSampler, in.uv);
  if (in.partAO.x > 0.5 && atlasSample.a < 0.44) {
    discard;
  }
  return shadeShrub(in, atlasSample);
}

@fragment
fn fs_shrub_lod1(in: ShrubVSOut) -> @location(0) vec4<f32> {
  let atlasSample = textureSample(leafAtlasTex, leafAtlasSampler, in.uv);
  if (in.partAO.x > 0.5 && atlasSample.a < 0.34) {
    discard;
  }
  return shadeShrub(in, atlasSample);
}
