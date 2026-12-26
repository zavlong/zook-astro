/**
 * Zook Astro — TSL Planetary Nebula Shell & Relativistic Jet Cone Materials
 *
 * 1:1 TSL replacements for `PlanetaryNebulaShell3D.tsx` (ring, bipolar,
 * cats-eye, crab-snr dual-layer emission skybox shells) and
 * `RelativisticJetCones3D.tsx` (pulsar, blackhole, smbh helical plasma cones).
 */

import * as THREE from 'three';
import { MeshBasicNodeMaterial } from 'three/webgpu';
import {
  Fn,
  If,
  Discard,
  uniform,
  materialReference,
  uv,
  float,
  vec2,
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
import { tslFbm2D, tslValueNoise2D } from './tslNoise';
import { sampleSphereNoise } from './tslProceduralNoiseTex';

export type NebulaMorphology = 'ring' | 'bipolar' | 'cats-eye' | 'crab-snr';

export interface TSLPlanetaryNebulaOptions {
  innerColorHex: string;
  outerColorHex: string;
  accentColorHex: string;
  morphology: NebulaMorphology;
  seed: number;
  layer: 0 | 1;
  opacity?: number;
}

interface ValueRef<T> {
  value: T;
}

export interface TSLPlanetaryNebulaHandle {
  material: MeshBasicNodeMaterial;
  uniforms: {
    time: ValueRef<number>;
    opacity: ValueRef<number>;
    innerColor: ValueRef<THREE.Color>;
    outerColor: ValueRef<THREE.Color>;
    accentColor: ValueRef<THREE.Color>;
  };
  updateTime: (t: number) => void;
  dispose: () => void;
}

function morphologyToIndex(m: NebulaMorphology): number {
  switch (m) {
    case 'ring':
      return 0;
    case 'bipolar':
      return 1;
    case 'cats-eye':
      return 2;
    case 'crab-snr':
      return 3;
    default:
      return 0;
  }
}

function makeNebulaRef<T>(ud: Record<string, unknown>, key: string): ValueRef<T> {
  return {
    get value(): T { return ud[key] as T; },
    set value(v: T) { ud[key] = v; },
  };
}

const SHARED_PLANETARY_NEBULA_COLOR_NODE = Fn(() => {
  const uInnerColor = materialReference('userData.innerColor', 'color');
  const uOuterColor = materialReference('userData.outerColor', 'color');
  const uAccentColor = materialReference('userData.accentColor', 'color');
  const uMorph = materialReference('userData.morph', 'float');
  const uTime = materialReference('userData.time', 'float');
  const uSeed = materialReference('userData.seed', 'float');
  const uOpacity = materialReference('userData.opacity', 'float');
  const uLayer = materialReference('userData.layer', 'float');

  const p = normalize(positionLocal);
  const ay = abs(p.y);
  const isInnerLayer = uLayer.greaterThan(0.5);

  const layerShift = uLayer.mul(1.7);
  const freq1 = isInnerLayer.select(float(1.15), float(0.8));
  const freq2 = isInnerLayer.select(float(2.15), float(1.55));

  // Uniform top-level noise texture lookups (WGSL Tint-safe)
  const n1 = sampleSphereNoise(p, freq1, uSeed.mul(0.013).add(layerShift).add(uTime.mul(0.014))).r;
  const n2 = sampleSphereNoise(p, freq2, uSeed.mul(0.021).sub(n1.mul(0.28)).add(uTime.mul(-0.011))).g;

  const filaments = smoothstep(0.24, 0.78, n1.mul(0.56).add(n2.mul(0.44)));
  const tendrils = pow(max(float(0.0), float(1.0).sub(abs(n2.sub(0.5)).mul(2.8))), 2.0);
  const knots = pow(max(float(0.0), n1.mul(0.5).add(n2.mul(0.5))), 1.8);

  const structMask = float(0.0).toVar();
  const colorMix = float(0.0).toVar();
  const accentMask = float(0.0).toVar();
  const highlight = float(0.0).toVar();

  If(uMorph.lessThan(0.5), () => {
    // 0: Helix/Ring toroidal planetary nebula
    const warp = n1.sub(0.5).mul(0.16);
    const bandDist = abs(ay.sub(0.08).add(warp));
    const torus = exp(bandDist.mul(bandDist).mul(-8.5));
    const rimDiff = bandDist.sub(0.24);
    const outerRim = exp(rimDiff.mul(rimDiff).mul(-18.0)).mul(0.78);
    const innerVeil = float(1.0).sub(torus).mul(float(0.28).add(n1.mul(0.48)));

    If(isInnerLayer, () => {
      structMask.assign(
        torus
          .mul(float(0.45).add(tendrils.mul(0.95)))
          .add(outerRim.mul(float(0.55).add(filaments.mul(0.65))))
      );
      highlight.assign(tendrils.mul(torus).mul(0.75));
    }).Else(() => {
      structMask.assign(
        torus
          .mul(float(0.72).add(filaments.mul(0.68)))
          .add(outerRim.mul(0.65))
          .add(innerVeil.mul(0.65))
      );
      highlight.assign(knots.mul(torus).mul(0.45));
    });
    colorMix.assign(clamp(torus.mul(0.52).add(outerRim.mul(0.72)).add(n2.mul(0.25)), 0.0, 1.0));
    accentMask.assign(clamp(outerRim.mul(0.55).add(tendrils.mul(0.65).mul(torus)), 0.0, 0.85));
  }).ElseIf(uMorph.lessThan(1.5), () => {
    // 1: Bipolar hourglass outflow lobes
    const waist = exp(ay.mul(ay).mul(-9.5)).mul(0.9);
    const lobes = smoothstep(0.14, 0.86, ay.add(n1.sub(0.5).mul(0.18))).mul(
      float(0.55).add(filaments.mul(0.88))
    );
    const arcDiff = ay.sub(0.64).sub(n2.sub(0.5).mul(0.14));
    const shockArc = exp(arcDiff.mul(arcDiff).mul(-24.0));

    If(isInnerLayer, () => {
      structMask.assign(
        shockArc
          .mul(float(0.65).add(tendrils.mul(0.85)))
          .add(waist.mul(float(0.5).add(n2.mul(0.6))))
      );
      highlight.assign(shockArc.add(waist).mul(0.45).mul(tendrils));
    }).Else(() => {
      structMask.assign(
        lobes
          .mul(0.85)
          .add(waist.mul(float(0.58).add(n1.mul(0.48))))
          .add(shockArc.mul(0.45))
      );
      highlight.assign(knots.mul(lobes).mul(0.42));
    });
    colorMix.assign(clamp(ay.mul(0.88).add(n1.sub(0.5).mul(0.3)), 0.0, 1.0));
    accentMask.assign(
      clamp(waist.mul(0.75).add(shockArc.mul(0.58)).add(tendrils.mul(0.4)), 0.0, 0.88)
    );
  }).ElseIf(uMorph.lessThan(2.5), () => {
    // 2: Nested Cat's Eye multi-shell interference arcs
    const shells = sin(ay.mul(10.5).add(n1.mul(3.4)).mul(1.35)).mul(0.48).add(0.52);
    const ridges = smoothstep(0.58, 0.96, shells);
    If(isInnerLayer, () => {
      structMask.assign(ridges.mul(float(0.65).add(tendrils.mul(0.85))).add(knots.mul(0.55)));
      highlight.assign(ridges.mul(tendrils).mul(0.72));
    }).Else(() => {
      structMask.assign(shells.mul(0.72).add(ridges.mul(0.48)).add(n2.mul(0.36)));
      highlight.assign(knots.mul(0.48));
    });
    colorMix.assign(clamp(shells.mul(0.58).add(n1.mul(0.42)), 0.0, 1.0));
    accentMask.assign(clamp(ridges.mul(0.7).add(tendrils.mul(0.45)), 0.0, 0.85));
  }).Else(() => {
    // 3: Filamentary Crab supernova remnant
    const web = pow(max(float(0.0), float(1.0).sub(abs(n1.sub(0.52)).mul(2.6))), 1.65);
    const shock = smoothstep(0.28, 0.84, n2).mul(0.82);
    If(isInnerLayer, () => {
      structMask.assign(web.mul(0.92).add(tendrils.mul(0.82)));
      highlight.assign(web.mul(tendrils).mul(0.82));
    }).Else(() => {
      structMask.assign(web.mul(0.75).add(shock.mul(0.78)).add(n1.mul(0.32)));
      highlight.assign(knots.mul(0.45));
    });
    colorMix.assign(clamp(shock.mul(0.72).add(web.mul(0.38)), 0.0, 1.0));
    accentMask.assign(clamp(web.mul(0.65).add(tendrils.mul(0.6)), 0.0, 0.88));
  });

  const col = mix(uInnerColor, uOuterColor, colorMix).toVar();
  col.assign(mix(col, uAccentColor, accentMask.mul(0.72)));
  col.assign(mix(col, vec3(1.0, 1.0, 1.0), clamp(highlight.mul(0.14), 0.0, 0.22)));

  const contrastMask = pow(clamp(structMask, 0.0, 1.4), 1.35);
  const alpha = clamp(contrastMask.mul(uOpacity), 0.0, 0.46);
  return vec4(col, alpha);
})();

/**
 * Volumetric planetary nebula / supernova remnant skybox shell TSL material
 * (`PlanetaryNebulaShell3D.tsx`). Shares ONE compiled WGSL pipeline across layers.
 */
export function createTSLPlanetaryNebulaMaterial(
  options: TSLPlanetaryNebulaOptions
): TSLPlanetaryNebulaHandle {
  const material = new MeshBasicNodeMaterial({
    transparent: true,
    depthTest: false,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.BackSide,
  });
  const ud = material.userData;
  ud.innerColor = new THREE.Color(options.innerColorHex);
  ud.outerColor = new THREE.Color(options.outerColorHex);
  ud.accentColor = new THREE.Color(options.accentColorHex);
  ud.morph = morphologyToIndex(options.morphology);
  ud.time = 0.0;
  ud.seed = options.seed;
  ud.opacity = options.opacity ?? (options.layer === 1 ? 0.18 : 0.24);
  ud.layer = options.layer;
  material.colorNode = SHARED_PLANETARY_NEBULA_COLOR_NODE;

  return {
    material,
    uniforms: {
      time: makeNebulaRef<number>(ud, 'time'),
      opacity: makeNebulaRef<number>(ud, 'opacity'),
      innerColor: makeNebulaRef<THREE.Color>(ud, 'innerColor'),
      outerColor: makeNebulaRef<THREE.Color>(ud, 'outerColor'),
      accentColor: makeNebulaRef<THREE.Color>(ud, 'accentColor'),
    },
    updateTime: (t: number) => {
      ud.time = t;
    },
    dispose: () => material.dispose(),
  };
}

export type TSLRelativisticJetMode = 'pulsar' | 'blackhole' | 'smbh';

export interface TSLRelativisticJetOptions {
  mode?: TSLRelativisticJetMode;
  coreColorHex?: string;
  outerColorHex?: string;
  baseColorHex?: string;
  opacity?: number;
  flowSpeed?: number;
  seed?: number;
  coreTightness?: number;
}

export interface TSLRelativisticJetHandle {
  material: MeshBasicNodeMaterial;
  uniforms: {
    time: UniformNode<number>;
    opacity: UniformNode<number>;
    coreColor: UniformNode<THREE.Color>;
    outerColor: UniformNode<THREE.Color>;
    baseColor: UniformNode<THREE.Color>;
  };
  updateTime: (t: number) => void;
  dispose: () => void;
}

const JET_PRESETS: Record<
  TSLRelativisticJetMode,
  { core: string; outer: string; base: string; flowSpeed: number }
> = {
  pulsar: { core: '#f0f9ff', outer: '#818cf8', base: '#38bdf8', flowSpeed: 2.4 },
  blackhole: { core: '#e0f2fe', outer: '#8b5cf6', base: '#fb923c', flowSpeed: 3.0 },
  smbh: { core: '#f5d0fe', outer: '#c084fc', base: '#f59e0b', flowSpeed: 2.6 },
};

/**
 * Volumetric helical relativistic plasma jet cone TSL material
 * (`RelativisticJetCones3D.tsx`).
 */
export function createTSLRelativisticJetMaterial(
  options: TSLRelativisticJetOptions = {}
): TSLRelativisticJetHandle {
  const preset = JET_PRESETS[options.mode ?? 'pulsar'];
  const uTime = uniform(0.0);
  const uCoreColor = uniform(new THREE.Color(options.coreColorHex ?? preset.core));
  const uOuterColor = uniform(new THREE.Color(options.outerColorHex ?? preset.outer));
  const uBaseColor = uniform(new THREE.Color(options.baseColorHex ?? preset.base));
  const uOpacity = uniform(options.opacity ?? 0.65);
  const uFlowSpeed = uniform(options.flowSpeed ?? preset.flowSpeed);
  const uSeed = uniform(options.seed ?? 0.0);
  const uCoreTightness = uniform(options.coreTightness ?? 2.4);

  const material = new MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });

  material.colorNode = Fn(() => {
    const pUv = uv();
    const h = pUv.y;

    const facing = abs(dot(normalize(normalView), normalize(positionViewDirection)));
    const sheath = pow(facing, 1.55);
    const axialCore = pow(facing, uCoreTightness);

    const launchFade = smoothstep(0.0, 0.08, h);
    const tipFade = pow(max(float(0.0), float(1.0).sub(h)), 1.75);
    const envelope = launchFade.mul(tipFade);

    const ang = pUv.x
      .mul(6.2831853)
      .add(h.mul(4.5))
      .sub(uTime.mul(uFlowSpeed.mul(0.45)))
      .add(uSeed);
    const flowUv = vec2(
      sin(ang).mul(1.4).add(cos(ang).mul(0.7)),
      h.mul(5.2).sub(uTime.mul(uFlowSpeed)).add(uSeed.mul(0.3))
    );
    const plasma = tslFbm2D(flowUv);
    const fineStrands = tslValueNoise2D(
      vec2(ang.mul(2.2), h.mul(11.0).sub(uTime.mul(uFlowSpeed.mul(1.65))))
    );

    const knotSin = sin(h.mul(14.0).sub(uTime.mul(uFlowSpeed.mul(2.2))).add(uSeed))
      .mul(0.5)
      .add(0.5);
    const knotWave = pow(max(float(0.0), knotSin), 3.2);
    const knot = knotWave
      .mul(axialCore)
      .mul(smoothstep(0.04, 0.25, h))
      .mul(float(1.0).sub(smoothstep(0.6, 0.96, h)));

    const baseGlow = exp(h.mul(-7.5)).mul(pow(facing, 1.25));

    const intensity = envelope
      .mul(
        sheath
          .mul(float(0.38).add(plasma.mul(0.52)))
          .add(axialCore.mul(float(0.72).add(fineStrands.mul(0.45))))
      )
      .add(knot.mul(0.75))
      .add(baseGlow.mul(0.85));

    const col = mix(uOuterColor, uCoreColor, clamp(axialCore.mul(0.9).add(knot.mul(0.75)), 0.0, 1.0))
      .toVar();
    col.assign(mix(col, uBaseColor, clamp(baseGlow.mul(0.85), 0.0, 0.8)));

    const alpha = clamp(intensity.mul(uOpacity), 0.0, 0.96);
    If(alpha.lessThan(0.004), () => {
      Discard();
    });
    return vec4(col, alpha);
  })();

  return {
    material,
    uniforms: {
      time: uTime,
      opacity: uOpacity,
      coreColor: uCoreColor,
      outerColor: uOuterColor,
      baseColor: uBaseColor,
    },
    updateTime: (t: number) => {
      uTime.value = t;
    },
    dispose: () => material.dispose(),
  };
}
