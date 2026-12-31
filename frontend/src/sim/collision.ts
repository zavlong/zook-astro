/**
 * Zook Astro — Pure Radial Broadphase + Swept Continuous Collision Detection (CCD)
 *
 * Zero DOM / React / Three.js dependencies.
 * Prevents high-speed brachistochrone ships from tunneling through targets:
 * 1. Broadphase: sort active bodies by mid-step heliocentric radius `rMid` and
 *    prune any pair where `|r1 - r2| > maxStep1 + maxStep2 + radius1 + radius2`.
 * 2. Narrowphase: swept Closest Point of Approach (CPA) in relative frame
 *    without calling `Math.sqrt`.
 */

import { clamp } from '../core/math/mathUtils';

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export type SweptColliderKind = 'ship' | 'planet' | 'moon' | 'dummy';

export interface SweptBodyInput {
  id: string;
  kind: SweptColliderKind;
  factionId?: string;
  targetId?: string | null;
  posPrev: Vec3;
  posNow: Vec3;
  radius: number;
}

export type CollisionEventKind = 'arrival' | 'docking' | 'combat' | 'impact';

export interface CollisionEvent {
  kind: CollisionEventKind;
  aId: string;
  bId: string;
  aKind: SweptColliderKind;
  bKind: SweptColliderKind;
  tHit: number;
  u: number;
  hitPosA: Vec3;
  hitPosB: Vec3;
  closestDistSq: number;
}

export interface CollisionDetectionOptions {
  includePlanetPlanet?: boolean;
}

export interface CollisionDetectionResult {
  events: CollisionEvent[];
  pairsChecked: number;
  pairsPruned: number;
}

export interface SweptCPAResult {
  u: number;
  closestDistSq: number;
}

/**
 * Exact swept Closest Point of Approach between two linearly moving points
 * in `[0, 1]` step time. Uses zero `Math.sqrt` calls.
 */
export function sweptClosestPointOfApproach(
  posAPrev: Vec3,
  posANow: Vec3,
  posBPrev: Vec3,
  posBNow: Vec3
): SweptCPAResult {
  const p0x = posAPrev.x - posBPrev.x;
  const p0y = posAPrev.y - posBPrev.y;
  const p0z = posAPrev.z - posBPrev.z;

  const vRelX = (posANow.x - posAPrev.x) - (posBNow.x - posBPrev.x);
  const vRelY = (posANow.y - posAPrev.y) - (posBNow.y - posBPrev.y);
  const vRelZ = (posANow.z - posAPrev.z) - (posBNow.z - posBPrev.z);

  const vRelSq = vRelX * vRelX + vRelY * vRelY + vRelZ * vRelZ;
  const dot = p0x * vRelX + p0y * vRelY + p0z * vRelZ;
  const u = clamp(-dot / Math.max(vRelSq, 1e-12), 0, 1);

  const dx = p0x + vRelX * u;
  const dy = p0y + vRelY * u;
  const dz = p0z + vRelZ * u;
  return { u, closestDistSq: dx * dx + dy * dy + dz * dz };
}

interface BroadphaseEntry {
  body: SweptBodyInput;
  rMid: number;
  maxStep: number;
  radius: number;
}

function classifyPair(a: SweptBodyInput, b: SweptBodyInput): {
  kind: CollisionEventKind;
  normA: SweptBodyInput;
  normB: SweptBodyInput;
} | null {
  if (a.kind === 'ship' && b.kind === 'ship') {
    const friendly = Boolean(a.factionId && b.factionId && a.factionId === b.factionId);
    return {
      kind: friendly ? 'docking' : 'combat',
      normA: a,
      normB: b,
    };
  }

  // Normalize ship as `normA` when colliding with a planet, moon, or dummy node.
  const ship = a.kind === 'ship' ? a : b.kind === 'ship' ? b : null;
  const other = ship === a ? b : a;
  if (!ship) return null;

  if (ship.targetId && ship.targetId === other.id) {
    return { kind: 'arrival', normA: ship, normB: other };
  }
  if (other.kind === 'dummy') {
    return null;
  }
  return { kind: 'impact', normA: ship, normB: other };
}

/**
 * Runs radial broadphase pruning + swept narrowphase CPA collision detection
 * over the frame interval `[tPrev, tNow]`, returning chronologically sorted events.
 */
export function detectSweptCollisions(
  bodies: readonly SweptBodyInput[],
  tPrev: number,
  tNow: number,
  opts?: CollisionDetectionOptions
): CollisionDetectionResult {
  const n = bodies.length;
  if (n < 2) {
    return { events: [], pairsChecked: 0, pairsPruned: 0 };
  }

  const includePlanetPlanet = Boolean(opts?.includePlanetPlanet);
  const entries: BroadphaseEntry[] = new Array(n);
  let maxGlobalReach = 0;

  for (let i = 0; i < n; i++) {
    const b = bodies[i];
    const rPrev = Math.hypot(b.posPrev.x, b.posPrev.z);
    const rNow = Math.hypot(b.posNow.x, b.posNow.z);
    const rMid = 0.5 * (rPrev + rNow);
    const dx = b.posNow.x - b.posPrev.x;
    const dy = b.posNow.y - b.posPrev.y;
    const dz = b.posNow.z - b.posPrev.z;
    const maxStep = Math.hypot(dx, dy, dz);
    const radius = Math.max(0, b.radius);
    const reach = maxStep + radius;
    if (reach > maxGlobalReach) maxGlobalReach = reach;
    entries[i] = { body: b, rMid, maxStep, radius };
  }

  entries.sort((e1, e2) => e1.rMid - e2.rMid);

  const dt = tNow - tPrev;
  const events: CollisionEvent[] = [];
  let pairsChecked = 0;
  let pairsPruned = 0;

  for (let i = 0; i < n; i++) {
    const a = entries[i];
    const aMaxBreak = a.maxStep + maxGlobalReach + a.radius;
    const aIsShip = a.body.kind === 'ship';

    for (let j = i + 1; j < n; j++) {
      const b = entries[j];
      const dr = b.rMid - a.rMid;

      if (dr > aMaxBreak) {
        pairsPruned += n - j;
        break;
      }
      if (!includePlanetPlanet && !aIsShip && b.body.kind !== 'ship') {
        pairsPruned++;
        continue;
      }
      if (dr > a.maxStep + b.maxStep + a.radius + b.radius) {
        pairsPruned++;
        continue;
      }

      const classified = classifyPair(a.body, b.body);
      if (!classified) {
        pairsPruned++;
        continue;
      }

      pairsChecked++;
      const { normA, normB, kind } = classified;
      const { u, closestDistSq } = sweptClosestPointOfApproach(
        normA.posPrev,
        normA.posNow,
        normB.posPrev,
        normB.posNow
      );
      const rSum = Math.max(0, normA.radius) + Math.max(0, normB.radius);
      if (closestDistSq <= rSum * rSum) {
        const hitPosA: Vec3 = {
          x: normA.posPrev.x + (normA.posNow.x - normA.posPrev.x) * u,
          y: normA.posPrev.y + (normA.posNow.y - normA.posPrev.y) * u,
          z: normA.posPrev.z + (normA.posNow.z - normA.posPrev.z) * u,
        };
        const hitPosB: Vec3 = {
          x: normB.posPrev.x + (normB.posNow.x - normB.posPrev.x) * u,
          y: normB.posPrev.y + (normB.posNow.y - normB.posPrev.y) * u,
          z: normB.posPrev.z + (normB.posNow.z - normB.posPrev.z) * u,
        };
        events.push({
          kind,
          aId: normA.id,
          bId: normB.id,
          aKind: normA.kind,
          bKind: normB.kind,
          tHit: tPrev + u * dt,
          u,
          hitPosA,
          hitPosB,
          closestDistSq,
        });
      }
    }
  }

  events.sort((e1, e2) => {
    if (e1.tHit !== e2.tHit) return e1.tHit - e2.tHit;
    if (e1.aId !== e2.aId) return e1.aId < e2.aId ? -1 : 1;
    if (e1.bId !== e2.bId) return e1.bId < e2.bId ? -1 : 1;
    return 0;
  });

  return { events, pairsChecked, pairsPruned };
}
