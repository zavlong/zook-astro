import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ThreeEvent, useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import type { WebGPURenderer } from 'three/webgpu';
import type { SectorHexGridData, SectorHexSystem } from '../../../core/data/sectorData';
import { useGraphicsSettings } from '../../../core/rendering/graphicsSettings';
import {
  buildSystemColonyMap,
  type SectorEmpire,
  type SystemColonySummary,
} from '../../../core/data/empireSession';
import {
  type Sector3DSceneData,
  type Sector3DSystemNode,
} from '../generation/sector3DPointCloudGen';
import {
  createInstancedStarfield,
  createTSLBlackHoleMarkerMaterial,
  createTSLCloudBillboardGeometry,
  createTSLDustCloudMaterial,
  createTSLGasCloudMaterial,
  resolveRendererBackend,
} from '../../../core/rendering/webgpu';
import {
  GslNebulaController,
  isNebulaRendererInitialized,
  resolveNebulaSplatBudget,
} from '../../../core/rendering/webgpu/splats/gslNebulaController';
import type {
  AdjacentSectorDescriptor,
  AdjacentSectors3DBuffers,
} from '../generation/adjacentSectorsGen';
import { SectorCameraController, type Sector3DCameraPreset } from './SectorCameraController';
import { SectorAdjacentLayer, SectorCenterLabel3D } from './SectorAdjacentLayer';
import { NOOP_RAYCAST, useSpatialPicking } from '../../../core/rendering/useSpatialPicking';
import {
  ColonyAndNebulaSprites,
  EmpireAndBoundaryMeshes,
  HyperlaneAndWormholeLayers,
  SystemReticle,
} from './SectorSceneOverlays';

export interface SectorScene3DProps {
  gridData: SectorHexGridData;
  sceneData: Sector3DSceneData;
  selectedSystem: SectorHexSystem | null;
  hoveredSystem: SectorHexSystem | null;
  empireMap: Map<string, SectorEmpire>;
  colonyMap?: Map<string, SystemColonySummary>;
  matchedSystemIds: Set<string> | null;
  cachedSystemIds: Set<string>;
  showHyperlanes: boolean;
  showWormholes?: boolean;
  showHexBoundaries: boolean;
  showNebulae: boolean;
  showHabitableRings?: boolean;
  showSectorLabels?: boolean;
  showOuterHexBorder?: boolean;
  gasOpacity?: number;
  dustOpacity?: number;
  autoRotate: boolean;
  cameraPreset: Sector3DCameraPreset;
  presetNonce: number;
  onHoverSystem: (system: SectorHexSystem | null) => void;
  onSelectSystem: (system: SectorHexSystem, shiftKey: boolean) => void;
  onEnterSystem: (system: SectorHexSystem) => void;
  adjacentBuffers?: AdjacentSectors3DBuffers | null;
  onSelectAdjacentSector?: (neighbor: AdjacentSectorDescriptor) => void;
  onHoverAdjacentSector?: (neighbor: AdjacentSectorDescriptor | null) => void;
}

export const SectorSceneContent: React.FC<SectorScene3DProps> = ({
  gridData,
  sceneData,
  selectedSystem,
  hoveredSystem,
  empireMap,
  colonyMap,
  matchedSystemIds,
  cachedSystemIds,
  showHyperlanes,
  showWormholes = true,
  showHexBoundaries,
  showNebulae,
  showHabitableRings = false,
  showSectorLabels = true,
  showOuterHexBorder = true,
  gasOpacity = 0.28,
  dustOpacity = 0.26,
  autoRotate,
  cameraPreset,
  presetNonce,
  onHoverSystem,
  onSelectSystem,
  onEnterSystem,
  adjacentBuffers = null,
  onSelectAdjacentSector,
  onHoverAdjacentSector,
}) => {
  const { gl, scene } = useThree();
  const gfx = useGraphicsSettings();
  const pixelRatio = Math.min(2, gl.getPixelRatio() || 1);
  const hitMeshRef = useRef<THREE.InstancedMesh | null>(null);
  const nebulaGroupRef = useRef<THREE.Group | null>(null);
  const gslNebulaRef = useRef<GslNebulaController | null>(null);
  const nebulaTimeRef = useRef(0);
  const [gslNebulaReady, setGslNebulaReady] = useState(false);
  const [hoveredAdjacentCoord, setHoveredAdjacentCoord] = useState<string | null>(null);

  const isWebGpu = useMemo(() => resolveRendererBackend(gl as unknown as WebGPURenderer) === 'webgpu', [gl]);
  const wantGslNebula = showNebulae && gfx.volumetricSplats !== 'off' && gasOpacity > 0.005;
  const nebulaSplatCount = useMemo(
    () => resolveNebulaSplatBudget('sector', gfx.splatCountTarget, isWebGpu),
    [gfx.splatCountTarget, isWebGpu]
  );

  useEffect(() => {
    const parentGroup = nebulaGroupRef.current;
    if (!wantGslNebula || !parentGroup || !isNebulaRendererInitialized(gl as unknown as WebGPURenderer)) {
      setGslNebulaReady(false);
      return;
    }
    const ctrl = new GslNebulaController({
      renderer: gl as unknown as WebGPURenderer,
      scene, parentGroup, isWebGpu, renderOrder: 1, depthTest: true, sortRadial: false,
      nearFadeStart: 10, nearFadeEnd: 34, driftAmp: 0.65, breathAmp: 0.012,
      shimmerAmp: 0.075, spatialFreq: 0.028, onReadyChange: setGslNebulaReady,
    });
    gslNebulaRef.current = ctrl;
    return () => { gslNebulaRef.current = null; setGslNebulaReady(false); ctrl.dispose(); };
  }, [wantGslNebula, gl, scene, isWebGpu]);

  useEffect(() => {
    if (!wantGslNebula || !gslNebulaRef.current) return;
    gslNebulaRef.current.setMode('sector', {
      mode: 'sector', count: nebulaSplatCount, seed: gridData.config.seed,
      worldRadius: sceneData.worldRadius, hasDenseNebula: Boolean(gridData.hasNebula),
      baseColorHex: gridData.config.galaxyColorHex || gridData.integratedColorHex || '#38bdf8',
      hexCenterX: gridData.hexCenterX, hexCenterY: gridData.hexCenterY, scale: sceneData.scale,
      blobs: gridData.hasNebula ? gridData.nebula?.blobs : undefined,
      dustLanes: gridData.hasNebula ? gridData.nebula?.dustLanes : undefined,
    });
  }, [wantGslNebula, nebulaSplatCount, gridData, sceneData.worldRadius, sceneData.scale]);

  useFrame((state, delta) => {
    if (!wantGslNebula || !gslNebulaRef.current) return;
    nebulaTimeRef.current += Math.min(delta, 0.05);
    const emissionScale = (gasOpacity / 0.28) * (gridData.hasNebula ? 1.0 : 0.58);
    const dustScale = dustOpacity > 0.005 ? (dustOpacity / 0.26) * (gridData.hasNebula ? 1.0 : 0.42) : 0;
    gslNebulaRef.current.syncFrame(nebulaTimeRef.current, state.camera, emissionScale, gfx.splatSizeScale, dustScale);
  });

  const showLegacyNebula = !wantGslNebula || !gslNebulaReady;

  useEffect(() => {
    return () => {
      gl.domElement.style.cursor = '';
    };
  }, [gl]);

  const nodeById = useMemo(() => {
    const m = new Map<string, Sector3DSystemNode>();
    for (const node of sceneData.systems3D) m.set(node.system.id, node);
    return m;
  }, [sceneData.systems3D]);

  const geometries = useMemo(() => {
    const laneGeo = new THREE.BufferGeometry();
    laneGeo.setAttribute('position', new THREE.BufferAttribute(sceneData.hyperlanePositions, 3));
    laneGeo.setAttribute('color', new THREE.BufferAttribute(sceneData.hyperlaneColors, 3));

    const wormholeGeo =
      sceneData.wormholePositions &&
      sceneData.wormholeColors &&
      (sceneData.wormholeCount ?? 0) > 0
        ? (() => {
            const g = new THREE.BufferGeometry();
            g.setAttribute('position', new THREE.BufferAttribute(sceneData.wormholePositions, 3));
            g.setAttribute('color', new THREE.BufferAttribute(sceneData.wormholeColors, 3));
            return g;
          })()
        : null;

    const stemGeo = new THREE.BufferGeometry();
    stemGeo.setAttribute('position', new THREE.BufferAttribute(sceneData.dropStemPositions, 3));

    const hexGeo = new THREE.BufferGeometry();
    hexGeo.setAttribute('position', new THREE.BufferAttribute(sceneData.hexBorderPositions, 3));

    const gasGeo = createTSLCloudBillboardGeometry(sceneData.gasPositions, sceneData.gasColors, sceneData.gasSizes, sceneData.gasSeeds, sceneData.gasCount);
    const dustGeo = createTSLCloudBillboardGeometry(sceneData.dustPositions, sceneData.dustColors, sceneData.dustSizes, sceneData.dustSeeds, sceneData.dustCount);
    const hitSphereGeo = new THREE.SphereGeometry(1, 10, 8);
    return { laneGeo, wormholeGeo, stemGeo, hexGeo, gasGeo, dustGeo, hitSphereGeo };
  }, [sceneData]);

  useEffect(() => {
    return () => {
      Object.values(geometries).forEach((g) => g?.dispose());
    };
  }, [geometries]);

  const bgStarfield = useMemo(() => {
    const count = 1400;
    const pos = new Float32Array(count * 3);
    const col = new Float32Array(count * 3);
    const sizes = new Float32Array(count);
    let s = 0x9e3779b9;
    const rand = () => {
      s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
      return s / 4294967296;
    };
    for (let i = 0; i < count; i++) {
      const u = rand() * 2 - 1;
      const th = rand() * Math.PI * 2;
      const r = 740 + rand() * 180;
      const sq = Math.sqrt(Math.max(0, 1 - u * u));
      pos[i * 3] = r * sq * Math.cos(th);
      pos[i * 3 + 1] = r * u;
      pos[i * 3 + 2] = r * sq * Math.sin(th);
      const b = 0.3 + rand() * 0.52;
      col[i * 3] = b * (0.85 + rand() * 0.15);
      col[i * 3 + 1] = b * 0.9;
      col[i * 3 + 2] = b * (0.9 + rand() * 0.1);
      sizes[i] = 1.5 + rand() * 1.4;
    }
    return createInstancedStarfield({
      positions: pos, colors: col, sizes, count, style: 'soft-glow', opacity: 0.65,
      distanceScale: 240, minDistance: 50, minPixelSize: 1.2, maxPixelSize: 3.4, pixelRatio,
    });
  }, [pixelRatio]);

  useEffect(() => () => bgStarfield.dispose(), [bgStarfield]);

  const starfields = useMemo(() => {
    const stars = createInstancedStarfield({
      positions: sceneData.starPositions, colors: sceneData.starColors, sizes: sceneData.starSizes,
      kinds: sceneData.starKinds, count: sceneData.starSizes.length, style: 'sector-spectral',
      distanceScale: 310, minDistance: 14, minPixelSize: 1.8, maxPixelSize: 64, pixelRatio,
    });
    const giants =
      sceneData.giantSystemIndices.length > 0
        ? createInstancedStarfield({
            positions: sceneData.giantPositions, colors: sceneData.giantColors, sizes: sceneData.giantSizes,
            count: sceneData.giantSizes.length, style: 'diffraction-giant',
            distanceScale: 310, minDistance: 14, minPixelSize: 1.8, maxPixelSize: 64, pixelRatio,
          })
        : null;
    const blackHoles =
      sceneData.bhCount > 0
        ? createTSLBlackHoleMarkerMaterial({
            positions: sceneData.bhPositions, colors: sceneData.bhColors, sizes: sceneData.bhSizes,
            tilts: sceneData.bhTilts, count: sceneData.bhCount, pixelRatio,
          })
        : null;
    return { stars, giants, blackHoles };
  }, [sceneData, pixelRatio]);

  useEffect(() => {
    return () => {
      starfields.stars.dispose();
      starfields.giants?.dispose();
      starfields.blackHoles?.dispose();
    };
  }, [starfields]);

  useEffect(() => {
    const sIdx = sceneData.starSystemIndices;
    const sNext = new Float32Array(sIdx.length);
    for (let i = 0; i < sIdx.length; i++) {
      const sysIdx = sIdx[i];
      if (sysIdx < 0) sNext[i] = 0.55;
      else if (!matchedSystemIds) sNext[i] = 1.0;
      else sNext[i] = matchedSystemIds.has(sceneData.systems3D[sysIdx].system.id) ? 1.0 : 0.16;
    }
    starfields.stars.updateAlphas(sNext);

    if (starfields.giants) {
      const gIdx = sceneData.giantSystemIndices;
      const gNext = new Float32Array(gIdx.length);
      for (let i = 0; i < gIdx.length; i++) {
        const sysId = sceneData.systems3D[gIdx[i]].system.id;
        gNext[i] = !matchedSystemIds || matchedSystemIds.has(sysId) ? 1.0 : 0.16;
      }
      starfields.giants.updateAlphas(gNext);
    }

    if (starfields.blackHoles) {
      const bhIdx = sceneData.bhSystemIndices;
      const bhNext = new Float32Array(bhIdx.length);
      for (let i = 0; i < bhIdx.length; i++) {
        const sysId = sceneData.systems3D[bhIdx[i]].system.id;
        bhNext[i] = !matchedSystemIds || matchedSystemIds.has(sysId) ? 1.0 : 0.18;
      }
      starfields.blackHoles.updateAlphas(bhNext);
    }
  }, [starfields, sceneData, matchedSystemIds]);

  useEffect(() => {
    const mesh = hitMeshRef.current;
    if (!mesh) return;
    const dummy = new THREE.Object3D();
    for (let i = 0; i < sceneData.systems3D.length; i++) {
      const n = sceneData.systems3D[i];
      dummy.position.set(n.x, n.y, n.z);
      dummy.scale.setScalar(Math.max(n.pickRadius * 1.65, 2.6));
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
  }, [sceneData.systems3D]);

  const cloudMats = useMemo(() => {
    const gasMat = createTSLGasCloudMaterial(0.28);
    const dustMat = createTSLDustCloudMaterial(0.26);
    const hitMat = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false });
    return { gasMat, dustMat, hitMat };
  }, []);

  useEffect(() => {
    return () => {
      cloudMats.gasMat.dispose();
      cloudMats.dustMat.dispose();
      cloudMats.hitMat.dispose();
    };
  }, [cloudMats]);

  useEffect(() => {
    cloudMats.gasMat.setOpacity(gasOpacity);
    cloudMats.dustMat.setOpacity(dustOpacity);
  }, [cloudMats, gasOpacity, dustOpacity]);

  const effectiveColonyMap = useMemo(() => {
    if (colonyMap) return colonyMap;
    return buildSystemColonyMap(Array.from(new Set(empireMap.values())));
  }, [colonyMap, empireMap]);

  const selectedNode = selectedSystem ? nodeById.get(selectedSystem.id) ?? null : null;
  const hoveredNode = hoveredSystem ? nodeById.get(hoveredSystem.id) ?? null : null;

  const getHitSystem = (e: ThreeEvent<PointerEvent | MouseEvent>): SectorHexSystem | null => {
    if (e.instanceId === undefined) return null;
    return sceneData.systems3D[e.instanceId]?.system ?? null;
  };

  const systemPicking = useSpatialPicking<SectorHexSystem>({
    getId: (sys) => sys.id,
    focusedItem: selectedSystem,
    enableEnterKey: true,
    onHover: (sys) => {
      onHoverSystem(sys);
      gl.domElement.style.cursor = sys ? 'pointer' : hoveredAdjacentCoord ? 'pointer' : '';
    },
    onSelect: (sys, shiftKey) => onSelectSystem(sys, shiftKey),
    onEnter: (sys) => onEnterSystem(sys),
  });

  return (
    <>
      <color attach="background" args={[gridData.hasNebula ? '#06070a' : '#08090b']} />

      <primitive object={bgStarfield.sprite} renderOrder={0} raycast={NOOP_RAYCAST} />

      {adjacentBuffers && (
        <SectorAdjacentLayer
          adjacentBuffers={adjacentBuffers}
          showNebulae={showNebulae}
          hoveredAdjacentCoord={hoveredAdjacentCoord}
          setHoveredAdjacentCoord={setHoveredAdjacentCoord}
          onSelectAdjacentSector={onSelectAdjacentSector}
          onHoverAdjacentSector={onHoverAdjacentSector}
        />
      )}

      <group ref={nebulaGroupRef} />

      {showNebulae && showLegacyNebula && sceneData.gasCount > 0 && gasOpacity > 0.005 && (
        <mesh
          geometry={geometries.gasGeo}
          material={cloudMats.gasMat.material}
          renderOrder={1}
          frustumCulled={false}
          raycast={NOOP_RAYCAST}
        />
      )}

      {showSectorLabels && showOuterHexBorder && (
        <group>
          <SectorCenterLabel3D
            coord={gridData.config.coord || ''}
            position={[0, 0.25, 0]}
            size={sceneData.worldRadius * 1.05}
            opacity={0.2}
          />
          {(adjacentBuffers?.neighbors3D || []).map((nb) => (
            <SectorCenterLabel3D
              key={`adj-label-${nb.descriptor.coord}`}
              coord={nb.descriptor.coord}
              position={[nb.worldX, 0.25, nb.worldZ]}
              size={nb.hexR * 1.1}
              opacity={hoveredAdjacentCoord === nb.descriptor.coord ? 0.56 : 0.26}
            />
          ))}
        </group>
      )}

      {showOuterHexBorder && sceneData.hexBorderPositions.length > 0 && (
        <lineSegments geometry={geometries.hexGeo} renderOrder={2} raycast={NOOP_RAYCAST}>
          <lineBasicMaterial color="#8db7dc" transparent opacity={showHexBoundaries ? 0.52 : 0.24} />
        </lineSegments>
      )}

      <lineSegments geometry={geometries.stemGeo} renderOrder={2} raycast={NOOP_RAYCAST}>
        <lineBasicMaterial color="#6c7079" transparent opacity={showHexBoundaries ? 0.28 : 0.16} />
      </lineSegments>

      <HyperlaneAndWormholeLayers
        gridData={gridData}
        sceneData={sceneData}
        nodeById={nodeById}
        laneGeo={geometries.laneGeo}
        wormholeGeo={geometries.wormholeGeo}
        selectedSystem={selectedSystem}
        hoveredSystem={hoveredSystem}
        showHyperlanes={showHyperlanes}
        showWormholes={showWormholes}
      />

      <ColonyAndNebulaSprites
        sceneData={sceneData}
        effectiveColonyMap={effectiveColonyMap}
        matchedSystemIds={matchedSystemIds}
      />

      <primitive object={starfields.stars.sprite} renderOrder={4} raycast={NOOP_RAYCAST} />

      {starfields.giants && (
        <primitive object={starfields.giants.sprite} renderOrder={5} raycast={NOOP_RAYCAST} />
      )}

      {showNebulae && showLegacyNebula && sceneData.dustCount > 0 && dustOpacity > 0.005 && (
        <mesh
          geometry={geometries.dustGeo}
          material={cloudMats.dustMat.material}
          renderOrder={6}
          frustumCulled={false}
          raycast={NOOP_RAYCAST}
        />
      )}

      {starfields.blackHoles && (
        <primitive object={starfields.blackHoles.sprite} renderOrder={7} raycast={NOOP_RAYCAST} />
      )}

      <EmpireAndBoundaryMeshes
        sceneData={sceneData}
        empireMap={empireMap}
        cachedSystemIds={cachedSystemIds}
        showHabitableRings={showHabitableRings}
        showOuterHexBorder={showOuterHexBorder}
      />

      {selectedNode && (
        <SystemReticle node={selectedNode} color="#e3a849" showBeacon radiusScale={showOuterHexBorder ? 1 : 0.78} />
      )}
      {hoveredNode && hoveredNode.system.id !== selectedNode?.system.id && (
        <SystemReticle node={hoveredNode} color="#8db7dc" radiusScale={showOuterHexBorder ? 1 : 0.78} />
      )}

      {sceneData.systems3D.length > 0 && (
        <instancedMesh
          key={`${gridData.config.seed}-${sceneData.systems3D.length}`}
          ref={hitMeshRef}
          args={[geometries.hitSphereGeo, cloudMats.hitMat, sceneData.systems3D.length]}
          onPointerMove={(e) => {
            e.stopPropagation();
            systemPicking.handlePointerMove(e, getHitSystem(e));
          }}
          onPointerOut={() => systemPicking.clearHover()}
          onPointerDown={(e) => {
            e.stopPropagation();
            systemPicking.handlePointerDown(e, getHitSystem(e));
          }}
          onPointerUp={(e) => {
            e.stopPropagation();
            systemPicking.handlePointerUp(e, getHitSystem(e));
          }}
          onDoubleClick={(e) => {
            e.stopPropagation();
            systemPicking.handleDoubleClick(e, getHitSystem(e));
          }}
        />
      )}

      <SectorCameraController cameraPreset={cameraPreset} presetNonce={presetNonce} autoRotate={autoRotate} />
    </>
  );
};
