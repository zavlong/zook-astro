import { apiClient } from './client';

export type UnlockType = 'solvent' | 'organelle' | 'biochem_trait' | 'pigment' | 'frame';

export interface ExplorerUnlock {
  id: string;
  userId: string;
  unlockType: UnlockType;
  unlockKey: string;
  sourceCodexEntryId?: string;
  unlockedAt: string;
}

export interface UnlockRuleDef {
  unlockType: UnlockType;
  unlockKey: string;
  title: string;
  description?: string;
  requirement?: string;
  category?: string;
}

export interface UnlocksResponse {
  unlocks: ExplorerUnlock[];
  catalog: UnlockRuleDef[];
}

export function unlockFullKey(unlockType: string, unlockKey: string): string {
  return unlockKey.includes(':') ? unlockKey : `${unlockType}:${unlockKey}`;
}

export const unlocksApi = {
  getUnlocks: async (): Promise<UnlocksResponse> => {
    const res = await apiClient.get<Partial<UnlocksResponse>>('/progression/unlocks');
    return {
      unlocks: res.unlocks ?? [],
      catalog: res.catalog ?? [],
    };
  },
};
