/**
 * Zook Astro: Early Space Age — Optional "Space SimCity" Direct 3D Surface View
 *
 * Wraps the existing Stage 5 WebGPU `TerrainViewportCanvas` directly (zero duplicated
 * terrain/planet math) with an Edit Mode overlay driven by the unified `SurfacePin`
 * and `SurfaceRoadStroke` models:
 *   - Hub anchors (`Dome Core`, `Spaceport`, `Downtown Seed`) — double-click to place 3D model
 *   - Rural/zone paintbrushes (`Suburbs`, `Agriculture`, `Solar Array`, `Mining Rig`) — drag-to-paint
 *   - Manual `Road` tool (`Highway`, `Arterial`, `Tube/Corridor`) — click waypoints with snap-to-pin & live 3D preview
 *   - `Auto-Expand` button that builds around `isManual` / `locked` pins without overwriting them
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  Crosshair,
  Eye,
  Lock,
  Pencil,
  Route,
  Sparkles,
  Trash2,
  Unlock,
  X,
} from 'lucide-react';
import { Button } from '../../components/ui/Button';
import { cx } from '../../core/utils/cx';
import {
  buildPlanetParamsForBody,
  derivePlanetVisualPalette,
  TerrainViewportCanvas,
  type TerrainViewportCanvasHandle,
} from '../../core/rendering/webgpu/planetGen';
import { compressSurfaceRadiusM } from '../../core/rendering/webgpu/planetGen/terrainFloatingOrigin';
import type { RealisticPlanetBody } from '../../core/data/starSystemData';
import {
  createFieldContext,
  dirToLatLonDeg,
  normalizeDir3,
} from '../sim/planetFieldSampler';
import {
  buildSurfacePinRoadNetwork,
  scorePinSuitability,
  SURFACE_PIN_CATALOG,
  SURFACE_PIN_LIST,
  surfacePinsToCityPoints,
} from '../sim/surfacePins';
import type {
  GameState,
  SurfacePinKind,
  SurfaceRoadKind,
  VoronoiCell,
  WorldBody,
} from '../sim/types';

export interface DirectTerrainEditViewProps {
  state: GameState;
  body: WorldBody;
  cell: VoronoiCell;
  onPlaceManualPin: (
    bodyId: string,
    cellId: string,
    kind: SurfacePinKind,
    localDir: [number, number, number],
    radiusRad: number
  ) => void;
  onAutoPlacePin: (bodyId: string, cellId: string, kind: SurfacePinKind) => void;
  onTogglePinLock: (bodyId: string, cellId: string, pinId: string) => void;
  onRemovePin: (bodyId: string, cellId: string, pinId: string) => void;
  onAddManualRoad: (
    bodyId: string,
    cellId: string,
    points: [number, number, number][],
    roadType: SurfaceRoadKind,
    widthM: number
  ) => void;
  onRemoveManualRoad: (bodyId: string, cellId: string, roadId: string) => void;
  onExit: () => void;
}

type TerrainEditTool = SurfacePinKind | 'road_tool';

const BRUSH_SIZES: ReadonlyArray<{ id: 'S' | 'M' | 'L'; mult: number }> = [
  { id: 'S', mult: 0.72 },
  { id: 'M', mult: 1.0 },
  { id: 'L', mult: 1.4 },
];

const ROAD_KINDS: ReadonlyArray<{ id: SurfaceRoadKind; short: string; label: string; widthM: number }> = [
  { id: 'highway', short: 'Hwy', label: 'Highway', widthM: 18 },
  { id: 'arterial', short: 'Road', label: 'Arterial', widthM: 11 },
  { id: 'corridor', short: 'Tube', label: 'Pressurized Tube', widthM: 15 },
];

function dot3(a: readonly [number, number, number], b: readonly [number, number, number]): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

function angularDistRad(
  a: readonly [number, number, number],
  b: readonly [number, number, number]
): number {
  return Math.acos(Math.max(-1, Math.min(1, dot3(a, b))));
}

export function DirectTerrainEditView({
  state,
  body,
  cell,
  onPlaceManualPin,
  onAutoPlacePin,
  onTogglePinLock,
  onRemovePin,
  onAddManualRoad,
  onRemoveManualRoad,
  onExit,
}: DirectTerrainEditViewProps) {
  const terrainCanvasRef = useRef<TerrainViewportCanvasHandle | null>(null);
  const pointerDownPosRef = useRef<{ x: number; y: number; button: number } | null>(null);
  const isPaintingRef = useRef(false);
  const lastPaintDirRef = useRef<[number, number, number] | null>(null);

  const [cameraMode, setCameraMode] = useState<'overview' | 'first-person'>('overview');
  const [editMode, setEditMode] = useState(true);
  const [activeTool, setActiveTool] = useState<TerrainEditTool>('dome_core');
  const [brushMult, setBrushMult] = useState<number>(1.0);
  const [roadKind, setRoadKind] = useState<SurfaceRoadKind>(() =>
    body.pressureBar < 0.35 || cell.isIce ? 'corridor' : 'highway'
  );
  const [draftRoadPoints, setDraftRoadPoints] = useState<[number, number, number][]>([]);
  const [cursorInfo, setCursorInfo] = useState<{
    x: number;
    y: number;
    dir: [number, number, number];
  } | null>(null);

  const player = state.factions.find((f) => f.isPlayer)!;
  const isOwner = cell.ownerFactionId === player.id;

  const isRoadTool = activeTool === 'road_tool';
  const isBiomePaintTool =
    activeTool === 'agriculture_brush' ||
    activeTool === 'solar_brush' ||
    activeTool === 'mining_rig' ||
    activeTool === 'suburbs_brush';
  const selectedPinKind: SurfacePinKind = isRoadTool ? 'dome_core' : activeTool;

  const source = useMemo(() => {
    const zone = state.starSystem.zones[body.sourceZoneIdx] ?? state.starSystem.zones[0];
    const rawBody = zone?.bodies[body.sourceBodyIdx];
    const planet = (rawBody && rawBody.kind === 'planet'
      ? rawBody
      : zone?.bodies.find((b): b is RealisticPlanetBody => b.kind === 'planet'))!;
    const moon =
      body.sourceMoonIdx !== undefined ? planet?.moons[body.sourceMoonIdx] ?? null : null;
    const stars = state.starSystem.hierarchy.stars;
    return { planet, moon, zone, stars };
  }, [state.starSystem, body.sourceZoneIdx, body.sourceBodyIdx, body.sourceMoonIdx]);

  const planetParams = useMemo(
    () => buildPlanetParamsForBody(source.planet, source.moon, source.zone, source.stars),
    [source]
  );
  const visualPalette = useMemo(
    () => derivePlanetVisualPalette(source.planet, source.moon, source.zone, source.stars),
    [source]
  );
  const fieldCtx = useMemo(() => createFieldContext(body, state.seed), [body, state.seed]);

  const resolvedR = useMemo(
    () =>
      compressSurfaceRadiusM(
        source.moon
          ? (source.moon.radiusKm || 1737) * 1000
          : Math.max(0.2, source.planet.radiusEarth || 1.0) * 6_371_000
      ),
    [source.moon, source.planet]
  );

  const pins = cell.surfacePins ?? [];
  const roads = cell.surfaceRoads ?? [];
  const activeSpec = SURFACE_PIN_CATALOG[selectedPinKind];
  const activeRoadSpec = ROAD_KINDS.find((r) => r.id === roadKind) ?? ROAD_KINDS[0];
  const radiusRad =
    (activeSpec.defaultRadiusM * (isBiomePaintTool ? brushMult : 1.0)) /
    Math.max(1000, terrainCanvasRef.current?.getResolvedRadiusM() ?? resolvedR);

  const snapDirToNearestPin = useCallback(
    (dir: [number, number, number]): { dir: [number, number, number]; snappedLabel: string | null } => {
      const snapMaxRad = 360 / Math.max(1000, resolvedR);
      let bestDir = dir;
      let bestLabel: string | null = null;
      let bestDist = snapMaxRad;
      for (const p of pins) {
        const d = angularDistRad(dir, p.localDir);
        if (d <= bestDist) {
          bestDist = d;
          bestDir = p.localDir;
          bestLabel = SURFACE_PIN_CATALOG[p.kind].label;
        }
      }
      return { dir: bestDir, snappedLabel: bestLabel };
    },
    [pins, resolvedR]
  );

  const snappedCursor = useMemo(() => {
    if (!cursorInfo || !isRoadTool) return null;
    return snapDirToNearestPin(cursorInfo.dir);
  }, [cursorInfo, isRoadTool, snapDirToNearestPin]);

  const roadNet = useMemo(() => {
    const rawSites = surfacePinsToCityPoints(body, [cell], { resolvedRadiusM: resolvedR });
    const previewRoad =
      isRoadTool && draftRoadPoints.length >= 1 && snappedCursor
        ? {
            points: [...draftRoadPoints, snappedCursor.dir],
            roadType: roadKind,
            widthM: activeRoadSpec.widthM,
          }
        : null;
    return buildSurfacePinRoadNetwork(
      body,
      cell,
      rawSites,
      resolvedR,
      planetParams.planetSeed,
      previewRoad
    );
  }, [
    body,
    cell,
    resolvedR,
    planetParams.planetSeed,
    isRoadTool,
    draftRoadPoints,
    snappedCursor,
    roadKind,
    activeRoadSpec.widthM,
  ]);

  const hoveredEval = useMemo(() => {
    if (!cursorInfo || !editMode || isRoadTool) return null;
    return scorePinSuitability(cursorInfo.dir, selectedPinKind, cell, body, fieldCtx);
  }, [cursorInfo, editMode, isRoadTool, selectedPinKind, cell, body, fieldCtx]);

  const pickTerrainDir = (clientX: number, clientY: number): [number, number, number] => {
    const picked = terrainCanvasRef.current?.pickScreenToDir(clientX, clientY);
    if (picked) return picked;
    const center = terrainCanvasRef.current?.getCenterDir();
    if (center) return center;
    return normalizeDir3(cell.localDir ?? cell.dir);
  };

  const commitPinAtDir = (dir: [number, number, number]) => {
    if (!isOwner || isRoadTool) return;
    const ev = scorePinSuitability(dir, selectedPinKind, cell, body, fieldCtx);
    if (ev.suitable) {
      onPlaceManualPin(body.id, cell.id, selectedPinKind, dir, radiusRad);
    }
  };

  const commitRoadPoints = useCallback(
    (pts: [number, number, number][]) => {
      if (!isOwner || pts.length < 2) {
        setDraftRoadPoints([]);
        return;
      }
      onAddManualRoad(body.id, cell.id, pts, roadKind, activeRoadSpec.widthM);
      setDraftRoadPoints([]);
    },
    [isOwner, onAddManualRoad, body.id, cell.id, roadKind, activeRoadSpec.widthM]
  );

  // Cancel active road draft on Escape (without exiting 3D Surface View), finish on Enter
  useEffect(() => {
    if (draftRoadPoints.length === 0) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setDraftRoadPoints([]);
      } else if (e.key === 'Enter') {
        e.preventDefault();
        e.stopPropagation();
        if (draftRoadPoints.length >= 2) {
          commitRoadPoints(draftRoadPoints);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown, { capture: true });
    return () => window.removeEventListener('keydown', onKeyDown, { capture: true });
  }, [draftRoadPoints, commitRoadPoints]);

  const stopPainting = () => {
    isPaintingRef.current = false;
    lastPaintDirRef.current = null;
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-[#02050c] overflow-hidden select-none"
      data-road-draft-active={draftRoadPoints.length > 0 ? 'true' : undefined}
      onContextMenu={(e) => e.preventDefault()}
    >
      {/* Unified Stage 5 WebGPU Continuous WGSL Terrain Renderer */}
      <div
        className={cx('absolute inset-0', editMode && isOwner ? 'cursor-crosshair' : 'cursor-grab')}
        onPointerDown={(e) => {
          pointerDownPosRef.current = { x: e.clientX, y: e.clientY, button: e.button };
          if (!editMode || !isOwner || !isBiomePaintTool) return;
          if (e.button !== 0 || e.shiftKey) return;
          const target = e.target as HTMLElement;
          if (target.closest('[data-terrain-hud]')) return;
          isPaintingRef.current = true;
          const dir = pickTerrainDir(e.clientX, e.clientY);
          lastPaintDirRef.current = dir;
          commitPinAtDir(dir);
        }}
        onPointerMove={(e) => {
          if (!editMode) return;
          const dir = pickTerrainDir(e.clientX, e.clientY);
          setCursorInfo({ x: e.clientX, y: e.clientY, dir });
          if (isPaintingRef.current && isBiomePaintTool && isOwner) {
            const minStepRad = Math.max(radiusRad * 0.65, 220 / Math.max(1000, resolvedR));
            if (!lastPaintDirRef.current || angularDistRad(dir, lastPaintDirRef.current) >= minStepRad) {
              lastPaintDirRef.current = dir;
              commitPinAtDir(dir);
            }
          }
        }}
        onPointerUp={(e) => {
          stopPainting();
          // Short right-click finishes an active Road Tool polyline
          if (editMode && isOwner && isRoadTool && e.button === 2 && draftRoadPoints.length >= 2) {
            const down = pointerDownPosRef.current;
            if (down && Math.hypot(e.clientX - down.x, e.clientY - down.y) < 5) {
              commitRoadPoints(draftRoadPoints);
            }
          }
        }}
        onPointerCancel={stopPainting}
        onMouseLeave={() => {
          stopPainting();
          setCursorInfo(null);
        }}
        onClick={(e) => {
          if (!editMode || !isOwner || !isRoadTool) return;
          const target = e.target as HTMLElement;
          if (target.closest('[data-terrain-hud]')) return;
          const down = pointerDownPosRef.current;
          if (down && Math.hypot(e.clientX - down.x, e.clientY - down.y) >= 5) return;
          const rawDir = pickTerrainDir(e.clientX, e.clientY);
          const { dir } = snapDirToNearestPin(rawDir);
          const dupMinRad = 25 / Math.max(1000, resolvedR);
          setDraftRoadPoints((prev) => {
            if (prev.length > 0 && angularDistRad(prev[prev.length - 1], dir) < dupMinRad) {
              return prev;
            }
            return [...prev, dir];
          });
        }}
        onDoubleClick={(e) => {
          if (!editMode || !isOwner || isBiomePaintTool) return;
          const target = e.target as HTMLElement;
          if (target.closest('[data-terrain-hud]')) return;
          e.preventDefault();
          const rawDir = pickTerrainDir(e.clientX, e.clientY);
          if (isRoadTool) {
            const { dir } = snapDirToNearestPin(rawDir);
            const dupMinRad = 25 / Math.max(1000, resolvedR);
            const finalPts =
              draftRoadPoints.length > 0 && angularDistRad(draftRoadPoints[draftRoadPoints.length - 1], dir) < dupMinRad
                ? draftRoadPoints
                : [...draftRoadPoints, dir];
            commitRoadPoints(finalPts);
            return;
          }
          commitPinAtDir(rawDir);
        }}
      >
        <TerrainViewportCanvas
          ref={terrainCanvasRef}
          planet={source.planet}
          moon={source.moon}
          params={planetParams}
          palette={visualPalette}
          skyZenithHex={body.pressureBar > 0.08 ? '#0a1f3d' : '#02040a'}
          skyHorizonHex={body.pressureBar > 0.08 ? '#6da0d4' : '#121824'}
          cloudCoverage={body.pressureBar > 0.15 ? 0.3 : 0}
          initialCoords={{ lat: cell.lat, lon: cell.lon }}
          initialOrbitDistM={2200}
          cameraMode={cameraMode}
          pressureBar={body.pressureBar}
          colonyDesignation="Colony"
          colonyPopulation={Math.max(
            1e6,
            pins.reduce((sum, p) => sum + p.deltaPopCap, 0)
          )}
          colonyTechLevel={0.65}
          empireColor={player.colorHex}
          citySites={roadNet.citySites}
          roadSegments={roadNet.roadSegments}
          interCityRoadCount={roadNet.interCityRoadCount}
          disableLeftDrag={editMode && isOwner && isBiomePaintTool}
          active
          className="w-full h-full block"
        />
      </div>

      {/* Live Cursor Reticle & Floating Delta / Road Snap Tooltip */}
      {editMode && isOwner && cursorInfo && (isRoadTool ? snappedCursor : hoveredEval) && (
        <div
          className="pointer-events-none fixed z-[60]"
          style={{ left: cursorInfo.x, top: cursorInfo.y }}
        >
          {isRoadTool && snappedCursor ? (
            <>
              <div
                className={cx(
                  '-translate-x-1/2 -translate-y-1/2 rounded-full border-2',
                  snappedCursor.snappedLabel
                    ? 'border-accent bg-accent/25'
                    : 'border-amber-400 bg-amber-400/20'
                )}
                style={{ width: snappedCursor.snappedLabel ? 28 : 20, height: snappedCursor.snappedLabel ? 28 : 20 }}
              />
              <div className="ml-6 -mt-8 px-2 py-1 rounded-sm border border-rim bg-[rgb(6_10_18/0.92)] font-mono text-[9.5px] whitespace-nowrap shadow-zk-2">
                <div className="text-amber-300 font-semibold">
                  Road ({activeRoadSpec.label})
                  {snappedCursor.snappedLabel && (
                    <span className="text-accent ml-1.5">· Snap: {snappedCursor.snappedLabel}</span>
                  )}
                </div>
                <div className="text-[8.5px] text-ink-3 mt-0.5">
                  {draftRoadPoints.length === 0
                    ? 'Click to start road'
                    : `${draftRoadPoints.length} pts · Click next, dbl-click/Enter to finish`}
                </div>
              </div>
            </>
          ) : hoveredEval ? (
            <>
              <div
                className={cx(
                  '-translate-x-1/2 -translate-y-1/2 rounded-full border-2 transition-colors',
                  hoveredEval.suitable ? 'border-ok bg-ok/20' : 'border-danger bg-danger/25'
                )}
                style={{
                  width: isBiomePaintTool ? Math.round(52 * brushMult) : 34,
                  height: isBiomePaintTool ? Math.round(52 * brushMult) : 34,
                }}
              />
              <div className="ml-6 -mt-8 px-2 py-1 rounded-sm border border-rim bg-[rgb(6_10_18/0.92)] font-mono text-[9.5px] whitespace-nowrap shadow-zk-2">
                <div className={hoveredEval.suitable ? 'text-ok font-semibold' : 'text-danger font-semibold'}>
                  {activeSpec.label} · {hoveredEval.reason}
                </div>
                <div className="flex items-center gap-2 text-ink-2 mt-0.5">
                  <span className={hoveredEval.deltaMW >= 0 ? 'text-ok' : 'text-warn'}>
                    {hoveredEval.deltaMW >= 0 ? '+' : ''}{hoveredEval.deltaMW} MW
                  </span>
                  <span className="text-signal">+{Math.round(hoveredEval.deltaPopCap / 1000)}k cap</span>
                  <span className="text-ink-3">upkeep {hoveredEval.deltaUpkeep}</span>
                </div>
                {hoveredEval.suitable && (
                  <div className="text-[8.5px] text-ink-3 mt-0.5">
                    {isBiomePaintTool
                      ? 'Hold left-click & drag to paint'
                      : 'Double-click to place 3D model'}
                  </div>
                )}
              </div>
            </>
          ) : null}
        </div>
      )}

      {/* Top Bar */}
      <div
        data-terrain-hud
        className="fixed top-3 inset-x-3 z-[55] flex items-center justify-between gap-2 pointer-events-none"
      >
        <div className="pointer-events-auto zk-glass flex items-center gap-2 px-2.5 py-1.5 rounded-md border border-rim bg-[rgb(6_10_18/0.86)] backdrop-blur-md">
          <Button size="xs" variant="secondary" icon={<ArrowLeft className="size-3.5" />} onClick={onExit}>
            Exit to Planet (Esc)
          </Button>
          <div className="w-px h-4 bg-line" />
          <div className="min-w-0">
            <div className="font-display text-[13px] font-semibold text-ink leading-tight">
              {cell.name}
            </div>
            <div className="font-mono text-[9px] text-ink-3 uppercase">
              {body.name} · {cell.isIce ? 'Icecap' : 'Land'} · {pins.length} Pins · {roads.length} Roads
            </div>
          </div>
        </div>

        <div className="pointer-events-auto zk-glass flex items-center gap-1 p-1 rounded-md border border-rim bg-[rgb(6_10_18/0.86)] backdrop-blur-md">
          <Button
            size="xs"
            variant={cameraMode === 'overview' ? 'accent' : 'ghost'}
            icon={<Eye className="size-3" />}
            onClick={() => setCameraMode('overview')}
          >
            Overview
          </Button>
          <Button
            size="xs"
            variant={cameraMode === 'first-person' ? 'accent' : 'ghost'}
            onClick={() => setCameraMode('first-person')}
          >
            Walk
          </Button>
          <div className="w-px h-4 bg-line mx-0.5" />
          <Button
            size="xs"
            variant={editMode ? 'primary' : 'ghost'}
            icon={<Pencil className="size-3" />}
            onClick={() => setEditMode((v) => !v)}
          >
            {editMode ? 'Edit ON' : 'Edit OFF'}
          </Button>
        </div>
      </div>

      {/* Left Compact Sidebar: Placed Pins & Drawn Roads */}
      {(pins.length > 0 || roads.length > 0) && (
        <div
          data-terrain-hud
          className="fixed left-3 top-16 z-[55] w-[228px] max-h-[60vh] overflow-y-auto zk-glass rounded-md border border-rim bg-[rgb(6_10_18/0.84)] backdrop-blur-md p-2 flex flex-col gap-1.5"
        >
          {pins.length > 0 && (
            <div className="flex flex-col gap-1">
              <div className="font-mono text-[8.5px] uppercase text-ink-3 tracking-wider px-1">
                Placed Pins ({pins.length})
              </div>
              {pins.map((p) => {
                const spec = SURFACE_PIN_CATALOG[p.kind];
                const ll = dirToLatLonDeg(p.localDir);
                return (
                  <div
                    key={p.id}
                    className="flex items-center justify-between gap-1.5 px-1.5 py-1 rounded-xs border border-line bg-fill-1 text-[9.5px] font-mono"
                  >
                    <button
                      type="button"
                      title="Focus camera on pin"
                      onClick={() => terrainCanvasRef.current?.focusOnDir(p.localDir, 1800)}
                      className="min-w-0 text-left cursor-pointer hover:opacity-80 transition-opacity"
                    >
                      <div className="flex items-center gap-1 text-ink truncate">
                        <span className="size-2 rounded-full shrink-0" style={{ backgroundColor: spec.accentHex }} />
                        <span className="truncate">{spec.shortLabel}</span>
                        {p.isManual && (
                          <span className="text-[8px] px-1 rounded-xs bg-accent/20 text-accent uppercase">Man</span>
                        )}
                      </div>
                      <div className="text-[8px] text-ink-3">
                        {ll.latDeg.toFixed(1)}°, {ll.lonDeg.toFixed(1)}°
                      </div>
                    </button>
                    {isOwner && (
                      <div className="flex items-center gap-0.5 shrink-0">
                        <button
                          type="button"
                          title={p.locked ? 'Unlock pin (allow auto-overwrite)' : 'Lock pin'}
                          onClick={() => onTogglePinLock(body.id, cell.id, p.id)}
                          className="size-5 rounded-xs flex items-center justify-center text-ink-3 hover:text-ink hover:bg-fill-2 cursor-pointer"
                        >
                          {p.locked ? <Lock className="size-2.5 text-accent" /> : <Unlock className="size-2.5" />}
                        </button>
                        <button
                          type="button"
                          title="Remove pin"
                          onClick={() => onRemovePin(body.id, cell.id, p.id)}
                          className="size-5 rounded-xs flex items-center justify-center text-ink-3 hover:text-danger hover:bg-danger/15 cursor-pointer"
                        >
                          <Trash2 className="size-2.5" />
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {roads.length > 0 && (
            <div className="flex flex-col gap-1 pt-1 border-t border-line">
              <div className="font-mono text-[8.5px] uppercase text-ink-3 tracking-wider px-1">
                Drawn Roads ({roads.length})
              </div>
              {roads.map((r) => {
                const rSpec = ROAD_KINDS.find((k) => k.id === r.roadType) ?? ROAD_KINDS[0];
                const mid = r.points[Math.floor(r.points.length / 2)] ?? r.points[0];
                return (
                  <div
                    key={r.id}
                    className="flex items-center justify-between gap-1.5 px-1.5 py-1 rounded-xs border border-line bg-fill-1 text-[9.5px] font-mono"
                  >
                    <button
                      type="button"
                      title="Focus camera on road"
                      onClick={() => terrainCanvasRef.current?.focusOnDir(mid, 2000)}
                      className="min-w-0 text-left cursor-pointer hover:opacity-80 transition-opacity"
                    >
                      <div className="flex items-center gap-1 text-ink truncate">
                        <Route className="size-2.5 text-amber-400 shrink-0" />
                        <span className="truncate">{rSpec.label}</span>
                      </div>
                      <div className="text-[8px] text-ink-3">
                        {r.points.length} waypoints · {r.widthM}m
                      </div>
                    </button>
                    {isOwner && (
                      <button
                        type="button"
                        title="Delete road"
                        onClick={() => onRemoveManualRoad(body.id, cell.id, r.id)}
                        className="size-5 rounded-xs flex items-center justify-center text-ink-3 hover:text-danger hover:bg-danger/15 cursor-pointer shrink-0"
                      >
                        <Trash2 className="size-2.5" />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Inline Active Tool Instruction Banner */}
      {editMode && isOwner && (
        <div
          data-terrain-hud
          className="pointer-events-none fixed bottom-14 left-1/2 -translate-x-1/2 z-[55] px-3 py-1 rounded-full border border-rim bg-[rgb(6_10_18/0.86)] backdrop-blur-md font-mono text-[9.5px] text-ink-2 whitespace-nowrap shadow-zk-1"
        >
          <span
            className="inline-block size-2 rounded-full mr-1.5 align-middle"
            style={{ backgroundColor: isRoadTool ? '#f59e0b' : activeSpec.accentHex }}
          />
          {isRoadTool ? (
            draftRoadPoints.length > 0 ? (
              <>
                <span className="text-amber-300 font-semibold">Drawing Road ({draftRoadPoints.length} pts)</span>
                {' — Click next point, double-click/right-click/Enter to finish, Esc to cancel'}
              </>
            ) : (
              <>
                <span className="text-ink font-semibold">Road Tool ({activeRoadSpec.label})</span>
                {' — Click terrain/pins to lay waypoints, double-click or right-click to finish'}
              </>
            )
          ) : isBiomePaintTool ? (
            <>
              <span className="text-ink font-semibold">{activeSpec.label}</span>
              {' — Hold left-click & drag to paint biome (right-drag to pan)'}
            </>
          ) : (
            <>
              <span className="text-ink font-semibold">{activeSpec.label}</span>
              {' — '}
              {selectedPinKind === 'dome_core'
                ? 'Double-click terrain to place 3D dome'
                : selectedPinKind === 'spaceport'
                  ? 'Double-click terrain to place 3D spaceport'
                  : 'Double-click terrain to place 3D city core'}
            </>
          )}
        </div>
      )}

      {/* Bottom Unified Tool Palette (Hubs + Paintbrushes + Manual Road Tool + Actions) */}
      <div
        data-terrain-hud
        className="fixed bottom-3 left-1/2 -translate-x-1/2 z-[55] zk-glass flex items-center gap-1.5 px-2 py-1.5 rounded-lg border border-rim bg-[rgb(6_10_18/0.9)] backdrop-blur-md shadow-zk-2 max-w-[calc(100vw-24px)] overflow-x-auto"
      >
        {SURFACE_PIN_LIST.map((spec) => (
          <button
            key={spec.id}
            type="button"
            onClick={() => {
              setActiveTool(spec.id);
              setDraftRoadPoints([]);
              setEditMode(true);
            }}
            className={cx(
              'inline-flex items-center gap-1.5 h-7 px-2 rounded-xs border font-mono text-[10px] cursor-pointer transition-colors shrink-0',
              activeTool === spec.id
                ? 'border-accent/70 bg-accent/20 text-accent'
                : 'border-transparent text-ink-2 hover:bg-fill-2 hover:text-ink'
            )}
          >
            <span className="size-2 rounded-full shrink-0" style={{ backgroundColor: spec.accentHex }} />
            {spec.shortLabel}
          </button>
        ))}

        <div className="w-px h-5 bg-line mx-0.5" />
        <button
          type="button"
          onClick={() => {
            setActiveTool('road_tool');
            setEditMode(true);
          }}
          className={cx(
            'inline-flex items-center gap-1.5 h-7 px-2 rounded-xs border font-mono text-[10px] cursor-pointer transition-colors shrink-0',
            isRoadTool
              ? 'border-amber-400/70 bg-amber-400/20 text-amber-300'
              : 'border-transparent text-ink-2 hover:bg-fill-2 hover:text-ink'
          )}
        >
          <Route className="size-3 text-amber-400" />
          Road
        </button>

        {isBiomePaintTool && (
          <>
            <div className="w-px h-5 bg-line mx-0.5" />
            {BRUSH_SIZES.map((b) => (
              <button
                key={b.id}
                type="button"
                onClick={() => setBrushMult(b.mult)}
                className={cx(
                  'size-6 rounded-xs border font-mono text-[9.5px] cursor-pointer shrink-0',
                  brushMult === b.mult
                    ? 'border-signal/65 bg-signal/20 text-signal'
                    : 'border-line text-ink-3 hover:text-ink'
                )}
              >
                {b.id}
              </button>
            ))}
          </>
        )}

        {isRoadTool && (
          <>
            <div className="w-px h-5 bg-line mx-0.5" />
            {ROAD_KINDS.map((rk) => (
              <button
                key={rk.id}
                type="button"
                onClick={() => setRoadKind(rk.id)}
                className={cx(
                  'h-6 px-1.5 rounded-xs border font-mono text-[9.5px] cursor-pointer shrink-0',
                  roadKind === rk.id
                    ? 'border-amber-400/65 bg-amber-400/20 text-amber-300'
                    : 'border-line text-ink-3 hover:text-ink'
                )}
              >
                {rk.short}
              </button>
            ))}
            {draftRoadPoints.length >= 2 && (
              <Button
                size="xs"
                variant="accent"
                icon={<Check className="size-3" />}
                onClick={() => commitRoadPoints(draftRoadPoints)}
              >
                Finish
              </Button>
            )}
            {draftRoadPoints.length >= 1 && (
              <Button
                size="xs"
                variant="ghost"
                icon={<X className="size-3" />}
                onClick={() => setDraftRoadPoints([])}
              >
                Cancel
              </Button>
            )}
          </>
        )}

        {isOwner && !isRoadTool && (
          <>
            <div className="w-px h-5 bg-line mx-0.5" />
            <Button
              size="xs"
              variant="accent"
              icon={<Crosshair className="size-3" />}
              title={`Place ${activeSpec.label} at the center of the camera view`}
              onClick={() => {
                const centerDir =
                  terrainCanvasRef.current?.getCenterDir() ?? normalizeDir3(cell.localDir ?? cell.dir);
                commitPinAtDir(centerDir);
              }}
            >
              Place Here
            </Button>
            <Button
              size="xs"
              variant="secondary"
              icon={<Sparkles className="size-3" />}
              title="Auto-place selected structure avoiding all locked manual pins"
              onClick={() => onAutoPlacePin(body.id, cell.id, selectedPinKind)}
            >
              Auto-Expand
            </Button>
          </>
        )}
      </div>
    </div>
  );
}
