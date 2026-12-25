import React from 'react';
import { Atom, Dna, Droplets, Thermometer, FlaskConical, Shield, Wrench, Zap } from 'lucide-react';
import {
  applyTranslationToProtein,
  translateGeneToProtein,
} from '../../core/celldesigner/codonEngine';
import {
  createStarterMolecule,
  CustomMolecule,
  CustomMoleculeRole,
  ElementSymbol,
  persistSavedMolecules,
} from '../../core/celldesigner/customMolecule';
import {
  cellDesignerApi,
  toCustomMolecule,
  toMoleculeInput,
} from '../../core/api/cellDesignerApi';
import { BuilderToolMode, CustomMoleculePanel } from './CustomMoleculePanel';
import { MoleculeDesignerPanel } from './MoleculeDesignerPanel';
import { ProteinDesignerPanel } from './ProteinDesignerPanel';
import {
  BIOCHEMISTRY_PRESETS,
  MEMBRANE_INFO,
  METABOLISM_INFO,
  POLYMER_INFO,
  SOLVENT_PROPERTIES,
} from '../../core/celldesigner/biochemistry';
import {
  BiochemistryConfig,
  BiochemistryTelemetry,
  MembraneType,
  MetabolismType,
  PolymerType,
  SolventType,
} from '../../core/celldesigner/types';

export type LeftLabTab = 'biochem' | 'dna' | 'protein' | 'custom';

interface BiochemistryPanelProps {
  activeTab: LeftLabTab;
  onChangeTab: (tab: LeftLabTab) => void;
  config: BiochemistryConfig;
  telemetry: BiochemistryTelemetry;
  localTempK: number;
  onChangeConfig: (next: BiochemistryConfig) => void;
  onSelectSolvent: (solvent: SolventType) => void;
  selectedElement: ElementSymbol;
  bondOrder: 1 | 2 | 3;
  toolMode: BuilderToolMode;
  onSelectElement: (el: ElementSymbol) => void;
  onSelectBondOrder: (order: 1 | 2 | 3) => void;
  onSelectToolMode: (tool: BuilderToolMode) => void;
}

const PIGMENT_SWATCHES = ['#38bdf8', '#22c55e', '#c084fc', '#fb923c', '#f43f5e', '#eab308', '#2dd4bf'];

export const BiochemistryPanel: React.FC<BiochemistryPanelProps> = React.memo(
  ({
    activeTab,
    onChangeTab,
    config,
    telemetry,
    localTempK,
    onChangeConfig,
    onSelectSolvent,
    selectedElement,
    bondOrder,
    toolMode,
    onSelectElement,
    onSelectBondOrder,
    onSelectToolMode,
  }) => {
    const solv = SOLVENT_PROPERTIES[config.solvent];

    return (
      <aside className="w-80 max-w-full h-full flex flex-col bg-slate-950/88 backdrop-blur-xl border-r border-slate-800/80 text-slate-200 overflow-y-auto custom-scrollbar p-4 gap-4 select-none">
        {/* Tab Switcher: Biochemistry | DNA/XNA | Protein | Builder */}
        <div className="grid grid-cols-4 gap-1 p-1 rounded-xl bg-slate-900/90 border border-slate-800">
          <button
            type="button"
            onClick={() => onChangeTab('biochem')}
            className={`px-1 py-1.5 rounded-lg font-mono text-[9px] font-bold uppercase flex items-center justify-center gap-1 transition cursor-pointer ${
              activeTab === 'biochem'
                ? 'bg-cyan-600 text-white shadow-sm'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <FlaskConical className="w-3 h-3" />
            <span>Chem</span>
          </button>
          <button
            type="button"
            onClick={() => onChangeTab('dna')}
            className={`px-1 py-1.5 rounded-lg font-mono text-[9px] font-bold uppercase flex items-center justify-center gap-1 transition cursor-pointer ${
              activeTab === 'dna'
                ? 'bg-purple-600 text-white shadow-sm'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Dna className="w-3 h-3" />
            <span>Helix</span>
          </button>
          <button
            type="button"
            onClick={() => onChangeTab('protein')}
            className={`px-1 py-1.5 rounded-lg font-mono text-[9px] font-bold uppercase flex items-center justify-center gap-1 transition cursor-pointer ${
              activeTab === 'protein'
                ? 'bg-sky-600 text-white shadow-sm'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Atom className="w-3 h-3" />
            <span>Fold</span>
          </button>
          <button
            type="button"
            onClick={() => onChangeTab('custom')}
            className={`px-1 py-1.5 rounded-lg font-mono text-[9px] font-bold uppercase flex items-center justify-center gap-1 transition cursor-pointer ${
              activeTab === 'custom'
                ? 'bg-emerald-600 text-white shadow-sm'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Wrench className="w-3 h-3" />
            <span>Build</span>
          </button>
        </div>

        {activeTab === 'dna' ? (
          <MoleculeDesignerPanel
            solvent={config.solvent}
            genetics={config.genetics}
            library={config.moleculeLibrary}
            geneBackboneId={config.geneBackboneId}
            geneSequenceIds={config.geneSequenceIds}
            geneBases={config.geneBases}
            codonTable={config.codonTable}
            onChangeGenetics={(nextGen) => onChangeConfig({ ...config, genetics: nextGen })}
            onChangeGeneBackbone={(id) => onChangeConfig({ ...config, geneBackboneId: id })}
            onChangeGeneSequence={(ids) => onChangeConfig({ ...config, geneSequenceIds: ids })}
            onChangeGeneBases={(bases) => onChangeConfig({ ...config, geneBases: bases })}
            onChangeCodonTable={(table) => onChangeConfig({ ...config, codonTable: table })}
            onExpressGene={() => {
              const res = translateGeneToProtein(config.geneBases, config.codonTable, config.moleculeLibrary);
              const folded = applyTranslationToProtein(config.protein, res);
              onChangeConfig({ ...config, protein: folded });
              onChangeTab('protein');
            }}
            onOpenBuilder={() => onChangeTab('custom')}
          />
        ) : activeTab === 'protein' ? (
          <ProteinDesignerPanel
            solvent={config.solvent}
            temperatureK={localTempK}
            protein={config.protein}
            library={config.moleculeLibrary}
            signalingLigandId={config.signalingLigandId}
            proteinSequenceIds={config.proteinSequenceIds}
            onChangeProtein={(nextProt) => onChangeConfig({ ...config, protein: nextProt })}
            onChangeSignalingLigand={(id) => onChangeConfig({ ...config, signalingLigandId: id })}
            onChangeProteinSequence={(ids) => onChangeConfig({ ...config, proteinSequenceIds: ids })}
            onOpenBuilder={() => onChangeTab('custom')}
          />
        ) : activeTab === 'custom' ? (
          <CustomMoleculePanel
            solvent={config.solvent}
            molecule={config.customMolecule}
            library={config.moleculeLibrary}
            selectedElement={selectedElement}
            bondOrder={bondOrder}
            toolMode={toolMode}
            onChangeMolecule={(nextMol: CustomMolecule) => {
              const exists = config.moleculeLibrary.some((m) => m.id === nextMol.id);
              const nextLib = exists
                ? config.moleculeLibrary.map((m) => (m.id === nextMol.id ? nextMol : m))
                : [...config.moleculeLibrary, nextMol];
              persistSavedMolecules(nextLib);
              onChangeConfig({ ...config, customMolecule: nextMol, moleculeLibrary: nextLib });
            }}
            onAddMoleculeToList={(molToAdd: CustomMolecule) => {
              const savedCopy: CustomMolecule = {
                ...molToAdd,
                id: `custom-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
                atoms: molToAdd.atoms.map((a) => ({ ...a })),
                bonds: molToAdd.bonds.map((b) => ({ ...b })),
              };
              const nextLib = [savedCopy, ...config.moleculeLibrary];
              persistSavedMolecules(nextLib);
              onChangeConfig({ ...config, customMolecule: savedCopy, moleculeLibrary: nextLib });
              void cellDesignerApi
                .createMolecule(toMoleculeInput(savedCopy))
                .then((rec) => {
                  const synced = toCustomMolecule(rec);
                  const updatedLib = nextLib.map((m) => (m.id === savedCopy.id ? synced : m));
                  persistSavedMolecules(updatedLib);
                  onChangeConfig({ ...config, customMolecule: synced, moleculeLibrary: updatedLib });
                })
                .catch(() => {});
            }}
            onRemoveFromLibrary={(id: string) => {
              const nextLib = config.moleculeLibrary.filter((m) => m.id !== id);
              if (nextLib.length === 0) return;
              persistSavedMolecules(nextLib);
              const nextCurrent =
                config.customMolecule.id === id ? nextLib[0] : config.customMolecule;
              onChangeConfig({ ...config, customMolecule: nextCurrent, moleculeLibrary: nextLib });
              if (/^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(id)) {
                void cellDesignerApi.deleteMolecule(id).catch(() => {});
              }
            }}
            onSelectFromLibrary={(mol) => onChangeConfig({ ...config, customMolecule: mol })}
            onCreateNewMolecule={(role: CustomMoleculeRole) => {
              const fresh = createStarterMolecule('blank', role);
              const nextLib = [fresh, ...config.moleculeLibrary];
              persistSavedMolecules(nextLib);
              onChangeConfig({
                ...config,
                customMolecule: fresh,
                moleculeLibrary: nextLib,
              });
              void cellDesignerApi
                .createMolecule(toMoleculeInput(fresh))
                .then((rec) => {
                  const synced = toCustomMolecule(rec);
                  const updatedLib = nextLib.map((m) => (m.id === fresh.id ? synced : m));
                  persistSavedMolecules(updatedLib);
                  onChangeConfig({ ...config, customMolecule: synced, moleculeLibrary: updatedLib });
                })
                .catch(() => {});
            }}
            onSelectElement={onSelectElement}
            onSelectBondOrder={onSelectBondOrder}
            onSelectToolMode={onSelectToolMode}
          />
        ) : (
          <>
            <div className="flex items-center justify-between border-b border-slate-800 pb-2.5">
              <div className="flex items-center gap-2">
                <FlaskConical className="w-4 h-4 text-cyan-400" />
                <h2 className="font-mono text-xs font-bold uppercase tracking-wider text-white">
                  Biochemistry Lab
                </h2>
              </div>
              <span
                className="px-2 py-0.5 rounded-full text-[10px] font-mono font-bold border"
                style={{
                  color: telemetry.statusColor,
                  borderColor: `${telemetry.statusColor}55`,
                  backgroundColor: `${telemetry.statusColor}18`,
                }}
              >
                {telemetry.status}
              </span>
            </div>

        {/* Presets */}
        <div>
          <span className="text-[10px] font-mono uppercase tracking-wider text-slate-400 block mb-1.5">
            Oceanic Archetype Presets
          </span>
          <div className="grid grid-cols-1 gap-1.5">
            {BIOCHEMISTRY_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                onClick={() => onChangeConfig({ ...preset.config })}
                className="text-left px-2.5 py-1.5 rounded-lg bg-slate-900/75 hover:bg-slate-800/90 border border-slate-800 hover:border-cyan-500/40 transition cursor-pointer"
              >
                <div className="text-[11px] font-bold text-slate-100">{preset.label}</div>
                <div className="text-[10px] font-mono text-slate-400">{preset.subtitle}</div>
              </button>
            ))}
          </div>
        </div>

        {/* Solvent Selector */}
        <div>
          <span className="text-[10px] font-mono uppercase tracking-wider text-slate-400 flex items-center gap-1.5 mb-1.5">
            <Droplets className="w-3 h-3 text-cyan-400" /> Ocean Solvent Medium
          </span>
          <div className="grid grid-cols-2 gap-2">
            {(['water', 'ammonia'] as SolventType[]).map((s) => {
              const active = config.solvent === s;
              return (
                <button
                  key={s}
                  type="button"
                  onClick={() => onSelectSolvent(s)}
                  className={`px-2.5 py-2 rounded-xl border text-left transition cursor-pointer ${
                    active
                      ? s === 'water'
                        ? 'bg-sky-950/70 border-sky-400 text-white shadow-sm shadow-sky-500/20'
                        : 'bg-purple-950/70 border-purple-400 text-white shadow-sm shadow-purple-500/20'
                      : 'bg-slate-900/60 border-slate-800 text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <div className="font-mono text-xs font-bold">
                    {s === 'water' ? 'Water (H₂O)' : 'Ammonia (NH₃)'}
                  </div>
                  <div className="text-[10px] opacity-80">
                    {s === 'water' ? '273–373 K • ε=80' : '195–245 K • ε=22'}
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Temperature & Salinity */}
        <div className="space-y-3 bg-slate-900/50 p-3 rounded-xl border border-slate-800/80">
          <div>
            <div className="flex justify-between text-[11px] font-mono mb-1">
              <span className="text-slate-300 flex items-center gap-1">
                <Thermometer className="w-3 h-3 text-amber-400" /> Ambient Temp
              </span>
              <span className="text-cyan-300 font-bold">
                {config.temperatureK} K (Local: {localTempK} K)
              </span>
            </div>
            <input
              type="range"
              min={solv.minTempK}
              max={solv.maxTempK}
              value={config.temperatureK}
              onChange={(e) =>
                onChangeConfig({ ...config, temperatureK: Number(e.target.value) })
              }
              className="w-full accent-cyan-400 cursor-pointer"
            />
          </div>

          <div>
            <div className="flex justify-between text-[11px] font-mono mb-1">
              <span className="text-slate-300">Dissolved Salinity</span>
              <span className="text-cyan-300 font-bold">{Math.round(config.salinity * 100)}%</span>
            </div>
            <input
              type="range"
              min={5}
              max={95}
              value={Math.round(config.salinity * 100)}
              onChange={(e) =>
                onChangeConfig({ ...config, salinity: Number(e.target.value) / 100 })
              }
              className="w-full accent-cyan-400 cursor-pointer"
            />
          </div>
        </div>

        {/* Membrane Chemistry */}
        <div>
          <label className="text-[10px] font-mono uppercase tracking-wider text-slate-400 block mb-1">
            Cell Membrane Chemistry
          </label>
          <select
            value={config.membrane}
            onChange={(e) =>
              onChangeConfig({ ...config, membrane: e.target.value as MembraneType })
            }
            className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-100 focus:outline-none focus:border-cyan-400"
          >
            {(Object.keys(MEMBRANE_INFO) as MembraneType[]).map((m) => (
              <option key={m} value={m}>
                {MEMBRANE_INFO[m].label}
              </option>
            ))}
          </select>
          <p className="text-[10px] text-slate-400 mt-1 leading-relaxed">
            {MEMBRANE_INFO[config.membrane].desc}
          </p>
        </div>

        {/* Metabolism */}
        <div>
          <label className="text-[10px] font-mono uppercase tracking-wider text-slate-400 block mb-1">
            Primary Metabolic Pathway
          </label>
          <select
            value={config.metabolism}
            onChange={(e) =>
              onChangeConfig({ ...config, metabolism: e.target.value as MetabolismType })
            }
            className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-100 focus:outline-none focus:border-cyan-400"
          >
            {(Object.keys(METABOLISM_INFO) as MetabolismType[]).map((m) => (
              <option key={m} value={m}>
                {METABOLISM_INFO[m].label}
              </option>
            ))}
          </select>
          <p className="text-[10px] text-slate-400 mt-1 leading-relaxed">
            {METABOLISM_INFO[config.metabolism].desc}
          </p>
        </div>

        {/* Structural Polymer */}
        <div>
          <label className="text-[10px] font-mono uppercase tracking-wider text-slate-400 block mb-1">
            Cytoskeletal Polymer
          </label>
          <select
            value={config.polymer}
            onChange={(e) =>
              onChangeConfig({ ...config, polymer: e.target.value as PolymerType })
            }
            className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-100 focus:outline-none focus:border-cyan-400"
          >
            {(Object.keys(POLYMER_INFO) as PolymerType[]).map((p) => (
              <option key={p} value={p}>
                {POLYMER_INFO[p].label}
              </option>
            ))}
          </select>
          <p className="text-[10px] text-slate-400 mt-1 leading-relaxed">
            {POLYMER_INFO[config.polymer].desc}
          </p>
        </div>

        {/* Cytoplasm Pigment */}
        <div>
          <span className="text-[10px] font-mono uppercase tracking-wider text-slate-400 block mb-1.5">
            Membrane Pigment
          </span>
          <div className="flex items-center gap-2">
            {PIGMENT_SWATCHES.map((hex) => (
              <button
                key={hex}
                type="button"
                onClick={() => onChangeConfig({ ...config, pigmentHex: hex })}
                className={`w-5 h-5 rounded-full border-2 transition cursor-pointer ${
                  config.pigmentHex === hex ? 'border-white scale-110' : 'border-transparent opacity-70 hover:opacity-100'
                }`}
                style={{ backgroundColor: hex }}
                aria-label={`Select pigment ${hex}`}
              />
            ))}
          </div>
        </div>

        {/* Live Telemetry */}
        <div className="bg-slate-900/70 p-3 rounded-xl border border-slate-800 space-y-2">
          <div className="text-[10px] font-mono uppercase tracking-wider text-cyan-400 font-bold flex items-center gap-1">
            <Zap className="w-3 h-3" /> Biochemical Telemetry
          </div>

          <TelemetryBar label="Membrane Fluidity" value={telemetry.membraneFluidity} color="bg-cyan-400" />
          <TelemetryBar label="Osmotic Stability" value={telemetry.osmoticStability} color="bg-emerald-400" />
          <TelemetryBar label="Enzyme Efficiency" value={Math.min(100, telemetry.enzymeEfficiency)} suffix={`${telemetry.enzymeEfficiency}%`} color="bg-purple-400" />

          <div className="grid grid-cols-2 gap-2 pt-1 text-[10px] font-mono text-slate-300">
            <div className="bg-slate-950/60 px-2 py-1 rounded border border-slate-800/80">
              Speed: <span className="text-white font-bold">{telemetry.maxSpeed}</span>
            </div>
            <div className="bg-slate-950/60 px-2 py-1 rounded border border-slate-800/80 flex items-center gap-1">
              <Shield className="w-3 h-3 text-slate-400" />
              Armor: <span className="text-white font-bold">{Math.round(telemetry.armorRating * 100)}%</span>
            </div>
            <div className="bg-slate-950/60 px-2 py-1 rounded border border-slate-800/80">
              Passive ATP: <span className="text-emerald-400 font-bold">+{telemetry.passiveAtpGain}/s</span>
            </div>
            <div className="bg-slate-950/60 px-2 py-1 rounded border border-slate-800/80">
              Basal Drain: <span className="text-amber-400 font-bold">-{telemetry.basalAtpDrain}/s</span>
            </div>
          </div>
        </div>
          </>
        )}
      </aside>
    );
  }
);

const TelemetryBar: React.FC<{ label: string; value: number; color: string; suffix?: string }> = ({
  label,
  value,
  color,
  suffix,
}) => (
  <div>
    <div className="flex justify-between text-[10px] font-mono text-slate-300 mb-0.5">
      <span>{label}</span>
      <span>{suffix ?? `${value}%`}</span>
    </div>
    <div className="h-1.5 w-full bg-slate-800 rounded-full overflow-hidden">
      <div className={`h-full ${color} transition-all duration-200`} style={{ width: `${Math.max(0, Math.min(100, value))}%` }} />
    </div>
  </div>
);
