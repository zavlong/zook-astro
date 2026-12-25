import React from 'react';
import { ArrowRight, Code2, Play, RotateCcw, Trash2 } from 'lucide-react';
import {
  CodonEntry,
  DEFAULT_CODON_TABLE,
  DEFAULT_GENE_BASES,
  translateGeneToProtein,
} from '../../core/celldesigner/codonEngine';
import { CustomMolecule } from '../../core/celldesigner/customMolecule';

interface GeneticCodingPanelProps {
  bases: string[];
  codonTable: CodonEntry[];
  library: CustomMolecule[];
  onChangeBases: (next: string[]) => void;
  onChangeCodonTable: (next: CodonEntry[]) => void;
  onExpressGene: () => void;
}

const BASE_CHIPS = [
  { base: 'A', color: '#22c55e' },
  { base: 'T', color: '#f43f5e' },
  { base: 'G', color: '#eab308' },
  { base: 'C', color: '#38bdf8' },
];

export const GeneticCodingPanel: React.FC<GeneticCodingPanelProps> = React.memo(
  ({
    bases,
    codonTable,
    library,
    onChangeBases,
    onChangeCodonTable,
    onExpressGene,
  }) => {
    const translation = translateGeneToProtein(bases, codonTable, library);
    const customAminoAcids = library.filter((m) => m.role === 'amino_acid');

    const handleAddBase = (b: string) => {
      if (bases.length >= 24) return;
      onChangeBases([...bases, b]);
    };

    const handleAddCodon = (triplet: string) => {
      if (bases.length + 3 > 24) return;
      onChangeBases([...bases, ...triplet.split('')]);
    };

    const handleDropAminoAcidOnCodon = (e: React.DragEvent, codonStr: string) => {
      e.preventDefault();
      try {
        const data = JSON.parse(e.dataTransfer.getData('text/plain'));
        if (data.role === 'amino_acid' && typeof data.id === 'string') {
          onChangeCodonTable(
            codonTable.map((c) =>
              c.codon === codonStr ? { ...c, customAminoAcidId: data.id } : c
            )
          );
        }
      } catch {}
    };

    const handleCycleCustomAA = (codonStr: string) => {
      if (customAminoAcids.length === 0) return;
      const entry = codonTable.find((c) => c.codon === codonStr);
      if (!entry || entry.property === 'stop') return;
      const idx = entry.customAminoAcidId
        ? customAminoAcids.findIndex((a) => a.id === entry.customAminoAcidId)
        : -1;
      const nextId =
        idx + 1 < customAminoAcids.length ? customAminoAcids[idx + 1].id : undefined;
      onChangeCodonTable(
        codonTable.map((c) =>
          c.codon === codonStr ? { ...c, customAminoAcidId: nextId } : c
        )
      );
    };

    return (
      <div className="bg-slate-900/75 rounded-xl border border-slate-800 p-3 space-y-3 select-none">
        <div className="flex items-center justify-between">
          <div className="text-[10px] font-mono uppercase tracking-wider font-bold text-purple-300 flex items-center gap-1.5">
            <Code2 className="w-3.5 h-3.5" />
            <span>Genetic Coding Tool</span>
          </div>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => onChangeBases([...DEFAULT_GENE_BASES])}
              className="p-1 rounded bg-slate-950 hover:bg-slate-800 border border-slate-800 text-slate-400 hover:text-white cursor-pointer"
              title="Reset to default gene"
            >
              <RotateCcw className="w-3 h-3" />
            </button>
            <button
              type="button"
              onClick={() => onChangeBases([])}
              className="p-1 rounded bg-slate-950 hover:bg-slate-800 border border-slate-800 text-rose-400 hover:text-rose-300 cursor-pointer"
              title="Clear coding strand"
            >
              <Trash2 className="w-3 h-3" />
            </button>
          </div>
        </div>

        {/* Base & Codon Input Palette */}
        <div className="space-y-1.5">
          <div className="flex items-center gap-1.5">
            {BASE_CHIPS.map((c) => (
              <button
                key={c.base}
                type="button"
                onClick={() => handleAddBase(c.base)}
                className="flex-1 py-1 rounded-lg bg-slate-950 hover:bg-slate-800 border border-slate-700 font-mono text-xs font-extrabold cursor-pointer transition"
                style={{ color: c.color }}
                title={`Append base ${c.base}`}
              >
                +{c.base}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap gap-1">
            {codonTable.map((entry) => (
              <button
                key={entry.codon}
                type="button"
                onClick={() => handleAddCodon(entry.codon)}
                className="px-1.5 py-0.5 rounded bg-slate-950/80 hover:bg-slate-800 border border-slate-800 font-mono text-[9px] text-slate-300 cursor-pointer"
                title={`Append codon ${entry.codon} (${entry.label})`}
              >
                +{entry.codon}
              </button>
            ))}
          </div>
        </div>

        {/* Live Coding Strand -> Translated Polypeptide */}
        <div className="bg-slate-950/80 rounded-lg border border-slate-800 p-2 space-y-1.5">
          <div className="flex items-center justify-between text-[9px] font-mono text-slate-400">
            <span>Coding Strand ({bases.length} nt)</span>
            <span>{translation.codons.length} Codons</span>
          </div>
          <div className="flex flex-wrap gap-1 font-mono text-[10px]">
            {bases.length === 0 ? (
              <span className="text-slate-600 italic">Click +A/+T/+G/+C or codons above...</span>
            ) : (
              bases.map((b, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => onChangeBases(bases.filter((_, i) => i !== idx))}
                  className={`px-1 rounded bg-slate-900 hover:bg-rose-950 border border-slate-800 font-bold cursor-pointer ${
                    idx % 3 === 2 ? 'mr-1.5' : ''
                  }`}
                  title="Click to remove nucleotide"
                >
                  {b}
                </button>
              ))
            )}
          </div>

          {translation.codons.length > 0 && (
            <div className="pt-1.5 border-t border-slate-800/80 flex flex-wrap items-center gap-1">
              {translation.codons.map((c, idx) => (
                <React.Fragment key={idx}>
                  <span
                    className={`px-1.5 py-0.5 rounded text-[9px] font-mono font-bold border ${
                      c.property === 'stop'
                        ? 'bg-rose-950/70 border-rose-500/40 text-rose-300'
                        : c.customName
                        ? 'bg-emerald-950/70 border-emerald-500/40 text-emerald-300'
                        : 'bg-slate-900 border-slate-700 text-cyan-300'
                    }`}
                  >
                    {c.codon}:{c.label}
                  </span>
                  {idx < translation.codons.length - 1 && (
                    <ArrowRight className="w-2.5 h-2.5 text-slate-600" />
                  )}
                </React.Fragment>
              ))}
            </div>
          )}
        </div>

        {/* Codon Table (supports dropping/assigning custom Amino Acids) */}
        <div className="space-y-1">
          <div className="flex items-center justify-between text-[9px] font-mono text-slate-400">
            <span>Genetic Code Table (Click row to assign Custom AA)</span>
            <button
              type="button"
              onClick={() => onChangeCodonTable([...DEFAULT_CODON_TABLE])}
              className="text-cyan-400 hover:underline cursor-pointer"
            >
              Reset
            </button>
          </div>
          <div className="grid grid-cols-1 gap-1 max-h-32 overflow-y-auto custom-scrollbar">
            {codonTable.map((entry) => {
              const customAA = entry.customAminoAcidId
                ? customAminoAcids.find((a) => a.id === entry.customAminoAcidId)
                : undefined;
              return (
                <div
                  key={entry.codon}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => handleDropAminoAcidOnCodon(e, entry.codon)}
                  onClick={() => handleCycleCustomAA(entry.codon)}
                  className="px-2 py-1 rounded bg-slate-950/60 hover:bg-slate-800/80 border border-slate-800 flex items-center justify-between text-[10px] font-mono cursor-pointer"
                  title="Click or drop a custom Amino Acid here to remap this codon"
                >
                  <span className="text-purple-300 font-bold">{entry.codon}</span>
                  <span className={customAA ? 'text-emerald-300 font-bold' : 'text-slate-300'}>
                    {customAA ? `${customAA.name} (Custom)` : entry.label}
                  </span>
                </div>
              );
            })}
          </div>
        </div>

        {/* Express & Fold into 3D Protein */}
        <button
          type="button"
          onClick={onExpressGene}
          className="w-full py-2 px-3 rounded-xl bg-gradient-to-r from-purple-600 to-sky-600 hover:from-purple-500 hover:to-sky-500 text-white font-mono text-[11px] font-bold uppercase tracking-wider flex items-center justify-center gap-1.5 shadow-lg shadow-purple-600/20 cursor-pointer transition"
        >
          <Play className="w-3.5 h-3.5" />
          <span>Transcribe &amp; Fold 3D Protein</span>
        </button>
      </div>
    );
  }
);
