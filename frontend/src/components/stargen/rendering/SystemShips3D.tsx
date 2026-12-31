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
import { auPointToScene, type System3DBlueprint } from '../generation/system3DLayoutGen';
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
  onHoverBody: (body: HoveredSystemBody | null) => void;
  onSelectShip?: (shipId: string) => void;
  onDoubleClickShip?: (shipId: string) => void;
}> = ({ ship, blueprint, hostGeom, originStore, frameBoundsRef, fleetDomRefs, onHoverBody, onSelectShip, onDoubleClickShip }) => {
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

    if (inTransit) {
      const targetW = ship.interceptSpaceAU
        ? resolvePointWorld(null, ship.interceptSpaceAU, originStore, blueprint)
        : resolvePointWorld(ship.targetBodyKey, ship.targetSpaceAU, originStore, blueprint);
      if (targetW) {
        const tRel = computeCameraRelativeF64(targetW, camW, tmpTargetRel.current);
        const stepW = resolvePointWorld(null, ship.nextStepSpaceAU, originStore, blueprint) ?? targetW;
        const sRel = computeCameraRelativeF64(stepW, camW, tmpOriginRel.current);
        const rawU = Math.max(0, Math.min(1, ship.tickProgress ?? 0));
        const tp = ship.transitProfile;
        const motion = tp
          ? sampleTransitMotion(tp.profile, rawU, tp.distanceM, tp.accelMs2, tp.brakeAccelMs2)
          : null;
        const uStep = motion ? motion.progressFrac : rawU;
        if (plumeGroupRef.current) {
          plumeGroupRef.current.visible = motion ? motion.plumeOn : true;
        }

        // Interpolate along trajectory vector (accelerating during burn, steady in coast, braking at arrival)
        const shipRelX = oRel.dx + (sRel.dx - oRel.dx) * uStep;
        const shipRelY = oRel.dy + (sRel.dy - oRel.dy) * uStep;
        const shipRelZ = oRel.dz + (sRel.dz - oRel.dz) * uStep;

        // Remaining trajectory arc from live ship position -> target
        p0.current.set(shipRelX, shipRelY, shipRelZ);
        p2.current.set(tRel.dx, tRel.dy, tRel.dz);
        const span = p0.current.distanceTo(p2.current);
        p1.current.addVectors(p0.current, p2.current).multiplyScalar(0.5);
        p1.current.y += Math.max(0.4, span * 0.14);

        const attr = arcLine.geometry.getAttribute('position') as THREE.BufferAttribute;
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

        grp.position.set(shipRelX, shipRelY, shipRelZ);
        const tNext = 0.05;
        const invN = 1 - tNext;
        nextPos.current.set(
          invN * invN * p0.current.x + 2 * invN * tNext * p1.current.x + tNext * tNext * p2.current.x,
          invN * invN * p0.current.y + 2 * invN * tNext * p1.current.y + tNext * tNext * p2.current.y,
          invN * invN * p0.current.z + 2 * invN * tNext * p1.current.z + tNext * tNext * p2.current.z
        );
        tangent.current.subVectors(nextPos.current, grp.position);
        if (tangent.current.lengthSq() > 1e-8) {
          if (motion?.flipped) {
            // Flip 180° nose-backward during deceleration brake phase
            nextPos.current.copy(grp.position).sub(tangent.current);
          }
          grp.lookAt(nextPos.current);
        }
        // Remaining leg midpoint (u = 0.5) for persistent dynamic ETA badge
        etaMidRel = new THREE.Vector3(
          0.25 * p0.current.x + 0.5 * p1.current.x + 0.25 * p2.current.x,
          0.25 * p0.current.y + 0.5 * p1.current.y + 0.25 * p2.current.y,
          0.25 * p0.current.z + 0.5 * p1.current.z + 0.25 * p2.current.z
        );
        shipWorldX = originW.x + (stepW.x - originW.x) * uStep;
        shipWorldY = originW.y + (stepW.y - originW.y) * uStep;
        shipWorldZ = originW.z + (stepW.z - originW.z) * uStep;
      } else {
        arcLine.visible = false;
        grp.position.set(oRel.dx, oRel.dy, oRel.dz);
      }
    } else if (!ship.originBodyKey) {
      // Staged in open space
      arcLine.visible = false;
      grp.position.set(oRel.dx, oRel.dy, oRel.dz);
      nextPos.current.set(oRel.dx + 1, oRel.dy, oRel.dz);
      grp.lookAt(nextPos.current);
    } else {
      arcLine.visible = false;
      const slotFrac = ship.slotIndex / Math.max(1, ship.slotCount);
      const angle = slotFrac * Math.PI * 2 + 1.1;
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
    if (!inTransit && (ship.queuedTargetBodyKey || ship.queuedTargetSpaceAU || ship.queuedInterceptSpaceAU)) {
      const firstW = ship.queuedInterceptSpaceAU
        ? resolvePointWorld(null, ship.queuedInterceptSpaceAU, originStore, blueprint)
        : resolvePointWorld(ship.queuedTargetBodyKey, ship.queuedTargetSpaceAU, originStore, blueprint);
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
          onHoverBody={onHoverBody}
          onSelectShip={onSelectShip}
          onDoubleClickShip={onDoubleClickShip}
        />
      ))}
    </group>
  );
};
