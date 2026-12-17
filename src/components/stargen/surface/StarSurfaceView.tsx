import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import * as THREE from 'three';
import { Flame, Globe, Layers, Maximize2, Minimize2, Pause, Play } from 'lucide-react';
import { RealisticStarNode } from '../../../types/astrophysics';
import { getStarSpectralPalette } from '../../../core/generation/starAssets';
import { fbm2D, ridgedFbm2D } from './terrainNoise';

interface StarSurfaceViewProps {
  star: RealisticStarNode;
  isBlackHole?: boolean;
}

type StarViewMode = 'globe' | 'photosphere';

function buildStarPhotosphereTextures(star: RealisticStarNode, seed: number) {
  const palette = getStarSpectralPalette(star);
  const baseCol = new THREE.Color(palette.baseHex || star.colorHex || '#fff2a1');
  const limbCol = new THREE.Color(palette.limbHex || '#ff9933');
  const spotCol = new THREE.Color(palette.umbraHex || '#4a1808');
  const hotCol = baseCol.clone().lerp(new THREE.Color('#ffffff'), 0.45);

  const w = 360;
  const h = 180;
  const data = new Uint8Array(w * h * 4);
  const bump = new Uint8Array(w * h * 4);

  for (let y = 0; y < h; y++) {
    const lat = 90 - y;
    const absLat = Math.abs(lat);
    for (let x = 0; x < w; x++) {
      const lon = x - 180;
      const idx = (y * w + x) * 4;

      const gran = fbm2D(lon * 0.22, lat * 0.22, seed + 17, 4);
      const superGran = fbm2D(lon * 0.06, lat * 0.06, seed + 73, 3);
      // Sunspot belts between 8° and 34° latitude
      const beltMask = Math.exp(-Math.pow((absLat - 20) / 11, 2));
      const spotNoise = ridgedFbm2D(lon * 0.09, lat * 0.11, seed + 193, 3);
      const isSunspot = beltMask * spotNoise > 0.62;

      let c: THREE.Color;
      let elev = gran * 0.6 + superGran * 0.4;
      if (isSunspot) {
        const umbra = Math.min(1, (beltMask * spotNoise - 0.62) / 0.18);
        c = limbCol.clone().lerp(spotCol, umbra);
        elev = Math.max(0.05, 0.35 - umbra * 0.3);
      } else {
        c = limbCol.clone().lerp(baseCol, Math.min(1, gran * 1.1)).lerp(hotCol, Math.max(0, gran - 0.62) * 1.4);
      }

      data[idx] = Math.round(c.r * 255);
      data[idx + 1] = Math.round(c.g * 255);
      data[idx + 2] = Math.round(c.b * 255);
      data[idx + 3] = 255;

      const bVal = Math.round(Math.max(0, Math.min(1, elev)) * 255);
      bump[idx] = bVal;
      bump[idx + 1] = bVal;
      bump[idx + 2] = bVal;
      bump[idx + 3] = 255;
    }
  }

  const makeTex = (buf: Uint8Array, srgb: boolean) => {
    const tex = new THREE.DataTexture(buf, w, h, THREE.RGBAFormat);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.magFilter = THREE.LinearFilter;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.generateMipmaps = true;
    if (srgb) tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    return tex;
  };

  return {
    surfaceMap: makeTex(data, true),
    bumpMap: makeTex(bump, false),
    palette,
  };
}

function buildPhotosphereChunkGeometry(star: RealisticStarNode, seed: number) {
  const palette = getStarSpectralPalette(star);
  const baseCol = new THREE.Color(palette.baseHex || star.colorHex || '#fff2a1');
  const limbCol = new THREE.Color(palette.limbHex || '#ff8822');
  const spotCol = new THREE.Color(palette.umbraHex || '#3a1004');
  const hotCol = baseCol.clone().lerp(new THREE.Color('#ffffff'), 0.55);

  const N = 100;
  const half = 50;
  const positions = new Float32Array(N * N * 3);
  const colors = new Float32Array(N * N * 3);
  const indices: number[] = [];

  for (let iz = 0; iz < N; iz++) {
    for (let ix = 0; ix < N; ix++) {
      const wx = ix - half;
      const wz = iz - half;
      const vIdx = iz * N + ix;

      const gran = fbm2D(wx * 0.18, wz * 0.18, seed + 17, 4);
      const flareRidge = ridgedFbm2D(wx * 0.08, wz * 0.08, seed + 109, 3);
      const sunspotMask = fbm2D(wx * 0.055 + 11, wz * 0.055 + 23, seed + 223, 3);

      let wy = gran * 8.5 + flareRidge * 6.0;
      let c: THREE.Color;
      if (sunspotMask < 0.34) {
        const u = Math.min(1, (0.34 - sunspotMask) / 0.14);
        wy -= u * 6.5;
        c = limbCol.clone().lerp(spotCol, u);
      } else {
        c = limbCol
          .clone()
          .lerp(baseCol, Math.min(1, gran * 1.15))
          .lerp(hotCol, Math.max(0, flareRidge - 0.55) * 1.6);
      }

      positions[vIdx * 3] = wx;
      positions[vIdx * 3 + 1] = wy - 4;
      positions[vIdx * 3 + 2] = wz;
      colors[vIdx * 3] = c.r;
      colors[vIdx * 3 + 1] = c.g;
      colors[vIdx * 3 + 2] = c.b;
    }
  }

  for (let iz = 0; iz < N - 1; iz++) {
    for (let ix = 0; ix < N - 1; ix++) {
      const a = iz * N + ix;
      const b = a + 1;
      const c = (iz + 1) * N + ix;
      const d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  return geo;
}

const StarSpinGroup: React.FC<{ autoSpin: boolean; children: React.ReactNode }> = ({
  autoSpin,
  children,
}) => {
  const ref = useRef<THREE.Group | null>(null);
  useFrame((_, delta) => {
    if (autoSpin && ref.current) {
      ref.current.rotation.y += delta * 0.25;
    }
  });
  return <group ref={ref}>{children}</group>;
};

const StarCameraControls: React.FC<{ mode: StarViewMode }> = ({ mode }) => {
  const { camera } = useThree();
  const keysRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    const down = (e: KeyboardEvent) => keysRef.current.add(e.code);
    const up = (e: KeyboardEvent) => keysRef.current.delete(e.code);
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
    };
  }, []);

  useFrame((_, delta) => {
    if (mode !== 'photosphere' || keysRef.current.size === 0) return;
    const speed = 18 * Math.min(0.05, delta);
    const fwd = new THREE.Vector3();
    camera.getWorldDirection(fwd);
    fwd.y = 0;
    if (fwd.lengthSq() > 1e-5) fwd.normalize();
    const right = new THREE.Vector3().crossVectors(fwd, camera.up).normalize();
    if (keysRef.current.has('KeyW')) camera.position.addScaledVector(fwd, speed);
    if (keysRef.current.has('KeyS')) camera.position.addScaledVector(fwd, -speed);
    if (keysRef.current.has('KeyD')) camera.position.addScaledVector(right, speed);
    if (keysRef.current.has('KeyA')) camera.position.addScaledVector(right, -speed);
    if (keysRef.current.has('KeyR')) camera.position.y += speed;
    if (keysRef.current.has('KeyF')) camera.position.y = Math.max(8, camera.position.y - speed);
  });

  return <OrbitControls enableDamping dampingFactor={0.08} minDistance={mode === 'globe' ? 32 : 8} maxDistance={180} />;
};

export const StarSurfaceView: React.FC<StarSurfaceViewProps> = ({ star, isBlackHole = false }) => {
  const [mode, setMode] = useState<StarViewMode>('globe');
  const [autoSpin, setAutoSpin] = useState<boolean>(true);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);

  const seed = useMemo(() => {
    let h = Math.round((star.Teff || 5778) * 13 + (star.mass || 1) * 997);
    for (let i = 0; i < (star.label || 'A').length; i++) {
      h = (h * 31 + star.label.charCodeAt(i)) >>> 0;
    }
    return h >>> 0;
  }, [star.Teff, star.mass, star.label]);

  const textures = useMemo(() => buildStarPhotosphereTextures(star, seed), [star, seed]);
  const chunkGeo = useMemo(() => buildPhotosphereChunkGeometry(star, seed), [star, seed]);

  useEffect(() => {
    return () => {
      textures.surfaceMap.dispose();
      textures.bumpMap.dispose();
      chunkGeo.dispose();
    };
  }, [textures, chunkGeo]);

  const coronaHex = textures.palette.limbHex || star.colorHex || '#ff9933';

  const content = (
    <div className={isFullscreen ? 'fixed inset-0 z-[99999] w-screen h-screen bg-[#04060c] flex flex-col' : 'flex flex-col gap-2'}>
      <div
        className={
          isFullscreen
            ? 'fixed top-3 left-3 right-3 z-[100000] flex flex-wrap items-center justify-between gap-2 pointer-events-none'
            : 'flex flex-wrap items-center justify-between gap-2 bg-[#0b111d] border border-slate-800 rounded-lg px-2.5 py-1.5 text-[11px] font-mono'
        }
      >
        <div className="flex items-center gap-1.5 pointer-events-auto">
          <button
            type="button"
            onClick={() => setMode('globe')}
            className={`px-2.5 py-1 rounded border font-bold flex items-center gap-1.5 cursor-pointer ${
              mode === 'globe'
                ? 'bg-amber-950/90 border-amber-400 text-amber-200'
                : 'bg-slate-900/90 border-slate-700 text-slate-400 hover:text-white'
            }`}
          >
            <Globe className="w-3.5 h-3.5" />
            {isBlackHole ? 'Event Horizon & Accretion' : '3D Star Photosphere'}
          </button>
          {!isBlackHole && (
            <button
              type="button"
              onClick={() => setMode('photosphere')}
              className={`px-2.5 py-1 rounded border font-bold flex items-center gap-1.5 cursor-pointer ${
                mode === 'photosphere'
                  ? 'bg-orange-950/90 border-orange-400 text-orange-200'
                  : 'bg-slate-900/90 border-slate-700 text-slate-400 hover:text-white'
              }`}
            >
              <Layers className="w-3.5 h-3.5" />
              Convective Plasma Patch (100²)
            </button>
          )}
        </div>

        <div className="flex items-center gap-1.5 pointer-events-auto">
          <button
            type="button"
            onClick={() => setAutoSpin((s) => !s)}
            className={`px-2 py-1 rounded border font-bold flex items-center gap-1 cursor-pointer ${
              autoSpin
                ? 'bg-sky-950/80 border-sky-500 text-sky-200'
                : 'bg-slate-900/90 border-slate-700 text-slate-400'
            }`}
          >
            {autoSpin ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
            Spin
          </button>
          <button
            type="button"
            onClick={() => setIsFullscreen((f) => !f)}
            className="px-2 py-1 rounded border border-slate-700 bg-slate-900/90 hover:bg-slate-800 text-slate-200 font-bold flex items-center gap-1 cursor-pointer"
          >
            {isFullscreen ? <Minimize2 className="w-3 h-3" /> : <Maximize2 className="w-3 h-3" />}
            {isFullscreen ? 'Exit' : 'Fullscreen'}
          </button>
        </div>
      </div>

      <div className={`relative w-full bg-[#04060c] overflow-hidden ${isFullscreen ? 'w-screen h-screen' : 'h-[360px] rounded-xl border border-slate-800'}`}>
        <Canvas
          key={`${mode}-${isBlackHole ? 'bh' : 'star'}`}
          camera={{ position: mode === 'globe' ? [0, 14, 62] : [0, 26, 42], fov: 45, near: 0.5, far: 800 }}
          dpr={[1, 2]}
        >
          <color attach="background" args={['#04060c']} />
          <ambientLight intensity={0.45} color={coronaHex} />
          <pointLight position={[0, 25, 25]} intensity={2.2} color={star.colorHex || '#fff4e6'} />

          <StarSpinGroup autoSpin={autoSpin && mode === 'globe'}>
            {isBlackHole ? (
              <>
                <mesh>
                  <sphereGeometry args={[14, 64, 48]} />
                  <meshBasicMaterial color="#000000" />
                </mesh>
                <mesh rotation={[Math.PI * 0.44, 0.15, 0]}>
                  <ringGeometry args={[17, 36, 96]} />
                  <meshBasicMaterial color="#ff8a3d" side={THREE.DoubleSide} transparent opacity={0.85} />
                </mesh>
                <mesh rotation={[Math.PI * 0.44, 0.15, 0]}>
                  <ringGeometry args={[15.2, 17, 96]} />
                  <meshBasicMaterial color="#fff3d6" side={THREE.DoubleSide} />
                </mesh>
              </>
            ) : mode === 'globe' ? (
              <>
                <mesh>
                  <sphereGeometry args={[22, 96, 64]} />
                  <meshStandardMaterial
                    map={textures.surfaceMap}
                    bumpMap={textures.bumpMap}
                    bumpScale={0.4}
                    emissiveMap={textures.surfaceMap}
                    emissive="#ffffff"
                    emissiveIntensity={0.88}
                    roughness={0.7}
                  />
                </mesh>
                <mesh>
                  <sphereGeometry args={[23.4, 64, 48]} />
                  <meshBasicMaterial
                    color={coronaHex}
                    transparent
                    opacity={0.18}
                    blending={THREE.AdditiveBlending}
                    depthWrite={false}
                  />
                </mesh>
              </>
            ) : (
              <mesh geometry={chunkGeo}>
                <meshStandardMaterial
                  vertexColors
                  emissive={coronaHex}
                  emissiveIntensity={0.35}
                  roughness={0.55}
                />
              </mesh>
            )}
          </StarSpinGroup>

          <StarCameraControls mode={mode} />
        </Canvas>

        <div className="absolute bottom-2.5 left-2.5 pointer-events-none bg-slate-950/85 border border-slate-800 rounded-lg px-2.5 py-1 text-[10px] font-mono text-amber-200 flex items-center gap-1.5">
          <Flame className="w-3.5 h-3.5 text-orange-400" />
          <span>
            {isBlackHole
              ? `Event Horizon • ${star.mass.toLocaleString()} M☉`
              : `Teff ${star.Teff.toLocaleString()} K • ${star.spectralType} • ${mode === 'photosphere' ? 'WASD + R/F to fly over convective granules & sunspots' : 'Drag to orbit'}`}
          </span>
        </div>
      </div>
    </div>
  );

  if (isFullscreen && typeof document !== 'undefined') {
    return createPortal(content, document.body);
  }
  return content;
};
