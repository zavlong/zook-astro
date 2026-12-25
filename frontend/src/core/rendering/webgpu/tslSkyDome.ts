/**
 * Zook Astro — TSL Planetary Sky Dome & Atmospheric Limb Materials (WebGPU)
 *
 * 1:1 TSL replacements for `PlanetarySkyDome.tsx`'s atmospheric sky gradient
 * (zenith-to-horizon scatter, Mie solar halo, exact angular solar disc aureole)
 * and orbital planet Fresnel limb halo.
 */

import * as THREE from 'three';
import { MeshBasicNodeMaterial } from 'three/webgpu';
import {
  Fn,
  If,
  uniform,
  float,
  vec4,
  mix,
  clamp,
  smoothstep,
  pow,
  dot,
  max,
  normalize,
  positionLocal,
  normalView,
  positionViewDirection,
} from 'three/tsl';
import type UniformNode from 'three/src/nodes/core/UniformNode.js';

export interface TSLSkyDomeOptions {
  zenithHex: string;
  horizonHex: string;
  sunColorHex: string;
  sunDir?: THREE.Vector3;
  atmoDensity: number;
  sunCosHalfAngle: number;
}

export interface TSLSkyDomeHandle {
  material: MeshBasicNodeMaterial;
  uniforms: {
    zenith: UniformNode<THREE.Color>;
    horizon: UniformNode<THREE.Color>;
    sunColor: UniformNode<THREE.Color>;
    sunDir: UniformNode<THREE.Vector3>;
    atmoDensity: UniformNode<number>;
    sunCosHalf: UniformNode<number>;
  };
  dispose: () => void;
}

/**
 * Atmospheric sky dome gradient + Mie solar scatter + horizon ground dip
 * (`PlanetarySkyDome.tsx` chunk skybox).
 */
export function createTSLSkyDomeMaterial(options: TSLSkyDomeOptions): TSLSkyDomeHandle {
  const uZenith = uniform(new THREE.Color(options.zenithHex));
  const uHorizon = uniform(new THREE.Color(options.horizonHex));
  const uSunCol = uniform(new THREE.Color(options.sunColorHex));
  const uSunDir = uniform(
    options.sunDir?.clone().normalize() ?? new THREE.Vector3(0.55, 0.42, 0.45).normalize()
  );
  const uAtmo = uniform(options.atmoDensity);
  const uSunCosHalf = uniform(options.sunCosHalfAngle);

  const material = new MeshBasicNodeMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
  });

  material.colorNode = Fn(() => {
    const dir = normalize(positionLocal);
    const h = clamp(dir.y, -0.15, 1.0);
    const horizonMix = pow(float(1.0).sub(clamp(h, 0.0, 1.0)), mix(1.2, 2.5, uAtmo));
    const sky = mix(uZenith, uHorizon, horizonMix).toVar();

    const sunDot = max(float(0.0), dot(dir, normalize(uSunDir)));
    const mieHalo = pow(sunDot, 16.0).mul(float(0.14).add(uAtmo.mul(0.28)));
    const aureoleEdge = max(float(0.0), uSunCosHalf.sub(0.0008));
    const sunCore = smoothstep(aureoleEdge, uSunCosHalf, sunDot).mul(
      float(0.28).add(uAtmo.mul(0.42))
    );
    sky.addAssign(uSunCol.mul(mieHalo.add(sunCore)));

    If(h.lessThan(0.0), () => {
      sky.assign(mix(uHorizon, uHorizon.mul(0.45), clamp(h.negate().mul(4.0), 0.0, 1.0)));
    });

    return sky;
  })();

  return {
    material,
    uniforms: {
      zenith: uZenith,
      horizon: uHorizon,
      sunColor: uSunCol,
      sunDir: uSunDir,
      atmoDensity: uAtmo,
      sunCosHalf: uSunCosHalf,
    },
    dispose: () => material.dispose(),
  };
}

/**
 * Orbital planet Fresnel atmospheric limb halo (`PlanetarySkyDome.tsx` globe mode).
 */
export function createTSLAtmosphereLimbMaterial(colorHex: string, strength = 0.65) {
  const uColor = uniform(new THREE.Color(colorHex));
  const uStrength = uniform(strength);

  const material = new MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.FrontSide,
  });

  material.colorNode = Fn(() => {
    const ndv = max(float(0.0), dot(normalize(normalView), normalize(positionViewDirection)));
    const fresnel = pow(float(1.0).sub(ndv), 3.2);
    return vec4(uColor, clamp(fresnel.mul(uStrength), 0.0, 1.0));
  })();

  return {
    material,
    uniforms: { color: uColor, strength: uStrength },
    dispose: () => material.dispose(),
  };
}
