import { teffToRgb } from '../astrophysics/colors';

/**
 * Zook Astro - Star Asset Resolver & Procedural Photosphere Renderer
 * Computes continuous blackbody colors from effective surface temperature Teff (with 6500 K = pure white),
 * renders gas-giant latitudinal cloud bands on brown dwarfs, and ensures dead stars (compact remnants)
 * have smooth, spotless photospheres.
 */

export interface StarAssetDescriptor {
  label?: string;
  spectralType?: string;
  category?: string;
  mass?: number;
  radius?: number;
  Teff?: number;
  colorHex?: string;
}

export interface StarSpectralPalette {
  coreHex: string;
  baseHex: string;
  limbHex: string;
  umbraHex: string;
  penumbraHex: string;
  faculaeHex: string;
  coronaHex: string;
  spotCoverage: number; // 0 for dead stars and brown dwarfs; >0 for live stars
  granuleScale: number; // Spatial frequency of convective granules
  isCompactRemnant: boolean;
  isBlackHole: boolean;
  isBrownDwarf: boolean;
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function clampByte(n: number): number {
  return Math.max(0, Math.min(255, Math.round(n)));
}

function rgbToHex(rgb: [number, number, number]): string {
  return (
    '#' +
    clampByte(rgb[0]).toString(16).padStart(2, '0') +
    clampByte(rgb[1]).toString(16).padStart(2, '0') +
    clampByte(rgb[2]).toString(16).padStart(2, '0')
  );
}

function mixRgb(
  a: [number, number, number],
  b: [number, number, number],
  t: number
): [number, number, number] {
  const u = clamp01(t);
  return [
    clampByte(a[0] + (b[0] - a[0]) * u),
    clampByte(a[1] + (b[1] - a[1]) * u),
    clampByte(a[2] + (b[2] - a[2]) * u),
  ];
}

function scaleRgb(a: [number, number, number], factor: number): [number, number, number] {
  return [
    clampByte(a[0] * factor),
    clampByte(a[1] * factor),
    clampByte(a[2] * factor),
  ];
}

function hexToRgbTuple(hex: string): [number, number, number] {
  const clean = (hex || '#ffffff').replace('#', '').trim();
  if (clean.length === 3) {
    return [
      parseInt(clean[0] + clean[0], 16) || 255,
      parseInt(clean[1] + clean[1], 16) || 255,
      parseInt(clean[2] + clean[2], 16) || 255,
    ];
  }
  const n = parseInt(clean.slice(0, 6), 16);
  if (Number.isNaN(n)) return [255, 255, 255];
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/**
 * Resolves a star's effective surface temperature Teff (K).
 * Uses star.Teff directly when provided, or estimates from spectral subtype if omitted.
 */
export function resolveEffectiveTeff(star?: StarAssetDescriptor | null): number {
  if (typeof star?.Teff === 'number' && Number.isFinite(star.Teff) && star.Teff > 0) {
    return star.Teff;
  }

  const sp = (star?.spectralType || '').trim().toUpperCase();
  const cat = (star?.category || '').toLowerCase();

  if (cat.includes('neutron') || cat.includes('pulsar') || sp === 'NS' || sp.includes('PULSAR')) {
    return 95000;
  }
  if (cat.includes('white dwarf') || sp.startsWith('DA') || sp.startsWith('DB') || sp.startsWith('DC') || sp.startsWith('WD')) {
    const subMatch = sp.match(/D[A-Z](\d)/);
    if (subMatch) {
      const idx = Math.max(1, parseInt(subMatch[1], 10));
      return Math.round(50400 / idx);
    }
    return 14500;
  }

  // Parse Harvard / sub-stellar spectral letter + numeric subtype (0..9)
  const m = sp.match(/^([OBAFGKMLTY])(\d(?:\.\d)?)?/);
  if (m) {
    const letter = m[1];
    const sub = m[2] !== undefined ? parseFloat(m[2]) : 5;
    const frac = clamp01(sub / 10);
    switch (letter) {
      case 'O':
        return Math.round(48000 - frac * 18000);
      case 'B':
        return Math.round(30000 - frac * 20000);
      case 'A':
        return Math.round(10000 - frac * 2500);
      case 'F':
        return Math.round(7500 - frac * 1500);
      case 'G':
        return Math.round(6000 - frac * 800);
      case 'K':
        return Math.round(5200 - frac * 1350);
      case 'M':
        return Math.round(3850 - frac * 1550);
      case 'L':
        return Math.round(2250 - frac * 900);
      case 'T':
        return Math.round(1350 - frac * 800);
      case 'Y':
        return Math.round(550 - frac * 300);
    }
  }

  if (cat.includes('brown dwarf')) return 1250;
  return 5778;
}

/**
 * Computes scientifically grounded stellar photosphere colors continuously from surface temperature Teff
 * (with 6500 K = pure white #ffffff), limb darkening hues, gas-giant band colors for brown dwarfs,
 * and spotless degenerate photospheres for dead stars (white dwarfs, neutron stars, black holes).
 */
export function getStarSpectralPalette(star?: StarAssetDescriptor | null): StarSpectralPalette {
  const cat = (star?.category || '').toLowerCase();
  const sp = (star?.spectralType || '').trim().toUpperCase();
  const teff = resolveEffectiveTeff(star);

  // 1. Dead Star: Black Hole (Stellar or Supermassive) â€” no sunspots
  if (
    cat.includes('black hole') ||
    cat.includes('supermassive') ||
    sp.includes('BLACK HOLE') ||
    sp.includes('SMBH') ||
    sp === 'BH' ||
    sp.startsWith('BH ') ||
    sp.startsWith('BH(') ||
    sp.includes('/ BH') ||
    (typeof star?.mass === 'number' && star.mass > 999999)
  ) {
    return {
      coreHex: '#000000',
      baseHex: '#05010a',
      limbHex: '#c084fc',
      umbraHex: '#000000',
      penumbraHex: '#3b0764',
      faculaeHex: '#f3e8ff',
      coronaHex: '#a855f7',
      spotCoverage: 0,
      granuleScale: 10,
      isCompactRemnant: true,
      isBlackHole: true,
      isBrownDwarf: false,
    };
  }

  // 2. Dead Stars: Neutron Star / Pulsar or White Dwarf â€” colored by Teff (6500 K = white), NO sunspots!
  const isNeutronStar =
    cat.includes('neutron') ||
    cat.includes('pulsar') ||
    sp.includes('NEUTRON') ||
    sp.includes('PULSAR') ||
    sp === 'NS' ||
    sp.startsWith('PSR');

  const isWhiteDwarf =
    cat.includes('white dwarf') ||
    cat.includes('remnant') ||
    sp.includes('WHITE DWARF') ||
    sp.startsWith('DA') ||
    sp.startsWith('DB') ||
    sp.startsWith('DC') ||
    sp.startsWith('DZ') ||
    sp.startsWith('DQ') ||
    sp.startsWith('WD') ||
    sp.includes('DWARF (D');

  if (isNeutronStar || isWhiteDwarf) {
    const baseRgb = teffToRgb(teff, false);
    const coreRgb = mixRgb(baseRgb, [255, 255, 255], 0.72);
    const limbTempRgb = teffToRgb(Math.max(2250, teff * 0.84), false);
    const limbRgb = scaleRgb(limbTempRgb, 0.76);
    return {
      coreHex: rgbToHex(coreRgb),
      baseHex: rgbToHex(baseRgb),
      limbHex: rgbToHex(limbRgb),
      umbraHex: rgbToHex(limbRgb),
      penumbraHex: rgbToHex(limbRgb),
      faculaeHex: '#ffffff',
      coronaHex: rgbToHex(baseRgb),
      spotCoverage: 0, // Dead stars never have sunspots
      granuleScale: 16,
      isCompactRemnant: true,
      isBlackHole: false,
      isBrownDwarf: false,
    };
  }

  // 3. Sub-stellar Brown Dwarf (L / T / Y or Teff < 2250 K non-giant):
  // Colored continuously by Teff, with gas-giant latitudinal cloud bands instead of sunspots!
  const isGiant = cat.includes('giant') || cat.includes('supergiant') || (star?.radius ?? 0.5) > 2.5;
  const isBrownDwarf =
    cat.includes('brown dwarf') ||
    sp.includes('(BD)') ||
    sp.startsWith('L') ||
    sp.startsWith('T') ||
    sp.startsWith('Y') ||
    (teff < 2250 && !isGiant);

  if (isBrownDwarf) {
    const baseRgb = teffToRgb(teff, true);
    const coreRgb = mixRgb(baseRgb, [255, 228, 242], 0.45);
    const beltRgb = scaleRgb(teffToRgb(Math.max(180, teff * 0.84), true), 0.62);
    const deepBeltRgb = scaleRgb(teffToRgb(Math.max(150, teff * 0.72), true), 0.35);
    const limbRgb = scaleRgb(teffToRgb(Math.max(160, teff * 0.76), true), 0.48);
    const highCloudRgb = mixRgb(baseRgb, [255, 240, 250], 0.62);

    return {
      coreHex: rgbToHex(coreRgb),
      baseHex: rgbToHex(baseRgb),
      limbHex: rgbToHex(limbRgb),
      umbraHex: rgbToHex(deepBeltRgb), // Used as deep dark belt color on brown dwarfs
      penumbraHex: rgbToHex(beltRgb), // Used as primary cloud belt color on brown dwarfs
      faculaeHex: rgbToHex(highCloudRgb), // Used as bright equatorial zone / jet highlight
      coronaHex: rgbToHex(baseRgb),
      spotCoverage: 0, // Brown dwarfs have gas-giant bands instead of sunspots
      granuleScale: 8.0,
      isCompactRemnant: false,
      isBlackHole: false,
      isBrownDwarf: true,
    };
  }

  // 4. Live Stars (Main Sequence, Subgiants, Giants, Supergiants):
  // Continuous blackbody color directly from surface temperature Teff (with 6500 K = pure white #ffffff)
  const baseRgb = teffToRgb(teff, false);
  const coreRgb = mixRgb(baseRgb, [255, 255, 255], 0.58);
  // Eddington limb darkening probes cooler upper photosphere (T_limb ~ 0.80 * Teff) with darker intensity
  const limbTempRgb = teffToRgb(Math.max(2250, teff * 0.80), false);
  const limbRgb = scaleRgb(limbTempRgb, 0.72);
  // Magnetically cooled sunspot penumbra (~0.75 * Teff) and deep umbra (~0.62 * Teff)
  const penumbraRgb = scaleRgb(teffToRgb(Math.max(2250, teff * 0.75), false), 0.46);
  const umbraRgb = scaleRgb(teffToRgb(Math.max(2250, teff * 0.62), false), 0.17);
  const faculaeRgb = mixRgb(baseRgb, [255, 255, 255], 0.75);

  // Continuous magnetic starspot coverage as a function of Teff (convective envelope depth)
  let spotCoverage: number;
  if (teff < 3700) {
    spotCoverage = isGiant ? 1.55 : 1.42;
  } else if (teff < 5200) {
    const t = (teff - 3700) / (5200 - 3700);
    spotCoverage = 1.42 - 0.22 * t;
  } else if (teff < 6500) {
    const t = (teff - 5200) / (6500 - 5200);
    spotCoverage = 1.20 - 0.35 * t;
  } else if (teff < 8500) {
    const t = (teff - 6500) / (8500 - 6500);
    spotCoverage = 0.85 - 0.35 * t;
  } else {
    spotCoverage = 0.45;
  }

  const granuleScale = isGiant
    ? 6.0
    : Math.max(7.5, Math.min(14.5, 7.5 + ((teff - 2500) / 10000) * 6.5));

  return {
    coreHex: rgbToHex(coreRgb),
    baseHex: rgbToHex(baseRgb),
    limbHex: rgbToHex(limbRgb),
    umbraHex: rgbToHex(umbraRgb),
    penumbraHex: rgbToHex(penumbraRgb),
    faculaeHex: rgbToHex(faculaeRgb),
    coronaHex: rgbToHex(baseRgb),
    spotCoverage,
    granuleScale,
    isCompactRemnant: false,
    isBlackHole: false,
    isBrownDwarf: false,
  };
}

/**
 * Fast deterministic 3D value noise with quintic C2 interpolation for stellar granulation,
 * brown dwarf cloud bands, and sunspot fields.
 */
function starHash3(ix: number, iy: number, iz: number, seed: number): number {
  let n =
    Math.imul(ix, 374761393) +
    Math.imul(iy, 668265263) +
    Math.imul(iz, 2147483647) +
    Math.imul(seed, 1664525);
  n = (n ^ (n >>> 13)) >>> 0;
  n = Math.imul(n, 1274126177) >>> 0;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

function starNoise3D(x: number, y: number, z: number, seed: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fy = y - iy;
  const fz = z - iz;
  const ux = fx * fx * fx * (fx * (fx * 6 - 15) + 10);
  const uy = fy * fy * fy * (fy * (fy * 6 - 15) + 10);
  const uz = fz * fz * fz * (fz * (fz * 6 - 15) + 10);

  const n000 = starHash3(ix, iy, iz, seed);
  const n100 = starHash3(ix + 1, iy, iz, seed);
  const n010 = starHash3(ix, iy + 1, iz, seed);
  const n110 = starHash3(ix + 1, iy + 1, iz, seed);
  const n001 = starHash3(ix, iy, iz + 1, seed);
  const n101 = starHash3(ix + 1, iy, iz + 1, seed);
  const n011 = starHash3(ix, iy + 1, iz + 1, seed);
  const n111 = starHash3(ix + 1, iy + 1, iz + 1, seed);

  const nx00 = n000 + (n100 - n000) * ux;
  const nx10 = n010 + (n110 - n010) * ux;
  const nx01 = n001 + (n101 - n001) * ux;
  const nx11 = n011 + (n111 - n011) * ux;

  const nxy0 = nx00 + (nx10 - nx00) * uy;
  const nxy1 = nx01 + (nx11 - nx01) * uy;

  return nxy0 + (nxy1 - nxy0) * uz;
}

interface SunspotGroup3D {
  ux: number;
  uy: number;
  uz: number;
  angularRadius: number;
  strength: number;
  seedOffset: number;
}

function generateDeterministicSunspots(seed: number, spotCoverage: number): SunspotGroup3D[] {
  if (spotCoverage <= 0.02) return [];
  const groups: SunspotGroup3D[] = [];
  const pairCount = Math.max(3, Math.min(14, Math.round(5 * spotCoverage)));

  for (let i = 0; i < pairCount; i++) {
    const h1 = starHash3(i, 11, 3, seed);
    const h2 = starHash3(i, 29, 7, seed);
    const h3 = starHash3(i, 47, 13, seed);
    const h4 = starHash3(i, 71, 19, seed);

    // SpÃ¶rer's Law: Sunspots form in active mid-latitude belts (Â±8Â° to Â±42Â°), or broader on M-dwarfs
    const beltSign = i % 2 === 0 ? 1 : -1;
    const minLatDeg = spotCoverage > 1.3 ? 4 : 8;
    const maxLatDeg = spotCoverage > 1.3 ? 56 : 38;
    const latRad = (beltSign * (minLatDeg + h1 * (maxLatDeg - minLatDeg)) * Math.PI) / 180;
    const lonRad =
      i < 2
        ? (i === 0 ? -0.36 : 0.42) + (h2 - 0.5) * 0.45
        : (h2 * 2 - 1) * Math.PI;

    const baseRadius = (0.095 + h3 * 0.115) * Math.min(1.35, 0.78 + spotCoverage * 0.32);
    const strength = 0.75 + h4 * 0.25;

    const cosLat1 = Math.cos(latRad);
    groups.push({
      ux: cosLat1 * Math.sin(lonRad),
      uy: Math.sin(latRad),
      uz: cosLat1 * Math.cos(lonRad),
      angularRadius: baseRadius,
      strength,
      seedOffset: i * 17 + 1,
    });

    const trailLon = lonRad - (0.11 + h3 * 0.08);
    const trailLat = latRad + beltSign * 0.045;
    const cosLat2 = Math.cos(trailLat);
    groups.push({
      ux: cosLat2 * Math.sin(trailLon),
      uy: Math.sin(trailLat),
      uz: cosLat2 * Math.cos(trailLon),
      angularRadius: baseRadius * (0.62 + h4 * 0.22),
      strength: strength * 0.88,
      seedOffset: i * 17 + 9,
    });
  }
  return groups;
}


export { clamp01, clampByte, rgbToHex, mixRgb, scaleRgb, hexToRgbTuple, starHash3, starNoise3D, generateDeterministicSunspots };
export type { SunspotGroup3D };
