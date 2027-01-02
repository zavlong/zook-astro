/**
 * Zook Astro — Physical Local Planetary Wind Solver & Formatting
 *
 * Converts dimensionless spherical climate-sim circulation vectors `(windE, windN)`
 * into calibrated physical surface wind speed (`m/s`, `km/h`), meteorological
 * compass direction (16-point FROM bearing), Beaufort descriptor, and
 * air-density-scaled foliage/wave torque `visualWindStrength` (`[0..1.8]`).
 */

export interface LocalWindInput {
  windE: number;
  windN: number;
  pressureBar: number;
  tempK: number;
  rotationBands: number;
  elevationMeters?: number;
  isOcean?: boolean;
  isNoSurface?: boolean;
  planetSeed?: number;
}

export interface LocalWindTelemetry {
  windSpeedMs: number;
  windSpeedKmh: number;
  windDirE: number;
  windDirN: number;
  windBearingDeg: number;
  windCompass: string;
  windBeaufort: string;
  visualWindStrength: number;
}

export interface ClimateWindFeedback {
  windEvapFac: number;
  windEvapTargetFac: number;
  windDryLand: number;
  windChillK: number;
  windCloudBoost: number;
}

const COMPASS_16 = [
  'N', 'NNE', 'NE', 'ENE',
  'E', 'ESE', 'SE', 'SSE',
  'S', 'SSW', 'SW', 'WSW',
  'W', 'WNW', 'NW', 'NNW',
] as const;

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function smoothstep(lo: number, hi: number, x: number): number {
  const t = clamp((x - lo) / Math.max(1e-6, hi - lo), 0, 1);
  return t * t * (3 - 2 * t);
}

function seedFallbackDir(seed = 0): [number, number] {
  let x = (seed >>> 0) + 4127;
  x = Math.imul((x >>> 16) ^ x, 0x45d9f3b);
  x = Math.imul((x >>> 16) ^ x, 0x45d9f3b);
  const ang = (((x >>> 16) ^ x) & 0x00ffffff) / 16777216 * Math.PI * 2;
  return [Math.cos(ang), Math.sin(ang)];
}

export function classifyBeaufort(speedMs: number, isVacuum = false): string {
  if (isVacuum) return 'Vacuum';
  const s = Math.max(0, speedMs);
  if (s < 0.3) return 'Calm';
  if (s < 1.6) return 'Light Air';
  if (s < 3.4) return 'Light Breeze';
  if (s < 5.5) return 'Gentle Breeze';
  if (s < 8.0) return 'Moderate Breeze';
  if (s < 10.8) return 'Fresh Breeze';
  if (s < 13.9) return 'Strong Breeze';
  if (s < 17.2) return 'Near Gale';
  if (s < 20.8) return 'Gale';
  if (s < 24.5) return 'Strong Gale';
  if (s < 28.5) return 'Storm';
  if (s < 32.7) return 'Violent Storm';
  return 'Hurricane';
}

export function bearingToCompass16(bearingDeg: number): string {
  const norm = ((bearingDeg % 360) + 360) % 360;
  const idx = Math.round(norm / 22.5) % 16;
  return COMPASS_16[idx];
}

/**
 * Resolves physical local wind speed, compass bearing, Beaufort label, and
 * air-density-weighted visual torque (`visualWindStrength`) from climate-sim flow.
 */
export function resolveLocalWindFromClimate(input: LocalWindInput): LocalWindTelemetry {
  const pressureBar = Number.isFinite(input.pressureBar) ? Math.max(0, input.pressureBar) : 0;
  const isNoSurface = Boolean(input.isNoSurface);
  const rawE = Number.isFinite(input.windE) ? input.windE : 0;
  const rawN = Number.isFinite(input.windN) ? input.windN : 0;
  const rawMag = Math.hypot(rawE, rawN);
  const [fallbackE, fallbackN] = seedFallbackDir(input.planetSeed);
  const windDirE = rawMag > 1e-4 ? rawE / rawMag : fallbackE;
  const windDirN = rawMag > 1e-4 ? rawN / rawMag : fallbackN;

  if (!isNoSurface && pressureBar < 0.0005) {
    return {
      windSpeedMs: 0,
      windSpeedKmh: 0,
      windDirE,
      windDirN,
      windBearingDeg: 0,
      windCompass: '—',
      windBeaufort: 'Vacuum',
      visualWindStrength: 0,
    };
  }

  const atmoGate = isNoSurface ? 1.0 : smoothstep(0.0005, 0.015, pressureBar);
  const rotBands = Number.isFinite(input.rotationBands) ? input.rotationBands : 3.0;
  const rotScale = isNoSurface
    ? 3.2
    : rotBands >= 4.5
      ? 1.55
      : rotBands <= 0.25
        ? 1.45
        : rotBands <= 1.5
          ? 0.88
          : 1.0;
  const pressureSpeedMod = isNoSurface
    ? 1.0
    : pressureBar > 2.5
      ? clamp(Math.pow(2.5 / pressureBar, 0.35), 0.22, 1.0)
      : 1.0;
  const surfExposure = input.isOcean
    ? 1.18
    : 1.0 + clamp((input.elevationMeters ?? 0) / 6000, 0, 0.42);

  const windSpeedMs = atmoGate * rawMag * 12.5 * rotScale * pressureSpeedMod * surfExposure;
  const windSpeedKmh = windSpeedMs * 3.6;

  // Air-density scaling: thin air barely moves grass/trees even at high speed; dense air exerts strong torque.
  const effP = isNoSurface ? Math.max(1.5, pressureBar || 2.0) : Math.max(0, pressureBar);
  const tempK = Number.isFinite(input.tempK) && input.tempK > 0 ? input.tempK : 288;
  const rhoRatio = clamp((effP / 1.01325) * (288.0 / Math.max(40, tempK)), 0, 12.0);
  const effectiveSpeedMs = windSpeedMs * Math.sqrt(rhoRatio);
  // Vogel aerodynamic drag torque normalized to ~80 km/h (22 m/s) Beaufort Storm gale (1.0).
  const visualWindStrength =
    effectiveSpeedMs <= 0.01 ? 0 : clamp(Math.pow(effectiveSpeedMs / 22.0, 1.55), 0, 1.8);

  // Meteorological FROM-bearing: eastward (+E) blows FROM the West (270° = 'W').
  const windBearingDeg = ((Math.atan2(-windDirE, -windDirN) * 180) / Math.PI + 360) % 360;
  const windCompass = windSpeedMs < 0.3 ? '—' : bearingToCompass16(windBearingDeg);
  const windBeaufort = classifyBeaufort(windSpeedMs, false);

  return {
    windSpeedMs,
    windSpeedKmh,
    windDirE,
    windDirN,
    windBearingDeg,
    windCompass,
    windBeaufort,
    visualWindStrength,
  };
}

/**
 * Pure CPU mirror of the bulk aerodynamic wind feedbacks in `planetClimateSim.wgsl`
 * (`cs_step_atmosphere`): ocean evaporation, dry-land desiccation, highland wind-chill,
 * and storm-band cloud forcing boost.
 */
export function computeClimateWindFeedbackCpu(
  windMag: number,
  humidSupply: number,
  landMask: number,
  altKm: number,
  pScale: number,
  dampRel: number
): ClimateWindFeedback {
  const w = Math.max(0, windMag);
  const h = clamp(humidSupply, 0, 1);
  const l = clamp(landMask, 0, 1);
  const p = clamp(pScale, 0, 1);
  const d = clamp(dampRel, 0, 1.35);

  const windEvapFac = clamp(0.45 + 0.68 * w, 0.3, 1.42);
  const windEvapTargetFac = clamp(0.76 + 0.28 * w, 0.65, 1.18);
  const windDryLand = smoothstep(0.55, 1.35, w) * (1.0 - h) * 0.16 * l * p;
  const windChillK =
    clamp(smoothstep(0.45, 1.35, w) * smoothstep(0.5, 3.8, altKm) * 4.5 * p, 0, 5.5) * d;
  const windCloudBoost = clamp((w - 0.65) * 0.1, 0, 0.09) * h;

  return {
    windEvapFac,
    windEvapTargetFac,
    windDryLand,
    windChillK,
    windCloudBoost,
  };
}

/** Formats local wind concisely for HUD badges, popovers, and status bars. */
export function formatLocalWindCompact(tel?: Partial<LocalWindTelemetry> | null): string {
  if (!tel || tel.windSpeedKmh === undefined || !Number.isFinite(tel.windSpeedKmh)) {
    return '—';
  }
  const beaufort = tel.windBeaufort ?? '';
  if (beaufort === 'Vacuum') {
    return '0 km/h · Vacuum';
  }
  const kmh = Math.round(Math.max(0, tel.windSpeedKmh));
  const compass = tel.windCompass && tel.windCompass !== '—' ? ` ${tel.windCompass}` : '';
  return beaufort ? `${kmh} km/h${compass} · ${beaufort}` : `${kmh} km/h${compass}`;
}
