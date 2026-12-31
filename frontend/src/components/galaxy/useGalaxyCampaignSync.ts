import { useCallback, useEffect } from 'react';
import type { GalaxyConfig, GalaxySectorHex } from '../../core/data/galaxyData';
import { useOptionalCampaign, useSandboxSnapshotCollector } from '../../core/campaign';

export interface UseGalaxyCampaignSyncArgs {
  config: GalaxyConfig;
  galaxyMode: 'sectors' | 'compact';
  selectedSector: GalaxySectorHex | null;
  customSectorNames: Record<string, string>;
}

/**
 * Lightweight bridge connecting GalaxyGenApp to CampaignContext:
 * - Registers seed/config/mode metadata for "Save to Cloud" sandbox import.
 * - Debounce-syncs resumeState (`lastScale: 'galaxy'`, `lastSectorCoord`).
 * - Safely no-ops in Local Sandbox or outside <CampaignProvider>.
 */
export function useGalaxyCampaignSync({
  config,
  galaxyMode,
  selectedSector,
  customSectorNames,
}: UseGalaxyCampaignSyncArgs) {
  const campaign = useOptionalCampaign();
  const sectorCoord = selectedSector?.coord ?? '';

  const collectSlice = useCallback(
    () => ({
      name: config.name || `Galaxy Seed #${config.seed}`,
      seed: config.seed,
      mode: galaxyMode,
      config: config as unknown as Record<string, unknown>,
      snapshotMeta: {
        lastScale: 'galaxy',
        lastSectorCoord: sectorCoord,
        customSectorNameCount: Object.keys(customSectorNames).length,
      },
    }),
    [config, galaxyMode, sectorCoord, customSectorNames]
  );

  useSandboxSnapshotCollector(campaign?.snapshotRegistry, 'galaxy', collectSlice);

  useEffect(() => {
    if (!campaign) return;
    campaign.syncResumeState({
      lastScale: 'galaxy',
      ...(sectorCoord ? { lastSectorCoord: sectorCoord } : {}),
    });
  }, [campaign?.galaxyId, campaign?.isLocalSandbox, sectorCoord]);

  return {
    galaxyId: campaign?.galaxyId ?? null,
    isLocalSandbox: campaign?.isLocalSandbox ?? true,
  };
}
