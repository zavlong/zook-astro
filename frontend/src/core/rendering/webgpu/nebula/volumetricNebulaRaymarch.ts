/**
 * Zook Astro — Deterministic Adaptive Multi-Surface Volumetric Raymarcher
 *
 * Implements all 6 Nebula Lab `wingsWebb` rendering mechanisms:
 *   1. Deterministic midpoint stepping (zero stochastic jitter)
 *   2. Adaptive near-torus/near-camera step shrinking (down to `0.26×` stride)
 *   3. Exact footprint-filtered `evalTentBand()` for 3 simultaneous SDF sheets
 *      (`dInner` lobe wall, nearest of 6 outer butterfly wings `dOuter`, folded `dFold`)
 *   4. Sub-step zero-crossing projection into `streamsTex` for pixel-crisp
 *      orange/gold branching lightning veins across turquoise inner cavities
 *   5. Nested `coreTex` ink-black dust knot silhouettes (36× chromatic extinction)
 *      in front of blazing golden rims & radial crepuscular light shafts
 *   6. Trapezoidal Beer-Lambert integration + `pow(1 - exp(-col), 0.56)` filmic lift
 */

import * as THREE from 'three';
import { MeshBasicNodeMaterial, type Storage3DTexture } from 'three/webgpu';
import {
  Break,
  Continue,
  Fn,
  If,
  Loop,
  abs,
  atan,
  cameraPosition,
  clamp,
  dot,
  exp,
  float,
  fract,
  int,
  length,
  max,
  min,
  mix,
  modelWorldMatrixInverse,
  normalize,
  positionLocal,
  pow,
  select,
  smoothstep,
  sqrt,
  texture3DLevel,
  textureLevel,
  uniform,
  vec2,
  vec3,
  vec4,
} from 'three/tsl';
import { CORE_HALF_EXTENT } from './volumetricNebulaCoreBake';
import { NURSERY_OB_STARS } from './volumetricNebulaLighting';
import {
  evalHighFreqGrit,
  evalJwstStar6Pt,
  evalOffsetAt,
  evalTentBand,
} from './volumetricNebulaRayHelpers';

export function createNebulaRaymarchUniforms() {
  return {
    uSteps: uniform(180),
    uStageMode: uniform(2, 'int'),
    uFineDetail: uniform(1.0),
    uTime: uniform(0),
    uMorphology: uniform(0, 'int'),
    uSeed: uniform(0),
    uDomainScale: uniform(new THREE.Vector3(1.55, 0.88, 0.88)),
    uInnerColor: uniform(new THREE.Color('#5ee7ff')),
    uOuterColor: uniform(new THREE.Color('#a864e8')),
    uAccentColor: uniform(new THREE.Color('#f5b84c')),
    uDustColor: uniform(new THREE.Color('#6b280c')),
    uEmissionScale: uniform(1.05),
    uDustScale: uniform(1.2),
    uExposure: uniform(1.05),
    uExcitation: uniform(0.63),
    uFilaments: uniform(0.73),
    uEmbedStars: uniform(1.0),
    uToneMapInline: uniform(0.0),
    uNearFadeStart: uniform(0.0),
    uNearFadeEnd: uniform(0.0),
  };
}

export type NebulaRaymarchUniforms = ReturnType<typeof createNebulaRaymarchUniforms>;

export function createVolumetricNebulaRaymarchMaterial(
  matterTex: Storage3DTexture,
  surfaceTex: Storage3DTexture,
  coreTex: Storage3DTexture,
  occupancyTex: Storage3DTexture,
  directLightTex: Storage3DTexture,
  illumTex: Storage3DTexture,
  noiseTex: THREE.Data3DTexture,
  streamsTex: THREE.DataTexture,
  u: NebulaRaymarchUniforms,
  depthTest = true
): MeshBasicNodeMaterial {
  const mat = new MeshBasicNodeMaterial();
  mat.side = THREE.BackSide;
  mat.transparent = true;
  mat.depthWrite = false;
  mat.depthTest = depthTest;
  mat.blending = THREE.CustomBlending;
  mat.blendEquation = THREE.AddEquation;
  mat.blendSrc = THREE.OneFactor;
  mat.blendDst = THREE.OneMinusSrcAlphaFactor;
  mat.blendEquationAlpha = THREE.AddEquation;
  mat.blendSrcAlpha = THREE.OneFactor;
  mat.blendDstAlpha = THREE.OneMinusSrcAlphaFactor;

  const coreExt = vec3(CORE_HALF_EXTENT[0], CORE_HALF_EXTENT[1], CORE_HALF_EXTENT[2]);
  const extChromatic = vec3(1.13, 1.38, 1.72);
  const invTwoPi = float(1 / (Math.PI * 2));

  const nebulaFragment = Fn(() => {
    const ro = modelWorldMatrixInverse.mul(vec4(cameraPosition, 1.0)).xyz.toConst();
    const rd = normalize(positionLocal.sub(ro)).toConst();

    const eps = float(0.00001);
    const sX = select(abs(rd.x).greaterThan(eps), rd.x, select(rd.x.lessThan(0.0), eps.negate(), eps));
    const sY = select(abs(rd.y).greaterThan(eps), rd.y, select(rd.y.lessThan(0.0), eps.negate(), eps));
    const sZ = select(abs(rd.z).greaterThan(eps), rd.z, select(rd.z.lessThan(0.0), eps.negate(), eps));
    const invRd = vec3(float(1.0).div(sX), float(1.0).div(sY), float(1.0).div(sZ)).toConst();

    const tMinV = vec3(-1.0).sub(ro).mul(invRd).toConst();
    const tMaxV = vec3(1.0).sub(ro).mul(invRd).toConst();
    const t0 = min(tMinV, tMaxV).toConst();
    const t1 = max(tMinV, tMaxV).toConst();
    const tEnter = max(float(0.0), max(t0.x, max(t0.y, t0.z))).toConst();
    const tExit = max(tEnter, min(t1.x, min(t1.y, t1.z))).toConst();
    const pathLen = tExit.sub(tEnter).toConst();

    const outColor = vec4(0.0).toVar();

    If(pathLen.greaterThan(0.001), () => {
      const stepsF = max(float(48.0), u.uSteps).toConst();
      const baseDt = pathLen.div(stepsF).toConst();
      // Deterministic midpoint start (ZERO jitter!) for razor-sharp SDF zero-crossings
      const tCur = tEnter.add(baseDt.mul(0.5)).toVar();

      const accumRgb = vec3(0.0).toVar();
      const trans = vec3(1.0).toVar();
      const prevIn = float(0.65).toVar();
      const prevOut = float(0.65).toVar();
      const prevFold = float(0.65).toVar();
      const prevPosW = vec3(0.0).toVar();
      const hasPrev = int(0).toVar();

      const tPrimary = max(float(0.0), dot(vec3(0.0).sub(ro), rd)).toConst();
      const primaryTrans = vec3(1.0).toVar();
      const primaryCaptured = int(0).toVar();

      const drift = vec3(u.uTime.mul(0.006), u.uTime.mul(0.003), u.uTime.mul(-0.005)).toConst();
      const isNebula = u.uMorphology.lessThan(int(5)).toConst();
      const isBipolar = u.uMorphology.equal(int(0)).toConst();
      const exciteMul = float(0.45).add(u.uExcitation.mul(1.15)).toConst();
      const filMul = float(0.32).add(u.uFilaments.mul(1.22)).toConst();

      Loop({ start: int(0), end: int(480), type: 'int', condition: '<' }, ({ i }) => {
        If(float(i).greaterThanEqual(stepsF).or(tCur.greaterThanEqual(tExit)), () => {
          Break();
        });
        If(max(trans.r, max(trans.g, trans.b)).lessThan(0.01), () => {
          Break();
        });
        If(primaryCaptured.equal(int(0)).and(tCur.greaterThanEqual(tPrimary)), () => {
          primaryTrans.assign(trans);
          primaryCaptured.assign(int(1));
        });

        const pUnit = ro.add(rd.mul(tCur)).toConst();
        const pW = pUnit.mul(u.uDomainScale).toConst();
        const uvw = clamp(pUnit.mul(0.5).add(0.5), vec3(0.002), vec3(0.998)).toConst();

        // Adaptive step refinement near central torus & camera
        const minDist = min(length(pW), tCur).toConst();
        const refine = select(isNebula, mix(float(0.28), float(1.0), smoothstep(0.06, 0.46, minDist)), float(1.0)).toConst();
        const dt = baseDt.mul(refine).toConst();

        // 4×4×4 brick empty-space skip
        const occ = texture3DLevel(occupancyTex, uvw, 0).w.toConst();
        If(occ.lessThan(0.012), () => {
          hasPrev.assign(int(0));
          tCur.addAssign(max(dt, baseDt.mul(1.8)));
          Continue();
        });

        const nearFade = select(
          u.uNearFadeEnd.greaterThan(0.01),
          smoothstep(u.uNearFadeStart, u.uNearFadeEnd, tCur.mul(float(80.0))),
          float(1.0)
        ).toConst();

        // Decode sqrt-packed matterTex (`rho`, `xi`, `veil`, `temp`)
        const mRaw = texture3DLevel(matterTex, uvw, 0).toConst();
        const rhoField = mRaw.r.mul(mRaw.r).mul(8.0).toConst();
        const xiField = mRaw.g.mul(mRaw.g).mul(4.0).toConst();
        const veilField = mRaw.b.mul(mRaw.b).mul(3.0).toConst();
        const temp = mRaw.a.toConst();

        // Mode 0: SOURCE (raw unshadowed volume)
        If(u.uStageMode.equal(int(0)), () => {
          const rawCol = mix(u.uOuterColor, u.uInnerColor, temp).toConst();
          const rawEmit = rawCol.mul(xiField.mul(0.75).add(veilField.mul(0.45))).mul(u.uEmissionScale).toConst();
          const rawDust = u.uDustColor.mul(rhoField.mul(0.22)).mul(u.uDustScale).toConst();
          const absorb = exp(vec3(rhoField.mul(0.55).add(xiField.mul(0.08))).mul(u.uDustScale).mul(dt.negate())).toConst();
          accumRgb.addAssign(trans.mul(rawEmit.add(rawDust)).mul(dt).mul(vec3(0.5).add(absorb.mul(0.5))).mul(nearFade));
          trans.mulAssign(absorb);
          hasPrev.assign(int(0));
          tCur.addAssign(dt);
          Continue();
        });

        // Decode 3 simultaneous surface SDFs + continuous threadPhase
        const sf = texture3DLevel(surfaceTex, uvw, 0).toConst();
        const curIn = sf.r.sub(0.5).div(2.6).toConst();
        const curOut = sf.g.sub(0.5).div(3.2).toConst();
        const curFold = sf.b.sub(0.5).div(3.2).toConst();
        const threadPhase = sf.a.toConst();

        const direct = texture3DLevel(directLightTex, uvw, 0).toConst();
        const illum = texture3DLevel(illumTex, uvw, 0).toConst();
        const directLum = illum.r.toConst();
        const portalLight = illum.b.toConst();
        const glaze = illum.a.toConst();

        const footprint = max(float(0.005), dt.mul(0.72)).toConst();
        const isFine = u.uStageMode.equal(int(2)).toConst();

        // Surface bands (skipped on galaxy-disk so spiral arms stay silky volumetric)
        const emitRgb = vec3(0.0).toVar();
        const dustAdd = float(0.0).toVar();
        const coreFireRgb = vec3(0.0).toVar();

        // Nested high-res `coreTex` ink-black dust knot silhouettes + golden inner fire
        const inCore = isNebula
          .and(abs(pW.x).lessThan(coreExt.x))
          .and(abs(pW.y).lessThan(coreExt.y))
          .and(abs(pW.z).lessThan(coreExt.z))
          .toConst();

        // Shadow extinction from nested `coreTex` (avoiding name clash with outer `coreExt` vec3!)
        const coreSigma = float(0.0).toVar();
        If(inCore, () => {
          const cUvw = clamp(pW.div(coreExt).mul(0.5).add(0.5), vec3(0.004), vec3(0.996)).toConst();
          const cRaw = texture3DLevel(coreTex, cUvw, 0).toConst();
          const rhoCore = cRaw.r.mul(cRaw.r).mul(12.0).toVar();
          const fireCore = cRaw.g.mul(cRaw.g).mul(4.0).toConst();
          const rayCore = cRaw.a.mul(cRaw.a).mul(4.0).toConst();

          If(isFine.and(rhoCore.greaterThan(0.18)), () => {
            const g = evalHighFreqGrit(pW, noiseTex, drift);
            rhoCore.mulAssign(float(0.36).add(g.grit.mul(2.15)).add(g.ridge.mul(0.95)));
          });

          // Ink-black silhouette clumps: high extinction (up to 42×), fiery golden crepuscular rays
          coreSigma.assign(rhoCore.mul(4.2));
          const goldFire = mix(u.uAccentColor, vec3(1.0, 0.86, 0.48), 0.52).toConst();
          coreFireRgb.assign(
            goldFire.mul(fireCore.mul(1.95).add(rayCore.mul(2.15)))
              .mul(float(0.32).add(direct.rgb.mul(1.65)))
              .mul(exciteMul)
          );
        });

        // 3 Analytic Sub-Step Membrane Integrals + Branching `streamsTex` Lightning Veins
        const innerBand = float(0.0).toVar();
        const outerBand = float(0.0).toVar();
        const foldBand = float(0.0).toVar();
        const veinRgb = vec3(0.0).toVar();

        If(hasPrev.equal(int(1)).and(u.uMorphology.notEqual(int(6))), () => {
          const wIn = select(isFine, float(0.0082), float(0.019)).toConst();
          const wOut = select(isFine, float(0.014), float(0.022)).toConst();
          innerBand.assign(evalTentBand(prevIn, curIn, wIn, footprint));
          outerBand.assign(evalTentBand(prevOut, curOut, wOut, footprint));
          foldBand.assign(evalTentBand(prevFold, curFold, float(0.007), footprint));

          // Sample 2D branching filament chart right at the inner membrane zero-crossing!
          If(isFine.and(isBipolar).and(min(abs(prevIn), abs(curIn)).lessThan(0.11)), () => {
            const frac = evalOffsetAt(prevIn, curIn).toConst();
            const pHit = mix(prevPosW, pW, frac).toConst();
            const angH = atan(pHit.z, pHit.y).toConst();
            const uS = clamp(pHit.x.mul(0.32).add(0.5), float(0.01), float(0.99)).toConst();
            const vS = fract(angH.mul(invTwoPi).add(0.5).add(threadPhase.sub(0.5).mul(0.09))).toConst();
            const st = textureLevel(streamsTex, vec2(uS, vS), float(0.0)).toConst();
            const spine = st.r.toConst();
            const narrow = st.g.toConst();
            const broad = st.b.toConst();
            const knots = st.a.toConst();

            const lightningCol = mix(u.uAccentColor, vec3(1.0, 0.56, 0.14), 0.52).toConst();
            const veinPower = innerBand.mul(float(0.95).add(0.85)).add(smoothstep(0.10, 0.01, abs(curIn)).mul(0.45)).toConst();
            const sharpSpine = pow(clamp(spine, 0.0, 1.0), float(1.45)).toConst();
            veinRgb.assign(
              lightningCol.mul(sharpSpine.mul(7.2).add(narrow.mul(2.15)).add(broad.mul(0.10)))
                .mul(veinPower)
                .mul(filMul)
                .mul(exciteMul)
                .mul(float(0.55).add(direct.w.mul(1.45)))
            );
            dustAdd.addAssign(knots.mul(innerBand).mul(2.4));
          });
        });

        // Deep saturated turquoise cavity so molten-gold veins pop cleanly; gossamer softly feathered outer wings
        const plasmaCol = mix(u.uOuterColor, u.uInnerColor, smoothstep(0.16, 0.68, temp)).toConst();
        const wingCol = mix(u.uOuterColor, vec3(0.56, 0.44, 0.96), 0.38).toConst();
        const rimGold = mix(u.uAccentColor, vec3(1.0, 0.90, 0.68), 0.48).toConst();
        const outerFeather = select(isNebula, float(1.0).sub(smoothstep(0.68, 0.99, length(pUnit))), float(1.0)).toConst();

        const volPlasma = plasmaCol.mul(xiField).mul(vec3(0.03).add(direct.rgb.mul(0.52)).add(glaze.mul(0.14))).mul(u.uEmissionScale).mul(exciteMul).mul(0.52).toConst();
        const glassWings = wingCol.mul(outerBand.mul(0.68).add(veilField.mul(0.08)))
          .mul(float(0.22).add(portalLight.mul(0.88)).add(glaze.mul(0.68)))
          .mul(u.uEmissionScale)
          .mul(outerFeather)
          .toConst();
        const innerSilk = mix(u.uInnerColor, rimGold, 0.38).mul(foldBand.mul(0.62).add(innerBand.mul(0.48)))
          .mul(float(0.22).add(directLum.mul(0.86)).add(glaze.mul(0.36)))
          .mul(exciteMul)
          .toConst();

        emitRgb.assign(volPlasma.add(glassWings).add(innerSilk).add(veinRgb).add(coreFireRgb));

        // Chromatic Beer-Lambert dust extinction (opaque front knots stay ink-black!)
        const totalRho = rhoField.add(dustAdd).toConst();
        const litFrac = smoothstep(0.10, 0.72, direct.w).toConst();
        const dustAlbedo = mix(u.uDustColor.mul(0.018), mix(u.uDustColor, u.uAccentColor, 0.58), litFrac).toConst();
        const dustLit = dustAlbedo.mul(direct.rgb.mul(1.45).add(portalLight.mul(0.22))).mul(totalRho).mul(u.uDustScale).toConst();

        const sigma = extChromatic.mul(totalRho.mul(u.uDustScale).add(coreSigma)).add(vec3(0.04).mul(xiField)).toConst();
        const absorb = exp(sigma.mul(dt.negate())).toConst();

        // Trapezoidal Beer-Lambert integration keeps dark dust front crisp
        const stepRad = emitRgb.add(dustLit).mul(dt).mul(nearFade).toConst();
        accumRgb.addAssign(trans.mul(stepRad).mul(vec3(0.5).add(absorb.mul(0.5))));
        trans.mulAssign(absorb);

        prevIn.assign(curIn);
        prevOut.assign(curOut);
        prevFold.assign(curFold);
        prevPosW.assign(pW);
        hasPrev.assign(int(1));
        tCur.addAssign(dt);
      });

      If(primaryCaptured.equal(int(0)), () => {
        primaryTrans.assign(trans);
      });

      // Embedded 6-point JWST diffraction stars attenuated by optical depth
      If(u.uEmbedStars.greaterThan(0.5), () => {
        If(u.uMorphology.equal(int(2)), () => {
          for (let s = 0; s < NURSERY_OB_STARS.length; s++) {
            const [sx, sy, sz, si] = NURSERY_OB_STARS[s];
            const starColor = s === 0 ? vec3(0.76, 0.90, 1.0) : s === 1 ? vec3(1.0, 0.94, 0.86) : vec3(0.82, 0.92, 1.0);
            accumRgb.addAssign(evalJwstStar6Pt(ro, rd, vec3(sx, sy, sz), starColor, si * 0.42, 0.42).mul(mix(trans, vec3(1.0), 0.35)));
          }
          accumRgb.addAssign(evalJwstStar6Pt(ro, rd, vec3(-0.22, -0.14, 0.10), vec3(1.0, 0.68, 0.34), 0.38, 0.36).mul(primaryTrans.mul(0.8).add(0.2)));
          accumRgb.addAssign(evalJwstStar6Pt(ro, rd, vec3(0.32, -0.06, -0.14), vec3(1.0, 0.76, 0.46), 0.30, 0.34).mul(primaryTrans.mul(0.75).add(0.25)));
        }).Else(() => {
          const starAtten = float(0.10).add(sqrt(max(float(0.0), dot(primaryTrans, vec3(0.33)))).mul(0.90)).toConst();
          accumRgb.addAssign(evalJwstStar6Pt(ro, rd, vec3(0.0), vec3(0.62, 0.88, 1.0), 1.45, 0.36).mul(starAtten));
        });
      });

      const scaled = accumRgb.mul(u.uExposure).toConst();
      const baseCurve = max(vec3(0.0), vec3(1.0).sub(exp(scaled.mul(-0.96)))).toConst();
      // Deep contrast filmic lift (`0.68`) keeps teal/violet silk vivid & dust clumps ink-black
      const nebTone = pow(baseCurve, vec3(0.68)).toConst();
      const spaceTone = pow(baseCurve, vec3(1.12)).toConst();
      const finalRgb = select(isNebula, nebTone, spaceTone).toConst();

      const meanTrans = dot(trans, vec3(0.28, 0.44, 0.28)).toConst();
      const lumLift = min(float(0.14), max(finalRgb.r, max(finalRgb.g, finalRgb.b)).mul(0.18)).toConst();
      outColor.assign(vec4(finalRgb, clamp(float(1.0).sub(meanTrans).add(lumLift), 0.0, 1.0)));
    });

    return outColor;
  });

  // Single evaluation per fragment (NEVER call nebulaFragment() twice!)
  mat.fragmentNode = nebulaFragment();
  return mat;
}
