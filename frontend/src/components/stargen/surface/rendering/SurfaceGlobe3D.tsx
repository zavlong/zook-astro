/**
 * Zook Astro — Full-Bleed 60fps WebGPU 3D Planetary Surface Globe (`SurfaceGlobe3D`)
 *
 * Persistent zero-recompile WebGPU sphere textured live from `baseMapPixels` with
 * the shared module-level TSL planetary surface material:
 * - `displayLayer: u32` (`0..4`)
 * - `cloudCoverage: f32` (`0..1`)
 * - `overlayFlags: u32` bitmask (`HEX_TILES = 1 << 0`, `GRID = 1 << 1`)
 *
 * Materials and textures are allocated ONCE per mount and updated in-place so
 * switching layers, clouds, overlays, worlds, or views never disposes/recreates
 * TSL materials or recompiles WGSL pipelines.
 */

import React, { useEffect, useMemo, useRef } from 'react';
import { type ThreeEvent, useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { TrackpadOrbitControls } from '../../../../core/rendering/TrackpadOrbitControls';
import type { RealisticPlanetBody } from '../../../../core/data/starSystemData';
import type { RealisticMoon } from '../../../../types/astrophysics';
import type { PlanetarySurfaceModel, SurfaceDisplayLayer } from '../data/surfaceModelData';
import {
  WebGPUCanvas,
  createInstancedStarfield,
  createTSLPlanetAtmosphereMaterial,
  createTSLPlanetMaterial,
  createTSLPlanetRingMaterial,
} from '../../../../core/rendering/webgpu';

export type SurfaceGlobeLightingPreset = 'dayside' | 'term' | 'night';

export interface SurfaceGlobe3DProps {
  surfaceModel: PlanetarySurfaceModel | null;
  baseMapPixels: Uint8ClampedArray | null;
  layerWidth?: number;
  layerHeight?: number;
  planet: RealisticPlanetBody;
  moon?: RealisticMoon | null;
  displayLayer: SurfaceDisplayLayer;
  cloudCoverage: number;
  overlayFlags: number;
  selectedCoords: { lat: number; lon: number };
  lightingPreset: SurfaceGlobeLightingPreset;
  autoSpin: boolean;
  active?: boolean;
  onSelectCoords: (coords: { lat: number; lon: number }) => void;
  onDoubleClickCoords: (coords: { lat: number; lon: number }) => void;
  onUserInteract?: () => void;
  className?: string;
}

const PLANET_RADIUS = 1.0;
const DRAG_TOLERANCE_PX = 14;
const DOUBLE_TAP_WINDOW_MS = 450;

const LIGHTING_SUN_POSITIONS: Record<SurfaceGlobeLightingPreset, THREE.Vector3> = {
  dayside: new THREE.Vector3(24, 10, 14),
  term: new THREE.Vector3(4, 5, 28),
  night: new THREE.Vector3(-24, 5, -10),
};

function rgbToHex(rgb: [number, number, number]): string {
  const h = (v: number) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0');
  return `#${h(rgb[0])}${h(rgb[1])}${h(rgb[2])}`;
}

function latLonToLocalVec3(lat: number, lon: number, r: number): THREE.Vector3 {
  const phi = ((lon + 180) / 360) * Math.PI * 2;
  const theta = (1 - (lat + 90) / 180) * Math.PI;
  const sinT = Math.sin(theta);
  return new THREE.Vector3(-r * Math.cos(phi) * sinT, r * Math.cos(theta), r * Math.sin(phi) * sinT);
}

function localUnitVecToLatLon(localDir: THREE.Vector3): { lat: number; lon: number } {
  const latRaw = (Math.asin(Math.max(-1, Math.min(1, localDir.y))) * 180) / Math.PI;
  let phi = Math.atan2(localDir.z, -localDir.x);
  if (phi < 0) phi += Math.PI * 2;
  return {
    lat: Math.round(Math.max(-90, Math.min(90, latRaw))),
    lon: Math.round(Math.max(-180, Math.min(180, (phi / (Math.PI * 2)) * 360 - 180))),
  };
}

function paintDiffuseCanvas(
  canvas: HTMLCanvasElement,
  pixels: Uint8ClampedArray | null,
  width: number,
  height: number
): void {
  if (canvas.width !== width) canvas.width = width;
  if (canvas.height !== height) canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  if (pixels && pixels.length === width * height * 4) {
    const img = ctx.createImageData(width, height);
    img.data.set(pixels);
    ctx.putImageData(img, 0, 0);
    return;
  }
  const grad = ctx.createLinearGradient(0, 0, 0, height);
  grad.addColorStop(0, '#1e293b');
  grad.addColorStop(0.5, '#0f2942');
  grad.addColorStop(1, '#1e293b');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, width, height);
}

function writeSpecularData(
  data: Uint8Array,
  surfaceModel: PlanetarySurfaceModel | null
): void {
  const w = 360;
  const h = 180;
  const oceanGlint = Boolean(surfaceModel?.hasLiquid && !surfaceModel?.isNoSurface);

  if (oceanGlint && surfaceModel) {
    const sea = surfaceModel.seaLevelNormalized;
    const hyps = surfaceModel.hypsometry;
    for (let y = 0; y < h; y++) {
      const srcRow = (h - 1 - y) * w;
      const dstRow = y * w;
      for (let x = 0; x < w; x++) {
        const spec = hyps[srcRow + x] < sea ? 210 : 12;
        const idx = (dstRow + x) * 4;
        data[idx] = data[idx + 1] = data[idx + 2] = spec;
        data[idx + 3] = 255;
      }
    }
    return;
  }

  for (let i = 0; i < w * h; i++) {
    const idx = i * 4;
    data[idx] = data[idx + 1] = data[idx + 2] = 14;
    data[idx + 3] = 255;
  }
}

function paintCloudCanvas(
  canvas: HTMLCanvasElement,
  surfaceModel: PlanetarySurfaceModel | null
): void {
  const w = 360;
  const h = 180;
  if (canvas.width !== w) canvas.width = w;
  if (canvas.height !== h) canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  if (!surfaceModel || surfaceModel.isNoSurface) {
    ctx.clearRect(0, 0, w, h);
    return;
  }

  const img = ctx.createImageData(w, h);
  const out = img.data;
  const [cr, cg, cb] = surfaceModel.atmospherePalette.cloudRgb;
  const grid = surfaceModel.cloudGrid;
  for (let i = 0; i < w * h; i++) {
    const idx = i * 4;
    out[idx] = cr;
    out[idx + 1] = cg;
    out[idx + 2] = cb;
    out[idx + 3] = Math.round(Math.pow(Math.max(0, Math.min(1, grid[i] ?? 0)), 0.85) * 235);
  }
  ctx.putImageData(img, 0, 0);
}

const DeepSpaceStarfield: React.FC = () => {
  const starfield = useMemo(() => {
    const count = 1400;
    const positions = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);
    const sizes = new Float32Array(count);
    let s = 0x2c1b3c6d;
    const rand = () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
    for (let i = 0; i < count; i++) {
      const u = rand() * 2 - 1;
      const th = rand() * Math.PI * 2;
      const r = 95 + rand() * 45;
      const sq = Math.sqrt(Math.max(0, 1 - u * u));
      positions[i * 3] = r * sq * Math.cos(th);
      positions[i * 3 + 1] = r * u;
      positions[i * 3 + 2] = r * sq * Math.sin(th);
      const b = 0.35 + rand() * 0.55;
      colors[i * 3] = b * (0.86 + rand() * 0.14);
      colors[i * 3 + 1] = b * 0.92;
      colors[i * 3 + 2] = b * (0.92 + rand() * 0.08);
      sizes[i] = 0.8 + rand() * 1.1;
    }
    const sf = createInstancedStarfield({
      positions, colors, sizes, count,
      style: 'soft-glow', opacity: 0.78, distanceScale: 124,
      minDistance: 20, minPixelSize: 1.2, maxPixelSize: 2.8,
    });
    sf.sprite.raycast = () => null;
    return sf;
  }, []);

  useEffect(() => () => starfield.dispose(), [starfield]);
  return <primitive object={starfield.sprite} renderOrder={-5} raycast={() => null} />;
};

const CoordPinBeacon: React.FC<{ coords: { lat: number; lon: number } }> = ({ coords }) => {
  const { position, quaternion } = useMemo(() => {
    const pos = latLonToLocalVec3(coords.lat, coords.lon, PLANET_RADIUS * 1.007);
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), pos.clone().normalize());
    return { position: pos, quaternion: q };
  }, [coords.lat, coords.lon]);

  const res = useMemo(() => ({
    coreGeo: new THREE.SphereGeometry(0.017, 14, 14),
    ringGeo: new THREE.RingGeometry(0.028, 0.04, 32),
    spireGeo: new THREE.CylinderGeometry(0.0025, 0.006, 0.09, 8, 1, true),
    coreMat: new THREE.MeshBasicMaterial({ color: '#58c4ff', depthWrite: false }),
    ringMat: new THREE.MeshBasicMaterial({
      color: '#f5b84c', transparent: true, opacity: 0.9,
      blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
    }),
    spireMat: new THREE.MeshBasicMaterial({
      color: '#58c4ff', transparent: true, opacity: 0.6,
      blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
    }),
  }), []);

  useEffect(() => () => {
    res.coreGeo.dispose(); res.ringGeo.dispose(); res.spireGeo.dispose();
    res.coreMat.dispose(); res.ringMat.dispose(); res.spireMat.dispose();
  }, [res]);

  return (
    <group position={position} quaternion={quaternion}>
      <mesh geometry={res.coreGeo} material={res.coreMat} raycast={() => null} />
      <mesh geometry={res.ringGeo} material={res.ringMat} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.003, 0]} raycast={() => null} />
      <mesh geometry={res.spireGeo} material={res.spireMat} position={[0, 0.048, 0]} raycast={() => null} />
    </group>
  );
};

interface GlobeSceneProps extends Omit<SurfaceGlobe3DProps, 'className'> {
  layerWidth: number;
  layerHeight: number;
  active: boolean;
}

const SurfaceGlobeScene: React.FC<GlobeSceneProps> = ({
  surfaceModel, baseMapPixels, layerWidth, layerHeight,
  planet, moon, displayLayer, cloudCoverage, overlayFlags,
  selectedCoords, lightingPreset, autoSpin, active,
  onSelectCoords, onDoubleClickCoords, onUserInteract,
}) => {
  const spinGroupRef = useRef<THREE.Group | null>(null);
  const planetMeshRef = useRef<THREE.Mesh | null>(null);
  const pointerDownRef = useRef<{ x: number; y: number } | null>(null);
  const lastTapRef = useRef<number>(0);
  const elapsedRef = useRef<number>(0);

  // Persistent GPU textures — allocated once per mount, updated strictly in-place.
  const diffuseBundle = useMemo(() => {
    const canvas = document.createElement('canvas');
    paintDiffuseCanvas(canvas, null, layerWidth, layerHeight);
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.ClampToEdgeWrapping;
    texture.anisotropy = 4;
    return { canvas, texture };
  }, [layerWidth, layerHeight]);

  const specularBundle = useMemo(() => {
    const data = new Uint8Array(360 * 180 * 4);
    writeSpecularData(data, null);
    const texture = new THREE.DataTexture(data, 360, 180, THREE.RGBAFormat);
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.ClampToEdgeWrapping;
    texture.minFilter = texture.magFilter = THREE.LinearFilter;
    texture.needsUpdate = true;
    return { data, texture };
  }, []);

  const cloudBundle = useMemo(() => {
    const canvas = document.createElement('canvas');
    paintCloudCanvas(canvas, null);
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.ClampToEdgeWrapping;
    texture.anisotropy = 4;
    texture.needsUpdate = true;
    return { canvas, texture };
  }, []);

  useEffect(() => () => {
    diffuseBundle.texture.dispose();
    specularBundle.texture.dispose();
    cloudBundle.texture.dispose();
  }, [diffuseBundle, specularBundle, cloudBundle]);

  useEffect(() => {
    paintDiffuseCanvas(diffuseBundle.canvas, baseMapPixels, layerWidth, layerHeight);
    diffuseBundle.texture.needsUpdate = true;
  }, [diffuseBundle, baseMapPixels, layerWidth, layerHeight]);

  useEffect(() => {
    writeSpecularData(specularBundle.data, surfaceModel);
    specularBundle.texture.needsUpdate = true;
    paintCloudCanvas(cloudBundle.canvas, surfaceModel);
    cloudBundle.texture.needsUpdate = true;
  }, [surfaceModel, specularBundle, cloudBundle]);

  const planetType = useMemo(() => {
    if (surfaceModel?.isMoltenWorld) return 'Lava';
    if (surfaceModel?.isGasGiant || surfaceModel?.isIceGiant) return 'Gas Giant';
    if (surfaceModel?.hasLiquid) return 'Habitable Ocean';
    if (surfaceModel?.isIcyWorld) return 'Ice';
    return moon ? moon.moonClass : planet.planetClass;
  }, [surfaceModel, planet.planetClass, moon]);

  const starColorHex = surfaceModel?.starColorHex || planet.hostStarColorHex || '#fff4e6';
  const sunPos = LIGHTING_SUN_POSITIONS[lightingPreset];

  // Persistent shared-pipeline TSL material — NEVER disposed/recreated on state switches.
  const planetMatHandle = useMemo(
    () => createTSLPlanetMaterial({
      diffuseTexture: diffuseBundle.texture,
      specularTexture: specularBundle.texture,
      cloudTexture: cloudBundle.texture,
      cloudCoverage: 0,
      cloudSpeed: 0.012,
      displayLayer: 0,
      overlayFlags: 0,
      starColorHex: '#fff4e6',
      planetType: 'Terrestrial',
      sunPosition: LIGHTING_SUN_POSITIONS.dayside,
    }),
    [diffuseBundle.texture, specularBundle.texture, cloudBundle.texture]
  );
  useEffect(() => () => planetMatHandle.dispose(), [planetMatHandle]);

  useEffect(() => {
    planetMatHandle.uniforms.displayLayer.value = displayLayer >>> 0;
  }, [planetMatHandle, displayLayer]);

  useEffect(() => {
    planetMatHandle.uniforms.cloudCoverage.value = surfaceModel?.isNoSurface ? 0 : cloudCoverage;
  }, [planetMatHandle, surfaceModel?.isNoSurface, cloudCoverage]);

  useEffect(() => {
    planetMatHandle.uniforms.overlayFlags.value = overlayFlags >>> 0;
  }, [planetMatHandle, overlayFlags]);

  useEffect(() => {
    planetMatHandle.uniforms.starColor.value.set(starColorHex);
  }, [planetMatHandle, starColorHex]);

  useEffect(() => {
    planetMatHandle.setPlanetType(planetType);
  }, [planetMatHandle, planetType]);

  useEffect(() => {
    planetMatHandle.updateSunPosition(sunPos);
  }, [planetMatHandle, sunPos]);

  // Persistent Rayleigh atmosphere halo shell — updated in-place.
  const atmoHandle = useMemo(
    () => createTSLPlanetAtmosphereMaterial('#58acfc', 0.4, LIGHTING_SUN_POSITIONS.dayside),
    []
  );
  useEffect(() => () => atmoHandle.dispose(), [atmoHandle]);

  const pBar = (moon || planet).pressureBar;
  const hasAtmo = Boolean(surfaceModel?.isNoSurface) || (pBar !== null && pBar !== undefined && pBar > 0.005);

  useEffect(() => {
    const rgb: [number, number, number] = surfaceModel?.isSupercritical
      ? [72, 162, 248]
      : surfaceModel?.isNoSurface
        ? surfaceModel.atmospherePalette.bandLightRgb
        : surfaceModel && surfaceModel.atmospherePalette.atmoRgb.reduce((a, b) => a + b, 0) > 30
          ? surfaceModel.atmospherePalette.atmoRgb
          : [88, 172, 252];
    const opacity = surfaceModel?.isNoSurface
      ? 0.82
      : Math.min(0.88, Math.max(0.28, 0.3 + cloudCoverage * 0.6));
    atmoHandle.uniforms.color.value.set(rgbToHex(rgb));
    atmoHandle.uniforms.opacity.value = opacity;
  }, [atmoHandle, surfaceModel, cloudCoverage]);

  useEffect(() => {
    atmoHandle.uniforms.lightDir.value.copy(sunPos).normalize();
  }, [atmoHandle, sunPos]);

  const hasRings = Boolean(!moon && (planet.rings || planet.ringSystem || surfaceModel?.hasRings));
  const ringBundle = useMemo(() => {
    if (!hasRings) return null;
    const innerR = Math.max(1.22, Math.min(1.65, planet.ringSystem?.innerRadiusRp ?? surfaceModel?.ringInnerRp ?? 1.28));
    const outerR = Math.max(innerR + 0.35, Math.min(2.45, planet.ringSystem?.outerRadiusRp ?? surfaceModel?.ringOuterRp ?? 2.05));
    const tau = planet.ringSystem?.opticalDepth ?? surfaceModel?.ringTau ?? 0.55;
    const opacity = Math.max(0.28, Math.min(0.82, 0.25 + Math.sqrt(Math.min(1.5, tau)) * 0.45));
    return {
      geo: new THREE.RingGeometry(innerR, outerR, 128),
      handle: createTSLPlanetRingMaterial(surfaceModel?.ringColorHex || '#d8c9b0', opacity, innerR, outerR),
    };
  }, [hasRings, planet.ringSystem, surfaceModel?.ringInnerRp, surfaceModel?.ringOuterRp, surfaceModel?.ringTau, surfaceModel?.ringColorHex]);
  useEffect(() => () => { ringBundle?.geo.dispose(); ringBundle?.handle.dispose(); }, [ringBundle]);

  const sphereGeos = useMemo(() => ({
    planet: new THREE.SphereGeometry(PLANET_RADIUS, 64, 64),
    atmo: new THREE.SphereGeometry(PLANET_RADIUS * 1.045, 48, 48),
  }), []);
  useEffect(() => () => {
    sphereGeos.planet.dispose();
    sphereGeos.atmo.dispose();
  }, [sphereGeos]);

  const axialTiltRad = useMemo(() => {
    const rawDeg = (moon ? moon.axialTiltDeg : planet.axialTiltDeg) ?? 0;
    const clamped = hasRings ? Math.max(12, Math.min(32, Math.abs(rawDeg) || 18)) : Math.min(28, Math.abs(rawDeg));
    return (clamped * Math.PI) / 180;
  }, [planet.axialTiltDeg, moon, hasRings]);

  useFrame((_, delta) => {
    if (!active) return;
    const dt = Math.min(delta, 0.05);
    if (autoSpin && spinGroupRef.current) spinGroupRef.current.rotation.y += dt * 0.14;
    if (cloudCoverage > 0.001) {
      elapsedRef.current += dt;
      planetMatHandle.updateTime(elapsedRef.current);
    }
  });

  const handlePointerDown = (e: ThreeEvent<PointerEvent>) => {
    pointerDownRef.current = { x: e.clientX, y: e.clientY };
  };

  const handleClick = (e: ThreeEvent<MouseEvent>) => {
    const down = pointerDownRef.current;
    pointerDownRef.current = null;
    if (down && Math.hypot(e.clientX - down.x, e.clientY - down.y) > DRAG_TOLERANCE_PX) return;
    const mesh = planetMeshRef.current;
    if (!mesh) return;
    e.stopPropagation();

    const coords = localUnitVecToLatLon(mesh.worldToLocal(e.point.clone()).normalize());
    onSelectCoords(coords);

    const now = performance.now();
    if (now - lastTapRef.current <= DOUBLE_TAP_WINDOW_MS) {
      lastTapRef.current = 0;
      onDoubleClickCoords(coords);
    } else {
      lastTapRef.current = now;
    }
  };

  return (
    <>
      <color attach="background" args={['#02040a']} />
      <DeepSpaceStarfield />

      <group rotation={[0, 0, axialTiltRad]}>
        <group ref={spinGroupRef}>
          <mesh
            ref={planetMeshRef}
            geometry={sphereGeos.planet}
            material={planetMatHandle.material}
            onPointerDown={handlePointerDown}
            onClick={handleClick}
          >
            <CoordPinBeacon coords={selectedCoords} />
          </mesh>
        </group>
        <mesh geometry={sphereGeos.atmo} material={atmoHandle.material} visible={hasAtmo} raycast={() => null} />
        {ringBundle && (
          <mesh geometry={ringBundle.geo} material={ringBundle.handle.material} rotation={[-Math.PI / 2, 0, 0]} raycast={() => null} />
        )}
      </group>

      <TrackpadOrbitControls
        enabled={active}
        enableDamping
        dampingFactor={0.07}
        enablePan={false}
        minDistance={1.55}
        maxDistance={hasRings ? 7.0 : 5.5}
        rotateSpeed={0.65}
        zoomSpeed={0.85}
        onInteract={onUserInteract}
      />
    </>
  );
};

export const SurfaceGlobe3D: React.FC<SurfaceGlobe3DProps> = ({
  layerWidth = 720,
  layerHeight = 360,
  active = true,
  className,
  ...rest
}) => (
  <div className={className ? `w-full h-full ${className}` : 'w-full h-full'}>
    <WebGPUCanvas
      frameloop={active ? 'always' : 'never'}
      dpr={[1, 1.5]}
      antialias
      camera={{ position: [3.25, 0.75, 0.65], fov: 38, near: 0.05, far: 1500 }}
    >
      <SurfaceGlobeScene {...rest} active={active} layerWidth={layerWidth} layerHeight={layerHeight} />
    </WebGPUCanvas>
  </div>
);
