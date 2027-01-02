// Zook Astro — Layer 1: Anti-Moiré Super-Gaussian PBR Ground Surfels (WGSL)
//
// Concatenated after `terrainGroundCommon.wgsl`. Samples the planetary PBR `texture_2d_array`
// with rotated, noise-warped UVs and spacing-driven mip fade matching `wind-maple/meadow.js`.

@compute @workgroup_size(8, 8, 1)
fn cs_emit_terrain_surface_splats(@builtin(global_invocation_id) gid: vec3<u32>) {
  let ringIdx = gid.z;
  let sub = max(1u, se.counts.z);
  let gridPerAxis = 64u * sub;
  if (se.treeCfg.z == 0u || ringIdx >= se.treeCfg.w || ringIdx >= 6u || se.camMeta.w > 0.5 || gid.x >= gridPerAxis || gid.y >= gridPerAxis) { return; }
  let gx = gid.x / sub; let gz = gid.y / sub;
  if (ringIdx >= 1u && gx >= 17u && gx < 47u && gz >= 17u && gz < 47u) { return; }

  let rMeta = ringMeta[ringIdx];
  let cellSize = rMeta.originCellSkirt.z;
  let spacing = cellSize / f32(sub);
  let seed = u.planet.planetSeed;
  let h = tgHash3((gid.x * 73856093u) ^ (gid.y * 19349663u) ^ (ringIdx * 83492791u) ^ seed);
  let uCell = (f32(gid.x) + 0.5 + (h.x - 0.5) * 0.86) / f32(sub);
  let vCell = (f32(gid.y) + 0.5 + (h.y - 0.5) * 0.86) / f32(sub);
  var ringEdgeAlpha = 1.0;
  if (ringIdx == 5u) {
    let radN = length(vec2<f32>(uCell - 32.0, vCell - 32.0)) / 30.0;
    ringEdgeAlpha = 1.0 - smoothstep(0.48, 0.96, radN + (h.z - 0.5) * 0.16);
    if (ringEdgeAlpha < 0.02) { return; }
  }
  let eastM = (uCell - 32.0) * cellSize + rMeta.originCellSkirt.x;
  let northM = (vCell - 32.0) * cellSize + rMeta.originCellSkirt.y;
  let fx = uCell + 1.0; let fz = vCell + 1.0;
  let i00 = ringIdx * 4489u + clamp(u32(floor(fz)), 0u, 65u) * 67u + clamp(u32(floor(fx)), 0u, 65u);
  let tx = fract(fx); let tz = fract(fz);
  let s4 = mix(mix(bakedSamples[i00], bakedSamples[i00 + 1u], tx), mix(bakedSamples[i00 + 67u], bakedSamples[i00 + 68u], tx), tz);
  let lf = mix(mix(bakedLandforms[i00], bakedLandforms[i00 + 1u], tx), mix(bakedLandforms[i00 + 67u], bakedLandforms[i00 + 68u], tx), tz);
  let n4 = mix(mix(bakedNormals[i00], bakedNormals[i00 + 1u], tx), mix(bakedNormals[i00 + 67u], bakedNormals[i00 + 68u], tx), tz);
  let anchorPos = vec3<f32>(eastM, s4.w, -northM);
  let sight = anchorPos + u.tileRelCam.xyz;
  let camDist = length(sight);
  if (camDist > 6.0) {
    let clip = u.viewProj * vec4<f32>(sight, 1.0);
    if (clip.w <= 0.1 || abs(clip.x) > 1.38 * clip.w || abs(clip.y) > 1.38 * clip.w) { return; }
  }

  let elev = clamp(s4.x, 0.0, 1.0); let tempK = s4.y; let moist = clamp(s4.z, 0.0, 1.0);
  let seaLevel = u.planet.seaLevel; let freezingK = u.sunDir.w;
  let hasBio = se.camMeta.x; let isMolten = se.camMeta.z;
  let hasSea = se.camMeta.y > 0.5 && seaLevel > 0.001;
  let hasFreeze = step(1.0, freezingK) * (1.0 - isMolten);
  let altNorm = clamp((elev - seaLevel) / max(0.01, 1.0 - seaLevel), 0.0, 1.0);
  let trueGroundM = s4.w + (eastM * eastM + northM * northM) * (0.5 / max(u.anchorDir.w, 1000.0));
  let submerged = hasSea && trueGroundM < -0.1;
  if (submerged && u.cameraMeta.x >= 0.0) { return; }
  // Leave Reverse-Z clipmap asphalt roads, curbs & precast concrete plazas completely unoccluded
  let cityM = tgSampleCityMask(eastM, northM);
  if (max(cityM.r, cityM.g) > 0.10) { return; }

  let lp = u.east.xyz * eastM + u.north.xyz * northM + u.anchorDir.xyz * s4.w;
  let macroTone = noise3DPlanetCell(splitPlanetCell(u.anchorCell.xyz, u.anchorFrac.xyz, lp, 3u), seed + 6911u) - 0.5;
  let N = normalize(n4.xyz);
  let cliffMask = smootherstep(0.14, 0.52, clamp(n4.w, 0.0, 1.0));
  let dT = select(tempK - 273.15, tempK - freezingK, hasFreeze > 0.5);
  let heatBioW = 1.0 - smootherstep(52.0, 74.0, dT);
  let landSnow = tgSnowMask(altNorm, tempK, moist, freezingK, hasFreeze);
  let aridMask = 1.0 - smootherstep(0.10, 0.28, moist);
  let grassMask = smootherstep(0.24, 0.36, moist) * (1.0 - smootherstep(0.46, 0.58, moist)) * smootherstep(4.0, 12.0, dT) * (1.0 - smootherstep(0.32, 0.68, altNorm)) * hasBio * heatBioW;
  let forestMask = smootherstep(0.40, 0.54, moist) * smootherstep(1.0, 8.0, dT) * (1.0 - smootherstep(0.36, 0.74, altNorm)) * hasBio * heatBioW;
  let beachTopM = max(0.9, 3.8 + macroTone * 2.4);
  let beachMask = select(0.0, (1.0 - smootherstep(-0.25, beachTopM, trueGroundM)) * (1.0 - cliffMask * 0.82) * (1.0 - landSnow * 0.72), hasSea && isMolten < 0.5);
  let seaIceM = (1.0 - smootherstep(freezingK - 9.5, freezingK - 5.5, tempK)) * hasFreeze;
  let inWetZone = hasSea && isMolten < 0.5 && trueGroundM >= -0.05 && trueGroundM < 0.65;
  let wetShore = select(0.0, (1.0 - smoothstep(0.02, 0.65, trueGroundM)) * (1.0 - seaIceM), inWetZone);

  let forestCol = mix(mix(u.flora.rgb * vec3<f32>(0.62, 0.80, 0.88), u.flora.rgb * vec3<f32>(0.88, 1.06, 0.64), smootherstep(10.0, 18.0, dT)), u.flora.rgb * vec3<f32>(0.76, 1.12, 0.78), smootherstep(22.0, 30.0, dT));
  let grassCol = mix(u.landLow.rgb * vec3<f32>(0.96, 0.94, 0.64), u.flora.rgb * vec3<f32>(1.04, 1.02, 0.62), 0.58);
  let sandCol = mix(u.landLow.rgb * 1.02, vec3<f32>(0.64, 0.58, 0.44), 0.38);

  var col = mix(u.landLow.rgb, u.landLow.rgb * vec3<f32>(1.04, 0.94, 0.74), aridMask * (1.0 - landSnow));
  col = mix(col, mix(u.landLow.rgb, u.landHigh.rgb, 0.45), smootherstep(0.06, 0.42, altNorm));
  col = mix(col, u.landHigh.rgb, smootherstep(0.32, 0.74, altNorm));
  col = mix(col, grassCol, grassMask * (1.0 - landSnow) * (1.0 - cliffMask * 0.8));
  col = mix(col, forestCol, forestMask * (1.0 - landSnow) * (1.0 - cliffMask * 0.85));
  col = mix(col, sandCol, beachMask * 0.72);
  col = mix(col, u.ice.rgb, landSnow * (1.0 - cliffMask * 0.65));
  if (cliffMask > 0.05) {
    let strata = sin(trueGroundM * 0.24 + h.z * 3.0) * 0.5 + 0.5;
    let rock = mix(u.landLow.rgb * 0.62, u.landHigh.rgb * 0.88, strata);
    col = mix(col, mix(rock, mix(vec3<f32>(0.22, 0.56, 0.82), u.ice.rgb, strata), landSnow * 0.9), cliffMask * 0.85);
  }
  if (submerged) { col = mix(sandCol * 0.72, u.oceanDeep.rgb * 0.65, clamp(-trueGroundM / 60.0, 0.0, 1.0)); }

  if (camDist > 80.0 && forestMask > 0.2 && landSnow < 0.5) {
    let vCan = evalPlanetCellVoronoi3D(splitPlanetCell(u.anchorCell.xyz, u.anchorFrac.xyz, lp, 4u), seed + 22511u);
    col = mix(col, col * mix(vec3<f32>(0.84, 0.90, 0.94), vec3<f32>(1.10, 1.02, 0.88), smoothstep(0.46, 0.92, vCan.y) * 0.65) * mix(0.52, 1.12, smoothstep(0.0, 0.24, vCan.w) * (1.0 - smoothstep(0.18, 0.62, vCan.x) * 0.45)), forestMask * smoothstep(80.0, 440.0, camDist) * 0.76);
  }
  let mesoTone = noise3DPlanetCell(splitPlanetCell(u.anchorCell.xyz, u.anchorFrac.xyz, lp, 1u), seed + 7001u) - 0.5;
  let fineGrain = noise3DPlanetCell(splitPlanetCell(u.anchorCell.xyz, u.anchorFrac.xyz, lp, 0u), seed + 7103u) - 0.5;
  let soilTint = mix(vec3<f32>(0.82, 0.86, 0.94), vec3<f32>(1.16, 1.04, 0.88), clamp(0.5 + macroTone * 1.05, 0.0, 1.0));
  col = col * soilTint * (1.0 + (h.z - 0.5) * 0.06) * (1.0 + mesoTone * 0.18 + fineGrain * 0.10);

  // Purely radial PBR fade & mip eliminate 90° clipmap ring border cutoffs in Overview mode
  let pbrFade = 1.0 - smoothstep(26.0, 118.0, camDist);
  let rockLayer = tgSelectRockLayer(u.landLow.rgb, u.landHigh.rgb, isMolten, tempK, freezingK, hasFreeze, f32(u.planet.tectonicMode));
  let pbrMip = clamp(log2(max(1.0, camDist * 0.16)), 0.0, 6.0);
  let pbrS = tgSampleGroundPbr(vec2<f32>(eastM, northM), pbrMip, aridMask, grassMask, forestMask, cliffMask, landSnow, beachMask, rockLayer);
  let pbrLin = pow(max(pbrS.rgb, vec3<f32>(0.002)), vec3<f32>(2.2));
  let pbrLuma = max(0.02, dot(pbrLin, vec3<f32>(0.2126, 0.7152, 0.0722)));
  let pbrChroma = clamp(pbrLin / pbrLuma, vec3<f32>(0.72), vec3<f32>(1.32));
  let pbrContrast = mix(0.46, 1.04, clamp((pbrLuma - 0.08) / 0.44, 0.0, 1.0));
  col = clamp(col * mix(vec3<f32>(1.0), pbrChroma * pbrContrast, pbrFade * 0.84), vec3<f32>(0.015), vec3<f32>(0.96));
  col = pow(max(col, vec3<f32>(0.001)), vec3<f32>(1.32));
  if (wetShore > 0.005) { col = col * (1.0 - wetShore * 0.26); }

  let L = normalize(u.sunDir.xyz); let V = normalize(-sight);
  let dayFactor = smoothstep(-0.14, 0.28, L.y); let sunVis = smoothstep(-0.06, 0.14, L.y); let atmo = clamp(u.cameraMeta.y, 0.0, 1.0);
  let starTint = mix(vec3<f32>(1.0), u.starColor.rgb, 0.34);
  let skyAmbient = mix(vec3<f32>(0.026, 0.036, 0.058), mix(u.skyHorizon.rgb, u.atmo.rgb, 0.38), dayFactor * atmo);
  let canopyShad = tgSampleCanopyShadow(eastM, northM, 0.0);
  let horizonShad = tgEvalHorizonShadow(eastM, northM, s4.w, L);
  let csmGround = envEvalCsmShadow(sight, camDist, N, L);
  let totalShad = tgCloudShadowFactor(eastM, northM, se.env.y, wfResolveWindDir(vec2<f32>(u.ice.w, u.atmo.w), seed), se.env.x, camDist) * min(canopyShad, mix(canopyShad, csmGround, 0.85)) * horizonShad;
  let ndl = max(0.0, dot(N, L)) * totalShad;
  let spec = pow(max(0.0, dot(N, normalize(L + V))), mix(14.0, 48.0, max(wetShore * 0.55, landSnow * 0.40))) * mix(0.04, 0.22, max(wetShore * 0.55, landSnow * 0.42)) * ndl * sunVis;
  let wetFresnel = pow(1.0 - max(0.0, dot(N, V)), 4.0) * wetShore * 0.06;
  let ao = clamp((0.76 + (1.0 - cliffMask) * 0.18 + fineGrain * 0.14) * mix(1.0, pbrS.a, pbrFade * 0.78), 0.36, 1.04);
  let aurNd = max(0.0, dot(N, u.auroraDir.xyz));
  let aurTop = u.auroraLight.rgb * (0.32 + 0.68 * aurNd) * (0.28 + 0.72 * canopyShad);
  let aurRim = u.auroraLight.rgb * pow(1.0 - max(0.0, dot(N, V)), 3.2) * smoothstep(-0.1, 0.7, dot(N, u.auroraDir.xyz)) * (0.18 + landSnow * 0.55 + wetShore * 0.65) * 0.32 * canopyShad;
  let iblAmb = mix(skyAmbient * (0.24 + 0.22 * max(0.0, N.y)), envEvalSHDiffuse(N) * 0.70, clamp(envU.iblMeta.x, 0.0, 1.0)) * (0.34 + 0.66 * canopyShad);
  let iblSpec = envSampleSpecularIbl(reflect(-V, N), select(0.58, 0.14, wetShore > 0.15)) * wetFresnel * 1.15;
  let secG = envEvalSecondaryLights(N, V, select(0.68, 0.18, wetShore > 0.15), mix(0.06, 0.24, wetShore), 0.0, canopyShad);
  var lit = col * ao * (iblAmb + aurTop + secG.diff + starTint * (ndl * 1.18 * sunVis * envSunTransmittance() + 0.012 * dayFactor)) + starTint * spec + secG.spec + skyAmbient * wetFresnel + iblSpec + aurRim;
  if (lf.x > 0.05) { lit = mix(lit, vec3<f32>(4.2, 1.15, 0.18), clamp(lf.x, 0.0, 1.0)); }
  lit = tgApplyHdrFog(lit / (vec3<f32>(1.0) + lit * 0.32), camDist, dayFactor, atmo);

  let slot = atomicAdd(&emittedCount, 1u);
  if (slot >= se.counts.x) { return; }

  let T0 = normalize(cross(select(vec3<f32>(1.0, 0.0, 0.0), vec3<f32>(0.0, 0.0, 1.0), abs(N.x) > 0.8), N));
  let B0 = normalize(cross(T0, N));
  let ang = h.z * 6.2831853; let ca = cos(ang); let sa = sin(ang);
  let q = tgQuatFromBasis(T0 * ca + B0 * sa, N, B0 * ca - T0 * sa);
  let sizeMul = mix(1.0, clamp(se.env.z, 0.5, 1.8), 0.40);
  let radJitter = 0.94 + h.x * 0.16; let aspect = 0.88 + h.y * 0.24;
  let radXZ = spacing * 1.18 * radJitter * sizeMul * min(2.25, 1.0 / max(0.38, N.y));
  let radY = max(0.04, spacing * 0.16 * sizeMul);
  let sortBias = -min(spacing * 2.2 + 0.5, 40.0);
  tgWriteSplat(slot, anchorPos, 0.08, vec3<f32>(radXZ * aspect, radY, radXZ / sqrt(aspect)), ringEdgeAlpha, q, lit, sortBias);
}
