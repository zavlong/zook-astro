// Zook Astro — Real-Time 4-Layer Volumetric Canopy Shadow Map Compute Shaders (WGSL)
//
// Adapted from Gaussian-Splat-Lite (`wind-maple/shadows.js`, Apache-2.0 License):
//   - Sun-sheared 512x512x4 fixed-point atomic optical density grid (4 MiB)
//   - `cs_clear_shadow`: zeroes the 512x512x4 atomic density buffer
//   - `cs_splat_tree_shadows`: splats biome-accurate crown lobes & trunks (<= 105 m)
//   - `cs_splat_shrub_shadows`: splats understory shrub & fern domes (<= 90 m)
//   - `cs_resolve_shadow`: 3x3 soft Gaussian blur + top-down cumulative sum
//       b3 = d3, b2 = d2+d3, b1 = d1+d2+d3, b0 = d0+d1+d2+d3
//       -> writes exp(-cumulative * 3.4) into rgba16float `canopyShadowOut`.

struct ShadowUniforms {
  originSpan: vec4<f32>, // .x = originEast, .y = originNorth, .z = spanM (192.0), .w = invSunY
  sunDirInfo: vec4<f32>, // .xyz = sunDirLocal, .w = floraActive (1.0 or 0.0)
  gridCfg: vec4<f32>,    // .x = invSpanM, .y = texelSizeM, .z = attenK (3.4), .w = 0.0
};

struct ShadowPropInstance {
  posAndHeight: vec4<f32>,      // .x = eastM, .y = groundHeightM, .z = northM, .w = heightM
  scaleYawTintAlive: vec4<f32>, // .x = widthScale, .y = yawRad, .z = tint, .w = id + 1 (0 = dead)
};

const SH_RES: u32 = 512u;
const SH_RES_I: i32 = 512;
const SH_LAYER_STRIDE: u32 = 262144u; // 512 * 512
const SH_TOTAL_CELLS: u32 = 1048576u; // 512 * 512 * 4
const SH_FIXED_SCALE: f32 = 1024.0;
const SH_INV_FIXED: f32 = 0.0009765625;
const SH_TREE_ARCH_COUNT: u32 = 15u;
const SH_TREE_MAX_PER_ARCH: u32 = 8192u;
const SH_SHRUB_VAR_COUNT: u32 = 6u;
const SH_SHRUB_MAX_PER_VAR: u32 = 4096u;

@group(0) @binding(0) var<uniform> shU: ShadowUniforms;
@group(0) @binding(1) var<storage, read_write> densityRW: array<atomic<u32>>;
@group(0) @binding(2) var<storage, read> propInstances: array<ShadowPropInstance>;
@group(0) @binding(3) var<storage, read> propIndirectArgs: array<u32>;
@group(0) @binding(4) var<storage, read> densityRO: array<u32>;
@group(0) @binding(5) var canopyShadowOut: texture_storage_2d<rgba16float, write>;

fn shHash1(n: u32) -> f32 {
  var x = n;
  x = ((x >> 16u) ^ x) * 0x45d9f3bu;
  x = ((x >> 16u) ^ x) * 0x45d9f3bu;
  x = (x >> 16u) ^ x;
  return f32(x & 0x00ffffffu) / 16777216.0;
}

fn shLayerWeights(heightM: f32) -> vec4<f32> {
  if (heightM < 3.0) {
    return vec4<f32>(1.0, 0.0, 0.0, 0.0);
  }
  if (heightM < 8.0) {
    let t = clamp((heightM - 3.0) / 5.0, 0.0, 1.0);
    return vec4<f32>(1.0 - t, t, 0.0, 0.0);
  }
  if (heightM < 15.0) {
    let t = clamp((heightM - 8.0) / 7.0, 0.0, 1.0);
    return vec4<f32>(0.0, 1.0 - t, t, 0.0);
  }
  let t = clamp((heightM - 15.0) / 6.0, 0.0, 1.0);
  return vec4<f32>(0.0, 0.0, 1.0 - t, t);
}

fn shSplatDisc(centerEN: vec2<f32>, heightM: f32, radiusM: f32, opacity: f32) {
  let sunSlope = vec2<f32>(shU.sunDirInfo.x, -shU.sunDirInfo.z) * shU.originSpan.w;
  let shearedEN = centerEN - sunSlope * clamp(heightM, 0.0, 26.0);
  let suv = (shearedEN - shU.originSpan.xy) * shU.gridCfg.x + 0.5;
  if (suv.x < -0.06 || suv.x > 1.06 || suv.y < -0.06 || suv.y > 1.06) {
    return;
  }

  let radPx = clamp(radiusM / max(shU.gridCfg.y, 0.05), 0.75, 14.0);
  let invRadSq = 1.0 / (radPx * radPx);
  let cx = suv.x * f32(SH_RES) - 0.5;
  let cy = suv.y * f32(SH_RES) - 0.5;
  let rInt = i32(ceil(radPx));
  let minX = max(0, i32(floor(cx)) - rInt);
  let maxX = min(SH_RES_I - 1, i32(ceil(cx)) + rInt);
  let minY = max(0, i32(floor(cy)) - rInt);
  let maxY = min(SH_RES_I - 1, i32(ceil(cy)) + rInt);
  if (minX > maxX || minY > maxY) {
    return;
  }

  let lw = shLayerWeights(heightM) * (opacity * SH_FIXED_SCALE);
  let hasL0 = lw.x >= 0.5;
  let hasL1 = lw.y >= 0.5;
  let hasL2 = lw.z >= 0.5;
  let hasL3 = lw.w >= 0.5;

  for (var ty: i32 = minY; ty <= maxY; ty = ty + 1) {
    let dy = f32(ty) - cy;
    let dy2 = dy * dy;
    let rowOff = u32(ty) * SH_RES;
    for (var tx: i32 = minX; tx <= maxX; tx = tx + 1) {
      let dx = f32(tx) - cx;
      let r2 = (dx * dx + dy2) * invRadSq;
      if (r2 >= 1.0) {
        continue;
      }
      let falloff = (1.0 - r2) * (1.0 - r2);
      let cellIdx = rowOff + u32(tx);
      if (hasL0) {
        let q0 = u32(falloff * lw.x + 0.5);
        if (q0 > 0u) { atomicAdd(&densityRW[cellIdx], q0); }
      }
      if (hasL1) {
        let q1 = u32(falloff * lw.y + 0.5);
        if (q1 > 0u) { atomicAdd(&densityRW[SH_LAYER_STRIDE + cellIdx], q1); }
      }
      if (hasL2) {
        let q2 = u32(falloff * lw.z + 0.5);
        if (q2 > 0u) { atomicAdd(&densityRW[SH_LAYER_STRIDE * 2u + cellIdx], q2); }
      }
      if (hasL3) {
        let q3 = u32(falloff * lw.w + 0.5);
        if (q3 > 0u) { atomicAdd(&densityRW[SH_LAYER_STRIDE * 3u + cellIdx], q3); }
      }
    }
  }
}

@compute @workgroup_size(256, 1, 1)
fn cs_clear_shadow(@builtin(global_invocation_id) gid: vec3<u32>) {
  let idx = gid.x;
  if (idx >= SH_TOTAL_CELLS) {
    return;
  }
  atomicStore(&densityRW[idx], 0u);
}

@compute @workgroup_size(64, 1, 1)
fn cs_splat_tree_shadows(@builtin(global_invocation_id) gid: vec3<u32>) {
  let treeIdx = gid.x;
  let arch = gid.y;
  if (arch >= SH_TREE_ARCH_COUNT || treeIdx >= SH_TREE_MAX_PER_ARCH) {
    return;
  }
  if (shU.sunDirInfo.w < 0.5 || shU.sunDirInfo.y <= -0.02) {
    return;
  }
  let lod0 = min(propIndirectArgs[arch * 5u + 1u], SH_TREE_MAX_PER_ARCH);
  let lod1 = min(propIndirectArgs[(SH_TREE_ARCH_COUNT + arch) * 5u + 1u], SH_TREE_MAX_PER_ARCH);
  let lod2 = min(propIndirectArgs[(SH_TREE_ARCH_COUNT * 2u + arch) * 5u + 1u], SH_TREE_MAX_PER_ARCH);
  if (treeIdx >= max(lod0, max(lod1, lod2))) {
    return;
  }

  let inst = propInstances[arch * SH_TREE_MAX_PER_ARCH + treeIdx];
  if (inst.scaleYawTintAlive.w < 0.5) {
    return;
  }

  let treeEN = vec2<f32>(inst.posAndHeight.x, inst.posAndHeight.z);
  if (length(treeEN - shU.originSpan.xy) > 105.0) {
    return;
  }

  let treeH = max(inst.posAndHeight.w, 1.5);
  let treeW = max(treeH * inst.scaleYawTintAlive.x, 1.0);
  let yaw = inst.scaleYawTintAlive.y;
  let biome = arch / 3u;
  let seed = arch * 131071u + treeIdx * 4099u;

  // Trunk base contact occlusion
  shSplatDisc(treeEN, treeH * 0.16, clamp(treeW * 0.13, 0.35, 1.35), 0.36);

  if (biome == 0u) {
    // Conifer: 4 tapering stacked needle tiers
    for (var ti: u32 = 0u; ti < 4u; ti = ti + 1u) {
      let frac = 0.28 + f32(ti) * 0.20;
      let rTier = treeW * mix(0.38, 0.14, f32(ti) / 3.0);
      let jAng = yaw + f32(ti) * 1.9;
      let jOff = vec2<f32>(cos(jAng), sin(jAng)) * (rTier * 0.14);
      shSplatDisc(treeEN + jOff, treeH * frac, rTier, 0.26);
    }
    return;
  }

  if (biome == 3u) {
    // Savanna acacia: broad flat high parasol with dappled radial lobes
    shSplatDisc(treeEN, treeH * 0.84, treeW * 0.32, 0.22);
    for (var li: u32 = 0u; li < 4u; li = li + 1u) {
      let a = yaw + (f32(li) / 4.0) * 6.2831853 + shHash1(seed + li * 17u) * 0.45;
      let reach = treeW * (0.28 + shHash1(seed + li * 31u) * 0.10);
      let lobeEN = treeEN + vec2<f32>(cos(a), -sin(a)) * reach;
      shSplatDisc(lobeEN, treeH * (0.78 + f32(li % 2u) * 0.06), treeW * 0.26, 0.20);
    }
    return;
  }

  if (biome == 4u) {
    // Arid chaparral / desert scrub tree: lower multi-stem lobes
    shSplatDisc(treeEN, treeH * 0.56, treeW * 0.28, 0.24);
    for (var li: u32 = 0u; li < 3u; li = li + 1u) {
      let a = yaw + (f32(li) / 3.0) * 6.2831853;
      let lobeEN = treeEN + vec2<f32>(cos(a), -sin(a)) * (treeW * 0.20);
      shSplatDisc(lobeEN, treeH * 0.44, treeW * 0.22, 0.20);
    }
    return;
  }

  // Biomes 1 & 2 (Temperate maple/oak & Tropical canopy): dome apex + 4 dappled outer lobes
  shSplatDisc(treeEN, treeH * 0.80, treeW * 0.30, 0.28);
  for (var li: u32 = 0u; li < 4u; li = li + 1u) {
    let a = yaw + (f32(li) / 4.0) * 6.2831853 + shHash1(seed + li * 23u) * 0.5;
    let reach = treeW * (0.22 + shHash1(seed + li * 47u) * 0.10);
    let lobeEN = treeEN + vec2<f32>(cos(a), -sin(a)) * reach;
    let lobeH = treeH * (0.58 + f32(li % 2u) * 0.14);
    shSplatDisc(lobeEN, lobeH, treeW * 0.24, 0.24);
  }
}

@compute @workgroup_size(64, 1, 1)
fn cs_splat_shrub_shadows(@builtin(global_invocation_id) gid: vec3<u32>) {
  let shrubIdx = gid.x;
  let varId = gid.y;
  if (varId >= SH_SHRUB_VAR_COUNT || shrubIdx >= SH_SHRUB_MAX_PER_VAR) {
    return;
  }
  if (shU.sunDirInfo.w < 0.5 || shU.sunDirInfo.y <= -0.02) {
    return;
  }
  let lod0 = min(propIndirectArgs[varId * 5u + 1u], SH_SHRUB_MAX_PER_VAR);
  let lod1 = min(propIndirectArgs[(SH_SHRUB_VAR_COUNT + varId) * 5u + 1u], SH_SHRUB_MAX_PER_VAR);
  if (shrubIdx >= max(lod0, lod1)) {
    return;
  }

  let inst = propInstances[varId * SH_SHRUB_MAX_PER_VAR + shrubIdx];
  if (inst.scaleYawTintAlive.w < 0.5) {
    return;
  }

  let shrubEN = vec2<f32>(inst.posAndHeight.x, inst.posAndHeight.z);
  if (length(shrubEN - shU.originSpan.xy) > 90.0) {
    return;
  }

  let shrubH = max(inst.posAndHeight.w, 0.35);
  let shrubW = max(shrubH * inst.scaleYawTintAlive.x, 0.45);
  shSplatDisc(shrubEN, shrubH * 0.52, clamp(shrubW * 0.46, 0.45, 2.5), 0.24);
}

fn shReadBlurredLayer(cx: i32, cy: i32, layerOff: u32) -> f32 {
  var sum: f32 = 0.0;
  for (var oy: i32 = -1; oy <= 1; oy = oy + 1) {
    let sy = u32(clamp(cy + oy, 0, SH_RES_I - 1));
    let wy = select(1.0, 2.0, oy == 0);
    let rowBase = layerOff + sy * SH_RES;
    for (var ox: i32 = -1; ox <= 1; ox = ox + 1) {
      let sx = u32(clamp(cx + ox, 0, SH_RES_I - 1));
      let wx = select(1.0, 2.0, ox == 0);
      sum = sum + f32(densityRO[rowBase + sx]) * (wx * wy);
    }
  }
  return (sum * 0.0625) * SH_INV_FIXED;
}

@compute @workgroup_size(8, 8, 1)
fn cs_resolve_shadow(@builtin(global_invocation_id) gid: vec3<u32>) {
  if (gid.x >= SH_RES || gid.y >= SH_RES) {
    return;
  }
  let cx = i32(gid.x);
  let cy = i32(gid.y);

  let d0 = shReadBlurredLayer(cx, cy, 0u);
  let d1 = shReadBlurredLayer(cx, cy, SH_LAYER_STRIDE);
  let d2 = shReadBlurredLayer(cx, cy, SH_LAYER_STRIDE * 2u);
  let d3 = shReadBlurredLayer(cx, cy, SH_LAYER_STRIDE * 3u);

  // Top-down cumulative optical depth across height strata:
  // b3 = d3 (15m), b2 = d2+d3 (8m), b1 = d1+d2+d3 (3m), b0 = d0+d1+d2+d3 (0m ground)
  let b3 = d3;
  let b2 = d2 + b3;
  let b1 = d1 + b2;
  let b0 = d0 + b1;

  let k = shU.gridCfg.z;
  let trans = vec4<f32>(
    exp(-b0 * k),
    exp(-b1 * k),
    exp(-b2 * k),
    exp(-b3 * k)
  );
  textureStore(canopyShadowOut, vec2<i32>(cx, cy), trans);
}
