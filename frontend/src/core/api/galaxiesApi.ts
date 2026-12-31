import { apiClient } from './client';
import { appQueryClient, DETERMINISTIC_STALE_TIME_MS, queryKeys } from './queryClient';
import type { GalaxyConfig, GalaxyGridData, GalaxySectorHex } from '../data/galaxyData';
import type { SectorHexGridData } from '../data/sectorData';
import type { Sector3DSceneData } from '../../components/sector/generation/sector3DPointCloudGen';

export type GalaxyMode = 'sectors' | 'compact';
export type GalaxyVisibility = 'private' | 'org' | 'lobby' | 'public';
export type GalaxyMemberRole = 'owner' | 'officer' | 'player' | 'spectator';
export type CampaignStage = 'observatory' | 'space' | 'cell';
export type CampaignScale = 'home' | 'galaxy' | 'sector' | 'system' | 'surface' | 'cell';
export type TurnMode = 'manual' | 'all_ready' | 'scheduled';
export type PromoteLobbyMode = 'keep_empire' | 'fresh_start';

export interface TurnConfig {
  mode: TurnMode;
  intervalSeconds: number;
  autoAdvanceAllReady: boolean;
}

export interface SurfacePose {
  lat?: number;
  lon?: number;
  altitude?: number;
  yaw?: number;
  pitch?: number;
  view?: string;
  [key: string]: unknown;
}

export interface GalaxyRecord {
  id: string;
  ownerUserId: string;
  orgId?: string;
  name: string;
  seed: number;
  mode: GalaxyMode;
  campaignStage: CampaignStage;
  isMultiplayer: boolean;
  currentStardate: number;
  turnConfig: TurnConfig;
  lastPlayedAt: string;
  config: GalaxyConfig | Record<string, unknown>;
  quantizerMap: Record<string, unknown>;
  isPublic: boolean;
  visibility: GalaxyVisibility;
  inviteCode: string;
  maxPlayers: number;
  ruleset: Record<string, unknown>;
  snapshotMeta: Record<string, unknown>;
  memberCount?: number;
  createdAt: string;
  updatedAt: string;
}

export interface GalaxyMember {
  galaxyId: string;
  userId: string;
  role: GalaxyMemberRole;
  empireId?: string;
  lastScale: CampaignScale;
  lastSectorCoord: string;
  lastSystemKey: string;
  lastPlanetKey: string;
  lastSurfacePose: SurfacePose;
  readyForTurn: boolean;
  joinedAt: string;
  lastSeenAt: string;
}

export interface CampaignCheckpoint {
  id: string;
  galaxyId: string;
  createdByUserId?: string;
  label: string;
  stardate: number;
  snapshot: Record<string, unknown>;
  createdAt: string;
}

export interface GalaxySnapshot {
  galaxyId: string;
  seed: number;
  mode: GalaxyMode;
  config: GalaxyConfig | Record<string, unknown>;
  quantizerMap: Record<string, unknown>;
  snapshotMeta: Record<string, unknown>;
  updatedAt: string;
}

export interface CreateGalaxyInput {
  name: string;
  seed: number;
  mode?: GalaxyMode;
  orgId?: string;
  campaignStage?: CampaignStage;
  isMultiplayer?: boolean;
  currentStardate?: number;
  turnConfig?: TurnConfig;
  config?: GalaxyConfig | Record<string, unknown>;
  quantizerMap?: Record<string, unknown>;
  isPublic?: boolean;
  visibility?: GalaxyVisibility;
  maxPlayers?: number;
  ruleset?: Record<string, unknown>;
  snapshotMeta?: Record<string, unknown>;
}

export interface UpdateGalaxyInput {
  name?: string;
  seed?: number;
  mode?: GalaxyMode;
  campaignStage?: CampaignStage;
  isMultiplayer?: boolean;
  currentStardate?: number;
  turnConfig?: TurnConfig;
  config?: GalaxyConfig | Record<string, unknown>;
  quantizerMap?: Record<string, unknown>;
  isPublic?: boolean;
  visibility?: GalaxyVisibility;
  maxPlayers?: number;
  ruleset?: Record<string, unknown>;
  snapshotMeta?: Record<string, unknown>;
}

export interface UpdateResumeStateInput {
  lastScale?: CampaignScale;
  lastSectorCoord?: string;
  lastSystemKey?: string;
  lastPlanetKey?: string;
  lastSurfacePose?: SurfacePose;
  readyForTurn?: boolean;
}

export interface CreateCheckpointInput {
  label: string;
  snapshot?: Record<string, unknown>;
}

export interface PromoteLobbyInput {
  mode: PromoteLobbyMode;
  maxPlayers?: number;
  turnConfig?: TurnConfig;
  fogOfWar?: boolean;
  name?: string;
}

export interface PromoteLobbyResponse {
  galaxy: GalaxyRecord;
  inviteCode: string;
  promotedMode: PromoteLobbyMode;
}

export interface ImportSectorConfigInput {
  id?: string;
  coord: string;
  seed: number;
  config?: Record<string, unknown>;
  customName?: string;
}

export interface ImportSectorDeltaInput {
  sectorId?: string;
  sectorCoord?: string;
  deltaType: string;
  targetKey: string;
  payload?: Record<string, unknown>;
}

export interface ImportSystemOverrideInput {
  systemKey: string;
  seed: number;
  params?: Record<string, unknown>;
  override?: Record<string, unknown>;
  isPublic?: boolean;
}

export interface ImportEmpireInput {
  name: string;
  colorHex?: string;
  color?: string;
  phenotype?: Record<string, unknown>;
  governmentType?: string;
  government?: unknown;
  ethics?: unknown[];
  homeworldSystemId?: string;
  homeworldName?: string;
  homeworldCoord?: string;
  homeworldPlanetKey?: string;
  isAi?: boolean;
  metadata?: Record<string, unknown>;
  claimedSystemIds?: string[];
  claimedPlanetKeys?: string[];
  planetDesignations?: Record<string, string>;
}

export interface ImportMoleculeInput {
  name: string;
  role?: string;
  formula?: string;
  atoms?: unknown[];
  bonds?: unknown[];
  isPublic?: boolean;
  metadata?: Record<string, unknown>;
}

export interface ImportLoadoutInput {
  name: string;
  solvent?: string;
  config?: Record<string, unknown>;
  organelles?: unknown[];
  isPublic?: boolean;
}

export interface ImportSandboxInput {
  name: string;
  seed: number;
  mode?: GalaxyMode;
  orgId?: string;
  campaignStage?: CampaignStage;
  currentStardate?: number;
  turnConfig?: TurnConfig;
  config?: GalaxyConfig | Record<string, unknown>;
  quantizerMap?: Record<string, unknown>;
  ruleset?: Record<string, unknown>;
  snapshotMeta?: Record<string, unknown>;
  sectorConfigs?: ImportSectorConfigInput[];
  sectorDeltas?: ImportSectorDeltaInput[];
  systemOverrides?: ImportSystemOverrideInput[];
  empires?: ImportEmpireInput[];
  molecules?: ImportMoleculeInput[];
  loadouts?: ImportLoadoutInput[];
}

export interface ImportSandboxCounts {
  sectors: number;
  deltas: number;
  systemOverrides: number;
  empires: number;
  molecules: number;
  loadouts: number;
}

export interface ImportSandboxResponse {
  galaxy: GalaxyRecord;
  imported: ImportSandboxCounts;
}

export interface SaveGalaxySnapshotInput {
  config?: GalaxyConfig | Record<string, unknown>;
  quantizerMap?: Record<string, unknown>;
  snapshotMeta?: Record<string, unknown>;
}

export interface JoinGalaxyInput {
  inviteCode: string;
  role?: 'player' | 'spectator';
  empireId?: string;
}

export interface UpdateGalaxyRulesInput {
  ruleset: Record<string, unknown>;
  maxPlayers?: number;
  visibility?: GalaxyVisibility;
  isPublic?: boolean;
}

export interface GenerateCompactGalaxyRequest {
  config?: Partial<GalaxyConfig>;
  galaxyData?: GalaxyGridData;
  includeSceneBuffers?: boolean;
}

export interface CompactGalaxyApiResponse {
  gridData: SectorHexGridData;
  sceneSummary: Record<string, unknown>;
  sceneData?: Sector3DSceneData;
}

export const galaxiesApi = {
  generateGalaxy: (config: Partial<GalaxyConfig> = {}): Promise<GalaxyGridData> =>
    apiClient.post<GalaxyGridData>('/galaxies/generate', config),

  fetchGalaxyCached: (config: Partial<GalaxyConfig> = {}): Promise<GalaxyGridData> =>
    appQueryClient.fetchQuery({
      queryKey: queryKeys.galaxy(JSON.stringify(config)),
      queryFn: () => apiClient.post<GalaxyGridData>('/galaxies/generate', config),
      staleTime: DETERMINISTIC_STALE_TIME_MS,
    }),

  prefetchGalaxy: (config: Partial<GalaxyConfig> = {}): Promise<void> =>
    appQueryClient.prefetchQuery({
      queryKey: queryKeys.galaxy(JSON.stringify(config)),
      queryFn: () => apiClient.post<GalaxyGridData>('/galaxies/generate', config),
      staleTime: DETERMINISTIC_STALE_TIME_MS,
    }),

  fetchAdjacentSectorsCached: (
    config: Partial<GalaxyConfig> = {},
    coord = '2525'
  ): Promise<GalaxySectorHex[]> =>
    appQueryClient.fetchQuery({
      queryKey: queryKeys.galaxyNeighbors(JSON.stringify({ config, coord })),
      queryFn: async () => {
        const res = await apiClient.post<{ config: GalaxyConfig; sectors: GalaxySectorHex[] }>(
          '/galaxies/neighbors',
          { ...config, coord }
        );
        return res.sectors ?? [];
      },
      staleTime: DETERMINISTIC_STALE_TIME_MS,
    }),

  generateCompactGalaxy: (req: GenerateCompactGalaxyRequest = {}): Promise<CompactGalaxyApiResponse> =>
    apiClient.post<CompactGalaxyApiResponse>('/galaxies/generate-compact', req),

  listGalaxies: async (includePublic = true): Promise<GalaxyRecord[]> => {
    const res = await apiClient.get<{ galaxies: GalaxyRecord[] }>('/galaxies', {
      query: { includePublic },
    });
    return res.galaxies ?? [];
  },

  createGalaxy: async (input: CreateGalaxyInput): Promise<GalaxyRecord> => {
    const res = await apiClient.post<{ galaxy: GalaxyRecord }>('/galaxies', input);
    return res.galaxy;
  },

  getGalaxy: async (id: string): Promise<GalaxyRecord> => {
    const res = await apiClient.get<{ galaxy: GalaxyRecord }>(`/galaxies/${encodeURIComponent(id)}`);
    return res.galaxy;
  },

  updateGalaxy: async (id: string, input: UpdateGalaxyInput): Promise<GalaxyRecord> => {
    const res = await apiClient.put<{ galaxy: GalaxyRecord }>(
      `/galaxies/${encodeURIComponent(id)}`,
      input
    );
    return res.galaxy;
  },

  deleteGalaxy: (id: string): Promise<{ ok: boolean }> =>
    apiClient.delete<{ ok: boolean }>(`/galaxies/${encodeURIComponent(id)}`),

  saveSnapshot: async (id: string, input: SaveGalaxySnapshotInput): Promise<GalaxySnapshot> => {
    const res = await apiClient.post<{ snapshot: GalaxySnapshot }>(
      `/galaxies/${encodeURIComponent(id)}/snapshot`,
      input
    );
    return res.snapshot;
  },

  getSnapshot: async (id: string): Promise<GalaxySnapshot> => {
    const res = await apiClient.get<{ snapshot: GalaxySnapshot }>(
      `/galaxies/${encodeURIComponent(id)}/snapshot`
    );
    return res.snapshot;
  },

  joinByInvite: (input: JoinGalaxyInput): Promise<{ galaxy: GalaxyRecord; member: GalaxyMember }> =>
    apiClient.post<{ galaxy: GalaxyRecord; member: GalaxyMember }>('/galaxies/join', input),

  listMembers: async (id: string): Promise<GalaxyMember[]> => {
    const res = await apiClient.get<{ members: GalaxyMember[] }>(
      `/galaxies/${encodeURIComponent(id)}/members`
    );
    return res.members ?? [];
  },

  rotateInviteCode: (id: string): Promise<{ galaxyId: string; inviteCode: string }> =>
    apiClient.post<{ galaxyId: string; inviteCode: string }>(
      `/galaxies/${encodeURIComponent(id)}/invite/rotate`
    ),

  updateRules: async (id: string, input: UpdateGalaxyRulesInput): Promise<GalaxyRecord> => {
    const res = await apiClient.patch<{ galaxy: GalaxyRecord }>(
      `/galaxies/${encodeURIComponent(id)}/rules`,
      input
    );
    return res.galaxy;
  },

  updateResumeState: async (id: string, body: UpdateResumeStateInput): Promise<GalaxyMember> => {
    const res = await apiClient.patch<{ member: GalaxyMember }>(
      `/galaxies/${encodeURIComponent(id)}/resume-state`,
      body
    );
    return res.member;
  },

  listCheckpoints: async (id: string): Promise<CampaignCheckpoint[]> => {
    const res = await apiClient.get<{ checkpoints: CampaignCheckpoint[] }>(
      `/galaxies/${encodeURIComponent(id)}/checkpoints`
    );
    return res.checkpoints ?? [];
  },

  createCheckpoint: async (id: string, input: CreateCheckpointInput): Promise<CampaignCheckpoint> => {
    const res = await apiClient.post<{ checkpoint: CampaignCheckpoint }>(
      `/galaxies/${encodeURIComponent(id)}/checkpoints`,
      input
    );
    return res.checkpoint;
  },

  restoreCheckpoint: (
    id: string,
    cpId: string
  ): Promise<{ galaxy: GalaxyRecord; checkpoint: CampaignCheckpoint }> =>
    apiClient.post<{ galaxy: GalaxyRecord; checkpoint: CampaignCheckpoint }>(
      `/galaxies/${encodeURIComponent(id)}/checkpoints/${encodeURIComponent(cpId)}/restore`
    ),

  deleteCheckpoint: (id: string, cpId: string): Promise<{ ok: boolean }> =>
    apiClient.delete<{ ok: boolean }>(
      `/galaxies/${encodeURIComponent(id)}/checkpoints/${encodeURIComponent(cpId)}`
    ),

  promoteToLobby: (id: string, input: PromoteLobbyInput): Promise<PromoteLobbyResponse> =>
    apiClient.post<PromoteLobbyResponse>(
      `/galaxies/${encodeURIComponent(id)}/promote-lobby`,
      input
    ),

  importSandbox: (input: ImportSandboxInput): Promise<ImportSandboxResponse> =>
    apiClient.post<ImportSandboxResponse>('/galaxies/import-sandbox', input),
};
