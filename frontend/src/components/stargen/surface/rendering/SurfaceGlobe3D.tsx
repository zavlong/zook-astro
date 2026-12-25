/**
 * Zook Astro — Full-Bleed 60fps WebGPU 3D Planetary Surface Globe (`SurfaceGlobe3D`)
 *
 * Interactive 64×64 WebGPU sphere textured live from `baseMapPixels` with TSL
 * solar-terminator & ocean-specular lighting, outer Rayleigh/Mie atmosphere shell,
 * optional animated cloud deck & planetary ring disc, glowing lat/lon pin beacon,
 * deep-space pinpoint starfield, and exact 3D raycast single/double-tap picking.
 */

import React, { useEffect, useMemo, useRef } from 'react';
import { type ThreeEvent, useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { TrackpadOrbitControls } from '../../../../core/rendering/TrackpadOrbitControls';
import type { RealisticPlanetBody } from '../../../../core/data/starSystemData';
import type { RealisticMoon } from '../../../../types/astrophysics';
import type { PlanetarySurfaceModel, SurfaceMapLayerType } from '../data/surfaceModelData';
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
  activeLayer: SurfaceMapLayerType;
  showCloudsOverlay: boolean;
  selectedCoords: { lat: number; lon: number };
  lightingPreset: SurfaceGlobeLightingPreset;
  autoSpin: boolean;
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

function buildSpecularDataTexture(
  surfaceModel: PlanetarySurfaceModel | null,
  activeLayer: SurfaceMapLayerType
): THREE.DataTexture {
  const w = 360;
  const h = 180;
  const data = new Uint8Array(w * h * 4);
  const oceanGlint =
    activeLayer === 'satellite' && Boolean(surfaceModel?.hasLiquid && !surfaceModel?.isNoSurface);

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
  } else {
    for (let i = 0; i < w * h; i++) {
      const idx = i * 4;
      data[idx] = data[idx + 1] = data[idx + 2] = 14;
      data[idx + 3] = 255;
    }
  }

  const tex = new THREE.DataTexture(data, w, h, THREE.RGBAFormat);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.minFilter = tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

function buildCloudCanvasTexture(surfaceModel: PlanetarySurfaceModel): THREE.CanvasTexture {
  const w = 360, h = 180;
  const canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const img = ctx.createImageData(w, h);
    const out = img.data;
    const [cr, cg, cb] = surfaceModel.atmospherePalette.cloudRgb;
    const grid = surfaceModel.cloudGrid;
    for (let i = 0; i < w * h; i++) {
      const idx = i * 4;
      out[idx] = cr; out[idx + 1] = cg; out[idx + 2] = cb;
      out[idx + 3] = Math.round(Math.pow(Math.max(0, Math.min(1, grid[i] ?? 0)), 1.35) * 255);
    }
    ctx.putImageData(img, 0, 0);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping; tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.anisotropy = 4; tex.needsUpdate = true;
  return tex;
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
}

const SurfaceGlobeScene: React.FC<GlobeSceneProps> = ({
  surfaceModel, baseMapPixels, layerWidth, layerHeight,
  planet, moon, activeLayer, showCloudsOverlay,
  selectedCoords, lightingPreset, autoSpin, onSelectCoords, onDoubleClickCoords, onUserInteract,
}) => {
  const spinGroupRef = useRef<THREE.Group | null>(null);
  const planetMeshRef = useRef<THREE.Mesh | null>(null);
  const cloudMeshRef = useRef<THREE.Mesh | null>(null);
  const pointerDownRef = useRef<{ x: number; y: number } | null>(null);
  const lastTapRef = useRef<number>(0);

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

  useEffect(() => {
    paintDiffuseCanvas(diffuseBundle.canvas, baseMapPixels, layerWidth, layerHeight);
    diffuseBundle.texture.needsUpdate = true;
  }, [diffuseBundle, baseMapPixels, layerWidth, layerHeight]);
  useEffect(() => () => diffuseBundle.texture.dispose(), [diffuseBundle]);

  const specularTex = useMemo(
    () => buildSpecularDataTexture(surfaceModel, activeLayer),
    [surfaceModel, activeLayer]
  );
  useEffect(() => () => specularTex.dispose(), [specularTex]);

  const planetType = useMemo(() => {
    if (surfaceModel?.isMoltenWorld) return 'Lava';
    if (surfaceModel?.isGasGiant || surfaceModel?.isIceGiant) return 'Gas Giant';
    if (surfaceModel?.hasLiquid) return 'Habitable Ocean';
    if (surfaceModel?.isIcyWorld) return 'Ice';
    return moon ? moon.moonClass : planet.planetClass;
  }, [surfaceModel, planet.planetClass, moon]);

  const starColorHex = surfaceModel?.starColorHex || planet.hostStarColorHex || '#fff4e6';
  const sunPos = LIGHTING_SUN_POSITIONS[lightingPreset];

  const planetMatHandle = useMemo(
    () => createTSLPlanetMaterial({
      diffuseTexture: diffuseBundle.texture,
      specularTexture: specularTex,
      starColorHex,
      planetType,
      sunPosition: LIGHTING_SUN_POSITIONS.dayside,
    }),
    [diffuseBundle.texture, specularTex, starColorHex, planetType]
  );
  useEffect(() => { planetMatHandle.updateSunPosition(sunPos); }, [planetMatHandle, sunPos]);
  useEffect(() => () => planetMatHandle.dispose(), [planetMatHandle]);

  const atmoHandle = useMemo(() => {
    const pBar = (moon || planet).pressureBar;
    const hasAtmo = Boolean(surfaceModel?.isNoSurface) || (pBar !== null && pBar !== undefined && pBar > 0.005);
    if (!hasAtmo) return null;
    const rgb: [number, number, number] = surfaceModel?.isSupercritical
      ? [72, 162, 248]
      : surfaceModel?.isNoSurface
        ? surfaceModel.atmospherePalette.bandLightRgb
        : surfaceModel && surfaceModel.atmospherePalette.atmoRgb.reduce((a, b) => a + b, 0) > 30
          ? surfaceModel.atmospherePalette.atmoRgb
          : [88, 172, 252];
    const opacity = surfaceModel?.isNoSurface
      ? 0.82
      : Math.min(0.88, Math.max(0.28, 0.3 + (surfaceModel?.cloudOpacity ?? 0.25) * 0.6));
    return createTSLPlanetAtmosphereMaterial(rgbToHex(rgb), opacity, LIGHTING_SUN_POSITIONS.dayside);
  }, [surfaceModel, planet, moon]);
  useEffect(() => { atmoHandle?.uniforms.lightDir.value.copy(sunPos).normalize(); }, [atmoHandle, sunPos]);
  useEffect(() => () => atmoHandle?.dispose(), [atmoHandle]);

  const hasCloudDeck = Boolean(
    showCloudsOverlay && surfaceModel && surfaceModel.cloudOpacity > 0.01 &&
    !surfaceModel.isNoSurface && activeLayer === 'satellite'
  );
  const cloudBundle = useMemo(() => {
    if (!hasCloudDeck || !surfaceModel) return null;
    const tex = buildCloudCanvasTexture(surfaceModel);
    const mat = new THREE.MeshBasicMaterial({
      map: tex, transparent: true,
      opacity: Math.min(0.42, surfaceModel.cloudOpacity * 0.55),
      depthWrite: false,
    });
    return { tex, mat };
  }, [hasCloudDeck, surfaceModel]);
  useEffect(() => () => { cloudBundle?.tex.dispose(); cloudBundle?.mat.dispose(); }, [cloudBundle]);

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
    clouds: new THREE.SphereGeometry(PLANET_RADIUS * 1.015, 48, 48),
    atmo: new THREE.SphereGeometry(PLANET_RADIUS * 1.045, 48, 48),
  }), []);
  useEffect(() => () => {
    sphereGeos.planet.dispose(); sphereGeos.clouds.dispose(); sphereGeos.atmo.dispose();
  }, [sphereGeos]);

  const axialTiltRad = useMemo(() => {
    const rawDeg = (moon ? moon.axialTiltDeg : planet.axialTiltDeg) ?? 0;
    const clamped = hasRings ? Math.max(12, Math.min(32, Math.abs(rawDeg) || 18)) : Math.min(28, Math.abs(rawDeg));
    return (clamped * Math.PI) / 180;
  }, [planet.axialTiltDeg, moon, hasRings]);

  useFrame((_, delta) => {
    const dt = Math.min(delta, 0.05);
    if (autoSpin && spinGroupRef.current) spinGroupRef.current.rotation.y += dt * 0.14;
    if (cloudMeshRef.current) cloudMeshRef.current.rotation.y += dt * 0.022;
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
          {cloudBundle && (
            <mesh ref={cloudMeshRef} geometry={sphereGeos.clouds} material={cloudBundle.mat} raycast={() => null} />
          )}
        </group>
        {atmoHandle && (
          <mesh geometry={sphereGeos.atmo} material={atmoHandle.material} raycast={() => null} />
        )}
        {ringBundle && (
          <mesh geometry={ringBundle.geo} material={ringBundle.handle.material} rotation={[-Math.PI / 2, 0, 0]} raycast={() => null} />
        )}
      </group>

      <TrackpadOrbitControls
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
  className,
  ...rest
}) => (
  <div className={className ? `w-full h-full ${className}` : 'w-full h-full'}>
    <WebGPUCanvas
      dpr={[1, 1.5]}
      antialias
      camera={{ position: [3.25, 0.75, 0.65], fov: 38, near: 0.05, far: 1500 }}
    >
      <SurfaceGlobeScene {...rest} layerWidth={layerWidth} layerHeight={layerHeight} />
    </WebGPUCanvas>
  </div>
);
