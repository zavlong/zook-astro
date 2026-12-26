// Zook Astro — Exact Planet-Space Integer Cell ID + Local f32 Noise & Crater Helpers (WGSL)
//
// Concatenated after `samplePlanet.wgsl` for Stage 5 terrain, water, and tree shaders.
// Eliminates periodic `& mask` wrapping and giant `f32` planet-radius coordinates by
// keeping every sample anchored to a snapped global `i32` 1-meter planet cell ID + `[0, 1)`
// local `f32` fractional offset (`anchorCell + anchorFrac + localOffsetM`).

struct PlanetCellPos {
  cell: vec3<i32>,
  frac: vec3<f32>,
};

// C² quintic Hermite interpolation (zero slope and curvature at both endpoints).
// Always pass lo < hi; use `1.0 - smootherstep(lo, hi, x)` for descending ramps.
fn smootherstep(lo: f32, hi: f32, x: f32) -> f32 {
  let t = clamp((x - lo) / max(1e-5, hi - lo), 0.0, 1.0);
  return t * t * t * (t * (t * 6.0 - 15.0) + 10.0);
}

// C² polynomial smooth maximum (eliminates hard C⁰ ring creases).
fn smax(a: f32, b: f32, k: f32) -> f32 {
  let h = max(k - abs(a - b), 0.0) / max(1e-5, k);
  return max(a, b) + h * h * h * k * (1.0 / 6.0);
}

// Combines snapped 1-meter `anchorCell` + `anchorFrac` with a small camera/tile-local
// `localOffsetM` and shifts down into exact power-of-two planet-space cell coordinates
// (`cellSize = 2^shift` meters). Neighboring tiles agree identically to sub-mm precision.
fn splitPlanetCell(
  anchorCell: vec3<i32>,
  anchorFrac: vec3<f32>,
  localOffsetM: vec3<f32>,
  shift: u32
) -> PlanetCellPos {
  let locFloorF = floor(localOffsetM);
  let locFrac = localOffsetM - locFloorF;
  let sumFrac = anchorFrac + locFrac;
  let carryF = floor(sumFrac);
  let mCell = anchorCell + vec3<i32>(locFloorF) + vec3<i32>(carryF);
  let mFrac = sumFrac - carryF;
  if (shift == 0u) {
    return PlanetCellPos(mCell, mFrac);
  }
  let coarseCell = mCell >> vec3<u32>(shift);
  let remMask = (1i << shift) - 1i;
  let remInt = mCell & vec3<i32>(remMask);
  let invScale = 1.0 / f32(1u << shift);
  let coarseFrac = (vec3<f32>(remInt) + mFrac) * invScale;
  return PlanetCellPos(coarseCell, coarseFrac);
}

// Seamless non-periodic C² quintic 3D value noise keyed directly on global `i32` cell IDs.
fn noise3DPlanetCell(c: PlanetCellPos, seed: u32) -> f32 {
  let f = c.frac;
  let uq = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);

  let ix0 = c.cell.x;
  let iy0 = c.cell.y;
  let iz0 = c.cell.z;
  let ix1 = ix0 + 1;
  let iy1 = iy0 + 1;
  let iz1 = iz0 + 1;

  let n000 = hash3f(ix0, iy0, iz0, seed);
  let n100 = hash3f(ix1, iy0, iz0, seed);
  let n010 = hash3f(ix0, iy1, iz0, seed);
  let n110 = hash3f(ix1, iy1, iz0, seed);
  let n001 = hash3f(ix0, iy0, iz1, seed);
  let n101 = hash3f(ix1, iy0, iz1, seed);
  let n011 = hash3f(ix0, iy1, iz1, seed);
  let n111 = hash3f(ix1, iy1, iz1, seed);

  let nx00 = mix(n000, n100, uq.x);
  let nx10 = mix(n010, n110, uq.x);
  let nx01 = mix(n001, n101, uq.x);
  let nx11 = mix(n011, n111, uq.x);
  return mix(mix(nx00, nx10, uq.y), mix(nx01, nx11, uq.y), uq.z);
}

fn fbm3DPlanetCell(
  anchorCell: vec3<i32>,
  anchorFrac: vec3<f32>,
  localOffsetM: vec3<f32>,
  baseShift: u32,
  seed: u32,
  octaves: u32
) -> f32 {
  var value: f32 = 0.0;
  var amp: f32 = 0.5;
  var norm: f32 = 0.0;
  for (var i: u32 = 0u; i < octaves; i = i + 1u) {
    let sh = select(0u, baseShift - i, baseShift >= i);
    let cp = splitPlanetCell(anchorCell, anchorFrac, localOffsetM, sh);
    value = value + amp * noise3DPlanetCell(cp, seed + i * 7919u);
    norm = norm + amp;
    amp = amp * 0.5;
  }
  return value / max(norm, 1e-5);
}

fn ridgedFbm3DPlanetCell(
  anchorCell: vec3<i32>,
  anchorFrac: vec3<f32>,
  localOffsetM: vec3<f32>,
  baseShift: u32,
  seed: u32,
  octaves: u32
) -> f32 {
  var value: f32 = 0.0;
  var amp: f32 = 0.55;
  var norm: f32 = 0.0;
  for (var i: u32 = 0u; i < octaves; i = i + 1u) {
    let sh = select(0u, baseShift - i, baseShift >= i);
    let cp = splitPlanetCell(anchorCell, anchorFrac, localOffsetM, sh);
    let n = noise3DPlanetCell(cp, seed + i * 6151u);
    let r = 1.0 - abs(n * 2.0 - 1.0);
    value = value + amp * (r * r);
    norm = norm + amp;
    amp = amp * 0.5;
  }
  return value / max(norm, 1e-5);
}

// Exact cell-boundary-continuous wave phase when `kInt` has integer components
// (since `2π * dot(cell, kInt)` is an exact integer multiple of `2π`).
fn planetWavePhase(c: PlanetCellPos, kInt: vec3<f32>) -> f32 {
  return 6.28318530718 * dot(c.frac, kInt);
}

// Non-periodic 3×3×3 planet-cell Voronoi query with exact local `f32` deltas.
// Returns vec4<f32>(minDist, cellHashA, cellHashB, clamp(secondDist - minDist, 0.0, 1.0)).
fn evalPlanetCellVoronoi3D(c: PlanetCellPos, seed: u32) -> vec4<f32> {
  var minDist: f32 = 10.0;
  var secondDist: f32 = 10.0;
  var bestA: f32 = 0.0;
  var bestB: f32 = 0.0;

  for (var dz: i32 = -1; dz <= 1; dz = dz + 1) {
    for (var dy: i32 = -1; dy <= 1; dy = dy + 1) {
      for (var dx: i32 = -1; dx <= 1; dx = dx + 1) {
        let ix = c.cell.x + dx;
        let iy = c.cell.y + dy;
        let iz = c.cell.z + dz;
        let jitter = hash3vec(ix, iy, iz, seed) * 0.60 + vec3<f32>(0.20);
        let delta = c.frac - (vec3<f32>(f32(dx), f32(dy), f32(dz)) + jitter);
        let dist = length(delta);
        if (dist < minDist) {
          secondDist = minDist;
          minDist = dist;
          bestA = hash3f(ix, iy, iz, seed + 409u);
          bestB = hash3f(ix, iy, iz, seed + 827u);
        } else if (dist < secondDist) {
          secondDist = dist;
        }
      }
    }
  }
  return vec4<f32>(minDist, bestA, bestB, clamp(secondDist - minDist, 0.0, 1.0));
}

// Overlap-safe 3×3×3 non-periodic planet-cell crater tier (zero wrapping, zero large-f32 loss).
// Returns vec2<f32>(deltaHeightM, ejectaSignal).
fn evalPlanetCellCraters3D(
  c: PlanetCellPos,
  seed: u32,
  spawnProb: f32,
  depthMin: f32,
  depthMax: f32,
  allowPeak: bool
) -> vec2<f32> {
  var dh: f32 = 0.0;
  var ej: f32 = 0.0;
  for (var dz: i32 = -1; dz <= 1; dz = dz + 1) {
    for (var dy: i32 = -1; dy <= 1; dy = dy + 1) {
      for (var dx: i32 = -1; dx <= 1; dx = dx + 1) {
        let ix = c.cell.x + dx;
        let iy = c.cell.y + dy;
        let iz = c.cell.z + dz;
        if (hash3f(ix, iy, iz, seed + 409u) > spawnProb) {
          continue;
        }
        let jitter = hash3vec(ix, iy, iz, seed) * 0.60 + vec3<f32>(0.20);
        let delta = c.frac - (vec3<f32>(f32(dx), f32(dy), f32(dz)) + jitter);
        let sizeH = hash3f(ix, iy, iz, seed + 827u);
        let rad = 0.16 + 0.24 * sizeH;
        let dist = length(delta);
        let uc = dist / rad;
        if (uc < 1.38) {
          let cDepth = mix(depthMin, depthMax, sizeH);
          let bowl = 1.0 - smootherstep(0.0, 0.84, uc);
          let rim = smootherstep(0.54, 0.88, uc) * (1.0 - smootherstep(0.88, 1.38, uc));
          let peak = select(
            0.0,
            (1.0 - smootherstep(0.0, 0.28, uc)) * cDepth * 0.34,
            allowPeak && sizeH > 0.48
          );
          dh = dh - bowl * cDepth + peak + rim * cDepth * 0.38;
          ej = ej + (rim * 0.85 - bowl * 0.55);
        }
      }
    }
  }
  return vec2<f32>(dh, ej);
}
