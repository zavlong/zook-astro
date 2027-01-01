// Zook Astro — Procedural Ground Volumetric Gaussian Splats (WGSL)
//
// Concatenated after `samplePlanet.wgsl` + `planetCellNoise.wgsl`.
// Emits & renders TWO organic volumetric layers anchored to the planet:
//   1. Species-tailored anisotropic Gaussian flora canopies & blossom/spore puffs
//      directly anchored on live `TreeInstance` crowns (replacing flat leaf cards).
//   2. Curved-shell overhead cumulus & high-cirrus volumetric Gaussian cloud puffs.
//
// Both layers share ONE sorted Reverse-Z premultiplied-alpha draw pass driven
// by GPU bitonic merge sort (`terrainSplatSort.wgsl`) with zero CPU readbacks.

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

struct TreeInstance {
  posAndHeight: vec4<f32>,
  scaleYawTintAlive: vec4<f32>,
};

struct GroundSplat {
  // .xyz = anchor-relative pos (east, up, -north), .w = radiusM
  posAndRad: vec4<f32>,
  // .xyz = primary tangent axis (for anisotropic ellipse), .w = aspect (width/height)
  axisAndAspect: vec4<f32>,
  // .rgb = base linear albedo, .w = opacity
  colorAndOpacity: vec4<f32>,
  // .xyz = crown normal, .w = kind (0 = flora, 1 = cloud cumulus, 2 = cirrus)
  normalAndMeta: vec4<f32>,
};

struct SortEntry {
  key: u32,
  index: u32,
};

struct SplatEmitUniforms {
  // .x = maxSplats (sortCap), .y = canopyPerTree, .z = skyCloudTarget, .w = cloudCoverage
  counts: vec4<u32>,
  // .x = cloudCoverage, .y = cloudQuality (0/1/2), .z = timeSec, .w = lodScale
  env: vec4<f32>,
  // .rgb = cloudColor, .w = sortN (power of 2)
  cloudColorAndSortN: vec4<f32>,
};

const TREE_ARCHETYPE_COUNT: u32 = 15u;
const TREE_MAX_PER_ARCH: u32 = 8192u;

fn splatHash1(n: u32) -> f32 {
  var x = n;
  x = ((x >> 16u) ^ x) * 0x45d9f3bu;
  x = ((x >> 16u) ^ x) * 0x45d9f3bu;
  x = (x >> 16u) ^ x;
  return f32(x & 0x00ffffffu) / 16777216.0;
}

fn splatHash3(seed: u32) -> vec3<f32> {
  return vec3<f32>(
    splatHash1(seed * 747796405u + 2891336453u),
    splatHash1(seed * 277803737u + 1442695041u),
    splatHash1(seed * 374761393u + 668265263u)
  );
}

// ── Emit Bindings ────────────────────────────────────────────────────────────
@group(0) @binding(0) var<uniform> u: TerrainUniforms;
@group(0) @binding(1) var<uniform> se: SplatEmitUniforms;
@group(0) @binding(2) var<storage, read> treeInstances: array<TreeInstance>;
@group(0) @binding(3) var<storage, read> treeIndirectArgs: array<u32>;
@group(0) @binding(4) var<storage, read_write> splatsOut: array<GroundSplat>;
@group(0) @binding(5) var<storage, read_write> splatCount: atomic<u32>;
@group(0) @binding(6) var<storage, read_write> sortEntries: array<SortEntry>;
@group(0) @binding(7) var<storage, read_write> drawArgs: array<u32>;

@compute @workgroup_size(64, 1, 1)
fn cs_reset_splats(@builtin(global_invocation_id) gid: vec3<u32>) {
  if (gid.x == 0u) {
    atomicStore(&splatCount, 0u);
    drawArgs[0] = 6u;
    drawArgs[1] = 0u;
    drawArgs[2] = 0u;
    drawArgs[3] = 0u;
  }
}

fn biomeFoliageColor(biome: u32, tint: f32) -> vec3<f32> {
  if (biome == 0u) {
    return u.flora.rgb * vec3<f32>(0.54, 0.78, 0.88);
  }
  if (biome == 1u) {
    return u.flora.rgb * mix(vec3<f32>(0.88, 1.08, 0.80), vec3<f32>(1.18, 0.96, 0.62), tint * 0.55);
  }
  if (biome == 2u) {
    return u.flora.rgb * vec3<f32>(0.68, 1.22, 0.72);
  }
  if (biome == 3u) {
    return mix(u.flora.rgb * vec3<f32>(1.08, 1.04, 0.62), u.landLow.rgb * vec3<f32>(0.96, 1.04, 0.56), 0.25);
  }
  return mix(u.flora.rgb * 0.76, u.landLow.rgb * 0.98, 0.40);
}

// Emits species-tailored anisotropic Gaussian canopy & blossom puffs around live LOD0/LOD1 trees.
@compute @workgroup_size(64, 1, 1)
fn cs_emit_canopy_splats(@builtin(global_invocation_id) gid: vec3<u32>) {
  let treeIdx = gid.x;
  let arch = gid.y;
  if (arch >= TREE_ARCHETYPE_COUNT || treeIdx >= TREE_MAX_PER_ARCH) {
    return;
  }
  let lod0Count = min(treeIndirectArgs[arch * 5u + 1u], TREE_MAX_PER_ARCH);
  let lod1Count = min(treeIndirectArgs[(TREE_ARCHETYPE_COUNT + arch) * 5u + 1u], TREE_MAX_PER_ARCH);
  let totalArchTrees = max(lod0Count, lod1Count);
  if (treeIdx >= totalArchTrees) {
    return;
  }

  let inst = treeInstances[arch * TREE_MAX_PER_ARCH + treeIdx];
  if (inst.scaleYawTintAlive.w < 0.5) {
    return;
  }

  let baseRel = vec3<f32>(inst.posAndHeight.x, inst.posAndHeight.y, -inst.posAndHeight.z) + u.tileRelCam.xyz;
  let camDist = length(baseRel);
  let lodScale = max(0.35, se.env.w);
  let maxDist = 360.0 * lodScale;
  if (camDist > maxDist) {
    return;
  }

  let biome = arch / 3u;
  let subIdx = arch % 3u;
  let treeH = inst.posAndHeight.w;
  let treeW = treeH * inst.scaleYawTintAlive.x;
  let tint = inst.scaleYawTintAlive.z;

  let perTreeFull = max(4u, se.counts.y);
  let distT = clamp(camDist / maxDist, 0.0, 1.0);
  // Smoothly reduce puff count per tree in LOD1 while enlarging puffs slightly to keep volume lush.
  let puffCount = select(max(4u, perTreeFull / 2u), perTreeFull, camDist < 110.0 * lodScale);
  let maxCanopyCap = se.counts.x - min(se.counts.x, se.counts.z);
  if (maxCanopyCap == 0u) {
    return;
  }

  let baseSlot = atomicAdd(&splatCount, puffCount);
  if (baseSlot >= maxCanopyCap) {
    return;
  }
  let writeCount = min(puffCount, maxCanopyCap - baseSlot);
  let baseColor = biomeFoliageColor(biome, tint);
  let anchorPos = vec3<f32>(inst.posAndHeight.x, inst.posAndHeight.y, -inst.posAndHeight.z);
  let swayPh = tint * 12.56637;
  let swayAmp = clamp(u.cameraMeta.y, 0.0, 1.0) * 0.036 * select(1.0, 0.28, biome == 4u);
  let gustX = (sin(se.env.z * 1.35 + swayPh) + 0.35 * cos(se.env.z * 2.65 + swayPh * 1.7)) * swayAmp;
  let gustZ = cos(se.env.z * 1.10 + swayPh * 0.8) * swayAmp * 0.45;
  let distBoost = mix(1.0, 1.38, distT);
  let rimFade = 1.0 - smoothstep(0.76, 1.0, distT);

  for (var i: u32 = 0u; i < writeCount; i = i + 1u) {
    let fi = f32(i) / max(1.0, f32(puffCount));
    let h = splatHash3(arch * 196613u + treeIdx * 4099u + i * 257u + 17u);
    let ang = fi * 13.71 + inst.scaleYawTintAlive.y + (h.x - 0.5) * 0.9;

    // Shape crown distribution by biome archetype (conifer cone / spreading oak / umbrella acacia / shrub).
    var hNorm = 0.52 + fi * 0.44;
    var radial = (0.14 + 0.34 * sqrt(h.y)) * treeW;
    var puffRad = (0.18 + 0.14 * h.z) * max(1.6, treeW * 0.72) * distBoost;
    var aspect = 1.18;
    if (biome == 0u) {
      // Spire conifer: tapered conical whorls
      hNorm = 0.28 + fi * 0.70;
      let taper = max(0.18, 1.0 - (hNorm - 0.22) * 1.15);
      radial = taper * (0.28 + 0.18 * h.y) * treeW;
      puffRad = (0.17 + 0.11 * taper) * max(1.5, treeW * 0.65) * distBoost;
      aspect = 1.32;
    } else if (biome == 3u) {
      // Savanna umbrella: flat wide crown near top
      hNorm = 0.72 + (h.z - 0.5) * 0.18;
      radial = (0.18 + 0.42 * sqrt(h.y)) * treeW;
      puffRad = (0.22 + 0.10 * h.x) * max(1.8, treeW * 0.76) * distBoost;
      aspect = 1.72;
    } else if (biome == 4u) {
      // Low scrub / chaparral mound
      hNorm = 0.26 + h.z * 0.54;
      radial = (0.12 + 0.34 * sqrt(h.y)) * treeW;
      puffRad = (0.28 + 0.16 * h.x) * max(1.0, treeW * 0.78) * distBoost;
      aspect = 1.28;
    } else if (biome == 2u && subIdx == 1u) {
      // Fan-crown palm
      hNorm = 0.80 + (h.z - 0.5) * 0.14;
      radial = (0.22 + 0.36 * h.y) * treeW;
      puffRad = 0.20 * max(1.7, treeW * 0.72) * distBoost;
      aspect = 1.65;
    }

    let localY = hNorm * treeH;
    let ox = cos(ang) * radial + gustX * localY;
    let oz = sin(ang) * radial + gustZ * localY;
    let crownNormal = normalize(vec3<f32>(cos(ang) * 0.55, 0.72 + (hNorm - 0.5) * 0.5, sin(ang) * 0.55));
    let shadeJitter = mix(0.72, 1.18, hNorm) * mix(0.86, 1.12, h.x);
    let col = baseColor * shadeJitter;
    let opacity = clamp(0.76 * rimFade * mix(0.86, 1.0, h.z), 0.0, 0.88);

    let outPos = anchorPos + vec3<f32>(ox, localY, oz);
    splatsOut[baseSlot + i] = GroundSplat(
      vec4<f32>(outPos, puffRad),
      vec4<f32>(normalize(vec3<f32>(cos(ang), 0.0, sin(ang))), aspect),
      vec4<f32>(col, opacity),
      vec4<f32>(crownNormal, 0.0)
    );
  }
}

// Emits overhead volumetric cumulus & high-cirrus Gaussian cloud puffs above the terrain patch.
@compute @workgroup_size(64, 1, 1)
fn cs_emit_sky_cloud_splats(@builtin(global_invocation_id) gid: vec3<u32>) {
  let skyTarget = se.counts.z;
  let cov = se.env.x;
  let quality = se.env.y;
  if (gid.x >= skyTarget || skyTarget == 0u || quality < 0.5 || cov <= 0.02 || u.flags.z > 0.5) {
    return;
  }

  let idx = gid.x;
  let h = splatHash3(idx * 2246822519u + u.planet.planetSeed * 3266489917u + 97u);
  let isCirrus = (idx % 5u) == 0u;
  // Spread puffs over a wide dome around the camera so walking/looking around stays populated.
  let spanM = select(5800.0, 9200.0, isCirrus);
  let baseAltM = max(0.0, -u.tileRelCam.y);
  let altM = baseAltM + select(880.0 + h.y * 460.0, 2350.0 + h.y * 440.0, isCirrus);

  let driftE = se.env.z * select(6.5, 14.0, isCirrus);
  let driftN = se.env.z * select(2.2, 4.5, isCirrus);
  let camE = -u.tileRelCam.x;
  let camN = u.tileRelCam.z;

  // Wrap puff centers smoothly around camera cell so clouds drift endlessly with zero pop-in.
  let rawE = (h.x - 0.5) * spanM * 2.0 + driftE;
  let rawN = (h.z - 0.5) * spanM * 2.0 + driftN;
  let wrappedE = camE + (fract((rawE - camE) / (spanM * 2.0) + 0.5) - 0.5) * spanM * 2.0;
  let wrappedN = camN + (fract((rawN - camN) / (spanM * 2.0) + 0.5) - 0.5) * spanM * 2.0;

  let sampleP = vec3<f32>(wrappedE * 0.00042, altM * 0.00025, wrappedN * 0.00042);
  let density = fbm3D(sampleP, u.planet.planetSeed + 173u, 3);
  let thresh = mix(0.64, 0.22, cov);
  let puffMask = smoothstep(thresh - 0.08, thresh + 0.22, density);
  if (puffMask <= 0.03) {
    return;
  }

  let slot = atomicAdd(&splatCount, 1u);
  if (slot >= se.counts.x) {
    return;
  }

  let distHoriz = length(vec2<f32>(wrappedE - camE, wrappedN - camN));
  let edgeFade = 1.0 - smoothstep(spanM * 0.72, spanM * 0.98, distHoriz);
  let puffRad = select(260.0 + puffMask * 360.0, 480.0 + puffMask * 520.0, isCirrus);
  let aspect = select(1.65 + h.y * 0.45, 2.45 + h.x * 0.75, isCirrus);
  let opacity = clamp(puffMask * edgeFade * select(0.36, 0.16, isCirrus), 0.0, 0.56);
  let posAnchor = vec3<f32>(wrappedE, altM, -wrappedN);
  let normalUp = normalize(vec3<f32>((h.x - 0.5) * 0.35, 0.92, (h.z - 0.5) * 0.35));

  splatsOut[slot] = GroundSplat(
    vec4<f32>(posAnchor, puffRad),
    vec4<f32>(vec3<f32>(0.94, 0.0, 0.34), aspect),
    vec4<f32>(se.cloudColorAndSortN.rgb, opacity),
    vec4<f32>(normalUp, select(1.0, 2.0, isCirrus))
  );
}

// Writes descending camera-distance sort keys for active splats + zeros padding tail.
@compute @workgroup_size(256, 1, 1)
fn cs_build_sort_keys(@builtin(global_invocation_id) gid: vec3<u32>) {
  let sortN = u32(max(512.0, se.cloudColorAndSortN.w));
  let idx = gid.x;
  let activeCount = min(atomicLoad(&splatCount), se.counts.x);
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
  let sp = splatsOut[idx];
  let relPos = sp.posAndRad.xyz + u.tileRelCam.xyz;
  let dist = length(relPos);
  // Quantize to 24-bit monotonic distance (larger = farther = rendered first).
  let qDist = clamp(u32(dist * 256.0), 1u, 0xfffffffeu);
  sortEntries[idx] = SortEntry(qDist, idx);
}

// ── Render Bindings (distinct slots 8/9 so WGSL module has zero binding collisions) ──
@group(0) @binding(8) var<storage, read> splatsIn: array<GroundSplat>;
@group(0) @binding(9) var<storage, read> sortedIn: array<SortEntry>;

struct SplatVSOut {
  @builtin(position) pos: vec4<f32>,
  @location(0) quad: vec2<f32>,
  @location(1) relPos: vec3<f32>,
  @location(2) colorAndOpacity: vec4<f32>,
  @location(3) normalAndMeta: vec4<f32>,
};

@vertex
fn vs_ground_splat(
  @builtin(vertex_index) vid: u32,
  @builtin(instance_index) instIdx: u32
) -> SplatVSOut {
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
  let sp = splatsIn[entry.index];

  var out: SplatVSOut;
  if (entry.key == 0u || sp.colorAndOpacity.w <= 0.004 || sp.posAndRad.w <= 0.01) {
    out.pos = vec4<f32>(2.0, 2.0, -1.0, 1.0);
    out.quad = q;
    out.relPos = vec3<f32>(0.0);
    out.colorAndOpacity = vec4<f32>(0.0);
    out.normalAndMeta = vec4<f32>(0.0, 1.0, 0.0, 0.0);
    return out;
  }

  let centerRel = sp.posAndRad.xyz + u.tileRelCam.xyz;
  let camFwd = normalize(centerRel);
  let worldUp = vec3<f32>(0.0, 1.0, 0.0);
  var right = cross(camFwd, worldUp);
  if (dot(right, right) < 1e-4) {
    right = vec3<f32>(1.0, 0.0, 0.0);
  } else {
    right = normalize(right);
  }
  let up = normalize(cross(right, camFwd));

  let rad = sp.posAndRad.w;
  let aspect = clamp(sp.axisAndAspect.w, 0.6, 3.0);
  let halfW = rad * sqrt(aspect);
  let halfH = rad / sqrt(aspect);
  let worldPos = centerRel + right * (q.x * halfW) + up * (q.y * halfH);

  out.pos = u.viewProj * vec4<f32>(worldPos, 1.0);
  out.quad = q;
  out.relPos = worldPos;
  out.colorAndOpacity = sp.colorAndOpacity;
  out.normalAndMeta = sp.normalAndMeta;
  return out;
}

@fragment
fn fs_ground_splat(in: SplatVSOut) -> @location(0) vec4<f32> {
  let r2 = dot(in.quad, in.quad);
  if (r2 > 1.0) {
    discard;
  }

  let kind = in.normalAndMeta.w;
  let isCloud = kind > 0.5;
  let falloff = exp(-r2 * select(2.85, 2.35, isCloud));
  let edgeMask = 1.0 - smoothstep(0.62, 1.0, r2);
  let alpha = clamp(falloff * edgeMask * in.colorAndOpacity.w, 0.0, 0.92);
  if (alpha < 0.004) {
    discard;
  }

  let L = normalize(u.sunDir.xyz);
  let N = normalize(in.normalAndMeta.xyz);
  let V = normalize(-in.relPos);
  let camDist = length(in.relPos);
  let dayFactor = smoothstep(-0.14, 0.28, L.y);
  let atmo = clamp(u.cameraMeta.y, 0.0, 1.0);
  let starTint = mix(vec3<f32>(1.0), u.starColor.rgb, 0.34);

  var lit = vec3<f32>(0.0);
  if (isCloud) {
    // Henyey-Greenstein forward scattering + warm terminator glow + Beer-Lambert vertical shading.
    let cosTheta = dot(-V, L);
    let g = 0.58;
    let g2 = g * g;
    let hg = (1.0 - g2) / max(0.14, pow(1.0 + g2 - 2.0 * g * cosTheta, 1.5)) * 0.079577;
    let termBand = smoothstep(-0.18, 0.04, L.y) * (1.0 - smoothstep(0.04, 0.28, L.y));
    let crownLift = clamp(0.68 + in.quad.y * 0.26, 0.45, 1.16);
    let baseCloud = in.colorAndOpacity.rgb * starTint * crownLift;
    let warmCloud = mix(baseCloud, vec3<f32>(1.0, 0.56, 0.30) * starTint, termBand * 0.68);
    let nightCloud = vec3<f32>(0.03, 0.05, 0.09);
    let silver = baseCloud * clamp(hg, 0.0, 1.8) * (0.45 * dayFactor + 0.35 * termBand);
    lit = mix(nightCloud, warmCloud, dayFactor) + silver;
  } else {
    // Analytical flora relighting: wrap diffuse, crown AO, backlit leaf translucency, atmo fog.
    let ndl = max(0.0, dot(N, L));
    let wrap = max(0.0, (dot(N, L) + 0.46) / 1.46) * 0.44;
    let skyAmbient = mix(vec3<f32>(0.08, 0.10, 0.14), mix(u.skyHorizon.rgb, u.atmo.rgb, 0.38), dayFactor * atmo);
    let crownAO = clamp(0.76 + in.quad.y * 0.24, 0.55, 1.08);
    let sss = pow(max(0.0, dot(V, -L)), 3.0) * 0.42 * dayFactor;
    let sssTint = in.colorAndOpacity.rgb * starTint * vec3<f32>(1.26, 1.38, 0.64) * sss;
    lit = in.colorAndOpacity.rgb * crownAO * (skyAmbient * 0.54 + starTint * (ndl * 1.12 + wrap)) + sssTint;
    lit = lit / (vec3<f32>(0.88) + lit * 0.30);

    let pressureBar = max(0.0, u.cameraMeta.z);
    let fogDensity = smoothstep(0.005, 0.12, pressureBar) * clamp(atmo * 0.92 + clamp(log2(1.0 + pressureBar) * 0.22, 0.0, 0.55), 0.0, 0.98);
    let expFogT = clamp((1.0 - exp(-camDist * (2.6 / max(u.extra.x, 1200.0)))) * fogDensity, 0.0, 0.96);
    let atmoFogColor = mix(vec3<f32>(0.02, 0.032, 0.064), u.skyHorizon.rgb, dayFactor) * (0.35 + 0.65 * dayFactor);
    lit = mix(lit, atmoFogColor, expFogT);
  }

  // Premultiplied alpha output (`one`, `one-minus-src-alpha`).
  return vec4<f32>(lit * alpha, alpha);
}
