/**
 * Consolidated state, Keplerian animation, keyboard bindings, and prefetch effects
 * for RealisticStarGenApp.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  CustomStellarConfig,
  RealisticPlanetBody,
  RealisticStarSystemResult,
  StarGenParams,
} from '../../core/data/starSystemData';
import { surfaceApi } from '../../core/api/surfaceApi';
import type { PlanetarySurfaceTarget } from '../surface/PlanetarySurfaceApp';
import { type SelectedMapEntity, type Vec2AU, clamp } from './types';
import {
  DAYS_PER_YEAR,
  DEFAULT_ORRERY_SPEED_DPS,
  getBodyWorldPosAU,
} from './math/kepler';
import { useStarGenSystemOps } from './useStarGenSystemOps';
import { normalizeWheelDeltaY } from '../../core/rendering/TrackpadOrbitControls';

export interface UseStarGenSystemStateArgs {
  initialParams?: StarGenParams | null;
  isActive: boolean;
  onBackToSectorHex?: () => void;
  onOpenSurfaceGen?: (target: PlanetarySurfaceTarget) => void;
}

export function useStarGenSystemState({
  initialParams,
  isActive,
  onBackToSectorHex,
  onOpenSurfaceGen,
}: UseStarGenSystemStateArgs) {
  const [logMass, setLogMass] = useState<number>(0.02);
  const [age, setAge] = useState<number>(4.6);
  const [feh, setFeh] = useState<number>(0.0);
  const [forcedMult, setForcedMult] = useState<'auto' | '1' | '2' | '3' | '4'>('auto');
  const [presetKey, setPresetKey] = useState<string>('');
  const [systemResult, setSystemResult] = useState<RealisticStarSystemResult | null>(null);

  const [mapMode, setMapMode] = useState<'orrery3d' | 'schematic' | 'orrery2d'>('orrery3d');
  const [mapZoom, setMapZoom] = useState<number>(1.0);

  const [orreryPxPerAU, setOrreryPxPerAU] = useState<number>(35);
  const [orreryCamAU, setOrreryCamAU] = useState<Vec2AU>({ x: 0, y: 0, z: 0 });
  const [orreryYaw, setOrreryYaw] = useState<number>(-0.42);
  const [orreryPitch, setOrreryPitch] = useState<number>(0.94);
  const [orreryDragMode, setOrreryDragMode] = useState<'rotate' | 'pan'>('rotate');
  const [orreryIncScale, setOrreryIncScale] = useState<number>(1);
  const [orreryPlaying, setOrreryPlaying] = useState<boolean>(false);
  const [orrerySpeed, setOrrerySpeed] = useState<number>(DEFAULT_ORRERY_SPEED_DPS);
  const [orreryTimeYr, setOrreryTimeYr] = useState<number>(0);
  const [trackedTarget, setTrackedTarget] = useState<SelectedMapEntity | null>(null);
  const [isDraggingOrrery, setIsDraggingOrrery] = useState<boolean>(false);
  const dragStartRef = useRef<{
    clientX: number;
    clientY: number;
    camX: number;
    camY: number;
    camZ: number;
    yaw: number;
    pitch: number;
    action: 'rotate' | 'pan';
  } | null>(null);
  const orrerySvgRef = useRef<SVGSVGElement | null>(null);
  const orreryContainerRef = useRef<HTMLDivElement | null>(null);

  const [selectedEntity, setSelectedEntity] = useState<SelectedMapEntity | null>(null);
  const [showJsonModal, setShowJsonModal] = useState<boolean>(false);
  const [showPreProgramModal, setShowPreProgramModal] = useState<boolean>(false);
  const [showParamsDrawer, setShowParamsDrawer] = useState<boolean>(false);
  const [showSystemEditorModal, setShowSystemEditorModal] = useState<boolean>(false);
  const [customStellarConfig, setCustomStellarConfig] = useState<CustomStellarConfig | undefined>(
    undefined
  );

  const [showLabels, setShowLabels] = useState<boolean>(false);
  const [showQuickJump, setShowQuickJump] = useState<boolean>(true);
  const [activeHierarchyPlanet, setActiveHierarchyPlanet] = useState<{
    kind: 'planet' | 'moon';
    zoneIdx: number;
    bodyIdx: number;
    moonIdx?: number;
  } | null>(null);

  const [showLagrange, setShowLagrange] = useState<boolean>(false);
  const [navZoneIdx, setNavZoneIdx] = useState<number>(0);
  const [navOriginIdx, setNavOriginIdx] = useState<number>(0);
  const [navDestIdx, setNavDestIdx] = useState<number>(1);

  const [showEnteringOverlay, setShowEnteringOverlay] = useState<boolean>(true);
  const [isEnteringFading, setIsEnteringFading] = useState<boolean>(false);
  const enteringTimerRef = useRef<NodeJS.Timeout | null>(null);
  const enteringFadeTimerRef = useRef<NodeJS.Timeout | null>(null);

  const ops = useStarGenSystemOps({
    initialParams,
    logMass,
    setLogMass,
    age,
    setAge,
    feh,
    setFeh,
    forcedMult,
    setForcedMult,
    setPresetKey,
    systemResult,
    setSystemResult,
    customStellarConfig,
    setCustomStellarConfig,
    orreryPxPerAU,
    setOrreryPxPerAU,
    setOrreryCamAU,
    orreryYaw,
    orreryPitch,
    orreryIncScale,
    orreryTimeYr,
    setSelectedEntity,
    setTrackedTarget,
  });

  useEffect(() => {
    if (!systemResult) return;
    let bestZ = 0;
    let bestB = 0;
    let bestScore = -1;
    systemResult.zones.forEach((z, zIdx) => {
      z.bodies.forEach((cand, bIdx) => {
        if (cand.kind !== 'planet') return;
        const score =
          (cand.hydrosphere?.biosphere && cand.hydrosphere.biosphere !== 'none' ? 1000 : 0) +
          (cand.gasFrac < 0.05 ? 100 : 0) +
          Math.min(50, cand.massEarth);
        if (score > bestScore) {
          bestScore = score;
          bestZ = zIdx;
          bestB = bIdx;
        }
      });
    });
    setNavZoneIdx(bestZ);
    setNavOriginIdx(bestB);
    const zoneBodies = systemResult.zones[bestZ]?.bodies || [];
    const nextPlanetIdx = zoneBodies.findIndex((b, idx) => b.kind === 'planet' && idx > bestB);
    const prevPlanetIdx = zoneBodies.findIndex((b, idx) => b.kind === 'planet' && idx !== bestB);
    setNavDestIdx(nextPlanetIdx !== -1 ? nextPlanetIdx : prevPlanetIdx !== -1 ? prevPlanetIdx : bestB);
  }, [systemResult?.step1?.id, systemResult?.roll]);

  useEffect(() => {
    const active = trackedTarget || selectedEntity;
    if (!active || !systemResult) return;
    if (active.kind === 'planet' || active.kind === 'moon') {
      const zIdx = active.zoneIdx;
      const bIdx = active.bodyIdx;
      setNavZoneIdx(zIdx);
      setNavOriginIdx(bIdx);
      setNavDestIdx((prevDest) => {
        const zoneBodies = systemResult.zones[zIdx]?.bodies || [];
        if (prevDest !== bIdx && zoneBodies[prevDest]?.kind === 'planet') return prevDest;
        const nextIdx = zoneBodies.findIndex((b, idx) => b.kind === 'planet' && idx > bIdx);
        if (nextIdx !== -1) return nextIdx;
        const anyOtherIdx = zoneBodies.findIndex((b, idx) => b.kind === 'planet' && idx !== bIdx);
        return anyOtherIdx !== -1 ? anyOtherIdx : bIdx;
      });
    }
  }, [trackedTarget, selectedEntity, systemResult]);

  useEffect(() => {
    if (trackedTarget && (trackedTarget.kind === 'planet' || trackedTarget.kind === 'moon')) {
      setActiveHierarchyPlanet({
        kind: trackedTarget.kind,
        zoneIdx: trackedTarget.zoneIdx,
        bodyIdx: trackedTarget.bodyIdx,
        moonIdx: trackedTarget.kind === 'moon' ? trackedTarget.moonIdx : undefined,
      });
    } else if (selectedEntity && (selectedEntity.kind === 'planet' || selectedEntity.kind === 'moon')) {
      setActiveHierarchyPlanet({
        kind: selectedEntity.kind,
        zoneIdx: selectedEntity.zoneIdx,
        bodyIdx: selectedEntity.bodyIdx,
        moonIdx: selectedEntity.kind === 'moon' ? selectedEntity.moonIdx : undefined,
      });
    }
  }, [trackedTarget, selectedEntity]);

  useEffect(() => {
    if (!systemResult) return;
    let bestTarget: { zoneIdx: number; bodyIdx: number } | null = null;
    let foundHabitable = false;
    for (let zIdx = 0; zIdx < systemResult.zones.length; zIdx++) {
      const zone = systemResult.zones[zIdx];
      for (let bIdx = 0; bIdx < zone.bodies.length; bIdx++) {
        const b = zone.bodies[bIdx];
        if (b.kind === 'planet') {
          if (!bestTarget) bestTarget = { zoneIdx: zIdx, bodyIdx: bIdx };
          if (b.hydrosphere?.biosphere && b.hydrosphere.biosphere !== 'none') {
            bestTarget = { zoneIdx: zIdx, bodyIdx: bIdx };
            foundHabitable = true;
            break;
          }
        }
      }
      if (foundHabitable) break;
    }
    if (bestTarget) {
      setActiveHierarchyPlanet({
        kind: 'planet',
        zoneIdx: bestTarget.zoneIdx,
        bodyIdx: bestTarget.bodyIdx,
      });
    }
  }, [systemResult?.step1?.id, systemResult?.roll]);

  const resolvedActivePlanet = useMemo(() => {
    if (!systemResult) return null;
    let target = activeHierarchyPlanet;
    if (!target || !systemResult.zones[target.zoneIdx]?.bodies[target.bodyIdx]) {
      for (let zIdx = 0; zIdx < systemResult.zones.length; zIdx++) {
        const zone = systemResult.zones[zIdx];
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
    const zone = systemResult.zones[target.zoneIdx];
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
  }, [systemResult, activeHierarchyPlanet]);

  useEffect(() => {
    if (!systemResult) return;
    if (enteringTimerRef.current) clearTimeout(enteringTimerRef.current);
    if (enteringFadeTimerRef.current) clearTimeout(enteringFadeTimerRef.current);
    setShowEnteringOverlay(true);
    setIsEnteringFading(false);
    enteringTimerRef.current = setTimeout(() => {
      setIsEnteringFading(true);
      enteringFadeTimerRef.current = setTimeout(() => setShowEnteringOverlay(false), 1000);
    }, 750);
    return () => {
      if (enteringTimerRef.current) clearTimeout(enteringTimerRef.current);
      if (enteringFadeTimerRef.current) clearTimeout(enteringFadeTimerRef.current);
    };
  }, [systemResult?.step1?.id, systemResult?.roll]);

  const systemBriefingStats = useMemo(() => {
    if (!systemResult) return null;
    const sysName = systemResult.step1?.name || initialParams?.name || systemResult.step1?.id || 'System';
    const stars = systemResult.hierarchy?.stars || [];
    const primaryStar = stars[0];
    const companionStars = stars.slice(1);
    const isMultiple = stars.length > 1;
    const archName =
      systemResult.hierarchy?.archName?.replace(/\s*\(.*\)/g, '') ||
      (isMultiple ? 'BINARY SYSTEM' : 'SINGLE STAR');
    const totalLuminosity = +stars
      .reduce((acc, st) => acc + (typeof st.lumNum === 'number' ? st.lumNum : 0), 0)
      .toFixed(3);
    let planetCount = 0;
    let beltCount = 0;
    let biospheresWithLife = 0;
    let dominantLiquid = 'water';
    (systemResult.zones || []).forEach((z) => {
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
  }, [systemResult, initialParams?.name]);

  const orreryStateRef = useRef({ pxPerAU: orreryPxPerAU, pitch: orreryPitch, yaw: orreryYaw });
  useEffect(() => {
    orreryStateRef.current = { pxPerAU: orreryPxPerAU, pitch: orreryPitch, yaw: orreryYaw };
  }, [orreryPxPerAU, orreryPitch, orreryYaw]);

  const handleNativeWheel = useCallback(
    (e: WheelEvent) => {
      e.preventDefault();
      e.stopPropagation();
      const dy = normalizeWheelDeltaY(e);
      if (dy === 0) return;
      const { pxPerAU, pitch, yaw } = orreryStateRef.current;
      const newPxPerAU = clamp(pxPerAU * (dy < 0 ? 1.22 : 0.82), 0.05, 5000000);
      if (newPxPerAU === pxPerAU) return;
      const svgEl = orrerySvgRef.current;
      if (svgEl) {
        const rect = svgEl.getBoundingClientRect();
        const vW = rect.width || 1280;
        const vH = rect.height || 780;
        const dxSvg = ((e.clientX - rect.left) / Math.max(1, rect.width)) * vW - vW / 2;
        const dySvg = ((e.clientY - rect.top) / Math.max(1, rect.height)) * vH - vH / 2;
        const rawCosP = Math.cos(pitch);
        const cosP = (rawCosP < 0 ? -1 : 1) * Math.max(0.2, Math.abs(rawCosP));
        const xCam = dxSvg / pxPerAU;
        const yCam = dySvg / (pxPerAU * cosP);
        const dAU_x = xCam * Math.cos(yaw) + yCam * Math.sin(yaw);
        const dAU_y = -xCam * Math.sin(yaw) + yCam * Math.cos(yaw);
        const k = newPxPerAU / pxPerAU;
        setTrackedTarget(null);
        setOrreryCamAU((prev) => ({
          x: prev.x + dAU_x * (1 - 1 / k),
          y: prev.y + dAU_y * (1 - 1 / k),
          z: prev.z ?? 0,
        }));
      }
      if (dy < 0 && newPxPerAU >= 160000 && onOpenSurfaceGen && systemResult) {
        const active = trackedTarget || selectedEntity;
        if (active && (active.kind === 'planet' || active.kind === 'moon')) {
          const z = systemResult.zones[active.zoneIdx];
          const pb = z?.bodies[active.bodyIdx];
          if (pb && pb.kind === 'planet') {
            const m = active.kind === 'moon' ? pb.moons[active.moonIdx] : null;
            const claim = ops.getPlanetClaimInfo(
              pb,
              active.zoneIdx,
              active.bodyIdx,
              active.kind === 'moon' ? active.moonIdx : undefined
            );
            setOrreryPxPerAU(Math.min(pxPerAU, 65000));
            onOpenSurfaceGen({
              planet: pb,
              moon: m,
              zone: z,
              stars: systemResult.hierarchy.stars,
              colonyDesignation: claim?.designation,
              empireColor: claim?.empire.color,
              planetaryNebula: systemResult.planetaryNebula ?? null,
            });
            return;
          }
        }
      }
      setOrreryPxPerAU(newPxPerAU);
    },
    [onOpenSurfaceGen, systemResult, trackedTarget, selectedEntity, ops.getPlanetClaimInfo]
  );

  const setOrreryContainer = useCallback(
    (node: HTMLDivElement | null) => {
      if (orreryContainerRef.current) {
        orreryContainerRef.current.removeEventListener('wheel', handleNativeWheel);
      }
      orreryContainerRef.current = node;
      if (node) node.addEventListener('wheel', handleNativeWheel, { passive: false });
    },
    [handleNativeWheel]
  );

  useEffect(() => {
    if (!isActive || !orreryPlaying || mapMode !== 'orrery2d') return;
    let rafId = 0;
    let lastNow = performance.now();
    const step = (now: number) => {
      const dtSec = Math.min((now - lastNow) / 1000, 0.05);
      lastNow = now;
      setOrreryTimeYr((t) => {
        const nextTime = t + (dtSec * orrerySpeed) / DAYS_PER_YEAR;
        if (trackedTarget && systemResult) {
          const targetPos = getBodyWorldPosAU(
            systemResult,
            trackedTarget,
            nextTime,
            orreryIncScale,
            orreryPitch,
            orreryYaw,
            orreryPxPerAU
          );
          if (targetPos) setOrreryCamAU(targetPos);
        }
        return nextTime;
      });
      rafId = requestAnimationFrame(step);
    };
    rafId = requestAnimationFrame(step);
    return () => cancelAnimationFrame(rafId);
  }, [isActive, orreryPlaying, mapMode, orrerySpeed, trackedTarget, systemResult, orreryIncScale, orreryPitch, orreryYaw, orreryPxPerAU]);

  useEffect(() => {
    if (!isActive) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (selectedEntity) setSelectedEntity(null);
        else if (showPreProgramModal) setShowPreProgramModal(false);
        else if (showParamsDrawer) setShowParamsDrawer(false);
        else if (showJsonModal) setShowJsonModal(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isActive, selectedEntity, showPreProgramModal, showParamsDrawer, showJsonModal]);

  useEffect(() => {
    if (!isActive) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      const isPageKey = e.key === 'PageUp' || e.code === 'PageUp';
      const isLabelKey = e.key === 'l' || e.key === 'L';
      const isQuickJumpKey = e.key === 'j' || e.key === 'J';
      const isLagrangeKey = e.key === 'p' || e.key === 'P';
      if (!isPageKey && !isLabelKey && !isQuickJumpKey && !isLagrangeKey) return;
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable)) return;
      if (selectedEntity || showJsonModal || showPreProgramModal) return;
      if (isLabelKey) {
        e.preventDefault();
        e.stopPropagation();
        setShowLabels((v) => !v);
      } else if (isQuickJumpKey) {
        e.preventDefault();
        e.stopPropagation();
        setShowQuickJump((v) => !v);
      } else if (isLagrangeKey) {
        e.preventDefault();
        e.stopPropagation();
        setShowLagrange((v) => !v);
      } else if (isPageKey && onBackToSectorHex) {
        e.preventDefault();
        e.stopPropagation();
        onBackToSectorHex();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isActive, selectedEntity, showJsonModal, showPreProgramModal, onBackToSectorHex]);

  useEffect(() => {
    if (!resolvedActivePlanet) return;
    const { planet, moon, zone } = resolvedActivePlanet;
    const stars = systemResult?.hierarchy?.stars;
    const timer = setTimeout(() => {
      void surfaceApi.prefetchSurfaceModel({ planet, moon, zone, stars });
      const hasBio = Boolean(moon ? moon.hydrosphere?.biosphere : planet.hydrosphere?.biosphere);
      if (hasBio) {
        void surfaceApi.prefetchXenobiology({ seed: 1337, hasBiosphere: true, planet, moon, zone, stars });
      }
    }, 1200);
    return () => clearTimeout(timer);
  }, [resolvedActivePlanet, systemResult?.hierarchy?.stars]);

  return {
    logMass, age, feh, forcedMult, presetKey,
    systemResult, setSystemResult,
    mapMode, setMapMode, mapZoom, setMapZoom,
    orreryPxPerAU, setOrreryPxPerAU, orreryCamAU, setOrreryCamAU,
    orreryYaw, setOrreryYaw, orreryPitch, setOrreryPitch,
    orreryDragMode, setOrreryDragMode, orreryIncScale, setOrreryIncScale,
    orreryPlaying, setOrreryPlaying, orrerySpeed, setOrrerySpeed,
    orreryTimeYr, setOrreryTimeYr, trackedTarget, setTrackedTarget,
    isDraggingOrrery, setIsDraggingOrrery, dragStartRef, orrerySvgRef, setOrreryContainer,
    selectedEntity, setSelectedEntity,
    showJsonModal, setShowJsonModal,
    showPreProgramModal, setShowPreProgramModal,
    showParamsDrawer, setShowParamsDrawer,
    showSystemEditorModal, setShowSystemEditorModal,
    customStellarConfig, setCustomStellarConfig,
    showLabels, setShowLabels, showQuickJump, setShowQuickJump,
    activeHierarchyPlanet, setActiveHierarchyPlanet, resolvedActivePlanet,
    showLagrange, setShowLagrange, navZoneIdx, setNavZoneIdx,
    navOriginIdx, setNavOriginIdx, navDestIdx, setNavDestIdx,
    showEnteringOverlay, setShowEnteringOverlay,
    isEnteringFading, setIsEnteringFading, enteringTimerRef, enteringFadeTimerRef,
    systemBriefingStats,
    ...ops,
  };
}
