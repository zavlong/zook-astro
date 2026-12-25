import React from 'react';
import { Dices, Palette, ScrollText, Shield } from 'lucide-react';
import {
  AlienPhenotype,
  EMPIRE_COLOR_PALETTE,
  EmpireEthic,
  EmpireGovernmentType,
  ETHICS_LIST,
  GOVERNMENT_LIST,
  PHENOTYPE_LIST,
} from '../../core/data/empireSession';
import { Button } from '../ui';

interface ColorPickerSectionProps {
  empireColor: string;
  onChangeColor: (hex: string) => void;
}

export const EmpireColorSection: React.FC<ColorPickerSectionProps> = ({
  empireColor,
  onChangeColor,
}) => (
  <div className="space-y-2">
    <div className="flex items-center justify-between">
      <label className="zk-label flex items-center gap-1.5 text-ink-muted">
        <Palette className="h-3.5 w-3.5 text-accent" />
        <span>Imperial Realm Color</span>
      </label>
      <div className="flex items-center gap-2">
        <span
          className="h-3.5 w-3.5 rounded-full border border-white/60 shadow"
          style={{ backgroundColor: empireColor }}
        />
        <span className="zk-num text-[11px] text-ink-muted">{empireColor.toUpperCase()}</span>
      </div>
    </div>
    <div className="flex flex-wrap items-center gap-2 rounded-lg border border-line bg-surface p-2.5">
      {EMPIRE_COLOR_PALETTE.map((c) => {
        const active = empireColor.toLowerCase() === c.hex.toLowerCase();
        return (
          <button
            key={c.hex}
            type="button"
            onClick={() => onChangeColor(c.hex)}
            className={`relative flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg border transition-transform ${
              active
                ? 'z-10 scale-110 border-white ring-2 ring-accent'
                : 'border-white/20 opacity-80 hover:scale-105 hover:opacity-100'
            }`}
            style={{ backgroundColor: c.hex }}
            title={`${c.name} (${c.hex})`}
          >
            {active && <span className="h-2 w-2 rounded-full bg-white shadow" />}
          </button>
        );
      })}
      <label
        className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg border border-dashed border-line-strong transition hover:border-accent"
        title="Custom Hex Color"
      >
        <input
          type="color"
          value={empireColor}
          onChange={(e) => onChangeColor(e.target.value)}
          className="sr-only"
        />
        <span className="text-[10px] font-bold text-ink-muted">+</span>
      </label>
    </div>
  </div>
);

interface PhenotypeSelectorProps {
  phenotype: AlienPhenotype;
  onSelect: (p: AlienPhenotype) => void;
  onReroll: () => void;
}

export const PhenotypeSelectorSection: React.FC<PhenotypeSelectorProps> = ({
  phenotype,
  onSelect,
  onReroll,
}) => (
  <div className="space-y-2">
    <div className="flex items-center justify-between">
      <label className="zk-label text-ink-muted">Alien Phenotype</label>
      <Button variant="ghost" size="xs" onClick={onReroll} icon={<Dices className="h-3.5 w-3.5" />}>
        Random Phenotype
      </Button>
    </div>
    <div className="grid max-h-40 grid-cols-2 gap-2 overflow-y-auto pr-1 sm:grid-cols-3 custom-scrollbar">
      {PHENOTYPE_LIST.map((p) => {
        const isSelected = phenotype.id === p.id;
        return (
          <button
            key={p.id}
            type="button"
            onClick={() => onSelect(p)}
            className={`flex cursor-pointer items-start gap-2 rounded-lg border p-2 text-left transition ${
              isSelected
                ? 'border-accent bg-accent/15 text-ink shadow-sm'
                : 'border-line bg-surface text-ink-muted hover:border-line-strong hover:text-ink'
            }`}
          >
            <span className="flex-shrink-0 pt-0.5 text-lg leading-none">{p.icon}</span>
            <div className="min-w-0">
              <div className="truncate text-[11px] font-semibold text-ink">{p.name}</div>
              <div className="mt-0.5 line-clamp-1 text-[9px] text-ink-dim">{p.description}</div>
            </div>
          </button>
        );
      })}
    </div>
  </div>
);

interface GovernmentSelectorProps {
  government: EmpireGovernmentType;
  onSelect: (g: EmpireGovernmentType) => void;
  onReroll: () => void;
}

export const GovernmentSelectorSection: React.FC<GovernmentSelectorProps> = ({
  government,
  onSelect,
  onReroll,
}) => (
  <div className="space-y-2">
    <div className="flex items-center justify-between">
      <label className="zk-label flex items-center gap-1.5 text-ink-muted">
        <Shield className="h-3.5 w-3.5 text-accent" />
        <span>Government Type &amp; Authority</span>
      </label>
      <Button variant="ghost" size="xs" onClick={onReroll} icon={<Dices className="h-3.5 w-3.5" />}>
        Randomize Gov &amp; Ethics
      </Button>
    </div>
    <div className="grid max-h-36 grid-cols-2 gap-2 overflow-y-auto pr-1 sm:grid-cols-3 custom-scrollbar">
      {GOVERNMENT_LIST.map((g) => {
        const isSelected = government.id === g.id;
        return (
          <button
            key={g.id}
            type="button"
            onClick={() => onSelect(g)}
            className={`flex cursor-pointer items-start gap-2 rounded-lg border p-2 text-left transition ${
              isSelected
                ? 'border-accent bg-accent/15 text-ink ring-1 ring-accent/50'
                : 'border-line bg-surface text-ink-muted hover:border-line-strong hover:text-ink'
            }`}
          >
            <span className="pt-0.5 text-lg leading-none">{g.icon}</span>
            <div className="min-w-0">
              <div className="truncate text-[10.5px] font-semibold text-ink">{g.name}</div>
              <div className="mt-0.5 line-clamp-1 text-[9px] text-ink-dim">{g.description}</div>
            </div>
          </button>
        );
      })}
    </div>
  </div>
);

interface EthicsSelectorProps {
  ethics: EmpireEthic[];
  onToggle: (ethic: EmpireEthic) => void;
}

export const EthicsSelectorSection: React.FC<EthicsSelectorProps> = ({ ethics, onToggle }) => (
  <div className="space-y-2">
    <div className="flex items-center justify-between">
      <label className="zk-label flex items-center gap-1.5 text-ink-muted">
        <ScrollText className="h-3.5 w-3.5 text-accent" />
        <span>Guiding Ethics (Pick up to 3)</span>
      </label>
      <span className="zk-num text-[10px] text-ink-muted">
        Selected: <strong className="text-ink">{ethics.length}</strong> / 3
      </span>
    </div>
    <div className="flex flex-wrap gap-1.5 rounded-lg border border-line bg-surface p-2">
      {ETHICS_LIST.map((ethic) => {
        const isSelected = ethics.some((e) => e.id === ethic.id);
        return (
          <button
            key={ethic.id}
            type="button"
            onClick={() => onToggle(ethic)}
            className={`flex cursor-pointer items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-mono transition ${
              isSelected
                ? 'border-accent bg-accent/15 font-semibold text-accent'
                : 'border-line bg-panel text-ink-muted hover:border-line-strong hover:text-ink'
            }`}
            title={ethic.description}
          >
            <span>{ethic.icon}</span>
            <span>{ethic.name}</span>
          </button>
        );
      })}
    </div>
  </div>
);
