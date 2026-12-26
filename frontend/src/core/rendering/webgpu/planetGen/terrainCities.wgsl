// Zook Astro — Stage 5 GPU-Driven Procedural Colony Cities (WGSL)
//
// Concatenated after `samplePlanet.wgsl`, `planetCellNoise.wgsl`, and `terrainCityField.wgsl`.
// Zero external baked textures — 100% procedural compute placement & architectural shading:
//   - Planet-anchored 28 m snapped street-block lattice (`96×96` = `12×12` workgroups)
//   - Reserves clear avenues where `ce % 5 == 0 || cn % 5 == 0`
//   - Filters strictly to dry buildable land (`trueGroundM > 1.5`, `slope < 0.26`, non-lava)
//   - 8 procedural archetypes × 2 LODs (`LOD0` 0–280 m, `LOD1` 280–1280 m)
//   - Dual-increment indirect draw counters (zero CPU readbacks)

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
};

struct CityInstance {
  // .x = dxEastM, .y = heightM - sinkM, .z = dzNorthM, .w = bldgHeightM
  posAndHeight: vec4<f32>,
  // .x = footprintScaleM, .y = yawRad, .z = seedJitter [0..1], .w = variantId + 1 (0 = dead)
  scaleYawSeedVar: vec4<f32>,
};

struct ClipmapRingMeta {
  originCellSkirt: vec4<f32>,
  innerBounds: vec4<f32>,
  morphMeta: vec4<u32>,
  flags: vec4<u32>,
};

const CITY_VARIANT_COUNT: u32 = 8u;
const CITY_MAX_PER_VAR: u32 = 2048u;
const CITY_SCATTER_RADIUS_M: f32 = 1280.0;

@group(0) @binding(0) var<uniform> u: TerrainUniforms;
@group(0) @binding(1) var<storage, read> ringMeta: array<ClipmapRingMeta>;
@group(0) @binding(2) var<storage, read> bakedSamples: array<vec4<f32>>;
@group(0) @binding(3) var<storage, read> bakedLandforms: array<vec4<f32>>;
@group(0) @binding(4) var<storage, read> bakedNormals: array<vec4<f32>>;
@group(0) @binding(5) var<storage, read_write> cityPlaceOut: array<CityInstance>;
@group(0) @binding(6) var<storage, read_write> cityIndirectArgs: array<atomic<u32>>;
@group(0) @binding(7) var<storage, read> cityInstances: array<CityInstance>;
@group(0) @binding(8) var<storage, read> cityPoints: array<CityPoint>;

fn floorDivI32(a: i32, b: i32) -> i32 {
  let q = a / b;
  let r = a % b;
  return select(q, q - 1, (r != 0) && ((r < 0) != (b < 0)));
}

fn posModI32(a: i32, m: i32) -> i32 {
  return ((a % m) + m) % m;
}

@compute @workgroup_size(8, 8, 1)
fn cs_place_cities(@builtin(global_invocation_id) gid: vec3<u32>) {
  let cityCount = min(u32(max(0.0, u.colonyMeta.w) + 0.5), MAX_COLONY_CITIES);
  let floatingMode = u.colonyColor.w;
  if (
    gid.x >= 96u ||
    gid.y >= 96u ||
    cityCount == 0u ||
    u.colonyMeta.x <= 0.01 ||
    u.flags.z >= 0.5 ||
    (u.flags.w >= 0.5 && floatingMode < 1.5)
  ) {
    return;
  }

  // Planet-anchored 28 m street-block lattice centered around camera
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

  let blockA0 = floorDivI32(cellAInt, 28);
  let blockB0 = floorDivI32(cellBInt, 28);
  let fracA0 = (f32(posModI32(cellAInt, 28)) + rawA) / CELL_M;
  let fracB0 = (f32(posModI32(cellBInt, 28)) + rawB) / CELL_M;

  let relA = i32(gid.x) - 48;
  let relB = i32(gid.y) - 48;
  let ce = blockA0 + relA;
  let cn = blockB0 + relB;

  // Reserve clear navigable street avenues every 5th cell
  if (posModI32(ce, 5) == 0 || posModI32(cn, 5) == 0) {
    return;
  }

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

  // Evaluate discrete colony city sites with per-city floating/domed flags & district clearing
  let invR = 1.0 / max(u.anchorDir.w, 1000.0);
  let dir3D = normalize(ad + (u.east.xyz * posE + u.north.xyz * posN) * invR);
  let seed = u.planet.planetSeed;
  var cityDensity: f32 = 0.0;
  var hitFloatCity = false;
  var hitDomedCity = false;
  for (var ci: u32 = 0u; ci < cityCount; ci = ci + 1u) {
    let cp = cityPoints[ci];
    let cFlags = cityPointFlags(cp);
    let dOut = evalCityDistricts(dir3D, cp);
    if (dOut.y > 0.15 || dOut.z > 0.22) {
      return;
    }
    let csmp = evalCityPoint(dir3D, cp, ci, seed);
    let d = max(csmp.y, csmp.z * 0.65);
    if (d > cityDensity) {
      cityDensity = d;
      hitFloatCity = (cFlags & CITY_FLAG_FLOATING) != 0u;
      hitDomedCity = (cFlags & CITY_FLAG_DOMED) != 0u;
    }
  }
  if (cityDensity <= 0.16) {
    return;
  }

  // O(1) lookup of finest nested clipmap ring containing (posE, posN)
  var foundRing: i32 = -1;
  var fuv = vec2<f32>(0.0);
  for (var L: u32 = 0u; L < 7u; L = L + 1u) {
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

  let smp = mix(mix(bakedSamples[i00], bakedSamples[i10], fx), mix(bakedSamples[i01], bakedSamples[i11], fx), fz);
  let lf = mix(mix(bakedLandforms[i00], bakedLandforms[i10], fx), mix(bakedLandforms[i01], bakedLandforms[i11], fx), fz);
  let slope = mix(mix(bakedNormals[i00].w, bakedNormals[i10].w, fx), mix(bakedNormals[i01].w, bakedNormals[i11].w, fx), fz);

  let heightM = smp.w;
  let curDrop = (posE * posE + posN * posN) * (0.5 * invR);
  let trueGroundM = heightM + curDrop;
  let hasOcean = u.flags.y > 0.5 && u.planet.seaLevel > 0.001;
  let hasFreeze = step(1.0, u.sunDir.w) * (1.0 - u.flags.z);
  let altNorm = clamp((smp.x - u.planet.seaLevel) / max(0.01, 1.0 - u.planet.seaLevel), 0.0, 1.0);
  var baseY = heightM;
  var sinkM = slope * 12.0;

  if (floatingMode >= 1.5) {
    // Stratospheric aerostat cloud-city deck at +240 m
    baseY = 240.0 - curDrop;
    sinkM = 0.0;
  } else if (hitFloatCity) {
    // Floating pelagic ocean city on unfrozen liquid ocean ONLY (never on ice!)
    if (hasFreeze > 0.5 && smp.y <= u.sunDir.w + 8.0) {
      return;
    }
    baseY = 3.0 - curDrop;
    sinkM = 0.0;
  } else {
    // Strictly dry, strictly flat land (`slope < 0.14`), non-lava, non-ice unless domed
    if ((hasOcean && trueGroundM <= 1.5) || slope >= 0.14 || lf.x >= 0.08) {
      return;
    }
    if (!hitDomedCity && hasFreeze > 0.5 && (smp.y <= u.sunDir.w + 8.0 || (altNorm > 0.48 && smp.y <= u.sunDir.w + 18.0))) {
      return;
    }
  }

  let h = hash3vec(ce, cn, faceId, seed + 55103u);
  let hExtra = hash3f(ce, cn, faceId + 9, seed + 56207u);

  // Thin out outskirts organically for parks/plazas
  let keepProb = mix(0.45, 0.96, smoothstep(0.16, 0.72, cityDensity));
  if (hExtra > keepProb) {
    return;
  }

  let colonyType = u32(max(0.0, u.colonyMeta.y) + 0.5);
  let pressurized = u.colonyMeta.z > 0.5;
  var variantId: u32 = 2u;

  // Deterministic Spaceport pad placed near outer edge of major cores
  if (cityDensity > 0.30 && cityDensity < 0.56 && h.x < 0.06) {
    variantId = 7u;
  } else if (pressurized && h.x < 0.38) {
    variantId = 4u; // Pressurized Geodesic Bio-Dome
  } else if (colonyType == 2u) {
    // Industrial Hub
    if (h.x < 0.42) { variantId = 5u; }
    else if (cityDensity > 0.65 && h.x < 0.72) { variantId = 1u; }
    else if (h.x < 0.88) { variantId = 2u; }
    else { variantId = 3u; }
  } else if (colonyType == 5u) {
    // Research Station
    if (h.x < 0.44) { variantId = 6u; }
    else if (h.x < 0.72) { variantId = 4u; }
    else { variantId = 3u; }
  } else if (colonyType == 4u) {
    // Mining Outpost
    if (h.x < 0.40) { variantId = 5u; }
    else if (h.x < 0.70) { variantId = 4u; }
    else { variantId = 3u; }
  } else if (colonyType == 3u) {
    // Agri-World
    if (h.x < 0.46) { variantId = 4u; }
    else if (h.x < 0.78) { variantId = 3u; }
    else { variantId = 2u; }
  } else {
    // Capital (0) or Standard Colony (1)
    if (cityDensity > 0.72) {
      if (h.x < 0.38) { variantId = 0u; }      // Arcology Spire
      else if (h.x < 0.82) { variantId = 1u; } // Glass Skyscraper
      else { variantId = 2u; }
    } else if (cityDensity > 0.44) {
      if (h.x < 0.24) { variantId = 1u; }
      else if (h.x < 0.68) { variantId = 2u; }
      else if (h.x < 0.88) { variantId = 3u; }
      else { variantId = 4u; }
    } else {
      if (h.x < 0.48) { variantId = 3u; }
      else if (h.x < 0.78) { variantId = 2u; }
      else { variantId = 4u; }
    }
  }

  let footprintM = mix(20.0, 26.0, h.y);
  var bldgH: f32 = 24.0;
  let capMul = select(1.0, 1.38, colonyType == 0u);
  if (variantId == 0u) {
    bldgH = mix(105.0, 175.0, h.z) * capMul * mix(0.85, 1.15, cityDensity);
  } else if (variantId == 1u) {
    bldgH = mix(65.0, 130.0, h.z) * capMul * mix(0.75, 1.12, cityDensity);
  } else if (variantId == 2u) {
    bldgH = mix(24.0, 52.0, h.z) * mix(0.8, 1.2, cityDensity);
  } else if (variantId == 3u) {
    bldgH = mix(13.0, 26.0, h.z);
  } else if (variantId == 4u) {
    // Sleek spherical geodesic bio-dome matching footprint proportion (never stretched into eggs)
    bldgH = footprintM * mix(0.62, 0.88, h.z);
  } else if (variantId == 5u) {
    bldgH = mix(24.0, 48.0, h.z);
  } else if (variantId == 6u) {
    bldgH = mix(22.0, 44.0, h.z);
  } else {
    bldgH = mix(18.0, 30.0, h.z);
  }

  let slot = atomicAdd(&cityIndirectArgs[variantId * 5u + 1u], 1u);
  if (slot >= CITY_MAX_PER_VAR) {
    return;
  }
  atomicAdd(&cityIndirectArgs[(CITY_VARIANT_COUNT + variantId) * 5u + 1u], 1u);

  // Discrete 90-degree street-aligned yaw + slope-aware foundation sink (floating decks use flat sinkM = 0)
  let yaw = f32(u32(h.y * 4.0) & 3u) * 1.5707963;
  if (!hitFloatCity && floatingMode < 1.5) {
    sinkM = slope * footprintM * 0.45;
  }
  var inst: CityInstance;
  inst.posAndHeight = vec4<f32>(posE, baseY - sinkM, posN, bldgH);
  inst.scaleYawSeedVar = vec4<f32>(footprintM, yaw, h.z, f32(variantId) + 1.0);
  cityPlaceOut[variantId * CITY_MAX_PER_VAR + slot] = inst;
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

  let baseRel = vec3<f32>(inst.posAndHeight.x, inst.posAndHeight.y, -inst.posAndHeight.z) + u.tileRelCam.xyz;
  let camDist = length(baseRel);
  if ((!isLod1 && camDist >= 280.0) || (isLod1 && (camDist < 280.0 || camDist >= CITY_SCATTER_RADIUS_M))) {
    out.pos = vec4<f32>(2.0, 2.0, -1.0, 1.0);
    return out;
  }

  let distFade = 1.0 - smoothstep(1020.0, CITY_SCATTER_RADIUS_M, camDist);
  if (distFade <= 0.005) {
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

@vertex
fn vs_city_lod0(in: CityVSIn, @builtin(instance_index) iid: u32) -> CityVSOut {
  return evalCityVS(in, iid, false);
}

@vertex
fn vs_city_lod1(in: CityVSIn, @builtin(instance_index) iid: u32) -> CityVSOut {
  return evalCityVS(in, iid, true);
}

@fragment
fn fs_city(in: CityVSOut) -> @location(0) vec4<f32> {
  let matTag = in.uv.x;
  let seedJ = in.cMeta.x;
  let camDist = in.cMeta.z;
  let L = normalize(u.sunDir.xyz);
  let N = normalize(in.normalLocal);
  let V = normalize(-in.relPos);
  let H = normalize(L + V);

  let ndl = max(0.0, dot(N, L));
  let dayFactor = smoothstep(-0.16, 0.28, L.y);
  let nightFactor = 1.0 - smoothstep(-0.10, 0.22, L.y);
  let atmo = clamp(u.cameraMeta.y, 0.0, 1.0);
  let skyAmbient = mix(vec3<f32>(0.08, 0.09, 0.14), mix(u.skyHorizon.rgb, u.atmo.rgb, 0.42), dayFactor * max(0.25, atmo));
  let starTint = mix(vec3<f32>(1.0), u.starColor.rgb, 0.30);
  let cityAccent = u.colonyColor.rgb;
  let detailFade = 1.0 - smoothstep(140.0, 720.0, camDist);

  var albedo = vec3<f32>(0.52, 0.54, 0.57);
  var specPower: f32 = 16.0;
  var specGain: f32 = 0.08;
  var emissive = vec3<f32>(0.0);

  if (matTag < 0.12) {
    // Architectural concrete plinth with panel joints & strong ground-contact AO
    let px = fract((in.localPosM.x + in.localPosM.z) * 0.25);
    let py = fract(in.localPosM.y * 0.35);
    let seam = mix(1.0, select(0.84, 1.0, px > 0.04 && py > 0.05), detailFade);
    let baseAO = mix(0.55, 1.0, smoothstep(0.0, 0.22, in.uv.y));
    albedo = vec3<f32>(0.42, 0.44, 0.47) * mix(0.9, 1.08, seedJ) * seam * baseAO;
  } else if (matTag < 0.38) {
    // Curtain-wall facade with crisp floor-by-floor procedural window grid
    let floorIdx = floor(max(0.0, in.localPosM.y) / 3.8);
    let fy = fract(max(0.0, in.localPosM.y) / 3.8);
    let horiz = select(in.localPosM.x, in.localPosM.z, abs(N.x) > abs(N.z));
    let colIdx = floor((horiz + 100.0) / 2.8);
    let fx = fract((horiz + 100.0) / 2.8);
    let isWindow = (fx > 0.14 && fx < 0.86 && fy > 0.24 && fy < 0.86);
    let wallTint = mix(vec3<f32>(0.50, 0.53, 0.57), mix(vec3<f32>(0.68, 0.64, 0.58), cityAccent * 0.65, 0.22), seedJ * 0.65);

    if (isWindow && abs(N.y) < 0.55) {
      let winH = hash3f(i32(colIdx), i32(floorIdx), i32(seedJ * 997.0), u.planet.planetSeed + 61211u);
      let litChance = mix(0.10, 0.42, nightFactor);
      let isLit = winH < litChance;
      let glassRefl = mix(vec3<f32>(0.10, 0.16, 0.24), skyAmbient * 1.15, 0.68);
      albedo = mix(wallTint, glassRefl, mix(0.65, 1.0, detailFade));
      specPower = 64.0;
      specGain = 0.72;
      if (isLit) {
        let warmWin = mix(vec3<f32>(1.0, 0.82, 0.52), cityAccent, 0.28 + 0.28 * fract(winH * 17.3));
        emissive = warmWin * mix(0.14, 0.78, nightFactor) * (0.65 + 0.45 * detailFade) * (0.55 + 0.45 * fract(winH * 31.7));
      }
    } else {
      albedo = wallTint * mix(0.92, 1.04, clamp(in.uv.y, 0.0, 1.0));
      specGain = 0.12;
    }
  } else if (matTag < 0.62) {
    // Pressurized geodesic glass dome: hex/lat-lon strut ribs + warm interior bio-glow
    let latGrid = abs(fract(in.uv.y * 8.0) - 0.5);
    let ang = atan2(in.localPosM.z, in.localPosM.x);
    let lonGrid = abs(fract(ang * 2.228) - 0.5);
    let isStrut = min(latGrid, lonGrid) < 0.055;
    if (isStrut) {
      albedo = vec3<f32>(0.68, 0.72, 0.77);
      specPower = 48.0;
      specGain = 0.55;
    } else {
      let bioTint = select(vec3<f32>(0.24, 0.56, 0.42), vec3<f32>(0.32, 0.62, 0.78), seedJ > 0.55);
      albedo = mix(bioTint * 0.65, skyAmbient * 1.1, 0.48);
      specPower = 96.0;
      specGain = 0.85;
      emissive = mix(vec3<f32>(0.92, 0.82, 0.54), cityAccent, 0.22) * mix(0.08, 0.36, nightFactor);
    }
  } else if (matTag < 0.88) {
    // Brushed alloy / titanium industrial trim & roofs
    let stripe = step(0.82, fract(in.uv.y * 6.0));
    albedo = mix(vec3<f32>(0.48, 0.51, 0.55), vec3<f32>(0.62, 0.56, 0.36), stripe * 0.35 * detailFade);
    specPower = 40.0;
    specGain = 0.42;
  } else {
    // Emissive aviation / empire-tinted beacon lights
    let pulse = 0.55 + 0.45 * sin(u.cameraMeta.w * 3.2 + seedJ * 12.566);
    let beaconCol = mix(vec3<f32>(1.0, 0.28, 0.16), cityAccent, step(0.45, seedJ));
    albedo = beaconCol;
    emissive = beaconCol * (1.2 + 0.8 * pulse);
  }

  let spec = pow(max(0.0, dot(N, H)), specPower) * specGain * dayFactor;
  var lit = albedo * (skyAmbient * (0.34 + 0.26 * max(0.0, N.y)) + starTint * ndl * 1.18) + starTint * spec + emissive;
  lit = lit / (vec3<f32>(0.88) + lit * 0.32);

  // Local barometric aerial perspective fog matching `terrainPatch.wgsl`
  let pressureBar = max(0.0, u.cameraMeta.z);
  let fogDensity = smoothstep(0.005, 0.12, pressureBar) * clamp(atmo * 0.92 + clamp(log2(1.0 + pressureBar) * 0.22, 0.0, 0.55), 0.0, 0.98);
  let expFogT = clamp((1.0 - exp(-camDist * (2.6 / max(u.extra.x, 1200.0)))) * fogDensity, 0.0, 0.96);
  let atmoFogColor = mix(vec3<f32>(0.02, 0.032, 0.064), u.skyHorizon.rgb, dayFactor) * (0.35 + 0.65 * dayFactor);
  lit = mix(lit, atmoFogColor, expFogT);

  return vec4<f32>(lit, 1.0);
}
