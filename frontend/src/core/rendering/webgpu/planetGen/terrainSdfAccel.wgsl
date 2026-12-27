// Zook Astro — Coarse 11-Ring SDF Acceleration Grid & 3D Collision Probe (WGSL)
//
// Concatenated after `samplePlanet.wgsl`, `planetCellNoise.wgsl`,
// `terrainCityField.wgsl`, and `terrainSdfField.wgsl`.
//
// Entry points (each <= 5 storage buffers, well within WebGPU's 8-buffer stage limit):
//   1. `cs_bake_sdf_accel`  (5 storage): evaluates `evalBaseTerrainHeight` at a single call site
//      across dirty 65x65 rings (pure radial altitudes, NO curvature drop baked in).
//   2. `cs_build_sdf_bounds` (5 storage): computes race-free 3x3 min/max bounds padded with
//      `SDF_MAX_CAVE_CARVE_M` & `SDF_MAX_OVERHANG_LIFT_M`, central-difference `baseSlope`,
//      and bakes `settlementClear` into `sdfAccelClimate.w` for O(1) raymarch lookup.
//   3. `cs_probe_sdf`       (4 storage): 5x5 local floor altitudes at 2m spacing + center
//      ceiling altitude + 3D SDF camera distance & wall normal push-out (144 B / 36 floats).

struct SdfBakeUniforms {
  // 0..63 (exact 64-byte PlanetParams)
  planet: PlanetParams,
  // 64..79 (.xyz = anchorDir/up, .w = planetRadiusM)
  anchorDir: vec4<f32>,
  // 80..95 (.xyz = east, .w = colonyIntensity)
  east: vec4<f32>,
  // 96..111 (.xyz = north, .w = freezingK)
  north: vec4<f32>,
  // 112..127 (hasLiquid, isNoSurface, pressureBar, isMolten)
  flags: vec4<f32>,
  // 128..143 (.xyz = anchorCell, .w = cityCount)
  anchorCell: vec4<i32>,
  // 144..159 (.xyz = anchorFrac, .w = floatingMode)
  anchorFrac: vec4<f32>,
  // 160..175 (camOffsetEastM, camOffsetNorthM, currentFeetAltM, camEyeAltM)
  probeCamMeta: vec4<f32>,
  // 176..191 (volumetricCaveDistM, eyeHeightM, feetInitializedFlag, reserved)
  probeParams: vec4<f32>,
};

struct SdfAccelRingMeta {
  // (.x = snapEastM, .y = snapNorthM, .z = cellSizeM, .w = halfSpanM)
  originCell: vec4<f32>,
  // (.x = dirtyFlag, .y = ringIndex, .z = 0, .w = 0)
  flags: vec4<u32>,
};

@group(0) @binding(0) var<uniform> bake: SdfBakeUniforms;
@group(0) @binding(1) var<storage, read> sdfRingMeta: array<SdfAccelRingMeta>;
@group(0) @binding(2) var<storage, read_write> sdfAccelBounds: array<vec4<f32>>;
@group(0) @binding(3) var<storage, read_write> sdfAccelClimate: array<vec4<f32>>;
@group(0) @binding(4) var<storage, read_write> sdfAccelLandform: array<vec4<f32>>;
@group(0) @binding(5) var<storage, read_write> sdfBaseHeightScratch: array<f32>;
@group(0) @binding(6) var<storage, read_write> sdfProbeOut: array<f32>;
@group(0) @binding(7) var<storage, read> settlement: SettlementBuffer;

const SDF_ACCEL_RING_COUNT_U: u32 = 11u;
const SDF_ACCEL_GRID_N_U: u32 = 64u;
const SDF_ACCEL_STRIDE_U: u32 = 65u;
const SDF_ACCEL_VERTS_PER_RING_U: u32 = 4225u;

fn buildSdfBakeCtx() -> SdfPlanetCtx {
  return SdfPlanetCtx(
    bake.planet,
    bake.anchorDir.xyz,
    max(bake.anchorDir.w, 1000.0),
    bake.east.xyz,
    bake.north.xyz,
    bake.anchorCell.xyz,
    bake.anchorFrac.xyz,
    bake.north.w,
    bake.flags.x,
    bake.flags.y,
    bake.flags.z,
    bake.flags.w,
    bake.east.w,
    min(u32(max(0, bake.anchorCell.w)), MAX_COLONY_CITIES),
    bake.anchorFrac.w
  );
}

// Entry point 1: Bake pure radial base terrain heights, climate & landforms on dirty rings.
// Storage buffers: sdfRingMeta, sdfAccelBounds, sdfAccelClimate, sdfAccelLandform, sdfBaseHeightScratch (5 <= 8).
@compute @workgroup_size(8, 8, 1)
fn cs_bake_sdf_accel(@builtin(global_invocation_id) gid: vec3<u32>) {
  let ringIdx = gid.z;
  if (gid.x >= SDF_ACCEL_STRIDE_U || gid.y >= SDF_ACCEL_STRIDE_U || ringIdx >= SDF_ACCEL_RING_COUNT_U) {
    return;
  }
  let rMeta = sdfRingMeta[ringIdx];
  if (rMeta.flags.x == 0u) {
    return;
  }

  let cellSize = rMeta.originCell.z;
  let dx = (f32(gid.x) - 32.0) * cellSize + rMeta.originCell.x;
  let dn = (f32(gid.y) - 32.0) * cellSize + rMeta.originCell.y;
  let R = max(bake.anchorDir.w, 1000.0);
  let invR = 1.0 / R;
  let localOffsetM = bake.east.xyz * dx + bake.north.xyz * dn;
  let dir3D = normalize(bake.anchorDir.xyz + localOffsetM * invR);

  let ctx = buildSdfBakeCtx();
  // Single call site to `evalBaseTerrainHeight` in this entry point (FXC/Tint compile safety).
  let res = evalBaseTerrainHeight(dir3D, localOffsetM, ctx);

  let idx = ringIdx * SDF_ACCEL_VERTS_PER_RING_U + gid.y * SDF_ACCEL_STRIDE_U + gid.x;
  sdfBaseHeightScratch[idx] = res.heightM;
  sdfAccelBounds[idx] = vec4<f32>(res.heightM, res.heightM, res.heightM, 0.0);
  sdfAccelClimate[idx] = vec4<f32>(res.elevRefined, res.tempRefined, res.moistRefined, 0.0);
  sdfAccelLandform[idx] = res.landform;
}

fn evalBakedSettlementClearance(dir3D: vec3<f32>, R: f32, cityCount: u32) -> f32 {
  if (cityCount == 0u || bake.east.w <= 0.01 || bake.flags.w > 0.5) {
    return 0.0;
  }
  let seed = bake.planet.planetSeed;
  let padRad = 18.0 / max(R, 1000.0);
  var clr: f32 = 0.0;
  for (var ci: u32 = 0u; ci < cityCount; ci = ci + 1u) {
    let cp = settlement.cities[ci];
    clr = max(clr, evalCityClearanceForPoint(dir3D, cp, ci, seed));
    let rOff = cityRoadOffset(cp);
    let rCnt = cityRoadCount(cp);
    if (rCnt > 0u && length(dir3D - cp.dirAndCore.xyz) < cp.radiiAndMeta.x * 1.45) {
      let hdrTotal = min(u32(max(0.0, settlement.roads[0].aAndWidth.y) + 0.5), MAX_ROAD_SEGMENTS - 1u);
      let rEnd = min(rOff + rCnt, hdrTotal + 1u);
      for (var lri: u32 = rOff; lri < rEnd; lri = lri + 1u) {
        clr = max(clr, evalRoadClearanceForSeg(dir3D, settlement.roads[lri], padRad));
      }
    }
  }
  let hdrInter = min(u32(max(0.0, settlement.roads[0].aAndWidth.x) + 0.5), MAX_ROAD_SEGMENTS - 1u);
  for (var ri: u32 = 1u; ri <= hdrInter; ri = ri + 1u) {
    clr = max(clr, evalRoadClearanceForSeg(dir3D, settlement.roads[ri], padRad));
  }
  return clamp(clr, 0.0, 1.0);
}

// Entry point 2: Build race-free 3x3 conservative altitude bounds + pure radial slope + baked settlementClear.
// Storage buffers: sdfRingMeta (1), sdfAccelBounds (2), sdfAccelClimate (3), sdfBaseHeightScratch (5), settlement (7) (5 <= 8).
@compute @workgroup_size(8, 8, 1)
fn cs_build_sdf_bounds(@builtin(global_invocation_id) gid: vec3<u32>) {
  let ringIdx = gid.z;
  if (gid.x >= SDF_ACCEL_STRIDE_U || gid.y >= SDF_ACCEL_STRIDE_U || ringIdx >= SDF_ACCEL_RING_COUNT_U) {
    return;
  }
  let rMeta = sdfRingMeta[ringIdx];
  if (rMeta.flags.x == 0u) {
    return;
  }

  let ringBase = ringIdx * SDF_ACCEL_VERTS_PER_RING_U;
  let gx = gid.x;
  let gz = gid.y;
  let cellSize = max(rMeta.originCell.z, 1.0);
  let centerIdx = ringBase + gz * SDF_ACCEL_STRIDE_U + gx;
  let baseH = sdfBaseHeightScratch[centerIdx];

  let xLo = select(gx - 1u, 0u, gx == 0u);
  let xHi = min(gx + 1u, SDF_ACCEL_GRID_N_U);
  let zLo = select(gz - 1u, 0u, gz == 0u);
  let zHi = min(gz + 1u, SDF_ACCEL_GRID_N_U);

  let hEPos = sdfBaseHeightScratch[ringBase + gz * SDF_ACCEL_STRIDE_U + xHi];
  let hENeg = sdfBaseHeightScratch[ringBase + gz * SDF_ACCEL_STRIDE_U + xLo];
  let hNPos = sdfBaseHeightScratch[ringBase + zHi * SDF_ACCEL_STRIDE_U + gx];
  let hNNeg = sdfBaseHeightScratch[ringBase + zLo * SDF_ACCEL_STRIDE_U + gx];

  let spanE = f32(max(1u, xHi - xLo)) * cellSize;
  let spanN = f32(max(1u, zHi - zLo)) * cellSize;
  let dhde = (hEPos - hENeg) / spanE;
  let dhdn = (hNPos - hNNeg) / spanN;
  let nPure = normalize(vec3<f32>(-dhde, 1.0, dhdn));
  let baseSlope = clamp(1.0 - max(0.0, nPure.y), 0.0, 1.0);

  var minH: f32 = baseH;
  var maxH: f32 = baseH;
  for (var oz: u32 = zLo; oz <= zHi; oz = oz + 1u) {
    let rowBase = ringBase + oz * SDF_ACCEL_STRIDE_U;
    for (var ox: u32 = xLo; ox <= xHi; ox = ox + 1u) {
      let h = sdfBaseHeightScratch[rowBase + ox];
      minH = min(minH, h);
      maxH = max(maxH, h);
    }
  }

  let isSolid = bake.flags.y < 0.5;
  let cavePad = select(0.0, SDF_MAX_CAVE_CARVE_M + 8.0, isSolid);
  let liftPad = select(0.0, SDF_MAX_OVERHANG_LIFT_M + 8.0, isSolid);
  let interpPad = min(cellSize * 0.65, 340.0) + (maxH - minH) * 0.18;

  // Ensure coarse bounds never cull floating cloud-city decks (+240 m) or ocean ports
  let cityCount = min(u32(max(0, bake.anchorCell.w)), MAX_COLONY_CITIES);
  let hasCities = bake.east.w > 0.01 && cityCount > 0u;
  if (hasCities && !isSolid && bake.anchorFrac.w >= 1.5) {
    maxH = max(maxH, 260.0);
  } else if (hasCities && isSolid && bake.flags.x > 0.5) {
    maxH = max(maxH, 16.0);
  }

  sdfAccelBounds[centerIdx] = vec4<f32>(
    minH - cavePad - interpPad,
    maxH + liftPad + interpPad,
    baseH,
    baseSlope
  );

  // Bake city/road volumetric clearance into sdfAccelClimate.w for O(1) raymarch & probe reads
  if (hasCities && bake.flags.w < 0.5) {
    let dx = (f32(gx) - 32.0) * cellSize + rMeta.originCell.x;
    let dn = (f32(gz) - 32.0) * cellSize + rMeta.originCell.y;
    let R = max(bake.anchorDir.w, 1000.0);
    let dir3D = normalize(bake.anchorDir.xyz + (bake.east.xyz * dx + bake.north.xyz * dn) / R);
    let clim = sdfAccelClimate[centerIdx];
    sdfAccelClimate[centerIdx] = vec4<f32>(clim.xyz, evalBakedSettlementClearance(dir3D, R, cityCount));
  }
}

struct ProbeGridSample {
  baseH: f32,
  baseSlope: f32,
  baseGradEN: vec2<f32>,
  elev: f32,
  tempK: f32,
  moist: f32,
  settlementClear: f32,
};

fn sampleAccelForProbe(dx: f32, dn: f32) -> ProbeGridSample {
  var ringIdx: u32 = 0u;
  for (var L: u32 = 0u; L < SDF_ACCEL_RING_COUNT_U; L = L + 1u) {
    let rm = sdfRingMeta[L];
    let relE = dx - rm.originCell.x;
    let relN = dn - rm.originCell.y;
    if (max(abs(relE), abs(relN)) <= rm.originCell.w * 0.999) {
      ringIdx = L;
      break;
    }
    ringIdx = L;
  }

  let rm = sdfRingMeta[ringIdx];
  let cellSize = max(rm.originCell.z, 1.0);
  let fx = clamp((dx - rm.originCell.x) / cellSize + 32.0, 0.0, 63.999);
  let fz = clamp((dn - rm.originCell.y) / cellSize + 32.0, 0.0, 63.999);
  let ix = u32(floor(fx));
  let iz = u32(floor(fz));
  let tx = fx - f32(ix);
  let tz = fz - f32(iz);

  let ringBase = ringIdx * SDF_ACCEL_VERTS_PER_RING_U;
  let i00 = ringBase + iz * SDF_ACCEL_STRIDE_U + ix;
  let i10 = i00 + 1u;
  let i01 = i00 + SDF_ACCEL_STRIDE_U;
  let i11 = i01 + 1u;

  let b00 = sdfAccelBounds[i00];
  let b10 = sdfAccelBounds[i10];
  let b01 = sdfAccelBounds[i01];
  let b11 = sdfAccelBounds[i11];

  let c00 = sdfAccelClimate[i00];
  let c10 = sdfAccelClimate[i10];
  let c01 = sdfAccelClimate[i01];
  let c11 = sdfAccelClimate[i11];

  let h0 = mix(b00.z, b10.z, tx);
  let h1 = mix(b01.z, b11.z, tx);
  let baseH = mix(h0, h1, tz);

  let s0 = mix(b00.w, b10.w, tx);
  let s1 = mix(b01.w, b11.w, tx);
  let baseSlope = mix(s0, s1, tz);

  let dhde = (mix(b10.z - b00.z, b11.z - b01.z, tz)) / cellSize;
  let dhdn = (mix(b01.z - b00.z, b11.z - b10.z, tx)) / cellSize;

  let cMix = mix(mix(c00, c10, tx), mix(c01, c11, tx), tz);
  return ProbeGridSample(baseH, baseSlope, vec2<f32>(dhde, dhdn), cMix.x, cMix.y, cMix.z, clamp(cMix.w, 0.0, 1.0));
}

// Entry point 3: 5x5 local 3D SDF floor probe + center ceiling & wall collision probe.
// Unified single-loop state machine with ONE `evalTerrainSdf3D` call site & non-constant loop bound (FXC/DXC compile safety).
// Storage buffers: sdfRingMeta (1), sdfAccelBounds (2), sdfAccelClimate (3), sdfProbeOut (6) (4 <= 8).
@compute @workgroup_size(5, 5, 1)
fn cs_probe_sdf(@builtin(local_invocation_id) lid: vec3<u32>) {
  if (lid.x >= 5u || lid.y >= 5u) {
    return;
  }
  let ctx = buildSdfBakeCtx();
  let R = ctx.R;
  let invR = 1.0 / R;

  let offE = (f32(lid.x) - 2.0) * 2.0;
  let offN = (f32(lid.y) - 2.0) * 2.0;
  let probeE = bake.probeCamMeta.x + offE;
  let probeN = bake.probeCamMeta.y + offN;

  let g = sampleAccelForProbe(probeE, probeN);
  let horizOffset = bake.east.xyz * probeE + bake.north.xyz * probeN;
  let settlementClear = g.settlementClear;

  let isSolid = bake.flags.y < 0.5;
  let isCenter = lid.x == 2u && lid.y == 2u;
  let volW = select(0.0, 1.0, isSolid && bake.probeParams.x > 1.0);
  let feetInit = bake.probeParams.z > 0.5;
  let curDrop = (probeE * probeE + probeN * probeN) * (0.5 * invR);

  var floorAlt: f32 = g.baseH;
  var ceilingAlt: f32 = 1e6;
  var camDist: f32 = 100.0;
  var camCaveMask: f32 = 0.0;
  var wallGrad = vec3<f32>(0.0, 1.0, 0.0);

  if (isSolid) {
    var phase: u32 = select(1u, 0u, feetInit);
    var curAlt: f32 = select(g.baseH + SDF_MAX_OVERHANG_LIFT_M + 10.0, bake.probeCamMeta.z + 2.2, feetInit);
    var eyeAlt: f32 = curAlt;
    var maxCeilAlt: f32 = curAlt + 56.0;
    var subStep: i32 = 0;
    let minAltLimit = g.baseH - SDF_MAX_CAVE_CARVE_M - 24.0;
    let normEps: f32 = 0.35;
    wallGrad = vec3<f32>(0.0);

    var tetOffsets = array<vec3<f32>, 4>(
      vec3<f32>( 1.0, -1.0, -1.0),
      vec3<f32>(-1.0, -1.0,  1.0),
      vec3<f32>(-1.0,  1.0, -1.0),
      vec3<f32>( 1.0,  1.0,  1.0)
    );

    // Non-constant uniform-derived bound prevents DXC/FXC from statically unrolling 62 SDF copies
    let maxProbeIt = select(62, 64, bake.probeParams.w > 1e9);
    for (var iter: i32 = 0; iter < maxProbeIt; iter = iter + 1) {
      var evalAlt = curAlt;
      var evalBaseH = g.baseH;
      var evalLp = horizOffset + bake.anchorDir.xyz * (curAlt - curDrop);
      var tetK = vec3<f32>(0.0);

      if (phase == 3u && subStep >= 1) {
        tetK = tetOffsets[clamp(subStep - 1, 0, 3)];
        let dE = tetK.x * normEps;
        let dUp = tetK.y * normEps;
        let dN = -tetK.z * normEps;
        evalAlt = curAlt + dUp;
        evalBaseH = g.baseH + g.baseGradEN.x * dE + g.baseGradEN.y * dN;
        evalLp = horizOffset + bake.east.xyz * dE + bake.north.xyz * dN + bake.anchorDir.xyz * (evalAlt - curDrop);
      }

      // Single `evalTerrainSdf3D` call site in `cs_probe_sdf` (prevents 9x FXC/DXC AST bloat).
      let s = evalTerrainSdf3D(evalLp, evalAlt, evalBaseH, g.baseSlope, g.elev, g.tempK, g.moist, volW, settlementClear, ctx);

      if (phase == 0u) {
        if (s.dist > 0.05 || subStep >= 5) {
          phase = 1u;
          subStep = 0;
        } else {
          curAlt = curAlt + max(0.8, -s.dist * 1.25 + 0.5);
          subStep = subStep + 1;
        }
      } else if (phase == 1u) {
        var doneFloor = false;
        if (s.dist <= 0.015) {
          floorAlt = curAlt - s.dist;
          doneFloor = true;
        } else {
          curAlt = curAlt - max(0.08, s.dist * 0.85);
          subStep = subStep + 1;
          if (curAlt < minAltLimit || subStep >= 28) {
            floorAlt = g.baseH;
            doneFloor = true;
          }
        }
        if (doneFloor) {
          if (!isCenter) {
            break;
          }
          eyeAlt = select(floorAlt + max(bake.probeParams.y, 1.5), bake.probeCamMeta.w, feetInit);
          if (volW > 0.01) {
            phase = 2u;
            curAlt = max(floorAlt + 0.6, eyeAlt + 0.15);
            maxCeilAlt = curAlt + 56.0;
            subStep = 0;
          } else {
            phase = 3u;
            curAlt = eyeAlt;
            subStep = 0;
          }
        }
      } else if (phase == 2u) {
        if (s.dist <= 0.04) {
          ceilingAlt = curAlt;
          phase = 3u;
          curAlt = eyeAlt;
          subStep = 0;
        } else {
          curAlt = curAlt + max(0.15, s.dist * 0.85);
          subStep = subStep + 1;
          if (curAlt >= maxCeilAlt || subStep >= 18) {
            phase = 3u;
            curAlt = eyeAlt;
            subStep = 0;
          }
        }
      } else {
        if (subStep == 0) {
          camDist = s.dist;
          camCaveMask = s.caveMask;
          subStep = 1;
        } else {
          wallGrad = wallGrad + tetK * s.dist;
          subStep = subStep + 1;
          if (subStep > 4) {
            break;
          }
        }
      }
    }
  }

  let flatIdx = lid.y * 5u + lid.x;
  sdfProbeOut[flatIdx] = floorAlt;

  // Center thread populates [25..35]: center floor, ceiling, camera SDF distance, caveMask, wallNormal & pushOut
  if (isCenter) {
    let gLen = length(wallGrad);
    let wallN = select(vec3<f32>(0.0, 1.0, 0.0), wallGrad / gLen, gLen > 1e-5);
    let pushOutM = max(0.0, 0.75 - camDist);

    sdfProbeOut[25u] = floorAlt;
    sdfProbeOut[26u] = ceilingAlt;
    sdfProbeOut[27u] = camDist;
    sdfProbeOut[28u] = camCaveMask;
    sdfProbeOut[29u] = wallN.x;
    sdfProbeOut[30u] = wallN.y;
    sdfProbeOut[31u] = wallN.z;
    sdfProbeOut[32u] = pushOutM;
    sdfProbeOut[33u] = 0.0;
    sdfProbeOut[34u] = 0.0;
    sdfProbeOut[35u] = 0.0;
  }
}
