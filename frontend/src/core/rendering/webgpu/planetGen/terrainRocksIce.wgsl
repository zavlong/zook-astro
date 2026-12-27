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
  sdfParams: vec4<f32>,
  camForwardMeta: vec4<f32>,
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
  // .x = dxEastM, .y = seaLevelLocalY, .z = dzNorthM, .w = bergHeightM
  posAndHeight: vec4<f32>,
  // .x = widthScale, .y = yawRad, .z = bobPhase, .w = variantId+1
  scaleYawPhaseVar: vec4<f32>,
};

struct SdfAccelRingMeta {
  originCell: vec4<f32>, // (snapEastM, snapNorthM, cellSizeM, halfSpanM)
  flags: vec4<u32>,      // (dirtyFlag, ringIndex, 0, 0)
};

const SDF_ACCEL_RING_COUNT: u32 = 11u;
const SDF_ACCEL_STRIDE: u32 = 65u;
const SDF_ACCEL_VERTS_PER_RING: u32 = 4225u;

const ROCK_VARIANT_COUNT: u32 = 4u;
const ROCK_MAX_PER_VAR: u32 = 4096u;
const ROCK_SCATTER_RADIUS_M: f32 = 312.0;

const ICE_VARIANT_COUNT: u32 = 2u;
const ICE_MAX_PER_VAR: u32 = 2048u;
const ICE_SCATTER_RADIUS_M: f32 = 2016.0;

@group(0) @binding(0) var<uniform> u: TerrainUniforms;
@group(0) @binding(1) var<storage, read> sdfRingMeta: array<SdfAccelRingMeta>;
@group(0) @binding(2) var<storage, read> sdfAccelBounds: array<vec4<f32>>;
@group(0) @binding(3) var<storage, read> sdfAccelClimate: array<vec4<f32>>;
@group(0) @binding(4) var<storage, read> sdfAccelLandform: array<vec4<f32>>;
@group(0) @binding(5) var<storage, read_write> rockPlaceOut: array<RockInstance>;
@group(0) @binding(6) var<storage, read_write> rockIndirectArgs: array<atomic<u32>>;
@group(0) @binding(7) var<storage, read_write> icePlaceOut: array<IcebergInstance>;
@group(0) @binding(8) var<storage, read_write> iceIndirectArgs: array<atomic<u32>>;
@group(0) @binding(9) var<storage, read> rockInstances: array<RockInstance>;
@group(0) @binding(10) var<storage, read> iceInstances: array<IcebergInstance>;
@group(0) @binding(11) var<storage, read> settlement: SettlementBuffer;
@group(0) @binding(12) var<storage, read> cityFootprintGrid: array<vec4<f32>>;

struct RockSdfSnap {
  valid: bool,
  surfAltM: f32,
  normal: vec3<f32>,
};

fn rockRadialAltToLocalY(altM: f32, dx: f32, dn: f32, R: f32) -> f32 {
  let rSafe = max(R, 1000.0);
  let rHorizSq = dx * dx + dn * dn;
  let rA = rSafe + altM;
  let radSq = max(1.0, rA * rA - rHorizSq);
  let denom = sqrt(radSq) + rSafe;
  return (altM * (2.0 * rSafe + altM) - rHorizSq) / max(denom, 1.0);
}

fn rockBuildSdfCtx() -> SdfPlanetCtx {
  var ctx: SdfPlanetCtx;
  ctx.planet = u.planet;
  ctx.anchorDir = u.anchorDir.xyz;
  ctx.R = max(u.anchorDir.w, 1000.0);
  ctx.east = u.east.xyz;
  ctx.north = u.north.xyz;
  ctx.anchorCell = u.anchorCell.xyz;
  ctx.anchorFrac = u.anchorFrac.xyz;
  ctx.freezingK = u.sunDir.w;
  ctx.hasLiquid = u.flags.y;
  ctx.isNoSurface = u.flags.w;
  ctx.pressureBar = u.cameraMeta.z;
  ctx.isMolten = u.flags.z;
  ctx.colonyIntensity = u.colonyMeta.x;
  ctx.cityCount = min(u32(max(0.0, u.colonyMeta.w) + 0.5), MAX_COLONY_CITIES);
  ctx.floatingMode = u.colonyColor.w;
  return ctx;
}

fn rockSnapToSdfSurface(
  posE: f32,
  posN: f32,
  baseHeightM: f32,
  baseSlope: f32,
  baseGradEN: vec2<f32>,
  elev: f32,
  tempK: f32,
  moist: f32,
  distFromCamM: f32,
  settlementClear: f32,
  minNormalY: f32
) -> RockSdfSnap {
  var out: RockSdfSnap;
  out.valid = false;
  out.surfAltM = baseHeightM;
  let baseN = normalize(vec3<f32>(-baseGradEN.x, 1.0, baseGradEN.y));
  out.normal = baseN;

  let volDistM = select(u.sdfParams.y, 1800.0, u.sdfParams.y < 10.0);
  let volW = 1.0 - smoothstep(volDistM * 0.65, volDistM, distFromCamM);
  if (volW <= 0.01) {
    out.valid = baseN.y >= minNormalY;
    return out;
  }

  let ctx = rockBuildSdfCtx();
  let R = ctx.R;
  var surfAlt = baseHeightM;
  var smp: SdfSampleOut;
  // Single-site looped vertical refinement (prevents FXC/Tint multi-copy AST blowup)
  for (var iter: u32 = 0u; iter < 4u; iter = iter + 1u) {
    let dy = rockRadialAltToLocalY(surfAlt, posE, posN, R);
    let off = u.east.xyz * posE + u.north.xyz * posN + u.anchorDir.xyz * dy;
    smp = evalTerrainSdf3D(off, surfAlt, baseHeightM, baseSlope, elev, tempK, moist, volW, settlementClear, ctx);
    if (smp.caveMask > 0.15 || smp.lavaTubeGlow > 0.15 || (iter == 0u && smp.dist > 2.5)) {
      return out;
    }
    if (iter < 3u) {
      if (abs(smp.dist) <= 0.08) {
        break;
      }
      surfAlt = surfAlt - clamp(smp.dist, -12.0, 12.0);
    }
  }
  if (abs(smp.dist) > 2.5 || abs(surfAlt - baseHeightM) > 18.0) {
    return out;
  }

  let dyF = rockRadialAltToLocalY(surfAlt, posE, posN, R);
  let offF = u.east.xyz * posE + u.north.xyz * posN + u.anchorDir.xyz * dyF;
  let sdfN = evalTerrainSdfNormal(
    offF, surfAlt, baseHeightM, baseSlope, baseGradEN, elev, tempK, moist, 0.30, volW, settlementClear, ctx
  );
  if (sdfN.y < minNormalY) {
    return out;
  }

  out.valid = true;
  out.surfAltM = surfAlt;
  out.normal = sdfN;
  return out;
}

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
  let camE0 = sdfRingMeta[0].originCell.x;
  let camN0 = sdfRingMeta[0].originCell.y;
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

fn sampleSdfRingAt(eastM: f32, northM: f32, maxRing: u32) -> i32 {
  let limit = min(maxRing, SDF_ACCEL_RING_COUNT - 1u);
  for (var L: u32 = 0u; L <= limit; L = L + 1u) {
    let rMeta = sdfRingMeta[L];
    let cs = rMeta.originCell.z;
    let half = max(0.0, rMeta.originCell.w - cs);
    if (abs(eastM - rMeta.originCell.x) <= half && abs(northM - rMeta.originCell.y) <= half) {
      return i32(L);
    }
  }
  return -1;
}

@compute @workgroup_size(8, 8, 1)
fn cs_place_rocks(@builtin(global_invocation_id) gid: vec3<u32>) {
  let propDensR = clamp(u.anchorFrac.w, 0.0, 2.0);
  if (gid.x >= 160u || gid.y >= 160u || u.flags.w >= 0.5 || propDensR <= 0.001) {
    return;
  }

  // Camera-centered planet-anchored 4 m lattice (shift = 2)
  let CELL_M: f32 = 4.0;
  let ad = u.anchorDir.xyz;
  let absA = abs(ad);
  let camE0 = sdfRingMeta[0].originCell.x;
  let camN0 = sdfRingMeta[0].originCell.y;
  let camDelta = camE0 * u.east.xyz + camN0 * u.north.xyz;
  let c2 = splitPlanetCell(u.anchorCell.xyz, u.anchorFrac.xyz, camDelta, 2u);

  let relA = i32(gid.x) - 80;
  let relB = i32(gid.y) - 80;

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
  let distFromCamM = length(vec2<f32>(localOffE, localOffN));
  if (distFromCamM > ROCK_SCATTER_RADIUS_M) {
    return;
  }

  let rockEastM = camE0 + localOffE;
  let rockNorthM = camN0 + localOffN;
  let foundRing = sampleSdfRingAt(rockEastM, rockNorthM, 5u);
  if (foundRing < 0) {
    return;
  }

  let rMeta = sdfRingMeta[u32(foundRing)];
  let cs = rMeta.originCell.z;
  let fuv = vec2<f32>((rockEastM - rMeta.originCell.x) / cs + 32.0, (rockNorthM - rMeta.originCell.y) / cs + 32.0);
  let ringBase = u32(foundRing) * SDF_ACCEL_VERTS_PER_RING;
  let ix0 = clamp(u32(floor(fuv.x)), 0u, 63u);
  let iz0 = clamp(u32(floor(fuv.y)), 0u, 63u);
  let fx = clamp(fract(fuv.x), 0.0, 1.0);
  let fz = clamp(fract(fuv.y), 0.0, 1.0);

  let i00 = ringBase + iz0 * SDF_ACCEL_STRIDE + ix0;
  let i10 = i00 + 1u;
  let i01 = i00 + SDF_ACCEL_STRIDE;
  let i11 = i01 + 1u;

  let b00 = sdfAccelBounds[i00];
  let b10 = sdfAccelBounds[i10];
  let b01 = sdfAccelBounds[i01];
  let b11 = sdfAccelBounds[i11];
  let bnd = mix(mix(b00, b10, fx), mix(b01, b11, fx), fz);
  let clm = mix(mix(sdfAccelClimate[i00], sdfAccelClimate[i10], fx), mix(sdfAccelClimate[i01], sdfAccelClimate[i11], fx), fz);
  let lf = mix(mix(sdfAccelLandform[i00], sdfAccelLandform[i10], fx), mix(sdfAccelLandform[i01], sdfAccelLandform[i11], fx), fz);

  let elev = clm.x;
  let tempK = clm.y;
  let moist = clm.z;
  let baseHeightM = bnd.z; // pure radial altitude
  let slope = bnd.w;
  let baseGradEN = vec2<f32>(
    mix(b10.z - b00.z, b11.z - b01.z, fz) / max(cs, 0.5),
    mix(b01.z - b00.z, b11.z - b10.z, fx) / max(cs, 0.5)
  );
  let seaLevel = u.planet.seaLevel;
  let freezingK = u.sunDir.w;
  let hasOcean = u.flags.y > 0.5 && seaLevel > 0.001;
  let trueGroundM = baseHeightM;

  if (hasOcean && trueGroundM < -0.25) {
    return;
  }

  // Suppress surface rocks in glacial ice sheets, snowpacks, and frozen sea-ice shelves
  let altNorm = clamp((elev - seaLevel) / max(0.01, 1.0 - seaLevel), 0.0, 1.0);
  if (freezingK > 1.0 && u.flags.z < 0.5) {
    if (hasOcean && elev <= seaLevel + 0.008 && tempK <= freezingK + 2.5) {
      return;
    }
    let snowBase = 1.0 - smootherstep(freezingK - 22.0, freezingK + 6.0, tempK);
    let alpineSnow = smootherstep(0.50, 0.90, altNorm) * (1.0 - smootherstep(freezingK - 6.0, freezingK + 18.0, tempK));
    let landSnowMask = clamp(snowBase * (0.42 + 0.68 * smootherstep(0.08, 0.55, moist)) + alpineSnow * 0.72, 0.0, 1.0);
    if (landSnowMask > 0.42 || tempK <= freezingK - 4.0) {
      return;
    }
  }

  // Always clear rocks on active roads (even on steeper road cuts), then apply city/rural masks
  var suburbRockThin: f32 = 1.0;
  var settlementClear: f32 = 0.0;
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
        settlementClear = max(settlementClear, evalCityClearanceForPoint(rockDir, cp, ci, seed));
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
  let airlessBoost = select(0.0, 0.14, u.cameraMeta.y < 0.08);
  // Biased toward steeper slopes, ridges (`lf.w`), crater rims (`max(0, lf.z)`), and scree
  let rockSuit = clamp(
    0.04 + smoothstep(0.06, 0.50, slope) * 0.28 + lf.w * 0.20 + max(0.0, lf.z) * 0.18 + airlessBoost,
    0.0,
    0.48
  ) * suburbRockThin * propDensR;
  if (hKeep > rockSuit) {
    return;
  }

  // Query 3D SDF surface: allow steep rocky slopes, reject overhangs/undersides (`normal.y < 0.28`) & cave mouths
  let snap = rockSnapToSdfSurface(
    rockEastM, rockNorthM, baseHeightM, slope, baseGradEN, elev, tempK, moist, distFromCamM, settlementClear, 0.28
  );
  if (!snap.valid || (hasOcean && snap.surfAltM < -0.25)) {
    return;
  }
  let localY = rockRadialAltToLocalY(snap.surfAltM, rockEastM, rockNorthM, max(u.anchorDir.w, 1000.0));

  let hSize = hash3f(ce, cn, faceId + 9, seed + 22741u);
  let hSink = hash3f(ce, cn, faceId + 15, seed + 22993u);
  let hVar = hash3f(ce, cn, faceId + 21, seed + 23173u);
  let hTilt = hash3f(ce, cn, faceId + 27, seed + 23311u);

  let variantId = min(3u, u32(hVar * 4.0));
  let radiusM = mix(0.35, 2.8, pow(hSize, 1.8));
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
  inst.posAndScale = vec4<f32>(rockEastM, localY - sinkM, rockNorthM, radiusM);
  inst.yawTintCapVar = vec4<f32>(hJit.z * 6.2831853, hash3f(ce, cn, faceId, seed + 23603u), capBiome, f32(variantId) + 1.0);
  inst.terrainNormalBlend = vec4<f32>(snap.normal, 0.35 + hTilt * 0.30);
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
  let camE0 = sdfRingMeta[0].originCell.x;
  let camN0 = sdfRingMeta[0].originCell.y;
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
  let foundRing = sampleSdfRingAt(bergEastM, bergNorthM, 7u);
  if (foundRing < 0) {
    return;
  }

  let rMeta = sdfRingMeta[u32(foundRing)];
  let cs = rMeta.originCell.z;
  let fuv = vec2<f32>((bergEastM - rMeta.originCell.x) / cs + 32.0, (bergNorthM - rMeta.originCell.y) / cs + 32.0);
  let ringBase = u32(foundRing) * SDF_ACCEL_VERTS_PER_RING;
  let ix0 = clamp(u32(floor(fuv.x)), 0u, 63u);
  let iz0 = clamp(u32(floor(fuv.y)), 0u, 63u);
  let fx = clamp(fract(fuv.x), 0.0, 1.0);
  let fz = clamp(fract(fuv.y), 0.0, 1.0);

  let i00 = ringBase + iz0 * SDF_ACCEL_STRIDE + ix0;
  let i10 = i00 + 1u;
  let i01 = i00 + SDF_ACCEL_STRIDE;
  let i11 = i01 + 1u;
  let bnd = mix(mix(sdfAccelBounds[i00], sdfAccelBounds[i10], fx), mix(sdfAccelBounds[i01], sdfAccelBounds[i11], fx), fz);
  let clm = mix(mix(sdfAccelClimate[i00], sdfAccelClimate[i10], fx), mix(sdfAccelClimate[i01], sdfAccelClimate[i11], fx), fz);

  let tempK = clm.y;
  let trueGroundM = bnd.z; // pure radial seabed altitude
  let maxRockAltM = bnd.y; // conservative SDF upper bound (clears sea stacks / arches)

  // Strictly over open ocean (`elevation < seaLevel`) and near/below freezing
  if (trueGroundM >= -2.0 || maxRockAltM >= -0.8 || tempK > freezingK + 12.0 || tempK < freezingK - 7.5) {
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
  let variantId = select(1u, 0u, hVar < 0.58);
  let bergScale = mix(0.50, 1.0, bergBand);
  let bergH = clamp((8.0 + hJit.x * 20.0) * bergScale, 6.0, 30.0);
  let bergW = select(1.15 + hJit.y * 0.85, 1.45 + hJit.y * 0.95, variantId == 0u);

  let slot = atomicAdd(&iceIndirectArgs[variantId * 5u + 1u], 1u);
  if (slot >= ICE_MAX_PER_VAR) {
    return;
  }
  atomicAdd(&iceIndirectArgs[(ICE_VARIANT_COUNT + variantId) * 5u + 1u], 1u);

  let seaLocalY = rockRadialAltToLocalY(0.0, bergEastM, bergNorthM, max(u.anchorDir.w, 1000.0));
  var inst: IcebergInstance;
  inst.posAndHeight = vec4<f32>(bergEastM, seaLocalY, bergNorthM, bergH);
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
  @location(5) instMeta: vec3<f32>, // .x = tint, .y = capBiome, .z = camDist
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
  let distFade = 1.0 - smoothstep(rockMaxR * 0.82, rockMaxR, length(baseRel.xz));
  if (distFade <= 0.005) {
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
  out.instMeta = vec3<f32>(inst.yawTintCapVar.y, inst.yawTintCapVar.z, camDist);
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
  let detailFade = 1.0 - smoothstep(20.0, 150.0, camDist);

  // Object-space 3D triplanar fBm & horizontal strata bands
  let w3 = pow(abs(in.objNormal), vec3<f32>(4.0));
  let triW = w3 / max(1e-4, w3.x + w3.y + w3.z);
  let pS = in.objPos * 3.8 + vec3<f32>(tint * 11.3, 0.0, tint * 5.7);
  let fXY = fbm3p(vec3<f32>(pS.xy, 0.5));
  let fYZ = fbm3p(vec3<f32>(pS.yz, 1.7));
  let fXZ = fbm3p(vec3<f32>(pS.xz, 3.1));
  let triFbm = fXY * triW.z + fYZ * triW.x + fXZ * triW.y;
  let strata = sin(in.objPos.y * 14.0 + triFbm * 4.5) * 0.5 + 0.5;

  var N = normalize(in.worldNormal);
  // 3D Voronoi micro-normal bump faded with distance
  if (detailFade > 0.01) {
    let vp = in.objPos * 5.6 + vec3<f32>(tint * 7.0);
    let e = 0.08;
    let vc = voronoi3p(vp);
    let gx = voronoi3p(vp + vec3<f32>(e, 0.0, 0.0)) - vc;
    let gy = voronoi3p(vp + vec3<f32>(0.0, e, 0.0)) - vc;
    let gz = voronoi3p(vp + vec3<f32>(0.0, 0.0, e)) - vc;
    N = normalize(N + vec3<f32>(gx, gy, gz) * (0.42 * detailFade));
  }

  let rockBase = mix(u.landHigh.rgb * 0.72, u.landLow.rgb * 0.68, strata * 0.55 + triFbm * 0.45);
  let rockVar = rockBase * (0.82 + tint * 0.34);

  // Upward-facing biome dust / snow / moss cap
  let capMask = smoothstep(0.55, 0.85, N.y) * (0.72 + 0.28 * triFbm);
  var capColor = mix(u.landHigh.rgb, u.landLow.rgb, 0.45);
  if (capBiome > 1.5) {
    capColor = mix(u.ice.rgb, vec3<f32>(0.96, 0.98, 1.0), 0.58);
  } else if (capBiome > 0.5) {
    capColor = mix(u.flora.rgb * 0.72, u.landLow.rgb * 0.68, 0.32);
  }
  let groundAO = mix(0.52, 1.0, smoothstep(0.0, 0.40, in.aux.x));
  let albedo = mix(rockVar, capColor, capMask) * in.aux.y * groundAO;

  let L = normalize(u.sunDir.xyz);
  let ndl = max(0.0, dot(N, L));
  let dayFactor = smoothstep(-0.14, 0.28, L.y);
  let atmo = clamp(u.cameraMeta.y, 0.0, 1.0);
  let skyAmbient = mix(vec3<f32>(0.08, 0.09, 0.13), mix(u.skyHorizon.rgb, u.atmo.rgb, 0.32), dayFactor * atmo);
  let starTint = mix(vec3<f32>(1.0), u.starColor.rgb, 0.30);

  var lit = albedo * (skyAmbient * (0.36 + 0.28 * max(0.0, N.y)) + starTint * ndl * 1.24);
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
    let atmoFogColor = mix(vec3<f32>(0.02, 0.032, 0.064), u.skyHorizon.rgb, dayFactor) * (0.35 + 0.65 * dayFactor);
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
  let distFade = 1.0 - smoothstep(iceMaxR * 0.82, iceMaxR, length(baseRel.xz));
  if (distFade <= 0.005) {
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
  var ln = normalize(in.normal);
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
  let detailFade = 1.0 - smoothstep(20.0, 150.0, camDist);

  var N = normalize(in.worldNormal);
  if (detailFade > 0.01) {
    let frac = fbm3p(in.objPos * vec3<f32>(4.2, 11.5, 4.2) + vec3<f32>(in.waterMeta.y));
    let fracX = fbm3p(in.objPos * vec3<f32>(4.2, 11.5, 4.2) + vec3<f32>(in.waterMeta.y + 0.08, 0.0, 0.0));
    N = normalize(N + vec3<f32>(fracX - frac, (frac - 0.5) * 0.4, 0.0) * (0.36 * detailFade));
  }

  let L = normalize(u.sunDir.xyz);
  let V = normalize(-in.relPos);
  let H = normalize(L + V);
  let ndl = max(0.0, dot(N, L));
  let dayFactor = smoothstep(-0.14, 0.28, L.y);
  let atmo = clamp(u.cameraMeta.y, 0.0, 1.0);
  let skyAmbient = mix(vec3<f32>(0.09, 0.11, 0.15), mix(u.skyHorizon.rgb, u.atmo.rgb, 0.36), dayFactor * atmo);
  let starTint = mix(vec3<f32>(1.0), u.starColor.rgb, 0.30);

  // Snow top vs glacial cyan-blue vertical faces
  let snowMask = clamp(smoothstep(0.55, 0.85, N.y) * 0.78 + in.aux.x * 0.52, 0.0, 1.0) * smoothstep(0.35, 2.1, waterH);
  let glacialBlue = mix(vec3<f32>(0.24, 0.62, 0.86), u.ice.rgb * vec3<f32>(0.76, 0.94, 1.12), 0.48);
  let snowTop = mix(u.ice.rgb, vec3<f32>(0.97, 0.99, 1.0), 0.68);
  var baseCol = mix(glacialBlue, snowTop, snowMask) * in.aux.y;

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

  let specPower = mix(34.0, 96.0, wetRim);
  let specGain = mix(0.36, 0.88, wetRim);
  let spec = pow(max(0.0, dot(N, H)), specPower) * specGain * dayFactor;
  let wrap = max(0.0, (dot(N, L) + 0.52) / 1.52);

  var lit = baseCol * (skyAmbient * (0.56 + 0.34 * max(0.0, N.y)) + starTint * (ndl * 0.92 + wrap * 0.40)) + sssGlow + starTint * spec;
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
    let atmoFogColor = mix(vec3<f32>(0.02, 0.032, 0.064), u.skyHorizon.rgb, dayFactor) * (0.35 + 0.65 * dayFactor);
    lit = mix(lit, atmoFogColor, expFogT);
  }

  return vec4<f32>(lit, 1.0);
}
