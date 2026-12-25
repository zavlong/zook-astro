import React from 'react';
import { ArrowUpRight, Dices, Sparkles } from 'lucide-react';
import { STARGEN_BENCHMARK_PRESETS } from '../../core/data/starSystemHelpers';
import { Button, Select, Slider } from '../ui';

export interface ArchitectStarGenBridgeProps {
  mass: number;
  age: number;
  feh: number;
  mult: 'auto' | '1' | '2' | '3' | '4';
  summary: string;
  onChangeMass: (v: number) => void;
  onChangeAge: (v: number) => void;
  onChangeFeh: (v: number) => void;
  onChangeMult: (v: 'auto' | '1' | '2' | '3' | '4') => void;
  onSelectBenchmark: (mass: number, age: number, feh: number, mult: 'auto' | '1' | '2' | '3' | '4') => void;
  onSynthesize: () => void;
  onRollIMF: () => void;
  onOpenStarGenLab?: () => void;
}

const MULT_OPTIONS = [
  { value: 'auto' as const, label: 'Auto multiplicity' },
  { value: '1' as const, label: '1 Star' },
  { value: '2' as const, label: '2 Stars' },
  { value: '3' as const, label: '3 Stars' },
  { value: '4' as const, label: '4 Stars' },
];

export const ArchitectStarGenBridge: React.FC<ArchitectStarGenBridgeProps> = React.memo(
  ({
    mass,
    age,
    feh,
    mult,
    summary,
    onChangeMass,
    onChangeAge,
    onChangeFeh,
    onChangeMult,
    onSelectBenchmark,
    onSynthesize,
    onRollIMF,
    onOpenStarGenLab,
  }) => {
    const benchmarkOptions = [
      { value: '', label: 'StarGen benchmark…' },
      ...Object.entries(STARGEN_BENCHMARK_PRESETS).map(([k, v]) => ({
        value: k,
        label: v.label.split('(')[0].trim(),
      })),
    ];

    return (
      <section className="flex flex-col gap-3 pt-4 border-t border-line">
        <div className="flex items-center justify-between gap-2">
          <h3 className="zk-label">Realistic StarGen Synthesizer</h3>
          {onOpenStarGenLab && (
            <Button variant="ghost" size="xs" iconRight={<ArrowUpRight />} onClick={onOpenStarGenLab}>
              Full Lab
            </Button>
          )}
        </div>

        <Slider
          label="Primary mass"
          min={0.09}
          max={6.0}
          step={0.05}
          unit="M☉"
          value={mass}
          onChange={onChangeMass}
        />
        <Slider
          label="System age"
          min={0.05}
          max={13.0}
          step={0.1}
          unit="Gyr"
          value={age}
          onChange={onChangeAge}
        />
        <Slider
          label="Metallicity [Fe/H]"
          min={-1.8}
          max={0.5}
          step={0.05}
          unit="dex"
          format={(v) => (v >= 0 ? `+${v.toFixed(2)}` : v.toFixed(2))}
          value={feh}
          onChange={onChangeFeh}
        />

        <div className="grid grid-cols-2 gap-2">
          <Select
            label="Multiplicity"
            size="sm"
            options={MULT_OPTIONS}
            value={mult}
            onChange={onChangeMult}
          />
          <Select
            label="Benchmark"
            size="sm"
            options={benchmarkOptions}
            value=""
            onChange={(key) => {
              const p = STARGEN_BENCHMARK_PRESETS[key];
              if (p) onSelectBenchmark(p.sysMass, p.age, p.feh, p.forcedMult);
            }}
          />
        </div>

        <div className="flex items-center gap-2">
          <Button variant="accent" size="sm" icon={<Sparkles />} onClick={onSynthesize} className="flex-1">
            Synthesize System
          </Button>
          <Button variant="secondary" size="sm" icon={<Dices />} onClick={onRollIMF}>
            IMF Roll
          </Button>
        </div>

        {summary && (
          <p className="zk-num text-[11px] text-ok border-l-2 border-ok pl-2.5 py-0.5">
            {summary}
          </p>
        )}
      </section>
    );
  }
);
