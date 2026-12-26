// Zook Astro — Procedural 1024×1024 Botanical Leaf-Cluster Atlas Compute Shader
//
// Dispatched ONCE at WebGPU startup (128×128×1 workgroups of 8×8 threads).
// Zero external image assets — packs 4 crisp, multi-sprig botanical foliage
// clusters into 2×2 quadrants (512×512 each) with zero opaque border bleed:
//   Q0 (0,0): Subarctic Conifer Multi-Shoot Needle Spray (32+ pairs)
//   Q1 (1,0): Temperate Broadleaf Twig Bouquet (18 overlapping lobed leaves)
//   Q2 (0,1): Tropical Rainforest Multi-Branching Drip-Tip Rosette (~28 leaflets)
//   Q3 (1,1): Savanna Acacia / Shrubland Fine Compound Spray + blossom/berry tint
//
// Output RGBA (`rgba8unorm`):
//   .r = leaf luminance & intra-cluster micro-AO (0.22..1.0)
//   .g = vein / edge rim highlight (0.0..1.0)
//   .b = subtle intra-cluster hue shift (0.0..0.72) or blossom/berry mask (>0.75)
//   .a = crisp alpha coverage mask (0.0..1.0)

@group(0) @binding(0) var outTex: texture_storage_2d<rgba8unorm, write>;

fn hash21(p: vec2<f32>) -> f32 {
  var q = fract(p * vec2<f32>(123.34, 456.21));
  q = q + dot(q, q + 45.32);
  return fract(q.x * q.y);
}

fn valueNoise2(p: vec2<f32>) -> f32 {
  let i = floor(p);
  let f = fract(p);
  let u = f * f * (3.0 - 2.0 * f);
  let a = hash21(i);
  let b = hash21(i + vec2<f32>(1.0, 0.0));
  let c = hash21(i + vec2<f32>(0.0, 1.0));
  let d = hash21(i + vec2<f32>(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

fn rot2(p: vec2<f32>, a: f32) -> vec2<f32> {
  let c = cos(a);
  let s = sin(a);
  return vec2<f32>(c * p.x - s * p.y, s * p.x + c * p.y);
}

fn sdSegment(p: vec2<f32>, a: vec2<f32>, b: vec2<f32>) -> f32 {
  let pa = p - a;
  let ba = b - a;
  let h = clamp(dot(pa, ba) / max(1e-5, dot(ba, ba)), 0.0, 1.0);
  return length(pa - ba * h);
}

// Evaluates a pointed botanical leaf centered at `origin`, oriented along `angle`.
// Returns vec4(insideMask, veinHighlight, shade, hueShift).
fn evalLeaf(
  p: vec2<f32>,
  origin: vec2<f32>,
  angle: f32,
  len: f32,
  wid: f32,
  lobes: f32,
  serrate: f32,
  seedVal: f32
) -> vec4<f32> {
  let q = rot2(p - origin, -angle);
  let t = q.x / max(1e-4, len);
  if (t < -0.05 || t > 1.08) {
    return vec4<f32>(0.0);
  }
  let tc = clamp(t, 0.0, 1.0);
  // Classic lanceolate/ovate silhouette with optional lobing + serration + drip-tip taper
  var halfW = wid * sin(pow(tc, 0.68) * 3.14159265) * (1.0 - 0.16 * tc);
  if (lobes > 0.5) {
    halfW = halfW * (0.74 + 0.30 * cos(tc * lobes * 6.2831853 + seedVal * 2.0));
  }
  if (serrate > 0.01) {
    halfW = halfW * (1.0 - serrate * abs(sin(tc * 32.0 + seedVal * 5.0)) * smoothstep(0.08, 0.86, tc));
  }
  let dEdge = abs(q.y) - halfW;
  let endFade = step(0.0, t) * step(t, 1.0);
  let inside = smoothstep(0.010, -0.006, dEdge) * endFade;
  if (inside <= 0.001) {
    return vec4<f32>(0.0);
  }
  let midrib = smoothstep(0.016 * wid / 0.14, 0.0, abs(q.y));
  let latPhase = sin((tc * 11.0 - abs(q.y) * 6.2) * 3.14159265);
  let latVein = smoothstep(0.84, 0.99, latPhase) * (1.0 - smoothstep(0.0, halfW * 0.95, abs(q.y)) * 0.35);
  let edgeRim = smoothstep(-0.032, 0.0, dEdge);
  let shade = clamp(0.44 + 0.34 * tc + 0.22 * (1.0 - abs(q.y) / max(1e-3, halfW)) + (seedVal - 0.5) * 0.22, 0.22, 1.0);
  let vein = clamp(midrib * 0.80 + latVein * 0.42 + edgeRim * 0.24, 0.0, 1.0);
  // Keep normal foliage hue in [0.10, 0.68] so >0.75 cleanly encodes blossom/berry highlights
  let hue = clamp(0.14 + 0.42 * seedVal + 0.12 * tc, 0.08, 0.68);
  return vec4<f32>(inside, vein, shade, hue);
}

fn compositeOver(acc: vec4<f32>, layer: vec4<f32>, depthTint: f32) -> vec4<f32> {
  if (layer.x <= 0.001) {
    return acc;
  }
  let cov = layer.x;
  let r = mix(acc.r, clamp(layer.z * depthTint, 0.22, 1.0), cov);
  let g = mix(acc.g, layer.y, cov);
  let b = mix(acc.b, layer.w, cov);
  let a = max(acc.a, cov);
  return vec4<f32>(r, g, b, a);
}

fn evalBlossom(p: vec2<f32>, center: vec2<f32>, rad: f32, seedVal: f32) -> vec4<f32> {
  let d = length(p - center);
  if (d > rad * 1.4) {
    return vec4<f32>(0.0);
  }
  let ang = atan2(p.y - center.y, p.x - center.x) + seedVal * 6.28318;
  let petalR = rad * (0.72 + 0.30 * cos(ang * 5.0));
  let cov = smoothstep(petalR + 0.008, petalR - 0.008, d);
  if (cov <= 0.001) {
    return vec4<f32>(0.0);
  }
  let rim = smoothstep(0.0, petalR, d);
  let shade = clamp(0.76 + 0.24 * rim, 0.65, 1.0);
  return vec4<f32>(cov, 0.65 * rim, shade, 0.88 + 0.10 * seedVal);
}

// Q0 (0,0): Subarctic Conifer Needle Spray — main stem + 4 branching shoots (32+ pairs)
fn sampleQ0Conifer(uv: vec2<f32>) -> vec4<f32> {
  var acc = vec4<f32>(0.0);
  let p = uv * 2.0 - 1.0;

  let dMain = sdSegment(p, vec2<f32>(-0.82, -0.02), vec2<f32>(0.76, 0.03));
  let dS0 = sdSegment(p, vec2<f32>(-0.50, -0.01), vec2<f32>(0.04, 0.56));
  let dS1 = sdSegment(p, vec2<f32>(-0.46, -0.02), vec2<f32>(0.08, -0.58));
  let dS2 = sdSegment(p, vec2<f32>(-0.10, 0.01), vec2<f32>(0.42, 0.44));
  let dS3 = sdSegment(p, vec2<f32>(-0.08, 0.00), vec2<f32>(0.44, -0.44));
  let dTwig = min(dMain, min(min(dS0, dS1), min(dS2, dS3)));
  if (dTwig < 0.020) {
    acc = vec4<f32>(0.26, 0.12, 0.10, smoothstep(0.020, 0.008, dTwig));
  }

  for (var i: u32 = 0u; i < 32u; i = i + 1u) {
    let fi = f32(i) / 31.0;
    let stemX = mix(-0.74, 0.68, fi);
    let stemY = mix(-0.02, 0.03, fi);
    let h = hash21(vec2<f32>(f32(i) * 3.17, 1.7));
    let spread = mix(0.62, 0.34, fi) * (0.86 + h * 0.28);
    let len = mix(0.28, 0.14, fi * 0.72) * (0.88 + h * 0.26);

    let lUp = evalLeaf(p, vec2<f32>(stemX, stemY), 0.74 + (h - 0.5) * 0.32 + spread * 0.16, len, 0.027, 0.0, 0.0, h);
    let lDn = evalLeaf(p, vec2<f32>(stemX, stemY), -0.74 - (h - 0.5) * 0.32 - spread * 0.16, len, 0.027, 0.0, 0.0, fract(h + 0.37));
    acc = compositeOver(acc, lUp, mix(0.62, 1.06, fi));
    acc = compositeOver(acc, lDn, mix(0.58, 1.00, fi));
  }

  let shootRoots = array<vec2<f32>, 4>(
    vec2<f32>(-0.46, 0.01),
    vec2<f32>(-0.42, -0.02),
    vec2<f32>(-0.08, 0.02),
    vec2<f32>(-0.06, -0.01)
  );
  let shootTips = array<vec2<f32>, 4>(
    vec2<f32>(0.06, 0.56),
    vec2<f32>(0.10, -0.58),
    vec2<f32>(0.42, 0.44),
    vec2<f32>(0.44, -0.44)
  );
  let shootAngs = array<f32, 4>(0.80, -0.78, 0.70, -0.70);

  for (var s: u32 = 0u; s < 4u; s = s + 1u) {
    for (var j: u32 = 0u; j < 12u; j = j + 1u) {
      let fj = f32(j) / 11.0;
      let hj = hash21(vec2<f32>(f32(s) * 9.3 + f32(j) * 5.3, 8.9));
      let pt = mix(shootRoots[s], shootTips[s], mix(0.14, 0.98, fj));
      let len = mix(0.21, 0.13, fj) * (0.9 + hj * 0.2);
      let l1 = evalLeaf(p, pt, shootAngs[s] + 0.62 + (hj - 0.5) * 0.28, len, 0.025, 0.0, 0.0, hj);
      let l2 = evalLeaf(p, pt, shootAngs[s] - 0.62 + (hj - 0.5) * 0.28, len, 0.025, 0.0, 0.0, fract(hj + 0.41));
      acc = compositeOver(acc, l1, mix(0.68, 1.08, fj));
      acc = compositeOver(acc, l2, mix(0.64, 1.04, fj));
    }
  }
  return acc;
}

// Q1 (1,0): Temperate Broadleaf Twig Bouquet — 18 overlapping lobed oak/maple leaves
fn sampleQ1Broadleaf(uv: vec2<f32>) -> vec4<f32> {
  var acc = vec4<f32>(0.0);
  let p = uv * 2.0 - 1.0;

  let dStem = min(
    min(sdSegment(p, vec2<f32>(0.0, -0.78), vec2<f32>(0.02, 0.28)),
        sdSegment(p, vec2<f32>(0.0, -0.44), vec2<f32>(-0.54, -0.02))),
    min(sdSegment(p, vec2<f32>(0.0, -0.34), vec2<f32>(0.54, 0.04)),
        min(sdSegment(p, vec2<f32>(0.01, -0.06), vec2<f32>(-0.42, 0.46)),
            sdSegment(p, vec2<f32>(0.01, -0.02), vec2<f32>(0.42, 0.46))))
  );
  if (dStem < 0.019) {
    acc = vec4<f32>(0.28, 0.14, 0.12, smoothstep(0.019, 0.008, dStem));
  }

  for (var i: u32 = 0u; i < 18u; i = i + 1u) {
    let fi = f32(i) / 17.0;
    let hi = hash21(vec2<f32>(f32(i) * 4.71, 2.31));
    let hj = hash21(vec2<f32>(f32(i) * 7.13, 5.83));
    // Arrange leaves in 3 layered botanical rings along the branching twigs
    var origin: vec2<f32>;
    var ang: f32;
    var depth: f32;
    if (i < 6u) {
      let a = mix(0.28, 2.86, f32(i) / 5.0);
      origin = vec2<f32>(cos(a) * 0.44, -0.20 + sin(a) * 0.26);
      ang = a + (hi - 0.5) * 0.55;
      depth = 0.62 + 0.05 * f32(i);
    } else if (i < 13u) {
      let a = mix(0.18, 2.96, f32(i - 6u) / 6.0);
      origin = vec2<f32>(cos(a) * 0.30, 0.08 + sin(a) * 0.24);
      ang = a + (hi - 0.5) * 0.65;
      depth = 0.78 + 0.04 * f32(i - 6u);
    } else {
      let a = mix(0.55, 2.59, f32(i - 13u) / 4.0);
      origin = vec2<f32>(cos(a) * 0.16, 0.28 + sin(a) * 0.18);
      ang = a + (hi - 0.5) * 0.45;
      depth = 0.94 + 0.03 * f32(i - 13u);
    }
    let len = 0.34 + hj * 0.14;
    let wid = 0.15 + hi * 0.055;
    let leaf = evalLeaf(p, origin, ang, len, wid, 3.0, 0.14, hi);
    acc = compositeOver(acc, leaf, depth);
  }
  return acc;
}

// Q2 (0,1): Tropical Multi-Branching Drip-Tip Rosette — 4 divergent sprays (~28 leaflets)
// Breaks up the stiff single-feather silhouette into dappled layered rainforest foliage.
fn sampleQ2Tropical(uv: vec2<f32>) -> vec4<f32> {
  var acc = vec4<f32>(0.0);
  let p = uv * 2.0 - 1.0;

  let root = vec2<f32>(0.0, -0.78);
  let sprayAngles = array<f32, 4>(2.36, 1.84, 1.28, 0.78);
  let sprayLens = array<f32, 4>(0.88, 1.18, 1.22, 0.90);
  let sprayDepths = array<f32, 4>(0.68, 0.96, 1.04, 0.74);

  for (var s: u32 = 0u; s < 4u; s = s + 1u) {
    let ang = sprayAngles[s];
    let dir = vec2<f32>(cos(ang), sin(ang));
    let tip = root + dir * sprayLens[s];
    let dStem = sdSegment(p, root, tip);
    if (dStem < 0.015) {
      acc = compositeOver(acc, vec4<f32>(smoothstep(0.015, 0.006, dStem), 0.18, 0.30, 0.18), 0.85);
    }
    for (var i: u32 = 0u; i < 3u; i = i + 1u) {
      let fi = f32(i) / 2.0;
      let pt = mix(root, tip, mix(0.28, 0.82, fi));
      let h = hash21(vec2<f32>(f32(s) * 5.7 + f32(i) * 3.1, 6.13));
      let len = mix(0.38, 0.25, fi) * (0.90 + h * 0.22);
      let wid = mix(0.095, 0.072, fi);
      let lL = evalLeaf(p, pt, ang + 0.82 + (h - 0.5) * 0.18, len, wid, 0.0, 0.03, h);
      let lR = evalLeaf(p, pt, ang - 0.82 + (h - 0.5) * 0.18, len, wid, 0.0, 0.03, fract(h + 0.45));
      let dt = sprayDepths[s] * mix(0.84, 1.06, fi);
      acc = compositeOver(acc, lL, dt);
      acc = compositeOver(acc, lR, dt * 1.02);
    }
    let term = evalLeaf(p, tip - dir * 0.08, ang, 0.34, 0.085, 0.0, 0.02, 0.55 + f32(s) * 0.1);
    acc = compositeOver(acc, term, sprayDepths[s] * 1.08);
  }
  return acc;
}

// Q3 (1,1): Savanna Acacia / Shrubland Fine Compound Spray (6 twigs, ~48 leaflets + blossoms)
fn sampleQ3AcaciaShrub(uv: vec2<f32>) -> vec4<f32> {
  var acc = vec4<f32>(0.0);
  let p = uv * 2.0 - 1.0;
  let root = vec2<f32>(0.0, -0.58);

  for (var b: u32 = 0u; b < 6u; b = b + 1u) {
    let fb = f32(b) / 5.0;
    let ang = mix(0.36, 2.78, fb);
    let tip = vec2<f32>(cos(ang) * 0.72, -0.34 + sin(ang) * 0.96);
    let dB = sdSegment(p, root, tip);
    if (dB < 0.012) {
      acc = compositeOver(acc, vec4<f32>(smoothstep(0.012, 0.005, dB), 0.15, 0.32, 0.16), 0.88);
    }
    for (var k: u32 = 0u; k < 4u; k = k + 1u) {
      let fk = f32(k) / 3.0;
      let pt = mix(root, tip, mix(0.24, 0.95, fk));
      let hk = hash21(vec2<f32>(f32(b) * 7.1 + f32(k) * 2.3, 3.71));
      let lLen = 0.21 + (1.0 - fk) * 0.08;
      let la = evalLeaf(p, pt, ang + 0.90 + (hk - 0.5) * 0.26, lLen, 0.072, 0.0, 0.06, hk);
      let lb = evalLeaf(p, pt, ang - 0.90 + (hk - 0.5) * 0.26, lLen, 0.072, 0.0, 0.06, fract(hk + 0.52));
      acc = compositeOver(acc, la, mix(0.66, 1.05, fk));
      acc = compositeOver(acc, lb, mix(0.64, 1.02, fk));
    }
    // Delicate blossom/berry cluster encoded in `.b > 0.75` for flowering shrubs
    if (b == 1u || b == 3u || b == 4u) {
      let bh = hash21(vec2<f32>(f32(b) * 11.3, 9.1));
      let blPos = mix(root, tip, 0.80) + vec2<f32>((bh - 0.5) * 0.08, 0.04);
      let bl = evalBlossom(p, blPos, 0.055 + bh * 0.015, bh);
      acc = compositeOver(acc, bl, 1.08);
    }
  }
  return acc;
}

@compute @workgroup_size(8, 8, 1)
fn cs_gen_leaf_atlas(@builtin(global_invocation_id) gid: vec3<u32>) {
  if (gid.x >= 1024u || gid.y >= 1024u) {
    return;
  }
  let qx = gid.x / 512u;
  let qy = gid.y / 512u;
  let lx = f32(gid.x % 512u) + 0.5;
  let ly = f32(gid.y % 512u) + 0.5;
  let uv = vec2<f32>(lx / 512.0, ly / 512.0);

  var col: vec4<f32>;
  if (qx == 0u && qy == 0u) {
    col = sampleQ0Conifer(uv);
  } else if (qx == 1u && qy == 0u) {
    col = sampleQ1Broadleaf(uv);
  } else if (qx == 0u && qy == 1u) {
    col = sampleQ2Tropical(uv);
  } else {
    col = sampleQ3AcaciaShrub(uv);
  }

  // Soft quadrant border guard so linear filtering never leaks across quadrants
  let edgeDist = min(min(uv.x, 1.0 - uv.x), min(uv.y, 1.0 - uv.y));
  let borderMask = smoothstep(0.018, 0.055, edgeDist);
  let microNoise = valueNoise2(vec2<f32>(f32(gid.x), f32(gid.y)) * 0.08);
  col.r = clamp(col.r * (0.88 + 0.22 * microNoise), 0.22, 1.0);
  col.a = col.a * borderMask;

  textureStore(outTex, vec2<i32>(i32(gid.x), i32(gid.y)), col);
}
