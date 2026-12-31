import { Atom, Dna, Globe, Leaf, Microscope, Mountain, Shell, Sprout, Sun, Trees } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { cx } from '../../core/utils/cx';
import { formatDate, formatFixed, formatInt } from '../../core/utils/format';
import { Button, EmptyState } from '../ui';
import { FirstDiscovererBadge, RarityBadge } from './RarityBadge';
import type { CodexEntrySummary, CodexEntryType } from './types';

export const CODEX_ENTRY_META: Record<CodexEntryType, { label: string; Icon: LucideIcon }> = {
  system: { label: 'Star System', Icon: Sun },
  planet: { label: 'Planet', Icon: Globe },
  biome: { label: 'Biome', Icon: Trees },
  landmark: { label: 'Landmark', Icon: Mountain },
  flora: { label: 'Flora', Icon: Sprout },
  fungi: { label: 'Fungi', Icon: Shell },
  cell_design: { label: 'Cell Design', Icon: Dna },
  molecule: { label: 'Molecule', Icon: Atom },
};

export interface CodexEntryGridProps {
  entries: CodexEntrySummary[];
  /** Shown on `planet` entries that carry `planetEnv`. */
  onLaunchCellStage?: (entry: CodexEntrySummary) => void;
  onSelectEntry?: (entry: CodexEntrySummary) => void;
  launchingId?: string | null;
  emptyTitle?: string;
  emptyDescription?: string;
  className?: string;
}

/** Codex discovery cards with rarity, First-Discoverer credit and Cell Stage launch on planets. */
export function CodexEntryGrid({
  entries,
  onLaunchCellStage,
  onSelectEntry,
  launchingId = null,
  emptyTitle = 'Nothing logged yet',
  emptyDescription = 'Scan bodies and specimens in the field to fill this Codex section.',
  className,
}: CodexEntryGridProps) {
  if (entries.length === 0) {
    return (
      <EmptyState
        icon={<Leaf />}
        title={emptyTitle}
        description={emptyDescription}
        className={cx('rounded-md border border-dashed border-line', className)}
      />
    );
  }

  return (
    <ul className={cx('grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2', className)}>
      {entries.map((e) => {
        const { Icon, label } = CODEX_ENTRY_META[e.entryType];
        const canLaunch = e.entryType === 'planet' && Boolean(e.planetEnv) && Boolean(onLaunchCellStage);
        return (
          <li
            key={e.id}
            className={cx(
              'flex flex-col gap-2 rounded-md border bg-fill-1 p-3 transition-colors hover:bg-fill-2',
              e.isFirstDiscoverer ? 'border-accent/30' : 'border-rim hover:border-line-strong'
            )}
          >
            <div className="flex items-start gap-2.5">
              <span
                aria-hidden
                className="size-8 shrink-0 grid place-items-center rounded-sm border border-line bg-fill-1 text-signal [&_svg]:size-4"
              >
                <Icon />
              </span>
              <div className="flex-1 min-w-0">
                {onSelectEntry ? (
                  <button
                    type="button"
                    onClick={() => onSelectEntry(e)}
                    className="block max-w-full truncate text-left font-display text-[13.5px] font-semibold text-ink hover:text-signal cursor-pointer focus-visible:outline-none focus-visible:text-signal"
                  >
                    {e.title}
                  </button>
                ) : (
                  <p className="truncate font-display text-[13.5px] font-semibold text-ink">{e.title}</p>
                )}
                <p className="truncate text-[11px] text-ink-3">{e.subtitle || label}</p>
              </div>
              <RarityBadge rarity={e.rarity} />
            </div>

            {e.planetEnv && (
              <p className="zk-num flex flex-wrap gap-x-3 gap-y-0.5 border-t border-line pt-2 text-[11px] text-ink-2">
                <span className="capitalize">{e.planetEnv.solvent}</span>
                <span>
                  {formatInt(e.planetEnv.surfaceTempK)}
                  <span className="text-ink-3"> K</span>
                </span>
                <span>
                  {formatFixed(e.planetEnv.pressureAtm, 2)}
                  <span className="text-ink-3"> atm</span>
                </span>
                <span>
                  {formatFixed(e.planetEnv.gravityG, 2)}
                  <span className="text-ink-3"> g</span>
                </span>
              </p>
            )}

            <div className="mt-auto flex items-center gap-2 min-h-6">
              {e.isFirstDiscoverer ? (
                <FirstDiscovererBadge />
              ) : (
                <time dateTime={e.discoveredAt} className="zk-num text-[10.5px] text-ink-3">
                  {formatDate(e.discoveredAt)}
                </time>
              )}
              {e.originGalaxyName && (
                <span className="truncate text-[10.5px] text-ink-3" title="Origin galaxy">
                  · {e.originGalaxyName}
                </span>
              )}
              <span className="flex-1" />
              {canLaunch && (
                <Button
                  variant="secondary"
                  size="xs"
                  icon={<Microscope />}
                  loading={launchingId === e.id}
                  onClick={() => onLaunchCellStage?.(e)}
                >
                  Launch Cell Stage
                </Button>
              )}
            </div>
          </li>
        );
      })}
    </ul>
  );
}
