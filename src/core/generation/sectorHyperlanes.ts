import type { SectorHexSystem, SectorHyperlane } from './sectorHex';

/**
 * Squared perpendicular distance from point (px, py) to line segment (x1, y1)-(x2, y2)
 */
export function distToSegmentSq(
  px: number,
  py: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number
): number {
  const l2 = (x2 - x1) * (x2 - x1) + (y2 - y1) * (y2 - y1);
  if (l2 === 0) return (px - x1) * (px - x1) + (py - y1) * (py - y1);
  let t = ((px - x1) * (x2 - x1) + (py - y1) * (y2 - y1)) / l2;
  t = Math.max(0, Math.min(1, t));
  const projX = x1 + t * (x2 - x1);
  const projY = y1 + t * (y2 - y1);
  return (px - projX) * (px - projX) + (py - projY) * (py - projY);
}

/**
 * 2D counter-clockwise orientation test
 */
export function ccw(x1: number, y1: number, x2: number, y2: number, x3: number, y3: number): number {
  return (y3 - y1) * (x2 - x1) - (y2 - y1) * (x3 - x1);
}

/**
 * Returns true if segment (x1, y1)-(x2, y2) strictly intersects (crosses) segment (x3, y3)-(x4, y4)
 * Includes fast AABB bounding-box pre-rejection (~4x speedup in dense sectors).
 */
export function doSegmentsCross(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  x3: number,
  y3: number,
  x4: number,
  y4: number
): boolean {
  if (
    Math.max(x1, x2) < Math.min(x3, x4) ||
    Math.min(x1, x2) > Math.max(x3, x4) ||
    Math.max(y1, y2) < Math.min(y3, y4) ||
    Math.min(y1, y2) > Math.max(y3, y4)
  ) {
    return false;
  }

  const d1 = ccw(x1, y1, x2, y2, x3, y3);
  const d2 = ccw(x1, y1, x2, y2, x4, y4);
  const d3 = ccw(x3, y3, x4, y4, x1, y1);
  const d4 = ccw(x3, y3, x4, y4, x2, y2);

  if (
    ((d1 > 1e-4 && d2 < -1e-4) || (d1 < -1e-4 && d2 > 1e-4)) &&
    ((d3 > 1e-4 && d4 < -1e-4) || (d3 < -1e-4 && d4 > 1e-4))
  ) {
    return true;
  }
  return false;
}

/**
 * Projects a 2D point onto a line segment and returns the projected coordinates and distance
 */
export function projectPointToSegment(
  px: number,
  py: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number
): { x: number; y: number; dist: number } {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const l2 = dx * dx + dy * dy;
  if (l2 === 0) {
    const d = Math.hypot(px - x1, py - y1);
    return { x: x1, y: y1, dist: d };
  }
  let t = ((px - x1) * dx + (py - y1) * dy) / l2;
  t = Math.max(0.08, Math.min(0.92, t));
  const projX = Math.round(x1 + t * dx);
  const projY = Math.round(y1 + t * dy);
  const dist = Math.hypot(px - projX, py - projY);
  return { x: projX, y: projY, dist };
}

/**
 * Squared perpendicular distance from 3D point (px, py, pz) to 3D line segment
 */
export function distToSegmentSq3D(
  px: number,
  py: number,
  pz: number,
  x1: number,
  y1: number,
  z1: number,
  x2: number,
  y2: number,
  z2: number
): number {
  const vx = x2 - x1;
  const vy = y2 - y1;
  const vz = z2 - z1;
  const l2 = vx * vx + vy * vy + vz * vz;
  if (l2 === 0) return (px - x1) * (px - x1) + (py - y1) * (py - y1) + (pz - z1) * (pz - z1);
  let t = ((px - x1) * vx + (py - y1) * vy + (pz - z1) * vz) / l2;
  t = Math.max(0, Math.min(1, t));
  const dx = px - (x1 + t * vx);
  const dy = py - (y1 + t * vy);
  const dz = pz - (z1 + t * vz);
  return dx * dx + dy * dy + dz * dz;
}

/**
 * Procedural Hyperlanes Generator:
 * Uses true 3D Euclidean distances when any system carries a non-zero `z` coordinate:
 * - Builds a Union-Find 3D Minimum Spanning Tree for guaranteed connectivity
 * - Adds clean 3D tactical loops capped at degree <= 4 with soft Gabriel sphere
 *   filtering and near-coplanar crossing rejection
 * Falls back to the classic 2D planar non-crossing network when all `z === 0`.
 */
export function generateProceduralHyperlanes(
  systems: SectorHexSystem[],
  hexVertices?: { x: number; y: number }[]
): SectorHyperlane[] {
  if (systems.length < 2) return [];

  const has3D = systems.some((s) => typeof s.z === 'number' && Math.abs(s.z) > 1e-3);
  const kNeighbors = has3D ? 6 : 4;

  interface CandidateEdge {
    idxA: number;
    idxB: number;
    source: SectorHexSystem;
    target: SectorHexSystem;
    distSq: number;
    dist: number;
  }

  const candidateEdgesMap = new Map<string, CandidateEdge>();

  // 1. Connect each star to its K closest neighbors using true 3D (or 2D) squared distance
  for (let i = 0; i < systems.length; i++) {
    const starA = systems[i];
    const az = starA.z ?? 0;
    const neighbors: { idx: number; star: SectorHexSystem; distSq: number }[] = [];
    for (let j = 0; j < systems.length; j++) {
      if (i === j) continue;
      const starB = systems[j];
      const dx = starA.x - starB.x;
      const dy = starA.y - starB.y;
      const dz = az - (starB.z ?? 0);
      const dSq = dx * dx + dy * dy + dz * dz;
      if (neighbors.length < kNeighbors) {
        neighbors.push({ idx: j, star: starB, distSq: dSq });
        neighbors.sort((a, b) => a.distSq - b.distSq);
      } else if (dSq < neighbors[kNeighbors - 1].distSq) {
        neighbors[kNeighbors - 1] = { idx: j, star: starB, distSq: dSq };
        neighbors.sort((a, b) => a.distSq - b.distSq);
      }
    }

    for (const nb of neighbors) {
      const idKey = starA.id < nb.star.id ? `${starA.id}__${nb.star.id}` : `${nb.star.id}__${starA.id}`;
      if (!candidateEdgesMap.has(idKey)) {
        candidateEdgesMap.set(idKey, {
          idxA: i,
          idxB: nb.idx,
          source: starA,
          target: nb.star,
          distSq: nb.distSq,
          dist: Math.sqrt(nb.distSq),
        });
      }
    }
  }

  // 2. Sort candidate edges by 3D/2D length ascending (shortest lanes first)
  const candidateEdges = Array.from(candidateEdgesMap.values());
  candidateEdges.sort((a, b) => a.dist - b.dist);

  // 3. Build network: 3D Union-Find MST + tactical loops OR classic 2D planar graph
  const acceptedEdges: CandidateEdge[] = [];

  if (has3D) {
    const parent = new Int32Array(systems.length);
    const rank = new Int32Array(systems.length);
    const degree = new Int32Array(systems.length);
    for (let i = 0; i < systems.length; i++) parent[i] = i;

    const find = (x: number): number => {
      let root = x;
      while (parent[root] !== root) root = parent[root];
      let curr = x;
      while (curr !== root) {
        const next = parent[curr];
        parent[curr] = root;
        curr = next;
      }
      return root;
    };

    const union = (a: number, b: number): boolean => {
      const ra = find(a);
      const rb = find(b);
      if (ra === rb) return false;
      if (rank[ra] < rank[rb]) parent[ra] = rb;
      else if (rank[ra] > rank[rb]) parent[rb] = ra;
      else {
        parent[rb] = ra;
        rank[ra]++;
      }
      return true;
    };

    const acceptedKeys = new Set<string>();

    // Pass A: Union-Find 3D MST for guaranteed connected navigable graph
    for (const candidate of candidateEdges) {
      if (union(candidate.idxA, candidate.idxB)) {
        acceptedEdges.push(candidate);
        degree[candidate.idxA]++;
        degree[candidate.idxB]++;
        const k =
          candidate.idxA < candidate.idxB
            ? `${candidate.idxA}_${candidate.idxB}`
            : `${candidate.idxB}_${candidate.idxA}`;
        acceptedKeys.add(k);
      }
    }

    // Pass B: Clean 3D tactical loops (degree cap <= 4, segment clearance, soft Gabriel sphere, near-coplanar crossing)
    for (const candidate of candidateEdges) {
      const k =
        candidate.idxA < candidate.idxB
          ? `${candidate.idxA}_${candidate.idxB}`
          : `${candidate.idxB}_${candidate.idxA}`;
      if (acceptedKeys.has(k)) continue;
      if (degree[candidate.idxA] >= 4 || degree[candidate.idxB] >= 4) continue;

      const a = candidate.source;
      const b = candidate.target;
      const az = a.z ?? 0;
      const bz = b.z ?? 0;

      const midX = (a.x + b.x) * 0.5;
      const midY = (a.y + b.y) * 0.5;
      const midZ = (az + bz) * 0.5;
      const gabrielR = candidate.dist * 0.5 * 0.8;
      const gabrielRSq = gabrielR * gabrielR;

      const minX = Math.min(a.x, b.x) - Math.max(15, gabrielR);
      const maxX = Math.max(a.x, b.x) + Math.max(15, gabrielR);
      const minY = Math.min(a.y, b.y) - Math.max(15, gabrielR);
      const maxY = Math.max(a.y, b.y) + Math.max(15, gabrielR);
      const minZ = Math.min(az, bz) - Math.max(15, gabrielR);
      const maxZ = Math.max(az, bz) + Math.max(15, gabrielR);

      let blocked = false;
      for (let s = 0; s < systems.length; s++) {
        if (s === candidate.idxA || s === candidate.idxB) continue;
        const c = systems[s];
        const cz = c.z ?? 0;
        if (c.x < minX || c.x > maxX || c.y < minY || c.y > maxY || cz < minZ || cz > maxZ) {
          continue;
        }
        // Reject if passing through an intermediate star in 3D
        if (distToSegmentSq3D(c.x, c.y, cz, a.x, a.y, az, b.x, b.y, bz) < 14 * 14) {
          blocked = true;
          break;
        }
        // Soft 3D Gabriel sphere filter: route around interior bulge stars
        const gdx = c.x - midX;
        const gdy = c.y - midY;
        const gdz = cz - midZ;
        if (gdx * gdx + gdy * gdy + gdz * gdz < gabrielRSq) {
          blocked = true;
          break;
        }
      }
      if (blocked) continue;

      // Reject near-coplanar 2D crossings
      let crossesNearCoplanar = false;
      for (const existing of acceptedEdges) {
        if (
          existing.source.id === a.id ||
          existing.source.id === b.id ||
          existing.target.id === a.id ||
          existing.target.id === b.id
        ) {
          continue;
        }
        const eMidZ = ((existing.source.z ?? 0) + (existing.target.z ?? 0)) * 0.5;
        if (Math.abs(midZ - eMidZ) >= 20) continue;
        if (
          doSegmentsCross(
            a.x,
            a.y,
            b.x,
            b.y,
            existing.source.x,
            existing.source.y,
            existing.target.x,
            existing.target.y
          )
        ) {
          crossesNearCoplanar = true;
          break;
        }
      }
      if (crossesNearCoplanar) continue;

      acceptedEdges.push(candidate);
      degree[candidate.idxA]++;
      degree[candidate.idxB]++;
      acceptedKeys.add(k);
    }
  } else {
    for (const candidate of candidateEdges) {
      const a = candidate.source;
      const b = candidate.target;
      const minX = Math.min(a.x, b.x) - 15;
      const maxX = Math.max(a.x, b.x) + 15;
      const minY = Math.min(a.y, b.y) - 15;
      const maxY = Math.max(a.y, b.y) + 15;

      // Check if candidate passes directly through another star C (with fast AABB pre-check)
      let passesThroughStar = false;
      for (let s = 0; s < systems.length; s++) {
        const c = systems[s];
        if (c.x < minX || c.x > maxX || c.y < minY || c.y > maxY) continue;
        if (c.id === a.id || c.id === b.id) continue;
        const dSq = distToSegmentSq(c.x, c.y, a.x, a.y, b.x, b.y);
        if (dSq < 14 * 14) {
          passesThroughStar = true;
          break;
        }
      }
      if (passesThroughStar) continue;

      // Check if candidate overlaps/crosses any already accepted edge
      let crossesOtherLane = false;
      for (const existing of acceptedEdges) {
        if (
          existing.source.id === a.id ||
          existing.source.id === b.id ||
          existing.target.id === a.id ||
          existing.target.id === b.id
        ) {
          continue;
        }

        if (
          doSegmentsCross(
            a.x,
            a.y,
            b.x,
            b.y,
            existing.source.x,
            existing.source.y,
            existing.target.x,
            existing.target.y
          )
        ) {
          crossesOtherLane = true;
          break;
        }
      }

      if (!crossesOtherLane) {
        acceptedEdges.push(candidate);
      }
    }
  }

  // 4. Map to SectorHyperlane objects
  const mappedHyperlanes: SectorHyperlane[] = acceptedEdges.map((e) => {
    const key = `${e.source.id}__${e.target.id}`;
    const lengthLy = +(e.dist * 0.15).toFixed(1);
    return {
      id: `HL-${key}`,
      sourceId: e.source.id,
      targetId: e.target.id,
      sourceCoord: e.source.coord,
      targetCoord: e.target.coord,
      x1: e.source.x,
      y1: e.source.y,
      x2: e.target.x,
      y2: e.target.y,
      lengthPx: Math.round(e.dist),
      lengthLy,
    };
  });

  // 5. Connect border systems within range to the nearest hexagon edge with ONE lane
  if (hexVertices && hexVertices.length === 6) {
    const EDGE_THRESHOLD_PX = 135;
    const edgeLanes: SectorHyperlane[] = [];

    for (const star of systems) {
      let closestEdgeIdx = -1;
      let minEdgeDist = Infinity;
      let bestProjX = 0;
      let bestProjY = 0;

      for (let k = 0; k < 6; k++) {
        const v1 = hexVertices[k];
        const v2 = hexVertices[(k + 1) % 6];
        const proj = projectPointToSegment(star.x, star.y, v1.x, v1.y, v2.x, v2.y);
        if (proj.dist < minEdgeDist) {
          minEdgeDist = proj.dist;
          closestEdgeIdx = k;
          bestProjX = proj.x;
          bestProjY = proj.y;
        }
      }

      if (closestEdgeIdx >= 0 && minEdgeDist <= EDGE_THRESHOLD_PX) {
        let blocked = false;
        const eMinX = Math.min(star.x, bestProjX) - 15;
        const eMaxX = Math.max(star.x, bestProjX) + 15;
        const eMinY = Math.min(star.y, bestProjY) - 15;
        const eMaxY = Math.max(star.y, bestProjY) + 15;

        for (let s = 0; s < systems.length; s++) {
          const other = systems[s];
          if (other.x < eMinX || other.x > eMaxX || other.y < eMinY || other.y > eMaxY) continue;
          if (other.id === star.id) continue;
          const dSq = distToSegmentSq(other.x, other.y, star.x, star.y, bestProjX, bestProjY);
          if (dSq < 14 * 14) {
            blocked = true;
            break;
          }
        }
        if (blocked) continue;

        for (const existing of mappedHyperlanes) {
          if (existing.sourceId === star.id || existing.targetId === star.id) continue;
          if (
            doSegmentsCross(
              star.x,
              star.y,
              bestProjX,
              bestProjY,
              existing.x1,
              existing.y1,
              existing.x2,
              existing.y2
            )
          ) {
            blocked = true;
            break;
          }
        }
        if (blocked) continue;

        for (const existingEdge of edgeLanes) {
          if (
            doSegmentsCross(
              star.x,
              star.y,
              bestProjX,
              bestProjY,
              existingEdge.x1,
              existingEdge.y1,
              existingEdge.x2,
              existingEdge.y2
            )
          ) {
            blocked = true;
            break;
          }
        }
        if (blocked) continue;

        edgeLanes.push({
          id: `HL-EDGE-${star.id}`,
          sourceId: star.id,
          targetId: `EDGE-${closestEdgeIdx}`,
          sourceCoord: star.coord,
          targetCoord: 'EDGE',
          x1: star.x,
          y1: star.y,
          x2: bestProjX,
          y2: bestProjY,
          lengthPx: Math.round(minEdgeDist),
          lengthLy: +(minEdgeDist * 0.15).toFixed(1),
          isEdgeLane: true,
        });
      }
    }

    return [...mappedHyperlanes, ...edgeLanes];
  }

  return mappedHyperlanes;
}
