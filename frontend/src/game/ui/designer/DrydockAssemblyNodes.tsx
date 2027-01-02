/**
 * Zook Astro: Early Space Age — 3D Snap-Tree Assembly Node Renderer
 *
 * Shared modular builder used by DrydockBay3D (Phase 1) and reusable directly
 * for live system/orbit ship rendering (Phase 3). Renders radial symmetry clones
 * (`1×/2×/4×/6×` around Z), per-node scaling, propellant-tinted tanks, dynamic
 * truss child sockets, selection rings, and engine-mode-filtered test-fire plumes.
 */

import { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import {
  getAllAssemblySockets,
  getChassisSockets,
  type AssemblySocketDef,
} from '../../sim/craftAssembly';
import type {
  CraftAssemblyNode,
  CraftAssemblyTree,
  CraftSymmetryCount,
} from '../../sim/types';
import type { DrydockMaterials } from './drydockMaterials';
import { buildShipPartGroup, disposeGroupGeometries } from './drydockPartMeshes';

export interface ResolvedNodePlacement {
  node: CraftAssemblyNode;
  worldPos: [number, number, number];
  symmetryAngles: number[];
  attachDir: [number, number, number];
  parentSymAngles: number[];
}

function rotateAroundZ(p: [number, number, number], angleRad: number): [number, number, number] {
  const c = Math.cos(angleRad);
  const s = Math.sin(angleRad);
  return [p[0] * c - p[1] * s, p[0] * s + p[1] * c, p[2]];
}

export function symmetryAnglesFor(sym: CraftSymmetryCount): number[] {
  if (sym <= 1) return [0];
  const out: number[] = [];
  for (let i = 0; i < sym; i++) {
    out.push((i / sym) * Math.PI * 2);
  }
  return out;
}

export function resolveAssemblyNodeSockets(tree: CraftAssemblyTree): {
  sockets: AssemblySocketDef[];
  socketWorldMap: Map<string, { pos: [number, number, number]; attachDir: [number, number, number]; angleOffsets: number[]; radial: boolean; label: string; ringRadius: number }>;
} {
  const allSockets = getAllAssemblySockets(tree);
  const baseSockets = getChassisSockets(tree.rootHullId);
  const byId = new Map(tree.nodes.map((n) => [n.id, n]));
  const socketWorldMap = new Map<
    string,
    {
      pos: [number, number, number];
      attachDir: [number, number, number];
      angleOffsets: number[];
      radial: boolean;
      label: string;
      ringRadius: number;
    }
  >();

  for (const s of baseSockets) {
    socketWorldMap.set(s.socketId, {
      pos: s.offsetLocal,
      attachDir: s.attachDir,
      angleOffsets: [0],
      radial: s.radial,
      label: s.label,
      ringRadius: s.ringRadius,
    });
  }

  // Resolve child sockets on trusses (up to 3 passes matching MAX_ASSEMBLY_DEPTH)
  for (let pass = 0; pass < 3; pass++) {
    for (const s of allSockets) {
      if (!s.parentId || socketWorldMap.has(s.socketId)) continue;
      const parentNode = byId.get(s.parentId);
      if (!parentNode) continue;
      const parentSock = socketWorldMap.get(parentNode.socketId);
      if (!parentSock) continue;
      const localOff: [number, number, number] = [
        parentSock.pos[0] + s.offsetLocal[0],
        parentSock.pos[1] + s.offsetLocal[1],
        parentSock.pos[2] + s.offsetLocal[2],
      ];
      const angles =
        parentNode.symmetry > 1
          ? symmetryAnglesFor(parentNode.symmetry)
          : parentSock.angleOffsets;
      socketWorldMap.set(s.socketId, {
        pos: localOff,
        attachDir: s.attachDir,
        angleOffsets: angles,
        radial: s.radial,
        label: s.label,
        ringRadius: s.ringRadius,
      });
    }
  }

  return { sockets: allSockets, socketWorldMap };
}

function PartMeshInstance({
  partId,
  mats,
  burn,
  tankPropellant,
  nodeScale,
  isSelected,
  onPointerDown,
  onClick,
  onContextMenu,
}: {
  partId: string;
  mats: DrydockMaterials;
  burn: boolean;
  tankPropellant?: string;
  nodeScale: number;
  isSelected: boolean;
  onPointerDown: (clientX: number, clientY: number) => void;
  onClick: () => void;
  onContextMenu: () => void;
}) {
  const grpRef = useRef<THREE.Group | null>(null);
  const animRef = useRef(0.75);

  const partGroup = useMemo(() => {
    return buildShipPartGroup(partId, mats, { burn, tankPropellant });
  }, [partId, mats, burn, tankPropellant]);

  useEffect(() => {
    animRef.current = 0.75;
    return () => disposeGroupGeometries(partGroup);
  }, [partGroup]);

  useFrame(({ clock }, rawDelta) => {
    const dt = Math.min(rawDelta, 0.05);
    if (animRef.current < 0.999) {
      animRef.current += (1 - animRef.current) * Math.min(1, dt * 11);
    }
    if (grpRef.current) {
      const pulse = burn ? 1 + Math.sin(clock.elapsedTime * 34) * 0.025 : 1;
      grpRef.current.scale.setScalar(animRef.current * nodeScale * pulse);
    }
  });

  return (
    <group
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
        onPointerDown(e.nativeEvent.clientX, e.nativeEvent.clientY);
      }}
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
      onContextMenu={(e) => {
        e.stopPropagation();
        e.nativeEvent.preventDefault();
        onContextMenu();
      }}
    >
      <group ref={grpRef} scale={nodeScale * 0.75}>
        <primitive object={partGroup} />
      </group>
      {isSelected && (
        <mesh rotation={[Math.PI / 2, 0, 0]} material={mats.snapRingActiveMat}>
          <torusGeometry args={[0.36 * nodeScale, 0.022, 8, 28]} />
        </mesh>
      )}
    </group>
  );
}

export function DrydockAssemblyNodes({
  tree,
  mats,
  testActive,
  activeEngineMode,
  selectedNodeId,
  onSelectNode,
  onRemoveNode,
  onStartMoveNode,
}: {
  tree: CraftAssemblyTree;
  mats: DrydockMaterials;
  testActive: boolean;
  activeEngineMode: string | 'auto';
  selectedNodeId: string | null;
  onSelectNode: (nodeId: string | null) => void;
  onRemoveNode: (nodeId: string) => void;
  onStartMoveNode?: (node: CraftAssemblyNode, clientX: number, clientY: number) => void;
}) {
  const { controls } = useThree();
  const { socketWorldMap } = useMemo(() => resolveAssemblyNodeSockets(tree), [tree]);

  const handleNodePointerDown = (node: CraftAssemblyNode, cx: number, cy: number) => {
    // SYNCHRONOUSLY lock OrbitControls before its DOM pointerdown runs!
    const ctrl = controls as { enabled?: boolean } | null;
    if (ctrl) ctrl.enabled = false;
    const restore = () => {
      if (ctrl) ctrl.enabled = true;
      window.removeEventListener('pointerup', restore);
      window.removeEventListener('pointercancel', restore);
    };
    window.addEventListener('pointerup', restore);
    window.addEventListener('pointercancel', restore);
    onStartMoveNode?.(node, cx, cy);
  };

  return (
    <group>
      {tree.nodes.map((node) => {
        const sock = socketWorldMap.get(node.socketId);
        if (!sock) return null;

        const baseAngles = sock.angleOffsets;
        const angles =
          node.symmetry > 1
            ? symmetryAnglesFor(node.symmetry)
            : baseAngles;

        const isBurn =
          testActive &&
          node.category === 'propulsion' &&
          (activeEngineMode === 'auto' || activeEngineMode === node.partId);
        const isSelected = selectedNodeId === node.id;

        return angles.map((angle, cloneIdx) => {
          const rotPos = rotateAroundZ(sock.pos, angle);
          return (
            <group
              key={`${node.id}-${cloneIdx}-${node.partId}-${node.tankPropellant ?? ''}`}
              position={rotPos}
              rotation={[0, 0, angle]}
            >
              <PartMeshInstance
                partId={node.partId}
                mats={mats}
                burn={isBurn}
                tankPropellant={node.tankPropellant}
                nodeScale={node.scale}
                isSelected={isSelected}
                onPointerDown={(cx, cy) => handleNodePointerDown(node, cx, cy)}
                onClick={() => onSelectNode(node.id)}
                onContextMenu={() => onRemoveNode(node.id)}
              />
            </group>
          );
        });
      })}
    </group>
  );
}
