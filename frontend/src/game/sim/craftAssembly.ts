/**
 * Zook Astro: Early Space Age — Unified Modular Craft Snap-Tree Engine
 *
 * Pure headless TypeScript (zero React, zero DOM, zero Three.js).
 * Shared foundation for:
 *   - Phase 1: Interactive 3D Ship Snap-Tree Drydock, Symmetry, Livery & Propulsion Sandbox
 *   - Phase 2: Modular Orbital Stations & Space-Habitat Colonies
 *   - Phase 3: Exact Live System/Orbit 3D Craft Assembly Rendering
 */

import {
  AU_METERS,
  SECONDS_PER_DAY,
  computeTransitProfile,
  deriveShipKinematics,
  formatEtaDuration,
} from '../../sim/propulsion';
import {
  HULL_PROPULSION_DEFAULTS,
  SHIP_MODULES,
  computeShipDesignStats,
} from './designerCatalog';
import { HULL_MAX_THRUSTERS } from './propulsionFuel';
import {
  computeSporeHullBlocksStats,
  createDefaultSporeHull,
} from './sporeHullBlocks';
import type {
  CraftAssemblyNode,
  CraftAssemblyTree,
  CraftHullConfig,
  CraftMaterialFinish,
  CraftPaintLivery,
  CraftSymmetryCount,
  GameResourceKey,
  ResourceMap,
  ShipClassId,
  ShipDesign,
  ShipModuleDef,
  ShipRoleTemplateId,
  ShipSlotCategory,
  WorldBody,
} from './types';

export const MATERIAL_FINISH_OPTIONS: ReadonlyArray<{
  id: CraftMaterialFinish;
  label: string;
  shortLabel: string;
  note: string;
}> = [
  { id: 'brushed_titanium', label: 'Brushed Titanium', shortLabel: 'Titanium', note: 'Riveted aerospace alloy panels' },
  { id: 'thermal_ceramic', label: 'Thermal Ceramic', shortLabel: 'Ceramic', note: 'Dark-grouted TPS heatshield tiles' },
  { id: 'carbon_stealth', label: 'Carbon Stealth', shortLabel: 'Carbon', note: '2×2 twill carbon composite weave' },
  { id: 'gold_mli', label: 'Gold MLI Foil', shortLabel: 'Gold MLI', note: 'Crinkled Kapton multi-layer foil' },
  { id: 'orbital_white', label: 'Orbital White', shortLabel: 'White', note: 'Quilted thermal Whipple blankets' },
];

export function getDefaultHullConfig(hullId: ShipClassId): CraftHullConfig {
  switch (hullId) {
    case 'corvette':
      return { lengthScale: 1, radiusScale: 1, noseStyle: 'heavy_prow', crossSection: 'hexagonal', finStyle: 'armor_strakes', armorCladding: 25 };
    case 'frigate':
      return { lengthScale: 1, radiusScale: 1, noseStyle: 'heavy_prow', crossSection: 'octagonal', finStyle: 'armor_strakes', armorCladding: 35 };
    case 'lander':
      return { lengthScale: 1, radiusScale: 1, noseStyle: 'blunt_capsule', crossSection: 'hexagonal', finStyle: 'none', armorCladding: 0 };
    case 'freighter':
    case 'colony_ark':
      return { lengthScale: 1, radiusScale: 1, noseStyle: 'blunt_capsule', crossSection: 'box_truss', finStyle: 'none', armorCladding: 0 };
    case 'probe':
      return { lengthScale: 1, radiusScale: 1, noseStyle: 'needle_spear', crossSection: 'octagonal', finStyle: 'none', armorCladding: 0 };
    case 'ftl_vessel':
      return { lengthScale: 1, radiusScale: 1, noseStyle: 'needle_spear', crossSection: 'cylindrical', finStyle: 'stabilizer_fins', armorCladding: 20 };
    case 'shuttle':
    default:
      return { lengthScale: 1, radiusScale: 1, noseStyle: 'conical', crossSection: 'cylindrical', finStyle: 'delta_wings', armorCladding: 0 };
  }
}

export function setAssemblyHullConfig(
  tree: CraftAssemblyTree,
  patch: Partial<CraftHullConfig>
): CraftAssemblyTree {
  const base = tree.hullConfig ?? getDefaultHullConfig(tree.rootHullId);
  const clampN = (v: number | undefined, fallback: number, min: number, max: number) =>
    v !== undefined && Number.isFinite(v) ? Math.max(min, Math.min(max, Math.round(v * 100) / 100)) : fallback;
  return {
    ...tree,
    hullConfig: {
      ...base,
      ...patch,
      lengthScale: clampN(patch.lengthScale, base.lengthScale, 0.7, 1.6),
      radiusScale: clampN(patch.radiusScale, base.radiusScale, 0.75, 1.45),
      armorCladding: clampN(patch.armorCladding, base.armorCladding, 0, 100),
    },
  };
}

export const SYMMETRY_OPTIONS: readonly CraftSymmetryCount[] = [1, 2, 4, 6];
export const MAX_ASSEMBLY_DEPTH = 3;

export const PROPELLANT_TANK_KEYS: readonly GameResourceKey[] = [
  'gas',
  'oxygen',
  'organics',
  'nobleGases',
  'antimatter',
];

export const PROPELLANT_COLORS: Record<string, string> = {
  gas: '#38bdf8',
  oxygen: '#7dd3fc',
  organics: '#f59e0b',
  nobleGases: '#eab308',
  antimatter: '#c084fc',
};

export const PROPELLANT_SHORT_LABELS: Record<string, string> = {
  gas: 'H₂',
  oxygen: 'O₂',
  organics: 'CH₄',
  nobleGases: 'Xe/Kr',
  antimatter: 'AM',
};

export interface PaintLiveryPreset {
  id: string;
  label: string;
  primaryHex: string;
  accentHex: string;
}

export const PAINT_LIVERY_PRESETS: readonly PaintLiveryPreset[] = [
  { id: 'lunar_ceramic', label: 'Lunar Ceramic', primaryHex: '#d4dde8', accentHex: '#38bdf8' },
  { id: 'orbital_titanium', label: 'Orbital Titanium', primaryHex: '#94a3b8', accentHex: '#f59e0b' },
  { id: 'valkyrie_carbon', label: 'Valkyrie Carbon', primaryHex: '#475569', accentHex: '#ef4444' },
  { id: 'solaris_gold', label: 'Solaris Gold', primaryHex: '#cbd5e1', accentHex: '#eab308' },
  { id: 'deep_cobalt', label: 'Deep Cobalt', primaryHex: '#64748b', accentHex: '#60a5fa' },
  { id: 'frontier_olive', label: 'Frontier Olive', primaryHex: '#7d8f82', accentHex: '#10b981' },
];

export const DEFAULT_PAINT_LIVERY: CraftPaintLivery = {
  primaryHex: '#d4dde8',
  accentHex: '#38bdf8',
  showEmblem: true,
};

export const CENTERLINE_SOCKET_IDS: ReadonlySet<string> = new Set([
  'propulsion',
  'ftl',
  'sensors',
  'weapons',
]);

export interface AssemblySocketDef {
  socketId: string;
  parentId: string | null;
  label: string;
  radial: boolean;
  depth: number;
  acceptedCategories: readonly ShipSlotCategory[];
  offsetLocal: [number, number, number];
  attachDir: [number, number, number];
  ringRadius: number;
}

const ALL_RADIAL_CATS: readonly ShipSlotCategory[] = ['structure', 'propulsion', 'cargo', 'power', 'weapons'];

const CHASSIS_RADIAL_RADIUS: Record<ShipClassId, number> = {
  probe: 0.48,
  lander: 0.66,
  shuttle: 0.68,
  corvette: 0.72,
  freighter: 0.88,
  frigate: 0.86,
  colony_ark: 1.15,
  ftl_vessel: 1.12,
};

const CHASSIS_RADIAL_Z: Record<ShipClassId, [number, number]> = {
  probe: [0.02, -0.22],
  lander: [0.1, -0.35],
  shuttle: [0.12, -0.68],
  corvette: [0.22, -0.78],
  freighter: [0.35, -1.05],
  frigate: [0.35, -1.12],
  colony_ark: [0.45, -1.35],
  ftl_vessel: [0.55, -1.45],
};

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function clampScale(s: number): number {
  if (!Number.isFinite(s)) return 1.0;
  return Math.max(0.65, Math.min(1.65, Math.round(s * 100) / 100));
}

export function isRadialSocketId(socketId: string): boolean {
  return socketId === 'radial_port' || socketId === 'radial_aft' || socketId.endsWith(':side');
}

export function getShipModuleById(partId: string): ShipModuleDef | undefined {
  return SHIP_MODULES.find((m) => m.id === partId);
}

/**
 * Base snap sockets for a chassis: the 6 classic hardpoint slots plus 2 radial
 * pod mounts (`radial_port`, `radial_aft`) that support `1×/2×/4×/6×` symmetry.
 */
export function getChassisSockets(
  hullId: ShipClassId,
  hullConfig?: CraftHullConfig
): AssemblySocketDef[] {
  const lScl = hullConfig?.lengthScale ?? 1.0;
  const rScl = hullConfig?.radiusScale ?? 1.0;
  const r = (CHASSIS_RADIAL_RADIUS[hullId] ?? 0.72) * rScl;
  const [rawZMid, rawZAft] = CHASSIS_RADIAL_Z[hullId] ?? [0.2, -0.8];
  const zMid = rawZMid * lScl;
  const zAft = rawZAft * lScl;
  return [
    {
      socketId: 'propulsion',
      parentId: null,
      label: 'Main Drive',
      radial: false,
      depth: 0,
      acceptedCategories: ['propulsion'],
      offsetLocal: [0, 0, zAft - 0.35 * lScl],
      attachDir: [0, 0, -1],
      ringRadius: 0.42 * rScl,
    },
    {
      socketId: 'ftl',
      parentId: null,
      label: 'FTL Core',
      radial: false,
      depth: 0,
      acceptedCategories: ['ftl'],
      offsetLocal: [0, 0.28 * rScl, zAft * 0.55],
      attachDir: [0, 1, 0],
      ringRadius: 0.34 * rScl,
    },
    {
      socketId: 'power',
      parentId: null,
      label: 'Power',
      radial: false,
      depth: 0,
      acceptedCategories: ['power', 'structure'],
      offsetLocal: [0, 0.1 * rScl, zMid * 0.2],
      attachDir: [1, 0, 0],
      ringRadius: 0.34,
    },
    {
      socketId: 'cargo',
      parentId: null,
      label: 'Cargo / Hab',
      radial: false,
      depth: 0,
      acceptedCategories: ['cargo', 'structure'],
      offsetLocal: [0, -0.35 * rScl, zMid * 0.5],
      attachDir: [0, -1, 0],
      ringRadius: 0.38,
    },
    {
      socketId: 'sensors',
      parentId: null,
      label: 'Sensors',
      radial: false,
      depth: 0,
      acceptedCategories: ['sensors'],
      offsetLocal: [0, 0.38 * rScl, (Math.abs(rawZMid) + 0.55) * lScl],
      attachDir: [0, 1, 0],
      ringRadius: 0.3,
    },
    {
      socketId: 'weapons',
      parentId: null,
      label: 'Defense / Arms',
      radial: false,
      depth: 0,
      acceptedCategories: ['weapons'],
      offsetLocal: [0, 0.05 * rScl, (Math.abs(rawZMid) + 0.85) * lScl],
      attachDir: [0, 0, 1],
      ringRadius: 0.3,
    },
    {
      socketId: 'radial_port',
      parentId: null,
      label: 'Radial Mid',
      radial: true,
      depth: 0,
      acceptedCategories: ALL_RADIAL_CATS,
      offsetLocal: [r, 0, zMid],
      attachDir: [1, 0, 0],
      ringRadius: 0.32,
    },
    {
      socketId: 'radial_aft',
      parentId: null,
      label: 'Radial Aft',
      radial: true,
      depth: 0,
      acceptedCategories: ALL_RADIAL_CATS,
      offsetLocal: [r, 0, zAft],
      attachDir: [1, 0, 0],
      ringRadius: 0.32,
    },
  ];
}

export function getNodeChildSockets(
  node: CraftAssemblyNode,
  depth: number
): AssemblySocketDef[] {
  const mod = getShipModuleById(node.partId);
  if (!mod?.childSockets || depth >= MAX_ASSEMBLY_DEPTH) return [];
  const ext = 0.72 * clampScale(node.scale);
  return [
    {
      socketId: `${node.id}:tip`,
      parentId: node.id,
      label: 'Truss Tip',
      radial: false,
      depth: depth + 1,
      acceptedCategories: ALL_RADIAL_CATS,
      offsetLocal: [ext, 0, 0],
      attachDir: [1, 0, 0],
      ringRadius: 0.28,
    },
    {
      socketId: `${node.id}:side`,
      parentId: node.id,
      label: 'Truss Side',
      radial: true,
      depth: depth + 1,
      acceptedCategories: ['structure', 'propulsion', 'cargo', 'weapons'],
      offsetLocal: [ext * 0.55, 0, -0.36 * clampScale(node.scale)],
      attachDir: [0, 0, -1],
      ringRadius: 0.24,
    },
  ];
}

function getNodeDepth(node: CraftAssemblyNode, byId: Map<string, CraftAssemblyNode>): number {
  let d = 0;
  let cur: CraftAssemblyNode | undefined = node;
  const visited = new Set<string>();
  while (cur?.parentId && !visited.has(cur.id)) {
    visited.add(cur.id);
    d += 1;
    cur = byId.get(cur.parentId);
    if (d > MAX_ASSEMBLY_DEPTH + 2) break;
  }
  return d;
}

export function getAllAssemblySockets(tree: CraftAssemblyTree): AssemblySocketDef[] {
  const sockets: AssemblySocketDef[] = [...getChassisSockets(tree.rootHullId, tree.hullConfig)];
  const byId = new Map(tree.nodes.map((n) => [n.id, n]));
  for (const node of tree.nodes) {
    const depth = getNodeDepth(node, byId);
    const children = getNodeChildSockets(node, depth);
    sockets.push(...children);
  }
  return sockets;
}

export function getOccupiedSocketMap(tree: CraftAssemblyTree): Map<string, CraftAssemblyNode> {
  const map = new Map<string, CraftAssemblyNode>();
  for (const n of tree.nodes) {
    map.set(n.socketId, n);
  }
  return map;
}

let nodeSeq = 1;
export function nextAssemblyNodeId(prefix = 'node'): string {
  nodeSeq += 1;
  return `${prefix}-${nodeSeq}`;
}

export function createInitialShipAssembly(
  hullId: ShipClassId,
  paint: CraftPaintLivery = DEFAULT_PAINT_LIVERY
): CraftAssemblyTree {
  return {
    rootHullId: hullId,
    paint: { ...paint },
    hullBlocks: createDefaultSporeHull(hullId),
    nodes: [
      {
        id: 'slot-propulsion',
        partId: 'hydrox_bell',
        category: 'propulsion',
        parentId: null,
        socketId: 'propulsion',
        symmetry: 1,
        scale: 1,
      },
      {
        id: 'slot-power',
        partId: 'pv_wing',
        category: 'power',
        parentId: null,
        socketId: 'power',
        symmetry: 1,
        scale: 1,
      },
      {
        id: 'slot-cargo',
        partId: hullId === 'colony_ark' ? 'colony_berths' : 'payload_pod',
        category: 'cargo',
        parentId: null,
        socketId: 'cargo',
        symmetry: 1,
        scale: 1,
      },
      {
        id: 'slot-sensors',
        partId: 'optical_mast',
        category: 'sensors',
        parentId: null,
        socketId: 'sensors',
        symmetry: 1,
        scale: 1,
      },
      {
        id: 'slot-weapons',
        partId: 'whipple_plate',
        category: 'weapons',
        parentId: null,
        socketId: 'weapons',
        symmetry: 1,
        scale: 1,
      },
    ],
  };
}

/**
 * Converts a legacy `ShipDesign` (fixed `modules` + optional `thrusters`) into
 * a valid `CraftAssemblyTree` so every pre-existing saved design opens seamlessly
 * inside the Phase 1 Snap-Tree Drydock.
 */
export function buildLegacyShipAssembly(
  design: Pick<ShipDesign, 'hullId' | 'modules' | 'thrusters' | 'paint'>,
  defaultPaint: CraftPaintLivery = DEFAULT_PAINT_LIVERY
): CraftAssemblyTree {
  const paint: CraftPaintLivery = design.paint ? { ...design.paint } : { ...defaultPaint };
  const nodes: CraftAssemblyNode[] = [];
  const mainCats: readonly ShipSlotCategory[] = ['ftl', 'power', 'cargo', 'sensors', 'weapons'];

  const thrusters =
    design.thrusters && design.thrusters.length > 0
      ? design.thrusters
      : design.modules.propulsion
        ? [design.modules.propulsion]
        : [];

  if (thrusters.length > 0) {
    nodes.push({
      id: 'slot-propulsion',
      partId: thrusters[0],
      category: 'propulsion',
      parentId: null,
      socketId: 'propulsion',
      symmetry: 1,
      scale: 1,
    });
  }

  // Group additional stacked thrusters onto `radial_aft` cleanly
  if (thrusters.length > 1) {
    const extra = thrusters.slice(1);
    const sameExtra = extra.every((id) => id === extra[0]);
    if (sameExtra && (extra.length === 2 || extra.length === 4 || extra.length === 1)) {
      nodes.push({
        id: 'slot-radial-aft-thr',
        partId: extra[0],
        category: 'propulsion',
        parentId: null,
        socketId: 'radial_aft',
        symmetry: extra.length === 4 ? 4 : extra.length === 2 ? 2 : 1,
        scale: 0.92,
      });
    } else {
      nodes.push({
        id: 'slot-radial-aft-thr',
        partId: extra[0],
        category: 'propulsion',
        parentId: null,
        socketId: 'radial_aft',
        symmetry: 1,
        scale: 0.92,
      });
      if (extra[1]) {
        nodes.push({
          id: 'slot-radial-port-thr',
          partId: extra[1],
          category: 'propulsion',
          parentId: null,
          socketId: 'radial_port',
          symmetry: 1,
          scale: 0.92,
        });
      }
    }
  }

  for (const cat of mainCats) {
    const partId = design.modules[cat];
    if (!partId) continue;
    nodes.push({
      id: `slot-${cat}`,
      partId,
      category: cat,
      parentId: null,
      socketId: cat,
      symmetry: 1,
      scale: 1,
    });
  }

  return {
    rootHullId: design.hullId,
    nodes,
    paint,
    hullBlocks: createDefaultSporeHull(design.hullId),
  };
}

function collectDescendantIds(tree: CraftAssemblyTree, rootId: string): Set<string> {
  const toDrop = new Set<string>([rootId]);
  let changed = true;
  while (changed) {
    changed = false;
    for (const n of tree.nodes) {
      if (n.parentId && toDrop.has(n.parentId) && !toDrop.has(n.id)) {
        toDrop.add(n.id);
        changed = true;
      }
    }
  }
  return toDrop;
}

export interface AddAssemblyNodeInput {
  partId: string;
  socketId: string;
  parentId?: string | null;
  symmetry?: CraftSymmetryCount;
  scale?: number;
  tankPropellant?: GameResourceKey;
  tankMassT?: number;
  id?: string;
}

export function addOrReplaceAssemblyNode(
  tree: CraftAssemblyTree,
  input: AddAssemblyNodeInput
): CraftAssemblyTree {
  const mod = getShipModuleById(input.partId);
  if (!mod) return tree;

  const existing = tree.nodes.find((n) => n.socketId === input.socketId);
  let baseNodes = tree.nodes;
  if (existing) {
    const dropIds = collectDescendantIds(tree, existing.id);
    baseNodes = tree.nodes.filter((n) => !dropIds.has(n.id));
  }

  const allowRadialSym = isRadialSocketId(input.socketId) && !CENTERLINE_SOCKET_IDS.has(input.socketId);
  const symmetry: CraftSymmetryCount = allowRadialSym ? (input.symmetry ?? 1) : 1;
  const scale = clampScale(input.scale ?? 1);

  const newNode: CraftAssemblyNode = {
    id: input.id ?? nextAssemblyNodeId(mod.category),
    partId: mod.id,
    category: mod.category,
    parentId: input.parentId ?? null,
    socketId: input.socketId,
    symmetry,
    scale,
    ...(mod.id === 'prop_tank_module'
      ? {
          tankPropellant: input.tankPropellant ?? 'gas',
          tankMassT: Math.max(4, Math.round(input.tankMassT ?? mod.tankCapacityT ?? 28)),
        }
      : {}),
  };

  return {
    ...tree,
    nodes: [...baseNodes, newNode],
  };
}

export function removeAssemblyNode(tree: CraftAssemblyTree, nodeId: string): CraftAssemblyTree {
  const exists = tree.nodes.some((n) => n.id === nodeId);
  if (!exists) return tree;
  const dropIds = collectDescendantIds(tree, nodeId);
  return {
    ...tree,
    nodes: tree.nodes.filter((n) => !dropIds.has(n.id)),
  };
}

export function updateAssemblyNode(
  tree: CraftAssemblyTree,
  nodeId: string,
  patch: Partial<Pick<CraftAssemblyNode, 'symmetry' | 'scale' | 'rotationDeg' | 'tankPropellant' | 'tankMassT'>>
): CraftAssemblyTree {
  return {
    ...tree,
    nodes: tree.nodes.map((n) => {
      if (n.id !== nodeId) return n;
      const allowRadialSym = isRadialSocketId(n.socketId) && !CENTERLINE_SOCKET_IDS.has(n.socketId);
      return {
        ...n,
        ...(patch.scale !== undefined ? { scale: clampScale(patch.scale) } : {}),
        ...(patch.symmetry !== undefined ? { symmetry: allowRadialSym ? patch.symmetry : 1 } : {}),
        ...(patch.rotationDeg !== undefined ? { rotationDeg: patch.rotationDeg } : {}),
        ...(patch.tankPropellant !== undefined ? { tankPropellant: patch.tankPropellant } : {}),
        ...(patch.tankMassT !== undefined ? { tankMassT: Math.max(4, Math.round(patch.tankMassT)) } : {}),
      };
    }),
  };
}

export function setAssemblyPaint(
  tree: CraftAssemblyTree,
  patch: Partial<CraftPaintLivery>
): CraftAssemblyTree {
  return {
    ...tree,
    paint: {
      ...tree.paint,
      ...patch,
    },
  };
}

function addCost(target: Partial<ResourceMap>, src: Partial<ResourceMap> | undefined, mult: number): void {
  if (!src) return;
  for (const [k, v] of Object.entries(src)) {
    if (typeof v === 'number' && v > 0) {
      const key = k as GameResourceKey;
      target[key] = round2((target[key] ?? 0) + v * mult);
    }
  }
}

export function computePropellantMixDefaults(
  fuelManifest: readonly GameResourceKey[],
  totalFuelMassT: number
): Partial<Record<GameResourceKey, number>> {
  const keys = fuelManifest.filter((k) => k !== 'energy' && PROPELLANT_TANK_KEYS.includes(k));
  const safeTotal = Math.max(0, Math.round(totalFuelMassT));
  if (keys.length === 0 || safeTotal <= 0) return {};
  if (keys.length === 1) return { [keys[0]]: safeTotal };

  const weights: Record<string, number> = {};
  const hasGas = keys.includes('gas');
  const hasOx = keys.includes('oxygen');
  const hasOrg = keys.includes('organics');
  const hasNoble = keys.includes('nobleGases');
  const hasAm = keys.includes('antimatter');

  if (hasGas && hasOx && !hasOrg && !hasNoble && !hasAm) {
    weights.gas = 0.35;
    weights.oxygen = 0.65;
  } else if (hasOrg && hasOx && !hasGas && !hasNoble && !hasAm) {
    weights.organics = 0.35;
    weights.oxygen = 0.65;
  } else if (hasGas && hasNoble && !hasOx && !hasOrg && !hasAm) {
    weights.gas = 0.75;
    weights.nobleGases = 0.25;
  } else if (hasGas && hasAm && !hasOx && !hasOrg && !hasNoble) {
    weights.gas = 0.95;
    weights.antimatter = 0.05;
  } else {
    for (const k of keys) {
      weights[k] = k === 'antimatter' ? 0.08 : k === 'nobleGases' ? 0.25 : 1;
    }
  }

  const wSum = Object.values(weights).reduce((s, w) => s + w, 0) || 1;
  const out: Partial<Record<GameResourceKey, number>> = {};
  let assigned = 0;
  keys.forEach((k, idx) => {
    if (idx === keys.length - 1) {
      out[k] = Math.max(0, safeTotal - assigned);
    } else {
      const share = Math.round((safeTotal * (weights[k] ?? 1)) / wSum);
      out[k] = share;
      assigned += share;
    }
  });
  return out;
}

export interface ReconciledTanksResult {
  tanks: Partial<Record<GameResourceKey, number>>;
  totalFuelMassT: number;
  starvedPropellants: GameResourceKey[];
}

export function reconcilePropellantTanks(
  currentTanks: Partial<Record<GameResourceKey, number>> | undefined,
  fuelManifest: readonly GameResourceKey[],
  fallbackTotalMassT: number
): ReconciledTanksResult {
  const keys = fuelManifest.filter((k) => k !== 'energy' && PROPELLANT_TANK_KEYS.includes(k));
  if (keys.length === 0) {
    return { tanks: {}, totalFuelMassT: Math.max(1, Math.round(fallbackTotalMassT)), starvedPropellants: [] };
  }

  const hasAnyCurrent =
    currentTanks !== undefined && keys.some((k) => currentTanks[k] !== undefined);
  const tanks: Partial<Record<GameResourceKey, number>> = hasAnyCurrent
    ? {}
    : computePropellantMixDefaults(keys, fallbackTotalMassT);

  if (hasAnyCurrent) {
    for (const k of keys) {
      const v = currentTanks?.[k];
      tanks[k] = v !== undefined && Number.isFinite(v) ? Math.max(0, Math.round(v)) : 0;
    }
  }

  const starvedPropellants = keys.filter((k) => (tanks[k] ?? 0) <= 0);
  const sum = Object.values(tanks).reduce((s, v) => s + (v ?? 0), 0);
  return {
    tanks,
    totalFuelMassT: Math.max(1, sum),
    starvedPropellants,
  };
}

export interface CompileAssemblyParams {
  tree: CraftAssemblyTree;
  name: string;
  id?: string;
  fuelMassOverrideT?: number;
  propellantTanksT?: Partial<Record<GameResourceKey, number>>;
  roleTemplate?: ShipRoleTemplateId;
  crewHomeworldGravityG?: number;
  crewHomeworldGravitiesG?: readonly number[];
}

/**
 * Compiles a `CraftAssemblyTree` into a fully-validated `ShipDesign` backed by
 * `computeShipDesignStats`, keeping 100% parity with existing fleet transit, TWR,
 * fuel manifests, and shipyard queues.
 */
export function compileShipAssemblyToDesign(params: CompileAssemblyParams): ShipDesign {
  const { tree, name, id } = params;
  const hullId = tree.rootHullId;
  const modules: Partial<Record<ShipSlotCategory, string>> = {};
  const thrusters: string[] = [];

  let extraDryMassT = 0;
  let extraFuelFromTanksT = 0;
  let extraHullBonus = 0;
  let heatRejectionBonus = 0;
  let extraThrusterSlots = 0;
  const extraCost: Partial<ResourceMap> = {};
  const extraUpkeep: Partial<ResourceMap> = {};

  for (const node of tree.nodes) {
    const mod = getShipModuleById(node.partId);
    if (!mod) continue;
    const sym = Math.max(1, node.symmetry);
    const scl = clampScale(node.scale);

    if (mod.category === 'propulsion') {
      const cap = (HULL_MAX_THRUSTERS[hullId] ?? 2) + extraThrusterSlots;
      for (let i = 0; i < sym && thrusters.length < Math.max(cap, thrusters.length + 1); i++) {
        thrusters.push(mod.id);
      }
      if (!modules.propulsion) modules.propulsion = mod.id;
      continue;
    }

    if (mod.category === 'structure') {
      if (mod.childSockets) {
        extraThrusterSlots += sym;
      }
      extraDryMassT += (mod.dryMassT ?? 0) * sym * scl;
      extraHullBonus += (mod.hullBonus ?? 0) * sym;
      if (mod.heatRejectionBonus) {
        heatRejectionBonus += Math.round(mod.heatRejectionBonus * sym * scl);
      }
      if (mod.tankCapacityT) {
        const tankBase = node.tankMassT ?? mod.tankCapacityT;
        extraFuelFromTanksT += Math.round(tankBase * sym * scl);
      }
      addCost(extraCost, mod.cost, sym);
      addCost(extraUpkeep, mod.upkeep, sym);
      continue;
    }

    // Standard single-slot categories (ftl, power, cargo, sensors, weapons)
    if (!modules[mod.category]) {
      modules[mod.category] = mod.id;
    }
    if (sym > 1) {
      extraDryMassT += (mod.dryMassT ?? 0) * (sym - 1);
      extraHullBonus += (mod.hullBonus ?? 0) * (sym - 1);
      addCost(extraCost, mod.cost, sym - 1);
      addCost(extraUpkeep, mod.upkeep, sym - 1);
    }
  }

  const hullProp = HULL_PROPULSION_DEFAULTS[hullId];
  // Spore-style editable sculptural hull block volume/mass/HP/fuel rollup
  if (tree.hullBlocks && tree.hullBlocks.length > 0) {
    const blkStats = computeSporeHullBlocksStats(tree.hullBlocks);
    extraDryMassT = Math.max(0, extraDryMassT + Math.max(0, blkStats.extraDryMassT));
    extraFuelFromTanksT += blkStats.extraFuelT;
    extraHullBonus += blkStats.extraHullBonus;
    if (blkStats.extraAlloys > 0) {
      addCost(extraCost, { alloys: blkStats.extraAlloys }, 1);
    }
  }
  // Parametric hull sculpting volume & armor cladding rollup (no delta when omitted / default 1.0 & 0)
  if (tree.hullConfig) {
    const defCfg = getDefaultHullConfig(hullId);
    const lScl = tree.hullConfig.lengthScale ?? 1.0;
    const rScl = tree.hullConfig.radiusScale ?? 1.0;
    const volDelta = lScl * rScl * rScl - 1.0;
    const armorDelta = Math.max(0, (tree.hullConfig.armorCladding ?? 0) - defCfg.armorCladding);
    if (Math.abs(volDelta) > 0.01) {
      extraDryMassT += Math.round(hullProp.baseDryMassT * volDelta * 0.45);
      extraFuelFromTanksT += Math.round(hullProp.defaultFuelMassT * volDelta * 0.35);
      extraHullBonus += Math.round(volDelta * 18);
      if (volDelta > 0) addCost(extraCost, { alloys: Math.round(volDelta * 8) }, 1);
    }
    if (armorDelta > 0) {
      const aFrac = armorDelta / 100;
      extraDryMassT += Math.round(hullProp.baseDryMassT * aFrac * 0.35);
      extraHullBonus += Math.round(aFrac * 65);
      addCost(extraCost, { alloys: Math.round(aFrac * 18), polymers: Math.round(aFrac * 6) }, 1);
    }
  }
  const baseDefaultFuel = Math.max(
    1,
    hullProp.defaultFuelMassT + extraFuelFromTanksT
  );
  const fuelMassFromTanks =
    params.propellantTanksT && Object.keys(params.propellantTanksT).length > 0
      ? Object.values(params.propellantTanksT).reduce((s, v) => s + Math.max(0, v ?? 0), 0)
      : undefined;
  const effectiveFuelMassT =
    fuelMassFromTanks !== undefined && fuelMassFromTanks > 0
      ? Math.max(1, fuelMassFromTanks)
      : params.fuelMassOverrideT !== undefined
        ? Math.max(1, params.fuelMassOverrideT)
        : baseDefaultFuel;

  const preliminary = computeShipDesignStats(
    hullId,
    modules,
    name,
    id ?? `ship-${hullId}`,
    effectiveFuelMassT,
    thrusters,
    {
      crewHomeworldGravityG: params.crewHomeworldGravityG,
      crewHomeworldGravitiesG: params.crewHomeworldGravitiesG,
      assembly: tree,
      paint: tree.paint,
      roleTemplate: params.roleTemplate,
      extraDryMassT: round2(extraDryMassT),
      extraCost,
      extraUpkeep,
      extraHullBonus: Math.round(extraHullBonus),
      heatRejectionBonus,
      extraThrusterSlots,
    }
  );

  const reconciled = reconcilePropellantTanks(
    params.propellantTanksT,
    preliminary.fuelManifest ?? [],
    effectiveFuelMassT
  );

  return {
    ...preliminary,
    propellantTanksT: reconciled.tanks,
  };
}

export interface ModeTelemetryResult {
  modeId: string;
  label: string;
  thrustN: number;
  accelRawG: number;
  accelEffG: number;
  deltaVKms: number;
  etaDays: number;
  etaLabel: string;
  burnProfile: 'brachistochrone' | 'coast';
  canLandEarth: boolean;
  isOrbitalOnly: boolean;
  starvedPropellants: GameResourceKey[];
}

export function getRequiredPropellantsForThruster(partId: string): GameResourceKey[] {
  const mod = getShipModuleById(partId);
  if (!mod?.fuelConsumption) return [];
  return Object.keys(mod.fuelConsumption).filter(
    (k) => k !== 'energy' && PROPELLANT_TANK_KEYS.includes(k as GameResourceKey)
  ) as GameResourceKey[];
}

export function computeModeTelemetry(
  design: ShipDesign,
  modeId: string | 'auto',
  distanceAU: number,
  opts?: { oneWayNoBrake?: boolean; asymmetricMass?: boolean }
): ModeTelemetryResult {
  const spec = design.propulsion;
  const fallbackKin = design.kinematics ?? deriveShipKinematics(spec ?? {
    dryMassT: 50,
    fuelMassT: 60,
    thrustN: 2_000_000,
    exhaustVelocityMs: 4_500,
    powerDrawKw: 10,
  });

  const modes = spec?.modes ?? [];
  const chosenMode =
    modeId === 'auto' || modes.length === 0
      ? null
      : modes.find((m) => m.id === modeId) ?? null;

  const singleSpec =
    chosenMode && spec
      ? {
          dryMassT: spec.dryMassT,
          fuelMassT: spec.fuelMassT,
          thrustN: chosenMode.thrustN,
          exhaustVelocityMs: chosenMode.exhaustVelocityMs,
          powerDrawKw: spec.powerDrawKw,
          isCrewed: spec.isCrewed,
          crewHomeworldGravityG: spec.crewHomeworldGravityG,
          crewHomeworldGravitiesG: spec.crewHomeworldGravitiesG,
        }
      : spec;

  const kin = singleSpec ? deriveShipKinematics(singleSpec) : fallbackKin;
  const profile = computeTransitProfile(
    Math.max(0.002, distanceAU) * AU_METERS,
    kin.initialAccelMs2,
    kin.deltaVMs,
    Boolean(opts?.oneWayNoBrake),
    opts?.asymmetricMass ? { brakeAccel: kin.finalAccelMs2 } : undefined
  );
  const etaDays = profile.etaSeconds / SECONDS_PER_DAY;
  const starved: GameResourceKey[] = [];
  if (design.propellantTanksT) {
    const reqKeys = chosenMode
      ? getRequiredPropellantsForThruster(chosenMode.id)
      : (design.fuelManifest ?? []).filter((k) => k !== 'energy' && PROPELLANT_TANK_KEYS.includes(k));
    for (const k of reqKeys) {
      if ((design.propellantTanksT[k] ?? 0) <= 0) starved.push(k);
    }
  }

  const deltaVKms = kin.deltaVKms;
  return {
    modeId: chosenMode ? chosenMode.id : 'auto',
    label: chosenMode ? (chosenMode.label ?? chosenMode.id) : 'Auto Best',
    thrustN: chosenMode ? chosenMode.thrustN : (design.totalThrustN ?? spec?.thrustN ?? 0),
    accelRawG: kin.rawInitialAccelG,
    accelEffG: kin.initialAccelG,
    deltaVKms,
    etaDays,
    etaLabel: formatEtaDuration(profile.etaSeconds),
    burnProfile: profile.regime === 'brachistochrone' ? 'brachistochrone' : 'coast',
    canLandEarth: Boolean(
      design.canEnterAtmosphere &&
        (!chosenMode?.orbitalOnly) &&
        (chosenMode ? kin.rawInitialAccelG : (design.surfaceSafeAccelG ?? kin.rawInitialAccelG)) > 1.0
    ),
    isOrbitalOnly: Boolean(chosenMode?.orbitalOnly),
    starvedPropellants: starved,
  };
}

export interface SystemReachTarget {
  bodyId: string;
  name: string;
  orbitAU: number;
  deltaAU: number;
  surfaceGravityG: number;
  etaDays: number;
  etaLabel: string;
  canLand: boolean;
  colorHex: string;
}

const REACH_COLOR_BY_TYPE: Record<string, string> = {
  terrestrial: '#38bdf8',
  moon: '#cbd5e1',
  rocky: '#f97316',
  asteroid: '#94a3b8',
  gas_giant: '#f59e0b',
  ice_giant: '#60a5fa',
  dwarf: '#a78bfa',
};

export function computeSystemReachTargets(
  design: ShipDesign,
  bodies: readonly WorldBody[],
  originBodyId: string,
  modeId: string | 'auto',
  opts?: { oneWayNoBrake?: boolean; asymmetricMass?: boolean }
): SystemReachTarget[] {
  const origin = bodies.find((b) => b.id === originBodyId) ?? bodies.find((b) => b.name === 'Earth') ?? bodies[0];
  const originAU = origin?.orbitAU ?? 1.0;

  // Prefer key primary worlds & Earth's Moon for a crisp, readable SVG diagram.
  const candidates = bodies
    .filter((b) => b.id !== origin?.id)
    .sort((a, b) => a.orbitAU - b.orbitAU);

  const selected: WorldBody[] = [];
  for (const b of candidates) {
    if (selected.length >= 6) break;
    if (!b.parentId || b.name === 'Moon' || b.name === 'Europa' || b.name === 'Titan') {
      selected.push(b);
    }
  }
  const fallbackList = selected.length > 0 ? selected : candidates.slice(0, 6);
  const surfaceSafeG = design.surfaceSafeAccelG ?? design.kinematics?.rawInitialAccelG ?? 0;

  return fallbackList.map((b) => {
    const deltaAU = Math.max(0.0026, Math.abs(b.orbitAU - originAU));
    const tel = computeModeTelemetry(design, modeId, deltaAU, opts);
    const canLand = Boolean(design.canEnterAtmosphere && surfaceSafeG > b.gravityG + 1e-4);
    const colorHex =
      b.name === 'Mars'
        ? '#f97316'
        : b.name === 'Jupiter'
          ? '#fbbf24'
          : b.name === 'Saturn'
            ? '#eab308'
            : b.name === 'Moon'
              ? '#cbd5e1'
              : REACH_COLOR_BY_TYPE[b.kind] ?? '#94a3b8';

    return {
      bodyId: b.id,
      name: b.name,
      orbitAU: b.orbitAU,
      deltaAU,
      surfaceGravityG: b.gravityG,
      etaDays: tel.etaDays,
      etaLabel: tel.etaLabel,
      canLand,
      colorHex,
    };
  });
}
