import type React from 'react';
import { ChevronsUp } from 'lucide-react';
import { cx } from '../../core/utils/cx';
import { formatInt } from '../../core/utils/format';
import { Badge, TelemetryStat } from '../ui';
import type { ExplorerProfileSummary } from './types';

export interface ExplorerProfileHeaderProps {
  profile: ExplorerProfileSummary;
  /** Trailing slot (e.g. "View Codex" button when used outside the modal). */
  actions?: React.ReactNode;
  /** `compact` drops the stat row (for menus / popovers). */
  compact?: boolean;
  className?: string;
}

/** Rank insignia: a solar-rimmed hex reticle with stacked chevrons and the rank numeral. */
function RankInsignia({ rank }: { rank: number }) {
  return (
    <div
      aria-hidden
      className="zk-corner-ticks zk-corner-ticks-solar relative size-14 shrink-0 grid place-items-center rounded-md border border-accent/40 bg-accent-soft shadow-[inset_0_1px_0_var(--zk-spec),0_0_24px_rgb(245_184_76/0.14)]"
    >
      <svg viewBox="0 0 48 48" className="absolute inset-1.5 text-accent/60" fill="none" stroke="currentColor">
        <polygon points="24,3 42,13.5 42,34.5 24,45 6,34.5 6,13.5" strokeWidth="1" />
      </svg>
      <div className="relative flex flex-col items-center leading-none">
        <ChevronsUp className="size-3.5 text-accent" />
        <span className="zk-num mt-0.5 text-[15px] font-semibold text-ink">{rank}</span>
      </div>
    </div>
  );
}

/** XP readout for the current rank band; `null` next rank = max rank. */
function XpBar({ xp, floor, next, nextTitle }: { xp: number; floor: number; next: number | null; nextTitle?: string }) {
  const span = next !== null ? Math.max(1, next - floor) : 1;
  const pct = next === null ? 100 : Math.min(100, Math.max(0, ((xp - floor) / span) * 100));
  return (
    <div className="mt-2.5">
      <div
        role="progressbar"
        aria-label="Rank progress"
        aria-valuemin={floor}
        aria-valuemax={next ?? xp}
        aria-valuenow={xp}
        className="relative h-1.5 rounded-full bg-fill-2 border border-line overflow-hidden"
      >
        <span
          className="absolute inset-y-0 left-0 rounded-full bg-solar shadow-glow-solar transition-[width] duration-500 ease-[var(--zk-ease-out)]"
          style={{ width: `${pct}%` }}
        />
      </div>
      <div className="mt-1.5 flex items-center justify-between gap-3 text-[11px] text-ink-3 whitespace-nowrap">
        <span className="zk-num">
          <span className="text-accent">{formatInt(xp)}</span> XP
        </span>
        {next !== null ? (
          <span className="zk-num truncate">
            {formatInt(next - xp)} to {nextTitle ?? 'next rank'} · {formatInt(next)}
          </span>
        ) : (
          <span className="zk-label !text-accent">Max rank</span>
        )}
      </div>
    </div>
  );
}

/** Explorer identity row: insignia, title, level, solar XP beam and five telemetry counters. */
export function ExplorerProfileHeader({ profile, actions, compact = false, className }: ExplorerProfileHeaderProps) {
  const { stats } = profile;
  const counters: { label: string; value: number }[] = [
    { label: 'Systems', value: stats.systemsScanned },
    { label: 'Planets', value: stats.planetsSurveyed },
    { label: 'Species', value: stats.speciesCatalogued },
    { label: 'First Disc.', value: stats.firstDiscoveries },
    { label: 'Cell Designs', value: stats.cellDesignsCodexed },
  ];

  return (
    <section aria-label="Explorer profile" className={cx('flex flex-col gap-4', className)}>
      <div className="flex items-center gap-4">
        <RankInsignia rank={profile.explorerRank} />
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 min-w-0">
            <h2 className="truncate font-display text-[19px] font-semibold uppercase leading-none tracking-[0.02em] text-ink">
              {profile.rankTitle}
            </h2>
            <Badge tone="accent" variant="soft">
              Lv <span className="zk-num">{profile.explorerRank}</span>
            </Badge>
          </div>
          {profile.displayName && <p className="mt-1 truncate text-xs text-ink-2">{profile.displayName}</p>}
          <XpBar
            xp={profile.xpTotal}
            floor={profile.currentRankFloorXp}
            next={profile.nextRankXp}
            nextTitle={profile.nextRankTitle}
          />
        </div>
        {actions && <div className="shrink-0 self-start">{actions}</div>}
      </div>

      {!compact && (
        <dl className="grid grid-cols-5 gap-3 border-t border-line pt-3">
          {counters.map((c) => (
            <div key={c.label}>
              <dt className="sr-only">{c.label}</dt>
              <dd>
                <TelemetryStat
                  size="sm"
                  label={c.label}
                  value={formatInt(c.value)}
                  tone={c.label === 'First Disc.' && c.value > 0 ? 'accent' : 'default'}
                />
              </dd>
            </div>
          ))}
        </dl>
      )}
    </section>
  );
}
