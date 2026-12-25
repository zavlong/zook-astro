import { clamp } from '../math/mathUtils';
import { SolventType } from './types';

export type ElementSymbol = 'C' | 'N' | 'O' | 'H' | 'P' | 'S' | 'B' | 'Fe' | 'Cu';

export type CustomMoleculeRole = 'backbone' | 'sugar' | 'nucleobase' | 'amino_acid' | 'signaling';

export const ROLE_LABELS: Record<CustomMoleculeRole, { label: string; color: string; desc: string }> = {
  backbone: {
    label: 'Backbone',
    color: '#eab308',
    desc: 'Structural polymer linkers for your genetic strand',
  },
  sugar: {
    label: 'Sugar',
    color: '#f97316',
    desc: 'Furanose, tetrose, or glycol linkers in the helix',
  },
  nucleobase: {
    label: 'Nucleobase',
    color: '#a855f7',
    desc: 'Information-coding rings for the Gene Builder',
  },
  amino_acid: {
    label: 'Amino Acid',
    color: '#38bdf8',
    desc: 'Residue building blocks for the Protein Builder',
  },
  signaling: {
    label: 'Signaling',
    color: '#22c55e',
    desc: 'Allosteric ligands & chemosensory messengers',
  },
};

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
  id: string;
  role: CustomMoleculeRole;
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

export interface MoleculeTemplateDef {
  key: string;
  name: string;
  role: CustomMoleculeRole;
}

export const PREEXISTING_TEMPLATES: MoleculeTemplateDef[] = [
  { key: 'adenine', name: 'Adenine (A)', role: 'nucleobase' },
  { key: 'guanine', name: 'Guanine (G)', role: 'nucleobase' },
  { key: 'cytosine', name: 'Cytosine (C)', role: 'nucleobase' },
  { key: 'thymine', name: 'Thymine (T)', role: 'nucleobase' },
  { key: 'deoxyribose', name: 'Deoxyribose (DNA)', role: 'sugar' },
  { key: 'ribose', name: 'Ribose (RNA)', role: 'sugar' },
  { key: 'glycol', name: 'Glycol (GNA)', role: 'sugar' },
  { key: 'phosphate', name: 'Phosphate (PO₄)', role: 'backbone' },
  { key: 'pna', name: 'Peptide Amide (PNA)', role: 'backbone' },
  { key: 'glycine', name: 'Glycine (Gly)', role: 'amino_acid' },
  { key: 'alanine', name: 'Alanine (Ala)', role: 'amino_acid' },
  { key: 'cysteine', name: 'Cysteine (Cys)', role: 'amino_acid' },
  { key: 'phenylalanine', name: 'Phenylalanine (Phe)', role: 'amino_acid' },
  { key: 'signal', name: 'Cryo-Messenger', role: 'signaling' },
];

export function createFromTemplate(
  key: string,
  id = `mol-${key}-${Math.floor(Math.random() * 10000)}`
): CustomMolecule {
  if (key === 'phosphate') {
    return relaxMolecule3D({
      id,
      role: 'backbone',
      name: 'Phosphate (PO₄)',
      nextId: 6,
      atoms: [
        { id: 1, element: 'P', x: 0, y: 0, z: 0 },
        { id: 2, element: 'O', x: 1.0, y: 0.5, z: 0.5 },
        { id: 3, element: 'O', x: -1.0, y: 0.5, z: -0.5 },
        { id: 4, element: 'O', x: 0.5, y: -1.0, z: -0.5 },
        { id: 5, element: 'O', x: -0.5, y: -0.5, z: 1.0 },
      ],
      bonds: [
        { id: 1, a: 1, b: 2, order: 2 },
        { id: 2, a: 1, b: 3, order: 1 },
        { id: 3, a: 1, b: 4, order: 1 },
        { id: 4, a: 1, b: 5, order: 1 },
      ],
    }, 24);
  }
  if (key === 'pna') {
    return createStarterMolecule('cryo_amide', 'backbone', id, 'Peptide Amide (PNA)');
  }
  if (key === 'deoxyribose' || key === 'ribose') {
    const isRibose = key === 'ribose';
    const mol: CustomMolecule = {
      id,
      role: 'sugar',
      name: isRibose ? 'Ribose (RNA)' : 'Deoxyribose (DNA)',
      nextId: 8,
      atoms: [
        { id: 1, element: 'O', x: 0, y: 0.95, z: 0.15 },
        { id: 2, element: 'C', x: 0.95, y: 0.25, z: -0.1 },
        { id: 3, element: 'C', x: 0.6, y: -0.9, z: 0.15 },
        { id: 4, element: 'C', x: -0.6, y: -0.9, z: -0.15 },
        { id: 5, element: 'C', x: -0.95, y: 0.25, z: 0.1 },
      ],
      bonds: [
        { id: 1, a: 1, b: 2, order: 1 },
        { id: 2, a: 2, b: 3, order: 1 },
        { id: 3, a: 3, b: 4, order: 1 },
        { id: 4, a: 4, b: 5, order: 1 },
        { id: 5, a: 5, b: 1, order: 1 },
      ],
    };
    return isRibose ? attachAtomToTarget(mol, 3, 'O', 1) : relaxMolecule3D(mol, 20);
  }
  if (key === 'glycol') {
    return relaxMolecule3D({
      id,
      role: 'sugar',
      name: 'Glycol (GNA)',
      nextId: 6,
      atoms: [
        { id: 1, element: 'O', x: -1.4, y: 0.2, z: 0.1 },
        { id: 2, element: 'C', x: -0.5, y: -0.4, z: -0.2 },
        { id: 3, element: 'C', x: 0.5, y: 0.4, z: 0.2 },
        { id: 4, element: 'O', x: 1.4, y: -0.2, z: -0.1 },
      ],
      bonds: [
        { id: 1, a: 1, b: 2, order: 1 },
        { id: 2, a: 2, b: 3, order: 1 },
        { id: 3, a: 3, b: 4, order: 1 },
      ],
    }, 20);
  }
  if (key === 'glycine' || key === 'alanine' || key === 'cysteine' || key === 'phenylalanine') {
    let mol: CustomMolecule = {
      id,
      role: 'amino_acid',
      name:
        key === 'glycine'
          ? 'Glycine (Gly)'
          : key === 'alanine'
          ? 'Alanine (Ala)'
          : key === 'cysteine'
          ? 'Cysteine (Cys)'
          : 'Phenylalanine (Phe)',
      nextId: 7,
      atoms: [
        { id: 1, element: 'N', x: -1.1, y: 0.4, z: 0.2 },
        { id: 2, element: 'C', x: 0, y: 0, z: 0 },
        { id: 3, element: 'C', x: 1.1, y: 0.4, z: -0.15 },
        { id: 4, element: 'O', x: 1.3, y: 1.45, z: -0.35 },
        { id: 5, element: 'O', x: 1.9, y: -0.4, z: 0.05 },
      ],
      bonds: [
        { id: 1, a: 1, b: 2, order: 1 },
        { id: 2, a: 2, b: 3, order: 1 },
        { id: 3, a: 3, b: 4, order: 2 },
        { id: 4, a: 3, b: 5, order: 1 },
      ],
    };
    if (key === 'alanine') mol = attachAtomToTarget(mol, 2, 'C', 1);
    if (key === 'cysteine') {
      mol = attachAtomToTarget(mol, 2, 'C', 1);
      const cBetaId = mol.atoms[mol.atoms.length - 1].id;
      mol = attachAtomToTarget(mol, cBetaId, 'S', 1);
    }
    if (key === 'phenylalanine') {
      // Attach C_beta, then a real 6-carbon alternating-double-bond phenyl ring (C9H11NO2)
      mol = attachAtomToTarget(mol, 2, 'C', 1);
      const cBeta = mol.atoms[mol.atoms.length - 1];
      const baseId = mol.nextId;
      const ringRadius = 1.15;
      // Place benzene ring extending downward from cBeta
      const ringCenters = [
        { x: 0, y: -1.15, z: 0 },
        { x: 1.0, y: -1.72, z: 0.15 },
        { x: 1.0, y: -2.87, z: 0.15 },
        { x: 0, y: -3.45, z: 0 },
        { x: -1.0, y: -2.87, z: -0.15 },
        { x: -1.0, y: -1.72, z: -0.15 },
      ];
      const ringAtoms: CustomAtom[] = ringCenters.map((p, idx) => ({
        id: baseId + idx,
        element: 'C',
        x: cBeta.x + p.x,
        y: cBeta.y + p.y,
        z: cBeta.z + p.z,
      }));
      const ringBonds: CustomBond[] = [
        { id: baseId + 10, a: cBeta.id, b: ringAtoms[0].id, order: 1 },
        { id: baseId + 11, a: ringAtoms[0].id, b: ringAtoms[1].id, order: 2 },
        { id: baseId + 12, a: ringAtoms[1].id, b: ringAtoms[2].id, order: 1 },
        { id: baseId + 13, a: ringAtoms[2].id, b: ringAtoms[3].id, order: 2 },
        { id: baseId + 14, a: ringAtoms[3].id, b: ringAtoms[4].id, order: 1 },
        { id: baseId + 15, a: ringAtoms[4].id, b: ringAtoms[5].id, order: 2 },
        { id: baseId + 16, a: ringAtoms[5].id, b: ringAtoms[0].id, order: 1 },
      ];
      mol = {
        ...mol,
        nextId: baseId + 20,
        atoms: [...mol.atoms, ...ringAtoms],
        bonds: [...mol.bonds, ...ringBonds],
      };
      void ringRadius;
    }
    return saturateWithHydrogens(mol);
  }
  if (key === 'adenine' || key === 'guanine') {
    return createStarterMolecule('ring', 'nucleobase', id, key === 'adenine' ? 'Adenine (A)' : 'Guanine (G)');
  }
  if (key === 'cytosine' || key === 'thymine') {
    return createStarterMolecule('ring', 'nucleobase', id, key === 'cytosine' ? 'Cytosine (C)' : 'Thymine (T)');
  }
  return createStarterMolecule('ring', 'signaling', id, 'Cryo-Messenger');
}

export function createStarterMolecule(
  kind: 'blank' | 'ring' | 'cryo_amide' = 'ring',
  role: CustomMoleculeRole = 'nucleobase',
  id = `mol-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
  customName?: string
): CustomMolecule {
  if (kind === 'blank') {
    return {
      id,
      role,
      name: customName ?? `Custom ${ROLE_LABELS[role].label}`,
      nextId: 2,
      atoms: [{ id: 1, element: 'C', x: 0, y: 0, z: 0 }],
      bonds: [],
    };
  }

  if (kind === 'cryo_amide') {
    return {
      id,
      role,
      name: customName ?? (role === 'amino_acid' ? 'Cryo-Glycine Analog' : role === 'signaling' ? 'Cryo-Messenger' : 'Cryo-Amide Linker'),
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
    id,
    role,
    name: customName ?? (role === 'signaling' ? 'Aromatic Signal' : 'Custom Heterocycle'),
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

export function createStarterLibrary(): CustomMolecule[] {
  return [
    createFromTemplate('phosphate', 'starter-backbone'),
    createFromTemplate('pna', 'starter-pna'),
    createFromTemplate('deoxyribose', 'starter-sugar'),
    createFromTemplate('ribose', 'starter-ribose'),
    createFromTemplate('adenine', 'starter-base'),
    createFromTemplate('guanine', 'starter-guanine'),
    createFromTemplate('cytosine', 'starter-cytosine'),
    createFromTemplate('thymine', 'starter-thymine'),
    createFromTemplate('glycine', 'starter-aa'),
    createFromTemplate('alanine', 'starter-ala'),
    createFromTemplate('cysteine', 'starter-cys'),
    createFromTemplate('phenylalanine', 'starter-phe'),
    createFromTemplate('signal', 'starter-signal'),
  ];
}

const SAVED_MOLECULES_STORAGE_KEY = 'zook_celldesigner_saved_molecules_v1';

export function loadSavedMolecules(): CustomMolecule[] {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const raw = window.localStorage.getItem(SAVED_MOLECULES_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0) {
          return parsed;
        }
      }
    }
  } catch {}
  return createStarterLibrary();
}

export function persistSavedMolecules(list: CustomMolecule[]): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(SAVED_MOLECULES_STORAGE_KEY, JSON.stringify(list));
    }
  } catch {}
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

  // Gather unit vectors from target -> existing neighbors and check bond orders
  const neighborDirs: { x: number; y: number; z: number }[] = [];
  let hasMultipleBond = order > 1;
  for (const b of mol.bonds) {
    const otherId = b.a === targetAtomId ? b.b : b.b === targetAtomId ? b.a : null;
    if (otherId !== null) {
      if (b.order > 1) hasMultipleBond = true;
      const other = mol.atoms.find((a) => a.id === otherId);
      if (other) {
        const vx = other.x - target.x;
        const vy = other.y - target.y;
        const vz = other.z - target.z;
        const l = Math.hypot(vx, vy, vz) || 1;
        neighborDirs.push({ x: vx / l, y: vy / l, z: vz / l });
      }
    }
  }

  const normalize = (x: number, y: number, z: number) => {
    const l = Math.hypot(x, y, z) || 1;
    return { x: x / l, y: y / l, z: z / l };
  };
  const cross = (a: { x: number; y: number; z: number }, b: { x: number; y: number; z: number }) => ({
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
  });

  let dir = { x: 0.85, y: 0.35, z: 0.38 };

  if (neighborDirs.length === 1) {
    const d = neighborDirs[0]; // points toward existing neighbor
    const away = { x: -d.x, y: -d.y, z: -d.z };
    if (order === 3) {
      dir = away; // Linear 180 deg
    } else {
      const ref = Math.abs(d.y) < 0.85 ? { x: 0, y: 1, z: 0 } : { x: 1, y: 0, z: 0 };
      const perp = normalize(cross(d, ref).x, cross(d, ref).y, cross(d, ref).z);
      const tilt = hasMultipleBond ? Math.PI / 3 : (70.53 * Math.PI) / 180; // 120 deg vs 109.5 deg
      dir = normalize(
        away.x * Math.cos(tilt) + perp.x * Math.sin(tilt),
        away.y * Math.cos(tilt) + perp.y * Math.sin(tilt),
        away.z * Math.cos(tilt) + perp.z * Math.sin(tilt)
      );
    }
  } else if (neighborDirs.length === 2) {
    const d1 = neighborDirs[0];
    const d2 = neighborDirs[1];
    const sumX = -(d1.x + d2.x);
    const sumY = -(d1.y + d2.y);
    const sumZ = -(d1.z + d2.z);
    const sumLen = Math.hypot(sumX, sumY, sumZ);

    // Handle collinear 180-deg neighbors where d1 + d2 ≈ 0
    const ref = Math.abs(d1.y) < 0.85 ? { x: 0, y: 1, z: 0 } : { x: 1, y: 0, z: 0 };
    const perpFallback = normalize(cross(d1, ref).x, cross(d1, ref).y, cross(d1, ref).z);
    const bis = sumLen > 0.05 ? { x: sumX / sumLen, y: sumY / sumLen, z: sumZ / sumLen } : perpFallback;

    const nRaw = cross(d1, d2);
    const nLen = Math.hypot(nRaw.x, nRaw.y, nRaw.z);
    const norm = nLen > 0.05 ? { x: nRaw.x / nLen, y: nRaw.y / nLen, z: nRaw.z / nLen } : normalize(cross(d1, bis).x, cross(d1, bis).y, cross(d1, bis).z);

    if (hasMultipleBond || target.element === 'B') {
      dir = bis; // Trigonal planar 120 deg
    } else {
      // Tetrahedral sp3: 54.75 deg above/below the plane
      const phi = (54.75 * Math.PI) / 180;
      const sign = mol.nextId % 2 === 0 ? 1 : -1;
      dir = normalize(
        bis.x * Math.cos(phi) + norm.x * Math.sin(phi) * sign,
        bis.y * Math.cos(phi) + norm.y * Math.sin(phi) * sign,
        bis.z * Math.cos(phi) + norm.z * Math.sin(phi) * sign
      );
    }
  } else if (neighborDirs.length >= 3) {
    let sx = 0;
    let sy = 0;
    let sz = 0;
    for (const d of neighborDirs) {
      sx += d.x;
      sy += d.y;
      sz += d.z;
    }
    dir = normalize(-sx, -sy, -sz);
  }

  const bondLen = element === 'H' ? 0.85 : order === 2 ? 1.05 : 1.15;
  const newAtomId = mol.nextId;
  const newBondId = mol.nextId + 1;

  const updated: CustomMolecule = {
    ...mol,
    nextId: mol.nextId + 2,
    atoms: [
      ...mol.atoms,
      {
        id: newAtomId,
        element,
        x: target.x + dir.x * bondLen,
        y: target.y + dir.y * bondLen,
        z: target.z + dir.z * bondLen,
      },
    ],
    bonds: [...mol.bonds, { id: newBondId, a: targetAtomId, b: newAtomId, order }],
  };

  return relaxMolecule3D(updated, 24);
}

/**
 * Runs a fast 3D VSEPR / force-directed relaxation so bonded lengths,
 * tetrahedral/planar angles, and non-bonded steric repulsion settle into true 3D.
 */
export function relaxMolecule3D(mol: CustomMolecule, iterations = 36): CustomMolecule {
  if (mol.atoms.length <= 1) return mol;
  const atoms = mol.atoms.map((a) => ({ ...a }));
  const idToIdx = new Map<number, number>();
  atoms.forEach((a, i) => idToIdx.set(a.id, i));

  // Build adjacency & max bond order for 1-3 VSEPR angular forces
  const adj: number[][] = atoms.map(() => []);
  const maxOrder: number[] = atoms.map(() => 1);
  const bondedPairs = new Set<string>();
  for (const b of mol.bonds) {
    const ia = idToIdx.get(b.a);
    const ib = idToIdx.get(b.b);
    if (ia !== undefined && ib !== undefined) {
      adj[ia].push(ib);
      adj[ib].push(ia);
      maxOrder[ia] = Math.max(maxOrder[ia], b.order);
      maxOrder[ib] = Math.max(maxOrder[ib], b.order);
      bondedPairs.add(`${Math.min(ia, ib)}_${Math.max(ia, ib)}`);
    }
  }

  for (let iter = 0; iter < iterations; iter++) {
    const fx = new Float64Array(atoms.length);
    const fy = new Float64Array(atoms.length);
    const fz = new Float64Array(atoms.length);

    // 1. Bond-length springs
    for (const b of mol.bonds) {
      const ia = idToIdx.get(b.a);
      const ib = idToIdx.get(b.b);
      if (ia === undefined || ib === undefined) continue;
      const a = atoms[ia];
      const bAtom = atoms[ib];
      const ideal = a.element === 'H' || bAtom.element === 'H' ? 0.85 : b.order > 1 ? 1.04 : 1.15;
      const dx = bAtom.x - a.x;
      const dy = bAtom.y - a.y;
      const dz = bAtom.z - a.z;
      const dist = Math.hypot(dx, dy, dz) || 0.001;
      const force = (dist - ideal) * 0.35;
      const ux = (dx / dist) * force;
      const uy = (dy / dist) * force;
      const uz = (dz / dist) * force;
      fx[ia] += ux;
      fy[ia] += uy;
      fz[ia] += uz;
      fx[ib] -= ux;
      fy[ib] -= uy;
      fz[ib] -= uz;
    }

    // 2. 1-3 VSEPR Angular Restoring Forces (enforces 109.5° tetrahedral vs 120° planar vs 180° linear)
    for (let c = 0; c < atoms.length; c++) {
      const nbrs = adj[c];
      if (nbrs.length < 2) continue;
      const el = atoms[c].element;
      const mOrd = maxOrder[c];
      const idealCos =
        mOrd === 3 && nbrs.length === 2
          ? -1.0 // 180° linear
          : mOrd === 2 || el === 'B'
          ? -0.5 // 120° trigonal planar
          : -1 / 3; // 109.47° tetrahedral (sp3)

      for (let p = 0; p < nbrs.length; p++) {
        for (let q = p + 1; q < nbrs.length; q++) {
          const i1 = nbrs[p];
          const i2 = nbrs[q];
          const v1x = atoms[i1].x - atoms[c].x;
          const v1y = atoms[i1].y - atoms[c].y;
          const v1z = atoms[i1].z - atoms[c].z;
          const l1 = Math.hypot(v1x, v1y, v1z) || 0.001;

          const v2x = atoms[i2].x - atoms[c].x;
          const v2y = atoms[i2].y - atoms[c].y;
          const v2z = atoms[i2].z - atoms[c].z;
          const l2 = Math.hypot(v2x, v2y, v2z) || 0.001;

          const dot = (v1x * v2x + v1y * v2y + v1z * v2z) / (l1 * l2);
          // If dot > idealCos, angle is too narrow -> push i1 and i2 apart; if dot < idealCos, pull together
          const diff = dot - idealCos;
          const sepX = atoms[i2].x - atoms[i1].x;
          const sepY = atoms[i2].y - atoms[i1].y;
          const sepZ = atoms[i2].z - atoms[i1].z;
          const sepL = Math.hypot(sepX, sepY, sepZ) || 0.001;
          const kAng = 0.24 * diff;
          fx[i1] -= (sepX / sepL) * kAng;
          fy[i1] -= (sepY / sepL) * kAng;
          fz[i1] -= (sepZ / sepL) * kAng;
          fx[i2] += (sepX / sepL) * kAng;
          fy[i2] += (sepY / sepL) * kAng;
          fz[i2] += (sepZ / sepL) * kAng;
        }
      }
    }

    // 3. Long-range non-bonded steric repulsion (skip 1-2 bonded)
    for (let i = 0; i < atoms.length; i++) {
      for (let j = i + 1; j < atoms.length; j++) {
        if (bondedPairs.has(`${i}_${j}`)) continue;
        const dx = atoms[j].x - atoms[i].x;
        const dy = atoms[j].y - atoms[i].y;
        const dz = atoms[j].z - atoms[i].z;
        const d2 = dx * dx + dy * dy + dz * dz + 0.08;
        const dist = Math.sqrt(d2);
        if (dist > 2.8) continue;
        const rep = 0.08 / d2;
        const ux = (dx / dist) * rep;
        const uy = (dy / dist) * rep;
        const uz = (dz / dist) * rep;
        fx[i] -= ux;
        fy[i] -= uy;
        fz[i] -= uz;
        fx[j] += ux;
        fy[j] += uy;
        fz[j] += uz;
      }
    }

    for (let i = 0; i < atoms.length; i++) {
      atoms[i].x += clamp(fx[i], -0.18, 0.18);
      atoms[i].y += clamp(fy[i], -0.18, 0.18);
      atoms[i].z += clamp(fz[i], -0.18, 0.18);
    }
  }

  // Re-center molecule around origin
  let cx = 0;
  let cy = 0;
  let cz = 0;
  for (const a of atoms) {
    cx += a.x;
    cy += a.y;
    cz += a.z;
  }
  cx /= atoms.length;
  cy /= atoms.length;
  cz /= atoms.length;
  for (const a of atoms) {
    a.x -= cx;
    a.y -= cy;
    a.z -= cz;
  }

  return { ...mol, atoms };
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
