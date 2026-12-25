import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import type { SectorHexGridData, SectorHexSystem } from '../../../core/data/sectorData';
import type { SectorEmpire, SystemColonySummary } from '../../../core/data/empireSession';
import {
  createTSLColonyBadgeMaterial,
  createTSLEmpireBubbleMaterial,
  createTSLHyperlaneMaterial,
  createTSLPlanetaryNebulaMarkerMaterial,
  createTSLReticleSphereMaterial,
} from '../../../core/rendering/webgpu';
import {
  type Sector3DSceneData,
  type Sector3DSystemNode,
  WORMHOLE_ARCH_SEGMENTS,
  sampleWormholeArchSegments,
} from '../generation/sector3DPointCloudGen';

export const SystemReticle: React.FC<{
  node: Sector3DSystemNode;
  color: string;
  showBeacon?: boolean;
  radiusScale?: number;
}> = ({ node, color, showBeacon = false, radiusScale = 1 }) => {
  const sphereRadius = Math.max(0.68, Math.min(2.6, node.pickRadius * 0.62 * radiusScale));
  const handle = useMemo(() => createTSLReticleSphereMaterial(color), [color]);
  useEffect(() => () => handle.dispose(), [handle]);

  return (
    <group position={[node.x, node.y, node.z]}>
      <mesh material={handle.material} renderOrder={8} raycast={() => null}>
        <sphereGeometry args={[sphereRadius, 22, 16]} />
      </mesh>
      <mesh renderOrder={8} raycast={() => null}>
        <icosahedronGeometry args={[sphereRadius, 1]} />
        <meshBasicMaterial color={color} wireframe transparent opacity={0.22} depthWrite={false} />
      </mesh>
      {showBeacon && (
        <mesh position={[0, sphereRadius + 4.5, 0]} renderOrder={8} raycast={() => null}>
          <cylinderGeometry args={[0.06, 0.16, 9, 12, 1, true]} />
          <meshBasicMaterial
            color={color}
            transparent
            opacity={0.26}
            blending={THREE.AdditiveBlending}
            depthWrite={false}
            side={THREE.DoubleSide}
          />
        </mesh>
      )}
    </group>
  );
};

export const EmpireAndBoundaryMeshes: React.FC<{
  sceneData: Sector3DSceneData;
  empireMap: Map<string, SectorEmpire>;
  cachedSystemIds: Set<string>;
  showHabitableRings: boolean;
  showOuterHexBorder: boolean;
}> = ({ sceneData, empireMap, cachedSystemIds, showHabitableRings, showOuterHexBorder }) => {
  const empireBubbleMeshRef = useRef<THREE.InstancedMesh | null>(null);
  const boundarySphereMeshRef = useRef<THREE.InstancedMesh | null>(null);

  const empireBubbleItems = useMemo(() => {
    const items: { x: number; y: number; z: number; r: number; color: string }[] = [];
    for (const n of sceneData.systems3D) {
      const sys = n.system;
      const empire = empireMap.get(sys.id);
      if (!empire) continue;
      const r = showOuterHexBorder
        ? Math.max(2.5, Math.min(4.6, n.pickRadius * 1.55))
        : Math.max(1.85, Math.min(3.3, n.pickRadius * 1.25));
      items.push({ x: n.x, y: n.y, z: n.z, r, color: empire.color });
      if (empire.homeworldSystemId === sys.id) {
        items.push({
          x: n.x,
          y: n.y,
          z: n.z,
          r: r * (showOuterHexBorder ? 1.26 : 1.22),
          color: empire.color,
        });
      }
    }
    return items;
  }, [sceneData.systems3D, empireMap, showOuterHexBorder]);

  const boundarySphereItems = useMemo(() => {
    if (!showHabitableRings) return [];
    const items: { x: number; y: number; z: number; r: number; color: string }[] = [];
    for (const n of sceneData.systems3D) {
      const sys = n.system;
      if (cachedSystemIds.has(sys.id)) {
        const cachedR = showOuterHexBorder
          ? Math.max(1.15, Math.min(2.5, n.pickRadius * 0.76))
          : Math.max(0.9, Math.min(1.85, n.pickRadius * 0.62));
        items.push({ x: n.x, y: n.y, z: n.z, r: cachedR, color: '#5fbf92' });
      }
      if (sys.candidateHabitable) {
        const habR = showOuterHexBorder
          ? Math.max(0.95, Math.min(2.2, n.pickRadius * 0.62))
          : Math.max(0.75, Math.min(1.6, n.pickRadius * 0.5));
        items.push({ x: n.x, y: n.y, z: n.z, r: habR, color: '#5fbf92' });
      }
    }
    return items;
  }, [sceneData.systems3D, cachedSystemIds, showHabitableRings, showOuterHexBorder]);

  useEffect(() => {
    const mesh = empireBubbleMeshRef.current;
    if (!mesh || empireBubbleItems.length === 0) return;
    const dummy = new THREE.Object3D();
    const tmpCol = new THREE.Color();
    for (let i = 0; i < empireBubbleItems.length; i++) {
      const it = empireBubbleItems[i];
      dummy.position.set(it.x, it.y, it.z);
      dummy.scale.setScalar(it.r);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
      tmpCol.set(it.color);
      mesh.setColorAt(i, tmpCol);
    }
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere();
  }, [empireBubbleItems]);

  useEffect(() => {
    const mesh = boundarySphereMeshRef.current;
    if (!mesh || boundarySphereItems.length === 0) return;
    const dummy = new THREE.Object3D();
    const tmpCol = new THREE.Color();
    for (let i = 0; i < boundarySphereItems.length; i++) {
      const it = boundarySphereItems[i];
      dummy.position.set(it.x, it.y, it.z);
      dummy.scale.setScalar(it.r);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
      tmpCol.set(it.color);
      mesh.setColorAt(i, tmpCol);
    }
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere();
  }, [boundarySphereItems]);

  const geos = useMemo(
    () => ({
      unitBubbleGeo: new THREE.SphereGeometry(1, 28, 20),
      unitBoundaryGeo: new THREE.SphereGeometry(1, 16, 12),
    }),
    []
  );
  useEffect(() => {
    return () => {
      geos.unitBubbleGeo.dispose();
      geos.unitBoundaryGeo.dispose();
    };
  }, [geos]);

  const empireMat = useMemo(
    () => createTSLEmpireBubbleMaterial({ baseFill: 0.13, rimStrength: 0.58, rimPower: 2.2 }),
    []
  );
  const boundaryMat = useMemo(
    () => createTSLEmpireBubbleMaterial({ baseFill: 0.04, rimStrength: 0.48, rimPower: 2.4 }),
    []
  );
  useEffect(() => {
    return () => {
      empireMat.dispose();
      boundaryMat.dispose();
    };
  }, [empireMat, boundaryMat]);

  return (
    <>
      {empireBubbleItems.length > 0 && (
        <instancedMesh
          key={`emp-bubbles-${empireBubbleItems.length}`}
          ref={empireBubbleMeshRef}
          args={[geos.unitBubbleGeo, empireMat.material, empireBubbleItems.length]}
          renderOrder={5}
          raycast={() => null}
        />
      )}
      {boundarySphereItems.length > 0 && (
        <instancedMesh
          key={`bnd-spheres-${boundarySphereItems.length}`}
          ref={boundarySphereMeshRef}
          args={[geos.unitBoundaryGeo, boundaryMat.material, boundarySphereItems.length]}
          renderOrder={7}
          raycast={() => null}
        />
      )}
    </>
  );
};

export const HyperlaneAndWormholeLayers: React.FC<{
  gridData: SectorHexGridData;
  sceneData: Sector3DSceneData;
  nodeById: Map<string, Sector3DSystemNode>;
  laneGeo: THREE.BufferGeometry;
  wormholeGeo: THREE.BufferGeometry | null;
  selectedSystem: SectorHexSystem | null;
  hoveredSystem: SectorHexSystem | null;
  showHyperlanes: boolean;
  showWormholes: boolean;
}> = ({
  gridData,
  sceneData,
  nodeById,
  laneGeo,
  wormholeGeo,
  selectedSystem,
  hoveredSystem,
  showHyperlanes,
  showWormholes,
}) => {
  const baseLaneMat = useMemo(
    () =>
      createTSLHyperlaneMaterial({
        opacity: 0.34,
        vertexColors: true,
        blending: THREE.NormalBlending,
        pulseStrength: 0.0,
      }),
    []
  );
  const highlightLaneMat = useMemo(
    () =>
      createTSLHyperlaneMaterial({
        opacity: 0.95,
        vertexColors: true,
        blending: THREE.AdditiveBlending,
        pulseSpeed: 2.5,
        pulseStrength: 0.4,
      }),
    []
  );
  const wormholeMat = useMemo(
    () =>
      createTSLHyperlaneMaterial({
        opacity: 0.72,
        vertexColors: true,
        blending: THREE.AdditiveBlending,
        pulseSpeed: 2.2,
        pulseStrength: 0.35,
      }),
    []
  );
  const highlightWormholeMat = useMemo(
    () =>
      createTSLHyperlaneMaterial({
        opacity: 1.0,
        vertexColors: true,
        blending: THREE.AdditiveBlending,
        pulseSpeed: 3.2,
        pulseStrength: 0.5,
      }),
    []
  );

  useEffect(() => {
    return () => {
      baseLaneMat.dispose();
      highlightLaneMat.dispose();
      wormholeMat.dispose();
      highlightWormholeMat.dispose();
    };
  }, [baseLaneMat, highlightLaneMat, wormholeMat, highlightWormholeMat]);

  useFrame(({ clock }) => {
    const t = clock.getElapsedTime();
    highlightLaneMat.updateTime(t);
    wormholeMat.updateTime(t);
    highlightWormholeMat.updateTime(t);
  });

  const highlightLaneGeo = useMemo(() => {
    const selId = selectedSystem?.id;
    const hovId = hoveredSystem?.id;
    if (!showHyperlanes || (!selId && !hovId)) return null;
    const pts: number[] = [];
    const cols: number[] = [];
    const amber = [0.89, 0.66, 0.29];
    const signal = [0.55, 0.72, 0.86];
    for (const lane of gridData.hyperlanes) {
      if (lane.isWormhole) continue;
      const hitSel = selId && (lane.sourceId === selId || lane.targetId === selId);
      const hitHov = hovId && (lane.sourceId === hovId || lane.targetId === hovId);
      if (!hitSel && !hitHov) continue;
      const src = nodeById.get(lane.sourceId);
      const tgt = nodeById.get(lane.targetId);
      if (!src || !tgt) continue;
      const c = hitSel ? amber : signal;
      pts.push(src.x, src.y, src.z, tgt.x, tgt.y, tgt.z);
      cols.push(c[0], c[1], c[2], c[0], c[1], c[2]);
    }
    if (pts.length === 0) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pts), 3));
    g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(cols), 3));
    return g;
  }, [showHyperlanes, selectedSystem?.id, hoveredSystem?.id, gridData.hyperlanes, nodeById]);

  useEffect(() => () => highlightLaneGeo?.dispose(), [highlightLaneGeo]);

  const highlightWormholeGeo = useMemo(() => {
    const selId = selectedSystem?.id;
    const hovId = hoveredSystem?.id;
    if (!showWormholes || (!selId && !hovId)) return null;
    const pts: number[] = [];
    const cols: number[] = [];
    const neonFuchsia: [number, number, number] = [0.96, 0.82, 1.0];
    let ptr = 0;
    for (const lane of gridData.hyperlanes) {
      if (!lane.isWormhole) continue;
      const hitSel = selId && (lane.sourceId === selId || lane.targetId === selId);
      const hitHov = hovId && (lane.sourceId === hovId || lane.targetId === hovId);
      if (!hitSel && !hitHov) continue;
      const src = nodeById.get(lane.sourceId);
      const tgt = nodeById.get(lane.targetId);
      if (!src || !tgt) continue;
      ptr = sampleWormholeArchSegments(src, tgt, lane.id, pts, cols, ptr, WORMHOLE_ARCH_SEGMENTS, neonFuchsia);
    }
    if (pts.length === 0) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pts), 3));
    g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(cols), 3));
    return g;
  }, [showWormholes, selectedSystem?.id, hoveredSystem?.id, gridData.hyperlanes, nodeById]);

  useEffect(() => () => highlightWormholeGeo?.dispose(), [highlightWormholeGeo]);

  return (
    <>
      {showHyperlanes && sceneData.hyperlaneCount > 0 && (
        <lineSegments geometry={laneGeo} material={baseLaneMat.material} renderOrder={3} />
      )}
      {highlightLaneGeo && (
        <lineSegments geometry={highlightLaneGeo} material={highlightLaneMat.material} renderOrder={4} />
      )}
      {showWormholes && wormholeGeo && (sceneData.wormholeCount ?? 0) > 0 && (
        <lineSegments geometry={wormholeGeo} material={wormholeMat.material} renderOrder={5} />
      )}
      {highlightWormholeGeo && (
        <lineSegments geometry={highlightWormholeGeo} material={highlightWormholeMat.material} renderOrder={6} />
      )}
    </>
  );
};

export const ColonyAndNebulaSprites: React.FC<{
  sceneData: Sector3DSceneData;
  effectiveColonyMap: Map<string, SystemColonySummary>;
  matchedSystemIds: Set<string> | null;
}> = ({ sceneData, effectiveColonyMap, matchedSystemIds }) => {
  const { gl } = useThree();
  const pixelRatio = Math.min(2, gl.getPixelRatio() || 1);

  const colonyHandle = useMemo(() => {
    const entries: Array<{ node: Sector3DSystemNode; summary: SystemColonySummary }> = [];
    for (const node of sceneData.systems3D) {
      const summary = effectiveColonyMap.get(node.system.id);
      if (summary && summary.colonyCount > 0) entries.push({ node, summary });
    }
    if (entries.length === 0) return null;

    const count = entries.length;
    const positions = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);
    const kinds = new Float32Array(count);
    const counts = new Float32Array(count);
    const systemIds: string[] = new Array(count);
    const tmpCol = new THREE.Color();

    for (let i = 0; i < count; i++) {
      const { node, summary } = entries[i];
      positions[i * 3] = node.x;
      positions[i * 3 + 1] = node.y + Math.max(1.2, node.pickRadius * 0.45);
      positions[i * 3 + 2] = node.z;
      tmpCol.set(summary.empire.color || '#e3a849');
      colors[i * 3] = tmpCol.r;
      colors[i * 3 + 1] = tmpCol.g;
      colors[i * 3 + 2] = tmpCol.b;
      kinds[i] = summary.isCapital ? 1.0 : 0.0;
      counts[i] = summary.colonyCount;
      systemIds[i] = node.system.id;
    }

    const handle = createTSLColonyBadgeMaterial({
      positions,
      colors,
      kinds,
      counts,
      count,
      pixelRatio,
    });
    return { handle, systemIds };
  }, [sceneData.systems3D, effectiveColonyMap, pixelRatio]);

  useEffect(() => () => colonyHandle?.handle.dispose(), [colonyHandle]);

  useEffect(() => {
    if (!colonyHandle) return;
    const arr = colonyHandle.handle.alphaAttribute.array as Float32Array;
    for (let i = 0; i < colonyHandle.systemIds.length; i++) {
      arr[i] = !matchedSystemIds || matchedSystemIds.has(colonyHandle.systemIds[i]) ? 1.0 : 0.22;
    }
    colonyHandle.handle.alphaAttribute.needsUpdate = true;
  }, [colonyHandle, matchedSystemIds]);

  const pnHandle = useMemo(() => {
    const entries: Array<{
      node: Sector3DSystemNode;
      pn: NonNullable<SectorHexSystem['planetaryNebula']>;
    }> = [];
    for (const node of sceneData.systems3D) {
      const pn = node.system.planetaryNebula || node.system.sysResult?.planetaryNebula;
      if (pn) entries.push({ node, pn });
    }
    if (entries.length === 0) return null;

    const count = entries.length;
    const positions = new Float32Array(count * 3);
    const innerColors = new Float32Array(count * 3);
    const outerColors = new Float32Array(count * 3);
    const sizes = new Float32Array(count);
    const morphs = new Float32Array(count);
    const systemIds: string[] = new Array(count);
    const tmpCol = new THREE.Color();

    for (let i = 0; i < count; i++) {
      const { node, pn } = entries[i];
      positions[i * 3] = node.x;
      positions[i * 3 + 1] = node.y;
      positions[i * 3 + 2] = node.z;
      tmpCol.set(pn.innerColorHex || '#8db7dc');
      innerColors[i * 3] = tmpCol.r;
      innerColors[i * 3 + 1] = tmpCol.g;
      innerColors[i * 3 + 2] = tmpCol.b;
      tmpCol.set(pn.outerColorHex || '#f43f5e');
      outerColors[i * 3] = tmpCol.r;
      outerColors[i * 3 + 1] = tmpCol.g;
      outerColors[i * 3 + 2] = tmpCol.b;
      sizes[i] = pn.kind === 'supernova-remnant' ? 30.0 : 23.0;
      morphs[i] = pn.morphology === 'ring' ? 0 : pn.morphology === 'bipolar' ? 1 : pn.morphology === 'cats-eye' ? 2 : 3;
      systemIds[i] = node.system.id;
    }

    const handle = createTSLPlanetaryNebulaMarkerMaterial({
      positions,
      innerColors,
      outerColors,
      sizes,
      morphs,
      count,
      pixelRatio,
    });
    return { handle, systemIds };
  }, [sceneData.systems3D, pixelRatio]);

  useEffect(() => () => pnHandle?.handle.dispose(), [pnHandle]);

  useEffect(() => {
    if (!pnHandle) return;
    const arr = pnHandle.handle.alphaAttribute.array as Float32Array;
    for (let i = 0; i < pnHandle.systemIds.length; i++) {
      arr[i] = !matchedSystemIds || matchedSystemIds.has(pnHandle.systemIds[i]) ? 1.0 : 0.16;
    }
    pnHandle.handle.alphaAttribute.needsUpdate = true;
  }, [pnHandle, matchedSystemIds]);

  return (
    <>
      {pnHandle && <primitive object={pnHandle.handle.sprite} renderOrder={3} />}
      {colonyHandle && (
        <primitive object={colonyHandle.handle.sprite} renderOrder={9} raycast={() => null} />
      )}
    </>
  );
};
