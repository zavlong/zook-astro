/**
 * Zook Astro — WebGPU / TSL NodeMaterial Builders for 3D Sector View
 *
 * Pure rendering module (`three/webgpu` + `three/tsl`) replacing all 9 legacy
 * GLSL ShaderMaterials in `SectorScene3D.tsx` with screen-space instanced sprite
 * quads and instanced Fresnel spheres.
 */

import * as THREE from 'three';
import { MeshBasicNodeMaterial } from 'three/webgpu';
import {
  abs,
  atan2,
  attribute,
  clamp,
  cos,
  dot,
  exp,
  float,
  floor,
  Fn,
  If,
  length,
  max,
  min,
  mix,
  normalView,
  positionLocal,
  positionViewDirection,
  pow,
  sin,
  smoothstep,
  step,
  uniform,
  uv,
  vec2,
  vec3,
  vec4,
} from 'three/tsl';
import { applyScreenSpriteVertexNode } from '../../../core/rendering/billboardSpriteTSL';

export interface SectorSpriteMaterialHandle {
  mat: MeshBasicNodeMaterial;
  uPixelRatio: ReturnType<typeof uniform<number>>;
  uViewportSize: ReturnType<typeof uniform<THREE.Vector2>>;
  dispose: () => void;
}

function sq(x: ReturnType<typeof float>) {
  return x.mul(x);
}

export function createSectorStarMaterial(
  pixelRatio: number,
  viewportW: number,
  viewportH: number
): SectorSpriteMaterialHandle {
  const uPixelRatio = uniform(pixelRatio);
  const uViewportSize = uniform(new THREE.Vector2(viewportW, viewportH));
  const aColor = attribute('aColor', 'vec3');
  const aSize = attribute('aSize', 'float');
  const aAlpha = attribute('aAlpha', 'float');
  const aKind = attribute('aKind', 'float');

  const starFn = Fn(() => {
    const p = uv().sub(vec2(0.5));
    const d = length(p);
    const inDisc = step(d, float(0.5));
    const kind = floor(aKind.add(0.5));
    const col = aColor.toVar();
    const alpha = float(0.0).toVar();

    If(kind.lessThan(0.5), () => {
      // 0: Faint background dust star
      const core = exp(d.mul(d).mul(-36.0));
      alpha.assign(core.mul(aAlpha).mul(0.68));
      col.assign(mix(aColor, vec3(1.0), core.mul(0.55)));
    })
      .ElseIf(kind.lessThan(1.5), () => {
        // 1: Brown Dwarf
        const ember = exp(d.mul(d).mul(-18.0));
        const core = exp(d.mul(d).mul(-42.0));
        col.assign(mix(aColor, vec3(1.0, 0.5, 0.4), core.mul(0.18)));
        alpha.assign(ember.mul(0.65).add(core.mul(0.32)).mul(aAlpha));
      })
      .ElseIf(kind.lessThan(2.5), () => {
        // 2: M Red Dwarf
        const core = exp(d.mul(d).mul(-34.0));
        const corona = pow(max(1e-4, float(1.0).sub(d.mul(2.0))), 2.5).mul(0.58);
        col.assign(mix(aColor, vec3(1.0, 0.72, 0.55), core.mul(0.32)));
        alpha.assign(core.add(corona).mul(aAlpha));
      })
      .ElseIf(kind.lessThan(3.5), () => {
        // 3: K / G Main Sequence
        const disk = smoothstep(0.22, 0.09, d);
        const corona = pow(max(1e-4, float(1.0).sub(d.mul(2.0))), 2.2).mul(0.65);
        const core = exp(d.mul(d).mul(-30.0));
        col.assign(mix(aColor, vec3(1.0, 0.96, 0.85), core.mul(0.52)));
        alpha.assign(disk.mul(0.65).add(core.mul(0.55)).add(corona).mul(aAlpha));
      })
      .ElseIf(kind.lessThan(4.5), () => {
        // 4: F / A Main Sequence
        const core = exp(d.mul(d).mul(-32.0));
        const halo = pow(max(1e-4, float(1.0).sub(d.mul(2.0))), 2.1).mul(0.62);
        const spikeX = exp(abs(p.y).mul(-44.0)).mul(exp(abs(p.x).mul(-8.5))).mul(0.22);
        const spikeY = exp(abs(p.x).mul(-44.0)).mul(exp(abs(p.y).mul(-8.5))).mul(0.22);
        col.assign(mix(aColor, vec3(1.0), core.mul(0.72)));
        alpha.assign(core.add(halo).add(spikeX).add(spikeY).mul(aAlpha));
      })
      .ElseIf(kind.lessThan(5.5), () => {
        // 5: Hot O / B Blue Giant / Supergiant
        const core = exp(d.mul(d).mul(-34.0));
        const halo = pow(max(1e-4, float(1.0).sub(d.mul(2.0))), 1.9).mul(0.78);
        const spikeX = exp(abs(p.y).mul(-34.0)).mul(exp(abs(p.x).mul(-4.8))).mul(0.68);
        const spikeY = exp(abs(p.x).mul(-34.0)).mul(exp(abs(p.y).mul(-4.8))).mul(0.68);
        const duvX = p.x.mul(0.7071).add(p.y.mul(0.7071));
        const duvY = p.x.mul(-0.7071).add(p.y.mul(0.7071));
        const diagX = exp(abs(duvY).mul(-46.0)).mul(exp(abs(duvX).mul(-8.0))).mul(0.24);
        const diagY = exp(abs(duvX).mul(-46.0)).mul(exp(abs(duvY).mul(-8.0))).mul(0.24);
        col.assign(mix(aColor, vec3(0.92, 0.97, 1.0), core.mul(0.78)));
        alpha.assign(core.add(halo).add(spikeX).add(spikeY).add(diagX).add(diagY).mul(aAlpha));
      })
      .ElseIf(kind.lessThan(6.5), () => {
        // 6: Red / Orange / Yellow Giant & Supergiant
        const disk = smoothstep(0.32, 0.08, d);
        const limbDark = pow(max(1e-4, float(1.0).sub(min(float(1.0), d.div(0.30)))), 0.55);
        const atmoHalo = pow(max(1e-4, float(1.0).sub(d.mul(2.0))), 1.65).mul(0.58);
        col.assign(mix(aColor, vec3(1.0, 0.85, 0.48), limbDark.mul(0.38)));
        alpha.assign(disk.mul(0.92).add(atmoHalo).mul(aAlpha));
      })
      .ElseIf(kind.lessThan(7.5), () => {
        // 7: White Dwarf
        const pin = exp(d.mul(d).mul(-160.0));
        const halo = exp(d.mul(d).mul(-28.0)).mul(0.38);
        const glintX = exp(abs(p.y).mul(-65.0)).mul(exp(abs(p.x).mul(-7.5))).mul(0.82);
        const glintY = exp(abs(p.x).mul(-65.0)).mul(exp(abs(p.y).mul(-7.5))).mul(0.82);
        col.assign(mix(aColor, vec3(1.0), pin.mul(0.92)));
        alpha.assign(pin.add(halo).add(glintX).add(glintY).mul(aAlpha));
      })
      .Else(() => {
        // 8: Neutron Star / Pulsar
        const core = exp(d.mul(d).mul(-120.0));
        const ruvX = p.x.mul(0.8192).add(p.y.mul(0.5736));
        const ruvY = p.x.mul(-0.5736).add(p.y.mul(0.8192));
        const jet = exp(abs(ruvY).mul(-58.0)).mul(exp(abs(ruvX).mul(-2.8))).mul(0.92);
        const ring = exp(sq(d.sub(0.19).mul(32.0)).negate()).mul(0.38);
        col.assign(mix(aColor, vec3(0.95, 0.98, 1.0), core.mul(0.9).add(jet.mul(0.35))));
        alpha.assign(core.add(jet).add(ring).mul(aAlpha));
      });

    const outA = inDisc.mul(alpha);
    return vec4(col.mul(outA), outA.mul(step(float(0.005), outA)));
  });

  const out = starFn();
  const mat = new MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
  applyScreenSpriteVertexNode(mat, {
    sizeNode: aSize,
    minDist: 14.0,
    sizeScale: 310.0,
    minPx: 1.8,
    maxPx: 64.0,
    pixelRatioU: uPixelRatio,
    viewportSizeU: uViewportSize,
  });
  mat.colorNode = out.rgb;
  mat.opacityNode = out.a;
  return { mat, uPixelRatio, uViewportSize, dispose: () => mat.dispose() };
}

export function createSectorGiantMaterial(
  pixelRatio: number,
  viewportW: number,
  viewportH: number
): SectorSpriteMaterialHandle {
  const uPixelRatio = uniform(pixelRatio);
  const uViewportSize = uniform(new THREE.Vector2(viewportW, viewportH));
  const aColor = attribute('aColor', 'vec3');
  const aSize = attribute('aSize', 'float');
  const aAlpha = attribute('aAlpha', 'float');

  const p = uv().sub(vec2(0.5));
  const d = length(p);
  const inDisc = step(d, float(0.5));
  const core = exp(d.mul(d).mul(-42.0));
  const spikeX = exp(abs(p.y).mul(-32.0)).mul(exp(abs(p.x).mul(-5.2))).mul(0.55);
  const spikeY = exp(abs(p.x).mul(-32.0)).mul(exp(abs(p.y).mul(-5.2))).mul(0.55);
  const intensity = inDisc.mul(core.mul(0.5).add(spikeX).add(spikeY)).mul(aAlpha);
  const col = mix(aColor, vec3(1.0), core.mul(0.65));

  const mat = new MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
  applyScreenSpriteVertexNode(mat, {
    sizeNode: aSize,
    minDist: 14.0,
    sizeScale: 310.0,
    minPx: 1.8,
    maxPx: 64.0,
    pixelRatioU: uPixelRatio,
    viewportSizeU: uViewportSize,
  });
  mat.colorNode = col.mul(intensity);
  mat.opacityNode = intensity.mul(step(float(0.005), intensity));
  return { mat, uPixelRatio, uViewportSize, dispose: () => mat.dispose() };
}

export function createSectorBlackHoleMaterial(
  pixelRatio: number,
  viewportW: number,
  viewportH: number
): SectorSpriteMaterialHandle {
  const uPixelRatio = uniform(pixelRatio);
  const uViewportSize = uniform(new THREE.Vector2(viewportW, viewportH));
  const aColor = attribute('aColor', 'vec3');
  const aSize = attribute('aSize', 'float');
  const aAlpha = attribute('aAlpha', 'float');
  const aTilt = attribute('aTilt', 'float');

  const p = uv().sub(vec2(0.5));
  const d = length(p);
  const inDisc = step(d, float(0.5));
  const ct = cos(aTilt);
  const st = sin(aTilt);
  const rotX = p.x.mul(ct).add(p.y.mul(st));
  const rotY = p.x.mul(st.negate()).add(p.y.mul(ct));

  const diskDist = length(vec2(rotX, rotY.mul(3.2)));
  const diskGlow = exp(sq(diskDist.sub(0.24).mul(11.5)).negate()).mul(0.92);
  const diskOuter = smoothstep(0.49, 0.17, diskDist).mul(0.35);
  const photonRing = exp(sq(d.sub(0.15).mul(38.0)).negate()).mul(1.15);
  const jets = exp(abs(rotX).mul(-44.0)).mul(exp(abs(rotY).mul(-5.2))).mul(0.38);
  const horizon = smoothstep(0.145, 0.12, d);

  const diskCol = mix(vec3(0.62, 0.22, 0.96), aColor, smoothstep(0.42, 0.18, diskDist));
  const ringCol = mix(aColor, vec3(1.0, 0.96, 0.88), 0.72);
  const glowCol = diskCol
    .mul(diskGlow.add(diskOuter))
    .add(ringCol.mul(photonRing))
    .add(vec3(0.75, 0.52, 1.0).mul(jets));

  const glowAlpha = clamp(diskGlow.add(diskOuter).add(photonRing).add(jets).mul(aAlpha), 0.0, 0.96);
  const finalCol = mix(glowCol, vec3(0.0), horizon);
  const finalAlpha = inDisc.mul(max(glowAlpha, horizon.mul(aAlpha)));

  const mat = new MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.NormalBlending,
    side: THREE.DoubleSide,
  });
  applyScreenSpriteVertexNode(mat, {
    sizeNode: aSize,
    minDist: 16.0,
    sizeScale: 340.0,
    minPx: 14.0,
    maxPx: 110.0,
    pixelRatioU: uPixelRatio,
    viewportSizeU: uViewportSize,
  });
  mat.colorNode = finalCol;
  mat.opacityNode = finalAlpha.mul(step(float(0.008), finalAlpha));
  return { mat, uPixelRatio, uViewportSize, dispose: () => mat.dispose() };
}

export function createSectorAdjStarMaterial(
  pixelRatio: number,
  viewportW: number,
  viewportH: number
): SectorSpriteMaterialHandle {
  const uPixelRatio = uniform(pixelRatio);
  const uViewportSize = uniform(new THREE.Vector2(viewportW, viewportH));
  const aColor = attribute('aColor', 'vec3');
  const aSize = attribute('aSize', 'float');
  const aAlpha = attribute('aAlpha', 'float');

  const p = uv().sub(vec2(0.5));
  const d = length(p);
  const inDisc = step(d, float(0.5));
  const core = exp(d.mul(d).mul(-28.0));
  const halo = pow(max(1e-4, float(1.0).sub(d.mul(2.0))), 2.2).mul(0.55);
  const col = mix(aColor, vec3(1.0), core.mul(0.45));
  const alpha = inDisc.mul(core.add(halo)).mul(aAlpha);

  const mat = new MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
  applyScreenSpriteVertexNode(mat, {
    sizeNode: aSize,
    minDist: 20.0,
    sizeScale: 280.0,
    minPx: 1.4,
    maxPx: 24.0,
    pixelRatioU: uPixelRatio,
    viewportSizeU: uViewportSize,
  });
  mat.colorNode = col;
  mat.opacityNode = alpha.mul(step(float(0.004), alpha));
  return { mat, uPixelRatio, uViewportSize, dispose: () => mat.dispose() };
}

export function createSectorPnSpriteMaterial(
  pixelRatio: number,
  viewportW: number,
  viewportH: number
): SectorSpriteMaterialHandle {
  const uPixelRatio = uniform(pixelRatio);
  const uViewportSize = uniform(new THREE.Vector2(viewportW, viewportH));
  const aInnerColor = attribute('aInnerColor', 'vec3');
  const aOuterColor = attribute('aOuterColor', 'vec3');
  const aSize = attribute('aSize', 'float');
  const aMorph = attribute('aMorph', 'float');
  const aAlpha = attribute('aAlpha', 'float');

  const pnFn = Fn(() => {
    const p = uv().sub(vec2(0.5));
    const d = length(p);
    const inDisc = step(d, float(0.5));
    const a = atan2(p.y, p.x);
    const intensity = float(0.0).toVar();
    const colMix = smoothstep(0.10, 0.40, d).toVar();

    If(aMorph.lessThan(0.5), () => {
      const ring = exp(sq(d.sub(0.28).mul(11.0)).negate());
      const inner = smoothstep(0.28, 0.06, d).mul(0.42);
      intensity.assign(ring.mul(0.85).add(inner));
    })
      .ElseIf(aMorph.lessThan(1.5), () => {
        const pinch = abs(sin(a)).mul(0.55).add(0.45);
        const lobeR = d.div(max(float(0.32), pinch));
        const outerLobe = exp(sq(lobeR.sub(0.30).mul(9.5)).negate()).mul(pinch);
        const core = exp(d.mul(d).mul(-42.0)).mul(0.48);
        intensity.assign(outerLobe.mul(0.85).add(core));
        colMix.assign(smoothstep(0.12, 0.42, lobeR));
      })
      .ElseIf(aMorph.lessThan(2.5), () => {
        const r1 = exp(sq(d.sub(0.19).mul(16.0)).negate()).mul(0.72);
        const r2 = exp(sq(d.sub(0.34).mul(13.0)).negate()).mul(0.65);
        const wave = sin(a.mul(6.0)).mul(0.2).add(0.8);
        intensity.assign(r1.add(r2).mul(wave).add(smoothstep(0.19, 0.04, d).mul(0.30)));
      })
      .Else(() => {
        const web = sin(a.mul(7.0).add(d.mul(18.0))).mul(cos(a.mul(5.0).sub(d.mul(14.0)))).mul(0.38).add(0.62);
        const shell = smoothstep(0.49, 0.14, d).mul(web);
        const rim = exp(sq(d.sub(0.33).mul(9.0)).negate()).mul(0.55);
        intensity.assign(shell.mul(0.68).add(rim));
      });

    const col = mix(aInnerColor, aOuterColor, colMix);
    const alpha = inDisc.mul(clamp(intensity.mul(aAlpha).mul(0.68), 0.0, 0.85));
    return vec4(col.mul(alpha), alpha.mul(step(float(0.008), alpha)));
  });

  const out = pnFn();
  const mat = new MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
  applyScreenSpriteVertexNode(mat, {
    sizeNode: aSize,
    minDist: 18.0,
    sizeScale: 340.0,
    minPx: 10.0,
    maxPx: 72.0,
    pixelRatioU: uPixelRatio,
    viewportSizeU: uViewportSize,
  });
  mat.colorNode = out.rgb;
  mat.opacityNode = out.a;
  return { mat, uPixelRatio, uViewportSize, dispose: () => mat.dispose() };
}

export function createSectorColonyIconMaterial(
  pixelRatio: number,
  viewportW: number,
  viewportH: number
): SectorSpriteMaterialHandle {
  const uPixelRatio = uniform(pixelRatio);
  const uViewportSize = uniform(new THREE.Vector2(viewportW, viewportH));
  const aColor = attribute('aColor', 'vec3');
  const aKind = attribute('aKind', 'float');
  const aCount = attribute('aCount', 'float');
  const aAlpha = attribute('aAlpha', 'float');

  const iconFn = Fn(() => {
    // PlaneGeometry UV already has +Y up (no Y flip needed)
    const p = uv().sub(vec2(0.5));
    const d = length(p);
    const inBadge = step(d, float(0.48));
    const fillMask = smoothstep(0.45, 0.41, d);
    const isCap = step(float(0.5), aKind);
    const borderCol = mix(aColor, mix(aColor, vec3(0.99, 0.78, 0.22), 0.55), isCap);
    const borderMask = smoothstep(0.055, 0.02, abs(d.sub(0.40)));

    const col = mix(vec3(0.03, 0.06, 0.13).mul(fillMask), borderCol, borderMask).toVar();
    const alpha = max(fillMask.mul(0.88), borderMask.mul(0.96)).toVar();

    If(aKind.lessThan(0.5), () => {
      // Colony emblem: tilted elliptical station ring + hub + docking wings
      const ruvX = p.x.mul(0.92).add(p.y.mul(0.39));
      const ruvY = p.x.mul(-0.39).add(p.y.mul(0.92));
      const ringDist = abs(length(vec2(ruvX.mul(0.82), ruvY.mul(1.95))).sub(0.21));
      const ring = smoothstep(0.045, 0.015, ringDist);
      const core = smoothstep(0.095, 0.05, d);
      const wingL = smoothstep(0.055, 0.02, length(p.sub(vec2(-0.23, 0.0))));
      const wingR = smoothstep(0.055, 0.02, length(p.sub(vec2(0.23, 0.0))));
      col.assign(mix(col, aColor.mul(1.2).add(vec3(0.18)), ring));
      col.assign(mix(col, vec3(0.93, 0.97, 1.0), core));
      col.assign(mix(col, vec3(0.35, 0.78, 0.98), max(wingL, wingR)));
      alpha.assign(max(alpha, max(ring, max(core, max(wingL, wingR)))));
    }).Else(() => {
      // Capital emblem: 3-point gold imperial crown + empire-colored center gem
      const q = p.add(vec2(0.0, 0.02));
      const baseBar = step(abs(q.x), float(0.22)).mul(smoothstep(0.045, 0.015, abs(q.y.add(0.12))));
      const yGate = step(float(-0.12), q.y).mul(step(q.y, float(0.13)));
      const tilt = clamp(q.y.add(0.12).mul(0.18), -0.05, 0.05);
      const leftSpike = smoothstep(0.065, 0.02, abs(q.x.add(0.18).sub(tilt))).mul(yGate);
      const midSpike = smoothstep(
        0.075,
        0.02,
        abs(q.x).div(max(float(0.25), float(1.15).sub(q.y.add(0.12).mul(3.2))))
      )
        .mul(step(float(-0.12), q.y))
        .mul(step(q.y, float(0.19)));
      const rightSpike = smoothstep(0.065, 0.02, abs(q.x.sub(0.18).add(tilt))).mul(yGate);
      const crown = max(max(baseBar, midSpike), max(leftSpike, rightSpike));
      const gem = smoothstep(0.058, 0.025, length(q.sub(vec2(0.0, -0.02))));
      col.assign(mix(col, vec3(0.99, 0.78, 0.16), crown));
      col.assign(mix(col, aColor.mul(1.25).add(vec3(0.15)), gem));
      alpha.assign(max(alpha, crown));
    });

    // Multi-colony pip in upper-right rim when system has >1 colony
    const pipOn = step(float(1.5), aCount);
    const pipD = length(p.sub(vec2(0.30, 0.28)));
    const pip = smoothstep(0.11, 0.075, pipD).mul(pipOn);
    const pipRing = smoothstep(0.032, 0.01, abs(pipD.sub(0.105))).mul(pipOn);
    col.assign(mix(col, vec3(0.02, 0.05, 0.1), pipRing));
    col.assign(mix(col, vec3(0.22, 0.92, 0.78), pip));
    alpha.assign(max(alpha, max(pip, pipRing)));

    return vec4(col, inBadge.mul(alpha).mul(aAlpha));
  });

  const out = iconFn();
  const baseSize = mix(float(17.0), float(20.0), step(float(0.5), aKind));
  const mat = new MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    depthTest: false,
    side: THREE.DoubleSide,
  });
  applyScreenSpriteVertexNode(mat, {
    sizeNode: baseSize,
    minDist: 25.0,
    sizeScale: 140.0,
    minPx: uPixelRatio.mul(15.0),
    maxPx: uPixelRatio.mul(26.0),
    pixelRatioU: uPixelRatio,
    viewportSizeU: uViewportSize,
    yOffsetPxNode: (pxSize) => pxSize.mul(0.62),
  });
  mat.colorNode = out.rgb;
  mat.opacityNode = out.a;
  return { mat, uPixelRatio, uViewportSize, dispose: () => mat.dispose() };
}

export function createSectorSphereBubbleMaterial(params: {
  baseFill: number;
  rimStrength: number;
  rimPower: number;
}): MeshBasicNodeMaterial {
  const aCenter = attribute('aCenter', 'vec3');
  const aScale = attribute('aScale', 'float');
  const aColor = attribute('aColor', 'vec3');

  const ndv = max(0.0, dot(normalView.normalize(), positionViewDirection.normalize()));
  const rim = pow(max(1e-4, float(1.0).sub(ndv)), params.rimPower).mul(params.rimStrength);
  const alpha = clamp(float(params.baseFill).add(rim), 0.0, 0.78);
  const col = mix(aColor, mix(aColor, vec3(1.0), 0.35), rim);

  const mat = new MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.FrontSide,
  });
  mat.positionNode = positionLocal.mul(aScale).add(aCenter);
  mat.colorNode = col;
  mat.opacityNode = alpha.mul(step(float(0.005), alpha));
  return mat;
}

export function createSectorReticleMaterial(colorHex: string): MeshBasicNodeMaterial {
  const uColor = uniform(new THREE.Color(colorHex));
  const ndv = max(0.0, dot(normalView.normalize(), positionViewDirection.normalize()));
  const rim = pow(max(1e-4, float(1.0).sub(ndv)), 2.1).mul(0.65);
  const mat = new MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.FrontSide,
  });
  mat.colorNode = mix(uColor, vec3(1.0), rim.mul(0.4));
  mat.opacityNode = clamp(rim.add(0.05), 0.0, 0.85);
  return mat;
}
