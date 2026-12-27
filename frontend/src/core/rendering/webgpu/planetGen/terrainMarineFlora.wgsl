// Zook Astro — Stage 5 GPU-Driven Underwater Seaweed & Corals (WGSL)
//
// Concatenated after `samplePlanet.wgsl` and `planetCellNoise.wgsl`.
// Zero external textures — 100% procedural compute placement & shading:
//   - Only spawns on worlds with liquid oceans AND active biospheres
//     (`u.flags.x >= 0.5 && u.flags.y >= 0.5 && u.flags.z < 0.5 && u.flags.w < 0.5`).
//   - Planet-anchored 4 m lattice (160×160, radius 300 m) with reef/kelp-grove clumping.
//   - Photic shallow-shelf only: strictly excluded from abyssal deep (`depthM >= 160 m`)
//     and iceberg / freezing waters (`tempK <= freezingK + 12 K`).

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

struct MarineInstance {
  // .x = dxEastM, .y = heightM, .z = dzNorthM, .w = scaleM
  posAndScale: vec4<f32>,
  // .x = yawRad, .y = tintJitter [0..1], .z = bioGlow [0..1], .w = variantId+1
  yawTintBioVar: vec4<f32>,
};

struct SdfAccelRingMeta {
  originCell: vec4<f32>, // (snapEastM, snapNorthM, cellSizeM, halfSpanM)
  flags: vec4<u32>,      // (dirtyFlag, ringIndex, 0, 0)
};

const SDF_ACCEL_RING_COUNT: u32 = 11u;
const SDF_ACCEL_STRIDE: u32 = 65u;
const SDF_ACCEL_VERTS_PER_RING: u32 = 4225u;

const MARINE_VARIANT_COUNT: u32 = 6u;
const MARINE_MAX_PER_VAR: u32 = 3072u;
const MARINE_SCATTER_RADIUS_M: f32 = 300.0;

@group(0) @binding(0) var<uniform> u: TerrainUniforms;
@group(0) @binding(1) var<storage, read> sdfRingMeta: array<SdfAccelRingMeta>;
@group(0) @binding(2) var<storage, read> sdfAccelBounds: array<vec4<f32>>;
@group(0) @binding(3) var<storage, read> sdfAccelClimate: array<vec4<f32>>;
@group(0) @binding(4) var<storage, read_write> marinePlaceOut: array<MarineInstance>;
@group(0) @binding(5) var<storage, read_write> marineIndirectArgs: array<atomic<u32>>;
@group(0) @binding(6) var<storage, read> marineInstances: array<MarineInstance>;

struct MarineSdfSnap {
  valid: bool,
  surfAltM: f32,
  normal: vec3<f32>,
};

fn marineRadialAltToLocalY(altM: f32, dx: f32, dn: f32, R: f32) -> f32 {
  let rSafe = max(R, 1000.0);
  let rHorizSq = dx * dx + dn * dn;
  let rA = rSafe + altM;
  let radSq = max(1.0, rA * rA - rHorizSq);
  let denom = sqrt(radSq) + rSafe;
  return (altM * (2.0 * rSafe + altM) - rHorizSq) / max(denom, 1.0);
}

fn marineBuildSdfCtx() -> SdfPlanetCtx {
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

fn marineSnapToSdfSurface(
  posE: f32,
  posN: f32,
  baseHeightM: f32,
  baseSlope: f32,
  baseGradEN: vec2<f32>,
  elev: f32,
  tempK: f32,
  moist: f32,
  distFromCamM: f32,
  minNormalY: f32
) -> MarineSdfSnap {
  var out: MarineSdfSnap;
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

  let ctx = marineBuildSdfCtx();
  let R = ctx.R;
  var surfAlt = baseHeightM;
  var smp: SdfSampleOut;
  // Single-site looped vertical refinement (prevents FXC/Tint multi-copy AST blowup)
  for (var iter: u32 = 0u; iter < 4u; iter = iter + 1u) {
    let dy = marineRadialAltToLocalY(surfAlt, posE, posN, R);
    let off = u.east.xyz * posE + u.north.xyz * posN + u.anchorDir.xyz * dy;
    smp = evalTerrainSdf3D(off, surfAlt, baseHeightM, baseSlope, elev, tempK, moist, volW, 0.0, ctx);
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

  let dyF = marineRadialAltToLocalY(surfAlt, posE, posN, R);
  let offF = u.east.xyz * posE + u.north.xyz * posN + u.anchorDir.xyz * dyF;
  let sdfN = evalTerrainSdfNormal(
    offF, surfAlt, baseHeightM, baseSlope, baseGradEN, elev, tempK, moist, 0.30, volW, 0.0, ctx
  );
  if (sdfN.y < minNormalY) {
    return out;
  }

  out.valid = true;
  out.surfAltM = surfAlt;
  out.normal = sdfN;
  return out;
}

fn sampleMarineRing(eastM: f32, northM: f32, maxRing: u32) -> i32 {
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
fn cs_place_marine_flora(@builtin(global_invocation_id) gid: vec3<u32>) {
  let propDensM = clamp(u.anchorFrac.w, 0.0, 2.0);
  if (
    propDensM <= 0.001 ||
    gid.x >= 160u ||
    gid.y >= 160u ||
    u.flags.x < 0.5 ||
    u.flags.y < 0.5 ||
    u.flags.z >= 0.5 ||
    u.flags.w >= 0.5 ||
    u.planet.seaLevel <= 0.001
  ) {
    return;
  }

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

  let hJit = hash3vec(ce, cn, faceId, seed + 41117u);
  let hSel = hash3vec(ce, cn, faceId, seed + 42223u);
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
  if (distFromCamM > MARINE_SCATTER_RADIUS_M) {
    return;
  }

  let posE = camE0 + localOffE;
  let posN = camN0 + localOffN;
  let foundRing = sampleMarineRing(posE, posN, 5u);
  if (foundRing < 0) {
    return;
  }

  let rMeta = sdfRingMeta[u32(foundRing)];
  let cs = rMeta.originCell.z;
  let fuv = vec2<f32>((posE - rMeta.originCell.x) / cs + 32.0, (posN - rMeta.originCell.y) / cs + 32.0);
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

  let elev = clm.x;
  let tempK = clm.y;
  let moist = clm.z;
  let baseHeightM = bnd.z; // pure radial altitude
  let baseSlope = bnd.w;
  let baseGradEN = vec2<f32>(
    mix(b10.z - b00.z, b11.z - b01.z, fz) / max(cs, 0.5),
    mix(b01.z - b00.z, b11.z - b10.z, fx) / max(cs, 0.5)
  );
  let baseN = normalize(vec3<f32>(-baseGradEN.x, 1.0, baseGradEN.y));
  let trueGroundM = baseHeightM;

  // Strictly submerged beneath unfrozen, non-iceberg photic liquid ocean (<160 m), gentle/moderate seabed slope
  if (trueGroundM >= -1.2) {
    return;
  }
  var depthM = -trueGroundM;
  if (depthM >= 160.0) {
    return;
  }
  if (u.sunDir.w > 1.0 && tempK <= u.sunDir.w + 12.0) {
    return;
  }
  let dTMarine = select(tempK - 273.15, tempK - u.sunDir.w, u.sunDir.w > 1.0);
  if (dTMarine >= 85.0) {
    return;
  }
  if (baseN.y <= 0.45) {
    return;
  }

  // Planet-anchored reef grove & kelp bed clumping (~64 m + ~32 m)
  let lp = posE * u.east.xyz + posN * u.north.xyz;
  let clumpMacro = noise3DPlanetCell(splitPlanetCell(u.anchorCell.xyz, u.anchorFrac.xyz, lp, 6u), seed + 43103u);
  let clumpMid = noise3DPlanetCell(splitPlanetCell(u.anchorCell.xyz, u.anchorFrac.xyz, lp, 5u), seed + 43781u);
  let reefMask = clumpMacro * 0.65 + clumpMid * 0.35;

  let minMask: f32 = 0.42;
  if (reefMask < minMask) {
    return;
  }
  let photicW = 1.0 - smootherstep(110.0, 160.0, depthM);
  let iceFreeW = select(1.0, smootherstep(u.sunDir.w + 12.0, u.sunDir.w + 17.0, tempK), u.sunDir.w > 1.0);
  let heatMarineW = 1.0 - smootherstep(58.0, 85.0, dTMarine);
  let spawnProb = 0.58 * smoothstep(minMask, minMask + 0.25, reefMask) * heatMarineW * photicW * iceFreeW * propDensM;
  if (hJit.z > spawnProb) {
    return;
  }

  // Query 3D SDF seabed surface: reject sea-cave mouths & underwater overhangs, snap Y cleanly
  let snap = marineSnapToSdfSurface(
    posE, posN, baseHeightM, baseSlope, baseGradEN, elev, tempK, moist, distFromCamM, 0.50
  );
  if (!snap.valid || snap.surfAltM >= -1.2 || -snap.surfAltM >= 160.0) {
    return;
  }
  depthM = -snap.surfAltM;
  let localY = marineRadialAltToLocalY(snap.surfAltM, posE, posN, max(u.anchorDir.w, 1000.0));

  // Species selection: kelp forests in cool/temperate shallows; rich coral reefs in warm shallows
  let kelpBias = smoothstep(320.0, 270.0, tempK) * 0.25;
  let vRoll = hSel.x;
  var variant: u32 = 0u;
  if (vRoll < 0.20 + kelpBias * 0.5) {
    variant = 0u; // Giant kelp
  } else if (vRoll < 0.42 + kelpBias * 0.6) {
    variant = 1u; // Seagrass / ribbon seaweed
  } else if (vRoll < 0.58) {
    variant = 2u; // Staghorn coral
  } else if (vRoll < 0.72) {
    variant = 3u; // Brain / boulder coral
  } else if (vRoll < 0.86) {
    variant = 4u; // Table / plate coral
  } else {
    variant = 5u; // Tube / sea-fan coral
  }

  var scaleM: f32 = 3.0;
  if (variant == 0u) {
    scaleM = min(depthM * 0.72, mix(4.5, 14.0, hSel.y));
  } else if (variant == 1u) {
    scaleM = min(depthM * 0.62, mix(1.6, 4.2, hSel.y));
  } else if (variant == 2u) {
    scaleM = mix(1.5, 4.2, hSel.y);
  } else if (variant == 3u) {
    scaleM = mix(1.6, 4.8, hSel.y);
  } else if (variant == 4u) {
    scaleM = mix(2.0, 5.5, hSel.y);
  } else {
    scaleM = mix(1.6, 4.6, hSel.y);
  }
  if (scaleM < 0.8) {
    return;
  }

  let bioGlow = mix(0.08, 0.22, hSel.z);

  let outIdx = atomicAdd(&marineIndirectArgs[variant * 5u + 1u], 1u);
  if (outIdx >= MARINE_MAX_PER_VAR) {
    return;
  }
  atomicAdd(&marineIndirectArgs[(MARINE_VARIANT_COUNT + variant) * 5u + 1u], 1u);

  var inst: MarineInstance;
  inst.posAndScale = vec4<f32>(posE, localY, posN, scaleM);
  inst.yawTintBioVar = vec4<f32>(hJit.x * 6.2831853, hSel.z, bioGlow, f32(variant) + 1.0);
  marinePlaceOut[variant * MARINE_MAX_PER_VAR + outIdx] = inst;
}

struct MarineVSIn {
  @location(0) pos: vec3<f32>,
  @location(1) normal: vec3<f32>,
  @location(2) uv: vec2<f32>,
};

struct MarineVSOut {
  @builtin(position) pos: vec4<f32>,
  @location(0) worldPos: vec3<f32>,
  @location(1) normal: vec3<f32>,
  @location(2) uv: vec2<f32>,
  @location(3) tint: f32,
  @location(4) bioGlow: f32,
  @location(5) depthM: f32,
};

fn evalMarineVS(in: MarineVSIn, iid: u32, isLod1: bool) -> MarineVSOut {
  let inst = marineInstances[iid];
  var out: MarineVSOut;
  if (inst.yawTintBioVar.w < 0.5) {
    out.pos = vec4<f32>(2.0, 2.0, -1.0, 1.0);
    return out;
  }

  let p = inst.posAndScale.xyz;
  let baseRel = vec3<f32>(p.x, p.y, -p.z) + u.tileRelCam.xyz;
  let camDist = length(baseRel);
  let lodScaleM = select(clamp(u.north.w, 0.35, 2.5), 1.0, u.north.w <= 0.001);
  let marineLodCut = 95.0 * lodScaleM;
  if ((!isLod1 && camDist >= marineLodCut) || (isLod1 && camDist < marineLodCut)) {
    out.pos = vec4<f32>(2.0, 2.0, -1.0, 1.0);
    return out;
  }
  let marineMaxR = min(MARINE_SCATTER_RADIUS_M, MARINE_SCATTER_RADIUS_M * max(0.55, lodScaleM));
  let distFade = 1.0 - smoothstep(marineMaxR * 0.80, marineMaxR, length(baseRel.xz));
  if (distFade <= 0.005) {
    out.pos = vec4<f32>(2.0, 2.0, -1.0, 1.0);
    return out;
  }

  let sc = inst.posAndScale.w * distFade;
  let yaw = inst.yawTintBioVar.x;
  let tint = inst.yawTintBioVar.y;
  let bioGlow = inst.yawTintBioVar.z;
  let variantId = u32(max(0.0, inst.yawTintBioVar.w - 0.5));

  let cy = cos(yaw);
  let sy = sin(yaw);
  let lx = in.pos.x * cy - in.pos.z * sy;
  let lz = in.pos.x * sy + in.pos.z * cy;
  let nx = in.normal.x * cy - in.normal.z * sy;
  let nz = in.normal.x * sy + in.normal.z * cy;

  // Fluid ocean-current sway for seaweed (full) and subtle tip flutter for tube/sea-fan corals
  let t = u.cameraMeta.w;
  let isSeaweed = in.uv.x < 0.5;
  var swayAmp: f32 = 0.0;
  if (isSeaweed) {
    swayAmp = 0.14 * sc * in.uv.y * in.uv.y;
  } else if (variantId == 5u) {
    swayAmp = 0.032 * sc * in.uv.y * in.uv.y;
  }
  let lodScale = select(1.0, 0.72, isLod1);
  let swayX = sin(t * 1.15 + yaw * 2.3 + p.x * 0.09 + in.pos.y * 2.4) * swayAmp * lodScale;
  let swayZ = cos(t * 0.92 + yaw * 1.7 + p.z * 0.09 + in.pos.y * 1.9) * swayAmp * 0.75 * lodScale;

  let curDrop = (p.x * p.x + p.z * p.z) * (0.5 / max(u.anchorDir.w, 1000.0));
  let relPos = baseRel + vec3<f32>(
    lx * sc + swayX,
    -0.10 * sc + in.pos.y * sc,
    lz * sc + swayZ
  );
  let worldAnchor = vec3<f32>(p.x + lx * sc + swayX, p.y - 0.10 * sc + in.pos.y * sc, p.z + lz * sc + swayZ);

  out.pos = u.viewProj * vec4<f32>(relPos, 1.0);
  out.worldPos = relPos - u.tileRelCam.xyz;
  out.normal = normalize(vec3<f32>(nx, in.normal.y, nz));
  out.uv = in.uv;
  out.tint = tint;
  out.bioGlow = bioGlow;
  out.depthM = max(0.0, -(worldAnchor.y + curDrop));
  return out;
}

@vertex
fn vs_marine_lod0(in: MarineVSIn, @builtin(instance_index) iid: u32) -> MarineVSOut {
  return evalMarineVS(in, iid, false);
}

@vertex
fn vs_marine_lod1(in: MarineVSIn, @builtin(instance_index) iid: u32) -> MarineVSOut {
  return evalMarineVS(in, iid, true);
}

@fragment
fn fs_marine(in: MarineVSOut, @builtin(front_facing) isFront: bool) -> @location(0) vec4<f32> {
  let relPos = in.worldPos + u.tileRelCam.xyz;
  let camDist = length(relPos);
  let V = normalize(-relPos);
  let L = normalize(u.sunDir.xyz);
  let N = select(-normalize(in.normal), normalize(in.normal), isFront);

  let dayFactor = smoothstep(-0.14, 0.28, L.y);
  let starTint = mix(vec3<f32>(1.0), u.starColor.rgb, 0.30);
  let isSeaweed = in.uv.x < 0.5;
  let tipT = clamp(in.uv.y, 0.0, 1.0);

  var albedo: vec3<f32>;
  var sss: f32 = 0.0;
  if (isSeaweed) {
    // Seaweed inherits planet xenoflora pigment blended with translucent kelp/olive tips
    let baseKelp = mix(u.flora.rgb * 0.62, u.flora.rgb * vec3<f32>(0.92, 1.18, 0.68), in.tint * 0.65);
    let tipKelp = mix(baseKelp * 1.28, vec3<f32>(0.55, 0.72, 0.24), 0.28);
    albedo = mix(baseKelp * 0.78, tipKelp, smoothstep(0.18, 1.0, tipT));
    sss = pow(max(0.0, dot(V, -L)), 3.0) * 0.38 * exp(-in.depthM * 0.025) * dayFactor;
  } else {
    // Reef coral palette blending alien xenoflora hue with vibrant natural coral pigments
    var cHue: vec3<f32>;
    if (in.tint < 0.22) {
      cHue = vec3<f32>(0.92, 0.42, 0.30); // warm coral-orange
    } else if (in.tint < 0.44) {
      cHue = vec3<f32>(0.88, 0.34, 0.56); // rose-magenta
    } else if (in.tint < 0.66) {
      cHue = vec3<f32>(0.88, 0.68, 0.28); // golden-ochre
    } else if (in.tint < 0.84) {
      cHue = vec3<f32>(0.24, 0.76, 0.72); // reef-teal
    } else {
      cHue = vec3<f32>(0.64, 0.42, 0.86); // violet
    }
    var coralBase = mix(u.flora.rgb, cHue, 0.68);
    // Distance-faded porous polyp texture
    let polypFade = 1.0 - smoothstep(20.0, 140.0, camDist);
    if (polypFade > 0.02) {
      let pn = noise3DPlanetCell(splitPlanetCell(u.anchorCell.xyz, u.anchorFrac.xyz, in.worldPos, 0u), u.planet.planetSeed + 45503u);
      coralBase = coralBase * mix(1.0, 0.76 + pn * 0.44, polypFade);
    }
    let tipLift = mix(coralBase * 0.72, min(vec3<f32>(1.0), coralBase * 1.38 + vec3<f32>(0.10)), smoothstep(0.32, 1.0, tipT));
    albedo = tipLift;
  }

  // Depth-attenuated solar lighting with readable abyssal floor so deep ocean floors stay visible
  let lightAtten = max(0.18, exp(-in.depthM * 0.018));
  let ndl = max(0.0, dot(N, L)) * 0.75 + 0.25;
  let ambCol = mix(u.oceanDeep.rgb * 0.55, u.oceanShallow.rgb * 0.92, lightAtten) * (0.38 + 0.62 * dayFactor);
  var lit = albedo * (ambCol * 0.78 + starTint * ndl * lightAtten * (0.32 + 0.95 * dayFactor));
  lit = lit + albedo * sss * starTint;

  // Shallow animated water caustics (<90 m)
  if (in.depthM < 90.0) {
    let ct = u.cameraMeta.w * 0.65;
    let cw1 = noise3DPlanetCell(splitPlanetCell(u.anchorCell.xyz, u.anchorFrac.xyz, in.worldPos + vec3<f32>(ct * 2.2, 0.0, -ct * 1.7), 2u), u.planet.planetSeed + 18803u);
    let cw2 = noise3DPlanetCell(splitPlanetCell(u.anchorCell.xyz, u.anchorFrac.xyz, in.worldPos + vec3<f32>(-ct * 1.5, 0.0, ct * 2.1), 2u), u.planet.planetSeed + 19181u);
    let caustic = smoothstep(0.54, 0.84, cw1 * 0.55 + cw2 * 0.45) * (1.0 - smoothstep(10.0, 90.0, in.depthM)) * dayFactor * 0.42;
    lit = lit + mix(vec3<f32>(0.82, 1.0, 1.04), u.oceanShallow.rgb * 1.7, 0.35) * caustic;
  }

  // Subtle bioluminescent polyp/tip glow in deep dark ocean-world waters
  let glowMask = in.bioGlow * smoothstep(0.35, 1.0, tipT) * (1.0 - smoothstep(60.0, 260.0, camDist) * 0.45);
  let glowTint = select(
    mix(albedo * 1.4, vec3<f32>(0.32, 0.95, 0.92), 0.52),
    mix(u.flora.rgb * 1.4, vec3<f32>(0.28, 0.92, 0.72), 0.45),
    isSeaweed
  );
  lit = lit + glowTint * glowMask * 0.95;

  lit = lit / (vec3<f32>(0.88) + lit * 0.30);

  let isUnderwater = u.flags.y > 0.5 && u.planet.seaLevel > 0.001 && u.cameraMeta.x < 0.0;
  if (isUnderwater) {
    let subDepth = clamp(-u.cameraMeta.x / 180.0, 0.0, 1.0);
    let waterFogCol = mix(u.oceanShallow.rgb, u.oceanDeep.rgb, smoothstep(0.0, 0.72, subDepth)) * (0.20 + 0.80 * dayFactor);
    let uFogT = 1.0 - exp(-camDist * mix(0.0085, 0.018, subDepth));
    lit = mix(lit * max(0.24, mix(1.0, 0.36, subDepth)), waterFogCol, clamp(uFogT, 0.0, 0.96));
  } else {
    let absCol = mix(u.oceanShallow.rgb, u.oceanDeep.rgb, clamp(in.depthM / 45.0, 0.0, 1.0));
    lit = mix(lit, absCol, clamp(1.0 - exp(-in.depthM * 0.045), 0.0, 0.86));
    let atmo = clamp(u.cameraMeta.y, 0.0, 1.0);
    let pressureBar = max(0.0, u.cameraMeta.z);
    let fogDensity = smoothstep(0.005, 0.12, pressureBar) * clamp(atmo * 0.92 + clamp(log2(1.0 + pressureBar) * 0.22, 0.0, 0.55), 0.0, 0.98);
    let expFogT = clamp((1.0 - exp(-camDist * (2.6 / max(u.extra.x, 1200.0)))) * fogDensity, 0.0, 0.96);
    let atmoFogColor = mix(vec3<f32>(0.02, 0.032, 0.064), u.skyHorizon.rgb, dayFactor) * (0.35 + 0.65 * dayFactor);
    lit = mix(lit, atmoFogColor, expFogT);
  }

  return vec4<f32>(lit, 1.0);
}
