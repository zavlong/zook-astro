/**
 * Zook Astro: Early Space Age — Headless Simulation Data Contracts
 *
 * Strict architectural boundary: zero React, zero DOM, zero Canvas/Three.js.
 * Designed so `/game` can be extracted into its own standalone package or domain.
 */

import type { RealisticStarSystemResult } from '../../core/data/starSystemData';

export type PrimaryResource = 'ice' | 'gas' | 'organics' | 'silicates' | 'metals';
export type SecondaryResource = 'energy' | 'food' | 'polymers' | 'alloys' | 'electronics';
export type StrategicResource = 'actinides' | 'lanthanides' | 'nobleGases';
export type GameResourceKey = PrimaryResource | SecondaryResource | StrategicResource;
export type ResourceTier = 'primary' | 'secondary' | 'strategic';
export type ResourceMap = Record<GameResourceKey, number>;

export type DepositResourceKey = PrimaryResource | StrategicResource;

export type OrbitalTier = 'inner' | 'home' | 'belt' | 'gas_giants' | 'kuiper';
export type SettlementTier = 'grounded' | 'aerostat' | 'orbital';
export type GameAct = 1 | 2 | 3;
export type TickMode = 'rtwp' | 'wego';

export type DistrictType =
  | 'agriculture'
  | 'urban_research'
  | 'energy'
  | 'extraction'
  | 'alloys'
  | 'electronics'
  | 'polymers'
  | 'spaceport'
  | 'deep_mining';

export type AerostatModuleType =
  | 'gas_skimmer'
  | 'volatile_refinery'
  | 'noble_harvester'
  | 'solar_research';

export type OrbitalModuleType =
  | 'propellant_depot'
  | 'sensor_relay'
  | 'orbital_shipyard'
  | 'trade_hub'
  | 'defense_grid'
  | 'ftl_drydock';

export type ShipBuildLocation = 'grounded_spaceport' | 'orbital_shipyard' | 'ftl_drydock';

export type ShipClassId =
  | 'probe'
  | 'lander'
  | 'shuttle'
  | 'freighter'
  | 'colony_ark'
  | 'corvette'
  | 'frigate'
  | 'ftl_vessel';

export type TechId =
  | 'lunar_isru'
  | 'modular_spaceports'
  | 'advanced_alloys'
  | 'rare_earth_recycling'
  | 'cryo_seals_radiators'
  | 'aerostat_habitats'
  | 'nuclear_thermal_propulsion'
  | 'belt_prospecting'
  | 'heavy_noble_distillation'
  | 'fusion_torch_drives'
  | 'closed_loop_arcology'
  | 'ftl_field_theory';

export interface ActiveConstruction<T extends string> {
  item: T;
  factionId: string;
  monthsRemaining: number;
  totalMonths: number;
}

export interface VoronoiCell {
  id: string;
  siteIndex: number;
  name: string;
  x: number;
  y: number;
  lat: number;
  lon: number;
  dir: [number, number, number];
  isOcean: boolean;
  polygon: [number, number][];
  neighbors: number[];
  climateTempK: number;
  biome: string;
  bonusResource: GameResourceKey | null;
  bonusMultiplier: number;
  ownerFactionId: string | null;
  district: DistrictType | null;
  construction: ActiveConstruction<DistrictType> | null;
}

export interface AerostatSlot {
  slotIndex: number;
  ownerFactionId: string | null;
  module: AerostatModuleType | null;
  construction: ActiveConstruction<AerostatModuleType> | null;
}

export interface OrbitalSlot {
  slotIndex: number;
  ownerFactionId: string | null;
  module: OrbitalModuleType | null;
  construction: ActiveConstruction<OrbitalModuleType> | null;
}

export interface OrbitalZoneState {
  bodyId: string;
  slots: OrbitalSlot[];
  /** Normalized per-faction orbital control shares summing to 1.0 (or empty if unoccupied). */
  controlShares: Record<string, number>;
}

export interface WorldBody {
  id: string;
  name: string;
  parentId?: string;
  kind: 'planet' | 'moon' | 'belt_dwarf';
  orbitalTier: OrbitalTier;
  sourceZoneIdx: number;
  sourceBodyIdx: number;
  sourceMoonIdx?: number;
  orbitAU: number;
  orbitAngleRad: number;
  orbitSpeedRadPerMonth: number;
  surfaceTempK: number;
  pressureBar: number;
  gravityG: number;
  radiusEarth: number;
  densityGcm3: number;
  rockFrac: number;
  iceFrac: number;
  gasFrac: number;
  gases: Record<string, number>;
  atmosphereType: string;
  planetClass: string;
  colorHex: string;
  hasRings: boolean;
  isHomeworld: boolean;
  isMolten: boolean;
  isGasOrIceGiant: boolean;
  hasAerostatSweetSpot: boolean;
  /** Strictly 0 or 1..3 per spec. */
  aerostatSlotCap: number;
  orbitalSlotCap: number;
  /** Relative richness multipliers [0.0 .. 2.5]. */
  depositRichness: Record<DepositResourceKey, number>;
  /** World Core species-relative habitability baseline [0 .. 1]. */
  baseHabitability: number;
  voronoiCells: VoronoiCell[];
  aerostatSlots: AerostatSlot[];
  orbitalZone: OrbitalZoneState;
}

export interface FleetUnit {
  id: string;
  name: string;
  factionId: string;
  shipClass: ShipClassId;
  bodyId: string;
  targetBodyId: string | null;
  transitMonthsRemaining: number;
  transitTotalMonths: number;
  hull: number;
  maxHull: number;
  attack: number;
  defense: number;
  canEnterAtmosphere: boolean;
  isFtl: boolean;
}

export interface ShipConstructionOrder {
  id: string;
  factionId: string;
  bodyId: string;
  shipClass: ShipClassId;
  monthsRemaining: number;
  totalMonths: number;
}

export interface HomeworldDepletionState {
  lanthanideReserveFrac: number;
  actinideReserveFrac: number;
  nobleGasReserveFrac: number;
  cumulativeStrategicExtracted: number;
  phaseLabel: string;
  milestonesTriggered: string[];
}

export interface DiplomacyRelation {
  trust: number;
  treatyActive: boolean;
  blockaded: boolean;
}

export interface FtlProjectState {
  bodyId: string;
  monthsRemaining: number;
  totalMonths: number;
  completed: boolean;
}

export interface FactionState {
  id: string;
  name: string;
  shortName: string;
  colorHex: string;
  isPlayer: boolean;
  resources: ResourceMap;
  netFlow: ResourceMap;
  shippingTaxLastMonth: { ice: number; energy: number };
  unlockedTechs: TechId[];
  activeTech: { techId: TechId; progress: number; cost: number } | null;
  researchPerMonth: number;
  diplomacy: Record<string, DiplomacyRelation>;
  buyoutPressure: Record<string, number>;
  ftlProject: FtlProjectState | null;
}

export type DiplomacyActionType = 'propose_treaty' | 'commercial_buyout' | 'orbital_blockade' | 'lift_blockade';

export type GameOrder =
  | {
      id: string;
      kind: 'build_district';
      factionId: string;
      bodyId: string;
      cellId: string;
      district: DistrictType;
    }
  | {
      id: string;
      kind: 'build_aerostat';
      factionId: string;
      bodyId: string;
      slotIndex: number;
      module: AerostatModuleType;
    }
  | {
      id: string;
      kind: 'build_orbital';
      factionId: string;
      bodyId: string;
      slotIndex: number;
      module: OrbitalModuleType;
    }
  | {
      id: string;
      kind: 'build_ship';
      factionId: string;
      bodyId: string;
      shipClass: ShipClassId;
    }
  | {
      id: string;
      kind: 'move_fleet';
      factionId: string;
      fleetId: string;
      targetBodyId: string;
      arrivalMode?: 'orbit' | 'atmosphere';
    }
  | {
      id: string;
      kind: 'research_tech';
      factionId: string;
      techId: TechId;
    }
  | {
      id: string;
      kind: 'diplomacy_action';
      factionId: string;
      targetFactionId: string;
      action: DiplomacyActionType;
    }
  | {
      id: string;
      kind: 'start_ftl_vessel';
      factionId: string;
      bodyId: string;
    };

export type GameOrderDraft = GameOrder extends infer O
  ? O extends GameOrder
    ? Omit<O, 'id' | 'factionId'>
    : never
  : never;

export type TickEventKind =
  | 'skirmish'
  | 'orbital_split'
  | 'voronoi_overflow'
  | 'depletion'
  | 'construction'
  | 'tech'
  | 'diplomacy'
  | 'victory';

export interface TickEvent {
  id: string;
  kind: TickEventKind;
  month: number;
  title: string;
  detail: string;
  bodyId?: string;
}

export type VictoryPath =
  | 'unification_ally'
  | 'unification_buy'
  | 'unification_conquer'
  | 'ftl_vessel';

export interface VictoryProgress {
  allyPct: number;
  buyPct: number;
  conquerPct: number;
  ftlPct: number;
}

export interface VictoryState {
  achieved: boolean;
  winnerFactionId: string | null;
  path: VictoryPath | null;
  month: number | null;
  unificationProgress: VictoryProgress;
}

export interface GameState {
  seed: number;
  systemName: string;
  startYear: number;
  month: number;
  act: GameAct;
  tickMode: TickMode;
  homeworldId: string;
  homeworldTempK: number;
  homeworldPressureBar: number;
  homeworldDepletion: HomeworldDepletionState;
  starSystem: RealisticStarSystemResult;
  bodies: WorldBody[];
  factions: FactionState[];
  fleets: FleetUnit[];
  shipQueue: ShipConstructionOrder[];
  pendingOrders: GameOrder[];
  eventLog: TickEvent[];
  lastTickEvents: TickEvent[];
  victory: VictoryState;
  nextEntitySeq: number;
}

export interface ResourceMeta {
  key: GameResourceKey;
  label: string;
  shortLabel: string;
  tier: ResourceTier;
  colorHex: string;
}

export interface DistrictDef {
  id: DistrictType;
  label: string;
  shortLabel: string;
  description: string;
  cost: Partial<ResourceMap>;
  buildMonths: number;
  inputs: Partial<ResourceMap>;
  outputs: Partial<ResourceMap>;
  research: number;
  allowedOnHomeworld: boolean;
  allowsGroundShips: boolean;
  requiresTech?: TechId;
}

export interface AerostatModuleDef {
  id: AerostatModuleType;
  label: string;
  shortLabel: string;
  description: string;
  cost: Partial<ResourceMap>;
  buildMonths: number;
  inputs: Partial<ResourceMap>;
  outputs: Partial<ResourceMap>;
  research: number;
}

export interface OrbitalModuleDef {
  id: OrbitalModuleType;
  label: string;
  shortLabel: string;
  description: string;
  cost: Partial<ResourceMap>;
  buildMonths: number;
  inputs: Partial<ResourceMap>;
  outputs: Partial<ResourceMap>;
  research: number;
  controlWeight: number;
  requiresTech?: TechId;
}

export interface ShipClassDef {
  id: ShipClassId;
  label: string;
  description: string;
  buildLocation: ShipBuildLocation;
  canEnterAtmosphere: boolean;
  isFtl: boolean;
  cost: Partial<ResourceMap>;
  buildMonths: number;
  maxHull: number;
  attack: number;
  defense: number;
  transitSpeedTiersPerMonth: number;
  requiresTech?: TechId;
}

export interface TechDef {
  id: TechId;
  label: string;
  act: GameAct;
  cost: number;
  prerequisites: TechId[];
  summary: string;
  propulsionTaxReduction?: number;
}

export interface BodyAccessReport {
  canGround: boolean;
  groundLockReason: string | null;
  groundIsPermanentPreFtlLock: boolean;
  canAerostat: boolean;
  aerostatLockReason: string | null;
  canOrbital: boolean;
  unlockActLabel: string;
}
