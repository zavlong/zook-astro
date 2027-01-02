/**
 * Zook Astro — `gaussian-splat-lite` TSL `SplatModifier` for 4-Scale Volumetric JWST 3DGS Nebulae
 *
 * Pure `three/tsl` modifier (identical execution on BOTH native WebGPU compute
 * and WebGL2 fallback inside Three.js `WebGPURenderer`).
 *
 * Tuned for the High-FPS 4-Scale Volumetric Interstellar Cloud Stack:
 *  - Translucent premultiplied emission alpha (`0.38×`) with deeper highlight opacity
 *    rolloff (`0.68×` across `0.32..0.84` luma) and hue-preserving RGB shoulder rolloff
 *    so layered gas volumes keep rich jewel-toned depth without cotton-candy washout.
 *  - Boosted jewel-toned narrowband saturation (`1.16×`) on glowing O-III / H-alpha /
 *    S-II / violet-indigo emission clouds while keeping embedded newborn OB stars crisp.
 *  - Soft volumetric dark dust absorption (`0.55×`) separating feathery smoky outer
 *    dust veils (`#1a0d12`) from ragged dark Bok globule cores (`#070407`) — both
 *    quiescent without shimmer bleed or glossy blob edges.
 *  - Smooth slow dual-harmonic divergence-free 3D curl turbulence + gentle radial breath.
 *  - Silky near-camera proximity fade with gentle melt swell so fly-throughs never pop.
 */

import * as THREE from 'three';
import { SplatModifier } from 'gaussian-splat-lite';
import {
  If,
  clamp,
  cos,
  dot,
  float,
  length,
  max,
  mix,
  sin,
  smoothstep,
  uint,
  vec3,
} from 'three/tsl';

/**
 * Creates the unified volumetric nebula `SplatModifier` shared by both
 * `'planetary'` and `'sector'` 3DGS nebulae.
 *
 * Uniform packing (WebGPU & WebGL2 friendly):
 *  - `nebulaOrigin`: world-space anchor of the nebula group (`worldPosition`)
 *  - `cameraPos`: world-space camera position (`worldPosition`)
 *  - `motionParams`: `(timeSec, driftAmp, breathAmp, shimmerAmp)`
 *  - `scaleParams`: `(sizeScale, emissionOpacityScale, dustOpacityScale, spatialFreq)`
 *  - `fadeParams`: `(nearFadeStart, nearFadeEnd, dustLumaThreshold, shapeDustBoost)`
 */
export function createGslNebulaModifier() {
  return new SplatModifier({
    uniforms: {
      nebulaOrigin: { type: 'worldPosition', value: new THREE.Vector3(0, 0, 0) },
      cameraPos: { type: 'worldPosition', value: new THREE.Vector3(0, 0, 120) },
      motionParams: { type: 'vec4', value: new THREE.Vector4(0.0, 0.015, 0.014, 0.085) },
      scaleParams: { type: 'vec4', value: new THREE.Vector4(1.0, 1.0, 1.0, 0.02) },
      fadeParams: { type: 'vec4', value: new THREE.Vector4(10.0, 34.0, 0.075, 0.08) },
    },
    tsl: (splat, u) => {
      const timeSec = u.motionParams.x;
      const driftAmp = u.motionParams.y;
      const breathAmp = u.motionParams.z;
      const shimmerAmp = u.motionParams.w;

      const sizeScale = clamp(u.scaleParams.x, 0.45, 2.0);
      const emissionOpScale = clamp(u.scaleParams.y, 0.0, 3.0);
      const dustOpScale = clamp(u.scaleParams.z, 0.0, 3.0);
      const spatialFreq = u.scaleParams.w;

      const nearStart = u.fadeParams.x;
      const nearEnd = u.fadeParams.y;
      const dustLumaThresh = u.fadeParams.z;

      // Classify glowing emission clouds vs smoky outer dust veils (#1a0d12),
      // brooding dark Bok absorption cores (#070407), and pinpoint embedded OB stars.
      const luma = dot(splat.color.rgb, vec3(0.299, 0.587, 0.114));
      const isDust = smoothstep(dustLumaThresh.mul(1.55), dustLumaThresh.mul(0.95), luma);
      const isCoreDust = smoothstep(dustLumaThresh.mul(0.66), dustLumaThresh.mul(0.36), luma);
      const isStar = smoothstep(float(0.86), float(0.95), luma);

      // Translucent 0.38x emission gain with 0.68x highlight opacity rolloff (0.32..0.84 luma)
      // to prevent milky cotton-candy washout, paired with feathery 0.55x dark dust absorption.
      const gasHiRoll = mix(float(1.0), float(0.68), smoothstep(float(0.32), float(0.84), luma));
      const hiLumaDamp = mix(gasHiRoll, float(0.94), isStar);
      const emissionMul = emissionOpScale.mul(0.38).mul(hiLumaDamp);
      const dustMul = dustOpScale.mul(0.55);
      const baseOpacityMul = mix(emissionMul, dustMul, isDust);

      // Deterministic per-splat phase in [0, 2pi].
      const seedF = float(splat.seed.bitAnd(uint(0xffff))).div(65535.0);
      const phase = seedF.mul(6.2831853);

      // Relative vector from nebula center for smooth slow dual-harmonic curl turbulence & breath.
      const rel = splat.center.sub(u.nebulaOrigin);
      const p = rel.mul(spatialFreq);
      const tSlow = timeSec.mul(0.12);
      const tFine = timeSec.mul(0.22);

      // Primary + fine cross-coupled divergence-free 3D curl drift (cheap on WebGL2 + WebGPU).
      const cx1 = sin(p.y.mul(1.35).add(tSlow)).sub(cos(p.z.mul(1.15).sub(tSlow.mul(0.8))));
      const cy1 = sin(p.z.mul(1.25).add(tSlow.mul(0.9))).sub(cos(p.x.mul(1.30).add(tSlow.mul(0.7))));
      const cz1 = sin(p.x.mul(1.15).sub(tSlow.mul(0.85))).sub(cos(p.y.mul(1.25).add(tSlow)));
      const cx2 = sin(p.z.mul(2.65).sub(tFine)).mul(0.26);
      const cy2 = sin(p.x.mul(2.55).add(tFine.mul(0.9))).mul(0.26);
      const cz2 = sin(p.y.mul(2.70).sub(tFine.mul(0.85))).mul(0.26);
      const curlDisp = vec3(cx1.add(cx2), cy1.add(cy2), cz1.add(cz2)).mul(driftAmp);

      // Gentle radial expansion breathing around nebulaOrigin.
      const breath = float(1.0).add(sin(timeSec.mul(0.18).add(phase)).mul(breathAmp));
      const animatedCenter = u.nebulaOrigin.add(rel.mul(breath)).add(curlDisp);
      splat.center.assign(animatedCenter);

      // Silky eased near-camera proximity fade so flying straight through clouds never pops.
      const distToCam = length(animatedCenter.sub(u.cameraPos));
      const rawFade = smoothstep(nearStart, nearEnd, distToCam);
      const proxFade = mix(rawFade, rawFade.mul(rawFade), float(0.45));

      const outAlpha = clamp(splat.color.a.mul(baseOpacityMul).mul(proxFade), 0.0, 0.90);

      If(outAlpha.lessThan(float(0.0025)), () => {
        splat.scale.assign(vec3(0.0));
        splat.color.a.assign(float(0.0));
      }).Else(() => {
        // Subtle spatial ionization shimmer on glowing clouds; keep dark Bok/smoky dust quiescent.
        const shimmerWave = sin(
          timeSec.mul(0.74).add(phase.mul(2.0)).add(p.x.mul(1.3).add(p.y.mul(1.1)).sub(p.z.mul(1.2)))
        );
        const shimmerMul = mix(float(1.0).add(shimmerWave.mul(shimmerAmp)), float(1.0), isDust);

        // Jewel-toned narrowband saturation boost (1.16x) with hue-preserving soft highlight
        // rolloff so stacked bright emission volumes stay richly colored instead of flat white.
        const lumaVec = vec3(luma, luma, luma);
        const boostedRgb = clamp(mix(lumaVec, splat.color.rgb, float(1.16)), vec3(0.0), vec3(1.5)).mul(shimmerMul);
        const peak = max(boostedRgb.x, max(boostedRgb.y, boostedRgb.z));
        const over = max(peak.sub(0.80), float(0.0));
        const rolledPeak = float(0.80).add(over.div(float(1.0).add(over.mul(2.4))));
        const rollScale = mix(
          float(1.0),
          rolledPeak.div(max(peak, float(1e-4))),
          smoothstep(float(0.78), float(1.02), peak)
        );
        const gasRgb = clamp(boostedRgb.mul(rollScale), vec3(0.0), vec3(0.96));
        const emissionRgb = mix(gasRgb, clamp(splat.color.rgb.mul(shimmerMul), vec3(0.0), vec3(1.0)), isStar);
        const finalRgb = mix(emissionRgb, splat.color.rgb, isDust);

        // Slight scale melt as splats dissolve smoothly near the camera.
        const swell = mix(float(1.14), float(1.0), proxFade);
        const effScale = sizeScale.mul(swell);

        splat.scale.mulAssign(vec3(effScale, effScale, effScale));
        splat.color.rgb.assign(clamp(finalRgb, vec3(0.0), vec3(1.0)));
        splat.color.a.assign(outAlpha);

        // Ultra-soft Gaussian cloud feather for glowing gas; feathery smoky & volumetric dark
        // dust filaments (never glossy blobs); crisp pinpoint OB stars.
        splat.shapeAmount.assign(
          float(0.04).add(isDust.mul(0.06)).add(isCoreDust.mul(0.08)).add(isStar.mul(0.22))
        );
      });
    },
  });
}

export type GslNebulaModifier = ReturnType<typeof createGslNebulaModifier>;
