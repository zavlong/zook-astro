// Zook Astro — Procedural 3DGS Hero Tree Bark, Roots, Limbs, Twigs & Vines Emitter (WGSL)
//
// Portions adapted from Gaussian-Splat-Lite (`wind-maple`, Apache-2.0):
// sinuous tapered spline trunks, flared root buttresses, sky-facing bark ridge highlights,
// branching secondary limbs/twigs, and hanging tropical liana vine splats synchronized
// identically with `terrainCanopySurfels.wgsl`.
//
// Concatenated after `samplePlanet.wgsl` + `planetCellNoise.wgsl`.
// Reuses `canopyEmitBGL` (`bindings 0..6`, 5 storage buffers, <= 7 storage buffers/stage).

struct TerrainUniforms {
  viewProj: mat4x4<f32>, planet: PlanetParams, anchorDir: vec4<f32>, east: vec4<f32>, north: vec4<f32>,
  cameraMeta: vec4<f32>, sunDir: vec4<f32>, flags: vec4<f32>, oceanDeep: vec4<f32>, oceanShallow: vec4<f32>,
  landLow: vec4<f32>, landHigh: vec4<f32>, flora: vec4<f32>, ice: vec4<f32>, atmo: vec4<f32>,
  starColor: vec4<f32>, skyHorizon: vec4<f32>, extra: vec4<f32>, anchorCell: vec4<i32>, anchorFrac: vec4<f32>,
  tileRelCam: vec4<f32>, colonyMeta: vec4<f32>, colonyColor: vec4<f32>, colonyStyle: vec4<f32>,
};
struct TreeInstance { posAndHeight: vec4<f32>, scaleYawTintAlive: vec4<f32>, };
struct SplatAttr { scaleAlpha: vec4<f32>, quatColor: vec4<u32>, };
struct SplatEmitUniforms {
  counts: vec4<u32>, treeCfg: vec4<u32>, env: vec4<f32>, camMeta: vec4<f32>, windMeta: vec4<f32>,
  gustTimes: vec4<f32>, cloudColor: vec4<f32>, wake0: vec4<f32>, wake1: vec4<f32>, wake2: vec4<f32>,
  extraCounts: vec4<u32>,
};

const HW_ARCHETYPE_COUNT: u32 = 15u;
const HW_MAX_PER_ARCH: u32 = 8192u;
const HW_WOOD_SHAPE: f32 = 0.18;

@group(0) @binding(0) var<uniform> u: TerrainUniforms;
@group(0) @binding(1) var<uniform> se: SplatEmitUniforms;
@group(0) @binding(2) var<storage, read> treeInstances: array<TreeInstance>;
@group(0) @binding(3) var<storage, read> treeIndirectArgs: array<u32>;
@group(0) @binding(4) var<storage, read_write> splatPosShape: array<vec4<f32>>;
@group(0) @binding(5) var<storage, read_write> splatAttrs: array<SplatAttr>;
@group(0) @binding(6) var<storage, read_write> emittedCount: atomic<u32>;

struct HwTreeCtx {
  anchorPos: vec3<f32>, treeW: f32, treeH: f32, cy: f32, sy: f32,
  gustX: f32, gustZ: f32, swayScale: f32, aaFloor: f32, sizeMul: f32,
  barkCol: vec3<f32>, ridgeCol: vec3<f32>, twigCol: vec3<f32>,
  L: vec3<f32>, skyAmbient: vec3<f32>, starTint: vec3<f32>, atmoFogColor: vec3<f32>,
  expFogT: f32, endSlot: u32, seed: u32,
};

fn hwHash1(n: u32) -> f32 {
  var x = n;
  x = ((x >> 16u) ^ x) * 0x45d9f3bu;
  x = ((x >> 16u) ^ x) * 0x45d9f3bu;
  x = (x >> 16u) ^ x;
  return f32(x & 0x00ffffffu) / 16777216.0;
}

fn hwRotY(p: vec3<f32>, cy: f32, sy: f32) -> vec3<f32> {
  return vec3<f32>(p.x * cy - p.z * sy, p.y, p.x * sy + p.z * cy);
}

fn hwQuatFromBasis(c0: vec3<f32>, c1: vec3<f32>, c2: vec3<f32>) -> vec4<f32> {
  let tr = c0.x + c1.y + c2.z;
  var q: vec4<f32>;
  if (tr > 0.0) {
    let s = sqrt(max(1e-8, tr + 1.0)) * 2.0;
    q = vec4<f32>((c1.z - c2.y) / s, (c2.x - c0.z) / s, (c0.y - c1.x) / s, 0.25 * s);
  } else if (c0.x > c1.y && c0.x > c2.z) {
    let s = sqrt(max(1e-8, 1.0 + c0.x - c1.y - c2.z)) * 2.0;
    q = vec4<f32>(0.25 * s, (c1.x + c0.y) / s, (c2.x + c0.z) / s, (c1.z - c2.y) / s);
  } else if (c1.y > c2.z) {
    let s = sqrt(max(1e-8, 1.0 + c1.y - c0.x - c2.z)) * 2.0;
    q = vec4<f32>((c1.x + c0.y) / s, 0.25 * s, (c2.y + c1.z) / s, (c2.x - c0.z) / s);
  } else {
    let s = sqrt(max(1e-8, 1.0 + c2.z - c0.x - c1.y)) * 2.0;
    q = vec4<f32>((c2.x + c0.z) / s, (c2.y + c1.z) / s, 0.25 * s, (c0.y - c1.x) / s);
  }
  return normalize(q);
}

fn hwEvalGustWave(posEN: vec2<f32>, timeSec: f32) -> f32 {
  let ang = hwHash1(u.planet.planetSeed + 4127u) * 6.2831853;
  let wDir = vec2<f32>(cos(ang), sin(ang));
  let alongCam = dot(posEN - vec2<f32>(-u.tileRelCam.x, u.tileRelCam.z), wDir);
  var imp: f32 = 0.0;
  let gt = se.gustTimes;
  for (var k: u32 = 0u; k < 4u; k = k + 1u) {
    let tTrig = select(select(select(gt.x, gt.y, k == 1u), gt.z, k == 2u), gt.w, k == 3u);
    let dt = timeSec - tTrig;
    if (dt > 0.0 && dt < 12.0) {
      let dFront = alongCam - (dt * 19.0 - 28.0);
      imp = imp + exp(-dFront * dFront * 0.0065) * exp(-dt * 0.22) * 1.35;
    }
  }
  return imp;
}

fn hwUnitToWorld(ctx: HwTreeCtx, uPos: vec3<f32>) -> vec3<f32> {
  let lp = vec3<f32>(uPos.x * ctx.treeW, uPos.y * ctx.treeH, uPos.z * ctx.treeW);
  let hSway = max(0.0, lp.y);
  let swayed = lp + vec3<f32>(ctx.gustX * ctx.swayScale * hSway, 0.0, ctx.gustZ * ctx.swayScale * hSway);
  return ctx.anchorPos + hwRotY(swayed, ctx.cy, ctx.sy);
}

fn hwWriteWoodSplat(
  ctx: HwTreeCtx, cursor: ptr<function, u32>, pA: vec3<f32>, pB: vec3<f32>,
  radM: f32, colIn: vec3<f32>, ao: f32, alpha: f32, isRidge: bool
) {
  let slot = *cursor;
  if (slot >= ctx.endSlot) { return; }
  *cursor = slot + 1u;

  let diff = pB - pA;
  let segLen = max(length(diff), 0.02);
  let axisX = diff / segLen;
  let refV = select(vec3<f32>(1.0, 0.0, 0.0), vec3<f32>(0.0, 1.0, 0.0), abs(axisX.y) < 0.88);
  let axisY = normalize(cross(refV, axisX));
  let axisZ = normalize(cross(axisX, axisY));
  let q = hwQuatFromBasis(axisX, axisY, axisZ);

  var midPos = (pA + pB) * 0.5;
  let nrm = normalize(select(
    vec3<f32>(axisY.x * 0.35 + ctx.L.x * 0.45, 0.55 + abs(axisZ.y) * 0.35, axisY.z * 0.35 + ctx.L.z * 0.45),
    normalize(ctx.L * 0.65 + vec3<f32>(0.0, 0.75, 0.0)),
    isRidge
  ));
  if (isRidge) { midPos = midPos + nrm * (radM * 0.52); }

  let sx = max(segLen * 0.66, ctx.aaFloor * 1.1);
  let rScale = max(radM * ctx.sizeMul, ctx.aaFloor * 0.92);
  let scaleV = select(vec3<f32>(sx, rScale, rScale), vec3<f32>(sx * 0.92, rScale * 0.42, rScale * 0.28), isRidge);

  let ndl = max(0.0, dot(nrm, ctx.L));
  let wrap = max(0.0, (dot(nrm, ctx.L) + 0.38) / 1.38) * 0.28;
  let skyTop = smoothstep(-0.2, 0.85, nrm.y);
  var lit = colIn * ao * (ctx.skyAmbient * (0.38 + 0.36 * skyTop) + ctx.starTint * (ndl * 1.12 + wrap));
  lit = clamp(mix(lit / (vec3<f32>(0.88) + lit * 0.30), ctx.atmoFogColor, ctx.expFogT), vec3<f32>(0.0), vec3<f32>(16.0));

  splatPosShape[slot] = vec4<f32>(midPos, HW_WOOD_SHAPE);
  splatAttrs[slot] = SplatAttr(
    vec4<f32>(scaleV, clamp(alpha, 0.0, 1.0)),
    vec4<u32>(pack2x16float(q.xy), pack2x16float(q.zw), pack2x16float(lit.rg), pack2x16float(vec2<f32>(lit.b, 0.0)))
  );
}

fn hwQuadBez(p0: vec3<f32>, p1: vec3<f32>, p2: vec3<f32>, t: f32) -> vec3<f32> {
  let u1 = 1.0 - t;
  return p0 * (u1 * u1) + p1 * (2.0 * u1 * t) + p2 * (t * t);
}

fn hwEmitCurve(
  ctx: HwTreeCtx, cursor: ptr<function, u32>, u0: vec3<f32>, u1: vec3<f32>, u2: vec3<f32>,
  r0M: f32, r1M: f32, segs: u32, colA: vec3<f32>, colB: vec3<f32>, ao0: f32, ao1: f32, addRidges: bool
) {
  let invN = 1.0 / max(1.0, f32(segs));
  var prevW = hwUnitToWorld(ctx, u0);
  for (var i: u32 = 0u; i < segs; i = i + 1u) {
    let t1 = f32(i + 1u) * invN;
    let tm = (f32(i) + 0.5) * invN;
    let nextW = hwUnitToWorld(ctx, hwQuadBez(u0, u1, u2, t1));
    let rad = mix(r0M, r1M, tm);
    let jitter = 0.86 + 0.28 * hwHash1(ctx.seed + i * 317u + (*cursor) * 19u);
    let ao = mix(ao0, ao1, tm);
    hwWriteWoodSplat(ctx, cursor, prevW, nextW, rad, mix(colA, colB, tm) * jitter, ao, 0.98, false);
    if (addRidges && (i % 2u) == 0u) {
      hwWriteWoodSplat(ctx, cursor, prevW, nextW, rad * 0.96, ctx.ridgeCol * jitter, min(1.18, ao + 0.14), 0.86, true);
    }
    prevW = nextW;
  }
}

@compute @workgroup_size(64, 1, 1)
fn cs_emit_hero_tree_wood_splats(@builtin(global_invocation_id) gid: vec3<u32>) {
  let treeIdx = gid.x;
  let arch = gid.y;
  if (arch >= HW_ARCHETYPE_COUNT || treeIdx >= HW_MAX_PER_ARCH || se.camMeta.x < 0.5 || se.camMeta.z > 0.5 || se.camMeta.w > 0.5) { return; }
  if (treeIdx >= min(treeIndirectArgs[arch * 5u + 1u], HW_MAX_PER_ARCH)) { return; }

  let inst = treeInstances[arch * HW_MAX_PER_ARCH + treeIdx];
  if (inst.scaleYawTintAlive.w < 0.5) { return; }

  let treeH = inst.posAndHeight.w;
  let treeW = treeH * inst.scaleYawTintAlive.x;
  let anchorPos = vec3<f32>(inst.posAndHeight.x, inst.posAndHeight.y, -inst.posAndHeight.z);
  let baseRel = anchorPos + u.tileRelCam.xyz;
  let camDist = length(baseRel);
  let lodScale = max(0.35, se.env.w);
  if (camDist >= 85.0 * lodScale) { return; }

  if (camDist > 28.0) {
    let clip = u.viewProj * vec4<f32>(baseRel + vec3<f32>(0.0, treeH * 0.48, 0.0), 1.0);
    if (clip.w <= 0.5) { return; }
    let ndc = clip.xy / clip.w;
    if (abs(ndc.x) > 1.55 || abs(ndc.y) > 1.55) { return; }
  }

  let woodBudget = min(se.counts.x, max(16384u, se.counts.x / 12u));
  let capLimit = select(woodBudget, min(woodBudget, se.counts.y), se.counts.y > 0u);
  if (capLimit == 0u || atomicLoad(&emittedCount) >= capLimit) { return; }

  let biome = arch / 3u;
  let variant = arch % 3u;
  let isClose = camDist < 48.0 * lodScale;
  var needCount: u32 = select(52u, 72u, isClose);
  if (biome == 0u) { needCount = select(82u, 118u, isClose); }
  else if (biome == 1u) { needCount = select(96u, 144u, isClose); }
  else if (biome == 2u) { needCount = select(select(84u, 118u, isClose), 74u, variant == 1u); }
  else if (biome == 3u) { needCount = select(select(82u, 114u, isClose), 72u, variant == 2u); }

  let baseSlot = atomicAdd(&emittedCount, needCount);
  if (baseSlot >= capLimit) { return; }
  let endSlot = min(baseSlot + needCount, capLimit);

  let yaw = inst.scaleYawTintAlive.y;
  let tint = inst.scaleYawTintAlive.z;
  let timeSec = se.env.y;
  let windStr = clamp(se.windMeta.x, 0.0, 1.8);
  let gustImp = hwEvalGustWave(vec2<f32>(inst.posAndHeight.x, inst.posAndHeight.z), timeSec);
  let swayScale = clamp(u.cameraMeta.y, 0.0, 1.0) * (0.025 + windStr * 0.032 + gustImp * 0.045) * select(1.0, 0.25, biome == 4u);
  let swayPh = tint * 12.56637;

  // Planet chemistry & biome bark palette (Earth umber/birch/red-amber twigs vs alien cryo/ammonia teal-slate)
  let alienFac = clamp(max((u.flora.b - u.flora.g * 0.55) * 1.45, (u.flora.r - u.flora.g * 0.95) * 1.15), 0.0, 1.0);
  let cryoFac = clamp((270.0 - u.planet.eqTemp) / 48.0, 0.0, 1.0);
  var barkCol = mix(vec3<f32>(0.22, 0.16, 0.12), u.landLow.rgb * 0.42, 0.45);
  var ridgeCol = barkCol * vec3<f32>(1.42, 1.38, 1.32);
  var twigCol = mix(vec3<f32>(0.44, 0.21, 0.13), vec3<f32>(0.18, 0.44, 0.48), alienFac);

  if (biome == 0u) {
    barkCol = mix(vec3<f32>(0.21, 0.15, 0.12), vec3<f32>(0.20, 0.27, 0.34), max(cryoFac * 0.75, alienFac * 0.6));
    ridgeCol = mix(barkCol * 1.45, u.ice.rgb * 0.88, clamp(0.28 + cryoFac * 0.58, 0.0, 0.9));
    twigCol = mix(barkCol * 1.18, vec3<f32>(0.26, 0.38, 0.44), max(cryoFac * 0.5, alienFac * 0.6));
  } else if (biome == 1u) {
    let isBirch = variant == 2u;
    barkCol = select(mix(vec3<f32>(0.22, 0.16, 0.11), vec3<f32>(0.15, 0.22, 0.28), alienFac), mix(vec3<f32>(0.46, 0.44, 0.40), vec3<f32>(0.30, 0.42, 0.48), alienFac), isBirch);
    ridgeCol = select(mix(vec3<f32>(0.34, 0.27, 0.20), vec3<f32>(0.26, 0.42, 0.48), alienFac), mix(vec3<f32>(0.64, 0.62, 0.58), vec3<f32>(0.44, 0.60, 0.66), alienFac), isBirch);
    twigCol = mix(vec3<f32>(0.38, 0.18, 0.10), vec3<f32>(0.16, 0.44, 0.50), alienFac);
  } else if (biome == 2u) {
    barkCol = select(mix(vec3<f32>(0.30, 0.29, 0.25), u.flora.rgb * 0.34, 0.26), mix(vec3<f32>(0.28, 0.22, 0.16), vec3<f32>(0.20, 0.24, 0.28), alienFac), variant == 1u);
    ridgeCol = select(mix(barkCol * 1.24, u.flora.rgb * 0.52, 0.34), barkCol * 1.34, variant == 1u);
    twigCol = mix(u.flora.rgb * vec3<f32>(0.45, 0.68, 0.34), vec3<f32>(0.18, 0.46, 0.38), alienFac);
  } else if (biome == 3u) {
    barkCol = select(mix(vec3<f32>(0.22, 0.17, 0.12), u.landLow.rgb * 0.36, 0.4), mix(vec3<f32>(0.36, 0.31, 0.26), vec3<f32>(0.28, 0.32, 0.36), alienFac), variant == 2u);
    ridgeCol = barkCol * vec3<f32>(1.26, 1.22, 1.18);
    twigCol = mix(vec3<f32>(0.30, 0.22, 0.16), vec3<f32>(0.22, 0.36, 0.40), alienFac);
  } else {
    barkCol = mix(vec3<f32>(0.34, 0.28, 0.22), vec3<f32>(0.26, 0.34, 0.40), alienFac);
    ridgeCol = barkCol * 1.36;
    twigCol = mix(vec3<f32>(0.42, 0.34, 0.24), vec3<f32>(0.28, 0.48, 0.56), alienFac);
  }
  barkCol = barkCol * (0.86 + tint * 0.28);

  let L = normalize(u.sunDir.xyz);
  let dayFactor = smoothstep(-0.14, 0.28, L.y);
  let atmo = clamp(u.cameraMeta.y, 0.0, 1.0);
  let pressureBar = max(0.0, u.cameraMeta.z);
  let fogDensity = smoothstep(0.005, 0.12, pressureBar) * clamp(atmo * 0.92 + clamp(log2(1.0 + pressureBar) * 0.22, 0.0, 0.55), 0.0, 0.98);
  let expFogT = clamp((1.0 - exp(-camDist * (2.6 / max(u.extra.x, 1200.0)))) * fogDensity, 0.0, 0.96);

  var ctx: HwTreeCtx;
  ctx.anchorPos = anchorPos; ctx.treeW = treeW; ctx.treeH = treeH;
  ctx.cy = cos(yaw); ctx.sy = sin(yaw);
  ctx.gustX = sin(timeSec * (1.35 + windStr * 0.65) + swayPh) + 0.38 * cos(timeSec * 2.65 + swayPh * 1.7);
  ctx.gustZ = cos(timeSec * (1.10 + windStr * 0.55) + swayPh * 0.8) * 0.45;
  ctx.swayScale = swayScale;
  ctx.aaFloor = camDist * max(max(se.windMeta.y, 0.0007) * 0.30, 0.00025);
  ctx.sizeMul = clamp(se.env.z, 0.65, 1.65);
  ctx.barkCol = barkCol; ctx.ridgeCol = ridgeCol; ctx.twigCol = twigCol;
  ctx.L = L;
  ctx.skyAmbient = mix(vec3<f32>(0.08, 0.10, 0.14), mix(u.skyHorizon.rgb, u.atmo.rgb, 0.34), dayFactor * atmo);
  ctx.starTint = mix(vec3<f32>(1.0), u.starColor.rgb, 0.34);
  ctx.atmoFogColor = mix(vec3<f32>(0.02, 0.032, 0.064), u.skyHorizon.rgb, dayFactor) * (0.35 + 0.65 * dayFactor);
  ctx.expFogT = expFogT; ctx.endSlot = endSlot;
  ctx.seed = arch * 196613u + treeIdx * 4099u + 73u;

  var cursor: u32 = baseSlot;
  let rot = f32(variant) * 0.72;
  let baseRad = clamp(treeW * 0.052, 0.14, 1.65);

  if (biome == 0u) {
    // Biome 0: Conifer / Cryo-Taiga — flared roots + fluted 12-seg trunk + 6 drooping bough tiers
    let lean = select(select(0.02, -0.04, variant == 1u), 0.08, variant == 2u);
    let wMul = select(select(1.02, 1.24, variant == 1u), 0.90, variant == 2u);
    for (var ri: u32 = 0u; ri < 4u; ri = ri + 1u) {
      let ra = rot + f32(ri) * 1.570796 + 0.25;
      hwEmitCurve(ctx, &cursor, vec3<f32>(cos(ra) * 0.03, 0.09, sin(ra) * 0.03),
        vec3<f32>(cos(ra) * 0.09, 0.02, sin(ra) * 0.09), vec3<f32>(cos(ra) * 0.15, -0.02, sin(ra) * 0.15),
        baseRad * 0.56, baseRad * 0.24, 2u, barkCol * 0.74, barkCol * 0.62, 0.52, 0.40, false);
    }
    hwEmitCurve(ctx, &cursor, vec3<f32>(0.0, -0.01, 0.0), vec3<f32>(lean * 0.55 + 0.012, 0.48, -0.01),
      vec3<f32>(lean * 0.96, 0.96, 0.0), baseRad * 1.04, baseRad * 0.16, 12u, barkCol, barkCol * 1.08, 0.56, 0.95, true);
    let bSegs = select(2u, 3u, isClose);
    for (var tier: u32 = 0u; tier < 6u; tier = tier + 1u) {
      let ty = 0.20 + f32(tier) * 0.132;
      let tr = (0.21 - f32(tier) * 0.028) * wMul;
      let bN = select(5u, 4u, tier >= 4u);
      let tOrigin = vec3<f32>(lean * ty, ty, 0.0);
      for (var bi: u32 = 0u; bi < bN; bi = bi + 1u) {
        let ba = rot + f32(tier) * 0.62 + (f32(bi) / f32(bN)) * 6.2831853;
        hwEmitCurve(ctx, &cursor, tOrigin, tOrigin + vec3<f32>(cos(ba) * tr * 0.55, -0.048, sin(ba) * tr * 0.55),
          tOrigin + vec3<f32>(cos(ba) * tr, -0.024, sin(ba) * tr), baseRad * (0.34 - f32(tier) * 0.032), baseRad * 0.10, bSegs, barkCol, twigCol, 0.62, 0.88, false);
      }
    }
  } else if (biome == 1u) {
    // Biome 1: Temperate Broadleaf / Alien Forest (`#wind-maple` hero)
    let forkH = select(select(0.42, 0.46, variant == 1u), 0.34, variant == 2u);
    let swayX = select(select(0.025, 0.045, variant == 1u), -0.05, variant == 2u);
    let limbN = select(4u, 5u, variant == 0u);
    let spread = select(select(0.30, 0.24, variant == 1u), 0.26, variant == 2u);
    let crownY = select(0.68, 0.72, variant == 1u);
    for (var ri: u32 = 0u; ri < 4u; ri = ri + 1u) {
      let ra = rot + f32(ri) * 1.570796 + 0.35;
      hwEmitCurve(ctx, &cursor, vec3<f32>(cos(ra) * 0.03, 0.13, sin(ra) * 0.03),
        vec3<f32>(cos(ra) * 0.10, 0.03, sin(ra) * 0.10), vec3<f32>(cos(ra) * 0.17, -0.02, sin(ra) * 0.17),
        baseRad * 0.64, baseRad * 0.24, 3u, barkCol * 0.76, barkCol * 0.64, 0.54, 0.42, false);
    }
    let forkPt = vec3<f32>(swayX, forkH, 0.0);
    hwEmitCurve(ctx, &cursor, vec3<f32>(0.0, -0.01, 0.0), vec3<f32>(swayX * 0.45 + 0.02, forkH * 0.52, -0.016),
      forkPt, baseRad * 1.18, baseRad * 0.72, 10u, barkCol, barkCol * 1.06, 0.54, 0.84, true);
    hwEmitCurve(ctx, &cursor, forkPt, vec3<f32>(swayX * 1.08, crownY + 0.04, 0.012),
      vec3<f32>(swayX, crownY + 0.19, 0.0), baseRad * 0.46, baseRad * 0.13, 4u, barkCol, twigCol, 0.74, 1.02, false);
    let primSegs = select(3u, 5u, isClose);
    let secSegs = select(2u, 3u, isClose);
    for (var li: u32 = 0u; li < limbN; li = li + 1u) {
      let a = rot + (f32(li) / f32(limbN)) * 6.2831853;
      let pMid = vec3<f32>(swayX + cos(a) * spread * 0.52, forkH + (crownY - forkH) * 0.56, sin(a) * spread * 0.52);
      let pEnd = vec3<f32>(swayX + cos(a) * spread, crownY - 0.04 + f32(li % 2u) * 0.06, sin(a) * spread);
      hwEmitCurve(ctx, &cursor, forkPt, pMid, pEnd, baseRad * 0.56, baseRad * 0.20, primSegs, barkCol, barkCol * 1.12, 0.72, 0.94, false);
      for (var si: u32 = 0u; si < 2u; si = si + 1u) {
        let s0 = mix(pMid, pEnd, 0.25);
        let a2 = a + select(-0.58, 0.58, si == 0u);
        let sEnd = s0 + vec3<f32>(cos(a2) * 0.145, 0.15 + f32(si) * 0.035, sin(a2) * 0.145);
        hwEmitCurve(ctx, &cursor, s0, s0 + vec3<f32>(cos(a2) * 0.075, 0.095, sin(a2) * 0.075), sEnd,
          baseRad * 0.28, baseRad * 0.11, secSegs, barkCol * 1.08, twigCol, 0.80, 1.02, false);
        if (isClose) {
          for (var ti: u32 = 0u; ti < 2u; ti = ti + 1u) {
            let ta = a2 + select(-0.42, 0.42, ti == 0u);
            let tEnd = sEnd + vec3<f32>(cos(ta) * 0.075, 0.060, sin(ta) * 0.075);
            hwEmitCurve(ctx, &cursor, sEnd, (sEnd + tEnd) * 0.5 + vec3<f32>(0.0, 0.018, 0.0), tEnd,
              baseRad * 0.11, baseRad * 0.045, 2u, twigCol * 0.92, twigCol * 1.18, 0.92, 1.10, false);
          }
        }
      }
    }
  } else if (biome == 2u) {
    // Biome 2: Tropical — Fan Palm (v==1) or Buttressed Kapok/Banyan + swaying hanging liana vines
    if (variant == 1u) {
      let top = vec3<f32>(sin(1.45) * 0.14, 0.80, -0.028);
      hwEmitCurve(ctx, &cursor, vec3<f32>(0.0, -0.01, 0.0), vec3<f32>(0.11, 0.42, -0.008), top,
        baseRad * 0.86, baseRad * 0.44, 14u, barkCol, barkCol * 1.14, 0.58, 0.94, true);
      for (var fi: u32 = 0u; fi < 10u; fi = fi + 1u) {
        let a = rot + (f32(fi) / 10.0) * 6.2831853;
        let rise = select(0.05, 0.11, (fi % 2u) == 0u);
        hwEmitCurve(ctx, &cursor, top, top + vec3<f32>(cos(a) * 0.21, rise + 0.02, sin(a) * 0.21),
          top + vec3<f32>(cos(a) * 0.39, rise * 0.45 - 0.145, sin(a) * 0.39), baseRad * 0.22, baseRad * 0.055, 5u, twigCol * 0.88, twigCol * 1.14, 0.82, 1.06, false);
      }
    } else {
      let leanX = select(0.03, -0.04, variant == 2u);
      let topY = select(0.70, 0.74, variant == 2u);
      for (var ri: u32 = 0u; ri < 5u; ri = ri + 1u) {
        let ra = rot + (f32(ri) / 5.0) * 6.2831853;
        hwEmitCurve(ctx, &cursor, vec3<f32>(leanX * 0.24, 0.24, 0.0),
          vec3<f32>(cos(ra) * 0.11, 0.08, sin(ra) * 0.11), vec3<f32>(cos(ra) * 0.19, -0.02, sin(ra) * 0.19),
          baseRad * 0.68, baseRad * 0.28, 3u, barkCol * 0.82, barkCol * 0.68, 0.56, 0.44, false);
      }
      let crownPt = vec3<f32>(leanX, topY, 0.0);
      hwEmitCurve(ctx, &cursor, vec3<f32>(0.0, -0.01, 0.0), vec3<f32>(leanX * 0.55, topY * 0.5, 0.015),
        crownPt, baseRad * 1.18, baseRad * 0.74, 12u, barkCol, barkCol * 1.10, 0.56, 0.88, true);
      for (var bi: u32 = 0u; bi < 5u; bi = bi + 1u) {
        let a = rot + (f32(bi) / 5.0) * 6.2831853;
        let reach = 0.28 + f32(bi % 2u) * 0.045;
        let bMid = vec3<f32>(leanX + cos(a) * reach * 0.55, topY + 0.055, sin(a) * reach * 0.55);
        let bEnd = vec3<f32>(leanX + cos(a) * reach, topY + 0.05 + f32(bi % 2u) * 0.045, sin(a) * reach);
        hwEmitCurve(ctx, &cursor, crownPt, bMid, bEnd, baseRad * 0.54, baseRad * 0.18, 4u, barkCol, barkCol * 1.12, 0.76, 0.96, false);
        let vStart = mix(bMid, bEnd, 0.45);
        let vSw = sin(timeSec * (1.8 + windStr * 0.9) + f32(bi) * 1.7 + swayPh) * (0.028 + windStr * 0.026);
        hwEmitCurve(ctx, &cursor, vStart, vStart + vec3<f32>(vSw * 0.6, -0.17, vSw * 0.4),
          vStart + vec3<f32>(vSw * 1.5, -0.34, -vSw * 0.7), baseRad * 0.09, baseRad * 0.04, 4u, twigCol * 0.75, twigCol * 1.05, 0.74, 0.92, false);
      }
    }
  } else if (biome == 3u) {
    // Biome 3: Savanna Baobab (v==2) & Umbrella Acacia (v==0,1)
    let leanX = select(-0.03, 0.04, variant == 2u);
    let forkY = select(0.46, 0.66, variant == 2u);
    let forkPt = vec3<f32>(leanX, forkY, 0.0);
    if (variant == 2u) {
      var prevW = hwUnitToWorld(ctx, vec3<f32>(0.0, -0.01, 0.0));
      for (var si: u32 = 0u; si < 12u; si = si + 1u) {
        let t1 = f32(si + 1u) / 12.0;
        let tm = (f32(si) + 0.5) / 12.0;
        let nextW = hwUnitToWorld(ctx, vec3<f32>(leanX * t1, t1 * forkY, sin(t1 * 3.14159) * 0.012));
        let rad = baseRad * mix(1.45, 1.05, tm) * (1.0 + 0.68 * sin(tm * 3.14159));
        hwWriteWoodSplat(ctx, &cursor, prevW, nextW, rad, barkCol * (0.90 + tm * 0.16), mix(0.56, 0.90, tm), 0.99, false);
        if ((si % 2u) == 0u) { hwWriteWoodSplat(ctx, &cursor, prevW, nextW, rad * 0.92, ridgeCol, 0.98, 0.84, true); }
        prevW = nextW;
      }
      for (var bi: u32 = 0u; bi < 5u; bi = bi + 1u) {
        let a = rot + (f32(bi) / 5.0) * 6.2831853;
        let bEnd = vec3<f32>(leanX + cos(a) * 0.24, 0.80 + f32(bi % 2u) * 0.04, sin(a) * 0.24);
        hwEmitCurve(ctx, &cursor, forkPt, mix(forkPt, bEnd, 0.5) + vec3<f32>(0.0, 0.04, 0.0), bEnd, baseRad * 0.52, baseRad * 0.16, 4u, barkCol, twigCol, 0.78, 0.98, false);
      }
    } else {
      hwEmitCurve(ctx, &cursor, vec3<f32>(0.0, -0.01, 0.0), vec3<f32>(leanX * 0.6 - 0.025, forkY * 0.5, 0.022),
        forkPt, baseRad * 0.96, baseRad * 0.62, 10u, barkCol, barkCol * 1.06, 0.56, 0.84, true);
      let rOut = select(0.27, 0.32, variant == 0u);
      for (var bi: u32 = 0u; bi < 5u; bi = bi + 1u) {
        let a = rot + (f32(bi) / 5.0) * 6.2831853;
        let hOut = 0.70 + f32(bi % 2u) * 0.045;
        let bMid = vec3<f32>(leanX + cos(a) * rOut * 0.54, forkY + (hOut - forkY) * 0.72, sin(a) * rOut * 0.54);
        let bEnd = vec3<f32>(leanX + cos(a) * rOut, hOut, sin(a) * rOut);
        hwEmitCurve(ctx, &cursor, forkPt, bMid, bEnd, baseRad * 0.44, baseRad * 0.14, 4u, barkCol, twigCol, 0.74, 0.96, false);
        for (var si: u32 = 0u; si < 2u; si = si + 1u) {
          let a2 = a + select(-0.52, 0.52, si == 0u);
          let fEnd = bMid + vec3<f32>(cos(a2) * 0.16, 0.085, sin(a2) * 0.16);
          hwEmitCurve(ctx, &cursor, bMid, (bMid + fEnd) * 0.5 + vec3<f32>(0.0, 0.03, 0.0), fEnd, baseRad * 0.22, baseRad * 0.065, 3u, barkCol * 1.06, twigCol * 1.12, 0.82, 1.02, false);
        }
      }
    }
  } else {
    // Biome 4: Chaparral / Alien Moorland — 5..6 gnarled multi-stem stalks + crooked windswept twigs
    let stemN = select(5u, 6u, variant == 1u);
    let stemR = clamp(treeW * 0.036, 0.06, 0.42);
    for (var si: u32 = 0u; si < stemN; si = si + 1u) {
      let a = rot + (f32(si) / f32(stemN)) * 6.2831853;
      let sH = 0.34 + f32(variant) * 0.03 + f32(si % 2u) * 0.05;
      let sEnd = vec3<f32>(cos(a) * 0.22, sH, sin(a) * 0.22);
      hwEmitCurve(ctx, &cursor, vec3<f32>(0.0, -0.01, 0.0), vec3<f32>(cos(a + 0.22) * 0.12, sH * 0.56, sin(a + 0.22) * 0.12),
        sEnd, stemR, stemR * 0.34, 4u, barkCol, twigCol, 0.54, 0.88, false);
      for (var ti: u32 = 0u; ti < 2u; ti = ti + 1u) {
        let ta = a + select(-0.55, 0.55, ti == 0u);
        let tEnd = sEnd + vec3<f32>(cos(ta) * 0.10, 0.11, sin(ta) * 0.10);
        hwEmitCurve(ctx, &cursor, sEnd, (sEnd + tEnd) * 0.5 + vec3<f32>(0.0, 0.025, 0.0), tEnd, stemR * 0.36, stemR * 0.14, 2u, twigCol * 0.92, twigCol * 1.15, 0.82, 1.02, false);
      }
    }
  }
}
