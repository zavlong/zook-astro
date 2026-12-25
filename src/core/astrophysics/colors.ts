import { SpectralCategory, StarColorData } from '../../types/astrophysics';

function clampByte(n: number): number {
  return Math.max(0, Math.min(255, Math.round(n)));
}

function rgbTupleToHex(r: number, g: number, b: number): string {
  return (
    '#' +
    clampByte(r).toString(16).padStart(2, '0') +
    clampByte(g).toString(16).padStart(2, '0') +
    clampByte(b).toString(16).padStart(2, '0')
  );
}

/**
 * Continuous blackbody & sub-stellar chromaticity from effective surface temperature (K),
 * calibrated so 6500 K = pure white (#ffffff / [255, 255, 255]).
 */
export function teffToRgb(Teff: number, isBrownDwarf: boolean = false): [number, number, number] {
  const T = Math.max(150, Number.isFinite(Teff) ? Teff : 5778);

  // Sub-stellar Brown Dwarf regime (L / T / Y sequence below 2250 K, or explicit BD flag < 2450 K)
  if (T < 2250 || (isBrownDwarf && T < 2450)) {
    if (T >= 1350) {
      // L-dwarf sequence (1350 K - 2250 K): glowing ember-crimson to deep ruby-magenta,
      // ramping smoothly near 1900-2250 K toward the calibrated M-dwarf Planckian locus.
      if (T >= 1900) {
        const w = Math.max(0, Math.min(1, (T - 1900) / (2250 - 1900)));
        return [
          clampByte(216 + 39 * w),
          clampByte(48 + 101 * w),
          clampByte(68 - 54 * w),
        ];
      }
      const w = Math.max(0, Math.min(1, (T - 1350) / (1900 - 1350)));
      return [
        clampByte(188 + 28 * w),
        clampByte(36 + 12 * w),
        clampByte(112 - 44 * w),
      ];
    }
    if (T >= 550) {
      // T-dwarf sequence (550 K - 1350 K): alkali/methane-broadened magenta to rich violet
      const w = Math.max(0, Math.min(1, (T - 550) / (1350 - 550)));
      return [
        clampByte(132 + 56 * w),
        clampByte(58 - 22 * w),
        clampByte(232 - 120 * w),
      ];
    }
    // Y-dwarf sequence (< 550 K): cool indigo-violet
    const w = Math.max(0, Math.min(1, (T - 180) / (550 - 180)));
    return [
      clampByte(82 + 50 * w),
      clampByte(72 - 14 * w),
      clampByte(238 - 6 * w),
    ];
  }

  // Exact 6500 K White Point
  if (Math.abs(T - 6500) < 1e-3) {
    return [255, 255, 255];
  }

  // Hotter than 6500 K (6500 K -> 50,000+ K): continuous Planckian Rayleigh-Jeans blue shift from white
  if (T > 6500) {
    const ratio = T / 6500;
    const r = clampByte(255 * Math.pow(ratio, -0.44));
    const g = clampByte(255 * Math.pow(ratio, -0.25));
    const b = 255;
    return [Math.max(115, r), Math.max(158, g), b];
  }

  // Cooler than 6500 K (2250 K -> 6500 K): calibrated CIE D65 Planckian blackbody sRGB locus
  // Anchored so 6500 K = [255,255,255], 5778 K ≈ #fff3eb, 3500 K ≈ #ffc190, 3000 K ≈ #ffb270, 2500 K ≈ #ffa047
  const t100 = Math.max(10.5, T / 100);
  const r = 255;
  const gRaw = 99.4708025861 * Math.log(t100) - 161.1195681661;
  const bRaw = t100 > 19 ? 138.5177312231 * Math.log(t100 - 10) - 305.0447927307 : 0;
  // Normalize slight fit offset at 6500 K (gRaw(65) ≈ 254.11, bRaw(65) ≈ 250.04) so 6500 K hits exact white
  const g = clampByte(gRaw * (255 / 254.1114));
  const b = clampByte(bRaw * (255 / 250.0445));
  return [r, g, b];
}

/**
 * Returns hex color string (#rrggbb) directly from surface temperature Teff (6500 K = #ffffff).
 */
export function teffToHex(Teff: number, isBrownDwarf: boolean = false): string {
  const [r, g, b] = teffToRgb(Teff, isBrownDwarf);
  return rgbTupleToHex(r, g, b);
}

/**
 * Maps effective surface temperature (Kelvin) and evolutionary phase
 * to continuous astronomical blackbody color coordinates and visual halos (6500 K = white).
 */
export function getStarColorRGB(Teff: number, phase: string): StarColorData {
  if (phase.includes('Black Hole')) {
    return { r: 10, g: 10, b: 20, glow: 'rgba(168, 85, 247, 0.4)', hex: '#000000', cat: 'remnant' };
  }

  const isRemnant = phase.includes('Neutron Star') || phase.includes('White Dwarf') || phase.includes('Remnant');
  const isBD = phase.includes('Brown Dwarf');
  const [r, g, b] = teffToRgb(Teff, isBD);
  const hex = rgbTupleToHex(r, g, b);

  let cat: SpectralCategory = 'g';
  if (isRemnant) {
    cat = 'remnant';
  } else if (Teff >= 10000) {
    cat = 'ob';
  } else if (Teff >= 6000) {
    cat = 'af';
  } else if (Teff >= 5200) {
    cat = 'g';
  } else {
    cat = 'km';
  }

  const glowAlpha = isRemnant ? 0.78 : Teff >= 10000 ? 0.72 : Teff < 3900 ? 0.68 : 0.45;
  return {
    r,
    g,
    b,
    glow: `rgba(${r}, ${g}, ${b}, ${glowAlpha})`,
    hex,
    cat,
  };
}

