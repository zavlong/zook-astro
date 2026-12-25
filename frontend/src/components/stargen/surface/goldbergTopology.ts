/**
 * Canonical Goldberg Polyhedron topology builder & O(1) unit-vector query.
 */

export interface GoldbergTopologyCell {
  tileId: number;
  isPentagon: boolean;
  unitVec: [number, number, number];
  centerLat: number;
  centerLon: number;
  neighbors: number[];
  neighborAzimuthDeg: number[];
  polygon3D: [number, number, number][];
}

export interface GoldbergTopology {
  frequency: number;
  tileCount: number;
  cells: GoldbergTopologyCell[];
  texelTileId: Uint16Array;
  hiResTileId: Uint16Array;
  hiResIsBorder: Uint8Array;
}

export const DEFAULT_GOLDBERG_FREQ = 7;
let cachedTopology: GoldbergTopology | null = null;

export function normalize3(x: number, y: number, z: number): [number, number, number] {
  const len = Math.hypot(x, y, z) || 1;
  return [x / len, y / len, z / len];
}

export function unitVecToLatLon(v: [number, number, number]): { lat: number; lon: number } {
  const sy = Math.max(-1, Math.min(1, v[1]));
  const lat = (Math.asin(sy) * 180) / Math.PI;
  const lon = (Math.atan2(v[0], v[2]) * 180) / Math.PI;
  return { lat, lon };
}

export function latLonToUnitVec(latDeg: number, lonDeg: number): [number, number, number] {
  const latRad = (latDeg * Math.PI) / 180;
  const lonRad = (lonDeg * Math.PI) / 180;
  const cosLat = Math.cos(latRad);
  return [
    cosLat * Math.sin(lonRad),
    Math.sin(latRad),
    cosLat * Math.cos(lonRad),
  ];
}

export function getCanonicalGoldbergTopology(freq: number = DEFAULT_GOLDBERG_FREQ): GoldbergTopology {
  if (cachedTopology && cachedTopology.frequency === freq) {
    return cachedTopology;
  }

  const icoVerts: [number, number, number][] = [[0, 1, 0]];
  const latRing = Math.atan(0.5);
  const cosR = Math.cos(latRing);
  const sinR = Math.sin(latRing);

  for (let i = 0; i < 5; i++) {
    const lon = (i * 72 * Math.PI) / 180;
    icoVerts.push([cosR * Math.sin(lon), sinR, cosR * Math.cos(lon)]);
  }
  for (let i = 0; i < 5; i++) {
    const lon = ((i * 72 + 36) * Math.PI) / 180;
    icoVerts.push([cosR * Math.sin(lon), -sinR, cosR * Math.cos(lon)]);
  }
  icoVerts.push([0, -1, 0]);

  const icoFaces: [number, number, number][] = [
    [0, 1, 2], [0, 2, 3], [0, 3, 4], [0, 4, 5], [0, 5, 1],
    [1, 6, 2], [2, 6, 7], [2, 7, 3], [3, 7, 8], [3, 8, 4],
    [4, 8, 9], [4, 9, 5], [5, 9, 10], [5, 10, 1], [1, 10, 6],
    [11, 7, 6], [11, 8, 7], [11, 9, 8], [11, 10, 9], [11, 6, 10],
  ];

  const verts: [number, number, number][] = [];
  const isPentagonArr: boolean[] = [];
  const vertKeyMap = new Map<string, number>();

  const getOrAddVert = (x: number, y: number, z: number, isCorner: boolean): number => {
    const [nx, ny, nz] = normalize3(x, y, z);
    const key = `${Math.round(nx * 100000)}_${Math.round(ny * 100000)}_${Math.round(nz * 100000)}`;
    const existing = vertKeyMap.get(key);
    if (existing !== undefined) {
      if (isCorner) isPentagonArr[existing] = true;
      return existing;
    }
    const idx = verts.length;
    verts.push([nx, ny, nz]);
    isPentagonArr.push(isCorner);
    vertKeyMap.set(key, idx);
    return idx;
  };

  const subTris: [number, number, number][] = [];
  for (const [iA, iB, iC] of icoFaces) {
    const A = icoVerts[iA];
    const B = icoVerts[iB];
    const C = icoVerts[iC];
    const gridIdx: number[][] = [];
    for (let r = 0; r <= freq; r++) {
      const row: number[] = [];
      for (let c = 0; c <= freq - r; c++) {
        const u = r / freq;
        const v = c / freq;
        const w = 1 - u - v;
        const isCorner = (r === 0 && c === 0) || (r === freq && c === 0) || (r === 0 && c === freq);
        row.push(getOrAddVert(w * A[0] + u * B[0] + v * C[0], w * A[1] + u * B[1] + v * C[1], w * A[2] + u * B[2] + v * C[2], isCorner));
      }
      gridIdx.push(row);
    }
    for (let r = 0; r < freq; r++) {
      for (let c = 0; c < freq - r; c++) {
        subTris.push([gridIdx[r][c], gridIdx[r + 1][c], gridIdx[r][c + 1]]);
        if (c + 1 < freq - r) {
          subTris.push([gridIdx[r + 1][c], gridIdx[r + 1][c + 1], gridIdx[r][c + 1]]);
        }
      }
    }
  }

  const tileCount = verts.length;
  const neighborSets: Set<number>[] = Array.from({ length: tileCount }, () => new Set<number>());
  const incidentTris: number[][] = Array.from({ length: tileCount }, () => []);

  subTris.forEach(([v0, v1, v2], tIdx) => {
    neighborSets[v0].add(v1); neighborSets[v0].add(v2);
    neighborSets[v1].add(v0); neighborSets[v1].add(v2);
    neighborSets[v2].add(v0); neighborSets[v2].add(v1);
    incidentTris[v0].push(tIdx); incidentTris[v1].push(tIdx); incidentTris[v2].push(tIdx);
  });

  for (let iter = 0; iter < 2; iter++) {
    const nextVerts: [number, number, number][] = verts.map((v) => [...v]);
    for (let i = 0; i < tileCount; i++) {
      if (isPentagonArr[i]) continue;
      let sx = 0, sy = 0, sz = 0;
      neighborSets[i].forEach((nb) => {
        sx += verts[nb][0]; sy += verts[nb][1]; sz += verts[nb][2];
      });
      const count = neighborSets[i].size || 1;
      nextVerts[i] = normalize3(
        verts[i][0] * 0.55 + (sx / count) * 0.45,
        verts[i][1] * 0.55 + (sy / count) * 0.45,
        verts[i][2] * 0.55 + (sz / count) * 0.45
      );
    }
    for (let i = 0; i < tileCount; i++) verts[i] = nextVerts[i];
  }

  const triCentroids: [number, number, number][] = subTris.map(([v0, v1, v2]) =>
    normalize3(verts[v0][0] + verts[v1][0] + verts[v2][0], verts[v0][1] + verts[v1][1] + verts[v2][1], verts[v0][2] + verts[v1][2] + verts[v2][2])
  );

  const cells: GoldbergTopologyCell[] = [];
  for (let i = 0; i < tileCount; i++) {
    const v = verts[i];
    const { lat, lon } = unitVecToLatLon(v);
    const lonRad = (lon * Math.PI) / 180;
    const latRad = (lat * Math.PI) / 180;
    const eEast: [number, number, number] = [Math.cos(lonRad), 0, -Math.sin(lonRad)];
    const eNorth: [number, number, number] = [-Math.sin(latRad) * Math.sin(lonRad), Math.cos(latRad), -Math.sin(latRad) * Math.cos(lonRad)];

    const nbList = Array.from(neighborSets[i]).map((nbId) => {
      const nv = verts[nbId];
      const dx = nv[0] - v[0], dy = nv[1] - v[1], dz = nv[2] - v[2];
      const east = dx * eEast[0] + dy * eEast[1] + dz * eEast[2];
      const north = dx * eNorth[0] + dy * eNorth[1] + dz * eNorth[2];
      return { nbId, angleCCW: Math.atan2(north, east), azDeg: ((Math.atan2(east, north) * 180) / Math.PI + 360) % 360 };
    });
    nbList.sort((a, b) => a.angleCCW - b.angleCCW);

    const polyList = incidentTris[i].map((tIdx) => {
      const tc = triCentroids[tIdx];
      const dx = tc[0] - v[0], dy = tc[1] - v[1], dz = tc[2] - v[2];
      const east = dx * eEast[0] + dy * eEast[1] + dz * eEast[2];
      const north = dx * eNorth[0] + dy * eNorth[1] + dz * eNorth[2];
      return { tc, angleCCW: Math.atan2(north, east) };
    });
    polyList.sort((a, b) => a.angleCCW - b.angleCCW);

    cells.push({
      tileId: i,
      isPentagon: isPentagonArr[i],
      unitVec: v,
      centerLat: +lat.toFixed(2),
      centerLon: +lon.toFixed(2),
      neighbors: nbList.map((n) => n.nbId),
      neighborAzimuthDeg: nbList.map((n) => Math.round(n.azDeg)),
      polygon3D: polyList.map((p) => p.tc),
    });
  }

  const texelTileId = new Uint16Array(360 * 180);
  for (let y = 0; y < 180; y++) {
    const lat = 89.5 - y;
    for (let x = 0; x < 360; x++) {
      const uVec = latLonToUnitVec(lat, x - 179.5);
      let bestId = 0;
      let bestDot = -2;
      for (let i = 0; i < tileCount; i++) {
        const cv = cells[i].unitVec;
        const dot = uVec[0] * cv[0] + uVec[1] * cv[1] + uVec[2] * cv[2];
        if (dot > bestDot) { bestDot = dot; bestId = i; }
      }
      texelTileId[y * 360 + x] = bestId;
    }
  }

  const hiW = 720, hiH = 360;
  const hiResTileId = new Uint16Array(hiW * hiH);
  for (let y = 0; y < hiH; y++) {
    const lat = 90 - ((y + 0.5) / hiH) * 180;
    const baseY = Math.min(179, y >> 1);
    for (let x = 0; x < hiW; x++) {
      const lon = ((x + 0.5) / hiW) * 360 - 180;
      const baseX = Math.min(359, x >> 1);
      const seedTile = texelTileId[baseY * 360 + baseX];
      const uVec = latLonToUnitVec(lat, lon);
      let bestId = seedTile;
      const sv = cells[seedTile].unitVec;
      let bestDot = uVec[0] * sv[0] + uVec[1] * sv[1] + uVec[2] * sv[2];
      const nbs = cells[seedTile].neighbors;
      for (let k = 0; k < nbs.length; k++) {
        const candId = nbs[k];
        const cv = cells[candId].unitVec;
        const dot = uVec[0] * cv[0] + uVec[1] * cv[1] + uVec[2] * cv[2];
        if (dot > bestDot) { bestDot = dot; bestId = candId; }
      }
      hiResTileId[y * hiW + x] = bestId;
    }
  }

  const hiResIsBorder = new Uint8Array(hiW * hiH);
  for (let y = 0; y < hiH; y++) {
    const yDown = Math.min(hiH - 1, y + 1);
    for (let x = 0; x < hiW; x++) {
      const xRight = (x + 1) % hiW;
      const idx = y * hiW + x;
      const t0 = hiResTileId[idx];
      if (t0 !== hiResTileId[y * hiW + xRight] || t0 !== hiResTileId[yDown * hiW + x]) {
        hiResIsBorder[idx] = 1;
      }
    }
  }

  cachedTopology = { frequency: freq, tileCount, cells, texelTileId, hiResTileId, hiResIsBorder };
  return cachedTopology;
}

export function queryGoldbergTileAtUnitVec(
  topology: GoldbergTopology,
  sx: number,
  sy: number,
  sz: number
): { tileId: number; secondTileId: number; borderGap: number } {
  const clampedSy = Math.max(-1, Math.min(1, sy));
  const latDeg = (Math.asin(clampedSy) * 180) / Math.PI;
  const lonDeg = (Math.atan2(sx, sz) * 180) / Math.PI;
  const x = Math.max(0, Math.min(359, Math.floor(((lonDeg + 180) % 360 + 360) % 360)));
  const y = Math.max(0, Math.min(179, Math.floor(90 - latDeg)));

  const seedId = topology.texelTileId[y * 360 + x];
  const cells = topology.cells;

  let bestId = seedId;
  const sv = cells[seedId].unitVec;
  let bestDot = sx * sv[0] + sy * sv[1] + sz * sv[2];
  let secondId = seedId;
  let secondDot = -2;

  const nbs = cells[seedId].neighbors;
  for (let i = 0; i < nbs.length; i++) {
    const cid = nbs[i];
    const cv = cells[cid].unitVec;
    const dot = sx * cv[0] + sy * cv[1] + sz * cv[2];
    if (dot > bestDot) {
      secondDot = bestDot; secondId = bestId; bestDot = dot; bestId = cid;
    } else if (dot > secondDot) {
      secondDot = dot; secondId = cid;
    }
  }

  if (bestId !== seedId) {
    const nbs2 = cells[bestId].neighbors;
    for (let i = 0; i < nbs2.length; i++) {
      const cid = nbs2[i];
      if (cid === bestId) continue;
      const cv = cells[cid].unitVec;
      const dot = sx * cv[0] + sy * cv[1] + sz * cv[2];
      if (dot > bestDot) {
        secondDot = bestDot; secondId = bestId; bestDot = dot; bestId = cid;
      } else if (dot > secondDot) {
        secondDot = dot; secondId = cid;
      }
    }
  }

  return { tileId: bestId, secondTileId: secondId, borderGap: Math.max(0, bestDot - secondDot) };
}
