/**
 * Zook Astro — Shared Collapsible System Hierarchy Quick-Jump Panel
 *
 * Used identically across both 2D and 3D Star System Orrery modes:
 * shows stars with procedural sprites, nested planets, rings, moons, belts,
 * circumbinary zones, and a sticky Planet Data / Planet Surface footer.
 */

import React from 'react';
import { Crosshair, FileText, Globe, ListTree, Maximize2, X } from 'lucide-react';
import type {
  RealisticPlanetBody,
  RealisticPlanetaryZone,
  RealisticStarSystemResult,
} from '../../../core/data/starSystemData';
import { getPlanetVisualColor } from '../../../core/data/starSystemHelpers';
import type { RealisticMoon } from '../../../types/astrophysics';
import { getProceduralStarSpriteDataUrl } from '../../../core/rendering/starPortraitRenderer';
import { formatDistanceKm, shortClassLabel } from '../types';
import type { SelectedMapEntity } from '../types';
import type { PlanetarySurfaceTarget } from '../../surface/PlanetarySurfaceApp';
import type { PlanetClaimInfo } from '../rendering/OrbitalStation3D';
import { getStationArchetypeLabel } from '../../../core/data/empireData';
import {
  useColonyReportMap,
  type ColonyReportJob,
} from '../../../core/api/useColonyStatusReport';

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

export interface SystemHierarchyPanelProps {
  systemResult: RealisticStarSystemResult;
  showQuickJump: boolean;
  setShowQuickJump: React.Dispatch<React.SetStateAction<boolean>>;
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

    const renderStationTreeRow = (
      _planet: RealisticPlanetBody,
      zoneIdx: number,
      bodyIdx: number,
      _moon: RealisticMoon | null,
      moonIdx: number | undefined,
      claimInfo: PlanetClaimInfo,
      hostLabel: string
    ) => {
      const repKey = moonIdx !== undefined ? `m_${zoneIdx}_${bodyIdx}_${moonIdx}` : `p_${zoneIdx}_${bodyIdx}`;
      const report = colonyReportMap.get(repKey);
      const stationLabel = report?.stationName || `${hostLabel} ${getStationArchetypeLabel(claimInfo.designation)}`;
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
      const empColor = claimInfo.empire.color || '#22d3ee';
      const stationTitle = report
        ? `${report.stationName} (${report.stationArchetype})\n${claimInfo.empire.name} • ${claimInfo.designation}\nPop: ${report.population.totalFormatted} • Tech: Tier ${report.tech.tierRoman} (${report.tech.techLevel.toFixed(1)}) • GDP: ${report.economy.gdpFormatted}\n• Click: Open Colony Status\n• Shift+Click: Track Station`
        : `${stationLabel}\n${claimInfo.empire.name} • ${claimInfo.designation}\n• Click: Open Colony Status\n• Shift+Click: Track Station`;

      return (
        <div
          key={`tree-station-${zoneIdx}-${bodyIdx}-${moonIdx ?? 'p'}`}
          className={`flex items-center justify-between gap-1 px-1.5 py-0.5 rounded text-[10px] border transition ${
            isStTracked || isStSel
              ? 'bg-slate-800/95 text-white shadow-sm'
              : 'bg-slate-950/60 hover:bg-slate-900/90 text-slate-200 border-transparent'
          }`}
          style={{
            borderColor: isStTracked || isStSel ? `${empColor}cc` : `${empColor}35`,
          }}
          onClick={(e) => e.stopPropagation()}
          onContextMenu={(e) => {
            e.preventDefault();
            e.stopPropagation();
            setSelectedEntity(stationEnt);
          }}
        >
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              if (e.shiftKey) {
                onTrackEntity(stationEnt);
              } else {
                setSelectedEntity(stationEnt);
              }
            }}
            onDoubleClick={(e) => {
              e.stopPropagation();
              setSelectedEntity(stationEnt);
            }}
            className="flex items-center gap-1 truncate flex-1 text-left cursor-pointer select-none"
            title={stationTitle}
          >
            <span className="text-slate-600 text-[9px]">└─</span>
            <span className="shrink-0">{isCap ? '👑' : '🛰'}</span>
            <span className="truncate font-semibold" style={{ color: empColor }}>
              {stationLabel}
            </span>
          </button>
          <div className="flex items-center gap-1 shrink-0">
            <span className="text-[8.5px] text-slate-400 font-mono">
              {report ? `${report.population.totalFormatted} · T${report.tech.tierRoman}` : '…'}
            </span>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onTrackEntity(stationEnt);
              }}
              className="p-0.5 rounded text-slate-500 hover:text-cyan-300 hover:bg-slate-800 cursor-pointer"
              title="Track Orbital Station"
            >
              <Crosshair className="w-2.5 h-2.5" />
            </button>
          </div>
        </div>
      );
    };

    return (
      <>
        {/* Left-Hand Floating Button When Hierarchy is Collapsed */}
        {!showQuickJump && (
          <button
            type="button"
            onClick={() => setShowQuickJump(true)}
            aria-keyshortcuts="j"
            className="absolute top-3 left-3 z-20 flex items-center gap-1.5 bg-[#0b111e]/90 hover:bg-slate-800 text-slate-200 hover:text-white px-2.5 py-1.5 rounded-xl border border-slate-800 shadow-xl text-[11px] font-mono cursor-pointer transition"
            title="Open System Hierarchy Quick Jump Tree (Hotkey: J)"
          >
            <ListTree className="w-3.5 h-3.5 text-sky-400" />
            <span>Hierarchy</span>
            <kbd className="px-1 py-0.2 text-[9px] bg-slate-950/80 rounded text-slate-400 border border-slate-700 font-mono ml-0.5">
              J
            </kbd>
          </button>
        )}

        {/* Left-Hand Collapsible Hierarchy List Tree (Accessible in Immersion Mode & Normal UI) */}
        {showQuickJump && (
          <aside
            role="region"
            aria-label="System Hierarchy Quick Jump"
            onWheel={(e) => e.stopPropagation()}
            className="absolute top-3 left-3 bottom-3 w-72 sm:w-80 z-30 flex flex-col bg-[#080d1a]/95 backdrop-blur-md border border-slate-700/90 rounded-xl shadow-2xl overflow-hidden font-mono text-xs"
          >
            {/* Header */}
            <div className="flex items-center justify-between px-3 py-2 border-b border-slate-800/90 bg-slate-900/60">
              <div className="flex items-center gap-2 text-sky-300 font-bold text-xs tracking-wide">
                <ListTree className="w-4 h-4 text-sky-400" />
                <span>Hierarchy</span>
                <kbd className="px-1 py-0.2 text-[9px] bg-slate-950 rounded text-slate-400 border border-slate-700 font-mono">
                  J
                </kbd>
              </div>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => {
                    setTrackedTarget(null);
                    onResetView();
                  }}
                  className="px-2 py-0.5 rounded bg-sky-950/70 hover:bg-sky-900 text-sky-300 border border-sky-800/70 text-[10px] cursor-pointer transition"
                  title="Fit Camera to Entire System"
                >
                  Reset
                </button>
                <button
                  type="button"
                  onClick={() => setShowQuickJump(false)}
                  className="p-1 rounded text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
                  title="Close Hierarchy (Hotkey: J)"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {/* Scrollable Tree Content */}
            <div className="flex-1 overflow-y-auto p-2 space-y-2 select-none overscroll-contain">
              {res.hierarchy.stars.map((st, sIdx) => {
                const sZoneIdx = res.zones.findIndex((z) =>
                  z.title.startsWith(`Star ${st.label} `)
                );
                const sZone = sZoneIdx >= 0 ? res.zones[sZoneIdx] : null;

                return (
                  <div key={`tree-star-${st.label}`} className="space-y-1">
                    {/* Star Item */}
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        if (e.shiftKey) {
                          onTrackEntity({ kind: 'star', starIdx: sIdx });
                        } else {
                          onZoomToEntity({ kind: 'star', starIdx: sIdx });
                        }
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
                      className="w-full text-left px-2 py-1.5 rounded-lg bg-slate-900/80 hover:bg-slate-800/90 border border-slate-800 hover:border-slate-700 flex items-center justify-between group cursor-pointer transition select-none"
                      title={`Star ${st.label} (${st.spectralType})\n• Right-Click: Open Star Data Screen\n• Click: Zoom to\n• Shift+Click: Lock Camera & Track\n• Double-Click: Open Detailed Stats`}
                    >
                      <div className="flex items-center gap-2 truncate">
                        <img
                          src={getProceduralStarSpriteDataUrl(st, 40)}
                          alt=""
                          className="w-4 h-4 shrink-0"
                        />
                        <span className="font-bold text-slate-200 group-hover:text-white truncate">
                          Star {st.label}
                        </span>
                        <span className="text-[10px] text-slate-400 font-mono">
                          {st.spectralType}
                        </span>
                      </div>
                      <span className="text-[10px] text-slate-500 font-mono shrink-0 ml-1">
                        {st.mass.toFixed(2)} M☉
                      </span>
                    </button>

                    {/* Planet & Belt Children */}
                    {sZone && sZone.bodies.length > 0 && (
                      <div className="ml-3 pl-2.5 border-l border-slate-800/90 space-y-1">
                        {sZone.bodies.map((b, bIdx) => {
                          if (b.kind === 'belt') {
                            return (
                              <button
                                key={`tree-belt-${sZoneIdx}-${bIdx}`}
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  if (e.shiftKey) {
                                    onTrackEntity({
                                      kind: 'belt',
                                      zoneIdx: sZoneIdx,
                                      bodyIdx: bIdx,
                                    });
                                  } else {
                                    onZoomToEntity({
                                      kind: 'belt',
                                      zoneIdx: sZoneIdx,
                                      bodyIdx: bIdx,
                                    });
                                  }
                                }}
                                onContextMenu={(e) => {
                                  e.preventDefault();
                                  e.stopPropagation();
                                  setSelectedEntity({
                                    kind: 'belt',
                                    zoneIdx: sZoneIdx,
                                    bodyIdx: bIdx,
                                  });
                                }}
                                onDoubleClick={(e) => {
                                  e.stopPropagation();
                                  setSelectedEntity({
                                    kind: 'belt',
                                    zoneIdx: sZoneIdx,
                                    bodyIdx: bIdx,
                                  });
                                }}
                                className="w-full text-left px-2 py-1 rounded text-[11px] text-slate-400 hover:text-slate-200 hover:bg-slate-900/60 flex items-center justify-between cursor-pointer transition select-none"
                                title={`${b.role || 'Asteroid Belt'} (${b.a.toFixed(2)} AU)\n• Right-Click: Open Belt Data Screen\n• Click: Zoom to\n• Shift+Click: Lock Camera & Track\n• Double-Click: Open Detailed Stats`}
                              >
                                <div className="flex items-center gap-1.5 truncate">
                                  <span className="text-slate-600 text-[10px]">├─</span>
                                  <span className="truncate">{b.role || 'Asteroid Belt'}</span>
                                </div>
                                <span className="text-[10px] text-slate-500 shrink-0">
                                  {b.a.toFixed(2)} AU
                                </span>
                              </button>
                            );
                          }

                          const isTracked =
                            trackedTarget?.kind === 'planet' &&
                            trackedTarget.zoneIdx === sZoneIdx &&
                            trackedTarget.bodyIdx === bIdx;
                          const isDossier =
                            selectedEntity?.kind === 'planet' &&
                            selectedEntity.zoneIdx === sZoneIdx &&
                            selectedEntity.bodyIdx === bIdx;
                          const isActive =
                            resolvedActivePlanet?.kind === 'planet' &&
                            resolvedActivePlanet.zoneIdx === sZoneIdx &&
                            resolvedActivePlanet.bodyIdx === bIdx;
                          const planetClaim = getPlanetClaimInfo
                            ? getPlanetClaimInfo(b, sZoneIdx, bIdx)
                            : null;
                          const hasAnyMoonClaim =
                            Boolean(getPlanetClaimInfo) &&
                            b.moons.some((_, mi) => Boolean(getPlanetClaimInfo!(b, sZoneIdx, bIdx, mi)));

                          return (
                            <div
                              key={`tree-planet-${sZoneIdx}-${bIdx}`}
                              className="space-y-0.5"
                              onClick={() => {
                                setActiveHierarchyPlanet({
                                  kind: 'planet',
                                  zoneIdx: sZoneIdx,
                                  bodyIdx: bIdx,
                                });
                              }}
                              onContextMenu={(e) => {
                                e.preventDefault();
                                e.stopPropagation();
                                setActiveHierarchyPlanet({
                                  kind: 'planet',
                                  zoneIdx: sZoneIdx,
                                  bodyIdx: bIdx,
                                });
                                setSelectedEntity({
                                  kind: 'planet',
                                  zoneIdx: sZoneIdx,
                                  bodyIdx: bIdx,
                                });
                              }}
                            >
                              <div
                                className={`flex items-center justify-between px-2 py-1 rounded-lg border transition ${
                                  isTracked || isActive
                                    ? 'bg-sky-950/80 border-sky-500 text-sky-200 shadow-sm shadow-sky-950'
                                    : isDossier
                                    ? 'bg-slate-800/90 border-slate-600 text-white'
                                    : 'bg-slate-950/50 hover:bg-slate-900 border-transparent hover:border-slate-800 text-slate-300'
                                }`}
                              >
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setActiveHierarchyPlanet({
                                      kind: 'planet',
                                      zoneIdx: sZoneIdx,
                                      bodyIdx: bIdx,
                                    });
                                    if (e.shiftKey) {
                                      onTrackEntity({
                                        kind: 'planet',
                                        zoneIdx: sZoneIdx,
                                        bodyIdx: bIdx,
                                      });
                                    } else {
                                      onZoomToEntity({
                                        kind: 'planet',
                                        zoneIdx: sZoneIdx,
                                        bodyIdx: bIdx,
                                      });
                                    }
                                  }}
                                  onContextMenu={(e) => {
                                    e.preventDefault();
                                    e.stopPropagation();
                                    setSelectedEntity({
                                      kind: 'planet',
                                      zoneIdx: sZoneIdx,
                                      bodyIdx: bIdx,
                                    });
                                  }}
                                  onDoubleClick={(e) => {
                                    e.stopPropagation();
                                    setSelectedEntity({
                                      kind: 'planet',
                                      zoneIdx: sZoneIdx,
                                      bodyIdx: bIdx,
                                    });
                                  }}
                                  className="flex items-center gap-1.5 truncate flex-1 text-left cursor-pointer mr-1 select-none"
                                  title={`Planet #${bIdx + 1}: ${b.planetClass.replace(/\s*\([^)]*\)/g, '')}\n• Click: Zoom to\n• Shift+Click: Lock Camera & Track Orbit\n• Double-Click / Right-Click: Open Detailed Stats`}
                                >
                                  <span className="text-slate-600 text-[10px]">├─</span>
                                  <span
                                    className="w-2 h-2 rounded-full shrink-0"
                                    style={{
                                      backgroundColor: getPlanetVisualColor(b),
                                    }}
                                  />
                                  <span className="truncate text-[11px]">
                                    #{bIdx + 1} {shortClassLabel(b.planetClass)}
                                  </span>
                                  {b.moons.length > 0 && (
                                    <span className="text-[9px] text-indigo-300 bg-indigo-950/80 px-1 rounded font-mono">
                                      {b.moons.length}☾
                                    </span>
                                  )}
                                  {b.hydrosphere?.biosphere &&
                                    b.hydrosphere.biosphere !== 'none' && (
                                      <span
                                        className="text-[10px]"
                                        title={`Biosphere: ${b.hydrosphere.biosphere} (${b.hydrosphere.solvent || 'water'})`}
                                      >
                                        🌱
                                      </span>
                                    )}
                                </button>
                                <div className="flex items-center gap-1 shrink-0">
                                  <span className="text-[10px] text-slate-400 font-mono">
                                    {b.a.toFixed(2)} AU
                                  </span>
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setSelectedEntity({
                                        kind: 'planet',
                                        zoneIdx: sZoneIdx,
                                        bodyIdx: bIdx,
                                      });
                                    }}
                                    className="p-1 rounded text-slate-500 hover:text-sky-300 hover:bg-slate-800 cursor-pointer"
                                    title="Open Detailed Stats Dossier"
                                  >
                                    <Maximize2 className="w-2.5 h-2.5" />
                                  </button>
                                </div>
                              </div>

                              {/* Orbital Station, Ring Belt & Moons under this planet */}
                              {(Boolean(planetClaim) || hasAnyMoonClaim || b.ringSystem || b.moons.length > 0) && (
                                <div className="ml-4 pl-2 border-l border-slate-800/80 space-y-0.5">
                                  {planetClaim &&
                                    renderStationTreeRow(
                                      b,
                                      sZoneIdx,
                                      bIdx,
                                      null,
                                      undefined,
                                      planetClaim,
                                      `Planet #${bIdx + 1}`
                                    )}
                                  {b.ringSystem && (
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        if (e.shiftKey) {
                                          onTrackEntity({
                                            kind: 'planet',
                                            zoneIdx: sZoneIdx,
                                            bodyIdx: bIdx,
                                          });
                                        } else {
                                          onZoomToEntity({
                                            kind: 'planet',
                                            zoneIdx: sZoneIdx,
                                            bodyIdx: bIdx,
                                          });
                                        }
                                      }}
                                      onContextMenu={(e) => {
                                        e.preventDefault();
                                        e.stopPropagation();
                                        setSelectedEntity({
                                          kind: 'planet',
                                          zoneIdx: sZoneIdx,
                                          bodyIdx: bIdx,
                                        });
                                      }}
                                      onDoubleClick={(e) => {
                                        e.stopPropagation();
                                        setSelectedEntity({
                                          kind: 'planet',
                                          zoneIdx: sZoneIdx,
                                          bodyIdx: bIdx,
                                        });
                                      }}
                                      className="w-full flex items-center justify-between px-1.5 py-0.5 rounded text-[10px] text-amber-300/85 hover:text-amber-200 hover:bg-amber-950/30 transition cursor-pointer select-none"
                                      title={`Planetary Ring Belt: ${b.ringSystem.ringClass}\n• Inner–Outer: ${formatDistanceKm(b.ringSystem.innerRadiusKm)}–${formatDistanceKm(b.ringSystem.outerRadiusKm)}\n• Composition: ${b.ringSystem.compositionLabel}\n• Click: Zoom to\n• Double-Click / Right-Click: Open Stats`}
                                    >
                                      <span className="truncate">
                                        └─ 🪐 {b.ringSystem.ringClass.replace(/\s*\([^)]*\)/g, '')}
                                      </span>
                                      <span className="text-[9px] text-amber-400/80 font-mono shrink-0 ml-1">
                                        {b.ringSystem.innerRadiusKm.toLocaleString()}–
                                        {b.ringSystem.outerRadiusKm.toLocaleString()} km
                                      </span>
                                    </button>
                                  )}
                                  {b.moons.map((m, mIdx) => {
                                    const isMoonTracked =
                                      trackedTarget?.kind === 'moon' &&
                                      trackedTarget.zoneIdx === sZoneIdx &&
                                      trackedTarget.bodyIdx === bIdx &&
                                      trackedTarget.moonIdx === mIdx;
                                    const isMoonActive =
                                      resolvedActivePlanet?.kind === 'moon' &&
                                      resolvedActivePlanet.zoneIdx === sZoneIdx &&
                                      resolvedActivePlanet.bodyIdx === bIdx &&
                                      resolvedActivePlanet.moonIdx === mIdx;
                                    const moonClaim = getPlanetClaimInfo
                                      ? getPlanetClaimInfo(b, sZoneIdx, bIdx, mIdx)
                                      : null;

                                    return (
                                      <div key={`tree-moon-${sZoneIdx}-${bIdx}-${mIdx}`} className="space-y-0.5">
                                      <div
                                        className={`flex items-center justify-between px-1.5 py-0.5 rounded text-[10px] transition cursor-pointer ${
                                          isMoonTracked || isMoonActive
                                            ? 'bg-indigo-950/80 text-indigo-200 border border-indigo-500/70 shadow-sm'
                                            : 'text-slate-400 hover:text-slate-200 hover:bg-slate-900/60 border border-transparent'
                                        }`}
                                        onClick={() => {
                                          setActiveHierarchyPlanet({
                                            kind: 'moon',
                                            zoneIdx: sZoneIdx,
                                            bodyIdx: bIdx,
                                            moonIdx: mIdx,
                                          });
                                        }}
                                        onContextMenu={(e) => {
                                          e.preventDefault();
                                          e.stopPropagation();
                                          setActiveHierarchyPlanet({
                                            kind: 'moon',
                                            zoneIdx: sZoneIdx,
                                            bodyIdx: bIdx,
                                            moonIdx: mIdx,
                                          });
                                          setSelectedEntity({
                                            kind: 'moon',
                                            zoneIdx: sZoneIdx,
                                            bodyIdx: bIdx,
                                            moonIdx: mIdx,
                                          });
                                        }}
                                      >
                                        <button
                                          type="button"
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            setActiveHierarchyPlanet({
                                              kind: 'moon',
                                              zoneIdx: sZoneIdx,
                                              bodyIdx: bIdx,
                                              moonIdx: mIdx,
                                            });
                                            if (e.shiftKey) {
                                              onTrackEntity({
                                                kind: 'moon',
                                                zoneIdx: sZoneIdx,
                                                bodyIdx: bIdx,
                                                moonIdx: mIdx,
                                              });
                                            } else {
                                              onZoomToEntity({
                                                kind: 'moon',
                                                zoneIdx: sZoneIdx,
                                                bodyIdx: bIdx,
                                                moonIdx: mIdx,
                                              });
                                            }
                                          }}
                                          onContextMenu={(e) => {
                                            e.preventDefault();
                                            e.stopPropagation();
                                            setSelectedEntity({
                                              kind: 'moon',
                                              zoneIdx: sZoneIdx,
                                              bodyIdx: bIdx,
                                              moonIdx: mIdx,
                                            });
                                          }}
                                          onDoubleClick={(e) => {
                                            e.stopPropagation();
                                            setSelectedEntity({
                                              kind: 'moon',
                                              zoneIdx: sZoneIdx,
                                              bodyIdx: bIdx,
                                              moonIdx: mIdx,
                                            });
                                          }}
                                          className="flex items-center gap-1 truncate flex-1 text-left cursor-pointer select-none"
                                          title={`Moon: ${m.name} (${m.moonClass})\n• Click: Zoom to\n• Shift+Click: Lock Camera & Track Orbit\n• Double-Click / Right-Click: Open Detailed Stats`}
                                        >
                                          <span className="text-slate-600 text-[9px]">└─</span>
                                          <span className="truncate">
                                            {m.name || `Moon ${mIdx + 1}`}
                                          </span>
                                        </button>
                                        <span className="text-[9px] text-slate-500 font-mono shrink-0 ml-1">
                                          {m.radiusKm.toLocaleString()} km
                                        </span>
                                      </div>
                                      {moonClaim && (
                                        <div className="ml-3 pl-2 border-l border-slate-800/70">
                                          {renderStationTreeRow(
                                            b,
                                            sZoneIdx,
                                            bIdx,
                                            m,
                                            mIdx,
                                            moonClaim,
                                            m.name || `Moon ${mIdx + 1}`
                                          )}
                                        </div>
                                      )}
                                      </div>
                                    );
                                  })}
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}

              {/* Circumbinary / Outer Zones */}
              {res.zones
                .map((z, zIdx) => ({ z, zIdx }))
                .filter(({ z }) => z.title.includes('Circumbinary'))
                .map(({ z, zIdx }) => (
                  <div key={`tree-cb-${zIdx}`} className="space-y-1 pt-1">
                    <div className="px-2 py-1 rounded bg-amber-950/50 border border-amber-800/60 text-amber-200 font-bold text-xs flex items-center justify-between">
                      <span>{z.title.replace(' (P-Type)', '')}</span>
                    </div>
                    <div className="ml-3 pl-2.5 border-l border-amber-900/40 space-y-1">
                      {z.bodies.map((b, bIdx) => {
                        if (b.kind === 'belt') {
                          return (
                            <button
                              key={`tree-cb-belt-${zIdx}-${bIdx}`}
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                if (e.shiftKey) {
                                  onTrackEntity({
                                    kind: 'belt',
                                    zoneIdx: zIdx,
                                    bodyIdx: bIdx,
                                  });
                                } else {
                                  onZoomToEntity({
                                    kind: 'belt',
                                    zoneIdx: zIdx,
                                    bodyIdx: bIdx,
                                  });
                                }
                              }}
                              onContextMenu={(e) => {
                                e.preventDefault();
                                e.stopPropagation();
                                setSelectedEntity({
                                  kind: 'belt',
                                  zoneIdx: zIdx,
                                  bodyIdx: bIdx,
                                });
                              }}
                              onDoubleClick={(e) => {
                                e.stopPropagation();
                                setSelectedEntity({
                                  kind: 'belt',
                                  zoneIdx: zIdx,
                                  bodyIdx: bIdx,
                                });
                              }}
                              className="w-full text-left px-2 py-1 rounded text-[11px] text-amber-300/70 hover:text-amber-200 hover:bg-amber-950/40 flex items-center justify-between cursor-pointer transition select-none"
                              title={`Circumbinary Belt: ${b.role || 'Belt'}\n• Click: Zoom to\n• Shift+Click: Lock Camera & Track\n• Double-Click / Right-Click: Open Detailed Stats`}
                            >
                              <span>{b.role || 'Belt'}</span>
                              <span className="text-[10px]">{b.a.toFixed(2)} AU</span>
                            </button>
                          );
                        }
                        const isTracked =
                          trackedTarget?.kind === 'planet' &&
                          trackedTarget.zoneIdx === zIdx &&
                          trackedTarget.bodyIdx === bIdx;
                        const isCbActive =
                          resolvedActivePlanet?.kind === 'planet' &&
                          resolvedActivePlanet.zoneIdx === zIdx &&
                          resolvedActivePlanet.bodyIdx === bIdx;
                        const cbClaim = getPlanetClaimInfo
                          ? getPlanetClaimInfo(b, zIdx, bIdx)
                          : null;
                        const cbMoonClaims = getPlanetClaimInfo
                          ? b.moons.map((m, mi) => ({
                              m,
                              mi,
                              claim: getPlanetClaimInfo(b, zIdx, bIdx, mi),
                            }))
                          : [];
                        const hasCbNested = Boolean(cbClaim) || cbMoonClaims.some((x) => Boolean(x.claim));

                        return (
                          <div key={`tree-cb-body-${zIdx}-${bIdx}`} className="space-y-0.5">
                          <div
                            className={`flex items-center justify-between px-2 py-1 rounded text-[11px] border transition cursor-pointer ${
                              isTracked || isCbActive
                                ? 'bg-sky-950/80 border-sky-500 text-sky-200 shadow-sm'
                                : 'bg-slate-950/40 hover:bg-slate-900 border-transparent text-slate-300'
                            }`}
                            onClick={() => {
                              setActiveHierarchyPlanet({
                                kind: 'planet',
                                zoneIdx: zIdx,
                                bodyIdx: bIdx,
                              });
                            }}
                            onContextMenu={(e) => {
                              e.preventDefault();
                              e.stopPropagation();
                              setActiveHierarchyPlanet({
                                kind: 'planet',
                                zoneIdx: zIdx,
                                bodyIdx: bIdx,
                              });
                              setSelectedEntity({
                                kind: 'planet',
                                zoneIdx: zIdx,
                                bodyIdx: bIdx,
                              });
                            }}
                          >
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setActiveHierarchyPlanet({
                                  kind: 'planet',
                                  zoneIdx: zIdx,
                                  bodyIdx: bIdx,
                                });
                                if (e.shiftKey) {
                                  onTrackEntity({
                                    kind: 'planet',
                                    zoneIdx: zIdx,
                                    bodyIdx: bIdx,
                                  });
                                } else {
                                  onZoomToEntity({
                                    kind: 'planet',
                                    zoneIdx: zIdx,
                                    bodyIdx: bIdx,
                                  });
                                }
                              }}
                              onContextMenu={(e) => {
                                e.preventDefault();
                                e.stopPropagation();
                                setActiveHierarchyPlanet({
                                  kind: 'planet',
                                  zoneIdx: zIdx,
                                  bodyIdx: bIdx,
                                });
                                setSelectedEntity({
                                  kind: 'planet',
                                  zoneIdx: zIdx,
                                  bodyIdx: bIdx,
                                });
                              }}
                              onDoubleClick={(e) => {
                                e.stopPropagation();
                                setSelectedEntity({
                                  kind: 'planet',
                                  zoneIdx: zIdx,
                                  bodyIdx: bIdx,
                                });
                              }}
                              className="flex items-center gap-1.5 truncate flex-1 text-left cursor-pointer select-none"
                              title={`Circumbinary Planet #${bIdx + 1}: ${b.planetClass.replace(/\s*\([^)]*\)/g, '')}\n• Click: Zoom to\n• Shift+Click: Lock Camera & Track Orbit\n• Double-Click / Right-Click: Open Detailed Stats`}
                            >
                              <span
                                className="w-2 h-2 rounded-full shrink-0"
                                style={{
                                  backgroundColor: getPlanetVisualColor(b),
                                }}
                              />
                              <span className="truncate">
                                #{bIdx + 1} {shortClassLabel(b.planetClass)}
                              </span>
                            </button>
                            <span className="text-[10px] text-slate-400 font-mono ml-1">
                              {b.a.toFixed(2)} AU
                            </span>
                          </div>
                          {hasCbNested && (
                            <div className="ml-3 pl-2 border-l border-amber-900/40 space-y-0.5">
                              {cbClaim &&
                                renderStationTreeRow(
                                  b,
                                  zIdx,
                                  bIdx,
                                  null,
                                  undefined,
                                  cbClaim,
                                  `Planet #${bIdx + 1}`
                                )}
                              {cbMoonClaims
                                .filter((x) => Boolean(x.claim))
                                .map(({ m, mi, claim }) =>
                                  renderStationTreeRow(
                                    b,
                                    zIdx,
                                    bIdx,
                                    m,
                                    mi,
                                    claim!,
                                    m.name || `Moon ${mi + 1}`
                                  )
                                )}
                            </div>
                          )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ))}
            </div>

            {/* Bottom Action Footer: Prominent Planet Data & Planet Surface Buttons */}
            {resolvedActivePlanet && (
              <div className="p-2.5 bg-[#080d1a]/95 border-t border-slate-800/90 shrink-0 space-y-2 select-none shadow-[0_-4px_16px_rgba(0,0,0,0.5)]">
                {/* Active Selection Badge */}
                <div className="flex items-center justify-between px-1 text-[11px]">
                  <div className="flex items-center gap-1.5 truncate">
                    <span
                      className="w-2.5 h-2.5 rounded-full shrink-0 shadow-sm"
                      style={{
                        backgroundColor: getPlanetVisualColor(resolvedActivePlanet.planet),
                      }}
                    />
                    <span className="font-bold text-slate-200 truncate">
                      {resolvedActivePlanet.moon
                        ? resolvedActivePlanet.moon.name
                        : `#${resolvedActivePlanet.bodyIdx + 1} ${shortClassLabel(resolvedActivePlanet.planet.planetClass)}`}
                    </span>
                    {resolvedActivePlanet.planet.hydrosphere?.biosphere &&
                      resolvedActivePlanet.planet.hydrosphere.biosphere !== 'none' && (
                        <span
                          className="text-[10px]"
                          title={`Biosphere: ${resolvedActivePlanet.planet.hydrosphere.biosphere}`}
                        >
                          🌱
                        </span>
                      )}
                  </div>
                  <span className="text-[10px] text-sky-400 font-mono shrink-0 ml-1">
                    {resolvedActivePlanet.planet.a.toFixed(2)} AU
                  </span>
                </div>

                {/* Prominent Action Buttons */}
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      if (
                        resolvedActivePlanet.kind === 'moon' &&
                        resolvedActivePlanet.moonIdx !== undefined
                      ) {
                        setSelectedEntity({
                          kind: 'moon',
                          zoneIdx: resolvedActivePlanet.zoneIdx,
                          bodyIdx: resolvedActivePlanet.bodyIdx,
                          moonIdx: resolvedActivePlanet.moonIdx,
                        });
                      } else {
                        setSelectedEntity({
                          kind: 'planet',
                          zoneIdx: resolvedActivePlanet.zoneIdx,
                          bodyIdx: resolvedActivePlanet.bodyIdx,
                        });
                      }
                    }}
                    className="flex items-center justify-center gap-1.5 py-2 px-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-sky-300 hover:text-white border border-slate-600/80 hover:border-sky-400 font-bold text-xs tracking-wide shadow-md transition cursor-pointer active:scale-95"
                    title="Open Detailed Planetary Telemetry & Data Dossier"
                  >
                    <FileText className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                    <span className="truncate">Planet Data</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      if (onOpenSurfaceGen) {
                        onOpenSurfaceGen({
                          planet: resolvedActivePlanet.planet,
                          moon: resolvedActivePlanet.moon ?? null,
                          zone: resolvedActivePlanet.zone,
                          stars: systemResult.hierarchy.stars,
                        });
                      } else if (
                        resolvedActivePlanet.kind === 'moon' &&
                        resolvedActivePlanet.moonIdx !== undefined
                      ) {
                        setSelectedEntity({
                          kind: 'moon',
                          zoneIdx: resolvedActivePlanet.zoneIdx,
                          bodyIdx: resolvedActivePlanet.bodyIdx,
                          moonIdx: resolvedActivePlanet.moonIdx,
                        });
                      } else {
                        setSelectedEntity({
                          kind: 'planet',
                          zoneIdx: resolvedActivePlanet.zoneIdx,
                          bodyIdx: resolvedActivePlanet.bodyIdx,
                        });
                      }
                    }}
                    className="flex items-center justify-center gap-1.5 py-2 px-2 rounded-lg bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white font-bold text-xs tracking-wide shadow-lg shadow-emerald-950/60 border border-emerald-400/50 hover:border-emerald-300 transition cursor-pointer active:scale-95"
                    title="Open Full 3D Procedural Surface & Biosphere Explorer"
                  >
                    <Globe className="w-3.5 h-3.5 text-emerald-200 shrink-0" />
                    <span className="truncate">Planet Surface</span>
                  </button>
                </div>

                {(() => {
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
                  if (!activeClaim) return null;
                  const activeRepKey =
                    activeMoonIdx !== undefined
                      ? `m_${resolvedActivePlanet.zoneIdx}_${resolvedActivePlanet.bodyIdx}_${activeMoonIdx}`
                      : `p_${resolvedActivePlanet.zoneIdx}_${resolvedActivePlanet.bodyIdx}`;
                  const activeReport = colonyReportMap.get(activeRepKey);
                  const activeStationName =
                    activeReport?.stationName ||
                    `${resolvedActivePlanet.moon ? resolvedActivePlanet.moon.name : `Planet #${resolvedActivePlanet.bodyIdx + 1}`} ${getStationArchetypeLabel(activeClaim.designation)}`;
                  const empColor = activeClaim.empire.color || '#22d3ee';
                  return (
                    <button
                      type="button"
                      onClick={() =>
                        setSelectedEntity({
                          kind: 'station',
                          zoneIdx: resolvedActivePlanet.zoneIdx,
                          bodyIdx: resolvedActivePlanet.bodyIdx,
                          moonIdx: activeMoonIdx,
                        })
                      }
                      className="w-full flex items-center justify-between gap-2 py-1.5 px-2.5 rounded-lg bg-slate-900/90 hover:bg-slate-800 border text-[11px] font-bold transition cursor-pointer active:scale-98"
                      style={{
                        borderColor: `${empColor}75`,
                        color: empColor,
                      }}
                      title={`Open Colony Status for ${activeStationName}`}
                    >
                      <span className="truncate flex items-center gap-1.5">
                        <span>{activeClaim.designation === 'Capital' ? '👑' : '🛰'}</span>
                        <span className="truncate">{activeStationName}</span>
                      </span>
                      <span className="text-[9.5px] text-slate-300 font-mono shrink-0">
                        Colony Status
                      </span>
                    </button>
                  );
                })()}
              </div>
            )}
          </aside>
        )}
      </>
    );
  }
);

SystemHierarchyPanel.displayName = 'SystemHierarchyPanel';
