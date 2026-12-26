import React, { useState, useMemo, useRef, useCallback, useEffect } from 'react';
import type { SectorHexConfig, SectorHexGridData, SectorHexSystem } from '../../core/data/sectorData';
import { formatHexCoord } from '../../core/data/sectorHelpers';
import type { StarGenParams } from '../../core/data/starSystemData';
import type { SectorEmpire } from '../../core/data/empireData';
import { universeCache } from '../../core/storage/universeCache';
import { stargenApi } from '../../core/api/stargenApi';
import { normalizeWheelDeltaY } from '../../core/rendering/TrackpadOrbitControls';
import { toast } from '../ui';

export interface UseSectorHexCameraOptions {
  config: SectorHexConfig;
  gridData: SectorHexGridData;
  selectedSystem: SectorHexSystem | null;
  setSelectedSystem: (s: SectorHexSystem | null) => void;
  setSelectedCoord: (c: string | null) => void;
  hoveredSystem: SectorHexSystem | null;
  initialSelectedCoord?: string | null;
  returnTransition?: boolean;
  showHyperlanes: boolean;
  isMovingSystem: boolean;
  setIsMovingSystem: (v: boolean) => void;
  isSectorEditMode: boolean;
  handleMoveSystem: (sys: SectorHexSystem, col: number, row: number) => void;
  handlePlaceNewSystem: (col: number, row: number) => void;
  empireMap: Map<string, SectorEmpire>;
  activeEmpire: SectorEmpire | null;
  setCachedSystemCount: React.Dispatch<React.SetStateAction<number>>;
  onLaunchStarGen: (params: StarGenParams, coord?: string) => void;
  onBackToGalaxy?: (targetCoord?: string) => void;
  isActive2D?: boolean;
}

export function useSectorHexCamera({
  config,
  gridData,
  selectedSystem,
  setSelectedSystem,
  setSelectedCoord,
  hoveredSystem,
  initialSelectedCoord,
  returnTransition,
  showHyperlanes,
  isMovingSystem,
  setIsMovingSystem,
  isSectorEditMode,
  handleMoveSystem,
  handlePlaceNewSystem,
  empireMap,
  activeEmpire,
  setCachedSystemCount,
  onLaunchStarGen,
  onBackToGalaxy,
  isActive2D = true,
}: UseSectorHexCameraOptions) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [containerSize, setContainerSize] = useState({ width: 1200, height: 800 });

  useEffect(() => {
    if (!containerRef.current) return;
    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        setContainerSize({
          width: Math.max(300, entry.contentRect.width),
          height: Math.max(300, entry.contentRect.height),
        });
      }
    });
    ro.observe(containerRef.current);
    return () => ro.disconnect();
  }, []);

  const gridBoundingSize = useMemo(
    () => ({ width: gridData.sectorWidth, height: gridData.sectorHeight }),
    [gridData.sectorWidth, gridData.sectorHeight]
  );

  const [{ zoom, pan }, setCamera] = useState<{ zoom: number; pan: { x: number; y: number } }>({
    zoom: 1.0,
    pan: { x: 40, y: 40 },
  });

  const setZoom = useCallback((updater: number | ((prev: number) => number)) => {
    setCamera((prev) => ({
      ...prev,
      zoom: typeof updater === 'function' ? updater(prev.zoom) : updater,
    }));
  }, []);

  const setPan = useCallback(
    (updater: { x: number; y: number } | ((prev: { x: number; y: number }) => { x: number; y: number })) => {
      setCamera((prev) => ({
        ...prev,
        pan: typeof updater === 'function' ? updater(prev.pan) : updater,
      }));
    },
    []
  );

  const [isDragging, setIsDragging] = useState(false);
  const dragStartRef = useRef({ x: 0, y: 0 });
  const panStartRef = useRef({ x: 0, y: 0 });

  const [isEnteringSystem, setIsEnteringSystem] = useState(false);
  const [transitionSystem, setTransitionSystem] = useState<SectorHexSystem | null>(null);
  const [isReturningFromSystem, setIsReturningFromSystem] = useState(false);
  const [isExitingToGalaxy, setIsExitingToGalaxy] = useState(false);
  const systemTransitionTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const exitTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (systemTransitionTimerRef.current) clearTimeout(systemTransitionTimerRef.current);
      if (exitTimerRef.current) clearTimeout(exitTimerRef.current);
    };
  }, []);

  const handleFitToScreen = useCallback(() => {
    if (!containerRef.current) return;
    const { clientWidth, clientHeight } = containerRef.current;
    const scaleX = (clientWidth - 80) / gridBoundingSize.width;
    const scaleY = (clientHeight - 80) / gridBoundingSize.height;
    const fitScale = Math.max(0.08, Math.min(1.4, Math.min(scaleX, scaleY)));
    setZoom(fitScale);
    setPan({
      x: (clientWidth - gridBoundingSize.width * fitScale) / 2,
      y: (clientHeight - gridBoundingSize.height * fitScale) / 2,
    });
  }, [gridBoundingSize, setZoom, setPan]);

  useEffect(() => {
    if (returnTransition && initialSelectedCoord) {
      const match = gridData.systems.find(
        (s) => s.coord === initialSelectedCoord || s.id === initialSelectedCoord
      );
      if (match && containerRef.current) {
        setSelectedSystem(match);
        setSelectedCoord(match.coord);
        const { clientWidth, clientHeight } = containerRef.current;
        const startZoom = 2.4;
        setZoom(startZoom);
        setPan({ x: clientWidth / 2 - match.x * startZoom, y: clientHeight / 2 - match.y * startZoom });
        setIsReturningFromSystem(true);

        const t1 = setTimeout(() => {
          const finalZoom = 0.52;
          setZoom(finalZoom);
          setPan({ x: clientWidth / 2 - match.x * finalZoom, y: clientHeight / 2 - match.y * finalZoom });
        }, 40);
        const t2 = setTimeout(() => setIsReturningFromSystem(false), 500);
        return () => {
          clearTimeout(t1);
          clearTimeout(t2);
        };
      }
    }
    handleFitToScreen();
  }, [returnTransition, initialSelectedCoord, gridData.systems, handleFitToScreen, setSelectedSystem, setSelectedCoord, setZoom, setPan]);

  const handleBackToGalaxyWithTransition = useCallback(
    (targetCoord?: string) => {
      if (!onBackToGalaxy || isExitingToGalaxy || isEnteringSystem) return;
      const safeCoord =
        typeof targetCoord === 'string' && targetCoord.trim().length > 0 ? targetCoord.trim() : config.coord;
      const reduced =
        typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      if (reduced) {
        onBackToGalaxy(safeCoord);
        return;
      }
      setIsExitingToGalaxy(true);
      if (exitTimerRef.current) clearTimeout(exitTimerRef.current);
      exitTimerRef.current = setTimeout(() => onBackToGalaxy(safeCoord), 350);
    },
    [onBackToGalaxy, isExitingToGalaxy, isEnteringSystem, config.coord]
  );

  const handleLaunchSystemGenerator = useCallback(
    (system: SectorHexSystem) => {
      if (isEnteringSystem) return;
      const systemEmpire = empireMap.get(system.id);
      const params: StarGenParams = {
        sysMass: system.mass,
        age: system.age,
        feh: system.metallicity,
        id: system.id,
        name: system.name,
        forcedMult: 'auto',
        sectorSeed: config.seed,
        sectorColumns: config.columns,
        sectorRows: config.rows,
        empireId: systemEmpire?.id || activeEmpire?.id,
      };
      if (system.sysResult && !universeCache.hasCachedSystem(system.id)) {
        universeCache.cacheLoadedSystem(system.id, system.sysResult);
        setCachedSystemCount(universeCache.getLoadedSystemCount());
      } else if (!system.sysResult && !universeCache.hasCachedSystem(system.id)) {
        void stargenApi.prefetchSystem(params);
      }
      const reduced =
        typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      if (reduced) {
        onLaunchStarGen(params, system.coord);
        return;
      }
      setIsEnteringSystem(true);
      setTransitionSystem(system);
      setSelectedSystem(system);
      setSelectedCoord(system.coord);
      if (containerRef.current) {
        const { clientWidth, clientHeight } = containerRef.current;
        const targetZoom = 3.2;
        setZoom(targetZoom);
        setPan({ x: clientWidth / 2 - system.x * targetZoom, y: clientHeight / 2 - system.y * targetZoom });
      }
      if (systemTransitionTimerRef.current) clearTimeout(systemTransitionTimerRef.current);
      systemTransitionTimerRef.current = setTimeout(() => onLaunchStarGen(params, system.coord), 180);
    },
    [isEnteringSystem, empireMap, config, activeEmpire, setCachedSystemCount, onLaunchStarGen, setSelectedSystem, setSelectedCoord, setZoom, setPan]
  );

  const zoomAtScreenPoint = useCallback((screenX: number, screenY: number, factor: number) => {
    setCamera((prev) => {
      const newZoom = Math.max(0.06, Math.min(2.8, prev.zoom * factor));
      if (newZoom === prev.zoom) return prev;
      const worldX = (screenX - prev.pan.x) / prev.zoom;
      const worldY = (screenY - prev.pan.y) / prev.zoom;
      return { zoom: newZoom, pan: { x: screenX - worldX * newZoom, y: screenY - worldY * newZoom } };
    });
  }, []);

  const handleMouseDown = (e: React.MouseEvent) => {
    if (e.button !== 0 || isEnteringSystem) return;
    setIsDragging(true);
    dragStartRef.current = { x: e.clientX, y: e.clientY };
    panStartRef.current = { ...pan };
  };

  const handleMouseMove = (e: React.MouseEvent) => {
    if (!isDragging || isEnteringSystem) return;
    setPan({
      x: panStartRef.current.x + (e.clientX - dragStartRef.current.x),
      y: panStartRef.current.y + (e.clientY - dragStartRef.current.y),
    });
  };

  const handleMouseUp = (e: React.MouseEvent) => {
    setIsDragging(false);
    if (!containerRef.current) return;
    const dx = e.clientX - dragStartRef.current.x;
    const dy = e.clientY - dragStartRef.current.y;
    if (Math.hypot(dx, dy) >= 6) return;

    const rect = containerRef.current.getBoundingClientRect();
    const worldX = (e.clientX - rect.left - pan.x) / zoom;
    const worldY = (e.clientY - rect.top - pan.y) / zoom;
    const padding = 60;
    const usableW = gridData.sectorWidth - padding * 2;
    const usableH = gridData.sectorHeight - padding * 2;
    const c = Math.min(config.columns, Math.max(1, Math.floor(((worldX - padding) / usableW) * config.columns) + 1));
    const r = Math.min(config.rows, Math.max(1, Math.floor(((worldY - padding) / usableH) * config.rows) + 1));
    const clickedCoord = formatHexCoord(c, r);
    const existing = gridData.systems.find((s) => s.coord === clickedCoord || Math.hypot(s.x - worldX, s.y - worldY) < 22);

    if (existing) {
      if (isMovingSystem && selectedSystem && selectedSystem.id !== existing.id) {
        toast({ tone: 'warn', title: `Hex ${clickedCoord} is already occupied by ${existing.name}` });
        setIsMovingSystem(false);
      } else {
        setSelectedSystem(existing);
        setSelectedCoord(existing.coord);
      }
    } else if (isMovingSystem && selectedSystem) {
      handleMoveSystem(selectedSystem, c, r);
    } else if (isSectorEditMode) {
      handlePlaceNewSystem(c, r);
    } else {
      setSelectedSystem(null);
      setSelectedCoord(clickedCoord);
    }
  };

  const wheelHandlerRef = useRef<(e: WheelEvent) => void>(() => {});
  wheelHandlerRef.current = (e: WheelEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (isExitingToGalaxy || isEnteringSystem) return;
    const dy = normalizeWheelDeltaY(e);
    if (dy === 0) return;
    if (dy > 0 && zoom <= 0.085 && onBackToGalaxy) {
      handleBackToGalaxyWithTransition();
      return;
    }
    if (dy < 0 && zoom >= 2.0 && containerRef.current) {
      const rect = containerRef.current.getBoundingClientRect();
      const wx = (e.clientX - rect.left - pan.x) / zoom;
      const wy = (e.clientY - rect.top - pan.y) / zoom;
      let candidate = hoveredSystem || selectedSystem;
      if (!candidate) {
        let minD = 140 * 140;
        for (const s of gridData.systems) {
          const d = (wx - s.x) ** 2 + (wy - s.y) ** 2;
          if (d < minD) { minD = d; candidate = s; }
        }
      }
      if (candidate) {
        handleLaunchSystemGenerator(candidate);
        return;
      }
    }
    const factor = dy < 0 ? 1.15 : 0.87;
    if (containerRef.current) {
      const rect = containerRef.current.getBoundingClientRect();
      zoomAtScreenPoint(e.clientX - rect.left, e.clientY - rect.top, factor);
    } else {
      setZoom((p) => Math.max(0.06, Math.min(2.8, p * factor)));
    }
  };

  useEffect(() => {
    if (!isActive2D) return;
    const el = containerRef.current;
    if (!el) return;
    const onNativeWheel = (e: WheelEvent) => wheelHandlerRef.current(e);
    el.addEventListener('wheel', onNativeWheel, { passive: false });
    return () => el.removeEventListener('wheel', onNativeWheel);
  }, [isActive2D]);

  const visibleSystems = useMemo(() => {
    if (isEnteringSystem && transitionSystem) {
      return gridData.systems.filter(
        (s) => Math.abs(s.x - transitionSystem.x) <= 800 && Math.abs(s.y - transitionSystem.y) <= 800
      );
    }
    const marginPx = 80;
    const minX = (-pan.x - marginPx) / zoom;
    const maxX = (containerSize.width - pan.x + marginPx) / zoom;
    const minY = (-pan.y - marginPx) / zoom;
    const maxY = (containerSize.height - pan.y + marginPx) / zoom;
    return gridData.systems.filter((s) => {
      const r = s.influenceRadius || 40;
      return s.x + r >= minX && s.x - r <= maxX && s.y + r >= minY && s.y - r <= maxY;
    });
  }, [gridData.systems, pan.x, pan.y, zoom, containerSize, isEnteringSystem, transitionSystem]);

  const visibleHyperlanes = useMemo(() => {
    if (!showHyperlanes || !gridData.hyperlanes?.length) return [];
    const marginPx = 80;
    const minX = (-pan.x - marginPx) / zoom;
    const maxX = (containerSize.width - pan.x + marginPx) / zoom;
    const minY = (-pan.y - marginPx) / zoom;
    const maxY = (containerSize.height - pan.y + marginPx) / zoom;
    return gridData.hyperlanes.filter(
      (l) => !(Math.max(l.x1, l.x2) < minX || Math.min(l.x1, l.x2) > maxX || Math.max(l.y1, l.y2) < minY || Math.min(l.y1, l.y2) > maxY)
    );
  }, [showHyperlanes, gridData.hyperlanes, pan.x, pan.y, zoom, containerSize]);

  return {
    containerRef, dragStartRef, zoom, pan, setZoom, setPan, isDragging,
    isEnteringSystem, transitionSystem, isReturningFromSystem, isExitingToGalaxy,
    visibleSystems, visibleHyperlanes, handleFitToScreen, handleBackToGalaxyWithTransition,
    handleLaunchSystemGenerator, zoomAtScreenPoint, handleMouseDown, handleMouseMove, handleMouseUp,
  };
}
