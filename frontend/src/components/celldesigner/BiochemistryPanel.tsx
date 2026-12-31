import React from 'react';
import { Atom, Dna, FlaskConical, Shield, Wrench } from 'lucide-react';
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
import { Badge, Select, Slider, Tabs, TelemetryStat } from '../ui';
import { CellUnlockBadgesSection } from './CellUnlockBadges';
import { BuilderToolMode, CustomMoleculePanel } from './CustomMoleculePanel';
import { MoleculeDesignerPanel } from './MoleculeDesignerPanel';
import { ProteinDesignerPanel } from './ProteinDesignerPanel';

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

const LAB_TABS = [
  { id: 'biochem' as const, label: 'Chem', icon: <FlaskConical /> },
  { id: 'dna' as const, label: 'Helix', icon: <Dna /> },
  { id: 'protein' as const, label: 'Fold', icon: <Atom /> },
  { id: 'custom' as const, label: 'Build', icon: <Wrench /> },
];

const MEMBRANE_OPTIONS = (Object.keys(MEMBRANE_INFO) as MembraneType[]).map((m) => ({
  value: m,
  label: MEMBRANE_INFO[m].label,
}));

const METABOLISM_OPTIONS = (Object.keys(METABOLISM_INFO) as MetabolismType[]).map((m) => ({
  value: m,
  label: METABOLISM_INFO[m].label,
}));

const POLYMER_OPTIONS = (Object.keys(POLYMER_INFO) as PolymerType[]).map((p) => ({
  value: p,
  label: POLYMER_INFO[p].label,
}));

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
      <div className="flex flex-col gap-4 select-none text-ink">
        <Tabs
          aria-label="Cell biochemistry lab tabs"
          items={LAB_TABS}
          value={activeTab}
          onChange={onChangeTab}
          className="w-full justify-between"
        />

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
              const nextCurrent = config.customMolecule.id === id ? nextLib[0] : config.customMolecule;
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
              onChangeConfig({ ...config, customMolecule: fresh, moleculeLibrary: nextLib });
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
          <div className="flex flex-col gap-4">
            <div className="flex items-center justify-between gap-2">
              <span className="zk-label">Homeostasis</span>
              <Badge
                tone={
                  telemetry.membraneFluidity < 35 || telemetry.osmoticStability < 35
                    ? 'warn'
                    : 'ok'
                }
                dot
              >
                {telemetry.status}
              </Badge>
            </div>

            <section className="flex flex-col gap-2">
              <h3 className="zk-label">Oceanic Archetypes</h3>
              <div className="divide-y divide-line border border-line rounded-sm overflow-hidden">
                {BIOCHEMISTRY_PRESETS.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => onChangeConfig({ ...preset.config })}
                    className="w-full text-left px-3 py-2 bg-surface-2/60 hover:bg-surface-3 transition cursor-pointer"
                  >
                    <div className="text-xs font-medium text-ink">{preset.label}</div>
                    <div className="text-[11px] font-mono text-ink-3">{preset.subtitle}</div>
                  </button>
                ))}
              </div>
            </section>

            <section className="flex flex-col gap-2 pt-3 border-t border-line">
              <h3 className="zk-label">Solvent Medium</h3>
              <div className="grid grid-cols-2 gap-2">
                {(['water', 'ammonia'] as SolventType[]).map((s) => {
                  const active = config.solvent === s;
                  return (
                    <button
                      key={s}
                      type="button"
                      onClick={() => onSelectSolvent(s)}
                      className={`px-2.5 py-2 rounded-sm border text-left transition cursor-pointer ${
                        active
                          ? 'bg-accent-soft border-accent text-ink'
                          : 'bg-surface-2 border-line text-ink-2 hover:text-ink hover:border-line-strong'
                      }`}
                    >
                      <div className="font-mono text-xs font-medium">
                        {s === 'water' ? 'Water (H₂O)' : 'Ammonia (NH₃)'}
                      </div>
                      <div className="zk-num text-[10px] text-ink-3">
                        {s === 'water' ? '273–373 K · ε=80' : '195–245 K · ε=22'}
                      </div>
                    </button>
                  );
                })}
              </div>
            </section>

            <section className="flex flex-col gap-3 pt-3 border-t border-line">
              <Slider
                label="Ambient temperature"
                min={solv.minTempK}
                max={solv.maxTempK}
                value={config.temperatureK}
                unit="K"
                hint={`Local cell temperature: ${localTempK} K`}
                onChange={(temperatureK) => onChangeConfig({ ...config, temperatureK })}
              />
              <Slider
                label="Dissolved salinity"
                min={5}
                max={95}
                value={Math.round(config.salinity * 100)}
                unit="%"
                onChange={(pct) => onChangeConfig({ ...config, salinity: pct / 100 })}
              />
            </section>

            <section className="flex flex-col gap-3 pt-3 border-t border-line">
              <Select
                label="Cell membrane chemistry"
                size="sm"
                options={MEMBRANE_OPTIONS}
                value={config.membrane}
                hint={MEMBRANE_INFO[config.membrane].desc}
                onChange={(membrane) => onChangeConfig({ ...config, membrane })}
              />
              <Select
                label="Primary metabolic pathway"
                size="sm"
                options={METABOLISM_OPTIONS}
                value={config.metabolism}
                hint={METABOLISM_INFO[config.metabolism].desc}
                onChange={(metabolism) => onChangeConfig({ ...config, metabolism })}
              />
              <Select
                label="Cytoskeletal polymer"
                size="sm"
                options={POLYMER_OPTIONS}
                value={config.polymer}
                hint={POLYMER_INFO[config.polymer].desc}
                onChange={(polymer) => onChangeConfig({ ...config, polymer })}
              />
            </section>

            <section className="flex flex-col gap-2 pt-3 border-t border-line">
              <span className="zk-label">Membrane Pigment</span>
              <div className="flex items-center gap-2">
                {PIGMENT_SWATCHES.map((hex) => (
                  <button
                    key={hex}
                    type="button"
                    onClick={() => onChangeConfig({ ...config, pigmentHex: hex })}
                    className={`w-5 h-5 rounded-full border-2 transition cursor-pointer ${
                      config.pigmentHex === hex
                        ? 'border-ink scale-110'
                        : 'border-transparent opacity-70 hover:opacity-100'
                    }`}
                    style={{ backgroundColor: hex }}
                    aria-label={`Select pigment ${hex}`}
                  />
                ))}
              </div>
            </section>

            <section className="flex flex-col gap-2.5 pt-3 border-t border-line">
              <h3 className="zk-label">Biochemical Telemetry</h3>
              <TelemetryBar label="Membrane fluidity" value={telemetry.membraneFluidity} />
              <TelemetryBar label="Osmotic stability" value={telemetry.osmoticStability} />
              <TelemetryBar
                label="Enzyme efficiency"
                value={Math.min(100, telemetry.enzymeEfficiency)}
                suffix={`${telemetry.enzymeEfficiency}%`}
              />
              <div className="grid grid-cols-2 gap-3 pt-1">
                <TelemetryStat label="Speed" value={telemetry.maxSpeed} size="sm" />
                <TelemetryStat
                  label="Armor"
                  value={`${Math.round(telemetry.armorRating * 100)}%`}
                  size="sm"
                  hint={<Shield className="size-3 inline" />}
                />
                <TelemetryStat
                  label="Passive ATP"
                  value={`+${telemetry.passiveAtpGain}`}
                  unit="/s"
                  size="sm"
                  tone="ok"
                />
                <TelemetryStat
                  label="Basal drain"
                  value={`−${telemetry.basalAtpDrain}`}
                  unit="/s"
                  size="sm"
                  tone="warn"
                />
              </div>
            </section>

            <CellUnlockBadgesSection />
          </div>
        )}
      </div>
    );
  }
);

const TelemetryBar: React.FC<{ label: string; value: number; suffix?: string }> = ({
  label,
  value,
  suffix,
}) => (
  <div>
    <div className="flex justify-between text-[11px] font-mono text-ink-2 mb-1">
      <span>{label}</span>
      <span className="zk-num text-ink">{suffix ?? `${value}%`}</span>
    </div>
    <div className="h-1.5 w-full bg-surface-3 rounded-full overflow-hidden">
      <div
        className="h-full bg-accent transition-all duration-200"
        style={{ width: `${Math.max(0, Math.min(100, value))}%` }}
      />
    </div>
  </div>
);
