/**
 * Zook Astro — GPU-Accelerated 3D Star System Orrery Renderer (Three.js / R3F)
 *
 * Pure rendering layer: consumes `System3DBlueprint` with animated GLSL
 * photosphere & black-hole shaders, star-lit procedural planet surfaces,
 * atmospheric Fresnel rims, multi-band planetary rings, orbiting moons,
 * 3D asteroid/Kuiper belts, habitable zones, tracking, and WASD/QE/RF flight.
 */

import React, { useEffect, useMemo, useRef } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib';
import * as THREE from 'three';
import type {
  RealisticPlanetBody,
  RealisticPlanetaryZone,
  RealisticStarSystemResult,
} from '../../../core/data/starSystemData';
import type { RealisticMoon, RealisticStarNode } from '../../../types/astrophysics';
import { useOrbitKeyboardNav } from '../../../core/rendering/useOrbitKeyboardNav';
import {
  type System3DBeltSpec,
  type System3DBlueprint,
  type System3DMoonSpec,
  type System3DPlanetSpec,
  type System3DScaleMode,
  type System3DSplitKinematic,
  type System3DStarSpec,
  evaluateBlueprintCenters3D,
  sampleOrbitPoint3D,
} from '../generation/system3DLayoutGen';
import {
  DUMMY_ALBEDO_TEXTURE,
  DUMMY_DATA_TEXTURE,
  DUMMY_NORMAL_TEXTURE,
  type OrreryBodyTexturePack,
  getCachedOrreryBodyTexturePack,
  scheduleOrreryTexture,
} from './orreryPlanetTextures';
import { DAYS_PER_YEAR } from '../math/kepler';
import type { SelectedMapEntity } from '../types';
import { OrbitalStation3D, type PlanetClaimInfo } from './OrbitalStation3D';
import { RelativisticJetCones3D } from './RelativisticJetCones3D';
import { BlackHoleLensed3D } from './BlackHoleLensed3D';
import { PlanetaryNebulaShell3D } from './PlanetaryNebulaShell3D';
import {
  type BlackHoleTimeDilationState,
  computeBlackHoleTimeDilation,
} from '../math/blackHolePhysics';
import { getColonyCityLightConfig } from './cityLightsTextureGen';
import { foldEffectiveObliquityDeg } from '../surface/generation/obliquityClimate';
import { generateColonyStatusReport } from '../../../core/generation/colonyStatsGen';

export type System3DCameraPreset = 'oblique' | 'top' | 'edge';

export interface HoveredSystemBody {
  kind: 'star' | 'planet' | 'moon' | 'belt' | 'station';
  name: string;
  sublabel: string;
  colorHex: string;
  distanceAU?: number;
  periodDays?: number;
  tempK?: number;
  massLabel?: string;
  radiusLabel?: string;
  badges?: string[];
  stationStats?: {
    population: string;
    techLabel: string;
    gdp: string;
    stability: string;
    empireName: string;
    designation: string;
  };
}

export interface SystemScene3DProps {
  systemResult: RealisticStarSystemResult;
  blueprint: System3DBlueprint;
  scaleMode: System3DScaleMode;
  isPlaying: boolean;
  speedDaysPerSec: number;
  showOrbits: boolean;
  showBelts: boolean;
  showHZ: boolean;
  selectedEntity: SelectedMapEntity | null;
  trackedTarget: SelectedMapEntity | null;
  cameraPreset: System3DCameraPreset;
  presetNonce: number;
  onHoverBody: (body: HoveredSystemBody | null) => void;
  onSelectEntity: (entity: SelectedMapEntity) => void;
  onTrackEntity: (entity: SelectedMapEntity) => void;
  onClearTrack?: () => void;
  getPlanetClaimInfo?: (
    b: RealisticPlanetBody,
    zoneIdx: number,
    bIdx: number,
    moonIdx?: number
  ) => PlanetClaimInfo | null;
  onTimeDilationChange?: (state: BlackHoleTimeDilationState | null) => void;
}

const UNIT_SPHERE_PLANET = new THREE.SphereGeometry(1, 64, 48);
const UNIT_SPHERE_STAR = new THREE.SphereGeometry(1, 40, 32);
const UNIT_SPHERE_MED = new THREE.SphereGeometry(1, 36, 28);
const UNIT_SPHERE_SMALL = new THREE.SphereGeometry(1, 28, 22);
const UNIT_SPHERE_PICK = new THREE.SphereGeometry(1, 12, 10);

const GLSL_NOISE_3D = `
  float hash31(vec3 p) {
    p = fract(p * 0.1031);
    p += dot(p, p.zyx + 31.32);
    return fract((p.x + p.y) * p.z);
  }

  float vnoise3(vec3 p) {
    vec3 i = floor(p);
    vec3 f = fract(p);
    vec3 u = f * f * (3.0 - 2.0 * f);
    float n000 = hash31(i + vec3(0,0,0));
    float n100 = hash31(i + vec3(1,0,0));
    float n010 = hash31(i + vec3(0,1,0));
    float n110 = hash31(i + vec3(1,1,0));
    float n001 = hash31(i + vec3(0,0,1));
    float n101 = hash31(i + vec3(1,0,1));
    float n011 = hash31(i + vec3(0,1,1));
    float n111 = hash31(i + vec3(1,1,1));
    return mix(
      mix(mix(n000, n100, u.x), mix(n010, n110, u.x), u.y),
      mix(mix(n001, n101, u.x), mix(n011, n111, u.x), u.y),
      u.z
    );
  }

  float fbm3(vec3 p) {
    float v = 0.0;
    float a = 0.5;
    for (int i = 0; i < 4; i++) {
      v += a * vnoise3(p);
      p = p * 2.07 + vec3(13.1, 7.7, 5.3);
      a *= 0.5;
    }
    return v;
  }
`;

const STAR_VERT = `
  varying vec3 vNormal;
  varying vec3 vLocalPos;
  varying vec3 vViewDir;
  void main() {
    vLocalPos = normalize(position);
    vNormal = normalize(normalMatrix * normal);
    vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
    vViewDir = normalize(-mvPos.xyz);
    gl_Position = projectionMatrix * mvPos;
  }
`;

const STAR_FRAG = `
  uniform vec3 uColor;
  uniform float uTime;
  varying vec3 vNormal;
  varying vec3 vLocalPos;
  varying vec3 vViewDir;
  ${GLSL_NOISE_3D}
  void main() {
    float n1 = fbm3(vLocalPos * 4.2 + vec3(uTime * 0.16, -uTime * 0.11, uTime * 0.09));
    float n2 = fbm3(vLocalPos * 8.5 - vec3(uTime * 0.12, uTime * 0.18, 0.0) + n1 * 0.9);
    float plasma = n1 * 0.58 + n2 * 0.42;
    float ndv = max(0.0, dot(normalize(vNormal), normalize(vViewDir)));
    float limb = pow(ndv, 0.42);
    vec3 coreCol = mix(uColor * 0.55, mix(uColor, vec3(1.0), 0.72), smoothstep(0.28, 0.78, plasma));
    vec3 finalCol = coreCol * (0.72 + limb * 0.85) + uColor * pow(1.0 - ndv, 3.0) * 0.75;
    gl_FragColor = vec4(finalCol, 1.0);
  }
`;

const BROWN_DWARF_FRAG = `
  uniform vec3 uColor;
  uniform vec3 uBeltColor;
  uniform vec3 uDeepBeltColor;
  uniform vec3 uCoreColor;
  uniform vec3 uLimbColor;
  uniform float uSeed;
  uniform float uTime;
  varying vec3 vNormal;
  varying vec3 vLocalPos;
  varying vec3 vViewDir;
  ${GLSL_NOISE_3D}
  void main() {
    vec3 p = normalize(vLocalPos);
    float rotAng = uTime * (0.14 - 0.05 * p.y * p.y);
    float ca = cos(rotAng);
    float sa = sin(rotAng);
    vec3 rp = vec3(p.x * ca - p.z * sa, p.y, p.x * sa + p.z * ca);

    // Stretched equatorial domain warp driving gas-giant zonal jets & swirling eddies
    float warp1 = (fbm3(vec3(rp.x * 2.6 + uSeed, rp.y * 6.8, rp.z * 2.6 + uSeed * 0.37)) - 0.5) * 0.38;
    float warp2 = (fbm3(vec3(rp.x * 6.0 - uSeed * 0.5, rp.y * 14.0, rp.z * 6.0 + warp1 * 2.2)) - 0.5) * 0.14;
    float lat = rp.y * 14.5 + warp1 * 6.2 + warp2 * 4.0 + uSeed;

    float primaryBand = 0.5 + 0.5 * cos(lat);
    float jetStream = 0.5 + 0.5 * sin(lat * 2.25 + warp1 * 3.8);
    float bandMix = clamp(primaryBand * 0.72 + jetStream * 0.28, 0.0, 1.0);

    // Darkened condensate belts vs warmer glowing cloud bands
    vec3 col;
    if (bandMix < 0.45) {
      col = mix(uDeepBeltColor, uBeltColor, bandMix / 0.45);
    } else {
      col = mix(uBeltColor, uColor, (bandMix - 0.45) / 0.55);
    }

    // Patchy mid-latitude storm ovals & glowing deep-atmosphere thermal rifts
    float vortexNoise = fbm3(vec3(rp.x * 4.2 + warp1 * 1.6, rp.y * 9.5, rp.z * 4.2 + uSeed));
    float riftMask = smoothstep(0.66, 0.86, vortexNoise) * (1.0 - smoothstep(0.68, 0.94, abs(rp.y)));
    float bandCrest = pow(max(0.0, bandMix - 0.55) / 0.45, 1.55);
    col = mix(col, uCoreColor, clamp(riftMask * 0.62 + bandCrest * 0.28, 0.0, 0.78));

    // Cooler, muted polar hoods
    float polar = smoothstep(0.62, 0.96, abs(rp.y) + warp2 * 0.5);
    col = mix(col, uDeepBeltColor * 0.85, polar * 0.52);

    float ndv = max(0.0, dot(normalize(vNormal), normalize(vViewDir)));
    float limbDark = 0.34 + pow(ndv, 0.58) * 0.74;
    vec3 finalCol = col * limbDark + uLimbColor * pow(1.0 - ndv, 3.2) * 0.24;
    gl_FragColor = vec4(finalCol, 1.0);
  }
`;

const PLANET_VERT = `
  uniform vec3 uLightDir;
  varying vec2 vUv;
  varying vec3 vLocalPos;
  varying vec3 vViewNormal;
  varying vec3 vViewTangent;
  varying vec3 vViewBitangent;
  varying vec3 vViewDir;
  varying vec3 vViewLightDir;
  void main() {
    vUv = uv;
    vLocalPos = normalize(position);
    vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
    vViewDir = normalize(-mvPos.xyz);
    vec3 N = normalize(normalMatrix * normal);
    vec3 localUp = vec3(0.0, 1.0, 0.0);
    vec3 localTan = cross(localUp, vLocalPos);
    if (dot(localTan, localTan) < 1e-4) localTan = vec3(1.0, 0.0, 0.0);
    vec3 T = normalize(normalMatrix * normalize(localTan));
    vec3 B = normalize(cross(N, T));
    vViewNormal = N;
    vViewTangent = T;
    vViewBitangent = B;
    vViewLightDir = normalize(mat3(viewMatrix) * uLightDir);
    gl_Position = projectionMatrix * mvPos;
  }
`;

const PLANET_FRAG = `
  uniform sampler2D uAlbedoMap;
  uniform sampler2D uDataMap;
  uniform sampler2D uNormalMap;
  uniform vec2 uTexelStep;
  uniform float uHasTexture;
  uniform float uBumpScale;
  uniform float uNormalStrength;
  uniform vec3 uAtmoColor;
  uniform float uAtmoOpacity;
  uniform vec3 uLightColor;
  uniform vec3 uBaseColor;
  uniform vec3 uSecondColor;
  uniform vec3 uOceanColor;
  uniform vec3 uIceCapColor;
  uniform vec3 uCloudColor;
  uniform float uCloudOpacity;
  uniform float uOceanCoverage;
  uniform float uIsIcy;
  uniform float uIsIceGiant;
  uniform float uIsSupercritical;
  uniform float uGasFrac;
  uniform float uIceFrac;
  uniform float uHasOcean;
  uniform float uHasLava;
  uniform float uHasClouds;
  uniform float uSeed;
  uniform float uTime;
  uniform float uColonyIntensity;
  uniform vec3 uCityColor;
  uniform float uEffectiveTiltDeg;
  varying vec2 vUv;
  varying vec3 vLocalPos;
  varying vec3 vViewNormal;
  varying vec3 vViewTangent;
  varying vec3 vViewBitangent;
  varying vec3 vViewDir;
  varying vec3 vViewLightDir;
  ${GLSL_NOISE_3D}
  void main() {
    vec3 p = vLocalPos;
    vec3 N = normalize(vViewNormal);
    vec3 L = normalize(vViewLightDir);
    vec3 V = normalize(vViewDir);

    vec3 albedo = uBaseColor;
    float spec = 0.0;
    vec3 emissive = vec3(0.0);
    float ndl = max(0.0, dot(N, L));

    if (uHasTexture > 0.5) {
      vec3 texCol = texture2D(uAlbedoMap, vUv).rgb;
      vec3 data = texture2D(uDataMap, vUv).rgb;

      if (uNormalStrength > 0.001) {
        vec3 nMap = texture2D(uNormalMap, vUv).xyz * 2.0 - 1.0;
        vec3 T = normalize(vViewTangent);
        vec3 B = normalize(vViewBitangent);
        N = normalize(T * (nMap.x * uNormalStrength) + B * (nMap.y * uNormalStrength) + N * nMap.z);
      }

      ndl = max(0.0, dot(N, L));
      albedo = texCol;

      // Subtle procedural micro-detail on solid non-ocean terrain for crisp close-up horizons
      if (uBumpScale > 0.001) {
        float micro = (fbm3(p * 32.0 + vec3(uSeed)) - 0.5) * 0.08 * (1.0 - data.g);
        albedo = clamp(albedo + vec3(micro), 0.0, 1.0);
      }

      // Ocean specular glint
      vec3 H = normalize(L + V);
      spec = data.g * pow(max(0.0, dot(N, H)), 32.0) * 0.55 * ndl;

      // Nightside magma / active volcano emissive glow
      if (data.b > 0.1) {
        emissive = max(texCol, vec3(1.0, 0.35, 0.08)) * data.b * 1.35;
      }

      // Subtle atmospheric Fresnel limb scattering on the sunlit horizon
      if (uAtmoOpacity > 0.01) {
        float rim = pow(1.0 - max(0.0, dot(normalize(vViewNormal), V)), 3.6);
        float dayLimb = smoothstep(-0.2, 0.45, dot(normalize(vViewNormal), L));
        albedo = mix(
          albedo,
          mix(uAtmoColor, vec3(0.95, 0.98, 1.0), 0.25),
          rim * dayLimb * clamp(uAtmoOpacity * 0.36, 0.0, 0.26)
        );
      }
    } else if (uIsIceGiant > 0.5) {
      // Smooth, hazy Uranus/Neptune-style methane ice giant
      float subtleWarp = fbm3(vec3(p.x * 2.2 + uTime * 0.02, p.y * 3.0, p.z * 2.2 + uSeed));
      float broadBand = 0.5 + 0.5 * sin(p.y * 5.2 + subtleWarp * 0.45 + uSeed);
      float bandMix = 0.42 + broadBand * 0.23; // subtle ~18% zonal contrast
      albedo = mix(uSecondColor, uBaseColor, bandMix);

      // Soft pale polar hood brightening
      float polarHood = smoothstep(0.48, 0.94, abs(p.y)) * 0.22;
      albedo = mix(albedo, uCloudColor, polarHood);

      // Delicate horizontally elongated high-altitude methane cirrus streaks
      float cirrusNoise = fbm3(vec3(p.x * 2.0 - uTime * 0.05, p.y * 13.0, p.z * 2.0 + uSeed));
      float cirrus = smoothstep(0.72, 0.88, cirrusNoise) * (1.0 - smoothstep(0.75, 0.95, abs(p.y)));
      albedo = mix(albedo, uCloudColor, cirrus * 0.32);

      // Gentle Rayleigh limb haze brightening
      float limbHaze = pow(1.0 - max(0.0, dot(N, V)), 2.5) * 0.24;
      albedo = mix(albedo, mix(uBaseColor, vec3(0.86, 0.96, 1.0), 0.35), limbHaze);
    } else if (uGasFrac >= 0.15 || uIsSupercritical > 0.5) {
      float bandWarp = fbm3(p * 3.2 + vec3(uSeed, uTime * 0.04, 0.0));
      float lat = p.y * 9.5 + bandWarp * 2.1 + uSeed;
      float band = 0.5 + 0.5 * sin(lat);
      float storm = smoothstep(0.68, 0.88, fbm3(vec3(p.x * 4.5 - uTime * 0.06, p.y * 9.0, p.z * 4.5 + uSeed)));
      albedo = mix(uBaseColor, uSecondColor, band * 0.72 + storm * 0.28);
      if (uIsSupercritical > 0.5) {
        float haze = fbm3(p * 4.2 + vec3(uTime * 0.05 + uSeed, 0.0, 0.0));
        albedo = mix(albedo, uCloudColor, smoothstep(0.45, 0.78, haze) * 0.42);
      }
    } else if (uHasLava > 0.5) {
      float crust = fbm3(p * 4.8 + vec3(uSeed));
      float crack = smoothstep(0.56, 0.44 - clamp(uOceanCoverage, 0.0, 0.35) * 0.35, crust);
      albedo = mix(uBaseColor, uSecondColor, smoothstep(0.35, 0.82, crust) * 0.45);
      emissive = mix(uOceanColor, vec3(1.0, 0.82, 0.34), crack) * crack * (0.95 + clamp(uOceanCoverage, 0.0, 1.0) * 0.85);
    } else {
      float n = fbm3(p * 3.6 + vec3(uSeed, uSeed * 0.37, 0.0));
      float detail = fbm3(p * 8.2 - vec3(uSeed * 0.5));
      float h = n * 0.72 + detail * 0.28;
      if (uHasOcean > 0.5) {
        float landThresh = clamp(uOceanCoverage, 0.05, 0.96);
        float land = smoothstep(landThresh - 0.04, landThresh + 0.04, h);
        vec3 landCol = mix(uBaseColor, uSecondColor, smoothstep(landThresh, min(1.0, landThresh + 0.28), h));
        albedo = mix(uOceanColor, landCol, land);
        float polarFade = 1.0 - smoothstep(38.0, 54.0, uEffectiveTiltDeg);
        float polarEdge = mix(0.62, 0.86, clamp(uEffectiveTiltDeg / 45.0, 0.0, 1.0));
        float polarIce = smoothstep(polarEdge, polarEdge + 0.16, abs(p.y) + (n - 0.5) * 0.18) * polarFade;
        float eqStrength = smoothstep(56.0, 78.0, uEffectiveTiltDeg);
        float eqBand = mix(0.10, 0.34, clamp((uEffectiveTiltDeg - 56.0) / 34.0, 0.0, 1.0));
        float eqIce = (1.0 - smoothstep(eqBand * 0.55, eqBand + 0.12, abs(p.y) + (n - 0.5) * 0.16)) * eqStrength;
        float iceMask = max(polarIce, eqIce);
        albedo = mix(albedo, uIceCapColor, iceMask * 0.86);
        vec3 H = normalize(L + V);
        spec = (1.0 - land) * pow(max(0.0, dot(N, H)), 28.0) * 0.62 * ndl;
      } else {
        albedo = mix(uSecondColor, uBaseColor, smoothstep(0.28, 0.75, h));
        if (uIsIcy > 0.5 || uIceFrac > 0.35) {
          albedo = mix(albedo, uIceCapColor, smoothstep(0.30, 0.76, max(uIsIcy * 0.68, uIceFrac * 0.8) + detail * 0.24));
        }
      }
      if (uHasClouds > 0.5 && uCloudOpacity > 0.05) {
        float cl = fbm3(p * 4.4 + vec3(uTime * 0.06 + uSeed, 0.0, -uTime * 0.04));
        float cloudMask = smoothstep(0.50, 0.76, cl);
        albedo = mix(albedo, uCloudColor, cloudMask * clamp(uCloudOpacity * 0.65, 0.0, 0.72));
      }
    }

    float ambient = 0.11;
    // Geography-aware night-side city lights overlay for colonized worlds & moons
    float nightMask = smoothstep(0.14, -0.18, dot(normalize(vViewNormal), L));
    if (uColonyIntensity > 0.01 && nightMask > 0.005) {
      float rawCity = 0.0;
      if (uHasTexture > 0.5) {
        rawCity = texture2D(uDataMap, vUv).a;
      } else {
        float latMask = mix(1.0 - smoothstep(0.66, 0.88, abs(p.y)), 1.0, smoothstep(42.0, 58.0, uEffectiveTiltDeg));
        float landMask = 1.0;
        if (uHasOcean > 0.5) {
          float nh = fbm3(p * 3.6 + vec3(uSeed, uSeed * 0.37, 0.0)) * 0.72 + fbm3(p * 8.2 - vec3(uSeed * 0.5)) * 0.28;
          landMask = smoothstep(clamp(uOceanCoverage, 0.05, 0.96) - 0.02, clamp(uOceanCoverage, 0.05, 0.96) + 0.03, nh);
        }
        float region = smoothstep(0.38, 0.72, fbm3(p * 3.4 + vec3(uSeed + 3.1)));
        float hubs = pow(smoothstep(0.55, 0.82, fbm3(p * 11.5 + vec3(uSeed - 2.4))), 1.4);
        float towns = pow(smoothstep(0.66, 0.88, fbm3(p * 26.0 + vec3(uSeed + 7.1))), 1.2) * 0.55;
        rawCity = (hubs * 1.1 + towns) * (0.3 + 0.7 * region) * landMask * latMask;
      }
      float cityMask = smoothstep(0.90 - uColonyIntensity * 0.76, 0.99, rawCity);
      float coreGlow = pow(cityMask, 2.2);
      vec3 cityCol = mix(uCityColor, vec3(1.0, 0.97, 0.91), coreGlow * 0.62);
      emissive += cityCol * (cityMask * 1.15 + coreGlow * 0.95) * nightMask;
    }

    vec3 sunLight = mix(vec3(1.0), uLightColor, 0.86);
    vec3 ambLight = mix(vec3(1.0), uLightColor, 0.35) * ambient;
    vec3 lit = albedo * (ambLight + sunLight * ndl * 1.18) + sunLight * spec + emissive;
    gl_FragColor = vec4(lit, 1.0);
  }
`;

const STAR_CORONA_VERT = `
  varying vec3 vNormal;
  varying vec3 vViewDir;
  void main() {
    vNormal = normalize(normalMatrix * normal);
    vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
    vViewDir = normalize(-mvPos.xyz);
    gl_Position = projectionMatrix * mvPos;
  }
`;

const STAR_CORONA_FRAG = `
  uniform vec3 uColor;
  uniform float uIntensity;
  varying vec3 vNormal;
  varying vec3 vViewDir;
  void main() {
    float ndv = max(0.0, dot(-normalize(vNormal), normalize(vViewDir)));
    float glow = (pow(ndv, 3.0) * 0.48 + pow(ndv, 7.5) * 0.72) * uIntensity;
    vec3 col = mix(uColor, vec3(1.0, 0.96, 0.88), pow(ndv, 6.0) * 0.45);
    gl_FragColor = vec4(col, clamp(glow, 0.0, 0.95));
  }
`;

const ATMO_VERT = `
  varying vec3 vViewNormal;
  varying vec3 vWorldNormal;
  varying vec3 vViewDir;
  void main() {
    vViewNormal = normalize(normalMatrix * normal);
    vWorldNormal = normalize(mat3(modelMatrix) * normal);
    vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
    vViewDir = normalize(-mvPos.xyz);
    gl_Position = projectionMatrix * mvPos;
  }
`;

const ATMO_FRAG = `
  uniform vec3 uColor;
  uniform float uOpacity;
  uniform vec3 uLightDir;
  uniform vec3 uLightColor;
  varying vec3 vViewNormal;
  varying vec3 vWorldNormal;
  varying vec3 vViewDir;
  void main() {
    float ndv = max(0.0, dot(-normalize(vViewNormal), normalize(vViewDir)));
    float t = clamp(ndv / 0.42, 0.0, 1.0);
    float glow = pow(t, 3.4);
    float daySide = smoothstep(-0.25, 0.55, dot(normalize(vWorldNormal), normalize(uLightDir)));
    float alpha = clamp(glow * uOpacity * 0.52 * (0.06 + 0.94 * daySide), 0.0, 0.48);
    vec3 sunTint = mix(vec3(1.0), uLightColor, 0.72);
    vec3 col = mix(uColor, vec3(0.95, 0.98, 1.0), pow(t, 4.0) * 0.22) * sunTint;
    gl_FragColor = vec4(col, alpha);
  }
`;

const PLANET_RING_VERT = `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const RING_FRAG = `
  uniform vec3 uColor;
  uniform vec3 uLightColor;
  uniform float uOpacity;
  uniform float uInnerR;
  uniform float uOuterR;
  varying vec2 vUv;
  void main() {
    float t = (length(vUv - vec2(0.5)) * 2.0 - uInnerR / uOuterR) / max(0.01, 1.0 - uInnerR / uOuterR);
    if (t < 0.0 || t > 1.0) discard;
    float bands = 0.55 + 0.45 * sin(t * 48.0) * cos(t * 19.0);
    float cassini = 1.0 - 0.85 * exp(-pow((t - 0.58) * 28.0, 2.0));
    float fade = smoothstep(0.0, 0.08, t) * smoothstep(1.0, 0.88, t);
    float alpha = bands * cassini * fade * uOpacity;
    vec3 sunTint = mix(vec3(1.0), uLightColor, 0.82);
    gl_FragColor = vec4(uColor * sunTint * (0.85 + 0.25 * bands), alpha);
  }
`;

function entityMatches(a: SelectedMapEntity | null, b: SelectedMapEntity): boolean {
  if (!a || a.kind !== b.kind) return false;
  if (a.kind === 'star' && b.kind === 'star') return a.starIdx === b.starIdx;
  if (a.kind === 'planet' && b.kind === 'planet')
    return a.zoneIdx === b.zoneIdx && a.bodyIdx === b.bodyIdx;
  if (a.kind === 'moon' && b.kind === 'moon')
    return a.zoneIdx === b.zoneIdx && a.bodyIdx === b.bodyIdx && a.moonIdx === b.moonIdx;
  if (a.kind === 'station' && b.kind === 'station')
    return a.zoneIdx === b.zoneIdx && a.bodyIdx === b.bodyIdx && a.moonIdx === b.moonIdx;
  return false;
}

function applyOrreryTexturePack(
  material: THREE.ShaderMaterial,
  pack: OrreryBodyTexturePack,
  bumpScale: number
): void {
  material.uniforms.uAlbedoMap.value = pack.albedoMap;
  material.uniforms.uDataMap.value = pack.dataMap;
  material.uniforms.uNormalMap.value = pack.normalMap;
  material.uniforms.uTexelStep.value.set(1 / pack.width, 1 / pack.height);
  material.uniforms.uHasTexture.value = 1.0;
  material.uniforms.uBumpScale.value = pack.hasBump ? bumpScale : 0.0;
  material.uniforms.uNormalStrength.value = pack.hasBump ? Math.min(1.5, bumpScale * 0.48) : 0.0;
}

interface LazyTextureState {
  hasLo: boolean;
  hasHi: boolean;
  disposed: boolean;
  cancelLo: (() => void) | null;
  cancelHi: (() => void) | null;
  isTracked: boolean;
  tmpCamDir: THREE.Vector3;
  tmpToBody: THREE.Vector3;
}

function useLazyBodyTexture(params: {
  material: THREE.ShaderMaterial;
  planet: RealisticPlanetBody;
  moon: RealisticMoon | null;
  zone: RealisticPlanetaryZone | undefined;
  stars: RealisticStarNode[];
  bumpScale: number;
  isTracked: boolean;
}): (
  camera: THREE.Camera,
  viewportHeight: number,
  worldPos: THREE.Vector3,
  visualRadius: number
) => void {
  const { material, planet, moon, zone, stars, bumpScale, isTracked } = params;
  const stateRef = useRef<LazyTextureState>({
    hasLo: false,
    hasHi: false,
    disposed: false,
    cancelLo: null,
    cancelHi: null,
    isTracked,
    tmpCamDir: new THREE.Vector3(),
    tmpToBody: new THREE.Vector3(),
  });
  stateRef.current.isTracked = isTracked;

  useEffect(() => {
    const s = stateRef.current;
    s.hasLo = false;
    s.hasHi = false;
    s.disposed = false;
    if (s.cancelLo) {
      s.cancelLo();
      s.cancelLo = null;
    }
    if (s.cancelHi) {
      s.cancelHi();
      s.cancelHi = null;
    }

    const cachedHi = getCachedOrreryBodyTexturePack(planet, moon, zone, stars, true);
    if (cachedHi) {
      applyOrreryTexturePack(material, cachedHi, bumpScale);
      s.hasLo = true;
      s.hasHi = true;
      return () => {
        s.disposed = true;
      };
    }

    const cachedLo = getCachedOrreryBodyTexturePack(planet, moon, zone, stars, false);
    if (cachedLo) {
      applyOrreryTexturePack(material, cachedLo, bumpScale);
      s.hasLo = true;
    }

    return () => {
      s.disposed = true;
      if (s.cancelLo) {
        s.cancelLo();
        s.cancelLo = null;
      }
      if (s.cancelHi) {
        s.cancelHi();
        s.cancelHi = null;
      }
    };
  }, [material, planet, moon, zone, stars, bumpScale]);

  return useMemo(
    () =>
      (
        camera: THREE.Camera,
        viewportHeight: number,
        worldPos: THREE.Vector3,
        visualRadius: number
      ) => {
        const s = stateRef.current;
        if (s.hasHi || s.disposed) return;

        const dist = camera.position.distanceTo(worldPos);
        const fovDeg = (camera as THREE.PerspectiveCamera).fov || 46;
        const tanHalfFov = Math.tan((fovDeg * Math.PI) / 360);
        const diameterPx =
          dist > 1e-6 ? (visualRadius * viewportHeight) / (dist * tanHalfFov) : 9999;

        camera.getWorldDirection(s.tmpCamDir);
        s.tmpToBody.subVectors(worldPos, camera.position);
        const inView =
          dist < visualRadius * 8 ||
          s.tmpToBody.dot(s.tmpCamDir) / Math.max(1e-6, dist) > 0.35;
        const tracked = s.isTracked;

        const wantLo = tracked || (inView && diameterPx >= 24);
        const dropLo = !tracked && (!inView || diameterPx < 16);
        if (!s.hasLo && wantLo && !s.cancelLo) {
          s.cancelLo = scheduleOrreryTexture(
            planet,
            moon,
            zone,
            stars,
            {
              highRes: false,
              priorityScore: (tracked ? 10000 : 1000) + Math.min(900, diameterPx),
            },
            (pack) => {
              s.cancelLo = null;
              s.hasLo = true;
              if (!s.disposed && !s.hasHi) {
                applyOrreryTexturePack(material, pack, bumpScale);
              }
            }
          );
        } else if (dropLo && s.cancelLo) {
          s.cancelLo();
          s.cancelLo = null;
        }

        const wantHi = tracked || (inView && diameterPx >= 72);
        const dropHi = !tracked && (!inView || diameterPx < 48);
        if (!s.hasHi && wantHi && !s.cancelHi) {
          s.cancelHi = scheduleOrreryTexture(
            planet,
            moon,
            zone,
            stars,
            {
              highRes: true,
              priorityScore: (tracked ? 500 : 0) + Math.min(450, diameterPx),
            },
            (pack) => {
              s.cancelHi = null;
              s.hasLo = true;
              s.hasHi = true;
              if (s.cancelLo) {
                s.cancelLo();
                s.cancelLo = null;
              }
              if (!s.disposed) {
                applyOrreryTexturePack(material, pack, bumpScale);
              }
            }
          );
        } else if (dropHi && s.cancelHi) {
          s.cancelHi();
          s.cancelHi = null;
        }
      },
    [material, planet, moon, zone, stars, bumpScale]
  );
}

const BeltCloud: React.FC<{
  belt: System3DBeltSpec;
  simTimeRef: React.MutableRefObject<number>;
}> = ({ belt, simTimeRef }) => {
  const ref = useRef<THREE.Points | null>(null);
  const geo = useMemo(() => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(belt.positions, 3));
    g.setAttribute('color', new THREE.BufferAttribute(belt.colors, 3));
    return g;
  }, [belt]);
  useEffect(() => () => geo.dispose(), [geo]);

  useFrame(() => {
    if (ref.current) {
      ref.current.rotation.y = -simTimeRef.current * belt.angularSpeedRadPerYr;
    }
  });

  return (
    <points ref={ref} geometry={geo}>
      <pointsMaterial size={1.6} vertexColors transparent opacity={0.72} sizeAttenuation={false} />
    </points>
  );
};

const StarMesh: React.FC<{
  spec: System3DStarSpec;
  isPlaying: boolean;
  dilationFactorRef?: React.MutableRefObject<number>;
  onHoverBody: (body: HoveredSystemBody | null) => void;
  onSelectEntity: (entity: SelectedMapEntity) => void;
  onTrackEntity: (entity: SelectedMapEntity) => void;
}> = ({ spec, isPlaying, dilationFactorRef, onHoverBody, onSelectEntity, onTrackEntity }) => {
  const starMat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: STAR_VERT,
        fragmentShader: STAR_FRAG,
        uniforms: {
          uColor: { value: new THREE.Color(spec.colorHex) },
          uTime: { value: 0 },
        },
      }),
    [spec.colorHex]
  );

  const brownDwarfMat = useMemo(
    () =>
      spec.isBrownDwarf
        ? new THREE.ShaderMaterial({
            vertexShader: STAR_VERT,
            fragmentShader: BROWN_DWARF_FRAG,
            uniforms: {
              uColor: { value: new THREE.Color(spec.colorHex) },
              uBeltColor: { value: new THREE.Color(spec.bdBeltHex || spec.colorHex) },
              uDeepBeltColor: { value: new THREE.Color(spec.bdDeepBeltHex || '#241218') },
              uCoreColor: { value: new THREE.Color(spec.bdCoreHex || spec.colorHex) },
              uLimbColor: { value: new THREE.Color(spec.bdLimbHex || spec.colorHex) },
              uSeed: { value: spec.bdSeed ?? 0 },
              uTime: { value: 0 },
            },
          })
        : null,
    [
      spec.isBrownDwarf,
      spec.colorHex,
      spec.bdBeltHex,
      spec.bdDeepBeltHex,
      spec.bdCoreHex,
      spec.bdLimbHex,
      spec.bdSeed,
    ]
  );

  const coronaMat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: STAR_CORONA_VERT,
        fragmentShader: STAR_CORONA_FRAG,
        uniforms: {
          uColor: { value: new THREE.Color(spec.colorHex) },
          uIntensity: { value: spec.isBrownDwarf ? 0.28 : 1.0 },
        },
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.BackSide,
      }),
    [spec.colorHex, spec.isBrownDwarf]
  );

  useEffect(() => {
    return () => {
      starMat.dispose();
      brownDwarfMat?.dispose();
      coronaMat.dispose();
    };
  }, [starMat, brownDwarfMat, coronaMat]);

  useFrame((_, delta) => {
    const dt = Math.min(delta, 0.05);
    starMat.uniforms.uTime.value += dt;
    if (brownDwarfMat) brownDwarfMat.uniforms.uTime.value += dt;
  });

  const starBadges: string[] = [];
  if (spec.isNeutron) starBadges.push('Pulsar Jets');
  if (spec.isSMBH) starBadges.push('Active SMBH • Relativistic Jets');
  else if (spec.isBlackHole && spec.isAccretingBH) starBadges.push('Accreting • Relativistic Jets');

  const ent: SelectedMapEntity = { kind: 'star', starIdx: spec.starIdx };
  const hoverPayload: HoveredSystemBody = {
    kind: 'star',
    name: `Star ${spec.label}`,
    sublabel: spec.star.spectralType || spec.star.category || 'Star',
    colorHex: spec.colorHex,
    massLabel: spec.isSMBH ? '10⁶ M☉ SMBH' : `${spec.star.mass.toFixed(2)} M☉`,
    radiusLabel: spec.isBlackHole || spec.isSMBH ? 'Event Horizon' : `${(spec.star.radius || 1).toFixed(2)} R☉`,
    tempK: spec.star.Teff,
    badges: starBadges.length > 0 ? starBadges : undefined,
  };

  if (spec.isBlackHole || spec.isSMBH) {
    return (
      <BlackHoleLensed3D
        spec={spec}
        isPlaying={isPlaying}
        dilationFactorRef={dilationFactorRef}
        hoverPayload={hoverPayload}
        onHoverBody={onHoverBody}
        onSelectEntity={onSelectEntity}
        onTrackEntity={onTrackEntity}
      />
    );
  }

  return (
    <group
      onPointerOver={(e) => {
        e.stopPropagation();
        onHoverBody(hoverPayload);
      }}
      onPointerOut={() => onHoverBody(null)}
      onClick={(e) => {
        if (e.delta > 4) return;
        e.stopPropagation();
        onSelectEntity(ent);
      }}
      onDoubleClick={(e) => {
        e.stopPropagation();
        onTrackEntity(ent);
      }}
    >
      <mesh
        geometry={brownDwarfMat ? UNIT_SPHERE_PLANET : UNIT_SPHERE_STAR}
        scale={spec.visualRadius}
        material={brownDwarfMat || starMat}
      />
      <mesh
        geometry={UNIT_SPHERE_MED}
        scale={spec.visualRadius * (spec.isBrownDwarf ? 1.38 : 2.65)}
        material={coronaMat}
        raycast={() => null}
      />
      {spec.isNeutron && (
        <RelativisticJetCones3D
          mode="pulsar"
          visualRadius={spec.visualRadius}
          isPlaying={isPlaying}
          seed={spec.jetSeed}
        />
      )}
      {spec.hasLight && (
        <pointLight
          color={spec.colorHex}
          intensity={spec.isBrownDwarf ? 0.55 : 1.35}
          distance={0}
          decay={0}
        />
      )}
    </group>
  );
};

const MoonNode: React.FC<{
  m: System3DMoonSpec;
  parentPlanet: RealisticPlanetBody;
  zone: RealisticPlanetaryZone | undefined;
  stars: RealisticStarNode[];
  planetIndexInZone: number;
  moonIndex: number;
  showOrbit: boolean;
  isTracked: boolean;
  orbitGeo: THREE.BufferGeometry;
  simTimeRef: React.MutableRefObject<number>;
  isPlaying: boolean;
  hostStarPosRef: React.MutableRefObject<THREE.Vector3>;
  hostStarColorHex: string;
  registerBodyRef: (key: string, group: THREE.Group | null) => void;
  onHoverBody: (body: HoveredSystemBody | null) => void;
  onSelectEntity: (entity: SelectedMapEntity) => void;
  onTrackEntity: (entity: SelectedMapEntity) => void;
  claimInfo?: PlanetClaimInfo | null;
}> = ({
  m,
  parentPlanet,
  zone,
  stars,
  planetIndexInZone: _planetIndexInZone,
  moonIndex,
  showOrbit,
  isTracked,
  orbitGeo,
  simTimeRef,
  isPlaying,
  hostStarPosRef,
  hostStarColorHex,
  registerBodyRef,
  onHoverBody,
  onSelectEntity,
  onTrackEntity,
  claimInfo = null,
}) => {
  const groupRef = useRef<THREE.Group | null>(null);
  const spinRef = useRef<THREE.Mesh | null>(null);
  const tmpWorld = useRef(new THREE.Vector3());
  const tmpLight = useRef(new THREE.Vector3());

  const moonMat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: PLANET_VERT,
        fragmentShader: PLANET_FRAG,
        uniforms: {
          uAlbedoMap: { value: DUMMY_ALBEDO_TEXTURE },
          uDataMap: { value: DUMMY_DATA_TEXTURE },
          uNormalMap: { value: DUMMY_NORMAL_TEXTURE },
          uTexelStep: { value: new THREE.Vector2(1 / 360, 1 / 180) },
          uHasTexture: { value: 0.0 },
          uBumpScale: { value: 0.0 },
          uNormalStrength: { value: 0.0 },
          uAtmoColor: { value: new THREE.Color(m.atmosphereColorHex) },
          uAtmoOpacity: { value: m.atmosphereOpacity },
          uBaseColor: { value: new THREE.Color(m.baseColorHex) },
          uSecondColor: { value: new THREE.Color(m.secondColorHex) },
          uOceanColor: { value: new THREE.Color(m.oceanColorHex) },
          uIceCapColor: { value: new THREE.Color(m.iceCapColorHex) },
          uCloudColor: { value: new THREE.Color(m.cloudColorHex) },
          uCloudOpacity: { value: m.cloudOpacity },
          uOceanCoverage: { value: m.oceanCoverage },
          uIsIcy: { value: m.isIcyWorld ? 1.0 : 0.0 },
          uIsIceGiant: { value: 0.0 },
          uIsSupercritical: { value: 0.0 },
          uLightDir: { value: new THREE.Vector3(1, 0.2, 0) },
          uLightColor: { value: new THREE.Color(hostStarColorHex) },
          uGasFrac: { value: 0.0 },
          uIceFrac: { value: m.moon.iceFrac || 0.0 },
          uHasOcean: { value: m.hasOcean ? 1.0 : 0.0 },
          uHasLava: { value: m.hasLava ? 1.0 : 0.0 },
          uHasClouds: { value: m.hasClouds ? 1.0 : 0.0 },
          uSeed: { value: m.seed },
          uTime: { value: 0 },
          uColonyIntensity: { value: 0.0 },
          uCityColor: { value: new THREE.Color('#ffbe5c') },
          uEffectiveTiltDeg: { value: foldEffectiveObliquityDeg(m.moon.axialTiltDeg) },
        },
      }),
    [m, hostStarColorHex]
  );

  useEffect(() => {
    if (claimInfo) {
      const cfg = getColonyCityLightConfig(claimInfo.designation, claimInfo.empire.color);
      moonMat.uniforms.uColonyIntensity.value = cfg.intensity;
      moonMat.uniforms.uCityColor.value.setRGB(cfg.rgb[0], cfg.rgb[1], cfg.rgb[2]);
    } else {
      moonMat.uniforms.uColonyIntensity.value = 0.0;
    }
  }, [moonMat, claimInfo?.designation, claimInfo?.empire.color]);

  const moonAtmoMat = useMemo(
    () =>
      m.atmosphereOpacity > 0.01
        ? new THREE.ShaderMaterial({
            vertexShader: ATMO_VERT,
            fragmentShader: ATMO_FRAG,
            uniforms: {
              uColor: { value: new THREE.Color(m.atmosphereColorHex) },
              uOpacity: { value: m.atmosphereOpacity },
              uLightDir: { value: new THREE.Vector3(1, 0.2, 0) },
              uLightColor: { value: new THREE.Color(hostStarColorHex) },
            },
            transparent: true,
            depthWrite: false,
            blending: THREE.AdditiveBlending,
            side: THREE.BackSide,
          })
        : null,
    [m.atmosphereColorHex, m.atmosphereOpacity, hostStarColorHex]
  );

  const moonStationReport = useMemo(() => {
    if (!claimInfo) return null;
    return generateColonyStatusReport({
      claimInfo,
      planet: parentPlanet,
      moon: m.moon,
      hostName: m.moon.name || `Moon ${moonIndex + 1}`,
    });
  }, [claimInfo, parentPlanet, m.moon, moonIndex]);

  const moonStationEnt: SelectedMapEntity = {
    kind: 'station',
    zoneIdx: m.zoneIdx,
    bodyIdx: m.bodyIdx,
    moonIdx: m.moonIdx,
  };

  useEffect(() => {
    registerBodyRef(`m:${m.zoneIdx}:${m.bodyIdx}:${m.moonIdx}`, groupRef.current);
    return () => {
      registerBodyRef(`m:${m.zoneIdx}:${m.bodyIdx}:${m.moonIdx}`, null);
      moonMat.dispose();
      moonAtmoMat?.dispose();
    };
  }, [registerBodyRef, m.zoneIdx, m.bodyIdx, m.moonIdx, moonMat, moonAtmoMat]);

  // Lazy zoom/track-triggered Surface View texture baking (360×180 preview -> 512×256 hi-res)
  const updateZoomTexture = useLazyBodyTexture({
    material: moonMat,
    planet: parentPlanet,
    moon: m.moon,
    zone,
    stars,
    bumpScale: 2.6,
    isTracked,
  });

  useFrame((state, delta) => {
    const mg = groupRef.current;
    if (!mg) return;
    const t = simTimeRef.current;
    const [mx, my, mz] = sampleOrbitPoint3D(
      m.orbitRadiusScene,
      m.ecc,
      m.incDeg,
      m.omegaNodeDeg,
      m.argPeriDeg,
      m.initialMeanAnomaly + t * m.angularSpeedRadPerYr
    );
    mg.position.set(mx, my, mz);
    mg.getWorldPosition(tmpWorld.current);
    updateZoomTexture(state.camera, state.size.height, tmpWorld.current, m.visualRadius);
    tmpLight.current.subVectors(hostStarPosRef.current, tmpWorld.current).normalize();
    moonMat.uniforms.uLightDir.value.copy(tmpLight.current);
    if (moonAtmoMat) {
      moonAtmoMat.uniforms.uLightDir.value.copy(tmpLight.current);
    }
    // Lock moon's near-side toward its parent planet at local origin (even when paused)
    if (spinRef.current) {
      spinRef.current.rotation.y = Math.atan2(mz, -mx);
    }
    if (isPlaying) {
      const dt = Math.min(delta, 0.05);
      moonMat.uniforms.uTime.value += dt;
    }
  });

  const mEnt: SelectedMapEntity = {
    kind: 'moon',
    zoneIdx: m.zoneIdx,
    bodyIdx: m.bodyIdx,
    moonIdx: m.moonIdx,
  };

  return (
    <>
      {showOrbit && (
        <lineSegments geometry={orbitGeo}>
          <lineBasicMaterial
            color={claimInfo ? claimInfo.empire.color : '#94a3b8'}
            transparent
            opacity={claimInfo ? 0.55 : 0.18}
          />
        </lineSegments>
      )}
      <group ref={groupRef}>
        <mesh
          ref={spinRef}
          geometry={UNIT_SPHERE_MED}
          scale={m.visualRadius}
          material={moonMat}
          onPointerOver={(e) => {
            e.stopPropagation();
            const badges: string[] = [];
            if (claimInfo) {
              badges.push(
                `${claimInfo.designation === 'Capital' ? '👑 Capital' : `🛰 ${claimInfo.designation}`} (${claimInfo.empire.name})`
              );
            }
            onHoverBody({
              kind: 'moon',
              name: m.moon.name || `Moon ${moonIndex + 1}`,
              sublabel: m.moon.moonClass || 'Moon',
              colorHex: m.baseColorHex,
              periodDays: m.moon.periodDays,
              tempK: m.moon.surfaceTempK,
              massLabel: `${m.moon.massLunar.toFixed(2)} M☽`,
              radiusLabel: `${Math.round(m.moon.radiusKm)} km`,
              badges: badges.length > 0 ? badges : undefined,
            });
          }}
          onPointerOut={() => onHoverBody(null)}
          onClick={(e) => {
            if (e.delta > 4) return;
            e.stopPropagation();
            onSelectEntity(mEnt);
          }}
          onDoubleClick={(e) => {
            e.stopPropagation();
            onTrackEntity(mEnt);
          }}
        />
        {m.visualRadius < 0.06 && (
          <mesh
            geometry={UNIT_SPHERE_PICK}
            scale={Math.min(0.06, Math.max(m.visualRadius * 2.5, m.orbitRadiusScene * 0.18))}
            onPointerOver={(e) => {
              e.stopPropagation();
              onHoverBody({
                kind: 'moon',
                name: m.moon.name || `Moon ${moonIndex + 1}`,
                sublabel: m.moon.moonClass || 'Moon',
                colorHex: m.baseColorHex,
                periodDays: m.moon.periodDays,
                tempK: m.moon.surfaceTempK,
                massLabel: `${m.moon.massLunar.toFixed(2)} M☽`,
                radiusLabel: `${Math.round(m.moon.radiusKm)} km`,
              });
            }}
            onPointerOut={() => onHoverBody(null)}
            onClick={(e) => {
              if (e.delta > 4) return;
              e.stopPropagation();
              onSelectEntity(mEnt);
            }}
            onDoubleClick={(e) => {
              e.stopPropagation();
              onTrackEntity(mEnt);
            }}
          >
            <meshBasicMaterial transparent opacity={0} depthWrite={false} />
          </mesh>
        )}
        {moonAtmoMat && (
          <mesh
            geometry={UNIT_SPHERE_SMALL}
            scale={m.visualRadius * 1.1}
            material={moonAtmoMat}
            raycast={() => null}
          />
        )}
        {claimInfo && (
          <OrbitalStation3D
            planetRadius={m.visualRadius}
            hasRings={false}
            ringOuterRadius={0}
            claimInfo={claimInfo}
            simTimeRef={simTimeRef}
            isPlaying={isPlaying}
            seed={m.seed}
            hostStarPosRef={hostStarPosRef}
            hostStarColorHex={hostStarColorHex}
            population={moonStationReport?.population.total}
            techTier={moonStationReport?.tech.tier}
            techLevel={moonStationReport?.tech.techLevel}
            registerStationRef={(g) =>
              registerBodyRef(`stm:${m.zoneIdx}:${m.bodyIdx}:${m.moonIdx}`, g)
            }
            onHover={
              moonStationReport
                ? () =>
                    onHoverBody({
                      kind: 'station',
                      name: moonStationReport.stationName,
                      sublabel: `${moonStationReport.stationArchetype} • ${moonStationReport.hostName}`,
                      colorHex: claimInfo.empire.color,
                      stationStats: {
                        population: moonStationReport.population.totalFormatted,
                        techLabel: `Tier ${moonStationReport.tech.tierRoman} (${moonStationReport.tech.techLevel.toFixed(1)})`,
                        gdp: moonStationReport.economy.gdpFormatted,
                        stability: `${moonStationReport.population.stabilityPct}%`,
                        empireName: claimInfo.empire.name,
                        designation: claimInfo.designation,
                      },
                    })
                : undefined
            }
            onHoverEnd={() => onHoverBody(null)}
            onClick={() => onSelectEntity(moonStationEnt)}
            onDoubleClick={() => onTrackEntity(moonStationEnt)}
          />
        )}
      </group>
    </>
  );
};

const PlanetNode: React.FC<{
  spec: System3DPlanetSpec;
  zone: RealisticPlanetaryZone | undefined;
  stars: RealisticStarNode[];
  showOrbits: boolean;
  isSelected: boolean;
  isTracked: boolean;
  trackedTarget: SelectedMapEntity | null;
  simTimeRef: React.MutableRefObject<number>;
  isPlaying: boolean;
  registerBodyRef: (key: string, group: THREE.Group | null) => void;
  hostStarPosRef: React.MutableRefObject<THREE.Vector3>;
  hostStarColorHex: string;
  onHoverBody: (body: HoveredSystemBody | null) => void;
  onSelectEntity: (entity: SelectedMapEntity) => void;
  onTrackEntity: (entity: SelectedMapEntity) => void;
  claimInfo?: PlanetClaimInfo | null;
  getMoonClaimInfo?: (moonIdx: number) => PlanetClaimInfo | null;
}> = ({
  spec,
  zone,
  stars,
  showOrbits,
  isSelected,
  isTracked,
  trackedTarget,
  simTimeRef,
  isPlaying,
  registerBodyRef,
  hostStarPosRef,
  hostStarColorHex,
  onHoverBody,
  onSelectEntity,
  onTrackEntity,
  claimInfo = null,
  getMoonClaimInfo,
}) => {
  const groupRef = useRef<THREE.Group | null>(null);
  const spinRef = useRef<THREE.Mesh | null>(null);
  const tmpWorld = useRef(new THREE.Vector3());
  const tmpLight = useRef(new THREE.Vector3());

  const orbitGeo = useMemo(() => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(spec.orbitPositions, 3));
    return g;
  }, [spec.orbitPositions]);

  const planetMat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: PLANET_VERT,
        fragmentShader: PLANET_FRAG,
        uniforms: {
          uAlbedoMap: { value: DUMMY_ALBEDO_TEXTURE },
          uDataMap: { value: DUMMY_DATA_TEXTURE },
          uNormalMap: { value: DUMMY_NORMAL_TEXTURE },
          uTexelStep: { value: new THREE.Vector2(1 / 360, 1 / 180) },
          uHasTexture: { value: 0.0 },
          uBumpScale: { value: 0.0 },
          uNormalStrength: { value: 0.0 },
          uAtmoColor: { value: new THREE.Color(spec.atmosphereColorHex) },
          uAtmoOpacity: { value: spec.atmosphereOpacity },
          uBaseColor: { value: new THREE.Color(spec.baseColorHex) },
          uSecondColor: { value: new THREE.Color(spec.secondColorHex) },
          uOceanColor: { value: new THREE.Color(spec.oceanColorHex) },
          uIceCapColor: { value: new THREE.Color(spec.iceCapColorHex) },
          uCloudColor: { value: new THREE.Color(spec.cloudColorHex) },
          uCloudOpacity: { value: spec.cloudOpacity },
          uOceanCoverage: { value: spec.oceanCoverage },
          uIsIcy: { value: spec.isIcyWorld ? 1.0 : 0.0 },
          uIsIceGiant: { value: spec.isIceGiant ? 1.0 : 0.0 },
          uIsSupercritical: { value: spec.isSupercritical ? 1.0 : 0.0 },
          uLightDir: { value: new THREE.Vector3(1, 0.2, 0) },
          uLightColor: { value: new THREE.Color(hostStarColorHex) },
          uGasFrac: { value: spec.gasFrac },
          uIceFrac: { value: spec.iceFrac },
          uHasOcean: { value: spec.hasOcean ? 1.0 : 0.0 },
          uHasLava: { value: spec.hasLava ? 1.0 : 0.0 },
          uHasClouds: { value: spec.hasClouds ? 1.0 : 0.0 },
          uSeed: { value: spec.seed },
          uTime: { value: 0 },
          uColonyIntensity: { value: 0.0 },
          uCityColor: { value: new THREE.Color('#ffbe5c') },
          uEffectiveTiltDeg: { value: foldEffectiveObliquityDeg(spec.planet.axialTiltDeg) },
        },
      }),
    [spec, hostStarColorHex]
  );

  useEffect(() => {
    if (claimInfo) {
      const cfg = getColonyCityLightConfig(claimInfo.designation, claimInfo.empire.color);
      planetMat.uniforms.uColonyIntensity.value = cfg.intensity;
      planetMat.uniforms.uCityColor.value.setRGB(cfg.rgb[0], cfg.rgb[1], cfg.rgb[2]);
    } else {
      planetMat.uniforms.uColonyIntensity.value = 0.0;
    }
  }, [planetMat, claimInfo?.designation, claimInfo?.empire.color]);

  const atmoMat = useMemo(
    () =>
      spec.atmosphereOpacity > 0.01
        ? new THREE.ShaderMaterial({
            vertexShader: ATMO_VERT,
            fragmentShader: ATMO_FRAG,
            uniforms: {
              uColor: { value: new THREE.Color(spec.atmosphereColorHex) },
              uOpacity: { value: spec.atmosphereOpacity },
              uLightDir: { value: new THREE.Vector3(1, 0.2, 0) },
              uLightColor: { value: new THREE.Color(hostStarColorHex) },
            },
            transparent: true,
            depthWrite: false,
            blending: THREE.AdditiveBlending,
            side: THREE.BackSide,
          })
        : null,
    [spec.atmosphereColorHex, spec.atmosphereOpacity, hostStarColorHex]
  );

  const ringMat = useMemo(
    () =>
      spec.hasRings
        ? new THREE.ShaderMaterial({
            vertexShader: PLANET_RING_VERT,
            fragmentShader: RING_FRAG,
            uniforms: {
              uColor: { value: new THREE.Color(spec.ringColorHex) },
              uLightColor: { value: new THREE.Color(hostStarColorHex) },
              uOpacity: { value: spec.ringOpacity },
              uInnerR: { value: spec.ringInnerRadius },
              uOuterR: { value: spec.ringOuterRadius },
            },
            transparent: true,
            depthWrite: false,
            side: THREE.DoubleSide,
          })
        : null,
    [spec.hasRings, spec.ringColorHex, spec.ringOpacity, spec.ringInnerRadius, spec.ringOuterRadius, hostStarColorHex]
  );

  const moonOrbits = useMemo(
    () =>
      spec.moons.map((m) => {
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.BufferAttribute(m.orbitPositions, 3));
        return g;
      }),
    [spec.moons]
  );

  const planetStationReport = useMemo(() => {
    if (!claimInfo) return null;
    return generateColonyStatusReport({
      claimInfo,
      planet: spec.planet,
      moon: null,
      hostName: spec.label,
    });
  }, [claimInfo, spec.planet, spec.label]);

  const planetStationEnt: SelectedMapEntity = {
    kind: 'station',
    zoneIdx: spec.zoneIdx,
    bodyIdx: spec.bodyIdx,
  };

  useEffect(() => {
    registerBodyRef(`p:${spec.zoneIdx}:${spec.bodyIdx}`, groupRef.current);
    return () => {
      registerBodyRef(`p:${spec.zoneIdx}:${spec.bodyIdx}`, null);
      orbitGeo.dispose();
      planetMat.dispose();
      atmoMat?.dispose();
      ringMat?.dispose();
      moonOrbits.forEach((g) => g.dispose());
    };
  }, [registerBodyRef, spec.zoneIdx, spec.bodyIdx, orbitGeo, planetMat, atmoMat, ringMat, moonOrbits]);

  // Lazy zoom/track-triggered Surface View texture baking (360×180 preview -> 720×360 hi-res)
  const updateZoomTexture = useLazyBodyTexture({
    material: planetMat,
    planet: spec.planet,
    moon: null,
    zone,
    stars,
    bumpScale: 2.4,
    isTracked,
  });

  useFrame((state, delta) => {
    const g = groupRef.current;
    if (!g) return;
    const t = simTimeRef.current;
    const [ox, oy, oz] = sampleOrbitPoint3D(
      spec.orbitRadiusScene,
      spec.ecc,
      spec.incDeg,
      spec.omegaNodeDeg,
      spec.argPeriDeg,
      spec.initialMeanAnomaly + t * spec.angularSpeedRadPerYr
    );
    g.position.set(ox, oy, oz);

    // Update star-direction light vector so day/night terminator tracks host star
    g.getWorldPosition(tmpWorld.current);
    updateZoomTexture(state.camera, state.size.height, tmpWorld.current, spec.visualRadius);
    tmpLight.current.subVectors(hostStarPosRef.current, tmpWorld.current).normalize();
    planetMat.uniforms.uLightDir.value.copy(tmpLight.current);
    if (atmoMat) {
      atmoMat.uniforms.uLightDir.value.copy(tmpLight.current);
    }

    if (spec.isTidallyLocked && spinRef.current) {
      // Substellar (lat=0, lon=0) sits on local +X of SphereGeometry; rotate to always face host star
      spinRef.current.rotation.y = Math.atan2(-tmpLight.current.z, tmpLight.current.x);
    } else if (isPlaying && spinRef.current) {
      spinRef.current.rotation.y += Math.min(delta, 0.05) * spec.rotationSpeedRadPerSec;
    }

    if (isPlaying) {
      planetMat.uniforms.uTime.value += Math.min(delta, 0.05);
    }
  });

  const ent: SelectedMapEntity = { kind: 'planet', zoneIdx: spec.zoneIdx, bodyIdx: spec.bodyIdx };
  const badges: string[] = [];
  if (claimInfo) {
    badges.push(
      `${claimInfo.designation === 'Capital' ? '👑 Capital' : `🛰 ${claimInfo.designation}`} (${claimInfo.empire.name})`
    );
  }
  if (spec.habitableKind === 'water') badges.push('Habitable');
  else if (spec.habitableKind === 'ammonia') badges.push('Ammonia HZ');
  if (spec.hasRings) badges.push('Ringed');
  if (spec.moons.length > 0) badges.push(`${spec.moons.length} Moon${spec.moons.length > 1 ? 's' : ''}`);

  const hoverPayload: HoveredSystemBody = {
    kind: 'planet',
    name: spec.label,
    sublabel: spec.planet.planetClass || 'Planet',
    colorHex: spec.baseColorHex,
    distanceAU: spec.planet.a,
    periodDays: spec.planet.orbitalPeriodDays,
    tempK: spec.planet.surfaceTempK,
    massLabel: `${spec.planet.massEarth.toFixed(2)} M⊕`,
    radiusLabel: `${spec.planet.radiusEarth.toFixed(2)} R⊕`,
    badges,
  };

  return (
    <>
      {showOrbits && (
        <lineSegments geometry={orbitGeo}>
          <lineBasicMaterial
            color={
              isSelected
                ? '#22d3ee'
                : claimInfo
                ? claimInfo.empire.color
                : spec.habitableKind === 'water'
                ? '#34d399'
                : spec.habitableKind === 'ammonia'
                ? '#60a5fa'
                : '#64748b'
            }
            transparent
            opacity={isSelected ? 0.92 : claimInfo ? 0.58 : spec.isHabitable ? 0.45 : 0.28}
          />
        </lineSegments>
      )}
      <group ref={groupRef}>
        <group rotation={[0, 0, spec.axialTiltRad]}>
          <mesh
            ref={spinRef}
            geometry={UNIT_SPHERE_PLANET}
            scale={spec.visualRadius}
            material={planetMat}
            onPointerOver={(e) => {
              e.stopPropagation();
              onHoverBody(hoverPayload);
            }}
            onPointerOut={() => onHoverBody(null)}
            onClick={(e) => {
              if (e.delta > 4) return;
              e.stopPropagation();
              onSelectEntity(ent);
            }}
            onDoubleClick={(e) => {
              e.stopPropagation();
              onTrackEntity(ent);
            }}
          />
          {spec.visualRadius < 0.22 && (
            <mesh
              geometry={UNIT_SPHERE_PICK}
              scale={Math.min(
                spec.moons.length > 0 ? Math.min(0.24, spec.moons[0].orbitRadiusScene * 0.45) : 0.24,
                Math.max(spec.visualRadius * 1.15, spec.orbitRadiusScene * 0.028)
              )}
              onPointerOver={(e) => {
                e.stopPropagation();
                onHoverBody(hoverPayload);
              }}
              onPointerOut={() => onHoverBody(null)}
              onClick={(e) => {
                if (e.delta > 4) return;
                e.stopPropagation();
                onSelectEntity(ent);
              }}
              onDoubleClick={(e) => {
                e.stopPropagation();
                onTrackEntity(ent);
              }}
            >
              <meshBasicMaterial transparent opacity={0} depthWrite={false} />
            </mesh>
          )}
          {atmoMat && (
            <mesh
              geometry={UNIT_SPHERE_STAR}
              scale={spec.visualRadius * 1.1}
              material={atmoMat}
              raycast={() => null}
            />
          )}
          {ringMat && (
            <mesh rotation={[Math.PI * 0.5, 0, 0]} material={ringMat}>
              <planeGeometry args={[spec.ringOuterRadius * 2, spec.ringOuterRadius * 2]} />
            </mesh>
          )}
        </group>

        {claimInfo && (
          <OrbitalStation3D
            planetRadius={spec.visualRadius}
            hasRings={spec.hasRings}
            ringOuterRadius={spec.ringOuterRadius}
            firstMoonOrbitRadius={spec.moons[0]?.orbitRadiusScene}
            claimInfo={claimInfo}
            simTimeRef={simTimeRef}
            isPlaying={isPlaying}
            seed={spec.seed}
            hostStarPosRef={hostStarPosRef}
            hostStarColorHex={hostStarColorHex}
            population={planetStationReport?.population.total}
            techTier={planetStationReport?.tech.tier}
            techLevel={planetStationReport?.tech.techLevel}
            registerStationRef={(g) =>
              registerBodyRef(`st:${spec.zoneIdx}:${spec.bodyIdx}`, g)
            }
            onHover={
              planetStationReport
                ? () =>
                    onHoverBody({
                      kind: 'station',
                      name: planetStationReport.stationName,
                      sublabel: `${planetStationReport.stationArchetype} • ${planetStationReport.hostName}`,
                      colorHex: claimInfo.empire.color,
                      stationStats: {
                        population: planetStationReport.population.totalFormatted,
                        techLabel: `Tier ${planetStationReport.tech.tierRoman} (${planetStationReport.tech.techLevel.toFixed(1)})`,
                        gdp: planetStationReport.economy.gdpFormatted,
                        stability: `${planetStationReport.population.stabilityPct}%`,
                        empireName: claimInfo.empire.name,
                        designation: claimInfo.designation,
                      },
                    })
                : undefined
            }
            onHoverEnd={() => onHoverBody(null)}
            onClick={() => onSelectEntity(planetStationEnt)}
            onDoubleClick={() => onTrackEntity(planetStationEnt)}
          />
        )}

        {spec.moons.map((m, mi) => (
          <MoonNode
            key={m.moon.id || `${spec.bodyIdx}-m-${mi}`}
            m={m}
            parentPlanet={spec.planet}
            zone={zone}
            stars={stars}
            planetIndexInZone={spec.planetIndexInZone}
            moonIndex={mi}
            showOrbit={showOrbits}
            isTracked={entityMatches(trackedTarget, {
              kind: 'moon',
              zoneIdx: m.zoneIdx,
              bodyIdx: m.bodyIdx,
              moonIdx: m.moonIdx,
            })}
            orbitGeo={moonOrbits[mi]}
            simTimeRef={simTimeRef}
            isPlaying={isPlaying}
            hostStarPosRef={hostStarPosRef}
            hostStarColorHex={hostStarColorHex}
            registerBodyRef={registerBodyRef}
            onHoverBody={onHoverBody}
            onSelectEntity={onSelectEntity}
            onTrackEntity={onTrackEntity}
            claimInfo={getMoonClaimInfo ? getMoonClaimInfo(m.moonIdx) : null}
          />
        ))}
      </group>
    </>
  );
};

const SplitOrbitNode: React.FC<{ split: System3DSplitKinematic }> = ({ split }) => {
  const geo1 = useMemo(() => {
    if (split.r1Scene <= 0.05) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(split.orbit1Positions, 3));
    return g;
  }, [split.r1Scene, split.orbit1Positions]);

  const geo2 = useMemo(() => {
    if (split.r2Scene <= 0.05 || Math.abs(split.r2Scene - split.r1Scene) <= 0.08) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(split.orbit2Positions, 3));
    return g;
  }, [split.r1Scene, split.r2Scene, split.orbit2Positions]);

  useEffect(() => {
    return () => {
      geo1?.dispose();
      geo2?.dispose();
    };
  }, [geo1, geo2]);

  const opacity = split.parentBaryKey ? 0.42 : 0.32;

  return (
    <>
      {geo1 && (
        <lineSegments geometry={geo1}>
          <lineBasicMaterial color="#f59e0b" transparent opacity={opacity} depthWrite={false} />
        </lineSegments>
      )}
      {geo2 && (
        <lineSegments geometry={geo2}>
          <lineBasicMaterial color="#f59e0b" transparent opacity={opacity} depthWrite={false} />
        </lineSegments>
      )}
    </>
  );
};

const ZoneOverlayRings: React.FC<{
  hzInner: number;
  hzOuter: number;
  ammoniaHzInner: number;
  ammoniaHzOuter: number;
  snowLine: number;
}> = ({ hzInner, hzOuter, ammoniaHzInner, ammoniaHzOuter, snowLine }) => {
  const hzGeo = useMemo(
    () => (hzOuter > hzInner ? new THREE.RingGeometry(hzInner, hzOuter, 128) : null),
    [hzInner, hzOuter]
  );
  const ammoniaHzGeo = useMemo(
    () =>
      ammoniaHzOuter > ammoniaHzInner && ammoniaHzInner > 0
        ? new THREE.RingGeometry(ammoniaHzInner, ammoniaHzOuter, 128)
        : null,
    [ammoniaHzInner, ammoniaHzOuter]
  );
  const snowGeo = useMemo(() => {
    if (snowLine <= 2) return null;
    const halfW = Math.max(0.14, Math.min(0.45, snowLine * 0.006));
    return new THREE.RingGeometry(Math.max(0.5, snowLine - halfW), snowLine + halfW, 128);
  }, [snowLine]);

  useEffect(() => {
    return () => {
      hzGeo?.dispose();
      ammoniaHzGeo?.dispose();
      snowGeo?.dispose();
    };
  }, [hzGeo, ammoniaHzGeo, snowGeo]);

  return (
    <>
      {hzGeo && (
        <mesh geometry={hzGeo} rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.05, 0]}>
          <meshBasicMaterial
            color="#10b981"
            transparent
            opacity={0.17}
            depthWrite={false}
            side={THREE.DoubleSide}
          />
        </mesh>
      )}
      {ammoniaHzGeo && (
        <mesh geometry={ammoniaHzGeo} rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.06, 0]}>
          <meshBasicMaterial
            color="#3b82f6"
            transparent
            opacity={0.16}
            depthWrite={false}
            side={THREE.DoubleSide}
          />
        </mesh>
      )}
      {snowGeo && (
        <mesh geometry={snowGeo} rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.03, 0]}>
          <meshBasicMaterial
            color="#bae6fd"
            transparent
            opacity={0.22}
            depthWrite={false}
            side={THREE.DoubleSide}
          />
        </mesh>
      )}
    </>
  );
};

const CameraController: React.FC<{
  blueprint: System3DBlueprint;
  defaultDistance: number;
  cameraPreset: System3DCameraPreset;
  presetNonce: number;
  trackedTarget: SelectedMapEntity | null;
  bodyRefsMap: React.MutableRefObject<Map<string, THREE.Object3D>>;
  onClearTrack?: () => void;
}> = ({
  blueprint,
  defaultDistance,
  cameraPreset,
  presetNonce,
  trackedTarget,
  bodyRefsMap,
  onClearTrack,
}) => {
  const controlsRef = useRef<OrbitControlsImpl | null>(null);
  const { camera } = useThree();
  const targetCamPos = useRef<THREE.Vector3 | null>(null);
  const targetLookAt = useRef<THREE.Vector3 | null>(null);
  const lastTrackPos = useRef<THREE.Vector3>(new THREE.Vector3());
  const tmpPos = useRef<THREE.Vector3>(new THREE.Vector3());
  const tmpDelta = useRef<THREE.Vector3>(new THREE.Vector3());
  const tmpOffset = useRef<THREE.Vector3>(new THREE.Vector3());
  const trackInitialized = useRef<boolean>(false);
  const trackZoomTargetDist = useRef<number | null>(null);

  useOrbitKeyboardNav(controlsRef, {
    minSpeed: 0.015,
    maxSpeed: 240,
    yawSpeed: 1.35,
    onUserMove: () => {
      targetCamPos.current = null;
      targetLookAt.current = null;
      trackZoomTargetDist.current = null;
      if (trackedTarget && onClearTrack) onClearTrack();
    },
  });

  useEffect(() => {
    if (presetNonce === 0) return;
    const d = defaultDistance;
    const p: [number, number, number] =
      cameraPreset === 'top'
        ? [0, d * 1.15, 0.01]
        : cameraPreset === 'edge'
        ? [0, d * 0.08, d * 1.05]
        : [0, d * 0.56, d * 0.85];
    targetCamPos.current = new THREE.Vector3(p[0], p[1], p[2]);
    targetLookAt.current = new THREE.Vector3(0, 0, 0);
  }, [cameraPreset, presetNonce, defaultDistance]);

  useEffect(() => {
    trackInitialized.current = false;
    if (!trackedTarget) {
      trackZoomTargetDist.current = null;
      return;
    }
    let trackedRadius: number | null = null;
    if (trackedTarget.kind === 'star') {
      trackedRadius = blueprint.stars[trackedTarget.starIdx]?.visualRadius ?? null;
    } else if (trackedTarget.kind === 'planet') {
      const z = blueprint.zones.find((zn) => zn.zoneIdx === trackedTarget.zoneIdx);
      trackedRadius =
        z?.planets.find((pl) => pl.bodyIdx === trackedTarget.bodyIdx)?.visualRadius ?? null;
    } else if (trackedTarget.kind === 'moon') {
      const z = blueprint.zones.find((zn) => zn.zoneIdx === trackedTarget.zoneIdx);
      const p = z?.planets.find((pl) => pl.bodyIdx === trackedTarget.bodyIdx);
      trackedRadius =
        p?.moons.find((mn) => mn.moonIdx === trackedTarget.moonIdx)?.visualRadius ?? null;
    } else if (trackedTarget.kind === 'station') {
      const z = blueprint.zones.find((zn) => zn.zoneIdx === trackedTarget.zoneIdx);
      const p = z?.planets.find((pl) => pl.bodyIdx === trackedTarget.bodyIdx);
      if (trackedTarget.moonIdx !== undefined) {
        const mr = p?.moons.find((mn) => mn.moonIdx === trackedTarget.moonIdx)?.visualRadius ?? null;
        trackedRadius = mr !== null ? mr * 0.25 : null;
      } else {
        trackedRadius = p ? p.visualRadius * 0.25 : null;
      }
    }
    trackZoomTargetDist.current =
      trackedRadius !== null ? Math.max(0.005, trackedRadius * 6.0) : null;
  }, [trackedTarget, blueprint]);

  useFrame((_, delta) => {
    const ctrl = controlsRef.current;
    if (!ctrl) return;
    const dt = Math.min(delta, 0.05);

    const camDist = camera.position.distanceTo(ctrl.target);
    const desiredNear = Math.max(0.00015, Math.min(0.5, camDist * 0.05));
    const desiredFar = Math.max(10000, camDist * 20, defaultDistance * 18, blueprint.maxExtentScene * 6.0);
    if (
      Math.abs(camera.near - desiredNear) / Math.max(1e-6, camera.near) > 0.15 ||
      Math.abs(camera.far - desiredFar) / Math.max(1e-6, camera.far) > 0.15
    ) {
      camera.near = desiredNear;
      camera.far = desiredFar;
      camera.updateProjectionMatrix();
    }

    if (targetCamPos.current && targetLookAt.current) {
      const k = 1 - Math.exp(-dt * 6.5);
      camera.position.lerp(targetCamPos.current, k);
      ctrl.target.lerp(targetLookAt.current, k);
      ctrl.update();
      if (camera.position.distanceTo(targetCamPos.current) < 0.6) {
        camera.position.copy(targetCamPos.current);
        ctrl.target.copy(targetLookAt.current);
        targetCamPos.current = null;
        targetLookAt.current = null;
        ctrl.update();
      }
      return;
    }

    if (trackedTarget) {
      const key =
        trackedTarget.kind === 'star'
          ? `s:${trackedTarget.starIdx}`
          : trackedTarget.kind === 'planet'
          ? `p:${trackedTarget.zoneIdx}:${trackedTarget.bodyIdx}`
          : trackedTarget.kind === 'moon'
          ? `m:${trackedTarget.zoneIdx}:${trackedTarget.bodyIdx}:${trackedTarget.moonIdx}`
          : trackedTarget.kind === 'station'
          ? trackedTarget.moonIdx !== undefined
            ? `stm:${trackedTarget.zoneIdx}:${trackedTarget.bodyIdx}:${trackedTarget.moonIdx}`
            : `st:${trackedTarget.zoneIdx}:${trackedTarget.bodyIdx}`
          : '';
      const obj = bodyRefsMap.current.get(key);
      if (obj) {
        obj.getWorldPosition(tmpPos.current);
        if (!trackInitialized.current) {
          trackInitialized.current = true;
          lastTrackPos.current.copy(tmpPos.current);
        }
        tmpDelta.current.subVectors(tmpPos.current, lastTrackPos.current);
        camera.position.add(tmpDelta.current);
        if (trackZoomTargetDist.current !== null) {
          const curDist = camera.position.distanceTo(tmpPos.current);
          const goalDist = trackZoomTargetDist.current;
          if (curDist > goalDist * 1.4) {
            tmpOffset.current.subVectors(camera.position, tmpPos.current);
            if (tmpOffset.current.lengthSq() < 1e-6) {
              tmpOffset.current.set(0, 0.56, 0.85).normalize();
            } else {
              tmpOffset.current.normalize();
            }
            const nextDist = curDist + (goalDist - curDist) * (1 - Math.exp(-dt * 5.5));
            camera.position.copy(tmpPos.current).addScaledVector(tmpOffset.current, nextDist);
          } else {
            trackZoomTargetDist.current = null;
          }
        }
        ctrl.target.lerp(tmpPos.current, 1 - Math.exp(-dt * 8));
        lastTrackPos.current.copy(tmpPos.current);
        ctrl.update();
      }
    }
  });

  return (
    <OrbitControls
      ref={controlsRef}
      enableDamping
      dampingFactor={0.07}
      minDistance={0.0006}
      maxDistance={Math.max(4500, defaultDistance * 4.5)}
      onStart={() => {
        targetCamPos.current = null;
        targetLookAt.current = null;
        trackZoomTargetDist.current = null;
      }}
    />
  );
};

const SystemSceneContent: React.FC<SystemScene3DProps> = ({
  systemResult,
  blueprint,
  scaleMode: _scaleMode,
  isPlaying,
  speedDaysPerSec,
  showOrbits,
  showBelts,
  showHZ,
  selectedEntity,
  trackedTarget,
  cameraPreset,
  presetNonce,
  onHoverBody,
  onSelectEntity,
  onTrackEntity,
  onClearTrack,
  getPlanetClaimInfo,
  onTimeDilationChange,
}) => {
  const simTimeRef = useRef<number>(0);
  const starGroupRefs = useRef<Record<string, THREE.Group | null>>({});
  const splitGroupRefs = useRef<Record<string, THREE.Group | null>>({});
  const zoneGroupRefs = useRef<(THREE.Group | null)[]>([]);
  const zoneHostPosRefs = useRef<THREE.Vector3[]>([]);
  const bodyRefsMap = useRef<Map<string, THREE.Object3D>>(new Map());
  const dilationFactorRef = useRef<number>(1);
  const tmpBhWorldPos = useRef<THREE.Vector3>(new THREE.Vector3());
  const lastReportedDilationRef = useRef<{ active: boolean; factor: number }>({
    active: false,
    factor: 1,
  });

  const blackHoleStars = useMemo(
    () => blueprint.stars.filter((s) => s.isBlackHole || s.isSMBH),
    [blueprint.stars]
  );

  const primaryAmbientColor = useMemo(() => {
    const baseHex =
      blueprint.zones[0]?.hostStarColorHex ||
      (blueprint.stars[0] && !blueprint.stars[0].isBlackHole ? blueprint.stars[0].colorHex : '#fff4e6');
    return new THREE.Color(baseHex).lerp(new THREE.Color('#ffffff'), 0.65);
  }, [blueprint]);

  useEffect(() => {
    dilationFactorRef.current = 1;
    lastReportedDilationRef.current = { active: false, factor: 1 };
    onTimeDilationChange?.(null);
  }, [blueprint, onTimeDilationChange]);

  const registerBodyRef = useMemo(
    () => (key: string, obj: THREE.Object3D | null) => {
      if (obj) bodyRefsMap.current.set(key, obj);
      else bodyRefsMap.current.delete(key);
    },
    []
  );

  // Deep-space background starfield
  const bgStarGeo = useMemo(() => {
    const count = 1500;
    const pos = new Float32Array(count * 3);
    const col = new Float32Array(count * 3);
    let s = 0x517cc1b7;
    const rand = () => {
      s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
      return s / 4294967296;
    };
    for (let i = 0; i < count; i++) {
      const u = rand() * 2 - 1;
      const th = rand() * Math.PI * 2;
      const bgR = Math.max(4200, blueprint.maxExtentScene * 3.2);
      const r = bgR + rand() * bgR * 0.25;
      const sq = Math.sqrt(Math.max(0, 1 - u * u));
      pos[i * 3] = r * sq * Math.cos(th);
      pos[i * 3 + 1] = r * u;
      pos[i * 3 + 2] = r * sq * Math.sin(th);
      const b = 0.3 + rand() * 0.52;
      col[i * 3] = b * (0.85 + rand() * 0.15);
      col[i * 3 + 1] = b * 0.9;
      col[i * 3 + 2] = b * (0.9 + rand() * 0.1);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    return g;
  }, [blueprint.maxExtentScene]);
  useEffect(() => () => bgStarGeo.dispose(), [bgStarGeo]);

  // Animate star/barycenter positions directly on refs (zero React re-renders!)
  useFrame((state, delta) => {
    let bestDilation: BlackHoleTimeDilationState | null = null;
    if (blackHoleStars.length > 0) {
      for (let i = 0; i < blackHoleStars.length; i++) {
        const bh = blackHoleStars[i];
        const grp = starGroupRefs.current[bh.label];
        if (!grp) continue;
        grp.getWorldPosition(tmpBhWorldPos.current);
        const dist = state.camera.position.distanceTo(tmpBhWorldPos.current);
        const dState = computeBlackHoleTimeDilation(dist, bh.visualRadius, bh.isSMBH, bh.label);
        if (!bestDilation || dState.factor > bestDilation.factor) {
          bestDilation = dState;
        }
      }
    }

    const nextFactor = bestDilation ? bestDilation.factor : 1;
    dilationFactorRef.current = nextFactor;

    if (onTimeDilationChange) {
      const nextActive = Boolean(bestDilation?.active);
      const prev = lastReportedDilationRef.current;
      const relDiff = Math.abs(nextFactor - prev.factor) / Math.max(1, prev.factor);
      if (nextActive !== prev.active || (nextActive && relDiff > 0.04)) {
        lastReportedDilationRef.current = { active: nextActive, factor: nextFactor };
        onTimeDilationChange(nextActive ? bestDilation : null);
      }
    }

    if (isPlaying) {
      simTimeRef.current +=
        (Math.min(delta, 0.05) * speedDaysPerSec * dilationFactorRef.current) / DAYS_PER_YEAR;
    }
    const { starPos3D, zoneCenters3D, baryPos3D } = evaluateBlueprintCenters3D(
      blueprint,
      simTimeRef.current
    );
    for (const sp of blueprint.splitKinematics) {
      const spg = splitGroupRefs.current[sp.pair];
      if (!spg) continue;
      const pPos = sp.parentBaryKey ? baryPos3D[sp.parentBaryKey] || [0, 0, 0] : [0, 0, 0];
      spg.position.set(pPos[0], pPos[1], pPos[2]);
    }
    for (const [label, pos] of Object.entries(starPos3D)) {
      const sg = starGroupRefs.current[label];
      if (sg) sg.position.set(pos[0], pos[1], pos[2]);
    }
    for (let z = 0; z < zoneCenters3D.length; z++) {
      const zg = zoneGroupRefs.current[z];
      const pos = zoneCenters3D[z];
      if (zg) zg.position.set(pos[0], pos[1], pos[2]);
      if (!zoneHostPosRefs.current[z]) {
        zoneHostPosRefs.current[z] = new THREE.Vector3();
      }
      zoneHostPosRefs.current[z].set(pos[0], pos[1], pos[2]);
    }
  });

  return (
    <>
      <color attach="background" args={['#02040b']} />
      <ambientLight color={primaryAmbientColor} intensity={0.20} />

      <points geometry={bgStarGeo} renderOrder={-5}>
        <pointsMaterial size={1.25} vertexColors transparent opacity={0.7} sizeAttenuation={false} />
      </points>

      {systemResult.planetaryNebula && (
        <PlanetaryNebulaShell3D
          nebula={systemResult.planetaryNebula}
          maxExtentScene={blueprint.maxExtentScene}
          isPlaying={isPlaying}
        />
      )}

      {showOrbits &&
        blueprint.splitKinematics.map((sp) => (
          <group
            key={`split-orbit-${sp.pair}`}
            ref={(el) => {
              splitGroupRefs.current[sp.pair] = el;
            }}
          >
            <SplitOrbitNode split={sp} />
          </group>
        ))}

      {blueprint.stars.map((star) => (
        <group
          key={star.label}
          ref={(el) => {
            starGroupRefs.current[star.label] = el;
            registerBodyRef(`s:${star.starIdx}`, el);
          }}
        >
          <StarMesh
            spec={star}
            isPlaying={isPlaying}
            dilationFactorRef={dilationFactorRef}
            onHoverBody={onHoverBody}
            onSelectEntity={onSelectEntity}
            onTrackEntity={onTrackEntity}
          />
        </group>
      ))}

      {blueprint.zones.map((zone, zIdx) => {
        if (!zoneHostPosRefs.current[zIdx]) {
          zoneHostPosRefs.current[zIdx] = new THREE.Vector3();
        }
        const hostPosRef = { current: zoneHostPosRefs.current[zIdx] };
        return (
          <group
            key={zone.title}
            ref={(el) => {
              zoneGroupRefs.current[zIdx] = el;
            }}
          >
            {showHZ && (
              <ZoneOverlayRings
                hzInner={zone.hzInnerScene}
                hzOuter={zone.hzOuterScene}
                ammoniaHzInner={zone.ammoniaHzInnerScene}
                ammoniaHzOuter={zone.ammoniaHzOuterScene}
                snowLine={zone.snowLineScene}
              />
            )}

            {showBelts &&
              zone.belts.map((belt) => (
                <BeltCloud
                  key={`${zIdx}-belt-${belt.bodyIdx}`}
                  belt={belt}
                  simTimeRef={simTimeRef}
                />
              ))}

            {zone.planets.map((p) => (
              <PlanetNode
                key={`${zIdx}-p-${p.bodyIdx}`}
                spec={p}
                zone={systemResult.zones?.[zIdx]}
                stars={systemResult.hierarchy?.stars || []}
                showOrbits={showOrbits}
                isSelected={entityMatches(selectedEntity, {
                  kind: 'planet',
                  zoneIdx: p.zoneIdx,
                  bodyIdx: p.bodyIdx,
                })}
                isTracked={entityMatches(trackedTarget, {
                  kind: 'planet',
                  zoneIdx: p.zoneIdx,
                  bodyIdx: p.bodyIdx,
                })}
                trackedTarget={trackedTarget}
                simTimeRef={simTimeRef}
                isPlaying={isPlaying}
                registerBodyRef={registerBodyRef}
                hostStarPosRef={hostPosRef}
                hostStarColorHex={zone.hostStarColorHex}
                onHoverBody={onHoverBody}
                onSelectEntity={onSelectEntity}
                onTrackEntity={onTrackEntity}
                claimInfo={getPlanetClaimInfo ? getPlanetClaimInfo(p.planet, p.zoneIdx, p.bodyIdx) : null}
                getMoonClaimInfo={
                  getPlanetClaimInfo
                    ? (moonIdx: number) => getPlanetClaimInfo(p.planet, p.zoneIdx, p.bodyIdx, moonIdx)
                    : undefined
                }
              />
            ))}
          </group>
        );
      })}

      <CameraController
        blueprint={blueprint}
        defaultDistance={blueprint.defaultCameraDistance}
        cameraPreset={cameraPreset}
        presetNonce={presetNonce}
        trackedTarget={trackedTarget}
        bodyRefsMap={bodyRefsMap}
        onClearTrack={onClearTrack}
      />
    </>
  );
};

export const SystemScene3D: React.FC<SystemScene3DProps> = (props) => {
  const d = props.blueprint.defaultCameraDistance;
  return (
    <Canvas
      className="w-full h-full absolute inset-0"
      camera={{
        position: [0, d * 0.56, d * 0.85],
        fov: 46,
        near: 0.0015,
        far: Math.max(10000, d * 16, props.blueprint.maxExtentScene * 6.0),
      }}
      dpr={[1, 2]}
      gl={{ antialias: true, powerPreference: 'high-performance' }}
    >
      <SystemSceneContent {...props} />
    </Canvas>
  );
};
