/**
 * Zook Astro — WebGL 3D Planetary Globe Renderer
 *
 * GPU shader-based 3D sphere with height-map normal relief, host-star blackbody
 * sunlight shading, Goldberg hex/pentagon overlay, lat/lon graticule, atmospheric
 * Fresnel scattering halo, Cassini planetary rings with planet shadow umbra,
 * and smooth OrbitControls picking.
 */

import React, { useEffect, useMemo, useRef } from 'react';
import { Canvas, ThreeEvent, useFrame, useThree } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib';
import * as THREE from 'three';
import type { RealisticPlanetBody } from '../../../../core/generation/realisticStarGen';
import type { RealisticMoon } from '../../../../types/astrophysics';
import type { PlanetarySurfaceModel } from '../data/surfaceModelData';
import { DUMMY_NORMAL_TEXTURE } from '../../../../core/rendering/planetNormalMapGen';

export interface SurfaceGlobeWebGLProps {
  surfaceModel: PlanetarySurfaceModel;
  planet: RealisticPlanetBody;
  moon: RealisticMoon | null | undefined;
  colorTex: THREE.DataTexture;
  normalTex?: THREE.DataTexture | null;
  tileIdTex: THREE.DataTexture | null;
  showTileGrid: boolean;
  showGrid: boolean;
  isBlankSurfaceLayer: boolean;
  selectedCoords: { lat: number; lon: number };
  selectedTileId: number;
  hoveredTileId: number;
  autoSpin: boolean;
  cameraPreset: { mode: 'dayside' | 'term' | 'night' | 'reset'; nonce: number };
  className?: string;
  onCanvasReady?: (canvas: HTMLCanvasElement | null) => void;
  onPickCoords: (coords: { lat: number; lon: number }) => void;
  onDoubleClickCoords: (coords: { lat: number; lon: number }) => void;
  onHoverCoords: (coords: { lat: number; lon: number } | null) => void;
}

const GLOBE_VERT = `
  varying vec2 vUv;
  varying vec3 vWorldNormal;
  varying vec3 vWorldPos;
  varying vec3 vLocalPos;
  void main() {
    vUv = uv;
    vLocalPos = normalize(position);
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    vWorldNormal = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const GLOBE_FRAG = `
  uniform sampler2D uColorTex;
  uniform sampler2D uNormalTex;
  uniform float uNormalStrength;
  uniform sampler2D uTileIdTex;
  uniform float uHasTileTex;
  uniform float uShowTileGrid;
  uniform float uShowGrid;
  uniform float uSelectedTileId;
  uniform float uHoveredTileId;
  uniform vec2 uSelectedUv;
  uniform vec3 uLightDir;
  uniform vec3 uStarColor;
  uniform vec3 uAtmoColor;
  uniform float uHasAtmo;
  uniform float uIsNoSurface;
  varying vec2 vUv;
  varying vec3 vWorldNormal;
  varying vec3 vWorldPos;
  varying vec3 vLocalPos;

  float decodeTileId(vec2 uv) {
    vec4 s = texture2D(uTileIdTex, uv);
    return floor(s.r * 255.0 + 0.5) + floor(s.g * 255.0 + 0.5) * 256.0;
  }

  void main() {
    vec4 center = texture2D(uColorTex, vUv);
    vec3 albedo = center.rgb;

    // Decode OpenGL tangent-space Sobel normal map (+X East, +Y North, +Z Out)
    vec2 texel = vec2(1.0 / 720.0, 1.0 / 360.0);
    vec3 nSample = texture2D(uNormalTex, vUv).xyz * 2.0 - 1.0;
    vec3 N = normalize(vWorldNormal);
    vec3 up = abs(N.y) < 0.99 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0);
    vec3 T = normalize(cross(up, N));
    vec3 B = cross(N, T);
    vec3 Nb = normalize(T * (nSample.x * uNormalStrength) + B * (nSample.y * uNormalStrength) + N * nSample.z);

    // Goldberg hex/pentagon overlay & tile highlights
    if (uShowTileGrid > 0.5 && uHasTileTex > 0.5) {
      vec4 tSample = texture2D(uTileIdTex, vUv);
      float tId = floor(tSample.r * 255.0 + 0.5) + floor(tSample.g * 255.0 + 0.5) * 256.0;
      float borderCode = tSample.b;
      if (tId == uSelectedTileId) {
        albedo = mix(albedo, vec3(0.22, 0.74, 0.97), 0.16);
      } else if (uHoveredTileId >= 0.0 && tId == uHoveredTileId) {
        albedo = mix(albedo, vec3(0.95, 0.98, 1.0), 0.14);
      }
      if (borderCode > 0.25) {
        float tRight = decodeTileId(vec2(fract(vUv.x + texel.x), vUv.y));
        float tDown = decodeTileId(vec2(vUv.x, clamp(vUv.y - texel.y, 0.0, 1.0)));
        bool isPent = borderCode > 0.75;
        vec3 bCol = isPent ? vec3(0.98, 0.75, 0.14) : vec3(0.89, 0.91, 0.94);
        float bA = isPent ? 0.42 : 0.28;
        if (tId == uSelectedTileId || tRight == uSelectedTileId || tDown == uSelectedTileId) {
          bCol = vec3(0.22, 0.74, 0.97);
          bA = 0.90;
        } else if (uHoveredTileId >= 0.0 && (tId == uHoveredTileId || tRight == uHoveredTileId || tDown == uHoveredTileId)) {
          bCol = vec3(1.0);
          bA = 0.65;
        }
        albedo = mix(albedo, bCol, bA);
      }
    }

    if (uShowGrid > 0.5) {
      float lonDist = min(fract(vUv.x * 12.0), 1.0 - fract(vUv.x * 12.0)) / 12.0;
      float latDist = min(fract(vUv.y * 6.0), 1.0 - fract(vUv.y * 6.0)) / 6.0;
      if (lonDist < 0.0018 || latDist < 0.0032) {
        albedo = mix(albedo, vec3(0.38, 0.72, 0.98), 0.30);
      }
    }

    vec3 L = normalize(uLightDir);
    vec3 V = normalize(cameraPosition - vWorldPos);
    vec3 H = normalize(L + V);

    float ndl = max(0.0, dot(Nb, L));
    float spec = pow(max(0.0, dot(Nb, H)), 32.0) * 0.22 * ndl * (1.0 - center.a * 0.7);
    float rim = pow(1.0 - max(0.0, dot(N, V)), 3.2);
    float dayMask = smoothstep(-0.22, 0.45, dot(N, L));

    vec3 sunTint = mix(vec3(1.0), uStarColor, 0.75);
    vec3 ambient = mix(vec3(0.05, 0.07, 0.11), uStarColor * 0.12, 0.35);
    vec3 col = albedo * (ambient + sunTint * ndl * 1.18) + sunTint * spec;
    col += uAtmoColor * sunTint * rim * (uHasAtmo > 0.5 ? 0.52 : 0.06) * (0.12 + 0.88 * dayMask);

    // Selected landing coordinate glowing beacon
    vec2 duv = (vUv - uSelectedUv);
    if (duv.x > 0.5) duv.x -= 1.0;
    if (duv.x < -0.5) duv.x += 1.0;
    duv *= vec2(2.0 * max(0.25, cos((vUv.y - 0.5) * 3.14159)), 1.0);
    float r = length(duv);
    if (r > 0.015 && r < 0.024) col = mix(col, vec3(0.22, 0.74, 0.97), 0.95);
    else if (r < 0.0065) col = mix(col, vec3(1.0), 0.95);

    gl_FragColor = vec4(col, 1.0);
  }
`;

const ATMO_HALO_FRAG = `
  uniform vec3 uColor;
  uniform vec3 uStarColor;
  uniform vec3 uLightDir;
  varying vec3 vWorldNormal;
  varying vec3 vWorldPos;
  void main() {
    vec3 N = normalize(vWorldNormal);
    vec3 V = normalize(cameraPosition - vWorldPos);
    float ndv = max(0.0, dot(-N, V));
    float glow = pow(clamp(ndv / 0.45, 0.0, 1.0), 3.0);
    float daySide = smoothstep(-0.25, 0.55, dot(N, normalize(uLightDir)));
    vec3 col = mix(uColor, uStarColor, 0.32);
    gl_FragColor = vec4(col, clamp(glow * 0.58 * (0.08 + 0.92 * daySide), 0.0, 0.52));
  }
`;

const RING_VERT = `
  varying vec2 vUv;
  varying vec3 vLocalPos;
  varying vec3 vWorldPos;
  void main() {
    vUv = uv;
    vLocalPos = position;
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const RING_FRAG = `
  uniform vec3 uColor;
  uniform vec3 uStarColor;
  uniform vec3 uLightDir;
  uniform float uInnerR;
  uniform float uOuterR;
  varying vec2 vUv;
  varying vec3 vLocalPos;
  varying vec3 vWorldPos;
  void main() {
    float r = length(vUv - vec2(0.5)) * 2.0;
    float rMin = uInnerR / uOuterR;
    float t = (r - rMin) / max(0.01, 1.0 - rMin);
    if (t < 0.0 || t > 1.0) discard;
    float bands = 0.55 + 0.45 * sin(t * 48.0) * cos(t * 17.0);
    float cassini = 1.0 - 0.85 * exp(-pow((t - 0.58) * 26.0, 2.0));
    float fade = smoothstep(0.0, 0.07, t) * smoothstep(1.0, 0.88, t);

    // Planet shadow umbra on night side of rings
    vec3 L = normalize(uLightDir);
    float proj = dot(vWorldPos, L);
    float shadow = 1.0;
    if (proj < 0.0) {
      float perp = length(vWorldPos - L * proj);
      shadow = smoothstep(0.92, 1.05, perp);
    }
    vec3 col = uColor * mix(vec3(1.0), uStarColor, 0.72) * (0.85 + 0.25 * bands) * (0.14 + 0.86 * shadow);
    gl_FragColor = vec4(col, bands * cassini * fade * 0.78);
  }
`;

function uvToCoords(uv: THREE.Vector2): { lat: number; lon: number } {
  const lon = Math.max(-180, Math.min(180, Math.round(uv.x * 360 - 180)));
  const lat = Math.max(-90, Math.min(90, Math.round(uv.y * 180 - 90)));
  return { lat, lon };
}

const GlobeSceneContent: React.FC<SurfaceGlobeWebGLProps> = ({
  surfaceModel,
  planet,
  moon,
  colorTex,
  normalTex,
  tileIdTex,
  showTileGrid,
  showGrid,
  isBlankSurfaceLayer,
  selectedCoords,
  selectedTileId,
  hoveredTileId,
  autoSpin,
  cameraPreset,
  onPickCoords,
  onDoubleClickCoords,
  onHoverCoords,
}) => {
  const ctrlRef = useRef<OrbitControlsImpl | null>(null);
  const { camera } = useThree();
  const goalCamPosRef = useRef<THREE.Vector3 | null>(null);

  const activeBody = moon || planet;
  const isMoon = Boolean(moon);
  const hasRings = Boolean(!isMoon && (planet.rings || surfaceModel.hasRings));
  const pBar = activeBody.pressureBar;
  const hasAtmo = surfaceModel.isNoSurface || (pBar !== null && pBar !== undefined && pBar > 0.005);
  const tiltRad = (Math.max(0, Math.min(90, activeBody.axialTiltDeg ?? 0)) * Math.PI) / 180 * 0.38;

  const lightDir = useMemo(() => new THREE.Vector3(-0.62, 0.28, 0.74).normalize(), []);
  const starColor = useMemo(() => new THREE.Color(surfaceModel.starColorHex || '#fff4e6'), [surfaceModel.starColorHex]);
  const atmoColor = useMemo(() => {
    const rgb = surfaceModel.isSupercritical
      ? [72, 162, 248]
      : surfaceModel.isNoSurface
      ? surfaceModel.atmospherePalette.bandLightRgb
      : surfaceModel.atmospherePalette.atmoRgb;
    return new THREE.Color(rgb[0] / 255, rgb[1] / 255, rgb[2] / 255);
  }, [surfaceModel]);

  const starFieldGeo = useMemo(() => {
    const count = 750;
    const pos = new Float32Array(count * 3);
    let s = (surfaceModel.seed ^ 0xc2b2ae35) >>> 0;
    const rand = () => {
      s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
      return s / 4294967296;
    };
    for (let i = 0; i < count; i++) {
      const u = rand() * 2 - 1;
      const th = rand() * Math.PI * 2;
      const sq = Math.sqrt(Math.max(0, 1 - u * u));
      pos[i * 3] = 28 * sq * Math.cos(th);
      pos[i * 3 + 1] = 28 * u;
      pos[i * 3 + 2] = 28 * sq * Math.sin(th);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    return g;
  }, [surfaceModel.seed]);

  const globeMat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: GLOBE_VERT,
        fragmentShader: GLOBE_FRAG,
        uniforms: {
          uColorTex: { value: colorTex },
          uNormalTex: { value: normalTex || DUMMY_NORMAL_TEXTURE },
          uNormalStrength: { value: surfaceModel.isNoSurface ? 0.55 : 1.15 },
          uTileIdTex: { value: tileIdTex || colorTex },
          uHasTileTex: { value: tileIdTex && !isBlankSurfaceLayer ? 1.0 : 0.0 },
          uShowTileGrid: { value: showTileGrid ? 1.0 : 0.0 },
          uShowGrid: { value: showGrid ? 1.0 : 0.0 },
          uSelectedTileId: { value: selectedTileId },
          uHoveredTileId: { value: hoveredTileId },
          uSelectedUv: { value: new THREE.Vector2((selectedCoords.lon + 180) / 360, (selectedCoords.lat + 90) / 180) },
          uLightDir: { value: lightDir.clone() },
          uStarColor: { value: starColor.clone() },
          uAtmoColor: { value: atmoColor.clone() },
          uHasAtmo: { value: hasAtmo ? 1.0 : 0.0 },
          uIsNoSurface: { value: surfaceModel.isNoSurface ? 1.0 : 0.0 },
        },
      }),
    []
  );

  const atmoMat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: GLOBE_VERT,
        fragmentShader: ATMO_HALO_FRAG,
        uniforms: {
          uColor: { value: atmoColor.clone() },
          uStarColor: { value: starColor.clone() },
          uLightDir: { value: lightDir.clone() },
        },
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.BackSide,
      }),
    [atmoColor, starColor, lightDir]
  );

  const rInner = planet.ringSystem ? planet.ringSystem.innerRadiusRp : 1.24;
  const rOuter = planet.ringSystem ? Math.min(2.25, planet.ringSystem.outerRadiusRp) : 1.88;
  const ringMat = useMemo(
    () =>
      hasRings
        ? new THREE.ShaderMaterial({
            vertexShader: RING_VERT,
            fragmentShader: RING_FRAG,
            uniforms: {
              uColor: { value: new THREE.Color(surfaceModel.ringColorHex || '#d6c7b2') },
              uStarColor: { value: starColor.clone() },
              uLightDir: { value: lightDir.clone() },
              uInnerR: { value: rInner },
              uOuterR: { value: rOuter },
            },
            transparent: true,
            depthWrite: false,
            side: THREE.DoubleSide,
          })
        : null,
    [hasRings, surfaceModel.ringColorHex, starColor, lightDir, rInner, rOuter]
  );

  useEffect(() => {
    globeMat.uniforms.uColorTex.value = colorTex;
    globeMat.uniforms.uNormalTex.value = normalTex || DUMMY_NORMAL_TEXTURE;
    globeMat.uniforms.uNormalStrength.value = surfaceModel.isNoSurface ? 0.55 : 1.15;
    globeMat.uniforms.uTileIdTex.value = tileIdTex || colorTex;
    globeMat.uniforms.uHasTileTex.value = tileIdTex && !isBlankSurfaceLayer ? 1.0 : 0.0;
    globeMat.uniforms.uShowTileGrid.value = showTileGrid ? 1.0 : 0.0;
    globeMat.uniforms.uShowGrid.value = showGrid ? 1.0 : 0.0;
    globeMat.uniforms.uSelectedTileId.value = selectedTileId;
    globeMat.uniforms.uHoveredTileId.value = hoveredTileId;
    globeMat.uniforms.uSelectedUv.value.set((selectedCoords.lon + 180) / 360, (selectedCoords.lat + 90) / 180);
    globeMat.uniforms.uStarColor.value.copy(starColor);
    globeMat.uniforms.uAtmoColor.value.copy(atmoColor);
    globeMat.uniforms.uHasAtmo.value = hasAtmo ? 1.0 : 0.0;
    globeMat.uniforms.uIsNoSurface.value = surfaceModel.isNoSurface ? 1.0 : 0.0;
  }, [globeMat, colorTex, normalTex, tileIdTex, isBlankSurfaceLayer, showTileGrid, showGrid, selectedTileId, hoveredTileId, selectedCoords, starColor, atmoColor, hasAtmo, surfaceModel.isNoSurface]);

  useEffect(() => {
    if (cameraPreset.nonce === 0) return;
    const dist = camera.position.length() || (hasRings ? 3.8 : 3.0);
    if (cameraPreset.mode === 'dayside') {
      goalCamPosRef.current = lightDir.clone().multiplyScalar(dist);
    } else if (cameraPreset.mode === 'night') {
      goalCamPosRef.current = lightDir.clone().multiplyScalar(-dist);
    } else {
      goalCamPosRef.current = new THREE.Vector3(0, 0.25, dist).normalize().multiplyScalar(dist);
    }
  }, [cameraPreset, camera, lightDir, hasRings]);

  useFrame((_, delta) => {
    const goal = goalCamPosRef.current;
    if (goal && ctrlRef.current) {
      const k = 1 - Math.exp(-Math.min(delta, 0.05) * 6.5);
      camera.position.lerp(goal, k);
      ctrlRef.current.update();
      if (camera.position.distanceTo(goal) < 0.015) goalCamPosRef.current = null;
    }
  });

  useEffect(() => () => starFieldGeo.dispose(), [starFieldGeo]);
  useEffect(() => () => globeMat.dispose(), [globeMat]);
  useEffect(() => () => atmoMat.dispose(), [atmoMat]);
  useEffect(() => () => ringMat?.dispose(), [ringMat]);

  const handleMove = (e: ThreeEvent<PointerEvent>) => {
    if (e.uv) onHoverCoords(uvToCoords(e.uv));
  };
  const handleClick = (e: ThreeEvent<MouseEvent>) => {
    if (e.delta > 4 || !e.uv) return;
    onPickCoords(uvToCoords(e.uv));
  };
  const handleDblClick = (e: ThreeEvent<MouseEvent>) => {
    if (!e.uv) return;
    onDoubleClickCoords(uvToCoords(e.uv));
  };

  return (
    <>
      <color attach="background" args={['#02050c']} />
      <points geometry={starFieldGeo}>
        <pointsMaterial color="#cbd5e1" size={1.15} transparent opacity={0.62} sizeAttenuation={false} />
      </points>

      <group rotation={[0, 0, tiltRad]}>
        <mesh
          rotation={[0, -Math.PI / 2, 0]}
          material={globeMat}
          onPointerMove={handleMove}
          onPointerOut={() => onHoverCoords(null)}
          onClick={handleClick}
          onDoubleClick={handleDblClick}
        >
          <sphereGeometry args={[1, 96, 64]} />
        </mesh>

        {hasAtmo && (
          <mesh material={atmoMat} raycast={() => null}>
            <sphereGeometry args={[1.075, 64, 48]} />
          </mesh>
        )}

        {ringMat && (
          <mesh rotation={[Math.PI * 0.5, 0, 0]} material={ringMat} raycast={() => null}>
            <planeGeometry args={[rOuter * 2, rOuter * 2]} />
          </mesh>
        )}
      </group>

      <OrbitControls
        ref={ctrlRef}
        makeDefault
        enableDamping
        dampingFactor={0.07}
        enablePan={false}
        autoRotate={autoSpin}
        autoRotateSpeed={1.6}
        minDistance={1.55}
        maxDistance={5.4}
        onStart={() => {
          goalCamPosRef.current = null;
        }}
      />
    </>
  );
};

export const SurfaceGlobeWebGL: React.FC<SurfaceGlobeWebGLProps> = (props) => {
  const isMoon = Boolean(props.moon);
  const hasRings = Boolean(!isMoon && (props.planet.rings || props.surfaceModel.hasRings));
  return (
    <Canvas
      className={props.className || 'h-80 sm:h-96 w-full block rounded-lg border border-slate-800/80 shadow-2xl cursor-grab'}
      camera={{ position: [0, 0.2, hasRings ? 3.8 : 3.05], fov: 40, near: 0.1, far: 100 }}
      dpr={[1, 2]}
      gl={{ antialias: true, preserveDrawingBuffer: true, powerPreference: 'high-performance' }}
      onCreated={({ gl }) => props.onCanvasReady?.(gl.domElement)}
    >
      <GlobeSceneContent {...props} />
    </Canvas>
  );
};
