// Zook Astro — 3-Pass 8-Bit LSD GPU Radix Sort for 4M 3DGS Splats (WGSL)
//
// Algorithm inspired by Gaussian-Splat-Lite (`RadixSort.js`), Apache-2.0 License.
// Pure standard WGSL (zero subgroup extensions required):
//   - 24-bit monotonic log depth keys sorted in 3 passes (shift = 0, 8, 16; 256 buckets).
//   - WG_SIZE = 256, EPT = 8, EPWG = 2048 -> 4M splats = 1,954 workgroups (<< 65,535 limit).
//   - 3-level Blelloch exclusive prefix scan (512 items/WG -> up to 512^3 = 134M entries).
//   - Bank-conflict-free bitmask rank scatter (`digitMasks[2048]`, 8 rounds, stable LSD).
//   - Every entrypoint uses explicit GPUBindGroupLayout with <= 6 storage buffers.

struct RadixUniforms {
  param0: u32, // shiftBits (0, 8, 16) for hist/reorder; levelIdx (0, 1, 2) for scan/add
  pad1: u32,
  pad2: u32,
  pad3: u32,
};

@group(0) @binding(0) var<uniform> radixU: RadixUniforms;
@group(0) @binding(1) var<storage, read> sortInfo: array<u32, 8>; // [vis, numWG, histLen, l1WG, l2WG, emitted, 0, 0]

// Histogram (`radixHistBGL`: bindings 0, 1, 2, 3 -> 3 storage buffers)
@group(0) @binding(2) var<storage, read> keysIn: array<u32>;
@group(0) @binding(3) var<storage, read_write> blockSumsRW: array<u32>;

// Prefix scan & add (`radixScanBGL`: bindings 0, 1, 4, 5 -> 3 storage buffers)
@group(0) @binding(4) var<storage, read_write> scanData: array<u32>;
@group(0) @binding(5) var<storage, read_write> scanBlockSums: array<u32>;

// Reorder scatter (`radixReorderBGL`: bindings 0, 1, 2, 6, 7, 8, 9 -> 6 storage buffers)
@group(0) @binding(6) var<storage, read> valsIn: array<u32>;
@group(0) @binding(7) var<storage, read> blockSumsRO: array<u32>;
@group(0) @binding(8) var<storage, read_write> keysOut: array<u32>;
@group(0) @binding(9) var<storage, read_write> valsOut: array<u32>;

var<workgroup> localHist: array<atomic<u32>, 256>;
var<workgroup> scanBuf: array<u32, 512>;
var<workgroup> digitOffsets: array<u32, 256>;
var<workgroup> digitMasks: array<atomic<u32>, 2048>;

// Bijection mapping (word w in 0..7, digit d in 0..255) -> [0..2047] with bank spread across w.
fn maskIdx(w: u32, d: u32) -> u32 {
  return (w << 8u) | (d ^ ((w * 33u) & 255u));
}

@compute @workgroup_size(256, 1, 1)
fn cs_radix_histogram(
  @builtin(workgroup_id) wgVec: vec3<u32>,
  @builtin(local_invocation_id) lidVec: vec3<u32>
) {
  let wgId = wgVec.x;
  let lid = lidVec.x;
  let vis = sortInfo[0];
  let numWG = sortInfo[1];
  let shift = radixU.param0;

  atomicStore(&localHist[lid], 0u);
  workgroupBarrier();

  let base = wgId * 2048u;
  for (var i: u32 = 0u; i < 8u; i = i + 1u) {
    let idx = base + i * 256u + lid;
    if (idx < vis) {
      let digit = (keysIn[idx] >> shift) & 0xffu;
      atomicAdd(&localHist[digit], 1u);
    }
  }
  workgroupBarrier();

  if (wgId < numWG) {
    blockSumsRW[lid * numWG + wgId] = atomicLoad(&localHist[lid]);
  }
}

fn resolveScanLen(levelIdx: u32) -> u32 {
  if (levelIdx == 0u) {
    return sortInfo[2]; // histLen
  }
  if (levelIdx == 1u) {
    return sortInfo[3]; // l1WG
  }
  return sortInfo[4]; // l2WG
}

@compute @workgroup_size(256, 1, 1)
fn cs_prefix_scan_512(
  @builtin(workgroup_id) wgVec: vec3<u32>,
  @builtin(local_invocation_id) lidVec: vec3<u32>
) {
  let wgId = wgVec.x;
  let lid = lidVec.x;
  let count = resolveScanLen(radixU.param0);
  let base = wgId * 512u;
  let i0 = base + lid;
  let i1 = base + lid + 256u;

  var v0: u32 = 0u;
  if (i0 < count) {
    v0 = scanData[i0];
  }
  var v1: u32 = 0u;
  if (i1 < count) {
    v1 = scanData[i1];
  }
  scanBuf[lid] = v0;
  scanBuf[lid + 256u] = v1;

  // Blelloch up-sweep (reduction)
  var stride: u32 = 1u;
  for (var d: u32 = 256u; d > 0u; d = d >> 1u) {
    workgroupBarrier();
    if (lid < d) {
      let ai = stride * (2u * lid + 1u) - 1u;
      let bi = stride * (2u * lid + 2u) - 1u;
      scanBuf[bi] = scanBuf[bi] + scanBuf[ai];
    }
    stride = stride << 1u;
  }

  workgroupBarrier();
  if (lid == 0u) {
    scanBlockSums[wgId] = scanBuf[511u];
    scanBuf[511u] = 0u;
  }

  // Blelloch down-sweep (exclusive scan)
  for (var d: u32 = 1u; d < 512u; d = d << 1u) {
    stride = stride >> 1u;
    workgroupBarrier();
    if (lid < d) {
      let ai = stride * (2u * lid + 1u) - 1u;
      let bi = stride * (2u * lid + 2u) - 1u;
      let tmp = scanBuf[ai];
      scanBuf[ai] = scanBuf[bi];
      scanBuf[bi] = scanBuf[bi] + tmp;
    }
  }
  workgroupBarrier();

  if (i0 < count) {
    scanData[i0] = scanBuf[lid];
  }
  if (i1 < count) {
    scanData[i1] = scanBuf[lid + 256u];
  }
}

@compute @workgroup_size(256, 1, 1)
fn cs_prefix_add_512(
  @builtin(workgroup_id) wgVec: vec3<u32>,
  @builtin(local_invocation_id) lidVec: vec3<u32>
) {
  let wgId = wgVec.x;
  let lid = lidVec.x;
  let count = resolveScanLen(radixU.param0);
  let addVal = scanBlockSums[wgId];
  let base = wgId * 512u;
  let i0 = base + lid;
  let i1 = base + lid + 256u;

  if (i0 < count) {
    scanData[i0] = scanData[i0] + addVal;
  }
  if (i1 < count) {
    scanData[i1] = scanData[i1] + addVal;
  }
}

@compute @workgroup_size(256, 1, 1)
fn cs_radix_reorder(
  @builtin(workgroup_id) wgVec: vec3<u32>,
  @builtin(local_invocation_id) lidVec: vec3<u32>
) {
  let wgId = wgVec.x;
  let lid = lidVec.x;
  let vis = sortInfo[0];
  let numWG = sortInfo[1];
  let shift = radixU.param0;

  let wordIdx = lid >> 5u;
  let bitIdx = lid & 31u;
  let myBit = 1u << bitIdx;
  let lowerMask = myBit - 1u;

  var baseOff: u32 = 0u;
  if (wgId < numWG) {
    baseOff = blockSumsRO[lid * numWG + wgId];
  }
  digitOffsets[lid] = baseOff;
  for (var w: u32 = 0u; w < 8u; w = w + 1u) {
    atomicStore(&digitMasks[maskIdx(w, lid)], 0u);
  }
  workgroupBarrier();

  let wgBase = wgId * 2048u;
  for (var roundIdx: u32 = 0u; roundIdx < 8u; roundIdx = roundIdx + 1u) {
    let idx = wgBase + roundIdx * 256u + lid;
    let isValid = idx < vis;
    var key: u32 = 0u;
    var val: u32 = 0u;
    var digit: u32 = 0u;

    if (isValid) {
      key = keysIn[idx];
      val = valsIn[idx];
      digit = (key >> shift) & 0xffu;
      atomicOr(&digitMasks[maskIdx(wordIdx, digit)], myBit);
    }
    workgroupBarrier();

    if (isValid) {
      var rank: u32 = 0u;
      for (var w: u32 = 0u; w < wordIdx; w = w + 1u) {
        rank = rank + countOneBits(atomicLoad(&digitMasks[maskIdx(w, digit)]));
      }
      rank = rank + countOneBits(atomicLoad(&digitMasks[maskIdx(wordIdx, digit)]) & lowerMask);
      let dst = digitOffsets[digit] + rank;
      keysOut[dst] = key;
      valsOut[dst] = val;
    }
    workgroupBarrier();

    var roundCount: u32 = 0u;
    for (var w: u32 = 0u; w < 8u; w = w + 1u) {
      roundCount = roundCount + countOneBits(atomicExchange(&digitMasks[maskIdx(w, lid)], 0u));
    }
    digitOffsets[lid] = digitOffsets[lid] + roundCount;
    workgroupBarrier();
  }
}
