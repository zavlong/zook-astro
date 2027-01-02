/**
 * Zook Astro — Detailed Star-Lit 3D Orbiting Space Station Models (6 Distinct Types)
 *
 * Pure rendering layer powered by WebGPU TSL shaders (`createTSLStationMaterialSet`).
 * Renders designation-specific sci-fi orbital station models built from shared
 * module-level primitive geometries. Supports floating-origin f64 orbital state
 * via `OrreryOriginStore` and host-body LOD visibility gating.
 */

import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { LiveStationAssembly3D } from '../../../game/ui/designer/LiveCraft3D';
import type { LiveStationRenderSpec } from '../../../game/ui/designer/liveCraftBuilder';
import type { ColonyDesignation, SectorEmpire } from '../../../core/data/empireData';
import { deriveStationVisualProfile } from './stationArchitectureProfile';
import {
  ORBIT_RATE_RAD_PER_YR,
  ORBIT_SEGMENTS,
  ORBIT_TILT_RAD,
  STATION_PICK_GEO,
  getDesignationScaleMult,
} from './stationGeometries';
import { useStationMaterials } from './stationMaterials';
import { StationGeometryBody } from './StationGeometryBody';
import {
  type CameraRelativeResult,
  type OrreryOriginStore,
  computeCameraRelativeF64,
} from './orreryFloatingOrigin';
import { type OrreryFrameBounds, recordLocalBodyDist } from './orreryRenderPasses';

export interface PlanetClaimInfo {
  empire: SectorEmpire;
  key: string;
  designation: ColonyDesignation;
  /** Optional Phase 3 live 4-core modular station rendered in System & Orbit views. */
  customStation?: LiveStationRenderSpec;
}

export interface OrbitalStation3DProps {
  planetRadius: number;
  hasRings: boolean;
  ringOuterRadius: number;
  firstMoonOrbitRadius?: number;
  claimInfo: PlanetClaimInfo;
  simTimeRef: React.MutableRefObject<number>;
  isPlaying: boolean;
  seed: number;
  hostStarPosRef?: React.MutableRefObject<THREE.Vector3>;
  originStore?: OrreryOriginStore;
  hostBodyKey?: string;
  hostZoneKey?: string;
  stationKey?: string;
  frameBoundsRef?: React.MutableRefObject<OrreryFrameBounds>;
  lodVisibleRef?: React.MutableRefObject<boolean>;
  onHover?: () => void;
  onHoverEnd?: () => void;
  onClick?: () => void;
  onDoubleClick?: () => void;
  registerStationRef?: (group: THREE.Group | null) => void;
  population?: number;
  techTier?: number;
  techLevel?: number;
}

export interface OrbitalStationShowcaseModelProps {
  designation: ColonyDesignation;
  empireColor: string;
  seed?: number;
  population?: number;
  techTier?: number;
  techLevel?: number;
}

/**
 * Standalone interactive showcase model rendered inside ColonyStatusModal.
 * Shares the exact primitive geometries and TSL shaders with OrbitalStation3D.
 */
export const OrbitalStationShowcaseModel: React.FC<OrbitalStationShowcaseModelProps> = React.memo(
  ({ designation, empireColor, seed = 1, population, techTier, techLevel }) => {
    const rootRef = useRef<THREE.Group | null>(null);
    const mainRingRef = useRef<THREE.Group | null>(null);
    const upperRingRef = useRef<THREE.Group | null>(null);
    const outerRingRef = useRef<THREE.Group | null>(null);
    const gyroRingRef = useRef<THREE.Group | null>(null);
    const tmpLightWorld = useRef(new THREE.Vector3(2.2, 1.4, 2.0).normalize());
    const tmpLightView = useRef(new THREE.Vector3());
    const tmpViewRot = useRef(new THREE.Matrix3());
    const strobeTimeRef = useRef<number>(seed * 0.7);

    const isCapital = designation === 'Capital';
    const profile = useMemo(
      () => deriveStationVisualProfile({ designation, population, techTier, techLevel }),
      [designation, population, techTier, techLevel]
    );
    const mats = useStationMaterials(empireColor || '#22d3ee', isCapital, profile);

    useFrame((state, delta) => {
      const dt = Math.min(delta, 0.05);
      if (rootRef.current) rootRef.current.rotation.y += dt * 0.22;
      if (mainRingRef.current) mainRingRef.current.rotation.y += dt * 0.72;
      if (upperRingRef.current) upperRingRef.current.rotation.y -= dt * 1.1;
      if (outerRingRef.current) outerRingRef.current.rotation.y -= dt * 0.36;
      if (gyroRingRef.current) {
        gyroRingRef.current.rotation.y += dt * 0.62;
        gyroRingRef.current.rotation.x += dt * 0.34;
      }

      tmpViewRot.current.setFromMatrix4(state.camera.matrixWorldInverse);
      tmpLightView.current.copy(tmpLightWorld.current).applyMatrix3(tmpViewRot.current).normalize();
      mats.updateLightDir(tmpLightView.current);

      strobeTimeRef.current += dt;
      mats.strobeMat.opacity =
        0.28 + 0.72 * Math.pow(0.5 + 0.5 * Math.sin(strobeTimeRef.current * 4.2), 4.0);
    });

    const baseScale =
      designation === 'Industrial Hub'
        ? 0.88
        : designation === 'Agri-World'
          ? 0.92
          : designation === 'Research Station'
            ? 0.9
            : 0.95;
    const scale = baseScale * profile.showcaseScaleMult;

    return (
      <group ref={rootRef} scale={scale} rotation={[0.12, 0.4, 0]}>
        <StationGeometryBody
          designation={designation}
          profile={profile}
          mats={mats}
          mainRingRef={mainRingRef}
          upperRingRef={upperRingRef}
          outerRingRef={outerRingRef}
          gyroRingRef={gyroRingRef}
        />
      </group>
    );
  }
);

OrbitalStationShowcaseModel.displayName = 'OrbitalStationShowcaseModel';

export const OrbitalStation3D: React.FC<OrbitalStation3DProps> = React.memo(
  ({
    planetRadius,
    hasRings,
    ringOuterRadius,
    firstMoonOrbitRadius,
    claimInfo,
    simTimeRef,
    isPlaying,
    seed,
    hostStarPosRef,
    originStore,
    hostBodyKey,
    hostZoneKey,
    stationKey,
    frameBoundsRef,
    lodVisibleRef,
    onHover,
    onHoverEnd,
    onClick,
    onDoubleClick,
    registerStationRef,
    population,
    techTier,
    techLevel,
  }) => {
    const containerRef = useRef<THREE.Group | null>(null);
    const stationGroupRef = useRef<THREE.Group | null>(null);
    const tmpRel = useRef<CameraRelativeResult>({ dx: 0, dy: 0, dz: 0, distance: 0 });
    const tmpStationRel = useRef<CameraRelativeResult>({ dx: 0, dy: 0, dz: 0, distance: 0 });

    useEffect(() => {
      registerStationRef?.(stationGroupRef.current);
      return () => {
        registerStationRef?.(null);
        if (originStore && stationKey) {
          originStore.removeBodyWorldPos(stationKey);
        }
      };
    }, [registerStationRef, originStore, stationKey]);

    const mainRingRef = useRef<THREE.Group | null>(null);
    const upperRingRef = useRef<THREE.Group | null>(null);
    const outerRingRef = useRef<THREE.Group | null>(null);
    const gyroRingRef = useRef<THREE.Group | null>(null);
    const tmpStationWorld = useRef(new THREE.Vector3());
    const tmpLightWorld = useRef(new THREE.Vector3());
    const tmpLightView = useRef(new THREE.Vector3());
    const tmpViewRot = useRef(new THREE.Matrix3());
    const strobeTimeRef = useRef<number>(seed * 0.7);

    const designation = claimInfo.designation;
    const isCapital = designation === 'Capital';
    const empireColor = claimInfo.empire.color || '#22d3ee';
    const profile = useMemo(
      () => deriveStationVisualProfile({ designation, population, techTier, techLevel }),
      [designation, population, techTier, techLevel]
    );

    const stationOrbitR = useMemo(() => {
      let r = hasRings
        ? Math.max(planetRadius * 1.75, ringOuterRadius * 1.15)
        : planetRadius * 1.68;
      if (firstMoonOrbitRadius && firstMoonOrbitRadius > planetRadius * 2.15) {
        r = Math.min(r, firstMoonOrbitRadius * 0.68);
      }
      return Math.max(planetRadius * 1.28, r);
    }, [planetRadius, hasRings, ringOuterRadius, firstMoonOrbitRadius]);

    const stationScale = Math.min(
      planetRadius * 0.27,
      planetRadius * getDesignationScaleMult(designation) * profile.scaleMult
    );
    const initialPhase = ((seed * 1.6180339) % 1) * Math.PI * 2;
    const nodeYaw = ((seed * 2.71828) % 1) * Math.PI * 2;
    const cosTilt = Math.cos(ORBIT_TILT_RAD);
    const sinTilt = Math.sin(ORBIT_TILT_RAD);
    const cosYaw = Math.cos(nodeYaw);
    const sinYaw = Math.sin(nodeYaw);

    const orbitGeo = useMemo(() => {
      const positions = new Float32Array(ORBIT_SEGMENTS * 2 * 3);
      for (let i = 0; i < ORBIT_SEGMENTS; i++) {
        const a0 = (i / ORBIT_SEGMENTS) * Math.PI * 2;
        const a1 = ((i + 1) / ORBIT_SEGMENTS) * Math.PI * 2;
        const o = i * 6;
        positions[o] = Math.cos(a0) * stationOrbitR;
        positions[o + 1] = 0;
        positions[o + 2] = Math.sin(a0) * stationOrbitR;
        positions[o + 3] = Math.cos(a1) * stationOrbitR;
        positions[o + 4] = 0;
        positions[o + 5] = Math.sin(a1) * stationOrbitR;
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      return g;
    }, [stationOrbitR]);

    const mats = useStationMaterials(empireColor, isCapital, profile);

    useEffect(() => () => orbitGeo.dispose(), [orbitGeo]);

    // Priority -3: compute exact f64 station world position for lockstep tracking & lighting
    useFrame(() => {
      if (!originStore || !hostBodyKey || !stationKey) return;
      const hostPos = originStore.getBodyWorldPos(hostBodyKey);
      if (!hostPos) return;
      const angle = initialPhase + simTimeRef.current * ORBIT_RATE_RAD_PER_YR;
      const lx = Math.cos(angle) * stationOrbitR;
      const lz = Math.sin(angle) * stationOrbitR;
      // Euler('XYZ') rotation [0, nodeYaw, ORBIT_TILT_RAD] applied in f64
      const x1 = lx * cosTilt;
      const y1 = lx * sinTilt;
      const wx = x1 * cosYaw + lz * sinYaw;
      const wz = -x1 * sinYaw + lz * cosYaw;
      originStore.setBodyWorldPos(stationKey, hostPos.x + wx, hostPos.y + y1, hostPos.z + wz);
    }, -3);

    // Priority 2: floating-origin positioning, LOD visibility, lighting, and local spin
    useFrame((state, delta) => {
      const dt = Math.min(delta, 0.05);
      const visible = lodVisibleRef ? lodVisibleRef.current : true;
      if (containerRef.current) {
        containerRef.current.visible = visible;
        if (originStore && hostBodyKey) {
          const hostPos = originStore.getBodyWorldPos(hostBodyKey);
          if (hostPos) {
            const rel = computeCameraRelativeF64(
              hostPos,
              originStore.cameraWorldPos,
              tmpRel.current
            );
            containerRef.current.position.set(rel.dx, rel.dy, rel.dz);
          }
        }
      }
      if (!visible) return;

      const sg = stationGroupRef.current;
      if (sg) {
        const angle = initialPhase + simTimeRef.current * ORBIT_RATE_RAD_PER_YR;
        sg.position.set(Math.cos(angle) * stationOrbitR, 0, Math.sin(angle) * stationOrbitR);
        sg.rotation.y = -angle;

        if (originStore && stationKey && hostZoneKey) {
          const stWorld = originStore.getBodyWorldPos(stationKey);
          const starWorld = originStore.getBodyWorldPos(hostZoneKey);
          if (stWorld && frameBoundsRef) {
            const stRel = computeCameraRelativeF64(
              stWorld,
              originStore.cameraWorldPos,
              tmpStationRel.current
            );
            recordLocalBodyDist(frameBoundsRef.current, stRel.distance, stationScale * 2.5);
          }
          if (stWorld && starWorld) {
            const lx = starWorld.x - stWorld.x;
            const ly = starWorld.y - stWorld.y;
            const lz = starWorld.z - stWorld.z;
            const lenSq = lx * lx + ly * ly + lz * lz;
            if (lenSq > 1e-8) {
              const inv = 1 / Math.sqrt(lenSq);
              tmpLightWorld.current.set(lx * inv, ly * inv, lz * inv);
              tmpViewRot.current.setFromMatrix4(state.camera.matrixWorldInverse);
              tmpLightView.current
                .copy(tmpLightWorld.current)
                .applyMatrix3(tmpViewRot.current)
                .normalize();
              mats.updateLightDir(tmpLightView.current);
            }
          }
        } else if (hostStarPosRef) {
          sg.getWorldPosition(tmpStationWorld.current);
          tmpLightWorld.current.subVectors(hostStarPosRef.current, tmpStationWorld.current);
          if (tmpLightWorld.current.lengthSq() > 1e-8) {
            tmpLightWorld.current.normalize();
            tmpViewRot.current.setFromMatrix4(state.camera.matrixWorldInverse);
            tmpLightView.current
              .copy(tmpLightWorld.current)
              .applyMatrix3(tmpViewRot.current)
              .normalize();
            mats.updateLightDir(tmpLightView.current);
          }
        }
      }

      if (isPlaying) {
        if (mainRingRef.current) mainRingRef.current.rotation.y += dt * 0.85;
        if (upperRingRef.current) upperRingRef.current.rotation.y -= dt * 1.3;
        if (outerRingRef.current) outerRingRef.current.rotation.y -= dt * 0.42;
        if (gyroRingRef.current) {
          gyroRingRef.current.rotation.y += dt * 0.7;
          gyroRingRef.current.rotation.x += dt * 0.38;
        }
      }

      strobeTimeRef.current += dt;
      mats.strobeMat.opacity =
        0.25 + 0.75 * Math.pow(0.5 + 0.5 * Math.sin(strobeTimeRef.current * 4.2), 4.0);
    }, 2);

    return (
      <group ref={containerRef} rotation={[0, nodeYaw, ORBIT_TILT_RAD]}>
        <lineSegments geometry={orbitGeo} material={mats.orbitLineMat} raycast={() => null} />
        <group
          ref={stationGroupRef}
          position={[Math.cos(initialPhase) * stationOrbitR, 0, Math.sin(initialPhase) * stationOrbitR]}
          scale={stationScale}
        >
          {claimInfo.customStation ? (
            <LiveStationAssembly3D
              spec={claimInfo.customStation}
              empireColor={empireColor}
              isPlaying={isPlaying}
              scale={1.35}
            />
          ) : (
            <StationGeometryBody
              designation={designation}
              profile={profile}
              mats={mats}
              mainRingRef={mainRingRef}
              upperRingRef={upperRingRef}
              outerRingRef={outerRingRef}
              gyroRingRef={gyroRingRef}
            />
          )}
          {(onHover || onClick || onDoubleClick) && (
            <mesh
              geometry={STATION_PICK_GEO}
              onPointerOver={(e) => {
                e.stopPropagation();
                onHover?.();
              }}
              onPointerOut={() => onHoverEnd?.()}
              onClick={(e) => {
                if (e.delta > 4) return;
                e.stopPropagation();
                onClick?.();
              }}
              onDoubleClick={(e) => {
                e.stopPropagation();
                onDoubleClick?.();
              }}
            >
              <meshBasicMaterial transparent opacity={0} colorWrite={false} depthWrite={false} />
            </mesh>
          )}
        </group>
      </group>
    );
  }
);
