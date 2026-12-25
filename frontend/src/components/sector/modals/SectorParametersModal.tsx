import React from 'react';
import { Dices, RefreshCw } from 'lucide-react';
import { Button, GlassDrawer, Select, Slider, TextField } from '../../ui';

export interface SectorParametersModalProps {
  isOpen: boolean;
  onClose: () => void;
  showUI?: boolean;
  draftCols: number;
  setDraftCols: (cols: number | ((prev: number) => number)) => void;
  draftRows: number;
  setDraftRows: (rows: number | ((prev: number) => number)) => void;
  draftDensity: number;
  setDraftDensity: (density: number | ((prev: number) => number)) => void;
  draftAge: number;
  setDraftAge: (age: number | ((prev: number) => number)) => void;
  draftAgeRange: number;
  setDraftAgeRange: (ageRange: number | ((prev: number) => number)) => void;
  draftAgeDistribution: 'normal' | 'uniform';
  setDraftAgeDistribution: (dist: 'normal' | 'uniform') => void;
  draftFeh: number;
  setDraftFeh: (feh: number | ((prev: number) => number)) => void;
  draftSeed: number;
  setDraftSeed: (seed: number | ((prev: number) => number)) => void;
  draftHasNebula: boolean;
  setDraftHasNebula: (hasNebula: boolean | ((prev: boolean) => boolean)) => void;
  onApply: (
    newCols: number,
    newRows: number,
    newDensity: number,
    newAge: number,
    newAgeRange: number,
    newAgeDistribution: 'normal' | 'uniform',
    newFeh: number,
    newSeed: number,
    newHasNebula: boolean
  ) => void;
}

/**
 * Live collapsible left GlassDrawer for sector astrophysics parameters.
 */
export const SectorParametersModal: React.FC<SectorParametersModalProps> = React.memo(
  ({
    isOpen,
    onClose,
    showUI = true,
    draftCols,
    setDraftCols,
    draftRows,
    setDraftRows,
    draftDensity,
    setDraftDensity,
    draftAge,
    setDraftAge,
    draftAgeRange,
    setDraftAgeRange,
    draftAgeDistribution,
    setDraftAgeDistribution,
    draftFeh,
    setDraftFeh,
    draftSeed,
    setDraftSeed,
    draftHasNebula,
    setDraftHasNebula,
    onApply,
  }) => {
    const commit = (overrides?: Partial<{
      cols: number;
      rows: number;
      density: number;
      age: number;
      ageRange: number;
      ageDist: 'normal' | 'uniform';
      feh: number;
      seed: number;
      hasNebula: boolean;
    }>) => {
      onApply(
        overrides?.cols ?? draftCols,
        overrides?.rows ?? draftRows,
        overrides?.density ?? draftDensity,
        overrides?.age ?? draftAge,
        overrides?.ageRange ?? draftAgeRange,
        overrides?.ageDist ?? draftAgeDistribution,
        overrides?.feh ?? draftFeh,
        overrides?.seed ?? draftSeed,
        overrides?.hasNebula ?? draftHasNebula
      );
    };

    return (
      <GlassDrawer
        side="left"
        eyebrow="Stage 02 · Sector"
        title="Sector parameters"
        open={showUI && isOpen}
        onOpenChange={(next) => {
          if (!next) onClose();
        }}
        showHandle={showUI}
        handleLabel="Parameters"
        offsetBottom="calc(var(--zk-hud-inset) + var(--zk-toolbar-h) + 8px)"
        footer={
          <>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                const s = Math.floor(Math.random() * 90000) + 1000;
                setDraftSeed(s);
                commit({ seed: s });
              }}
            >
              Randomize
            </Button>
            <Button
              variant="primary"
              size="sm"
              icon={<RefreshCw />}
              className="ml-auto"
              onClick={() => commit()}
            >
              Regenerate
            </Button>
          </>
        }
      >
        <div data-tour="sector-params" className="flex flex-col gap-5">
          <section className="flex flex-col gap-3">
            <h3 className="zk-label">Grid Dimensions</h3>
            <div className="grid grid-cols-4 gap-1.5">
              {[
                { label: '10×10', cols: 10, rows: 10 },
                { label: '25×25', cols: 25, rows: 25 },
                { label: '50×50', cols: 50, rows: 50 },
                { label: '100×100', cols: 100, rows: 100 },
              ].map((preset) => (
                <Button
                  key={preset.label}
                  variant="secondary"
                  size="xs"
                  aria-pressed={draftCols === preset.cols && draftRows === preset.rows}
                  onClick={() => {
                    setDraftCols(preset.cols);
                    setDraftRows(preset.rows);
                    commit({ cols: preset.cols, rows: preset.rows });
                  }}
                >
                  {preset.label}
                </Button>
              ))}
            </div>
            <Slider
              label="Grid Width"
              min={4}
              max={100}
              step={1}
              unit="cols"
              value={draftCols}
              onChange={setDraftCols}
              onCommit={(cols) => commit({ cols })}
            />
            <Slider
              label="Grid Height"
              min={4}
              max={100}
              step={1}
              unit="rows"
              value={draftRows}
              onChange={setDraftRows}
              onCommit={(rows) => commit({ rows })}
            />
          </section>

          <section className="flex flex-col gap-3.5 pt-4 border-t border-line">
            <h3 className="zk-label">Stellar Population</h3>
            <Slider
              label="Occupancy Density"
              min={0}
              max={3.5}
              step={0.05}
              unit="%"
              format={(v) => String(Math.round(v * 100))}
              hint={
                draftDensity > 1.0
                  ? 'Overdensity overflow: spawns heavy O/B stars, multiples & remnants.'
                  : draftDensity <= 0.001
                    ? 'Empty canvas (0 star systems).'
                    : `~${Math.round(draftCols * draftRows * draftDensity).toLocaleString()} systems`
              }
              value={draftDensity}
              onChange={setDraftDensity}
              onCommit={(density) => commit({ density })}
            />
            <Slider
              label="Mean Stellar Age"
              min={0.2}
              max={12.5}
              step={0.1}
              unit="Gyr"
              value={draftAge}
              hint={draftAge < 1.0 ? 'Young sector qualifies for H-II nebulae.' : undefined}
              onChange={setDraftAge}
              onCommit={(age) => commit({ age })}
            />
            <Slider
              label="Age Spread"
              min={0.5}
              max={12.0}
              step={0.1}
              unit="Gyr"
              format={(v) => `±${(v / 2).toFixed(1)}`}
              value={draftAgeRange}
              onChange={setDraftAgeRange}
              onCommit={(ageRange) => commit({ ageRange })}
            />
            <Select
              label="Age Distribution"
              size="sm"
              value={draftAgeDistribution}
              options={[
                { value: 'normal', label: 'Normal (Gaussian)' },
                { value: 'uniform', label: 'Uniform (Bulge)' },
              ]}
              onChange={(ageDist) => {
                setDraftAgeDistribution(ageDist);
                commit({ ageDist });
              }}
            />
            <Slider
              label="Metallicity [Fe/H]"
              min={-1.6}
              max={0.5}
              step={0.02}
              unit="dex"
              format={(v) => `${v > 0 ? '+' : ''}${v.toFixed(2)}`}
              value={draftFeh}
              onChange={setDraftFeh}
              onCommit={(feh) => commit({ feh })}
            />
          </section>

          <section className="flex flex-col gap-3 pt-4 border-t border-line">
            <h3 className="zk-label">Environment &amp; Seed</h3>
            <Select
              label="Interstellar Medium"
              size="sm"
              value={draftHasNebula ? 'nebula' : 'ambient'}
              options={[
                { value: 'ambient', label: 'Ambient ISM Clouds' },
                { value: 'nebula', label: 'Dense H-II Nebula' },
              ]}
              onChange={(val) => {
                const hasNebula = val === 'nebula';
                setDraftHasNebula(hasNebula);
                commit({ hasNebula });
              }}
            />
            <div className="flex items-end gap-2">
              <TextField
                label="Master Seed"
                size="sm"
                type="number"
                value={String(draftSeed)}
                onChange={(e) => setDraftSeed(parseInt(e.target.value, 10) || 1)}
                onBlur={() => commit()}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') commit();
                }}
                className="flex-1 zk-num"
              />
              <Button
                variant="secondary"
                size="sm"
                icon={<Dices />}
                onClick={() => {
                  const s = Math.floor(Math.random() * 90000) + 1000;
                  setDraftSeed(s);
                  commit({ seed: s });
                }}
              >
                Random
              </Button>
            </div>
          </section>
        </div>
      </GlassDrawer>
    );
  }
);

SectorParametersModal.displayName = 'SectorParametersModal';
