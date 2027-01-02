/**
 * Zook Astro: Early Space Age — Headless Simulation Data Contracts
 *
 * Strict architectural boundary: zero React, zero DOM, zero Canvas/Three.js.
 * Designed so `/game` can be extracted into its own standalone package or domain.
 */

import type { RealisticStarSystemResult } from '../../core/data/starSystemData';
import type { DerivedKinematics, ShipPropulsionSpec } from '../../sim/propulsion';

export type CivicResource = 'population' | 'money';
export type PrimaryResource =
  | 'water'
  | 'ammonia'
  | 'oxygen'
  | 'gas'
  | 'organics'
  | 'silicates'
  | 'metals';
export type SecondaryResource = 'energy' | 'food' | 'polymers' | 'alloys' | 'electronics';
export type StrategicResource = 'actinides' | 'lanthanides' | 'nobleGases' | 'antimatter';
export type GameResourceKey =
  | CivicResource
  | PrimaryResource
  | SecondaryResource
  | StrategicResource;
export type ResourceTier = 'civic' | 'primary' | 'secondary' | 'strategic';
export type ResourceMap = Record<GameResourceKey, number>;

export type ResearchField = 'physics' | 'materials' | 'engineering' | 'mathematics' | 'biology';
export type ResearchMap = Record<ResearchField, number>;

export interface ActiveTechSlot {
  techId: TechId;
  progress: number;
  cost: number;
}

export type ActiveTechByField = Record<ResearchField, ActiveTechSlot | null>;

export type DepositResourceKey = PrimaryResource | Exclude<StrategicResource, 'antimatter'>;

export type OrbitalTier = 'inner' | 'home' | 'belt' | 'gas_giants' | 'kuiper';
export type SettlementTier = 'grounded' | 'aerostat' | 'orbital';
export type GameAct = 1 | 2 | 3;
export type TickMode = 'rtwp' | 'wego';

export type DistrictType =
  | 'agriculture'
  | 'urban_research'
  | 'data_center'
  | 'energy'
  | 'extraction'
  | 'alloys'
  | 'electronics'
  | 'polymers'
  | 'trade_exchange'
  | 'seaport'
  | 'planetary_capital'
  | 'landing_pad'
  | 'spaceport'
  | 'space_elevator'
  | 'deep_mining'
  | 'electrolysis_refinery'
  | 'organics_cracker'
  | 'particle_accelerator';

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
  | 'ftl_drydock'
  | 'antimatter_harvester';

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
  | 'extreme_habitats'
  | 'orbital_optics'
  | 'orbital_astrodynamics'
  | 'autonomous_logistics'
  | 'machine_intelligence'
  | 'hydroponic_cultivars'
  | 'space_medicine'
  | 'rad_hardened_biospheres'
  | 'extremophile_bioreactors'
  | 'lunar_isru'
  | 'modular_spaceports'
  | 'zero_g_drydocks'
  | 'advanced_alloys'
  | 'rare_earth_recycling'
  | 'cryo_seals_radiators'
  | 'aerostat_habitats'
  | 'ion_propulsion'
  | 'nuclear_thermal_propulsion'
  | 'belt_prospecting'
  | 'heavy_noble_distillation'
  | 'fusion_torch_drives'
  | 'antimatter_containment'
  | 'closed_loop_arcology'
  | 'ftl_field_theory';

export interface ActiveConstruction<T extends string> {
  item: T;
  factionId: string;
  monthsRemaining: number;
  totalMonths: number;
}

export interface PendingTileClaim {
  factionId: string;
  fleetId: string;
  arrivalDay: number;
  etaDays: number;
  isDeorbiting?: boolean;
  buildingShipQueueId?: string;
}

export interface ColonyMission {
  targetBodyId: string;
  targetCellId: string;
  targetLocalDir: [number, number, number];
  arrivalDay: number;
  deorbitDaysRemaining?: number;
  holdingOrbit?: boolean;
  blockedCellName?: string;
  missionKind?: 'found_colony' | 'forced_migration';
}

export type SurfacePinKind =
  | 'dome_core'
  | 'landing_pad'
  | 'spaceport'
  | 'space_elevator'
  | 'mining_rig'
  | 'downtown_seed'
  | 'residential_brush'
  | 'industrial_brush'
  | 'agriculture_brush'
  | 'solar_brush'
  | 'university'
  | 'data_center'
  | 'trade_exchange'
  | 'seaport'
  | 'planetary_capital'
  | 'alloy_foundry'
  | 'electronics_fab'
  | 'polymer_plant'
  | 'deep_mine'
  | 'fission_plant'
  | 'fusion_plant'
  | 'oxygen_plant'
  | 'floating_farm'
  | 'floating_residence'
  | 'floating_factory'
  | 'oil_rig'
  | 'tidal_platform';

export type SurfacePinSubVariant =
  | 'default'
  | 'open_air'
  | 'hydroponic'
  | 'surface_dome'
  | 'crater_dome';

export type SurfacePinDensityCap = 'low' | 'mid' | 'high';

export type SurfacePinSpecialization =
  | 'balanced'
  | 'physics'
  | 'materials'
  | 'engineering'
  | 'mathematics'
  | 'biology'
  | 'metals'
  | 'silicates'
  | 'fuel'
  | 'throughput'
  | 'food'
  | 'oxygen';

export type TerraformMode = 'raise' | 'lower' | 'level';

export interface TerrainFlattenPad {
  id: string;
  cellId: string;
  factionId: string;
  localDir: [number, number, number];
  radiusRad: number;
  kind: 'terraform_flatten';
  mode?: TerraformMode;
  targetHeightM?: number;
  paidCost?: Partial<ResourceMap>;
}

export interface SurfacePin {
  id: string;
  cellId: string;
  factionId: string;
  kind: SurfacePinKind;
  localDir: [number, number, number];
  lat: number;
  lon: number;
  radiusRad: number;
  isManual: boolean;
  locked: boolean;
  deltaMW: number;
  deltaPopCap: number;
  deltaUpkeep: number;
  label?: string;
  /** Physical footprint area in km² (drives area-measured rural/housing cost & yield). */
  areaKm2?: number;
  /** Mapped macro 4X district type for 1:1 economy integration. */
  districtType?: DistrictType;
  /** True while queued as a Shift+Left-Click draft blueprint (0 cost until committed). */
  isDraft?: boolean;
  /** Total construction duration in calendar days. */
  constructionDaysTotal?: number;
  /** Remaining construction days before becoming operational (0 or undefined = built). */
  constructionDaysRemaining?: number;
  /** Escrowed upfront cost refunded 100% on bulldoze. */
  paidCost?: Partial<ResourceMap>;
  /** Functional sub-variant (e.g., Hydroponic Greenhouses vs Open-Air Fields, Crater Dome vs Surface Dome). */
  subVariant?: SurfacePinSubVariant;
  /** Visual height/density cap for hubs & downtowns. */
  densityCap?: SurfacePinDensityCap;
  /** Optional architectural theme style override (`1, 5, 6, 7, 8`). */
  archTheme?: number;
  /** Output specialization focus (University field, Foundry metals vs silicates, Spaceport fuel vs throughput, Agri food vs oxygen). */
  specialization?: SurfacePinSpecialization;
  /** Localized terrain siting output bonus percentage (`10..35`). */
  sitingBonusPct?: number;
  /** Reason for the localized siting output bonus. */
  sitingBonusReason?: string;
  /** Custom glass/strut tint hex for pressurized domes. */
  domeColorHex?: string;
  /** Roof height / clearance `h` in meters (`dome_core`); for Crater Domes controls `h_above`. */
  domeHeightM?: number;
  /** Detected crater bowl depth `h_below` in meters for flat-topped Crater Domes. */
  craterDepthM?: number;
  /** Continuous-curve structural engineering tier (`1..4`) for pressurized domes. */
  domeTier?: number;
  /** Population-gated upgradeable Civic Core tier (`1=Outpost, 2=Colonial Admin, 3=Civic Center, 4=Metro Capital`). */
  civicTier?: 1 | 2 | 3 | 4;
}

export type SurfaceUtilityKind = 'power_line' | 'oxygen_pipe';

export interface SurfaceUtilityLine {
  id: string;
  cellId: string;
  factionId: string;
  kind: SurfaceUtilityKind;
  points: [number, number, number][];
  underground?: boolean;
  lengthKm?: number;
  isDraft?: boolean;
  isAuto?: boolean;
  constructionDaysTotal?: number;
  constructionDaysRemaining?: number;
  paidCost?: Partial<ResourceMap>;
}

export type SurfaceRoadKind = 'dirt' | 'narrow' | 'arterial' | 'highway' | 'bridge' | 'corridor';
export type SurfaceRoadCurveMode = 'straight' | 'curved';
export type SurfaceRoadElevationMode = 'ground' | 'bridge' | 'tunnel';
export type SurfaceBridgeStyle = 'cable_stayed' | 'arch' | 'viaduct' | 'truss';

export interface SurfaceRoadStroke {
  id: string;
  cellId: string;
  factionId: string;
  points: [number, number, number][];
  roadType: SurfaceRoadKind;
  widthM: number;
  /** Geometry spline mode (straight great-circle segments vs smooth Catmull-Rom curve). */
  curveMode?: SurfaceRoadCurveMode;
  /** Structure/elevation mode combinable with any road type & curve mode. */
  elevationMode?: SurfaceRoadElevationMode;
  /** Bridge structural model when `elevationMode === 'bridge'`. */
  bridgeStyle?: SurfaceBridgeStyle;
  /** Polyline length in km (drives escrow cost & construction timer). */
  lengthKm?: number;
  /** True while queued as a draft blueprint (0 cost until committed). */
  isDraft?: boolean;
  constructionDaysTotal?: number;
  constructionDaysRemaining?: number;
  paidCost?: Partial<ResourceMap>;
}

export interface TilePopDeltaBreakdown {
  netMonthly: number;
  naturalMonthly: number;
  migrationMonthly: number;
  attritionMonthly: number;
  localMigrationMonthly: number;
  interplanetaryMigrationMonthly: number;
  spaceportConnected: boolean;
  spaceportThroughputCap: number;
  lacksPower: boolean;
  lacksOxygen: boolean;
  bootstrapProtected: boolean;
  migrationPull: number;
  openJobs: number;
}

export interface VoronoiCell {
  id: string;
  siteIndex: number;
  name: string;
  /** Original generated name (preserved when renamed so regional lookups remain accurate). */
  baseName?: string;
  x: number;
  y: number;
  lat: number;
  lon: number;
  dir: [number, number, number];
  /** Normalized 3D unit vector anchor (pole-free mirror of `dir` used by WGSL dot-product clipping). */
  localDir?: [number, number, number];
  /** Mutually exclusive physical tile domain: icecap / ocean / land. */
  domain?: 'land' | 'water' | 'ice';
  isOcean: boolean;
  /** Alias for ocean domain (`domain === 'water'`). */
  isWater?: boolean;
  /** True when frozen (`tempK < T_freeze - margin`), catching polar caps and alpine plateaus. */
  isIce?: boolean;
  /** Fraction of planetary surface area covered by this tile [0..1]. */
  areaFrac?: number;
  /** Water-barrier landmass id (Earth: 1=Ocean, 2..13=continents/islands; procedural: contiguous landmass components). */
  landmassId: number;
  isCoastal: boolean;
  polygon: [number, number][];
  neighbors: number[];
  climateTempK: number;
  /** Integrated local atmospheric pressure in atm. */
  pressureAtm?: number;
  biome: string;
  /** Local tile habitability score [0..1] = avg(habitability(sample)) (efficiency modifier; 0 for ocean). */
  habitability?: number;
  /** Flat buildable land fraction [0..1] derived from local slope (capacity modifier). */
  buildableLand?: number;
  /** Maximum district slots supported by `buildableLand`. */
  maxDistricts?: number;
  /** Integrated natural potentials [0..1] across tile samples. */
  potentials?: {
    ore: number;
    ice: number;
    solar: number;
    arable: number;
    gas: number;
    rare: number;
  };
  /** Local tile natural resource deposit abundances (3–5+ deposits per tile). */
  resourceDeposits?: Partial<Record<DepositResourceKey, number>>;
  /** Active physical colonization claim awaiting Colony Ship arrival/de-orbit. */
  pendingClaim?: PendingTileClaim | null;
  /** Unified manual & auto-placed surface pins (hubs & soft zone brushes). */
  surfacePins?: SurfacePin[];
  /** Manually drawn road polylines connecting cities, domes, ports & rural zones. */
  surfaceRoads?: SurfaceRoadStroke[];
  /** Power transmission lines & pressurized O₂ pipelines routed across the tile. */
  surfaceUtilities?: SurfaceUtilityLine[];
  /** Manual Terraform / Flatten pads leveling hills or craters before building. */
  terrainFlattens?: TerrainFlattenPad[];
  /** IDs of deleted pre-existing (pregenerated) buildings hidden permanently on this tile. */
  deletedPregenIds?: string[];
  /** Explicit seeded/migrated colony population (overrides heuristic baseline when set). */
  population?: number;
  /** Temporary bootstrap grace period (months) so newly founded outposts do not decay before power/O₂ hookup. */
  bootstrapMonthsRemaining?: number;
  /** Physical local resource stockpile residing directly on this colony tile (zero warehouse micro). */
  localStockpile?: ResourceMap;
  /** Adjacent owned tile IDs linked via macro roads (merged into the planet ground distribution network). */
  roadLinkedNeighborIds?: string[];
  /** Last monthly 3-term population delta breakdown (Natural + Migration - Attrition). */
  popDeltaLastMonth?: TilePopDeltaBreakdown;
  /** Monotonically incremented dirty counter for event-driven `SurfaceGraph` cache invalidation. */
  surfaceGraphVersion?: number;
  bonusResource: GameResourceKey | null;
  bonusMultiplier: number;
  ownerFactionId: string | null;
  district: DistrictType | null;
  construction: ActiveConstruction<DistrictType> | null;
  /** True for pre-built, populated Earth nations outside the 6 starting major powers (Sphere of Influence targets). */
  isUnalignedSovereign?: boolean;
  /** In-place tech-gated facility upgrade level (1 = baseline, 2 = +35%, 3 = +75%); upgrades ignore Earth's terrestrial cap. */
  districtUpgradeLevel?: 1 | 2 | 3;
  /** Victoria 2–style diplomatic influence [0..100] per major power on unaligned Earth sovereign tiles. */
  influenceByFaction?: Record<string, number>;
  /** Faction controlling an active Equatorial Space Elevator tether anchored on this tile (owned or Sphere-led). */
  spaceElevatorFactionId?: string | null;
  /** Active Equatorial Space Elevator construction timer anchored on this tile. */
  spaceElevatorConstruction?: ActiveConstruction<'space_elevator'> | null;
}

export interface AerostatSlot {
  slotIndex: number;
  ownerFactionId: string | null;
  module: AerostatModuleType | null;
  roleIcon?: StationBayId;
  designName?: string;
  designId?: string;
  chassis?: StationChassis;
  bays?: StationBayId[];
  spinRadiusM?: number;
  spinRpm?: number;
  population?: number;
  popCap?: number;
  habitability?: number;
  expansion?: ActiveStationExpansion | null;
  construction: ActiveConstruction<AerostatModuleType> | null;
}

export interface OrbitalSlot {
  slotIndex: number;
  ownerFactionId: string | null;
  module: OrbitalModuleType | null;
  roleIcon?: StationBayId;
  designName?: string;
  designId?: string;
  chassis?: StationChassis;
  bays?: StationBayId[];
  spinRadiusM?: number;
  spinRpm?: number;
  population?: number;
  popCap?: number;
  habitability?: number;
  expansion?: ActiveStationExpansion | null;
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
  orbitEcc?: number;
  orbitIncDeg?: number;
  orbitOmegaNodeDeg?: number;
  orbitArgPeriDeg?: number;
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
  /** Physical orbital resource depot per faction for orbital-only outposts (gas giants / dead stars). */
  orbitalStockpiles?: Record<string, ResourceMap>;
  /** Event-driven dirty counter bumped only when roads, pins, pads/spaceports, or ownership change. */
  logisticsGraphVersion?: number;
}

export interface SpaceCoord {
  xAU: number;
  yAU?: number;
  zAU: number;
}

export type FleetWaypoint =
  | { kind: 'body'; bodyId: string }
  | { kind: 'space'; xAU: number; zAU: number; label?: string };

export interface FleetUnit {
  id: string;
  name: string;
  factionId: string;
  shipClass: ShipClassId;
  designId?: string;
  /** Orbiting body id, or null when stationed/staging in open space. */
  bodyId: string | null;
  /** Live ecliptic AU coordinate when bodyId is null (staged in open space) or en route. */
  spacePos: SpaceCoord | null;
  targetBodyId: string | null;
  targetSpacePos: SpaceCoord | null;
  /** Chained queued destinations (Shift + Right-click across bodies or open space). */
  waypoints: FleetWaypoint[];
  /** Base transit speed stored directly on the ship (AU / month). */
  speedAUPerMonth: number;
  hull: number;
  maxHull: number;
  attack: number;
  defense: number;
  canEnterAtmosphere: boolean;
  isFtl: boolean;
  /** Retrofit tier (1 = Mk I, 2 = Mk II, ..., max 4 = Mk IV). */
  upgradeTier?: number;
  /** Fractional month [0..1) when ordered mid-month in RTwP; cleared on first month tick. */
  departTickFrac?: number;
  /** Continuous start timestamp in fractional months for smooth multi-month RTwP cruising. */
  transitStartMonth?: number;
  /** Estimated total trip duration in months at leg departure. */
  transitTotalMonths?: number;
  /** Active physical colonization mission or holding-orbit wait state. */
  colonizeMission?: ColonyMission | null;
  /** Colony ship passenger capacity determined by hull size & habitation modules. */
  passengerCapacity?: number;
  /** Prefab surface modules carried in the ship's hold for auto-deployment upon founding a colony. */
  prefabModules?: SurfacePinKind[];
  /** Multi-species crew homeworld gravities (Earth g); lowest sets the 2.0 × g sustained burn cap. */
  crewHomeworldGravitiesG?: number[];
  /** Active automated freighter trade-route assignment. */
  tradeAssignment?: FleetTradeAssignment | null;
}

export interface TradeDepotRef {
  bodyId: string;
  cellId: string | null;
  kind: 'tile' | 'orbital';
}

export interface TradeRouteEvaluation {
  distanceAU: number;
  oneWayDays: number;
  roundTripDays: number;
  cargoCapacityUnits: number;
  roundTripFuelBurnUnits: number;
  roundTripFuelManifest: Partial<ResourceMap>;
  originLaunchGravityG: number;
  originSpaceportTier: number;
  destinationSpaceportTier: number;
  isIntraplanetary: boolean;
  originHasOrbitalStation?: boolean;
  destinationHasOrbitalStation?: boolean;
  usesOrbitalShuttleHub?: boolean;
  heavyFreighterEligible?: boolean;
  netNegativeFuelWarning: boolean;
  warningReason?: string;
  landingWarning?: string;
  blockedReason?: string;
}

export interface TradeRoute {
  id: string;
  factionId: string;
  name: string;
  origin: TradeDepotRef;
  destination: TradeDepotRef;
  resources: GameResourceKey[];
  originReserve: number;
  destinationTarget: number;
  enabled: boolean;
  preferredDesignId?: string;
  assignedFleetIds: string[];
  evaluation?: TradeRouteEvaluation;
  totalDelivered?: number;
  lastDeliveryMonth?: number;
}

export interface FleetTradeAssignment {
  routeId: string;
  phase: 'to_origin' | 'loading' | 'to_destination' | 'unloading';
  cargo: Partial<ResourceMap>;
  cargoUnits: number;
  suborbitalDaysRemaining?: number;
  waitingReason?: string;
}

export interface ShipConstructionOrder {
  id: string;
  factionId: string;
  bodyId: string;
  shipClass: ShipClassId;
  designId?: string;
  monthsRemaining: number;
  totalMonths: number;
  /** Daily-tick precision remaining / total build days (30.4375 days/month). */
  daysRemaining?: number;
  totalDays?: number;
  /** Auto-dispatch target when a newly built Colony Ship commissions. */
  autoColonizeTarget?: { bodyId: string; cellId: string } | null;
  /** Auto-assign target when an auto-built trade freighter commissions. */
  autoTradeRouteId?: string | null;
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

export type EmpireEmblemId =
  | 'eagle'
  | 'stars'
  | 'bear'
  | 'dragon'
  | 'sun'
  | 'chakra'
  | 'compass'
  | 'orbit';

export type EmpireTraitId =
  | 'launch_heritage'
  | 'semiconductor_cluster'
  | 'deep_crust_refining'
  | 'orbital_finance'
  | 'closed_loop_agronomy'
  | 'cryo_engineering';

export type ShipSlotCategory = 'propulsion' | 'ftl' | 'power' | 'cargo' | 'sensors' | 'weapons' | 'structure';

export type CraftSymmetryCount = 1 | 2 | 4 | 6;

export type CraftMaterialFinish =
  | 'brushed_titanium'
  | 'thermal_ceramic'
  | 'carbon_stealth'
  | 'gold_mli'
  | 'orbital_white';

export type HullNoseStyle = 'conical' | 'blunt_capsule' | 'needle_spear' | 'heavy_prow';
export type HullCrossSection = 'cylindrical' | 'hexagonal' | 'octagonal' | 'box_truss';
export type HullFinStyle = 'none' | 'delta_wings' | 'stabilizer_fins' | 'armor_strakes';

export interface CraftHullConfig {
  lengthScale: number;
  radiusScale: number;
  noseStyle: HullNoseStyle;
  crossSection: HullCrossSection;
  finStyle: HullFinStyle;
  armorCladding: number;
}

export interface CraftPaintLivery {
  primaryHex: string;
  accentHex: string;
  showEmblem: boolean;
  emblemId?: EmpireEmblemId;
  finish?: CraftMaterialFinish;
}

export interface CraftAssemblyNode {
  id: string;
  partId: string;
  category: ShipSlotCategory;
  parentId: string | null;
  socketId: string;
  symmetry: CraftSymmetryCount;
  scale: number;
  rotationDeg?: number;
  tankPropellant?: GameResourceKey;
  tankMassT?: number;
}

export type SporeHullBlockCategory = 'body' | 'cockpit' | 'wing' | 'trim';

export type SporeHullBlockKind =
  | 'body_fuselage'
  | 'body_saucer'
  | 'body_pod'
  | 'body_armored_hull'
  | 'cockpit_fighter'
  | 'cockpit_bridge'
  | 'cockpit_cupola'
  | 'wing_swept'
  | 'wing_tail_fin'
  | 'wing_nacelle'
  | 'nose_cone'
  | 'trim_scoop';

export type SporeBlockColorSlot = 'primary' | 'dark' | 'accent' | 'gold' | 'glass';

export interface CraftHullBlock {
  id: string;
  kind: SporeHullBlockKind;
  position: [number, number, number];
  rotation: [number, number, number];
  scale: [number, number, number];
  mirrorX: boolean;
  colorSlot: SporeBlockColorSlot;
}

export interface CraftAssemblyTree {
  rootHullId: ShipClassId;
  nodes: CraftAssemblyNode[];
  paint: CraftPaintLivery;
  hullConfig?: CraftHullConfig;
  /** Spore-style editable sculptural 3D hull blocks (mirrored bilaterally when `mirrorX`). */
  hullBlocks?: CraftHullBlock[];
}

export type ShipRoleTemplateId =
  | 'shuttle'
  | 'colony_lander'
  | 'bulk_freighter'
  | 'propellant_tanker'
  | 'escort_corvette'
  | 'deep_probe';

export interface ShipModuleDef {
  id: string;
  category: ShipSlotCategory;
  label: string;
  cost: Partial<ResourceMap>;
  upkeep: Partial<ResourceMap>;
  hullBonus: number;
  attackBonus: number;
  defenseBonus: number;
  speedBonus: number;
  dryMassT?: number;
  fuelMassT?: number;
  thrustN?: number;
  exhaustVelocityMs?: number;
  powerDrawKw?: number;
  /** Per-month propellant/additive consumption summed across stacked thrusters & FTL. */
  fuelConsumption?: Partial<ResourceMap>;
  requiresTech?: TechId;
  isFtlModule?: boolean;
  /** True for drives whose exhaust/radiation forbids atmospheric or surface-pad ignition. */
  orbitalOnly?: boolean;
  tierLabel?: string;
  roleNote?: string;
  /** Colonist passenger capacity granted by habitation modules. */
  habCapacity?: number;
  /** Prefab surface pins carried for initial outpost auto-deployment. */
  prefabModules?: SurfacePinKind[];
  /** Waste-heat dissipation percentage bonus (e.g. from radiator fins). */
  heatRejectionBonus?: number;
  /** Default propellant tank capacity in metric tonnes (scaled by node symmetry/scale). */
  tankCapacityT?: number;
  /** True if this part exposes axial & radial child snap sockets (structural trusses). */
  childSockets?: boolean;
}

export interface ShipDesign {
  id: string;
  name: string;
  hullId: ShipClassId;
  modules: Partial<Record<ShipSlotCategory, string>>;
  /** Ordered list of stacked sublight thruster module IDs (multi-thruster stacking). */
  thrusters?: string[];
  totalThrustN?: number;
  totalFuelConsumption?: Partial<ResourceMap>;
  totalEnergyDrawKw?: number;
  /** Proportional throttle factor `a_eff / (totalThrust / totalMass)` (`1.0` for unmanned hulls). */
  throttle?: number;
  /** Throttled instantaneous fuel/antimatter burn per month (`totalFuelConsumption * throttle`). */
  effectiveFuelBurn?: Partial<ResourceMap>;
  /** Throttled engine energy draw in kW (`totalEnergyDrawKw * throttle`). */
  effectiveEnergyDrawKw?: number;
  /** Deduplicated union of fuel resources required by all equipped thrusters + FTL. */
  fuelManifest?: GameResourceKey[];
  /** True when a separate FTL Drive module is installed (interstellar only). */
  hasFtlDrive?: boolean;
  /** Summed thrust (N) from surface-safe thrusters only (excludes `orbitalOnly` drives). */
  surfaceSafeThrustN?: number;
  /** Raw un-capped acceleration (g) using only surface-safe thrusters against wet mass. */
  surfaceSafeAccelG?: number;
  /** True when any mounted thruster has `orbitalOnly: true` (NTR, Fusion, Antimatter). */
  hasOrbitalOnlyThruster?: boolean;
  /** True for crewed hulls subject to the 2.0 G sustained acceleration safety cap. */
  isCrewed?: boolean;
  /** Optional multi-species crew homeworld gravities in Earth g (lowest sets the 2.0 × g cap). */
  crewHomeworldGravitiesG?: number[];
  cost: Partial<ResourceMap>;
  upkeep: Partial<ResourceMap>;
  maxHull: number;
  attack: number;
  defense: number;
  speed: number;
  badge: 'ATMO' | 'ORBITAL' | 'FTL ONLY';
  canEnterAtmosphere: boolean;
  isFtl: boolean;
  propulsion?: ShipPropulsionSpec;
  kinematics?: DerivedKinematics;
  passengerCapacity?: number;
  prefabModules?: SurfacePinKind[];
  /** Modular Snap-Tree assembly blueprint for interactive 3D drydock & live rendering. */
  assembly?: CraftAssemblyTree;
  /** Custom primary/accent hull livery & emblem visibility. */
  paint?: CraftPaintLivery;
  /** Per-propellant tank tonnage allocation summing to `propulsion.fuelMassT`. */
  propellantTanksT?: Partial<Record<GameResourceKey, number>>;
  /** Role template identifier if created from an auto-fill template. */
  roleTemplate?: ShipRoleTemplateId;
  /** Total waste-heat rejection bonus percentage from installed radiator modules. */
  heatRejectionBonus?: number;
  /** Extra thruster mounts unlocked by structural truss extenders. */
  extraThrusterSlots?: number;
}

export type StationChassis = 'orbital' | 'stanford_torus' | 'oneill_cylinder' | 'aerostat';

export type StationBayId =
  | 'propellant_depot'
  | 'solar_radiator'
  | 'orbital_shipyard'
  | 'sensor_relay'
  | 'gas_scoop'
  | 'hydroponics'
  | 'habitation_ring'
  | 'research_biodome';

export type CoriolisComfortRating = 'optimal' | 'mild' | 'severe' | 'natural';

export interface StationSpinSpec {
  radiusM: number;
  rpm: number;
  spinG: number;
  effectiveG: number;
  coriolisRating: CoriolisComfortRating;
  comfortFactor: number;
  gravityFactor: number;
  habitability: number;
  popCap: number;
  isHabitatColony: boolean;
  spinStressEnergyKw: number;
}

export interface ActiveStationExpansion {
  targetDesignId?: string;
  targetDesignName: string;
  targetChassis: StationChassis;
  targetBays: StationBayId[];
  targetSpinRadiusM?: number;
  targetSpinRpm?: number;
  monthsRemaining: number;
  totalMonths: number;
  paidCost?: Partial<ResourceMap>;
}

export interface StationBayDef {
  id: StationBayId;
  label: string;
  allowedChassis: readonly StationChassis[];
  cost: Partial<ResourceMap>;
  upkeep: Partial<ResourceMap>;
  outputs: Partial<ResourceMap>;
  research: Partial<ResearchMap>;
  orbitalModule?: OrbitalModuleType;
  aerostatModule?: AerostatModuleType;
}

export interface StationDesign {
  id: string;
  name: string;
  chassis: StationChassis;
  bays: StationBayId[];
  roleIcon: StationBayId;
  cost: Partial<ResourceMap>;
  upkeep: Partial<ResourceMap>;
  outputs: Partial<ResourceMap>;
  research: Partial<ResearchMap>;
  mappedModule: OrbitalModuleType | AerostatModuleType;
  /** Centrifuge ring radius in meters (for spin-capable station cores). */
  spinRadiusM?: number;
  /** Centrifuge rotation speed in RPM (for spin-capable station cores). */
  spinRpm?: number;
  /** Derived Spin-G, Coriolis comfort, habitability & population cap specification. */
  habitat?: StationSpinSpec;
  /** Construction duration in months (core + bays). */
  buildMonths?: number;
  /** Optional hull livery for Phase 2+ modular stations. */
  paint?: CraftPaintLivery;
}

export interface EmpirePresetDef {
  id: string;
  name: string;
  shortName: string;
  colorHex: string;
  secondaryColorHex: string;
  emblem: EmpireEmblemId;
  traits: EmpireTraitId[];
  startingCities: Array<{ name: string; district: DistrictType }>;
  preferredTempK?: number;
  preferredPressureBar?: number;
  homeworldGravityG?: number;
}

export interface EmpireTraitDef {
  id: EmpireTraitId;
  label: string;
  statLabel: string;
}

export interface FactionState {
  id: string;
  name: string;
  shortName: string;
  colorHex: string;
  secondaryColorHex: string;
  emblem: EmpireEmblemId;
  traits: EmpireTraitId[];
  isPlayer: boolean;
  resources: ResourceMap;
  netFlow: ResourceMap;
  shippingTaxLastMonth: { water: number; energy: number };
  unlockedTechs: TechId[];
  activeTechs: ActiveTechByField;
  researchPerMonth: ResearchMap;
  diplomacy: Record<string, DiplomacyRelation>;
  buyoutPressure: Record<string, number>;
  ftlProject: FtlProjectState | null;
  /** Species homeworld surface gravity in Earth g (sets 2.0 × g_homeworld crewed acceleration cap). */
  homeworldGravityG?: number;
}

export type DiplomacyActionType = 'propose_treaty' | 'commercial_buyout' | 'orbital_blockade' | 'lift_blockade';

export type GameOrder =
  | {
      id: string;
      kind: 'claim_tile';
      factionId: string;
      bodyId: string;
      cellId: string;
      paidCost?: Partial<ResourceMap>;
    }
  | {
      id: string;
      kind: 'build_district';
      factionId: string;
      bodyId: string;
      cellId: string;
      district: DistrictType;
      paidCost?: Partial<ResourceMap>;
    }
  | {
      id: string;
      kind: 'build_aerostat';
      factionId: string;
      bodyId: string;
      slotIndex: number;
      module: AerostatModuleType;
      roleIcon?: StationBayId;
      designName?: string;
      designId?: string;
      chassis?: StationChassis;
      bays?: StationBayId[];
      spinRadiusM?: number;
      spinRpm?: number;
      paidCost?: Partial<ResourceMap>;
    }
  | {
      id: string;
      kind: 'build_orbital';
      factionId: string;
      bodyId: string;
      slotIndex: number;
      module: OrbitalModuleType;
      roleIcon?: StationBayId;
      designName?: string;
      designId?: string;
      chassis?: StationChassis;
      bays?: StationBayId[];
      spinRadiusM?: number;
      spinRpm?: number;
      paidCost?: Partial<ResourceMap>;
    }
  | {
      id: string;
      kind: 'expand_station';
      factionId: string;
      bodyId: string;
      slotKind: 'orbital' | 'aerostat';
      slotIndex: number;
      targetDesignId?: string;
      targetDesignName: string;
      targetChassis: StationChassis;
      targetBays: StationBayId[];
      targetSpinRadiusM?: number;
      targetSpinRpm?: number;
      paidCost?: Partial<ResourceMap>;
    }
  | {
      id: string;
      kind: 'build_ship';
      factionId: string;
      bodyId: string;
      shipClass: ShipClassId;
      designId?: string;
      paidCost?: Partial<ResourceMap>;
    }
  | {
      id: string;
      kind: 'upgrade_ship';
      factionId: string;
      fleetId: string;
      targetDesignId?: string;
      paidCost?: Partial<ResourceMap>;
    }
  | {
      id: string;
      kind: 'move_fleet';
      factionId: string;
      fleetId: string;
      targetBodyId?: string | null;
      targetSpacePos?: SpaceCoord | null;
      arrivalMode?: 'orbit' | 'atmosphere';
      appendWaypoint?: boolean;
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
      paidCost?: Partial<ResourceMap>;
    }
  | {
      id: string;
      kind: 'sphere_invest';
      factionId: string;
      bodyId: string;
      cellId: string;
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
  | 'tile_claim'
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
  shipDesigns: ShipDesign[];
  stationDesigns: StationDesign[];
  pendingOrders: GameOrder[];
  eventLog: TickEvent[];
  lastTickEvents: TickEvent[];
  victory: VictoryState;
  nextEntitySeq: number;
  /** Automated interplanetary & suborbital trade routes run by assigned freighters. */
  tradeRoutes?: TradeRoute[];
  /** When enabled, unassigned trade routes automatically queue freighters/shuttles at the nearest valid yard/pad. */
  autoBuildTradeFreighters?: boolean;
}

export interface ResourceMeta {
  key: GameResourceKey;
  label: string;
  shortLabel: string;
  tier: ResourceTier;
  colorHex: string;
  /** Physical cargo mass (tonnes per unit) governing payload-bay capacity via regular Δv rocket math. */
  cargoMassPerUnitT?: number;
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
  research: Partial<ResearchMap>;
  allowedOnHomeworld: boolean;
  allowsGroundShips: boolean;
  requiresTech?: TechId;
  requiresCoastalOrOcean?: boolean;
  maxPerBody?: number;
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
  research: Partial<ResearchMap>;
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
  research: Partial<ResearchMap>;
  controlWeight: number;
  requiresTech?: TechId;
  requiresDeadStar?: boolean;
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
  field: ResearchField;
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
  /** True when airless vacuum body is evaluated per-tile instead of global T_surf. */
  isAirlessPerTile?: boolean;
  eligibleTileCount?: number;
  totalLandTileCount?: number;
  earlyPolarTileCount?: number;
}
