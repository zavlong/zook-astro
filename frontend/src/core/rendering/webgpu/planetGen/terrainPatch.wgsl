// Zook Astro — Stage 5 Unified Close-Up Terrain Patch Shader (WGSL)
//
// Concatenated after `samplePlanet.wgsl` at shader compile time so `fbm3D` /
// `noise3D` are reused directly (`samplePlanet` itself runs in the 1× compute
// bake pass `terrainPatchCompute.wgsl` and is dead-code-eliminated here).
//
// Floating-origin right-handed local frame: +X = east, +Y = up (anchorDir), -Z = north.
// Ground terrain strictly ignores `.w` (`cloudDensity`); clouds live on `terrainSkyDome.wgsl`.

struct TerrainUniforms {
  // 0..63
  viewProj: mat4x4<f32>,
  // 64..127 (exact 64-byte PlanetParams)
  planet: PlanetParams,
  // 128..143 (.xyz = up/anchorDir, .w = planetRadiusM)
  anchorDir: vec4<f32>,
  // 144..159 (.xyz = east, .w = camOffsetEastM)
  east: vec4<f32>,
  // 160..175 (.xyz = north, .w = camOffsetNorthM)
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
  // 368..383 (fogMaxDistM, microReliefScaleM, gridStride, pad)
  extra: vec4<f32>,
};

@group(0) @binding(0) var<uniform> u: TerrainUniforms;
@group(0) @binding(1) var<storage, read> patchXZ: array<vec2<f32>>;
@group(0) @binding(2) var<storage, read> bakedSamples: array<vec4<f32>>;

struct VSOut {
  @builtin(position) pos: vec4<f32>,
  @location(0) relPos: vec3<f32>,
  @location(1) normalLocal: vec3<f32>,
  @location(2) sampleXYZ: vec3<f32>, // (elevation, temperatureK, moisture) — NO cloud .w
  @location(3) dir3D: vec3<f32>,
};

@vertex
fn vs_main(@builtin(vertex_index) vid: u32) -> VSOut {
  let stride = max(2u, u32(u.extra.z + 0.5));
  let ix = vid % stride;
  let iz = vid / stride;
  let ixL = select(ix - 1u, 0u, ix == 0u);
  let ixR = min(ix + 1u, stride - 1u);
  let izD = select(iz - 1u, 0u, iz == 0u);
  let izU = min(iz + 1u, stride - 1u);

  let idxL = iz * stride + ixL;
  let idxR = iz * stride + ixR;
  let idxD = izD * stride + ix;
  let idxU = izU * stride + ix;

  let xz = patchXZ[vid];
  let s4 = bakedSamples[vid];

  // Finite-difference normals directly from the baked height grid (zero drift)
  let dxSpan = max(1.0, patchXZ[idxR].x - patchXZ[idxL].x);
  let dzSpan = max(1.0, patchXZ[idxU].y - patchXZ[idxD].y);
  let dhdx = (bakedSamples[idxR].w - bakedSamples[idxL].w) / dxSpan;
  let dhdz = (bakedSamples[idxU].w - bakedSamples[idxD].w) / dzSpan;
  // Right-handed render frame (+X=east, +Y=up, -Z=north)
  let nLocal = normalize(vec3<f32>(-dhdx, 1.0, dhdz));

  let invR = 1.0 / max(u.anchorDir.w, 1000.0);
  let dir3D = normalize(
    u.anchorDir.xyz + (u.east.xyz * xz.x + u.north.xyz * xz.y) * invR
  );

  let relPos = vec3<f32>(
    xz.x - u.east.w,
    s4.w - u.cameraMeta.x,
    -(xz.y - u.north.w)
  );

  var out: VSOut;
  out.pos = u.viewProj * vec4<f32>(relPos, 1.0);
  out.relPos = relPos;
  out.normalLocal = nLocal;
  out.sampleXYZ = s4.xyz;
  out.dir3D = dir3D;
  return out;
}

@fragment
fn fs_main(in: VSOut) -> @location(0) vec4<f32> {
  let elev = clamp(in.sampleXYZ.x, 0.0, 1.0);
  let tempK = in.sampleXYZ.y;
  let moist = clamp(in.sampleXYZ.z, 0.0, 1.0);

  let seaLevel = u.planet.seaLevel;
  let freezingK = u.sunDir.w;
  let hasBiosphere = u.flags.x;
  let hasLiquid = u.flags.y;
  let isMolten = u.flags.z;
  let isNoSurface = u.flags.w;

  // Shared Stage 3 smoothstep() biome blending (strictly cloud-free on ground!)
  let hasOceanNow = hasLiquid * step(0.001, seaLevel);
  let oceanMask = (1.0 - smoothstep(seaLevel - 0.016, seaLevel + 0.016, elev)) * hasOceanNow;
  let altNorm = clamp((elev - seaLevel) / max(0.01, 1.0 - seaLevel), 0.0, 1.0);
  let iceMask =
    (1.0 - smoothstep(freezingK - 7.0, freezingK + 5.0, tempK)) *
    step(1.0, freezingK) *
    (1.0 - isMolten);
  let floraMask =
    smoothstep(0.32, 0.62, moist) *
    (1.0 - smoothstep(0.52, 0.78, altNorm)) *
    (1.0 - iceMask) *
    hasBiosphere;

  let depthNorm = clamp((seaLevel - elev) / max(0.01, seaLevel), 0.0, 1.0);
  let oceanCol = mix(u.oceanShallow.rgb, u.oceanDeep.rgb, smoothstep(0.0, 0.75, depthNorm));
  var landCol = mix(u.landLow.rgb, u.landHigh.rgb, smoothstep(0.22, 0.85, altNorm));
  landCol = mix(landCol, u.flora.rgb, floraMask);
  landCol = mix(landCol, u.ice.rgb, iceMask);

  // Subtle high-frequency mineral/soil grain on solid ground for close-up readability
  let grain = fbm3D(in.dir3D * 4200.0, u.planet.planetSeed + 2029u, 3);
  landCol = landCol * (0.86 + grain * 0.28);

  var biomeCol = mix(landCol, mix(oceanCol, u.ice.rgb, iceMask * 0.88 * (1.0 - isMolten)), oceanMask);
  if (isNoSurface > 0.5) {
    let bandT = smoothstep(0.28, 0.72, sin(in.dir3D.y * 18.0 + elev * 6.0) * 0.5 + 0.5);
    biomeCol = mix(u.oceanDeep.rgb, u.landLow.rgb, bandT);
  }

  let dist = length(in.relPos);
  let L = normalize(u.sunDir.xyz);
  let V = normalize(-in.relPos);
  var N = normalize(in.normalLocal);

  // Close-up fragment micro-normal relief on solid land (never shifts vertex height)
  if (oceanMask < 0.8 && isNoSurface < 0.5 && dist < 24000.0) {
    let detailFade = (1.0 - smoothstep(600.0, 22000.0, dist)) * (1.0 - oceanMask);
    let g0 = fbm3D(in.dir3D * 3800.0, u.planet.planetSeed + 2029u, 3);
    let gE = fbm3D((in.dir3D + u.east.xyz * 0.00018) * 3800.0, u.planet.planetSeed + 2029u, 3);
    let gN = fbm3D((in.dir3D + u.north.xyz * 0.00018) * 3800.0, u.planet.planetSeed + 2029u, 3);
    N = normalize(N + vec3<f32>((g0 - gE) * 1.4, 0.0, (gN - g0) * 1.4) * detailFade);
  }

  // Organic crossed noise ripples on open liquid oceans (no parallel stripe banding)
  if (oceanMask > 0.5 && iceMask < 0.3 && isNoSurface < 0.5) {
    let waveFade = 1.0 - smoothstep(2000.0, 32000.0, dist);
    if (waveFade > 0.005) {
      let t = u.cameraMeta.w * 0.55;
      let p1 = in.dir3D * 9500.0 + vec3<f32>(t * 0.65, 0.0, -t * 0.42);
      let p2 = in.dir3D * 19000.0 + vec3<f32>(-t * 0.48, t * 0.31, t * 0.55);
      let w1 = noise3D(p1, u.planet.planetSeed + 3109u) - 0.5;
      let w2 = noise3D(p2, u.planet.planetSeed + 4211u) - 0.5;
      let wx = (w1 * 0.6 + w2 * 0.4) * 0.09 * waveFade;
      let wz = (w2 * 0.6 - w1 * 0.4) * 0.09 * waveFade;
      N = normalize(mix(N, normalize(vec3<f32>(wx, 1.0, wz)), oceanMask * 0.75 * waveFade));
    }
  }

  let ndl = max(0.0, dot(N, L));
  let dayFactor = smoothstep(-0.14, 0.28, L.y);
  let atmo = clamp(u.cameraMeta.y, 0.0, 1.0);
  let skyAmbient = mix(vec3<f32>(0.09, 0.10, 0.14), mix(u.skyHorizon.rgb, u.atmo.rgb, 0.35), dayFactor * atmo);
  let starTint = mix(vec3<f32>(1.0), u.starColor.rgb, 0.32);

  var lit = biomeCol * (skyAmbient * (0.28 + 0.32 * max(0.0, N.y)) + starTint * ndl * 1.24);

  // Specular glint on liquid non-frozen, non-molten oceans
  if (oceanMask > 0.05 && isMolten < 0.5 && isNoSurface < 0.5) {
    let H = normalize(L + V);
    let spec = pow(max(0.0, dot(N, H)), 48.0) * oceanMask * (1.0 - iceMask) * dayFactor * 0.72;
    lit = lit + starTint * spec;
  }

  // Self-luminous molten magma seas
  if (isMolten > 0.5 && hasLiquid > 0.5) {
    lit = max(lit, oceanCol * oceanMask * 1.05);
  }

  // Aerial perspective distance fog into horizon color (scaled by atmosphere opacity)
  let fogT = smoothstep(u.extra.x * 0.14, u.extra.x, dist);
  let fogColor = mix(vec3<f32>(0.02, 0.032, 0.064), u.skyHorizon.rgb, dayFactor) * (0.35 + 0.65 * dayFactor);
  lit = mix(lit, fogColor, fogT * clamp(atmo * 0.92, 0.0, 0.92));

  return vec4<f32>(lit, 1.0);
}
