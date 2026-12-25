// Zook Astro — Stage 2 Polyphase Box-Filter Mipmap Compute Kernel (WGSL)
//
// Downsamples `srcMip` -> `dstMip` exclusively for the active `layerList` batch.
// Uses exact polyphase weights when `srcMip` dimensions are odd (e.g. 65 -> 32)
// so mip levels stay centered, energy-conserving, and shimmer-free at distance.

@group(0) @binding(0) var srcMip: texture_2d_array<f32>;
@group(0) @binding(1) var dstMip: texture_storage_2d_array<rgba16float, write>;
@group(0) @binding(2) var<storage, read> layerList: array<u32>;

@compute @workgroup_size(8, 8, 1)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
  let dstDims = textureDimensions(dstMip);
  if (gid.x >= dstDims.x || gid.y >= dstDims.y || gid.z >= arrayLength(&layerList)) {
    return;
  }

  let srcDims = textureDimensions(srcMip);
  let layer = i32(layerList[gid.z]);
  let maxSX = i32(srcDims.x) - 1;
  let maxSY = i32(srcDims.y) - 1;

  let xEven = (srcDims.x & 1u) == 0u;
  let yEven = (srcDims.y & 1u) == 0u;

  let sx0 = min(i32(gid.x * 2u), maxSX);
  let sx1 = min(sx0 + 1, maxSX);
  let sx2 = min(sx0 + 2, maxSX);

  let sy0 = min(i32(gid.y * 2u), maxSY);
  let sy1 = min(sy0 + 1, maxSY);
  let sy2 = min(sy0 + 2, maxSY);

  var wx0: f32 = 0.5;
  var wx1: f32 = 0.5;
  var wx2: f32 = 0.0;
  if (!xEven) {
    let invSX = 1.0 / f32(srcDims.x);
    wx0 = f32(dstDims.x - gid.x) * invSX;
    wx1 = f32(dstDims.x) * invSX;
    wx2 = f32(gid.x + 1u) * invSX;
  }

  var wy0: f32 = 0.5;
  var wy1: f32 = 0.5;
  var wy2: f32 = 0.0;
  if (!yEven) {
    let invSY = 1.0 / f32(srcDims.y);
    wy0 = f32(dstDims.y - gid.y) * invSY;
    wy1 = f32(dstDims.y) * invSY;
    wy2 = f32(gid.y + 1u) * invSY;
  }

  let row0 =
    textureLoad(srcMip, vec2<i32>(sx0, sy0), layer, 0) * wx0 +
    textureLoad(srcMip, vec2<i32>(sx1, sy0), layer, 0) * wx1 +
    textureLoad(srcMip, vec2<i32>(sx2, sy0), layer, 0) * wx2;

  let row1 =
    textureLoad(srcMip, vec2<i32>(sx0, sy1), layer, 0) * wx0 +
    textureLoad(srcMip, vec2<i32>(sx1, sy1), layer, 0) * wx1 +
    textureLoad(srcMip, vec2<i32>(sx2, sy1), layer, 0) * wx2;

  var result = row0 * wy0 + row1 * wy1;
  if (!yEven) {
    let row2 =
      textureLoad(srcMip, vec2<i32>(sx0, sy2), layer, 0) * wx0 +
      textureLoad(srcMip, vec2<i32>(sx1, sy2), layer, 0) * wx1 +
      textureLoad(srcMip, vec2<i32>(sx2, sy2), layer, 0) * wx2;
    result = result + row2 * wy2;
  }

  textureStore(dstMip, vec2<i32>(i32(gid.x), i32(gid.y)), layer, result);
}
