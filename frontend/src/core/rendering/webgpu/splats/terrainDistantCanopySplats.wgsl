// Zook Astro — Tier 2 Mipmapped Distant Forest Stand 3DGS Canopy Splats (WGSL)
//
// Concatenated after `samplePlanet.wgsl` + `planetCellNoise.wgsl` + `terrainWindField.wgsl`
// + `terrainStormMaps.wgsl` + `envG3` + `terrainGroundCommon.wgsl`.
// Reuses `terrainEmitBGL` (@group(0)), `stormMaps.bgl` (@group(1)), `pbrMaps.bgl` (@group(2)),
// and `envLightBGL` (@group(3)) — zero new bind-group layouts, strictly <= 7 storage buffers.
//
// Dispatched as (8, 8, 5) -> 64×64 across Clipmap Rings 5, 6, 7, 8, 9 (~512 m..16,384 m).
// Altitude-coupled cross-fade:
//   - First-Person / Low Overview (< 1.1 km): fades IN as Tier 1 dissolves (0.56..0.88 * effR).
//   - High Overview (> 2.3 km): blankets the entire visible landmass uniformly (Ring 5 solid)
//     all the way to the 14–15.5 km horizon with zero central mound island and tiny overdraw.

const DC_TIER1_RADIUS_M: f32 = 2000.0;

@compute @workgroup_size(8, 8, 1)
fn cs_emit_distant_canopy_splats(@builtin(global_invocation_id) gid: vec3<u32>) {
  let ringIdx = gid.z + 5u;
  if (gid.x >= 64u || gid.y >= 64u || ringIdx >= 10u || se.camMeta.x < 0.5 || se.camMeta.z > 0.5 || se.camMeta.w > 0.5) {
    return;
  }

  let gx = gid.x;
  let gz = gid.y;
  if (ringIdx >= 6u && gx >= 17u && gx < 47u && gz >= 17u && gz < 47u) {
    return;
  }

  let rMeta = ringMeta[ringIdx];
  let cellSize = rMeta.originCellSkirt.z;
  if (cellSize <= 0.01) { return; }
  let seed = u.planet.planetSeed;
  let h = tgHash3((gid.x * 73856093u) ^ (gid.y * 19349663u) ^ (ringIdx * 83492791u) ^ (seed + 55109u));

  let uCell = f32(gid.x) + 0.5 + (h.x - 0.5) * 0.88;
  let vCell = f32(gid.y) + 0.5 + (h.y - 0.5) * 0.88;
  let eastM = (uCell - 32.0) * cellSize + rMeta.originCellSkirt.x;
  let northM = (vCell - 32.0) * cellSize + rMeta.originCellSkirt.y;

  // Altitude-coupled cross-fade IN: rim-locked in FP, full uniform blanket in high Overview.
  let dE = eastM - u.landLow.w;
  let dN = northM - u.landHigh.w;
  let dScatter = length(vec2<f32>(dE, dN));
  let rimAng = atan2(dN, dE);
  let rimWarp = 0.88 + 0.08 * sin(rimAng * 3.0 + 0.7) * cos(rimAng * 2.0 - 1.1) + 0.05 * sin(rimAng * 5.0 + 2.3);
  let effR = DC_TIER1_RADIUS_M * rimWarp;
  let highOverviewW = smoothstep(1100.0, 2300.0, max(0.0, u.cameraMeta.x));
  let rimFadeIn = smoothstep(effR * 0.56, effR * 0.88, dScatter);
  let fadeIn = max(rimFadeIn, highOverviewW);
  if (fadeIn < 0.02) { return; }

  let fx = uCell + 1.0;
  let fz = vCell + 1.0;
  let i00 = ringIdx * 4489u + clamp(u32(floor(fz)), 0u, 65u) * 67u + clamp(u32(floor(fx)), 0u, 65u);
  let tx = fract(fx);
  let tz = fract(fz);
  let s4 = mix(mix(bakedSamples[i00], bakedSamples[i00 + 1u], tx), mix(bakedSamples[i00 + 67u], bakedSamples[i00 + 68u], tx), tz);
  let lf = mix(mix(bakedLandforms[i00], bakedLandforms[i00 + 1u], tx), mix(bakedLandforms[i00 + 67u], bakedLandforms[i00 + 68u], tx), tz);
  let n4 = mix(mix(bakedNormals[i00], bakedNormals[i00 + 1u], tx), mix(bakedNormals[i00 + 67u], bakedNormals[i00 + 68u], tx), tz);

  let anchorPos = vec3<f32>(eastM, s4.w, -northM);
  let sight = anchorPos + u.tileRelCam.xyz;
  let camDist = length(sight);
  let distJitter = (h.z - 0.5) * 3600.0;
  let fadeOut = 1.0 - smoothstep(9000.0, 15500.0, camDist + distJitter);
  let standFade = fadeIn * fadeOut;
  if (standFade < 0.02 || camDist > 17500.0) { return; }

  // Strict frustum cull so behind-camera/off-screen stands never consume slots.
  if (camDist > 120.0) {
    let clip = u.viewProj * vec4<f32>(sight + vec3<f32>(0.0, 14.0, 0.0), 1.0);
    if (clip.w <= 0.1 || abs(clip.x) > 1.24 * clip.w || abs(clip.y) > 1.24 * clip.w) { return; }
  }

  let elev = clamp(s4.x, 0.0, 1.0);
  let tempK = s4.y;
  let moist = clamp(s4.z, 0.0, 1.0);
  let seaLevel = u.planet.seaLevel;
  let freezingK = u.sunDir.w;
  let hasSea = se.camMeta.y > 0.5 && seaLevel > 0.001;
  let altNorm = clamp((elev - seaLevel) / max(0.01, 1.0 - seaLevel), 0.0, 1.0);
  let trueGroundM = s4.w + (eastM * eastM + northM * northM) * (0.5 / max(u.anchorDir.w, 1000.0));
  if (hasSea && (trueGroundM <= 0.8 || altNorm <= 0.012)) { return; }

  let slope = clamp(n4.w, 0.0, 1.0);
  let coastW = select(1.0, smootherstep(0.012, 0.075, altNorm), hasSea);
  let timberW = 1.0 - smootherstep(0.32, 0.68, altNorm);
  let moistW = smootherstep(0.18, 0.34, moist);
  let dT = select(tempK - 273.15, tempK - freezingK, freezingK > 1.0);
  let heatW = 1.0 - smootherstep(50.0, 72.0, dT);
  let landSnow = select(0.0, tgSnowMask(altNorm, tempK, moist, freezingK, 1.0), freezingK > 1.0);
  let snowW = select(1.0, 1.0 - smootherstep(0.32, 0.62, landSnow), freezingK > 1.0);
  let tempW = select(1.0, smootherstep(freezingK + 0.5, freezingK + 7.0, tempK), freezingK > 1.0) * heatW * snowW;
  let slopeW = 1.0 - smootherstep(0.20, 0.42, slope);
  let lavaW = (1.0 - smootherstep(0.04, 0.14, lf.x)) * (1.0 - smootherstep(0.35, 0.58, lf.y));
  let baseSuit = coastW * timberW * moistW * tempW * slopeW * lavaW;
  if (baseSuit <= 0.14) { return; }

  let cityM = tgSampleCityMask(eastM, northM);
  if (max(cityM.r, cityM.g) > 0.12) { return; }

  let clumpN = fbm3DPlanetCell(u.anchorCell.xyz, u.anchorFrac.xyz, eastM * u.east.xyz + northM * u.north.xyz, 8u, seed + 19013u, 3u);
  let standSuit = baseSuit * mix(0.18, 1.25, smoothstep(0.24, 0.76, clumpN));
  if (standSuit < 0.24 || h.z > clamp(standSuit * 0.92, 0.0, 1.0)) { return; }

  let maxCap = select(se.counts.x, (se.counts.x * 94u) / 100u, se.counts.x > 0u);
  let slot = atomicAdd(&emittedCount, 1u);
  if (slot >= maxCap) { return; }

  // Match Tier 1 & Tier 3 biome/seasonal crown color palette seamlessly.
  let floraRgb = clamp(u.flora.rgb, vec3<f32>(0.02), vec3<f32>(0.92));
  let greenDom = clamp((floraRgb.g - max(floraRgb.r, floraRgb.b)) * 4.0, 0.0, 1.0);
  var crownCol = floraRgb;
  if (dT < 14.0) {
    crownCol = floraRgb * vec3<f32>(0.74, 0.86, 0.94);
  } else if (dT >= 25.0 && moist >= 0.48) {
    crownCol = floraRgb * mix(vec3<f32>(0.80, 1.08, 0.84), vec3<f32>(1.04, 0.98, 0.78), h.x * 0.35);
  } else if (moist < 0.44) {
    crownCol = mix(floraRgb * vec3<f32>(1.06, 0.98, 0.72), u.landLow.rgb * vec3<f32>(0.96, 0.92, 0.64), 0.32);
  } else {
    let earthAut = mix(vec3<f32>(0.82, 0.52, 0.14), vec3<f32>(0.74, 0.24, 0.12), smoothstep(0.56, 0.95, h.y));
    let alienAut = mix(floraRgb * vec3<f32>(1.24, 0.82, 0.72), floraRgb * vec3<f32>(0.74, 0.68, 1.16), smoothstep(0.55, 0.95, h.y));
    crownCol = mix(floraRgb, mix(alienAut, earthAut, greenDom), smoothstep(0.36, 0.92, h.y) * 0.68);
  }
  crownCol = pow(max(crownCol * mix(0.84, 1.16, h.x), vec3<f32>(0.002)), vec3<f32>(1.30));

  let N = normalize(mix(normalize(n4.xyz), vec3<f32>(0.0, 1.0, 0.0), 0.65));
  let L = normalize(u.sunDir.xyz);
  let dayFactor = smoothstep(-0.14, 0.28, L.y);
  let sunVis = smoothstep(-0.06, 0.14, L.y);
  let atmo = clamp(u.cameraMeta.y, 0.0, 1.0);
  let starTint = mix(vec3<f32>(1.0), u.starColor.rgb, 0.34);
  let skyAmbient = mix(vec3<f32>(0.026, 0.036, 0.058), mix(u.skyHorizon.rgb, u.atmo.rgb, 0.38), dayFactor * atmo);
  let horizonShad = tgEvalHorizonShadow(eastM, northM, s4.w, L);
  let cloudShad = tgCloudShadowFactor(eastM, northM, se.env.y, wfResolveWindDir(vec2<f32>(u.ice.w, u.atmo.w), seed), se.env.x, camDist);
  let ndl = max(0.0, dot(N, L)) * horizonShad * cloudShad;
  let iblAmb = mix(skyAmbient * 0.44, envEvalSHDiffuse(N) * 0.78, clamp(envU.iblMeta.x * 0.75, 0.0, 0.75));
  let aurTop = u.auroraLight.rgb * (0.32 + 0.68 * max(0.0, dot(N, u.auroraDir.xyz)));
  var lit = crownCol * (iblAmb + aurTop + starTint * (ndl * 1.12 * sunVis * envSunTransmittance() + 0.015 * dayFactor));
  lit = tgApplyHdrFog(lit / (vec3<f32>(1.0) + lit * 0.34), camDist, dayFactor, atmo);

  let sizeMul = mix(1.0, clamp(se.env.z, 0.65, 1.5), 0.35);
  let radXZ = clamp(cellSize * mix(0.46, 0.64, h.x), 9.0, 110.0) * sizeMul;
  let radY = clamp(mix(10.0, 22.0, h.y) * mix(0.85, 1.18, standSuit), 8.0, 26.0);
  let q = vec4<f32>(0.0, sin(h.x * 3.14159), 0.0, cos(h.x * 3.14159));
  let alpha = clamp(mix(0.54, 0.86, standSuit) * standFade, 0.0, 0.88);
  tgWriteSplat(slot, anchorPos + vec3<f32>(0.0, radY * 0.55, 0.0), 0.06, vec3<f32>(radXZ, radY, radXZ * (0.86 + h.y * 0.28)), alpha, q, lit, 0.0);
}
