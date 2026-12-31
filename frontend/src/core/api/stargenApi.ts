import { apiClient } from './client';
import { appQueryClient, DETERMINISTIC_STALE_TIME_MS, queryKeys } from './queryClient';
import { sanitizeRealisticSystem } from '../data/starSystemHelpers';
import type {
  RealisticStarSystemResult,
  StarGenParams,
} from '../data/starSystemData';
import type { Vec2AU } from '../../components/stargen/types';
import type { System2DLayout } from '../../components/stargen/math/kepler';
import type { BlackHoleTimeDilationState } from '../../components/stargen/math/blackHolePhysics';

export interface Kepler3DPos {
  wx: number;
  wy: number;
  wz: number;
  r: number;
}

export interface GenerateSystemRequest extends StarGenParams {
  rollStep1?: boolean;
}

export interface StarGenPreset {
  key: string;
  label: string;
  sysMass: number;
  age: number;
  feh: number;
  forcedMult: 'auto' | '1' | '2' | '3' | '4';
}

export interface StarGenPresetsResponse {
  presets: StarGenPreset[];
  presetsMap: Record<string, StarGenPreset>;
}

export interface SystemOverrideRecord {
  id: string;
  ownerUserId: string;
  orgId?: string;
  galaxyId?: string;
  systemKey: string;
  seed: number;
  params: Record<string, unknown>;
  override: Record<string, unknown>;
  version: number;
  isPublic: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface CreateSystemOverrideInput {
  systemKey: string;
  galaxyId?: string;
  orgId?: string;
  seed: number;
  params?: Record<string, unknown>;
  override?: Record<string, unknown>;
  isPublic?: boolean;
}

export interface UpdateSystemOverrideInput {
  expectedVersion?: number;
  version?: number;
  galaxyId?: string;
  seed?: number;
  params?: Record<string, unknown>;
  override?: Record<string, unknown>;
  isPublic?: boolean;
}

export interface SaveSystemOverrideInput extends CreateSystemOverrideInput {
  expectedVersion?: number;
  version?: number;
}

export interface ResolvedSystemResponse {
  override: SystemOverrideRecord;
  baseSystem: RealisticStarSystemResult;
  system: RealisticStarSystemResult;
}

export interface KeplerEval3DInput {
  centerAU: Vec2AU;
  a: number;
  e: number;
  incRad: number;
  omegaNode: number;
  argPeri: number;
  trueAnomaly: number;
}

export interface KeplerRequest {
  system?: RealisticStarSystemResult;
  params?: StarGenParams;
  timeYr: number;
  eval3d?: KeplerEval3DInput;
}

export interface KeplerResponse {
  layout?: System2DLayout;
  eval3d?: Kepler3DPos;
}

export interface BlackHoleRequest {
  distScene: number;
  visualRadius: number;
  isSMBH: boolean;
  bhLabel: string;
  baseSpeedDaysPerSec?: number;
}

export interface BlackHoleResponse {
  dilation: BlackHoleTimeDilationState;
  formattedFactor: string;
  effectiveSpeedDaysPerSec: number;
  formattedEffectiveSpeed: string;
}

function stableStarGenKey(params: GenerateSystemRequest): string {
  return JSON.stringify({
    id: params.id ?? '',
    seed: params.seed ?? null,
    sysMass: params.sysMass,
    age: params.age,
    feh: params.feh,
    forcedMult: params.forcedMult || 'auto',
    rollStep1: Boolean(params.rollStep1),
    customStellarConfig: params.customStellarConfig?.enabled ? params.customStellarConfig : null,
  });
}

function normalizeSystem(res: RealisticStarSystemResult): RealisticStarSystemResult {
  return sanitizeRealisticSystem(res) || res;
}

export const stargenApi = {
  generateSystem: async (params: GenerateSystemRequest): Promise<RealisticStarSystemResult> =>
    normalizeSystem(await apiClient.post<RealisticStarSystemResult>('/stargen/generate', params)),

  fetchSystemCached: (params: GenerateSystemRequest): Promise<RealisticStarSystemResult> =>
    appQueryClient.fetchQuery({
      queryKey: queryKeys.stargen(stableStarGenKey(params)),
      queryFn: async () =>
        normalizeSystem(await apiClient.post<RealisticStarSystemResult>('/stargen/generate', params)),
      staleTime: params.rollStep1 ? 0 : DETERMINISTIC_STALE_TIME_MS,
    }),

  prefetchSystem: (params: GenerateSystemRequest): Promise<void> =>
    appQueryClient.prefetchQuery({
      queryKey: queryKeys.stargen(stableStarGenKey(params)),
      queryFn: async () =>
        normalizeSystem(await apiClient.post<RealisticStarSystemResult>('/stargen/generate', params)),
      staleTime: DETERMINISTIC_STALE_TIME_MS,
    }),

  getPresets: (): Promise<StarGenPresetsResponse> =>
    appQueryClient.fetchQuery({
      queryKey: queryKeys.stargenPresets(),
      queryFn: () => apiClient.get<StarGenPresetsResponse>('/stargen/presets'),
      staleTime: DETERMINISTIC_STALE_TIME_MS,
    }),

  listSystems: async (galaxyId?: string, includePublic = true): Promise<SystemOverrideRecord[]> => {
    const res = await apiClient.get<{ systems: SystemOverrideRecord[]; count: number }>(
      '/stargen/systems',
      { query: { galaxyId, includePublic } }
    );
    return res.systems ?? [];
  },

  getSystem: async (key: string, galaxyId?: string): Promise<ResolvedSystemResponse> => {
    const res = await apiClient.get<ResolvedSystemResponse>(
      `/stargen/systems/${encodeURIComponent(key)}`,
      galaxyId ? { query: { galaxyId } } : undefined
    );
    if (res.baseSystem) normalizeSystem(res.baseSystem);
    if (res.system) normalizeSystem(res.system);
    return res;
  },

  saveSystemOverride: async (input: SaveSystemOverrideInput): Promise<SystemOverrideRecord> => {
    if (input.expectedVersion !== undefined || input.version !== undefined) {
      const res = await apiClient.put<{ system: SystemOverrideRecord }>(
        `/stargen/systems/${encodeURIComponent(input.systemKey)}`,
        input,
        input.galaxyId ? { query: { galaxyId: input.galaxyId } } : undefined
      );
      return res.system;
    }
    const res = await apiClient.post<{ system: SystemOverrideRecord }>('/stargen/systems', input);
    return res.system;
  },

  deleteSystemOverride: (
    key: string,
    expectedVersion?: number,
    galaxyId?: string
  ): Promise<{ ok: boolean }> => {
    const query: Record<string, string | number | undefined> = {};
    if (expectedVersion !== undefined) query.expectedVersion = expectedVersion;
    if (galaxyId) query.galaxyId = galaxyId;
    return apiClient.delete<{ ok: boolean }>(`/stargen/systems/${encodeURIComponent(key)}`, {
      query: Object.keys(query).length > 0 ? query : undefined,
    });
  },

  evalKepler: (req: KeplerRequest): Promise<KeplerResponse> =>
    apiClient.post<KeplerResponse>('/stargen/kepler', req),

  evalBlackHole: (req: BlackHoleRequest): Promise<BlackHoleResponse> =>
    apiClient.post<BlackHoleResponse>('/stargen/black-hole', req),
};
