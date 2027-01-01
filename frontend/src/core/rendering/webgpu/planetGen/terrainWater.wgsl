// Zook Astro — Stage 5 Translucent 3D Liquid Water Layer Shader (WGSL)
//
// Concatenated after `samplePlanet.wgsl` and `planetCellNoise.wgsl` at compile time.
// Uses exact planet-space integer cell IDs (`anchorCell` + `anchorFrac` + `localOffsetM`),
// CPU `f64`-subtracted `tileRelCam`, and symmetric central-difference wave normals.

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
};

struct ClipmapRingMeta {
  originCellSkirt: vec4<f32>,
  innerBounds: vec4<f32>,
  morphMeta: vec4<u32>,
  flags: vec4<u32>,
};

@group(0) @binding(0) var<uniform> u: TerrainUniforms;
@group(0) @binding(1) var<storage, read> ringVerts: array<vec4<f32>>;
@group(0) @binding(2) var<storage, read> bakedSamples: array<vec4<f32>>;
@group(0) @binding(3) var<storage, read> ringMeta: array<ClipmapRingMeta>;
@group(0) @binding(4) var<storage, read> settlement: SettlementBuffer;

struct WaterVSOut {
  @builtin(position) pos: vec4<f32>,
  @location(0) relPos: vec3<f32>,
  @location(1) waterDepthM: f32,
  @location(2) tempK: f32,
  @location(3) localOffsetM: vec3<f32>,
  @location(4) seaY: f32,
  @location(5) patchXZ: vec2<f32>,
  @location(6) @interpolate(flat) innerBounds: vec4<f32>,
  @location(7) skirtFlag: f32,
  @location(8) cityMasks: vec4<f32>, // (core, suburb, spaceport, oceanPort)
  @location(9) districtRings: vec2<f32>, // (spRing, domeRing)
  @location(10) dir3D: vec3<f32>,
};

@vertex
fn vs_water(
  @builtin(vertex_index) vid: u32,
  @builtin(instance_index) ringIdx: u32
) -> WaterVSOut {
  let v = ringVerts[vid];
  let rMeta = ringMeta[ringIdx];
  let cellSize = rMeta.originCellSkirt.z;
  let xz = vec2<f32>(v.x, v.y) * cellSize + rMeta.originCellSkirt.xy;
  let bakeIdx = u32(v.z + 0.5);
  let ringBase = ringIdx * 4489u;
  let idx0 = ringBase + bakeIdx;
  let isSkirt = v.w > 0.5;

  var s4 = bakedSamples[idx0];
  let edgeDist = max(abs(v.x), abs(v.y)) / 32.0;
  let morphT = select(smoothstep(0.7, 1.0, edgeDist), 0.0, rMeta.morphMeta.z == 1u);
  if (morphT > 0.001) {
    let gx = u32(i32(round(v.x)) + 32);
    let gz = u32(i32(round(v.y)) + 32);
    let oddX = (gx + rMeta.morphMeta.x) & 1u;
    let oddZ = (gz + rMeta.morphMeta.y) & 1u;
    if (oddX == 1u || oddZ == 1u) {
      var off: u32 = 1u;
      if (oddX == 0u && oddZ == 1u) {
        off = 67u;
      } else if (oddX == 1u && oddZ == 1u) {
        off = 68u;
      }
      let sCoarse = 0.5 * (bakedSamples[ringBase + bakeIdx - off] + bakedSamples[ringBase + bakeIdx + off]);
      s4 = mix(s4, sCoarse, morphT);
    }
  }

  let invR = 1.0 / max(u.anchorDir.w, 1000.0);
  let curDrop = (xz.x * xz.x + xz.y * xz.y) * (0.5 * invR);
  let seaY = -curDrop;
  let waterDepthM = select(seaY - s4.w, -10.0, isSkirt);

  let freezingK = u.sunDir.w;
  let isMolten = u.flags.z;
  let hasFreeze = step(1.0, freezingK) * (1.0 - isMolten);
  let seaIceMask = (1.0 - smootherstep(freezingK - 9.5, freezingK - 5.5, s4.y)) * hasFreeze;

  let depthDamp = clamp(max(0.0, waterDepthM) / 6.0, 0.0, 1.0);
  let maxAmp = select(0.45, 0.18, isMolten > 0.5);

  let localOffsetM = u.east.xyz * xz.x + u.north.xyz * xz.y;
  let dir3DW = normalize(u.anchorDir.xyz + localOffsetM * invR);
  var bestCoreW: f32 = 0.0;
  var bestSubW: f32 = 0.0;
  var bestSpW: f32 = 0.0;
  var bestSpClrW: f32 = 0.0;
  var bestSpRingW: f32 = 0.0;
  var bestOpW: f32 = 0.0;
  var bestDomeRingW: f32 = 0.0;
  let cityCountW = min(u32(max(0.0, u.colonyMeta.w) + 0.5), MAX_COLONY_CITIES);
  if (cityCountW > 0u && u.colonyMeta.x > 0.01 && seaIceMask < 0.08 && isMolten < 0.5) {
    for (var ci: u32 = 0u; ci < cityCountW; ci = ci + 1u) {
      let cp = settlement.cities[ci];
      let cFlags = cityPointFlags(cp);
      let cFloat = (cFlags & CITY_FLAG_FLOATING) != 0u;
      let cDomed = (cFlags & CITY_FLAG_DOMED) != 0u;
      if (cFloat) {
        let csmp = evalCityPoint(dir3DW, cp, ci, u.planet.planetSeed);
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
      } else if ((cFlags & CITY_FLAG_OCEANPORT) != 0u && waterDepthM < 180.0) {
        let dOut = evalCityDistricts(dir3DW, cp);
        bestOpW = max(bestOpW, dOut.z);
      }
    }
  }
  bestSubW = bestSubW * (1.0 - bestSpClrW * 0.92);
  let cityDen = max(max(bestCoreW, bestSubW), max(bestSpW, bestOpW));
  let deckLiftT = max(smoothstep(0.14, 0.24, max(bestCoreW, bestSubW)), smoothstep(0.32, 0.55, max(bestSpW, bestOpW)));
  let waveAmp = depthDamp * (1.0 - seaIceMask) * (1.0 - deckLiftT) * maxAmp;

  let c7 = splitPlanetCell(u.anchorCell.xyz, u.anchorFrac.xyz, localOffsetM, 7u);
  let t = u.cameraMeta.w * select(1.0, 0.25, isMolten > 0.5);
  let w1 = sin(planetWavePhase(c7, vec3<f32>(2.0, 0.0, 1.0)) + t * 1.45);
  let w2 = sin(planetWavePhase(c7, vec3<f32>(-1.0, 0.0, 2.0)) + t * 1.15 + 1.3);
  let w3 = sin(planetWavePhase(c7, vec3<f32>(3.0, 1.0, -2.0)) - t * 1.95 + 2.7);
  let waveDisp = (w1 * 0.48 + w2 * 0.34 + w3 * 0.18) * waveAmp;
  // Tiny shore-feather lift prevents hard triangle Z-clipping inside the smooth [0, 2 m] fade band
  let shoreLift = smoothstep(2.0, -1.0, waterDepthM) * 0.06 * step(-3.0, waterDepthM);
  let deckLiftM = deckLiftT * select(2.2, 2.8, max(bestCoreW, max(bestSubW, bestSpW)) > 0.14);
  let relPos = vec3<f32>(xz.x, seaY + waveDisp + shoreLift + deckLiftM, -xz.y) + u.tileRelCam.xyz;

  var out: WaterVSOut;
  out.pos = u.viewProj * vec4<f32>(relPos, 1.0);
  out.relPos = relPos;
  out.waterDepthM = waterDepthM;
  out.tempK = s4.y;
  out.localOffsetM = localOffsetM;
  out.seaY = seaY;
  out.patchXZ = xz;
  out.innerBounds = rMeta.innerBounds;
  out.skirtFlag = select(0.0, 1.0, isSkirt);
  out.cityMasks = vec4<f32>(bestCoreW, bestSubW, bestSpW, bestOpW);
  out.districtRings = vec2<f32>(bestSpRingW, bestDomeRingW);
  out.dir3D = dir3DW;
  return out;
}

@fragment
fn fs_water(in: WaterVSOut) -> @location(0) vec4<f32> {
  // Discard perimeter skirt quads so translucent water never draws vertical ocean curtains
  if (in.skirtFlag > 0.0001) {
    discard;
  }
  // Hollow-ring overlap discard: zero water flicker across nested clipmap rings
  if (
    in.patchXZ.x > in.innerBounds.x &&
    in.patchXZ.x < in.innerBounds.z &&
    in.patchXZ.y > in.innerBounds.y &&
    in.patchXZ.y < in.innerBounds.w
  ) {
    discard;
  }

  let dist = length(in.relPos);
  let seed = u.planet.planetSeed;
  let aCell = u.anchorCell.xyz;
  let aFrac = u.anchorFrac.xyz;
  let lp = in.localOffsetM;
  let fade16 = 1.0 - smoothstep(4500.0, 18000.0, dist);
  let microCoastM = (noise3DPlanetCell(splitPlanetCell(aCell, aFrac, lp, 4u), seed + 5101u) - 0.5) * 0.55 * fade16;
  let waterDepth = in.waterDepthM - microCoastM;
  if (waterDepth <= 0.0) {
    discard;
  }

  let depthM = max(0.0, waterDepth);
  let freezingK = u.sunDir.w;
  let isMolten = u.flags.z;
  let hasFreeze = step(1.0, freezingK) * (1.0 - isMolten);
  let seaIceMask = (1.0 - smootherstep(freezingK - 9.5, freezingK - 5.5, in.tempK)) * hasFreeze;

  let L = normalize(u.sunDir.xyz);
  let V = normalize(-in.relPos);
  let dayFactor = smoothstep(-0.14, 0.28, L.y);
  let atmo = clamp(u.cameraMeta.y, 0.0, 1.0);
  let pressureBar = max(0.0, u.cameraMeta.z);
  let starTint = mix(vec3<f32>(1.0), u.starColor.rgb, 0.32);
  let skyReflectCol = mix(
    vec3<f32>(0.04, 0.055, 0.095),
    mix(u.skyHorizon.rgb, u.atmo.rgb, 0.42),
    dayFactor * max(0.25, atmo)
  );

  let isUnderwater = u.flags.y > 0.5 && u.planet.seaLevel > 0.001 && u.cameraMeta.x < 0.0;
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

  // Buoyant floating-city megaplatforms, outer Spaceport decks & coastal OceanPort piers
  let wCore = in.cityMasks.x;
  let wSub = in.cityMasks.y;
  let wSp = in.cityMasks.z;
  let wOp = in.cityMasks.w;
  if (
    (wSp > 0.35 || wOp > 0.35 || wCore > 0.35 || wSub > 0.16) &&
    seaIceMask < 0.08 &&
    isMolten < 0.5
  ) {
    let isBiomeLayer = u.extra.y > 0.5 && u.extra.y < 1.5;
    let nightW = 1.0 - smoothstep(-0.12, 0.22, L.y);
    var deckBase = vec3<f32>(0.36, 0.50, 0.58);
    var deckGlow = vec3<f32>(0.0);
    if (wSp > 0.35) {
      deckBase = select(
        mix(vec3<f32>(0.15, 0.18, 0.23), vec3<f32>(0.55, 0.92, 1.0), in.districtRings.x * 0.88),
        mix(vec3<f32>(0.22, 0.74, 0.97), vec3<f32>(0.88, 0.97, 1.0), in.districtRings.x * 0.75),
        isBiomeLayer
      );
      deckGlow = vec3<f32>(0.55, 0.92, 1.0) * u.colonyMeta.x * (0.65 + 0.85 * in.districtRings.x) * nightW;
    } else if (wOp > 0.35) {
      deckBase = select(vec3<f32>(0.17, 0.42, 0.44), vec3<f32>(0.08, 0.72, 0.65), isBiomeLayer);
      deckGlow = vec3<f32>(0.28, 0.92, 0.82) * u.colonyMeta.x * 0.78 * nightW;
    } else if (wCore > 0.35) {
      deckBase = select(
        vec3<f32>(0.42, 0.47, 0.53),
        mix(vec3<f32>(0.48, 0.78, 0.91), u.colonyColor.rgb, 0.28),
        isBiomeLayer
      );
      deckBase = mix(deckBase, vec3<f32>(0.50, 0.92, 1.0), in.districtRings.y * 0.80);
      deckGlow = u.colonyColor.rgb * u.colonyMeta.x * 0.72 * nightW + vec3<f32>(0.35, 0.88, 1.0) * in.districtRings.y * 0.42 * nightW;
    } else {
      deckBase = select(vec3<f32>(0.36, 0.50, 0.58), vec3<f32>(0.36, 0.56, 0.68), isBiomeLayer);
      deckGlow = u.colonyColor.rgb * u.colonyMeta.x * 0.22 * nightW;
    }
    let deckNdl = max(0.0, L.y);
    var dLit = deckBase * (skyReflectCol * 0.36 + starTint * deckNdl * 1.15) + deckGlow;
    dLit = dLit / (vec3<f32>(0.88) + dLit * 0.32);
    dLit = mix(dLit, atmoFogColor, fogBlend);
    dLit = mix(dLit, horizonFallback, edgeFade);
    return vec4<f32>(dLit, 1.0);
  }

  // Aquatic / floating causeway decks & faint underwater transit tubes across unfrozen ocean
  let wCityCount = min(u32(max(0.0, u.colonyMeta.w) + 0.5), MAX_COLONY_CITIES);
  if (wCityCount > 0u && u.colonyMeta.x > 0.01 && seaIceMask < 0.08 && isMolten < 0.5) {
    let dW = normalize(in.dir3D);
    let hdrInter = min(u32(max(0.0, settlement.roads[0].aAndWidth.x) + 0.5), MAX_ROAD_SEGMENTS - 1u);
    let hdrTotal = min(u32(max(0.0, settlement.roads[0].aAndWidth.y) + 0.5), MAX_ROAD_SEGMENTS - 1u);
    let minVisW = (0.35 + dist * 0.0014) / max(u.anchorDir.w, 1000.0);
    var wRoadM: f32 = 0.0;
    var wRoadT: u32 = 0u;
    for (var ri: u32 = 1u; ri <= hdrInter; ri = ri + 1u) {
      let seg = settlement.roads[ri];
      let rt = roadSegmentType(seg);
      if (rt != ROAD_TYPE_CAUSEWAY && rt != ROAD_TYPE_UNDERWATER_TUBE && rt != ROAD_TYPE_TUNNEL) { continue; }
      let effW = max(seg.aAndWidth.w, minVisW);
      let a = seg.aAndWidth.xyz;
      let b = seg.bAndType.xyz;
      if (length(dW - (a + b) * 0.5) > length(b - a) * 0.5 + effW * 1.6) { continue; }
      let m = 1.0 - smoothstep(effW * 0.72, effW * 1.15, distToRoadSegment(dW, a, b));
      if (m > wRoadM) { wRoadM = m; wRoadT = rt; }
    }
    for (var ci: u32 = 0u; ci < wCityCount; ci = ci + 1u) {
      let cp = settlement.cities[ci];
      let rOff = cityRoadOffset(cp);
      let rCnt = cityRoadCount(cp);
      if (rCnt > 0u && length(dW - cp.dirAndCore.xyz) < cp.radiiAndMeta.x * 1.45) {
        let rEnd = min(rOff + rCnt, hdrTotal + 1u);
        for (var lri: u32 = rOff; lri < rEnd; lri = lri + 1u) {
          let seg = settlement.roads[lri];
          let rt = roadSegmentType(seg);
          if (rt != ROAD_TYPE_CAUSEWAY && rt != ROAD_TYPE_UNDERWATER_TUBE && rt != ROAD_TYPE_TUNNEL) { continue; }
          let effW = max(seg.aAndWidth.w, minVisW * 0.75);
          let a = seg.aAndWidth.xyz;
          let b = seg.bAndType.xyz;
          if (length(dW - (a + b) * 0.5) > length(b - a) * 0.5 + effW * 1.6) { continue; }
          let m = 1.0 - smoothstep(effW * 0.70, effW * 1.12, distToRoadSegment(dW, a, b));
          if (m > wRoadM) { wRoadM = m; wRoadT = rt; }
        }
      }
    }
    if (wRoadM > 0.04) {
      let nightW = 1.0 - smoothstep(-0.12, 0.22, L.y);
      let isTube = wRoadT == ROAD_TYPE_UNDERWATER_TUBE || wRoadT == ROAD_TYPE_TUNNEL;
      var rc = select(vec3<f32>(0.32, 0.52, 0.58), vec3<f32>(0.18, 0.70, 0.86), isTube);
      let rg = vec3<f32>(0.24, 0.90, 0.96) * select(0.55, 0.38, isTube) * nightW * u.colonyMeta.x;
      var rLit = rc * (skyReflectCol * 0.36 + starTint * max(0.0, L.y) * 1.15) + rg;
      rLit = rLit / (vec3<f32>(0.88) + rLit * 0.32);
      rLit = mix(rLit, atmoFogColor, fogBlend);
      rLit = mix(rLit, horizonFallback, edgeFade);
      return vec4<f32>(rLit, select(clamp(wRoadM, 0.0, 1.0), clamp(wRoadM * 0.44, 0.0, 0.48), isTube));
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

  // Animated multi-scale traveling wave normals via symmetric central differences (gated by water quality)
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
  let waveN = normalize(vec3<f32>(gX * (1.0 - seaIceMask), 1.0, gZ * (1.0 - seaIceMask)));

  // Planet-anchored drifting surface algae blooms & floating Sargassum mats on living worlds
  let hasBio = u.flags.x > 0.5 && isMolten < 0.5;
  var bloomMask: f32 = 0.0;
  var matMask: f32 = 0.0;
  var matDetail: f32 = 0.5;
  if (hasBio && seaIceMask < 0.95 && depthM < 160.0 && (freezingK <= 1.0 || in.tempK > freezingK + 12.0)) {
    let dTWater = select(in.tempK - 273.15, in.tempK - freezingK, freezingK > 1.0);
    let photicW = 1.0 - smootherstep(95.0, 160.0, depthM);
    let iceFreeW = select(1.0, smootherstep(freezingK + 12.0, freezingK + 17.0, in.tempK), freezingK > 1.0);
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
    let subDepth = clamp(-u.cameraMeta.x / 180.0, 0.0, 1.0);
    let waterFogCol = mix(u.oceanShallow.rgb, u.oceanDeep.rgb, smoothstep(0.0, 0.72, subDepth)) * (0.20 + 0.80 * dayFactor);
    let tirCol = mix(u.oceanDeep.rgb, u.oceanShallow.rgb * 0.65, ndvUnder * 0.55) * (0.28 + 0.72 * dayFactor);
    let sunGlint = pow(max(0.0, dot(reflect(-L, underN), -V)), 42.0) * dayFactor * 0.85;
    var windowCol = mix(skyReflectCol * 1.25, starTint * 1.65, clamp(sunGlint, 0.0, 0.95));
    // Backlit floating algae rafts cast organic canopy silhouettes over Snell's window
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
  var waterLit = bodyCol * (ambient * 0.42 + starTint * ndl * 0.92);

  let ndv = max(0.0, dot(waveN, V));
  let fresnel = 0.02 + 0.98 * pow(1.0 - ndv, 5.0);
  waterLit = mix(waterLit, skyReflectCol * 1.08, clamp(fresnel * 0.88 * (1.0 - matMask * 0.72), 0.0, 0.86));

  let H = normalize(L + V);
  let ndh = max(0.0, dot(waveN, H));
  let spec = (pow(ndh, 180.0) * 1.35 + pow(ndh, 28.0) * 0.25) * dayFactor * (1.0 - seaIceMask) * (1.0 - matMask * 0.88);
  waterLit = waterLit + starTint * spec;

  if (matMask > 0.005) {
    let matBase = mix(u.flora.rgb * 0.85, u.flora.rgb * vec3<f32>(1.15, 1.10, 0.65), matDetail);
    let matLit = matBase * (ambient * 0.48 + starTint * max(0.18, ndl) * 0.96);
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
  let iceLit = seaIceCol * (ambient * 0.45 + starTint * max(0.0, dot(vec3<f32>(0.0, 1.0, 0.0), L)) * 1.15);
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
