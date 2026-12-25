import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { CustomMolecule } from '../../core/celldesigner/customMolecule';
import {
  ALPHABET_INFO,
  BACKBONE_INFO,
  GeneticConfig,
  SUGAR_INFO,
} from '../../core/celldesigner/genetics';
import { COFACTOR_INFO, ProteinConfig } from '../../core/celldesigner/proteins';
import { clamp } from '../../core/math/mathUtils';
import {
  createWebGPURenderer,
  useGpuBackend,
  type ManagedWebGPURenderer,
} from '../../core/rendering/webgpu';
import {
  classifyWheelGesture,
  createWheelGestureClassifier,
  normalizeWheelDeltaY,
} from '../../core/rendering/TrackpadOrbitControls';
import { DEFAULT_CLICK_TOLERANCE_PX } from '../../core/rendering/useSpatialPicking';
import { Badge } from '../ui';
import {
  buildCustomMoleculeGroup,
  buildDnaHelixGroup,
  buildProteinRibbonGroup,
} from './molecularBuilders3D';

interface MolecularViewer3DProps {
  mode: 'dna' | 'protein' | 'custom';
  genetics: GeneticConfig;
  protein: ProteinConfig;
  customMolecule: CustomMolecule;
  moleculeLibrary?: CustomMolecule[];
  geneBackboneId?: string | null;
  geneSequenceIds?: string[];
  selectedAtomId: number | null;
  onClickAtom?: (atomId: number) => void;
  showUI?: boolean;
  leftDrawerOpen?: boolean;
}

function disposeMoleculeGroup(group: THREE.Group): void {
  const geometries = new Set<THREE.BufferGeometry>();
  const materials = new Set<THREE.Material>();
  group.traverse((obj) => {
    if (obj instanceof THREE.Mesh || obj instanceof THREE.Line) {
      if (obj.geometry) geometries.add(obj.geometry);
      const mat = obj.material;
      if (Array.isArray(mat)) mat.forEach((m) => materials.add(m));
      else if (mat) materials.add(mat);
    }
  });
  geometries.forEach((g) => g.dispose());
  materials.forEach((m) => m.dispose());
}

export const MolecularViewer3D: React.FC<MolecularViewer3DProps> = ({
  mode,
  genetics,
  protein,
  customMolecule,
  moleculeLibrary = [],
  geneBackboneId = null,
  geneSequenceIds = [],
  selectedAtomId,
  onClickAtom,
  showUI = true,
  leftDrawerOpen = false,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const sceneRef = useRef<THREE.Scene | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const modelGroupRef = useRef<THREE.Group | null>(null);
  const onClickAtomRef = useRef(onClickAtom);
  onClickAtomRef.current = onClickAtom;
  const modeRef = useRef(mode);
  modeRef.current = mode;
  const rotRef = useRef({
    x: 0.15,
    y: 0,
    zoom: 1,
    panX: 0,
    panY: 0,
    dragging: false,
    downX: 0,
    downY: 0,
    lastX: 0,
    lastY: 0,
  });
  const { backend } = useGpuBackend();

  // 1. Initialize persistent WebGPU renderer, Scene, Camera, Lights & Orbit Controls once
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const width = container.clientWidth || 640;
    const height = container.clientHeight || 480;

    const scene = new THREE.Scene();
    sceneRef.current = scene;

    const camera = new THREE.PerspectiveCamera(42, width / height, 0.1, 100);
    camera.position.set(0, 0, 11.2);
    cameraRef.current = camera;

    const ambient = new THREE.AmbientLight(0xffffff, 0.72);
    const dir1 = new THREE.DirectionalLight(0xffffff, 1.35);
    dir1.position.set(6, 8, 9);
    const dir2 = new THREE.DirectionalLight(0x38bdf8, 0.55);
    dir2.position.set(-7, -5, -4);
    scene.add(ambient, dir1, dir2);

    let disposed = false;
    let managed: ManagedWebGPURenderer | null = null;
    let rafId = 0;
    const raycaster = new THREE.Raycaster();
    const wheelState = createWheelGestureClassifier();

    const prevContainerOverscroll = container.style.overscrollBehavior;
    const prevContainerTouchAction = container.style.touchAction;
    container.style.overscrollBehavior = 'none';
    container.style.touchAction = 'none';

    const onResize = () => {
      if (!managed || disposed) return;
      const w = container.clientWidth || 640;
      const h = container.clientHeight || 480;
      managed.resize(w, h, camera);
    };

    const onDown = (e: PointerEvent) => {
      rotRef.current.dragging = true;
      rotRef.current.downX = e.clientX;
      rotRef.current.downY = e.clientY;
      rotRef.current.lastX = e.clientX;
      rotRef.current.lastY = e.clientY;
    };

    const onMove = (e: PointerEvent) => {
      if (!rotRef.current.dragging) return;
      const dx = e.clientX - rotRef.current.lastX;
      const dy = e.clientY - rotRef.current.lastY;
      rotRef.current.lastX = e.clientX;
      rotRef.current.lastY = e.clientY;
      rotRef.current.y += dx * 0.01;
      rotRef.current.x = clamp(rotRef.current.x + dy * 0.01, -1.4, 1.4);
    };

    const onUp = (e: PointerEvent) => {
      const wasDragging = rotRef.current.dragging;
      rotRef.current.dragging = false;
      if (!wasDragging || !managed) return;
      const domEl = managed.renderer.domElement;
      const moved = Math.hypot(e.clientX - rotRef.current.downX, e.clientY - rotRef.current.downY);
      if (
        moved <= DEFAULT_CLICK_TOLERANCE_PX &&
        modeRef.current === 'custom' &&
        modelGroupRef.current &&
        cameraRef.current
      ) {
        const rect = domEl.getBoundingClientRect();
        const ndc = new THREE.Vector2(
          ((e.clientX - rect.left) / rect.width) * 2 - 1,
          -((e.clientY - rect.top) / rect.height) * 2 + 1
        );
        raycaster.setFromCamera(ndc, cameraRef.current);
        const hits = raycaster.intersectObjects(modelGroupRef.current.children, false);
        for (const hit of hits) {
          const atomId = hit.object.userData?.atomId;
          if (typeof atomId === 'number' && onClickAtomRef.current) {
            onClickAtomRef.current(atomId);
            break;
          }
        }
      }
    };

    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      e.stopPropagation();
      const kind = classifyWheelGesture(e, wheelState);

      if (kind === 'pinch-zoom') {
        const dy = clamp(normalizeWheelDeltaY(e), -120, 120);
        rotRef.current.zoom = clamp(rotRef.current.zoom * Math.exp(-dy * 0.0085), 0.5, 2.6);
        return;
      }
      if (kind === 'wheel-zoom') {
        const dy = clamp(normalizeWheelDeltaY(e), -300, 300);
        rotRef.current.zoom = clamp(rotRef.current.zoom * Math.exp(-dy * 0.0014), 0.5, 2.6);
        return;
      }
      if (kind === 'trackpad-orbit') {
        const dx = clamp(e.deltaX, -180, 180);
        const dy = clamp(e.deltaY, -180, 180);
        rotRef.current.y -= dx * 0.006;
        rotRef.current.x = clamp(rotRef.current.x - dy * 0.006, -1.4, 1.4);
        return;
      }

      // Trackpad two-finger swipe -> smooth view-plane pan
      const dx = clamp(e.deltaX, -180, 180);
      const dy = clamp(e.deltaY, -180, 180);
      const dist = clamp(11.2 / rotRef.current.zoom, 4.3, 22);
      const fovRad = THREE.MathUtils.degToRad(camera.fov);
      const worldPerPx = (2 * dist * Math.tan(fovRad * 0.5)) / Math.max(1, container.clientHeight || 480);
      rotRef.current.panX = clamp(rotRef.current.panX + dx * worldPerPx, -6.5, 6.5);
      rotRef.current.panY = clamp(rotRef.current.panY - dy * worldPerPx, -6.5, 6.5);
    };

    const preventSafariGesture = (e: Event) => e.preventDefault();

    window.addEventListener('resize', onResize);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);

    let dom: HTMLCanvasElement | null = null;

    void createWebGPURenderer({
      antialias: true,
      alpha: true,
      width,
      height,
    })
      .then((res) => {
        if (disposed) {
          res.dispose();
          return;
        }
        managed = res;
        dom = res.renderer.domElement;
        dom.style.width = '100%';
        dom.style.height = '100%';
        dom.style.display = 'block';
        dom.style.overscrollBehavior = 'none';
        dom.style.touchAction = 'none';
        container.appendChild(dom);
        dom.addEventListener('pointerdown', onDown);
        dom.addEventListener('wheel', onWheel, { passive: false, capture: true });
        dom.addEventListener('gesturestart', preventSafariGesture, { passive: false });
        dom.addEventListener('gesturechange', preventSafariGesture, { passive: false });
        onResize();

        const animate = () => {
          if (disposed || !managed) return;
          const r = rotRef.current;
          if (!r.dragging && modeRef.current !== 'custom') {
            r.y += 0.0055;
          }
          if (modelGroupRef.current) {
            modelGroupRef.current.rotation.x = r.x;
            modelGroupRef.current.rotation.y = r.y;
          }
          camera.position.x = r.panX;
          camera.position.y = r.panY;
          camera.position.z = clamp(11.2 / r.zoom, 4.3, 22);
          managed.renderer.render(scene, camera);
          rafId = requestAnimationFrame(animate);
        };
        rafId = requestAnimationFrame(animate);
      })
      .catch(() => {});

    return () => {
      disposed = true;
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', onResize);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      container.style.overscrollBehavior = prevContainerOverscroll;
      container.style.touchAction = prevContainerTouchAction;
      if (modelGroupRef.current) {
        scene.remove(modelGroupRef.current);
        disposeMoleculeGroup(modelGroupRef.current);
        modelGroupRef.current = null;
      }
      if (dom) {
        dom.removeEventListener('pointerdown', onDown);
        dom.removeEventListener('wheel', onWheel, { capture: true });
        dom.removeEventListener('gesturestart', preventSafariGesture);
        dom.removeEventListener('gesturechange', preventSafariGesture);
        if (dom.parentElement === container) {
          container.removeChild(dom);
        }
      }
      managed?.dispose();
      managed = null;
      sceneRef.current = null;
    };
  }, []);

  // 2. Rebuild 3D molecular geometry in-place without resetting camera or rotation
  useEffect(() => {
    const scene = sceneRef.current;
    if (!scene) return;

    if (modelGroupRef.current) {
      scene.remove(modelGroupRef.current);
      disposeMoleculeGroup(modelGroupRef.current);
    }

    const libMap = new Map(moleculeLibrary.map((m) => [m.id, m]));
    const customBackbone = geneBackboneId ? libMap.get(geneBackboneId) : undefined;
    const customBases = geneSequenceIds
      .map((id) => libMap.get(id))
      .filter((m): m is CustomMolecule => Boolean(m));

    const nextGroup =
      mode === 'dna'
        ? buildDnaHelixGroup(genetics, customBackbone, customBases)
        : mode === 'protein'
        ? buildProteinRibbonGroup(protein)
        : buildCustomMoleculeGroup(customMolecule, selectedAtomId);
    nextGroup.rotation.x = rotRef.current.x;
    nextGroup.rotation.y = rotRef.current.y;
    modelGroupRef.current = nextGroup;
    scene.add(nextGroup);
  }, [mode, genetics, protein, customMolecule, moleculeLibrary, geneBackboneId, geneSequenceIds, selectedAtomId]);

  const bbInfo = BACKBONE_INFO[genetics.backbone];
  const sgInfo = SUGAR_INFO[genetics.sugar];
  const abInfo = ALPHABET_INFO[genetics.baseAlphabet];

  return (
    <div className="w-full h-full relative bg-canvas overflow-hidden select-none">
      <div ref={containerRef} className="w-full h-full cursor-grab active:cursor-grabbing" />

      {showUI && (
        <>
          <div
            className="pointer-events-none absolute top-[calc(var(--zk-hud-inset)+var(--zk-toolbar-h)+12px)] zk-overlay-panel zk-corner-ticks p-3 text-[11px] font-mono space-y-1.5 max-w-[260px] transition-[left] duration-[var(--zk-dur-3)] ease-[var(--zk-ease-out)]"
            style={{ left: leftDrawerOpen ? 'calc(var(--zk-drawer-w) + 2 * var(--zk-hud-inset))' : 'var(--zk-hud-inset)' }}
          >
            {mode === 'dna' ? (
              <>
                <div className="zk-label mb-1">3D Ball-and-Stick Helix (CPK)</div>
                <div className="flex items-center gap-2 text-ink-2">
                  <span className="w-2.5 h-2.5 rounded-full bg-[#f8fafc] inline-block" /> Hydrogen (H)
                </div>
                <div className="flex items-center gap-2 text-ink-2">
                  <span className="w-2.5 h-2.5 rounded-full bg-[#ef4444] inline-block" /> Oxygen (O)
                </div>
                <div className="flex items-center gap-2 text-ink-2">
                  <span className="w-2.5 h-2.5 rounded-full bg-[#3b82f6] inline-block" /> Nitrogen (N)
                </div>
                <div className="flex items-center gap-2 text-ink-2">
                  <span className="w-2.5 h-2.5 rounded-full bg-[#334155] border border-line-strong inline-block" /> Carbon (C)
                </div>
                {genetics.backbone === 'phosphorothioate' && (
                  <div className="flex items-center gap-2 text-ink-2">
                    <span className="w-2.5 h-2.5 rounded-full bg-[#f59e0b] inline-block" /> Sulfur (S)
                  </div>
                )}
                {genetics.backbone === 'borate_ester' && (
                  <div className="flex items-center gap-2 text-ink-2">
                    <span className="w-2.5 h-2.5 rounded-full bg-[#fb7185] inline-block" /> Boron (B)
                  </div>
                )}
                {(genetics.backbone === 'phosphodiester' || genetics.backbone === 'phosphorothioate') && (
                  <div className="flex items-center gap-2 text-ink-2">
                    <span className="w-2.5 h-2.5 rounded-full bg-[#eab308] inline-block" /> Phosphorus (P)
                  </div>
                )}
                {genetics.baseAlphabet === 'metal_pair_4' && (
                  <div className="flex items-center gap-2 text-ink-2">
                    <span className="w-2.5 h-2.5 rounded-full bg-[#22d3ee] inline-block" /> Metallo-Bridge (Cu²⁺)
                  </div>
                )}
                <div className="pt-1 border-t border-line text-[10px] text-accent">
                  {bbInfo.short} · {sgInfo.ringLabel} · {abInfo.pairs.join(' / ')}
                </div>
              </>
            ) : (
              <>
                <div className="zk-label mb-1">
                  {mode === 'protein' ? protein.name : customMolecule.name}
                </div>
                {mode === 'protein' ? (
                  <>
                    <div className="text-accent text-[10px]">
                      Cofactor: {COFACTOR_INFO[protein.cofactor].label}
                    </div>
                    <div className="text-ink-2 text-[10px]">
                      Disulfide Bridges: <span className="zk-num">{protein.disulfideBridges}</span> · α-Helix:{' '}
                      <span className="zk-num">{Math.round(protein.helixRatio * 100)}%</span>
                    </div>
                  </>
                ) : (
                  <div className="text-ok text-[10px]">
                    Click atom to apply tool · Atoms: <span className="zk-num">{customMolecule.atoms.length}</span> · Bonds:{' '}
                    <span className="zk-num">{customMolecule.bonds.length}</span>
                  </div>
                )}
              </>
            )}
          </div>

          <div
            className="pointer-events-none absolute bottom-[var(--zk-hud-inset)] zk-hud-pill text-[10px] text-ink-2 transition-[left] duration-[var(--zk-dur-3)] ease-[var(--zk-ease-out)]"
            style={{ left: leftDrawerOpen ? 'calc(var(--zk-drawer-w) + 2 * var(--zk-hud-inset))' : 'var(--zk-hud-inset)' }}
          >
            Two-finger pan · Pinch zoom · Drag rotate
          </div>

          <div className="pointer-events-none absolute bottom-[var(--zk-hud-inset)] right-[var(--zk-hud-inset)]">
            <div className="zk-hud-pill">
              <Badge tone={backend === 'webgpu' ? 'ok' : 'warn'} dot>
                {backend === 'webgpu' ? 'WebGPU' : backend === 'webgl2' ? 'WebGL2' : 'GPU Init'}
              </Badge>
            </div>
          </div>
        </>
      )}
    </div>
  );
};
