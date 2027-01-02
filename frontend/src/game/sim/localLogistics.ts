/**
 * Zook Astro: Early Space Age — Local Stockpiles, Road-Based Intra-Planet Distribution
 * & Spaceport / Landing-Pad Tier Engine
 *
 * Pure headless TypeScript (zero React, zero DOM, zero Three.js).
 * - Removes the global shared physical resource pool: every physical resource resides
 *   in a local `cell.localStockpile` (or `body.orbitalStockpiles[factionId]`).
 * - Zero storage/warehouse micro: stockpiles live directly on colony tiles.
 * - Zero truck/train micro: building a Road / Tube between adjacent tiles merges them
 *   into one cached Union-Find `GroundNetworkComponent` that shares surpluses & deficits.
 * - Keeps `faction.resources` strictly as the read-only sum of all local stockpiles.
 */

import { DAYS_PER_MONTH } from '../../sim/propulsion';
import { getResourceCargoMassT, RESOURCE_KEYS } from './catalog';
import { getOrBuildTileSurfaceGraph } from './simCitySpatial';
import { getTileSphereLeader } from './sphereOfInfluence';
import type {
  FactionState,
  GameResourceKey,
  GameState,
  ResourceMap,
  TradeDepotRef,
  VoronoiCell,
  WorldBody,
} from './types';

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export function createZeroStockpile(): ResourceMap {
  return {
    population: 0,
    money: 0,
    water: 0,
    ammonia: 0,
    oxygen: 0,
    gas: 0,
    organics: 0,
    silicates: 0,
    metals: 0,
    energy: 0,
    food: 0,
    polymers: 0,
    alloys: 0,
    electronics: 0,
    actinides: 0,
    lanthanides: 0,
    nobleGases: 0,
    antimatter: 0,
  };
}

/** Civic resources (electronic treasury credits & empire settler pool). */
export const CIVIC_RESOURCE_KEYS: ReadonlySet<GameResourceKey> = new Set(['money', 'population']);

/** Physical resources that strictly reside in local depots and require roads or freighters to move. */
export const PHYSICAL_RESOURCE_KEYS: readonly GameResourceKey[] = RESOURCE_KEYS.filter(
  (k) => !CIVIC_RESOURCE_KEYS.has(k)
);

/** Starter cargo unloaded onto a newly founded off-world colony tile by its Colony Ship. */
export const STARTER_OUTPOST_LOCAL_STOCKPILE: Partial<ResourceMap> = {
  alloys: 24,
  polymers: 16,
  electronics: 10,
  energy: 25,
  water: 20,
  oxygen: 20,
  food: 18,
  metals: 15,
  silicates: 15,
};

export const MACRO_ROAD_LINK_COST: Partial<ResourceMap> = {
  alloys: 4,
  silicates: 6,
  money: 8,
};

export interface SpaceportTierInfo {
  tier: 0 | 1 | 2 | 3 | 4;
  label: string;
  shortLabel: string;
  cargoThroughputPerMo: number;
  passengerThroughputPerMo: number;
  launchOverheadMult: number;
  canLaunchLightShips: boolean;
  canLaunchHeavyShips: boolean;
}

export const SPACEPORT_TIER_SPECS: Record<0 | 1 | 2 | 3 | 4, SpaceportTierInfo> = {
  0: {
    tier: 0,
    label: 'No Pad / Port',
    shortLabel: 'No Pad',
    cargoThroughputPerMo: 0,
    passengerThroughputPerMo: 0,
    launchOverheadMult: Infinity,
    canLaunchLightShips: false,
    canLaunchHeavyShips: false,
  },
  1: {
    tier: 1,
    label: 'T1 Landing Pad',
    shortLabel: 'T1 Pad',
    cargoThroughputPerMo: 25,
    passengerThroughputPerMo: 3_000,
    launchOverheadMult: 1.25,
    canLaunchLightShips: true,
    canLaunchHeavyShips: false,
  },
  2: {
    tier: 2,
    label: 'T2 Spaceport',
    shortLabel: 'T2 Port',
    cargoThroughputPerMo: 90,
    passengerThroughputPerMo: 12_000,
    launchOverheadMult: 1.0,
    canLaunchLightShips: true,
    canLaunchHeavyShips: true,
  },
  3: {
    tier: 3,
    label: 'T3 Heavy Spaceport',
    shortLabel: 'T3 Port',
    cargoThroughputPerMo: 200,
    passengerThroughputPerMo: 30_000,
    launchOverheadMult: 0.75,
    canLaunchLightShips: true,
    canLaunchHeavyShips: true,
  },
  4: {
    tier: 4,
    label: 'Equatorial Space Elevator',
    shortLabel: 'ELEVATOR',
    cargoThroughputPerMo: 800,
    passengerThroughputPerMo: 150_000,
    launchOverheadMult: 0.20,
    canLaunchLightShips: true,
    canLaunchHeavyShips: true,
  },
};

function bodyHasActiveElevator(body: WorldBody, factionId: string | undefined): boolean {
  if (!factionId) return false;
  return body.voronoiCells.some(
    (c) =>
      (c.ownerFactionId === factionId &&
        (c.district === 'space_elevator' ||
          c.spaceElevatorFactionId === factionId ||
          c.surfacePins?.some(
            (p) => p.kind === 'space_elevator' && !p.isDraft && (p.constructionDaysRemaining ?? 0) <= 0
          ))) ||
      (c.isUnalignedSovereign &&
        c.spaceElevatorFactionId === factionId &&
        getTileSphereLeader(c) === factionId)
  );
}

export function getTileSpaceportTier(
  cell: VoronoiCell,
  body: WorldBody,
  faction: Pick<FactionState, 'id' | 'unlockedTechs'> | null | undefined,
  _state?: GameState
): SpaceportTierInfo {
  const hasTier3Upgrade = Boolean(
    faction &&
      (faction.unlockedTechs.includes('modular_spaceports') ||
        body.orbitalZone.slots.some(
          (s) =>
            s.ownerFactionId === faction.id &&
            (s.module === 'trade_hub' || s.module === 'orbital_shipyard')
        ))
  );

  let tier: 0 | 1 | 2 | 3 | 4 = 0;
  if (
    cell.district === 'space_elevator' ||
    (faction && cell.spaceElevatorFactionId === faction.id && (cell.ownerFactionId === faction.id || (cell.isUnalignedSovereign && getTileSphereLeader(cell) === faction.id)))
  ) {
    tier = 4;
  } else if (cell.district === 'spaceport') {
    tier = hasTier3Upgrade ? 3 : 2;
  } else if (cell.district === 'landing_pad') {
    tier = 1;
  }

  const pins = cell.surfacePins ?? [];
  if (pins.length > 0) {
    const estR = Math.max(120_000, (body.radiusEarth || 1) * 637_100);
    const graph = getOrBuildTileSurfaceGraph(cell, body, [], estR);
    for (const p of pins) {
      if (p.isDraft || (p.constructionDaysRemaining ?? 0) > 0) continue;
      if (p.kind !== 'spaceport' && p.kind !== 'landing_pad' && p.kind !== 'space_elevator') continue;
      const st = graph.connectivity.byPinId[p.id];
      if (st && !st.roadConnected && pins.length > 1) {
        // Still allow isolated standalone starter pad if it's the only transport anchor on the tile
        const hasOtherAnchor = pins.some(
          (o) =>
            o.id !== p.id &&
            !o.isDraft &&
            (o.kind === 'spaceport' || o.kind === 'landing_pad' || o.kind === 'space_elevator')
        );
        if (hasOtherAnchor) continue;
      }
      if (p.kind === 'space_elevator') {
        tier = 4;
      } else if (p.kind === 'spaceport') {
        tier = Math.max(tier, hasTier3Upgrade ? 3 : 2) as 0 | 1 | 2 | 3 | 4;
      } else if (p.kind === 'landing_pad') {
        tier = Math.max(tier, 1) as 0 | 1 | 2 | 3 | 4;
      }
    }
  }

  return SPACEPORT_TIER_SPECS[tier];
}

export interface GroundNetworkComponent {
  id: string;
  bodyId: string;
  factionId: string;
  cellIds: string[];
  primaryCellId: string;
  spaceportTier: 0 | 1 | 2 | 3 | 4;
  cargoThroughputPerMo: number;
  passengerThroughputPerMo: number;
  launchOverheadMult: number;
  isIsolated: boolean;
  totalStockpile: ResourceMap;
}

export interface PlanetLogisticsNetwork {
  key: string;
  components: GroundNetworkComponent[];
  cellToComp: Map<string, GroundNetworkComponent>;
}

class UnionFind {
  parent: number[];
  rank: number[];
  constructor(n: number) {
    this.parent = Array.from({ length: n }, (_, i) => i);
    this.rank = new Array<number>(n).fill(0);
  }
  find(x: number): number {
    let r = x;
    while (this.parent[r] !== r) r = this.parent[r];
    let c = x;
    while (this.parent[c] !== r) {
      const next = this.parent[c];
      this.parent[c] = r;
      c = next;
    }
    return r;
  }
  union(a: number, b: number): void {
    const ra = this.find(a);
    const rb = this.find(b);
    if (ra === rb) return;
    if (this.rank[ra] < this.rank[rb]) this.parent[ra] = rb;
    else if (this.rank[ra] > this.rank[rb]) this.parent[rb] = ra;
    else {
      this.parent[rb] = ra;
      this.rank[ra]++;
    }
  }
}

function dot3(a: readonly [number, number, number], b: readonly [number, number, number]): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

function cellRoadCrossesIntoNeighbor(source: VoronoiCell, neighbor: VoronoiCell): boolean {
  const roads = source.surfaceRoads ?? [];
  if (roads.length === 0) return false;
  const srcDir = source.localDir ?? source.dir;
  const nbrDir = neighbor.localDir ?? neighbor.dir;
  for (const r of roads) {
    if (r.isDraft || (r.constructionDaysRemaining ?? 0) > 0) continue;
    for (const pt of r.points) {
      if (dot3(pt, nbrDir) > dot3(pt, srcDir)) return true;
    }
  }
  return false;
}

const networkCache = new Map<string, PlanetLogisticsNetwork>();

export function invalidatePlanetLogisticsCache(bodyId?: string): void {
  if (!bodyId) {
    networkCache.clear();
    return;
  }
  for (const k of networkCache.keys()) {
    if (k.startsWith(`${bodyId}|`)) networkCache.delete(k);
  }
}

function makeNetworkCacheKey(
  body: WorldBody,
  factionId: string,
  faction: Pick<FactionState, 'id' | 'unlockedTechs'> | null | undefined,
  ownedCells: readonly VoronoiCell[]
): string {
  let roadCount = 0;
  let linkCount = 0;
  let portSig = 0;
  for (const c of ownedCells) {
    roadCount += (c.surfaceRoads ?? []).filter((r) => !r.isDraft && (r.constructionDaysRemaining ?? 0) <= 0).length;
    linkCount += c.roadLinkedNeighborIds?.length ?? 0;
    if (c.district === 'spaceport') portSig += 100;
    else if (c.district === 'landing_pad') portSig += 10;
    const pinPorts = (c.surfacePins ?? []).filter(
      (p) => (p.kind === 'spaceport' || p.kind === 'landing_pad') && !p.isDraft && (p.constructionDaysRemaining ?? 0) <= 0
    ).length;
    portSig += pinPorts;
  }
  const hasT3Tech = faction?.unlockedTechs.includes('modular_spaceports') ? 1 : 0;
  const hasOrbHub = body.orbitalZone.slots.some(
    (s) => s.ownerFactionId === factionId && (s.module === 'trade_hub' || s.module === 'orbital_shipyard')
  )
    ? 1
    : 0;
  const elevSig = bodyHasActiveElevator(body, factionId) ? 1 : 0;
  return `${body.id}|${factionId}|v${body.logisticsGraphVersion ?? 0}|o${ownedCells.length}|r${roadCount}|l${linkCount}|p${portSig}|t${hasT3Tech}${hasOrbHub}${elevSig}`;
}

/**
 * Event-driven cached Union-Find planet ground distribution network.
 * Adjacent owned tiles merge when linked by macro roads, active cross-border
 * SimCity road polylines, or contiguous starting Earth landmass highways.
 */
export function getOrBuildPlanetLogisticsNetwork(
  body: WorldBody,
  factionId: string,
  state?: GameState
): PlanetLogisticsNetwork {
  const faction = state?.factions.find((f) => f.id === factionId) ?? null;
  const ownedCells = body.voronoiCells.filter((c) => c.ownerFactionId === factionId);
  const key = makeNetworkCacheKey(body, factionId, faction, ownedCells);
  const cacheId = `${body.id}|${factionId}`;
  const cached = networkCache.get(cacheId);

  const buildFresh = (): PlanetLogisticsNetwork => {
    const n = ownedCells.length;
    const uf = new UnionFind(n);
    const idxById = new Map<string, number>();
    const idxBySite = new Map<number, number>();
    for (let i = 0; i < n; i++) {
      idxById.set(ownedCells[i].id, i);
      idxBySite.set(ownedCells[i].siteIndex, i);
    }

    for (let i = 0; i < n; i++) {
      const a = ownedCells[i];
      // Explicit macro road links
      for (const linkedId of a.roadLinkedNeighborIds ?? []) {
        const j = idxById.get(linkedId);
        if (j !== undefined && j > i) uf.union(i, j);
      }
      // Voronoi neighbors
      for (const nSite of a.neighbors) {
        const j = idxBySite.get(nSite);
        if (j === undefined || j <= i) continue;
        const b = ownedCells[j];
        const earthContiguous =
          body.isHomeworld && !a.isIce && !b.isIce && !a.isOcean && !b.isOcean && a.landmassId === b.landmassId;
        const simRoadBridge = cellRoadCrossesIntoNeighbor(a, b) || cellRoadCrossesIntoNeighbor(b, a);
        const macroLink =
          Boolean(a.roadLinkedNeighborIds?.includes(b.id)) ||
          Boolean(b.roadLinkedNeighborIds?.includes(a.id));
        if (earthContiguous || simRoadBridge || macroLink) {
          uf.union(i, j);
        }
      }
    }

    const groups = new Map<number, VoronoiCell[]>();
    for (let i = 0; i < n; i++) {
      const r = uf.find(i);
      const list = groups.get(r) ?? [];
      list.push(ownedCells[i]);
      groups.set(r, list);
    }

    const components: GroundNetworkComponent[] = [];
    const cellToComp = new Map<string, GroundNetworkComponent>();

    const hasBodyElevator = bodyHasActiveElevator(body, factionId);
    for (const cells of groups.values()) {
      let bestTier: 0 | 1 | 2 | 3 | 4 = 0;
      let primary = cells[0];
      let bestScore = -1;
      const totalStock = createZeroStockpile();

      for (const c of cells) {
        const info = getTileSpaceportTier(c, body, faction, state);
        if (info.tier > bestTier) bestTier = info.tier;
        const score =
          info.tier * 100 +
          (c.district === 'planetary_capital' ? 80 : c.district === 'urban_research' ? 20 : c.district ? 5 : 0);
        if (score > bestScore) {
          bestScore = score;
          primary = c;
        }
        const st = c.localStockpile;
        if (st) {
          for (const k of RESOURCE_KEYS) {
            totalStock[k] = round2(totalStock[k] + (st[k] ?? 0));
          }
        }
      }

      // A faction-controlled Equatorial Space Elevator (owned OR Sphere-led on Earth) upgrades
      // its port network to Tier 4 (~80% launch cost reduction, 800 cargo/mo, 150K pax/mo).
      if (hasBodyElevator && bestTier >= 1) {
        bestTier = 4;
      }

      const tierSpec = SPACEPORT_TIER_SPECS[bestTier];
      const comp: GroundNetworkComponent = {
        id: `net:${body.id}:${factionId}:${primary.id}`,
        bodyId: body.id,
        factionId,
        cellIds: cells.map((c) => c.id),
        primaryCellId: primary.id,
        spaceportTier: bestTier,
        cargoThroughputPerMo: tierSpec.cargoThroughputPerMo,
        passengerThroughputPerMo: tierSpec.passengerThroughputPerMo,
        launchOverheadMult: tierSpec.launchOverheadMult,
        isIsolated: cells.length === 1 && bestTier === 0,
        totalStockpile: totalStock,
      };
      components.push(comp);
      for (const c of cells) cellToComp.set(c.id, comp);
    }

    const net: PlanetLogisticsNetwork = { key, components, cellToComp };
    networkCache.set(cacheId, net);
    return net;
  };

  if (cached && cached.key === key) {
    // Refresh live stockpile sums cheaply without rebuilding the Union-Find graph
    const cellMap = new Map(ownedCells.map((c) => [c.id, c]));
    for (const comp of cached.components) {
      const sum = createZeroStockpile();
      for (const cid of comp.cellIds) {
        const st = cellMap.get(cid)?.localStockpile;
        if (!st) continue;
        for (const k of RESOURCE_KEYS) sum[k] = round2(sum[k] + (st[k] ?? 0));
      }
      comp.totalStockpile = sum;
    }
    return cached;
  }

  return buildFresh();
}

export function getHomeworldPrimaryDepotCell(
  state: GameState,
  factionId: string
): { body: WorldBody; cell: VoronoiCell } | null {
  const home = state.bodies.find((b) => b.id === state.homeworldId);
  if (!home) return null;
  const owned = home.voronoiCells.filter((c) => c.ownerFactionId === factionId);
  if (owned.length === 0) return null;
  const preferred =
    owned.find((c) => c.district === 'spaceport' || c.district === 'planetary_capital') ??
    owned.find((c) => c.district === 'landing_pad') ??
    owned[0];
  return { body: home, cell: preferred };
}

/**
 * Distributes each faction's initial `faction.resources` onto its starting homeworld
 * tiles so `sum(localStockpiles) === initial faction.resources` identically.
 */
export function seedInitialLocalStockpiles(state: GameState): void {
  for (const b of state.bodies) {
    b.orbitalStockpiles = b.orbitalStockpiles ?? {};
    for (const c of b.voronoiCells) {
      if (c.ownerFactionId && !c.localStockpile) {
        c.localStockpile = createZeroStockpile();
      }
    }
  }

  const home = state.bodies.find((b) => b.id === state.homeworldId);
  if (!home) return;

  for (const faction of state.factions) {
    const owned = home.voronoiCells.filter((c) => c.ownerFactionId === faction.id);
    if (owned.length === 0) {
      home.orbitalStockpiles = home.orbitalStockpiles ?? {};
      home.orbitalStockpiles[faction.id] = { ...faction.resources };
      continue;
    }
    const weights = owned.map((c) =>
      c.district === 'spaceport'
        ? 3.0
        : c.district === 'planetary_capital'
          ? 2.8
          : c.district === 'landing_pad'
            ? 1.8
            : c.district
              ? 1.2
              : 0.6
    );
    const totalW = weights.reduce((a, b) => a + b, 0) || 1;
    const allocated = createZeroStockpile();

    for (let i = 0; i < owned.length; i++) {
      const cell = owned[i];
      const st = createZeroStockpile();
      const frac = weights[i] / totalW;
      for (const k of RESOURCE_KEYS) {
        const amt = i === owned.length - 1 ? Math.max(0, faction.resources[k] - allocated[k]) : round2(faction.resources[k] * frac);
        st[k] = round2(amt);
        allocated[k] = round2(allocated[k] + st[k]);
      }
      cell.localStockpile = st;
    }
    home.logisticsGraphVersion = (home.logisticsGraphVersion ?? 0) + 1;
  }
  invalidatePlanetLogisticsCache();
}

/** Ensures legacy saves without `localStockpile` migrate cleanly into local depots. */
export function ensureLocalStockpilesInitialized(state: GameState): void {
  let anyStock = false;
  for (const b of state.bodies) {
    for (const c of b.voronoiCells) {
      if (c.localStockpile) {
        anyStock = true;
        break;
      }
    }
    if (b.orbitalStockpiles && Object.keys(b.orbitalStockpiles).length > 0) {
      anyStock = true;
    }
    if (anyStock) break;
  }
  if (!anyStock) {
    seedInitialLocalStockpiles(state);
    return;
  }
  for (const b of state.bodies) {
    for (const c of b.voronoiCells) {
      if (c.ownerFactionId && !c.localStockpile) c.localStockpile = createZeroStockpile();
    }
  }
}

/** Recomputes every faction's `faction.resources` as the exact read-only sum of local stockpiles. */
export function recomputeEmpireResourcesFromLocalStockpiles(state: GameState): void {
  for (const faction of state.factions) {
    const sum = createZeroStockpile();
    for (const b of state.bodies) {
      for (const c of b.voronoiCells) {
        if (c.ownerFactionId !== faction.id || !c.localStockpile) continue;
        for (const k of RESOURCE_KEYS) sum[k] += c.localStockpile[k] ?? 0;
      }
      const orb = b.orbitalStockpiles?.[faction.id];
      if (orb) {
        for (const k of RESOURCE_KEYS) sum[k] += orb[k] ?? 0;
      }
    }
    for (const k of RESOURCE_KEYS) {
      faction.resources[k] = round2(Math.max(0, sum[k]));
    }
  }
}

/**
 * Compatibility helper for unit tests that mutate `faction.resources[k]` directly:
 * routes any external delta strictly onto that faction's **homeworld** primary depot
 * (never teleporting resources to off-world colonies!).
 */
export function syncExternalFactionResourceDeltaToHomeworld(
  state: GameState,
  factionId: string
): void {
  const faction = state.factions.find((f) => f.id === factionId);
  if (!faction) return;
  const localSum = createZeroStockpile();
  for (const b of state.bodies) {
    for (const c of b.voronoiCells) {
      if (c.ownerFactionId !== factionId || !c.localStockpile) continue;
      for (const k of RESOURCE_KEYS) localSum[k] += c.localStockpile[k] ?? 0;
    }
    const orb = b.orbitalStockpiles?.[factionId];
    if (orb) {
      for (const k of RESOURCE_KEYS) localSum[k] += orb[k] ?? 0;
    }
  }
  const primary = getHomeworldPrimaryDepotCell(state, factionId);
  if (!primary) return;
  if (!primary.cell.localStockpile) primary.cell.localStockpile = createZeroStockpile();

  for (const k of RESOURCE_KEYS) {
    const diff = round2((faction.resources[k] ?? 0) - localSum[k]);
    if (Math.abs(diff) > 0.02) {
      primary.cell.localStockpile[k] = round2(Math.max(0, primary.cell.localStockpile[k] + diff));
    }
  }
}

export function getAvailableResourcesForTile(
  state: GameState,
  body: WorldBody,
  cell: VoronoiCell,
  factionId: string
): ResourceMap {
  const net = getOrBuildPlanetLogisticsNetwork(body, factionId, state);
  const comp = net.cellToComp.get(cell.id);
  const avail = comp ? { ...comp.totalStockpile } : { ...(cell.localStockpile ?? createZeroStockpile()) };
  const faction = state.factions.find((f) => f.id === factionId);
  if (faction) {
    // Money & population are electronic treasury / empire settler civic pools
    avail.money = Math.max(avail.money, faction.resources.money);
    avail.population = Math.max(avail.population, faction.resources.population);
  }
  return avail;
}

export function canAffordAtTile(
  state: GameState,
  body: WorldBody,
  cell: VoronoiCell,
  factionId: string,
  cost: Partial<ResourceMap>
): boolean {
  const avail = getAvailableResourcesForTile(state, body, cell, factionId);
  for (const k of RESOURCE_KEYS) {
    const req = cost[k] ?? 0;
    if (req > 0 && (avail[k] ?? 0) + 1e-6 < req) return false;
  }
  return true;
}

export function spendResourcesAtTile(
  state: GameState,
  body: WorldBody,
  cell: VoronoiCell,
  factionId: string,
  cost: Partial<ResourceMap>
): void {
  const net = getOrBuildPlanetLogisticsNetwork(body, factionId, state);
  const comp = net.cellToComp.get(cell.id);
  const memberCells = comp
    ? body.voronoiCells.filter((c) => comp.cellIds.includes(c.id))
    : [cell];
  if (!cell.localStockpile) cell.localStockpile = createZeroStockpile();

  for (const k of RESOURCE_KEYS) {
    let rem = cost[k] ?? 0;
    if (rem <= 0) continue;
    // Drain from target cell first, then connected road-network siblings
    const ordered = [cell, ...memberCells.filter((c) => c.id !== cell.id)];
    for (const c of ordered) {
      if (rem <= 1e-6) break;
      if (!c.localStockpile) continue;
      const take = Math.min(c.localStockpile[k] ?? 0, rem);
      if (take > 0) {
        c.localStockpile[k] = round2(Math.max(0, c.localStockpile[k] - take));
        rem -= take;
      }
    }
    // Civic money/population may draw remaining from empire treasury cells
    if (rem > 1e-6 && CIVIC_RESOURCE_KEYS.has(k)) {
      for (const b of state.bodies) {
        for (const c of b.voronoiCells) {
          if (rem <= 1e-6) break;
          if (c.ownerFactionId !== factionId || !c.localStockpile) continue;
          const take = Math.min(c.localStockpile[k] ?? 0, rem);
          if (take > 0) {
            c.localStockpile[k] = round2(Math.max(0, c.localStockpile[k] - take));
            rem -= take;
          }
        }
      }
    }
  }
  recomputeEmpireResourcesFromLocalStockpiles(state);
}

export function refundResourcesToTile(
  state: GameState,
  _body: WorldBody,
  cell: VoronoiCell,
  cost?: Partial<ResourceMap> | null
): void {
  if (!cost) return;
  if (!cell.localStockpile) cell.localStockpile = createZeroStockpile();
  for (const k of RESOURCE_KEYS) {
    const val = cost[k] ?? 0;
    if (val > 0) {
      cell.localStockpile[k] = round2((cell.localStockpile[k] ?? 0) + val);
    }
  }
  recomputeEmpireResourcesFromLocalStockpiles(state);
}

export function getAvailableResourcesForBodyOrbital(
  state: GameState,
  body: WorldBody,
  factionId: string
): ResourceMap {
  const avail = { ...(body.orbitalStockpiles?.[factionId] ?? createZeroStockpile()) };
  const net = getOrBuildPlanetLogisticsNetwork(body, factionId, state);
  for (const comp of net.components) {
    if (comp.spaceportTier <= 0) continue;
    for (const k of RESOURCE_KEYS) {
      avail[k] = round2(avail[k] + (comp.totalStockpile[k] ?? 0));
    }
  }
  const faction = state.factions.find((f) => f.id === factionId);
  if (faction) {
    avail.money = Math.max(avail.money, faction.resources.money);
    avail.population = Math.max(avail.population, faction.resources.population);
  }
  return avail;
}

export function spendResourcesAtBodyOrbital(
  state: GameState,
  body: WorldBody,
  factionId: string,
  cost: Partial<ResourceMap>
): void {
  body.orbitalStockpiles = body.orbitalStockpiles ?? {};
  const orb = body.orbitalStockpiles[factionId] ?? createZeroStockpile();
  body.orbitalStockpiles[factionId] = orb;

  const net = getOrBuildPlanetLogisticsNetwork(body, factionId, state);
  const portCellIds = new Set<string>();
  for (const comp of net.components) {
    if (comp.spaceportTier > 0) comp.cellIds.forEach((id) => portCellIds.add(id));
  }
  const portCells = body.voronoiCells.filter((c) => portCellIds.has(c.id));

  for (const k of RESOURCE_KEYS) {
    let rem = cost[k] ?? 0;
    if (rem <= 0) continue;
    const takeOrb = Math.min(orb[k] ?? 0, rem);
    if (takeOrb > 0) {
      orb[k] = round2(Math.max(0, orb[k] - takeOrb));
      rem -= takeOrb;
    }
    for (const c of portCells) {
      if (rem <= 1e-6) break;
      if (!c.localStockpile) continue;
      const take = Math.min(c.localStockpile[k] ?? 0, rem);
      if (take > 0) {
        c.localStockpile[k] = round2(Math.max(0, c.localStockpile[k] - take));
        rem -= take;
      }
    }
    if (rem > 1e-6 && CIVIC_RESOURCE_KEYS.has(k)) {
      for (const b of state.bodies) {
        for (const c of b.voronoiCells) {
          if (rem <= 1e-6) break;
          if (c.ownerFactionId !== factionId || !c.localStockpile) continue;
          const take = Math.min(c.localStockpile[k] ?? 0, rem);
          if (take > 0) {
            c.localStockpile[k] = round2(Math.max(0, c.localStockpile[k] - take));
            rem -= take;
          }
        }
      }
    }
  }
  recomputeEmpireResourcesFromLocalStockpiles(state);
}

/**
 * Automatically balances physical surpluses & deficits across every road-connected
 * `GroundNetworkComponent` (`cellIds.length >= 2`) with zero truck/train micro.
 */
export function balanceGroundNetworkStockpiles(
  body: WorldBody,
  factionId: string,
  state: GameState
): void {
  const net = getOrBuildPlanetLogisticsNetwork(body, factionId, state);
  const cellMap = new Map(body.voronoiCells.map((c) => [c.id, c]));

  for (const comp of net.components) {
    if (comp.cellIds.length < 2) continue;
    const members = comp.cellIds
      .map((id) => cellMap.get(id))
      .filter((c): c is VoronoiCell => Boolean(c));
    if (members.length < 2) continue;

    for (const m of members) {
      if (!m.localStockpile) m.localStockpile = createZeroStockpile();
    }

    for (const k of PHYSICAL_RESOURCE_KEYS) {
      let total = 0;
      for (const m of members) total += m.localStockpile![k] ?? 0;
      if (total <= 0.001) continue;
      const avg = round2(total / members.length);
      let assigned = 0;
      for (let i = 0; i < members.length; i++) {
        const val = i === members.length - 1 ? round2(Math.max(0, total - assigned)) : avg;
        members[i].localStockpile![k] = val;
        assigned = round2(assigned + val);
      }
    }
  }
}

/** Links two adjacent owned tiles on the same planet via a macro road (merging their ground networks). */
export function buildMacroRoadLink(
  state: GameState,
  factionId: string,
  bodyId: string,
  cellIdA: string,
  cellIdB: string
): GameState {
  const bIdx = state.bodies.findIndex((b) => b.id === bodyId);
  if (bIdx < 0) return state;
  const body = state.bodies[bIdx];
  const cellA = body.voronoiCells.find((c) => c.id === cellIdA);
  const cellB = body.voronoiCells.find((c) => c.id === cellIdB);
  if (!cellA || !cellB || cellA.ownerFactionId !== factionId || cellB.ownerFactionId !== factionId) {
    return state;
  }
  if (!cellA.neighbors.includes(cellB.siteIndex)) return state;
  if (cellA.roadLinkedNeighborIds?.includes(cellB.id)) return state;
  if (!canAffordAtTile(state, body, cellA, factionId, MACRO_ROAD_LINK_COST)) return state;

  const cloned: GameState = {
    ...state,
    bodies: state.bodies.map((b, i) =>
      i !== bIdx
        ? b
        : {
            ...b,
            logisticsGraphVersion: (b.logisticsGraphVersion ?? 0) + 1,
            voronoiCells: b.voronoiCells.map((c) => {
              if (c.id === cellIdA) {
                return {
                  ...c,
                  localStockpile: c.localStockpile ? { ...c.localStockpile } : createZeroStockpile(),
                  roadLinkedNeighborIds: Array.from(new Set([...(c.roadLinkedNeighborIds ?? []), cellIdB])),
                };
              }
              if (c.id === cellIdB) {
                return {
                  ...c,
                  localStockpile: c.localStockpile ? { ...c.localStockpile } : createZeroStockpile(),
                  roadLinkedNeighborIds: Array.from(new Set([...(c.roadLinkedNeighborIds ?? []), cellIdA])),
                };
              }
              return c.localStockpile ? { ...c, localStockpile: { ...c.localStockpile } } : c;
            }),
          }
    ),
    factions: state.factions.map((f) => ({ ...f, resources: { ...f.resources } })),
  };
  const nextBody = cloned.bodies[bIdx];
  const nextCellA = nextBody.voronoiCells.find((c) => c.id === cellIdA)!;
  spendResourcesAtTile(cloned, nextBody, nextCellA, factionId, MACRO_ROAD_LINK_COST);
  invalidatePlanetLogisticsCache(bodyId);
  return cloned;
}

export interface DepotStockpileRow {
  depotKey: string;
  bodyId: string;
  bodyName: string;
  label: string;
  amount: number;
  spaceportTier: 0 | 1 | 2 | 3 | 4;
  isOrbital: boolean;
  isIsolated: boolean;
}

/** Per-planet / per-colony local stockpile breakdown for the Top Bar tooltip. */
export function computeResourceStockpileByDepot(
  state: GameState,
  factionId: string,
  resourceKey: GameResourceKey
): DepotStockpileRow[] {
  const rows: DepotStockpileRow[] = [];
  for (const body of state.bodies) {
    const net = getOrBuildPlanetLogisticsNetwork(body, factionId, state);
    for (const comp of net.components) {
      const amt = round2(comp.totalStockpile[resourceKey] ?? 0);
      if (amt <= 0.005) continue;
      const primary = body.voronoiCells.find((c) => c.id === comp.primaryCellId);
      const label =
        comp.cellIds.length > 1
          ? `${primary?.name ?? body.name} Net (${comp.cellIds.length} tiles)`
          : (primary?.name ?? body.name);
      rows.push({
        depotKey: comp.id,
        bodyId: body.id,
        bodyName: body.name,
        label,
        amount: amt,
        spaceportTier: comp.spaceportTier,
        isOrbital: false,
        isIsolated: comp.isIsolated,
      });
    }
    const orbAmt = round2(body.orbitalStockpiles?.[factionId]?.[resourceKey] ?? 0);
    if (orbAmt > 0.005) {
      rows.push({
        depotKey: `orb:${body.id}:${factionId}`,
        bodyId: body.id,
        bodyName: body.name,
        label: `${body.name} Orbit`,
        amount: orbAmt,
        spaceportTier: 2,
        isOrbital: true,
        isIsolated: false,
      });
    }
  }
  rows.sort((a, b) => b.amount - a.amount);
  return rows;
}

export interface TradeDepotOption {
  id: string;
  ref: TradeDepotRef;
  bodyName: string;
  label: string;
  spaceportTier: 0 | 1 | 2 | 3 | 4;
  canTrade: boolean;
  isOrbital: boolean;
  cellCount: number;
  stockpile: ResourceMap;
}

export function listFactionTradeDepots(state: GameState, factionId: string): TradeDepotOption[] {
  const out: TradeDepotOption[] = [];
  for (const body of state.bodies) {
    const net = getOrBuildPlanetLogisticsNetwork(body, factionId, state);
    for (const comp of net.components) {
      const primary = body.voronoiCells.find((c) => c.id === comp.primaryCellId);
      const tierInfo = SPACEPORT_TIER_SPECS[comp.spaceportTier];
      out.push({
        id: `tile:${body.id}:${comp.primaryCellId}`,
        ref: { bodyId: body.id, cellId: comp.primaryCellId, kind: 'tile' },
        bodyName: body.name,
        label:
          comp.cellIds.length > 1
            ? `${body.name} · ${primary?.name ?? 'Net'} (${comp.cellIds.length} tiles, ${tierInfo.shortLabel})`
            : `${body.name} · ${primary?.name ?? 'Colony'} (${tierInfo.shortLabel})`,
        spaceportTier: comp.spaceportTier,
        canTrade: comp.spaceportTier >= 1,
        isOrbital: false,
        cellCount: comp.cellIds.length,
        stockpile: { ...comp.totalStockpile },
      });
    }
    const hasOrbital =
      body.orbitalZone.slots.some((s) => s.ownerFactionId === factionId && s.module) ||
      body.aerostatSlots.some((s) => s.ownerFactionId === factionId && s.module) ||
      Boolean(body.orbitalStockpiles?.[factionId]);
    if (hasOrbital) {
      out.push({
        id: `orb:${body.id}`,
        ref: { bodyId: body.id, cellId: null, kind: 'orbital' },
        bodyName: body.name,
        label: `${body.name} · Orbital Depot`,
        spaceportTier: 2,
        canTrade: true,
        isOrbital: true,
        cellCount: 0,
        stockpile: { ...(body.orbitalStockpiles?.[factionId] ?? createZeroStockpile()) },
      });
    }
  }
  return out;
}

export function getDepotStockpileMap(
  state: GameState,
  factionId: string,
  ref: TradeDepotRef
): ResourceMap | null {
  const body = state.bodies.find((b) => b.id === ref.bodyId);
  if (!body) return null;
  if (ref.kind === 'orbital' || !ref.cellId) {
    body.orbitalStockpiles = body.orbitalStockpiles ?? {};
    if (!body.orbitalStockpiles[factionId]) body.orbitalStockpiles[factionId] = createZeroStockpile();
    return body.orbitalStockpiles[factionId];
  }
  const net = getOrBuildPlanetLogisticsNetwork(body, factionId, state);
  const comp = net.cellToComp.get(ref.cellId);
  return comp ? { ...comp.totalStockpile } : null;
}

export function depositResourcesToDepot(
  state: GameState,
  factionId: string,
  ref: TradeDepotRef,
  cargo: Partial<ResourceMap>
): void {
  const body = state.bodies.find((b) => b.id === ref.bodyId);
  if (!body) return;
  if (ref.kind === 'orbital' || !ref.cellId) {
    body.orbitalStockpiles = body.orbitalStockpiles ?? {};
    const orb = body.orbitalStockpiles[factionId] ?? createZeroStockpile();
    body.orbitalStockpiles[factionId] = orb;
    for (const k of RESOURCE_KEYS) {
      const v = cargo[k] ?? 0;
      if (v > 0) orb[k] = round2((orb[k] ?? 0) + v);
    }
    return;
  }
  const cell = body.voronoiCells.find((c) => c.id === ref.cellId);
  if (!cell) return;
  if (!cell.localStockpile) cell.localStockpile = createZeroStockpile();
  for (const k of RESOURCE_KEYS) {
    const v = cargo[k] ?? 0;
    if (v > 0) cell.localStockpile[k] = round2((cell.localStockpile[k] ?? 0) + v);
  }
}

export function withdrawResourcesFromDepot(
  state: GameState,
  factionId: string,
  ref: TradeDepotRef,
  requested: Partial<ResourceMap>
): Partial<ResourceMap> {
  const body = state.bodies.find((b) => b.id === ref.bodyId);
  if (!body) return {};
  const withdrawn: Partial<ResourceMap> = {};
  if (ref.kind === 'orbital' || !ref.cellId) {
    const orb = body.orbitalStockpiles?.[factionId];
    if (!orb) return {};
    for (const k of RESOURCE_KEYS) {
      const req = requested[k] ?? 0;
      if (req <= 0) continue;
      const take = Math.min(orb[k] ?? 0, req);
      if (take > 0) {
        orb[k] = round2(Math.max(0, orb[k] - take));
        withdrawn[k] = round2(take);
      }
    }
    return withdrawn;
  }
  const net = getOrBuildPlanetLogisticsNetwork(body, factionId, state);
  const comp = net.cellToComp.get(ref.cellId);
  const targetCell = body.voronoiCells.find((c) => c.id === ref.cellId);
  const siblingCells = comp
    ? body.voronoiCells.filter((c) => comp.cellIds.includes(c.id) && c.id !== ref.cellId)
    : [];
  const cells = targetCell ? [targetCell, ...siblingCells] : siblingCells;
  for (const k of RESOURCE_KEYS) {
    let rem = requested[k] ?? 0;
    if (rem <= 0) continue;
    let got = 0;
    for (const c of cells) {
      if (rem <= 1e-6) break;
      if (!c.localStockpile) continue;
      const take = Math.min(c.localStockpile[k] ?? 0, rem);
      if (take > 0) {
        c.localStockpile[k] = round2(Math.max(0, c.localStockpile[k] - take));
        rem -= take;
        got += take;
      }
    }
    if (got > 0) withdrawn[k] = round2(got);
  }
  return withdrawn;
}

/** True when `factionId` operates at least one active orbital station module around `body`. */
export function hasOrbitalStation(
  body: Pick<WorldBody, 'orbitalZone'>,
  factionId: string
): boolean {
  return body.orbitalZone.slots.some(
    (s) => s.ownerFactionId === factionId && s.module !== null
  );
}

export interface VirtualShuttleLinkInfo {
  hasOrbitalStation: boolean;
  linkedComponents: GroundNetworkComponent[];
  totalThroughputPerMo: number;
  canAcceptHeavyFreighters: boolean;
}

/**
 * Returns the automatic virtual surface-to-orbit shuttle link created whenever a
 * faction has an Orbital Station around `body` and one or more surface tiles with a
 * T1 Landing Pad or higher Spaceport (zero manual shuttles required).
 */
export function getBodyVirtualShuttleLink(
  body: WorldBody,
  factionId: string,
  state?: GameState
): VirtualShuttleLinkInfo {
  const station = hasOrbitalStation(body, factionId);
  const net = getOrBuildPlanetLogisticsNetwork(body, factionId, state);
  const linkedComponents = net.components.filter((c) => c.spaceportTier >= 1);
  const totalThroughputPerMo = linkedComponents.reduce((s, c) => s + c.cargoThroughputPerMo, 0);
  return {
    hasOrbitalStation: station,
    linkedComponents,
    totalThroughputPerMo,
    canAcceptHeavyFreighters: station && linkedComponents.length > 0,
  };
}

const ORBITAL_REFUEL_RESERVE_TARGET: Partial<ResourceMap> = {
  gas: 35,
  oxygen: 35,
  organics: 20,
  energy: 35,
};

/**
 * Two-stage virtual surface-to-orbit shuttle sync (tick/event-driven, zero per-frame loops):
 * - Downward Orbit -> Surface: drops incoming orbital goods down to pad/spaceport-connected
 *   surface tiles, capped by pad throughput and paying minor de-orbit energy overhead.
 * - Upward Surface -> Orbit: lifts outgoing trade-route cargo & orbital refueling reserves
 *   up to the Orbital Station stockpile, capped by pad throughput and paying the planet's
 *   gravity-well launch fuel + energy cost.
 */
export function syncVirtualOrbitalShuttleTransfers(
  state: GameState,
  elapsedDays: number
): number {
  if (elapsedDays <= 0) return 0;
  const monthFrac = Math.min(1.5, Math.max(0.02, elapsedDays / DAYS_PER_MONTH));
  let totalMoved = 0;

  for (const faction of state.factions) {
    const routes = (state.tradeRoutes ?? []).filter(
      (r) => r.factionId === faction.id && r.enabled
    );

    for (const body of state.bodies) {
      if (!hasOrbitalStation(body, faction.id)) continue;
      const net = getOrBuildPlanetLogisticsNetwork(body, faction.id, state);
      const padComps = net.components.filter((c) => c.spaceportTier >= 1);
      if (padComps.length === 0) continue;

      body.orbitalStockpiles = body.orbitalStockpiles ?? {};
      const orb = body.orbitalStockpiles[faction.id] ?? createZeroStockpile();
      body.orbitalStockpiles[faction.id] = orb;

      const gravityG = Math.max(0.02, body.gravityG ?? 1.0);
      const incomingResTargets = new Map<string, number>();
      const outgoingResDemands = new Map<GameResourceKey, { reserve: number; desired: number }>();

      for (const r of routes) {
        if (r.destination.bodyId === body.id && r.destination.kind === 'tile' && r.destination.cellId) {
          for (const rk of r.resources) {
            incomingResTargets.set(
              `${r.destination.cellId}:${rk}`,
              Math.max(incomingResTargets.get(`${r.destination.cellId}:${rk}`) ?? 0, r.destinationTarget)
            );
          }
        }
        if (r.origin.bodyId === body.id && r.origin.kind === 'tile') {
          for (const rk of r.resources) {
            const prev = outgoingResDemands.get(rk);
            outgoingResDemands.set(rk, {
              reserve: prev ? Math.min(prev.reserve, r.originReserve) : r.originReserve,
              desired: Math.max(prev?.desired ?? 0, r.destinationTarget),
            });
          }
        }
      }

      for (const comp of padComps) {
        const primaryCell = body.voronoiCells.find((c) => c.id === comp.primaryCellId);
        if (!primaryCell) continue;
        if (!primaryCell.localStockpile) primaryCell.localStockpile = createZeroStockpile();

        let remDropCap = round2(comp.cargoThroughputPerMo * monthFrac);
        let remLiftCap = round2(comp.cargoThroughputPerMo * monthFrac);
        const memberCells = body.voronoiCells.filter((c) => comp.cellIds.includes(c.id));

        // Stage 2a: Downward Orbit -> Surface drop
        for (const rk of PHYSICAL_RESOURCE_KEYS) {
          if (remDropCap <= 0.1) break;
          if (rk === 'energy') continue;
          const orbAvail = orb[rk] ?? 0;
          if (orbAvail <= 0.1) continue;
          const targetAmt =
            incomingResTargets.get(`${primaryCell.id}:${rk}`) ??
            memberCells.reduce((m, c) => Math.max(m, incomingResTargets.get(`${c.id}:${rk}`) ?? 0), 0);
          const surfaceAmt = comp.totalStockpile[rk] ?? 0;
          const isStrategicImport =
            body.isHomeworld &&
            (rk === 'lanthanides' || rk === 'actinides' || rk === 'nobleGases');
          const wantDrop =
            targetAmt > 0
              ? Math.max(0, targetAmt - surfaceAmt)
              : isStrategicImport && surfaceAmt < 60
                ? Math.min(orbAvail, 60 - surfaceAmt)
                : orbAvail > 25
                  ? orbAvail - 25
                  : 0;
          if (wantDrop <= 0.1) continue;

          let qty = round2(Math.min(orbAvail, wantDrop, remDropCap));
          const energyPerUnit = 0.04 * gravityG;
          const availEnergy = (orb.energy ?? 0) + (primaryCell.localStockpile.energy ?? 0);
          if (energyPerUnit > 0 && availEnergy < qty * energyPerUnit) {
            qty = round2(availEnergy / energyPerUnit);
          }
          if (qty <= 0.1) continue;

          const eCost = round2(qty * energyPerUnit);
          const takeOrbE = Math.min(orb.energy ?? 0, eCost);
          orb.energy = round2(Math.max(0, (orb.energy ?? 0) - takeOrbE));
          if (eCost - takeOrbE > 0) {
            primaryCell.localStockpile.energy = round2(
              Math.max(0, (primaryCell.localStockpile.energy ?? 0) - (eCost - takeOrbE))
            );
          }
          orb[rk] = round2(Math.max(0, orb[rk] - qty));
          primaryCell.localStockpile[rk] = round2((primaryCell.localStockpile[rk] ?? 0) + qty);
          remDropCap = round2(remDropCap - qty);
          totalMoved += qty;
        }

        // Stage 2b: Upward Surface -> Orbit lift (pays gravity-well launch energy + propellant!)
        // Lift essential orbital refueling reserves first, then outgoing trade-route cargo
        // (balanced so a single bulk cargo resource never starves orbital fuel reserves).
        const liftKeys = Array.from(
          new Set<GameResourceKey>([
            ...(Object.keys(ORBITAL_REFUEL_RESERVE_TARGET) as GameResourceKey[]),
            ...outgoingResDemands.keys(),
          ])
        );
        const overhead = Number.isFinite(comp.launchOverheadMult) ? comp.launchOverheadMult : 1.0;
        const launchEPerUnit = (0.12 + 0.25 * gravityG) * overhead;
        const launchPropPerUnit = 0.14 * Math.pow(gravityG, 1.35) * overhead;

        for (const rk of liftKeys) {
          if (remLiftCap <= 0.1) break;
          const demand = outgoingResDemands.get(rk);
          const refuelTarget = ORBITAL_REFUEL_RESERVE_TARGET[rk] ?? 0;
          const desiredOrb = demand ? Math.max(demand.desired, refuelTarget) : Math.min(18, refuelTarget);
          const orbNeed = Math.max(0, desiredOrb - (orb[rk] ?? 0));
          if (orbNeed <= 0.1) continue;

          const reserve = demand ? demand.reserve : 12;
          let netSurfaceAvail = 0;
          for (const mc of memberCells) netSurfaceAvail += mc.localStockpile?.[rk] ?? 0;
          const surplus = Math.max(0, netSurfaceAvail - reserve);
          if (surplus <= 0.1) continue;

          let qty = round2(Math.min(orbNeed, surplus, remLiftCap / Math.max(0.05, getResourceCargoMassT(rk))));

          // Enforce gravity-well launch energy & propellant cost (prefer gas, fallback water/organics)
          if (launchEPerUnit > 0) {
            const availE = memberCells.reduce((s, c) => s + (c.localStockpile?.energy ?? 0), 0) + (orb.energy ?? 0);
            if (rk !== 'energy' && availE < qty * launchEPerUnit) {
              qty = round2(availE / launchEPerUnit);
            }
          }
          if (launchPropPerUnit > 0 && qty > 0.1) {
            const propPool =
              memberCells.reduce((s, c) => s + (c.localStockpile?.gas ?? 0) + (c.localStockpile?.water ?? 0), 0) +
              (orb.gas ?? 0);
            if (rk !== 'gas' && rk !== 'water' && propPool < qty * launchPropPerUnit) {
              qty = round2(propPool / launchPropPerUnit);
            }
          }
          if (qty <= 0.1) continue;

          // Deduct cargo from surface tiles
          let remCargo = qty;
          for (const mc of [primaryCell, ...memberCells.filter((c) => c.id !== primaryCell.id)]) {
            if (remCargo <= 1e-6) break;
            if (!mc.localStockpile) continue;
            const take = Math.min(mc.localStockpile[rk] ?? 0, remCargo);
            if (take > 0) {
              mc.localStockpile[rk] = round2(Math.max(0, mc.localStockpile[rk] - take));
              remCargo -= take;
            }
          }
          const lifted = round2(qty - remCargo);
          if (lifted <= 0.1) continue;

          // Pay launch energy overhead
          if (rk !== 'energy' && launchEPerUnit > 0) {
            let remE = round2(lifted * launchEPerUnit);
            for (const mc of memberCells) {
              if (remE <= 1e-6 || !mc.localStockpile) break;
              const t = Math.min(mc.localStockpile.energy ?? 0, remE);
              mc.localStockpile.energy = round2(Math.max(0, mc.localStockpile.energy - t));
              remE -= t;
            }
            if (remE > 1e-6) orb.energy = round2(Math.max(0, (orb.energy ?? 0) - remE));
          }
          // Pay launch propellant overhead
          if (rk !== 'gas' && rk !== 'water' && launchPropPerUnit > 0) {
            let remP = round2(lifted * launchPropPerUnit);
            for (const mc of memberCells) {
              if (remP <= 1e-6 || !mc.localStockpile) break;
              const tG = Math.min(mc.localStockpile.gas ?? 0, remP);
              mc.localStockpile.gas = round2(Math.max(0, mc.localStockpile.gas - tG));
              remP -= tG;
            }
            if (remP > 1e-6) {
              const tOG = Math.min(orb.gas ?? 0, remP);
              orb.gas = round2(Math.max(0, (orb.gas ?? 0) - tOG));
              remP -= tOG;
            }
            for (const mc of memberCells) {
              if (remP <= 1e-6 || !mc.localStockpile) break;
              const tW = Math.min(mc.localStockpile.water ?? 0, remP);
              mc.localStockpile.water = round2(Math.max(0, mc.localStockpile.water - tW));
              remP -= tW;
            }
          }

          orb[rk] = round2((orb[rk] ?? 0) + lifted);
          remLiftCap = round2(Math.max(0, remLiftCap - lifted * getResourceCargoMassT(rk)));
          totalMoved += lifted;
        }
      }
    }
  }
  return round2(totalMoved);
}

/**
 * Exact physical stockpile sitting on a single planetary body (`bodyId`),
 * summing all owned Voronoi tiles' `localStockpile` plus `orbitalStockpiles[factionId]`.
 * Zero global-pool bleed: unsupplied off-world colonies strictly report `0`.
 */
export function computeBodyLocalStockpile(
  state: GameState,
  factionId: string,
  bodyId: string
): ResourceMap {
  const sum = createZeroStockpile();
  const body = state.bodies.find((b) => b.id === bodyId);
  if (!body) return sum;
  for (const c of body.voronoiCells) {
    if (c.ownerFactionId !== factionId || !c.localStockpile) continue;
    for (const k of RESOURCE_KEYS) {
      sum[k] = round2(sum[k] + (c.localStockpile[k] ?? 0));
    }
  }
  const orb = body.orbitalStockpiles?.[factionId];
  if (orb) {
    for (const k of RESOURCE_KEYS) {
      sum[k] = round2(sum[k] + (orb[k] ?? 0));
    }
  }
  return sum;
}
