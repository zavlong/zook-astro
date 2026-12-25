import type { SectorHexSystem } from '../../../core/data/sectorData';
import { hexToRgb } from '../../../core/math/colorUtils';

export function hexToRgb01(hex: string): [number, number, number] {
  const [r, g, b] = hexToRgb(hex || '#ffffff');
  return [r / 255, g / 255, b / 255];
}

export function hashString(str: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function gaussian(rand: () => number): number {
  const u1 = Math.max(1e-6, rand());
  const u2 = rand();
  return Math.sqrt(-2 * Math.log(u1)) * Math.cos(u2 * Math.PI * 2);
}

/**
 * Boosts RGB color saturation around luminance so spectral classes stay distinct.
 */
export function saturateRgb(
  r: number,
  g: number,
  b: number,
  factor: number
): [number, number, number] {
  const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return [
    Math.max(0.02, Math.min(1.0, lum + (r - lum) * factor)),
    Math.max(0.02, Math.min(1.0, lum + (g - lum) * factor)),
    Math.max(0.02, Math.min(1.0, lum + (b - lum) * factor)),
  ];
}

export type StarVisualClassification = {
  kind: number;
  color: [number, number, number];
  size: number;
  isBH: boolean;
  isSMBH: boolean;
};

export function classifyStarVisual(
  spectralType: string,
  category: string,
  colorHex: string,
  teff: number,
  radiusSolar: number,
  massSolar: number,
  isGiantFlag: boolean,
  isSMBHFlag: boolean
): StarVisualClassification {
  const sp = (spectralType || '').trim();
  const spLow = sp.toLowerCase();
  const catLow = (category || '').toLowerCase();
  const isSMBH = isSMBHFlag || massSolar > 999999 || spLow.includes('smbh');
  const isBH =
    !isSMBH &&
    (catLow.includes('black hole') ||
      spLow.includes('black hole') ||
      spLow === 'bh' ||
      spLow.startsWith('bh ') ||
      spLow.startsWith('bh(') ||
      spLow.includes('/ bh') ||
      sp.includes('BH'));

  if (isSMBH) {
    return { kind: -1, color: [1.0, 0.62, 0.28], size: 28.0, isBH: false, isSMBH: true };
  }
  if (isBH) {
    return { kind: -1, color: [0.95, 0.52, 0.24], size: 16.0, isBH: true, isSMBH: false };
  }

  const [rawR, rawG, rawB] = hexToRgb01(colorHex || '#fff4ea');
  const rRad = Math.max(0.08, radiusSolar || Math.pow(Math.max(0.08, massSolar || 1), 0.78));
  const sqrtR = Math.sqrt(rRad);

  if (
    catLow.includes('neutron') ||
    spLow.includes('neutron') ||
    spLow.includes('pulsar') ||
    /\b(ns|psr)\b/.test(spLow)
  ) {
    return {
      kind: 8,
      color: [0.56, 0.86, 1.0],
      size: 11.5 + (massSolar > 1.7 ? 2.2 : 1.0),
      isBH: false,
      isSMBH: false,
    };
  }

  if (
    catLow.includes('white dwarf') ||
    spLow.includes('white dwarf') ||
    /\bwd\b/.test(spLow) ||
    /^d[abcoqz]/i.test(sp)
  ) {
    return {
      kind: 7,
      color: [0.68, 0.92, 1.0],
      size: 7.5 + (teff > 14000 ? 1.4 : 0.4),
      isBH: false,
      isSMBH: false,
    };
  }

  if (
    catLow.includes('brown dwarf') ||
    spLow.includes('brown dwarf') ||
    /^[lty]\d?/i.test(sp)
  ) {
    return {
      kind: 1,
      color: [0.66, 0.11, 0.27],
      size: 3.0 + Math.min(1.2, Math.max(0, (teff - 400) / 1800) * 1.2),
      isBH: false,
      isSMBH: false,
    };
  }

  const hasGiantClass =
    isGiantFlag ||
    catLow.includes('giant') ||
    catLow.includes('supergiant') ||
    spLow.includes('giant') ||
    /\b(ia0?|ib|ii|iii)\b/i.test(sp);

  const firstChar = sp.charAt(0).toUpperCase();
  if (firstChar === 'O' || firstChar === 'B' || (hasGiantClass && teff >= 9500)) {
    const sat = saturateRgb(
      Math.min(1, rawR * 0.62 + 0.18),
      Math.min(1, rawG * 0.85 + 0.14),
      Math.min(1, rawB * 0.6 + 0.4),
      1.45
    );
    const sz = Math.max(13.0, Math.min(22.0, 12.6 + sqrtR * 1.7 + (firstChar === 'O' ? 2.4 : 0)));
    return { kind: 5, color: sat, size: sz, isBH: false, isSMBH: false };
  }

  if (hasGiantClass || (rRad >= 4.5 && teff < 9500)) {
    const isVeryCool = teff < 4200 || firstChar === 'M';
    const isOrange = !isVeryCool && (teff < 5200 || firstChar === 'K');
    const sat = isVeryCool
      ? saturateRgb(1.0, 0.3, 0.12, 1.35)
      : isOrange
        ? saturateRgb(1.0, 0.56, 0.16, 1.35)
        : saturateRgb(1.0, 0.82, 0.32, 1.35);
    const sz = Math.max(14.0, Math.min(25.0, 12.5 + Math.min(12.5, sqrtR * 1.85)));
    return { kind: 6, color: sat, size: sz, isBH: false, isSMBH: false };
  }

  if (firstChar === 'A' || firstChar === 'F' || teff >= 6000) {
    const isA = firstChar === 'A' || teff >= 7400;
    const sat = isA
      ? saturateRgb(0.74, 0.88, 1.0, 1.38)
      : saturateRgb(1.0, 0.94, 0.78, 1.32);
    const sz = isA
      ? Math.max(9.6, Math.min(12.0, 9.4 + sqrtR * 1.1))
      : Math.max(8.2, Math.min(10.2, 8.0 + sqrtR * 1.0));
    return { kind: 4, color: sat, size: sz, isBH: false, isSMBH: false };
  }

  if (firstChar === 'G' || firstChar === 'K' || teff >= 3700) {
    const isG = firstChar === 'G' || teff >= 5200;
    const sat = isG
      ? saturateRgb(1.0, 0.84, 0.28, 1.38)
      : saturateRgb(1.0, 0.56, 0.16, 1.42);
    const sz = isG
      ? Math.max(6.6, Math.min(8.4, 6.2 + sqrtR * 1.4))
      : Math.max(5.2, Math.min(6.8, 4.8 + sqrtR * 1.4));
    return { kind: 3, color: sat, size: sz, isBH: false, isSMBH: false };
  }

  const mSat = saturateRgb(1.0, 0.26, 0.16, 1.42);
  const mSz = Math.max(3.6, Math.min(5.2, 3.3 + sqrtR * 1.8));
  return { kind: 2, color: mSat, size: mSz, isBH: false, isSMBH: false };
}

export function isBlackHoleNode(system: SectorHexSystem): { isSMBH: boolean; isBH: boolean } {
  const isSMBH = system.mass > 999999;
  if (isSMBH) return { isSMBH: true, isBH: false };
  const cls = system.primaryClass || '';
  const pStar = system.primaryStar;
  const hasBHStar =
    system.remnantType === 'BH' ||
    cls.includes('BH') ||
    cls.toLowerCase().includes('black hole') ||
    (pStar &&
      ((pStar.category || '').toLowerCase().includes('black hole') ||
        (pStar.spectralType || '').toLowerCase().includes('black hole') ||
        (pStar.spectralType || '').includes('BH'))) ||
    Boolean(
      system.sysResult?.hierarchy?.stars?.some(
        (s) =>
          (s.category || '').toLowerCase().includes('black hole') ||
          (s.spectralType || '').toLowerCase().includes('black hole') ||
          (s.spectralType || '').includes('BH')
      )
    );
  return { isSMBH: false, isBH: hasBHStar };
}
