import { useCallback, useEffect } from 'react';
import type { RealisticStarSystemResult, StarGenParams } from '../../core/data/starSystemData';
import { useOptionalCampaign, useSandboxSnapshotCollector } from '../../core/campaign';

export interface UseStarGenCampaignSyncArgs {
  systemResult: RealisticStarSystemResult | null;
  systemKey?: string;
  sysMass: number;
  age: number;
  feh: number;
  forcedMult: StarGenParams['forcedMult'];
  isActive: boolean;
}

/**
 * Lightweight bridge connecting RealisticStarGenApp to CampaignContext:
 * - Registers compact Seed + Delta system override metadata for "Save to Cloud".
 * - Debounce-syncs resumeState (`lastScale: 'system'`, `lastSystemKey`).
 * - Safely no-ops in Local Sandbox or outside <CampaignProvider>.
 */
export function useStarGenCampaignSync({
  systemResult,
  systemKey,
  sysMass,
  age,
  feh,
  forcedMult,
  isActive,
}: UseStarGenCampaignSyncArgs) {
  const campaign = useOptionalCampaign();
  const resolvedKey = systemResult?.step1?.id || systemKey || '';
  const seed = systemResult?.seedUsed ?? 0;

  const collectSlice = useCallback(() => {
    if (!systemResult || !resolvedKey) return null;
    return {
      systemOverrides: [
        {
          systemKey: resolvedKey,
          seed,
          params: {
            id: resolvedKey,
            sysMass,
            age,
            feh,
            forcedMult,
          },
          override: {
            name: systemResult.step1?.name || resolvedKey,
          },
        },
      ],
    };
  }, [systemResult, resolvedKey, seed, sysMass, age, feh, forcedMult]);

  useSandboxSnapshotCollector(campaign?.snapshotRegistry, 'stargen', collectSlice);

  useEffect(() => {
    if (!campaign || !isActive) return;
    campaign.syncResumeState({
      lastScale: 'system',
      ...(resolvedKey ? { lastSystemKey: resolvedKey } : {}),
    });
  }, [campaign?.galaxyId, campaign?.isLocalSandbox, isActive, resolvedKey]);

  return {
    galaxyId: campaign?.galaxyId ?? null,
    isLocalSandbox: campaign?.isLocalSandbox ?? true,
  };
}
