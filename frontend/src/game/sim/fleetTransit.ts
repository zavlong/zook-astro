/**
 * Zook Astro: Early Space Age — Free-Space Coordinates & Slowest-Hull ETA Engine
 *
 * Pure headless math module (zero DOM, zero React, zero Three.js).
 * Computes real ecliptic AU transfer distances, slowest-hull effective transit
 * speeds, and departure/arrival gravity-well penalties.
 */

import { clamp } from '../../core/math/mathUtils';
import { SHIP_CLASSES } from './catalog';
import type {
  FleetUnit,
  FleetWaypoint,
  ShipDesign,
  SpaceCoord,
  WorldBody,
} from './types';

export interface TransitEstimate {
  distanceAU: number;
  months: number;
  slowestSpeedAU: number;
  gravityPenaltyMonths: number;
}

export function roundAU(v: number): number {
  return Math.round(v * 1000) / 1000;
}

/**
 * Returns a body's ecliptic (xAU, zAU) coordinate.
 * Moons orbit cleanly near their parent planet (tiny visual/AU offset).
 */
export function getBodyCoordsAU(body: WorldBody, bodies: readonly WorldBody[]): SpaceCoord {
  if (body.parentId) {
    const parent = bodies.find((b) => b.id === body.parentId);
    if (parent) {
      const px = Math.cos(parent.orbitAngleRad) * parent.orbitAU;
      const pz = Math.sin(parent.orbitAngleRad) * parent.orbitAU;
      const moonR = Math.max(0.012, Math.min(0.06, body.orbitAU > 0 ? body.orbitAU : 0.025));
      return {
        xAU: px + Math.cos(body.orbitAngleRad) * moonR,
        zAU: pz + Math.sin(body.orbitAngleRad) * moonR,
      };
    }
  }
  return {
    xAU: Math.cos(body.orbitAngleRad) * body.orbitAU,
    zAU: Math.sin(body.orbitAngleRad) * body.orbitAU,
  };
}

/**
 * Returns a fleet's current ecliptic AU position (body orbit, open space, or mid-transit lerp).
 */
export function getFleetPositionAU(fleet: FleetUnit, bodies: readonly WorldBody[]): SpaceCoord {
  const originAU: SpaceCoord = fleet.spacePos
    ? fleet.spacePos
    : fleet.bodyId
      ? (() => {
          const b = bodies.find((x) => x.id === fleet.bodyId);
          return b ? getBodyCoordsAU(b, bodies) : { xAU: 0, zAU: 0 };
        })()
      : { xAU: 0, zAU: 0 };

  const targetAU: SpaceCoord | null = fleet.targetSpacePos
    ? fleet.targetSpacePos
    : fleet.targetBodyId
      ? (() => {
          const b = bodies.find((x) => x.id === fleet.targetBodyId);
          return b ? getBodyCoordsAU(b, bodies) : null;
        })()
      : null;

  if (targetAU && fleet.transitTotalMonths > 0 && fleet.transitMonthsRemaining > 0) {
    const frac = clamp(
      (fleet.transitTotalMonths - fleet.transitMonthsRemaining) / fleet.transitTotalMonths,
      0,
      1
    );
    return {
      xAU: originAU.xAU + (targetAU.xAU - originAU.xAU) * frac,
      zAU: originAU.zAU + (targetAU.zAU - originAU.zAU) * frac,
    };
  }
  return originAU;
}

/**
 * Effective transit speed in AU/month for a single ship/fleet hull.
 * Uses custom ship design speed when present.
 */
export function getEffectiveHullSpeedAU(
  fleet: Pick<FleetUnit, 'shipClass' | 'designId' | 'isFtl'>,
  shipDesigns: readonly ShipDesign[]
): number {
  const design = fleet.designId ? shipDesigns.find((d) => d.id === fleet.designId) : undefined;
  const raw = design?.speed ?? SHIP_CLASSES[fleet.shipClass]?.transitSpeedTiersPerMonth ?? 1.0;
  // FTL-capable deep-space vessels cruise significantly faster across system AU spans.
  const scale = fleet.isFtl || design?.isFtl ? 1.4 : 0.55;
  return Math.max(0.18, Math.round(raw * scale * 100) / 100);
}

/**
 * Gravity-well departure/arrival penalty expressed in months.
 * Open space (null body) carries zero gravity-well penalty.
 */
export function computeGravityWellPenaltyMonths(
  body: WorldBody | null | undefined,
  isSurfaceManeuver = false
): number {
  if (!body) return 0;
  const orbitPenalty = clamp(
    body.gravityG * 0.35 + (body.isGasOrIceGiant ? 0.6 : 0),
    0.05,
    1.4
  );
  const surfacePenalty = isSurfaceManeuver ? body.gravityG * 0.65 : 0;
  return Math.round((orbitPenalty + surfacePenalty) * 100) / 100;
}

export interface ComputeTransitParams {
  originAU: SpaceCoord;
  targetAU: SpaceCoord;
  originBody: WorldBody | null;
  targetBody: WorldBody | null;
  fleets: readonly Pick<FleetUnit, 'shipClass' | 'designId' | 'isFtl'>[];
  shipDesigns: readonly ShipDesign[];
  arrivalMode?: 'orbit' | 'atmosphere';
  departureFromSurface?: boolean;
  distanceOverrideAU?: number;
}

/**
 * Computes exact ETA (months) and distance (AU) using the **slowest hull's** effective
 * transit speed plus departure & arrival gravity-well penalties.
 */
export function computeTransitEstimate(params: ComputeTransitParams): TransitEstimate {
  const rawDist = Math.hypot(
    params.targetAU.xAU - params.originAU.xAU,
    params.targetAU.zAU - params.originAU.zAU
  );
  const distanceAU = roundAU(Math.max(0.01, params.distanceOverrideAU ?? rawDist));

  const speeds = params.fleets.map((f) => getEffectiveHullSpeedAU(f, params.shipDesigns));
  const slowestSpeedAU = speeds.length > 0 ? Math.min(...speeds) : 0.55;

  const departPenalty = computeGravityWellPenaltyMonths(
    params.originBody,
    Boolean(params.departureFromSurface)
  );
  const arrivePenalty = computeGravityWellPenaltyMonths(
    params.targetBody,
    params.arrivalMode === 'atmosphere'
  );
  const gravityPenaltyMonths = Math.round((departPenalty + arrivePenalty) * 100) / 100;

  const months = Math.max(1, Math.ceil(distanceAU / slowestSpeedAU + gravityPenaltyMonths));
  return {
    distanceAU,
    months,
    slowestSpeedAU,
    gravityPenaltyMonths,
  };
}

export function formatDistanceAU(distanceAU: number): string {
  const d = Math.max(0, distanceAU);
  return d < 0.2 ? `${d.toFixed(2)} AU` : `${d.toFixed(1)} AU`;
}

export function formatEtaBadge(months: number, distanceAU: number): string {
  const m = Math.max(1, Math.round(months));
  return `${m} mo · ${formatDistanceAU(distanceAU)}`;
}

export function formatSpaceCoordLabel(pos: SpaceCoord): string {
  const fmt = (n: number) => (Math.abs(n) < 0.05 ? '0.0' : n.toFixed(1));
  return `Deep Space (${fmt(pos.xAU)}, ${fmt(pos.zAU)} AU)`;
}

export function waypointsMatch(a: FleetWaypoint, b: FleetWaypoint): boolean {
  if (a.kind !== b.kind) return false;
  if (a.kind === 'body' && b.kind === 'body') return a.bodyId === b.bodyId;
  if (a.kind === 'space' && b.kind === 'space') {
    return Math.hypot(a.xAU - b.xAU, a.zAU - b.zAU) < 0.03;
  }
  return false;
}
