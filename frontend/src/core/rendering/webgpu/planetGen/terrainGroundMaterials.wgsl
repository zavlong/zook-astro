// Zook Astro — Stage 5 Procedural Ground Material Texture Library (WGSL)
//
// Concatenated after `samplePlanet.wgsl` and `planetCellNoise.wgsl`, before `terrainPatch.wgsl`.
// Provides distinct, planet-anchored, distance-faded micro-textures per surface type:
//   - Grass / Savanna: crisp 12.5 cm blade tufts, 25 cm clumps, 4 m meadow patches, grazing sheen
//   - Forest Floor: damp humus patches, mossy cushions, dappled leaf-litter / needle speckles
//   - Sand / Beach: anisotropic wind-sculpted aeolian ripples + quartz grain (wet glossy near shore)
//   - Rock / Cliff / Scree: angular Voronoi fracture cracks, stratified rock ledges, mineral facets
//   - Snowpack: elongated sastrugi wind drifts + cool troughs + view-dependent crystal sun sparkle
//   - Glacial Blue Ice: faceted crystalline ice + Voronoi pressure cracks + glossy specular
//   - Tundra / Permafrost: frost-heave polygon cracks + crusty lichen mottling
//   - Submerged Seabed: gentle underwater sand ripples near shore & benthic cobbles in deeper water

struct GroundMaterialOut {
  albedoMul: vec3<f32>,
  albedoAdd: vec3<f32>,
  normalGrad: vec2<f32>,
  roughness: f32,
  specGain: f32,
  sparkle: f32,
};

// Exact sub-meter subdivision of a 1-meter `PlanetCellPos` (`mult = 4` -> 25 cm, `8` -> 12.5 cm).
// Zero large-`f32` precision loss because `cell` stays integer-anchored inside `[0, 1)`.
fn subSplitPlanetCell(c0: PlanetCellPos, mult: i32) -> PlanetCellPos {
  let scaled = c0.frac * f32(mult);
  let fl = floor(scaled);
  return PlanetCellPos(c0.cell * mult + vec3<i32>(fl), scaled - fl);
}

fn evalGroundMaterials(
  wGrass: f32,
  wForest: f32,
  wSand: f32,
  wRock: f32,
  wSnow: f32,
  wIce: f32,
  wTundra: f32,
  wWetShore: f32,
  wSubmerged: f32,
  aCell: vec3<i32>,
  aFrac: vec3<f32>,
  lp: vec3<f32>,
  eDir: vec3<f32>,
  nDir: vec3<f32>,
  groundHeightM: f32,
  depthNorm: f32,
  dist: f32,
  seed: u32,
  H: vec3<f32>,
  floraRgb: vec3<f32>,
  dT: f32
) -> GroundMaterialOut {
  let fade16 = 1.0 - smoothstep(3200.0, 16000.0, dist);
  let fade4 = 1.0 - smoothstep(280.0, 2600.0, dist);
  let fade1 = 1.0 - smoothstep(22.0, 420.0, dist);
  let fadeVor = 1.0 - smoothstep(18.0, 180.0, dist);
  let fadeSub = 1.0 - smoothstep(6.0, 78.0, dist);
  let ripFade = 1.0 - smoothstep(4.0, 26.0, dist);

  var accMul = vec3<f32>(0.0);
  var accAdd = vec3<f32>(0.0);
  var accGrad = vec2<f32>(0.0);
  var accRough: f32 = 0.0;
  var accSpec: f32 = 0.0;
  var accSpark: f32 = 0.0;
  var wSum: f32 = 0.0;

  // Shared coarse cell positions computed once when visible
  let c16 = splitPlanetCell(aCell, aFrac, lp, 4u);
  let c4 = splitPlanetCell(aCell, aFrac, lp, 2u);
  let c1 = splitPlanetCell(aCell, aFrac, lp, 0u);
  let n16 = noise3DPlanetCell(c16, seed + 5101u) - 0.5;
  var n4: f32 = 0.0;
  var n1: f32 = 0.0;
  if (fade4 > 0.005) {
    n4 = noise3DPlanetCell(c4, seed + 6101u) - 0.5;
  }
  if (fade1 > 0.005) {
    n1 = noise3DPlanetCell(c1, seed + 7103u) - 0.5;
  }

  // 1. Grass / Savanna — fine 12.5 cm blade tufts + 25 cm clumps + 4 m meadow patches
  if (wGrass > 0.01) {
    var gMul = vec3<f32>(1.0 + n16 * 0.24 * fade16 + n4 * 0.20 * fade4);
    var gGrad = vec2<f32>(0.0);
    if (fade4 > 0.005) {
      let patchTint = mix(vec3<f32>(0.88, 1.04, 0.80), vec3<f32>(1.10, 1.06, 0.72), clamp(n4 + 0.5, 0.0, 1.0));
      gMul = gMul * mix(vec3<f32>(1.0), patchTint, 0.55 * fade4);
    }
    if (fade1 > 0.005) {
      let clump = noise3DPlanetCell(subSplitPlanetCell(c1, 2), seed + 21011u) - 0.5;
      gMul = gMul * (1.0 + clump * 0.28 * fade1);
      gGrad = gGrad + vec2<f32>(clump * 0.42, n1 * 0.36) * fade1;
    }
    if (fadeSub > 0.005) {
      let cBlade = subSplitPlanetCell(c1, 8);
      let cClump = subSplitPlanetCell(c1, 4);
      let b1 = noise3DPlanetCell(cBlade, seed + 21107u);
      let b2 = noise3DPlanetCell(cClump, seed + 21211u);
      let tuft = smoothstep(0.32, 0.82, b1 * 0.62 + b2 * 0.38);
      let bladeCol = mix(vec3<f32>(0.74, 0.82, 0.68), vec3<f32>(1.18, 1.24, 0.84), tuft);
      gMul = gMul * mix(vec3<f32>(1.0), bladeCol, fadeSub * 0.82);
      let bDx = noise3DPlanetCell(subSplitPlanetCell(splitPlanetCell(aCell, aFrac, lp + eDir * 0.14, 0u), 8), seed + 21107u) - b1;
      let bDz = noise3DPlanetCell(subSplitPlanetCell(splitPlanetCell(aCell, aFrac, lp + nDir * 0.14, 0u), 8), seed + 21107u) - b1;
      gGrad = gGrad + vec2<f32>(-bDx, bDz) * (1.65 * fadeSub);
    }
    accMul = accMul + gMul * wGrass;
    accGrad = accGrad + gGrad * wGrass;
    accRough = accRough + 0.84 * wGrass;
    accSpec = accSpec + 0.04 * wGrass;
    wSum = wSum + wGrass;
  }

  // 2. Forest Floor — damp dark humus soil, mossy cushions & dappled leaf-litter speckles
  if (wForest > 0.01) {
    var fMul = vec3<f32>(1.0 + n16 * 0.22 * fade16);
    var fGrad = vec2<f32>(0.0);
    if (fade4 > 0.005) {
      let moss = smoothstep(0.12, 0.58, n4 + 0.35);
      fMul = fMul * mix(vec3<f32>(0.78, 0.72, 0.64), vec3<f32>(0.88, 1.08, 0.76), moss * 0.68 * fade4);
    }
    if (fade1 > 0.005) {
      let soilPatch = noise3DPlanetCell(subSplitPlanetCell(c1, 2), seed + 22013u);
      let humus = mix(vec3<f32>(0.68, 0.60, 0.52), vec3<f32>(1.06, 1.04, 0.90), soilPatch);
      fMul = fMul * mix(vec3<f32>(1.0), humus, 0.62 * fade1);
      fGrad = fGrad + vec2<f32>((soilPatch - 0.5) * 0.45, n1 * 0.40) * fade1;
    }
    if (fadeSub > 0.005) {
      let cLitter = subSplitPlanetCell(c1, 8);
      let litter = noise3DPlanetCell(cLitter, seed + 22129u);
      let twig = smoothstep(0.68, 0.92, litter);
      let leafSpeck = mix(vec3<f32>(0.74, 0.64, 0.50), vec3<f32>(1.22, 1.04, 0.70), twig);
      fMul = fMul * mix(vec3<f32>(1.0), leafSpeck, 0.68 * fadeSub);
      fGrad = fGrad + vec2<f32>((litter - 0.5) * 0.95, (noise3DPlanetCell(subSplitPlanetCell(c1, 4), seed + 22247u) - 0.5) * 0.75) * fadeSub;
    }
    // Nyquist-safe distant forest canopy:
    //   - 16 m Voronoi crowns strictly below 1,750 m (eliminates Overview dot-grid moiré!)
    //   - Smooth multi-octave fBm woodland stands (64 m + 256 m) carrying cleanly to 45 km.
    let aerialW = smoothstep(120.0, 420.0, dist) * (1.0 - smoothstep(18000.0, 45000.0, dist));
    if (aerialW > 0.005) {
      let oct1W = smoothstep(120.0, 420.0, dist) * (1.0 - smoothstep(650.0, 1750.0, dist));
      let macroW = smoothstep(500.0, 1500.0, dist);
      let stand64W = 1.0 - smoothstep(4500.0, 9500.0, dist);
      let n64 = noise3DPlanetCell(splitPlanetCell(aCell, aFrac, lp, 6u), seed + 22817u);
      let n256 = noise3DPlanetCell(splitPlanetCell(aCell, aFrac, lp, 8u), seed + 23173u);
      let groveVal = mix(n256, n64 * 0.62 + n256 * 0.38, stand64W);

      let greenDom = clamp((floraRgb.g - max(floraRgb.r, floraRgb.b)) * 4.0, 0.0, 1.0);
      let borealT = 1.0 - smoothstep(8.0, 15.0, dT);
      let tropT = smoothstep(22.0, 29.0, dT);

      var shadeFactor = mix(0.76, 1.12, smoothstep(0.24, 0.78, groveVal));
      var varT = groveVal;
      if (oct1W > 0.01) {
        let v16 = evalPlanetCellVoronoi3D(c16, seed + 22511u);
        let crownDome = 1.0 - smoothstep(0.08, 0.56, v16.x);
        let shadowGap = mix(0.48, 1.14, smoothstep(0.0, 0.24, v16.w) * (0.45 + 0.55 * crownDome));
        shadeFactor = mix(shadeFactor, shadowGap, oct1W);
        varT = mix(varT, v16.y, oct1W);
        let vCanX = evalPlanetCellVoronoi3D(splitPlanetCell(aCell, aFrac, lp + eDir * 2.2, 4u), seed + 22511u).x;
        let vCanZ = evalPlanetCellVoronoi3D(splitPlanetCell(aCell, aFrac, lp + nDir * 2.2, 4u), seed + 22511u).x;
        fGrad = mix(fGrad, vec2<f32>(-(vCanX - v16.x), (vCanZ - v16.x)) * 1.45, aerialW * oct1W * 0.75);
      }

      let autumnHue = mix(vec3<f32>(1.18, 0.96, 0.62), vec3<f32>(1.24, 0.68, 0.48), smoothstep(0.58, 0.95, varT));
      let tempHue = mix(vec3<f32>(0.84, 0.98, 0.88), mix(vec3<f32>(1.08, 1.02, 0.82), autumnHue, greenDom * 0.72), smoothstep(0.36, 0.92, varT));
      let crownHue = mix(mix(tempHue, vec3<f32>(0.76, 0.90, 0.98), borealT * 0.75), vec3<f32>(0.78, 1.12, 0.82), tropT * 0.70);
      fMul = mix(fMul, crownHue * shadeFactor, aerialW * mix(0.68, 0.82, max(oct1W, macroW * 0.6)));
    }
    accMul = accMul + fMul * wForest;
    accGrad = accGrad + fGrad * wForest;
    accRough = accRough + 0.88 * wForest;
    accSpec = accSpec + 0.03 * wForest;
    wSum = wSum + wForest;
  }

  // 3. Sand / Beach — anisotropic wind-sculpted aeolian ripples + quartz grain sparkle
  if (wSand > 0.01) {
    var sMul = vec3<f32>(1.0 + n16 * 0.14 * fade16 + n4 * 0.12 * fade4);
    var sGrad = vec2<f32>(0.0);
    var sSpark: f32 = 0.0;
    if (ripFade > 0.005) {
      let warp = n4 * 1.45 + n1 * 0.55;
      let ripPhase = planetWavePhase(c1, vec3<f32>(1.0, 0.0, 1.0)) + warp;
      let rip = sin(ripPhase);
      let ripSlope = cos(ripPhase);
      let ripTint = mix(0.92, 1.08, rip * 0.5 + 0.5);
      sMul = sMul * mix(1.0, ripTint, ripFade * 0.65);
      sGrad = sGrad + vec2<f32>(-ripSlope * 0.28, -ripSlope * 0.28) * ripFade;
    }
    if (fadeSub > 0.005) {
      let grain = noise3DPlanetCell(subSplitPlanetCell(c1, 8), seed + 23017u);
      sMul = sMul * (1.0 + (grain - 0.5) * 0.18 * fadeSub);
      let qGlint = pow(max(0.0, grain - 0.72) / 0.28, 3.0) * pow(max(0.0, H.y), 14.0);
      sSpark = qGlint * fadeSub * 0.55;
    }
    let sRough = mix(0.74, 0.16, wWetShore);
    let sSpec = mix(0.06, 0.72, wWetShore);
    accMul = accMul + sMul * wSand;
    accGrad = accGrad + sGrad * wSand;
    accRough = accRough + sRough * wSand;
    accSpec = accSpec + sSpec * wSand;
    accSpark = accSpark + sSpark * wSand;
    wSum = wSum + wSand;
  }

  // 4. Rock / Cliff / Alpine Scree / Regolith — Voronoi fracture cracks + rock strata
  if (wRock > 0.01) {
    let strata = sin(groundHeightM * 0.52 + n16 * 5.2 + n4 * 2.6) * 0.5 + 0.5;
    var rMul = vec3<f32>(mix(0.80, 1.16, strata) * (1.0 + n16 * 0.22 * fade16));
    var rGrad = vec2<f32>(0.0);
    if (fadeVor > 0.005) {
      let c2 = splitPlanetCell(aCell, aFrac, lp, 1u);
      let v2 = evalPlanetCellVoronoi3D(c2, seed + 24019u);
      let crackWarp = n4 * 0.08 + n1 * 0.04;
      let crack = 1.0 - smoothstep(0.0, 0.11, max(0.0, v2.w + crackWarp));
      let slabVar = mix(0.86, 1.14, v2.y);
      rMul = rMul * mix(1.0, slabVar * (1.0 - crack * 0.30), fadeVor);
      let v2X = evalPlanetCellVoronoi3D(splitPlanetCell(aCell, aFrac, lp + eDir * 0.28, 1u), seed + 24019u).w;
      let v2Z = evalPlanetCellVoronoi3D(splitPlanetCell(aCell, aFrac, lp + nDir * 0.28, 1u), seed + 24019u).w;
      rGrad = rGrad + vec2<f32>(-(v2X - v2.w), (v2Z - v2.w)) * (1.65 * fadeVor);
    } else if (fade4 > 0.005) {
      rMul = rMul * (1.0 + n4 * 0.24 * fade4);
    }
    if (fadeSub > 0.005) {
      let grit = noise3DPlanetCell(subSplitPlanetCell(c1, 4), seed + 24133u) - 0.5;
      rMul = rMul * (1.0 + grit * 0.22 * fadeSub);
      rGrad = rGrad + vec2<f32>(grit * 0.75, -grit * 0.65) * fadeSub;
    }
    accMul = accMul + rMul * wRock;
    accGrad = accGrad + rGrad * wRock;
    accRough = accRough + 0.78 * wRock;
    accSpec = accSpec + 0.08 * wRock;
    wSum = wSum + wRock;
  }

  // 5. Snow — smooth sastrugi wind drifts + cool cyan troughs + crisp crystal sun sparkle
  if (wSnow > 0.01) {
    let drift = sin(planetWavePhase(c16, vec3<f32>(1.0, 0.0, 1.0)) + n16 * 3.8) * 0.5 + 0.5;
    let snowMul = mix(vec3<f32>(0.87, 0.93, 1.02), vec3<f32>(1.06, 1.07, 1.08), drift * fade16 + 0.5 * (1.0 - fade16));
    var snGrad = vec2<f32>((drift - 0.5) * 0.24 * fade16, n4 * 0.20 * fade4);
    var snSpark: f32 = 0.0;
    if (fadeSub > 0.005) {
      let cSpark = subSplitPlanetCell(c1, 8);
      let spH = noise3DPlanetCell(cSpark, seed + 25013u);
      let glint = smoothstep(0.86, 0.99, spH) * pow(max(0.0, H.y), 10.0);
      snSpark = glint * fadeSub * 1.45;
      snGrad = snGrad + vec2<f32>((spH - 0.5) * 0.22, - (spH - 0.5) * 0.22) * fadeSub;
    }
    accMul = accMul + snowMul * wSnow;
    accAdd = accAdd + vec3<f32>(0.02, 0.03, 0.05) * (1.0 - drift) * fade16 * wSnow;
    accGrad = accGrad + snGrad * wSnow;
    accRough = accRough + 0.46 * wSnow;
    accSpec = accSpec + 0.34 * wSnow;
    accSpark = accSpark + snSpark * wSnow;
    wSum = wSum + wSnow;
  }

  // 6. Glacial Blue Ice — smooth crystalline facets, pressure cracks & glossy sheen
  if (wIce > 0.01) {
    var iMul = vec3<f32>(0.90, 1.02, 1.12);
    var iGrad = vec2<f32>(n4 * 0.18 * fade4, -n4 * 0.14 * fade4);
    if (fadeVor > 0.005) {
      let vIce = evalPlanetCellVoronoi3D(c1, seed + 26029u);
      let crack = 1.0 - smoothstep(0.015, 0.12, vIce.w);
      iMul = mix(iMul * mix(0.88, 1.14, vIce.y), vec3<f32>(0.36, 0.72, 0.96), crack * 0.78 * fadeVor);
      let vIX = evalPlanetCellVoronoi3D(splitPlanetCell(aCell, aFrac, lp + eDir * 0.22, 0u), seed + 26029u).w;
      let vIZ = evalPlanetCellVoronoi3D(splitPlanetCell(aCell, aFrac, lp + nDir * 0.22, 0u), seed + 26029u).w;
      iGrad = iGrad + vec2<f32>(-(vIX - vIce.w), (vIZ - vIce.w)) * (2.2 * fadeVor);
    }
    accMul = accMul + iMul * wIce;
    accGrad = accGrad + iGrad * wIce;
    accRough = accRough + 0.20 * wIce;
    accSpec = accSpec + 0.78 * wIce;
    wSum = wSum + wIce;
  }

  // 7. Tundra / Permafrost — frost-heave polygon cracks + crusty lichen mottling
  if (wTundra > 0.01) {
    var tMul = vec3<f32>(1.0 + n16 * 0.18 * fade16 + n4 * 0.16 * fade4);
    var tGrad = vec2<f32>(0.0);
    if (fadeVor > 0.005) {
      let vTun = evalPlanetCellVoronoi3D(splitPlanetCell(aCell, aFrac, lp, 2u), seed + 27011u);
      let furrow = 1.0 - smoothstep(0.03, 0.18, vTun.w);
      let lichen = mix(vec3<f32>(0.78, 0.76, 0.68), vec3<f32>(0.96, 1.04, 0.86), vTun.y);
      tMul = tMul * mix(vec3<f32>(1.0), lichen * (1.0 - furrow * 0.34), fadeVor);
      tGrad = tGrad + vec2<f32>((vTun.w - 0.35) * 0.52, n1 * 0.38) * fadeVor;
    }
    accMul = accMul + tMul * wTundra;
    accGrad = accGrad + tGrad * wTundra;
    accRough = accRough + 0.86 * wTundra;
    accSpec = accSpec + 0.04 * wTundra;
    wSum = wSum + wTundra;
  }

  // 8. Submerged Seabed — gentle underwater ripples in shallows, benthic cobbles deeper
  if (wSubmerged > 0.01) {
    var bMul = vec3<f32>(1.0 + n16 * 0.18 * fade16);
    var bGrad = vec2<f32>(0.0);
    let shallowW = 1.0 - smoothstep(0.02, 0.18, depthNorm);
    if (fade1 > 0.005) {
      let cobble = noise3DPlanetCell(subSplitPlanetCell(c1, 2), seed + 28019u);
      var subBase = 0.86 + cobble * 0.28;
      var subGradX = 0.0;
      if (ripFade > 0.005) {
        let ripPh = planetWavePhase(c1, vec3<f32>(1.0, 0.0, 1.0)) + n4 * 2.4 + n1 * 0.9;
        let ripCol = mix(0.95, 1.05, sin(ripPh) * 0.5 + 0.5);
        subBase = mix(subBase, ripCol, shallowW * ripFade);
        subGradX = cos(ripPh) * 0.14 * shallowW * ripFade;
      }
      bMul = bMul * subBase;
      bGrad = bGrad + vec2<f32>(subGradX, (cobble - 0.5) * 0.36 * (1.0 - shallowW)) * fade1;
    }
    accMul = accMul + bMul * wSubmerged;
    accGrad = accGrad + bGrad * wSubmerged;
    accRough = accRough + 0.65 * wSubmerged;
    accSpec = accSpec + 0.12 * wSubmerged;
    wSum = wSum + wSubmerged;
  }

  let invW = 1.0 / max(wSum, 1e-4);
  return GroundMaterialOut(
    accMul * invW,
    accAdd * invW,
    accGrad * invW,
    clamp(accRough * invW, 0.14, 0.96),
    clamp(accSpec * invW, 0.02, 1.0),
    accSpark * invW
  );
}
