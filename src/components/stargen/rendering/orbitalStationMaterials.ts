/**
 * Zook Astro — WebGPU / TSL NodeMaterial Builders for 3D Orbital Stations
 *
 * Pure rendering module (`three/webgpu` + `three/tsl`) for brushed titanium
 * hull plating, empire livery stripes, illuminated windows, solar arrays,
 * gunmetal trusses, geodesic biodomes, and station field auras.
 */

import * as THREE from 'three';
import { MeshBasicNodeMaterial } from 'three/webgpu';
import {
  clamp,
  dot,
  float,
  floor,
  fract,
  max,
  mix,
  normalView,
  positionViewDirection,
  pow,
  sin,
  smoothstep,
  step,
  uniform,
  uv,
  vec2,
  vec3,
} from 'three/tsl';
import { tslHash21 } from '../../../core/rendering/tslNoise';

export function createStationHullNodeMaterial(params: {
  baseHex: string;
  trimHex: string;
  lightDir: THREE.Vector3;
  lightColor: THREE.Color;
  panelX: number;
  panelY: number;
  stripe: boolean;
  windows: boolean;
  windowDensity: number;
  conduitGlow: number;
  fresnelBoost: number;
}) {
  const uBaseColor = uniform(new THREE.Color(params.baseHex));
  const uTrimColor = uniform(new THREE.Color(params.trimHex));
  const uLightDir = uniform(params.lightDir.clone());
  const uLightColor = uniform(params.lightColor.clone());
  const uPanelScale = uniform(new THREE.Vector2(params.panelX, params.panelY));
  const uWindowDensity = uniform(params.windowDensity);
  const uConduitGlow = uniform(params.conduitGlow);
  const uFresnelBoost = uniform(params.fresnelBoost);

  const N = normalView.normalize();
  const V = positionViewDirection.normalize();
  const L = uLightDir.normalize();
  const H = L.add(V).normalize();
  const vUv = uv();

  const g = vUv.mul(uPanelScale);
  const cell = floor(g);
  const f = fract(g);
  const seamX = smoothstep(0.0, 0.055, f.x).mul(smoothstep(0.0, 0.055, float(1.0).sub(f.x)));
  const seamY = smoothstep(0.0, 0.065, f.y).mul(smoothstep(0.0, 0.065, float(1.0).sub(f.y)));
  const seam = mix(float(0.68), float(1.0), seamX.mul(seamY));
  const tileTone = tslHash21(cell).mul(0.16).add(0.90);

  const albedo0 = uBaseColor.mul(tileTone).mul(seam);
  const albedo = params.stripe
    ? (() => {
        const stripe = smoothstep(0.42, 0.45, f.y).mul(float(1.0).sub(smoothstep(0.55, 0.58, f.y)));
        const centerBand = smoothstep(0.40, 0.44, vUv.y).mul(float(1.0).sub(smoothstep(0.56, 0.60, vUv.y)));
        return mix(albedo0, mix(uBaseColor, uTrimColor, 0.82).mul(seam), max(stripe.mul(0.45), centerBand.mul(0.85)));
      })()
    : albedo0;

  const ndl = max(0.0, dot(N, L));
  const spec = pow(max(1e-4, dot(N, H)), 42.0).mul(seam.mul(0.25).add(0.48));
  const rim = pow(max(1e-4, float(1.0).sub(max(0.0, dot(N, V)))), 3.0);
  const sunLight = mix(vec3(1.0), uLightColor, 0.85);
  const ambient = vec3(0.07, 0.095, 0.14).mul(mix(vec3(1.0), uLightColor, 0.35));
  const rimTint = mix(vec3(0.32, 0.48, 0.68), mix(uTrimColor, vec3(0.75, 0.94, 1.0), 0.55), uFresnelBoost.mul(0.7));
  const lit0 = albedo
    .mul(ambient.add(sunLight.mul(ndl.mul(1.2))))
    .add(mix(vec3(0.86, 0.93, 1.0), sunLight, 0.80).mul(spec))
    .add(rimTint.mul(rim).mul(uFresnelBoost.mul(0.55).add(0.20)));

  const lit1 =
    params.conduitGlow > 0.05
      ? (() => {
          const seamLine = float(1.0).sub(seamX.mul(seamY));
          const circuitGate = step(float(0.46), tslHash21(cell.add(vec2(9.1, 14.3))));
          const conduitCol = mix(uTrimColor, vec3(0.78, 0.95, 1.0), 0.58);
          return lit0.add(conduitCol.mul(seamLine.mul(circuitGate).mul(uConduitGlow).mul(0.62)));
        })()
      : lit0;

  const lit = params.windows
    ? (() => {
        const wg = vUv.mul(vec2(uPanelScale.x.mul(3.0), 6.0));
        const wCell = floor(wg);
        const wf = fract(wg);
        const rowMask = smoothstep(0.36, 0.42, vUv.y).mul(float(1.0).sub(smoothstep(0.58, 0.64, vUv.y)));
        const winBox = step(float(0.28), wf.x).mul(step(wf.x, float(0.72))).mul(step(float(0.34), wf.y)).mul(step(wf.y, float(0.68)));
        const winOn = step(clamp(float(1.0).sub(uWindowDensity), 0.04, 0.90), tslHash21(wCell.add(vec2(17.1, 3.7))));
        const winCol = mix(vec3(1.0, 0.88, 0.62), vec3(0.55, 0.90, 1.0), tslHash21(wCell.add(vec2(4.2, 9.8))));
        const nightBoost = mix(float(1.25), float(0.45), ndl);
        return lit1.add(winCol.mul(winBox.mul(winOn).mul(rowMask).mul(nightBoost).mul(uWindowDensity.mul(0.42).add(0.72))));
      })()
    : lit1;

  const mat = new MeshBasicNodeMaterial({ side: THREE.DoubleSide });
  mat.colorNode = lit;
  return { mat, uLightDir };
}

export function createStationSolarNodeMaterial(lightDir: THREE.Vector3, lightColor: THREE.Color) {
  const uLightDir = uniform(lightDir.clone());
  const uLightColor = uniform(lightColor.clone());
  const Nraw = normalView.normalize();
  const V = positionViewDirection.normalize();
  const N = mix(Nraw.negate(), Nraw, step(float(0.0), dot(Nraw, V)));
  const L = uLightDir.normalize();
  const H = L.add(V).normalize();
  const vUv = uv();

  const f = fract(vUv.mul(vec2(12.0, 4.0)));
  const cellMask = smoothstep(0.0, 0.05, f.x)
    .mul(smoothstep(0.0, 0.05, float(1.0).sub(f.x)))
    .mul(smoothstep(0.0, 0.07, f.y))
    .mul(smoothstep(0.0, 0.07, float(1.0).sub(f.y)));
  const subX = step(float(0.08), fract(f.x.mul(4.0)));
  const frame = step(float(0.03), vUv.x).mul(step(vUv.x, float(0.97))).mul(step(float(0.06), vUv.y)).mul(step(vUv.y, float(0.94)));
  const cellCol = mix(vec3(0.035, 0.095, 0.24), vec3(0.09, 0.22, 0.48), subX.mul(0.45).add(0.35));
  const base = mix(vec3(0.20, 0.26, 0.36), mix(vec3(0.62, 0.72, 0.85), cellCol, cellMask), frame);

  const ndl = max(0.0, dot(N, L));
  const spec = pow(max(1e-4, dot(N, H)), 64.0).mul(1.15);
  const rim = vec3(0.25, 0.58, 0.95).mul(pow(max(1e-4, float(1.0).sub(max(0.0, dot(N, V)))), 2.8).mul(0.25));
  const sunLight = mix(vec3(1.0), uLightColor, 0.85);

  const mat = new MeshBasicNodeMaterial({ side: THREE.DoubleSide });
  mat.colorNode = base
    .mul(vec3(0.08, 0.11, 0.17).mul(mix(vec3(1.0), uLightColor, 0.30)).add(sunLight.mul(ndl.mul(1.18))))
    .add(mix(vec3(0.72, 0.90, 1.0), sunLight, 0.75).mul(spec))
    .add(rim);
  return { mat, uLightDir };
}

export function createStationTrussNodeMaterial(lightDir: THREE.Vector3, lightColor: THREE.Color) {
  const uLightDir = uniform(lightDir.clone());
  const uLightColor = uniform(lightColor.clone());
  const N = normalView.normalize();
  const V = positionViewDirection.normalize();
  const L = uLightDir.normalize();
  const H = L.add(V).normalize();
  const ribs = sin(uv().y.mul(42.0)).mul(0.16).add(0.84);
  const base = vec3(0.20, 0.25, 0.33).mul(ribs);
  const ndl = max(0.0, dot(N, L));
  const spec = pow(max(1e-4, dot(N, H)), 28.0).mul(0.42);
  const rim = pow(max(1e-4, float(1.0).sub(max(0.0, dot(N, V)))), 3.0).mul(0.18);
  const sunLight = mix(vec3(1.0), uLightColor, 0.85);

  const mat = new MeshBasicNodeMaterial({ side: THREE.DoubleSide });
  mat.colorNode = base
    .mul(vec3(0.09, 0.11, 0.15).mul(mix(vec3(1.0), uLightColor, 0.30)).add(sunLight.mul(ndl.mul(1.08))))
    .add(mix(vec3(0.75, 0.84, 0.95), sunLight, 0.80).mul(spec))
    .add(vec3(0.35, 0.46, 0.62).mul(rim));
  return { mat, uLightDir };
}

export function createStationBiodomeNodeMaterial(lightDir: THREE.Vector3, lightColor: THREE.Color) {
  const uLightDir = uniform(lightDir.clone());
  const uLightColor = uniform(lightColor.clone());
  const N = normalView.normalize();
  const V = positionViewDirection.normalize();
  const L = uLightDir.normalize();
  const H = L.add(V).normalize();
  const vUv = uv();

  const f = fract(vUv.mul(vec2(12.0, 6.0)));
  const glassPane = smoothstep(0.0, 0.08, f.x)
    .mul(smoothstep(0.0, 0.08, float(1.0).sub(f.x)))
    .mul(smoothstep(0.0, 0.10, f.y))
    .mul(smoothstep(0.0, 0.10, float(1.0).sub(f.y)));
  const ndl = max(0.0, dot(N, L));
  const ndv = max(0.0, dot(N, V));
  const foliage = mix(vec3(0.08, 0.38, 0.18), vec3(0.28, 0.78, 0.42), vUv.y.mul(0.65).add(0.35));
  const growGlow = vec3(0.55, 0.95, 0.62).mul(mix(float(0.65), float(0.25), ndl));
  const sunLight = mix(vec3(1.0), uLightColor, 0.82);
  const glass = foliage.mul(sunLight.mul(ndl.mul(0.95)).add(0.35)).add(growGlow.mul(0.55));
  const frame = vec3(0.68, 0.74, 0.82).mul(mix(vec3(1.0), uLightColor, 0.30).mul(0.18).add(sunLight.mul(ndl.mul(1.08))));
  const spec = pow(max(1e-4, dot(N, H)), 56.0).mul(1.05).mul(glassPane);
  const fresnel = pow(max(1e-4, float(1.0).sub(ndv)), 2.8).mul(0.48);

  const mat = new MeshBasicNodeMaterial();
  mat.colorNode = mix(frame, glass, glassPane).add(mix(vec3(0.80, 0.96, 1.0), sunLight, 0.75).mul(spec.add(fresnel.mul(0.45))));
  return { mat, uLightDir };
}

export function createStationAuraNodeMaterial(colorHex: string) {
  const uColor = uniform(new THREE.Color(colorHex));
  const ndv = max(0.0, dot(normalView.normalize(), positionViewDirection.normalize()));
  const rim = pow(max(1e-4, float(1.0).sub(ndv)), 2.6);
  const alpha = clamp(rim.mul(0.34).add(0.03), 0.0, 0.42);
  const mat = new MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  mat.colorNode = mix(uColor, vec3(0.84, 0.96, 1.0), rim.mul(0.48)).mul(alpha);
  mat.opacityNode = alpha;
  return mat;
}
