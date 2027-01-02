/**
 * Zook Astro — Physical Multi-Wavelength Atmospheric Radiative-Scattering Color Model
 *
 * Computes zenith sky, horizon sky, orbital Rayleigh limb tint, dusk transmission tint,
 * haze factor, and atmospheric opacity from three physical drivers:
 *   1. Atmospheric gas composition (`N2`, `O2`, `Ar`, `CO2`, `H2`, `He`, `H2O`, `CH4`, `NH3`, `SO2`, `H2SO4`, `H2S`, `SO`, `SiO`, `Fe_Mg`, `Na_K`, `CH4_NH3_H2O`)
 *   2. Surface pressure & gravity-scaled column mass (`P / g^0.6`)
 *   3. Host star effective temperature / spectral type (`Teff` Planck blackbody spectrum)
 *
 * Mirrored 1:1 in `backend-go/internal/engines/surface_model/atmosphere_optics.go`.
 */

export interface PhysicalAtmosphereInput {
  pressureBar: number | null | undefined;
  gases?: Record<string, number> | null;
  starTeff?: number;
  gravityG?: number;
  surfaceTempK?: number;
  hasLiquid?: boolean;
  isGasGiant?: boolean;
  isIceGiant?: boolean;
  isSupercritical?: boolean;
  isMoltenWorld?: boolean;
  sudarskyClass?: string | null;
  solventKey?: string | null;
}

export interface PhysicalAtmosphereColors {
  atmoHex: string;
  atmoRgb: [number, number, number];
  skyZenithHex: string;
  skyHorizonHex: string;
  duskTintHex: string;
  hazeFactor: number;
  atmosphereOpacity: number;
}

// Representative visible bands (nm): Red, Green, Blue
const LAMBDA_NM: readonly [number, number, number] = [650, 540, 450];
const HC_OVER_K_NM_K = 1.438777e7;
const SOLAR_TEFF_K = 5778.0;

// 1-bar N2 baseline Rayleigh optical depths at [650, 540, 450] nm
const TAU_RAY_BASE: readonly [number, number, number] = [0.052, 0.109, 0.226];

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function clampByte(v: number): number {
  return Math.max(0, Math.min(255, Math.round(v)));
}

function rgbToHex(r: number, g: number, b: number): string {
  const to2 = (n: number) => clampByte(n).toString(16).padStart(2, '0');
  return `#${to2(r)}${to2(g)}${to2(b)}`;
}

function planckBand(lambdaNm: number, teff: number): number {
  const x = HC_OVER_K_NM_K / (lambdaNm * teff);
  if (x > 80) return 0;
  return 1.0 / (Math.pow(lambdaNm, 5) * (Math.exp(x) - 1.0));
}

/**
 * Evaluates relative Planck blackbody radiance at [650, 540, 450] nm normalized
 * against the Sun (`5778 K`), luminance-normalized, and chromatically adapted
 * so M-dwarfs warm skies toward peach/amber and A/B stars intensify sapphire-violet.
 */
export function evalStarSpectralTint(starTeff: number): [number, number, number] {
  const t = clamp(Number.isFinite(starTeff) && starTeff > 0 ? starTeff : SOLAR_TEFF_K, 2300, 30000);
  const raw: [number, number, number] = [
    planckBand(LAMBDA_NM[0], t) / planckBand(LAMBDA_NM[0], SOLAR_TEFF_K),
    planckBand(LAMBDA_NM[1], t) / planckBand(LAMBDA_NM[1], SOLAR_TEFF_K),
    planckBand(LAMBDA_NM[2], t) / planckBand(LAMBDA_NM[2], SOLAR_TEFF_K),
  ];
  const luma = 0.2126 * raw[0] + 0.7152 * raw[1] + 0.0722 * raw[2];
  const invL = luma > 1e-6 ? 1.0 / luma : 1.0;
  const adapt = 0.28;
  return [
    clamp(raw[0] * invL * (1 - adapt) + adapt, 0.22, 1.85),
    clamp(raw[1] * invL * (1 - adapt) + adapt, 0.22, 1.85),
    clamp(raw[2] * invL * (1 - adapt) + adapt, 0.22, 1.85),
  ];
}

function encodeLinearToRgb(lin: readonly [number, number, number]): [number, number, number] {
  const enc = (c: number) => {
    const v = Math.max(0, c);
    const tone = v / (v + 0.55);
    return clampByte(Math.pow(clamp(tone, 0, 1), 1.0 / 2.2) * 255.0);
  };
  return [enc(lin[0]), enc(lin[1]), enc(lin[2])];
}

function tintBaseRgbByStar(
  baseRgb: readonly [number, number, number],
  starTint: readonly [number, number, number]
): [number, number, number] {
  const toLin = (c: number) => Math.pow(clamp(c / 255.0, 0, 1), 2.2);
  const r = toLin(baseRgb[0]) * starTint[0];
  const g = toLin(baseRgb[1]) * starTint[1];
  const b = toLin(baseRgb[2]) * starTint[2];
  // Soft highlight compression matching perceived planetary albedo under colored stars
  const comp = (x: number) => {
    const y = x / (1.0 + 0.30 * x);
    return clampByte(Math.pow(clamp(y * 1.18, 0, 1), 1.0 / 2.2) * 255.0);
  };
  return [comp(r), comp(g), comp(b)];
}

interface NormalizedGases {
  fN2: number; fO2: number; fAr: number; fCO2: number;
  fH2: number; fHe: number; fH2O: number; fCH4: number;
  fNH3: number; fSO2: number; fSiO: number; fNaK: number;
}

function normalizeGases(gases: Record<string, number> | null | undefined): NormalizedGases {
  const g = (k: string) => {
    const v = gases?.[k];
    return v && Number.isFinite(v) && v > 0 ? v : 0;
  };
  const combo = g('CH4_NH3_H2O');
  let fN2 = g('N2');
  let fO2 = g('O2');
  let fAr = g('Ar');
  let fCO2 = g('CO2');
  let fH2 = g('H2');
  let fHe = g('He');
  let fH2O = g('H2O') + combo * 0.30;
  let fCH4 = g('CH4') + combo * 0.45;
  let fNH3 = g('NH3') + combo * 0.25;
  let fSO2 = g('SO2') + g('H2SO4') + g('H2S') + g('SO');
  let fSiO = g('SiO') + g('Fe_Mg');
  let fNaK = g('Na_K');

  const total = fN2 + fO2 + fAr + fCO2 + fH2 + fHe + fH2O + fCH4 + fNH3 + fSO2 + fSiO + fNaK;
  if (total <= 1e-6) {
    return {
      fN2: 0.78, fO2: 0.21, fAr: 0, fCO2: 0.01,
      fH2: 0, fHe: 0, fH2O: 0, fCH4: 0,
      fNH3: 0, fSO2: 0, fSiO: 0, fNaK: 0,
    };
  }
  const inv = 1.0 / total;
  return {
    fN2: fN2 * inv, fO2: fO2 * inv, fAr: fAr * inv, fCO2: fCO2 * inv,
    fH2: fH2 * inv, fHe: fHe * inv, fH2O: fH2O * inv, fCH4: fCH4 * inv,
    fNH3: fNH3 * inv, fSO2: fSO2 * inv, fSiO: fSiO * inv, fNaK: fNaK * inv,
  };
}

function evalScatteringBand(
  starTint: readonly [number, number, number],
  tauR: readonly [number, number, number],
  tauMie: readonly [number, number, number],
  tauAbs: readonly [number, number, number],
  airmass: number,
  isLimb: boolean
): [number, number, number] {
  const out: [number, number, number] = [0, 0, 0];
  for (let i = 0; i < 3; i++) {
    const tScat = tauR[i] + tauMie[i];
    const tExt = tScat + tauAbs[i];
    const omega = tScat / (tExt + 1e-5);
    const tIn = isLimb ? Math.exp(-0.18 * tauAbs[i]) : Math.exp(-0.42 * tExt);
    const multi = tIn + 0.24 * (1.0 - tIn) * omega;
    out[i] = starTint[i] * omega * (1.0 - Math.exp(-airmass * tExt)) * multi;
  }
  return encodeLinearToRgb(out);
}

export function derivePhysicalAtmosphereColors(input: PhysicalAtmosphereInput): PhysicalAtmosphereColors {
  const isNoSurface = Boolean(input.isGasGiant || input.isIceGiant || input.isSupercritical);
  const pBar = Math.max(0, input.pressureBar ?? (isNoSurface ? 10 : 0));
  const starTeff = input.starTeff ?? SOLAR_TEFF_K;
  const starTint = evalStarSpectralTint(starTeff);
  const tempK = input.surfaceTempK ?? 288;
  const gravityG = clamp(input.gravityG ?? 1.0, 0.25, 3.0);
  const hasLiquid = Boolean(input.hasLiquid);
  const ng = normalizeGases(input.gases);

  // Vacuum / airless worlds
  if (!isNoSurface && pBar <= 0.0015) {
    return {
      atmoHex: '#64748b',
      atmoRgb: [0, 0, 0],
      skyZenithHex: '#020308',
      skyHorizonHex: '#080d1a',
      duskTintHex: '#080d1a',
      hazeFactor: 0.02,
      atmosphereOpacity: 0.0,
    };
  }

  // Gas Giants, Ice Giants & Supercritical Water Worlds
  if (isNoSurface) {
    let baseAtmo: [number, number, number] = [34, 98, 182];
    let baseZenith: [number, number, number] = [32, 68, 118];
    let baseHorizon: [number, number, number] = [132, 168, 206];
    if (input.isSupercritical) {
      baseAtmo = [42, 118, 210];
      baseZenith = [28, 76, 172];
      baseHorizon = [194, 212, 232];
    } else {
      let sClass = input.sudarskyClass || '';
      if (!sClass) {
        if (tempK >= 1400) sClass = 'V';
        else if (tempK >= 900) sClass = 'IV';
        else if (tempK >= 350) sClass = 'III';
        else if (tempK >= 150) sClass = 'II';
        else sClass = 'I';
      }
      if (input.isIceGiant && sClass !== 'III' && sClass !== 'IV' && sClass !== 'V' && tempK < 220) {
        const ch4Boost = clamp(ng.fCH4 * 12.0, 0, 1);
        baseAtmo = [
          Math.round(48 - ch4Boost * 18),
          Math.round(148 + ch4Boost * 36),
          Math.round(212 + ch4Boost * 24),
        ];
        baseZenith = [24, 92, 162];
        baseHorizon = [148, 224, 246];
      } else if (sClass === 'V') {
        baseAtmo = [168, 62, 34];
        baseZenith = [92, 28, 20];
        baseHorizon = [238, 134, 68];
      } else if (sClass === 'IV') {
        baseAtmo = [92, 64, 148];
        baseZenith = [44, 34, 92];
        baseHorizon = [142, 102, 184];
      } else if (sClass === 'III') {
        baseAtmo = [36, 98, 212];
        baseZenith = [22, 68, 168];
        baseHorizon = [118, 172, 242];
      } else if (sClass === 'II') {
        baseAtmo = [46, 114, 198];
        baseZenith = [34, 92, 176];
        baseHorizon = [196, 214, 236];
      } else {
        const nh3Warm = clamp(ng.fNH3 * 8.0, 0, 1);
        baseAtmo = [
          Math.round(196 + nh3Warm * 18),
          Math.round(142 + nh3Warm * 4),
          Math.round(88 - nh3Warm * 12),
        ];
        baseZenith = [98, 72, 54];
        baseHorizon = [226, 190, 144];
      }
    }
    const atmoRgb = tintBaseRgbByStar(baseAtmo, starTint);
    const zenRgb = tintBaseRgbByStar(baseZenith, starTint);
    const horRgb = tintBaseRgbByStar(baseHorizon, starTint);
    const duskRgb = tintBaseRgbByStar([228, 138, 86], starTint);
    return {
      atmoHex: rgbToHex(atmoRgb[0], atmoRgb[1], atmoRgb[2]),
      atmoRgb,
      skyZenithHex: rgbToHex(zenRgb[0], zenRgb[1], zenRgb[2]),
      skyHorizonHex: rgbToHex(horRgb[0], horRgb[1], horRgb[2]),
      duskTintHex: rgbToHex(duskRgb[0], duskRgb[1], duskRgb[2]),
      hazeFactor: input.isSupercritical ? 0.95 : 0.90,
      atmosphereOpacity: 0.78,
    };
  }

  // Solid-surface radiative scattering model
  const rayPol = Math.max(
    0.14,
    1.00 * ng.fN2 + 0.85 * ng.fO2 + 0.82 * ng.fAr + 2.45 * ng.fCO2 +
      0.22 * ng.fH2 + 0.03 * ng.fHe + 0.72 * ng.fH2O + 2.15 * ng.fCH4 +
      1.60 * ng.fNH3 + 2.80 * ng.fSO2 + 1.80 * (ng.fSiO + ng.fNaK)
  );

  const gFac = Math.pow(gravityG, 0.60);
  const pCol = pBar / gFac;
  const pRay = pCol / (1.0 + pCol / 18.0);

  const dustW = !hasLiquid && ng.fCO2 > 0.25 && pBar < 4.0
    ? clamp((ng.fCO2 - 0.25) / 0.55, 0, 1) * clamp(1.0 - Math.max(0, pBar - 1.5) / 2.5, 0, 1)
    : 0;
  const tholinW = !input.isMoltenWorld && tempK < 215 && pBar > 0.25 && (ng.fCH4 + 0.5 * ng.fNH3) > 0.004
    ? clamp(((ng.fCH4 + 0.5 * ng.fNH3) - 0.004) / 0.045, 0, 1) *
      clamp((215 - tempK) / 65, 0, 1) *
      clamp((pBar - 0.25) / 0.8, 0, 1)
    : 0;
  const sulfW = clamp(
    ng.fSO2 > 0.003
      ? Math.max(clamp((ng.fSO2 - 0.003) / 0.025, 0, 1), ng.fSO2 > 0.003 && pBar >= 4.0 ? 0.85 : 0)
      : pBar >= 4.0 && tempK >= 390 && !hasLiquid && ng.fCO2 > 0.4
        ? clamp((pBar - 4.0) / 10.0, 0, 1)
        : 0,
    0,
    1
  );
  const nh3HazeW = clamp(
    (ng.fNH3 > 0.01 ? (ng.fNH3 - 0.01) / 0.09 : 0) + (input.solventKey === 'NH3-H2O' ? 0.65 : 0),
    0,
    1
  );
  const volcW = input.isMoltenWorld ? clamp(0.45 + ng.fSiO * 0.8 + ng.fSO2 * 0.6, 0, 1) : 0;

  const tauR: [number, number, number] = [
    TAU_RAY_BASE[0] * rayPol * pRay,
    TAU_RAY_BASE[1] * rayPol * pRay,
    TAU_RAY_BASE[2] * rayPol * pRay,
  ];

  const o3W = ng.fO2 > 0.01 ? clamp(ng.fO2 / 0.21, 0, 1.4) : 0;
  const ch4Fac = ng.fCH4 * (0.65 + 1.8 * Math.min(4.0, pRay));
  const nh3Fac = ng.fNH3 * (0.60 + Math.min(3.0, pRay));
  const dustFac = dustW * (0.40 + Math.min(1.5, pRay));
  const h2oFac = ng.fH2O * Math.min(3.0, pRay);
  const tauAbs: [number, number, number] = [
    0.10 * o3W + 2.20 * ch4Fac + 0.30 * nh3Fac + 0.04 * sulfW + 0.06 * tholinW + 0.05 * dustFac + 0.35 * ng.fNaK * 2.5 + 0.08 * ng.fSiO * 1.8 + 0.14 * h2oFac + 0.06 * nh3HazeW,
    0.08 * o3W + 0.34 * ch4Fac + 0.12 * nh3Fac + 0.28 * sulfW + 0.48 * tholinW + 0.38 * dustFac + 1.35 * ng.fNaK * 2.5 + 0.42 * ng.fSiO * 1.8 + 0.03 * h2oFac + 0.22 * nh3HazeW,
    0.01 * o3W + 0.02 * ch4Fac + 0.58 * nh3Fac + 1.55 * sulfW + 1.65 * tholinW + 0.92 * dustFac + 0.60 * ng.fNaK * 2.5 + 0.95 * ng.fSiO * 1.8 + 0.005 * h2oFac + 0.68 * nh3HazeW,
  ];

  const baseMie = (hasLiquid ? 0.045 : 0.020) * Math.min(2.2, 0.35 + pRay * 0.65);
  const tauMie: [number, number, number] = [
    baseMie * 1.00 + dustW * 0.55 * 1.00 + tholinW * 1.15 * 1.00 + sulfW * 1.45 * 1.00 + nh3HazeW * 0.55 * 0.98 + volcW * 0.72 * 1.00,
    baseMie * 1.03 + dustW * 0.55 * 0.60 + tholinW * 1.15 * 0.64 + sulfW * 1.45 * 0.88 + nh3HazeW * 0.55 * 0.82 + volcW * 0.72 * 0.54,
    baseMie * 1.08 + dustW * 0.55 * 0.34 + tholinW * 1.15 * 0.24 + sulfW * 1.45 * 0.56 + nh3HazeW * 0.55 * 0.62 + volcW * 0.72 * 0.26,
  ];

  const zenRgb = evalScatteringBand(starTint, tauR, tauMie, tauAbs, 1.0, false);
  const atmoRgb = evalScatteringBand(starTint, tauR, tauMie, tauAbs, 2.2, true);
  const horRgb = evalScatteringBand(starTint, tauR, tauMie, tauAbs, 4.6, false);

  // Dusk forward transmission tint (airmass 9.0 + Mie forward veil)
  const duskLin: [number, number, number] = [0, 0, 0];
  for (let i = 0; i < 3; i++) {
    const tExt = tauR[i] + tauMie[i] + tauAbs[i];
    const trans = Math.exp(-Math.min(6.0, 2.6 * tExt + 0.12 * i));
    const mieGlow = (tauMie[i] / (tauMie[0] + 0.08)) * 0.35;
    duskLin[i] = starTint[i] * (trans * 0.95 + mieGlow);
  }
  const duskRgb = encodeLinearToRgb(duskLin);

  const hazeFactor = clamp(
    0.16 + Math.min(0.45, Math.log10(1 + pCol * 2.5) * 0.32) +
      Math.max(dustW * 0.35, tholinW * 0.52, sulfW * 0.55, nh3HazeW * 0.28, volcW * 0.40),
    0.12,
    0.98
  );
  const atmosphereOpacity = clamp(0.24 + Math.log10(1 + pBar * 3.0) * 0.38, 0.20, 0.82);

  return {
    atmoHex: rgbToHex(atmoRgb[0], atmoRgb[1], atmoRgb[2]),
    atmoRgb,
    skyZenithHex: rgbToHex(zenRgb[0], zenRgb[1], zenRgb[2]),
    skyHorizonHex: rgbToHex(horRgb[0], horRgb[1], horRgb[2]),
    duskTintHex: rgbToHex(duskRgb[0], duskRgb[1], duskRgb[2]),
    hazeFactor,
    atmosphereOpacity,
  };
}
