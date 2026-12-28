/**
 * Zook Astro — 2D/2.5D Interactive Proportional SVG Orrery View (Observatory UI)
 */

import React from 'react';
import { computeSystem2DLayout } from '../math/kepler';
import {
  SystemHierarchyPanel,
  type ResolvedActivePlanet,
} from '../ui/SystemHierarchyPanel';
import { type Vec2AU, clamp } from '../types';
import {
  type SystemBriefingStats,
  type SystemOrreryViewProps,
  createOrreryProjection,
} from './orrery2dTypes';
import { Orrery2DCameraBar } from './Orrery2DCameraBar';
import { Orrery2DBriefingCard } from './Orrery2DBriefingCard';
import { Orrery2DFlightPlanner } from './Orrery2DFlightPlanner';
import { Orrery2DZonesOverlay } from './Orrery2DZonesOverlay';
import { useOrrery2DState } from './useOrrery2DState';

export type { ResolvedActivePlanet, SystemBriefingStats, SystemOrreryViewProps };

export const SystemOrreryView: React.FC<SystemOrreryViewProps> = React.memo((props) => {
  const {
    orreryTimeYr,
    orreryPlaying,
    setOrreryPlaying,
    orreryPxPerAU,
    setOrreryPxPerAU,
    orreryCamAU,
    setOrreryCamAU,
    orreryYaw,
    setOrreryYaw,
    orreryPitch,
    setOrreryPitch,
    setOrreryContainer,
    selectedEntity,
    setSelectedEntity,
    trackedTarget,
    setTrackedTarget,
    showUI = true,
    onOpenSurfaceGen,
  } = props;

  const s = useOrrery2DState(props);
  if (!s.res) return null;
  const res = s.res;

  const layout = computeSystem2DLayout(res, orreryTimeYr);
  const proj = createOrreryProjection(
    orreryCamAU,
    orreryPxPerAU,
    orreryYaw,
    orreryPitch,
    1040,
    680
  );

  const focusCameraOn = (centerAU: Vec2AU, targetOuterAU: number) => {
    setOrreryCamAU({ x: centerAU.x, y: centerAU.y, z: 0 });
    setOrreryPxPerAU(clamp(260 / Math.max(0.05, targetOuterAU), 0.15, 60000));
  };

  return (
    <div
      ref={setOrreryContainer}
      style={{ overscrollBehavior: 'contain' }}
      className="relative w-full h-full overflow-hidden bg-canvas touch-none"
    >
      {showUI && s.systemBriefingStats && (
        <Orrery2DBriefingCard
          stats={s.systemBriefingStats}
          show={s.showEnteringOverlay}
          isFading={s.isEnteringFading}
          onDismiss={() => s.setShowEnteringOverlay(false)}
          onMouseEnter={() => {
            if (s.enteringTimerRef.current) clearTimeout(s.enteringTimerRef.current);
            if (s.enteringFadeTimerRef.current) clearTimeout(s.enteringFadeTimerRef.current);
            s.setIsEnteringFading(false);
          }}
          onMouseLeave={() => {
            s.enteringTimerRef.current = setTimeout(() => {
              s.setIsEnteringFading(true);
              s.enteringFadeTimerRef.current = setTimeout(() => {
                s.setShowEnteringOverlay(false);
              }, 800);
            }, 400);
          }}
        />
      )}

      <SystemHierarchyPanel
        systemResult={res}
        showQuickJump={s.showQuickJump}
        setShowQuickJump={s.setShowQuickJump}
        showUI={showUI}
        selectedEntity={selectedEntity}
        setSelectedEntity={setSelectedEntity}
        trackedTarget={trackedTarget}
        setTrackedTarget={setTrackedTarget}
        setActiveHierarchyPlanet={s.setActiveHierarchyPlanet}
        resolvedActivePlanet={s.resolvedActivePlanet}
        onZoomToEntity={s.handleZoomToEntity}
        onTrackEntity={s.handleTrackBody}
        onResetView={() => s.fitOrreryToFullSystem(res)}
        onOpenSurfaceGen={onOpenSurfaceGen}
        getPlanetClaimInfo={s.getPlanetClaimInfo}
      />

      {showUI && (
        <Orrery2DFlightPlanner
          res={res}
          open={s.showLagrange}
          onOpenChange={s.setShowLagrange}
          navZoneIdx={s.navZoneIdx}
          setNavZoneIdx={s.setNavZoneIdx}
          navOriginIdx={s.navOriginIdx}
          setNavOriginIdx={s.setNavOriginIdx}
          navDestIdx={s.navDestIdx}
          setNavDestIdx={s.setNavDestIdx}
          handleZoomToEntity={s.handleZoomToEntity}
        />
      )}

      {showUI && (
        <Orrery2DCameraBar
          res={res}
          layout={layout}
          showQuickJump={s.showQuickJump}
          orreryPlaying={orreryPlaying}
          setOrreryPlaying={setOrreryPlaying}
          orrerySpeed={s.orrerySpeed}
          setOrrerySpeed={s.setOrrerySpeed}
          orreryDragMode={s.orreryDragMode}
          setOrreryDragMode={s.setOrreryDragMode}
          orreryYaw={orreryYaw}
          setOrreryYaw={setOrreryYaw}
          orreryPitch={orreryPitch}
          setOrreryPitch={setOrreryPitch}
          orreryIncScale={s.orreryIncScale}
          setOrreryIncScale={s.setOrreryIncScale}
          orreryPxPerAU={orreryPxPerAU}
          setOrreryPxPerAU={setOrreryPxPerAU}
          showLabels={s.showLabels}
          setShowLabels={s.setShowLabels}
          showLagrange={s.showLagrange}
          setShowLagrange={s.setShowLagrange}
          trackedTarget={trackedTarget}
          setTrackedTarget={setTrackedTarget}
          fitOrreryToFullSystem={s.fitOrreryToFullSystem}
          focusCameraOn={focusCameraOn}
        />
      )}

      <svg
        ref={s.orrerySvgRef}
        viewBox={`0 0 ${proj.viewW} ${proj.viewH}`}
        preserveAspectRatio="xMidYMid slice"
        className={`w-full h-full block select-none ${
          s.isDraggingOrrery ? 'cursor-grabbing' : 'cursor-grab'
        }`}
        onContextMenu={(e) => e.preventDefault()}
        onMouseDown={(e) => {
          if (e.button !== 0 && e.button !== 2) return;
          const action: 'rotate' | 'pan' =
            e.button === 2 || e.shiftKey
              ? s.orreryDragMode === 'rotate'
                ? 'pan'
                : 'rotate'
              : s.orreryDragMode;
          s.setIsDraggingOrrery(true);
          s.dragStartRef.current = {
            clientX: e.clientX,
            clientY: e.clientY,
            camX: orreryCamAU.x,
            camY: orreryCamAU.y,
            camZ: orreryCamAU.z ?? 0,
            yaw: orreryYaw,
            pitch: orreryPitch,
            action,
          };
        }}
        onMouseMove={(e) => {
          if (!s.isDraggingOrrery || !s.dragStartRef.current || !s.orrerySvgRef.current) return;
          const rect = s.orrerySvgRef.current.getBoundingClientRect();
          const dxPx = e.clientX - s.dragStartRef.current.clientX;
          const dyPx = e.clientY - s.dragStartRef.current.clientY;
          if (s.dragStartRef.current.action === 'rotate') {
            setOrreryYaw(s.dragStartRef.current.yaw + dxPx * 0.0085);
            setOrreryPitch(s.dragStartRef.current.pitch - dyPx * 0.0075);
          } else {
            setTrackedTarget(null);
            const dxSvg = (dxPx / Math.max(1, rect.width)) * proj.viewW;
            const dySvg = (dyPx / Math.max(1, rect.height)) * proj.viewH;
            const rawCosP = Math.cos(orreryPitch);
            const safeCosP = (rawCosP < 0 ? -1 : 1) * Math.max(0.22, Math.abs(rawCosP));
            const dCamX = -dxSvg / orreryPxPerAU;
            const dCamY = -dySvg / (orreryPxPerAU * safeCosP);
            const cY = Math.cos(orreryYaw);
            const sY = Math.sin(orreryYaw);
            setOrreryCamAU({
              x: s.dragStartRef.current.camX + dCamX * cY + dCamY * sY,
              y: s.dragStartRef.current.camY - dCamX * sY + dCamY * cY,
              z: s.dragStartRef.current.camZ,
            });
          }
        }}
        onMouseUp={() => {
          s.setIsDraggingOrrery(false);
          s.dragStartRef.current = null;
        }}
        onMouseLeave={() => {
          s.setIsDraggingOrrery(false);
          s.dragStartRef.current = null;
        }}
        xmlns="http://www.w3.org/2000/svg"
      >
        <rect x={0} y={0} width={proj.viewW} height={proj.viewH} fill="#08090b" />

        <Orrery2DZonesOverlay
          res={res}
          layout={layout}
          proj={proj}
          orreryTimeYr={orreryTimeYr}
          orreryPxPerAU={orreryPxPerAU}
          orreryPitch={orreryPitch}
          orreryIncScale={s.orreryIncScale}
          showLabels={s.showLabels}
          showLagrange={s.showLagrange}
          navZoneIdx={s.navZoneIdx}
          navOriginIdx={s.navOriginIdx}
          navDestIdx={s.navDestIdx}
          trackedTarget={trackedTarget}
          selectedEntity={selectedEntity}
          getPlanetClaimInfo={s.getPlanetClaimInfo}
          colonyReportMap={s.colonyReportMap}
          handleTrackBody={s.handleTrackBody}
          handleZoomToEntity={s.handleZoomToEntity}
          setSelectedEntity={setSelectedEntity}
          onOpenSurfaceGen={onOpenSurfaceGen}
          colonizationOverlay={props.colonizationOverlay}
        />

        {showUI && (
          <g transform={`translate(20, ${proj.viewH - 96})`}>
            <rect
              x={-8}
              y={-18}
              width={Math.max(150, proj.barPx + 24)}
              height={34}
              rx={6}
              fill="rgba(15, 16, 19, 0.85)"
              stroke="rgba(255, 255, 255, 0.12)"
            />
            <line x1={4} y1={6} x2={4 + proj.barPx} y2={6} stroke="#8db7dc" strokeWidth={2} />
            <line x1={4} y1={1} x2={4} y2={11} stroke="#8db7dc" strokeWidth={1.5} />
            <line
              x1={4 + proj.barPx}
              y1={1}
              x2={4 + proj.barPx}
              y2={11}
              stroke="#8db7dc"
              strokeWidth={1.5}
            />
            <text
              x={4 + proj.barPx / 2}
              y={-3}
              fill="#ecedee"
              fontSize={10}
              fontWeight="bold"
              fontFamily="monospace"
              textAnchor="middle"
            >
              {proj.barAU >= 1 ? `${proj.barAU} AU` : `${proj.barAU.toPrecision(1)} AU`}
            </text>
          </g>
        )}
      </svg>
    </div>
  );
});

SystemOrreryView.displayName = 'SystemOrreryView';
