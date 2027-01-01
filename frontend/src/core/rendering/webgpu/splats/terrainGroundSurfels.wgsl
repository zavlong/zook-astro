// Zook Astro — Procedural 2DGS Planetary Terrain & 3D Grass Tuft Surfel Emitter (WGSL)
//
// Concatenated after `samplePlanet.wgsl` + `planetCellNoise.wgsl`.
// Emits oriented 32-byte 2DGS tangent surfels replacing polygon terrain Rings 0..5
// in `'full'` mode (`se.treeCfg.z == 1u`), AND upright 3D grass/moss tuft surfels
// on Rings 0..1 in both `'hybrid'` and `'full'` modes.
// Uses exactly 6 storage buffers (strictly <= WebGPU maxStorageBuffersPerShaderStage = 8).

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

struct SurfaceSplat {
  posAndRad: vec4<f32>,
  packed: vec4<u32>,
};

struct SurfaceEmitUniforms {
  counts: vec4<u32>,  // .x = maxSplats, .y = nearCanopyCap, .z = terrainSubDiv, .w = grassTufts
  treeCfg: vec4<u32>, // .x = lod0Puffs, .y = lod1Puffs, .z = fullTerrainMode, .w = ringCount
  env: vec4<f32>,     // .x = cloudCov, .y = timeSec, .z = sizeScale, .w = lodScale
  camMeta: vec4<f32>, // .x = hasBio, .y = hasLiquid, .z = isMolten, .w = isNoSurface
};

@group(0) @binding(0) var<uniform> u: TerrainUniforms;
@group(0) @binding(1) var<uniform> se: SurfaceEmitUniforms;
@group(0) @binding(2) var<storage, read> ringMeta: array<ClipmapRingMeta>;
@group(0) @binding(3) var<storage, read> bakedSamples: array<vec4<f32>>;
@group(0) @binding(4) var<storage, read> bakedLandforms: array<vec4<f32>>;
@group(0) @binding(5) var<storage, read> bakedNormals: array<vec4<f32>>;
@group(0) @binding(6) var<storage, read_write> surfaceSplatsOut: array<SurfaceSplat>;
@group(0) @binding(7) var<storage, read_write> surfaceCount: atomic<u32>;

fn grHash1(n: u32) -> f32 {
  var x = n;
  x = ((x >> 16u) ^ x) * 0x45d9f3bu;
  x = ((x >> 16u) ^ x) * 0x45d9f3bu;
  x = (x >> 16u) ^ x;
  return f32(x & 0x00ffffffu) / 16777216.0;
}

fn packGrSplat(
  pos: vec3<f32>,
  rad: f32,
  normalV: vec3<f32>,
  tanV: vec3<f32>,
  aspect: f32,
  rgb: vec3<f32>,
  rough: f32,
  kind: u32,
  ao: f32,
  spec: f32,
  seedU: f32
) -> SurfaceSplat {
  let n = normalize(normalV);
  let t = normalize(tanV);
  return SurfaceSplat(
    vec4<f32>(pos, rad),
    vec4<u32>(
      pack4x8snorm(vec4<f32>(n, clamp(aspect - 1.5, -1.0, 1.0))),
      pack4x8snorm(vec4<f32>(t, clamp(seedU * 2.0 - 1.0, -1.0, 1.0))),
      pack4x8unorm(vec4<f32>(clamp(rgb, vec3<f32>(0.0), vec3<f32>(1.0)), 1.0)),
      pack4x8unorm(vec4<f32>(clamp(rough, 0.0, 1.0), f32(kind) / 255.0, clamp(ao, 0.0, 1.0), clamp(spec, 0.0, 1.0)))
    )
  );
}

@compute @workgroup_size(8, 8, 1)
fn cs_emit_terrain_surface_splats(@builtin(global_invocation_id) gid: vec3<u32>) {
  let ringIdx = gid.z;
  if (ringIdx >= se.treeCfg.w || ringIdx >= 6u || se.camMeta.w > 0.5) {
    return;
  }
  let sub = max(1u, se.counts.z);
  let fullTerrain = se.treeCfg.z == 1u;
  // In Hybrid mode, emit strictly grass tufts on Rings 0..1 using lighter step size.
  let gridPerAxis = 64u * sub;
  if (gid.x >= gridPerAxis || gid.y >= gridPerAxis) {
    return;
  }

  let gx = gid.x / sub;
  let gz = gid.y / sub;
  if (ringIdx >= 1u && gx >= 17u && gx < 47u && gz >= 17u && gz < 47u) {
    return;
  }

  let rMeta = ringMeta[ringIdx];
  let cellSize = rMeta.originCellSkirt.z;
  let spacing = cellSize / f32(sub);
  let seed = u.planet.planetSeed;

  let h0 = grHash1(ringIdx * 1000003u + gid.y * 16381u + gid.x * 263u + seed);
  let h1 = grHash1(ringIdx * 2000003u + gid.y * 12289u + gid.x * 419u + seed + 71u);
  let h2 = grHash1(ringIdx * 3000017u + gid.y * 8191u + gid.x * 613u + seed + 197u);

  let uCell = (f32(gid.x) + 0.5 + (h0 - 0.5) * 0.68) / f32(sub);
  let vCell = (f32(gid.y) + 0.5 + (h1 - 0.5) * 0.68) / f32(sub);
  let localGX = uCell - 32.0;
  let localGZ = vCell - 32.0;

  let eastM = localGX * cellSize + rMeta.originCellSkirt.x;
  let northM = localGZ * cellSize + rMeta.originCellSkirt.y;

  // Bilinear sample from ring's 67x67 baked buffers (1-cell border means interior index + 1).
  let fx = uCell + 1.0;
  let fz = vCell + 1.0;
  let ix0 = clamp(u32(floor(fx)), 0u, 65u);
  let iz0 = clamp(u32(floor(fz)), 0u, 65u);
  let tx = fx - f32(ix0);
  let tz = fz - f32(iz0);

  let ringBase = ringIdx * 4489u;
  let i00 = ringBase + iz0 * 67u + ix0;
  let i10 = i00 + 1u;
  let i01 = i00 + 67u;
  let i11 = i01 + 1u;

  let s4 = mix(mix(bakedSamples[i00], bakedSamples[i10], tx), mix(bakedSamples[i01], bakedSamples[i11], tx), tz);
  let lf = mix(mix(bakedLandforms[i00], bakedLandforms[i10], tx), mix(bakedLandforms[i01], bakedLandforms[i11], tx), tz);
  let n4 = mix(mix(bakedNormals[i00], bakedNormals[i10], tx), mix(bakedNormals[i01], bakedNormals[i11], tx), tz);

  let anchorPos = vec3<f32>(eastM, s4.w, -northM);
  let relPos = anchorPos + u.tileRelCam.xyz;
  let camDist = length(relPos);

  // Strict frustum culling so 100% of our surfel budget paints visible ground.
  if (camDist > 8.0) {
    let clip = u.viewProj * vec4<f32>(relPos, 1.0);
    if (clip.w <= 0.1) {
      return;
    }
    let ndc = clip.xy / clip.w;
    if (abs(ndc.x) > 1.32 || abs(ndc.y) > 1.32) {
      return;
    }
  }

  let elev = clamp(s4.x, 0.0, 1.0);
  let tempK = s4.y;
  let moist = clamp(s4.z, 0.0, 1.0);
  let seaLevel = u.planet.seaLevel;
  let freezingK = u.sunDir.w;
  let hasBio = se.camMeta.x;
  let hasSea = se.camMeta.y > 0.5 && seaLevel > 0.001;
  let isMolten = se.camMeta.z;
  let hasFreeze = step(1.0, freezingK) * (1.0 - isMolten);
  let altNorm = clamp((elev - seaLevel) / max(0.01, 1.0 - seaLevel), 0.0, 1.0);
  let invR = 1.0 / max(u.anchorDir.w, 1000.0);
  let trueGroundM = s4.w + (eastM * eastM + northM * northM) * (0.5 * invR);
  let submerged = hasSea && trueGroundM < -0.1;

  let N = normalize(n4.xyz);
  let slope = clamp(n4.w, 0.0, 1.0);
  let cliffMask = smootherstep(0.14, 0.52, slope);

  // Biome shading aligned directly with `terrainPatch.wgsl`.
  let dT = select(tempK - 273.15, tempK - freezingK, hasFreeze > 0.5);
  let heatBioW = 1.0 - smootherstep(52.0, 74.0, dT);
  let snowBase = (1.0 - smootherstep(freezingK - 22.0, freezingK + 6.0, tempK)) * hasFreeze;
  let alpineSnow = smootherstep(0.50, 0.90, altNorm) * (1.0 - smootherstep(freezingK - 6.0, freezingK + 18.0, tempK)) * hasFreeze;
  let landSnow = clamp(snowBase * (0.42 + 0.68 * smootherstep(0.08, 0.55, moist)) + alpineSnow * 0.72, 0.0, 1.0);
  let aridMask = 1.0 - smootherstep(0.10, 0.28, moist);
  let grassMask = smootherstep(0.24, 0.36, moist) * (1.0 - smootherstep(0.46, 0.58, moist)) * smootherstep(4.0, 12.0, dT) * (1.0 - smootherstep(0.32, 0.68, altNorm)) * hasBio * heatBioW;
  let forestMask = smootherstep(0.40, 0.54, moist) * (1.0 - smootherstep(0.36, 0.74, altNorm)) * hasBio * heatBioW;
  let beachMask = select(0.0, (1.0 - smootherstep(0.0, 0.06, altNorm)) * (1.0 - landSnow * 0.7), hasSea && isMolten < 0.5);
  let wetShore = select(0.0, 1.0 - smoothstep(0.0, 2.2, abs(trueGroundM)), hasSea && isMolten < 0.5);

  let borealCol = u.flora.rgb * vec3<f32>(0.62, 0.80, 0.88);
  let tropCol = u.flora.rgb * vec3<f32>(0.76, 1.12, 0.78);
  let forestCol = mix(mix(borealCol, u.flora.rgb, smootherstep(10.0, 18.0, dT)), tropCol, smootherstep(22.0, 30.0, dT));
  let grassCol = mix(u.landLow.rgb * vec3<f32>(1.06, 1.04, 0.74), u.flora.rgb * vec3<f32>(1.14, 1.08, 0.68), 0.58);
  let sandCol = mix(u.landLow.rgb * 1.18, vec3<f32>(0.78, 0.73, 0.59), 0.45);
  let midCol = mix(u.landLow.rgb, u.landHigh.rgb, 0.45);

  var col = mix(u.landLow.rgb, u.landLow.rgb * vec3<f32>(1.16, 1.06, 0.86), aridMask * (1.0 - landSnow));
  col = mix(col, midCol, smootherstep(0.06, 0.42, altNorm));
  col = mix(col, u.landHigh.rgb, smootherstep(0.32, 0.74, altNorm));
  col = mix(col, grassCol, grassMask * (1.0 - landSnow) * (1.0 - cliffMask * 0.8));
  col = mix(col, forestCol, forestMask * (1.0 - landSnow) * (1.0 - cliffMask * 0.85));
  col = mix(col, sandCol, beachMask * 0.72);
  col = mix(col, u.ice.rgb, landSnow * (1.0 - cliffMask * 0.65));

  if (cliffMask > 0.05) {
    let strata = sin(trueGroundM * 0.22 + h2 * 3.0) * 0.5 + 0.5;
    let rock = mix(u.landLow.rgb * 0.68, u.landHigh.rgb * 0.86, strata);
    let iceWall = mix(vec3<f32>(0.24, 0.58, 0.82), u.ice.rgb, strata);
    col = mix(col, mix(rock, iceWall, landSnow * 0.9), cliffMask * 0.85);
  }
  if (submerged) {
    col = mix(sandCol * 0.72, u.oceanDeep.rgb * 0.65, clamp(-trueGroundM / 60.0, 0.0, 1.0));
  }
  if (lf.x > 0.05) {
    col = mix(col, vec3<f32>(1.0, 0.36, 0.08), clamp(lf.x, 0.0, 1.0));
  }
  col = col * (1.0 - wetShore * 0.24 + (h2 - 0.5) * 0.20);

  // Subtle planet-anchored micro-grain noise so close-up terrain surfels look crisp & tactile.
  let lp = u.east.xyz * eastM + u.north.xyz * northM + u.anchorDir.xyz * s4.w;
  let grain = noise3DPlanetCell(splitPlanetCell(u.anchorCell.xyz, u.anchorFrac.xyz, lp, 0u), seed + 7103u) - 0.5;
  col = clamp(col * (1.0 + grain * 0.24), vec3<f32>(0.0), vec3<f32>(1.0));

  let rough = mix(0.84, 0.20, max(wetShore, landSnow * 0.5));
  let spec = mix(0.08, 0.62, max(wetShore, landSnow * 0.45));
  let ao = clamp(0.82 + (1.0 - cliffMask) * 0.14 + grain * 0.16, 0.62, 1.0);
  let refV = select(vec3<f32>(1.0, 0.0, 0.0), vec3<f32>(0.0, 0.0, 1.0), abs(N.x) > 0.8);
  let tangent = normalize(cross(refV, N));

  if (fullTerrain) {
    let slot = atomicAdd(&surfaceCount, 1u);
    if (slot < se.counts.x) {
      let surfelRad = spacing * 1.28 * clamp(se.env.z, 0.5, 1.8);
      surfaceSplatsOut[slot] = packGrSplat(anchorPos, surfelRad, N, tangent, 0.92 + h0 * 0.18, col, rough, 0u, ao, spec, h2);
    }
  }

  // Upright 3D grass/moss tuft surfels on Rings 0..1 (both Hybrid and Full modes).
  if (ringIdx <= 1u && !submerged && landSnow < 0.35 && slope < 0.35 && camDist < 95.0) {
    let vegW = max(grassMask, forestMask) * (1.0 - cliffMask);
    let grassProb = clamp(vegW * (f32(se.counts.w) / f32(sub * sub)) * 1.35, 0.0, 0.82);
    if (vegW > 0.20 && h0 < grassProb) {
      let slot = atomicAdd(&surfaceCount, 1u);
      if (slot < se.counts.x) {
        let tuftRad = (0.20 + h1 * 0.26) * clamp(se.env.z, 0.5, 1.8);
        let tuftCol = mix(col, u.flora.rgb * vec3<f32>(1.08, 1.22, 0.72), 0.58) * (0.85 + h2 * 0.30);
        surfaceSplatsOut[slot] = packGrSplat(anchorPos, tuftRad, N, tangent, 1.0, tuftCol, 0.78, 2u, 0.92, 0.12, h1);
      }
    }
  }
}
