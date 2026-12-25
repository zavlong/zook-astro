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

fn smootherstep(lo: f32, hi: f32, x: f32) -> f32 {
  let t = clamp((x - lo) / max(1e-5, hi - lo), 0.0, 1.0);
  return t * t * t * (t * (t * 6.0 - 15.0) + 10.0);
}

@compute @workgroup_size(8, 8, 1)
fn cs_place_trees(@builtin(global_invocation_id) gid: vec3<u32>) {
  if (gid.x >= 64u || gid.y >= 64u) {
    return;
  }
  let instIdx = gid.y * 64u + gid.x;
  var inst: TreeInstance;
  inst.posAndHeight = vec4<f32>(0.0);
  inst.scaleYawTintAlive = vec4<f32>(0.0);

  let stride = max(4u, u32(u.extra.z + 0.5));
  let centerIdx = stride / 2u;
  let ix = centerIdx - 64u + gid.x * 2u;
  let iz = centerIdx - 64u + gid.y * 2u;
  if (ix <= 1u || ix >= stride - 2u || iz <= 1u || iz >= stride - 2u) {
    treePlaceOut[instIdx] = inst;
    return;
  }

  let idx = iz * stride + ix;
  let xz = patchXZ[idx];
  let s4 = bakedSamples[idx];
  let lf = bakedLandforms[idx];

  let elev = s4.x;
  let tempK = s4.y;
  let moist = s4.z;
  let heightM = s4.w;
  let seaLevel = u.planet.seaLevel;
  let freezingK = u.sunDir.w;
  let altNorm = clamp((elev - seaLevel) / max(0.01, 1.0 - seaLevel), 0.0, 1.0);

  // Local slope from neighbor baked heights
  let idxL = iz * stride + (ix - 1u);
  let idxR = iz * stride + (ix + 1u);
  let idxD = (iz - 1u) * stride + ix;
  let idxU = (iz + 1u) * stride + ix;
  let dxSpan = max(1.0, patchXZ[idxR].x - patchXZ[idxL].x);
  let dzSpan = max(1.0, patchXZ[idxU].y - patchXZ[idxD].y);
  let dhdx = (bakedSamples[idxR].w - bakedSamples[idxL].w) / dxSpan;
  let dhdz = (bakedSamples[idxU].w - bakedSamples[idxD].w) / dzSpan;
  let slope = clamp(1.0 - (1.0 / sqrt(1.0 + dhdx * dhdx + dhdz * dhdz)), 0.0, 1.0);

  // C²-smooth ecological placement suitability (natural tapering at coasts & timberlines)
  let hasBio = u.flags.x > 0.5 && u.flags.z < 0.5 && u.flags.w < 0.5;
  let hasOcean = u.flags.y > 0.5 && seaLevel > 0.001;
  let coastW = select(1.0, smootherstep(0.012, 0.075, altNorm), hasOcean);
  let timberW = 1.0 - smootherstep(0.32, 0.66, altNorm);
  let moistW = smootherstep(0.24, 0.68, moist);
  let tempW = select(1.0, smootherstep(freezingK - 6.0, freezingK + 14.0, tempK), freezingK > 1.0);
  let slopeW = 1.0 - smootherstep(0.20, 0.42, slope);
  let lavaFissureW = (1.0 - smootherstep(0.04, 0.14, lf.x)) * (1.0 - smootherstep(0.35, 0.58, lf.y));
  let treeSuit = coastW * timberW * moistW * tempW * slopeW * lavaFissureW;

  if (!hasBio || treeSuit <= 0.005) {
    treePlaceOut[instIdx] = inst;
    return;
  }

  // World-locked jitter & density hash so trees stay anchored while walking
  let metricP = u.anchorMetricMod.xyz + u.east.xyz * xz.x + u.north.xyz * xz.y;
  let gx = i32(floor(metricP.x * 0.1));
  let gy = i32(floor(metricP.y * 0.1));
  let gz = i32(floor(metricP.z * 0.1));
  let seed = u.planet.planetSeed;
  let hKeep = hash3f(gx, gy, gz, seed + 12007u);
  if (hKeep > treeSuit * 0.88) {
    treePlaceOut[instIdx] = inst;
    return;
  }

  let hJit = hash3vec(gx, gy, gz, seed + 12497u);
  let gravScale = clamp(1.0 / pow(max(0.25, u.planet.gravity), 0.45), 0.55, 1.85);
  let edgeScale = mix(0.45, 1.0, smootherstep(0.0, 0.45, treeSuit));
  let treeH = clamp((9.0 + hJit.x * 13.0) * gravScale * edgeScale, 4.0, 32.0);
  let coolT = select(0.0, 1.0 - smootherstep(freezingK - 2.0, freezingK + 20.0, tempK), freezingK > 1.0);
  let widthScale = mix(0.95 + hJit.y * 0.35, 0.68 + hJit.y * 0.22, coolT);
  let yaw = hJit.z * 6.2831853;
  let tint = hash3f(gx, gy, gz, seed + 13001u);

  let jitterE = (hJit.x - 0.5) * 4.5;
  let jitterN = (hJit.y - 0.5) * 4.5;

  inst.posAndHeight = vec4<f32>(xz.x + jitterE, heightM - 0.35, xz.y + jitterN, treeH);
  inst.scaleYawTintAlive = vec4<f32>(widthScale, yaw, tint, 1.0);
  treePlaceOut[instIdx] = inst;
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
};

@vertex
fn vs_tree(in: TreeVSIn, @builtin(instance_index) instanceIdx: u32) -> TreeVSOut {
  let inst = treeInstances[instanceIdx];
  var out: TreeVSOut;
  if (inst.scaleYawTintAlive.w < 0.5) {
    out.pos = vec4<f32>(0.0, 0.0, -2.0, 1.0);
    out.relPos = vec3<f32>(0.0);
    out.normalLocal = vec3<f32>(0.0, 1.0, 0.0);
    out.partAO = vec2<f32>(0.0);
    out.tint = 0.0;
    return out;
  }

  let baseRel = vec3<f32>(
    inst.posAndHeight.x - u.east.w,
    inst.posAndHeight.y - u.cameraMeta.x,
    -(inst.posAndHeight.z - u.north.w)
  );
  let camDist = length(baseRel);
  let distFade = 1.0 - smoothstep(1600.0, 2400.0, camDist);
  if (distFade <= 0.005) {
    out.pos = vec4<f32>(0.0, 0.0, -2.0, 1.0);
    out.relPos = baseRel;
    out.normalLocal = vec3<f32>(0.0, 1.0, 0.0);
    out.partAO = vec2<f32>(0.0);
    out.tint = 0.0;
    return out;
  }

  let treeH = inst.posAndHeight.w * distFade;
  let treeW = treeH * inst.scaleYawTintAlive.x;
  let yaw = inst.scaleYawTintAlive.y;
  let cy = cos(yaw);
  let sy = sin(yaw);

  var lp = vec3<f32>(in.pos.x * treeW, in.pos.y * treeH, in.pos.z * treeW);
  // Subtle atmospheric wind sway on upper canopy
  let swayAmp = clamp(u.cameraMeta.y, 0.0, 1.0) * 0.045 * in.partAndAO.x;
  let sway = sin(u.cameraMeta.w * 1.4 + inst.scaleYawTintAlive.z * 12.56) * swayAmp * lp.y;
  lp.x = lp.x + sway;

  let rotPos = vec3<f32>(lp.x * cy - lp.z * sy, lp.y, lp.x * sy + lp.z * cy);
  let rotN = normalize(vec3<f32>(in.normal.x * cy - in.normal.z * sy, in.normal.y, in.normal.x * sy + in.normal.z * cy));
  let relPos = baseRel + rotPos;

  out.pos = u.viewProj * vec4<f32>(relPos, 1.0);
  out.relPos = relPos;
  out.normalLocal = rotN;
  out.partAO = in.partAndAO;
  out.tint = inst.scaleYawTintAlive.z;
  return out;
}

@fragment
fn fs_tree(in: TreeVSOut) -> @location(0) vec4<f32> {
  let barkCol = u.landLow.rgb * 0.44;
  let leafVar = 0.80 + in.tint * 0.40;
  let leafCol = u.flora.rgb * leafVar * mix(0.88, 1.12, in.partAO.y);
  let baseCol = mix(barkCol, leafCol, step(0.5, in.partAO.x)) * in.partAO.y;

  let L = normalize(u.sunDir.xyz);
  let N = normalize(in.normalLocal);
  let ndl = max(0.0, dot(N, L));
  let wrap = max(0.0, (dot(N, L) + 0.35) / 1.35) * in.partAO.x * 0.35;
  let dayFactor = smoothstep(-0.14, 0.28, L.y);
  let atmo = clamp(u.cameraMeta.y, 0.0, 1.0);
  let skyAmbient = mix(vec3<f32>(0.09, 0.10, 0.14), mix(u.skyHorizon.rgb, u.atmo.rgb, 0.35), dayFactor * atmo);
  let starTint = mix(vec3<f32>(1.0), u.starColor.rgb, 0.32);

  var lit = baseCol * (skyAmbient * (0.34 + 0.28 * max(0.0, N.y)) + starTint * (ndl * 1.18 + wrap));
  lit = lit / (vec3<f32>(0.88) + lit * 0.32);

  let dist = length(in.relPos);
  let fogT = smoothstep(u.extra.x * 0.14, u.extra.x, dist);
  let atmoFogColor = mix(vec3<f32>(0.02, 0.032, 0.064), u.skyHorizon.rgb, dayFactor) * (0.35 + 0.65 * dayFactor);
  lit = mix(lit, atmoFogColor, fogT * clamp(atmo * 0.92, 0.0, 0.92));

  return vec4<f32>(lit, 1.0);
}
