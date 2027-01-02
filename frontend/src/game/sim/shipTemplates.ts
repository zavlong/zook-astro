/**
 * Zook Astro: Early Space Age — Tech-Aware Ship Role Templates
 *
 * One-click Snap-Tree blueprints for common early-to-late-game spacecraft roles.
 * Automatically picks the strongest unlocked drive/power/sensor modules so every
 * template builds a valid, immediately usable craft at any tech level.
 */

import {
  DEFAULT_PAINT_LIVERY,
  computePropellantMixDefaults,
  addOrReplaceAssemblyNode,
} from './craftAssembly';
import { SHIP_MODULES } from './designerCatalog';
import type {
  CraftAssemblyTree,
  CraftPaintLivery,
  GameResourceKey,
  ShipClassId,
  ShipRoleTemplateId,
  TechId,
} from './types';

export interface ShipRoleTemplateDef {
  id: ShipRoleTemplateId;
  label: string;
  shortLabel: string;
  hullId: ShipClassId;
  defaultName: string;
  description: string;
  accentHex: string;
}

export const SHIP_ROLE_TEMPLATES: readonly ShipRoleTemplateDef[] = [
  {
    id: 'shuttle',
    label: 'Orbital Shuttle',
    shortLabel: 'Shuttle',
    hullId: 'shuttle',
    defaultName: 'Horizon Shuttle',
    description: 'Surface-safe chemical shuttle with radial cryo tanks for LEO/Lunar hops.',
    accentHex: '#38bdf8',
  },
  {
    id: 'colony_lander',
    label: 'Colony Lander',
    shortLabel: 'Lander',
    hullId: 'lander',
    defaultName: 'Pioneer Lander',
    description: 'Landing-capable pioneer hull with dual boosters & colonist berths.',
    accentHex: '#10b981',
  },
  {
    id: 'bulk_freighter',
    label: 'Bulk Freighter',
    shortLabel: 'Freighter',
    hullId: 'freighter',
    defaultName: 'Atlas Freighter',
    description: 'High-capacity unmanned cargo hauler with truss-mounted tank pods.',
    accentHex: '#f59e0b',
  },
  {
    id: 'propellant_tanker',
    label: 'Propellant Tanker',
    shortLabel: 'Tanker',
    hullId: 'freighter',
    defaultName: 'Cryo Tanker',
    description: 'Dedicated volatile hauler with 4× scaled propellant tank pods & radiators.',
    accentHex: '#60a5fa',
  },
  {
    id: 'escort_corvette',
    label: 'Escort Corvette',
    shortLabel: 'Corvette',
    hullId: 'corvette',
    defaultName: 'Vanguard Corvette',
    description: 'Armed patrol hull with dual radiators, sensors & armored mountings.',
    accentHex: '#ef4444',
  },
  {
    id: 'deep_probe',
    label: 'Deep-Space Probe',
    shortLabel: 'Probe',
    hullId: 'probe',
    defaultName: 'Voyager Probe',
    description: 'Ultra-light unmanned scout prioritizing high-Isp efficiency & deep sensors.',
    accentHex: '#a78bfa',
  },
];

function isUnlocked(partId: string, unlocked: ReadonlySet<TechId>): boolean {
  const mod = SHIP_MODULES.find((m) => m.id === partId);
  if (!mod) return false;
  return !mod.requiresTech || unlocked.has(mod.requiresTech);
}

function pickBest(candidates: readonly string[], unlocked: ReadonlySet<TechId>, fallback: string): string {
  for (const id of candidates) {
    if (isUnlocked(id, unlocked)) return id;
  }
  return fallback;
}

export interface BuiltTemplateResult {
  template: ShipRoleTemplateDef;
  name: string;
  hullId: ShipClassId;
  tree: CraftAssemblyTree;
  propellantTanksT: Partial<Record<GameResourceKey, number>>;
}

export function buildShipTemplateAssembly(
  templateId: ShipRoleTemplateId,
  unlockedTechs: readonly TechId[],
  basePaint: CraftPaintLivery = DEFAULT_PAINT_LIVERY
): BuiltTemplateResult {
  const template =
    SHIP_ROLE_TEMPLATES.find((t) => t.id === templateId) ?? SHIP_ROLE_TEMPLATES[0];
  const unlocked = new Set<TechId>(unlockedTechs);

  const paint: CraftPaintLivery = {
    ...basePaint,
    accentHex: template.accentHex,
  };

  let tree: CraftAssemblyTree = {
    rootHullId: template.hullId,
    nodes: [],
    paint,
  };

  const bestPower = pickBest(['fission_bus', 'rtg_array', 'pv_wing'], unlocked, 'pv_wing');
  const bestSensor = pickBest(['deep_relay', 'lidar_suite', 'optical_mast'], unlocked, 'optical_mast');
  const bestWeapon = pickBest(['torpedo_rack', 'ciws_turret', 'whipple_plate'], unlocked, 'whipple_plate');
  const bestCruise = pickBest(
    ['antimatter_torch', 'fusion_torch', 'ntr_core', 'ion_hall', 'hydrox_bell'],
    unlocked,
    'hydrox_bell'
  );
  const bestHighIsp = pickBest(
    ['antimatter_torch', 'fusion_torch', 'ion_hall', 'ntr_core', 'hydrox_bell'],
    unlocked,
    'hydrox_bell'
  );

  let defaultFuelMass = 120;
  let manifestKeys: GameResourceKey[] = ['gas', 'oxygen'];

  switch (template.id) {
    case 'shuttle': {
      tree = addOrReplaceAssemblyNode(tree, { id: 'tpl-prop', partId: 'hydrox_bell', socketId: 'propulsion' });
      tree = addOrReplaceAssemblyNode(tree, { id: 'tpl-pwr', partId: 'pv_wing', socketId: 'power' });
      tree = addOrReplaceAssemblyNode(tree, { id: 'tpl-cargo', partId: 'payload_pod', socketId: 'cargo' });
      tree = addOrReplaceAssemblyNode(tree, { id: 'tpl-sen', partId: bestSensor, socketId: 'sensors' });
      tree = addOrReplaceAssemblyNode(tree, { id: 'tpl-wpn', partId: 'whipple_plate', socketId: 'weapons' });
      tree = addOrReplaceAssemblyNode(tree, {
        id: 'tpl-tank',
        partId: 'prop_tank_module',
        socketId: 'radial_aft',
        symmetry: 2,
        scale: 0.95,
        tankPropellant: 'gas',
        tankMassT: 32,
      });
      defaultFuelMass = 110;
      manifestKeys = ['gas', 'oxygen'];
      break;
    }

    case 'colony_lander': {
      tree = addOrReplaceAssemblyNode(tree, { id: 'tpl-prop', partId: 'hydrox_bell', socketId: 'propulsion' });
      tree = addOrReplaceAssemblyNode(tree, {
        id: 'tpl-boost',
        partId: 'hydrox_bell',
        socketId: 'radial_aft',
        symmetry: 2,
        scale: 0.9,
      });
      tree = addOrReplaceAssemblyNode(tree, { id: 'tpl-pwr', partId: bestPower, socketId: 'power' });
      tree = addOrReplaceAssemblyNode(tree, { id: 'tpl-cargo', partId: 'colony_berths', socketId: 'cargo' });
      tree = addOrReplaceAssemblyNode(tree, { id: 'tpl-sen', partId: bestSensor, socketId: 'sensors' });
      tree = addOrReplaceAssemblyNode(tree, { id: 'tpl-wpn', partId: 'whipple_plate', socketId: 'weapons' });
      tree = addOrReplaceAssemblyNode(tree, {
        id: 'tpl-tank',
        partId: 'prop_tank_module',
        socketId: 'radial_port',
        symmetry: 2,
        scale: 0.85,
        tankPropellant: 'oxygen',
        tankMassT: 26,
      });
      defaultFuelMass = 120;
      manifestKeys = ['gas', 'oxygen'];
      break;
    }

    case 'bulk_freighter': {
      tree = addOrReplaceAssemblyNode(tree, { id: 'tpl-prop', partId: bestCruise, socketId: 'propulsion' });
      tree = addOrReplaceAssemblyNode(tree, { id: 'tpl-pwr', partId: bestPower, socketId: 'power' });
      tree = addOrReplaceAssemblyNode(tree, { id: 'tpl-cargo', partId: 'cryo_bay', socketId: 'cargo' });
      tree = addOrReplaceAssemblyNode(tree, { id: 'tpl-sen', partId: bestSensor, socketId: 'sensors' });
      tree = addOrReplaceAssemblyNode(tree, { id: 'tpl-wpn', partId: 'whipple_plate', socketId: 'weapons' });
      tree = addOrReplaceAssemblyNode(tree, {
        id: 'tpl-truss',
        partId: 'truss_extender',
        socketId: 'radial_port',
        symmetry: 2,
        scale: 1.0,
      });
      tree = addOrReplaceAssemblyNode(tree, {
        id: 'tpl-tank',
        partId: 'prop_tank_module',
        parentId: 'tpl-truss',
        socketId: 'tpl-truss:tip',
        symmetry: 1,
        scale: 1.25,
        tankPropellant: 'gas',
        tankMassT: 48,
      });
      tree = addOrReplaceAssemblyNode(tree, {
        id: 'tpl-rad',
        partId: 'radiator_fin',
        socketId: 'radial_aft',
        symmetry: 2,
        scale: 1.0,
      });
      defaultFuelMass = 360;
      manifestKeys =
        bestCruise === 'antimatter_torch'
          ? ['gas', 'antimatter']
          : bestCruise === 'ntr_core'
            ? ['gas', 'actinides']
            : bestCruise === 'ion_hall'
              ? ['gas', 'nobleGases']
              : bestCruise === 'fusion_torch'
                ? ['gas']
                : ['gas', 'oxygen'];
      break;
    }

    case 'propellant_tanker': {
      tree = addOrReplaceAssemblyNode(tree, { id: 'tpl-prop', partId: bestHighIsp, socketId: 'propulsion' });
      tree = addOrReplaceAssemblyNode(tree, { id: 'tpl-pwr', partId: bestPower, socketId: 'power' });
      tree = addOrReplaceAssemblyNode(tree, { id: 'tpl-cargo', partId: 'cryo_bay', socketId: 'cargo' });
      tree = addOrReplaceAssemblyNode(tree, { id: 'tpl-sen', partId: 'optical_mast', socketId: 'sensors' });
      tree = addOrReplaceAssemblyNode(tree, { id: 'tpl-wpn', partId: 'whipple_plate', socketId: 'weapons' });
      tree = addOrReplaceAssemblyNode(tree, {
        id: 'tpl-tanks',
        partId: 'prop_tank_module',
        socketId: 'radial_port',
        symmetry: 4,
        scale: 1.35,
        tankPropellant: 'gas',
        tankMassT: 56,
      });
      tree = addOrReplaceAssemblyNode(tree, {
        id: 'tpl-rad',
        partId: 'radiator_fin',
        socketId: 'radial_aft',
        symmetry: 2,
        scale: 1.05,
      });
      defaultFuelMass = 540;
      manifestKeys =
        bestHighIsp === 'antimatter_torch'
          ? ['gas', 'antimatter']
          : bestHighIsp === 'ion_hall'
            ? ['gas', 'nobleGases']
            : bestHighIsp === 'ntr_core'
              ? ['gas', 'actinides']
              : bestHighIsp === 'fusion_torch'
                ? ['gas']
                : ['gas', 'oxygen'];
      break;
    }

    case 'escort_corvette': {
      tree = addOrReplaceAssemblyNode(tree, { id: 'tpl-prop', partId: bestCruise, socketId: 'propulsion' });
      tree = addOrReplaceAssemblyNode(tree, { id: 'tpl-pwr', partId: bestPower, socketId: 'power' });
      tree = addOrReplaceAssemblyNode(tree, { id: 'tpl-cargo', partId: 'payload_pod', socketId: 'cargo' });
      tree = addOrReplaceAssemblyNode(tree, { id: 'tpl-sen', partId: bestSensor, socketId: 'sensors' });
      tree = addOrReplaceAssemblyNode(tree, { id: 'tpl-wpn', partId: bestWeapon, socketId: 'weapons' });
      tree = addOrReplaceAssemblyNode(tree, {
        id: 'tpl-rad',
        partId: 'radiator_fin',
        socketId: 'radial_aft',
        symmetry: 2,
        scale: 1.0,
      });
      tree = addOrReplaceAssemblyNode(tree, {
        id: 'tpl-side-arm',
        partId: 'whipple_plate',
        socketId: 'radial_port',
        symmetry: 2,
        scale: 0.85,
      });
      defaultFuelMass = 180;
      manifestKeys =
        bestCruise === 'antimatter_torch'
          ? ['gas', 'antimatter']
          : bestCruise === 'ntr_core'
            ? ['gas', 'actinides']
            : bestCruise === 'ion_hall'
              ? ['gas', 'nobleGases']
              : bestCruise === 'fusion_torch'
                ? ['gas']
                : ['gas', 'oxygen'];
      break;
    }

    case 'deep_probe': {
      tree = addOrReplaceAssemblyNode(tree, { id: 'tpl-prop', partId: bestHighIsp, socketId: 'propulsion' });
      tree = addOrReplaceAssemblyNode(tree, { id: 'tpl-pwr', partId: pickBest(['rtg_array', 'pv_wing'], unlocked, 'pv_wing'), socketId: 'power' });
      tree = addOrReplaceAssemblyNode(tree, { id: 'tpl-cargo', partId: 'payload_pod', socketId: 'cargo' });
      tree = addOrReplaceAssemblyNode(tree, { id: 'tpl-sen', partId: bestSensor, socketId: 'sensors' });
      tree = addOrReplaceAssemblyNode(tree, { id: 'tpl-wpn', partId: 'whipple_plate', socketId: 'weapons' });
      tree = addOrReplaceAssemblyNode(tree, {
        id: 'tpl-tank',
        partId: 'prop_tank_module',
        socketId: 'radial_port',
        symmetry: 2,
        scale: 0.8,
        tankPropellant: bestHighIsp === 'ion_hall' ? 'nobleGases' : 'gas',
        tankMassT: 22,
      });
      defaultFuelMass = 65;
      manifestKeys =
        bestHighIsp === 'antimatter_torch'
          ? ['gas', 'antimatter']
          : bestHighIsp === 'ion_hall'
            ? ['gas', 'nobleGases']
            : bestHighIsp === 'ntr_core'
              ? ['gas', 'actinides']
              : bestHighIsp === 'fusion_torch'
                ? ['gas']
                : ['gas', 'oxygen'];
      break;
    }
  }

  return {
    template,
    name: template.defaultName,
    hullId: template.hullId,
    tree,
    propellantTanksT: computePropellantMixDefaults(manifestKeys, defaultFuelMass),
  };
}
