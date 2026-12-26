// Zook Astro — Procedural 512×512 Botanical Leaf-Cluster Atlas Compute Shader
//
// Dispatched ONCE at WebGPU startup (64×64×1 workgroups of 8×8 threads).
// Zero external image assets — packs 4 crisp botanical foliage cluster cards
// into 2×2 quadrants (256×256 each) with zero opaque border bleed:
//   Q0 (0,0): Subarctic Conifer Needle Spray
//   Q1 (1,0): Temperate Broadleaf Lobed Cluster
//   Q2 (0,1): Tropical Rainforest Frond / Glossy Leaflet Spray
//   Q3 (1,1): Savanna Acacia / Shrubland Fine Compound Leaflets
//
// Output RGBA (`rgba8unorm`):
//   .r = leaf luminance & intra-cluster micro-AO (0.22..1.0)
//   .g = vein / edge rim highlight (0.0..1.0)
//   .b = subtle intra-cluster hue shift (0.0..1.0)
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
  // Classic lanceolate/ovate silhouette with optional lobing + serration
  var halfW = wid * sin(pow(tc, 0.72) * 3.14159265) * (1.0 - 0.18 * tc);
  if (lobes > 0.5) {
    halfW = halfW * (0.76 + 0.28 * cos(tc * lobes * 6.2831853 + seedVal * 2.0));
  }
  if (serrate > 0.01) {
    halfW = halfW * (1.0 - serrate * abs(sin(tc * 28.0 + seedVal * 5.0)) * smoothstep(0.08, 0.85, tc));
  }
  let dEdge = abs(q.y) - halfW;
  let endFade = step(0.0, t) * step(t, 1.0);
  let inside = smoothstep(0.012, -0.008, dEdge) * endFade;
  if (inside <= 0.001) {
    return vec4<f32>(0.0);
  }
  let midrib = smoothstep(0.018 * wid / 0.16, 0.0, abs(q.y));
  let latPhase = sin((tc * 9.0 - abs(q.y) * 5.5) * 3.14159265);
  let latVein = smoothstep(0.84, 0.99, latPhase) * (1.0 - smoothstep(0.0, halfW * 0.95, abs(q.y)) * 0.35);
  let edgeRim = smoothstep(-0.04, 0.0, dEdge);
  let shade = clamp(0.46 + 0.34 * tc + 0.20 * (1.0 - abs(q.y) / max(1e-3, halfW)) + (seedVal - 0.5) * 0.18, 0.22, 1.0);
  let vein = clamp(midrib * 0.82 + latVein * 0.36 + edgeRim * 0.22, 0.0, 1.0);
  let hue = clamp(0.32 + 0.36 * seedVal + 0.18 * tc, 0.0, 1.0);
  return vec4<f32>(inside, vein, shade, hue);
}

fn compositeOver(acc: vec4<f32>, layer: vec4<f32>, depthTint: f32) -> vec4<f32> {
  if (layer.x <= acc.a * 0.0 + 0.001) {
    return acc;
  }
  let cov = layer.x;
  let r = mix(acc.r, clamp(layer.z * depthTint, 0.22, 1.0), cov);
  let g = mix(acc.g, layer.y, cov);
  let b = mix(acc.b, layer.w, cov);
  let a = max(acc.a, cov);
  return vec4<f32>(r, g, b, a);
}

fn sampleQ0Conifer(uv: vec2<f32>) -> vec4<f32> {
  var acc = vec4<f32>(0.0);
  let p = uv * 2.0 - 1.0;

  // Woody central twigs
  let dMain = sdSegment(p, vec2<f32>(-0.78, -0.02), vec2<f32>(0.68, 0.04));
  let dSubA = sdSegment(p, vec2<f32>(-0.34, 0.0), vec2<f32>(0.24, 0.56));
  let dSubB = sdSegment(p, vec2<f32>(-0.28, -0.01), vec2<f32>(0.28, -0.54));
  let dTwig = min(dMain, min(dSubA, dSubB));
  if (dTwig < 0.026) {
    acc = vec4<f32>(0.28, 0.14, 0.12, smoothstep(0.026, 0.012, dTwig));
  }

  // Dense radiating pine/spruce needle tufts along main + side shoots
  for (var i: u32 = 0u; i < 24u; i = i + 1u) {
    let fi = f32(i) / 23.0;
    let stemX = mix(-0.70, 0.60, fi);
    let stemY = mix(-0.02, 0.04, fi);
    let h = hash21(vec2<f32>(f32(i) * 3.1, 1.7));
    let spread = mix(0.68, 0.42, fi) * (0.85 + h * 0.30);
    let len = mix(0.32, 0.18, fi * 0.7) * (0.88 + h * 0.25);

    let lUp = evalLeaf(p, vec2<f32>(stemX, stemY), 0.72 + (h - 0.5) * 0.35 + spread * 0.18, len, 0.036, 0.0, 0.0, h);
    let lDn = evalLeaf(p, vec2<f32>(stemX, stemY), -0.72 - (h - 0.5) * 0.35 - spread * 0.18, len, 0.036, 0.0, 0.0, fract(h + 0.37));
    acc = compositeOver(acc, lUp, mix(0.66, 1.04, fi));
    acc = compositeOver(acc, lDn, mix(0.60, 0.98, fi));
  }
  for (var j: u32 = 0u; j < 14u; j = j + 1u) {
    let fj = f32(j) / 13.0;
    let hj = hash21(vec2<f32>(f32(j) * 5.3, 8.9));
    let pa = mix(vec2<f32>(-0.30, 0.02), vec2<f32>(0.24, 0.54), fj);
    let pb = mix(vec2<f32>(-0.24, -0.02), vec2<f32>(0.28, -0.52), fj);
    let la1 = evalLeaf(p, pa, 1.38 + (hj - 0.5) * 0.38, 0.25, 0.034, 0.0, 0.0, hj);
    let la2 = evalLeaf(p, pa, 0.18 + (hj - 0.5) * 0.35, 0.24, 0.034, 0.0, 0.0, fract(hj + 0.41));
    let lb1 = evalLeaf(p, pb, -1.38 + (hj - 0.5) * 0.38, 0.25, 0.034, 0.0, 0.0, fract(hj + 0.19));
    let lb2 = evalLeaf(p, pb, -0.18 + (hj - 0.5) * 0.35, 0.24, 0.034, 0.0, 0.0, fract(hj + 0.67));
    acc = compositeOver(acc, la1, mix(0.72, 1.08, fj));
    acc = compositeOver(acc, la2, mix(0.70, 1.04, fj));
    acc = compositeOver(acc, lb1, mix(0.68, 1.02, fj));
    acc = compositeOver(acc, lb2, mix(0.68, 1.00, fj));
  }
  return acc;
}

fn sampleQ1Broadleaf(uv: vec2<f32>) -> vec4<f32> {
  var acc = vec4<f32>(0.0);
  let p = uv * 2.0 - 1.0;

  let dStem = min(
    sdSegment(p, vec2<f32>(0.0, -0.78), vec2<f32>(0.0, 0.22)),
    min(
      sdSegment(p, vec2<f32>(0.0, -0.22), vec2<f32>(-0.42, 0.16)),
      sdSegment(p, vec2<f32>(0.0, -0.14), vec2<f32>(0.42, 0.18))
    )
  );
  if (dStem < 0.024) {
    acc = vec4<f32>(0.30, 0.16, 0.14, smoothstep(0.024, 0.010, dStem));
  }

  // 9 overlapping lobed oak/maple leaves forming a dense botanical rosette
  let origins = array<vec2<f32>, 9>(
    vec2<f32>(-0.34, -0.26),
    vec2<f32>(0.34, -0.22),
    vec2<f32>(-0.48, 0.12),
    vec2<f32>(0.46, 0.14),
    vec2<f32>(-0.18, 0.02),
    vec2<f32>(0.22, -0.02),
    vec2<f32>(-0.24, 0.34),
    vec2<f32>(0.24, 0.36),
    vec2<f32>(0.00, 0.18)
  );
  let angles = array<f32, 9>(-2.45, -0.68, 2.75, 0.36, 2.15, 0.92, 1.98, 1.12, 1.57);
  let lens = array<f32, 9>(0.50, 0.48, 0.48, 0.46, 0.52, 0.50, 0.50, 0.48, 0.56);
  let wids = array<f32, 9>(0.24, 0.23, 0.23, 0.22, 0.26, 0.25, 0.24, 0.23, 0.27);
  let depths = array<f32, 9>(0.68, 0.72, 0.78, 0.80, 0.86, 0.88, 0.94, 0.96, 1.04);

  for (var i: u32 = 0u; i < 9u; i = i + 1u) {
    let h = hash21(vec2<f32>(f32(i) * 4.7, 2.3));
    let leaf = evalLeaf(p, origins[i], angles[i], lens[i], wids[i], 3.0, 0.11, h);
    acc = compositeOver(acc, leaf, depths[i]);
  }
  return acc;
}

fn sampleQ2Tropical(uv: vec2<f32>) -> vec4<f32> {
  var acc = vec4<f32>(0.0);
  let p = uv * 2.0 - 1.0;

  let dRachis = sdSegment(p, vec2<f32>(0.0, -0.82), vec2<f32>(0.02, 0.76));
  if (dRachis < 0.022) {
    acc = vec4<f32>(0.34, 0.22, 0.18, smoothstep(0.022, 0.008, dRachis));
  }

  // Symmetrical glossy elliptical rainforest leaflets with drip-tips
  for (var i: u32 = 0u; i < 7u; i = i + 1u) {
    let fi = f32(i) / 6.0;
    let y = mix(-0.56, 0.52, fi);
    let len = mix(0.68, 0.34, abs(fi - 0.38) * 1.15);
    let wid = mix(0.14, 0.09, fi * 0.55);
    let h = hash21(vec2<f32>(f32(i) * 2.9, 6.1));
    let lL = evalLeaf(p, vec2<f32>(-0.02, y), 2.52 + fi * 0.24, len, wid, 0.0, 0.02, h);
    let lR = evalLeaf(p, vec2<f32>(0.02, y), 0.62 - fi * 0.24, len, wid, 0.0, 0.02, fract(h + 0.45));
    acc = compositeOver(acc, lL, mix(0.70, 1.04, fi));
    acc = compositeOver(acc, lR, mix(0.72, 1.06, fi));
  }
  let tip = evalLeaf(p, vec2<f32>(0.01, 0.50), 1.54, 0.38, 0.11, 0.0, 0.0, 0.62);
  acc = compositeOver(acc, tip, 1.06);
  return acc;
}

fn sampleQ3AcaciaShrub(uv: vec2<f32>) -> vec4<f32> {
  var acc = vec4<f32>(0.0);
  let p = uv * 2.0 - 1.0;

  // Airy umbrella spray of fine bipinnate leaflets & chaparral leaves
  for (var b: u32 = 0u; b < 5u; b = b + 1u) {
    let fb = f32(b) / 4.0;
    let ang = mix(0.45, 2.69, fb);
    let tip = vec2<f32>(cos(ang) * 0.66, -0.34 + sin(ang) * 0.86);
    let root = vec2<f32>(0.0, -0.46);
    let dB = sdSegment(p, root, tip);
    if (dB < 0.014) {
      acc = compositeOver(acc, vec4<f32>(smoothstep(0.014, 0.006, dB), 0.15, 0.34, 0.12), 0.9);
    }
    for (var k: u32 = 0u; k < 6u; k = k + 1u) {
      let fk = f32(k) / 5.0;
      let pt = mix(root, tip, mix(0.24, 0.96, fk));
      let hk = hash21(vec2<f32>(f32(b) * 7.1 + f32(k), 3.7));
      let la = evalLeaf(p, pt, ang + 0.92 + (hk - 0.5) * 0.28, 0.22 + (1.0 - fk) * 0.08, 0.085, 0.0, 0.05, hk);
      let lb = evalLeaf(p, pt, ang - 0.92 + (hk - 0.5) * 0.28, 0.22 + (1.0 - fk) * 0.08, 0.085, 0.0, 0.05, fract(hk + 0.52));
      acc = compositeOver(acc, la, mix(0.66, 1.05, fk));
      acc = compositeOver(acc, lb, mix(0.64, 1.02, fk));
    }
  }
  return acc;
}

@compute @workgroup_size(8, 8, 1)
fn cs_gen_leaf_atlas(@builtin(global_invocation_id) gid: vec3<u32>) {
  if (gid.x >= 512u || gid.y >= 512u) {
    return;
  }
  let qx = gid.x / 256u;
  let qy = gid.y / 256u;
  let lx = f32(gid.x % 256u) + 0.5;
  let ly = f32(gid.y % 256u) + 0.5;
  let uv = vec2<f32>(lx / 256.0, ly / 256.0);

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
  let borderMask = smoothstep(0.02, 0.065, edgeDist);
  let microNoise = valueNoise2(vec2<f32>(f32(gid.x), f32(gid.y)) * 0.14);
  col.r = clamp(col.r * (0.90 + 0.18 * microNoise), 0.22, 1.0);
  col.a = col.a * borderMask;

  textureStore(outTex, vec2<i32>(i32(gid.x), i32(gid.y)), col);
}
