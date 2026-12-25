/**
 * Zook Astro — WebGPU / TSL 3D Planetary Globe Renderer
 *
 * Uses `WebGPURenderer` (automatic WebGL2 fallback) + `three/tsl` NodeMaterials
 * with true Sobel tangent-space normal maps (`normalTex`), host-star blackbody
 * sunlight shading, Goldberg hex/pentagon overlay, lat/lon graticule, Fresnel
 * atmospheric scattering halo, Cassini rings with planet shadow umbra, and OrbitControls.
 */

import React, { useEffect, useMemo, useRef } from 'react';
import { Canvas, ThreeEvent, useFrame, useThree } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib';
import * as THREE from 'three';
import { MeshBasicNodeMaterial } from 'three/webgpu';
import {
  abs,
  cameraPosition,
  clamp,
  cos,
  cross,
  dot,
  exp,
  float,
  floor,
  fract,
  length,
  max,
  min,
  mix,
  normalWorld,
  positionWorld,
  pow,
  sin,
  smoothstep,
  step,
  texture,
  uniform,
  uv,
  vec2,
  vec3,
} from 'three/tsl';
import { createWebGPURenderer } from '../../../../core/rendering/webgpuRenderer';
import type { RealisticPlanetBody } from '../../../../core/generation/realisticStarGen';
import type { RealisticMoon } from '../../../../types/astrophysics';
import type { PlanetarySurfaceModel } from '../data/surfaceModelData';

export interface SurfaceGlobeWebGLProps {
  surfaceModel: PlanetarySurfaceModel;
  planet: RealisticPlanetBody;
  moon: RealisticMoon | null | undefined;
  colorTex: THREE.DataTexture;
  normalTex: THREE.DataTexture;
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

function uvToCoords(u: THREE.Vector2): { lat: number; lon: number } {
  const lon = Math.max(-180, Math.min(180, Math.round(u.x * 360 - 180)));
  const lat = Math.max(-90, Math.min(90, Math.round(u.y * 180 - 90)));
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

  const { globeMat, uniforms } = useMemo(() => {
    const uShowTileGrid = uniform(showTileGrid ? 1.0 : 0.0);
    const uShowGrid = uniform(showGrid ? 1.0 : 0.0);
    const uSelectedTileId = uniform(selectedTileId);
    const uHoveredTileId = uniform(hoveredTileId);
    const uSelectedUv = uniform(
      new THREE.Vector2((selectedCoords.lon + 180) / 360, (selectedCoords.lat + 90) / 180)
    );
    const uLightDir = uniform(lightDir.clone());
    const uStarColor = uniform(starColor.clone());
    const uAtmoColor = uniform(atmoColor.clone());
    const uHasAtmo = uniform(hasAtmo ? 1.0 : 0.0);
    const uNormalStrength = uniform(surfaceModel.isNoSurface ? 0.55 : 1.15);

    const vUv = uv();
    const center = texture(colorTex, vUv);
    let albedo = center.rgb;

    // Decode OpenGL tangent-space normal map (+X East, +Y North, +Z Out)
    const nSample = texture(normalTex, vUv).xyz.mul(2.0).sub(1.0);
    const N = normalWorld.normalize();
    const up = vec3(0.0, 1.0, 0.0);
    const altUp = vec3(1.0, 0.0, 0.0);
    const useAlt = step(float(0.99), abs(N.y));
    const T = cross(mix(up, altUp, useAlt), N).normalize();
    const B = cross(N, T);
    const Nb = T.mul(nSample.x.mul(uNormalStrength))
      .add(B.mul(nSample.y.mul(uNormalStrength)))
      .add(N.mul(nSample.z))
      .normalize();

    if (tileIdTex && !isBlankSurfaceLayer) {
      const tSample = texture(tileIdTex, vUv);
      const tId = floor(tSample.r.mul(255.0).add(0.5)).add(
        floor(tSample.g.mul(255.0).add(0.5)).mul(256.0)
      );
      const borderCode = tSample.b;

      const sRight = texture(tileIdTex, vec2(fract(vUv.x.add(1.0 / 720.0)), vUv.y));
      const tRight = floor(sRight.r.mul(255.0).add(0.5)).add(
        floor(sRight.g.mul(255.0).add(0.5)).mul(256.0)
      );
      const sDown = texture(tileIdTex, vec2(vUv.x, clamp(vUv.y.sub(1.0 / 360.0), 0.0, 1.0)));
      const tDown = floor(sDown.r.mul(255.0).add(0.5)).add(
        floor(sDown.g.mul(255.0).add(0.5)).mul(256.0)
      );

      const isSel = step(abs(tId.sub(uSelectedTileId)), float(0.4));
      const isHov = step(float(0.0), uHoveredTileId).mul(
        step(abs(tId.sub(uHoveredTileId)), float(0.4))
      );

      const tinted = mix(
        mix(albedo, vec3(0.95, 0.98, 1.0), isHov.mul(0.14)),
        vec3(0.22, 0.74, 0.97),
        isSel.mul(0.16)
      );

      const isBorder = step(float(0.25), borderCode);
      const isPent = step(float(0.75), borderCode);
      const selEdge = max(
        isSel,
        max(
          step(abs(tRight.sub(uSelectedTileId)), float(0.4)),
          step(abs(tDown.sub(uSelectedTileId)), float(0.4))
        )
      );
      const hovEdge = step(float(0.0), uHoveredTileId).mul(
        max(
          isHov,
          max(
            step(abs(tRight.sub(uHoveredTileId)), float(0.4)),
            step(abs(tDown.sub(uHoveredTileId)), float(0.4))
          )
        )
      );

      const bColBase = mix(vec3(0.89, 0.91, 0.94), vec3(0.98, 0.75, 0.14), isPent);
      const bAlphaBase = mix(float(0.28), float(0.42), isPent);
      const bCol = mix(mix(bColBase, vec3(1.0), hovEdge), vec3(0.22, 0.74, 0.97), selEdge);
      const bAlpha = mix(mix(bAlphaBase, float(0.65), hovEdge), float(0.90), selEdge);
      albedo = mix(albedo, mix(tinted, bCol, isBorder.mul(bAlpha)), uShowTileGrid);
    }

    const lonDist = min(fract(vUv.x.mul(12.0)), fract(vUv.x.mul(12.0)).oneMinus()).div(12.0);
    const latDist = min(fract(vUv.y.mul(6.0)), fract(vUv.y.mul(6.0)).oneMinus()).div(6.0);
    const gridLine = max(step(lonDist, float(0.0018)), step(latDist, float(0.0032)));
    albedo = mix(albedo, vec3(0.38, 0.72, 0.98), gridLine.mul(0.30).mul(uShowGrid));

    const L = uLightDir.normalize();
    const V = cameraPosition.sub(positionWorld).normalize();
    const H = L.add(V).normalize();

    const ndl = max(0.0, dot(Nb, L));
    const spec = pow(max(1e-4, dot(Nb, H)), 32.0)
      .mul(0.24)
      .mul(ndl)
      .mul(clamp(center.a.mul(0.7).oneMinus(), 0.0, 1.0));
    const rim = pow(max(1e-4, max(0.0, dot(N, V)).oneMinus()), 3.2);
    const dayMask = smoothstep(-0.22, 0.45, dot(N, L));

    const sunTint = mix(vec3(1.0), uStarColor, 0.78);
    const ambient = mix(vec3(0.014, 0.019, 0.032), uStarColor.mul(0.028), 0.35);
    const baseLit = albedo.mul(ambient.add(sunTint.mul(ndl.mul(1.08)))).add(sunTint.mul(spec));
    const atmoLit = baseLit.add(
      uAtmoColor
        .mul(sunTint)
        .mul(rim)
        .mul(mix(float(0.06), float(0.52), uHasAtmo))
        .mul(dayMask.mul(0.88).add(0.12))
    );

    // Selected coordinate beacon (wrap-safe across antimeridian)
    const rawDx = vUv.x.sub(uSelectedUv.x);
    const wrappedDx = rawDx.sub(floor(rawDx.add(0.5)));
    const dUv = vec2(
      wrappedDx.mul(max(float(0.25), cos(vUv.y.sub(0.5).mul(3.14159))).mul(2.0)),
      vUv.y.sub(uSelectedUv.y)
    );
    const r = length(dUv);
    const withRing = mix(atmoLit, vec3(0.22, 0.74, 0.97), step(float(0.015), r).mul(step(r, float(0.024))).mul(0.95));
    const col = mix(withRing, vec3(1.0), step(r, float(0.0065)).mul(0.95));

    const m = new MeshBasicNodeMaterial();
    m.colorNode = col;
    return {
      globeMat: m,
      uniforms: {
        uShowTileGrid,
        uShowGrid,
        uSelectedTileId,
        uHoveredTileId,
        uSelectedUv,
        uStarColor,
        uAtmoColor,
        uHasAtmo,
        uNormalStrength,
      },
    };
  }, [colorTex, normalTex, tileIdTex, isBlankSurfaceLayer]);

  const atmoMat = useMemo(() => {
    const uColor = uniform(atmoColor.clone());
    const uStarColor = uniform(starColor.clone());
    const uLightDir = uniform(lightDir.clone());

    const N = normalWorld.normalize();
    const V = cameraPosition.sub(positionWorld).normalize();
    const ndv = max(0.0, dot(N.negate(), V));
    const glow = pow(clamp(ndv.div(0.45), 1e-4, 1.0), 3.0);
    const daySide = smoothstep(-0.25, 0.55, dot(N, uLightDir.normalize()));

    const m = new MeshBasicNodeMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.BackSide,
    });
    m.colorNode = mix(uColor, uStarColor, 0.32);
    m.opacityNode = clamp(glow.mul(0.58).mul(daySide.mul(0.92).add(0.08)), 0.0, 0.52);
    return m;
  }, [atmoColor, starColor, lightDir]);

  const rInner = planet.ringSystem ? planet.ringSystem.innerRadiusRp : 1.24;
  const rOuter = planet.ringSystem ? Math.min(2.25, planet.ringSystem.outerRadiusRp) : 1.88;
  const ringMat = useMemo(() => {
    if (!hasRings) return null;
    const uColor = uniform(new THREE.Color(surfaceModel.ringColorHex || '#d6c7b2'));
    const uStarColor = uniform(starColor.clone());
    const uLightDir = uniform(lightDir.clone());
    const rMin = rInner / rOuter;

    const r = length(uv().sub(vec2(0.5))).mul(2.0);
    const t = r.sub(rMin).div(Math.max(0.01, 1.0 - rMin));
    const inBand = step(float(0.0), t).mul(step(t, float(1.0)));
    const bands = sin(t.mul(48.0)).mul(cos(t.mul(17.0))).mul(0.45).add(0.55);
    const casD = t.sub(0.58).mul(26.0);
    const cassini = exp(casD.mul(casD).negate()).mul(-0.85).add(1.0);
    const fade = smoothstep(0.0, 0.07, t).mul(smoothstep(1.0, 0.88, t));

    const L = uLightDir.normalize();
    const proj = dot(positionWorld, L);
    const perp = length(positionWorld.sub(L.mul(proj)));
    const shadow = mix(smoothstep(0.92, 1.05, perp), float(1.0), step(float(0.0), proj));

    const m = new MeshBasicNodeMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    m.colorNode = uColor
      .mul(mix(vec3(1.0), uStarColor, 0.72))
      .mul(bands.mul(0.25).add(0.85))
      .mul(shadow.mul(0.86).add(0.14));
    m.opacityNode = inBand.mul(bands).mul(cassini).mul(fade).mul(0.78);
    return m;
  }, [hasRings, surfaceModel.ringColorHex, starColor, lightDir, rInner, rOuter]);

  useEffect(() => {
    uniforms.uShowTileGrid.value = showTileGrid ? 1.0 : 0.0;
    uniforms.uShowGrid.value = showGrid ? 1.0 : 0.0;
    uniforms.uSelectedTileId.value = selectedTileId;
    uniforms.uHoveredTileId.value = hoveredTileId;
    uniforms.uSelectedUv.value.set((selectedCoords.lon + 180) / 360, (selectedCoords.lat + 90) / 180);
    uniforms.uStarColor.value.copy(starColor);
    uniforms.uAtmoColor.value.copy(atmoColor);
    uniforms.uHasAtmo.value = hasAtmo ? 1.0 : 0.0;
    uniforms.uNormalStrength.value = surfaceModel.isNoSurface ? 0.55 : 1.15;
  }, [uniforms, showTileGrid, showGrid, selectedTileId, hoveredTileId, selectedCoords, starColor, atmoColor, hasAtmo, surfaceModel.isNoSurface]);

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
      gl={createWebGPURenderer()}
      onCreated={({ gl }) => props.onCanvasReady?.(gl.domElement)}
    >
      <GlobeSceneContent {...props} />
    </Canvas>
  );
};
