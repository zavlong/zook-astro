/**
 * Zook Astro — `?splatDebug=1` Interactive Volumetric Nebula Sandbox Pane
 *
 * On WebGPU: showcases the 3D Compute-Baked Radiative-Transfer Volumetric
 * Nebula Engine across all 5 morphologies (`Chrysalis / Bipolar`,
 * `Fossil Winds / Ring`, `Cosmic Cliffs / Nursery`, `Cat's Eye`, `Crab SNR`)
 * with live `Source` / `Relit` / `Fine` inspection, `Balanced` / `Quality` /
 * `Ultra` step governor, optional HDR `BloomNode`, and smooth `Fly-Through`.
 *
 * On WebGL2: falls back seamlessly to `GslNebulaController`.
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { OrbitControls } from '@react-three/drei';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib';
import type { WebGPURenderer } from 'three/webgpu';
import { WebGPUCanvas } from '../WebGPUCanvas';
import { recordGpuFrame, resolveRendererBackend, useGpuFps } from '../createWebGPURenderer';
import { useGraphicsSettings } from '../../graphicsSettings';
import {
  GslNebulaController,
  isNebulaRendererInitialized,
  resolveNebulaSplatBudget,
} from './gslNebulaController';
import type { GslNebulaWorkerParams, GslPlanetaryMorphology } from './gslNebulaWorker';
import {
  VOLUMETRIC_NEBULA_PRESETS,
  VolumetricNebulaBloom,
  VolumetricNebulaController,
  type VolumetricNebulaMorphology,
  type VolumetricNebulaPresetSpec,
  type VolumetricNebulaQuality,
  type VolumetricNebulaStage,
  type VolumetricNebulaStatus,
} from '../nebula';

const STAGES: readonly { id: VolumetricNebulaStage; label: string }[] = [
  { id: 'source', label: 'Source' },
  { id: 'relit', label: 'Relit' },
  { id: 'fine', label: 'Fine' },
];

const QUALITIES: readonly { id: VolumetricNebulaQuality; label: string }[] = [
  { id: 'balanced', label: 'Balanced' },
  { id: 'quality', label: 'Quality' },
  { id: 'ultra', label: 'Ultra' },
];

interface NebulaSceneInnerProps {
  preset: VolumetricNebulaPresetSpec;
  stage: VolumetricNebulaStage;
  quality: VolumetricNebulaQuality;
  emissionScale: number;
  dustScale: number;
  exposure: number;
  bloomEnabled: boolean;
  autoRotate: boolean;
  flyThrough: boolean;
  splatCountTarget: number;
  onStatus: (s: VolumetricNebulaStatus & { isWebGpu: boolean }) => void;
  onStopFlyThrough: () => void;
}

const NebulaSceneInner: React.FC<NebulaSceneInnerProps> = ({
  preset,
  stage,
  quality,
  emissionScale,
  dustScale,
  exposure,
  bloomEnabled,
  autoRotate,
  flyThrough,
  splatCountTarget,
  onStatus,
  onStopFlyThrough,
}) => {
  const { gl, scene, camera } = useThree();
  const groupRef = useRef<THREE.Group | null>(null);
  const controlsRef = useRef<OrbitControlsImpl | null>(null);
  const volCtrlRef = useRef<VolumetricNebulaController | null>(null);
  const gslCtrlRef = useRef<GslNebulaController | null>(null);
  const timeRef = useRef(0);
  const flyTRef = useRef(0);
  const isWebGpu = useMemo(
    () => resolveRendererBackend(gl as unknown as WebGPURenderer) === 'webgpu',
    [gl]
  );

  // Crisp deep-space starfield behind the nebula
  const starPoints = useMemo(() => {
    const count = 2200;
    const pos = new Float32Array(count * 3);
    const col = new Float32Array(count * 3);
    let a = 0x517cc1b7;
    const rng = () => {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    for (let i = 0; i < count; i++) {
      const u = rng() * 2 - 1;
      const th = rng() * Math.PI * 2;
      const r = 340 + rng() * 440;
      const s = Math.sqrt(Math.max(0, 1 - u * u));
      pos[i * 3] = s * Math.cos(th) * r;
      pos[i * 3 + 1] = u * r;
      pos[i * 3 + 2] = s * Math.sin(th) * r;
      const tint = rng();
      const bright = 0.35 + rng() * 0.65;
      col[i * 3] = (tint > 0.72 ? 1.0 : tint < 0.25 ? 0.72 : 0.92) * bright;
      col[i * 3 + 1] = (tint > 0.72 ? 0.85 : 0.92) * bright;
      col[i * 3 + 2] = (tint < 0.25 ? 1.0 : tint > 0.72 ? 0.68 : 0.96) * bright;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    const mat = new THREE.PointsMaterial({
      size: 1.45,
      vertexColors: true,
      transparent: true,
      opacity: 0.82,
      sizeAttenuation: false,
      depthWrite: false,
    });
    return { geo, mat };
  }, []);

  useEffect(() => () => {
    starPoints.geo.dispose();
    starPoints.mat.dispose();
  }, [starPoints]);

  // WebGPU volumetric controller
  useEffect(() => {
    const parentGroup = groupRef.current;
    if (!parentGroup || !isWebGpu || !isNebulaRendererInitialized(gl as unknown as WebGPURenderer)) {
      return;
    }
    const ctrl = new VolumetricNebulaController({
      renderer: gl as unknown as WebGPURenderer,
      parentGroup,
      onStatusChange: (s) => onStatus({ ...s, isWebGpu: true }),
    });
    volCtrlRef.current = ctrl;
    return () => {
      volCtrlRef.current = null;
      ctrl.dispose();
    };
  }, [gl, isWebGpu, onStatus]);

  useEffect(() => {
    const ctrl = volCtrlRef.current;
    if (!ctrl || !isWebGpu) return;
    ctrl.setParams({
      morphology: preset.id,
      seed: preset.seed,
      innerColorHex: preset.innerColorHex,
      outerColorHex: preset.outerColorHex,
      accentColorHex: preset.accentColorHex,
      dustColorHex: preset.dustColorHex,
      radiusX: 74,
      radiusY: 70,
      radiusZ: 74,
      stage,
      quality,
      emissionScale,
      dustScale,
      exposure,
      embedStars: true,
      toneMapInline: !bloomEnabled,
      depthTest: true,
      renderOrder: 1,
    });
  }, [isWebGpu, preset, stage, quality, emissionScale, dustScale, exposure, bloomEnabled]);

  // WebGL2 fallback via GslNebulaController
  const fallbackCount = useMemo(
    () => resolveNebulaSplatBudget(preset.id === 'nursery' ? 'sector' : 'planetary', splatCountTarget, false),
    [preset.id, splatCountTarget]
  );

  useEffect(() => {
    const parentGroup = groupRef.current;
    if (!parentGroup || isWebGpu || !isNebulaRendererInitialized(gl as unknown as WebGPURenderer)) {
      return;
    }
    const ctrl = new GslNebulaController({
      renderer: gl as unknown as WebGPURenderer,
      scene,
      parentGroup,
      isWebGpu: false,
      renderOrder: 1,
      depthTest: true,
      sortRadial: preset.id !== 'nursery',
      nearFadeStart: 12,
      nearFadeEnd: 38,
      driftAmp: 0.52,
      breathAmp: 0.013,
      shimmerAmp: 0.085,
      spatialFreq: 0.032,
      onReadyChange: (ready) =>
        onStatus({ phase: ready ? 'settled' : 'baking', ready, bakeMs: 0, steps: 0, settled: ready, isWebGpu: false }),
    });
    gslCtrlRef.current = ctrl;
    return () => {
      gslCtrlRef.current = null;
      ctrl.dispose();
    };
  }, [gl, scene, isWebGpu, preset.id, onStatus]);

  useEffect(() => {
    if (isWebGpu || !gslCtrlRef.current) return;
    const params: GslNebulaWorkerParams =
      preset.id === 'nursery'
        ? {
            mode: 'sector',
            count: fallbackCount,
            seed: preset.seed,
            worldRadius: 96,
            hasDenseNebula: true,
            baseColorHex: preset.outerColorHex,
            hexCenterX: 0,
            hexCenterY: 0,
            scale: 1,
          }
        : {
            mode: 'planetary',
            morphology: preset.id as GslPlanetaryMorphology,
            count: fallbackCount,
            seed: preset.seed,
            radius: 62,
            innerColorHex: preset.innerColorHex,
            outerColorHex: preset.outerColorHex,
            accentColorHex: preset.accentColorHex,
          };
    gslCtrlRef.current.setMode(params.mode, params);
  }, [isWebGpu, preset, fallbackCount]);

  // Reset camera framing when preset changes
  useEffect(() => {
    flyTRef.current = 0;
    camera.position.set(preset.cameraPos[0], preset.cameraPos[1], preset.cameraPos[2]);
    if (controlsRef.current) {
      controlsRef.current.target.set(0, 0, 0);
      controlsRef.current.update();
    } else {
      camera.lookAt(0, 0, 0);
    }
  }, [camera, preset]);

  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.05);
    recordGpuFrame();
    timeRef.current += dt;

    if (flyThrough) {
      flyTRef.current += dt * 0.24;
      const t = flyTRef.current;
      // Smooth figure-8 dive right through the nebula core / canyon wall and back out
      const r = 46 + Math.sin(t * 0.72) * 86;
      const x = Math.sin(t) * r;
      const z = Math.cos(t * 0.5) * (r * 0.92 + 12);
      const y = Math.sin(t * 1.15) * 28 + (preset.id === 'nursery' ? 14 : 6);
      state.camera.position.lerp(new THREE.Vector3(x, y, z), Math.min(1, dt * 2.5));
      if (controlsRef.current) {
        controlsRef.current.target.set(Math.sin(t * 0.35) * 10, preset.id === 'nursery' ? 4 : 0, 0);
        controlsRef.current.update();
      } else {
        state.camera.lookAt(0, 0, 0);
      }
    }

    if (isWebGpu) {
      volCtrlRef.current?.syncFrame(timeRef.current, dt, state.camera, {
        emissionScale,
        dustScale,
        exposure,
        stage,
        quality,
      });
    } else {
      gslCtrlRef.current?.syncFrame(timeRef.current, state.camera, emissionScale, 1.0, dustScale);
    }
  });

  return (
    <>
      <color attach="background" args={['#02040a']} />
      <points geometry={starPoints.geo} material={starPoints.mat} renderOrder={-5} />
      <group ref={groupRef} />
      <OrbitControls
        ref={controlsRef}
        makeDefault
        enableDamping
        dampingFactor={0.07}
        autoRotate={autoRotate && !flyThrough}
        autoRotateSpeed={0.5}
        minDistance={8}
        maxDistance={320}
        onStart={() => {
          if (flyThrough) onStopFlyThrough();
        }}
      />
      <VolumetricNebulaBloom enabled={bloomEnabled} isWebGpu={isWebGpu} />
    </>
  );
};

export const SplatDebugNebulaPane: React.FC = () => {
  const gfx = useGraphicsSettings();
  const fps = useGpuFps(350);

  const [presetId, setPresetId] = useState<VolumetricNebulaMorphology>('bipolar');
  const [stage, setStage] = useState<VolumetricNebulaStage>('fine');
  const [quality, setQuality] = useState<VolumetricNebulaQuality>('quality');
  const [emissionScale, setEmissionScale] = useState(VOLUMETRIC_NEBULA_PRESETS[0].defaultEmission);
  const [dustScale, setDustScale] = useState(VOLUMETRIC_NEBULA_PRESETS[0].defaultDust);
  const [exposure, setExposure] = useState(VOLUMETRIC_NEBULA_PRESETS[0].defaultExposure);
  const [bloomEnabled, setBloomEnabled] = useState(true);
  const [autoRotate, setAutoRotate] = useState(true);
  const [flyThrough, setFlyThrough] = useState(false);
  const [status, setStatus] = useState<VolumetricNebulaStatus & { isWebGpu: boolean }>({
    phase: 'baking',
    ready: false,
    bakeMs: 0,
    steps: 96,
    settled: false,
    isWebGpu: true,
  });

  const preset =
    VOLUMETRIC_NEBULA_PRESETS.find((p) => p.id === presetId) ?? VOLUMETRIC_NEBULA_PRESETS[0];

  const handleSelectPreset = (p: VolumetricNebulaPresetSpec) => {
    setPresetId(p.id);
    setEmissionScale(p.defaultEmission);
    setDustScale(p.defaultDust);
    setExposure(p.defaultExposure);
  };

  const handleStopFlyThrough = useCallback(() => setFlyThrough(false), []);

  return (
    <div className="relative h-full w-full bg-[#02040a]">
      {/* Top HUD Bar */}
      <div className="absolute top-3 left-3 z-10 flex flex-wrap items-center gap-2 max-w-[96%]">
        <div className="px-2.5 py-1 rounded border border-[#f5b84c]/45 bg-black/75 backdrop-blur font-mono text-[10.5px] uppercase tracking-[0.08em] text-[#f5b84c]">
          VOLUMETRIC NEBULA · {preset.shortLabel} · {stage.toUpperCase()} ·{' '}
          {status.isWebGpu
            ? `${status.steps} steps (${status.phase.toUpperCase()})${status.bakeMs > 0 ? ` · ${status.bakeMs.toFixed(0)} ms` : ''} · WebGPU`
            : 'WebGL2 Fallback'}
        </div>

        {/* 5 Morphologies */}
        <div className="inline-flex rounded border border-white/15 bg-black/70 backdrop-blur p-0.5">
          {VOLUMETRIC_NEBULA_PRESETS.map((p) => (
            <button
              key={p.id}
              type="button"
              title={p.subtitle}
              onClick={() => handleSelectPreset(p)}
              className={`px-2.5 py-1 rounded text-[10.5px] font-mono uppercase cursor-pointer transition-colors ${
                presetId === p.id ? 'bg-[#58c4ff]/25 text-[#58c4ff]' : 'text-slate-400 hover:text-white'
              }`}
            >
              {p.shortLabel}
            </button>
          ))}
        </div>

        {/* Source / Relit / Fine Stage Switcher */}
        <div className="inline-flex rounded border border-[#f5b84c]/30 bg-black/75 backdrop-blur p-0.5">
          {STAGES.map((st) => (
            <button
              key={st.id}
              type="button"
              onClick={() => setStage(st.id)}
              className={`px-2.5 py-1 rounded text-[10.5px] font-mono uppercase cursor-pointer transition-colors ${
                stage === st.id ? 'bg-[#f5b84c]/25 text-[#f5b84c]' : 'text-slate-400 hover:text-white'
              }`}
            >
              {st.label}
            </button>
          ))}
        </div>

        {/* Balanced / Quality / Ultra */}
        <div className="inline-flex rounded border border-white/15 bg-black/70 backdrop-blur p-0.5">
          {QUALITIES.map((q) => (
            <button
              key={q.id}
              type="button"
              onClick={() => setQuality(q.id)}
              className={`px-2 py-1 rounded text-[10px] font-mono uppercase cursor-pointer transition-colors ${
                quality === q.id ? 'bg-emerald-500/20 text-emerald-300' : 'text-slate-400 hover:text-white'
              }`}
            >
              {q.label}
            </button>
          ))}
        </div>
      </div>

      {/* Bottom Controls Bar */}
      <div className="absolute bottom-3 left-3 z-10 flex flex-wrap items-center gap-3 px-3 py-1.5 rounded border border-white/15 bg-black/75 backdrop-blur font-mono text-[10.5px] text-slate-300">
        <label className="inline-flex items-center gap-1.5">
          Emission {emissionScale.toFixed(2)}×
          <input type="range" min={0.3} max={2.2} step={0.05} value={emissionScale} onChange={(e) => setEmissionScale(Number(e.target.value))} className="w-16 accent-[#f5b84c]" />
        </label>
        <label className="inline-flex items-center gap-1.5">
          Dust {dustScale.toFixed(2)}×
          <input type="range" min={0.1} max={2.4} step={0.05} value={dustScale} onChange={(e) => setDustScale(Number(e.target.value))} className="w-16 accent-rose-400" />
        </label>
        <label className="inline-flex items-center gap-1.5">
          Exposure {exposure.toFixed(2)}×
          <input type="range" min={0.5} max={2.0} step={0.05} value={exposure} onChange={(e) => setExposure(Number(e.target.value))} className="w-16 accent-[#58c4ff]" />
        </label>
        <button
          type="button"
          onClick={() => setBloomEnabled((v) => !v)}
          className={`px-2 py-0.5 rounded border text-[10px] uppercase cursor-pointer ${
            bloomEnabled ? 'border-[#f5b84c]/50 bg-[#f5b84c]/15 text-[#f5b84c]' : 'border-white/15 text-slate-400 hover:text-white'
          }`}
        >
          {bloomEnabled ? 'Bloom On' : 'Bloom Off'}
        </button>
        <button
          type="button"
          onClick={() => setAutoRotate((v) => !v)}
          className={`px-2 py-0.5 rounded border text-[10px] uppercase cursor-pointer ${
            autoRotate && !flyThrough ? 'border-[#58c4ff]/50 bg-[#58c4ff]/15 text-[#58c4ff]' : 'border-white/15 text-slate-400 hover:text-white'
          }`}
        >
          {autoRotate ? 'Orbit On' : 'Orbit Off'}
        </button>
        <button
          type="button"
          onClick={() => setFlyThrough((v) => !v)}
          className={`px-2 py-0.5 rounded border text-[10px] uppercase cursor-pointer ${
            flyThrough ? 'border-emerald-400/55 bg-emerald-500/20 text-emerald-300' : 'border-white/15 text-slate-400 hover:text-white'
          }`}
        >
          {flyThrough ? 'Fly-Through On' : 'Fly-Through'}
        </button>
        <span className="text-slate-400">
          {fps.samples > 0 ? `${Math.round(fps.fps)} FPS (${fps.frameMs.toFixed(1)} ms)` : '—'}
        </span>
      </div>

      <WebGPUCanvas
        camera={{ fov: 46, near: 0.5, far: 1800, position: [preset.cameraPos[0], preset.cameraPos[1], preset.cameraPos[2]] }}
        toneMapping={THREE.ACESFilmicToneMapping}
        toneMappingExposure={1.12}
        dpr={[1, 1.5]}
      >
        <NebulaSceneInner
          preset={preset}
          stage={stage}
          quality={quality}
          emissionScale={emissionScale}
          dustScale={dustScale}
          exposure={exposure}
          bloomEnabled={bloomEnabled}
          autoRotate={autoRotate}
          flyThrough={flyThrough}
          splatCountTarget={gfx.splatCountTarget}
          onStatus={setStatus}
          onStopFlyThrough={handleStopFlyThrough}
        />
      </WebGPUCanvas>
    </div>
  );
};
