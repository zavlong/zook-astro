/**
 * Pure float64 Comoving Sun–Planet Synodic Reference Frame math for SystemScene3D.
 * Zero React, zero DOM, zero Three.js dependencies.
 *
 * When locking onto or zooming near a planet (or its moons/stations), rigidly
 * rotates both camera and orbit-target around the host star's Sun–Planet axis
 * so the planet, the Sun, Lagrange points, and co-orbiting dummy planets remain
 * stationary relative to each other in camera space.
 */

import type { System3DBlueprint } from '../generation/system3DLayoutGen';
import type { SelectedMapEntity } from '../types';
import type { OrreryOriginStore, Vec3F64 } from './orreryFloatingOrigin';

export type SynodicFrameMode = 'locked' | 'proximity';

export interface SynodicAnchorInfo {
  bodyKey: string;
  axisPlanetKey: string;
  starKey: string;
  planetLabel: string;
  primaryLabel?: string;
  mode: SynodicFrameMode;
}

export interface SynodicFrameStatus {
  planetLabel: string;
  primaryLabel?: string;
  mode: SynodicFrameMode;
  bodyKey: string;
}

export interface SynodicFrameTracker {
  bodyKey: string | null;
  axisPlanetKey: string | null;
  starKey: string | null;
  lastBodyPos: Vec3F64;
  lastAxisPos: Vec3F64;
  lastStarPos: Vec3F64;
  initialized: boolean;
}

export function createSynodicFrameTracker(): SynodicFrameTracker {
  return {
    bodyKey: null,
    axisPlanetKey: null,
    starKey: null,
    lastBodyPos: { x: 0, y: 0, z: 0 },
    lastAxisPos: { x: 0, y: 0, z: 0 },
    lastStarPos: { x: 0, y: 0, z: 0 },
    initialized: false,
  };
}

export function resetSynodicFrameTracker(tracker: SynodicFrameTracker): void {
  tracker.bodyKey = null;
  tracker.axisPlanetKey = null;
  tracker.starKey = null;
  tracker.initialized = false;
}

/**
 * Branch-cut-free float64 azimuthal angle increment (rad) from `(prevRx, prevRz)`
 * to `(currRx, currRz)` in the XZ orbital plane.
 */
export function computeSynodicDeltaAngle(
  prevRx: number,
  prevRz: number,
  currRx: number,
  currRz: number
): number {
  const prevLenSq = prevRx * prevRx + prevRz * prevRz;
  const currLenSq = currRx * currRx + currRz * currRz;
  if (prevLenSq < 1e-18 || currLenSq < 1e-18) return 0;
  const cross = prevRx * currRz - prevRz * currRx;
  const dot = prevRx * currRx + prevRz * currRz;
  return Math.atan2(cross, dot);
}

/**
 * Rigidly translates `prevBodyPos -> currBodyPos` and rotates both `camW` and `tgtW`
 * about the Y axis through the planet pivot by the Sun–Planet axis delta angle `dTheta`.
 * Preserves Y offsets identically so the camera never introduces artificial roll.
 */
export function applySynodicCameraStep(
  camW: Vec3F64,
  tgtW: Vec3F64,
  prevBodyPos: Readonly<Vec3F64>,
  currBodyPos: Readonly<Vec3F64>,
  prevAxisPos: Readonly<Vec3F64>,
  currAxisPos: Readonly<Vec3F64>,
  prevStarPos: Readonly<Vec3F64>,
  currStarPos: Readonly<Vec3F64>
): number {
  const dTheta = computeSynodicDeltaAngle(
    prevAxisPos.x - prevStarPos.x,
    prevAxisPos.z - prevStarPos.z,
    currAxisPos.x - currStarPos.x,
    currAxisPos.z - currStarPos.z
  );
  const c = Math.cos(dTheta);
  const s = Math.sin(dTheta);

  const camOx = camW.x - prevBodyPos.x;
  const camOy = camW.y - prevBodyPos.y;
  const camOz = camW.z - prevBodyPos.z;
  camW.x = currBodyPos.x + (camOx * c - camOz * s);
  camW.y = currBodyPos.y + camOy;
  camW.z = currBodyPos.z + (camOx * s + camOz * c);

  const tgtOx = tgtW.x - prevBodyPos.x;
  const tgtOy = tgtW.y - prevBodyPos.y;
  const tgtOz = tgtW.z - prevBodyPos.z;
  tgtW.x = currBodyPos.x + (tgtOx * c - tgtOz * s);
  tgtW.y = currBodyPos.y + tgtOy;
  tgtW.z = currBodyPos.z + (tgtOx * s + tgtOz * c);

  return dTheta;
}

/**
 * Resolves the explicit comoving synodic anchor for a locked entity:
 * - Planets & planet-orbiting stations use the **Planet → Sun** axis.
 * - Moons & moon-orbiting stations use the **Moon → Host Planet** axis so
 *   both the moon and its host planet stay stationary relative to each other.
 * - Stars return null so they translate cleanly without artificial rotation.
 */
export function resolveTrackedSynodicAnchor(
  trackedTarget: SelectedMapEntity | null,
  blueprint: Pick<System3DBlueprint, 'zones'>
): SynodicAnchorInfo | null {
  if (
    !trackedTarget ||
    (trackedTarget.kind !== 'planet' &&
      trackedTarget.kind !== 'moon' &&
      trackedTarget.kind !== 'station')
  ) {
    return null;
  }

  const zone = blueprint.zones.find((z) => z.zoneIdx === trackedTarget.zoneIdx);
  const planet = zone?.planets.find((p) => p.bodyIdx === trackedTarget.bodyIdx);
  if (!zone || !planet) return null;

  const axisPlanetKey = `p:${trackedTarget.zoneIdx}:${trackedTarget.bodyIdx}`;
  const starKey = `z:${trackedTarget.zoneIdx}`;

  if (trackedTarget.kind === 'planet') {
    return {
      bodyKey: axisPlanetKey,
      axisPlanetKey,
      starKey,
      planetLabel: planet.label,
      primaryLabel: 'Sun',
      mode: 'locked',
    };
  }

  if (trackedTarget.kind === 'moon') {
    const moonKey = `m:${trackedTarget.zoneIdx}:${trackedTarget.bodyIdx}:${trackedTarget.moonIdx}`;
    const moonLabel = planet.moons?.[trackedTarget.moonIdx]?.moon?.name ?? planet.label;
    return {
      bodyKey: moonKey,
      axisPlanetKey: moonKey,
      starKey: axisPlanetKey,
      planetLabel: moonLabel,
      primaryLabel: planet.label,
      mode: 'locked',
    };
  }

  if (trackedTarget.kind === 'station') {
    if (trackedTarget.moonIdx !== undefined) {
      const moonKey = `m:${trackedTarget.zoneIdx}:${trackedTarget.bodyIdx}:${trackedTarget.moonIdx}`;
      const moonLabel = planet.moons?.[trackedTarget.moonIdx]?.moon?.name ?? planet.label;
      return {
        bodyKey: `stm:${trackedTarget.zoneIdx}:${trackedTarget.bodyIdx}:${trackedTarget.moonIdx}`,
        axisPlanetKey: moonKey,
        starKey: axisPlanetKey,
        planetLabel: moonLabel,
        primaryLabel: planet.label,
        mode: 'locked',
      };
    }
    return {
      bodyKey: `st:${trackedTarget.zoneIdx}:${trackedTarget.bodyIdx}`,
      axisPlanetKey,
      starKey,
      planetLabel: planet.label,
      primaryLabel: 'Sun',
      mode: 'locked',
    };
  }

  return null;
}

/**
 * Automatically selects the closest qualifying planet for a comoving Sun–Planet frame
 * when the camera zooms close to a planet's orbital neighborhood (with hysteresis).
 * Never captures when zoomed close to the host star.
 */
export function resolveProximitySynodicAnchor(
  camW: Readonly<Vec3F64>,
  tgtW: Readonly<Vec3F64>,
  blueprint: Pick<System3DBlueprint, 'zones'>,
  originStore: Pick<OrreryOriginStore, 'getBodyWorldPos'>,
  currentProximityKey: string | null
): SynodicAnchorInfo | null {
  let bestAnchor: SynodicAnchorInfo | null = null;
  let bestScore = Infinity;

  for (const zone of blueprint.zones) {
    const starKey = `z:${zone.zoneIdx}`;
    const starPos = originStore.getBodyWorldPos(starKey) ?? originStore.getBodyWorldPos('s:0');
    const camToStar = starPos
      ? Math.hypot(camW.x - starPos.x, camW.y - starPos.y, camW.z - starPos.z)
      : Infinity;

    const planets = zone.planets;
    for (let i = 0; i < planets.length; i++) {
      const p = planets[i];
      const pKey = `p:${zone.zoneIdx}:${p.bodyIdx}`;
      const pPos = originStore.getBodyWorldPos(pKey);
      if (!pPos) continue;

      let minOrbitGap = Infinity;
      for (let j = 0; j < planets.length; j++) {
        if (i === j) continue;
        const gap = Math.abs(planets[j].orbitRadiusScene - p.orbitRadiusScene);
        if (gap > 1e-6 && gap < minOrbitGap) minOrbitGap = gap;
      }
      if (!Number.isFinite(minOrbitGap)) {
        minOrbitGap = p.orbitRadiusScene * 0.45;
      }

      const engageRadius = Math.min(
        p.orbitRadiusScene * 0.42,
        Math.max(p.visualRadius * 10, Math.min(p.orbitRadiusScene * 0.28, minOrbitGap * 0.44))
      );
      if (engageRadius <= 1e-6) continue;

      const hyst = currentProximityKey === pKey ? 1.28 : 1.0;
      const tgtDist = Math.hypot(tgtW.x - pPos.x, tgtW.y - pPos.y, tgtW.z - pPos.z);
      const camDist = Math.hypot(camW.x - pPos.x, camW.y - pPos.y, camW.z - pPos.z);

      if (
        tgtDist <= engageRadius * hyst &&
        camDist <= engageRadius * 1.85 * hyst &&
        camDist < camToStar * 0.72
      ) {
        const score = tgtDist / engageRadius;
        if (score < bestScore) {
          bestScore = score;
          bestAnchor = {
            bodyKey: pKey,
            axisPlanetKey: pKey,
            starKey,
            planetLabel: p.label,
            primaryLabel: 'Sun',
            mode: 'proximity',
          };
        }
      }
    }
  }

  return bestAnchor;
}
