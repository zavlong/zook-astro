/**
 * Zook Astro — Real-Time Schwarzschild Ray-Marched Black Hole Shader (R3F)
 *
 * Pure rendering layer: traces curved null geodesics around a Schwarzschild
 * event horizon (r_s = 1.0) using RK2 / velocity-Verlet integration, producing:
 * - True black event horizon shadow (r_shadow ≈ 2.598 r_s)
 * - Gravitationally lensed upper & lower arches of the back accretion disk
 * - Razor-sharp glowing photon ring around the photon sphere (r = 1.5 r_s)
 * - Keplerian-sheared turbulent multi-temperature plasma disk
 * - Relativistic Doppler beaming & gravitational redshift
 * - Gravitationally lensed procedural background starfield & galactic band
 */

import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';

const BH_VERT_SHADER = `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

const BH_FRAG_SHADER = `
  precision highp float;

  varying vec2 vUv;

  uniform vec3 uCamPos;
  uniform vec3 uCamRight;
  uniform vec3 uCamUp;
  uniform vec3 uCamForward;
  uniform float uTanHalfFov;
  uniform float uAspect;
  uniform float uTime;
  uniform float uIsSMBH;

  const float PI = 3.14159265359;
  const float R_HORIZON = 1.01;
  const float R_DISK_IN = 2.35;
  const float R_DISK_OUT = 11.8;
  const float R_ESCAPE = 46.0;

  float hash12(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
  }

  float hash13(vec3 p3) {
    p3 = fract(p3 * 0.1031);
    p3 += dot(p3, p3.zyx + 31.32);
    return fract((p3.x + p3.y) * p3.z);
  }

  float vnoise2(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(hash12(i), hash12(i + vec2(1.0, 0.0)), u.x),
      mix(hash12(i + vec2(0.0, 1.0)), hash12(i + vec2(1.0, 1.0)), u.x),
      u.y
    );
  }

  float fbm5(vec2 p) {
    float val = 0.0;
    float amp = 0.5;
    mat2 rot = mat2(0.80, 0.60, -0.60, 0.80);
    for (int i = 0; i < 5; i++) {
      val += amp * vnoise2(p);
      p = rot * p * 2.04;
      amp *= 0.5;
    }
    return val;
  }

  // Physically inspired blackbody ramp (stellar BH = hotter blue-white inner edge)
  vec3 blackbodyPalette(float temp01) {
    float t = clamp(temp01, 0.0, 1.0);
    vec3 c0 = vec3(0.18, 0.02, 0.01); // Deep crimson edge
    vec3 c1 = vec3(0.88, 0.20, 0.03); // Fiery red-orange
    vec3 c2 = vec3(1.00, 0.56, 0.12); // Turbulent saffron-amber
    vec3 c3 = vec3(1.00, 0.89, 0.66); // Incandescent gold-white
    vec3 c4 = mix(vec3(0.76, 0.90, 1.00), vec3(1.00, 0.95, 0.86), uIsSMBH);

    if (t < 0.25) return mix(c0, c1, t / 0.25);
    if (t < 0.55) return mix(c1, c2, (t - 0.25) / 0.30);
    if (t < 0.82) return mix(c2, c3, (t - 0.55) / 0.27);
    return mix(c3, c4, (t - 0.82) / 0.18);
  }

  // Evaluate turbulent Keplerian accretion disk emission & optical density
  void sampleDisk(
    vec3 hitPos,
    vec3 rayDir,
    out vec3 emission,
    out float opacity
  ) {
    float r = length(hitPos.xz);
    if (r < R_DISK_IN || r > R_DISK_OUT) {
      emission = vec3(0.0);
      opacity = 0.0;
      return;
    }

    float rNorm = (r - R_DISK_IN) / (R_DISK_OUT - R_DISK_IN);
    // Smooth radial envelope: razor-bright inner edge, gradual outer fade
    float innerFade = smoothstep(R_DISK_IN, R_DISK_IN + 0.55, r);
    float outerFade = pow(max(0.0, 1.0 - rNorm), 1.35);
    float envelope = innerFade * outerFade;

    // Keplerian differential angular velocity (Omega ~ r^-1.5)
    float angle = atan(hitPos.z, hitPos.x);
    float omega = 5.2 / pow(r, 1.5);
    float swirlAngle = angle - uTime * omega - log(r) * 3.1;

    // Seamless polar coordinates (avoid atan wrap seam using cos/sin!)
    vec2 ringCoord = vec2(cos(swirlAngle), sin(swirlAngle));
    float radialFreq = r * 1.45;
    float f1 = fbm5(ringCoord * radialFreq * 0.65 + vec2(r * 0.45, -uTime * 0.06));
    float f2 = fbm5(ringCoord * radialFreq * 1.35 + vec2(f1 * 1.6, r * 0.9 - uTime * 0.11));

    // Fine concentric shear streaks & wispy filaments
    float rings = 0.55 + 0.45 * sin(r * 13.5 + f1 * 6.5 - uTime * 0.25);
    float fineRings = 0.65 + 0.35 * sin(r * 29.0 + f2 * 5.0);
    float streaks = clamp((f1 * 0.48 + f2 * 0.52) * rings * fineRings * 1.55, 0.08, 1.45);

    // Physical thin-disk temperature profile: T(r) ~ r^-0.75 * (1 - sqrt(r_in/r))^0.25
    float tProfile = pow(R_DISK_IN / r, 0.72) * pow(max(0.04, 1.0 - 0.82 * sqrt(R_DISK_IN / r)), 0.22);
    float tempNorm = clamp(tProfile * 1.18 + (streaks - 0.55) * 0.24, 0.0, 1.0);

    // Relativistic Doppler beaming & gravitational redshift
    // rayDir points camera -> disk; gas moving toward camera has dot(vel, rayDir) < 0
    float speed = min(0.60, sqrt(0.5 / max(0.35, r - 0.5)));
    float gamma = 1.0 / sqrt(1.0 - speed * speed);
    vec3 vel = normalize(vec3(-hitPos.z, 0.0, hitPos.x)) * speed;
    float gGrav = sqrt(max(0.08, 1.0 - 1.0 / r));
    float gDoppler = gGrav / (gamma * (1.0 + dot(vel, rayDir)));
    float gClamped = clamp(gDoppler, 0.35, 2.2);
    float beaming = pow(gClamped, 2.65);

    // Shift perceived temperature cooler on approaching side, warmer on receding
    float dopplerTemp = clamp(tempNorm + (gClamped - 1.0) * 0.28, 0.0, 1.0);
    vec3 baseCol = blackbodyPalette(dopplerTemp);

    // Slightly tint extreme approaching side blue-white for stellar BHs
    if (uIsSMBH < 0.5) {
      float blueShift = smoothstep(1.05, 1.85, gClamped) * (1.0 - rNorm * 0.6);
      baseCol = mix(baseCol, vec3(0.72, 0.88, 1.0), blueShift * 0.38);
    }

    // Brighten incandescent inner edge (near ISCO)
    float innerHot = exp(-pow((r - R_DISK_IN - 0.28) * 1.8, 2.0)) * 1.45;
    float brightness = (streaks * 1.25 + innerHot) * envelope * beaming * 1.15;

    emission = baseCol * brightness;
    opacity = clamp(envelope * (0.28 + streaks * 0.58), 0.0, 0.92);
  }

  // Gravitationally lensed procedural background starfield & subtle galactic dust band
  vec3 sampleBackground(vec3 dir) {
    vec3 d = normalize(dir);
    vec3 bg = vec3(0.004, 0.006, 0.014);

    // Faint tilted dark-blue galactic band
    float bandPlane = abs(d.y * 0.86 + d.x * 0.32 - d.z * 0.39);
    float bandGlow = exp(-bandPlane * bandPlane * 16.0);
    float bandTex = fbm5(vec2(atan(d.z, d.x) * 2.5, d.y * 5.0));
    bg += vec3(0.032, 0.048, 0.095) * bandGlow * (0.35 + bandTex * 0.85);
    bg += vec3(0.045, 0.025, 0.060) * bandGlow * smoothstep(0.45, 0.78, bandTex) * 0.55;

    // Multi-scale crisp 3D cell starfield
    vec3 p1 = d * 135.0;
    vec3 cell1 = floor(p1);
    vec3 f1 = fract(p1) - 0.5;
    float h1 = hash13(cell1);
    if (h1 > 0.968) {
      vec3 off = vec3(hash13(cell1 + 11.3), hash13(cell1 + 27.1), hash13(cell1 + 43.9)) - 0.5;
      float sd = length(f1 - off * 0.55);
      float star = exp(-sd * sd * 95.0) * smoothstep(0.968, 0.999, h1) * 2.2;
      vec3 sCol = mix(vec3(1.0, 0.82, 0.65), vec3(0.75, 0.88, 1.0), hash13(cell1 + 71.7));
      bg += sCol * star;
    }

    vec3 p2 = d * 240.0;
    vec3 cell2 = floor(p2);
    vec3 f2 = fract(p2) - 0.5;
    float h2 = hash13(cell2 + 19.4);
    if (h2 > 0.975) {
      vec3 off = vec3(hash13(cell2 + 5.7), hash13(cell2 + 17.2), hash13(cell2 + 31.8)) - 0.5;
      float sd = length(f2 - off * 0.5);
      float star = exp(-sd * sd * 115.0) * smoothstep(0.975, 1.0, h2) * 1.4;
      bg += vec3(0.92, 0.95, 1.0) * star;
    }

    return bg;
  }

  // ACES Filmic tone mapping
  vec3 acesToneMap(vec3 x) {
    float a = 2.51;
    float b = 0.03;
    float c = 2.43;
    float d = 0.59;
    float e = 0.14;
    return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
  }

  void main() {
    vec2 ndc = vUv * 2.0 - 1.0;
    vec3 rayDir = normalize(
      uCamForward +
      uCamRight * (ndc.x * uAspect * uTanHalfFov) +
      uCamUp * (ndc.y * uTanHalfFov)
    );

    vec3 p = uCamPos;
    vec3 d = rayDir;
    vec3 hVec = cross(p, d);
    float h2 = dot(hVec, hVec);

    vec3 accum = vec3(0.0);
    float trans = 1.0;
    float photonGlow = 0.0;
    bool captured = false;

    for (int i = 0; i < 140; i++) {
      float r = length(p);
      if (r <= R_HORIZON) {
        captured = true;
        break;
      }
      if (r > R_ESCAPE && dot(p, d) > 0.0) {
        break;
      }

      float dt = clamp(r * 0.08, 0.03, 0.9);
      // Reduce step size near the equatorial disk plane for sharp intersections
      float planeDist = abs(p.y);
      if (r > R_DISK_IN - 0.8 && r < R_DISK_OUT + 1.0) {
        dt = min(dt, max(0.045, planeDist * 0.45 + 0.04));
      }

      // Exact Schwarzschild GR null geodesic acceleration: a = -1.5 * h^2 * p / r^5
      float invR = 1.0 / r;
      float invR5 = invR * invR * invR * invR * invR;
      vec3 acc = -1.5 * h2 * p * invR5;

      // Velocity-Verlet / RK2 midpoint step
      vec3 prevP = p;
      vec3 midP = p + d * (0.5 * dt);
      float midR = max(R_HORIZON, length(midP));
      float midInvR = 1.0 / midR;
      float midInvR5 = midInvR * midInvR * midInvR * midInvR * midInvR;
      vec3 midAcc = -1.5 * h2 * midP * midInvR5;
      vec3 nextD = d + midAcc * dt;
      vec3 nextP = p + (d + 0.5 * acc * dt) * dt;

      // Subtle volumetric glow for rays grazing the photon sphere (r ~ 1.5)
      float phDist = abs(r - 1.52);
      photonGlow += exp(-phDist * phDist * 26.0) * dt * 0.055;

      // Exact equatorial plane crossing check
      if (prevP.y * nextP.y <= 0.0 && abs(prevP.y - nextP.y) > 1e-6) {
        float tHit = clamp(abs(prevP.y) / (abs(prevP.y) + abs(nextP.y)), 0.0, 1.0);
        vec3 hitPos = mix(prevP, nextP, tHit);
        vec3 diskEm;
        float diskOp;
        sampleDisk(hitPos, normalize(d), diskEm, diskOp);
        if (diskOp > 0.002) {
          accum += trans * diskEm;
          trans *= (1.0 - diskOp);
          if (trans < 0.02) break;
        }
      }

      p = nextP;
      d = nextD;
    }

    // Grazing photon ring aura (warm white-gold / icy-blue for stellar BH)
    vec3 photonCol = mix(vec3(1.0, 0.88, 0.72), vec3(1.0, 0.82, 0.54), uIsSMBH);
    accum += trans * photonCol * min(1.8, photonGlow);

    if (!captured) {
      accum += trans * sampleBackground(d);
    }

    vec3 mapped = acesToneMap(accum * 0.95);
    mapped = pow(max(vec3(0.0), mapped), vec3(1.0 / 2.2));
    gl_FragColor = vec4(mapped, 1.0);
  }
`;

export interface BlackHoleRelativisticSceneProps {
  autoSpin: boolean;
  starMass?: number;
}

const WORLD_TO_RS = 1.0 / 5.5;

export const BlackHoleRelativisticScene: React.FC<BlackHoleRelativisticSceneProps> = ({
  autoSpin,
  starMass = 10,
}) => {
  const { camera, size } = useThree();
  const timeRef = useRef<number>(0);

  const rightVec = useRef(new THREE.Vector3());
  const upVec = useRef(new THREE.Vector3());
  const fwdVec = useRef(new THREE.Vector3());

  const { geometry, material } = useMemo(() => {
    const geo = new THREE.PlaneGeometry(2, 2);
    const mat = new THREE.ShaderMaterial({
      vertexShader: BH_VERT_SHADER,
      fragmentShader: BH_FRAG_SHADER,
      uniforms: {
        uCamPos: { value: new THREE.Vector3(0, 1.8, 10.2) },
        uCamRight: { value: new THREE.Vector3(1, 0, 0) },
        uCamUp: { value: new THREE.Vector3(0, 1, 0) },
        uCamForward: { value: new THREE.Vector3(0, 0, -1) },
        uTanHalfFov: { value: Math.tan(THREE.MathUtils.degToRad(22.5)) },
        uAspect: { value: 16 / 9 },
        uTime: { value: 0 },
        uIsSMBH: { value: starMass >= 1000 ? 1.0 : 0.0 },
      },
      depthTest: false,
      depthWrite: false,
    });
    return { geometry: geo, material: mat };
  }, []);

  useEffect(() => {
    material.uniforms.uIsSMBH.value = starMass >= 1000 ? 1.0 : 0.0;
  }, [material, starMass]);

  useEffect(() => {
    return () => {
      geometry.dispose();
      material.dispose();
    };
  }, [geometry, material]);

  useFrame((_, delta) => {
    if (autoSpin) {
      timeRef.current += Math.min(delta, 0.05) * 0.65;
    }

    camera.updateMatrixWorld();
    camera.matrixWorld.extractBasis(rightVec.current, upVec.current, fwdVec.current);
    // In Three.js, camera looks down its local -Z axis
    fwdVec.current.negate().normalize();
    rightVec.current.normalize();
    upVec.current.normalize();

    const u = material.uniforms;
    u.uCamPos.value.copy(camera.position).multiplyScalar(WORLD_TO_RS);
    u.uCamRight.value.copy(rightVec.current);
    u.uCamUp.value.copy(upVec.current);
    u.uCamForward.value.copy(fwdVec.current);
    const fov = (camera as THREE.PerspectiveCamera).fov || 45;
    u.uTanHalfFov.value = Math.tan(THREE.MathUtils.degToRad(fov * 0.5));
    u.uAspect.value = size.width / Math.max(1, size.height);
    u.uTime.value = timeRef.current;
  });

  return <mesh geometry={geometry} material={material} frustumCulled={false} renderOrder={-1} />;
};
