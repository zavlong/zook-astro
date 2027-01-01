/**
 * Zook Astro — `gaussian-splat-lite` TSL `SplatModifier` for Micro-Splat 3DGS Nebulae
 *
 * Pure `three/tsl` modifier (identical execution on BOTH native WebGPU compute
 * and WebGL2 fallback inside Three.js `WebGPURenderer`).
 *
 * Tuned for `500k–1.2M` stacked micro-splats (`0.16×–0.28×` legacy radii):
 *  - Calibrated premultiplied emission alpha (`0.34×`) with luminance-aware saturation
 *    preservation so dense overlapping filaments glow vividly like JWST/Hubble plates
 *    without washing out into opaque pastel blocks.
 *  - Rich, crisp Bok globule absorption dust trunks (`0.66×` alpha, boosted shape core)
 *    remaining broodingly dark (`#070407`) without shimmer bleed.
 *  - Dual-harmonic divergence-free 3D curl-drift + gentle radial breath.
 *  - Smooth near-camera proximity fade with gentle melt swell so fly-throughs never pop.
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
      fadeParams: { type: 'vec4', value: new THREE.Vector4(10.0, 34.0, 0.075, 0.24) },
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
      const shapeDustBoost = u.fadeParams.w;

      // Classify glowing emission filaments vs dark Bok globule absorption dust (#070407).
      const luma = dot(splat.color.rgb, vec3(0.299, 0.587, 0.114));
      const isDust = smoothstep(dustLumaThresh, dustLumaThresh.mul(0.46), luma);

      // Gentle highlight opacity rolloff prevents dense 500k–1.2M bright cores from
      // stacking into flat opaque pastel blocks while keeping faint shock ribbons vivid.
      const hiLumaDamp = mix(float(1.0), float(0.82), smoothstep(float(0.42), float(0.92), luma));
      const emissionMul = emissionOpScale.mul(0.34).mul(hiLumaDamp);
      const dustMul = dustOpScale.mul(0.66);
      const baseOpacityMul = mix(emissionMul, dustMul, isDust);

      // Deterministic per-splat phase in [0, 2pi].
      const seedF = float(splat.seed.bitAnd(uint(0xffff))).div(65535.0);
      const phase = seedF.mul(6.2831853);

      // Relative vector from nebula center for organic dual-harmonic curl-drift & breath.
      const rel = splat.center.sub(u.nebulaOrigin);
      const p = rel.mul(spatialFreq);
      const tSlow = timeSec.mul(0.14);
      const tFine = timeSec.mul(0.26);

      // Primary + fine cross-coupled divergence-free 3D curl drift (cheap on WebGL2 + WebGPU).
      const cx1 = sin(p.y.mul(1.35).add(tSlow)).sub(cos(p.z.mul(1.15).sub(tSlow.mul(0.8))));
      const cy1 = sin(p.z.mul(1.25).add(tSlow.mul(0.9))).sub(cos(p.x.mul(1.30).add(tSlow.mul(0.7))));
      const cz1 = sin(p.x.mul(1.15).sub(tSlow.mul(0.85))).sub(cos(p.y.mul(1.25).add(tSlow)));
      const cx2 = sin(p.z.mul(2.65).sub(tFine)).mul(0.28);
      const cy2 = sin(p.x.mul(2.55).add(tFine.mul(0.9))).mul(0.28);
      const cz2 = sin(p.y.mul(2.70).sub(tFine.mul(0.85))).mul(0.28);
      const curlDisp = vec3(cx1.add(cx2), cy1.add(cy2), cz1.add(cz2)).mul(driftAmp);

      // Gentle radial expansion breathing around nebulaOrigin.
      const breath = float(1.0).add(sin(timeSec.mul(0.20).add(phase)).mul(breathAmp));
      const animatedCenter = u.nebulaOrigin.add(rel.mul(breath)).add(curlDisp);
      splat.center.assign(animatedCenter);

      // Silky eased near-camera proximity fade so flying straight through filaments never pops.
      const distToCam = length(animatedCenter.sub(u.cameraPos));
      const rawFade = smoothstep(nearStart, nearEnd, distToCam);
      const proxFade = mix(rawFade, rawFade.mul(rawFade), float(0.45));

      const outAlpha = clamp(splat.color.a.mul(baseOpacityMul).mul(proxFade), 0.0, 0.90);

      If(outAlpha.lessThan(float(0.0025)), () => {
        splat.scale.assign(vec3(0.0));
        splat.color.a.assign(float(0.0));
      }).Else(() => {
        // Subtle spatial ionization shimmer on glowing filaments; keep dark Bok dust quiescent.
        const shimmerWave = sin(
          timeSec.mul(0.78).add(phase.mul(2.0)).add(p.x.mul(1.3).add(p.y.mul(1.1)).sub(p.z.mul(1.2)))
        );
        const shimmerMul = mix(float(1.0).add(shimmerWave.mul(shimmerAmp)), float(1.0), isDust);

        // Preserve rich jewel-toned narrowband chroma on emission filaments against stacked haze.
        const lumaVec = vec3(luma, luma, luma);
        const vividRgb = clamp(mix(lumaVec, splat.color.rgb, float(1.08)), vec3(0.0), vec3(1.0));
        const finalRgb = mix(vividRgb, splat.color.rgb, isDust).mul(shimmerMul);

        // Slight scale melt as splats dissolve near the camera.
        const swell = mix(float(1.14), float(1.0), proxFade);
        const effScale = sizeScale.mul(swell);

        splat.scale.mulAssign(vec3(effScale, effScale, effScale));
        splat.color.rgb.assign(clamp(finalRgb, vec3(0.0), vec3(1.0)));
        splat.color.a.assign(outAlpha);

        // Silky Gaussian feather for glowing gas ribbons; crisper dense core for Bok dust trunks.
        splat.shapeAmount.assign(float(0.06).add(isDust.mul(shapeDustBoost)));
      });
    },
  });
}

export type GslNebulaModifier = ReturnType<typeof createGslNebulaModifier>;
