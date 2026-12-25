import type { CodonEntry } from './codonEngine';
import type { CustomMolecule } from './customMolecule';
import type { GeneticConfig } from './genetics';
import type { ProteinConfig } from './proteins';

export type SolventType = 'water' | 'ammonia';

export type MembraneType =
  | 'phospholipid'
  | 'ether_lipid'
  | 'cryo_lipopeptide'
  | 'siloxane_polymer';

export type MetabolismType =
  | 'glycolysis_fermentation'
  | 'oxidative_respiration'
  | 'chemosynthesis'
  | 'phototrophy';

export type PolymerType =
  | 'actin_cytoskeleton'
  | 'trehalose_hydrogel'
  | 'chitin_pellicle';

export type OrganelleId =
  | 'nucleus'
  | 'mitochondria'
  | 'chloroplast'
  | 'flagellum'
  | 'cilia_fringe'
  | 'phagosome'
  | 'contractile_vacuole'
  | 'toxin_vesicle'
  | 'pellicle_armor'
  | 'chemosensor';

export type OrganelleCategory = 'Control' | 'Energy' | 'Motility' | 'Metabolic' | 'Defense';

export interface BiochemistryConfig {
  solvent: SolventType;
  temperatureK: number; // Ambient ocean baseline temperature in Kelvin
  salinity: number; // 0..1 (dissolved salts / ionic strength)
  membrane: MembraneType;
  metabolism: MetabolismType;
  polymer: PolymerType;
  pigmentHex: string;
  genetics: GeneticConfig;
  protein: ProteinConfig;
  customMolecule: CustomMolecule;
  moleculeLibrary: CustomMolecule[];
  geneBackboneId: string | null;
  geneSequenceIds: string[];
  proteinSequenceIds: string[];
  signalingLigandId: string | null;
  geneBases: string[];
  codonTable: CodonEntry[];
}

export interface OrganelleDefinition {
  id: OrganelleId;
  name: string;
  ammoniaName: string;
  category: OrganelleCategory;
  maxLevel: number;
  baseEpCost: number;
  requiresNucleus?: boolean;
  color: string;
  ammoniaColor: string;
  description: string;
  effectSummary: string;
}

export interface OrganelleInstance {
  id: OrganelleId;
  level: number;
  angle: number; // Polar angle inside cytoplasm (radians)
  distRatio: number; // Radial distance ratio 0..0.75 from cell center
}

export type ViabilityStatus =
  | 'Optimal'
  | 'Thriving'
  | 'Thermal Stress'
  | 'Membrane Gelation'
  | 'Osmotic Shock';

export interface BiochemistryTelemetry {
  membraneFluidity: number; // 0..100
  osmoticStability: number; // 0..100
  enzymeEfficiency: number; // 0..120
  maxSpeed: number; // px/s
  turnRate: number; // rad/s
  basalAtpDrain: number; // ATP/s
  passiveAtpGain: number; // ATP/s (at full light/vent exposure)
  phagocytosisPower: number; // multiplier
  armorRating: number; // 0..0.75 damage reduction
  maxHpBonus: number;
  maxAtpBonus: number;
  sensorRange: number;
  toxinDps: number;
  status: ViabilityStatus;
  statusColor: string;
}

export interface PlayerCellState {
  x: number;
  y: number;
  z: number; // Depth: 0 (surface) .. 1000 (ocean floor)
  vx: number;
  vy: number;
  vz: number;
  heading: number;
  radius: number;
  hp: number;
  maxHp: number;
  atp: number;
  maxAtp: number;
  biomass: number;
  nextMitosisBiomass: number;
  evoPoints: number;
  generation: number;
  score: number;
  pseudopodPhase: number;
  dashCooldown: number;
  dashTimer: number;
  toxinPulseTimer: number;
  damageFlash: number;
  eatFlash: number;
  localTempK: number;
  localLight: number;
  localVentIntensity: number;
  biochemistry: BiochemistryConfig;
  organelles: OrganelleInstance[];
}

export type NutrientKind = 'organic' | 'mineral' | 'photon' | 'vent_plume';

export interface NutrientParticle {
  id: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  radius: number;
  kind: NutrientKind;
  energy: number;
  biomass: number;
  color: string;
  phase: number;
}

export type MicrobeArchetype = 'ciliate' | 'chemotroph' | 'amoeba' | 'flagellate';

export interface MicrobeNPC {
  id: number;
  archetype: MicrobeArchetype;
  name: string;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  heading: number;
  radius: number;
  hp: number;
  maxHp: number;
  isPredator: boolean;
  color: string;
  accentColor: string;
  phase: number;
  biomassValue: number;
  epValue: number;
}

export interface ThermalVent {
  id: number;
  x: number;
  y: number;
  z: number;
  radius: number;
  intensity: number;
  kind: 'hydrothermal' | 'cryovolcanic';
}

export interface FloatingCallout {
  id: number;
  x: number;
  y: number;
  text: string;
  color: string;
  life: number;
  maxLife: number;
}

export interface CloneCell {
  id: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  heading: number;
  radius: number;
  hp: number;
  maxHp: number;
  color: string;
  phase: number;
  generation: number;
  organelles: OrganelleInstance[];
}

export interface CellWorldState {
  time: number;
  nextEntityId: number;
  player: PlayerCellState;
  clones: CloneCell[];
  nutrients: NutrientParticle[];
  microbes: MicrobeNPC[];
  vents: ThermalVent[];
  callouts: FloatingCallout[];
  paused: boolean;
}
