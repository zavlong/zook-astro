// Zook Astro — Shared Coupled Multi-Band Storm Wind Field & Cantilever Sway (WGSL)
//
// Stateless pure wind & cantilever deformation library concatenated AFTER
// `samplePlanet.wgsl` + `planetCellNoise.wgsl` into solid tree meshes (`terrainTrees.wgsl`)
// and all 3DGS flora/grass/dust/cloud emitters (`terrainSplatsInit.ts`).
// Contains zero bindings and zero references to global `u` or `se`.

fn wfHash1(n: u32) -> f32 {
  var x = ((n >> 16u) ^ n) * 0x45d9f3bu;
  x = ((x >> 16u) ^ x) * 0x45d9f3bu;
  return f32(((x >> 16u) ^ x) & 0x00ffffffu) / 16777216.0;
}

fn wfWindDir(seed: u32) -> vec2<f32> {
  let ang = wfHash1(seed + 4127u) * 6.2831853;
  return vec2<f32>(cos(ang), sin(ang));
}

fn wfResolveWindDir(dirEN: vec2<f32>, seed: u32) -> vec2<f32> {
  let mag = length(dirEN);
  return select(wfWindDir(seed), dirEN / max(mag, 1e-5), mag > 0.05);
}

// Travelling manual `Space` gust shockwave front (steep leading edge + turbulent trailing wake).
fn wfEvalGustImpulse(posEN: vec2<f32>, camEN: vec2<f32>, windDir: vec2<f32>, timeSec: f32, gustTimes: vec4<f32>) -> f32 {
  let alongCam = dot(posEN - camEN, windDir);
  var imp: f32 = 0.0;
  for (var k: u32 = 0u; k < 4u; k = k + 1u) {
    let tTrig = select(select(select(gustTimes.x, gustTimes.y, k == 1u), gustTimes.z, k == 2u), gustTimes.w, k == 3u);
    let dt = timeSec - tTrig;
    if (dt > 0.0 && dt < 12.0) {
      let dFront = alongCam - (dt * 19.0 - 28.0);
      let frontK = select(0.0042, 0.0095, dFront > 0.0);
      imp = imp + exp(-dFront * dFront * frontK) * exp(-dt * 0.22) * 1.55;
    }
  }
  return clamp(imp, 0.0, 2.2);
}

// Coupled 3-band `#storm-meadow` wind field in East-North (`EN`) meters.
// `.xy` = coupled storm wind vector in `EN` coords; `.z` = scalar gust envelope `[0.0 .. 2.2]`.
fn wfEvalStormWind2D(
  posEN: vec2<f32>, camEN: vec2<f32>, windDir: vec2<f32>,
  timeSec: f32, windStr: f32, gustTimes: vec4<f32>, seed: u32
) -> vec3<f32> {
  let wStr = clamp(windStr, 0.0, 2.2);
  let speedNorm = pow(max(wStr, 0.0), 0.65);
  let wPerp = vec2<f32>(-windDir.y, windDir.x);
  let along = dot(posEN, windDir);
  let across = dot(posEN, wPerp);

  let vBand0 = 0.6 + speedNorm * 6.8;
  let vBand1 = 0.45 + speedNorm * 5.2;
  let vBand2 = 0.35 + speedNorm * 3.6;

  // Band 0: 24 m domain-warped macro squalls
  let p0 = vec3<f32>((along - timeSec * vBand0) / 24.0, across / 24.0, timeSec * (0.03 + speedNorm * 0.14));
  let nMacro = noise3D(p0, seed + 5101u);
  let warp = (nMacro - 0.5) * 1.45;
  let wave0 = 0.5 + 0.5 * sin((along - timeSec * (vBand0 * 1.06)) * 0.261799 + warp * 2.4);
  let sq0 = smoothstep(0.18, 0.88, nMacro * 0.72 + wave0 * 0.28);

  // Band 1: 9 m rolling gust waves carving dark bent troughs across grass & crowns
  let p1 = vec3<f32>((along - timeSec * vBand1) / 9.0 + warp * 0.65, across / 11.0 + warp * 0.45, timeSec * (0.05 + speedNorm * 0.24));
  let nRoll = noise3D(p1, seed + 5387u);
  let wave1 = 0.5 + 0.5 * sin((along - timeSec * (vBand1 * 1.04)) * 0.698132 + warp * 2.8 + (nRoll - 0.5) * 2.2);
  let band1 = smoothstep(0.14, 0.92, wave1 * 0.62 + nRoll * 0.38);

  // Band 2: 3.5 m chaotic cross-wind eddies + travelling manual Space gust shockwave
  let p2 = vec3<f32>((along - timeSec * vBand2) / 3.5, across / 3.5 + timeSec * (0.06 + speedNorm * 0.28), timeSec * (0.08 + speedNorm * 0.38));
  let nEddy = noise3D(p2, seed + 5741u);
  let eddyAlong = (nEddy - 0.5) * 0.85;
  let eddyCross = (nEddy - 0.5) * 1.45 + sin(across * 1.795196 + along * 0.42 - timeSec * (0.45 + speedNorm * 1.45) + warp * 3.1) * 0.42;
  let gustImp = wfEvalGustImpulse(posEN, camEN, windDir, timeSec, gustTimes);

  let alongMag = wStr * (0.48 + 0.96 * sq0 + 0.92 * band1 + eddyAlong * 0.38) + gustImp * 1.45;
  let crossMag = eddyCross * (wStr * 0.48 + gustImp * 0.34);
  let windVec = windDir * max(0.0, alongMag) + wPerp * crossMag;

  let baseEnv = 0.14 + 0.56 * sq0 + 0.62 * band1 + 0.22 * nEddy;
  let gustEnv = clamp(wStr * baseEnv + gustImp * 0.92, 0.0, 2.2);
  return vec3<f32>(windVec.x, windVec.y, gustEnv);
}

// Euler-Bernoulli cantilever beam bending in tree-local (pre-yaw) meters.
// Add directly to `lp = vec3(uPos.x * treeW, uPos.y * treeH, uPos.z * treeW)` BEFORE rotating by `yaw`.
fn wfEvalTreeCantileverSway(
  treePosEN: vec2<f32>, uPos: vec3<f32>, treeH: f32, treeW: f32, yaw: f32, tint: f32,
  timeSec: f32, atmo: f32, windStr: f32, seed: u32, camEN: vec2<f32>, gustTimes: vec4<f32>, isShrub: bool,
  windDirIn: vec2<f32>
) -> vec3<f32> {
  let yClamped = clamp(uPos.y, 0.0, 1.05);
  let trunkFlex = select(0.0, pow(yClamped, 1.85), yClamped > 1e-4);
  let rHoriz = length(uPos.xz);
  let rFlex = select(0.0, pow(rHoriz * 2.4, 1.65), rHoriz > 1e-4);
  let branchFlex = trunkFlex + rFlex * 0.48 * smoothstep(0.22, 0.68, yClamped);
  if (branchFlex <= 1e-5 || atmo <= 1e-4) { return vec3<f32>(0.0); }

  let wDir = wfResolveWindDir(windDirIn, seed);
  let wPerp = vec2<f32>(-wDir.y, wDir.x);
  let w3 = wfEvalStormWind2D(treePosEN, camEN, wDir, timeSec, windStr, gustTimes, seed);
  let gustEnv = w3.z;
  let wStr = clamp(windStr, 0.0, 2.2);
  let speedNorm = pow(max(wStr, 0.0), 0.65);

  // Height-dependent fundamental cantilever sway period (~4-7 s mature trees, ~3 s shrubs)
  let ph = tint * 12.56637;
  let omega = clamp(6.8 / pow(max(treeH, 2.5), 0.72), 0.65, 1.85) * (0.88 + 0.22 * speedNorm);
  let oscAmp = wStr * 0.18 + gustEnv * 0.28;
  let oscAlong = (sin(timeSec * omega + ph) * 0.65 + cos(timeSec * omega * 1.92 + ph * 1.7) * 0.35) * oscAmp;
  let oscCross = cos(timeSec * omega * 0.82 + ph * 1.3) * 0.52 * oscAmp;
  let limbWhip = sin(timeSec * (omega * 1.45) + ph * 2.3 + rHoriz * 3.5 + yClamped * 1.8) * 0.14 * oscAmp * smoothstep(0.25, 0.75, yClamped);
  let totalEN = w3.xy + wDir * (oscAlong + limbWhip) + wPerp * oscCross;

  // EN (vx, vy) -> world (vx, 0, -vy) -> inverse yaw local (wx*cy + wz*sy, 0, -wx*sy + wz*cy)
  let wx = totalEN.x; let wz = -totalEN.y;
  let cy = cos(yaw); let sy = sin(yaw);
  let locX = wx * cy + wz * sy;
  let locZ = -wx * sy + wz * cy;

  let stiffFac = clamp(0.88 / max(0.38, treeW / max(treeH, 1.0)), 0.72, 1.24);
  let ampM = max(treeH, 0.5) * 0.028 * stiffFac * clamp(atmo, 0.0, 1.0) * select(1.0, 0.28, isShrub) * branchFlex;
  let rawDx = locX * ampM; let rawDz = locZ * ampM;
  let maxDefl = max(treeH, 0.5) * 0.24;
  let dHoriz = length(vec2<f32>(rawDx, rawDz));
  let cScale = select(1.0, maxDefl / dHoriz, dHoriz > maxDefl);
  let dx = rawDx * cScale; let dz = rawDz * cScale;
  let dy = -0.22 * (dx * dx + dz * dz) / max(treeH, 1.0);
  return vec3<f32>(dx, dy, dz);
}
