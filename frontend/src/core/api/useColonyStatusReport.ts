import { useQueries, useQuery } from '@tanstack/react-query';
import { sectorsApi } from './sectorsApi';
import { DETERMINISTIC_STALE_TIME_MS, queryKeys } from './queryClient';
import type { ColonyDesignation, ColonyStatusReport, SectorEmpire } from '../data/empireData';
import type { RealisticPlanetBody } from '../data/starSystemData';
import type { RealisticMoon } from '../../types/astrophysics';

export interface ColonyClaimInput {
  empire: SectorEmpire;
  key: string;
  designation: ColonyDesignation;
}

export interface ColonyReportJob {
  id: string;
  claimInfo: ColonyClaimInput;
  planet: RealisticPlanetBody;
  moon?: RealisticMoon | null;
  hostName: string;
}

function buildColonyKey(job: ColonyReportJob): string {
  return `${job.id}:${job.claimInfo.key}:${job.claimInfo.empire.id}:${job.claimInfo.designation}:${job.hostName}:${job.planet.a}:${job.moon?.name ?? ''}`;
}

export function fetchColonyStatusReport(params: {
  claimInfo: ColonyClaimInput;
  planet: RealisticPlanetBody;
  moon?: RealisticMoon | null;
  hostName: string;
}): Promise<ColonyStatusReport | null> {
  return sectorsApi
    .recomputeSystem({
      mode: 'colony_stats',
      claimInfo: params.claimInfo,
      planet: params.planet,
      moon: params.moon ?? null,
      hostName: params.hostName,
    })
    .then((res) => res.report ?? null)
    .catch(() => null);
}

export function useColonyStatusReport(
  claimInfo: ColonyClaimInput | null | undefined,
  planet: RealisticPlanetBody | null | undefined,
  moon: RealisticMoon | null | undefined,
  hostName: string
): ColonyStatusReport | null {
  const enabled = Boolean(
    claimInfo?.empire?.id && claimInfo?.empire?.phenotype && claimInfo?.empire?.government && planet
  );
  const key = enabled
    ? `${claimInfo!.key}:${claimInfo!.empire.id}:${claimInfo!.designation}:${hostName}:${planet!.a}:${moon?.name ?? ''}`
    : 'disabled';

  const { data } = useQuery({
    queryKey: queryKeys.colonyStats(key),
    enabled,
    staleTime: DETERMINISTIC_STALE_TIME_MS,
    queryFn: async () => {
      if (!claimInfo || !planet) return null;
      const res = await sectorsApi.recomputeSystem({
        mode: 'colony_stats',
        claimInfo,
        planet,
        moon: moon ?? null,
        hostName,
      });
      return res.report ?? null;
    },
  });

  return data ?? null;
}

export function useColonyReportMap(jobs: ColonyReportJob[]): Map<string, ColonyStatusReport> {
  const validJobs = jobs.filter(
    (j) => Boolean(j.claimInfo?.empire?.id && j.claimInfo?.empire?.phenotype && j.claimInfo?.empire?.government)
  );
  const results = useQueries({
    queries: validJobs.map((job) => ({
      queryKey: queryKeys.colonyStats(buildColonyKey(job)),
      staleTime: DETERMINISTIC_STALE_TIME_MS,
      queryFn: async () => {
        const res = await sectorsApi.recomputeSystem({
          mode: 'colony_stats',
          claimInfo: job.claimInfo,
          planet: job.planet,
          moon: job.moon ?? null,
          hostName: job.hostName,
        });
        return res.report ?? null;
      },
    })),
  });

  const map = new Map<string, ColonyStatusReport>();
  validJobs.forEach((job, i) => {
    const rep = results[i]?.data;
    if (rep) map.set(job.id, rep);
  });
  return map;
}
