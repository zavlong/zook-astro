import React, { useMemo, useState } from 'react';
import { Globe, Map as MapIcon, Microscope, Search } from 'lucide-react';
import { cx } from '../../core/utils/cx';
import { formatFixed, formatInt } from '../../core/utils/format';
import { Button, EmptyState } from '../ui';
import { FirstDiscovererBadge, RarityBadge } from '../progression/RarityBadge';
import type { DiscoveredPlanetSummary } from './types';

export interface DiscoveredPlanetPickerProps {
  planets: DiscoveredPlanetSummary[];
  onLaunch: (planetId: string) => void;
  onBrowseGalaxy?: () => void;
  /** Planet id with an in-flight launch. */
  launchingId?: string | null;
  isLoading?: boolean;
  className?: string;
}

function EnvStat({ label, value, unit }: { label: string; value: React.ReactNode; unit?: string }) {
  return (
    <div className="min-w-0">
      <dt className="zk-label !text-[9px] truncate">{label}</dt>
      <dd className="zk-num mt-0.5 text-[12px] text-ink truncate">
        {value}
        {unit && <span className="ml-0.5 text-[10px] text-ink-3">{unit}</span>}
      </dd>
    </div>
  );
}

/** Searchable Codex planet cards that seed a Cell Stage save with real physics. */
export function DiscoveredPlanetPicker({
  planets,
  onLaunch,
  onBrowseGalaxy,
  launchingId = null,
  isLoading = false,
  className,
}: DiscoveredPlanetPickerProps) {
  const [query, setQuery] = useState('');

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return planets;
    return planets.filter((p) =>
      [p.name, p.systemName ?? '', p.env.solvent, p.rarity].some((s) => s.toLowerCase().includes(q))
    );
  }, [planets, query]);

  if (!isLoading && planets.length === 0) {
    return (
      <EmptyState
        icon={<Globe />}
        title="No discovered planets yet"
        description="Survey worlds in Observatory or Space Stage to log them in your Codex, or pick any planet straight from the galaxy map."
        action={
          onBrowseGalaxy && (
            <Button variant="accent" size="sm" icon={<MapIcon />} onClick={onBrowseGalaxy}>
              Browse Galaxy
            </Button>
          )
        }
        className={cx('rounded-md border border-dashed border-line', className)}
      />
    );
  }

  return (
    <div className={cx('flex flex-col gap-3', className)}>
      <label className="relative block">
        <span className="sr-only">Search discovered planets</span>
        <Search aria-hidden className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 size-3.5 text-ink-3" />
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search by planet, system, solvent or rarity"
          className={cx(
            'w-full h-8 rounded-sm border border-line-strong bg-fill-1 pl-8 pr-2.5 text-[13px] text-ink placeholder:text-ink-3',
            'shadow-[inset_0_1px_0_var(--zk-spec)] transition-[border-color,box-shadow] duration-200',
            'hover:border-line-strong focus-visible:outline-none focus-visible:border-signal/60 focus-visible:shadow-glow-ice'
          )}
        />
      </label>

      {visible.length === 0 ? (
        <p className="py-6 text-center text-xs text-ink-3">No planets match “{query}”.</p>
      ) : (
        <ul className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {visible.map((p) => (
            <li
              key={p.id}
              className="flex flex-col gap-2.5 rounded-md border border-rim bg-fill-1 p-3 transition-colors hover:bg-fill-2 hover:border-line-strong"
            >
              <div className="flex items-start gap-2">
                <div className="flex-1 min-w-0">
                  <p className="truncate font-display text-[13.5px] font-semibold text-ink">{p.name}</p>
                  {p.systemName && <p className="truncate text-[11px] text-ink-3">{p.systemName}</p>}
                </div>
                <RarityBadge rarity={p.rarity} />
              </div>
              <dl className="grid grid-cols-5 gap-2 border-y border-line py-2">
                <EnvStat label="Solvent" value={<span className="capitalize">{p.env.solvent}</span>} />
                <EnvStat label="Temp" value={formatInt(p.env.surfaceTempK)} unit="K" />
                <EnvStat label="Press" value={formatFixed(p.env.pressureAtm, 2)} unit="atm" />
                <EnvStat label="Grav" value={formatFixed(p.env.gravityG, 2)} unit="g" />
                <EnvStat label="Rad" value={formatFixed(p.env.radiationFlux, 2)} unit="S⊕" />
              </dl>
              <div className="flex items-center gap-2">
                {p.isFirstDiscoverer && <FirstDiscovererBadge />}
                <span className="flex-1" />
                <Button
                  variant="secondary"
                  size="xs"
                  icon={<Microscope />}
                  loading={launchingId === p.id}
                  disabled={Boolean(launchingId) && launchingId !== p.id}
                  onClick={() => onLaunch(p.id)}
                >
                  Launch
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
