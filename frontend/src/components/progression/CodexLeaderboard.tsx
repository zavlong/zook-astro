import { Trophy } from 'lucide-react';
import { cx } from '../../core/utils/cx';
import { formatInt } from '../../core/utils/format';
import { Badge, EmptyState } from '../ui';
import type { LeaderboardRow } from './types';

export interface CodexLeaderboardProps {
  /** Safe public projection only (no email / ids). */
  rows: LeaderboardRow[];
  isLoading?: boolean;
  className?: string;
}

const PODIUM = ['text-accent', 'text-ink', 'text-ink-2'];

/** Explorer leaderboard table: rank, display name, title, XP and first discoveries. */
export function CodexLeaderboard({ rows, isLoading = false, className }: CodexLeaderboardProps) {
  if (rows.length === 0) {
    return (
      <EmptyState
        icon={<Trophy />}
        title={isLoading ? 'Loading leaderboard…' : 'No ranked explorers yet'}
        description="Earn XP by scanning, surveying and publishing discoveries."
        className={cx('rounded-md border border-dashed border-line', className)}
      />
    );
  }

  return (
    <div className={cx('rounded-md border border-line overflow-hidden', className)}>
      <table className="w-full text-[12.5px]">
        <thead className="bg-fill-1">
          <tr className="text-left">
            <th scope="col" className="zk-label w-14 px-3 py-2 font-medium">
              Rank
            </th>
            <th scope="col" className="zk-label px-3 py-2 font-medium">
              Explorer
            </th>
            <th scope="col" className="zk-label px-3 py-2 font-medium text-right">
              XP
            </th>
            <th scope="col" className="zk-label px-3 py-2 font-medium text-right">
              First Disc.
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {rows.map((r) => (
            <tr
              key={`${r.rank}-${r.displayName}`}
              aria-current={r.isSelf || undefined}
              className={cx(
                'transition-colors hover:bg-fill-1',
                r.isSelf && 'bg-fill-2 shadow-[inset_2px_0_0_var(--zk-accent)]'
              )}
            >
              <td className={cx('zk-num px-3 py-2 font-semibold', PODIUM[r.rank - 1] ?? 'text-ink-3')}>
                {String(r.rank).padStart(2, '0')}
              </td>
              <td className="px-3 py-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="truncate font-medium text-ink">{r.displayName}</span>
                  {r.isSelf && <Badge tone="accent">You</Badge>}
                </div>
                <span className="block truncate text-[11px] text-ink-3">{r.rankTitle}</span>
              </td>
              <td className="zk-num px-3 py-2 text-right text-ink">{formatInt(r.xpTotal)}</td>
              <td className="zk-num px-3 py-2 text-right text-ink-2">{formatInt(r.firstDiscoveries)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
