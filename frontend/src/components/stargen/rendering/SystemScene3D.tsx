/**
 * Zook Astro — WebGPU-Accelerated 3D Star System Orrery Renderer (Three.js / R3F)
 *
 * Pure rendering layer: consumes `System3DBlueprint` inside `<WebGPUCanvas>` with
 * TSL photosphere & black-hole shaders, star-lit procedural planet surfaces,
 * atmospheric Fresnel rims, multi-band planetary rings, orbiting moons,
 * 3D asteroid/Kuiper belts, habitable zones, tracking, and WASD/QE/RF flight.
 */

import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { WebGPUCanvas } from '../../../core/rendering/webgpu';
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
  type HoveredSystemBody,
  type System3DCameraPreset,
  type SystemScene3DProps,
  entityMatches,
} from './systemSceneShared';

export type { System3DCameraPreset, HoveredSystemBody, SystemScene3DProps };

const SystemSceneContent: React.FC<SystemScene3DProps> = ({
  systemResult,
  blueprint,
  scaleMode: _scaleMode,
  isPlaying,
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
  onClearTrack,
  getPlanetClaimInfo,
  onTimeDilationChange,
}) => {
  const simTimeRef = useRef<number>(0);
  const starGroupRefs = useRef<Record<string, THREE.Group | null>>({});
  const splitGroupRefs = useRef<Record<string, THREE.Group | null>>({});
  const zoneGroupRefs = useRef<(THREE.Group | null)[]>([]);
  const zoneHostPosRefs = useRef<THREE.Vector3[]>([]);
  const bodyRefsMap = useRef<Map<string, THREE.Object3D>>(new Map());
  const dilationFactorRef = useRef<number>(1);
  const tmpBhWorldPos = useRef<THREE.Vector3>(new THREE.Vector3());
  const lastReportedDilationRef = useRef<{ active: boolean; factor: number }>({
    active: false,
    factor: 1,
  });

  const blackHoleStars = useMemo(
    () => blueprint.stars.filter((s) => s.isBlackHole || s.isSMBH),
    [blueprint.stars]
  );

  useEffect(() => {
    dilationFactorRef.current = 1;
    lastReportedDilationRef.current = { active: false, factor: 1 };
    onTimeDilationChange?.(null);
  }, [blueprint, onTimeDilationChange]);

  const registerBodyRef = useMemo(
    () => (key: string, obj: THREE.Object3D | null) => {
      if (obj) bodyRefsMap.current.set(key, obj);
      else bodyRefsMap.current.delete(key);
    },
    []
  );

  useFrame((state, delta) => {
    let bestDilation: BlackHoleTimeDilationState | null = null;
    if (blackHoleStars.length > 0) {
      for (let i = 0; i < blackHoleStars.length; i++) {
        const bh = blackHoleStars[i];
        const grp = starGroupRefs.current[bh.label];
        if (!grp) continue;
        grp.getWorldPosition(tmpBhWorldPos.current);
        const dist = state.camera.position.distanceTo(tmpBhWorldPos.current);
        const dState = computeBlackHoleTimeDilation(dist, bh.visualRadius, bh.isSMBH, bh.label);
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

    if (isPlaying) {
      simTimeRef.current +=
        (Math.min(delta, 0.05) * speedDaysPerSec * dilationFactorRef.current) / DAYS_PER_YEAR;
    }
    const { starPos3D, zoneCenters3D, baryPos3D } = evaluateBlueprintCenters3D(
      blueprint,
      simTimeRef.current
    );
    for (const sp of blueprint.splitKinematics) {
      const spg = splitGroupRefs.current[sp.pair];
      if (!spg) continue;
      const pPos = sp.parentBaryKey ? baryPos3D[sp.parentBaryKey] || [0, 0, 0] : [0, 0, 0];
      spg.position.set(pPos[0], pPos[1], pPos[2]);
    }
    for (const [label, pos] of Object.entries(starPos3D)) {
      const sg = starGroupRefs.current[label];
      if (sg) sg.position.set(pos[0], pos[1], pos[2]);
    }
    for (let z = 0; z < zoneCenters3D.length; z++) {
      const zg = zoneGroupRefs.current[z];
      const pos = zoneCenters3D[z];
      if (zg) zg.position.set(pos[0], pos[1], pos[2]);
      if (!zoneHostPosRefs.current[z]) {
        zoneHostPosRefs.current[z] = new THREE.Vector3();
      }
      zoneHostPosRefs.current[z].set(pos[0], pos[1], pos[2]);
    }
  });

  return (
    <>
      <color attach="background" args={['#02040b']} />
      <ambientLight intensity={0.18} />

      <BgStarfield maxExtentScene={blueprint.maxExtentScene} />

      {systemResult.planetaryNebula && (
        <PlanetaryNebulaShell3D
          nebula={systemResult.planetaryNebula}
          maxExtentScene={blueprint.maxExtentScene}
          isPlaying={isPlaying}
        />
      )}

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
        <group
          key={star.label}
          ref={(el) => {
            starGroupRefs.current[star.label] = el;
            registerBodyRef(`s:${star.starIdx}`, el);
          }}
        >
          <StarMesh3D
            spec={star}
            isPlaying={isPlaying}
            dilationFactorRef={dilationFactorRef}
            onHoverBody={onHoverBody}
            onSelectEntity={onSelectEntity}
            onTrackEntity={onTrackEntity}
          />
        </group>
      ))}

      {blueprint.zones.map((zone, zIdx) => {
        if (!zoneHostPosRefs.current[zIdx]) {
          zoneHostPosRefs.current[zIdx] = new THREE.Vector3();
        }
        const hostPosRef = { current: zoneHostPosRefs.current[zIdx] };
        return (
          <group
            key={zone.title}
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
                registerBodyRef={registerBodyRef}
                hostStarPosRef={hostPosRef}
                onHoverBody={onHoverBody}
                onSelectEntity={onSelectEntity}
                onTrackEntity={onTrackEntity}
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
          </group>
        );
      })}

      <SystemCameraController
        blueprint={blueprint}
        defaultDistance={blueprint.defaultCameraDistance}
        cameraPreset={cameraPreset}
        presetNonce={presetNonce}
        trackedTarget={trackedTarget}
        bodyRefsMap={bodyRefsMap}
        onClearTrack={onClearTrack}
      />
    </>
  );
};

export const SystemScene3D: React.FC<SystemScene3DProps> = (props) => {
  const d = props.blueprint.defaultCameraDistance;
  return (
    <WebGPUCanvas
      className="w-full h-full absolute inset-0"
      camera={{
        position: [0, d * 0.56, d * 0.85],
        fov: 46,
        near: 0.0015,
        far: Math.max(10000, d * 16, props.blueprint.maxExtentScene * 6.0),
      }}
      dpr={[1, 1.5]}
      antialias
      powerPreference="high-performance"
    >
      <SystemSceneContent {...props} />
    </WebGPUCanvas>
  );
};
