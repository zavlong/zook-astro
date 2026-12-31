import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CodexModal, type CodexRarity, type CodexTab, type ShowcaseItemSummary, type ShowcaseItemType } from '../progression';
import { cellDesignerApi, type ShowcaseItem, type ShowcaseKind } from '../../core/api/cellDesignerApi';
import { isApiError } from '../../core/api/client';
import { progressionApi, progressionQueryKeys } from '../../core/api/progressionApi';
import { useSession } from '../../core/api/useSession';
import { Button, EmptyState, toast } from '../ui';
import { shellCommands } from './shellEvents';
import {
  mapAchievementsToSummaries,
  mapCodexEntryToSummary,
  mapLeaderboardToRows,
  mapProfileToSummary,
} from './codexMappers';

const VALID_SHOWCASE_RARITIES = new Set<CodexRarity>(['common', 'uncommon', 'rare', 'exotic', 'legendary']);

function mapShowcaseItem(raw: ShowcaseItem): ShowcaseItemSummary {
  const kind = (raw.kind || raw.itemType || 'cell_design') as ShowcaseItemType;
  const rarity = raw.rarity && VALID_SHOWCASE_RARITIES.has(raw.rarity) ? raw.rarity : 'common';
  return {
    id: raw.id,
    itemType: kind,
    title: raw.title,
    subtitle: raw.subtitle ?? (raw.solvent ? `${raw.solvent} solvent` : undefined),
    creatorDisplayName: raw.creatorDisplayName || 'Explorer',
    rarity,
    remixCount: Number.isFinite(raw.remixCount) ? raw.remixCount : 0,
    publishedAt: raw.publishedAt ?? raw.updatedAt,
  };
}

export interface CodexModalHostProps {
  open: boolean;
  onClose: () => void;
  tab: CodexTab;
  onTabChange: (tab: CodexTab) => void;
  /** Optional Community Showcase injection hook (wired by Phase 1D). */
  showcaseItems?: ShowcaseItemSummary[];
  onRemixShowcaseItem?: (item: ShowcaseItemSummary) => void;
}

const VALID_TABS: readonly CodexTab[] = [
  'planets',
  'systems',
  'biomes',
  'life',
  'creations',
  'showcase',
  'leaderboard',
];

export function resolveCodexTab(raw?: string): CodexTab {
  return raw && (VALID_TABS as readonly string[]).includes(raw) ? (raw as CodexTab) : 'planets';
}

/**
 * Shell container wrapping `CodexModal` with TanStack Query calls to
 * `GET /api/progression/profile`, `/codex`, and `/leaderboard`.
 */
export function CodexModalHost({
  open,
  onClose,
  tab,
  onTabChange,
  showcaseItems,
  onRemixShowcaseItem,
}: CodexModalHostProps) {
  const { user, isAuthenticated } = useSession();
  const qc = useQueryClient();
  const [searchQuery, setSearchQuery] = useState('');
  const [showcaseKind, setShowcaseKind] = useState<ShowcaseKind>('all');
  const [showcaseQueryText, setShowcaseQueryText] = useState('');
  const [remixingId, setRemixingId] = useState<string | null>(null);

  const profileQuery = useQuery({
    queryKey: progressionQueryKeys.profile(),
    queryFn: () => progressionApi.getProfile(),
    enabled: open && isAuthenticated,
    staleTime: 30_000,
  });

  const codexQuery = useQuery({
    queryKey: progressionQueryKeys.codex({ q: searchQuery || undefined, scope: 'mine' }),
    queryFn: () => progressionApi.listCodex({ q: searchQuery || undefined, scope: 'mine' }),
    enabled: open && isAuthenticated,
    staleTime: 30_000,
  });

  const leaderboardQuery = useQuery({
    queryKey: progressionQueryKeys.leaderboard(50),
    queryFn: () => progressionApi.getLeaderboard(50),
    enabled: open && isAuthenticated && tab === 'leaderboard',
    staleTime: 60_000,
  });

  const showcaseQuery = useQuery({
    queryKey: ['celldesigner', 'showcase', showcaseKind, showcaseQueryText],
    queryFn: () =>
      cellDesignerApi.listShowcase({
        kind: showcaseKind,
        q: showcaseQueryText.trim() || undefined,
      }),
    enabled: open && isAuthenticated && tab === 'showcase' && !showcaseItems,
    staleTime: 30_000,
  });

  const remixMutation = useMutation({
    mutationFn: (id: string) => cellDesignerApi.remixLoadout(id),
    onSuccess: (loadout) => {
      void qc.invalidateQueries({ queryKey: ['celldesigner', 'showcase'] });
      void qc.invalidateQueries({ queryKey: ['celldesigner', 'loadouts'] });
      toast({
        tone: 'ok',
        title: `Remixed "${loadout.name}" into your lab`,
        description: 'Open Cell Designer to customize and evolve it.',
      });
    },
    onError: (err) => {
      toast({
        tone: 'danger',
        title: 'Could not remix creation',
        description: isApiError(err) ? err.message : undefined,
      });
    },
    onSettled: () => setRemixingId(null),
  });

  const resolvedShowcaseItems = useMemo(
    () => showcaseItems ?? (showcaseQuery.data?.items ?? []).map(mapShowcaseItem),
    [showcaseItems, showcaseQuery.data]
  );

  const profile = useMemo(
    () => mapProfileToSummary(profileQuery.data?.profile, user?.displayName, user?.avatarUrl),
    [profileQuery.data?.profile, user?.displayName, user?.avatarUrl]
  );

  const achievements = useMemo(
    () => mapAchievementsToSummaries(profileQuery.data?.achievements, profileQuery.data?.profile),
    [profileQuery.data?.achievements, profileQuery.data?.profile]
  );

  const entries = useMemo(
    () => (codexQuery.data?.entries ?? []).map(mapCodexEntryToSummary),
    [codexQuery.data?.entries]
  );

  const leaderboard = useMemo(
    () => mapLeaderboardToRows(leaderboardQuery.data, user?.id),
    [leaderboardQuery.data, user?.id]
  );

  if (open && !isAuthenticated) {
    return (
      <CodexModal
        open={open}
        onClose={onClose}
        tab={tab}
        onTabChange={onTabChange}
        profile={profile}
        achievements={achievements}
        entries={[]}
        leaderboard={[]}
        showcase={{
          items: [],
          onRemix: () => {},
          isLoading: false,
        }}
        onLaunchCellStage={() => {
          onClose();
          shellCommands.openAuth();
        }}
        isLoading={false}
      />
    );
  }

  return (
    <CodexModal
      open={open}
      onClose={onClose}
      tab={tab}
      onTabChange={onTabChange}
      profile={profile}
      achievements={achievements}
      entries={entries}
      leaderboard={leaderboard}
      showcase={{
        items: resolvedShowcaseItems,
        isLoading: showcaseQuery.isLoading,
        remixingId,
        onFiltersChange: ({ type, query }) => {
          setShowcaseKind(type);
          setShowcaseQueryText(query);
        },
        onRemix: (item) => {
          if (onRemixShowcaseItem) {
            onRemixShowcaseItem(item);
            return;
          }
          if (item.itemType !== 'cell_design') {
            toast({
              tone: 'neutral',
              title: `"${item.title}" preview noted`,
              description: 'Direct lab remix is currently available for cell designs.',
            });
            return;
          }
          setRemixingId(item.id);
          remixMutation.mutate(item.id);
        },
      }}
      onEntryFiltersChange={({ query }) => setSearchQuery(query)}
      onLaunchCellStage={() => {
        onClose();
        shellCommands.openNewGame();
      }}
      isLoading={profileQuery.isLoading || codexQuery.isLoading || leaderboardQuery.isLoading}
    />
  );
}

/** Optional sign-in prompt helper usable alongside Codex triggers. */
export function CodexSignInNotice({ onSignIn }: { onSignIn: () => void }) {
  return (
    <EmptyState
      size="inline"
      title="Explorer Codex Requires Sign-In"
      description="Sign in to track XP, Explorer Rank, Achievements, and cross-galaxy First Discoveries."
      action={
        <Button variant="primary" size="sm" onClick={onSignIn}>
          Sign in
        </Button>
      }
    />
  );
}
