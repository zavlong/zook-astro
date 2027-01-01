// Zook Astro — Branch-Aligned Flora Micro-Splats & Unified 32-Byte Surface Surfel Renderer (WGSL)
//
// Concatenated after `samplePlanet.wgsl` + `planetCellNoise.wgsl`.
// Handles:
//   - Resetting & finalizing the shared 32-byte unsorted Reverse-Z surface surfel buffer
//   - LOD0-priority exact branch-tip foliage micro-splat emission (`cs_emit_lod0_canopy_splats`)
//   - LOD1 mid-distance canopy cluster emission (`cs_emit_lod1_canopy_splats`)
//   - Unified hardware Reverse-Z alpha-tested render pass for ALL 3 surface kinds:
//       kind 0 = Tangent-plane 2DGS terrain surfel (land/cliff/sand/snow/seabed)
//       kind 1 = Camera-facing crisp botanical micro-leaf cluster splat
//       kind 2 = Ground-anchored upright 3D grass / moss tuft surfel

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

// Strictly 32 bytes (`4M × 32 B = 128 MB <= WebGPU maxStorageBufferBindingSize`).
struct SurfaceSplat {
  posAndRad: vec4<f32>, // .xyz = anchor-relative (east, up, -north), .w = radiusM
  packed: vec4<u32>,    // .x = norm+aspect, .y = tan+seed, .z = rgba8, .w = rough+kind+ao+sss
};

struct SurfaceEmitUniforms {
  counts: vec4<u32>,  // .x = maxSplats, .y = nearCanopyCap, .z = terrainSubDiv, .w = grassTufts
  treeCfg: vec4<u32>, // .x = lod0Puffs, .y = lod1Puffs, .z = fullTerrainMode, .w = ringCount
  env: vec4<f32>,     // .x = cloudCov, .y = timeSec, .z = sizeScale, .w = lodScale
  camMeta: vec4<f32>, // .x = hasBio, .y = hasLiquid, .z = isMolten, .w = isNoSurface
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

fn packSurfaceSplat(
  pos: vec3<f32>,
  rad: f32,
  normalV: vec3<f32>,
  tanV: vec3<f32>,
  aspect: f32,
  rgb: vec3<f32>,
  alpha: f32,
  rough: f32,
  kind: u32,
  ao: f32,
  sss: f32,
  seedU: f32
) -> SurfaceSplat {
  let n = normalize(normalV);
  let t = normalize(tanV);
  let aN = clamp(aspect - 1.5, -1.0, 1.0);
  let sN = clamp(seedU * 2.0 - 1.0, -1.0, 1.0);
  return SurfaceSplat(
    vec4<f32>(pos, rad),
    vec4<u32>(
      pack4x8snorm(vec4<f32>(n, aN)),
      pack4x8snorm(vec4<f32>(t, sN)),
      pack4x8unorm(vec4<f32>(clamp(rgb, vec3<f32>(0.0), vec3<f32>(1.0)), clamp(alpha, 0.0, 1.0))),
      pack4x8unorm(vec4<f32>(clamp(rough, 0.0, 1.0), f32(kind) / 255.0, clamp(ao, 0.0, 1.0), clamp(sss, 0.0, 1.0)))
    )
  );
}

fn rotY(p: vec3<f32>, cy: f32, sy: f32) -> vec3<f32> {
  return vec3<f32>(p.x * cy - p.z * sy, p.y, p.x * sy + p.z * cy);
}

fn biomeLeafAlbedo(biome: u32, tint: f32) -> vec3<f32> {
  if (biome == 0u) {
    return u.flora.rgb * vec3<f32>(0.58, 0.80, 0.88);
  }
  if (biome == 1u) {
    return u.flora.rgb * mix(vec3<f32>(0.90, 1.12, 0.80), vec3<f32>(1.20, 1.00, 0.64), tint * 0.50);
  }
  if (biome == 2u) {
    return u.flora.rgb * vec3<f32>(0.70, 1.22, 0.72);
  }
  if (biome == 3u) {
    return mix(u.flora.rgb * vec3<f32>(1.08, 1.04, 0.64), u.landLow.rgb * vec3<f32>(0.96, 1.04, 0.58), 0.25);
  }
  return mix(u.flora.rgb * 0.78, u.landLow.rgb * 0.96, 0.36);
}

// Returns exact unit-tree branch-tip anchor `(localPos, clusterRadius)` matching `terrainTreeMesh.ts`.
fn sampleTreeBranchAnchor(biome: u32, variant: u32, i: u32, total: u32, h: vec3<f32>) -> vec4<f32> {
  let fi = f32(i) / max(1.0, f32(total));
  let rot = f32(variant) * 0.72;
  if (biome == 0u) {
    // Subarctic conifer: 6 drooping needle whorls hugging curved trunk
    let lean = select(select(0.02, -0.04, variant == 1u), 0.08, variant == 2u);
    let wMul = select(select(1.02, 1.24, variant == 1u), 0.90, variant == 2u);
    let tier = i % 6u;
    let ty = 0.22 + f32(tier) * 0.13;
    let tr = (0.18 - f32(tier) * 0.028) * wMul;
    let ang = rot + f32(tier) * 0.48 + fi * 25.1327 + (h.x - 0.5) * 0.55;
    let rad = tr * (0.28 + 0.85 * sqrt(h.y));
    return vec4<f32>(lean * ty + cos(ang) * rad, ty + (h.z - 0.5) * 0.06, sin(ang) * rad, 0.072 * wMul);
  }
  if (biome == 1u) {
    // Temperate broadleaf: exact primary/secondary limb tips + upper crown dome
    let forkH = select(0.44, 0.34, variant == 2u);
    let swayX = select(select(0.02, 0.04, variant == 1u), -0.05, variant == 2u);
    let limbN = select(4u, 5u, variant == 0u);
    let spread = select(select(0.28, 0.21, variant == 1u), 0.24, variant == 2u);
    let crownY = select(0.68, 0.72, variant == 1u);
    let slot = i % (limbN * 2u + 2u);
    var c = vec3<f32>(swayX, crownY + 0.11, 0.0);
    var lobeR = 0.145;
    if (slot < limbN) {
      let a = rot + (f32(slot) / f32(limbN)) * 6.2831853;
      c = vec3<f32>(swayX + cos(a) * spread, crownY - 0.08 + f32(slot % 2u) * 0.06, sin(a) * spread);
      lobeR = 0.125;
    } else if (slot < limbN * 2u) {
      let li = slot - limbN;
      let a = rot + (f32(li) / f32(limbN)) * 6.2831853;
      let mid = vec3<f32>(swayX + cos(a) * spread * 0.54, forkH + (crownY - forkH) * 0.48, sin(a) * spread * 0.54);
      let a2 = a + select(-0.58, 0.58, (li % 2u) == 0u);
      c = mid + vec3<f32>(cos(a2) * 0.13, 0.14, sin(a2) * 0.13);
      lobeR = 0.11;
    } else if (slot == limbN * 2u + 1u) {
      c = vec3<f32>(swayX, crownY + 0.20, 0.0);
      lobeR = 0.095;
    }
    let jAng = h.x * 6.2831853;
    let jElev = (h.y - 0.45) * 1.15;
    let jDist = lobeR * (0.18 + 0.85 * sqrt(h.z));
    let off = vec3<f32>(cos(jAng) * cos(jElev), sin(jElev) * 0.72, sin(jAng) * cos(jElev)) * jDist;
    return vec4<f32>(c + off, 0.068);
  }
  if (biome == 2u) {
    // Tropical: arched fan palm (v==1) or buttressed kapok multi-tier crown
    if (variant == 1u) {
      let top = vec3<f32>(sin(1.45) * 0.13, 0.80, -0.025);
      let fIdx = i % 10u;
      let a = rot + (f32(fIdx) / 10.0) * 6.2831853;
      let rise = select(0.04, 0.09, (fIdx % 2u) == 0u);
      let along = 0.06 + h.y * 0.34;
      let drop = along * along * 0.95;
      let lat = (h.x - 0.5) * 0.06;
      return vec4<f32>(top.x + cos(a) * along - sin(a) * lat, top.y + rise - drop, top.z + sin(a) * along + cos(a) * lat, 0.066);
    }
    let leanX = select(0.03, -0.04, variant == 2u);
    let topY = select(0.70, 0.74, variant == 2u);
    let bIdx = i % 7u;
    var c = vec3<f32>(leanX, topY + 0.15, 0.0);
    var lobeR = 0.15;
    if (bIdx < 5u) {
      let a = rot + (f32(bIdx) / 5.0) * 6.2831853;
      let reach = 0.27 + f32(bIdx % 2u) * 0.04;
      c = vec3<f32>(leanX + cos(a) * reach, topY + 0.04 + f32(bIdx % 2u) * 0.04, sin(a) * reach);
      lobeR = 0.13;
    } else if (bIdx == 5u && variant == 2u) {
      let a = rot + 0.4 + fi * 6.2831853;
      c = vec3<f32>(leanX * 0.7 + cos(a) * 0.22, 0.54, sin(a) * 0.22);
      lobeR = 0.12;
    }
    let jAng = h.x * 6.2831853;
    let off = vec3<f32>(cos(jAng) * sqrt(h.z), (h.y - 0.45) * 0.65, sin(jAng) * sqrt(h.z)) * lobeR;
    return vec4<f32>(c + off, 0.072);
  }
  if (biome == 3u) {
    // Savanna umbrella acacia / baobab: 5 wide crooked limbs + flat parasol canopy
    let leanX = select(-0.03, 0.06, variant == 2u);
    let bIdx = i % 6u;
    var c = vec3<f32>(leanX, 0.79, 0.0);
    var lobeR = 0.16;
    if (bIdx < 5u) {
      let a = rot + (f32(bIdx) / 5.0) * 6.2831853;
      let rOut = select(0.25, 0.30, variant == 0u);
      let hOut = select(0.68 + f32(bIdx % 2u) * 0.05, 0.82, variant == 2u && bIdx == 0u);
      c = vec3<f32>(leanX + cos(a) * rOut, hOut + 0.035, sin(a) * rOut);
      lobeR = 0.14;
    }
    let jAng = h.x * 6.2831853;
    let off = vec3<f32>(cos(jAng) * sqrt(h.z), (h.y - 0.5) * 0.36, sin(jAng) * sqrt(h.z)) * lobeR;
    return vec4<f32>(c + off, 0.064);
  }
  // Shrubland / chaparral: 5..6 low grounded stems hugging y = 0.16..0.54
  let stemN = select(5u, 6u, variant == 1u);
  let sIdx = i % (stemN + 1u);
  var c = vec3<f32>(0.0, 0.42, 0.0);
  var lobeR = 0.12;
  if (sIdx < stemN) {
    let a = rot + (f32(sIdx) / f32(stemN)) * 6.2831853;
    c = vec3<f32>(cos(a) * 0.20, 0.34 + f32(variant) * 0.03 + f32(sIdx % 2u) * 0.04, sin(a) * 0.20);
    lobeR = 0.11;
  }
  let jAng = h.x * 6.2831853;
  let off = vec3<f32>(cos(jAng) * sqrt(h.z), (h.y - 0.45) * 0.85, sin(jAng) * sqrt(h.z)) * lobeR;
  return vec4<f32>(c + off, 0.088);
}

// ── Emit Bindings (5 storage buffers <= WebGPU limit) ────────────────────────
@group(0) @binding(0) var<uniform> u: TerrainUniforms;
@group(0) @binding(1) var<uniform> se: SurfaceEmitUniforms;
@group(0) @binding(2) var<storage, read> treeInstances: array<TreeInstance>;
@group(0) @binding(3) var<storage, read> treeIndirectArgs: array<u32>;
@group(0) @binding(4) var<storage, read_write> surfaceSplatsOut: array<SurfaceSplat>;
@group(0) @binding(5) var<storage, read_write> surfaceCount: atomic<u32>;
@group(0) @binding(6) var<storage, read_write> surfaceDrawArgs: array<u32>;

@compute @workgroup_size(64, 1, 1)
fn cs_reset_surface_splats(@builtin(global_invocation_id) gid: vec3<u32>) {
  if (gid.x == 0u) {
    atomicStore(&surfaceCount, 0u);
    surfaceDrawArgs[0] = 6u;
    surfaceDrawArgs[1] = 0u;
    surfaceDrawArgs[2] = 0u;
    surfaceDrawArgs[3] = 0u;
  }
}

@compute @workgroup_size(64, 1, 1)
fn cs_finalize_surface_draw(@builtin(global_invocation_id) gid: vec3<u32>) {
  if (gid.x == 0u) {
    let written = min(atomicLoad(&surfaceCount), se.counts.x);
    surfaceDrawArgs[0] = 6u;
    surfaceDrawArgs[1] = written;
    surfaceDrawArgs[2] = 0u;
    surfaceDrawArgs[3] = 0u;
  }
}

fn emitTreeCanopy(treeIdx: u32, arch: u32, isLod0Pass: bool) {
  if (arch >= TREE_ARCHETYPE_COUNT || treeIdx >= TREE_MAX_PER_ARCH || se.camMeta.x < 0.5 || se.camMeta.z > 0.5) {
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

  let treeH = inst.posAndHeight.w;
  let treeW = treeH * inst.scaleYawTintAlive.x;
  let baseRel = vec3<f32>(inst.posAndHeight.x, inst.posAndHeight.y, -inst.posAndHeight.z) + u.tileRelCam.xyz;
  let camDist = length(baseRel);
  let lodScale = max(0.35, se.env.w);
  let lod0End = 110.0 * lodScale;
  let lod1End = 360.0 * lodScale;

  if (isLod0Pass && camDist >= lod0End) {
    return;
  }
  if (!isLod0Pass && (camDist < lod0End || camDist >= lod1End)) {
    return;
  }

  // Frustum cull crowns outside camera cone (always keep trees within 28 m so overhead boughs stay full).
  let crownRel = baseRel + vec3<f32>(0.0, treeH * 0.65, 0.0);
  if (camDist > 28.0) {
    let clip = u.viewProj * vec4<f32>(crownRel, 1.0);
    if (clip.w <= 0.5) {
      return;
    }
    let ndc = clip.xy / clip.w;
    if (abs(ndc.x) > 1.48 || abs(ndc.y) > 1.48) {
      return;
    }
  }

  let puffCount = select(max(12u, se.treeCfg.y), max(36u, se.treeCfg.x), isLod0Pass);
  let capLimit = select(se.counts.x, min(se.counts.x, se.counts.y), isLod0Pass);
  if (capLimit == 0u) {
    return;
  }
  let baseSlot = atomicAdd(&surfaceCount, puffCount);
  if (baseSlot >= capLimit) {
    return;
  }
  let writeCount = min(puffCount, capLimit - baseSlot);

  let biome = arch / 3u;
  let variant = arch % 3u;
  let yaw = inst.scaleYawTintAlive.y;
  let cy = cos(yaw);
  let sy = sin(yaw);
  let tint = inst.scaleYawTintAlive.z;
  let baseLeafCol = biomeLeafAlbedo(biome, tint);
  let anchorPos = vec3<f32>(inst.posAndHeight.x, inst.posAndHeight.y, -inst.posAndHeight.z);

  let swayAmp = clamp(u.cameraMeta.y, 0.0, 1.0) * 0.038 * select(1.0, 0.25, biome == 4u);
  let swayPh = tint * 12.56637;
  let gust = sin(se.env.y * 1.35 + swayPh) + 0.38 * cos(se.env.y * 2.65 + swayPh * 1.7);
  let gustZ = cos(se.env.y * 1.10 + swayPh * 0.8) * 0.45;
  let sizeMul = clamp(se.env.z, 0.5, 1.8) * select(1.55, 0.94, isLod0Pass);
  let crownCenter = vec3<f32>(0.0, select(0.68, 0.36, biome == 4u), 0.0);

  for (var i: u32 = 0u; i < writeCount; i = i + 1u) {
    let h = splatHash3(arch * 196613u + treeIdx * 4099u + i * 257u + 31u);
    let bAnchor = sampleTreeBranchAnchor(biome, variant, i, puffCount, h);
    let lp = vec3<f32>(bAnchor.x * treeW, bAnchor.y * treeH, bAnchor.z * treeW);
    let swayed = lp + vec3<f32>(gust * swayAmp * lp.y, 0.0, gustZ * swayAmp * lp.y);
    let rotOffset = rotY(swayed, cy, sy);
    let outPos = anchorPos + rotOffset;

    let outDir = normalize(bAnchor.xyz - crownCenter + vec3<f32>(0.0, 0.18, 0.0));
    let crownN = rotY(outDir, cy, sy);
    let rad = clamp(bAnchor.w * max(treeW, treeH * 0.72) * sizeMul * (0.78 + h.z * 0.44), 0.24, select(1.95, 0.98, isLod0Pass));
    let hAO = clamp(0.46 + (bAnchor.y - 0.18) * 0.76, 0.42, 1.0);
    let leafTint = baseLeafCol * mix(vec3<f32>(0.86, 0.96, 0.84), vec3<f32>(1.14, 1.06, 0.78), h.x);
    let aspect = 1.05 + h.y * 0.36;

    surfaceSplatsOut[baseSlot + i] = packSurfaceSplat(
      outPos,
      rad,
      crownN,
      vec3<f32>(cos(h.x * 6.28318), 0.0, sin(h.x * 6.28318)),
      aspect,
      leafTint,
      1.0,
      0.72,
      1u,
      hAO,
      0.78,
      h.x
    );
  }
}

@compute @workgroup_size(64, 1, 1)
fn cs_emit_lod0_canopy_splats(@builtin(global_invocation_id) gid: vec3<u32>) {
  emitTreeCanopy(gid.x, gid.y, true);
}

@compute @workgroup_size(64, 1, 1)
fn cs_emit_lod1_canopy_splats(@builtin(global_invocation_id) gid: vec3<u32>) {
  emitTreeCanopy(gid.x, gid.y, false);
}

// ── Render Bindings (distinct binding 7 for zero collision with emit pass) ───
@group(0) @binding(7) var<storage, read> surfaceSplatsIn: array<SurfaceSplat>;

struct SurfaceVSOut {
  @builtin(position) pos: vec4<f32>,
  @location(0) quad: vec2<f32>,
  @location(1) relPos: vec3<f32>,
  @location(2) normalLocal: vec3<f32>,
  @location(3) colorRough: vec4<f32>, // .rgb = albedo, .w = roughness
  @location(4) splatInfo: vec4<f32>,  // .x = kind (0/1/2), .y = ao, .z = sssOrSpec, .w = seed
};

@vertex
fn vs_surface_splat(
  @builtin(vertex_index) vid: u32,
  @builtin(instance_index) instIdx: u32
) -> SurfaceVSOut {
  var corners = array<vec2<f32>, 6>(
    vec2<f32>(-1.0, -1.0),
    vec2<f32>( 1.0, -1.0),
    vec2<f32>( 1.0,  1.0),
    vec2<f32>(-1.0, -1.0),
    vec2<f32>( 1.0,  1.0),
    vec2<f32>(-1.0,  1.0)
  );
  let q = corners[vid];
  let sp = surfaceSplatsIn[instIdx];
  let rad = sp.posAndRad.w;
  var out: SurfaceVSOut;
  if (rad <= 0.005) {
    out.pos = vec4<f32>(2.0, 2.0, -1.0, 1.0);
    out.quad = q;
    out.relPos = vec3<f32>(0.0);
    out.normalLocal = vec3<f32>(0.0, 1.0, 0.0);
    out.colorRough = vec4<f32>(0.0);
    out.splatInfo = vec4<f32>(0.0);
    return out;
  }

  let na = unpack4x8snorm(sp.packed.x);
  let ts = unpack4x8snorm(sp.packed.y);
  let col = unpack4x8unorm(sp.packed.z);
  let m = unpack4x8unorm(sp.packed.w);

  let N = normalize(na.xyz);
  let aspect = clamp(na.w + 1.5, 0.5, 2.5);
  let seed01 = ts.w * 0.5 + 0.5;
  let kindF = round(m.y * 255.0);
  let isFoliage = abs(kindF - 1.0) < 0.25;
  let isGrass = kindF > 1.5;

  let centerRel = sp.posAndRad.xyz + u.tileRelCam.xyz;
  var worldPos = centerRel;

  if (isFoliage) {
    let fwd = normalize(centerRel);
    var r0 = cross(fwd, vec3<f32>(0.0, 1.0, 0.0));
    r0 = select(normalize(r0), vec3<f32>(1.0, 0.0, 0.0), dot(r0, r0) < 1e-4);
    let u0 = normalize(cross(r0, fwd));
    let ang = seed01 * 6.2831853;
    let ca = cos(ang);
    let sa = sin(ang);
    let rq = vec2<f32>(q.x * ca - q.y * sa, q.x * sa + q.y * ca);
    let hw = rad * sqrt(aspect);
    let hh = rad / sqrt(aspect);
    worldPos = centerRel + r0 * (rq.x * hw) + u0 * (rq.y * hh);
  } else if (isGrass) {
    let fwd = normalize(centerRel);
    var r0 = cross(fwd, vec3<f32>(0.0, 1.0, 0.0));
    r0 = select(normalize(r0), vec3<f32>(1.0, 0.0, 0.0), dot(r0, r0) < 1e-4);
    let h01 = q.y * 0.5 + 0.5;
    let wind = sin(u.cameraMeta.w * 1.9 + seed01 * 12.566) * 0.16 * h01 * h01 * rad;
    worldPos = centerRel + r0 * (q.x * rad * 0.65 + wind) + vec3<f32>(0.0, h01 * rad * 1.75, 0.0);
  } else {
    // True 2DGS tangent-plane terrain surfel oriented perpendicular to surface normal N.
    var T = normalize(ts.xyz - N * dot(ts.xyz, N));
    if (dot(T, T) < 1e-4) {
      let refV = select(vec3<f32>(1.0, 0.0, 0.0), vec3<f32>(0.0, 0.0, 1.0), abs(N.x) > 0.8);
      T = normalize(cross(refV, N));
    }
    let B = normalize(cross(N, T));
    let hw = rad * sqrt(aspect);
    let hh = rad / sqrt(aspect);
    worldPos = centerRel + N * 0.015 + T * (q.x * hw) + B * (q.y * hh);
  }

  out.pos = u.viewProj * vec4<f32>(worldPos, 1.0);
  out.quad = q;
  out.relPos = worldPos;
  out.normalLocal = N;
  out.colorRough = vec4<f32>(col.rgb, m.x);
  out.splatInfo = vec4<f32>(kindF, m.z, m.w, seed01);
  return out;
}

@fragment
fn fs_surface_splat(in: SurfaceVSOut) -> @location(0) vec4<f32> {
  let kindF = in.splatInfo.x;
  let ao = in.splatInfo.y;
  let sssOrSpec = in.splatInfo.z;
  let seed01 = in.splatInfo.w;
  let r2 = dot(in.quad, in.quad);
  let L = normalize(u.sunDir.xyz);
  let V = normalize(-in.relPos);
  let N = normalize(in.normalLocal);
  let camDist = length(in.relPos);
  let dayFactor = smoothstep(-0.14, 0.28, L.y);
  let atmo = clamp(u.cameraMeta.y, 0.0, 1.0);
  let starTint = mix(vec3<f32>(1.0), u.starColor.rgb, 0.34);
  let skyAmbient = mix(vec3<f32>(0.08, 0.10, 0.14), mix(u.skyHorizon.rgb, u.atmo.rgb, 0.34), dayFactor * atmo);

  var lit = vec3<f32>(0.0);
  if (kindF > 1.5) {
    // Upright 3D grass / moss tuft blade silhouette
    let h01 = in.quad.y * 0.5 + 0.5;
    let blade = 1.0 - abs(in.quad.x) / max(0.08, 1.0 - h01 * 0.82);
    let serrate = 0.85 + 0.15 * sin(in.quad.x * 11.0 + seed01 * 6.283);
    if (blade * serrate < 0.30) {
      discard;
    }
    let rootAO = mix(0.45, 1.08, h01);
    let ndl = max(0.0, dot(N, L));
    let sss = pow(max(0.0, dot(V, -L)), 2.5) * 0.36 * dayFactor * h01;
    lit = in.colorRough.rgb * rootAO * (skyAmbient * 0.48 + starTint * (ndl * 0.95 + 0.34)) + in.colorRough.rgb * starTint * sss;
  } else if (kindF > 0.5) {
    // Crisp 5-lobe botanical micro-leaf cluster splat (Reverse-Z Early-Z intact!)
    let ang = atan2(in.quad.y, in.quad.x);
    let lobe = 0.78 + 0.22 * sin(ang * 5.0 + seed01 * 18.84) * cos(r2 * 5.5);
    let leafAlpha = exp(-r2 * 3.25) * lobe;
    if (leafAlpha < 0.28) {
      discard;
    }
    let ndl = max(0.0, dot(N, L));
    let wrap = max(0.0, (dot(N, L) + 0.46) / 1.46) * 0.42;
    let sss = pow(max(0.0, dot(V, -L)), 3.0) * 0.46 * sssOrSpec * dayFactor;
    let shade = ao * clamp(0.86 + in.quad.y * 0.18 + (1.0 - r2) * 0.12, 0.56, 1.18);
    lit = in.colorRough.rgb * shade * (skyAmbient * 0.46 + starTint * (ndl * 1.12 + wrap)) +
          in.colorRough.rgb * starTint * vec3<f32>(1.24, 1.36, 0.62) * sss;
  } else {
    // Oriented 2DGS planetary terrain surfel (land/cliff/sand/snow/seabed)
    if (r2 > 1.0) {
      discard;
    }
    let g = exp(-r2 * 2.25);
    if (g < 0.16) {
      discard;
    }
    let ndl = max(0.0, dot(N, L));
    let H = normalize(L + V);
    let rough = in.colorRough.w;
    let shininess = mix(64.0, 6.0, rough);
    let spec = pow(max(0.0, dot(N, H)), shininess) * sssOrSpec * ndl * dayFactor;
    let rimMicro = mix(0.92, 1.05, 1.0 - r2);
    lit = in.colorRough.rgb * rimMicro * ao * (skyAmbient * (0.42 + 0.26 * max(0.0, N.y)) + starTint * (ndl * 1.18 + 0.06)) +
          starTint * spec;
  }

  lit = lit / (vec3<f32>(0.88) + lit * 0.30);
  let pressureBar = max(0.0, u.cameraMeta.z);
  let fogDensity = smoothstep(0.005, 0.12, pressureBar) * clamp(atmo * 0.92 + clamp(log2(1.0 + pressureBar) * 0.22, 0.0, 0.55), 0.0, 0.98);
  let expFogT = clamp((1.0 - exp(-camDist * (2.6 / max(u.extra.x, 1200.0)))) * fogDensity, 0.0, 0.96);
  let atmoFogColor = mix(vec3<f32>(0.02, 0.032, 0.064), u.skyHorizon.rgb, dayFactor) * (0.35 + 0.65 * dayFactor);
  lit = mix(lit, atmoFogColor, expFogT);

  return vec4<f32>(lit, 1.0);
}
