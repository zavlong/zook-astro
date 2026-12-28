// Zook Astro — GPU-Driven Fullscreen 3D SDF Terrain Raymarcher (WGSL)
//
// Concatenated after `samplePlanet.wgsl`, `planetCellNoise.wgsl`,
// `terrainGroundMaterials.wgsl`, `terrainCityField.wgsl`,
// `terrainSdfField.wgsl`, and `terrainCloudField.wgsl`.
//
// Floating-origin right-handed local frame: +X = east, +Y = up (anchorDir), -Z = north.
// Writes exact Reverse-Z `@builtin(frag_depth)` (`depth32float`, clear 0.0, greater-equal)
// so instanced props, cities, water, domes, and volumetric clouds intersect seamlessly.
// Storage buffer count: 5 (`<= 8` WebGPU limit).

struct TerrainUniforms {
  // 0..63
  viewProj: mat4x4<f32>,
  // 64..127 (exact 64-byte PlanetParams)
  planet: PlanetParams,
  // 128..143 (.xyz = up/anchorDir, .w = planetRadiusM)
  anchorDir: vec4<f32>,
  // 144..159 (.xyz = east, .w = localRefAltM)
  east: vec4<f32>,
  // 160..175 (.xyz = north, .w = lodDistanceScale)
  north: vec4<f32>,
  // 176..191 (camHeightM, atmoOpacity, pressureBar, timeSec)
  cameraMeta: vec4<f32>,
  // 192..207 (.xyz = local sunDir, .w = freezingK)
  sunDir: vec4<f32>,
  // 208..223 (hasBiosphere, hasLiquid, isMolten, isNoSurface)
  flags: vec4<f32>,
  // 224..239
  oceanDeep: vec4<f32>,
  // 240..255
  oceanShallow: vec4<f32>,
  // 256..271
  landLow: vec4<f32>,
  // 272..287
  landHigh: vec4<f32>,
  // 288..303
  flora: vec4<f32>,
  // 304..319
  ice: vec4<f32>,
  // 320..335
  atmo: vec4<f32>,
  // 336..351
  starColor: vec4<f32>,
  // 352..367
  skyHorizon: vec4<f32>,
  // 368..383 (fogMaxDistM, displayLayer, nearM, cloudCoverage)
  extra: vec4<f32>,
  // 384..399 (.xyz = anchorCell, .w = graphicsFlags)
  anchorCell: vec4<i32>,
  // 400..415 (.xyz = anchorFrac, .w = propDensity)
  anchorFrac: vec4<f32>,
  // 416..431 (.xyz = tileRelCam, .w = ruralSigned)
  tileRelCam: vec4<f32>,
  // 432..447 (.x = intensity, .y = colonyType, .z = pressurizedMode, .w = cityCount)
  colonyMeta: vec4<f32>,
  // 448..463 (.rgb = city accent, .w = floatingMode)
  colonyColor: vec4<f32>,
  // 464..479 (.x = archStyleId, .y = techLevel, .z = mineDensity, .w = industrialCityBias)
  colonyStyle: vec4<f32>,
  // 480..495 (maxSdfSteps, volumetricCaveDistM, pixelConeAngle, camAltExactM)
  sdfParams: vec4<f32>,
  // 496..511 (.xyz = lookDirLocal, .w = cloudsQualityInt)
  camForwardMeta: vec4<f32>,
};

struct SdfRayUniforms {
  // 0..63
  invViewProj: mat4x4<f32>,
  // 64..79 (renderW, renderH, invRenderW, invRenderH)
  screenMeta: vec4<f32>,
  // 80..95 (globalMinAltM, globalMaxAltM, maxTraceDistM, resolutionScale)
  shellBounds: vec4<f32>,
};

struct SdfAccelRingMeta {
  // (.x = snapEastM, .y = snapNorthM, .z = cellSizeM, .w = halfSpanM)
  originCell: vec4<f32>,
  // (.x = dirtyFlag, .y = ringIndex, .z = 0, .w = 0)
  flags: vec4<u32>,
};

@group(0) @binding(0) var<uniform> u: TerrainUniforms;
@group(0) @binding(1) var<uniform> rayU: SdfRayUniforms;
@group(0) @binding(2) var<storage, read> sdfRingMeta: array<SdfAccelRingMeta>;
@group(0) @binding(3) var<storage, read> sdfAccelBounds: array<vec4<f32>>;
@group(0) @binding(4) var<storage, read> sdfAccelClimate: array<vec4<f32>>;
@group(0) @binding(5) var<storage, read> sdfAccelLandform: array<vec4<f32>>;
@group(0) @binding(6) var<storage, read> settlement: SettlementBuffer;

const SDF_RING_COUNT_U: u32 = 11u;
const SDF_STRIDE_U: u32 = 65u;
const SDF_VERTS_PER_RING_U: u32 = 4225u;

struct SdfVSOut {
  @builtin(position) pos: vec4<f32>,
  @location(0) ndc: vec2<f32>,
};

struct SdfMainFSOut {
  @location(0) color: vec4<f32>,
  @builtin(frag_depth) depth: f32,
};

struct SdfOffscreenFSOut {
  @location(0) color: vec4<f32>,
  @location(1) depthOut: f32,
};

@vertex
fn vs_sdf(@builtin(vertex_index) vid: u32) -> SdfVSOut {
  var p = array<vec2<f32>, 3>(
    vec2<f32>(-1.0, -1.0),
    vec2<f32>( 3.0, -1.0),
    vec2<f32>(-1.0,  3.0)
  );
  var out: SdfVSOut;
  out.pos = vec4<f32>(p[vid], 0.0, 1.0);
  out.ndc = p[vid];
  return out;
}

fn buildRenderSdfCtx() -> SdfPlanetCtx {
  return SdfPlanetCtx(
    u.planet,
    u.anchorDir.xyz,
    max(u.anchorDir.w, 1000.0),
    u.east.xyz,
    u.north.xyz,
    u.anchorCell.xyz,
    u.anchorFrac.xyz,
    u.sunDir.w,
    u.flags.y,
    u.flags.w,
    max(0.0, u.cameraMeta.z),
    u.flags.z,
    u.colonyMeta.x,
    min(u32(max(0.0, u.colonyMeta.w) + 0.5), MAX_COLONY_CITIES),
    u.colonyColor.w
  );
}

struct AccelBoundsQuery {
  minAltM: f32,
  maxAltM: f32,
  baseH: f32,
  baseSlope: f32,
  cellSize: f32,
  ringIdx: u32,
  blendNext: f32,
};

fn sampleRingBoundsRaw(ringIdx: u32, dx: f32, dn: f32) -> vec4<f32> {
  let rm = sdfRingMeta[ringIdx];
  let cellSize = max(rm.originCell.z, 1.0);
  let fx = clamp((dx - rm.originCell.x) / cellSize + 32.0, 0.0, 63.999);
  let fz = clamp((dn - rm.originCell.y) / cellSize + 32.0, 0.0, 63.999);
  let ix = u32(floor(fx));
  let iz = u32(floor(fz));
  let tx = fx - f32(ix);
  let tz = fz - f32(iz);

  let ringBase = ringIdx * SDF_VERTS_PER_RING_U;
  let i00 = ringBase + iz * SDF_STRIDE_U + ix;
  let i10 = i00 + 1u;
  let i01 = i00 + SDF_STRIDE_U;
  let i11 = i01 + 1u;

  let b00 = sdfAccelBounds[i00];
  let b10 = sdfAccelBounds[i10];
  let b01 = sdfAccelBounds[i01];
  let b11 = sdfAccelBounds[i11];

  let minA = min(min(b00.x, b10.x), min(b01.x, b11.x));
  let maxA = max(max(b00.y, b10.y), max(b01.y, b11.y));
  let baseH = mix(mix(b00.z, b10.z, tx), mix(b01.z, b11.z, tx), tz);
  let baseS = mix(mix(b00.w, b10.w, tx), mix(b01.w, b11.w, tx), tz);
  return vec4<f32>(minA, maxA, baseH, baseS);
}

fn selectAccelRing(dx: f32, dn: f32) -> vec2<f32> {
  // O(1) hint from Ring 0 center, verified against actual snapped halfSpans
  let r0 = sdfRingMeta[0];
  let dist0 = max(abs(dx - r0.originCell.x), abs(dn - r0.originCell.y));
  var L: u32 = u32(clamp(floor(log2(max(dist0 / 120.0, 1.0))), 0.0, 10.0));
  for (var k: u32 = 0u; k < 4u; k = k + 1u) {
    let rm = sdfRingMeta[L];
    let uNorm = max(abs(dx - rm.originCell.x), abs(dn - rm.originCell.y)) / max(rm.originCell.w, 1.0);
    if (uNorm <= 0.995 || L == 10u) {
      return vec2<f32>(f32(L), uNorm);
    }
    L = L + 1u;
  }
  let rmLast = sdfRingMeta[10];
  let uLast = max(abs(dx - rmLast.originCell.x), abs(dn - rmLast.originCell.y)) / max(rmLast.originCell.w, 1.0);
  return vec2<f32>(10.0, uLast);
}

fn queryAccelBounds(dx: f32, dn: f32) -> AccelBoundsQuery {
  let sel = selectAccelRing(dx, dn);
  let L = u32(sel.x + 0.5);
  let uNorm = sel.y;
  let bCur = sampleRingBoundsRaw(L, dx, dn);
  let cellSize = sdfRingMeta[L].originCell.z;

  if (L < 10u && uNorm > 0.82) {
    let tBlend = smoothstep(0.82, 0.985, uNorm);
    let bNext = sampleRingBoundsRaw(L + 1u, dx, dn);
    return AccelBoundsQuery(
      min(bCur.x, bNext.x),
      max(bCur.y, bNext.y),
      mix(bCur.z, bNext.z, tBlend),
      mix(bCur.w, bNext.w, tBlend),
      mix(cellSize, sdfRingMeta[L + 1u].originCell.z, tBlend),
      L,
      tBlend
    );
  }
  return AccelBoundsQuery(bCur.x, bCur.y, bCur.z, bCur.w, cellSize, L, 0.0);
}

fn sampleRingClimateRaw(ringIdx: u32, dx: f32, dn: f32) -> vec4<f32> {
  let rm = sdfRingMeta[ringIdx];
  let cellSize = max(rm.originCell.z, 1.0);
  let fx = clamp((dx - rm.originCell.x) / cellSize + 32.0, 0.0, 63.999);
  let fz = clamp((dn - rm.originCell.y) / cellSize + 32.0, 0.0, 63.999);
  let ix = u32(floor(fx));
  let iz = u32(floor(fz));
  let tx = fx - f32(ix);
  let tz = fz - f32(iz);

  let ringBase = ringIdx * SDF_VERTS_PER_RING_U;
  let i00 = ringBase + iz * SDF_STRIDE_U + ix;
  let i10 = i00 + 1u;
  let i01 = i00 + SDF_STRIDE_U;
  let i11 = i01 + 1u;
  return mix(
    mix(sdfAccelClimate[i00], sdfAccelClimate[i10], tx),
    mix(sdfAccelClimate[i01], sdfAccelClimate[i11], tx),
    tz
  );
}

fn sampleRingLandformRaw(ringIdx: u32, dx: f32, dn: f32) -> vec4<f32> {
  let rm = sdfRingMeta[ringIdx];
  let cellSize = max(rm.originCell.z, 1.0);
  let fx = clamp((dx - rm.originCell.x) / cellSize + 32.0, 0.0, 63.999);
  let fz = clamp((dn - rm.originCell.y) / cellSize + 32.0, 0.0, 63.999);
  let ix = u32(floor(fx));
  let iz = u32(floor(fz));
  let tx = fx - f32(ix);
  let tz = fz - f32(iz);

  let ringBase = ringIdx * SDF_VERTS_PER_RING_U;
  let i00 = ringBase + iz * SDF_STRIDE_U + ix;
  let i10 = i00 + 1u;
  let i01 = i00 + SDF_STRIDE_U;
  let i11 = i01 + 1u;
  return mix(
    mix(sdfAccelLandform[i00], sdfAccelLandform[i10], tx),
    mix(sdfAccelLandform[i01], sdfAccelLandform[i11], tx),
    tz
  );
}

// C1-smooth Catmull-Rom interpolation of baseHeightM and its analytical (dh/de, dh/dn) gradient
// evaluated ONCE per hit pixel to eliminate any grid-edge normal creases.
fn catmullWeights(t: f32) -> vec4<f32> {
  let t2 = t * t;
  let t3 = t2 * t;
  return vec4<f32>(
    -0.5 * t3 + t2 - 0.5 * t,
     1.5 * t3 - 2.5 * t2 + 1.0,
    -1.5 * t3 + 2.0 * t2 + 0.5 * t,
     0.5 * t3 - 0.5 * t2
  );
}

fn catmullDerivWeights(t: f32) -> vec4<f32> {
  let t2 = t * t;
  return vec4<f32>(
    -1.5 * t2 + 2.0 * t - 0.5,
     4.5 * t2 - 5.0 * t,
    -4.5 * t2 + 4.0 * t + 0.5,
     1.5 * t2 - 1.0 * t
  );
}

fn sampleRingBaseCatmull(ringIdx: u32, dx: f32, dn: f32) -> vec3<f32> {
  let rm = sdfRingMeta[ringIdx];
  let cellSize = max(rm.originCell.z, 1.0);
  let fx = clamp((dx - rm.originCell.x) / cellSize + 32.0, 0.0, 63.999);
  let fz = clamp((dn - rm.originCell.y) / cellSize + 32.0, 0.0, 63.999);
  let ix = i32(floor(fx));
  let iz = i32(floor(fz));
  let tx = fx - f32(ix);
  let tz = fz - f32(iz);

  let wx = catmullWeights(tx);
  let wz = catmullWeights(tz);
  let dwx = catmullDerivWeights(tx);
  let dwz = catmullDerivWeights(tz);

  let ringBase = ringIdx * SDF_VERTS_PER_RING_U;
  var hVal: f32 = 0.0;
  var dhdx: f32 = 0.0;
  var dhdz: f32 = 0.0;

  for (var rz: i32 = 0; rz < 4; rz = rz + 1) {
    let gz = u32(clamp(iz + rz - 1, 0, 64));
    let rowBase = ringBase + gz * SDF_STRIDE_U;
    let x0 = u32(clamp(ix - 1, 0, 64));
    let x1 = u32(clamp(ix + 0, 0, 64));
    let x2 = u32(clamp(ix + 1, 0, 64));
    let x3 = u32(clamp(ix + 2, 0, 64));
    let hRow = vec4<f32>(
      sdfAccelBounds[rowBase + x0].z,
      sdfAccelBounds[rowBase + x1].z,
      sdfAccelBounds[rowBase + x2].z,
      sdfAccelBounds[rowBase + x3].z
    );
    let rH = dot(wx, hRow);
    let rDx = dot(dwx, hRow);
    let wZ = wz[rz];
    let dwZ = dwz[rz];
    hVal = hVal + wZ * rH;
    dhdx = dhdx + wZ * rDx;
    dhdz = dhdz + dwZ * rH;
  }

  return vec3<f32>(hVal, dhdx / cellSize, dhdz / cellSize);
}

fn evalFloatingCloudDeckLift(dir3D: vec3<f32>, baseH: f32, cityCount: u32) -> f32 {
  if (u.flags.w < 0.5 || u.colonyColor.w < 1.5 || cityCount == 0u || u.colonyMeta.x <= 0.01) {
    return baseH;
  }
  var cDen: f32 = 0.0;
  for (var ci: u32 = 0u; ci < cityCount; ci = ci + 1u) {
    let csmp = evalCityPoint(dir3D, settlement.cities[ci], ci, u.planet.planetSeed);
    cDen = max(cDen, max(csmp.y, csmp.z));
  }
  if (cDen > 0.14) {
    return mix(baseH, 240.0, smoothstep(0.14, 0.24, cDen));
  }
  return baseH;
}

fn sampleRingBaseHeightBilinear(ringIdx: u32, dx: f32, dn: f32) -> f32 {
  let rm = sdfRingMeta[ringIdx];
  let cellSize = max(rm.originCell.z, 1.0);
  let fx = clamp((dx - rm.originCell.x) / cellSize + 32.0, 0.0, 63.999);
  let fz = clamp((dn - rm.originCell.y) / cellSize + 32.0, 0.0, 63.999);
  let ix = u32(floor(fx));
  let iz = u32(floor(fz));
  let tx = fx - f32(ix);
  let tz = fz - f32(iz);

  let ringBase = ringIdx * SDF_VERTS_PER_RING_U;
  let i00 = ringBase + iz * SDF_STRIDE_U + ix;
  let i10 = i00 + 1u;
  let i01 = i00 + SDF_STRIDE_U;
  let i11 = i01 + 1u;

  return mix(
    mix(sdfAccelBounds[i00].z, sdfAccelBounds[i10].z, tx),
    mix(sdfAccelBounds[i01].z, sdfAccelBounds[i11].z, tx),
    tz
  );
}

struct PolyVSOut {
  @builtin(position) pos: vec4<f32>,
  @location(0) relPos: vec3<f32>,
  @location(1) anchorPos: vec3<f32>,
};

@vertex
fn vs_poly_terrain(@builtin(vertex_index) vid: u32, @builtin(instance_index) ringIdx: u32) -> PolyVSOut {
  let quadIdx = vid / 6u;
  let cIdx = vid - quadIdx * 6u;
  let qx = quadIdx & 63u;
  let qz = quadIdx >> 6u;

  let rm = sdfRingMeta[ringIdx];
  let cellSize = max(rm.originCell.z, 1.0);

  // Skip the 32x32 interior covered by ring `ringIdx - 1` (exact integer alignment).
  if (ringIdx > 0u) {
    let rmInner = sdfRingMeta[ringIdx - 1u];
    let shiftE = i32(round((rmInner.originCell.x - rm.originCell.x) / cellSize));
    let shiftN = i32(round((rmInner.originCell.y - rm.originCell.y) / cellSize));
    let hMinX = u32(clamp(16 + shiftE, 0, 32));
    let hMinZ = u32(clamp(16 + shiftN, 0, 32));
    if (qx >= hMinX && qx < hMinX + 32u && qz >= hMinZ && qz < hMinZ + 32u) {
      return PolyVSOut(vec4<f32>(0.0, 0.0, 2.0, 1.0), vec3<f32>(0.0), vec3<f32>(0.0));
    }
  }

  var off = vec2<u32>(0u, 0u);
  if (cIdx == 1u || cIdx == 2u || cIdx == 4u) { off.x = 1u; }
  if (cIdx == 2u || cIdx == 4u || cIdx == 5u) { off.y = 1u; }

  let gx = qx + off.x;
  let gz = qz + off.y;
  let dx = (f32(gx) - 32.0) * cellSize + rm.originCell.x;
  let dn = (f32(gz) - 32.0) * cellSize + rm.originCell.y;

  var hM = sdfAccelBounds[ringIdx * SDF_VERTS_PER_RING_U + gz * SDF_STRIDE_U + gx].z;
  if (ringIdx < 10u) {
    let edgeDist = max(abs(f32(gx) - 32.0), abs(f32(gz) - 32.0));
    if (edgeDist > 26.0) {
      let tMorph = smoothstep(26.0, 32.0, edgeDist);
      hM = mix(hM, sampleRingBaseHeightBilinear(ringIdx + 1u, dx, dn), tMorph);
    }
  }

  let R = max(u.anchorDir.w, 1000.0);
  let invR = 1.0 / R;
  let rHorizSq = dx * dx + dn * dn;
  let uSph = rHorizSq * (invR * invR);
  let sqrtOnePlusU = sqrt(1.0 + uSph);
  let invLen = 1.0 / sqrtOnePlusU;
  let dirE = (dx * invR) * invLen;
  let dirN = (dn * invR) * invLen;
  let dir3D = u.anchorDir.xyz * invLen + u.east.xyz * dirE + u.north.xyz * dirN;
  let cityCount = min(u32(max(0.0, u.colonyMeta.w) + 0.5), MAX_COLONY_CITIES);
  hM = evalFloatingCloudDeckLift(dir3D, hM, cityCount);
  let rSurf = R + hM;
  let dy = hM * invLen - (rHorizSq * invR) / (sqrtOnePlusU * (1.0 + sqrtOnePlusU));
  let pAnchor = vec3<f32>(dirE * rSurf, dy, -dirN * rSurf);
  let relPos = pAnchor + u.tileRelCam.xyz;
  return PolyVSOut(u.viewProj * vec4<f32>(relPos, 1.0), relPos, pAnchor);
}

struct SdfTraceResult {
  hit: bool,
  color: vec3<f32>,
  depth: f32,
};

fn safeNormalize(v: vec3<f32>, fallback: vec3<f32>) -> vec3<f32> {
  let lenSq = dot(v, v);
  if (lenSq > 1e-10) {
    return v * inverseSqrt(lenSq);
  }
  return fallback;
}

fn traceLocalSdfCliff(ndc: vec2<f32>) -> SdfTraceResult {
  let volDistM = max(0.0, u.sdfParams.y);
  if (u.flags.w > 0.5 || volDistM <= 1.0) {
    return SdfTraceResult(false, vec3<f32>(0.0), 0.0);
  }

  // Singularity-free Reverse-Z ray unprojection matching terrainSkyDome.wgsl
  let pNear = rayU.invViewProj * vec4<f32>(ndc, 1.0, 1.0);
  let pMid = rayU.invViewProj * vec4<f32>(ndc, 0.5, 1.0);
  let rayDir = safeNormalize((pMid.xyz / pMid.w) - (pNear.xyz / pNear.w), vec3<f32>(0.0, 0.0, -1.0));

  let ctx = buildRenderSdfCtx();
  let R = ctx.R;
  let invR = 1.0 / R;
  let camAnchor = -u.tileRelCam.xyz;
  let camAlt = u.sdfParams.w;
  let nearM = max(u.extra.z, 0.05);

  // O(1) cancellation-free Citardauq ray vs global spherical altitude shell rejection
  let hMax = rayU.shellBounds.y;
  let hMin = rayU.shellBounds.x;
  let bSphere = dot(camAnchor, rayDir) + R * rayDir.y;
  let cOuter = (camAlt - hMax) * (2.0 * R + camAlt + hMax);
  let discOuter = bSphere * bSphere - cOuter;

  var tEnter = max(0.05, nearM * 0.5);
  var tExit = min(max(rayU.shellBounds.z, 132000.0), volDistM);
  if (camAlt > hMax) {
    if (bSphere >= 0.0 || discOuter < 0.0) {
      return SdfTraceResult(false, vec3<f32>(0.0), 0.0);
    }
    let sqrtOut = sqrt(discOuter);
    let denomOut = max(-bSphere + sqrtOut, 1e-4);
    tEnter = max(tEnter, cOuter / denomOut);
    tExit = min(tExit, denomOut);
  } else if (discOuter >= 0.0) {
    let sqrtOut = sqrt(discOuter);
    let tLeaveOuter = select(-bSphere + sqrtOut, (-cOuter) / max(bSphere + sqrtOut, 1e-4), bSphere >= 0.0);
    tExit = min(tExit, tLeaveOuter);
  }
  if (camAlt > hMin) {
    let cInner = (camAlt - hMin) * (2.0 * R + camAlt + hMin);
    let discInner = bSphere * bSphere - cInner;
    if (discInner > 0.0 && bSphere < 0.0) {
      let tHitMin = cInner / max(-bSphere + sqrt(discInner), 1e-4);
      if (tHitMin > tEnter) {
        tExit = min(tExit, tHitMin + 128.0);
      }
    }
  }
  if (tEnter >= tExit) {
    return SdfTraceResult(false, vec3<f32>(0.0), 0.0);
  }

  // Non-constant uniform-derived bound prevents DXC/FXC static unrolling.
  let maxLocalSteps = i32(clamp(u.sdfParams.x, 32.0, 72.0));
  let pixelCone = max(u.sdfParams.z, 0.00035);
  let rayHoriz = length(vec2<f32>(rayDir.x, rayDir.z));

  var t = tEnter;
  var prevT = t;
  var prevD: f32 = 1e6;
  var prevWasSdf = false;
  var pullbacks: i32 = 0;
  var bracketHiT: f32 = 1e9;
  var hit = false;
  var hitT = t;

  for (var stepIdx: i32 = 0; stepIdx < maxLocalSteps; stepIdx = stepIdx + 1) {
    if (t > tExit) {
      break;
    }
    let pAnchor = camAnchor + rayDir * t;
    let dx = pAnchor.x;
    let dy = pAnchor.y;
    let dn = -pAnchor.z;

    let altDir = computeExactSphereAltAndDir(dx, dy, dn, ctx.anchorDir, ctx.east, ctx.north, R);
    let altM = altDir.w;
    let aq = queryAccelBounds(dx, dn);
    let localRayY = rayDir.y + (dx * rayDir.x - dn * rayDir.z) * invR;
    let cellStep = aq.cellSize * 0.95 / max(rayHoriz, 0.05);

    // Cell-crossing empty-air skip above local 3x3 conservative cell ceiling.
    if (altM > aq.maxAltM + 2.0) {
      let dAir = altM - aq.maxAltM;
      let descendStep = select(cellStep, dAir / max(-localRayY, 0.01), localRayY < -0.01);
      let airStep = clamp(max(dAir * 0.75, min(descendStep, cellStep)), 0.25, max(aq.cellSize * 2.0, t * 0.16));
      prevT = t;
      prevD = dAir;
      prevWasSdf = false;
      var nextT = t + max(airStep, max(0.05, t * pixelCone));
      if (bracketHiT < 1e8 && nextT >= bracketHiT) {
        nextT = t + (bracketHiT - t) * 0.5;
      }
      t = nextT;
      continue;
    }

    let baseH = aq.baseH;
    // Poly mesh already covers altM < baseH; bail immediately to avoid redundant work.
    if (altM < baseH - 0.35) {
      break;
    }

    let altAboveBase = altM - baseH;
    let hitEps = max(0.02, t * pixelCone * 1.35);

    // Fast skip across flat ground or air well above the 8 m exterior buttress envelope.
    if (aq.baseSlope < 0.20 || altAboveBase > SDF_MAX_OVERHANG_LIFT_M + 2.5) {
      let closeRate = max(-localRayY + 0.22 * rayHoriz, 0.16);
      let skipStep = min(cellStep, max(hitEps, (max(altAboveBase, 0.0) / closeRate) * 0.85));
      prevT = t;
      prevD = altAboveBase;
      prevWasSdf = false;
      var nextT = t + max(skipStep, 0.05);
      if (bracketHiT < 1e8 && nextT >= bracketHiT) {
        nextT = t + (bracketHiT - t) * 0.5;
      }
      t = nextT;
      continue;
    }

    let volW = 1.0 - smoothstep(volDistM * 0.65, volDistM, t);
    if (volW <= 0.005) {
      break;
    }

    var clim = sampleRingClimateRaw(aq.ringIdx, dx, dn);
    if (aq.blendNext > 0.001 && aq.ringIdx < 10u) {
      clim = mix(clim, sampleRingClimateRaw(aq.ringIdx + 1u, dx, dn), aq.blendNext);
    }
    let lp = ctx.east * dx + ctx.north * dn + ctx.anchorDir * dy;
    let d = evalTerrainSdfDistOnly(lp, altM, baseH, aq.baseSlope, clim.x, clim.y, clim.z, volW, clamp(clim.w, 0.0, 1.0), ctx);

    if (d <= hitEps) {
      if (d < 0.0 && stepIdx > 0) {
        let needBisect =
          !prevWasSdf ||
          d < -hitEps * 2.5 ||
          (t - prevT) > hitEps * 4.0;
        if (needBisect && pullbacks < 8) {
          bracketHiT = min(bracketHiT, t);
          t = max(tEnter, prevT + (t - prevT) * 0.5);
          pullbacks = pullbacks + 1;
          continue;
        }
        if (prevWasSdf && prevD > 0.0) {
          let frac = clamp(prevD / max(prevD - d, 1e-4), 0.0, 1.0);
          hitT = max(tEnter, mix(min(prevT, t), max(prevT, t), frac));
          hit = true;
          break;
        }
      }
      hitT = max(tEnter, t);
      hit = true;
      break;
    }

    prevT = t;
    prevD = d;
    prevWasSdf = true;
    let cosSlope = clamp(1.0 - aq.baseSlope, 0.12, 1.0);
    let steepScale = min(0.78, (cosSlope / max(0.38, cosSlope)) * 0.80);
    var stepM = max(hitEps * 0.75, d * steepScale);
    stepM = min(stepM, max(aq.cellSize * 0.45, t * 0.03));
    var nextT = t + stepM;
    if (bracketHiT < 1e8 && nextT >= bracketHiT) {
      nextT = t + (bracketHiT - t) * 0.5;
    }
    t = nextT;
  }

  if (!hit) {
    return SdfTraceResult(false, vec3<f32>(0.0), 0.0);
  }

  // Exact Reverse-Z frag_depth in WebGPU [1..0] NDC depth
  let relPos = rayDir * hitT;
  let clipPos = u.viewProj * vec4<f32>(relPos, 1.0);
  let fragDepth = clamp(clipPos.z / max(clipPos.w, 1e-6), 0.0, 1.0);

  let pAnchorHit = camAnchor + relPos;
  let dx = pAnchorHit.x;
  let dy = pAnchorHit.y;
  let dn = -pAnchorHit.z;
  let altDir = computeExactSphereAltAndDir(dx, dy, dn, ctx.anchorDir, ctx.east, ctx.north, R);
  let hitAltM = altDir.w;
  let dir3D = altDir.xyz;
  let lp = ctx.east * dx + ctx.north * dn + ctx.anchorDir * dy;

  let aq = queryAccelBounds(dx, dn);
  var cat = sampleRingBaseCatmull(aq.ringIdx, dx, dn);
  var clim = sampleRingClimateRaw(aq.ringIdx, dx, dn);
  var lf = sampleRingLandformRaw(aq.ringIdx, dx, dn);
  if (aq.blendNext > 0.001 && aq.ringIdx < 10u) {
    cat = mix(cat, sampleRingBaseCatmull(aq.ringIdx + 1u, dx, dn), aq.blendNext);
    clim = mix(clim, sampleRingClimateRaw(aq.ringIdx + 1u, dx, dn), aq.blendNext);
    lf = mix(lf, sampleRingLandformRaw(aq.ringIdx + 1u, dx, dn), aq.blendNext);
  }

  let elev = clamp(clim.x, 0.0, 1.0);
  let tempK = clim.y;
  let moist = clamp(clim.z, 0.0, 1.0);
  let baseH = cat.x;
  let baseGradEN = cat.yz;
  let volW = 1.0 - smoothstep(volDistM * 0.65, volDistM, hitT);
  let settlementClear = clamp(clim.w, 0.0, 1.0);

  let L = safeNormalize(u.sunDir.xyz, vec3<f32>(0.0, 1.0, 0.0));
  let sdfShadowsOn = ((u.anchorCell.w >> 11) & 1) != 0;
  let sdfAoOn = ((u.anchorCell.w >> 12) & 1) != 0;
  let normalEps = clamp(hitT * pixelCone * 1.4, 0.06, 6.0);

  // Unified post-hit SDF loop: Hit 3D sample + 4-tap tetrahedron normal + gated 3-tap AO + 5-step soft shadow
  // Single `evalTerrainSdf3D` call site (eliminates AST duplication in Windows DXC/FXC).
  var sdfHit = SdfSampleOut(0.0, 0.0, 0.0, 0.0);
  var nGrad = vec3<f32>(0.0);
  var N = safeNormalize(vec3<f32>(-baseGradEN.x + dx * invR, 1.0, baseGradEN.y - dn * invR), vec3<f32>(0.0, 1.0, 0.0));
  var nWorld = u.east.xyz * N.x + u.anchorDir.xyz * N.y - u.north.xyz * N.z;
  var sdfAo: f32 = 1.0;
  var aoOcc: f32 = 0.0;
  var sdfShadow: f32 = 1.0;
  var resS: f32 = 1.0;
  var tS: f32 = 0.6;
  var shadOrigin = pAnchorHit;
  var needAo = false;
  var needShad = false;

  var tetKArr = array<vec3<f32>, 4>(
    vec3<f32>( 1.0, -1.0, -1.0),
    vec3<f32>(-1.0, -1.0,  1.0),
    vec3<f32>(-1.0,  1.0, -1.0),
    vec3<f32>( 1.0,  1.0,  1.0)
  );
  var aoHArr = array<f32, 3>(0.8, 2.4, 6.0);
  var aoWArr = array<f32, 3>(0.45, 0.22, 0.08);

  let maxPostIt = min(13, maxLocalSteps);
  var postStage: u32 = 0u;
  var subIdx: i32 = 0;
  for (var pIt: i32 = 0; pIt < maxPostIt; pIt = pIt + 1) {
    var qLp = lp;
    var qAlt = hitAltM;
    var qBaseH = baseH;
    var qSlope = aq.baseSlope;
    var qElev = elev;
    var qTemp = tempK;
    var qMoist = moist;
    var qVolW = volW;
    var qClr = settlementClear;
    var tetK = vec3<f32>(0.0);
    var aoH: f32 = 0.0;
    var aoW: f32 = 0.0;

    if (postStage == 1u) {
      tetK = tetKArr[clamp(subIdx, 0, 3)];
      let dE = tetK.x * normalEps;
      let dUp = tetK.y * normalEps;
      let dN = -tetK.z * normalEps;
      qLp = lp + u.east.xyz * dE + u.anchorDir.xyz * dUp + u.north.xyz * dN;
      qAlt = hitAltM + dUp;
      qBaseH = baseH + baseGradEN.x * dE + baseGradEN.y * dN;
    } else if (postStage == 2u) {
      let ai = clamp(subIdx, 0, 2);
      aoH = aoHArr[ai];
      aoW = aoWArr[ai];
      qLp = lp + nWorld * aoH;
      qAlt = hitAltM + N.y * aoH;
      qBaseH = baseH + dot(baseGradEN, vec2<f32>(N.x, -N.z)) * aoH;
    } else if (postStage == 3u) {
      let pS = shadOrigin + L * tS;
      let sdx = pS.x;
      let sdy = pS.y;
      let sdn = -pS.z;
      let sAltDir = computeExactSphereAltAndDir(sdx, sdy, sdn, ctx.anchorDir, ctx.east, ctx.north, R);
      let sAq = queryAccelBounds(sdx, sdn);
      qAlt = sAltDir.w;
      qBaseH = sAq.baseH;
      qSlope = sAq.baseSlope;
    }

    var sOut = SdfSampleOut(0.0, 0.0, 0.0, 0.0);
    if (postStage == 3u || (postStage == 0u && (qVolW <= 0.005 || qSlope < 0.20))) {
      sOut.dist = (qAlt - qBaseH) * clamp(1.0 - qSlope, 0.12, 1.0);
    } else {
      sOut = evalTerrainSdf3D(qLp, qAlt, qBaseH, qSlope, qElev, qTemp, qMoist, qVolW, qClr, ctx);
    }

    if (postStage == 0u) {
      sdfHit = sOut;
      // Discard non-protruding hits so the polygonal base mesh renders cleanly underneath.
      if (sdfHit.overhangMask <= 0.015 && hitAltM <= baseH + 0.04) {
        return SdfTraceResult(false, vec3<f32>(0.0), 0.0);
      }
      postStage = 1u;
      subIdx = 0;
    } else if (postStage == 1u) {
      nGrad = nGrad + tetK * sOut.dist;
      subIdx = subIdx + 1;
      if (subIdx >= 4) {
        let gLen = length(nGrad);
        if (gLen > 1e-5) {
          let nPure = nGrad / gLen;
          if (dot(nPure, -rayDir) > -0.15 && nPure.y > -0.15) {
            N = safeNormalize(nPure + vec3<f32>(dx * invR, 0.0, -dn * invR) * max(0.0, nPure.y), N);
          }
        }
        nWorld = u.east.xyz * N.x + u.anchorDir.xyz * N.y - u.north.xyz * N.z;
        let ndlInit = max(0.0, dot(N, L));
        needAo = sdfAoOn && volW > 0.01 && hitT < 450.0;
        needShad = sdfShadowsOn && ndlInit > 0.01 && L.y > 0.02 && hitT < 900.0;
        shadOrigin = pAnchorHit + N * max(0.25, hitT * pixelCone * 3.0);
        if (needAo) {
          postStage = 2u;
          subIdx = 0;
        } else if (needShad) {
          postStage = 3u;
          subIdx = 0;
        } else {
          break;
        }
      }
    } else if (postStage == 2u) {
      aoOcc = aoOcc + (aoH - sOut.dist) * aoW;
      subIdx = subIdx + 1;
      if (subIdx >= 3) {
        let aoFade = 1.0 - smoothstep(300.0, 450.0, hitT);
        sdfAo = mix(1.0, clamp(1.0 - clamp(aoOcc, 0.0, 0.85) * 0.88, 0.20, 1.0), aoFade);
        if (needShad) {
          postStage = 3u;
          subIdx = 0;
        } else {
          break;
        }
      }
    } else {
      if (sOut.dist < 0.02) {
        resS = 0.14;
        break;
      }
      resS = min(resS, 6.0 * sOut.dist / max(tS, 0.25));
      tS = tS + clamp(sOut.dist * 0.85, 0.5, 42.0);
      subIdx = subIdx + 1;
      if (tS > 160.0 || subIdx >= 5) {
        break;
      }
    }
  }
  if (needShad) {
    let shadFade = 1.0 - smoothstep(550.0, 900.0, hitT);
    sdfShadow = mix(1.0, clamp(resS, 0.14, 1.0), shadFade);
  }
  sdfAo = sdfAo * mix(1.0, 0.52, clamp(sdfHit.caveMask, 0.0, 1.0));

  let lit = shadeTerrainSurface(
    rayDir,
    hitT,
    hitAltM,
    dir3D,
    lp,
    N,
    aq.baseSlope,
    elev,
    tempK,
    moist,
    lf,
    sdfHit,
    sdfAo,
    sdfShadow,
    ctx,
    L
  );
  return SdfTraceResult(true, lit, fragDepth);
}

fn shadeTerrainSurface(
  rayDir: vec3<f32>,
  hitT: f32,
  hitAltM: f32,
  dir3D: vec3<f32>,
  lp: vec3<f32>,
  nIn: vec3<f32>,
  baseSlope: f32,
  elev: f32,
  tempK: f32,
  moist: f32,
  lf: vec4<f32>,
  sdfHit: SdfSampleOut,
  sdfAo: f32,
  sdfShadow: f32,
  ctx: SdfPlanetCtx,
  L: vec3<f32>
) -> vec3<f32> {
  let R = ctx.R;
  let invR = 1.0 / R;
  var N = nIn;
  let seaLevel = u.planet.seaLevel;
  let freezingK = u.sunDir.w;
  let hasBiosphere = u.flags.x;
  let hasLiquid = u.flags.y;
  let isMolten = u.flags.z;
  let isNoSurface = u.flags.w;

  let dist = hitT;
  let slope = clamp(max(baseSlope, 1.0 - max(0.0, N.y)), 0.0, 1.0);
  let cliffMask = smootherstep(0.14, 0.52, slope);
  let caveMask = clamp(sdfHit.caveMask, 0.0, 1.0);
  let overhangMask = clamp(sdfHit.overhangMask, 0.0, 1.0);
  let lavaGlow = clamp(max(lf.x, sdfHit.lavaTubeGlow), 0.0, 1.0);
  let fissure = clamp(lf.y, 0.0, 1.0);
  let ejecta = lf.z;
  let mtnRidge = clamp(lf.w, 0.0, 1.0);

  let aCell = u.anchorCell.xyz;
  let aFrac = u.anchorFrac.xyz;
  let seed = u.planet.planetSeed;
  let texTier = u32(u.anchorCell.w & 3);
  let terrainTier = u32((u.anchorCell.w >> 4) & 3);

  var texScale: f32 = 1.0;
  if (texTier == 0u) {
    texScale = 0.35;
  } else if (texTier == 1u) {
    texScale = 0.70;
  } else if (texTier == 3u) {
    texScale = 1.55;
  }
  let fade16 = 1.0 - smoothstep(4500.0 * texScale, 18000.0 * texScale, dist);
  let fade4 = 1.0 - smoothstep(320.0 * texScale, 3200.0 * texScale, dist);
  let fade1 = 1.0 - smoothstep(20.0 * texScale, 420.0 * texScale, dist);

  let n16 = noise3DPlanetCell(splitPlanetCell(aCell, aFrac, lp, 4u), seed + 5101u) - 0.5;
  var n4: f32 = 0.0;
  var n1: f32 = 0.0;
  if (fade4 > 0.005) {
    n4 = noise3DPlanetCell(splitPlanetCell(aCell, aFrac, lp, 2u), seed + 6101u) - 0.5;
  }
  if (fade1 > 0.005) {
    n1 = noise3DPlanetCell(splitPlanetCell(aCell, aFrac, lp, 0u), seed + 7103u) - 0.5;
  }

  let hasOceanNow = hasLiquid * step(0.001, seaLevel);
  let hasFreeze = step(1.0, freezingK) * (1.0 - isMolten);
  let seaIceMask = (1.0 - smootherstep(freezingK - 18.0, freezingK + 4.0, tempK)) * hasFreeze;
  let altNorm = clamp((elev - seaLevel) / max(0.01, 1.0 - seaLevel), 0.0, 1.0);
  let depthNorm = clamp((seaLevel - elev) / max(0.01, seaLevel), 0.0, 1.0);
  let microCoastM = n16 * 0.55 * fade16;
  let waterDepth = -(hitAltM + microCoastM);
  let submergedMask = smoothstep(0.0, 2.0, waterDepth) * hasOceanNow;

  // Suppress sky-exposed foliage/snow inside caves & under overhangs
  let exposedSkyW = (1.0 - caveMask * 0.92) * (1.0 - overhangMask * 0.85) * smoothstep(-0.15, 0.35, N.y);

  let snowBase = (1.0 - smootherstep(freezingK - 22.0, freezingK + 6.0, tempK)) * hasFreeze;
  let alpineSnow =
    smootherstep(0.50, 0.90, altNorm) *
    (1.0 - smootherstep(freezingK - 6.0, freezingK + 18.0, tempK)) *
    hasFreeze;
  let landSnowMask = clamp(
    (snowBase * (0.42 + 0.68 * smootherstep(0.08, 0.55, moist)) + alpineSnow * 0.72) * mix(0.25, 1.0, exposedSkyW),
    0.0,
    1.0
  );

  // C2 5-biome vegetated shading (parity with terrainPatch.wgsl)
  let dT = select(tempK - 273.15, tempK - freezingK, hasFreeze > 0.5);
  let heatBioW = 1.0 - smootherstep(52.0, 74.0, dT);
  let scorchedMask = smootherstep(58.0, 88.0, dT) * (1.0 - landSnowMask) * (1.0 - isMolten);
  let aridMask =
    max(
      (1.0 - smootherstep(0.10, 0.28, moist)) * smootherstep(-4.0, 22.0, dT),
      scorchedMask * 0.65
    );
  let shrubMask =
    smootherstep(0.14, 0.24, moist) *
    (1.0 - smootherstep(0.28, 0.38, moist)) *
    (1.0 - smootherstep(0.32, 0.64, altNorm)) *
    hasBiosphere *
    heatBioW *
    exposedSkyW;
  let grassMask =
    smootherstep(0.26, 0.36, moist) *
    (1.0 - smootherstep(0.46, 0.56, moist)) *
    smootherstep(6.0, 14.0, dT) *
    (1.0 - smootherstep(0.32, 0.66, altNorm)) *
    hasBiosphere *
    heatBioW *
    exposedSkyW;
  let forestMask =
    smootherstep(0.40, 0.54, moist) *
    (1.0 - smootherstep(0.36, 0.74, altNorm)) *
    hasBiosphere *
    heatBioW *
    exposedSkyW;

  let borealCol = u.flora.rgb * vec3<f32>(0.62, 0.80, 0.88);
  let tropCol = u.flora.rgb * vec3<f32>(0.76, 1.12, 0.78);
  let forestCol = mix(
    mix(borealCol, u.flora.rgb, smootherstep(10.0, 18.0, dT)),
    tropCol,
    smootherstep(22.0, 30.0, dT)
  );
  let shrubCol = mix(u.landLow.rgb * 1.02, u.flora.rgb * 0.76, 0.34);
  let grassCol = mix(u.landLow.rgb * vec3<f32>(1.06, 1.04, 0.74), u.flora.rgb * vec3<f32>(1.14, 1.08, 0.68), 0.58);
  let scorchedCol = mix(u.landLow.rgb * vec3<f32>(1.18, 0.92, 0.68), u.landHigh.rgb * vec3<f32>(1.08, 0.84, 0.62), 0.35);
  let tundraMask = (1.0 - smootherstep(-8.0, 6.0, dT)) * hasFreeze * exposedSkyW;
  let beachMask =
    (1.0 - smootherstep(0.0, 0.065, altNorm)) *
    hasOceanNow *
    (1.0 - isMolten) *
    (1.0 - landSnowMask * 0.7) *
    exposedSkyW;
  let wetShoreMask =
    smoothstep(-1.4, 0.35, waterDepth) *
    (1.0 - smoothstep(0.35, 2.2, waterDepth)) *
    hasOceanNow *
    (1.0 - isMolten) *
    (1.0 - seaIceMask);

  let desertCol = u.landLow.rgb * vec3<f32>(1.16, 1.06, 0.86);
  let sandTint = mix(u.landLow.rgb * 1.18, vec3<f32>(0.78, 0.73, 0.59), 0.45);
  let midlandCol = mix(u.landLow.rgb, u.landHigh.rgb, 0.45) * vec3<f32>(1.03, 1.01, 0.97);
  let alpineRockCol = mix(u.landHigh.rgb, u.ice.rgb * 0.72 + vec3<f32>(0.22, 0.23, 0.25), 0.34);

  var landCol = mix(u.landLow.rgb, desertCol, aridMask * (1.0 - landSnowMask));
  landCol = mix(landCol, midlandCol, smootherstep(0.06, 0.42, altNorm));
  landCol = mix(landCol, u.landHigh.rgb, smootherstep(0.32, 0.74, altNorm));
  landCol = mix(landCol, alpineRockCol, smootherstep(0.64, 0.96, altNorm));
  landCol = mix(landCol, shrubCol, shrubMask * (1.0 - landSnowMask) * (1.0 - cliffMask * 0.8));
  landCol = mix(landCol, grassCol, grassMask * (1.0 - landSnowMask) * (1.0 - cliffMask * 0.8));
  landCol = mix(landCol, forestCol, forestMask * (1.0 - landSnowMask) * (1.0 - cliffMask * 0.85));
  landCol = mix(landCol, sandTint, beachMask * 0.72);
  landCol = mix(landCol, scorchedCol, scorchedMask * 0.75 * (1.0 - cliffMask * 0.5));
  landCol = landCol * (1.0 - wetShoreMask * 0.28);
  landCol = mix(landCol, mix(u.landHigh.rgb * 0.82, u.ice.rgb * 0.76, 0.42), tundraMask * 0.60);
  landCol = mix(landCol, u.ice.rgb, landSnowMask * (1.0 - cliffMask * 0.65));

  let airlessK = 1.0 - smootherstep(0.01, 0.25, u.cameraMeta.z);
  landCol = mix(landCol, u.landHigh.rgb * 0.90, mtnRidge * 0.45 * (1.0 - landSnowMask * 0.5));
  let rimDust = max(0.0, ejecta);
  let bowlDark = min(0.0, ejecta);
  landCol = mix(landCol, mix(landCol * 1.32, u.ice.rgb, 0.22), rimDust * mix(0.55, 0.78, airlessK));
  landCol = landCol * (1.0 + bowlDark * mix(0.28, 0.42, airlessK));
  if (fissure > 0.005) {
    let cryoFissureW = (1.0 - smootherstep(freezingK - 12.0, freezingK + 4.0, tempK)) * hasFreeze;
    let fissureRockCol = landCol * (1.0 - fissure * 0.46);
    let fissureIceCol = mix(landCol, vec3<f32>(0.18, 0.54, 0.78), fissure * 0.72);
    landCol = mix(fissureRockCol, fissureIceCol, cryoFissureW);
  }

  // Exposed stratified bedrock on cliffs & rock buttresses
  let wallExpose = max(cliffMask, max(caveMask * 0.95, overhangMask * 0.85));
  if (wallExpose > 0.01 && isNoSurface < 0.5) {
    let strataBand = sin(hitAltM * 0.06 + n16 * 6.5 + n4 * 2.0) * 0.5 + 0.5;
    let bedrock = mix(u.landLow.rgb * 0.64, u.landHigh.rgb * 0.82, strataBand);
    let caveRock = bedrock * mix(1.0, 0.62, caveMask);
    let isFrozenWall = clamp(max(landSnowMask, (1.0 - smootherstep(freezingK - 4.0, freezingK + 2.5, tempK)) * hasFreeze), 0.0, 1.0);
    let glacialWall = mix(vec3<f32>(0.20, 0.54, 0.80), u.ice.rgb * vec3<f32>(0.76, 0.94, 1.08), strataBand);
    let wallMat = mix(caveRock, glacialWall, clamp(isFrozenWall * 0.90, 0.0, 1.0));
    landCol = mix(landCol, wallMat, wallExpose * 0.90);
  }

  // Procedural ground material weights
  let glacialIceW = clamp(landSnowMask * max(cliffMask, caveMask) * 1.15, 0.0, 1.0);
  let wSnow = clamp(landSnowMask * (1.0 - wallExpose), 0.0, 1.0);
  let wIce = glacialIceW;
  let wGrass = clamp((grassMask + shrubMask * 0.5) * (1.0 - landSnowMask) * (1.0 - wallExpose * 0.88), 0.0, 1.0);
  let wForest = clamp(forestMask * (1.0 - landSnowMask) * (1.0 - wallExpose * 0.90), 0.0, 1.0);
  let wSand = clamp(max(aridMask, max(beachMask * 0.92, scorchedMask * 0.55)) * (1.0 - airlessK) * (1.0 - landSnowMask) * (1.0 - wallExpose * 0.82), 0.0, 1.0);
  let wTundra = clamp(tundraMask * 0.75 * (1.0 - landSnowMask) * (1.0 - wallExpose * 0.82), 0.0, 1.0);
  let coveredW = clamp(wSnow + wIce + wGrass + wForest + wSand + wTundra, 0.0, 1.0);
  let wRock = max(max(wallExpose * (1.0 - wIce), scorchedMask * 0.45 * (1.0 - wIce)), max(0.0, 1.0 - coveredW));

  // Full City / Road / District / Spaceport / OceanPort / Canal / Rural shading parity
  var cityNightGlow = vec3<f32>(0.0);
  var cityGroundMask: f32 = 0.0;
  var cityUrbCol = vec3<f32>(0.32, 0.34, 0.39);
  var cityBiomeId: u32 = CITY_BIOME_NONE;
  var bestCore: f32 = 0.0;
  var bestSuburb: f32 = 0.0;
  var bestSpaceport: f32 = 0.0;
  var bestSpClear: f32 = 0.0;
  var bestSpRing: f32 = 0.0;
  var bestOceanPort: f32 = 0.0;
  var bestFloat: f32 = 0.0;
  var bestDome: f32 = 0.0;
  var bestDomeRing: f32 = 0.0;
  var agriMask: f32 = 0.0;
  var roadMask: f32 = 0.0;
  var roadTypeOut: u32 = 0u;
  var roadDistM: f32 = 1e6;
  var roadHalfM: f32 = 6.0;
  var roadAlongM: f32 = 0.0;
  var solarGlintCell: f32 = 0.0;
  let agriIntensity = max(0.0, u.tileRelCam.w);
  let solarIntensity = max(0.0, -u.tileRelCam.w);
  let cityCount = ctx.cityCount;
  let isCloudCityMode = u.colonyColor.w >= 1.5 && isNoSurface > 0.5;
  let isIceGuard = (landSnowMask >= 0.08) || (seaIceMask >= 0.08);
  let isFlatLandGuard =
    (isNoSurface < 0.5) &&
    (isMolten < 0.5) &&
    (submergedMask < 0.02) &&
    (altNorm <= 0.48) &&
    (baseSlope < 0.14) &&
    (caveMask < 0.15);
  let dCity = dir3D;
  let nightW = 1.0 - smoothstep(-0.12, 0.22, L.y);
  let isOceanRoadT = submergedMask >= 0.02;

  if (cityCount > 0u && u.colonyMeta.x > 0.01 && isMolten < 0.5) {
    let hdrInter = min(u32(max(0.0, settlement.roads[0].aAndWidth.x) + 0.5), MAX_ROAD_SEGMENTS - 1u);
    let hdrTotal = min(u32(max(0.0, settlement.roads[0].aAndWidth.y) + 0.5), MAX_ROAD_SEGMENTS - 1u);
    let minVisW = (0.35 + dist * 0.0014) * invR;
    for (var ri: u32 = 1u; ri <= hdrInter; ri = ri + 1u) {
      let seg = settlement.roads[ri];
      let a = seg.aAndWidth.xyz;
      let b = seg.bAndType.xyz;
      let rType = roadSegmentType(seg);
      let effW = max(seg.aAndWidth.w, minVisW);
      let mid = (a + b) * 0.5;
      if (length(dCity - mid) > length(b - a) * 0.5 + effW * 1.6) { continue; }
      if (!roadSegmentMatchesSurface(rType, isFlatLandGuard, isIceGuard, isOceanRoadT)) { continue; }
      let dAndA = distToRoadSegmentWithAlong(dCity, a, b);
      let dSeg = dAndA.x;
      let m = 1.0 - smoothstep(effW * 0.92, effW * 1.04, dSeg);
      if (m > roadMask) {
        roadMask = m;
        roadTypeOut = rType;
        roadDistM = dSeg * R;
        roadHalfM = effW * R;
        roadAlongM = dAndA.y * R;
      }
    }
    for (var ci: u32 = 0u; ci < cityCount; ci = ci + 1u) {
      let cp = settlement.cities[ci];
      let cFlags = cityPointFlags(cp);
      let cFloat = (cFlags & CITY_FLAG_FLOATING) != 0u;
      let cDomed = (cFlags & CITY_FLAG_DOMED) != 0u;
      let cCityOk = select(
        isFlatLandGuard && (!isIceGuard || cDomed),
        select((isNoSurface < 0.5) && !isIceGuard, isCloudCityMode, isCloudCityMode),
        cFloat
      );
      let cOpOk = (isNoSurface < 0.5) && !isIceGuard && (cFloat || depthNorm < 0.24);
      if (cCityOk || cOpOk) {
        let dOut = evalCityDistricts(dCity, cp);
        if (cCityOk && dOut.x > bestSpaceport) {
          bestSpaceport = dOut.x;
          bestSpRing = max(bestSpRing, dOut.w);
        }
        if (cCityOk && dOut.y > bestSpClear) { bestSpClear = dOut.y; }
        if (cOpOk && dOut.z > bestOceanPort) { bestOceanPort = dOut.z; }
      }
      if (cCityOk) {
        let csmp = evalCityPoint(dCity, cp, ci, seed);
        if (csmp.y > bestCore) {
          bestCore = csmp.y;
          bestFloat = select(bestFloat, 1.0, cFloat);
          if (cDomed) {
            bestDome = max(bestDome, csmp.y);
            bestDomeRing = max(bestDomeRing, smoothstep(0.24, 0.42, csmp.y) * (1.0 - smoothstep(0.46, 0.68, csmp.y)));
          }
        }
        if (csmp.z > bestSuburb) {
          bestSuburb = csmp.z;
          if (bestCore <= 0.35) { bestFloat = select(bestFloat, 1.0, cFloat); }
          if (cDomed) { bestDome = max(bestDome, csmp.z * 0.45); }
        }
      }
      let rOff = cityRoadOffset(cp);
      let rCnt = cityRoadCount(cp);
      if (rCnt > 0u && length(dCity - cp.dirAndCore.xyz) < cp.radiiAndMeta.x * 1.45) {
        let rEnd = min(rOff + rCnt, hdrTotal + 1u);
        for (var lri: u32 = rOff; lri < rEnd; lri = lri + 1u) {
          let seg = settlement.roads[lri];
          let rType = roadSegmentType(seg);
          let effW = max(seg.aAndWidth.w, minVisW * 0.72);
          let a = seg.aAndWidth.xyz;
          let b = seg.bAndType.xyz;
          if (length(dCity - (a + b) * 0.5) > length(b - a) * 0.5 + effW * 1.6) { continue; }
          if (!roadSegmentMatchesSurface(rType, isFlatLandGuard, isIceGuard, isOceanRoadT)) { continue; }
          if (rType == ROAD_TYPE_CANAL && altNorm >= 0.16) { continue; }
          let dAndA = distToRoadSegmentWithAlong(dCity, a, b);
          let dSeg = dAndA.x;
          let m = 1.0 - smoothstep(effW * 0.92, effW * 1.04, dSeg);
          if (m > roadMask) {
            roadMask = m;
            roadTypeOut = rType;
            roadDistM = dSeg * R;
            roadHalfM = effW * R;
            roadAlongM = dAndA.y * R;
          }
        }
      }
    }
    bestSuburb = bestSuburb * (1.0 - bestSpClear * 0.92);
    if (bestCore > 0.35) {
      cityBiomeId = CITY_BIOME_DOWNTOWN;
    } else if (bestSuburb > 0.14) {
      cityBiomeId = CITY_BIOME_SUBURBS;
    }
    if (cityBiomeId != CITY_BIOME_NONE) {
      let subT = smoothstep(0.14, 0.82, bestSuburb);
      let coreT = smoothstep(0.32, 0.78, bestCore);
      let lotNoise = noise3DPlanetCell(splitPlanetCell(aCell, aFrac, lp, 3u), seed + 29173u);
      if (cityBiomeId == CITY_BIOME_DOWNTOWN) {
        let dtBase = select(vec3<f32>(0.24, 0.26, 0.31), vec3<f32>(0.54, 0.50, 0.40), isCloudCityMode);
        cityUrbCol = mix(dtBase * (0.86 + 0.28 * lotNoise), u.colonyColor.rgb, 0.12);
        cityGroundMask = max(coreT, 0.82) * 0.92;
        cityNightGlow = u.colonyColor.rgb * u.colonyMeta.x * (0.75 + 0.65 * bestCore) * nightW * 0.72;
        if (bestDome > 0.08) {
          cityUrbCol = mix(cityUrbCol, vec3<f32>(0.52, 0.90, 1.0), clamp(bestDome * 0.14 + bestDomeRing * 0.72, 0.0, 0.80));
          cityNightGlow = cityNightGlow + vec3<f32>(0.35, 0.88, 1.0) * bestDomeRing * 0.42 * nightW;
        }
      } else {
        let subBase = select(vec3<f32>(0.45, 0.44, 0.42), vec3<f32>(0.44, 0.43, 0.39), isCloudCityMode);
        cityUrbCol = mix(subBase * (0.88 + 0.24 * lotNoise), u.colonyColor.rgb, 0.06);
        cityGroundMask = subT * select(0.50, 0.82, isCloudCityMode);
        let speckle = citySuburbSpeckle(dCity, seed);
        cityNightGlow = u.colonyColor.rgb * u.colonyMeta.x * 0.32 * subT * speckle * nightW;
      }
      landCol = mix(landCol, cityUrbCol, cityGroundMask);
    } else if (bestSpaceport > 0.35) {
      let spT = smoothstep(0.32, 0.72, bestSpaceport);
      landCol = mix(landCol, vec3<f32>(0.15, 0.17, 0.20), spT * 0.85);
      cityGroundMask = max(cityGroundMask, spT * 0.85);
      cityNightGlow = max(cityNightGlow, vec3<f32>(0.55, 0.90, 1.0) * u.colonyMeta.x * bestSpRing * 0.55 * nightW);
    }
  }

  // Rural Solar Array, Extraction / Mine & Agriculture
  if (
    cityBiomeId == CITY_BIOME_NONE &&
    isNoSurface < 0.5 &&
    isMolten < 0.5 &&
    submergedMask < 0.02 &&
    u.colonyMeta.x > 0.01 &&
    u.colonyColor.w < 0.5 &&
    caveMask < 0.15
  ) {
    var mineScore: f32 = 0.0;
    if (u.colonyStyle.z > 0.001) {
      mineScore = evalMineSuitability(dCity, altNorm, baseSlope, u.colonyStyle.z, seed);
    }
    var solarScore: f32 = 0.0;
    if (isFlatLandGuard && !isIceGuard && solarIntensity > 0.01) {
      solarScore = evalSolarSuitability(dCity, tempK, freezingK, moist, solarIntensity, seed);
    }
    var agriScore: f32 = 0.0;
    if (isFlatLandGuard && !isIceGuard && agriIntensity > 0.01) {
      agriScore = evalAgriSuitability(dCity, tempK, freezingK, moist, agriIntensity, seed);
    }
    if (solarScore > 0.32 && solarScore >= mineScore) {
      agriMask = smoothstep(0.32, 0.64, solarScore);
      if (solarScore > 0.36) { cityBiomeId = CITY_BIOME_SOLAR_ARRAY; }
      let camAltPos = max(0.0, u.cameraMeta.x);
      let fineFade = (1.0 - smoothstep(1800.0, 12000.0, dist)) * (1.0 - smoothstep(2200.0, 11000.0, camAltPos));
      let macroFade = (1.0 - smoothstep(8000.0, 48000.0, dist)) * (1.0 - smoothstep(9000.0, 38000.0, camAltPos));
      let vFreq = clamp(R / 260.0, 600.0, 4800.0);
      let sMean = vec4<f32>(0.07, 0.14, 0.25, 0.72);
      var sFine = sMean;
      if (fineFade > 0.01) { sFine = evalSolarArrayAlbedo(dCity, vFreq, fineFade, seed); }
      var sMacro = sMean;
      if (macroFade > 0.01) { sMacro = evalSolarArrayAlbedo(dCity, vFreq * 0.22, macroFade, seed ^ 0x243f6a88u); }
      cityUrbCol = mix(sMacro.rgb, sFine.rgb, 0.55 + 0.30 * fineFade);
      solarGlintCell = mix(sMacro.w, sFine.w, 0.55 + 0.30 * fineFade);
      cityGroundMask = agriMask * 0.92;
      landCol = mix(landCol, cityUrbCol, cityGroundMask);
      let sf = solarSubstationLights(dCity, seed);
      cityNightGlow = mix(vec3<f32>(0.25, 0.82, 1.0), vec3<f32>(1.0, 0.78, 0.32), 0.25) * sf * 0.36 * agriMask * u.colonyMeta.x * nightW;
    } else if (mineScore > 0.32 && (mineScore >= agriScore || isIceGuard || !isFlatLandGuard)) {
      agriMask = smoothstep(0.32, 0.64, mineScore);
      if (mineScore > 0.36) { cityBiomeId = CITY_BIOME_MINE; }
      let camAltPos = max(0.0, u.cameraMeta.x);
      let qFade = (1.0 - smoothstep(2800.0, 18000.0, dist)) * (1.0 - smoothstep(3200.0, 16000.0, camAltPos));
      let vFreq = clamp(R / 280.0, 500.0, 4200.0);
      cityUrbCol = vec3<f32>(0.42, 0.31, 0.25);
      if (qFade > 0.01) { cityUrbCol = evalMineQuarryAlbedo(dCity, vFreq, qFade, seed); }
      cityGroundMask = agriMask * 0.88;
      landCol = mix(landCol, cityUrbCol, cityGroundMask);
      let mf = mineFloodlights(dCity, seed);
      cityNightGlow = vec3<f32>(1.0, 0.68, 0.34) * mf * 0.38 * agriMask * u.colonyMeta.x * nightW;
    } else if (agriScore > 0.32) {
      agriMask = smoothstep(0.32, 0.64, agriScore);
      if (agriScore > 0.36) { cityBiomeId = CITY_BIOME_AGRICULTURE; }
      let camAltPos = max(0.0, u.cameraMeta.x);
      let fineFade = (1.0 - smoothstep(1800.0, 12000.0, dist)) * (1.0 - smoothstep(2200.0, 11000.0, camAltPos));
      let macroFade = (1.0 - smoothstep(8000.0, 48000.0, dist)) * (1.0 - smoothstep(9000.0, 38000.0, camAltPos));
      let vFreq = clamp(R / 260.0, 600.0, 4800.0);
      let agriMean = vec3<f32>(0.55, 0.52, 0.26);
      var cFine = agriMean;
      if (fineFade > 0.01) {
        let vFine = evalAgriVoronoi3D(dCity, vFreq, seed);
        cFine = evalAgriAlbedo(vFine.x, vFine.y, vFine.z, fineFade);
      }
      var cMacro = agriMean;
      if (macroFade > 0.01) {
        let vMacro = evalAgriVoronoi3D(dCity, vFreq * 0.22, seed ^ 0x243f6a88u);
        cMacro = evalAgriAlbedo(vMacro.x, vMacro.y, vMacro.z, macroFade);
      }
      cityUrbCol = mix(cMacro, cFine, 0.55 + 0.30 * fineFade);
      cityGroundMask = agriMask * 0.86;
      landCol = mix(landCol, cityUrbCol, cityGroundMask);
      let rural = agriRuralPinpricks(dCity, seed);
      let agriGlowCol = mix(vec3<f32>(1.0, 0.84, 0.52), u.colonyColor.rgb, 0.35);
      cityNightGlow = agriGlowCol * rural * 0.20 * agriMask * u.colonyMeta.x * nightW;
    }
  }

  // Submerged seabed & polar ice-shelf cliffs
  var biomeCol = landCol;
  var shelfIceMask: f32 = 0.0;
  if (submergedMask > 0.005) {
    let bedSand = sandTint * 0.78;
    let bedRock = mix(u.landHigh.rgb * 0.42, u.landLow.rgb * 0.36, 0.45);
    var seabedCol = mix(bedSand, bedRock, smootherstep(0.0, 0.22, depthNorm));
    if (isMolten > 0.5) {
      seabedCol = mix(u.landLow.rgb * 0.24, u.oceanDeep.rgb * 0.45, smootherstep(0.0, 0.35, depthNorm));
    } else if (depthNorm < 0.08 && seaIceMask < 0.5) {
      let cFade = (1.0 - smootherstep(0.0, 0.08, depthNorm)) * (1.0 - smoothstep(180.0, 1600.0, dist));
      let ct = u.cameraMeta.w * 0.9;
      let c1 = noise3DPlanetCell(splitPlanetCell(aCell, aFrac, lp + vec3<f32>(ct * 2.0, 0.0, -ct * 1.44), 3u), seed + 17011u);
      let c2 = noise3DPlanetCell(splitPlanetCell(aCell, aFrac, lp + vec3<f32>(-ct * 0.8, ct * 0.6, ct * 0.88), 2u), seed + 17327u);
      let caustic = smoothstep(0.56, 0.85, (c1 * 0.55 + c2 * 0.45)) * cFade * 0.48;
      seabedCol = seabedCol + vec3<f32>(caustic * 0.9, caustic * 1.0, caustic * 1.05);
    }
    let shelfTempOk = (1.0 - smootherstep(freezingK + 1.5, freezingK + 4.5, tempK)) * hasFreeze * (1.0 - isMolten);
    let aboveSeaIce = smootherstep(-0.25, 0.35, hitAltM);
    let deepShelfSkirt = smootherstep(-16.0, -0.5, hitAltM) * smootherstep(0.008, 0.03, depthNorm);
    let shelfVis = max(aboveSeaIce, deepShelfSkirt) * shelfTempOk;
    if (shelfVis > 0.01) {
      let iceStrata = sin(hitAltM * 0.28 + n16 * 4.5 + n4 * 1.6) * 0.5 + 0.5;
      let iceCliffCol = mix(vec3<f32>(0.24, 0.58, 0.82), u.ice.rgb * vec3<f32>(0.78, 0.95, 1.08), iceStrata);
      let iceTopCol = mix(u.ice.rgb, vec3<f32>(0.95, 0.98, 1.0), 0.45) * clamp(1.0 + n16 * 0.12 * fade16, 0.88, 1.12);
      let shelfCol = mix(iceTopCol, iceCliffCol, cliffMask);
      seabedCol = mix(seabedCol, shelfCol, shelfVis);
      shelfIceMask = shelfVis * submergedMask;
    }
    biomeCol = mix(landCol, seabedCol, submergedMask);
  }
  if (isNoSurface > 0.5) {
    let bandT = smoothstep(0.28, 0.72, sin(dir3D.y * 18.0 + elev * 6.0) * 0.5 + 0.5);
    biomeCol = mix(u.oceanDeep.rgb, u.landLow.rgb, bandT);
    if (isCloudCityMode && cityGroundMask > 0.01) {
      biomeCol = mix(biomeCol, cityUrbCol, cityGroundMask);
    }
  }

  let V = -rayDir;
  let H = safeNormalize(L + V, N);
  let displayLayer = u32(u.extra.y + 0.5);

  var matRough: f32 = 0.78;
  var matSpec: f32 = 0.10;
  var matSpark: f32 = 0.0;

  if (isNoSurface < 0.5 && displayLayer == 0u) {
    let dryScale = (1.0 - submergedMask) * (1.0 - cityGroundMask);
    let matOut = evalGroundMaterials(
      wGrass * dryScale,
      wForest * dryScale,
      wSand * dryScale,
      wRock * dryScale,
      wSnow * dryScale,
      clamp(wIce * dryScale + shelfIceMask, 0.0, 1.0),
      wTundra * dryScale,
      wetShoreMask,
      max(0.0, submergedMask - shelfIceMask),
      aCell,
      aFrac,
      lp,
      u.east.xyz,
      u.north.xyz,
      hitAltM,
      depthNorm,
      dist,
      seed,
      H
    );
    biomeCol = clamp(biomeCol * mix(vec3<f32>(1.0), matOut.albedoMul, 1.0 - cityGroundMask) + matOut.albedoAdd * (1.0 - cityGroundMask), vec3<f32>(0.0), vec3<f32>(1.5));
    biomeCol = mix(biomeCol, cityUrbCol, cityGroundMask * 0.65);
    N = safeNormalize(N + vec3<f32>(matOut.normalGrad.x, 0.0, matOut.normalGrad.y) * (1.0 - cityGroundMask), N);
    matRough = mix(matOut.roughness, select(0.76, 0.84, cityBiomeId == CITY_BIOME_DOWNTOWN), cityGroundMask);
    matSpec = mix(matOut.specGain, select(0.14, 0.10, cityBiomeId == CITY_BIOME_DOWNTOWN), cityGroundMask);
    if (cityBiomeId == CITY_BIOME_SOLAR_ARRAY) {
      matRough = mix(matRough, 0.12, cityGroundMask);
      matSpec = mix(matSpec, 0.95, cityGroundMask);
      let pvGlint = pow(max(0.0, dot(N, H)), 64.0) * solarGlintCell * 0.55 * cityGroundMask;
      matSpark = max(matSpark, pvGlint);
    }
    if (bestDomeRing > 0.12) {
      matRough = mix(matRough, 0.22, bestDomeRing);
      matSpec = mix(matSpec, 0.55, bestDomeRing);
    }
    matSpark = max(matSpark, matOut.sparkle * (1.0 - cityGroundMask));
  }

  // Multi-layer procedural roads & canals (exact parity with terrainPatch.wgsl)
  if (roadMask > 0.02 && isNoSurface < 0.5) {
    let techL = clamp(u.colonyStyle.y, 0.0, 1.0);
    let markFade = 1.0 - smoothstep(120.0, 420.0, dist);
    let gritFade = 1.0 - smoothstep(45.0, 300.0, dist);
    let pCell0 = splitPlanetCell(aCell, aFrac, lp, 0u);
    let pCell1 = splitPlanetCell(aCell, aFrac, lp, 1u);
    let nAsph0 = noise3DPlanetCell(pCell0, seed + 31337u) - 0.5;
    let nAsph1 = noise3DPlanetCell(pCell1, seed + 32411u) - 0.5;
    let nTarPatch = noise3DPlanetCell(splitPlanetCell(aCell, aFrac, lp, 2u), seed + 33503u);
    let aggGrain = (nAsph0 * 0.60 + nAsph1 * 0.40) * gritFade;
    let tarMask = smoothstep(0.68, 0.80, nTarPatch) * 0.24;
    let wearFade = 1.0 - smoothstep(0.55, 0.90, abs(aggGrain) * 2.2);

    let carriageHalfM = max(2.2, roadHalfM - 1.35);
    let curbOuterM = carriageHalfM + 0.75;
    let isSurfaceRoad = roadTypeOut <= ROAD_TYPE_STREET;
    let inCurb = isSurfaceRoad && (roadDistM >= carriageHalfM) && (roadDistM < curbOuterM);
    let inVerge = isSurfaceRoad && (roadDistM >= curbOuterM);

    var roadAlb = mix(vec3<f32>(0.085, 0.090, 0.100), vec3<f32>(0.115, 0.125, 0.142), techL);
    roadAlb = roadAlb * (1.0 + aggGrain * 0.44 - tarMask);
    var rRough = mix(0.86, 0.42, techL);
    var rSpec = mix(0.12, 0.34, techL);
    var rGlowCol = mix(vec3<f32>(1.0, 0.78, 0.42), u.colonyColor.rgb, 0.30);
    var paintMask: f32 = 0.0;
    var paintCol = vec3<f32>(0.84, 0.83, 0.79);

    if (isSurfaceRoad) {
      let rut1 = 1.0 - smoothstep(0.22, 0.62, abs(roadDistM - carriageHalfM * 0.35));
      let rut2 = 1.0 - smoothstep(0.22, 0.62, abs(roadDistM - carriageHalfM * 0.68));
      let rutMask = max(rut1, rut2);
      roadAlb = roadAlb * (1.0 - rutMask * 0.22);
      rRough = mix(rRough, 0.62, rutMask);
      rSpec = mix(rSpec, 0.24, rutMask);
      let gutterAO = 1.0 - smoothstep(0.0, 0.35, carriageHalfM - roadDistM);
      if (roadDistM < carriageHalfM) { roadAlb = roadAlb * mix(1.0, 0.72, gutterAO); }
    }

    let joint4 = step(0.46, abs(fract(roadAlongM * 0.25) - 0.5)) * gritFade;
    let joint10 = (1.0 - step(0.05, fract(roadAlongM / 10.0))) * markFade;
    let warmAmber = vec3<f32>(0.84, 0.66, 0.22);
    let mutedWhite = vec3<f32>(0.84, 0.83, 0.79);

    if (roadTypeOut == ROAD_TYPE_HIGHWAY) {
      let centerDbl = smoothstep(0.11, 0.14, roadDistM) * (1.0 - smoothstep(0.26, 0.29, roadDistM));
      let laneDash = (1.0 - smoothstep(0.055, 0.085, abs(roadDistM - carriageHalfM * 0.50))) * (1.0 - step(0.25, fract(roadAlongM / 12.0)));
      let edgeLine = 1.0 - smoothstep(0.06, 0.09, abs(roadDistM - (carriageHalfM - 0.35)));
      if (centerDbl > 0.01) { paintMask = centerDbl; paintCol = warmAmber; }
      else { paintMask = max(laneDash, edgeLine); paintCol = mutedWhite; }
      paintMask = paintMask * markFade * (0.76 + 0.24 * wearFade);
    } else if (roadTypeOut == ROAD_TYPE_ARTERIAL) {
      let cDash = (1.0 - smoothstep(0.055, 0.085, roadDistM)) * (1.0 - step(0.30, fract(roadAlongM / 10.0)));
      let edgeLine = 1.0 - smoothstep(0.05, 0.08, abs(roadDistM - (carriageHalfM - 0.32)));
      if (cDash > edgeLine) { paintMask = cDash * markFade * (0.76 + 0.24 * wearFade); paintCol = warmAmber; }
      else { paintMask = edgeLine * markFade * (0.76 + 0.24 * wearFade); paintCol = mutedWhite; }
    } else if (roadTypeOut == ROAD_TYPE_STREET) {
      roadAlb = mix(vec3<f32>(0.105, 0.112, 0.122), vec3<f32>(0.145, 0.155, 0.172), techL) * (1.0 + aggGrain * 0.38);
      let slabJoint = step(0.47, abs(fract(roadAlongM / 5.0) - 0.5)) * 0.14 * gritFade;
      roadAlb = roadAlb * (1.0 - slabJoint);
      let cTick = (1.0 - smoothstep(0.045, 0.07, roadDistM)) * (1.0 - step(2.5 / 9.0, fract(roadAlongM / 9.0)));
      paintMask = cTick * markFade * 0.58;
      paintCol = vec3<f32>(0.78, 0.78, 0.74);
    } else if (roadTypeOut == ROAD_TYPE_CAUSEWAY) {
      roadAlb = vec3<f32>(0.22, 0.26, 0.30) * (1.0 + aggGrain * 0.22 - joint10 * 0.32);
      rRough = 0.34; rSpec = 0.44; rGlowCol = vec3<f32>(0.24, 0.88, 0.94);
      let rail = 1.0 - smoothstep(0.18, 0.28, abs(roadDistM - (roadHalfM - 0.55)));
      roadAlb = mix(roadAlb, vec3<f32>(0.50, 0.54, 0.58), rail * 0.84);
      paintMask = (1.0 - smoothstep(0.09, 0.13, roadDistM)) * markFade * 0.78;
      paintCol = mutedWhite;
    } else if (roadTypeOut == ROAD_TYPE_DOMED_CORRIDOR) {
      let ribShadow = (1.0 - step(0.08, fract(roadAlongM / 12.0))) * markFade;
      roadAlb = vec3<f32>(0.28, 0.34, 0.40) * (1.0 - ribShadow * 0.28 + aggGrain * 0.14);
      rRough = 0.32; rSpec = 0.48; rGlowCol = vec3<f32>(0.55, 0.90, 1.0);
      let rail = 1.0 - smoothstep(0.18, 0.28, abs(roadDistM - (roadHalfM - 0.55)));
      roadAlb = mix(roadAlb, vec3<f32>(0.52, 0.58, 0.64), rail * 0.80);
      paintMask = (1.0 - smoothstep(0.09, 0.13, roadDistM)) * markFade * 0.76;
      paintCol = vec3<f32>(0.76, 0.86, 0.92);
    } else if (roadTypeOut == ROAD_TYPE_UNDERWATER_TUBE) {
      let ringJ = (1.0 - step(0.08, fract(roadAlongM / 10.0))) * markFade;
      roadAlb = mix(vec3<f32>(0.14, 0.42, 0.54), vec3<f32>(0.38, 0.46, 0.52), ringJ * 0.82);
      rRough = 0.24; rSpec = 0.56; rGlowCol = vec3<f32>(0.24, 0.88, 0.94);
      let rail = 1.0 - smoothstep(0.18, 0.28, abs(roadDistM - (roadHalfM - 0.55)));
      roadAlb = mix(roadAlb, vec3<f32>(0.42, 0.50, 0.56), rail * 0.78);
      paintMask = (1.0 - smoothstep(0.09, 0.13, roadDistM)) * markFade * 0.62;
      paintCol = vec3<f32>(0.68, 0.86, 0.92);
    } else if (roadTypeOut == ROAD_TYPE_CANAL) {
      let quayWallStart = max(3.0, roadHalfM - 2.4);
      if (roadDistM < quayWallStart) {
        let ct = u.cameraMeta.w * 0.85;
        let w1 = noise3DPlanetCell(splitPlanetCell(aCell, aFrac, lp + vec3<f32>(ct * 2.2, 0.0, -ct * 1.4), 1u), seed + 44017u) - 0.5;
        let w2 = noise3DPlanetCell(splitPlanetCell(aCell, aFrac, lp + vec3<f32>(-ct * 1.1, ct * 0.5, ct * 1.8), 0u), seed + 44909u) - 0.5;
        let wEdge = 1.0 - smoothstep(0.0, 2.2, quayWallStart - roadDistM);
        roadAlb = mix(u.oceanShallow.rgb, u.oceanDeep.rgb, 0.45 + 0.15 * w1) * mix(1.0, 0.58, wEdge);
        rRough = 0.08; rSpec = 0.86; rGlowCol = vec3<f32>(0.0);
        N = safeNormalize(N + vec3<f32>(w1 * 0.18, 0.0, w2 * 0.18), N);
      } else {
        let dropShad = 1.0 - smoothstep(0.0, 0.45, roadDistM - quayWallStart);
        roadAlb = vec3<f32>(0.36, 0.37, 0.38) * (1.0 + aggGrain * 0.24 - joint4 * 0.28) * mix(1.0, 0.58, dropShad);
        rRough = 0.86; rSpec = 0.14; rGlowCol = vec3<f32>(0.95, 0.78, 0.46);
      }
      paintMask = 0.0;
    }

    if (roadDistM < carriageHalfM) { roadAlb = mix(roadAlb, paintCol, paintMask * 0.84); }
    if (isSurfaceRoad) {
      if (inCurb) {
        let curbCol = vec3<f32>(0.38, 0.39, 0.40) * (1.0 + aggGrain * 0.24 - joint4 * 0.26);
        let outerBevel = 1.0 - smoothstep(0.0, 0.18, curbOuterM - roadDistM);
        roadAlb = mix(curbCol, curbCol * 0.66, outerBevel * 0.78);
        rRough = 0.88; rSpec = 0.11;
      } else if (inVerge) {
        let gravelCol = mix(biomeCol * 0.76, vec3<f32>(0.34, 0.32, 0.28) * (1.0 + aggGrain * 0.46), 0.70);
        let embShadow = 1.0 - smoothstep(0.0, 0.20, roadDistM - curbOuterM);
        roadAlb = mix(gravelCol * mix(1.0, 0.68, embShadow), biomeCol, smoothstep(curbOuterM + 0.15, roadHalfM, roadDistM));
        rRough = 0.92; rSpec = 0.08;
      }
    }

    let innerLip = (1.0 - smoothstep(0.0, 0.16, abs(roadDistM - carriageHalfM))) * select(0.0, 1.0, isSurfaceRoad);
    let outerLip = (1.0 - smoothstep(0.0, 0.16, abs(roadDistM - curbOuterM))) * select(0.0, 1.0, isSurfaceRoad);
    N = safeNormalize(N + vec3<f32>(aggGrain * 0.16 + innerLip * 0.22 - outerLip * 0.18, 0.0, nAsph1 * gritFade * 0.12), N);

    let rBlend = select(roadMask * 0.97, roadMask * 0.56, roadTypeOut == ROAD_TYPE_UNDERWATER_TUBE);
    biomeCol = mix(biomeCol, roadAlb, rBlend);
    matRough = mix(matRough, rRough, rBlend);
    matSpec = mix(matSpec, rSpec, rBlend);
    if (nightW > 0.01) {
      cityNightGlow = max(cityNightGlow, rGlowCol * (roadMask * 0.18 + paintMask * 0.48) * u.colonyMeta.x * nightW);
    }
    cityGroundMask = max(cityGroundMask, rBlend);
  }

  // Micro-normals & micro-craters on solid land / seabed
  let microNormGain = select(0.0, mix(0.65, 1.25, f32(terrainTier) / 3.0), terrainTier > 0u);
  if (isNoSurface < 0.5 && microNormGain > 0.01 && fade16 > 0.005 && cityGroundMask < 0.85) {
    let landW = mix(0.65, 0.45, submergedMask) * microNormGain;
    let eDir = u.east.xyz;
    let nDir = u.north.xyz;
    var gX: f32 = 0.0;
    var gZ: f32 = 0.0;

    if (fade16 > 0.005) {
      let gxP = noise3DPlanetCell(splitPlanetCell(aCell, aFrac, lp + eDir * 2.0, 4u), seed + 5101u);
      let gxN = noise3DPlanetCell(splitPlanetCell(aCell, aFrac, lp - eDir * 2.0, 4u), seed + 5101u);
      let gzP = noise3DPlanetCell(splitPlanetCell(aCell, aFrac, lp + nDir * 2.0, 4u), seed + 5101u);
      let gzN = noise3DPlanetCell(splitPlanetCell(aCell, aFrac, lp - nDir * 2.0, 4u), seed + 5101u);
      gX = gX - (gxP - gxN) * 0.42 * fade16;
      gZ = gZ + (gzP - gzN) * 0.42 * fade16;
    }
    if (fade4 > 0.005) {
      let gxP = noise3DPlanetCell(splitPlanetCell(aCell, aFrac, lp + eDir * 0.75, 2u), seed + 6101u);
      let gxN = noise3DPlanetCell(splitPlanetCell(aCell, aFrac, lp - eDir * 0.75, 2u), seed + 6101u);
      let gzP = noise3DPlanetCell(splitPlanetCell(aCell, aFrac, lp + nDir * 0.75, 2u), seed + 6101u);
      let gzN = noise3DPlanetCell(splitPlanetCell(aCell, aFrac, lp - nDir * 0.75, 2u), seed + 6101u);
      gX = gX - (gxP - gxN) * 0.45 * fade4;
      gZ = gZ + (gzP - gzN) * 0.45 * fade4;
    }
    if (fade1 > 0.005) {
      let gxP = noise3DPlanetCell(splitPlanetCell(aCell, aFrac, lp + eDir * 0.25, 0u), seed + 7103u);
      let gxN = noise3DPlanetCell(splitPlanetCell(aCell, aFrac, lp - eDir * 0.25, 0u), seed + 7103u);
      let gzP = noise3DPlanetCell(splitPlanetCell(aCell, aFrac, lp + nDir * 0.25, 0u), seed + 7103u);
      let gzN = noise3DPlanetCell(splitPlanetCell(aCell, aFrac, lp - nDir * 0.25, 0u), seed + 7103u);
      gX = gX - (gxP - gxN) * 0.34 * fade1;
      gZ = gZ + (gzP - gzN) * 0.34 * fade1;

      if (dist < 75.0 * texScale && terrainTier >= 2u && airlessK > 0.05 && submergedMask < 0.2 && isMolten < 0.5 && caveMask < 0.2) {
        let microFade = 1.0 - smoothstep(25.0 * texScale, 75.0 * texScale, dist);
        let c8 = splitPlanetCell(aCell, aFrac, lp, 3u);
        let microSpawn = mix(0.0, 0.46, airlessK);
        var microAlb: f32 = 0.0;
        for (var dzC: i32 = -1; dzC <= 1; dzC = dzC + 1) {
          for (var dyC: i32 = -1; dyC <= 1; dyC = dyC + 1) {
            for (var dxC: i32 = -1; dxC <= 1; dxC = dxC + 1) {
              let ixC = c8.cell.x + dxC;
              let iyC = c8.cell.y + dyC;
              let izC = c8.cell.z + dzC;
              if (hash3f(ixC, iyC, izC, seed + 14009u) > microSpawn) { continue; }
              let jit = hash3vec(ixC, iyC, izC, seed + 14207u) * 0.60 + vec3<f32>(0.20);
              let diff = c8.frac - (vec3<f32>(f32(dxC), f32(dyC), f32(dzC)) + jit);
              let sizeH = hash3f(ixC, iyC, izC, seed + 14519u);
              let r8 = 0.175 + 0.225 * sizeH;
              let dist8 = length(diff);
              let uc = dist8 / r8;
              if (uc < 1.35) {
                let tB = clamp(uc / 0.82, 0.0, 1.0);
                let dBowl = (30.0 * tB * tB * (1.0 - tB) * (1.0 - tB)) / 0.82;
                let tR1 = clamp((uc - 0.54) / 0.32, 0.0, 1.0);
                let sR1 = tR1 * tR1 * tR1 * (tR1 * (tR1 * 6.0 - 15.0) + 10.0);
                let dR1 = (30.0 * tR1 * tR1 * (1.0 - tR1) * (1.0 - tR1)) / 0.32;
                let tR2 = clamp((uc - 0.86) / 0.49, 0.0, 1.0);
                let sR2 = 1.0 - tR2 * tR2 * tR2 * (tR2 * (tR2 * 6.0 - 15.0) + 10.0);
                let dR2 = -(30.0 * tR2 * tR2 * (1.0 - tR2) * (1.0 - tR2)) / 0.49;
                let dHdu = (dBowl + 0.34 * (dR1 * sR2 + sR1 * dR2)) / r8;
                let radDir = diff / max(dist8, 1e-4);
                let gain8 = 0.14 * microFade * airlessK * (0.6 + 0.7 * sizeH);
                gX = gX - dot(radDir, eDir) * dHdu * gain8;
                gZ = gZ + dot(radDir, nDir) * dHdu * gain8;
                let rim8 = sR1 * sR2;
                let bowl8 = 1.0 - tB * tB * tB * (tB * (tB * 6.0 - 15.0) + 10.0);
                microAlb = microAlb + (rim8 * 0.22 - bowl8 * 0.14) * microFade * airlessK;
              }
            }
          }
        }
        biomeCol = biomeCol * clamp(1.0 + microAlb, 0.72, 1.28);
      }
    }
    N = safeNormalize(N + vec3<f32>(gX, 0.0, gZ) * landW, N);
  }

  // Diagnostic surface layer views (1=Biomes, 2=Topo, 3=Temp, 4=Moisture)
  if (displayLayer == 1u && (cityBiomeId != CITY_BIOME_NONE || roadMask > 0.04)) {
    if (roadMask > 0.04) {
      var rBio = vec3<f32>(0.92, 0.80, 0.44);
      if (roadTypeOut == ROAD_TYPE_CANAL) { rBio = vec3<f32>(0.12, 0.48, 0.78); }
      else if (roadTypeOut == ROAD_TYPE_CAUSEWAY) { rBio = vec3<f32>(0.28, 0.86, 0.90); }
      else if (roadTypeOut == ROAD_TYPE_DOMED_CORRIDOR) { rBio = vec3<f32>(0.68, 0.90, 1.0); }
      else if (roadTypeOut == ROAD_TYPE_UNDERWATER_TUBE) { rBio = vec3<f32>(0.18, 0.68, 0.84); }
      else if (roadTypeOut == ROAD_TYPE_STREET) { rBio = vec3<f32>(0.64, 0.68, 0.74); }
      biomeCol = mix(biomeCol, rBio, roadMask * 0.90);
    } else if (cityBiomeId == CITY_BIOME_SOLAR_ARRAY) {
      biomeCol = mix(biomeCol, vec3<f32>(0.12, 0.23, 0.38), agriMask * 0.90);
    } else if (cityBiomeId == CITY_BIOME_MINE) {
      biomeCol = mix(biomeCol, vec3<f32>(0.61, 0.40, 0.27), agriMask * 0.88);
    } else if (cityBiomeId == CITY_BIOME_AGRICULTURE) {
      biomeCol = mix(biomeCol, vec3<f32>(0.72, 0.66, 0.29), agriMask * 0.88);
    } else {
      let dtSw = select(select(vec3<f32>(0.88, 0.62, 0.24), vec3<f32>(0.48, 0.78, 0.91), bestFloat > 0.5), vec3<f32>(0.85, 0.71, 0.41), isCloudCityMode);
      let subSw = select(select(vec3<f32>(0.49, 0.55, 0.64), vec3<f32>(0.36, 0.56, 0.68), bestFloat > 0.5), vec3<f32>(0.62, 0.56, 0.42), isCloudCityMode);
      let subT = smoothstep(0.14, 0.82, bestSuburb);
      let coreT = smoothstep(0.32, 0.78, bestCore);
      biomeCol = mix(biomeCol, subSw, subT * 0.85);
      if (cityBiomeId == CITY_BIOME_DOWNTOWN) {
        biomeCol = mix(biomeCol, mix(dtSw, u.colonyColor.rgb, 0.28), max(coreT, 0.88));
      }
      if (bestDome > 0.08) {
        biomeCol = mix(biomeCol, vec3<f32>(0.45, 0.92, 1.0), clamp(bestDomeRing * 0.85 + bestDome * 0.18, 0.0, 0.85));
      }
    }
  } else if (displayLayer == 2u) {
    let oceanMid = mix(vec3<f32>(0.14, 0.56, 0.80), vec3<f32>(0.05, 0.24, 0.52), smootherstep(0.0, 0.52, depthNorm));
    let oceanRamp = mix(oceanMid, vec3<f32>(0.02, 0.06, 0.20), smootherstep(0.38, 1.0, depthNorm));
    var landRamp = mix(vec3<f32>(0.18, 0.52, 0.30), vec3<f32>(0.44, 0.64, 0.32), smootherstep(0.0, 0.28, altNorm));
    landRamp = mix(landRamp, vec3<f32>(0.76, 0.66, 0.38), smootherstep(0.20, 0.54, altNorm));
    landRamp = mix(landRamp, vec3<f32>(0.62, 0.42, 0.28), smootherstep(0.46, 0.78, altNorm));
    landRamp = mix(landRamp, vec3<f32>(0.95, 0.97, 0.99), smootherstep(0.70, 1.0, altNorm));
    biomeCol = mix(landRamp, oceanRamp, (1.0 - smootherstep(seaLevel - 0.008, seaLevel + 0.008, elev)) * hasOceanNow);
  } else if (displayLayer == 3u) {
    let tNorm = clamp((tempK - 200.0) / 140.0, 0.0, 1.0);
    let cold = mix(vec3<f32>(0.08, 0.14, 0.56), vec3<f32>(0.18, 0.62, 0.92), smoothstep(0.0, 0.33, tNorm));
    let mid = mix(cold, vec3<f32>(0.96, 0.80, 0.24), smoothstep(0.33, 0.66, tNorm));
    biomeCol = mix(mid, vec3<f32>(0.92, 0.18, 0.12), smoothstep(0.66, 1.0, tNorm));
  } else if (displayLayer == 4u) {
    let mLow = mix(vec3<f32>(0.78, 0.58, 0.30), vec3<f32>(0.58, 0.52, 0.38), smoothstep(0.0, 0.35, moist));
    let mMid = mix(mLow, vec3<f32>(0.18, 0.66, 0.54), smoothstep(0.35, 0.70, moist));
    biomeCol = mix(mMid, vec3<f32>(0.08, 0.36, 0.78), smoothstep(0.70, 1.0, moist));
  }

  let ndl = max(0.0, dot(N, L));

  // Analytical Volumetric Cloud Shadows on terrain
  var cloudShadow: f32 = 1.0;
  let cloudCov = u.extra.w;
  if (cloudCov > 0.005 && L.y > 0.01 && (u.cameraMeta.z >= 0.02 || isNoSurface > 0.5)) {
    let cloudBounds = computeCloudShellBoundsM(u.planet, max(0.0, u.cameraMeta.z), isNoSurface);
    if (cloudBounds.y > cloudBounds.x + 10.0) {
      cloudShadow = evalCloudShadowTransmittance(
        dir3D,
        hitAltM,
        lp,
        L,
        cloudBounds,
        cloudCov,
        u.cameraMeta.w,
        u.planet,
        aCell,
        aFrac,
        u.east.xyz,
        u.north.xyz,
        u.anchorDir.xyz,
        R,
        isNoSurface
      );
    }
  }
  let sunVis = sdfShadow * cloudShadow;

  let dayFactor = smoothstep(-0.14, 0.28, L.y);
  let atmo = clamp(u.cameraMeta.y, 0.0, 1.0);
  let pressureBar = max(0.0, u.cameraMeta.z);
  let skyAmbient = mix(vec3<f32>(0.09, 0.10, 0.14), mix(u.skyHorizon.rgb, u.atmo.rgb, 0.35), dayFactor * atmo);
  let starTint = mix(vec3<f32>(1.0), u.starColor.rgb, 0.32);

  let isSatLayer = select(0.0, 1.0, displayLayer == 0u);
  if (isCloudCityMode && cityGroundMask > 0.01) {
    matRough = mix(matRough, 0.76, cityGroundMask);
    matSpec = mix(matSpec, 0.16, cityGroundMask);
  }
  let specPow = mix(112.0, 12.0, matRough);
  let specTerm = pow(max(0.0, dot(N, H)), specPow) * matSpec * dayFactor * isSatLayer * sunVis;
  let grazingSheen = pow(1.0 - max(0.0, dot(N, V)), 4.0) * (wGrass * 0.16 + wSnow * 0.14) * (1.0 - submergedMask) * dayFactor * isSatLayer * sdfAo;

  var lit = biomeCol * (skyAmbient * (0.28 + 0.32 * max(0.0, N.y)) * sdfAo + starTint * ndl * 1.24 * sunVis)
          + starTint * (specTerm + matSpark * dayFactor * sunVis + grazingSheen)
          + cityNightGlow;

  // Underwater caustics on shallow seabed
  let isUnderwater = hasOceanNow > 0.5 && u.cameraMeta.x < 0.0;
  if (isUnderwater && hitAltM < -0.1 && hitAltM > -65.0 && isMolten < 0.5) {
    let ct = u.cameraMeta.w * 0.9;
    let cw1 = noise3DPlanetCell(splitPlanetCell(aCell, aFrac, lp + vec3<f32>(ct * 2.0, 0.0, -ct * 1.44), 3u), seed + 17011u);
    let cw2 = noise3DPlanetCell(splitPlanetCell(aCell, aFrac, lp + vec3<f32>(-ct * 0.8, ct * 0.6, ct * 0.88), 2u), seed + 17327u);
    let uCaustic = smoothstep(0.54, 0.84, cw1 * 0.55 + cw2 * 0.45) * (1.0 - smoothstep(-2.0, -65.0, hitAltM)) * dayFactor * cloudShadow * 0.45;
    lit = lit + mix(vec3<f32>(0.85, 1.0, 1.05), u.oceanShallow.rgb * 1.8, 0.35) * uCaustic;
  }

  if (lavaGlow > 0.01) {
    let magmaCol = mix(
      vec3<f32>(1.45, 0.34, 0.04),
      vec3<f32>(1.95, 1.25, 0.36),
      smoothstep(0.55, 1.0, lavaGlow)
    );
    lit = max(lit, magmaCol * lavaGlow);
  }

  lit = max(lit, vec3<f32>(0.0));
  lit = lit / (vec3<f32>(0.88) + lit * 0.32);

  if (isUnderwater) {
    let subDepth = clamp(-u.cameraMeta.x / 180.0, 0.0, 1.0);
    let waterFogCol = mix(u.oceanShallow.rgb, u.oceanDeep.rgb, smoothstep(0.0, 0.72, subDepth)) * (0.20 + 0.80 * dayFactor);
    let fogSigma = mix(0.0085, 0.018, subDepth);
    let uFogT = 1.0 - exp(-dist * fogSigma);
    let depthDim = mix(1.0, 0.28, smoothstep(0.15, 0.95, subDepth));
    lit = mix(lit * max(0.16, depthDim), waterFogCol, clamp(uFogT, 0.0, 0.96));
  } else {
    // Local barometric path-integrated aerial perspective + distance fog
    let scaleHM = 8400.0 / max(0.2, u.planet.gravity);
    let altFloorM = select(-8000.0, 0.0, u.flags.y > 0.5);
    let refAltM = max(altFloorM, min(u.east.w, 22000.0));
    let fragAltM = max(altFloorM, hitAltM);
    let dH = (fragAltM - refAltM) / scaleHM;
    let baroRatio = select(1.0 - 0.5 * dH, (1.0 - exp(-dH)) / dH, abs(dH) > 0.02);
    let localFogP = clamp(pressureBar * clamp(baroRatio, 0.08, 4.5), 0.0, 200.0);
    let fogDensity = smoothstep(0.005, 0.12, localFogP) * clamp(atmo * 0.92 + clamp(log2(1.0 + localFogP) * 0.22, 0.0, 0.55), 0.0, 0.98);
    let fogSigma = (2.6 / max(u.extra.x, 1200.0)) * clamp(baroRatio, 0.18, 3.2);
    let expFogT = (1.0 - exp(-dist * fogSigma)) * fogDensity;
    let edgeFade = smoothstep(max(78000.0, u.extra.x * 1.05), max(128000.0, u.extra.x * 1.48), dist);
    let atmoFogColor = mix(vec3<f32>(0.02, 0.032, 0.064), u.skyHorizon.rgb, dayFactor) * (0.35 + 0.65 * dayFactor);
    let horizonFallback = mix(vec3<f32>(0.012, 0.018, 0.036), atmoFogColor, clamp(atmo, 0.0, 1.0));
    lit = mix(lit, atmoFogColor, clamp(expFogT, 0.0, 0.96));
    lit = mix(lit, horizonFallback, edgeFade);
  }

  lit = max(lit, vec3<f32>(0.0));
  return lit;
}

@fragment
fn fs_poly_terrain(in: PolyVSOut) -> @location(0) vec4<f32> {
  let ctx = buildRenderSdfCtx();
  let R = ctx.R;
  let invR = 1.0 / R;
  let pAnchorHit = in.anchorPos;
  let relPos = in.relPos;
  let hitT = length(relPos);
  let rayDir = safeNormalize(relPos, vec3<f32>(0.0, -1.0, 0.0));
  let dx = pAnchorHit.x;
  let dy = pAnchorHit.y;
  let dn = -pAnchorHit.z;

  let altDir = computeExactSphereAltAndDir(dx, dy, dn, ctx.anchorDir, ctx.east, ctx.north, R);
  let hitAltM = altDir.w;
  let dir3D = altDir.xyz;
  let lp = ctx.east * dx + ctx.north * dn + ctx.anchorDir * dy;

  let aq = queryAccelBounds(dx, dn);
  var cat = sampleRingBaseCatmull(aq.ringIdx, dx, dn);
  var clim = sampleRingClimateRaw(aq.ringIdx, dx, dn);
  var lf = sampleRingLandformRaw(aq.ringIdx, dx, dn);
  if (aq.blendNext > 0.001 && aq.ringIdx < 10u) {
    cat = mix(cat, sampleRingBaseCatmull(aq.ringIdx + 1u, dx, dn), aq.blendNext);
    clim = mix(clim, sampleRingClimateRaw(aq.ringIdx + 1u, dx, dn), aq.blendNext);
    lf = mix(lf, sampleRingLandformRaw(aq.ringIdx + 1u, dx, dn), aq.blendNext);
  }

  let elev = clamp(clim.x, 0.0, 1.0);
  let tempK = clim.y;
  let moist = clamp(clim.z, 0.0, 1.0);
  let baseGradEN = cat.yz;
  let N = safeNormalize(vec3<f32>(-baseGradEN.x + dx * invR, 1.0, baseGradEN.y - dn * invR), vec3<f32>(0.0, 1.0, 0.0));
  let L = safeNormalize(u.sunDir.xyz, vec3<f32>(0.0, 1.0, 0.0));

  let ndlInit = max(0.0, dot(N, L));
  let sdfShadowsOn = ((u.anchorCell.w >> 11) & 1) != 0;
  let pixelCone = max(u.sdfParams.z, 0.00035);
  var sdfShadow: f32 = 1.0;
  if (sdfShadowsOn && ndlInit > 0.01 && L.y > 0.02 && hitT < 900.0 && ctx.isNoSurface < 0.5) {
    let shadOrigin = pAnchorHit + N * max(0.25, hitT * pixelCone * 3.0);
    var resS: f32 = 1.0;
    var tS: f32 = 0.6;
    for (var sIdx: i32 = 0; sIdx < 5; sIdx = sIdx + 1) {
      let pS = shadOrigin + L * tS;
      let sdx = pS.x;
      let sdy = pS.y;
      let sdn = -pS.z;
      let sAltDir = computeExactSphereAltAndDir(sdx, sdy, sdn, ctx.anchorDir, ctx.east, ctx.north, R);
      let sAq = queryAccelBounds(sdx, sdn);
      let sDist = (sAltDir.w - sAq.baseH) * clamp(1.0 - sAq.baseSlope, 0.12, 1.0);
      if (sDist < 0.02) {
        resS = 0.14;
        break;
      }
      resS = min(resS, 6.0 * sDist / max(tS, 0.25));
      tS = tS + clamp(sDist * 0.85, 0.5, 42.0);
      if (tS > 160.0) {
        break;
      }
    }
    let shadFade = 1.0 - smoothstep(550.0, 900.0, hitT);
    sdfShadow = mix(1.0, clamp(resS, 0.14, 1.0), shadFade);
  }

  let color = shadeTerrainSurface(
    rayDir,
    hitT,
    hitAltM,
    dir3D,
    lp,
    N,
    aq.baseSlope,
    elev,
    tempK,
    moist,
    lf,
    SdfSampleOut(0.0, 0.0, 0.0, 0.0),
    1.0,
    sdfShadow,
    ctx,
    L
  );
  return vec4<f32>(color, 1.0);
}

@fragment
fn fs_sdf_local(in: SdfVSOut) -> SdfMainFSOut {
  let res = traceLocalSdfCliff(in.ndc);
  if (!res.hit) {
    discard;
  }
  return SdfMainFSOut(vec4<f32>(res.color, 1.0), res.depth);
}
