import { clamp } from '../math/mathUtils';
import {
  DEFAULT_CODON_TABLE,
  DEFAULT_GENE_BASES,
} from './codonEngine';
import {
  computeCustomMoleculeStats,
  createStarterLibrary,
  createStarterMolecule,
} from './customMolecule';
import {
  AMMONIA_GENETIC_CONFIG,
  computeGeneticTelemetry,
  DEFAULT_GENETIC_CONFIG,
} from './genetics';
import {
  AMMONIA_PROTEIN_CONFIG,
  computeProteinTelemetry,
  DEFAULT_PROTEIN_CONFIG,
} from './proteins';
import {
  BiochemistryConfig,
  BiochemistryTelemetry,
  MembraneType,
  MetabolismType,
  OrganelleId,
  OrganelleInstance,
  PolymerType,
  SolventType,
  ViabilityStatus,
} from './types';

export interface BiochemistryPreset {
  id: string;
  label: string;
  subtitle: string;
  config: BiochemistryConfig;
}

export const BIOCHEMISTRY_PRESETS: BiochemistryPreset[] = [
  {
    id: 'terran-amoeba',
    label: 'Terran Shallow Amoeba',
    subtitle: 'H₂O • 293 K • Phospholipid • Oxidative',
    config: {
      solvent: 'water',
      temperatureK: 293,
      salinity: 0.35,
      membrane: 'phospholipid',
      metabolism: 'oxidative_respiration',
      polymer: 'actin_cytoskeleton',
      pigmentHex: '#38bdf8',
      genetics: { ...DEFAULT_GENETIC_CONFIG },
      protein: { ...DEFAULT_PROTEIN_CONFIG },
      customMolecule: createStarterMolecule('ring', 'nucleobase', 'starter-base'),
      moleculeLibrary: createStarterLibrary(),
      geneBackboneId: 'starter-backbone',
      geneSequenceIds: ['starter-base', 'starter-base'],
      proteinSequenceIds: ['starter-aa', 'starter-aa'],
      signalingLigandId: 'starter-signal',
      geneBases: [...DEFAULT_GENE_BASES],
      codonTable: DEFAULT_CODON_TABLE.map((c) => ({ ...c })),
    },
  },
  {
    id: 'titan-cryo',
    label: 'Titan Cryo-Amoeba',
    subtitle: 'NH₃ • 212 K • Cryo-Lipopeptide • Chemosynthesis',
    config: {
      solvent: 'ammonia',
      temperatureK: 212,
      salinity: 0.25,
      membrane: 'cryo_lipopeptide',
      metabolism: 'chemosynthesis',
      polymer: 'trehalose_hydrogel',
      pigmentHex: '#c084fc',
      genetics: { ...AMMONIA_GENETIC_CONFIG },
      protein: { ...AMMONIA_PROTEIN_CONFIG },
      customMolecule: createStarterMolecule('cryo_amide', 'amino_acid', 'starter-aa'),
      moleculeLibrary: createStarterLibrary(),
      geneBackboneId: 'starter-backbone',
      geneSequenceIds: ['starter-base'],
      proteinSequenceIds: ['starter-aa', 'starter-aa'],
      signalingLigandId: 'starter-signal',
      geneBases: [...DEFAULT_GENE_BASES],
      codonTable: DEFAULT_CODON_TABLE.map((c) => ({ ...c })),
    },
  },
  {
    id: 'abyssal-vent',
    label: 'Abyssal Vent Extremophile',
    subtitle: 'H₂O • 350 K • Ether Lipid • Chemosynthesis',
    config: {
      solvent: 'water',
      temperatureK: 350,
      salinity: 0.65,
      membrane: 'ether_lipid',
      metabolism: 'chemosynthesis',
      polymer: 'chitin_pellicle',
      pigmentHex: '#fb923c',
      genetics: {
        backbone: 'borate_ester',
        sugar: 'deoxyribose',
        baseAlphabet: 'metal_pair_4',
        gcRatio: 0.72,
        supercoilDensity: 0.85,
      },
      protein: {
        name: 'Vent Ferredoxin Core',
        fold: 'tim_barrel',
        cofactor: 'fe_s_cluster',
        ribbonColor: '#f97316',
        helixRatio: 0.62,
        disulfideBridges: 5,
        hydrophobicCore: 0.8,
      },
      customMolecule: createStarterMolecule('ring', 'nucleobase', 'starter-base'),
      moleculeLibrary: createStarterLibrary(),
      geneBackboneId: 'starter-backbone',
      geneSequenceIds: ['starter-base'],
      proteinSequenceIds: ['starter-aa'],
      signalingLigandId: 'starter-signal',
      geneBases: [...DEFAULT_GENE_BASES],
      codonTable: DEFAULT_CODON_TABLE.map((c) => ({ ...c })),
    },
  },
];

export const SOLVENT_PROPERTIES: Record<
  SolventType,
  {
    name: string;
    formula: string;
    minTempK: number;
    maxTempK: number;
    defaultTempK: number;
    viscosityFactor: number; // Lower viscosity = faster swimming
    dielectric: number;
    oceanBgTop: string;
    oceanBgMid: string;
    oceanBgBottom: string;
  }
> = {
  water: {
    name: 'Liquid Water Ocean',
    formula: 'H₂O',
    minTempK: 273,
    maxTempK: 373,
    defaultTempK: 293,
    viscosityFactor: 1.0,
    dielectric: 80.1,
    oceanBgTop: '#082f49',
    oceanBgMid: '#071b30',
    oceanBgBottom: '#030816',
  },
  ammonia: {
    name: 'Liquid Ammonia Ocean',
    formula: 'NH₃–H₂O',
    minTempK: 195,
    maxTempK: 245,
    defaultTempK: 212,
    viscosityFactor: 1.24, // ~0.25 cP lower drag -> faster propulsion
    dielectric: 22.4,
    oceanBgTop: '#2e1065',
    oceanBgMid: '#180a36',
    oceanBgBottom: '#090318',
  },
};

export const MEMBRANE_INFO: Record<
  MembraneType,
  { label: string; optTempK: number; sigmaK: number; massPenalty: number; armorBonus: number; desc: string }
> = {
  phospholipid: {
    label: 'Phospholipid Bilayer',
    optTempK: 298,
    sigmaK: 26,
    massPenalty: 0,
    armorBonus: 0,
    desc: 'Classic ester-linked bilayer. Fluid in temperate water; gels in cryogenic ammonia.',
  },
  ether_lipid: {
    label: 'Archaeal Ether Monolayer',
    optTempK: 335,
    sigmaK: 48,
    massPenalty: 0.05,
    armorBonus: 0.08,
    desc: 'Tetraether monolayer resisting extreme heat, acidity, and osmotic shear.',
  },
  cryo_lipopeptide: {
    label: 'Cryo-Lipopeptide',
    optTempK: 214,
    sigmaK: 28,
    massPenalty: -0.05,
    armorBonus: 0,
    desc: 'Branched unsaturated chains tuned for sub-zero NH₃ oceans; denatures above 265 K.',
  },
  siloxane_polymer: {
    label: 'Siloxane Organosilicon',
    optTempK: 265,
    sigmaK: 65,
    massPenalty: 0.14,
    armorBonus: 0.16,
    desc: 'Ultra-wide thermal window & tough structural resilience at the cost of mobility.',
  },
};

export const METABOLISM_INFO: Record<
  MetabolismType,
  { label: string; atpMultiplier: number; basalDrain: number; desc: string }
> = {
  glycolysis_fermentation: {
    label: 'Glycolysis / Fermentation',
    atpMultiplier: 0.9,
    basalDrain: 0.7,
    desc: 'Low-maintenance anaerobic pathway. Modest ATP yield, minimal basal energy cost.',
  },
  oxidative_respiration: {
    label: 'Oxidative Respiration',
    atpMultiplier: 1.45,
    basalDrain: 1.3,
    desc: 'High-yield electron transport chain. Maximizes ATP from engulfed organics.',
  },
  chemosynthesis: {
    label: 'Vent Chemosynthesis',
    atpMultiplier: 1.0,
    basalDrain: 0.9,
    desc: 'Fixes carbon using H₂S or NH₂OH redox gradients near hydrothermal & cryovolcanic vents.',
  },
  phototrophy: {
    label: 'Phototrophic Antennae',
    atpMultiplier: 1.05,
    basalDrain: 1.0,
    desc: 'Harvests downwelling stellar photons in upper ocean layers for steady ATP.',
  },
};

export const POLYMER_INFO: Record<
  PolymerType,
  { label: string; speedMult: number; osmoticBonus: number; armorBonus: number; desc: string }
> = {
  actin_cytoskeleton: {
    label: 'Actin-Myosin Mesh',
    speedMult: 1.15,
    osmoticBonus: 0,
    armorBonus: 0,
    desc: 'Dynamic microfilament lattice accelerating pseudopod extension and phagocytosis.',
  },
  trehalose_hydrogel: {
    label: 'Trehalose Cryo-Hydrogel',
    speedMult: 0.98,
    osmoticBonus: 22,
    armorBonus: 0.04,
    desc: 'Vitrifies cytoplasm against ice crystallization and buffers extreme salinity shifts.',
  },
  chitin_pellicle: {
    label: 'Chitin-Glucan Pellicle',
    speedMult: 0.92,
    osmoticBonus: 10,
    armorBonus: 0.14,
    desc: 'Cross-linked polysaccharide cortex boosting structural integrity and bite defense.',
  },
};

export function getOrganelleLevel(organelles: OrganelleInstance[], id: OrganelleId): number {
  let lvl = 0;
  for (const org of organelles) {
    if (org.id === id) lvl = Math.max(lvl, org.level);
  }
  return lvl;
}

export function computeBiochemistryTelemetry(
  config: BiochemistryConfig,
  organelles: OrganelleInstance[],
  localTempK = config.temperatureK,
  localLight = 0.5,
  localVentIntensity = 0
): BiochemistryTelemetry {
  const mem = MEMBRANE_INFO[config.membrane];
  const met = METABOLISM_INFO[config.metabolism];
  const poly = POLYMER_INFO[config.polymer];
  const solv = SOLVENT_PROPERTIES[config.solvent];

  const nucleusLvl = getOrganelleLevel(organelles, 'nucleus');
  const mitoLvl = getOrganelleLevel(organelles, 'mitochondria');
  const chloroLvl = getOrganelleLevel(organelles, 'chloroplast');
  const flagLvl = getOrganelleLevel(organelles, 'flagellum');
  const ciliaLvl = getOrganelleLevel(organelles, 'cilia_fringe');
  const phagoLvl = getOrganelleLevel(organelles, 'phagosome');
  const vacLvl = getOrganelleLevel(organelles, 'contractile_vacuole');
  const toxinLvl = getOrganelleLevel(organelles, 'toxin_vesicle');
  const armorLvl = getOrganelleLevel(organelles, 'pellicle_armor');
  const sensorLvl = getOrganelleLevel(organelles, 'chemosensor');

  // 1. Membrane Fluidity (Gaussian around optimal temperature)
  const dT = localTempK - mem.optTempK;
  const rawFluidity = Math.exp(-(dT * dT) / (2 * mem.sigmaK * mem.sigmaK)) * 100;
  const membraneFluidity = clamp(Math.round(rawFluidity), 8, 100);

  // 2. Osmotic Stability (salinity stress vs polymer, contractile vacuole & protein porin)
  const protTel = computeProteinTelemetry(config.protein, config.solvent, localTempK);
  const idealSalinity = config.solvent === 'water' ? 0.35 : 0.28;
  const salinityStress = Math.abs(config.salinity - idealSalinity) * 75;
  const osmoticStability = clamp(
    Math.round(78 - salinityStress + poly.osmoticBonus + vacLvl * 15 + protTel.osmoticShield * 0.5),
    10,
    100
  );

  // 3. Enzyme Catalytic Efficiency (incorporates genetic polymer, folded protein, & assembled custom sequences)
  const genTel = computeGeneticTelemetry(config.genetics, config.solvent);
  const customStats = computeCustomMoleculeStats(config.customMolecule, config.solvent);
  const sequenceBonus =
    Math.min(18, config.geneSequenceIds.length * 2.5 + config.proteinSequenceIds.length * 3) +
    (config.geneBackboneId ? 4 : 0) +
    (config.signalingLigandId ? 5 : 0);
  const fluidityFactor = 0.45 + 0.55 * (membraneFluidity / 100);
  const solventMatchBonus =
    (config.solvent === 'ammonia' && config.membrane === 'cryo_lipopeptide') ||
    (config.solvent === 'water' && config.membrane !== 'cryo_lipopeptide')
      ? 1.06
      : 0.92;
  const enzymeEfficiency = Math.max(
    25,
    Math.round(
      100 *
        fluidityFactor *
        solventMatchBonus *
        (1 + nucleusLvl * 0.1) *
        (1 + (genTel.enzymeBonusPct + protTel.catalyticRate + customStats.enzymeBonusPct + sequenceBonus) / 100)
    )
  );

  // 4. Locomotion
  const mobilityFluidityMult = 0.65 + 0.35 * (membraneFluidity / 100);
  const maxSpeed = Math.round(
    (135 + flagLvl * 45) *
      solv.viscosityFactor *
      poly.speedMult *
      (1 - mem.massPenalty) *
      mobilityFluidityMult
  );
  const turnRate = Number((3.4 * (1 + ciliaLvl * 0.3) * mobilityFluidityMult).toFixed(2));

  // 5. Bioenergetics (ATP/s)
  const basalAtpDrain = Number(
    (met.basalDrain + genTel.atpCostDelta + organelles.length * 0.14 + (config.salinity > 0.7 ? 0.3 : 0)).toFixed(2)
  );

  let passiveAtpGain = 0;
  if (config.metabolism === 'phototrophy') {
    passiveAtpGain += 3.2 * localLight;
  }
  if (chloroLvl > 0) {
    passiveAtpGain += chloroLvl * 4.5 * localLight;
  }
  if (config.metabolism === 'chemosynthesis') {
    passiveAtpGain += 1.2 + 6.5 * localVentIntensity;
  }
  passiveAtpGain *= enzymeEfficiency / 100;

  // 6. Combat, Defense & Reserves
  const phagocytosisPower = Number(
    (met.atpMultiplier * (1 + phagoLvl * 0.25) * (config.polymer === 'actin_cytoskeleton' ? 1.12 : 1)).toFixed(2)
  );
  const armorRating = clamp(mem.armorBonus + poly.armorBonus + armorLvl * 0.14, 0, 0.75);
  const maxHpBonus = armorLvl * 25 + vacLvl * 10;
  const maxAtpBonus = mitoLvl * 35;
  const sensorRange = 220 + sensorLvl * 240 + ciliaLvl * 35 + (config.signalingLigandId ? 90 : 0);
  const toxinDps = toxinLvl * 8;

  // 7. Viability Status
  let status: ViabilityStatus = 'Optimal';
  let statusColor = '#34d399';
  if (membraneFluidity < 32) {
    status = localTempK < mem.optTempK ? 'Membrane Gelation' : 'Thermal Stress';
    statusColor = '#f43f5e';
  } else if (osmoticStability < 38) {
    status = 'Osmotic Shock';
    statusColor = '#fb923c';
  } else if (membraneFluidity >= 82 && osmoticStability >= 75) {
    status = 'Thriving';
    statusColor = '#22d3ee';
  }

  return {
    membraneFluidity,
    osmoticStability,
    enzymeEfficiency,
    maxSpeed,
    turnRate,
    basalAtpDrain,
    passiveAtpGain: Number(passiveAtpGain.toFixed(2)),
    phagocytosisPower,
    armorRating,
    maxHpBonus,
    maxAtpBonus,
    sensorRange,
    toxinDps,
    status,
    statusColor,
  };
}
