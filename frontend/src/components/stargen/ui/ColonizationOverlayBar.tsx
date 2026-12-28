/**
 * Zook Astro — Compact Colonization Suitability Overlay Control Bar
 *
 * Floats beneath the StarGen top toolbar when the Colonization Overlay is active.
 * Exposes Best Fit toggle, all 9 Economy Focuses, 3 Settlement Tiers, and legend.
 */

import React from 'react';
import { Sparkles, X } from 'lucide-react';
import {
  ECONOMY_FOCUS_OPTIONS,
  SETTLEMENT_TIER_OPTIONS,
  SUITABILITY_BAND_COLORS,
  type EconomyFocus,
  type SettlementTier,
} from '../../../core/economy';
import { Button } from '../../ui';

export interface ColonizationOverlayBarProps {
  bestFit: boolean;
  setBestFit: (next: boolean) => void;
  focus: EconomyFocus;
  setFocus: (next: EconomyFocus) => void;
  tier: SettlementTier;
  setTier: (next: SettlementTier) => void;
  speciesName: string;
  onClose: () => void;
}

export const ColonizationOverlayBar: React.FC<ColonizationOverlayBarProps> = React.memo(
  ({ bestFit, setBestFit, focus, setFocus, tier, setTier, speciesName, onClose }) => {
    return (
      <div
        data-testid="colonization-overlay-bar"
        className="pointer-events-auto absolute top-[calc(var(--zk-hud-inset)+44px)] left-1/2 -translate-x-1/2 z-30 flex flex-col items-center gap-1 zk-overlay-panel px-2 py-1.5 max-w-[calc(100vw-24px)]"
      >
        <div className="flex items-center gap-1 overflow-x-auto max-w-full">
          <Button
            variant={bestFit ? 'accent' : 'secondary'}
            size="xs"
            aria-pressed={bestFit}
            onClick={() => setBestFit(!bestFit)}
            icon={<Sparkles className="size-3" />}
            title="Highlight each planet's highest-scoring (focus, tier) role"
            className="shrink-0"
          >
            Best Fit
          </Button>

          <div className="h-4 w-px bg-line mx-0.5 shrink-0" />

          <div
            className={`flex items-center gap-0.5 shrink-0 transition-opacity ${
              bestFit ? 'opacity-50' : 'opacity-100'
            }`}
            role="group"
            aria-label="Economy focus"
          >
            {ECONOMY_FOCUS_OPTIONS.map((opt) => {
              const selected = !bestFit && focus === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => {
                    setBestFit(false);
                    setFocus(opt.id);
                  }}
                  title={
                    opt.id === 'prison'
                      ? 'Prison — exempt from habitability upkeep malus'
                      : opt.id === 'agri'
                        ? 'Agri — requires liquid H₂O or NH₃ for bio species (Solar Array for synthetics)'
                        : opt.label
                  }
                  className={`px-1.5 py-0.5 rounded-sm text-[10px] font-mono border transition cursor-pointer flex items-center gap-0.5 whitespace-nowrap ${
                    selected
                      ? 'bg-accent/20 text-accent border-accent/60 font-semibold'
                      : 'bg-surface-2/80 text-ink-2 border-line hover:text-ink hover:bg-surface-3'
                  }`}
                >
                  <span aria-hidden="true">{opt.icon}</span>
                  <span>{opt.label}</span>
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close colonization overlay"
            className="ml-0.5 p-1 rounded-sm text-ink-3 hover:text-ink hover:bg-surface-2 cursor-pointer shrink-0"
          >
            <X className="size-3.5" />
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-center gap-2 text-[10px] font-mono">
          <div className="flex items-center gap-0.5 bg-surface-2 p-0.5 rounded-sm border border-line" role="group" aria-label="Settlement tier">
            {SETTLEMENT_TIER_OPTIONS.map((t) => {
              const selected = !bestFit && tier === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => {
                    setBestFit(false);
                    setTier(t.id);
                  }}
                  className={`px-2 py-0.5 rounded-xs transition cursor-pointer ${
                    selected
                      ? 'bg-surface-3 text-accent font-semibold border border-accent/40'
                      : 'text-ink-2 hover:text-ink border border-transparent'
                  }`}
                >
                  {t.label} <span className="text-ink-3">{t.popRangeLabel}</span>
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-2 text-ink-3">
            {(['ideal', 'viable', 'poor', 'disqualified'] as const).map((b) => (
              <span key={b} className="inline-flex items-center gap-1">
                <span
                  className="size-2 rounded-full"
                  style={{ backgroundColor: SUITABILITY_BAND_COLORS[b].hex }}
                />
                <span>
                  {SUITABILITY_BAND_COLORS[b].label}
                  {b === 'ideal' ? ' ≥75' : b === 'viable' ? ' 40–74' : b === 'poor' ? ' <40' : ''}
                </span>
              </span>
            ))}
            <span className="text-ink-2 border-l border-line pl-2">Species: {speciesName}</span>
          </div>
        </div>
      </div>
    );
  }
);

ColonizationOverlayBar.displayName = 'ColonizationOverlayBar';
