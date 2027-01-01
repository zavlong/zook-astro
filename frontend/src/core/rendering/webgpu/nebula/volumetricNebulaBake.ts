/**
 * Zook Astro — WebGPU 3D Matter + SDF + Occupancy Compute Baker
 *
 * Bakes a 160×128×128 `Storage3DTexture` (`rgba16float`):
 *   - R: dust density (`rho`)
 *   - G: ionized plasma emission (`xi`)
 *   - B: thin-sheet ionization membrane signed-distance (`d`)
 *   - A: temperature / cavity weighting (`T`, 0 = cool outer / rust, 1 = hot core)
 *
 * Supports all 7 morphologies:
 *   0 = bipolar (Chrysalis), 1 = ring (Fossil Winds), 2 = nursery (Cosmic Cliffs),
 *   3 = cats-eye, 4 = crab-snr, 5 = sector-hii, 6 = galaxy-disk.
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
  texture3DLevel,
  textureStore,
  uint,
  uniform,
  uvec3,
  vec3,
  vec4,
} from 'three/tsl';
import { MATTER_DIM, OCC_DIM } from './volumetricNebulaTypes';
import { buildGalaxyDiskField, buildSectorHiiField } from './volumetricSpaceBake';

export function createNebulaBakeUniforms() {
  return {
    uMorphology: uniform(0, 'int'),
    uSeed: uniform(0.0),
    uDustScale: uniform(1.15),
    uGeo0: uniform(new THREE.Vector4(0.42, 0.68, 0.50, 0.34)), // wind, outflow, flare, companion
    uGeo1: uniform(new THREE.Vector4(0.51, 0.52, 0.57, 0.42)), // spacing, turbulence, evolution, thickness
    uSeedVec: uniform(new THREE.Vector4(0.1, 0.7, 1.3, 2.1)),  // form, pulses, threads, dust
    uBlob0: uniform(new THREE.Vector4(0, 0, 0, 0)),
    uBlob1: uniform(new THREE.Vector4(0, 0, 0, 0)),
    uBlob2: uniform(new THREE.Vector4(0, 0, 0, 0)),
    uBlob3: uniform(new THREE.Vector4(0, 0, 0, 0)),
    uGalaxy0: uniform(new THREE.Vector4(0, 4, 1.5, 1.0)),      // morphId, armCount, armWinding, armWidth
    uGalaxy1: uniform(new THREE.Vector4(1.0, 0.16, 1.0, 0.0)), // armStrength, coreFrac, density, seedPhase
  };
}

export type NebulaBakeUniforms = ReturnType<typeof createNebulaBakeUniforms>;

export function createMatterBakeKernel(
  matterTex: Storage3DTexture,
  noiseTex: THREE.Data3DTexture,
  u: NebulaBakeUniforms
) {
  const [w, h, d] = MATTER_DIM;
  const voxelCount = w * h * d;
  const invSize = vec3(1 / w, 1 / h, 1 / d);

  return Fn(() => {
    If(instanceIndex.lessThan(uint(voxelCount)), () => {
      const ix = instanceIndex.mod(uint(w));
      const iy = instanceIndex.div(uint(w)).mod(uint(h));
      const iz = instanceIndex.div(uint(w * h));
      const coords = uvec3(ix, iy, iz).toConst();

      const p = vec3(coords).add(0.5).mul(invSize).mul(2.0).sub(1.0).toConst();

      // Decoupled layer-seed offsets for Form, Pulses, Threads, Dust
      const sForm = u.uSeedVec.x.toConst();
      const sPulse = u.uSeedVec.y.toConst();
      const sThread = u.uSeedVec.z.toConst();
      const sDust = u.uSeedVec.w.toConst();

      const formOff = vec3(sin(sForm.mul(1.73)), cos(sForm.mul(2.19)), sin(sForm.mul(0.89).add(1.3))).mul(2.4).toConst();
      const pulseOff = vec3(cos(sPulse.mul(1.41)), sin(sPulse.mul(1.97)), cos(sPulse.mul(0.73))).mul(2.8).toConst();
      const threadOff = vec3(sin(sThread.mul(2.11)), cos(sThread.mul(1.37)), sin(sThread.mul(1.63))).mul(3.2).toConst();
      const dustOff = vec3(cos(sDust.mul(1.53)), sin(sDust.mul(2.31)), cos(sDust.mul(1.17))).mul(3.0).toConst();

      // Geometry creation sliders
      const gWind = u.uGeo0.x.toConst();
      const gOutflow = u.uGeo0.y.toConst();
      const gFlare = u.uGeo0.z.toConst();
      const gComp = u.uGeo0.w.toConst();
      const gSpace = u.uGeo1.x.toConst();
      const gTurb = u.uGeo1.y.toConst();
      const gEvol = u.uGeo1.z.toConst();
      const gThick = u.uGeo1.w.toConst();

      const turbAmp = float(0.10).add(gTurb.mul(0.36)).toConst();
      const nMacro = texture3DLevel(noiseTex, p.mul(0.44).add(formOff.mul(0.11)), 0).toConst();
      const warpVec = vec3(nMacro.r.sub(0.5), nMacro.g.sub(0.5), nMacro.a.sub(0.5)).mul(turbAmp).toConst();
      const pw = p.add(warpVec).toConst();

      const nMid = texture3DLevel(noiseTex, pw.mul(0.88).add(threadOff.mul(0.19)), 0).toConst();
      const nHi = texture3DLevel(noiseTex, pw.mul(1.96).add(dustOff.mul(0.29)), 0).toConst();

      const fbm = nMacro.r.mul(0.42).add(nMid.r.mul(0.40)).add(nHi.r.mul(0.18)).toConst();
      const ridged = nMid.g.mul(0.56).add(nHi.g.mul(0.44)).toConst();
      const dustPits = nHi.b.toConst();
      const rLen = length(p).toConst();
      const rW = length(pw).toConst();

      const rho = float(0.0).toVar();
      const xi = float(0.0).toVar();
      const sdf = float(1.0).toVar();
      const temp = float(0.5).toVar();
      const maskMode = float(1.0).toVar(); // 0 = disable outer spherical clip

      // ──────────────────────────────────────────────────────────────────
      // 0: BIPOLAR (Chrysalis — pinched hourglass, dark waist, cyan core)
      // ──────────────────────────────────────────────────────────────────
      If(u.uMorphology.equal(int(0)), () => {
        const axTilt = gComp.sub(0.34).mul(0.26).toConst();
        const ax = normalize(vec3(float(0.76).add(axTilt), float(0.56).sub(axTilt.mul(0.6)), 0.32)).toConst();
        const hAx = dot(p, ax).toConst();
        const absH = abs(hAx).toConst();
        const hScaled = hAx.div(float(0.55).add(gOutflow.mul(0.75))).toConst();
        const absHS = abs(hScaled).toConst();
        const radialVec = p.sub(ax.mul(hAx)).toConst();
        const rRad = length(radialVec).toConst();

        const uAxis = normalize(vec3(-0.56, 0.76, 0.14)).toConst();
        const vAxis = normalize(vec3(-0.18, -0.26, 0.94)).toConst();
        const ang = atan(dot(radialVec, vAxis), dot(radialVec, uAxis)).toConst();
        const nStreak = texture3DLevel(noiseTex, vec3(cos(ang).mul(2.3), sin(ang).mul(2.3), hScaled.mul(0.38)).add(threadOff.mul(0.17)), 0).toConst();
        const nRuffle = texture3DLevel(noiseTex, vec3(cos(ang).mul(3.6), sin(ang).mul(3.6), hScaled.mul(0.75)).add(pulseOff.mul(0.21)), 0).toConst();

        const lobeRipple = sin(ang.mul(3.0).add(hScaled.mul(float(2.4).add(gSpace.mul(4.5)))).add(sPulse)).mul(0.055)
          .add(cos(ang.mul(5.0).sub(hScaled.mul(2.6))).mul(0.032))
          .add(nRuffle.g.sub(0.5).mul(float(0.06).add(gTurb.mul(0.09))))
          .toConst();

        const waistR0 = float(0.045).add(float(1.0).sub(gWind).mul(0.065)).toConst();
        const flareSlope = float(0.18).add(gFlare.mul(0.34)).toConst();
        const compOffset = sin(ang.add(sForm)).mul(gComp.mul(0.045)).mul(absHS).toConst();
        const rInner = waistR0
          .add(pow(absHS, float(0.92)).mul(flareSlope))
          .add(lobeRipple.mul(smoothstep(0.06, 0.36, absHS)))
          .add(compOffset)
          .toConst();
        const dWall = rRad.sub(rInner)
          .add(ridged.sub(0.5).mul(float(0.05).add(gTurb.mul(0.085))))
          .add(fbm.sub(0.5).mul(0.045))
          .toConst();

        const shellSharp = float(280.0).div(float(0.45).add(gThick.mul(1.35))).toConst();
        const mouthCleft = smoothstep(0.96, 0.48, absHS.add(nStreak.g.sub(0.5).mul(0.36))).toConst();
        const ejectPulse = float(0.68).add(sin(absHS.mul(float(6.0).add(gSpace.mul(18.0))).add(sPulse)).mul(0.32)).toConst();

        const wallBand = exp(dWall.mul(dWall).mul(shellSharp.negate())).mul(smoothstep(0.06, 0.22, absH)).toConst();
        const wallPlasma = wallBand.mul(ejectPulse).mul(float(0.24).add(pow(nStreak.g, float(2.2)).mul(1.95))).toConst();

        // Gnarled opaque equatorial dust collar with ray-carving gaps
        const waistH = exp(hAx.mul(hAx).mul(-96.0)).toConst();
        const waistR = smoothstep(0.065, 0.115, rRad).mul(smoothstep(0.34, 0.15, rRad)).toConst();
        const clump = smoothstep(0.28, 0.72, nMid.g.mul(0.50).add(nHi.b.mul(0.50))).toConst();
        const spokeGap = smoothstep(0.18, 0.70, nRuffle.g).toConst();
        const waistDust = waistH.mul(waistR).mul(float(2.4).add(clump.mul(spokeGap).mul(12.0))).toConst();

        // Gossamer outer violet butterfly wings
        const rWing = float(0.085).add(pow(absHS, float(0.68)).mul(float(0.34).add(gFlare.mul(0.42)))).add(lobeRipple.mul(1.4)).toConst();
        const dWing = rRad.sub(rWing).add(fbm.sub(0.5).mul(0.075)).toConst();
        const wingShell = exp(dWing.mul(dWing).mul(-155.0))
          .mul(smoothstep(0.08, 0.26, absH))
          .mul(smoothstep(0.96, 0.42, absHS))
          .mul(float(0.42).add(pow(nStreak.g, float(2.0)).mul(1.15)))
          .toConst();
        const wingVeil = smoothstep(0.03, 0.15, dWall)
          .mul(smoothstep(0.18, 0.03, dWing))
          .mul(smoothstep(0.10, 0.28, absH))
          .mul(smoothstep(0.90, 0.36, absHS))
          .mul(float(0.03).add(pow(nStreak.g, float(2.8)).mul(0.44)))
          .toConst();

        const rimDust = exp(dWall.sub(0.022).mul(dWall.sub(0.022)).mul(-240.0))
          .mul(smoothstep(0.28, 0.72, nStreak.g.mul(0.58).add(ridged.mul(0.42))))
          .mul(smoothstep(0.12, 0.32, absH))
          .mul(3.2)
          .toConst();

        // Luminous turquoise-cyan inner ionized cavity
        const cavityOpen = float(0.05).add(gEvol.mul(0.09)).toConst();
        const innerCavity = smoothstep(0.03, cavityOpen.negate(), dWall)
          .mul(smoothstep(0.08, 0.24, absH))
          .mul(mouthCleft)
          .mul(float(0.14).add(pow(nStreak.g, float(1.9)).mul(0.72)).add(nStreak.r.mul(0.22)))
          .toConst();

        const starHole = smoothstep(0.042, 0.098, rLen).toConst();
        rho.assign(waistDust.add(rimDust.mul(mouthCleft)).add(wingShell.mul(0.32)).mul(starHole));
        xi.assign(wallPlasma.mul(mouthCleft).add(wingShell.mul(0.58)).add(wingVeil.mul(0.46)).add(innerCavity).mul(0.84).mul(starHole));
        sdf.assign(dWall);
        temp.assign(
          clamp(
            innerCavity.mul(2.15)
              .add(smoothstep(0.46, 0.12, rLen).mul(0.42))
              .add(wallBand.mul(0.22))
              .sub(wingShell.mul(0.82))
              .sub(wingVeil.mul(0.78)),
            0.0,
            1.0
          )
        );
      })
        // ──────────────────────────────────────────────────────────────────
        // 1: RING (Fossil Winds — open cyan O-III cavity + cometary knots)
        // ──────────────────────────────────────────────────────────────────
        .ElseIf(u.uMorphology.equal(int(1)), () => {
          const ax = normalize(vec3(0.18, 0.94, 0.28)).toConst();
          const hAx = dot(p, ax).toConst();
          const radVec = p.sub(ax.mul(hAx)).toConst();
          const polarSquash = float(0.85).sub(gOutflow.mul(0.65)).toConst();
          const rEllip = length(radVec.add(ax.mul(hAx.mul(polarSquash)))).toConst();

          const ringR = float(0.32).add(gFlare.mul(0.28)).add(fbm.sub(0.5).mul(0.09)).add(ridged.sub(0.5).mul(0.05)).toConst();
          const dRing = rEllip.sub(ringR).toConst();
          const eqBand = exp(hAx.mul(hAx).mul(float(-4.5).sub(gWind.mul(9.0)))).toConst();
          const shellK = float(96.0).div(float(0.45).add(gThick.mul(1.3))).toConst();

          // Open glowing O-III turquoise inner hole (ZERO dust inside cavity!)
          const cavRadius = ringR.mul(float(0.55).add(gEvol.mul(0.35))).toConst();
          const cavity = smoothstep(cavRadius, 0.08, rEllip).mul(float(0.22).add(nMid.r.mul(0.26))).toConst();

          const torus = exp(dRing.mul(dRing).mul(shellK.negate())).mul(float(0.45).add(eqBand.mul(0.92))).toConst();
          const torusPlasma = torus.mul(float(0.48).add(pow(ridged, float(1.6)).mul(1.2))).toConst();

          const knotAng = atan(radVec.z, radVec.x).toConst();
          const nKnot = texture3DLevel(noiseTex, vec3(cos(knotAng).mul(2.8), sin(knotAng).mul(2.8), hAx.mul(3.4)).add(dustOff.mul(0.35)), 0).toConst();
          const knotBand = exp(dRing.sub(-0.02).mul(dRing.sub(-0.02)).mul(-220.0)).mul(eqBand).toConst();
          const knotDust = knotBand.mul(smoothstep(0.42, 0.78, nKnot.g.mul(0.62).add(nHi.b.mul(0.38)))).mul(4.8).toConst();

          const outerHalo = smoothstep(0.0, 0.14, dRing).mul(smoothstep(0.42, 0.08, dRing)).mul(float(0.18).add(fbm.mul(0.44))).toConst();
          const outerDust = exp(dRing.sub(0.10).mul(dRing.sub(0.10)).mul(-42.0)).mul(float(0.4).add(nMid.b.mul(0.75))).mul(eqBand).toConst();
          const holeClear = smoothstep(cavRadius.mul(0.65), cavRadius.mul(0.98), rEllip).toConst();

          rho.assign(knotDust.add(outerDust).add(torus.mul(0.28)).mul(holeClear));
          xi.assign(cavity.mul(1.15).add(torusPlasma).add(outerHalo.mul(0.88)));
          sdf.assign(dRing);
          temp.assign(clamp(smoothstep(ringR.add(0.08), cavRadius.mul(0.82), rEllip).mul(1.15).sub(outerHalo.mul(0.45)), 0.0, 1.0));
        })
        // ──────────────────────────────────────────────────────────────────
        // 2: NURSERY (Cosmic Cliffs — jagged molecular canyon & pillars)
        // ──────────────────────────────────────────────────────────────────
        .ElseIf(u.uMorphology.equal(int(2)), () => {
          const ridgeAmp = float(0.10).add(gFlare.mul(0.20)).toConst();
          const ridgeWave = sin(p.x.mul(2.5).add(sForm)).mul(cos(p.z.mul(2.0).sub(0.4))).mul(ridgeAmp)
            .add(sin(p.x.mul(float(3.8).add(gSpace.mul(2.8))).sub(p.z.mul(3.1))).mul(0.075))
            .toConst();
          const pHeight = float(0.32).add(gOutflow.mul(0.32)).toConst();
          const pillar1 = exp(dot(vec3(p.x.add(0.40), 0.0, p.z.sub(0.08)), vec3(p.x.add(0.40), 0.0, p.z.sub(0.08))).mul(-16.0)).mul(pHeight).toConst();
          const pillar2 = exp(dot(vec3(p.x.sub(0.12), 0.0, p.z.add(0.18)), vec3(p.x.sub(0.12), 0.0, p.z.add(0.18))).mul(-19.0)).mul(pHeight.mul(1.12)).toConst();
          const pillar3 = exp(dot(vec3(p.x.sub(0.50), 0.0, p.z.sub(0.16)), vec3(p.x.sub(0.50), 0.0, p.z.sub(0.16))).mul(-22.0)).mul(pHeight.mul(0.84)).toConst();

          const cliffNoise = fbm.sub(0.5).mul(float(0.24).add(gTurb.mul(0.32))).add(ridged.sub(0.42).mul(0.26)).toConst();
          const ySurf = float(-0.22).add(ridgeWave).add(pillar1).add(pillar2).add(pillar3).add(cliffNoise).toConst();
          const dCliff = p.y.sub(ySurf).toConst();

          const insideMask = smoothstep(0.04, -0.09, dCliff).toConst();
          const cliffDust = insideMask.mul(max(0.0, float(0.56).add(nMid.r.mul(0.66)).sub(dustPits.mul(0.28)))).mul(5.2).toConst();
          const rimSteam = exp(dCliff.sub(0.03).mul(dCliff.sub(0.03)).mul(float(-220.0).div(float(0.5).add(gThick)))).mul(float(0.68).add(ridged.mul(1.25))).toConst();
          const cavityHaze = smoothstep(-0.02, 0.24, dCliff).mul(smoothstep(0.92, 0.22, p.y)).mul(float(0.14).add(nMacro.r.mul(0.38))).toConst();
          const wisps = smoothstep(0.0, 0.45, dCliff).mul(smoothstep(0.88, 0.14, dCliff)).mul(pow(ridged, float(2.2))).mul(0.65).toConst();

          rho.assign(cliffDust.add(rimSteam.mul(0.42)).add(wisps.mul(0.22)));
          xi.assign(rimSteam.mul(1.38).add(cavityHaze).add(wisps.mul(0.82)));
          sdf.assign(dCliff);
          temp.assign(clamp(smoothstep(-0.10, 0.40, dCliff).mul(0.88).add(rimSteam.mul(0.15)), 0.0, 1.0));
        })
        // ──────────────────────────────────────────────────────────────────
        // 3: CAT'S EYE (3 nested elliptical shells + helical polar jets)
        // ──────────────────────────────────────────────────────────────────
        .ElseIf(u.uMorphology.equal(int(3)), () => {
          const ax = normalize(vec3(-0.26, 0.88, 0.39)).toConst();
          const hAx = dot(p, ax).toConst();
          const rPerp = length(p.sub(ax.mul(hAx))).toConst();
          const spScale = float(0.16).add(gSpace.mul(0.10)).toConst();
          const rBase = float(0.20).add(gFlare.mul(0.16)).toConst();
          const d0 = abs(length(vec3(p.x.mul(1.15), p.y.mul(0.88), p.z)).sub(rBase).add(ridged.sub(0.5).mul(0.045))).toConst();
          const d1 = abs(length(vec3(p.x.mul(0.92), p.y.mul(1.12), p.z.mul(1.06))).sub(rBase.add(spScale)).add(fbm.sub(0.5).mul(0.06))).toConst();
          const d2 = abs(length(vec3(p.x.mul(1.08), p.y.mul(0.90), p.z.mul(0.96))).sub(rBase.add(spScale.mul(2.0))).add(ridged.sub(0.5).mul(0.075))).toConst();
          const shK = float(280.0).div(float(0.5).add(gThick.mul(1.2))).toConst();
          const s0 = exp(d0.mul(d0).mul(shK.negate())).toConst();
          const s1 = exp(d1.mul(d1).mul(shK.mul(-0.68))).toConst();
          const s2 = exp(d2.mul(d2).mul(shK.mul(-0.48))).toConst();
          const jetDist = abs(rPerp.sub(float(0.08).add(abs(hAx).mul(0.06)).add(sin(hAx.mul(18.0).add(sPulse)).mul(0.04)))).toConst();
          const jets = exp(jetDist.mul(jetDist).mul(-380.0)).mul(smoothstep(0.18, 0.36, abs(hAx))).mul(smoothstep(0.92, 0.62, abs(hAx))).mul(1.35).toConst();
          rho.assign(s1.mul(0.82).add(s2.mul(1.08)).add(jets.mul(0.42)));
          xi.assign(s0.mul(1.25).add(s1.mul(0.92)).add(s2.mul(0.68)).add(jets).add(exp(rLen.mul(rLen).mul(-12.0)).mul(0.62)));
          sdf.assign(min(d0, min(d1, d2)));
          temp.assign(clamp(smoothstep(0.68, 0.14, rLen).mul(0.95).add(s0.mul(0.24)), 0.0, 1.0));
        })
        // ──────────────────────────────────────────────────────────────────
        // 4: CRAB SNR (Synchrotron core + RT filament cage)
        // ──────────────────────────────────────────────────────────────────
        .ElseIf(u.uMorphology.equal(int(4)), () => {
          const core = exp(rW.mul(rW).mul(float(-10.5).add(gEvol.mul(4.5)))).mul(float(0.72).add(nMacro.r.mul(0.36))).toConst();
          const shellR = float(0.40).add(gFlare.mul(0.24)).toConst();
          const shellEnv = smoothstep(shellR.sub(0.24), shellR.sub(0.06), rW).mul(smoothstep(shellR.add(0.32), shellR.add(0.04), rW)).toConst();
          const webRaw = pow(clamp(ridged, 0.0, 1.0), float(3.2).sub(gThick.mul(0.9))).toConst();
          const filamentWeb = shellEnv.mul(smoothstep(0.18, 0.72, webRaw)).mul(1.92).toConst();
          rho.assign(shellEnv.mul(smoothstep(0.44, 0.85, dustPits)).mul(1.65).add(filamentWeb.mul(0.40)));
          xi.assign(core.add(filamentWeb.mul(1.18)));
          sdf.assign(float(0.42).sub(webRaw).add(abs(rW.sub(shellR)).mul(0.65)));
          temp.assign(clamp(smoothstep(0.68, 0.18, rW).mul(0.92).add(core.mul(0.25)), 0.0, 1.0));
        })
        // ──────────────────────────────────────────────────────────────────
        // 5: SECTOR H-II (Localized wispy clouds, NO floor slab)
        // ──────────────────────────────────────────────────────────────────
        .ElseIf(u.uMorphology.equal(int(5)), () => {
          maskMode.assign(0.0);
          buildSectorHiiField(p, pw, fbm, ridged, dustPits, nMacro, nMid, nHi, u, { rho, xi, sdf, temp });
        })
        // ──────────────────────────────────────────────────────────────────
        // 6: GALAXY DISK (Thin logarithmic spiral arms + dark dust lanes)
        // ──────────────────────────────────────────────────────────────────
        .Else(() => {
          maskMode.assign(0.0);
          buildGalaxyDiskField(p, pw, fbm, ridged, dustPits, nMacro, nMid, nHi, u, { rho, xi, sdf, temp });
        });

      const boxEdge = max(abs(p.x), max(abs(p.y), abs(p.z))).toConst();
      const edgeFade = smoothstep(0.985, 0.82, boxEdge).toConst();
      // Erode spherical envelope with macro noise so Cosmic Cliffs & nebulae never look like round balls
      const noisyR = rLen.add(nMacro.r.sub(0.5).mul(0.26)).add(ridged.sub(0.5).mul(0.12)).toConst();
      const sphereFade = smoothstep(1.06, 0.72, noisyR).toConst();
      const mask = edgeFade.mul(mix(float(1.0), sphereFade, maskMode)).toConst();

      textureStore(
        matterTex,
        coords,
        vec4(max(0.0, rho.mul(mask)), max(0.0, xi.mul(mask)), mix(float(0.65), sdf, mask), clamp(temp, 0.0, 1.0))
      );
    });
  })().compute(voxelCount).setName('VolumetricNebula / MatterBake');
}

export function createOccupancyBakeKernel(matterTex: Storage3DTexture, occupancyTex: Storage3DTexture) {
  const [ow, oh, od] = OCC_DIM;
  const voxelCount = ow * oh * od;
  const invOcc = vec3(1 / ow, 1 / oh, 1 / od);
  const invMatter = vec3(1 / MATTER_DIM[0], 1 / MATTER_DIM[1], 1 / MATTER_DIM[2]);

  return Fn(() => {
    If(instanceIndex.lessThan(uint(voxelCount)), () => {
      const ix = instanceIndex.mod(uint(ow));
      const iy = instanceIndex.div(uint(ow)).mod(uint(oh));
      const iz = instanceIndex.div(uint(ow * oh));
      const coords = uvec3(ix, iy, iz).toConst();
      const uvwBase = vec3(coords).mul(invOcc).toConst();
      const maxRho = float(0.0).toVar();
      const maxXi = float(0.0).toVar();
      const minAbsD = float(1.0).toVar();

      Loop({ start: int(0), end: int(8), type: 'int', condition: '<' }, ({ i }) => {
        const ox = float(i.bitAnd(int(1))).mul(2.0).add(1.0);
        const oy = float(i.shiftRight(int(1)).bitAnd(int(1))).mul(2.0).add(1.0);
        const oz = float(i.shiftRight(int(2)).bitAnd(int(1))).mul(2.0).add(1.0);
        const sampleUvw = clamp(uvwBase.add(vec3(ox, oy, oz).mul(invMatter)), vec3(0.002), vec3(0.998)).toConst();
        const m = texture3DLevel(matterTex, sampleUvw, 0).toConst();
        maxRho.assign(max(maxRho, m.r));
        maxXi.assign(max(maxXi, m.g));
        minAbsD.assign(min(minAbsD, abs(m.b)));
      });

      const ribbonOcc = float(1.0).sub(smoothstep(0.0, 0.14, minAbsD)).toConst();
      textureStore(occupancyTex, coords, vec4(maxRho, maxXi, minAbsD, max(maxRho, max(maxXi, ribbonOcc.mul(0.5)))));
    });
  })().compute(voxelCount).setName('VolumetricNebula / OccupancyBake');
}
