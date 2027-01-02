// Zook Astro — Depth-Only 2-Cascade Directional Sun Shadow Casters (WGSL)
//
// Renders standard [0, 1] WebGPU shadow depth (`depthCompare: 'less'`, clear `1.0`)
// for clipmap terrain rings (0..3), swaying tree trunks/branches, boulders, icebergs,
// and colony buildings into `csmShadowDepthArray` (1024x1024x2).
// Concatenated AFTER `samplePlanet.wgsl`, `planetCellNoise.wgsl`, and `terrainWindField.wgsl`.
// Zero WGSL reserved keywords.

struct ShadowUniforms {
  lightViewProj: mat4x4<f32>,
  tileRelCam: vec4<f32>,
  sunMeta: vec4<f32>,    // .x = timeSec, .y = atmoOpacity, .z = windStrength, .w = planetSeedF
  extraMeta: vec4<f32>,  // .x = gustTime0, .y = lodDistScale, .z = clipOffsetE, .w = clipOffsetN
};

@group(0) @binding(0) var<uniform> shU: ShadowUniforms;

struct PropShadowInst {
  posAndScale: vec4<f32>,
  metaVec: vec4<f32>,
};

struct ShadowClipMeta {
  originCellSkirt: vec4<f32>,
  innerBounds: vec4<f32>,
  morphMeta: vec4<u32>,
  flags: vec4<u32>,
};

@group(0) @binding(1) var<storage, read> shPropInsts: array<PropShadowInst>;
@group(0) @binding(2) var<storage, read> shRingVerts: array<vec4<f32>>;
@group(0) @binding(3) var<storage, read> shBakedSamples: array<vec4<f32>>;
@group(0) @binding(4) var<storage, read> shRingMeta: array<ShadowClipMeta>;

@vertex
fn vs_shadow_tree(
  @location(0) pos: vec3<f32>,
  @location(1) normal: vec3<f32>,
  @location(2) uv: vec2<f32>,
  @location(3) partAndAO: vec4<f32>,
  @builtin(instance_index) instIdx: u32
) -> @builtin(position) vec4<f32> {
  let inst = shPropInsts[instIdx];
  let alive = inst.metaVec.w;
  if (alive < 0.5) { return vec4<f32>(0.0, 0.0, 2.0, 1.0); }

  let treeH = inst.posAndScale.w;
  let treeW = treeH * inst.metaVec.x;
  let yaw = inst.metaVec.y;
  let cy = cos(yaw); let sy = sin(yaw);
  let archId = u32(max(0.0, alive - 1.0) + 0.5);
  let isShrub = (archId / 3u) == 4u;
  let windDirDef = vec2<f32>(0.91, 0.41);

  var lp = vec3<f32>(pos.x * treeW, pos.y * treeH, pos.z * treeW);
  let swayD = wfEvalTreeCantileverSway(
    vec2<f32>(inst.posAndScale.x, inst.posAndScale.z),
    pos, treeH, treeW, yaw, inst.metaVec.z,
    shU.sunMeta.x, shU.sunMeta.y, shU.sunMeta.z,
    u32(max(0.0, shU.sunMeta.w)),
    vec2<f32>(-shU.tileRelCam.x, shU.tileRelCam.z),
    vec4<f32>(shU.extraMeta.x, -99.0, -99.0, -99.0),
    isShrub, windDirDef
  );
  lp = lp + swayD;
  let rotPos = vec3<f32>(lp.x * cy - lp.z * sy, lp.y, lp.x * sy + lp.z * cy);
  let baseRel = vec3<f32>(inst.posAndScale.x, inst.posAndScale.y, -inst.posAndScale.z) + shU.tileRelCam.xyz;
  return shU.lightViewProj * vec4<f32>(baseRel + rotPos, 1.0);
}

@vertex
fn vs_shadow_static_prop(
  @location(0) pos: vec3<f32>,
  @location(1) normal: vec3<f32>,
  @location(2) uv: vec2<f32>,
  @builtin(instance_index) instIdx: u32
) -> @builtin(position) vec4<f32> {
  let inst = shPropInsts[instIdx];
  let alive = inst.metaVec.w;
  if (alive < 0.5) { return vec4<f32>(0.0, 0.0, 2.0, 1.0); }
  let sc = inst.posAndScale.w;
  let sx = sc * max(0.25, inst.metaVec.x);
  let yaw = inst.metaVec.y;
  let cy = cos(yaw); let sy = sin(yaw);
  let lp = vec3<f32>(pos.x * sx, pos.y * sc, pos.z * sx);
  let rotPos = vec3<f32>(lp.x * cy - lp.z * sy, lp.y, lp.x * sy + lp.z * cy);
  let baseRel = vec3<f32>(inst.posAndScale.x, inst.posAndScale.y, -inst.posAndScale.z) + shU.tileRelCam.xyz;
  return shU.lightViewProj * vec4<f32>(baseRel + rotPos, 1.0);
}

@vertex
fn vs_shadow_city_prop(
  @location(0) pos: vec3<f32>,
  @location(1) normal: vec3<f32>,
  @location(2) uv: vec2<f32>,
  @builtin(instance_index) instIdx: u32
) -> @builtin(position) vec4<f32> {
  let inst = shPropInsts[instIdx];
  let alive = inst.metaVec.w;
  if (alive < 0.5) { return vec4<f32>(0.0, 0.0, 2.0, 1.0); }
  let h = inst.posAndScale.w;
  let w = max(2.5, inst.metaVec.x);
  let yaw = inst.metaVec.y;
  let cy = cos(yaw); let sy = sin(yaw);
  let lp = vec3<f32>(pos.x * w, pos.y * h, pos.z * w);
  let rotPos = vec3<f32>(lp.x * cy - lp.z * sy, lp.y, lp.x * sy + lp.z * cy);
  let baseRel = vec3<f32>(inst.posAndScale.x, inst.posAndScale.y, -inst.posAndScale.z) + shU.tileRelCam.xyz;
  return shU.lightViewProj * vec4<f32>(baseRel + rotPos, 1.0);
}

@vertex
fn vs_shadow_terrain(
  @builtin(vertex_index) vid: u32,
  @builtin(instance_index) ringIdx: u32
) -> @builtin(position) vec4<f32> {
  let v = shRingVerts[vid];
  let rm = shRingMeta[ringIdx];
  if (rm.flags.x == 0u || v.w > 0.5) { return vec4<f32>(0.0, 0.0, 2.0, 1.0); }
  let gx = u32(v.x + 0.5);
  let gy = u32(v.y + 0.5);
  let cellSize = rm.originCellSkirt.z;
  let xz = vec2<f32>(f32(gx) - 33.0, f32(gy) - 33.0) * cellSize + rm.originCellSkirt.xy;
  let sIdx = ringIdx * 4489u + gy * 67u + gx;
  let groundH = shBakedSamples[sIdx].w;
  let relPos = vec3<f32>(xz.x, groundH, -xz.y) + shU.tileRelCam.xyz;
  return shU.lightViewProj * vec4<f32>(relPos, 1.0);
}
