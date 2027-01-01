// Zook Astro — Procedural 3DGS Hero Tree Fissured Bark Plates, Moss/Lichen & Curved Level-2/3 Twigs (WGSL)
//
// Portions adapted from Gaussian-Splat-Lite (`wind-maple/wood.js`, `branches.js`, Apache-2.0):
// micro-fissured bark plates (`GRAIN = 1.45` elongated along limb, 0.33x crevices & 1.47x lifted edges),
// root-collar moss & pale lichen flecks hugging the solid Reverse-Z wooden skeleton (`< 38m`),
// sinuous Level-2/3 terminal twigs (5-12 mm) + bud flecks + tropical vines, linear HDR matching `terrainTrees.wgsl`.
//
// Concatenated after `samplePlanet.wgsl` + `planetCellNoise.wgsl`. Uses `canopyEmitBGL`.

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
const HW_BARK_SHAPE: f32 = 0.24;
const HW_TWIG_SHAPE: f32 = 0.14;
const HW_GRAIN: f32 = 1.45;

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
  barkCol: vec3<f32>, mossCol: vec3<f32>, lichenCol: vec3<f32>, twigCol: vec3<f32>, budCol: vec3<f32>,
  L: vec3<f32>, skyAmbient: vec3<f32>, starTint: vec3<f32>, atmoFogColor: vec3<f32>,
  expFogT: f32, endSlot: u32, seed: u32,
};

fn hwHash1(n: u32) -> f32 {
  var x = ((n >> 16u) ^ n) * 0x45d9f3bu;
  x = ((x >> 16u) ^ x) * 0x45d9f3bu;
  return f32(((x >> 16u) ^ x) & 0x00ffffffu) / 16777216.0;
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
    let dt = timeSec - select(select(select(gt.x, gt.y, k == 1u), gt.z, k == 2u), gt.w, k == 3u);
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

fn hwQuadBez(p0: vec3<f32>, p1: vec3<f32>, p2: vec3<f32>, t: f32) -> vec3<f32> {
  let u1 = 1.0 - t;
  return p0 * (u1 * u1) + p1 * (2.0 * u1 * t) + p2 * (t * t);
}

fn hwWriteSplatRaw(
  ctx: HwTreeCtx, cursor: ptr<function, u32>, pos: vec3<f32>, shapeAmt: f32,
  scaleV: vec3<f32>, q: vec4<f32>, nrm: vec3<f32>, colIn: vec3<f32>, ao: f32, alpha: f32
) {
  let slot = *cursor;
  if (slot >= ctx.endSlot) { return; }
  *cursor = slot + 1u;
  let hAbove = max(0.0, pos.y - ctx.anchorPos.y);
  let rootAO = mix(0.42, 1.0, smoothstep(0.0, ctx.treeH * 0.24, hAbove));
  let canopyShad = hwSampleCanopyShadow(pos.x, -pos.z, hAbove);
  let ndl = max(0.0, dot(nrm, ctx.L)) * canopyShad;
  let wrap = max(0.0, (dot(nrm, ctx.L) + 0.30) / 1.30) * 0.20 * canopyShad;
  let skyTop = smoothstep(-0.22, 0.85, nrm.y);
  let coolAmb = ctx.skyAmbient * vec3<f32>(0.78, 0.88, 1.12) * (0.28 + 0.30 * skyTop) * (0.50 + 0.50 * canopyShad);
  // Deep linear HDR wood tone matched directly to `terrainTrees.wgsl`
  var lit = colIn * (ao * rootAO) * (coolAmb + ctx.starTint * (ndl * 1.48 + wrap));
  lit = lit / (vec3<f32>(0.88) + lit * 0.35);
  lit = clamp(mix(max(lit, vec3<f32>(0.0)), ctx.atmoFogColor, ctx.expFogT), vec3<f32>(0.0), vec3<f32>(16.0));
  splatPosShape[slot] = vec4<f32>(pos, shapeAmt);
  splatAttrs[slot] = SplatAttr(
    vec4<f32>(max(scaleV, vec3<f32>(0.002)), clamp(alpha, 0.0, 1.0)),
    vec4<u32>(pack2x16float(q.xy), pack2x16float(q.zw), pack2x16float(lit.rg), pack2x16float(vec2<f32>(lit.b, 0.0)))
  );
}

// Micro-fissured bark plates hugging the exact solid Reverse-Z trunk/bough mesh (NEVER core blobs!).
fn hwEmitBarkShell(
  ctx: HwTreeCtx, cursor: ptr<function, u32>, u0: vec3<f32>, u1: vec3<f32>, u2: vec3<f32>,
  r0Unit: f32, r1Unit: f32, segs: u32, flareBase: f32, bulge: f32, stripN: u32, allowMossLichen: bool
) {
  let invN = 1.0 / max(1.0, f32(segs));
  var prevW = hwUnitToWorld(ctx, u0);
  for (var i: u32 = 0u; i < segs; i = i + 1u) {
    let t1 = f32(i + 1u) * invN;
    let tm = (f32(i) + 0.5) * invN;
    let nextW = hwUnitToWorld(ctx, hwQuadBez(u0, u1, u2, t1));
    let diff = nextW - prevW;
    let rawLen = length(diff);
    let segLen = max(rawLen, 0.02);
    let axisX = select(vec3<f32>(0.0, 1.0, 0.0), diff / rawLen, rawLen > 1e-4);
    let refV = select(vec3<f32>(1.0, 0.0, 0.0), vec3<f32>(0.0, 1.0, 0.0), abs(axisX.y) < 0.88);
    let axisY = normalize(cross(refV, axisX));
    let axisZ = normalize(cross(axisX, axisY));
    let midPos = (prevW + nextW) * 0.5;
    // Exact mesh radius at tm (matches `terrainTreeMesh.ts` flare/bulge so plates sit crisply on surface!)
    let flare = flareBase * pow(1.0 - tm, 3.0);
    let swell = bulge * sin(tm * 3.14159);
    let rMesh = max(0.015, mix(r0Unit, r1Unit, pow(tm, 0.85)) * (1.0 + flare + swell) * ctx.treeW);

    for (var k: u32 = 0u; k < stripN; k = k + 1u) {
      let kh = hwHash1(ctx.seed + i * 211u + k * 733u + (*cursor) * 7u);
      let kh2 = hwHash1(ctx.seed + i * 419u + k * 911u + 13u);
      let ang = (f32(k) / f32(stripN)) * 6.2831853 + tm * 0.86 + (kh - 0.5) * 0.34;
      let radDir = normalize(axisY * cos(ang) + axisZ * sin(ang));
      let tanDir = normalize(cross(radDir, axisX));
      let qStrip = hwQuatFromBasis(axisX, tanDir, radDir);

      // Classify micro-surface feature: root-collar moss, pale lichen fleck, dark crevice (0.33x), or sunlit lifted bark edge (1.47x)
      let isMoss = allowMossLichen && tm < 0.34 && kh2 > 0.70 && dot(radDir, ctx.L) < 0.35;
      let isLichen = allowMossLichen && !isMoss && tm > 0.14 && tm < 0.86 && kh2 > 0.90;
      let isCrevice = !isMoss && !isLichen && ((k + i) % 2u) == 0u;
      let radLift = select(select(1.045, 1.012, isCrevice), 1.056, isMoss || isLichen);
      let axialJit = (kh2 - 0.5) * segLen * 0.38;
      let stripPos = midPos + axisX * axialJit + radDir * (rMesh * radLift);

      let plateW = max(clamp((rMesh * 6.2831853 / f32(stripN)) * 0.38 * ctx.sizeMul, 0.014, 0.068), ctx.aaFloor * 0.56);
      // GRAIN = 1.45 elongated along limb axis for crisp vertical fissured bark plates
      var plateLen = max(clamp(plateW * HW_GRAIN * (1.28 + kh * 0.52), 0.028, min(segLen * 0.62, 0.22)), ctx.aaFloor * 0.74);
      var plateWOut = select(plateW, plateW * 0.62, isCrevice);
      var plateThick = max(clamp(plateW * 0.34, 0.007, 0.024), ctx.aaFloor * 0.40);

      var plateCol = ctx.barkCol * select(1.47, 0.33, isCrevice) * (0.90 + kh * 0.22);
      var plateAO = select(mix(0.84, 1.12, tm * 0.45 + kh * 0.55), mix(0.42, 0.62, kh), isCrevice);
      if (isMoss) {
        plateCol = ctx.mossCol * (0.84 + kh * 0.32);
        plateLen = plateW * 1.12;
        plateWOut = plateW * 0.96;
        plateAO = mix(0.72, 0.96, kh);
      } else if (isLichen) {
        plateCol = ctx.lichenCol * (0.92 + kh * 0.20);
        plateLen = plateW * 0.76;
        plateWOut = plateW * 0.72;
        plateThick = plateThick * 0.72;
        plateAO = 1.04;
      }
      hwWriteSplatRaw(ctx, cursor, stripPos, HW_BARK_SHAPE, vec3<f32>(plateLen, plateWOut, plateThick), qStrip, normalize(radDir + vec3<f32>(0.0, 0.14, 0.0)), plateCol, plateAO, 0.94);
    }
    prevW = nextW;
  }
}

// Sinuous curved Level-2 / Level-3 twigs (5-12 mm) + optional terminal bud fleck at tip
fn hwEmitTwigCurve(
  ctx: HwTreeCtx, cursor: ptr<function, u32>, u0: vec3<f32>, u1: vec3<f32>, u2: vec3<f32>,
  r0M: f32, r1M: f32, segs: u32, colA: vec3<f32>, colB: vec3<f32>, ao0: f32, ao1: f32, addBud: bool
) {
  let invN = 1.0 / max(1.0, f32(segs));
  var prevW = hwUnitToWorld(ctx, u0);
  var lastAxis = vec3<f32>(0.0, 1.0, 0.0);
  for (var i: u32 = 0u; i < segs; i = i + 1u) {
    let t1 = f32(i + 1u) * invN;
    let tm = (f32(i) + 0.5) * invN;
    let nextW = hwUnitToWorld(ctx, hwQuadBez(u0, u1, u2, t1));
    let diff = nextW - prevW;
    let rawLen = length(diff);
    let segLen = max(rawLen, 0.015);
    let axisX = select(vec3<f32>(0.0, 1.0, 0.0), diff / rawLen, rawLen > 1e-4);
    lastAxis = axisX;
    let refV = select(vec3<f32>(1.0, 0.0, 0.0), vec3<f32>(0.0, 1.0, 0.0), abs(axisX.y) < 0.88);
    let axisY = normalize(cross(refV, axisX));
    let axisZ = normalize(cross(axisX, axisY));
    let q = hwQuatFromBasis(axisX, axisY, axisZ);
    let nrm = normalize(vec3<f32>(axisY.x * 0.25 + ctx.L.x * 0.40, 0.54 + abs(axisZ.y) * 0.32, axisY.z * 0.25 + ctx.L.z * 0.40));
    let jitter = 0.88 + 0.24 * hwHash1(ctx.seed + i * 317u + (*cursor) * 19u);
    let sx = max(segLen * 0.58, ctx.aaFloor * 0.90);
    let rSc = max(clamp(mix(r0M, r1M, tm), 0.0045, 0.014) * ctx.sizeMul, ctx.aaFloor * 0.62);
    hwWriteSplatRaw(ctx, cursor, (prevW + nextW) * 0.5, HW_TWIG_SHAPE, vec3<f32>(sx, rSc, rSc), q, nrm, mix(colA, colB, tm) * jitter, mix(ao0, ao1, tm), 0.96);
    prevW = nextW;
  }
  if (addBud) {
    let refV = select(vec3<f32>(1.0, 0.0, 0.0), vec3<f32>(0.0, 1.0, 0.0), abs(lastAxis.y) < 0.88);
    let axisY = normalize(cross(refV, lastAxis));
    let qBud = hwQuatFromBasis(lastAxis, axisY, normalize(cross(lastAxis, axisY)));
    let bS = max(0.012 * ctx.sizeMul, ctx.aaFloor * 0.72);
    hwWriteSplatRaw(ctx, cursor, prevW + lastAxis * (bS * 0.4), HW_BARK_SHAPE, vec3<f32>(bS * 1.25, bS * 0.62, bS * 0.62), qBud, normalize(lastAxis + vec3<f32>(0.0, 0.45, 0.0)), ctx.budCol, 1.04, 0.92);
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
  if (camDist >= 38.0 * lodScale) { return; }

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
  let isUltraClose = camDist < 22.0 * lodScale;
  let stripN: u32 = select(6u, 8u, isUltraClose);
  var needCount: u32 = 96u;
  if (biome == 0u) { needCount = select(204u, 260u, isUltraClose); }
  else if (biome == 1u) { needCount = select(176u, 272u, isUltraClose); }
  else if (biome == 2u) { needCount = select(select(168u, 148u, variant == 1u), select(224u, 176u, variant == 1u), isUltraClose); }
  else if (biome == 3u) { needCount = select(164u, 224u, isUltraClose); }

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

  // Match linear HDR bark grounding directly to `terrainTrees.wgsl` (`u.landLow.rgb * barkScale`)
  var barkScale: f32 = 0.44;
  var barkTint = vec3<f32>(0.92, 0.86, 0.78);
  var twigCol = mix(vec3<f32>(0.42, 0.17, 0.10), vec3<f32>(0.18, 0.44, 0.50), alienFac);
  var budCol = mix(vec3<f32>(0.56, 0.24, 0.14), vec3<f32>(0.24, 0.68, 0.62), alienFac);
  if (biome == 0u) {
    barkScale = 0.38;
    barkTint = mix(vec3<f32>(0.88, 0.76, 0.68), vec3<f32>(0.68, 0.84, 0.98), max(cryoFac * 0.72, alienFac * 0.55));
    twigCol = mix(vec3<f32>(0.30, 0.20, 0.14), vec3<f32>(0.26, 0.42, 0.48), max(cryoFac * 0.55, alienFac * 0.55));
    budCol = mix(u.flora.rgb * 0.75, u.ice.rgb * 0.86, cryoFac * 0.68);
  } else if (biome == 1u) {
    barkScale = select(0.46, 0.86, variant == 2u);
    barkTint = select(mix(vec3<f32>(0.86, 0.78, 0.70), vec3<f32>(0.60, 0.78, 0.88), alienFac), mix(vec3<f32>(1.18, 1.14, 1.08), vec3<f32>(0.82, 0.98, 1.06), alienFac), variant == 2u);
    twigCol = mix(vec3<f32>(0.44, 0.16, 0.09), vec3<f32>(0.18, 0.46, 0.54), alienFac);
    budCol = mix(vec3<f32>(0.64, 0.22, 0.12), vec3<f32>(0.32, 0.82, 0.74), alienFac);
  } else if (biome == 2u) {
    barkScale = 0.36;
    barkTint = select(mix(vec3<f32>(0.92, 0.90, 0.82), vec3<f32>(0.76, 0.96, 0.82), 0.35), vec3<f32>(0.88, 0.78, 0.68), variant == 1u);
    twigCol = mix(u.flora.rgb * vec3<f32>(0.38, 0.64, 0.28), vec3<f32>(0.18, 0.48, 0.40), alienFac);
    budCol = mix(u.flora.rgb * vec3<f32>(0.65, 1.02, 0.42), vec3<f32>(0.26, 0.86, 0.78), alienFac);
  } else if (biome == 3u) {
    barkScale = select(0.50, 0.62, variant == 1u);
    barkTint = select(vec3<f32>(0.86, 0.78, 0.66), vec3<f32>(0.98, 0.88, 0.76), variant == 1u);
    twigCol = mix(vec3<f32>(0.36, 0.24, 0.15), vec3<f32>(0.22, 0.38, 0.42), alienFac);
    budCol = mix(vec3<f32>(0.54, 0.46, 0.24), vec3<f32>(0.28, 0.66, 0.56), alienFac);
  } else {
    barkScale = 0.48;
    barkTint = mix(vec3<f32>(0.94, 0.86, 0.74), vec3<f32>(0.72, 0.86, 0.94), alienFac);
    twigCol = mix(vec3<f32>(0.42, 0.30, 0.20), vec3<f32>(0.26, 0.48, 0.56), alienFac);
    budCol = mix(vec3<f32>(0.74, 0.42, 0.46), vec3<f32>(0.32, 0.84, 0.78), alienFac);
  }
  let barkCol = max(u.landLow.rgb * barkScale * barkTint * (0.86 + tint * 0.26), vec3<f32>(0.025));
  let mossCol = mix(u.flora.rgb * vec3<f32>(0.36, 0.58, 0.28), u.ice.rgb * 0.76, cryoFac * 0.65);
  let lichenCol = mix(vec3<f32>(0.54, 0.60, 0.52), mix(u.ice.rgb * 0.86, vec3<f32>(0.44, 0.74, 0.76), alienFac), max(cryoFac * 0.6, alienFac * 0.55));
  twigCol = pow(max(twigCol, vec3<f32>(0.002)), vec3<f32>(1.45)) * 0.74;
  budCol = pow(max(budCol, vec3<f32>(0.002)), vec3<f32>(1.30)) * 0.86;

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
  ctx.sizeMul = clamp(se.env.z, 0.65, 1.65); ctx.barkCol = barkCol; ctx.mossCol = mossCol; ctx.lichenCol = lichenCol;
  ctx.twigCol = twigCol; ctx.budCol = budCol; ctx.L = L;
  ctx.skyAmbient = mix(vec3<f32>(0.05, 0.07, 0.12), mix(u.skyHorizon.rgb, u.atmo.rgb, 0.38), dayFactor * atmo);
  ctx.starTint = mix(vec3<f32>(1.0), u.starColor.rgb, 0.34);
  ctx.atmoFogColor = mix(vec3<f32>(0.016, 0.026, 0.058), u.skyHorizon.rgb * 1.12, dayFactor) * (0.30 + 0.70 * dayFactor);
  ctx.expFogT = expFogT; ctx.endSlot = endSlot; ctx.seed = arch * 196613u + treeIdx * 4099u + 73u;

  var cursor: u32 = baseSlot;
  let rot = f32(variant) * 0.72;
  let twigHi = clamp(treeW * 0.0011, 0.0085, 0.012); // 8.5-12 mm Level-2 shoot base
  let twigLo = clamp(twigHi * 0.52, 0.005, 0.0065);  // 5-6.5 mm Level-3 terminal tip

  if (biome == 0u) {
    let lean = select(select(0.02, -0.04, variant == 1u), 0.075, variant == 2u);
    let wMul = select(select(1.02, 1.24, variant == 1u), 0.90, variant == 2u);
    let r0 = select(0.056, 0.062, variant == 1u);
    let tP0 = vec3<f32>(0.0, -0.01, 0.0); let tP1 = vec3<f32>(lean * 0.52 + 0.014, 0.48, -0.010); let tP2 = vec3<f32>(lean, 0.96, 0.0);
    hwEmitBarkShell(ctx, &cursor, tP0, tP1, tP2, r0, 0.008, 14u, 0.32, 0.0, stripN, true);
    for (var tier: u32 = 0u; tier < 5u; tier = tier + 1u) {
      let ty = 0.20 + f32(tier) * 0.132; let tr = (0.22 - f32(tier) * 0.029) * wMul;
      let tC = hwQuadBez(tP0, tP1, tP2, clamp((ty + 0.01) / 0.97, 0.0, 1.0));
      let bN = select(5u, 4u, tier >= 4u);
      for (var bi: u32 = 0u; bi < bN; bi = bi + 1u) {
        let ba = rot + f32(tier) * 0.62 + (f32(bi) / f32(bN)) * 6.2831853;
        let bMid = tC + vec3<f32>(cos(ba) * tr * 0.56, -0.050, sin(ba) * tr * 0.56);
        let bEnd = tC + vec3<f32>(cos(ba) * tr, -0.022, sin(ba) * tr);
        let lat = vec3<f32>(-sin(ba), 0.008, cos(ba)) * (0.062 * wMul);
        let tA = bEnd + lat * 0.55 + vec3<f32>(cos(ba) * 0.042, 0.016, sin(ba) * 0.042);
        let tB = bEnd - lat * 0.55 + vec3<f32>(cos(ba) * 0.042, 0.016, sin(ba) * 0.042);
        hwEmitTwigCurve(ctx, &cursor, bEnd, (bEnd + tA) * 0.5 + vec3<f32>(0.0, -0.008, 0.0), tA, twigHi, twigLo, 2u, barkCol, twigCol, 0.72, 1.02, isUltraClose);
        hwEmitTwigCurve(ctx, &cursor, bEnd, (bEnd + tB) * 0.5 + vec3<f32>(0.0, -0.008, 0.0), tB, twigHi, twigLo, 2u, barkCol, twigCol, 0.72, 1.02, false);
        if (isUltraClose && tier < 3u) {
          let tC2 = bMid + lat + vec3<f32>(cos(ba) * 0.038, 0.010, sin(ba) * 0.038);
          hwEmitTwigCurve(ctx, &cursor, bMid, (bMid + tC2) * 0.5, tC2, twigHi * 0.9, twigLo, 1u, twigCol, twigCol * 1.15, 0.76, 0.98, false);
        }
      }
    }
  } else if (biome == 1u) {
    let forkH = select(select(0.42, 0.46, variant == 1u), 0.34, variant == 2u);
    let r0 = select(select(0.072, 0.062, variant == 1u), 0.054, variant == 2u);
    let swayX = select(select(0.025, 0.045, variant == 1u), -0.050, variant == 2u);
    let limbN = select(5u, 4u, variant == 2u);
    let spread = select(select(0.31, 0.26, variant == 1u), 0.25, variant == 2u);
    let crownY = select(select(0.68, 0.72, variant == 1u), 0.70, variant == 2u);
    let forkPt = vec3<f32>(swayX, forkH, 0.0);
    hwEmitBarkShell(ctx, &cursor, vec3<f32>(0.0, -0.01, 0.0), vec3<f32>(swayX * 0.45 + 0.020, forkH * 0.52, -0.016), forkPt, r0, r0 * 0.56, 14u, 0.32, 0.0, stripN, true);
    for (var li: u32 = 0u; li < limbN; li = li + 1u) {
      let a = rot + (f32(li) / f32(limbN)) * 6.2831853;
      let pMid = vec3<f32>(swayX + cos(a) * spread * 0.52, forkH + (crownY - forkH) * 0.58, sin(a) * spread * 0.52);
      let pEnd = vec3<f32>(swayX + cos(a) * spread, crownY - 0.03 + f32(li % 2u) * 0.06, sin(a) * spread);
      if (isUltraClose) { hwEmitBarkShell(ctx, &cursor, vec3<f32>(swayX, forkH * 0.92, 0.0), pMid, pEnd, r0 * 0.44, 0.012, 3u, 0.0, 0.0, 4u, false); }
      let s0 = mix(pMid, pEnd, 0.28);
      for (var si: u32 = 0u; si < 2u; si = si + 1u) {
        let a2 = a + select(-0.56, 0.56, si == 0u);
        let sEnd = s0 + vec3<f32>(cos(a2) * 0.145, 0.145 + f32(si) * 0.035, sin(a2) * 0.145);
        for (var ti: u32 = 0u; ti < 3u; ti = ti + 1u) {
          let ta = a2 + (f32(ti) - 1.0) * 0.48;
          let tEnd = sEnd + vec3<f32>(cos(ta) * 0.082, 0.056 + f32(ti % 2u) * 0.022, sin(ta) * 0.082);
          hwEmitTwigCurve(ctx, &cursor, sEnd, (sEnd + tEnd) * 0.5 + vec3<f32>(0.0, 0.020, 0.0), tEnd, twigHi, twigLo, 2u, twigCol * 0.88, twigCol * 1.20, 0.80, 1.08, isUltraClose && ti == 1u);
        }
      }
      // Level-2/3 terminal fork off each primary bough tip
      let pa = a + select(-0.34, 0.34, (li % 2u) == 0u);
      let pTwig = pEnd + vec3<f32>(cos(pa) * 0.080, 0.048, sin(pa) * 0.080);
      hwEmitTwigCurve(ctx, &cursor, pEnd, (pEnd + pTwig) * 0.5 + vec3<f32>(0.0, 0.018, 0.0), pTwig, twigHi * 1.05, twigLo, 2u, barkCol * 1.05, twigCol * 1.18, 0.78, 1.06, isUltraClose);
    }
  } else if (biome == 2u) {
    if (variant == 1u) {
      let top = vec3<f32>(0.138, 0.80, -0.028);
      hwEmitBarkShell(ctx, &cursor, vec3<f32>(0.0, -0.01, 0.0), vec3<f32>(0.11, 0.42, -0.008), top, 0.056, 0.026, 14u, 0.26, 0.0, stripN, true);
      for (var fi: u32 = 0u; fi < 10u; fi = fi + 1u) {
        let a = rot + (f32(fi) / 10.0) * 6.2831853; let rise = select(0.05, 0.11, (fi % 2u) == 0u);
        let fEnd = top + vec3<f32>(cos(a) * 0.39, rise * 0.42 - 0.15, sin(a) * 0.39);
        let fTip = fEnd + vec3<f32>(cos(a) * 0.055, -0.048, sin(a) * 0.055);
        hwEmitTwigCurve(ctx, &cursor, mix(top, fEnd, 0.65), fEnd, fTip, twigHi * 1.1, twigLo, 3u, twigCol * 0.88, twigCol * 1.16, 0.80, 1.06, false);
      }
    } else {
      let leanX = select(0.03, -0.04, variant == 2u); let topY = select(0.70, 0.74, variant == 2u);
      let r0 = select(0.062, 0.068, variant == 2u); let crownPt = vec3<f32>(leanX, topY, 0.0);
      hwEmitBarkShell(ctx, &cursor, vec3<f32>(0.0, -0.01, 0.0), vec3<f32>(leanX * 0.55, topY * 0.50, 0.015), crownPt, r0, r0 * 0.46, 14u, 0.34, 0.0, stripN, true);
      for (var bi: u32 = 0u; bi < 5u; bi = bi + 1u) {
        let a = rot + (f32(bi) / 5.0) * 6.2831853; let reach = 0.28 + f32(bi % 2u) * 0.045;
        let bMid = vec3<f32>(leanX + cos(a) * reach * 0.54, topY + 0.055, sin(a) * reach * 0.54);
        let bEnd = vec3<f32>(leanX + cos(a) * reach, topY + 0.05 + f32(bi % 2u) * 0.045, sin(a) * reach);
        if (isUltraClose) { hwEmitBarkShell(ctx, &cursor, vec3<f32>(leanX, topY - 0.06, 0.0), bMid, bEnd, r0 * 0.38, 0.011, 3u, 0.0, 0.0, 3u, false); }
        for (var ti: u32 = 0u; ti < 2u; ti = ti + 1u) {
          let ta = a + select(-0.48, 0.48, ti == 0u);
          let tEnd = bEnd + vec3<f32>(cos(ta) * 0.088, 0.056, sin(ta) * 0.088);
          hwEmitTwigCurve(ctx, &cursor, bEnd, (bEnd + tEnd) * 0.5 + vec3<f32>(0.0, 0.022, 0.0), tEnd, twigHi, twigLo, 2u, twigCol * 0.86, twigCol * 1.16, 0.82, 1.06, isUltraClose && ti == 0u);
        }
        // Swaying hanging tropical vines draped from emergent rainforest boughs
        let vStart = mix(bMid, bEnd, 0.42);
        let vSw = sin(timeSec * (1.75 + windStr * 0.85) + f32(bi) * 1.7 + swayPh) * (0.030 + windStr * 0.028);
        hwEmitTwigCurve(ctx, &cursor, vStart, vStart + vec3<f32>(vSw * 0.55, -0.18, vSw * 0.35), vStart + vec3<f32>(vSw * 1.45, -0.36, -vSw * 0.65), twigHi * 1.05, twigLo, 5u, twigCol * 0.72, twigCol * 1.08, 0.64, 0.92, false);
      }
    }
  } else if (biome == 3u) {
    // Exact alignment with `terrainTreeMesh.ts`: v=0 Umbrella Acacia, v=1 Baobab Savanna, v=2 Dual-Parasol Thorn
    let isBaobab = variant == 1u;
    let leanX = select(select(-0.03, 0.03, isBaobab), 0.05, variant == 2u);
    let forkY = select(0.45, 0.60, isBaobab);
    let r0 = select(select(0.052, 0.106, isBaobab), 0.048, variant == 2u);
    let forkPt = vec3<f32>(leanX, forkY, 0.0);
    let midPt = select(vec3<f32>(leanX * 0.6 - 0.022, forkY * 0.52, 0.020), vec3<f32>(leanX * 0.5, forkY * 0.5, 0.012), isBaobab);
    hwEmitBarkShell(ctx, &cursor, vec3<f32>(0.0, -0.01, 0.0), midPt, forkPt, r0, r0 * select(0.58, 0.68, isBaobab), 14u, 0.28, select(0.0, 0.34, isBaobab), stripN, true);
    let rOut = select(select(0.32, 0.24, isBaobab), 0.27, variant == 2u);
    for (var bi: u32 = 0u; bi < 5u; bi = bi + 1u) {
      let a = rot + (f32(bi) / 5.0) * 6.2831853;
      let hOut = select(select(0.69 + f32(bi % 2u) * 0.045, 0.81, variant == 2u && (bi % 2u) == 0u), 0.80 + f32(bi % 2u) * 0.04, isBaobab);
      let bMid = vec3<f32>(leanX + cos(a) * rOut * 0.54, forkY + (hOut - forkY) * select(0.72, 0.55, isBaobab), sin(a) * rOut * 0.54);
      let bEnd = vec3<f32>(leanX + cos(a) * rOut, hOut, sin(a) * rOut);
      if (isUltraClose) { hwEmitBarkShell(ctx, &cursor, vec3<f32>(leanX, forkY * 0.92, 0.0), bMid, bEnd, r0 * select(0.40, 0.38, isBaobab), 0.011, 3u, 0.0, 0.0, 3u, false); }
      for (var si: u32 = 0u; si < 2u; si = si + 1u) {
        let a2 = a + select(-0.52, 0.52, si == 0u);
        let fEnd = bMid + vec3<f32>(cos(a2) * select(0.155, 0.11, isBaobab), select(0.08, 0.12, isBaobab), sin(a2) * select(0.155, 0.11, isBaobab));
        let ta = a2 + select(-0.38, 0.38, (bi % 2u) == 0u);
        let tEnd = fEnd + vec3<f32>(cos(ta) * 0.078, select(0.024, 0.052, isBaobab), sin(ta) * 0.078);
        hwEmitTwigCurve(ctx, &cursor, fEnd, (fEnd + tEnd) * 0.5 + vec3<f32>(0.0, 0.015, 0.0), tEnd, twigHi, twigLo, 2u, twigCol * 0.90, twigCol * 1.18, 0.84, 1.06, isUltraClose && si == 0u);
      }
      let pTip = bEnd + vec3<f32>(cos(a) * 0.070, select(0.020, 0.045, isBaobab), sin(a) * 0.070);
      hwEmitTwigCurve(ctx, &cursor, bEnd, (bEnd + pTip) * 0.5 + vec3<f32>(0.0, 0.012, 0.0), pTip, twigHi, twigLo, 2u, barkCol * 1.04, twigCol * 1.16, 0.80, 1.04, false);
    }
  } else {
    let stemN = select(5u, 6u, variant == 1u);
    for (var si: u32 = 0u; si < stemN; si = si + 1u) {
      let a = rot + (f32(si) / f32(stemN)) * 6.2831853;
      let sH = 0.32 + f32(variant) * 0.035 + f32(si % 2u) * 0.045;
      let sMid = vec3<f32>(cos(a + 0.22) * 0.11, sH * 0.56, sin(a + 0.22) * 0.11);
      let sEnd = vec3<f32>(cos(a) * 0.22, sH, sin(a) * 0.22);
      hwEmitBarkShell(ctx, &cursor, vec3<f32>(0.0, -0.01, 0.0), sMid, sEnd, 0.030, 0.010, 3u, 0.22, 0.0, 3u, si < 2u);
      for (var ti: u32 = 0u; ti < 2u; ti = ti + 1u) {
        let ta = a + select(-0.55, 0.55, ti == 0u);
        let t0 = sEnd + vec3<f32>(cos(ta) * 0.10, 0.105, sin(ta) * 0.10);
        let fa = ta + select(-0.42, 0.42, ti == 0u);
        let fEnd = t0 + vec3<f32>(cos(fa) * 0.062, 0.044, sin(fa) * 0.062);
        hwEmitTwigCurve(ctx, &cursor, t0, (t0 + fEnd) * 0.5 + vec3<f32>(0.0, 0.014, 0.0), fEnd, twigHi * 0.85, twigLo, 2u, twigCol * 0.90, twigCol * 1.18, 0.80, 1.06, isUltraClose && ti == 0u);
      }
    }
  }

  // Zero-alpha any unused reserved slots so stale frame data can never leak as phantom splats
  while (cursor < endSlot) {
    splatPosShape[cursor] = vec4<f32>(0.0);
    splatAttrs[cursor] = SplatAttr(vec4<f32>(0.001, 0.001, 0.001, 0.0), vec4<u32>(0u));
    cursor = cursor + 1u;
  }
}
