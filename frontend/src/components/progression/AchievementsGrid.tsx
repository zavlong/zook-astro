import { Award, Lock } from 'lucide-react';
import { cx } from '../../core/utils/cx';
import { formatDate, formatInt } from '../../core/utils/format';
import type { AchievementSummary } from './types';

export interface AchievementsGridProps {
  achievements: AchievementSummary[];
  /** Cap the number of tiles (unlocked first). */
  limit?: number;
  className?: string;
}

/** Achievement showcase: unlocked tiles glow solar with dates; locked tiles are dimmed with progress. */
export function AchievementsGrid({ achievements, limit, className }: AchievementsGridProps) {
  const sorted = [...achievements].sort((a, b) => {
    const au = a.unlockedAt ? 1 : 0;
    const bu = b.unlockedAt ? 1 : 0;
    if (au !== bu) return bu - au;
    return (b.unlockedAt ?? '').localeCompare(a.unlockedAt ?? '');
  });
  const shown = limit ? sorted.slice(0, limit) : sorted;

  return (
    <ul className={cx('grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2', className)}>
      {shown.map((a) => {
        const unlocked = Boolean(a.unlockedAt);
        const hidden = a.secret && !unlocked;
        const pct = a.progress ? Math.min(100, (a.progress.current / Math.max(1, a.progress.target)) * 100) : 0;
        return (
          <li
            key={a.key}
            className={cx(
              'flex items-start gap-2.5 rounded-md border p-2.5 transition-colors',
              unlocked ? 'border-accent/30 bg-fill-2' : 'border-line bg-fill-1'
            )}
          >
            <span
              aria-hidden
              className={cx(
                'size-7 shrink-0 grid place-items-center rounded-sm border [&_svg]:size-3.5',
                unlocked
                  ? 'border-accent/40 bg-accent-soft text-accent shadow-[0_0_12px_rgb(245_184_76/0.18)]'
                  : 'border-line text-ink-3'
              )}
            >
              {unlocked ? <Award /> : <Lock />}
            </span>
            <div className="flex-1 min-w-0">
              <p className={cx('truncate text-[12.5px] font-semibold', unlocked ? 'text-ink' : 'text-ink-2')}>
                {hidden ? '???' : a.title}
              </p>
              <p className="mt-0.5 line-clamp-2 text-[11px] leading-snug text-ink-3">
                {hidden ? 'Secret achievement' : a.description}
              </p>
              {unlocked && a.unlockedAt ? (
                <time dateTime={a.unlockedAt} className="zk-num mt-1 block text-[10px] text-accent">
                  {formatDate(a.unlockedAt)}
                </time>
              ) : (
                a.progress &&
                !hidden && (
                  <div className="mt-1.5 flex items-center gap-2">
                    <span className="relative h-1 flex-1 rounded-full bg-fill-2 overflow-hidden">
                      <span className="absolute inset-y-0 left-0 bg-signal/70" style={{ width: `${pct}%` }} />
                    </span>
                    <span className="zk-num text-[10px] text-ink-3">
                      {formatInt(a.progress.current)}/{formatInt(a.progress.target)}
                    </span>
                  </div>
                )
              )}
            </div>
          </li>
        );
      })}
    </ul>
  );
}
