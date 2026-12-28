/**
 * Depth-sorted SVG Planet and Moon node builders for SystemOrreryView.
 */

import React from 'react';
import type {
  RealisticPlanetBody,
  RealisticStarSystemResult,
} from '../../../core/data/starSystemData';
import type {
  ColonyDesignation,
  ColonyStatusReport,
  SectorEmpire,
} from '../../../core/data/empireData';
import type { RealisticStarNode } from '../../../types/astrophysics';
import { getProceduralPlanetIconDataUrl } from '../ProceduralPlanetPortrait';
import type { PlanetarySurfaceTarget } from '../../surface/PlanetarySurfaceApp';
import { getMoonAngularVelRadPerYr } from '../math/kepler';
import { type SelectedMapEntity, clamp } from '../types';
import type { OrreryProjection } from './orrery2dTypes';
import { buildPlanetRings2D } from './Orrery2DBeltsAndRings';
import {
  ECONOMY_FOCUS_OPTIONS,
  type PlanetSuitabilityResult,
} from '../../../core/economy';
import {
  planetOverlayKey,
  type ColonizationOverlayController,
} from '../ui/useColonizationOverlay';

export interface DepthNode {
  zCam: number;
  key: string;
  node: React.ReactNode;
}

export function buildPlanetDepthNode(params: {
  b: RealisticPlanetBody;
  zIdx: number;
  bIdx: number;
  systemResult: RealisticStarSystemResult;
  zoneStar: RealisticStarNode | undefined;
  pProj: { x: number; y: number; zCam: number; scale: number };
  pRad: number;
  visualPlanetRadAU: number;
  ringOffset: number;
  closestPhysRadEarth: number;
  theta: number;
  orreryTimeYr: number;
  orreryPitch: number;
  orreryPxPerAU: number;
  showLabels: boolean;
  isPlanetSel: boolean;
  trackedTarget: SelectedMapEntity | null;
  selectedEntity: SelectedMapEntity | null;
  claimInfo: {
    empire: SectorEmpire;
    key: string;
    designation: ColonyDesignation;
  } | null;
  getPlanetClaimInfo: (
    b: RealisticPlanetBody,
    zoneIdx: number,
    bIdx: number,
    moonIdx?: number
  ) => {
    empire: SectorEmpire;
    key: string;
    designation: ColonyDesignation;
  } | null;
  colonyReportMap: Map<string, ColonyStatusReport>;
  proj: OrreryProjection;
  handleTrackBody: (entity: SelectedMapEntity) => void;
  handleZoomToEntity: (entity: SelectedMapEntity) => void;
  setSelectedEntity: React.Dispatch<React.SetStateAction<SelectedMapEntity | null>>;
  onOpenSurfaceGen?: (target: PlanetarySurfaceTarget) => void;
  colonizationOverlay?: ColonizationOverlayController;
  suitabilityResult?: PlanetSuitabilityResult | null;
}): DepthNode | null {
  const {
    b,
    zIdx,
    bIdx,
    systemResult,
    zoneStar,
    pProj,
    pRad,
    visualPlanetRadAU,
    ringOffset,
    closestPhysRadEarth,
    theta,
    orreryTimeYr,
    orreryPitch,
    orreryPxPerAU,
    showLabels,
    isPlanetSel,
    trackedTarget,
    selectedEntity,
    claimInfo,
    getPlanetClaimInfo,
    colonyReportMap,
    proj,
    handleTrackBody,
    handleZoomToEntity,
    setSelectedEntity,
    onOpenSurfaceGen,
    colonizationOverlay,
    suitabilityResult = null,
  } = params;

  const maxMoonDistPx =
    b.moons.length > 0
      ? pRad +
        ringOffset +
        Math.max(4, pRad * (0.55 + (b.moons.length - 1) * 0.38)) +
        pRad * 0.35 +
        28
      : pRad + ringOffset + 28;
  if (!proj.isCircleInViewport(pProj.x, pProj.y, maxMoonDistPx, 64)) return null;

  const isPlanetBodyVisible = proj.isCircleInViewport(
    pProj.x,
    pProj.y,
    pRad + ringOffset + 28,
    48
  );
  const planetImgSize = pRad / 0.44;
  const planetIconUrl = isPlanetBodyVisible
    ? getProceduralPlanetIconDataUrl(
        b,
        null,
        zoneStar?.colorHex || '#fff4e6',
        zoneStar?.Teff || 5778,
        0,
        64,
        0,
        0,
        false
      )
    : '';
  const { ringBackNodes, ringFrontNodes } = isPlanetBodyVisible
    ? buildPlanetRings2D({
        b,
        zIdx,
        bIdx,
        pRad,
        px: pProj.x,
        py: pProj.y,
        orreryPitch,
        orreryTimeYr,
      })
    : { ringBackNodes: [], ringFrontNodes: [] };

  const rOrbitPx = b.a * orreryPxPerAU;

  return {
    zCam: pProj.zCam,
    key: `planet-node-${zIdx}-${bIdx}`,
    node: (
      <g key={`planet-fg-${zIdx}-${bIdx}`}>
        {(pRad > 5 || trackedTarget?.kind === 'moon') &&
          b.moons.map((m, mIdx) => {
            const mSpeed = getMoonAngularVelRadPerYr(m, mIdx);
            const mAngle =
              theta + (mIdx * Math.PI * 2) / Math.max(1, b.moons.length) + orreryTimeYr * mSpeed;
            const mDist = pRad + ringOffset + Math.max(4, pRad * (0.55 + mIdx * 0.38));
            const mxPos = pProj.x + mDist * Math.cos(mAngle);
            const rawCosP = Math.cos(orreryPitch);
            const myPos =
              pProj.y +
              mDist * Math.sin(mAngle) * (rawCosP < 0 ? -1 : 1) * Math.max(0.28, Math.abs(rawCosP));
            const relMoonRadius = Math.max(0.00001, m.radiusKm / 6371 / closestPhysRadEarth);
            const moonRadAU = Math.min(0.04, visualPlanetRadAU * 0.35 * Math.sqrt(relMoonRadius));
            const mRad = Math.max(
              0.8,
              Math.min(pRad * 0.3, moonRadAU * orreryPxPerAU * pProj.scale)
            );
            const isMoonInView = proj.isCircleInViewport(mxPos, myPos, mRad + 24, 24);
            const moonIconUrl = isMoonInView
              ? getProceduralPlanetIconDataUrl(
                  b,
                  m,
                  zoneStar?.colorHex || '#fff4e6',
                  zoneStar?.Teff || 5778,
                  mIdx,
                  48,
                  0,
                  0
                )
              : '';
            const moonImgSize = mRad / 0.44;
            const isMoonSel =
              (trackedTarget?.kind === 'moon' &&
                trackedTarget.zoneIdx === zIdx &&
                trackedTarget.bodyIdx === bIdx &&
                trackedTarget.moonIdx === mIdx) ||
              (selectedEntity?.kind === 'moon' &&
                selectedEntity.zoneIdx === zIdx &&
                selectedEntity.bodyIdx === bIdx &&
                selectedEntity.moonIdx === mIdx);
            const moonClaimInfo = getPlanetClaimInfo(b, zIdx, bIdx, mIdx);

            return (
              <g
                key={m.id || mIdx}
                className="cursor-pointer"
                onMouseDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  if (e.shiftKey)
                    handleTrackBody({ kind: 'moon', zoneIdx: zIdx, bodyIdx: bIdx, moonIdx: mIdx });
                  else
                    handleZoomToEntity({ kind: 'moon', zoneIdx: zIdx, bodyIdx: bIdx, moonIdx: mIdx });
                }}
                onContextMenu={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  setSelectedEntity({ kind: 'moon', zoneIdx: zIdx, bodyIdx: bIdx, moonIdx: mIdx });
                }}
                onDoubleClick={(e) => {
                  e.stopPropagation();
                  if (onOpenSurfaceGen) {
                    const mRep = colonyReportMap.get(`m_${zIdx}_${bIdx}_${mIdx}`);
                    onOpenSurfaceGen({
                      planet: b,
                      moon: m,
                      zone: systemResult.zones[zIdx],
                      stars: systemResult.hierarchy.stars,
                      colonyDesignation: moonClaimInfo?.designation,
                      empireColor: moonClaimInfo?.empire.color,
                      colonyPopulation: mRep?.population.total,
                      colonyPhenotypeId: moonClaimInfo?.empire.phenotype?.id,
                      planetaryNebula: systemResult.planetaryNebula ?? null,
                    });
                  } else {
                    setSelectedEntity({ kind: 'moon', zoneIdx: zIdx, bodyIdx: bIdx, moonIdx: mIdx });
                  }
                }}
              >
                <title>{`${m.name} (${m.moonClass})`}</title>
                <ellipse
                  cx={pProj.x}
                  cy={pProj.y}
                  rx={mDist}
                  ry={mDist * Math.max(0.32, Math.cos(orreryPitch * 0.78))}
                  fill="none"
                  stroke={moonClaimInfo ? `${moonClaimInfo.empire.color}88` : 'rgba(100,116,139,0.28)'}
                  strokeWidth={moonClaimInfo ? 1.0 : 0.7}
                  strokeDasharray="2,2"
                />
                {isMoonInView && (
                  <>
                    {moonClaimInfo && (() => {
                      const mStR = mRad + 4.0;
                      const mStAng = orreryTimeYr * 11 + mIdx * 2.1 + bIdx;
                      const mStX = mxPos + Math.cos(mStAng) * mStR;
                      const mStY = myPos + Math.sin(mStAng) * mStR * 0.55;
                      const mCap = moonClaimInfo.designation === 'Capital';
                      const mRep = colonyReportMap.get(`m_${zIdx}_${bIdx}_${mIdx}`);
                      return (
                        <g>
                          <circle
                            cx={mxPos}
                            cy={myPos}
                            r={mRad + 2.8}
                            fill="none"
                            stroke={moonClaimInfo.empire.color}
                            strokeWidth={1.3}
                            strokeDasharray={mCap ? undefined : '2,1.5'}
                            className="pointer-events-none"
                          />
                          <g
                            transform={`translate(${mStX.toFixed(1)}, ${mStY.toFixed(1)})`}
                            className="cursor-pointer"
                            onClick={(e) => {
                              e.stopPropagation();
                              setSelectedEntity({
                                kind: 'station',
                                zoneIdx: zIdx,
                                bodyIdx: bIdx,
                                moonIdx: mIdx,
                              });
                            }}
                          >
                            <title>
                              {mRep
                                ? `${mRep.stationName} (${mRep.designation})`
                                : `${moonClaimInfo.empire.name} Station`}
                            </title>
                            <circle r={4.2} fill="transparent" />
                            <line x1={-2.8} y1={0} x2={2.8} y2={0} stroke="#8db7dc" strokeWidth={0.9} />
                            <circle
                              r={mCap ? 1.9 : 1.5}
                              fill="#0f1013"
                              stroke={moonClaimInfo.empire.color}
                              strokeWidth={0.9}
                            />
                            <circle r={0.65} fill={mCap ? '#e3a849' : '#ecedee'} />
                          </g>
                        </g>
                      );
                    })()}
                    {isMoonSel && (
                      <circle
                        cx={mxPos}
                        cy={myPos}
                        r={mRad + 3.0}
                        fill="none"
                        stroke="#e3a849"
                        strokeWidth={1.6}
                      />
                    )}
                    <g transform={`translate(${mxPos.toFixed(1)}, ${myPos.toFixed(1)})`}>
                      <image
                        href={moonIconUrl}
                        x={-moonImgSize / 2}
                        y={-moonImgSize / 2}
                        width={moonImgSize}
                        height={moonImgSize}
                        preserveAspectRatio="xMidYMid meet"
                      />
                    </g>
                    {showLabels && (
                      <text
                        x={mxPos}
                        y={myPos - mRad - 3}
                        fill="#8db7dc"
                        fontSize={9}
                        fontFamily="monospace"
                        fontWeight="bold"
                        textAnchor="middle"
                      >
                        {m.name || `Moon ${mIdx + 1}`}
                      </text>
                    )}
                  </>
                )}
              </g>
            );
          })}

        {isPlanetBodyVisible && (
          <g
            className="cursor-pointer"
            onMouseDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              if (e.shiftKey) handleTrackBody({ kind: 'planet', zoneIdx: zIdx, bodyIdx: bIdx });
              else handleZoomToEntity({ kind: 'planet', zoneIdx: zIdx, bodyIdx: bIdx });
            }}
            onContextMenu={(e) => {
              e.preventDefault();
              e.stopPropagation();
              setSelectedEntity({ kind: 'planet', zoneIdx: zIdx, bodyIdx: bIdx });
            }}
            onDoubleClick={(e) => {
              e.stopPropagation();
              if (onOpenSurfaceGen) {
                const pRep = colonyReportMap.get(`p_${zIdx}_${bIdx}`);
                onOpenSurfaceGen({
                  planet: b,
                  moon: null,
                  zone: systemResult.zones[zIdx],
                  stars: systemResult.hierarchy.stars,
                  colonyDesignation: claimInfo?.designation,
                  empireColor: claimInfo?.empire.color,
                  colonyPopulation: pRep?.population.total,
                  colonyPhenotypeId: claimInfo?.empire.phenotype?.id,
                  planetaryNebula: systemResult.planetaryNebula ?? null,
                });
              } else {
                setSelectedEntity({ kind: 'planet', zoneIdx: zIdx, bodyIdx: bIdx });
              }
            }}
          >
            <title>{`${claimInfo ? `[${claimInfo.empire.name} — ${claimInfo.designation}] ` : ''}Planet #${bIdx + 1}: ${b.planetClass.replace(/\s*\([^)]*\)/g, '')}`}</title>
            <circle
              cx={pProj.x}
              cy={pProj.y}
              r={Math.max(8, pRad + ringOffset + 3)}
              fill="transparent"
            />
            {isPlanetSel && (
              <circle
                cx={pProj.x}
                cy={pProj.y}
                r={pRad + 3.5}
                fill="none"
                stroke="#e3a849"
                strokeWidth={1.8}
              />
            )}
            {claimInfo && (() => {
              const stRx = pRad + 6;
              const stRy = stRx * 0.48;
              const stAngle = orreryTimeYr * 8 + zIdx * 1.7 + bIdx * 2.3;
              const stX = pProj.x + Math.cos(stAngle) * stRx;
              const stY = pProj.y + Math.sin(stAngle) * stRy;
              const stIsCap = claimInfo.designation === 'Capital';
              const stCol = claimInfo.empire.color;
              const pRep = colonyReportMap.get(`p_${zIdx}_${bIdx}`);
              return (
                <g>
                  <circle
                    cx={pProj.x}
                    cy={pProj.y}
                    r={pRad + 4.5}
                    fill="none"
                    stroke={stCol}
                    strokeWidth={2.0}
                    strokeDasharray={stIsCap ? undefined : '3,2'}
                    opacity={0.9}
                    className="pointer-events-none"
                  />
                  <ellipse
                    cx={pProj.x}
                    cy={pProj.y}
                    rx={stRx}
                    ry={stRy}
                    fill="none"
                    stroke={stCol}
                    strokeWidth={0.7}
                    strokeDasharray="2,2"
                    opacity={0.5}
                    transform={`rotate(-18 ${pProj.x.toFixed(1)} ${pProj.y.toFixed(1)})`}
                    className="pointer-events-none"
                  />
                  <g
                    transform={`translate(${pProj.x.toFixed(1)}, ${pProj.y.toFixed(1)}) rotate(-18) translate(${(stX - pProj.x).toFixed(1)}, ${(stY - pProj.y).toFixed(1)})`}
                    className="cursor-pointer"
                    onClick={(e) => {
                      e.stopPropagation();
                      setSelectedEntity({ kind: 'station', zoneIdx: zIdx, bodyIdx: bIdx });
                    }}
                  >
                    <title>
                      {pRep
                        ? `${pRep.stationName} (${pRep.designation})`
                        : `${claimInfo.empire.name} Station`}
                    </title>
                    <circle r={6.0} fill="transparent" />
                    <line x1={-4.2} y1={0} x2={4.2} y2={0} stroke="#8db7dc" strokeWidth={1.1} />
                    <circle r={stIsCap ? 2.6 : 2.1} fill="#0f1013" stroke={stCol} strokeWidth={1.1} />
                    <circle r={0.9} fill={stIsCap ? '#e3a849' : '#ecedee'} />
                  </g>
                </g>
              );
            })()}
            {ringBackNodes}
            <g transform={`translate(${pProj.x.toFixed(1)}, ${pProj.y.toFixed(1)})`}>
              <image
                href={planetIconUrl}
                x={-planetImgSize / 2}
                y={-planetImgSize / 2}
                width={planetImgSize}
                height={planetImgSize}
                preserveAspectRatio="xMidYMid meet"
              />
            </g>
            {ringFrontNodes}
            {suitabilityResult && (() => {
              const ovKey = planetOverlayKey(zIdx, bIdx);
              const focusMeta = ECONOMY_FOCUS_OPTIONS.find((f) => f.id === suitabilityResult.focus);
              const isPinned = colonizationOverlay?.pinnedKey === ovKey;
              const pillText = colonizationOverlay?.bestFit
                ? `${focusMeta?.icon ?? ''} ${suitabilityResult.isSolarArraySwap ? 'Solar' : focusMeta?.shortLabel ?? ''} · ${suitabilityResult.disqualified ? 'N/A' : suitabilityResult.score}`
                : suitabilityResult.disqualified
                  ? `Hab ${suitabilityResult.habitabilityPct}% | N/A`
                  : `${suitabilityResult.habitabilityPct}% | ${suitabilityResult.prodMult.toFixed(1)}× | ${suitabilityResult.score}`;
              const pillW = Math.max(58, pillText.length * 5.8 + 10);
              const pillY = pProj.y + pRad + 12;
              return (
                <g
                  className="cursor-pointer"
                  onMouseEnter={() => colonizationOverlay?.setHoveredKey(ovKey)}
                  onMouseLeave={() => colonizationOverlay?.setHoveredKey(null)}
                  onClick={(e) => {
                    e.stopPropagation();
                    colonizationOverlay?.setPinnedKey(isPinned ? null : ovKey);
                  }}
                >
                  <circle
                    cx={pProj.x}
                    cy={pProj.y}
                    r={pRad + 6}
                    fill="none"
                    stroke={suitabilityResult.colorHex}
                    strokeWidth={isPinned ? 2.8 : 2.1}
                    strokeDasharray={suitabilityResult.disqualified ? '3,2' : undefined}
                    opacity={suitabilityResult.disqualified ? 0.7 : 0.95}
                  />
                  <rect
                    x={pProj.x - pillW / 2}
                    y={pillY - 9}
                    width={pillW}
                    height={14}
                    rx={7}
                    fill="rgba(10,12,18,0.88)"
                    stroke={isPinned ? '#ffffff' : suitabilityResult.colorHex}
                    strokeWidth={1}
                  />
                  <text
                    x={pProj.x}
                    y={pillY + 1}
                    fill={suitabilityResult.borderHex}
                    fontSize={8.5}
                    fontWeight="bold"
                    fontFamily="monospace"
                    textAnchor="middle"
                  >
                    {pillText}
                  </text>
                </g>
              );
            })()}
            {showLabels && rOrbitPx > 24 && (
              <text
                x={pProj.x}
                y={pProj.y - pRad - 4}
                fill={claimInfo ? claimInfo.empire.color : '#ecedee'}
                fontSize={clamp(8 + pRad * 0.08, 8, 13)}
                fontWeight="bold"
                fontFamily="monospace"
                textAnchor="middle"
              >
                {claimInfo ? (claimInfo.designation === 'Capital' ? '★ ' : '◆ ') : ''}#{bIdx + 1} (
                {b.a.toFixed(2)} AU)
              </text>
            )}
          </g>
        )}
      </g>
    ),
  };
}
