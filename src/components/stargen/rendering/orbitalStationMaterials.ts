/**
 * Zook Astro — WebGL2 GLSL ShaderMaterial Builders for 3D Orbital Stations & Ships
 *
 * Pure rendering module (`three` WebGL2 `ShaderMaterial` with shared GLSL strings
 * so Three.js shares compiled GPU programs across all stations and naval fleets).
 * Preserves the exact factory names and `{ mat, uLightDir, uPulseTime }` contracts.
 */

import * as THREE from 'three';

const STATION_COMMON_VERT = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vNormalView;
  varying vec3 vViewPos;
  varying vec3 vLocalPos;
  void main() {
    vUv = uv;
    vLocalPos = position;
    vNormalView = normalize(normalMatrix * normal);
    vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
    vViewPos = -mvPos.xyz;
    gl_Position = projectionMatrix * mvPos;
  }
`;

const GLSL_NOISE = /* glsl */ `
  float hash21(vec2 p) {
    p = fract(p * vec2(234.34, 435.345));
    p += dot(p, p + 34.23);
    return fract(p.x * p.y);
  }
  float hash31(vec3 p) {
    return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453123);
  }
  float vnoise3(vec3 p) {
    vec3 i = floor(p);
    vec3 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float n000 = hash31(i);
    float n100 = hash31(i + vec3(1.0, 0.0, 0.0));
    float n010 = hash31(i + vec3(0.0, 1.0, 0.0));
    float n110 = hash31(i + vec3(1.0, 1.0, 0.0));
    float n001 = hash31(i + vec3(0.0, 0.0, 1.0));
    float n101 = hash31(i + vec3(1.0, 0.0, 1.0));
    float n011 = hash31(i + vec3(0.0, 1.0, 1.0));
    float n111 = hash31(i + vec3(1.0, 1.0, 1.0));
    float nx00 = mix(n000, n100, f.x);
    float nx10 = mix(n010, n110, f.x);
    float nx01 = mix(n001, n101, f.x);
    float nx11 = mix(n011, n111, f.x);
    return mix(mix(nx00, nx10, f.y), mix(nx01, nx11, f.y), f.z);
  }
  float fbm3(vec3 p, int octs) {
    float sum = 0.0;
    float amp = 0.5;
    float norm = 0.0;
    for (int i = 0; i < 4; i++) {
      if (i >= octs) break;
      sum += vnoise3(p) * amp;
      norm += amp;
      p *= 2.03;
      amp *= 0.5;
    }
    return clamp(sum / max(0.001, norm), 0.0, 1.0);
  }
`;

const HULL_FRAG = /* glsl */ `
  uniform vec3 uBaseColor;
  uniform vec3 uTrimColor;
  uniform vec3 uLightDir;
  uniform vec3 uLightColor;
  uniform vec2 uPanelScale;
  uniform float uWindowDensity;
  uniform float uConduitGlow;
  uniform float uFresnelBoost;
  uniform float uHasStripe;
  uniform float uHasWindows;
  varying vec2 vUv;
  varying vec3 vNormalView;
  varying vec3 vViewPos;
  ${GLSL_NOISE}
  void main() {
    vec3 N = normalize(vNormalView);
    vec3 V = normalize(vViewPos);
    vec3 L = normalize(uLightDir);
    vec3 H = normalize(L + V);

    vec2 g = vUv * uPanelScale;
    vec2 cell = floor(g);
    vec2 f = fract(g);
    float seamX = smoothstep(0.0, 0.055, f.x) * smoothstep(0.0, 0.055, 1.0 - f.x);
    float seamY = smoothstep(0.0, 0.065, f.y) * smoothstep(0.0, 0.065, 1.0 - f.y);
    float seam = mix(0.68, 1.0, seamX * seamY);
    float tileTone = hash21(cell) * 0.16 + 0.90;

    vec3 albedo = uBaseColor * tileTone * seam;
    if (uHasStripe > 0.5) {
      float stripe = smoothstep(0.42, 0.45, f.y) * (1.0 - smoothstep(0.55, 0.58, f.y));
      float centerBand = smoothstep(0.40, 0.44, vUv.y) * (1.0 - smoothstep(0.56, 0.60, vUv.y));
      albedo = mix(albedo, mix(uBaseColor, uTrimColor, 0.82) * seam, max(stripe * 0.45, centerBand * 0.85));
    }

    float ndl = max(0.0, dot(N, L));
    float spec = pow(max(1e-4, dot(N, H)), 42.0) * (seam * 0.25 + 0.48);
    float rim = pow(max(1e-4, 1.0 - max(0.0, dot(N, V))), 3.0);
    vec3 sunLight = mix(vec3(1.0), uLightColor, 0.85);
    vec3 ambient = vec3(0.14, 0.17, 0.23) * mix(vec3(1.0), uLightColor, 0.35);
    vec3 rimTint = mix(vec3(0.32, 0.48, 0.68), mix(uTrimColor, vec3(0.75, 0.94, 1.0), 0.55), uFresnelBoost * 0.7);
    vec3 lit = albedo * (ambient + sunLight * ndl * 1.12)
             + mix(vec3(0.86, 0.93, 1.0), sunLight, 0.80) * spec
             + rimTint * rim * (uFresnelBoost * 0.55 + 0.20);

    if (uConduitGlow > 0.05) {
      float seamLine = 1.0 - seamX * seamY;
      float circuitGate = step(0.46, hash21(cell + vec2(9.1, 14.3)));
      vec3 conduitCol = mix(uTrimColor, vec3(0.78, 0.95, 1.0), 0.58);
      lit += conduitCol * seamLine * circuitGate * uConduitGlow * 0.62;
    }

    if (uHasWindows > 0.5) {
      vec2 wg = vUv * vec2(uPanelScale.x * 3.0, 6.0);
      vec2 wCell = floor(wg);
      vec2 wf = fract(wg);
      float rowMask = smoothstep(0.36, 0.42, vUv.y) * (1.0 - smoothstep(0.58, 0.64, vUv.y));
      float winBox = step(0.28, wf.x) * step(wf.x, 0.72) * step(0.34, wf.y) * step(wf.y, 0.68);
      float winOn = step(clamp(1.0 - uWindowDensity, 0.04, 0.90), hash21(wCell + vec2(17.1, 3.7)));
      vec3 winCol = mix(vec3(1.0, 0.88, 0.62), vec3(0.55, 0.90, 1.0), hash21(wCell + vec2(4.2, 9.8)));
      float nightBoost = mix(1.25, 0.45, ndl);
      lit += winCol * winBox * winOn * rowMask * nightBoost * (uWindowDensity * 0.42 + 0.72);
    }

    gl_FragColor = vec4(lit, 1.0);
  }
`;

const SOLAR_FRAG = /* glsl */ `
  uniform vec3 uLightDir;
  uniform vec3 uLightColor;
  varying vec2 vUv;
  varying vec3 vNormalView;
  varying vec3 vViewPos;
  void main() {
    vec3 Nraw = normalize(vNormalView);
    vec3 V = normalize(vViewPos);
    vec3 N = dot(Nraw, V) >= 0.0 ? Nraw : -Nraw;
    vec3 L = normalize(uLightDir);
    vec3 H = normalize(L + V);

    vec2 f = fract(vUv * vec2(12.0, 4.0));
    float cellMask = smoothstep(0.0, 0.05, f.x) * smoothstep(0.0, 0.05, 1.0 - f.x)
                   * smoothstep(0.0, 0.07, f.y) * smoothstep(0.0, 0.07, 1.0 - f.y);
    float subX = step(0.08, fract(f.x * 4.0));
    float frame = step(0.03, vUv.x) * step(vUv.x, 0.97) * step(0.06, vUv.y) * step(vUv.y, 0.94);
    vec3 cellCol = mix(vec3(0.04, 0.11, 0.28), vec3(0.11, 0.26, 0.54), subX * 0.45 + 0.35);
    vec3 base = mix(vec3(0.22, 0.28, 0.38), mix(vec3(0.62, 0.72, 0.85), cellCol, cellMask), frame);

    float ndl = max(0.0, dot(N, L));
    float spec = pow(max(1e-4, dot(N, H)), 64.0) * 1.10;
    vec3 rim = vec3(0.25, 0.58, 0.95) * pow(max(1e-4, 1.0 - max(0.0, dot(N, V))), 2.8) * 0.25;
    vec3 sunLight = mix(vec3(1.0), uLightColor, 0.85);
    vec3 ambient = vec3(0.14, 0.17, 0.23) * mix(vec3(1.0), uLightColor, 0.30);
    vec3 lit = base * (ambient + sunLight * ndl * 1.08) + mix(vec3(0.72, 0.90, 1.0), sunLight, 0.75) * spec + rim;
    gl_FragColor = vec4(lit, 1.0);
  }
`;

const TRUSS_FRAG = /* glsl */ `
  uniform vec3 uLightDir;
  uniform vec3 uLightColor;
  varying vec2 vUv;
  varying vec3 vNormalView;
  varying vec3 vViewPos;
  void main() {
    vec3 N = normalize(vNormalView);
    vec3 V = normalize(vViewPos);
    vec3 L = normalize(uLightDir);
    vec3 H = normalize(L + V);
    float ribs = sin(vUv.y * 42.0) * 0.16 + 0.84;
    vec3 base = vec3(0.22, 0.27, 0.35) * ribs;
    float ndl = max(0.0, dot(N, L));
    float spec = pow(max(1e-4, dot(N, H)), 28.0) * 0.42;
    float rim = pow(max(1e-4, 1.0 - max(0.0, dot(N, V))), 3.0) * 0.18;
    vec3 sunLight = mix(vec3(1.0), uLightColor, 0.85);
    vec3 ambient = vec3(0.14, 0.17, 0.22) * mix(vec3(1.0), uLightColor, 0.30);
    vec3 lit = base * (ambient + sunLight * ndl * 1.04)
             + mix(vec3(0.75, 0.84, 0.95), sunLight, 0.80) * spec
             + vec3(0.35, 0.46, 0.62) * rim;
    gl_FragColor = vec4(lit, 1.0);
  }
`;

const BIODOME_FRAG = /* glsl */ `
  uniform vec3 uLightDir;
  uniform vec3 uLightColor;
  varying vec2 vUv;
  varying vec3 vNormalView;
  varying vec3 vViewPos;
  void main() {
    vec3 N = normalize(vNormalView);
    vec3 V = normalize(vViewPos);
    vec3 L = normalize(uLightDir);
    vec3 H = normalize(L + V);
    vec2 f = fract(vUv * vec2(12.0, 6.0));
    float glassPane = smoothstep(0.0, 0.08, f.x) * smoothstep(0.0, 0.08, 1.0 - f.x)
                    * smoothstep(0.0, 0.10, f.y) * smoothstep(0.0, 0.10, 1.0 - f.y);
    float ndl = max(0.0, dot(N, L));
    float ndv = max(0.0, dot(N, V));
    vec3 foliage = mix(vec3(0.08, 0.38, 0.18), vec3(0.28, 0.78, 0.42), vUv.y * 0.65 + 0.35);
    vec3 growGlow = vec3(0.55, 0.95, 0.62) * mix(0.65, 0.25, ndl);
    vec3 sunLight = mix(vec3(1.0), uLightColor, 0.82);
    vec3 glass = foliage * (sunLight * ndl * 0.88 + 0.22) + growGlow * 0.35;
    vec3 frame = vec3(0.68, 0.74, 0.82) * (mix(vec3(1.0), uLightColor, 0.30) * 0.16 + sunLight * ndl * 1.04);
    float spec = pow(max(1e-4, dot(N, H)), 56.0) * 1.05 * glassPane;
    float fresnel = pow(max(1e-4, 1.0 - ndv), 2.8) * 0.48;
    vec3 lit = mix(frame, glass, glassPane) + mix(vec3(0.80, 0.96, 1.0), sunLight, 0.75) * (spec + fresnel * 0.45);
    gl_FragColor = vec4(lit, 1.0);
  }
`;

const AURA_FRAG = /* glsl */ `
  uniform vec3 uColor;
  varying vec3 vNormalView;
  varying vec3 vViewPos;
  void main() {
    float ndv = max(0.0, dot(normalize(vNormalView), normalize(vViewPos)));
    float rim = pow(max(1e-4, 1.0 - ndv), 2.6);
    float alpha = clamp(rim * 0.34 + 0.03, 0.0, 0.42);
    vec3 col = mix(uColor, vec3(0.84, 0.96, 1.0), rim * 0.48) * alpha;
    gl_FragColor = vec4(col, alpha);
  }
`;

const BIO_FRAG = /* glsl */ `
  uniform vec3 uBase;
  uniform vec3 uVein;
  uniform vec3 uLightDir;
  uniform vec3 uLightColor;
  uniform float uPulseTime;
  uniform float uPoreDensity;
  varying vec3 vNormalView;
  varying vec3 vViewPos;
  varying vec3 vLocalPos;
  ${GLSL_NOISE}
  void main() {
    vec3 p = normalize(vLocalPos) * 3.4;
    vec3 N = normalize(vNormalView);
    vec3 V = normalize(vViewPos);
    vec3 L = normalize(uLightDir);
    vec3 H = normalize(L + V);

    float n1 = fbm3(p + vec3(0.0, uPulseTime * 0.08, 0.0), 3);
    float n2 = fbm3(p * 2.1 + vec3(n1 * 1.8, 2.4, -1.7), 2);
    float ridge = 1.0 - abs(n2 * 2.0 - 1.0);
    float veinMask = pow(max(1e-4, smoothstep(0.62, 0.96, ridge)), 2.4);
    float pulse = sin(uPulseTime * 2.4 + n1 * 7.0) * 0.38 + 0.62;
    vec3 cellShade = mix(uBase * 0.68, uBase * 1.18, smoothstep(0.22, 0.78, n1));
    float poreNoise = smoothstep(0.76 - uPoreDensity * 0.35, 0.95, fbm3(p * 5.2, 2));

    float ndl = max(0.0, dot(N, L));
    float wetSpec = pow(max(1e-4, dot(N, H)), 24.0) * 0.58;
    float sssRim = pow(max(1e-4, 1.0 - max(0.0, dot(N, V))), 2.2);
    vec3 sunLight = mix(vec3(1.0), uLightColor, 0.82);

    vec3 lit = cellShade * (vec3(0.14, 0.17, 0.14) + sunLight * ndl * 1.05)
             + mix(vec3(0.92, 0.98, 0.94), sunLight, 0.65) * wetSpec
             + uVein * sssRim * 0.24
             + uVein * (veinMask * 0.48 + poreNoise * 0.26) * pulse;
    gl_FragColor = vec4(lit, 1.0);
  }
`;

const CRYSTAL_FRAG = /* glsl */ `
  uniform vec3 uBase;
  uniform vec3 uTrim;
  uniform vec3 uLightDir;
  uniform vec3 uLightColor;
  varying vec3 vNormalView;
  varying vec3 vViewPos;
  varying vec3 vLocalPos;
  ${GLSL_NOISE}
  void main() {
    vec3 N = normalize(vNormalView);
    vec3 V = normalize(vViewPos);
    vec3 L = normalize(uLightDir);
    vec3 H = normalize(L + V);
    float facet = fbm3(vLocalPos * 4.5, 2);
    vec3 albedo = mix(uBase * 0.75, mix(uBase, uTrim, 0.32), smoothstep(0.25, 0.82, facet));
    float ndl = max(0.0, dot(N, L));
    float spec = pow(max(1e-4, dot(N, H)), 72.0) * 1.25;
    float rim = pow(max(1e-4, 1.0 - max(0.0, dot(N, V))), 2.1);
    vec3 sunLight = mix(vec3(1.0), uLightColor, 0.80);
    vec3 lit = albedo * (vec3(0.15, 0.18, 0.24) + sunLight * ndl * 1.08)
             + mix(vec3(0.92, 0.98, 1.0), uTrim, 0.45) * spec
             + mix(uTrim, vec3(0.88, 0.95, 1.0), 0.55) * rim * 0.52;
    gl_FragColor = vec4(lit, 1.0);
  }
`;

const SYNTH_FRAG = /* glsl */ `
  uniform vec3 uBase;
  uniform vec3 uTrim;
  uniform vec3 uLightDir;
  uniform vec3 uLightColor;
  uniform float uGlow;
  varying vec2 vUv;
  varying vec3 vNormalView;
  varying vec3 vViewPos;
  ${GLSL_NOISE}
  void main() {
    vec3 N = normalize(vNormalView);
    vec3 V = normalize(vViewPos);
    vec3 L = normalize(uLightDir);
    vec3 H = normalize(L + V);
    vec2 g = vUv * 10.0;
    vec2 cell = floor(g);
    vec2 f = fract(g);
    float seam = smoothstep(0.0, 0.08, f.x) * smoothstep(0.0, 0.08, 1.0 - f.x)
               * smoothstep(0.0, 0.08, f.y) * smoothstep(0.0, 0.08, 1.0 - f.y);
    float circuit = (1.0 - seam) * step(0.32, hash21(cell + vec2(3.7, 8.2)));
    float ndl = max(0.0, dot(N, L));
    float spec = pow(max(1e-4, dot(N, H)), 54.0) * 0.75;
    float rim = pow(max(1e-4, 1.0 - max(0.0, dot(N, V))), 3.0);
    vec3 sunLight = mix(vec3(1.0), uLightColor, 0.85);
    vec3 lit = uBase * mix(0.65, 1.08, seam) * (vec3(0.14, 0.16, 0.22) + sunLight * ndl * 1.08)
             + uTrim * circuit * uGlow * 0.75
             + mix(vec3(0.78, 0.90, 1.0), sunLight, 0.55) * spec
             + uTrim * rim * 0.34;
    gl_FragColor = vec4(lit, 1.0);
  }
`;

const ETHEREAL_FRAG = /* glsl */ `
  uniform vec3 uTrim;
  uniform vec3 uLightColor;
  uniform float uPulseTime;
  varying vec3 vNormalView;
  varying vec3 vViewPos;
  varying vec3 vLocalPos;
  ${GLSL_NOISE}
  void main() {
    float ndv = max(0.0, dot(normalize(vNormalView), normalize(vViewPos)));
    float rim = pow(max(1e-4, 1.0 - ndv), 1.9);
    float swirl = fbm3(vLocalPos * 3.2 + vec3(uPulseTime * 0.35, -uPulseTime * 0.22, 0.0), 3);
    float pulse = sin(uPulseTime * 3.0 + swirl * 6.0) * 0.25 + 0.75;
    float alpha = clamp((rim * 0.78 + swirl * 0.28) * pulse, 0.08, 0.92);
    vec3 col = mix(uTrim, mix(vec3(0.92, 0.97, 1.0), uLightColor, 0.35), rim * 0.55 + swirl * 0.32);
    gl_FragColor = vec4(col, clamp(alpha + 0.18, 0.22, 0.92));
  }
`;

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
  const uLightDir = { value: params.lightDir.clone() };
  const mat = new THREE.ShaderMaterial({
    vertexShader: STATION_COMMON_VERT,
    fragmentShader: HULL_FRAG,
    uniforms: {
      uBaseColor: { value: new THREE.Color(params.baseHex) },
      uTrimColor: { value: new THREE.Color(params.trimHex) },
      uLightDir,
      uLightColor: { value: params.lightColor.clone() },
      uPanelScale: { value: new THREE.Vector2(params.panelX, params.panelY) },
      uWindowDensity: { value: params.windowDensity },
      uConduitGlow: { value: params.conduitGlow },
      uFresnelBoost: { value: params.fresnelBoost },
      uHasStripe: { value: params.stripe ? 1.0 : 0.0 },
      uHasWindows: { value: params.windows ? 1.0 : 0.0 },
    },
    side: THREE.DoubleSide,
  });
  return { mat, uLightDir };
}

export function createStationSolarNodeMaterial(lightDir: THREE.Vector3, lightColor: THREE.Color) {
  const uLightDir = { value: lightDir.clone() };
  const mat = new THREE.ShaderMaterial({
    vertexShader: STATION_COMMON_VERT,
    fragmentShader: SOLAR_FRAG,
    uniforms: {
      uLightDir,
      uLightColor: { value: lightColor.clone() },
    },
    side: THREE.DoubleSide,
  });
  return { mat, uLightDir };
}

export function createStationTrussNodeMaterial(lightDir: THREE.Vector3, lightColor: THREE.Color) {
  const uLightDir = { value: lightDir.clone() };
  const mat = new THREE.ShaderMaterial({
    vertexShader: STATION_COMMON_VERT,
    fragmentShader: TRUSS_FRAG,
    uniforms: {
      uLightDir,
      uLightColor: { value: lightColor.clone() },
    },
    side: THREE.DoubleSide,
  });
  return { mat, uLightDir };
}

export function createStationBiodomeNodeMaterial(lightDir: THREE.Vector3, lightColor: THREE.Color) {
  const uLightDir = { value: lightDir.clone() };
  const mat = new THREE.ShaderMaterial({
    vertexShader: STATION_COMMON_VERT,
    fragmentShader: BIODOME_FRAG,
    uniforms: {
      uLightDir,
      uLightColor: { value: lightColor.clone() },
    },
  });
  return { mat, uLightDir };
}

export function createStationAuraNodeMaterial(colorHex: string) {
  return new THREE.ShaderMaterial({
    vertexShader: STATION_COMMON_VERT,
    fragmentShader: AURA_FRAG,
    uniforms: {
      uColor: { value: new THREE.Color(colorHex) },
    },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
}

export function createBioCarapaceNodeMaterial(params: {
  baseHex: string;
  veinHex: string;
  lightDir: THREE.Vector3;
  lightColor: THREE.Color;
  poreDensity?: number;
}) {
  const uLightDir = { value: params.lightDir.clone() };
  const uPulseTime = { value: 0 };
  const mat = new THREE.ShaderMaterial({
    vertexShader: STATION_COMMON_VERT,
    fragmentShader: BIO_FRAG,
    uniforms: {
      uBase: { value: new THREE.Color(params.baseHex) },
      uVein: { value: new THREE.Color(params.veinHex) },
      uLightDir,
      uLightColor: { value: params.lightColor.clone() },
      uPulseTime,
      uPoreDensity: { value: params.poreDensity ?? 0.12 },
    },
    side: THREE.DoubleSide,
  });
  return { mat, uLightDir, uPulseTime };
}

export function createCrystalHullNodeMaterial(params: {
  baseHex: string;
  trimHex: string;
  lightDir: THREE.Vector3;
  lightColor: THREE.Color;
}) {
  const uLightDir = { value: params.lightDir.clone() };
  const mat = new THREE.ShaderMaterial({
    vertexShader: STATION_COMMON_VERT,
    fragmentShader: CRYSTAL_FRAG,
    uniforms: {
      uBase: { value: new THREE.Color(params.baseHex) },
      uTrim: { value: new THREE.Color(params.trimHex) },
      uLightDir,
      uLightColor: { value: params.lightColor.clone() },
    },
    side: THREE.DoubleSide,
  });
  return { mat, uLightDir };
}

export function createSyntheticMonolithNodeMaterial(params: {
  baseHex: string;
  trimHex: string;
  lightDir: THREE.Vector3;
  lightColor: THREE.Color;
  conduitGlow: number;
}) {
  const uLightDir = { value: params.lightDir.clone() };
  const mat = new THREE.ShaderMaterial({
    vertexShader: STATION_COMMON_VERT,
    fragmentShader: SYNTH_FRAG,
    uniforms: {
      uBase: { value: new THREE.Color(params.baseHex) },
      uTrim: { value: new THREE.Color(params.trimHex) },
      uLightDir,
      uLightColor: { value: params.lightColor.clone() },
      uGlow: { value: Math.max(0.45, params.conduitGlow) },
    },
    side: THREE.DoubleSide,
  });
  return { mat, uLightDir };
}

export function createEtherealPlasmaNodeMaterial(params: {
  trimHex: string;
  lightColor: THREE.Color;
}) {
  const uPulseTime = { value: 0 };
  const mat = new THREE.ShaderMaterial({
    vertexShader: STATION_COMMON_VERT,
    fragmentShader: ETHEREAL_FRAG,
    uniforms: {
      uTrim: { value: new THREE.Color(params.trimHex) },
      uLightColor: { value: params.lightColor.clone() },
      uPulseTime,
    },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
  return { mat, uPulseTime };
}
