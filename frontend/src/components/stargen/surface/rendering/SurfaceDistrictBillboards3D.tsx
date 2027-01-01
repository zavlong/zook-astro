/**
 * Zook Astro — Native 2D GPU Billboard Icons for Surface Tile Economies
 *
 * Mounted directly inside `SurfaceGlobe3D`'s `<group ref={spinGroupRef}>` so every
 * district medallion rotates with the planet's spin and axial tilt with zero DOM lag.
 * Mirrors the exact visual style and perspective sizing of `SystemShips3D` GPU icons.
 */

import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import {
  type DistrictIconStatus,
  getDistrictIconTexture,
} from './districtIconTexture';
import type {
  GlobeBadgeOverride,
  GlobeCityMarkerSpec,
} from './SurfaceGlobeCityOverlay';

const DISTRICT_BILLBOARD_GEO = new THREE.PlaneGeometry(1, 1);

export interface HoveredDistrictBadgeInfo {
  label: string;
  colorHex: string;
  status: DistrictIconStatus;
  lat: number;
  lon: number;
  screenX: number;
  screenY: number;
}

interface DistrictBillboardItemProps {
  spec: GlobeCityMarkerSpec;
  override: GlobeBadgeOverride | undefined;
  surfaceRadius: number;
  onSelectCoords: (coords: { lat: number; lon: number }) => void;
  onDoubleClickCoords: (coords: { lat: number; lon: number }) => void;
  onHoverCoords?: (coords: { lat: number; lon: number } | null) => void;
  onHoverBadge?: (info: HoveredDistrictBadgeInfo | null) => void;
}

const DistrictBillboardItem: React.FC<DistrictBillboardItemProps> = ({
  spec,
  override,
  surfaceRadius,
  onSelectCoords,
  onDoubleClickCoords,
  onHoverCoords,
  onHoverBadge,
}) => {
  const meshRef = useRef<THREE.Mesh | null>(null);
  const hoveredRef = useRef(false);
  const worldPos = useRef(new THREE.Vector3());
  const worldNormal = useRef(new THREE.Vector3());
  const toCam = useRef(new THREE.Vector3());
  const parentInvQuat = useRef(new THREE.Quaternion());
  const ndc = useRef(new THREE.Vector3());
  const lastBadgeRef = useRef<{ x: number; y: number; key: string } | null>(null);

  const isSelected = Boolean(override?.isSelected);
  const colorHex = override?.colorHex || '#58c4ff';
  const status: DistrictIconStatus = override?.status ?? 'built';
  const label = override?.label || spec.site.name || `Site ${spec.rank + 1}`;

  const mat = useMemo(
    () =>
      new THREE.MeshBasicMaterial({
        map: getDistrictIconTexture(override?.district, colorHex, isSelected, status),
        transparent: true,
        depthTest: false,
        depthWrite: false,
      }),
    [override?.district, colorHex, isSelected, status]
  );

  useEffect(() => {
    return () => {
      mat.dispose();
      if (hoveredRef.current && typeof document !== 'undefined') {
        hoveredRef.current = false;
        document.body.style.cursor = '';
      }
    };
  }, [mat]);

  const localPos = useMemo<[number, number, number]>(() => {
    const r = surfaceRadius;
    return [spec.localUnit.x * r, spec.localUnit.y * r, spec.localUnit.z * r];
  }, [spec.localUnit, surfaceRadius]);

  useFrame(({ camera, size }) => {
    const mesh = meshRef.current;
    const parent = mesh?.parent;
    if (!mesh || !parent) return;

    parent.updateMatrixWorld();
    worldPos.current.set(localPos[0], localPos[1], localPos[2]).applyMatrix4(parent.matrixWorld);
    worldNormal.current.copy(spec.localUnit).transformDirection(parent.matrixWorld).normalize();
    toCam.current.copy(camera.position).sub(worldPos.current);
    const camDist = Math.max(0.01, toCam.current.length());
    toCam.current.divideScalar(camDist);

    const facing = worldNormal.current.dot(toCam.current);
    if (facing <= 0.08) {
      mesh.visible = false;
      return;
    }

    const alpha = facing >= 0.24 ? 1 : (facing - 0.08) / 0.16;
    mat.opacity = alpha;
    mesh.visible = true;

    // Orient billboard quad to face camera in parent spin-group local space
    parent.getWorldQuaternion(parentInvQuat.current).invert();
    mesh.quaternion.copy(parentInvQuat.current).multiply(camera.quaternion);

    // Perspective-compensated constant screen-space pixel size matching fleet GPU icons
    const fovRad = (((camera as THREE.PerspectiveCamera).fov || 38) * Math.PI) / 180;
    const pxPerUnit = size.height / (2 * camDist * Math.tan(fovRad * 0.5));
    const desiredPx = (isSelected ? 34 : 28) * (hoveredRef.current ? 1.16 : 1.0);
    mesh.scale.setScalar(desiredPx / Math.max(1e-3, pxPerUnit));

    if (hoveredRef.current && onHoverBadge) {
      ndc.current.copy(worldPos.current).project(camera);
      if (ndc.current.z >= -1 && ndc.current.z <= 1) {
        const sx = (ndc.current.x * 0.5 + 0.5) * size.width;
        const sy = (-ndc.current.y * 0.5 + 0.5) * size.height;
        const key = `${label}|${status}|${colorHex}`;
        const prev = lastBadgeRef.current;
        if (!prev || prev.key !== key || Math.abs(prev.x - sx) >= 1 || Math.abs(prev.y - sy) >= 1) {
          lastBadgeRef.current = { x: sx, y: sy, key };
          onHoverBadge({
            label,
            colorHex: isSelected ? '#f5b84c' : colorHex,
            status,
            lat: spec.lat,
            lon: spec.lon,
            screenX: sx,
            screenY: sy,
          });
        }
      }
    }
  });

  return (
    <mesh
      ref={meshRef}
      geometry={DISTRICT_BILLBOARD_GEO}
      material={mat}
      position={localPos}
      renderOrder={isSelected ? 8 : 6}
      onPointerOver={(e) => {
        e.stopPropagation();
        hoveredRef.current = true;
        if (typeof document !== 'undefined') document.body.style.cursor = 'pointer';
        onHoverCoords?.({ lat: spec.lat, lon: spec.lon });
      }}
      onPointerOut={() => {
        hoveredRef.current = false;
        lastBadgeRef.current = null;
        if (typeof document !== 'undefined') document.body.style.cursor = '';
        onHoverCoords?.(null);
        onHoverBadge?.(null);
      }}
      onClick={(e) => {
        e.stopPropagation();
        onSelectCoords({ lat: spec.lat, lon: spec.lon });
      }}
      onDoubleClick={(e) => {
        e.stopPropagation();
        onDoubleClickCoords({ lat: spec.lat, lon: spec.lon });
      }}
    />
  );
};

export interface SurfaceDistrictBillboards3DProps {
  specs: readonly GlobeCityMarkerSpec[];
  badgeByIndex?: readonly (GlobeBadgeOverride | undefined)[];
  surfaceRadius: number;
  onSelectCoords: (coords: { lat: number; lon: number }) => void;
  onDoubleClickCoords: (coords: { lat: number; lon: number }) => void;
  onHoverCoords?: (coords: { lat: number; lon: number } | null) => void;
  onHoverBadge?: (info: HoveredDistrictBadgeInfo | null) => void;
}

export const SurfaceDistrictBillboards3D: React.FC<SurfaceDistrictBillboards3DProps> = ({
  specs,
  badgeByIndex,
  surfaceRadius,
  onSelectCoords,
  onDoubleClickCoords,
  onHoverCoords,
  onHoverBadge,
}) => {
  const cityOnly = useMemo(
    () =>
      specs.filter(
        (s) => s.kind === 'city' && (!badgeByIndex || Boolean(badgeByIndex[s.rank]))
      ),
    [specs, badgeByIndex]
  );
  if (cityOnly.length === 0) return null;

  return (
    <group name="surface-district-billboards-3d">
      {cityOnly.map((spec) => (
        <DistrictBillboardItem
          key={spec.id}
          spec={spec}
          override={badgeByIndex?.[spec.rank]}
          surfaceRadius={surfaceRadius}
          onSelectCoords={onSelectCoords}
          onDoubleClickCoords={onDoubleClickCoords}
          onHoverCoords={onHoverCoords}
          onHoverBadge={onHoverBadge}
        />
      ))}
    </group>
  );
};
