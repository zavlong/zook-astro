/**
 * Zook Astro — Real-Time Schwarzschild Geodesic Gravitational Lensing Renderer
 *
 * Pure rendering layer: ray-marches curved null geodesics inside a bounding
 * sphere surrounding a black hole so the accretion disk naturally bends over
 * and under the event horizon shadow, forms a crisp photon ring, exhibits
 * relativistic Doppler beaming and gravitational redshift, and stretches
 * background starlight into Einstein rings.
 */

import React, { useEffect, useMemo, useRef } from 'react';
import { ThreeEvent, useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type { System3DStarSpec } from '../generation/system3DLayoutGen';
import type { SelectedMapEntity } from '../types';
import type { HoveredSystemBody } from './SystemScene3D';
import { RelativisticJetCones3D } from './RelativisticJetCones3D';

export interface BlackHoleLensed3DProps {
  spec: System3DStarSpec;
  isPlaying: boolean;
  dilationFactorRef?: React.MutableRefObject<number>;
  hoverPayload: HoveredSystemBody;
  onHoverBody: (body: HoveredSystemBody | null) => void;
  onSelectEntity: (entity: SelectedMapEntity) => void;
  onTrackEntity: (entity: SelectedMapEntity) => void;
}

const R_BOUND = 6.2;

// Shared module-level unit geometries (zero per-instance leaks)
const BH_LENS_VOLUME_GEO = new THREE.SphereGeometry(R_BOUND, 48, 36);
const BH_SHADOW_OCCLUDER_GEO = new THREE.SphereGeometry(1.02, 32, 24);
const BH_PICK_GEO = new THREE.SphereGeometry(1.15, 16, 12);

const BH_LENS_VERT = `
  varying vec3 vLocalPos;
  void main() {
    vLocalPos = position;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const BH_LENS_FRAG = `
  uniform float uTime;
  uniform vec3 uCamLocal;
  uniform mat3 uModelRot;
  uniform float uIsSMBH;
  uniform float uIsAccreting;
  uniform float uSeed;
  varying vec3 vLocalPos;

  const float R_BOUND = 6.2;
  const float R_S = 0.42;
  const float R_HORIZON = 0.45;
  const float R_PHOTON = 0.63;
  const float R_DISK_IN = 1.02;
  const float R_DISK_OUT = 5.05;
  const float PI = 3.14159265;

  float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }

  float hash31(vec3 p) {
    p = fract(p * 0.1031);
    p += dot(p, p.zyx + 31.32);
    return fract((p.x + p.y) * p.z);
  }

  float vnoise2(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    float a = hash21(i);
    float b = hash21(i + vec2(1.0, 0.0));
    float c = hash21(i + vec2(0.0, 1.0));
    float d = hash21(i + vec2(1.0, 1.0));
    return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
  }

  float fbm2(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    for (int i = 0; i < 4; i++) {
      v += a * vnoise2(p);
      p = p * 2.06 + vec2(11.3, 7.1);
      a *= 0.5;
    }
    return v;
  }

  // Procedural multi-scale 3D starfield along deflected ray direction
  vec3 sampleStarfield(vec3 dir) {
    vec3 col = vec3(0.0);

    // Fine background stars
    vec3 p1 = dir * 135.0;
    vec3 i1 = floor(p1);
    vec3 f1 = fract(p1) - 0.5;
    float h1 = hash31(i1);
    if (h1 > 0.968) {
      vec3 off = vec3(
        hash31(i1 + vec3(1.7, 0.0, 0.0)),
        hash31(i1 + vec3(0.0, 2.3, 0.0)),
        hash31(i1 + vec3(0.0, 0.0, 3.1))
      ) - 0.5;
      float d = length(f1 - off * 0.55);
      float s = exp(-d * d * 78.0);
      float temp = hash31(i1 + vec3(5.2, 1.9, 4.7));
      vec3 starTint = mix(vec3(1.0, 0.78, 0.58), vec3(0.72, 0.86, 1.0), temp);
      col += starTint * s * (0.65 + (h1 - 0.968) * 35.0);
    }

    // Brighter landmark stars that stretch visibly into Einstein arcs
    vec3 p2 = dir * 52.0;
    vec3 i2 = floor(p2);
    vec3 f2 = fract(p2) - 0.5;
    float h2 = hash31(i2 + vec3(19.1, 7.7, 3.3));
    if (h2 > 0.978) {
      vec3 off = vec3(
        hash31(i2 + vec3(4.1, 1.2, 0.0)),
        hash31(i2 + vec3(0.0, 6.4, 2.2)),
        hash31(i2 + vec3(3.3, 0.0, 8.1))
      ) - 0.5;
      float d = length(f2 - off * 0.45);
      float s = exp(-d * d * 55.0);
      float temp = hash31(i2 + vec3(9.4, 3.8, 2.1));
      vec3 starTint = mix(vec3(1.0, 0.85, 0.65), vec3(0.76, 0.90, 1.0), temp);
      col += starTint * s * 1.35;
    }

    // Subtle galactic dust/milky-way glow along equatorial band when lensed
    float band = exp(-dir.y * dir.y * 12.0);
    col += vec3(0.06, 0.085, 0.14) * band;
    return col;
  }

  // Samples equatorial accretion disk with Keplerian shear, Doppler beaming, and redshift
  vec4 sampleAccretionDisk(vec3 hit, float hr, vec3 rayDir, float passIndex) {
    if (hr < R_DISK_IN || hr > R_DISK_OUT) return vec4(0.0);

    float u = (hr - R_DISK_IN) / (R_DISK_OUT - R_DISK_IN);
    float innerEdge = smoothstep(0.0, 0.065, u);
    float outerEdge = pow(max(0.0, 1.0 - u), 1.65);
    float radialEnv = innerEdge * outerEdge;

    // Differential Keplerian angular velocity ω ∝ r^(-1.5)
    float phi = atan(hit.z, hit.x);
    float keplerOmega = 2.65 / pow(max(0.55, hr), 1.35);
    float twist = phi - uTime * keplerOmega + log(max(0.25, hr)) * 3.8 + uSeed;

    // Multi-octave swirling plasma filaments + magneto-rotational concentric rings
    vec2 sp1 = vec2(cos(twist), sin(twist)) * (hr * 1.9);
    float n1 = fbm2(sp1 + vec2(hr * 0.95 - uTime * 0.18, uSeed * 0.3));
    float ringWave = 0.55 + 0.45 * sin(hr * 19.0 + n1 * 4.2 - uTime * 0.55);
    float fineRings = 0.72 + 0.28 * sin(hr * 42.0 - phi * 2.0 + n1 * 2.5);
    float plasma = clamp((0.35 + n1 * 0.85) * ringWave * fineRings, 0.0, 1.6);

    // Hot inner ISCO rim glow
    float iscoHeat = exp(-pow((u - 0.045) * 14.0, 2.0));

    // Relativistic orbital tangent direction (prograde flow matching twist)
    vec3 tang = normalize(vec3(-hit.z, 0.0, hit.x));
    float beta = clamp(sqrt(R_S / (2.0 * max(hr, R_S * 1.05))), 0.08, 0.56);
    float cosTheta = dot(tang, -rayDir);
    float gammaInv = sqrt(max(0.08, 1.0 - beta * beta));
    float doppler = gammaInv / max(0.22, 1.0 - beta * cosTheta);
    float gravRedshift = sqrt(max(0.14, 1.0 - R_S / max(hr, R_S * 1.02)));
    float g = clamp(doppler * gravRedshift, 0.42, 1.88);
    float beaming = pow(g, 2.45);

    // Thermal blackbody palette shifted by Doppler + temperature gradient across radius
    float temp = clamp(1.0 - u * 0.85 + iscoHeat * 0.55 + (n1 - 0.5) * 0.28 + (g - 1.0) * 0.45, 0.0, 1.45);
    vec3 coolCol = uIsSMBH > 0.5 ? vec3(0.42, 0.09, 0.03) : vec3(0.38, 0.10, 0.05);
    vec3 midCol = uIsSMBH > 0.5 ? vec3(0.98, 0.42, 0.10) : vec3(1.0, 0.54, 0.18);
    vec3 hotCol = uIsSMBH > 0.5 ? vec3(1.0, 0.90, 0.62) : vec3(0.92, 0.95, 1.0);
    vec3 blueHot = vec3(0.76, 0.88, 1.0);

    vec3 diskCol = mix(coolCol, midCol, smoothstep(0.05, 0.58, temp));
    diskCol = mix(diskCol, hotCol, smoothstep(0.50, 1.05, temp));
    if (uIsSMBH < 0.5) {
      diskCol = mix(diskCol, blueHot, smoothstep(0.95, 1.38, temp) * 0.65);
    }

    // Secondary/tertiary lensed crossings slightly sharper and brighter at inner ring
    float passAtten = passIndex < 0.5 ? 1.0 : (passIndex < 1.5 ? 0.92 : 0.72);
    float brightness = (radialEnv * plasma * 1.15 + iscoHeat * 1.45) * beaming * passAtten;
    float alpha = clamp((radialEnv * (0.42 + plasma * 0.46) + iscoHeat * 0.58) * (0.68 + 0.32 * min(g, 1.5)), 0.0, 0.94);

    return vec4(diskCol * brightness, alpha);
  }

  void main() {
    vec3 ro = uCamLocal;
    vec3 rd = normalize(vLocalPos - uCamLocal);

    // Advance ray to the front entry of the bounding sphere if camera is outside
    float roLen = length(ro);
    if (roLen > R_BOUND - 0.001) {
      float b = dot(ro, rd);
      float c = dot(ro, ro) - R_BOUND * R_BOUND;
      float disc = b * b - c;
      if (disc <= 0.0) discard;
      float tEnter = max(0.0, -b - sqrt(disc));
      ro += rd * (tEnter + 0.001);
    }

    vec3 pos = ro;
    vec3 vel = rd;
    vec3 prevPos = pos;

    // Specific angular momentum squared h² = |r × v|² (conserved along Schwarzschild geodesic)
    vec3 hVec = cross(pos, vel);
    float h2 = dot(hVec, hVec);

    vec3 accumCol = vec3(0.0);
    float accumAlpha = 0.0;
    bool captured = false;
    float minR = length(pos);
    float passCount = 0.0;

    for (int i = 0; i < 84; i++) {
      float r2 = dot(pos, pos);
      float r = sqrt(max(r2, 1e-6));
      minR = min(minR, r);

      if (r < R_HORIZON) {
        captured = true;
        break;
      }
      if (i > 2 && r > R_BOUND + 0.08 && dot(pos, vel) > 0.0) {
        break;
      }

      // Adaptive step size: fine near photon sphere, larger in weak field
      float ds = clamp(r * 0.14 - 0.015, 0.038, 0.34);
      // Refine step slightly when approaching the equatorial disk plane
      if (uIsAccreting > 0.5 && r < R_DISK_OUT * 1.08 && r > R_DISK_IN * 0.85) {
        ds = min(ds, max(0.045, abs(pos.y) * 0.42 + 0.038));
      }

      // Midpoint (RK2) geodesic integration: a = -1.5 * R_S * h² * r / |r|^5
      float invR5 = 1.0 / max(r2 * r2 * r, 1e-5);
      vec3 acc0 = -1.5 * R_S * h2 * pos * invR5;
      vec3 midPos = pos + vel * (ds * 0.5);
      vec3 midVel = vel + acc0 * (ds * 0.5);
      float mr2 = dot(midPos, midPos);
      float mr = sqrt(max(mr2, 1e-6));
      float invMR5 = 1.0 / max(mr2 * mr2 * mr, 1e-5);
      vec3 accM = -1.5 * R_S * h2 * midPos * invMR5;

      prevPos = pos;
      pos += midVel * ds;
      vel = normalize(vel + accM * ds);

      // Detect exact equatorial disk crossings (y = 0)
      if (uIsAccreting > 0.5 && accumAlpha < 0.985) {
        float y0 = prevPos.y;
        float y1 = pos.y;
        if ((y0 > 0.0 && y1 <= 0.0) || (y0 < 0.0 && y1 >= 0.0)) {
          float frac = clamp(abs(y0) / max(1e-5, abs(y0 - y1)), 0.0, 1.0);
          vec3 hit = mix(prevPos, pos, frac);
          float hr = length(hit.xz);
          vec4 dSample = sampleAccretionDisk(hit, hr, vel, passCount);
          if (dSample.a > 0.002) {
            accumCol += (1.0 - accumAlpha) * dSample.rgb * dSample.a;
            accumAlpha += (1.0 - accumAlpha) * dSample.a;
            passCount += 1.0;
          }
        }
      }
    }

    // Crisp razor-thin photon ring around the critical impact parameter
    float photonDist = abs(minR - R_PHOTON);
    float photonGlow = exp(-photonDist * photonDist * 95.0);
    if (!captured) {
      vec3 ringTint = uIsSMBH > 0.5
        ? vec3(1.0, 0.86, 0.58)
        : (uIsAccreting > 0.5 ? vec3(0.95, 0.88, 1.0) : vec3(0.68, 0.48, 0.98));
      float ringStrength = uIsAccreting > 0.5 ? 1.05 : 0.42;
      float ringAlpha = clamp(photonGlow * (uIsAccreting > 0.5 ? 0.88 : 0.55), 0.0, 0.92);
      accumCol += (1.0 - accumAlpha) * ringTint * photonGlow * ringStrength;
      accumAlpha = max(accumAlpha, ringAlpha);
    }

    float outAlpha = accumAlpha;
    vec3 outCol = accumCol;

    if (captured) {
      // Event horizon shadow is pure pitch-black behind any foreground disk emission
      outAlpha = 1.0;
    } else {
      // Gravitational lensing of background stars (Einstein ring distortion)
      float deflection = acos(clamp(dot(vel, rd), -1.0, 1.0));
      float lensWeight = smoothstep(0.035, 0.28, deflection);
      if (lensWeight > 0.005) {
        vec3 worldDeflectedDir = normalize(uModelRot * vel);
        vec3 stars = sampleStarfield(worldDeflectedDir);
        float starBoost = uIsAccreting > 0.5 ? 0.85 : 1.15;
        vec3 lensedBg = stars * lensWeight * starBoost;
        // Faint Einstein halo distortion ring for non-accreting black holes
        if (uIsAccreting < 0.5) {
          float einsteinHalo = exp(-pow((deflection - 0.52) * 3.8, 2.0)) * 0.16;
          lensedBg += vec3(0.55, 0.42, 0.95) * einsteinHalo;
          outAlpha = max(outAlpha, clamp(einsteinHalo * 1.4, 0.0, 0.35));
        }
        outCol += (1.0 - accumAlpha) * lensedBg;
        float bgLum = max(lensedBg.r, max(lensedBg.g, lensedBg.b));
        outAlpha = max(outAlpha, clamp(bgLum * lensWeight * 1.1, 0.0, 0.95));
      }
    }

    // Soft seamless edge fade so the bounding sphere is never visible
    float edgeDist = length(vLocalPos - uCamLocal);
    float impact = length(cross(ro, rd));
    float boundFade = captured ? 1.0 : smoothstep(R_BOUND - 0.08, R_BOUND - 1.35, impact);
    if (!captured && edgeDist < 0.01) discard;
    outAlpha *= boundFade;
    outCol *= boundFade;

    if (outAlpha < 0.004) discard;

    // Soft filmic tone-mapping (WebGL1-safe, no tanh)
    outCol = outCol / (1.0 + outCol * 0.42);
    gl_FragColor = vec4(outCol, clamp(outAlpha, 0.0, 1.0));
  }
`;

export const BlackHoleLensed3D: React.FC<BlackHoleLensed3DProps> = ({
  spec,
  isPlaying,
  dilationFactorRef,
  hoverPayload,
  onHoverBody,
  onSelectEntity,
  onTrackEntity,
}) => {
  const lensMeshRef = useRef<THREE.Mesh | null>(null);
  const tmpCamLocal = useRef(new THREE.Vector3());
  const tmpQuat = useRef(new THREE.Quaternion());
  const tmpMat4 = useRef(new THREE.Matrix4());

  const lensMat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: BH_LENS_VERT,
        fragmentShader: BH_LENS_FRAG,
        uniforms: {
          uTime: { value: 0 },
          uCamLocal: { value: new THREE.Vector3(0, 2, 8) },
          uModelRot: { value: new THREE.Matrix3() },
          uIsSMBH: { value: spec.isSMBH ? 1.0 : 0.0 },
          uIsAccreting: { value: spec.isAccretingBH ? 1.0 : 0.0 },
          uSeed: { value: spec.jetSeed * 0.17 },
        },
        transparent: true,
        depthWrite: false,
        depthTest: true,
        side: THREE.BackSide,
      }),
    [spec.isSMBH, spec.isAccretingBH, spec.jetSeed]
  );

  useEffect(() => () => lensMat.dispose(), [lensMat]);

  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.05);
    const dilation = dilationFactorRef?.current ?? 1;
    if (isPlaying) {
      lensMat.uniforms.uTime.value += dt * (1.0 + Math.log2(Math.max(1, dilation)) * 0.45);
    } else {
      lensMat.uniforms.uTime.value += dt * 0.35;
    }

    const mesh = lensMeshRef.current;
    if (!mesh) return;
    tmpCamLocal.current.copy(state.camera.position);
    mesh.worldToLocal(tmpCamLocal.current);
    lensMat.uniforms.uCamLocal.value.copy(tmpCamLocal.current);

    mesh.getWorldQuaternion(tmpQuat.current);
    tmpMat4.current.makeRotationFromQuaternion(tmpQuat.current);
    lensMat.uniforms.uModelRot.value.setFromMatrix4(tmpMat4.current);
  });

  const ent: SelectedMapEntity = { kind: 'star', starIdx: spec.starIdx };

  const handleClick = (e: ThreeEvent<MouseEvent>) => {
    if (e.delta > 4) return;
    e.stopPropagation();
    onSelectEntity(ent);
  };

  return (
    <group rotation={[0.14, 0, 0.16]}>
      {/* Invisible raycast pick proxy matching the apparent shadow size */}
      <mesh
        geometry={BH_PICK_GEO}
        scale={spec.visualRadius}
        onPointerOver={(e) => {
          e.stopPropagation();
          onHoverBody(hoverPayload);
        }}
        onPointerOut={() => onHoverBody(null)}
        onClick={handleClick}
        onDoubleClick={(e) => {
          e.stopPropagation();
          onTrackEntity(ent);
        }}
      >
        <meshBasicMaterial transparent opacity={0} depthWrite={false} />
      </mesh>

      {/* Ray-marched Schwarzschild gravitational lensing volume */}
      <mesh
        ref={lensMeshRef}
        geometry={BH_LENS_VOLUME_GEO}
        scale={spec.visualRadius}
        material={lensMat}
        renderOrder={3}
        raycast={() => null}
      />

      {/* Depth-only event horizon occluder so the far relativistic jet disappears cleanly behind the shadow */}
      <mesh
        geometry={BH_SHADOW_OCCLUDER_GEO}
        scale={spec.visualRadius}
        renderOrder={4}
        raycast={() => null}
      >
        <meshBasicMaterial colorWrite={false} depthWrite depthTest />
      </mesh>

      {spec.isAccretingBH && (
        <RelativisticJetCones3D
          mode={spec.isSMBH ? 'smbh' : 'blackhole'}
          visualRadius={spec.visualRadius}
          isPlaying={isPlaying}
          seed={spec.jetSeed}
        />
      )}
    </group>
  );
};
