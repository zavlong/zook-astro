// Zook Astro — Procedural 3DGS Full-Splat Biome Understory Shrubs, Ferns & Scrub Emitter (WGSL)
//
// Portions adapted from Gaussian-Splat-Lite (`wind-maple`, `storm-meadow`, Apache-2.0):
// sweeping pinnate fern rosettes, woody forest bushes, flowering / alien bioluminescent spore
// shrubs, frost-dusted cryo-juniper, fountain savanna grass plumes, and arid sagebrush.
//
// Concatenated after `samplePlanet.wgsl` + `planetCellNoise.wgsl`.
// Reuses `canopyEmitBGL` (`bindings 0..6`, binding 2 = `shrubInstances`, binding 3 = `shrubIndirectArgs`).

struct TerrainUniforms {
  viewProj: mat4x4<f32>, planet: PlanetParams, anchorDir: vec4<f32>, east: vec4<f32>, north: vec4<f32>,
  cameraMeta: vec4<f32>, sunDir: vec4<f32>, flags: vec4<f32>, oceanDeep: vec4<f32>, oceanShallow: vec4<f32>,
  landLow: vec4<f32>, landHigh: vec4<f32>, flora: vec4<f32>, ice: vec4<f32>, atmo: vec4<f32>,
  starColor: vec4<f32>, skyHorizon: vec4<f32>, extra: vec4<f32>, anchorCell: vec4<i32>, anchorFrac: vec4<f32>,
  tileRelCam: vec4<f32>, colonyMeta: vec4<f32>, colonyColor: vec4<f32>, colonyStyle: vec4<f32>,
};

struct ShrubInstance {
  posAndHeight: vec4<f32>,
  scaleYawTintAlive: vec4<f32>,
};

struct SplatAttr {
  scaleAlpha: vec4<f32>,
  quatColor: vec4<u32>,
};

struct SplatEmitUniforms {
  counts: vec4<u32>,
  treeCfg: vec4<u32>,
  env: vec4<f32>,
  camMeta: vec4<f32>,
  windMeta: vec4<f32>,
  gustTimes: vec4<f32>,
  cloudColor: vec4<f32>,
  wake0: vec4<f32>,
  wake1: vec4<f32>,
  wake2: vec4<f32>,
  extraCounts: vec4<u32>,
};

const SH_VARIANT_COUNT: u32 = 6u;
const SH_MAX_PER_VAR: u32 = 4096u;

@group(0) @binding(0) var<uniform> u: TerrainUniforms;
@group(0) @binding(1) var<uniform> se: SplatEmitUniforms;
@group(0) @binding(2) var<storage, read> shrubInstances: array<ShrubInstance>;
@group(0) @binding(3) var<storage, read> shrubIndirectArgs: array<u32>;
@group(0) @binding(4) var<storage, read_write> splatPosShape: array<vec4<f32>>;
@group(0) @binding(5) var<storage, read_write> splatAttrs: array<SplatAttr>;
@group(0) @binding(6) var<storage, read_write> emittedCount: atomic<u32>;

struct ShSplatSample {
  uPos: vec3<f32>,
  axisDir: vec3<f32>,
  scaleMul: vec3<f32>,
  kind: u32, // 0 = foliage, 1 = wood stem, 2 = blossom/spore/plume/frost accent
  radialAO: f32,
};

fn shHash1(n: u32) -> f32 {
  var x = n;
  x = ((x >> 16u) ^ x) * 0x45d9f3bu;
  x = ((x >> 16u) ^ x) * 0x45d9f3bu;
  x = (x >> 16u) ^ x;
  return f32(x & 0x00ffffffu) / 16777216.0;
}

fn shHash3(seed: u32) -> vec3<f32> {
  return vec3<f32>(
    shHash1(seed * 747796405u + 2891336453u),
    shHash1(seed * 277803737u + 1442695041u),
    shHash1(seed * 374761393u + 668265263u)
  );
}

fn shRotY(p: vec3<f32>, cy: f32, sy: f32) -> vec3<f32> {
  return vec3<f32>(p.x * cy - p.z * sy, p.y, p.x * sy + p.z * cy);
}

fn shQuatFromBasis(c0: vec3<f32>, c1: vec3<f32>, c2: vec3<f32>) -> vec4<f32> {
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

fn shQuatAxisAngle(axis: vec3<f32>, angle: f32) -> vec4<f32> {
  let ha = angle * 0.5;
  return vec4<f32>(axis * sin(ha), cos(ha));
}

fn shQuatMul(a: vec4<f32>, b: vec4<f32>) -> vec4<f32> {
  return vec4<f32>(
    a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y,
    a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x,
    a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w,
    a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z
  );
}

fn shEvalGustWave(posEN: vec2<f32>, timeSec: f32) -> f32 {
  let ang = shHash1(u.planet.planetSeed + 4127u) * 6.2831853;
  let wDir = vec2<f32>(cos(ang), sin(ang));
  let camEN = vec2<f32>(-u.tileRelCam.x, u.tileRelCam.z);
  let alongCam = dot(posEN - camEN, wDir);
  var imp: f32 = 0.0;
  let gt = se.gustTimes;
  for (var k: u32 = 0u; k < 4u; k = k + 1u) {
    let tTrig = select(select(select(gt.x, gt.y, k == 1u), gt.z, k == 2u), gt.w, k == 3u);
    let dt = timeSec - tTrig;
    if (dt > 0.0 && dt < 12.0) {
      let dFront = alongCam - (dt * 19.0 - 28.0);
      imp = imp + exp(-dFront * dFront * 0.0065) * exp(-dt * 0.22) * 1.40;
    }
  }
  return imp;
}

fn shSampleVariant(varId: u32, i: u32, total: u32, h: vec3<f32>) -> ShSplatSample {
  var s: ShSplatSample;
  s.kind = 0u;

  if (varId == 0u) {
    // Variant 0: Sweeping pinnate tropical fern rosette (10 arched fronds + paired leaflets)
    let fIdx = i % 10u;
    let pIdx = i / 10u;
    let side = select(-1.0, 1.0, (pIdx % 2u) == 0u);
    let a = (f32(fIdx) / 10.0) * 6.2831853 + (f32(fIdx % 2u) * 0.14);
    let t = clamp((f32(pIdx / 2u) + 0.5) / max(5.0, f32(total) / 20.0) + (h.y - 0.5) * 0.04, 0.06, 0.99);
    let tierH = select(0.56, 0.82, (fIdx % 2u) == 0u);
    let reach = select(0.58, 0.44, (fIdx % 2u) == 0u);
    let r = t * reach;
    let y = sin(t * 2.15) * tierH * 0.72 + (1.0 - t) * 0.06;
    let fDir = vec3<f32>(cos(a), cos(t * 2.15) * 0.65, sin(a));
    let fLat = vec3<f32>(-sin(a), 0.0, cos(a));
    if (pIdx < 3u) {
      // Frond rachis spine
      s.uPos = vec3<f32>(cos(a) * r, y, sin(a) * r);
      s.axisDir = normalize(fDir);
      s.scaleMul = vec3<f32>(0.11, 0.018, 0.015);
      s.kind = 1u;
      s.radialAO = 0.42 + t * 0.55;
      return s;
    }
    let pinnaL = (0.14 * sin(t * 3.14159) + 0.032) * (0.85 + h.z * 0.30);
    let leafDir = normalize(fLat * side * 0.84 + fDir * 0.45 + vec3<f32>(0.0, -0.22 - t * 0.25, 0.0));
    s.uPos = vec3<f32>(cos(a) * r, y, sin(a) * r) + leafDir * (pinnaL * 0.52);
    s.axisDir = leafDir;
    s.scaleMul = vec3<f32>(pinnaL * 0.68, pinnaL * 0.22, pinnaL * 0.06);
    s.radialAO = clamp(0.38 + t * 0.68 + y * 0.24, 0.30, 1.18);
    return s;
  }

  if (varId == 1u || varId == 2u) {
    // Variant 1: Woody branching forest bush; Variant 2: Flowering / alien bioluminescent spore shrub
    let stemN = select(5u, 6u, varId == 2u);
    let stemSplats = stemN * 4u;
    if (i < stemSplats) {
      let si = i / 4u;
      let seg = i % 4u;
      let a = (f32(si) / f32(stemN)) * 6.2831853 + select(0.0, 0.25, varId == 2u);
      let t = (f32(seg) + 0.5) / 4.0;
      let r = t * 0.32;
      let y = t * 0.52;
      s.uPos = vec3<f32>(cos(a) * r, y, sin(a) * r);
      s.axisDir = normalize(vec3<f32>(cos(a) * 0.52, 0.85, sin(a) * 0.52));
      s.scaleMul = vec3<f32>(0.10, mix(0.036, 0.015, t), mix(0.036, 0.015, t));
      s.kind = 1u;
      s.radialAO = 0.34 + t * 0.48;
      return s;
    }
    let li = i - stemSplats;
    let phi = h.x * 6.2831853;
    let elev = acos(clamp(1.0 - h.y * 0.92, -1.0, 1.0));
    let rad = (0.18 + 0.82 * pow(h.z, 0.55));
    let uP = vec3<f32>(sin(elev) * cos(phi) * 0.46, 0.16 + cos(elev) * 0.62, sin(elev) * sin(phi) * 0.46) * rad;
    s.uPos = vec3<f32>(uP.x, max(0.08, uP.y + 0.10), uP.z);
    s.axisDir = normalize(vec3<f32>(uP.x, uP.y + 0.24, uP.z) + vec3<f32>((h.x - 0.5) * 0.35, 0.22, (h.y - 0.5) * 0.35));
    s.radialAO = clamp(0.28 + rad * 0.72 + s.uPos.y * 0.28, 0.24, 1.22);
    if (varId == 2u && rad > 0.68 && (li % 5u) == 0u) {
      s.kind = 2u;
      s.scaleMul = vec3<f32>(0.068, 0.062, 0.036);
    } else {
      s.scaleMul = vec3<f32>(0.105, 0.068, 0.020) * (0.82 + h.z * 0.38);
    }
    return s;
  }

  if (varId == 3u) {
    // Variant 3: Frost-dusted cryo-juniper — low sprawling evergreen cushion + frost tips
    if (i < 16u) {
      let si = i / 4u;
      let seg = i % 4u;
      let a = (f32(si) / 4.0) * 6.2831853 + 0.4;
      let t = (f32(seg) + 0.5) / 4.0;
      s.uPos = vec3<f32>(cos(a) * t * 0.44, 0.06 + t * 0.22, sin(a) * t * 0.44);
      s.axisDir = normalize(vec3<f32>(cos(a) * 0.85, 0.38, sin(a) * 0.85));
      s.scaleMul = vec3<f32>(0.11, mix(0.034, 0.015, t), mix(0.034, 0.015, t));
      s.kind = 1u;
      s.radialAO = 0.36 + t * 0.45;
      return s;
    }
    let a = h.x * 6.2831853;
    let r = sqrt(h.z) * 0.52;
    let hDome = (1.0 - (r / 0.56) * (r / 0.56)) * 0.52;
    let y = max(0.06, 0.08 + hDome * (0.35 + h.y * 0.72));
    s.uPos = vec3<f32>(cos(a) * r, y, sin(a) * r);
    s.axisDir = normalize(vec3<f32>(cos(a) * 0.85, 0.25 + h.y * 0.35, sin(a) * 0.85));
    s.radialAO = clamp(0.32 + (r / 0.52) * 0.45 + y * 0.75, 0.28, 1.22);
    if (y > 0.32 && h.y > 0.68) {
      s.kind = 2u;
      s.scaleMul = vec3<f32>(0.088, 0.038, 0.020);
    } else {
      s.scaleMul = vec3<f32>(0.105, 0.042, 0.018) * (0.85 + h.z * 0.35);
    }
    return s;
  }

  if (varId == 4u) {
    // Variant 4: Fountain arcs of tall golden savanna grass + feathery seed plumes
    let bladeId = i / 3u;
    let seg = i % 3u;
    let hb = shHash3(bladeId * 1619u + 77u);
    let a = hb.x * 6.2831853;
    let archR = 0.22 + hb.y * 0.38;
    let archH = 0.62 + hb.z * 0.42;
    let t = select(select(0.24, 0.64, seg == 1u), 0.96, seg == 2u);
    let r = t * archR;
    let y = sin(t * 2.10) * archH;
    let tang = normalize(vec3<f32>(cos(a) * archR, cos(t * 2.10) * 2.10 * archH, sin(a) * archR));
    s.uPos = vec3<f32>(cos(a) * r, max(0.05, y), sin(a) * r);
    s.axisDir = tang;
    s.radialAO = clamp(0.34 + t * 0.82, 0.30, 1.22);
    if (seg == 2u && hb.z > 0.56) {
      s.kind = 2u;
      s.scaleMul = vec3<f32>(0.11, 0.032, 0.028);
    } else {
      s.scaleMul = vec3<f32>(0.21, mix(0.020, 0.008, t), mix(0.010, 0.005, t));
    }
    return s;
  }

  // Variant 5: Gnarled silvery arid sagebrush — 5 twisted woody stems + airy micro-leaf tufts
  if (i < 25u) {
    let si = i / 5u;
    let seg = i % 5u;
    let a = (f32(si) / 5.0) * 6.2831853;
    let t = (f32(seg) + 0.5) / 5.0;
    let twist = sin(t * 5.0 + f32(si)) * 0.07;
    s.uPos = vec3<f32>(cos(a + twist) * t * 0.40, t * (0.44 + f32(si % 2u) * 0.09), sin(a + twist) * t * 0.40);
    s.axisDir = normalize(vec3<f32>(cos(a) * 0.65, 0.76, sin(a) * 0.65));
    s.scaleMul = vec3<f32>(0.095, mix(0.034, 0.014, t), mix(0.034, 0.014, t));
    s.kind = 1u;
    s.radialAO = 0.42 + t * 0.52;
    return s;
  }
  let crownIdx = i % 6u;
  let aC = (f32(crownIdx) / 5.0) * 6.2831853;
  let center = select(
    vec3<f32>(cos(aC) * 0.36, 0.48 + f32(crownIdx % 2u) * 0.08, sin(aC) * 0.36),
    vec3<f32>(0.0, 0.60, 0.0),
    crownIdx == 5u
  );
  let jA = h.x * 6.2831853;
  let jR = 0.16 * sqrt(h.z);
  s.uPos = center + vec3<f32>(cos(jA) * jR, (h.y - 0.45) * 0.18, sin(jA) * jR);
  s.axisDir = normalize(vec3<f32>(cos(jA), 0.45 + (h.y - 0.5) * 0.4, sin(jA)));
  s.scaleMul = vec3<f32>(0.078, 0.048, 0.018) * (0.85 + h.z * 0.35);
  s.radialAO = clamp(0.45 + s.uPos.y * 0.72, 0.40, 1.20);
  return s;
}

@compute @workgroup_size(64, 1, 1)
fn cs_emit_shrub_splats(@builtin(global_invocation_id) gid: vec3<u32>) {
  let shrubIdx = gid.x;
  let varId = gid.y;
  if (varId >= SH_VARIANT_COUNT || shrubIdx >= SH_MAX_PER_VAR || se.camMeta.x < 0.5 || se.camMeta.z > 0.5 || se.camMeta.w > 0.5) {
    return;
  }
  let lod0Count = min(shrubIndirectArgs[varId * 5u + 1u], SH_MAX_PER_VAR);
  if (shrubIdx >= lod0Count) {
    return;
  }

  let inst = shrubInstances[varId * SH_MAX_PER_VAR + shrubIdx];
  if (inst.scaleYawTintAlive.w < 0.5) {
    return;
  }

  let shrubH = inst.posAndHeight.w;
  let shrubW = shrubH * inst.scaleYawTintAlive.x;
  let anchorPos = vec3<f32>(inst.posAndHeight.x, inst.posAndHeight.y, -inst.posAndHeight.z);
  let baseRel = anchorPos + u.tileRelCam.xyz;
  let camDist = length(baseRel);
  let lodScale = max(0.35, se.env.w);
  let maxDist = 85.0 * lodScale;
  if (camDist >= maxDist) {
    return;
  }

  if (camDist > 14.0) {
    let midRel = baseRel + vec3<f32>(0.0, shrubH * 0.45, 0.0);
    let clip = u.viewProj * vec4<f32>(midRel, 1.0);
    if (clip.w <= 0.25) {
      return;
    }
    let ndc = clip.xy / clip.w;
    if (abs(ndc.x) > 1.38 || abs(ndc.y) > 1.38) {
      return;
    }
  }

  let capLimit = select(se.counts.x, min(se.counts.x, se.counts.y), se.counts.y > 0u);
  if (capLimit == 0u || atomicLoad(&emittedCount) >= capLimit) {
    return;
  }

  let isNear = camDist < 26.0 * lodScale;
  let nearCnt = clamp(220u + (se.counts.x / 20000u), 220u, 420u);
  let midCnt = clamp(96u + (se.counts.x / 47000u), 96u, 180u);
  let splatCount = select(midCnt, nearCnt, isNear);

  let baseSlot = atomicAdd(&emittedCount, splatCount);
  if (baseSlot >= capLimit) {
    return;
  }
  let writeCount = min(splatCount, capLimit - baseSlot);

  let yaw = inst.scaleYawTintAlive.y;
  let cy = cos(yaw);
  let sy = sin(yaw);
  let tint = inst.scaleYawTintAlive.z;

  let timeSec = se.env.y;
  let windStr = clamp(se.windMeta.x, 0.0, 1.8);
  let gustImp = shEvalGustWave(vec2<f32>(inst.posAndHeight.x, inst.posAndHeight.z), timeSec);
  let swayPh = tint * 12.56637;
  let swayAmp = clamp(u.cameraMeta.y, 0.0, 1.0) * (0.045 + windStr * 0.055 + gustImp * 0.085);
  let gustX = sin(timeSec * (1.9 + windStr * 0.9) + swayPh) + 0.40 * cos(timeSec * 3.4 + swayPh * 1.3);
  let gustZ = cos(timeSec * (1.5 + windStr * 0.7) + swayPh * 0.9) * 0.45;

  // Footstep wake0..wake2 parting vector in anchor space
  var wakeBend = vec3<f32>(0.0);
  for (var wi: u32 = 0u; wi < 3u; wi = wi + 1u) {
    let wk = select(select(se.wake0, se.wake1, wi == 1u), se.wake2, wi == 2u);
    if (wk.w > 0.01) {
      let dW = anchorPos - wk.xyz;
      let dH = vec3<f32>(dW.x, 0.0, dW.z);
      let rW = length(dH);
      if (rW > 0.02 && rW < 3.8 && abs(dW.y) < 3.2) {
        wakeBend = wakeBend + (dH / rW) * (pow(1.0 - rW / 3.8, 1.7) * wk.w * 0.85);
      }
    }
  }

  let alienFac = clamp(max((u.flora.b - u.flora.g * 0.55) * 1.45, (u.flora.r - u.flora.g * 0.95) * 1.15), 0.0, 1.0);
  var baseLeaf = u.flora.rgb;
  if (varId == 0u) {
    baseLeaf = u.flora.rgb * vec3<f32>(0.74, 1.28, 0.64);
  } else if (varId == 1u) {
    baseLeaf = u.flora.rgb * vec3<f32>(0.86, 1.14, 0.76);
  } else if (varId == 2u) {
    baseLeaf = u.flora.rgb * vec3<f32>(0.82, 1.10, 0.76);
  } else if (varId == 3u) {
    baseLeaf = u.flora.rgb * vec3<f32>(0.54, 0.82, 0.88);
  } else if (varId == 4u) {
    baseLeaf = mix(u.flora.rgb * vec3<f32>(1.14, 1.08, 0.58), u.landLow.rgb * vec3<f32>(1.12, 1.02, 0.52), 0.42);
  } else {
    baseLeaf = mix(u.flora.rgb * 0.76, vec3<f32>(0.58, 0.68, 0.56), 0.52);
  }
  let stemBark = mix(u.landLow.rgb * 0.36, vec3<f32>(0.24, 0.32, 0.36), alienFac * 0.6);

  let L = normalize(u.sunDir.xyz);
  let dayFactor = smoothstep(-0.14, 0.28, L.y);
  let atmo = clamp(u.cameraMeta.y, 0.0, 1.0);
  let starTint = mix(vec3<f32>(1.0), u.starColor.rgb, 0.34);
  let skyAmbient = mix(vec3<f32>(0.08, 0.10, 0.14), mix(u.skyHorizon.rgb, u.atmo.rgb, 0.34), dayFactor * atmo);
  let groundBounce = u.landLow.rgb * (0.14 + 0.20 * dayFactor);
  let pressureBar = max(0.0, u.cameraMeta.z);
  let fogDensity = smoothstep(0.005, 0.12, pressureBar) * clamp(atmo * 0.92 + clamp(log2(1.0 + pressureBar) * 0.22, 0.0, 0.55), 0.0, 0.98);
  let expFogT = clamp((1.0 - exp(-camDist * (2.6 / max(u.extra.x, 1200.0)))) * fogDensity, 0.0, 0.96);
  let atmoFogColor = mix(vec3<f32>(0.02, 0.032, 0.064), u.skyHorizon.rgb, dayFactor) * (0.35 + 0.65 * dayFactor);
  let farFade = 1.0 - smoothstep(70.0 * lodScale, maxDist, camDist);

  let pixelRad = max(se.windMeta.y, 0.0007);
  let aaFloor = camDist * max(pixelRad * 0.30, 0.00022);
  let sizeMul = clamp(se.env.z, 0.65, 1.65) * select(1.22, 0.72, isNear);
  let shapeAmt = select(0.28, 0.16, varId == 4u);

  for (var i: u32 = 0u; i < writeCount; i = i + 1u) {
    let h = shHash3(varId * 131071u + shrubIdx * 2053u + i * 263u + 17u);
    let smp = shSampleVariant(varId, i, splatCount, h);

    let lp = vec3<f32>(smp.uPos.x * shrubW, smp.uPos.y * shrubH, smp.uPos.z * shrubW);
    let hFac = max(0.0, smp.uPos.y);
    let swayed = lp + vec3<f32>(gustX * swayAmp * lp.y, 0.0, gustZ * swayAmp * lp.y);
    let outPos = anchorPos + shRotY(swayed, cy, sy) + wakeBend * (hFac * shrubH * 0.65);

    let axisRaw = shRotY(smp.axisDir, cy, sy) + wakeBend * (hFac * 0.8) + vec3<f32>(0.0, 1e-4, 0.0);
    let axisW = axisRaw / max(length(axisRaw), 1e-4);
    let refV = select(vec3<f32>(1.0, 0.0, 0.0), vec3<f32>(0.0, 1.0, 0.0), abs(axisW.y) < 0.86);
    let sideW = normalize(cross(refV, axisW));
    let upW = normalize(cross(axisW, sideW));
    let baseQ = shQuatFromBasis(axisW, sideW, upW);
    let flutter = sin(timeSec * (4.4 + windStr * 2.8) + h.x * 20.0 + swayPh + gustImp * 3.0) * (0.10 + windStr * 0.22);
    let qFinal = normalize(shQuatMul(shQuatAxisAngle(axisW, (h.y - 0.5) * 0.65 + flutter), baseQ));

    let dim = max(shrubW, shrubH) * sizeMul;
    let sc = vec3<f32>(
      max(smp.scaleMul.x * dim, aaFloor * 1.25),
      max(smp.scaleMul.y * dim, aaFloor * 0.95),
      max(smp.scaleMul.z * dim, aaFloor * 0.55)
    );

    let outN = normalize(shRotY(normalize(smp.uPos + vec3<f32>(0.0, 0.22, 0.0)), cy, sy));
    let viewDir = normalize(outPos + u.tileRelCam.xyz);
    var col = baseLeaf * mix(vec3<f32>(0.84, 0.96, 0.80), vec3<f32>(1.20, 1.04, 0.72), tint * 0.5 + h.x * 0.5);
    var emitGlow = vec3<f32>(0.0);
    if (smp.kind == 1u) {
      col = stemBark * (0.85 + h.x * 0.30);
    } else if (smp.kind == 2u) {
      if (varId == 2u) {
        let earthBloom = select(vec3<f32>(1.04, 0.56, 0.68), vec3<f32>(1.08, 0.86, 0.34), tint > 0.5);
        let alienSpore = select(vec3<f32>(0.24, 1.12, 1.06), vec3<f32>(1.02, 0.38, 1.12), h.x > 0.5);
        col = mix(earthBloom, alienSpore, alienFac);
        emitGlow = col * mix(0.02, 0.48, max(alienFac * 0.72, (1.0 - dayFactor) * 0.75));
      } else if (varId == 3u) {
        col = mix(col, u.ice.rgb * 1.15, 0.78);
      } else if (varId == 4u) {
        col = vec3<f32>(1.24, 1.08, 0.64) * (0.90 + h.y * 0.24);
      }
    }

    let ndl = max(0.0, dot(outN, L));
    let wrap = max(0.0, (dot(outN, L) + 0.46) / 1.46) * 0.42;
    let skyTop = smoothstep(-0.15, 0.85, outN.y);
    let sss = select(0.0, pow(max(0.0, dot(viewDir, L)), 4.0) * (0.45 + 0.55 * smp.radialAO) * dayFactor, smp.kind != 1u);
    var lit = col * smp.radialAO * (skyAmbient * (0.38 + 0.38 * skyTop) + groundBounce * (1.0 - skyTop) + starTint * (ndl * 1.15 + wrap)) +
              col * starTint * vec3<f32>(1.26, 1.36, 0.58) * sss + emitGlow;
    lit = lit / (vec3<f32>(0.88) + lit * 0.30);
    lit = mix(lit, atmoFogColor, expFogT);
    lit = clamp(lit, vec3<f32>(0.0), vec3<f32>(16.0));

    let slot = baseSlot + i;
    splatPosShape[slot] = vec4<f32>(outPos, select(shapeAmt, 0.22, smp.kind == 1u));
    splatAttrs[slot] = SplatAttr(
      vec4<f32>(sc, clamp(0.95 * farFade, 0.0, 1.0)),
      vec4<u32>(
        pack2x16float(qFinal.xy),
        pack2x16float(qFinal.zw),
        pack2x16float(lit.rg),
        pack2x16float(vec2<f32>(lit.b, 0.0))
      )
    );
  }
}
