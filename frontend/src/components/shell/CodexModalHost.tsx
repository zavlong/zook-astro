import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { CodexModal, type CodexTab, type ShowcaseItemSummary } from '../progression';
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
  showcaseItems = [],
  onRemixShowcaseItem,
}: CodexModalHostProps) {
  const { user, isAuthenticated } = useSession();
  const [searchQuery, setSearchQuery] = useState('');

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
        items: showcaseItems,
        isLoading: false,
        onRemix: (item) => {
          if (onRemixShowcaseItem) {
            onRemixShowcaseItem(item);
          } else {
            toast({
              tone: 'neutral',
              title: 'Community Showcase',
              description: `Remix support for "${item.title}" connects via Cell Designer.`,
            });
          }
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
