// Zook Astro — Stage 5 Unified Close-Up Terrain Patch Shader (WGSL)
//
// Concatenated after `samplePlanet.wgsl` at shader compile time so `hash3f` /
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
  // 384..399 (.xyz = f64 (anchorDir * R) mod 1024, .w = 1024.0)
  anchorMetricMod: vec4<f32>,
};

@group(0) @binding(0) var<uniform> u: TerrainUniforms;
@group(0) @binding(1) var<storage, read> patchXZ: array<vec2<f32>>;
@group(0) @binding(2) var<storage, read> bakedSamples: array<vec4<f32>>;
@group(0) @binding(3) var<storage, read> bakedLandforms: array<vec4<f32>>;

// Seamless power-of-two periodic 3D value noise using bitwise wrap (`& mask`).
// Eliminates negative-modulo edge cases and stays 100% locked across 16 m anchor snaps.
fn noise3DPeriodic(p: vec3<f32>, mask: i32, seed: u32) -> f32 {
  let i = floor(p);
  let f = p - i;
  let uq = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);

  let ix0 = i32(i.x) & mask;
  let iy0 = i32(i.y) & mask;
  let iz0 = i32(i.z) & mask;
  let ix1 = (ix0 + 1) & mask;
  let iy1 = (iy0 + 1) & mask;
  let iz1 = (iz0 + 1) & mask;

  let n000 = hash3f(ix0, iy0, iz0, seed);
  let n100 = hash3f(ix1, iy0, iz0, seed);
  let n010 = hash3f(ix0, iy1, iz0, seed);
  let n110 = hash3f(ix1, iy1, iz0, seed);
  let n001 = hash3f(ix0, iy0, iz1, seed);
  let n101 = hash3f(ix1, iy0, iz1, seed);
  let n011 = hash3f(ix0, iy1, iz1, seed);
  let n111 = hash3f(ix1, iy1, iz1, seed);

  let nx00 = mix(n000, n100, uq.x);
  let nx10 = mix(n010, n110, uq.x);
  let nx01 = mix(n001, n101, uq.x);
  let nx11 = mix(n011, n111, uq.x);
  return mix(mix(nx00, nx10, uq.y), mix(nx01, nx11, uq.y), uq.z);
}

fn smootherstep(lo: f32, hi: f32, x: f32) -> f32 {
  let t = clamp((x - lo) / max(1e-5, hi - lo), 0.0, 1.0);
  return t * t * t * (t * (t * 6.0 - 15.0) + 10.0);
}

struct VSOut {
  @builtin(position) pos: vec4<f32>,
  @location(0) relPos: vec3<f32>,
  @location(1) normalLocal: vec3<f32>,
  @location(2) sampleXYZ: vec3<f32>, // (elevation, temperatureK, moisture) — NO cloud .w
  @location(3) dir3D: vec3<f32>,
  @location(4) metricPos: vec3<f32>,
  @location(5) landform: vec4<f32>, // (lavaGlow, fissureDepth, craterEjecta, mountainRidge)
  @location(6) groundHeightM: f32,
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

  // Exact 3D tangent cross-product normals (handles concentric-square diagonals identically)
  let pL = patchXZ[idxL];
  let pR = patchXZ[idxR];
  let pD = patchXZ[idxD];
  let pU = patchXZ[idxU];
  let hL = bakedSamples[idxL].w;
  let hR = bakedSamples[idxR].w;
  let hD = bakedSamples[idxD].w;
  let hU = bakedSamples[idxU].w;
  let tX = vec3<f32>(pR.x - pL.x, hR - hL, -(pR.y - pL.y));
  let tZ = vec3<f32>(pU.x - pD.x, hU - hD, -(pU.y - pD.y));
  let rawN = cross(tX, tZ);
  let nLocal = select(vec3<f32>(0.0, 1.0, 0.0), normalize(rawN), length(rawN) > 1e-5);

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
  out.metricPos =
    u.anchorMetricMod.xyz + u.east.xyz * xz.x + u.north.xyz * xz.y + u.anchorDir.xyz * s4.w;
  out.landform = bakedLandforms[vid];
  out.groundHeightM = s4.w + (xz.x * xz.x + xz.y * xz.y) * (0.5 * invR);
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

  let dist = length(in.relPos);
  var N = normalize(in.normalLocal);
  let slope = clamp(1.0 - max(0.0, N.y), 0.0, 1.0);
  let cliffMask = smootherstep(0.14, 0.52, slope);
  let lavaGlow = clamp(in.landform.x, 0.0, 1.0);
  let fissure = clamp(in.landform.y, 0.0, 1.0);
  let ejecta = in.landform.z;
  let mtnRidge = clamp(in.landform.w, 0.0, 1.0);

  // Solid terrain + submerged seabed (liquid surface renders on dedicated `terrainWater.wgsl` pass!)
  let hasOceanNow = hasLiquid * step(0.001, seaLevel);
  let hasFreeze = step(1.0, freezingK) * (1.0 - isMolten);
  let seaIceMask = (1.0 - smootherstep(freezingK - 18.0, freezingK + 4.0, tempK)) * hasFreeze;
  let altNorm = clamp((elev - seaLevel) / max(0.01, 1.0 - seaLevel), 0.0, 1.0);
  let depthNorm = clamp((seaLevel - elev) / max(0.01, seaLevel), 0.0, 1.0);
  let submergedMask = (1.0 - smootherstep(seaLevel - 0.002, seaLevel + 0.002, elev)) * hasOceanNow;

  // Moisture- & altitude-coupled snowpack / glacier (no ruler-straight white walls)
  let snowBase = (1.0 - smootherstep(freezingK - 22.0, freezingK + 6.0, tempK)) * hasFreeze;
  let alpineSnow =
    smootherstep(0.50, 0.90, altNorm) *
    (1.0 - smootherstep(freezingK - 6.0, freezingK + 18.0, tempK)) *
    hasFreeze;
  let landSnowMask = clamp(
    snowBase * (0.42 + 0.68 * smootherstep(0.08, 0.55, moist)) + alpineSnow * 0.72,
    0.0,
    1.0
  );

  // C² 5-biome vegetated shading: Shrubland, Grassland/Savanna, Subarctic Boreal, Temperate Broadleaf, Tropical Rainforest
  let dT = select(20.0, tempK - freezingK, hasFreeze > 0.5);
  let aridMask =
    (1.0 - smootherstep(0.10, 0.28, moist)) *
    smootherstep(-4.0, 22.0, dT);
  let shrubMask =
    smootherstep(0.14, 0.24, moist) *
    (1.0 - smootherstep(0.28, 0.38, moist)) *
    (1.0 - smootherstep(0.32, 0.64, altNorm)) *
    hasBiosphere;
  let grassMask =
    smootherstep(0.26, 0.36, moist) *
    (1.0 - smootherstep(0.46, 0.56, moist)) *
    smootherstep(6.0, 14.0, dT) *
    (1.0 - smootherstep(0.32, 0.66, altNorm)) *
    hasBiosphere;
  let forestMask =
    smootherstep(0.40, 0.54, moist) *
    (1.0 - smootherstep(0.36, 0.74, altNorm)) *
    hasBiosphere;
  let borealCol = u.flora.rgb * vec3<f32>(0.62, 0.80, 0.88);
  let tropCol = u.flora.rgb * vec3<f32>(0.76, 1.12, 0.78);
  let forestCol = mix(
    mix(borealCol, u.flora.rgb, smootherstep(10.0, 18.0, dT)),
    tropCol,
    smootherstep(22.0, 30.0, dT)
  );
  let shrubCol = mix(u.landLow.rgb * 1.02, u.flora.rgb * 0.76, 0.34);
  let grassCol = mix(u.landLow.rgb * vec3<f32>(1.06, 1.04, 0.74), u.flora.rgb * vec3<f32>(1.14, 1.08, 0.68), 0.58);
  let tundraMask = (1.0 - smootherstep(-8.0, 6.0, dT)) * hasFreeze;
  let beachMask =
    (1.0 - smootherstep(0.0, 0.065, altNorm)) *
    hasOceanNow *
    (1.0 - isMolten) *
    (1.0 - landSnowMask * 0.7);
  let wetShoreMask = (1.0 - smootherstep(0.0, 0.015, altNorm)) * hasOceanNow * (1.0 - isMolten) * (1.0 - seaIceMask);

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
  landCol = landCol * (1.0 - wetShoreMask * 0.28);
  landCol = mix(landCol, mix(u.landHigh.rgb * 0.82, u.ice.rgb * 0.76, 0.42), tundraMask * 0.60);
  landCol = mix(landCol, u.ice.rgb, landSnowMask * (1.0 - cliffMask * 0.65));

  // Landform albedo tinting: alpine ridges, crater ejecta/bowls & smooth thermal fissures/ice lineae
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

  // Snap-invariant periodic metric detail (16 m, 4 m, 1 m) locked to planetary surface
  let mp = in.metricPos;
  let seed = u.planet.planetSeed;
  let fade16 = 1.0 - smoothstep(4500.0, 18000.0, dist);
  let fade4 = 1.0 - smoothstep(320.0, 3200.0, dist);
  let fade1 = 1.0 - smoothstep(20.0, 420.0, dist);

  let n16 = noise3DPeriodic(mp * 0.0625, 63, seed + 5101u) - 0.5;
  var n4: f32 = 0.0;
  var n1: f32 = 0.0;
  if (fade4 > 0.005) {
    n4 = noise3DPeriodic(mp * 0.25, 255, seed + 6101u) - 0.5;
  }
  if (fade1 > 0.005) {
    n1 = noise3DPeriodic(mp, 1023, seed + 7103u) - 0.5;
  }

  // Exposed bedrock strata on steep slopes (glacial cyan-blue ice on frozen cliffs)
  if (cliffMask > 0.01 && isNoSurface < 0.5) {
    let strataBand = sin(mp.y * 0.14 + n16 * 5.0 + n4 * 1.8) * 0.5 + 0.5;
    let bedrock = mix(u.landLow.rgb * 0.72, u.landHigh.rgb * 0.85, strataBand);
    let glacialWall = mix(vec3<f32>(0.24, 0.58, 0.82), u.ice.rgb * vec3<f32>(0.78, 0.95, 1.08), strataBand);
    let wallMat = mix(bedrock, glacialWall, clamp(landSnowMask * 0.92, 0.0, 1.0));
    landCol = mix(landCol, wallMat, cliffMask * 0.88);
  }

  let albedoDetail = n16 * 0.24 * fade16 + n4 * 0.18 * fade4 + n1 * 0.12 * fade1;
  landCol = landCol * clamp(1.0 + albedoDetail, 0.70, 1.30);

  // Submerged seabed material OR elevated polar ice-shelf cliff wall / snow plateau
  var biomeCol = landCol;
  if (submergedMask > 0.005) {
    let bedSand = sandTint * 0.78;
    let bedRock = mix(u.landHigh.rgb * 0.42, u.landLow.rgb * 0.36, 0.45);
    var seabedCol = mix(bedSand, bedRock, smootherstep(0.0, 0.22, depthNorm));
    if (isMolten > 0.5) {
      seabedCol = mix(u.landLow.rgb * 0.24, u.oceanDeep.rgb * 0.45, smootherstep(0.0, 0.35, depthNorm));
    } else if (depthNorm < 0.05 && seaIceMask < 0.5) {
      let cFade = (1.0 - smootherstep(0.0, 0.05, depthNorm)) * (1.0 - smoothstep(180.0, 1600.0, dist));
      let ct = u.cameraMeta.w * 0.9;
      let c1 = noise3DPeriodic(mp * 0.125 + vec3<f32>(ct * 0.25, 0.0, -ct * 0.18), 127, seed + 17011u);
      let c2 = noise3DPeriodic(mp * 0.25 + vec3<f32>(-ct * 0.20, ct * 0.15, ct * 0.22), 255, seed + 17327u);
      let caustic = smoothstep(0.56, 0.85, (c1 * 0.55 + c2 * 0.45)) * cFade * 0.42;
      seabedCol = seabedCol + vec3<f32>(caustic * 0.9, caustic * 1.0, caustic * 1.05);
    }
    let shelfTempOk = (1.0 - smootherstep(freezingK + 1.5, freezingK + 4.5, tempK)) * hasFreeze * (1.0 - isMolten);
    let aboveSeaIce = smootherstep(-0.25, 0.35, in.groundHeightM);
    let deepShelfSkirt = smootherstep(-16.0, -0.5, in.groundHeightM) * smootherstep(0.008, 0.03, depthNorm);
    let shelfVis = max(aboveSeaIce, deepShelfSkirt) * shelfTempOk;
    if (shelfVis > 0.01) {
      let iceStrata = sin(mp.y * 0.28 + n16 * 4.5 + n4 * 1.6) * 0.5 + 0.5;
      let iceCliffCol = mix(vec3<f32>(0.24, 0.58, 0.82), u.ice.rgb * vec3<f32>(0.78, 0.95, 1.08), iceStrata);
      let iceTopCol = mix(u.ice.rgb, vec3<f32>(0.95, 0.98, 1.0), 0.45) * clamp(1.0 + n16 * 0.12 * fade16, 0.88, 1.12);
      let shelfCol = mix(iceTopCol, iceCliffCol, cliffMask);
      seabedCol = mix(seabedCol, shelfCol, shelfVis);
    }
    biomeCol = mix(landCol, seabedCol, submergedMask);
  }
  if (isNoSurface > 0.5) {
    let bandT = smoothstep(0.28, 0.72, sin(in.dir3D.y * 18.0 + elev * 6.0) * 0.5 + 0.5);
    biomeCol = mix(u.oceanDeep.rgb, u.landLow.rgb, bandT);
  }

  // Close-up fragment micro-normal relief on solid land & submerged seabed
  if (isNoSurface < 0.5 && fade16 > 0.005) {
    let landW = mix(1.0, 0.55, submergedMask);
    let eDir = u.east.xyz;
    let nDir = u.north.xyz;
    var gX: f32 = 0.0;
    var gZ: f32 = 0.0;

    if (fade16 > 0.005) {
      let s16 = 0.0625;
      let gx = noise3DPeriodic((mp + eDir * 2.0) * s16, 63, seed + 5101u) - 0.5 - n16;
      let gz = noise3DPeriodic((mp + nDir * 2.0) * s16, 63, seed + 5101u) - 0.5 - n16;
      gX = gX - gx * 0.95 * fade16;
      gZ = gZ + gz * 0.95 * fade16;
    }
    if (fade4 > 0.005) {
      let s4f = 0.25;
      let gx = noise3DPeriodic((mp + eDir * 0.75) * s4f, 255, seed + 6101u) - 0.5 - n4;
      let gz = noise3DPeriodic((mp + nDir * 0.75) * s4f, 255, seed + 6101u) - 0.5 - n4;
      gX = gX - gx * 1.15 * fade4;
      gZ = gZ + gz * 1.15 * fade4;
    }
    if (fade1 > 0.005) {
      let gx = noise3DPeriodic(mp + eDir * 0.25, 1023, seed + 7103u) - 0.5 - n1;
      let gz = noise3DPeriodic(mp + nDir * 0.25, 1023, seed + 7103u) - 0.5 - n1;
      gX = gX - gx * 0.95 * fade1;
      gZ = gZ + gz * 0.95 * fade1;

      // Analytical 8 m periodic micro-crater dimples (1.4–3.2 m radius) on airless/thin worlds
      if (airlessK > 0.05 && submergedMask < 0.2 && isMolten < 0.5) {
        let q8 = mp * 0.125;
        let b8 = floor(q8);
        let bx8 = i32(b8.x);
        let by8 = i32(b8.y);
        let bz8 = i32(b8.z);
        let m8 = 127;
        let microSpawn = mix(0.0, 0.46, airlessK);
        var microAlb: f32 = 0.0;
        for (var dz: i32 = -1; dz <= 1; dz = dz + 1) {
          for (var dy: i32 = -1; dy <= 1; dy = dy + 1) {
            for (var dx: i32 = -1; dx <= 1; dx = dx + 1) {
              let ix = bx8 + dx;
              let iy = by8 + dy;
              let iz = bz8 + dz;
              let wx = ix & m8;
              let wy = iy & m8;
              let wz = iz & m8;
              if (hash3f(wx, wy, wz, seed + 14009u) > microSpawn) {
                continue;
              }
              let jit = hash3vec(wx, wy, wz, seed + 14207u) * 0.60 + vec3<f32>(0.20);
              let site = vec3<f32>(f32(ix), f32(iy), f32(iz)) + jit;
              let sizeH = hash3f(wx, wy, wz, seed + 14519u);
              let r8 = 0.175 + 0.225 * sizeH;
              let diff = q8 - site;
              let dist8 = length(diff);
              let uc = dist8 / r8;
              if (uc < 1.35) {
                // Exact derivatives of smooth quintic bowl & raised rim profile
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
                let gain8 = 0.14 * fade1 * airlessK * (0.6 + 0.7 * sizeH);
                gX = gX - dot(radDir, eDir) * dHdu * gain8;
                gZ = gZ + dot(radDir, nDir) * dHdu * gain8;
                let rim8 = sR1 * sR2;
                let bowl8 = 1.0 - tB * tB * tB * (tB * (tB * 6.0 - 15.0) + 10.0);
                microAlb = microAlb + (rim8 * 0.22 - bowl8 * 0.14) * fade1 * airlessK;
              }
            }
          }
        }
        biomeCol = biomeCol * clamp(1.0 + microAlb, 0.72, 1.28);
      }
    }
    N = normalize(N + vec3<f32>(gX, 0.0, gZ) * landW);
  }

  let L = normalize(u.sunDir.xyz);
  let ndl = max(0.0, dot(N, L));
  let dayFactor = smoothstep(-0.14, 0.28, L.y);
  let atmo = clamp(u.cameraMeta.y, 0.0, 1.0);
  let skyAmbient = mix(vec3<f32>(0.09, 0.10, 0.14), mix(u.skyHorizon.rgb, u.atmo.rgb, 0.35), dayFactor * atmo);
  let starTint = mix(vec3<f32>(1.0), u.starColor.rgb, 0.32);

  var lit = biomeCol * (skyAmbient * (0.28 + 0.32 * max(0.0, N.y)) + starTint * ndl * 1.24);

  // Volcanic caldera/channel/fissure lava (ocean molten surface lives on `terrainWater.wgsl`)
  if (lavaGlow > 0.01) {
    let magmaCol = mix(
      vec3<f32>(1.45, 0.34, 0.04),
      vec3<f32>(1.95, 1.25, 0.36),
      smoothstep(0.55, 1.0, lavaGlow)
    );
    lit = max(lit, magmaCol * lavaGlow);
  }

  // Gentle highlight roll-off so sunlit glacial ice slopes keep crisp shading detail
  lit = lit / (vec3<f32>(0.88) + lit * 0.32);

  // Aerial perspective distance fog + seamless far-edge horizon blend
  let fogT = smoothstep(u.extra.x * 0.14, u.extra.x, dist);
  let edgeFade = smoothstep(78000.0, 128000.0, dist);
  let atmoFogColor = mix(vec3<f32>(0.02, 0.032, 0.064), u.skyHorizon.rgb, dayFactor) * (0.35 + 0.65 * dayFactor);
  let horizonFallback = mix(vec3<f32>(0.012, 0.018, 0.036), atmoFogColor, clamp(atmo, 0.0, 1.0));
  lit = mix(lit, atmoFogColor, fogT * clamp(atmo * 0.92, 0.0, 0.92));
  lit = mix(lit, horizonFallback, edgeFade);

  return vec4<f32>(lit, 1.0);
}
