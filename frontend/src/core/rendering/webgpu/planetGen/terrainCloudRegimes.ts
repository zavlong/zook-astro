/**
 * Zook Astro — Physically-Grounded Planetary Climate Cloud Regimes
 *
 * Maps local planetary climate state (humidity, solvent-relative temperature,
 * surface pressure, gravity, wind strength, rotation bands, volcanic activity)
 * to continuous volumetric cloud weights & altitude geometry so:
 *   - Warm, humid worlds (`Earth`, `Ocean`) form towering billowing cumulus & anvils
 *   - Dry, cold, or thin-atmosphere worlds (`Mars`, `Cryo`, `Golden`) shift to icy cirrus
 *   - Dense high-pressure or cool-damp marine worlds form layered stratocumulus sheets
 *   - Windy/stormy/molten worlds grow noisier, sharper, wind-torn cauliflower turbulence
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
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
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
  const dT = (Number.isFinite(input.tempK) ? input.tempK : refFreeze + 15) - refFreeze;

  const liquidBoost = input.hasLiquid ? 1.0 : 0.35;
  const warmFactor = smoothstep(-2, 18, dT);
  const coldFactor = 1.0 - smoothstep(-2, 14, dT);
  const dryFactor = 1.0 - smoothstep(0.18, 0.48, moist);
  const humidFactor = smoothstep(0.32, 0.72, moist) * liquidBoost;
  const thinAtmo = 1.0 - smoothstep(0.15, 0.58, pBar);
  const denseAtmo = smoothstep(1.8, 5.5, pBar);
  const stormDrive = clamp(wind / 1.15, 0, 1.4);

  // Towering fair-weather & convective cumulus (warm + humid + moderate pressure; ~0 on dry/cold Cryo/Mars)
  const cumulusBase = humidFactor * (0.35 + 0.65 * warmFactor) * (1.0 - thinAtmo * 0.92) * (1.0 - denseAtmo * 0.32);
  let cumulusWeight = clamp(cumulusBase * 1.02, 0.0, 1.0);

  // Layered stratocumulus / altostratus (cool-humid marine, high pressure, or overcast shrouds)
  const coolMarine = coldFactor * smoothstep(0.42, 0.75, moist) * (dT < 6 ? 0.42 : 0.65);
  const overcastStratus = smoothstep(0.76, 0.95, cov) * 0.75;
  let stratusWeight = clamp(0.02 + denseAtmo * 0.72 + coolMarine + overcastStratus, 0.0, 0.98);

  // Deep cumulonimbus anvil towers (warm humid storms or volcanic pyroclastic plumes)
  let anvilWeight = clamp(
    humidFactor * warmFactor * (0.18 + smoothstep(0.42, 0.85, cov) * 0.52 + stormDrive * 0.32) * (1.0 - thinAtmo * 0.9),
    0.0,
    0.95
  );

  // Delicate icy / crystalline high-altitude cirrus (dry, cool, or thin-atmosphere climates)
  const cirrusDriver = Math.max(dryFactor * 0.92, coldFactor * 0.82, thinAtmo * 1.15);
  let cirrusWeight = clamp(0.22 + cirrusDriver * 1.05 - overcastStratus * 0.45, 0.14, 1.35);

  if (input.isMolten) {
    // Pyroclastic ash columns & turbulent dark convective towers
    cumulusWeight = clamp(Math.max(cumulusWeight, 0.62), 0.08, 1.0);
    stratusWeight = clamp(Math.max(stratusWeight, 0.36), 0.06, 0.98);
    anvilWeight = clamp(Math.max(anvilWeight, 0.88), 0.0, 0.95);
    cirrusWeight = clamp(cirrusWeight * 0.55, 0.14, 1.35);
  }

  // Physically-scaled condensation base & convective ceiling (inverse gravity scale)
  const scaleH = Math.pow(1.0 / clamp(grav, 0.4, 2.2), 0.45);
  const baseAltKm = clamp((1.55 + dryFactor * 1.15 + thinAtmo * 0.55 - denseAtmo * 0.30) * mix(0.88, 1.18, clamp(scaleH - 0.5, 0, 1)), 1.4, 3.2);
  const convDepthKm = (1.95 + cumulusWeight * 1.35 + anvilWeight * 1.25 - stratusWeight * 0.55) * scaleH;
  const topAltKm = clamp(baseAltKm + Math.max(1.4, convDepthKm), 3.8, 6.8);

  // Cellular edge erosion & turbulent micro-billow noise scaling
  const bandDrive = smoothstep(2.0, 8.0, bands) * 0.25;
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

  return {
    regimeA: [cumulusWeight, stratusWeight, anvilWeight, cirrusWeight],
    regimeB: [baseAltKm, topAltKm, erosionStrength, turbulenceScale],
  };
}

function mix(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}
