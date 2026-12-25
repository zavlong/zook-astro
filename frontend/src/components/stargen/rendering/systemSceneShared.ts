/**
 * Shared types, unit sphere geometries, entity matching, and lazy equirectangular
 * texture streaming hook for SystemScene3D.
 */

import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import type {
  RealisticPlanetBody,
  RealisticPlanetaryZone,
  RealisticStarSystemResult,
} from '../../../core/data/starSystemData';
import type { RealisticMoon, RealisticStarNode } from '../../../types/astrophysics';
import type { TSLOrreryPlanetHandle } from '../../../core/rendering/webgpu';
import type { System3DBlueprint, System3DScaleMode } from '../generation/system3DLayoutGen';
import {
  type OrreryBodyTexturePack,
  getCachedOrreryBodyTexturePack,
  scheduleOrreryTexture,
} from './orreryPlanetTextures';
import type { SelectedMapEntity } from '../types';
import type { PlanetClaimInfo } from './OrbitalStation3D';
import type { BlackHoleTimeDilationState } from '../math/blackHolePhysics';

export type System3DCameraPreset = 'oblique' | 'top' | 'edge';

export interface HoveredSystemBody {
  kind: 'star' | 'planet' | 'moon' | 'belt' | 'station';
  name: string;
  sublabel: string;
  colorHex: string;
  distanceAU?: number;
  periodDays?: number;
  tempK?: number;
  massLabel?: string;
  radiusLabel?: string;
  badges?: string[];
  stationStats?: {
    population: string;
    techLabel: string;
    gdp: string;
    stability: string;
    empireName: string;
    designation: string;
  };
}

export interface SystemScene3DProps {
  systemResult: RealisticStarSystemResult;
  blueprint: System3DBlueprint;
  scaleMode: System3DScaleMode;
  isPlaying: boolean;
  speedDaysPerSec: number;
  showOrbits: boolean;
  showBelts: boolean;
  showHZ: boolean;
  selectedEntity: SelectedMapEntity | null;
  trackedTarget: SelectedMapEntity | null;
  cameraPreset: System3DCameraPreset;
  presetNonce: number;
  onHoverBody: (body: HoveredSystemBody | null) => void;
  onSelectEntity: (entity: SelectedMapEntity) => void;
  onTrackEntity: (entity: SelectedMapEntity) => void;
  onClearTrack?: () => void;
  getPlanetClaimInfo?: (
    b: RealisticPlanetBody,
    zoneIdx: number,
    bIdx: number,
    moonIdx?: number
  ) => PlanetClaimInfo | null;
  onTimeDilationChange?: (state: BlackHoleTimeDilationState | null) => void;
}

export const UNIT_SPHERE_PLANET = new THREE.SphereGeometry(1, 64, 48);
export const UNIT_SPHERE_STAR = new THREE.SphereGeometry(1, 40, 32);
export const UNIT_SPHERE_MED = new THREE.SphereGeometry(1, 36, 28);
export const UNIT_SPHERE_SMALL = new THREE.SphereGeometry(1, 28, 22);
export const UNIT_SPHERE_PICK = new THREE.SphereGeometry(1, 12, 10);

export function entityMatches(a: SelectedMapEntity | null, b: SelectedMapEntity): boolean {
  if (!a || a.kind !== b.kind) return false;
  if (a.kind === 'star' && b.kind === 'star') return a.starIdx === b.starIdx;
  if (a.kind === 'planet' && b.kind === 'planet')
    return a.zoneIdx === b.zoneIdx && a.bodyIdx === b.bodyIdx;
  if (a.kind === 'moon' && b.kind === 'moon')
    return a.zoneIdx === b.zoneIdx && a.bodyIdx === b.bodyIdx && a.moonIdx === b.moonIdx;
  if (a.kind === 'station' && b.kind === 'station')
    return a.zoneIdx === b.zoneIdx && a.bodyIdx === b.bodyIdx && a.moonIdx === b.moonIdx;
  return false;
}

function applyPackToHandle(
  handle: TSLOrreryPlanetHandle,
  pack: OrreryBodyTexturePack,
  bumpScale: number
): void {
  handle.applyTexturePack(
    pack.albedoMap,
    pack.dataMap,
    pack.width,
    pack.height,
    pack.hasBump ? bumpScale : 0.0
  );
}

interface LazyTextureState {
  hasLo: boolean;
  hasHi: boolean;
  disposed: boolean;
  cancelLo: (() => void) | null;
  cancelHi: (() => void) | null;
  isTracked: boolean;
  tmpCamDir: THREE.Vector3;
  tmpToBody: THREE.Vector3;
}

export function useLazyBodyTexture(params: {
  handle: TSLOrreryPlanetHandle;
  planet: RealisticPlanetBody;
  moon: RealisticMoon | null;
  zone: RealisticPlanetaryZone | undefined;
  stars: RealisticStarNode[];
  bumpScale: number;
  isTracked: boolean;
}): (
  camera: THREE.Camera,
  viewportHeight: number,
  worldPos: THREE.Vector3,
  visualRadius: number
) => void {
  const { handle, planet, moon, zone, stars, bumpScale, isTracked } = params;
  const stateRef = useRef<LazyTextureState>({
    hasLo: false,
    hasHi: false,
    disposed: false,
    cancelLo: null,
    cancelHi: null,
    isTracked,
    tmpCamDir: new THREE.Vector3(),
    tmpToBody: new THREE.Vector3(),
  });
  stateRef.current.isTracked = isTracked;

  useEffect(() => {
    const s = stateRef.current;
    s.hasLo = false;
    s.hasHi = false;
    s.disposed = false;
    if (s.cancelLo) {
      s.cancelLo();
      s.cancelLo = null;
    }
    if (s.cancelHi) {
      s.cancelHi();
      s.cancelHi = null;
    }

    const cachedHi = getCachedOrreryBodyTexturePack(planet, moon, zone, stars, true);
    if (cachedHi) {
      applyPackToHandle(handle, cachedHi, bumpScale);
      s.hasLo = true;
      s.hasHi = true;
      return () => {
        s.disposed = true;
      };
    }

    const cachedLo = getCachedOrreryBodyTexturePack(planet, moon, zone, stars, false);
    if (cachedLo) {
      applyPackToHandle(handle, cachedLo, bumpScale);
      s.hasLo = true;
    }

    return () => {
      s.disposed = true;
      if (s.cancelLo) {
        s.cancelLo();
        s.cancelLo = null;
      }
      if (s.cancelHi) {
        s.cancelHi();
        s.cancelHi = null;
      }
    };
  }, [handle, planet, moon, zone, stars, bumpScale]);

  return useMemo(
    () =>
      (
        camera: THREE.Camera,
        viewportHeight: number,
        worldPos: THREE.Vector3,
        visualRadius: number
      ) => {
        const s = stateRef.current;
        if (s.hasHi || s.disposed) return;

        const dist = camera.position.distanceTo(worldPos);
        const fovDeg = (camera as THREE.PerspectiveCamera).fov || 46;
        const tanHalfFov = Math.tan((fovDeg * Math.PI) / 360);
        const diameterPx =
          dist > 1e-6 ? (visualRadius * viewportHeight) / (dist * tanHalfFov) : 9999;

        camera.getWorldDirection(s.tmpCamDir);
        s.tmpToBody.subVectors(worldPos, camera.position);
        const inView =
          dist < visualRadius * 8 ||
          s.tmpToBody.dot(s.tmpCamDir) / Math.max(1e-6, dist) > 0.35;
        const tracked = s.isTracked;

        const wantLo = tracked || (inView && diameterPx >= 56);
        const dropLo = !tracked && (!inView || diameterPx < 36);
        if (!s.hasLo && wantLo && !s.cancelLo) {
          s.cancelLo = scheduleOrreryTexture(
            planet,
            moon,
            zone,
            stars,
            {
              highRes: false,
              priorityScore: (tracked ? 10000 : 1000) + Math.min(900, diameterPx),
            },
            (pack) => {
              s.cancelLo = null;
              s.hasLo = true;
              if (!s.disposed && !s.hasHi) {
                applyPackToHandle(handle, pack, bumpScale);
              }
            }
          );
        } else if (dropLo && s.cancelLo) {
          s.cancelLo();
          s.cancelLo = null;
        }

        const wantHi = s.hasLo && (tracked || (inView && diameterPx >= 110));
        const dropHi = !tracked && (!inView || diameterPx < 76);
        if (!s.hasHi && wantHi && !s.cancelHi) {
          s.cancelHi = scheduleOrreryTexture(
            planet,
            moon,
            zone,
            stars,
            {
              highRes: true,
              priorityScore: (tracked ? 500 : 0) + Math.min(450, diameterPx),
            },
            (pack) => {
              s.cancelHi = null;
              s.hasLo = true;
              s.hasHi = true;
              if (s.cancelLo) {
                s.cancelLo();
                s.cancelLo = null;
              }
              if (!s.disposed) {
                applyPackToHandle(handle, pack, bumpScale);
              }
            }
          );
        } else if (dropHi && s.cancelHi) {
          s.cancelHi();
          s.cancelHi = null;
        }
      },
    [handle, planet, moon, zone, stars, bumpScale]
  );
}
