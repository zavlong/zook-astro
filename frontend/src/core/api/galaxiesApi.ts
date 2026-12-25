import { apiClient } from './client';
import { appQueryClient, DETERMINISTIC_STALE_TIME_MS, queryKeys } from './queryClient';
import type { GalaxyConfig, GalaxyGridData, GalaxySectorHex } from '../data/galaxyData';
import type { SectorHexGridData } from '../data/sectorData';
import type { Sector3DSceneData } from '../../components/sector/generation/sector3DPointCloudGen';

export type GalaxyMode = 'sectors' | 'compact';
export type GalaxyVisibility = 'private' | 'org' | 'lobby' | 'public';
export type GalaxyMemberRole = 'owner' | 'officer' | 'player' | 'spectator';

export interface GalaxyRecord {
  id: string;
  ownerUserId: string;
  orgId?: string;
  name: string;
  seed: number;
  mode: GalaxyMode;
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
  joinedAt: string;
  lastSeenAt: string;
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
  config?: GalaxyConfig | Record<string, unknown>;
  quantizerMap?: Record<string, unknown>;
  isPublic?: boolean;
  visibility?: GalaxyVisibility;
  maxPlayers?: number;
  ruleset?: Record<string, unknown>;
  snapshotMeta?: Record<string, unknown>;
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
};
