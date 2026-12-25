/**
 * Constants, initializers, and quick-load astrophysical templates for PreProgramStarModal.
 */

import type {
  CustomBinarySplitInput,
  CustomStarInput,
  CustomStellarConfig,
  RealisticStarSystemResult,
} from '../../../core/data/starSystemData';

export const STAR_LABELS = ['A', 'B', 'C', 'D'] as const;

export const EVOLUTIONARY_CATEGORIES = [
  'Main Sequence',
  'Subgiant Branch',
  'Red Giant Branch',
  'Brown Dwarf',
  'White Dwarf',
  'Neutron Star',
  'Stellar Black Hole',
];

export const QUICK_TEMPLATES = [
  { id: 'sol', label: 'Sol (G2V)' },
  { id: 'alphacen', label: 'Alpha Cen AB+C' },
  { id: 'trappist1', label: 'TRAPPIST-1' },
  { id: 'kepler16', label: 'Kepler-16' },
  { id: 'sirius', label: 'Sirius A+B' },
  { id: 'pulsar', label: 'Pulsar' },
] as const;

export function initStarsFromInputs(
  currentConfig: CustomStellarConfig | undefined,
  currentSystem: RealisticStarSystemResult | null
): CustomStarInput[] {
  if (currentConfig?.stars && currentConfig.stars.length > 0) {
    return STAR_LABELS.map((lbl, i) =>
      currentConfig.stars[i]
        ? { ...currentConfig.stars[i] }
        : { label: lbl, mass: i === 0 ? 1.0 : i === 1 ? 0.75 : 0.45, overrideMode: 'auto' }
    );
  }
  if (currentSystem && currentSystem.hierarchy.stars.length > 0) {
    return STAR_LABELS.map((lbl, i) => {
      const ex = currentSystem.hierarchy.stars[i];
      return ex
        ? {
            label: lbl,
            mass: ex.mass,
            overrideMode: 'custom',
            category: ex.category,
            spectralType: ex.spectralType,
            lumNum: ex.lumNum,
            radius: ex.radius,
            Teff: ex.Teff,
            colorHex: ex.colorHex,
          }
        : { label: lbl, mass: i === 1 ? 0.75 : 0.45, overrideMode: 'auto' };
    });
  }
  return [
    { label: 'A', mass: 1.0, overrideMode: 'auto' },
    { label: 'B', mass: 0.75, overrideMode: 'auto' },
    { label: 'C', mass: 0.45, overrideMode: 'auto' },
    { label: 'D', mass: 0.3, overrideMode: 'auto' },
  ];
}

export function initSplitsFromInputs(
  currentConfig: CustomStellarConfig | undefined,
  currentSystem: RealisticStarSystemResult | null
): CustomBinarySplitInput[] {
  const defaults: CustomBinarySplitInput[] = [
    { a_AU: 35.0, e: 0.18 },
    { a_AU: 4.5, e: 0.12 },
    { a_AU: 6.0, e: 0.15 },
  ];
  const src =
    currentConfig?.splits && currentConfig.splits.length > 0
      ? currentConfig.splits
      : currentSystem?.hierarchy.splits;
  if (!src || src.length === 0) return defaults;
  return [0, 1, 2].map((i) =>
    src[i] ? { a_AU: src[i].a_AU, e: src[i].e } : defaults[i]
  );
}

export function getTemplatePatch(
  templateId: string,
  prevStars: CustomStarInput[],
  prevSplits: CustomBinarySplitInput[]
): {
  age: number;
  feh: number;
  nStars: 1 | 2 | 3 | 4;
  trinaryTopology?: 'AB_C' | 'A_BC';
  stars: CustomStarInput[];
  splits: CustomBinarySplitInput[];
} | null {
  const nextStars = [...prevStars];
  if (templateId === 'sol') {
    nextStars[0] = {
      ...nextStars[0],
      mass: 1.0,
      overrideMode: 'custom',
      category: 'Main Sequence',
      spectralType: 'G2V',
      lumNum: 1.0,
      radius: 1.0,
      Teff: 5778,
    };
    return { age: 4.6, feh: 0.0, nStars: 1, stars: nextStars, splits: prevSplits };
  }
  if (templateId === 'alphacen') {
    return {
      age: 5.3,
      feh: 0.21,
      nStars: 3,
      trinaryTopology: 'AB_C',
      stars: [
        {
          label: 'A',
          mass: 1.1,
          overrideMode: 'custom',
          category: 'Main Sequence',
          spectralType: 'G2V',
          lumNum: 1.519,
          radius: 1.223,
          Teff: 5790,
        },
        {
          label: 'B',
          mass: 0.907,
          overrideMode: 'custom',
          category: 'Main Sequence',
          spectralType: 'K1V',
          lumNum: 0.5,
          radius: 0.863,
          Teff: 5260,
        },
        {
          label: 'C',
          mass: 0.122,
          overrideMode: 'custom',
          category: 'Main Sequence',
          spectralType: 'M5.5V',
          lumNum: 0.0017,
          radius: 0.154,
          Teff: 3042,
        },
        prevStars[3],
      ],
      splits: [{ a_AU: 8700.0, e: 0.5 }, { a_AU: 23.4, e: 0.518 }, prevSplits[2]],
    };
  }
  if (templateId === 'trappist1') {
    nextStars[0] = {
      ...nextStars[0],
      mass: 0.0898,
      overrideMode: 'custom',
      category: 'Main Sequence',
      spectralType: 'M8V',
      lumNum: 0.000553,
      radius: 0.1192,
      Teff: 2566,
    };
    return { age: 7.6, feh: 0.04, nStars: 1, stars: nextStars, splits: prevSplits };
  }
  if (templateId === 'kepler16') {
    return {
      age: 3.8,
      feh: -0.3,
      nStars: 2,
      stars: [
        {
          label: 'A',
          mass: 0.6897,
          overrideMode: 'custom',
          category: 'Main Sequence',
          spectralType: 'K5V',
          lumNum: 0.148,
          radius: 0.6489,
          Teff: 4450,
        },
        {
          label: 'B',
          mass: 0.20255,
          overrideMode: 'custom',
          category: 'Main Sequence',
          spectralType: 'M4.5V',
          lumNum: 0.0057,
          radius: 0.2262,
          Teff: 3311,
        },
        prevStars[2],
        prevStars[3],
      ],
      splits: [{ a_AU: 0.2243, e: 0.159 }, prevSplits[1], prevSplits[2]],
    };
  }
  if (templateId === 'sirius') {
    return {
      age: 0.24,
      feh: 0.5,
      nStars: 2,
      stars: [
        {
          label: 'A',
          mass: 2.063,
          overrideMode: 'custom',
          category: 'Main Sequence',
          spectralType: 'A1V',
          lumNum: 25.4,
          radius: 1.711,
          Teff: 9940,
        },
        {
          label: 'B',
          mass: 1.018,
          overrideMode: 'custom',
          category: 'White Dwarf',
          spectralType: 'DA2',
          lumNum: 0.056,
          radius: 0.0084,
          Teff: 25200,
        },
        prevStars[2],
        prevStars[3],
      ],
      splits: [{ a_AU: 19.8, e: 0.591 }, prevSplits[1], prevSplits[2]],
    };
  }
  if (templateId === 'pulsar') {
    nextStars[0] = {
      ...nextStars[0],
      mass: 1.4,
      overrideMode: 'custom',
      category: 'Neutron Star',
      spectralType: 'PSR / NS',
      lumNum: 0.00025,
      radius: 0.0002,
      Teff: 85000,
    };
    return { age: 4.5, feh: 0.0, nStars: 1, stars: nextStars, splits: prevSplits };
  }
  return null;
}
