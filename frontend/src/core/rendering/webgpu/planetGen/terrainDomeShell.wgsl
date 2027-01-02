// Zook Astro — Sleek Minimal Fresnel Glass/Energy Dome Shell (WGSL)
//
// Extracted from `terrainCities.wgsl` for clean modularization (`<= 500` lines).
// Renders two depth-correct passes:
//   1. `fs_dome_collar`: opaque architectural concrete/titanium foundation collar (`depthWriteEnabled: true`).
//   2. `fs_dome_glass`:  crystal-clear Fresnel glass shell with analytical `fwidth()`-antialiased
//      equatorial latitude rings, 12 meridian arch ribs, and a polar oculus crown ring.
//      ZERO dense triangle wireframe texture clutter — sky, clouds, and satellite domes stay crisp!

struct DomeVSOut {
  @builtin(position) pos: vec4<f32>,
  @location(0) relPos: vec3<f32>,
  @location(1) normalLocal: vec3<f32>,
  @location(2) uv: vec2<f32>,
  @location(3) objPos: vec3<f32>,
  @location(4) dMeta: vec2<f32>, // .x = alphaFade, .y = isMain
};

fn evalDomeVS(in: CityVSIn, iid: u32, isLod1: bool) -> DomeVSOut {
  let inst = domeInstances[iid];
  var out: DomeVSOut;
  if (inst.radMeta.w < 0.5) {
    out.pos = vec4<f32>(2.0, 2.0, -1.0, 1.0);
    return out;
  }
  let altFade = 1.0 - smoothstep(2800.0, 7600.0, max(0.0, u.cameraMeta.x));
  if (altFade <= 0.005) {
    out.pos = vec4<f32>(2.0, 2.0, -1.0, 1.0);
    return out;
  }
  let baseRel = vec3<f32>(inst.posAndHeight.x, inst.posAndHeight.y, -inst.posAndHeight.z) + u.tileRelCam.xyz;
  let camDist = length(baseRel);
  if ((!isLod1 && camDist >= 680.0) || (isLod1 && (camDist < 680.0 || camDist >= 2600.0))) {
    out.pos = vec4<f32>(2.0, 2.0, -1.0, 1.0);
    return out;
  }
  let r = inst.radMeta.x;
  let h = inst.posAndHeight.w;
  let lp = vec3<f32>(in.pos.x * r, in.pos.y * h, in.pos.z * r);
  let relPos = baseRel + lp;
  out.pos = u.viewProj * vec4<f32>(relPos, 1.0);
  out.relPos = relPos;
  out.normalLocal = normalize(vec3<f32>(in.normal.x * h, in.normal.y * r, in.normal.z * h));
  out.uv = in.uv;
  out.objPos = in.pos;
  out.dMeta = vec2<f32>(altFade, inst.radMeta.y);
  return out;
}

@vertex fn vs_dome_lod0(in: CityVSIn, @builtin(instance_index) iid: u32) -> DomeVSOut { return evalDomeVS(in, iid, false); }
@vertex fn vs_dome_lod1(in: CityVSIn, @builtin(instance_index) iid: u32) -> DomeVSOut { return evalDomeVS(in, iid, true); }

@fragment
fn fs_dome_collar(in: DomeVSOut) -> @location(0) vec4<f32> {
  let techLevel = clamp(u.colonyStyle.y, 0.0, 1.0);
  let baseN = normalize(in.normalLocal);
  let V = normalize(-in.relPos);
  let L = normalize(u.sunDir.xyz);
  let camDist = length(in.relPos);
  let dayFactor = smoothstep(-0.16, 0.28, L.y);
  let nightFactor = 1.0 - smoothstep(-0.10, 0.22, L.y);
  let atmo = clamp(u.cameraMeta.y, 0.0, 1.0);
  let skyAmbient = mix(vec3<f32>(0.05, 0.06, 0.10), mix(u.skyHorizon.rgb, u.atmo.rgb, 0.36), dayFactor * max(0.20, atmo));
  let starTint = mix(vec3<f32>(1.0), u.starColor.rgb, 0.30);

  let isOutside = dot(baseN, V) >= 0.0;
  let faceN = select(-baseN, baseN, isOutside);

  let cScale = select(8.0, 14.0, in.dMeta.y > 0.5);
  let cMip = clamp(log2(max(1.0, camDist * 0.04)), 0.0, 7.0);
  let triCollar = citySampleTriplanar(in.objPos, baseN, 5, cScale, cMip);
  let cAlb = triCollar.albedo;
  let cNrm = triCollar.normal;
  let collarN = cityPerturbNormal(faceN, cNrm.xyz, 0.85 * (1.0 - smoothstep(220.0, 1400.0, camDist)));
  let baseDark = mix(0.66, 1.0, smoothstep(-0.22, 0.02, in.objPos.y));
  let flangeMask = smoothstep(0.014, 0.032, in.objPos.y);
  let baseAlbedo = mix(vec3<f32>(0.30, 0.33, 0.37), vec3<f32>(0.46, 0.50, 0.56), techLevel) * (0.45 + 0.55 * cAlb.rgb) * baseDark;
  let collarAlbedo = mix(baseAlbedo, baseAlbedo * 1.18 + vec3<f32>(0.04, 0.045, 0.055), flangeMask);
  let collarMetal = mix(0.32, 0.72, flangeMask);
  let collarRough = mix(clamp(cNrm.a * 0.90 + 0.16, 0.34, 0.82), 0.26, flangeMask * 0.65);
  let collarF0 = mix(vec3<f32>(0.045), collarAlbedo * 0.85, collarMetal);
  let csmCollar = envEvalCsmShadow(in.relPos, camDist, collarN, L);
  let rimCollar = cityEvalRimLighting(collarN, V, L, 0.25, dayFactor, nightFactor, starTint, skyAmbient) * 0.45;
  let innerTrimGlow = select(flangeMask, 0.0, isOutside) * nightFactor * mix(vec3<f32>(1.0, 0.76, 0.40), u.colonyColor.rgb, 0.50) * 0.32;
  var collarCol = cityEvalGgxPbr(
    collarN, V, L, collarAlbedo, collarMetal, collarRough, clamp(cAlb.a, 0.48, 1.0), csmCollar,
    starTint, skyAmbient, 0.98, collarF0, 0.82, false
  ) + rimCollar + innerTrimGlow;

  let pressureBar = max(0.0, u.cameraMeta.z);
  let fogDensity = smoothstep(0.005, 0.12, pressureBar) * clamp(atmo * 0.92 + clamp(log2(1.0 + pressureBar) * 0.22, 0.0, 0.55), 0.0, 0.98);
  let expFogT = clamp((1.0 - exp(-camDist * (2.6 / max(u.extra.x, 1200.0)))) * fogDensity, 0.0, 0.96);
  let atmoFogColor = mix(vec3<f32>(0.02, 0.032, 0.064), u.skyHorizon.rgb, dayFactor) * (0.35 + 0.65 * dayFactor) + u.auroraLight.rgb * (0.12 * nightFactor);
  collarCol = mix(collarCol, atmoFogColor, expFogT);
  return vec4<f32>(min(collarCol, vec3<f32>(8.0)), 1.0);
}

// Analytical `fwidth()`-antialiased structural band mask
fn domeRingBand(dist: f32, halfW: f32) -> f32 {
  let fw = max(fwidth(dist), 0.0008);
  return 1.0 - smoothstep(max(0.0, halfW - fw), halfW + fw * 1.4, dist);
}

@fragment
fn fs_dome_glass(in: DomeVSOut) -> @location(0) vec4<f32> {
  let techLevel = clamp(u.colonyStyle.y, 0.0, 1.0);
  let baseN = normalize(in.normalLocal);
  let V = normalize(-in.relPos);
  let L = normalize(u.sunDir.xyz);
  let camDist = length(in.relPos);
  let dayFactor = smoothstep(-0.16, 0.28, L.y);
  let nightFactor = 1.0 - smoothstep(-0.10, 0.22, L.y);
  let atmo = clamp(u.cameraMeta.y, 0.0, 1.0);

  let isOutside = dot(baseN, V) >= 0.0;
  let N = select(-baseN, baseN, isOutside);
  let H = normalize(L + V);
  let ndv = max(0.001, dot(N, V));
  let fresnel = pow(1.0 - ndv, 4.2);

  // Use uniform polar angle `acos(yN)` so latitude & oculus rings stay thin near the apex (never fill the cap!)
  let p = in.objPos;
  let rXZ = length(p.xz);
  let yN = clamp(p.y, 0.0, 1.0);
  let polarArc = acos(yN);
  let isMain = in.dMeta.y > 0.5;
  let ribHalf = select(0.0065, 0.0052, isMain);

  // Equatorial latitude rings + razor-clean hollow polar oculus crown ring (open clear sky overhead!)
  let eqBase = domeRingBand(abs(polarArc - 1.535), ribHalf * 1.95);
  let eqMid = domeRingBand(abs(polarArc - 1.18), ribHalf * 1.15);
  let eqHi = domeRingBand(abs(polarArc - 0.76), ribHalf * 1.0);
  let oculus = domeRingBand(abs(polarArc - 0.30), ribHalf * 1.55);

  // 12 slender meridian arch ribs terminating cleanly into the hollow polar oculus ring
  let az = atan2(p.z, p.x);
  let meridCell = abs(fract((az * 12.0) / 6.2831853 + 0.5) - 0.5);
  let meridArcDist = meridCell * max(rXZ, 0.08) * (6.2831853 / 12.0);
  let meridMask = domeRingBand(meridArcDist, ribHalf * 1.15) * smoothstep(0.285, 0.315, polarArc);
  let ringMask = clamp(max(max(eqBase, eqMid), max(eqHi, max(oculus, meridMask))), 0.0, 1.0);

  // Delicate architectural energy trace lining the ring edges
  let eqEnergy = domeRingBand(abs(polarArc - 1.18), ribHalf * 2.4) * 0.42
    + domeRingBand(abs(polarArc - 0.76), ribHalf * 2.1) * 0.38
    + domeRingBand(abs(polarArc - 0.30), ribHalf * 3.0) * 0.68;
  let energyCol = mix(vec3<f32>(0.36, 0.84, 1.0), u.colonyColor.rgb, 0.45);
  let energyLine = clamp(eqEnergy - ringMask * 0.65, 0.0, 1.0) * (0.28 + 0.72 * nightFactor);

  // Crystal-clear Fresnel glass physics + crisp brushed-titanium ribs
  let glassTint = mix(vec3<f32>(0.24, 0.52, 0.72), u.atmo.rgb * 0.65, 0.32);
  let iblRefl = envSampleSpecularIbl(reflect(-V, N), 0.04) * (0.18 + 1.45 * fresnel);
  let sunGlint = pow(max(0.0, dot(N, H)), 240.0) * 3.2 * dayFactor * u.starColor.rgb;
  let moonRim = cityEvalRimLighting(N, V, L, yN, dayFactor, nightFactor, u.starColor.rgb, u.skyHorizon.rgb) * 0.55;
  let glassCol = glassTint * (0.12 + 0.24 * dayFactor) + iblRefl + sunGlint + moonRim + energyCol * fresnel * (0.14 + 0.26 * nightFactor);

  let ribAlbedo = mix(vec3<f32>(0.24, 0.27, 0.31), vec3<f32>(0.42, 0.47, 0.54), techLevel);
  let ribNdl = max(0.0, dot(N, L));
  let ribSpec = pow(max(0.0, dot(N, H)), 48.0) * 0.85 * dayFactor * u.starColor.rgb;
  let ribCol = ribAlbedo * (0.24 + 0.68 * dayFactor + 0.72 * ribNdl * dayFactor) + ribSpec + energyCol * (0.12 + 0.32 * nightFactor);

  var col = mix(glassCol, ribCol, ringMask) + energyCol * energyLine * 1.15;

  let pressureBar = max(0.0, u.cameraMeta.z);
  let fogDensity = smoothstep(0.005, 0.12, pressureBar) * clamp(atmo * 0.92 + clamp(log2(1.0 + pressureBar) * 0.22, 0.0, 0.55), 0.0, 0.98);
  let expFogT = clamp((1.0 - exp(-camDist * (2.6 / max(u.extra.x, 1200.0)))) * fogDensity, 0.0, 0.96);
  let atmoFogColor = mix(vec3<f32>(0.02, 0.032, 0.064), u.skyHorizon.rgb, dayFactor) * (0.35 + 0.65 * dayFactor) + u.auroraLight.rgb * (0.12 * nightFactor);
  col = mix(col, atmoFogColor, expFogT * 0.68);

  // Ultra-clear glass pane opacity so skies, clouds, buildings & distant domes stay sharp!
  let basePaneAlpha = select(0.020, 0.045, isOutside);
  let fresnelAlpha = select(0.24, 0.38, isOutside) * fresnel;
  let ribAlpha = select(0.76, 0.86, isOutside) * ringMask;
  let energyAlpha = energyLine * 0.35;
  let alpha = clamp((basePaneAlpha + fresnelAlpha + ribAlpha + energyAlpha) * in.dMeta.x, 0.0, 0.92);
  return vec4<f32>(min(col, vec3<f32>(10.0)), alpha);
}
