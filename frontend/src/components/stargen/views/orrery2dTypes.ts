/**
 * Types, 3D-to-2D perspective projection, viewport culling, and Keplerian orbit
 * path builders for SystemOrreryView.
 */

import type React from 'react';
import type {
  CustomStellarConfig,
  RealisticPlanetBody,
  RealisticStarSystemResult,
  StarGenParams,
} from '../../../core/data/starSystemData';
import type { ColonyDesignation, SectorEmpire } from '../../../core/data/empireData';
import type { RealisticStarNode } from '../../../types/astrophysics';
import type { PlanetarySurfaceTarget } from '../../surface/PlanetarySurfaceApp';
import { type SelectedMapEntity, type Vec2AU, clamp, log10 } from '../types';
import type { ResolvedActivePlanet } from '../ui/SystemHierarchyPanel';
import type { ColonizationOverlayController } from '../ui/useColonizationOverlay';

export interface SystemBriefingStats {
  sysName: string;
  archName: string;
  primaryStar?: RealisticStarNode;
  companionStars: RealisticStarNode[];
  isMultiple: boolean;
  totalLuminosity: number;
  planetCount: number;
  beltCount: number;
  biosphereText: string;
}

export interface SystemOrreryViewProps {
  systemResult?: RealisticStarSystemResult | null;
  res?: RealisticStarSystemResult | null;
  initialParams?: StarGenParams | null;
  orreryTimeYr: number;
  setOrreryTimeYr?: React.Dispatch<React.SetStateAction<number>>;
  orreryPlaying: boolean;
  setOrreryPlaying: React.Dispatch<React.SetStateAction<boolean>>;
  orrerySpeed?: number;
  setOrrerySpeed?: React.Dispatch<React.SetStateAction<number>>;
  orrerySpeedYrPerSec?: number;
  setOrrerySpeedYrPerSec?: React.Dispatch<React.SetStateAction<number>>;
  orreryPxPerAU: number;
  setOrreryPxPerAU: React.Dispatch<React.SetStateAction<number>>;
  orreryCamAU: Vec2AU;
  setOrreryCamAU: React.Dispatch<React.SetStateAction<Vec2AU>>;
  orreryYaw: number;
  setOrreryYaw: React.Dispatch<React.SetStateAction<number>>;
  orreryPitch: number;
  setOrreryPitch: React.Dispatch<React.SetStateAction<number>>;
  orreryDragMode?: 'rotate' | 'pan';
  setOrreryDragMode?: React.Dispatch<React.SetStateAction<'rotate' | 'pan'>>;
  isDraggingOrrery?: boolean;
  setIsDraggingOrrery?: React.Dispatch<React.SetStateAction<boolean>>;
  orreryDragRef?: React.MutableRefObject<unknown>;
  dragStartRef?: React.MutableRefObject<{
    clientX: number;
    clientY: number;
    camX: number;
    camY: number;
    camZ: number;
    yaw: number;
    pitch: number;
    action: 'rotate' | 'pan';
  } | null>;
  orrerySvgRef?: React.MutableRefObject<SVGSVGElement | null>;
  setOrreryContainer?: ((node: HTMLDivElement | null) => void) | React.Ref<HTMLDivElement>;
  orreryIncScale?: number;
  setOrreryIncScale?: React.Dispatch<React.SetStateAction<number>>;
  hoveredOrreryItem?: unknown;
  setHoveredOrreryItem?: React.Dispatch<React.SetStateAction<unknown>>;
  selectedEntity: SelectedMapEntity | null;
  setSelectedEntity: React.Dispatch<React.SetStateAction<SelectedMapEntity | null>>;
  trackedTarget: SelectedMapEntity | null;
  setTrackedTarget: React.Dispatch<React.SetStateAction<SelectedMapEntity | null>>;
  handleTrackBody?: (entity: SelectedMapEntity) => void;
  handleZoomToEntity?: (entity: SelectedMapEntity) => void;
  fitOrreryToFullSystem?: (res: RealisticStarSystemResult) => void;
  fitOrreryToHabitableZone?: (zoneIdx?: number) => void;
  fitOrreryToSplit?: (splitIdx: number) => void;
  showLagrange?: boolean;
  setShowLagrange?: React.Dispatch<React.SetStateAction<boolean>>;
  showLagrangePoints?: boolean;
  setShowLagrangePoints?: React.Dispatch<React.SetStateAction<boolean>>;
  lagrangeSourceFilter?: string;
  setLagrangeSourceFilter?: React.Dispatch<React.SetStateAction<string>>;
  selectedLagrangeId?: string | null;
  setSelectedLagrangeId?: React.Dispatch<React.SetStateAction<string | null>>;
  hoveredLagrangePoint?: unknown;
  setHoveredLagrangePoint?: React.Dispatch<React.SetStateAction<unknown>>;
  showHillSpheres?: boolean;
  setShowHillSpheres?: React.Dispatch<React.SetStateAction<boolean>>;
  showRocheLimits?: boolean;
  setShowRocheLimits?: React.Dispatch<React.SetStateAction<boolean>>;
  showFrostLines?: boolean;
  setShowFrostLines?: React.Dispatch<React.SetStateAction<boolean>>;
  showHabitableZones?: boolean;
  setShowHabitableZones?: React.Dispatch<React.SetStateAction<boolean>>;
  showQuickJump?: boolean;
  setShowQuickJump?: React.Dispatch<React.SetStateAction<boolean>>;
  showQuickJumpPanel?: boolean;
  setShowQuickJumpPanel?: React.Dispatch<React.SetStateAction<boolean>>;
  showControlsPopup?: boolean;
  setShowControlsPopup?: React.Dispatch<React.SetStateAction<boolean>>;
  showUI?: boolean;
  setShowUI?: React.Dispatch<React.SetStateAction<boolean>>;
  showLabels?: boolean;
  setShowLabels?: React.Dispatch<React.SetStateAction<boolean>>;
  showEnteringOverlay?: boolean;
  setShowEnteringOverlay?: React.Dispatch<React.SetStateAction<boolean>>;
  isEnteringFading?: boolean;
  setIsEnteringFading?: React.Dispatch<React.SetStateAction<boolean>>;
  enteringTimerRef?: React.MutableRefObject<NodeJS.Timeout | null>;
  enteringFadeTimerRef?: React.MutableRefObject<NodeJS.Timeout | null>;
  systemBriefingStats?: SystemBriefingStats | null;
  activeHierarchyPlanet?: {
    kind: 'planet' | 'moon';
    zoneIdx: number;
    bodyIdx: number;
    moonIdx?: number;
  } | null;
  setActiveHierarchyPlanet?: React.Dispatch<
    React.SetStateAction<{
      kind: 'planet' | 'moon';
      zoneIdx: number;
      bodyIdx: number;
      moonIdx?: number;
    } | null>
  >;
  resolvedActivePlanet?: ResolvedActivePlanet | null;
  navZoneIdx?: number;
  setNavZoneIdx?: React.Dispatch<React.SetStateAction<number>>;
  navOriginIdx?: number;
  setNavOriginIdx?: React.Dispatch<React.SetStateAction<number>>;
  navDestIdx?: number;
  setNavDestIdx?: React.Dispatch<React.SetStateAction<number>>;
  currentEmpire?: SectorEmpire | null;
  getPlanetClaimInfo?: (
    b: RealisticPlanetBody,
    zoneIdx: number,
    bIdx: number,
    moonIdx?: number
  ) => {
    empire: SectorEmpire;
    key: string;
    designation: ColonyDesignation;
  } | null;
  customStellarConfig?: CustomStellarConfig;
  setShowPreProgramModal?: React.Dispatch<React.SetStateAction<boolean>>;
  handleRerollPlanetsOnly?: () => void;
  onOpenSurfaceGen?: (target: PlanetarySurfaceTarget) => void;
  onBackToSectorHex?: () => void;
  handleBackToSectorWithTransition?: () => void;
  colonizationOverlay?: ColonizationOverlayController;
}

export function createOrreryProjection(
  orreryCamAU: Vec2AU,
  orreryPxPerAU: number,
  orreryYaw: number,
  orreryPitch: number,
  viewW = 1040,
  viewH = 680
) {
  const cxScreen = viewW / 2;
  const cyScreen = viewH / 2;
  const cosYaw = Math.cos(orreryYaw);
  const sinYaw = Math.sin(orreryYaw);
  const cosPitch = Math.cos(orreryPitch);
  const sinPitch = Math.sin(orreryPitch);
  const camDistAU = 720 / Math.max(0.05, orreryPxPerAU);

  const project3D = (wx: number, wy: number, wz = 0) => {
    const camZ = orreryCamAU.z ?? 0;
    const dx = wx - orreryCamAU.x;
    const dy = wy - orreryCamAU.y;
    const dz = wz - camZ;
    const x1 = dx * cosYaw - dy * sinYaw;
    const y1 = dx * sinYaw + dy * cosYaw;
    const xCam = x1;
    const yCam = y1 * cosPitch - dz * sinPitch;
    const zCam = y1 * sinPitch + dz * cosPitch;
    const persp = clamp(
      camDistAU / Math.max(camDistAU * 0.28, camDistAU + zCam * 0.36),
      0.52,
      1.75
    );
    return {
      x: cxScreen + xCam * orreryPxPerAU * persp,
      y: cyScreen + yCam * orreryPxPerAU * persp,
      zCam,
      scale: persp,
    };
  };

  const isCircleInViewport = (sx: number, sy: number, radPx: number, pad = 48): boolean =>
    sx + radPx >= -pad &&
    sx - radPx <= viewW + pad &&
    sy + radPx >= -pad &&
    sy - radPx <= viewH + pad;

  const minPitchScale = Math.max(0.18, Math.abs(cosPitch)) * 0.5;
  const viewRadiusAU =
    (Math.hypot(viewW * 0.5, viewH * 0.5) / Math.max(0.05, orreryPxPerAU * minPitchScale)) * 1.35;

  const doesRadialBandIntersectViewport = (
    centerAU: Vec2AU,
    rInnerAU: number,
    rOuterAU: number
  ): boolean => {
    const distCamAU = Math.hypot(orreryCamAU.x - centerAU.x, orreryCamAU.y - centerAU.y);
    return rOuterAU >= distCamAU - viewRadiusAU && rInnerAU <= distCamAU + viewRadiusAU;
  };

  const buildClippedScreenPath = (
    pts: Array<{ x: number; y: number }>,
    closed: boolean,
    pad = 260
  ): string => {
    if (pts.length === 0) return '';
    const inBox = (p: { x: number; y: number }) =>
      p.x >= -pad && p.x <= viewW + pad && p.y >= -pad && p.y <= viewH + pad;
    const cmds: string[] = [];
    let penDown = false;
    const total = closed ? pts.length : pts.length - 1;
    for (let i = 0; i < total; i++) {
      const p0 = pts[i];
      const p1 = pts[(i + 1) % pts.length];
      if (inBox(p0) || inBox(p1)) {
        if (!penDown) {
          cmds.push(`M${p0.x.toFixed(1)},${p0.y.toFixed(1)}`);
          penDown = true;
        }
        cmds.push(`L${p1.x.toFixed(1)},${p1.y.toFixed(1)}`);
      } else {
        penDown = false;
      }
    }
    return cmds.join(' ');
  };

  const build3DCirclePath = (
    cxAU: number,
    cyAU: number,
    radiusAU: number,
    steps = 56,
    reverse = false,
    forceClosed = false
  ): string => {
    if (!forceClosed && !doesRadialBandIntersectViewport({ x: cxAU, y: cyAU }, radiusAU, radiusAU)) {
      return '';
    }
    const rPx = radiusAU * orreryPxPerAU;
    if (forceClosed || rPx <= 1600) {
      const pts: string[] = [];
      for (let i = 0; i <= steps; i++) {
        const idx = reverse ? steps - i : i;
        const ang = (idx / steps) * Math.PI * 2;
        const p = project3D(cxAU + radiusAU * Math.cos(ang), cyAU + radiusAU * Math.sin(ang), 0);
        pts.push(`${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)},${p.y.toFixed(1)}`);
      }
      return pts.join(' ') + ' Z';
    }
    const distCamAU = Math.hypot(orreryCamAU.x - cxAU, orreryCamAU.y - cyAU);
    const camAng = Math.atan2(orreryCamAU.y - cyAU, orreryCamAU.x - cxAU);
    const halfSpan =
      distCamAU > viewRadiusAU
        ? Math.min(Math.PI, Math.asin(Math.min(1, viewRadiusAU / distCamAU)) + 0.12)
        : Math.PI;
    const sampleSteps = 48;
    const projPts: Array<{ x: number; y: number }> = [];
    for (let i = 0; i <= sampleSteps; i++) {
      const frac = (i / sampleSteps) * 2 - 1;
      const ang = camAng + frac * halfSpan;
      const p = project3D(cxAU + radiusAU * Math.cos(ang), cyAU + radiusAU * Math.sin(ang), 0);
      projPts.push({ x: p.x, y: p.y });
    }
    return buildClippedScreenPath(projPts, false);
  };

  const evalKepler3D = (
    centerAU: Vec2AU,
    a: number,
    e: number,
    incRad: number,
    omegaNode: number,
    argPeri: number,
    trueAnomaly: number
  ) => {
    const eSafe = clamp(e, 0, 0.92);
    const r = (a * (1 - eSafe * eSafe)) / (1 + eSafe * Math.cos(trueAnomaly));
    const u = argPeri + trueAnomaly;
    const cosO = Math.cos(omegaNode);
    const sinO = Math.sin(omegaNode);
    const cosU = Math.cos(u);
    const sinU = Math.sin(u);
    const cosI = Math.cos(incRad);
    const sinI = Math.sin(incRad);

    const wx = centerAU.x + r * (cosO * cosU - sinO * sinU * cosI);
    const wy = centerAU.y + r * (sinO * cosU + cosO * sinU * cosI);
    const wz = r * (sinU * sinI);
    return { wx, wy, wz, r };
  };

  const buildKepler3DPath = (
    centerAU: Vec2AU,
    a: number,
    e: number,
    incRad: number,
    omegaNode: number,
    argPeri: number,
    steps = 64
  ): string => {
    const eSafe = clamp(e, 0, 0.92);
    const rPeri = a * (1 - eSafe);
    const rApo = a * (1 + eSafe);
    if (!doesRadialBandIntersectViewport(centerAU, rPeri * Math.cos(incRad), rApo)) {
      return '';
    }
    if (rApo * orreryPxPerAU <= 1600) {
      const pts: string[] = [];
      for (let i = 0; i <= steps; i++) {
        const nu = (i / steps) * Math.PI * 2;
        const pos3 = evalKepler3D(centerAU, a, e, incRad, omegaNode, argPeri, nu);
        const p = project3D(pos3.wx, pos3.wy, pos3.wz);
        pts.push(`${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)},${p.y.toFixed(1)}`);
      }
      return pts.join(' ') + ' Z';
    }

    const coarseSteps = 72;
    const cmds: string[] = [];
    const pad = 220;
    const inBox = (px: number, py: number) =>
      px >= -pad && px <= viewW + pad && py >= -pad && py <= viewH + pad;
    for (let i = 0; i < coarseSteps; i++) {
      const nu0 = (i / coarseSteps) * Math.PI * 2;
      const nu1 = ((i + 1) / coarseSteps) * Math.PI * 2;
      const pos0 = evalKepler3D(centerAU, a, e, incRad, omegaNode, argPeri, nu0);
      const pos1 = evalKepler3D(centerAU, a, e, incRad, omegaNode, argPeri, nu1);
      const p0 = project3D(pos0.wx, pos0.wy, pos0.wz);
      const p1 = project3D(pos1.wx, pos1.wy, pos1.wz);
      const pMidPos = evalKepler3D(centerAU, a, e, incRad, omegaNode, argPeri, 0.5 * (nu0 + nu1));
      const pMid = project3D(pMidPos.wx, pMidPos.wy, pMidPos.wz);

      if (inBox(p0.x, p0.y) || inBox(p1.x, p1.y) || inBox(pMid.x, pMid.y)) {
        const subSteps = 8;
        for (let s = 0; s <= subSteps; s++) {
          const nu = nu0 + (s / subSteps) * (nu1 - nu0);
          const ps = evalKepler3D(centerAU, a, e, incRad, omegaNode, argPeri, nu);
          const pr = project3D(ps.wx, ps.wy, ps.wz);
          cmds.push(`${s === 0 ? 'M' : 'L'}${pr.x.toFixed(1)},${pr.y.toFixed(1)}`);
        }
      }
    }
    return cmds.join(' ');
  };

  const rawBarAU = 120 / Math.max(1e-6, orreryPxPerAU);
  const mag = Math.pow(10, Math.floor(log10(rawBarAU)));
  const residual = rawBarAU / mag;
  const niceMult = residual >= 5 ? 5 : residual >= 2 ? 2 : 1;
  const barAU = niceMult * mag;
  const barPx = barAU * orreryPxPerAU;

  return {
    viewW,
    viewH,
    project3D,
    isCircleInViewport,
    doesRadialBandIntersectViewport,
    build3DCirclePath,
    evalKepler3D,
    buildKepler3DPath,
    barAU,
    barPx,
  };
}

export type OrreryProjection = ReturnType<typeof createOrreryProjection>;
