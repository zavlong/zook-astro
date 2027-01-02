/**
 * Zook Astro: Early Space Age — Ship Blueprint Library & Role Template Bar
 *
 * Provides one-click tech-aware Role Templates (Shuttle, Colony Lander, Freighter,
 * Tanker, Corvette, Probe), Saved Blueprint CRUD (New / Load / Clone / Delete),
 * and direct Orbital Fleet Refit wiring.
 */

import { Copy, Plus, Trash2, Wrench } from 'lucide-react';
import { SHIP_ROLE_TEMPLATES } from '../../sim/shipTemplates';
import type { ShipDesign, ShipRoleTemplateId } from '../../sim/types';

export interface BlueprintLibraryBarProps {
  savedDesigns: readonly ShipDesign[];
  activeDesignId: string;
  onApplyTemplate: (templateId: ShipRoleTemplateId) => void;
  onNewBlank: () => void;
  onLoadDesign: (design: ShipDesign) => void;
  onCloneDesign: (design: ShipDesign) => void;
  onDeleteDesign: (designId: string) => void;
  eligibleRefitCount: number;
  refitCostLabel: string;
  onRefitEligible: () => void;
}

export function BlueprintLibraryBar({
  savedDesigns,
  activeDesignId,
  onApplyTemplate,
  onNewBlank,
  onLoadDesign,
  onCloneDesign,
  onDeleteDesign,
  eligibleRefitCount,
  refitCostLabel,
  onRefitEligible,
}: BlueprintLibraryBarProps) {
  return (
    <div className="space-y-2.5 pb-2.5 mb-2.5 border-b border-white/10">
      {/* One-Click Tech-Aware Role Templates */}
      <div>
        <div className="flex items-center justify-between mb-1">
          <span className="text-[9px] font-mono uppercase tracking-wider text-slate-400">
            Role Templates
          </span>
          <button
            type="button"
            onClick={onNewBlank}
            className="flex items-center gap-0.5 text-[9px] font-mono text-sky-300 hover:text-sky-200 cursor-pointer"
            title="Start New Blank Blueprint"
          >
            <Plus className="w-2.5 h-2.5" />
            New
          </button>
        </div>
        <div className="grid grid-cols-3 gap-1">
          <button
            type="button"
            onClick={onNewBlank}
            title="Start from a completely blank hull & module canvas"
            className="px-1.5 py-1 rounded-md border border-dashed border-signal/60 bg-signal/10 hover:border-signal hover:bg-signal/20 text-[9px] font-mono font-semibold text-signal text-center truncate cursor-pointer transition"
          >
            + Blank
          </button>
          {SHIP_ROLE_TEMPLATES.map((tpl) => (
            <button
              key={tpl.id}
              type="button"
              onClick={() => onApplyTemplate(tpl.id)}
              title={tpl.description}
              className="px-1.5 py-1 rounded-md border border-white/10 bg-slate-900/70 hover:border-sky-400/50 hover:bg-sky-500/10 text-[9px] font-mono text-slate-200 text-center truncate cursor-pointer transition"
              style={{ borderBottomColor: tpl.accentHex, borderBottomWidth: 2 }}
            >
              {tpl.shortLabel}
            </button>
          ))}
        </div>
      </div>

      {/* Saved Blueprints Library */}
      <div>
        <div className="text-[9px] font-mono uppercase tracking-wider text-slate-400 mb-1">
          Saved Blueprints ({savedDesigns.length})
        </div>
        <div className="space-y-1 max-h-28 overflow-y-auto pr-0.5">
          {savedDesigns.map((d) => {
            const isActive = d.id === activeDesignId;
            return (
              <div
                key={d.id}
                className={`flex items-center gap-1 px-1.5 py-1 rounded border text-[10px] transition ${
                  isActive
                    ? 'bg-sky-500/15 border-sky-400/50 text-sky-100'
                    : 'bg-slate-900/55 border-white/10 text-slate-300 hover:border-white/25'
                }`}
              >
                <button
                  type="button"
                  onClick={() => onLoadDesign(d)}
                  className="flex-1 text-left truncate cursor-pointer"
                  title={`Load ${d.name} (${d.hullId})`}
                >
                  {d.name}
                </button>
                <button
                  type="button"
                  onClick={() => onCloneDesign(d)}
                  title="Clone Blueprint"
                  className="p-0.5 rounded text-slate-400 hover:text-sky-200 hover:bg-white/10 cursor-pointer"
                >
                  <Copy className="w-2.5 h-2.5" />
                </button>
                <button
                  type="button"
                  disabled={savedDesigns.length <= 1}
                  onClick={() => onDeleteDesign(d.id)}
                  title="Delete Blueprint"
                  className="p-0.5 rounded text-slate-400 hover:text-rose-300 hover:bg-rose-500/10 disabled:opacity-25 disabled:pointer-events-none cursor-pointer"
                >
                  <Trash2 className="w-2.5 h-2.5" />
                </button>
              </div>
            );
          })}
        </div>
      </div>

      {/* Orbital Fleet Refit Action */}
      {eligibleRefitCount > 0 && (
        <button
          type="button"
          onClick={onRefitEligible}
          className="w-full flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-emerald-400/50 bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-200 text-[10px] font-mono cursor-pointer transition"
          title={`Queue orbital refit for docked hulls (${refitCostLabel})`}
        >
          <Wrench className="w-3 h-3" />
          Refit {eligibleRefitCount} {eligibleRefitCount === 1 ? 'Ship' : 'Ships'}
          {refitCostLabel ? (
            <span className="text-[9px] text-emerald-300/80">· {refitCostLabel}</span>
          ) : null}
        </button>
      )}
    </div>
  );
}
