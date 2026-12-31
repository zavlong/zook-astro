import { useEffect, useMemo, useState } from 'react';
import { CircleCheck, FastForward, History, Timer } from 'lucide-react';
import { cx } from '../../core/utils/cx';
import { formatCountdown, formatInt, formatSigned } from '../../core/utils/format';
import { Badge, Button, Popover } from '../ui';
import { POPOVER_ABOVE } from './EmpireTreasuryBar';
import type { HudPopoverPlacement } from './EmpireTreasuryBar';
import type { TurnHistoryPoint, TurnTriggerKind } from './types';

export interface StardateTurnControlProps {
  stardate: number;
  mode: 'solo' | 'multiplayer';
  /** Solo, or multiplayer host in `manual` turn mode. */
  onAdvance?: () => void;
  isAdvancing?: boolean;
  /** Multiplayer: whether this player can force-advance (host in manual mode). */
  canAdvance?: boolean;
  /** Multiplayer readiness. */
  isReady?: boolean;
  onToggleReady?: (ready: boolean) => void;
  isTogglingReady?: boolean;
  readyCount?: number;
  playerCount?: number;
  turnMode?: TurnTriggerKind;
  /** ISO / epoch ms of the next scheduled tick. */
  nextTickAt?: string | number | null;
  history?: TurnHistoryPoint[];
  /** Fired when the history popover opens (lazy-load hook). */
  onOpenHistory?: () => void;
  popoverPlacement?: HudPopoverPlacement;
  className?: string;
}

const TRIGGER_LABEL: Record<TurnTriggerKind, string> = { manual: 'Host', all_ready: 'All ready', scheduled: 'Tick' };

/** Re-renders once a second while a target time is set; returns ms remaining. */
function useCountdown(target?: string | number | null): number | null {
  const targetMs = target == null ? null : typeof target === 'number' ? target : Date.parse(target);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (targetMs == null || Number.isNaN(targetMs)) return;
    const t = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, [targetMs]);
  return targetMs == null || Number.isNaN(targetMs) ? null : Math.max(0, targetMs - now);
}

function Sparkline({ points }: { points: TurnHistoryPoint[] }) {
  const path = useMemo(() => {
    if (points.length < 2) return '';
    const scores = points.map((p) => p.score);
    const min = Math.min(...scores);
    const span = Math.max(1, Math.max(...scores) - min);
    return points
      .map((p, i) => `${((i / (points.length - 1)) * 100).toFixed(2)},${(28 - ((p.score - min) / span) * 24).toFixed(2)}`)
      .join(' ');
  }, [points]);
  if (!path) return null;
  return (
    <svg viewBox="0 0 100 32" preserveAspectRatio="none" className="h-10 w-full" aria-hidden>
      <polyline points={path} fill="none" stroke="var(--zk-signal)" strokeWidth="1.5" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

function HistoryPanel({ history }: { history: TurnHistoryPoint[] }) {
  const ordered = [...history].sort((a, b) => a.stardate - b.stardate);
  const recent = ordered.slice(-12).reverse();
  return (
    <div>
      <div className="px-4 pt-3 pb-2 border-b border-line">
        <p className="font-display text-[13px] font-semibold uppercase tracking-[0.06em] text-ink">Turn History</p>
        <p className="mt-0.5 text-[11px] text-ink-3">Empire score per stardate year</p>
      </div>
      {ordered.length === 0 ? (
        <p className="px-4 py-6 text-center text-xs text-ink-3">No years advanced yet.</p>
      ) : (
        <>
          <div className="px-4 pt-2">
            <Sparkline points={ordered.slice(-24)} />
          </div>
          <ol className="max-h-56 overflow-y-auto divide-y divide-line">
            {recent.map((p) => {
              const prev = ordered[ordered.indexOf(p) - 1];
              const delta = prev ? p.score - prev.score : 0;
              return (
                <li key={p.stardate} className="flex items-center gap-3 px-4 py-1.5 text-[12px]">
                  <span className="zk-num w-12 text-ink-2">{p.stardate}</span>
                  <span className="zk-num flex-1 text-ink">{formatInt(p.score)}</span>
                  {prev && (
                    <span className={cx('zk-num text-[11px]', delta >= 0 ? 'text-ok' : 'text-danger')}>
                      {formatSigned(delta)}
                    </span>
                  )}
                  {p.rank !== undefined && <span className="zk-num text-[11px] text-ink-3">#{p.rank}</span>}
                  {p.triggerKind && <span className="zk-label w-14 text-right">{TRIGGER_LABEL[p.triggerKind]}</span>}
                </li>
              );
            })}
          </ol>
        </>
      )}
    </div>
  );
}

/** Compact glass stardate control: solo Advance Year, or multiplayer Ready + quorum + timer + history. */
export function StardateTurnControl({
  stardate,
  mode,
  onAdvance,
  isAdvancing = false,
  canAdvance = false,
  isReady = false,
  onToggleReady,
  isTogglingReady = false,
  readyCount = 0,
  playerCount = 0,
  turnMode,
  nextTickAt,
  history,
  onOpenHistory,
  popoverPlacement = 'above',
  className,
}: StardateTurnControlProps) {
  const remaining = useCountdown(turnMode === 'scheduled' || nextTickAt ? nextTickAt : null);
  const multiplayer = mode === 'multiplayer';
  const quorum = playerCount > 0 && readyCount >= playerCount;

  return (
    <div
      role="group"
      aria-label="Stardate turn control"
      className={cx('zk-overlay-panel inline-flex items-center gap-2 rounded-md p-1 pl-3 whitespace-nowrap', className)}
    >
      <div className="flex items-baseline gap-2" aria-live="polite">
        <span className="zk-label">Stardate</span>
        <span className="zk-num text-[17px] font-semibold leading-none tracking-[-0.01em] text-ink">{stardate}</span>
      </div>

      <span aria-hidden className="h-5 w-px bg-line" />

      {multiplayer && (
        <>
          <Badge tone={quorum ? 'ok' : 'neutral'} dot={quorum} title="Players ready">
            <span className="zk-num">
              {readyCount}/{playerCount}
            </span>{' '}
            Ready
          </Badge>
          {remaining !== null && (
            <span className="zk-hud-pill !h-6 !px-2 !gap-1.5 text-[11px]" title="Next scheduled tick">
              <Timer aria-hidden className="size-3.5 text-signal" />
              <span className="zk-num text-ink">{formatCountdown(remaining)}</span>
            </span>
          )}
        </>
      )}

      {history && (
        <Popover
          label="Turn history"
          width={320}
          align="end"
          panelClassName={popoverPlacement === 'above' ? POPOVER_ABOVE : undefined}
          trigger={({ open, toggle, triggerProps }) => (
            <Button
              variant="ghost"
              size="sm"
              iconOnly
              aria-label="Turn history"
              aria-pressed={open}
              icon={<History />}
              {...triggerProps}
              onClick={() => {
                if (!open) onOpenHistory?.();
                toggle();
              }}
            />
          )}
        >
          <HistoryPanel history={history} />
        </Popover>
      )}

      {multiplayer && onToggleReady && (
        <Button
          variant={isReady ? 'accent' : 'secondary'}
          size="sm"
          aria-pressed={isReady}
          icon={<CircleCheck />}
          loading={isTogglingReady}
          onClick={() => onToggleReady(!isReady)}
        >
          {isReady ? 'Ready' : `Ready for ${stardate + 1}`}
        </Button>
      )}

      {onAdvance && (!multiplayer || canAdvance) && (
        <Button variant="primary" size="sm" icon={<FastForward />} loading={isAdvancing} onClick={onAdvance}>
          Advance Year
        </Button>
      )}
    </div>
  );
}
