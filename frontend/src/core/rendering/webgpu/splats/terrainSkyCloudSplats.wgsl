// Zook Astro — High-Altitude Volumetric Gaussian Sky Cloud Deck (WGSL)
//
// Concatenated after `samplePlanet.wgsl` + `planetCellNoise.wgsl`.
// Emits coherent cumulus banks (2,200 m – 3,600 m above camera) & high cirrus
// wisps (5,500 m – 7,500 m) sorted back-to-front via `terrainSplatSort.wgsl`.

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
};

struct CloudSplat {
  posAndRad: vec4<f32>,     // .xyz = anchor-relative pos, .w = radiusM
  colorAndAlpha: vec4<f32>, // .rgb = base linear color, .w = opacity
  cloudInfo: vec4<f32>,     // .x = aspect, .y = isCirrus, .z = domeShade, .w = seed
};

struct SortEntry {
  key: u32,
  index: u32,
};

struct CloudEmitUniforms {
  counts: vec4<u32>,          // .x = maxClouds, .y = sortN, .z = cloudQuality, .w = 0
  env: vec4<f32>,             // .x = cloudCoverage, .y = timeSec, .z = sizeScale, .w = planetRadiusM
  cloudColorAndPad: vec4<f32>,// .rgb = cloudColor, .w = 0
};

fn clHash1(n: u32) -> f32 {
  var x = n;
  x = ((x >> 16u) ^ x) * 0x45d9f3bu;
  x = ((x >> 16u) ^ x) * 0x45d9f3bu;
  x = (x >> 16u) ^ x;
  return f32(x & 0x00ffffffu) / 16777216.0;
}

fn clHash3(seed: u32) -> vec3<f32> {
  return vec3<f32>(
    clHash1(seed * 747796405u + 2891336453u),
    clHash1(seed * 277803737u + 1442695041u),
    clHash1(seed * 374761393u + 668265263u)
  );
}

@group(0) @binding(0) var<uniform> u: TerrainUniforms;
@group(0) @binding(1) var<uniform> ce: CloudEmitUniforms;
@group(0) @binding(2) var<storage, read_write> cloudsOut: array<CloudSplat>;
@group(0) @binding(3) var<storage, read_write> cloudCount: atomic<u32>;
@group(0) @binding(4) var<storage, read_write> sortEntries: array<SortEntry>;
@group(0) @binding(5) var<storage, read_write> drawArgs: array<u32>;

@compute @workgroup_size(64, 1, 1)
fn cs_reset_clouds(@builtin(global_invocation_id) gid: vec3<u32>) {
  if (gid.x == 0u) {
    atomicStore(&cloudCount, 0u);
    drawArgs[0] = 6u;
    drawArgs[1] = 0u;
    drawArgs[2] = 0u;
    drawArgs[3] = 0u;
  }
}

@compute @workgroup_size(64, 1, 1)
fn cs_emit_sky_clouds(@builtin(global_invocation_id) gid: vec3<u32>) {
  let maxClouds = ce.counts.x;
  let cov = ce.env.x;
  if (gid.x >= maxClouds || maxClouds == 0u || ce.counts.z == 0u || cov <= 0.02 || u.flags.z > 0.5) {
    return;
  }

  let idx = gid.x;
  let isCirrus = (idx % 5u) == 0u;
  let bankId = idx / 12u;
  let subId = idx % 12u;
  let hb = clHash3(bankId * 2246822519u + u.planet.planetSeed * 3266489917u + 131u);
  let hp = clHash3(idx * 1664525u + bankId * 1013904223u + 577u);

  // Guaranteed high altitude above camera even at elevated viewpoints (2.2–3.6 km cumulus, 5.5–7.5 km cirrus).
  let camBaseAltM = max(0.0, u.cameraMeta.x) + max(0.0, -u.tileRelCam.y);
  let spanM = select(11500.0, 17000.0, isCirrus);
  let driftE = ce.env.y * select(12.0, 24.0, isCirrus);
  let driftN = ce.env.y * select(4.0, 9.0, isCirrus);
  let camE = -u.tileRelCam.x;
  let camN = u.tileRelCam.z;

  let rawE = (hb.x - 0.5) * spanM * 2.0 + driftE;
  let rawN = (hb.z - 0.5) * spanM * 2.0 + driftN;
  let bankE = camE + (fract((rawE - camE) / (spanM * 2.0) + 0.5) - 0.5) * spanM * 2.0;
  let bankN = camN + (fract((rawN - camN) / (spanM * 2.0) + 0.5) - 0.5) * spanM * 2.0;

  let bankBaseAlt = camBaseAltM + select(2200.0 + hb.y * 1400.0, 5500.0 + hb.y * 2000.0, isCirrus);
  let macroSample = vec3<f32>(bankE * 0.00018, bankBaseAlt * 0.00009, bankN * 0.00018);
  let macroDens = fbm3D(macroSample, u.planet.planetSeed + 911u, 3);
  let thresh = mix(0.68, 0.28, cov);
  let bankMask = smoothstep(thresh - 0.06, thresh + 0.20, macroDens);
  if (bankMask <= 0.06) {
    return;
  }

  let slot = atomicAdd(&cloudCount, 1u);
  if (slot >= maxClouds) {
    return;
  }

  // Flat-bottomed, domed cumulus puff clusters around each coherent bank center.
  let subAng = f32(subId) * 2.39996 + hp.x * 0.65;
  let spreadR = select(120.0 + sqrt(hp.y) * 520.0, 260.0 + sqrt(hp.y) * 1100.0, isCirrus);
  let domeLift = select(pow(max(0.0, 1.0 - spreadR / 680.0), 1.4) * 320.0 + hp.z * 90.0, hp.z * 65.0, isCirrus);
  let posE = bankE + cos(subAng) * spreadR;
  let posN = bankN + sin(subAng) * spreadR;
  let posY = bankBaseAlt + domeLift;

  let distHoriz = length(vec2<f32>(posE - camE, posN - camN));
  let edgeFade = 1.0 - smoothstep(spanM * 0.68, spanM * 0.96, distHoriz);
  let puffRad = select(95.0 + bankMask * 145.0, 240.0 + bankMask * 260.0, isCirrus) * clamp(ce.env.z, 0.6, 1.6);
  let aspect = select(1.45 + hp.y * 0.45, 2.35 + hp.x * 0.85, isCirrus);
  let alpha = clamp(bankMask * edgeFade * select(0.46, 0.18, isCirrus), 0.0, 0.68);
  let domeShade = clamp(0.62 + (domeLift / 380.0) * 0.50, 0.58, 1.14);

  cloudsOut[slot] = CloudSplat(
    vec4<f32>(posE, posY, -posN, puffRad),
    vec4<f32>(ce.cloudColorAndPad.rgb, alpha),
    vec4<f32>(aspect, select(0.0, 1.0, isCirrus), domeShade, hp.x)
  );
}

@compute @workgroup_size(256, 1, 1)
fn cs_build_cloud_sort_keys(@builtin(global_invocation_id) gid: vec3<u32>) {
  let sortN = ce.counts.y;
  let idx = gid.x;
  let activeCount = min(atomicLoad(&cloudCount), ce.counts.x);
  if (idx == 0u) {
    drawArgs[0] = 6u;
    drawArgs[1] = activeCount;
    drawArgs[2] = 0u;
    drawArgs[3] = 0u;
  }
  if (idx >= sortN) {
    return;
  }
  if (idx >= activeCount) {
    sortEntries[idx] = SortEntry(0u, 0u);
    return;
  }
  let sp = cloudsOut[idx];
  let relPos = sp.posAndRad.xyz + u.tileRelCam.xyz;
  let qDist = clamp(u32(length(relPos) * 64.0), 1u, 0xfffffffeu);
  sortEntries[idx] = SortEntry(qDist, idx);
}

// ── Render Bindings (distinct slots 6/7) ─────────────────────────────────────
@group(0) @binding(6) var<storage, read> cloudsIn: array<CloudSplat>;
@group(0) @binding(7) var<storage, read> sortedIn: array<SortEntry>;

struct CloudVSOut {
  @builtin(position) pos: vec4<f32>,
  @location(0) quad: vec2<f32>,
  @location(1) relPos: vec3<f32>,
  @location(2) colorAndAlpha: vec4<f32>,
  @location(3) cloudInfo: vec4<f32>,
};

@vertex
fn vs_sky_cloud_splat(
  @builtin(vertex_index) vid: u32,
  @builtin(instance_index) instIdx: u32
) -> CloudVSOut {
  var corners = array<vec2<f32>, 6>(
    vec2<f32>(-1.0, -1.0),
    vec2<f32>( 1.0, -1.0),
    vec2<f32>( 1.0,  1.0),
    vec2<f32>(-1.0, -1.0),
    vec2<f32>( 1.0,  1.0),
    vec2<f32>(-1.0,  1.0)
  );
  let q = corners[vid];
  let entry = sortedIn[instIdx];
  let sp = cloudsIn[entry.index];
  var out: CloudVSOut;
  if (entry.key == 0u || sp.colorAndAlpha.w <= 0.004 || sp.posAndRad.w <= 1.0) {
    out.pos = vec4<f32>(2.0, 2.0, -1.0, 1.0);
    out.quad = q;
    out.relPos = vec3<f32>(0.0);
    out.colorAndAlpha = vec4<f32>(0.0);
    out.cloudInfo = vec4<f32>(0.0);
    return out;
  }

  let centerRel = sp.posAndRad.xyz + u.tileRelCam.xyz;
  let camFwd = normalize(centerRel);
  var right = cross(camFwd, vec3<f32>(0.0, 1.0, 0.0));
  right = select(normalize(right), vec3<f32>(1.0, 0.0, 0.0), dot(right, right) < 1e-4);
  let up = normalize(cross(right, camFwd));
  let aspect = clamp(sp.cloudInfo.x, 0.8, 3.4);
  let hw = sp.posAndRad.w * sqrt(aspect);
  let hh = sp.posAndRad.w / sqrt(aspect);
  let worldPos = centerRel + right * (q.x * hw) + up * (q.y * hh);

  out.pos = u.viewProj * vec4<f32>(worldPos, 1.0);
  out.quad = q;
  out.relPos = worldPos;
  out.colorAndAlpha = sp.colorAndAlpha;
  out.cloudInfo = sp.cloudInfo;
  return out;
}

@fragment
fn fs_sky_cloud_splat(in: CloudVSOut) -> @location(0) vec4<f32> {
  let r2 = dot(in.quad, in.quad);
  if (r2 > 1.0) {
    discard;
  }
  let isCirrus = in.cloudInfo.y > 0.5;
  let billow = 0.86 + 0.14 * sin(in.quad.x * 5.2 + in.cloudInfo.w * 12.0) * cos(in.quad.y * 4.4);
  let gauss = exp(-r2 * select(2.6, 3.2, isCirrus)) * (1.0 - smoothstep(0.65, 1.0, r2)) * billow;
  let alpha = clamp(gauss * in.colorAndAlpha.w, 0.0, 0.72);
  if (alpha < 0.004) {
    discard;
  }

  let L = normalize(u.sunDir.xyz);
  let V = normalize(-in.relPos);
  let dayFactor = smoothstep(-0.14, 0.28, L.y);
  let termBand = smoothstep(-0.18, 0.04, L.y) * (1.0 - smoothstep(0.04, 0.28, L.y));
  let starTint = mix(vec3<f32>(1.0), u.starColor.rgb, 0.34);

  let cosTheta = dot(-V, L);
  let g = 0.62;
  let g2 = g * g;
  let hg = (1.0 - g2) / max(0.14, pow(1.0 + g2 - 2.0 * g * cosTheta, 1.5)) * 0.079577;
  let vertShade = clamp(in.cloudInfo.z + in.quad.y * 0.22, 0.52, 1.22);
  let shadowCol = mix(vec3<f32>(0.05, 0.07, 0.12), mix(u.skyHorizon.rgb, in.colorAndAlpha.rgb, 0.55) * 0.58, dayFactor);
  let sunCol = in.colorAndAlpha.rgb * starTint * 1.18;
  let litCloud = mix(shadowCol, sunCol, smoothstep(0.48, 1.12, vertShade));
  let warmCloud = mix(litCloud, vec3<f32>(1.0, 0.58, 0.32) * starTint, termBand * 0.65);
  let silver = sunCol * clamp(hg, 0.0, 1.8) * (0.42 * dayFactor + 0.34 * termBand);
  let lit = mix(vec3<f32>(0.03, 0.05, 0.09), warmCloud, dayFactor) + silver;

  return vec4<f32>(lit * alpha, alpha);
}
