/**
 * Tree row renderers (Orbital Station, Planet, Moon, Ring, Circumbinary Zone)
 * for SystemHierarchyPanel.
 */

import React from 'react';
import { CircleDot, Crosshair, Crown, Maximize2, Orbit, Sprout } from 'lucide-react';
import type {
  RealisticPlanetBody,
  RealisticPlanetaryZone,
  RealisticStarSystemResult,
} from '../../../core/data/starSystemData';
import { getPlanetVisualColor } from '../../../core/data/starSystemHelpers';
import { getStationArchetypeLabel, type ColonyStatusReport } from '../../../core/data/empireData';
import type { SpawnedColony } from '../../../core/economy';
import type { RealisticMoon } from '../../../types/astrophysics';
import type { PlanetClaimInfo } from '../rendering/OrbitalStation3D';
import { formatDistanceKm, shortClassLabel, type SelectedMapEntity } from '../types';
import { ColonyEfficiencyBar } from './ColonyEfficiencyBar';

export interface ResolvedActivePlanet {
  kind: 'planet' | 'moon';
  zoneIdx: number;
  bodyIdx: number;
  moonIdx?: number;
  zone: RealisticPlanetaryZone;
  planet: RealisticPlanetBody;
  moon: RealisticMoon | null;
}

export interface ActiveHierarchyPlanetTarget {
  kind: 'planet' | 'moon';
  zoneIdx: number;
  bodyIdx: number;
  moonIdx?: number;
}

export const StationTreeRow: React.FC<{
  zoneIdx: number;
  bodyIdx: number;
  moonIdx: number | undefined;
  claimInfo: PlanetClaimInfo;
  hostLabel: string;
  report: ColonyStatusReport | undefined;
  spawnedColony?: SpawnedColony;
  selectedEntity: SelectedMapEntity | null;
  trackedTarget: SelectedMapEntity | null;
  setSelectedEntity: React.Dispatch<React.SetStateAction<SelectedMapEntity | null>>;
  onTrackEntity: (entity: SelectedMapEntity) => void;
}> = ({
  zoneIdx,
  bodyIdx,
  moonIdx,
  claimInfo,
  hostLabel,
  report,
  spawnedColony,
  selectedEntity,
  trackedTarget,
  setSelectedEntity,
  onTrackEntity,
}) => {
  const stationLabel =
    report?.stationName || `${hostLabel} ${getStationArchetypeLabel(claimInfo.designation)}`;
  const stationEnt: SelectedMapEntity =
    moonIdx !== undefined
      ? { kind: 'station', zoneIdx, bodyIdx, moonIdx }
      : { kind: 'station', zoneIdx, bodyIdx };
  const isStTracked =
    trackedTarget?.kind === 'station' &&
    trackedTarget.zoneIdx === zoneIdx &&
    trackedTarget.bodyIdx === bodyIdx &&
    trackedTarget.moonIdx === moonIdx;
  const isStSel =
    selectedEntity?.kind === 'station' &&
    selectedEntity.zoneIdx === zoneIdx &&
    selectedEntity.bodyIdx === bodyIdx &&
    selectedEntity.moonIdx === moonIdx;
  const isCap = claimInfo.designation === 'Capital';
  const empColor = claimInfo.empire.color || '#e3a849';

  return (
    <div
      className={`flex flex-col gap-1 px-1.5 py-1 rounded-sm text-[11px] border transition ${
        isStTracked || isStSel
          ? 'bg-surface-3 text-ink border-accent/60'
          : 'bg-surface-2/60 hover:bg-surface-3 text-ink-2 border-line'
      }`}
      onClick={(e) => e.stopPropagation()}
      onContextMenu={(e) => {
        e.preventDefault();
        e.stopPropagation();
        setSelectedEntity(stationEnt);
      }}
    >
      <div className="flex items-center justify-between gap-1">
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            if (e.shiftKey) onTrackEntity(stationEnt);
            else setSelectedEntity(stationEnt);
          }}
          onDoubleClick={(e) => {
            e.stopPropagation();
            setSelectedEntity(stationEnt);
          }}
          className="flex items-center gap-1.5 truncate flex-1 text-left cursor-pointer select-none"
        >
          <span className="text-ink-3 text-[10px]">&#8627;</span>
          {isCap ? (
            <Crown className="size-3 shrink-0" style={{ color: empColor }} />
          ) : (
            <Orbit className="size-3 shrink-0" style={{ color: empColor }} />
          )}
          <span className="truncate font-medium text-ink">{stationLabel}</span>
        </button>
        <div className="flex items-center gap-1 shrink-0">
          <span className="text-[10px] text-ink-3 zk-num">
            {spawnedColony
              ? `${spawnedColony.populationFormatted}${report ? ` · T${report.tech.tierRoman}` : ''}`
              : report
                ? `${report.population.totalFormatted} · T${report.tech.tierRoman}`
                : '…'}
          </span>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onTrackEntity(stationEnt);
            }}
            className="p-0.5 rounded-xs text-ink-3 hover:text-ink hover:bg-surface-2 cursor-pointer"
            title="Track Orbital Station"
          >
            <Crosshair className="size-3" />
          </button>
        </div>
      </div>
      {spawnedColony && <ColonyEfficiencyBar colony={spawnedColony} variant="compact" className="pl-3" />}
    </div>
  );
};

export const PlanetTreeBranch: React.FC<{
  b: RealisticPlanetBody;
  zoneIdx: number;
  bodyIdx: number;
  selectedEntity: SelectedMapEntity | null;
  trackedTarget: SelectedMapEntity | null;
  resolvedActivePlanet: ResolvedActivePlanet | null;
  setSelectedEntity: React.Dispatch<React.SetStateAction<SelectedMapEntity | null>>;
  setActiveHierarchyPlanet: React.Dispatch<React.SetStateAction<ActiveHierarchyPlanetTarget | null>>;
  onZoomToEntity: (entity: SelectedMapEntity) => void;
  onTrackEntity: (entity: SelectedMapEntity) => void;
  getPlanetClaimInfo?: (
    b: RealisticPlanetBody,
    zoneIdx: number,
    bIdx: number,
    moonIdx?: number
  ) => PlanetClaimInfo | null;
  colonyReportMap: Map<string, ColonyStatusReport>;
  spawnedColonyMap?: Map<string, SpawnedColony>;
}> = ({
  b,
  zoneIdx,
  bodyIdx,
  selectedEntity,
  trackedTarget,
  resolvedActivePlanet,
  setSelectedEntity,
  setActiveHierarchyPlanet,
  onZoomToEntity,
  onTrackEntity,
  getPlanetClaimInfo,
  colonyReportMap,
  spawnedColonyMap,
}) => {
  const isTracked =
    trackedTarget?.kind === 'planet' &&
    trackedTarget.zoneIdx === zoneIdx &&
    trackedTarget.bodyIdx === bodyIdx;
  const isDossier =
    selectedEntity?.kind === 'planet' &&
    selectedEntity.zoneIdx === zoneIdx &&
    selectedEntity.bodyIdx === bodyIdx;
  const isActive =
    resolvedActivePlanet?.kind === 'planet' &&
    resolvedActivePlanet.zoneIdx === zoneIdx &&
    resolvedActivePlanet.bodyIdx === bodyIdx;
  const moons = b.moons ?? [];
  const planetClaim = getPlanetClaimInfo ? getPlanetClaimInfo(b, zoneIdx, bodyIdx) : null;
  const hasAnyMoonClaim =
    Boolean(getPlanetClaimInfo) &&
    moons.some((_, mi) => Boolean(getPlanetClaimInfo!(b, zoneIdx, bodyIdx, mi)));

  return (
    <div
      className="space-y-0.5"
      onClick={() => setActiveHierarchyPlanet({ kind: 'planet', zoneIdx, bodyIdx })}
      onContextMenu={(e) => {
        e.preventDefault();
        e.stopPropagation();
        setActiveHierarchyPlanet({ kind: 'planet', zoneIdx, bodyIdx });
        setSelectedEntity({ kind: 'planet', zoneIdx, bodyIdx });
      }}
    >
      <div
        className={`flex items-center justify-between px-2 py-1 rounded-sm border transition ${
          isTracked || isActive
            ? 'bg-accent-soft border-accent/60 text-ink'
            : isDossier
              ? 'bg-surface-3 border-line-strong text-ink'
              : 'bg-surface-2/40 hover:bg-surface-3 border-transparent text-ink-2 hover:text-ink'
        }`}
      >
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            setActiveHierarchyPlanet({ kind: 'planet', zoneIdx, bodyIdx });
            if (e.shiftKey) onTrackEntity({ kind: 'planet', zoneIdx, bodyIdx });
            else onZoomToEntity({ kind: 'planet', zoneIdx, bodyIdx });
          }}
          onContextMenu={(e) => {
            e.preventDefault();
            e.stopPropagation();
            setSelectedEntity({ kind: 'planet', zoneIdx, bodyIdx });
          }}
          onDoubleClick={(e) => {
            e.stopPropagation();
            setSelectedEntity({ kind: 'planet', zoneIdx, bodyIdx });
          }}
          className="flex items-center gap-1.5 truncate flex-1 text-left cursor-pointer mr-1 select-none"
        >
          <span
            className="size-2 rounded-full shrink-0"
            style={{ backgroundColor: getPlanetVisualColor(b) }}
          />
          <span className="truncate text-[12px]">
            #{bodyIdx + 1} {shortClassLabel(b.planetClass)}
          </span>
          {moons.length > 0 && (
            <span className="text-[10px] text-ink-3 zk-num">{moons.length}m</span>
          )}
          {b.hydrosphere?.biosphere && b.hydrosphere.biosphere !== 'none' && (
            <Sprout className="size-3 text-ok shrink-0" />
          )}
        </button>
        <div className="flex items-center gap-1 shrink-0">
          <span className="text-[10px] text-ink-3 zk-num">{b.a.toFixed(2)} AU</span>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setSelectedEntity({ kind: 'planet', zoneIdx, bodyIdx });
            }}
            className="p-0.5 rounded-xs text-ink-3 hover:text-ink hover:bg-surface-2 cursor-pointer"
            title="Open Detailed Stats Dossier"
          >
            <Maximize2 className="size-3" />
          </button>
        </div>
      </div>

      {(Boolean(planetClaim) || hasAnyMoonClaim || b.ringSystem || moons.length > 0) && (
        <div className="ml-3 pl-2 border-l border-line space-y-0.5">
          {planetClaim && (
            <StationTreeRow
              zoneIdx={zoneIdx}
              bodyIdx={bodyIdx}
              moonIdx={undefined}
              claimInfo={planetClaim}
              hostLabel={`Planet #${bodyIdx + 1}`}
              report={colonyReportMap.get(`p_${zoneIdx}_${bodyIdx}`)}
              spawnedColony={spawnedColonyMap?.get(`p_${zoneIdx}_${bodyIdx}`)}
              selectedEntity={selectedEntity}
              trackedTarget={trackedTarget}
              setSelectedEntity={setSelectedEntity}
              onTrackEntity={onTrackEntity}
            />
          )}
          {b.ringSystem && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                if (e.shiftKey) onTrackEntity({ kind: 'planet', zoneIdx, bodyIdx });
                else onZoomToEntity({ kind: 'planet', zoneIdx, bodyIdx });
              }}
              onDoubleClick={(e) => {
                e.stopPropagation();
                setSelectedEntity({ kind: 'planet', zoneIdx, bodyIdx });
              }}
              className="w-full flex items-center justify-between px-1.5 py-0.5 rounded-sm text-[11px] text-ink-2 hover:text-ink hover:bg-surface-3 transition cursor-pointer select-none"
              title={`Ring Belt: ${formatDistanceKm(b.ringSystem.innerRadiusKm)}–${formatDistanceKm(b.ringSystem.outerRadiusKm)}`}
            >
              <span className="flex items-center gap-1 truncate">
                <CircleDot className="size-3 text-accent shrink-0" />
                <span className="truncate">
                  {b.ringSystem.ringClass.replace(/\s*\([^)]*\)/g, '')}
                </span>
              </span>
              <span className="text-[10px] text-ink-3 zk-num shrink-0 ml-1">Rings</span>
            </button>
          )}
          {moons.map((m, mIdx) => {
            const isMoonTracked =
              trackedTarget?.kind === 'moon' &&
              trackedTarget.zoneIdx === zoneIdx &&
              trackedTarget.bodyIdx === bodyIdx &&
              trackedTarget.moonIdx === mIdx;
            const isMoonActive =
              resolvedActivePlanet?.kind === 'moon' &&
              resolvedActivePlanet.zoneIdx === zoneIdx &&
              resolvedActivePlanet.bodyIdx === bodyIdx &&
              resolvedActivePlanet.moonIdx === mIdx;
            const moonClaim = getPlanetClaimInfo ? getPlanetClaimInfo(b, zoneIdx, bodyIdx, mIdx) : null;

            return (
              <div key={`tree-moon-${zoneIdx}-${bodyIdx}-${mIdx}`} className="space-y-0.5">
                <div
                  className={`flex items-center justify-between px-1.5 py-0.5 rounded-sm text-[11px] transition cursor-pointer ${
                    isMoonTracked || isMoonActive
                      ? 'bg-accent-soft text-ink border border-accent/60'
                      : 'text-ink-2 hover:text-ink hover:bg-surface-3 border border-transparent'
                  }`}
                  onClick={() =>
                    setActiveHierarchyPlanet({ kind: 'moon', zoneIdx, bodyIdx, moonIdx: mIdx })
                  }
                  onContextMenu={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setActiveHierarchyPlanet({ kind: 'moon', zoneIdx, bodyIdx, moonIdx: mIdx });
                    setSelectedEntity({ kind: 'moon', zoneIdx, bodyIdx, moonIdx: mIdx });
                  }}
                >
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setActiveHierarchyPlanet({ kind: 'moon', zoneIdx, bodyIdx, moonIdx: mIdx });
                      if (e.shiftKey)
                        onTrackEntity({ kind: 'moon', zoneIdx, bodyIdx, moonIdx: mIdx });
                      else onZoomToEntity({ kind: 'moon', zoneIdx, bodyIdx, moonIdx: mIdx });
                    }}
                    onDoubleClick={(e) => {
                      e.stopPropagation();
                      setSelectedEntity({ kind: 'moon', zoneIdx, bodyIdx, moonIdx: mIdx });
                    }}
                    className="flex items-center gap-1 truncate flex-1 text-left cursor-pointer select-none"
                  >
                    <span className="text-ink-3 text-[10px]">&#8627;</span>
                    <span className="truncate">{m.name || `Moon ${mIdx + 1}`}</span>
                  </button>
                  <span className="text-[10px] text-ink-3 zk-num shrink-0 ml-1">
                    {m.radiusKm.toLocaleString()} km
                  </span>
                </div>
                {moonClaim && (
                  <div className="ml-3 pl-2 border-l border-line">
                    <StationTreeRow
                      zoneIdx={zoneIdx}
                      bodyIdx={bodyIdx}
                      moonIdx={mIdx}
                      claimInfo={moonClaim}
                      hostLabel={m.name || `Moon ${mIdx + 1}`}
                      report={colonyReportMap.get(`m_${zoneIdx}_${bodyIdx}_${mIdx}`)}
                      spawnedColony={spawnedColonyMap?.get(`m_${zoneIdx}_${bodyIdx}_${mIdx}`)}
                      selectedEntity={selectedEntity}
                      trackedTarget={trackedTarget}
                      setSelectedEntity={setSelectedEntity}
                      onTrackEntity={onTrackEntity}
                    />
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

export const CircumbinaryZonesSection: React.FC<{
  systemResult: RealisticStarSystemResult;
  selectedEntity: SelectedMapEntity | null;
  trackedTarget: SelectedMapEntity | null;
  resolvedActivePlanet: ResolvedActivePlanet | null;
  setSelectedEntity: React.Dispatch<React.SetStateAction<SelectedMapEntity | null>>;
  setActiveHierarchyPlanet: React.Dispatch<React.SetStateAction<ActiveHierarchyPlanetTarget | null>>;
  onZoomToEntity: (entity: SelectedMapEntity) => void;
  onTrackEntity: (entity: SelectedMapEntity) => void;
  getPlanetClaimInfo?: (
    b: RealisticPlanetBody,
    zoneIdx: number,
    bIdx: number,
    moonIdx?: number
  ) => PlanetClaimInfo | null;
  colonyReportMap: Map<string, ColonyStatusReport>;
  spawnedColonyMap?: Map<string, SpawnedColony>;
}> = ({
  systemResult,
  selectedEntity,
  trackedTarget,
  resolvedActivePlanet,
  setSelectedEntity,
  setActiveHierarchyPlanet,
  onZoomToEntity,
  onTrackEntity,
  getPlanetClaimInfo,
  colonyReportMap,
  spawnedColonyMap,
}) => {
  const cbZones = systemResult.zones
    .map((z, zIdx) => ({ z, zIdx }))
    .filter(({ z }) => z.title.includes('Circumbinary'));

  if (cbZones.length === 0) return null;

  return (
    <>
      {cbZones.map(({ z, zIdx }) => (
        <div key={`tree-cb-${zIdx}`} className="space-y-1 pt-2 border-t border-line">
          <div className="px-2 py-1 rounded-sm bg-accent-soft border border-accent/30 text-accent font-medium text-[11px]">
            {z.title.replace(' (P-Type)', '')}
          </div>
          <div className="ml-2 pl-2 border-l border-line space-y-1">
            {z.bodies.map((b, bIdx) =>
              b.kind === 'belt' ? (
                <button
                  key={`tree-cb-belt-${zIdx}-${bIdx}`}
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    if (e.shiftKey) onTrackEntity({ kind: 'belt', zoneIdx: zIdx, bodyIdx: bIdx });
                    else onZoomToEntity({ kind: 'belt', zoneIdx: zIdx, bodyIdx: bIdx });
                  }}
                  onDoubleClick={(e) => {
                    e.stopPropagation();
                    setSelectedEntity({ kind: 'belt', zoneIdx: zIdx, bodyIdx: bIdx });
                  }}
                  className="w-full text-left px-2 py-1 rounded-sm text-[11px] text-ink-2 hover:text-ink hover:bg-surface-3 flex items-center justify-between cursor-pointer transition select-none"
                >
                  <span>{b.role || 'Belt'}</span>
                  <span className="text-[10px] zk-num text-ink-3">{b.a.toFixed(2)} AU</span>
                </button>
              ) : (
                <PlanetTreeBranch
                  key={`tree-cb-body-${zIdx}-${bIdx}`}
                  b={b}
                  zoneIdx={zIdx}
                  bodyIdx={bIdx}
                  selectedEntity={selectedEntity}
                  trackedTarget={trackedTarget}
                  resolvedActivePlanet={resolvedActivePlanet}
                  setSelectedEntity={setSelectedEntity}
                  setActiveHierarchyPlanet={setActiveHierarchyPlanet}
                  onZoomToEntity={onZoomToEntity}
                  onTrackEntity={onTrackEntity}
                  getPlanetClaimInfo={getPlanetClaimInfo}
                  colonyReportMap={colonyReportMap}
                  spawnedColonyMap={spawnedColonyMap}
                />
              )
            )}
          </div>
        </div>
      ))}
    </>
  );
};
