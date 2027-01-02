/**
 * Zook Astro — Multi-Surface 3D Matter + Surface SDF + Occupancy Compute Baker
 *
 * Writes TWO `224×144×144` `RGBA8` `Storage3DTexture`s in a single pass:
 *   - `matterTex`:  `sqrt(rho/8)`, `sqrt(xi/4)`, `sqrt(veil/3)`, `temp`
 *   - `surfaceTex`: `0.5 + dInner*2.6`, `0.5 + dOuter*3.2`, `0.5 + dFold*3.2`, `threadPhase`
 *
 * Bipolar (`0` — Chrysalis) runs along the X domain (`uDomainScale = 1.55, 0.88, 0.88`)
 * with companion bend/twist, crowned V-cleft lobe mouths, folded secondary inner
 * sheath, 6 concentric outer butterfly wing shells, and `streamsTex` knot seeding.
 */

import * as THREE from 'three';
import type { Storage3DTexture } from 'three/webgpu';
import {
  Fn,
  If,
  Loop,
  abs,
  atan,
  clamp,
  cos,
  dot,
  exp,
  float,
  fract,
  instanceIndex,
  int,
  length,
  max,
  min,
  mix,
  normalize,
  pow,
  sin,
  smoothstep,
  sqrt,
  texture3DLevel,
  textureLevel,
  textureStore,
  uint,
  uniform,
  uvec3,
  vec2,
  vec3,
  vec4,
} from 'three/tsl';
import { CORE_DIM, MATTER_DIM, OCC_DIM } from './volumetricNebulaTypes';
import { CORE_HALF_EXTENT } from './volumetricNebulaCoreBake';
import { buildGalaxyDiskField, buildSectorHiiField } from './volumetricSpaceBake';

export function createNebulaBakeUniforms() {
  return {
    uMorphology: uniform(0, 'int'),
    uSeed: uniform(0.0),
    uDustScale: uniform(1.15),
    uDomainScale: uniform(new THREE.Vector3(1.55, 0.88, 0.88)),
    uGeo0: uniform(new THREE.Vector4(0.42, 0.68, 0.50, 0.34)), // wind, outflow, flare, companion
    uGeo1: uniform(new THREE.Vector4(0.51, 0.52, 0.57, 0.42)), // spacing, turbulence, evolution, thickness
    uSeedVec: uniform(new THREE.Vector4(0.1, 0.7, 1.3, 2.1)),  // form, pulses, threads, dust
    uBlob0: uniform(new THREE.Vector4(0, 0, 0, 0)),
    uBlob1: uniform(new THREE.Vector4(0, 0, 0, 0)),
    uBlob2: uniform(new THREE.Vector4(0, 0, 0, 0)),
    uBlob3: uniform(new THREE.Vector4(0, 0, 0, 0)),
    uGalaxy0: uniform(new THREE.Vector4(0, 4, 1.5, 1.0)),
    uGalaxy1: uniform(new THREE.Vector4(1.0, 0.16, 1.0, 0.0)),
  };
}

export type NebulaBakeUniforms = ReturnType<typeof createNebulaBakeUniforms>;

export function createMatterAndSurfaceBakeKernel(
  matterTex: Storage3DTexture,
  surfaceTex: Storage3DTexture,
  noiseTex: THREE.Data3DTexture,
  streamsTex: THREE.DataTexture,
  u: NebulaBakeUniforms
) {
  const [w, h, d] = MATTER_DIM;
  const voxelCount = w * h * d;
  const invSize = vec3(1 / w, 1 / h, 1 / d);
  const invTwoPi = float(1 / (Math.PI * 2));

  return Fn(() => {
    If(instanceIndex.lessThan(uint(voxelCount)), () => {
      const ix = instanceIndex.mod(uint(w));
      const iy = instanceIndex.div(uint(w)).mod(uint(h));
      const iz = instanceIndex.div(uint(w * h));
      const coords = uvec3(ix, iy, iz).toConst();

      const pUnit = vec3(coords).add(0.5).mul(invSize).mul(2.0).sub(1.0).toConst();
      const p = pUnit.mul(u.uDomainScale).toConst();

      const sForm = u.uSeedVec.x.toConst();
      const sPulse = u.uSeedVec.y.toConst();
      const sThread = u.uSeedVec.z.toConst();
      const sDust = u.uSeedVec.w.toConst();

      const formOff = vec3(sin(sForm.mul(1.73)), cos(sForm.mul(2.19)), sin(sForm.mul(0.89).add(1.3))).mul(2.4).toConst();
      const pulseOff = vec3(cos(sPulse.mul(1.41)), sin(sPulse.mul(1.97)), cos(sPulse.mul(0.73))).mul(2.8).toConst();
      const threadOff = vec3(sin(sThread.mul(2.11)), cos(sThread.mul(1.37)), sin(sThread.mul(1.63))).mul(3.2).toConst();
      const dustOff = vec3(cos(sDust.mul(1.53)), sin(sDust.mul(2.31)), cos(sDust.mul(1.17))).mul(3.0).toConst();

      const gWind = u.uGeo0.x.toConst();
      const gOutflow = u.uGeo0.y.toConst();
      const gFlare = u.uGeo0.z.toConst();
      const gComp = u.uGeo0.w.toConst();
      const gSpace = u.uGeo1.x.toConst();
      const gTurb = u.uGeo1.y.toConst();
      const gEvol = u.uGeo1.z.toConst();
      const gThick = u.uGeo1.w.toConst();

      const turbAmp = float(0.08).add(gTurb.mul(0.28)).toConst();
      const nMacro = texture3DLevel(noiseTex, pUnit.mul(0.46).add(formOff.mul(0.11)), 0).toConst();
      const warpVec = vec3(nMacro.r.sub(0.5), nMacro.g.sub(0.5), nMacro.a.sub(0.5)).mul(turbAmp).toConst();
      const pw = pUnit.add(warpVec).toConst();
      const nMid = texture3DLevel(noiseTex, pw.mul(0.92).add(threadOff.mul(0.19)), 0).toConst();
      const nHi = texture3DLevel(noiseTex, pw.mul(2.05).add(dustOff.mul(0.29)), 0).toConst();

      const fbm = nMacro.r.mul(0.42).add(nMid.r.mul(0.40)).add(nHi.r.mul(0.18)).toConst();
      const ridged = nMid.g.mul(0.56).add(nHi.g.mul(0.44)).toConst();
      const dustPits = nHi.b.toConst();
      const rLen = length(pUnit).toConst();
      const rW = length(pw).toConst();

      const rho = float(0.0).toVar();
      const xi = float(0.0).toVar();
      const veil = float(0.0).toVar();
      const temp = float(0.5).toVar();
      const dInner = float(0.65).toVar();
      const dOuter = float(0.65).toVar();
      const dFold = float(0.65).toVar();
      const threadPhase = float(0.5).toVar();
      const maskMode = float(1.0).toVar();

      // ──────────────────────────────────────────────────────────────────
      // 0: BIPOLAR (Chrysalis — X-aligned, companion bend, 6 wing shells)
      // ──────────────────────────────────────────────────────────────────
      If(u.uMorphology.equal(int(0)), () => {
        maskMode.assign(0.0);
        const axX = p.x.toConst();
        const absX = abs(axX).toConst();
        const lobeLen = float(0.88).add(gOutflow.mul(0.64)).toConst();
        const xNorm = absX.div(lobeLen).toConst();

        // Companion binary bend & helical twist along X axis
        const bendY = axX.mul(sin(axX.mul(4.4).add(0.45)).mul(0.09).add(0.08)).mul(gComp).toConst();
        const bendZ = absX.mul(cos(axX.mul(4.8).add(0.6)).mul(0.11).add(0.04)).mul(gComp).toConst();
        const rawY = p.y.sub(bendY).toConst();
        const rawZ = p.z.sub(bendZ).toConst();
        const twist = gComp.mul(axX.mul(0.85).add(sin(axX.mul(6.5).sub(1.0)).mul(0.24))).toConst();
        const ct = cos(twist).toConst();
        const st = sin(twist).toConst();
        const qy = rawY.mul(ct).sub(rawZ.mul(st)).toConst();
        const qz = rawY.mul(st).add(rawZ.mul(ct)).toConst();
        const rRad = length(vec3(0.0, qy, qz)).toConst();
        const ang = atan(qz, qy).toConst();
        const vAz = fract(ang.mul(invTwoPi).add(0.5)).toConst();

        // Sample 2D branching filament chart for dust-knot seeding along veins
        const uStr = clamp(axX.mul(0.32).add(0.5), float(0.01), float(0.99)).toConst();
        const nStr = textureLevel(streamsTex, vec2(uStr, vAz), float(1.0)).toConst();
        const nStreak = texture3DLevel(noiseTex, vec3(cos(ang).mul(2.4), sin(ang).mul(2.4), axX.mul(0.45)).add(threadOff.mul(0.18)), 0).toConst();
        const nRuffle = texture3DLevel(noiseTex, vec3(cos(ang).mul(3.8), sin(ang).mul(3.8), axX.mul(0.85)).add(pulseOff.mul(0.21)), 0).toConst();

        // Sculpted hourglass inner lobe profile + jagged V-cleft crowned mouth
        const waistR0 = float(0.036).add(float(1.0).sub(gWind).mul(0.044)).toConst();
        const flareAmp = float(0.24).add(gFlare.mul(0.30)).toConst();
        const bell = exp(xNorm.sub(0.68).mul(xNorm.sub(0.68)).mul(-2.1)).mul(smoothstep(0.0, 0.25, xNorm)).toConst();
        const ripple3 = cos(ang.mul(3.0).add(axX.mul(float(2.2).add(gSpace.mul(3.2)))).add(sPulse)).mul(0.052).toConst();
        const ripple5 = sin(ang.mul(5.0).sub(axX.mul(3.1))).mul(0.024).toConst();
        const rInner = waistR0
          .add(pow(clamp(xNorm, 0.0, 1.4), float(0.86)).mul(flareAmp))
          .add(bell.mul(0.08))
          .add(ripple3.add(ripple5).add(nRuffle.g.sub(0.5).mul(0.075)).mul(smoothstep(0.05, 0.34, xNorm)))
          .toConst();

        const wallD = rRad.sub(rInner)
          .add(ridged.sub(0.5).mul(float(0.048).add(gTurb.mul(0.072))))
          .add(fbm.sub(0.5).mul(0.036))
          .toConst();

        // Deep dramatic crowned V-clefts splitting the ends of both lobes
        const cleftAngle = sin(ang.mul(2.0).add(sForm)).mul(0.24).add(cos(ang.mul(3.0).sub(0.7)).mul(0.14)).toConst();
        const mouthCleft = smoothstep(0.98, 0.56, xNorm.add(cleftAngle).add(nStreak.g.sub(0.5).mul(0.22))).toConst();
        const shellSharp = float(280.0).div(float(0.45).add(gThick.mul(1.25))).toConst();
        const wallBand = exp(wallD.mul(wallD).mul(shellSharp.negate())).mul(smoothstep(0.05, 0.18, absX)).mul(mouthCleft).toConst();

        // Folded secondary inner silk sheath
        const foldBow = float(0.048).add(sin(ang.mul(3.0).add(axX.mul(4.0))).mul(0.028)).toConst();
        const foldD = wallD.sub(foldBow).add(nStreak.g.sub(0.5).mul(0.024)).toConst();

        // 6 Concentric Outer Butterfly Wing Shells — tracked by nearest SDF `dOuter`
        const nearWing = float(0.65).toVar();
        const wingAcc = float(0.0).toVar();
        for (let si = 0; si < 6; si++) {
          const j = si * 0.115;
          const span = 0.62 + (si % 3) * 0.12;
          const age = clamp(xNorm.sub(j).div(float(span)), float(0.0), float(1.0)).toConst();
          const arc = sqrt(max(float(0.0), age.mul(float(1.0).sub(age)).mul(4.0))).toConst();
          const radScale = float(0.76 + si * 0.105).add(gSpace.sub(0.5).mul(0.16)).toConst();
          const rWing = float(0.052)
            .add(arc.mul(float(0.30).add(gFlare.mul(0.28))).mul(radScale))
            .add(nRuffle.r.sub(0.5).mul(0.068))
            .add(ripple3.mul(1.25))
            .toConst();
          const dW = rRad.sub(rWing).toConst();
          const active = smoothstep(0.0, 0.08, age).mul(smoothstep(1.0, 0.88, age)).toConst();
          const dUse = mix(float(0.65), dW, active).toConst();
          If(abs(dUse).lessThan(abs(nearWing)), () => {
            nearWing.assign(dUse);
          });
          wingAcc.addAssign(exp(dW.mul(dW).mul(-320.0)).mul(active).mul(float(0.30).add(nStreak.g.mul(0.55))));
        }

        // Luminous turquoise inner cavity plasma + radial crepuscular ray modulation
        const cavWidth = float(0.06).add(gEvol.mul(0.10)).toConst();
        const innerCavity = smoothstep(0.02, cavWidth.negate(), wallD)
          .mul(smoothstep(0.08, 0.22, absX))
          .mul(mouthCleft)
          .mul(float(0.18).add(pow(nStreak.g, float(1.75)).mul(0.72)).add(nStreak.r.mul(0.24)))
          .toConst();

        // Fine dust clumps clinging to filament branches & lobe rims
        const lobeDust = exp(wallD.sub(0.015).mul(wallD.sub(0.015)).mul(-280.0))
          .mul(smoothstep(0.25, 0.72, nStr.a.mul(0.55).add(ridged.mul(0.45))))
          .mul(smoothstep(0.10, 0.28, absX))
          .mul(mouthCleft)
          .mul(2.4)
          .toConst();

        const starHole = smoothstep(0.042, 0.092, length(p)).toConst();
        const boxFade = smoothstep(0.98, 0.84, max(abs(pUnit.x), max(abs(pUnit.y), abs(pUnit.z)))).toConst();

        rho.assign(lobeDust.mul(starHole).mul(boxFade));
        xi.assign(wallBand.mul(float(0.35).add(nStreak.g.mul(1.25))).add(innerCavity.mul(0.95)).mul(starHole).mul(boxFade));
        veil.assign(wingAcc.mul(0.55).mul(starHole).mul(boxFade));
        dInner.assign(mix(float(0.65), wallD, mouthCleft.mul(smoothstep(0.05, 0.16, absX))));
        dOuter.assign(mix(float(0.65), nearWing, boxFade));
        dFold.assign(mix(float(0.65), foldD, mouthCleft.mul(smoothstep(0.08, 0.22, absX))));
        threadPhase.assign(clamp(float(0.5).add(nStreak.r.sub(0.5).mul(0.65)).add(nStr.g.mul(0.25)), 0.0, 1.0));
        temp.assign(clamp(innerCavity.mul(1.65).add(smoothstep(0.65, 0.18, rRad).mul(0.68)).sub(wingAcc.mul(0.85)), 0.0, 1.0));
      })
        // ──────────────────────────────────────────────────────────────────
        // 1: RING (Fossil Winds — open cyan O-III cavity + braided torus)
        // ──────────────────────────────────────────────────────────────────
        .ElseIf(u.uMorphology.equal(int(1)), () => {
          const ax = normalize(vec3(0.18, 0.94, 0.28)).toConst();
          const hAx = dot(pUnit, ax).toConst();
          const radVec = pUnit.sub(ax.mul(hAx)).toConst();
          const polarSquash = float(0.85).sub(gOutflow.mul(0.65)).toConst();
          const rEllip = length(radVec.add(ax.mul(hAx.mul(polarSquash)))).toConst();

          const ringR = float(0.34).add(gFlare.mul(0.26)).add(fbm.sub(0.5).mul(0.08)).add(ridged.sub(0.5).mul(0.04)).toConst();
          const dRing = rEllip.sub(ringR).toConst();
          const eqBand = exp(hAx.mul(hAx).mul(float(-4.5).sub(gWind.mul(8.5)))).toConst();
          const cavRadius = ringR.mul(float(0.56).add(gEvol.mul(0.34))).toConst();
          const cavity = smoothstep(cavRadius, 0.08, rEllip).mul(float(0.26).add(nMid.r.mul(0.24))).toConst();

          const shellK = float(110.0).div(float(0.45).add(gThick.mul(1.2))).toConst();
          const torus = exp(dRing.mul(dRing).mul(shellK.negate())).mul(float(0.48).add(eqBand.mul(0.9))).toConst();
          const outerHalo = smoothstep(0.0, 0.14, dRing).mul(smoothstep(0.42, 0.08, dRing)).mul(float(0.22).add(fbm.mul(0.45))).toConst();
          const holeClear = smoothstep(cavRadius.mul(0.62), cavRadius.mul(0.98), rEllip).toConst();

          rho.assign(exp(dRing.sub(0.08).mul(dRing.sub(0.08)).mul(-48.0)).mul(float(0.5).add(nMid.b.mul(0.9))).mul(eqBand).mul(holeClear));
          xi.assign(cavity.mul(1.2).add(torus.mul(float(0.5).add(ridged))).toConst());
          veil.assign(outerHalo.mul(0.75));
          dInner.assign(dRing);
          dOuter.assign(dRing.sub(0.11));
          dFold.assign(dRing.add(0.06));
          temp.assign(clamp(smoothstep(ringR.add(0.12), cavRadius.mul(0.75), rEllip).mul(1.2).sub(outerHalo.mul(0.55)), 0.0, 1.0));
        })
        // ──────────────────────────────────────────────────────────────────
        // 2: NURSERY (Cosmic Cliffs — jagged pillars & golden lips)
        // ──────────────────────────────────────────────────────────────────
        .ElseIf(u.uMorphology.equal(int(2)), () => {
          const ridgeWave = sin(pUnit.x.mul(2.5).add(sForm)).mul(cos(pUnit.z.mul(2.0).sub(0.4))).mul(float(0.10).add(gFlare.mul(0.20)))
            .add(sin(pUnit.x.mul(float(3.8).add(gSpace.mul(2.8))).sub(pUnit.z.mul(3.1))).mul(0.075)).toConst();
          const pHeight = float(0.32).add(gOutflow.mul(0.32)).toConst();
          const pillar1 = exp(dot(vec3(pUnit.x.add(0.40), 0.0, pUnit.z.sub(0.08)), vec3(pUnit.x.add(0.40), 0.0, pUnit.z.sub(0.08))).mul(-16.0)).mul(pHeight).toConst();
          const pillar2 = exp(dot(vec3(pUnit.x.sub(0.12), 0.0, pUnit.z.add(0.18)), vec3(pUnit.x.sub(0.12), 0.0, pUnit.z.add(0.18))).mul(-19.0)).mul(pHeight.mul(1.12)).toConst();
          const pillar3 = exp(dot(vec3(pUnit.x.sub(0.50), 0.0, pUnit.z.sub(0.16)), vec3(pUnit.x.sub(0.50), 0.0, pUnit.z.sub(0.16))).mul(-22.0)).mul(pHeight.mul(0.84)).toConst();

          const ySurf = float(-0.22).add(ridgeWave).add(pillar1).add(pillar2).add(pillar3)
            .add(fbm.sub(0.5).mul(float(0.24).add(gTurb.mul(0.32)))).add(ridged.sub(0.42).mul(0.26)).toConst();
          const dCliff = pUnit.y.sub(ySurf).toConst();
          const cliffDust = smoothstep(0.04, -0.09, dCliff).mul(max(0.0, float(0.56).add(nMid.r.mul(0.66)).sub(dustPits.mul(0.28)))).mul(5.2).toConst();
          const rimSteam = exp(dCliff.sub(0.03).mul(dCliff.sub(0.03)).mul(float(-220.0).div(float(0.5).add(gThick)))).mul(float(0.68).add(ridged.mul(1.25))).toConst();
          const cavityHaze = smoothstep(-0.02, 0.24, dCliff).mul(smoothstep(0.92, 0.22, pUnit.y)).mul(float(0.14).add(nMacro.r.mul(0.38))).toConst();
          rho.assign(cliffDust.add(rimSteam.mul(0.42)));
          xi.assign(rimSteam.mul(1.38).add(cavityHaze));
          dInner.assign(dCliff);
          temp.assign(clamp(smoothstep(-0.10, 0.40, dCliff).mul(0.88).add(rimSteam.mul(0.15)), 0.0, 1.0));
        })
        // ──────────────────────────────────────────────────────────────────
        // 3: CAT'S EYE
        // ──────────────────────────────────────────────────────────────────
        .ElseIf(u.uMorphology.equal(int(3)), () => {
          const ax = normalize(vec3(-0.26, 0.88, 0.39)).toConst();
          const hAx = dot(pUnit, ax).toConst();
          const rPerp = length(pUnit.sub(ax.mul(hAx))).toConst();
          const spScale = float(0.16).add(gSpace.mul(0.10)).toConst();
          const rBase = float(0.20).add(gFlare.mul(0.16)).toConst();
          const d0 = abs(length(vec3(pUnit.x.mul(1.15), pUnit.y.mul(0.88), pUnit.z)).sub(rBase).add(ridged.sub(0.5).mul(0.045))).toConst();
          const d1 = abs(length(vec3(pUnit.x.mul(0.92), pUnit.y.mul(1.12), pUnit.z.mul(1.06))).sub(rBase.add(spScale)).add(fbm.sub(0.5).mul(0.06))).toConst();
          const d2 = abs(length(vec3(pUnit.x.mul(1.08), pUnit.y.mul(0.90), pUnit.z.mul(0.96))).sub(rBase.add(spScale.mul(2.0))).add(ridged.sub(0.5).mul(0.075))).toConst();
          const shK = float(280.0).div(float(0.5).add(gThick.mul(1.2))).toConst();
          const jets = exp(abs(rPerp.sub(float(0.08).add(abs(hAx).mul(0.06)).add(sin(hAx.mul(18.0).add(sPulse)).mul(0.04)))).mul(abs(rPerp.sub(float(0.08).add(abs(hAx).mul(0.06)).add(sin(hAx.mul(18.0).add(sPulse)).mul(0.04))))).mul(-380.0))
            .mul(smoothstep(0.18, 0.36, abs(hAx))).mul(smoothstep(0.92, 0.62, abs(hAx))).mul(1.35).toConst();
          rho.assign(exp(d1.mul(d1).mul(shK.mul(-0.68))).mul(0.8).add(exp(d2.mul(d2).mul(shK.mul(-0.48))).mul(1.1)));
          xi.assign(exp(d0.mul(d0).mul(shK.negate())).mul(1.25).add(jets).add(exp(rLen.mul(rLen).mul(-12.0)).mul(0.62)));
          dInner.assign(d0); dOuter.assign(d2); dFold.assign(d1);
          temp.assign(clamp(smoothstep(0.68, 0.14, rLen).mul(0.95), 0.0, 1.0));
        })
        // ──────────────────────────────────────────────────────────────────
        // 4: CRAB SNR
        // ──────────────────────────────────────────────────────────────────
        .ElseIf(u.uMorphology.equal(int(4)), () => {
          const core = exp(rW.mul(rW).mul(float(-10.5).add(gEvol.mul(4.5)))).mul(float(0.72).add(nMacro.r.mul(0.36))).toConst();
          const shellR = float(0.40).add(gFlare.mul(0.24)).toConst();
          const shellEnv = smoothstep(shellR.sub(0.24), shellR.sub(0.06), rW).mul(smoothstep(shellR.add(0.32), shellR.add(0.04), rW)).toConst();
          const webRaw = pow(clamp(ridged, 0.0, 1.0), float(3.2).sub(gThick.mul(0.9))).toConst();
          const filamentWeb = shellEnv.mul(smoothstep(0.18, 0.72, webRaw)).mul(1.92).toConst();
          rho.assign(shellEnv.mul(smoothstep(0.44, 0.85, dustPits)).mul(1.65).add(filamentWeb.mul(0.40)));
          xi.assign(core.add(filamentWeb.mul(1.18)));
          dInner.assign(float(0.42).sub(webRaw).add(abs(rW.sub(shellR)).mul(0.65)));
          temp.assign(clamp(smoothstep(0.68, 0.18, rW).mul(0.92).add(core.mul(0.25)), 0.0, 1.0));
        })
        .ElseIf(u.uMorphology.equal(int(5)), () => {
          maskMode.assign(0.0);
          buildSectorHiiField(pUnit, pw, fbm, ridged, dustPits, nMacro, nMid, nHi, u, { rho, xi, sdf: dInner, temp });
        })
        .Else(() => {
          maskMode.assign(0.0);
          buildGalaxyDiskField(pUnit, pw, fbm, ridged, dustPits, nMacro, nMid, nHi, u, { rho, xi, sdf: dInner, temp });
        });

      const boxEdge = max(abs(pUnit.x), max(abs(pUnit.y), abs(pUnit.z))).toConst();
      const edgeFade = smoothstep(0.985, 0.82, boxEdge).toConst();
      const noisyR = rLen.add(nMacro.r.sub(0.5).mul(0.26)).add(ridged.sub(0.5).mul(0.12)).toConst();
      const mask = edgeFade.mul(mix(float(1.0), smoothstep(1.06, 0.72, noisyR), maskMode)).toConst();

      textureStore(
        matterTex,
        coords,
        vec4(
          sqrt(clamp(rho.mul(mask).div(float(8.0)), 0.0, 1.0)),
          sqrt(clamp(xi.mul(mask).div(float(4.0)), 0.0, 1.0)),
          sqrt(clamp(veil.mul(mask).div(float(3.0)), 0.0, 1.0)),
          clamp(temp, 0.0, 1.0)
        )
      );
      textureStore(
        surfaceTex,
        coords,
        vec4(
          clamp(float(0.5).add(dInner.mul(2.6)), 0.0, 1.0),
          clamp(float(0.5).add(dOuter.mul(3.2)), 0.0, 1.0),
          clamp(float(0.5).add(dFold.mul(3.2)), 0.0, 1.0),
          clamp(threadPhase, 0.0, 1.0)
        )
      );
    });
  })().compute(voxelCount).setName('VolumetricNebula / MatterAndSurfaceBake');
}

export function createOccupancyBakeKernel(
  matterTex: Storage3DTexture,
  surfaceTex: Storage3DTexture,
  coreTex: Storage3DTexture,
  occupancyTex: Storage3DTexture,
  u: NebulaBakeUniforms
) {
  const [ow, oh, od] = OCC_DIM;
  const voxelCount = ow * oh * od;
  const invOcc = vec3(1 / ow, 1 / oh, 1 / od);
  const invMatter = vec3(1 / MATTER_DIM[0], 1 / MATTER_DIM[1], 1 / MATTER_DIM[2]);
  const coreExt = vec3(CORE_HALF_EXTENT[0], CORE_HALF_EXTENT[1], CORE_HALF_EXTENT[2]);

  return Fn(() => {
    If(instanceIndex.lessThan(uint(voxelCount)), () => {
      const ix = instanceIndex.mod(uint(ow));
      const iy = instanceIndex.div(uint(ow)).mod(uint(oh));
      const iz = instanceIndex.div(uint(ow * oh));
      const coords = uvec3(ix, iy, iz).toConst();
      const uvwBase = vec3(coords).mul(invOcc).toConst();

      const maxMatter = float(0.0).toVar();
      const maxCore = float(0.0).toVar();
      const minAbsD = float(1.0).toVar();

      Loop({ start: int(0), end: int(8), type: 'int', condition: '<' }, ({ i }) => {
        const ox = float(i.bitAnd(int(1))).mul(2.0).add(1.0);
        const oy = float(i.shiftRight(int(1)).bitAnd(int(1))).mul(2.0).add(1.0);
        const oz = float(i.shiftRight(int(2)).bitAnd(int(1))).mul(2.0).add(1.0);
        const sampleUvw = clamp(uvwBase.add(vec3(ox, oy, oz).mul(invMatter)), vec3(0.002), vec3(0.998)).toConst();
        const m = texture3DLevel(matterTex, sampleUvw, 0).toConst();
        const sf = texture3DLevel(surfaceTex, sampleUvw, 0).toConst();
        maxMatter.assign(max(maxMatter, max(m.r, max(m.g, m.b))));
        const dIn = abs(sf.r.sub(0.5)).div(2.6).toConst();
        const dOut = abs(sf.g.sub(0.5)).div(3.2).toConst();
        minAbsD.assign(min(minAbsD, min(dIn, dOut)));

        // Include nested coreMap bounds inside occupancy so brick-skip never misses waist!
        const pW = sampleUvw.mul(2.0).sub(1.0).mul(u.uDomainScale).toConst();
        If(abs(pW.x).lessThan(coreExt.x).and(abs(pW.y).lessThan(coreExt.y)).and(abs(pW.z).lessThan(coreExt.z)), () => {
          const cUvw = clamp(pW.div(coreExt).mul(0.5).add(0.5), vec3(0.004), vec3(0.996)).toConst();
          const cVal = texture3DLevel(coreTex, cUvw, 0).toConst();
          maxCore.assign(max(maxCore, max(cVal.r, max(cVal.g, cVal.a))));
        });
      });

      const ribbonOcc = float(1.0).sub(smoothstep(0.0, 0.14, minAbsD)).toConst();
      const occFlag = max(maxMatter, max(maxCore, ribbonOcc.mul(0.55))).toConst();
      textureStore(occupancyTex, coords, vec4(maxMatter, maxCore, minAbsD, occFlag));
    });
  })().compute(voxelCount).setName('VolumetricNebula / OccupancyBake');
}

export { CORE_DIM };
