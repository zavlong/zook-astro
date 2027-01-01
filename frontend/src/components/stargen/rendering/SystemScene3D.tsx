/**
 * Zook Astro — WebGPU-Accelerated 3D Star System Orrery Renderer (Three.js / R3F)
 *
 * Floating-origin f64 + Per-Body `pixelDiameter` LOD + Two-Pass Sky/Local Depth architecture:
 * - Pass 1 (Sky Scene): background `#02040b`, deep-space starfield, planetary nebula
 *   skybox, and `TSLSkyBillboard` on a fixed sky sphere around `(0, 0, 0)`.
 * - Pass 2 (Local Focus Scene): camera-relative `f32` stars, planets, moons, rings,
 *   stations, belts, and orbit lines near `(0, 0, 0)` with tight dynamic `near/far`
 *   clip planes and a freshly cleared depth buffer preserving Pass 1 sky color.
 */

import React, { useEffect, useMemo, useRef } from 'react';
import { createPortal, useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { WebGPUCanvas, createTSLSkyBillboard } from '../../../core/rendering/webgpu';
import { evaluateBlueprintCenters3D } from '../generation/system3DLayoutGen';
import { DAYS_PER_YEAR } from '../math/kepler';
import { PlanetaryNebulaShell3D } from './PlanetaryNebulaShell3D';
import {
  type BlackHoleTimeDilationState,
  computeBlackHoleTimeDilation,
} from '../math/blackHolePhysics';
import {
  BgStarfield,
  BeltCloud,
  SplitOrbitNode,
  ZoneOverlayRings,
} from './SystemEnvironment3D';
import { StarMesh3D } from './StarMesh3D';
import { PlanetNode3D } from './PlanetNode3D';
import { SystemCameraController } from './SystemCameraController';
import {
  type FleetOverlayDomRefs,
  SystemFleetIconsOverlay,
  createFleetOverlayDomRefs,
} from './SystemFleetIconsOverlay';
import { SystemShips3D } from './SystemShips3D';
import { SystemOrderPreview3D } from './SystemOrderPreview3D';
import {
  type CameraRelativeResult,
  DEFAULT_SKY_SPHERE_RADIUS,
  OrreryOriginStore,
  computeCameraRelativeF64,
} from './orreryFloatingOrigin';
import {
  type OrreryFrameBounds,
  SKY_BACKGROUND_COLOR,
  SKY_CAMERA_FAR,
  SKY_CAMERA_NEAR,
  createFrameBounds,
  executeTwoPassOrreryRender,
  flushSkyBillboards,
  restoreRendererAutoClear,
  syncSkyCamera,
  updateLocalCameraClipPlanes,
} from './orreryRenderPasses';
import {
  type HoveredSystemBody,
  type SynodicFrameStatus,
  type System3DCameraPreset,
  type System3DOrderPreview,
  type System3DShipMarker,
  type System3DSpaceCoord,
  type System3DWaypointRef,
  type SystemScene3DProps,
  entityMatches,
} from './systemSceneShared';
import type { SelectedMapEntity } from '../types';

export type {
  System3DCameraPreset,
  HoveredSystemBody,
  SynodicFrameStatus,
  System3DShipMarker,
  System3DOrderPreview,
  System3DSpaceCoord,
  System3DWaypointRef,
  SystemScene3DProps,
};

const SystemSceneContent: React.FC<
  SystemScene3DProps & { fleetDomRefs?: React.MutableRefObject<FleetOverlayDomRefs> }
> = ({
  systemResult,
  blueprint,
  scaleMode: _scaleMode,
  isPlaying,
  spinWhilePaused = false,
  speedDaysPerSec,
  showOrbits,
  showBelts,
  showHZ,
  selectedEntity,
  trackedTarget,
  cameraPreset,
  presetNonce,
  onHoverBody,
  onSelectEntity,
  onTrackEntity,
  onLockEntity,
  onClearTrack,
  getPlanetClaimInfo,
  onTimeDilationChange,
  externalSimTimeYears,
  continuousFrameRef,
  ships,
  fleetDomRefs,
  onSelectShip,
  onDoubleClickShip,
  onRightClickEntity,
  onRightClickSpace,
  orderPreview = null,
  rtsControlMode = false,
  onSynodicFrameChange,
}) => {
  const { gl, scene: localScene } = useThree();
  const lastEntityRightClickTsRef = useRef<number>(0);
  const lastClickShiftRef = useRef<boolean>(false);
  const handleRightClickEntity = (ent: SelectedMapEntity, opts?: { shiftKey?: boolean }) => {
    lastEntityRightClickTsRef.current = performance.now();
    onRightClickEntity?.(ent, opts);
  };
  const handleSelectEntity = (ent: SelectedMapEntity) => {
    if (lastClickShiftRef.current) {
      if (onLockEntity) {
        onLockEntity(ent);
      } else {
        onSelectEntity(ent);
        onTrackEntity(ent);
      }
      return;
    }
    onSelectEntity(ent);
  };

  useEffect(() => {
    const dom = gl.domElement;
    if (!dom) return;
    const syncShift = (e: PointerEvent | MouseEvent) => {
      lastClickShiftRef.current = e.shiftKey;
    };
    dom.addEventListener('pointerdown', syncShift, { capture: true, passive: true });
    dom.addEventListener('pointerup', syncShift, { capture: true, passive: true });
    dom.addEventListener('click', syncShift, { capture: true, passive: true });
    return () => {
      dom.removeEventListener('pointerdown', syncShift, { capture: true });
      dom.removeEventListener('pointerup', syncShift, { capture: true });
      dom.removeEventListener('click', syncShift, { capture: true });
    };
  }, [gl]);

  const simTimeRef = useRef<number>(0);
  const splitGroupRefs = useRef<Record<string, THREE.Group | null>>({});
  const zoneGroupRefs = useRef<(THREE.Group | null)[]>([]);
  const dilationFactorRef = useRef<number>(1);
  const frameBoundsRef = useRef<OrreryFrameBounds>(createFrameBounds());
  const tmpRel = useRef<CameraRelativeResult>({ dx: 0, dy: 0, dz: 0, distance: 0 });
  const lastReportedDilationRef = useRef<{ active: boolean; factor: number }>({
    active: false,
    factor: 1,
  });

  const billboardCapacity = useMemo(() => {
    let bodyCount = blueprint.stars.length;
    for (const z of blueprint.zones) {
      bodyCount += z.planets.length;
      for (const p of z.planets) bodyCount += p.moons.length;
    }
    return Math.max(128, Math.ceil((bodyCount + 16) / 64) * 64);
  }, [blueprint]);

  const originStore = useMemo(
    () => new OrreryOriginStore(billboardCapacity, DEFAULT_SKY_SPHERE_RADIUS),
    [billboardCapacity]
  );

  const skyScene = useMemo(() => {
    const s = new THREE.Scene();
    s.background = SKY_BACKGROUND_COLOR;
    return s;
  }, []);

  const skyCamera = useMemo(
    () => new THREE.PerspectiveCamera(46, 1, SKY_CAMERA_NEAR, SKY_CAMERA_FAR),
    []
  );

  const skyBillboard = useMemo(
    () =>
      createTSLSkyBillboard({
        maxCount: billboardCapacity,
        minPixelSize: 1.5,
        maxPixelSize: 96.0,
        opacity: 1.0,
      }),
    [billboardCapacity]
  );

  const blackHoleStars = useMemo(
    () => blueprint.stars.filter((s) => s.isBlackHole || s.isSMBH),
    [blueprint.stars]
  );

  // Keep Pass 2 Local Scene background strictly null so Pass 1 sky color is preserved
  useEffect(() => {
    localScene.background = null;
    return () => {
      restoreRendererAutoClear(gl as unknown as Parameters<typeof restoreRendererAutoClear>[0]);
    };
  }, [gl, localScene]);

  useEffect(() => {
    return () => {
      skyBillboard.dispose();
    };
  }, [skyBillboard]);

  const onTimeDilationChangeRef = useRef(onTimeDilationChange);
  onTimeDilationChangeRef.current = onTimeDilationChange;

  useEffect(() => {
    dilationFactorRef.current = 1;
    lastReportedDilationRef.current = { active: false, factor: 1 };
    onTimeDilationChangeRef.current?.(null);
    return () => {
      originStore.clear();
    };
  }, [blueprint, originStore]);

  // Priority -5: advance f64 simulation and write star, split, and zone world coords
  useFrame((_, delta) => {
    let bestDilation: BlackHoleTimeDilationState | null = null;
    if (blackHoleStars.length > 0) {
      for (let i = 0; i < blackHoleStars.length; i++) {
        const bh = blackHoleStars[i];
        const bhWorld = originStore.getBodyWorldPos(`s:${bh.starIdx}`);
        if (!bhWorld) continue;
        const rel = computeCameraRelativeF64(bhWorld, originStore.cameraWorldPos, tmpRel.current);
        const dState = computeBlackHoleTimeDilation(
          rel.distance,
          bh.visualRadius,
          bh.isSMBH,
          bh.label
        );
        if (!bestDilation || dState.factor > bestDilation.factor) {
          bestDilation = dState;
        }
      }
    }

    const nextFactor = bestDilation ? bestDilation.factor : 1;
    dilationFactorRef.current = nextFactor;

    if (onTimeDilationChange) {
      const nextActive = Boolean(bestDilation?.active);
      const prev = lastReportedDilationRef.current;
      const relDiff = Math.abs(nextFactor - prev.factor) / Math.max(1, prev.factor);
      if (nextActive !== prev.active || (nextActive && relDiff > 0.04)) {
        lastReportedDilationRef.current = { active: nextActive, factor: nextFactor };
        onTimeDilationChange(nextActive ? bestDilation : null);
      }
    }

    if (continuousFrameRef) {
      simTimeRef.current = continuousFrameRef.current.simTimeYears;
    } else if (externalSimTimeYears !== undefined) {
      simTimeRef.current = externalSimTimeYears;
    } else if (isPlaying) {
      simTimeRef.current +=
        (Math.min(delta, 0.05) * speedDaysPerSec * dilationFactorRef.current) / DAYS_PER_YEAR;
    }

    const { starPos3D, zoneCenters3D, baryPos3D } = evaluateBlueprintCenters3D(
      blueprint,
      simTimeRef.current
    );

    for (const sp of blueprint.splitKinematics) {
      const pPos = sp.parentBaryKey ? baryPos3D[sp.parentBaryKey] || [0, 0, 0] : [0, 0, 0];
      originStore.setBodyWorldPos(`split:${sp.pair}`, pPos[0], pPos[1], pPos[2]);
    }
    for (const star of blueprint.stars) {
      const pos = starPos3D[star.label] || [0, 0, 0];
      originStore.setBodyWorldPos(`s:${star.starIdx}`, pos[0], pos[1], pos[2]);
    }
    for (let z = 0; z < zoneCenters3D.length; z++) {
      const pos = zoneCenters3D[z];
      originStore.setBodyWorldPos(`z:${z}`, pos[0], pos[1], pos[2]);
    }
  }, -5);

  // Priority 2: shift zone overlays, belts, and binary split orbits into camera-relative f32 space
  useFrame(() => {
    const camW = originStore.cameraWorldPos;
    for (const sp of blueprint.splitKinematics) {
      const spg = splitGroupRefs.current[sp.pair];
      const worldPos = originStore.getBodyWorldPos(`split:${sp.pair}`);
      if (!spg || !worldPos) continue;
      const rel = computeCameraRelativeF64(worldPos, camW, tmpRel.current);
      spg.position.set(rel.dx, rel.dy, rel.dz);
    }
    for (let z = 0; z < blueprint.zones.length; z++) {
      const zg = zoneGroupRefs.current[z];
      const worldPos = originStore.getBodyWorldPos(`z:${z}`);
      if (!zg || !worldPos) continue;
      const rel = computeCameraRelativeF64(worldPos, camW, tmpRel.current);
      zg.position.set(rel.dx, rel.dy, rel.dz);
    }
  }, 2);

  // Priority 3: flush Pass 1 sky billboards, compute tight Pass 2 near/far, execute two-pass render
  useFrame((state) => {
    flushSkyBillboards(originStore, skyBillboard);
    syncSkyCamera(skyCamera, state.camera);

    const camW = originStore.cameraWorldPos;
    const tgtW = originStore.targetWorldPos;
    const camTargetDist = Math.hypot(tgtW.x - camW.x, tgtW.y - camW.y, tgtW.z - camW.z);
    updateLocalCameraClipPlanes(state.camera, frameBoundsRef.current, camTargetDist);

    executeTwoPassOrreryRender(
      state.gl as unknown as Parameters<typeof executeTwoPassOrreryRender>[0],
      skyScene,
      skyCamera,
      state.scene,
      state.camera
    );
  }, 3);

  return (
    <>
      <ambientLight intensity={0.18} />

      {/* Pass 1 (Sky Scene): background deep-space starfield, nebula skybox, and TSLSkyBillboard */}
      {createPortal(
        <>
          <BgStarfield maxExtentScene={blueprint.maxExtentScene} />
          {systemResult.planetaryNebula && (
            <PlanetaryNebulaShell3D
              nebula={systemResult.planetaryNebula}
              maxExtentScene={blueprint.maxExtentScene}
              isPlaying={isPlaying}
            />
          )}
          <primitive object={skyBillboard.sprite} renderOrder={2} />
        </>,
        skyScene
      )}

      {/* Pass 2 (Local Focus Scene): camera-relative f32 geometry near (0, 0, 0) */}
      {showOrbits &&
        blueprint.splitKinematics.map((sp) => (
          <group
            key={`split-orbit-${sp.pair}`}
            ref={(el) => {
              splitGroupRefs.current[sp.pair] = el;
            }}
          >
            <SplitOrbitNode split={sp} />
          </group>
        ))}

      {blueprint.stars.map((star) => (
        <StarMesh3D
          key={star.label}
          spec={star}
          isPlaying={isPlaying}
          originStore={originStore}
          frameBoundsRef={frameBoundsRef}
          dilationFactorRef={dilationFactorRef}
          onHoverBody={onHoverBody}
          onSelectEntity={handleSelectEntity}
          onTrackEntity={onTrackEntity}
        />
      ))}

      {blueprint.zones.map((zone, zIdx) => {
        const zoneKey = `z:${zIdx}`;
        return (
          <React.Fragment key={zone.title}>
            <group
              ref={(el) => {
                zoneGroupRefs.current[zIdx] = el;
              }}
            >
              {showHZ && (
                <ZoneOverlayRings
                  hzInner={zone.hzInnerScene}
                  hzOuter={zone.hzOuterScene}
                  ammoniaHzInner={zone.ammoniaHzInnerScene}
                  ammoniaHzOuter={zone.ammoniaHzOuterScene}
                  snowLine={zone.snowLineScene}
                />
              )}

              {showBelts &&
                zone.belts.map((belt) => (
                  <BeltCloud
                    key={`${zIdx}-belt-${belt.bodyIdx}`}
                    belt={belt}
                    simTimeRef={simTimeRef}
                  />
                ))}
            </group>

            {zone.planets.map((p) => (
              <PlanetNode3D
                key={`${zIdx}-p-${p.bodyIdx}`}
                spec={p}
                zone={systemResult.zones?.[zIdx]}
                stars={systemResult.hierarchy?.stars || []}
                showOrbits={showOrbits}
                isSelected={entityMatches(selectedEntity, {
                  kind: 'planet',
                  zoneIdx: p.zoneIdx,
                  bodyIdx: p.bodyIdx,
                })}
                isTracked={entityMatches(trackedTarget, {
                  kind: 'planet',
                  zoneIdx: p.zoneIdx,
                  bodyIdx: p.bodyIdx,
                })}
                trackedTarget={trackedTarget}
                simTimeRef={simTimeRef}
                isPlaying={isPlaying}
                spinWhilePaused={spinWhilePaused}
                originStore={originStore}
                hostZoneKey={zoneKey}
                frameBoundsRef={frameBoundsRef}
                onHoverBody={onHoverBody}
                onSelectEntity={handleSelectEntity}
                onTrackEntity={onTrackEntity}
                onRightClickEntity={onRightClickEntity ? handleRightClickEntity : undefined}
                claimInfo={
                  getPlanetClaimInfo ? getPlanetClaimInfo(p.planet, p.zoneIdx, p.bodyIdx) : null
                }
                getMoonClaimInfo={
                  getPlanetClaimInfo
                    ? (moonIdx: number) =>
                        getPlanetClaimInfo(p.planet, p.zoneIdx, p.bodyIdx, moonIdx)
                    : undefined
                }
              />
            ))}
          </React.Fragment>
        );
      })}

      {ships && ships.length > 0 && (
        <SystemShips3D
          ships={ships}
          blueprint={blueprint}
          originStore={originStore}
          frameBoundsRef={frameBoundsRef}
          fleetDomRefs={fleetDomRefs}
          simTimeRef={simTimeRef}
          continuousFrameRef={continuousFrameRef}
          onHoverBody={onHoverBody}
          onSelectShip={onSelectShip}
          onDoubleClickShip={onDoubleClickShip}
        />
      )}

      {(onRightClickSpace || orderPreview) && fleetDomRefs && (
        <SystemOrderPreview3D
          blueprint={blueprint}
          originStore={originStore}
          fleetDomRefs={fleetDomRefs}
          orderPreview={orderPreview}
          lastEntityRightClickTsRef={lastEntityRightClickTsRef}
          simTimeRef={simTimeRef}
          onRightClickSpace={onRightClickSpace}
          onRightClickBodyKey={
            onRightClickEntity
              ? (bodyKey, opts) => {
                  const parts = bodyKey.split(':');
                  if (parts[0] === 'p' && parts.length === 3) {
                    handleRightClickEntity(
                      { kind: 'planet', zoneIdx: Number(parts[1]), bodyIdx: Number(parts[2]) },
                      opts
                    );
                  } else if (parts[0] === 'm' && parts.length === 4) {
                    handleRightClickEntity(
                      {
                        kind: 'moon',
                        zoneIdx: Number(parts[1]),
                        bodyIdx: Number(parts[2]),
                        moonIdx: Number(parts[3]),
                      },
                      opts
                    );
                  }
                }
              : undefined
          }
        />
      )}

      <SystemCameraController
        blueprint={blueprint}
        defaultDistance={blueprint.defaultCameraDistance}
        cameraPreset={cameraPreset}
        presetNonce={presetNonce}
        trackedTarget={trackedTarget}
        originStore={originStore}
        frameBoundsRef={frameBoundsRef}
        rtsControlMode={rtsControlMode}
        onClearTrack={onClearTrack}
        onSynodicFrameChange={onSynodicFrameChange}
      />
    </>
  );
};

export const SystemScene3D: React.FC<SystemScene3DProps> = (props) => {
  const fleetDomRefs = useRef<FleetOverlayDomRefs>(createFleetOverlayDomRefs());

  return (
    <div
      className="relative w-full h-full"
      onContextMenu={(e) => {
        if (props.onRightClickEntity) e.preventDefault();
      }}
    >
      <WebGPUCanvas
        className="w-full h-full absolute inset-0"
        camera={{
          position: [0, 0, 0],
          fov: 46,
          near: 0.05,
          far: 5000,
        }}
        dpr={[1, 1.5]}
        antialias
        powerPreference="high-performance"
        onBackendReady={props.onBackendReady}
      >
        <SystemSceneContent {...props} fleetDomRefs={fleetDomRefs} />
      </WebGPUCanvas>
      {props.ships && props.ships.length > 0 && (
        <SystemFleetIconsOverlay
          ships={props.ships}
          domRefs={fleetDomRefs}
          onHoverBody={props.onHoverBody}
          onSelectShip={props.onSelectShip}
          onDoubleClickShip={props.onDoubleClickShip}
        />
      )}
    </div>
  );
};
