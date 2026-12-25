import React from 'react';
import { Atom, BookmarkPlus, Link2, Plus, RefreshCw, RotateCcw, Sparkles, Trash2 } from 'lucide-react';
import {
  computeCustomMoleculeStats,
  createFromTemplate,
  createStarterMolecule,
  CustomMolecule,
  CustomMoleculeRole,
  ELEMENT_LIST,
  ElementSymbol,
  PREEXISTING_TEMPLATES,
  relaxMolecule3D,
  ROLE_LABELS,
  saturateWithHydrogens,
} from '../../core/celldesigner/customMolecule';
import { SolventType } from '../../core/celldesigner/types';

export type BuilderToolMode = 'add' | 'replace' | 'bond' | 'delete';

interface CustomMoleculePanelProps {
  solvent: SolventType;
  molecule: CustomMolecule;
  library: CustomMolecule[];
  selectedElement: ElementSymbol;
  bondOrder: 1 | 2 | 3;
  toolMode: BuilderToolMode;
  onChangeMolecule: (next: CustomMolecule) => void;
  onAddMoleculeToList: (mol: CustomMolecule) => void;
  onRemoveFromLibrary: (id: string) => void;
  onSelectFromLibrary: (mol: CustomMolecule) => void;
  onCreateNewMolecule: (role: CustomMoleculeRole) => void;
  onSelectElement: (el: ElementSymbol) => void;
  onSelectBondOrder: (order: 1 | 2 | 3) => void;
  onSelectToolMode: (tool: BuilderToolMode) => void;
}

const ROLES: CustomMoleculeRole[] = ['backbone', 'sugar', 'nucleobase', 'amino_acid', 'signaling'];

export const CustomMoleculePanel: React.FC<CustomMoleculePanelProps> = React.memo(
  ({
    solvent,
    molecule,
    library,
    selectedElement,
    bondOrder,
    toolMode,
    onChangeMolecule,
    onAddMoleculeToList,
    onRemoveFromLibrary,
    onSelectFromLibrary,
    onCreateNewMolecule,
    onSelectElement,
    onSelectBondOrder,
    onSelectToolMode,
  }) => {
    const stats = computeCustomMoleculeStats(molecule, solvent);

    return (
      <div className="flex flex-col gap-3 text-slate-200 select-none">
        {/* Saved Molecules List & Add Molecule to List Button */}
        <div className="bg-slate-900/60 p-2.5 rounded-xl border border-slate-800 space-y-2">
          <div className="flex items-center justify-between gap-1.5">
            <span className="text-[10px] font-mono uppercase tracking-wider text-slate-300 font-bold">
              Saved Molecules ({library.length})
            </span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => onAddMoleculeToList(molecule)}
                className="px-2 py-1 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white font-mono text-[9px] font-bold flex items-center gap-1 cursor-pointer shadow-sm"
                title="Save current molecule as a new entry in the Saved Molecules list"
              >
                <BookmarkPlus className="w-3 h-3" />
                <span>Add Molecule to List</span>
              </button>
              <button
                type="button"
                onClick={() => onCreateNewMolecule(molecule.role)}
                className="px-1.5 py-1 rounded-lg bg-emerald-950/80 hover:bg-emerald-900 border border-emerald-500/40 text-emerald-300 font-mono text-[9px] font-bold cursor-pointer"
                title="Start a blank molecule"
              >
                + New
              </button>
            </div>
          </div>

          <div className="flex flex-col gap-1 max-h-28 overflow-y-auto custom-scrollbar">
            {library.map((item) => {
              const active = item.id === molecule.id;
              const rInfo = ROLE_LABELS[item.role];
              const itemStats = computeCustomMoleculeStats(item, solvent);
              return (
                <div
                  key={item.id}
                  className={`px-2 py-1 rounded-md border text-[10px] font-mono flex items-center justify-between gap-1 transition ${
                    active
                      ? 'bg-slate-800 border-cyan-400 text-white font-bold'
                      : 'bg-slate-950/70 border-slate-800 text-slate-300 hover:bg-slate-800/70'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => onSelectFromLibrary(item)}
                    className="flex items-center gap-1.5 flex-1 text-left cursor-pointer min-w-0"
                  >
                    <span className="w-2 h-2 rounded-full flex-shrink-0" style={{ backgroundColor: rInfo.color }} />
                    <span className="truncate">{item.name}</span>
                    <span className="text-[9px] text-slate-500 flex-shrink-0">{itemStats.formula}</span>
                  </button>
                  {library.length > 1 && (
                    <button
                      type="button"
                      onClick={() => onRemoveFromLibrary(item.id)}
                      className="text-slate-500 hover:text-rose-400 cursor-pointer flex-shrink-0"
                      title="Remove from saved list"
                      aria-label={`Remove ${item.name}`}
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* Molecule Role Picker */}
        <div>
          <span className="text-[10px] font-mono uppercase tracking-wider text-slate-400 block mb-1">
            Design Category (Role)
          </span>
          <div className="flex flex-wrap gap-1">
            {ROLES.map((r) => {
              const info = ROLE_LABELS[r];
              const active = molecule.role === r;
              return (
                <button
                  key={r}
                  type="button"
                  onClick={() => onChangeMolecule({ ...molecule, role: r })}
                  className={`px-2 py-1 rounded-lg border text-[9px] font-mono font-bold flex items-center gap-1 cursor-pointer transition ${
                    active
                      ? 'bg-slate-800 text-white'
                      : 'bg-slate-900/60 border-slate-800 text-slate-400 hover:text-white'
                  }`}
                  style={active ? { borderColor: info.color } : undefined}
                  title={info.desc}
                >
                  <span className="w-2 h-2 rounded-full" style={{ backgroundColor: info.color }} />
                  <span>{info.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div>
          <label className="text-[10px] font-mono uppercase tracking-wider text-slate-400 block mb-1">
            Custom Molecule Name
          </label>
          <input
            type="text"
            value={molecule.name}
            onChange={(e) => onChangeMolecule({ ...molecule, name: e.target.value })}
            className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-100 focus:outline-none focus:border-cyan-400"
          />
        </div>

        {/* Tool Mode */}
        <div>
          <span className="text-[10px] font-mono uppercase tracking-wider text-slate-400 block mb-1.5">
            3D Builder Tool (Click Atoms in 3D)
          </span>
          <div className="grid grid-cols-4 gap-1">
            <button
              type="button"
              onClick={() => onSelectToolMode('add')}
              className={`px-1.5 py-1.5 rounded-lg border font-mono text-[9px] font-bold flex items-center justify-center gap-1 cursor-pointer transition ${
                toolMode === 'add'
                  ? 'bg-emerald-600 border-emerald-400 text-white'
                  : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-white'
              }`}
              title="Attach new atom to clicked atom"
            >
              <Plus className="w-3 h-3" /> Add
            </button>
            <button
              type="button"
              onClick={() => onSelectToolMode('replace')}
              className={`px-1.5 py-1.5 rounded-lg border font-mono text-[9px] font-bold flex items-center justify-center gap-1 cursor-pointer transition ${
                toolMode === 'replace'
                  ? 'bg-amber-600 border-amber-400 text-white'
                  : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-white'
              }`}
              title="Replace clicked atom with selected element"
            >
              <RefreshCw className="w-3 h-3" /> Swap
            </button>
            <button
              type="button"
              onClick={() => onSelectToolMode('bond')}
              className={`px-1.5 py-1.5 rounded-lg border font-mono text-[9px] font-bold flex items-center justify-center gap-1 cursor-pointer transition ${
                toolMode === 'bond'
                  ? 'bg-cyan-600 border-cyan-400 text-white'
                  : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-white'
              }`}
              title="Connect two clicked atoms with a bond"
            >
              <Link2 className="w-3 h-3" /> Bond
            </button>
            <button
              type="button"
              onClick={() => onSelectToolMode('delete')}
              className={`px-1.5 py-1.5 rounded-lg border font-mono text-[9px] font-bold flex items-center justify-center gap-1 cursor-pointer transition ${
                toolMode === 'delete'
                  ? 'bg-rose-600 border-rose-400 text-white'
                  : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-white'
              }`}
              title="Delete clicked atom"
            >
              <Trash2 className="w-3 h-3" /> Del
            </button>
          </div>
        </div>

        {/* Element Palette */}
        <div>
          <span className="text-[10px] font-mono uppercase tracking-wider text-slate-400 block mb-1.5">
            Element Palette (CPK)
          </span>
          <div className="grid grid-cols-5 gap-1.5">
            {ELEMENT_LIST.map((el) => {
              const active = selectedElement === el.symbol;
              return (
                <button
                  key={el.symbol}
                  type="button"
                  onClick={() => {
                    onSelectElement(el.symbol);
                    if (toolMode === 'delete') onSelectToolMode('add');
                  }}
                  className={`py-1.5 rounded-lg border font-mono text-xs font-bold flex flex-col items-center gap-0.5 cursor-pointer transition ${
                    active
                      ? 'bg-slate-800 border-cyan-400 text-white shadow-sm shadow-cyan-500/20'
                      : 'bg-slate-900/70 border-slate-800 text-slate-400 hover:text-white'
                  }`}
                  title={`${el.name} (Valence ${el.valence})`}
                >
                  <span
                    className="w-3 h-3 rounded-full border border-white/20"
                    style={{ backgroundColor: el.color }}
                  />
                  <span>{el.symbol}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Bond Order & Auto-H */}
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1">
            {([1, 2, 3] as const).map((ord) => (
              <button
                key={ord}
                type="button"
                onClick={() => onSelectBondOrder(ord)}
                className={`px-2.5 py-1 rounded-lg border font-mono text-[10px] font-bold cursor-pointer transition ${
                  bondOrder === ord
                    ? 'bg-purple-600 border-purple-400 text-white'
                    : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-white'
                }`}
              >
                {ord === 1 ? 'Single' : ord === 2 ? 'Double' : 'Triple'}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => onChangeMolecule(saturateWithHydrogens(molecule))}
            className="px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-600 text-slate-100 font-mono text-[10px] font-bold cursor-pointer transition"
            title="Saturate open valences with Hydrogen atoms"
          >
            + Auto H
          </button>
          <button
            type="button"
            onClick={() => onChangeMolecule(relaxMolecule3D(molecule, 45))}
            className="px-2 py-1 rounded-lg bg-cyan-950/80 hover:bg-cyan-900 border border-cyan-500/50 text-cyan-200 font-mono text-[10px] font-bold cursor-pointer transition"
            title="Relax bond lengths & 3D VSEPR angles"
          >
            3D Relax
          </button>
        </div>

        {/* Preexisting Templates & Clear */}
        <div className="flex items-center gap-1.5">
          <select
            value=""
            onChange={(e) => {
              if (!e.target.value) return;
              onChangeMolecule(createFromTemplate(e.target.value, molecule.id));
            }}
            className="flex-1 bg-slate-900 border border-slate-700 rounded-lg px-2 py-1 text-[10px] font-mono text-slate-200 focus:outline-none focus:border-cyan-400"
          >
            <option value="">Load Preexisting Template...</option>
            {PREEXISTING_TEMPLATES.map((tpl) => (
              <option key={tpl.key} value={tpl.key}>
                [{ROLE_LABELS[tpl.role].label}] {tpl.name}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => onChangeMolecule(createStarterMolecule('blank', molecule.role, molecule.id))}
            className="px-2.5 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-800 text-[10px] font-mono text-rose-300 flex items-center gap-1 cursor-pointer"
          >
            <RotateCcw className="w-3 h-3" /> Clear
          </button>
        </div>

        {/* Telemetry */}
        <div className="bg-slate-900/70 p-3 rounded-xl border border-slate-800 space-y-2">
          <div className="text-[10px] font-mono uppercase tracking-wider text-emerald-300 font-bold flex items-center gap-1">
            <Sparkles className="w-3 h-3" /> Custom Molecule Telemetry
          </div>
          <div className="flex items-center justify-between text-xs font-mono bg-slate-950/70 px-2.5 py-1.5 rounded border border-slate-800">
            <span className="text-slate-400 flex items-center gap-1">
              <Atom className="w-3.5 h-3.5 text-cyan-400" /> Formula
            </span>
            <span className="text-white font-bold">{stats.formula}</span>
          </div>
          <div className="grid grid-cols-2 gap-2 text-[10px] font-mono text-slate-300">
            <div className="bg-slate-950/60 px-2 py-1 rounded border border-slate-800/80">
              Mass: <span className="text-amber-300 font-bold">{stats.molecularWeight} Da</span>
            </div>
            <div className="bg-slate-950/60 px-2 py-1 rounded border border-slate-800/80">
              Valence: <span className="text-emerald-300 font-bold">{stats.stabilityPct}%</span>
            </div>
            <div className="bg-slate-950/60 px-2 py-1 rounded border border-slate-800/80">
              Solvent Fit: <span className="text-cyan-300 font-bold">{stats.solventMatchPct}%</span>
            </div>
            <div className="bg-slate-950/60 px-2 py-1 rounded border border-slate-800/80">
              Enzyme: <span className="text-purple-300 font-bold">+{stats.enzymeBonusPct}%</span>
            </div>
          </div>
        </div>
      </div>
    );
  }
);
