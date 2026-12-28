/**
 * Binary links, habitable/snow zones, orbital paths, and depth-node orchestration
 * for SystemOrreryView.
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
import type { computeSystem2DLayout } from '../math/kepler';
import { getZoneBodyAngularVelRadPerYr } from '../math/kepler';
import type { PlanetarySurfaceTarget } from '../../surface/PlanetarySurfaceApp';
import { type SelectedMapEntity, clamp, lerp } from '../types';
import type { OrreryProjection } from './orrery2dTypes';
import { renderBelt2DNode } from './Orrery2DBeltsAndRings';
import { renderLagrangeOverlay2D } from './Orrery2DLagrangeOverlay';
import { type DepthNode, buildPlanetDepthNode } from './Orrery2DPlanetNodes';
import { buildStarDepthNode } from './Orrery2DStarNodes';
import {
  planetOverlayKey,
  type ColonizationOverlayController,
} from '../ui/useColonizationOverlay';

export function Orrery2DZonesOverlay(params: {
  res: RealisticStarSystemResult;
  layout: ReturnType<typeof computeSystem2DLayout>;
  proj: OrreryProjection;
  orreryTimeYr: number;
  orreryPxPerAU: number;
  orreryPitch: number;
  orreryIncScale: number;
  showLabels: boolean;
  showLagrange: boolean;
  navZoneIdx: number;
  navOriginIdx: number;
  navDestIdx: number;
  trackedTarget: SelectedMapEntity | null;
  selectedEntity: SelectedMapEntity | null;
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
  handleTrackBody: (entity: SelectedMapEntity) => void;
  handleZoomToEntity: (entity: SelectedMapEntity) => void;
  setSelectedEntity: React.Dispatch<React.SetStateAction<SelectedMapEntity | null>>;
  onOpenSurfaceGen?: (target: PlanetarySurfaceTarget) => void;
  colonizationOverlay?: ColonizationOverlayController;
}): React.ReactNode {
  const {
    res,
    layout,
    proj,
    orreryTimeYr,
    orreryPxPerAU,
    orreryPitch,
    orreryIncScale,
    showLabels,
    showLagrange,
    navZoneIdx,
    navOriginIdx,
    navDestIdx,
    trackedTarget,
    selectedEntity,
    getPlanetClaimInfo,
    colonyReportMap,
    handleTrackBody,
    handleZoomToEntity,
    setSelectedEntity,
    onOpenSurfaceGen,
    colonizationOverlay,
  } = params;

  const depthNodes: DepthNode[] = [];

  return (
    <>
      {layout.binaryLinks.map((bl) => {
        const bProj = proj.project3D(bl.center.x, bl.center.y, 0);
        const p1Proj = proj.project3D(bl.pos1.x, bl.pos1.y, 0);
        const p2Proj = proj.project3D(bl.pos2.x, bl.pos2.y, 0);
        const r1Px = bl.r1 * orreryPxPerAU;
        const r2Px = bl.r2 * orreryPxPerAU;
        return (
          <g key={`bin-link-${bl.splitIdx}`}>
            {r1Px > 2 && r1Px < 60000 && (
              <path
                d={proj.build3DCirclePath(bl.center.x, bl.center.y, bl.r1, 56)}
                fill="none"
                stroke="rgba(227, 168, 73, 0.28)"
                strokeWidth={1.2}
                strokeDasharray="6,4"
              />
            )}
            {r2Px > 2 && r2Px < 60000 && (
              <path
                d={proj.build3DCirclePath(bl.center.x, bl.center.y, bl.r2, 56)}
                fill="none"
                stroke="rgba(227, 168, 73, 0.28)"
                strokeWidth={1.2}
                strokeDasharray="6,4"
              />
            )}
            <line
              x1={p1Proj.x}
              y1={p1Proj.y}
              x2={p2Proj.x}
              y2={p2Proj.y}
              stroke="rgba(227, 168, 73, 0.35)"
              strokeWidth={1}
              strokeDasharray="3,3"
            />
            <g
              className="cursor-pointer"
              onClick={(e) => {
                e.stopPropagation();
                setSelectedEntity({ kind: 'split', splitIdx: bl.splitIdx });
              }}
            >
              <circle cx={bProj.x} cy={bProj.y} r={4.5} fill="#15161a" stroke="#e3a849" strokeWidth={1.5} />
              <text
                x={bProj.x}
                y={bProj.y - 8}
                fill="#e3a849"
                fontSize={9}
                fontFamily="monospace"
                textAnchor="middle"
              >
                [{bl.split.pair}] {bl.split.a_AU.toFixed(2)} AU
              </text>
            </g>
          </g>
        );
      })}

      {res.zones.map((z, zIdx) => {
        const centerAU = layout.zoneCenters[zIdx] || { x: 0, y: 0 };
        const isCircumbinary = z.title.includes('Circumbinary');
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

        const hzInnerClampAU = Math.max(z.a_in, hzInAU);
        const hzOuterClampAU = Math.min(z.a_out, hzOutAU);
        const rHZInPx = hzInnerClampAU * orreryPxPerAU;
        const rHZOutPx = hzOuterClampAU * orreryPxPerAU;
        const nh3InnerClampAU = Math.max(z.a_in, nh3InAU);
        const nh3OuterClampAU = Math.min(z.a_out, nh3OutAU);
        const rNH3InPx = nh3InnerClampAU * orreryPxPerAU;
        const rNH3OutPx = nh3OuterClampAU * orreryPxPerAU;
        const rSnowPx = z.a_snow * orreryPxPerAU;
        const snowLabelPt = proj.project3D(
          centerAU.x + z.a_snow * 0.707,
          centerAU.y - z.a_snow * 0.707,
          0
        );

        const zoneStar =
          res.hierarchy.stars.find((s) => z.title.includes(`Star ${s.label}`)) ||
          res.hierarchy.stars[0];
        const starBaseRadAU = Math.max(
          0.012,
          Math.min(0.35, 0.035 * Math.sqrt(Math.max(0.08, zoneStar?.radius || 1.0)))
        );
        const innermostBodyPeriAU = z.bodies[0]
          ? z.bodies[0].a * (1 - (z.bodies[0].kind === 'planet' ? z.bodies[0].e : 0))
          : z.a_in;
        const starRadAU = Math.min(starBaseRadAU, Math.max(0.008, innermostBodyPeriAU * 0.42));
        const starProj = proj.project3D(centerAU.x, centerAU.y, 0);
        const starPxRad = Math.max(4.5, starRadAU * orreryPxPerAU * starProj.scale);
        const closestPlanet = z.bodies.find(
          (body): body is RealisticPlanetBody => body.kind === 'planet'
        );
        const closestPhysRadEarth = Math.max(0.05, closestPlanet ? closestPlanet.radiusEarth : 1.0);
        const closestPeriAU = closestPlanet ? closestPlanet.a * (1 - closestPlanet.e) : z.a_in;
        const baselineClosestRadAU = Math.min(0.08, Math.max(0.012, 0.04 * closestPeriAU));

        return (
          <g key={`zone-3d-${zIdx}`}>
            {showHZ &&
              rHZOutPx > rHZInPx &&
              rHZOutPx > 3 &&
              rHZInPx < 60000 &&
              proj.doesRadialBandIntersectViewport(centerAU, hzInnerClampAU, hzOuterClampAU) &&
              (rHZOutPx <= 2800 ? (
                <path
                  d={`${proj.build3DCirclePath(centerAU.x, centerAU.y, hzOuterClampAU, 56, false, true)} ${proj.build3DCirclePath(centerAU.x, centerAU.y, hzInnerClampAU, 56, true, true)}`}
                  fill="rgba(95, 191, 146, 0.14)"
                  fillRule="evenodd"
                  stroke="rgba(95, 191, 146, 0.35)"
                  strokeWidth={0.9}
                />
              ) : (
                <g>
                  <path
                    d={proj.build3DCirclePath(centerAU.x, centerAU.y, hzOuterClampAU, 56)}
                    fill="none"
                    stroke="rgba(95, 191, 146, 0.45)"
                    strokeWidth={1.2}
                    strokeDasharray="6,4"
                  />
                  <path
                    d={proj.build3DCirclePath(centerAU.x, centerAU.y, hzInnerClampAU, 56)}
                    fill="none"
                    stroke="rgba(95, 191, 146, 0.45)"
                    strokeWidth={1.2}
                    strokeDasharray="6,4"
                  />
                </g>
              ))}

            {showAmmoniaHZ &&
              rNH3OutPx > rNH3InPx &&
              rNH3OutPx > 3 &&
              rNH3InPx < 60000 &&
              proj.doesRadialBandIntersectViewport(centerAU, nh3InnerClampAU, nh3OuterClampAU) &&
              (rNH3OutPx <= 2800 ? (
                <path
                  d={`${proj.build3DCirclePath(centerAU.x, centerAU.y, nh3OuterClampAU, 56, false, true)} ${proj.build3DCirclePath(centerAU.x, centerAU.y, nh3InnerClampAU, 56, true, true)}`}
                  fill="rgba(141, 183, 220, 0.13)"
                  fillRule="evenodd"
                  stroke="rgba(141, 183, 220, 0.36)"
                  strokeWidth={0.9}
                />
              ) : (
                <g>
                  <path
                    d={proj.build3DCirclePath(centerAU.x, centerAU.y, nh3OuterClampAU, 56)}
                    fill="none"
                    stroke="rgba(141, 183, 220, 0.45)"
                    strokeWidth={1.2}
                    strokeDasharray="6,4"
                  />
                  <path
                    d={proj.build3DCirclePath(centerAU.x, centerAU.y, nh3InnerClampAU, 56)}
                    fill="none"
                    stroke="rgba(141, 183, 220, 0.45)"
                    strokeWidth={1.2}
                    strokeDasharray="6,4"
                  />
                </g>
              ))}

            {showSnow &&
              rSnowPx > 4 &&
              rSnowPx < 60000 &&
              proj.doesRadialBandIntersectViewport(centerAU, z.a_snow, z.a_snow) && (
                <g>
                  <path
                    d={proj.build3DCirclePath(centerAU.x, centerAU.y, z.a_snow, 56)}
                    fill="none"
                    stroke="rgba(141, 183, 220, 0.55)"
                    strokeWidth={1.2}
                    strokeDasharray="5,5"
                  />
                  {showLabels &&
                    rSnowPx > 28 &&
                    rSnowPx < 2000 &&
                    proj.isCircleInViewport(snowLabelPt.x, snowLabelPt.y, 48, 24) && (
                      <text
                        x={snowLabelPt.x + 4}
                        y={snowLabelPt.y - 4}
                        fill="#8db7dc"
                        fontSize={8.5}
                        fontFamily="monospace"
                      >
                        Snow {z.a_snow.toFixed(2)} AU
                      </text>
                    )}
                </g>
              )}

            {z.bodies.map((b, bIdx) => {
              const rOrbitPx = b.a * orreryPxPerAU;
              if (rOrbitPx < 1.2) return null;
              const theta =
                -Math.PI / 3 +
                bIdx * 2.39996 +
                zIdx * 0.85 +
                orreryTimeYr * getZoneBodyAngularVelRadPerYr(b, z.mass);

              if (b.kind === 'belt') {
                return renderBelt2DNode({
                  b,
                  z,
                  zIdx,
                  bIdx,
                  centerAU,
                  theta,
                  orreryTimeYr,
                  orreryPxPerAU,
                  orreryIncScale,
                  showLabels,
                  proj,
                  handleTrackBody,
                  handleZoomToEntity,
                  setSelectedEntity,
                });
              }

              const rawIncDeg = b.incDeg ?? clamp(1.2 + b.e * 8, 0.5, 12);
              const incRad = (clamp(rawIncDeg * orreryIncScale, 0, 75) * Math.PI) / 180;
              const omegaNode = ((b.omegaNodeDeg ?? bIdx * 15) * Math.PI) / 180;
              const argPeri = ((b.argPeriDeg ?? 0) * Math.PI) / 180;
              const orbitPath3D =
                rOrbitPx <= 120000
                  ? proj.buildKepler3DPath(centerAU, b.a, b.e, incRad, omegaNode, argPeri, 64)
                  : '';
              const pos3 = proj.evalKepler3D(centerAU, b.a, b.e, incRad, omegaNode, argPeri, theta);
              const pProj = proj.project3D(pos3.wx, pos3.wy, pos3.wz);

              const deltaInnerAU =
                bIdx === 0
                  ? Math.max(0.003, b.a * (1 - b.e) - starRadAU)
                  : Math.max(
                      0.003,
                      b.a * (1 - b.e) -
                        z.bodies[bIdx - 1].a *
                          (1 +
                            (z.bodies[bIdx - 1].kind === 'planet'
                              ? (z.bodies[bIdx - 1] as RealisticPlanetBody).e
                              : 0))
                    );
              const deltaOuterAU =
                bIdx === z.bodies.length - 1
                  ? Math.max(0.008, b.a * 0.32)
                  : Math.max(
                      0.003,
                      z.bodies[bIdx + 1].a *
                        (1 -
                          (z.bodies[bIdx + 1].kind === 'planet'
                            ? (z.bodies[bIdx + 1] as RealisticPlanetBody).e
                            : 0)) -
                        b.a * (1 + b.e)
                    );
              const laneClearanceAU = Math.min(deltaInnerAU, deltaOuterAU);
              const maxOrbitClearanceAU = 0.36 * laneClearanceAU;
              const viewSpanAU = proj.viewW / Math.max(1e-4, orreryPxPerAU);
              const soloThresholdAU = laneClearanceAU * 1.8;
              const soloRatio = clamp(
                (soloThresholdAU - viewSpanAU) / Math.max(0.001, soloThresholdAU * 0.5),
                0,
                1
              );
              const rawPlanetRadAU =
                baselineClosestRadAU *
                Math.sqrt(Math.max(0.0001, b.radiusEarth / closestPhysRadEarth));
              const effectiveMaxRadAU = lerp(
                Math.min(maxOrbitClearanceAU, starRadAU * 0.88),
                0.5,
                soloRatio
              );
              const visualPlanetRadAU = Math.min(effectiveMaxRadAU, rawPlanetRadAU);
              const maxStarCapPx = lerp(starPxRad * 0.88, 130, soloRatio);
              let pRad = Math.min(
                effectiveMaxRadAU * orreryPxPerAU * pProj.scale,
                Math.min(maxStarCapPx, visualPlanetRadAU * orreryPxPerAU * pProj.scale)
              );
              pRad = Math.min(
                130,
                Math.max(Math.min(2.0, maxOrbitClearanceAU * orreryPxPerAU * pProj.scale), pRad)
              );

              const isPlanetSel =
                (trackedTarget?.kind === 'planet' &&
                  trackedTarget.zoneIdx === zIdx &&
                  trackedTarget.bodyIdx === bIdx) ||
                (selectedEntity?.kind === 'planet' &&
                  selectedEntity.zoneIdx === zIdx &&
                  selectedEntity.bodyIdx === bIdx);
              const claimInfo = getPlanetClaimInfo(b, zIdx, bIdx);
              const ringOffset = b.ringSystem
                ? pRad * (Math.min(2.3, b.ringSystem.outerRadiusRp) - 1.0)
                : 0;

              const dn = buildPlanetDepthNode({
                b,
                zIdx,
                bIdx,
                systemResult: res,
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
                suitabilityResult: colonizationOverlay?.active
                  ? colonizationOverlay.resultsMap.get(planetOverlayKey(zIdx, bIdx)) ?? null
                  : null,
              });
              if (dn) depthNodes.push(dn);

              if (!orbitPath3D) return null;
              const isNavOrigin = showLagrange && zIdx === navZoneIdx && bIdx === navOriginIdx;
              const isNavDest =
                showLagrange &&
                zIdx === navZoneIdx &&
                bIdx === navDestIdx &&
                navDestIdx !== navOriginIdx;

              return (
                <g key={`orbit-bg-${zIdx}-${bIdx}`}>
                  <path
                    d={orbitPath3D}
                    fill="none"
                    stroke={
                      isPlanetSel || isNavOrigin
                        ? '#e3a849'
                        : isNavDest
                          ? 'rgba(141, 183, 220, 0.85)'
                          : claimInfo
                            ? `${claimInfo.empire.color}90`
                            : isCircumbinary
                              ? 'rgba(227, 168, 73, 0.32)'
                              : 'rgba(82, 85, 92, 0.65)'
                    }
                    strokeWidth={
                      isPlanetSel || isNavOrigin ? 1.8 : isNavDest ? 1.5 : claimInfo ? 1.4 : 1.15
                    }
                  />
                  {isNavOrigin &&
                    rOrbitPx > 24 &&
                    renderLagrangeOverlay2D({
                      b,
                      z,
                      bIdx,
                      navDestIdx,
                      zoneStar,
                      centerAU,
                      pos3,
                      pProj,
                      starProj,
                      pRad,
                      visualPlanetRadAU,
                      orreryPxPerAU,
                      incRad,
                      omegaNode,
                      argPeri,
                      theta,
                      proj,
                    })}
                </g>
              );
            })}
          </g>
        );
      })}

      {(() => {
        res.hierarchy.stars.forEach((st, sIdx) => {
          const dn = buildStarDepthNode({
            st,
            sIdx,
            res,
            starPosAU: layout.starPos[st.label] || { x: 0, y: 0 },
            orreryPxPerAU,
            orreryTimeYr,
            showLabels,
            proj,
            handleTrackBody,
            handleZoomToEntity,
            setSelectedEntity,
          });
          if (dn) depthNodes.push(dn);
        });
        depthNodes.sort((a, b) => b.zCam - a.zCam);
        return depthNodes.map((d) => d.node);
      })()}
    </>
  );
}
