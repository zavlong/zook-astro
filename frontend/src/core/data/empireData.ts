/**
 * Zook Astro — Empire Data Contracts, Phenotypes, Ethics & Government Palettes
 *
 * Pure data layer: zero DOM, zero Canvas, zero Three.js, zero React, zero generation logic.
 */

export type AlienPhenotypeId =
  | 'humanoid'
  | 'reptilian'
  | 'avian'
  | 'arthropoid'
  | 'molluscoid'
  | 'plantoid'
  | 'fungoid'
  | 'lithoid'
  | 'aquatic'
  | 'synthetic'
  | 'energy';

export interface AlienPhenotype {
  id: AlienPhenotypeId;
  name: string;
  icon: string;
  description: string;
  favoredBiomes: string[];
}

export const ALIEN_PHENOTYPES: Record<AlienPhenotypeId, AlienPhenotype> = {
  humanoid: {
    id: 'humanoid',
    name: 'Humanoid',
    icon: '👤',
    description: 'Bipedal mammalian upright species with high adaptable generalist traits.',
    favoredBiomes: ['Continental', 'Temperate', 'Savannah'],
  },
  reptilian: {
    id: 'reptilian',
    name: 'Reptilian',
    icon: '🦎',
    description: 'Cold-blooded scaled saurian beings with robust thermal resilience and territorial clans.',
    favoredBiomes: ['Arid', 'Desert', 'Tropical'],
  },
  avian: {
    id: 'avian',
    name: 'Avian',
    icon: '🦅',
    description: 'Feathered endotherms with hollow carbon bones and acute spatial-stellar navigation.',
    favoredBiomes: ['Alpine', 'Savannah', 'Cloud Forests'],
  },
  arthropoid: {
    id: 'arthropoid',
    name: 'Arthropoid',
    icon: '🦗',
    description: 'Chitin-armored multi-limbed insectoids structured in hyper-coordinated hive castes.',
    favoredBiomes: ['Subterranean', 'Jungle', 'Deserts'],
  },
  molluscoid: {
    id: 'molluscoid',
    name: 'Molluscoid',
    icon: '🐙',
    description: 'Soft-bodied tentacled amphibious cephalopods adept at fluid pressure and acoustics.',
    favoredBiomes: ['Ocean', 'Archipelago', 'Trench'],
  },
  plantoid: {
    id: 'plantoid',
    name: 'Plantoid',
    icon: '🌿',
    description: 'Photosynthetic cellulose organisms linked via deep soil neural rhizome webs.',
    favoredBiomes: ['Continental', 'Tropical', 'Garden Worlds'],
  },
  fungoid: {
    id: 'fungoid',
    name: 'Fungoid',
    icon: '🍄',
    description: 'Mycelial spore-network organisms flourishing in humid organic decomposition zones.',
    favoredBiomes: ['Swamp', 'Fungal Caves', 'Dense Rainbelt'],
  },
  lithoid: {
    id: 'lithoid',
    name: 'Lithoid',
    icon: '💎',
    description: 'Silicon-crystalline beings sustained through mineral metabolism and tectonic harmonics.',
    favoredBiomes: ['Tomb Worlds', 'Barren Craters', 'Basalt Plains'],
  },
  aquatic: {
    id: 'aquatic',
    name: 'Aquatic',
    icon: '🐬',
    description: 'Hydrodynamic pelagic beings inhabiting immense global oceanic mantle depths.',
    favoredBiomes: ['Ocean Worlds', 'Glacial Under-ice', 'Pelagic'],
  },
  synthetic: {
    id: 'synthetic',
    name: 'Synthetic / Cybernetic',
    icon: '🤖',
    description: 'Self-replicating computational automata or cybernetic neural collectives.',
    favoredBiomes: ['Machine Worlds', 'Radiated Worlds', 'Any'],
  },
  energy: {
    id: 'energy',
    name: 'Energy / Ethereal',
    icon: '⚡',
    description: 'Non-corporeal electromagnetic lifeforms dwelling in high-energy plasma fields.',
    favoredBiomes: ['Plasma Belts', 'Auroral Worlds', 'Coronal'],
  },
};

export const PHENOTYPE_LIST: AlienPhenotype[] = Object.values(ALIEN_PHENOTYPES);

export type EmpireEthicId =
  | 'militarist'
  | 'pacifist'
  | 'authoritarian'
  | 'egalitarian'
  | 'materialist'
  | 'spiritualist'
  | 'xenophile'
  | 'xenophobe'
  | 'gestalt';

export interface EmpireEthic {
  id: EmpireEthicId;
  name: string;
  icon: string;
  oppositeId?: EmpireEthicId;
  description: string;
}

export const EMPIRE_ETHICS: Record<EmpireEthicId, EmpireEthic> = {
  militarist: {
    id: 'militarist',
    name: 'Militarist',
    icon: '⚔️',
    oppositeId: 'pacifist',
    description: 'Martial prowess, fleet supremacy, and conquest drive state policy.',
  },
  pacifist: {
    id: 'pacifist',
    name: 'Pacifist',
    icon: '🕊️',
    oppositeId: 'militarist',
    description: 'Diplomatic consensus, non-violence, and internal prosperity are paramount.',
  },
  authoritarian: {
    id: 'authoritarian',
    name: 'Authoritarian',
    icon: '👑',
    oppositeId: 'egalitarian',
    description: 'Hierarchical social order and supreme central command maintain order.',
  },
  egalitarian: {
    id: 'egalitarian',
    name: 'Egalitarian',
    icon: '⚖️',
    oppositeId: 'authoritarian',
    description: 'Democratic liberties, individual merit, and equal representation for all.',
  },
  materialist: {
    id: 'materialist',
    name: 'Materialist',
    icon: '🔬',
    oppositeId: 'spiritualist',
    description: 'Empirical rationalism, automation, and technological ascendancy.',
  },
  spiritualist: {
    id: 'spiritualist',
    name: 'Spiritualist',
    icon: '✨',
    oppositeId: 'materialist',
    description: 'Cosmic consciousness, psionic mysteries, and sacred reverence.',
  },
  xenophile: {
    id: 'xenophile',
    name: 'Xenophile',
    icon: '🤝',
    oppositeId: 'xenophobe',
    description: 'Active celebration of diverse species, cultural exchange, and migration.',
  },
  xenophobe: {
    id: 'xenophobe',
    name: 'Xenophobe',
    icon: '🛡️',
    oppositeId: 'xenophile',
    description: 'Species preservation, planetary purity, and suspicion of outsiders.',
  },
  gestalt: {
    id: 'gestalt',
    name: 'Gestalt Consciousness',
    icon: '🧠',
    description: 'Billions of semi-autonomous bodies united under an indivisible hivemind.',
  },
};

export const ETHICS_LIST: EmpireEthic[] = Object.values(EMPIRE_ETHICS);

export type EmpireGovernmentTypeId =
  | 'democracy'
  | 'oligarchy'
  | 'autocracy'
  | 'technocracy'
  | 'theocracy'
  | 'hivemind'
  | 'feudal';

export interface EmpireGovernmentType {
  id: EmpireGovernmentTypeId;
  name: string;
  icon: string;
  description: string;
  typicalCivics: string[];
}

export const EMPIRE_GOVERNMENTS: Record<EmpireGovernmentTypeId, EmpireGovernmentType> = {
  democracy: {
    id: 'democracy',
    name: 'Representative Democracy',
    icon: '🗳️',
    description: 'Rulers are chosen via open interstellar elections and planetary assemblies.',
    typicalCivics: ['Beacon of Liberty', 'Citizen Service', 'Idealistic Foundation'],
  },
  oligarchy: {
    id: 'oligarchy',
    name: 'Corporate Directorate',
    icon: '💼',
    description: 'Leadership is selected by influential merchant cartels and industrial boards.',
    typicalCivics: ['Corporate Dominance', 'Ruthless Competition', 'Technological Concession'],
  },
  autocracy: {
    id: 'autocracy',
    name: 'Imperial Dynastic Realm',
    icon: '👑',
    description: 'Absolute dynastic sovereign with unquestioned rule across star systems.',
    typicalCivics: ['Aristocratic Elite', 'Philosopher King', 'Imperial Cult'],
  },
  technocracy: {
    id: 'technocracy',
    name: 'Technocratic Directorate',
    icon: '🧪',
    description: 'Scientific and analytical ministers govern based on empirical optimization.',
    typicalCivics: ['Scientific Ascendancy', 'Mechanized Logistics', 'Calculated Consensus'],
  },
  theocracy: {
    id: 'theocracy',
    name: 'Theocratic Synod',
    icon: '⛪',
    description: 'High hierophants and spiritual dogmas guide celestial legislation.',
    typicalCivics: ['Exalted Priesthood', 'Sacred Asceticism', 'Divine Mandate'],
  },
  hivemind: {
    id: 'hivemind',
    name: 'Hive Mind / Collective',
    icon: '🌐',
    description: 'A single psionic or biological consciousness acting as an indivisible whole.',
    typicalCivics: ['Subsumed Will', 'One Mind', 'Pooled Synapses'],
  },
  feudal: {
    id: 'feudal',
    name: 'Feudal Star League',
    icon: '🛡️',
    description: 'Sworn baronies, warrior clans, and planetary lords loyal to a high chancellor.',
    typicalCivics: ['Feudal Realm', 'Warrior Culture', 'Martial Clans'],
  },
};

export const GOVERNMENT_LIST: EmpireGovernmentType[] = Object.values(EMPIRE_GOVERNMENTS);

export type ColonyDesignation =
  | 'Capital'
  | 'Colony'
  | 'Mining Outpost'
  | 'Research Station'
  | 'Industrial Hub'
  | 'Agri-World'
  | 'Tourism Station'
  | 'Trade Station';

export interface SectorEmpire {
  id: string;
  name: string;
  color: string;
  phenotype: AlienPhenotype;
  government: EmpireGovernmentType;
  ethics: EmpireEthic[];
  homeworldSystemId: string;
  homeworldName: string;
  homeworldCoord: string;
  homeworldPlanetKey?: string;
  claimedSystemIds: string[];
  claimedPlanetKeys: string[];
  planetDesignations?: Record<string, ColonyDesignation>;
  createdAt: number;
}

export const EMPIRE_COLOR_PALETTE: { name: string; hex: string }[] = [
  { name: 'Emerald', hex: '#10b981' },
  { name: 'Violet', hex: '#8b5cf6' },
  { name: 'Solar Amber', hex: '#f59e0b' },
  { name: 'Crimson', hex: '#ef4444' },
  { name: 'Cyan Neon', hex: '#06b6d4' },
  { name: 'Magenta', hex: '#ec4899' },
  { name: 'Cobalt', hex: '#3b82f6' },
  { name: 'Lime', hex: '#84cc16' },
  { name: 'Radiant Orange', hex: '#f97316' },
  { name: 'Indigo', hex: '#6366f1' },
  { name: 'Rose', hex: '#f43f5e' },
  { name: 'Teal', hex: '#14b8a6' },
  { name: 'Gold', hex: '#eab308' },
  { name: 'Sky Blue', hex: '#0ea5e9' },
];

export interface ColonyPopulationStats {
  total: number;
  totalFormatted: string;
  orbitalCrew: number;
  orbitalCrewFormatted: string;
  growthRatePct: number;
  urbanizationPct: number;
  habitabilityPct: number;
  habitatMode: string;
  stabilityPct: number;
  moralePct: number;
}

export interface ColonyTechStats {
  tier: number;
  tierRoman: 'I' | 'II' | 'III' | 'IV' | 'V';
  techLevel: number;
  kardashevIndex: string;
  physicsRp: number;
  engineeringRp: number;
  societyRp: number;
  totalRp: number;
  automationPct: number;
  breakthroughs: string[];
}

export interface ColonyResourceFlows {
  energy: number;
  minerals: number;
  alloys: number;
  food: number;
  consumerGoods: number;
  exotics: number;
  exoticLabel: string;
}

export interface ColonyEconomyStats {
  gdpBillions: number;
  gdpFormatted: string;
  gdpPerCapitaCr: number;
  netBalanceBillions: number;
  netBalanceFormatted: string;
  infrastructureClass: string;
  infrastructureScore: number;
  flows: ColonyResourceFlows;
  primaryExports: string[];
}

export interface ColonyStatusReport {
  stationName: string;
  stationArchetype: string;
  hostName: string;
  hostClass: string;
  isMoon: boolean;
  designation: ColonyDesignation;
  empire: SectorEmpire;
  colonyAgeYears: number;
  population: ColonyPopulationStats;
  tech: ColonyTechStats;
  economy: ColonyEconomyStats;
}

export function getStationArchetypeLabel(designation: ColonyDesignation): string {
  switch (designation) {
    case 'Capital':
      return 'Imperial Citadel Starbase';
    case 'Colony':
      return 'Stanford Torus Ring Station';
    case 'Mining Outpost':
      return 'Orbital Ore Refinery & Mass-Driver';
    case 'Research Station':
      return 'Deep-Space Observatory & Xenology Array';
    case 'Industrial Hub':
      return 'Orbital Drydock Shipyard & Foundry';
    case 'Agri-World':
      return 'Orbital Hydroponic Bio-Dome Hub';
    case 'Tourism Station':
      return 'Orbital Panorama Resort & Vista Ring';
    case 'Trade Station':
      return 'Interstellar Free-Port & Cargo Exchange';
    default:
      return 'Orbital Colony Station';
  }
}
