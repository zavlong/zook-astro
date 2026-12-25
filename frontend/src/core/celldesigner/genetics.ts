import { clamp } from '../math/mathUtils';
import { SolventType } from './types';

export type GeneticBackbone =
  | 'phosphodiester'
  | 'peptide_pna'
  | 'phosphorothioate'
  | 'borate_ester';

export type GeneticSugar =
  | 'deoxyribose'
  | 'ribose'
  | 'threose'
  | 'glycerol_gna';

export type BaseAlphabet =
  | 'atgc_4'
  | 'hachimoji_8'
  | 'keto_enol_6'
  | 'metal_pair_4';

export interface GeneticConfig {
  backbone: GeneticBackbone;
  sugar: GeneticSugar;
  baseAlphabet: BaseAlphabet;
  gcRatio: number; // 0.25 .. 0.80
  supercoilDensity: number; // 0.0 .. 1.0
}

export interface GeneticTelemetry {
  polymerName: string;
  solventCompatibility: number; // 0..100
  replicationFidelity: number; // 0..100
  thermalStabilityK: number; // Max safe Kelvin
  enzymeBonusPct: number; // % bonus/penalty to enzyme efficiency
  mitosisSpeedMult: number; // >1 means faster mitosis
  atpCostDelta: number; // ATP/s modifier
}

export const DEFAULT_GENETIC_CONFIG: GeneticConfig = {
  backbone: 'phosphodiester',
  sugar: 'deoxyribose',
  baseAlphabet: 'atgc_4',
  gcRatio: 0.5,
  supercoilDensity: 0.5,
};

export const AMMONIA_GENETIC_CONFIG: GeneticConfig = {
  backbone: 'peptide_pna',
  sugar: 'glycerol_gna',
  baseAlphabet: 'keto_enol_6',
  gcRatio: 0.58,
  supercoilDensity: 0.65,
};

export const BACKBONE_INFO: Record<
  GeneticBackbone,
  {
    label: string;
    short: string;
    waterCompat: number;
    ammoniaCompat: number;
    thermalBonusK: number;
    fidelity: number;
    atpCost: number;
    color: string;
    desc: string;
  }
> = {
  phosphodiester: {
    label: 'Phosphodiester (PO₄⁻)',
    short: 'PO₄',
    waterCompat: 96,
    ammoniaCompat: 38,
    thermalBonusK: 0,
    fidelity: 92,
    atpCost: 0,
    color: '#38bdf8',
    desc: 'Polyanionic phosphate backbone; highly soluble in water, precipitates in pure ammonia.',
  },
  peptide_pna: {
    label: 'Peptide Amide (PNA)',
    short: 'NH-CO',
    waterCompat: 78,
    ammoniaCompat: 98,
    thermalBonusK: 18,
    fidelity: 88,
    atpCost: 0.15,
    color: '#c084fc',
    desc: 'Uncharged pseudopeptide backbone; thrives in low-dielectric NH₃ oceans without salt repulsion.',
  },
  phosphorothioate: {
    label: 'Phosphorothioate (PS)',
    short: 'PO₃S',
    waterCompat: 90,
    ammoniaCompat: 64,
    thermalBonusK: 22,
    fidelity: 95,
    atpCost: 0.25,
    color: '#f59e0b',
    desc: 'Sulfur-substituted backbone resisting nuclease cleavage and radiation damage.',
  },
  borate_ester: {
    label: 'Borate-Diester (BO₄)',
    short: 'BO₄',
    waterCompat: 84,
    ammoniaCompat: 55,
    thermalBonusK: 42,
    fidelity: 85,
    atpCost: 0.2,
    color: '#fb7185',
    desc: 'Cross-linked borate diester ideal for superheated hydrothermal vent ecosystems.',
  },
};

export const SUGAR_INFO: Record<
  GeneticSugar,
  {
    label: string;
    ringLabel: string;
    waterCompat: number;
    ammoniaCompat: number;
    thermalBonusK: number;
    mitosisMult: number;
    enzymeBonus: number;
    color: string;
    desc: string;
  }
> = {
  deoxyribose: {
    label: '2′-Deoxyribose (DNA)',
    ringLabel: 'dR5',
    waterCompat: 95,
    ammoniaCompat: 62,
    thermalBonusK: 12,
    mitosisMult: 1.0,
    enzymeBonus: 4,
    color: '#22d3ee',
    desc: 'Stable 5-carbon furanose ring minimizing spontaneous hydrolysis.',
  },
  ribose: {
    label: 'Ribose (RNA Ribozyme)',
    ringLabel: 'R5',
    waterCompat: 92,
    ammoniaCompat: 58,
    thermalBonusK: -10,
    mitosisMult: 1.12,
    enzymeBonus: 14,
    color: '#4ade80',
    desc: '2′-OH group enables catalytic ribozymes (+14% enzyme efficiency), slightly less heat-stable.',
  },
  threose: {
    label: 'α-L-Threose (TNA)',
    ringLabel: 'T4',
    waterCompat: 86,
    ammoniaCompat: 74,
    thermalBonusK: 8,
    mitosisMult: 1.22,
    enzymeBonus: 6,
    color: '#fbbf24',
    desc: 'Compact 4-carbon sugar accelerating polymer synthesis and cell division (+22% mitosis).',
  },
  glycerol_gna: {
    label: 'Acyclic Glycol (GNA)',
    ringLabel: 'Gly3',
    waterCompat: 70,
    ammoniaCompat: 96,
    thermalBonusK: -5,
    mitosisMult: 1.08,
    enzymeBonus: 8,
    color: '#e879f9',
    desc: 'Flexible 3-carbon acyclic linker preventing cryogenic helix lockup in NH₃.',
  },
};

export const ALPHABET_INFO: Record<
  BaseAlphabet,
  {
    label: string;
    pairs: string[];
    fidelityBonus: number;
    enzymeBonus: number;
    atpCost: number;
    desc: string;
  }
> = {
  atgc_4: {
    label: '4-Base Canonical (A-T / G-C)',
    pairs: ['A=T', 'G≡C'],
    fidelityBonus: 4,
    enzymeBonus: 0,
    atpCost: 0,
    desc: 'Classic purine-pyrimidine Watson-Crick pairing. Lean ATP synthesis cost.',
  },
  hachimoji_8: {
    label: '8-Base Hachimoji (A-T/G-C/S-B/P-Z)',
    pairs: ['A=T', 'G≡C', 'S≡B', 'P≡Z'],
    fidelityBonus: 2,
    enzymeBonus: 18,
    atpCost: 0.35,
    desc: 'Expanded 8-letter genetic code boosting catalytic diversity (+18% enzyme efficiency).',
  },
  keto_enol_6: {
    label: '6-Base Cryo-Amine (A-T/G-C/X-Y)',
    pairs: ['A=T', 'G≡C', 'X=Y'],
    fidelityBonus: 6,
    enzymeBonus: 10,
    atpCost: 0.15,
    desc: 'Ammonia-stabilized keto-amine heterocycles resisting protonation at 200 K.',
  },
  metal_pair_4: {
    label: '4-Base Metallo-Pair (Cu²⁺ / Fe²⁺)',
    pairs: ['L-Cu-L', 'G≡C'],
    fidelityBonus: -2,
    enzymeBonus: 8,
    atpCost: 0.25,
    desc: 'Coordination-bonded metallo-base pairs that remain intact above 355 K.',
  },
};

export function computeGeneticTelemetry(
  config: GeneticConfig,
  solvent: SolventType
): GeneticTelemetry {
  const bb = BACKBONE_INFO[config.backbone];
  const sg = SUGAR_INFO[config.sugar];
  const ab = ALPHABET_INFO[config.baseAlphabet];

  const bbCompat = solvent === 'water' ? bb.waterCompat : bb.ammoniaCompat;
  const sgCompat = solvent === 'water' ? sg.waterCompat : sg.ammoniaCompat;
  const solventCompatibility = clamp(Math.round(bbCompat * 0.6 + sgCompat * 0.4), 15, 100);

  const gcBonus = (config.gcRatio - 0.5) * 32; // High GC = higher thermal stability
  const supercoilBonus = config.supercoilDensity * 14;
  const metalBonus = config.baseAlphabet === 'metal_pair_4' ? 28 : 0;
  const baseTemp = solvent === 'water' ? 320 : 242;
  const thermalStabilityK = Math.round(
    baseTemp + bb.thermalBonusK + sg.thermalBonusK + gcBonus + supercoilBonus + metalBonus
  );

  const replicationFidelity = clamp(
    Math.round(bb.fidelity + ab.fidelityBonus + config.supercoilDensity * 4 - (100 - solventCompatibility) * 0.15),
    40,
    100
  );

  const enzymeBonusPct = Math.round(
    sg.enzymeBonus + ab.enzymeBonus + (solventCompatibility - 75) * 0.2
  );

  const mitosisSpeedMult = Number((sg.mitosisMult * (0.9 + solventCompatibility * 0.0015)).toFixed(2));
  const atpCostDelta = Number((bb.atpCost + ab.atpCost).toFixed(2));

  const shortPrefix =
    config.baseAlphabet === 'hachimoji_8'
      ? 'Hachimoji-8'
      : config.baseAlphabet === 'keto_enol_6'
      ? 'Cryo-6'
      : config.baseAlphabet === 'metal_pair_4'
      ? 'Metallo-4'
      : 'Canonical';

  const polymerName = `${shortPrefix} ${sg.ringLabel}–${bb.short}`;

  return {
    polymerName,
    solventCompatibility,
    replicationFidelity,
    thermalStabilityK,
    enzymeBonusPct,
    mitosisSpeedMult,
    atpCostDelta,
  };
}
