// Zook Astro — GPU Colony Road, Plaza & Suburb Mask Texture Baker (WGSL)
//
// Concatenated after `samplePlanet.wgsl` + `terrainCityField.wgsl`.
// Bakes a 512×512 `rgba8unorm` mask (`1.5 m/texel` across `768 m`) so Full 2DGS
// ground surfels and grass splats leave crisp Reverse-Z asphalt roads, curbs,
// painted lane markings, and precast concrete plazas completely unoccluded —
// adding ZERO extra storage buffers to `terrainEmitBGL`.

struct TerrainUniforms {
  viewProj: mat4x4<f32>, planet: PlanetParams, anchorDir: vec4<f32>, east: vec4<f32>, north: vec4<f32>,
  cameraMeta: vec4<f32>, sunDir: vec4<f32>, flags: vec4<f32>, oceanDeep: vec4<f32>, oceanShallow: vec4<f32>,
  landLow: vec4<f32>, landHigh: vec4<f32>, flora: vec4<f32>, ice: vec4<f32>, atmo: vec4<f32>,
  starColor: vec4<f32>, skyHorizon: vec4<f32>, extra: vec4<f32>, anchorCell: vec4<i32>, anchorFrac: vec4<f32>,
  tileRelCam: vec4<f32>, colonyMeta: vec4<f32>, colonyColor: vec4<f32>, colonyStyle: vec4<f32>,
  auroraLight: vec4<f32>, auroraDir: vec4<f32>,
};

@group(0) @binding(0) var<uniform> u: TerrainUniforms;
@group(0) @binding(1) var<storage, read> settlement: SettlementBuffer;
@group(0) @binding(2) var<uniform> cmMeta: vec4<f32>; // (.xy = originEN, .z = spanM, .w = enabled)
@group(0) @binding(3) var cityMaskOut: texture_storage_2d<rgba8unorm, write>;

const CITY_MASK_RES: f32 = 512.0;

@compute @workgroup_size(8, 8, 1)
fn cs_bake_city_mask(@builtin(global_invocation_id) gid: vec3<u32>) {
  if (gid.x >= 512u || gid.y >= 512u) { return; }
  let cityCount = min(u32(max(0.0, u.colonyMeta.w) + 0.5), MAX_COLONY_CITIES);
  if (cmMeta.w < 0.5 || u.colonyMeta.x <= 0.01 || cityCount == 0u) {
    textureStore(cityMaskOut, vec2<i32>(gid.xy), vec4<f32>(0.0, 0.0, 0.0, 1.0));
    return;
  }

  let spanM = max(cmMeta.z, 1.0);
  let uv = (vec2<f32>(f32(gid.x) + 0.5, f32(gid.y) + 0.5) / CITY_MASK_RES) - vec2<f32>(0.5);
  let eastM = cmMeta.x + uv.x * spanM;
  let northM = cmMeta.y + uv.y * spanM;
  let R = max(u.anchorDir.w, 1000.0);
  let dir3D = normalize(u.anchorDir.xyz + (u.east.xyz * eastM + u.north.xyz * northM) / R);
  let seed = u.planet.planetSeed;

  let hdrInter = min(u32(max(0.0, settlement.roads[0].aAndWidth.x) + 0.5), MAX_ROAD_SEGMENTS - 1u);
  let hdrTotal = min(u32(max(0.0, settlement.roads[0].aAndWidth.y) + 0.5), MAX_ROAD_SEGMENTS - 1u);
  let featherRad = 1.0 / R;

  var roadMask: f32 = 0.0;
  for (var ri: u32 = 1u; ri <= hdrInter; ri = ri + 1u) {
    let seg = settlement.roads[ri];
    let a = seg.aAndWidth.xyz;
    let b = seg.bAndType.xyz;
    let halfW = seg.aAndWidth.w * 1.16;
    if (length(dir3D - (a + b) * 0.5) > length(b - a) * 0.5 + halfW + featherRad) { continue; }
    let d = distToRoadSegment(dir3D, a, b);
    roadMask = max(roadMask, 1.0 - smoothstep(halfW - featherRad * 0.5, halfW + featherRad, d));
  }

  var urbanMask: f32 = 0.0;
  var suburbMask: f32 = 0.0;
  for (var ci: u32 = 0u; ci < cityCount; ci = ci + 1u) {
    let cp = settlement.cities[ci];
    let cDist = length(dir3D - cp.dirAndCore.xyz);
    let rOff = cityRoadOffset(cp);
    let rCnt = cityRoadCount(cp);
    if (rCnt > 0u && cDist < cp.radiiAndMeta.x * 1.55) {
      let rEnd = min(rOff + rCnt, hdrTotal + 1u);
      for (var lri: u32 = rOff; lri < rEnd; lri = lri + 1u) {
        let seg = settlement.roads[lri];
        let a = seg.aAndWidth.xyz;
        let b = seg.bAndType.xyz;
        let halfW = seg.aAndWidth.w * 1.16;
        if (length(dir3D - (a + b) * 0.5) > length(b - a) * 0.5 + halfW + featherRad) { continue; }
        let d = distToRoadSegment(dir3D, a, b);
        roadMask = max(roadMask, 1.0 - smoothstep(halfW - featherRad * 0.5, halfW + featherRad, d));
      }
    }

    if (cDist > cp.radiiAndMeta.x * 1.75) { continue; }
    let dOut = evalCityDistricts(dir3D, cp);
    let csmp = evalCityPoint(dir3D, cp, ci, seed);
    let coreOrPort = max(max(dOut.x, dOut.y), smoothstep(0.20, 0.44, csmp.y));
    urbanMask = max(urbanMask, coreOrPort);
    suburbMask = max(suburbMask, smoothstep(0.12, 0.46, csmp.z));
  }

  textureStore(cityMaskOut, vec2<i32>(gid.xy), vec4<f32>(clamp(roadMask, 0.0, 1.0), clamp(urbanMask, 0.0, 1.0), clamp(suburbMask, 0.0, 1.0), 1.0));
}
