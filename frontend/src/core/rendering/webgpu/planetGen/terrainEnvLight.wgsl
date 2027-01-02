// Zook Astro — Shared Live HDR Sky IBL, L2 SH Irradiance, CSM Shadow & Secondary Celestial Lights (WGSL)
//
// Concatenated AFTER `makeEnvLightBindingsWgsl(groupIdx)` so every render/compute shader
// shares ONE unified `EnvLightingUniforms` (512 bytes, 0 storage buffers) with zero duplication.
// No WGSL reserved keywords used.

struct EnvLightingUniforms {
  // 0..143 — GPU-integrated L2 Spherical Harmonics diffuse sky+ground irradiance RGB
  sh0: vec4<f32>, sh1: vec4<f32>, sh2: vec4<f32>,
  sh3: vec4<f32>, sh4: vec4<f32>, sh5: vec4<f32>,
  sh6: vec4<f32>, sh7: vec4<f32>, sh8: vec4<f32>,
  // 144..159 (.x = iblIntensity, .y = specIblIntensity, .z = exposureGain, .w = skyLumaAvg)
  iblMeta: vec4<f32>,
  // 160..287 — Texel-snapped 2-cascade orthographic sun shadow view-proj matrices ([0,1] depth)
  csmViewProj0: mat4x4<f32>,
  csmViewProj1: mat4x4<f32>,
  // 288..303 (.x = csmEnabled, .y = casc0RadM, .z = casc1RadM, .w = invShadowRes)
  csmMeta: vec4<f32>,
  // 304..367 — Companion stars (binary / trinary systems)
  star2Dir: vec4<f32>,
  star2Col: vec4<f32>,
  star3Dir: vec4<f32>,
  star3Col: vec4<f32>,
  // 368..399 — Dominant moon or giant host planet
  celestialDir: vec4<f32>,
  celestialCol: vec4<f32>,
  // 400..447 — Planetary ring normal, bounds, shadow transmittance & ring-shine
  ringAxis: vec4<f32>,
  ringGeom: vec4<f32>,
  ringCol: vec4<f32>,
  // 448..479 — Horizon shadow & celestial disc metadata
  groundHorizonMeta: vec4<f32>,
  celestialExtra: vec4<f32>,
  // 480..511
  pad0: vec4<f32>,
  pad1: vec4<f32>,
};

// Exact 9-band L2 spherical harmonics diffuse irradiance lookup (Ramamoorthi & Hanrahan).
fn envEvalSHDiffuse(nIn: vec3<f32>) -> vec3<f32> {
  let n = normalize(nIn + vec3<f32>(0.0, 1e-5, 0.0));
  let x = n.x; let y = n.y; let z = n.z;
  let c =
      envU.sh0.rgb * 0.2820948
    + envU.sh1.rgb * (0.4886025 * y)
    + envU.sh2.rgb * (0.4886025 * z)
    + envU.sh3.rgb * (0.4886025 * x)
    + envU.sh4.rgb * (1.0925484 * x * y)
    + envU.sh5.rgb * (1.0925484 * y * z)
    + envU.sh6.rgb * (0.3153916 * (3.0 * z * z - 1.0))
    + envU.sh7.rgb * (1.0925484 * x * z)
    + envU.sh8.rgb * (0.5462742 * (x * x - y * y));
  return clamp(max(c, vec3<f32>(0.0)) * envU.iblMeta.x, vec3<f32>(0.0), vec3<f32>(4.0));
}

// Trilinear prefiltered HDR cubemap specular reflection lookup (5 mips: 0..4).
fn envSampleSpecularIbl(reflDir: vec3<f32>, roughness: f32) -> vec3<f32> {
  let r = normalize(reflDir + vec3<f32>(0.0, 1e-5, 0.0));
  let mip = clamp(roughness * 4.0, 0.0, 4.0);
  return max(textureSampleLevel(prefilteredEnvTex, envLinearSampler, r, mip).rgb, vec3<f32>(0.0)) * envU.iblMeta.y;
}

// Analytic primary sun transmittance combining planetary ring shadow & solar eclipse dimming.
fn envSunTransmittance() -> f32 {
  return clamp(envU.ringGeom.z * envU.ringGeom.w, 0.04, 1.0);
}

fn envSampleCsmLayer(worldPosRelCam: vec3<f32>, vp: mat4x4<f32>, layerIdx: i32, biasVal: f32) -> f32 {
  let clip = vp * vec4<f32>(worldPosRelCam, 1.0);
  let ndc = clip.xy / max(clip.w, 1e-4);
  let suv = vec2<f32>(ndc.x * 0.5 + 0.5, 0.5 - ndc.y * 0.5);
  let zRef = clip.z / max(clip.w, 1e-4) - biasVal;
  if (suv.x <= 0.004 || suv.x >= 0.996 || suv.y <= 0.004 || suv.y >= 0.996 || zRef <= 0.0 || zRef >= 1.0) {
    return 1.0;
  }
  let texel = envU.csmMeta.w * 1.45;
  var acc: f32 = 0.0;
  // 9-tap rotated Vogel-disk PCF (safe in non-uniform branches via textureSampleCompareLevel)
  acc = acc + textureSampleCompareLevel(csmShadowTex, csmCompareSampler, suv, layerIdx, zRef);
  acc = acc + textureSampleCompareLevel(csmShadowTex, csmCompareSampler, suv + vec2<f32>( 0.62,  0.24) * texel, layerIdx, zRef);
  acc = acc + textureSampleCompareLevel(csmShadowTex, csmCompareSampler, suv + vec2<f32>(-0.58,  0.34) * texel, layerIdx, zRef);
  acc = acc + textureSampleCompareLevel(csmShadowTex, csmCompareSampler, suv + vec2<f32>( 0.16, -0.68) * texel, layerIdx, zRef);
  acc = acc + textureSampleCompareLevel(csmShadowTex, csmCompareSampler, suv + vec2<f32>(-0.22, -0.62) * texel, layerIdx, zRef);
  acc = acc + textureSampleCompareLevel(csmShadowTex, csmCompareSampler, suv + vec2<f32>( 1.12, -0.45) * texel, layerIdx, zRef);
  acc = acc + textureSampleCompareLevel(csmShadowTex, csmCompareSampler, suv + vec2<f32>(-1.08, -0.52) * texel, layerIdx, zRef);
  acc = acc + textureSampleCompareLevel(csmShadowTex, csmCompareSampler, suv + vec2<f32>( 0.48,  1.15) * texel, layerIdx, zRef);
  acc = acc + textureSampleCompareLevel(csmShadowTex, csmCompareSampler, suv + vec2<f32>(-0.46,  1.10) * texel, layerIdx, zRef);
  return acc * 0.11111111;
}

// 2-cascade directional sun shadow factor in tile-relative camera space (`posRelCam`).
fn envEvalCsmShadow(posRelCam: vec3<f32>, camDist: f32, nIn: vec3<f32>, lIn: vec3<f32>) -> f32 {
  if (envU.csmMeta.x < 0.5 || lIn.y <= 0.025) { return 1.0; }
  let c0Rad = envU.csmMeta.y;
  let c1Rad = envU.csmMeta.z;
  if (camDist > c1Rad * 1.15) { return 1.0; }
  let slopeBias = (1.0 - max(0.0, dot(normalize(nIn + vec3<f32>(0.0, 1e-5, 0.0)), lIn))) * 0.0022;
  let bias0 = 0.0008 + slopeBias;
  let bias1 = 0.0018 + slopeBias * 1.4;
  if (camDist < c0Rad * 0.78) {
    return envSampleCsmLayer(posRelCam, envU.csmViewProj0, 0, bias0);
  }
  let s1 = envSampleCsmLayer(posRelCam, envU.csmViewProj1, 1, bias1);
  if (camDist < c0Rad * 0.98) {
    let s0 = envSampleCsmLayer(posRelCam, envU.csmViewProj0, 0, bias0);
    return mix(s0, s1, smoothstep(c0Rad * 0.78, c0Rad * 0.98, camDist));
  }
  return mix(s1, 1.0, smoothstep(c1Rad * 0.85, c1Rad * 1.15, camDist));
}

struct EnvSecondaryContrib {
  diff: vec3<f32>,
  spec: vec3<f32>,
};

fn envAddOneLight(
  n: vec3<f32>, v: vec3<f32>, lRaw: vec3<f32>, col: vec3<f32>, weight: f32,
  specPow: f32, specW: f32, transW: f32, cShad: f32
) -> EnvSecondaryContrib {
  if (weight <= 0.002 || lRaw.y <= -0.10) {
    return EnvSecondaryContrib(vec3<f32>(0.0), vec3<f32>(0.0));
  }
  let l = normalize(lRaw + vec3<f32>(0.0, 1e-5, 0.0));
  let horizonVis = smoothstep(-0.08, 0.14, l.y);
  let ndl = max(0.0, dot(n, l));
  let trans = pow(max(0.0, dot(-v, l)), 3.2) * transW;
  let effW = weight * horizonVis * cShad;
  let h = normalize(l + v + vec3<f32>(0.0, 1e-5, 0.0));
  let sp = pow(max(0.0, dot(n, h)), specPow) * specW * ndl;
  return EnvSecondaryContrib(col * ((ndl + trans) * effW), col * (sp * effW));
}

// Evaluates Star 2, Star 3, Moon / Host-Planet fill, and Planetary Ring-Shine.
fn envEvalSecondaryLights(
  nIn: vec3<f32>, vIn: vec3<f32>, roughness: f32, specW: f32, transW: f32, cShad: f32
) -> EnvSecondaryContrib {
  let n = normalize(nIn + vec3<f32>(0.0, 1e-5, 0.0));
  let v = normalize(vIn + vec3<f32>(0.0, 1e-5, 0.0));
  let specPow = mix(96.0, 10.0, clamp(roughness, 0.0, 1.0));
  var dAcc = vec3<f32>(0.0);
  var sAcc = vec3<f32>(0.0);

  let st2 = envAddOneLight(n, v, envU.star2Dir.xyz, envU.star2Col.rgb, envU.star2Col.w, specPow, specW, transW, cShad);
  dAcc = dAcc + st2.diff; sAcc = sAcc + st2.spec;

  let st3 = envAddOneLight(n, v, envU.star3Dir.xyz, envU.star3Col.rgb, envU.star3Col.w, specPow, specW, transW, cShad);
  dAcc = dAcc + st3.diff; sAcc = sAcc + st3.spec;

  let cel = envAddOneLight(n, v, envU.celestialDir.xyz, envU.celestialCol.rgb, envU.celestialCol.w, max(8.0, specPow * 0.45), specW * 0.45, transW * 0.35, 0.45 + 0.55 * cShad);
  dAcc = dAcc + cel.diff; sAcc = sAcc + cel.spec;

  if (envU.ringCol.w > 0.004 && envU.ringAxis.w > 0.01) {
    let ringUp = normalize(select(-envU.ringAxis.xyz, envU.ringAxis.xyz, envU.ringAxis.y >= 0.0) + vec3<f32>(0.0, 0.25, 0.0));
    let rNd = 0.28 + 0.72 * max(0.0, dot(n, ringUp));
    dAcc = dAcc + envU.ringCol.rgb * (envU.ringCol.w * rNd * (0.4 + 0.6 * cShad));
  }
  return EnvSecondaryContrib(dAcc, sAcc);
}
