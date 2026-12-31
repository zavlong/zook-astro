import type { QueryClient } from '@tanstack/react-query';
import type { SectorEmpire } from '../../core/data/empireSession';
import { empiresApi } from '../../core/api/empiresApi';

const DEFAULT_EMPIRE_COLOR = '#10b981';

function invalidateEmpireQueries(qc: QueryClient, galaxyId: string): void {
  void qc.invalidateQueries({ queryKey: ['empires', 'cloud', galaxyId] });
  void qc.invalidateQueries({ queryKey: ['empires', 'economy', galaxyId] });
}

/**
 * Syncs a newly founded sector empire (plus its homeworld system & Capital planet
 * claims) to the authoritative backend galaxy so `EmpireTreasuryBar` and Stardate
 * turn ticks immediately accrue resources.
 */
export async function syncFoundedEmpireToCloud(
  galaxyId: string,
  empire: SectorEmpire,
  qc: QueryClient
): Promise<void> {
  if (!galaxyId) return;
  try {
    const govType =
      typeof empire.government === 'string'
        ? empire.government
        : empire.government?.id || 'democracy';

    const created = await empiresApi.createEmpire({
      galaxyId,
      name: empire.name,
      colorHex: empire.color || DEFAULT_EMPIRE_COLOR,
      phenotype: empire.phenotype as unknown as Record<string, unknown>,
      governmentType: govType,
      ethics: empire.ethics as unknown[],
      homeworldSystemId: empire.homeworldSystemId || '',
      homeworldName: empire.homeworldName || '',
      homeworldCoord: empire.homeworldCoord || '',
      homeworldPlanetKey: empire.homeworldPlanetKey || '',
    });

    if (empire.homeworldSystemId) {
      await empiresApi
        .claimSystem(created.id, {
          galaxyId,
          systemId: empire.homeworldSystemId,
          sectorCoord: empire.homeworldCoord,
        })
        .catch(() => {});
    }

    if (empire.homeworldPlanetKey) {
      await empiresApi
        .claimPlanet(created.id, {
          galaxyId,
          systemId: empire.homeworldSystemId,
          planetKey: empire.homeworldPlanetKey,
          designation: empire.planetDesignations?.[empire.homeworldPlanetKey] || 'Capital',
        })
        .catch(() => {});
    }

    invalidateEmpireQueries(qc, galaxyId);
  } catch {
    // Non-fatal: local optimistic state remains active and can be re-synced later.
  }
}

/**
 * Syncs a single star system claim/unclaim toggle to the matching cloud empire.
 */
export async function syncSystemClaimToCloud(
  galaxyId: string,
  empireName: string,
  systemId: string,
  sectorCoord: string,
  claimed: boolean,
  qc: QueryClient
): Promise<void> {
  if (!galaxyId || !systemId || !empireName) return;
  try {
    const cloudEmpires = await empiresApi.listEmpires(galaxyId);
    const match = cloudEmpires.find(
      (e) => e.name.toLowerCase() === empireName.toLowerCase()
    );
    if (!match) return;
    if (claimed) {
      await empiresApi
        .claimSystem(match.id, { galaxyId, systemId, sectorCoord })
        .catch(() => {});
    } else {
      await empiresApi.unclaimSystem(match.id, systemId, galaxyId).catch(() => {});
    }
    invalidateEmpireQueries(qc, galaxyId);
  } catch {
    // Non-fatal: local optimistic state remains active.
  }
}
