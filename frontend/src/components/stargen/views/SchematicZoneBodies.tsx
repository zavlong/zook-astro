/**
 * SVG planet, belt, moon, and orbital station node renderer for SystemSchematicView.
 */

import React from 'react';
import type {
  RealisticPlanetBody,
  RealisticPlanetaryZone,
} from '../../../core/data/starSystemData';
import type { ColonyStatusReport } from '../../../core/data/empireData';
import type { RealisticMoon, RealisticStarNode } from '../../../types/astrophysics';
import { getProceduralPlanetIconDataUrl } from '../ProceduralPlanetPortrait';
import { type SelectedMapEntity, clamp, log10 } from '../types';
import type { PlanetClaimInfo } from './schematicLayout';
import { ECONOMY_FOCUS_OPTIONS } from '../../../core/economy';
import {
  planetOverlayKey,
  type ColonizationOverlayController,
} from '../ui/useColonizationOverlay';

export const SchematicZoneBodies: React.FC<{
  z: RealisticPlanetaryZone;
  zIdx: number;
  midY: number;
  minAU: number;
  maxAU: number;
  mx: (au: number) => number;
  stars: RealisticStarNode[];
  selectedEntity: SelectedMapEntity | null;
  selectEntity: (entity: SelectedMapEntity | null) => void;
  changeMapMode: (mode: 'schematic' | 'orrery2d' | 'surface') => void;
  trackBody: (entity: SelectedMapEntity) => void;
  getPlanetClaimInfo?: (
    b: RealisticPlanetBody,
    zoneIdx: number,
    bIdx: number,
    moonIdx?: number
  ) => PlanetClaimInfo | null;
  buildSafeStationReport: (
    claimInfo: PlanetClaimInfo | null,
    planet: RealisticPlanetBody,
    moon: RealisticMoon | null,
    hostName: string,
    repKey?: string
  ) => ColonyStatusReport | null;
  colonizationOverlay?: ColonizationOverlayController;
}> = ({
  z,
  zIdx,
  midY,
  minAU,
  maxAU,
  mx,
  stars,
  selectedEntity,
  selectEntity,
  changeMapMode,
  trackBody,
  getPlanetClaimInfo,
  buildSafeStationReport,
  colonizationOverlay,
}) => {
  const zoneStar = stars.find((s) => z.title.includes(`Star ${s.label}`)) || stars[0];

  return (
    <>
      {z.bodies.map((b, bIdx) => {
        const bx = mx(b.a);
        const num = bIdx + 1;
        const labelAbove = bIdx % 2 === 1;

        if (b.kind === 'belt') {
          const b1 = mx(Math.max(minAU, b.a - b.beltWidth));
          const b2 = mx(Math.min(maxAU, b.a + b.beltWidth));
          const isSel =
            selectedEntity?.kind === 'belt' &&
            selectedEntity.zoneIdx === zIdx &&
            selectedEntity.bodyIdx === bIdx;

          return (
            <g
              key={bIdx}
              className="cursor-pointer"
              onClick={() => selectEntity({ kind: 'belt', zoneIdx: zIdx, bodyIdx: bIdx })}
            >
              <rect
                x={b1}
                y={midY - 26}
                width={Math.max(8, b2 - b1)}
                height={52}
                fill="url(#beltPattern)"
                stroke={isSel ? '#e3a849' : '#6c7079'}
                strokeWidth={isSel ? 2 : 1}
                strokeDasharray="3,2"
                rx={5}
              />
              <text
                x={bx}
                y={midY + 38}
                fill="#a3a6ad"
                fontSize={9.5}
                fontFamily="monospace"
                fontWeight="bold"
                textAnchor="middle"
              >
                #{num} ({b.a.toFixed(2)} AU)
              </text>
            </g>
          );
        }

        const rP = clamp(6.5 + (4.2 * Math.log(Math.max(0.4, b.radiusEarth))) / Math.LN2, 6.5, 21);
        const planetIconUrl = getProceduralPlanetIconDataUrl(
          b,
          null,
          zoneStar?.colorHex || '#fff4e6',
          zoneStar?.Teff || 5778,
          0,
          56
        );
        const planetImgSize = b.rings ? rP * 3.85 : rP * 2.75;
        const isPlanetSel =
          selectedEntity?.kind === 'planet' &&
          selectedEntity.zoneIdx === zIdx &&
          selectedEntity.bodyIdx === bIdx;

        const moonDir = labelAbove ? 1 : -1;
        const labelY1 = labelAbove ? midY - rP - 19 : midY + rP + 14;
        const labelY2 = labelAbove ? midY - rP - 7 : midY + rP + 25;
        const claimInfo = getPlanetClaimInfo ? getPlanetClaimInfo(b, zIdx, bIdx) : null;

        return (
          <g key={bIdx}>
            <line
              x1={mx(b.a * (1 - b.e))}
              y1={midY}
              x2={mx(b.a * (1 + b.e))}
              y2={midY}
              stroke="#6c7079"
              strokeWidth={2.5}
            />

            {b.moons.length > 0 && (
              <line
                x1={bx}
                y1={midY + moonDir * rP}
                x2={bx}
                y2={midY + moonDir * (rP + b.moons.length * 15 + 4)}
                stroke="#4b5563"
                strokeWidth={1.2}
                strokeDasharray="2,2"
              />
            )}

            {b.moons.map((m, mIdx) => {
              const my = midY + moonDir * (rP + 13 + mIdx * 15);
              const mRad = clamp(3.4 + 0.9 * log10(Math.max(0.01, m.massLunar * 10)), 3.4, 6.2);
              const moonIconUrl = getProceduralPlanetIconDataUrl(
                b,
                m,
                zoneStar?.colorHex || '#fff4e6',
                zoneStar?.Teff || 5778,
                mIdx,
                36
              );
              const moonImgSize = mRad * 2.75;
              const isMoonSel =
                selectedEntity?.kind === 'moon' &&
                selectedEntity.zoneIdx === zIdx &&
                selectedEntity.bodyIdx === bIdx &&
                selectedEntity.moonIdx === mIdx;
              const moonClaimInfo = getPlanetClaimInfo
                ? getPlanetClaimInfo(b, zIdx, bIdx, mIdx)
                : null;
              const mStX = bx + mRad + 5.5;
              const mStY = my - mRad * 0.4;
              const mCap = moonClaimInfo?.designation === 'Capital';
              const mRep = moonClaimInfo
                ? buildSafeStationReport(
                    moonClaimInfo,
                    b,
                    m,
                    m.name || `Moon ${mIdx + 1}`,
                    `m_${zIdx}_${bIdx}_${mIdx}`
                  )
                : null;
              const mStEnt: SelectedMapEntity = {
                kind: 'station',
                zoneIdx: zIdx,
                bodyIdx: bIdx,
                moonIdx: mIdx,
              };

              return (
                <g
                  key={m.id || mIdx}
                  className="cursor-pointer"
                  onClick={(e) => {
                    e.stopPropagation();
                    if (e.shiftKey) {
                      changeMapMode('orrery2d');
                      trackBody({ kind: 'moon', zoneIdx: zIdx, bodyIdx: bIdx, moonIdx: mIdx });
                    } else {
                      selectEntity({ kind: 'moon', zoneIdx: zIdx, bodyIdx: bIdx, moonIdx: mIdx });
                    }
                  }}
                >
                  <title>
                    {moonClaimInfo ? `[${moonClaimInfo.designation}] ` : ''}
                    {m.name} ({m.moonClass})
                  </title>
                  <circle cx={bx} cy={my} r={mRad + 3} fill="transparent" />
                  {moonClaimInfo && (
                    <g>
                      <circle
                        cx={bx}
                        cy={my}
                        r={mRad + 2.2}
                        fill="none"
                        stroke={moonClaimInfo.empire.color}
                        strokeWidth={1.3}
                        strokeDasharray={mCap ? undefined : '2.5,1.5'}
                        className="pointer-events-none"
                      />
                      <g
                        transform={`translate(${mStX.toFixed(1)}, ${mStY.toFixed(1)})`}
                        className="cursor-pointer"
                        onClick={(e) => {
                          e.stopPropagation();
                          if (e.shiftKey) {
                            changeMapMode('orrery2d');
                            trackBody(mStEnt);
                          } else {
                            selectEntity(mStEnt);
                          }
                        }}
                      >
                        <title>
                          {mRep
                            ? `${mRep.stationName} (${mRep.designation}) • ${moonClaimInfo.empire.name}`
                            : `${moonClaimInfo.empire.name} • ${moonClaimInfo.designation} Station`}
                        </title>
                        <circle r={5.0} fill="transparent" />
                        <line x1={-3} y1={0} x2={3} y2={0} stroke="#8db7dc" strokeWidth={0.9} />
                        <circle
                          r={mCap ? 2.0 : 1.6}
                          fill="#0f1013"
                          stroke={moonClaimInfo.empire.color}
                          strokeWidth={0.9}
                        />
                        <circle r={0.7} fill={mCap ? '#e3a849' : '#ecedee'} />
                      </g>
                    </g>
                  )}
                  {isMoonSel && (
                    <circle
                      cx={bx}
                      cy={my}
                      r={mRad + 2}
                      fill="none"
                      stroke="#ecedee"
                      strokeWidth={1.5}
                    />
                  )}
                  <image
                    href={moonIconUrl}
                    x={bx - moonImgSize / 2}
                    y={my - moonImgSize / 2}
                    width={moonImgSize}
                    height={moonImgSize}
                  />
                </g>
              );
            })}

            <g
              className="cursor-pointer"
              onClick={(e) => {
                if (e.shiftKey) {
                  changeMapMode('orrery2d');
                  trackBody({ kind: 'planet', zoneIdx: zIdx, bodyIdx: bIdx });
                } else {
                  selectEntity({ kind: 'planet', zoneIdx: zIdx, bodyIdx: bIdx });
                }
              }}
            >
              <title>{`${claimInfo ? `[${claimInfo.empire.name} · ${claimInfo.designation}] ` : ''}#${bIdx + 1} ${b.planetClass.replace(/\s*\([^)]*\)/g, '')}`}</title>
              {(isPlanetSel || b.planetClass.includes('Habitable')) && (
                <circle
                  cx={bx}
                  cy={midY}
                  r={rP + 4.5}
                  fill="none"
                  stroke={isPlanetSel ? '#e3a849' : '#5fbf92'}
                  strokeWidth={isPlanetSel ? 2.2 : 1.5}
                  strokeDasharray={isPlanetSel ? undefined : '3,2'}
                />
              )}
              {claimInfo && (() => {
                const stR = rP + 6.5;
                const stX = bx + stR * 0.78;
                const stY = midY - stR * 0.78;
                const stIsCap = claimInfo.designation === 'Capital';
                const stCol = claimInfo.empire.color;
                const pRep = buildSafeStationReport(
                  claimInfo,
                  b,
                  null,
                  `Planet #${bIdx + 1}`,
                  `p_${zIdx}_${bIdx}`
                );
                const pStEnt: SelectedMapEntity = { kind: 'station', zoneIdx: zIdx, bodyIdx: bIdx };
                return (
                  <g>
                    <circle
                      cx={bx}
                      cy={midY}
                      r={rP + (isPlanetSel ? 6.5 : 4.5)}
                      fill="none"
                      stroke={stCol}
                      strokeWidth={2.0}
                      strokeDasharray={stIsCap ? undefined : '4,2'}
                      className="pointer-events-none"
                    />
                    <g
                      transform={`translate(${stX.toFixed(1)}, ${stY.toFixed(1)})`}
                      className="cursor-pointer"
                      onClick={(e) => {
                        e.stopPropagation();
                        if (e.shiftKey) {
                          changeMapMode('orrery2d');
                          trackBody(pStEnt);
                        } else {
                          selectEntity(pStEnt);
                        }
                      }}
                    >
                      <title>
                        {pRep
                          ? `${pRep.stationName} (${pRep.designation}) • ${claimInfo.empire.name}`
                          : `${claimInfo.empire.name} • ${claimInfo.designation} Station`}
                      </title>
                      <circle r={7.0} fill="transparent" />
                      <line x1={-4.6} y1={0} x2={4.6} y2={0} stroke="#8db7dc" strokeWidth={1.2} />
                      <circle r={stIsCap ? 3.0 : 2.4} fill="#0f1013" stroke={stCol} strokeWidth={1.2} />
                      <circle r={1.0} fill={stIsCap ? '#e3a849' : '#ecedee'} />
                    </g>
                  </g>
                );
              })()}
              <image
                href={planetIconUrl}
                x={bx - planetImgSize / 2}
                y={midY - planetImgSize / 2}
                width={planetImgSize}
                height={planetImgSize}
              />
              <text
                x={bx}
                y={labelY1}
                fill={claimInfo ? claimInfo.empire.color : '#ecedee'}
                fontSize={10}
                fontWeight="bold"
                fontFamily="monospace"
                textAnchor="middle"
              >
                {claimInfo ? (claimInfo.designation === 'Capital' ? '★ ' : '◆ ') : ''}#{num}
              </text>
              <text
                x={bx}
                y={labelY2}
                fill="#a3a6ad"
                fontSize={9}
                fontFamily="monospace"
                textAnchor="middle"
              >
                {b.a.toFixed(2)} AU
              </text>
              {colonizationOverlay?.active && (() => {
                const ovKey = planetOverlayKey(zIdx, bIdx);
                const suit = colonizationOverlay.resultsMap.get(ovKey);
                if (!suit) return null;
                const focusMeta = ECONOMY_FOCUS_OPTIONS.find((f) => f.id === suit.focus);
                const isPinned = colonizationOverlay.pinnedKey === ovKey;
                const pillText = colonizationOverlay.bestFit
                  ? `${focusMeta?.icon ?? ''} ${suit.isSolarArraySwap ? 'Solar' : focusMeta?.shortLabel ?? ''} · ${suit.disqualified ? 'N/A' : suit.score}`
                  : suit.disqualified
                    ? `Hab ${suit.habitabilityPct}% | N/A`
                    : `${suit.habitabilityPct}% | ${suit.prodMult.toFixed(1)}× | ${suit.score}`;
                const pillW = Math.max(58, pillText.length * 5.6 + 10);
                const pillY = labelAbove ? labelY1 - 14 : labelY2 + 14;
                return (
                  <g
                    className="cursor-pointer"
                    onMouseEnter={() => colonizationOverlay.setHoveredKey(ovKey)}
                    onMouseLeave={() => colonizationOverlay.setHoveredKey(null)}
                    onClick={(e) => {
                      e.stopPropagation();
                      colonizationOverlay.setPinnedKey(isPinned ? null : ovKey);
                    }}
                  >
                    <circle
                      cx={bx}
                      cy={midY}
                      r={rP + 7.5}
                      fill="none"
                      stroke={suit.colorHex}
                      strokeWidth={isPinned ? 2.8 : 2.1}
                      strokeDasharray={suit.disqualified ? '3,2' : undefined}
                      opacity={suit.disqualified ? 0.72 : 0.95}
                    />
                    <rect
                      x={bx - pillW / 2}
                      y={pillY - 9}
                      width={pillW}
                      height={14}
                      rx={7}
                      fill="rgba(10,12,18,0.88)"
                      stroke={isPinned ? '#ffffff' : suit.colorHex}
                      strokeWidth={1}
                    />
                    <text
                      x={bx}
                      y={pillY + 1}
                      fill={suit.borderHex}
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
            </g>
          </g>
        );
      })}
    </>
  );
};
