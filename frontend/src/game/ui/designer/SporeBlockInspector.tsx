/**
 * Zook Astro: Early Space Age — Spore-Style Hull Block Inspector Bar
 *
 * Sleek game-native floating bar rendered beneath `DesignerToolbar` when a
 * sculpted 3D hull block is selected. Provides Grab (G) / Move (W) / Stretch (S) /
 * Rotate (R) modes, bilateral Mirror X toggle, compact circular paint swatches,
 * precision W/H/L stretch sliders, Clone (D), Delete, and Deselect controls.
 */

import { Copy, FlipHorizontal2, Hand, Maximize2, RotateCw, Trash2, X } from 'lucide-react';
import { cx } from '../../../core/utils/cx';
import {
  SPORE_BLOCK_DEF_BY_KIND,
  SPORE_COLOR_SLOTS,
} from '../../sim/sporeHullBlocks';
import type { CraftHullBlock, SporeBlockColorSlot } from '../../sim/types';
import type { SporeGizmoMode } from './DrydockSporeHull';

const COLOR_SWATCH: Record<SporeBlockColorSlot, string> = {
  primary: '#d7dee6',
  dark: '#2b384a',
  accent: '#38bdf8',
  gold: '#e8b948',
  glass: '#1b6ca8',
};

export interface SporeBlockInspectorProps {
  block: CraftHullBlock;
  blockCount: number;
  gizmoMode: SporeGizmoMode;
  onChangeGizmoMode: (mode: SporeGizmoMode) => void;
  onUpdateBlock: (
    patch: Partial<Pick<CraftHullBlock, 'position' | 'rotation' | 'scale' | 'mirrorX' | 'colorSlot'>>
  ) => void;
  onDuplicate: () => void;
  onDelete: () => void;
  onDeselect: () => void;
}

export function SporeBlockInspector({
  block,
  blockCount,
  gizmoMode,
  onChangeGizmoMode,
  onUpdateBlock,
  onDuplicate,
  onDelete,
  onDeselect,
}: SporeBlockInspectorProps) {
  const def = SPORE_BLOCK_DEF_BY_KIND[block.kind];
  const canDelete = blockCount > 1;
  const scaleAxes: ReadonlyArray<{ idx: 0 | 1 | 2; label: string }> = [
    { idx: 0, label: 'W' },
    { idx: 1, label: 'H' },
    { idx: 2, label: 'L' },
  ];

  const handleScaleAxis = (idx: 0 | 1 | 2, val: number) => {
    const next: [number, number, number] = [...block.scale];
    next[idx] = val;
    onUpdateBlock({ scale: next });
  };

  return (
    <div className="pointer-events-auto w-fit max-w-[calc(100vw-560px)] px-3 py-1.5 rounded-full border border-signal/45 bg-[rgb(7_13_24/0.9)] backdrop-blur-md shadow-[0_10px_30px_rgba(0,0,0,0.55)] flex flex-wrap items-center justify-center gap-2 font-mono text-[9.5px]">
      {/* Selected Block Badge */}
      <div className="flex items-center gap-1.5 pr-2 border-r border-white/10">
        <span className="size-1.5 rounded-full bg-signal shadow-[0_0_6px_rgba(56,189,248,0.9)]" />
        <span className="font-semibold text-ink uppercase tracking-[0.05em] whitespace-nowrap">
          {def?.shortLabel ?? block.kind}
        </span>
      </div>

      {/* Mode Selector: Drag (default) / Stretch / Rotate */}
      <div className="flex items-center gap-0.5 p-0.5 rounded-full bg-white/[0.04] border border-white/10">
        {(
          [
            { id: 'grab', label: 'Drag', key: 'G', Icon: Hand },
            { id: 'scale', label: 'Stretch', key: 'S', Icon: Maximize2 },
            { id: 'rotate', label: 'Rotate', key: 'R', Icon: RotateCw },
          ] as const
        ).map(({ id, label, key, Icon }) => {
          const active = gizmoMode === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => onChangeGizmoMode(id)}
              title={`${label} (${key})`}
              className={cx(
                'inline-flex items-center gap-1 h-6 px-2 rounded-full cursor-pointer transition-colors whitespace-nowrap',
                active
                  ? 'bg-signal/26 text-sky-100 font-semibold shadow-[0_0_10px_rgba(56,189,248,0.28)]'
                  : 'text-ink-3 hover:text-ink hover:bg-white/[0.06]'
              )}
            >
              <Icon className="size-3" />
              <span>{label}</span>
              <span className="text-[7.5px] opacity-60">{key}</span>
            </button>
          );
        })}
      </div>

      {/* Bilateral Mirror X Toggle */}
      <button
        type="button"
        onClick={() => onUpdateBlock({ mirrorX: !block.mirrorX })}
        title="Toggle bilateral X-axis mirror symmetry"
        className={cx(
          'inline-flex items-center gap-1 h-6 px-2 rounded-full border cursor-pointer transition-colors whitespace-nowrap',
          block.mirrorX
            ? 'border-ok/65 bg-ok/16 text-ok font-semibold'
            : 'border-white/10 bg-white/[0.04] text-ink-3 hover:text-ink'
        )}
      >
        <FlipHorizontal2 className="size-3" />
        Mirror
      </button>

      {/* Sleek Circular Paint Swatches */}
      <div className="flex items-center gap-1.5 px-2 border-l border-r border-white/10">
        {SPORE_COLOR_SLOTS.map((slot) => {
          const active = block.colorSlot === slot.id;
          return (
            <button
              key={slot.id}
              type="button"
              onClick={() => onUpdateBlock({ colorSlot: slot.id })}
              title={`Paint: ${slot.label}`}
              aria-label={`Paint ${slot.label}`}
              className={cx(
                'size-5 rounded-full cursor-pointer transition-transform flex items-center justify-center border',
                active
                  ? 'scale-110 border-white shadow-[0_0_0_2px_rgba(56,189,248,0.75)]'
                  : 'border-white/25 hover:scale-105 hover:border-white/60'
              )}
              style={{ backgroundColor: COLOR_SWATCH[slot.id] }}
            />
          );
        })}
      </div>

      {/* Precision W / H / L Stretch Sliders */}
      <div className="flex items-center gap-2">
        {scaleAxes.map(({ idx, label }) => (
          <label
            key={label}
            className="flex items-center gap-1 text-[8.5px] text-ink-2"
            title={`Scale ${label} axis`}
          >
            <span className="font-semibold text-ink-3">{label}</span>
            <input
              type="range"
              min={0.25}
              max={2.8}
              step={0.05}
              value={block.scale[idx]}
              onChange={(e) => handleScaleAxis(idx, parseFloat(e.target.value))}
              className="w-11 h-1 accent-signal cursor-pointer"
            />
            <span className="w-5 text-right tabular-nums text-ink">
              {block.scale[idx].toFixed(1)}
            </span>
          </label>
        ))}
      </div>

      {/* Clone / Delete / Close */}
      <div className="flex items-center gap-1 pl-1.5 border-l border-white/10">
        <button
          type="button"
          onClick={onDuplicate}
          title="Clone block (D)"
          className="inline-flex items-center gap-1 h-6 px-2 rounded-full border border-white/10 bg-white/[0.04] text-ink-2 hover:text-ink hover:border-signal/60 cursor-pointer whitespace-nowrap"
        >
          <Copy className="size-3" />
          Clone
        </button>
        <button
          type="button"
          disabled={!canDelete}
          onClick={onDelete}
          title={canDelete ? 'Delete block (Del)' : 'Cannot delete the last remaining hull block'}
          className={cx(
            'inline-flex items-center gap-1 h-6 px-2 rounded-full border whitespace-nowrap',
            canDelete
              ? 'border-danger/55 bg-danger/14 text-danger hover:bg-danger/24 cursor-pointer'
              : 'border-white/10 bg-white/[0.03] text-ink-3/40 cursor-not-allowed'
          )}
        >
          <Trash2 className="size-3" />
        </button>
        <button
          type="button"
          onClick={onDeselect}
          title="Deselect block (Esc)"
          aria-label="Deselect hull block"
          className="size-6 rounded-full border border-white/10 bg-white/[0.04] flex items-center justify-center text-ink-3 hover:text-ink hover:bg-white/10 cursor-pointer"
        >
          <X className="size-3" />
        </button>
      </div>
    </div>
  );
}
