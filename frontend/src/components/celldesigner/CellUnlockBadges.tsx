import React, { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Check, Lock, Sparkles } from 'lucide-react';
import {
  unlockFullKey,
  unlocksApi,
  type ExplorerUnlock,
  type UnlockRuleDef,
} from '../../core/api/unlocksApi';
import { useSession } from '../../core/api/useSession';
import { cx } from '../../core/utils/cx';

export interface CellUnlockSpec {
  fullKey: string;
  unlockType: string;
  unlockKey: string;
  label: string;
  requirement: string;
}

export const CELL_UNLOCK_CATALOG: CellUnlockSpec[] = [
  {
    fullKey: 'solvent:ammonia',
    unlockType: 'solvent',
    unlockKey: 'ammonia',
    label: 'Ammonia Solvent',
    requirement: 'Scan an ammonia-solvent world',
  },
  {
    fullKey: 'solvent:methane',
    unlockType: 'solvent',
    unlockKey: 'methane',
    label: 'Methane Solvent',
    requirement: 'Scan a methane or hydrocarbon world',
  },
  {
    fullKey: 'biochem_trait:piezophile_membrane',
    unlockType: 'biochem_trait',
    unlockKey: 'piezophile_membrane',
    label: 'Piezophile Membrane',
    requirement: 'Scan a high-pressure (≥5 atm) world or hydrothermal vent',
  },
  {
    fullKey: 'biochem_trait:radiotrophic_melanin',
    unlockType: 'biochem_trait',
    unlockKey: 'radiotrophic_melanin',
    label: 'Radiotrophic Melanin',
    requirement: 'Scan a high-radiation or flare-star world',
  },
  {
    fullKey: 'organelle:bioluminescent_vesicle',
    unlockType: 'organelle',
    unlockKey: 'bioluminescent_vesicle',
    label: 'Bioluminescent Vesicle',
    requirement: 'Catalog a rare or exotic fungus specimen',
  },
  {
    fullKey: 'pigment:infrared_chlorophyll',
    unlockType: 'pigment',
    unlockKey: 'infrared_chlorophyll',
    label: 'Infrared Chlorophyll',
    requirement: 'Scan an exotic flora specimen or reef site',
  },
  {
    fullKey: 'biochem_trait:antifreeze_glycoprotein',
    unlockType: 'biochem_trait',
    unlockKey: 'antifreeze_glycoprotein',
    label: 'Antifreeze Glycoprotein',
    requirement: 'Scan a cryo world or ice cliff feature',
  },
];

export interface CellUnlockBadgesProps {
  unlocks: ExplorerUnlock[];
  catalog?: UnlockRuleDef[];
  className?: string;
}

function mergeCatalog(serverCatalog?: UnlockRuleDef[]): CellUnlockSpec[] {
  const byKey = new Map<string, CellUnlockSpec>();
  for (const spec of CELL_UNLOCK_CATALOG) {
    byKey.set(spec.fullKey, spec);
  }
  if (serverCatalog) {
    for (const def of serverCatalog) {
      const fullKey = unlockFullKey(def.unlockType, def.unlockKey);
      const existing = byKey.get(fullKey);
      byKey.set(fullKey, {
        fullKey,
        unlockType: def.unlockType,
        unlockKey: def.unlockKey,
        label: def.title || existing?.label || def.unlockKey,
        requirement: def.requirement || def.description || existing?.requirement || 'Explore the galaxy to unlock',
      });
    }
  }
  return Array.from(byKey.values());
}

/**
 * Pure presentational badge list showing earned vs locked Cell Stage bio-unlocks.
 */
export const CellUnlockBadges: React.FC<CellUnlockBadgesProps> = ({
  unlocks,
  catalog,
  className,
}) => {
  const earnedSet = useMemo(() => {
    const s = new Set<string>();
    for (const u of unlocks) {
      s.add(unlockFullKey(u.unlockType, u.unlockKey));
    }
    return s;
  }, [unlocks]);

  const items = useMemo(() => mergeCatalog(catalog), [catalog]);
  const earnedCount = items.filter((i) => earnedSet.has(i.fullKey)).length;

  return (
    <section className={cx('flex flex-col gap-2 pt-3 border-t border-line', className)} aria-label="Bio-Unlocks">
      <div className="flex items-center justify-between gap-2">
        <h3 className="zk-label inline-flex items-center gap-1.5">
          <Sparkles className="size-3 text-signal" aria-hidden />
          Bio-Unlocks
        </h3>
        <span className="zk-num text-[10.5px] font-mono text-ink-3">
          {earnedCount}/{items.length}
        </span>
      </div>

      <ul className="flex flex-col gap-1.5">
        {items.map((item) => {
          const earned = earnedSet.has(item.fullKey);
          return (
            <li
              key={item.fullKey}
              data-unlock-key={item.fullKey}
              data-unlock-state={earned ? 'earned' : 'locked'}
              title={item.requirement}
              className={cx(
                'flex items-start gap-2 rounded-sm border px-2.5 py-1.5 transition-colors',
                earned
                  ? 'border-signal/40 bg-fill-2 text-ink'
                  : 'border-line bg-surface-2/40 text-ink-3'
              )}
            >
              <span
                aria-hidden
                className={cx(
                  'mt-0.5 size-4 shrink-0 grid place-items-center rounded-full border [&_svg]:size-2.5',
                  earned
                    ? 'border-signal/60 text-signal bg-signal/10'
                    : 'border-line-strong text-ink-3'
                )}
              >
                {earned ? <Check /> : <Lock />}
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2">
                  <span className={cx('text-[11.5px] font-medium truncate', earned ? 'text-ink' : 'text-ink-2')}>
                    {item.label}
                  </span>
                  <span
                    className={cx(
                      'font-mono text-[9px] uppercase tracking-[0.06em] shrink-0',
                      earned ? 'text-signal' : 'text-ink-3'
                    )}
                  >
                    {earned ? 'Unlocked' : 'Locked'}
                  </span>
                </div>
                <p className="text-[10px] leading-snug text-ink-3">{item.requirement}</p>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
};

/**
 * Connected wrapper that fetches `GET /api/progression/unlocks` when signed in.
 */
export const CellUnlockBadgesSection: React.FC<{ className?: string }> = ({ className }) => {
  const { isAuthenticated } = useSession();
  const query = useQuery({
    queryKey: ['progression', 'unlocks'],
    queryFn: () => unlocksApi.getUnlocks(),
    enabled: isAuthenticated,
    staleTime: 60_000,
  });

  return (
    <CellUnlockBadges
      unlocks={query.data?.unlocks ?? []}
      catalog={query.data?.catalog}
      className={className}
    />
  );
};
