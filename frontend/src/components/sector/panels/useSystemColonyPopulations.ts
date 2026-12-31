import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { DETERMINISTIC_STALE_TIME_MS, queryKeys } from '../../../core/api/queryClient';
import { stargenApi } from '../../../core/api/stargenApi';
import {
  useColonyReportMap,
  type ColonyReportJob,
} from '../../../core/api/useColonyStatusReport';
import type { SectorEmpire } from '../../../core/data/empireData';
import {
  computeSystemEconomyTotal,
  countOtherStationsInSystem,
  extractPlanetEnvFromBody,
  formatEconomyPopulation,
  getOrSpawnColony,
  mapDesignationToColonyRole,
  resolveSpeciesHomeworldProfile,
  type SpawnedColony,
  type SystemEconomyTotal,
} from '../../../core/economy';
import { parsePlanetKey } from '../../../core/data/empireSession';
import type { SectorHexSystem } from '../../../core/data/sectorData';
import type { RealisticPlanetBody } from '../../../core/data/starSystemData';
import { universeCache } from '../../../core/storage/universeCache';
import type { RealisticMoon } from '../../../types/astrophysics';

export interface SystemPopulationSummary {
  hasColonies: boolean;
  total: number;
  formatted: string;
  isLoading: boolean;
}

export interface ColonyPopulationEntry {
  total: number;
  formatted: string;
  colony: SpawnedColony;
}

export function useSystemColonyPopulations(
  selectedSystem: SectorHexSystem | null,
  systemEmpire: SectorEmpire | undefined
): {
  summary: SystemPopulationSummary;
  colonyPopulations: Map<string, ColonyPopulationEntry>;
  systemEconomy: SystemEconomyTotal | null;
} {
  const systemPlanetKeys = useMemo(() => {
    if (!selectedSystem || !systemEmpire) return [] as string[];
    const prefix = `${selectedSystem.id}_`;
    return (systemEmpire.claimedPlanetKeys || []).filter((k) => k.startsWith(prefix));
  }, [selectedSystem, systemEmpire]);

  const localSysResult = useMemo(() => {
    if (!selectedSystem) return null;
    return selectedSystem.sysResult || universeCache.getCachedSystem(selectedSystem.id) || null;
  }, [selectedSystem]);

  const shouldFetchSys = Boolean(
    selectedSystem && systemEmpire && systemPlanetKeys.length > 0 && !localSysResult
  );

  const { data: fetchedSysResult, isLoading: isSysLoading } = useQuery({
    queryKey: queryKeys.stargen(
      selectedSystem
        ? `sector_pop:${selectedSystem.id}:${selectedSystem.mass}:${selectedSystem.age}:${selectedSystem.metallicity}`
        : 'disabled'
    ),
    enabled: shouldFetchSys,
    staleTime: DETERMINISTIC_STALE_TIME_MS,
    queryFn: () =>
      stargenApi.fetchSystemCached({
        sysMass: selectedSystem!.mass,
        age: selectedSystem!.age,
        feh: selectedSystem!.metallicity,
        id: selectedSystem!.id,
        name: selectedSystem!.name,
        forcedMult: 'auto',
      }),
  });

  const resolvedSysResult = localSysResult || fetchedSysResult || null;

  const jobs = useMemo<ColonyReportJob[]>(() => {
    if (!selectedSystem || !systemEmpire || !resolvedSysResult || systemPlanetKeys.length === 0) {
      return [];
    }
    const zones = resolvedSysResult.zones || [];
    const list: ColonyReportJob[] = [];
    for (const key of systemPlanetKeys) {
      const parsed = parsePlanetKey(key);
      const role = parsed.planetRole;
      const mZone = role.match(/^z(\d+)_p(\d+)(?:_m(\d+))?$/i);
      const mSimple = !mZone ? role.match(/^p(\d+)$/i) : null;
      const zoneIdx = mZone ? parseInt(mZone[1], 10) : 0;
      const bodyNum = mZone ? parseInt(mZone[2], 10) : mSimple ? parseInt(mSimple[1], 10) : -1;
      const moonNum = mZone && mZone[3] ? parseInt(mZone[3], 10) : -1;
      if (bodyNum < 1) continue;

      const zone = zones[zoneIdx];
      const body = zone?.bodies?.[bodyNum - 1];
      if (!body || body.kind !== 'planet') continue;
      const planet = body as RealisticPlanetBody;
      let moon: RealisticMoon | null = null;
      let hostName = `Planet #${bodyNum}`;
      if (moonNum >= 1) {
        moon = planet.moons?.[moonNum - 1] ?? null;
        if (!moon) continue;
        hostName = moon.name || `Moon ${moonNum}`;
      }
      list.push({
        id: key,
        claimInfo: {
          empire: systemEmpire,
          key,
          designation: systemEmpire.planetDesignations?.[key] || 'Colony',
        },
        planet,
        moon,
        hostName,
      });
    }
    return list;
  }, [selectedSystem, systemEmpire, resolvedSysResult, systemPlanetKeys]);

  const reportMap = useColonyReportMap(jobs);

  return useMemo(() => {
    const colonyPopulations = new Map<string, ColonyPopulationEntry>();
    const spawnedColonies: SpawnedColony[] = [];
    for (const job of jobs) {
      const rep = reportMap.get(job.id);
      const otherStations = countOtherStationsInSystem(job.claimInfo.empire, job.claimInfo.key);
      const env = {
        ...extractPlanetEnvFromBody(job.planet, job.moon),
        systemOtherStations: otherStations,
      };
      const species = resolveSpeciesHomeworldProfile(job.claimInfo.empire);
      const role = mapDesignationToColonyRole(job.claimInfo.designation, env);
      const cacheKey = `${job.claimInfo.key}|${job.claimInfo.empire.id}|${job.claimInfo.designation}${role === 'trade_station' ? `|st=${otherStations}` : ''}`;
      const techLevel = rep?.tech?.techLevel !== undefined ? Math.min(1, rep.tech.techLevel / 10) : 0.35;
      const spawned = getOrSpawnColony(cacheKey, {
        id: cacheKey,
        role,
        planet: env,
        speciesHomeworld: species,
        techLevel,
      });
      spawnedColonies.push(spawned);
      colonyPopulations.set(job.id, {
        total: spawned.population,
        formatted: spawned.populationFormatted,
        colony: spawned,
      });
    }
    const systemEconomy =
      spawnedColonies.length > 0 ? computeSystemEconomyTotal(spawnedColonies) : null;
    const total = systemEconomy?.totalPopulation ?? 0;
    const hasColonies = systemPlanetKeys.length > 0;
    const isLoading =
      hasColonies && (isSysLoading || (jobs.length > 0 && reportMap.size < jobs.length));
    return {
      summary: {
        hasColonies,
        total,
        formatted: systemEconomy?.totalPopulationFormatted ?? formatEconomyPopulation(0),
        isLoading,
      },
      colonyPopulations,
      systemEconomy,
    };
  }, [jobs, reportMap, systemPlanetKeys.length, isSysLoading]);
}
