// Zook Astro — Stage 5 GPU-Driven 15-Archetype, 3-Tier Foliage LOD Trees (WGSL)
//
// Concatenated after `samplePlanet.wgsl` and `planetCellNoise.wgsl`.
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
  sdfParams: vec4<f32>,
  camForwardMeta: vec4<f32>,
};

struct TreeInstance {
  // .x = dxEastM, .y = heightM, .z = dzNorthM, .w = treeHeightM
  posAndHeight: vec4<f32>,
  // .x = widthScale, .y = yawRad, .z = tintJitter [0..1], .w = archId + 1 (0 = dead)
  scaleYawTintAlive: vec4<f32>,
};

struct SdfAccelRingMeta {
  originCell: vec4<f32>, // (snapEastM, snapNorthM, cellSizeM, halfSpanM)
  flags: vec4<u32>,      // (dirtyFlag, ringIndex, 0, 0)
};

const SDF_ACCEL_RING_COUNT: u32 = 11u;
const SDF_ACCEL_STRIDE: u32 = 65u;
const SDF_ACCEL_VERTS_PER_RING: u32 = 4225u;

const TREE_ARCHETYPE_COUNT: u32 = 15u;
const TREE_MAX_PER_ARCH: u32 = 8192u;
const TREE_SCATTER_RADIUS_M: f32 = 1510.0;

@group(0) @binding(0) var<uniform> u: TerrainUniforms;
@group(0) @binding(1) var<storage, read> sdfRingMeta: array<SdfAccelRingMeta>;
@group(0) @binding(2) var<storage, read> sdfAccelBounds: array<vec4<f32>>;
@group(0) @binding(3) var<storage, read> sdfAccelClimate: array<vec4<f32>>;
@group(0) @binding(4) var<storage, read> sdfAccelLandform: array<vec4<f32>>;
@group(0) @binding(5) var<storage, read_write> treePlaceOut: array<TreeInstance>;
@group(0) @binding(6) var<storage, read_write> treeIndirectArgs: array<atomic<u32>>;
@group(0) @binding(7) var<storage, read> settlement: SettlementBuffer;
@group(0) @binding(8) var<storage, read> cityFootprintGrid: array<vec4<f32>>;

struct TreeSdfSnap {
  valid: bool,
  surfAltM: f32,
  normal: vec3<f32>,
};

fn treeRadialAltToLocalY(altM: f32, dx: f32, dn: f32, R: f32) -> f32 {
  let rSafe = max(R, 1000.0);
  let rHorizSq = dx * dx + dn * dn;
  let rA = rSafe + altM;
  let radSq = max(1.0, rA * rA - rHorizSq);
  let denom = sqrt(radSq) + rSafe;
  return (altM * (2.0 * rSafe + altM) - rHorizSq) / max(denom, 1.0);
}

fn treeBuildSdfCtx() -> SdfPlanetCtx {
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

fn treeSnapToSdfSurface(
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
) -> TreeSdfSnap {
  var out: TreeSdfSnap;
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

  let ctx = treeBuildSdfCtx();
  let R = ctx.R;
  var surfAlt = baseHeightM;
  var smp: SdfSampleOut;
  // Single-site looped vertical refinement (prevents FXC/Tint multi-copy AST blowup)
  for (var iter: u32 = 0u; iter < 4u; iter = iter + 1u) {
    let dy = treeRadialAltToLocalY(surfAlt, posE, posN, R);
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

  let dyF = treeRadialAltToLocalY(surfAlt, posE, posN, R);
  let offF = u.east.xyz * posE + u.north.xyz * posN + u.anchorDir.xyz * dyF;
  let sdfN = evalTerrainSdfNormal(
    offF, surfAlt, baseHeightM, baseSlope, baseGradEN, elev, tempK, moist, 0.35, volW, settlementClear, ctx
  );
  if (sdfN.y < minNormalY) {
    return out;
  }

  out.valid = true;
  out.surfAltM = surfAlt;
  out.normal = sdfN;
  return out;
}

fn treeBlockedByRoadOrBuilding(treeEastM: f32, treeNorthM: f32, treeDir: vec3<f32>, cityCount: u32) -> bool {
  let invR = 1.0 / max(u.anchorDir.w, 1000.0);
  let padRad = 12.5 * invR;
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
  let camE0 = sdfRingMeta[0].originCell.x;
  let camN0 = sdfRingMeta[0].originCell.y;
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
  if (gid.x >= 192u || gid.y >= 192u) {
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

  // Camera-centered planet-anchored dominant-axis global i32 16 m lattice
  let CELL_M: f32 = 16.0;
  let ad = u.anchorDir.xyz;
  let absA = abs(ad);
  let camE0 = sdfRingMeta[0].originCell.x;
  let camN0 = sdfRingMeta[0].originCell.y;
  let camAnchorDelta = camE0 * u.east.xyz + camN0 * u.north.xyz;
  let c4 = splitPlanetCell(u.anchorCell.xyz, u.anchorFrac.xyz, camAnchorDelta, 4u);

  let relA = i32(gid.x) - 96;
  let relB = i32(gid.y) - 96;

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
  let distFromCamM = length(vec2<f32>(localOffE, localOffN));
  if (distFromCamM > TREE_SCATTER_RADIUS_M) {
    return;
  }

  let treeEastM = camE0 + localOffE;
  let treeNorthM = camN0 + localOffN;

  // O(1) lookup of finest nested SDF acceleration ring containing (treeEastM, treeNorthM)
  var foundRing: i32 = -1;
  var fuv = vec2<f32>(0.0);
  var ringCs: f32 = 4.0;
  for (var L: u32 = 0u; L < SDF_ACCEL_RING_COUNT; L = L + 1u) {
    let rMeta = sdfRingMeta[L];
    let cs = rMeta.originCell.z;
    let dx = treeEastM - rMeta.originCell.x;
    let dz = treeNorthM - rMeta.originCell.y;
    let half = max(0.0, rMeta.originCell.w - cs);
    if (abs(dx) <= half && abs(dz) <= half) {
      foundRing = i32(L);
      fuv = vec2<f32>(dx / cs + 32.0, dz / cs + 32.0);
      ringCs = cs;
      break;
    }
  }
  if (foundRing < 0) {
    return;
  }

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
  let clm = mix(
    mix(sdfAccelClimate[i00], sdfAccelClimate[i10], fx),
    mix(sdfAccelClimate[i01], sdfAccelClimate[i11], fx),
    fz
  );
  let lf = mix(
    mix(sdfAccelLandform[i00], sdfAccelLandform[i10], fx),
    mix(sdfAccelLandform[i01], sdfAccelLandform[i11], fx),
    fz
  );

  let elev = clm.x;
  let tempK = clm.y;
  let moist = clm.z;
  let baseHeightM = bnd.z; // pure radial altitude
  let slope = bnd.w;
  let baseGradEN = vec2<f32>(
    mix(b10.z - b00.z, b11.z - b01.z, fz) / max(ringCs, 0.5),
    mix(b01.z - b00.z, b11.z - b10.z, fx) / max(ringCs, 0.5)
  );
  let seaLevel = u.planet.seaLevel;
  let freezingK = u.sunDir.w;
  let altNorm = clamp((elev - seaLevel) / max(0.01, 1.0 - seaLevel), 0.0, 1.0);
  let trueGroundM = baseHeightM;

  let hasOcean = u.flags.y > 0.5 && seaLevel > 0.001;
  let dryOk = !hasOcean || (trueGroundM > 0.8 && altNorm > 0.012);
  let coastW = select(1.0, smootherstep(0.012, 0.075, altNorm), hasOcean);
  let timberW = 1.0 - smootherstep(0.32, 0.68, altNorm);
  let moistW = smootherstep(0.14, 0.24, moist);
  let dTHeat = select(tempK - 273.15, tempK - freezingK, freezingK > 1.0);
  let heatW = 1.0 - smootherstep(50.0, 72.0, dTHeat);
  let tempW = select(1.0, smootherstep(freezingK - 8.0, freezingK + 4.0, tempK), freezingK > 1.0) * heatW;
  let slopeW = 1.0 - smootherstep(0.20, 0.42, slope);
  let lavaFissureW = (1.0 - smootherstep(0.04, 0.14, lf.x)) * (1.0 - smootherstep(0.35, 0.58, lf.y));
  let baseSuit = coastW * timberW * moistW * tempW * slopeW * lavaFissureW;

  if (!dryOk || baseSuit <= 0.005) {
    return;
  }

  // Tree suppression: Downtown 0%, Suburbs ~30-50%, Mine ~0-5%, Agri ~10-15%
  var suburbTreeThin: f32 = 1.0;
  var settlementClear: f32 = 0.0;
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
        settlementClear = max(settlementClear, evalCityClearanceForPoint(treeDir, cp, ci, seed));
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

  // Query 3D SDF surface: reject cave mouths/overhangs and snap Y cleanly onto refined 3D surface
  let snap = treeSnapToSdfSurface(
    treeEastM, treeNorthM, baseHeightM, slope, baseGradEN, elev, tempK, moist, distFromCamM, settlementClear, 0.75
  );
  if (!snap.valid || (hasOcean && snap.surfAltM <= 0.8)) {
    return;
  }
  let localY = treeRadialAltToLocalY(snap.surfAltM, treeEastM, treeNorthM, max(u.anchorDir.w, 1000.0));
  let sdfSlope = sqrt(max(0.0, 1.0 - snap.normal.y * snap.normal.y)) / max(snap.normal.y, 0.1);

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
  let sinkM = 0.45 + max(slope, sdfSlope) * treeH * widthScale * 0.34;
  var inst: TreeInstance;
  inst.posAndHeight = vec4<f32>(treeEastM, localY - sinkM, treeNorthM, treeH);
  inst.scaleYawTintAlive = vec4<f32>(widthScale, hJit.z * 6.2831853, hash3f(ce, cn, faceId, seed + 13001u), f32(archId) + 1.0);
  treePlaceOut[archId * TREE_MAX_PER_ARCH + slot] = inst;
}

// ── Render Bindings ──────────────────────────────────────────────────────────
@group(0) @binding(1) var<storage, read> treeInstances: array<TreeInstance>;
@group(0) @binding(2) var leafAtlasTex: texture_2d<f32>;
@group(0) @binding(3) var leafAtlasSampler: sampler;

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
  if (inst.scaleYawTintAlive.w < 0.5) {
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
  // Camera-relative render offset computed on CPU in f64 (`u.tileRelCam.xyz`)
  let baseRel = vec3<f32>(inst.posAndHeight.x, inst.posAndHeight.y, -inst.posAndHeight.z) + u.tileRelCam.xyz;
  let camDist = length(baseRel);

  // 3-tier distance bands scaled by graphics lodDistanceScale (`u.north.w`)
  let lodScale = select(clamp(u.north.w, 0.35, 2.5), 1.0, u.north.w <= 0.001);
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

  // Smooth circular rim fade around expanded camera-centered scatter footprint
  let horizFromCam = length(baseRel.xz);
  let rimFade = 1.0 - smootherstep(1220.0, TREE_SCATTER_RADIUS_M, horizFromCam);
  let distFade = (1.0 - smoothstep(2400.0 * lodScale, 3600.0 * lodScale, camDist)) * rimFade;
  if (distFade <= 0.005) {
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
  if (lodTier <= 1u) {
    let shrubDamp = select(1.0, 0.28, biomeF > 3.5);
    let swayAmp = clamp(u.cameraMeta.y, 0.0, 1.0) * 0.042 * in.partAndAO.x * shrubDamp;
    let ph = inst.scaleYawTintAlive.z * 12.56637;
    let gust = sin(u.cameraMeta.w * 1.35 + ph) + 0.38 * cos(u.cameraMeta.w * 2.65 + ph * 1.7);
    lp.x = lp.x + gust * swayAmp * lp.y;
    lp.z = lp.z + cos(u.cameraMeta.w * 1.10 + ph * 0.8) * swayAmp * 0.45 * lp.y;
  }

  let rotPos = vec3<f32>(lp.x * cy - lp.z * sy, lp.y, lp.x * sy + lp.z * cy);
  let rotN = normalize(vec3<f32>(in.normal.x * cy - in.normal.z * sy, in.normal.y, in.normal.x * sy + in.normal.z * cy));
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

fn barkNoise(uv: vec2<f32>) -> f32 {
  let ang = uv.x * 6.2831853;
  let cx = cos(ang) * 4.5;
  let cz = sin(ang) * 4.5;
  let ridge = abs(sin(cx * 3.8 + sin(uv.y * 14.0 + cz * 1.7) * 0.65));
  let grain = sin(uv.y * 46.0 + cx * 7.2) * 0.5 + 0.5;
  return clamp(mix(ridge, grain, 0.28), 0.0, 1.0);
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
  let atmo = clamp(u.cameraMeta.y, 0.0, 1.0);
  let skyAmbient = mix(vec3<f32>(0.09, 0.10, 0.14), mix(u.skyHorizon.rgb, u.atmo.rgb, 0.35), dayFactor * atmo);
  let starTint = mix(vec3<f32>(1.0), u.starColor.rgb, 0.32);

  var barkScale: f32 = 0.44;
  var leafTint = u.flora.rgb;
  if (biome == 0u) {
    leafTint = u.flora.rgb * vec3<f32>(0.58, 0.78, 0.86);
    barkScale = 0.38;
  } else if (biome == 1u) {
    leafTint = u.flora.rgb * mix(vec3<f32>(0.94, 1.06, 0.84), vec3<f32>(1.16, 1.00, 0.68), tint * 0.45);
    barkScale = 0.46;
  } else if (biome == 2u) {
    leafTint = u.flora.rgb * vec3<f32>(0.72, 1.18, 0.74);
    barkScale = 0.34;
  } else if (biome == 3u) {
    leafTint = mix(u.flora.rgb * vec3<f32>(1.06, 1.02, 0.66), u.landLow.rgb * vec3<f32>(0.95, 1.02, 0.56), 0.28);
    barkScale = 0.52;
  } else {
    leafTint = mix(u.flora.rgb * 0.78, u.landLow.rgb * 0.96, 0.42);
    barkScale = 0.50;
  }

  let isLeaf = step(0.5, in.partAO.x);
  // Cylindrical bark noise + strong ground-contact AO at trunk base
  let bN = mix(0.72, barkNoise(in.uv), detailFade);
  let rootAO = mix(0.42, 1.0, smoothstep(0.0, 0.24, localH));
  let barkCol = u.landLow.rgb * barkScale * (0.72 + bN * 0.52) * rootAO;

  // Foliage hue variation (per-instance + intra-cluster `.b` shift) + atlas vein/depth shading
  let hueShift = mix(vec3<f32>(0.90, 1.05, 0.90), vec3<f32>(1.12, 0.97, 0.80), tint);
  let clusterShift = select(1.0, atlasSample.b, useAtlas);
  let intraHue = mix(vec3<f32>(0.88, 1.04, 0.90), vec3<f32>(1.14, 1.06, 0.78), clamp((clusterShift - 0.12) * 1.45, 0.0, 1.0));
  let atlasShade = select(1.0, mix(1.0, 0.66 + atlasSample.r * 0.64, detailFade), useAtlas);
  let veinLift = select(0.0, atlasSample.g * 0.18 * detailFade, useAtlas);
  let leafCol = leafTint * hueShift * mix(vec3<f32>(1.0), intraHue, detailFade * 0.85) * atlasShade * (0.86 + in.partAO.y * 0.28) + vec3<f32>(veinLift) * leafTint;

  // Warm backlit subsurface leaf translucency when looking toward the star through canopy cards
  let V = normalize(-in.relPos);
  let sss = pow(max(0.0, dot(V, -L)), 3.0) * isLeaf * (0.28 + 0.52 * select(0.4, atlasSample.g, useAtlas)) * dayFactor;
  let sssTint = leafTint * starTint * vec3<f32>(1.28, 1.38, 0.68) * sss * 0.52;

  let baseCol = mix(barkCol, leafCol, isLeaf) * in.partAO.y;
  let wrap = max(0.0, (dot(N, L) + 0.42) / 1.42) * isLeaf * 0.42;
  var lit = baseCol * (skyAmbient * (0.38 + 0.30 * max(0.0, N.y)) + starTint * (ndl * 1.16 + wrap)) + sssTint;
  lit = lit / (vec3<f32>(0.88) + lit * 0.32);

  let pressureBar = max(0.0, u.cameraMeta.z);
  let fogDensity = smoothstep(0.005, 0.12, pressureBar) * clamp(atmo * 0.92 + clamp(log2(1.0 + pressureBar) * 0.22, 0.0, 0.55), 0.0, 0.98);
  let expFogT = clamp((1.0 - exp(-camDist * (2.6 / max(u.extra.x, 1200.0)))) * fogDensity, 0.0, 0.96);
  let atmoFogColor = mix(vec3<f32>(0.02, 0.032, 0.064), u.skyHorizon.rgb, dayFactor) * (0.35 + 0.65 * dayFactor);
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
