/**
 * Zook Astro — `?splatDebug=1` Interactive Volumetric 3DGS Nebula Sandbox Pane
 *
 * Showcases all 5 `GslNebulaController` volumetric nebula modes inside
 * `<WebGPUCanvas>` + `<OrbitControls>`:
 *   - Ring (`planetary` / `ring`)
 *   - Bipolar (`planetary` / `bipolar`)
 *   - Cat's Eye (`planetary` / `cats-eye`)
 *   - Crab SNR (`planetary` / `crab-snr`)
 *   - Sector H-II + Dark Dust (`sector` with lush H-II blobs + Bok globules)
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { OrbitControls } from '@react-three/drei';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import type { WebGPURenderer } from 'three/webgpu';
import { useGraphicsSettings } from '../../graphicsSettings';
import { WebGPUCanvas } from '../WebGPUCanvas';
import { recordGpuFrame, resolveRendererBackend, useGpuFps } from '../createWebGPURenderer';
import type { SectorNebulaBlob, SectorNebulaDustLane } from '../../../data/sectorData';
import {
  GslNebulaController,
  isNebulaRendererInitialized,
  resolveNebulaSplatBudget,
} from './gslNebulaController';
import type { GslNebulaWorkerParams, GslPlanetaryMorphology } from './gslNebulaWorker';
import { formatSplatCount } from './splatConfig';

export type DebugNebulaPresetId = GslPlanetaryMorphology | 'sector-hii';

interface NebulaPresetSpec {
  id: DebugNebulaPresetId;
  label: string;
  subtitle: string;
  cameraPos: readonly [number, number, number];
  innerHex: string;
  outerHex: string;
  accentHex: string;
  seed: number;
}

const NEBULA_PRESETS: readonly NebulaPresetSpec[] = [
  { id: 'ring', label: 'Ring', subtitle: 'O-III cavity + H-α torus & cometary knots', cameraPos: [0, 108, 245], innerHex: '#22d3ee', outerHex: '#f43f5e', accentHex: '#fbbf24', seed: 104729 },
  { id: 'bipolar', label: 'Bipolar', subtitle: 'Twin hourglass shock cones & dark equatorial waist', cameraPos: [38, 68, 255], innerHex: '#22d3ee', outerHex: '#f97316', accentHex: '#a855f7', seed: 229147 },
  { id: 'cats-eye', label: "Cat's Eye", subtitle: 'Nested elliptical shells & braided helical loops', cameraPos: [-32, 86, 245], innerHex: '#2dd4bf', outerHex: '#9333ea', accentHex: '#fb7185', seed: 338513 },
  { id: 'crab-snr', label: 'Crab SNR', subtitle: 'Synchrotron pulsar core + 34 Rayleigh-Taylor tendrils', cameraPos: [28, 66, 240], innerHex: '#38bdf8', outerHex: '#e11d48', accentHex: '#facc15', seed: 441923 },
  { id: 'sector-hii', label: 'Sector H-II + Dark Dust', subtitle: 'Lush H-II pillars occluded by dark Bok globule lanes', cameraPos: [0, 118, 178], innerHex: '#ec4899', outerHex: '#0ea5e9', accentHex: '#f59e0b', seed: 882377 },
];

const SECTOR_DEMO_BLOBS: readonly SectorNebulaBlob[] = [
  { cx: -28, cy: -12, rx: 42, ry: 28, rotation: 24, coreColor: '#ff70a6', midColor: '#7b2cbf', opacity: 0.92 },
  { cx: 18, cy: -18, rx: 38, ry: 32, rotation: -38, coreColor: '#4cc9f0', midColor: '#3a0ca3', opacity: 0.88 },
  { cx: 26, cy: 20, rx: 44, ry: 26, rotation: 16, coreColor: '#ff9f1c', midColor: '#d90429', opacity: 0.86 },
  { cx: -20, cy: 24, rx: 36, ry: 26, rotation: -18, coreColor: '#2ec4b6', midColor: '#1d4ed8', opacity: 0.84 },
  { cx: 0, cy: 0, rx: 34, ry: 24, rotation: 42, coreColor: '#fde68a', midColor: '#ec4899', opacity: 0.95 },
  { cx: -46, cy: 8, rx: 28, ry: 20, rotation: 60, coreColor: '#f472b6', midColor: '#4c1d95', opacity: 0.76 },
  { cx: 48, cy: -4, rx: 30, ry: 22, rotation: -54, coreColor: '#38bdf8', midColor: '#0f766e', opacity: 0.78 },
];

const SECTOR_DEMO_DUST_LANES: readonly SectorNebulaDustLane[] = [
  { x1: -56, y1: -26, cx: -6, cy: 4, x2: 52, y2: 18, strokeWidth: 22, opacity: 0.96 },
  { x1: -34, y1: 38, cx: 4, cy: -6, x2: 44, y2: -32, strokeWidth: 19, opacity: 0.92 },
  { x1: -18, y1: -44, cx: 24, cy: -2, x2: 16, y2: 44, strokeWidth: 16, opacity: 0.88 },
  { x1: -48, y1: 12, cx: -24, cy: -14, x2: 14, y2: -10, strokeWidth: 15, opacity: 0.90 },
  { x1: -8, y1: 18, cx: 18, cy: 14, x2: 54, y2: 4, strokeWidth: 17, opacity: 0.92 },
];

interface NebulaSceneInnerProps {
  preset: NebulaPresetSpec;
  splatCountTarget: number;
  emissionOpacity: number;
  dustOpacity: number;
  sizeScale: number;
  autoRotate: boolean;
  onStatusChange: (s: { ready: boolean; count: number; isWebGpu: boolean }) => void;
}

const NebulaSceneInner: React.FC<NebulaSceneInnerProps> = ({
  preset, splatCountTarget, emissionOpacity, dustOpacity, sizeScale, autoRotate, onStatusChange,
}) => {
  const { gl, scene, camera } = useThree();
  const groupRef = useRef<THREE.Group | null>(null);
  const ctrlRef = useRef<GslNebulaController | null>(null);
  const timeRef = useRef(0);
  const [ready, setReady] = useState(false);

  const isSector = preset.id === 'sector-hii';
  const isWebGpu = useMemo(() => resolveRendererBackend(gl as unknown as WebGPURenderer) === 'webgpu', [gl]);
  const activeCount = useMemo(
    () => resolveNebulaSplatBudget(isSector ? 'sector' : 'planetary', splatCountTarget, isWebGpu),
    [isSector, splatCountTarget, isWebGpu]
  );

  const workerParams = useMemo<GslNebulaWorkerParams>(() => (
    isSector
      ? {
          mode: 'sector', count: activeCount, seed: preset.seed, worldRadius: 96, hasDenseNebula: true,
          baseColorHex: preset.outerHex, hexCenterX: 0, hexCenterY: 0, scale: 1,
          blobs: SECTOR_DEMO_BLOBS, dustLanes: SECTOR_DEMO_DUST_LANES,
        }
      : {
          mode: 'planetary', morphology: preset.id as GslPlanetaryMorphology, count: activeCount,
          seed: preset.seed, radius: 62, innerColorHex: preset.innerHex,
          outerColorHex: preset.outerHex, accentColorHex: preset.accentHex,
        }
  ), [isSector, activeCount, preset]);

  const starPoints = useMemo(() => {
    const count = 1800;
    const pos = new Float32Array(count * 3), col = new Float32Array(count * 3);
    let a = 0x517cc1b7;
    const rng = () => {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    for (let i = 0; i < count; i++) {
      const u = rng() * 2 - 1, th = rng() * Math.PI * 2, r = 340 + rng() * 380;
      const s = Math.sqrt(Math.max(0, 1 - u * u));
      pos[i * 3] = s * Math.cos(th) * r; pos[i * 3 + 1] = u * r; pos[i * 3 + 2] = s * Math.sin(th) * r;
      const tint = rng();
      col[i * 3] = tint > 0.7 ? 1.0 : tint < 0.25 ? 0.72 : 0.92;
      col[i * 3 + 1] = tint > 0.7 ? 0.86 : 0.92;
      col[i * 3 + 2] = tint < 0.25 ? 1.0 : tint > 0.7 ? 0.68 : 0.96;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    const mat = new THREE.PointsMaterial({ size: 1.5, vertexColors: true, transparent: true, opacity: 0.78, sizeAttenuation: false, depthWrite: false });
    return { geo, mat };
  }, []);

  useEffect(() => () => { starPoints.geo.dispose(); starPoints.mat.dispose(); }, [starPoints]);

  useEffect(() => {
    const parentGroup = groupRef.current;
    if (!parentGroup || !isNebulaRendererInitialized(gl as unknown as WebGPURenderer)) return;
    const ctrl = new GslNebulaController({
      renderer: gl as unknown as WebGPURenderer, scene, parentGroup, isWebGpu,
      renderOrder: 1, depthTest: true, sortRadial: !isSector,
      nearFadeStart: 12, nearFadeEnd: 38, driftAmp: isSector ? 0.65 : 0.52,
      breathAmp: 0.013, shimmerAmp: 0.085, spatialFreq: isSector ? 0.024 : 0.032,
      onReadyChange: setReady,
    });
    ctrlRef.current = ctrl;
    return () => { ctrlRef.current = null; setReady(false); ctrl.dispose(); };
  }, [gl, scene, isWebGpu, isSector]);

  useEffect(() => { ctrlRef.current?.setMode(workerParams.mode, workerParams); }, [workerParams]);

  useEffect(() => {
    camera.position.set(preset.cameraPos[0], preset.cameraPos[1], preset.cameraPos[2]);
    camera.lookAt(0, 0, 0);
  }, [camera, preset]);

  useEffect(() => { onStatusChange({ ready, count: activeCount, isWebGpu }); }, [ready, activeCount, isWebGpu, onStatusChange]);

  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.05);
    recordGpuFrame(dt * 1000);
    timeRef.current += dt;
    ctrlRef.current?.syncFrame(timeRef.current, state.camera, emissionOpacity, sizeScale, dustOpacity);
  });

  return (
    <>
      <color attach="background" args={['#02040a']} />
      <points geometry={starPoints.geo} material={starPoints.mat} renderOrder={-5} />
      <group ref={groupRef} />
      {!isSector && (
        <mesh>
          <sphereGeometry args={[1.35, 16, 16]} />
          <meshBasicMaterial color={preset.innerHex} />
        </mesh>
      )}
      <OrbitControls makeDefault enableDamping dampingFactor={0.07} autoRotate={autoRotate} autoRotateSpeed={0.55} minDistance={22} maxDistance={320} />
    </>
  );
};

export const SplatDebugNebulaPane: React.FC = () => {
  const gfx = useGraphicsSettings();
  const fps = useGpuFps(350);
  const [presetId, setPresetId] = useState<DebugNebulaPresetId>('bipolar');
  const [emissionOpacity, setEmissionOpacity] = useState(1.0);
  const [dustOpacity, setDustOpacity] = useState(1.2);
  const [sizeScale, setSizeScale] = useState(1.0);
  const [autoRotate, setAutoRotate] = useState(true);
  const [status, setStatus] = useState({ ready: false, count: 0, isWebGpu: true });
  const preset = NEBULA_PRESETS.find((p) => p.id === presetId) ?? NEBULA_PRESETS[0];

  return (
    <div className="relative h-full w-full bg-[#02040a]">
      <div className="absolute top-3 left-3 z-10 flex flex-wrap items-center gap-2 max-w-[95%]">
        <div className="px-2.5 py-1 rounded border border-[#f5b84c]/45 bg-black/75 backdrop-blur font-mono text-[10.5px] uppercase tracking-[0.1em] text-[#f5b84c]">
          NEBULA 3DGS · {preset.label} ({status.count > 0 ? formatSplatCount(status.count) : '…'} splats · {status.isWebGpu ? 'WebGPU' : 'WebGL2 cap'} · {status.ready ? 'LIVE' : 'BUILDING'})
        </div>
        <div className="inline-flex rounded border border-white/15 bg-black/70 backdrop-blur p-0.5">
          {NEBULA_PRESETS.map((p) => (
            <button key={p.id} type="button" onClick={() => setPresetId(p.id)} title={p.subtitle}
              className={`px-2.5 py-1 rounded text-[10.5px] font-mono uppercase cursor-pointer transition-colors ${
                presetId === p.id ? 'bg-[#58c4ff]/25 text-[#58c4ff]' : 'text-slate-400 hover:text-white'
              }`}>
              {p.label}
            </button>
          ))}
        </div>
      </div>

      <div className="absolute bottom-3 left-3 z-10 flex flex-wrap items-center gap-3 px-3 py-1.5 rounded border border-white/15 bg-black/75 backdrop-blur font-mono text-[10.5px] text-slate-300">
        <label className="inline-flex items-center gap-1.5">
          Emission {emissionOpacity.toFixed(2)}×
          <input type="range" min={0.2} max={2.2} step={0.05} value={emissionOpacity} onChange={(e) => setEmissionOpacity(Number(e.target.value))} className="w-20 accent-[#f5b84c]" />
        </label>
        <label className="inline-flex items-center gap-1.5">
          Dust {dustOpacity.toFixed(2)}×
          <input type="range" min={0} max={2.5} step={0.05} value={dustOpacity} onChange={(e) => setDustOpacity(Number(e.target.value))} className="w-20 accent-rose-400" />
        </label>
        <label className="inline-flex items-center gap-1.5">
          Size {sizeScale.toFixed(2)}×
          <input type="range" min={0.5} max={1.8} step={0.05} value={sizeScale} onChange={(e) => setSizeScale(Number(e.target.value))} className="w-16 accent-[#58c4ff]" />
        </label>
        <button type="button" onClick={() => setAutoRotate((v) => !v)}
          className={`px-2 py-0.5 rounded border text-[10px] uppercase cursor-pointer ${autoRotate ? 'border-[#58c4ff]/50 bg-[#58c4ff]/15 text-[#58c4ff]' : 'border-white/15 text-slate-400 hover:text-white'}`}>
          {autoRotate ? 'Orbit On' : 'Orbit Off'}
        </button>
        <span className="text-slate-400">
          {fps.samples > 0 ? `${Math.round(fps.fps)} FPS (${fps.frameMs.toFixed(1)} ms)` : '—'}
        </span>
      </div>

      <WebGPUCanvas
        camera={{ fov: 46, near: 0.5, far: 1800, position: [preset.cameraPos[0], preset.cameraPos[1], preset.cameraPos[2]] }}
        toneMapping={THREE.ACESFilmicToneMapping} toneMappingExposure={1.15} dpr={[1, 1.5]}
      >
        <NebulaSceneInner
          preset={preset} splatCountTarget={gfx.splatCountTarget}
          emissionOpacity={emissionOpacity} dustOpacity={dustOpacity}
          sizeScale={sizeScale * gfx.splatSizeScale} autoRotate={autoRotate} onStatusChange={setStatus}
        />
      </WebGPUCanvas>
    </div>
  );
};
