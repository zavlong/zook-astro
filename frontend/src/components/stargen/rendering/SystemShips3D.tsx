/**
 * Zook Astro — 3D Fleet Ship Markers for SystemScene3D
 *
 * Renders stationed ships in visible halos around their host planet/moon and
 * transiting ships along smooth arched quadratic Bézier trajectories between
 * bodies using `OrreryOriginStore` camera-relative f32 positioning.
 */

import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import {
  type CameraRelativeResult,
  type OrreryOriginStore,
  computeCameraRelativeF64,
} from './orreryFloatingOrigin';
import { type OrreryFrameBounds, recordLocalBodyDist } from './orreryRenderPasses';
import type { HoveredSystemBody, System3DShipMarker } from './systemSceneShared';

export interface SystemShips3DProps {
  ships: readonly System3DShipMarker[];
  originStore: OrreryOriginStore;
  frameBoundsRef: React.MutableRefObject<OrreryFrameBounds>;
  onHoverBody: (body: HoveredSystemBody | null) => void;
  onSelectShip?: (shipId: string) => void;
}

const ARC_SAMPLES = 28;
const SHIP_HULL_GEO = new THREE.ConeGeometry(0.48, 1.85, 4);
SHIP_HULL_GEO.rotateX(Math.PI / 2); // Point nose along +Z so lookAt() aims forward
const SHIP_ENGINE_GEO = new THREE.ConeGeometry(0.28, 0.72, 8);
SHIP_ENGINE_GEO.rotateX(-Math.PI / 2);
const SHIP_WING_GEO = new THREE.BoxGeometry(1.55, 0.12, 0.58);
const SHIP_HALO_GEO = new THREE.RingGeometry(1.15, 1.48, 28);
const SHIP_WARP_RING_GEO = new THREE.TorusGeometry(1.05, 0.12, 8, 28);
const SHIP_PICK_GEO = new THREE.SphereGeometry(1.8, 10, 8);

const ShipNode3D: React.FC<{
  ship: System3DShipMarker;
  originStore: OrreryOriginStore;
  frameBoundsRef: React.MutableRefObject<OrreryFrameBounds>;
  onHoverBody: (body: HoveredSystemBody | null) => void;
  onSelectShip?: (shipId: string) => void;
}> = ({ ship, originStore, frameBoundsRef, onHoverBody, onSelectShip }) => {
  const groupRef = useRef<THREE.Group | null>(null);
  const haloRef = useRef<THREE.Mesh | null>(null);
  const arcLineRef = useRef<THREE.Line | null>(null);

  const tmpOriginRel = useRef<CameraRelativeResult>({ dx: 0, dy: 0, dz: 0, distance: 0 });
  const tmpTargetRel = useRef<CameraRelativeResult>({ dx: 0, dy: 0, dz: 0, distance: 0 });
  const p0 = useRef(new THREE.Vector3());
  const p1 = useRef(new THREE.Vector3());
  const p2 = useRef(new THREE.Vector3());
  const pos = useRef(new THREE.Vector3());
  const nextPos = useRef(new THREE.Vector3());
  const tangent = useRef(new THREE.Vector3());

  const mats = useMemo(() => {
    const col = new THREE.Color(ship.colorHex);
    return {
      hull: new THREE.MeshBasicMaterial({ color: '#eef4fb' }),
      wing: new THREE.MeshBasicMaterial({ color: col }),
      engine: new THREE.MeshBasicMaterial({
        color: ship.isFtl ? '#58c4ff' : '#f5b84c',
        transparent: true,
        opacity: 0.9,
      }),
      halo: new THREE.MeshBasicMaterial({
        color: col,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.85,
        depthWrite: false,
      }),
      warp: new THREE.MeshBasicMaterial({
        color: '#58c4ff',
        transparent: true,
        opacity: 0.95,
      }),
      pick: new THREE.MeshBasicMaterial({ visible: false }),
      arc: new THREE.LineBasicMaterial({
        color: col,
        transparent: true,
        opacity: 0.72,
        depthWrite: false,
      }),
    };
  }, [ship.colorHex, ship.isFtl]);

  const arcLine = useMemo(() => {
    const geo = new THREE.BufferGeometry();
    const positions = new Float32Array((ARC_SAMPLES + 1) * 3);
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    return new THREE.Line(geo, mats.arc);
  }, [mats.arc]);

  useEffect(() => {
    arcLineRef.current = arcLine;
    return () => {
      arcLine.geometry.dispose();
      mats.hull.dispose();
      mats.wing.dispose();
      mats.engine.dispose();
      mats.halo.dispose();
      mats.warp.dispose();
      mats.pick.dispose();
      mats.arc.dispose();
    };
  }, [arcLine, mats]);

  // Update position in priority 2 right after PlanetNode3D/MoonNode3D update originStore
  useFrame(({ camera, clock }) => {
    const grp = groupRef.current;
    if (!grp) return;

    const originW = originStore.getBodyWorldPos(ship.originBodyKey);
    if (!originW) {
      grp.visible = false;
      arcLine.visible = false;
      return;
    }

    const camW = originStore.cameraWorldPos;
    const oRel = computeCameraRelativeF64(originW, camW, tmpOriginRel.current);

    if (ship.targetBodyKey) {
      const targetW = originStore.getBodyWorldPos(ship.targetBodyKey);
      if (targetW) {
        const tRel = computeCameraRelativeF64(targetW, camW, tmpTargetRel.current);
        p0.current.set(oRel.dx, oRel.dy, oRel.dz);
        p2.current.set(tRel.dx, tRel.dy, tRel.dz);
        const span = p0.current.distanceTo(p2.current);
        p1.current
          .addVectors(p0.current, p2.current)
          .multiplyScalar(0.5);
        p1.current.y += Math.max(0.8, span * 0.18);

        // Update trajectory arc vertices
        const attr = arcLine.geometry.getAttribute('position') as THREE.BufferAttribute;
        for (let i = 0; i <= ARC_SAMPLES; i++) {
          const u = i / ARC_SAMPLES;
          const inv = 1 - u;
          const x = inv * inv * p0.current.x + 2 * inv * u * p1.current.x + u * u * p2.current.x;
          const y = inv * inv * p0.current.y + 2 * inv * u * p1.current.y + u * u * p2.current.y;
          const z = inv * inv * p0.current.z + 2 * inv * u * p1.current.z + u * u * p2.current.z;
          attr.setXYZ(i, x, y, z);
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
        const tNext = Math.min(1, t + 0.02);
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
      } else {
        arcLine.visible = false;
        grp.position.set(oRel.dx, oRel.dy, oRel.dz);
      }
    } else {
      arcLine.visible = false;
      const dist = Math.max(0.5, oRel.distance);
      // Place stationed ships cleanly in a visible ring around their host body
      const slotFrac = ship.slotIndex / Math.max(1, ship.slotCount);
      const angle = slotFrac * Math.PI * 2 + 0.45;
      const offsetR = Math.max(0.32, Math.min(2.6, dist * 0.024));
      const liftY = Math.max(0.18, offsetR * 0.55);
      grp.position.set(
        oRel.dx + Math.cos(angle) * offsetR,
        oRel.dy + liftY + Math.sin(clock.elapsedTime * 1.6 + ship.slotIndex) * (offsetR * 0.08),
        oRel.dz + Math.sin(angle) * offsetR
      );
      // Orient tangential to orbital halo
      nextPos.current.set(
        grp.position.x - Math.sin(angle),
        grp.position.y,
        grp.position.z + Math.cos(angle)
      );
      grp.lookAt(nextPos.current);
    }

    const camDist = grp.position.distanceTo(camera.position);
    const scale = Math.max(0.06, Math.min(1.6, camDist * 0.0115));
    grp.scale.setScalar(scale);
    grp.visible = true;

    if (haloRef.current) {
      haloRef.current.lookAt(camera.position);
    }

    recordLocalBodyDist(frameBoundsRef.current, camDist, scale * 2.2);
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
      <group ref={groupRef} renderOrder={8}>
        <mesh geometry={SHIP_HULL_GEO} material={mats.hull} />
        <mesh geometry={SHIP_WING_GEO} material={mats.wing} position={[0, 0, -0.32]} />
        <mesh geometry={SHIP_ENGINE_GEO} material={mats.engine} position={[0, 0, -1.18]} />
        {ship.isFtl && (
          <mesh geometry={SHIP_WARP_RING_GEO} material={mats.warp} position={[0, 0, -0.15]} />
        )}
        <mesh ref={haloRef} geometry={SHIP_HALO_GEO} material={mats.halo} />
        <mesh
          geometry={SHIP_PICK_GEO}
          material={mats.pick}
          onPointerOver={(e) => {
            e.stopPropagation();
            onHoverBody(hoverPayload);
          }}
          onPointerOut={() => onHoverBody(null)}
          onClick={(e) => {
            e.stopPropagation();
            onSelectShip?.(ship.id);
          }}
        />
      </group>
    </>
  );
};

export const SystemShips3D: React.FC<SystemShips3DProps> = ({
  ships,
  originStore,
  frameBoundsRef,
  onHoverBody,
  onSelectShip,
}) => {
  return (
    <group name="system-ships-3d">
      {ships.map((ship) => (
        <ShipNode3D
          key={ship.id}
          ship={ship}
          originStore={originStore}
          frameBoundsRef={frameBoundsRef}
          onHoverBody={onHoverBody}
          onSelectShip={onSelectShip}
        />
      ))}
    </group>
  );
};
