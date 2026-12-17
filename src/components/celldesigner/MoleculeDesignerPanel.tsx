import React from 'react';
import { Atom, Sparkles } from 'lucide-react';
import { CodonEntry } from '../../core/celldesigner/codonEngine';
import { CustomMolecule } from '../../core/celldesigner/customMolecule';
import {
  ALPHABET_INFO,
  BACKBONE_INFO,
  BaseAlphabet,
  computeGeneticTelemetry,
  GeneticBackbone,
  GeneticConfig,
  GeneticSugar,
  SUGAR_INFO,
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
}

const BACKBONES = Object.keys(BACKBONE_INFO) as GeneticBackbone[];
const SUGARS = Object.keys(SUGAR_INFO) as GeneticSugar[];
const ALPHABETS = Object.keys(ALPHABET_INFO) as BaseAlphabet[];

function cycleValue<T>(list: T[], current: T): T {
  const idx = list.indexOf(current);
  return list[(idx + 1) % list.length];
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
    onChangeGenetics,
    onChangeGeneBackbone,
    onChangeGeneSequence,
    onChangeGeneBases,
    onChangeCodonTable,
    onExpressGene,
  }) => {
    const tel = computeGeneticTelemetry(genetics, solvent);
    const bb = BACKBONE_INFO[genetics.backbone];
    const sg = SUGAR_INFO[genetics.sugar];
    const ab = ALPHABET_INFO[genetics.baseAlphabet];

    const rungCount = 4;
    const gcRungs = Math.round(genetics.gcRatio * rungCount);
    const twistOffset = genetics.supercoilDensity * 14;

    return (
      <div className="flex flex-col gap-3.5 text-slate-200 select-none">
        {/* Header Badge */}
        <div className="flex items-center justify-between bg-slate-900/75 px-3 py-2 rounded-xl border border-slate-800">
          <div>
            <div className="text-[10px] font-mono uppercase tracking-wider text-slate-400">
              Synthesized Polymer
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

        {/* Interactive Molecular Structure Editor (SVG) */}
        <div className="bg-slate-900/65 rounded-xl border border-slate-800 p-2.5">
          <div className="flex items-center justify-between text-[10px] font-mono text-slate-400 mb-1.5">
            <span className="flex items-center gap-1 text-purple-300 font-bold">
              <Atom className="w-3 h-3" /> Interactive Structure
            </span>
            <span>Click nodes to edit</span>
          </div>

          <svg viewBox="0 0 260 176" className="w-full h-44 bg-slate-950/70 rounded-lg border border-slate-800/80">
            {/* Antiparallel Backbone Strands */}
            <path
              d={`M ${34 + twistOffset * 0.4} 16 Q ${22 - twistOffset * 0.3} 88 ${34 + twistOffset * 0.4} 160`}
              fill="none"
              stroke={bb.color}
              strokeWidth="3"
              strokeOpacity="0.65"
            />
            <path
              d={`M ${226 - twistOffset * 0.4} 16 Q ${238 + twistOffset * 0.3} 88 ${226 - twistOffset * 0.4} 160`}
              fill="none"
              stroke={bb.color}
              strokeWidth="3"
              strokeOpacity="0.65"
            />

            {Array.from({ length: rungCount }).map((_, i) => {
              const y = 30 + i * 38;
              const wave = Math.sin((i / (rungCount - 1)) * Math.PI) * twistOffset * 0.35;
              const lx = 34 - wave;
              const rx = 226 + wave;
              const pairLabel =
                i < gcRungs
                  ? ab.pairs[1 % ab.pairs.length]
                  : ab.pairs[(i + 2) % ab.pairs.length];
              const isTriple = pairLabel.includes('≡');

              return (
                <g key={i}>
                  {/* Sugar-to-Base covalent bonds */}
                  <line x1={lx + 24} y1={y} x2={104} y2={y} stroke={sg.color} strokeWidth="2" strokeOpacity="0.7" />
                  <line x1={rx - 24} y1={y} x2={156} y2={y} stroke={sg.color} strokeWidth="2" strokeOpacity="0.7" />

                  {/* Hydrogen / Coordinate Bonds (clickable rung) */}
                  <g
                    className="cursor-pointer"
                    onClick={() =>
                      onChangeGenetics({
                        ...genetics,
                        baseAlphabet: cycleValue(ALPHABETS, genetics.baseAlphabet),
                      })
                    }
                  >
                    <line
                      x1="106"
                      y1={y - 3}
                      x2="154"
                      y2={y - 3}
                      stroke="#94a3b8"
                      strokeWidth="1.5"
                      strokeDasharray="3 3"
                    />
                    <line
                      x1="106"
                      y1={y + 3}
                      x2="154"
                      y2={y + 3}
                      stroke="#94a3b8"
                      strokeWidth="1.5"
                      strokeDasharray="3 3"
                    />
                    {isTriple && (
                      <line
                        x1="106"
                        y1={y}
                        x2="154"
                        y2={y}
                        stroke="#cbd5e1"
                        strokeWidth="1.5"
                        strokeDasharray="3 3"
                      />
                    )}
                    <rect
                      x="104"
                      y={y - 10}
                      width="52"
                      height="20"
                      rx="5"
                      fill="#0f172a"
                      stroke="#475569"
                      strokeWidth="1"
                    />
                    <text
                      x="130"
                      y={y + 3.5}
                      textAnchor="middle"
                      fill="#f8fafc"
                      fontSize="9.5"
                      fontFamily="monospace"
                      fontWeight="bold"
                    >
                      {pairLabel}
                    </text>
                  </g>

                  {/* Left & Right Backbone Nodes (clickable) */}
                  <g
                    className="cursor-pointer"
                    onClick={() =>
                      onChangeGenetics({
                        ...genetics,
                        backbone: cycleValue(BACKBONES, genetics.backbone),
                      })
                    }
                  >
                    <circle cx={lx} cy={y} r="12" fill="#090d16" stroke={bb.color} strokeWidth="2" />
                    <text
                      x={lx}
                      y={y + 3}
                      textAnchor="middle"
                      fill={bb.color}
                      fontSize="7.5"
                      fontFamily="monospace"
                      fontWeight="bold"
                    >
                      {bb.short}
                    </text>
                    <circle cx={rx} cy={y} r="12" fill="#090d16" stroke={bb.color} strokeWidth="2" />
                    <text
                      x={rx}
                      y={y + 3}
                      textAnchor="middle"
                      fill={bb.color}
                      fontSize="7.5"
                      fontFamily="monospace"
                      fontWeight="bold"
                    >
                      {bb.short}
                    </text>
                  </g>

                  {/* Left & Right Sugar / Linker Nodes (clickable) */}
                  <g
                    className="cursor-pointer"
                    onClick={() =>
                      onChangeGenetics({
                        ...genetics,
                        sugar: cycleValue(SUGARS, genetics.sugar),
                      })
                    }
                  >
                    <rect
                      x={lx + 16}
                      y={y - 9}
                      width="20"
                      height="18"
                      rx={genetics.sugar === 'glycerol_gna' ? '8' : '3'}
                      fill="#0f172a"
                      stroke={sg.color}
                      strokeWidth="1.6"
                    />
                    <text
                      x={lx + 26}
                      y={y + 3}
                      textAnchor="middle"
                      fill={sg.color}
                      fontSize="7.5"
                      fontFamily="monospace"
                      fontWeight="bold"
                    >
                      {sg.ringLabel}
                    </text>
                    <rect
                      x={rx - 36}
                      y={y - 9}
                      width="20"
                      height="18"
                      rx={genetics.sugar === 'glycerol_gna' ? '8' : '3'}
                      fill="#0f172a"
                      stroke={sg.color}
                      strokeWidth="1.6"
                    />
                    <text
                      x={rx - 26}
                      y={y + 3}
                      textAnchor="middle"
                      fill={sg.color}
                      fontSize="7.5"
                      fontFamily="monospace"
                      fontWeight="bold"
                    >
                      {sg.ringLabel}
                    </text>
                  </g>
                </g>
              );
            })}
          </svg>
        </div>

        {/* Backbone Selector */}
        <div>
          <label className="text-[10px] font-mono uppercase tracking-wider text-slate-400 block mb-1">
            Polymer Backbone
          </label>
          <select
            value={genetics.backbone}
            onChange={(e) =>
              onChangeGenetics({ ...genetics, backbone: e.target.value as GeneticBackbone })
            }
            className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-100 focus:outline-none focus:border-cyan-400"
          >
            {BACKBONES.map((k) => (
              <option key={k} value={k}>
                {BACKBONE_INFO[k].label}
              </option>
            ))}
          </select>
          <p className="text-[10px] text-slate-400 mt-1 leading-snug">{bb.desc}</p>
        </div>

        {/* Sugar / Linker Selector */}
        <div>
          <label className="text-[10px] font-mono uppercase tracking-wider text-slate-400 block mb-1">
            Sugar / Linker Moiety
          </label>
          <select
            value={genetics.sugar}
            onChange={(e) =>
              onChangeGenetics({ ...genetics, sugar: e.target.value as GeneticSugar })
            }
            className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-100 focus:outline-none focus:border-cyan-400"
          >
            {SUGARS.map((k) => (
              <option key={k} value={k}>
                {SUGAR_INFO[k].label}
              </option>
            ))}
          </select>
          <p className="text-[10px] text-slate-400 mt-1 leading-snug">{sg.desc}</p>
        </div>

        {/* Base-Pairing Alphabet */}
        <div>
          <label className="text-[10px] font-mono uppercase tracking-wider text-slate-400 block mb-1">
            Nucleobase Pairing System
          </label>
          <select
            value={genetics.baseAlphabet}
            onChange={(e) =>
              onChangeGenetics({ ...genetics, baseAlphabet: e.target.value as BaseAlphabet })
            }
            className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-100 focus:outline-none focus:border-cyan-400"
          >
            {ALPHABETS.map((k) => (
              <option key={k} value={k}>
                {ALPHABET_INFO[k].label}
              </option>
            ))}
          </select>
          <p className="text-[10px] text-slate-400 mt-1 leading-snug">{ab.desc}</p>
        </div>

        {/* GC Content & Supercoiling Sliders */}
        <div className="space-y-2.5 bg-slate-900/50 p-3 rounded-xl border border-slate-800/80">
          <div>
            <div className="flex justify-between text-[11px] font-mono mb-1">
              <span className="text-slate-300">Triple-Bond (GC) Ratio</span>
              <span className="text-cyan-300 font-bold">{Math.round(genetics.gcRatio * 100)}%</span>
            </div>
            <input
              type="range"
              min={25}
              max={80}
              value={Math.round(genetics.gcRatio * 100)}
              onChange={(e) =>
                onChangeGenetics({ ...genetics, gcRatio: Number(e.target.value) / 100 })
              }
              className="w-full accent-purple-400 cursor-pointer"
            />
          </div>

          <div>
            <div className="flex justify-between text-[11px] font-mono mb-1">
              <span className="text-slate-300">Helical Supercoiling</span>
              <span className="text-cyan-300 font-bold">
                {Math.round(genetics.supercoilDensity * 100)}%
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={100}
              value={Math.round(genetics.supercoilDensity * 100)}
              onChange={(e) =>
                onChangeGenetics({ ...genetics, supercoilDensity: Number(e.target.value) / 100 })
              }
              className="w-full accent-purple-400 cursor-pointer"
            />
          </div>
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

        {/* Drag & Drop Custom Gene Builder */}
        <SequenceBuilderPanel
          mode="gene"
          solvent={solvent}
          library={library}
          primarySlotId={geneBackboneId}
          sequenceIds={geneSequenceIds}
          onChangePrimarySlot={onChangeGeneBackbone}
          onChangeSequence={onChangeGeneSequence}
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
