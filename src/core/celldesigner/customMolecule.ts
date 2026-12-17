import { clamp } from '../math/mathUtils';
import { SolventType } from './types';

export type ElementSymbol = 'C' | 'N' | 'O' | 'H' | 'P' | 'S' | 'B' | 'Fe' | 'Cu';

export interface ElementInfo {
  symbol: ElementSymbol;
  name: string;
  mass: number;
  valence: number;
  color: string;
  radius: number;
}

export const ELEMENT_CATALOG: Record<ElementSymbol, ElementInfo> = {
  C: { symbol: 'C', name: 'Carbon', mass: 12.01, valence: 4, color: '#334155', radius: 0.24 },
  N: { symbol: 'N', name: 'Nitrogen', mass: 14.01, valence: 3, color: '#3b82f6', radius: 0.23 },
  O: { symbol: 'O', name: 'Oxygen', mass: 16.0, valence: 2, color: '#ef4444', radius: 0.23 },
  H: { symbol: 'H', name: 'Hydrogen', mass: 1.008, valence: 1, color: '#f8fafc', radius: 0.14 },
  P: { symbol: 'P', name: 'Phosphorus', mass: 30.97, valence: 5, color: '#eab308', radius: 0.29 },
  S: { symbol: 'S', name: 'Sulfur', mass: 32.06, valence: 2, color: '#f59e0b', radius: 0.28 },
  B: { symbol: 'B', name: 'Boron', mass: 10.81, valence: 3, color: '#fb7185', radius: 0.25 },
  Fe: { symbol: 'Fe', name: 'Iron', mass: 55.85, valence: 4, color: '#f97316', radius: 0.31 },
  Cu: { symbol: 'Cu', name: 'Copper', mass: 63.55, valence: 2, color: '#22d3ee', radius: 0.31 },
};

export const ELEMENT_LIST: ElementInfo[] = Object.values(ELEMENT_CATALOG);

export interface CustomAtom {
  id: number;
  element: ElementSymbol;
  x: number;
  y: number;
  z: number;
}

export interface CustomBond {
  id: number;
  a: number;
  b: number;
  order: 1 | 2 | 3;
}

export interface CustomMolecule {
  name: string;
  nextId: number;
  atoms: CustomAtom[];
  bonds: CustomBond[];
}

export interface CustomMoleculeStats {
  formula: string;
  molecularWeight: number;
  stabilityPct: number;
  solventMatchPct: number;
  enzymeBonusPct: number;
}

export function createStarterMolecule(kind: 'blank' | 'ring' | 'cryo_amide' = 'ring'): CustomMolecule {
  if (kind === 'blank') {
    return {
      name: 'Custom Molecule',
      nextId: 2,
      atoms: [{ id: 1, element: 'C', x: 0, y: 0, z: 0 }],
      bonds: [],
    };
  }

  if (kind === 'cryo_amide') {
    return {
      name: 'Cryo-Amide Cofactor',
      nextId: 9,
      atoms: [
        { id: 1, element: 'C', x: -0.9, y: 0, z: 0 },
        { id: 2, element: 'N', x: 0.2, y: 0.65, z: 0.1 },
        { id: 3, element: 'C', x: 1.35, y: 0.0, z: 0.0 },
        { id: 4, element: 'O', x: 1.45, y: -1.15, z: -0.2 },
        { id: 5, element: 'B', x: 2.45, y: 0.75, z: 0.15 },
        { id: 6, element: 'H', x: -1.65, y: 0.55, z: 0.25 },
        { id: 7, element: 'H', x: 0.2, y: 1.55, z: 0.25 },
      ],
      bonds: [
        { id: 1, a: 1, b: 2, order: 1 },
        { id: 2, a: 2, b: 3, order: 1 },
        { id: 3, a: 3, b: 4, order: 2 },
        { id: 4, a: 3, b: 5, order: 1 },
        { id: 5, a: 1, b: 6, order: 1 },
        { id: 6, a: 2, b: 7, order: 1 },
      ],
    };
  }

  // Default: 6-membered pyrimidine-like heterocycle
  const r = 1.15;
  const ringEls: ElementSymbol[] = ['N', 'C', 'N', 'C', 'C', 'C'];
  const atoms: CustomAtom[] = ringEls.map((el, i) => {
    const a = (i / 6) * Math.PI * 2;
    return { id: i + 1, element: el, x: Math.cos(a) * r, y: Math.sin(a) * r, z: 0 };
  });
  atoms.push({ id: 7, element: 'O', x: Math.cos(Math.PI / 3) * (r + 1.05), y: Math.sin(Math.PI / 3) * (r + 1.05), z: 0.15 });
  atoms.push({ id: 8, element: 'N', x: Math.cos((4 * Math.PI) / 3) * (r + 1.05), y: Math.sin((4 * Math.PI) / 3) * (r + 1.05), z: -0.15 });

  return {
    name: 'Custom Heterocycle',
    nextId: 10,
    atoms,
    bonds: [
      { id: 1, a: 1, b: 2, order: 1 },
      { id: 2, a: 2, b: 3, order: 2 },
      { id: 3, a: 3, b: 4, order: 1 },
      { id: 4, a: 4, b: 5, order: 2 },
      { id: 5, a: 5, b: 6, order: 1 },
      { id: 6, a: 6, b: 1, order: 1 },
      { id: 7, a: 2, b: 7, order: 2 },
      { id: 8, a: 5, b: 8, order: 1 },
    ],
  };
}

export function getAtomBondOrderSum(mol: CustomMolecule, atomId: number): number {
  let sum = 0;
  for (const b of mol.bonds) {
    if (b.a === atomId || b.b === atomId) sum += b.order;
  }
  return sum;
}

export function attachAtomToTarget(
  mol: CustomMolecule,
  targetAtomId: number,
  element: ElementSymbol,
  order: 1 | 2 | 3 = 1
): CustomMolecule {
  const target = mol.atoms.find((a) => a.id === targetAtomId);
  if (!target) return mol;

  // Pick a direction away from existing neighbors
  const avgDir = { x: 0, y: 0, z: 0 };
  let neighborCount = 0;
  for (const b of mol.bonds) {
    const otherId = b.a === targetAtomId ? b.b : b.b === targetAtomId ? b.a : null;
    if (otherId !== null) {
      const other = mol.atoms.find((a) => a.id === otherId);
      if (other) {
        avgDir.x += target.x - other.x;
        avgDir.y += target.y - other.y;
        avgDir.z += target.z - other.z;
        neighborCount++;
      }
    }
  }

  let dx = 1;
  let dy = 0.4;
  let dz = 0.25;
  if (neighborCount > 0) {
    const jitter = ((mol.nextId * 1.618) % 1) - 0.5;
    dx = avgDir.x + jitter * 0.7;
    dy = avgDir.y + (((mol.nextId * 2.718) % 1) - 0.5) * 0.7;
    dz = avgDir.z + (((mol.nextId * 3.141) % 1) - 0.5) * 0.7;
  }
  const len = Math.hypot(dx, dy, dz) || 1;
  const bondLen = element === 'H' ? 0.85 : 1.15;

  const newAtomId = mol.nextId;
  const newBondId = mol.nextId + 1;

  return {
    ...mol,
    nextId: mol.nextId + 2,
    atoms: [
      ...mol.atoms,
      {
        id: newAtomId,
        element,
        x: target.x + (dx / len) * bondLen,
        y: target.y + (dy / len) * bondLen,
        z: target.z + (dz / len) * bondLen,
      },
    ],
    bonds: [...mol.bonds, { id: newBondId, a: targetAtomId, b: newAtomId, order }],
  };
}

export function saturateWithHydrogens(mol: CustomMolecule): CustomMolecule {
  let nextMol = { ...mol, atoms: [...mol.atoms], bonds: [...mol.bonds] };
  for (const atom of mol.atoms) {
    if (atom.element === 'H') continue;
    const maxV = ELEMENT_CATALOG[atom.element].valence;
    const used = getAtomBondOrderSum(nextMol, atom.id);
    const needed = Math.max(0, Math.min(4, maxV - used));
    for (let k = 0; k < needed; k++) {
      nextMol = attachAtomToTarget(nextMol, atom.id, 'H', 1);
    }
  }
  return nextMol;
}

export function computeCustomMoleculeStats(
  mol: CustomMolecule,
  solvent: SolventType
): CustomMoleculeStats {
  const counts: Partial<Record<ElementSymbol, number>> = {};
  let mw = 0;
  let valenceMatches = 0;

  for (const atom of mol.atoms) {
    counts[atom.element] = (counts[atom.element] || 0) + 1;
    mw += ELEMENT_CATALOG[atom.element].mass;
    const used = getAtomBondOrderSum(mol, atom.id);
    const targetV = ELEMENT_CATALOG[atom.element].valence;
    if (used > 0 && used <= targetV) valenceMatches += 1;
  }

  const order: ElementSymbol[] = ['C', 'H', 'N', 'O', 'P', 'S', 'B', 'Fe', 'Cu'];
  const formula = order
    .filter((el) => (counts[el] || 0) > 0)
    .map((el) => `${el}${(counts[el] || 0) > 1 ? counts[el] : ''}`)
    .join('') || '—';

  const stabilityPct =
    mol.atoms.length === 0 ? 0 : clamp(Math.round((valenceMatches / mol.atoms.length) * 100), 15, 100);

  const polarCount = (counts.O || 0) + (counts.P || 0) + (counts.N || 0);
  const cryoCount = (counts.N || 0) + (counts.B || 0) + (counts.S || 0);
  const solventMatchPct =
    solvent === 'water'
      ? clamp(Math.round(52 + polarCount * 7), 20, 100)
      : clamp(Math.round(50 + cryoCount * 8 - (counts.P || 0) * 6), 20, 100);

  const heavyAtoms = mol.atoms.filter((a) => a.element !== 'H').length;
  const hasMetal = (counts.Fe || 0) + (counts.Cu || 0) > 0;
  const enzymeBonusPct = clamp(
    Math.round(heavyAtoms * 1.4 + (hasMetal ? 8 : 0) + (stabilityPct - 60) * 0.15),
    0,
    28
  );

  return {
    formula,
    molecularWeight: Number(mw.toFixed(1)),
    stabilityPct,
    solventMatchPct,
    enzymeBonusPct,
  };
}
