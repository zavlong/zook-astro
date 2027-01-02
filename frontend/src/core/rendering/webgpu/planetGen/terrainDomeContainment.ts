/**
 * Zook Astro — Mathematical Geodesic Dome-Containment Helpers (CPU Mirror of WGSL)
 *
 * Mirrors the exact hemi-ellipsoidal dome shell profile (`pushDome` in `terrainCityRuralMeshes.ts`)
 * and `clampBuildingHeightToDomes` in `terrainCities.wgsl` so no building roof, spire, or
 * square footprint corner can ever protrude through a smooth LOD0 or faceted LOD1 dome shell.
 */

export const DOME_BASE_Y_OFFSET_NORM = -0.04;
export const DOME_LOD_CHORD_FACTOR = 0.90; // conservative inward chord sag of LOD1 dome shell
export const DOME_HEIGHT_SAFETY_SCALE = 0.88; // vertical faceting & glass margin
export const DOME_CLEARANCE_M = 22.0; // generous air gap between highest spire tip and inner glass
export const DOME_MIN_BUILDING_H_M = 7.5; // cull buildings too close to the dome perimeter skirt
export const BLDG_MAX_Y_NORM = 1.02; // max normalized vertex Y verified in terrainCityMesh.test.ts
export const BLDG_CORNER_RADIUS_FACTOR = 0.78; // outermost corner horizontal radius + safety pad
export const DOME_MAIN_H_RATIO = 0.5;
export const DOME_MAIN_H_MIN_M = 155.0;
export const DOME_SUB_H_RATIO = 0.48;
export const DOME_MIN_SEPARATION_M = 44.0; // minimum ground clearance between separate dome shells
export const DOME_WALL_INNER_PAD_M = 6.0; // inner perimeter exclusion buffer against dome glass
export const DOME_WALL_OUTER_PAD_M = 14.0; // outer perimeter exclusion buffer against dome glass

export interface DomeEnvelope {
  eastM: number;
  northM: number;
  baseY: number;
  radiusM: number;
  heightM: number;
}

/** Deterministic satellite sub-dome radius guaranteed proportional to its parent dome. */
export function resolveCitySubDomeRadius(domeR: number): number {
  if (domeR < 175.0) return 0.0;
  return Math.min(Math.max(72.0, Math.min(175.0, domeR * 0.34)), domeR * 0.42);
}

/** Exact non-overlapping orbital distance between a parent dome and its satellite sub-domes. */
export function resolveSatelliteOrbitDist(domeR: number, subR: number): number {
  return domeR + subR + DOME_MIN_SEPARATION_M;
}

/**
 * Computes the safe maximum world-Y altitude for a building centered at `(posE, posN)` with
 * footprint scale `footM` inside a single hemi-ellipsoidal dome shell.
 * Returns `Infinity` when the building footprint does not overlap the dome.
 * Returns `domeBaseY - 1000` when the building straddles or touches the dome perimeter wall.
 */
export function computeDomeCeilingY(
  posE: number,
  posN: number,
  footM: number,
  domeE: number,
  domeN: number,
  domeBaseY: number,
  domeR: number,
  domeH: number
): number {
  const cornerR = footM * BLDG_CORNER_RADIUS_FACTOR;
  const dist = Math.hypot(posE - domeE, posN - domeN);
  if (dist >= domeR + cornerR + DOME_WALL_OUTER_PAD_M) return Infinity;
  // Strictly reject any building touching or straddling the glass dome perimeter wall
  if (dist > domeR - cornerR - DOME_WALL_INNER_PAD_M) return domeBaseY - 1000;

  const rEff = (dist + cornerR) / DOME_LOD_CHORD_FACTOR;
  if (rEff >= domeR) return domeBaseY - 1000;

  const u = rEff / domeR;
  const domeCurve = Math.sqrt(Math.max(0, 1 - u * u));
  const safeH = domeH * DOME_HEIGHT_SAFETY_SCALE;
  return domeBaseY + (DOME_BASE_Y_OFFSET_NORM + domeCurve) * safeH - DOME_CLEARANCE_M;
}

/**
 * Clamps `desiredH` against the minimum safe ceiling across EVERY overlapping dome envelope.
 * Returns `0` when the building must be culled (cannot fit above `DOME_MIN_BUILDING_H_M`).
 */
export function clampBuildingHeightToDomeEnvelopes(
  posE: number,
  posN: number,
  bldgBaseY: number,
  footM: number,
  desiredH: number,
  domes: ReadonlyArray<DomeEnvelope>
): number {
  let minCeilY = Infinity;
  let overlapped = false;
  for (const d of domes) {
    const ceilY = computeDomeCeilingY(posE, posN, footM, d.eastM, d.northM, d.baseY, d.radiusM, d.heightM);
    if (ceilY < Infinity) {
      overlapped = true;
      if (ceilY < minCeilY) minCeilY = ceilY;
    }
  }
  if (!overlapped) return desiredH;
  const maxAllowedH = (minCeilY - bldgBaseY) / BLDG_MAX_Y_NORM;
  if (maxAllowedH < DOME_MIN_BUILDING_H_M) return 0;
  return Math.min(desiredH, maxAllowedH);
}

/**
 * Returns true if a candidate dome at `(eastM, northM, radiusM)` would overlap or sit closer
 * than `minGapM` to any already-placed dome in `existingDomes`.
 */
export function doesDomeOverlapAny(
  eastM: number,
  northM: number,
  radiusM: number,
  existingDomes: ReadonlyArray<Pick<DomeEnvelope, 'eastM' | 'northM' | 'radiusM'>>,
  minGapM = DOME_MIN_SEPARATION_M
): boolean {
  for (const d of existingDomes) {
    const dist = Math.hypot(eastM - d.eastM, northM - d.northM);
    if (dist < radiusM + d.radiusM + minGapM) return true;
  }
  return false;
}
