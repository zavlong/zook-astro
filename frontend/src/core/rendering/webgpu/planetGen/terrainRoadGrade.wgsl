// Zook Astro — Race-Free Road Corridor & Urban Plaza Terrain Grading (WGSL)
//
// Runs right after `cs_bake_clipmap` on dirty rings `0..5` whenever a colony is present.
// Uses a separate read-only snapshot `bakedSamplesRaw` (5 storage buffers total, <= 7 limit!)
// so 3-tap centerline height smoothing is completely race-free across workgroups.
// Concatenated after `samplePlanet.wgsl` + `terrainCityField.wgsl`.

struct TerrainUniforms {
  viewProj: mat4x4<f32>, planet: PlanetParams, anchorDir: vec4<f32>, east: vec4<f32>, north: vec4<f32>,
  cameraMeta: vec4<f32>, sunDir: vec4<f32>, flags: vec4<f32>, oceanDeep: vec4<f32>, oceanShallow: vec4<f32>,
  landLow: vec4<f32>, landHigh: vec4<f32>, flora: vec4<f32>, ice: vec4<f32>, atmo: vec4<f32>,
  starColor: vec4<f32>, skyHorizon: vec4<f32>, extra: vec4<f32>, anchorCell: vec4<i32>, anchorFrac: vec4<f32>,
  tileRelCam: vec4<f32>, colonyMeta: vec4<f32>, colonyColor: vec4<f32>, colonyStyle: vec4<f32>,
  auroraLight: vec4<f32>, auroraDir: vec4<f32>,
};

struct ClipmapRingMeta {
  originCellSkirt: vec4<f32>,
  innerBounds: vec4<f32>,
  morphMeta: vec4<u32>,
  flags: vec4<u32>,
};

const RG_STRIDE: u32 = 67u;
const RG_VERTS_PER_RING: u32 = 4489u;
const RG_MAX_RINGS: u32 = 6u;

@group(0) @binding(0) var<uniform> u: TerrainUniforms;
@group(0) @binding(1) var<storage, read> ringMeta: array<ClipmapRingMeta>;
@group(0) @binding(2) var<storage, read> settlement: SettlementBuffer;
@group(0) @binding(3) var<storage, read> bakedSamplesRaw: array<vec4<f32>>;
@group(0) @binding(4) var<storage, read_write> bakedSamples: array<vec4<f32>>;
@group(0) @binding(5) var<storage, read_write> bakedNormals: array<vec4<f32>>;

fn rgSampleRawBilinear(ringIdx: u32, posE: f32, posN: f32, fallbackY: f32) -> f32 {
  let rm = ringMeta[ringIdx];
  let cs = rm.originCellSkirt.z;
  let fx = (posE - rm.originCellSkirt.x) / cs + 33.0;
  let fz = (posN - rm.originCellSkirt.y) / cs + 33.0;
  if (fx < 0.0 || fx > 65.0 || fz < 0.0 || fz > 65.0) { return fallbackY; }
  let ix = u32(floor(fx));
  let iz = u32(floor(fz));
  let tx = fract(fx);
  let tz = fract(fz);
  let rb = ringIdx * RG_VERTS_PER_RING;
  let i00 = rb + iz * RG_STRIDE + ix;
  let h0 = mix(bakedSamplesRaw[i00].w, bakedSamplesRaw[i00 + 1u].w, tx);
  let h1 = mix(bakedSamplesRaw[i00 + RG_STRIDE].w, bakedSamplesRaw[i00 + RG_STRIDE + 1u].w, tx);
  return mix(h0, h1, tz);
}

fn rgEvalRoadTarget(ringIdx: u32, posE: f32, posN: f32, curDir: vec3<f32>, rawY: f32, R: f32) -> vec2<f32> {
  // Returns (targetY, blendW)
  let cityCount = min(u32(max(0.0, u.colonyMeta.w) + 0.5), MAX_COLONY_CITIES);
  if (cityCount == 0u) { return vec2<f32>(rawY, 0.0); }
  let hdrInter = min(u32(max(0.0, settlement.roads[0].aAndWidth.x) + 0.5), MAX_ROAD_SEGMENTS - 1u);
  let hdrTotal = min(u32(max(0.0, settlement.roads[0].aAndWidth.y) + 0.5), MAX_ROAD_SEGMENTS - 1u);

  var bestW: f32 = 0.0;
  var bestY: f32 = rawY;
  let padM = 7.5;

  // Check inter-city highways
  for (var ri: u32 = 1u; ri <= hdrInter; ri = ri + 1u) {
    let seg = settlement.roads[ri];
    let rType = roadSegmentType(seg);
    if (rType == ROAD_TYPE_UNDERWATER_TUBE || rType == ROAD_TYPE_CAUSEWAY) { continue; }
    let a = seg.aAndWidth.xyz;
    let b = seg.bAndType.xyz;
    let wM = max(2.5, seg.aAndWidth.w * R);
    let padRad = (wM + padM) / R;
    if (length(curDir - (a + b) * 0.5) > length(b - a) * 0.5 + padRad) { continue; }
    let dM = distToRoadSegment(curDir, a, b) * R;
    if (dM < wM + padM) {
      let ab = b - a;
      let lenSq = max(1e-10, dot(ab, ab));
      let t = clamp(dot(curDir - a, ab) / lenSq, 0.0, 1.0);
      let projDir = normalize(a + ab * t);
      let pEN = vec2<f32>(dot(projDir - u.anchorDir.xyz, u.east.xyz) * R, dot(projDir - u.anchorDir.xyz, u.north.xyz) * R);
      let tang = normalize(vec2<f32>(dot(ab, u.east.xyz), dot(ab, u.north.xyz)) + vec2<f32>(1e-5, 0.0));
      let hC = rgSampleRawBilinear(ringIdx, pEN.x, pEN.y, rawY);
      let hA = rgSampleRawBilinear(ringIdx, pEN.x - tang.x * 10.0, pEN.y - tang.y * 10.0, hC);
      let hB = rgSampleRawBilinear(ringIdx, pEN.x + tang.x * 10.0, pEN.y + tang.y * 10.0, hC);
      let bedY = hC * 0.5 + (hA + hB) * 0.25;
      let w = 1.0 - smoothstep(wM + 0.5, wM + padM, dM);
      if (w > bestW) { bestW = w; bestY = bedY; }
    }
  }

  // Check local streets for nearby cities
  for (var ci: u32 = 0u; ci < cityCount; ci = ci + 1u) {
    let cp = settlement.cities[ci];
    if ((cityPointFlags(cp) & CITY_FLAG_FLOATING) != 0u) { continue; }
    let coreR = cp.dirAndCore.w * R;
    let subR = cp.radiiAndMeta.x * R;
    let cDiff = cp.dirAndCore.xyz - u.anchorDir.xyz;
    let cEN = vec2<f32>(dot(cDiff, u.east.xyz) * R, dot(cDiff, u.north.xyz) * R);
    let dCity = length(vec2<f32>(posE - cEN.x, posN - cEN.y));
    if (dCity > subR * 1.45) { continue; }

    // Gentle core plaza leveling so buildings sit on crisp flat urban terraces
    if (dCity < coreR * 1.08) {
      let cH = rgSampleRawBilinear(ringIdx, cEN.x, cEN.y, rawY);
      let nH = rgSampleRawBilinear(ringIdx, posE - 12.0, posN, rawY);
      let eH = rgSampleRawBilinear(ringIdx, posE + 12.0, posN, rawY);
      let sH = rgSampleRawBilinear(ringIdx, posE, posN - 12.0, rawY);
      let wH = rgSampleRawBilinear(ringIdx, posE, posN + 12.0, rawY);
      let plazaY = mix((nH + eH + sH + wH) * 0.25, cH, 0.24);
      let plazaW = (1.0 - smoothstep(coreR * 0.65, coreR * 1.08, dCity)) * 0.65;
      if (plazaW > bestW) { bestW = plazaW; bestY = plazaY; }
    }

    let rOff = cityRoadOffset(cp);
    let rCnt = cityRoadCount(cp);
    if (rCnt == 0u) { continue; }
    let rEnd = min(rOff + rCnt, hdrTotal + 1u);
    for (var lri: u32 = rOff; lri < rEnd; lri = lri + 1u) {
      let seg = settlement.roads[lri];
      let rType = roadSegmentType(seg);
      if (rType == ROAD_TYPE_UNDERWATER_TUBE || rType == ROAD_TYPE_CAUSEWAY || rType == ROAD_TYPE_CANAL) { continue; }
      let a = seg.aAndWidth.xyz;
      let b = seg.bAndType.xyz;
      let wM = max(2.2, seg.aAndWidth.w * R);
      let padRad = (wM + padM) / R;
      if (length(curDir - (a + b) * 0.5) > length(b - a) * 0.5 + padRad) { continue; }
      let dM = distToRoadSegment(curDir, a, b) * R;
      if (dM < wM + padM) {
        let ab = b - a;
        let lenSq = max(1e-10, dot(ab, ab));
        let t = clamp(dot(curDir - a, ab) / lenSq, 0.0, 1.0);
        let projDir = normalize(a + ab * t);
        let pEN = vec2<f32>(dot(projDir - u.anchorDir.xyz, u.east.xyz) * R, dot(projDir - u.anchorDir.xyz, u.north.xyz) * R);
        let tang = normalize(vec2<f32>(dot(ab, u.east.xyz), dot(ab, u.north.xyz)) + vec2<f32>(1e-5, 0.0));
        let hC = rgSampleRawBilinear(ringIdx, pEN.x, pEN.y, rawY);
        let hA = rgSampleRawBilinear(ringIdx, pEN.x - tang.x * 10.0, pEN.y - tang.y * 10.0, hC);
        let hB = rgSampleRawBilinear(ringIdx, pEN.x + tang.x * 10.0, pEN.y + tang.y * 10.0, hC);
        let bedY = hC * 0.5 + (hA + hB) * 0.25;
        let w = 1.0 - smoothstep(wM + 0.5, wM + padM, dM);
        if (w > bestW) { bestW = w; bestY = bedY; }
      }
    }
  }
  return vec2<f32>(bestY, bestW);
}

@compute @workgroup_size(8, 8, 1)
fn cs_grade_city_terrain(@builtin(global_invocation_id) gid: vec3<u32>) {
  let ringIdx = gid.z;
  if (ringIdx >= RG_MAX_RINGS || gid.x >= RG_STRIDE || gid.y >= RG_STRIDE) { return; }
  if (u.colonyMeta.x <= 0.01 || u.flags.w > 0.5 || u.colonyColor.w >= 1.5) { return; }
  let rm = ringMeta[ringIdx];
  if (rm.flags.x == 0u) { return; }

  let cs = rm.originCellSkirt.z;
  let posE = (f32(gid.x) - 33.0) * cs + rm.originCellSkirt.x;
  let posN = (f32(gid.y) - 33.0) * cs + rm.originCellSkirt.y;
  let R = max(u.anchorDir.w, 1000.0);
  let curDir = normalize(u.anchorDir.xyz + (u.east.xyz * posE + u.north.xyz * posN) / R);

  let idx = ringIdx * RG_VERTS_PER_RING + gid.y * RG_STRIDE + gid.x;
  let rawSample = bakedSamplesRaw[idx];
  // Never grade deep submerged ocean floor
  let curDrop = (posE * posE + posN * posN) * (0.5 / R);
  if (u.flags.y > 0.5 && rawSample.w + curDrop < -0.5) { return; }

  // Feather smoothly at Ring 5 outer border to prevent clipmap seam steps vs Ring 6
  var ringFade: f32 = 1.0;
  if (ringIdx == 5u) {
    let rad = max(abs(f32(gid.x) - 33.0), abs(f32(gid.y) - 33.0));
    ringFade = 1.0 - smoothstep(22.0, 31.0, rad);
  }
  let res = rgEvalRoadTarget(ringIdx, posE, posN, curDir, rawSample.w, R);
  let w = clamp(res.y * ringFade, 0.0, 0.92);
  if (w > 0.005) {
    var outS = rawSample;
    outS.w = mix(rawSample.w, res.x, w);
    bakedSamples[idx] = outS;

    var outN = bakedNormals[idx];
    let lvlN = normalize(mix(outN.xyz, vec3<f32>(0.0, 1.0, 0.0), w * 0.72));
    outN = vec4<f32>(lvlN, outN.w * (1.0 - w * 0.72));
    bakedNormals[idx] = outN;
  }
}
