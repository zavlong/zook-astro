// Zook Astro — True 3DGS EWA 3D-to-2D Covariance Projection & Visibility Compaction (WGSL)
//
// Portions of the perspective EWA covariance Jacobian, low-pass anti-aliasing filter,
// opacity compensation, and super-Gaussian kernel power/support formulas are adapted from
// Gaussian-Splat-Lite (`ProjectionProgram.js`, `SplatKernel.js`), Apache-2.0 License.
//
// Pipeline stages in this module (explicit GPUBindGroupLayouts, <= 7 storage buffers/stage):
//   - `cs_reset_emitted`       (1,1,1): zeroes `emittedCountRW` before procedural emit passes.
//   - `cs_prepare_project`     (1,1,1): clamps emitted count, zeroes `visibleCountRW`, writes project indirect args.
//   - `cs_ewa_project`         (indirect): EWA 3D->2D projection, analytic DOF, super-Gaussian support, frustum/alpha cull, compaction.
//   - `cs_finalize_projection` (1,1,1): writes radix sort metadata, indirect compute args, and drawIndirect args.

struct SplatAttr {
  scaleAlpha: vec4<f32>, // .xyz = 3D semi-axes (m), .w = opacity alpha in [0, 1]
  quatColor: vec4<u32>,  // .x = pack2x16float(quat.xy), .y = pack2x16float(quat.zw),
                         // .z = pack2x16float(rgb.rg),  .w = pack2x16float(vec2<f32>(rgb.b, flagsF))
};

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

struct EwaProjectUniforms {
  viewMat: mat4x4<f32>,  // bytes 0..63   (anchor-relative -> view space)
  projMat: mat4x4<f32>,  // bytes 64..127 (view -> Reverse-Z infinite-far clip)
  tileRelCam: vec4<f32>, // bytes 128..143 (.xyz = tileOrigin - camPos, .w = nearM)
  viewport: vec4<f32>,   // bytes 144..159 (.x = w, .y = h, .z = focalX, .w = focalY)
  dofParams: vec4<f32>,  // bytes 160..175 (.x = dofEnabled, .y = focusDistM, .z = dofStrength, .w = preBlurVar)
  limits: vec4<u32>,     // bytes 176..191 (.x = maxSplats, .y = 0u, .z = 0u, .w = 0u)
};

// Shared uniform
@group(0) @binding(0) var<uniform> ewaU: EwaProjectUniforms;

// Reset / Prepare / Finalize bindings (`ewaResetFinalizeBGL`: 5 storage buffers)
@group(0) @binding(1) var<storage, read_write> emittedCountRW: atomic<u32>;
@group(0) @binding(2) var<storage, read_write> visibleCountRW: atomic<u32>;
@group(0) @binding(3) var<storage, read_write> drawIndirectArgs: array<u32, 4>;
@group(0) @binding(4) var<storage, read_write> sortInfoRW: array<u32, 8>;
@group(0) @binding(5) var<storage, read_write> sortIndirectArgs: array<u32, 16>;

// EWA Project bindings (`ewaProjectBGL`: binding 2 + bindings 6..11 = 7 storage buffers)
@group(0) @binding(6) var<storage, read> splatPosShape: array<vec4<f32>>;
@group(0) @binding(7) var<storage, read> splatAttrs: array<SplatAttr>;
@group(0) @binding(8) var<storage, read> sortInfoRO: array<u32, 8>;
@group(0) @binding(9) var<storage, read_write> projectedSplats: array<ProjectedSplat>;
@group(0) @binding(10) var<storage, read_write> sortKeysOut: array<u32>;
@group(0) @binding(11) var<storage, read_write> sortValsOut: array<u32>;

const MIN_SPLAT_ALPHA: f32 = 0.0039215686; // 1.0 / 255.0
const LOG_DEPTH_MAX_M: f32 = 160000.0;
const INV_LOG_DEPTH_DENOM: f32 = 0.051846476; // 1.0 / log2(1.0 + 160000.0 * 4.0)
const PROJ_WG_X_MAX: u32 = 32768u;

@compute @workgroup_size(1, 1, 1)
fn cs_reset_emitted() {
  atomicStore(&emittedCountRW, 0u);
  atomicStore(&visibleCountRW, 0u);
  drawIndirectArgs[0] = 6u;
  drawIndirectArgs[1] = 0u;
  drawIndirectArgs[2] = 0u;
  drawIndirectArgs[3] = 0u;
  sortInfoRW[0] = 0u;
  sortInfoRW[1] = 1u;
  sortInfoRW[2] = 256u;
  sortInfoRW[3] = 1u;
  sortInfoRW[4] = 1u;
  sortInfoRW[5] = 0u;
  sortInfoRW[6] = 0u;
  sortInfoRW[7] = 0u;
}

@compute @workgroup_size(1, 1, 1)
fn cs_prepare_project() {
  let maxSplats = ewaU.limits.x;
  let emitted = min(atomicLoad(&emittedCountRW), maxSplats);
  atomicStore(&visibleCountRW, 0u);
  sortInfoRW[5] = emitted;
  let projWG = max(1u, (emitted + 255u) / 256u);
  let wgX = min(projWG, PROJ_WG_X_MAX);
  let wgY = (projWG + PROJ_WG_X_MAX - 1u) / PROJ_WG_X_MAX;
  // Byte offset 48 (u32 index 12..14) holds 2D EWA projection dispatch args (safe up to 20M+ splats).
  sortIndirectArgs[12] = wgX;
  sortIndirectArgs[13] = wgY;
  sortIndirectArgs[14] = 1u;
  sortIndirectArgs[15] = 0u;
}

fn quatToMat3(qIn: vec4<f32>) -> mat3x3<f32> {
  let lenSq = dot(qIn, qIn);
  let q = select(vec4<f32>(0.0, 0.0, 0.0, 1.0), qIn * inverseSqrt(lenSq), lenSq > 1e-10);
  let x = q.x;
  let y = q.y;
  let z = q.z;
  let w = q.w;
  let xx = x * x;
  let yy = y * y;
  let zz = z * z;
  let xy = x * y;
  let xz = x * z;
  let yz = y * z;
  let wx = w * x;
  let wy = w * y;
  let wz = w * z;
  return mat3x3<f32>(
    vec3<f32>(1.0 - 2.0 * (yy + zz), 2.0 * (xy + wz), 2.0 * (xz - wy)),
    vec3<f32>(2.0 * (xy - wz), 1.0 - 2.0 * (xx + zz), 2.0 * (yz + wx)),
    vec3<f32>(2.0 * (xz + wy), 2.0 * (yz - wx), 1.0 - 2.0 * (xx + yy))
  );
}

@compute @workgroup_size(256, 1, 1)
fn cs_ewa_project(
  @builtin(workgroup_id) wid: vec3<u32>,
  @builtin(local_invocation_id) lid: vec3<u32>
) {
  let idx = (wid.y * PROJ_WG_X_MAX + wid.x) * 256u + lid.x;
  let emitted = sortInfoRO[5];
  if (idx >= emitted) {
    return;
  }

  let posShape = splatPosShape[idx];
  let attr = splatAttrs[idx];
  let alphaIn = attr.scaleAlpha.w;
  if (alphaIn < MIN_SPLAT_ALPHA) {
    return;
  }

  let centerRel = posShape.xyz + ewaU.tileRelCam.xyz;
  let viewPos = (ewaU.viewMat * vec4<f32>(centerRel, 1.0)).xyz;
  let depth = -viewPos.z;
  let nearM = max(ewaU.tileRelCam.w, 0.05);
  if (depth <= nearM) {
    return;
  }

  let p00 = ewaU.projMat[0][0];
  let p11 = ewaU.projMat[1][1];
  let invDepth = 1.0 / depth;
  let ndcX = (p00 * viewPos.x) * invDepth;
  let ndcY = (p11 * viewPos.y) * invDepth;
  if (abs(ndcX) > 1.35 || abs(ndcY) > 1.35) {
    return;
  }
  let qxy = unpack2x16float(attr.quatColor.x);
  let qzw = unpack2x16float(attr.quatColor.y);
  let rg = unpack2x16float(attr.quatColor.z);
  let bf = unpack2x16float(attr.quatColor.w);
  let q = vec4<f32>(qxy.x, qxy.y, qzw.x, qzw.y);
  // Reverse-Z infinite-far depth: near -> 1.0, far -> 0.0 (ground surfels pack negative sortBias in bf.y)
  let groundSortBias = max(0.0, -bf.y);
  let depthForZ = select(depth, max(nearM, depth - min(groundSortBias * 0.14, depth * 0.025)), groundSortBias > 0.01);
  let ndcZ = clamp(ewaU.projMat[3][2] / depthForZ, 0.0, 1.0);

  let scales = max(attr.scaleAlpha.xyz, vec3<f32>(1e-4));
  let rotW = quatToMat3(q);
  let viewRot = mat3x3<f32>(
    ewaU.viewMat[0].xyz,
    ewaU.viewMat[1].xyz,
    ewaU.viewMat[2].xyz
  );
  let m0 = viewRot * (rotW[0] * scales.x);
  let m1 = viewRot * (rotW[1] * scales.y);
  let m2 = viewRot * (rotW[2] * scales.z);

  // Perspective EWA Jacobian J with frustum-margin clamping to prevent edge blowup.
  let limX = 1.3 / max(p00, 1e-4);
  let limY = 1.3 / max(p11, 1e-4);
  let txClamped = clamp(viewPos.x * invDepth, -limX, limX) * depth;
  let tyClamped = clamp(viewPos.y * invDepth, -limY, limY) * depth;

  let focalX = ewaU.viewport.z;
  let focalY = ewaU.viewport.w;
  let j00 = focalX * invDepth;
  let j11 = focalY * invDepth;
  let j02 = focalX * txClamped * invDepth * invDepth;
  let j12 = focalY * tyClamped * invDepth * invDepth;

  // T = J * M (2x3); Sigma_2D = T * T^T in pixel^2.
  let txVec = vec3<f32>(j00 * m0.x + j02 * m0.z, j00 * m1.x + j02 * m1.z, j00 * m2.x + j02 * m2.z);
  let tyVec = vec3<f32>(j11 * m0.y + j12 * m0.z, j11 * m1.y + j12 * m1.z, j11 * m2.y + j12 * m2.z);

  let covA = dot(txVec, txVec);
  let covB = dot(txVec, tyVec);
  let covD = dot(tyVec, tyVec);

  // Low-pass EWA variance floor (0.025 min floor for razor-sharp leaves & bark) + analytic DOF CoC variance.
  var blurVar = max(ewaU.dofParams.w, 0.025);
  if (ewaU.dofParams.x > 0.5) {
    let focusDist = max(ewaU.dofParams.y, 0.5);
    let cocPx = min(ewaU.dofParams.z * abs(depth - focusDist) / max(depth, 0.25), 28.0);
    blurVar = blurVar + cocPx * cocPx * 0.25;
  }

  let detOrig = max(covA * covD - covB * covB, 0.0);
  let aBlur = covA + blurVar;
  let dBlur = covD + blurVar;
  let det = max(aBlur * dBlur - covB * covB, 1e-6);

  // Energy-conserving opacity compensation: prevents sub-pixel grass/foliage sparkle.
  let comp = sqrt(clamp(detOrig / det, 0.0, 1.0));
  let alphaOut = clamp(alphaIn * comp, 0.0, 1.0);
  if (alphaOut < MIN_SPLAT_ALPHA) {
    return;
  }

  // Exact GSL flat-top super-Gaussian kernel power & tight wide support radius (SplatKernel.js).
  let shapeAmt = clamp(posShape.w, 0.0, 1.0);
  let kShape = 1.0 + 4.0 * shapeAmt;
  let kernelPower = select(0.0, clamp(exp((kShape * kShape - 1.0) / 2.7182818), 0.0, 16384.0), kShape > 1.001);
  let tMin = clamp(MIN_SPLAT_ALPHA / max(alphaOut, MIN_SPLAT_ALPHA), 1e-6, 0.9999);
  var r2Max: f32;
  if (kernelPower <= 0.01) {
    r2Max = max(-2.0 * log(tMin), 0.02);
  } else {
    let uTerm = log(max(1.0 - tMin, 1e-6)) / kernelPower;
    let gThresh = select(1.0 - exp(uTerm), -uTerm * (1.0 + 0.5 * uTerm), abs(uTerm) < 1e-4);
    r2Max = max(-2.0 * log(max(gThresh, 1e-7)), 0.02);
  }
  let maxSup = min(2.78 + max(0.0, kShape - 1.0) * 0.24, 3.65);
  let supportRadius = clamp(sqrt(r2Max) * 1.01, 1.02, maxSup);

  // Exact symmetric 2x2 eigenvalues & numerically stable eigenvectors.
  let mid = 0.5 * (aBlur + dBlur);
  let halfDiff = 0.5 * (aBlur - dBlur);
  let disc = sqrt(max(halfDiff * halfDiff + covB * covB, 0.0));
  let lambda1 = max(mid + disc, 1e-4);
  let lambda2 = max(mid - disc, 1e-4);

  let rawE1 = select(vec2<f32>(covB, -halfDiff + disc), vec2<f32>(halfDiff + disc, covB), aBlur >= dBlur);
  let e1LenSq = dot(rawE1, rawE1);
  let e1 = select(vec2<f32>(1.0, 0.0), rawE1 * inverseSqrt(e1LenSq), e1LenSq > 1e-12);
  let e2 = vec2<f32>(-e1.y, e1.x);

  let maxRadPx = min(ewaU.viewport.x, ewaU.viewport.y) * 0.36;
  let r1Px = min(sqrt(lambda1), maxRadPx);
  let r2Px = min(sqrt(lambda2), maxRadPx);
  if (r1Px * supportRadius < 0.55) {
    return;
  }

  let pxToNdc = vec2<f32>(2.0 / max(ewaU.viewport.x, 1.0), 2.0 / max(ewaU.viewport.y, 1.0));
  let axis1Ndc = e1 * r1Px * pxToNdc;
  let axis2Ndc = e2 * r2Px * pxToNdc;

  let aabbX = (abs(axis1Ndc.x) + abs(axis2Ndc.x)) * supportRadius;
  let aabbY = (abs(axis1Ndc.y) + abs(axis2Ndc.y)) * supportRadius;
  if (abs(ndcX) > 1.0 + aabbX || abs(ndcY) > 1.0 + aabbY) {
    return;
  }

  let slot = atomicAdd(&visibleCountRW, 1u);
  if (slot >= ewaU.limits.x) {
    return;
  }

  let isBotanicalLeaf = bf.y > 1.5;
  let packedKP = select(kernelPower, -max(kernelPower, 0.08), isBotanicalLeaf);
  projectedSplats[slot] = ProjectedSplat(
    ndcX,
    ndcY,
    ndcZ,
    pack2x16float(axis1Ndc),
    pack2x16float(axis2Ndc),
    pack2x16float(clamp(rg, vec2<f32>(0.0), vec2<f32>(65000.0))),
    pack2x16float(vec2<f32>(clamp(bf.x, 0.0, 65000.0), packedKP)),
    pack2x16float(vec2<f32>(alphaOut, supportRadius))
  );

  // 24-bit monotonic log back-to-front depth key: farthest -> 0, nearest -> 0x00ffffffu.
  let clampedDepth = clamp(depth + groundSortBias, 0.0, LOG_DEPTH_MAX_M);
  let logNorm = clamp(log2(1.0 + clampedDepth * 4.0) * INV_LOG_DEPTH_DENOM, 0.0, 1.0);
  let depth24 = u32(logNorm * 16777215.0 + 0.5);
  sortKeysOut[slot] = 0x00ffffffu - min(depth24, 0x00ffffffu);
  sortValsOut[slot] = slot;
}

@compute @workgroup_size(1, 1, 1)
fn cs_finalize_projection() {
  let maxSplats = ewaU.limits.x;
  let vis = min(atomicLoad(&visibleCountRW), maxSplats);
  let numWG = max(1u, (vis + 2047u) / 2048u);
  let histLen = 256u * numWG;
  let l1WG = max(1u, (histLen + 511u) / 512u);
  let l2WG = max(1u, (l1WG + 511u) / 512u);

  sortInfoRW[0] = vis;
  sortInfoRW[1] = numWG;
  sortInfoRW[2] = histLen;
  sortInfoRW[3] = l1WG;
  sortInfoRW[4] = l2WG;

  // Byte offset 0: histogram & reorder indirect dispatch args [numWG, 1, 1]
  sortIndirectArgs[0] = numWG;
  sortIndirectArgs[1] = 1u;
  sortIndirectArgs[2] = 1u;
  sortIndirectArgs[3] = 0u;
  // Byte offset 16: L1 prefix scan/add indirect dispatch args [l1WG, 1, 1]
  sortIndirectArgs[4] = l1WG;
  sortIndirectArgs[5] = 1u;
  sortIndirectArgs[6] = 1u;
  sortIndirectArgs[7] = 0u;
  // Byte offset 32: L2 prefix scan/add indirect dispatch args [l2WG, 1, 1]
  sortIndirectArgs[8] = l2WG;
  sortIndirectArgs[9] = 1u;
  sortIndirectArgs[10] = 1u;
  sortIndirectArgs[11] = 0u;

  drawIndirectArgs[0] = 6u;
  drawIndirectArgs[1] = vis;
  drawIndirectArgs[2] = 0u;
  drawIndirectArgs[3] = 0u;
}
