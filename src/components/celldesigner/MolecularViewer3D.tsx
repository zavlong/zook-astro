import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { WebGPURenderer } from 'three/webgpu';
import { CustomMolecule } from '../../core/celldesigner/customMolecule';
import {
  ALPHABET_INFO,
  BACKBONE_INFO,
  GeneticConfig,
  SUGAR_INFO,
} from '../../core/celldesigner/genetics';
import { COFACTOR_INFO, ProteinConfig } from '../../core/celldesigner/proteins';
import { clamp } from '../../core/math/mathUtils';
import { getSharedGPUDevice, patchWebGPURendererGuards } from '../../core/rendering/webgpuRenderer';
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
    dragging: false,
    downX: 0,
    downY: 0,
    lastX: 0,
    lastY: 0,
  });

  // 1. Initialize persistent WebGLRenderer, Scene, Camera, Lights & Orbit Controls once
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

    let rafId = 0;
    let disposed = false;
    let initialized = false;
    let cleanupFns: Array<() => void> = [];
    let rendererRefLocal: WebGPURenderer | null = null;
    let domLocal: HTMLCanvasElement | null = null;

    const ambient = new THREE.AmbientLight(0xffffff, 0.72);
    const dir1 = new THREE.DirectionalLight(0xffffff, 1.35);
    dir1.position.set(6, 8, 9);
    const dir2 = new THREE.DirectionalLight(0x38bdf8, 0.55);
    dir2.position.set(-7, -5, -4);
    scene.add(ambient, dir1, dir2);

    getSharedGPUDevice()
      .then((sharedDevice) => {
        if (disposed) return;
        const rendererParams: Record<string, unknown> = { antialias: true, alpha: true };
        if (sharedDevice) rendererParams.device = sharedDevice;
        const renderer = new WebGPURenderer(
          rendererParams as ConstructorParameters<typeof WebGPURenderer>[0]
        );
        rendererRefLocal = renderer;
        renderer.setSize(width, height);
        renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
        container.appendChild(renderer.domElement);
        domLocal = renderer.domElement;

        const animate = () => {
          if (disposed) return;
          const r = rotRef.current;
          if (!r.dragging && modeRef.current !== 'custom') {
            r.y += 0.0055;
          }
          if (modelGroupRef.current) {
            modelGroupRef.current.rotation.x = r.x;
            modelGroupRef.current.rotation.y = r.y;
          }
          camera.position.z = clamp(11.2 / r.zoom, 5.2, 19);
          renderer.render(scene, camera);
          rafId = requestAnimationFrame(animate);
        };

        const onResize = () => {
          const w = container.clientWidth || 640;
          const h = container.clientHeight || 480;
          camera.aspect = w / h;
          camera.updateProjectionMatrix();
          renderer.setSize(w, h);
        };
        window.addEventListener('resize', onResize);

        const dom = renderer.domElement;
        const raycaster = new THREE.Raycaster();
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
          if (!wasDragging) return;
          const moved = Math.hypot(e.clientX - rotRef.current.downX, e.clientY - rotRef.current.downY);
          if (moved < 6 && modeRef.current === 'custom' && modelGroupRef.current && cameraRef.current) {
            const rect = dom.getBoundingClientRect();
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
          rotRef.current.zoom = clamp(rotRef.current.zoom * (e.deltaY > 0 ? 0.92 : 1.08), 0.6, 2.2);
        };

        dom.addEventListener('pointerdown', onDown);
        window.addEventListener('pointermove', onMove);
        window.addEventListener('pointerup', onUp);
        dom.addEventListener('wheel', onWheel, { passive: false });

        cleanupFns = [
          () => window.removeEventListener('resize', onResize),
          () => dom.removeEventListener('pointerdown', onDown),
          () => window.removeEventListener('pointermove', onMove),
          () => window.removeEventListener('pointerup', onUp),
          () => dom.removeEventListener('wheel', onWheel),
        ];

        renderer
          .init()
          .then(() => {
            initialized = true;
            patchWebGPURendererGuards(renderer);
            if (!disposed) {
              rafId = requestAnimationFrame(animate);
            }
          })
          .catch(() => {
            // Ignore teardown/context errors on rapid navigation
          });
      })
      .catch(() => {
        // Ignore teardown errors
      });

    return () => {
      disposed = true;
      cancelAnimationFrame(rafId);
      cleanupFns.forEach((fn) => fn());

      if (rendererRefLocal) {
        patchWebGPURendererGuards(rendererRefLocal);
      }

      if (modelGroupRef.current) {
        modelGroupRef.current.traverse((obj) => {
          if (obj instanceof THREE.Mesh) {
            try {
              obj.geometry.dispose();
            } catch {}
            const m = obj.material;
            if (Array.isArray(m)) {
              m.forEach((mat) => {
                try {
                  mat.dispose();
                } catch {}
              });
            } else if (m) {
              try {
                m.dispose();
              } catch {}
            }
          }
        });
      }

      if (initialized && rendererRefLocal) {
        try {
          rendererRefLocal.dispose();
        } catch {
          // Ignore Three.js 0.174 WebGPUBackend teardown race
        }
      }
      if (domLocal && domLocal.parentElement === container) {
        container.removeChild(domLocal);
      }
      sceneRef.current = null;
      modelGroupRef.current = null;
    };
  }, []);

  // 2. Rebuild 3D molecular geometry in-place without resetting camera or rotation
  useEffect(() => {
    const scene = sceneRef.current;
    if (!scene) return;

    if (modelGroupRef.current) {
      scene.remove(modelGroupRef.current);
      modelGroupRef.current.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          obj.geometry.dispose();
        }
      });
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
    <div className="w-full h-full relative bg-gradient-to-br from-slate-950 via-[#070d1f] to-slate-950 overflow-hidden select-none">
      <div ref={containerRef} className="w-full h-full cursor-grab active:cursor-grabbing" />

      {/* CPK / Protein Legend Overlay */}
      <div className="pointer-events-none absolute top-4 left-4 bg-slate-950/82 backdrop-blur-md border border-slate-800 rounded-xl p-3 text-[11px] font-mono space-y-1.5">
        {mode === 'dna' ? (
          <>
            <div className="text-white font-bold uppercase tracking-wider text-[10px] mb-1">
              3D Ball-and-Stick Helix (CPK)
            </div>
            <div className="flex items-center gap-2"><span className="w-2.5 h-2.5 rounded-full bg-slate-50 inline-block" /> Hydrogen (H)</div>
            <div className="flex items-center gap-2"><span className="w-2.5 h-2.5 rounded-full bg-red-500 inline-block" /> Oxygen (O)</div>
            <div className="flex items-center gap-2"><span className="w-2.5 h-2.5 rounded-full bg-blue-500 inline-block" /> Nitrogen (N)</div>
            <div className="flex items-center gap-2"><span className="w-2.5 h-2.5 rounded-full bg-slate-700 border border-slate-500 inline-block" /> Carbon (C)</div>
            {genetics.backbone === 'phosphorothioate' && (
              <div className="flex items-center gap-2"><span className="w-2.5 h-2.5 rounded-full bg-amber-500 inline-block" /> Sulfur (S)</div>
            )}
            {genetics.backbone === 'borate_ester' && (
              <div className="flex items-center gap-2"><span className="w-2.5 h-2.5 rounded-full bg-rose-400 inline-block" /> Boron (B)</div>
            )}
            {(genetics.backbone === 'phosphodiester' || genetics.backbone === 'phosphorothioate') && (
              <div className="flex items-center gap-2"><span className="w-2.5 h-2.5 rounded-full bg-yellow-500 inline-block" /> Phosphorus (P)</div>
            )}
            {genetics.baseAlphabet === 'metal_pair_4' && (
              <div className="flex items-center gap-2"><span className="w-2.5 h-2.5 rounded-full bg-cyan-400 inline-block" /> Metallo-Bridge (Cu²⁺)</div>
            )}
            <div className="pt-1 border-t border-slate-800 text-[10px] text-cyan-300">
              {bbInfo.short} &bull; {sgInfo.ringLabel} &bull; {abInfo.pairs.join(' / ')}
            </div>
          </>
        ) : (
          <>
            <div className="text-white font-bold uppercase tracking-wider text-[10px] mb-1">
              {mode === 'protein' ? protein.name : customMolecule.name}
            </div>
            {mode === 'protein' ? (
              <>
                <div className="text-cyan-300 text-[10px]">
                  Cofactor: {COFACTOR_INFO[protein.cofactor].label}
                </div>
                <div className="text-slate-400 text-[10px]">
                  Disulfide Bridges: {protein.disulfideBridges} &bull; α-Helix: {Math.round(protein.helixRatio * 100)}%
                </div>
              </>
            ) : (
              <div className="text-emerald-300 text-[10px]">
                Click any atom to apply tool &bull; Atoms: {customMolecule.atoms.length} &bull; Bonds: {customMolecule.bonds.length}
              </div>
            )}
          </>
        )}
      </div>

      <div className="pointer-events-none absolute bottom-3 left-3 px-3 py-1.5 rounded-lg bg-slate-950/75 backdrop-blur-md border border-slate-800/80 text-[10px] font-mono text-slate-400">
        <span className="text-cyan-300">Drag</span> to rotate 3D molecule &bull; <span className="text-cyan-300">Scroll</span> to zoom
      </div>
    </div>
  );
};
