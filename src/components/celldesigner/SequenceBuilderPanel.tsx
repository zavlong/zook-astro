import React from 'react';
import { GripVertical, Plus, X, Dna, Atom } from 'lucide-react';
import {
  computeCustomMoleculeStats,
  CustomMolecule,
  CustomMoleculeRole,
  ROLE_LABELS,
} from '../../core/celldesigner/customMolecule';
import { SolventType } from '../../core/celldesigner/types';

interface SequenceBuilderPanelProps {
  mode: 'gene' | 'protein';
  solvent: SolventType;
  library: CustomMolecule[];
  primarySlotId: string | null; // geneBackboneId or signalingLigandId
  sequenceIds: string[]; // geneSequenceIds or proteinSequenceIds
  onChangePrimarySlot: (id: string | null) => void;
  onChangeSequence: (ids: string[]) => void;
  onOpenBuilder?: () => void;
}

const MAX_SLOTS = 6;

export const SequenceBuilderPanel: React.FC<SequenceBuilderPanelProps> = React.memo(
  ({
    mode,
    solvent,
    library,
    primarySlotId,
    sequenceIds,
    onChangePrimarySlot,
    onChangeSequence,
    onOpenBuilder,
  }) => {
    const primaryRole: CustomMoleculeRole = mode === 'gene' ? 'backbone' : 'signaling';
    const seqRole: CustomMoleculeRole = mode === 'gene' ? 'nucleobase' : 'amino_acid';

    const primaryChoices = library.filter(
      (m) => m.role === primaryRole || (mode === 'gene' && m.role === 'sugar')
    );
    const seqChoices = library.filter((m) => m.role === seqRole);
    const byId = new Map(library.map((m) => [m.id, m]));

    const handleDragStart = (e: React.DragEvent, mol: CustomMolecule) => {
      e.dataTransfer.setData('text/plain', JSON.stringify({ id: mol.id, role: mol.role }));
      e.dataTransfer.effectAllowed = 'copy';
    };

    const handleDropPrimary = (e: React.DragEvent) => {
      e.preventDefault();
      try {
        const data = JSON.parse(e.dataTransfer.getData('text/plain'));
        if ((data.role === primaryRole || (mode === 'gene' && data.role === 'sugar')) && typeof data.id === 'string') {
          onChangePrimarySlot(data.id);
        }
      } catch {}
    };

    const handleDropSequenceSlot = (e: React.DragEvent, slotIdx: number) => {
      e.preventDefault();
      try {
        const data = JSON.parse(e.dataTransfer.getData('text/plain'));
        if (data.role === seqRole && typeof data.id === 'string') {
          const next = [...sequenceIds];
          if (slotIdx < next.length) {
            next[slotIdx] = data.id;
          } else if (next.length < MAX_SLOTS) {
            next.push(data.id);
          }
          onChangeSequence(next);
        }
      } catch {}
    };

    const handleAppendSeq = (id: string) => {
      if (sequenceIds.length >= MAX_SLOTS) return;
      onChangeSequence([...sequenceIds, id]);
    };

    const primaryMol = primarySlotId ? byId.get(primarySlotId) : undefined;

    return (
      <div className="bg-slate-900/70 rounded-xl border border-slate-800 p-3 space-y-3 select-none">
        <div className="flex items-center justify-between gap-2">
          <div className="text-[10px] font-mono uppercase tracking-wider font-bold text-white flex items-center gap-1.5">
            {mode === 'gene' ? (
              <Dna className="w-3.5 h-3.5 text-purple-400" />
            ) : (
              <Atom className="w-3.5 h-3.5 text-sky-400" />
            )}
            <span>{mode === 'gene' ? 'Gene Builder' : 'Protein Builder'}</span>
          </div>
          {onOpenBuilder && (
            <button
              type="button"
              onClick={onOpenBuilder}
              className="px-2 py-0.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-mono text-[9px] font-bold flex items-center gap-1 cursor-pointer shadow-sm transition"
              title="Open 3D Molecule Builder to create or load a custom molecule"
            >
              <Plus className="w-3 h-3" />
              <span>Custom Molecule</span>
            </button>
          )}
        </div>

        {/* Draggable Palette */}
        <div className="space-y-1.5">
          <div className="text-[9px] font-mono uppercase text-slate-400">
            Your Custom {ROLE_LABELS[primaryRole].label}s &amp; {ROLE_LABELS[seqRole].label}s
          </div>
          <div className="flex flex-wrap gap-1.5">
            {[...primaryChoices, ...seqChoices].map((mol) => {
              const info = ROLE_LABELS[mol.role];
              const stats = computeCustomMoleculeStats(mol, solvent);
              return (
                <div
                  key={mol.id}
                  draggable
                  onDragStart={(e) => handleDragStart(e, mol)}
                  onClick={() =>
                    mol.role === primaryRole || (mode === 'gene' && mol.role === 'sugar')
                      ? onChangePrimarySlot(mol.id)
                      : handleAppendSeq(mol.id)
                  }
                  className="px-2 py-1 rounded-lg bg-slate-950/90 hover:bg-slate-800 border text-[10px] font-mono flex items-center gap-1 cursor-grab active:cursor-grabbing transition"
                  style={{ borderColor: `${info.color}66` }}
                  title={`Drag into ${mode === 'gene' ? 'Gene' : 'Protein'} slot (or click to add) • ${stats.formula}`}
                >
                  <GripVertical className="w-3 h-3 text-slate-500" />
                  <span
                    className="w-2 h-2 rounded-full"
                    style={{ backgroundColor: info.color }}
                  />
                  <span className="text-slate-100 font-bold truncate max-w-[110px]">{mol.name}</span>
                </div>
              );
            })}
          </div>
        </div>

        {/* Primary Slot: Backbone or Signaling Ligand */}
        <div
          onDragOver={(e) => e.preventDefault()}
          onDrop={handleDropPrimary}
          className="p-2 rounded-lg bg-slate-950/70 border border-dashed border-slate-700 flex items-center justify-between gap-2"
        >
          <span className="text-[10px] font-mono text-slate-400">
            {mode === 'gene' ? 'Backbone:' : 'Signaling Ligand:'}
          </span>
          {primaryMol ? (
            <div className="flex items-center gap-1.5 px-2 py-0.5 rounded bg-slate-900 border border-slate-700 text-[10px] font-mono text-amber-300 font-bold">
              <span>{primaryMol.name}</span>
              <button
                type="button"
                onClick={() => onChangePrimarySlot(null)}
                className="text-slate-400 hover:text-white cursor-pointer"
                aria-label="Clear slot"
              >
                <X className="w-3 h-3" />
              </button>
            </div>
          ) : (
            <span className="text-[10px] font-mono text-slate-500 italic">
              Drop {ROLE_LABELS[primaryRole].label} here
            </span>
          )}
        </div>

        {/* Sequence Drop-Zone Slots */}
        <div className="space-y-1">
          <div className="text-[9px] font-mono uppercase text-slate-400">
            {mode === 'gene' ? 'Gene Strand Sequence' : 'Polypeptide Residue Chain'} ({sequenceIds.length}/{MAX_SLOTS})
          </div>
          <div className="grid grid-cols-3 gap-1.5">
            {Array.from({ length: MAX_SLOTS }).map((_, idx) => {
              const id = sequenceIds[idx];
              const mol = id ? byId.get(id) : undefined;
              const roleColor = ROLE_LABELS[seqRole].color;
              return (
                <div
                  key={idx}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => handleDropSequenceSlot(e, idx)}
                  className={`h-9 px-1.5 rounded-lg border flex items-center justify-between text-[10px] font-mono transition ${
                    mol
                      ? 'bg-slate-900/90 border-slate-700 text-white'
                      : 'bg-slate-950/50 border-dashed border-slate-800 text-slate-600'
                  }`}
                  style={mol ? { borderColor: `${roleColor}77` } : undefined}
                >
                  {mol ? (
                    <>
                      <span className="truncate font-bold">{mol.name}</span>
                      <button
                        type="button"
                        onClick={() =>
                          onChangeSequence(sequenceIds.filter((_, sIdx) => sIdx !== idx))
                        }
                        className="text-slate-400 hover:text-rose-400 cursor-pointer flex-shrink-0 ml-1"
                        aria-label="Remove slot"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </>
                  ) : (
                    <span className="mx-auto">Slot {idx + 1}</span>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    );
  }
);
