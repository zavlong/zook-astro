/**
 * Zook Astro: Early Space Age — Parametric Editable Hull Popover
 *
 * Interactive controls for sculpting ship hull geometry: Length, Beam, Nose Style,
 * Cross-Section Profile, Fin/Wing Style, and Armor Cladding %.
 */

import { RotateCcw } from 'lucide-react';
import { getDefaultHullConfig } from '../../sim/craftAssembly';
import type {
  CraftHullConfig,
  HullCrossSection,
  HullFinStyle,
  HullNoseStyle,
  ShipClassId,
} from '../../sim/types';

const NOSE_OPTIONS: ReadonlyArray<{ id: HullNoseStyle; label: string }> = [
  { id: 'conical', label: 'Conical' },
  { id: 'blunt_capsule', label: 'Capsule' },
  { id: 'needle_spear', label: 'Needle' },
  { id: 'heavy_prow', label: 'Prow' },
];

const PROFILE_OPTIONS: ReadonlyArray<{ id: HullCrossSection; label: string }> = [
  { id: 'cylindrical', label: 'Round' },
  { id: 'hexagonal', label: 'Hex' },
  { id: 'octagonal', label: 'Oct' },
  { id: 'box_truss', label: 'Truss' },
];

const FIN_OPTIONS: ReadonlyArray<{ id: HullFinStyle; label: string }> = [
  { id: 'none', label: 'None' },
  { id: 'delta_wings', label: 'Delta' },
  { id: 'stabilizer_fins', label: 'Cruciform' },
  { id: 'armor_strakes', label: 'Strakes' },
];

export interface HullEditorPopoverProps {
  hullId: ShipClassId;
  hullConfig: CraftHullConfig;
  onChange: (patch: Partial<CraftHullConfig>) => void;
}

export function HullEditorPopover({
  hullId,
  hullConfig,
  onChange,
}: HullEditorPopoverProps) {
  const def = getDefaultHullConfig(hullId);
  const volPct = Math.round((hullConfig.lengthScale * hullConfig.radiusScale * hullConfig.radiusScale - 1) * 100);
  const armorHpBonus = Math.round((Math.max(0, hullConfig.armorCladding - def.armorCladding) / 100) * 65);

  return (
    <div className="absolute top-8 left-0 w-64 p-2.5 rounded-xl bg-slate-950/95 border border-sky-400/35 shadow-2xl z-40 space-y-2.5">
      <div className="flex items-center justify-between">
        <span className="text-[9px] font-mono uppercase tracking-wider text-sky-300">
          Hull Sculpting
        </span>
        <button
          type="button"
          onClick={() => onChange(def)}
          className="inline-flex items-center gap-0.5 text-[8.5px] font-mono text-slate-400 hover:text-sky-200 cursor-pointer"
          title="Reset Hull to Class Default"
        >
          <RotateCcw className="w-2.5 h-2.5" />
          Reset
        </button>
      </div>

      {/* Length & Beam Sliders */}
      <div className="space-y-1.5">
        <label className="flex items-center gap-1.5 text-[9px] font-mono text-slate-300">
          <span className="w-12 text-slate-400">LENGTH</span>
          <input
            type="range"
            min={0.7}
            max={1.6}
            step={0.05}
            value={hullConfig.lengthScale}
            onChange={(e) => onChange({ lengthScale: Number(e.target.value) })}
            className="flex-1 h-1 accent-sky-400 cursor-pointer"
          />
          <span className="w-9 text-right text-sky-200">{hullConfig.lengthScale.toFixed(2)}×</span>
        </label>

        <label className="flex items-center gap-1.5 text-[9px] font-mono text-slate-300">
          <span className="w-12 text-slate-400">BEAM</span>
          <input
            type="range"
            min={0.75}
            max={1.45}
            step={0.05}
            value={hullConfig.radiusScale}
            onChange={(e) => onChange({ radiusScale: Number(e.target.value) })}
            className="flex-1 h-1 accent-sky-400 cursor-pointer"
          />
          <span className="w-9 text-right text-sky-200">{hullConfig.radiusScale.toFixed(2)}×</span>
        </label>
      </div>

      {/* Nose Style */}
      <div>
        <div className="text-[8.5px] font-mono uppercase text-slate-400 mb-1">Nose</div>
        <div className="grid grid-cols-4 gap-1">
          {NOSE_OPTIONS.map((o) => {
            const active = hullConfig.noseStyle === o.id;
            return (
              <button
                key={o.id}
                type="button"
                onClick={() => onChange({ noseStyle: o.id })}
                className={`py-1 rounded border text-[8.5px] font-mono cursor-pointer transition ${
                  active
                    ? 'border-sky-300/70 bg-sky-500/25 text-sky-100'
                    : 'border-white/10 text-slate-400 hover:text-slate-200 hover:border-white/25'
                }`}
              >
                {o.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Cross-Section Profile */}
      <div>
        <div className="text-[8.5px] font-mono uppercase text-slate-400 mb-1">Hull Profile</div>
        <div className="grid grid-cols-4 gap-1">
          {PROFILE_OPTIONS.map((o) => {
            const active = hullConfig.crossSection === o.id;
            return (
              <button
                key={o.id}
                type="button"
                onClick={() => onChange({ crossSection: o.id })}
                className={`py-1 rounded border text-[8.5px] font-mono cursor-pointer transition ${
                  active
                    ? 'border-sky-300/70 bg-sky-500/25 text-sky-100'
                    : 'border-white/10 text-slate-400 hover:text-slate-200 hover:border-white/25'
                }`}
              >
                {o.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Fin / Wing Style */}
      <div>
        <div className="text-[8.5px] font-mono uppercase text-slate-400 mb-1">Fins / Wings</div>
        <div className="grid grid-cols-4 gap-1">
          {FIN_OPTIONS.map((o) => {
            const active = hullConfig.finStyle === o.id;
            return (
              <button
                key={o.id}
                type="button"
                onClick={() => onChange({ finStyle: o.id })}
                className={`py-1 rounded border text-[8.5px] font-mono cursor-pointer transition ${
                  active
                    ? 'border-sky-300/70 bg-sky-500/25 text-sky-100'
                    : 'border-white/10 text-slate-400 hover:text-slate-200 hover:border-white/25'
                }`}
              >
                {o.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Armor Cladding */}
      <div className="pt-1.5 border-t border-white/10">
        <label className="flex items-center gap-1.5 text-[9px] font-mono text-slate-300">
          <span className="w-12 text-slate-400">ARMOR</span>
          <input
            type="range"
            min={0}
            max={100}
            step={5}
            value={hullConfig.armorCladding}
            onChange={(e) => onChange({ armorCladding: Number(e.target.value) })}
            className="flex-1 h-1 accent-amber-400 cursor-pointer"
          />
          <span className="w-9 text-right text-amber-200">{Math.round(hullConfig.armorCladding)}%</span>
        </label>
        <div className="flex items-center justify-between mt-1 text-[8px] font-mono text-slate-400">
          <span>Vol {volPct >= 0 ? `+${volPct}` : volPct}%</span>
          <span className="text-emerald-300">
            {armorHpBonus > 0 ? `+${armorHpBonus} Hull HP` : 'Base Armor'}
          </span>
        </div>
      </div>
    </div>
  );
}
