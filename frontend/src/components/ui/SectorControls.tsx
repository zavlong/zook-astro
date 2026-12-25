import React from 'react';
import { Sliders, RefreshCw, Dices } from 'lucide-react';
import { SectorConfiguration, SectorMorphology } from '../../types/astrophysics';
import { Button, Select, Slider } from './index';

interface SectorControlsProps {
  config: SectorConfiguration;
  onChangeConfig: (newConfig: SectorConfiguration) => void;
  onRegenerate: () => void;
  onNewSeed: () => void;
}

const MORPHOLOGY_OPTIONS: Array<{ value: SectorMorphology; label: string }> = [
  { value: 'disk', label: 'Galactic Thin Disk (Exponential)' },
  { value: 'core', label: 'Globular Cluster (Dense Core)' },
  { value: 'cluster', label: 'Stellar Nursery / Open Cluster' },
  { value: 'halo', label: 'Galactic Halo (Diffuse Field)' },
];

export const SectorControls: React.FC<SectorControlsProps> = ({
  config,
  onChangeConfig,
  onRegenerate,
  onNewSeed,
}) => {
  return (
    <aside
      id="section-02-sector-parameters"
      data-section="Sector Generator Parameters"
      className="zk-panel h-full p-3 flex flex-col gap-3 overflow-y-auto"
    >
      <header className="flex items-start justify-between gap-2 pb-2.5 border-b border-line">
        <div className="flex flex-col gap-0.5 min-w-0">
          <span className="zk-label">SEC-02</span>
          <div className="flex items-center gap-1.5 min-w-0">
            <Sliders className="size-3.5 text-accent shrink-0" aria-hidden />
            <span className="text-[13px] font-semibold text-ink whitespace-nowrap">
              Sector Parameters
            </span>
          </div>
        </div>
        <Button
          variant="ghost"
          size="xs"
          icon={<Dices />}
          onClick={onNewSeed}
          className="zk-num shrink-0 mt-0.5"
          title="Roll new PRNG seed"
        >
          #{config.seed}
        </Button>
      </header>

      <div className="flex flex-col gap-3.5 flex-1 min-h-0 overflow-y-auto pr-0.5">
        <Slider
          label="Total Star Count"
          min={100}
          max={1500}
          step={50}
          value={config.starCount}
          format={(v) => v.toLocaleString()}
          onChange={(v) => onChangeConfig({ ...config, starCount: v })}
        />

        <div className="pt-3 border-t border-line">
          <Select
            label="Galactic Environment"
            size="sm"
            options={MORPHOLOGY_OPTIONS}
            value={config.morphology}
            onChange={(morphology) => onChangeConfig({ ...config, morphology })}
          />
        </div>

        <div className="pt-3 border-t border-line flex flex-col gap-3.5">
          <Slider
            label="Sector Mean Age"
            min={0.02}
            max={12.5}
            step={0.1}
            value={config.meanAgeGyr}
            format={(v) =>
              v >= 1.0 ? `${v.toFixed(1)} Gyr` : `${Math.round(v * 1000)} Myr`
            }
            onChange={(v) => onChangeConfig({ ...config, meanAgeGyr: v })}
          />

          <Slider
            label="Age Dispersion (σ)"
            min={0}
            max={4.0}
            step={0.1}
            unit="Gyr"
            value={config.ageSigmaGyr}
            onChange={(v) => onChangeConfig({ ...config, ageSigmaGyr: v })}
          />

          <Slider
            label="Metallicity [Fe/H]"
            min={-2.0}
            max={0.5}
            step={0.05}
            unit="dex"
            value={config.metallicityDex}
            format={(v) => `${v >= 0 ? '+' : ''}${v.toFixed(2)}`}
            onChange={(v) => onChangeConfig({ ...config, metallicityDex: v })}
          />

          <Slider
            label="Sector Radius"
            min={40}
            max={300}
            step={10}
            unit="ly"
            value={config.radiusLy}
            onChange={(v) => onChangeConfig({ ...config, radiusLy: v })}
          />
        </div>
      </div>

      <footer className="pt-2.5 border-t border-line">
        <Button
          variant="primary"
          size="md"
          icon={<RefreshCw />}
          onClick={onRegenerate}
          className="w-full"
        >
          Regenerate Sector
        </Button>
      </footer>
    </aside>
  );
};
