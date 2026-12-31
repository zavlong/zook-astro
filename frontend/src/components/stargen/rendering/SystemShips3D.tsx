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
import type { System3DBlueprint } from '../generation/system3DLayoutGen';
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
import { type FleetOverlayDomRefs, projectFleetIconToDom } from './SystemFleetIconsOverlay';
import type { HoveredSystemBody, System3DShipMarker } from './systemSceneShared';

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
  hostGeom: HostGeomInfo;
  originStore: OrreryOriginStore;
  frameBoundsRef: React.MutableRefObject<OrreryFrameBounds>;
  fleetDomRefs?: React.MutableRefObject<FleetOverlayDomRefs>;
  onHoverBody: (body: HoveredSystemBody | null) => void;
  onSelectShip?: (shipId: string) => void;
  onDoubleClickShip?: (shipId: string) => void;
}> = ({ ship, hostGeom, originStore, frameBoundsRef, fleetDomRefs, onHoverBody, onSelectShip, onDoubleClickShip }) => {
  const groupRef = useRef<THREE.Group | null>(null);
  const ringARef = useRef<THREE.Group | null>(null);
  const ringBRef = useRef<THREE.Group | null>(null);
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

    const originW = originStore.getBodyWorldPos(ship.originBodyKey);
    if (!originW) {
      grp.visible = false;
      arcLine.visible = false;
      queuedArcLine.visible = false;
      return;
    }

    const camW = originStore.cameraWorldPos;
    const oRel = computeCameraRelativeF64(originW, camW, tmpOriginRel.current);

    let shipWorldX = originW.x;
    let shipWorldY = originW.y;
    let shipWorldZ = originW.z;

    if (ship.targetBodyKey) {
      const targetW = originStore.getBodyWorldPos(ship.targetBodyKey);
      if (targetW) {
        const tRel = computeCameraRelativeF64(targetW, camW, tmpTargetRel.current);
        p0.current.set(oRel.dx, oRel.dy, oRel.dz);
        p2.current.set(tRel.dx, tRel.dy, tRel.dz);
        const span = p0.current.distanceTo(p2.current);
        p1.current.addVectors(p0.current, p2.current).multiplyScalar(0.5);
        p1.current.y += Math.max(0.8, span * 0.16);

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

        const t = Math.max(0, Math.min(1, ship.transitFraction));
        const inv = 1 - t;
        pos.current.set(
          inv * inv * p0.current.x + 2 * inv * t * p1.current.x + t * t * p2.current.x,
          inv * inv * p0.current.y + 2 * inv * t * p1.current.y + t * t * p2.current.y,
          inv * inv * p0.current.z + 2 * inv * t * p1.current.z + t * t * p2.current.z
        );
        const tNext = Math.min(1, t + 0.025);
        const invN = 1 - tNext;
        nextPos.current.set(
          invN * invN * p0.current.x + 2 * invN * tNext * p1.current.x + tNext * tNext * p2.current.x,
          invN * invN * p0.current.y + 2 * invN * tNext * p1.current.y + tNext * tNext * p2.current.y,
          invN * invN * p0.current.z + 2 * invN * tNext * p1.current.z + tNext * tNext * p2.current.z
        );
        grp.position.copy(pos.current);
        tangent.current.subVectors(nextPos.current, pos.current);
        if (tangent.current.lengthSq() > 1e-8) {
          grp.lookAt(nextPos.current);
        }
        shipWorldX = originW.x + (targetW.x - originW.x) * t;
        shipWorldY = originW.y + (targetW.y - originW.y) * t;
        shipWorldZ = originW.z + (targetW.z - originW.z) * t;
      } else {
        arcLine.visible = false;
        grp.position.set(oRel.dx, oRel.dy, oRel.dz);
      }
    } else {
      arcLine.visible = false;
      const slotFrac = ship.slotIndex / Math.max(1, ship.slotCount);
      const angle = slotFrac * Math.PI * 2 + 1.1;
      const ox = Math.cos(angle) * shipOrbitR;
      const oz = Math.sin(angle) * shipOrbitR;
      const oy = Math.sin(angle) * shipOrbitR * Math.sin(ORBIT_TILT_RAD) * (ship.slotIndex % 2 === 0 ? 1 : -1);
      grp.position.set(oRel.dx + ox, oRel.dy + oy, oRel.dz + oz);
      // Tangent heading along the inclined orbital ring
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

    // Dashed preview trajectory chain for queued move orders & Shift+Right-click waypoints
    const legTargets: Array<{ fromPos: THREE.Vector3; toKey: string }> = [];
    const extraWps = ship.waypointBodyKeys ?? [];
    let prevLegStart: THREE.Vector3 | null = null;
    if (!ship.targetBodyKey && ship.queuedTargetBodyKey) {
      legTargets.push({ fromPos: grp.position.clone(), toKey: ship.queuedTargetBodyKey });
      const firstW = originStore.getBodyWorldPos(ship.queuedTargetBodyKey);
      if (firstW) {
        const fRel = computeCameraRelativeF64(firstW, camW, tmpTargetRel.current);
        prevLegStart = new THREE.Vector3(fRel.dx, fRel.dy, fRel.dz);
      }
    } else if (ship.targetBodyKey) {
      const destW = originStore.getBodyWorldPos(ship.targetBodyKey);
      if (destW) {
        const dRel = computeCameraRelativeF64(destW, camW, tmpTargetRel.current);
        prevLegStart = new THREE.Vector3(dRel.dx, dRel.dy, dRel.dz);
      }
    }
    if (prevLegStart && extraWps.length > 0) {
      for (const wpKey of extraWps) {
        if (legTargets.length >= MAX_CHAIN_LEGS) break;
        const wpW = originStore.getBodyWorldPos(wpKey);
        if (!wpW) continue;
        legTargets.push({ fromPos: prevLegStart, toKey: wpKey });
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
      for (const leg of legTargets) {
        const qTargetW = originStore.getBodyWorldPos(leg.toKey);
        if (!qTargetW) continue;
        const tRel = computeCameraRelativeF64(qTargetW, camW, tmpTargetRel.current);
        p0.current.copy(leg.fromPos);
        p2.current.set(tRel.dx, tRel.dy, tRel.dz);
        const span = p0.current.distanceTo(p2.current);
        p1.current.addVectors(p0.current, p2.current).multiplyScalar(0.5);
        p1.current.y += Math.max(0.8, span * 0.18);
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
        Boolean(ship.targetBodyKey)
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
          hostGeom={bodyGeomMap.get(ship.originBodyKey) ?? fallbackGeom}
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
