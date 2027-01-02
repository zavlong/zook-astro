/**
 * Zook Astro — Physically-Grounded Thermodynamic Planetary Cloud Regimes
 *
 * Derives continuous volumetric cloud weights, LCL base/top geometry, Bergeron-Findeisen
 * ice-crystal glaciation, and live atmospheric eddy dynamics from planetary climate state:
 *   - Espy Lifting Condensation Level (LCL) sets crisp flat cloud bases from dewpoint depression
 *   - Environmental lapse rate cools rising parcels toward `freezingK`
 *   - Bergeron-Findeisen mixed-phase freezing (`iceFrac`) suppresses liquid puffy cumulus
 *     on cold worlds (`Cryo`, `Mars`, polar latitudes) in favor of fibrous ice cirrus & stratus
 *   - CAPE convective instability fuels towering cauliflower cumulus, anvils, & thermal boiling
 *   - Wind strength & rotation bands drive 3D curl-noise eddy morphing & Ekman altitude shear
 */

export interface GroundCloudRegimeInput {
  moisture: number;
  tempK: number;
  freezingK: number;
  pressureBar: number;
  gravityG: number;
  windStrength: number;
  cloudCoverage: number;
  hasLiquid: boolean;
  isMolten: boolean;
  rotationBands: number;
}

export interface GroundCloudRegime {
  /** `(cumulusWeight, stratusWeight, anvilWeight, cirrusWeight)` */
  regimeA: readonly [number, number, number, number];
  /** `(baseAltKm, topAltKm, erosionStrength, turbulenceScale)` */
  regimeB: readonly [number, number, number, number];
  /** `(iceFrac, updraftSpeed, eddyStrength, windShearRad)` */
  regimeC: readonly [number, number, number, number];
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function mix(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / Math.max(1e-5, edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

export function deriveGroundCloudRegime(input: GroundCloudRegimeInput): GroundCloudRegime {
  const moist = clamp(Number.isFinite(input.moisture) ? input.moisture : 0.45, 0, 1);
  const pBar = Math.max(0, Number.isFinite(input.pressureBar) ? input.pressureBar : 1.0);
  const grav = clamp(Number.isFinite(input.gravityG) ? input.gravityG : 1.0, 0.15, 4.0);
  const wind = clamp(Number.isFinite(input.windStrength) ? input.windStrength : 0.65, 0, 1.8);
  const cov = clamp(Number.isFinite(input.cloudCoverage) ? input.cloudCoverage : 0.45, 0, 1);
  const bands = clamp(Number.isFinite(input.rotationBands) ? input.rotationBands : 3.0, 0, 12);
  const refFreeze = input.freezingK > 1 ? input.freezingK : 273.15;
  const surfTempK = Number.isFinite(input.tempK) ? input.tempK : refFreeze + 15;
  const dTSurf = surfTempK - refFreeze;

  const liquidBoost = input.hasLiquid ? 1.0 : 0.35;
  const dryFactor = 1.0 - smoothstep(0.18, 0.48, moist);
  const humidFactor = smoothstep(0.32, 0.72, moist) * liquidBoost;
  const thinAtmo = 1.0 - smoothstep(0.15, 0.58, pBar);
  const denseAtmo = smoothstep(1.8, 5.5, pBar);
  const stormDrive = clamp(wind / 1.15, 0, 1.4);
  const bandDrive = smoothstep(2.0, 8.0, bands) * 0.25;

  // 1. Espy Lifting Condensation Level (LCL) from relative humidity / dewpoint depression.
  const rh = clamp(moist * (input.hasLiquid ? 1.0 : 0.45), 0.04, 0.98);
  const dewDepK = (1.0 - rh) * 28.0;
  const invGravScale = Math.pow(1.0 / clamp(grav, 0.35, 2.4), 0.48);
  const baseAltKm = clamp(
    (0.125 * dewDepK + 0.72) * mix(0.86, 1.24, clamp(invGravScale - 0.5, 0, 1))
      + thinAtmo * 0.48 - denseAtmo * 0.25,
    1.15,
    3.4
  );

  // 2. Environmental lapse rate cools parcels from surface -> cloud base -> mid-cloud layer.
  const lapseKPerKm = mix(9.2, 6.2, rh) * Math.pow(clamp(grav, 0.35, 2.4), 0.35);
  const cloudBaseTempK = surfTempK - lapseKPerKm * baseAltKm;
  const cloudMidTempK = cloudBaseTempK - lapseKPerKm * 0.72 * 1.25;
  const dTMid = cloudMidTempK - refFreeze;

  // 3. Bergeron-Findeisen mixed-phase & homogeneous ice-crystal glaciation fraction.
  let iceFrac = input.isMolten ? 0.0 : clamp(1.0 - smoothstep(-22.0, 2.0, dTMid), 0.0, 1.0);

  // 4. CAPE convective instability & cloud regime weights.
  const capeNorm = clamp(
    humidFactor * smoothstep(-4, 20, dTSurf)
      * (1.0 - thinAtmo * 0.92) * (1.0 - iceFrac * 0.82) * (1.0 - denseAtmo * 0.28),
    0.0,
    1.0
  );
  const overcastStratus = smoothstep(0.76, 0.95, cov) * 0.75;

  const stratusFloor = 0.04 * (1.0 - thinAtmo * 0.95) * (1.0 - dryFactor * 0.85);
  let cumulusWeight = clamp(capeNorm * 1.08, 0.0, 1.0);
  let stratusWeight = clamp(
    stratusFloor + denseAtmo * 0.70 + ((1.0 - capeNorm) * humidFactor * (0.28 + iceFrac * 0.24) + overcastStratus) * (1.0 - thinAtmo * 0.90),
    0.0,
    0.98
  );
  let anvilWeight = clamp(
    capeNorm * (0.18 + smoothstep(0.42, 0.85, cov) * 0.50 + stormDrive * 0.34),
    0.0,
    0.95
  );
  let cirrusWeight = clamp(
    0.20 + Math.max(dryFactor * 0.88, iceFrac * 0.95, thinAtmo * 1.15) * 0.98 - overcastStratus * 0.42,
    0.14,
    1.35
  );

  if (input.isMolten) {
    // Pyroclastic ash columns & turbulent dark convective towers (never icy)
    iceFrac = 0.0;
    cumulusWeight = clamp(Math.max(cumulusWeight, 0.65), 0.08, 1.0);
    stratusWeight = clamp(Math.max(stratusWeight, 0.36), 0.06, 0.98);
    anvilWeight = clamp(Math.max(anvilWeight, 0.88), 0.0, 0.95);
    cirrusWeight = clamp(cirrusWeight * 0.55, 0.14, 1.35);
  }

  const convDepthKm = (1.65 + capeNorm * 1.75 + anvilWeight * 1.40 - stratusWeight * 0.48 - iceFrac * 0.45) * invGravScale;
  const topAltKm = clamp(baseAltKm + Math.max(1.3, convDepthKm), 3.6, 6.8);

  // Cellular edge erosion & turbulent micro-billow noise scaling.
  const moltenBoost = input.isMolten ? 0.26 : 0.0;
  const erosionStrength = clamp(
    0.34 + stormDrive * 0.22 + dryFactor * 0.10 + bandDrive * 0.35 + moltenBoost,
    0.32,
    0.78
  );
  const turbulenceScale = clamp(
    0.82 + stormDrive * 0.44 + bandDrive * 0.65 + (input.isMolten ? 0.32 : 0.0) + anvilWeight * 0.18,
    0.75,
    1.75
  );

  // 5. Living atmospheric dynamics: thermal updraft boiling, 3D curl eddies & Ekman wind shear.
  const updraftSpeed = clamp(
    0.025 + capeNorm * 0.12 + anvilWeight * 0.08 + (input.isMolten ? 0.10 : 0.0),
    0.02,
    0.28
  );
  const eddyStrength = clamp(
    0.16 + stormDrive * 0.22 + bandDrive * 0.22 + capeNorm * 0.10 + (input.isMolten ? 0.12 : 0.0),
    0.14,
    0.62
  );
  const windShearRad = clamp(
    0.14 + stormDrive * 0.28 + bandDrive * 0.34 + iceFrac * 0.14,
    0.12,
    0.68
  );

  return {
    regimeA: [cumulusWeight, stratusWeight, anvilWeight, cirrusWeight],
    regimeB: [baseAltKm, topAltKm, erosionStrength, turbulenceScale],
    regimeC: [iceFrac, updraftSpeed, eddyStrength, windShearRad],
  };
}
