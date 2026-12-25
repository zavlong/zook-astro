/**
 * Zook Astro — TSL Stellar Photosphere, Brown Dwarf & Corona Materials (WebGPU)
 *
 * Pure TSL replacements for `StarShaderMaterial.ts` and `SystemScene3D.tsx`
 * star / brown-dwarf / corona GLSL shaders. Compiles natively to WGSL on WebGPU
 * and falls back cleanly to WebGL2.
 */

import * as THREE from 'three';
import { MeshBasicNodeMaterial } from 'three/webgpu';
import {
  Fn,
  If,
  uniform,
  materialReference,
  float,
  vec3,
  vec4,
  mix,
  clamp,
  smoothstep,
  abs,
  pow,
  exp,
  sin,
  cos,
  dot,
  max,
  normalize,
  positionLocal,
  normalView,
  positionViewDirection,
} from 'three/tsl';
import type UniformNode from 'three/src/nodes/core/UniformNode.js';
import type { SpectralCategory } from '../../../types/astrophysics';
import { tslSimplex3D } from './tslNoise';
import { sampleSphereNoise } from './tslProceduralNoiseTex';

export interface TSLStarMaterialOptions {
  teff: number;
  phase: string;
  spectralCat: SpectralCategory;
  spectralMK: string;
  baseHex: string;
}

export interface TSLStarMaterialHandle {
  material: MeshBasicNodeMaterial;
  uniforms: {
    time: UniformNode<number>;
    coreColor: UniformNode<THREE.Color>;
    baseColor: UniformNode<THREE.Color>;
    limbColor: UniformNode<THREE.Color>;
    spotIntensity: UniformNode<number>;
    granuleScale: UniformNode<number>;
    flowSpeed: UniformNode<number>;
  };
  updateTime: (t: number) => void;
  dispose: () => void;
}

interface StellarPreset {
  core: string;
  fallbackBase: string;
  limb: string;
  umbra: string;
  penumbra: string;
  faculae: string;
  spotIntensity: number;
  granuleScale: number;
  flowSpeed: number;
  isBlackHole?: boolean;
  ignoreBaseHex?: boolean;
}

function selectStellarPreset(options: TSLStarMaterialOptions): StellarPreset {
  const { teff, phase, spectralCat } = options;
  if (phase.includes('Black Hole')) {
    return {
      core: '#000000', fallbackBase: '#000000', limb: '#7c3aed',
      umbra: '#000000', penumbra: '#000000', faculae: '#a855f7',
      spotIntensity: 0, granuleScale: 10, flowSpeed: 0.2, isBlackHole: true, ignoreBaseHex: true,
    };
  }
  if (phase.includes('Neutron Star')) {
    return {
      core: '#ffffff', fallbackBase: '#38bdf8', limb: '#6366f1',
      umbra: '#0c4a6e', penumbra: '#0284c7', faculae: '#ffffff',
      spotIntensity: 0, granuleScale: 35, flowSpeed: 2.8, ignoreBaseHex: true,
    };
  }
  if (phase.includes('White Dwarf')) {
    return {
      core: '#ffffff', fallbackBase: '#e0f2fe', limb: '#93c5fd',
      umbra: '#38bdf8', penumbra: '#60a5fa', faculae: '#ffffff',
      spotIntensity: 0.05, granuleScale: 30, flowSpeed: 0.4, ignoreBaseHex: true,
    };
  }
  if (teff < 3700 || (spectralCat === 'km' && teff < 4000)) {
    return {
      core: '#ff8a3d', fallbackBase: '#dc2626', limb: '#7f1d1d',
      umbra: '#1c0408', penumbra: '#580a18', faculae: '#ffb066',
      spotIntensity: 1.55, granuleScale: 12, flowSpeed: 0.55,
    };
  }
  if (teff < 5200) {
    return {
      core: '#fed7aa', fallbackBase: '#f59e0b', limb: '#9a3412',
      umbra: '#290b02', penumbra: '#7c2d12', faculae: '#fef08a',
      spotIntensity: 1.25, granuleScale: 15, flowSpeed: 0.75,
    };
  }
  if (teff < 6000 || spectralCat === 'g') {
    return {
      core: '#fffbe6', fallbackBase: '#fbbf24', limb: '#ea580c',
      umbra: '#260e04', penumbra: '#853b11', faculae: '#fff7cc',
      spotIntensity: 1.05, granuleScale: 18, flowSpeed: 0.9,
    };
  }
  if (teff < 7500) {
    return {
      core: '#ffffff', fallbackBase: '#fef3c7', limb: '#d97706',
      umbra: '#382312', penumbra: '#9a3412', faculae: '#ffffff',
      spotIntensity: 0.65, granuleScale: 22, flowSpeed: 1.15,
    };
  }
  if (teff < 10000 || spectralCat === 'af') {
    return {
      core: '#ffffff', fallbackBase: '#f0f9ff', limb: '#60a5fa',
      umbra: '#1e293b', penumbra: '#475569', faculae: '#ffffff',
      spotIntensity: 0.25, granuleScale: 26, flowSpeed: 1.45,
    };
  }
  return {
    core: '#ffffff', fallbackBase: '#38bdf8', limb: '#1e3a8a',
    umbra: '#0f172a', penumbra: '#1e293b', faculae: '#ffffff',
    spotIntensity: 0.15, granuleScale: 32, flowSpeed: 2.1,
  };
}

/**
 * Full physical stellar photosphere TSL material (1:1 replacement for `StarShaderMaterial.ts`):
 * - 3D Simplex convective granulation (boiling plasma cells, zero polar seams)
 * - Spörer's Law active mid-latitude starspot belts (umbra + penumbra + hot faculae)
 * - Eddington / Claret limb darkening + chromosphere/corona Fresnel shimmer
 */
export function createTSLStarMaterial(options: TSLStarMaterialOptions): TSLStarMaterialHandle {
  const p = selectStellarPreset(options);

  const uTime = uniform(0.0);
  const uCoreColor = uniform(new THREE.Color(p.core));
  const uBaseColor = uniform(
    new THREE.Color(p.ignoreBaseHex ? p.fallbackBase : options.baseHex || p.fallbackBase)
  );
  const uLimbColor = uniform(new THREE.Color(p.limb));
  const uSpotUmbraColor = uniform(new THREE.Color(p.umbra));
  const uSpotPenumbraColor = uniform(new THREE.Color(p.penumbra));
  const uFaculaeColor = uniform(new THREE.Color(p.faculae));
  const uSpotIntensity = uniform(p.spotIntensity);
  const uGranuleScale = uniform(p.granuleScale);
  const uFlowSpeed = uniform(p.flowSpeed);

  const material = new MeshBasicNodeMaterial();

  material.colorNode = Fn(() => {
    const N = normalize(normalView);
    const V = normalize(positionViewDirection);
    const mu = max(float(0.0), dot(N, V));

    if (p.isBlackHole) {
      return mix(vec3(0.0, 0.0, 0.0), uLimbColor, pow(float(1.0).sub(mu), 6.0));
    }

    const normPos = normalize(positionLocal);
    const t = uTime.mul(uFlowSpeed);

    const flow1 = normPos.mul(uGranuleScale).add(vec3(t.mul(0.12), t.mul(0.08), t.mul(0.1)));
    const flow2 = normPos
      .mul(uGranuleScale.mul(1.95))
      .sub(vec3(t.mul(0.1), t.mul(-0.07), t.mul(0.09)));

    const cell1 = pow(clamp(tslSimplex3D(flow1).mul(0.5).add(0.5), 0.0, 1.0), 1.3);
    const cell2 = pow(clamp(tslSimplex3D(flow2).mul(0.5).add(0.5), 0.0, 1.0), 1.8);
    const granulation = cell1.mul(0.7).add(cell2.mul(0.3));

    const limbDarkening = clamp(float(0.32).add(pow(mu, 0.75).mul(0.68)), 0.0, 1.0);

    const latOffset = abs(normPos.y).sub(0.28).div(0.15);
    const latBelt = exp(latOffset.mul(latOffset).negate());

    const spotNoise1 = tslSimplex3D(normPos.mul(3.8).add(vec3(8.2, 4.3, 11.5)));
    const spotNoise2 = tslSimplex3D(
      normPos.mul(10.5).add(vec3(t.mul(0.015), 0.0, t.mul(0.01)))
    );
    const spotSignal = spotNoise1
      .mul(0.72)
      .add(spotNoise2.mul(0.28))
      .mul(latBelt)
      .mul(uSpotIntensity);

    const umbra = smoothstep(0.38, 0.48, spotSignal);
    const penumbra = smoothstep(0.24, 0.38, spotSignal);
    const faculae = smoothstep(0.14, 0.24, spotSignal).mul(float(1.0).sub(penumbra));

    const granuleColor = mix(uBaseColor, uCoreColor, granulation);
    const surfaceColor = mix(uLimbColor, granuleColor, limbDarkening).toVar();
    surfaceColor.assign(mix(surfaceColor, uFaculaeColor, faculae.mul(0.65)));
    surfaceColor.assign(mix(surfaceColor, uSpotPenumbraColor, penumbra));
    surfaceColor.assign(mix(surfaceColor, uSpotUmbraColor, umbra));
    surfaceColor.addAssign(uCoreColor.mul(pow(float(1.0).sub(mu), 4.5).mul(0.55)));

    return surfaceColor;
  })();

  return {
    material,
    uniforms: {
      time: uTime,
      coreColor: uCoreColor,
      baseColor: uBaseColor,
      limbColor: uLimbColor,
      spotIntensity: uSpotIntensity,
      granuleScale: uGranuleScale,
      flowSpeed: uFlowSpeed,
    },
    updateTime: (t: number) => {
      uTime.value = t;
    },
    dispose: () => material.dispose(),
  };
}

const SHARED_ORRERY_STAR_COLOR_NODE = Fn(() => {
  const uColor = materialReference('userData.color', 'color');
  const uTime = materialReference('userData.time', 'float');
  const p = normalize(positionLocal);
  const n1 = sampleSphereNoise(p, float(1.2), uTime.mul(0.035)).r;
  const n2 = sampleSphereNoise(p, float(2.4), uTime.mul(-0.025).add(n1.mul(0.25))).g;
  const plasma = n1.mul(0.58).add(n2.mul(0.42));
  const ndv = max(float(0.0), dot(normalize(normalView), normalize(positionViewDirection)));
  const limb = pow(ndv, 0.42);
  const coreCol = mix(
    uColor.mul(0.55),
    mix(uColor, vec3(1.0, 1.0, 1.0), 0.72),
    smoothstep(0.28, 0.78, plasma)
  );
  return coreCol
    .mul(float(0.72).add(limb.mul(0.85)))
    .add(uColor.mul(pow(float(1.0).sub(ndv), 3.0).mul(0.75)));
})();

/**
 * Fast 3D fBm photosphere material for 3D System Orrery stars (`SystemScene3D`).
 * Shares ONE compiled WGSL pipeline across all stars.
 */
export function createTSLOrreryStarMaterial(colorHex: string) {
  const material = new MeshBasicNodeMaterial();
  const ud = material.userData;
  ud.color = new THREE.Color(colorHex);
  ud.time = 0.0;
  material.colorNode = SHARED_ORRERY_STAR_COLOR_NODE;

  return {
    material,
    uniforms: {
      color: {
        get value() { return ud.color as THREE.Color; },
        set value(v: THREE.Color) { ud.color = v; },
      },
      time: {
        get value() { return ud.time as number; },
        set value(v: number) { ud.time = v; },
      },
    },
    updateTime: (t: number) => {
      ud.time = t;
    },
    dispose: () => material.dispose(),
  };
}

export interface TSLBrownDwarfOptions {
  colorHex: string;
  beltHex?: string;
  deepBeltHex?: string;
  coreHex?: string;
  limbHex?: string;
  seed?: number;
}

const SHARED_BROWN_DWARF_COLOR_NODE = Fn(() => {
  const uColor = materialReference('userData.color', 'color');
  const uBeltColor = materialReference('userData.beltColor', 'color');
  const uDeepBeltColor = materialReference('userData.deepBeltColor', 'color');
  const uCoreColor = materialReference('userData.coreColor', 'color');
  const uLimbColor = materialReference('userData.limbColor', 'color');
  const uSeed = materialReference('userData.seed', 'float');
  const uTime = materialReference('userData.time', 'float');

  const p = normalize(positionLocal);
  const rotAng = uTime.mul(float(0.14).sub(p.y.mul(p.y).mul(0.05)));
  const ca = cos(rotAng);
  const sa = sin(rotAng);
  const rp = vec3(p.x.mul(ca).sub(p.z.mul(sa)), p.y, p.x.mul(sa).add(p.z.mul(ca)));

  // Uniform top-level noise texture lookups (WGSL Tint-safe)
  const nMacro = sampleSphereNoise(rp, float(1.15), uSeed.mul(0.17));
  const nDetail = sampleSphereNoise(rp, float(2.35), uSeed.mul(0.31).add(0.43));

  const warp1 = nMacro.r.sub(0.5).mul(0.38);
  const warp2 = nDetail.g.sub(0.5).mul(0.14);

  const lat = rp.y.mul(14.5).add(warp1.mul(6.2)).add(warp2.mul(4.0)).add(uSeed);
  const bandMix = clamp(
    cos(lat).mul(0.5).add(0.5).mul(0.72).add(
      sin(lat.mul(2.25).add(warp1.mul(3.8))).mul(0.5).add(0.5).mul(0.28)
    ),
    0.0,
    1.0
  );

  const col = vec3(0.0, 0.0, 0.0).toVar();
  If(bandMix.lessThan(0.45), () => {
    col.assign(mix(uDeepBeltColor, uBeltColor, bandMix.div(0.45)));
  }).Else(() => {
    col.assign(mix(uBeltColor, uColor, bandMix.sub(0.45).div(0.55)));
  });

  const vortexNoise = nDetail.b.mul(0.65).add(nMacro.g.mul(0.35));
  const riftMask = smoothstep(0.66, 0.86, vortexNoise).mul(
    float(1.0).sub(smoothstep(0.68, 0.94, abs(rp.y)))
  );
  const bandCrest = pow(max(float(0.0), bandMix.sub(0.55)).div(0.45), 1.55);
  col.assign(
    mix(col, uCoreColor, clamp(riftMask.mul(0.62).add(bandCrest.mul(0.28)), 0.0, 0.78))
  );
  col.assign(
    mix(col, uDeepBeltColor.mul(0.85), smoothstep(0.62, 0.96, abs(rp.y).add(warp2.mul(0.5))).mul(0.52))
  );

  const ndv = max(float(0.0), dot(normalize(normalView), normalize(positionViewDirection)));
  const limbDark = float(0.34).add(pow(ndv, 0.58).mul(0.74));
  return col.mul(limbDark).add(uLimbColor.mul(pow(float(1.0).sub(ndv), 3.2).mul(0.24)));
})();

/**
 * Banded atmospheric brown dwarf TSL material (`SystemScene3D` `BROWN_DWARF_FRAG`).
 * Shares ONE compiled WGSL pipeline across all brown dwarfs.
 */
export function createTSLBrownDwarfMaterial(options: TSLBrownDwarfOptions) {
  const material = new MeshBasicNodeMaterial();
  const ud = material.userData;
  ud.color = new THREE.Color(options.colorHex);
  ud.beltColor = new THREE.Color(options.beltHex || options.colorHex);
  ud.deepBeltColor = new THREE.Color(options.deepBeltHex || '#241218');
  ud.coreColor = new THREE.Color(options.coreHex || options.colorHex);
  ud.limbColor = new THREE.Color(options.limbHex || options.colorHex);
  ud.seed = options.seed ?? 0.0;
  ud.time = 0.0;
  material.colorNode = SHARED_BROWN_DWARF_COLOR_NODE;

  return {
    material,
    uniforms: {
      color: {
        get value() { return ud.color as THREE.Color; },
        set value(v: THREE.Color) { ud.color = v; },
      },
      time: {
        get value() { return ud.time as number; },
        set value(v: number) { ud.time = v; },
      },
      seed: {
        get value() { return ud.seed as number; },
        set value(v: number) { ud.seed = v; },
      },
    },
    updateTime: (t: number) => {
      ud.time = t;
    },
    dispose: () => material.dispose(),
  };
}

const SHARED_STAR_CORONA_COLOR_NODE = Fn(() => {
  const uColor = materialReference('userData.color', 'color');
  const uIntensity = materialReference('userData.intensity', 'float');
  const ndv = max(
    float(0.0),
    dot(normalize(normalView).negate(), normalize(positionViewDirection))
  );
  const glow = pow(ndv, 3.0).mul(0.48).add(pow(ndv, 7.5).mul(0.72)).mul(uIntensity);
  const col = mix(uColor, vec3(1.0, 0.96, 0.88), pow(ndv, 6.0).mul(0.45));
  return vec4(col, clamp(glow, 0.0, 0.95));
})();

/**
 * Additive back-side stellar corona halo shell (`SystemScene3D` `STAR_CORONA_FRAG`).
 * Shares ONE compiled WGSL pipeline across all stars.
 */
export function createTSLStarCoronaMaterial(colorHex: string, intensity = 1.0) {
  const material = new MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.BackSide,
  });
  const ud = material.userData;
  ud.color = new THREE.Color(colorHex);
  ud.intensity = intensity;
  material.colorNode = SHARED_STAR_CORONA_COLOR_NODE;

  return {
    material,
    uniforms: {
      color: {
        get value() { return ud.color as THREE.Color; },
        set value(v: THREE.Color) { ud.color = v; },
      },
      intensity: {
        get value() { return ud.intensity as number; },
        set value(v: number) { ud.intensity = v; },
      },
    },
    dispose: () => material.dispose(),
  };
}
