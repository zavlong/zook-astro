/**
 * Zook Astro — Shared Collapsible System Hierarchy Quick-Jump Drawer
 *
 * Used across both 2D and 3D Star System Orrery modes inside an Observatory
 * `GlassDrawer`: shows stars with procedural sprites, nested planets, rings,
 * moons, belts, circumbinary zones, and a sticky Planet Data / Surface footer.
 */

import React from 'react';
import type {
  RealisticPlanetBody,
  RealisticStarSystemResult,
} from '../../../core/data/starSystemData';
import { getProceduralStarSpriteDataUrl } from '../../../core/rendering/starPortraitRenderer';
import {
  useColonyReportMap,
  type ColonyReportJob,
} from '../../../core/api/useColonyStatusReport';
import {
  computeSystemEconomyTotal,
  extractPlanetEnvFromBody,
  getOrSpawnColony,
  mapDesignationToColonyRole,
  resolveSpeciesHomeworldProfile,
  type SpawnedColony,
} from '../../../core/economy';
import { Button, GlassDrawer } from '../../ui';
import { SystemEconomySummaryCard } from './SystemEconomySummaryCard';
import type { SelectedMapEntity } from '../types';
import type { PlanetarySurfaceTarget } from '../../surface/PlanetarySurfaceApp';
import type { PlanetClaimInfo } from '../rendering/OrbitalStation3D';
import {
  type ActiveHierarchyPlanetTarget,
  CircumbinaryZonesSection,
  PlanetTreeBranch,
  type ResolvedActivePlanet,
} from './HierarchyTreeRows';
import { HierarchyFooterActions } from './HierarchyFooterActions';

export type { ResolvedActivePlanet, ActiveHierarchyPlanetTarget };

export interface SystemHierarchyPanelProps {
  systemResult: RealisticStarSystemResult;
  showQuickJump: boolean;
  setShowQuickJump: React.Dispatch<React.SetStateAction<boolean>>;
  showUI?: boolean;
  selectedEntity: SelectedMapEntity | null;
  setSelectedEntity: React.Dispatch<React.SetStateAction<SelectedMapEntity | null>>;
  trackedTarget: SelectedMapEntity | null;
  setTrackedTarget: React.Dispatch<React.SetStateAction<SelectedMapEntity | null>>;
  setActiveHierarchyPlanet: React.Dispatch<React.SetStateAction<ActiveHierarchyPlanetTarget | null>>;
  resolvedActivePlanet: ResolvedActivePlanet | null;
  onZoomToEntity: (entity: SelectedMapEntity) => void;
  onTrackEntity: (entity: SelectedMapEntity) => void;
  onResetView: () => void;
  onOpenSurfaceGen?: (target: PlanetarySurfaceTarget) => void;
  getPlanetClaimInfo?: (
    b: RealisticPlanetBody,
    zoneIdx: number,
    bIdx: number,
    moonIdx?: number
  ) => PlanetClaimInfo | null;
}

export const SystemHierarchyPanel: React.FC<SystemHierarchyPanelProps> = React.memo(
  ({
    systemResult,
    showQuickJump,
    setShowQuickJump,
    showUI = true,
    selectedEntity,
    setSelectedEntity,
    trackedTarget,
    setTrackedTarget,
    setActiveHierarchyPlanet,
    resolvedActivePlanet,
    onZoomToEntity,
    onTrackEntity,
    onResetView,
    onOpenSurfaceGen,
    getPlanetClaimInfo,
  }) => {
    const res = systemResult;

    const colonyJobs = React.useMemo<ColonyReportJob[]>(() => {
      if (!getPlanetClaimInfo) return [];
      const jobs: ColonyReportJob[] = [];
      res.zones.forEach((z, zIdx) => {
        z.bodies.forEach((b, bIdx) => {
          if (b.kind !== 'planet') return;
          const pClaim = getPlanetClaimInfo(b, zIdx, bIdx);
          if (pClaim) {
            jobs.push({
              id: `p_${zIdx}_${bIdx}`,
              claimInfo: pClaim,
              planet: b,
              moon: null,
              hostName: `Planet #${bIdx + 1}`,
            });
          }
          b.moons?.forEach((m, mIdx) => {
            const mClaim = getPlanetClaimInfo(b, zIdx, bIdx, mIdx);
            if (mClaim) {
              jobs.push({
                id: `m_${zIdx}_${bIdx}_${mIdx}`,
                claimInfo: mClaim,
                planet: b,
                moon: m,
                hostName: m.name || `Moon ${mIdx + 1}`,
              });
            }
          });
        });
      });
      return jobs;
    }, [res.zones, getPlanetClaimInfo]);
    const colonyReportMap = useColonyReportMap(colonyJobs);
    const { systemEconomy, spawnedColonyMap } = React.useMemo(() => {
      const map = new Map<string, SpawnedColony>();
      if (colonyJobs.length === 0) return { systemEconomy: null, spawnedColonyMap: map };
      const spawned = colonyJobs.map((job) => {
        const rep = colonyReportMap.get(job.id);
        const env = extractPlanetEnvFromBody(job.planet, job.moon);
        const species = resolveSpeciesHomeworldProfile(job.claimInfo.empire);
        const role = mapDesignationToColonyRole(job.claimInfo.designation, env);
        const cacheKey = `${job.claimInfo.key}|${job.claimInfo.empire.id}|${job.claimInfo.designation}`;
        const techLevel =
          rep?.tech?.techLevel !== undefined ? Math.min(1, rep.tech.techLevel / 10) : 0.35;
        const col = getOrSpawnColony(cacheKey, {
          id: cacheKey,
          role,
          planet: env,
          speciesHomeworld: species,
          techLevel,
          populationOverride: rep?.population?.total,
        });
        map.set(job.id, col);
        return col;
      });
      const systemEconomy = computeSystemEconomyTotal(spawned);
      colonyJobs.forEach((job, i) => {
        map.set(job.id, systemEconomy.colonies[i]);
      });
      return { systemEconomy, spawnedColonyMap: map };
    }, [colonyJobs, colonyReportMap]);
    const isColonyEconomyLoading =
      colonyJobs.length > 0 && colonyReportMap.size < colonyJobs.length;

    return (
      <GlassDrawer
        side="left"
        open={showUI && showQuickJump}
        onOpenChange={setShowQuickJump}
        showHandle={showUI}
        handleLabel="Hierarchy"
        eyebrow="Stage 03 · System Tree"
        title="Hierarchy"
        offsetBottom="calc(var(--zk-hud-inset) + var(--zk-toolbar-h) + 8px)"
        actions={
          <Button
            variant="ghost"
            size="xs"
            onClick={() => {
              setTrackedTarget(null);
              onResetView();
            }}
            title="Fit Camera to Entire System"
          >
            Reset
          </Button>
        }
        footer={
          resolvedActivePlanet ? (
            <HierarchyFooterActions
              systemResult={systemResult}
              resolvedActivePlanet={resolvedActivePlanet}
              setSelectedEntity={setSelectedEntity}
              onOpenSurfaceGen={onOpenSurfaceGen}
              getPlanetClaimInfo={getPlanetClaimInfo}
              colonyReportMap={colonyReportMap}
            />
          ) : undefined
        }
      >
        <div className="space-y-2.5 select-none" onWheel={(e) => e.stopPropagation()}>
          {res.hierarchy.stars.map((st, sIdx) => {
            const sZoneIdx = res.zones.findIndex((z) => z.title.startsWith(`Star ${st.label} `));
            const sZone = sZoneIdx >= 0 ? res.zones[sZoneIdx] : null;

            return (
              <div key={`tree-star-${st.label}`} className="space-y-1">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    if (e.shiftKey) onTrackEntity({ kind: 'star', starIdx: sIdx });
                    else onZoomToEntity({ kind: 'star', starIdx: sIdx });
                  }}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setSelectedEntity({ kind: 'star', starIdx: sIdx });
                  }}
                  onDoubleClick={(e) => {
                    e.stopPropagation();
                    setSelectedEntity({ kind: 'star', starIdx: sIdx });
                  }}
                  className="w-full text-left px-2 py-1.5 rounded-sm bg-surface-2/70 hover:bg-surface-3 border border-line flex items-center justify-between cursor-pointer transition select-none"
                >
                  <div className="flex items-center gap-2 truncate">
                    <img
                      src={getProceduralStarSpriteDataUrl(st, 40)}
                      alt=""
                      className="size-4 shrink-0"
                    />
                    <span className="font-semibold text-ink truncate">Star {st.label}</span>
                    <span className="text-[11px] text-ink-3 zk-num">{st.spectralType}</span>
                  </div>
                  <span className="text-[11px] text-ink-3 zk-num shrink-0 ml-1">
                    {st.mass.toFixed(2)} M&#8857;
                  </span>
                </button>

                {sZone && sZone.bodies.length > 0 && (
                  <div className="ml-2.5 pl-2 border-l border-line space-y-1">
                    {sZone.bodies.map((b, bIdx) =>
                      b.kind === 'belt' ? (
                        <button
                          key={`tree-belt-${sZoneIdx}-${bIdx}`}
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            if (e.shiftKey)
                              onTrackEntity({ kind: 'belt', zoneIdx: sZoneIdx, bodyIdx: bIdx });
                            else
                              onZoomToEntity({ kind: 'belt', zoneIdx: sZoneIdx, bodyIdx: bIdx });
                          }}
                          onDoubleClick={(e) => {
                            e.stopPropagation();
                            setSelectedEntity({ kind: 'belt', zoneIdx: sZoneIdx, bodyIdx: bIdx });
                          }}
                          className="w-full text-left px-2 py-1 rounded-sm text-[11px] text-ink-2 hover:text-ink hover:bg-surface-3 flex items-center justify-between cursor-pointer transition select-none"
                        >
                          <span className="truncate">{b.role || 'Asteroid Belt'}</span>
                          <span className="text-[10px] text-ink-3 zk-num shrink-0">
                            {b.a.toFixed(2)} AU
                          </span>
                        </button>
                      ) : (
                        <PlanetTreeBranch
                          key={`tree-planet-${sZoneIdx}-${bIdx}`}
                          b={b}
                          zoneIdx={sZoneIdx}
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
                )}
              </div>
            );
          })}

          <CircumbinaryZonesSection
            systemResult={systemResult}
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

          {systemEconomy && systemEconomy.colonyCount > 0 && (
            <SystemEconomySummaryCard
              economy={systemEconomy}
              isLoading={isColonyEconomyLoading}
              compact
            />
          )}
        </div>
      </GlassDrawer>
    );
  }
);

SystemHierarchyPanel.displayName = 'SystemHierarchyPanel';
