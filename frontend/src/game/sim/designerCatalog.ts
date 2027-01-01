/**
 * Zook Astro: Early Space Age — Real Year-2000 Empire Presets, Traits,
 * Ship Module Catalog & Station/Aerostat Bay Designer Calculators
 *
 * Pure headless data & formula module (zero React, zero DOM, zero Three.js).
 */

import { deriveShipKinematics, type ShipPropulsionSpec } from '../../sim/propulsion';
import { RESEARCH_FIELDS, SHIP_CLASSES } from './catalog';
import type {
  AerostatModuleType,
  EmpirePresetDef,
  EmpireTraitDef,
  GameResourceKey,
  OrbitalModuleType,
  ResearchMap,
  ResourceMap,
  ShipClassId,
  ShipDesign,
  ShipModuleDef,
  ShipSlotCategory,
  StationBayDef,
  StationBayId,
  StationChassis,
  StationDesign,
  SurfacePinKind,
} from './types';

export const EMPIRE_TRAITS: readonly EmpireTraitDef[] = [
  { id: 'launch_heritage', label: 'Launch Heritage', statLabel: '-15% Ship Tax' },
  { id: 'semiconductor_cluster', label: 'Fab Cluster', statLabel: '+12% Electronics' },
  { id: 'deep_crust_refining', label: 'Deep Refining', statLabel: '+12% Extraction' },
  { id: 'orbital_finance', label: 'Orbital Finance', statLabel: '+12% R&D & Buyout' },
  { id: 'closed_loop_agronomy', label: 'Closed Agronomy', statLabel: '+15% Food & Organics' },
  { id: 'cryo_engineering', label: 'Cryo Engineering', statLabel: '+15% Water & Noble Gas' },
];

export const EMPIRE_TRAIT_BY_ID: Record<string, EmpireTraitDef> = Object.fromEntries(
  EMPIRE_TRAITS.map((t) => [t.id, t])
);

export const EMPIRE_PRESETS: readonly EmpirePresetDef[] = [
  {
    id: 'usa',
    name: 'United States',
    shortName: 'USA',
    colorHex: '#4fa8ff',
    secondaryColorHex: '#e05a68',
    emblem: 'eagle',
    traits: ['launch_heritage', 'semiconductor_cluster'],
    startingCities: [
      { name: 'Houston', district: 'spaceport' },
      { name: 'New York', district: 'urban_research' },
      { name: 'Chicago', district: 'alloys' },
      { name: 'Los Angeles', district: 'energy' },
      { name: 'Atlanta', district: 'extraction' },
    ],
  },
  {
    id: 'eu',
    name: 'European Union',
    shortName: 'EU',
    colorHex: '#5b8cff',
    secondaryColorHex: '#f5cb4c',
    emblem: 'stars',
    traits: ['orbital_finance', 'closed_loop_agronomy'],
    startingCities: [
      { name: 'Paris', district: 'urban_research' },
      { name: 'Frankfurt/Ruhr', district: 'alloys' },
      { name: 'London', district: 'energy' },
    ],
  },
  {
    id: 'rus',
    name: 'Russia',
    shortName: 'RUS',
    colorHex: '#f5b84c',
    secondaryColorHex: '#d9534f',
    emblem: 'bear',
    traits: ['deep_crust_refining', 'launch_heritage'],
    startingCities: [
      { name: 'Moscow', district: 'urban_research' },
      { name: 'Yekaterinburg', district: 'extraction' },
      { name: 'Novosibirsk', district: 'energy' },
    ],
  },
  {
    id: 'chn',
    name: 'China',
    shortName: 'CHN',
    colorHex: '#ef5350',
    secondaryColorHex: '#ffd54f',
    emblem: 'dragon',
    traits: ['deep_crust_refining', 'semiconductor_cluster'],
    startingCities: [
      { name: 'Beijing', district: 'urban_research' },
      { name: 'Shanghai', district: 'alloys' },
      { name: 'Chongqing', district: 'extraction' },
    ],
  },
  {
    id: 'jpn',
    name: 'Japan',
    shortName: 'JPN',
    colorHex: '#4fd6a2',
    secondaryColorHex: '#f8fafc',
    emblem: 'sun',
    traits: ['semiconductor_cluster', 'cryo_engineering'],
    startingCities: [
      { name: 'Tokyo', district: 'urban_research' },
      { name: 'Osaka', district: 'electronics' },
    ],
  },
  {
    id: 'ind',
    name: 'India',
    shortName: 'IND',
    colorHex: '#fb923c',
    secondaryColorHex: '#34d399',
    emblem: 'chakra',
    traits: ['closed_loop_agronomy', 'launch_heritage'],
    startingCities: [
      { name: 'Bengaluru', district: 'urban_research' },
      { name: 'Mumbai', district: 'extraction' },
    ],
  },
];

export const SHIP_SLOT_CATEGORIES: readonly ShipSlotCategory[] = [
  'propulsion',
  'power',
  'cargo',
  'sensors',
  'weapons',
];

export const HULL_PROPULSION_DEFAULTS: Record<
  ShipClassId,
  { baseDryMassT: number; defaultFuelMassT: number; thrustScale: number }
> = {
  probe: { baseDryMassT: 12, defaultFuelMassT: 18, thrustScale: 0.45 },
  lander: { baseDryMassT: 26, defaultFuelMassT: 32, thrustScale: 0.7 },
  shuttle: { baseDryMassT: 48, defaultFuelMassT: 72, thrustScale: 1.0 },
  freighter: { baseDryMassT: 165, defaultFuelMassT: 240, thrustScale: 1.6 },
  colony_ark: { baseDryMassT: 420, defaultFuelMassT: 680, thrustScale: 2.8 },
  corvette: { baseDryMassT: 110, defaultFuelMassT: 140, thrustScale: 1.5 },
  frigate: { baseDryMassT: 260, defaultFuelMassT: 360, thrustScale: 2.4 },
  ftl_vessel: { baseDryMassT: 850, defaultFuelMassT: 1100, thrustScale: 4.5 },
};

export const SHIP_MODULES: readonly ShipModuleDef[] = [
  // Propulsion
  { id: 'chem_bell', category: 'propulsion', label: 'Methalox Bell', cost: { alloys: 4 }, upkeep: { water: 0.4 }, hullBonus: 0, attackBonus: 0, defenseBonus: 0, speedBonus: 0, dryMassT: 8, thrustN: 6_500_000, exhaustVelocityMs: 4_200, powerDrawKw: 5 },
  { id: 'ion_hall', category: 'propulsion', label: 'Hall Ion Thruster', cost: { alloys: 6, electronics: 5 }, upkeep: { energy: 0.5 }, hullBonus: 0, attackBonus: 0, defenseBonus: 1, speedBonus: 0.3, dryMassT: 6, thrustN: 95_000, exhaustVelocityMs: 55_000, powerDrawKw: 35 },
  { id: 'ntr_core', category: 'propulsion', label: 'Nuclear Thermal', cost: { alloys: 12, actinides: 4 }, upkeep: { water: 0.8, actinides: 0.2 }, hullBonus: 10, attackBonus: 2, defenseBonus: 0, speedBonus: 0.55, dryMassT: 16, thrustN: 2_200_000, exhaustVelocityMs: 14_500, powerDrawKw: 18 },
  // Power
  { id: 'pv_wing', category: 'power', label: 'Solar Wings', cost: { silicates: 4, electronics: 2 }, upkeep: {}, hullBonus: 0, attackBonus: 0, defenseBonus: 0, speedBonus: 0, dryMassT: 4, powerDrawKw: -38 },
  { id: 'rtg_array', category: 'power', label: 'RTG Core', cost: { alloys: 4, actinides: 2 }, upkeep: { actinides: 0.1 }, hullBonus: 5, attackBonus: 0, defenseBonus: 1, speedBonus: 0, dryMassT: 6, powerDrawKw: -52 },
  { id: 'fission_bus', category: 'power', label: 'Compact Fission', cost: { alloys: 10, actinides: 5, electronics: 4 }, upkeep: { actinides: 0.25 }, hullBonus: 12, attackBonus: 4, defenseBonus: 2, speedBonus: 0.15, dryMassT: 14, powerDrawKw: -95 },
  // Cargo / Habitat
  { id: 'payload_pod', category: 'cargo', label: 'Light Payload', cost: { alloys: 3, polymers: 2 }, upkeep: {}, hullBonus: 5, attackBonus: 0, defenseBonus: 0, speedBonus: 0, dryMassT: 5, fuelMassT: 15, habCapacity: 4_000, prefabModules: ['solar_brush'] },
  { id: 'colony_berths', category: 'cargo', label: 'Colonist Berths', cost: { alloys: 6, polymers: 5, food: 3 }, upkeep: { food: 0.25 }, hullBonus: 12, attackBonus: 0, defenseBonus: 1, speedBonus: 0, dryMassT: 14, habCapacity: 14_000, prefabModules: ['solar_brush'] },
  { id: 'hab_ring', category: 'cargo', label: 'Crew Habitat', cost: { alloys: 8, polymers: 6, food: 4 }, upkeep: { food: 0.4 }, hullBonus: 20, attackBonus: 0, defenseBonus: 3, speedBonus: -0.05, dryMassT: 22, habCapacity: 28_000, prefabModules: ['solar_brush'] },
  { id: 'cryo_bay', category: 'cargo', label: 'Cryo Cargo Bay', cost: { alloys: 10, polymers: 5, water: 4 }, upkeep: { energy: 0.3 }, hullBonus: 18, attackBonus: 0, defenseBonus: 2, speedBonus: -0.05, dryMassT: 14, fuelMassT: 90, habCapacity: 20_000, prefabModules: ['mining_rig'] },
  { id: 'arcology_cryo_pod', category: 'cargo', label: 'Arcology Cryo-Pod', cost: { alloys: 18, polymers: 14, electronics: 6, food: 8 }, upkeep: { energy: 0.5, food: 0.5 }, hullBonus: 30, attackBonus: 0, defenseBonus: 4, speedBonus: -0.08, dryMassT: 36, habCapacity: 85_000, prefabModules: ['solar_brush', 'agriculture_brush'] },
  // Sensors
  { id: 'optical_mast', category: 'sensors', label: 'Optical Mast', cost: { electronics: 3 }, upkeep: {}, hullBonus: 0, attackBonus: 1, defenseBonus: 0, speedBonus: 0, dryMassT: 2, powerDrawKw: 4 },
  { id: 'lidar_suite', category: 'sensors', label: 'LIDAR & SAR', cost: { electronics: 6, lanthanides: 2 }, upkeep: { energy: 0.2 }, hullBonus: 0, attackBonus: 3, defenseBonus: 2, speedBonus: 0, dryMassT: 4, powerDrawKw: 8 },
  { id: 'deep_relay', category: 'sensors', label: 'Deep-Space Array', cost: { electronics: 10, lanthanides: 4 }, upkeep: { energy: 0.4 }, hullBonus: 0, attackBonus: 4, defenseBonus: 4, speedBonus: 0.1, dryMassT: 7, powerDrawKw: 12 },
  // Armor / Weapons
  { id: 'whipple_plate', category: 'weapons', label: 'Whipple Shield', cost: { alloys: 4, polymers: 2 }, upkeep: {}, hullBonus: 12, attackBonus: 0, defenseBonus: 3, speedBonus: 0, dryMassT: 6 },
  { id: 'ciws_turret', category: 'weapons', label: 'Railgun CIWS', cost: { alloys: 8, electronics: 5 }, upkeep: { metals: 0.3 }, hullBonus: 6, attackBonus: 9, defenseBonus: 4, speedBonus: 0, dryMassT: 9, powerDrawKw: 14 },
  { id: 'torpedo_rack', category: 'weapons', label: 'Kinetic Missiles', cost: { alloys: 12, electronics: 6, actinides: 3 }, upkeep: { metals: 0.5 }, hullBonus: 8, attackBonus: 18, defenseBonus: 3, speedBonus: -0.05, dryMassT: 14, powerDrawKw: 6 },
];

export const SHIP_MODULES_BY_CATEGORY: Record<ShipSlotCategory, ShipModuleDef[]> = {
  propulsion: SHIP_MODULES.filter((m) => m.category === 'propulsion'),
  power: SHIP_MODULES.filter((m) => m.category === 'power'),
  cargo: SHIP_MODULES.filter((m) => m.category === 'cargo'),
  sensors: SHIP_MODULES.filter((m) => m.category === 'sensors'),
  weapons: SHIP_MODULES.filter((m) => m.category === 'weapons'),
};

export const STATION_BAYS: readonly StationBayDef[] = [
  {
    id: 'propellant_depot',
    label: 'Propellant Depot',
    allowedChassis: ['orbital', 'aerostat'],
    cost: { alloys: 16, polymers: 8, water: 8 },
    upkeep: { energy: 1 },
    outputs: { water: 4, oxygen: 2, gas: 2 },
    research: {},
    orbitalModule: 'propellant_depot',
    aerostatModule: 'volatile_refinery',
  },
  {
    id: 'solar_radiator',
    label: 'Solar/Radiator Array',
    allowedChassis: ['orbital', 'aerostat'],
    cost: { alloys: 14, silicates: 10, electronics: 6 },
    upkeep: {},
    outputs: { energy: 6 },
    research: { physics: 2, engineering: 1 },
    orbitalModule: 'trade_hub',
    aerostatModule: 'solar_research',
  },
  {
    id: 'orbital_shipyard',
    label: 'Orbital Shipyard',
    allowedChassis: ['orbital'],
    cost: { alloys: 32, electronics: 16, polymers: 12 },
    upkeep: { energy: 2, metals: 2 },
    outputs: { alloys: 2 },
    research: { engineering: 3 },
    orbitalModule: 'orbital_shipyard',
  },
  {
    id: 'sensor_relay',
    label: 'Sensor/Relay',
    allowedChassis: ['orbital', 'aerostat'],
    cost: { alloys: 12, electronics: 12 },
    upkeep: { energy: 1 },
    outputs: { energy: 1 },
    research: { physics: 5, mathematics: 1.5 },
    orbitalModule: 'sensor_relay',
    aerostatModule: 'solar_research',
  },
  {
    id: 'gas_scoop',
    label: 'Gas/Magnetosphere Scoop',
    allowedChassis: ['orbital', 'aerostat'],
    cost: { alloys: 22, polymers: 14, electronics: 12 },
    upkeep: { energy: 2 },
    outputs: { gas: 6, nobleGases: 2.2 },
    research: { physics: 2 },
    orbitalModule: 'propellant_depot',
    aerostatModule: 'noble_harvester',
  },
  {
    id: 'hydroponics',
    label: 'Hydroponics',
    allowedChassis: ['orbital', 'aerostat'],
    cost: { alloys: 12, polymers: 10, organics: 6 },
    upkeep: { water: 1, energy: 1 },
    outputs: { food: 6, oxygen: 2 },
    research: { biology: 3 },
    orbitalModule: 'trade_hub',
    aerostatModule: 'gas_skimmer',
  },
];

export const STATION_BAY_BY_ID: Record<StationBayId, StationBayDef> = Object.fromEntries(
  STATION_BAYS.map((b) => [b.id, b])
) as Record<StationBayId, StationBayDef>;

function addCostMap(target: Partial<ResourceMap>, src: Partial<ResourceMap>): void {
  for (const [k, v] of Object.entries(src)) {
    const key = k as GameResourceKey;
    if (typeof v === 'number' && v > 0) {
      target[key] = Math.round(((target[key] ?? 0) + v) * 100) / 100;
    }
  }
}

export function getHullBadge(hullId: ShipClassId): 'ATMO' | 'ORBITAL' | 'FTL ONLY' {
  const def = SHIP_CLASSES[hullId];
  if (def.isFtl) return 'FTL ONLY';
  if (def.canEnterAtmosphere) return 'ATMO';
  return 'ORBITAL';
}

export function computeShipPassengerCapacity(
  hullId: ShipClassId,
  modules?: Partial<Record<ShipSlotCategory, string>>
): { passengerCapacity: number; prefabModules: SurfacePinKind[] } {
  const hullSizeMult: Record<ShipClassId, number> = {
    probe: 0,
    lander: 1.0,
    shuttle: 0.55,
    freighter: 1.35,
    colony_ark: 3.6,
    corvette: 0.2,
    frigate: 0.35,
    ftl_vessel: 1.5,
  };
  const mult = hullSizeMult[hullId] ?? 0;
  if (mult <= 0) return { passengerCapacity: 0, prefabModules: [] };

  let baseCap = hullId === 'colony_ark' ? 35_000 : hullId === 'lander' ? 12_000 : 0;
  const prefabs = new Set<SurfacePinKind>(
    hullId === 'colony_ark'
      ? ['solar_brush', 'agriculture_brush']
      : hullId === 'lander'
        ? ['solar_brush']
        : []
  );

  // Module quality scaling (power + sensors support denser life support)
  let qualityMult = 1.0;
  if (modules) {
    if (modules.power === 'rtg_array') qualityMult += 0.12;
    else if (modules.power === 'fission_bus') qualityMult += 0.25;
    if (modules.sensors === 'lidar_suite') qualityMult += 0.06;
    else if (modules.sensors === 'deep_relay') qualityMult += 0.12;

    for (const cat of SHIP_SLOT_CATEGORIES) {
      const mod = SHIP_MODULES.find((m) => m.id === modules[cat]);
      if (!mod) continue;
      if (mod.habCapacity && mod.habCapacity > 0) baseCap += mod.habCapacity;
      if (mod.prefabModules) {
        for (const pm of mod.prefabModules) prefabs.add(pm);
      }
    }
  } else if (hullId === 'lander') {
    baseCap = 15_000;
  } else if (hullId === 'colony_ark') {
    baseCap = 120_000;
  }

  return {
    passengerCapacity: Math.max(0, Math.round((baseCap * mult * qualityMult) / 500) * 500),
    prefabModules: Array.from(prefabs),
  };
}

export function computeShipDesignStats(
  hullId: ShipClassId,
  modules: Record<ShipSlotCategory, string>,
  name: string,
  id = `ship-${hullId}`,
  fuelMassOverrideT?: number
): ShipDesign {
  const hull = SHIP_CLASSES[hullId];
  const hullProp = HULL_PROPULSION_DEFAULTS[hullId];
  const cost: Partial<ResourceMap> = {};
  const upkeep: Partial<ResourceMap> = {};
  addCostMap(cost, hull.cost);

  let maxHull = hull.maxHull;
  let attack = hull.attack;
  let defense = hull.defense;
  let speed = hull.transitSpeedTiersPerMonth;
  let dryMassT = hullProp.baseDryMassT;
  let bonusFuelT = 0;
  let thrustN = 450_000 * hullProp.thrustScale;
  let exhaustVelocityMs = 4_200;
  let powerDrawKw = 0;

  for (const cat of SHIP_SLOT_CATEGORIES) {
    const mod = SHIP_MODULES.find((m) => m.id === modules[cat]);
    if (!mod) continue;
    addCostMap(cost, mod.cost);
    addCostMap(upkeep, mod.upkeep);
    maxHull += mod.hullBonus;
    attack += mod.attackBonus;
    defense += mod.defenseBonus;
    speed += mod.speedBonus;
    dryMassT += mod.dryMassT ?? 0;
    bonusFuelT += mod.fuelMassT ?? 0;
    if (mod.thrustN) thrustN = mod.thrustN * hullProp.thrustScale;
    if (mod.exhaustVelocityMs) exhaustVelocityMs = mod.exhaustVelocityMs;
    if (mod.powerDrawKw && mod.powerDrawKw > 0) powerDrawKw += mod.powerDrawKw;
  }

  const fuelMassT =
    fuelMassOverrideT !== undefined && Number.isFinite(fuelMassOverrideT)
      ? Math.max(1, fuelMassOverrideT)
      : hullProp.defaultFuelMassT + bonusFuelT;

  const propulsion: ShipPropulsionSpec = {
    dryMassT,
    fuelMassT,
    thrustN,
    exhaustVelocityMs,
    powerDrawKw,
  };
  const kinematics = deriveShipKinematics(propulsion);
  const { passengerCapacity, prefabModules } = computeShipPassengerCapacity(hullId, modules);

  return {
    id,
    name: name.trim() || `${hull.label} Mk I`,
    hullId,
    modules: { ...modules },
    cost,
    upkeep,
    maxHull: Math.max(10, Math.round(maxHull)),
    attack: Math.max(1, Math.round(attack)),
    defense: Math.max(1, Math.round(defense)),
    speed: Math.max(0.4, Math.round(speed * 100) / 100),
    badge: getHullBadge(hullId),
    canEnterAtmosphere: hull.canEnterAtmosphere,
    isFtl: hull.isFtl,
    propulsion,
    kinematics,
    passengerCapacity,
    prefabModules,
  };
}

export function computeStationDesignStats(
  chassis: StationChassis,
  bays: StationBayId[],
  name: string,
  id = `stn-${chassis}-${bays[0] ?? 'relay'}`
): StationDesign {
  const cost: Partial<ResourceMap> = {};
  const upkeep: Partial<ResourceMap> = {};
  const outputs: Partial<ResourceMap> = {};
  const research: Partial<ResearchMap> = {};

  const validBays = bays.filter((b) => STATION_BAY_BY_ID[b]?.allowedChassis.includes(chassis));
  const safeBays: StationBayId[] = validBays.length > 0 ? validBays : ['sensor_relay'];

  for (const bayId of safeBays) {
    const bay = STATION_BAY_BY_ID[bayId];
    addCostMap(cost, bay.cost);
    addCostMap(upkeep, bay.upkeep);
    addCostMap(outputs, bay.outputs);
    for (const f of RESEARCH_FIELDS) {
      if (bay.research[f]) research[f] = (research[f] ?? 0) + bay.research[f]!;
    }
  }

  const roleIcon: StationBayId = safeBays.includes('orbital_shipyard')
    ? 'orbital_shipyard'
    : safeBays[0];
  const primaryBay = STATION_BAY_BY_ID[roleIcon];
  const mappedModule: OrbitalModuleType | AerostatModuleType =
    chassis === 'orbital'
      ? primaryBay.orbitalModule ?? 'sensor_relay'
      : primaryBay.aerostatModule ?? 'gas_skimmer';

  return {
    id,
    name: name.trim() || primaryBay.label,
    chassis,
    bays: safeBays,
    roleIcon,
    cost,
    upkeep,
    outputs,
    research,
    mappedModule,
  };
}

export function createDefaultShipDesigns(): ShipDesign[] {
  return [
    computeShipDesignStats(
      'shuttle',
      { propulsion: 'chem_bell', power: 'pv_wing', cargo: 'payload_pod', sensors: 'optical_mast', weapons: 'whipple_plate' },
      'Orbital Shuttle Mk I',
      'design-shuttle-mk1'
    ),
    computeShipDesignStats(
      'corvette',
      { propulsion: 'ion_hall', power: 'rtg_array', cargo: 'cryo_bay', sensors: 'lidar_suite', weapons: 'ciws_turret' },
      'Escort Corvette Mk I',
      'design-corvette-mk1'
    ),
  ];
}

export function createDefaultStationDesigns(): StationDesign[] {
  return [
    computeStationDesignStats('orbital', ['sensor_relay', 'solar_radiator'], 'Relay Outpost', 'stn-relay-default'),
    computeStationDesignStats('orbital', ['orbital_shipyard', 'propellant_depot'], 'Zero-G Drydock', 'stn-yard-default'),
    computeStationDesignStats('aerostat', ['gas_scoop', 'solar_radiator'], 'Cloud-Deck Skimmer', 'stn-aero-default'),
  ];
}
