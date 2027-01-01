/**
 * Zook Astro — WebGPU 3D Matter + SDF + Occupancy Compute Baker
 *
 * Bakes a 160×128×128 `Storage3DTexture` (`rgba16float`):
 *   - R: dust density (`rho`)
 *   - G: ionized plasma emission (`xi`)
 *   - B: thin-sheet ionization membrane signed-distance (`d`)
 *   - A: temperature / cavity weighting (`T`, 0 = cool outer / rust, 1 = hot core)
 *
 * Plus a 40×32×32 coarse occupancy texture (`4×4×4` cell max/min summary) for
 * fast empty-space skipping in the raymarcher.
 *
 * All 5 morphologies (`bipolar`, `ring`, `nursery`, `cats-eye`, `crab-snr`) are
 * evaluated procedurally inside a single compiled TSL compute kernel.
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

export function createNebulaBakeUniforms() {
  return {
    uMorphology: uniform(0, 'int'),
    uSeed: uniform(0.0),
    uDustScale: uniform(1.15),
    uBlob0: uniform(new THREE.Vector4(0, 0, 0, 0)),
    uBlob1: uniform(new THREE.Vector4(0, 0, 0, 0)),
    uBlob2: uniform(new THREE.Vector4(0, 0, 0, 0)),
    uBlob3: uniform(new THREE.Vector4(0, 0, 0, 0)),
  };
}

export type NebulaBakeUniforms = ReturnType<typeof createNebulaBakeUniforms>;

/**
 * Pass 1: Procedural matter + membrane SDF bake into `matterTex` (160×128×128).
 * Strictly write-only on `matterTex`, read-only on `noiseTex` (`64³` tileable).
 */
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

      // Normalized volume coordinates in [-1, 1]^3
      const p = vec3(coords).add(0.5).mul(invSize).mul(2.0).sub(1.0).toConst();
      const seedOff = vec3(
        sin(u.uSeed.mul(1.73)).mul(3.1),
        cos(u.uSeed.mul(2.19)).mul(2.7),
        sin(u.uSeed.mul(0.89).add(1.3)).mul(3.5)
      ).toConst();

      // Domain-warped 3D noise samples (explicit LOD 0 for WebGPU compute)
      const nMacro = texture3DLevel(noiseTex, p.mul(0.44).add(seedOff.mul(0.11)), 0).toConst();
      const warpVec = vec3(
        nMacro.r.sub(0.5),
        nMacro.g.sub(0.5),
        nMacro.a.sub(0.5)
      ).mul(0.28).toConst();
      const pw = p.add(warpVec).toConst();

      const nMid = texture3DLevel(noiseTex, pw.mul(0.88).add(seedOff.mul(0.23)), 0).toConst();
      const nHi = texture3DLevel(noiseTex, pw.mul(1.92).add(seedOff.mul(0.37)), 0).toConst();

      const fbm = nMacro.r.mul(0.42).add(nMid.r.mul(0.40)).add(nHi.r.mul(0.18)).toConst();
      const ridged = nMid.g.mul(0.58).add(nHi.g.mul(0.42)).toConst();
      const dustPits = nHi.b.toConst();

      const rLen = length(p).toConst();
      const rW = length(pw).toConst();

      const rho = float(0.0).toVar();
      const xi = float(0.0).toVar();
      const sdf = float(1.0).toVar();
      const temp = float(0.5).toVar();

      // ──────────────────────────────────────────────────────────────────
      // 0: BIPOLAR (Chrysalis-style pinched hourglass, dark waist, wings)
      // ──────────────────────────────────────────────────────────────────
      If(u.uMorphology.equal(int(0)), () => {
        const ax = normalize(vec3(0.76, 0.56, 0.32)).toConst();
        const hAx = dot(p, ax).toConst();
        const radialVec = p.sub(ax.mul(hAx)).toConst();
        const rRad = length(radialVec).toConst();

        // Azimuthal outflow striations radiating cleanly from the pinched waist
        const uAxis = normalize(vec3(-0.56, 0.76, 0.14)).toConst();
        const vAxis = normalize(vec3(-0.18, -0.26, 0.94)).toConst();
        const ang = atan(dot(radialVec, vAxis), dot(radialVec, uAxis)).toConst();
        const streakCoord = vec3(
          cos(ang).mul(2.15),
          sin(ang).mul(2.15),
          hAx.mul(0.36)
        ).add(seedOff.mul(0.19)).toConst();
        const nStreak = texture3DLevel(noiseTex, streakCoord, 0).toConst();
        const nRuffle = texture3DLevel(noiseTex, vec3(cos(ang).mul(3.4), sin(ang).mul(3.4), hAx.mul(0.8)), 0).toConst();

        const absH = abs(hAx).toConst();
        const lobeRipple = sin(ang.mul(3.0).add(hAx.mul(3.8)).add(u.uSeed)).mul(0.055)
          .add(cos(ang.mul(5.0).sub(hAx.mul(2.4))).mul(0.032))
          .add(nRuffle.g.sub(0.5).mul(0.095))
          .toConst();
        // Tight pinched waist expanding into sculpted hourglass lobes with ruffled mouth
        const rInner = float(0.068)
          .add(pow(absH, float(0.95)).mul(0.34))
          .add(lobeRipple.mul(smoothstep(0.05, 0.38, absH)))
          .toConst();
        const dWall = rRad.sub(rInner)
          .add(ridged.sub(0.5).mul(0.088))
          .add(fbm.sub(0.5).mul(0.048))
          .toConst();

        // Inner bright turquoise/gold ionized cavity cone with scalloped cleft
        const mouthCleft = smoothstep(0.92, 0.50, absH.add(nStreak.g.sub(0.5).mul(0.32))).toConst();
        const wallBand = exp(dWall.mul(dWall).mul(-175.0)).mul(smoothstep(0.08, 0.24, absH)).toConst();
        const wallPlasma = wallBand.mul(float(0.28).add(pow(nStreak.g, float(2.4)).mul(1.85))).toConst();

        // Gnarled opaque equatorial dust torus right around the central star
        // High-frequency azimuthal gaps let razor-sharp golden rays punch between clumps
        const waistH = exp(hAx.mul(hAx).mul(-92.0)).toConst();
        const waistR = smoothstep(0.068, 0.125, rRad).mul(smoothstep(0.34, 0.16, rRad)).toConst();
        const clump = smoothstep(0.30, 0.72, nMid.g.mul(0.52).add(nHi.b.mul(0.48))).toConst();
        const spokeGap = smoothstep(0.20, 0.72, nRuffle.g).toConst();
        const waistDust = waistH.mul(waistR).mul(float(2.2).add(clump.mul(spokeGap).mul(11.5))).toConst();

        // Sweeping outer translucent rose-violet butterfly wings (gossamer, not hazy!)
        const rWing = float(0.09).add(pow(absH, float(0.68)).mul(0.56)).add(lobeRipple.mul(1.4)).toConst();
        const dWing = rRad.sub(rWing).add(fbm.sub(0.5).mul(0.075)).toConst();
        const wingShell = exp(dWing.mul(dWing).mul(-140.0))
          .mul(smoothstep(0.08, 0.28, absH))
          .mul(smoothstep(0.94, 0.42, absH))
          .mul(float(0.45).add(pow(nStreak.g, float(2.0)).mul(1.1)))
          .toConst();
        const wingVeil = smoothstep(0.04, 0.16, dWall)
          .mul(smoothstep(0.20, 0.04, dWing))
          .mul(smoothstep(0.10, 0.30, absH))
          .mul(smoothstep(0.88, 0.36, absH))
          .mul(float(0.04).add(pow(nStreak.g, float(2.6)).mul(0.46)))
          .toConst();

        // Rim dust wisps carving crepuscular rays straight down the lobes
        const rimDust = exp(dWall.sub(0.02).mul(dWall.sub(0.02)).mul(-240.0))
          .mul(smoothstep(0.30, 0.74, nStreak.g.mul(0.6).add(ridged.mul(0.4))))
          .mul(smoothstep(0.12, 0.34, absH))
          .mul(3.4)
          .toConst();

        // Glowing cyan/blue central jet cavity (hollow right near star!)
        const innerCavity = smoothstep(0.02, -0.09, dWall)
          .mul(smoothstep(0.07, 0.24, absH))
          .mul(mouthCleft)
          .mul(float(0.06).add(pow(nStreak.g, float(2.2)).mul(0.58)).add(nStreak.r.mul(0.14)))
          .toConst();

        // Clear immediate neighborhood of central blue-white star
        const starHole = smoothstep(0.045, 0.105, rLen).toConst();

        rho.assign(waistDust.add(rimDust.mul(mouthCleft)).add(wingShell.mul(0.38)).mul(starHole));
        xi.assign(wallPlasma.mul(mouthCleft).add(wingShell.mul(0.62)).add(wingVeil.mul(0.52)).add(innerCavity).mul(0.76).mul(starHole));
        const sdfMask = smoothstep(0.09, 0.24, absH).mul(mouthCleft).toConst();
        sdf.assign(mix(float(0.65), dWall, sdfMask));
        temp.assign(
          clamp(
            innerCavity.mul(1.45)
              .add(smoothstep(0.48, 0.08, rLen).mul(0.58))
              .add(wallBand.mul(0.28))
              .sub(wingShell.mul(0.72))
              .sub(wingVeil.mul(0.68)),
            0.0,
            1.0
          )
        );
      })
        // ──────────────────────────────────────────────────────────────────
        // 1: RING (Fossil Winds-style hollow O-III barrel + cometary knots)
        // ──────────────────────────────────────────────────────────────────
        .ElseIf(u.uMorphology.equal(int(1)), () => {
          const ax = normalize(vec3(0.18, 0.94, 0.28)).toConst();
          const hAx = dot(p, ax).toConst();
          const radVec = p.sub(ax.mul(hAx)).toConst();
          const rRad = length(radVec).toConst();
          const rEllip = length(vec3(radVec.x, radVec.y, radVec.z).add(ax.mul(hAx.mul(0.42)))).toConst();

          const ringR = float(0.46).add(fbm.sub(0.5).mul(0.11)).add(ridged.sub(0.5).mul(0.06)).toConst();
          const dRing = rEllip.sub(ringR).toConst();
          const eqBand = exp(hAx.mul(hAx).mul(-8.5)).toConst();

          // Hollow glowing cyan inner cavity
          const cavity = smoothstep(0.42, 0.08, rEllip).mul(float(0.18).add(nMid.r.mul(0.22))).toConst();

          // Main braided shock torus
          const torus = exp(dRing.mul(dRing).mul(-52.0)).mul(float(0.55).add(eqBand.mul(0.85))).toConst();
          const torusPlasma = torus.mul(float(0.55).add(ridged.mul(0.92))).toConst();

          // Cometary dust knots along the inner rim (cast crisp radial spokes)
          const knotAng = atan(radVec.z, radVec.x).toConst();
          const knotCoord = vec3(
            cos(knotAng).mul(2.4),
            sin(knotAng).mul(2.4),
            hAx.mul(3.2)
          ).add(seedOff.mul(0.41)).toConst();
          const nKnot = texture3DLevel(noiseTex, knotCoord, 0).toConst();
          const knotBand = exp(dRing.sub(-0.025).mul(dRing.sub(-0.025)).mul(-180.0)).mul(eqBand).toConst();
          const knotDust = knotBand.mul(smoothstep(0.40, 0.78, nKnot.g.mul(0.65).add(nHi.b.mul(0.35)))).mul(4.2).toConst();

          // Outer warm amber/crimson halo capturing knot shadow spokes
          const outerHalo = smoothstep(0.0, 0.14, dRing)
            .mul(smoothstep(0.42, 0.08, dRing))
            .mul(float(0.22).add(fbm.mul(0.48)))
            .toConst();
          const outerDust = exp(dRing.sub(0.09).mul(dRing.sub(0.09)).mul(-34.0))
            .mul(float(0.45).add(nMid.b.mul(0.75)))
            .mul(eqBand)
            .toConst();

          rho.assign(knotDust.add(outerDust).add(torus.mul(0.35)));
          xi.assign(cavity.add(torusPlasma).add(outerHalo.mul(0.95)));
          sdf.assign(dRing);
          temp.assign(
            clamp(
              smoothstep(0.62, 0.18, rRad).mul(0.88).add(cavity.mul(0.4)).sub(outerHalo.mul(0.3)),
              0.0,
              1.0
            )
          );
        })
        // ──────────────────────────────────────────────────────────────────
        // 2: NURSERY (Carina Cosmic Cliffs + towering pillars + Sector H-II)
        // ──────────────────────────────────────────────────────────────────
        .ElseIf(u.uMorphology.equal(int(2)), () => {
          // Sweeping mountain ridge + eroded molecular cliff wall
          const ridgeWave = sin(p.x.mul(2.5).add(u.uSeed)).mul(cos(p.z.mul(2.0).sub(0.4))).mul(0.18)
            .add(sin(p.x.mul(4.8).sub(p.z.mul(3.1))).mul(0.065))
            .toConst();

          const pillar1 = exp(dot(vec3(p.x.add(0.40), 0.0, p.z.sub(0.08)), vec3(p.x.add(0.40), 0.0, p.z.sub(0.08))).mul(-16.0)).mul(0.46).toConst();
          const pillar2 = exp(dot(vec3(p.x.sub(0.12), 0.0, p.z.add(0.18)), vec3(p.x.sub(0.12), 0.0, p.z.add(0.18))).mul(-19.0)).mul(0.52).toConst();
          const pillar3 = exp(dot(vec3(p.x.sub(0.50), 0.0, p.z.sub(0.16)), vec3(p.x.sub(0.50), 0.0, p.z.sub(0.16))).mul(-22.0)).mul(0.38).toConst();

          const cliffNoise = fbm.sub(0.5).mul(0.38).add(ridged.sub(0.42).mul(0.24)).toConst();
          const ySurf = float(-0.18).add(ridgeWave).add(pillar1).add(pillar2).add(pillar3).add(cliffNoise).toConst();
          const dCliff = p.y.sub(ySurf).toVar();

          // Optional Sector H-II custom blob anchors (blend softly when active)
          const blobSum = float(0.0).toVar();
          const addBlob = (b: NebulaBakeUniforms['uBlob0']) => {
            const wB = b.w;
            If(wB.greaterThan(0.01), () => {
              const bd = length(p.sub(b.xyz)).toConst();
              const infl = exp(bd.mul(bd).mul(-6.8)).mul(wB).toConst();
              blobSum.addAssign(infl);
              dCliff.subAssign(infl.mul(0.28));
            });
          };
          addBlob(u.uBlob0);
          addBlob(u.uBlob1);
          addBlob(u.uBlob2);
          addBlob(u.uBlob3);

          // Dense opaque rust-brown molecular cliff below ySurf
          const insideMask = smoothstep(0.04, -0.10, dCliff).toConst();
          const cliffErosion = float(0.58).add(nMid.r.mul(0.62)).sub(dustPits.mul(0.26)).toConst();
          const cliffDust = insideMask.mul(max(0.0, cliffErosion)).mul(4.8).toConst();

          // Blazing gold photoevaporation rim right on ySurf
          const rimSteam = exp(dCliff.sub(0.035).mul(dCliff.sub(0.035)).mul(-140.0))
            .mul(float(0.62).add(ridged.mul(1.1)))
            .toConst();

          // Glowing blue-teal H-II cavity above the cliffs
          const cavityHaze = smoothstep(-0.02, 0.22, dCliff)
            .mul(smoothstep(0.95, 0.26, p.y))
            .mul(float(0.20).add(nMacro.r.mul(0.32)).add(blobSum.mul(0.55)))
            .toConst();
          const wisps = smoothstep(0.0, 0.45, dCliff)
            .mul(smoothstep(0.88, 0.14, dCliff))
            .mul(pow(ridged, float(2.0)))
            .mul(0.55)
            .toConst();

          rho.assign(cliffDust.add(rimSteam.mul(0.45)).add(wisps.mul(0.24)));
          xi.assign(rimSteam.mul(1.35).add(cavityHaze).add(wisps.mul(0.75)));
          sdf.assign(dCliff);
          temp.assign(
            clamp(
              smoothstep(-0.12, 0.42, dCliff).mul(0.85).add(rimSteam.mul(0.18)),
              0.0,
              1.0
            )
          );
        })
        // ──────────────────────────────────────────────────────────────────
        // 3: CAT'S EYE (3 nested tilted elliptical shells + helical jets)
        // ──────────────────────────────────────────────────────────────────
        .ElseIf(u.uMorphology.equal(int(3)), () => {
          const ax = normalize(vec3(-0.26, 0.88, 0.39)).toConst();
          const hAx = dot(p, ax).toConst();
          const rPerp = length(p.sub(ax.mul(hAx))).toConst();

          const d0 = abs(length(vec3(p.x.mul(1.15), p.y.mul(0.88), p.z)).sub(0.27).add(ridged.sub(0.5).mul(0.045))).toConst();
          const d1 = abs(length(vec3(p.x.mul(0.92), p.y.mul(1.12), p.z.mul(1.06))).sub(0.47).add(fbm.sub(0.5).mul(0.06))).toConst();
          const d2 = abs(length(vec3(p.x.mul(1.08), p.y.mul(0.90), p.z.mul(0.96))).sub(0.68).add(ridged.sub(0.5).mul(0.075))).toConst();
          const dMin = min(d0, min(d1, d2)).toConst();

          const s0 = exp(d0.mul(d0).mul(-260.0)).toConst();
          const s1 = exp(d1.mul(d1).mul(-170.0)).toConst();
          const s2 = exp(d2.mul(d2).mul(-120.0)).toConst();

          // Braided helical polar jets
          const helixR = float(0.085).add(abs(hAx).mul(0.06)).toConst();
          const helixWave = sin(hAx.mul(18.0).add(u.uSeed)).mul(0.04).toConst();
          const jetDist = abs(rPerp.sub(helixR.add(helixWave))).toConst();
          const jets = exp(jetDist.mul(jetDist).mul(-380.0))
            .mul(smoothstep(0.18, 0.36, abs(hAx)))
            .mul(smoothstep(0.92, 0.62, abs(hAx)))
            .mul(1.35)
            .toConst();

          const coreGlow = exp(rLen.mul(rLen).mul(-11.0)).mul(0.65).toConst();
          rho.assign(s1.mul(0.85).add(s2.mul(1.15)).add(jets.mul(0.45)));
          xi.assign(s0.mul(1.25).add(s1.mul(0.92)).add(s2.mul(0.68)).add(jets).add(coreGlow));
          sdf.assign(dMin);
          temp.assign(clamp(float(0.95).mul(smoothstep(0.65, 0.14, rLen)).add(s0.mul(0.25)), 0.0, 1.0));
        })
        // ──────────────────────────────────────────────────────────────────
        // 4: CRAB SNR (Pulsar-wind synchrotron core + RT filament web)
        // ──────────────────────────────────────────────────────────────────
        .Else(() => {
          const core = exp(rW.mul(rW).mul(-7.2)).mul(float(0.72).add(nMacro.r.mul(0.35))).toConst();
          const shellEnv = smoothstep(0.22, 0.42, rW).mul(smoothstep(0.88, 0.56, rW)).toConst();

          // Crisp 3D Rayleigh-Taylor ionized filament cage
          const webRaw = pow(clamp(ridged, 0.0, 1.0), float(2.85)).toConst();
          const filamentWeb = shellEnv.mul(smoothstep(0.18, 0.72, webRaw)).mul(1.85).toConst();
          const dustPockets = shellEnv.mul(smoothstep(0.45, 0.85, dustPits)).mul(1.55).toConst();

          rho.assign(dustPockets.add(filamentWeb.mul(0.42)));
          xi.assign(core.add(filamentWeb.mul(1.12)));
          sdf.assign(float(0.42).sub(webRaw).add(abs(rW.sub(0.56)).mul(0.65)));
          temp.assign(clamp(smoothstep(0.66, 0.18, rW).mul(0.92).add(core.mul(0.25)), 0.0, 1.0));
        });

      // Smooth outer bounding-box taper so nebula never clips cube faces
      const boxEdge = max(abs(p.x), max(abs(p.y), abs(p.z))).toConst();
      const edgeFade = smoothstep(0.985, 0.80, boxEdge).toConst();
      const sphereFade = smoothstep(1.12, 0.78, rLen).toConst();
      const mask = edgeFade.mul(sphereFade).toConst();

      const finalRho = max(0.0, rho.mul(mask)).toConst();
      const finalXi = max(0.0, xi.mul(mask)).toConst();
      const finalSdf = mix(float(0.65), sdf, mask).toConst();

      textureStore(matterTex, coords, vec4(finalRho, finalXi, finalSdf, clamp(temp, 0.0, 1.0)));
    });
  })().compute(voxelCount).setName('VolumetricNebula / MatterBake');
}

/**
 * Pass 2: 40×32×32 coarse occupancy summary (`4×4×4` cells of `matterTex`).
 * Samples 8 representative sub-cells per coarse voxel for a sub-millisecond bake.
 */
export function createOccupancyBakeKernel(
  matterTex: Storage3DTexture,
  occupancyTex: Storage3DTexture
) {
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
        const sampleUvw = clamp(
          uvwBase.add(vec3(ox, oy, oz).mul(invMatter)),
          vec3(0.002),
          vec3(0.998)
        ).toConst();
        const m = texture3DLevel(matterTex, sampleUvw, 0).toConst();
        maxRho.assign(max(maxRho, m.r));
        maxXi.assign(max(maxXi, m.g));
        minAbsD.assign(min(minAbsD, abs(m.b)));
      });

      const ribbonOcc = float(1.0).sub(smoothstep(0.0, 0.14, minAbsD)).toConst();
      const occFlag = max(maxRho, max(maxXi, ribbonOcc.mul(0.5))).toConst();
      textureStore(occupancyTex, coords, vec4(maxRho, maxXi, minAbsD, occFlag));
    });
  })().compute(voxelCount).setName('VolumetricNebula / OccupancyBake');
}
