import { apiClient } from './client';

export type SurveyTier = 'visited' | 'scanned' | 'surveyed' | 'prospected';
export type CodexRarity = 'common' | 'uncommon' | 'rare' | 'exotic' | 'legendary';
export type ScanScopeType =
  | 'sector'
  | 'system'
  | 'planet'
  | 'biome'
  | 'landmark'
  | 'flora'
  | 'fungi';
export type CodexEntryType =
  | 'system'
  | 'planet'
  | 'biome'
  | 'landmark'
  | 'flora'
  | 'fungi'
  | 'cell_design'
  | 'molecule';
export type ProspectedFeatureType =
  | 'volcano'
  | 'crater'
  | 'reef'
  | 'ice_cliff'
  | 'hydrothermal'
  | 'ring';

export interface ExplorerStats {
  sectorsExplored: number;
  systemsScanned: number;
  planetsSurveyed: number;
  biomesLogged: number;
  landmarksDiscovered: number;
  speciesCatalogued: number;
  featuresProspected: number;
  cellDesignsCodexed: number;
  moleculesCodexed: number;
  firstDiscoveries: number;
}

export interface ExplorerProfile {
  userId: string;
  xpTotal: number;
  explorerRank: number;
  rankTitle: string;
  nextRankXp: number;
  currentRankFloorXp: number;
  stats: ExplorerStats;
  updatedAt: string;
}

export interface ExplorerAchievement {
  id: string;
  userId: string;
  achievementKey: string;
  title?: string;
  description?: string;
  galaxyId?: string;
  metadata?: Record<string, unknown>;
  unlockedAt: string;
}

export interface ExplorerUnlock {
  id: string;
  userId?: string;
  unlockType: 'solvent' | 'organelle' | 'biochem_trait' | 'pigment' | 'frame' | string;
  unlockKey: string;
  sourceCodexEntryId?: string;
  unlockedAt: string;
}

export interface ProfileResponse {
  profile: ExplorerProfile;
  achievements: ExplorerAchievement[];
  unlocks: ExplorerUnlock[];
}

export interface CodexEntry {
  id: string;
  ownerUserId: string;
  entryType: CodexEntryType;
  entryKey: string;
  originGalaxyId?: string;
  title: string;
  subtitle?: string;
  rarity: CodexRarity;
  isFirstDiscoverer: boolean;
  summary: Record<string, unknown>;
  isPublic: boolean;
  discoveredAt: string;
}

export interface CodexFilter {
  entryType?: CodexEntryType | string;
  rarity?: CodexRarity | string;
  q?: string;
  scope?: 'mine' | 'public';
}

export interface CodexResponse {
  entries: CodexEntry[];
  total: number;
}

export interface LeaderboardEntry {
  userId: string;
  displayName: string;
  avatarUrl?: string;
  explorerRank: number;
  rankTitle: string;
  xpTotal: number;
  firstDiscoveries: number;
}

export interface ProspectedFeature {
  featureType: ProspectedFeatureType | string;
  lat: number;
  lon: number;
  bonusTarget: string;
  bonusPct: number;
}

export interface ScanRequest {
  scopeType: ScanScopeType;
  scopeKey: string;
  sectorCoord?: string;
  systemId?: string;
  planetKey?: string;
  empireId?: string;
  surveyTier?: SurveyTier;
  title?: string;
  subtitle?: string;
  rarity?: CodexRarity;
  summary?: Record<string, unknown>;
  prospectedFeature?: ProspectedFeature;
  isPublic?: boolean;
}

export interface ExplorationProgress {
  id: string;
  galaxyId: string;
  userId: string;
  empireId?: string;
  scopeType: ScanScopeType | string;
  scopeKey: string;
  sectorCoord?: string;
  surveyTier: SurveyTier;
  prospectedFeatures: ProspectedFeature[];
  firstDiscoveredByUserId?: string;
  firstDiscovererName?: string;
  firstDiscoveredAt?: string;
  updatedAt: string;
}

export interface FirstDiscoveryCredit {
  galaxyId: string;
  scopeType: ScanScopeType | string;
  scopeKey: string;
  userId: string;
  displayName?: string;
  discoveredAt: string;
}

export interface ScanResponse {
  scan: ExplorationProgress;
  isFirstDiscoverer: boolean;
  xpAwarded: number;
  profile: ExplorerProfile;
  newAchievements: ExplorerAchievement[];
  newUnlocks: ExplorerUnlock[];
  codexEntry?: CodexEntry;
}

export interface ExplorationResponse {
  galaxyId: string;
  fogOfWar: boolean;
  progress: ExplorationProgress[];
  firstDiscoveries: FirstDiscoveryCredit[];
}

export const progressionQueryKeys = {
  profile: () => ['progression', 'profile'] as const,
  codex: (filter?: CodexFilter) =>
    ['progression', 'codex', filter?.entryType ?? '', filter?.rarity ?? '', filter?.q ?? '', filter?.scope ?? ''] as const,
  leaderboard: (limit = 50) => ['progression', 'leaderboard', limit] as const,
  exploration: (galaxyId: string) => ['progression', 'exploration', galaxyId] as const,
};

export const progressionApi = {
  getProfile: (): Promise<ProfileResponse> =>
    apiClient.get<ProfileResponse>('/progression/profile'),

  listCodex: async (filter?: CodexFilter): Promise<CodexResponse> => {
    const res = await apiClient.get<CodexResponse>('/progression/codex', {
      query: filter
        ? {
            entryType: filter.entryType,
            rarity: filter.rarity,
            q: filter.q,
            scope: filter.scope,
          }
        : undefined,
    });
    return {
      entries: res.entries ?? [],
      total: res.total ?? (res.entries?.length ?? 0),
    };
  },

  getLeaderboard: async (limit = 50): Promise<LeaderboardEntry[]> => {
    const res = await apiClient.get<{ leaderboard: LeaderboardEntry[] }>(
      '/progression/leaderboard',
      { query: { limit } }
    );
    return res.leaderboard ?? [];
  },

  scanBody: (galaxyId: string, input: ScanRequest): Promise<ScanResponse> =>
    apiClient.post<ScanResponse>(
      `/galaxies/${encodeURIComponent(galaxyId)}/scan`,
      input
    ),

  getExploration: async (galaxyId: string): Promise<ExplorationResponse> => {
    const res = await apiClient.get<ExplorationResponse>(
      `/galaxies/${encodeURIComponent(galaxyId)}/exploration`
    );
    return {
      galaxyId: res.galaxyId ?? galaxyId,
      fogOfWar: Boolean(res.fogOfWar),
      progress: res.progress ?? [],
      firstDiscoveries: res.firstDiscoveries ?? [],
    };
  },
};
