/**
 * Zook Astro — Pure Native WGSL Helper Functions (`wgslFn`) for `tslAtlasPlanetMaterial`
 *
 * Replaces ~3,500+ TSL AST nodes (`If`/`mix`/`smoothstep`/`Loop`) with compact native
 * WGSL functions so Three.js `WGSLNodeBuilder` skips heavy JS AST traversal on mount
 * (eliminating the ~850 ms main-thread freeze when opening Surface View).
 *
 * Every function is 100% pure (parameter-only, zero `@group`/`@binding` references).
 */

import { wgslFn } from 'three/tsl';

type WgslFnIncludeParam = NonNullable<Parameters<typeof wgslFn>[1]>[number];

function incOf(fn: unknown): WgslFnIncludeParam {
  return ((fn as { functionNode?: WgslFnIncludeParam }).functionNode ?? fn) as WgslFnIncludeParam;
}

const atlasSmootherstepFn = wgslFn(`
  fn atlasSmootherstep(lo: f32, hi: f32, x: f32) -> f32 {
    let t = clamp((x - lo) / max(1e-5, hi - lo), 0.0, 1.0);
    return t * t * t * (t * (t * 6.0 - 15.0) + 10.0);
  }
`);

const atlasHash31Fn = wgslFn(`
  fn atlasHash31(p: vec3<f32>) -> f32 {
    return fract(sin(dot(p, vec3<f32>(127.1, 311.7, 74.7))) * 43758.5453123);
  }
`);

const atlasNoise3DFn = wgslFn(
  `
  fn atlasNoise3D(p: vec3<f32>) -> f32 {
    let i = floor(p);
    let f = fract(p);
    let u = f * f * (vec3<f32>(3.0) - f * 2.0);
    let n000 = atlasHash31(i);
    let n100 = atlasHash31(i + vec3<f32>(1.0, 0.0, 0.0));
    let n010 = atlasHash31(i + vec3<f32>(0.0, 1.0, 0.0));
    let n110 = atlasHash31(i + vec3<f32>(1.0, 1.0, 0.0));
    let n001 = atlasHash31(i + vec3<f32>(0.0, 0.0, 1.0));
    let n101 = atlasHash31(i + vec3<f32>(1.0, 0.0, 1.0));
    let n011 = atlasHash31(i + vec3<f32>(0.0, 1.0, 1.0));
    let n111 = atlasHash31(i + vec3<f32>(1.0, 1.0, 1.0));
    let nx00 = mix(n000, n100, u.x);
    let nx10 = mix(n010, n110, u.x);
    let nx01 = mix(n001, n101, u.x);
    let nx11 = mix(n011, n111, u.x);
    return mix(mix(nx00, nx10, u.y), mix(nx01, nx11, u.y), u.z);
  }
  `,
  [incOf(atlasHash31Fn)]
);

const atlasFbm3DFn = wgslFn(
  `
  fn atlasFbm3D(p: vec3<f32>) -> f32 {
    let o0 = atlasNoise3D(p) * 0.5;
    let o1 = atlasNoise3D(p * 2.03 + vec3<f32>(5.3, 1.7, 9.2)) * 0.25;
    let o2 = atlasNoise3D(p * 4.12 + vec3<f32>(11.1, 7.4, 3.8)) * 0.125;
    return (o0 + o1 + o2) / 0.875;
  }
  `,
  [incOf(atlasNoise3DFn)]
);

const atlasVoronoi3DFn = wgslFn(
  `
  fn atlasVoronoi3D(p: vec3<f32>) -> vec3<f32> {
    let ip = floor(p);
    let fp = fract(p);
    var d1: f32 = 1e9;
    var d2: f32 = 1e9;
    var id1: f32 = 0.0;
    var id2: f32 = 0.0;
    for (var dz: i32 = -1; dz <= 1; dz = dz + 1) {
      for (var dy: i32 = -1; dy <= 1; dy = dy + 1) {
        for (var dx: i32 = -1; dx <= 1; dx = dx + 1) {
          let off = vec3<f32>(f32(dx), f32(dy), f32(dz));
          let cell = ip + off;
          let jx = 0.12 + atlasHash31(cell + vec3<f32>(1.1, 2.3, 3.7)) * 0.76;
          let jy = 0.12 + atlasHash31(cell + vec3<f32>(5.9, 1.7, 4.3)) * 0.76;
          let jz = 0.12 + atlasHash31(cell + vec3<f32>(2.9, 7.1, 6.1)) * 0.76;
          let dist = length(off + vec3<f32>(jx, jy, jz) - fp);
          let cid = atlasHash31(cell + vec3<f32>(13.7, 9.2, 4.1));
          if (dist < d1) {
            d2 = d1; id2 = id1; d1 = dist; id1 = cid;
          } else if (dist < d2) {
            d2 = dist; id2 = cid;
          }
        }
      }
    }
    return vec3<f32>(id1, clamp(d2 - d1, 0.0, 1.0), id2);
  }
  `,
  [incOf(atlasHash31Fn)]
);

/**
 * Evaluates natural biome albedo + bathymetry + sea-ice + snowpack + ice fissures + gas bands.
 * `physA`: (seaLevel, freezingK, hasBiosphere, hasLiquid)
 * `physB`: (isMolten, isNoSurface, valleyCurv, _pad)
 * Returns `vec4(biomeCol.rgb, encodedIceOcean)` where:
 *   Wait: callers pass masks directly via companion `wgslEvalSurfaceMasks` for crisp typing.
 */
export const wgslEvalSurfaceMasks = wgslFn(
  `
  fn evalSurfaceMasks(
    raw: vec4<f32>,
    physA: vec4<f32>,
    physB: vec4<f32>
  ) -> vec4<f32> {
    let elev = clamp(raw.r, 0.0, 1.0);
    let tempK = raw.g;
    let moist = clamp(raw.b, 0.0, 1.0);
    let seaLevel = physA.x;
    let freezingK = physA.y;
    let hasLiquid = physA.w;
    let isMolten = physB.x;

    let hasOceanNow = hasLiquid * step(0.001, seaLevel);
    let hasFreeze = step(1.0, freezingK) * (1.0 - isMolten);
    let oceanMask = (1.0 - atlasSmootherstep(seaLevel - 0.004, seaLevel + 0.004, elev)) * hasOceanNow;
    let altNorm = clamp((elev - seaLevel) / max(0.01, 1.0 - seaLevel), 0.0, 1.0);
    let seaIceMask = (1.0 - atlasSmootherstep(freezingK - 18.0, freezingK + 4.0, tempK)) * hasFreeze;
    let snowBase = (1.0 - atlasSmootherstep(freezingK - 22.0, freezingK + 6.0, tempK)) * hasFreeze;
    let alpineSnow = atlasSmootherstep(0.50, 0.90, altNorm)
      * (1.0 - atlasSmootherstep(freezingK - 6.0, freezingK + 18.0, tempK))
      * hasFreeze;
    let landSnowMask = clamp(
      snowBase * (0.42 + atlasSmootherstep(0.08, 0.55, moist) * 0.68) + alpineSnow * 0.72,
      0.0,
      1.0
    );
    return vec4<f32>(oceanMask, seaIceMask, landSnowMask, altNorm);
  }
  `,
  [incOf(atlasSmootherstepFn)]
);

export const wgslEvalNaturalBiome = wgslFn(
  `
  fn evalNaturalBiome(
    p: vec3<f32>,
    raw: vec4<f32>,
    masks: vec4<f32>,
    physA: vec4<f32>,
    physB: vec4<f32>,
    oceanDeep: vec3<f32>,
    oceanShallow: vec3<f32>,
    landLow: vec3<f32>,
    landHigh: vec3<f32>,
    flora: vec3<f32>,
    iceCol: vec3<f32>,
    cloudCol: vec3<f32>
  ) -> vec3<f32> {
    let elev = clamp(raw.r, 0.0, 1.0);
    let tempK = raw.g;
    let moist = clamp(raw.b, 0.0, 1.0);
    let cloudD = clamp(raw.a, 0.0, 1.0);
    let oceanMask = masks.x;
    let seaIceMask = masks.y;
    let landSnowMask = masks.z;
    let altNorm = masks.w;

    let seaLevel = physA.x;
    let freezingK = physA.y;
    let hasBio = physA.z;
    let hasLiquid = physA.w;
    let isMolten = physB.x;
    let isNoSurface = physB.y;
    let valleyCurv = physB.z;

    let hasOceanNow = hasLiquid * step(0.001, seaLevel);
    let hasFreeze = step(1.0, freezingK) * (1.0 - isMolten);
    let depthNorm = clamp((seaLevel - elev) / max(0.01, seaLevel), 0.0, 1.0);

    let shallowShelf = 1.0 - atlasSmootherstep(0.0, 0.24, depthNorm);
    let oceanCol = mix(oceanShallow, oceanDeep, atlasSmootherstep(0.02, 0.78, depthNorm));
    let oceanShelfCol = mix(oceanCol, oceanShallow * 1.15, shallowShelf * 0.55);
    let thinIceCol = mix(oceanShallow, iceCol, 0.58);
    let seaIceCol = mix(thinIceCol, iceCol, atlasSmootherstep(0.45, 1.0, seaIceMask));
    let waterCol = mix(oceanShelfCol, seaIceCol, atlasSmootherstep(0.0, 0.55, seaIceMask));

    let dT = mix(tempK - 273.15, tempK - freezingK, step(0.5, hasFreeze));
    let heatBioW = 1.0 - atlasSmootherstep(52.0, 74.0, dT);
    let scorchedMask = atlasSmootherstep(58.0, 88.0, dT) * (1.0 - landSnowMask) * (1.0 - isMolten);
    let aridMask = max(
      (1.0 - atlasSmootherstep(0.10, 0.28, moist)) * atlasSmootherstep(-4.0, 22.0, dT),
      scorchedMask * 0.65
    );
    let shrubMask = atlasSmootherstep(0.14, 0.24, moist)
      * (1.0 - atlasSmootherstep(0.28, 0.38, moist))
      * (1.0 - atlasSmootherstep(0.32, 0.64, altNorm))
      * hasBio * heatBioW;
    let grassMask = atlasSmootherstep(0.26, 0.36, moist)
      * (1.0 - atlasSmootherstep(0.46, 0.56, moist))
      * atlasSmootherstep(6.0, 14.0, dT)
      * (1.0 - atlasSmootherstep(0.32, 0.66, altNorm))
      * hasBio * heatBioW;
    let forestMask = atlasSmootherstep(0.40, 0.54, moist)
      * (1.0 - atlasSmootherstep(0.36, 0.74, altNorm))
      * hasBio * heatBioW;

    let borealCol = flora * vec3<f32>(0.62, 0.80, 0.88);
    let tropCol = flora * vec3<f32>(0.76, 1.12, 0.78);
    let forestCol = mix(
      mix(borealCol, flora, atlasSmootherstep(10.0, 18.0, dT)),
      tropCol,
      atlasSmootherstep(22.0, 30.0, dT)
    );
    let shrubCol = mix(landLow * 1.02, flora * 0.76, 0.34);
    let grassCol = mix(landLow * vec3<f32>(1.06, 1.04, 0.74), flora * vec3<f32>(1.14, 1.08, 0.68), 0.58);
    let scorchedCol = mix(landLow * vec3<f32>(1.18, 0.92, 0.68), landHigh * vec3<f32>(1.08, 0.84, 0.62), 0.35);
    let tundraMask = (1.0 - atlasSmootherstep(-8.0, 6.0, dT)) * hasFreeze;
    let beachMask = (1.0 - atlasSmootherstep(0.0, 0.065, altNorm))
      * hasOceanNow * (1.0 - isMolten) * (1.0 - landSnowMask * 0.7);

    let desertCol = landLow * vec3<f32>(1.16, 1.06, 0.86);
    let sandTint = mix(landLow * 1.18, vec3<f32>(0.78, 0.73, 0.59), 0.45);
    let midlandCol = mix(landLow, landHigh, 0.45) * vec3<f32>(1.03, 1.01, 0.97);
    let alpineRockCol = mix(landHigh, iceCol * 0.72 + vec3<f32>(0.22, 0.23, 0.25), 0.34);

    var landCol = mix(landLow, desertCol, aridMask * (1.0 - landSnowMask));
    landCol = mix(landCol, midlandCol, atlasSmootherstep(0.06, 0.42, altNorm));
    landCol = mix(landCol, landHigh, atlasSmootherstep(0.32, 0.74, altNorm));
    landCol = mix(landCol, alpineRockCol, atlasSmootherstep(0.64, 0.96, altNorm));
    landCol = mix(landCol, shrubCol, shrubMask * (1.0 - landSnowMask));
    landCol = mix(landCol, grassCol, grassMask * (1.0 - landSnowMask));
    landCol = mix(landCol, forestCol, forestMask * (1.0 - landSnowMask));
    landCol = mix(landCol, sandTint, beachMask * 0.72);
    landCol = mix(landCol, scorchedCol, scorchedMask * 0.75);
    landCol = mix(landCol, mix(landHigh * 0.82, iceCol * 0.76, 0.42), tundraMask * 0.60);
    landCol = mix(landCol, iceCol, landSnowMask);

    let dryIceTrough = (1.0 - atlasSmootherstep(0.08, 0.44, altNorm)) * (1.0 - hasOceanNow);
    let iceFissureMask = clamp(
      atlasSmootherstep(0.006, 0.040, valleyCurv) * 0.95 + dryIceTrough * 0.65,
      0.0,
      1.0
    ) * landSnowMask * (1.0 - isMolten);
    let fissureCol = mix(
      vec3<f32>(0.09, 0.34, 0.60),
      vec3<f32>(0.18, 0.56, 0.80),
      atlasSmootherstep(0.15, 0.85, valleyCurv * 22.0)
    );
    landCol = mix(landCol, fissureCol, iceFissureMask * 0.88);
    var biomeCol = mix(landCol, waterCol, oceanMask);

    if (isNoSurface > 0.5) {
      let bandT = atlasSmootherstep(0.28, 0.72, sin(p.y * 18.0 + raw.r * 6.0) * 0.5 + 0.5);
      biomeCol = mix(oceanDeep, landLow, bandT);
      biomeCol = mix(biomeCol, cloudCol, cloudD * 0.45);
    }
    return biomeCol;
  }
  `,
  [incOf(atlasSmootherstepFn)]
);

/**
 * Evaluates a single road segment chord test with surface filtering.
 * `surfBits`: (isFlatLandF, isIceF, isOceanF, isStreetF)
 * Returns `vec2(mask, roadTypeF)`.
 */
export const wgslEvalRoadSegment = wgslFn(`
  fn evalRoadSegment(
    p: vec3<f32>,
    aW: vec4<f32>,
    bT: vec4<f32>,
    minW: f32,
    surfBits: vec4<f32>
  ) -> vec2<f32> {
    let effW = max(aW.w, minW);
    let ab = bT.xyz - aW.xyz;
    let mid = (aW.xyz + bT.xyz) * 0.5;
    let padMul = select(1.6, 1.5, surfBits.w > 0.5);
    if (length(p - mid) >= length(ab) * 0.5 + effW * padMul) {
      return vec2<f32>(0.0, 0.0);
    }
    let rT = floor(max(0.0, bT.w) + 0.5);
    let isFlat = surfBits.x > 0.5;
    let isIce = surfBits.y > 0.5;
    let isOcean = surfBits.z > 0.5;
    let isCauseway = rT > 2.5 && rT < 3.5;
    let isDomeCor = rT > 3.5 && rT < 4.5;
    let isSubTube = rT > 4.5;
    let ok = (isCauseway && !isIce)
      || (isDomeCor && !isOcean)
      || (isSubTube && !isIce && isOcean)
      || (!isCauseway && !isDomeCor && !isSubTube && isFlat && !isIce);
    if (!ok) {
      return vec2<f32>(0.0, 0.0);
    }
    let tP = clamp(dot(p - aW.xyz, ab) / max(1e-12, dot(ab, ab)), 0.0, 1.0);
    let dSeg = length(p - normalize(aW.xyz + ab * tP));
    let loMul = select(0.35, 0.32, surfBits.w > 0.5);
    let hiMul = select(1.15, 1.10, surfBits.w > 0.5);
    let m = 1.0 - smoothstep(effW * loMul, effW * hiMul, dSeg);
    return vec2<f32>(m, rT);
  }
`);

/**
 * Evaluates Spaceport and OceanPort district masks for one CityPoint.
 * `flagsVec`: (cityOkF, portOceanOkF, _pad0, _pad1)
 * Returns `vec4(spMask, spClear, opMask, spRing)`.
 */
export const wgslEvalCityDistricts = wgslFn(`
  fn evalCityDistricts(
    p: vec3<f32>,
    spaceportVec: vec4<f32>,
    oceanPortVec: vec4<f32>,
    flagsVec: vec4<f32>
  ) -> vec4<f32> {
    var spM: f32 = 0.0;
    var spClr: f32 = 0.0;
    var spRng: f32 = 0.0;
    var opM: f32 = 0.0;
    if (flagsVec.x > 0.5 && spaceportVec.w > 0.0001) {
      let spR = spaceportVec.w;
      let spDist = length(p - spaceportVec.xyz);
      if (spDist < spR * 1.60) {
        spM = 1.0 - smoothstep(spR * 0.72, spR * 1.04, spDist);
        spClr = 1.0 - smoothstep(spR * 1.05, spR * 1.55, spDist);
        let uR = spDist / spR;
        spRng = smoothstep(0.50, 0.72, uR) * (1.0 - smoothstep(0.78, 0.96, uR));
      }
    }
    if (flagsVec.y > 0.5 && oceanPortVec.w > 0.0001) {
      let opR = oceanPortVec.w;
      let opDist = length(p - oceanPortVec.xyz);
      if (opDist < opR * 1.20) {
        opM = 1.0 - smoothstep(opR * 0.72, opR * 1.04, opDist);
      }
    }
    return vec4<f32>(spM, spClr, opM, spRng);
  }
`);

/**
 * Evaluates Downtown/Suburbs tendril footprint and dome rim for one CityPoint.
 * `meta`: (suburbR, siteSeed, planetSeedF, cDomedF)
 * Returns `vec4(coreMask, suburbMask, domeMask, domeRing)`.
 */
export const wgslEvalCityCoreSuburb = wgslFn(
  `
  fn evalCityCoreSuburb(
    p: vec3<f32>,
    dirAndCore: vec4<f32>,
    cityMeta: vec4<f32>
  ) -> vec4<f32> {
    let suburbR = cityMeta.x;
    let coreR = dirAndCore.w;
    if (suburbR <= 0.0001) {
      return vec4<f32>(0.0);
    }
    let d = length(p - dirAndCore.xyz);
    if (d >= suburbR * 1.90) {
      return vec4<f32>(0.0);
    }
    let sSeed = cityMeta.y;
    let siteOff = vec3<f32>(sSeed * 17.3 + cityMeta.z * 0.013, sSeed * 19.7, sSeed * 23.1);
    let f1 = atlasFbm3D(p * 28.0 + siteOff);
    let f2 = atlasFbm3D(p * 72.0 - siteOff * 1.7);
    let t1 = clamp((f1 - 0.5) * 3.0 + 0.5, 0.0, 1.0);
    let t2 = clamp((f2 - 0.5) * 3.4 + 0.5, 0.0, 1.0);
    let effCoreR = max(0.0005, coreR * (0.72 + t1 * 0.56));
    let effSuburbR = max(effCoreR * 1.25, suburbR * (0.42 + t1 * 0.68 + t2 * 0.72));
    let cMask = 1.0 - smoothstep(effCoreR * 0.55, effCoreR * 1.05, d);
    let sMask = 1.0 - smoothstep(effCoreR * 0.85, effSuburbR, d);
    var domeM: f32 = 0.0;
    var domeR: f32 = 0.0;
    if (cityMeta.w > 0.5) {
      domeM = max(cMask, sMask * 0.45);
      domeR = smoothstep(0.24, 0.42, cMask) * (1.0 - smoothstep(0.46, 0.68, cMask));
    }
    return vec4<f32>(cMask, sMask, domeM, domeR);
  }
  `,
  [incOf(atlasFbm3DFn)]
);

/**
 * Blends city district / Downtown / Suburbs / Dome albedo onto `biomeCol`.
 * `masks4`: (bestCore, bestSuburb, bestSpaceport, bestOceanPort)
 * `extra4`: (bestSpRing, bestFloat, bestDome, bestDomeRing)
 * `cfg`: (displayLayerF, cityFloatingMode, _pad0, _pad1)
 */
export const wgslBlendCityBiome = wgslFn(`
  fn blendCityBiome(
    biomeCol: vec3<f32>,
    cityColor: vec3<f32>,
    masks4: vec4<f32>,
    extra4: vec4<f32>,
    cfg: vec4<f32>
  ) -> vec3<f32> {
    let bestCore = masks4.x;
    let bestSuburb = masks4.y;
    let bestSp = masks4.z;
    let bestOp = masks4.w;
    let isSp = bestSp > 0.35;
    let isOp = !isSp && bestOp > 0.35;
    let isDt = !isSp && !isOp && bestCore > 0.35;
    let isSub = !isSp && !isOp && !isDt && bestSuburb > 0.14;
    if (!isSp && !isOp && !isDt && !isSub) {
      return biomeCol;
    }
    let subT = smoothstep(0.14, 0.82, bestSuburb);
    let coreT = smoothstep(0.32, 0.78, bestCore);
    let spT = smoothstep(0.32, 0.72, bestSp);
    let opT = smoothstep(0.32, 0.72, bestOp);
    let bestSpRing = extra4.x;
    let bestFloat = extra4.y;
    let bestDome = extra4.z;
    let bestDomeRing = extra4.w;
    var outC = biomeCol;

    if (cfg.x > 0.5 && cfg.x < 1.5) {
      if (isSp) {
        outC = mix(outC, vec3<f32>(0.22, 0.74, 0.97), max(spT, 0.92));
        outC = mix(outC, vec3<f32>(0.88, 0.97, 1.0), bestSpRing * 0.75);
      } else if (isOp) {
        outC = mix(outC, vec3<f32>(0.08, 0.72, 0.65), max(opT, 0.90));
      } else {
        let dtBase = mix(
          mix(vec3<f32>(0.88, 0.62, 0.24), vec3<f32>(0.48, 0.78, 0.91), bestFloat),
          vec3<f32>(0.85, 0.71, 0.41),
          step(1.5, cfg.y)
        );
        let subBase = mix(
          mix(vec3<f32>(0.49, 0.55, 0.64), vec3<f32>(0.36, 0.56, 0.68), bestFloat),
          vec3<f32>(0.62, 0.56, 0.42),
          step(1.5, cfg.y)
        );
        outC = mix(outC, subBase, subT * 0.85);
        if (isDt) {
          outC = mix(outC, mix(dtBase, cityColor, 0.28), max(coreT, 0.88));
        }
        if (bestDome > 0.08) {
          outC = mix(outC, vec3<f32>(0.45, 0.92, 1.0), clamp(bestDomeRing * 0.85 + bestDome * 0.18, 0.0, 0.85));
        }
      }
    } else if (cfg.x < 0.5) {
      if (isSp) {
        let spAlb = mix(vec3<f32>(0.15, 0.18, 0.23), vec3<f32>(0.55, 0.92, 1.0), bestSpRing * 0.85);
        outC = mix(outC, spAlb, max(spT, 0.92));
      } else if (isOp) {
        let opAlb = mix(vec3<f32>(0.17, 0.38, 0.40), vec3<f32>(0.18, 0.76, 0.70), 0.32);
        outC = mix(outC, opAlb, max(opT, 0.88));
      } else {
        let subAlb = mix(vec3<f32>(0.46, 0.45, 0.43), cityColor, 0.08);
        let dtAlb = mix(vec3<f32>(0.24, 0.26, 0.31), cityColor, 0.14);
        outC = mix(outC, subAlb, subT * 0.52);
        if (isDt) {
          outC = mix(outC, dtAlb, max(coreT, 0.82) * 0.92);
        }
        if (bestDome > 0.08) {
          outC = mix(outC, vec3<f32>(0.52, 0.90, 1.0), clamp(bestDome * 0.22 + bestDomeRing * 0.72, 0.0, 0.80));
        }
      }
    }
    return outC;
  }
`);

/**
 * Evaluates Rural Solar Array (3), Extraction/Mine (2), and Agriculture (1) strictly below cities.
 * `env4`: (dT, moist, altNorm, atlasSlope)
 * `cfg4`: (pxFoot, popFactor, mineDensity, planetSeedF)
 * `mode4`: (displayLayerF, isLandCityOkF, _pad0, _pad1)
 * Returns `vec4(outRgb, encoded)` where `encoded = 0` (none), `1 + m` (agri), `2 + m` (mine), `4 + m` (solar).
 */
export const wgslEvalRuralOverlay = wgslFn(
  `
  fn evalRuralOverlay(
    biomeCol: vec3<f32>,
    p: vec3<f32>,
    env4: vec4<f32>,
    cfg4: vec4<f32>,
    mode4: vec4<f32>
  ) -> vec4<f32> {
    let dT = env4.x;
    let moist = env4.y;
    let altNorm = env4.z;
    let atlasSlope = env4.w;
    let pxFoot = cfg4.x;
    let popFactor = cfg4.y;
    let mineDensity = cfg4.z;
    let seedF = cfg4.w;
    let isBiomeLayer = mode4.x > 0.5 && mode4.x < 1.5;
    let isSatLayer = mode4.x < 0.5;
    let isLandOk = mode4.y > 0.5;

    let agriPopF = max(0.0, popFactor);
    let solarPopF = max(0.0, -popFactor);

    var mineScore: f32 = 0.0;
    if (mineDensity > 0.001) {
      let altBandM = smoothstep(0.02, 0.14, altNorm) * (1.0 - smoothstep(0.76, 0.94, altNorm));
      let slopeBandM = 1.0 - smoothstep(0.24, 0.42, atlasSlope * 2.2);
      let veinN = atlasFbm3D(p * 9.5 + vec3<f32>(6.1, 2.3, seedF * 0.023 + 4.7));
      mineScore = clamp(altBandM * slopeBandM * smoothstep(0.36, 0.68, veinN) * mineDensity, 0.0, 1.0);
    }

    var solarScore: f32 = 0.0;
    if (isLandOk && solarPopF > 0.001) {
      let sHeatW = smoothstep(2.0, 26.0, dT) * (0.65 + smoothstep(24.0, 62.0, dT) * 0.35);
      let sDryW = 1.0 - smoothstep(0.18, 0.72, moist) * 0.72;
      let sPatchN = atlasFbm3D(p * 8.2 + vec3<f32>(2.9, 5.1, seedF * 0.019 + 1.7));
      solarScore = clamp(sHeatW * sDryW * (0.30 + smoothstep(0.28, 0.64, sPatchN) * 0.70) * solarPopF, 0.0, 1.0);
    }

    var agriScore: f32 = 0.0;
    if (isLandOk && agriPopF > 0.001) {
      let tempBand = smoothstep(3.0, 13.0, dT) * (1.0 - smoothstep(36.0, 54.0, dT));
      let moistBand = smoothstep(0.15, 0.30, moist) * (1.0 - smoothstep(0.76, 0.94, moist));
      let patchN = atlasFbm3D(p * 7.5 + vec3<f32>(3.7, 1.9, seedF * 0.031 + 5.3));
      agriScore = clamp(tempBand * moistBand * (0.28 + smoothstep(0.30, 0.66, patchN) * 0.72) * agriPopF, 0.0, 1.0);
    }

    let isSolar = isLandOk && solarPopF > 0.01 && solarScore > 0.32 && solarScore >= mineScore;
    let isMine = !isSolar && mineScore > 0.32 && (mineScore >= agriScore || !isLandOk);
    let isAgri = !isSolar && !isMine && isLandOk && agriPopF > 0.01 && agriScore > 0.32;

    var outC = biomeCol;
    var enc: f32 = 0.0;
    if (isSolar) {
      let m = smoothstep(0.32, 0.64, solarScore);
      enc = 4.0 + m;
      if (isBiomeLayer) {
        outC = mix(outC, vec3<f32>(0.12, 0.23, 0.38), m * 0.90);
      } else if (isSatLayer) {
        let vorFade = 1.0 - smoothstep(0.005, 0.025, pxFoot);
        var sCell = vec3<f32>(0.07, 0.14, 0.25);
        if (vorFade > 0.01) {
          let vor = atlasVoronoi3D(p * 95.0 + vec3<f32>(seedF * 0.037, 2.1, 0.7));
          let sBase = mix(vec3<f32>(0.04, 0.07, 0.13), vec3<f32>(0.08, 0.16, 0.30), smoothstep(0.12, 0.85, vor.x));
          let sSlate = mix(sBase, vec3<f32>(0.11, 0.21, 0.36), smoothstep(0.58, 0.94, vor.z) * 0.55);
          sCell = mix(sCell, sSlate, vorFade);
          let busBorder = 1.0 - smoothstep(0.0, 0.11, vor.y);
          sCell = mix(sCell, vec3<f32>(0.24, 0.28, 0.34), busBorder * 0.38 * vorFade);
        }
        outC = mix(outC, sCell, m * 0.92);
      }
    } else if (isMine) {
      let m = smoothstep(0.32, 0.64, mineScore);
      enc = 2.0 + m;
      if (isBiomeLayer) {
        outC = mix(outC, vec3<f32>(0.61, 0.40, 0.27), m * 0.88);
      } else if (isSatLayer) {
        let vorFade = 1.0 - smoothstep(0.005, 0.025, pxFoot);
        var qCol = vec3<f32>(0.42, 0.31, 0.25);
        if (vorFade > 0.01) {
          let vor = atlasVoronoi3D(p * 85.0 + vec3<f32>(seedF * 0.029, 1.3, 0.0));
          let terr = abs(fract(vor.y * 5.0) - 0.5) * 2.0;
          let qBase = mix(vec3<f32>(0.30, 0.28, 0.27), vec3<f32>(0.54, 0.34, 0.22), smoothstep(0.18, 0.85, vor.x));
          qCol = mix(qBase, mix(vec3<f32>(0.21, 0.17, 0.15), qBase * 1.12, smoothstep(0.25, 0.78, terr)), vorFade * 0.85);
        }
        outC = mix(outC, qCol, m * 0.88);
      }
    } else if (isAgri) {
      let m = smoothstep(0.32, 0.64, agriScore);
      enc = 1.0 + m;
      if (isBiomeLayer) {
        outC = mix(outC, vec3<f32>(0.72, 0.66, 0.29), m * 0.88);
      } else if (isSatLayer) {
        let vorFade = 1.0 - smoothstep(0.005, 0.025, pxFoot);
        var fCol = vec3<f32>(0.55, 0.52, 0.26);
        if (vorFade > 0.01) {
          let vor = atlasVoronoi3D(p * 95.0 + vec3<f32>(seedF * 0.017, 0.0, 0.0));
          var fb = mix(vec3<f32>(0.54, 0.53, 0.24), vec3<f32>(0.68, 0.59, 0.27), smoothstep(0.15, 0.85, vor.x));
          fb = mix(fb, vec3<f32>(0.44, 0.50, 0.24), smoothstep(0.62, 0.92, vor.z) * 0.55);
          fb = mix(fb, vec3<f32>(0.55, 0.47, 0.30), (1.0 - smoothstep(0.05, 0.26, vor.x)) * 0.55);
          fb = mix(fCol, fb, vorFade);
          let softB = 1.0 - smoothstep(0.0, 0.14, vor.y);
          fCol = mix(fb, vec3<f32>(0.29, 0.35, 0.19), softB * 0.22 * vorFade);
        }
        outC = mix(outC, fCol, m * 0.86);
      }
    }
    return vec4<f32>(outC, enc);
  }
  `,
  [incOf(atlasFbm3DFn), incOf(atlasVoronoi3DFn)]
);

/**
 * Blends road albedo on Satellite/Biomes.
 */
export const wgslBlendRoadColor = wgslFn(`
  fn blendRoadColor(biomeCol: vec3<f32>, roadMask: f32, roadTypeF: f32, displayLayerF: f32) -> vec3<f32> {
    if (roadMask <= 0.02 || displayLayerF >= 1.5) {
      return biomeCol;
    }
    let rBioCol = mix(
      mix(vec3<f32>(0.92, 0.80, 0.44), vec3<f32>(0.28, 0.86, 0.90), step(2.5, roadTypeF)),
      vec3<f32>(0.68, 0.90, 1.0),
      step(3.5, roadTypeF) * (1.0 - step(4.5, roadTypeF))
    );
    let rSatCol = mix(
      vec3<f32>(0.76, 0.68, 0.46),
      mix(
        vec3<f32>(0.34, 0.56, 0.62),
        vec3<f32>(0.56, 0.78, 0.90),
        step(3.5, roadTypeF) * (1.0 - step(4.5, roadTypeF))
      ),
      step(2.5, roadTypeF)
    );
    let rCol = mix(rSatCol, rBioCol, step(0.5, displayLayerF));
    let rBlend = roadMask * mix(0.84, 0.45, step(4.5, roadTypeF));
    return mix(biomeCol, rCol, rBlend);
  }
`);

/**
 * Evaluates nightside emissive city, district, road, solar, mine, and rural lights.
 * `masks4`: (bestCore, bestSuburb, bestSpaceport, bestOceanPort)
 * `extra4`: (bestSpRing, bestDomeRing, roadMask, roadTypeF)
 * `cfg4`: (colonyIntensity, nightMask, planetSeedF, ruralEnc)
 */
export const wgslEvalNightLights = wgslFn(
  `
  fn evalNightLights(
    p: vec3<f32>,
    cityColor: vec3<f32>,
    masks4: vec4<f32>,
    extra4: vec4<f32>,
    cfg4: vec4<f32>
  ) -> vec3<f32> {
    let intensity = cfg4.x;
    let nightMask = cfg4.y;
    if (intensity <= 0.01 || nightMask <= 0.01) {
      return vec3<f32>(0.0);
    }
    let seedF = cfg4.z;
    let ruralEnc = cfg4.w;
    var glow = vec3<f32>(0.0);

    if (extra4.z > 0.04) {
      let rGlowCol = mix(
        mix(vec3<f32>(1.0, 0.78, 0.42), cityColor, 0.35),
        vec3<f32>(0.24, 0.90, 0.96),
        step(2.5, extra4.w)
      );
      let rGlowGain = mix(0.52, 0.30, step(4.5, extra4.w));
      glow = glow + rGlowCol * extra4.z * rGlowGain * intensity * nightMask;
    }

    if (masks4.z > 0.35) {
      glow = glow + vec3<f32>(0.55, 0.92, 1.0) * (0.95 + extra4.x * 0.85) * intensity * nightMask;
    } else if (masks4.w > 0.35) {
      glow = glow + vec3<f32>(0.28, 0.92, 0.82) * 0.95 * intensity * nightMask;
    } else if (masks4.x > 0.35) {
      glow = glow + cityColor * (0.85 + masks4.x * 0.70) * intensity * nightMask;
      glow = glow + vec3<f32>(0.35, 0.88, 1.0) * extra4.y * 0.45 * nightMask;
    } else if (masks4.y > 0.14) {
      let spA = atlasNoise3D(p * 210.0 + vec3<f32>(seedF * 0.17, 3.1, 7.3));
      let spB = atlasNoise3D(p * 460.0 + vec3<f32>(1.9, seedF * 0.23, 4.7));
      let speckle = smoothstep(0.42, 0.82, spA * 0.55 + spB * 0.45);
      let subGlow = smoothstep(0.14, 0.82, masks4.y) * speckle * 0.38;
      glow = glow + cityColor * subGlow * intensity * nightMask;
    } else if (ruralEnc > 4.05) {
      let solarMask = ruralEnc - 4.0;
      let s1 = atlasNoise3D(p * 160.0 + vec3<f32>(seedF * 0.15, 2.1, 6.7));
      let s2 = atlasNoise3D(p * 340.0 + vec3<f32>(5.3, seedF * 0.19, 1.9));
      let sp = smoothstep(0.70, 0.92, s1 * 0.54 + s2 * 0.46);
      let sGlowCol = mix(vec3<f32>(0.25, 0.82, 1.0), vec3<f32>(1.0, 0.78, 0.32), 0.25);
      glow = glow + sGlowCol * (sp * sp * 0.38) * solarMask * intensity * nightMask;
    } else if (ruralEnc > 2.05) {
      let mineMask = ruralEnc - 2.0;
      let m1 = atlasNoise3D(p * 165.0 + vec3<f32>(seedF * 0.13, 4.1, 2.3));
      let m2 = atlasNoise3D(p * 350.0 + vec3<f32>(3.1, seedF * 0.21, 6.5));
      let mp = smoothstep(0.68, 0.90, m1 * 0.52 + m2 * 0.48);
      glow = glow + vec3<f32>(1.0, 0.68, 0.34) * (mp * mp * 0.42) * mineMask * intensity * nightMask;
    } else if (ruralEnc > 1.05) {
      let agriMask = ruralEnc - 1.0;
      let r1 = atlasNoise3D(p * 145.0 + vec3<f32>(seedF * 0.11, 2.7, 5.1));
      let r2 = atlasNoise3D(p * 320.0 + vec3<f32>(4.3, seedF * 0.19, 8.2));
      let rp = smoothstep(0.74, 0.94, r1 * 0.55 + r2 * 0.45);
      let rCol = mix(vec3<f32>(1.0, 0.84, 0.52), cityColor, 0.35);
      glow = glow + rCol * (rp * rp * 0.22) * agriMask * intensity * nightMask;
    }
    return glow;
  }
  `,
  [incOf(atlasNoise3DFn)]
);

/**
 * Computes diagnostic layer ramps: 2=Topography, 3=Temperature, 4=Moisture.
 */
export const wgslEvalDiagLayer = wgslFn(
  `
  fn evalDiagLayer(raw: vec4<f32>, seaLevel: f32, hasOceanNow: f32, displayLayerF: f32) -> vec3<f32> {
    let elev = clamp(raw.r, 0.0, 1.0);
    let tempK = raw.g;
    let moist = clamp(raw.b, 0.0, 1.0);
    if (displayLayerF < 2.5) {
      let altNorm = clamp((elev - seaLevel) / max(0.01, 1.0 - seaLevel), 0.0, 1.0);
      let depthNorm = clamp((seaLevel - elev) / max(0.01, seaLevel), 0.0, 1.0);
      let oceanMid = mix(vec3<f32>(0.14, 0.56, 0.80), vec3<f32>(0.05, 0.24, 0.52), atlasSmootherstep(0.0, 0.52, depthNorm));
      let oceanRamp = mix(oceanMid, vec3<f32>(0.02, 0.06, 0.20), atlasSmootherstep(0.38, 1.0, depthNorm));
      var landRamp = mix(vec3<f32>(0.18, 0.52, 0.30), vec3<f32>(0.44, 0.64, 0.32), atlasSmootherstep(0.0, 0.28, altNorm));
      landRamp = mix(landRamp, vec3<f32>(0.76, 0.66, 0.38), atlasSmootherstep(0.20, 0.54, altNorm));
      landRamp = mix(landRamp, vec3<f32>(0.62, 0.42, 0.28), atlasSmootherstep(0.46, 0.78, altNorm));
      landRamp = mix(landRamp, vec3<f32>(0.95, 0.97, 0.99), atlasSmootherstep(0.70, 1.0, altNorm));
      let oceanMaskTopo = (1.0 - atlasSmootherstep(seaLevel - 0.008, seaLevel + 0.008, elev)) * hasOceanNow;
      return mix(landRamp, oceanRamp, oceanMaskTopo);
    } else if (displayLayerF < 3.5) {
      let t = clamp((tempK - 200.0) / 140.0, 0.0, 1.0);
      let cold = mix(vec3<f32>(0.08, 0.14, 0.56), vec3<f32>(0.18, 0.62, 0.92), smoothstep(0.0, 0.33, t));
      let mid = mix(cold, vec3<f32>(0.96, 0.80, 0.24), smoothstep(0.33, 0.66, t));
      return mix(mid, vec3<f32>(0.92, 0.18, 0.12), smoothstep(0.66, 1.0, t));
    }
    let mLow = mix(vec3<f32>(0.78, 0.58, 0.30), vec3<f32>(0.58, 0.52, 0.38), smoothstep(0.0, 0.35, moist));
    let mMid = mix(mLow, vec3<f32>(0.18, 0.66, 0.54), smoothstep(0.35, 0.70, moist));
    return mix(mMid, vec3<f32>(0.08, 0.36, 0.78), smoothstep(0.70, 1.0, moist));
  }
  `,
  [incOf(atlasSmootherstepFn)]
);

/**
 * Applies spherical Hex Tiles (bit 0) and Lat/Lon Graticule (bit 1) overlays.
 */
export const wgslApplyOverlays = wgslFn(`
  fn applyOverlays(rgb: vec3<f32>, baseUv: vec2<f32>, p: vec3<f32>, flagsF: f32) -> vec3<f32> {
    var outC = rgb;
    let flags = u32(max(0.0, flagsF) + 0.5);
    if ((flags & 1u) != 0u) {
      let q = (baseUv * 2.0 - vec2<f32>(1.0)) * 8.5;
      let r = vec2<f32>(1.0, 1.7320508);
      let h = r * 0.5;
      let a = (q - floor(q / r) * r) - h;
      let qb = q - h;
      let b = (qb - floor(qb / r) * r) - h;
      let gv = abs(select(b, a, dot(a, a) <= dot(b, b)));
      let hexDist = max(dot(gv, normalize(r)), gv.x);
      let edgeMask = smoothstep(0.455, 0.495, hexDist);
      outC = mix(outC, vec3<f32>(0.84, 0.91, 0.98), edgeMask * 0.34);
    }
    if ((flags & 2u) != 0u) {
      let latFrac = abs(fract(p.y * 3.0 + 0.5) - 0.5);
      let lonAng = abs(fract(p.x / max(0.15, length(vec2<f32>(p.x, p.z))) * 1.5 + 0.5) - 0.5);
      let latLine = 1.0 - smoothstep(0.008, 0.025, latFrac);
      let eqLine = 1.0 - smoothstep(0.006, 0.018, abs(p.y));
      let pmLine = (1.0 - smoothstep(0.006, 0.018, abs(p.x))) * step(0.0, p.z);
      let minor = max(latLine, 1.0 - smoothstep(0.008, 0.024, lonAng));
      outC = mix(outC, vec3<f32>(1.0), minor * 0.14);
      outC = mix(outC, vec3<f32>(0.22, 0.74, 0.97), max(eqLine, pmLine) * 0.42);
    }
    return outC;
  }
`);
