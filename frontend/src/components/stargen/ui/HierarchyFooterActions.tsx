/**
 * Sticky Planet Data / Planet Surface / Colony Status action footer for SystemHierarchyPanel.
 */

import React from 'react';
import { Crown, FileText, Globe, Orbit, Sprout } from 'lucide-react';
import type {
  RealisticPlanetBody,
  RealisticStarSystemResult,
} from '../../../core/data/starSystemData';
import { getPlanetVisualColor } from '../../../core/data/starSystemHelpers';
import { getStationArchetypeLabel, type ColonyStatusReport } from '../../../core/data/empireData';
import { countOtherStationsInSystem } from '../../../core/economy';
import { Button } from '../../ui';
import type { PlanetarySurfaceTarget } from '../../surface/PlanetarySurfaceApp';
import type { PlanetClaimInfo } from '../rendering/OrbitalStation3D';
import { shortClassLabel, type SelectedMapEntity } from '../types';
import type { ResolvedActivePlanet } from './HierarchyTreeRows';

export const HierarchyFooterActions: React.FC<{
  systemResult: RealisticStarSystemResult;
  resolvedActivePlanet: ResolvedActivePlanet;
  setSelectedEntity: React.Dispatch<React.SetStateAction<SelectedMapEntity | null>>;
  onOpenSurfaceGen?: (target: PlanetarySurfaceTarget) => void;
  getPlanetClaimInfo?: (
    b: RealisticPlanetBody,
    zoneIdx: number,
    bIdx: number,
    moonIdx?: number
  ) => PlanetClaimInfo | null;
  colonyReportMap: Map<string, ColonyStatusReport>;
}> = ({
  systemResult,
  resolvedActivePlanet,
  setSelectedEntity,
  onOpenSurfaceGen,
  getPlanetClaimInfo,
  colonyReportMap,
}) => {
  const activeEnt: SelectedMapEntity =
    resolvedActivePlanet.kind === 'moon' && resolvedActivePlanet.moonIdx !== undefined
      ? {
          kind: 'moon',
          zoneIdx: resolvedActivePlanet.zoneIdx,
          bodyIdx: resolvedActivePlanet.bodyIdx,
          moonIdx: resolvedActivePlanet.moonIdx,
        }
      : {
          kind: 'planet',
          zoneIdx: resolvedActivePlanet.zoneIdx,
          bodyIdx: resolvedActivePlanet.bodyIdx,
        };

  const activeMoonIdx =
    resolvedActivePlanet.kind === 'moon' ? resolvedActivePlanet.moonIdx : undefined;
  const activeClaim = getPlanetClaimInfo
    ? getPlanetClaimInfo(
        resolvedActivePlanet.planet,
        resolvedActivePlanet.zoneIdx,
        resolvedActivePlanet.bodyIdx,
        activeMoonIdx
      )
    : null;
  const activeRepKey =
    activeMoonIdx !== undefined
      ? `m_${resolvedActivePlanet.zoneIdx}_${resolvedActivePlanet.bodyIdx}_${activeMoonIdx}`
      : `p_${resolvedActivePlanet.zoneIdx}_${resolvedActivePlanet.bodyIdx}`;
  const activeReport = colonyReportMap.get(activeRepKey);
  const activeStationName = activeClaim
    ? activeReport?.stationName ||
      `${resolvedActivePlanet.moon ? resolvedActivePlanet.moon.name : `Planet #${resolvedActivePlanet.bodyIdx + 1}`} ${getStationArchetypeLabel(activeClaim.designation)}`
    : null;

  return (
    <div className="w-full space-y-2 select-none">
      <div className="flex items-center justify-between text-[12px]">
        <div className="flex items-center gap-1.5 truncate">
          <span
            className="size-2.5 rounded-full shrink-0"
            style={{ backgroundColor: getPlanetVisualColor(resolvedActivePlanet.planet) }}
          />
          <span className="font-semibold text-ink truncate">
            {resolvedActivePlanet.moon
              ? resolvedActivePlanet.moon.name
              : `#${resolvedActivePlanet.bodyIdx + 1} ${shortClassLabel(resolvedActivePlanet.planet.planetClass)}`}
          </span>
          {resolvedActivePlanet.planet.hydrosphere?.biosphere &&
            resolvedActivePlanet.planet.hydrosphere.biosphere !== 'none' && (
              <Sprout className="size-3.5 text-ok shrink-0" />
            )}
        </div>
        <span className="text-[11px] text-accent zk-num shrink-0 ml-1">
          {resolvedActivePlanet.planet.a.toFixed(2)} AU
        </span>
      </div>

      <div className="grid grid-cols-2 gap-2">
        <Button
          variant="secondary"
          size="sm"
          onClick={() => setSelectedEntity(activeEnt)}
          icon={<FileText className="size-3.5 text-signal" />}
          className="w-full"
        >
          Planet Data
        </Button>

        <Button
          variant="primary"
          size="sm"
          onClick={() => {
            if (onOpenSurfaceGen) {
              onOpenSurfaceGen({
                planet: resolvedActivePlanet.planet,
                moon: resolvedActivePlanet.moon ?? null,
                zone: resolvedActivePlanet.zone,
                stars: systemResult.hierarchy.stars,
                colonyDesignation: activeClaim?.designation,
                empireColor: activeClaim?.empire.color,
                colonyPopulation: activeReport?.population.total,
                colonyPhenotypeId: activeClaim?.empire.phenotype?.id,
                colonyTechLevel: activeReport?.tech.techLevel,
                colonyIsHivemind:
                  activeClaim?.empire.government?.id === 'hivemind' ||
                  Boolean(activeClaim?.empire.ethics?.some((e) => e.id === 'gestalt')),
                colonyEmpireSeed: activeClaim ? activeClaim.empire.id.length * 1337 + activeClaim.empire.id.charCodeAt(0) : undefined,
                colonySystemOtherStations: activeClaim ? countOtherStationsInSystem(activeClaim.empire, activeClaim.key) : 0,
                planetaryNebula: systemResult.planetaryNebula ?? null,
              });
            } else {
              setSelectedEntity(activeEnt);
            }
          }}
          icon={<Globe className="size-3.5" />}
          className="w-full"
        >
          Surface
        </Button>
      </div>

      {activeClaim && activeStationName && (
        <Button
          variant="secondary"
          size="sm"
          onClick={() =>
            setSelectedEntity({
              kind: 'station',
              zoneIdx: resolvedActivePlanet.zoneIdx,
              bodyIdx: resolvedActivePlanet.bodyIdx,
              moonIdx: activeMoonIdx,
            })
          }
          icon={
            activeClaim.designation === 'Capital' ? (
              <Crown className="size-3.5" style={{ color: activeClaim.empire.color }} />
            ) : (
              <Orbit className="size-3.5" style={{ color: activeClaim.empire.color }} />
            )
          }
          className="w-full justify-between"
        >
          <span className="truncate">{activeStationName}</span>
          <span className="text-[10px] text-ink-3 ml-1 shrink-0">Colony</span>
        </Button>
      )}
    </div>
  );
};
