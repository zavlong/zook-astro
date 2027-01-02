/**
 * Zook Astro: Early Space Age — 3-Term Population Growth, Two-Tier Pool Migration,
 * Utility Attrition, Elevated Colony Upkeep & Off-World ROI Engine
 *
 * Pure headless TypeScript (zero React, zero DOM, zero Three.js).
 * Strictly event/tick-based and O(N) via Push -> Weight -> Cap pools (zero pairwise O(N^2) flows):
 *   dP/dt = NaturalGrowth + Migration - Attrition
 */

import { clamp } from '../../core/math/mathUtils';
import { compressSurfaceRadiusM } from '../../core/rendering/webgpu/planetGen/terrainFloatingOrigin';
import { DISTRICTS } from './catalog';
import {
  computeCivicCoreVisualProfile,
  computeTileStaffingAndMigration,
  computeUninhabitableDomePopCap,
  isTileCappedAtInitialOutpost,
} from './colonyProgression';
import {
  computeEffectiveTileHabitability,
  isTileUninhabitableForOpenAir,
} from './domeMechanics';
import { hasActiveSpaceElevator, SPACE_ELEVATOR_PASSENGER_THROUGHPUT_PER_MO } from './spaceElevator';
import {
  doesTileRequireOxygenGrid,
  getOrBuildTileSurfaceGraph,
} from './simCitySpatial';
import { buildPregeneratedCityPins } from './surfacePins';
import type {
  DistrictType,
  FactionState,
  GameResourceKey,
  GameState,
  ResearchMap,
  ResourceMap,
  SurfacePinKind,
  TilePopDeltaBreakdown,
  VoronoiCell,
  WorldBody,
} from './types';

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

const OFFWORLD_PRIMARY_AND_STRATEGIC: ReadonlySet<GameResourceKey> = new Set([
  'metals',
  'silicates',
  'water',
  'ammonia',
  'organics',
  'lanthanides',
  'actinides',
  'nobleGases',
  'gas',
]);

const OFFWORLD_ADVANCED_MFG: ReadonlySet<GameResourceKey> = new Set([
  'alloys',
  'electronics',
]);

const POPULATED_PIN_KINDS: ReadonlySet<SurfacePinKind> = new Set([
  'downtown_seed',
  'dome_core',
  'residential_brush',
  'floating_residence',
]);

const SPACEPORT_BASE_THROUGHPUT = 12_000;
const LANDING_PAD_BASE_THROUGHPUT = 3_000;
const LOCAL_MAX_PUSH_RATE_YR = 0.045;
const LOCAL_MAX_MONTHLY_EMIG_FRAC = 0.004;
const HOMEWORLD_PORT_MAX_MONTHLY_EXPORT_FRAC = 0.0005;

export function estimateBodySurfaceRadiusM(body: Pick<WorldBody, 'radiusEarth'>): number {
  return compressSurfaceRadiusM(Math.max(0.2, body.radiusEarth || 1.0) * 6_371_000);
}

/**
 * Elevated per-population colony life-support & civic upkeep on off-world tiles.
 * Intentionally steep so uncontrolled early colony sprawl is expensive and slows migration
 * until backed by productive deposits, domes, and logistics.
 */
export function computeColonyPopUpkeep(
  cell: VoronoiCell,
  body: WorldBody,
  tilePopulation: number
): Partial<ResourceMap> {
  if (body.isHomeworld || tilePopulation <= 0) return {};
  const popUnits = tilePopulation / 50_000;
  const effHab = computeEffectiveTileHabitability(cell, body);
  const hostility = clamp(1 - effHab, 0.15, 1.0);
  const bootstrapMult = (cell.bootstrapMonthsRemaining ?? 0) > 0 ? 0.5 : 1.0;

  const upkeep: Partial<ResourceMap> = {
    money: round2(popUnits * (1.8 + hostility * 3.4) * bootstrapMult),
    food: round2(popUnits * (1.4 + hostility * 0.9) * bootstrapMult),
    energy: round2(popUnits * (1.2 + hostility * 2.6) * bootstrapMult),
    water: round2(popUnits * (0.8 + hostility * 1.1) * bootstrapMult),
  };
  if (doesTileRequireOxygenGrid(cell, body)) {
    upkeep.oxygen = round2(popUnits * (1.0 + hostility * 1.6) * bootstrapMult);
  }
  return upkeep;
}

/** Frontier deposit richness & vacuum/low-G manufacturing yield bonus making colonies worth investing in. */
export function computeOffworldInvestmentBonus(
  body: Pick<WorldBody, 'isHomeworld'>,
  resourceKey: GameResourceKey
): number {
  if (body.isHomeworld) return 1.0;
  if (OFFWORLD_PRIMARY_AND_STRATEGIC.has(resourceKey)) return 1.65;
  if (OFFWORLD_ADVANCED_MFG.has(resourceKey)) return 1.35;
  return 1.0;
}

/** Off-world frontier science bonus (low-G, vacuum optics, astrobiology labs). */
export function computeOffworldResearchBonus(
  body: Pick<WorldBody, 'isHomeworld'>
): number {
  return body.isHomeworld ? 1.0 : 1.4;
}

/** Low-gravity Spaceport export dividend (CR/mo) rewarding orbital trade hubs on off-world colonies. */
export function computeOffworldSpaceportExportDividend(
  body: Pick<WorldBody, 'isHomeworld' | 'gravityG'>,
  staffedSpaceportCount: number
): number {
  if (body.isHomeworld || staffedSpaceportCount <= 0) return 0;
  const lowGBonus = Math.max(0, 1 - (body.gravityG ?? 1.0)) * 8.0;
  return round2((6.5 + lowGBonus) * staffedSpaceportCount);
}

/** Unified tile popCap (dome-volume ceiling on uninhabitable worlds, buildableLand on habitable worlds). */
export function computeTilePopCap(
  cell: VoronoiCell,
  body: WorldBody,
  state: GameState,
  resolvedRadiusM?: number,
  currentPopulation = cell.population ?? 0,
  simCityExtraPopCap = 0
): number {
  const estR = resolvedRadiusM ?? Math.max(120_000, (body.radiusEarth || 1) * 637_100);
  const isUninhabitable = !body.isHomeworld && isTileUninhabitableForOpenAir(cell, body);
  if (isUninhabitable && (cell.surfacePins?.length ?? 0) > 0) {
    return computeUninhabitableDomePopCap(cell, body, state, estR);
  }
  const buildableLand01 = cell.isOcean ? 0.75 : (cell.buildableLand ?? (cell.isIce ? 0.45 : 0.62));
  const areaScale = Math.max(0.002, cell.areaFrac ?? (body.isHomeworld ? 0.003 : 0.02));
  const baseCap = body.isHomeworld
    ? Math.max(currentPopulation * 1.35, 180_000_000 * buildableLand01 * (areaScale / 0.003))
    : Math.max(currentPopulation * 1.8, 3_500_000 * buildableLand01 * (areaScale / 0.02));
  return Math.round(baseCap + simCityExtraPopCap);
}

export interface SpaceportUtilityHealth {
  spaceportConnected: boolean;
  spaceportThroughputCap: number;
  connectedSpaceportCount: number;
  lacksPower: boolean;
  lacksOxygen: boolean;
  bootstrapProtected: boolean;
}

/**
 * Evaluates active Spaceport connectivity (interplanetary auto-migration gate) and
 * Power/O2 connectivity via the cached Union-Find `SurfaceGraph` (zero A* / zero per-frame rebuilds).
 */
export function evaluateSpaceportAndUtilityHealth(
  cell: VoronoiCell,
  body: WorldBody,
  owner: FactionState | null,
  state: GameState,
  resolvedRadiusM?: number
): SpaceportUtilityHealth {
  const R = resolvedRadiusM ?? estimateBodySurfaceRadiusM(body);
  const bootstrapProtected = (cell.bootstrapMonthsRemaining ?? 0) > 0;
  const pregenPins = buildPregeneratedCityPins(body, cell, state.seed);
  const graph = getOrBuildTileSurfaceGraph(cell, body, pregenPins, R);
  const pins = cell.surfacePins ?? [];
  const allPins = [...pins, ...pregenPins];
  const idxById = new Map<string, number>();
  graph.pinIds.forEach((id, idx) => idxById.set(id, idx));

  const findRoot = (parent: readonly number[], i: number): number => {
    let cur = i;
    while (cur >= 0 && cur < parent.length && parent[cur] !== cur) {
      cur = parent[cur];
    }
    return cur;
  };

  const popRoots = new Set<number>();
  for (const p of allPins) {
    if (p.isDraft || (!p.id.startsWith('pregen-') && (p.constructionDaysRemaining ?? 0) > 0)) continue;
    if (!POPULATED_PIN_KINDS.has(p.kind)) continue;
    const idx = idxById.get(p.id);
    if (idx !== undefined) popRoots.add(findRoot(graph.roadParent, idx));
  }

  let techMult = 1.0;
  if (owner?.unlockedTechs.includes('autonomous_logistics')) techMult *= 1.25;
  if (owner?.unlockedTechs.includes('zero_g_drydocks')) techMult *= 1.35;

  let connectedSpaceportCount = 0;
  let spaceportThroughputCap = 0;

  if (cell.district === 'space_elevator') {
    connectedSpaceportCount += 1;
    spaceportThroughputCap += Math.round(SPACE_ELEVATOR_PASSENGER_THROUGHPUT_PER_MO * techMult);
  } else if (cell.district === 'spaceport') {
    connectedSpaceportCount += 1;
    const isT3 =
      Boolean(owner?.unlockedTechs.includes('modular_spaceports')) ||
      body.orbitalZone.slots.some(
        (s) =>
          s.ownerFactionId === owner?.id &&
          (s.module === 'trade_hub' || s.module === 'orbital_shipyard')
      );
    spaceportThroughputCap += Math.round((isT3 ? 30_000 : SPACEPORT_BASE_THROUGHPUT) * techMult);
  } else if (cell.district === 'landing_pad') {
    connectedSpaceportCount += 1;
    spaceportThroughputCap += Math.round(LANDING_PAD_BASE_THROUGHPUT * techMult);
  }
  if (owner && hasActiveSpaceElevator(body, owner.id) && cell.district !== 'space_elevator') {
    connectedSpaceportCount += 1;
    spaceportThroughputCap += Math.round(SPACE_ELEVATOR_PASSENGER_THROUGHPUT_PER_MO * techMult);
  }
  for (const p of allPins) {
    if ((p.kind !== 'spaceport' && p.kind !== 'landing_pad') || p.isDraft) continue;
    if (!p.id.startsWith('pregen-') && (p.constructionDaysRemaining ?? 0) > 0) continue;
    const idx = idxById.get(p.id);
    const connected =
      popRoots.size === 0 ||
      (idx !== undefined && popRoots.has(findRoot(graph.roadParent, idx)));
    if (connected) {
      connectedSpaceportCount += 1;
      const specMult = p.specialization === 'throughput' ? 1.5 : 1.0;
      const baseCap = p.kind === 'landing_pad' ? LANDING_PAD_BASE_THROUGHPUT : SPACEPORT_BASE_THROUGHPUT;
      spaceportThroughputCap += Math.round(baseCap * techMult * specMult);
    }
  }

  let lacksPower = false;
  let lacksOxygen = false;
  if (!body.isHomeworld && pins.length > 0) {
    const reqO2 = graph.connectivity.requiresOxygen;
    for (const p of pins) {
      if (p.isDraft || (p.constructionDaysRemaining ?? 0) > 0) continue;
      if (!POPULATED_PIN_KINDS.has(p.kind)) continue;
      const status = graph.connectivity.byPinId[p.id];
      if (!status) continue;
      if (!status.powerConnected) lacksPower = true;
      if (reqO2 && !status.oxygenConnected) lacksOxygen = true;
    }
  }

  return {
    spaceportConnected: connectedSpaceportCount > 0,
    spaceportThroughputCap,
    connectedSpaceportCount,
    lacksPower,
    lacksOxygen,
    bootstrapProtected,
  };
}

/** Term 1: Logistic natural growth curve with Initial Outpost lock & GDP/capita transition taper. */
export function computeNaturalGrowthMonthly(
  cell: VoronoiCell,
  body: WorldBody,
  population: number,
  popCap: number,
  gdpBillions: number
): number {
  if (population <= 0 || popCap <= 0) return 0;
  if (isTileCappedAtInitialOutpost(cell, body)) return 0;
  const effHab = computeEffectiveTileHabitability(cell, body);
  const gdpPerCapitaK = (Math.max(0, gdpBillions) * 1e6) / Math.max(1, population);
  const demoTransition = clamp(1.12 - Math.log10(Math.max(5, gdpPerCapitaK) / 5) * 0.42, 0.42, 1.05);
  const rBaseYr = (0.004 + effHab * 0.028) * demoTransition;
  const logistic = Math.max(0, 1 - population / popCap);
  return Math.max(0, Math.round((population * rBaseYr * logistic) / 12));
}

/** Term 3: Steady, recoverable attrition when populated off-world components lose Power or O2. */
export function computeAttritionMonthly(
  population: number,
  lacksPower: boolean,
  lacksOxygen: boolean,
  bootstrapProtected: boolean
): number {
  if (bootstrapProtected || population <= 0 || (!lacksPower && !lacksOxygen)) return 0;
  const rateMo = clamp((lacksOxygen ? 0.045 : 0) + (lacksPower ? 0.025 : 0), 0, 0.065);
  const floor = lacksOxygen ? 250 : 150;
  return Math.min(population, Math.max(floor, Math.round(population * rateMo)));
}

function formatSignedPop(n: number): string {
  const r = Math.round(n);
  if (r === 0) return '0';
  const sign = r > 0 ? '+' : '-';
  const abs = Math.abs(r);
  if (abs >= 1_000_000) return `${sign}${(abs / 1_000_000).toFixed(2)}M`;
  if (abs >= 1_000) return `${sign}${(abs / 1_000).toFixed(abs >= 10_000 ? 0 : 1)}K`;
  return `${sign}${abs}`;
}

export function formatPopDeltaTooltip(d: TilePopDeltaBreakdown): string {
  const netStr = formatSignedPop(d.netMonthly);
  const natStr = `+${formatSignedPop(Math.max(0, d.naturalMonthly)).replace(/^\+/, '')}`;
  const migStr = formatSignedPop(d.migrationMonthly);
  const attStr = d.attritionMonthly > 0 ? `-${formatSignedPop(d.attritionMonthly).replace(/^\+/, '')}` : '-0';
  return `Net/mo: ${netStr} (Natural: ${natStr}, Migration: ${migStr}, Attrition: ${attStr})`;
}

const DISTRICT_EST_GDP_B: Partial<Record<DistrictType, number>> = {
  urban_research: 145,
  trade_exchange: 135,
  seaport: 125,
  planetary_capital: 210,
  data_center: 120,
  electronics: 110,
  landing_pad: 1.6,
  spaceport: 95,
  alloys: 82,
  polymers: 64,
  energy: 58,
  extraction: 52,
  deep_mining: 74,
  agriculture: 38,
  electrolysis_refinery: 48,
  organics_cracker: 54,
  particle_accelerator: 130,
};

function estimateTileGdpBillions(cell: VoronoiCell, body: WorldBody, population: number): number {
  if (body.isHomeworld) return (population * 18_000) / 1e9;
  if (cell.district) {
    return (DISTRICT_EST_GDP_B[cell.district] ?? 50) * (0.85 + cell.bonusMultiplier * 0.25);
  }
  return Math.max(0.5, (population * 18_000) / 1e9);
}

/** Read-only estimate used before the first monthly tick writes `popDeltaLastMonth`. */
export function previewTilePopDelta(
  cell: VoronoiCell,
  body: WorldBody,
  state: GameState,
  opts?: { population?: number; popCap?: number; gdpBillions?: number; owner?: FactionState | null }
): TilePopDeltaBreakdown {
  if (cell.popDeltaLastMonth) return cell.popDeltaLastMonth;
  const owner = opts?.owner ?? (cell.ownerFactionId ? state.factions.find((f) => f.id === cell.ownerFactionId) ?? null : null);
  const pop = opts?.population ?? cell.population ?? 0;
  const popCap = opts?.popCap ?? computeTilePopCap(cell, body, state, undefined, pop);
  const gdpB = opts?.gdpBillions ?? estimateTileGdpBillions(cell, body, pop);
  const health = evaluateSpaceportAndUtilityHealth(cell, body, owner, state);
  const pregenPins = buildPregeneratedCityPins(body, cell, state.seed);
  const staffing = computeTileStaffingAndMigration(cell, body, pop, popCap, pregenPins);
  const naturalMonthly = computeNaturalGrowthMonthly(cell, body, pop, popCap, gdpB);
  const attritionMonthly = body.isHomeworld
    ? 0
    : computeAttritionMonthly(pop, health.lacksPower, health.lacksOxygen, health.bootstrapProtected);
  return {
    netMonthly: naturalMonthly - attritionMonthly,
    naturalMonthly,
    migrationMonthly: 0,
    attritionMonthly,
    localMigrationMonthly: 0,
    interplanetaryMigrationMonthly: 0,
    spaceportConnected: health.spaceportConnected,
    spaceportThroughputCap: health.spaceportThroughputCap,
    lacksPower: health.lacksPower,
    lacksOxygen: health.lacksOxygen,
    bootstrapProtected: health.bootstrapProtected,
    migrationPull: staffing.migrationPull,
    openJobs: staffing.openJobs,
  };
}

interface DemoTileNode {
  body: WorldBody;
  cell: VoronoiCell;
  isHomeworld: boolean;
  population: number;
  popCap: number;
  effHab: number;
  openJobs: number;
  freeHousing: number;
  workforce: number;
  totalJobs: number;
  pull: number;
  upkeepBurdenPer50K: number;
  health: SpaceportUtilityHealth;
  naturalMonthly: number;
  attritionMonthly: number;
  localPush: number;
  localDelta: number;
  empirePush: number;
  empireDelta: number;
}

/**
 * Advances monthly 3-term demographics (`Natural + Migration - Attrition`) across
 * all owned tiles for every faction in strict O(N) via two-tier Push -> Weight -> Cap pools.
 */
export function advanceMonthlyDemographics(state: GameState): void {
  const coreBody = state.bodies.find((b) => b.id === state.homeworldId) ?? state.bodies[0];

  for (const faction of state.factions) {
    const allNodes: DemoTileNode[] = [];
    const nodesByBody = new Map<string, DemoTileNode[]>();

    for (const body of state.bodies) {
      const estR = estimateBodySurfaceRadiusM(body);
      const bodyNodes: DemoTileNode[] = [];

      for (const cell of body.voronoiCells) {
        if (cell.ownerFactionId !== faction.id || cell.isOcean) continue;
        const pop =
          body.isHomeworld
            ? Math.max(0, cell.population ?? (cell.district ? 1_200_000 : 250_000))
            : Math.max(0, cell.population ?? 0);
        if (pop <= 0) continue;

        const health = evaluateSpaceportAndUtilityHealth(cell, body, faction, state, estR);
        const popCap = computeTilePopCap(cell, body, state, estR, pop);
        const pregenPins = buildPregeneratedCityPins(body, cell, state.seed);
        const staffing = computeTileStaffingAndMigration(cell, body, pop, popCap, pregenPins);
        const effHab = computeEffectiveTileHabitability(cell, body);
        const gdpB = estimateTileGdpBillions(cell, body, pop);
        const naturalMonthly = body.isHomeworld
          ? 0
          : computeNaturalGrowthMonthly(cell, body, pop, popCap, gdpB);
        const attritionMonthly = body.isHomeworld
          ? 0
          : computeAttritionMonthly(pop, health.lacksPower, health.lacksOxygen, health.bootstrapProtected);

        const wageFactor = clamp(0.65 + (gdpB * 1e6) / Math.max(1, pop) / 45, 0.5, 2.2);
        const habPenalty = clamp(0.25 + effHab * 0.95, 0.25, 1.2);
        const connectedFactor = health.lacksPower ? 0.35 : health.lacksOxygen ? 0.25 : 1.0;
        const pull =
          staffing.freeHousing <= 0 || staffing.openJobs <= 0
            ? 0
            : Math.round(staffing.openJobs * wageFactor * habPenalty * connectedFactor);

        const hostility = clamp(1 - effHab, 0.15, 1.0);
        const upkeepBurdenPer50K = body.isHomeworld ? 0 : 5.2 + hostility * 7.6;

        // Compute damped local push from overcrowding, unemployment, or poor living standards
        const crowdFrac = popCap > 0 ? pop / popCap : 0;
        const crowdPush = crowdFrac > 0.82 ? ((crowdFrac - 0.82) / 0.18) * 0.025 : 0;
        const unempFrac =
          staffing.workforceAvailable > 0
            ? Math.max(0, staffing.workforceAvailable - staffing.totalJobsRequired) / staffing.workforceAvailable
            : 0;
        const unempPush = unempFrac * 0.022;
        const livPush =
          !body.isHomeworld && (effHab < 0.4 || health.lacksPower || health.lacksOxygen)
            ? 0.015
            : 0;
        const pushRateYr = clamp(crowdPush + unempPush + livPush, 0, LOCAL_MAX_PUSH_RATE_YR);
        const rawLocalPush = Math.round((pop * pushRateYr) / 12);
        const maxDampedPush = Math.round(pop * LOCAL_MAX_MONTHLY_EMIG_FRAC);
        const localPush = body.isHomeworld
          ? 0
          : Math.min(rawLocalPush, maxDampedPush, pop);

        const empirePush = !health.spaceportConnected
          ? 0
          : body.isHomeworld
            ? Math.min(Math.round(pop * HOMEWORLD_PORT_MAX_MONTHLY_EXPORT_FRAC), health.spaceportThroughputCap)
            : Math.min(localPush, health.spaceportThroughputCap);

        const node: DemoTileNode = {
          body,
          cell,
          isHomeworld: body.isHomeworld,
          population: pop,
          popCap,
          effHab,
          openJobs: staffing.openJobs,
          freeHousing: staffing.freeHousing,
          workforce: staffing.workforceAvailable,
          totalJobs: staffing.totalJobsRequired,
          pull,
          upkeepBurdenPer50K,
          health,
          naturalMonthly,
          attritionMonthly,
          localPush,
          localDelta: 0,
          empirePush,
          empireDelta: 0,
        };
        allNodes.push(node);
        bodyNodes.push(node);
      }
      if (bodyNodes.length > 0) nodesByBody.set(body.id, bodyNodes);
    }

    // Tier 2A — Intra-Planet Local Pool (free, strictly zero-sum, O(N))
    for (const bodyNodes of nodesByBody.values()) {
      if (bodyNodes.length < 2) continue;
      const totalPush = bodyNodes.reduce((s, n) => s + n.localPush, 0);
      const receivers = bodyNodes.filter((n) => n.freeHousing > 0 && n.pull > 0);
      const totalPull = receivers.reduce((s, n) => s + n.pull, 0);
      if (totalPush <= 0 || totalPull <= 0) continue;

      let absorbed = 0;
      for (const r of receivers) {
        const share = Math.round(totalPush * (r.pull / totalPull));
        const take = Math.min(r.freeHousing, share);
        r.localDelta += take;
        absorbed += take;
      }
      // Remove exactly what was absorbed from pushers (strictly zero-sum!)
      let rem = absorbed;
      for (const s of bodyNodes) {
        if (s.localPush <= 0 || rem <= 0) continue;
        const give = Math.min(rem, Math.round(absorbed * (s.localPush / totalPush)) || s.localPush, s.localPush);
        s.localDelta -= give;
        rem -= give;
      }
      if (rem > 0) {
        for (const s of bodyNodes) {
          if (s.localPush <= 0 || rem <= 0) continue;
          const extra = Math.min(rem, Math.max(0, s.localPush + s.localDelta));
          s.localDelta -= extra;
          rem -= extra;
        }
      }
    }

    // Tier 2B — Interplanetary Empire Pool (Spaceport-gated, transit-damped, upkeep-slowed, zero-sum, O(N))
    const portNodes = allNodes.filter((n) => n.health.spaceportConnected);
    const totalEmpirePush = portNodes.reduce((s, n) => s + n.empirePush, 0);
    const coreAU = coreBody?.orbitAU ?? 1.0;
    const weightedReceivers = portNodes
      .filter((n) => !n.isHomeworld && n.freeHousing > 0 && n.pull > 0)
      .map((n) => {
        const isCoreMoon = Boolean(coreBody && n.body.parentId === coreBody.id);
        const transitDays = isCoreMoon ? 4 : 15 + Math.abs(n.body.orbitAU - coreAU) * 140;
        const transitDamp = 1 / (1 + 0.012 * transitDays);
        const upkeepSlowdown = clamp(1 / (1 + n.upkeepBurdenPer50K * 0.08), 0.35, 1.0);
        return {
          node: n,
          weight: n.pull * transitDamp * upkeepSlowdown,
          cap: Math.min(n.freeHousing, n.health.spaceportThroughputCap),
        };
      });
    const totalWeight = weightedReceivers.reduce((s, wr) => s + wr.weight, 0);

    if (totalEmpirePush > 0 && totalWeight > 0) {
      let absorbed = 0;
      for (const wr of weightedReceivers) {
        const share = Math.round(totalEmpirePush * (wr.weight / totalWeight));
        const take = Math.min(wr.cap, share);
        wr.node.empireDelta += take;
        absorbed += take;
      }
      // Remove exactly what was absorbed from pushers (strictly zero-sum!)
      let rem = absorbed;
      for (const s of portNodes) {
        if (s.empirePush <= 0 || rem <= 0) continue;
        const give = Math.min(rem, Math.round(absorbed * (s.empirePush / totalEmpirePush)) || s.empirePush, s.empirePush);
        s.empireDelta -= give;
        rem -= give;
      }
      if (rem > 0) {
        for (const s of portNodes) {
          if (s.empirePush <= 0 || rem <= 0) continue;
          const extra = Math.min(rem, Math.max(0, s.empirePush + s.empireDelta));
          s.empireDelta -= extra;
          rem -= extra;
        }
      }
    }

    // Apply 3-term delta, write breakdown, decrement bootstrap & trigger dirty Civic Core scaling
    for (const n of allNodes) {
      const migrationMonthly = n.localDelta + n.empireDelta;
      const rawNext = n.population + n.naturalMonthly + migrationMonthly - n.attritionMonthly;
      const cappedNext =
        rawNext > n.population && !n.isHomeworld ? Math.min(n.popCap, rawNext) : rawNext;
      const nextPop = Math.max(0, Math.round(cappedNext));
      const actualNet = nextPop - n.population;

      if (!n.isHomeworld && n.cell.population !== undefined) {
        n.cell.population = nextPop;
      }
      if ((n.cell.bootstrapMonthsRemaining ?? 0) > 0) {
        n.cell.bootstrapMonthsRemaining = Math.max(0, (n.cell.bootstrapMonthsRemaining ?? 0) - 1);
      }

      const estR = estimateBodySurfaceRadiusM(n.body);
      const nextStaff = computeTileStaffingAndMigration(
        n.cell,
        n.body,
        nextPop,
        n.popCap,
        buildPregeneratedCityPins(n.body, n.cell, state.seed)
      );

      n.cell.popDeltaLastMonth = {
        netMonthly: actualNet,
        naturalMonthly: n.naturalMonthly,
        migrationMonthly,
        attritionMonthly: n.attritionMonthly,
        localMigrationMonthly: n.localDelta,
        interplanetaryMigrationMonthly: n.empireDelta,
        spaceportConnected: n.health.spaceportConnected,
        spaceportThroughputCap: n.health.spaceportThroughputCap,
        lacksPower: n.health.lacksPower,
        lacksOxygen: n.health.lacksOxygen,
        bootstrapProtected: n.health.bootstrapProtected,
        migrationPull: nextStaff.migrationPull,
        openJobs: nextStaff.openJobs,
      };

      // Dirty-flagged continuous visual radius scaling on Civic Core / Initial Outpost
      if (!n.isHomeworld && n.cell.surfacePins) {
        for (const p of n.cell.surfacePins) {
          if (p.kind !== 'downtown_seed' || p.isDraft) continue;
          const profile = computeCivicCoreVisualProfile(p, n.cell, n.body, nextPop);
          const curRadiusM = p.radiusRad * estR;
          if (Math.abs(profile.visualRadiusM - curRadiusM) >= 8) {
            p.radiusRad = profile.visualRadiusM / estR;
            n.cell.surfaceGraphVersion = (n.cell.surfaceGraphVersion ?? 0) + 1;
          }
        }
      }
    }
  }
}

export function getOffworldDistrictOutputMult(
  body: Pick<WorldBody, 'isHomeworld'>,
  district: DistrictType,
  key: GameResourceKey
): number {
  void DISTRICTS[district];
  return computeOffworldInvestmentBonus(body, key);
}

export function scaleResearchMapByMult(r: ResearchMap, mult: number): ResearchMap {
  if (mult === 1) return r;
  return {
    physics: r.physics * mult,
    materials: r.materials * mult,
    engineering: r.engineering * mult,
    mathematics: r.mathematics * mult,
    biology: r.biology * mult,
  };
}
