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
