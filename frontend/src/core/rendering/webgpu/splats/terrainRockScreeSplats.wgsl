// Zook Astro — Procedural 3DGS Rock Collar Scree, Pebbles, Moss & Snow Fillets (WGSL)
//
// Emits 12–32 distance-LOD'd micro-splats around close-up boulder bases (`camDist < 72 m`)
// so sculpted rocks blend seamlessly into grass, scree, or snowdrifts with natural contact AO.
// Uses explicit `rockScreeEmitBGL` (5 storage buffers, strictly <= 7 per compute stage).

struct TerrainUniforms {
  viewProj: mat4x4<f32>, planet: PlanetParams, anchorDir: vec4<f32>, east: vec4<f32>, north: vec4<f32>,
  cameraMeta: vec4<f32>, sunDir: vec4<f32>, flags: vec4<f32>, oceanDeep: vec4<f32>, oceanShallow: vec4<f32>,
  landLow: vec4<f32>, landHigh: vec4<f32>, flora: vec4<f32>, ice: vec4<f32>, atmo: vec4<f32>,
  starColor: vec4<f32>, skyHorizon: vec4<f32>, extra: vec4<f32>, anchorCell: vec4<i32>, anchorFrac: vec4<f32>,
  tileRelCam: vec4<f32>, colonyMeta: vec4<f32>, colonyColor: vec4<f32>, colonyStyle: vec4<f32>,
  auroraLight: vec4<f32>, auroraDir: vec4<f32>,
};

struct SplatEmitUniforms {
  counts: vec4<u32>, treeCfg: vec4<u32>, env: vec4<f32>, camMeta: vec4<f32>, windMeta: vec4<f32>,
  gustTimes: vec4<f32>, cloudColor: vec4<f32>, wake0: vec4<f32>, wake1: vec4<f32>, wake2: vec4<f32>,
  extraCounts: vec4<u32>, shadowOriginSpan: vec4<f32>,
};

struct RockInstance {
  posAndScale: vec4<f32>,        // .x=dxEastM, .y=heightM-sinkM, .z=dzNorthM, .w=radiusM
  yawTintCapVar: vec4<f32>,      // .x=yaw, .y=tint, .z=capBiome(0=dust,1=moss,2=snow), .w=varId+1
  terrainNormalBlend: vec4<f32>, // .xyz=terrainN, .w=upBlend
};

struct SplatAttr { scaleAlpha: vec4<f32>, quatColor: vec4<u32>, };

const RS_MAX_PER_VAR: u32 = 4096u;
const RS_MAX_DIST_M: f32 = 135.0;

@group(0) @binding(0) var<uniform> u: TerrainUniforms;
@group(0) @binding(1) var<uniform> se: SplatEmitUniforms;
@group(0) @binding(2) var<storage, read> rockInstances: array<RockInstance>;
@group(0) @binding(3) var<storage, read> rockIndirectArgs: array<u32>;
@group(0) @binding(4) var<storage, read_write> splatPosShape: array<vec4<f32>>;
@group(0) @binding(5) var<storage, read_write> splatAttrs: array<SplatAttr>;
@group(0) @binding(6) var<storage, read_write> emittedCount: atomic<u32>;

fn rsHash1(n: u32) -> f32 {
  var x = ((n >> 16u) ^ n) * 0x45d9f3bu;
  x = ((x >> 16u) ^ x) * 0x45d9f3bu;
  return f32(((x >> 16u) ^ x) & 0x00ffffffu) / 16777216.0;
}

fn rsHash3(seed: u32) -> vec3<f32> {
  return vec3<f32>(
    rsHash1(seed * 747796405u + 2891336453u),
    rsHash1(seed * 277803737u + 1442695041u),
    rsHash1(seed * 374761393u + 668265263u)
  );
}

fn rsQuatFromBasis(c0: vec3<f32>, c1: vec3<f32>, c2: vec3<f32>) -> vec4<f32> {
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

@compute @workgroup_size(64, 1, 1)
fn cs_emit_rock_scree_splats(@builtin(global_invocation_id) gid: vec3<u32>) {
  let varId = gid.y;
  let slotIdx = gid.x;
  if (varId >= 4u || slotIdx >= RS_MAX_PER_VAR || se.camMeta.w > 0.5 || u.flags.w > 0.5) { return; }
  let activeCount = rockIndirectArgs[varId * 5u + 1u];
  if (slotIdx >= activeCount) { return; }

  let inst = rockInstances[varId * RS_MAX_PER_VAR + slotIdx];
  let radiusM = inst.posAndScale.w;
  if (inst.yawTintCapVar.w < 0.5 || radiusM < 0.28) { return; }

  let basePos = vec3<f32>(inst.posAndScale.x, inst.posAndScale.y, -inst.posAndScale.z);
  let sight = basePos + u.tileRelCam.xyz;
  let camDist = length(sight);
  if (camDist > RS_MAX_DIST_M) { return; }

  // Frustum reject with generous radius margin
  if (camDist > radiusM * 2.5 + 2.0) {
    let clip = u.viewProj * vec4<f32>(sight, 1.0);
    let pad = max(radiusM * 2.2, 2.0);
    if (clip.w <= 0.08 || abs(clip.x) > clip.w * 1.25 + pad || abs(clip.y) > clip.w * 1.25 + pad) { return; }
  }

  let emitMax = se.counts.x;
  let lodT = 1.0 - smoothstep(16.0, RS_MAX_DIST_M, camDist);
  let count = u32(clamp(round(mix(12.0, 32.0, lodT) * clamp(radiusM * 0.72, 0.75, 1.35)), 10.0, 34.0));
  let baseSlot = atomicAdd(&emittedCount, count);
  if (baseSlot >= emitMax) { return; }
  let safeCount = min(count, emitMax - baseSlot);

  let N = normalize(inst.terrainNormalBlend.xyz);
  let refV = select(vec3<f32>(0.0, 0.0, 1.0), vec3<f32>(1.0, 0.0, 0.0), abs(N.x) > 0.82);
  let T = normalize(cross(refV, N));
  let B = normalize(cross(N, T));

  let tint = inst.yawTintCapVar.y;
  let capBiome = inst.yawTintCapVar.z;
  let hasBio = u.flags.x > 0.5 && u.flags.z < 0.5;
  let isSnow = capBiome > 1.5;
  let isMoss = capBiome > 0.5 && capBiome <= 1.5 && hasBio;
  let sizeMul = clamp(se.env.z, 0.65, 1.45);
  let aaFloor = camDist * max(max(se.windMeta.y, 0.0006) * 0.25, 0.00022);

  let L = normalize(u.sunDir.xyz);
  let V = normalize(-sight);
  let dayFactor = smoothstep(-0.14, 0.28, L.y);
  let sunVis = smoothstep(-0.06, 0.14, L.y);
  let atmo = clamp(u.cameraMeta.y, 0.0, 1.0);
  let starTint = mix(vec3<f32>(1.0), u.starColor.rgb, 0.30);
  let skyAmb = mix(vec3<f32>(0.026, 0.036, 0.058), mix(u.skyHorizon.rgb, u.atmo.rgb, 0.34), dayFactor * atmo);
  let iblAmb = mix(skyAmb * (0.34 + 0.28 * max(0.0, N.y)), envEvalSHDiffuse(N) * 0.80, clamp(envU.iblMeta.x * 0.72, 0.0, 0.72));
  let aurTop = u.auroraLight.rgb * (0.30 + 0.70 * max(0.0, dot(N, u.auroraDir.xyz)));
  let ndl = max(0.0, dot(N, L)) * sunVis * envSunTransmittance();
  let csm = envEvalCsmShadow(sight, camDist, N, L);
  let sec = envEvalSecondaryLights(N, V, 0.75, 0.12, 0.0, 1.0);

  let pressureBar = max(0.0, u.cameraMeta.z);
  let fogDensity = smoothstep(0.005, 0.12, pressureBar) * clamp(atmo * 0.92 + clamp(log2(1.0 + pressureBar) * 0.22, 0.0, 0.55), 0.0, 0.98);
  let expFogT = clamp((1.0 - exp(-camDist * (2.5 / max(u.extra.x, 1200.0)))) * fogDensity, 0.0, 0.96);
  let atmoFogCol = mix(vec3<f32>(0.016, 0.026, 0.058), u.skyHorizon.rgb * 0.86, dayFactor) * (0.30 + 0.70 * dayFactor) + u.auroraLight.rgb * (0.14 * (1.0 - dayFactor));

  let rockBase = mix(u.landHigh.rgb * 0.68, u.landLow.rgb * 0.62, 0.45) * mix(vec3<f32>(0.86, 0.90, 0.98), vec3<f32>(1.14, 1.04, 0.90), tint);
  let mossBase = mix(u.flora.rgb * 0.62, u.landLow.rgb * 0.54, 0.28);
  let snowBase = mix(u.ice.rgb, vec3<f32>(0.96, 0.98, 1.0), 0.55);
  let seedBase = (varId * 4099u + slotIdx * 7919u) ^ u.planet.planetSeed;
  let distFade = 1.0 - smoothstep(RS_MAX_DIST_M * 0.62, RS_MAX_DIST_M, camDist);

  // Sit collar slightly above sunk rock origin (`sinkM ~ 0.18..0.28 * radiusM`) along ground normal
  let collarCenter = basePos + N * (radiusM * 0.21);

  for (var i: u32 = 0u; i < safeCount; i = i + 1u) {
    let h = rsHash3(seedBase + i * 2654435761u);
    let h2 = rsHash3(seedBase + i * 2246822519u + 17u);
    let ang = (f32(i) / f32(count)) * 6.2831853 + (h.x - 0.5) * 0.72 + inst.yawTintCapVar.x;
    let ringR = radiusM * mix(0.58, 1.18, h.y);
    let radialDir = T * cos(ang) + B * sin(ang);
    let liftM = select(0.01 + h.z * 0.035, 0.02 + h.z * 0.07 * radiusM * 0.35, h2.x > 0.52);
    let p = collarCenter + radialDir * ringR + N * liftM;

    var albedo = rockBase * mix(0.72, 1.18, h2.y);
    var shapeAmt: f32 = 0.78;
    var sc: vec3<f32>;
    var alpha: f32 = 0.94;
    let baseChip = clamp(mix(0.024, 0.095, h.z * h.z) * clamp(radiusM * 0.58, 0.65, 1.45), 0.020, 0.135) * sizeMul;

    if (isSnow && h2.x > 0.38) {
      albedo = snowBase * mix(0.84, 1.04, h2.y);
      shapeAmt = 0.42;
      sc = vec3<f32>(baseChip * 1.9, baseChip * 0.38, baseChip * 1.4);
      alpha = 0.66;
    } else if (isMoss && h2.x > 0.44) {
      albedo = mossBase * mix(0.72, 1.16, h2.y);
      shapeAmt = 0.44;
      sc = vec3<f32>(baseChip * 1.65, baseChip * 0.45, baseChip * 1.25);
      alpha = 0.72;
    } else {
      // Crisp angular scree pebbles & rock chips hugging the boulder collar
      sc = vec3<f32>(baseChip * (1.05 + h2.y * 0.55), baseChip * (0.34 + h2.z * 0.24), baseChip * (0.78 + h.x * 0.38));
      alpha = 0.95;
    }

    // Contact AO darkens chips tucked right against the rock base
    let ao = mix(0.46, 1.0, smoothstep(0.66, 1.38, ringR / max(0.01, radiusM)));
    var lit = albedo * ao * (iblAmb + aurTop + sec.diff + starTint * ndl * 1.18 * csm) + sec.spec * 0.35;
    lit = lit / (vec3<f32>(0.88) + lit * 0.32);
    lit = clamp(mix(max(lit, vec3<f32>(0.0)), atmoFogCol, expFogT), vec3<f32>(0.0), vec3<f32>(12.0));

    let spin = h2.z * 6.2831853;
    let cA = cos(spin);
    let sA = sin(spin);
    let q = rsQuatFromBasis(T * cA + B * sA, N, B * cA - T * sA);
    let outSc = max(sc, vec3<f32>(aaFloor * 0.95));

    let slot = baseSlot + i;
    splatPosShape[slot] = vec4<f32>(p, shapeAmt);
    splatAttrs[slot] = SplatAttr(
      vec4<f32>(outSc, clamp(alpha * distFade, 0.0, 1.0)),
      vec4<u32>(pack2x16float(q.xy), pack2x16float(q.zw), pack2x16float(lit.rg), pack2x16float(vec2<f32>(lit.b, 0.0)))
    );
  }
}
