/**
 * Zook Astro — Planetary Obliquity (Axial Tilt) Climate Physics
 *
 * Pure astrophysics module: ZERO React, ZERO Three.js, ZERO DOM dependencies.
 * Computes exact orbital annual-mean latitudinal insolation, seasonal swing,
 * Hadley/Ferrel/monsoon circulation moisture shifts, and cloud-belt envelopes
 * across the full 0°–180° obliquity range (folding retrograde tilts > 90°).
 */

export interface ObliquityClimateProfile {
  rawTiltDeg: number;
  effectiveObliquityDeg: number;
  tropicLatDeg: number;
  polarCircleLatDeg: number;
  isInvertedInsolation: boolean;
  inversionBlend: number;
  climateRegime: string;
  insolationByDeg: Float32Array; // length 91, indexed by |lat| in integer degrees [0..90]
  seasonalSwingByDeg: Float32Array; // length 91, summer-minus-winter flux amplitude
  minInsol: number;
  maxInsol: number;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / Math.max(1e-6, edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

/**
 * Folds any axial tilt (including retrograde 90°–180° tilts such as Venus ~177°
 * or Uranus ~98°) into the effective climatic obliquity in [0°, 90°].
 */
export function foldEffectiveObliquityDeg(rawTiltDeg: number | undefined | null): number {
  const raw = Number.isFinite(rawTiltDeg) ? (rawTiltDeg as number) : 0;
  const norm = ((raw % 360) + 360) % 360;
  const folded = norm > 180 ? 360 - norm : norm;
  return folded > 90 ? 180 - folded : folded;
}

/**
 * Computes exact annual-mean insolation S(phi, eps) (normalized so global spherical mean = 1.0)
 * via 16-point midpoint quadrature over solar longitude lambda in (0, pi), summing both +delta
 * and -delta hemispheres.
 */
export function computeObliquityClimateProfile(
  rawTiltDeg: number | undefined | null,
  isTidallyLocked: boolean
): ObliquityClimateProfile {
  const raw = Number.isFinite(rawTiltDeg) ? (rawTiltDeg as number) : 0;
  const effectiveObliquityDeg = foldEffectiveObliquityDeg(raw);
  const epsRad = (effectiveObliquityDeg * Math.PI) / 180;
  const sinEps = Math.sin(epsRad);

  const tropicLatDeg = effectiveObliquityDeg;
  const polarCircleLatDeg = 90 - effectiveObliquityDeg;
  const isInvertedInsolation = !isTidallyLocked && effectiveObliquityDeg >= 54;
  const inversionBlend = smoothstep(42, 66, effectiveObliquityDeg);

  const climateRegime = isTidallyLocked
    ? 'Tidally Locked Substellar Climate'
    : effectiveObliquityDeg < 8
    ? 'Zero-Season Steep-Gradient Climate'
    : effectiveObliquityDeg < 35
    ? 'Temperate Three-Cell Seasonal Climate'
    : effectiveObliquityDeg < 54
    ? 'High-Obliquity Extreme-Season Climate'
    : 'Inverted-Insolation Climate (Warm Poles / Cool Equator)';

  const insolationByDeg = new Float32Array(91);
  const seasonalSwingByDeg = new Float32Array(91);
  const N = 16;
  const sinDecls = new Float64Array(N * 2);
  const cosDecls = new Float64Array(N * 2);
  for (let i = 0; i < N; i++) {
    const lambda = ((i + 0.5) / N) * Math.PI;
    const sd = sinEps * Math.sin(lambda);
    const cd = Math.sqrt(Math.max(0, 1 - sd * sd));
    sinDecls[i * 2] = sd;
    cosDecls[i * 2] = cd;
    sinDecls[i * 2 + 1] = -sd;
    cosDecls[i * 2 + 1] = cd;
  }

  let minInsol = Infinity;
  let maxInsol = -Infinity;
  const invPi4 = 4 / Math.PI;
  const invSamples = 1 / (N * 2);

  for (let latDeg = 0; latDeg <= 90; latDeg++) {
    const phi = (latDeg * Math.PI) / 180;
    const sinPhi = Math.sin(phi);
    const cosPhi = Math.cos(phi);
    let sum = 0;
    let sMin = Infinity;
    let sMax = -Infinity;

    for (let k = 0; k < N * 2; k++) {
      const sinD = sinDecls[k];
      const cosD = cosDecls[k];
      const denom = cosPhi * cosD;
      let H0: number;
      if (denom < 1e-9) {
        H0 = sinPhi * sinD > 0 ? Math.PI : 0;
      } else {
        const cosH0 = clamp(-(sinPhi * sinD) / denom, -1, 1);
        H0 = Math.acos(cosH0);
      }
      const sDay = invPi4 * (H0 * sinPhi * sinD + denom * Math.sin(H0));
      sum += sDay;
      if (sDay < sMin) sMin = sDay;
      if (sDay > sMax) sMax = sDay;
    }

    const sMean = sum * invSamples;
    insolationByDeg[latDeg] = sMean;
    seasonalSwingByDeg[latDeg] = Math.max(0, sMax - sMin);
    if (sMean < minInsol) minInsol = sMean;
    if (sMean > maxInsol) maxInsol = sMean;
  }

  return {
    rawTiltDeg: raw,
    effectiveObliquityDeg,
    tropicLatDeg,
    polarCircleLatDeg,
    isInvertedInsolation,
    inversionBlend,
    climateRegime,
    insolationByDeg,
    seasonalSwingByDeg,
    minInsol,
    maxInsol,
  };
}

/**
 * Linearly interpolates the precomputed annual-mean insolation lookup table.
 */
export function sampleObliquityInsolation(profile: ObliquityClimateProfile, absLatDeg: number): number {
  const clamped = clamp(absLatDeg, 0, 90);
  const lo = Math.floor(clamped);
  const hi = Math.min(90, lo + 1);
  const f = clamped - lo;
  return profile.insolationByDeg[lo] * (1 - f) + profile.insolationByDeg[hi] * f;
}

/**
 * Computes obliquity-coupled atmospheric circulation moisture anomaly for non-tidally-locked worlds.
 */
export function computeObliquityCirculationMoisture(
  effAbsLat: number,
  rotHours: number,
  profile: ObliquityClimateProfile
): number {
  const tilt = profile.effectiveObliquityDeg;
  const inv = profile.inversionBlend;

  if (rotHours < 16) {
    // Rapid rotator: alternating Coriolis bands weaken & shift toward polar convergence at extreme tilt
    const zonalBands = Math.cos(((effAbsLat * Math.PI) / 180) * 5.5) * (0.22 * (1 - 0.35 * inv));
    const polarShift =
      Math.exp(-Math.pow((effAbsLat - 70.0) / 16.0, 2)) * 0.16 -
      Math.exp(-Math.pow(effAbsLat / 18.0, 2)) * 0.14;
    return zonalBands + inv * polarShift;
  }

  if (rotHours > 96) {
    // Slow rotator: blend standard equatorial Hadley with inverted pole-to-pole overturning
    const std =
      Math.exp(-Math.pow(effAbsLat / 38.0, 2)) * 0.24 -
      Math.exp(-Math.pow((effAbsLat - 72.0) / 18.0, 2)) * 0.26;
    const invTerm =
      Math.exp(-Math.pow((effAbsLat - 68.0) / 20.0, 2)) * 0.26 -
      Math.exp(-Math.pow(effAbsLat / 26.0, 2)) * 0.26;
    return (1 - inv) * std + inv * invTerm;
  }

  // Standard 3-cell circulation (16h <= rotHours <= 96h) broadened with tilt and inverted above ~54°
  const itczWidth = 10.5 + tilt * 0.22;
  const itczAmp = Math.max(0.14, 0.30 - tilt * 0.0022);
  const hadleyCenter = 22.0 + tilt * 0.28;
  const hadleyWidth = 9.5 + tilt * 0.16;
  const hadleyAmp = Math.max(0.16, 0.38 - tilt * 0.003);
  const ferrelCenter = Math.min(68.0, 49.0 + tilt * 0.22);
  const ferrelWidth = 13.5 + tilt * 0.06;

  const std =
    Math.exp(-Math.pow(effAbsLat / itczWidth, 2)) * itczAmp -
    Math.exp(-Math.pow((effAbsLat - hadleyCenter) / hadleyWidth, 2)) * hadleyAmp +
    Math.exp(-Math.pow((effAbsLat - ferrelCenter) / ferrelWidth, 2)) * 0.18;

  const invTerm =
    -Math.exp(-Math.pow(effAbsLat / 22.0, 2)) * 0.28 +
    Math.exp(-Math.pow((effAbsLat - 68.0) / 18.0, 2)) * 0.26 +
    Math.exp(-Math.pow((effAbsLat - 38.0) / 14.0, 2)) * 0.08;

  return (1 - inv) * std + inv * invTerm;
}

/**
 * Computes obliquity-coupled cloud-belt envelope matching the ITCZ, Hadley subsidence clearing,
 * Ferrel storm tracks, and extreme-tilt polar monsoon convergence.
 */
export function computeObliquityCloudEnvelope(
  effAbsLat: number,
  rotHours: number,
  profile: ObliquityClimateProfile
): number {
  const tilt = profile.effectiveObliquityDeg;
  const inv = profile.inversionBlend;

  if (rotHours > 96) {
    const stdHood =
      0.82 +
      0.22 * Math.exp(-Math.pow(effAbsLat / 28.0, 2)) +
      0.18 * Math.exp(-Math.pow((effAbsLat - 78.0) / 14.0, 2));
    const invHood =
      0.82 +
      0.28 * Math.exp(-Math.pow((effAbsLat - 68.0) / 20.0, 2)) -
      0.20 * Math.exp(-Math.pow(effAbsLat / 24.0, 2));
    return (1 - inv) * stdHood + inv * invHood;
  }

  // Earth-like / general 3-cell envelope
  const itczWidth = 8.5 + tilt * 0.18;
  const itczAmp = Math.max(0.14, 0.36 - tilt * 0.0025);
  const clearCenter = 22.5 + tilt * 0.28;
  const clearWidth = 9.0 + tilt * 0.14;
  const clearAmp = Math.max(0.12, 0.28 - tilt * 0.002);
  const ferrelCenter = Math.min(68.0, 49.0 + tilt * 0.22);
  const ferrelWidth = 14.0 + tilt * 0.06;

  const stdEnv =
    0.76 +
    Math.exp(-Math.pow(effAbsLat / itczWidth, 2)) * itczAmp -
    Math.exp(-Math.pow((effAbsLat - clearCenter) / clearWidth, 2)) * clearAmp +
    Math.exp(-Math.pow((effAbsLat - ferrelCenter) / ferrelWidth, 2)) * 0.26;

  const invEnv =
    0.76 -
    Math.exp(-Math.pow(effAbsLat / 22.0, 2)) * 0.26 +
    Math.exp(-Math.pow((effAbsLat - 68.0) / 18.0, 2)) * 0.32 +
    Math.exp(-Math.pow((effAbsLat - 38.0) / 14.0, 2)) * 0.10;

  return (1 - inv) * stdEnv + inv * invEnv;
}
