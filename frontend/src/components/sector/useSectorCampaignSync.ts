import { useCallback, useEffect } from 'react';
import type { SectorHexConfig, SectorHexSystem } from '../../core/data/sectorData';
import type { SectorEmpire } from '../../core/data/empireSession';
import { useOptionalCampaign, useSandboxSnapshotCollector } from '../../core/campaign';

export interface UseSectorCampaignSyncArgs {
  config: SectorHexConfig;
  selectedSystem: SectorHexSystem | null;
  empires: SectorEmpire[];
}

/**
 * Lightweight bridge connecting SectorHexApp to CampaignContext:
 * - Registers sector config + local empire claims for "Save to Cloud" (Seed + Delta).
 * - Debounce-syncs resumeState (`lastScale: 'sector'`, `lastSectorCoord`, `lastSystemKey`).
 * - Safely no-ops in Local Sandbox or outside <CampaignProvider>.
 */
export function useSectorCampaignSync({
  config,
  selectedSystem,
  empires,
}: UseSectorCampaignSyncArgs) {
  const campaign = useOptionalCampaign();
  const sectorCoord = typeof config.coord === 'string' ? config.coord : '';
  const systemKey = selectedSystem?.id ?? '';

  const collectSlice = useCallback(
    () => ({
      sectorConfigs: [
        {
          id: `sector_${config.seed}_${sectorCoord || 'custom'}`,
          coord: sectorCoord || '2525',
          seed: config.seed,
          customName: config.name || undefined,
          config: {
            columns: config.columns,
            rows: config.rows,
            density: config.density,
            meanAge: config.meanAge,
            ageRange: config.ageRange,
            ageDistribution: config.ageDistribution,
            metallicityMean: config.metallicityMean,
            hasNebula: Boolean(config.hasNebula),
            galaxyColorHex: config.galaxyColorHex,
            galaxyOpacity: config.galaxyOpacity,
          },
        },
      ],
      empires: empires.map((emp) => ({
        name: emp.name,
        colorHex: emp.color || '#10b981',
        phenotype: emp.phenotype as unknown as Record<string, unknown>,
        government: emp.government,
        ethics: emp.ethics,
        homeworldSystemId: emp.homeworldSystemId,
        homeworldName: emp.homeworldName,
        homeworldCoord: emp.homeworldCoord,
        homeworldPlanetKey: emp.homeworldPlanetKey,
        claimedSystemIds: emp.claimedSystemIds || [],
        claimedPlanetKeys: emp.claimedPlanetKeys || [],
        planetDesignations: emp.planetDesignations || {},
      })),
    }),
    [config, sectorCoord, empires]
  );

  useSandboxSnapshotCollector(campaign?.snapshotRegistry, 'sector', collectSlice);

  useEffect(() => {
    if (!campaign) return;
    campaign.syncResumeState({
      lastScale: 'sector',
      ...(sectorCoord ? { lastSectorCoord: sectorCoord } : {}),
      ...(systemKey ? { lastSystemKey: systemKey } : {}),
    });
  }, [campaign?.galaxyId, campaign?.isLocalSandbox, sectorCoord, systemKey]);

  return {
    galaxyId: campaign?.galaxyId ?? null,
    isLocalSandbox: campaign?.isLocalSandbox ?? true,
  };
}
