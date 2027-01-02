// Zook Astro — Layer 2: `#storm-meadow` Grass, PBR Pebbles & Micro-Litter Splats (WGSL)
//
// Concatenated after `terrainGroundCommon.wgsl`. Emits:
//   - Bare-world / alpine / desert micro-pebbles, scree & sand ripples tinted by real rock PBR.
//   - Near-field fallen leaves, dry twigs, pine needles & shale chips (`meadow.js`-style).
//   - Wild, color-varied multi-segment grass blades with circular arc wind bend, root-to-tip AO,
//     deep canopy shadow pools, linear-HDR tonemap shoulder, and aurora top/backlit illumination.

@compute @workgroup_size(64, 1, 1)
fn cs_emit_grass_splats(@builtin(global_invocation_id) gid: vec3<u32>) {
  let tid = gid.y * 2097152u + gid.x;
  let totalBlades = se.counts.w;
  let grassCap = select(se.counts.x, min(se.counts.x, se.extraCounts.z), se.extraCounts.z > 0u);
  let camAlt = max(0.0, u.cameraMeta.x);
  if (camAlt > 220.0 || tid >= totalBlades || totalBlades == 0u || se.camMeta.w > 0.5 || atomicLoad(&emittedCount) >= grassCap) { return; }
  let altGrassFade = 1.0 - smoothstep(95.0, 210.0, camAlt);

  let rawFwd = unpack2x16float(se.extraCounts.w);
  let fwdLen = length(rawFwd);
  let camFwdEN = select(vec2<f32>(0.0), rawFwd / fwdLen, fwdLen > 0.05);

  let bucket10 = tid % 10u; let grp = tid / 10u;
  var bandId: u32 = 3u; var localIdx: u32 = 0u; var bandN: u32 = max(1u, totalBlades / 10u); var rMax: f32 = 380.0;
  if (bucket10 < 4u) { bandId = 0u; localIdx = grp * 4u + bucket10; bandN = max(1u, (totalBlades / 10u) * 4u); rMax = 26.0; }
  else if (bucket10 < 7u) { bandId = 1u; localIdx = grp * 3u + (bucket10 - 4u); bandN = max(1u, (totalBlades / 10u) * 3u); rMax = 74.0; }
  else if (bucket10 < 9u) { bandId = 2u; localIdx = grp * 2u + (bucket10 - 7u); bandN = max(1u, (totalBlades / 10u) * 2u); rMax = 175.0; }
  else { localIdx = grp; }

  let sideG = max(4u, u32(floor(sqrt(f32(bandN)))));
  if (localIdx >= sideG * sideG) { return; }
  let stepM = (rMax * 2.02) / f32(sideG);
  let camEN = vec2<f32>(-u.tileRelCam.x, u.tileRelCam.z);
  let centerEN = camEN + camFwdEN * (rMax * 0.56);
  let halfG = i32(sideG / 2u);
  let ix = i32(floor(centerEN.x / stepM)) - halfG + i32(localIdx % sideG);
  let iz = i32(floor(centerEN.y / stepM)) - halfG + i32(localIdx / sideG);

  let cellSeed = (bitcast<u32>(ix) * 73856093u) ^ (bitcast<u32>(iz) * 19349663u) ^ (bandId * 83492791u) ^ u.planet.planetSeed;
  let h = tgHash3(cellSeed + 19u); let hExtra = tgHash3(cellSeed + 997u);
  let eastM = (f32(ix) + 0.08 + h.x * 0.84) * stepM;
  let northM = (f32(iz) + 0.08 + h.y * 0.84) * stepM;
  let posEN = vec2<f32>(eastM, northM);
  let distFromCenter = length(posEN - centerEN);
  if (distFromCenter > rMax) { return; }

  if (bandId == 0u && distFromCenter > 15.0 && hExtra.z > 1.0 - smoothstep(15.0, 26.0, distFromCenter)) { return; }
  if (bandId == 1u) {
    let keep1 = smoothstep(14.0, 25.0, length(posEN - (camEN + camFwdEN * (26.0 * 0.56)))) * (1.0 - smoothstep(48.0, 74.0, distFromCenter));
    if (keep1 <= 0.001 || hExtra.z > keep1) { return; }
  }
  if (bandId == 2u) {
    let keep2 = smoothstep(44.0, 70.0, length(posEN - (camEN + camFwdEN * (74.0 * 0.56)))) * (1.0 - smoothstep(125.0, 175.0, distFromCenter));
    if (keep2 <= 0.001 || hExtra.z > keep2) { return; }
  }
  if (bandId == 3u) {
    let keep3 = smoothstep(115.0, 168.0, length(posEN - (camEN + camFwdEN * (175.0 * 0.56)))) * (1.0 - smoothstep(240.0, 380.0, distFromCenter));
    if (keep3 <= 0.001 || hExtra.z > keep3) { return; }
  }

  let maxRingCheck = select(6u, min(6u, se.treeCfg.w), se.treeCfg.w > 0u);
  var foundRing: i32 = -1; var fuv = vec2<f32>(0.0);
  for (var rIdx: u32 = 0u; rIdx < maxRingCheck; rIdx = rIdx + 1u) {
    let rm = ringMeta[rIdx]; let cs = rm.originCellSkirt.z;
    let dx = eastM - rm.originCellSkirt.x; let dz = northM - rm.originCellSkirt.y;
    if (abs(dx) <= 31.0 * cs && abs(dz) <= 31.0 * cs) { foundRing = i32(rIdx); fuv = vec2<f32>(dx / cs + 33.0, dz / cs + 33.0); break; }
  }
  if (foundRing < 0) { return; }

  let i00 = u32(foundRing) * 4489u + clamp(u32(floor(fuv.y)), 0u, 65u) * 67u + clamp(u32(floor(fuv.x)), 0u, 65u);
  let tx = fract(fuv.x); let tz = fract(fuv.y);
  let s4 = mix(mix(bakedSamples[i00], bakedSamples[i00 + 1u], tx), mix(bakedSamples[i00 + 67u], bakedSamples[i00 + 68u], tx), tz);
  let lf = mix(mix(bakedLandforms[i00], bakedLandforms[i00 + 1u], tx), mix(bakedLandforms[i00 + 67u], bakedLandforms[i00 + 68u], tx), tz);
  let n4 = mix(mix(bakedNormals[i00], bakedNormals[i00 + 1u], tx), mix(bakedNormals[i00 + 67u], bakedNormals[i00 + 68u], tx), tz);

  let anchorPos = vec3<f32>(eastM, s4.w, -northM);
  let sight = anchorPos + u.tileRelCam.xyz;
  let camDist = length(sight);
  if (camDist > 420.0) { return; }
  if (camDist > 2.2) {
    let clip = u.viewProj * vec4<f32>(sight, 1.0);
    if (clip.w <= 0.05 || abs(clip.x) > 1.26 * clip.w || abs(clip.y) > 1.26 * clip.w) { return; }
  }

  let elev = clamp(s4.x, 0.0, 1.0); let tempK = s4.y; let moist = clamp(s4.z, 0.0, 1.0);
  let seaLevel = u.planet.seaLevel; let freezingK = u.sunDir.w;
  let hasBio = se.camMeta.x; let isMolten = se.camMeta.z;
  let hasSea = se.camMeta.y > 0.5 && seaLevel > 0.001;
  let hasFreeze = step(1.0, freezingK) * (1.0 - isMolten);
  let altNorm = clamp((elev - seaLevel) / max(0.01, 1.0 - seaLevel), 0.0, 1.0);
  let trueGroundM = s4.w + (eastM * eastM + northM * northM) * (0.5 / max(u.anchorDir.w, 1000.0));
  let allowIntertidal = se.bioFlags.x > 0.5 && hasSea && isMolten < 0.5;
  if (hasSea && trueGroundM < select(0.08, 0.04, allowIntertidal)) { return; }
  // Zero grass/pebbles growing through asphalt roads, curbs, downtown plazas, or spaceport pads
  let cityM = tgSampleCityMask(eastM, northM);
  if (cityM.r > 0.06 || cityM.g > 0.18) { return; }
  let isSuburbYard = cityM.b > 0.15;
  if (isSuburbYard && hExtra.y > 0.50) { return; }

  let N = normalize(n4.xyz); let slope = clamp(n4.w, 0.0, 1.0);
  let dT = select(tempK - 273.15, tempK - freezingK, hasFreeze > 0.5);
  let landSnow = tgSnowMask(altNorm, tempK, moist, freezingK, hasFreeze);
  let seaIceMask = (1.0 - smootherstep(freezingK - 9.5, freezingK - 5.5, tempK)) * hasFreeze;
  let vegW = smootherstep(0.15, 0.32, moist) * smootherstep(1.5, 9.5, dT) * (1.0 - smootherstep(0.36, 0.70, altNorm)) * (1.0 - smootherstep(52.0, 74.0, dT)) * (1.0 - smoothstep(0.22, 0.42, slope)) * (1.0 - smootherstep(0.16, 0.34, landSnow)) * hasBio * (1.0 - isMolten);

  let L = normalize(u.sunDir.xyz); let viewDir = normalize(sight);
  let dayFactor = smoothstep(-0.14, 0.28, L.y); let sunVis = smoothstep(-0.06, 0.14, L.y); let atmo = clamp(u.cameraMeta.y, 0.0, 1.0);
  let starTint = mix(vec3<f32>(1.0), u.starColor.rgb, 0.34);
  let skyAmbient = mix(vec3<f32>(0.026, 0.036, 0.058), mix(u.skyHorizon.rgb, u.atmo.rgb, 0.38), dayFactor * atmo);
  let pSeed = u.planet.planetSeed;
  let windDir = wfResolveWindDir(vec2<f32>(u.ice.w, u.atmo.w), pSeed); let timeSec = se.env.y;
  let cloudShad = tgCloudShadowFactor(eastM, northM, timeSec, windDir, se.env.x, camDist);
  let aaFloor = camDist * max(max(se.windMeta.y, 0.0006) * 0.24, 0.00018);
  let sizeMul = clamp(se.env.z, 0.6, 1.6);
  let T = normalize(cross(select(vec3<f32>(1.0, 0.0, 0.0), vec3<f32>(0.0, 0.0, 1.0), abs(N.x) > 0.8), N));
  let B = normalize(cross(T, N));

  // ── Terrestrial Microbial & Intertidal Wet-Shoreline Algal Mat / Biofilm Splats ──
  let microbialEligible = se.bioFlags.y > 0.5 && isMolten < 0.5 && landSnow < 0.22 && lf.x <= 0.06
    && slope < 0.42 && altNorm < 0.58 && dT > 1.5 && dT < 74.0 && moist >= 0.16;
  let intertidalEligible = allowIntertidal && trueGroundM >= 0.04 && trueGroundM < 2.2 && slope < 0.48
    && seaIceMask < 0.40 && (freezingK <= 1.0 || tempK > freezingK + 12.0) && lf.x <= 0.06;
  if ((microbialEligible || intertidalEligible) && camDist < 95.0) {
    let mpA = smField(posEN * smCellsPer(4.2)).r;
    let mpB = smField(posEN * smCellsPer(1.1) + vec2<f32>(0.31, 0.73)).g;
    let shoreEnv = select(0.0, 1.0 - smoothstep(0.55, 2.2, trueGroundM), intertidalEligible);
    let micEnv = select(0.0, smootherstep(0.16, 0.36, moist) * (1.0 - smoothstep(0.42, 0.58, altNorm)), microbialEligible);
    let matCov = smoothstep(0.28, 0.76, mpA * 0.58 + mpB * 0.42) * max(shoreEnv * 0.92, micEnv * 0.84);
    if (matCov > 0.18 && hExtra.y < matCov) {
      let emitTuft = bandId == 0u && camDist < 24.0 && matCov > 0.48 && h.z > 0.45;
      let mSlot = atomicAdd(&emittedCount, select(1u, 2u, emitTuft));
      if (mSlot >= grassCap) { return; }
      let fPig = clamp(u.flora.rgb, vec3<f32>(0.02), vec3<f32>(0.88));
      let mYaw = h.x * 6.2831853;
      let mSide = normalize(T * cos(mYaw) + B * sin(mYaw));
      let qMat = tgQuatFromBasis(normalize(cross(N, mSide)), N, mSide);
      let dBoostM = 1.0 + smoothstep(14.0, 72.0, camDist) * 1.9;
      let mRad = clamp(mix(0.08, 0.28, h.z * 0.65 + matCov * 0.35), 0.08, 0.28) * sizeMul * dBoostM;
      let mH = clamp(mix(0.015, 0.055, matCov * 0.6 + h.y * 0.4), 0.015, 0.055) * sizeMul;
      let mCol = clamp(mix(fPig * 0.62, fPig * vec3<f32>(1.12, 1.06, 0.84), h.y * 0.55 + matCov * 0.45), vec3<f32>(0.015), vec3<f32>(0.88));
      let cShadM = tgSampleCanopyShadow(eastM, northM, 0.04) * envEvalCsmShadow(sight, camDist, N, L) * tgEvalHorizonShadow(eastM, northM, s4.w, L);
      let totalShadM = cloudShad * cShadM;
      let ndlM = max(0.0, dot(N, L)) * totalShadM;
      let wetSpecM = pow(max(0.0, dot(N, normalize(L - viewDir))), 30.0) * select(0.28, 0.52, intertidalEligible) * ndlM * sunVis;
      let aurM = u.auroraLight.rgb * (0.35 + 0.65 * max(0.0, dot(N, u.auroraDir.xyz))) * (0.30 + 0.70 * totalShadM);
      var litM = mCol * (skyAmbient * 0.45 + aurM + starTint * (ndlM * 1.14 * sunVis + 0.04 * dayFactor)) + starTint * wetSpecM;
      litM = litM / (vec3<f32>(1.0) + litM * 0.34);
      let mFade = 1.0 - smoothstep(68.0, 95.0, camDist);
      tgWriteSplat(mSlot, anchorPos + N * (mH * 0.38), 0.26, vec3<f32>(max(mRad * (1.1 + hExtra.x * 0.4), aaFloor * 1.2), max(mH, aaFloor * 0.55), max(mRad * (0.8 + h.y * 0.3), aaFloor)), clamp(0.92 * mFade, 0.0, 0.94), qMat, tgApplyHdrFog(litM, camDist, dayFactor, atmo), 0.0);
      if (emitTuft && mSlot + 1u < grassCap) {
        let tH = mix(0.025, 0.06, h.z) * sizeMul;
        let tRad = max(mRad * 0.46, aaFloor * 0.9);
        let tCol = clamp(fPig * vec3<f32>(1.14, 1.06, 0.88), vec3<f32>(0.02), vec3<f32>(0.90));
        var litT = tCol * (skyAmbient * 0.52 + aurM + starTint * (ndlM * 1.20 * sunVis + 0.06 * dayFactor));
        litT = litT / (vec3<f32>(1.0) + litT * 0.34);
        tgWriteSplat(mSlot + 1u, anchorPos + N * (mH + tH * 0.45), 0.22, vec3<f32>(tRad, tH, tRad * 0.84), clamp(0.88 * (1.0 - smoothstep(16.0, 24.0, camDist)), 0.0, 0.92), qMat, tgApplyHdrFog(litT, camDist, dayFactor, atmo), 0.0);
      }
      return;
    }
  }

  // ── Bare-World / Desert / Alpine / Volcanic Micro-Pebble, Scree & Sand-Ripple Redirect ──
  if (hasBio < 0.5 || isMolten > 0.5 || vegW < 0.10 || slope > 0.42 || landSnow > 0.24 || lf.x > 0.06) {
    if (camDist > 220.0 || hExtra.y > select(select(select(0.92, 0.62, bandId == 1u), 0.36, bandId == 2u), 0.24, bandId == 3u)) { return; }
    let aridMask = 1.0 - smootherstep(0.10, 0.28, moist);
    let isSandRipple = aridMask > 0.48 && slope < 0.22 && landSnow < 0.25 && isMolten < 0.5 && atmo > 0.04 && hExtra.x < 0.56;
    let isIceShard = landSnow > 0.48;
    let isVolcanic = isMolten > 0.5 || lf.x > 0.06;

    let yawR = select(h.x * 6.2831853, atan2(-windDir.x, windDir.y) + (h.x - 0.5) * 0.35, isSandRipple);
    let tiltA = select((h.y - 0.5) * 0.95, (h.y - 0.5) * 0.16, isSandRipple);
    let rawSide = normalize(T * cos(yawR) + B * sin(yawR));
    let upR = normalize(N + rawSide * sin(tiltA));
    let fwdR = normalize(cross(upR, rawSide));
    let qRock = tgQuatFromBasis(fwdR, upR, normalize(cross(fwdR, upR)));

    let distBoost = 1.0 + smoothstep(14.0, 195.0, camDist) * 2.8;
    let pRad = mix(0.015, 0.095, pow(h.z, 2.3)) * sizeMul * mix(1.0, 1.85, smoothstep(0.18, 0.55, slope)) * distBoost;
    var scRock = vec3<f32>(max(pRad * (0.95 + hExtra.x * 0.65), aaFloor * 1.1), max(pRad * (0.38 + h.y * 0.36), aaFloor * 0.72), max(pRad * (0.68 + hExtra.z * 0.48), aaFloor * 0.92));
    var shapeR: f32 = 0.34;
    if (isSandRipple) { scRock = vec3<f32>(max(0.16 * distBoost * sizeMul, aaFloor * 1.2), max(0.024 * sizeMul, aaFloor * 0.6), max(0.042 * distBoost * sizeMul, aaFloor * 0.8)); shapeR = 0.28; }

    let pebbleRockLayer = tgSelectRockLayer(u.landLow.rgb, u.landHigh.rgb, isMolten, tempK, freezingK, hasFreeze, f32(u.planet.tectonicMode));
    let rMip = clamp(log2(max(1.0, camDist * 0.20)), 0.0, 7.0);
    let rPhoto = textureSampleLevel(pbrAlbedoTex, pbrSampler, vec2<f32>(eastM * 0.7, northM * 0.7), pebbleRockLayer, rMip);
    let rMean = textureSampleLevel(pbrAlbedoTex, pbrSampler, vec2<f32>(0.5), pebbleRockLayer, 8.0);
    let rNorm = clamp(pow(max(rPhoto.rgb, vec3<f32>(0.004)), vec3<f32>(2.2)) / max(pow(max(rMean.rgb, vec3<f32>(0.015)), vec3<f32>(2.2)), vec3<f32>(0.015)), vec3<f32>(0.56), vec3<f32>(1.56));
    var rCol = mix(u.landLow.rgb * 0.66, u.landHigh.rgb * 0.96, mix(altNorm, sin(trueGroundM * 0.32 + h.z * 4.5) * 0.5 + 0.5, 0.45));
    if (isSandRipple) { rCol = mix(u.landLow.rgb * 1.16, vec3<f32>(0.82, 0.74, 0.56), 0.48) * (0.92 + h.z * 0.16); }
    else if (isIceShard) { rCol = mix(u.ice.rgb * 0.92, vec3<f32>(0.76, 0.90, 1.05), h.x * 0.55); }
    else if (isVolcanic) { rCol = mix(vec3<f32>(0.09, 0.08, 0.09), vec3<f32>(0.22, 0.19, 0.17), h.z); }
    else { rCol = pow(max(rCol, vec3<f32>(0.001)), vec3<f32>(1.32)) * rNorm * mix(0.68, 1.32, hExtra.x) * mix(vec3<f32>(0.86, 0.90, 0.96), vec3<f32>(1.12, 1.02, 0.88), h.y); }

    let totalShad = cloudShad * tgSampleCanopyShadow(eastM, northM, 0.05);
    let ndl = max(0.0, dot(upR, L)) * totalShad;
    let glint = pow(max(0.0, dot(upR, normalize(L - viewDir))), select(46.0, 22.0, isIceShard)) * select(select(0.45, 1.65, hExtra.z > 0.84), 1.35, isIceShard) * ndl * sunVis;
    let microAO = clamp((0.36 + 0.56 * h.z + 0.14 * max(0.0, upR.y)) * clamp(rPhoto.a / max(rMean.a, 0.25), 0.55, 1.15), 0.28, 1.05);
    let aurR = u.auroraLight.rgb * (0.35 + 0.65 * max(0.0, dot(upR, u.auroraDir.xyz))) * (0.30 + 0.70 * totalShad);
    let aurRimR = u.auroraLight.rgb * pow(1.0 - max(0.0, dot(upR, -viewDir)), 3.0) * select(0.14, 0.38, isIceShard) * totalShad;
    var litR = rCol * microAO * (skyAmbient * (0.22 + 0.26 * max(0.0, upR.y)) + aurR + starTint * (ndl * 1.22 * sunVis + 0.012 * dayFactor)) + starTint * glint + aurRimR;
    if (lf.x > 0.06) { litR = litR + vec3<f32>(4.4, 1.18, 0.16) * clamp(lf.x * 1.35, 0.0, 1.0) * smoothstep(0.35, 0.92, h.x); }

    let pSlot = atomicAdd(&emittedCount, 1u);
    if (pSlot >= grassCap) { return; }
    let pebbleFade = (1.0 - smoothstep(125.0, 220.0, camDist + (h.z - 0.5) * 36.0)) * altGrassFade;
    tgWriteSplat(pSlot, anchorPos + N * (scRock.y * 0.65), shapeR, scRock, clamp(0.96 * pebbleFade, 0.0, 1.0), qRock, tgApplyHdrFog(litR, camDist, dayFactor, atmo), 0.0);
    return;
  }

  // ── Faithful `#storm-meadow` Grass + Near-Field Fallen Micro-Litter (`meadow.js`) ──
  let barePatch = smField(posEN * smCellsPer(3.6)).a;
  if (hExtra.y > clamp(vegW * (0.94 + barePatch * 0.42), 0.0, 1.0)) { return; }
  let isTundra = dT < 11.0; let isTropical = !isTundra && dT >= 25.0 && moist >= 0.48;
  let isSavanna = !isTundra && !isTropical && dT >= 15.0 && moist < 0.44;
  let windStr = clamp(se.windMeta.x, 0.0, 1.8);
  let windPerp = vec2<f32>(-windDir.y, windDir.x);

  // Exact `meadow.js` noise layers: 5.8 m patch, 0.81 m / 0.20 m tuft, 0.75 m lean
  let patchN = smField(posEN * smCellsPer(5.8)).r * 2.0 - 1.0;
  let tuftN = (smField(posEN * smCellsPer(0.81)).g * 0.54 + smField(posEN * smCellsPer(0.20)).b * 0.46) * 2.0 - 1.0;
  let nLean = smField(posEN * smCellsPer(0.75)).rg * 2.0 - 1.0;
  let dryN1 = smField(posEN * smCellsPer(11.6) + vec2<f32>(0.19, 0.41)).r * 2.0 - 1.0;
  let dryN2 = smField(vec2<f32>(posEN.x * 0.28 - posEN.y * 0.13, posEN.y * 0.35 + posEN.x * 0.14) * smCellsPer(1.0)).g * 2.0 - 1.0;

  let bLenMul = select(select(select(1.0, 1.32, isSavanna), 1.15, isTropical), 0.58, isTundra);
  let bWidMul = select(select(1.0, 1.38, isTropical), 0.90, isTundra);
  let grassSize = mix(1.0, sizeMul, 0.42);
  let suburbTrim = select(1.0, 0.42, isSuburbYard);
  let bladeLen = max(0.08, (0.38 + 0.065 * patchN + 0.096 * tuftN) * mix(0.60, 1.32, h.z) * bLenMul * grassSize * suburbTrim);
  let single = min(1.0, 12.0 / max(camDist, 1.0));
  let baseW = mix(0.0019, 0.0038, hExtra.x) * pow(max(camDist, 7.0) / 7.0, 0.72) * bWidMul * grassSize;
  let parts: u32 = select(1u, 2u, tgHash1(cellSeed + 4391u) < (bladeLen + 0.27) * single);

  let turn = h.x * 6.2831853; let restLean = mix(0.05, 0.56, h.y);
  let ldx = restLean * cos(turn) + 0.23 * nLean.x - 0.34 * windDir.x * clamp(windStr, 0.0, 1.0);
  let ldz = restLean * sin(turn) + 0.27 * nLean.y - 0.34 * windDir.y * clamp(windStr, 0.0, 1.0);
  let bladeAxis = normalize(vec3<f32>(ldx, 1.0, -ldz));
  let roll = hExtra.z * 3.14159265;
  let bRef = normalize(cross(select(vec3<f32>(0.0, 0.0, 1.0), vec3<f32>(1.0, 0.0, 0.0), abs(bladeAxis.z) > 0.9), bladeAxis));
  let restSide = normalize(bRef * cos(roll) + cross(bladeAxis, bRef) * sin(roll));
  let restQuat = tgQuatFromBasis(bladeAxis, restSide, normalize(cross(bladeAxis, restSide)));

  // Pure pigment-relative meadow palette derived strictly from `u.flora.rgb`
  let f = clamp(u.flora.rgb, vec3<f32>(0.02), vec3<f32>(0.90));
  var lushC = f * 0.64;
  var oliveC = mix(f * vec3<f32>(0.88, 0.84, 0.66), u.landLow.rgb * 0.56, 0.28);
  var strawC = mix(f * vec3<f32>(1.04, 0.92, 0.74), u.landLow.rgb * vec3<f32>(0.86, 0.78, 0.58), 0.55);
  let tipBioGlow = vec3<f32>(0.0);
  if (isTundra) {
    lushC = mix(f * 0.62, u.ice.rgb * 0.34, 0.25);
    oliveC = mix(oliveC, u.ice.rgb * 0.42, 0.30);
    strawC = mix(strawC, u.ice.rgb * 0.68, 0.38);
  } else if (isSavanna) {
    lushC = mix(f * 0.68, u.landLow.rgb * 0.58, 0.25);
    oliveC = mix(f * 0.86, u.landLow.rgb * 0.74, 0.42);
    strawC = mix(f * 0.96, u.landLow.rgb * 0.90, 0.64);
  } else if (isTropical) {
    lushC = f * 0.58;
    oliveC = mix(f * vec3<f32>(0.84, 0.92, 0.72), u.landLow.rgb * 0.52, 0.20);
    strawC = mix(f * vec3<f32>(1.02, 0.96, 0.76), u.landLow.rgb * 0.78, 0.42);
  }
  let bladeRng = tgHash1(cellSeed + 7151u);
  let dry = clamp(0.50 + 0.44 * dryN1 + 0.34 * dryN2 + 0.26 * tuftN + (h.z - 0.5) * 0.42, 0.0, 1.0);
  let dry2 = dry * dry;
  let sere = select(dry2 * dry2 * 0.36, 1.0, bladeRng < 0.052 * single);
  let hueJit = mix(vec3<f32>(0.90, 0.96, 1.00), vec3<f32>(1.10, 0.98, 0.88), tgHash1(cellSeed + 9901u));
  let bVal = clamp(0.96 + 0.34 * tuftN, 0.58, 1.38) * (1.0 + 0.78 * single * (tgHash1(cellSeed + 3119u) - 0.5));
  let bTint = clamp(mix(mix(lushC, oliveC, dry), strawC, sere) * hueJit * bVal, vec3<f32>(0.01), vec3<f32>(0.92));

  let speedNorm = pow(max(windStr, 0.0), 0.65);
  let grassSpeed = 0.8 + speedNorm * 6.4;
  let leanG = smGrassLean(posEN, timeSec, windStr, se.gustTimes, windDir, windPerp, grassSpeed);
  var wakeEN = vec2<f32>(0.0);
  for (var wi: u32 = 0u; wi < 3u; wi = wi + 1u) {
    let wk = select(select(se.wake0, se.wake1, wi == 1u), se.wake2, wi == 2u);
    if (wk.w > 0.01) {
      let dW = anchorPos - wk.xyz; let dEN = vec2<f32>(dW.x, -dW.z); let rW = length(dEN);
      if (rW > 0.02 && rW < 3.6 && abs(dW.y) < 3.2) { wakeEN = wakeEN + (dEN / rW) * (pow(max(1e-4, 1.0 - rW / 3.6), 1.8) * wk.w * 0.42); }
    }
  }
  let flat = min(1.0, length(wakeEN));
  let eddy = smField((posEN - windDir * (timeSec * (0.28 + speedNorm * 2.0))) * smCellsPer(1.55));
  let restF = smField((posEN - windDir * (timeSec * (0.18 + speedNorm * 0.95))) * smCellsPer(0.96));
  let flutter = eddy.a * 4.2 + timeSec * (1.1 + speedNorm * 3.8) + bladeAxis.x * 2.4;
  let flex = (restF.a * 0.6 + 0.7) * (bladeLen + 0.62);
  let phase = bladeAxis.x * 13.0 + bladeAxis.z * 19.0 + timeSec * ((1.2 + speedNorm * 2.4) - bladeLen * 0.9);
  let idleAmp = 0.14 + 0.36 * min(1.0, speedNorm * 1.4);
  let idle = ((restF.rb - vec2<f32>(0.5)) * (0.48 * idleAmp) + vec2<f32>(sin(phase), cos(phase)) * (0.065 * idleAmp)) * flex;
  let curveEN = (windDir * (leanG * (3.25 + 0.62 * sin(flutter))) + windPerp * ((eddy.g - 0.5) * 3.2 * leanG) + idle) * (1.0 - flat * 0.94) + wakeEN * 9.4;
  let bend = max(length(curveEN), 0.01); let way = curveEN / bend;
  let bendNorm = vec3<f32>(-way.y, 0.0, -way.x);
  let bCross = cross(bendNorm, bladeAxis); let bTan = bladeAxis - bendNorm * dot(bendNorm, bladeAxis);

  let facing = clamp((dot(N, L) + 0.05) / 0.6, 0.0, 1.0);
  let shaded = (1.0 - facing) * 0.36;
  let back = pow(max(0.0, dot(viewDir, L)), 5.0);
  let directSun = smCloudBreaks(posEN, timeSec, windDir, se.env.x, windStr) * sunVis;
  let farFade = (1.0 - smoothstep(240.0, 380.0, distFromCenter + (h.z - 0.5) * 32.0)) * altGrassFade;
  let seedFade = 1.0 - smoothstep(20.0, 40.0, camDist);
  let headR = tgHash1(cellSeed + 5171u);
  let isSeed = parts == 2u && seedFade > 0.02 && vegW > 0.22 && headR < 0.026 * single;
  let isFlower = parts == 2u && seedFade > 0.02 && vegW > 0.26 && headR > 0.996 - 0.005 * max(0.0, tuftN);
  // Near-field fallen leaf, twig, pine needle & shale chip micro-litter (`meadow.js`)
  let litterR = tgHash1(cellSeed + 12347u);
  let isLitter = bandId == 0u && camDist < 22.0 && litterR < 0.12;
  let extraSlot = select(0u, 1u, isSeed || isFlower) + select(0u, 1u, isLitter);
  let baseSlot = atomicAdd(&emittedCount, parts + extraSlot);
  if (baseSlot >= grassCap) { return; }

  for (var si: u32 = 0u; si < parts; si = si + 1u) {
    if (baseSlot + si >= grassCap) { break; }
    let mid = select((f32(si) + 0.5) / f32(parts), 0.58, parts == 1u);
    let along = bladeLen * mid;
    let arc = tgCircularArc(bend, along);
    let segPos = anchorPos + bladeAxis * along + bCross * arc.y + bTan * (arc.z - along);
    let segQuat = normalize(tgQuatMul(tgQuatAxisAngle(bendNorm, arc.x), restQuat));
    let segLen = (bladeLen * 0.327) / f32(parts);
    let sy = max(baseW * (1.25 - 0.77 * mid), camDist * max(se.windMeta.y * 0.265, 0.000185));
    let sz = sy * 0.46;
    let shade = mix(0.24, 1.08, pow(mid, 0.85));
    let tip = min(1.0, along / max(bladeLen, 0.05));
    let sinA = sin(arc.x);
    let above = max(0.0, segPos.y - anchorPos.y);
    let cShad = tgSampleCanopyShadow(eastM, northM, above) * envEvalCsmShadow(segPos + u.tileRelCam.xyz, camDist, N, L) * tgEvalHorizonShadow(eastM, northM, s4.w, L);
    let sheen = sinA * sinA * tip * (1.0 - flat) * (sunVis * cShad * 0.85 + u.auroraLight.w * cShad * 0.35);
    let segCol = (bTint * shade * vec3<f32>(0.94 + 0.15 * mid, 1.0, 1.0) + vec3<f32>(0.084, 0.088, 0.074) * sheen) * (1.0 - flat * 0.19);
    let reached = smoothstep(shaded - 0.20, shaded + 0.32, above) * (facing * 0.68 + 0.32);
    let tips = smoothstep(0.22, 0.45, above) * back * 1.24;
    let skyBase = mix(vec3<f32>(0.018, 0.026, 0.044), mix(vec3<f32>(0.40, 0.46, 0.58), u.skyHorizon.rgb, 0.40) * 0.62, dayFactor * atmo);
    let skyCol = mix(skyBase, envEvalSHDiffuse(N) * 0.72, clamp(envU.iblMeta.x * 0.75, 0.0, 0.75)) * (0.38 + 0.62 * cShad) * mix(0.35, 1.0, mid);
    let aurTop = smoothstep(0.16, 0.92, mid) * (0.38 + 0.62 * max(0.0, dot(N, u.auroraDir.xyz)));
    let aurBack = pow(max(0.0, dot(viewDir, u.auroraDir.xyz)), 3.0) * smoothstep(0.32, 0.95, mid) * 0.85;
    let aurBeam = u.auroraLight.rgb * (0.34 + 0.66 * aurTop + aurBack) * cShad;
    let beam = vec3<f32>(1.03, 0.96, 0.68) * starTint * (reached + tips) * directSun * cShad * envSunTransmittance();
    let secB = envEvalSecondaryLights(N, -viewDir, 0.65, 0.05, 0.62 * mid, cShad);
    var lit = segCol * (skyCol + beam + aurBeam + secB.diff) + u.auroraLight.rgb * (aurBack * 0.12 * cShad) + tipBioGlow * smoothstep(0.45, 0.95, mid);
    lit = lit / (vec3<f32>(1.0) + lit * 0.32);
    tgWriteSplat(baseSlot + si, segPos, 0.105, vec3<f32>(segLen, sy, sz), clamp(0.94 * farFade, 0.0, 1.0), segQuat, tgApplyHdrFog(lit, camDist, dayFactor, atmo), 0.0);
  }

  var nextSlot = baseSlot + parts;
  if ((isSeed || isFlower) && nextSlot < grassCap) {
    let along = bladeLen * select(1.0, 1.035, isSeed); let arc = tgCircularArc(bend, along);
    let tipPos = anchorPos + bladeAxis * along + bCross * arc.y + bTan * (arc.z - along);
    let tipQuat = normalize(tgQuatMul(tgQuatAxisAngle(bendNorm, arc.x), restQuat));
    let gold = tgHash1(cellSeed + 8861u) < 0.32;
    let tipScale = select(vec3<f32>(max(0.006, aaFloor * 0.7), max(0.011, aaFloor * 0.8), max(0.005, aaFloor * 0.5)), vec3<f32>(max(0.022, aaFloor * 1.1), max(0.0045, aaFloor * 0.6), max(0.0045, aaFloor * 0.6)), isSeed);
    let tipAlb = select(select(vec3<f32>(0.73, 0.73, 0.68), vec3<f32>(0.73, 0.60, 0.19), gold), vec3<f32>(0.45, 0.414, 0.23) * bVal, isSeed);
    let cShad = tgSampleCanopyShadow(eastM, northM, max(0.0, tipPos.y - anchorPos.y));
    let skyBaseT = mix(vec3<f32>(0.018, 0.026, 0.044), mix(vec3<f32>(0.40, 0.46, 0.58), u.skyHorizon.rgb, 0.40) * 0.62, dayFactor * atmo);
    let skyCol = mix(skyBaseT, envEvalSHDiffuse(N) * 0.72, clamp(envU.iblMeta.x * 0.75, 0.0, 0.75)) * (0.18 + 0.82 * cShad);
    let aurTip = u.auroraLight.rgb * (0.55 + 0.45 * max(0.0, dot(N, u.auroraDir.xyz)) + pow(max(0.0, dot(viewDir, u.auroraDir.xyz)), 3.0) * 0.75) * cShad;
    var tipLit = tipAlb * (skyCol + aurTip + vec3<f32>(1.03, 0.96, 0.68) * starTint * (0.72 + back * 1.24) * directSun * cShad * envSunTransmittance());
    tipLit = tgApplyHdrFog(tipLit / (vec3<f32>(1.0) + tipLit * 0.32), camDist, dayFactor, atmo);
    tgWriteSplat(nextSlot, tipPos, 0.105, tipScale, clamp(0.94 * farFade * seedFade, 0.0, 1.0), tipQuat, tipLit, 0.0);
    nextSlot = nextSlot + 1u;
  }

  if (isLitter && nextSlot < grassCap) {
    let lFade = 1.0 - smoothstep(14.0, 22.0, camDist);
    let lAng = hExtra.x * 6.2831853;
    let lSide = normalize(T * cos(lAng) + B * sin(lAng));
    let lFwd = normalize(cross(N, lSide));
    let lQ = tgQuatFromBasis(lFwd, N, lSide);
    let isDryLeaf = litterR < 0.075;
    let lLen = mix(0.014, 0.042, hExtra.y) * sizeMul;
    let lSc = select(vec3<f32>(lLen * 0.85, 0.004, lLen * 0.55), vec3<f32>(lLen * 1.15, 0.003, lLen * 0.34), isDryLeaf);
    let dryCol = mix(vec3<f32>(0.42, 0.24, 0.11), vec3<f32>(0.58, 0.36, 0.16), h.x);
    let shaleCol = mix(u.landLow.rgb * 0.42, u.landHigh.rgb * 0.52, h.y);
    let lCol = select(shaleCol, dryCol, isDryLeaf) * mix(0.55, 1.22, h.z);
    let cShadL = tgSampleCanopyShadow(eastM, northM, 0.02);
    let skyBaseL = mix(vec3<f32>(0.018, 0.026, 0.044), mix(u.skyHorizon.rgb, u.atmo.rgb, 0.38) * 0.60, dayFactor * atmo);
    let skyL = mix(skyBaseL, envEvalSHDiffuse(N) * 0.70, clamp(envU.iblMeta.x * 0.75, 0.0, 0.75)) * (0.20 + 0.80 * cShadL);
    let aurL = u.auroraLight.rgb * (0.35 + 0.65 * max(0.0, dot(N, u.auroraDir.xyz))) * cShadL;
    var lLit = lCol * (skyL + aurL + starTint * max(0.0, dot(N, L)) * directSun * cShadL * envSunTransmittance() * 1.35);
    lLit = tgApplyHdrFog(lLit / (vec3<f32>(1.0) + lLit * 0.32), camDist, dayFactor, atmo);
    tgWriteSplat(nextSlot, anchorPos + N * 0.016, 0.22, lSc, clamp(0.92 * lFade * farFade, 0.0, 1.0), lQ, lLit, 0.0);
  }
}
