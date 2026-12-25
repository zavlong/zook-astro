/**
 * Derived colony report lookup, local/controlled state normalization, and camera
 * focus/zoom callbacks for SystemOrreryView.
 */

import { useMemo, useRef, useState } from 'react';
import type {
  RealisticPlanetBody,
  RealisticStarSystemResult,
} from '../../../core/data/starSystemData';
import {
  DEFAULT_ORRERY_SPEED_DPS,
  computeSystem2DLayout,
  getBodyWorldPosAU,
} from '../math/kepler';
import {
  useColonyReportMap,
  type ColonyReportJob,
} from '../../../core/api/useColonyStatusReport';
import type { ResolvedActivePlanet } from '../ui/SystemHierarchyPanel';
import { type SelectedMapEntity, clamp } from '../types';
import type { SystemBriefingStats, SystemOrreryViewProps } from './orrery2dTypes';

export function useOrrery2DState(props: SystemOrreryViewProps) {
  const {
    systemResult: propsSystemResult,
    res: propsRes,
    initialParams,
    orreryTimeYr,
    orrerySpeed: propsSpeed,
    setOrrerySpeed: propsSetSpeed,
    orrerySpeedYrPerSec,
    setOrrerySpeedYrPerSec,
    orreryPxPerAU,
    setOrreryPxPerAU,
    setOrreryCamAU,
    orreryYaw,
    orreryPitch,
    orreryDragMode: propsDragMode,
    setOrreryDragMode: propsSetDragMode,
    isDraggingOrrery: propsIsDragging,
    setIsDraggingOrrery: propsSetIsDragging,
    dragStartRef: propsDragStartRef,
    orrerySvgRef: propsSvgRef,
    orreryIncScale: propsIncScale,
    setOrreryIncScale: propsSetIncScale,
    setSelectedEntity,
    setTrackedTarget,
    handleTrackBody: propsHandleTrackBody,
    handleZoomToEntity: propsHandleZoomToEntity,
    fitOrreryToFullSystem: propsFitOrreryToFullSystem,
    showLagrange: propsShowLagrange,
    setShowLagrange: propsSetShowLagrange,
    showQuickJump: propsShowQuickJump,
    setShowQuickJump: propsSetShowQuickJump,
    showLabels: propsShowLabels,
    setShowLabels: propsSetShowLabels,
    showEnteringOverlay: propsShowEnteringOverlay,
    setShowEnteringOverlay: propsSetShowEnteringOverlay,
    isEnteringFading: propsIsEnteringFading,
    setIsEnteringFading: propsSetIsEnteringFading,
    enteringTimerRef: propsEnteringTimerRef,
    enteringFadeTimerRef: propsEnteringFadeTimerRef,
    systemBriefingStats: propsSystemBriefingStats,
    activeHierarchyPlanet: propsActivePlanet,
    setActiveHierarchyPlanet: propsSetActivePlanet,
    resolvedActivePlanet: propsResolvedActivePlanet,
    navZoneIdx: propsNavZoneIdx,
    setNavZoneIdx: propsSetNavZoneIdx,
    navOriginIdx: propsNavOriginIdx,
    setNavOriginIdx: propsSetNavOriginIdx,
    navDestIdx: propsNavDestIdx,
    setNavDestIdx: propsSetNavDestIdx,
    getPlanetClaimInfo: propsGetPlanetClaimInfo,
  } = props;

  const res = propsSystemResult || propsRes || null;

  const colonyJobs = useMemo<ColonyReportJob[]>(() => {
    if (!res || !propsGetPlanetClaimInfo) return [];
    const jobs: ColonyReportJob[] = [];
    res.zones.forEach((z, zIdx) => {
      z.bodies.forEach((b, bIdx) => {
        if (b.kind !== 'planet') return;
        const pClaim = propsGetPlanetClaimInfo(b, zIdx, bIdx);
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
          const mClaim = propsGetPlanetClaimInfo(b, zIdx, bIdx, mIdx);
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
  }, [res, propsGetPlanetClaimInfo]);
  const colonyReportMap = useColonyReportMap(colonyJobs);

  const [localDragMode, setLocalDragMode] = useState<'rotate' | 'pan'>('rotate');
  const orreryDragMode = propsDragMode !== undefined ? propsDragMode : localDragMode;
  const setOrreryDragMode = propsSetDragMode || setLocalDragMode;

  const [localIsDragging, setLocalIsDragging] = useState<boolean>(false);
  const isDraggingOrrery = propsIsDragging !== undefined ? propsIsDragging : localIsDragging;
  const setIsDraggingOrrery = propsSetIsDragging || setLocalIsDragging;

  const [localIncScale, setLocalIncScale] = useState<number>(1);
  const orreryIncScale = propsIncScale !== undefined ? propsIncScale : localIncScale;
  const setOrreryIncScale = propsSetIncScale || setLocalIncScale;

  const [localSpeed, setLocalSpeed] = useState<number>(DEFAULT_ORRERY_SPEED_DPS);
  const orrerySpeed =
    propsSpeed !== undefined
      ? propsSpeed
      : orrerySpeedYrPerSec !== undefined
        ? orrerySpeedYrPerSec
        : localSpeed;
  const setOrrerySpeed =
    propsSetSpeed ||
    (setOrrerySpeedYrPerSec as React.Dispatch<React.SetStateAction<number>> | undefined) ||
    setLocalSpeed;

  const internalDragStartRef = useRef<{
    clientX: number;
    clientY: number;
    camX: number;
    camY: number;
    camZ: number;
    yaw: number;
    pitch: number;
    action: 'rotate' | 'pan';
  } | null>(null);
  const dragStartRef = propsDragStartRef || internalDragStartRef;
  const internalSvgRef = useRef<SVGSVGElement | null>(null);
  const orrerySvgRef = propsSvgRef || internalSvgRef;

  const [localShowLabels, setLocalShowLabels] = useState<boolean>(false);
  const showLabels = propsShowLabels !== undefined ? propsShowLabels : localShowLabels;
  const setShowLabels = propsSetShowLabels || setLocalShowLabels;

  const [localShowQuickJump, setLocalShowQuickJump] = useState<boolean>(true);
  const showQuickJump = propsShowQuickJump !== undefined ? propsShowQuickJump : localShowQuickJump;
  const setShowQuickJump = propsSetShowQuickJump || setLocalShowQuickJump;

  const [localShowLagrange, setLocalShowLagrange] = useState<boolean>(false);
  const showLagrange = propsShowLagrange !== undefined ? propsShowLagrange : localShowLagrange;
  const setShowLagrange = propsSetShowLagrange || setLocalShowLagrange;

  const [localNavZoneIdx, setLocalNavZoneIdx] = useState<number>(0);
  const [localNavOriginIdx, setLocalNavOriginIdx] = useState<number>(0);
  const [localNavDestIdx, setLocalNavDestIdx] = useState<number>(1);
  const navZoneIdx = propsNavZoneIdx !== undefined ? propsNavZoneIdx : localNavZoneIdx;
  const setNavZoneIdx = propsSetNavZoneIdx || setLocalNavZoneIdx;
  const navOriginIdx = propsNavOriginIdx !== undefined ? propsNavOriginIdx : localNavOriginIdx;
  const setNavOriginIdx = propsSetNavOriginIdx || setLocalNavOriginIdx;
  const navDestIdx = propsNavDestIdx !== undefined ? propsNavDestIdx : localNavDestIdx;
  const setNavDestIdx = propsSetNavDestIdx || setLocalNavDestIdx;

  const [localShowEntering, setLocalShowEntering] = useState<boolean>(true);
  const [localIsEnteringFading, setLocalIsEnteringFading] = useState<boolean>(false);
  const showEnteringOverlay =
    propsShowEnteringOverlay !== undefined ? propsShowEnteringOverlay : localShowEntering;
  const setShowEnteringOverlay = propsSetShowEnteringOverlay || setLocalShowEntering;
  const isEnteringFading =
    propsIsEnteringFading !== undefined ? propsIsEnteringFading : localIsEnteringFading;
  const setIsEnteringFading = propsSetIsEnteringFading || setLocalIsEnteringFading;
  const internalEnteringTimerRef = useRef<NodeJS.Timeout | null>(null);
  const internalEnteringFadeTimerRef = useRef<NodeJS.Timeout | null>(null);
  const enteringTimerRef = propsEnteringTimerRef || internalEnteringTimerRef;
  const enteringFadeTimerRef = propsEnteringFadeTimerRef || internalEnteringFadeTimerRef;

  const [localActivePlanet, setLocalActivePlanet] = useState<{
    kind: 'planet' | 'moon';
    zoneIdx: number;
    bodyIdx: number;
    moonIdx?: number;
  } | null>(null);
  const activeHierarchyPlanet =
    propsActivePlanet !== undefined ? propsActivePlanet : localActivePlanet;
  const setActiveHierarchyPlanet = propsSetActivePlanet || setLocalActivePlanet;

  const resolvedActivePlanet = useMemo<ResolvedActivePlanet | null>(() => {
    if (propsResolvedActivePlanet !== undefined) return propsResolvedActivePlanet;
    if (!res) return null;
    let target = activeHierarchyPlanet;
    if (!target || !res.zones[target.zoneIdx]?.bodies[target.bodyIdx]) {
      for (let zIdx = 0; zIdx < res.zones.length; zIdx++) {
        const zone = res.zones[zIdx];
        for (let bIdx = 0; bIdx < zone.bodies.length; bIdx++) {
          if (zone.bodies[bIdx].kind === 'planet') {
            target = { kind: 'planet', zoneIdx: zIdx, bodyIdx: bIdx };
            break;
          }
        }
        if (target) break;
      }
    }
    if (!target) return null;
    const zone = res.zones[target.zoneIdx];
    const planet = zone?.bodies[target.bodyIdx] as RealisticPlanetBody | undefined;
    if (!planet || planet.kind !== 'planet') return null;
    const moon =
      target.kind === 'moon' && target.moonIdx !== undefined
        ? planet.moons?.[target.moonIdx] ?? null
        : null;
    return {
      kind: target.kind,
      zoneIdx: target.zoneIdx,
      bodyIdx: target.bodyIdx,
      moonIdx: target.moonIdx,
      zone,
      planet,
      moon,
    };
  }, [propsResolvedActivePlanet, res, activeHierarchyPlanet]);

  const systemBriefingStats = useMemo<SystemBriefingStats | null>(() => {
    if (propsSystemBriefingStats !== undefined) return propsSystemBriefingStats;
    if (!res) return null;
    const sysName = res.step1?.name || initialParams?.name || res.step1?.id || 'System';
    const stars = res.hierarchy?.stars || [];
    const primaryStar = stars[0];
    const companionStars = stars.slice(1);
    const isMultiple = stars.length > 1;
    const archName =
      res.hierarchy?.archName?.replace(/\s*\(.*\)/g, '') ||
      (isMultiple ? 'BINARY SYSTEM' : 'SINGLE STAR');
    const totalLuminosity = +stars
      .reduce((acc, st) => acc + (typeof st.lumNum === 'number' ? st.lumNum : 0), 0)
      .toFixed(3);
    let planetCount = 0;
    let beltCount = 0;
    let biospheresWithLife = 0;
    let dominantLiquid = 'water';
    (res.zones || []).forEach((z) => {
      (z.bodies || []).forEach((b) => {
        if (b.kind === 'belt') beltCount++;
        else if (b.kind === 'planet') {
          planetCount++;
          if (b.hydrosphere?.biosphere && b.hydrosphere.biosphere !== 'none') {
            biospheresWithLife++;
            if (b.hydrosphere.solvent) dominantLiquid = b.hydrosphere.solvent;
          }
        }
      });
    });
    return {
      sysName,
      archName,
      primaryStar,
      companionStars,
      isMultiple,
      totalLuminosity,
      planetCount,
      beltCount,
      biosphereText: biospheresWithLife === 0 ? '<none>' : `${biospheresWithLife} (${dominantLiquid})`,
    };
  }, [propsSystemBriefingStats, res, initialParams?.name]);

  const getPlanetClaimInfo = propsGetPlanetClaimInfo || (() => null);

  const fitOrreryToFullSystem =
    propsFitOrreryToFullSystem ||
    ((resToFit: RealisticStarSystemResult) => {
      const l = computeSystem2DLayout(resToFit);
      setOrreryPxPerAU(clamp(320 / Math.max(0.2, l.maxExtentAU), 0.15, 4000));
      setOrreryCamAU({ x: 0, y: 0, z: 0 });
      setTrackedTarget(null);
    });

  const handleTrackBody =
    propsHandleTrackBody ||
    ((entity: SelectedMapEntity) => {
      if (!res) return;
      setTrackedTarget(entity);
      setSelectedEntity(null);
      const targetPos = getBodyWorldPosAU(
        res,
        entity,
        orreryTimeYr,
        orreryIncScale,
        orreryPitch,
        orreryYaw,
        orreryPxPerAU
      );
      if (targetPos) setOrreryCamAU(targetPos);
    });

  const handleZoomToEntity =
    propsHandleZoomToEntity ||
    ((entity: SelectedMapEntity) => {
      if (!res) return;
      setTrackedTarget(entity);
      const l = computeSystem2DLayout(res, orreryTimeYr);
      if (entity.kind === 'star') {
        const st = res.hierarchy.stars[entity.starIdx];
        if (!st) return;
        const sPos = l.starPos[st.label] || { x: 0, y: 0 };
        const sZone = res.zones.find((z) => z.title.startsWith(`Star ${st.label} `));
        const maxPlanetA = sZone
          ? sZone.bodies.reduce((m, b) => Math.max(m, b.a), sZone.a_in * 4)
          : 2.5;
        setOrreryCamAU({ x: sPos.x, y: sPos.y, z: 0 });
        setOrreryPxPerAU(clamp(260 / Math.max(0.05, maxPlanetA * 1.25), 0.15, 60000));
        return;
      }
      if (entity.kind === 'split') {
        const sp = res.hierarchy.splits[entity.splitIdx];
        if (!sp) return;
        const bPos = l.baryPos[sp.pair] || { x: 0, y: 0 };
        setOrreryCamAU({ x: bPos.x, y: bPos.y, z: 0 });
        setOrreryPxPerAU(clamp(260 / Math.max(0.5, sp.a_AU * 2.2), 0.15, 60000));
        return;
      }
      let targetZoom = orreryPxPerAU;
      if (entity.kind === 'planet') {
        const b = res.zones[entity.zoneIdx]?.bodies[entity.bodyIdx];
        targetZoom = b && b.kind === 'planet' ? (b.moons?.length ? 12000 : 22000) : 1200;
      } else if (entity.kind === 'moon') {
        targetZoom = 45000;
      } else if (entity.kind === 'belt') {
        const b = res.zones[entity.zoneIdx]?.bodies[entity.bodyIdx];
        targetZoom = clamp(260 / Math.max(0.5, (b ? b.a : 3.0) * 1.5), 0.15, 60000);
      }
      setOrreryPxPerAU(targetZoom);
      const pos = getBodyWorldPosAU(
        res,
        entity,
        orreryTimeYr,
        orreryIncScale,
        orreryPitch,
        orreryYaw,
        targetZoom
      );
      if (pos) setOrreryCamAU(pos);
    });

  return {
    res,
    colonyReportMap,
    orreryDragMode,
    setOrreryDragMode,
    isDraggingOrrery,
    setIsDraggingOrrery,
    orreryIncScale,
    setOrreryIncScale,
    orrerySpeed,
    setOrrerySpeed,
    dragStartRef,
    orrerySvgRef,
    showLabels,
    setShowLabels,
    showQuickJump,
    setShowQuickJump,
    showLagrange,
    setShowLagrange,
    navZoneIdx,
    setNavZoneIdx,
    navOriginIdx,
    setNavOriginIdx,
    navDestIdx,
    setNavDestIdx,
    showEnteringOverlay,
    setShowEnteringOverlay,
    isEnteringFading,
    setIsEnteringFading,
    enteringTimerRef,
    enteringFadeTimerRef,
    setActiveHierarchyPlanet,
    resolvedActivePlanet,
    systemBriefingStats,
    getPlanetClaimInfo,
    fitOrreryToFullSystem,
    handleTrackBody,
    handleZoomToEntity,
  };
}
