/**
 * Presentational view-models for the Explorer Profile & Global Codex.
 * Shapes mirror the planned `GET /api/progression/*` projections
 * (docs/GAMIFICATION_AND_PERSISTENCE_PLAN.md §4 / Phase 1B). All XP, rank and
 * rarity values are computed server-side; these components only render them.
 */

export type CodexRarity = 'common' | 'uncommon' | 'rare' | 'exotic' | 'legendary';

export type CodexEntryType =
  | 'system'
  | 'planet'
  | 'biome'
  | 'landmark'
  | 'flora'
  | 'fungi'
  | 'cell_design'
  | 'molecule';

/** Compact physics captured on a discovered planet (seeds Cell Stage). */
export interface PlanetEnvSummary {
  /** e.g. `water`, `ammonia`, `methane`. */
  solvent: string;
  surfaceTempK: number;
  pressureAtm: number;
  gravityG: number;
  /** Stellar flux relative to Earth (S⊕). */
  radiationFlux: number;
}

export interface ExplorerStats {
  systemsScanned: number;
  planetsSurveyed: number;
  speciesCatalogued: number;
  firstDiscoveries: number;
  cellDesignsCodexed: number;
}

export interface ExplorerProfileSummary {
  displayName?: string;
  avatarUrl?: string;
  explorerRank: number;
  rankTitle: string;
  xpTotal: number;
  /** XP at which the current rank began. */
  currentRankFloorXp: number;
  /** XP required for the next rank; `null` at max rank. */
  nextRankXp: number | null;
  nextRankTitle?: string;
  stats: ExplorerStats;
}

export interface AchievementSummary {
  key: string;
  title: string;
  description: string;
  /** ISO timestamp; absent/null = locked. */
  unlockedAt?: string | null;
  /** Optional progress toward a locked achievement. */
  progress?: { current: number; target: number };
  /** Hidden achievements show `???` until unlocked. */
  secret?: boolean;
}

export interface CodexEntrySummary {
  id: string;
  entryType: CodexEntryType;
  title: string;
  subtitle?: string;
  rarity: CodexRarity;
  isFirstDiscoverer: boolean;
  discoveredAt: string;
  originGalaxyName?: string;
  /** Present on `planet` entries so Cell Stage can launch directly. */
  planetEnv?: PlanetEnvSummary;
}

export type ShowcaseItemType = 'cell_design' | 'molecule' | 'planet' | 'flora' | 'fungi';

export interface ShowcaseItemSummary {
  id: string;
  itemType: ShowcaseItemType;
  title: string;
  subtitle?: string;
  creatorDisplayName: string;
  rarity: CodexRarity;
  remixCount: number;
  publishedAt?: string;
}

/** Safe public leaderboard projection — never includes email. */
export interface LeaderboardRow {
  rank: number;
  displayName: string;
  rankTitle: string;
  xpTotal: number;
  firstDiscoveries: number;
  isSelf?: boolean;
}
