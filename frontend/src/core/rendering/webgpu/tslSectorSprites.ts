/**
 * Zook Astro — TSL Instanced Sector Marker Sprites (WebGPU / WGSL + WebGL2)
 *
 * WebGPU-native instanced `SpriteNodeMaterial` factories replacing point-sprite
 * GLSL shaders in `SectorScene3D.tsx`:
 *  - Black hole markers (tilted accretion disk + photon ring + polar jets)
 *  - Planetary nebula markers (ring / bipolar / cats-eye / crab-snr)
 *  - Colony & imperial capital orbital emblem badges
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
  step,
  abs,
  exp,
  sin,
  cos,
  atan,
  length,
  max,
  modelViewMatrix,
  cameraProjectionMatrix,
  screenSize,
} from 'three/tsl';
import type Node from 'three/src/nodes/core/Node.js';
import { mat4Element } from './tslCompat';

function buildPixelClampedSpriteScale(
  posNode: Node<'vec3'>,
  sizeNode: Node<'float'>,
  distanceScale: number,
  minDist: number,
  minPx: number,
  maxPx: number
): Node<'vec2'> {
  return Fn(() => {
    const mvPos = modelViewMatrix.mul(vec4(posNode, 1.0));
    const viewDepth = max(float(0.05), mvPos.z.negate());
    const clampedDist = max(float(minDist), viewDepth);
    // `screenSize.y` is physical framebuffer height in three@0.188.0; clamp in physical pixels.
    const desiredPx = clamp(
      sizeNode.mul(float(distanceScale).div(clampedDist)),
      float(minPx),
      float(maxPx)
    );
    const projY = max(float(0.001), mat4Element(cameraProjectionMatrix, 1, 1));
    const screenH = max(float(1.0), screenSize.y);
    const worldSize = desiredPx.mul(viewDepth).mul(2.0).div(projY.mul(screenH));
    return vec2(worldSize, worldSize);
  })();
}

export interface TSLBlackHoleMarkerOptions {
  positions: Float32Array;
  colors: Float32Array;
  sizes: Float32Array;
  tilts: Float32Array;
  alphas?: Float32Array;
  count?: number;
  pixelRatio?: number;
}

/**
 * WebGPU-native instanced sector black hole marker (`THREE.Sprite` + `SpriteNodeMaterial`)
 * with tilted elliptical accretion disk, photon ring, polar jets, and black horizon.
 */
export function createTSLBlackHoleMarkerMaterial(options: TSLBlackHoleMarkerOptions) {
  const count = options.count ?? options.sizes.length;
  const alphaAttr = new THREE.InstancedBufferAttribute(
    options.alphas ?? new Float32Array(count).fill(1.0),
    1
  );
  const posNode = instancedBufferAttribute<'vec3'>(
    new THREE.InstancedBufferAttribute(options.positions, 3),
    'vec3'
  );
  const colNode = instancedBufferAttribute<'vec3'>(
    new THREE.InstancedBufferAttribute(options.colors, 3),
    'vec3'
  );
  const sizeNode = instancedBufferAttribute<'float'>(
    new THREE.InstancedBufferAttribute(options.sizes, 1),
    'float'
  );
  const tiltNode = instancedBufferAttribute<'float'>(
    new THREE.InstancedBufferAttribute(options.tilts, 1),
    'float'
  );
  const alphaNode = instancedBufferAttribute<'float'>(alphaAttr, 'float');
  const uPixelRatio = uniform(options.pixelRatio ?? 1.0);

  const material = new SpriteNodeMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.NormalBlending,
  });

  material.positionNode = posNode;
  material.scaleNode = buildPixelClampedSpriteScale(
    posNode,
    sizeNode,
    340.0,
    16.0,
    14.0,
    110.0
  );

  material.colorNode = Fn(() => {
    const p = uv().sub(vec2(0.5, 0.5));
    const d = length(p);
    const edgeMask = smoothstep(0.5, 0.45, d);

    const ct = cos(tiltNode);
    const st = sin(tiltNode);
    const rotUV = vec2(p.x.mul(ct).sub(p.y.mul(st)), p.x.mul(st).add(p.y.mul(ct)));

    const diskDist = length(vec2(rotUV.x, rotUV.y.mul(3.2)));
    const diskOff = diskDist.sub(0.24).mul(11.5);
    const diskGlow = exp(diskOff.mul(diskOff).negate()).mul(0.92);
    const diskOuter = smoothstep(0.49, 0.17, diskDist).mul(0.35);
    const ringOff = d.sub(0.15).mul(38.0);
    const photonRing = exp(ringOff.mul(ringOff).negate()).mul(1.15);
    const jets = exp(abs(rotUV.x).mul(-44.0)).mul(exp(abs(rotUV.y).mul(-5.2))).mul(0.38);

    const horizon = smoothstep(0.145, 0.12, d);
    const diskCol = mix(vec3(0.62, 0.22, 0.96), colNode, smoothstep(0.42, 0.18, diskDist));
    const ringCol = mix(colNode, vec3(1.0, 0.96, 0.88), 0.72);
    const glowCol = diskCol
      .mul(diskGlow.add(diskOuter))
      .add(ringCol.mul(photonRing))
      .add(vec3(0.75, 0.52, 1.0).mul(jets));

    const glowAlpha = clamp(
      diskGlow.add(diskOuter).add(photonRing).add(jets).mul(alphaNode),
      0.0,
      0.96
    );
    const finalCol = mix(glowCol, vec3(0.0, 0.0, 0.0), horizon);
    const finalAlpha = max(glowAlpha, horizon.mul(alphaNode)).mul(edgeMask);
    return vec4(finalCol, finalAlpha);
  })();

  const sprite = new THREE.Sprite(material);
  (sprite as THREE.Sprite & { count: number }).count = Math.max(0, count);
  sprite.frustumCulled = false;
  sprite.raycast = () => null;

  return {
    sprite,
    material,
    alphaAttribute: alphaAttr,
    uniforms: { pixelRatio: uPixelRatio },
    updateAlphas: (next: Float32Array) => {
      (alphaAttr.array as Float32Array).set(next.subarray(0, alphaAttr.array.length));
      alphaAttr.needsUpdate = true;
    },
    dispose: () => {
      // Never dispose `sprite.geometry`: THREE.Sprite shares a module-level geometry.
      material.dispose();
    },
  };
}

export interface TSLPlanetaryNebulaMarkerOptions {
  positions: Float32Array;
  innerColors: Float32Array;
  outerColors: Float32Array;
  sizes: Float32Array;
  morphs: Float32Array;
  alphas?: Float32Array;
  count?: number;
  pixelRatio?: number;
}

/**
 * WebGPU-native instanced sector planetary nebula marker sprites (`PN_SPRITE_FRAG`).
 */
export function createTSLPlanetaryNebulaMarkerMaterial(
  options: TSLPlanetaryNebulaMarkerOptions
) {
  const count = options.count ?? options.sizes.length;
  const alphaAttr = new THREE.InstancedBufferAttribute(
    options.alphas ?? new Float32Array(count).fill(1.0),
    1
  );
  const posNode = instancedBufferAttribute<'vec3'>(
    new THREE.InstancedBufferAttribute(options.positions, 3),
    'vec3'
  );
  const innerCol = instancedBufferAttribute<'vec3'>(
    new THREE.InstancedBufferAttribute(options.innerColors, 3),
    'vec3'
  );
  const outerCol = instancedBufferAttribute<'vec3'>(
    new THREE.InstancedBufferAttribute(options.outerColors, 3),
    'vec3'
  );
  const sizeNode = instancedBufferAttribute<'float'>(
    new THREE.InstancedBufferAttribute(options.sizes, 1),
    'float'
  );
  const morphNode = instancedBufferAttribute<'float'>(
    new THREE.InstancedBufferAttribute(options.morphs, 1),
    'float'
  );
  const alphaNode = instancedBufferAttribute<'float'>(alphaAttr, 'float');
  const uPixelRatio = uniform(options.pixelRatio ?? 1.0);

  const material = new SpriteNodeMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });

  material.positionNode = posNode;
  material.scaleNode = buildPixelClampedSpriteScale(
    posNode,
    sizeNode,
    340.0,
    18.0,
    10.0,
    72.0
  );

  material.colorNode = Fn(() => {
    const p = uv().sub(vec2(0.5, 0.5));
    const d = length(p);
    const edgeMask = smoothstep(0.5, 0.44, d);
    const a = atan(p.y, p.x);
    const intensity = float(0.0).toVar();
    const colMix = smoothstep(0.1, 0.4, d).toVar();

    If(morphNode.lessThan(0.5), () => {
      const rOff = d.sub(0.28).mul(11.0);
      intensity.assign(
        exp(rOff.mul(rOff).negate()).mul(0.85).add(smoothstep(0.28, 0.06, d).mul(0.42))
      );
    }).ElseIf(morphNode.lessThan(1.5), () => {
      const pinch = float(0.45).add(abs(sin(a)).mul(0.55));
      const lobeR = d.div(max(float(0.32), pinch));
      const lOff = lobeR.sub(0.3).mul(9.5);
      const outerLobe = exp(lOff.mul(lOff).negate()).mul(pinch);
      const core = exp(d.mul(d).mul(-42.0)).mul(0.48);
      intensity.assign(outerLobe.mul(0.85).add(core));
      colMix.assign(smoothstep(0.12, 0.42, lobeR));
    }).ElseIf(morphNode.lessThan(2.5), () => {
      const r1Off = d.sub(0.19).mul(16.0);
      const r2Off = d.sub(0.34).mul(13.0);
      const r1 = exp(r1Off.mul(r1Off).negate()).mul(0.72);
      const r2 = exp(r2Off.mul(r2Off).negate()).mul(0.65);
      const wave = float(0.8).add(sin(a.mul(6.0)).mul(0.2));
      intensity.assign(r1.add(r2).mul(wave).add(smoothstep(0.19, 0.04, d).mul(0.3)));
    }).Else(() => {
      const web = float(0.62).add(
        sin(a.mul(7.0).add(d.mul(18.0))).mul(cos(a.mul(5.0).sub(d.mul(14.0)))).mul(0.38)
      );
      const shell = smoothstep(0.49, 0.14, d).mul(web);
      const rimOff = d.sub(0.33).mul(9.0);
      const rim = exp(rimOff.mul(rimOff).negate()).mul(0.55);
      intensity.assign(shell.mul(0.68).add(rim));
    });

    const col = mix(innerCol, outerCol, colMix);
    const alpha = clamp(intensity.mul(edgeMask).mul(alphaNode).mul(0.68), 0.0, 0.85);
    return vec4(col, alpha);
  })();

  const sprite = new THREE.Sprite(material);
  (sprite as THREE.Sprite & { count: number }).count = Math.max(0, count);
  sprite.frustumCulled = false;
  sprite.raycast = () => null;

  return {
    sprite,
    material,
    alphaAttribute: alphaAttr,
    uniforms: { pixelRatio: uPixelRatio },
    dispose: () => {
      // Never dispose `sprite.geometry`: THREE.Sprite shares a module-level geometry.
      material.dispose();
    },
  };
}

export interface TSLColonyBadgeOptions {
  positions: Float32Array;
  colors: Float32Array;
  kinds: Float32Array;
  counts: Float32Array;
  alphas?: Float32Array;
  count?: number;
  pixelRatio?: number;
}

/**
 * WebGPU-native instanced colony / capital orbital emblem badges (`COLONY_ICON_FRAG`).
 */
export function createTSLColonyBadgeMaterial(options: TSLColonyBadgeOptions) {
  const count = options.count ?? options.kinds.length;
  const alphaAttr = new THREE.InstancedBufferAttribute(
    options.alphas ?? new Float32Array(count).fill(1.0),
    1
  );
  const posNode = instancedBufferAttribute<'vec3'>(
    new THREE.InstancedBufferAttribute(options.positions, 3),
    'vec3'
  );
  const colNode = instancedBufferAttribute<'vec3'>(
    new THREE.InstancedBufferAttribute(options.colors, 3),
    'vec3'
  );
  const kindNode = instancedBufferAttribute<'float'>(
    new THREE.InstancedBufferAttribute(options.kinds, 1),
    'float'
  );
  const countNode = instancedBufferAttribute<'float'>(
    new THREE.InstancedBufferAttribute(options.counts, 1),
    'float'
  );
  const alphaNode = instancedBufferAttribute<'float'>(alphaAttr, 'float');
  const uPixelRatio = uniform(options.pixelRatio ?? 1.0);

  const material = new SpriteNodeMaterial({
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: THREE.NormalBlending,
  });

  material.positionNode = posNode;
  material.scaleNode = buildPixelClampedSpriteScale(
    posNode,
    kindNode.greaterThan(0.5).select(float(20.0), float(17.0)),
    140.0,
    25.0,
    15.0,
    26.0
  );

  material.colorNode = Fn(() => {
    const p = uv().sub(vec2(0.5, 0.5));
    const d = length(p);
    const badgeEdge = smoothstep(0.49, 0.45, d);

    const fillMask = smoothstep(0.45, 0.41, d);
    const borderCol = kindNode
      .greaterThan(0.5)
      .select(mix(colNode, vec3(0.99, 0.78, 0.22), 0.55), colNode);
    const borderMask = smoothstep(0.055, 0.02, abs(d.sub(0.4)));

    const col = vec3(0.03, 0.06, 0.13).mul(fillMask).toVar();
    const alpha = fillMask.mul(0.88).toVar();
    col.assign(mix(col, borderCol, borderMask));
    alpha.assign(max(alpha, borderMask.mul(0.96)));

    If(kindNode.lessThan(0.5), () => {
      const ruv = vec2(p.x.mul(0.92).sub(p.y.mul(0.39)), p.x.mul(0.39).add(p.y.mul(0.92)));
      const ringDist = abs(length(vec2(ruv.x.mul(0.82), ruv.y.mul(1.95))).sub(0.21));
      const ring = smoothstep(0.045, 0.015, ringDist);
      const core = smoothstep(0.095, 0.05, d);
      const wingL = smoothstep(0.055, 0.02, length(p.sub(vec2(-0.23, 0.0))));
      const wingR = smoothstep(0.055, 0.02, length(p.sub(vec2(0.23, 0.0))));
      col.assign(mix(col, colNode.mul(1.2).add(0.18), ring));
      col.assign(mix(col, vec3(0.93, 0.97, 1.0), core));
      col.assign(mix(col, vec3(0.35, 0.78, 0.98), max(wingL, wingR)));
      alpha.assign(max(alpha, max(ring, max(core, max(wingL, wingR)))));
    }).Else(() => {
      const cp = p.add(vec2(0.0, 0.02));
      const baseBar = step(abs(cp.x), 0.22).mul(smoothstep(0.045, 0.015, abs(cp.y.add(0.12))));
      const leftSpike = smoothstep(
        0.065,
        0.02,
        abs(cp.x.add(0.18).sub(clamp(cp.y.add(0.12).mul(0.18), -0.05, 0.05)))
      )
        .mul(step(-0.12, cp.y))
        .mul(step(cp.y, 0.13));
      const midSpike = smoothstep(
        0.075,
        0.02,
        abs(cp.x).div(max(float(0.25), float(1.15).sub(cp.y.add(0.12).mul(3.2))))
      )
        .mul(step(-0.12, cp.y))
        .mul(step(cp.y, 0.19));
      const rightSpike = smoothstep(
        0.065,
        0.02,
        abs(cp.x.sub(0.18).add(clamp(cp.y.add(0.12).mul(0.18), -0.05, 0.05)))
      )
        .mul(step(-0.12, cp.y))
        .mul(step(cp.y, 0.13));
      const crown = max(max(baseBar, midSpike), max(leftSpike, rightSpike));
      const gem = smoothstep(0.058, 0.025, length(cp.sub(vec2(0.0, -0.02))));
      col.assign(mix(col, vec3(0.99, 0.78, 0.16), crown));
      col.assign(mix(col, colNode.mul(1.25).add(0.15), gem));
      alpha.assign(max(alpha, crown));
    });

    If(countNode.greaterThan(1.5), () => {
      const pipD = length(p.sub(vec2(0.3, 0.28)));
      const pip = smoothstep(0.11, 0.075, pipD);
      const pipRing = smoothstep(0.032, 0.01, abs(pipD.sub(0.105)));
      col.assign(mix(col, vec3(0.02, 0.05, 0.1), pipRing));
      col.assign(mix(col, vec3(0.22, 0.92, 0.78), pip));
      alpha.assign(max(alpha, max(pip, pipRing)));
    });

    return vec4(col, alpha.mul(badgeEdge).mul(alphaNode));
  })();

  const sprite = new THREE.Sprite(material);
  (sprite as THREE.Sprite & { count: number }).count = Math.max(0, count);
  sprite.frustumCulled = false;
  sprite.raycast = () => null;

  return {
    sprite,
    material,
    alphaAttribute: alphaAttr,
    uniforms: { pixelRatio: uPixelRatio },
    dispose: () => {
      // Never dispose `sprite.geometry`: THREE.Sprite shares a module-level geometry.
      material.dispose();
    },
  };
}
