/**
 * Zook Astro — TSL Orbital Space Station Materials (5 View-Space Star-Lit Shaders)
 *
 * 1:1 TSL replacements for `OrbitalStation3D.tsx`:
 *  1. Hull plating (panel grid, empire livery stripes, circuit conduits, habitat windows)
 *  2. Solar array (sapphire photovoltaic grid, metallic frame, crisp glint)
 *  3. Truss (ribbed gunmetal structural beams)
 *  4. Biodome (geodesic glass ribs + glowing hydroponic emerald interior)
 *  5. Field aura (additive Fresnel energy shield shell)
 */

import * as THREE from 'three';
import { MeshBasicNodeMaterial } from 'three/webgpu';
import {
  Fn,
  If,
  uniform,
  uv,
  float,
  vec2,
  vec3,
  vec4,
  mix,
  clamp,
  smoothstep,
  step,
  pow,
  sin,
  dot,
  max,
  floor,
  fract,
  normalize,
  normalView,
  positionViewDirection,
} from 'three/tsl';
import type UniformNode from 'three/src/nodes/core/UniformNode.js';
import { tslHash21 } from './tslNoise';

export interface TSLStationHullOptions {
  baseColorHex: string;
  trimColorHex: string;
  panelScale?: [number, number];
  stripeMask?: boolean;
  hasWindows?: boolean;
  windowDensity?: number;
  conduitGlow?: number;
  fresnelBoost?: number;
  lightDirUniform?: UniformNode<THREE.Vector3>;
}

const DEFAULT_LIGHT = () => new THREE.Vector3(0.65, 0.35, 0.65).normalize();

/**
 * 1. Brushed titanium station hull with procedural panel seams, livery stripe,
 * optional circuit conduits, and illuminated habitat viewport windows.
 */
export function createTSLStationHullMaterial(options: TSLStationHullOptions) {
  const uBaseColor = uniform(new THREE.Color(options.baseColorHex));
  const uTrimColor = uniform(new THREE.Color(options.trimColorHex));
  const uLightDir = options.lightDirUniform ?? uniform(DEFAULT_LIGHT());
  const uPanelScale = uniform(
    new THREE.Vector2(options.panelScale?.[0] ?? 8, options.panelScale?.[1] ?? 6)
  );
  const uStripeMask = uniform(options.stripeMask !== false ? 1.0 : 0.0);
  const uHasWindows = uniform(options.hasWindows ? 1.0 : 0.0);
  const uWindowDensity = uniform(options.windowDensity ?? 0.45);
  const uConduitGlow = uniform(options.conduitGlow ?? 0.0);
  const uFresnelBoost = uniform(options.fresnelBoost ?? 0.0);

  const material = new MeshBasicNodeMaterial({ side: THREE.DoubleSide });

  material.colorNode = Fn(() => {
    const N = normalize(normalView);
    const V = normalize(positionViewDirection);
    const L = normalize(uLightDir);
    const H = normalize(L.add(V));
    const pUv = uv();

    const g = pUv.mul(uPanelScale);
    const cell = floor(g);
    const f = fract(g);
    const seamX = smoothstep(0.0, 0.055, f.x).mul(smoothstep(0.0, 0.055, float(1.0).sub(f.x)));
    const seamY = smoothstep(0.0, 0.065, f.y).mul(smoothstep(0.0, 0.065, float(1.0).sub(f.y)));
    const seamMask = seamX.mul(seamY);
    const seam = mix(0.68, 1.0, seamMask);
    const tileTone = float(0.9).add(tslHash21(cell).mul(0.16));

    const albedo = uBaseColor.mul(tileTone).mul(seam).toVar();

    If(uStripeMask.greaterThan(0.5), () => {
      const stripe = smoothstep(0.42, 0.45, f.y).mul(
        float(1.0).sub(smoothstep(0.55, 0.58, f.y))
      );
      const centerBand = smoothstep(0.4, 0.44, pUv.y).mul(
        float(1.0).sub(smoothstep(0.56, 0.6, pUv.y))
      );
      albedo.assign(
        mix(
          albedo,
          mix(uBaseColor, uTrimColor, 0.82).mul(seam),
          max(stripe.mul(0.45), centerBand.mul(0.85))
        )
      );
    });

    const ndl = max(float(0.0), dot(N, L));
    const spec = pow(max(float(0.0), dot(N, H)), 42.0).mul(float(0.48).add(seam.mul(0.25)));
    const rim = pow(float(1.0).sub(max(float(0.0), dot(N, V))), 3.0);
    const ambient = vec3(0.07, 0.095, 0.14);
    const rimTint = mix(
      vec3(0.32, 0.48, 0.68),
      mix(uTrimColor, vec3(0.75, 0.94, 1.0), 0.55),
      uFresnelBoost.mul(0.7)
    );
    const lit = albedo
      .mul(ambient.add(ndl.mul(1.18)))
      .add(vec3(0.86, 0.93, 1.0).mul(spec))
      .add(rimTint.mul(rim).mul(float(0.2).add(uFresnelBoost.mul(0.55))))
      .toVar();

    If(uConduitGlow.greaterThan(0.05), () => {
      const seamLine = float(1.0).sub(seamMask);
      const circuitGate = step(0.46, tslHash21(cell.add(vec2(9.1, 14.3))));
      const conduitCol = mix(uTrimColor, vec3(0.78, 0.95, 1.0), 0.58);
      lit.addAssign(conduitCol.mul(seamLine).mul(circuitGate).mul(uConduitGlow).mul(0.62));
    });

    If(uHasWindows.greaterThan(0.5), () => {
      const wg = pUv.mul(vec2(uPanelScale.x.mul(3.0), 6.0));
      const wCell = floor(wg);
      const wf = fract(wg);
      const rowMask = smoothstep(0.36, 0.42, pUv.y).mul(
        float(1.0).sub(smoothstep(0.58, 0.64, pUv.y))
      );
      const winBox = step(0.28, wf.x)
        .mul(step(wf.x, 0.72))
        .mul(step(0.34, wf.y))
        .mul(step(wf.y, 0.68));
      const winThreshold = clamp(float(1.0).sub(uWindowDensity), 0.04, 0.9);
      const winOn = step(winThreshold, tslHash21(wCell.add(vec2(17.1, 3.7))));
      const win = winBox.mul(winOn).mul(rowMask);
      const winCol = mix(
        vec3(1.0, 0.88, 0.62),
        vec3(0.55, 0.9, 1.0),
        tslHash21(wCell.add(vec2(4.2, 9.8)))
      );
      const nightBoost = mix(1.25, 0.45, ndl);
      lit.addAssign(winCol.mul(win).mul(nightBoost).mul(float(0.72).add(uWindowDensity.mul(0.42))));
    });

    return lit;
  })();

  return {
    material,
    uniforms: {
      baseColor: uBaseColor,
      trimColor: uTrimColor,
      lightDir: uLightDir,
      windowDensity: uWindowDensity,
      conduitGlow: uConduitGlow,
      fresnelBoost: uFresnelBoost,
    },
    dispose: () => material.dispose(),
  };
}

/**
 * 2. Sapphire photovoltaic solar array panel material (`SOLAR_FRAG`).
 */
export function createTSLStationSolarMaterial(lightDirUniform?: UniformNode<THREE.Vector3>) {
  const uLightDir = lightDirUniform ?? uniform(DEFAULT_LIGHT());
  const material = new MeshBasicNodeMaterial({ side: THREE.DoubleSide });

  material.colorNode = Fn(() => {
    const rawN = normalize(normalView);
    const V = normalize(positionViewDirection);
    const N = dot(rawN, V).lessThan(0.0).select(rawN.negate(), rawN);
    const L = normalize(uLightDir);
    const H = normalize(L.add(V));
    const pUv = uv();

    const f = fract(pUv.mul(vec2(12.0, 4.0)));
    const borderX = smoothstep(0.0, 0.05, f.x).mul(smoothstep(0.0, 0.05, float(1.0).sub(f.x)));
    const borderY = smoothstep(0.0, 0.07, f.y).mul(smoothstep(0.0, 0.07, float(1.0).sub(f.y)));
    const cellMask = borderX.mul(borderY);

    const subX = step(0.08, fract(f.x.mul(4.0)));
    const frame = step(0.03, pUv.x)
      .mul(step(pUv.x, 0.97))
      .mul(step(0.06, pUv.y))
      .mul(step(pUv.y, 0.94));

    const deepCell = vec3(0.035, 0.095, 0.24);
    const brightCell = vec3(0.09, 0.22, 0.48);
    const gridCol = vec3(0.62, 0.72, 0.85);
    const cellBase = mix(gridCol, mix(deepCell, brightCell, subX.mul(0.45).add(0.35)), cellMask);
    const base = mix(vec3(0.2, 0.26, 0.36), cellBase, frame);

    const ndl = max(float(0.0), dot(N, L));
    const spec = pow(max(float(0.0), dot(N, H)), 64.0).mul(1.15);
    const rim = vec3(0.25, 0.58, 0.95)
      .mul(pow(float(1.0).sub(max(float(0.0), dot(N, V))), 2.8))
      .mul(0.25);

    return base
      .mul(vec3(0.08, 0.11, 0.17).add(ndl.mul(1.15)))
      .add(vec3(0.72, 0.9, 1.0).mul(spec))
      .add(rim);
  })();

  return {
    material,
    uniforms: { lightDir: uLightDir },
    dispose: () => material.dispose(),
  };
}

/**
 * 3. Ribbed gunmetal structural truss material (`TRUSS_FRAG`).
 */
export function createTSLStationTrussMaterial(lightDirUniform?: UniformNode<THREE.Vector3>) {
  const uLightDir = lightDirUniform ?? uniform(DEFAULT_LIGHT());
  const material = new MeshBasicNodeMaterial({ side: THREE.DoubleSide });

  material.colorNode = Fn(() => {
    const N = normalize(normalView);
    const V = normalize(positionViewDirection);
    const L = normalize(uLightDir);
    const H = normalize(L.add(V));

    const ribs = float(0.84).add(sin(uv().y.mul(42.0)).mul(0.16));
    const base = vec3(0.2, 0.25, 0.33).mul(ribs);
    const ndl = max(float(0.0), dot(N, L));
    const spec = pow(max(float(0.0), dot(N, H)), 28.0).mul(0.42);
    const rim = pow(float(1.0).sub(max(float(0.0), dot(N, V))), 3.0).mul(0.18);

    return base
      .mul(vec3(0.09, 0.11, 0.15).add(ndl.mul(1.05)))
      .add(vec3(0.75, 0.84, 0.95).mul(spec))
      .add(vec3(0.35, 0.46, 0.62).mul(rim));
  })();

  return {
    material,
    uniforms: { lightDir: uLightDir },
    dispose: () => material.dispose(),
  };
}

/**
 * 4. Geodesic hydroponic biodome glazing material (`BIODOME_FRAG`).
 */
export function createTSLStationBiodomeMaterial(lightDirUniform?: UniformNode<THREE.Vector3>) {
  const uLightDir = lightDirUniform ?? uniform(DEFAULT_LIGHT());
  const material = new MeshBasicNodeMaterial();

  material.colorNode = Fn(() => {
    const N = normalize(normalView);
    const V = normalize(positionViewDirection);
    const L = normalize(uLightDir);
    const H = normalize(L.add(V));
    const pUv = uv();

    const f = fract(pUv.mul(vec2(12.0, 6.0)));
    const ribU = smoothstep(0.0, 0.08, f.x).mul(smoothstep(0.0, 0.08, float(1.0).sub(f.x)));
    const ribV = smoothstep(0.0, 0.1, f.y).mul(smoothstep(0.0, 0.1, float(1.0).sub(f.y)));
    const glassPane = ribU.mul(ribV);

    const ndl = max(float(0.0), dot(N, L));
    const ndv = max(float(0.0), dot(N, V));
    const foliage = mix(
      vec3(0.08, 0.38, 0.18),
      vec3(0.28, 0.78, 0.42),
      float(0.35).add(pUv.y.mul(0.65))
    );
    const growGlow = vec3(0.55, 0.95, 0.62).mul(mix(0.65, 0.25, ndl));
    const glass = foliage.mul(float(0.35).add(ndl.mul(0.95))).add(growGlow.mul(0.55));
    const frame = vec3(0.68, 0.74, 0.82).mul(float(0.18).add(ndl.mul(1.05)));

    const baseCol = mix(frame, glass, glassPane);
    const spec = pow(max(float(0.0), dot(N, H)), 56.0).mul(1.05).mul(glassPane);
    const fresnel = pow(float(1.0).sub(ndv), 2.8).mul(0.48);

    return baseCol.add(vec3(0.8, 0.96, 1.0).mul(spec.add(fresnel.mul(0.45))));
  })();

  return {
    material,
    uniforms: { lightDir: uLightDir },
    dispose: () => material.dispose(),
  };
}

/**
 * 5. Additive Fresnel energy-shield field aura material (`FIELD_AURA_FRAG`).
 */
export function createTSLStationAuraMaterial(colorHex: string) {
  const uColor = uniform(new THREE.Color(colorHex));

  const material = new MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });

  material.colorNode = Fn(() => {
    const ndv = max(float(0.0), dot(normalize(normalView), normalize(positionViewDirection)));
    const rim = pow(float(1.0).sub(ndv), 2.6);
    const alpha = clamp(rim.mul(0.34).add(0.03), 0.0, 0.42);
    const col = mix(uColor, vec3(0.84, 0.96, 1.0), rim.mul(0.48));
    return vec4(col, alpha);
  })();

  return {
    material,
    uniforms: { color: uColor },
    dispose: () => material.dispose(),
  };
}

export interface TSLStationMaterialSetOptions {
  empireColorHex: string;
  hullBaseHex: string;
  ringBaseHex: string;
  windowDensity: number;
  conduitGlow: number;
  fresnelBoost: number;
}

/**
 * Convenience factory creating all 5 orbital station TSL materials (hull, ringHull,
 * solar, truss, biodome, aura) sharing a single `lightDir` uniform node.
 */
export function createTSLStationMaterialSet(options: TSLStationMaterialSetOptions) {
  const sharedLightDir = uniform(DEFAULT_LIGHT());

  const hull = createTSLStationHullMaterial({
    baseColorHex: options.hullBaseHex,
    trimColorHex: options.empireColorHex,
    panelScale: [8, 6],
    stripeMask: true,
    hasWindows: false,
    windowDensity: options.windowDensity,
    conduitGlow: options.conduitGlow,
    fresnelBoost: options.fresnelBoost,
    lightDirUniform: sharedLightDir,
  });

  const ringHull = createTSLStationHullMaterial({
    baseColorHex: options.ringBaseHex,
    trimColorHex: options.empireColorHex,
    panelScale: [22, 4],
    stripeMask: true,
    hasWindows: true,
    windowDensity: options.windowDensity,
    conduitGlow: options.conduitGlow,
    fresnelBoost: options.fresnelBoost,
    lightDirUniform: sharedLightDir,
  });

  const solar = createTSLStationSolarMaterial(sharedLightDir);
  const truss = createTSLStationTrussMaterial(sharedLightDir);
  const biodome = createTSLStationBiodomeMaterial(sharedLightDir);
  const aura = createTSLStationAuraMaterial(options.empireColorHex);

  return {
    hullMat: hull.material,
    ringHullMat: ringHull.material,
    solarMat: solar.material,
    trussMat: truss.material,
    biodomeMat: biodome.material,
    auraMat: aura.material,
    lightDirUniform: sharedLightDir,
    updateLightDir: (dir: THREE.Vector3) => {
      sharedLightDir.value.copy(dir).normalize();
    },
    dispose: () => {
      hull.dispose();
      ringHull.dispose();
      solar.dispose();
      truss.dispose();
      biodome.dispose();
      aura.dispose();
    },
  };
}
