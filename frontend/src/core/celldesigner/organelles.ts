import { OrganelleDefinition, OrganelleId } from './types';

export const ORGANELLE_CATALOG: Record<OrganelleId, OrganelleDefinition> = {
  nucleus: {
    id: 'nucleus',
    name: 'Eukaryotic Nucleus',
    ammoniaName: 'Cryo-Karyon Vault',
    category: 'Control',
    maxLevel: 3,
    baseEpCost: 4,
    color: '#a855f7',
    ammoniaColor: '#c084fc',
    description:
      'Membrane-bound genetic vault that coordinates complex organelle synthesis and boosts enzyme regulation.',
    effectSummary: 'Unlocks Tier-2 organelles, +10% enzyme efficiency/lvl',
  },
  mitochondria: {
    id: 'mitochondria',
    name: 'Mitochondrion',
    ammoniaName: 'Cryo-Redoxosome',
    category: 'Energy',
    maxLevel: 3,
    baseEpCost: 3,
    color: '#f97316',
    ammoniaColor: '#38bdf8',
    description:
      'Cristae-folded bioenergetic powerhouse that amplifies ATP synthesis and expands cellular energy reserves.',
    effectSummary: '+35 Max ATP & +18% metabolic yield per level',
  },
  chloroplast: {
    id: 'chloroplast',
    name: 'Chloroplast Plastid',
    ammoniaName: 'Retinal Cryo-Plastid',
    category: 'Energy',
    maxLevel: 3,
    baseEpCost: 3,
    requiresNucleus: true,
    color: '#22c55e',
    ammoniaColor: '#a855f7',
    description:
      'Thylakoid pigment arrays that harvest stellar photons in the upper photic zone for passive ATP.',
    effectSummary: '+4.5 ATP/s in photic zone per level',
  },
  flagellum: {
    id: 'flagellum',
    name: 'Rotary Flagellum',
    ammoniaName: 'Cryo-Helical Flagellum',
    category: 'Motility',
    maxLevel: 3,
    baseEpCost: 2,
    color: '#06b6d4',
    ammoniaColor: '#67e8f9',
    description:
      'Proton-driven whip filament propelling the cell through viscous fluid with high-speed burst dashes.',
    effectSummary: '+45 px/s top speed & faster dash recovery per level',
  },
  cilia_fringe: {
    id: 'cilia_fringe',
    name: 'Ciliary Fringe',
    ammoniaName: 'Tactile Cilia Array',
    category: 'Motility',
    maxLevel: 3,
    baseEpCost: 2,
    color: '#38bdf8',
    ammoniaColor: '#818cf8',
    description:
      'Coordinated microtubule oars around the membrane for rapid turning and micro-current nutrient sweeping.',
    effectSummary: '+30% turn rate & +12 px nutrient pull radius per level',
  },
  phagosome: {
    id: 'phagosome',
    name: 'Lysosomal Phagosome',
    ammoniaName: 'Acid-Ammoniolysosome',
    category: 'Metabolic',
    maxLevel: 3,
    baseEpCost: 3,
    color: '#eab308',
    ammoniaColor: '#f59e0b',
    description:
      'Enzymatic digestive vacuole that rapidly breaks down engulfed microbes and macromolecular detritus.',
    effectSummary: '+25% phagocytosis damage & +20% biomass gain per level',
  },
  contractile_vacuole: {
    id: 'contractile_vacuole',
    name: 'Contractile Vacuole',
    ammoniaName: 'Cryo-Osmotic Bladder',
    category: 'Defense',
    maxLevel: 3,
    baseEpCost: 2,
    color: '#60a5fa',
    ammoniaColor: '#2dd4bf',
    description:
      'Rhythmic fluid pump that expels excess solvent, stabilizing osmotic pressure and repairing membrane tears.',
    effectSummary: '+15% osmotic stability & +1.8 HP/s regen per level',
  },
  toxin_vesicle: {
    id: 'toxin_vesicle',
    name: 'Cnidocyst Toxin Sac',
    ammoniaName: 'Cyanide Cryo-Vesicle',
    category: 'Defense',
    maxLevel: 3,
    baseEpCost: 4,
    requiresNucleus: true,
    color: '#f43f5e',
    ammoniaColor: '#fb7185',
    description:
      'Discharges a localized lytic cloud when predators approach, damaging nearby rival microbes.',
    effectSummary: 'Deals 8 DPS aura to nearby microbes per level',
  },
  pellicle_armor: {
    id: 'pellicle_armor',
    name: 'Silicate Test Plates',
    ammoniaName: 'Chitin-Clathrate Shell',
    category: 'Defense',
    maxLevel: 3,
    baseEpCost: 3,
    requiresNucleus: true,
    color: '#94a3b8',
    ammoniaColor: '#cbd5e1',
    description:
      'Biomineralized outer armor plates embedded in the cortex, absorbing predatory bites and thermal shock.',
    effectSummary: '+14% damage reduction & +25 Max HP per level',
  },
  chemosensor: {
    id: 'chemosensor',
    name: 'Chemoreceptor Array',
    ammoniaName: 'Cryo-Plume Sensor',
    category: 'Metabolic',
    maxLevel: 2,
    baseEpCost: 2,
    color: '#34d399',
    ammoniaColor: '#2dd4bf',
    description:
      'Transmembrane receptor clusters that detect distant nutrient clouds and thermal vent gradients.',
    effectSummary: 'Reveals directional vectors to rich nutrients & vents',
  },
};

export const ORGANELLE_LIST: OrganelleDefinition[] = Object.values(ORGANELLE_CATALOG);

export function getOrganelleUpgradeCost(id: OrganelleId, currentLevel: number): number {
  const def = ORGANELLE_CATALOG[id];
  return def.baseEpCost + currentLevel * 2;
}
