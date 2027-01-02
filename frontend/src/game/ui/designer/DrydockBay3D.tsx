/**
 * Zook Astro: Early Space Age — Full-Bleed 3D Orbital Drydock Assembly Bay
 *
 * Renders a dark aerospace truss cage with overhead robotic gantry crane arms,
 * glowing deck rails, modular ship/station chassis + installed 3D parts, interactive
 * snap docking collars, holographic 3D drag ghosts, dashed LineSegments alignment
 * guides, and real-time screen-space snap badge projection.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import * as THREE from 'three';
import type {
  CraftAssemblyNode,
  CraftAssemblyTree,
  CraftPaintLivery,
  CraftSymmetryCount,
  ShipClassId,
  ShipSlotCategory,
  SporeHullBlockKind,
  StationBayId,
  StationChassis,
} from '../../sim/types';
import {
  DrydockAssemblyNodes,
  resolveAssemblyNodeSockets,
  symmetryAnglesFor,
} from './DrydockAssemblyNodes';
import {
  DrydockSporeHull,
  type HullBlockTransformPatch,
  type SporeGizmoMode,
} from './DrydockSporeHull';
import {
  buildShipChassisGroup,
  buildStationChassisGroup,
  getShipHardpoints,
  getStationHardpoints,
  type HardpointSpec,
} from './drydockChassisMeshes';
import { createDrydockMaterials, type DrydockMaterials } from './drydockMaterials';
import {
  buildShipPartGroup,
  buildStationBayGroup,
  disposeGroupGeometries,
} from './drydockPartMeshes';

export interface ActiveDragPayload {
  kind: 'ship' | 'station' | 'hull_block';
  partId: string;
  label: string;
  category?: ShipSlotCategory;
  mirrorX?: boolean;
  clientX: number;
  clientY: number;
}

export interface SnapBadgeState {
  hardpointId: string;
  parentId?: string | null;
  label: string;
  x: number;
  y: number;
  surfacePos?: [number, number, number];
  surfaceNormal?: [number, number, number];
}

export interface DrydockBay3DProps {
  mode: 'ship' | 'station';
  empireColor: string;
  hullId: ShipClassId;
  shipModules: Partial<Record<ShipSlotCategory, string>>;
  shipThrusters?: readonly string[];
  assemblyTree?: CraftAssemblyTree;
  paintLivery?: CraftPaintLivery;
  activeSymmetry?: CraftSymmetryCount;
  activeEngineMode?: string | 'auto';
  selectedNodeId?: string | null;
  onSelectNode?: (nodeId: string | null) => void;
  onRemoveNode?: (nodeId: string) => void;
  onStartMoveNode?: (node: CraftAssemblyNode, clientX: number, clientY: number) => void;
  selectedHullBlockId?: string | null;
  gizmoMode?: SporeGizmoMode;
  onSelectHullBlock?: (blockId: string | null) => void;
  onCommitHullBlockTransform?: (blockId: string, patch: HullBlockTransformPatch) => void;
  onRemoveHullBlock?: (blockId: string) => void;
  stationChassis: StationChassis;
  stationBays: Array<StationBayId | null>;
  stationSpinRadiusM?: number;
  stationSpinRpm?: number;
  testActive: boolean;
  dragPayload: ActiveDragPayload | null;
  selectedHardpointId: string | null;
  onSelectHardpoint: (id: string | null) => void;
  onRemoveHardpoint: (id: string) => void;
  onSnapTargetChange: (snap: SnapBadgeState | null) => void;
}

function makeDashedLineGeometry(
  from: THREE.Vector3,
  to: THREE.Vector3,
  radius: number,
  attachDir: THREE.Vector3
): THREE.BufferGeometry {
  const pts: number[] = [];
  const up = Math.abs(attachDir.y) > 0.85 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
  const sideA = new THREE.Vector3().crossVectors(attachDir, up).normalize();
  const sideB = new THREE.Vector3().crossVectors(attachDir, sideA).normalize();
  const rails = [
    sideA.clone().multiplyScalar(radius * 0.85),
    sideA.clone().multiplyScalar(-radius * 0.85),
    sideB.clone().multiplyScalar(radius * 0.85),
    sideB.clone().multiplyScalar(-radius * 0.85),
  ];
  const segments = 6;
  for (const offset of rails) {
    for (let i = 0; i < segments; i++) {
      const t0 = i / segments;
      const t1 = t0 + 0.52 / segments;
      const p0 = from.clone().lerp(to, t0).add(offset);
      const p1 = from.clone().lerp(to, Math.min(1, t1)).add(offset);
      pts.push(p0.x, p0.y, p0.z, p1.x, p1.y, p1.z);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
  return geo;
}

function DrydockCage({ mats }: { mats: DrydockMaterials }) {
  const yDeck = -1.62;
  const starGeo = useMemo(() => {
    const count = 360;
    const pos = new Float32Array(count * 3);
    const col = new Float32Array(count * 3);
    const palette = [
      new THREE.Color('#dbeafe'),
      new THREE.Color('#f8fafc'),
      new THREE.Color('#fde68a'),
      new THREE.Color('#93c5fd'),
    ];
    for (let i = 0; i < count; i++) {
      const theta = ((i * 137.508) % 360) * (Math.PI / 180);
      const phi = Math.acos(1 - 2 * ((i + 0.5) / count));
      const r = 22 + (i % 9) * 2.2;
      pos[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      pos[i * 3 + 1] = r * Math.cos(phi);
      pos[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);
      const c = palette[i % palette.length];
      col[i * 3] = c.r;
      col[i * 3 + 1] = c.g;
      col[i * 3 + 2] = c.b;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    return g;
  }, []);
  useEffect(() => () => starGeo.dispose(), [starGeo]);

  return (
    <group>
      {/* Multi-Tinted Orbital Starfield */}
      <points geometry={starGeo}>
        <pointsMaterial vertexColors size={0.11} transparent opacity={0.72} sizeAttenuation />
      </points>

      {/* Distant Planetary Horizon Limb & Atmospheric Halo */}
      <group position={[0, -18.5, -16]}>
        <mesh>
          <sphereGeometry args={[17.5, 48, 32]} />
          <meshStandardMaterial color="#0d2238" roughness={0.86} metalness={0.12} />
        </mesh>
        <mesh>
          <sphereGeometry args={[17.85, 48, 32]} />
          <meshBasicMaterial color="#38bdf8" transparent opacity={0.14} side={THREE.BackSide} depthWrite={false} />
        </mesh>
        <mesh>
          <sphereGeometry args={[18.35, 48, 32]} />
          <meshBasicMaterial color="#0ea5e9" transparent opacity={0.07} side={THREE.BackSide} depthWrite={false} />
        </mesh>
      </group>

      {/* Sleek Circular Holographic Turntable Pedestal */}
      <group position={[0, yDeck, 0]}>
        {/* Dark anodized metallic circular deck */}
        <mesh position={[0, -0.08, 0]}>
          <cylinderGeometry args={[3.4, 3.68, 0.14, 56]} />
          <meshStandardMaterial color="#101a2a" metalness={0.65} roughness={0.38} />
        </mesh>
        {/* Outer bevel rim ring */}
        <mesh position={[0, 0.0, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <ringGeometry args={[3.18, 3.4, 64]} />
          <meshStandardMaterial color="#1f2f45" metalness={0.72} roughness={0.32} />
        </mesh>
        {/* Two crisp recessed concentric holographic calibration rings */}
        <mesh position={[0, 0.004, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <ringGeometry args={[2.12, 2.155, 64]} />
          <meshBasicMaterial color="#38bdf8" transparent opacity={0.34} depthWrite={false} />
        </mesh>
        <mesh position={[0, 0.004, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <ringGeometry args={[3.04, 3.075, 64]} />
          <meshBasicMaterial color="#38bdf8" transparent opacity={0.28} depthWrite={false} />
        </mesh>
        {/* Soft radial cyan center under-glow disc */}
        <mesh position={[0, 0.002, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <circleGeometry args={[2.12, 56]} />
          <meshBasicMaterial color="#0ea5e9" transparent opacity={0.09} depthWrite={false} />
        </mesh>
        {/* 8 warm amber bay-edge beacon pips */}
        {Array.from({ length: 8 }).map((_, i) => {
          const a = (i / 8) * Math.PI * 2;
          return (
            <mesh key={`beacon-${i}`} position={[Math.cos(a) * 3.3, 0.025, Math.sin(a) * 3.3]}>
              <cylinderGeometry args={[0.045, 0.055, 0.04, 10]} />
              <meshBasicMaterial color="#f59e0b" />
            </mesh>
          );
        })}
      </group>

      {/* Understated Dark-Steel Rear Gantry Frame Silhouette (well back behind ship) */}
      <group position={[0, 0, -3.4]}>
        {([-3.2, 3.2] as const).map((x) => (
          <mesh key={`rear-col-${x}`} position={[x, yDeck + 2.35, 0]} material={mats.gantryMat}>
            <boxGeometry args={[0.16, 4.7, 0.16]} />
          </mesh>
        ))}
        <mesh position={[0, yDeck + 4.7, 0]} material={mats.gantryMat}>
          <boxGeometry args={[6.6, 0.14, 0.16]} />
        </mesh>
        <mesh position={[0, yDeck + 4.62, 0.08]}>
          <boxGeometry args={[4.4, 0.03, 0.04]} />
          <meshBasicMaterial color="#38bdf8" transparent opacity={0.35} />
        </mesh>
      </group>
    </group>
  );
}

function InstalledPartNode({
  mode,
  partId,
  hp,
  mats,
  testActive,
}: {
  mode: 'ship' | 'station';
  partId: string;
  hp: HardpointSpec;
  mats: DrydockMaterials;
  testActive: boolean;
}) {
  const scaleRef = useRef<THREE.Group | null>(null);
  const animScaleRef = useRef(0.72);

  const partGroup = useMemo(() => {
    return mode === 'ship'
      ? buildShipPartGroup(partId, mats, { burn: testActive })
      : buildStationBayGroup(partId as StationBayId, mats, { active: testActive });
  }, [mode, partId, mats, testActive]);

  useEffect(() => {
    animScaleRef.current = 0.72;
    return () => disposeGroupGeometries(partGroup);
  }, [partGroup]);

  useFrame((_, rawDelta) => {
    const dt = Math.min(rawDelta, 0.05);
    if (animScaleRef.current < 0.999) {
      animScaleRef.current += (1 - animScaleRef.current) * Math.min(1, dt * 11);
      scaleRef.current?.scale.setScalar(animScaleRef.current);
    }
  });

  return (
    <group position={hp.position} rotation={hp.rotation}>
      <group ref={scaleRef} scale={0.72}>
        <primitive object={partGroup} />
      </group>
    </group>
  );
}

function SnapGhostPreview({
  mode,
  partId,
  hp,
  mats,
}: {
  mode: 'ship' | 'station';
  partId: string;
  hp: HardpointSpec;
  mats: DrydockMaterials;
}) {
  const ghostGroupRef = useRef<THREE.Group | null>(null);
  const dirVec = useMemo(() => new THREE.Vector3(...hp.attachDir).normalize(), [hp.attachDir]);

  const ghostMesh = useMemo(() => {
    return mode === 'ship'
      ? buildShipPartGroup(partId, mats, { ghost: true })
      : buildStationBayGroup(partId as StationBayId, mats, { ghost: true });
  }, [mode, partId, mats]);

  const guideGeo = useMemo(() => {
    const start = new THREE.Vector3(0, 0, 0);
    const end = dirVec.clone().multiplyScalar(1.15);
    return makeDashedLineGeometry(start, end, hp.ringRadius, dirVec);
  }, [dirVec, hp.ringRadius]);

  useEffect(() => {
    return () => {
      disposeGroupGeometries(ghostMesh);
      guideGeo.dispose();
    };
  }, [ghostMesh, guideGeo]);

  useFrame(({ clock }) => {
    if (!ghostGroupRef.current) return;
    const pulse = 0.88 + Math.sin(clock.elapsedTime * 5.2) * 0.14;
    ghostGroupRef.current.position.copy(dirVec).multiplyScalar(pulse);
  });

  return (
    <group position={hp.position} rotation={hp.rotation}>
      <lineSegments geometry={guideGeo} material={mats.guideDashMat} />
      <group ref={ghostGroupRef}>
        <primitive object={ghostMesh} />
      </group>
    </group>
  );
}

function ringRotationForDir(attachDir: [number, number, number]): [number, number, number] {
  const [x, y, z] = attachDir;
  if (Math.abs(y) > 0.7) return [Math.PI / 2, 0, 0];
  if (Math.abs(x) > 0.7 && Math.abs(z) < 0.3) return [0, Math.PI / 2, 0];
  return [0, 0, 0];
}

function thrusterClusterOffset(idx: number, count: number): [number, number, number] {
  if (count <= 1) return [0, 0, 0];
  if (count === 2) return [idx === 0 ? -0.34 : 0.34, 0, 0];
  const r = count === 3 ? 0.36 : 0.42;
  const a = (idx / count) * Math.PI * 2 + (count === 3 ? Math.PI / 2 : 0);
  return [Math.cos(a) * r, Math.sin(a) * r, 0];
}

function DrydockScene({
  mode,
  empireColor,
  hullId,
  shipModules,
  shipThrusters,
  assemblyTree,
  paintLivery,
  activeSymmetry = 1,
  activeEngineMode = 'auto',
  selectedNodeId = null,
  onSelectNode,
  onRemoveNode,
  onStartMoveNode,
  selectedHullBlockId = null,
  gizmoMode = 'grab',
  onSelectHullBlock,
  onCommitHullBlockTransform,
  onRemoveHullBlock,
  stationChassis,
  stationBays,
  stationSpinRadiusM,
  stationSpinRpm = 0,
  testActive,
  dragPayload,
  selectedHardpointId,
  onSelectHardpoint,
  onRemoveHardpoint,
  onSnapTargetChange,
}: DrydockBay3DProps) {
  const { camera, gl, size } = useThree();
  const rootRef = useRef<THREE.Group | null>(null);
  const hullRootRef = useRef<THREE.Group | null>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const orbitRef = useRef<any>(null);
  const raycasterRef = useRef(new THREE.Raycaster());
  const planeRef = useRef(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0));
  const [gizmoDragging, setGizmoDragging] = useState(false);

  const handleGizmoDraggingChange = useCallback((dragging: boolean) => {
    // Synchronously toggle OrbitControls so camera NEVER spins during part drag
    if (orbitRef.current) orbitRef.current.enabled = !dragging;
    setGizmoDragging(dragging);
  }, []);

  // Safety guard: guarantee OrbitControls re-enables on pointerup/pointercancel
  useEffect(() => {
    const restoreOrbit = () => {
      if (orbitRef.current && !dragPayload && !gizmoDragging) {
        orbitRef.current.enabled = true;
      }
    };
    window.addEventListener('pointerup', restoreOrbit);
    window.addEventListener('pointercancel', restoreOrbit);
    return () => {
      window.removeEventListener('pointerup', restoreOrbit);
      window.removeEventListener('pointercancel', restoreOrbit);
    };
  }, [dragPayload, gizmoDragging]);
  const [hullDragGhostPos, setHullDragGhostPos] = useState<[number, number, number] | null>(null);
  const ringRefs = useRef<Record<string, THREE.Mesh | null>>({});
  const lastSnapKeyRef = useRef<string>('');
  const useSporeHull = mode === 'ship' && assemblyTree?.hullBlocks !== undefined;
  const effectiveAccent = paintLivery?.accentHex ? paintLivery.accentHex : empireColor;
  const effectivePrimary = paintLivery?.primaryHex ? paintLivery.primaryHex : '#d4dde8';
  const effectiveFinish = paintLivery?.finish ?? 'brushed_titanium';
  const mats = useMemo(
    () => createDrydockMaterials(effectiveAccent, effectivePrimary, { finish: effectiveFinish }),
    [effectiveAccent, effectivePrimary, effectiveFinish]
  );
  useEffect(() => () => mats.disposeAll(), [mats]);

  const resolvedAssembly = useMemo(() => {
    if (mode !== 'ship' || !assemblyTree) return null;
    return resolveAssemblyNodeSockets(assemblyTree);
  }, [mode, assemblyTree]);

  const hardpoints = useMemo<Array<HardpointSpec & { parentId?: string | null; radial?: boolean; acceptedCategories?: readonly ShipSlotCategory[] }>>(() => {
    if (mode === 'station') return getStationHardpoints(stationChassis);
    if (resolvedAssembly) {
      return resolvedAssembly.sockets.map((s) => {
        const w = resolvedAssembly.socketWorldMap.get(s.socketId);
        return {
          id: s.socketId,
          parentId: s.parentId,
          radial: s.radial,
          acceptedCategories: s.acceptedCategories,
          label: s.label,
          position: w?.pos ?? s.offsetLocal,
          rotation: [0, 0, 0] as [number, number, number],
          attachDir: s.attachDir,
          ringRadius: s.ringRadius,
        };
      });
    }
    return getShipHardpoints(hullId);
  }, [mode, hullId, stationChassis, resolvedAssembly]);

  const chassisGroup = useMemo(() => {
    return mode === 'ship'
      ? buildShipChassisGroup(hullId, mats, assemblyTree?.hullConfig)
      : buildStationChassisGroup(stationChassis, mats, { spinRadiusM: stationSpinRadiusM });
  }, [mode, hullId, stationChassis, stationSpinRadiusM, mats, assemblyTree?.hullConfig]);
  useEffect(() => () => disposeGroupGeometries(chassisGroup), [chassisGroup]);

  const camDist =
    mode === 'station'
      ? stationChassis === 'oneill_cylinder'
        ? 12.6
        : stationChassis === 'stanford_torus'
          ? 11.4
          : 9.6
      : hullId === 'ftl_vessel' || hullId === 'colony_ark'
        ? 11.4
        : hullId === 'frigate' || hullId === 'freighter'
          ? 10.2
          : 9.2;

  useEffect(() => {
    const dir = camera.position.clone();
    if (dir.lengthSq() < 1e-4) dir.set(4.2, 2.5, 4.6);
    dir.normalize().multiplyScalar(camDist);
    camera.position.copy(dir);
    camera.updateProjectionMatrix();
  }, [mode, hullId, stationChassis, camDist, camera]);

  // Determine active compatible snap target while dragging (supports closest compatible socket in Snap-Tree mode)
  const activeSnapId = useMemo(() => {
    if (!dragPayload) return null;
    if (mode === 'ship' && dragPayload.kind === 'ship' && dragPayload.category) {
      if (resolvedAssembly) return null; // resolved dynamically to nearest compatible socket in useFrame
      return dragPayload.category;
    }
    return null;
  }, [dragPayload, mode, resolvedAssembly]);

  const stationSnapIdRef = useRef<string | null>(null);

  useFrame(({ clock }, rawDelta) => {
    const dt = Math.min(rawDelta, 0.05);
    const t = clock.elapsedTime;

    // Subtle test-active motion (shudder on burn / spin on warp & station rings)
    if (rootRef.current) {
      if (mode === 'ship' && testActive) {
        rootRef.current.position.set(
          Math.sin(t * 42) * 0.008,
          Math.cos(t * 38) * 0.008,
          0
        );
      } else if (mode === 'station' && testActive) {
        rootRef.current.rotation.y += dt * 0.22;
        rootRef.current.position.set(0, 0, 0);
      } else {
        rootRef.current.position.set(0, 0, 0);
      }
    }

    const rA = chassisGroup.getObjectByName('spinRingA');
    const rB = chassisGroup.getObjectByName('spinRingB');
    if (rA) rA.rotation.z += dt * (testActive ? 1.8 : 0.35);
    if (rB) rB.rotation.z -= dt * (testActive ? 1.3 : 0.24);

    // Live centrifuge spin / counter-rotation for Stanford Torus & O'Neill Cylinder habitats
    const habA = chassisGroup.getObjectByName('spinHabitatA');
    const habB = chassisGroup.getObjectByName('spinHabitatB');
    const omegaVis = Math.max(0, stationSpinRpm) * 0.28 + (testActive && stationSpinRpm <= 0 ? 0.35 : 0);
    if (habA && omegaVis > 0.001) {
      if (stationChassis === 'oneill_cylinder') habA.rotation.z += dt * omegaVis;
      else habA.rotation.y += dt * omegaVis;
    }
    if (habB && omegaVis > 0.001) {
      habB.rotation.z -= dt * omegaVis;
    }

    // Project snap targets into screen space when dragging
    if (!dragPayload) {
      stationSnapIdRef.current = null;
      if (hullDragGhostPos !== null) setHullDragGhostPos(null);
      if (lastSnapKeyRef.current !== '') {
        lastSnapKeyRef.current = '';
        onSnapTargetChange(null);
      }
      return;
    }

    const rect = gl.domElement.getBoundingClientRect();
    const isInsideBay =
      dragPayload.clientX >= rect.left + 230 &&
      dragPayload.clientX <= rect.right - 250 &&
      dragPayload.clientY >= rect.top + 48 &&
      dragPayload.clientY <= rect.bottom - 56;

    if (!isInsideBay) {
      stationSnapIdRef.current = null;
      if (hullDragGhostPos !== null) setHullDragGhostPos(null);
      if (lastSnapKeyRef.current !== '') {
        lastSnapKeyRef.current = '';
        onSnapTargetChange(null);
      }
      return;
    }

    // Spore-style 3D surface raycast snapping for dragged sculptural hull blocks
    if (dragPayload.kind === 'hull_block') {
      const ndc = new THREE.Vector2(
        ((dragPayload.clientX - rect.left) / rect.width) * 2 - 1,
        -((dragPayload.clientY - rect.top) / rect.height) * 2 + 1
      );
      raycasterRef.current.setFromCamera(ndc, camera);
      const q = (v: number) => Math.round(v / 0.04) * 0.04;
      let hitPos: [number, number, number] | null = null;
      let hitNorm: [number, number, number] = [0, 1, 0];

      if (hullRootRef.current) {
        const hits = raycasterRef.current.intersectObject(hullRootRef.current, true);
        const firstMesh = hits.find((h) => h.object instanceof THREE.Mesh && h.face);
        if (firstMesh && firstMesh.face) {
          const n = firstMesh.face.normal
            .clone()
            .transformDirection(firstMesh.object.matrixWorld)
            .normalize();
          const p = firstMesh.point.clone().addScaledVector(n, 0.14);
          hitPos = [q(p.x), q(p.y), q(p.z)];
          hitNorm = [n.x, n.y, n.z];
        }
      }
      if (!hitPos) {
        const planeHit = new THREE.Vector3();
        if (raycasterRef.current.ray.intersectPlane(planeRef.current, planeHit)) {
          hitPos = [
            Math.max(-2.6, Math.min(2.6, q(planeHit.x))),
            0,
            Math.max(-2.8, Math.min(2.8, q(planeHit.z))),
          ];
        }
      }
      if (hitPos) {
        const key = `hull:${hitPos[0].toFixed(2)}:${hitPos[1].toFixed(2)}:${hitPos[2].toFixed(2)}`;
        if (key !== lastSnapKeyRef.current) {
          lastSnapKeyRef.current = key;
          setHullDragGhostPos(hitPos);
          onSnapTargetChange({
            hardpointId: 'hull_surface',
            label: 'SNAP TO HULL',
            x: dragPayload.clientX,
            y: dragPayload.clientY - 46,
            surfacePos: hitPos,
            surfaceNormal: hitNorm,
          });
        }
      }
      return;
    }

    if (hullDragGhostPos !== null) setHullDragGhostPos(null);

    let chosen: (HardpointSpec & { parentId?: string | null }) | null = null;
    let chosenPx = 0;
    let chosenPy = 0;

    if (mode === 'ship' && resolvedAssembly && dragPayload.category) {
      let bestDist = Infinity;
      const cat = dragPayload.category;
      for (const hp of hardpoints) {
        if (hp.acceptedCategories && !hp.acceptedCategories.includes(cat)) continue;
        const wp = new THREE.Vector3(...hp.position);
        rootRef.current?.localToWorld(wp);
        wp.project(camera);
        const px = (wp.x * 0.5 + 0.5) * size.width;
        const py = (-wp.y * 0.5 + 0.5) * size.height;
        const d = Math.hypot(px - (dragPayload.clientX - rect.left), py - (dragPayload.clientY - rect.top));
        if (d < bestDist) {
          bestDist = d;
          chosen = hp;
          chosenPx = px;
          chosenPy = py;
        }
      }
      stationSnapIdRef.current = chosen?.id ?? null;
    } else if (mode === 'ship' && activeSnapId) {
      const hp = hardpoints.find((h) => h.id === activeSnapId) ?? null;
      if (hp) {
        const wp = new THREE.Vector3(...hp.position);
        rootRef.current?.localToWorld(wp);
        wp.project(camera);
        chosen = hp;
        chosenPx = (wp.x * 0.5 + 0.5) * size.width;
        chosenPy = (-wp.y * 0.5 + 0.5) * size.height;
      }
    } else if (mode === 'station') {
      let bestDist = Infinity;
      for (const hp of hardpoints) {
        const wp = new THREE.Vector3(...hp.position);
        rootRef.current?.localToWorld(wp);
        wp.project(camera);
        const px = (wp.x * 0.5 + 0.5) * size.width;
        const py = (-wp.y * 0.5 + 0.5) * size.height;
        const d = Math.hypot(px - (dragPayload.clientX - rect.left), py - (dragPayload.clientY - rect.top));
        if (d < bestDist) {
          bestDist = d;
          chosen = hp;
          chosenPx = px;
          chosenPy = py;
        }
      }
      stationSnapIdRef.current = chosen?.id ?? null;
    }

    if (chosen) {
      const key = `${chosen.id}:${Math.round(chosenPx)}:${Math.round(chosenPy)}`;
      if (key !== lastSnapKeyRef.current) {
        lastSnapKeyRef.current = key;
        onSnapTargetChange({
          hardpointId: chosen.id,
          parentId: chosen.parentId ?? null,
          label: chosen.label,
          x: chosenPx,
          y: chosenPy,
        });
      }
    }
  });

  const activeDragHpId = mode === 'ship' && !resolvedAssembly ? activeSnapId : stationSnapIdRef.current;

  return (
    <>
      <color attach="background" args={['#060d1c']} />
      <fog attach="fog" args={['#060d1c', 18, 46]} />
      {/* Hero 3-Point + Earthshine Studio Lighting */}
      <hemisphereLight args={['#cde6ff', '#16304f', 0.95]} />
      <directionalLight position={[6, 8, 6]} intensity={2.15} color="#fff4e0" />
      <directionalLight position={[-6, 3, -5]} intensity={1.15} color="#38bdf8" />
      <pointLight position={[0, -1.2, 3.2]} intensity={0.55} color="#f59e0b" distance={10} />

      <DrydockCage mats={mats} />

      <group ref={rootRef}>
        {useSporeHull && assemblyTree?.hullBlocks ? (
          <DrydockSporeHull
            blocks={assemblyTree.hullBlocks}
            hullId={hullId}
            mats={mats}
            selectedBlockId={selectedHullBlockId}
            gizmoMode={gizmoMode}
            hullRootRef={hullRootRef}
            dragGhost={
              dragPayload?.kind === 'hull_block' && hullDragGhostPos
                ? {
                    kind: dragPayload.partId as SporeHullBlockKind,
                    position: hullDragGhostPos,
                    mirrorX: Boolean(dragPayload.mirrorX),
                  }
                : null
            }
            onSelectBlock={(bId) => {
              onSelectHullBlock?.(bId);
              onSelectNode?.(null);
              onSelectHardpoint(null);
            }}
            onRemoveBlock={(bId) => onRemoveHullBlock?.(bId)}
            onCommitTransform={(bId, patch) => onCommitHullBlockTransform?.(bId, patch)}
            onGizmoDraggingChange={handleGizmoDraggingChange}
          />
        ) : (
          <primitive object={chassisGroup} />
        )}

        {/* Installed Modular 3D Parts (Snap-Tree in Ship mode, legacy bays in Station mode) */}
        {mode === 'ship' && assemblyTree ? (
          <DrydockAssemblyNodes
            tree={assemblyTree}
            mats={mats}
            testActive={testActive}
            activeEngineMode={activeEngineMode}
            selectedNodeId={selectedNodeId}
            onSelectNode={(nId) => {
              onSelectNode?.(nId);
              onSelectHardpoint(null);
            }}
            onRemoveNode={(nId) => onRemoveNode?.(nId)}
            onStartMoveNode={onStartMoveNode}
          />
        ) : mode === 'ship'
          ? hardpoints.flatMap((hp) => {
              if (hp.id === 'propulsion') {
                const list =
                  shipThrusters && shipThrusters.length > 0
                    ? shipThrusters
                    : shipModules.propulsion
                      ? [shipModules.propulsion]
                      : [];
                if (list.length === 0) return [];
                const sc = list.length === 1 ? 1.0 : list.length === 2 ? 0.82 : 0.72;
                return list.map((tId, tIdx) => {
                  const off = thrusterClusterOffset(tIdx, list.length);
                  const shiftedHp: HardpointSpec = {
                    ...hp,
                    position: [
                      hp.position[0] + off[0],
                      hp.position[1] + off[1],
                      hp.position[2] + off[2],
                    ],
                  };
                  return (
                    <group key={`prop-${tIdx}-${tId}`} scale={[1, 1, 1]}>
                      <group
                        position={shiftedHp.position}
                        rotation={shiftedHp.rotation}
                        scale={sc}
                      >
                        <InstalledPartNode
                          mode="ship"
                          partId={tId}
                          hp={{ ...shiftedHp, position: [0, 0, 0], rotation: [0, 0, 0] }}
                          mats={mats}
                          testActive={testActive}
                        />
                      </group>
                    </group>
                  );
                });
              }
              const partId = shipModules[hp.id as ShipSlotCategory];
              if (!partId) return [];
              return [
                <InstalledPartNode
                  key={`${hp.id}-${partId}`}
                  mode="ship"
                  partId={partId}
                  hp={hp}
                  mats={mats}
                  testActive={testActive}
                />,
              ];
            })
          : hardpoints.map((hp, i) => {
              const bayId = stationBays[i];
              if (!bayId) return null;
              return (
                <InstalledPartNode
                  key={`${hp.id}-${bayId}`}
                  mode="station"
                  partId={bayId}
                  hp={hp}
                  mats={mats}
                  testActive={testActive}
                />
              );
            })}

        {/* Optional Empire Emblem Accent Badge on Dorsal Spine */}
        {mode === 'ship' && paintLivery?.showEmblem && (
          <mesh position={[0, 0.36, 0.25]} rotation={[-Math.PI / 2, 0, 0]} material={mats.accentGlowMat}>
            <circleGeometry args={[0.095, 6]} />
          </mesh>
        )}

        {/* Interactive Glowing 3D Docking Collar Rings (hidden when idle or sculpting hull!) */}
        {hardpoints.map((hp) => {
          const isCompat = Boolean(
            dragPayload &&
              dragPayload.kind !== 'hull_block' &&
              (mode === 'station' ||
                (dragPayload.category &&
                  (hp.acceptedCategories
                    ? hp.acceptedCategories.includes(dragPayload.category)
                    : dragPayload.category === hp.id)))
          );
          const isSelected = selectedHardpointId === hp.id;
          if (!isCompat && !isSelected) return null;
          const isActive = activeDragHpId === hp.id || isSelected;
          const mat = isActive ? mats.snapRingActiveMat : mats.snapRingCompatMat;
          const ringRot = mode === 'station' ? [0, Math.PI / 2, 0] : ringRotationForDir(hp.attachDir);
          return (
            <group key={`ring-${hp.id}`} position={hp.position} rotation={hp.rotation}>
              <mesh
                ref={(el) => {
                  ringRefs.current[hp.id] = el;
                }}
                rotation={ringRot as [number, number, number]}
                material={mat}
                scale={isActive ? 1.18 : 1}
                onClick={(e) => {
                  e.stopPropagation();
                  onSelectHardpoint(hp.id);
                }}
                onContextMenu={(e) => {
                  e.stopPropagation();
                  e.nativeEvent.preventDefault();
                  onRemoveHardpoint(hp.id);
                }}
              >
                <torusGeometry args={[hp.ringRadius, isActive ? 0.03 : 0.02, 8, 32]} />
              </mesh>
            </group>
          );
        })}

        {/* Holographic 3D Ghost + Dashed Alignment Rails during Drag (symmetric preview on radial sockets) */}
        {dragPayload &&
          activeDragHpId &&
          (() => {
            const hp = hardpoints.find((h) => h.id === activeDragHpId);
            if (!hp) return null;
            const angles =
              mode === 'ship' && hp.radial && activeSymmetry > 1
                ? symmetryAnglesFor(activeSymmetry)
                : [0];
            return angles.map((ang, i) => (
              <group key={`ghost-${hp.id}-${i}`} rotation={[0, 0, ang]}>
                <SnapGhostPreview
                  mode={mode}
                  partId={dragPayload.partId}
                  hp={hp}
                  mats={mats}
                />
              </group>
            ));
          })()}
      </group>

      <OrbitControls
        ref={orbitRef}
        makeDefault
        enabled={!dragPayload && !gizmoDragging}
        enablePan={false}
        enableDamping
        dampingFactor={0.08}
        minDistance={2.8}
        maxDistance={16.0}
      />
    </>
  );
}

export function DrydockBay3D(props: DrydockBay3DProps) {
  return (
    <div className="w-full h-full">
      <Canvas
        dpr={[1, 2]}
        camera={{ position: [5.4, 3.9, 6.8], fov: 38, near: 0.1, far: 90 }}
        gl={{ antialias: true, alpha: false, powerPreference: 'default' }}
        onContextMenu={(e) => e.preventDefault()}
        onPointerMissed={() => {
          props.onSelectHullBlock?.(null);
          props.onSelectNode?.(null);
          props.onSelectHardpoint(null);
        }}
      >
        <DrydockScene {...props} />
      </Canvas>
    </div>
  );
}
