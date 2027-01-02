/**
 * Zook Astro — `?splatDebug=1` Interactive Volumetric Nebula Sandbox Pane
 *
 * WebGPU: 3D Compute-Baked Radiative-Transfer Volumetric Nebula Engine +
 * Creation Studio drawer (`?create=1` / `#recipe=`), `Source` / `Relit` /
 * `Fine`, `Balanced` / `Quality` / `Ultra`, `Flight` scrubber (0:00–0:32),
 * `Home` / `Side` / `Back` viewpoints, HDR `BloomNode`, and `My nebulae`.
 * WebGL2: falls back seamlessly to `GslNebulaController`.
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { OrbitControls } from '@react-three/drei';
import { useFrame, useThree } from '@react-three/fiber';
import { SlidersHorizontal } from 'lucide-react';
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
  DEFAULT_RECIPES_BY_MORPHOLOGY,
  NebulaCreateDrawer,
  NebulaLibraryModal,
  VOLUMETRIC_NEBULA_PRESETS,
  VolumetricNebulaBloom,
  VolumetricNebulaController,
  cloneRecipe,
  decodeRecipeHash,
  deleteSavedNebula,
  loadSavedNebulae,
  resolvePaletteColors,
  saveNebulaVersion,
  type NebulaLayerKey,
  type NebulaLayerLocks,
  type NebulaRecipe,
  type SavedNebulaVersion,
  type VolumetricNebulaPresetSpec,
  type VolumetricNebulaQuality,
  type VolumetricNebulaStage,
  type VolumetricNebulaStatus,
} from '../nebula';

type ViewpointId = 'home' | 'side' | 'back';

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

function computeFlightPose(tNorm: number, isNursery: boolean): { pos: [number, number, number]; look: [number, number, number] } {
  const t = tNorm * Math.PI * 2;
  const r = 52 + Math.sin(t * 2.0) * 92;
  const x = Math.sin(t) * r;
  const z = Math.cos(t * 0.5) * (r * 0.9 + 14);
  const y = Math.sin(t * 2.2) * 26 + (isNursery ? 14 : 6);
  return { pos: [x, y, z], look: [Math.sin(t * 0.7) * 8, isNursery ? 4 : 0, 0] };
}

function captureThumbnail(canvas: HTMLCanvasElement | null): string {
  if (!canvas) return '';
  try {
    const tmp = document.createElement('canvas');
    tmp.width = 256;
    tmp.height = 144;
    const ctx = tmp.getContext('2d');
    if (!ctx) return '';
    ctx.drawImage(canvas, 0, 0, 256, 144);
    return tmp.toDataURL('image/jpeg', 0.72);
  } catch {
    return '';
  }
}

interface NebulaSceneInnerProps {
  recipe: NebulaRecipe;
  preset: VolumetricNebulaPresetSpec;
  stage: VolumetricNebulaStage;
  quality: VolumetricNebulaQuality;
  exposure: number;
  bloomEnabled: boolean;
  autoRotate: boolean;
  flyThrough: boolean;
  flightRef: React.MutableRefObject<number>;
  viewpointNonce: { id: ViewpointId; nonce: number };
  dragging: boolean;
  splatCountTarget: number;
  onStatus: (s: VolumetricNebulaStatus & { isWebGpu: boolean }) => void;
  onStopFlyThrough: () => void;
  onFlightSync: (t: number) => void;
  onCanvasReady: (canvas: HTMLCanvasElement) => void;
}

const NebulaSceneInner: React.FC<NebulaSceneInnerProps> = ({
  recipe,
  preset,
  stage,
  quality,
  exposure,
  bloomEnabled,
  autoRotate,
  flyThrough,
  flightRef,
  viewpointNonce,
  dragging,
  splatCountTarget,
  onStatus,
  onStopFlyThrough,
  onFlightSync,
  onCanvasReady,
}) => {
  const { gl, scene, camera } = useThree();
  const groupRef = useRef<THREE.Group | null>(null);
  const controlsRef = useRef<OrbitControlsImpl | null>(null);
  const volCtrlRef = useRef<VolumetricNebulaController | null>(null);
  const gslCtrlRef = useRef<GslNebulaController | null>(null);
  const timeRef = useRef(0);
  const lastSyncRef = useRef(0);
  const isWebGpu = useMemo(
    () => resolveRendererBackend(gl as unknown as WebGPURenderer) === 'webgpu',
    [gl]
  );

  useEffect(() => {
    if (gl.domElement instanceof HTMLCanvasElement) onCanvasReady(gl.domElement);
  }, [gl, onCanvasReady]);

  const starPoints = useMemo(() => {
    const count = 2200, pos = new Float32Array(count * 3), col = new Float32Array(count * 3);
    let a = 0x517cc1b7;
    const rng = () => {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    for (let i = 0; i < count; i++) {
      const u = rng() * 2 - 1, th = rng() * Math.PI * 2, r = 340 + rng() * 440, s = Math.sqrt(Math.max(0, 1 - u * u));
      pos[i * 3] = s * Math.cos(th) * r; pos[i * 3 + 1] = u * r; pos[i * 3 + 2] = s * Math.sin(th) * r;
      const tint = rng(), bright = 0.35 + rng() * 0.65;
      col[i * 3] = (tint > 0.72 ? 1.0 : tint < 0.25 ? 0.72 : 0.92) * bright;
      col[i * 3 + 1] = (tint > 0.72 ? 0.85 : 0.92) * bright;
      col[i * 3 + 2] = (tint < 0.25 ? 1.0 : tint > 0.72 ? 0.68 : 0.96) * bright;
    }
    const starfields = (() => {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
      const mat = new THREE.PointsMaterial({ size: 1.45, vertexColors: true, transparent: true, opacity: 0.82, sizeAttenuation: false, depthWrite: false });
      return { geo, mat };
    })();
    return starfields;
  }, []);

  useEffect(() => () => { starPoints.geo.dispose(); starPoints.mat.dispose(); }, [starPoints]);

  useEffect(() => {
    const parentGroup = groupRef.current;
    if (!parentGroup || !isWebGpu || !isNebulaRendererInitialized(gl as unknown as WebGPURenderer)) return;
    const ctrl = new VolumetricNebulaController({
      renderer: gl as unknown as WebGPURenderer,
      parentGroup,
      onStatusChange: (s) => onStatus({ ...s, isWebGpu: true }),
    });
    volCtrlRef.current = ctrl;
    return () => { volCtrlRef.current = null; ctrl.dispose(); };
  }, [gl, isWebGpu, onStatus]);

  useEffect(() => {
    volCtrlRef.current?.setDragging(dragging);
  }, [dragging]);

  const palette = useMemo(
    () => resolvePaletteColors(recipe.palette, preset),
    [recipe.palette, preset]
  );
  const dustScale = 0.35 + recipe.sliders.dust * 1.95;

  useEffect(() => {
    const ctrl = volCtrlRef.current;
    if (!ctrl || !isWebGpu) return;
    ctrl.setParams({
      morphology: recipe.preset, seed: recipe.seed,
      innerColorHex: palette.innerColorHex, outerColorHex: palette.outerColorHex,
      accentColorHex: palette.accentColorHex, dustColorHex: palette.dustColorHex,
      radiusX: 74, radiusY: 70, radiusZ: 74, stage, quality,
      emissionScale: preset.defaultEmission, dustScale, exposure,
      excitation: recipe.sliders.excitation, filaments: recipe.sliders.filaments,
      embedStars: true, toneMapInline: !bloomEnabled, depthTest: true, renderOrder: 1,
      sliders: recipe.sliders, layerSeeds: recipe.layerSeeds,
    });
  }, [isWebGpu, recipe, palette, preset.defaultEmission, stage, quality, dustScale, exposure, bloomEnabled]);

  const fallbackCount = useMemo(
    () => resolveNebulaSplatBudget(recipe.preset === 'nursery' ? 'sector' : 'planetary', splatCountTarget, false),
    [recipe.preset, splatCountTarget]
  );

  useEffect(() => {
    const parentGroup = groupRef.current;
    if (!parentGroup || isWebGpu || !isNebulaRendererInitialized(gl as unknown as WebGPURenderer)) return;
    const ctrl = new GslNebulaController({
      renderer: gl as unknown as WebGPURenderer, scene, parentGroup, isWebGpu: false,
      renderOrder: 1, depthTest: true, sortRadial: recipe.preset !== 'nursery',
      nearFadeStart: 12, nearFadeEnd: 38, driftAmp: 0.52, breathAmp: 0.013, shimmerAmp: 0.085, spatialFreq: 0.032,
      onReadyChange: (ready) => onStatus({ phase: ready ? 'settled' : 'baking', ready, bakeMs: 0, steps: 0, settled: ready, isWebGpu: false }),
    });
    gslCtrlRef.current = ctrl;
    return () => { gslCtrlRef.current = null; ctrl.dispose(); };
  }, [gl, scene, isWebGpu, recipe.preset, onStatus]);

  useEffect(() => {
    if (isWebGpu || !gslCtrlRef.current) return;
    const params: GslNebulaWorkerParams =
      recipe.preset === 'nursery'
        ? { mode: 'sector', count: fallbackCount, seed: recipe.seed, worldRadius: 96, hasDenseNebula: true, baseColorHex: palette.outerColorHex, hexCenterX: 0, hexCenterY: 0, scale: 1 }
        : { mode: 'planetary', morphology: recipe.preset as GslPlanetaryMorphology, count: fallbackCount, seed: recipe.seed, radius: 62, innerColorHex: palette.innerColorHex, outerColorHex: palette.outerColorHex, accentColorHex: palette.accentColorHex };
    gslCtrlRef.current.setMode(params.mode, params);
  }, [isWebGpu, recipe.preset, recipe.seed, palette, fallbackCount]);

  // Apply viewpoint camera transitions (`Home`, `Side`, `Back`)
  useEffect(() => {
    const [hx, hy, hz] = preset.cameraPos;
    if (viewpointNonce.id === 'side') {
      camera.position.set(Math.hypot(hx, hz) * 0.96, hy * 0.5, 18);
    } else if (viewpointNonce.id === 'back') {
      camera.position.set(-hx, hy * 0.85, -hz);
    } else {
      camera.position.set(hx, hy, hz);
    }
    if (controlsRef.current) {
      controlsRef.current.target.set(0, 0, 0);
      controlsRef.current.update();
    } else {
      camera.lookAt(0, 0, 0);
    }
  }, [camera, preset, viewpointNonce]);

  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.05);
    recordGpuFrame();
    timeRef.current += dt;

    if (flyThrough) {
      flightRef.current = (flightRef.current + dt / 32) % 1;
      const pose = computeFlightPose(flightRef.current, recipe.preset === 'nursery');
      state.camera.position.lerp(new THREE.Vector3(...pose.pos), Math.min(1, dt * 3.0));
      if (controlsRef.current) {
        controlsRef.current.target.set(...pose.look);
        controlsRef.current.update();
      }
      if (timeRef.current - lastSyncRef.current > 0.12) {
        lastSyncRef.current = timeRef.current;
        onFlightSync(flightRef.current);
      }
    }

    if (isWebGpu) {
      volCtrlRef.current?.syncFrame(timeRef.current, dt, state.camera, {
        emissionScale: preset.defaultEmission,
        dustScale,
        exposure,
        stage,
        quality,
      });
    } else {
      gslCtrlRef.current?.syncFrame(timeRef.current, state.camera, preset.defaultEmission, 1.0, dustScale);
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
        onStart={() => { if (flyThrough) onStopFlyThrough(); }}
      />
      <VolumetricNebulaBloom enabled={bloomEnabled} isWebGpu={isWebGpu} />
    </>
  );
};

export const SplatDebugNebulaPane: React.FC = () => {
  const gfx = useGraphicsSettings();
  const fps = useGpuFps(350);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const flightRef = useRef(0);

  const [recipe, setRecipe] = useState<NebulaRecipe>(() => {
    const fromHash = decodeRecipeHash(window.location.hash);
    return fromHash ?? cloneRecipe(DEFAULT_RECIPES_BY_MORPHOLOGY.bipolar);
  });
  const [undoStack, setUndoStack] = useState<NebulaRecipe[]>([]);
  const [locks, setLocks] = useState<NebulaLayerLocks>({ form: false, pulses: false, threads: false, dust: false });
  const [createOpen, setCreateOpen] = useState(() => new URLSearchParams(window.location.search).get('create') === '1');
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [savedItems, setSavedItems] = useState<SavedNebulaVersion[]>(() => loadSavedNebulae());
  const [dragging, setDragging] = useState(false);
  const [stage, setStage] = useState<VolumetricNebulaStage>('fine');
  const [quality, setQuality] = useState<VolumetricNebulaQuality>('quality');
  const [exposure, setExposure] = useState(recipe.exposure);
  const [bloomEnabled, setBloomEnabled] = useState(true);
  const [autoRotate, setAutoRotate] = useState(true);
  const [flyThrough, setFlyThrough] = useState(false);
  const [flightUi, setFlightUi] = useState(0);
  const [viewpoint, setViewpoint] = useState<{ id: ViewpointId; nonce: number }>({ id: 'home', nonce: 0 });
  const [status, setStatus] = useState<VolumetricNebulaStatus & { isWebGpu: boolean }>({
    phase: 'baking', ready: false, bakeMs: 0, steps: 96, settled: false, isWebGpu: true,
  });

  useEffect(() => {
    const onHash = () => {
      const next = decodeRecipeHash(window.location.hash);
      if (next) { setRecipe(next); setExposure(next.exposure); }
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  const preset = VOLUMETRIC_NEBULA_PRESETS.find((p) => p.id === recipe.preset) ?? VOLUMETRIC_NEBULA_PRESETS[0];

  const handleChangeRecipe = useCallback((next: NebulaRecipe, pushUndo = true) => {
    setRecipe((prev) => {
      if (pushUndo) setUndoStack((st) => [...st.slice(-29), cloneRecipe(prev)]);
      return next;
    });
  }, []);

  const handleSelectPreset = (p: VolumetricNebulaPresetSpec) => {
    const next = cloneRecipe(DEFAULT_RECIPES_BY_MORPHOLOGY[p.id]);
    handleChangeRecipe(next, true);
    setExposure(next.exposure);
    setViewpoint((v) => ({ id: 'home', nonce: v.nonce + 1 }));
  };

  const handleUndo = () => {
    setUndoStack((st) => {
      if (st.length === 0) return st;
      const last = st[st.length - 1];
      setRecipe(last);
      setExposure(last.exposure);
      return st.slice(0, -1);
    });
  };

  const handleToggleLock = (layer: NebulaLayerKey) => {
    setLocks((prev) => ({ ...prev, [layer]: !prev[layer] }));
  };

  const handleStopFlyThrough = useCallback(() => setFlyThrough(false), []);
  const handleCanvasReady = useCallback((c: HTMLCanvasElement) => { canvasRef.current = c; }, []);
  const fmtSec = (t: number) => {
    const s = Math.round(t * 32);
    return `0:${String(s).padStart(2, '0')}`;
  };

  return (
    <div className="relative h-full w-full bg-[#02040a] overflow-hidden">
      {/* Top HUD Bar */}
      <div className="absolute top-3 left-3 z-10 flex flex-wrap items-center gap-2 max-w-[92%]">
        <div className="px-2.5 py-1 rounded border border-[#f5b84c]/45 bg-black/75 backdrop-blur font-mono text-[10.5px] uppercase tracking-[0.08em] text-[#f5b84c]">
          VOLUMETRIC NEBULA · {preset.shortLabel} · {stage.toUpperCase()} ·{' '}
          {status.isWebGpu ? `${status.steps} steps (${status.phase.toUpperCase()})${status.bakeMs > 0 ? ` · ${status.bakeMs.toFixed(0)} ms` : ''} · WebGPU` : 'WebGL2'}
        </div>

        <div className="inline-flex rounded border border-white/15 bg-black/70 backdrop-blur p-0.5">
          {VOLUMETRIC_NEBULA_PRESETS.map((p) => (
            <button key={p.id} type="button" onClick={() => handleSelectPreset(p)} title={p.subtitle}
              className={`px-2 py-1 rounded text-[10px] font-mono uppercase cursor-pointer transition-colors ${recipe.preset === p.id ? 'bg-[#58c4ff]/25 text-[#58c4ff]' : 'text-slate-400 hover:text-white'}`}>
              {p.shortLabel}
            </button>
          ))}
        </div>

        <div className="inline-flex rounded border border-[#f5b84c]/30 bg-black/75 backdrop-blur p-0.5">
          {STAGES.map((st) => (
            <button key={st.id} type="button" onClick={() => setStage(st.id)}
              className={`px-2 py-1 rounded text-[10px] font-mono uppercase cursor-pointer transition-colors ${stage === st.id ? 'bg-[#f5b84c]/25 text-[#f5b84c]' : 'text-slate-400 hover:text-white'}`}>
              {st.label}
            </button>
          ))}
        </div>

        <div className="inline-flex rounded border border-white/15 bg-black/70 backdrop-blur p-0.5">
          {QUALITIES.map((q) => (
            <button key={q.id} type="button" onClick={() => setQuality(q.id)}
              className={`px-2 py-1 rounded text-[10px] font-mono uppercase cursor-pointer transition-colors ${quality === q.id ? 'bg-emerald-500/20 text-emerald-300' : 'text-slate-400 hover:text-white'}`}>
              {q.label}
            </button>
          ))}
        </div>

        <button type="button" onClick={() => setCreateOpen((v) => !v)}
          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded border font-mono text-[10.5px] uppercase cursor-pointer transition-colors ${createOpen ? 'border-[#f5b84c]/60 bg-[#f5b84c]/20 text-[#f5b84c]' : 'border-white/20 bg-black/75 text-slate-200 hover:border-[#f5b84c]/50 hover:text-[#f5b84c]'}`}>
          <SlidersHorizontal className="size-3" /> Create
        </button>
      </div>

      {/* Bottom Transport & Controls */}
      <div className="absolute bottom-3 left-3 z-10 flex flex-wrap items-center gap-2.5 px-3 py-1.5 rounded border border-white/15 bg-black/75 backdrop-blur font-mono text-[10px] text-slate-300">
        <button type="button" onClick={() => setFlyThrough((v) => !v)}
          className={`px-2.5 py-0.5 rounded border uppercase cursor-pointer ${flyThrough ? 'border-emerald-400/55 bg-emerald-500/20 text-emerald-300' : 'border-[#f5b84c]/45 bg-[#f5b84c]/15 text-[#f5b84c]'}`}>
          {flyThrough ? 'Pause' : 'Fly through'}
        </button>
        <label className="inline-flex items-center gap-1.5">
          Flight
          <input type="range" min={0} max={1} step={0.01} value={flightUi}
            onChange={(e) => { const v = Number(e.target.value); flightRef.current = v; setFlightUi(v); }}
            className="w-20 accent-[#f5b84c]" />
          <span className="tabular-nums text-slate-400 w-7">{fmtSec(flightUi)}</span>
        </label>
        <div className="inline-flex rounded border border-white/15 bg-black/50 p-0.5">
          {(['home', 'side', 'back'] as const).map((vp) => (
            <button key={vp} type="button" onClick={() => { setFlyThrough(false); setViewpoint((p) => ({ id: vp, nonce: p.nonce + 1 })); }}
              className={`px-1.5 py-0.5 rounded uppercase cursor-pointer ${viewpoint.id === vp ? 'bg-[#58c4ff]/20 text-[#58c4ff]' : 'text-slate-400 hover:text-white'}`}>
              {vp}
            </button>
          ))}
        </div>
        <label className="inline-flex items-center gap-1">
          Exp {exposure.toFixed(2)}×
          <input type="range" min={0.5} max={2.0} step={0.05} value={exposure} onChange={(e) => setExposure(Number(e.target.value))} className="w-14 accent-[#58c4ff]" />
        </label>
        <button type="button" onClick={() => setBloomEnabled((v) => !v)}
          className={`px-2 py-0.5 rounded border uppercase cursor-pointer ${bloomEnabled ? 'border-[#f5b84c]/50 bg-[#f5b84c]/15 text-[#f5b84c]' : 'border-white/15 text-slate-400 hover:text-white'}`}>
          {bloomEnabled ? 'Bloom' : 'No Bloom'}
        </button>
        <button type="button" onClick={() => setAutoRotate((v) => !v)}
          className={`px-2 py-0.5 rounded border uppercase cursor-pointer ${autoRotate && !flyThrough ? 'border-[#58c4ff]/50 bg-[#58c4ff]/15 text-[#58c4ff]' : 'border-white/15 text-slate-400 hover:text-white'}`}>
          {autoRotate ? 'Orbit' : 'Static'}
        </button>
        <span className="text-slate-400 tabular-nums">
          {fps.samples > 0 ? `${Math.round(fps.fps)} FPS (${fps.frameMs.toFixed(1)} ms)` : '—'}
        </span>
      </div>

      {/* Creation Studio Drawer */}
      {createOpen && (
        <NebulaCreateDrawer
          recipe={recipe} locks={locks} canUndo={undoStack.length > 0} savedCount={savedItems.length}
          onChangeRecipe={handleChangeRecipe} onToggleLock={handleToggleLock} onUndo={handleUndo}
          onOpenLibrary={() => setLibraryOpen(true)} onClose={() => setCreateOpen(false)} onDragChange={setDragging}
        />
      )}

      {/* My Nebulae Library Modal */}
      <NebulaLibraryModal
        open={libraryOpen} items={savedItems} activeRecipe={recipe}
        onSave={(name) => setSavedItems(saveNebulaVersion(name, recipe, captureThumbnail(canvasRef.current)))}
        onRestore={(item) => { handleChangeRecipe(cloneRecipe(item.recipe), true); setExposure(item.recipe.exposure); }}
        onDelete={(id) => setSavedItems(deleteSavedNebula(id))} onClose={() => setLibraryOpen(false)}
      />

      <WebGPUCanvas
        camera={{ fov: 46, near: 0.5, far: 1800, position: [preset.cameraPos[0], preset.cameraPos[1], preset.cameraPos[2]] }}
        toneMapping={THREE.ACESFilmicToneMapping} toneMappingExposure={1.12} dpr={[1, 1.5]}
      >
        <NebulaSceneInner
          recipe={recipe} preset={preset} stage={stage} quality={quality} exposure={exposure}
          bloomEnabled={bloomEnabled} autoRotate={autoRotate} flyThrough={flyThrough}
          flightRef={flightRef} viewpointNonce={viewpoint} dragging={dragging}
          splatCountTarget={gfx.splatCountTarget} onStatus={setStatus}
          onStopFlyThrough={handleStopFlyThrough} onFlightSync={setFlightUi} onCanvasReady={handleCanvasReady}
        />
      </WebGPUCanvas>
    </div>
  );
};
