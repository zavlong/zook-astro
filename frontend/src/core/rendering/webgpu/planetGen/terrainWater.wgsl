// Zook Astro — Fullscreen Analytical Reverse-Z Liquid Water Shader (WGSL)
//
// Concatenated after `samplePlanet.wgsl`, `planetCellNoise.wgsl`,
// `terrainCityField.wgsl`, `terrainSdfField.wgsl`, and `terrainCloudField.wgsl`.
//
// Runs in Pass 2 with NO depthStencilAttachment, reading Pass 1's Reverse-Z `depthTex`
// (`texture_depth_2d`) for exact 3D occlusion against SDF terrain, sea arches, rocks,
// icebergs, and floating colony structures.
// Storage buffer count: 4 (`<= 8` WebGPU limit).

struct TerrainUniforms {
  viewProj: mat4x4<f32>,
  planet: PlanetParams,
  anchorDir: vec4<f32>,
  east: vec4<f32>,
  north: vec4<f32>,
  cameraMeta: vec4<f32>,
  sunDir: vec4<f32>,
  flags: vec4<f32>,
  oceanDeep: vec4<f32>,
  oceanShallow: vec4<f32>,
  landLow: vec4<f32>,
  landHigh: vec4<f32>,
  flora: vec4<f32>,
  ice: vec4<f32>,
  atmo: vec4<f32>,
  starColor: vec4<f32>,
  skyHorizon: vec4<f32>,
  extra: vec4<f32>,
  anchorCell: vec4<i32>,
  anchorFrac: vec4<f32>,
  tileRelCam: vec4<f32>,
  colonyMeta: vec4<f32>,
  colonyColor: vec4<f32>,
  colonyStyle: vec4<f32>,
  sdfParams: vec4<f32>,
  camForwardMeta: vec4<f32>,
};

struct SdfRayUniforms {
  invViewProj: mat4x4<f32>,
  screenMeta: vec4<f32>,
  shellBounds: vec4<f32>,
};

struct SdfAccelRingMeta {
  originCell: vec4<f32>,
  flags: vec4<u32>,
};

@group(0) @binding(0) var<uniform> u: TerrainUniforms;
@group(0) @binding(1) var<uniform> rayU: SdfRayUniforms;
@group(0) @binding(2) var depthTex: texture_depth_2d;
@group(0) @binding(3) var<storage, read> sdfRingMeta: array<SdfAccelRingMeta>;
@group(0) @binding(4) var<storage, read> sdfAccelBounds: array<vec4<f32>>;
@group(0) @binding(5) var<storage, read> sdfAccelClimate: array<vec4<f32>>;
@group(0) @binding(6) var<storage, read> settlement: SettlementBuffer;

const WATER_RING_COUNT_U: u32 = 11u;
const WATER_STRIDE_U: u32 = 65u;
const WATER_VERTS_PER_RING_U: u32 = 4225u;

struct WaterVSOut {
  @builtin(position) pos: vec4<f32>,
  @location(0) ndc: vec2<f32>,
};

@vertex
fn vs_water(@builtin(vertex_index) vid: u32) -> WaterVSOut {
  var p = array<vec2<f32>, 3>(
    vec2<f32>(-1.0, -1.0),
    vec2<f32>( 3.0, -1.0),
    vec2<f32>(-1.0,  3.0)
  );
  var out: WaterVSOut;
  out.pos = vec4<f32>(p[vid], 0.0, 1.0);
  out.ndc = p[vid];
  return out;
}

// Cancellation-free Citardauq ray vs sphere of radius `R + hM`.
// Returns positive ray distance `t`, or `-1.0` on miss.
fn intersectSphereAltM(
  camAnchor: vec3<f32>,
  rayDir: vec3<f32>,
  R: f32,
  camAlt: f32,
  hM: f32
) -> f32 {
  let b = dot(camAnchor, rayDir) + R * rayDir.y;
  let c = (camAlt - hM) * (2.0 * R + camAlt + hM);
  let disc = b * b - c;
  if (disc < 0.0) {
    return -1.0;
  }
  let sq = sqrt(disc);
  if (camAlt >= hM) {
    // Camera outside sphere: front entry intersection
    if (b >= 0.0) {
      return -1.0;
    }
    return c / max(-b + sq, 1e-4);
  }
  // Camera inside sphere (underwater): upward exit intersection
  if (b >= 0.0) {
    return (-c) / max(b + sq, 1e-4);
  }
  return -b + sq;
}

fn sampleWaterAccelBaseAndTemp(dx: f32, dn: f32) -> vec2<f32> {
  let r0 = sdfRingMeta[0];
  let dist0 = max(abs(dx - r0.originCell.x), abs(dn - r0.originCell.y));
  var L: u32 = u32(clamp(floor(log2(max(dist0 / 120.0, 1.0))), 0.0, 10.0));
  for (var k: u32 = 0u; k < 4u; k = k + 1u) {
    let rm = sdfRingMeta[L];
    if (max(abs(dx - rm.originCell.x), abs(dn - rm.originCell.y)) <= rm.originCell.w * 0.995 || L == 10u) {
      break;
    }
    L = L + 1u;
  }
  let rm = sdfRingMeta[L];
  let cellSize = max(rm.originCell.z, 1.0);
  let fx = clamp((dx - rm.originCell.x) / cellSize + 32.0, 0.0, 63.999);
  let fz = clamp((dn - rm.originCell.y) / cellSize + 32.0, 0.0, 63.999);
  let ix = u32(floor(fx));
  let iz = u32(floor(fz));
  let tx = fx - f32(ix);
  let tz = fz - f32(iz);

  let ringBase = L * WATER_VERTS_PER_RING_U;
  let i00 = ringBase + iz * WATER_STRIDE_U + ix;
  let i10 = i00 + 1u;
  let i01 = i00 + WATER_STRIDE_U;
  let i11 = i01 + 1u;

  let baseH = mix(
    mix(sdfAccelBounds[i00].z, sdfAccelBounds[i10].z, tx),
    mix(sdfAccelBounds[i01].z, sdfAccelBounds[i11].z, tx),
    tz
  );
  let tempK = mix(
    mix(sdfAccelClimate[i00].y, sdfAccelClimate[i10].y, tx),
    mix(sdfAccelClimate[i01].y, sdfAccelClimate[i11].y, tx),
    tz
  );
  return vec2<f32>(baseH, tempK);
}

@fragment
fn fs_water(in: WaterVSOut) -> @location(0) vec4<f32> {
  // Singularity-free Reverse-Z ray unprojection matching terrainSdfRaymarch.wgsl
  let pNear = rayU.invViewProj * vec4<f32>(in.ndc, 1.0, 1.0);
  let pMid = rayU.invViewProj * vec4<f32>(in.ndc, 0.5, 1.0);
  let rayDir = normalize((pMid.xyz / pMid.w) - (pNear.xyz / pNear.w));

  // Reconstruct linear scene distance from Pass 1 Reverse-Z depth texture
  let dims = textureDimensions(depthTex);
  let px = clamp(vec2<i32>(floor(in.pos.xy)), vec2<i32>(0), vec2<i32>(dims) - vec2<i32>(1));
  let rawD = textureLoad(depthTex, px, 0);
  let nearM = max(u.extra.z, 0.05);
  let camFwd = normalize(u.camForwardMeta.xyz);
  let cosView = max(dot(rayDir, camFwd), 1e-4);
  let tScene = select((nearM / rawD) / cosView, 1e9, rawD <= 1e-7);

  let R = max(u.anchorDir.w, 1000.0);
  let camAnchor = -u.tileRelCam.xyz;
  let camAlt = u.sdfParams.w;
  let maxWaterDist = max(rayU.shellBounds.z, 132000.0);

  let tWater = intersectSphereAltM(camAnchor, rayDir, R, camAlt, 0.0);
  if (tWater <= 0.0 || tWater > maxWaterDist || tWater >= tScene) {
    discard;
  }

  let dist = tWater;
  let relPos = rayDir * tWater;
  let pWater = camAnchor + relPos;
  let dx = pWater.x;
  let dy = pWater.y;
  let dn = -pWater.z;

  let altDirW = computeExactSphereAltAndDir(dx, dy, dn, u.anchorDir.xyz, u.east.xyz, u.north.xyz, R);
  let dir3DW = altDirW.xyz;
  let lp = u.east.xyz * dx + u.north.xyz * dn + u.anchorDir.xyz * dy;

  let accelHT = sampleWaterAccelBaseAndTemp(dx, dn);
  let seabedBaseH = accelHT.x;
  let tempK = accelHT.y;

  let isUnderwater = u.flags.y > 0.5 && u.planet.seaLevel > 0.001 && camAlt < 0.0;

  // Combine coarse seabed depth with exact Pass 1 Reverse-Z depth occlusion for crisp 3D shorelines
  var rawDepthM = -seabedBaseH;
  if (!isUnderwater && rawD > 1e-7 && tScene < tWater + 600.0) {
    let pScene = camAnchor + rayDir * tScene;
    let sceneAlt = computeExactSphereAltAndDir(pScene.x, pScene.y, -pScene.z, u.anchorDir.xyz, u.east.xyz, u.north.xyz, R).w;
    let sceneDepthM = max(0.0, -sceneAlt);
    let rayGapDepthM = max(0.0, (tScene - tWater) * max(0.15, abs(rayDir.y)));
    rawDepthM = min(max(rawDepthM, 0.0), max(sceneDepthM, rayGapDepthM));
  }

  let seed = u.planet.planetSeed;
  let aCell = u.anchorCell.xyz;
  let aFrac = u.anchorFrac.xyz;
  let fade16 = 1.0 - smoothstep(4500.0, 18000.0, dist);
  let microCoastM = (noise3DPlanetCell(splitPlanetCell(aCell, aFrac, lp, 4u), seed + 5101u) - 0.5) * 0.55 * fade16;
  let waterDepth = rawDepthM - microCoastM;
  if (waterDepth <= 0.0) {
    discard;
  }

  let depthM = max(0.0, waterDepth);
  let freezingK = u.sunDir.w;
  let isMolten = u.flags.z;
  let hasFreeze = step(1.0, freezingK) * (1.0 - isMolten);
  let seaIceMask = (1.0 - smootherstep(freezingK - 9.5, freezingK - 5.5, tempK)) * hasFreeze;

  let L = normalize(u.sunDir.xyz);
  let V = -rayDir;
  let dayFactor = smoothstep(-0.14, 0.28, L.y);
  let atmo = clamp(u.cameraMeta.y, 0.0, 1.0);
  let pressureBar = max(0.0, u.cameraMeta.z);
  let starTint = mix(vec3<f32>(1.0), u.starColor.rgb, 0.32);
  let skyReflectCol = mix(
    vec3<f32>(0.04, 0.055, 0.095),
    mix(u.skyHorizon.rgb, u.atmo.rgb, 0.42),
    dayFactor * max(0.25, atmo)
  );

  // Analytical volumetric cloud shadows across ocean surface
  var cloudShadow: f32 = 1.0;
  let cloudCov = u.extra.w;
  if (cloudCov > 0.005 && L.y > 0.01 && pressureBar >= 0.02) {
    let cloudBounds = computeCloudShellBoundsM(u.planet, pressureBar, u.flags.w);
    if (cloudBounds.y > cloudBounds.x + 10.0) {
      cloudShadow = evalCloudShadowTransmittance(
        dir3DW,
        0.0,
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
        u.flags.w
      );
    }
  }

  let scaleHM = 8400.0 / max(0.2, u.planet.gravity);
  let refAltM = max(0.0, min(u.east.w, 22000.0));
  let dH = -refAltM / scaleHM;
  let baroRatio = select(1.0 - 0.5 * dH, (1.0 - exp(-dH)) / dH, abs(dH) > 0.02);
  let localFogP = clamp(pressureBar * clamp(baroRatio, 0.08, 4.5), 0.0, 200.0);
  let fogDensity = smoothstep(0.005, 0.12, localFogP) * clamp(atmo * 0.92 + clamp(log2(1.0 + localFogP) * 0.22, 0.0, 0.55), 0.0, 0.98);
  let fogSigma = (2.6 / max(u.extra.x, 1200.0)) * clamp(baroRatio, 0.18, 3.2);
  let fogBlend = clamp((1.0 - exp(-dist * fogSigma)) * fogDensity, 0.0, 0.96);
  let edgeFade = smoothstep(max(78000.0, u.extra.x * 1.05), max(128000.0, u.extra.x * 1.48), dist);
  let atmoFogColor = mix(vec3<f32>(0.02, 0.032, 0.064), u.skyHorizon.rgb, dayFactor) * (0.35 + 0.65 * dayFactor);
  let horizonFallback = mix(vec3<f32>(0.012, 0.018, 0.036), atmoFogColor, clamp(atmo, 0.0, 1.0));

  // Buoyant floating-city megaplatforms, Spaceport decks & coastal OceanPort piers
  let wCityCount = min(u32(max(0.0, u.colonyMeta.w) + 0.5), MAX_COLONY_CITIES);
  if (wCityCount > 0u && u.colonyMeta.x > 0.01 && seaIceMask < 0.08 && isMolten < 0.5) {
    var bestCoreW: f32 = 0.0;
    var bestSubW: f32 = 0.0;
    var bestSpW: f32 = 0.0;
    var bestSpClrW: f32 = 0.0;
    var bestSpRingW: f32 = 0.0;
    var bestOpW: f32 = 0.0;
    var bestDomeRingW: f32 = 0.0;

    for (var ci: u32 = 0u; ci < wCityCount; ci = ci + 1u) {
      let cp = settlement.cities[ci];
      let cFlags = cityPointFlags(cp);
      let cFloat = (cFlags & CITY_FLAG_FLOATING) != 0u;
      let cDomed = (cFlags & CITY_FLAG_DOMED) != 0u;
      if (cFloat) {
        let csmp = evalCityPoint(dir3DW, cp, ci, seed);
        let dOut = evalCityDistricts(dir3DW, cp);
        bestCoreW = max(bestCoreW, csmp.y);
        bestSubW = max(bestSubW, csmp.z);
        bestSpW = max(bestSpW, dOut.x);
        bestSpClrW = max(bestSpClrW, dOut.y);
        bestSpRingW = max(bestSpRingW, dOut.w);
        bestOpW = max(bestOpW, dOut.z);
        if (cDomed) {
          bestDomeRingW = max(bestDomeRingW, smoothstep(0.24, 0.42, csmp.y) * (1.0 - smoothstep(0.46, 0.68, csmp.y)));
        }
      } else if ((cFlags & CITY_FLAG_OCEANPORT) != 0u && depthM < 180.0) {
        let dOut = evalCityDistricts(dir3DW, cp);
        bestOpW = max(bestOpW, dOut.z);
      }
    }
    bestSubW = bestSubW * (1.0 - bestSpClrW * 0.92);

    if (bestSpW > 0.35 || bestOpW > 0.35 || bestCoreW > 0.35 || bestSubW > 0.16) {
      let isBiomeLayer = u.extra.y > 0.5 && u.extra.y < 1.5;
      let nightW = 1.0 - smoothstep(-0.12, 0.22, L.y);
      var deckBase = vec3<f32>(0.36, 0.50, 0.58);
      var deckGlow = vec3<f32>(0.0);
      if (bestSpW > 0.35) {
        deckBase = select(
          mix(vec3<f32>(0.15, 0.18, 0.23), vec3<f32>(0.55, 0.92, 1.0), bestSpRingW * 0.88),
          mix(vec3<f32>(0.22, 0.74, 0.97), vec3<f32>(0.88, 0.97, 1.0), bestSpRingW * 0.75),
          isBiomeLayer
        );
        deckGlow = vec3<f32>(0.55, 0.92, 1.0) * u.colonyMeta.x * (0.65 + 0.85 * bestSpRingW) * nightW;
      } else if (bestOpW > 0.35) {
        deckBase = select(vec3<f32>(0.17, 0.42, 0.44), vec3<f32>(0.08, 0.72, 0.65), isBiomeLayer);
        deckGlow = vec3<f32>(0.28, 0.92, 0.82) * u.colonyMeta.x * 0.78 * nightW;
      } else if (bestCoreW > 0.35) {
        deckBase = select(
          vec3<f32>(0.42, 0.47, 0.53),
          mix(vec3<f32>(0.48, 0.78, 0.91), u.colonyColor.rgb, 0.28),
          isBiomeLayer
        );
        deckBase = mix(deckBase, vec3<f32>(0.50, 0.92, 1.0), bestDomeRingW * 0.80);
        deckGlow = u.colonyColor.rgb * u.colonyMeta.x * 0.72 * nightW + vec3<f32>(0.35, 0.88, 1.0) * bestDomeRingW * 0.42 * nightW;
      } else {
        deckBase = select(vec3<f32>(0.36, 0.50, 0.58), vec3<f32>(0.36, 0.56, 0.68), isBiomeLayer);
        deckGlow = u.colonyColor.rgb * u.colonyMeta.x * 0.22 * nightW;
      }
      let deckNdl = max(0.0, L.y) * cloudShadow;
      var dLit = deckBase * (skyReflectCol * 0.36 + starTint * deckNdl * 1.15) + deckGlow;
      dLit = dLit / (vec3<f32>(0.88) + dLit * 0.32);
      dLit = mix(dLit, atmoFogColor, fogBlend);
      dLit = mix(dLit, horizonFallback, edgeFade);
      return vec4<f32>(dLit, 1.0);
    }

    // Aquatic / floating causeway decks & underwater transit tubes
    let hdrInter = min(u32(max(0.0, settlement.roads[0].aAndWidth.x) + 0.5), MAX_ROAD_SEGMENTS - 1u);
    let hdrTotal = min(u32(max(0.0, settlement.roads[0].aAndWidth.y) + 0.5), MAX_ROAD_SEGMENTS - 1u);
    let minVisW = (0.35 + dist * 0.0014) / R;
    var wRoadM: f32 = 0.0;
    var wRoadT: u32 = 0u;
    for (var ri: u32 = 1u; ri <= hdrInter; ri = ri + 1u) {
      let seg = settlement.roads[ri];
      let rt = roadSegmentType(seg);
      if (rt != ROAD_TYPE_CAUSEWAY && rt != ROAD_TYPE_UNDERWATER_TUBE) { continue; }
      let effW = max(seg.aAndWidth.w, minVisW);
      let a = seg.aAndWidth.xyz;
      let b = seg.bAndType.xyz;
      if (length(dir3DW - (a + b) * 0.5) > length(b - a) * 0.5 + effW * 1.6) { continue; }
      let m = 1.0 - smoothstep(effW * 0.72, effW * 1.15, distToRoadSegment(dir3DW, a, b));
      if (m > wRoadM) { wRoadM = m; wRoadT = rt; }
    }
    for (var ci: u32 = 0u; ci < wCityCount; ci = ci + 1u) {
      let cp = settlement.cities[ci];
      let rOff = cityRoadOffset(cp);
      let rCnt = cityRoadCount(cp);
      if (rCnt > 0u && length(dir3DW - cp.dirAndCore.xyz) < cp.radiiAndMeta.x * 1.45) {
        let rEnd = min(rOff + rCnt, hdrTotal + 1u);
        for (var lri: u32 = rOff; lri < rEnd; lri = lri + 1u) {
          let seg = settlement.roads[lri];
          let rt = roadSegmentType(seg);
          if (rt != ROAD_TYPE_CAUSEWAY && rt != ROAD_TYPE_UNDERWATER_TUBE) { continue; }
          let effW = max(seg.aAndWidth.w, minVisW * 0.75);
          let a = seg.aAndWidth.xyz;
          let b = seg.bAndType.xyz;
          if (length(dir3DW - (a + b) * 0.5) > length(b - a) * 0.5 + effW * 1.6) { continue; }
          let m = 1.0 - smoothstep(effW * 0.70, effW * 1.12, distToRoadSegment(dir3DW, a, b));
          if (m > wRoadM) { wRoadM = m; wRoadT = rt; }
        }
      }
    }
    if (wRoadM > 0.04) {
      let nightW = 1.0 - smoothstep(-0.12, 0.22, L.y);
      let isTube = wRoadT == ROAD_TYPE_UNDERWATER_TUBE;
      let rc = select(vec3<f32>(0.32, 0.52, 0.58), vec3<f32>(0.18, 0.62, 0.76), isTube);
      let rg = vec3<f32>(0.24, 0.90, 0.96) * select(0.55, 0.35, isTube) * nightW * u.colonyMeta.x;
      var rLit = rc * (skyReflectCol * 0.36 + starTint * max(0.0, L.y) * cloudShadow * 1.15) + rg;
      rLit = rLit / (vec3<f32>(0.88) + rLit * 0.32);
      rLit = mix(rLit, atmoFogColor, fogBlend);
      rLit = mix(rLit, horizonFallback, edgeFade);
      return vec4<f32>(rLit, select(clamp(wRoadM, 0.0, 1.0), clamp(wRoadM * 0.42, 0.0, 0.55), isTube));
    }
  }

  // Molten silicate magma seas: dark viscous crust plates + glowing convection cracks
  if (isMolten > 0.5) {
    let mt = u.cameraMeta.w * 0.16;
    let d1 = vec3<f32>(mt * 25.6, 0.0, -mt * 20.48);
    let d2 = vec3<f32>(-mt * 16.0, mt * 6.4, mt * 12.8);
    let m1 = noise3DPlanetCell(splitPlanetCell(aCell, aFrac, lp + d1, 6u), seed + 15013u);
    let m2 = noise3DPlanetCell(splitPlanetCell(aCell, aFrac, lp + d2, 5u), seed + 15401u);
    let crack = 1.0 - smootherstep(0.0, 0.16, abs(m1 * 0.65 + m2 * 0.35 - 0.5));
    let crustCol = vec3<f32>(0.09, 0.06, 0.055);
    let magmaGlow = mix(vec3<f32>(1.35, 0.28, 0.03), vec3<f32>(1.95, 1.18, 0.28), crack);
    var mCol = mix(crustCol, magmaGlow, clamp(crack * 1.15 + 0.12, 0.0, 1.0));
    mCol = mCol / (vec3<f32>(0.88) + mCol * 0.32);
    mCol = mix(mCol, atmoFogColor, fogBlend);
    mCol = mix(mCol, horizonFallback, edgeFade);
    let mAlpha = smootherstep(0.0, 0.6, depthM) * 0.985;
    return vec4<f32>(mCol, mAlpha);
  }

  // Animated multi-scale traveling wave normals (gated by graphicsFlags bit 8)
  let waterHigh = ((u.anchorCell.w >> 8) & 1) != 0;
  let t = u.cameraMeta.w * 0.72;
  let swellFade = select(0.0, 1.0 - smootherstep(2200.0, 26000.0, dist), waterHigh);
  let rippleFade = select(0.0, 1.0 - smootherstep(160.0, 2200.0, dist), waterHigh);
  let eDir = u.east.xyz;
  let nDir = u.north.xyz;

  var gX: f32 = 0.0;
  var gZ: f32 = 0.0;
  if (swellFade > 0.005) {
    let dS1 = vec3<f32>(t * 7.04, 0.0, -t * 5.12);
    let dS2 = vec3<f32>(-t * 2.88, t * 1.92, t * 3.84);
    let epsS: f32 = 2.88;
    let sEP = noise3DPlanetCell(splitPlanetCell(aCell, aFrac, lp + dS1 + eDir * epsS, 5u), seed + 16007u) * 0.6
            + noise3DPlanetCell(splitPlanetCell(aCell, aFrac, lp + dS2 + eDir * epsS, 4u), seed + 16301u) * 0.4;
    let sEN = noise3DPlanetCell(splitPlanetCell(aCell, aFrac, lp + dS1 - eDir * epsS, 5u), seed + 16007u) * 0.6
            + noise3DPlanetCell(splitPlanetCell(aCell, aFrac, lp + dS2 - eDir * epsS, 4u), seed + 16301u) * 0.4;
    let sNP = noise3DPlanetCell(splitPlanetCell(aCell, aFrac, lp + dS1 + nDir * epsS, 5u), seed + 16007u) * 0.6
            + noise3DPlanetCell(splitPlanetCell(aCell, aFrac, lp + dS2 + nDir * epsS, 4u), seed + 16301u) * 0.4;
    let sNN = noise3DPlanetCell(splitPlanetCell(aCell, aFrac, lp + dS1 - nDir * epsS, 5u), seed + 16007u) * 0.6
            + noise3DPlanetCell(splitPlanetCell(aCell, aFrac, lp + dS2 - nDir * epsS, 4u), seed + 16301u) * 0.4;
    gX = gX - (sEP - sEN) * 0.725 * swellFade;
    gZ = gZ + (sNP - sNN) * 0.725 * swellFade;
  }
  if (rippleFade > 0.005) {
    let dR = vec3<f32>(t * 2.6, 0.0, t * 1.92);
    let epsR: f32 = 0.8;
    let rEP = noise3DPlanetCell(splitPlanetCell(aCell, aFrac, lp + dR + eDir * epsR, 2u), seed + 16703u);
    let rEN = noise3DPlanetCell(splitPlanetCell(aCell, aFrac, lp + dR - eDir * epsR, 2u), seed + 16703u);
    let rNP = noise3DPlanetCell(splitPlanetCell(aCell, aFrac, lp + dR + nDir * epsR, 2u), seed + 16703u);
    let rNN = noise3DPlanetCell(splitPlanetCell(aCell, aFrac, lp + dR - nDir * epsR, 2u), seed + 16703u);
    gX = gX - (rEP - rEN) * 0.425 * rippleFade;
    gZ = gZ + (rNP - rNN) * 0.425 * rippleFade;
  }
  // Curved sphere normal + wave normal
  let waveN = normalize(vec3<f32>(dx / R + gX * (1.0 - seaIceMask), 1.0, -dn / R + gZ * (1.0 - seaIceMask)));

  // Drifting surface algae blooms & floating Sargassum mats on living worlds
  let hasBio = u.flags.x > 0.5 && isMolten < 0.5;
  var bloomMask: f32 = 0.0;
  var matMask: f32 = 0.0;
  var matDetail: f32 = 0.5;
  if (hasBio && seaIceMask < 0.95 && depthM < 160.0 && (freezingK <= 1.0 || tempK > freezingK + 12.0)) {
    let dTWater = select(tempK - 273.15, tempK - freezingK, freezingK > 1.0);
    let photicW = 1.0 - smootherstep(95.0, 160.0, depthM);
    let iceFreeW = select(1.0, smootherstep(freezingK + 12.0, freezingK + 17.0, tempK), freezingK > 1.0);
    let heatAlgaeW = 1.0 - smootherstep(58.0, 88.0, dTWater);
    let aDrift = vec3<f32>(u.cameraMeta.w * 0.64, 0.0, -u.cameraMeta.w * 0.42);
    let bloom1 = noise3DPlanetCell(splitPlanetCell(aCell, aFrac, lp + aDrift, 8u), seed + 31121u);
    let bloom2 = noise3DPlanetCell(splitPlanetCell(aCell, aFrac, lp + aDrift * 0.65, 7u), seed + 31799u);
    let shelfBoost = 0.38 + 0.62 * exp(-depthM * 0.012);
    bloomMask = smoothstep(0.46, 0.78, bloom1 * 0.60 + bloom2 * 0.40) * shelfBoost * (1.0 - seaIceMask) * heatAlgaeW * photicW * iceFreeW;

    let matFade = 1.0 - smootherstep(1200.0, 2800.0, dist);
    if (matFade > 0.005) {
      let mCoarse = noise3DPlanetCell(splitPlanetCell(aCell, aFrac, lp + aDrift * 1.1, 5u), seed + 32413u);
      matDetail = noise3DPlanetCell(splitPlanetCell(aCell, aFrac, lp + aDrift * 1.35, 3u), seed + 32993u);
      let matGate = smoothstep(0.48, 0.72, bloom1 * 0.55 + mCoarse * 0.45);
      matMask = smoothstep(0.42, 0.74, mCoarse * 0.62 + matDetail * 0.38) * matGate * matFade * (1.0 - seaIceMask) * heatAlgaeW * photicW * iceFreeW;
    }
  }

  // Underwater Snell's window + total internal reflection when looking UP from beneath sea level
  if (isUnderwater) {
    let underN = -waveN;
    let ndvUnder = max(0.0, dot(underN, V));
    let snell = smoothstep(0.56, 0.72, ndvUnder);
    let subDepth = clamp(-camAlt / 180.0, 0.0, 1.0);
    let waterFogCol = mix(u.oceanShallow.rgb, u.oceanDeep.rgb, smoothstep(0.0, 0.72, subDepth)) * (0.20 + 0.80 * dayFactor);
    let tirCol = mix(u.oceanDeep.rgb, u.oceanShallow.rgb * 0.65, ndvUnder * 0.55) * (0.28 + 0.72 * dayFactor);
    let sunGlint = pow(max(0.0, dot(reflect(-L, underN), -V)), 42.0) * dayFactor * cloudShadow * 0.85;
    var windowCol = mix(skyReflectCol * 1.25, starTint * 1.65, clamp(sunGlint, 0.0, 0.95));
    if (matMask > 0.01 || bloomMask > 0.05) {
      let algaeTintU = mix(u.flora.rgb * 0.42, u.oceanShallow.rgb * vec3<f32>(0.45, 0.85, 0.48), 0.32) * (0.28 + 0.72 * dayFactor);
      windowCol = mix(windowCol, algaeTintU, clamp(matMask * 0.72 + bloomMask * 0.22, 0.0, 0.82));
    }
    var underCol = mix(tirCol, windowCol, snell);
    let iceCol = mix(u.oceanShallow.rgb, u.ice.rgb, 0.55) * (0.25 + 0.75 * dayFactor);
    underCol = mix(underCol, iceCol, smootherstep(0.10, 0.70, seaIceMask));
    let uFogT = 1.0 - exp(-dist * mix(0.0085, 0.018, subDepth));
    underCol = mix(underCol, waterFogCol, clamp(uFogT, 0.0, 0.96));
    let uAlpha = mix(0.92, 0.42, snell * (1.0 - seaIceMask)) * smoothstep(0.0, 1.5, depthM);
    return vec4<f32>(underCol, clamp(uAlpha, 0.0, 0.98));
  }

  let trans = exp(-depthM * 0.075);
  var bodyCol = mix(u.oceanDeep.rgb, u.oceanShallow.rgb * 1.08, exp(-depthM * 0.045));
  if (bloomMask > 0.005) {
    let bloomCol = mix(u.oceanShallow.rgb * vec3<f32>(0.55, 1.15, 0.72), u.flora.rgb, 0.58);
    bodyCol = mix(bodyCol, bloomCol, bloomMask * 0.62);
  }
  let ndl = max(0.0, dot(waveN, L));
  let ambient = mix(vec3<f32>(0.08, 0.09, 0.13), skyReflectCol, 0.55);
  var waterLit = bodyCol * (ambient * 0.42 + starTint * ndl * cloudShadow * 0.92);

  let ndv = max(0.0, dot(waveN, V));
  let fresnel = 0.02 + 0.98 * pow(1.0 - ndv, 5.0);
  waterLit = mix(waterLit, skyReflectCol * 1.08, clamp(fresnel * 0.88 * (1.0 - matMask * 0.72), 0.0, 0.86));

  let H = normalize(L + V);
  let ndh = max(0.0, dot(waveN, H));
  let spec = (pow(ndh, 180.0) * 1.35 + pow(ndh, 28.0) * 0.25) * dayFactor * cloudShadow * (1.0 - seaIceMask) * (1.0 - matMask * 0.88);
  waterLit = waterLit + starTint * spec;

  if (matMask > 0.005) {
    let matBase = mix(u.flora.rgb * 0.85, u.flora.rgb * vec3<f32>(1.15, 1.10, 0.65), matDetail);
    let matLit = matBase * (ambient * 0.48 + starTint * max(0.18, ndl) * cloudShadow * 0.96);
    waterLit = mix(waterLit, matLit, matMask * 0.92);
  }

  let foamFade = 1.0 - smootherstep(1400.0, 4500.0, dist);
  let foamPhase = planetWavePhase(splitPlanetCell(aCell, aFrac, lp, 6u), vec3<f32>(1.0, 0.0, 1.0));
  let foamOsc = 0.65 + 0.35 * sin(depthM * 3.8 - u.cameraMeta.w * 2.1 + foamPhase);
  let foamBand =
    (1.0 - smoothstep(0.35, 2.0, depthM)) *
    smoothstep(0.0, 0.35, depthM) *
    foamOsc *
    foamFade *
    (1.0 - seaIceMask);
  let foamCol = mix(u.ice.rgb, vec3<f32>(0.95, 0.98, 1.0), 0.65);
  waterLit = mix(waterLit, foamCol, clamp(foamBand * 0.72, 0.0, 0.82));

  let thinIceCol = mix(u.oceanShallow.rgb, u.ice.rgb, 0.58);
  let seaIceCol = mix(thinIceCol, u.ice.rgb, smootherstep(0.42, 1.0, seaIceMask));
  let iceLit = seaIceCol * (ambient * 0.45 + starTint * max(0.0, dot(vec3<f32>(0.0, 1.0, 0.0), L)) * cloudShadow * 1.15);
  var outCol = mix(waterLit, iceLit, smootherstep(0.05, 0.65, seaIceMask));

  let shoreFeather = smoothstep(0.0, 2.0, depthM);
  let liquidAlpha = clamp(1.0 - trans * 0.84, 0.18, 0.985);
  var outAlpha = mix(max(liquidAlpha, fresnel * 0.78), 1.0, smootherstep(0.25, 0.80, seaIceMask)) * shoreFeather;
  outAlpha = max(outAlpha, matMask * 0.92 * shoreFeather);
  let finalAlpha = max(outAlpha, foamBand * 0.58);

  outCol = outCol / (vec3<f32>(0.88) + outCol * 0.32);
  outCol = mix(outCol, atmoFogColor, fogBlend);
  outCol = mix(outCol, horizonFallback, edgeFade);
  return vec4<f32>(outCol, clamp(finalAlpha, 0.0, 1.0));
}
