/**
 * Zook Astro — `gaussian-splat-lite` TSL `SplatModifier` for 3DGS Nebulae
 *
 * Pure `three/tsl` modifier (identical execution on BOTH native WebGPU compute
 * and WebGL2 fallback inside Three.js `WebGPURenderer`).
 *
 * Modifier uniform/TSL integration adapted from Gaussian-Splat-Lite
 * (`SplatModifier`, Apache-2.0) and `gslGlobeModifiers.ts`.
 *
 * Effects applied per splat every frame with zero worker rebuild:
 *  - Slow organic 3D divergence-free-style curl-drift across filaments
 *  - Gentle radial expansion breath around `nebulaOrigin`
 *  - Subtle ionization shimmer on glowing emission splats (quiescent on dark dust)
 *  - Live `opacityScale` (emission), `dustOpacityScale` (Bok globule dust), & `sizeScale`
 *  - Smooth near-camera proximity fade (`smoothstep(nearFadeStart, nearFadeEnd, distToCam)`)
 *    so flying straight through a nebula feels silky and never pops.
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
      motionParams: { type: 'vec4', value: new THREE.Vector4(0.0, 0.015, 0.014, 0.09) },
      scaleParams: { type: 'vec4', value: new THREE.Vector4(1.0, 1.0, 1.0, 0.02) },
      fadeParams: { type: 'vec4', value: new THREE.Vector4(10.0, 34.0, 0.09, 0.16) },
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

      // Classify glowing emission filaments vs dark Bok globule absorption dust via luminance.
      const luma = dot(splat.color.rgb, vec3(0.299, 0.587, 0.114));
      const isDust = smoothstep(dustLumaThresh, dustLumaThresh.mul(0.45), luma);

      // Calibrate stacked alpha so 60k..220k overlapping splats stay translucent & jewel-toned
      // instead of accumulating into opaque pastel clouds, while dark Bok lanes occlude cleanly.
      const baseOpacityMul = mix(emissionOpScale.mul(0.22), dustOpScale.mul(0.58), isDust);

      // Deterministic per-splat phase in [0, 1].
      const seedF = float(splat.seed.bitAnd(uint(0xffff))).div(65535.0);
      const phase = seedF.mul(6.2831853);

      // Relative vector from nebula center for organic curl-drift & gentle expansion breath.
      const rel = splat.center.sub(u.nebulaOrigin);
      const p = rel.mul(spatialFreq);
      const tSlow = timeSec.mul(0.16);

      // Cross-coupled trigonometric 3D curl field (divergence-free feel, cheap on WebGL2 + WebGPU).
      const cx = sin(p.y.mul(1.35).add(tSlow)).sub(cos(p.z.mul(1.15).sub(tSlow.mul(0.8))));
      const cy = sin(p.z.mul(1.25).add(tSlow.mul(0.9))).sub(cos(p.x.mul(1.30).add(tSlow.mul(0.7))));
      const cz = sin(p.x.mul(1.15).sub(tSlow.mul(0.85))).sub(cos(p.y.mul(1.25).add(tSlow)));
      const curlDisp = vec3(cx, cy, cz).mul(driftAmp);

      // Gentle radial breathing around nebulaOrigin.
      const breath = float(1.0).add(sin(timeSec.mul(0.22).add(phase)).mul(breathAmp));
      const animatedCenter = u.nebulaOrigin.add(rel.mul(breath)).add(curlDisp);
      splat.center.assign(animatedCenter);

      // Smooth near-camera proximity fade so flying directly through clouds never pops.
      const distToCam = length(animatedCenter.sub(u.cameraPos));
      const proxFade = smoothstep(nearStart, nearEnd, distToCam);

      const outAlpha = clamp(splat.color.a.mul(baseOpacityMul).mul(proxFade), 0.0, 0.92);

      If(outAlpha.lessThan(float(0.003)), () => {
        splat.scale.assign(vec3(0.0));
        splat.color.a.assign(float(0.0));
      }).Else(() => {
        // Ionization shimmer on glowing emission splats; keep Bok globules broodingly dark.
        const shimmerWave = sin(timeSec.mul(0.85).add(phase.mul(2.0)).add(p.x.add(p.y).sub(p.z)));
        const shimmerMul = mix(float(1.0).add(shimmerWave.mul(shimmerAmp)), float(1.0), isDust);

        // Slight scale swell when fading in/out so proximity fade melts organically.
        const swell = mix(float(1.18), float(1.0), proxFade);
        const effScale = sizeScale.mul(swell);

        splat.scale.mulAssign(vec3(effScale, effScale, effScale));
        splat.color.rgb.mulAssign(vec3(shimmerMul, shimmerMul, shimmerMul));
        splat.color.a.assign(outAlpha);

        // Velvety Gaussian falloff for gas wisps; slightly denser core for Bok globule dust.
        splat.shapeAmount.assign(float(0.05).add(isDust.mul(shapeDustBoost)));
      });
    },
  });
}

export type GslNebulaModifier = ReturnType<typeof createGslNebulaModifier>;
