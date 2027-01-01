/**
 * Zook Astro — WebGPU-Native Instanced Billboard Starfield & Sprite Factory
 *
 * WebGPU caps `point-list` primitives at 1×1 px (`gl_PointSize` does not exist
 * in WGSL). This module renders variable-size starfields, O/B supergiant
 * diffraction spikes, spectral sector stars, H-II nebula knots, and 180k+
 * Milky Way starfields via `THREE.Sprite` (`sprite.count = N`) +
 * `SpriteNodeMaterial` + `instancedBufferAttribute`, preserving exact
 * screen-pixel size clamping and 60fps instanced performance on WebGPU & WebGL2.
 */

import * as THREE from 'three';
import { SpriteNodeMaterial } from 'three/webgpu';
import {
  Fn,
  If,
  uniform,
  instancedBufferAttribute,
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
  length,
  max,
  min,
  floor,
  modelViewMatrix,
  cameraProjectionMatrix,
  screenSize,
  texture,
} from 'three/tsl';
import type UniformNode from 'three/src/nodes/core/UniformNode.js';
import type Node from 'three/src/nodes/core/Node.js';
import { mat4Element } from './tslCompat';

export type StarfieldSpriteStyle =
  | 'soft-glow'
  | 'diffraction-giant'
  | 'nebula-wisp'
  | 'galaxy-glow'
  | 'sector-spectral'
  | 'texture';

export interface InstancedStarfieldOptions {
  positions: Float32Array;
  colors: Float32Array;
  sizes: Float32Array;
  /** Optional per-instance alpha [0..1] (defaults to 1.0). */
  alphas?: Float32Array;
  /** Optional per-instance spectral morphology kind [0..8] for `'sector-spectral'`. */
  kinds?: Float32Array;
  /** Optional per-instance phase offset for subtle scintillation. */
  phases?: Float32Array;
  /** Instance count (defaults to `sizes.length`). */
  count?: number;
  /** Visual shader preset (default `'soft-glow'`). */
  style?: StarfieldSpriteStyle;
  /** Global opacity multiplier (default `1.0`). */
  opacity?: number;
  /** Perspective pixel factor matching `aSize * (distanceScale / dist)` (default `340.0`). */
  distanceScale?: number;
  /** Minimum view-space clamp distance (default `12.0`). */
  minDistance?: number;
  /** Minimum apparent billboard diameter in CSS pixels (default `1.4`). */
  minPixelSize?: number;
  /** Maximum apparent billboard diameter in CSS pixels (default `28.0`). */
  maxPixelSize?: number;
  /** Device pixel ratio multiplier (default `1.0`). */
  pixelRatio?: number;
  /** Optional sprite texture when `style === 'texture'`. */
  map?: THREE.Texture | null;
  /** Optional scintillation speed (default `0`, disabled). */
  twinkleSpeed?: number;
  /** Blending mode (default `THREE.AdditiveBlending`). */
  blending?: THREE.Blending;
  /** Whether to write depth (default `false`). */
  depthWrite?: boolean;
  /** Whether to test depth (default `true`). */
  depthTest?: boolean;
}

export interface InstancedStarfieldUniforms {
  opacity: UniformNode<'float'>;
  pixelRatio: UniformNode<'float'>;
  time: UniformNode<'float'>;
}

export interface InstancedStarfieldResult {
  sprite: THREE.Sprite;
  material: SpriteNodeMaterial;
  uniforms: InstancedStarfieldUniforms;
  positionAttribute: THREE.InstancedBufferAttribute;
  colorAttribute: THREE.InstancedBufferAttribute;
  sizeAttribute: THREE.InstancedBufferAttribute;
  alphaAttribute: THREE.InstancedBufferAttribute;
  updateAlphas: (next: Float32Array) => void;
  updatePositions: (next: Float32Array) => void;
  dispose: () => void;
}

function buildPixelClampedScaleNode(
  posNode: Node<'vec3'>,
  sizeNode: Node<'float'>,
  distanceScale: number,
  minDistance: number,
  minPixelSize: number,
  maxPixelSize: number
): Node<'vec2'> {
  return Fn(() => {
    const mvPos = modelViewMatrix.mul(vec4(posNode, 1.0));
    const viewDepth = max(float(0.05), mvPos.z.negate());
    const clampedDist = max(float(minDistance), viewDepth);
    // In three@0.188.0, `screenSize` is populated via `renderer.getDrawingBufferSize()`
    // (physical framebuffer pixels = cssSize * pixelRatio). Clamp `desiredPx` directly in
    // physical screen pixels so Retina displays render razor-sharp pinpoints without 4x quad blowup.
    const desiredPx = clamp(
      sizeNode.mul(float(distanceScale).div(clampedDist)),
      float(minPixelSize),
      float(maxPixelSize)
    );
    const projY = max(float(0.001), mat4Element(cameraProjectionMatrix, 1, 1));
    const screenH = max(float(1.0), screenSize.y);
    const worldSize = desiredPx.mul(viewDepth).mul(2.0).div(projY.mul(screenH));
    return vec2(worldSize, worldSize);
  })();
}

function buildSectorSpectralFragment(
  vColor: Node<'vec3'>,
  vAlpha: Node<'float'>,
  vKind: Node<'float'>,
  uOpacity: UniformNode<'float'>
): Node<'vec4'> {
  return Fn(() => {
    const p = uv().sub(vec2(0.5, 0.5));
    const d = length(p);
    const edgeMask = smoothstep(0.5, 0.44, d);

    const kind = floor(vKind.add(0.5));
    const col = vec3(vColor).toVar();
    const alpha = float(0.0).toVar();

    If(kind.lessThan(0.5), () => {
      const core = exp(d.mul(d).mul(-38.0));
      alpha.assign(core.mul(vAlpha).mul(0.68));
      col.assign(mix(vColor, vec3(1.0, 1.0, 1.0), core.mul(0.55)));
    }).ElseIf(kind.lessThan(1.5), () => {
      const ember = exp(d.mul(d).mul(-20.0));
      const core = exp(d.mul(d).mul(-44.0));
      col.assign(mix(vColor, vec3(1.0, 0.5, 0.4), core.mul(0.18)));
      alpha.assign(ember.mul(0.65).add(core.mul(0.32)).mul(vAlpha));
    }).ElseIf(kind.lessThan(2.5), () => {
      const core = exp(d.mul(d).mul(-36.0));
      const corona = pow(max(0.0, float(1.0).sub(d.mul(2.0))), 2.5).mul(0.54);
      col.assign(mix(vColor, vec3(1.0, 0.72, 0.55), core.mul(0.32)));
      alpha.assign(core.add(corona).mul(vAlpha));
    }).ElseIf(kind.lessThan(3.5), () => {
      const disk = smoothstep(0.22, 0.09, d);
      const corona = pow(max(0.0, float(1.0).sub(d.mul(2.0))), 2.2).mul(0.6);
      const core = exp(d.mul(d).mul(-32.0));
      col.assign(mix(vColor, vec3(1.0, 0.96, 0.85), core.mul(0.52)));
      alpha.assign(disk.mul(0.65).add(core.mul(0.55)).add(corona).mul(vAlpha));
    }).ElseIf(kind.lessThan(4.5), () => {
      const core = exp(d.mul(d).mul(-34.0));
      const halo = pow(max(0.0, float(1.0).sub(d.mul(2.0))), 2.1).mul(0.58);
      const spikeX = exp(abs(p.y).mul(-44.0)).mul(exp(abs(p.x).mul(-8.5))).mul(0.22);
      const spikeY = exp(abs(p.x).mul(-44.0)).mul(exp(abs(p.y).mul(-8.5))).mul(0.22);
      col.assign(mix(vColor, vec3(1.0, 1.0, 1.0), core.mul(0.72)));
      alpha.assign(core.add(halo).add(spikeX).add(spikeY).mul(vAlpha));
    }).ElseIf(kind.lessThan(5.5), () => {
      const core = exp(d.mul(d).mul(-36.0));
      const halo = pow(max(0.0, float(1.0).sub(d.mul(2.0))), 2.0).mul(0.72);
      const spikeX = exp(abs(p.y).mul(-34.0)).mul(exp(abs(p.x).mul(-4.8))).mul(0.68);
      const spikeY = exp(abs(p.x).mul(-34.0)).mul(exp(abs(p.y).mul(-4.8))).mul(0.68);
      const duv = vec2(
        p.x.mul(0.7071).sub(p.y.mul(0.7071)),
        p.x.mul(0.7071).add(p.y.mul(0.7071))
      );
      const diagX = exp(abs(duv.y).mul(-46.0)).mul(exp(abs(duv.x).mul(-8.0))).mul(0.24);
      const diagY = exp(abs(duv.x).mul(-46.0)).mul(exp(abs(duv.y).mul(-8.0))).mul(0.24);
      col.assign(mix(vColor, vec3(0.92, 0.97, 1.0), core.mul(0.78)));
      alpha.assign(core.add(halo).add(spikeX).add(spikeY).add(diagX).add(diagY).mul(vAlpha));
    }).ElseIf(kind.lessThan(6.5), () => {
      const disk = smoothstep(0.32, 0.08, d);
      const limbDark = pow(max(0.0, float(1.0).sub(min(1.0, d.div(0.3)))), 0.55);
      const atmoHalo = pow(max(0.0, float(1.0).sub(d.mul(2.0))), 1.7).mul(0.54);
      col.assign(mix(vColor, vec3(1.0, 0.85, 0.48), limbDark.mul(0.38)));
      alpha.assign(disk.mul(0.92).add(atmoHalo).mul(vAlpha));
    }).ElseIf(kind.lessThan(7.5), () => {
      const pin = exp(d.mul(d).mul(-160.0));
      const halo = exp(d.mul(d).mul(-28.0)).mul(0.38);
      const glintX = exp(abs(p.y).mul(-65.0)).mul(exp(abs(p.x).mul(-7.5))).mul(0.82);
      const glintY = exp(abs(p.x).mul(-65.0)).mul(exp(abs(p.y).mul(-7.5))).mul(0.82);
      col.assign(mix(vColor, vec3(1.0, 1.0, 1.0), pin.mul(0.92)));
      alpha.assign(pin.add(halo).add(glintX).add(glintY).mul(vAlpha));
    }).Else(() => {
      const core = exp(d.mul(d).mul(-120.0));
      const ruv = vec2(
        p.x.mul(0.8192).sub(p.y.mul(0.5736)),
        p.x.mul(0.5736).add(p.y.mul(0.8192))
      );
      const jet = exp(abs(ruv.y).mul(-58.0)).mul(exp(abs(ruv.x).mul(-2.8))).mul(0.92);
      const ring = exp(d.sub(0.19).mul(32.0).pow(2.0).negate()).mul(0.38);
      col.assign(mix(vColor, vec3(0.95, 0.98, 1.0), core.mul(0.9).add(jet.mul(0.35))));
      alpha.assign(core.add(jet).add(ring).mul(vAlpha));
    });

    const finalAlpha = clamp(alpha.mul(edgeMask).mul(uOpacity), 0.0, 1.0);
    return vec4(col, finalAlpha);
  })();
}

/**
 * Builds a WebGPU-native instanced camera-facing billboard starfield / nebula /
 * giant sprite cloud backed by `SpriteNodeMaterial` and `instancedBufferAttribute`.
 */
export function createInstancedStarfield(
  options: InstancedStarfieldOptions
): InstancedStarfieldResult {
  const count = options.count ?? options.sizes.length;
  const style: StarfieldSpriteStyle = options.style ?? 'soft-glow';
  const blending = options.blending ?? THREE.AdditiveBlending;

  const alphaArray = options.alphas ?? new Float32Array(count).fill(1.0);
  const positionAttribute = new THREE.InstancedBufferAttribute(options.positions, 3);
  const colorAttribute = new THREE.InstancedBufferAttribute(options.colors, 3);
  const sizeAttribute = new THREE.InstancedBufferAttribute(options.sizes, 1);
  const alphaAttribute = new THREE.InstancedBufferAttribute(alphaArray, 1);

  const posNode = instancedBufferAttribute<'vec3'>(positionAttribute, 'vec3');
  const colNode = instancedBufferAttribute<'vec3'>(colorAttribute, 'vec3');
  const sizeNode = instancedBufferAttribute<'float'>(sizeAttribute, 'float');
  const rawAlphaNode = instancedBufferAttribute<'float'>(alphaAttribute, 'float');

  const uOpacity = uniform(options.opacity ?? 1.0);
  const uPixelRatio = uniform(options.pixelRatio ?? 1.0);
  const uTime = uniform(0.0);

  let effectiveAlpha: Node<'float'> = rawAlphaNode;
  if (options.phases && (options.twinkleSpeed ?? 0) > 0) {
    const phaseAttr = new THREE.InstancedBufferAttribute(options.phases, 1);
    const phaseNode = instancedBufferAttribute<'float'>(phaseAttr, 'float');
    const twinkle = float(0.84).add(
      sin(uTime.mul(options.twinkleSpeed!).add(phaseNode)).mul(0.16)
    );
    effectiveAlpha = rawAlphaNode.mul(twinkle);
  }

  const material = new SpriteNodeMaterial({
    transparent: true,
    depthWrite: options.depthWrite ?? false,
    depthTest: options.depthTest ?? true,
    blending,
  });

  material.positionNode = posNode;
  material.scaleNode = buildPixelClampedScaleNode(
    posNode,
    sizeNode,
    options.distanceScale ?? 340.0,
    options.minDistance ?? 12.0,
    options.minPixelSize ?? 1.4,
    options.maxPixelSize ?? 28.0
  );

  let colorOutput: Node<'vec4'>;

  if (style === 'sector-spectral') {
    const kindArr = options.kinds ?? new Float32Array(count);
    const kindAttr = new THREE.InstancedBufferAttribute(kindArr, 1);
    const kindNode = instancedBufferAttribute<'float'>(kindAttr, 'float');
    colorOutput = buildSectorSpectralFragment(colNode, effectiveAlpha, kindNode, uOpacity);
  } else if (style === 'diffraction-giant') {
    colorOutput = Fn(() => {
      const p = uv().sub(vec2(0.5, 0.5));
      const d = length(p);
      const edgeMask = smoothstep(0.5, 0.44, d);
      const core = exp(d.mul(d).mul(-46.0));
      const spikeX = exp(abs(p.y).mul(-34.0)).mul(exp(abs(p.x).mul(-6.2))).mul(0.55);
      const spikeY = exp(abs(p.x).mul(-34.0)).mul(exp(abs(p.y).mul(-6.2))).mul(0.55);
      const intensity = clamp(
        core.add(spikeX).add(spikeY).mul(edgeMask).mul(effectiveAlpha).mul(uOpacity),
        0.0,
        1.0
      );
      const col = mix(colNode, vec3(1.0, 1.0, 1.0), core.mul(0.8));
      return vec4(col, intensity);
    })();
  } else if (style === 'nebula-wisp') {
    colorOutput = Fn(() => {
      const p = uv().sub(vec2(0.5, 0.5));
      const d = length(p);
      const edgeMask = smoothstep(0.5, 0.42, d);
      const core = exp(d.mul(d).mul(-24.0));
      const halo = pow(max(0.0, float(1.0).sub(d.mul(2.0))), 2.2);
      const col = mix(colNode, vec3(1.0, 0.78, 0.94), core.mul(0.22));
      const alpha = clamp(
        core.mul(0.42).add(halo.mul(0.20)).mul(edgeMask).mul(effectiveAlpha).mul(uOpacity),
        0.0,
        0.78
      );
      return vec4(col, alpha);
    })();
  } else if (style === 'galaxy-glow') {
    colorOutput = Fn(() => {
      const p = uv().sub(vec2(0.5, 0.5));
      const d = length(p);
      const falloff = pow(max(0.0, float(1.0).sub(d.mul(2.0))), 2.8);
      const alpha = clamp(falloff.mul(effectiveAlpha).mul(uOpacity).mul(0.095), 0.0, 1.0);
      return vec4(colNode, alpha);
    })();
  } else if (style === 'texture' && options.map) {
    const texNode = texture(options.map);
    colorOutput = Fn(() => {
      const texSample = texNode;
      const alpha = clamp(texSample.a.mul(effectiveAlpha).mul(uOpacity), 0.0, 1.0);
      return vec4(colNode.mul(texSample.rgb), alpha);
    })();
  } else {
    // 'soft-glow' default: razor-sharp pinpoint core + delicate radial halo (zero Discard)
    colorOutput = Fn(() => {
      const p = uv().sub(vec2(0.5, 0.5));
      const d = length(p);
      const edgeMask = smoothstep(0.5, 0.44, d);
      const core = exp(d.mul(d).mul(-36.0));
      const halo = pow(max(0.0, float(1.0).sub(d.mul(2.0))), 2.4).mul(0.48);
      const col = mix(colNode, vec3(1.0, 1.0, 1.0), core.mul(0.55));
      const alpha = clamp(
        core.add(halo).mul(edgeMask).mul(effectiveAlpha).mul(uOpacity),
        0.0,
        1.0
      );
      return vec4(col, alpha);
    })();
  }

  material.colorNode = colorOutput;

  const sprite = new THREE.Sprite(material);
  (sprite as THREE.Sprite & { count: number }).count = Math.max(0, count);
  sprite.frustumCulled = false;
  sprite.raycast = () => null;

  const updateAlphas = (next: Float32Array) => {
    const arr = alphaAttribute.array as Float32Array;
    arr.set(next.subarray(0, arr.length));
    alphaAttribute.needsUpdate = true;
  };

  const updatePositions = (next: Float32Array) => {
    const arr = positionAttribute.array as Float32Array;
    arr.set(next.subarray(0, arr.length));
    positionAttribute.needsUpdate = true;
  };

  const dispose = () => {
    // Never dispose `sprite.geometry`: THREE.Sprite shares a single module-level
    // default InterleavedBufferGeometry across all sprites in the app.
    material.dispose();
  };

  return {
    sprite,
    material,
    uniforms: {
      opacity: uOpacity,
      pixelRatio: uPixelRatio,
      time: uTime,
    },
    positionAttribute,
    colorAttribute,
    sizeAttribute,
    alphaAttribute,
    updateAlphas,
    updatePositions,
    dispose,
  };
}
