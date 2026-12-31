/**
 * Progression scaffolds (Wave 1) — Explorer Profile, Achievements, Global Codex, Showcase, Leaderboard.
 * Presentational only: XP, ranks, rarity and first-discoverer flags come from backend-go.
 */
export { CodexModal } from './CodexModal';
export type { CodexModalProps, CodexTab } from './CodexModal';
export { CodexShowcaseTab } from './CodexShowcaseTab';
export type { CodexShowcaseTabProps, ShowcaseFilter } from './CodexShowcaseTab';
export { ExplorerProfileHeader } from './ExplorerProfileHeader';
export type { ExplorerProfileHeaderProps } from './ExplorerProfileHeader';
export { AchievementsGrid } from './AchievementsGrid';
export type { AchievementsGridProps } from './AchievementsGrid';
export { CodexEntryGrid, CODEX_ENTRY_META } from './CodexEntryGrid';
export type { CodexEntryGridProps } from './CodexEntryGrid';
export { CodexLeaderboard } from './CodexLeaderboard';
export type { CodexLeaderboardProps } from './CodexLeaderboard';
export { RarityBadge, FirstDiscovererBadge, RARITY_ORDER, RARITY_FILTER_OPTIONS } from './RarityBadge';
export type { RarityBadgeProps, RarityFilter } from './RarityBadge';
export type {
  CodexRarity,
  CodexEntryType,
  PlanetEnvSummary,
  ExplorerStats,
  ExplorerProfileSummary,
  AchievementSummary,
  CodexEntrySummary,
  ShowcaseItemType,
  ShowcaseItemSummary,
  LeaderboardRow,
} from './types';
