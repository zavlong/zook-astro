import { useMemo, useState } from 'react';
import { Atom, Dna, FlaskConical, GitFork, Globe, Search, Shell, Sparkles, Sprout } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { cx } from '../../core/utils/cx';
import { formatCompact, formatRelativeTime } from '../../core/utils/format';
import { Button, EmptyState, Select } from '../ui';
import { RARITY_FILTER_OPTIONS, RarityBadge } from './RarityBadge';
import type { RarityFilter } from './RarityBadge';
import type { ShowcaseItemSummary, ShowcaseItemType } from './types';

export type ShowcaseFilter = ShowcaseItemType | 'all';

const TYPE_META: Record<ShowcaseItemType, { label: string; Icon: LucideIcon }> = {
  cell_design: { label: 'Cells', Icon: Dna },
  molecule: { label: 'Molecules', Icon: Atom },
  planet: { label: 'Planets', Icon: Globe },
  flora: { label: 'Flora', Icon: Sprout },
  fungi: { label: 'Fungi', Icon: Shell },
};

const FILTERS: ShowcaseFilter[] = ['all', 'cell_design', 'molecule', 'planet', 'flora', 'fungi'];

export interface CodexShowcaseTabProps {
  items: ShowcaseItemSummary[];
  /** Fork the item into the user's Cell Designer / lab. */
  onRemix: (item: ShowcaseItemSummary) => void;
  remixingId?: string | null;
  isLoading?: boolean;
  /** Optional server-side filtering hook; local filtering still applies. */
  onFiltersChange?: (filters: { type: ShowcaseFilter; rarity: RarityFilter; query: string }) => void;
  className?: string;
}

/** Community Showcase: public cell designs, molecules, worlds and specimens with remix. */
export function CodexShowcaseTab({
  items,
  onRemix,
  remixingId = null,
  isLoading = false,
  onFiltersChange,
  className,
}: CodexShowcaseTabProps) {
  const [type, setType] = useState<ShowcaseFilter>('all');
  const [rarity, setRarity] = useState<RarityFilter>('all');
  const [query, setQuery] = useState('');

  const update = (next: Partial<{ type: ShowcaseFilter; rarity: RarityFilter; query: string }>) => {
    const merged = { type, rarity, query, ...next };
    if (next.type !== undefined) setType(next.type);
    if (next.rarity !== undefined) setRarity(next.rarity);
    if (next.query !== undefined) setQuery(next.query);
    onFiltersChange?.(merged);
  };

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return items.filter(
      (it) =>
        (type === 'all' || it.itemType === type) &&
        (rarity === 'all' || it.rarity === rarity) &&
        (!q || [it.title, it.subtitle ?? '', it.creatorDisplayName].some((s) => s.toLowerCase().includes(q)))
    );
  }, [items, type, rarity, query]);

  return (
    <div className={cx('flex flex-col gap-3', className)}>
      <div className="flex flex-wrap items-center gap-2">
        <div role="group" aria-label="Showcase type" className="flex flex-wrap items-center gap-1">
          {FILTERS.map((f) => {
            const selected = f === type;
            const meta = f === 'all' ? null : TYPE_META[f];
            return (
              <button
                key={f}
                type="button"
                aria-pressed={selected}
                onClick={() => update({ type: f })}
                className={cx(
                  'inline-flex items-center gap-1.5 h-6 px-2.5 rounded-full border text-[11.5px] font-medium cursor-pointer',
                  'transition-[color,background-color,border-color] duration-200 [&_svg]:size-3.5',
                  'focus-visible:outline-none focus-visible:shadow-glow-ice',
                  selected
                    ? 'bg-fill-3 text-ink border-accent/40'
                    : 'bg-fill-1 text-ink-2 border-rim hover:text-ink hover:bg-fill-2'
                )}
              >
                {meta ? <meta.Icon aria-hidden /> : <Sparkles aria-hidden />}
                {meta ? meta.label : 'All'}
              </button>
            );
          })}
        </div>
        <span className="flex-1" />
        <label className="relative w-48">
          <span className="sr-only">Search showcase</span>
          <Search aria-hidden className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 size-3.5 text-ink-3" />
          <input
            type="search"
            value={query}
            placeholder="Search creations"
            onChange={(e) => update({ query: e.target.value })}
            className="w-full h-7 rounded-sm border border-rim bg-fill-1 pl-7 pr-2 text-xs text-ink placeholder:text-ink-3 shadow-[inset_0_1px_0_var(--zk-spec)] focus-visible:outline-none focus-visible:border-signal/60 focus-visible:shadow-glow-ice"
          />
        </label>
        <Select<RarityFilter>
          aria-label="Rarity"
          size="sm"
          value={rarity}
          options={RARITY_FILTER_OPTIONS}
          onChange={(v) => update({ rarity: v })}
          className="w-36"
        />
      </div>

      {visible.length === 0 ? (
        <EmptyState
          icon={<Sparkles />}
          title={isLoading ? 'Loading community showcase…' : 'No creations match'}
          description="Publish your own cell designs and discoveries to the Codex to appear here."
          className="rounded-md border border-dashed border-line"
        />
      ) : (
        <ul className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
          {visible.map((it) => {
            const { Icon, label } = TYPE_META[it.itemType];
            return (
              <li
                key={it.id}
                className="flex flex-col gap-2.5 rounded-md border border-rim bg-fill-1 p-3 transition-colors hover:bg-fill-2 hover:border-line-strong"
              >
                <div className="flex items-start gap-2.5">
                  <span
                    aria-hidden
                    className="size-8 shrink-0 grid place-items-center rounded-sm border border-line text-signal [&_svg]:size-4"
                  >
                    <Icon />
                  </span>
                  <div className="flex-1 min-w-0">
                    <p className="truncate font-display text-[13.5px] font-semibold text-ink">{it.title}</p>
                    <p className="truncate text-[11px] text-ink-3">{it.subtitle || label.replace(/s$/, '')}</p>
                  </div>
                  <RarityBadge rarity={it.rarity} />
                </div>
                <div className="flex items-center gap-3 border-t border-line pt-2 text-[11px] text-ink-3 whitespace-nowrap">
                  <span className="truncate">
                    by <span className="text-ink-2">{it.creatorDisplayName}</span>
                  </span>
                  <span className="inline-flex items-center gap-1 [&_svg]:size-3.5" title="Remixes">
                    <GitFork aria-hidden />
                    <span className="zk-num text-ink-2">{formatCompact(it.remixCount)}</span>
                  </span>
                  {it.publishedAt && <span className="zk-num">{formatRelativeTime(it.publishedAt)}</span>}
                </div>
                <Button
                  variant="secondary"
                  size="xs"
                  icon={<FlaskConical />}
                  loading={remixingId === it.id}
                  disabled={Boolean(remixingId) && remixingId !== it.id}
                  onClick={() => onRemix(it)}
                  className="self-end"
                >
                  Remix into Lab
                </Button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
