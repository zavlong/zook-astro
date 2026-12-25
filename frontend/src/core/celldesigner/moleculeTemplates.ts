import { attachAtomToTarget, relaxMolecule3D, saturateWithHydrogens } from './customMolecule';
import { createStarterMolecule, type CustomAtom, type CustomBond, type CustomMolecule } from './moleculeCatalog';

export function createFromTemplate(
  key: string,
  id = `mol-${key}-${Math.floor(Math.random() * 10000)}`
): CustomMolecule {
  if (key === 'phosphate') {
    return relaxMolecule3D(
      {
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
      },
      24
    );
  }
  if (key === 'pna') return createStarterMolecule('cryo_amide', 'backbone', id, 'Peptide Amide (PNA)');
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
    return relaxMolecule3D(
      {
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
      },
      20
    );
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
      mol = attachAtomToTarget(mol, mol.atoms[mol.atoms.length - 1].id, 'S', 1);
    }
    if (key === 'phenylalanine') {
      mol = attachAtomToTarget(mol, 2, 'C', 1);
      const cBeta = mol.atoms[mol.atoms.length - 1];
      const baseId = mol.nextId;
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
      mol = { ...mol, nextId: baseId + 20, atoms: [...mol.atoms, ...ringAtoms], bonds: [...mol.bonds, ...ringBonds] };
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

let inMemorySavedMolecules: CustomMolecule[] | null = null;

export function loadSavedMolecules(): CustomMolecule[] {
  if (!inMemorySavedMolecules || inMemorySavedMolecules.length === 0) {
    inMemorySavedMolecules = createStarterLibrary();
  }
  return inMemorySavedMolecules;
}

export function persistSavedMolecules(list: CustomMolecule[]): void {
  inMemorySavedMolecules = list.length > 0 ? list : createStarterLibrary();
}
