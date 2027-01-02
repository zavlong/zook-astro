/**
 * Zook Astro: Early Space Age — Spore-Style Hull Block Inspector Bar
 *
 * Floating inspector rendered beneath `DesignerToolbar` when a sculpted 3D hull block
 * is selected. Provides Move (W) / Stretch (S) / Rotate (R) gizmo mode switches,
 * bilateral Mirror X toggle, 5 per-block material/color slot pills, precision W/H/L
 * stretch sliders, Clone (D), Delete, and Deselect controls.
 */

import { Copy, FlipHorizontal2, Maximize2, Move, RotateCw, Trash2, X } from 'lucide-react';
import { cx } from '../../../core/utils/cx';
import {
  SPORE_BLOCK_DEF_BY_KIND,
  SPORE_COLOR_SLOTS,
} from '../../sim/sporeHullBlocks';
import type { CraftHullBlock, SporeBlockColorSlot } from '../../sim/types';
import type { SporeGizmoMode } from './DrydockSporeHull';

const COLOR_SWATCH: Record<SporeBlockColorSlot, string> = {
  primary: '#d4dde8',
  dark: '#334155',
  accent: '#38bdf8',
  gold: '#e8b948',
  glass: '#67e8f9',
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
    <div className="pointer-events-auto w-fit max-w-[calc(100vw-560px)] px-2.5 py-1.5 rounded-md border border-signal/55 bg-[rgb(6_12_22/0.92)] backdrop-blur-md shadow-zk-2 flex flex-wrap items-center justify-center gap-2 font-mono text-[9.5px]">
      {/* Selected Block Badge */}
      <div className="flex items-center gap-1.5 pr-2 border-r border-line">
        <span className="size-1.5 rounded-full bg-signal shadow-[0_0_6px_rgba(56,189,248,0.9)]" />
        <span className="font-semibold text-ink uppercase tracking-[0.04em] whitespace-nowrap">
          {def?.shortLabel ?? block.kind}
        </span>
      </div>

      {/* Gizmo Mode Selector: Move / Stretch / Rotate */}
      <div className="flex items-center gap-0.5 p-0.5 rounded-xs bg-fill-1 border border-line">
        {(
          [
            { id: 'translate', label: 'Move', key: 'W', Icon: Move },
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
              title={`${label} gizmo (${key})`}
              className={cx(
                'inline-flex items-center gap-1 h-6 px-1.5 rounded-[2px] cursor-pointer transition-colors whitespace-nowrap',
                active
                  ? 'bg-signal/24 text-signal font-semibold'
                  : 'text-ink-3 hover:text-ink hover:bg-fill-2'
              )}
            >
              <Icon className="size-3" />
              <span>{label}</span>
              <span className="text-[8px] opacity-65">{key}</span>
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
          'inline-flex items-center gap-1 h-6 px-2 rounded-xs border cursor-pointer transition-colors whitespace-nowrap',
          block.mirrorX
            ? 'border-ok/70 bg-ok/16 text-ok font-semibold'
            : 'border-line bg-fill-1 text-ink-3 hover:text-ink'
        )}
      >
        <FlipHorizontal2 className="size-3" />
        Mirror X
      </button>

      {/* Per-Block Color Slot Pills */}
      <div className="flex items-center gap-1 px-1.5 border-l border-r border-line">
        {SPORE_COLOR_SLOTS.map((slot) => {
          const active = block.colorSlot === slot.id;
          return (
            <button
              key={slot.id}
              type="button"
              onClick={() => onUpdateBlock({ colorSlot: slot.id })}
              title={`Paint block: ${slot.label}`}
              className={cx(
                'inline-flex items-center gap-1 h-6 px-1.5 rounded-xs border cursor-pointer transition-colors whitespace-nowrap',
                active
                  ? 'border-ink/80 bg-fill-2 text-ink font-semibold'
                  : 'border-line/70 bg-fill-1/60 text-ink-3 hover:text-ink hover:border-line'
              )}
            >
              <span
                className="size-2.5 rounded-full border border-black/40 shrink-0"
                style={{ backgroundColor: COLOR_SWATCH[slot.id] }}
              />
              <span className="text-[8.5px]">{slot.label}</span>
            </button>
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
              className="w-12 h-1 accent-signal cursor-pointer"
            />
            <span className="w-6 text-right tabular-nums text-ink">
              {block.scale[idx].toFixed(2)}
            </span>
          </label>
        ))}
      </div>

      {/* Clone / Delete / Close */}
      <div className="flex items-center gap-1 pl-1.5 border-l border-line">
        <button
          type="button"
          onClick={onDuplicate}
          title="Clone block (D)"
          className="inline-flex items-center gap-1 h-6 px-2 rounded-xs border border-line bg-fill-1 text-ink-2 hover:text-ink hover:border-signal/60 cursor-pointer whitespace-nowrap"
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
            'inline-flex items-center gap-1 h-6 px-2 rounded-xs border whitespace-nowrap',
            canDelete
              ? 'border-danger/60 bg-danger/14 text-danger hover:bg-danger/24 cursor-pointer'
              : 'border-line bg-fill-1 text-ink-3/40 cursor-not-allowed'
          )}
        >
          <Trash2 className="size-3" />
          Del
        </button>
        <button
          type="button"
          onClick={onDeselect}
          title="Deselect block (Esc)"
          aria-label="Deselect hull block"
          className="size-6 rounded-xs border border-line bg-fill-1 flex items-center justify-center text-ink-3 hover:text-ink hover:bg-fill-2 cursor-pointer"
        >
          <X className="size-3" />
        </button>
      </div>
    </div>
  );
}
