/**
 * Zook Astro: Early Space Age — Interactive Spore-Style 3D Hull Block Renderer
 *
 * Renders editable `CraftHullBlock[]` inside `DrydockBay3D` with:
 *   - Click-to-select + live `@react-three/drei` `<TransformControls>` gizmo
 *     (`translate` / `scale` / `rotate`)
 *   - Real-time bilateral X-mirror twin preview synced during gizmo drags
 *   - Holographic green ghost + mirrored ghost preview during drag-to-surface placement
 *   - Full GPU geometry disposal on unmount / rebuild
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import { TransformControls } from '@react-three/drei';
import * as THREE from 'three';
import type {
  CraftHullBlock,
  ShipClassId,
  SporeHullBlockKind,
} from '../../sim/types';
import type { DrydockMaterials } from './drydockMaterials';
import { disposeGroupGeometries } from './drydockPartMeshes';
import { buildSporeHullBlockGroup } from './sporeHullMeshes';

export type SporeGizmoMode = 'translate' | 'scale' | 'rotate';

export interface HullBlockTransformPatch {
  position: [number, number, number];
  rotation: [number, number, number];
  scale: [number, number, number];
}

function SporeBlockNode({
  block,
  mats,
  isSelected,
  onSelect,
  onRemove,
  registerPrimaryRef,
  mirrorLiveRef,
}: {
  block: CraftHullBlock;
  mats: DrydockMaterials;
  isSelected: boolean;
  onSelect: () => void;
  onRemove: () => void;
  registerPrimaryRef: (el: THREE.Group | null) => void;
  mirrorLiveRef?: React.MutableRefObject<THREE.Group | null>;
}) {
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

  return (
    <>
      <group
        ref={registerPrimaryRef}
        position={block.position}
        rotation={block.rotation}
        scale={block.scale}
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
        {isSelected && (
          <mesh>
            <boxGeometry args={[0.92, 0.72, 1.12]} />
            <meshBasicMaterial color="#38bdf8" wireframe transparent opacity={0.45} depthWrite={false} />
          </mesh>
        )}
      </group>

      {mirrorGrp && (
        <group
          ref={(el) => {
            if (mirrorLiveRef) mirrorLiveRef.current = el;
          }}
          position={[-block.position[0], block.position[1], block.position[2]]}
          rotation={[block.rotation[0], -block.rotation[1], -block.rotation[2]]}
          scale={[-block.scale[0], block.scale[1], block.scale[2]]}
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
  const blockRefs = useRef<Record<string, THREE.Group | null>>({});
  const mirrorRef = useRef<THREE.Group | null>(null);
  const [gizmoTarget, setGizmoTarget] = useState<THREE.Group | null>(null);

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

  return (
    <>
      <group ref={hullRootRef}>
        {blocks.map((blk) => (
          <SporeBlockNode
            key={blk.id}
            block={blk}
            mats={mats}
            isSelected={blk.id === selectedBlockId}
            onSelect={() => onSelectBlock(blk.id)}
            onRemove={() => onRemoveBlock(blk.id)}
            registerPrimaryRef={(el) => {
              blockRefs.current[blk.id] = el;
              if (blk.id === selectedBlockId && el !== gizmoTarget) {
                setGizmoTarget(el);
              }
            }}
            mirrorLiveRef={blk.id === selectedBlockId ? mirrorRef : undefined}
          />
        ))}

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

      {gizmoTarget && selectedBlock && (
        <TransformControls
          object={gizmoTarget}
          mode={gizmoMode}
          size={0.78}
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
