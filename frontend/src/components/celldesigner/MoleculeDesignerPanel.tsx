import React from 'react';
import { Sparkles } from 'lucide-react';
import { CodonEntry } from '../../core/celldesigner/codonEngine';
import { CustomMolecule } from '../../core/celldesigner/customMolecule';
import {
  computeGeneticTelemetry,
  GeneticConfig,
} from '../../core/celldesigner/genetics';
import { SolventType } from '../../core/celldesigner/types';
import { GeneticCodingPanel } from './GeneticCodingPanel';
import { SequenceBuilderPanel } from './SequenceBuilderPanel';

interface MoleculeDesignerPanelProps {
  solvent: SolventType;
  genetics: GeneticConfig;
  library: CustomMolecule[];
  geneBackboneId: string | null;
  geneSequenceIds: string[];
  geneBases: string[];
  codonTable: CodonEntry[];
  onChangeGenetics: (next: GeneticConfig) => void;
  onChangeGeneBackbone: (id: string | null) => void;
  onChangeGeneSequence: (ids: string[]) => void;
  onChangeGeneBases: (bases: string[]) => void;
  onChangeCodonTable: (table: CodonEntry[]) => void;
  onExpressGene: () => void;
  onOpenBuilder?: () => void;
}

export const MoleculeDesignerPanel: React.FC<MoleculeDesignerPanelProps> = React.memo(
  ({
    solvent,
    genetics,
    library,
    geneBackboneId,
    geneSequenceIds,
    geneBases,
    codonTable,
    onChangeGeneBackbone,
    onChangeGeneSequence,
    onChangeGeneBases,
    onChangeCodonTable,
    onExpressGene,
    onOpenBuilder,
  }) => {
    const tel = computeGeneticTelemetry(genetics, solvent);

    return (
      <div className="flex flex-col gap-3.5 text-slate-200 select-none">
        {/* Header Badge */}
        <div className="flex items-center justify-between bg-slate-900/75 px-3 py-2 rounded-xl border border-slate-800">
          <div>
            <div className="text-[10px] font-mono uppercase tracking-wider text-slate-400">
              Active Genetic System
            </div>
            <div className="text-xs font-mono font-bold text-cyan-300">{tel.polymerName}</div>
          </div>
          <span
            className={`px-2 py-0.5 rounded-full text-[10px] font-mono font-bold border ${
              tel.solventCompatibility >= 75
                ? 'text-emerald-300 border-emerald-500/40 bg-emerald-950/50'
                : tel.solventCompatibility >= 50
                ? 'text-amber-300 border-amber-500/40 bg-amber-950/50'
                : 'text-rose-300 border-rose-500/40 bg-rose-950/50'
            }`}
          >
            {tel.solventCompatibility}% Match
          </span>
        </div>

        {/* Genetic Coding Tool (Codon -> Protein Translator) */}
        <GeneticCodingPanel
          bases={geneBases}
          codonTable={codonTable}
          library={library}
          onChangeBases={onChangeGeneBases}
          onChangeCodonTable={onChangeCodonTable}
          onExpressGene={onExpressGene}
        />

        {/* Drag & Drop Custom Gene Builder (Backbones, Sugars & Nucleobases) */}
        <SequenceBuilderPanel
          mode="gene"
          solvent={solvent}
          library={library}
          primarySlotId={geneBackboneId}
          sequenceIds={geneSequenceIds}
          onChangePrimarySlot={onChangeGeneBackbone}
          onChangeSequence={onChangeGeneSequence}
          onOpenBuilder={onOpenBuilder}
        />

        {/* Genetic Telemetry */}
        <div className="bg-slate-900/70 p-3 rounded-xl border border-slate-800 space-y-2">
          <div className="text-[10px] font-mono uppercase tracking-wider text-purple-300 font-bold flex items-center gap-1">
            <Sparkles className="w-3 h-3" /> Genetic Chemistry Telemetry
          </div>
          <div className="grid grid-cols-2 gap-2 text-[10px] font-mono text-slate-300">
            <div className="bg-slate-950/60 px-2 py-1 rounded border border-slate-800/80">
              Fidelity: <span className="text-emerald-300 font-bold">{tel.replicationFidelity}%</span>
            </div>
            <div className="bg-slate-950/60 px-2 py-1 rounded border border-slate-800/80">
              Max Temp: <span className="text-amber-300 font-bold">{tel.thermalStabilityK} K</span>
            </div>
            <div className="bg-slate-950/60 px-2 py-1 rounded border border-slate-800/80">
              Enzyme Bonus:{' '}
              <span className="text-cyan-300 font-bold">
                {tel.enzymeBonusPct >= 0 ? `+${tel.enzymeBonusPct}%` : `${tel.enzymeBonusPct}%`}
              </span>
            </div>
            <div className="bg-slate-950/60 px-2 py-1 rounded border border-slate-800/80">
              ATP Upkeep: <span className="text-rose-300 font-bold">+{tel.atpCostDelta}/s</span>
            </div>
          </div>
        </div>
      </div>
    );
  }
);
