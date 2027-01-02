// Zook Astro — Sorted 3DGS Soft Premultiplied-Alpha Reverse-Z Rasterizer (WGSL)
//
// Exact flat-top super-Gaussian kernel evaluation & tight support-radius edge fade
// adapted from Gaussian-Splat-Lite (`SplatKernel.js`), Apache-2.0 License.
//
// Render pipeline state:
//   - Color attachment format: `'rgba16float'` (true linear HDR)
//   - Reverse-Z depth test: `depthWriteEnabled: false`, `depthCompare: 'greater-equal'`
//   - Premultiplied alpha blending: `srcFactor: 'one'`, `dstFactor: 'one-minus-src-alpha'`, `operation: 'add'`
//   - Explicit `splatRenderBGL` (2 vertex-only read-only storage buffers).

struct ProjectedSplat {
  ndcX: f32,
  ndcY: f32,
  ndcZ: f32,
  axis1Packed: u32, // pack2x16float(axis1.xy) in NDC (1-sigma)
  axis2Packed: u32, // pack2x16float(axis2.xy) in NDC (1-sigma)
  rgPacked: u32,    // pack2x16float(rgb.rg)
  bkPacked: u32,    // pack2x16float(vec2<f32>(rgb.b, kernelPower))
  arPacked: u32,    // pack2x16float(vec2<f32>(alpha, supportRadius))
};

struct SplatRenderUniforms {
  viewport: vec4<f32>, // .xy = (w, h), .zw = (1/w, 1/h)
  params: vec4<f32>,   // .x = minAlpha, .yzw = reserved
};

@group(0) @binding(0) var<uniform> renderU: SplatRenderUniforms;
@group(0) @binding(1) var<storage, read> projectedSplats: array<ProjectedSplat>;
@group(0) @binding(2) var<storage, read> sortedIndices: array<u32>;

struct SplatVSOut {
  @builtin(position) pos: vec4<f32>,
  @location(0) localSigma: vec2<f32>,
  @location(1) @interpolate(flat) colorRgb: vec3<f32>,
  @location(2) @interpolate(flat) kernelInfo: vec3<f32>, // (alpha, kernelPower, supportRadiusSq)
};

@vertex
fn vs_splat_render(
  @builtin(vertex_index) vid: u32,
  @builtin(instance_index) instIdx: u32
) -> SplatVSOut {
  var quadCorners = array<vec2<f32>, 6>(
    vec2<f32>(-1.0, -1.0),
    vec2<f32>( 1.0, -1.0),
    vec2<f32>( 1.0,  1.0),
    vec2<f32>(-1.0, -1.0),
    vec2<f32>( 1.0,  1.0),
    vec2<f32>(-1.0,  1.0)
  );

  let splatIdx = sortedIndices[instIdx];
  let sp = projectedSplats[splatIdx];

  let axis1 = unpack2x16float(sp.axis1Packed);
  let axis2 = unpack2x16float(sp.axis2Packed);
  let rg = unpack2x16float(sp.rgPacked);
  let bk = unpack2x16float(sp.bkPacked);
  let ar = unpack2x16float(sp.arPacked);

  let alpha = ar.x;
  let supportRadius = max(ar.y, 1.0);

  let corner = quadCorners[vid];
  let localSigma = corner * supportRadius;
  let ndcOffset = axis1 * localSigma.x + axis2 * localSigma.y;

  var out: SplatVSOut;
  out.pos = vec4<f32>(sp.ndcX + ndcOffset.x, sp.ndcY + ndcOffset.y, sp.ndcZ, 1.0);
  out.localSigma = localSigma;
  out.colorRgb = vec3<f32>(rg.x, rg.y, bk.x);
  out.kernelInfo = vec3<f32>(alpha, bk.y, supportRadius * supportRadius);
  return out;
}

@fragment
fn fs_splat_render(in: SplatVSOut) -> @location(0) vec4<f32> {
  let r2 = dot(in.localSigma, in.localSigma);
  let supportRadiusSq = in.kernelInfo.z;
  if (r2 >= supportRadiusSq) {
    discard;
  }

  let baseAlpha = in.kernelInfo.x;
  let rawKP = in.kernelInfo.y;
  let isLeaf = rawKP < -0.01;
  let kernelPower = select(max(rawKP, 0.0), -rawKP, isLeaf);
  var r2Eval = r2;
  var shadeMul = 1.0;
  if (isLeaf) {
    let supR = sqrt(max(supportRadiusSq, 1.0));
    let uL = clamp(in.localSigma.x / supR, -1.0, 1.0);
    let aU = abs(uL);
    let marginEnv = max(1e-4, 1.0 - aU * aU);
    // Pointed acuminate leaf tip & tapered petiole base fusing smoothly into 5-lobe palmate fans
    let serrate = 1.0 + 0.11 * sin(aU * 16.0) * marginEnv;
    let taper = clamp(pow(marginEnv, 0.52) * serrate, 0.08, 1.12);
    let sy = in.localSigma.y / taper;
    r2Eval = in.localSigma.x * in.localSigma.x + sy * sy;
    if (r2Eval >= supportRadiusSq) {
      discard;
    }
    // Translucent central midrib + subtle chevron lateral veins + gentle margin depth
    let vAbs = abs(in.localSigma.y);
    let midrib = exp(-vAbs * 7.5) * marginEnv;
    let latVein = pow(max(0.0, sin((uL * 13.0 - vAbs * 4.2) * 3.14159)), 6.0) * (1.0 - aU * 0.85) * smoothstep(0.04, 0.32, vAbs);
    shadeMul = clamp(0.90 + 0.18 * midrib + 0.08 * latVein - 0.10 * (r2Eval / max(supportRadiusSq, 1.0)), 0.72, 1.24);
  }

  // Exact GSL flat-top super-Gaussian kernel (Metal/Dawn NaN-safe at r2 -> 0)
  var kW = exp(-0.5 * r2Eval);
  if (kernelPower > 0.01) {
    if (kW >= 0.999999) {
      kW = 1.0;
    } else {
      kW = 1.0 - pow(max(1e-7, 1.0 - kW), kernelPower);
    }
  }

  // Rim fade inside outer 18% of supportRadiusSq so quad edges never hard-clip.
  let rimStart = supportRadiusSq * select(0.82, 0.90, isLeaf);
  let rimT = clamp((r2Eval - rimStart) / max(supportRadiusSq - rimStart, 1e-4), 0.0, 1.0);
  let edgeFade = 1.0 - rimT * rimT * (3.0 - 2.0 * rimT);

  let outAlpha = clamp(baseAlpha * kW * edgeFade, 0.0, 1.0);
  let minAlpha = max(renderU.params.x, 0.002);
  if (outAlpha < minAlpha) {
    discard;
  }

  // Premultiplied linear HDR output for (one, one-minus-src-alpha) compositing.
  return vec4<f32>(in.colorRgb * shadeMul * outAlpha, outAlpha);
}
