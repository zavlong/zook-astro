/**
 * Zook Astro — High-Fidelity Star-Lit 3D Fleet Ship Renderer for SystemScene3D
 *
 * Uses the exact same WebGPU TSL material pipeline (`useStationMaterials` ->
 * `createTSLStationMaterialSet`) and real star-direction lighting as `OrbitalStation3D`.
 *
 * - Stationed ships orbit cleanly outside the host planet's atmosphere, rings,
 *   and orbital station (zero clipping into the planet globe).
 * - Transiting ships fly nose-first along arched quadratic Bézier trajectories.
 */

import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { auPointToScene, scenePointToAU, type System3DBlueprint } from '../generation/system3DLayoutGen';
import { sampleOrbitalSpiralStepAU } from '../../../game/sim/fleetTransit';
import type { ContinuousSimFrame } from '../../../sim/continuousFrame';
import { sampleTransitMotion } from '../../../sim/propulsion';
import {
  type CameraRelativeResult,
  type OrreryOriginStore,
  computeCameraRelativeF64,
} from './orreryFloatingOrigin';
import { type OrreryFrameBounds, recordLocalBodyDist } from './orreryRenderPasses';
import { SHIP_PICK_GEO } from './shipGeometries';
import { ShipGeometryBody } from './ShipGeometryBody';
import { deriveStationVisualProfile, type StationVisualProfile } from './stationArchitectureProfile';
import { useStationMaterials } from './stationMaterials';
import {
  type FleetOverlayDomRefs,
  projectFleetIconToDom,
  projectRouteEtaToDom,
} from './SystemFleetIconsOverlay';
import type { HoveredSystemBody, System3DShipMarker, System3DSpaceCoord } from './systemSceneShared';

function resolvePointWorld(
  bodyKey: string | null | undefined,
  spaceAU: System3DSpaceCoord | null | undefined,
  originStore: OrreryOriginStore,
  blueprint: System3DBlueprint
): { x: number; y: number; z: number } | null {
  if (bodyKey) {
    return originStore.getBodyWorldPos(bodyKey) ?? null;
  }
  if (spaceAU) {
    const starW = originStore.getBodyWorldPos('s:0') ?? { x: 0, y: 0, z: 0 };
    const [sx, sz] = auPointToScene(spaceAU.xAU, spaceAU.zAU, blueprint);
    return { x: starW.x + sx, y: starW.y, z: starW.z + sz };
  }
  return null;
}

export interface SystemShips3DProps {
  ships: readonly System3DShipMarker[];
  blueprint: System3DBlueprint;
  originStore: OrreryOriginStore;
  frameBoundsRef: React.MutableRefObject<OrreryFrameBounds>;
  fleetDomRefs?: React.MutableRefObject<FleetOverlayDomRefs>;
  simTimeRef?: React.MutableRefObject<number>;
  continuousFrameRef?: React.MutableRefObject<ContinuousSimFrame>;
  onHoverBody: (body: HoveredSystemBody | null) => void;
  onSelectShip?: (shipId: string) => void;
  onDoubleClickShip?: (shipId: string) => void;
}

interface HostGeomInfo {
  radius: number;
  hasRings: boolean;
  ringOuter: number;
}

const ARC_SAMPLES = 32;
const ORBIT_TILT_RAD = 0.22;

function getShipProfile(ship: System3DShipMarker): StationVisualProfile {
  const isAdvanced = ship.isFtl || ship.shipClassId === 'frigate' || ship.shipClassId === 'colony_ark';
  return deriveStationVisualProfile({
    designation: ship.isFtl ? 'Capital' : ship.shipClassId === 'colony_ark' ? 'Industrial Hub' : 'Colony',
    techTier: ship.isFtl ? 5 : isAdvanced ? 3 : 2,
  });
}

function getClassScaleFactor(shipClassId: string): number {
  switch (shipClassId) {
    case 'probe':
    case 'lander':
      return 0.095;
    case 'shuttle':
      return 0.115;
    case 'freighter':
    case 'corvette':
      return 0.145;
    case 'frigate':
    case 'colony_ark':
      return 0.185;
    case 'ftl_vessel':
      return 0.22;
    default:
      return 0.12;
  }
}

const SHIP_PICK_MAT = new THREE.MeshBasicMaterial({
  transparent: true,
  opacity: 0,
  depthWrite: false,
  colorWrite: false,
});

const SELECT_RING_GEO = new THREE.RingGeometry(1.65, 2.05, 32);

const ShipNode3D: React.FC<{
  ship: System3DShipMarker;
  blueprint: System3DBlueprint;
  hostGeom: HostGeomInfo;
  originStore: OrreryOriginStore;
  frameBoundsRef: React.MutableRefObject<OrreryFrameBounds>;
  fleetDomRefs?: React.MutableRefObject<FleetOverlayDomRefs>;
  simTimeRef?: React.MutableRefObject<number>;
  continuousFrameRef?: React.MutableRefObject<ContinuousSimFrame>;
  onHoverBody: (body: HoveredSystemBody | null) => void;
  onSelectShip?: (shipId: string) => void;
  onDoubleClickShip?: (shipId: string) => void;
}> = ({ ship, blueprint, hostGeom, originStore, frameBoundsRef, fleetDomRefs, simTimeRef, continuousFrameRef, onHoverBody, onSelectShip, onDoubleClickShip }) => {
  const groupRef = useRef<THREE.Group | null>(null);
  const ringARef = useRef<THREE.Group | null>(null);
  const ringBRef = useRef<THREE.Group | null>(null);
  const plumeGroupRef = useRef<THREE.Group | null>(null);
  const selRingRef = useRef<THREE.Mesh | null>(null);

  const tmpOriginRel = useRef<CameraRelativeResult>({ dx: 0, dy: 0, dz: 0, distance: 0 });
  const tmpTargetRel = useRef<CameraRelativeResult>({ dx: 0, dy: 0, dz: 0, distance: 0 });
  const tmpLightWorld = useRef(new THREE.Vector3());
  const tmpLightView = useRef(new THREE.Vector3());
  const tmpViewRot = useRef(new THREE.Matrix3());
  const p0 = useRef(new THREE.Vector3());
  const p1 = useRef(new THREE.Vector3());
  const p2 = useRef(new THREE.Vector3());
  const pos = useRef(new THREE.Vector3());
  const nextPos = useRef(new THREE.Vector3());
  const tangent = useRef(new THREE.Vector3());

  const profile = useMemo(() => getShipProfile(ship), [ship.isFtl, ship.shipClassId]);
  const mats = useStationMaterials(ship.colorHex, ship.isFtl, profile);

  const arcLine = useMemo(() => {
    const geo = new THREE.BufferGeometry();
    const positions = new Float32Array((ARC_SAMPLES + 1) * 3);
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    return new THREE.Line(geo, mats.orbitLineMat);
  }, [mats.orbitLineMat]);

  const queuedArcMat = useMemo(
    () =>
      new THREE.LineBasicMaterial({
        color: '#f5b84c',
        transparent: true,
        opacity: 0.92,
      }),
    []
  );

  // Use LineSegments of alternating dash pairs (LineDashedMaterial crashes r174 WebGPU).
  // Supports up to 6 chained legs (active queued leg + 5 Shift+Right-click waypoints).
  const MAX_CHAIN_LEGS = 6;
  const queuedArcLine = useMemo(() => {
    const geo = new THREE.BufferGeometry();
    const positions = new Float32Array(MAX_CHAIN_LEGS * ARC_SAMPLES * 2 * 3);
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    return new THREE.LineSegments(geo, queuedArcMat);
  }, [queuedArcMat]);

  const selRingMat = useMemo(
    () =>
      new THREE.MeshBasicMaterial({
        color: '#f5b84c',
        transparent: true,
        opacity: 0.85,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    []
  );

  useEffect(() => {
    return () => {
      arcLine.geometry.dispose();
      queuedArcLine.geometry.dispose();
      queuedArcMat.dispose();
      selRingMat.dispose();
    };
  }, [arcLine, queuedArcLine, queuedArcMat, selRingMat]);

  // Clear orbital parking radius strictly outside host planet atmosphere, rings & station
  const shipOrbitR = useMemo(() => {
    return hostGeom.hasRings
      ? Math.max(hostGeom.radius * 2.25, hostGeom.ringOuter * 1.32)
      : hostGeom.radius * 2.15;
  }, [hostGeom]);

  const closeScale = hostGeom.radius * getClassScaleFactor(ship.shipClassId);

  // Update position & real star-direction TSL lighting in priority 2
  useFrame(({ camera, clock, size }, delta) => {
    const grp = groupRef.current;
    if (!grp) return;
    const dt = Math.min(delta, 0.05);

    const originW = resolvePointWorld(ship.originBodyKey, ship.originSpaceAU, originStore, blueprint);
    if (!originW) {
      grp.visible = false;
      arcLine.visible = false;
      queuedArcLine.visible = false;
      if (fleetDomRefs) projectRouteEtaToDom(fleetDomRefs.current, ship.id, null, camera, size, false);
      return;
    }

    const camW = originStore.cameraWorldPos;
    const oRel = computeCameraRelativeF64(originW, camW, tmpOriginRel.current);

    let shipWorldX = originW.x;
    let shipWorldY = originW.y;
    let shipWorldZ = originW.z;
    let etaMidRel: THREE.Vector3 | null = null;
    const inTransit = Boolean(ship.targetBodyKey || ship.targetSpaceAU);
    const liveShip = continuousFrameRef?.current?.ships.get(ship.id);

    if (inTransit) {
      const targetAUOverride =
        !ship.targetBodyKey &&
        liveShip &&
        liveShip.targetSpaceXAU !== undefined &&
        liveShip.targetSpaceZAU !== undefined
          ? { xAU: liveShip.targetSpaceXAU, zAU: liveShip.targetSpaceZAU }
          : ship.targetSpaceAU;
      const targetW = resolvePointWorld(ship.targetBodyKey, targetAUOverride, originStore, blueprint);
      if (targetW) {
        const starWLocal = originStore.getBodyWorldPos('s:0') ?? { x: 0, y: 0, z: 0 };
        const tRel = computeCameraRelativeF64(targetW, camW, tmpTargetRel.current);
        const attr = arcLine.geometry.getAttribute('position') as THREE.BufferAttribute;
        let shipRelX: number;
        let shipRelY: number;
        let shipRelZ: number;
        let flippedNow = false;

        if (liveShip && liveShip.inTransit) {
          // Zero-rebuild fast path: consume pre-evaluated continuous ship state directly from ref.
          if (plumeGroupRef.current) {
            plumeGroupRef.current.visible = liveShip.plumeOn;
          }
          flippedNow = liveShip.flipped;

          const [lsx, lsz] = auPointToScene(liveShip.xAU, liveShip.zAU, blueprint);
          shipWorldX = starWLocal.x + lsx;
          shipWorldY = starWLocal.y;
          shipWorldZ = starWLocal.z + lsz;
          shipRelX = shipWorldX - camW.x;
          shipRelY = shipWorldY - camW.y;
          shipRelZ = shipWorldZ - camW.z;

          // Smooth polar orbital spiral arc from live ship AU -> live target AU
          const targetAU = scenePointToAU(targetW.x - starWLocal.x, targetW.z - starWLocal.z, blueprint);
          const r0 = Math.hypot(liveShip.xAU, liveShip.zAU);
          const r1 = Math.hypot(targetAU.xAU, targetAU.zAU);
          const a0 = Math.atan2(liveShip.zAU, liveShip.xAU);
          const a1 = Math.atan2(targetAU.zAU, targetAU.xAU);
          const dAng = Math.atan2(Math.sin(a1 - a0), Math.cos(a1 - a0));
          for (let i = 0; i <= ARC_SAMPLES; i++) {
            const u = i / ARC_SAMPLES;
            const ri = r0 + (r1 - r0) * u;
            const ai = a0 + dAng * u;
            const [px, pz] = auPointToScene(Math.cos(ai) * ri, Math.sin(ai) * ri, blueprint);
            const py = shipRelY + (tRel.dy - shipRelY) * u;
            attr.setXYZ(i, starWLocal.x + px - camW.x, py, starWLocal.z + pz - camW.z);
          }
          attr.needsUpdate = true;
          arcLine.visible = true;

          const [tx, tz] = auPointToScene(liveShip.xAU + liveShip.vxAU, liveShip.zAU + liveShip.vzAU, blueprint);
          tangent.current.set(tx - lsx, 0, tz - lsz);

          const midI = Math.floor(ARC_SAMPLES / 2);
          etaMidRel = new THREE.Vector3(attr.getX(midI), attr.getY(midI), attr.getZ(midI));
        } else {
          const rawU = Math.max(0, Math.min(1, ship.tickProgress ?? 0));
          const tp = ship.transitProfile;
          const sampleU = ship.multiMonthTransit ? (ship.tripProgressFrac ?? rawU) : rawU;
          const motion = tp
            ? sampleTransitMotion(tp.profile, sampleU, tp.distanceM, tp.accelMs2, tp.brakeAccelMs2)
            : null;
          // Multi-month trips cruise linearly across each month so RTwP never stutters stop-start
          const uStep = ship.multiMonthTransit ? rawU : (motion ? motion.progressFrac : rawU);
          flippedNow = Boolean(motion?.flipped);
          if (plumeGroupRef.current) {
            plumeGroupRef.current.visible = motion ? motion.plumeOn : true;
          }

          if (ship.originSpaceAU && ship.nextPropSpaceAU) {
            const stepFrac = ship.stepMonthFrac ?? 1;
            const mStar = ship.starMassSolar ?? 1;
            const liveAU = sampleOrbitalSpiralStepAU(
              ship.originSpaceAU,
              ship.nextPropSpaceAU,
              uStep,
              stepFrac,
              mStar
            );
            const [lsx, lsz] = auPointToScene(liveAU.xAU, liveAU.zAU, blueprint);
            shipWorldX = starWLocal.x + lsx;
            shipWorldY = starWLocal.y;
            shipWorldZ = starWLocal.z + lsz;
            shipRelX = shipWorldX - camW.x;
            shipRelY = shipWorldY - camW.y;
            shipRelZ = shipWorldZ - camW.z;

            // Smooth polar orbital spiral arc from live ship AU -> live target AU
            const targetAU = scenePointToAU(targetW.x - starWLocal.x, targetW.z - starWLocal.z, blueprint);
            const r0 = Math.hypot(liveAU.xAU, liveAU.zAU);
            const r1 = Math.hypot(targetAU.xAU, targetAU.zAU);
            const a0 = Math.atan2(liveAU.zAU, liveAU.xAU);
            const a1 = Math.atan2(targetAU.zAU, targetAU.xAU);
            const dAng = Math.atan2(Math.sin(a1 - a0), Math.cos(a1 - a0));
            for (let i = 0; i <= ARC_SAMPLES; i++) {
              const u = i / ARC_SAMPLES;
              const ri = r0 + (r1 - r0) * u;
              const ai = a0 + dAng * u;
              const [px, pz] = auPointToScene(Math.cos(ai) * ri, Math.sin(ai) * ri, blueprint);
              const py = shipRelY + (tRel.dy - shipRelY) * u;
              attr.setXYZ(i, starWLocal.x + px - camW.x, py, starWLocal.z + pz - camW.z);
            }
            attr.needsUpdate = true;
            arcLine.visible = true;

            // Exact instantaneous orbital-spiral heading via finite difference
            const uA = uStep <= 0.97 ? uStep : Math.max(0, uStep - 0.02);
            const uB = uStep <= 0.97 ? Math.min(1, uStep + 0.02) : uStep;
            const pA = sampleOrbitalSpiralStepAU(ship.originSpaceAU, ship.nextPropSpaceAU, uA, stepFrac, mStar);
            const pB = sampleOrbitalSpiralStepAU(ship.originSpaceAU, ship.nextPropSpaceAU, uB, stepFrac, mStar);
            const [ax, az] = auPointToScene(pA.xAU, pA.zAU, blueprint);
            const [bx, bz] = auPointToScene(pB.xAU, pB.zAU, blueprint);
            tangent.current.set(bx - ax, 0, bz - az);

            const midI = Math.floor(ARC_SAMPLES / 2);
            etaMidRel = new THREE.Vector3(attr.getX(midI), attr.getY(midI), attr.getZ(midI));
          } else {
            const stepW = resolvePointWorld(null, ship.nextStepSpaceAU, originStore, blueprint) ?? targetW;
            const sRel = computeCameraRelativeF64(stepW, camW, tmpOriginRel.current);
            shipRelX = oRel.dx + (sRel.dx - oRel.dx) * uStep;
            shipRelY = oRel.dy + (sRel.dy - oRel.dy) * uStep;
            shipRelZ = oRel.dz + (sRel.dz - oRel.dz) * uStep;
            shipWorldX = originW.x + (stepW.x - originW.x) * uStep;
            shipWorldY = originW.y + (stepW.y - originW.y) * uStep;
            shipWorldZ = originW.z + (stepW.z - originW.z) * uStep;

            p0.current.set(shipRelX, shipRelY, shipRelZ);
            p2.current.set(tRel.dx, tRel.dy, tRel.dz);
            const span = p0.current.distanceTo(p2.current);
            p1.current.addVectors(p0.current, p2.current).multiplyScalar(0.5);
            p1.current.y += Math.max(0.4, span * 0.14);

            for (let i = 0; i <= ARC_SAMPLES; i++) {
              const u = i / ARC_SAMPLES;
              const inv = 1 - u;
              attr.setXYZ(
                i,
                inv * inv * p0.current.x + 2 * inv * u * p1.current.x + u * u * p2.current.x,
                inv * inv * p0.current.y + 2 * inv * u * p1.current.y + u * u * p2.current.y,
                inv * inv * p0.current.z + 2 * inv * u * p1.current.z + u * u * p2.current.z
              );
            }
            attr.needsUpdate = true;
            arcLine.visible = true;

            const tNext = 0.05;
            const invN = 1 - tNext;
            nextPos.current.set(
              invN * invN * p0.current.x + 2 * invN * tNext * p1.current.x + tNext * tNext * p2.current.x,
              invN * invN * p0.current.y + 2 * invN * tNext * p1.current.y + tNext * tNext * p2.current.y,
              invN * invN * p0.current.z + 2 * invN * tNext * p1.current.z + tNext * tNext * p2.current.z
            );
            tangent.current.set(nextPos.current.x - shipRelX, nextPos.current.y - shipRelY, nextPos.current.z - shipRelZ);
            etaMidRel = new THREE.Vector3(
              0.25 * p0.current.x + 0.5 * p1.current.x + 0.25 * p2.current.x,
              0.25 * p0.current.y + 0.5 * p1.current.y + 0.25 * p2.current.y,
              0.25 * p0.current.z + 0.5 * p1.current.z + 0.25 * p2.current.z
            );
          }
        }

        grp.position.set(shipRelX, shipRelY, shipRelZ);
        if (tangent.current.lengthSq() > 1e-8) {
          if (flippedNow) {
            nextPos.current.copy(grp.position).sub(tangent.current);
          } else {
            nextPos.current.copy(grp.position).add(tangent.current);
          }
          grp.lookAt(nextPos.current);
        }
      } else {
        arcLine.visible = false;
        grp.position.set(oRel.dx, oRel.dy, oRel.dz);
      }
    } else if (!ship.originBodyKey) {
      // Staged in open space: orient nose strictly along prograde Keplerian orbital tangent
      arcLine.visible = false;
      if (plumeGroupRef.current) plumeGroupRef.current.visible = false;
      if (liveShip) {
        const starWLocal = originStore.getBodyWorldPos('s:0') ?? { x: 0, y: 0, z: 0 };
        const [lsx, lsz] = auPointToScene(liveShip.xAU, liveShip.zAU, blueprint);
        shipWorldX = starWLocal.x + lsx;
        shipWorldY = starWLocal.y;
        shipWorldZ = starWLocal.z + lsz;
        grp.position.set(shipWorldX - camW.x, shipWorldY - camW.y, shipWorldZ - camW.z);
        const [tx, tz] = auPointToScene(liveShip.xAU + liveShip.vxAU, liveShip.zAU + liveShip.vzAU, blueprint);
        nextPos.current.set(grp.position.x + (tx - lsx), grp.position.y, grp.position.z + (tz - lsz));
        grp.lookAt(nextPos.current);
      } else {
        grp.position.set(oRel.dx, oRel.dy, oRel.dz);
        const sx = ship.originSpaceAU?.xAU ?? 1;
        const sz = ship.originSpaceAU?.zAU ?? 0;
        const sr = Math.hypot(sx, sz);
        if (sr > 1e-6) {
          nextPos.current.set(oRel.dx - sz / sr, oRel.dy, oRel.dz + sx / sr);
        } else {
          nextPos.current.set(oRel.dx, oRel.dy, oRel.dz + 1);
        }
        grp.lookAt(nextPos.current);
      }
    } else {
      // Orbiting a host planet: advance continuously with simulation time (frozen when paused in WEGO)
      arcLine.visible = false;
      const slotFrac = ship.slotIndex / Math.max(1, ship.slotCount);
      const simMonths = (simTimeRef?.current ?? 0) * 12;
      const angle = slotFrac * Math.PI * 2 + 1.1 + simMonths * 1.8;
      const ox = Math.cos(angle) * shipOrbitR;
      const oz = Math.sin(angle) * shipOrbitR;
      const oy = Math.sin(angle) * shipOrbitR * Math.sin(ORBIT_TILT_RAD) * (ship.slotIndex % 2 === 0 ? 1 : -1);
      grp.position.set(oRel.dx + ox, oRel.dy + oy, oRel.dz + oz);
      nextPos.current.set(
        grp.position.x - Math.sin(angle),
        grp.position.y + Math.cos(angle) * Math.sin(ORBIT_TILT_RAD) * (ship.slotIndex % 2 === 0 ? 1 : -1),
        grp.position.z + Math.cos(angle)
      );
      grp.lookAt(nextPos.current);
      shipWorldX = originW.x + ox;
      shipWorldY = originW.y + oy;
      shipWorldZ = originW.z + oz;
    }

    // Dashed trajectory chain for queued orders & Shift+Right-click waypoints (bodies + open space)
    const legTargets: Array<{ fromPos: THREE.Vector3; toW: { x: number; y: number; z: number } }> = [];
    const extraWps = ship.waypointRefs ?? [];
    let prevLegStart: THREE.Vector3 | null = null;
    if (!inTransit && (ship.queuedTargetBodyKey || ship.queuedTargetSpaceAU)) {
      const firstW = resolvePointWorld(ship.queuedTargetBodyKey, ship.queuedTargetSpaceAU, originStore, blueprint);
      if (firstW) {
        legTargets.push({ fromPos: grp.position.clone(), toW: firstW });
        const fRel = computeCameraRelativeF64(firstW, camW, tmpTargetRel.current);
        prevLegStart = new THREE.Vector3(fRel.dx, fRel.dy, fRel.dz);
      }
    } else if (inTransit) {
      const destW = resolvePointWorld(ship.targetBodyKey, ship.targetSpaceAU, originStore, blueprint);
      if (destW) {
        const dRel = computeCameraRelativeF64(destW, camW, tmpTargetRel.current);
        prevLegStart = new THREE.Vector3(dRel.dx, dRel.dy, dRel.dz);
      }
    }
    if (prevLegStart && extraWps.length > 0) {
      for (const wp of extraWps) {
        if (legTargets.length >= MAX_CHAIN_LEGS) break;
        const wpW = resolvePointWorld(wp.bodyKey, wp.spaceAU, originStore, blueprint);
        if (!wpW) continue;
        legTargets.push({ fromPos: prevLegStart, toW: wpW });
        const wpRel = computeCameraRelativeF64(wpW, camW, tmpTargetRel.current);
        prevLegStart = new THREE.Vector3(wpRel.dx, wpRel.dy, wpRel.dz);
      }
    }

    if (legTargets.length > 0) {
      const qAttr = queuedArcLine.geometry.getAttribute('position') as THREE.BufferAttribute;
      const evalBez = (u: number, out: THREE.Vector3) => {
        const inv = 1 - u;
        out.set(
          inv * inv * p0.current.x + 2 * inv * u * p1.current.x + u * u * p2.current.x,
          inv * inv * p0.current.y + 2 * inv * u * p1.current.y + u * u * p2.current.y,
          inv * inv * p0.current.z + 2 * inv * u * p1.current.z + u * u * p2.current.z
        );
      };
      let vertIdx = 0;
      const aPt = pos.current;
      const bPt = nextPos.current;
      for (let li = 0; li < legTargets.length; li++) {
        const leg = legTargets[li];
        const tRel = computeCameraRelativeF64(leg.toW, camW, tmpTargetRel.current);
        p0.current.copy(leg.fromPos);
        p2.current.set(tRel.dx, tRel.dy, tRel.dz);
        const span = p0.current.distanceTo(p2.current);
        p1.current.addVectors(p0.current, p2.current).multiplyScalar(0.5);
        p1.current.y += Math.max(0.8, span * 0.18);
        if (!etaMidRel && li === 0) {
          etaMidRel = new THREE.Vector3();
          evalBez(0.5, etaMidRel);
        }
        for (let i = 0; i < ARC_SAMPLES; i += 2) {
          const u0 = i / ARC_SAMPLES;
          const u1 = Math.min(1, (i + 1.15) / ARC_SAMPLES);
          evalBez(u0, aPt);
          evalBez(u1, bPt);
          qAttr.setXYZ(vertIdx++, aPt.x, aPt.y, aPt.z);
          qAttr.setXYZ(vertIdx++, bPt.x, bPt.y, bPt.z);
        }
      }
      qAttr.needsUpdate = true;
      queuedArcLine.geometry.setDrawRange(0, vertIdx);
      queuedArcLine.visible = vertIdx > 0;
    } else {
      queuedArcLine.visible = false;
    }

    // Proportional close-up scale matching OrbitalStation3D, with subtle far-zoom floor
    const camDist = grp.position.distanceTo(camera.position);
    const scale = Math.max(closeScale, Math.min(closeScale * 2.8, camDist * 0.0055));
    grp.scale.setScalar(scale);
    grp.visible = true;

    if (selRingRef.current) {
      selRingRef.current.visible = Boolean(ship.isSelected);
      if (ship.isSelected) {
        selRingRef.current.lookAt(camera.position);
        const sPulse = 1.0 + Math.sin(clock.elapsedTime * 5.0) * 0.1;
        selRingRef.current.scale.setScalar(sPulse);
        selRingMat.opacity = 0.55 + Math.sin(clock.elapsedTime * 5.0) * 0.3;
      }
    }

    if (fleetDomRefs) {
      projectFleetIconToDom(
        fleetDomRefs.current,
        ship.id,
        grp.position,
        camera,
        size,
        ship.slotIndex,
        ship.slotCount,
        inTransit || !ship.originBodyKey
      );
      projectRouteEtaToDom(
        fleetDomRefs.current,
        ship.id,
        etaMidRel,
        camera,
        size,
        Boolean(ship.routeEtaLabel && etaMidRel)
      );
    }

    // Real star-direction TSL lighting matching OrbitalStation3D
    const starW = originStore.getBodyWorldPos('s:0');
    if (starW) {
      tmpLightWorld.current
        .set(starW.x - shipWorldX, starW.y - shipWorldY, starW.z - shipWorldZ)
        .normalize();
    } else {
      tmpLightWorld.current.set(0.65, 0.35, 0.65).normalize();
    }
    tmpViewRot.current.setFromMatrix4(camera.matrixWorldInverse);
    tmpLightView.current.copy(tmpLightWorld.current).applyMatrix3(tmpViewRot.current).normalize();
    mats.updateLightDir(tmpLightView.current);

    // Subtle animations: blinking nav strobes, Colony Ark centrifuges, FTL coils
    const pulse = 0.38 + 0.62 * Math.max(0, Math.sin(clock.elapsedTime * 3.8 + ship.slotIndex * 1.9));
    mats.strobeMat.opacity = pulse;
    if (ringARef.current) ringARef.current.rotation.z += dt * (ship.isFtl ? 0.55 : 0.35);
    if (ringBRef.current) ringBRef.current.rotation.z -= dt * (ship.isFtl ? 0.85 : 0.48);

    recordLocalBodyDist(frameBoundsRef.current, camDist, scale * 2.6);
  }, 2);

  const hoverPayload: HoveredSystemBody = useMemo(
    () => ({
      kind: 'ship',
      name: ship.name,
      sublabel: `${ship.factionShortName} · ${ship.shipClass}`,
      colorHex: ship.colorHex,
      badges: [
        ship.isFtl ? 'FTL Deep-Space' : ship.targetBodyKey ? 'In Transit' : 'In Orbit',
        `Hull ${Math.round(ship.hullPct)}%`,
      ],
    }),
    [ship]
  );

  return (
    <>
      <primitive object={arcLine} />
      <primitive object={queuedArcLine} />
      <group ref={groupRef} renderOrder={7}>
        <ShipGeometryBody
          shipClassId={ship.shipClassId}
          mats={mats}
          inTransit={Boolean(ship.targetBodyKey)}
          ringARef={ringARef}
          ringBRef={ringBRef}
          plumeGroupRef={plumeGroupRef}
        />
        <mesh
          ref={selRingRef}
          geometry={SELECT_RING_GEO}
          material={selRingMat}
          visible={false}
          raycast={() => null}
        />
        <mesh
          geometry={SHIP_PICK_GEO}
          material={SHIP_PICK_MAT}
          onPointerOver={(e) => {
            e.stopPropagation();
            onHoverBody(hoverPayload);
          }}
          onPointerOut={() => onHoverBody(null)}
          onClick={(e) => {
            e.stopPropagation();
            onSelectShip?.(ship.id);
          }}
          onDoubleClick={(e) => {
            e.stopPropagation();
            onDoubleClickShip?.(ship.id);
          }}
        />
      </group>
    </>
  );
};

export const SystemShips3D: React.FC<SystemShips3DProps> = ({
  ships,
  blueprint,
  originStore,
  frameBoundsRef,
  fleetDomRefs,
  simTimeRef,
  continuousFrameRef,
  onHoverBody,
  onSelectShip,
  onDoubleClickShip,
}) => {
  const bodyGeomMap = useMemo(() => {
    const map = new Map<string, HostGeomInfo>();
    for (const z of blueprint.zones) {
      for (const p of z.planets) {
        map.set(`p:${p.zoneIdx}:${p.bodyIdx}`, {
          radius: p.visualRadius,
          hasRings: p.hasRings,
          ringOuter: p.ringOuterRadius,
        });
        for (const m of p.moons) {
          map.set(`m:${m.zoneIdx}:${m.bodyIdx}:${m.moonIdx}`, {
            radius: m.visualRadius,
            hasRings: false,
            ringOuter: 0,
          });
        }
      }
    }
    return map;
  }, [blueprint]);

  const fallbackGeom: HostGeomInfo = { radius: 0.45, hasRings: false, ringOuter: 0 };

  return (
    <group name="system-ships-3d">
      {ships.map((ship) => (
        <ShipNode3D
          key={ship.id}
          ship={ship}
          blueprint={blueprint}
          hostGeom={(ship.originBodyKey ? bodyGeomMap.get(ship.originBodyKey) : undefined) ?? fallbackGeom}
          originStore={originStore}
          frameBoundsRef={frameBoundsRef}
          fleetDomRefs={fleetDomRefs}
          simTimeRef={simTimeRef}
          continuousFrameRef={continuousFrameRef}
          onHoverBody={onHoverBody}
          onSelectShip={onSelectShip}
          onDoubleClickShip={onDoubleClickShip}
        />
      ))}
    </group>
  );
};
