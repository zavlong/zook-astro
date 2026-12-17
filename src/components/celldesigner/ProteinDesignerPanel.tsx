import React from 'react';
import { Sparkles } from 'lucide-react';
import { CustomMolecule } from '../../core/celldesigner/customMolecule';
import {
  COFACTOR_INFO,
  CofactorType,
  computeProteinTelemetry,
  PROTEIN_FOLD_INFO,
  ProteinConfig,
  ProteinFoldType,
} from '../../core/celldesigner/proteins';
import { SolventType } from '../../core/celldesigner/types';
import { SequenceBuilderPanel } from './SequenceBuilderPanel';

interface ProteinDesignerPanelProps {
  solvent: SolventType;
  temperatureK: number;
  protein: ProteinConfig;
  library: CustomMolecule[];
  signalingLigandId: string | null;
  proteinSequenceIds: string[];
  onChangeProtein: (next: ProteinConfig) => void;
  onChangeSignalingLigand: (id: string | null) => void;
  onChangeProteinSequence: (ids: string[]) => void;
  onOpenBuilder?: () => void;
}

const RIBBON_SWATCHES = ['#0ea5e9', '#a855f7', '#22c55e', '#f97316', '#f43f5e', '#eab308'];

export const ProteinDesignerPanel: React.FC<ProteinDesignerPanelProps> = React.memo(
  ({
    solvent,
    temperatureK,
    protein,
    library,
    signalingLigandId,
    proteinSequenceIds,
    onChangeProtein,
    onChangeSignalingLigand,
    onChangeProteinSequence,
    onOpenBuilder,
  }) => {
    const tel = computeProteinTelemetry(protein, solvent, temperatureK);
    const fold = PROTEIN_FOLD_INFO[protein.fold];
    const cof = COFACTOR_INFO[protein.cofactor];

    return (
      <div className="flex flex-col gap-3 text-slate-200 select-none">
        <div>
          <label className="text-[10px] font-mono uppercase tracking-wider text-slate-400 block mb-1">
            Protein Name
          </label>
          <input
            type="text"
            value={protein.name}
            onChange={(e) => onChangeProtein({ ...protein, name: e.target.value })}
            className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-100 focus:outline-none focus:border-cyan-400"
          />
        </div>

        <div>
          <label className="text-[10px] font-mono uppercase tracking-wider text-slate-400 block mb-1">
            Tertiary Fold Architecture
          </label>
          <select
            value={protein.fold}
            onChange={(e) =>
              onChangeProtein({ ...protein, fold: e.target.value as ProteinFoldType })
            }
            className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-100 focus:outline-none focus:border-cyan-400"
          >
            {(Object.keys(PROTEIN_FOLD_INFO) as ProteinFoldType[]).map((k) => (
              <option key={k} value={k}>
                {PROTEIN_FOLD_INFO[k].label}
              </option>
            ))}
          </select>
          <p className="text-[10px] text-slate-400 mt-1 leading-snug">{fold.desc}</p>
        </div>

        <div>
          <label className="text-[10px] font-mono uppercase tracking-wider text-slate-400 block mb-1">
            Prosthetic Cofactor / Active Site
          </label>
          <select
            value={protein.cofactor}
            onChange={(e) =>
              onChangeProtein({ ...protein, cofactor: e.target.value as CofactorType })
            }
            className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-100 focus:outline-none focus:border-cyan-400"
          >
            {(Object.keys(COFACTOR_INFO) as CofactorType[]).map((k) => (
              <option key={k} value={k}>
                {COFACTOR_INFO[k].label}
              </option>
            ))}
          </select>
          <p className="text-[10px] text-slate-400 mt-1 leading-snug">{cof.desc}</p>
        </div>

        <div className="space-y-2.5 bg-slate-900/50 p-3 rounded-xl border border-slate-800/80">
          <div>
            <div className="flex justify-between text-[11px] font-mono mb-1">
              <span className="text-slate-300">α-Helix Density</span>
              <span className="text-cyan-300 font-bold">{Math.round(protein.helixRatio * 100)}%</span>
            </div>
            <input
              type="range"
              min={15}
              max={90}
              value={Math.round(protein.helixRatio * 100)}
              onChange={(e) =>
                onChangeProtein({ ...protein, helixRatio: Number(e.target.value) / 100 })
              }
              className="w-full accent-cyan-400 cursor-pointer"
            />
          </div>

          <div>
            <div className="flex justify-between text-[11px] font-mono mb-1">
              <span className="text-slate-300">Disulfide Bridges (S–S)</span>
              <span className="text-amber-300 font-bold">{protein.disulfideBridges}</span>
            </div>
            <input
              type="range"
              min={0}
              max={6}
              value={protein.disulfideBridges}
              onChange={(e) =>
                onChangeProtein({ ...protein, disulfideBridges: Number(e.target.value) })
              }
              className="w-full accent-amber-400 cursor-pointer"
            />
          </div>

          <div>
            <div className="flex justify-between text-[11px] font-mono mb-1">
              <span className="text-slate-300">Hydrophobic Core</span>
              <span className="text-cyan-300 font-bold">
                {Math.round(protein.hydrophobicCore * 100)}%
              </span>
            </div>
            <input
              type="range"
              min={20}
              max={90}
              value={Math.round(protein.hydrophobicCore * 100)}
              onChange={(e) =>
                onChangeProtein({ ...protein, hydrophobicCore: Number(e.target.value) / 100 })
              }
              className="w-full accent-cyan-400 cursor-pointer"
            />
          </div>
        </div>

        <div>
          <span className="text-[10px] font-mono uppercase tracking-wider text-slate-400 block mb-1.5">
            Ribbon Color
          </span>
          <div className="flex items-center gap-2">
            {RIBBON_SWATCHES.map((hex) => (
              <button
                key={hex}
                type="button"
                onClick={() => onChangeProtein({ ...protein, ribbonColor: hex })}
                className={`w-5 h-5 rounded-full border-2 transition cursor-pointer ${
                  protein.ribbonColor === hex ? 'border-white scale-110' : 'border-transparent opacity-70 hover:opacity-100'
                }`}
                style={{ backgroundColor: hex }}
                aria-label={`Select ribbon color ${hex}`}
              />
            ))}
          </div>
        </div>

        {/* Drag & Drop Custom Protein + Signaling Builder */}
        <SequenceBuilderPanel
          mode="protein"
          solvent={solvent}
          library={library}
          primarySlotId={signalingLigandId}
          sequenceIds={proteinSequenceIds}
          onChangePrimarySlot={onChangeSignalingLigand}
          onChangeSequence={onChangeProteinSequence}
          onOpenBuilder={onOpenBuilder}
        />

        <div className="bg-slate-900/70 p-3 rounded-xl border border-slate-800 space-y-2">
          <div className="text-[10px] font-mono uppercase tracking-wider text-cyan-300 font-bold flex items-center gap-1">
            <Sparkles className="w-3 h-3" /> Protein Fold Telemetry
          </div>
          <div className="grid grid-cols-2 gap-2 text-[10px] font-mono text-slate-300">
            <div className="bg-slate-950/60 px-2 py-1 rounded border border-slate-800/80">
              Stability: <span className="text-emerald-300 font-bold">{tel.foldingStability}%</span>
            </div>
            <div className="bg-slate-950/60 px-2 py-1 rounded border border-slate-800/80">
              Catalytic: <span className="text-cyan-300 font-bold">+{tel.catalyticRate}%</span>
            </div>
            <div className="bg-slate-950/60 px-2 py-1 rounded border border-slate-800/80">
              Cryo-Flex: <span className="text-purple-300 font-bold">{tel.cryoFlexibility}%</span>
            </div>
            <div className="bg-slate-950/60 px-2 py-1 rounded border border-slate-800/80">
              Denature: <span className="text-amber-300 font-bold">{tel.maxSafeTempK} K</span>
            </div>
          </div>
        </div>
      </div>
    );
  }
);
