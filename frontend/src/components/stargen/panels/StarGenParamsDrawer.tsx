/**
 * Collapsible Observatory Right Drawer for System Generation Parameters & Presets.
 */

import React from 'react';
import { Crown, Dices, RefreshCw, Sliders } from 'lucide-react';
import type {
  CustomStellarConfig,
  RealisticStarSystemResult,
} from '../../../core/data/starSystemData';
import { STARGEN_BENCHMARK_PRESETS } from '../../../core/data/starSystemHelpers';
import type { SectorEmpire } from '../../../core/data/empireSession';
import { Badge, Button, GlassDrawer, Select, Slider } from '../../ui';

export interface StarGenParamsDrawerProps {
  open: boolean;
  onClose: () => void;
  logMass: number;
  age: number;
  feh: number;
  forcedMult: 'auto' | '1' | '2' | '3' | '4';
  presetKey: string;
  customStellarConfig: CustomStellarConfig | undefined;
  currentEmpire: SectorEmpire | null;
  currentSysId?: string;
  systemResult: RealisticStarSystemResult | null;
  isFromCache: boolean;
  onParamChange: (
    newLogMass: number,
    newAge: number,
    newFeh: number,
    newMult: 'auto' | '1' | '2' | '3' | '4',
    clearPreset?: boolean
  ) => void;
  onSelectPreset: (key: string) => void;
  onRollPureIMF: () => void;
  onRerollKeepSliders: () => void;
  onOpenPreProgramModal: () => void;
}

export const StarGenParamsDrawer: React.FC<StarGenParamsDrawerProps> = ({
  open,
  onClose,
  logMass,
  age,
  feh,
  forcedMult,
  presetKey,
  customStellarConfig,
  currentEmpire,
  currentSysId,
  systemResult,
  isFromCache,
  onParamChange,
  onSelectPreset,
  onRollPureIMF,
  onRerollKeepSliders,
  onOpenPreProgramModal,
}) => {
  const sysMass = +Math.pow(10, logMass).toFixed(3);
  const presetOptions = [
    { value: '', label: 'Select benchmark preset...' },
    ...Object.entries(STARGEN_BENCHMARK_PRESETS).map(([key, p]) => ({
      value: key,
      label: p.label,
    })),
  ];

  const multOptions = [
    { value: 'auto', label: 'Auto (Physical)' },
    { value: '1', label: 'Single (1)' },
    { value: '2', label: 'Binary (2)' },
    { value: '3', label: 'Triple (3)' },
    { value: '4', label: 'Quad (4)' },
  ];

  return (
    <GlassDrawer
      side="right"
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      showHandle={false}
      title="System Parameters"
      className="top-[var(--zk-hud-inset)] bottom-[calc(var(--zk-hud-inset)+36px)] h-auto rounded-md"
      footer={
        <div className="flex flex-wrap gap-1.5 w-full">
          <Button
            variant="secondary"
            size="sm"
            className="flex-1"
            onClick={onRollPureIMF}
            icon={<Dices className="size-3.5 text-accent" />}
          >
            Roll IMF
          </Button>
          <Button
            variant="primary"
            size="sm"
            className="flex-1"
            onClick={onRerollKeepSliders}
            icon={<RefreshCw className="size-3.5" />}
          >
            Re-Roll
          </Button>
        </div>
      }
    >
      <div className="space-y-4">
        {currentEmpire && (
          <section className="zk-panel p-2.5 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <Crown className="size-3.5 text-accent shrink-0" />
              <div className="min-w-0">
                <span className="zk-label block">Imperial Sovereignty</span>
                <p
                  className="text-[12px] font-semibold truncate"
                  style={{ color: currentEmpire.color }}
                >
                  {currentEmpire.name}
                </p>
              </div>
            </div>
            {currentSysId && (
              <Badge tone="neutral" variant="outline">
                <span className="zk-num">{currentSysId}</span>
              </Badge>
            )}
          </section>
        )}

        {systemResult && (
          <section className="zk-panel p-2.5 space-y-1">
            <div className="flex items-center justify-between gap-2">
              <span className="zk-label block">Active Architecture</span>
              {isFromCache && (
                <Badge tone="ok" variant="outline">
                  Cached
                </Badge>
              )}
            </div>
            <p className="text-[12px] font-medium text-ink">
              {systemResult.hierarchy.archName}
            </p>
            <p className="text-[11px] text-ink-3 zk-num">
              {systemResult.hierarchy.stars
                .map((st) => `${st.label}: ${st.spectralType} (${st.mass.toFixed(2)} M☉)`)
                .join(' · ')}
            </p>
          </section>
        )}

        <section className="space-y-3.5">
          <Slider
            label="Primary System Mass"
            value={logMass}
            min={-1.1}
            max={2.0}
            step={0.01}
            format={() => `${sysMass} M☉`}
            onChange={(next) => onParamChange(next, age, feh, forcedMult)}
          />

          <Slider
            label="System Age"
            value={age}
            min={0.1}
            max={13.5}
            step={0.1}
            unit="Gyr"
            onChange={(next) => onParamChange(logMass, next, feh, forcedMult)}
          />

          <Slider
            label="Metallicity [Fe/H]"
            value={feh}
            min={-1.5}
            max={0.5}
            step={0.05}
            unit="dex"
            format={(v) => (v >= 0 ? `+${v.toFixed(2)}` : v.toFixed(2))}
            onChange={(next) => onParamChange(logMass, age, next, forcedMult)}
          />
        </section>

        <section className="space-y-2.5 pt-2 border-t border-line">
          <Select
            label="Star Multiplicity"
            value={forcedMult}
            onChange={(v) =>
              onParamChange(logMass, age, feh, v as 'auto' | '1' | '2' | '3' | '4')
            }
            options={multOptions}
          />

          <Select
            label="Benchmark Presets"
            value={presetKey}
            onChange={onSelectPreset}
            options={presetOptions}
          />
        </section>

        <section className="pt-2 border-t border-line">
          <Button
            variant={customStellarConfig?.enabled ? 'accent' : 'secondary'}
            size="sm"
            className="w-full"
            onClick={() => {
              onClose();
              onOpenPreProgramModal();
            }}
            icon={<Sliders className="size-3.5" />}
          >
            {customStellarConfig?.enabled
              ? `Custom Stars Active (${customStellarConfig.nStars})`
              : 'Program Custom Stars & Orbits'}
          </Button>
        </section>
      </div>
    </GlassDrawer>
  );
};
