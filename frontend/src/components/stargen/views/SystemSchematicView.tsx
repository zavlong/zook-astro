/**
 * Zook Astro — Logarithmic System Schematic View (Observatory UI)
 */

import React from 'react';
import type { RealisticPlanetBody } from '../../../core/data/starSystemData';
import type {
  ColonyDesignation,
  ColonyStatusReport,
  SectorEmpire,
} from '../../../core/data/empireData';
import {
  useColonyReportMap,
  type ColonyReportJob,
} from '../../../core/api/useColonyStatusReport';
import type { RealisticMoon } from '../../../types/astrophysics';
import {
  type PlanetClaimInfo,
  type SystemSchematicViewProps,
  buildSchematicLayout,
} from './schematicLayout';
import { SchematicStationsBar, type SchematicStationEntry } from './SchematicStationsBar';
import { SchematicBinaryConnectors, SchematicRowLeftNode } from './SchematicLeftColumn';
import { SchematicZoneBodies } from './SchematicZoneBodies';
import { clamp } from '../types';
import { normalizeWheelDeltaY } from '../../../core/rendering/TrackpadOrbitControls';

export type { PlanetClaimInfo, SystemSchematicViewProps };

export const SystemSchematicView: React.FC<SystemSchematicViewProps> = React.memo(
  ({
    systemResult,
    mapZoom = 1,
    setMapZoom,
    selectedEntity = null,
    setSelectedEntity,
    onSelectEntity,
    setMapMode,
    onSetMapMode,
    handleTrackBody,
    onTrackBody,
    getPlanetClaimInfo,
    colonizationOverlay,
  }) => {
    const selectEntity = setSelectedEntity || onSelectEntity || (() => {});
    const changeMapMode = setMapMode || onSetMapMode || (() => {});
    const trackBody = handleTrackBody || onTrackBody || (() => {});
    const containerRef = React.useRef<HTMLDivElement | null>(null);
    const setMapZoomRef = React.useRef(setMapZoom);
    setMapZoomRef.current = setMapZoom;

    React.useEffect(() => {
      const el = containerRef.current;
      if (!el) return;
      const onNativeWheel = (e: WheelEvent) => {
        if (e.shiftKey || !setMapZoomRef.current) return;
        e.preventDefault();
        e.stopPropagation();
        const dy = clamp(normalizeWheelDeltaY(e), -300, 300);
        if (dy === 0) return;
        setMapZoomRef.current((z) => clamp(+(z * Math.exp(-dy * 0.0014)).toFixed(3), 1.0, 2.4));
      };
      el.addEventListener('wheel', onNativeWheel, { passive: false });
      return () => el.removeEventListener('wheel', onNativeWheel);
    }, []);

    const zones = systemResult?.zones || [];

    const colonyJobs = React.useMemo<ColonyReportJob[]>(() => {
      if (!getPlanetClaimInfo) return [];
      const jobs: ColonyReportJob[] = [];
      zones.forEach((z, zIdx) => {
        z.bodies.forEach((b, bIdx) => {
          if (b.kind !== 'planet') return;
          const pClaim = getPlanetClaimInfo(b, zIdx, bIdx);
          const emp = pClaim?.empire as SectorEmpire | undefined;
          if (pClaim && emp?.id && emp?.phenotype && emp?.government) {
            jobs.push({
              id: `p_${zIdx}_${bIdx}`,
              claimInfo: {
                empire: emp,
                key: pClaim.key || `Planet #${bIdx + 1}_${pClaim.designation}`,
                designation: pClaim.designation as ColonyDesignation,
              },
              planet: b,
              moon: null,
              hostName: `Planet #${bIdx + 1}`,
            });
          }
          b.moons?.forEach((m, mIdx) => {
            const mClaim = getPlanetClaimInfo(b, zIdx, bIdx, mIdx);
            const mEmp = mClaim?.empire as SectorEmpire | undefined;
            if (mClaim && mEmp?.id && mEmp?.phenotype && mEmp?.government) {
              const hostName = m.name || `Moon ${mIdx + 1}`;
              jobs.push({
                id: `m_${zIdx}_${bIdx}_${mIdx}`,
                claimInfo: {
                  empire: mEmp,
                  key: mClaim.key || `${hostName}_${mClaim.designation}`,
                  designation: mClaim.designation as ColonyDesignation,
                },
                planet: b,
                moon: m,
                hostName,
              });
            }
          });
        });
      });
      return jobs;
    }, [zones, getPlanetClaimInfo]);
    const colonyReportMap = useColonyReportMap(colonyJobs);

    if (!systemResult?.hierarchy || !systemResult?.zones) return null;

    const layout = buildSchematicLayout(systemResult);
    const {
      h,
      linearRows,
      minAU,
      maxAU,
      topHeaderH,
      bottomAxisH,
      W,
      H,
      treeColW,
      trackX1,
      trackX2,
      mx,
      auTicks,
      rowYInfo,
      starRowMidY,
    } = layout;

    const buildSafeStationReport = (
      claimInfo: PlanetClaimInfo | null,
      _planet: RealisticPlanetBody,
      _moon: RealisticMoon | null,
      _hostName: string,
      repKey?: string
    ): ColonyStatusReport | null => {
      if (!claimInfo || !repKey) return null;
      return colonyReportMap.get(repKey) ?? null;
    };

    const systemStations: SchematicStationEntry[] = [];
    if (getPlanetClaimInfo) {
      zones.forEach((z, zIdx) => {
        z.bodies.forEach((b, bIdx) => {
          if (b.kind !== 'planet') return;
          const pClaim = getPlanetClaimInfo(b, zIdx, bIdx);
          if (pClaim) {
            const rep = buildSafeStationReport(pClaim, b, null, `Planet #${bIdx + 1}`, `p_${zIdx}_${bIdx}`);
            if (rep) {
              systemStations.push({
                zoneIdx: zIdx,
                bodyIdx: bIdx,
                hostLabel: `#${bIdx + 1} ${b.planetClass.replace(/\s*\([^)]*\)/g, '')}`,
                claimInfo: pClaim,
                report: rep,
              });
            }
          }
          b.moons.forEach((m, mIdx) => {
            const mClaim = getPlanetClaimInfo(b, zIdx, bIdx, mIdx);
            if (mClaim) {
              const hostLabel = m.name || `Moon ${mIdx + 1}`;
              const rep = buildSafeStationReport(mClaim, b, m, hostLabel, `m_${zIdx}_${bIdx}_${mIdx}`);
              if (rep) {
                systemStations.push({
                  zoneIdx: zIdx,
                  bodyIdx: bIdx,
                  moonIdx: mIdx,
                  hostLabel,
                  claimInfo: mClaim,
                  report: rep,
                });
              }
            }
          });
        });
      });
    }

    return (
      <div ref={containerRef} className="w-full h-full overflow-auto overscroll-none bg-canvas">
        <SchematicStationsBar
          stations={systemStations}
          selectedEntity={selectedEntity}
          selectEntity={selectEntity}
          changeMapMode={changeMapMode}
          trackBody={trackBody}
        />

        <svg
          viewBox={`0 0 ${W} ${H}`}
          style={{
            width: `${Math.round(100 * mapZoom)}%`,
            minWidth: '1080px',
            height: 'auto',
            display: 'block',
          }}
          xmlns="http://www.w3.org/2000/svg"
        >
          <defs>
            <pattern id="beltPattern" width="6" height="6" patternUnits="userSpaceOnUse">
              <circle cx="1.5" cy="1.5" r="0.9" fill="#94a3b8" fillOpacity="0.45" />
              <circle cx="4.5" cy="4.2" r="0.7" fill="#cbd5e1" fillOpacity="0.35" />
            </pattern>
          </defs>

          <rect x={0} y={0} width={W} height={H} fill="#08090b" />

          <rect
            x={10}
            y={10}
            width={treeColW}
            height={H - 20}
            rx={10}
            fill="#0f1013"
            stroke="#22252d"
            strokeWidth={1.2}
          />
          <text x={26} y={34} fill="#8db7dc" fontSize={11} fontWeight="bold" fontFamily="monospace">
            {h.stars.length === 1 ? 'SYSTEM' : 'HIERARCHY'}
          </text>

          {auTicks.map((tk) => {
            const x = mx(tk);
            return (
              <g key={tk}>
                <line
                  x1={x}
                  y1={topHeaderH - 12}
                  x2={x}
                  y2={H - bottomAxisH + 8}
                  stroke="#181a20"
                  strokeWidth={1}
                />
                <text
                  x={x}
                  y={H - 22}
                  fill="#6c7079"
                  fontSize={10.5}
                  fontFamily="monospace"
                  textAnchor="middle"
                >
                  {tk >= 100 ? `${tk}` : tk} AU
                </text>
              </g>
            );
          })}

          <SchematicBinaryConnectors
            h={h}
            topHeaderH={topHeaderH}
            H={H}
            starRowMidY={starRowMidY}
            selectEntity={selectEntity}
          />

          {linearRows.map((row, rIdx) => {
            const { top: laneTop, mid: midY, height: laneHeight } = rowYInfo[rIdx];
            const leftNode = (
              <SchematicRowLeftNode
                row={row}
                midY={midY}
                selectedEntity={selectedEntity}
                selectEntity={selectEntity}
                changeMapMode={changeMapMode}
                trackBody={trackBody}
              />
            );

            if (row.rowKind === 'star' && (!row.zone || row.zoneIdx === null)) {
              return (
                <g key={`row-${rIdx}`}>
                  {leftNode}
                  <rect
                    x={trackX1 - 8}
                    y={laneTop + 10}
                    width={trackX2 - trackX1 + 16}
                    height={laneHeight - 20}
                    rx={8}
                    fill="#0f1013"
                    stroke="#22252d"
                    strokeDasharray="4,4"
                  />
                  <text
                    x={(trackX1 + trackX2) / 2}
                    y={midY + 4}
                    fill="#6c7079"
                    fontSize={11}
                    fontFamily="monospace"
                    textAnchor="middle"
                  >
                    Cleared (circumbinary)
                  </text>
                </g>
              );
            }

            const z = row.zone!;
            const zIdx = row.zoneIdx!;
            const xIn = mx(z.a_in);
            const xOut = mx(z.a_out);
            const isCircumbinary = row.rowKind === 'circumbinary' || z.title.includes('Circumbinary');
            const hzInAU = 0.85 * Math.sqrt(z.lum);
            const hzOutAU = 1.65 * Math.sqrt(z.lum);
            const nh3InAU = 1.7 * Math.sqrt(z.lum);
            const nh3OutAU = 4.2 * Math.sqrt(z.lum);
            const showHZ = isCircumbinary ? hzInAU >= z.a_in && hzInAU < z.a_out : hzInAU < z.a_out;
            const showAmmoniaHZ = isCircumbinary
              ? nh3OutAU >= z.a_in && nh3InAU < z.a_out
              : nh3InAU < z.a_out;
            const showSnow = isCircumbinary
              ? z.a_snow >= z.a_in && z.a_snow <= z.a_out
              : z.a_snow <= z.a_out;

            const xH1 = mx(Math.max(z.a_in, hzInAU));
            const xH2 = mx(Math.min(z.a_out, hzOutAU));
            const xN1 = mx(Math.max(z.a_in, nh3InAU));
            const xN2 = mx(Math.min(z.a_out, nh3OutAU));
            const xSnow = mx(z.a_snow);

            return (
              <g key={`row-${rIdx}`}>
                {leftNode}
                <rect
                  x={trackX1 - 8}
                  y={laneTop + 6}
                  width={trackX2 - trackX1 + 16}
                  height={laneHeight - 12}
                  rx={8}
                  fill="#0b0c10"
                  stroke={isCircumbinary ? '#e3a84944' : '#1c1e23'}
                  strokeWidth={1.1}
                />
                <text x={trackX1 + 8} y={laneTop + 26} fill="#8db7dc" fontSize={10.5} fontFamily="monospace">
                  {isCircumbinary && (
                    <tspan fill="#e3a849" fontWeight="bold">
                      {z.title} &middot;{' '}
                    </tspan>
                  )}
                  Disk {z.diskMassEarth} M&#8853;
                  {showHZ && xH2 > xH1 ? ` · H2O ${hzInAU.toFixed(2)}–${hzOutAU.toFixed(2)}` : ''}
                  {showAmmoniaHZ && xN2 > xN1 ? ` · NH3 ${nh3InAU.toFixed(2)}–${nh3OutAU.toFixed(2)}` : ''}
                  {showSnow ? ` · Snow ${z.a_snow.toFixed(2)}` : ''} &middot; Stable {z.a_in.toFixed(2)}–{z.a_out.toFixed(2)} AU
                </text>

                {showHZ && xH2 > xH1 && (
                  <g>
                    <rect
                      x={xH1}
                      y={laneTop + 48}
                      width={Math.max(4, xH2 - xH1)}
                      height={laneHeight - 66}
                      fill="rgba(95, 191, 146, 0.12)"
                      stroke="rgba(95, 191, 146, 0.34)"
                      strokeWidth={1}
                      rx={4}
                    />
                    {xH2 - xH1 > 34 && (
                      <text
                        x={(xH1 + xH2) / 2}
                        y={laneTop + 60}
                        fill="#5fbf92"
                        fontSize={9}
                        fontFamily="monospace"
                        textAnchor="middle"
                      >
                        H2O HZ
                      </text>
                    )}
                  </g>
                )}

                {showAmmoniaHZ && xN2 > xN1 && (
                  <g>
                    <rect
                      x={xN1}
                      y={laneTop + 48}
                      width={Math.max(4, xN2 - xN1)}
                      height={laneHeight - 66}
                      fill="rgba(141, 183, 220, 0.12)"
                      stroke="rgba(141, 183, 220, 0.34)"
                      strokeWidth={1}
                      rx={4}
                    />
                    {xN2 - xN1 > 34 && (
                      <text
                        x={(xN1 + xN2) / 2}
                        y={laneTop + 60}
                        fill="#8db7dc"
                        fontSize={9}
                        fontFamily="monospace"
                        textAnchor="middle"
                      >
                        NH3 HZ
                      </text>
                    )}
                  </g>
                )}

                {showSnow && (
                  <line
                    x1={xSnow}
                    y1={laneTop + 48}
                    x2={xSnow}
                    y2={laneTop + laneHeight - 18}
                    stroke="#8db7dc"
                    strokeWidth={1.5}
                    strokeDasharray="5,4"
                  />
                )}

                {xIn > trackX1 + 4 && (
                  <rect x={trackX1} y={midY - 12} width={xIn - trackX1} height={24} fill="rgba(239,91,95,0.08)" />
                )}
                {xOut < trackX2 - 4 && (
                  <rect x={xOut} y={midY - 12} width={trackX2 - xOut} height={24} fill="rgba(239,91,95,0.08)" />
                )}

                <line x1={xIn} y1={midY} x2={xOut} y2={midY} stroke="#2a2d36" strokeWidth={2.5} />

                <circle
                  cx={Math.max(trackX1 + 12, xIn - 12)}
                  cy={midY}
                  r={8}
                  fill={
                    h.stars.find((s) => z.title.includes(`Star ${s.label}`))?.colorHex ||
                    h.stars[0].colorHex
                  }
                  stroke="#ecedee"
                  strokeWidth={1}
                  className="cursor-pointer"
                  onClick={() => selectEntity({ kind: 'star', starIdx: 0 })}
                />

                <SchematicZoneBodies
                  z={z}
                  zIdx={zIdx}
                  midY={midY}
                  minAU={minAU}
                  maxAU={maxAU}
                  mx={mx}
                  stars={h.stars}
                  selectedEntity={selectedEntity}
                  selectEntity={selectEntity}
                  changeMapMode={changeMapMode}
                  trackBody={trackBody}
                  getPlanetClaimInfo={getPlanetClaimInfo}
                  buildSafeStationReport={buildSafeStationReport}
                  colonizationOverlay={colonizationOverlay}
                />
              </g>
            );
          })}
        </svg>
      </div>
    );
  }
);

SystemSchematicView.displayName = 'SystemSchematicView';

export default SystemSchematicView;
