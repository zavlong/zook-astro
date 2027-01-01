// Zook Astro — Procedural 3DGS Hero Tree Circumferential Bark, Roots & 3-Level Twigs (WGSL)
//
// Portions adapted from Gaussian-Splat-Lite (`wind-maple`, Apache-2.0):
// circumferential fibrous bark strips with deep dark fissures, flared soil-gripping roots,
// 3-level recursive limbs down to 5-8 mm terminal shoots, volumetric canopy shadows, and linear HDR.
//
// Concatenated after `samplePlanet.wgsl` + `planetCellNoise.wgsl`.
// Uses `canopyEmitBGL` (5 storage buffers @2..6 + `canopyShadowTex` @7 + `canopyShadowSampler` @8).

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
  extraCounts: vec4<u32>, shadowOriginSpan: vec4<f32>,
};

const HW_ARCHETYPE_COUNT: u32 = 15u;
const HW_MAX_PER_ARCH: u32 = 8192u;
const HW_BARK_SHAPE: f32 = 0.62;
const HW_TWIG_SHAPE: f32 = 0.54;

@group(0) @binding(0) var<uniform> u: TerrainUniforms;
@group(0) @binding(1) var<uniform> se: SplatEmitUniforms;
@group(0) @binding(2) var<storage, read> treeInstances: array<TreeInstance>;
@group(0) @binding(3) var<storage, read> treeIndirectArgs: array<u32>;
@group(0) @binding(4) var<storage, read_write> splatPosShape: array<vec4<f32>>;
@group(0) @binding(5) var<storage, read_write> splatAttrs: array<SplatAttr>;
@group(0) @binding(6) var<storage, read_write> emittedCount: atomic<u32>;
@group(0) @binding(7) var canopyShadowTex: texture_2d<f32>;
@group(0) @binding(8) var canopyShadowSampler: sampler;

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

fn hwRotY(p: vec3<f32>, cy: f32, sy: f32) -> vec3<f32> { return vec3<f32>(p.x * cy - p.z * sy, p.y, p.x * sy + p.z * cy); }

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

fn hwSampleCanopyShadow(eastM: f32, northM: f32, heightAboveGroundM: f32) -> f32 {
  let h = max(0.0, heightAboveGroundM);
  let sunSlope = vec2<f32>(u.sunDir.x, -u.sunDir.z) * se.shadowOriginSpan.w;
  let shearedEN = vec2<f32>(eastM, northM) - sunSlope * clamp(h, 0.0, 26.0);
  let suv = (shearedEN - se.shadowOriginSpan.xy) / max(se.shadowOriginSpan.z, 1.0) + 0.5;
  let inEdge = smoothstep(0.01, 0.07, suv.x) * smoothstep(0.01, 0.07, suv.y)
             * (1.0 - smoothstep(0.93, 0.99, suv.x)) * (1.0 - smoothstep(0.93, 0.99, suv.y));
  let sh = textureSampleLevel(canopyShadowTex, canopyShadowSampler, clamp(suv, vec2<f32>(0.01), vec2<f32>(0.99)), 0.0);
  var bandVal: f32 = 1.0;
  if (h < 3.0) { bandVal = mix(sh.r, sh.g, h / 3.0); }
  else if (h < 8.0) { bandVal = mix(sh.g, sh.b, (h - 3.0) / 5.0); }
  else if (h < 15.0) { bandVal = mix(sh.b, sh.a, (h - 8.0) / 7.0); }
  else if (h < 22.0) { bandVal = mix(sh.a, 1.0, (h - 15.0) / 7.0); }
  return mix(1.0, clamp(bandVal, 0.0, 1.0), inEdge);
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
  return ctx.anchorPos + hwRotY(lp + vec3<f32>(ctx.gustX * ctx.swayScale * hSway, 0.0, ctx.gustZ * ctx.swayScale * hSway), ctx.cy, ctx.sy);
}

fn hwWriteSplatRaw(
  ctx: HwTreeCtx, cursor: ptr<function, u32>, pos: vec3<f32>, shapeAmt: f32,
  scaleV: vec3<f32>, q: vec4<f32>, nrm: vec3<f32>, colIn: vec3<f32>, ao: f32, alpha: f32
) {
  let slot = *cursor;
  if (slot >= ctx.endSlot) { return; }
  *cursor = slot + 1u;
  let canopyShad = hwSampleCanopyShadow(pos.x, -pos.z, max(0.0, pos.y - ctx.anchorPos.y));
  let ndl = max(0.0, dot(nrm, ctx.L)) * canopyShad;
  let wrap = max(0.0, (dot(nrm, ctx.L) + 0.34) / 1.34) * 0.24 * canopyShad;
  let skyTop = smoothstep(-0.22, 0.85, nrm.y);
  let coolAmb = ctx.skyAmbient * vec3<f32>(0.78, 0.88, 1.12) * (0.24 + 0.34 * skyTop) * (0.48 + 0.52 * canopyShad);
  var lit = colIn * ao * (coolAmb + ctx.starTint * (ndl * 1.65 + wrap));
  lit = clamp(mix(max(lit, vec3<f32>(0.0)), ctx.atmoFogColor, ctx.expFogT), vec3<f32>(0.0), vec3<f32>(16.0));
  splatPosShape[slot] = vec4<f32>(pos, shapeAmt);
  splatAttrs[slot] = SplatAttr(
    vec4<f32>(max(scaleV, vec3<f32>(0.002)), clamp(alpha, 0.0, 1.0)),
    vec4<u32>(pack2x16float(q.xy), pack2x16float(q.zw), pack2x16float(lit.rg), pack2x16float(vec2<f32>(lit.b, 0.0)))
  );
}

fn hwWriteWoodSplat(
  ctx: HwTreeCtx, cursor: ptr<function, u32>, pA: vec3<f32>, pB: vec3<f32>,
  radM: f32, colIn: vec3<f32>, ao: f32, alpha: f32, isTwig: bool
) {
  let diff = pB - pA;
  let segLen = max(length(diff), 0.015);
  let axisX = diff / segLen;
  let refV = select(vec3<f32>(1.0, 0.0, 0.0), vec3<f32>(0.0, 1.0, 0.0), abs(axisX.y) < 0.88);
  let axisY = normalize(cross(refV, axisX));
  let axisZ = normalize(cross(axisX, axisY));
  let q = hwQuatFromBasis(axisX, axisY, axisZ);
  let nrm = normalize(vec3<f32>(axisY.x * 0.30 + ctx.L.x * 0.45, 0.48 + abs(axisZ.y) * 0.36, axisY.z * 0.30 + ctx.L.z * 0.45));
  let sx = max(segLen * 0.62, ctx.aaFloor * 0.95);
  let rScale = max(radM * ctx.sizeMul, ctx.aaFloor * select(0.85, 0.66, isTwig));
  hwWriteSplatRaw(ctx, cursor, (pA + pB) * 0.5, select(HW_BARK_SHAPE, HW_TWIG_SHAPE, isTwig), vec3<f32>(sx, rScale, rScale), q, nrm, colIn, ao, alpha);
}

fn hwQuadBez(p0: vec3<f32>, p1: vec3<f32>, p2: vec3<f32>, t: f32) -> vec3<f32> {
  let u1 = 1.0 - t;
  return p0 * (u1 * u1) + p1 * (2.0 * u1 * t) + p2 * (t * t);
}

// 14-ring circumferential fibrous bark-strip trunk (`4-5` slender strips around cylinder for `<38m` hero trees)
fn hwEmitHeroTrunk(
  ctx: HwTreeCtx, cursor: ptr<function, u32>, u0: vec3<f32>, u1: vec3<f32>, u2: vec3<f32>,
  r0M: f32, r1M: f32, segs: u32, bulge: f32, isHeroClose: bool, stripN: u32
) {
  let invN = 1.0 / max(1.0, f32(segs));
  var prevW = hwUnitToWorld(ctx, u0);
  for (var i: u32 = 0u; i < segs; i = i + 1u) {
    let t1 = f32(i + 1u) * invN; let tm = (f32(i) + 0.5) * invN;
    let nextW = hwUnitToWorld(ctx, hwQuadBez(u0, u1, u2, t1));
    let rad = mix(r0M, r1M, tm) * (1.0 + bulge * sin(tm * 3.14159));
    let diff = nextW - prevW; let segLen = max(length(diff), 0.02);
    let axisX = diff / segLen;
    let refV = select(vec3<f32>(1.0, 0.0, 0.0), vec3<f32>(0.0, 1.0, 0.0), abs(axisX.y) < 0.88);
    let axisY = normalize(cross(refV, axisX));
    let axisZ = normalize(cross(axisX, axisY));
    let midPos = (prevW + nextW) * 0.5;
    let sx = max(segLen * 0.62, ctx.aaFloor * 0.95);
    let rEff = max(rad * ctx.sizeMul, ctx.aaFloor * 0.88);

    if (isHeroClose) {
      let coreQ = hwQuatFromBasis(axisX, axisY, axisZ);
      hwWriteSplatRaw(ctx, cursor, midPos, HW_BARK_SHAPE, vec3<f32>(sx, rEff * 0.72, rEff * 0.72), coreQ, normalize(ctx.L * 0.35 + vec3<f32>(0.0, 0.55, 0.0)), ctx.barkCol * 0.56, 0.26, 0.98);
      for (var k: u32 = 0u; k < stripN; k = k + 1u) {
        let kh = hwHash1(ctx.seed + i * 197u + k * 733u);
        let ang = (f32(k) / f32(stripN)) * 6.2831853 + tm * 0.58 + (kh - 0.5) * 0.26;
        let radDir = normalize(axisY * cos(ang) + axisZ * sin(ang));
        let tanDir = normalize(cross(radDir, axisX)); // Right-handed: cross(axisX, tanDir) == radDir
        let qStrip = hwQuatFromBasis(axisX, tanDir, radDir);
        let isFissure = ((k + i) % 2u) == 0u && kh < 0.44;
        let stripPos = midPos + radDir * (rEff * select(0.76, 0.58, isFissure));
        let stripW = max(rEff * select(0.42, 0.30, isFissure), ctx.aaFloor * 0.72);
        let stripThick = max(rEff * select(0.24, 0.18, isFissure), ctx.aaFloor * 0.52);
        let stripCol = select(mix(ctx.barkCol, ctx.ridgeCol, 0.55 + kh * 0.45), ctx.barkCol * 0.62, isFissure) * (0.86 + kh * 0.28);
        let stripAO = select(mix(0.74, 1.18, tm * 0.4 + kh * 0.6), mix(0.22, 0.42, kh), isFissure);
        hwWriteSplatRaw(ctx, cursor, stripPos, HW_BARK_SHAPE, vec3<f32>(sx * 0.98, stripW, stripThick), qStrip, normalize(radDir + vec3<f32>(0.0, 0.18, 0.0)), stripCol, stripAO, 0.98);
      }
    } else {
      let jit = 0.86 + 0.28 * hwHash1(ctx.seed + i * 317u);
      hwWriteWoodSplat(ctx, cursor, prevW, nextW, rad, ctx.barkCol * jit, mix(0.48, 0.92, tm), 0.98, false);
      if ((i % 2u) == 0u) {
        let rNrm = normalize(ctx.L * 0.65 + vec3<f32>(0.0, 0.70, 0.0));
        hwWriteSplatRaw(ctx, cursor, midPos + rNrm * (rEff * 0.48), HW_BARK_SHAPE, vec3<f32>(sx * 0.92, rEff * 0.38, rEff * 0.24), hwQuatFromBasis(axisX, axisY, axisZ), rNrm, ctx.ridgeCol * jit, min(1.16, mix(0.68, 1.08, tm)), 0.90);
      }
    }
    prevW = nextW;
  }
}

fn hwEmitCurve(
  ctx: HwTreeCtx, cursor: ptr<function, u32>, u0: vec3<f32>, u1: vec3<f32>, u2: vec3<f32>,
  r0M: f32, r1M: f32, segs: u32, colA: vec3<f32>, colB: vec3<f32>, ao0: f32, ao1: f32, isTwig: bool
) {
  let invN = 1.0 / max(1.0, f32(segs));
  var prevW = hwUnitToWorld(ctx, u0);
  for (var i: u32 = 0u; i < segs; i = i + 1u) {
    let t1 = f32(i + 1u) * invN; let tm = (f32(i) + 0.5) * invN;
    let nextW = hwUnitToWorld(ctx, hwQuadBez(u0, u1, u2, t1));
    let jitter = 0.85 + 0.30 * hwHash1(ctx.seed + i * 317u + (*cursor) * 19u);
    hwWriteWoodSplat(ctx, cursor, prevW, nextW, mix(r0M, r1M, tm), mix(colA, colB, tm) * jitter, mix(ao0, ao1, tm), 0.98, isTwig);
    prevW = nextW;
  }
}

@compute @workgroup_size(64, 1, 1)
fn cs_emit_hero_tree_wood_splats(@builtin(global_invocation_id) gid: vec3<u32>) {
  let treeIdx = gid.x; let arch = gid.y;
  if (arch >= HW_ARCHETYPE_COUNT || treeIdx >= HW_MAX_PER_ARCH || se.camMeta.x < 0.5 || se.camMeta.z > 0.5 || se.camMeta.w > 0.5) { return; }
  if (treeIdx >= min(treeIndirectArgs[arch * 5u + 1u], HW_MAX_PER_ARCH)) { return; }

  let inst = treeInstances[arch * HW_MAX_PER_ARCH + treeIdx];
  if (inst.scaleYawTintAlive.w < 0.5) { return; }

  let treeH = inst.posAndHeight.w; let treeW = treeH * inst.scaleYawTintAlive.x;
  let anchorPos = vec3<f32>(inst.posAndHeight.x, inst.posAndHeight.y, -inst.posAndHeight.z);
  let baseRel = anchorPos + u.tileRelCam.xyz;
  let camDist = length(baseRel);
  let lodScale = max(0.35, se.env.w);
  if (camDist >= 88.0 * lodScale) { return; }

  if (camDist > 26.0) {
    let clip = u.viewProj * vec4<f32>(baseRel + vec3<f32>(0.0, treeH * 0.48, 0.0), 1.0);
    if (clip.w <= 0.5) { return; }
    let ndc = clip.xy / clip.w;
    if (abs(ndc.x) > 1.55 || abs(ndc.y) > 1.55) { return; }
  }

  let woodBudget = min(se.counts.x, max(32768u, se.counts.x / 10u));
  let capLimit = select(woodBudget, min(woodBudget, se.counts.y), se.counts.y > 0u);
  if (capLimit == 0u || atomicLoad(&emittedCount) >= capLimit) { return; }

  let biome = arch / 3u; let variant = arch % 3u;
  let isHeroClose = camDist < 38.0 * lodScale;
  let stripN: u32 = select(4u, 5u, camDist < 22.0 * lodScale);
  var needCount: u32 = select(52u, 64u, isHeroClose);
  if (biome == 0u) { needCount = select(90u, 228u, isHeroClose); }
  else if (biome == 1u) { needCount = select(80u, 222u, isHeroClose); }
  else if (biome == 2u) { needCount = select(select(80u, 162u, isHeroClose), select(74u, 136u, isHeroClose), variant == 1u); }
  else if (biome == 3u) { needCount = select(select(74u, 156u, isHeroClose), select(46u, 126u, isHeroClose), variant == 2u); }

  let baseSlot = atomicAdd(&emittedCount, needCount);
  if (baseSlot >= capLimit) { return; }
  let endSlot = min(baseSlot + needCount, capLimit);

  let yaw = inst.scaleYawTintAlive.y; let tint = inst.scaleYawTintAlive.z;
  let timeSec = se.env.y; let windStr = clamp(se.windMeta.x, 0.0, 1.8);
  let gustImp = hwEvalGustWave(vec2<f32>(inst.posAndHeight.x, inst.posAndHeight.z), timeSec);
  let swayScale = clamp(u.cameraMeta.y, 0.0, 1.0) * (0.025 + windStr * 0.032 + gustImp * 0.045) * select(1.0, 0.25, biome == 4u);
  let swayPh = tint * 12.56637;

  let alienFac = clamp(max((u.flora.b - u.flora.g * 0.55) * 1.45, (u.flora.r - u.flora.g * 0.95) * 1.15), 0.0, 1.0);
  let cryoFac = clamp((270.0 - u.planet.eqTemp) / 48.0, 0.0, 1.0);
  var barkCol = mix(vec3<f32>(0.20, 0.14, 0.10), u.landLow.rgb * 0.38, 0.42);
  var ridgeCol = barkCol * vec3<f32>(1.56, 1.48, 1.40);
  var twigCol = mix(vec3<f32>(0.38, 0.18, 0.11), vec3<f32>(0.16, 0.42, 0.48), alienFac);

  if (biome == 0u) {
    barkCol = mix(vec3<f32>(0.19, 0.13, 0.10), vec3<f32>(0.18, 0.25, 0.32), max(cryoFac * 0.75, alienFac * 0.6));
    ridgeCol = mix(barkCol * 1.55, u.ice.rgb * 0.92, clamp(0.26 + cryoFac * 0.58, 0.0, 0.9));
    twigCol = mix(barkCol * 1.18, vec3<f32>(0.24, 0.36, 0.42), max(cryoFac * 0.5, alienFac * 0.6));
  } else if (biome == 1u) {
    let isBirch = variant == 2u;
    barkCol = select(mix(vec3<f32>(0.20, 0.14, 0.09), vec3<f32>(0.13, 0.20, 0.26), alienFac), mix(vec3<f32>(0.48, 0.46, 0.42), vec3<f32>(0.28, 0.40, 0.46), alienFac), isBirch);
    ridgeCol = select(mix(vec3<f32>(0.36, 0.28, 0.20), vec3<f32>(0.26, 0.44, 0.50), alienFac), mix(vec3<f32>(0.72, 0.70, 0.66), vec3<f32>(0.46, 0.64, 0.70), alienFac), isBirch);
    twigCol = mix(vec3<f32>(0.36, 0.17, 0.10), vec3<f32>(0.16, 0.44, 0.52), alienFac);
  } else if (biome == 2u) {
    barkCol = select(mix(vec3<f32>(0.28, 0.26, 0.22), u.flora.rgb * 0.30, 0.26), mix(vec3<f32>(0.26, 0.20, 0.14), vec3<f32>(0.18, 0.22, 0.26), alienFac), variant == 1u);
    ridgeCol = select(mix(barkCol * 1.32, u.flora.rgb * 0.54, 0.34), barkCol * 1.44, variant == 1u);
    twigCol = mix(u.flora.rgb * vec3<f32>(0.42, 0.66, 0.30), vec3<f32>(0.18, 0.46, 0.38), alienFac);
  } else if (biome == 3u) {
    barkCol = select(mix(vec3<f32>(0.20, 0.15, 0.11), u.landLow.rgb * 0.34, 0.4), mix(vec3<f32>(0.36, 0.30, 0.24), vec3<f32>(0.26, 0.30, 0.36), alienFac), variant == 2u);
    ridgeCol = barkCol * vec3<f32>(1.38, 1.32, 1.24);
    twigCol = mix(vec3<f32>(0.28, 0.20, 0.14), vec3<f32>(0.20, 0.34, 0.38), alienFac);
  } else {
    barkCol = mix(vec3<f32>(0.32, 0.26, 0.20), vec3<f32>(0.24, 0.32, 0.38), alienFac);
    ridgeCol = barkCol * 1.42;
    twigCol = mix(vec3<f32>(0.40, 0.32, 0.22), vec3<f32>(0.26, 0.46, 0.54), alienFac);
  }
  barkCol = barkCol * (0.86 + tint * 0.28);

  let L = normalize(u.sunDir.xyz);
  let dayFactor = smoothstep(-0.14, 0.28, L.y);
  let atmo = clamp(u.cameraMeta.y, 0.0, 1.0);
  let pressureBar = max(0.0, u.cameraMeta.z);
  let fogDensity = smoothstep(0.005, 0.12, pressureBar) * clamp(atmo * 0.92 + clamp(log2(1.0 + pressureBar) * 0.22, 0.0, 0.55), 0.0, 0.98);
  let expFogT = clamp((1.0 - exp(-camDist * (2.5 / max(u.extra.x, 1200.0)))) * fogDensity, 0.0, 0.96);

  var ctx: HwTreeCtx;
  ctx.anchorPos = anchorPos; ctx.treeW = treeW; ctx.treeH = treeH; ctx.cy = cos(yaw); ctx.sy = sin(yaw);
  ctx.gustX = sin(timeSec * (1.35 + windStr * 0.65) + swayPh) + 0.38 * cos(timeSec * 2.65 + swayPh * 1.7);
  ctx.gustZ = cos(timeSec * (1.10 + windStr * 0.55) + swayPh * 0.8) * 0.45;
  ctx.swayScale = swayScale; ctx.aaFloor = camDist * max(max(se.windMeta.y, 0.0006) * 0.24, 0.0002);
  ctx.sizeMul = clamp(se.env.z, 0.65, 1.65); ctx.barkCol = barkCol; ctx.ridgeCol = ridgeCol; ctx.twigCol = twigCol;
  ctx.L = L; ctx.skyAmbient = mix(vec3<f32>(0.05, 0.07, 0.12), mix(u.skyHorizon.rgb, u.atmo.rgb, 0.38), dayFactor * atmo);
  ctx.starTint = mix(vec3<f32>(1.0), u.starColor.rgb, 0.34);
  ctx.atmoFogColor = mix(vec3<f32>(0.016, 0.026, 0.058), u.skyHorizon.rgb * 1.12, dayFactor) * (0.30 + 0.70 * dayFactor);
  ctx.expFogT = expFogT; ctx.endSlot = endSlot; ctx.seed = arch * 196613u + treeIdx * 4099u + 73u;

  var cursor: u32 = baseSlot;
  let rot = f32(variant) * 0.72;
  let baseRad = clamp(treeW * 0.048, 0.12, 1.48);
  let twigRad = clamp(baseRad * 0.032, 0.005, 0.0085); // Slender 5-8 mm terminal shoots

  if (biome == 0u) {
    let lean = select(select(0.02, -0.04, variant == 1u), 0.08, variant == 2u);
    let wMul = select(select(1.02, 1.24, variant == 1u), 0.90, variant == 2u);
    for (var ri: u32 = 0u; ri < 4u; ri = ri + 1u) {
      let ra = rot + f32(ri) * 1.570796 + 0.25;
      hwEmitCurve(ctx, &cursor, vec3<f32>(cos(ra) * 0.03, 0.09, sin(ra) * 0.03),
        vec3<f32>(cos(ra) * 0.09, 0.02, sin(ra) * 0.09), vec3<f32>(cos(ra) * 0.16, -0.025, sin(ra) * 0.16),
        baseRad * 0.52, baseRad * 0.20, 2u, barkCol * 0.72, barkCol * 0.58, 0.44, 0.28, false);
    }
    hwEmitHeroTrunk(ctx, &cursor, vec3<f32>(0.0, -0.015, 0.0), vec3<f32>(lean * 0.55 + 0.012, 0.48, -0.01),
      vec3<f32>(lean * 0.96, 0.96, 0.0), baseRad * 1.02, baseRad * 0.14, 14u, 0.0, isHeroClose, stripN);
    let bSegs = select(2u, 3u, isHeroClose);
    for (var tier: u32 = 0u; tier < 6u; tier = tier + 1u) {
      let ty = 0.20 + f32(tier) * 0.132; let tr = (0.21 - f32(tier) * 0.028) * wMul;
      let bN = select(5u, 4u, tier >= 4u); let tOrigin = vec3<f32>(lean * ty, ty, 0.0);
      for (var bi: u32 = 0u; bi < bN; bi = bi + 1u) {
        let ba = rot + f32(tier) * 0.62 + (f32(bi) / f32(bN)) * 6.2831853;
        let bMid = tOrigin + vec3<f32>(cos(ba) * tr * 0.55, -0.048, sin(ba) * tr * 0.55);
        let bEnd = tOrigin + vec3<f32>(cos(ba) * tr, -0.024, sin(ba) * tr);
        hwEmitCurve(ctx, &cursor, tOrigin, bMid, bEnd, baseRad * (0.30 - f32(tier) * 0.028), twigRad * 1.6, bSegs, barkCol, twigCol, 0.54, 0.88, false);
        if (isHeroClose && tier < 5u) {
          let lat = vec3<f32>(-sin(ba), -0.018, cos(ba)) * (0.055 * wMul);
          hwEmitCurve(ctx, &cursor, bMid, bMid + lat * 0.6, bMid + lat + vec3<f32>(cos(ba) * 0.03, 0.0, sin(ba) * 0.03), twigRad * 1.5, twigRad, 1u, twigCol, twigCol * 1.12, 0.72, 0.96, true);
          hwEmitCurve(ctx, &cursor, bMid, bMid - lat * 0.6, bMid - lat + vec3<f32>(cos(ba) * 0.03, 0.0, sin(ba) * 0.03), twigRad * 1.5, twigRad, 1u, twigCol, twigCol * 1.12, 0.72, 0.96, true);
        }
      }
    }
  } else if (biome == 1u) {
    let forkH = select(select(0.42, 0.46, variant == 1u), 0.34, variant == 2u);
    let swayX = select(select(0.025, 0.045, variant == 1u), -0.05, variant == 2u);
    let limbN = select(4u, 5u, variant == 0u);
    let spread = select(select(0.30, 0.24, variant == 1u), 0.26, variant == 2u);
    let crownY = select(0.68, 0.72, variant == 1u);
    for (var ri: u32 = 0u; ri < 5u; ri = ri + 1u) {
      let ra = rot + (f32(ri) / 5.0) * 6.2831853 + 0.35;
      hwEmitCurve(ctx, &cursor, vec3<f32>(cos(ra) * 0.03, 0.14, sin(ra) * 0.03),
        vec3<f32>(cos(ra) * 0.10, 0.03, sin(ra) * 0.10), vec3<f32>(cos(ra) * 0.18, -0.025, sin(ra) * 0.18),
        baseRad * 0.58, baseRad * 0.20, 3u, barkCol * 0.72, barkCol * 0.56, 0.46, 0.26, false);
    }
    let forkPt = vec3<f32>(swayX, forkH, 0.0);
    hwEmitHeroTrunk(ctx, &cursor, vec3<f32>(0.0, -0.015, 0.0), vec3<f32>(swayX * 0.45 + 0.02, forkH * 0.52, -0.016),
      forkPt, baseRad * 1.14, baseRad * 0.68, 14u, 0.0, isHeroClose, stripN);
    hwEmitCurve(ctx, &cursor, forkPt, vec3<f32>(swayX * 1.08, crownY + 0.04, 0.012),
      vec3<f32>(swayX, crownY + 0.19, 0.0), baseRad * 0.42, twigRad * 2.2, 4u, barkCol, twigCol, 0.66, 0.98, false);
    let primSegs = select(3u, 5u, isHeroClose); let secSegs = select(2u, 3u, isHeroClose);
    for (var li: u32 = 0u; li < limbN; li = li + 1u) {
      let a = rot + (f32(li) / f32(limbN)) * 6.2831853;
      let pMid = vec3<f32>(swayX + cos(a) * spread * 0.52, forkH + (crownY - forkH) * 0.56, sin(a) * spread * 0.52);
      let pEnd = vec3<f32>(swayX + cos(a) * spread, crownY - 0.04 + f32(li % 2u) * 0.06, sin(a) * spread);
      hwEmitCurve(ctx, &cursor, forkPt, pMid, pEnd, baseRad * 0.52, baseRad * 0.16, primSegs, barkCol, barkCol * 1.10, 0.64, 0.92, false);
      for (var si: u32 = 0u; si < 2u; si = si + 1u) {
        let s0 = mix(pMid, pEnd, 0.25); let a2 = a + select(-0.58, 0.58, si == 0u);
        let sEnd = s0 + vec3<f32>(cos(a2) * 0.145, 0.15 + f32(si) * 0.035, sin(a2) * 0.145);
        hwEmitCurve(ctx, &cursor, s0, s0 + vec3<f32>(cos(a2) * 0.075, 0.095, sin(a2) * 0.075), sEnd,
          baseRad * 0.24, twigRad * 2.1, secSegs, barkCol * 1.06, twigCol, 0.72, 0.98, false);
        if (isHeroClose) {
          for (var ti: u32 = 0u; ti < 3u; ti = ti + 1u) {
            let ta = a2 + (f32(ti) - 1.0) * 0.46;
            let tEnd = sEnd + vec3<f32>(cos(ta) * 0.078, 0.058 + f32(ti % 2u) * 0.022, sin(ta) * 0.078);
            hwEmitCurve(ctx, &cursor, sEnd, (sEnd + tEnd) * 0.5 + vec3<f32>(0.0, 0.018, 0.0), tEnd,
              twigRad * 1.85, twigRad, 2u, twigCol * 0.88, twigCol * 1.18, 0.84, 1.08, true);
          }
        }
      }
    }
  } else if (biome == 2u) {
    if (variant == 1u) {
      let top = vec3<f32>(sin(1.45) * 0.14, 0.80, -0.028);
      hwEmitHeroTrunk(ctx, &cursor, vec3<f32>(0.0, -0.015, 0.0), vec3<f32>(0.11, 0.42, -0.008), top, baseRad * 0.82, baseRad * 0.40, 14u, 0.0, isHeroClose, stripN);
      for (var fi: u32 = 0u; fi < 10u; fi = fi + 1u) {
        let a = rot + (f32(fi) / 10.0) * 6.2831853; let rise = select(0.05, 0.11, (fi % 2u) == 0u);
        hwEmitCurve(ctx, &cursor, top, top + vec3<f32>(cos(a) * 0.21, rise + 0.02, sin(a) * 0.21),
          top + vec3<f32>(cos(a) * 0.39, rise * 0.45 - 0.145, sin(a) * 0.39), baseRad * 0.18, twigRad * 1.4, 5u, twigCol * 0.86, twigCol * 1.14, 0.78, 1.06, true);
      }
    } else {
      let leanX = select(0.03, -0.04, variant == 2u); let topY = select(0.70, 0.74, variant == 2u);
      for (var ri: u32 = 0u; ri < 5u; ri = ri + 1u) {
        let ra = rot + (f32(ri) / 5.0) * 6.2831853;
        hwEmitCurve(ctx, &cursor, vec3<f32>(leanX * 0.24, 0.24, 0.0), vec3<f32>(cos(ra) * 0.11, 0.08, sin(ra) * 0.11),
          vec3<f32>(cos(ra) * 0.20, -0.025, sin(ra) * 0.20), baseRad * 0.64, baseRad * 0.24, 3u, barkCol * 0.78, barkCol * 0.60, 0.48, 0.30, false);
      }
      let crownPt = vec3<f32>(leanX, topY, 0.0);
      hwEmitHeroTrunk(ctx, &cursor, vec3<f32>(0.0, -0.015, 0.0), vec3<f32>(leanX * 0.55, topY * 0.5, 0.015), crownPt, baseRad * 1.14, baseRad * 0.70, 14u, 0.0, isHeroClose, stripN);
      for (var bi: u32 = 0u; bi < 5u; bi = bi + 1u) {
        let a = rot + (f32(bi) / 5.0) * 6.2831853; let reach = 0.28 + f32(bi % 2u) * 0.045;
        let bMid = vec3<f32>(leanX + cos(a) * reach * 0.55, topY + 0.055, sin(a) * reach * 0.55);
        let bEnd = vec3<f32>(leanX + cos(a) * reach, topY + 0.05 + f32(bi % 2u) * 0.045, sin(a) * reach);
        hwEmitCurve(ctx, &cursor, crownPt, bMid, bEnd, baseRad * 0.50, baseRad * 0.14, 4u, barkCol, barkCol * 1.12, 0.68, 0.94, false);
        if (isHeroClose) {
          for (var ti: u32 = 0u; ti < 2u; ti = ti + 1u) {
            let ta = a + select(-0.48, 0.48, ti == 0u);
            let tEnd = bEnd + vec3<f32>(cos(ta) * 0.085, 0.055, sin(ta) * 0.085);
            hwEmitCurve(ctx, &cursor, bEnd, (bEnd + tEnd) * 0.5 + vec3<f32>(0.0, 0.02, 0.0), tEnd, twigRad * 2.2, twigRad, 2u, twigCol * 0.88, twigCol * 1.14, 0.82, 1.04, true);
          }
        }
        let vStart = mix(bMid, bEnd, 0.45);
        let vSw = sin(timeSec * (1.8 + windStr * 0.9) + f32(bi) * 1.7 + swayPh) * (0.028 + windStr * 0.026);
        hwEmitCurve(ctx, &cursor, vStart, vStart + vec3<f32>(vSw * 0.6, -0.17, vSw * 0.4),
          vStart + vec3<f32>(vSw * 1.5, -0.34, -vSw * 0.7), twigRad * 2.2, twigRad, 4u, twigCol * 0.72, twigCol * 1.04, 0.68, 0.90, true);
      }
    }
  } else if (biome == 3u) {
    let leanX = select(-0.03, 0.04, variant == 2u); let forkY = select(0.46, 0.66, variant == 2u);
    let forkPt = vec3<f32>(leanX, forkY, 0.0);
    if (variant == 2u) {
      hwEmitHeroTrunk(ctx, &cursor, vec3<f32>(0.0, -0.015, 0.0), vec3<f32>(leanX * 0.5, forkY * 0.5, 0.012), forkPt, baseRad * 1.38, baseRad * 0.98, 14u, 0.62, isHeroClose, stripN);
      for (var bi: u32 = 0u; bi < 5u; bi = bi + 1u) {
        let a = rot + (f32(bi) / 5.0) * 6.2831853;
        let bEnd = vec3<f32>(leanX + cos(a) * 0.24, 0.80 + f32(bi % 2u) * 0.04, sin(a) * 0.24);
        hwEmitCurve(ctx, &cursor, forkPt, mix(forkPt, bEnd, 0.5) + vec3<f32>(0.0, 0.04, 0.0), bEnd, baseRad * 0.48, baseRad * 0.14, 4u, barkCol, twigCol, 0.72, 0.96, false);
        if (isHeroClose) {
          for (var ti: u32 = 0u; ti < 2u; ti = ti + 1u) {
            let ta = a + select(-0.45, 0.45, ti == 0u);
            let tEnd = bEnd + vec3<f32>(cos(ta) * 0.075, 0.05, sin(ta) * 0.075);
            hwEmitCurve(ctx, &cursor, bEnd, (bEnd + tEnd) * 0.5 + vec3<f32>(0.0, 0.018, 0.0), tEnd, twigRad * 2.1, twigRad, 2u, twigCol * 0.90, twigCol * 1.15, 0.84, 1.04, true);
          }
        }
      }
    } else {
      hwEmitHeroTrunk(ctx, &cursor, vec3<f32>(0.0, -0.015, 0.0), vec3<f32>(leanX * 0.6 - 0.025, forkY * 0.5, 0.022), forkPt, baseRad * 0.92, baseRad * 0.58, 14u, 0.0, isHeroClose, stripN);
      let rOut = select(0.27, 0.32, variant == 0u);
      for (var bi: u32 = 0u; bi < 5u; bi = bi + 1u) {
        let a = rot + (f32(bi) / 5.0) * 6.2831853; let hOut = 0.70 + f32(bi % 2u) * 0.045;
        let bMid = vec3<f32>(leanX + cos(a) * rOut * 0.54, forkY + (hOut - forkY) * 0.72, sin(a) * rOut * 0.54);
        let bEnd = vec3<f32>(leanX + cos(a) * rOut, hOut, sin(a) * rOut);
        hwEmitCurve(ctx, &cursor, forkPt, bMid, bEnd, baseRad * 0.42, baseRad * 0.12, 4u, barkCol, twigCol, 0.68, 0.94, false);
        for (var si: u32 = 0u; si < 2u; si = si + 1u) {
          let a2 = a + select(-0.52, 0.52, si == 0u);
          let fEnd = bMid + vec3<f32>(cos(a2) * 0.16, 0.085, sin(a2) * 0.16);
          hwEmitCurve(ctx, &cursor, bMid, (bMid + fEnd) * 0.5 + vec3<f32>(0.0, 0.03, 0.0), fEnd, baseRad * 0.18, twigRad * 1.8, 3u, barkCol * 1.04, twigCol * 1.12, 0.76, 1.00, false);
          if (isHeroClose) {
            let ta = a2 + select(-0.42, 0.42, (bi % 2u) == 0u);
            let tEnd = fEnd + vec3<f32>(cos(ta) * 0.075, 0.025, sin(ta) * 0.075);
            hwEmitCurve(ctx, &cursor, fEnd, (fEnd + tEnd) * 0.5, tEnd, twigRad * 1.6, twigRad, 2u, twigCol, twigCol * 1.18, 0.86, 1.06, true);
          }
        }
      }
    }
  } else {
    let stemN = select(5u, 6u, variant == 1u);
    let stemR = clamp(treeW * 0.032, 0.045, 0.36);
    for (var si: u32 = 0u; si < stemN; si = si + 1u) {
      let a = rot + (f32(si) / f32(stemN)) * 6.2831853;
      let sH = 0.34 + f32(variant) * 0.03 + f32(si % 2u) * 0.05;
      let sEnd = vec3<f32>(cos(a) * 0.22, sH, sin(a) * 0.22);
      hwEmitCurve(ctx, &cursor, vec3<f32>(0.0, -0.015, 0.0), vec3<f32>(cos(a + 0.22) * 0.12, sH * 0.56, sin(a + 0.22) * 0.12),
        sEnd, stemR, stemR * 0.30, 4u, barkCol, twigCol, 0.44, 0.84, false);
      for (var ti: u32 = 0u; ti < 2u; ti = ti + 1u) {
        let ta = a + select(-0.55, 0.55, ti == 0u);
        let tEnd = sEnd + vec3<f32>(cos(ta) * 0.10, 0.11, sin(ta) * 0.10);
        hwEmitCurve(ctx, &cursor, sEnd, (sEnd + tEnd) * 0.5 + vec3<f32>(0.0, 0.025, 0.0), tEnd, stemR * 0.30, twigRad * 1.4, 2u, twigCol * 0.90, twigCol * 1.15, 0.76, 1.00, true);
        if (isHeroClose) {
          let fa = ta + select(-0.46, 0.46, ti == 0u);
          let fEnd = tEnd + vec3<f32>(cos(fa) * 0.058, 0.042, sin(fa) * 0.058);
          hwEmitCurve(ctx, &cursor, tEnd, (tEnd + fEnd) * 0.5, fEnd, twigRad * 1.4, twigRad, 1u, twigCol, twigCol * 1.20, 0.84, 1.06, true);
        }
      }
    }
  }
}
