/**
 * Zook Astro — Nebula Lab-Style Creation Studio Drawer (`NEBULA VOL`)
 *
 * Smoked-obsidian spatial-glass parametric sculptor with:
 *   - Undo, My nebulae library badge, Close
 *   - Preset dropdown (auto-selects `Custom` on divergence) + Seed + Shuffle + New nebula
 *   - 11 sliders (0–100, ±1 buttons, drag throttling on geometry sliders, instant raymarch updates)
 *   - Expandable 4-layer `Seed controls` (Form, Ejections, Threads, Dust) with Lock & Vary
 *   - 8 curated HDR `Webb colors` palettes + Reset
 *   - Footer Export / Import / Copy recipe (`#recipe=...`)
 */

import React, { useRef, useState } from 'react';
import {
  Bookmark,
  ChevronDown,
  ChevronRight,
  Copy,
  Download,
  Lock,
  RotateCcw,
  Shuffle,
  Sparkles,
  Undo2,
  Unlock,
  Upload,
  X,
} from 'lucide-react';
import {
  DEFAULT_RECIPES_BY_MORPHOLOGY,
  SLIDER_SPECS,
  WEBB_PALETTES,
  encodeRecipeHash,
  isRecipeModifiedFromPreset,
  shuffleLayerSeed,
  shuffleMainSeed,
  validateRecipe,
  varyRecipe,
  type NebulaCreationSliders,
  type NebulaLayerKey,
  type NebulaLayerLocks,
  type NebulaRecipe,
  type WebbPaletteId,
} from './volumetricNebulaRecipes';
import { VOLUMETRIC_NEBULA_PRESETS, type VolumetricNebulaMorphology } from './volumetricNebulaTypes';

const LAYER_LABELS: readonly { key: NebulaLayerKey; label: string }[] = [
  { key: 'form', label: 'Form' },
  { key: 'pulses', label: 'Ejections' },
  { key: 'threads', label: 'Threads' },
  { key: 'dust', label: 'Dust' },
];

export interface NebulaCreateDrawerProps {
  recipe: NebulaRecipe;
  locks: NebulaLayerLocks;
  canUndo: boolean;
  savedCount: number;
  onChangeRecipe: (next: NebulaRecipe, pushUndo?: boolean) => void;
  onToggleLock: (layer: NebulaLayerKey) => void;
  onUndo: () => void;
  onOpenLibrary: () => void;
  onClose: () => void;
  onDragChange: (dragging: boolean) => void;
}

export const NebulaCreateDrawer: React.FC<NebulaCreateDrawerProps> = ({
  recipe,
  locks,
  canUndo,
  savedCount,
  onChangeRecipe,
  onToggleLock,
  onUndo,
  onOpenLibrary,
  onClose,
  onDragChange,
}) => {
  const [seedsOpen, setSeedsOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [importError, setImportError] = useState('');
  const fileRef = useRef<HTMLInputElement | null>(null);

  const isModified = isRecipeModifiedFromPreset(recipe);
  const lockedCount = Object.values(locks).filter(Boolean).length;
  const isRing = recipe.preset === 'ring';
  const presetSpec =
    VOLUMETRIC_NEBULA_PRESETS.find((p) => p.id === recipe.preset) ?? VOLUMETRIC_NEBULA_PRESETS[0];

  const updateSlider = (key: keyof NebulaCreationSliders, val: number, pushUndo = false) => {
    const clamped = Math.max(0, Math.min(1, Number(val.toFixed(2))));
    onChangeRecipe({ ...recipe, sliders: { ...recipe.sliders, [key]: clamped } }, pushUndo);
  };

  const handleExport = () => {
    const blob = new Blob([JSON.stringify(recipe, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${recipe.preset}-${recipe.seed}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setImportError('');
    if (file.size > 16384) {
      setImportError('Recipe exceeds 16 KiB limit.');
      return;
    }
    try {
      const parsed = validateRecipe(JSON.parse(await file.text()));
      if (!parsed) throw new Error('Invalid');
      onChangeRecipe(parsed, true);
    } catch {
      setImportError('Invalid nebula recipe JSON.');
    }
  };

  const handleCopy = async () => {
    const json = JSON.stringify(recipe);
    const hash = encodeRecipeHash(recipe);
    try {
      window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}${hash}`);
    } catch {
      // Ignore history restriction
    }
    try {
      await navigator.clipboard.writeText(json);
    } catch {
      // Hash updated even if clipboard blocked
    }
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  };

  return (
    <aside
      className="absolute top-0 right-0 bottom-0 z-20 w-[316px] sm:w-[344px] flex flex-col border-l border-white/15 bg-[#070b13]/92 backdrop-blur-xl text-[#eaf1fb] shadow-2xl"
      aria-label="Nebula Creation Studio"
    >
      {/* Header */}
      <div className="shrink-0 flex items-center justify-between gap-2 px-4 py-3 border-b border-white/10">
        <div>
          <div className="font-mono text-[9.5px] uppercase tracking-[0.18em] text-[#f5b84c]">
            Creation Studio
          </div>
          <h2 className="font-display text-[15px] font-semibold leading-tight text-white">
            Shape the outflow
          </h2>
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            disabled={!canUndo}
            onClick={onUndo}
            title="Undo"
            className="size-7 inline-flex items-center justify-center rounded border border-white/15 text-slate-300 hover:text-white hover:border-white/35 disabled:opacity-30 cursor-pointer"
          >
            <Undo2 className="size-3.5" />
          </button>
          <button
            type="button"
            onClick={onOpenLibrary}
            title="My nebulae"
            className="relative size-7 inline-flex items-center justify-center rounded border border-white/15 text-slate-300 hover:text-[#f5b84c] hover:border-[#f5b84c]/45 cursor-pointer"
          >
            <Bookmark className="size-3.5" />
            {savedCount > 0 && (
              <span className="absolute -top-1 -right-1 px-1 rounded-full bg-[#f5b84c] text-[#05070c] font-mono text-[8.5px] font-bold leading-3">
                {savedCount}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={onClose}
            title="Close creation studio"
            className="size-7 inline-flex items-center justify-center rounded border border-white/15 text-slate-300 hover:text-white hover:border-white/35 cursor-pointer"
          >
            <X className="size-3.5" />
          </button>
        </div>
      </div>

      {/* Scrollable Controls */}
      <div className="flex-1 min-h-0 overflow-y-auto px-4 py-3 space-y-3.5 text-[11px]">
        {/* Preset & Seed */}
        <div className="grid grid-cols-[1fr_1fr_auto] gap-2 items-end">
          <label className="space-y-1">
            <span className="font-mono text-[9.5px] uppercase tracking-[0.12em] text-slate-400">Preset</span>
            <select
              value={isModified ? 'custom' : recipe.preset}
              onChange={(e) => {
                const nextId = e.target.value as VolumetricNebulaMorphology;
                const nextRec = DEFAULT_RECIPES_BY_MORPHOLOGY[nextId];
                if (nextRec) onChangeRecipe({ ...nextRec, layerSeeds: { ...nextRec.layerSeeds }, sliders: { ...nextRec.sliders } }, true);
              }}
              className="w-full h-8 px-2 rounded border border-white/15 bg-black/50 text-white font-mono text-[10.5px] focus:border-[#58c4ff] outline-none"
            >
              {VOLUMETRIC_NEBULA_PRESETS.map((p) => (
                <option key={p.id} value={p.id}>{p.shortLabel}</option>
              ))}
              {isModified && <option value="custom" disabled>Custom</option>}
            </select>
          </label>
          <label className="space-y-1">
            <span className="font-mono text-[9.5px] uppercase tracking-[0.12em] text-slate-400">Seed</span>
            <input
              type="number"
              min={0}
              max={4294967295}
              value={recipe.seed}
              onChange={(e) => onChangeRecipe({ ...recipe, seed: Math.max(0, Math.floor(Number(e.target.value) || 0)) }, true)}
              className="w-full h-8 px-2 rounded border border-white/15 bg-black/50 text-white font-mono text-[10.5px] focus:border-[#58c4ff] outline-none tabular-nums"
            />
          </label>
          <button
            type="button"
            title="Random seed (keeps sliders)"
            onClick={() => onChangeRecipe(shuffleMainSeed(recipe, locks), true)}
            className="h-8 w-8 inline-flex items-center justify-center rounded border border-white/15 bg-black/40 text-slate-200 hover:border-[#58c4ff]/55 hover:text-[#58c4ff] cursor-pointer"
          >
            <Shuffle className="size-3.5" />
          </button>
        </div>

        <button
          type="button"
          onClick={() => onChangeRecipe(varyRecipe(recipe, locks), true)}
          className="w-full h-8 inline-flex items-center justify-center gap-1.5 rounded border border-[#f5b84c]/40 bg-[#f5b84c]/12 text-[#f5b84c] font-mono text-[10.5px] uppercase tracking-[0.1em] hover:bg-[#f5b84c]/22 cursor-pointer transition-colors"
        >
          <Sparkles className="size-3.5" />
          New nebula
        </button>

        {/* 11 Parametric Sliders */}
        <div className="space-y-2.5 pt-1">
          {SLIDER_SPECS.map((spec) => {
            const label = isRing && spec.ringLabel ? spec.ringLabel : spec.label;
            const raw = recipe.sliders[spec.key];
            const pct = Math.round(raw * 100);
            return (
              <div key={spec.key} className="space-y-1" title={`${spec.hint}${spec.rebake ? '' : ' (instant)'}`}>
                <div className="flex items-center justify-between text-[10.5px]">
                  <span className="text-slate-200 flex items-center gap-1.5">
                    {label}
                    {!spec.rebake && <span className="size-1.5 rounded-full bg-emerald-400/75" title="Zero-rebake instant update" />}
                  </span>
                  <span className="font-mono tabular-nums text-[#f5b84c] text-[10px]">{pct}</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    aria-label={`Decrease ${label}`}
                    onClick={() => updateSlider(spec.key, (pct - 1) / 100, true)}
                    className="size-5 inline-flex items-center justify-center rounded-full border border-white/15 text-slate-300 hover:border-white/40 hover:text-white cursor-pointer text-[11px] leading-none"
                  >
                    −
                  </button>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.01}
                    value={raw}
                    aria-label={label}
                    onPointerDown={() => {
                      if (spec.rebake) onDragChange(true);
                    }}
                    onPointerUp={() => {
                      if (spec.rebake) onDragChange(false);
                    }}
                    onPointerCancel={() => {
                      if (spec.rebake) onDragChange(false);
                    }}
                    onChange={(e) => updateSlider(spec.key, Number(e.target.value), false)}
                    className="flex-1 accent-[#f5b84c]"
                  />
                  <button
                    type="button"
                    aria-label={`Increase ${label}`}
                    onClick={() => updateSlider(spec.key, (pct + 1) / 100, true)}
                    className="size-5 inline-flex items-center justify-center rounded-full border border-white/15 text-slate-300 hover:border-white/40 hover:text-white cursor-pointer text-[11px] leading-none"
                  >
                    +
                  </button>
                </div>
              </div>
            );
          })}
        </div>

        {/* Expandable 4-Layer Seed Controls */}
        <div className="border border-white/10 rounded bg-black/30">
          <button
            type="button"
            onClick={() => setSeedsOpen((v) => !v)}
            className="w-full px-3 py-2 flex items-center justify-between text-[10.5px] font-mono uppercase tracking-[0.08em] text-slate-300 hover:text-white cursor-pointer"
          >
            <span className="inline-flex items-center gap-1.5">
              {seedsOpen ? <ChevronDown className="size-3.5" /> : <ChevronRight className="size-3.5" />}
              Seed controls
            </span>
            <span className="text-[9.5px] text-slate-400">
              {lockedCount > 0 ? `${lockedCount} locked` : 'Linked'}
            </span>
          </button>
          {seedsOpen && (
            <div className="px-3 pb-2.5 space-y-2 border-t border-white/10 pt-2">
              {LAYER_LABELS.map(({ key, label }) => {
                const locked = locks[key];
                return (
                  <div key={key} className="grid grid-cols-[62px_1fr_auto_auto] gap-1.5 items-center">
                    <span className="text-[10px] font-mono text-slate-400">{label}</span>
                    <input
                      type="number"
                      min={0}
                      max={4294967295}
                      value={recipe.layerSeeds[key]}
                      onChange={(e) =>
                        onChangeRecipe(
                          { ...recipe, layerSeeds: { ...recipe.layerSeeds, [key]: Math.max(0, Math.floor(Number(e.target.value) || 0)) } },
                          true
                        )
                      }
                      className="h-6 px-1.5 rounded border border-white/15 bg-black/50 text-white font-mono text-[9.5px] tabular-nums"
                    />
                    <button
                      type="button"
                      onClick={() => onToggleLock(key)}
                      title={locked ? `Unlock ${label}` : `Lock ${label}`}
                      className={`h-6 px-1.5 rounded border text-[9.5px] cursor-pointer ${locked ? 'border-[#f5b84c]/55 bg-[#f5b84c]/18 text-[#f5b84c]' : 'border-white/15 text-slate-400 hover:text-white'}`}
                    >
                      {locked ? <Lock className="size-3" /> : <Unlock className="size-3" />}
                    </button>
                    <button
                      type="button"
                      onClick={() => onChangeRecipe(shuffleLayerSeed(recipe, key), true)}
                      title={`Vary only ${label}`}
                      className="h-6 w-6 inline-flex items-center justify-center rounded border border-white/15 text-slate-300 hover:border-[#58c4ff]/50 hover:text-[#58c4ff] cursor-pointer"
                    >
                      <Shuffle className="size-2.5" />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Webb HDR Palettes & Reset */}
        <div className="space-y-2 pt-1">
          <label className="block space-y-1">
            <span className="font-mono text-[9.5px] uppercase tracking-[0.12em] text-slate-400">Webb colors</span>
            <select
              value={recipe.palette}
              onChange={(e) => onChangeRecipe({ ...recipe, palette: e.target.value as WebbPaletteId }, true)}
              className="w-full h-8 px-2 rounded border border-white/15 bg-black/50 text-white font-mono text-[10.5px] focus:border-[#58c4ff] outline-none"
            >
              {WEBB_PALETTES.map((pal) => (
                <option key={pal.id} value={pal.id}>{pal.label}</option>
              ))}
            </select>
          </label>
          <button
            type="button"
            onClick={() => {
              const base = DEFAULT_RECIPES_BY_MORPHOLOGY[recipe.preset];
              if (base) onChangeRecipe({ ...base, layerSeeds: { ...base.layerSeeds }, sliders: { ...base.sliders } }, true);
            }}
            className="w-full h-7 inline-flex items-center justify-center gap-1.5 rounded border border-white/15 text-slate-300 hover:text-white hover:border-white/35 font-mono text-[10px] uppercase tracking-[0.08em] cursor-pointer"
          >
            <RotateCcw className="size-3" />
            Reset {presetSpec.shortLabel}
          </button>
        </div>

        {importError && (
          <div className="text-[10px] font-mono text-rose-400 px-2 py-1 rounded border border-rose-500/35 bg-rose-500/10">
            {importError}
          </div>
        )}
      </div>

      {/* Footer Export / Import / Copy */}
      <div className="shrink-0 px-3 py-2.5 border-t border-white/10 bg-black/35 grid grid-cols-3 gap-1.5">
        <button
          type="button"
          onClick={handleExport}
          className="h-7 inline-flex items-center justify-center gap-1 rounded border border-white/15 text-slate-200 hover:border-white/35 font-mono text-[9.5px] uppercase cursor-pointer"
        >
          <Download className="size-3" /> Export
        </button>
        <button
          type="button"
          onClick={() => fileRef.current?.click()}
          className="h-7 inline-flex items-center justify-center gap-1 rounded border border-white/15 text-slate-200 hover:border-white/35 font-mono text-[9.5px] uppercase cursor-pointer"
        >
          <Upload className="size-3" /> Import
        </button>
        <button
          type="button"
          onClick={handleCopy}
          className="h-7 inline-flex items-center justify-center gap-1 rounded border border-[#58c4ff]/40 bg-[#58c4ff]/12 text-[#58c4ff] hover:bg-[#58c4ff]/22 font-mono text-[9.5px] uppercase cursor-pointer"
        >
          <Copy className="size-3" /> {copied ? 'Copied' : 'Recipe'}
        </button>
        <input ref={fileRef} type="file" accept=".json,application/json" onChange={handleImport} className="hidden" />
      </div>
    </aside>
  );
};
