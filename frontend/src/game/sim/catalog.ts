/**
 * Zook Astro: Early Space Age — Game Catalog (Resources, Districts, Modules, Ships, Techs)
 *
 * Pure data & static shipping-tax formulas. Zero React/DOM/Three.js coupling.
 */

import type {
  AerostatModuleDef,
  AerostatModuleType,
  DistrictDef,
  DistrictType,
  FactionState,
  GameResourceKey,
  OrbitalModuleDef,
  OrbitalModuleType,
  OrbitalTier,
  ResearchField,
  ResourceMap,
  ResourceMeta,
  ShipClassDef,
  ShipClassId,
  TechDef,
  TechId,
  VoronoiCell,
  WorldBody,
} from './types';

export const RESEARCH_FIELDS: readonly ResearchField[] = [
  'physics',
  'materials',
  'engineering',
  'mathematics',
  'biology',
];

export const RESEARCH_FIELD_META: Record<
  ResearchField,
  { field: ResearchField; label: string; shortLabel: string; colorHex: string }
> = {
  physics: { field: 'physics', label: 'Physics', shortLabel: 'PHYS', colorHex: '#58c4ff' },
  materials: { field: 'materials', label: 'Materials Science', shortLabel: 'MAT', colorHex: '#f472b6' },
  engineering: { field: 'engineering', label: 'Engineering', shortLabel: 'ENG', colorHex: '#fb923c' },
  mathematics: { field: 'mathematics', label: 'Mathematics & Computing', shortLabel: 'MATH', colorHex: '#a78bfa' },
  biology: { field: 'biology', label: 'Biology & Medicine', shortLabel: 'BIO', colorHex: '#4fd6a2' },
};

export const RESOURCE_KEYS: readonly GameResourceKey[] = [
  'population',
  'money',
  'water',
  'ammonia',
  'oxygen',
  'gas',
  'organics',
  'silicates',
  'metals',
  'energy',
  'food',
  'polymers',
  'alloys',
  'electronics',
  'actinides',
  'lanthanides',
  'nobleGases',
  'antimatter',
];

/**
 * Physical cargo mass (tonnes per game unit) for rocket payload & shuttle bay math.
 * Compact high-value manufactured goods pack far more units per tonne of Δv capacity
 * than bulky raw propellants, ice, ore, or silicates.
 */
export const RESOURCE_CARGO_MASS_PER_UNIT: Record<GameResourceKey, number> = {
  // Civic (non-cargo pools)
  population: 1.0,
  money: 1.0,
  energy: 1.0,
  // Bulk primary raw materials & propellants (heavy)
  water: 1.0,
  ammonia: 1.0,
  oxygen: 1.0,
  gas: 1.2,
  organics: 1.0,
  silicates: 1.2,
  metals: 1.25,
  // Compact manufactured & refined goods (light)
  food: 0.45,
  polymers: 0.20,
  alloys: 0.55,
  electronics: 0.10,
  // Trace high-value strategics
  actinides: 0.35,
  lanthanides: 0.35,
  nobleGases: 0.35,
  antimatter: 0.05,
};

export function getResourceCargoMassT(key: GameResourceKey): number {
  return RESOURCE_CARGO_MASS_PER_UNIT[key] ?? 1.0;
}

export const RESOURCES: readonly ResourceMeta[] = [
  // Civic (Territory Claiming & Empire)
  { key: 'population', label: 'Population (Settlers & Workforce)', shortLabel: 'POP', tier: 'civic', colorHex: '#2dd4bf', cargoMassPerUnitT: 1.0 },
  { key: 'money', label: 'Money (Treasury Credits)', shortLabel: 'CR', tier: 'civic', colorHex: '#facc15', cargoMassPerUnitT: 1.0 },
  // Primary (Astrophysical Volatiles & Solids)
  { key: 'water', label: 'Water / Ice (H₂O)', shortLabel: 'H2O', tier: 'primary', colorHex: '#38bdf8', cargoMassPerUnitT: 1.0 },
  { key: 'ammonia', label: 'Ammonia & Nitrates (NH₃)', shortLabel: 'NH3', tier: 'primary', colorHex: '#818cf8', cargoMassPerUnitT: 1.0 },
  { key: 'oxygen', label: 'Oxygen (O₂)', shortLabel: 'O2', tier: 'primary', colorHex: '#7dd3fc', cargoMassPerUnitT: 1.0 },
  { key: 'gas', label: 'Hydrogen & Helium (H₂/He)', shortLabel: 'H/He', tier: 'primary', colorHex: '#a78bfa', cargoMassPerUnitT: 1.2 },
  { key: 'organics', label: 'Organics (Hydrocarbons)', shortLabel: 'ORG', tier: 'primary', colorHex: '#d99b52', cargoMassPerUnitT: 1.0 },
  { key: 'silicates', label: 'Silicates', shortLabel: 'SIL', tier: 'primary', colorHex: '#cbd5e1', cargoMassPerUnitT: 1.2 },
  { key: 'metals', label: 'Bulk Metals', shortLabel: 'MET', tier: 'primary', colorHex: '#94a3b8', cargoMassPerUnitT: 1.25 },
  // Secondary
  { key: 'energy', label: 'Energy', shortLabel: 'PWR', tier: 'secondary', colorHex: '#f5b84c', cargoMassPerUnitT: 1.0 },
  { key: 'food', label: 'Food & Life Support', shortLabel: 'FOD', tier: 'secondary', colorHex: '#4fd6a2', cargoMassPerUnitT: 0.45 },
  { key: 'polymers', label: 'Polymers', shortLabel: 'POL', tier: 'secondary', colorHex: '#c084fc', cargoMassPerUnitT: 0.20 },
  { key: 'alloys', label: 'Structural Alloys', shortLabel: 'ALY', tier: 'secondary', colorHex: '#fb923c', cargoMassPerUnitT: 0.55 },
  { key: 'electronics', label: 'Electronics', shortLabel: 'ELC', tier: 'secondary', colorHex: '#58c4ff', cargoMassPerUnitT: 0.10 },
  // Strategic
  { key: 'actinides', label: 'Actinides', shortLabel: 'ACT', tier: 'strategic', colorHex: '#a3e635', cargoMassPerUnitT: 0.35 },
  { key: 'lanthanides', label: 'Lanthanides', shortLabel: 'LAN', tier: 'strategic', colorHex: '#f472b6', cargoMassPerUnitT: 0.35 },
  { key: 'nobleGases', label: 'Heavy Noble Gases', shortLabel: 'NOB', tier: 'strategic', colorHex: '#fde047', cargoMassPerUnitT: 0.35 },
  { key: 'antimatter', label: 'Antimatter (e⁺/p̄)', shortLabel: 'AM', tier: 'strategic', colorHex: '#e879f9', cargoMassPerUnitT: 0.05 },
];

export const RESOURCE_META: Record<GameResourceKey, ResourceMeta> = Object.fromEntries(
  RESOURCES.map((r) => [r.key, r])
) as Record<GameResourceKey, ResourceMeta>;

export const DISTRICTS: Record<DistrictType, DistrictDef> = {
  agriculture: {
    id: 'agriculture',
    label: 'Agriculture Basin',
    shortLabel: 'AGRI',
    description: 'Combines water and ammonia nitrates to grow food and release oxygen.',
    cost: { alloys: 12, polymers: 8, energy: 8 },
    buildMonths: 2,
    inputs: { water: 1, ammonia: 1, energy: 2, money: 1.5 },
    outputs: { food: 5.0, oxygen: 3.5, organics: 1.0, population: 0.6, money: 1.5 },
    research: { biology: 1.5 },
    allowedOnHomeworld: true,
    allowsGroundShips: false,
  },
  urban_research: {
    id: 'urban_research',
    label: 'University / Research Hub',
    shortLabel: 'R&D',
    description: 'Interdisciplinary university campus advancing all five science and engineering fields.',
    cost: { alloys: 18, electronics: 10, polymers: 10 },
    buildMonths: 3,
    inputs: { food: 4.5, oxygen: 1, energy: 3.5, money: 3.5 },
    outputs: { organics: 0.5, population: 1.2, money: 8.5 },
    research: { physics: 2.5, materials: 2.5, engineering: 2.5, mathematics: 2.5, biology: 2.5 },
    allowedOnHomeworld: true,
    allowsGroundShips: false,
  },
  data_center: {
    id: 'data_center',
    label: 'Data Center',
    shortLabel: 'DATA',
    description: 'High-density compute cluster accelerating Mathematics and simulating all other fields.',
    cost: { alloys: 16, electronics: 16, energy: 12 },
    buildMonths: 2,
    inputs: { energy: 3.5, electronics: 1.5, money: 3.5 },
    outputs: { money: 6.5 },
    research: { mathematics: 4, physics: 1.5, materials: 1.5, engineering: 1.5, biology: 1.5 },
    allowedOnHomeworld: true,
    allowsGroundShips: false,
  },
  energy: {
    id: 'energy',
    label: 'Solar / Fission Grid',
    shortLabel: 'PWR',
    description: 'Generates high-uptime electrical power for industry and shipping taxes.',
    cost: { alloys: 14, silicates: 14 },
    buildMonths: 2,
    inputs: { silicates: 1, money: 2.0 },
    outputs: { energy: 10, money: 1.0 },
    research: { physics: 1 },
    allowedOnHomeworld: true,
    allowsGroundShips: false,
  },
  extraction: {
    id: 'extraction',
    label: 'Surface Extraction',
    shortLabel: 'MINE',
    description: 'Harvests water ice, ammonia, oxygen, metals, silicates, hydrocarbons, and trace minerals.',
    cost: { alloys: 15, energy: 10 },
    buildMonths: 2,
    inputs: { energy: 3, money: 3.0 },
    outputs: { water: 9.0, ammonia: 8.0, oxygen: 6.0, metals: 7.5, silicates: 6.5, organics: 0.8, gas: 0.6, lanthanides: 0.7, actinides: 0.8, money: 1.0 },
    research: {},
    allowedOnHomeworld: true,
    allowsGroundShips: false,
  },
  deep_mining: {
    id: 'deep_mining',
    label: 'Deep Core Mining',
    shortLabel: 'DEEP',
    description: 'High-yield strategic mining rig. Accelerates homeworld lanthanide depletion.',
    cost: { alloys: 24, electronics: 12, energy: 14 },
    buildMonths: 3,
    inputs: { energy: 4, polymers: 1, money: 3.5 },
    outputs: { metals: 5, actinides: 2.2, lanthanides: 2.8, nobleGases: 1.2, money: 1.0 },
    research: { materials: 2 },
    allowedOnHomeworld: true,
    allowsGroundShips: false,
    requiresTech: 'belt_prospecting',
  },
  alloys: {
    id: 'alloys',
    label: 'Alloy Foundry',
    shortLabel: 'ALY',
    description: 'Smelts bulk metals and silicates into spacecraft-grade structural alloys.',
    cost: { metals: 20, silicates: 16, energy: 12 },
    buildMonths: 3,
    inputs: { metals: 4, silicates: 2, energy: 3, money: 3.0 },
    outputs: { alloys: 2.5, money: 2.0 },
    research: { materials: 1.5 },
    allowedOnHomeworld: true,
    allowsGroundShips: false,
  },
  electronics: {
    id: 'electronics',
    label: 'Electronics Fab',
    shortLabel: 'ELC',
    description: 'Refines silicates, lanthanides, and energy into precision avionics and compute.',
    cost: { alloys: 20, silicates: 18, energy: 16 },
    buildMonths: 3,
    inputs: { silicates: 2, lanthanides: 1.6, energy: 3, money: 3.5 },
    outputs: { electronics: 3.0, money: 2.5 },
    research: { materials: 1.5, mathematics: 1.5 },
    allowedOnHomeworld: true,
    allowsGroundShips: false,
  },
  polymers: {
    id: 'polymers',
    label: 'Polymer Chemical Plant',
    shortLabel: 'POL',
    description: 'Synthesizes pressure seals, radiation liners, and hull composites from hydrocarbons and ammonia.',
    cost: { alloys: 16, organics: 10, energy: 10 },
    buildMonths: 2,
    inputs: { organics: 3, ammonia: 1, energy: 2, money: 2.5 },
    outputs: { polymers: 2.2, money: 2.0 },
    research: { materials: 1.5 },
    allowedOnHomeworld: true,
    allowsGroundShips: false,
  },
  trade_exchange: {
    id: 'trade_exchange',
    label: 'Trade Exchange',
    shortLabel: 'TRADE',
    description: 'Commercial clearinghouse and logistics exchange boosting planetary credit liquidity.',
    cost: { alloys: 16, electronics: 10, polymers: 8 },
    buildMonths: 2,
    inputs: { energy: 2, money: 2.0 },
    outputs: { money: 10.0, population: 0.6 },
    research: { mathematics: 1.0 },
    allowedOnHomeworld: true,
    allowsGroundShips: false,
  },
  seaport: {
    id: 'seaport',
    label: 'Deepwater Seaport',
    shortLabel: 'SEAPORT',
    description: 'Maritime freight terminal and gantry complex. Requires a coastal or ocean tile.',
    cost: { alloys: 16, silicates: 14, energy: 8 },
    buildMonths: 2,
    inputs: { energy: 2, money: 2.0 },
    outputs: { money: 9.0, food: 2, water: 2, population: 0.8 },
    research: { engineering: 1.0 },
    allowedOnHomeworld: true,
    allowsGroundShips: false,
    requiresCoastalOrOcean: true,
  },
  planetary_capital: {
    id: 'planetary_capital',
    label: 'Planetary Capital',
    shortLabel: 'CAPITAL',
    description: 'Monumental planetary administration citadel. Limit 1 per planet per empire; boosts credits, population growth, and all research fields.',
    cost: { alloys: 32, electronics: 18, polymers: 16, money: 40 },
    buildMonths: 3,
    inputs: { energy: 3, money: 4.0 },
    outputs: { money: 15.0, population: 1.8 },
    research: { physics: 1, materials: 1, engineering: 1, mathematics: 1.5, biology: 1 },
    allowedOnHomeworld: true,
    allowsGroundShips: false,
    maxPerBody: 1,
  },
  landing_pad: {
    id: 'landing_pad',
    label: 'Landing Pad (T1)',
    shortLabel: 'PAD',
    description: 'Compact starter pad (starting tech). Unlocks suborbital hops and small surface-rated ships (probes, landers, shuttles) without a full Spaceport.',
    cost: { alloys: 10, silicates: 8, money: 12 },
    buildMonths: 1,
    inputs: { energy: 0.5, money: 1.0 },
    outputs: { money: 0.5 },
    research: { engineering: 0.5 },
    allowedOnHomeworld: true,
    allowsGroundShips: true,
  },
  spaceport: {
    id: 'spaceport',
    label: 'Grounded Spaceport',
    shortLabel: 'PORT',
    description: 'Atmospheric launch complex. Builds probes, landers, and shuttles only.',
    cost: { alloys: 26, electronics: 12, energy: 18 },
    buildMonths: 3,
    inputs: { energy: 2.0, water: 1, oxygen: 1, gas: 0.43, money: 4.0 },
    outputs: { money: 1.5 },
    research: { engineering: 2 },
    allowedOnHomeworld: true,
    allowsGroundShips: true,
  },
  space_elevator: {
    id: 'space_elevator',
    label: 'Equatorial Space Elevator',
    shortLabel: 'ELEV',
    description: 'Equatorial carbon-tether megastructure (|lat| ≤ 12°). Slashes launch overhead by ~80% and unlocks massive orbital shuttle & passenger throughput.',
    cost: { alloys: 65, polymers: 45, electronics: 35, money: 120 },
    buildMonths: 6,
    inputs: { energy: 6, money: 6.0 },
    outputs: { money: 8.0 },
    research: { engineering: 4.0, materials: 2.0 },
    allowedOnHomeworld: true,
    allowsGroundShips: true,
    requiresTech: 'zero_g_drydocks',
  },
  electrolysis_refinery: {
    id: 'electrolysis_refinery',
    label: 'Ice Electrolysis Plant',
    shortLabel: 'H2O→H2',
    description: 'Clean 1:1 refining: splits 1 Ice (Water) into 0.5 Gas (H₂) + 0.5 Oxygen.',
    cost: { alloys: 14, polymers: 8, energy: 8 },
    buildMonths: 2,
    inputs: { water: 4, energy: 2, money: 1.5 },
    outputs: { gas: 2, oxygen: 2, money: 0.5 },
    research: { engineering: 0.5 },
    allowedOnHomeworld: true,
    allowsGroundShips: false,
  },
  organics_cracker: {
    id: 'organics_cracker',
    label: 'Pyrolysis Cracker',
    shortLabel: 'CRACK',
    description: 'Clean 1:1 refining: cracks 1 Organics into 0.5 Gas (H₂) + 0.5 Polymers.',
    cost: { alloys: 14, silicates: 10, energy: 8 },
    buildMonths: 2,
    inputs: { organics: 4, energy: 2, money: 1.5 },
    outputs: { gas: 2, polymers: 2, money: 1.0 },
    research: { materials: 0.5 },
    allowedOnHomeworld: true,
    allowsGroundShips: false,
  },
  particle_accelerator: {
    id: 'particle_accelerator',
    label: 'Antimatter Accelerator',
    shortLabel: 'ACCEL',
    description: 'Extremely energy-intensive collider synthesizing trace Antimatter in living star systems.',
    cost: { alloys: 48, electronics: 36, lanthanides: 16, nobleGases: 12 },
    buildMonths: 4,
    inputs: { energy: 40, alloys: 1, money: 8.0 },
    outputs: { antimatter: 0.5 },
    research: { physics: 5 },
    allowedOnHomeworld: true,
    allowsGroundShips: false,
    requiresTech: 'antimatter_containment',
  },
};

export const DISTRICT_LIST: readonly DistrictDef[] = Object.values(DISTRICTS);

export const AEROSTAT_MODULES: Record<AerostatModuleType, AerostatModuleDef> = {
  gas_skimmer: {
    id: 'gas_skimmer',
    label: 'Cloud-Deck H₂/He Skimmer',
    shortLabel: 'SKIM',
    description: 'Harvests high-volume hydrogen and helium feedstock in giant envelopes at ~1 bar.',
    cost: { alloys: 28, polymers: 20, electronics: 14 },
    buildMonths: 3,
    inputs: { energy: 2, money: 2.0 },
    outputs: { gas: 9, ammonia: 2 },
    research: { physics: 1.5 },
  },
  volatile_refinery: {
    id: 'volatile_refinery',
    label: 'Volatile Refinery',
    shortLabel: 'REFIN',
    description: 'Refines hydrocarbons and ammonia directly into polymers, water, and oxygen.',
    cost: { alloys: 30, polymers: 18, electronics: 18 },
    buildMonths: 3,
    inputs: { organics: 1, ammonia: 2, energy: 3, money: 2.5 },
    outputs: { polymers: 6, water: 3, oxygen: 2, energy: 2 },
    research: { materials: 2.5 },
  },
  noble_harvester: {
    id: 'noble_harvester',
    label: 'Heavy Noble Harvester',
    shortLabel: 'NOBLE',
    description: 'Extracts scarce heavy noble gases vital for deep-space fusion and FTL coils.',
    cost: { alloys: 36, polymers: 24, electronics: 22 },
    buildMonths: 4,
    inputs: { energy: 4, money: 3.0 },
    outputs: { nobleGases: 4.5, gas: 4 },
    research: { physics: 2.5 },
  },
  solar_research: {
    id: 'solar_research',
    label: 'Solar-Backed Aerostat Lab',
    shortLabel: 'LAB',
    description: 'Upper-atmosphere observatory leveraging persistent solar flux and clean optics.',
    cost: { alloys: 26, electronics: 24, polymers: 16 },
    buildMonths: 3,
    inputs: { food: 1, money: 2.0 },
    outputs: { energy: 6 },
    research: { physics: 5, materials: 2, engineering: 2, mathematics: 2, biology: 2 },
  },
};

export const AEROSTAT_MODULE_LIST: readonly AerostatModuleDef[] = Object.values(AEROSTAT_MODULES);

export const ORBITAL_MODULES: Record<OrbitalModuleType, OrbitalModuleDef> = {
  propellant_depot: {
    id: 'propellant_depot',
    label: 'Propellant Depot',
    shortLabel: 'FUEL',
    description: 'Cryo-storage depot producing water/LOX propellant; eases shipping taxes.',
    cost: { alloys: 20, polymers: 10, water: 10 },
    buildMonths: 2,
    inputs: { energy: 1, money: 2.0 },
    outputs: { water: 5, oxygen: 3, gas: 2 },
    research: {},
    controlWeight: 1.0,
  },
  sensor_relay: {
    id: 'sensor_relay',
    label: 'Sensor & Relay Node',
    shortLabel: 'RELAY',
    description: 'System telemetry array boosting research and asserting orbital control share.',
    cost: { alloys: 16, electronics: 12 },
    buildMonths: 2,
    inputs: { energy: 1, money: 1.5 },
    outputs: { energy: 2 },
    research: { physics: 5, mathematics: 1.5 },
    controlWeight: 1.2,
  },
  orbital_shipyard: {
    id: 'orbital_shipyard',
    label: 'Zero-G Orbital Shipyard',
    shortLabel: 'YARD',
    description: 'Constructs heavy freighters, colony arks, corvettes, and frigates in zero-g.',
    cost: { alloys: 42, electronics: 22, polymers: 16 },
    buildMonths: 4,
    inputs: { energy: 3, metals: 2, money: 3.5 },
    outputs: { alloys: 2 },
    research: { engineering: 3 },
    controlWeight: 2.0,
  },
  trade_hub: {
    id: 'trade_hub',
    label: 'Orbital Trade Hub',
    shortLabel: 'HUB',
    description: 'Generates alloys, electronics, and energy revenue; aids diplomatic unification.',
    cost: { alloys: 30, electronics: 18, polymers: 14 },
    buildMonths: 3,
    inputs: { energy: 2, money: 2.0 },
    outputs: { energy: 5, electronics: 2, nobleGases: 0.6, money: 8.0 },
    research: { engineering: 1.5, mathematics: 1.5 },
    controlWeight: 1.6,
  },
  defense_grid: {
    id: 'defense_grid',
    label: 'Orbital Defense Grid',
    shortLabel: 'DEF',
    description: 'Heavy point-defense ring securing orbital control share and deterrence.',
    cost: { alloys: 36, electronics: 20, actinides: 10 },
    buildMonths: 3,
    inputs: { energy: 3, money: 3.0 },
    outputs: {},
    research: {},
    controlWeight: 2.6,
  },
  ftl_drydock: {
    id: 'ftl_drydock',
    label: 'FTL Mega-Drydock',
    shortLabel: 'FTL',
    description: 'System-scale orbital gantry required to assemble humanity’s first FTL vessel.',
    cost: { alloys: 160, electronics: 110, actinides: 40, lanthanides: 50, nobleGases: 45 },
    buildMonths: 6,
    inputs: { energy: 12, money: 6.0 },
    outputs: {},
    research: { physics: 6, engineering: 4 },
    controlWeight: 3.5,
    requiresTech: 'ftl_field_theory',
  },
  antimatter_harvester: {
    id: 'antimatter_harvester',
    label: 'Dead-Star Antimatter Harvester',
    shortLabel: 'AM-HARV',
    description: 'Harvests abundant natural antimatter around pulsars, neutron stars, or black holes — bypassing accelerator energy taxes.',
    cost: { alloys: 84, electronics: 52, lanthanides: 26, nobleGases: 22 },
    buildMonths: 5,
    inputs: { energy: 2, money: 4.0 },
    outputs: { antimatter: 8, gas: 4 },
    research: { physics: 4 },
    controlWeight: 2.5,
    requiresTech: 'antimatter_containment',
    requiresDeadStar: true,
  },
};

export const ORBITAL_MODULE_LIST: readonly OrbitalModuleDef[] = Object.values(ORBITAL_MODULES);

export const SHIP_CLASSES: Record<ShipClassId, ShipClassDef> = {
  probe: {
    id: 'probe',
    label: 'Recon Probe',
    description: 'Atmospheric-capable survey craft launched from a grounded spaceport.',
    buildLocation: 'grounded_spaceport',
    canEnterAtmosphere: true,
    isFtl: false,
    cost: { alloys: 8, electronics: 6 },
    buildMonths: 1,
    maxHull: 20,
    attack: 2,
    defense: 2,
    transitSpeedTiersPerMonth: 1.5,
  },
  lander: {
    id: 'lander',
    label: 'Survey Lander',
    description: 'Small surface-rated vessel supporting initial outpost deployment.',
    buildLocation: 'grounded_spaceport',
    canEnterAtmosphere: true,
    isFtl: false,
    cost: { alloys: 14, polymers: 8, water: 6 },
    buildMonths: 2,
    maxHull: 35,
    attack: 4,
    defense: 4,
    transitSpeedTiersPerMonth: 1.0,
  },
  shuttle: {
    id: 'shuttle',
    label: 'Orbital Shuttle',
    description: 'Reusable atmospheric ferry connecting gravity wells to orbital stations.',
    buildLocation: 'grounded_spaceport',
    canEnterAtmosphere: true,
    isFtl: false,
    cost: { alloys: 16, electronics: 8, polymers: 8 },
    buildMonths: 2,
    maxHull: 45,
    attack: 6,
    defense: 5,
    transitSpeedTiersPerMonth: 1.2,
  },
  freighter: {
    id: 'freighter',
    label: 'Bulk Freighter',
    description: 'Zero-g cargo hauler built in orbit; improves system logistics resilience.',
    buildLocation: 'orbital_shipyard',
    canEnterAtmosphere: false,
    isFtl: false,
    cost: { alloys: 34, polymers: 18, electronics: 14, water: 16 },
    buildMonths: 3,
    maxHull: 90,
    attack: 6,
    defense: 10,
    transitSpeedTiersPerMonth: 0.9,
  },
  colony_ark: {
    id: 'colony_ark',
    label: 'Colony Ark',
    description: 'Heavy deep-system settlement vessel built strictly in zero-g shipyards.',
    buildLocation: 'orbital_shipyard',
    canEnterAtmosphere: false,
    isFtl: false,
    cost: { alloys: 58, electronics: 28, polymers: 30, food: 24, water: 20, oxygen: 16 },
    buildMonths: 4,
    maxHull: 120,
    attack: 8,
    defense: 14,
    transitSpeedTiersPerMonth: 0.75,
  },
  corvette: {
    id: 'corvette',
    label: 'Orbital Corvette',
    description: 'Fast escort warship for contesting orbital shares and enforcing blockades.',
    buildLocation: 'orbital_shipyard',
    canEnterAtmosphere: false,
    isFtl: false,
    cost: { alloys: 40, electronics: 22, actinides: 8 },
    buildMonths: 3,
    maxHull: 100,
    attack: 22,
    defense: 12,
    transitSpeedTiersPerMonth: 1.1,
  },
  frigate: {
    id: 'frigate',
    label: 'System Frigate',
    description: 'Heavy pre-FTL line warship requiring nuclear-thermal integration.',
    buildLocation: 'orbital_shipyard',
    canEnterAtmosphere: false,
    isFtl: false,
    cost: { alloys: 74, electronics: 36, actinides: 18, lanthanides: 12 },
    buildMonths: 4,
    maxHull: 180,
    attack: 42,
    defense: 26,
    transitSpeedTiersPerMonth: 0.9,
    requiresTech: 'nuclear_thermal_propulsion',
  },
  ftl_vessel: {
    id: 'ftl_vessel',
    label: 'First FTL Vessel',
    description: 'Strictly deep-space-only starship. Priced so system-wide industry is required.',
    buildLocation: 'ftl_drydock',
    canEnterAtmosphere: false,
    isFtl: true,
    cost: {
      alloys: 480,
      electronics: 320,
      actinides: 160,
      lanthanides: 180,
      nobleGases: 150,
      water: 220,
      oxygen: 140,
      energy: 300,
    },
    buildMonths: 12,
    maxHull: 400,
    attack: 60,
    defense: 50,
    transitSpeedTiersPerMonth: 2.5,
    requiresTech: 'ftl_field_theory',
  },
};

export const SHIP_CLASS_LIST: readonly ShipClassDef[] = Object.values(SHIP_CLASSES);

export const TECHS: readonly TechDef[] = [
  // ACT I — Infrastructure-Sorted: Physics / Materials / Engineering / Mathematics / Biology & Medicine
  {
    id: 'extreme_habitats',
    field: 'engineering',
    label: 'Marine & Polar Habitats',
    act: 1,
    cost: 35,
    prerequisites: [],
    summary: 'Unlocks claiming ocean tiles, constructing floating marine districts on water, and building pressurized domed cities on icy tiles.',
  },
  {
    id: 'orbital_optics',
    field: 'physics',
    label: 'Adaptive Orbital Optics',
    act: 1,
    cost: 40,
    prerequisites: [],
    summary: '+15% Physics research from telemetry arrays and observatories.',
  },
  {
    id: 'lunar_isru',
    field: 'materials',
    label: 'Lunar ISRU & Propellant',
    act: 1,
    cost: 50,
    prerequisites: [],
    summary: 'Cuts system shipping taxes by 15% and boosts low-gravity water logistics.',
    propulsionTaxReduction: 0.15,
  },
  {
    id: 'advanced_alloys',
    field: 'materials',
    label: 'Composite Hull Alloys',
    act: 1,
    cost: 65,
    prerequisites: ['modular_spaceports'],
    summary: '+20% alloy foundry efficiency for orbital shipyards and arks.',
  },
  {
    id: 'rare_earth_recycling',
    field: 'materials',
    label: 'Rare-Earth Recycling',
    act: 1,
    cost: 70,
    prerequisites: ['lunar_isru'],
    summary: 'Raises homeworld recycling floor on depleted lanthanides (+4%).',
  },
  {
    id: 'modular_spaceports',
    field: 'engineering',
    label: 'Modular Spaceports',
    act: 1,
    cost: 55,
    prerequisites: [],
    summary: 'Streamlines atmospheric launch cadence and orbital construction throughput.',
  },
  {
    id: 'orbital_astrodynamics',
    field: 'mathematics',
    label: 'Precision Astrodynamics',
    act: 1,
    cost: 45,
    prerequisites: [],
    summary: '+10% fleet transit speed across all system trajectories.',
  },
  {
    id: 'hydroponic_cultivars',
    field: 'biology',
    label: 'Hydroponic Cultivars',
    act: 1,
    cost: 40,
    prerequisites: [],
    summary: '+20% food and oxygen yield from agriculture basins and hydroponics.',
  },
  {
    id: 'space_medicine',
    field: 'biology',
    label: 'Zero-G Space Medicine',
    act: 1,
    cost: 50,
    prerequisites: [],
    summary: '+15% Biology & Medicine research from microgravity physiology protocols.',
  },

  // ACT II
  {
    id: 'ion_propulsion',
    field: 'physics',
    label: 'Hall-Effect Ion Propulsion',
    act: 1,
    cost: 65,
    prerequisites: ['orbital_optics'],
    summary: 'Unlocks ultra-efficient Ion Thrusters powered by low Gas + Heavy Noble Gases + Energy.',
  },
  {
    id: 'nuclear_thermal_propulsion',
    field: 'physics',
    label: 'Nuclear Thermal Drives',
    act: 2,
    cost: 95,
    prerequisites: ['orbital_optics', 'cryo_seals_radiators'],
    summary: 'Cuts static shipping tax by 40% and unlocks System Frigates.',
    propulsionTaxReduction: 0.4,
  },
  {
    id: 'heavy_noble_distillation',
    field: 'physics',
    label: 'Heavy Noble Distillation',
    act: 2,
    cost: 100,
    prerequisites: ['aerostat_habitats'],
    summary: '+35% heavy noble gas yield from aerostats and orbital depots.',
  },
  {
    id: 'cryo_seals_radiators',
    field: 'materials',
    label: 'Cryo-Seals & Active Radiators',
    act: 2,
    cost: 90,
    prerequisites: ['lunar_isru', 'advanced_alloys'],
    summary: 'Widens habitability envelope to 1/3 T–2 T (Belt, Europa, Titan, Mercury poles).',
  },
  {
    id: 'belt_prospecting',
    field: 'materials',
    label: 'Belt Strategic Prospecting',
    act: 2,
    cost: 85,
    prerequisites: ['rare_earth_recycling'],
    summary: 'Unlocks Deep Core Mining rigs for lanthanides, actinides, and noble gases.',
  },
  {
    id: 'zero_g_drydocks',
    field: 'engineering',
    label: 'Zero-G Drydock Architecture',
    act: 2,
    cost: 85,
    prerequisites: ['modular_spaceports'],
    summary: '+15% Engineering output from orbital shipyards and spaceports.',
  },
  {
    id: 'aerostat_habitats',
    field: 'engineering',
    label: 'Aerostat Cloud Habitats',
    act: 2,
    cost: 95,
    prerequisites: ['cryo_seals_radiators'],
    summary: 'Unlocks 1–3 floating habitat slots at ~1 bar on Venus and gas/ice giants.',
  },
  {
    id: 'autonomous_logistics',
    field: 'mathematics',
    label: 'Autonomous Fleet Routing',
    act: 2,
    cost: 85,
    prerequisites: ['orbital_astrodynamics'],
    summary: '+15% Mathematics output and -15% static shipping tax via algorithmic scheduling.',
  },
  {
    id: 'rad_hardened_biospheres',
    field: 'biology',
    label: 'Genetic Rad-Hardening',
    act: 2,
    cost: 80,
    prerequisites: ['hydroponic_cultivars', 'space_medicine'],
    summary: '+15% food output and +15% Biology & Medicine research across off-world domes.',
  },
  {
    id: 'extremophile_bioreactors',
    field: 'biology',
    label: 'Extremophile Bioreactors',
    act: 2,
    cost: 85,
    prerequisites: ['hydroponic_cultivars'],
    summary: '+20% ammonia and hydrocarbon output from engineered microbes.',
  },

  // ACT III
  {
    id: 'fusion_torch_drives',
    field: 'physics',
    label: 'Fusion Torch Drives',
    act: 3,
    cost: 145,
    prerequisites: ['nuclear_thermal_propulsion', 'heavy_noble_distillation'],
    summary: 'Cuts static shipping tax by 65%, making Kuiper outposts economical, and unlocks Fusion Power Plants.',
    propulsionTaxReduction: 0.65,
  },
  {
    id: 'machine_intelligence',
    field: 'mathematics',
    label: 'Machine Intelligence',
    act: 3,
    cost: 140,
    prerequisites: ['autonomous_logistics', 'orbital_optics'],
    summary: '+20% research throughput across all five science and engineering fields.',
  },
  {
    id: 'closed_loop_arcology',
    field: 'biology',
    label: 'Closed-Loop Biospheres',
    act: 3,
    cost: 130,
    prerequisites: ['rad_hardened_biospheres', 'rare_earth_recycling'],
    summary: 'Stabilizes Earth into a mature research hub (+25% all research, +6% recycling floor).',
  },
  {
    id: 'antimatter_containment',
    field: 'physics',
    label: 'Antimatter Containment',
    act: 3,
    cost: 180,
    prerequisites: ['fusion_torch_drives'],
    summary: 'Unlocks Particle Accelerators, Dead-Star Antimatter Harvesters, and ~0.1c Antimatter Thrusters.',
  },
  {
    id: 'ftl_field_theory',
    field: 'physics',
    label: 'Alcubierre Field Theory',
    act: 3,
    cost: 195,
    prerequisites: ['fusion_torch_drives', 'closed_loop_arcology'],
    summary: 'Unlocks the FTL Mega-Drydock and construction of the First FTL Vessel.',
  },
];

export const TECH_BY_ID: Record<TechId, TechDef> = Object.fromEntries(
  TECHS.map((t) => [t.id, t])
) as Record<TechId, TechDef>;

export const ORBITAL_TIER_INDEX: Record<OrbitalTier, number> = {
  inner: 0,
  home: 1,
  belt: 2,
  gas_giants: 3,
  kuiper: 4,
};

export const ORBITAL_TIER_LABEL: Record<OrbitalTier, string> = {
  inner: 'Inner System',
  home: 'Home Tier',
  belt: 'Main Belt',
  gas_giants: 'Gas Giants',
  kuiper: 'Kuiper Frontier',
};

/**
 * Static Gravity-Well + Distance-Zone Tax replacing orbital transfer windows.
 * Homeworld local tier is negligible (0); propulsion techs shrink the flat tax.
 */
export function computeStaticShippingTax(
  body: WorldBody,
  homeTier: OrbitalTier,
  unlockedTechs: readonly TechId[]
): { water: number; energy: number; gravityWellFactor: number; distanceZoneTax: number; reductionPct: number } {
  if (body.isHomeworld) {
    return { water: 0, energy: 0, gravityWellFactor: 0, distanceZoneTax: 0, reductionPct: 0 };
  }

  let bestReduction = 0;
  for (const techId of unlockedTechs) {
    const r = TECH_BY_ID[techId]?.propulsionTaxReduction ?? 0;
    if (r > bestReduction) bestReduction = r;
  }

  const tierHop = Math.abs(ORBITAL_TIER_INDEX[body.orbitalTier] - ORBITAL_TIER_INDEX[homeTier]);
  const gravityWellFactor = body.isGasOrIceGiant
    ? 2.2
    : Math.max(0.25, Math.min(2.0, body.gravityG * 1.1 + (body.pressureBar > 5 ? 0.8 : 0)));
  const distanceZoneTax = tierHop * 1.45;
  const multiplier = Math.max(0.2, 1 - bestReduction);

  const rawWater = (gravityWellFactor * 0.55 + distanceZoneTax * 0.85) * multiplier;
  const rawEnergy = (gravityWellFactor * 0.65 + distanceZoneTax * 0.75) * multiplier;

  return {
    water: Math.round(rawWater * 100) / 100,
    energy: Math.round(rawEnergy * 100) / 100,
    gravityWellFactor: Math.round(gravityWellFactor * 100) / 100,
    distanceZoneTax: Math.round(distanceZoneTax * 100) / 100,
    reductionPct: Math.round(bestReduction * 100),
  };
}

/**
 * Computes the Population & Money cost required to claim an unclaimed Voronoi tile
 * before building any district on it.
 */
export function computeTileClaimCost(
  body: WorldBody,
  cell: Pick<VoronoiCell, 'bonusResource'>,
  faction?: Pick<FactionState, 'traits' | 'unlockedTechs'> | null
): Partial<ResourceMap> {
  let population = 8;
  let money = 25;
  if (!body.isHomeworld) {
    if (body.orbitalTier === 'inner' || body.orbitalTier === 'home') {
      population = 10;
      money = 35;
    } else {
      population = 12;
      money = 45;
    }
  }
  if (cell.bonusResource) {
    money += 4;
  }
  if (faction?.traits?.includes('orbital_finance')) {
    money = Math.round(money * 0.85);
  }
  return { population, money };
}
