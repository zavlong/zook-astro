/**
 * Zook Astro: Early Space Age — Spore-Style Editable 3D Hull Blocks Engine
 *
 * Pure headless TypeScript (zero React, zero DOM, zero Three.js).
 * Manages sculptural free-form 3D hull blocks with bilateral X-mirror symmetry,
 * per-block color slots, class starting sculptures, Undo/Redo-safe immutable edits,
 * and volume-weighted mass / Hull HP / fuel volume / alloy cost rollup.
 */

import type {
  CraftAssemblyTree,
  CraftHullBlock,
  CraftPaintLivery,
  ShipClassId,
  SporeBlockColorSlot,
  SporeHullBlockCategory,
  SporeHullBlockKind,
} from './types';

export interface SporeHullBlockDef {
  kind: SporeHullBlockKind;
  category: SporeHullBlockCategory;
  label: string;
  shortLabel: string;
  defaultScale: [number, number, number];
  defaultMirrorX: boolean;
  defaultColorSlot: SporeBlockColorSlot;
  dryMassPerUnit: number;
  hullBonusPerUnit: number;
  alloyCostPerUnit: number;
  fuelVolumePerUnit: number;
}

export const SPORE_BLOCK_CATEGORIES: ReadonlyArray<{
  id: SporeHullBlockCategory;
  label: string;
}> = [
  { id: 'body', label: 'Bodies & Hulls' },
  { id: 'cockpit', label: 'Cockpits & Bridges' },
  { id: 'wing', label: 'Wings & Nacelles' },
  { id: 'trim', label: 'Nose & Trim' },
];

export const SPORE_COLOR_SLOTS: ReadonlyArray<{
  id: SporeBlockColorSlot;
  label: string;
}> = [
  { id: 'primary', label: 'Base' },
  { id: 'dark', label: 'Dark' },
  { id: 'accent', label: 'Accent' },
  { id: 'gold', label: 'Gold' },
  { id: 'glass', label: 'Glass' },
];

export const SPORE_HULL_BLOCK_DEFS: readonly SporeHullBlockDef[] = [
  {
    kind: 'body_fuselage',
    category: 'body',
    label: 'Fuselage Core',
    shortLabel: 'Fuselage',
    defaultScale: [0.95, 0.9, 1.35],
    defaultMirrorX: false,
    defaultColorSlot: 'primary',
    dryMassPerUnit: 8,
    hullBonusPerUnit: 12,
    alloyCostPerUnit: 3,
    fuelVolumePerUnit: 14,
  },
  {
    kind: 'body_saucer',
    category: 'body',
    label: 'Flying Saucer',
    shortLabel: 'Saucer',
    defaultScale: [1.35, 0.65, 1.35],
    defaultMirrorX: false,
    defaultColorSlot: 'primary',
    dryMassPerUnit: 10,
    hullBonusPerUnit: 16,
    alloyCostPerUnit: 4,
    fuelVolumePerUnit: 16,
  },
  {
    kind: 'body_pod',
    category: 'body',
    label: 'Pressure Pod',
    shortLabel: 'Pod',
    defaultScale: [0.85, 0.85, 1.05],
    defaultMirrorX: true,
    defaultColorSlot: 'primary',
    dryMassPerUnit: 5,
    hullBonusPerUnit: 8,
    alloyCostPerUnit: 2,
    fuelVolumePerUnit: 18,
  },
  {
    kind: 'body_armored_hull',
    category: 'body',
    label: 'Armored Hull',
    shortLabel: 'Armor Hull',
    defaultScale: [1.05, 0.88, 1.45],
    defaultMirrorX: false,
    defaultColorSlot: 'dark',
    dryMassPerUnit: 12,
    hullBonusPerUnit: 24,
    alloyCostPerUnit: 5,
    fuelVolumePerUnit: 10,
  },
  {
    kind: 'cockpit_fighter',
    category: 'cockpit',
    label: 'Fighter Canopy',
    shortLabel: 'Canopy',
    defaultScale: [0.78, 0.72, 1.15],
    defaultMirrorX: false,
    defaultColorSlot: 'glass',
    dryMassPerUnit: 3,
    hullBonusPerUnit: 4,
    alloyCostPerUnit: 1.5,
    fuelVolumePerUnit: 0,
  },
  {
    kind: 'cockpit_bridge',
    category: 'cockpit',
    label: 'Command Bridge',
    shortLabel: 'Bridge',
    defaultScale: [0.9, 0.85, 0.9],
    defaultMirrorX: false,
    defaultColorSlot: 'primary',
    dryMassPerUnit: 6,
    hullBonusPerUnit: 10,
    alloyCostPerUnit: 2.5,
    fuelVolumePerUnit: 0,
  },
  {
    kind: 'cockpit_cupola',
    category: 'cockpit',
    label: 'Observation Dome',
    shortLabel: 'Cupola',
    defaultScale: [0.82, 0.82, 0.82],
    defaultMirrorX: false,
    defaultColorSlot: 'glass',
    dryMassPerUnit: 4,
    hullBonusPerUnit: 5,
    alloyCostPerUnit: 2,
    fuelVolumePerUnit: 0,
  },
  {
    kind: 'wing_swept',
    category: 'wing',
    label: 'Swept Wing',
    shortLabel: 'Wing',
    defaultScale: [1.15, 0.85, 1.0],
    defaultMirrorX: true,
    defaultColorSlot: 'primary',
    dryMassPerUnit: 4,
    hullBonusPerUnit: 6,
    alloyCostPerUnit: 1.5,
    fuelVolumePerUnit: 6,
  },
  {
    kind: 'wing_tail_fin',
    category: 'wing',
    label: 'Tail Stabilizer',
    shortLabel: 'Tail Fin',
    defaultScale: [0.85, 1.0, 0.95],
    defaultMirrorX: false,
    defaultColorSlot: 'accent',
    dryMassPerUnit: 2.5,
    hullBonusPerUnit: 4,
    alloyCostPerUnit: 1,
    fuelVolumePerUnit: 0,
  },
  {
    kind: 'wing_nacelle',
    category: 'wing',
    label: 'Outrigger Nacelle',
    shortLabel: 'Nacelle',
    defaultScale: [0.85, 0.85, 1.25],
    defaultMirrorX: true,
    defaultColorSlot: 'dark',
    dryMassPerUnit: 6,
    hullBonusPerUnit: 9,
    alloyCostPerUnit: 2.5,
    fuelVolumePerUnit: 12,
  },
  {
    kind: 'nose_cone',
    category: 'trim',
    label: 'Aero Nose Cone',
    shortLabel: 'Nose',
    defaultScale: [0.85, 0.85, 1.05],
    defaultMirrorX: false,
    defaultColorSlot: 'dark',
    dryMassPerUnit: 3,
    hullBonusPerUnit: 5,
    alloyCostPerUnit: 1.2,
    fuelVolumePerUnit: 4,
  },
  {
    kind: 'trim_scoop',
    category: 'trim',
    label: 'Intake Scoop',
    shortLabel: 'Scoop',
    defaultScale: [0.82, 0.78, 0.95],
    defaultMirrorX: true,
    defaultColorSlot: 'gold',
    dryMassPerUnit: 2.5,
    hullBonusPerUnit: 3,
    alloyCostPerUnit: 1.2,
    fuelVolumePerUnit: 0,
  },
];

export const SPORE_BLOCK_DEF_BY_KIND: Record<SporeHullBlockKind, SporeHullBlockDef> = Object.fromEntries(
  SPORE_HULL_BLOCK_DEFS.map((d) => [d.kind, d])
) as Record<SporeHullBlockKind, SporeHullBlockDef>;

let blockSeq = 1;
export function nextSporeBlockId(kind: SporeHullBlockKind): string {
  blockSeq += 1;
  return `blk-${kind.split('_')[0]}-${blockSeq}`;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function clampCoord(v: number): number {
  if (!Number.isFinite(v)) return 0;
  return round2(Math.max(-3.6, Math.min(3.6, v)));
}

function clampScaleAxis(v: number): number {
  if (!Number.isFinite(v)) return 1;
  return round2(Math.max(0.25, Math.min(2.8, v)));
}

export function createDefaultSporeHull(hullId: ShipClassId): CraftHullBlock[] {
  const b = (
    id: string,
    kind: SporeHullBlockKind,
    position: [number, number, number],
    rotation: [number, number, number],
    scale: [number, number, number],
    mirrorX: boolean,
    colorSlot: SporeBlockColorSlot
  ): CraftHullBlock => ({ id, kind, position, rotation, scale, mirrorX, colorSlot });

  switch (hullId) {
    case 'corvette':
      return [
        b('hull-core', 'body_armored_hull', [0, 0, -0.02], [0, 0, 0], [1.0, 0.86, 1.55], false, 'dark'),
        b('hull-nose', 'nose_cone', [0, 0, 0.96], [0, 0, 0], [0.9, 0.78, 1.1], false, 'primary'),
        b('hull-bridge', 'cockpit_bridge', [0, 0.25, 0.16], [0, 0, 0], [0.82, 0.72, 0.92], false, 'primary'),
        b('hull-wing', 'wing_swept', [0.34, -0.06, -0.28], [0, 0, 0], [1.0, 0.8, 0.98], true, 'primary'),
        b('hull-nacelle', 'wing_nacelle', [0.58, 0.0, -0.28], [0, 0, 0], [0.84, 0.84, 1.24], true, 'dark'),
      ];
    case 'frigate':
      return [
        b('hull-core', 'body_armored_hull', [0, 0, 0], [0, 0, 0], [1.16, 0.96, 1.98], false, 'dark'),
        b('hull-nose', 'nose_cone', [0, 0, 1.24], [0, 0, 0], [1.08, 0.88, 1.15], false, 'primary'),
        b('hull-bridge', 'cockpit_bridge', [0, 0.34, -0.14], [0, 0, 0], [0.98, 0.9, 1.04], false, 'primary'),
        b('hull-nacelle', 'wing_nacelle', [0.7, -0.04, -0.42], [0, 0, 0], [0.96, 0.94, 1.4], true, 'dark'),
        b('hull-fin', 'wing_tail_fin', [0, 0.22, -0.74], [0, 0, 0], [0.88, 0.98, 1.05], false, 'accent'),
      ];
    case 'freighter':
      return [
        b('hull-core', 'body_armored_hull', [0, 0, -0.08], [0, 0, 0], [1.04, 0.86, 2.08], false, 'dark'),
        b('hull-bridge', 'cockpit_bridge', [0, 0.16, 0.94], [0, 0, 0], [0.92, 0.84, 0.85], false, 'primary'),
        b('hull-pod-f', 'body_pod', [0.52, -0.04, 0.22], [0, 0, 0], [0.76, 0.76, 1.05], true, 'primary'),
        b('hull-pod-a', 'body_pod', [0.52, -0.04, -0.58], [0, 0, 0], [0.76, 0.76, 1.05], true, 'primary'),
        b('hull-scoop', 'trim_scoop', [0, 0.26, -0.74], [0, 0, 0], [0.88, 0.74, 0.92], false, 'gold'),
      ];
    case 'colony_ark':
      return [
        b('hull-core', 'body_fuselage', [0, 0, -0.14], [0, 0, 0], [1.05, 1.0, 2.35], false, 'primary'),
        b('hull-saucer', 'body_saucer', [0, 0.02, 0.56], [0, 0, 0], [1.55, 0.9, 1.55], false, 'primary'),
        b('hull-cupola', 'cockpit_cupola', [0, 0.16, 0.56], [0, 0, 0], [0.82, 0.82, 0.82], false, 'glass'),
        b('hull-pod', 'body_pod', [0.56, -0.06, -0.72], [0, 0, 0], [0.82, 0.82, 1.24], true, 'gold'),
      ];
    case 'lander':
      return [
        b('hull-core', 'body_pod', [0, -0.06, 0], [0, 0, 0], [1.18, 0.95, 1.12], false, 'gold'),
        b('hull-cupola', 'cockpit_cupola', [0, 0.28, 0.02], [0, 0, 0], [0.84, 0.82, 0.84], false, 'glass'),
        b('hull-nacelle', 'wing_nacelle', [0.48, -0.18, 0], [0, 0, 0], [0.64, 0.72, 0.92], true, 'primary'),
        b('hull-scoop', 'trim_scoop', [0, -0.06, 0.4], [0, 0, 0], [0.62, 0.54, 0.62], false, 'dark'),
      ];
    case 'probe':
      return [
        b('hull-core', 'body_pod', [0, 0, 0], [0, 0, 0], [0.78, 0.78, 0.85], false, 'gold'),
        b('hull-nose', 'nose_cone', [0, 0, 0.46], [0, 0, 0], [0.56, 0.56, 0.75], false, 'primary'),
        b('hull-fin', 'wing_tail_fin', [0.28, 0, -0.08], [0, 0, -Math.PI / 2], [0.48, 0.62, 0.55], true, 'accent'),
      ];
    case 'ftl_vessel':
      return [
        b('hull-core', 'body_fuselage', [0, 0, 0], [0, 0, 0], [0.88, 0.84, 2.25], false, 'primary'),
        b('hull-nose', 'nose_cone', [0, 0, 1.38], [0, 0, 0], [0.78, 0.78, 1.32], false, 'dark'),
        b('hull-canopy', 'cockpit_fighter', [0, 0.24, 0.74], [0, 0, 0], [0.72, 0.68, 1.05], false, 'glass'),
        b('hull-saucer', 'body_saucer', [0, 0.04, 0.14], [0, 0, 0], [1.42, 0.6, 1.12], false, 'accent'),
        b('hull-wing', 'wing_swept', [0.3, -0.06, -0.68], [0, 0, 0], [1.14, 0.82, 1.02], true, 'primary'),
      ];
    case 'shuttle':
    default:
      return [
        b('hull-core', 'body_fuselage', [0, 0, -0.04], [0, 0, 0], [1.0, 0.9, 1.52], false, 'primary'),
        b('hull-nose', 'nose_cone', [0, -0.01, 0.92], [0, 0, 0], [0.94, 0.84, 1.02], false, 'dark'),
        b('hull-canopy', 'cockpit_fighter', [0, 0.24, 0.34], [0, 0, 0], [0.78, 0.72, 1.08], false, 'glass'),
        b('hull-wing', 'wing_swept', [0.28, -0.1, -0.26], [0, 0, 0], [1.1, 0.82, 1.04], true, 'primary'),
        b('hull-fin', 'wing_tail_fin', [0, 0.2, -0.56], [0, 0, 0], [0.88, 0.94, 0.96], false, 'accent'),
      ];
  }
}

export function ensureSporeHullBlocks(tree: CraftAssemblyTree): CraftHullBlock[] {
  return tree.hullBlocks !== undefined
    ? tree.hullBlocks
    : createDefaultSporeHull(tree.rootHullId);
}

export function createBlankSporeTree(
  hullId: ShipClassId,
  paint: CraftPaintLivery
): CraftAssemblyTree {
  return {
    rootHullId: hullId,
    nodes: [],
    paint: { ...paint },
    hullBlocks: [],
  };
}

export function addSporeHullBlock(
  tree: CraftAssemblyTree,
  input: {
    kind: SporeHullBlockKind;
    position?: [number, number, number];
    rotation?: [number, number, number];
    scale?: [number, number, number];
    mirrorX?: boolean;
    colorSlot?: SporeBlockColorSlot;
    id?: string;
  }
): { tree: CraftAssemblyTree; addedId: string } {
  const def = SPORE_BLOCK_DEF_BY_KIND[input.kind];
  const cur = ensureSporeHullBlocks(tree);
  const addedId = input.id ?? nextSporeBlockId(input.kind);
  const block: CraftHullBlock = {
    id: addedId,
    kind: input.kind,
    position: input.position
      ? [clampCoord(input.position[0]), clampCoord(input.position[1]), clampCoord(input.position[2])]
      : cur.length === 0
        ? [0, 0, 0]
        : def.defaultMirrorX
          ? [0.65, 0, -0.1]
          : [0, 0.35, 0.1],
    rotation: input.rotation ? [...input.rotation] : [0, 0, 0],
    scale: input.scale
      ? [clampScaleAxis(input.scale[0]), clampScaleAxis(input.scale[1]), clampScaleAxis(input.scale[2])]
      : [...def.defaultScale],
    mirrorX: input.mirrorX ?? def.defaultMirrorX,
    colorSlot: input.colorSlot ?? def.defaultColorSlot,
  };
  return {
    tree: { ...tree, hullBlocks: [...cur, block] },
    addedId,
  };
}

export function updateSporeHullBlock(
  tree: CraftAssemblyTree,
  blockId: string,
  patch: Partial<Pick<CraftHullBlock, 'position' | 'rotation' | 'scale' | 'mirrorX' | 'colorSlot'>>
): CraftAssemblyTree {
  const cur = ensureSporeHullBlocks(tree);
  return {
    ...tree,
    hullBlocks: cur.map((blk) => {
      if (blk.id !== blockId) return blk;
      return {
        ...blk,
        ...(patch.position
          ? {
              position: [
                clampCoord(patch.position[0]),
                clampCoord(patch.position[1]),
                clampCoord(patch.position[2]),
              ],
            }
          : {}),
        ...(patch.rotation
          ? {
              rotation: [
                round2(patch.rotation[0]),
                round2(patch.rotation[1]),
                round2(patch.rotation[2]),
              ],
            }
          : {}),
        ...(patch.scale
          ? {
              scale: [
                clampScaleAxis(patch.scale[0]),
                clampScaleAxis(patch.scale[1]),
                clampScaleAxis(patch.scale[2]),
              ],
            }
          : {}),
        ...(patch.mirrorX !== undefined ? { mirrorX: patch.mirrorX } : {}),
        ...(patch.colorSlot !== undefined ? { colorSlot: patch.colorSlot } : {}),
      };
    }),
  };
}

export function duplicateSporeHullBlock(
  tree: CraftAssemblyTree,
  blockId: string
): { tree: CraftAssemblyTree; addedId: string | null } {
  const cur = ensureSporeHullBlocks(tree);
  const src = cur.find((b) => b.id === blockId);
  if (!src) return { tree, addedId: null };
  const addedId = nextSporeBlockId(src.kind);
  const copy: CraftHullBlock = {
    ...src,
    id: addedId,
    position: [
      clampCoord(src.position[0] + (Math.abs(src.position[0]) > 0.05 ? 0.25 : 0)),
      clampCoord(src.position[1]),
      clampCoord(src.position[2] - 0.35),
    ],
    rotation: [...src.rotation],
    scale: [...src.scale],
  };
  return {
    tree: { ...tree, hullBlocks: [...cur, copy] },
    addedId,
  };
}

export function removeSporeHullBlock(
  tree: CraftAssemblyTree,
  blockId: string
): CraftAssemblyTree {
  const cur = ensureSporeHullBlocks(tree);
  if (cur.length <= 1) return tree;
  return {
    ...tree,
    hullBlocks: cur.filter((b) => b.id !== blockId),
  };
}

export function resetSporeHullBlocks(tree: CraftAssemblyTree): CraftAssemblyTree {
  return {
    ...tree,
    hullBlocks: createDefaultSporeHull(tree.rootHullId),
  };
}

/**
 * Computes structural delta stats from the player's sculpted Spore hull blocks
 * (volume-weighted across all blocks and bilateral mirror twins).
 */
export function computeSporeHullBlocksStats(
  blocks: readonly CraftHullBlock[]
): { extraDryMassT: number; extraHullBonus: number; extraFuelT: number; extraAlloys: number } {
  if (blocks.length === 0) {
    return { extraDryMassT: 0, extraHullBonus: 0, extraFuelT: 0, extraAlloys: 0 };
  }
  let rawMass = 0;
  let rawHull = 0;
  let rawFuel = 0;
  let rawAlloys = 0;

  for (const blk of blocks) {
    const def = SPORE_BLOCK_DEF_BY_KIND[blk.kind];
    if (!def) continue;
    const copies = blk.mirrorX && Math.abs(blk.position[0]) > 0.04 ? 2 : 1;
    const vol = Math.max(0.25, Math.min(8, blk.scale[0] * blk.scale[1] * blk.scale[2]));
    const volMult = Math.pow(vol, 0.72) * copies;
    rawMass += def.dryMassPerUnit * volMult;
    rawHull += def.hullBonusPerUnit * volMult;
    rawFuel += def.fuelVolumePerUnit * volMult;
    rawAlloys += def.alloyCostPerUnit * volMult;
  }

  // Subtract typical default class baseline (~26 mass / ~40 hull / ~20 fuel / ~10 alloys)
  // so default ships remain balanced while huge armored custom sculptures pay/gain fairly.
  return {
    extraDryMassT: Math.max(-8, Math.round(rawMass - 26)),
    extraHullBonus: Math.max(0, Math.round(rawHull - 40)),
    extraFuelT: Math.max(0, Math.round(rawFuel - 20)),
    extraAlloys: Math.max(0, Math.round(rawAlloys - 10)),
  };
}
