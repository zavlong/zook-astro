/**
 * Zook Astro — GPU Spawn Coordinate Solver for `?splatDebug=1` Presets
 *
 * Extracted from `splatDebugPresets.ts` to keep both files cleanly under 500 lines.
 */

import {
  latLonDegToDir3D,
  queryPlanetPointsBatchGpu,
  type PlanetParams,
  type PlanetVisualPalette,
} from '../planetGen';

const FOREST_SAMPLE_LATS = [-44, -32, -20, -8, 8, 20, 32, 44] as const;
const FOREST_SAMPLE_LON_STEPS = 24;

export const FOREST_SAMPLE_POINTS: ReadonlyArray<{
  lat: number;
  lon: number;
  dir: readonly [number, number, number];
}> = (() => {
  const pts: Array<{ lat: number; lon: number; dir: readonly [number, number, number] }> = [];
  for (const lat of FOREST_SAMPLE_LATS) {
    for (let i = 0; i < FOREST_SAMPLE_LON_STEPS; i++) {
      const lon = -180 + i * (360 / FOREST_SAMPLE_LON_STEPS);
      pts.push({ lat, lon, dir: latLonDegToDir3D(lat, lon) });
    }
  }
  return pts;
})();

export interface SpawnCoords {
  lat: number;
  lon: number;
}

/**
 * Resolves high-precision spawn coordinates for `SplatDebugView` presets using batched GPU queries:
 *  - `wantCoast && hasSea`: 9-round binary-search shoreline solver on adjacent South→North
 *    (warm dry land → ocean) grid pairs plus an open-ocean-North verification batch.
 *  - `isAurora` / `earth`: 12-candidate northern valley flatness probe so skies & ridges read cleanly.
 */
export async function resolvePresetSpawnCoords(
  world: { id: string; spawnHint?: 'forest' | 'coast' | 'equator' },
  params: PlanetParams,
  palette: Pick<PlanetVisualPalette, 'hasLiquid' | 'isNoSurface' | 'freezingPointK'>,
  isCancelled: () => boolean
): Promise<SpawnCoords | null> {
  const samples = await queryPlanetPointsBatchGpu(
    FOREST_SAMPLE_POINTS.map((p) => p.dir),
    params
  );
  if (isCancelled() || !samples || samples.length === 0) return null;

  const seaLevel = params.seaLevel;
  const hasSea = palette.hasLiquid && seaLevel > 0.001;
  const freezingK = palette.freezingPointK > 1 ? palette.freezingPointK : 273.15;
  const isAurora = world.id === 'aurora';
  const isDryRock = world.id === 'martian';
  const isCryo = world.id === 'cryo';
  const minTemp = isCryo ? 265 : isDryRock ? 120 : freezingK + (isAurora ? 4 : 12);
  const wantCoast = world.spawnHint === 'coast';

  let bestScore = -Infinity;
  let fallbackScore = -Infinity;
  let bestCoords: SpawnCoords | null = null;
  let fallbackCoords: SpawnCoords | null = null;
  const auroraCands: Array<{ lat: number; lon: number; score: number }> = [];

  for (let i = 0; i < samples.length; i++) {
    const s = samples[i];
    const pt = FOREST_SAMPLE_POINTS[i];
    if (hasSea && s.elevation <= seaLevel) continue;
    const altNorm = hasSea
      ? (s.elevation - seaLevel) / Math.max(0.01, 1 - seaLevel)
      : s.elevation;
    const hiLatBias = isAurora && Math.abs(pt.lat) >= 32 ? 1.5 : 0.0;
    const dryLowScore = wantCoast
      ? -Math.abs(s.elevation - (seaLevel + 0.015)) + s.moisture * 0.02
      : isDryRock
        ? -Math.abs(altNorm - 0.34)
        : s.moisture - Math.abs(altNorm - 0.16) + hiLatBias;
    if (dryLowScore > fallbackScore) {
      fallbackScore = dryLowScore;
      fallbackCoords = { lat: pt.lat, lon: pt.lon };
    }

    if (
      (isAurora &&
        Math.abs(pt.lat) >= 32 &&
        altNorm >= 0.02 &&
        altNorm <= 0.16 &&
        s.temperatureK > freezingK + 2) ||
      (world.id === 'earth' &&
        Math.abs(pt.lat) <= 44 &&
        altNorm >= 0.06 &&
        altNorm <= 0.24 &&
        s.temperatureK > minTemp)
    ) {
      auroraCands.push({
        lat: pt.lat,
        lon: pt.lon,
        score: s.moisture * 2.0 - altNorm * 3.0,
      });
    }

    if (wantCoast) {
      if (
        hasSea &&
        s.elevation > seaLevel + 0.002 &&
        s.elevation < seaLevel + 0.028 &&
        s.temperatureK > minTemp &&
        s.moisture > bestScore
      ) {
        bestScore = s.moisture;
        bestCoords = { lat: pt.lat, lon: pt.lon };
      }
    } else if (
      s.elevation > seaLevel + 0.03 &&
      altNorm >= (isAurora ? 0.04 : isDryRock ? 0.18 : 0.08) &&
      altNorm <= (isDryRock ? 0.56 : 0.28) &&
      s.temperatureK > minTemp
    ) {
      const score = isDryRock ? -Math.abs(altNorm - 0.36) : s.moisture + hiLatBias;
      if (score > bestScore) {
        bestScore = score;
        bestCoords = { lat: pt.lat, lon: pt.lon };
      }
    }
  }

  let chosen = bestCoords ?? fallbackCoords;

  // 1) Ocean-facing coastal shoreline solver (9-round GPU binary search)
  if (wantCoast && hasSea) {
    const pairs: Array<{ latLo: number; latHi: number; lon: number; score: number }> = [];
    const numRows = FOREST_SAMPLE_LATS.length;
    const numCols = FOREST_SAMPLE_LON_STEPS;
    for (let row = 0; row < numRows - 1; row++) {
      for (let col = 0; col < numCols; col++) {
        const sIdx = row * numCols + col;
        const nIdx = (row + 1) * numCols + col;
        if (nIdx >= samples.length) continue;
        const south = samples[sIdx];
        const north = samples[nIdx];
        const cryoTempOk = !isCryo || (south.temperatureK >= 266 && south.temperatureK <= 278);
        if (
          south.elevation > seaLevel + 0.004 &&
          south.temperatureK > minTemp &&
          cryoTempOk &&
          north.elevation < seaLevel - 0.004
        ) {
          const southPt = FOREST_SAMPLE_POINTS[sIdx];
          const northPt = FOREST_SAMPLE_POINTS[nIdx];
          const score = (Math.abs(southPt.lat) <= 40 ? 1 : 0) + south.moisture;
          pairs.push({ latLo: southPt.lat, latHi: northPt.lat, lon: southPt.lon, score });
        }
      }
    }

    if (pairs.length > 0) {
      pairs.sort((a, b) => b.score - a.score);
      const active = pairs.slice(0, 12);
      let bisectOk = true;
      for (let round = 0; round < 9; round++) {
        const midDirs = active.map((p) => latLonDegToDir3D(0.5 * (p.latLo + p.latHi), p.lon));
        const midSamples = await queryPlanetPointsBatchGpu(midDirs, params);
        if (isCancelled()) return null;
        if (!midSamples || midSamples.length !== active.length) {
          bisectOk = false;
          break;
        }
        for (let j = 0; j < active.length; j++) {
          const mid = 0.5 * (active[j].latLo + active[j].latHi);
          if (midSamples[j].elevation > seaLevel + 0.0020) {
            active[j].latLo = mid;
          } else {
            active[j].latHi = mid;
          }
        }
      }

      if (bisectOk) {
        const edgeOffsets = [0, 0.002, 0.005, 0.007, 0.009, 0.011, 0.014, 0.017, 0.020, 0.024, 0.028] as const;
        const verifyDirs: Array<readonly [number, number, number]> = [];
        for (const p of active) {
          for (const off of edgeOffsets) {
            const lat = Math.min(85, p.latLo + off);
            verifyDirs.push(
              latLonDegToDir3D(lat, p.lon),
              latLonDegToDir3D(Math.min(85, lat + 0.004), p.lon),
              latLonDegToDir3D(Math.min(85, lat + 0.025), p.lon),
              latLonDegToDir3D(Math.min(85, lat + 0.072), p.lon)
            );
          }
        }
        const verifySamples = await queryPlanetPointsBatchGpu(verifyDirs, params);
        if (isCancelled()) return null;
        const stride = edgeOffsets.length * 4;
        if (verifySamples && verifySamples.length === active.length * stride) {
          let strictBest: { coord: SpawnCoords; score: number } | null = null;
          let midBest: { coord: SpawnCoords; score: number } | null = null;
          let looseBest: { coord: SpawnCoords; score: number } | null = null;
          for (let j = 0; j < active.length; j++) {
            let candStrict: { lat: number; score: number } | null = null;
            let candMid: { lat: number; score: number } | null = null;
            let candLoose: { lat: number; score: number } | null = null;
            for (let o = 0; o < edgeOffsets.length; o++) {
              const bi = j * stride + o * 4;
              const cur = verifySamples[bi], n44 = verifySamples[bi + 1];
              const n280 = verifySamples[bi + 2], n800 = verifySamples[bi + 3];
              if (cur.elevation <= seaLevel) break;
              const lat = Math.min(85, active[j].latLo + edgeOffsets[o]);
              const bluffScore = (cur.elevation - n280.elevation) * 200 + cur.moisture * 0.5;
              const isCloseShore =
                cur.elevation > seaLevel + 0.0010 && cur.elevation < seaLevel + 0.0050 &&
                n44.elevation < seaLevel - 0.0012 && n280.elevation < seaLevel - 0.0055;
              if (isCloseShore && n800.elevation < seaLevel - 0.0070) {
                candStrict = { lat, score: bluffScore };
              } else if (isCloseShore) {
                candMid = { lat, score: bluffScore };
              } else if (cur.elevation > seaLevel + 0.0002 && (n280.elevation < seaLevel || n800.elevation < seaLevel)) {
                const fb =
                  (cur.elevation - Math.min(n280.elevation, n800.elevation)) * 200 +
                  cur.moisture * 0.5 + (n44.elevation < seaLevel ? 1.0 : 0) + (n800.elevation < seaLevel ? 0.5 : 0);
                candLoose = { lat, score: fb };
              }
            }
            const lon = active[j].lon;
            if (candStrict && (!strictBest || candStrict.score > strictBest.score)) strictBest = { coord: { lat: candStrict.lat, lon }, score: candStrict.score };
            if (candMid && (!midBest || candMid.score > midBest.score)) midBest = { coord: { lat: candMid.lat, lon }, score: candMid.score };
            if (candLoose && (!looseBest || candLoose.score > looseBest.score)) looseBest = { coord: { lat: candLoose.lat, lon }, score: candLoose.score };
          }
          chosen = strictBest?.coord ?? midBest?.coord ?? looseBest?.coord ?? chosen;
        }
      }
    }
  }

  // 2) Flat unobstructed northern valley solver for Aurora and Temperate Earth presets
  if ((isAurora || world.id === 'earth') && auroraCands.length > 0) {
    auroraCands.sort((a, b) => b.score - a.score);
    const topCands = auroraCands.slice(0, 12);
    const probeDirs: Array<readonly [number, number, number]> = [];
    for (const c of topCands) {
      probeDirs.push(
        latLonDegToDir3D(c.lat, c.lon),
        latLonDegToDir3D(c.lat + 0.012, c.lon),
        latLonDegToDir3D(c.lat + 0.045, c.lon),
        latLonDegToDir3D(c.lat + 0.12, c.lon)
      );
    }
    const probeSamples = await queryPlanetPointsBatchGpu(probeDirs, params);
    if (isCancelled()) return null;
    if (probeSamples && probeSamples.length === topCands.length * 4) {
      let strictBest = -Infinity;
      let strictValley: SpawnCoords | null = null;
      let looseBest = -Infinity;
      let looseValley: SpawnCoords | null = null;
      for (let j = 0; j < topCands.length; j++) {
        const cur = probeSamples[j * 4];
        const n135 = probeSamples[j * 4 + 1];
        const n500 = probeSamples[j * 4 + 2];
        const n1300 = probeSamples[j * 4 + 3];
        const curAltNorm = hasSea
          ? (cur.elevation - seaLevel) / Math.max(0.01, 1 - seaLevel)
          : cur.elevation;
        const baseScore = cur.moisture * 2.0 - curAltNorm * 3.0;
        if (
          n135.elevation <= cur.elevation + 0.0006 &&
          n500.elevation <= cur.elevation + 0.0018 &&
          n1300.elevation <= cur.elevation + 0.0045
        ) {
          if (baseScore > strictBest) {
            strictBest = baseScore;
            strictValley = { lat: topCands[j].lat, lon: topCands[j].lon };
          }
        }
        const rise135 = Math.max(0, n135.elevation - cur.elevation);
        const rise500 = Math.max(0, n500.elevation - cur.elevation);
        const rise1300 = Math.max(0, n1300.elevation - cur.elevation);
        const looseScore = baseScore - (rise135 * 1200 + rise500 * 400 + rise1300 * 160);
        if (looseScore > looseBest) {
          looseBest = looseScore;
          looseValley = { lat: topCands[j].lat, lon: topCands[j].lon };
        }
      }
      chosen = strictValley ?? looseValley ?? chosen;
    }
  }
  if (chosen) {
    if (isAurora) chosen = { lat: chosen.lat, lon: chosen.lon + 0.004 };
    else if (world.id === 'earth') chosen = { lat: chosen.lat, lon: chosen.lon + 0.008 };
  }

  return chosen;
}
