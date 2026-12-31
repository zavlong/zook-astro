import {
  attachAtomToTarget,
  type ElementSymbol,
} from '../../core/celldesigner/customMolecule';
import type { BiochemistryConfig } from '../../core/celldesigner/types';
import type { BuilderToolMode } from './CustomMoleculePanel';

export interface AtomClickArgs {
  config: BiochemistryConfig;
  atomId: number;
  toolMode: BuilderToolMode;
  selectedElement: ElementSymbol;
  bondOrder: 1 | 2 | 3;
  selectedAtomId: number | null;
}

export function applyAtomClickTool({
  config,
  atomId,
  toolMode,
  selectedElement,
  bondOrder,
  selectedAtomId,
}: AtomClickArgs): { nextConfig: BiochemistryConfig | null; nextSelectedAtomId: number | null } {
  const mol = config.customMolecule;
  const wrap = (nextMol: typeof mol): BiochemistryConfig => {
    const exists = config.moleculeLibrary.some((m) => m.id === nextMol.id);
    const nextLib = exists
      ? config.moleculeLibrary.map((m) => (m.id === nextMol.id ? nextMol : m))
      : [...config.moleculeLibrary, nextMol];
    return { ...config, customMolecule: nextMol, moleculeLibrary: nextLib };
  };

  if (toolMode === 'add') {
    const nextMol = attachAtomToTarget(mol, atomId, selectedElement, bondOrder);
    return {
      nextConfig: wrap(nextMol),
      nextSelectedAtomId: nextMol.atoms[nextMol.atoms.length - 1]?.id ?? null,
    };
  }
  if (toolMode === 'replace') {
    return {
      nextConfig: wrap({
        ...mol,
        atoms: mol.atoms.map((a) => (a.id === atomId ? { ...a, element: selectedElement } : a)),
      }),
      nextSelectedAtomId: atomId,
    };
  }
  if (toolMode === 'delete') {
    if (mol.atoms.length <= 1) return { nextConfig: null, nextSelectedAtomId: selectedAtomId };
    return {
      nextConfig: wrap({
        ...mol,
        atoms: mol.atoms.filter((a) => a.id !== atomId),
        bonds: mol.bonds.filter((b) => b.a !== atomId && b.b !== atomId),
      }),
      nextSelectedAtomId: selectedAtomId === atomId ? null : selectedAtomId,
    };
  }
  if (toolMode === 'bond') {
    if (selectedAtomId === null || selectedAtomId === atomId) {
      return { nextConfig: null, nextSelectedAtomId: atomId };
    }
    const existing = mol.bonds.find(
      (b) => (b.a === selectedAtomId && b.b === atomId) || (b.a === atomId && b.b === selectedAtomId)
    );
    const nextBonds = existing
      ? mol.bonds.map((b) =>
          b.id === existing.id ? { ...b, order: ((existing.order % 3) + 1) as 1 | 2 | 3 } : b
        )
      : [...mol.bonds, { id: mol.nextId, a: selectedAtomId, b: atomId, order: bondOrder }];
    return {
      nextConfig: wrap({ ...mol, nextId: mol.nextId + 1, bonds: nextBonds }),
      nextSelectedAtomId: null,
    };
  }
  return { nextConfig: null, nextSelectedAtomId: selectedAtomId };
}
