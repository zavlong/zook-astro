import { apiClient } from './client';
import type { SectorHexConfig } from '../generation/sectorHex';
import type { SectorConfiguration } from '../../types/astrophysics';

export type SectorDeltaType =
  | 'system_add'
  | 'system_edit'
  | 'system_delete'
  | 'hyperlane_add'
  | 'hyperlane_delete'
  | 'wormhole_edit'
  | 'nebula_edit'
  | 'sector_rename';

export interface SectorConfigRecord {
  id: string;
  galaxyId?: string;
  ownerUserId: string;
  orgId?: string;
  coord: string;
  seed: number;
  config: SectorHexConfig | Record<string, unknown>;
  customName: string;
  createdAt: string;
  updatedAt: string;
}

export interface SectorDeltaRecord {
  id: string;
  sectorId: string;
  galaxyId?: string;
  deltaType: SectorDeltaType;
  targetKey: string;
  payload: Record<string, unknown>;
  version: number;
  updatedBy?: string;
  updatedAt: string;
}

export interface MergedSectorState {
  effectiveName: string;
  systemsAdded: Record<string, Record<string, unknown>>;
  systemsEdited: Record<string, Record<string, unknown>>;
  systemsDeleted: string[];
  hyperlanesAdded: Record<string, Record<string, unknown>>;
  hyperlanesDeleted: string[];
  wormholeEdits: Record<string, Record<string, unknown>>;
  nebulaEdits: Record<string, Record<string, unknown>>;
  totalDeltas: number;
  maxVersion: number;
}

export interface SectorWithDeltas {
  sector: SectorConfigRecord;
  deltas: SectorDeltaRecord[];
  merged: MergedSectorState;
}

export interface Sector3DPresetRecord {
  id: string;
  ownerUserId: string;
  orgId?: string;
  name: string;
  config: SectorConfiguration | Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
}

export interface CreateSectorInput {
  galaxyId?: string;
  orgId?: string;
  coord?: string;
  seed: number;
  config?: SectorHexConfig | Record<string, unknown>;
  customName?: string;
}

export interface UpdateSectorInput {
  coord?: string;
  seed?: number;
  config?: SectorHexConfig | Record<string, unknown>;
  customName?: string;
}

export interface ApplySectorDeltaInput {
  deltaId?: string;
  deltaType: SectorDeltaType;
  targetKey: string;
  payload?: Record<string, unknown>;
  expectedVersion: number;
}

export interface Create3DPresetInput {
  orgId?: string;
  name: string;
  config: SectorConfiguration | Record<string, unknown>;
}

export const sectorsApi = {
  listSectors: async (galaxyId?: string): Promise<SectorConfigRecord[]> => {
    const res = await apiClient.get<{ sectors: SectorConfigRecord[] }>('/sectors', {
      query: { galaxyId },
    });
    return res.sectors ?? [];
  },

  createSector: async (input: CreateSectorInput): Promise<SectorConfigRecord> => {
    const res = await apiClient.post<{ sector: SectorConfigRecord }>('/sectors', input);
    return res.sector;
  },

  getSector: async (id: string): Promise<SectorConfigRecord> => {
    const res = await apiClient.get<{ sector: SectorConfigRecord }>(
      `/sectors/${encodeURIComponent(id)}`
    );
    return res.sector;
  },

  updateSector: async (id: string, input: UpdateSectorInput): Promise<SectorConfigRecord> => {
    const res = await apiClient.put<{ sector: SectorConfigRecord }>(
      `/sectors/${encodeURIComponent(id)}`,
      input
    );
    return res.sector;
  },

  deleteSector: (id: string): Promise<{ ok: boolean }> =>
    apiClient.delete<{ ok: boolean }>(`/sectors/${encodeURIComponent(id)}`),

  getGalaxySectorByCoord: (galaxyId: string, coord: string): Promise<SectorWithDeltas> =>
    apiClient.get<SectorWithDeltas>(
      `/galaxies/${encodeURIComponent(galaxyId)}/sectors/${encodeURIComponent(coord)}`
    ),

  renameSector: async (id: string, customName: string): Promise<SectorConfigRecord> => {
    const res = await apiClient.put<{ sector: SectorConfigRecord }>(
      `/sectors/${encodeURIComponent(id)}/rename`,
      { customName, name: customName }
    );
    return res.sector;
  },

  listDeltas: async (sectorId: string): Promise<SectorDeltaRecord[]> => {
    const res = await apiClient.get<{ deltas: SectorDeltaRecord[] }>(
      `/sectors/${encodeURIComponent(sectorId)}/deltas`
    );
    return res.deltas ?? [];
  },

  applyDelta: async (
    sectorId: string,
    input: ApplySectorDeltaInput
  ): Promise<SectorDeltaRecord> => {
    const res = await apiClient.post<{ delta: SectorDeltaRecord }>(
      `/sectors/${encodeURIComponent(sectorId)}/deltas`,
      input
    );
    return res.delta;
  },

  deleteDelta: (
    sectorId: string,
    deltaId: string,
    expectedVersion?: number
  ): Promise<{ ok: boolean }> =>
    apiClient.delete<{ ok: boolean }>(
      `/sectors/${encodeURIComponent(sectorId)}/deltas/${encodeURIComponent(deltaId)}`,
      { query: expectedVersion !== undefined ? { expectedVersion } : undefined }
    ),

  list3DPresets: async (): Promise<Sector3DPresetRecord[]> => {
    const res = await apiClient.get<{ presets: Sector3DPresetRecord[] }>('/sectors/presets-3d');
    return res.presets ?? [];
  },

  create3DPreset: async (input: Create3DPresetInput): Promise<Sector3DPresetRecord> => {
    const res = await apiClient.post<{ preset: Sector3DPresetRecord }>(
      '/sectors/presets-3d',
      input
    );
    return res.preset;
  },

  delete3DPreset: (id: string): Promise<{ ok: boolean }> =>
    apiClient.delete<{ ok: boolean }>(`/sectors/presets-3d/${encodeURIComponent(id)}`),
};
