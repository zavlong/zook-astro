// Zook Astro — Stage 5 GPU-Instanced Procedural Trees / Xenoflora (WGSL)
//
// Concatenated after `samplePlanet.wgsl` at compile time to reuse `hash3f`.
// Reuses the exact 400-byte `TerrainUniforms` (`terrainBuf`) for BOTH placement
// (`cs_place_trees`) and rendering (`vs_tree` / `fs_tree`) — zero extra uniform
// buffers, zero CPU placement loops, gravity-scaled morphology, star-adapted
// flora coloring, atmospheric wind sway, and smooth distance fade.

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
  anchorMetricMod: vec4<f32>,
};

struct TreeInstance {
  // .x = dxEastM, .y = heightM, .z = dzNorthM, .w = treeHeightM
  posAndHeight: vec4<f32>,
  // .x = widthScale, .y = yawRad, .z = tintJitter [0..1], .w = alive (0 or 1)
  scaleYawTintAlive: vec4<f32>,
};

@group(0) @binding(0) var<uniform> u: TerrainUniforms;
@group(0) @binding(1) var<storage, read> patchXZ: array<vec2<f32>>;
@group(0) @binding(2) var<storage, read> bakedSamples: array<vec4<f32>>;
@group(0) @binding(3) var<storage, read> bakedLandforms: array<vec4<f32>>;
@group(0) @binding(4) var<storage, read_write> treePlaceOut: array<TreeInstance>;
@group(0) @binding(5) var<storage, read_write> treeIndirectArgs: array<atomic<u32>>;

fn smootherstep(lo: f32, hi: f32, x: f32) -> f32 {
  let t = clamp((x - lo) / max(1e-5, hi - lo), 0.0, 1.0);
  return t * t * t * (t * (t * 6.0 - 15.0) + 10.0);
}

// Exact inverse of `createTerrainPatchMesh` elliptical disc-to-square + radial warp.
// Maps patch-local (dxEastM, dzNorthM) back into fractional grid indices (fx, fz).
fn metersToPatchGridUV(xzM: vec2<f32>, stride: u32) -> vec2<f32> {
  let maxIdx = f32(stride - 1u);
  let r = length(xzM);
  if (r <= 1e-3) {
    return vec2<f32>(maxIdx * 0.5, maxIdx * 0.5);
  }
  if (r >= 159990.0) {
    return vec2<f32>(-10.0, -10.0);
  }
  // Solve 640 * s + 159360 * s^3.2 = r for s in [0, 1] via 6 Newton steps (guarded against pow(0)).
  var s = clamp(pow(r / 160000.0, 1.0 / 3.2), 1e-4, 1.0);
  for (var i: i32 = 0; i < 6; i = i + 1) {
    let sp = max(s, 1e-4);
    let f = 640.0 * sp + 159360.0 * pow(sp, 3.2) - r;
    let df = 640.0 + 509952.0 * pow(sp, 2.2);
    s = clamp(sp - f / max(df, 1.0), 1e-4, 1.0);
  }
  let u = xzM.x * (s / r);
  let v = xzM.y * (s / r);
  // Closed-form Fong/Shirley inverse elliptical disc-to-square mapping
  let u2 = u * u;
  let v2 = v * v;
  let twoSq2 = 2.82842712;
  let termA = 2.0 + u2 - v2;
  let termB = 2.0 - u2 + v2;
  let tx = 0.5 * (sqrt(max(0.0, termA + u * twoSq2)) - sqrt(max(0.0, termA - u * twoSq2)));
  let tz = 0.5 * (sqrt(max(0.0, termB + v * twoSq2)) - sqrt(max(0.0, termB - v * twoSq2)));
  return (vec2<f32>(tx, tz) * 0.5 + vec2<f32>(0.5, 0.5)) * maxIdx;
}

@compute @workgroup_size(8, 8, 1)
fn cs_place_trees(@builtin(global_invocation_id) gid: vec3<u32>) {
  if (gid.x >= 128u || gid.y >= 128u) {
    return;
  }
  let instIdx = gid.y * 128u + gid.x;
  var inst: TreeInstance;
  inst.posAndHeight = vec4<f32>(0.0);
  inst.scaleYawTintAlive = vec4<f32>(0.0);

  let stride = max(4u, u32(u.extra.z + 0.5));
  let maxGrid = f32(stride - 2u);

  // World-locked 32 m x 32 m tree grid across 4,096 m x 4,096 m (128x128), wrapped at 65,536 m.
  // Uniform density everywhere — only per-tree polygon resolution changes with distance!
  let CELL_M: f32 = 32.0;
  let wE = u.extra.y;
  let wN = u.extra.w;
  let baseCellE = i32(floor(wE / CELL_M));
  let baseCellN = i32(floor(wN / CELL_M));
  let fracE = wE - f32(baseCellE) * CELL_M;
  let fracN = wN - f32(baseCellN) * CELL_M;

  let relE = i32(gid.x) - 64;
  let relN = i32(gid.y) - 64;
  let ce = (baseCellE + relE) & 2047;
  let cn = (baseCellN + relN) & 2047;
  let seed = u.planet.planetSeed;

  let hJit = hash3vec(ce, cn, 0, seed + 12497u);
  let treeEastM = (f32(relE) + 0.12 + hJit.x * 0.76) * CELL_M - fracE;
  let treeNorthM = (f32(relN) + 0.12 + hJit.y * 0.76) * CELL_M - fracN;

  // Circular horizon boundary (eliminates harsh square forest edge in Overview)
  if (length(vec2<f32>(treeEastM, treeNorthM)) > 2016.0) {
    treePlaceOut[instIdx] = inst;
    return;
  }

  let fuv = metersToPatchGridUV(vec2<f32>(treeEastM, treeNorthM), stride);
  if (fuv.x < 1.0 || fuv.x > maxGrid || fuv.y < 1.0 || fuv.y > maxGrid) {
    treePlaceOut[instIdx] = inst;
    return;
  }

  let ix0 = clamp(u32(floor(fuv.x)), 0u, stride - 2u);
  let iz0 = clamp(u32(floor(fuv.y)), 0u, stride - 2u);
  let fx = fract(fuv.x);
  let fz = fract(fuv.y);

  let i00 = iz0 * stride + ix0;
  let i10 = i00 + 1u;
  let i01 = i00 + stride;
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

  let elev = s4.x;
  let tempK = s4.y;
  let moist = s4.z;
  let heightM = s4.w;
  let seaLevel = u.planet.seaLevel;
  let freezingK = u.sunDir.w;
  let altNorm = clamp((elev - seaLevel) / max(0.01, 1.0 - seaLevel), 0.0, 1.0);
  let curDrop = (treeEastM * treeEastM + treeNorthM * treeNorthM) * (0.5 / max(u.anchorDir.w, 1000.0));
  let trueGroundM = heightM + curDrop;

  // Local slope from surrounding grid vertices
  let ixL = select(ix0 - 1u, 0u, ix0 == 0u);
  let ixR = min(ix0 + 1u, stride - 1u);
  let izD = select(iz0 - 1u, 0u, iz0 == 0u);
  let izU = min(iz0 + 1u, stride - 1u);
  let idxL = iz0 * stride + ixL;
  let idxR = iz0 * stride + ixR;
  let idxD = izD * stride + ix0;
  let idxU = izU * stride + ix0;
  let dxSpan = max(1.0, patchXZ[idxR].x - patchXZ[idxL].x);
  let dzSpan = max(1.0, patchXZ[idxU].y - patchXZ[idxD].y);
  let dhdx = (bakedSamples[idxR].w - bakedSamples[idxL].w) / dxSpan;
  let dhdz = (bakedSamples[idxU].w - bakedSamples[idxD].w) / dzSpan;
  let slope = clamp(1.0 - (1.0 / sqrt(1.0 + dhdx * dhdx + dhdz * dhdz)), 0.0, 1.0);

  // C²-smooth ecological placement suitability (strictly above liquid surface)
  let hasBio = u.flags.x > 0.5 && u.flags.z < 0.5 && u.flags.w < 0.5;
  let hasOcean = u.flags.y > 0.5 && seaLevel > 0.001;
  let hSpecA = hash3f(ce, cn, 1, seed + 12703u);
  let hSpecB = hash3f(ce, cn, 2, seed + 12829u);
  let hKeep = hash3f(ce, cn, 0, seed + 12007u);
  let yaw = hJit.z * 6.2831853;
  let tint = hash3f(ce, cn, 0, seed + 13001u);

  // Branch A: Polar ocean calving icebergs (5 = Tabular, 6 = Pinnacle Spire)
  // Spawns strictly in open frigid liquid water outside the +26 m ice-shelf cliff.
  if (hasOcean && freezingK > 1.0 && u.flags.z < 0.5 && u.flags.w < 0.5 && trueGroundM < -1.5) {
    let bergBand =
      smootherstep(freezingK - 4.5, freezingK - 2.2, tempK) *
      (1.0 - smootherstep(freezingK + 2.5, freezingK + 13.5, tempK));
    if (bergBand > 0.02 && hKeep <= bergBand * 0.085) {
      let bergSp = select(6u, 5u, hSpecA < 0.55);
      let bergScale = mix(0.45, 1.0, bergBand);
      let bergH = select(
        clamp((12.0 + hJit.x * 20.0) * bergScale, 6.0, 34.0),
        clamp((10.0 + hJit.x * 16.0) * bergScale, 5.0, 28.0),
        bergSp == 5u
      );
      let bergW = select(1.00 + hJit.y * 0.75, 1.55 + hJit.y * 1.15, bergSp == 5u);
      let curDropSea = (treeEastM * treeEastM + treeNorthM * treeNorthM) * (0.5 / max(u.anchorDir.w, 1000.0));
      let bSlot = atomicAdd(&treeIndirectArgs[bergSp * 5u + 1u], 1u);
      if (bSlot >= 16384u) {
        return;
      }
      atomicAdd(&treeIndirectArgs[(7u + bergSp) * 5u + 1u], 1u);
      inst.posAndHeight = vec4<f32>(treeEastM, -curDropSea, treeNorthM, bergH);
      inst.scaleYawTintAlive = vec4<f32>(bergW, yaw, tint, f32(bergSp) + 1.0);
      treePlaceOut[bergSp * 16384u + bSlot] = inst;
    }
    return;
  }

  let dryOk = !hasOcean || (trueGroundM > 0.8 && altNorm > 0.012);
  let coastW = select(1.0, smootherstep(0.012, 0.075, altNorm), hasOcean);
  let timberW = 1.0 - smootherstep(0.32, 0.68, altNorm);
  let moistW = smootherstep(0.14, 0.24, moist);
  let tempW = select(1.0, smootherstep(freezingK - 8.0, freezingK + 4.0, tempK), freezingK > 1.0);
  let slopeW = 1.0 - smootherstep(0.20, 0.42, slope);
  let lavaFissureW = (1.0 - smootherstep(0.04, 0.14, lf.x)) * (1.0 - smootherstep(0.35, 0.58, lf.y));
  let treeSuit = coastW * timberW * moistW * tempW * slopeW * lavaFissureW;

  if (!hasBio || !dryOk || treeSuit <= 0.005) {
    return;
  }

  // Ecotone-jittered 5-biome flora species classifier:
  //   0 = Subarctic Conifer, 1 = Temperate Broadleaf, 2 = Tropical Rainforest,
  //   3 = Grassland Acacia,  4 = Shrubland Bush
  let dT = select(20.0, tempK - freezingK, freezingK > 1.0) + (hSpecA - 0.5) * 7.0;
  let mJit = moist + (hSpecB - 0.5) * 0.08;

  var speciesId: u32 = 1u;
  var speciesDensity: f32 = 0.84;
  var baseH: f32 = 17.0 + hJit.x * 17.0;
  var widthScale: f32 = 0.95 + hJit.y * 0.33;
  var minH: f32 = 10.0;
  var maxH: f32 = 64.0;

  if (mJit < 0.30 || dT < 3.0) {
    speciesId = 4u; // Shrubland / tundra scrub
    speciesDensity = 0.44;
    baseH = 3.2 + hJit.x * 4.6;
    widthScale = 1.15 + hJit.y * 0.45;
    minH = 2.4;
    maxH = 10.0;
  } else if (dT < 14.0 && mJit >= 0.38) {
    speciesId = 0u; // Subarctic boreal conifer
    speciesDensity = 0.82;
    baseH = 16.0 + hJit.x * 20.0;
    widthScale = 0.72 + hJit.y * 0.22;
  } else if (dT >= 26.0 && mJit >= 0.52) {
    speciesId = 2u; // Tropical rainforest emergent umbrella
    speciesDensity = 0.92;
    baseH = 24.0 + hJit.x * 24.0;
    widthScale = 1.05 + hJit.y * 0.33;
  } else if (mJit >= 0.48) {
    speciesId = 1u; // Temperate broadleaf oak/maple
    speciesDensity = 0.84;
    baseH = 17.0 + hJit.x * 17.0;
    widthScale = 0.95 + hJit.y * 0.33;
  } else {
    speciesId = 3u; // Grassland / savanna acacia
    speciesDensity = 0.26;
    baseH = 10.0 + hJit.x * 11.0;
    widthScale = 1.15 + hJit.y * 0.35;
    minH = 7.0;
    maxH = 28.0;
  }

  if (hKeep > treeSuit * speciesDensity) {
    return;
  }

  let gravScale = clamp(1.0 / pow(max(0.25, u.planet.gravity), 0.45), 0.55, 1.85);
  let edgeScale = mix(0.55, 1.0, smootherstep(0.0, 0.42, treeSuit));
  let treeH = clamp(baseH * gravScale * edgeScale, minH, maxH);

  let slot = atomicAdd(&treeIndirectArgs[speciesId * 5u + 1u], 1u);
  if (slot >= 16384u) {
    return;
  }
  atomicAdd(&treeIndirectArgs[(7u + speciesId) * 5u + 1u], 1u);
  inst.posAndHeight = vec4<f32>(treeEastM, heightM - 0.45, treeNorthM, treeH);
  inst.scaleYawTintAlive = vec4<f32>(widthScale, yaw, tint, f32(speciesId) + 1.0);
  treePlaceOut[speciesId * 16384u + slot] = inst;
}

@group(0) @binding(1) var<storage, read> treeInstances: array<TreeInstance>;

struct TreeVSIn {
  @location(0) pos: vec3<f32>,
  @location(1) normal: vec3<f32>,
  @location(2) partAndAO: vec2<f32>, // (.x = 0 trunk / 1 canopy, .y = crownAO)
};

struct TreeVSOut {
  @builtin(position) pos: vec4<f32>,
  @location(0) relPos: vec3<f32>,
  @location(1) normalLocal: vec3<f32>,
  @location(2) partAO: vec2<f32>,
  @location(3) tint: f32,
  @location(4) speciesId: f32,
};

fn evalTreeVertex(in: TreeVSIn, instanceIdx: u32, isLod1: bool) -> TreeVSOut {
  let inst = treeInstances[instanceIdx];
  var out: TreeVSOut;
  if (inst.scaleYawTintAlive.w < 0.5) {
    out.pos = vec4<f32>(0.0, 0.0, -2.0, 1.0);
    out.relPos = vec3<f32>(0.0);
    out.normalLocal = vec3<f32>(0.0, 1.0, 0.0);
    out.partAO = vec2<f32>(0.0);
    out.tint = 0.0;
    out.speciesId = 0.0;
    return out;
  }

  let speciesF = max(0.0, inst.scaleYawTintAlive.w - 1.0);
  let baseRel = vec3<f32>(
    inst.posAndHeight.x - u.east.w,
    inst.posAndHeight.y - u.cameraMeta.x,
    -(inst.posAndHeight.z - u.north.w)
  );
  let camDist = length(baseRel);

  // Crisp non-overlapping per-tree geometry LOD handoff at 435 m:
  // ZERO density drop — every tree stays visible, only triangle resolution swaps!
  if ((!isLod1 && camDist >= 435.0) || (isLod1 && camDist < 435.0)) {
    out.pos = vec4<f32>(0.0, 0.0, -2.0, 1.0);
    out.relPos = baseRel;
    out.normalLocal = vec3<f32>(0.0, 1.0, 0.0);
    out.partAO = vec2<f32>(0.0);
    out.tint = 0.0;
    out.speciesId = speciesF;
    return out;
  }

  let rimFade = select(
    1.0,
    1.0 - smootherstep(1720.0, 2016.0, length(inst.posAndHeight.xz)),
    isLod1
  );
  let distFade = (1.0 - smoothstep(3800.0, 6200.0, camDist)) * rimFade;
  if (distFade <= 0.005) {
    out.pos = vec4<f32>(0.0, 0.0, -2.0, 1.0);
    out.relPos = baseRel;
    out.normalLocal = vec3<f32>(0.0, 1.0, 0.0);
    out.partAO = vec2<f32>(0.0);
    out.tint = 0.0;
    out.speciesId = speciesF;
    return out;
  }

  let treeH = inst.posAndHeight.w * distFade;
  let treeW = treeH * inst.scaleYawTintAlive.x;
  let yaw = inst.scaleYawTintAlive.y;
  let cy = cos(yaw);
  let sy = sin(yaw);

  var lp = vec3<f32>(in.pos.x * treeW, in.pos.y * treeH, in.pos.z * treeW);
  if (speciesF > 4.5) {
    // Gentle vertical ocean swell bobbing for floating polar icebergs
    lp.y = lp.y + sin(u.cameraMeta.w * 0.75 + inst.scaleYawTintAlive.z * 12.56) * 0.22;
  } else if (!isLod1) {
    // Subtle atmospheric wind sway on upper canopy (minimal sway on low shrubs)
    let shrubDamp = select(1.0, 0.25, speciesF > 3.5);
    let swayAmp = clamp(u.cameraMeta.y, 0.0, 1.0) * 0.045 * in.partAndAO.x * shrubDamp;
    let sway = sin(u.cameraMeta.w * 1.4 + inst.scaleYawTintAlive.z * 12.56) * swayAmp * lp.y;
    lp.x = lp.x + sway;
  }

  let rotPos = vec3<f32>(lp.x * cy - lp.z * sy, lp.y, lp.x * sy + lp.z * cy);
  let rotN = normalize(vec3<f32>(in.normal.x * cy - in.normal.z * sy, in.normal.y, in.normal.x * sy + in.normal.z * cy));
  let relPos = baseRel + rotPos;

  out.pos = u.viewProj * vec4<f32>(relPos, 1.0);
  out.relPos = relPos;
  out.normalLocal = rotN;
  out.partAO = in.partAndAO;
  out.tint = inst.scaleYawTintAlive.z;
  out.speciesId = speciesF;
  return out;
}

@vertex
fn vs_tree_lod0(in: TreeVSIn, @builtin(instance_index) instanceIdx: u32) -> TreeVSOut {
  return evalTreeVertex(in, instanceIdx, false);
}

@vertex
fn vs_tree_lod1(in: TreeVSIn, @builtin(instance_index) instanceIdx: u32) -> TreeVSOut {
  return evalTreeVertex(in, instanceIdx, true);
}

@fragment
fn fs_tree(in: TreeVSOut) -> @location(0) vec4<f32> {
  let sp = u32(in.speciesId + 0.5);
  let L = normalize(u.sunDir.xyz);
  let N = normalize(in.normalLocal);
  let ndl = max(0.0, dot(N, L));
  let dayFactor = smoothstep(-0.14, 0.28, L.y);
  let atmo = clamp(u.cameraMeta.y, 0.0, 1.0);
  let skyAmbient = mix(vec3<f32>(0.09, 0.10, 0.14), mix(u.skyHorizon.rgb, u.atmo.rgb, 0.35), dayFactor * atmo);
  let starTint = mix(vec3<f32>(1.0), u.starColor.rgb, 0.32);

  var lit = vec3<f32>(0.0);
  if (sp >= 5u) {
    // Polar icebergs: luminous glacial cyan-blue walls (partId=0) & gleaming polar snow tops (partId=1)
    let iceWall = mix(vec3<f32>(0.42, 0.74, 0.92), u.ice.rgb * vec3<f32>(0.84, 0.96, 1.08), 0.55);
    let snowTop = mix(u.ice.rgb, vec3<f32>(0.97, 0.99, 1.0), 0.65);
    let iceBase = mix(iceWall, snowTop, step(0.5, in.partAO.x)) * (0.92 + in.tint * 0.12) * in.partAO.y;
    let iceWrap = max(0.0, (dot(N, L) + 0.55) / 1.55);
    let V = normalize(-in.relPos);
    let H = normalize(L + V);
    let iceSpec = pow(max(0.0, dot(N, H)), 36.0) * 0.40 * dayFactor;
    lit = iceBase * (skyAmbient * (0.58 + 0.36 * max(0.0, N.y)) + starTint * (ndl * 0.95 + iceWrap * 0.42)) + starTint * iceSpec;
  } else {
    var barkScale: f32 = 0.44;
    var leafTint = u.flora.rgb;
    if (sp == 0u) {
      leafTint = u.flora.rgb * vec3<f32>(0.60, 0.80, 0.88);
      barkScale = 0.38;
    } else if (sp == 1u) {
      leafTint = u.flora.rgb * mix(vec3<f32>(0.96, 1.06, 0.86), vec3<f32>(1.14, 1.02, 0.72), in.tint * 0.45);
      barkScale = 0.46;
    } else if (sp == 2u) {
      leafTint = u.flora.rgb * vec3<f32>(0.74, 1.18, 0.76);
      barkScale = 0.35;
    } else if (sp == 3u) {
      leafTint = mix(u.flora.rgb * vec3<f32>(1.06, 1.02, 0.68), u.landLow.rgb * vec3<f32>(0.95, 1.02, 0.56), 0.28);
      barkScale = 0.52;
    } else {
      leafTint = mix(u.flora.rgb * 0.78, u.landLow.rgb * 0.96, 0.42);
      barkScale = 0.50;
    }

    let barkCol = u.landLow.rgb * barkScale;
    let leafVar = 0.82 + in.tint * 0.36;
    let leafCol = leafTint * leafVar * mix(0.88, 1.12, in.partAO.y);
    let baseCol = mix(barkCol, leafCol, step(0.5, in.partAO.x)) * in.partAO.y;
    let wrap = max(0.0, (dot(N, L) + 0.35) / 1.35) * in.partAO.x * 0.35;
    lit = baseCol * (skyAmbient * (0.34 + 0.28 * max(0.0, N.y)) + starTint * (ndl * 1.18 + wrap));
  }
  lit = lit / (vec3<f32>(0.88) + lit * 0.32);

  let dist = length(in.relPos);
  let fogT = smoothstep(u.extra.x * 0.14, u.extra.x, dist);
  let atmoFogColor = mix(vec3<f32>(0.02, 0.032, 0.064), u.skyHorizon.rgb, dayFactor) * (0.35 + 0.65 * dayFactor);
  lit = mix(lit, atmoFogColor, fogT * clamp(atmo * 0.92, 0.0, 0.92));

  return vec4<f32>(lit, 1.0);
}
