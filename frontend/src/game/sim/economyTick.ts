/**
 * Zook Astro: Early Space Age — 3-Tier Input-Output Economy, Homeworld Depletion
 * & Static Shipping Tax Processor
 *
 * Pure headless module (zero DOM, zero React, zero Three.js).
 */

import { clamp } from '../../core/math/mathUtils';
import {
  AEROSTAT_MODULES,
  computeStaticShippingTax,
  DISTRICTS,
  ORBITAL_MODULES,
  RESEARCH_FIELDS,
  RESOURCE_KEYS,
} from './catalog';
import {
  computeColonyPopUpkeep,
  computeOffworldInvestmentBonus,
  computeOffworldResearchBonus,
  computeOffworldSpaceportExportDividend,
} from './colonyDemographics';
import { computeDomeMetrics } from './domeMechanics';
import { isFleetInTransit } from './fleetTransit';
import { DAYS_PER_MONTH } from '../../sim/propulsion';
import {
  balanceGroundNetworkStockpiles,
  createZeroStockpile,
  ensureLocalStockpilesInitialized,
  getHomeworldPrimaryDepotCell,
  getOrBuildPlanetLogisticsNetwork,
  hasOrbitalStation,
  recomputeEmpireResourcesFromLocalStockpiles,
  syncExternalFactionResourceDeltaToHomeworld,
  syncVirtualOrbitalShuttleTransfers,
} from './localLogistics';
import { computeTileAreaDistrictRollup, POWER_PLANT_BUILDING_SPECS } from './simCityEngine';
import { getDistrictUpgradeMultiplier } from './homeworldRules';
import { getFactionSphereBenefitFrac } from './sphereOfInfluence';
import { STATION_BAY_BY_ID } from './designerCatalog';
import { STATION_CORE_DEFS } from './stationHabitat';
import { buildPregeneratedCityPins } from './surfacePins';
import type {
  AerostatSlot,
  FactionState,
  GameResourceKey,
  GameState,
  OrbitalSlot,
  ResearchField,
  ResearchMap,
  ResourceMap,
  TickEvent,
  WorldBody,
} from './types';

export function emptyResearchMap(): ResearchMap {
  return {
    physics: 0,
    materials: 0,
    engineering: 0,
    mathematics: 0,
    biology: 0,
  };
}

function addStationPartial(dst: Partial<ResourceMap>, src: Partial<ResourceMap> | undefined): void {
  if (!src) return;
  for (const [kRaw, v] of Object.entries(src)) {
    if (typeof v === 'number' && v > 0) {
      const k = kRaw as GameResourceKey;
      dst[k] = round2((dst[k] ?? 0) + v);
    }
  }
}

function getStationSlotEconomy(
  slot: OrbitalSlot | AerostatSlot,
  kind: 'orbital' | 'aerostat'
): { label: string; inputs: Partial<ResourceMap>; outputs: Partial<ResourceMap>; research: Partial<ResearchMap> } {
  if (slot.bays && slot.bays.length > 0) {
    const core = STATION_CORE_DEFS[slot.chassis ?? (kind === 'aerostat' ? 'aerostat' : 'orbital')] ?? STATION_CORE_DEFS.orbital;
    const inputs: Partial<ResourceMap> = {};
    const outputs: Partial<ResourceMap> = {};
    const research: Partial<ResearchMap> = {};
    addStationPartial(inputs, core.baseUpkeep);
    for (const bayId of slot.bays) {
      const bay = STATION_BAY_BY_ID[bayId];
      if (!bay) continue;
      addStationPartial(inputs, bay.upkeep);
      addStationPartial(outputs, bay.outputs);
      for (const f of RESEARCH_FIELDS) {
        if (bay.research[f]) {
          research[f] = round2((research[f] ?? 0) + bay.research[f]!);
        }
      }
    }
    const pop = slot.population ?? 0;
    if (pop > 0) {
      const hab = slot.habitability ?? 0.5;
      const units = pop / 10_000;
      outputs.money = round2((outputs.money ?? 0) + units * hab * 1.4);
      inputs.food = round2((inputs.food ?? 0) + units * 0.45);
      inputs.water = round2((inputs.water ?? 0) + units * 0.25);
    }
    return {
      label: slot.designName || core.label,
      inputs,
      outputs,
      research,
    };
  }
  if (kind === 'aerostat' && slot.module) {
    const def = AEROSTAT_MODULES[slot.module as keyof typeof AEROSTAT_MODULES];
    return { label: def.label, inputs: def.inputs, outputs: def.outputs, research: def.research };
  }
  if (kind === 'orbital' && slot.module) {
    const def = ORBITAL_MODULES[slot.module as keyof typeof ORBITAL_MODULES];
    return { label: def.label, inputs: def.inputs, outputs: def.outputs, research: def.research };
  }
  return { label: 'Station', inputs: {}, outputs: {}, research: {} };
}

export function emptyResourceMap(): ResourceMap {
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

export function cloneResourceMap(src: ResourceMap): ResourceMap {
  return { ...src };
}

export function addResources(target: ResourceMap, delta: Partial<ResourceMap>, mult = 1): void {
  for (const key of RESOURCE_KEYS) {
    const val = delta[key];
    if (typeof val === 'number' && val !== 0) {
      target[key] += val * mult;
    }
  }
}

export function canAfford(pool: ResourceMap, cost: Partial<ResourceMap>): boolean {
  for (const key of RESOURCE_KEYS) {
    const req = cost[key] ?? 0;
    if (req > 0 && pool[key] + 1e-6 < req) return false;
  }
  return true;
}

export function spendResources(pool: ResourceMap, cost: Partial<ResourceMap>): void {
  for (const key of RESOURCE_KEYS) {
    const req = cost[key] ?? 0;
    if (req > 0) {
      pool[key] = Math.max(0, Math.round((pool[key] - req) * 100) / 100);
    }
  }
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

const STRATEGIC_SET: ReadonlySet<GameResourceKey> = new Set([
  'actinides',
  'lanthanides',
  'nobleGases',
]);

/**
 * Recomputes normalized orbital control shares across every body from active
 * orbital modules and stationed non-transiting ships.
 */
export function recalculateOrbitalControlShares(state: GameState): void {
  for (const body of state.bodies) {
    const weights: Record<string, number> = {};

    for (const slot of body.orbitalZone.slots) {
      if (slot.ownerFactionId && slot.module) {
        const w = ORBITAL_MODULES[slot.module].controlWeight;
        weights[slot.ownerFactionId] = (weights[slot.ownerFactionId] ?? 0) + w;
      }
    }

    for (const fleet of state.fleets) {
      if (fleet.bodyId !== null && fleet.bodyId === body.id && !isFleetInTransit(fleet) && fleet.hull > 0) {
        const shipWeight = fleet.isFtl ? 3.0 : Math.max(0.4, fleet.attack * 0.08 + 0.35);
        weights[fleet.factionId] = (weights[fleet.factionId] ?? 0) + shipWeight;
      }
    }

    const total = Object.values(weights).reduce((a, b) => a + b, 0);
    const shares: Record<string, number> = {};
    if (total > 0) {
      for (const [fId, w] of Object.entries(weights)) {
        shares[fId] = Math.round((w / total) * 1000) / 1000;
      }
    }
    body.orbitalZone.controlShares = shares;
  }
}

/**
 * Updates the Homeworld Depletion Curve.
 * Basic resources (food, ice/water, silicates, metals) NEVER deplete on Earth.
 * Only high-grade strategic reserves decline across Acts I -> II -> III.
 */
export function updateHomeworldDepletion(state: GameState, events: TickEvent[]): void {
  const year = state.startYear + state.month / 12;
  const d = state.homeworldDepletion;

  // Recycling floor improves with late-game techs.
  const anyRareEarthRecycle = state.factions.some((f) => f.unlockedTechs.includes('rare_earth_recycling'));
  const anyClosedLoop = state.factions.some((f) => f.unlockedTechs.includes('closed_loop_arcology'));
  const floorLan = 0.08 + (anyRareEarthRecycle ? 0.04 : 0) + (anyClosedLoop ? 0.06 : 0);
  const floorAct = 0.1 + (anyClosedLoop ? 0.06 : 0);
  const floorNob = 0.09 + (anyClosedLoop ? 0.06 : 0);

  // Act I (2000-2028): Lanthanides fall from ~1.00 -> ~0.12 (driving off-world imports cleanly)
  // Act II (2028-2070): Recycling-only floor; actinide & heavy noble pinches bite
  const tAct1 = clamp((year - 2000) / 28, 0, 1);
  const tAct2 = clamp((year - 2028) / 42, 0, 1);
  const extraPressure = clamp(d.cumulativeStrategicExtracted / 3200, 0, 0.30);

  const targetLan =
    year <= 2028
      ? 1.0 - tAct1 * 0.88 - extraPressure * 0.35
      : 0.12 - tAct2 * 0.04 - extraPressure * 0.12;
  const targetAct =
    year <= 2028
      ? 1.0 - tAct1 * 0.62 - extraPressure * 0.25
      : 0.38 - tAct2 * 0.28 - extraPressure * 0.12;
  const targetNob =
    year <= 2030
      ? 0.9 - clamp((year - 2000) / 30, 0, 1) * 0.3
      : 0.6 - clamp((year - 2030) / 45, 0, 1) * 0.5;

  d.lanthanideReserveFrac = round2(clamp(Math.min(d.lanthanideReserveFrac, Math.max(floorLan, targetLan)), floorLan, 1));
  d.actinideReserveFrac = round2(clamp(Math.min(d.actinideReserveFrac, Math.max(floorAct, targetAct)), floorAct, 1));
  d.nobleGasReserveFrac = round2(clamp(Math.min(d.nobleGasReserveFrac, Math.max(floorNob, targetNob)), floorNob, 1));

  if (d.lanthanideReserveFrac <= 0.16 && year >= 2035) {
    d.phaseLabel = year >= 2075 ? 'Closed-Loop Hub' : 'Recycling-Only Pinch';
  } else if (d.lanthanideReserveFrac <= 0.55) {
    d.phaseLabel = 'Strategic Drawdown';
  } else {
    d.phaseLabel = 'Abundant Baseline';
  }

  const checkMilestone = (key: string, cond: boolean, title: string, detail: string) => {
    if (cond && !d.milestonesTriggered.includes(key)) {
      d.milestonesTriggered.push(key);
      events.push({
        id: `ev-${state.month}-${key}`,
        kind: 'depletion',
        month: state.month,
        title,
        detail,
        bodyId: state.homeworldId,
      });
    }
  };

  checkMilestone(
    'lan-50',
    d.lanthanideReserveFrac <= 0.5,
    'Homeworld Lanthanides Below 50%',
    'Easy-access rare earths are thinning on Earth. Prioritize Moon and Mars outposts.'
  );
  checkMilestone(
    'lan-20',
    d.lanthanideReserveFrac <= 0.2,
    'Act I Rare-Earth Crunch',
    'Homeworld lanthanide reserves hit ~20%. Off-world supply chains are now essential.'
  );
  checkMilestone(
    'act-30',
    d.actinideReserveFrac <= 0.3,
    'Act II Actinide & Noble-Gas Pinch',
    'Earth has shifted to recycling-only strategic output. Expand to Belt mines and aerostats.'
  );
}

function getStrategicDepletionMult(state: GameState, body: WorldBody, key: GameResourceKey): number {
  if (!body.isHomeworld) return 1.0;
  if (key === 'lanthanides') return state.homeworldDepletion.lanthanideReserveFrac;
  if (key === 'actinides') return state.homeworldDepletion.actinideReserveFrac;
  if (key === 'nobleGases') return state.homeworldDepletion.nobleGasReserveFrac;
  return 1.0; // Basic resources never deplete on homeworld.
}

function applySecondaryConversion(
  pool: ResourceMap,
  flow: ResourceMap,
  inputs: Partial<ResourceMap>,
  outputs: Partial<ResourceMap>,
  outputBonusMult: number,
  body: WorldBody,
  state: GameState
): void {
  // Compute fulfillment ratio [0.25 .. 1.0] so shortfalls throttle rather than hard-stalling everything.
  let fulfill = 1.0;
  for (const [kRaw, needed] of Object.entries(inputs)) {
    const k = kRaw as GameResourceKey;
    if (!needed || needed <= 0) continue;
    const available = Math.max(0, pool[k] + Math.max(0, flow[k]));
    if (available < needed) {
      fulfill = Math.min(fulfill, available / needed);
    }
  }
  fulfill = clamp(fulfill, 0.2, 1.0);

  for (const [kRaw, needed] of Object.entries(inputs)) {
    const k = kRaw as GameResourceKey;
    if (!needed || needed <= 0) continue;
    flow[k] -= needed * fulfill;
  }

  for (const [kRaw, produced] of Object.entries(outputs)) {
    const k = kRaw as GameResourceKey;
    if (!produced || produced <= 0) continue;
    const depMult = getStrategicDepletionMult(state, body, k);
    const amount = produced * fulfill * outputBonusMult * depMult;
    flow[k] += amount;
    if (body.isHomeworld && STRATEGIC_SET.has(k)) {
      state.homeworldDepletion.cumulativeStrategicExtracted += amount;
    }
  }
}

export function runMonthlyEconomy(state: GameState): void {
  ensureLocalStockpilesInitialized(state);
  const homeBody = state.bodies.find((b) => b.id === state.homeworldId);
  const homeTier = homeBody?.orbitalTier ?? 'home';

  for (const faction of state.factions) {
    // Route any direct test mutation on `faction.resources` onto the homeworld primary depot only.
    syncExternalFactionResourceDeltaToHomeworld(state, faction.id);
    const flow = emptyResourceMap();
    const researchFlow = emptyResearchMap();
    let totalTaxWater = 0;
    let totalTaxEnergy = 0;

    const depositToPool = (target: ResourceMap, delta: ResourceMap) => {
      for (const key of RESOURCE_KEYS) {
        if (delta[key] !== 0) {
          target[key] = round2(Math.max(0, (target[key] ?? 0) + delta[key]));
          flow[key] += delta[key];
        }
      }
    };

    const traits = faction.traits ?? [];
    const alloyMult = faction.unlockedTechs.includes('advanced_alloys') ? 1.2 : 1.0;
    const nobleMult =
      (faction.unlockedTechs.includes('heavy_noble_distillation') ? 1.35 : 1.0) *
      (traits.includes('cryo_engineering') ? 1.15 : 1.0);
    const researchMult =
      (faction.unlockedTechs.includes('closed_loop_arcology') ? 1.25 : 1.0) *
      (faction.unlockedTechs.includes('machine_intelligence') ? 1.2 : 1.0) *
      (traits.includes('orbital_finance') ? 1.12 : 1.0);
    const physicsTechMult = faction.unlockedTechs.includes('orbital_optics') ? 1.15 : 1.0;
    const engineeringTechMult = faction.unlockedTechs.includes('zero_g_drydocks') ? 1.15 : 1.0;
    const mathTechMult = faction.unlockedTechs.includes('autonomous_logistics') ? 1.15 : 1.0;
    const biologyTechMult =
      (faction.unlockedTechs.includes('space_medicine') ? 1.15 : 1.0) *
      (faction.unlockedTechs.includes('rad_hardened_biospheres') ? 1.15 : 1.0);
    const hydroYieldMult =
      (faction.unlockedTechs.includes('hydroponic_cultivars') ? 1.2 : 1.0) *
      (faction.unlockedTechs.includes('rad_hardened_biospheres') ? 1.15 : 1.0);
    const extremophileMult = faction.unlockedTechs.includes('extremophile_bioreactors') ? 1.2 : 1.0;
    const isruTaxRelief =
      (faction.unlockedTechs.includes('lunar_isru') ? 0.85 : 1.0) *
      (faction.unlockedTechs.includes('autonomous_logistics') ? 0.85 : 1.0) *
      (traits.includes('launch_heritage') ? 0.85 : 1.0);
    const elecTraitMult = traits.includes('semiconductor_cluster') ? 1.12 : 1.0;
    const extractTraitMult = traits.includes('deep_crust_refining') ? 1.12 : 1.0;
    const agroTraitMult = traits.includes('closed_loop_agronomy') ? 1.15 : 1.0;
    const waterTraitMult = traits.includes('cryo_engineering') ? 1.15 : 1.0;
    const moneyTraitMult = traits.includes('orbital_finance') ? 1.18 : 1.0;

    // Baseline national civic trickle so empires never permanently soft-lock at 0
    const homePrimary = getHomeworldPrimaryDepotCell(state, faction.id);
    if (homePrimary) {
      if (!homePrimary.cell.localStockpile) homePrimary.cell.localStockpile = createZeroStockpile();
      homePrimary.cell.localStockpile.population = round2(homePrimary.cell.localStockpile.population + 1.5);
      homePrimary.cell.localStockpile.money = round2(homePrimary.cell.localStockpile.money + 3.0);
    } else if (homeBody) {
      homeBody.orbitalStockpiles = homeBody.orbitalStockpiles ?? {};
      const orb = homeBody.orbitalStockpiles[faction.id] ?? createZeroStockpile();
      orb.population = round2(orb.population + 1.5);
      orb.money = round2(orb.money + 3.0);
      homeBody.orbitalStockpiles[faction.id] = orb;
    }
    flow.population += 1.5;
    flow.money += 3.0;

    const addResearch = (r: Partial<ResearchMap>, mult = 1.0) => {
      if (r.physics) researchFlow.physics += r.physics * mult * physicsTechMult;
      if (r.materials) researchFlow.materials += r.materials * mult;
      if (r.engineering) researchFlow.engineering += r.engineering * mult * engineeringTechMult;
      if (r.mathematics) researchFlow.mathematics += r.mathematics * mult * mathTechMult;
      if (r.biology) researchFlow.biology += r.biology * mult * biologyTechMult;
    };

    const bodyHasPropellantDepot = new Set<string>();
    for (const b of state.bodies) {
      if (b.orbitalZone.slots.some((s) => s.ownerFactionId === faction.id && s.module === 'propellant_depot')) {
        bodyHasPropellantDepot.add(b.id);
      }
    }

    for (const body of state.bodies) {
      let factionFootprintOnBody = false;
      const bodyNet = getOrBuildPlanetLogisticsNetwork(body, faction.id, state);
      const cellFlowTotals = new Map<string, ResourceMap>();

      // 1. Grounded Voronoi cells — strictly draw/deposit within their connected local road network!
      for (const cell of body.voronoiCells) {
        // Sphere of Influence dividends on unaligned sovereign Earth tiles (Leader <= 50%, Runner-Up <= 25%)
        if (body.isHomeworld && cell.isUnalignedSovereign && !cell.ownerFactionId && cell.district) {
          const share = getFactionSphereBenefitFrac(cell, faction.id);
          if (share > 0 && homePrimary?.cell.localStockpile) {
            const sDef = DISTRICTS[cell.district];
            const sFlow = emptyResourceMap();
            for (const [kRaw, v] of Object.entries(sDef.outputs)) {
              const k = kRaw as GameResourceKey;
              if (typeof v === 'number' && v > 0) {
                sFlow[k] += v * share * getStrategicDepletionMult(state, body, k);
              }
            }
            depositToPool(homePrimary.cell.localStockpile, sFlow);
            addResearch(sDef.research, share * researchMult);
          }
          // Space Elevator tethered on a Sphere-led sovereign Earth tile
          if (cell.spaceElevatorFactionId === faction.id && homePrimary?.cell.localStockpile) {
            const eDef = DISTRICTS.space_elevator;
            applySecondaryConversion(homePrimary.cell.localStockpile, flow, eDef.inputs, eDef.outputs, 1.0, body, state);
            for (const k of RESOURCE_KEYS) {
              const inp = eDef.inputs[k] ?? 0;
              const outp = eDef.outputs[k] ?? 0;
              if (inp > 0 || outp > 0) {
                homePrimary.cell.localStockpile[k] = round2(
                  Math.max(0, (homePrimary.cell.localStockpile[k] ?? 0) + outp - inp)
                );
              }
            }
            addResearch(eDef.research, researchMult);
          }
          continue;
        }
        if (cell.ownerFactionId !== faction.id) continue;
        if (!cell.localStockpile) cell.localStockpile = createZeroStockpile();
        const comp = bodyNet.cellToComp.get(cell.id);
        const localPool = comp ? comp.totalStockpile : cell.localStockpile;
        const cFlow = emptyResourceMap();
        cellFlowTotals.set(cell.id, cFlow);

        if (cell.spaceElevatorFactionId === faction.id && cell.district !== 'space_elevator') {
          const eDef = DISTRICTS.space_elevator;
          applySecondaryConversion(localPool, cFlow, eDef.inputs, eDef.outputs, 1.0, body, state);
          addResearch(eDef.research, body.isHomeworld ? researchMult : 1.0);
        }

        const hasPins = Boolean(cell.surfacePins && cell.surfacePins.length > 0);
        if (!cell.district && !hasPins) {
          // Claimed but undeveloped territory provides modest settler/tax trickle
          cFlow.population += body.isHomeworld ? 0.3 : 0.15;
          cFlow.money += (body.isHomeworld ? 1.2 : 0.6) * moneyTraitMult;
          depositToPool(cell.localStockpile, cFlow);
          continue;
        }
        if (cell.district || hasPins) factionFootprintOnBody = true;

        const bonusMult = (res: GameResourceKey) => {
          let m = 1.0;
          if (cell.bonusResource === res) m *= cell.bonusMultiplier;
          if (res in body.depositRichness) {
            m *= 0.65 + (body.depositRichness[res as keyof typeof body.depositRichness] ?? 1.0) * 0.55;
          }
          if (res === 'alloys') m *= alloyMult;
          if (res === 'nobleGases') m *= nobleMult;
          if (res === 'electronics') m *= elecTraitMult;
          if (res === 'metals' || res === 'silicates') m *= extractTraitMult;
          if (res === 'food' || res === 'organics') m *= agroTraitMult;
          if (res === 'food' || res === 'oxygen') m *= hydroYieldMult;
          if (res === 'ammonia' || res === 'organics') m *= extremophileMult;
          if (res === 'water') m *= waterTraitMult;
          if (res === 'money') m *= moneyTraitMult;
          m *= computeOffworldInvestmentBonus(body, res);
          return m;
        };

        const offResBonus = computeOffworldResearchBonus(body);

        if (cell.district) {
          const def = DISTRICTS[cell.district];
          const upgMult = getDistrictUpgradeMultiplier(cell.districtUpgradeLevel);
          // Direct outputs modulated by tile bonus, deposit richness & in-place upgrade tier
          const scaledOutputs: Partial<ResourceMap> = {};
          for (const [kRaw, v] of Object.entries(def.outputs)) {
            const k = kRaw as GameResourceKey;
            if (typeof v === 'number') scaledOutputs[k] = v * bonusMult(k) * upgMult;
          }

          applySecondaryConversion(localPool, cFlow, def.inputs, scaledOutputs, 1.0, body, state);
          addResearch(def.research, (body.isHomeworld ? researchMult : 1.0) * offResBonus * upgMult);
        } else {
          // Claimed tile with SimCity zones/buildings still grants baseline territory trickle
          cFlow.population += body.isHomeworld ? 0.3 : 0.15;
          cFlow.money += (body.isHomeworld ? 1.2 : 0.6) * moneyTraitMult;
        }

        // Off-world elevated per-population colony life-support upkeep
        if (!body.isHomeworld && cell.population && cell.population > 0) {
          const popUpkeep = computeColonyPopUpkeep(cell, body, cell.population);
          for (const [kRaw, v] of Object.entries(popUpkeep)) {
            const k = kRaw as GameResourceKey;
            if (typeof v === 'number' && v > 0) cFlow[k] -= v;
          }
        }

        // Off-world low-gravity Spaceport Export Dividend
        if (!body.isHomeworld && cell.district === 'spaceport') {
          cFlow.money += computeOffworldSpaceportExportDividend(body, 1);
        }

        // Apply SimCity area-measured zones & discrete buildings (1:1 economy sync)
        if (hasPins && cell.surfacePins) {
          const rollup = computeTileAreaDistrictRollup(
            cell,
            body,
            buildPregeneratedCityPins(body, cell, state.seed)
          );
          if (rollup.residentialAreaKm2 > 0) {
            const resScale = rollup.residentialAreaKm2 / 4.0;
            cFlow.population += 0.35 * resScale;
            cFlow.money += 1.4 * resScale * moneyTraitMult;
          }
          if (rollup.industrialAreaKm2 > 0 || rollup.industrialUpkeepAreaKm2 > 0) {
            const indOutScale = rollup.industrialAreaKm2 / 4.0;
            const indInScale = Math.max(rollup.industrialUpkeepAreaKm2, rollup.industrialAreaKm2) / 4.0;
            const indOut: Partial<ResourceMap> =
              indOutScale > 0
                ? {
                    alloys: 2.2 * bonusMult('alloys') * indOutScale,
                    polymers: 1.8 * bonusMult('polymers') * indOutScale,
                    money: 3.0 * bonusMult('money') * indOutScale,
                  }
                : {};
            const indIn: Partial<ResourceMap> = {
              metals: 2.0 * indInScale,
              organics: 1.0 * indInScale,
              energy: 1.5 * indInScale,
            };
            applySecondaryConversion(localPool, cFlow, indIn, indOut, 1.0, body, state);
            if (indOutScale > 0) {
              addResearch(
                { materials: 0.8, engineering: 0.8 },
                (body.isHomeworld ? researchMult : 1.0) * offResBonus * indOutScale
              );
            }
          }
          for (const entry of Object.values(rollup.byDistrict)) {
            if (!entry || (entry.areaFactor <= 0 && entry.upkeepFactor <= 0)) continue;
            const dDef = DISTRICTS[entry.district];
            const dOut: Partial<ResourceMap> = {};
            if (entry.areaFactor > 0) {
              for (const [kRaw, v] of Object.entries(dDef.outputs)) {
                const k = kRaw as GameResourceKey;
                if (typeof v === 'number') dOut[k] = v * bonusMult(k) * entry.areaFactor;
              }
            }
            const inMult = Math.max(entry.upkeepFactor, entry.areaFactor);
            const dIn: Partial<ResourceMap> = {};
            for (const [kRaw, v] of Object.entries(dDef.inputs)) {
              const k = kRaw as GameResourceKey;
              if (typeof v === 'number') dIn[k] = v * inMult;
            }
            applySecondaryConversion(localPool, cFlow, dIn, dOut, 1.0, body, state);
            if (entry.areaFactor > 0) {
              addResearch(dDef.research, (body.isHomeworld ? researchMult : 1.0) * offResBonus * entry.areaFactor);
            }
          }
          const hubDistrictKeys = new Set([
            ...Object.keys(rollup.completedHubsByDistrict),
            ...Object.keys(rollup.upkeepHubsByDistrict),
          ]);
          for (const dKey of hubDistrictKeys) {
            const outCnt = rollup.completedHubsByDistrict[dKey as keyof typeof DISTRICTS] ?? 0;
            const inCnt = Math.max(
              rollup.upkeepHubsByDistrict[dKey as keyof typeof DISTRICTS] ?? 0,
              outCnt
            );
            if (outCnt <= 0 && inCnt <= 0) continue;
            const dDef = DISTRICTS[dKey as keyof typeof DISTRICTS];
            const dOut: Partial<ResourceMap> = {};
            if (outCnt > 0) {
              for (const [kRaw, v] of Object.entries(dDef.outputs)) {
                const k = kRaw as GameResourceKey;
                if (typeof v === 'number') dOut[k] = v * bonusMult(k) * outCnt;
              }
            }
            const dIn: Partial<ResourceMap> = {};
            for (const [kRaw, v] of Object.entries(dDef.inputs)) {
              const k = kRaw as GameResourceKey;
              if (typeof v === 'number') dIn[k] = v * inCnt;
            }
            applySecondaryConversion(localPool, cFlow, dIn, dOut, 1.0, body, state);
            if (outCnt > 0) {
              addResearch(dDef.research, (body.isHomeworld ? researchMult : 1.0) * offResBonus * outCnt);
              if (!body.isHomeworld && dKey === 'spaceport' && cell.district !== 'spaceport') {
                cFlow.money += computeOffworldSpaceportExportDividend(body, outCnt);
              }
            }
          }
          const standaloneKeys = new Set([
            ...Object.keys(rollup.completedStandaloneByKind),
            ...Object.keys(rollup.upkeepStandaloneByKind),
          ]);
          for (const kRaw of standaloneKeys) {
            const outCnt = rollup.completedStandaloneByKind[kRaw as keyof typeof POWER_PLANT_BUILDING_SPECS] ?? 0;
            const inCnt = Math.max(
              rollup.upkeepStandaloneByKind[kRaw as keyof typeof POWER_PLANT_BUILDING_SPECS] ?? 0,
              outCnt
            );
            if (outCnt <= 0 && inCnt <= 0) continue;
            const spec = POWER_PLANT_BUILDING_SPECS[kRaw as keyof typeof POWER_PLANT_BUILDING_SPECS];
            if (!spec) continue;
            const pOut: Partial<ResourceMap> = {};
            if (outCnt > 0) {
              for (const [ok, v] of Object.entries(spec.outputs)) {
                const k = ok as GameResourceKey;
                if (typeof v === 'number') pOut[k] = v * bonusMult(k) * outCnt;
              }
            }
            const pIn: Partial<ResourceMap> = {};
            for (const [ik, v] of Object.entries(spec.inputs)) {
              const k = ik as GameResourceKey;
              if (typeof v === 'number') pIn[k] = v * inCnt;
            }
            applySecondaryConversion(localPool, cFlow, pIn, pOut, 1.0, body, state);
            if (outCnt > 0) {
              addResearch(spec.research, (body.isHomeworld ? researchMult : 1.0) * outCnt);
            }
          }

          // Continuous Pressurized Dome upkeep (energy from habitability delta, oxygen from ppO₂ delta)
          if (!cell.bootstrapMonthsRemaining || cell.bootstrapMonthsRemaining <= 0) {
            const estR = Math.max(120_000, (body.radiusEarth || 1) * 637_100);
            for (const dp of cell.surfacePins) {
              if (dp.kind !== 'dome_core' || dp.isDraft || (dp.constructionDaysRemaining ?? 0) > 0) continue;
              const dm = computeDomeMetrics(dp, cell, body, state, estR);
              cFlow.energy -= dm.energyUpkeepPerMo;
              cFlow.oxygen -= dm.oxygenUpkeepPerMo;
            }
          }
        }
        depositToPool(cell.localStockpile, cFlow);
      }

      // Resolve orbital/aerostat stockpile target: active Orbital Station maintains its own
      // physical orbital depot; virtual shuttles bridge it with pad/spaceport surface tiles.
      const portComp = bodyNet.components
        .filter((cp) => cp.spaceportTier > 0)
        .sort((a, b) => b.spaceportTier - a.spaceportTier)[0];
      const portCell = portComp ? body.voronoiCells.find((c) => c.id === portComp.primaryCellId) : undefined;
      const useOrbitalPool = hasOrbitalStation(body, faction.id) || !portCell;
      let orbTargetPool: ResourceMap;
      if (useOrbitalPool) {
        body.orbitalStockpiles = body.orbitalStockpiles ?? {};
        if (!body.orbitalStockpiles[faction.id]) body.orbitalStockpiles[faction.id] = createZeroStockpile();
        orbTargetPool = body.orbitalStockpiles[faction.id];
      } else {
        if (!portCell.localStockpile) portCell.localStockpile = createZeroStockpile();
        orbTargetPool = portCell.localStockpile;
      }
      const orbFlow = emptyResourceMap();
      const orbAvailPool = useOrbitalPool ? orbTargetPool : (portComp ? portComp.totalStockpile : orbTargetPool);

      // 2. Aerostat floating habitats (~1 bar sweet spot)
      for (const slot of body.aerostatSlots) {
        if (slot.ownerFactionId !== faction.id || !slot.module) continue;
        factionFootprintOnBody = true;
        const econ = getStationSlotEconomy(slot, 'aerostat');
        const scaledOutputs: Partial<ResourceMap> = {};
        for (const [kRaw, v] of Object.entries(econ.outputs)) {
          const k = kRaw as GameResourceKey;
          if (typeof v === 'number') {
            scaledOutputs[k] = v * (k === 'nobleGases' ? nobleMult : 1.0);
          }
        }
        applySecondaryConversion(orbAvailPool, orbFlow, econ.inputs, scaledOutputs, 1.0, body, state);
        addResearch(econ.research, 1.0);
      }

      // 3. Orbital stations — resource output split proportionally by orbital control share!
      const controlShare = body.orbitalZone.controlShares[faction.id] ?? 0;
      const shareMult = controlShare > 0 ? clamp(0.35 + controlShare * 0.85, 0.35, 1.15) : 1.0;

      for (const slot of body.orbitalZone.slots) {
        if (slot.ownerFactionId !== faction.id || !slot.module) continue;
        factionFootprintOnBody = true;
        const econ = getStationSlotEconomy(slot, 'orbital');
        const scaledOutputs: Partial<ResourceMap> = {};
        for (const [kRaw, v] of Object.entries(econ.outputs)) {
          const k = kRaw as GameResourceKey;
          if (typeof v === 'number') {
            scaledOutputs[k] = v * shareMult * (k === 'nobleGases' ? nobleMult : 1.0);
          }
        }
        applySecondaryConversion(orbAvailPool, orbFlow, econ.inputs, scaledOutputs, 1.0, body, state);
        addResearch(econ.research, shareMult);
      }

      // 4. Static System Shipping Tax (off-world gravity well + distance zone)
      if (factionFootprintOnBody && !body.isHomeworld) {
        const tax = computeStaticShippingTax(body, homeTier, faction.unlockedTechs);
        const depotMult = bodyHasPropellantDepot.has(body.id) ? 0.65 : 1.0;
        const waterTax = round2(tax.water * depotMult * isruTaxRelief);
        const energyTax = round2(tax.energy * depotMult);
        orbFlow.water -= waterTax;
        orbFlow.energy -= energyTax;
        totalTaxWater += waterTax;
        totalTaxEnergy += energyTax;
      }

      depositToPool(orbTargetPool, orbFlow);
      // Automatically balance surpluses & deficits across road-connected tiles on this planet
      balanceGroundNetworkStockpiles(body, faction.id, state);
      void cellFlowTotals;
    }

    // 5. Active Fleet Fuel & Propellant Upkeep (deducted from docked depot or homeworld primary depot)
    for (const fl of state.fleets) {
      if (fl.factionId !== faction.id || fl.hull <= 0) continue;
      const design = fl.designId
        ? state.shipDesigns.find((d) => d.id === fl.designId)
        : undefined;
      const burnMap = design?.effectiveFuelBurn ?? design?.totalFuelConsumption;
      if (!burnMap) continue;
      const burnMult = isFleetInTransit(fl) ? 1.0 : 0.35;
      const fleetFlow = emptyResourceMap();
      for (const [kRaw, v] of Object.entries(burnMap)) {
        const k = kRaw as GameResourceKey;
        if (typeof v === 'number' && v > 0) {
          fleetFlow[k] -= v * burnMult;
        }
      }
      let targetPool: ResourceMap | null = null;
      if (fl.bodyId) {
        const dBody = state.bodies.find((b) => b.id === fl.bodyId);
        if (dBody) {
          const dNet = getOrBuildPlanetLogisticsNetwork(dBody, faction.id, state);
          const pComp = dNet.components.find((c) => c.spaceportTier > 0);
          const pCell = pComp ? dBody.voronoiCells.find((c) => c.id === pComp.primaryCellId) : undefined;
          targetPool = pCell?.localStockpile ?? dBody.orbitalStockpiles?.[faction.id] ?? null;
        }
      }
      if (!targetPool && homePrimary?.cell.localStockpile) {
        targetPool = homePrimary.cell.localStockpile;
      }
      if (targetPool) depositToPool(targetPool, fleetFlow);
    }

    // Round netFlow summary; actual stockpiles are strictly rolled up from local depots.
    for (const key of RESOURCE_KEYS) {
      flow[key] = round2(flow[key]);
    }

    faction.netFlow = flow;
    faction.shippingTaxLastMonth = {
      water: round2(totalTaxWater),
      energy: round2(totalTaxEnergy),
    };
    faction.researchPerMonth = {
      physics: round2(Math.max(1.5, researchFlow.physics)),
      materials: round2(Math.max(1.5, researchFlow.materials)),
      engineering: round2(Math.max(1.5, researchFlow.engineering)),
      mathematics: round2(Math.max(1.5, researchFlow.mathematics)),
      biology: round2(Math.max(1.5, researchFlow.biology)),
    };
    void RESEARCH_FIELDS;
  }

  // Automatic virtual surface-to-orbit shuttle transfers (Orbital Station <-> T1+ Pads)
  syncVirtualOrbitalShuttleTransfers(state, DAYS_PER_MONTH);
  // Enforce strict invariant: faction.resources === exact read-only sum of all local stockpiles
  recomputeEmpireResourcesFromLocalStockpiles(state);

  // Commercial buyout pressure ticks up slightly for factions holding large off-world strategic stockpiles
  const player = state.factions.find((f) => f.isPlayer);
  if (player) {
    const strategicTotal =
      player.resources.lanthanides + player.resources.nobleGases + player.resources.actinides;
    for (const rival of state.factions) {
      if (rival.id === player.id) continue;
      if (strategicTotal > 220) {
        player.buyoutPressure[rival.id] = round2(
          clamp((player.buyoutPressure[rival.id] ?? 0) + 0.6, 0, 100)
        );
      }
    }
  }
}

export interface ResourceFlowLineItem {
  source: string;
  amount: number;
  detail?: string;
}

export interface ResourceFlowBreakdown {
  totalIncome: number;
  totalExpense: number;
  net: number;
  incomes: ResourceFlowLineItem[];
  expenses: ResourceFlowLineItem[];
}

interface FlowBucket {
  source: string;
  amount: number;
  count: number;
  showCount: boolean;
}

function addToBucket(
  map: Map<string, FlowBucket>,
  bucketKey: string,
  source: string,
  amount: number,
  showCount: boolean,
  countInc = 1
): void {
  if (amount <= 1e-6) return;
  const existing = map.get(bucketKey);
  if (existing) {
    existing.amount += amount;
    existing.count += countInc;
  } else {
    map.set(bucketKey, { source, amount, count: countInc, showCount });
  }
}

function finalizeBuckets(map: Map<string, FlowBucket>): { items: ResourceFlowLineItem[]; total: number } {
  const items: ResourceFlowLineItem[] = [];
  for (const entry of map.values()) {
    const a = round2(entry.amount);
    if (a <= 0.004) continue;
    items.push({
      source: entry.source,
      amount: a,
      detail: entry.showCount ? `×${entry.count}` : undefined,
    });
  }
  items.sort((x, y) => y.amount - x.amount);
  const total = round2(items.reduce((s, r) => s + r.amount, 0));
  return { items, total };
}

/**
 * Pure read-only per-type monthly income & expense breakdown matching
 * `runMonthlyEconomy` identically, grouped strictly by tile/module type
 * (never individual city or tile names). Never mutates `state`.
 * When `scopeBodyId` is provided, only that body's local depots/tiles/stations/
 * docked fleets are included (plus National Baseline on the homeworld).
 */
export function computeResourceFlowBreakdown(
  state: GameState,
  factionId: string,
  scopeBodyId?: string
): Record<GameResourceKey, ResourceFlowBreakdown> {
  const result = {} as Record<GameResourceKey, ResourceFlowBreakdown>;
  const inMaps = {} as Record<GameResourceKey, Map<string, FlowBucket>>;
  const exMaps = {} as Record<GameResourceKey, Map<string, FlowBucket>>;
  for (const key of RESOURCE_KEYS) {
    result[key] = { totalIncome: 0, totalExpense: 0, net: 0, incomes: [], expenses: [] };
    inMaps[key] = new Map();
    exMaps[key] = new Map();
  }

  const faction = state.factions.find((f) => f.id === factionId);
  if (!faction) return result;

  const homeBody = state.bodies.find((b) => b.id === state.homeworldId);
  const homeTier = homeBody?.orbitalTier ?? 'home';
  const flow = emptyResourceMap();
  const includeHomeBaseline = !scopeBodyId || scopeBodyId === state.homeworldId;

  const traits = faction.traits ?? [];
  const alloyMult = faction.unlockedTechs.includes('advanced_alloys') ? 1.2 : 1.0;
  const nobleMult =
    (faction.unlockedTechs.includes('heavy_noble_distillation') ? 1.35 : 1.0) *
    (traits.includes('cryo_engineering') ? 1.15 : 1.0);
  const isruTaxRelief =
    (faction.unlockedTechs.includes('lunar_isru') ? 0.85 : 1.0) *
    (faction.unlockedTechs.includes('autonomous_logistics') ? 0.85 : 1.0) *
    (traits.includes('launch_heritage') ? 0.85 : 1.0);
  const hydroYieldMult =
    (faction.unlockedTechs.includes('hydroponic_cultivars') ? 1.2 : 1.0) *
    (faction.unlockedTechs.includes('rad_hardened_biospheres') ? 1.15 : 1.0);
  const extremophileMult = faction.unlockedTechs.includes('extremophile_bioreactors') ? 1.2 : 1.0;
  const elecTraitMult = traits.includes('semiconductor_cluster') ? 1.12 : 1.0;
  const extractTraitMult = traits.includes('deep_crust_refining') ? 1.12 : 1.0;
  const agroTraitMult = traits.includes('closed_loop_agronomy') ? 1.15 : 1.0;
  const waterTraitMult = traits.includes('cryo_engineering') ? 1.15 : 1.0;
  const moneyTraitMult = traits.includes('orbital_finance') ? 1.18 : 1.0;

  const pushIncome = (
    key: GameResourceKey,
    bucketKey: string,
    source: string,
    amount: number,
    showCount: boolean,
    countInc = 1
  ) => {
    if (amount <= 1e-6) return;
    addToBucket(inMaps[key], bucketKey, source, amount, showCount, countInc);
    flow[key] += amount;
  };
  const pushExpense = (
    key: GameResourceKey,
    bucketKey: string,
    source: string,
    amount: number,
    showCount: boolean,
    countInc = 1
  ) => {
    if (amount <= 1e-6) return;
    addToBucket(exMaps[key], bucketKey, source, amount, showCount, countInc);
    flow[key] -= amount;
  };

  const recordConversion = (
    bucketKey: string,
    source: string,
    inputs: Partial<ResourceMap>,
    outputs: Partial<ResourceMap>,
    body: WorldBody,
    localPool: ResourceMap
  ) => {
    let fulfill = 1.0;
    for (const [kRaw, needed] of Object.entries(inputs)) {
      const k = kRaw as GameResourceKey;
      if (!needed || needed <= 0) continue;
      const available = Math.max(0, (localPool[k] ?? 0) + Math.max(0, flow[k]));
      if (available < needed) {
        fulfill = Math.min(fulfill, available / needed);
      }
    }
    fulfill = clamp(fulfill, 0.2, 1.0);

    for (const [kRaw, needed] of Object.entries(inputs)) {
      const k = kRaw as GameResourceKey;
      if (!needed || needed <= 0) continue;
      pushExpense(k, bucketKey, source, needed * fulfill, true);
    }
    for (const [kRaw, produced] of Object.entries(outputs)) {
      const k = kRaw as GameResourceKey;
      if (!produced || produced <= 0) continue;
      const depMult = getStrategicDepletionMult(state, body, k);
      pushIncome(k, bucketKey, source, produced * fulfill * depMult, true);
    }
  };

  const pinLabelForKind = (kind: string): string => {
    switch (kind) {
      case 'fission_plant': return 'Nuclear Fission Plant';
      case 'fusion_plant': return 'Fusion Power Plant';
      case 'oxygen_plant': return 'Oxygen Generator';
      case 'floating_farm': return 'Floating Farm';
      case 'floating_residence': return 'Floating Residence';
      case 'floating_factory': return 'Floating Factory';
      case 'oil_rig': return 'Offshore Oil Rig';
      case 'tidal_platform': return 'Tidal Platform';
      default: return kind.replace(/_/g, ' ');
    }
  };

  // Baseline national civic trickle (homeworld only)
  if (includeHomeBaseline) {
    pushIncome('population', 'baseline', 'National Baseline', 1.5, false);
    pushIncome('money', 'baseline', 'National Baseline', 3.0, false);
  }

  const bodyHasPropellantDepot = new Set<string>();
  for (const b of state.bodies) {
    if (b.orbitalZone.slots.some((s) => s.ownerFactionId === faction.id && s.module === 'propellant_depot')) {
      bodyHasPropellantDepot.add(b.id);
    }
  }

  for (const body of state.bodies) {
    if (scopeBodyId && body.id !== scopeBodyId) continue;
    let factionFootprintOnBody = false;
    let emptyClaimCount = 0;
    const bodyNet = getOrBuildPlanetLogisticsNetwork(body, faction.id, state);

    for (const cell of body.voronoiCells) {
      if (body.isHomeworld && cell.isUnalignedSovereign && !cell.ownerFactionId && cell.district) {
        const share = getFactionSphereBenefitFrac(cell, faction.id);
        if (share > 0) {
          const sDef = DISTRICTS[cell.district];
          for (const [kRaw, v] of Object.entries(sDef.outputs)) {
            const k = kRaw as GameResourceKey;
            if (typeof v === 'number' && v > 0) {
              pushIncome(k, 'sphere_dividend', 'Sphere of Influence', v * share * getStrategicDepletionMult(state, body, k), true);
            }
          }
        }
        if (cell.spaceElevatorFactionId === faction.id) {
          const eDef = DISTRICTS.space_elevator;
          recordConversion('district:space_elevator', eDef.label, eDef.inputs, eDef.outputs, body, homeBody?.voronoiCells.find((c) => c.ownerFactionId === faction.id)?.localStockpile ?? createZeroStockpile());
        }
        continue;
      }
      if (cell.ownerFactionId !== faction.id) continue;
      const comp = bodyNet.cellToComp.get(cell.id);
      const localPool = comp ? comp.totalStockpile : (cell.localStockpile ?? createZeroStockpile());
      if (cell.spaceElevatorFactionId === faction.id && cell.district !== 'space_elevator') {
        const eDef = DISTRICTS.space_elevator;
        recordConversion('district:space_elevator', eDef.label, eDef.inputs, eDef.outputs, body, localPool);
      }

      if (!body.isHomeworld && cell.population && cell.population > 0) {
        const popUpkeep = computeColonyPopUpkeep(cell, body, cell.population);
        for (const [kRaw, v] of Object.entries(popUpkeep)) {
          const k = kRaw as GameResourceKey;
          if (typeof v === 'number' && v > 0) {
            pushExpense(k, 'colony_pop_upkeep', 'Colony Life Support', v, true);
          }
        }
      }

      const bonusMult = (res: GameResourceKey) => {
        let m = 1.0;
        if (cell.bonusResource === res) m *= cell.bonusMultiplier;
        if (res in body.depositRichness) {
          m *= 0.65 + (body.depositRichness[res as keyof typeof body.depositRichness] ?? 1.0) * 0.55;
        }
        if (res === 'alloys') m *= alloyMult;
        if (res === 'nobleGases') m *= nobleMult;
        if (res === 'electronics') m *= elecTraitMult;
        if (res === 'metals' || res === 'silicates') m *= extractTraitMult;
        if (res === 'food' || res === 'organics') m *= agroTraitMult;
        if (res === 'food' || res === 'oxygen') m *= hydroYieldMult;
        if (res === 'ammonia' || res === 'organics') m *= extremophileMult;
        if (res === 'water') m *= waterTraitMult;
        if (res === 'money') m *= moneyTraitMult;
        m *= computeOffworldInvestmentBonus(body, res);
        return m;
      };

      const hasPins = Boolean(cell.surfacePins && cell.surfacePins.length > 0);
      if (!cell.district && !hasPins) {
        emptyClaimCount++;
        continue;
      }
      factionFootprintOnBody = true;

      if (cell.district) {
        const def = DISTRICTS[cell.district];
        const upgMult = getDistrictUpgradeMultiplier(cell.districtUpgradeLevel);
        const scaledOutputs: Partial<ResourceMap> = {};
        for (const [kRaw, v] of Object.entries(def.outputs)) {
          const k = kRaw as GameResourceKey;
          if (typeof v === 'number') scaledOutputs[k] = v * bonusMult(k) * upgMult;
        }
        recordConversion(
          `district:${cell.district}`,
          def.label,
          def.inputs,
          scaledOutputs,
          body,
          localPool
        );
        if (!body.isHomeworld && cell.district === 'spaceport') {
          pushIncome(
            'money',
            'spaceport_export',
            'Spaceport Export Dividend',
            computeOffworldSpaceportExportDividend(body, 1),
            true
          );
        }
      }

      if (hasPins && cell.surfacePins) {
        const rollup = computeTileAreaDistrictRollup(
          cell,
          body,
          buildPregeneratedCityPins(body, cell, state.seed)
        );
        if (rollup.residentialAreaKm2 > 0) {
          const resScale = rollup.residentialAreaKm2 / 4.0;
          pushIncome('population', 'zone:res', 'Residential Zone', 0.35 * resScale, true);
          pushIncome('money', 'zone:res', 'Residential Zone', 1.4 * resScale * moneyTraitMult, true);
        }
        if (rollup.industrialAreaKm2 > 0 || rollup.industrialUpkeepAreaKm2 > 0) {
          const indOutScale = rollup.industrialAreaKm2 / 4.0;
          const indInScale = Math.max(rollup.industrialUpkeepAreaKm2, rollup.industrialAreaKm2) / 4.0;
          const indOut: Partial<ResourceMap> =
            indOutScale > 0
              ? {
                  alloys: 2.2 * bonusMult('alloys') * indOutScale,
                  polymers: 1.8 * bonusMult('polymers') * indOutScale,
                  money: 3.0 * bonusMult('money') * indOutScale,
                }
              : {};
          const indIn: Partial<ResourceMap> = {
            metals: 2.0 * indInScale,
            organics: 1.0 * indInScale,
            energy: 1.5 * indInScale,
          };
          recordConversion('zone:ind', 'Industrial Zone', indIn, indOut, body, localPool);
        }
        for (const entry of Object.values(rollup.byDistrict)) {
          if (!entry || (entry.areaFactor <= 0 && entry.upkeepFactor <= 0)) continue;
          const dDef = DISTRICTS[entry.district];
          const dOut: Partial<ResourceMap> = {};
          if (entry.areaFactor > 0) {
            for (const [kRaw, v] of Object.entries(dDef.outputs)) {
              const k = kRaw as GameResourceKey;
              if (typeof v === 'number') dOut[k] = v * bonusMult(k) * entry.areaFactor;
            }
          }
          const inMult = Math.max(entry.upkeepFactor, entry.areaFactor);
          const dIn: Partial<ResourceMap> = {};
          for (const [kRaw, v] of Object.entries(dDef.inputs)) {
            const k = kRaw as GameResourceKey;
            if (typeof v === 'number') dIn[k] = v * inMult;
          }
          recordConversion(`zone:${entry.district}`, `${dDef.label} (Zone)`, dIn, dOut, body, localPool);
        }
        const hubDistrictKeys = new Set([
          ...Object.keys(rollup.completedHubsByDistrict),
          ...Object.keys(rollup.upkeepHubsByDistrict),
        ]);
        for (const dKey of hubDistrictKeys) {
          const outCnt = rollup.completedHubsByDistrict[dKey as keyof typeof DISTRICTS] ?? 0;
          const inCnt = Math.max(rollup.upkeepHubsByDistrict[dKey as keyof typeof DISTRICTS] ?? 0, outCnt);
          if (outCnt <= 0 && inCnt <= 0) continue;
          const dDef = DISTRICTS[dKey as keyof typeof DISTRICTS];
          const dOut: Partial<ResourceMap> = {};
          if (outCnt > 0) {
            for (const [kRaw, v] of Object.entries(dDef.outputs)) {
              const k = kRaw as GameResourceKey;
              if (typeof v === 'number') dOut[k] = v * bonusMult(k) * outCnt;
            }
          }
          const dIn: Partial<ResourceMap> = {};
          for (const [kRaw, v] of Object.entries(dDef.inputs)) {
            const k = kRaw as GameResourceKey;
            if (typeof v === 'number') dIn[k] = v * inCnt;
          }
          recordConversion(`pin_dist:${dKey}`, dDef.label, dIn, dOut, body, localPool);
        }
        const standaloneKeys = new Set([
          ...Object.keys(rollup.completedStandaloneByKind),
          ...Object.keys(rollup.upkeepStandaloneByKind),
        ]);
        for (const kRaw of standaloneKeys) {
          const outCnt = rollup.completedStandaloneByKind[kRaw as keyof typeof POWER_PLANT_BUILDING_SPECS] ?? 0;
          const inCnt = Math.max(rollup.upkeepStandaloneByKind[kRaw as keyof typeof POWER_PLANT_BUILDING_SPECS] ?? 0, outCnt);
          if (outCnt <= 0 && inCnt <= 0) continue;
          const spec = POWER_PLANT_BUILDING_SPECS[kRaw as keyof typeof POWER_PLANT_BUILDING_SPECS];
          if (!spec) continue;
          const pOut: Partial<ResourceMap> = {};
          if (outCnt > 0) {
            for (const [ok, v] of Object.entries(spec.outputs)) {
              const k = ok as GameResourceKey;
              if (typeof v === 'number') pOut[k] = v * bonusMult(k) * outCnt;
            }
          }
          const pIn: Partial<ResourceMap> = {};
          for (const [ik, v] of Object.entries(spec.inputs)) {
            const k = ik as GameResourceKey;
            if (typeof v === 'number') pIn[k] = v * inCnt;
          }
          recordConversion(`pin:${kRaw}`, pinLabelForKind(kRaw), pIn, pOut, body, localPool);
        }
        if (!cell.bootstrapMonthsRemaining || cell.bootstrapMonthsRemaining <= 0) {
          const estR = Math.max(120_000, (body.radiusEarth || 1) * 637_100);
          for (const dp of cell.surfacePins) {
            if (dp.kind !== 'dome_core' || dp.isDraft || (dp.constructionDaysRemaining ?? 0) > 0) continue;
            const dm = computeDomeMetrics(dp, cell, body, state, estR);
            pushExpense('energy', 'dome_upkeep', 'Pressurized Dome Upkeep', dm.energyUpkeepPerMo, true);
            pushExpense('oxygen', 'dome_upkeep', 'Pressurized Dome Upkeep', dm.oxygenUpkeepPerMo, true);
          }
        }
      }
    }

    if (emptyClaimCount > 0) {
      pushIncome(
        'population',
        'claimed_territory',
        'Claimed Territory',
        emptyClaimCount * (body.isHomeworld ? 0.3 : 0.15),
        true,
        emptyClaimCount
      );
      pushIncome(
        'money',
        'claimed_territory',
        'Claimed Territory',
        emptyClaimCount * (body.isHomeworld ? 1.2 : 0.6) * moneyTraitMult,
        true,
        emptyClaimCount
      );
    }

    const portComp = bodyNet.components
      .filter((cp) => cp.spaceportTier > 0)
      .sort((a, b) => b.spaceportTier - a.spaceportTier)[0];
    const orbPool = hasOrbitalStation(body, faction.id)
      ? (body.orbitalStockpiles?.[faction.id] ?? createZeroStockpile())
      : (portComp ? portComp.totalStockpile : (body.orbitalStockpiles?.[faction.id] ?? createZeroStockpile()));

    for (const slot of body.aerostatSlots) {
      if (slot.ownerFactionId !== faction.id || !slot.module) continue;
      factionFootprintOnBody = true;
      const econ = getStationSlotEconomy(slot, 'aerostat');
      const scaledOutputs: Partial<ResourceMap> = {};
      for (const [kRaw, v] of Object.entries(econ.outputs)) {
        const k = kRaw as GameResourceKey;
        if (typeof v === 'number') {
          scaledOutputs[k] = v * (k === 'nobleGases' ? nobleMult : 1.0);
        }
      }
      recordConversion(`aerostat:${slot.slotIndex}`, econ.label, econ.inputs, scaledOutputs, body, orbPool);
    }

    const controlShare = body.orbitalZone.controlShares[faction.id] ?? 0;
    const shareMult = controlShare > 0 ? clamp(0.35 + controlShare * 0.85, 0.35, 1.15) : 1.0;

    for (const slot of body.orbitalZone.slots) {
      if (slot.ownerFactionId !== faction.id || !slot.module) continue;
      factionFootprintOnBody = true;
      const econ = getStationSlotEconomy(slot, 'orbital');
      const scaledOutputs: Partial<ResourceMap> = {};
      for (const [kRaw, v] of Object.entries(econ.outputs)) {
        const k = kRaw as GameResourceKey;
        if (typeof v === 'number') {
          scaledOutputs[k] = v * shareMult * (k === 'nobleGases' ? nobleMult : 1.0);
        }
      }
      recordConversion(`orbital:${slot.slotIndex}`, econ.label, econ.inputs, scaledOutputs, body, orbPool);
    }

    if (factionFootprintOnBody && !body.isHomeworld) {
      const tax = computeStaticShippingTax(body, homeTier, faction.unlockedTechs);
      const depotMult = bodyHasPropellantDepot.has(body.id) ? 0.65 : 1.0;
      const waterTax = round2(tax.water * depotMult * isruTaxRelief);
      const energyTax = round2(tax.energy * depotMult);
      pushExpense('water', 'shipping_tax', 'Off-World Shipping Tax', waterTax, true);
      pushExpense('energy', 'shipping_tax', 'Off-World Shipping Tax', energyTax, true);
    }
  }

  // Active Fleet Fuel & Propellant Upkeep (100% in transit, 35% standby docked)
  for (const fl of state.fleets) {
    if (fl.factionId !== faction.id || fl.hull <= 0) continue;
    if (scopeBodyId && fl.bodyId !== scopeBodyId && !(scopeBodyId === state.homeworldId && !fl.bodyId)) {
      continue;
    }
    const design = fl.designId
      ? state.shipDesigns.find((d) => d.id === fl.designId)
      : undefined;
    const burnMap = design?.effectiveFuelBurn ?? design?.totalFuelConsumption;
    if (!burnMap) continue;
    const burnMult = isFleetInTransit(fl) ? 1.0 : 0.35;
    for (const [kRaw, v] of Object.entries(burnMap)) {
      const k = kRaw as GameResourceKey;
      if (typeof v === 'number' && v > 0) {
        pushExpense(k, 'fleet_fuel', 'Fleet Fuel & Propellant', v * burnMult, true);
      }
    }
  }

  for (const key of RESOURCE_KEYS) {
    const inc = finalizeBuckets(inMaps[key]);
    const exp = finalizeBuckets(exMaps[key]);
    result[key] = {
      incomes: inc.items,
      expenses: exp.items,
      totalIncome: inc.total,
      totalExpense: exp.total,
      net: round2(inc.total - exp.total),
    };
  }

  return result;
}

/**
 * Pure read-only monthly research income breakdown grouped strictly by
 * tile/module type, matching `runMonthlyEconomy` identically (including the
 * `1.5` minimum baseline floor per research field).
 */
export function computeResearchFlowBreakdown(
  state: GameState,
  factionId: string,
  scopeBodyId?: string
): Record<ResearchField, ResourceFlowBreakdown> {
  const result = {} as Record<ResearchField, ResourceFlowBreakdown>;
  const inMaps = {} as Record<ResearchField, Map<string, FlowBucket>>;
  for (const field of RESEARCH_FIELDS) {
    result[field] = { totalIncome: 0, totalExpense: 0, net: 0, incomes: [], expenses: [] };
    inMaps[field] = new Map();
  }

  const faction = state.factions.find((f) => f.id === factionId);
  if (!faction) return result;

  const traits = faction.traits ?? [];
  const researchMult =
    (faction.unlockedTechs.includes('closed_loop_arcology') ? 1.25 : 1.0) *
    (faction.unlockedTechs.includes('machine_intelligence') ? 1.2 : 1.0) *
    (traits.includes('orbital_finance') ? 1.12 : 1.0);
  const physicsTechMult = faction.unlockedTechs.includes('orbital_optics') ? 1.15 : 1.0;
  const engineeringTechMult = faction.unlockedTechs.includes('zero_g_drydocks') ? 1.15 : 1.0;
  const mathTechMult = faction.unlockedTechs.includes('autonomous_logistics') ? 1.15 : 1.0;
  const biologyTechMult =
    (faction.unlockedTechs.includes('space_medicine') ? 1.15 : 1.0) *
    (faction.unlockedTechs.includes('rad_hardened_biospheres') ? 1.15 : 1.0);

  const addResearch = (bucketKey: string, source: string, r: Partial<ResearchMap>, mult = 1.0) => {
    if (r.physics) addToBucket(inMaps.physics, bucketKey, source, r.physics * mult * physicsTechMult, true);
    if (r.materials) addToBucket(inMaps.materials, bucketKey, source, r.materials * mult, true);
    if (r.engineering) addToBucket(inMaps.engineering, bucketKey, source, r.engineering * mult * engineeringTechMult, true);
    if (r.mathematics) addToBucket(inMaps.mathematics, bucketKey, source, r.mathematics * mult * mathTechMult, true);
    if (r.biology) addToBucket(inMaps.biology, bucketKey, source, r.biology * mult * biologyTechMult, true);
  };

  for (const body of state.bodies) {
    if (scopeBodyId && body.id !== scopeBodyId) continue;
    for (const cell of body.voronoiCells) {
      if (body.isHomeworld && cell.isUnalignedSovereign && !cell.ownerFactionId && cell.district) {
        const share = getFactionSphereBenefitFrac(cell, faction.id);
        if (share > 0) {
          addResearch('sphere_dividend', 'Sphere of Influence', DISTRICTS[cell.district].research, share * researchMult);
        }
        if (cell.spaceElevatorFactionId === faction.id) {
          addResearch('district:space_elevator', DISTRICTS.space_elevator.label, DISTRICTS.space_elevator.research, researchMult);
        }
        continue;
      }
      if (cell.ownerFactionId !== faction.id) continue;
      if (cell.spaceElevatorFactionId === faction.id && cell.district !== 'space_elevator') {
        addResearch('district:space_elevator', DISTRICTS.space_elevator.label, DISTRICTS.space_elevator.research, body.isHomeworld ? researchMult : 1.0);
      }
      if (cell.district) {
        const def = DISTRICTS[cell.district];
        addResearch(
          `district:${cell.district}`,
          def.label,
          def.research,
          (body.isHomeworld ? researchMult : 1.0) *
            computeOffworldResearchBonus(body) *
            getDistrictUpgradeMultiplier(cell.districtUpgradeLevel)
        );
      }
      if (cell.surfacePins && cell.surfacePins.length > 0) {
        const rollup = computeTileAreaDistrictRollup(
          cell,
          body,
          buildPregeneratedCityPins(body, cell, state.seed)
        );
        for (const [kRaw, outCnt] of Object.entries(rollup.completedStandaloneByKind)) {
          if (!outCnt || outCnt <= 0) continue;
          const spec = POWER_PLANT_BUILDING_SPECS[kRaw as keyof typeof POWER_PLANT_BUILDING_SPECS];
          if (!spec) continue;
          addResearch(`pin:${kRaw}`, kRaw.replace(/_/g, ' '), spec.research, (body.isHomeworld ? researchMult : 1.0) * outCnt);
        }
      }
    }

    for (const slot of body.aerostatSlots) {
      if (slot.ownerFactionId !== faction.id || !slot.module) continue;
      const econ = getStationSlotEconomy(slot, 'aerostat');
      addResearch(`aerostat:${slot.slotIndex}`, econ.label, econ.research, 1.0);
    }

    const controlShare = body.orbitalZone.controlShares[faction.id] ?? 0;
    const shareMult = controlShare > 0 ? clamp(0.35 + controlShare * 0.85, 0.35, 1.15) : 1.0;

    for (const slot of body.orbitalZone.slots) {
      if (slot.ownerFactionId !== faction.id || !slot.module) continue;
      const econ = getStationSlotEconomy(slot, 'orbital');
      addResearch(`orbital:${slot.slotIndex}`, econ.label, econ.research, shareMult);
    }
  }

  for (const field of RESEARCH_FIELDS) {
    if (!scopeBodyId || scopeBodyId === state.homeworldId) {
      let rawSum = 0;
      for (const entry of inMaps[field].values()) rawSum += entry.amount;
      if (rawSum < 1.5 - 1e-6) {
        addToBucket(inMaps[field], 'baseline', 'National Baseline', 1.5 - rawSum, false);
      }
    }
    const inc = finalizeBuckets(inMaps[field]);
    result[field] = {
      incomes: inc.items,
      expenses: [],
      totalIncome: inc.total,
      totalExpense: 0,
      net: inc.total,
    };
  }

  return result;
}

export function getFactionById(state: GameState, factionId: string): FactionState | undefined {
  return state.factions.find((f) => f.id === factionId);
}
