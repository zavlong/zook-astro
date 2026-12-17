import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Canvas, ThreeEvent, useFrame } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import * as THREE from 'three';
import { Box, Cloud, Globe, Layers, Play, Pause, Sparkles } from 'lucide-react';
import { PlanetarySurfaceModel } from './surfaceGenMath';
import { PixelBiomePlanetContext } from './pixelBiomeBackup';
import {
  VoxelInstance,
  VoxelSurfaceResult,
  generateVoxelPlanet,
  generateVoxelTerrainChunk,
} from './voxelSurfaceGen';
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

interface InstancedVoxelLayerProps {
  voxels: VoxelInstance[];
  scale?: number;
  transparent?: boolean;
  opacity?: number;
  roughness?: number;
  metalness?: number;
  emissiveIntensity?: number;
  onHoverVoxel?: (v: VoxelInstance | null) => void;
  onClickVoxel?: (v: VoxelInstance) => void;
}

const InstancedVoxelLayer: React.FC<InstancedVoxelLayerProps> = ({
  voxels,
  scale = 1.0,
  transparent = false,
  opacity = 1,
  roughness = 0.85,
  metalness = 0.05,
  emissiveIntensity = 0,
  onHoverVoxel,
  onClickVoxel,
}) => {
  const meshRef = useRef<THREE.InstancedMesh | null>(null);

  useEffect(() => {
    const mesh = meshRef.current;
    if (!mesh) return;
    const dummy = new THREE.Object3D();
    const color = new THREE.Color();

    for (let i = 0; i < voxels.length; i++) {
      const v = voxels[i];
      dummy.position.set(v.x, v.y, v.z);
      dummy.scale.set(scale, scale, scale);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
      color.setRGB(v.r, v.g, v.b);
      mesh.setColorAt(i, color);
    }
    mesh.count = voxels.length;
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere();
  }, [voxels, scale]);

  if (voxels.length === 0) return null;

  const handlePointerMove = (e: ThreeEvent<PointerEvent>) => {
    if (!onHoverVoxel || e.instanceId === undefined) return;
    e.stopPropagation();
    onHoverVoxel(voxels[e.instanceId] ?? null);
  };

  const handleClick = (e: ThreeEvent<MouseEvent>) => {
    if (!onClickVoxel || e.instanceId === undefined) return;
    e.stopPropagation();
    const hit = voxels[e.instanceId];
    if (hit) onClickVoxel(hit);
  };

  return (
    <instancedMesh
      ref={meshRef}
      args={[undefined, undefined, Math.max(1, voxels.length)]}
      onPointerMove={handlePointerMove}
      onPointerOut={() => onHoverVoxel?.(null)}
      onClick={handleClick}
    >
      <boxGeometry args={[1, 1, 1]} />
      <meshStandardMaterial
        roughness={roughness}
        metalness={metalness}
        transparent={transparent}
        opacity={opacity}
        depthWrite={!transparent}
        emissive={emissiveIntensity > 0 ? '#ff4d00' : '#000000'}
        emissiveIntensity={emissiveIntensity}
      />
    </instancedMesh>
  );
};

const RotatingVoxelGroup: React.FC<{
  autoSpin: boolean;
  children: React.ReactNode;
}> = ({ autoSpin, children }) => {
  const groupRef = useRef<THREE.Group | null>(null);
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
  const [planetRadius, setPlanetRadius] = useState<number>(26);
  const [includeClouds, setIncludeClouds] = useState<boolean>(true);
  const [autoSpin, setAutoSpin] = useState<boolean>(false);
  const [hoveredVoxel, setHoveredVoxel] = useState<VoxelInstance | null>(null);

  const voxelData = useMemo<VoxelSurfaceResult>(() => {
    if (subMode === 'planet') {
      return generateVoxelPlanet(surfaceModel, pixelBuffer, planetCtx, {
        radius: planetRadius,
        includeClouds,
      });
    }
    return generateVoxelTerrainChunk(
      surfaceModel,
      pixelBuffer,
      planetCtx,
      planet,
      moon,
      selectedCoords.lat,
      selectedCoords.lon,
      { chunkSize: 72, includeClouds }
    );
  }, [
    subMode,
    surfaceModel,
    pixelBuffer,
    planetCtx,
    planet,
    moon,
    planetRadius,
    includeClouds,
    selectedCoords.lat,
    selectedCoords.lon,
  ]);

  const totalVoxels =
    voxelData.solidVoxels.length +
    voxelData.liquidVoxels.length +
    voxelData.emissiveVoxels.length +
    voxelData.cloudVoxels.length;

  const camDist = subMode === 'planet' ? planetRadius * 2.45 : 64;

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
            Voxel Terrain Chunk ({selectedCoords.lat}°, {selectedCoords.lon}°)
          </button>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {subMode === 'planet' && (
            <div className="flex items-center gap-1 bg-slate-900 border border-slate-700 rounded px-1.5 py-0.5">
              <Box className="w-3 h-3 text-violet-400" />
              <span className="text-[10px] text-slate-400">RES:</span>
              {[
                { label: 'Low', r: 20 },
                { label: 'Med', r: 26 },
                { label: 'High', r: 32 },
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

      {/* 3D Voxel Canvas */}
      <div
        className={`relative w-full rounded-lg border border-slate-800 bg-[#050811] overflow-hidden ${
          isFullscreen ? 'h-[82vh]' : 'h-[430px]'
        }`}
      >
        <Canvas
          key={`${subMode}-${planetRadius}`}
          camera={{ position: [camDist * 0.72, camDist * 0.52, camDist * 0.72], fov: 45, near: 0.5, far: 400 }}
          dpr={[1, 2]}
        >
          <color attach="background" args={['#050811']} />
          <hemisphereLight args={['#cbd5e1', '#1e293b', 0.55]} />
          <ambientLight intensity={0.28} color="#94a3b8" />
          <directionalLight
            position={[55, 42, 38]}
            intensity={1.95}
            color={surfaceModel.starColorHex || '#fff4e6'}
          />
          <directionalLight position={[-35, -20, -25]} intensity={0.32} color="#38bdf8" />

          <RotatingVoxelGroup autoSpin={autoSpin}>
            <InstancedVoxelLayer
              voxels={voxelData.solidVoxels}
              scale={1.0}
              roughness={0.86}
              onHoverVoxel={setHoveredVoxel}
              onClickVoxel={(v) => {
                onSelectCoords({ lat: Math.round(v.lat), lon: Math.round(v.lon) });
              }}
            />
            <InstancedVoxelLayer
              voxels={voxelData.emissiveVoxels}
              scale={1.0}
              roughness={0.4}
              emissiveIntensity={1.15}
              onHoverVoxel={setHoveredVoxel}
              onClickVoxel={(v) => {
                onSelectCoords({ lat: Math.round(v.lat), lon: Math.round(v.lon) });
              }}
            />
            <InstancedVoxelLayer
              voxels={voxelData.liquidVoxels}
              scale={1.0}
              transparent
              opacity={0.76}
              roughness={0.2}
              metalness={0.18}
              onHoverVoxel={setHoveredVoxel}
              onClickVoxel={(v) => {
                onSelectCoords({ lat: Math.round(v.lat), lon: Math.round(v.lon) });
              }}
            />
            <InstancedVoxelLayer
              voxels={voxelData.cloudVoxels}
              scale={0.96}
              transparent
              opacity={0.42}
              roughness={0.95}
            />
          </RotatingVoxelGroup>

          <OrbitControls
            enableDamping
            dampingFactor={0.08}
            minDistance={subMode === 'planet' ? planetRadius * 1.35 : 20}
            maxDistance={subMode === 'planet' ? planetRadius * 5.2 : 135}
          />
        </Canvas>

        {/* Live Voxel Hover HUD */}
        <div className="absolute top-2.5 left-2.5 pointer-events-none bg-slate-950/85 border border-slate-700/80 rounded-lg px-2.5 py-1.5 text-[11px] font-mono backdrop-blur-xs">
          {hoveredVoxel ? (
            <div className="flex items-center gap-2">
              <span
                className="w-3 h-3 rounded-xs border border-white/30 shrink-0"
                style={{
                  backgroundColor: `rgb(${Math.round(hoveredVoxel.r * 255)}, ${Math.round(
                    hoveredVoxel.g * 255
                  )}, ${Math.round(hoveredVoxel.b * 255)})`,
                }}
              />
              <div>
                <div className="text-emerald-300 font-bold">{hoveredVoxel.biomeName}</div>
                <div className="text-[10px] text-slate-400">
                  {hoveredVoxel.stratum} • {hoveredVoxel.lat}°, {hoveredVoxel.lon}°
                </div>
              </div>
            </div>
          ) : (
            <div className="flex items-center gap-1.5 text-slate-400">
              <Sparkles className="w-3.5 h-3.5 text-violet-400" />
              <span>
                {subMode === 'planet'
                  ? 'Drag to orbit • Click any voxel to lock coordinates'
                  : 'Drag to orbit • Scroll to zoom voxel strata'}
              </span>
            </div>
          )}
        </div>

        {/* Voxel Count Badge */}
        <div className="absolute bottom-2.5 right-2.5 pointer-events-none bg-slate-950/85 border border-slate-800 rounded px-2 py-1 text-[10px] font-mono text-slate-400">
          {totalVoxels.toLocaleString()} exposed voxels (3 draw calls)
        </div>
      </div>
    </div>
  );
};
