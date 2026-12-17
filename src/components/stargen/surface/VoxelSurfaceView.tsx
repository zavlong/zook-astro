import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Canvas, ThreeEvent, useFrame } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import * as THREE from 'three';
import { Box, Cloud, Globe, Layers, Play, Pause, Sparkles } from 'lucide-react';
import { PlanetarySurfaceModel } from './surfaceGenMath';
import {
  PixelBiomePlanetContext,
  samplePixelBiomeAtLatLon,
} from './pixelBiomeBackup';
import {
  VoxelGridData,
  generateVoxelPlanetGrid,
  generateVoxelTerrainChunkGrid,
} from './voxelSurfaceGen';
import {
  buildBiomeThreeTextures,
  buildSmoothedVoxelMesh,
} from './voxelMeshBuilder';
import { onBiomeTexturesLoaded } from '../../../core/textures/biomeTextureAtlas';
import { RealisticPlanetBody } from '../../../core/generation/realisticStarGen';
import { RealisticMoon } from '../../../types/astrophysics';

interface VoxelSurfaceViewProps {
  surfaceModel: PlanetarySurfaceModel;
  pixelBuffer: { width: number; height: number; pixels: Uint8ClampedArray };
  planetCtx: PixelBiomePlanetContext;
  planet: RealisticPlanetBody;
  moon?: RealisticMoon | null;
  selectedCoords: { lat: number; lon: number };
  onSelectCoords: (coords: { lat: number; lon: number }) => void;
  isFullscreen?: boolean;
}

type VoxelSubMode = 'planet' | 'chunk';

interface HoverInfo {
  lat: number;
  lon: number;
  biomeName: string;
  hex: string;
}

const RotatingVoxelGroup: React.FC<{
  autoSpin: boolean;
  groupRef: React.RefObject<THREE.Group | null>;
  children: React.ReactNode;
}> = ({ autoSpin, groupRef, children }) => {
  useFrame((_, delta) => {
    if (autoSpin && groupRef.current) {
      groupRef.current.rotation.y += delta * 0.22;
    }
  });
  return <group ref={groupRef}>{children}</group>;
};

export const VoxelSurfaceView: React.FC<VoxelSurfaceViewProps> = ({
  surfaceModel,
  pixelBuffer,
  planetCtx,
  planet,
  moon,
  selectedCoords,
  onSelectCoords,
  isFullscreen = false,
}) => {
  const [subMode, setSubMode] = useState<VoxelSubMode>('planet');
  const [planetRadius, setPlanetRadius] = useState<number>(32);
  const [chunkRes, setChunkRes] = useState<number>(104);
  const [includeClouds, setIncludeClouds] = useState<boolean>(true);
  const [smoothPasses, setSmoothPasses] = useState<number>(3);
  const [autoSpin, setAutoSpin] = useState<boolean>(false);
  const [texVersion, setTexVersion] = useState<number>(0);
  const [hoverInfo, setHoverInfo] = useState<HoverInfo | null>(null);
  const groupRef = useRef<THREE.Group | null>(null);

  useEffect(() => {
    return onBiomeTexturesLoaded(() => {
      setTexVersion((v) => v + 1);
    });
  }, []);

  const voxelGrid = useMemo<VoxelGridData>(() => {
    if (subMode === 'planet') {
      return generateVoxelPlanetGrid(surfaceModel, pixelBuffer, planetCtx, {
        radius: planetRadius,
        includeClouds,
      });
    }
    return generateVoxelTerrainChunkGrid(
      surfaceModel,
      pixelBuffer,
      planetCtx,
      planet,
      moon,
      selectedCoords.lat,
      selectedCoords.lon,
      { chunkSize: chunkRes, includeClouds }
    );
  }, [
    subMode,
    surfaceModel,
    pixelBuffer,
    planetCtx,
    planet,
    moon,
    planetRadius,
    chunkRes,
    includeClouds,
    selectedCoords.lat,
    selectedCoords.lon,
  ]);

  const meshes = useMemo(() => {
    const solid = buildSmoothedVoxelMesh(voxelGrid, 1, {
      smoothPasses,
      uvScale: subMode === 'planet' ? 0.14 : 0.09,
    });
    const emissive = buildSmoothedVoxelMesh(voxelGrid, 4, {
      smoothPasses: Math.min(2, smoothPasses),
      uvScale: 0.12,
    });
    const clouds = buildSmoothedVoxelMesh(voxelGrid, 3, {
      smoothPasses: Math.min(2, smoothPasses),
      uvScale: 0.08,
    });
    return { solid, emissive, clouds };
  }, [voxelGrid, smoothPasses, subMode]);

  useEffect(() => {
    return () => {
      meshes.solid?.geometry.dispose();
      meshes.emissive?.geometry.dispose();
      meshes.clouds?.geometry.dispose();
    };
  }, [meshes]);

  const dominantBiome = useMemo(() => {
    return samplePixelBiomeAtLatLon(
      selectedCoords.lat,
      selectedCoords.lon,
      pixelBuffer,
      planetCtx,
      true
    );
  }, [selectedCoords.lat, selectedCoords.lon, pixelBuffer, planetCtx]);

  const textures = useMemo(() => {
    return buildBiomeThreeTextures(surfaceModel, dominantBiome.biomeId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [surfaceModel, dominantBiome.biomeId, texVersion]);

  useEffect(() => {
    return () => {
      textures.detailMap.dispose();
      textures.bumpMap.dispose();
      textures.waterBumpMap.dispose();
    };
  }, [textures]);

  const resolveHitCoords = (e: ThreeEvent<PointerEvent | MouseEvent>): { lat: number; lon: number } | null => {
    const pt = e.point.clone();
    if (groupRef.current) {
      groupRef.current.worldToLocal(pt);
    }
    if (subMode === 'planet') {
      const dist = Math.hypot(pt.x, pt.y, pt.z) || 1;
      const lat = (Math.asin(Math.max(-1, Math.min(1, pt.y / dist))) * 180) / Math.PI;
      const lon = (Math.atan2(pt.x, pt.z) * 180) / Math.PI;
      return { lat: +lat.toFixed(1), lon: +lon.toFixed(1) };
    }
    const lat = voxelGrid.centerLat - pt.z * voxelGrid.stepDeg;
    const lon = voxelGrid.centerLon + pt.x * voxelGrid.stepDeg;
    return {
      lat: +Math.max(-89.9, Math.min(89.9, lat)).toFixed(2),
      lon: +lon.toFixed(2),
    };
  };

  const handlePointerMove = (e: ThreeEvent<PointerEvent>) => {
    e.stopPropagation();
    const coords = resolveHitCoords(e);
    if (!coords) return;
    const decoded = samplePixelBiomeAtLatLon(coords.lat, coords.lon, pixelBuffer, planetCtx, true);
    setHoverInfo({
      lat: coords.lat,
      lon: coords.lon,
      biomeName: decoded.biomeName,
      hex: decoded.pixelHex,
    });
  };

  const handleClick = (e: ThreeEvent<MouseEvent>) => {
    e.stopPropagation();
    const coords = resolveHitCoords(e);
    if (coords) {
      onSelectCoords({
        lat: Math.round(coords.lat * 4) / 4,
        lon: Math.round(coords.lon * 4) / 4,
      });
    }
  };

  const totalTris =
    (meshes.solid?.triangleCount ?? 0) +
    (meshes.emissive?.triangleCount ?? 0) +
    (meshes.clouds?.triangleCount ?? 0);

  const camDist = subMode === 'planet' ? planetRadius * 2.45 : chunkRes * 0.92;

  return (
    <div className="w-full flex flex-col gap-2">
      {/* Voxel Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 bg-[#0c121e] border border-slate-800 rounded-lg px-2.5 py-1.5 text-[11px] font-mono">
        <div className="flex items-center gap-1.5 flex-wrap">
          <button
            type="button"
            onClick={() => setSubMode('planet')}
            className={`px-2.5 py-1 rounded border font-bold flex items-center gap-1.5 cursor-pointer transition ${
              subMode === 'planet'
                ? 'bg-violet-950/90 border-violet-400 text-violet-200'
                : 'bg-slate-900 border-slate-700 text-slate-400 hover:text-slate-200'
            }`}
          >
            <Globe className="w-3.5 h-3.5" />
            Voxel Planet
          </button>
          <button
            type="button"
            onClick={() => setSubMode('chunk')}
            className={`px-2.5 py-1 rounded border font-bold flex items-center gap-1.5 cursor-pointer transition ${
              subMode === 'chunk'
                ? 'bg-emerald-950/90 border-emerald-400 text-emerald-200'
                : 'bg-slate-900 border-slate-700 text-slate-400 hover:text-slate-200'
            }`}
          >
            <Layers className="w-3.5 h-3.5" />
            Voxel Terrain Chunk ({voxelGrid.centerLat}°, {voxelGrid.centerLon}°)
          </button>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <div className="flex items-center gap-1 bg-slate-900 border border-slate-700 rounded px-1.5 py-0.5">
            <span className="text-[10px] text-slate-400">MESH:</span>
            <button
              type="button"
              onClick={() => setSmoothPasses(3)}
              className={`px-1.5 py-0.5 rounded text-[10px] cursor-pointer ${
                smoothPasses > 0 ? 'bg-sky-600 text-white font-bold' : 'text-slate-400 hover:text-white'
              }`}
            >
              Smoothed
            </button>
            <button
              type="button"
              onClick={() => setSmoothPasses(0)}
              className={`px-1.5 py-0.5 rounded text-[10px] cursor-pointer ${
                smoothPasses === 0 ? 'bg-amber-600 text-white font-bold' : 'text-slate-400 hover:text-white'
              }`}
            >
              Blocky
            </button>
          </div>

          {subMode === 'planet' ? (
            <div className="flex items-center gap-1 bg-slate-900 border border-slate-700 rounded px-1.5 py-0.5">
              <Box className="w-3 h-3 text-violet-400" />
              <span className="text-[10px] text-slate-400">RES:</span>
              {[
                { label: '24', r: 24 },
                { label: '32', r: 32 },
                { label: '40', r: 40 },
              ].map((opt) => (
                <button
                  key={opt.r}
                  type="button"
                  onClick={() => setPlanetRadius(opt.r)}
                  className={`px-1.5 py-0.5 rounded text-[10px] cursor-pointer ${
                    planetRadius === opt.r
                      ? 'bg-violet-600 text-white font-bold'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          ) : (
            <div className="flex items-center gap-1 bg-slate-900 border border-slate-700 rounded px-1.5 py-0.5">
              <Box className="w-3 h-3 text-emerald-400" />
              <span className="text-[10px] text-slate-400">GRID:</span>
              {[
                { label: '68²', c: 68 },
                { label: '104²', c: 104 },
                { label: '128²', c: 128 },
              ].map((opt) => (
                <button
                  key={opt.c}
                  type="button"
                  onClick={() => setChunkRes(opt.c)}
                  className={`px-1.5 py-0.5 rounded text-[10px] cursor-pointer ${
                    chunkRes === opt.c
                      ? 'bg-emerald-600 text-white font-bold'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          )}

          <button
            type="button"
            onClick={() => setIncludeClouds((c) => !c)}
            className={`px-2 py-1 rounded border font-bold flex items-center gap-1 cursor-pointer transition ${
              includeClouds
                ? 'bg-sky-950/80 border-sky-500 text-sky-200'
                : 'bg-slate-900 border-slate-700 text-slate-400'
            }`}
          >
            <Cloud className="w-3 h-3" />
            Clouds
          </button>

          <button
            type="button"
            onClick={() => setAutoSpin((s) => !s)}
            className={`px-2 py-1 rounded border font-bold flex items-center gap-1 cursor-pointer transition ${
              autoSpin
                ? 'bg-amber-950/80 border-amber-500 text-amber-200'
                : 'bg-slate-900 border-slate-700 text-slate-400'
            }`}
          >
            {autoSpin ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
            Spin
          </button>
        </div>
      </div>

      {/* 3D Smoothed & Textured Voxel Canvas */}
      <div
        className={`relative w-full rounded-lg border border-slate-800 bg-[#050811] overflow-hidden ${
          isFullscreen ? 'h-[82vh]' : 'h-[430px]'
        }`}
      >
        <Canvas
          key={`${subMode}-${planetRadius}-${chunkRes}`}
          camera={{ position: [camDist * 0.72, camDist * 0.52, camDist * 0.72], fov: 45, near: 0.5, far: 600 }}
          dpr={[1, 2]}
        >
          <color attach="background" args={['#050811']} />
          <hemisphereLight args={['#cbd5e1', '#1e293b', 0.58]} />
          <ambientLight intensity={0.26} color="#94a3b8" />
          <directionalLight
            position={[55, 42, 38]}
            intensity={1.9}
            color={surfaceModel.starColorHex || '#fff4e6'}
          />
          <directionalLight position={[-35, -20, -25]} intensity={0.32} color="#38bdf8" />

          <RotatingVoxelGroup autoSpin={autoSpin} groupRef={groupRef}>
            {meshes.solid && (
              <mesh
                geometry={meshes.solid.geometry}
                onPointerMove={handlePointerMove}
                onPointerOut={() => setHoverInfo(null)}
                onClick={handleClick}
              >
                <meshStandardMaterial
                  vertexColors
                  map={textures.detailMap}
                  bumpMap={textures.bumpMap}
                  bumpScale={0.55}
                  roughness={0.86}
                  metalness={0.04}
                />
              </mesh>
            )}

            {meshes.emissive && (
              <mesh
                geometry={meshes.emissive.geometry}
                onPointerMove={handlePointerMove}
                onPointerOut={() => setHoverInfo(null)}
                onClick={handleClick}
              >
                <meshStandardMaterial
                  vertexColors
                  map={textures.detailMap}
                  emissive="#ff4d00"
                  emissiveIntensity={1.25}
                  roughness={0.4}
                />
              </mesh>
            )}

            {voxelGrid.hasLiquid && subMode === 'chunk' && (
              <mesh
                position={[-0.5, voxelGrid.seaLevelWorldY, -0.5]}
                rotation={[-Math.PI / 2, 0, 0]}
                onPointerMove={handlePointerMove}
                onPointerOut={() => setHoverInfo(null)}
                onClick={handleClick}
              >
                <planeGeometry args={[voxelGrid.dimX, voxelGrid.dimZ]} />
                <meshStandardMaterial
                  color={voxelGrid.seaColorHex}
                  bumpMap={textures.waterBumpMap}
                  bumpScale={0.08}
                  transparent
                  opacity={0.76}
                  roughness={0.14}
                  metalness={0.22}
                  side={THREE.DoubleSide}
                />
              </mesh>
            )}

            {voxelGrid.hasLiquid && subMode === 'planet' && (
              <mesh
                onPointerMove={handlePointerMove}
                onPointerOut={() => setHoverInfo(null)}
                onClick={handleClick}
              >
                <sphereGeometry args={[voxelGrid.seaSphereRadius, 64, 48]} />
                <meshStandardMaterial
                  color={voxelGrid.seaColorHex}
                  bumpMap={textures.waterBumpMap}
                  bumpScale={0.08}
                  transparent
                  opacity={0.76}
                  roughness={0.14}
                  metalness={0.22}
                />
              </mesh>
            )}

            {meshes.clouds && (
              <mesh geometry={meshes.clouds.geometry}>
                <meshStandardMaterial
                  vertexColors
                  transparent
                  opacity={0.42}
                  roughness={0.96}
                  depthWrite={false}
                />
              </mesh>
            )}
          </RotatingVoxelGroup>

          <OrbitControls
            enableDamping
            dampingFactor={0.08}
            minDistance={subMode === 'planet' ? planetRadius * 1.35 : 22}
            maxDistance={subMode === 'planet' ? planetRadius * 5.2 : chunkRes * 2.2}
          />
        </Canvas>

        {/* Live Hover HUD */}
        <div className="absolute top-2.5 left-2.5 pointer-events-none bg-slate-950/85 border border-slate-700/80 rounded-lg px-2.5 py-1.5 text-[11px] font-mono backdrop-blur-xs">
          {hoverInfo ? (
            <div className="flex items-center gap-2">
              <span
                className="w-3 h-3 rounded-xs border border-white/30 shrink-0"
                style={{ backgroundColor: hoverInfo.hex }}
              />
              <div>
                <div className="text-emerald-300 font-bold">{hoverInfo.biomeName}</div>
                <div className="text-[10px] text-slate-400">
                  {hoverInfo.lat}°, {hoverInfo.lon}° • Texture: {textures.archetype}
                </div>
              </div>
            </div>
          ) : (
            <div className="flex items-center gap-1.5 text-slate-400">
              <Sparkles className="w-3.5 h-3.5 text-violet-400" />
              <span>
                {subMode === 'planet'
                  ? 'Drag to orbit • Click surface to lock coordinates'
                  : 'Deterministic world-seeded terrain • Drag to orbit, scroll to zoom'}
              </span>
            </div>
          )}
        </div>

        {/* Mesh Stats Badge */}
        <div className="absolute bottom-2.5 right-2.5 pointer-events-none bg-slate-950/85 border border-slate-800 rounded px-2 py-1 text-[10px] font-mono text-slate-400">
          {totalTris.toLocaleString()} smoothed triangles • Seed #{surfaceModel.seed}
        </div>
      </div>
    </div>
  );
};
