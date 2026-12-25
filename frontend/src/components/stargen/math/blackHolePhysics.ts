/**
 * Zook Astro — Black Hole Gravitational Time Dilation Physics
 *
 * Pure domain math modeling coordinate-time speedup (dt_∞ / dτ) experienced by
 * a distant observer relative to a camera descending into a Schwarzschild
 * black hole's gravity well.
 */

export interface BlackHoleTimeDilationState {
  active: boolean;
  /** Coordinate time speedup multiplier dt_∞ / dτ (>= 1.0). */
  factor: number;
  /** Local proper clock rate dτ / dt_∞ (= 1 / factor). */
  properRate: number;
  /** Camera distance from the singularity expressed in multiples of visualRadius. */
  distanceInRs: number;
  bhLabel: string;
  isSMBH: boolean;
}

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

/**
 * Computes the gravitational time dilation multiplier when the camera zooms
 * close to a black hole's event horizon (visualRadius).
 */
export function computeBlackHoleTimeDilation(
  distScene: number,
  visualRadius: number,
  isSMBH: boolean,
  bhLabel: string
): BlackHoleTimeDilationState {
  const safeRadius = Math.max(1e-6, visualRadius);
  const u = Math.max(1.0025, distScene / safeRadius);

  if (u >= 16) {
    return {
      active: false,
      factor: 1,
      properRate: 1,
      distanceInRs: u,
      bhLabel,
      isSMBH,
    };
  }

  const t = clamp((16 - u) / (16 - 1.2), 0, 1);
  const env = t * t * (3 - 2 * t);

  // Schwarzschild factor: dt_∞ / dτ = 1 / sqrt(1 - r_s / r)
  const invSqrt = 1 / Math.sqrt(Math.max(0.0025, 1 - 1 / u));
  // Steep gravity-well / ergosphere artistic boost so close orbits feel dramatic
  const wellScale = Math.pow(16 / Math.max(1.05, u), 2.15) - 1;

  const smbhMult = isSMBH ? 1.5 : 1.0;
  const maxCap = isSMBH ? 250 : 120;
  const rawFactor = 1 + env * (wellScale * 0.42 * smbhMult + (invSqrt - 1) * 8.0);
  const factor = clamp(rawFactor, 1, maxCap);

  return {
    active: factor >= 1.15,
    factor,
    properRate: 1 / factor,
    distanceInRs: u,
    bhLabel,
    isSMBH,
  };
}

/** Formats a time dilation multiplier cleanly (e.g. `3.8×`, `25×`). */
export function formatDilationFactor(factor: number): string {
  const safe = Math.max(1, factor);
  return safe < 10 ? `${safe.toFixed(1)}×` : `${Math.round(safe)}×`;
}

/**
 * Formats effective simulation speed (Earth days/sec) without scientific notation.
 */
export function formatEffectiveSpeedDaysPerSec(daysPerSec: number): string {
  const safe = Math.max(0, daysPerSec);
  if (safe < 10) {
    return Math.abs(safe - Math.round(safe)) > 0.05 ? `${safe.toFixed(1)} d/s` : `${Math.round(safe)} d/s`;
  }
  if (safe < 3652.5) {
    return `${Math.round(safe).toLocaleString()} d/s`;
  }
  const yrPerSec = safe / 365.25;
  return yrPerSec < 100 ? `${yrPerSec.toFixed(1)} yr/s` : `${Math.round(yrPerSec).toLocaleString()} yr/s`;
}
