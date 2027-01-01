/**
 * Zook Astro — Analytical Thin-Sheet Volumetric Nebula Raymarcher (WebGPU TSL)
 *
 * Renders a `BoxGeometry(2, 2, 2)` (`THREE.BackSide`) that works seamlessly
 * whether the camera is orbiting outside OR flying right inside the nebula.
 *
 * Features:
 *   - Per-pixel interleaved gradient noise jitter (zero slice banding)
 *   - 40×32×32 coarse occupancy empty-space skipping
 *   - 3 live inspection stages:
 *       0 = Source (raw 3D baked matter density/ionization)
 *       1 = Relit  (chromatic Beer-Lambert shadows + bounce + smooth thin sheets)
 *       2 = Fine   (64³ tileable 3D turbulence + radial outflow filament advection)
 *   - Exact analytical `ribbonIntegral(d0, d1, w)` for flicker-free ionization rims
 *   - Embedded stars occluded by ray optical depth + 4-point JWST diffraction flares
 *   - Premultiplied-alpha compositing + inline filmic OR bloom-ready HDR output
 */

import * as THREE from 'three';
import { MeshBasicNodeMaterial, type Node, type Storage3DTexture } from 'three/webgpu';
import {
  Break,
  Continue,
  Fn,
  If,
  Loop,
  abs,
  cameraPosition,
  clamp,
  dot,
  exp,
  float,
  int,
  interleavedGradientNoise,
  max,
  min,
  mix,
  modelWorldMatrixInverse,
  normalize,
  positionLocal,
  pow,
  screenCoordinate,
  select,
  smoothstep,
  sqrt,
  texture3DLevel,
  uniform,
  vec3,
  vec4,
} from 'three/tsl';
import { NURSERY_OB_STARS } from './volumetricNebulaLighting';

export function createNebulaRaymarchUniforms() {
  return {
    uSteps: uniform(96),
    uStageMode: uniform(2, 'int'),
    uFineDetail: uniform(1.0),
    uTime: uniform(0),
    uMorphology: uniform(0, 'int'),
    uSeed: uniform(0),
    uInnerColor: uniform(new THREE.Color('#7be8ff')),
    uOuterColor: uniform(new THREE.Color('#c084fc')),
    uAccentColor: uniform(new THREE.Color('#fbbf24')),
    uDustColor: uniform(new THREE.Color('#9a4618')),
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

/** Closed-form average of `(1 + (d/w)²)^(-3/2)` over linear segment `[d0, d1]`. */
function evalRibbonIntegral(d0: Node<'float'>, d1: Node<'float'>, w: Node<'float'>) {
  const invW = float(1.0).div(w).toConst();
  const a = d0.mul(invW).toConst();
  const b = d1.mul(invW).toConst();
  const fa = a.div(sqrt(float(1.0).add(a.mul(a)))).toConst();
  const fb = b.div(sqrt(float(1.0).add(b.mul(b)))).toConst();
  const span = b.sub(a).toConst();
  const mid = a.add(b).mul(0.5).toConst();
  const exact = fb.sub(fa).div(select(abs(span).greaterThan(0.0002), span, float(1.0))).toConst();
  const pointVal = pow(float(1.0).add(mid.mul(mid)), float(-1.5)).toConst();
  return clamp(select(abs(span).greaterThan(0.0002), exact, pointVal), 0.0, 1.0);
}

/** Analytical star core + airy halo + 4-point JWST diffraction spikes. */
function evalJwstStar(
  ro: Node<'vec3'>,
  rd: Node<'vec3'>,
  starPos: Node<'vec3'>,
  starColor: Node<'vec3'>,
  brightness: number,
  radiusScale: number
) {
  const toStar = starPos.sub(ro).toConst();
  const tAlong = dot(toStar, rd).toConst();
  const closestPt = ro.add(rd.mul(max(tAlong, 0.0))).toConst();
  const perp = closestPt.sub(starPos).toConst();
  const distSq = dot(perp, perp).toConst();

  // Build ray-perpendicular 2D frame rotated by 15 deg for JWST flare aesthetics
  const worldUp = select(abs(rd.y).lessThan(0.9), vec3(0, 1, 0), vec3(1, 0, 0)).toConst();
  const rawU = normalize(vec3(
    worldUp.y.mul(rd.z).sub(worldUp.z.mul(rd.y)),
    worldUp.z.mul(rd.x).sub(worldUp.x.mul(rd.z)),
    worldUp.x.mul(rd.y).sub(worldUp.y.mul(rd.x))
  )).toConst();
  const rawV = vec3(
    rd.y.mul(rawU.z).sub(rd.z.mul(rawU.y)),
    rd.z.mul(rawU.x).sub(rd.x.mul(rawU.z)),
    rd.x.mul(rawU.y).sub(rd.y.mul(rawU.x))
  ).toConst();

  const c15 = float(0.9659258);
  const s15 = float(0.2588190);
  const uProj = dot(perp, rawU).toConst();
  const vProj = dot(perp, rawV).toConst();
  const rx = abs(uProj.mul(c15).sub(vProj.mul(s15))).div(radiusScale).toConst();
  const ry = abs(uProj.mul(s15).add(vProj.mul(c15))).div(radiusScale).toConst();

  const core = exp(distSq.div(radiusScale * radiusScale).mul(-1800.0)).mul(4.2).toConst();
  const halo = exp(distSq.div(radiusScale * radiusScale).mul(-140.0)).mul(0.38).toConst();
  const spikeX = exp(ry.mul(ry).mul(-3800.0)).mul(exp(rx.mul(-9.5))).mul(0.95).toConst();
  const spikeY = exp(rx.mul(rx).mul(-3800.0)).mul(exp(ry.mul(-9.5))).mul(0.95).toConst();
  const inFront = select(tAlong.greaterThan(0.0), float(1.0), float(0.0)).toConst();

  return starColor.mul(core.add(halo).add(spikeX).add(spikeY)).mul(brightness).mul(inFront);
}

export function createVolumetricNebulaRaymarchMaterial(
  matterTex: Storage3DTexture,
  occupancyTex: Storage3DTexture,
  directLightTex: Storage3DTexture,
  illumTex: Storage3DTexture,
  noiseTex: THREE.Data3DTexture,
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

  const extChromatic = vec3(0.86, 1.32, 2.02);
  const nebulaFragment = Fn(() => {
    // Object-space ray inside [-1, 1]^3 bounding box
    const ro = modelWorldMatrixInverse.mul(vec4(cameraPosition, 1.0)).xyz.toConst();
    const rd = normalize(positionLocal.sub(ro)).toConst();

    // Safe slab intersection against [-1, 1]^3
    const eps = float(0.00001);
    const safeRdX = select(abs(rd.x).greaterThan(eps), rd.x, select(rd.x.lessThan(0.0), eps.negate(), eps));
    const safeRdY = select(abs(rd.y).greaterThan(eps), rd.y, select(rd.y.lessThan(0.0), eps.negate(), eps));
    const safeRdZ = select(abs(rd.z).greaterThan(eps), rd.z, select(rd.z.lessThan(0.0), eps.negate(), eps));
    const invRd = vec3(float(1.0).div(safeRdX), float(1.0).div(safeRdY), float(1.0).div(safeRdZ)).toConst();

    const tMinV = vec3(-1.0).sub(ro).mul(invRd).toConst();
    const tMaxV = vec3(1.0).sub(ro).mul(invRd).toConst();
    const t0 = min(tMinV, tMaxV).toConst();
    const t1 = max(tMinV, tMaxV).toConst();
    const tNear = max(t0.x, max(t0.y, t0.z)).toConst();
    const tFar = min(t1.x, min(t1.y, t1.z)).toConst();

    const tEnter = max(float(0.0), tNear).toConst();
    const tExit = max(tEnter, tFar).toConst();
    const pathLen = tExit.sub(tEnter).toConst();

    const outColor = vec4(0.0, 0.0, 0.0, 0.0).toVar();

    If(pathLen.greaterThan(0.001), () => {
      const stepsF = max(float(32.0), u.uSteps).toConst();
      const baseDt = pathLen.div(stepsF).toConst();
      const jitter = interleavedGradientNoise(screenCoordinate.xy).toConst();
      const tCur = tEnter.add(jitter.mul(baseDt)).toVar();

      const accumRgb = vec3(0.0).toVar();
      const trans = vec3(1.0, 1.0, 1.0).toVar();
      const prevD = float(0.65).toVar();
      const hasPrevD = int(0).toVar();

      // Primary star along-ray depth for zero-cost dust occlusion
      const tPrimary = max(float(0.0), dot(vec3(0.0).sub(ro), rd)).toConst();
      const primaryTrans = vec3(1.0).toVar();
      const primaryCaptured = int(0).toVar();

      const drift = vec3(u.uTime.mul(0.009), u.uTime.mul(0.004), u.uTime.mul(-0.007)).toConst();
      const starDirNorm = normalize(vec3(0.0).sub(ro)).toConst();
      const cosTheta = dot(rd, starDirNorm).toConst();
      const hgPhase = float(0.16).div(pow(max(0.08, float(1.22).sub(cosTheta.mul(0.84))), float(1.5))).toConst();

      Loop({ start: int(0), end: int(240), type: 'int', condition: '<' }, ({ i }) => {
        If(float(i).greaterThanEqual(stepsF).or(tCur.greaterThanEqual(tExit)), () => {
          Break();
        });

        // Early transmittance exit when fully opaque
        const maxT = max(trans.r, max(trans.g, trans.b)).toConst();
        If(maxT.lessThan(0.012), () => {
          Break();
        });

        If(primaryCaptured.equal(int(0)).and(tCur.greaterThanEqual(tPrimary)), () => {
          primaryTrans.assign(trans);
          primaryCaptured.assign(int(1));
        });

        const pos = ro.add(rd.mul(tCur)).toConst();
        const uvw = clamp(pos.mul(0.5).add(0.5), vec3(0.002), vec3(0.998)).toConst();

        // Coarse occupancy empty-space skip
        const occ = texture3DLevel(occupancyTex, uvw, 0).w.toConst();
        If(occ.lessThan(0.008), () => {
          hasPrevD.assign(int(0));
          tCur.addAssign(baseDt.mul(2.4));
          Continue();
        });

        const dt = baseDt.toConst();
        const nearFade = select(
          u.uNearFadeEnd.greaterThan(0.01),
          smoothstep(u.uNearFadeStart, u.uNearFadeEnd, tCur.mul(float(80.0))),
          float(1.0)
        ).toConst();

        const matter = texture3DLevel(matterTex, uvw, 0).toConst();
        const rhoBase = matter.r.toConst();
        const xiBase = matter.g.toConst();
        const dBase = matter.b.toConst();
        const temp = matter.a.toConst();

        // Mode 0: SOURCE — raw unshadowed baked volume
        If(u.uStageMode.equal(int(0)), () => {
          const rawCol = mix(u.uOuterColor, u.uInnerColor, temp).toConst();
          const rawEmit = rawCol.mul(xiBase.mul(0.82).add(rhoBase.mul(0.18))).mul(u.uEmissionScale).toConst();
          const rawDust = u.uDustColor.mul(rhoBase.mul(0.32)).mul(u.uDustScale).toConst();
          const ext = exp(vec3(rhoBase.mul(0.45).add(xiBase.mul(0.08))).mul(u.uDustScale).mul(dt.negate())).toConst();
          accumRgb.addAssign(trans.mul(rawEmit.add(rawDust)).mul(dt).mul(nearFade));
          trans.mulAssign(ext);
          prevD.assign(dBase);
          hasPrevD.assign(int(1));
          tCur.addAssign(dt);
          Continue();
        });

        // Modes 1 (Relit) & 2 (Fine)
        const rhoFine = float(rhoBase).toVar();
        const xiFine = float(xiBase).toVar();
        const dFine = float(dBase).toVar();

        If(u.uStageMode.equal(int(2)), () => {
          // Radial outflow-stretched + advected 64³ turbulence scaled by uFilaments (instant!)
          const filBoost = float(0.35).add(u.uFilaments.mul(1.15)).toConst();
          const rUnit = normalize(pos.add(vec3(0.0001))).toConst();
          const advPos = pos.sub(rUnit.mul(0.18)).mul(2.45).add(drift).toConst();
          const nFine = texture3DLevel(noiseTex, advPos, 0).toConst();
          const nMicro = texture3DLevel(noiseTex, pos.mul(5.4).sub(drift.mul(1.4)), 0).toConst();
          const nVein = texture3DLevel(noiseTex, pos.mul(3.6).add(vec3(nFine.r, nFine.g, nFine.a).mul(0.28)), 0).toConst();

          const ridgeF = nFine.g.mul(0.52).add(nMicro.g.mul(0.48)).toConst();
          const fbmF = nFine.r.mul(0.58).add(nMicro.r.mul(0.42)).toConst();
          const pitsF = nMicro.b.toConst();
          const veinCrack = pow(clamp(nVein.g, 0.0, 1.0), float(3.2)).mul(filBoost).toConst();

          rhoFine.assign(max(0.0, rhoBase.mul(float(0.42).add(ridgeF.mul(1.42))).sub(pitsF.mul(0.22).mul(rhoBase))));
          xiFine.assign(
            xiBase
              .mul(float(0.32).add(fbmF.mul(0.92)).add(pow(ridgeF, float(2.5)).mul(0.88).mul(filBoost)))
              .add(veinCrack.mul(xiBase).mul(1.15))
          );
          dFine.assign(
            dBase
              .add(ridgeF.sub(0.5).mul(0.056).mul(u.uFineDetail).mul(filBoost))
              .add(fbmF.sub(0.5).mul(0.022))
              .add(veinCrack.sub(0.18).mul(0.030))
          );
        });

        const direct = texture3DLevel(directLightTex, uvw, 0).toConst();
        const illum = texture3DLevel(illumTex, uvw, 0).toConst();

        // Analytical thin-sheet ionization ribbon (tapered near waist; skipped on galaxy disk)
        const ribbon = float(0.0).toVar();
        const allowRibbon = u.uMorphology.notEqual(int(6)).and(hasPrevD.equal(int(1))).and(min(abs(prevD), abs(dFine)).lessThan(0.16)).toConst();
        If(allowRibbon, () => {
          const sheetW = select(u.uStageMode.equal(int(2)), float(0.0085), float(0.022));
          const waistTaper = select(
            u.uMorphology.equal(int(0)),
            smoothstep(0.12, 0.28, abs(pos.x).add(abs(pos.y).mul(0.75))),
            float(1.0)
          ).toConst();
          ribbon.assign(evalRibbonIntegral(prevD, dFine, sheetW).mul(clamp(direct.w.mul(1.35).add(0.08), 0.0, 1.4)).mul(waistTaper));
        });

        // Dust scattering (deep dark rust/espresso in shadow, warm gold on sunlit rims)
        const litFrac = smoothstep(0.08, 0.68, direct.w).toConst();
        const dustAlbedo = mix(
          u.uDustColor.mul(0.028),
          mix(u.uDustColor, u.uAccentColor, 0.62),
          litFrac
        ).toConst();
        const dustLight = direct.rgb.mul(float(1.62).add(hgPhase.mul(0.85)))
          .add(illum.rgb.mul(0.28))
          .add(u.uInnerColor.mul(illum.a.mul(0.008)))
          .toConst();

        // Excitation dynamically shifts balance between ionized plasma & blazing rims (instant!)
        const exciteMul = float(0.45).add(u.uExcitation.mul(1.15)).toConst();
        const plasmaCol = mix(u.uOuterColor, u.uInnerColor, smoothstep(0.14, 0.68, temp)).toConst();
        const rimCol = mix(u.uAccentColor, vec3(1.0, 0.90, 0.72), smoothstep(0.38, 0.92, direct.w)).toConst();
        const emit = plasmaCol.mul(xiFine).mul(vec3(0.08).add(direct.rgb.mul(0.95)).add(illum.a.mul(0.12))).mul(u.uEmissionScale).mul(exciteMul)
          .add(rimCol.mul(ribbon).mul(vec3(0.24).add(direct.rgb.mul(1.48))).mul(u.uEmissionScale).mul(exciteMul))
          .toConst();

        const sigmaExt = extChromatic.mul(rhoFine.mul(u.uDustScale)).add(vec3(0.04).mul(xiFine)).toConst();
        const stepTrans = exp(sigmaExt.mul(dt.negate())).toConst();
        const stepRad = dustAlbedo.mul(dustLight).mul(rhoFine).mul(u.uDustScale).add(emit).mul(dt).mul(nearFade).toConst();

        accumRgb.addAssign(trans.mul(stepRad));
        trans.mulAssign(stepTrans);
        prevD.assign(dFine);
        hasPrevD.assign(int(1));
        tCur.addAssign(dt);
      });

      If(primaryCaptured.equal(int(0)), () => {
        primaryTrans.assign(trans);
      });

      // Embedded stars with optical-depth reddening & 4-point JWST flares
      If(u.uEmbedStars.greaterThan(0.5), () => {
        If(u.uMorphology.equal(int(2)), () => {
          // OB quartet floating in the open nursery cavity above Cosmic Cliffs
          for (let s = 0; s < NURSERY_OB_STARS.length; s++) {
            const [sx, sy, sz, si] = NURSERY_OB_STARS[s];
            const starColor = s === 0 ? vec3(0.76, 0.90, 1.0) : s === 1 ? vec3(1.0, 0.94, 0.86) : vec3(0.82, 0.92, 1.0);
            accumRgb.addAssign(evalJwstStar(ro, rd, vec3(sx, sy, sz), starColor, si * 0.44, 0.46).mul(mix(trans, vec3(1.0), 0.35)));
          }
          // Two warm embedded protostars peeking through the dust cliff
          accumRgb.addAssign(evalJwstStar(ro, rd, vec3(-0.22, -0.14, 0.10), vec3(1.0, 0.68, 0.34), 0.40, 0.40).mul(primaryTrans.mul(0.8).add(0.2)));
          accumRgb.addAssign(evalJwstStar(ro, rd, vec3(0.32, -0.06, -0.14), vec3(1.0, 0.76, 0.46), 0.32, 0.38).mul(primaryTrans.mul(0.75).add(0.25)));
        }).Else(() => {
          accumRgb.addAssign(evalJwstStar(ro, rd, vec3(0.0, 0.0, 0.0), vec3(0.58, 0.86, 1.0), 1.35, 0.42).mul(mix(primaryTrans, vec3(1.0), 0.55)));
        });
      });

      const scaled = accumRgb.mul(u.uExposure).toConst();
      const baseCurve = max(vec3(0.0), vec3(1.0).sub(exp(scaled.mul(-0.95)))).toConst();
      const inlineTone = pow(baseCurve, vec3(1.14)).toConst();
      const bloomTone = pow(baseCurve, vec3(1.16)).mul(1.22).toConst();
      const finalRgb = select(u.uToneMapInline.greaterThan(0.5), inlineTone, bloomTone).toConst();

      const meanTrans = dot(trans, vec3(0.28, 0.44, 0.28)).toConst();
      const lumLift = min(float(0.08), max(finalRgb.r, max(finalRgb.g, finalRgb.b)).mul(0.12)).toConst();
      const alpha = clamp(float(1.0).sub(meanTrans).add(lumLift), 0.0, 1.0).toConst();

      outColor.assign(vec4(finalRgb, alpha));
    });

    return outColor;
  });

  // Single evaluation per fragment (NEVER call nebulaFragment() twice!)
  mat.fragmentNode = nebulaFragment();
  return mat;
}
