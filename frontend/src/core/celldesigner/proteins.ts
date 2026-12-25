import { clamp } from '../math/mathUtils';
import { SolventType } from './types';

export type ProteinFoldType =
  | 'globin_alpha'
  | 'beta_barrel'
  | 'tim_barrel'
  | 'cryo_solenoid';

export type CofactorType =
  | 'heme_fe'
  | 'cu_hemocyanin'
  | 'fe_s_cluster'
  | 'mg_chlorin';

export interface ProteinConfig {
  name: string;
  fold: ProteinFoldType;
  cofactor: CofactorType;
  ribbonColor: string;
  helixRatio: number; // 0.15 .. 0.90
  disulfideBridges: number; // 0 .. 6
  hydrophobicCore: number; // 0.2 .. 0.9
}

export interface ProteinTelemetry {
  foldingStability: number; // 0..100
  catalyticRate: number; // % bonus
  cryoFlexibility: number; // 0..100
  osmoticShield: number; // 0..25
  maxSafeTempK: number;
}

export const DEFAULT_PROTEIN_CONFIG: ProteinConfig = {
  name: 'Myoglobin-Heme Carrier',
  fold: 'globin_alpha',
  cofactor: 'heme_fe',
  ribbonColor: '#0ea5e9',
  helixRatio: 0.75,
  disulfideBridges: 2,
  hydrophobicCore: 0.55,
};

export const AMMONIA_PROTEIN_CONFIG: ProteinConfig = {
  name: 'Cryo-Solenoid Ferredoxin',
  fold: 'cryo_solenoid',
  cofactor: 'fe_s_cluster',
  ribbonColor: '#a855f7',
  helixRatio: 0.42,
  disulfideBridges: 1,
  hydrophobicCore: 0.4,
};

export const PROTEIN_FOLD_INFO: Record<
  ProteinFoldType,
  {
    label: string;
    waterCompat: number;
    ammoniaCompat: number;
    catalyticBase: number;
    osmoticBonus: number;
    desc: string;
  }
> = {
  globin_alpha: {
    label: 'Globin α-Helical Bundle',
    waterCompat: 95,
    ammoniaCompat: 68,
    catalyticBase: 10,
    osmoticBonus: 4,
    desc: '8-helix bundle forming a deep hydrophobic pocket for oxygen/redox carrier cofactors.',
  },
  beta_barrel: {
    label: 'Transmembrane β-Barrel',
    waterCompat: 90,
    ammoniaCompat: 82,
    catalyticBase: 6,
    osmoticBonus: 16,
    desc: 'Rigid antiparallel β-sheet pore regulating ion transport and osmotic pressure.',
  },
  tim_barrel: {
    label: 'TIM-Barrel Catalytic Core',
    waterCompat: 92,
    ammoniaCompat: 72,
    catalyticBase: 22,
    osmoticBonus: 5,
    desc: 'Alternating α-helices and β-strands optimized for rapid enzymatic turnover.',
  },
  cryo_solenoid: {
    label: 'Cryo-Antifreeze Solenoid',
    waterCompat: 72,
    ammoniaCompat: 98,
    catalyticBase: 14,
    osmoticBonus: 12,
    desc: 'Flexible β-solenoid lattice that prevents solvent crystallization at 200 K.',
  },
};

export const COFACTOR_INFO: Record<
  CofactorType,
  {
    label: string;
    metalColor: string;
    ringColor: string;
    ligandColor: string;
    catalyticBonus: number;
    desc: string;
  }
> = {
  heme_fe: {
    label: 'Heme-Fe Porphyrin',
    metalColor: '#f97316',
    ringColor: '#cbd5e1',
    ligandColor: '#ef4444',
    catalyticBonus: 12,
    desc: 'Planar tetrapyrrole ring coordinating Fe²⁺ with a bound O₂ ligand.',
  },
  cu_hemocyanin: {
    label: 'Binuclear Cu²⁺ Center',
    metalColor: '#38bdf8',
    ringColor: '#94a3b8',
    ligandColor: '#f43f5e',
    catalyticBonus: 10,
    desc: 'Dual copper active site efficient in cold, low-oxidizer oceans.',
  },
  fe_s_cluster: {
    label: 'Fe₄S₄ Cubane Cluster',
    metalColor: '#eab308',
    ringColor: '#f97316',
    ligandColor: '#fde047',
    catalyticBonus: 15,
    desc: 'Ancient iron-sulfur electron relay powering vent chemosynthesis.',
  },
  mg_chlorin: {
    label: 'Mg²⁺ Bacteriochlorin',
    metalColor: '#22c55e',
    ringColor: '#cbd5e1',
    ligandColor: '#a855f7',
    catalyticBonus: 11,
    desc: 'Photoreceptive magnesium macrocycle harvesting stellar photons.',
  },
};

export function computeProteinTelemetry(
  config: ProteinConfig,
  solvent: SolventType,
  tempK: number
): ProteinTelemetry {
  const fold = PROTEIN_FOLD_INFO[config.fold];
  const cof = COFACTOR_INFO[config.cofactor];

  const compat = solvent === 'water' ? fold.waterCompat : fold.ammoniaCompat;
  const maxSafeTempK = Math.round(
    (solvent === 'water' ? 318 : 238) +
      config.disulfideBridges * 8 +
      config.hydrophobicCore * 26
  );

  const thermalPenalty = tempK > maxSafeTempK ? (tempK - maxSafeTempK) * 1.4 : 0;
  const foldingStability = clamp(
    Math.round(compat * 0.75 + config.disulfideBridges * 4 - thermalPenalty),
    15,
    100
  );

  const cryoFlexibility = clamp(
    Math.round(100 - config.disulfideBridges * 9 - config.hydrophobicCore * 35 + (solvent === 'ammonia' ? 15 : 0)),
    15,
    100
  );

  const catalyticRate = Math.round(
    (fold.catalyticBase + cof.catalyticBonus) * (0.5 + foldingStability / 200)
  );

  return {
    foldingStability,
    catalyticRate,
    cryoFlexibility,
    osmoticShield: fold.osmoticBonus,
    maxSafeTempK,
  };
}
