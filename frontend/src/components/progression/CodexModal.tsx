import { useMemo, useState } from 'react';
import { Atom, Globe, Mountain, Search, Sparkles, Sprout, Sun, Trophy } from 'lucide-react';
import { Button, Dialog, Select, Tabs } from '../ui';
import type { TabItem } from '../ui';
import { AchievementsGrid } from './AchievementsGrid';
import { CodexEntryGrid } from './CodexEntryGrid';
import { CodexLeaderboard } from './CodexLeaderboard';
import { CodexShowcaseTab } from './CodexShowcaseTab';
import type { CodexShowcaseTabProps } from './CodexShowcaseTab';
import { ExplorerProfileHeader } from './ExplorerProfileHeader';
import { RARITY_FILTER_OPTIONS } from './RarityBadge';
import type { RarityFilter } from './RarityBadge';
import type {
  AchievementSummary,
  CodexEntrySummary,
  CodexEntryType,
  ExplorerProfileSummary,
  LeaderboardRow,
} from './types';

export type CodexTab = 'planets' | 'systems' | 'biomes' | 'life' | 'creations' | 'showcase' | 'leaderboard';

type EntryTab = Exclude<CodexTab, 'showcase' | 'leaderboard'>;

const TAB_ENTRY_TYPES: Record<EntryTab, CodexEntryType[]> = {
  planets: ['planet'],
  systems: ['system'],
  biomes: ['biome', 'landmark'],
  life: ['flora', 'fungi'],
  creations: ['cell_design', 'molecule'],
};

const TAB_ITEMS: TabItem<CodexTab>[] = [
  { id: 'planets', label: 'Planets', icon: <Globe /> },
  { id: 'systems', label: 'Systems', icon: <Sun /> },
  { id: 'biomes', label: 'Biomes & Landmarks', icon: <Mountain /> },
  { id: 'life', label: 'Flora & Fungi', icon: <Sprout /> },
  { id: 'creations', label: 'Custom Cells & Molecules', icon: <Atom /> },
  { id: 'showcase', label: 'Community Showcase', icon: <Sparkles /> },
  { id: 'leaderboard', label: 'Leaderboard', icon: <Trophy /> },
];

const ID_PREFIX = 'zk-codex';
const ACHIEVEMENT_PREVIEW = 8;

export interface CodexModalProps {
  open: boolean;
  onClose: () => void;
  profile: ExplorerProfileSummary;
  achievements: AchievementSummary[];
  /** The caller's own Codex entries across every type. */
  entries: CodexEntrySummary[];
  leaderboard: LeaderboardRow[];
  /** Community Showcase tab (omit `className`). */
  showcase: Omit<CodexShowcaseTabProps, 'className'>;
  onLaunchCellStage?: (entry: CodexEntrySummary) => void;
  onSelectEntry?: (entry: CodexEntrySummary) => void;
  launchingEntryId?: string | null;
  /** Optional server-side query hook for the entry tabs; local filtering still applies. */
  onEntryFiltersChange?: (filters: { tab: CodexTab; query: string; rarity: RarityFilter }) => void;
  isLoading?: boolean;
  tab?: CodexTab;
  onTabChange?: (tab: CodexTab) => void;
  initialTab?: CodexTab;
}

/** Explorer Profile & Global Codex — profile header, achievements, and seven Codex tabs. */
export function CodexModal({
  open,
  onClose,
  profile,
  achievements,
  entries,
  leaderboard,
  showcase,
  onLaunchCellStage,
  onSelectEntry,
  launchingEntryId = null,
  onEntryFiltersChange,
  isLoading = false,
  tab,
  onTabChange,
  initialTab = 'planets',
}: CodexModalProps) {
  const [innerTab, setInnerTab] = useState<CodexTab>(initialTab);
  const [query, setQuery] = useState('');
  const [rarity, setRarity] = useState<RarityFilter>('all');
  const [showAllAchievements, setShowAllAchievements] = useState(false);
  const active = tab ?? innerTab;
  const isEntryTab = active !== 'showcase' && active !== 'leaderboard';

  const emit = (next: Partial<{ tab: CodexTab; query: string; rarity: RarityFilter }>) =>
    onEntryFiltersChange?.({ tab: active, query, rarity, ...next });

  const setTab = (t: CodexTab) => {
    setInnerTab(t);
    onTabChange?.(t);
    emit({ tab: t });
  };

  const counts = useMemo(() => {
    const c = {} as Record<EntryTab, number>;
    (Object.keys(TAB_ENTRY_TYPES) as EntryTab[]).forEach((k) => {
      c[k] = entries.filter((e) => TAB_ENTRY_TYPES[k].includes(e.entryType)).length;
    });
    return c;
  }, [entries]);

  const visible = useMemo(() => {
    if (!isEntryTab) return [];
    const types = TAB_ENTRY_TYPES[active as EntryTab];
    const q = query.trim().toLowerCase();
    return entries.filter(
      (e) =>
        types.includes(e.entryType) &&
        (rarity === 'all' || e.rarity === rarity) &&
        (!q || [e.title, e.subtitle ?? '', e.originGalaxyName ?? ''].some((s) => s.toLowerCase().includes(q)))
    );
  }, [entries, active, isEntryTab, query, rarity]);

  const tabItems = TAB_ITEMS.map((t) =>
    t.id in counts
      ? {
          ...t,
          label: (
            <>
              {t.label}
              <span className="zk-num text-[10px] text-ink-3">{counts[t.id as EntryTab]}</span>
            </>
          ),
        }
      : t
  );

  const unlockedCount = achievements.filter((a) => a.unlockedAt).length;

  return (
    <Dialog
      open={open}
      onClose={onClose}
      width={1040}
      title={<span className="uppercase tracking-[0.04em]">Explorer Codex</span>}
      description="Your rank, achievements and every discovery logged across all galaxies."
    >
      <div className="flex flex-col gap-5">
        <ExplorerProfileHeader profile={profile} />

        <section aria-label="Achievements" className="border-t border-line pt-4">
          <div className="mb-2 flex items-center gap-2">
            <h3 className="zk-label flex items-center gap-1.5">
              <span aria-hidden className="inline-block w-1.5 h-px bg-signal/70" />
              Achievements
            </h3>
            <span className="zk-num text-[10px] text-ink-3">
              <span className="text-accent">{unlockedCount}</span>/{achievements.length}
            </span>
            <span className="flex-1" />
            {achievements.length > ACHIEVEMENT_PREVIEW && (
              <Button variant="ghost" size="xs" onClick={() => setShowAllAchievements((v) => !v)}>
                {showAllAchievements ? 'Show less' : 'Show all'}
              </Button>
            )}
          </div>
          <AchievementsGrid achievements={achievements} limit={showAllAchievements ? undefined : ACHIEVEMENT_PREVIEW} />
        </section>

        <section aria-label="Global Codex" className="border-t border-line pt-3">
          <div className="overflow-x-auto -mx-1 px-1">
            <Tabs<CodexTab>
              items={tabItems}
              value={active}
              onChange={setTab}
              variant="underline"
              aria-label="Codex sections"
              idPrefix={ID_PREFIX}
              className="min-w-max"
            />
          </div>

          <div
            role="tabpanel"
            id={`${ID_PREFIX}-panel-${active}`}
            aria-labelledby={`${ID_PREFIX}-tab-${active}`}
            className="pt-3"
          >
            {isEntryTab && (
              <div className="flex flex-col gap-3">
                <div className="flex items-center gap-2">
                  <label className="relative flex-1 max-w-sm">
                    <span className="sr-only">Search Codex</span>
                    <Search
                      aria-hidden
                      className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 size-3.5 text-ink-3"
                    />
                    <input
                      type="search"
                      value={query}
                      placeholder="Search discoveries"
                      onChange={(e) => {
                        setQuery(e.target.value);
                        emit({ query: e.target.value });
                      }}
                      className="w-full h-7 rounded-sm border border-rim bg-fill-1 pl-7 pr-2 text-xs text-ink placeholder:text-ink-3 shadow-[inset_0_1px_0_var(--zk-spec)] focus-visible:outline-none focus-visible:border-signal/60 focus-visible:shadow-glow-ice"
                    />
                  </label>
                  <Select<RarityFilter>
                    aria-label="Rarity"
                    size="sm"
                    value={rarity}
                    options={RARITY_FILTER_OPTIONS}
                    onChange={(v) => {
                      setRarity(v);
                      emit({ rarity: v });
                    }}
                    className="w-36"
                  />
                  <span className="flex-1" />
                  <span className="zk-num text-[11px] text-ink-3">{visible.length} shown</span>
                </div>
                <CodexEntryGrid
                  entries={visible}
                  onLaunchCellStage={active === 'planets' ? onLaunchCellStage : undefined}
                  onSelectEntry={onSelectEntry}
                  launchingId={launchingEntryId}
                  emptyTitle={isLoading ? 'Loading Codex…' : query || rarity !== 'all' ? 'No matches' : undefined}
                />
              </div>
            )}
            {active === 'showcase' && <CodexShowcaseTab {...showcase} />}
            {active === 'leaderboard' && <CodexLeaderboard rows={leaderboard} isLoading={isLoading} />}
          </div>
        </section>
      </div>
    </Dialog>
  );
}
