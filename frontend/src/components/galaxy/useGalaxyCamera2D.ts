import React, { useState, useMemo, useRef, useCallback, useEffect } from 'react';
import type { GalaxyConfig, GalaxyGridData, GalaxySectorHex } from '../../core/data/galaxyData';
import { getHexGridOverlayUrl } from '../../core/rendering/hexGridOverlayRenderer';
import { generateBlurredGalaxyBackground } from '../../core/rendering/galaxyBackdropRenderer';
import { getAdjacentHexCoords } from '../sector/generation/adjacentSectorsGen';
import { normalizeWheelDeltaY } from '../../core/rendering/TrackpadOrbitControls';

export interface UseGalaxyCamera2DOptions {
  config: GalaxyConfig;
  galaxyData: GalaxyGridData;
  sectorByCoordMap: Map<string, GalaxySectorHex>;
  selectedSector: GalaxySectorHex | null;
  setSelectedSector: (s: GalaxySectorHex | null) => void;
  hoveredSector: GalaxySectorHex | null;
  initialSelectedCoord?: string | null;
  returnTransition?: boolean;
  bgImageUrl: string | null;
  customSectorNames: Record<string, string>;
  onSelectSector: (sector: GalaxySectorHex, adjacentSectors?: GalaxySectorHex[]) => void;
  isActive2D?: boolean;
}

export function useGalaxyCamera2D({
  config,
  galaxyData,
  sectorByCoordMap,
  selectedSector,
  setSelectedSector,
  hoveredSector,
  initialSelectedCoord,
  returnTransition,
  bgImageUrl,
  customSectorNames,
  onSelectSector,
  isActive2D = true,
}: UseGalaxyCamera2DOptions) {
  const hexRadius = 26;
  const hexWidth = Math.sqrt(3) * hexRadius;
  const hexHeight = 2 * hexRadius;
  const colSpacing = hexWidth;
  const rowSpacing = 1.5 * hexRadius;

  const getHexCenter = useCallback(
    (col: number, row: number) => {
      const xOffset = row % 2 === 1 ? hexWidth * 0.5 : 0;
      const cx = (col - 1) * colSpacing + hexRadius + xOffset + 40;
      const cy = (row - 1) * rowSpacing + hexRadius + 40;
      return { cx, cy };
    },
    [colSpacing, rowSpacing, hexRadius, hexWidth]
  );

  const hexPoints = useMemo(() => {
    const pts: string[] = [];
    for (let i = 0; i < 6; i++) {
      const angle = (Math.PI / 180) * (60 * i - 30);
      pts.push(`${(hexRadius * Math.cos(angle)).toFixed(2)},${(hexRadius * Math.sin(angle)).toFixed(2)}`);
    }
    return pts.join(' ');
  }, [hexRadius]);

  const hexGridOverlayUrl = useMemo(
    () =>
      getHexGridOverlayUrl({
        columns: config.columns,
        rows: config.rows,
        hexRadius,
        padding: 40,
      }),
    [config.columns, config.rows, hexRadius]
  );

  const [proceduralBgUrl, setProceduralBgUrl] = useState<string | null>(null);
  useEffect(() => {
    if (bgImageUrl) {
      setProceduralBgUrl(null);
      return;
    }
    setProceduralBgUrl(
      generateBlurredGalaxyBackground(
        galaxyData.sectors,
        config.columns,
        config.rows,
        colSpacing,
        rowSpacing,
        hexRadius,
        hexWidth,
        30
      )
    );
  }, [galaxyData, bgImageUrl, config.columns, config.rows, colSpacing, rowSpacing, hexRadius, hexWidth]);

  const activeBgUrl = bgImageUrl || proceduralBgUrl;

  const gridBoundingSize = useMemo(() => {
    const totalW = config.columns * colSpacing + hexWidth + 80;
    const totalH = config.rows * rowSpacing + hexHeight + 80;
    return { width: Math.max(900, totalW), height: Math.max(700, totalH) };
  }, [config.columns, config.rows, colSpacing, rowSpacing, hexWidth, hexHeight]);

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

  const [{ zoom, pan }, setCamera] = useState<{ zoom: number; pan: { x: number; y: number } }>({
    zoom: 0.48,
    pan: { x: 0, y: 0 },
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
  const [isEnteringSector, setIsEnteringSector] = useState(false);
  const [transitionSector, setTransitionSector] = useState<GalaxySectorHex | null>(null);
  const [isReturningFromSector, setIsReturningFromSector] = useState(false);
  const transitionTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (transitionTimerRef.current) clearTimeout(transitionTimerRef.current);
    };
  }, []);

  const handleFitGalaxy = useCallback(() => {
    if (!containerRef.current) return;
    const { clientWidth, clientHeight } = containerRef.current;
    const scaleX = (clientWidth - 80) / gridBoundingSize.width;
    const scaleY = (clientHeight - 80) / gridBoundingSize.height;
    const fitScale = Math.max(0.12, Math.min(1.2, Math.min(scaleX, scaleY)));
    setZoom(fitScale);
    setPan({
      x: (clientWidth - gridBoundingSize.width * fitScale) / 2,
      y: (clientHeight - gridBoundingSize.height * fitScale) / 2,
    });
  }, [gridBoundingSize, setZoom, setPan]);

  useEffect(() => {
    if (returnTransition && initialSelectedCoord) {
      const match = sectorByCoordMap.get(initialSelectedCoord);
      if (match && containerRef.current) {
        setSelectedSector(match);
        const { clientWidth, clientHeight } = containerRef.current;
        const { cx, cy } = getHexCenter(match.col, match.row);
        setIsReturningFromSector(true);
        const startZoom = 1.35;
        setZoom(startZoom);
        setPan({ x: clientWidth / 2 - cx * startZoom, y: clientHeight / 2 - cy * startZoom });

        const t1 = setTimeout(() => {
          const finalZoom = 0.58;
          setZoom(finalZoom);
          setPan({ x: clientWidth / 2 - cx * finalZoom, y: clientHeight / 2 - cy * finalZoom });
        }, 40);
        const t2 = setTimeout(() => setIsReturningFromSector(false), 500);
        return () => {
          clearTimeout(t1);
          clearTimeout(t2);
        };
      }
    } else {
      handleFitGalaxy();
    }
  }, [returnTransition, initialSelectedCoord, sectorByCoordMap, getHexCenter, handleFitGalaxy, setSelectedSector, setZoom, setPan]);

  const findSectorNearWorldPos = useCallback(
    (worldX: number, worldY: number): GalaxySectorHex | null => {
      const approxRow = Math.round((worldY - 40 - hexRadius) / rowSpacing) + 1;
      let closest: GalaxySectorHex | null = null;
      let minDistSq = Infinity;
      for (let r = Math.max(1, approxRow - 2); r <= Math.min(config.rows, approxRow + 2); r++) {
        const xOffset = r % 2 === 1 ? hexWidth * 0.5 : 0;
        const approxCol = Math.round((worldX - 40 - hexRadius - xOffset) / colSpacing) + 1;
        for (let c = Math.max(1, approxCol - 2); c <= Math.min(config.columns, approxCol + 2); c++) {
          const { cx, cy } = getHexCenter(c, r);
          const dSq = (worldX - cx) ** 2 + (worldY - cy) ** 2;
          if (dSq < minDistSq) {
            minDistSq = dSq;
            const coordKey = `${String(c).padStart(2, '0')}${String(r).padStart(2, '0')}`;
            const match = sectorByCoordMap.get(coordKey);
            if (match) closest = match;
          }
        }
      }
      return closest;
    },
    [config.rows, config.columns, hexRadius, rowSpacing, hexWidth, colSpacing, getHexCenter, sectorByCoordMap]
  );

  const handleTriggerEnterSector = useCallback(
    (sector: GalaxySectorHex) => {
      if (isEnteringSector) return;
      const customName = customSectorNames[sector.coord] || sector.name;
      const payload = { ...sector, name: customName };
      const adjCoords = getAdjacentHexCoords(sector.col, sector.row, config.columns, config.rows);
      const adjacentSectors: GalaxySectorHex[] = [];
      for (const a of adjCoords) {
        const key = `${String(a.col).padStart(2, '0')}${String(a.row).padStart(2, '0')}`;
        const match = sectorByCoordMap.get(key);
        if (match) adjacentSectors.push(match);
      }
      const reduced =
        typeof window !== 'undefined' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      if (reduced) {
        onSelectSector(payload, adjacentSectors);
        return;
      }
      setIsEnteringSector(true);
      setTransitionSector(payload);
      setSelectedSector(payload);
      if (containerRef.current) {
        const { clientWidth, clientHeight } = containerRef.current;
        const { cx, cy } = getHexCenter(sector.col, sector.row);
        const targetZoom = 3.6;
        setZoom(targetZoom);
        setPan({ x: clientWidth / 2 - cx * targetZoom, y: clientHeight / 2 - cy * targetZoom });
      }
      if (transitionTimerRef.current) clearTimeout(transitionTimerRef.current);
      transitionTimerRef.current = setTimeout(() => onSelectSector(payload, adjacentSectors), 450);
    },
    [isEnteringSector, customSectorNames, config.columns, config.rows, sectorByCoordMap, onSelectSector, setSelectedSector, getHexCenter, setZoom, setPan]
  );

  const zoomAtScreenPoint = useCallback((screenX: number, screenY: number, factor: number) => {
    setCamera((prev) => {
      const newZoom = Math.max(0.08, Math.min(2.5, prev.zoom * factor));
      if (newZoom === prev.zoom) return prev;
      const worldX = (screenX - prev.pan.x) / prev.zoom;
      const worldY = (screenY - prev.pan.y) / prev.zoom;
      return { zoom: newZoom, pan: { x: screenX - worldX * newZoom, y: screenY - worldY * newZoom } };
    });
  }, []);

  const handleMouseDown = (e: React.MouseEvent) => {
    if (e.button !== 0 || isEnteringSector) return;
    setIsDragging(true);
    dragStartRef.current = { x: e.clientX, y: e.clientY };
    panStartRef.current = { ...pan };
  };

  const handleMouseMove = (e: React.MouseEvent) => {
    if (!isDragging || isEnteringSector) return;
    setPan({
      x: panStartRef.current.x + (e.clientX - dragStartRef.current.x),
      y: panStartRef.current.y + (e.clientY - dragStartRef.current.y),
    });
  };

  const handleMouseUp = () => setIsDragging(false);

  const wheelHandlerRef = useRef<(e: WheelEvent) => void>(() => {});
  wheelHandlerRef.current = (e: WheelEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (isEnteringSector) return;
    const dy = normalizeWheelDeltaY(e);
    if (dy === 0) return;
    if (dy < 0 && zoom >= 2.05) {
      let candidate = hoveredSector;
      if (!candidate && containerRef.current) {
        const rect = containerRef.current.getBoundingClientRect();
        candidate = findSectorNearWorldPos(
          (e.clientX - rect.left - pan.x) / zoom,
          (e.clientY - rect.top - pan.y) / zoom
        );
      }
      candidate =
        candidate ||
        selectedSector ||
        galaxyData.sectors.find((s) => s.col === 25 && s.row === 25) ||
        galaxyData.sectors[0] ||
        null;
      if (candidate) {
        handleTriggerEnterSector(candidate);
        return;
      }
    }
    const factor = dy < 0 ? 1.15 : 0.87;
    if (containerRef.current) {
      const rect = containerRef.current.getBoundingClientRect();
      zoomAtScreenPoint(e.clientX - rect.left, e.clientY - rect.top, factor);
    } else {
      setZoom((prev) => Math.max(0.08, Math.min(2.5, prev * factor)));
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

  const visibleSectors = useMemo(() => {
    if (isEnteringSector && transitionSector) {
      return galaxyData.sectors.filter(
        (s) =>
          s.col >= transitionSector.col - 4 &&
          s.col <= transitionSector.col + 4 &&
          s.row >= transitionSector.row - 4 &&
          s.row <= transitionSector.row + 4
      );
    }
    const minX = -pan.x / zoom;
    const maxX = (containerSize.width - pan.x) / zoom;
    const minY = -pan.y / zoom;
    const maxY = (containerSize.height - pan.y) / zoom;
    const minCol = Math.max(1, Math.floor((minX - 40) / colSpacing) - 2);
    const maxCol = Math.min(config.columns, Math.ceil((maxX - 40) / colSpacing) + 2);
    const minRow = Math.max(1, Math.floor((minY - 40) / rowSpacing) - 2);
    const maxRow = Math.min(config.rows, Math.ceil((maxY - 40) / rowSpacing) + 2);
    return galaxyData.sectors.filter(
      (s) => s.col >= minCol && s.col <= maxCol && s.row >= minRow && s.row <= maxRow
    );
  }, [isEnteringSector, transitionSector, galaxyData.sectors, config.columns, config.rows, pan.x, pan.y, zoom, containerSize, colSpacing, rowSpacing]);

  return {
    hexRadius,
    hexWidth,
    hexHeight,
    colSpacing,
    rowSpacing,
    getHexCenter,
    hexPoints,
    hexGridOverlayUrl,
    activeBgUrl,
    gridBoundingSize,
    containerRef,
    zoom,
    pan,
    setZoom,
    setPan,
    isDragging,
    isEnteringSector,
    transitionSector,
    isReturningFromSector,
    visibleSectors,
    handleFitGalaxy,
    handleTriggerEnterSector,
    zoomAtScreenPoint,
    handleMouseDown,
    handleMouseMove,
    handleMouseUp,
  };
}
