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
import { auPoint3DToScene, auPointToScene, scenePointToAU, type System3DBlueprint } from '../generation/system3DLayoutGen';
import { formatDistanceAU, formatSpeedAU, sampleOrbitalSpiralStepAU } from '../../../game/sim/fleetTransit';
import type { ContinuousSimFrame } from '../../../sim/continuousFrame';
import { sampleInterceptTrajectory } from '../../../sim/interceptTrajectory';
import { advanceDummyPlanetCoord, sampleTransitMotion } from '../../../sim/propulsion';
import {
  ORBIT_CYLINDER_OPACITY,
  createGhostPlanetRig,
  createOrbitArcCylinderGeometry,
  createOrbitCylinderMaterial,
  evaluatePlanetInterceptScenePos,
  findPlanetSpecByKey,
  updateOrbitArcCylinderGeometry,
} from './ghostInterceptVisuals';
import { type FleetIconStatus, getFleetIconTexture } from './fleetIconTexture';
import {
  type CameraRelativeResult,
  type OrreryOriginStore,
  computeCameraRelativeF64,
} from './orreryFloatingOrigin';
import { type OrreryFrameBounds, recordLocalBodyDist } from './orreryRenderPasses';
import { LiveShipAssembly3D } from '../../../game/ui/designer/LiveCraft3D';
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
const ICON_BILLBOARD_GEO = new THREE.PlaneGeometry(1, 1);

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
  const iconMeshRef = useRef<THREE.Mesh | null>(null);
  const iconHoveredRef = useRef<boolean>(false);
  const ringARef = useRef<THREE.Group | null>(null);
  const ringBRef = useRef<THREE.Group | null>(null);
  const plumeGroupRef = useRef<THREE.Group | null>(null);
  const selRingRef = useRef<THREE.Mesh | null>(null);

  const tmpOriginRel = useRef<CameraRelativeResult>({ dx: 0, dy: 0, dz: 0, distance: 0 });
  const tmpTargetRel = useRef<CameraRelativeResult>({ dx: 0, dy: 0, dz: 0, distance: 0 });
  const hostRelPosRef = useRef<THREE.Vector3>(new THREE.Vector3());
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

  const iconStatus: FleetIconStatus = ship.transitTargetName
    ? 'transit'
    : ship.queuedTargetName
      ? 'queued'
      : 'idle';

  const iconMat = useMemo(
    () =>
      new THREE.MeshBasicMaterial({
        map: getFleetIconTexture(
          ship.shipClassId,
          ship.colorHex,
          Boolean(ship.isSelected),
          iconStatus
        ),
        transparent: true,
        depthWrite: false,
        depthTest: false,
      }),
    [ship.shipClassId, ship.colorHex, ship.isSelected, iconStatus]
  );

  useEffect(() => {
    return () => {
      iconMat.dispose();
      if (iconHoveredRef.current && typeof document !== 'undefined') {
        iconHoveredRef.current = false;
        document.body.style.cursor = '';
      }
    };
  }, [iconMat]);

  // WebGPU-safe dashed LineSegments (LineDashedMaterial crashes r174 WebGPU).
  const predictedMat = useMemo(
    () =>
      new THREE.LineBasicMaterial({
        color: ship.colorHex,
        transparent: true,
        opacity: ship.isSelected ? 0.9 : 0.62,
      }),
    [ship.colorHex, ship.isSelected]
  );

  const predictedLine = useMemo(() => {
    const geo = new THREE.BufferGeometry();
    const positions = new Float32Array(ARC_SAMPLES * 2 * 3);
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    return new THREE.LineSegments(geo, predictedMat);
  }, [predictedMat]);

  const MAX_TRAIL_DASHES = 96;
  const pastTrailMat = useMemo(
    () =>
      new THREE.LineBasicMaterial({
        color: '#7fb4e8',
        transparent: true,
        opacity: ship.isSelected ? 0.78 : 0.44,
      }),
    [ship.isSelected]
  );

  const pastTrailLine = useMemo(() => {
    const geo = new THREE.BufferGeometry();
    const positions = new Float32Array(MAX_TRAIL_DASHES * 2 * 3);
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    return new THREE.LineSegments(geo, pastTrailMat);
  }, [pastTrailMat]);

  const queuedArcMat = useMemo(
    () =>
      new THREE.LineBasicMaterial({
        color: '#f5b84c',
        transparent: true,
        opacity: 0.92,
      }),
    []
  );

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

  const ghostRig = useMemo(() => createGhostPlanetRig(), []);
  const orbitCylMat = useMemo(() => createOrbitCylinderMaterial(), []);
  const orbitCylGeo = useMemo(() => createOrbitArcCylinderGeometry(), []);
  const orbitCylMesh = useMemo(() => {
    const mesh = new THREE.Mesh(orbitCylGeo, orbitCylMat);
    mesh.visible = false;
    mesh.renderOrder = 6;
    mesh.frustumCulled = false;
    mesh.raycast = () => null;
    return mesh;
  }, [orbitCylGeo, orbitCylMat]);

  const targetPlanetSpec = useMemo(
    () => findPlanetSpecByKey(blueprint, ship.targetBodyKey),
    [blueprint, ship.targetBodyKey]
  );

  const queuedPlanetSpec = useMemo(
    () => findPlanetSpecByKey(blueprint, ship.queuedTargetBodyKey),
    [blueprint, ship.queuedTargetBodyKey]
  );

  useEffect(() => {
    return () => {
      predictedLine.geometry.dispose();
      predictedMat.dispose();
      pastTrailLine.geometry.dispose();
      pastTrailMat.dispose();
      queuedArcLine.geometry.dispose();
      queuedArcMat.dispose();
      selRingMat.dispose();
      ghostRig.dispose();
      orbitCylMat.dispose();
      orbitCylGeo.dispose();
    };
  }, [
    predictedLine,
    predictedMat,
    pastTrailLine,
    pastTrailMat,
    queuedArcLine,
    queuedArcMat,
    selRingMat,
    ghostRig,
    orbitCylMat,
    orbitCylGeo,
  ]);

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
      if (iconMeshRef.current) iconMeshRef.current.visible = false;
      predictedLine.visible = false;
      pastTrailLine.visible = false;
      queuedArcLine.visible = false;
      ghostRig.group.visible = false;
      orbitCylMesh.visible = false;
      if (fleetDomRefs) projectRouteEtaToDom(fleetDomRefs.current, ship.id, null, camera, size, false);
      return;
    }

    let showGhost = false;
    let showOrbitCyl = false;
    let hasHostRelPos = false;

    const camW = originStore.cameraWorldPos;
    const oRel = computeCameraRelativeF64(originW, camW, tmpOriginRel.current);

    let shipWorldX = originW.x;
    let shipWorldY = originW.y;
    let shipWorldZ = originW.z;
    let shipAUForTrail: { xAU: number; yAU?: number; zAU: number } | null = null;
    let etaMidRel: THREE.Vector3 | null = null;
    const liveShip = continuousFrameRef?.current?.ships.get(ship.id);
    // Trust continuousFrameRef.inTransit over stale React props to prevent 1-frame arrival snap-backs.
    const inTransit =
      continuousFrameRef && liveShip
        ? liveShip.inTransit
        : Boolean(ship.targetBodyKey || ship.targetSpaceAU);
    const starWLocal = originStore.getBodyWorldPos('s:0') ?? { x: 0, y: 0, z: 0 };

    if (inTransit) {
      const targetAUOverride =
        !ship.targetBodyKey &&
        liveShip &&
        liveShip.targetSpaceXAU !== undefined &&
        liveShip.targetSpaceZAU !== undefined
          ? { xAU: liveShip.targetSpaceXAU, zAU: liveShip.targetSpaceZAU }
          : ship.targetSpaceAU;
      const targetW = resolvePointWorld(ship.targetBodyKey, targetAUOverride, originStore, blueprint);
      if (targetW || (liveShip && liveShip.inTransit)) {
        const attr = predictedLine.geometry.getAttribute('position') as THREE.BufferAttribute;
        let shipRelX: number;
        let shipRelY: number;
        let shipRelZ: number;
        let flippedNow = false;
        let predVerts = 0;

        if (liveShip && liveShip.inTransit) {
          // Zero-rebuild fast path: consume pre-evaluated continuous ship state directly from ref.
          if (plumeGroupRef.current) {
            plumeGroupRef.current.visible = liveShip.plumeOn;
          }
          flippedNow = liveShip.flipped;
          shipAUForTrail = { xAU: liveShip.xAU, yAU: liveShip.yAU, zAU: liveShip.zAU };

          const [lsx, lsy, lsz] = auPoint3DToScene(liveShip.xAU, liveShip.yAU, liveShip.zAU, blueprint);
          shipWorldX = starWLocal.x + lsx;
          shipWorldY = starWLocal.y + lsy;
          shipWorldZ = starWLocal.z + lsz;
          shipRelX = shipWorldX - camW.x;
          shipRelY = shipWorldY - camW.y;
          shipRelZ = shipWorldZ - camW.z;

          if (liveShip.interceptArc) {
            // Exact 1:1 match: predicted dashed arc literally samples [uNow .. 1] of the ship's 3D flight curve.
            const arc = liveShip.interceptArc;
            const uNow = liveShip.interceptU ?? 0;
            const remSpan = Math.max(1e-4, 1 - uNow);
            let ghostPos: [number, number, number] | null = null;
            let dxOff = 0;
            let dyOff = 0;
            let dzOff = 0;
            if (targetPlanetSpec) {
              ghostPos = evaluatePlanetInterceptScenePos(targetPlanetSpec, arc.arrivalTimeMonths);
              const [endSX, endSY, endSZ] = auPoint3DToScene(
                arc.p1.xAU,
                arc.p1.yAU ?? 0,
                arc.p1.zAU,
                blueprint
              );
              dxOff = ghostPos[0] - endSX;
              dyOff = ghostPos[1] - endSY;
              dzOff = ghostPos[2] - endSZ;

              const fade = uNow > 0.92 ? Math.max(0, (1 - uNow) / 0.08) : 1.0;
              if (fade > 0.01) {
                ghostRig.group.position.set(
                  starWLocal.x + ghostPos[0] - camW.x,
                  starWLocal.y + ghostPos[1] - camW.y,
                  starWLocal.z + ghostPos[2] - camW.z
                );
                ghostRig.group.rotation.y += 0.006;
                ghostRig.setAppearance(
                  targetPlanetSpec.baseColorHex,
                  targetPlanetSpec.visualRadius,
                  (ship.isSelected ? 1.0 : 0.6) * fade
                );
                showGhost = true;
              }
              if (ship.isSelected && fade > 0.02) {
                const currentTimeMonths = (simTimeRef?.current ?? 0) * 12;
                const hasArc = updateOrbitArcCylinderGeometry(
                  orbitCylGeo,
                  targetPlanetSpec,
                  currentTimeMonths,
                  arc.arrivalTimeMonths,
                  Math.max(0.12, targetPlanetSpec.visualRadius * 1.02)
                );
                if (hasArc) {
                  orbitCylMesh.position.set(
                    starWLocal.x - camW.x,
                    starWLocal.y - camW.y,
                    starWLocal.z - camW.z
                  );
                  orbitCylMat.opacity = ORBIT_CYLINDER_OPACITY * fade;
                  showOrbitCyl = true;
                }
              }
            }
            for (let i = 0; i < ARC_SAMPLES; i++) {
              const f0 = i / ARC_SAMPLES;
              const f1 = Math.min(1, (i + 0.62) / ARC_SAMPLES);
              const u0 = uNow + remSpan * f0;
              const u1 = uNow + remSpan * f1;
              const pA = sampleInterceptTrajectory(arc, u0);
              const pB = sampleInterceptTrajectory(arc, u1);
              const [px0, py0, pz0] = auPoint3DToScene(pA.xAU, pA.yAU, pA.zAU, blueprint);
              const [px1, py1, pz1] = auPoint3DToScene(pB.xAU, pB.yAU, pB.zAU, blueprint);
              attr.setXYZ(
                predVerts++,
                starWLocal.x + px0 + dxOff * f0 - camW.x,
                starWLocal.y + py0 + dyOff * f0 - camW.y,
                starWLocal.z + pz0 + dzOff * f0 - camW.z
              );
              attr.setXYZ(
                predVerts++,
                starWLocal.x + px1 + dxOff * f1 - camW.x,
                starWLocal.y + py1 + dyOff * f1 - camW.y,
                starWLocal.z + pz1 + dzOff * f1 - camW.z
              );
            }
            const midPt = sampleInterceptTrajectory(arc, uNow + remSpan * 0.5);
            const [mx, my, mz] = auPoint3DToScene(midPt.xAU, midPt.yAU, midPt.zAU, blueprint);
            etaMidRel = new THREE.Vector3(
              starWLocal.x + mx + dxOff * 0.5 - camW.x,
              starWLocal.y + my + dyOff * 0.5 - camW.y,
              starWLocal.z + mz + dzOff * 0.5 - camW.z
            );
          } else if (targetW) {
            const tRel = computeCameraRelativeF64(targetW, camW, tmpTargetRel.current);
            // Dashed polar orbital spiral from live ship AU -> live target AU
            const targetAU = scenePointToAU(targetW.x - starWLocal.x, targetW.z - starWLocal.z, blueprint);
            const r0 = Math.hypot(liveShip.xAU, liveShip.zAU);
            const r1 = Math.hypot(targetAU.xAU, targetAU.zAU);
            const a0 = Math.atan2(liveShip.zAU, liveShip.xAU);
            const a1 = Math.atan2(targetAU.zAU, targetAU.xAU);
            const dAng = Math.atan2(Math.sin(a1 - a0), Math.cos(a1 - a0));
            for (let i = 0; i < ARC_SAMPLES; i++) {
              const u0 = i / ARC_SAMPLES;
              const u1 = (i + 0.62) / ARC_SAMPLES;
              const ri0 = r0 + (r1 - r0) * u0;
              const ai0 = a0 + dAng * u0;
              const ri1 = r0 + (r1 - r0) * u1;
              const ai1 = a0 + dAng * u1;
              const [px0, pz0] = auPointToScene(Math.cos(ai0) * ri0, Math.sin(ai0) * ri0, blueprint);
              const [px1, pz1] = auPointToScene(Math.cos(ai1) * ri1, Math.sin(ai1) * ri1, blueprint);
              const py0 = shipRelY + (tRel.dy - shipRelY) * u0;
              const py1 = shipRelY + (tRel.dy - shipRelY) * u1;
              attr.setXYZ(predVerts++, starWLocal.x + px0 - camW.x, py0, starWLocal.z + pz0 - camW.z);
              attr.setXYZ(predVerts++, starWLocal.x + px1 - camW.x, py1, starWLocal.z + pz1 - camW.z);
            }
            const midV = Math.floor(predVerts / 2);
            etaMidRel = new THREE.Vector3(attr.getX(midV), attr.getY(midV), attr.getZ(midV));
          }

          const [tx, ty, tz] = auPoint3DToScene(
            liveShip.xAU + liveShip.vxAU,
            liveShip.yAU + (liveShip.vyAU ?? 0),
            liveShip.zAU + liveShip.vzAU,
            blueprint
          );
          tangent.current.set(tx - lsx, ty - lsy, tz - lsz);
        } else {
          const tRel = computeCameraRelativeF64(targetW!, camW, tmpTargetRel.current);
          const rawU = Math.max(0, Math.min(1, ship.tickProgress ?? 0));
          const tp = ship.transitProfile;
          const sampleU = ship.multiMonthTransit ? (ship.tripProgressFrac ?? rawU) : rawU;
          const motion = tp
            ? sampleTransitMotion(tp.profile, sampleU, tp.distanceM, tp.accelMs2, tp.brakeAccelMs2)
            : null;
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
            shipAUForTrail = liveAU;
            const [lsx, lsz] = auPointToScene(liveAU.xAU, liveAU.zAU, blueprint);
            shipWorldX = starWLocal.x + lsx;
            shipWorldY = starWLocal.y;
            shipWorldZ = starWLocal.z + lsz;
            shipRelX = shipWorldX - camW.x;
            shipRelY = shipWorldY - camW.y;
            shipRelZ = shipWorldZ - camW.z;

            const targetAU = scenePointToAU(targetW!.x - starWLocal.x, targetW!.z - starWLocal.z, blueprint);
            const r0 = Math.hypot(liveAU.xAU, liveAU.zAU);
            const r1 = Math.hypot(targetAU.xAU, targetAU.zAU);
            const a0 = Math.atan2(liveAU.zAU, liveAU.xAU);
            const a1 = Math.atan2(targetAU.zAU, targetAU.xAU);
            const dAng = Math.atan2(Math.sin(a1 - a0), Math.cos(a1 - a0));
            for (let i = 0; i < ARC_SAMPLES; i++) {
              const u0 = i / ARC_SAMPLES;
              const u1 = (i + 0.62) / ARC_SAMPLES;
              const ri0 = r0 + (r1 - r0) * u0;
              const ai0 = a0 + dAng * u0;
              const ri1 = r0 + (r1 - r0) * u1;
              const ai1 = a0 + dAng * u1;
              const [px0, pz0] = auPointToScene(Math.cos(ai0) * ri0, Math.sin(ai0) * ri0, blueprint);
              const [px1, pz1] = auPointToScene(Math.cos(ai1) * ri1, Math.sin(ai1) * ri1, blueprint);
              const py0 = shipRelY + (tRel.dy - shipRelY) * u0;
              const py1 = shipRelY + (tRel.dy - shipRelY) * u1;
              attr.setXYZ(predVerts++, starWLocal.x + px0 - camW.x, py0, starWLocal.z + pz0 - camW.z);
              attr.setXYZ(predVerts++, starWLocal.x + px1 - camW.x, py1, starWLocal.z + pz1 - camW.z);
            }
            const midV = Math.floor(predVerts / 2);
            etaMidRel = new THREE.Vector3(attr.getX(midV), attr.getY(midV), attr.getZ(midV));

            const uA = uStep <= 0.97 ? uStep : Math.max(0, uStep - 0.02);
            const uB = uStep <= 0.97 ? Math.min(1, uStep + 0.02) : uStep;
            const pA = sampleOrbitalSpiralStepAU(ship.originSpaceAU, ship.nextPropSpaceAU, uA, stepFrac, mStar);
            const pB = sampleOrbitalSpiralStepAU(ship.originSpaceAU, ship.nextPropSpaceAU, uB, stepFrac, mStar);
            const [ax, az] = auPointToScene(pA.xAU, pA.zAU, blueprint);
            const [bx, bz] = auPointToScene(pB.xAU, pB.zAU, blueprint);
            tangent.current.set(bx - ax, 0, bz - az);
          } else {
            const stepW = resolvePointWorld(null, ship.nextStepSpaceAU, originStore, blueprint) ?? targetW!;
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

            const evalArc = (u: number, out: THREE.Vector3) => {
              const inv = 1 - u;
              out.set(
                inv * inv * p0.current.x + 2 * inv * u * p1.current.x + u * u * p2.current.x,
                inv * inv * p0.current.y + 2 * inv * u * p1.current.y + u * u * p2.current.y,
                inv * inv * p0.current.z + 2 * inv * u * p1.current.z + u * u * p2.current.z
              );
            };
            for (let i = 0; i < ARC_SAMPLES; i++) {
              evalArc(i / ARC_SAMPLES, pos.current);
              evalArc((i + 0.62) / ARC_SAMPLES, nextPos.current);
              attr.setXYZ(predVerts++, pos.current.x, pos.current.y, pos.current.z);
              attr.setXYZ(predVerts++, nextPos.current.x, nextPos.current.y, nextPos.current.z);
            }
            evalArc(0.05, nextPos.current);
            tangent.current.set(nextPos.current.x - shipRelX, nextPos.current.y - shipRelY, nextPos.current.z - shipRelZ);
            etaMidRel = new THREE.Vector3(
              0.25 * p0.current.x + 0.5 * p1.current.x + 0.25 * p2.current.x,
              0.25 * p0.current.y + 0.5 * p1.current.y + 0.25 * p2.current.y,
              0.25 * p0.current.z + 0.5 * p1.current.z + 0.25 * p2.current.z
            );
          }
        }

        if (predVerts > 0) {
          attr.needsUpdate = true;
          predictedLine.geometry.setDrawRange(0, predVerts);
          predictedLine.visible = true;
        } else {
          predictedLine.visible = false;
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
        predictedLine.visible = false;
        grp.position.set(oRel.dx, oRel.dy, oRel.dz);
      }
    } else if (
      !ship.originBodyKey &&
      !(continuousFrameRef && liveShip?.originBodyId && ship.targetBodyKey)
    ) {
      // Truly staged in open space (never intercepts or replaces planet orbiting):
      // orient along live blended velocity vector and draw a short dashed forward drift arc when selected.
      if (plumeGroupRef.current) plumeGroupRef.current.visible = false;
      const drawForwardDrift = (cxAU: number, czAU: number) => {
        if (!ship.isSelected) {
          predictedLine.visible = false;
          return;
        }
        const attr = predictedLine.geometry.getAttribute('position') as THREE.BufferAttribute;
        const mStar = ship.starMassSolar ?? 1;
        let predVerts = 0;
        for (let i = 0; i < 16; i++) {
          const pA = advanceDummyPlanetCoord({ xAU: cxAU, zAU: czAU }, (i / 16) * 2.0, mStar);
          const pB = advanceDummyPlanetCoord({ xAU: cxAU, zAU: czAU }, ((i + 0.6) / 16) * 2.0, mStar);
          const [ax, az] = auPointToScene(pA.xAU, pA.zAU, blueprint);
          const [bx, bz] = auPointToScene(pB.xAU, pB.zAU, blueprint);
          attr.setXYZ(predVerts++, starWLocal.x + ax - camW.x, starWLocal.y - camW.y, starWLocal.z + az - camW.z);
          attr.setXYZ(predVerts++, starWLocal.x + bx - camW.x, starWLocal.y - camW.y, starWLocal.z + bz - camW.z);
        }
        attr.needsUpdate = true;
        predictedLine.geometry.setDrawRange(0, predVerts);
        predictedLine.visible = true;
      };

      if (liveShip) {
        shipAUForTrail = { xAU: liveShip.xAU, yAU: liveShip.yAU, zAU: liveShip.zAU };
        const [lsx, lsy, lsz] = auPoint3DToScene(liveShip.xAU, liveShip.yAU, liveShip.zAU, blueprint);
        shipWorldX = starWLocal.x + lsx;
        shipWorldY = starWLocal.y + lsy;
        shipWorldZ = starWLocal.z + lsz;
        grp.position.set(shipWorldX - camW.x, shipWorldY - camW.y, shipWorldZ - camW.z);
        const [tx, ty, tz] = auPoint3DToScene(
          liveShip.xAU + liveShip.vxAU,
          liveShip.yAU + (liveShip.vyAU ?? 0),
          liveShip.zAU + liveShip.vzAU,
          blueprint
        );
        nextPos.current.set(
          grp.position.x + (tx - lsx),
          grp.position.y + (ty - lsy),
          grp.position.z + (tz - lsz)
        );
        grp.lookAt(nextPos.current);
        drawForwardDrift(liveShip.xAU, liveShip.zAU);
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
        drawForwardDrift(sx, sz);
      }
    } else {
      // Orbiting a host planet (including the 1-2 frames right after arrival before React reconciles).
      const dockedBodyKey =
        ship.originBodyKey ?? (liveShip?.originBodyId && ship.targetBodyKey ? ship.targetBodyKey : null);
      const hostW = (dockedBodyKey ? originStore.getBodyWorldPos(dockedBodyKey) : null) ?? originW;
      const hRel = computeCameraRelativeF64(hostW, camW, tmpOriginRel.current);
      hostRelPosRef.current.set(hRel.dx, hRel.dy, hRel.dz);
      hasHostRelPos = true;
      predictedLine.visible = false;
      if (plumeGroupRef.current) plumeGroupRef.current.visible = false;
      const slotFrac = ship.slotIndex / Math.max(1, ship.slotCount);
      const simMonths = (simTimeRef?.current ?? 0) * 12;
      const angle = slotFrac * Math.PI * 2 + 1.1 + simMonths * 1.8;
      const ox = Math.cos(angle) * shipOrbitR;
      const oz = Math.sin(angle) * shipOrbitR;
      const oy = Math.sin(angle) * shipOrbitR * Math.sin(ORBIT_TILT_RAD) * (ship.slotIndex % 2 === 0 ? 1 : -1);
      grp.position.set(hRel.dx + ox, hRel.dy + oy, hRel.dz + oz);
      nextPos.current.set(
        grp.position.x - Math.sin(angle),
        grp.position.y + Math.cos(angle) * Math.sin(ORBIT_TILT_RAD) * (ship.slotIndex % 2 === 0 ? 1 : -1),
        grp.position.z + Math.cos(angle)
      );
      grp.lookAt(nextPos.current);
      shipWorldX = hostW.x + ox;
      shipWorldY = hostW.y + oy;
      shipWorldZ = hostW.z + oz;
    }

    // Dashed past trajectory breadcrumb wake (WebGPU-safe LineSegments).
    const trail = liveShip?.trailAU;
    if (trail && trail.length >= 1) {
      const tAttr = pastTrailLine.geometry.getAttribute('position') as THREE.BufferAttribute;
      const tCount = trail.length;
      const includeLiveTail = Boolean(shipAUForTrail);
      const totalPts = tCount + (includeLiveTail ? 1 : 0);
      if (totalPts >= 2) {
        const segCount = totalPts - 1;
        const startIdx = Math.max(0, segCount - MAX_TRAIL_DASHES);
        let tVerts = 0;
        for (let si = startIdx; si < segCount; si++) {
          const pA = trail[si];
          const pB = si + 1 < tCount ? trail[si + 1] : shipAUForTrail!;
          const [ax, ay, az] = auPoint3DToScene(pA.xAU, pA.yAU ?? 0, pA.zAU, blueprint);
          const [bx, by, bz] = auPoint3DToScene(pB.xAU, pB.yAU ?? 0, pB.zAU, blueprint);
          const ex = ax + (bx - ax) * 0.62;
          const ey = ay + (by - ay) * 0.62;
          const ez = az + (bz - az) * 0.62;
          tAttr.setXYZ(tVerts++, starWLocal.x + ax - camW.x, starWLocal.y + ay - camW.y, starWLocal.z + az - camW.z);
          tAttr.setXYZ(tVerts++, starWLocal.x + ex - camW.x, starWLocal.y + ey - camW.y, starWLocal.z + ez - camW.z);
        }
        tAttr.needsUpdate = true;
        pastTrailLine.geometry.setDrawRange(0, tVerts);
        pastTrailLine.visible = tVerts > 0;
      } else {
        pastTrailLine.visible = false;
      }
    } else {
      pastTrailLine.visible = false;
    }

    // Dashed trajectory chain for queued orders & Shift+Right-click waypoints (bodies + open space).
    // Uses the exact 3D `queuedInterceptArc` + ghost planet + 3D orbit tube for the first queued leg
    // so the yellow dashed line matches the blue hover preview 1:1 in path, ETA, and distance.
    const legTargets: Array<{ fromPos: THREE.Vector3; toW: { x: number; y: number; z: number } }> = [];
    const extraWps = ship.waypointRefs ?? [];
    let prevLegStart: THREE.Vector3 | null = null;
    const qAttr = queuedArcLine.geometry.getAttribute('position') as THREE.BufferAttribute;
    let qVertIdx = 0;

    if (!inTransit && ship.queuedInterceptArc) {
      const qArc = ship.queuedInterceptArc;
      const [endSX, endSY, endSZ] = auPoint3DToScene(
        qArc.p1.xAU,
        qArc.p1.yAU ?? 0,
        qArc.p1.zAU,
        blueprint
      );
      let dxOff = 0;
      let dyOff = 0;
      let dzOff = 0;
      let endRel = new THREE.Vector3(
        starWLocal.x + endSX - camW.x,
        starWLocal.y + endSY - camW.y,
        starWLocal.z + endSZ - camW.z
      );

      if (queuedPlanetSpec) {
        const ghostPos = evaluatePlanetInterceptScenePos(queuedPlanetSpec, qArc.arrivalTimeMonths);
        dxOff = ghostPos[0] - endSX;
        dyOff = ghostPos[1] - endSY;
        dzOff = ghostPos[2] - endSZ;
        endRel.set(
          starWLocal.x + ghostPos[0] - camW.x,
          starWLocal.y + ghostPos[1] - camW.y,
          starWLocal.z + ghostPos[2] - camW.z
        );
        ghostRig.group.position.copy(endRel);
        ghostRig.group.rotation.y += 0.006;
        ghostRig.setAppearance(
          queuedPlanetSpec.baseColorHex,
          queuedPlanetSpec.visualRadius,
          ship.isSelected ? 1.0 : 0.65
        );
        showGhost = true;

        if (ship.isSelected) {
          const currentTimeMonths = (simTimeRef?.current ?? 0) * 12;
          const hasArc = updateOrbitArcCylinderGeometry(
            orbitCylGeo,
            queuedPlanetSpec,
            currentTimeMonths,
            qArc.arrivalTimeMonths,
            Math.max(0.12, queuedPlanetSpec.visualRadius * 1.02)
          );
          if (hasArc) {
            orbitCylMesh.position.set(
              starWLocal.x - camW.x,
              starWLocal.y - camW.y,
              starWLocal.z - camW.z
            );
            orbitCylMat.opacity = ORBIT_CYLINDER_OPACITY;
            showOrbitCyl = true;
          }
        }
      }

      for (let i = 0; i < ARC_SAMPLES; i++) {
        const u0 = i / ARC_SAMPLES;
        const u1 = Math.min(1, (i + 0.62) / ARC_SAMPLES);
        const ptA = sampleInterceptTrajectory(qArc, u0);
        const ptB = sampleInterceptTrajectory(qArc, u1);
        const [ax, ay, az] = auPoint3DToScene(ptA.xAU, ptA.yAU, ptA.zAU, blueprint);
        const [bx, by, bz] = auPoint3DToScene(ptB.xAU, ptB.yAU, ptB.zAU, blueprint);
        qAttr.setXYZ(
          qVertIdx++,
          starWLocal.x + ax + dxOff * u0 - camW.x,
          starWLocal.y + ay + dyOff * u0 - camW.y,
          starWLocal.z + az + dzOff * u0 - camW.z
        );
        qAttr.setXYZ(
          qVertIdx++,
          starWLocal.x + bx + dxOff * u1 - camW.x,
          starWLocal.y + by + dyOff * u1 - camW.y,
          starWLocal.z + bz + dzOff * u1 - camW.z
        );
      }

      if (!etaMidRel) {
        const midPt = sampleInterceptTrajectory(qArc, 0.5);
        const [mx, my, mz] = auPoint3DToScene(midPt.xAU, midPt.yAU, midPt.zAU, blueprint);
        etaMidRel = new THREE.Vector3(
          starWLocal.x + mx + dxOff * 0.5 - camW.x,
          starWLocal.y + my + dyOff * 0.5 - camW.y,
          starWLocal.z + mz + dzOff * 0.5 - camW.z
        );
      }
      prevLegStart = endRel;
    } else if (!inTransit && (ship.queuedTargetBodyKey || ship.queuedTargetSpaceAU)) {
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
        if (legTargets.length >= MAX_CHAIN_LEGS - (qVertIdx > 0 ? 1 : 0)) break;
        const wpW = resolvePointWorld(wp.bodyKey, wp.spaceAU, originStore, blueprint);
        if (!wpW) continue;
        legTargets.push({ fromPos: prevLegStart, toW: wpW });
        const wpRel = computeCameraRelativeF64(wpW, camW, tmpTargetRel.current);
        prevLegStart = new THREE.Vector3(wpRel.dx, wpRel.dy, wpRel.dz);
      }
    }

    if (legTargets.length > 0) {
      const evalBez = (u: number, out: THREE.Vector3) => {
        const inv = 1 - u;
        out.set(
          inv * inv * p0.current.x + 2 * inv * u * p1.current.x + u * u * p2.current.x,
          inv * inv * p0.current.y + 2 * inv * u * p1.current.y + u * u * p2.current.y,
          inv * inv * p0.current.z + 2 * inv * u * p1.current.z + u * u * p2.current.z
        );
      };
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
          qAttr.setXYZ(qVertIdx++, aPt.x, aPt.y, aPt.z);
          qAttr.setXYZ(qVertIdx++, bPt.x, bPt.y, bPt.z);
        }
      }
    }
    if (qVertIdx > 0) {
      qAttr.needsUpdate = true;
      queuedArcLine.geometry.setDrawRange(0, qVertIdx);
      queuedArcLine.visible = true;
    } else {
      queuedArcLine.visible = false;
    }

    // Proportional close-up scale matching OrbitalStation3D, with subtle far-zoom floor
    const camDist = grp.position.distanceTo(camera.position);
    const scale = Math.max(closeScale, Math.min(closeScale * 2.8, camDist * 0.0055));
    grp.scale.setScalar(scale);
    grp.visible = true;
    ghostRig.group.visible = showGhost;
    orbitCylMesh.visible = showOrbitCyl;

    // Large 2D GPU billboard icon locked dead-center on the ship's exact 3D position
    const iconMesh = iconMeshRef.current;
    if (iconMesh) {
      iconMesh.position.copy(grp.position);
      iconMesh.quaternion.copy(camera.quaternion);
      const fovRad = (((camera as THREE.PerspectiveCamera).fov || 46) * Math.PI) / 180;
      const pxPerUnit = size.height / (2 * Math.max(0.01, camDist) * Math.tan(fovRad * 0.5));
      const desiredPx = (ship.isSelected ? 40 : 34) * (iconHoveredRef.current ? 1.14 : 1.0);
      const worldSize = desiredPx / Math.max(1e-3, pxPerUnit);
      iconMesh.scale.setScalar(worldSize);
      const hullPx = scale * 2.4 * pxPerUnit;
      const iconOpacity = Math.max(0, Math.min(1, 1 - (hullPx - 36) / 28));
      iconMat.opacity = iconOpacity;
      iconMesh.visible = iconOpacity > 0.03;
    }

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
        inTransit || !ship.originBodyKey,
        hasHostRelPos ? hostRelPosRef.current : null
      );
      const liveEtaLabel =
        inTransit && liveShip?.remainingDays !== undefined
          ? `${ship.transitTargetName ? `${ship.transitTargetName} · ` : ''}${liveShip.remainingDays} d · ${formatDistanceAU(liveShip.remainingDistanceAU ?? 0)}`
          : null;
      projectRouteEtaToDom(
        fleetDomRefs.current,
        ship.id,
        etaMidRel,
        camera,
        size,
        Boolean((ship.routeEtaLabel || liveEtaLabel) && etaMidRel),
        liveEtaLabel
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
        ship.isFtl
          ? 'FTL Deep-Space'
          : ship.transitTargetName
            ? `Transit → ${ship.transitTargetName}`
            : ship.queuedTargetName
              ? `Queued → ${ship.queuedTargetName}`
              : ship.originBodyKey
                ? 'In Orbit'
                : 'Deep Space',
        ...(ship.routeEtaLabel ? [ship.routeEtaLabel] : []),
        ...(ship.effectiveSpeedAU ? [formatSpeedAU(ship.effectiveSpeedAU)] : []),
        `Hull ${Math.round(ship.hullPct)}%`,
        ...(ship.isPlayer ? ['RMB Move · Shift+RMB Waypoint'] : []),
      ],
    }),
    [ship]
  );

  return (
    <>
      <primitive object={orbitCylMesh} />
      <primitive object={ghostRig.group} />
      <primitive object={pastTrailLine} />
      <primitive object={predictedLine} />
      <primitive object={queuedArcLine} />
      <mesh
        ref={iconMeshRef}
        geometry={ICON_BILLBOARD_GEO}
        material={iconMat}
        renderOrder={9}
        onPointerOver={(e) => {
          e.stopPropagation();
          iconHoveredRef.current = true;
          if (typeof document !== 'undefined') document.body.style.cursor = 'pointer';
          onHoverBody(hoverPayload);
        }}
        onPointerOut={() => {
          iconHoveredRef.current = false;
          if (typeof document !== 'undefined') document.body.style.cursor = '';
          onHoverBody(null);
        }}
        onClick={(e) => {
          e.stopPropagation();
          onSelectShip?.(ship.id);
        }}
        onDoubleClick={(e) => {
          e.stopPropagation();
          onDoubleClickShip?.(ship.id);
        }}
      />
      <group ref={groupRef} renderOrder={7}>
        {ship.customAssembly ? (
          <LiveShipAssembly3D
            assembly={ship.customAssembly}
            empireColor={ship.colorHex}
            plumeGroupRef={plumeGroupRef}
            ringARef={ringARef}
            ringBRef={ringBRef}
            scale={1.35}
          />
        ) : (
          <ShipGeometryBody
            shipClassId={ship.shipClassId}
            mats={mats}
            inTransit={Boolean(ship.targetBodyKey)}
            ringARef={ringARef}
            ringBRef={ringBRef}
            plumeGroupRef={plumeGroupRef}
          />
        )}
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
