/**
 * Zook Astro — Nested High-Resolution Inner Dust Torus Baker (`coreTex`)
 *
 * Bakes a zoomed-in `160×96×96` `RGBA8` volume dedicated ONLY to the inner
 * equatorial dust collar (`[-0.46..0.46, -0.28..0.28, -0.28..0.28]`):
 *   - R: `sqrt(rhoCore / 12.0)` — exponentially clumped dark dust knots
 *   - G: `sqrt(coreFire / 4.0)` — blazing star-facing golden inner rims
 *   - B: `0.5 + coreDepth * 6.0` — knot surface signed distance
 *   - A: `sqrt(coreRays / 4.0)` — radial wind plumes bursting between clumps
 */

import type * as THREE from 'three';
import type { Storage3DTexture } from 'three/webgpu';
import {
  Fn,
  If,
  abs,
  atan,
  clamp,
  cos,
  exp,
  float,
  instanceIndex,
  int,
  length,
  max,
  sin,
  smoothstep,
  sqrt,
  texture3DLevel,
  textureStore,
  uint,
  uvec3,
  vec3,
  vec4,
} from 'three/tsl';
import { CORE_DIM } from './volumetricNebulaTypes';
import type { NebulaBakeUniforms } from './volumetricNebulaBake';

export const CORE_HALF_EXTENT = [0.46, 0.28, 0.28] as const;

export function createCoreBakeKernel(
  coreTex: Storage3DTexture,
  noiseTex: THREE.Data3DTexture,
  u: NebulaBakeUniforms
) {
  const [w, h, d] = CORE_DIM;
  const voxelCount = w * h * d;
  const invSize = vec3(1 / w, 1 / h, 1 / d);
  const c26 = float(0.898794);
  const s26 = float(0.438371);

  return Fn(() => {
    If(instanceIndex.lessThan(uint(voxelCount)), () => {
      const ix = instanceIndex.mod(uint(w));
      const iy = instanceIndex.div(uint(w)).mod(uint(h));
      const iz = instanceIndex.div(uint(w * h));
      const coords = uvec3(ix, iy, iz).toConst();

      const pUnit = vec3(coords).add(0.5).mul(invSize).mul(2.0).sub(1.0).toConst();
      const outR = float(0.0).toVar();
      const outG = float(0.0).toVar();
      const outB = float(0.95).toVar();
      const outA = float(0.0).toVar();

      const sDust = u.uSeedVec.w.toConst();
      const dustOff = vec3(cos(sDust.mul(1.53)), sin(sDust.mul(2.31)), cos(sDust.mul(1.17))).mul(2.7).toConst();
      const gWind = u.uGeo0.x.toConst();
      const gComp = u.uGeo0.w.toConst();
      const gTurb = u.uGeo1.y.toConst();
      const gEvol = u.uGeo1.z.toConst();

      // ──────────────────────────────────────────────────────────────────
      // 0: BIPOLAR — Exponentially-clumped tilted inner dusty torus
      // ──────────────────────────────────────────────────────────────────
      If(u.uMorphology.equal(int(0)), () => {
        const pW = pUnit.mul(vec3(CORE_HALF_EXTENT[0], CORE_HALF_EXTENT[1], CORE_HALF_EXTENT[2])).toConst();
        const r3 = length(pW).toConst();

        // Tilt inner torus by 26° to match Chrysalis's oblique dark collar
        const tx = pW.x.mul(c26).sub(pW.y.mul(s26)).toConst();
        const ty = pW.x.mul(s26).add(pW.y.mul(c26)).toConst();
        const tz = pW.z.toConst();

        const rYZ = length(vec3(0.0, ty, tz)).toConst();
        const shear = gComp.mul(2.1).mul(rYZ).add(gEvol.mul(0.44)).toConst();
        const qy = ty.mul(cos(shear)).sub(tz.mul(sin(shear))).toConst();
        const qz = ty.mul(sin(shear)).add(tz.mul(cos(shear))).toConst();
        const q = vec3(tx, qy, qz).toConst();

        // 4-octave high-contrast clump noise inside inner waist
        const n0 = texture3DLevel(noiseTex, q.mul(2.4).add(dustOff.mul(0.13)), 0).toConst();
        const n1 = texture3DLevel(noiseTex, q.mul(5.8).add(dustOff.mul(0.31)).add(n0.rgb.mul(0.24)), 0).toConst();
        const n2 = texture3DLevel(noiseTex, q.mul(12.6).sub(dustOff.mul(0.19)), 0).toConst();
        const clumpField = n0.r.mul(0.30).add(n1.g.mul(0.42)).add(n2.b.mul(0.28)).toConst();

        // Radial azimuth wind spokes cutting gaps straight through the torus
        const ang = atan(qz, qy).toConst();
        const nSpoke = texture3DLevel(noiseTex, vec3(cos(ang).mul(3.6), sin(ang).mul(3.6), tx.mul(6.2)).add(dustOff.mul(0.41)), 0).toConst();
        const spokeCut = smoothstep(0.24, 0.72, nSpoke.g.mul(0.65).add(n1.g.mul(0.35))).toConst();

        // Warped midplane torus profile + inner compact ring
        const xWarp = tx.add(n0.r.sub(0.5).mul(0.048).mul(float(0.6).add(gTurb))).toConst();
        const wDisk = float(0.052).add(rYZ.mul(0.22)).toConst();
        const disk = exp(xWarp.div(wDisk).mul(xWarp.div(wDisk)).mul(-1.8)).mul(exp(rYZ.div(float(0.205)).mul(rYZ.div(float(0.205))).mul(-1.2))).toConst();
        const ringKnot = exp(xWarp.div(float(0.042)).mul(xWarp.div(float(0.042))).mul(-1.8))
          .mul(exp(rYZ.sub(0.118).div(float(0.072)).mul(rYZ.sub(0.118).div(float(0.072))).mul(-1.4)))
          .toConst();

        // Exponential clumping creates razor-sharp ink-black knots + open ray gaps
        const expClump = exp(clumpField.mul(2.42).sub(0.36)).toConst();

        // Carve bipolar polar escape cones + clear hole around the central blue-white star
        const polarCos = abs(tx).div(max(r3, float(0.008))).toConst();
        const coneOpen = float(1.0).sub(smoothstep(float(0.66).sub(gWind.mul(0.14)), float(0.88), polarCos)).toConst();
        const starClear = smoothstep(0.036, 0.082, r3).toConst();
        const boxFade = smoothstep(0.98, 0.74, max(abs(pUnit.x), max(abs(pUnit.y), abs(pUnit.z)))).toConst();

        const rawRho = disk.add(ringKnot.mul(1.85)).mul(expClump).mul(float(0.32).add(spokeCut.mul(1.65))).mul(coneOpen).mul(starClear).mul(boxFade).toConst();

        // Star-facing blazing golden inner rim where light strikes inner clumps
        const innerFace = exp(rYZ.sub(0.098).div(float(0.034)).mul(rYZ.sub(0.098).div(float(0.034))).mul(-2.2))
          .mul(smoothstep(0.28, 0.85, rawRho))
          .mul(coneOpen)
          .mul(starClear)
          .toConst();
        const rays = smoothstep(0.36, 0.84, float(1.0).sub(spokeCut))
          .mul(exp(r3.mul(-4.5)))
          .mul(smoothstep(0.04, 0.14, r3))
          .mul(smoothstep(0.95, 0.45, polarCos))
          .mul(boxFade)
          .toConst();

        const depthSdf = clamp(float(0.26).sub(rawRho.mul(0.14)), -0.35, 0.55).toConst();

        outR.assign(sqrt(clamp(rawRho.div(float(12.0)), 0.0, 1.0)));
        outG.assign(sqrt(clamp(innerFace.mul(2.8).div(float(4.0)), 0.0, 1.0)));
        outB.assign(clamp(float(0.5).add(depthSdf.mul(6.0)), 0.0, 1.0));
        outA.assign(sqrt(clamp(rays.mul(2.4).div(float(4.0)), 0.0, 1.0)));
      })
        // ──────────────────────────────────────────────────────────────────
        // 1: RING — Dense inner cometary knots (carve sharp shadow spokes)
        // ──────────────────────────────────────────────────────────────────
        .ElseIf(u.uMorphology.equal(int(1)), () => {
          const pW = pUnit.mul(vec3(CORE_HALF_EXTENT[0], CORE_HALF_EXTENT[1], CORE_HALF_EXTENT[2])).toConst();
          const rXZ = length(vec3(pW.x, 0.0, pW.z)).toConst();
          const ang = atan(pW.z, pW.x).toConst();
          const nK = texture3DLevel(noiseTex, vec3(cos(ang).mul(4.0), sin(ang).mul(4.0), pW.y.mul(8.0)).add(dustOff.mul(0.23)), 0).toConst();
          const bandR = exp(rXZ.sub(0.34).div(float(0.045)).mul(rXZ.sub(0.34).div(float(0.045))).mul(-2.0)).toConst();
          const bandY = exp(pW.y.div(float(0.055)).mul(pW.y.div(float(0.055))).mul(-2.0)).toConst();
          const expK = exp(nK.g.mul(2.3).sub(0.95)).toConst();
          const kRho = bandR.mul(bandY).mul(expK).mul(smoothstep(0.45, 0.80, nK.g)).toConst();
          outR.assign(sqrt(clamp(kRho.div(float(12.0)), 0.0, 1.0)));
          outG.assign(sqrt(clamp(kRho.mul(0.45).div(float(4.0)), 0.0, 1.0)));
          outB.assign(clamp(float(0.5).add(float(0.25).sub(kRho.mul(0.12)).mul(6.0)), 0.0, 1.0));
          outA.assign(float(0.0));
        });

      textureStore(coreTex, coords, vec4(outR, outG, outB, outA));
    });
  })().compute(voxelCount).setName('VolumetricNebula / CoreBake');
}
