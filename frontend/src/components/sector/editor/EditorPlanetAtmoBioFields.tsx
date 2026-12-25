import React from 'react';
import { Droplets, Plus, RefreshCw, Trash2, Wind } from 'lucide-react';
import { RealisticPlanetBody } from '../../../core/data/starSystemData';
import {
  ATMOSPHERE_PRESETS,
  BIOSPHERE_TYPES,
  COMMON_ATMOSPHERIC_GASES,
  HYDROSPHERE_STATES,
  OCEAN_SOLVENTS,
} from '../../../core/data/systemEditorData';
import { Badge, Button } from '../../ui';

interface EditorPlanetAtmoBioFieldsProps {
  planetBody: RealisticPlanetBody;
  atmosphereOptions: string[];
  normGases: Record<string, number>;
  totalGasPct: number;
  currentSolvent: string;
  selectedGasToAdd: string;
  customGasCode: string;
  onSelectGasToAdd: (code: string) => void;
  onChangeCustomGasCode: (code: string) => void;
  getPlanetDraft: (field: keyof RealisticPlanetBody) => string;
  isPlanetBlank: (field: keyof RealisticPlanetBody) => boolean;
  onPlanetFieldChange: (field: keyof RealisticPlanetBody, text: string) => void;
  onUpdatePlanetField: <K extends keyof RealisticPlanetBody>(
    field: K,
    value: RealisticPlanetBody[K]
  ) => void;
  onAtmosphereTypeChange: (newType: string) => void;
  onLoadCurrentPreset: () => void;
  onGasPctChange: (code: string, newPct: number) => void;
  onDeleteGas: (code: string) => void;
  onAddGas: () => void;
  onNormalizeGases: () => void;
  onRecalcGreenhouse: () => void;
  onSolventChange: (solvent: string) => void;
}

export const EditorPlanetAtmoBioFields: React.FC<EditorPlanetAtmoBioFieldsProps> = ({
  planetBody,
  atmosphereOptions,
  normGases,
  totalGasPct,
  currentSolvent,
  selectedGasToAdd,
  customGasCode,
  onSelectGasToAdd,
  onChangeCustomGasCode,
  getPlanetDraft,
  isPlanetBlank,
  onPlanetFieldChange,
  onUpdatePlanetField,
  onAtmosphereTypeChange,
  onLoadCurrentPreset,
  onGasPctChange,
  onDeleteGas,
  onAddGas,
  onNormalizeGases,
  onRecalcGreenhouse,
  onSolventChange,
}) => {
  const climateFields: Array<{
    field: keyof RealisticPlanetBody;
    label: string;
    placeholder: string;
  }> = [
    { field: 'pressureBar', label: 'Surface Pressure (bar)', placeholder: '1.013' },
    { field: 'albedo', label: 'Albedo (0-1)', placeholder: '0.30' },
    { field: 'T_eq', label: 'Equilibrium Temp (K)', placeholder: '255' },
    { field: 'greenhouseK', label: 'Greenhouse Warming (K)', placeholder: '33' },
    { field: 'surfaceTempK', label: 'Surface Temp (K)', placeholder: '288' },
  ];

  const defaultHydro = {
    state: 'Liquid Oceans',
    solvent: 'Water (H2O)',
    coveragePct: 70,
    liqKm: 3.5,
    scKm: 0,
    iceKm: 0,
    siKm: 0,
  };

  return (
    <>
      <div className="space-y-4 rounded-xl border border-line bg-panel p-4">
        <div className="zk-label flex items-center gap-2 text-accent">
          <Wind className="h-4 w-4" />
          <span>Atmosphere &amp; Climate</span>
        </div>

        <div className="grid grid-cols-1 items-end gap-3 md:grid-cols-3">
          <div className="md:col-span-2">
            <label className="zk-label text-ink-dim">Atmosphere Type</label>
            <select
              value={planetBody.atmosphereType}
              onChange={(e) => onAtmosphereTypeChange(e.target.value)}
              className="mt-1 w-full rounded-md border border-line bg-surface px-3 py-1.5 text-xs font-mono text-ink focus:border-accent focus:outline-none"
            >
              {atmosphereOptions.map((atm) => (
                <option key={atm} value={atm}>
                  {atm}
                </option>
              ))}
            </select>
          </div>

          {ATMOSPHERE_PRESETS[planetBody.atmosphereType] && (
            <Button
              variant="secondary"
              size="sm"
              onClick={onLoadCurrentPreset}
              icon={<RefreshCw className="h-3.5 w-3.5" />}
              title="Overwrite gas composition & surface pressure from this preset archetype"
            >
              Load Preset Gases &amp; Pressure
            </Button>
          )}
        </div>

        <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
          {climateFields.map(({ field, label, placeholder }) => {
            const blank = isPlanetBlank(field);
            return (
              <div key={String(field)}>
                <label className="zk-label text-ink-dim">{label}</label>
                <input
                  type="text"
                  inputMode="decimal"
                  value={getPlanetDraft(field)}
                  onChange={(e) => onPlanetFieldChange(field, e.target.value)}
                  className={`zk-num mt-1 w-full rounded-md border bg-surface px-3 py-1.5 text-xs focus:border-accent focus:outline-none ${
                    blank
                      ? 'border-warn/60 text-warn placeholder:text-warn/70'
                      : 'border-line text-ink'
                  }`}
                  placeholder={blank ? 'Blank — click Auto-Fill' : placeholder}
                />
              </div>
            );
          })}
        </div>

        <div className="space-y-3 rounded-lg border border-line bg-surface p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-2">
            <span className="zk-label text-accent">
              Atmospheric Gas Fractions &amp; Composition
            </span>
            <div className="flex items-center gap-2">
              <Badge tone={Math.abs(totalGasPct - 100) < 0.2 ? 'ok' : 'warn'} variant="soft">
                Total: {totalGasPct.toFixed(2)}%
              </Badge>
              <Button variant="ghost" size="xs" onClick={onNormalizeGases}>
                Normalize to 100%
              </Button>
              <Button variant="secondary" size="xs" onClick={onRecalcGreenhouse}>
                Recalc Greenhouse
              </Button>
            </div>
          </div>

          {Object.keys(normGases).length > 0 ? (
            <div className="space-y-2">
              {Object.entries(normGases).map(([code, frac]) => {
                const pct = +(frac * 100).toFixed(2);
                const hit = COMMON_ATMOSPHERIC_GASES.find((g) => g.code === code);
                const displayName = hit ? hit.name : code;

                return (
                  <div
                    key={code}
                    className="flex items-center gap-3 rounded-md border border-line bg-panel p-2"
                  >
                    <span className="w-48 truncate text-xs font-mono text-ink" title={displayName}>
                      {displayName}
                    </span>
                    <input
                      type="range"
                      min="0"
                      max="100"
                      step="0.1"
                      value={pct}
                      onChange={(e) => onGasPctChange(code, parseFloat(e.target.value) || 0)}
                      className="flex-1 cursor-pointer accent-accent"
                    />
                    <div className="flex w-24 items-center gap-1">
                      <input
                        type="number"
                        min="0"
                        max="100"
                        step="0.01"
                        value={pct}
                        onChange={(e) => onGasPctChange(code, parseFloat(e.target.value) || 0)}
                        className="zk-num w-16 rounded border border-line bg-surface px-1.5 py-0.5 text-right text-xs text-ink focus:outline-none"
                      />
                      <span className="text-xs font-mono text-ink-dim">%</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => onDeleteGas(code)}
                      className="rounded p-1 text-danger transition hover:bg-danger/15"
                      title={`Remove ${code}`}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="p-3 text-center text-xs font-mono text-ink-dim">
              Airless / vacuum exosphere. Add gases below to build an atmospheric column.
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2 border-t border-line pt-2">
            <select
              value={selectedGasToAdd}
              onChange={(e) => onSelectGasToAdd(e.target.value)}
              className="rounded-md border border-line bg-panel px-2.5 py-1 text-xs font-mono text-ink focus:outline-none"
            >
              {COMMON_ATMOSPHERIC_GASES.map((g) => (
                <option key={g.code} value={g.code}>
                  {g.name}
                </option>
              ))}
              <option value="CUSTOM">Custom Formula...</option>
            </select>

            {selectedGasToAdd === 'CUSTOM' && (
              <input
                type="text"
                placeholder="Formula (e.g. He3)"
                value={customGasCode}
                onChange={(e) => onChangeCustomGasCode(e.target.value)}
                className="w-28 rounded-md border border-line bg-panel px-2 py-1 text-xs font-mono text-ink focus:outline-none"
              />
            )}

            <Button
              variant="secondary"
              size="xs"
              onClick={onAddGas}
              icon={<Plus className="h-3 w-3" />}
            >
              Add Gas
            </Button>
          </div>
        </div>
      </div>

      <div className="space-y-3 rounded-xl border border-line bg-panel p-4">
        <div className="zk-label flex items-center gap-2 text-ok">
          <Droplets className="h-4 w-4" />
          <span>Hydrosphere &amp; Biosphere (Xenobiology)</span>
        </div>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <div>
            <label className="zk-label text-ink-dim">Ocean Solvent</label>
            <select
              value={currentSolvent}
              onChange={(e) => onSolventChange(e.target.value)}
              className="mt-1 w-full rounded-md border border-line bg-surface px-3 py-1.5 text-xs font-mono text-ink focus:border-accent focus:outline-none"
            >
              {OCEAN_SOLVENTS.map((sol) => (
                <option key={sol} value={sol}>
                  {sol}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="zk-label text-ink-dim">Liquid Coverage (%)</label>
            <input
              type="number"
              step="1"
              min="0"
              max="100"
              value={planetBody.hydrosphere?.coveragePct ?? 0}
              onChange={(e) =>
                onUpdatePlanetField('hydrosphere', {
                  ...(planetBody.hydrosphere || defaultHydro),
                  coveragePct: parseFloat(e.target.value) || 0,
                })
              }
              className="zk-num mt-1 w-full rounded-md border border-line bg-surface px-3 py-1.5 text-xs text-ink focus:border-accent focus:outline-none"
            />
          </div>

          <div>
            <label className="zk-label text-ink-dim">Mean Ocean Depth (km)</label>
            <input
              type="number"
              step="0.5"
              min="0"
              value={planetBody.hydrosphere?.liqKm ?? 0}
              onChange={(e) =>
                onUpdatePlanetField('hydrosphere', {
                  ...(planetBody.hydrosphere || defaultHydro),
                  liqKm: parseFloat(e.target.value) || 0,
                })
              }
              className="zk-num mt-1 w-full rounded-md border border-line bg-surface px-3 py-1.5 text-xs text-ink focus:border-accent focus:outline-none"
            />
          </div>

          <div>
            <label className="zk-label text-ink-dim">Surface Ice Sheet (km)</label>
            <input
              type="number"
              step="0.1"
              min="0"
              value={planetBody.hydrosphere?.iceKm ?? 0}
              onChange={(e) =>
                onUpdatePlanetField('hydrosphere', {
                  ...(planetBody.hydrosphere || defaultHydro),
                  iceKm: parseFloat(e.target.value) || 0,
                })
              }
              className="zk-num mt-1 w-full rounded-md border border-line bg-surface px-3 py-1.5 text-xs text-ink focus:border-accent focus:outline-none"
            />
          </div>

          <div>
            <label className="zk-label text-ink-dim">Subsurface Ocean (km)</label>
            <input
              type="number"
              step="1"
              min="0"
              value={planetBody.hydrosphere?.siKm ?? 0}
              onChange={(e) =>
                onUpdatePlanetField('hydrosphere', {
                  ...(planetBody.hydrosphere || defaultHydro),
                  siKm: parseFloat(e.target.value) || 0,
                })
              }
              className="zk-num mt-1 w-full rounded-md border border-line bg-surface px-3 py-1.5 text-xs text-ink focus:border-accent focus:outline-none"
            />
          </div>

          <div className="col-span-2">
            <label className="zk-label text-ink-dim">Hydrosphere State</label>
            <select
              value={planetBody.hydrosphere?.state || 'Dry / Desiccated'}
              onChange={(e) =>
                onUpdatePlanetField('hydrosphere', {
                  ...(planetBody.hydrosphere || { ...defaultHydro, solvent: 'None', coveragePct: 0, liqKm: 0 }),
                  state: e.target.value,
                })
              }
              className="mt-1 w-full rounded-md border border-line bg-surface px-3 py-1.5 text-xs font-mono text-ink focus:border-accent focus:outline-none"
            >
              {HYDROSPHERE_STATES.map((st) => (
                <option key={st} value={st}>
                  {st}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="zk-label text-ink-dim">Biosphere Archetype</label>
            <select
              value={planetBody.hydrosphere?.biosphere || 'Barren / Sterile'}
              onChange={(e) =>
                onUpdatePlanetField('hydrosphere', {
                  ...(planetBody.hydrosphere || { ...defaultHydro, coveragePct: 50, liqKm: 2 }),
                  biosphere: e.target.value === 'Barren / Sterile' ? null : e.target.value,
                })
              }
              className="mt-1 w-full rounded-md border border-line bg-surface px-3 py-1.5 text-xs font-mono text-ink focus:border-accent focus:outline-none"
            >
              {BIOSPHERE_TYPES.map((b) => (
                <option key={b} value={b}>
                  {b}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>
    </>
  );
};
