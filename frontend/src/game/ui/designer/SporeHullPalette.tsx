/**
 * Zook Astro: Early Space Age — Spore-Style 3D Hull Block Palette
 *
 * Renders the 12 sculptural hull blocks grouped by category (`Bodies & Hulls`,
 * `Cockpits & Bridges`, `Wings & Nacelles`, `Nose & Trim`) with lazy cached 3D
 * thumbnails. Supports drag-to-surface snapping (or fast click-to-add) plus a
 * `Reset Hull` action to restore the active ship class's default sculpture.
 */

import { FlipHorizontal2, RotateCcw } from 'lucide-react';
import { cx } from '../../../core/utils/cx';
import {
  SPORE_BLOCK_CATEGORIES,
  SPORE_HULL_BLOCK_DEFS,
} from '../../sim/sporeHullBlocks';
import type { SporeHullBlockKind } from '../../sim/types';

export interface SporeHullPaletteProps {
  thumbnails: Record<string, string>;
  blockCount: number;
  onStartDragHullBlock: (
    e: React.PointerEvent,
    kind: SporeHullBlockKind,
    label: string,
    defaultMirrorX: boolean
  ) => void;
  onResetHull: () => void;
}

export function SporeHullPalette({
  thumbnails,
  blockCount,
  onStartDragHullBlock,
  onResetHull,
}: SporeHullPaletteProps) {
  return (
    <div className="flex flex-col gap-2.5">
      {/* Header Hint + Reset Action */}
      <div className="flex items-center justify-between px-1 py-1 rounded-xs bg-fill-1/60 border border-line/70">
        <span className="font-mono text-[8.5px] text-ink-3">
          {blockCount} block{blockCount === 1 ? '' : 's'} · Drag onto hull
        </span>
        <button
          type="button"
          onClick={onResetHull}
          title="Reset sculpture to default class hull"
          className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-xs border border-line bg-fill-1 text-[8.5px] font-mono text-ink-2 hover:text-ink hover:border-signal/60 cursor-pointer"
        >
          <RotateCcw className="size-2.5" />
          Reset
        </button>
      </div>

      {/* Category Groups */}
      {SPORE_BLOCK_CATEGORIES.map((cat) => {
        const defs = SPORE_HULL_BLOCK_DEFS.filter((d) => d.category === cat.id);
        return (
          <div key={cat.id} className="flex flex-col gap-1">
            <div className="flex items-center justify-between px-1">
              <span className="font-mono text-[9.5px] uppercase tracking-[0.05em] text-ink-2">
                {cat.label}
              </span>
              <span className="font-mono text-[8px] text-ink-3">{defs.length}</span>
            </div>

            <div className="grid grid-cols-3 gap-1">
              {defs.map((def) => {
                const thumbUrl = thumbnails[def.kind];
                return (
                  <button
                    key={def.kind}
                    type="button"
                    onPointerDown={(e) =>
                      onStartDragHullBlock(e, def.kind, def.label, def.defaultMirrorX)
                    }
                    title={`${def.label} — Drag onto 3D hull surface or click to attach${def.defaultMirrorX ? ' (Mirror X)' : ''}`}
                    className={cx(
                      'relative flex flex-col items-center gap-0.5 p-1 rounded-sm border cursor-grab active:cursor-grabbing transition-colors',
                      'border-line bg-fill-1/85 text-ink-2 hover:border-signal/65 hover:bg-fill-2 hover:text-ink'
                    )}
                  >
                    {def.defaultMirrorX && (
                      <span
                        title="Auto-mirrors left & right"
                        className="absolute top-0.5 right-0.5 px-0.5 py-0.5 rounded-[2px] bg-ok/20 border border-ok/50 text-ok leading-none"
                      >
                        <FlipHorizontal2 className="size-2" />
                      </span>
                    )}
                    <div className="w-full aspect-square rounded-[2px] bg-[#0a1322]/90 flex items-center justify-center overflow-hidden">
                      {thumbUrl ? (
                        <img
                          src={thumbUrl}
                          alt={def.label}
                          className="w-full h-full object-contain pointer-events-none"
                          draggable={false}
                        />
                      ) : (
                        <span className="font-mono text-[8px] text-ink-3">3D</span>
                      )}
                    </div>
                    <span className="text-[8.5px] leading-[1.1] text-center line-clamp-2 w-full">
                      {def.shortLabel}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        );
      })}
    </div>
  );
}
