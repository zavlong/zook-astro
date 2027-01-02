/**
 * Zook Astro: Early Space Age — Interactive Spore-Style 3D Hull Block Renderer
 *
 * Renders sculpted `CraftHullBlock[]` inside `DrydockBay3D` with:
 *   - Default game-native **Grab** mode: click & directly drag blocks smoothly in 3D
 *     on a camera-facing plane with live bilateral X-mirror twin sync
 *   - Sleek luminous Spore selection ring (zero Blender wireframe box clutter!)
 *   - On-demand `@react-three/drei` `<TransformControls>` (`translate` / `scale` / `rotate`)
 *   - Holographic green ghost + mirrored ghost preview during drag-to-surface placement
 *   - Full GPU geometry disposal and guaranteed `OrbitControls` re-enable on unmount
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { TransformControls } from '@react-three/drei';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import type {
  CraftHullBlock,
  ShipClassId,
  SporeHullBlockKind,
} from '../../sim/types';
import type { DrydockMaterials } from './drydockMaterials';
import { disposeGroupGeometries } from './drydockPartMeshes';
import { buildSporeHullBlockGroup } from './sporeHullMeshes';

export type SporeGizmoMode = 'grab' | 'scale' | 'rotate';

export interface HullBlockTransformPatch {
  position: [number, number, number];
  rotation: [number, number, number];
  scale: [number, number, number];
}

type AxisId = 'x' | 'y' | 'z';

const AXIS_SPECS: ReadonlyArray<{
  axis: AxisId;
  color: string;
  hoverColor: string;
  rot: [number, number, number];
  dir: [number, number, number];
}> = [
  { axis: 'x', color: '#fb7185', hoverColor: '#fff1f2', rot: [0, 0, -Math.PI / 2], dir: [1, 0, 0] },
  { axis: 'y', color: '#34d399', hoverColor: '#ecfdf5', rot: [0, 0, 0], dir: [0, 1, 0] },
  { axis: 'z', color: '#38bdf8', hoverColor: '#f0f9ff', rot: [Math.PI / 2, 0, 0], dir: [0, 0, 1] },
];

function SimplifiedAxisHandles({
  handlesRef,
  position,
  onAxisPointerDown,
}: {
  handlesRef: React.MutableRefObject<THREE.Group | null>;
  position: [number, number, number];
  onAxisPointerDown: (axis: AxisId, ev: { clientX: number; clientY: number; button: number }) => void;
}) {
  const [hovered, setHovered] = useState<AxisId | null>(null);

  useEffect(() => {
    return () => {
      if (document.body.style.cursor === 'grab') {
        document.body.style.cursor = '';
      }
    };
  }, []);

  return (
    <group ref={handlesRef} position={position} renderOrder={12}>
      {AXIS_SPECS.map(({ axis, color, hoverColor, rot }) => {
        const isHot = hovered === axis;
        const c = isHot ? hoverColor : color;
        const shaftR = isHot ? 0.024 : 0.017;
        return (
          <group key={axis} rotation={rot}>
            {/* Generous invisible hit cylinder along the entire axis span */}
            <mesh
              position={[0, 0.16, 0]}
              renderOrder={12}
              onPointerOver={(e) => {
                e.stopPropagation();
                setHovered(axis);
                document.body.style.cursor = 'grab';
              }}
              onPointerOut={(e) => {
                e.stopPropagation();
                setHovered((prev) => (prev === axis ? null : prev));
                if (document.body.style.cursor === 'grab') {
                  document.body.style.cursor = '';
                }
              }}
              onPointerDown={(e) => {
                if (e.button !== 0) return;
                e.stopPropagation();
                onAxisPointerDown(axis, {
                  clientX: e.nativeEvent.clientX,
                  clientY: e.nativeEvent.clientY,
                  button: e.button,
                });
              }}
            >
              <cylinderGeometry args={[0.085, 0.085, 1.48, 8]} />
              <meshBasicMaterial transparent opacity={0} depthTest={false} depthWrite={false} />
            </mesh>

            {/* Main glowing axis shaft (-0.44 .. +0.68) */}
            <mesh position={[0, 0.12, 0]} renderOrder={12}>
              <cylinderGeometry args={[shaftR, shaftR, 1.12, 10]} />
              <meshBasicMaterial
                color={c}
                transparent
                opacity={isHot ? 1 : 0.88}
                depthTest={false}
                depthWrite={false}
              />
            </mesh>

            {/* Positive tapered arrow cone tip */}
            <mesh position={[0, 0.76, 0]} renderOrder={12}>
              <coneGeometry args={[isHot ? 0.072 : 0.058, 0.22, 14]} />
              <meshBasicMaterial
                color={c}
                transparent
                opacity={isHot ? 1 : 0.94}
                depthTest={false}
                depthWrite={false}
              />
            </mesh>

            {/* Small opposite stub cap for clear bidirectional affordance */}
            <mesh position={[0, -0.5, 0]} rotation={[Math.PI, 0, 0]} renderOrder={12}>
              <coneGeometry args={[isHot ? 0.052 : 0.04, 0.13, 12]} />
              <meshBasicMaterial
                color={c}
                transparent
                opacity={isHot ? 0.95 : 0.72}
                depthTest={false}
                depthWrite={false}
              />
            </mesh>
          </group>
        );
      })}
    </group>
  );
}

function LuminousSelectionRing() {
  const ringRef = useRef<THREE.Mesh | null>(null);
  const outerRef = useRef<THREE.Mesh | null>(null);

  useFrame(({ clock }) => {
    const t = clock.elapsedTime;
    const pulse = 1 + Math.sin(t * 4.2) * 0.045;
    if (ringRef.current) {
      ringRef.current.scale.setScalar(pulse);
    }
    if (outerRef.current) {
      outerRef.current.rotation.z = t * 0.7;
    }
  });

  return (
    <group>
      {/* Sleek horizontal pulsing selection halo */}
      <mesh ref={ringRef} rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[0.56, 0.015, 8, 48]} />
        <meshBasicMaterial color="#38bdf8" transparent opacity={0.82} depthWrite={false} />
      </mesh>
      {/* Subtle outer segmented accent ring */}
      <mesh ref={outerRef} rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[0.64, 0.008, 6, 48, Math.PI * 1.4]} />
        <meshBasicMaterial color="#7dd3fc" transparent opacity={0.42} depthWrite={false} />
      </mesh>
      {/* Soft center pivot pip */}
      <mesh>
        <sphereGeometry args={[0.04, 10, 10]} />
        <meshBasicMaterial color="#e0f2fe" transparent opacity={0.88} depthWrite={false} />
      </mesh>
    </group>
  );
}

function SporeBlockNode({
  block,
  mats,
  isSelected,
  onSelect,
  onRemove,
  onGrabStart,
  registerPrimaryRef,
  mirrorLiveRef,
}: {
  block: CraftHullBlock;
  mats: DrydockMaterials;
  isSelected: boolean;
  onSelect: () => void;
  onRemove: () => void;
  onGrabStart: (
    e: { clientX: number; clientY: number; button: number },
    primaryGroup: THREE.Group | null,
    mirrorGroup: THREE.Group | null,
    isMirrorHit: boolean
  ) => void;
  registerPrimaryRef: (el: THREE.Group | null) => void;
  mirrorLiveRef?: React.MutableRefObject<THREE.Group | null>;
}) {
  const localRef = useRef<THREE.Group | null>(null);
  const mirrorLocalRef = useRef<THREE.Group | null>(null);
  const primaryGrp = useMemo(
    () => buildSporeHullBlockGroup(block.kind, mats, block.colorSlot),
    [block.kind, block.colorSlot, mats]
  );
  const showMirror = block.mirrorX && Math.abs(block.position[0]) > 0.04;
  const mirrorGrp = useMemo(
    () => (showMirror ? buildSporeHullBlockGroup(block.kind, mats, block.colorSlot) : null),
    [showMirror, block.kind, block.colorSlot, mats]
  );

  useEffect(() => () => disposeGroupGeometries(primaryGrp), [primaryGrp]);
  useEffect(() => {
    if (!mirrorGrp) return;
    return () => disposeGroupGeometries(mirrorGrp);
  }, [mirrorGrp]);

  const setRef = useCallback(
    (el: THREE.Group | null) => {
      localRef.current = el;
      registerPrimaryRef(el);
    },
    [registerPrimaryRef]
  );

  return (
    <>
      <group
        ref={setRef}
        position={block.position}
        rotation={block.rotation}
        scale={block.scale}
        onPointerOver={(e) => {
          e.stopPropagation();
          document.body.style.cursor = 'grab';
        }}
        onPointerOut={() => {
          if (document.body.style.cursor === 'grab') {
            document.body.style.cursor = '';
          }
        }}
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          e.stopPropagation();
          onGrabStart(
            { clientX: e.nativeEvent.clientX, clientY: e.nativeEvent.clientY, button: e.button },
            localRef.current,
            mirrorLocalRef.current,
            false
          );
        }}
        onClick={(e) => {
          e.stopPropagation();
          onSelect();
        }}
        onContextMenu={(e) => {
          e.stopPropagation();
          e.nativeEvent.preventDefault();
          onRemove();
        }}
      >
        <primitive object={primaryGrp} />
        {isSelected && <LuminousSelectionRing />}
      </group>

      {mirrorGrp && (
        <group
          ref={(el) => {
            mirrorLocalRef.current = el;
            if (mirrorLiveRef) mirrorLiveRef.current = el;
          }}
          position={[-block.position[0], block.position[1], block.position[2]]}
          rotation={[block.rotation[0], -block.rotation[1], -block.rotation[2]]}
          scale={[-block.scale[0], block.scale[1], block.scale[2]]}
          onPointerOver={(e) => {
            e.stopPropagation();
            document.body.style.cursor = 'grab';
          }}
          onPointerOut={() => {
            if (document.body.style.cursor === 'grab') {
              document.body.style.cursor = '';
            }
          }}
          onPointerDown={(e) => {
            if (e.button !== 0) return;
            e.stopPropagation();
            onGrabStart(
              { clientX: e.nativeEvent.clientX, clientY: e.nativeEvent.clientY, button: e.button },
              localRef.current,
              mirrorLocalRef.current,
              true
            );
          }}
          onClick={(e) => {
            e.stopPropagation();
            onSelect();
          }}
          onContextMenu={(e) => {
            e.stopPropagation();
            e.nativeEvent.preventDefault();
            onRemove();
          }}
        >
          <primitive object={mirrorGrp} />
        </group>
      )}
    </>
  );
}

function SporeDragGhost({
  kind,
  position,
  mirrorX,
  mats,
}: {
  kind: SporeHullBlockKind;
  position: [number, number, number];
  mirrorX: boolean;
  mats: DrydockMaterials;
}) {
  const ghost = useMemo(() => {
    const g = buildSporeHullBlockGroup(kind, mats, 'primary');
    g.traverse((obj) => {
      if (obj instanceof THREE.Mesh) obj.material = mats.ghostMat;
    });
    return g;
  }, [kind, mats]);
  const mirrorGhost = useMemo(() => {
    if (!mirrorX || Math.abs(position[0]) <= 0.04) return null;
    const g = buildSporeHullBlockGroup(kind, mats, 'primary');
    g.traverse((obj) => {
      if (obj instanceof THREE.Mesh) obj.material = mats.ghostMat;
    });
    return g;
  }, [kind, mirrorX, position, mats]);

  useEffect(() => () => disposeGroupGeometries(ghost), [ghost]);
  useEffect(() => {
    if (!mirrorGhost) return;
    return () => disposeGroupGeometries(mirrorGhost);
  }, [mirrorGhost]);

  return (
    <>
      <group position={position}>
        <primitive object={ghost} />
      </group>
      {mirrorGhost && (
        <group position={[-position[0], position[1], position[2]]} scale={[-1, 1, 1]}>
          <primitive object={mirrorGhost} />
        </group>
      )}
    </>
  );
}

export interface DrydockSporeHullProps {
  blocks: readonly CraftHullBlock[];
  hullId: ShipClassId;
  mats: DrydockMaterials;
  selectedBlockId: string | null;
  gizmoMode: SporeGizmoMode;
  hullRootRef: React.MutableRefObject<THREE.Group | null>;
  dragGhost?: { kind: SporeHullBlockKind; position: [number, number, number]; mirrorX: boolean } | null;
  onSelectBlock: (blockId: string | null) => void;
  onRemoveBlock: (blockId: string) => void;
  onCommitTransform: (blockId: string, patch: HullBlockTransformPatch) => void;
  onGizmoDraggingChange: (dragging: boolean) => void;
}

export function DrydockSporeHull({
  blocks,
  hullId,
  mats,
  selectedBlockId,
  gizmoMode,
  hullRootRef,
  dragGhost,
  onSelectBlock,
  onRemoveBlock,
  onCommitTransform,
  onGizmoDraggingChange,
}: DrydockSporeHullProps) {
  const { camera, gl, controls } = useThree();
  const blockRefs = useRef<Record<string, THREE.Group | null>>({});
  const mirrorRef = useRef<THREE.Group | null>(null);
  const axisHandlesRef = useRef<THREE.Group | null>(null);
  const [gizmoTarget, setGizmoTarget] = useState<THREE.Group | null>(null);

  const directDragRef = useRef<{
    blockId: string;
    group: THREE.Group;
    mirrorGroup: THREE.Group | null;
    plane: THREE.Plane;
    grabOffset: THREE.Vector3;
    isMirrorHit: boolean;
    axis?: AxisId;
    axisOrigin?: THREE.Vector3;
    axisDir?: THREE.Vector3;
    startT?: number;
    startLocalPos?: THREE.Vector3;
    startX: number;
    startY: number;
    moved: boolean;
  } | null>(null);
  const raycasterRef = useRef(new THREE.Raycaster());

  // Stable refs so parent re-renders NEVER trigger the drag useEffect cleanup mid-drag!
  const onCommitRef = useRef(onCommitTransform);
  onCommitRef.current = onCommitTransform;
  const onGizmoDragRef = useRef(onGizmoDraggingChange);
  onGizmoDragRef.current = onGizmoDraggingChange;
  const controlsRef = useRef(controls);
  controlsRef.current = controls;

  const selectedBlock = useMemo(
    () => (selectedBlockId ? blocks.find((b) => b.id === selectedBlockId) ?? null : null),
    [blocks, selectedBlockId]
  );

  // Sync gizmo attachment safely after block mounts/switches
  useEffect(() => {
    if (!selectedBlockId || !selectedBlock) {
      setGizmoTarget(null);
      return;
    }
    const el = blockRefs.current[selectedBlockId] ?? null;
    setGizmoTarget(el);
  }, [selectedBlockId, selectedBlock, blocks.length]);

  // Spore direct-drag window listeners (guaranteed cleanup so OrbitControls never locks)
  useEffect(() => {
    const syncMirrorLive = (primary: THREE.Group, targetMirror: THREE.Group | null) => {
      const m = targetMirror ?? mirrorRef.current;
      if (!m) return;
      m.position.set(-primary.position.x, primary.position.y, primary.position.z);
      m.rotation.set(primary.rotation.x, -primary.rotation.y, -primary.rotation.z);
      m.scale.set(-primary.scale.x, primary.scale.y, primary.scale.z);
    };

    const onMove = (e: PointerEvent) => {
      const dd = directDragRef.current;
      if (!dd) return;
      if (Math.hypot(e.clientX - dd.startX, e.clientY - dd.startY) >= 4) {
        dd.moved = true;
      }
      if (!dd.moved) return;

      const rect = gl.domElement.getBoundingClientRect();
      const ndc = new THREE.Vector2(
        ((e.clientX - rect.left) / rect.width) * 2 - 1,
        -((e.clientY - rect.top) / rect.height) * 2 + 1
      );
      raycasterRef.current.setFromCamera(ndc, camera);
      const hit = new THREE.Vector3();
      if (raycasterRef.current.ray.intersectPlane(dd.plane, hit)) {
        if (dd.axis && dd.axisOrigin && dd.axisDir && dd.startLocalPos && dd.startT !== undefined) {
          // Constrained 1D axis drag (Up/Down, Left/Right, Front/Back)
          const t = hit.clone().sub(dd.axisOrigin).dot(dd.axisDir);
          const delta = t - dd.startT;
          let nx = dd.startLocalPos.x + (dd.axis === 'x' ? delta : 0);
          const ny = dd.startLocalPos.y + (dd.axis === 'y' ? delta : 0);
          const nz = dd.startLocalPos.z + (dd.axis === 'z' ? delta : 0);
          if (dd.axis === 'x' && Math.abs(nx) < 0.08) nx = 0;
          dd.group.position.set(
            Math.max(-3.6, Math.min(3.6, nx)),
            Math.max(-3.6, Math.min(3.6, ny)),
            Math.max(-3.6, Math.min(3.6, nz))
          );
        } else {
          // Free camera-plane Spore drag
          const worldPos = hit.add(dd.grabOffset);
          if (dd.group.parent) {
            dd.group.parent.worldToLocal(worldPos);
          }
          // Mirror dragging on the twin pulls BOTH wings symmetrically
          let nextX = dd.isMirrorHit ? -worldPos.x : worldPos.x;
          // Gentle magnetic centerline snap so fuselages/cockpits lock cleanly
          if (Math.abs(nextX) < 0.08) nextX = 0;
          dd.group.position.set(
            Math.max(-3.6, Math.min(3.6, nextX)),
            Math.max(-3.6, Math.min(3.6, worldPos.y)),
            Math.max(-3.6, Math.min(3.6, worldPos.z))
          );
        }
        if (axisHandlesRef.current) {
          axisHandlesRef.current.position.copy(dd.group.position);
        }
        syncMirrorLive(dd.group, dd.mirrorGroup);
      }
    };

    const endDrag = () => {
      const dd = directDragRef.current;
      if (!dd) return;
      directDragRef.current = null;
      document.body.style.cursor = '';
      const ctrl = controlsRef.current as { enabled?: boolean } | null;
      if (ctrl) ctrl.enabled = true;
      onGizmoDragRef.current(false);
      if (dd.moved) {
        onCommitRef.current(dd.blockId, {
          position: [dd.group.position.x, dd.group.position.y, dd.group.position.z],
          rotation: [dd.group.rotation.x, dd.group.rotation.y, dd.group.rotation.z],
          scale: [
            Math.abs(dd.group.scale.x),
            Math.abs(dd.group.scale.y),
            Math.abs(dd.group.scale.z),
          ],
        });
      }
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', endDrag);
    window.addEventListener('pointercancel', endDrag);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', endDrag);
      window.removeEventListener('pointercancel', endDrag);
      if (directDragRef.current) {
        directDragRef.current = null;
        const ctrl = controlsRef.current as { enabled?: boolean } | null;
        if (ctrl) ctrl.enabled = true;
        onGizmoDragRef.current(false);
      }
      document.body.style.cursor = '';
    };
  }, [camera, gl]);

  const handleGrabStart = useCallback(
    (
      blockId: string,
      ev: { clientX: number; clientY: number; button: number },
      primaryGroup: THREE.Group | null,
      mirrorGroup: THREE.Group | null,
      isMirrorHit: boolean
    ) => {
      onSelectBlock(blockId);
      if (!primaryGroup || ev.button !== 0) return;
      // Allow immediate drag when in 'grab' mode OR whenever grabbing a different block
      if (gizmoMode !== 'grab' && blockId === selectedBlockId) return;

      // SYNCHRONOUSLY disable OrbitControls BEFORE OrbitControls' own pointerdown fires!
      const ctrl = controls as { enabled?: boolean } | null;
      if (ctrl) ctrl.enabled = false;
      onGizmoDraggingChange(true);

      const worldPos = new THREE.Vector3();
      if (isMirrorHit && mirrorGroup) {
        mirrorGroup.getWorldPosition(worldPos);
      } else {
        primaryGroup.getWorldPosition(worldPos);
        if (isMirrorHit) {
          worldPos.x = -worldPos.x;
        }
      }
      const camDir = new THREE.Vector3();
      camera.getWorldDirection(camDir);
      const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(camDir, worldPos);

      const rect = gl.domElement.getBoundingClientRect();
      const ndc = new THREE.Vector2(
        ((ev.clientX - rect.left) / rect.width) * 2 - 1,
        -((ev.clientY - rect.top) / rect.height) * 2 + 1
      );
      raycasterRef.current.setFromCamera(ndc, camera);
      const hit = new THREE.Vector3();
      const grabOffset = raycasterRef.current.ray.intersectPlane(plane, hit)
        ? worldPos.clone().sub(hit)
        : new THREE.Vector3();

      directDragRef.current = {
        blockId,
        group: primaryGroup,
        mirrorGroup,
        plane,
        grabOffset,
        isMirrorHit,
        startX: ev.clientX,
        startY: ev.clientY,
        moved: false,
      };
      document.body.style.cursor = 'grabbing';
    },
    [gizmoMode, selectedBlockId, camera, gl, controls, onSelectBlock, onGizmoDraggingChange]
  );

  const handleAxisGrabStart = useCallback(
    (axis: AxisId, ev: { clientX: number; clientY: number; button: number }) => {
      if (!selectedBlockId || ev.button !== 0) return;
      const primaryGroup = blockRefs.current[selectedBlockId];
      if (!primaryGroup) return;

      // SYNCHRONOUSLY disable OrbitControls BEFORE OrbitControls' own pointerdown fires!
      const ctrl = controls as { enabled?: boolean } | null;
      if (ctrl) ctrl.enabled = false;
      onGizmoDraggingChange(true);

      const localAxis = new THREE.Vector3(
        axis === 'x' ? 1 : 0,
        axis === 'y' ? 1 : 0,
        axis === 'z' ? 1 : 0
      );
      const axisOrigin = new THREE.Vector3();
      primaryGroup.getWorldPosition(axisOrigin);
      const axisDir = localAxis.clone();
      if (primaryGroup.parent) {
        const q = new THREE.Quaternion();
        primaryGroup.parent.getWorldQuaternion(q);
        axisDir.applyQuaternion(q).normalize();
      }

      const camDir = new THREE.Vector3();
      camera.getWorldDirection(camDir);
      const side = new THREE.Vector3().crossVectors(camDir, axisDir);
      const planeNormal = new THREE.Vector3().crossVectors(axisDir, side);
      if (planeNormal.lengthSq() < 1e-4) {
        planeNormal.copy(camDir);
      } else {
        planeNormal.normalize();
      }
      const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(planeNormal, axisOrigin);

      const rect = gl.domElement.getBoundingClientRect();
      const ndc = new THREE.Vector2(
        ((ev.clientX - rect.left) / rect.width) * 2 - 1,
        -((ev.clientY - rect.top) / rect.height) * 2 + 1
      );
      raycasterRef.current.setFromCamera(ndc, camera);
      const hit = new THREE.Vector3();
      const startT = raycasterRef.current.ray.intersectPlane(plane, hit)
        ? hit.sub(axisOrigin).dot(axisDir)
        : 0;

      directDragRef.current = {
        blockId: selectedBlockId,
        group: primaryGroup,
        mirrorGroup: mirrorRef.current,
        plane,
        grabOffset: new THREE.Vector3(),
        isMirrorHit: false,
        axis,
        axisOrigin,
        axisDir,
        startT,
        startLocalPos: primaryGroup.position.clone(),
        startX: ev.clientX,
        startY: ev.clientY,
        moved: false,
      };
      document.body.style.cursor = 'grabbing';
    },
    [selectedBlockId, camera, gl, controls, onGizmoDraggingChange]
  );

  return (
    <>
      <group ref={hullRootRef}>
        {blocks.length === 0 && !dragGhost && (
          <group position={[0, 0, 0]}>
            <mesh rotation={[-Math.PI / 2, 0, 0]}>
              <ringGeometry args={[0.42, 0.46, 48]} />
              <meshBasicMaterial
                color="#38bdf8"
                transparent
                opacity={0.45}
                side={THREE.DoubleSide}
                depthWrite={false}
              />
            </mesh>
            <mesh>
              <sphereGeometry args={[0.055, 12, 12]} />
              <meshBasicMaterial color="#7dd3fc" transparent opacity={0.65} depthWrite={false} />
            </mesh>
          </group>
        )}
        {blocks.map((blk) => (
          <SporeBlockNode
            key={blk.id}
            block={blk}
            mats={mats}
            isSelected={blk.id === selectedBlockId}
            onSelect={() => onSelectBlock(blk.id)}
            onRemove={() => onRemoveBlock(blk.id)}
            onGrabStart={(ev, primaryGrp, mirrorGrp, isMirrorHit) =>
              handleGrabStart(blk.id, ev, primaryGrp, mirrorGrp, isMirrorHit)
            }
            registerPrimaryRef={(el) => {
              blockRefs.current[blk.id] = el;
              if (blk.id === selectedBlockId && el !== gizmoTarget) {
                setGizmoTarget(el);
              }
            }}
            mirrorLiveRef={blk.id === selectedBlockId ? mirrorRef : undefined}
          />
        ))}

        {/* Simplified Game-Native X/Y/Z Axis Arrow Handles (always ship-aligned, never distorted!) */}
        {gizmoMode === 'grab' && selectedBlock && (
          <SimplifiedAxisHandles
            handlesRef={axisHandlesRef}
            position={selectedBlock.position}
            onAxisPointerDown={handleAxisGrabStart}
          />
        )}

        {/* Preserve class-signature fixtures (landing gear / coaxial warp rings) */}
        {hullId === 'lander' && (
          <group>
            {[0, 1, 2, 3].map((i) => {
              const a = (i * Math.PI) / 2 + Math.PI / 4;
              return (
                <group key={`leg-${i}`}>
                  <mesh
                    position={[Math.cos(a) * 0.56, -0.34, Math.sin(a) * 0.56]}
                    rotation={[Math.sin(a) * 0.42, 0, -Math.cos(a) * 0.42]}
                    material={mats.trussMat}
                  >
                    <cylinderGeometry args={[0.03, 0.036, 0.68, 6]} />
                  </mesh>
                  <mesh position={[Math.cos(a) * 0.72, -0.64, Math.sin(a) * 0.72]} material={mats.hullMat}>
                    <cylinderGeometry args={[0.1, 0.12, 0.04, 10]} />
                  </mesh>
                </group>
              );
            })}
          </group>
        )}

        {hullId === 'ftl_vessel' && (
          <group>
            {[0.42, -0.62].map((z, idx) => (
              <group key={`ftl-ring-${idx}`} position={[0, 0, z]} name={idx === 0 ? 'spinRingA' : 'spinRingB'}>
                <mesh material={mats.hullDarkMat}>
                  <torusGeometry args={[1.06, 0.11, 14, 48]} />
                </mesh>
                <mesh material={mats.cyanGlowMat}>
                  <torusGeometry args={[0.95, 0.042, 10, 48]} />
                </mesh>
              </group>
            ))}
          </group>
        )}
      </group>

      {dragGhost && (
        <SporeDragGhost
          kind={dragGhost.kind}
          position={dragGhost.position}
          mirrorX={dragGhost.mirrorX}
          mats={mats}
        />
      )}

      {/* Render precision TransformControls ONLY when user opts out of Grab mode */}
      {gizmoMode !== 'grab' && gizmoTarget && selectedBlock && (
        <TransformControls
          object={gizmoTarget}
          mode={gizmoMode}
          size={0.62}
          onMouseDown={() => onGizmoDraggingChange(true)}
          onObjectChange={() => {
            if (!mirrorRef.current || !gizmoTarget) return;
            mirrorRef.current.position.set(
              -gizmoTarget.position.x,
              gizmoTarget.position.y,
              gizmoTarget.position.z
            );
            mirrorRef.current.rotation.set(
              gizmoTarget.rotation.x,
              -gizmoTarget.rotation.y,
              -gizmoTarget.rotation.z
            );
            mirrorRef.current.scale.set(
              -gizmoTarget.scale.x,
              gizmoTarget.scale.y,
              gizmoTarget.scale.z
            );
          }}
          onMouseUp={() => {
            onGizmoDraggingChange(false);
            if (!gizmoTarget) return;
            onCommitTransform(selectedBlock.id, {
              position: [gizmoTarget.position.x, gizmoTarget.position.y, gizmoTarget.position.z],
              rotation: [gizmoTarget.rotation.x, gizmoTarget.rotation.y, gizmoTarget.rotation.z],
              scale: [
                Math.abs(gizmoTarget.scale.x),
                Math.abs(gizmoTarget.scale.y),
                Math.abs(gizmoTarget.scale.z),
              ],
            });
          }}
        />
      )}
    </>
  );
}
