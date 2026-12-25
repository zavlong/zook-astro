/**
 * Flora photosynthetic pigment derivation, liquid solvent sea color palettes,
 * and Clausius-Clapeyron pressure-dependent boiling curve helpers.
 */

import type {
  CrustCompositionPalette,
  FloraPigmentPalette,
  SolventSeaPalette,
} from '../data/surfaceModelData';

/**
 * Determines vegetation/flora pigment colors based on biosphere status, solvent, and host star Teff.
 * Green is ONLY used on worlds with water-based life orbiting F and G type stars (5100 K <= Teff <= 6800 K).
 * Sterile worlds inherit their lowland/basin colors directly from the planetary CrustCompositionPalette.
 */
export function getFloraPigmentPalette(
  hasBiosphere: boolean,
  solventKey: string,
  starTeff: number,
  compositionPalette?: CrustCompositionPalette
): FloraPigmentPalette {
  const isWaterSolvent = solventKey === 'H2O' || solventKey === 'H2O + CO2';

  if (!hasBiosphere) {
    return {
      hasWaterLife: false,
      hasAnyLife: false,
      pigmentName: `None (${compositionPalette?.compositionLabel || 'Sterile Regolith'})`,
      plainsHex: compositionPalette?.lowlandHex || '#8c7355',
      woodlandHex: compositionPalette?.basinHex || '#786248',
      taigaHex: compositionPalette?.steppeHex || '#6c5a49',
      marshHex: compositionPalette?.alluvialHex || '#5e5044',
      lowRgb: compositionPalette?.lowlandRgb || [140, 115, 85],
      highRgb: compositionPalette?.plateauRgb || [120, 98, 72],
    };
  }

  if (!isWaterSolvent) {
    return {
      hasWaterLife: false,
      hasAnyLife: true,
      pigmentName: 'Cryo-Ammonia Polyphenols (Violet-Teal)',
      plainsHex: '#6d328f',
      woodlandHex: '#512373',
      taigaHex: '#38687a',
      marshHex: '#2f5466',
      lowRgb: [109, 50, 143],
      highRgb: [56, 104, 122],
    };
  }

  if (starTeff < 3900) {
    return {
      hasWaterLife: true,
      hasAnyLife: true,
      pigmentName: 'IR-Absorbing Bacteriochlorophyll (M-Star Purple/Black)',
      plainsHex: '#5a2666',
      woodlandHex: '#3d194a',
      taigaHex: '#2a1236',
      marshHex: '#472052',
      lowRgb: [90, 38, 102],
      highRgb: [42, 18, 54],
    };
  } else if (starTeff < 5100) {
    return {
      hasWaterLife: true,
      hasAnyLife: true,
      pigmentName: 'Xanthophyll / Carotenoid Flora (K-Star Amber-Gold)',
      plainsHex: '#b87b28',
      woodlandHex: '#94581e',
      taigaHex: '#784418',
      marshHex: '#8a5a24',
      lowRgb: [184, 123, 40],
      highRgb: [148, 88, 30],
    };
  } else if (starTeff <= 6800) {
    return {
      hasWaterLife: true,
      hasAnyLife: true,
      pigmentName: 'Chlorophyll A/B (F/G-Star Green)',
      plainsHex: '#3d7a42',
      woodlandHex: '#255c2d',
      taigaHex: '#1d462b',
      marshHex: '#1b523e',
      lowRgb: [61, 122, 66],
      highRgb: [37, 92, 45],
    };
  } else {
    return {
      hasWaterLife: true,
      hasAnyLife: true,
      pigmentName: 'UV-Shielding Phycocyanin (A-Star Cyan-Teal)',
      plainsHex: '#2a8c91',
      woodlandHex: '#1e6b73',
      taigaHex: '#19545c',
      marshHex: '#22747a',
      lowRgb: [42, 140, 145],
      highRgb: [30, 107, 115],
    };
  }
}

export function getSolventSeaPalette(solventRaw: string | undefined | null): SolventSeaPalette {
  const s = (solventRaw || 'H2O').trim();
  const sLower = s.toLowerCase();

  if (s === 'CH4-C2H6' || sLower.includes('methane') || sLower.includes('ethane') || sLower.includes('hydrocarbon')) {
    return {
      solventKey: 'CH4-C2H6',
      displayName: 'Hydrocarbon (CH4-C2H6)',
      freezingPointK: 90.7,
      iceBiomeName: 'Frozen Hydrocarbon Ice (CH4-C2H6)',
      trenchRgb: [32, 16, 5],
      deepRgb: [74, 38, 11],
      shallowRgb: [182, 108, 24],
      horizonTopHex: '#d97706',
      horizonBotHex: '#451a03',
    };
  }
  if (s === 'NH3-H2O' || sLower.includes('ammonia') || sLower.includes('nh3')) {
    return {
      solventKey: 'NH3-H2O',
      displayName: 'Cryo-Ammonia (NH3-H2O)',
      freezingPointK: 176.0,
      iceBiomeName: 'Frozen Ammonia-Water Ice (NH3-H2O)',
      trenchRgb: [22, 16, 68],
      deepRgb: [48, 38, 138],
      shallowRgb: [118, 108, 228],
      horizonTopHex: '#818cf8',
      horizonBotHex: '#312e81',
    };
  }
  if (s === 'H2SO4' || sLower.includes('sulfuric') || sLower.includes('h2so4')) {
    return {
      solventKey: 'H2SO4',
      displayName: 'Sulfuric Acid (H2SO4)',
      freezingPointK: 263.0,
      iceBiomeName: 'Frozen Sulfate Hydrate Ice (H2SO4)',
      trenchRgb: [58, 52, 10],
      deepRgb: [112, 98, 18],
      shallowRgb: [198, 178, 36],
      horizonTopHex: '#eab308',
      horizonBotHex: '#713f12',
    };
  }
  if (s === 'SO2' || sLower.includes('sulfur dioxide') || sLower.includes('so2')) {
    return {
      solventKey: 'SO2',
      displayName: 'Liquid SO2',
      freezingPointK: 197.7,
      iceBiomeName: 'Frozen Sulfur Dioxide Ice (SO2)',
      trenchRgb: [68, 44, 4],
      deepRgb: [148, 102, 8],
      shallowRgb: [238, 194, 28],
      horizonTopHex: '#facc15',
      horizonBotHex: '#854d0e',
    };
  }
  if (s === 'CO2' || (sLower.includes('co2') && !sLower.includes('h2o'))) {
    return {
      solventKey: 'CO2',
      displayName: 'Liquid CO2',
      freezingPointK: 216.6,
      iceBiomeName: 'Dry Ice (Frozen CO2)',
      trenchRgb: [6, 38, 46],
      deepRgb: [14, 78, 92],
      shallowRgb: [42, 152, 178],
      horizonTopHex: '#38bdf8',
      horizonBotHex: '#155e75',
    };
  }
  if (s === 'H2O + CO2' || (sLower.includes('h2o') && sLower.includes('co2'))) {
    return {
      solventKey: 'H2O + CO2',
      displayName: 'Carbonated H2O + CO2',
      freezingPointK: 270.0,
      iceBiomeName: 'Clathrate Glacial Ice (H2O + CO2)',
      trenchRgb: [5, 28, 44],
      deepRgb: [12, 65, 95],
      shallowRgb: [24, 142, 172],
      horizonTopHex: '#0ea5e9',
      horizonBotHex: '#0369a1',
    };
  }
  if (sLower.includes('magma') || sLower.includes('silicate') || sLower.includes('lava') || sLower.includes('molten')) {
    return {
      solventKey: 'Silicate Magma',
      displayName: 'Silicate Magma',
      freezingPointK: 800.0,
      iceBiomeName: 'Solidified Basalt Rock Crust',
      trenchRgb: [215, 78, 8],
      deepRgb: [248, 138, 14],
      shallowRgb: [255, 214, 46],
      horizonTopHex: '#fbbf24',
      horizonBotHex: '#ea580c',
    };
  }
  if (sLower.includes('supercritical')) {
    return {
      solventKey: 'Supercritical H2O',
      displayName: 'Supercritical Water Fluid',
      freezingPointK: 0,
      iceBiomeName: 'Supercritical Fluid',
      trenchRgb: [22, 68, 148],
      deepRgb: [38, 102, 188],
      shallowRgb: [215, 226, 238],
      horizonTopHex: '#e2e8f0',
      horizonBotHex: '#1d4ed8',
    };
  }
  if (sLower.includes('perchlorate')) {
    return {
      solventKey: 'H2O',
      displayName: 'Brine Water (H2O + Perchlorates)',
      freezingPointK: 222.0,
      iceBiomeName: 'Saline Perchlorate-Hydrate Sea Ice',
      trenchRgb: [4, 22, 52],
      deepRgb: [10, 56, 114],
      shallowRgb: [28, 138, 198],
      horizonTopHex: '#0ea5e9',
      horizonBotHex: '#0369a1',
    };
  }
  if (sLower.includes('brine') || sLower.includes('nacl') || sLower.includes('mgso4')) {
    return {
      solventKey: 'H2O',
      displayName: 'Brine Water (H2O + Salts)',
      freezingPointK: 250.0,
      iceBiomeName: 'Saline Brine Sea Ice (H2O + NaCl/MgSO4)',
      trenchRgb: [4, 20, 50],
      deepRgb: [10, 52, 112],
      shallowRgb: [26, 134, 198],
      horizonTopHex: '#0ea5e9',
      horizonBotHex: '#0369a1',
    };
  }
  return {
    solventKey: 'H2O',
    displayName: 'Liquid Water (H2O)',
    freezingPointK: 273.15,
    iceBiomeName: 'Glacial Water Ice (H2O)',
    trenchRgb: [4, 18, 48],
    deepRgb: [10, 48, 108],
    shallowRgb: [24, 128, 198],
    horizonTopHex: '#0ea5e9',
    horizonBotHex: '#0369a1',
  };
}

/**
 * Computes the local pressure-dependent boiling point T_boil(P_local) in Kelvin
 * via the Clausius-Clapeyron relation for the active solvent.
 */
export function computeLocalBoilingPointK(
  seaPalette: SolventSeaPalette,
  localPressureBar: number
): number {
  const P = Math.max(0.0001, localPressureBar);
  const key = seaPalette.solventKey;

  if (key === 'Supercritical H2O') return 10000;
  if (key === 'Silicate Magma') {
    return Math.min(4200, 2800 / Math.max(0.35, 1 - Math.log(P / 1.01325) / 16.0));
  }
  if (key === 'CO2') {
    if (P < 5.0) return 216.6;
    return Math.min(304.1, 216.6 / Math.max(0.5, 1 - Math.log(P / 5.18) / 9.2));
  }
  if (key === 'CH4-C2H6') {
    if (P < 0.012) return 90.7;
    return Math.min(240.0, 122.0 / Math.max(0.45, 1 - Math.log(P / 1.01325) / 9.8));
  }
  if (key === 'NH3-H2O') {
    if (P < 0.0061) return 176.0;
    return Math.min(605.0, 350.0 / Math.max(0.45, 1 - Math.log(P / 1.01325) / 12.6));
  }
  if (key === 'SO2') {
    if (P < 0.016) return 197.7;
    return Math.min(430.8, 263.15 / Math.max(0.45, 1 - Math.log(P / 1.01325) / 10.5));
  }
  if (key === 'H2SO4') {
    return Math.min(925.0, 610.0 / Math.max(0.45, 1 - Math.log(Math.max(0.01, P) / 1.01325) / 14.5));
  }
  if (P < 0.0061) return 273.15;
  return Math.min(647.1, 373.15 / Math.max(0.45, 1 - Math.log(P / 1.01325) / 13.1));
}
